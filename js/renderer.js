(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./config'));
  } else {
    root.StormShelter = root.StormShelter || {};
    root.StormShelter.Renderer = factory(root.StormShelter.Config);
  }
}(typeof self !== 'undefined' ? self : this, function (Config) {
  'use strict';

  const { TILE_SIZE, TERRAIN, WORLD_WIDTH, WORLD_HEIGHT, STRUCTURES } = Config;

  const TERRAIN_COLORS = {
    [TERRAIN.GRASS]: '#3a6b35',
    [TERRAIN.CLEARING]: '#4d8242',
    [TERRAIN.HIGHLAND]: '#4c7548',
    [TERRAIN.MUD]: '#5c4938',
    [TERRAIN.SHALLOW]: '#3e6d73',
    [TERRAIN.WATER]: '#214d63'
  };

  const MAX_RAIN = 240;
  const MAX_LEAVES = 50;
  const MAX_FX = 64;
  const MAX_TEXT = 24;
  const MAX_CLOUDS = 12;

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.viewWidth = 800;
      this.viewHeight = 600;
      this.dpr = 1;
      this.camX = 0;
      this.camY = 0;
      this.camInitialized = false;
      this.shakeTime = 0;
      this.shakeMag = 0;
      this.highParticles = true;

      // Pre-allocated particle pools (zero GC during gameplay)
      this.rainPool = Array.from({ length: MAX_RAIN }, () => ({
        x: Math.random() * 1400,
        y: Math.random() * 900,
        len: 12 + Math.random() * 14,
        speed: 520 + Math.random() * 240
      }));

      this.leafPool = Array.from({ length: MAX_LEAVES }, () => ({
        x: Math.random() * 1400,
        y: Math.random() * 900,
        size: 3 + Math.random() * 3.5,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 6,
        phase: Math.random() * Math.PI * 2
      }));

      this.fxPool = Array.from({ length: MAX_FX }, () => ({
        active: false,
        x: 0, y: 0, vx: 0, vy: 0,
        life: 0, maxLife: 0.4,
        size: 3, color: '#fff'
      }));

      this.textPool = Array.from({ length: MAX_TEXT }, () => ({
        active: false,
        x: 0, y: 0, vy: -32,
        life: 0, maxLife: 1.1,
        text: '', color: '#fef08a'
      }));

      this.clouds = Array.from({ length: MAX_CLOUDS }, (_, i) => ({
        x: (i * 340) % WORLD_WIDTH,
        y: ((i * 257) % WORLD_HEIGHT),
        rx: 140 + (i % 4) * 55,
        ry: 90 + (i % 3) * 35
      }));

      this.resize();
    }

    resize() {
      const rect = this.canvas.parentElement
        ? this.canvas.parentElement.getBoundingClientRect()
        : { width: window.innerWidth, height: window.innerHeight };
      this.viewWidth = Math.max(300, Math.floor(rect.width));
      this.viewHeight = Math.max(300, Math.floor(rect.height));
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      this.canvas.width = Math.floor(this.viewWidth * this.dpr);
      this.canvas.height = Math.floor(this.viewHeight * this.dpr);
    }

    triggerShake(mag = 6, duration = 0.25) {
      this.shakeMag = Math.max(this.shakeMag, mag);
      this.shakeTime = Math.max(this.shakeTime, duration);
    }

    spawnBurst(x, y, color, count = 8) {
      let spawned = 0;
      for (let i = 0; i < MAX_FX && spawned < count; i++) {
        const p = this.fxPool[i];
        if (!p.active) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 40 + Math.random() * 90;
          p.active = true;
          p.x = x;
          p.y = y;
          p.vx = Math.cos(ang) * spd;
          p.vy = Math.sin(ang) * spd;
          p.life = 0.35 + Math.random() * 0.25;
          p.maxLife = p.life;
          p.size = 2.5 + Math.random() * 3;
          p.color = color;
          spawned++;
        }
      }
    }

    spawnFloatingText(x, y, text, color = '#fde047') {
      if (!text) return;
      for (let i = 0; i < MAX_TEXT; i++) {
        const t = this.textPool[i];
        if (!t.active) {
          t.active = true;
          t.x = x;
          t.y = y - 10;
          t.vy = -34;
          t.life = 1.2;
          t.maxLife = 1.2;
          t.text = text;
          t.color = color;
          return;
        }
      }
    }

    updateEffects(dt, weather) {
      if (this.shakeTime > 0) {
        this.shakeTime = Math.max(0, this.shakeTime - dt);
        if (this.shakeTime === 0) this.shakeMag = 0;
      }

      // Update FX particles
      for (let i = 0; i < MAX_FX; i++) {
        const p = this.fxPool[i];
        if (!p.active) continue;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.92;
        p.vy *= 0.92;
        p.life -= dt;
        if (p.life <= 0) p.active = false;
      }

      // Update floating texts
      for (let i = 0; i < MAX_TEXT; i++) {
        const t = this.textPool[i];
        if (!t.active) continue;
        t.y += t.vy * dt;
        t.life -= dt;
        if (t.life <= 0) t.active = false;
      }

      // Move cloud shadows with wind
      const wx = Math.cos(weather.windAngle) * (25 + weather.windSpeed * 85);
      const wy = Math.sin(weather.windAngle) * (25 + weather.windSpeed * 85);
      for (let i = 0; i < MAX_CLOUDS; i++) {
        const c = this.clouds[i];
        c.x = (c.x + wx * dt + WORLD_WIDTH) % WORLD_WIDTH;
        c.y = (c.y + wy * dt + WORLD_HEIGHT) % WORLD_HEIGHT;
      }

      // Screen-space rain pool
      if (weather.rainIntensity > 0.02) {
        const windDx = Math.cos(weather.windAngle) * (120 + weather.windSpeed * 260);
        const activeCount = Math.floor((this.highParticles ? MAX_RAIN : 110) * weather.rainIntensity);
        for (let i = 0; i < activeCount; i++) {
          const r = this.rainPool[i];
          r.x += windDx * dt;
          r.y += r.speed * (0.85 + weather.rainIntensity * 0.45) * dt;
          if (r.y > this.viewHeight + 20) {
            r.y = -20;
            r.x = Math.random() * (this.viewWidth + 240) - 120;
          }
          if (r.x > this.viewWidth + 40) r.x -= this.viewWidth + 80;
          if (r.x < -40) r.x += this.viewWidth + 80;
        }
      }

      // Flying leaves pool
      if (weather.windSpeed > 0.22) {
        const leafCount = Math.min(MAX_LEAVES, Math.floor(weather.windSpeed * (this.highParticles ? 34 : 16)));
        const lvx = Math.cos(weather.windAngle) * (90 + weather.windSpeed * 240);
        const lvy = Math.sin(weather.windAngle) * (90 + weather.windSpeed * 240);
        for (let i = 0; i < leafCount; i++) {
          const l = this.leafPool[i];
          l.x += (lvx + Math.sin(weather.elapsedTime * 3 + l.phase) * 30) * dt;
          l.y += (lvy + Math.cos(weather.elapsedTime * 2.5 + l.phase) * 24) * dt;
          l.rot += l.rotSpeed * dt;
          if (l.x > this.viewWidth + 20) l.x = -20;
          if (l.x < -20) l.x = this.viewWidth + 20;
          if (l.y > this.viewHeight + 20) l.y = -20;
          if (l.y < -20) l.y = this.viewHeight + 20;
        }
      }
    }

    render(state) {
      const { world, player, building, weather, stormPhysics, inventory, buildMode, selectedBuildType, buildRotation } = state;
      const ctx = this.ctx;
      const w = this.viewWidth;
      const h = this.viewHeight;

      // Smooth camera follow
      const targetCamX = Math.max(0, Math.min(WORLD_WIDTH - w, player.x - w * 0.5));
      const targetCamY = Math.max(0, Math.min(WORLD_HEIGHT - h, player.y - h * 0.5));
      if (!this.camInitialized) {
        this.camX = targetCamX;
        this.camY = targetCamY;
        this.camInitialized = true;
      } else {
        this.camX += (targetCamX - this.camX) * 0.14;
        this.camY += (targetCamY - this.camY) * 0.14;
      }

      let shakeX = 0, shakeY = 0;
      if (this.shakeTime > 0) {
        shakeX = (Math.random() - 0.5) * this.shakeMag * 2;
        shakeY = (Math.random() - 0.5) * this.shakeMag * 2;
      }

      ctx.save();
      ctx.scale(this.dpr, this.dpr);

      ctx.fillStyle = '#182b1d';
      ctx.fillRect(0, 0, w, h);

      const camLeft = this.camX + shakeX;
      const camTop = this.camY + shakeY;

      ctx.save();
      ctx.translate(-camLeft, -camTop);

      // Visible tile bounds
      const startCol = Math.max(0, Math.floor(camLeft / TILE_SIZE) - 1);
      const endCol = Math.min(world.cols - 1, Math.ceil((camLeft + w) / TILE_SIZE) + 1);
      const startRow = Math.max(0, Math.floor(camTop / TILE_SIZE) - 1);
      const endRow = Math.min(world.rows - 1, Math.ceil((camTop + h) / TILE_SIZE) + 1);

      // 1. Terrain & Floodwater
      this.drawTerrain(ctx, world, startCol, endCol, startRow, endRow, weather.elapsedTime);

      // 2. Foundations (Floor Layer)
      for (let r = startRow; r <= endRow; r++) {
        for (let c = startCol; c <= endCol; c++) {
          const cell = building.getCell(c, r);
          if (cell && cell.floor) {
            this.drawStructure(ctx, cell.floor, world, weather, false);
          }
        }
      }

      // 3. Nearest interactable prompt highlight
      const nearestNode = world.getNearestInteractableNode(player.x, player.y, 68);
      if (nearestNode && !buildMode) {
        ctx.save();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(nearestNode.x, nearestNode.y, nearestNode.radius + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 4. World Nodes (non-trees first, then structures, then player, then tree canopies)
      for (let i = 0; i < world.nodes.length; i++) {
        const n = world.nodes[i];
        if (n.depleted) continue;
        if (n.col < startCol - 1 || n.col > endCol + 1 || n.row < startRow - 1 || n.row > endRow + 1) continue;
        if (n.type !== 'tree') {
          this.drawWorldNode(ctx, n, weather);
        }
      }

      // 5. Ground Structures (walls, doors, supports, campfires, collectors)
      for (let r = startRow; r <= endRow; r++) {
        for (let c = startCol; c <= endCol; c++) {
          const cell = building.getCell(c, r);
          if (cell && cell.structure) {
            this.drawStructure(ctx, cell.structure, world, weather, false);
          }
        }
      }

      // 6. Player
      this.drawPlayer(ctx, player, inventory);

      // 7. Tree trunks & swaying canopies (rendered over player lightly for canopy depth)
      for (let i = 0; i < world.nodes.length; i++) {
        const n = world.nodes[i];
        if (n.depleted || n.type !== 'tree') continue;
        if (n.col < startCol - 1 || n.col > endCol + 1 || n.row < startRow - 1 || n.row > endRow + 1) continue;
        this.drawTree(ctx, n, weather);
      }

      // 8. Roof Panels (cut away semi-transparent when player is sheltered or building)
      const playerShelter = building.getShelterAtWorld(player.x, player.y);
      const cutawayRoofs = playerShelter.enclosed || playerShelter.hasRoof || buildMode;
      for (let r = startRow; r <= endRow; r++) {
        for (let c = startCol; c <= endCol; c++) {
          const cell = building.getCell(c, r);
          if (cell && cell.roof) {
            this.drawStructure(ctx, cell.roof, world, weather, cutawayRoofs);
          }
        }
      }

      // 9. Building placement preview
      if (buildMode && selectedBuildType) {
        this.drawBuildPreview(ctx, world, building, player, selectedBuildType, buildRotation);
      }

      // 10. Storm Falling-Tree Hazards
      this.drawHazards(ctx, stormPhysics);

      // 11. World FX & Floating Texts
      this.drawWorldFX(ctx);

      // 12. Drifting Cloud Shadows
      this.drawCloudShadows(ctx, camLeft, camTop, w, h, weather);

      ctx.restore(); // end camera transform

      // 13. Screen-Space Storm Darkness, Campfire Warm Glow, Rain, Leaves, Lightning
      this.drawAtmosphereOverlay(ctx, w, h, camLeft, camTop, building, weather);

      ctx.restore(); // end DPR
    }

    drawTerrain(ctx, world, startCol, endCol, startRow, endRow, time) {
      for (let r = startRow; r <= endRow; r++) {
        for (let c = startCol; c <= endCol; c++) {
          const t = world.getTerrain(c, r);
          const x = c * TILE_SIZE;
          const y = r * TILE_SIZE;
          ctx.fillStyle = TERRAIN_COLORS[t] || TERRAIN_COLORS[TERRAIN.GRASS];
          ctx.fillRect(x, y, TILE_SIZE + 0.5, TILE_SIZE + 0.5);

          // Subtle deterministic micro-detail
          const hash = ((c * 73856093) ^ (r * 19349663)) & 255;
          if (t === TERRAIN.GRASS || t === TERRAIN.CLEARING) {
            if (hash < 85) {
              ctx.fillStyle = t === TERRAIN.CLEARING ? 'rgba(134, 239, 172, 0.14)' : 'rgba(22, 101, 52, 0.25)';
              ctx.fillRect(x + (hash % 32) + 6, y + ((hash * 3) % 30) + 6, 3, 6);
              ctx.fillRect(x + (hash % 32) + 10, y + ((hash * 3) % 30) + 8, 3, 4);
            }
          } else if (t === TERRAIN.MUD) {
            if (hash < 110) {
              ctx.fillStyle = 'rgba(41, 30, 22, 0.35)';
              ctx.beginPath();
              ctx.ellipse(x + 24, y + 24, 10 + (hash % 8), 6 + (hash % 5), 0.3, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (t === TERRAIN.WATER || t === TERRAIN.SHALLOW) {
            const wave = Math.sin(time * 2.1 + c * 0.8 + r * 0.6) * 3;
            ctx.fillStyle = 'rgba(186, 230, 253, 0.16)';
            ctx.fillRect(x + 10 + wave, y + 16 + (hash % 12), 16, 2);
          } else if (t === TERRAIN.HIGHLAND) {
            if (hash < 70) {
              ctx.fillStyle = 'rgba(203, 213, 225, 0.2)';
              ctx.fillRect(x + (hash % 28) + 8, y + ((hash * 5) % 28) + 8, 5, 4);
            }
          }

          // Floodwater overlay
          const flood = world.getFloodLevel(c, r);
          if (flood > 0.05) {
            ctx.fillStyle = `rgba(37, 99, 138, ${Math.min(0.65, flood * 0.72)})`;
            ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
            if (flood > 0.28) {
              const ripple = Math.sin(time * 3.5 + c + r) * 4;
              ctx.fillStyle = 'rgba(186, 230, 253, 0.25)';
              ctx.fillRect(x + 8 + ripple, y + 20, 18, 2);
            }
          }
        }
      }
    }

    drawWorldNode(ctx, n, weather) {
      ctx.save();
      let shakeX = 0;
      if (n.hitTimer > 0) {
        n.hitTimer = Math.max(0, n.hitTimer - 0.016);
        shakeX = Math.sin(n.hitTimer * 85) * 3;
      }
      ctx.translate(n.x + shakeX, n.y);

      // Shadow
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.ellipse(2, 6, n.radius * 0.95, n.radius * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();

      if (n.type === 'rock') {
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.moveTo(-14, 6);
        ctx.lineTo(-11, -10);
        ctx.lineTo(3, -15);
        ctx.lineTo(15, -5);
        ctx.lineTo(12, 11);
        ctx.lineTo(-4, 13);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#94a3b8';
        ctx.beginPath();
        ctx.moveTo(-9, -7);
        ctx.lineTo(2, -12);
        ctx.lineTo(9, -4);
        ctx.lineTo(-2, 1);
        ctx.closePath();
        ctx.fill();
      } else if (n.type === 'bush') {
        const sway = Math.sin(weather.elapsedTime * (2 + weather.windSpeed * 5) + n.swayOffset) * (1.2 + weather.windSpeed * 4);
        ctx.translate(sway, 0);
        ctx.fillStyle = '#166534';
        ctx.beginPath();
        ctx.arc(-5, 2, 10, 0, Math.PI * 2);
        ctx.arc(6, 1, 9, 0, Math.PI * 2);
        ctx.arc(0, -5, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#22c55e';
        ctx.beginPath();
        ctx.arc(-3, -4, 6, 0, Math.PI * 2);
        ctx.arc(5, 0, 5, 0, Math.PI * 2);
        ctx.fill();
        if (n.hasBerries) {
          ctx.fillStyle = '#e11d48';
          [[-6, -2], [3, -6], [6, 3], [-1, 5], [0, -1]].forEach(([bx, by]) => {
            ctx.beginPath();
            ctx.arc(bx, by, 2.3, 0, Math.PI * 2);
            ctx.fill();
          });
        }
      } else if (n.type === 'log') {
        ctx.rotate(n.variant * 0.4 - 0.4);
        ctx.fillStyle = '#78350f';
        ctx.fillRect(-16, -6, 32, 12);
        ctx.fillStyle = '#92400e';
        ctx.fillRect(-14, -4, 28, 4);
        ctx.fillStyle = '#d97706';
        ctx.beginPath();
        ctx.arc(16, 0, 5.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (n.type === 'crate') {
        ctx.fillStyle = '#92400e';
        ctx.fillRect(-15, -14, 30, 28);
        ctx.strokeStyle = '#451a03';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(-15, -14, 30, 28);
        ctx.beginPath();
        ctx.moveTo(-15, -14);
        ctx.lineTo(15, 14);
        ctx.moveTo(15, -14);
        ctx.lineTo(-15, 14);
        ctx.stroke();
        // Supply marker
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(-4, -4, 8, 8);
      }

      // HP bar if damaged
      if (n.hp < n.maxHp) {
        this.drawMiniBar(ctx, -14, -n.radius - 9, 28, 4, n.hp / n.maxHp, '#facc15');
      }
      ctx.restore();
    }

    drawTree(ctx, n, weather) {
      ctx.save();
      let shakeX = 0;
      if (n.hitTimer > 0) {
        n.hitTimer = Math.max(0, n.hitTimer - 0.016);
        shakeX = Math.sin(n.hitTimer * 85) * 3.5;
      }
      ctx.translate(n.x + shakeX, n.y);

      // Ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.beginPath();
      ctx.ellipse(5, 9, 19 * n.scale, 12 * n.scale, 0, 0, Math.PI * 2);
      ctx.fill();

      // Trunk
      ctx.fillStyle = '#5c3416';
      ctx.fillRect(-5, -4, 10, 14);

      // Wind sway
      const swayAmt = (1.5 + weather.windSpeed * 8.5) * Math.sin(weather.elapsedTime * (2.2 + weather.windSpeed * 3.5) + n.swayOffset);
      const windPushX = Math.cos(weather.windAngle) * weather.windSpeed * 6 + swayAmt;
      const windPushY = Math.sin(weather.windAngle) * weather.windSpeed * 4;

      ctx.translate(windPushX, windPushY - 12);
      const r = 21 * n.scale;
      ctx.fillStyle = n.variant === 0 ? '#14532d' : '#166534';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = n.variant === 0 ? '#15803d' : '#16a34a';
      ctx.beginPath();
      ctx.arc(-3, -4, r * 0.72, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(-5, -6, r * 0.36, 0, Math.PI * 2);
      ctx.fill();

      if (n.hp < n.maxHp) {
        this.drawMiniBar(ctx, -16, -r - 8, 32, 4, n.hp / n.maxHp, '#fb923c');
      }
      ctx.restore();
    }

    drawStructure(ctx, piece, world, weather, cutawayRoof) {
      const center = world.tileToWorldCenter(piece.col, piece.row);
      const half = TILE_SIZE * 0.5;
      const hpRatio = piece.hp / piece.maxHp;

      ctx.save();
      ctx.translate(center.x, center.y);
      if (piece.hitTimer > 0) {
        ctx.translate(Math.sin(piece.hitTimer * 90) * 2.5, 0);
      }

      if (piece.type === 'foundation') {
        ctx.fillStyle = '#7c4a21';
        ctx.fillRect(-half + 1, -half + 1, TILE_SIZE - 2, TILE_SIZE - 2);
        ctx.strokeStyle = '#451a03';
        ctx.lineWidth = 1.5;
        for (let y = -half + 10; y < half; y += 12) {
          ctx.beginPath();
          ctx.moveTo(-half + 2, y);
          ctx.lineTo(half - 2, y);
          ctx.stroke();
        }
        ctx.strokeRect(-half + 1, -half + 1, TILE_SIZE - 2, TILE_SIZE - 2);
      } else if (piece.type === 'wall') {
        ctx.fillStyle = '#92400e';
        ctx.fillRect(-half + 2, -half + 2, TILE_SIZE - 4, TILE_SIZE - 4);
        ctx.fillStyle = '#b45309';
        ctx.fillRect(-half + 6, -half + 6, TILE_SIZE - 12, TILE_SIZE - 12);
        ctx.strokeStyle = '#451a03';
        ctx.lineWidth = 2;
        ctx.strokeRect(-half + 2, -half + 2, TILE_SIZE - 4, TILE_SIZE - 4);
        // Orientation beam
        ctx.save();
        ctx.rotate((piece.rotation * Math.PI) / 2);
        ctx.fillStyle = '#78350f';
        ctx.fillRect(-half + 4, -4, TILE_SIZE - 8, 8);
        ctx.restore();
      } else if (piece.type === 'door') {
        // Doorway frame
        ctx.fillStyle = '#5c2d0c';
        ctx.fillRect(-half + 2, -half + 2, 10, TILE_SIZE - 4);
        ctx.fillRect(half - 12, -half + 2, 10, TILE_SIZE - 4);
        // Swinging door leaf
        ctx.save();
        ctx.translate(-half + 12, 0);
        if (piece.isOpen) {
          ctx.rotate(-Math.PI * 0.45);
        }
        ctx.fillStyle = '#d97706';
        ctx.fillRect(0, -5, TILE_SIZE - 24, 10);
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(TILE_SIZE - 30, -2, 3, 4);
        ctx.restore();
      } else if (piece.type === 'support') {
        ctx.strokeStyle = '#d97706';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(-half + 8, -half + 8);
        ctx.lineTo(half - 8, half - 8);
        ctx.moveTo(half - 8, -half + 8);
        ctx.lineTo(-half + 8, half - 8);
        ctx.stroke();
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.arc(0, 0, 7, 0, Math.PI * 2);
        ctx.fill();
      } else if (piece.type === 'campfire') {
        // Stone ring
        ctx.fillStyle = '#475569';
        for (let a = 0; a < 6; a++) {
          const ang = (a / 6) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(Math.cos(ang) * 13, Math.sin(ang) * 13, 5, 0, Math.PI * 2);
          ctx.fill();
        }
        // Logs
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-10, -8);
        ctx.lineTo(10, 8);
        ctx.moveTo(10, -8);
        ctx.lineTo(-10, 8);
        ctx.stroke();
        // Animated flame
        const flicker = Math.sin(weather.elapsedTime * 16 + piece.id) * 2.5;
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.arc(0, -1, 9 + flicker * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(0, -2 + flicker * 0.2, 5, 0, Math.PI * 2);
        ctx.fill();
      } else if (piece.type === 'collector') {
        ctx.fillStyle = '#78350f';
        ctx.fillRect(-16, -16, 32, 32);
        ctx.fillStyle = '#15803d';
        ctx.beginPath();
        ctx.arc(0, 0, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0284c7';
        const fillR = Math.max(3, (piece.waterStored / 5) * 11);
        ctx.beginPath();
        ctx.arc(0, 0, fillR, 0, Math.PI * 2);
        ctx.fill();
        if (piece.waterStored >= 1) {
          ctx.fillStyle = '#e0f2fe';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`${Math.floor(piece.waterStored)}💧`, 0, -18);
        }
      } else if (piece.type === 'roof') {
        ctx.globalAlpha = cutawayRoof ? 0.22 : 0.94;
        ctx.fillStyle = '#6b3e1b';
        ctx.fillRect(-half - 2, -half - 2, TILE_SIZE + 4, TILE_SIZE + 4);
        ctx.strokeStyle = '#3f220d';
        ctx.lineWidth = 2;
        ctx.strokeRect(-half - 2, -half - 2, TILE_SIZE + 4, TILE_SIZE + 4);
        ctx.rotate((piece.rotation * Math.PI) / 2);
        ctx.strokeStyle = '#a16207';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(-half, 0);
        ctx.lineTo(half, 0);
        ctx.stroke();
        if (piece.unsupported) {
          ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
          ctx.lineWidth = 2;
          ctx.strokeRect(-half + 3, -half + 3, TILE_SIZE - 6, TILE_SIZE - 6);
        }
      }

      // Reinforced badge dot
      if (piece.reinforced && piece.layer === 'structure' && piece.type !== 'support') {
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(half - 6, -half + 6, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Damage bar & crack indicator
      if (hpRatio < 0.92 && !(piece.type === 'roof' && cutawayRoof)) {
        const barColor = hpRatio > 0.55 ? '#84cc16' : hpRatio > 0.3 ? '#facc15' : '#ef4444';
        this.drawMiniBar(ctx, -16, half - 7, 32, 4, hpRatio, barColor);
      }

      ctx.restore();
    }

    drawPlayer(ctx, player, inventory) {
      ctx.save();
      const bob = player.isMoving ? Math.sin(player.walkCycle * 2) * 1.8 : 0;
      ctx.translate(player.x, player.y + bob);

      // Shadow
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(0, 7 - bob, 13, 8, 0, 0, Math.PI * 2);
      ctx.fill();

      const angle = Math.atan2(player.facingY, player.facingX);
      ctx.rotate(angle);

      // Backpack
      ctx.fillStyle = '#78350f';
      ctx.fillRect(-13, -8, 7, 16);

      // Body / Jacket
      ctx.fillStyle = player.hitFlash > 0 ? '#ef4444' : '#ea580c';
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#7c2d12';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Swing arm / tool
      const swingOffset = player.swingTimer > 0 ? Math.sin((player.swingTimer / 0.24) * Math.PI) * 0.95 : 0;
      ctx.save();
      ctx.rotate(swingOffset);
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(11, 7, 4, 0, Math.PI * 2);
      ctx.fill();

      if (inventory.has('stone_hammer')) {
        ctx.fillStyle = '#78350f';
        ctx.fillRect(10, 5, 11, 3);
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(18, 1, 5, 10);
      } else if (inventory.has('wooden_axe')) {
        ctx.fillStyle = '#78350f';
        ctx.fillRect(10, 5, 11, 3);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(18, 2, 5, 8);
      }
      ctx.restore();

      // Head / Hood
      ctx.fillStyle = '#fed7aa';
      ctx.beginPath();
      ctx.arc(3, 0, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(0, 0, 6.5, Math.PI * 0.55, Math.PI * 1.45);
      ctx.fill();

      ctx.restore();
    }

    drawBuildPreview(ctx, world, building, player, buildType, rotation) {
      const target = player.getTargetBuildTile();
      const check = building.canPlace(buildType, target.col, target.row, player);
      const center = world.tileToWorldCenter(target.col, target.row);
      const half = TILE_SIZE * 0.5;
      const floodProne = world.isFloodProne(target.col, target.row);

      ctx.save();
      ctx.translate(center.x, center.y);
      ctx.fillStyle = check.ok ? 'rgba(34, 197, 94, 0.34)' : 'rgba(239, 68, 68, 0.36)';
      ctx.fillRect(-half, -half, TILE_SIZE, TILE_SIZE);
      ctx.strokeStyle = check.ok ? '#4ade80' : '#f87171';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(-half, -half, TILE_SIZE, TILE_SIZE);

      // Rotation arrow
      const def = STRUCTURES[buildType];
      if (def && def.rotatable) {
        ctx.save();
        ctx.rotate((rotation * Math.PI) / 2);
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.moveTo(14, 0);
        ctx.lineTo(4, -6);
        ctx.lineTo(4, 6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Label
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      const label = !check.ok ? check.reason : (floodProne ? '⚠ Flood-Prone Mud' : '✓ Safe Ground');
      ctx.fillText(label, 0, -half - 8);
      ctx.restore();
    }

    drawHazards(ctx, stormPhysics) {
      for (let i = 0; i < stormPhysics.hazards.length; i++) {
        const h = stormPhysics.hazards[i];
        ctx.save();
        ctx.translate(h.x, h.y);
        if (!h.impacted) {
          const prog = 1 - h.timer / h.maxTimer;
          ctx.fillStyle = `rgba(239, 68, 68, ${0.18 + prog * 0.25})`;
          ctx.beginPath();
          ctx.arc(0, 0, h.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(0, 0, h.radius * (1 - prog * 0.6), 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#fef08a';
          ctx.font = 'bold 14px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('⚠', 0, 5);
        } else {
          ctx.globalAlpha = Math.max(0, h.fade);
          ctx.fillStyle = '#5c3416';
          ctx.rotate(0.4);
          ctx.fillRect(-32, -6, 64, 12);
          ctx.fillStyle = '#14532d';
          ctx.beginPath();
          ctx.arc(20, 0, 18, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    drawWorldFX(ctx) {
      for (let i = 0; i < MAX_FX; i++) {
        const p = this.fxPool[i];
        if (!p.active) continue;
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
      }
      ctx.globalAlpha = 1;

      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      for (let i = 0; i < MAX_TEXT; i++) {
        const t = this.textPool[i];
        if (!t.active) continue;
        ctx.globalAlpha = Math.min(1, (t.life / t.maxLife) * 1.4);
        ctx.fillStyle = '#0f172a';
        ctx.fillText(t.text, t.x + 1, t.y + 1);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, t.x, t.y);
      }
      ctx.globalAlpha = 1;
    }

    drawCloudShadows(ctx, camLeft, camTop, w, h, weather) {
      if (weather.cloudCover < 0.12) return;
      const alpha = Math.min(0.28, weather.cloudCover * 0.24);
      ctx.fillStyle = `rgba(15, 23, 42, ${alpha})`;
      for (let i = 0; i < MAX_CLOUDS; i++) {
        const c = this.clouds[i];
        if (
          c.x + c.rx < camLeft || c.x - c.rx > camLeft + w ||
          c.y + c.ry < camTop || c.y - c.ry > camTop + h
        ) continue;
        ctx.beginPath();
        ctx.ellipse(c.x, c.y, c.rx, c.ry, 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawAtmosphereOverlay(ctx, w, h, camLeft, camTop, building, weather) {
      // Storm darkness
      if (weather.darkness > 0.02) {
        ctx.fillStyle = `rgba(6, 12, 26, ${weather.darkness})`;
        ctx.fillRect(0, 0, w, h);

        // Warm glow around campfires
        for (const piece of building.getAllPieces()) {
          if (piece.type !== 'campfire') continue;
          const sx = (piece.col + 0.5) * TILE_SIZE - camLeft;
          const sy = (piece.row + 0.5) * TILE_SIZE - camTop;
          if (sx < -160 || sx > w + 160 || sy < -160 || sy > h + 160) continue;
          const grad = ctx.createRadialGradient(sx, sy, 8, sx, sy, 130);
          grad.addColorStop(0, 'rgba(251, 146, 60, 0.36)');
          grad.addColorStop(1, 'rgba(251, 146, 60, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(sx, sy, 130, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Rain streaks
      if (weather.rainIntensity > 0.02) {
        const activeCount = Math.floor((this.highParticles ? MAX_RAIN : 110) * weather.rainIntensity);
        const slantX = Math.cos(weather.windAngle) * (8 + weather.windSpeed * 18);
        const slantY = 14 + weather.rainIntensity * 12;
        ctx.strokeStyle = `rgba(186, 230, 253, ${0.25 + weather.rainIntensity * 0.35})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (let i = 0; i < activeCount; i++) {
          const r = this.rainPool[i];
          ctx.moveTo(r.x, r.y);
          ctx.lineTo(r.x + slantX, r.y + slantY);
        }
        ctx.stroke();
      }

      // Flying leaves
      if (weather.windSpeed > 0.22) {
        const leafCount = Math.min(MAX_LEAVES, Math.floor(weather.windSpeed * (this.highParticles ? 34 : 16)));
        ctx.fillStyle = '#84cc16';
        for (let i = 0; i < leafCount; i++) {
          const l = this.leafPool[i];
          ctx.save();
          ctx.translate(l.x, l.y);
          ctx.rotate(l.rot);
          ctx.fillRect(-l.size, -l.size * 0.45, l.size * 2, l.size * 0.9);
          ctx.restore();
        }
      }

      // Lightning flash
      if (weather.lightningFlash > 0.01) {
        ctx.fillStyle = `rgba(224, 242, 254, ${weather.lightningFlash * 0.58})`;
        ctx.fillRect(0, 0, w, h);
      }
    }

    drawMiniBar(ctx, x, y, w, h, ratio, color) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
      ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
      ctx.fillStyle = color;
      ctx.fillRect(x, y, Math.max(0, w * Math.min(1, ratio)), h);
    }
  }

  return Renderer;
}));
