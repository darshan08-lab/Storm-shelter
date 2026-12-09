(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./config'));
  } else {
    root.StormShelter = root.StormShelter || {};
    root.StormShelter.StormPhysics = factory(root.StormShelter.Config);
  }
}(typeof self !== 'undefined' ? self : this, function (Config) {
  'use strict';

  const { STRUCTURES, DIFFICULTIES, TERRAIN, TILE_SIZE } = Config;

  class StormPhysicsSystem {
    constructor(difficultyId = 'hard') {
      this.difficulty = DIFFICULTIES[difficultyId] || DIFFICULTIES.hard;
      this.hazardTimer = 6;
      this.hazards = []; // active falling tree/branch warnings & impacts
      this.events = []; // transient events for renderer/audio/UI
      this.floodTickAccum = 0;
    }

    popEvents() {
      if (this.events.length === 0) return [];
      const out = this.events.slice();
      this.events.length = 0;
      return out;
    }

    update(dt, world, building, player, survival, weather) {
      // 1. Update active falling-tree / branch hazards
      this.updateHazards(dt, world, building, player, survival);

      // 2. Rainwater collectors fill whenever it rains
      if (weather.rainIntensity > 0.15) {
        const fillRate = weather.rainIntensity * 0.14;
        for (const piece of building.getAllPieces()) {
          if (piece.type === 'collector' && piece.waterStored < 5) {
            piece.waterStored = Math.min(5, piece.waterStored + fillRate * dt);
          }
        }
      }

      // 3. Flood accumulation on low/muddy terrain
      this.floodTickAccum += dt;
      if (this.floodTickAccum >= 0.4) {
        const fdt = this.floodTickAccum;
        this.floodTickAccum = 0;
        this.updateFlooding(fdt, world, weather);
      }

      if (!weather.isStormActive && weather.windSpeed < 0.55) {
        return;
      }

      // 4. Wind & flood pressure on shelter structures
      const pieces = building.getAllPieces();
      if (pieces.length > 0) {
        const windX = Math.cos(weather.windAngle);
        const windY = Math.sin(weather.windAngle);
        const windForce = Math.max(0, weather.windSpeed - 0.35);
        const dmgMult = this.difficulty.damageMultiplier;
        let anyBroken = false;

        for (let i = 0; i < pieces.length; i++) {
          const piece = pieces[i];
          const def = STRUCTURES[piece.type];
          if (!def) continue;

          // Base wind stress
          let stress = windForce * 2.15 * (1.15 - def.stormResistance);

          // Windward exposure bonus: outer walls facing into wind take more stress
          if (piece.type === 'wall' || piece.type === 'door') {
            const upCol = piece.col - Math.round(windX);
            const upRow = piece.row - Math.round(windY);
            const upCell = building.getCell(upCol, upRow);
            const shieldedByUpwind = upCell && upCell.structure && (upCell.structure.type === 'wall' || upCell.structure.type === 'support');
            if (!shieldedByUpwind) stress *= 1.3;
            else stress *= 0.72;
          }

          // Unsupported roofs take severe uplift stress
          if (piece.type === 'roof' && piece.unsupported) {
            stress *= 3.1;
          }

          // Reinforcement supports drastically cut wind damage
          if (piece.reinforced) {
            stress *= 0.46;
          }

          // Open doors take extra gust battering
          if (piece.type === 'door' && piece.isOpen) {
            stress *= 1.6;
          }

          // Floodwater damage to ground-level structures in low/muddy tiles
          const flood = world.getFloodLevel(piece.col, piece.row);
          if (flood > 0.25 && piece.layer !== 'roof') {
            const cell = building.getCell(piece.col, piece.row);
            const onFoundation = !!(cell && cell.floor && piece.type !== 'foundation');
            const floodFactor = onFoundation ? 0.25 : 1.0;
            stress += flood * 2.4 * (1 - def.floodResistance) * floodFactor;
          }

          const totalDmg = stress * dmgMult * dt;
          if (totalDmg > 0) {
            const destroyed = building.damagePiece(piece, totalDmg);
            if (destroyed) {
              anyBroken = true;
              const pos = world.tileToWorldCenter(piece.col, piece.row);
              this.events.push({
                type: 'structure_broken',
                structureType: piece.type,
                name: def.name,
                x: pos.x,
                y: pos.y
              });
            }
          }
        }

        if (anyBroken) {
          building.recomputeShelterMap();
        }
      }

      // 5. Periodic falling trees / heavy debris during active storm
      if (weather.isStormActive) {
        this.hazardTimer -= dt * (0.7 + weather.stormIntensity * 0.8) * this.difficulty.hazardRateMultiplier;
        if (this.hazardTimer <= 0) {
          this.spawnStormHazard(world, player);
          this.hazardTimer = 10 + Math.random() * 6;
        }
      }
    }

    updateFlooding(dt, world, weather) {
      const len = world.floodLevel.length;
      const rain = weather.rainIntensity;
      for (let i = 0; i < len; i++) {
        const t = world.terrain[i];
        if (t === TERRAIN.WATER) continue;
        const elev = world.elevation[i];
        if (rain > 0.2) {
          let rate = 0;
          if (t === TERRAIN.SHALLOW) rate = 0.045 * rain;
          else if (t === TERRAIN.MUD || elev < 0.36) rate = 0.032 * rain;
          else if (t === TERRAIN.GRASS && elev < 0.48) rate = 0.008 * rain;
          else rate = 0.001 * rain; // highland / clearing barely floods
          world.floodLevel[i] = Math.min(1.0, world.floodLevel[i] + rate * dt);
        } else if (world.floodLevel[i] > 0) {
          world.floodLevel[i] = Math.max(0, world.floodLevel[i] - 0.015 * dt);
        }
      }
    }

    spawnStormHazard(world, player) {
      // Find a tree near player or target an area near player
      let targetX = player.x + (Math.random() - 0.5) * 260;
      let targetY = player.y + (Math.random() - 0.5) * 260;
      let sourceTree = null;

      let bestDist = 280;
      for (let i = 0; i < world.nodes.length; i++) {
        const n = world.nodes[i];
        if (n.depleted || n.type !== 'tree') continue;
        const d = Math.hypot(n.x - player.x, n.y - player.y);
        if (d < bestDist && d > 36) {
          bestDist = d;
          sourceTree = n;
          if (Math.random() < 0.55) break;
        }
      }

      if (sourceTree) {
        // Tree topples partway toward player
        const ang = Math.atan2(player.y - sourceTree.y, player.x - sourceTree.x) + (Math.random() - 0.5) * 0.5;
        targetX = sourceTree.x + Math.cos(ang) * 56;
        targetY = sourceTree.y + Math.sin(ang) * 56;
      }

      this.hazards.push({
        x: targetX,
        y: targetY,
        radius: 38,
        timer: 2.1, // 2.1s warning telegraph before impact
        maxTimer: 2.1,
        impacted: false,
        fade: 1.0,
        sourceNodeId: sourceTree ? sourceTree.id : null
      });

      this.events.push({
        type: 'hazard_warning',
        x: targetX,
        y: targetY
      });
    }

    updateHazards(dt, world, building, player, survival) {
      for (let i = this.hazards.length - 1; i >= 0; i--) {
        const h = this.hazards[i];
        if (!h.impacted) {
          h.timer -= dt;
          if (h.timer <= 0) {
            h.impacted = true;
            this.resolveHazardImpact(h, world, building, player, survival);
          }
        } else {
          h.fade -= dt * 1.4;
          if (h.fade <= 0) {
            this.hazards.splice(i, 1);
          }
        }
      }
    }

    resolveHazardImpact(h, world, building, player, survival) {
      // Knock down source tree if any, leaving behind a gatherable log!
      if (h.sourceNodeId) {
        const tree = world.nodeById.get(h.sourceNodeId);
        if (tree && !tree.depleted) {
          tree.depleted = true;
          tree.hp = 0;
        }
      }

      // Check structures in impact radius
      const centerTile = world.worldToTile(h.x, h.y);
      let roofBlocked = false;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const cell = building.getCell(centerTile.col + dc, centerTile.row + dr);
          if (!cell) continue;
          const pos = world.tileToWorldCenter(centerTile.col + dc, centerTile.row + dr);
          if (Math.hypot(pos.x - h.x, pos.y - h.y) > h.radius + TILE_SIZE * 0.4) continue;

          if (cell.roof) {
            roofBlocked = true;
            const dmg = cell.roof.reinforced ? 12 : 30;
            building.damagePiece(cell.roof, dmg);
          } else if (cell.structure) {
            const dmg = cell.structure.reinforced ? 12 : 28;
            building.damagePiece(cell.structure, dmg);
          }
        }
      }

      // Check player hit
      const distPlayer = Math.hypot(player.x - h.x, player.y - h.y);
      if (distPlayer <= h.radius + player.radius) {
        const shelter = building.getShelterAtWorld(player.x, player.y);
        if (shelter.hasRoof || roofBlocked) {
          // Roof absorbed the falling tree/branch!
          this.events.push({ type: 'hazard_blocked', x: h.x, y: h.y });
        } else {
          const hitDmg = 24 * this.difficulty.damageMultiplier;
          survival.applyDirectDamage(hitDmg, 'Falling Tree / Storm Debris');
          player.hitFlash = 0.35;
          this.events.push({ type: 'hazard_hit_player', x: h.x, y: h.y, damage: hitDmg });
        }
      } else {
        this.events.push({ type: 'hazard_impact', x: h.x, y: h.y });
      }
    }

    serialize() {
      return {
        hazardTimer: this.hazardTimer
      };
    }

    restore(data) {
      if (data && typeof data.hazardTimer === 'number') {
        this.hazardTimer = data.hazardTimer;
      }
      this.hazards = [];
    }
  }

  return StormPhysicsSystem;
}));
