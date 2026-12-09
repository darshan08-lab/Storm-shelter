(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./config'));
  } else {
    root.StormShelter = root.StormShelter || {};
    root.StormShelter.Building = factory(root.StormShelter.Config);
  }
}(typeof self !== 'undefined' ? self : this, function (Config) {
  'use strict';

  const { STRUCTURES, ITEMS, TILE_SIZE } = Config;

  class BuildingSystem {
    constructor(world, inventory) {
      this.world = world;
      this.inventory = inventory;
      this.cells = new Map(); // key: "col,row" -> { floor, structure, roof }
      this.enclosedTiles = new Set(); // key: "col,row"
      this.nextId = 1;
      this.dirty = true;
    }

    key(col, row) {
      return `${col},${row}`;
    }

    getCell(col, row) {
      return this.cells.get(this.key(col, row)) || null;
    }

    ensureCell(col, row) {
      const k = this.key(col, row);
      let cell = this.cells.get(k);
      if (!cell) {
        cell = { floor: null, structure: null, roof: null };
        this.cells.set(k, cell);
      }
      return cell;
    }

    getAllPieces() {
      const list = [];
      for (const cell of this.cells.values()) {
        if (cell.floor) list.push(cell.floor);
        if (cell.structure) list.push(cell.structure);
        if (cell.roof) list.push(cell.roof);
      }
      return list;
    }

    getPieceCount() {
      let n = 0;
      for (const cell of this.cells.values()) {
        if (cell.floor) n++;
        if (cell.structure) n++;
        if (cell.roof) n++;
      }
      return n;
    }

    canPlace(type, col, row, player) {
      const def = STRUCTURES[type];
      if (!def) return { ok: false, reason: 'Invalid structure type.' };
      if (!this.world.inBounds(col, row)) return { ok: false, reason: 'Out of bounds.' };
      if (!this.world.isBuildableTile(col, row)) {
        return { ok: false, reason: 'Blocked by terrain or obstacle.' };
      }

      const cell = this.getCell(col, row);
      if (cell && cell[def.layer]) {
        return { ok: false, reason: 'Space already occupied on this layer.' };
      }

      // Check item in inventory
      if (!this.inventory.has(type, 1)) {
        return { ok: false, reason: `Craft a ${def.name} first.` };
      }

      // Prevent trapping player inside solid structure
      if (def.blocksMovement && player) {
        const center = this.world.tileToWorldCenter(col, row);
        const half = TILE_SIZE * 0.5;
        if (
          Math.abs(player.x - center.x) < half + player.radius * 0.6 &&
          Math.abs(player.y - center.y) < half + player.radius * 0.6
        ) {
          return { ok: false, reason: 'Too close to player position.' };
        }
      }

      // Roof requires adjacent wall/door/support/foundation/roof so it has anchoring
      if (type === 'roof') {
        const hasLocalAnchor = cell && (cell.floor || cell.structure);
        let hasNeighborAnchor = false;
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        for (const [dc, dr] of dirs) {
          const nc = this.getCell(col + dc, row + dr);
          if (nc && (nc.structure || nc.roof || nc.floor)) {
            hasNeighborAnchor = true;
            break;
          }
        }
        if (!hasLocalAnchor && !hasNeighborAnchor) {
          return { ok: false, reason: 'Roof must attach to walls, floor, or adjacent roof.' };
        }
      }

      return { ok: true, reason: 'Valid placement.' };
    }

    place(type, col, row, rotation = 0, player = null) {
      const check = this.canPlace(type, col, row, player);
      if (!check.ok) {
        return { ok: false, message: check.reason };
      }

      const def = STRUCTURES[type];
      if (!this.inventory.remove(type, 1)) {
        return { ok: false, message: `No ${def.name} in inventory.` };
      }

      const cell = this.ensureCell(col, row);
      const piece = {
        id: this.nextId++,
        type,
        col,
        row,
        layer: def.layer,
        hp: def.maxHp,
        maxHp: def.maxHp,
        rotation: def.rotatable ? (rotation % 4) : 0,
        isOpen: false,
        openTimer: 0,
        waterStored: 0,
        hitTimer: 0,
        reinforced: false,
        unsupported: false
      };

      cell[def.layer] = piece;
      this.dirty = true;
      this.recomputeShelterMap();

      return {
        ok: true,
        message: `Placed ${def.name}.`,
        piece
      };
    }

    removePiece(piece) {
      if (!piece) return;
      const cell = this.getCell(piece.col, piece.row);
      if (!cell) return;
      if (cell[piece.layer] && cell[piece.layer].id === piece.id) {
        cell[piece.layer] = null;
      }
      if (!cell.floor && !cell.structure && !cell.roof) {
        this.cells.delete(this.key(piece.col, piece.row));
      }
      this.dirty = true;
      this.recomputeShelterMap();
    }

    damagePiece(piece, amount) {
      if (!piece || amount <= 0) return false;
      piece.hp -= amount;
      piece.hitTimer = 0.25;
      if (piece.hp <= 0) {
        piece.hp = 0;
        this.removePiece(piece);
        return true; // destroyed
      }
      return false;
    }

    repairPiece(piece, useRepairKit = false) {
      if (!piece) return { ok: false, message: 'Nothing to repair.' };
      if (piece.hp >= piece.maxHp) {
        return { ok: false, message: 'Structure is already at full durability.' };
      }
      const def = STRUCTURES[piece.type];
      const hasHammer = this.inventory.has('stone_hammer', 1);

      if (useRepairKit && this.inventory.has('repair_tools', 1)) {
        this.inventory.remove('repair_tools', 1);
        const heal = Math.round(piece.maxHp * (hasHammer ? 0.85 : 0.65));
        piece.hp = Math.min(piece.maxHp, piece.hp + heal);
        return { ok: true, message: `Repaired ${def.name} with Repair Kit (+${heal} HP).` };
      }

      const cost = def.repairCost || { wood: 1 };
      if (!this.inventory.hasAll(cost)) {
        if (this.inventory.has('repair_tools', 1)) {
          this.inventory.remove('repair_tools', 1);
          const heal = Math.round(piece.maxHp * (hasHammer ? 0.85 : 0.65));
          piece.hp = Math.min(piece.maxHp, piece.hp + heal);
          return { ok: true, message: `Repaired ${def.name} with Repair Kit (+${heal} HP).` };
        }
        const needStr = Object.entries(cost)
          .map(([id, q]) => `${q} ${ITEMS[id] ? ITEMS[id].name : id}`)
          .join(', ');
        return { ok: false, message: `Need ${needStr} or Repair Tools.` };
      }

      this.inventory.removeAll(cost);
      const heal = Math.round(piece.maxHp * (hasHammer ? 0.55 : 0.35));
      piece.hp = Math.min(piece.maxHp, piece.hp + heal);
      return { ok: true, message: `Repaired ${def.name} (+${heal} HP).` };
    }

    findNearestDamagedPiece(x, y, maxDist = 72) {
      let best = null;
      let bestDist = maxDist;
      for (const piece of this.getAllPieces()) {
        if (piece.hp >= piece.maxHp) continue;
        const center = this.world.tileToWorldCenter(piece.col, piece.row);
        const d = Math.hypot(center.x - x, center.y - y);
        if (d < bestDist) {
          bestDist = d;
          best = piece;
        }
      }
      return best;
    }

    findNearestStructure(x, y, typeFilter = null, maxDist = 72) {
      let best = null;
      let bestDist = maxDist;
      for (const piece of this.getAllPieces()) {
        if (typeFilter && piece.type !== typeFilter) continue;
        const center = this.world.tileToWorldCenter(piece.col, piece.row);
        const d = Math.hypot(center.x - x, center.y - y);
        if (d < bestDist) {
          bestDist = d;
          best = piece;
        }
      }
      return best;
    }

    isNearCampfire(x, y, maxDist = 96) {
      return !!this.findNearestStructure(x, y, 'campfire', maxDist);
    }

    isBlockingCollision(col, row) {
      const cell = this.getCell(col, row);
      if (!cell || !cell.structure) return false;
      const def = STRUCTURES[cell.structure.type];
      return !!(def && def.blocksMovement);
    }

    // Recompute enclosed rooms, support reinforcements, and roof supports
    recomputeShelterMap() {
      this.dirty = false;
      this.enclosedTiles.clear();

      const pieces = this.getAllPieces();
      if (pieces.length === 0) return;

      // Reset dynamic flags & find supports
      const supports = [];
      for (const p of pieces) {
        p.reinforced = false;
        p.unsupported = false;
        if (p.type === 'support') supports.push(p);
      }

      // Apply reinforcement within Chebyshev distance 2 of any support
      for (const p of pieces) {
        if (p.type === 'support') {
          p.reinforced = true;
          continue;
        }
        for (const sup of supports) {
          if (Math.max(Math.abs(p.col - sup.col), Math.abs(p.row - sup.row)) <= 2) {
            p.reinforced = true;
            break;
          }
        }
      }

      // Check roof support (needs wall/door/support on self or cardinal neighbor)
      for (const cell of this.cells.values()) {
        if (!cell.roof) continue;
        const r = cell.roof;
        let anchored = !!(
          cell.structure &&
          (cell.structure.type === 'wall' || cell.structure.type === 'door' || cell.structure.type === 'support')
        );
        if (!anchored) {
          const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
          for (const [dc, dr] of dirs) {
            const nc = this.getCell(r.col + dc, r.row + dr);
            if (nc && nc.structure && (nc.structure.type === 'wall' || nc.structure.type === 'door' || nc.structure.type === 'support')) {
              anchored = true;
              break;
            }
          }
        }
        r.unsupported = !anchored;
      }

      // Enclosure BFS inside bounding box of walls/doors
      let minC = Infinity, maxC = -Infinity, minR = Infinity, maxR = -Infinity;
      let wallCount = 0;
      for (const cell of this.cells.values()) {
        if (cell.structure && (cell.structure.type === 'wall' || cell.structure.type === 'door')) {
          wallCount++;
          minC = Math.min(minC, cell.structure.col);
          maxC = Math.max(maxC, cell.structure.col);
          minR = Math.min(minR, cell.structure.row);
          maxR = Math.max(maxR, cell.structure.row);
        }
      }
      if (wallCount < 4) return;

      // Pad bbox by 1 outside so flood-fill starts from guaranteed exterior
      minC = Math.max(0, minC - 1);
      minR = Math.max(0, minR - 1);
      maxC = Math.min(this.world.cols - 1, maxC + 1);
      maxR = Math.min(this.world.rows - 1, maxR + 1);

      const isWallBarrier = (c, r) => {
        const cell = this.getCell(c, r);
        return !!(cell && cell.structure && (cell.structure.type === 'wall' || cell.structure.type === 'door'));
      };

      const exterior = new Set();
      const queue = [];
      const startKey = this.key(minC, minR);
      exterior.add(startKey);
      queue.push([minC, minR]);

      let head = 0;
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      while (head < queue.length) {
        const [c, r] = queue[head++];
        for (const [dc, dr] of dirs) {
          const nc = c + dc;
          const nr = r + dr;
          if (nc < minC || nc > maxC || nr < minR || nr > maxR) continue;
          const k = this.key(nc, nr);
          if (exterior.has(k) || isWallBarrier(nc, nr)) continue;
          exterior.add(k);
          queue.push([nc, nr]);
        }
      }

      // Any non-wall tile inside bbox not reachable from exterior is enclosed!
      // Also wall/door tiles themselves with an adjacent enclosed tile get partial roof/shelter protection
      for (let r = minR; r <= maxR; r++) {
        for (let c = minC; c <= maxC; c++) {
          const k = this.key(c, r);
          if (!exterior.has(k) && !isWallBarrier(c, r)) {
            this.enclosedTiles.add(k);
          }
        }
      }
    }

    getShelterAtWorld(x, y) {
      const tile = this.world.worldToTile(x, y);
      return this.getShelterAtTile(tile.col, tile.row);
    }

    getShelterAtTile(col, row) {
      if (this.dirty) this.recomputeShelterMap();
      const k = this.key(col, row);
      const cell = this.getCell(col, row);
      const enclosed = this.enclosedTiles.has(k);
      const hasRoof = !!(cell && cell.roof && cell.roof.hp > 0);
      const hasFloor = !!(cell && cell.floor && cell.floor.hp > 0);
      const onDoor = !!(cell && cell.structure && cell.structure.type === 'door');

      // Check adjacent walls for partial wind break
      let adjacentWalls = 0;
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [dc, dr] of dirs) {
        const nc = this.getCell(col + dc, row + dr);
        if (nc && nc.structure && (nc.structure.type === 'wall' || nc.structure.type === 'door')) {
          adjacentWalls++;
        }
      }

      let rainProtection = 0;
      let windProtection = 0;
      let status = 'Exposed';

      if ((enclosed || onDoor) && hasRoof) {
        const roofRatio = cell.roof.hp / cell.roof.maxHp;
        rainProtection = roofRatio >= 0.5
          ? 0.98
          : Math.max(0.45, 0.5 + roofRatio * 0.96);
        windProtection = onDoor && cell.structure.isOpen ? 0.65 : 0.96;
        status = roofRatio < 0.5 ? 'Leaking Shelter' : 'Sheltered';
      } else if (enclosed) {
        rainProtection = 0.2;
        windProtection = 0.8;
        status = 'No Roof!';
      } else if (hasRoof && adjacentWalls >= 1) {
        rainProtection = 0.7;
        windProtection = 0.35 + adjacentWalls * 0.1;
        status = 'Partial Cover';
      } else if (adjacentWalls >= 2) {
        rainProtection = 0.15;
        windProtection = 0.45;
        status = 'Windbreak Only';
      }

      return {
        enclosed: enclosed || onDoor,
        hasRoof,
        hasFloor,
        rainProtection,
        windProtection,
        status,
        floodMitigation: hasFloor ? 0.85 : 0
      };
    }

    getSummary() {
      const pieces = this.getAllPieces();
      if (pieces.length === 0) {
        return {
          pieceCount: 0,
          avgDurability: 0,
          enclosedTiles: 0,
          roofedEnclosedTiles: 0,
          rating: 'None'
        };
      }
      let hpSum = 0;
      let maxSum = 0;
      for (const p of pieces) {
        hpSum += p.hp;
        maxSum += p.maxHp;
      }
      let roofedEnclosed = 0;
      for (const k of this.enclosedTiles) {
        const cell = this.cells.get(k);
        if (cell && cell.roof) roofedEnclosed++;
      }
      const avg = maxSum > 0 ? Math.round((hpSum / maxSum) * 100) : 0;
      let rating = 'Fragile';
      if (roofedEnclosed >= 1 && avg >= 75) rating = 'Strong';
      else if (roofedEnclosed >= 1) rating = 'Intact';
      else if (pieces.length >= 4) rating = 'Incomplete';

      return {
        pieceCount: pieces.length,
        avgDurability: avg,
        enclosedTiles: this.enclosedTiles.size,
        roofedEnclosedTiles: roofedEnclosed,
        rating
      };
    }

    update(dt, player) {
      // Auto-close doors after player steps away, decay hit timers
      for (const cell of this.cells.values()) {
        for (const layer of ['floor', 'structure', 'roof']) {
          const p = cell[layer];
          if (!p) continue;
          if (p.hitTimer > 0) p.hitTimer = Math.max(0, p.hitTimer - dt);
        }
        if (cell.structure && cell.structure.type === 'door') {
          const door = cell.structure;
          if (player) {
            const c = this.world.tileToWorldCenter(door.col, door.row);
            const dist = Math.hypot(player.x - c.x, player.y - c.y);
            if (dist < TILE_SIZE * 0.72) {
              door.isOpen = true;
              door.openTimer = 0.6;
            } else if (door.openTimer > 0) {
              door.openTimer -= dt;
              if (door.openTimer <= 0) {
                door.isOpen = false;
              }
            }
          }
        }
      }
    }

    serialize() {
      return {
        nextId: this.nextId,
        pieces: this.getAllPieces().map(p => ({ ...p }))
      };
    }

    restore(data) {
      this.cells.clear();
      this.enclosedTiles.clear();
      if (!data || !Array.isArray(data.pieces)) return;
      this.nextId = data.nextId || 1;
      for (const p of data.pieces) {
        const cell = this.ensureCell(p.col, p.row);
        cell[p.layer] = { ...p };
      }
      this.recomputeShelterMap();
    }
  }

  return BuildingSystem;
}));
