(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./config'));
  } else {
    root.StormShelter = root.StormShelter || {};
    root.StormShelter.Player = factory(root.StormShelter.Config);
  }
}(typeof self !== 'undefined' ? self : this, function (Config) {
  'use strict';

  const { TILE_SIZE, TERRAIN, WORLD_WIDTH, WORLD_HEIGHT } = Config;

  class Player {
    constructor(world) {
      this.world = world;
      const start = world.tileToWorldCenter(world.spawnTile.col, world.spawnTile.row);
      this.x = start.x;
      this.y = start.y;
      this.radius = 14;
      this.walkSpeed = 152;
      this.runSpeed = 238;
      this.facingX = 0;
      this.facingY = 1;
      this.isMoving = false;
      this.isRunning = false;
      this.walkCycle = 0;
      this.swingTimer = 0;
      this.actionCooldown = 0;
      this.hitFlash = 0;
    }

    move(dx, dy, wantRun, dt, building, survival, weather) {
      if (this.swingTimer > 0) this.swingTimer = Math.max(0, this.swingTimer - dt);
      if (this.actionCooldown > 0) this.actionCooldown = Math.max(0, this.actionCooldown - dt);
      if (this.hitFlash > 0) this.hitFlash = Math.max(0, this.hitFlash - dt);

      const mag = Math.hypot(dx, dy);
      if (mag < 0.01) {
        this.isMoving = false;
        this.isRunning = false;
        return;
      }

      const nx = dx / mag;
      const ny = dy / mag;
      this.facingX = nx;
      this.facingY = ny;
      this.isMoving = true;

      const canRun = wantRun && survival.stamina > 3 && survival.energy > 4;
      this.isRunning = canRun;

      let speed = canRun ? this.runSpeed : this.walkSpeed;

      // Terrain & weather speed modifiers
      const tile = this.world.worldToTile(this.x, this.y);
      const terrain = this.world.getTerrain(tile.col, tile.row);
      const flood = this.world.getFloodLevel(tile.col, tile.row);
      const shelter = building.getShelterAtTile(tile.col, tile.row);

      if (!shelter.hasFloor) {
        if (terrain === TERRAIN.MUD) speed *= 0.8;
        else if (terrain === TERRAIN.SHALLOW) speed *= 0.68;
        if (flood > 0.25) speed *= Math.max(0.6, 1 - flood * 0.35);
      }

      if (survival.energy < 20) speed *= 0.8;

      // Headwind slows player slightly when unsheltered during storm
      let windPushX = 0;
      let windPushY = 0;
      if (weather && weather.windSpeed > 0.35 && shelter.windProtection < 0.5) {
        const pushFactor = (1 - shelter.windProtection) * weather.windSpeed * 22;
        windPushX = Math.cos(weather.windAngle) * pushFactor;
        windPushY = Math.sin(weather.windAngle) * pushFactor;
      }

      const vx = (nx * speed + windPushX) * dt;
      const vy = (ny * speed + windPushY) * dt;

      this.tryMoveAxis(vx, 0, building);
      this.tryMoveAxis(0, vy, building);

      this.walkCycle += dt * (canRun ? 13 : 8.5);
    }

    tryMoveAxis(dx, dy, building) {
      const nextX = Math.max(this.radius, Math.min(WORLD_WIDTH - this.radius, this.x + dx));
      const nextY = Math.max(this.radius, Math.min(WORLD_HEIGHT - this.radius, this.y + dy));

      if (!this.collidesAt(nextX, nextY, building)) {
        this.x = nextX;
        this.y = nextY;
      }
    }

    collidesAt(px, py, building) {
      const r = this.radius;
      const minCol = Math.floor((px - r) / TILE_SIZE);
      const maxCol = Math.floor((px + r) / TILE_SIZE);
      const minRow = Math.floor((py - r) / TILE_SIZE);
      const maxRow = Math.floor((py + r) / TILE_SIZE);

      for (let row = minRow; row <= maxRow; row++) {
        for (let col = minCol; col <= maxCol; col++) {
          if (!this.world.isWalkableTile(col, row)) {
            if (this.circleIntersectsTile(px, py, r, col, row)) return true;
          }
          if (building && building.isBlockingCollision(col, row)) {
            if (this.circleIntersectsTile(px, py, r, col, row)) return true;
          }
        }
      }

      // Check solid world nodes (trees, rocks, crates)
      for (let i = 0; i < this.world.nodes.length; i++) {
        const n = this.world.nodes[i];
        if (n.depleted || !n.solid) continue;
        if (Math.abs(n.x - px) > n.radius + r + 2 || Math.abs(n.y - py) > n.radius + r + 2) continue;
        const dist = Math.hypot(n.x - px, n.y - py);
        if (dist < n.radius + r - 2) return true;
      }

      return false;
    }

    circleIntersectsTile(px, py, r, col, row) {
      const left = col * TILE_SIZE;
      const right = left + TILE_SIZE;
      const top = row * TILE_SIZE;
      const bottom = top + TILE_SIZE;
      const closestX = Math.max(left, Math.min(px, right));
      const closestY = Math.max(top, Math.min(py, bottom));
      return Math.hypot(px - closestX, py - closestY) < r;
    }

    getTargetBuildTile(reach = 1.15) {
      const targetX = this.x + this.facingX * TILE_SIZE * reach;
      const targetY = this.y + this.facingY * TILE_SIZE * reach;
      const col = Math.max(0, Math.min(this.world.cols - 1, Math.floor(targetX / TILE_SIZE)));
      const row = Math.max(0, Math.min(this.world.rows - 1, Math.floor(targetY / TILE_SIZE)));
      return { col, row };
    }

    performGather(building, inventory, survival) {
      if (this.actionCooldown > 0) return null;

      const node = this.world.getNearestInteractableNode(this.x, this.y, 68);
      if (node) {
        this.swingTimer = 0.24;
        this.actionCooldown = 0.28;
        this.facingX = (node.x - this.x) / (Math.hypot(node.x - this.x, node.y - this.y) || 1);
        this.facingY = (node.y - this.y) / (Math.hypot(node.x - this.x, node.y - this.y) || 1);

        let dmg = 22;
        if (node.type === 'tree') {
          dmg = inventory.has('wooden_axe') ? 45 : 22;
        } else if (node.type === 'rock') {
          dmg = inventory.has('stone_hammer') ? 48 : 20;
        } else if (node.type === 'bush') {
          dmg = 35;
        } else if (node.type === 'log' || node.type === 'crate') {
          dmg = 40;
        }

        survival.spendEnergy(0.7);
        const res = this.world.damageNode(node, dmg);
        const soundMap = {
          tree: 'chop',
          rock: 'mine',
          bush: 'rustle',
          log: 'chop',
          crate: 'craft'
        };

        if (res.destroyed && res.yields) {
          // Tool bonus yield
          if (node.type === 'tree' && inventory.has('wooden_axe')) {
            res.yields.wood = (res.yields.wood || 0) + 2;
          }
          if (node.type === 'rock' && inventory.has('stone_hammer')) {
            res.yields.stone = (res.yields.stone || 0) + 1;
          }
          const gained = inventory.addBundle(res.yields);
          const summary = gained.map(g => `+${g.amount} ${g.name}`).join(', ');
          return {
            ok: true,
            type: 'gather_complete',
            nodeType: node.type,
            x: node.x,
            y: node.y,
            sound: soundMap[node.type] || 'chop',
            floatingText: summary,
            message: `Collected ${summary}`,
            gained
          };
        }

        return {
          ok: true,
          type: 'gather_hit',
          nodeType: node.type,
          x: node.x,
          y: node.y,
          sound: soundMap[node.type] || 'chop',
          floatingText: null
        };
      }

      // Check pond water collection
      if (this.world.isNearWaterSource(this.x, this.y, 58)) {
        this.swingTimer = 0.22;
        this.actionCooldown = 0.45;
        inventory.add('raw_water', 1);
        return {
          ok: true,
          type: 'water',
          x: this.x,
          y: this.y - 12,
          sound: 'water',
          floatingText: '+1 Raw Water',
          message: 'Collected Raw Water. Boil at a Campfire before drinking!'
        };
      }

      return null;
    }

    performInteract(building, inventory, survival) {
      if (this.actionCooldown > 0) return null;

      // 1. Collect from Rainwater Collector if it has stored clean water
      const collector = building.findNearestStructure(this.x, this.y, 'collector', 72);
      if (collector && collector.waterStored >= 1) {
        const qty = Math.floor(collector.waterStored);
        collector.waterStored -= qty;
        inventory.add('clean_water', qty);
        this.swingTimer = 0.2;
        this.actionCooldown = 0.35;
        const c = this.world.tileToWorldCenter(collector.col, collector.row);
        return {
          ok: true,
          type: 'collector',
          x: c.x,
          y: c.y,
          sound: 'water',
          floatingText: `+${qty} Clean Water`,
          message: `Collected ${qty} Clean Water from Rain Collector!`
        };
      }

      // 2. Repair nearest damaged structure
      const damaged = building.findNearestDamagedPiece(this.x, this.y, 74);
      if (damaged && damaged.hp < damaged.maxHp) {
        this.swingTimer = 0.25;
        this.actionCooldown = 0.35;
        const useKit = inventory.has('repair_tools', 1) && damaged.hp < damaged.maxHp * 0.65;
        const res = building.repairPiece(damaged, useKit);
        const c = this.world.tileToWorldCenter(damaged.col, damaged.row);
        return {
          ok: res.ok,
          type: 'repair',
          x: c.x,
          y: c.y,
          sound: res.ok ? 'build' : 'error',
          floatingText: res.ok ? 'Repaired!' : 'Need Mats',
          message: res.message
        };
      }

      // 3. Otherwise fallback to gathering / water
      return this.performGather(building, inventory, survival);
    }

    serialize() {
      return {
        x: this.x,
        y: this.y,
        facingX: this.facingX,
        facingY: this.facingY
      };
    }

    restore(data) {
      if (!data) return;
      if (typeof data.x === 'number') this.x = data.x;
      if (typeof data.y === 'number') this.y = data.y;
      if (typeof data.facingX === 'number') this.facingX = data.facingX;
      if (typeof data.facingY === 'number') this.facingY = data.facingY;
    }
  }

  return Player;
}));
