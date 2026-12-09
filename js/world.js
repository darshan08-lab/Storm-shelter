(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./config'));
  } else {
    root.StormShelter = root.StormShelter || {};
    root.StormShelter.World = factory(root.StormShelter.Config);
  }
}(typeof self !== 'undefined' ? self : this, function (Config) {
  'use strict';

  const { TILE_SIZE, WORLD_COLS, WORLD_ROWS, TERRAIN, DIFFICULTIES } = Config;

  function createRng(seed) {
    let s = (seed >>> 0) || 1337;
    return function () {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash2D(x, y, seed) {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
    h = (h ^ (h >>> 13)) | 0;
    h = Math.imul(h, 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function valueNoise(x, y, scale, seed) {
    const sx = x / scale;
    const sy = y / scale;
    const ix = Math.floor(sx);
    const iy = Math.floor(sy);
    const fx = sx - ix;
    const fy = sy - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);

    const n00 = hash2D(ix, iy, seed);
    const n10 = hash2D(ix + 1, iy, seed);
    const n01 = hash2D(ix, iy + 1, seed);
    const n11 = hash2D(ix + 1, iy + 1, seed);

    const nx0 = n00 + (n10 - n00) * ux;
    const nx1 = n01 + (n11 - n01) * ux;
    return nx0 + (nx1 - nx0) * uy;
  }

  function fbm(x, y, seed) {
    return (
      valueNoise(x, y, 14, seed) * 0.55 +
      valueNoise(x, y, 7, seed + 17) * 0.30 +
      valueNoise(x, y, 3.5, seed + 53) * 0.15
    );
  }

  class World {
    constructor(difficultyId = 'hard', seed = null) {
      this.difficultyId = difficultyId;
      this.difficulty = DIFFICULTIES[difficultyId] || DIFFICULTIES.hard;
      this.seed = seed !== null ? seed : Math.floor(Math.random() * 1e9);
      this.cols = WORLD_COLS;
      this.rows = WORLD_ROWS;
      this.tileSize = TILE_SIZE;
      this.terrain = new Array(this.cols * this.rows);
      this.elevation = new Float32Array(this.cols * this.rows);
      this.floodLevel = new Float32Array(this.cols * this.rows);
      this.nodes = [];
      this.nodeById = new Map();
      this.spawnTile = { col: Math.floor(this.cols / 2), row: Math.floor(this.rows / 2) };
      this.abandonedSites = [];
      this.nextNodeId = 1;

      this.generate();
    }

    idx(col, row) {
      return row * this.cols + col;
    }

    inBounds(col, row) {
      return col >= 0 && col < this.cols && row >= 0 && row < this.rows;
    }

    getTerrain(col, row) {
      if (!this.inBounds(col, row)) return TERRAIN.WATER;
      return this.terrain[this.idx(col, row)];
    }

    getElevation(col, row) {
      if (!this.inBounds(col, row)) return 0;
      return this.elevation[this.idx(col, row)];
    }

    getFloodLevel(col, row) {
      if (!this.inBounds(col, row)) return 0;
      return this.floodLevel[this.idx(col, row)];
    }

    isFloodProne(col, row) {
      const t = this.getTerrain(col, row);
      return t === TERRAIN.MUD || t === TERRAIN.SHALLOW || this.getElevation(col, row) < 0.36;
    }

    isWalkableTile(col, row) {
      if (!this.inBounds(col, row)) return false;
      const t = this.getTerrain(col, row);
      return t !== TERRAIN.WATER;
    }

    isBuildableTile(col, row) {
      if (!this.inBounds(col, row)) return false;
      const t = this.getTerrain(col, row);
      if (t === TERRAIN.WATER || t === TERRAIN.SHALLOW) return false;
      return !this.getNodeAtTile(col, row);
    }

    worldToTile(x, y) {
      return {
        col: Math.floor(x / this.tileSize),
        row: Math.floor(y / this.tileSize)
      };
    }

    tileToWorldCenter(col, row) {
      return {
        x: (col + 0.5) * this.tileSize,
        y: (row + 0.5) * this.tileSize
      };
    }

    generate() {
      const rng = createRng(this.seed);
      const cx = this.spawnTile.col;
      const cy = this.spawnTile.row;

      // 1. Generate terrain & elevation
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          const i = this.idx(c, r);
          const distFromCenter = Math.hypot(c - cx, r - cy);
          const edgeDist = Math.min(c, r, this.cols - 1 - c, this.rows - 1 - r);

          let elev = fbm(c, r, this.seed);
          // Raise center clearing gently so spawn is safe & buildable
          if (distFromCenter < 7) {
            elev = Math.max(elev, 0.58 + (7 - distFromCenter) * 0.02);
          }
          // Guaranteed nearby pond oasis ~10 tiles from center for water access
          const pondDist = Math.hypot(c - (cx + 10), r - (cy - 6));
          if (pondDist < 3.6) {
            elev = Math.min(elev, 0.14 + pondDist * 0.05);
          }
          // Lower map borders slightly
          if (edgeDist < 2) {
            elev = Math.min(elev, 0.12);
          }

          this.elevation[i] = elev;

          if (elev < 0.22) {
            this.terrain[i] = TERRAIN.WATER;
          } else if (elev < 0.28) {
            this.terrain[i] = TERRAIN.SHALLOW;
          } else if (elev < 0.36) {
            this.terrain[i] = TERRAIN.MUD;
          } else if (elev > 0.68) {
            this.terrain[i] = TERRAIN.HIGHLAND;
          } else if (elev > 0.57 && valueNoise(c, r, 6, this.seed + 99) > 0.52) {
            this.terrain[i] = TERRAIN.CLEARING;
          } else {
            this.terrain[i] = TERRAIN.GRASS;
          }
        }
      }

      // 2. Place abandoned resource sites (2-4 ruins/camps with bonus crates)
      const siteCount = 3;
      const candidateOffsets = [
        { dc: -13, dr: -11 },
        { dc: 14, dr: 12 },
        { dc: -15, dr: 13 },
        { dc: 15, dr: -14 }
      ];
      for (let s = 0; s < candidateOffsets.length && this.abandonedSites.length < siteCount; s++) {
        const sc = Math.max(5, Math.min(this.cols - 6, cx + candidateOffsets[s].dc + Math.floor((rng() - 0.5) * 4)));
        const sr = Math.max(5, Math.min(this.rows - 6, cy + candidateOffsets[s].dr + Math.floor((rng() - 0.5) * 4)));
        // Flatten a small 3x3 clearing around the abandoned camp
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const idx = this.idx(sc + dc, sr + dr);
            this.elevation[idx] = Math.max(this.elevation[idx], 0.56);
            this.terrain[idx] = TERRAIN.CLEARING;
          }
        }
        this.abandonedSites.push({ col: sc, row: sr });
        this.addNode('crate', sc, sr, rng);
        if (rng() > 0.35) {
          this.addNode('log', sc + 1, sr, rng);
        }
      }

      // 3. Populate natural resource nodes scaled by difficulty
      const mult = this.difficulty.resourceMultiplier;
      for (let r = 2; r < this.rows - 2; r++) {
        for (let c = 2; c < this.cols - 2; c++) {
          const t = this.getTerrain(c, r);
          if (t === TERRAIN.WATER || t === TERRAIN.SHALLOW) continue;

          const distCenter = Math.hypot(c - cx, r - cy);
          // Keep immediate 2-tile radius around player spawn completely open
          if (distCenter < 2.3) continue;
          if (this.getNodeAtTile(c, r)) continue;

          // Keep clearings mostly open for building!
          const forestNoise = valueNoise(c, r, 5, this.seed + 313);
          const roll = rng();

          if (t === TERRAIN.CLEARING) {
            if (roll < 0.03 * mult) {
              this.addNode('bush', c, r, rng);
            } else if (roll < 0.055 * mult) {
              this.addNode('log', c, r, rng);
            }
            continue;
          }

          if (t === TERRAIN.HIGHLAND) {
            if (roll < 0.14 * mult) {
              this.addNode('rock', c, r, rng);
            } else if (roll < 0.24 * mult) {
              this.addNode('tree', c, r, rng);
            } else if (roll < 0.30 * mult) {
              this.addNode('bush', c, r, rng);
            }
            continue;
          }

          if (t === TERRAIN.MUD) {
            if (roll < 0.10 * mult) {
              this.addNode('bush', c, r, rng);
            } else if (roll < 0.15 * mult) {
              this.addNode('log', c, r, rng);
            } else if (roll < 0.22 * mult) {
              this.addNode('tree', c, r, rng);
            }
            continue;
          }

          // Dense grass forest
          const treeChance = (forestNoise > 0.45 ? 0.26 : 0.12) * mult;
          if (roll < treeChance) {
            this.addNode('tree', c, r, rng);
          } else if (roll < treeChance + 0.09 * mult) {
            this.addNode('bush', c, r, rng);
          } else if (roll < treeChance + 0.14 * mult) {
            this.addNode('rock', c, r, rng);
          } else if (roll < treeChance + 0.175 * mult) {
            this.addNode('log', c, r, rng);
          }
        }
      }

      // Guarantee starter resources near spawn so player isn't RNG-starved on Hard
      this.ensureStarterCluster(cx, cy, rng);
    }

    ensureStarterCluster(cx, cy, rng) {
      const guaranteed = [
        { type: 'tree', dc: -4, dr: -2 },
        { type: 'tree', dc: 4, dr: -3 },
        { type: 'tree', dc: -3, dr: 4 },
        { type: 'tree', dc: 5, dr: 3 },
        { type: 'rock', dc: -5, dr: 1 },
        { type: 'rock', dc: 4, dr: 5 },
        { type: 'bush', dc: 3, dr: -4, berry: true },
        { type: 'bush', dc: -4, dr: -4, berry: false },
        { type: 'bush', dc: 3, dr: 3, berry: true },
        { type: 'log', dc: -2, dr: 3 }
      ];
      for (const item of guaranteed) {
        const c = cx + item.dc;
        const r = cy + item.dr;
        if (this.inBounds(c, r) && this.isWalkableTile(c, r) && !this.getNodeAtTile(c, r)) {
          if (this.getTerrain(c, r) === TERRAIN.SHALLOW) {
            this.terrain[this.idx(c, r)] = TERRAIN.GRASS;
            this.elevation[this.idx(c, r)] = 0.5;
          }
          const node = this.addNode(item.type, c, r, rng);
          if (item.berry !== undefined && node) {
            node.hasBerries = item.berry;
          }
        }
      }
    }

    addNode(type, col, row, rng) {
      const center = this.tileToWorldCenter(col, row);
      const id = this.nextNodeId++;
      const bonus = this.difficulty.yieldBonus || 0;

      let node = {
        id,
        type,
        col,
        row,
        x: center.x,
        y: center.y,
        hp: 100,
        maxHp: 100,
        radius: 16,
        solid: true,
        hitTimer: 0,
        swayOffset: rng() * Math.PI * 2,
        variant: Math.floor(rng() * 3),
        depleted: false
      };

      if (type === 'tree') {
        node.hp = 80;
        node.maxHp = 80;
        node.radius = 18;
        node.solid = true;
        node.scale = 0.9 + rng() * 0.3;
        node.yields = { wood: 4 + Math.floor(rng() * 3) + bonus };
      } else if (type === 'rock') {
        node.hp = 90;
        node.maxHp = 90;
        node.radius = 17;
        node.solid = true;
        node.yields = { stone: 3 + Math.floor(rng() * 3) + bonus };
      } else if (type === 'bush') {
        node.hp = 30;
        node.maxHp = 30;
        node.radius = 14;
        node.solid = false;
        node.hasBerries = rng() < 0.48;
        node.yields = {
          leaves: 2 + Math.floor(rng() * 2) + bonus,
          fiber: 2 + Math.floor(rng() * 3) + bonus,
          berries: node.hasBerries ? (2 + Math.floor(rng() * 2)) : 0
        };
      } else if (type === 'log') {
        node.hp = 40;
        node.maxHp = 40;
        node.radius = 15;
        node.solid = false;
        node.yields = {
          wood: 2 + Math.floor(rng() * 2) + bonus,
          fiber: 1
        };
      } else if (type === 'crate') {
        node.hp = 35;
        node.maxHp = 35;
        node.radius = 16;
        node.solid = true;
        node.yields = {
          wood: 3 + bonus,
          rope: 2,
          berries: 2,
          clean_water: 1,
          repair_tools: rng() > 0.4 ? 1 : 0
        };
      }

      this.nodes.push(node);
      this.nodeById.set(id, node);
      return node;
    }

    getNodeAtTile(col, row) {
      for (let i = 0; i < this.nodes.length; i++) {
        const n = this.nodes[i];
        if (!n.depleted && n.col === col && n.row === row) return n;
      }
      return null;
    }

    getNearestInteractableNode(x, y, maxDist = 66) {
      let best = null;
      let bestDist = maxDist;
      for (let i = 0; i < this.nodes.length; i++) {
        const n = this.nodes[i];
        if (n.depleted) continue;
        const d = Math.hypot(n.x - x, n.y - y);
        if (d < bestDist) {
          bestDist = d;
          best = n;
        }
      }
      return best;
    }

    isNearWaterSource(x, y, maxDist = 56) {
      const tile = this.worldToTile(x, y);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const c = tile.col + dc;
          const r = tile.row + dr;
          const t = this.getTerrain(c, r);
          if (t === TERRAIN.WATER || t === TERRAIN.SHALLOW) {
            const center = this.tileToWorldCenter(c, r);
            if (Math.hypot(center.x - x, center.y - y) <= maxDist + this.tileSize * 0.45) {
              return true;
            }
          }
        }
      }
      return false;
    }

    damageNode(node, damage) {
      if (!node || node.depleted) return { destroyed: false, yields: null };
      node.hp -= damage;
      node.hitTimer = 0.2;
      if (node.hp <= 0) {
        node.hp = 0;
        node.depleted = true;
        return { destroyed: true, yields: { ...node.yields } };
      }
      return { destroyed: false, yields: null };
    }

    serialize() {
      return {
        difficultyId: this.difficultyId,
        seed: this.seed,
        floodLevel: Array.from(this.floodLevel),
        depletedNodeIds: this.nodes.filter(n => n.depleted).map(n => n.id),
        damagedNodes: this.nodes
          .filter(n => !n.depleted && n.hp < n.maxHp)
          .map(n => ({ id: n.id, hp: n.hp }))
      };
    }

    restore(data) {
      if (!data) return;
      if (Array.isArray(data.floodLevel) && data.floodLevel.length === this.floodLevel.length) {
        for (let i = 0; i < data.floodLevel.length; i++) {
          this.floodLevel[i] = data.floodLevel[i];
        }
      }
      if (Array.isArray(data.depletedNodeIds)) {
        const set = new Set(data.depletedNodeIds);
        for (const n of this.nodes) {
          if (set.has(n.id)) {
            n.depleted = true;
            n.hp = 0;
          }
        }
      }
      if (Array.isArray(data.damagedNodes)) {
        for (const item of data.damagedNodes) {
          const node = this.nodeById.get(item.id);
          if (node) node.hp = item.hp;
        }
      }
    }
  }

  return World;
}));
