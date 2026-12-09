(function () {
  'use strict';

  const S = window.StormShelter;
  if (!S) return;

  const {
    Config,
    World,
    Inventory,
    Crafting,
    Building,
    Player,
    Survival,
    Weather,
    StormPhysics,
    Audio,
    Save,
    Renderer,
    UI
  } = S;

  class StormShelterGame {
    constructor() {
      this.canvas = document.getElementById('game-canvas');
      this.audio = new Audio();
      this.renderer = new Renderer(this.canvas);
      this.settings = Save.loadSettings();
      this.audio.setEnabled(this.settings.soundEnabled);
      this.renderer.highParticles = this.settings.particlesHigh;

      this.gameState = 'menu'; // 'menu' | 'playing' | 'paused' | 'modal' | 'ended'
      this.activeModal = null;
      this.buildMode = false;
      this.selectedBuildType = 'foundation';
      this.buildRotation = 0;

      this.keys = new Set();
      this.lastFrameTime = performance.now();
      this.autoSaveTimer = 0;
      this.prevStage = 'sunny';

      this.world = null;
      this.inventory = null;
      this.crafting = null;
      this.building = null;
      this.player = null;
      this.survival = null;
      this.weather = null;
      this.stormPhysics = null;

      this.ui = new UI({
        startNewGame: () => this.startNewGame(),
        continueGame: () => this.continueGame(),
        toggleSound: () => this.toggleSound(),
        toggleParticles: () => this.toggleParticles(),
        setDifficulty: d => this.setDifficulty(d),
        setCustomPrepSeconds: s => this.setCustomPrepSeconds(s),
        toggleScreen: name => this.toggleModal(name),
        toggleBuildMode: () => this.toggleBuildMode(),
        togglePause: () => this.togglePause(),
        resumeGame: () => this.resumeGame(),
        saveGame: () => this.saveProgress(true),
        returnToMenu: () => this.returnToMenu(),
        closeModals: () => this.closeModals(),
        closeSettings: () => this.closeSettings(),
        craftRecipe: id => this.craftRecipe(id),
        consumeItem: id => this.consumeItem(id),
        quickEat: () => this.quickEat(),
        quickDrink: () => this.quickDrink(),
        selectBuildType: (type, enterBuild) => this.selectBuildType(type, enterBuild),
        quickCraftStructure: type => this.quickCraftStructure(type),
        rotateBuild: () => this.rotateBuild(),
        confirmBuild: () => this.confirmBuild(),
        cancelBuild: () => this.cancelBuild(),
        mobileGather: () => this.handleGatherAction(),
        mobileAction: () => this.handleContextualAction()
      });

      this.ui.syncSettingsUI(this.settings, Save.hasSavedGame());
      this.ui.showScreen('menu');

      this.bindInputs();
      window.addEventListener('resize', () => this.renderer.resize());
      requestAnimationFrame(ts => this.loop(ts));
    }

    bindInputs() {
      window.addEventListener('keydown', ev => {
        const code = ev.code;
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
          if (this.gameState !== 'menu') ev.preventDefault();
        }
        this.keys.add(code);

        if (this.gameState === 'menu' || this.gameState === 'ended') return;

        if (code === 'Escape') {
          if (this.activeModal) {
            this.closeModals();
          } else if (this.buildMode) {
            this.cancelBuild();
          } else {
            this.togglePause();
          }
          return;
        }

        if (this.gameState === 'paused') return;

        if (code === 'KeyC') {
          this.toggleModal('crafting');
        } else if (code === 'KeyI') {
          this.toggleModal('inventory');
        } else if (code === 'KeyB') {
          if (this.activeModal) this.closeModals();
          this.toggleBuildMode();
        } else if (code === 'KeyR' && this.buildMode && !this.activeModal) {
          this.rotateBuild();
        } else if (code === 'KeyE' && !this.activeModal) {
          this.handleGatherAction();
        } else if (code === 'Space' && !this.activeModal) {
          this.handleContextualAction();
        }
      });

      window.addEventListener('keyup', ev => {
        this.keys.delete(ev.code);
      });

      window.addEventListener('blur', () => {
        this.keys.clear();
      });

      // Canvas click to place structure at clicked nearby tile in Build Mode
      this.canvas.addEventListener('pointerdown', ev => {
        this.audio.init();
        if (this.gameState !== 'playing' || this.activeModal) return;
        if (!this.buildMode) return;
        if (ev.pointerType === 'touch') return; // mobile uses Place button or joystick

        const rect = this.canvas.getBoundingClientRect();
        const worldX = (ev.clientX - rect.left) + this.renderer.camX;
        const worldY = (ev.clientY - rect.top) + this.renderer.camY;
        const tile = this.world.worldToTile(worldX, worldY);
        const pTile = this.world.worldToTile(this.player.x, this.player.y);

        if (Math.hypot(tile.col - pTile.col, tile.row - pTile.row) <= 2.6) {
          this.placeAtTile(tile.col, tile.row);
        } else {
          this.confirmBuild();
        }
      });
    }

    initWorldAndSystems(difficultyId, seed = null) {
      const diff = Config.DIFFICULTIES[difficultyId] || Config.DIFFICULTIES.hard;
      this.world = new World(diff.id, seed);
      this.inventory = new Inventory(diff.startingItems);
      this.crafting = new Crafting(this.inventory);
      this.building = new Building(this.world, this.inventory);
      this.player = new Player(this.world);
      this.survival = new Survival(diff.id);
      const customPrep = this.settings.customPrepSeconds > 0 ? this.settings.customPrepSeconds : null;
      this.weather = new Weather(diff.id, customPrep);
      this.stormPhysics = new StormPhysics(diff.id);
      this.renderer.camInitialized = false;
      this.buildMode = false;
      this.activeModal = null;
      this.prevStage = this.weather.stage;
    }

    startNewGame() {
      this.audio.init();
      this.audio.play('click');
      this.initWorldAndSystems(this.settings.difficulty);
      this.gameState = 'playing';
      this.ui.hideAllModals();
      this.ui.showScreen('hud');
      this.ui.setBuildPanelVisible(false);
      this.ui.toast('Gather resources & build a strong shelter before the storm hits!', 'warn');
    }

    continueGame() {
      const data = Save.loadGame();
      if (!data) {
        this.ui.toast('No saved game found.', 'danger');
        return;
      }
      this.audio.init();
      this.audio.play('click');
      this.initWorldAndSystems(data.difficulty || 'hard', data.world ? data.world.seed : null);
      this.world.restore(data.world);
      this.inventory.restore(data.inventory);
      this.building.restore(data.building);
      this.player.restore(data.player);
      this.survival.restore(data.survival);
      this.weather.restore(data.weather);
      this.stormPhysics.restore(data.stormPhysics);
      this.prevStage = this.weather.stage;
      this.gameState = 'playing';
      this.ui.hideAllModals();
      this.ui.showScreen('hud');
      this.ui.setBuildPanelVisible(false);
      this.ui.toast('Saved survival restored!', 'good');
    }

    saveProgress(notify = false) {
      if (!this.world || this.gameState === 'menu' || this.gameState === 'ended') return;
      const ok = Save.saveGame({
        difficulty: this.world.difficultyId,
        world: this.world.serialize(),
        inventory: this.inventory.serialize(),
        building: this.building.serialize(),
        player: this.player.serialize(),
        survival: this.survival.serialize(),
        weather: this.weather.serialize(),
        stormPhysics: this.stormPhysics.serialize()
      });
      if (notify) {
        this.audio.play(ok ? 'craft' : 'error');
        this.ui.toast(ok ? 'Progress saved!' : 'Could not save progress.', ok ? 'good' : 'danger');
      }
    }

    setDifficulty(diffId) {
      if (!Config.DIFFICULTIES[diffId]) return;
      this.audio.play('click');
      this.settings.difficulty = diffId;
      Save.saveSettings(this.settings);
      this.ui.syncSettingsUI(this.settings, Save.hasSavedGame());
    }

    setCustomPrepSeconds(sec) {
      this.settings.customPrepSeconds = sec;
      Save.saveSettings(this.settings);
      this.ui.syncSettingsUI(this.settings, Save.hasSavedGame());
    }

    toggleSound() {
      this.settings.soundEnabled = !this.settings.soundEnabled;
      this.audio.setEnabled(this.settings.soundEnabled);
      Save.saveSettings(this.settings);
      this.ui.syncSettingsUI(this.settings, Save.hasSavedGame());
      if (this.settings.soundEnabled) this.audio.play('click');
    }

    toggleParticles() {
      this.audio.play('click');
      this.settings.particlesHigh = !this.settings.particlesHigh;
      this.renderer.highParticles = this.settings.particlesHigh;
      Save.saveSettings(this.settings);
      this.ui.syncSettingsUI(this.settings, Save.hasSavedGame());
    }

    toggleModal(name) {
      if (this.gameState === 'menu' || this.gameState === 'ended') return;
      this.audio.play('click');
      if (this.activeModal === name) {
        this.closeModals();
        return;
      }
      this.activeModal = name;
      this.gameState = 'modal';
      if (name === 'crafting') {
        const nearFire = this.building.isNearCampfire(this.player.x, this.player.y);
        this.ui.renderCrafting(this.crafting, nearFire);
      } else if (name === 'inventory') {
        this.ui.renderInventory(this.inventory);
      }
      this.ui.showModal(name);
    }

    closeModals() {
      this.activeModal = null;
      this.ui.hideAllModals();
      if (this.world && !this.survival.dead && !this.weather.stormSurvived) {
        this.gameState = 'playing';
      }
    }

    closeSettings() {
      this.ui.el.settings.classList.add('hidden');
      if (this.world && this.gameState === 'paused') {
        this.ui.showModal('pause');
      } else if (!this.world || this.gameState === 'menu') {
        this.ui.showScreen('menu');
      } else {
        this.closeModals();
      }
    }

    togglePause() {
      if (this.gameState === 'playing' || this.gameState === 'modal') {
        this.audio.play('click');
        this.activeModal = null;
        this.gameState = 'paused';
        this.ui.showModal('pause');
      } else if (this.gameState === 'paused') {
        this.resumeGame();
      }
    }

    resumeGame() {
      this.audio.play('click');
      this.ui.hideAllModals();
      this.gameState = 'playing';
    }

    returnToMenu() {
      this.audio.play('click');
      this.saveProgress(false);
      this.gameState = 'menu';
      this.activeModal = null;
      this.buildMode = false;
      this.ui.hideAllModals();
      this.ui.syncSettingsUI(this.settings, Save.hasSavedGame());
      this.ui.showScreen('menu');
    }

    toggleBuildMode() {
      if (this.gameState !== 'playing' && this.gameState !== 'modal') return;
      this.audio.play('click');
      if (this.activeModal) this.closeModals();
      this.buildMode = !this.buildMode;
      this.ui.setBuildPanelVisible(this.buildMode);
      if (this.buildMode) {
        this.ui.renderBuildPalette(this.inventory, this.selectedBuildType, this.crafting);
      }
    }

    selectBuildType(type, enterBuild = false) {
      this.audio.play('click');
      this.selectedBuildType = type;
      if (enterBuild) {
        this.buildMode = true;
        this.ui.setBuildPanelVisible(true);
      }
      this.ui.renderBuildPalette(this.inventory, this.selectedBuildType, this.crafting);
    }

    quickCraftStructure(type) {
      const res = this.crafting.craft(type, false);
      this.audio.play(res.ok ? 'craft' : 'error');
      this.ui.toast(res.message, res.ok ? 'good' : 'danger');
      this.ui.renderBuildPalette(this.inventory, this.selectedBuildType, this.crafting);
    }

    rotateBuild() {
      this.audio.play('click');
      this.buildRotation = (this.buildRotation + 1) % 4;
    }

    confirmBuild() {
      if (!this.buildMode || this.gameState !== 'playing') return;
      const target = this.player.getTargetBuildTile();
      this.placeAtTile(target.col, target.row);
    }

    placeAtTile(col, row) {
      const res = this.building.place(this.selectedBuildType, col, row, this.buildRotation, this.player);
      this.audio.play(res.ok ? 'build' : 'error');
      if (res.ok) {
        const pos = this.world.tileToWorldCenter(col, row);
        this.renderer.spawnBurst(pos.x, pos.y, '#d97706', 10);
        this.renderer.spawnFloatingText(pos.x, pos.y, `Placed ${Config.STRUCTURES[this.selectedBuildType].name}`, '#6ee7b7');
        this.ui.renderBuildPalette(this.inventory, this.selectedBuildType, this.crafting);
      } else {
        this.ui.toast(res.message, 'warn');
      }
    }

    cancelBuild() {
      this.audio.play('click');
      this.buildMode = false;
      this.ui.setBuildPanelVisible(false);
    }

    craftRecipe(recipeId) {
      const nearFire = this.building.isNearCampfire(this.player.x, this.player.y);
      const res = this.crafting.craft(recipeId, nearFire);
      this.audio.play(res.ok ? 'craft' : 'error');
      this.ui.renderCrafting(this.crafting, nearFire, res.message, !res.ok);
    }

    consumeItem(itemId) {
      const res = this.survival.consumeItem(itemId, this.inventory);
      this.audio.play(res.ok ? 'craft' : 'error');
      this.ui.toast(res.message, res.ok ? 'good' : 'warn');
      if (this.activeModal === 'inventory') {
        this.ui.renderInventory(this.inventory);
      }
    }

    quickEat() {
      if (this.inventory.has('warm_meal')) return this.consumeItem('warm_meal');
      if (this.inventory.has('berries')) return this.consumeItem('berries');
      this.ui.toast('No edible food in pack!', 'warn');
    }

    quickDrink() {
      if (this.inventory.has('clean_water')) return this.consumeItem('clean_water');
      if (this.inventory.has('raw_water')) {
        this.ui.toast('Boil Raw Water at a Campfire first!', 'warn');
      } else {
        this.ui.toast('No Clean Water! Gather from pond or Rain Collector.', 'warn');
      }
    }

    handleGatherAction() {
      if (this.gameState !== 'playing') return;
      const res = this.player.performGather(this.building, this.inventory, this.survival);
      this.processActionResult(res);
    }

    handleContextualAction() {
      if (this.gameState !== 'playing') return;
      if (this.buildMode) {
        this.confirmBuild();
        return;
      }
      const res = this.player.performInteract(this.building, this.inventory, this.survival);
      this.processActionResult(res);
    }

    processActionResult(res) {
      if (!res) return;
      if (res.sound) this.audio.play(res.sound);
      if (res.floatingText) {
        this.renderer.spawnFloatingText(res.x, res.y, res.floatingText, res.ok ? '#fde047' : '#fca5a5');
      }
      const burstColor = res.nodeType === 'rock' ? '#94a3b8' :
        res.nodeType === 'bush' ? '#4ade80' :
        res.type === 'water' || res.type === 'collector' ? '#38bdf8' : '#d97706';
      this.renderer.spawnBurst(res.x, res.y, burstColor, res.type === 'gather_complete' ? 12 : 5);
      if (res.message && res.type !== 'gather_hit') {
        this.ui.toast(res.message, res.ok ? 'good' : 'warn');
      }
    }

    getMovementInput() {
      let dx = this.ui.joystickVector.x;
      let dy = this.ui.joystickVector.y;

      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) dx -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) dx += 1;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) dy -= 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) dy += 1;

      const wantRun = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.ui.mobileRunHeld;
      return { dx, dy, wantRun };
    }

    loop(ts) {
      const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastFrameTime) / 1000));
      this.lastFrameTime = ts;

      if (this.gameState === 'playing') {
        this.update(dt);
      }

      if (this.world && this.gameState !== 'menu') {
        this.renderer.render({
          world: this.world,
          player: this.player,
          building: this.building,
          weather: this.weather,
          stormPhysics: this.stormPhysics,
          inventory: this.inventory,
          buildMode: this.buildMode,
          selectedBuildType: this.selectedBuildType,
          buildRotation: this.buildRotation
        });
      }

      requestAnimationFrame(nextTs => this.loop(nextTs));
    }

    update(dt) {
      const { dx, dy, wantRun } = this.getMovementInput();

      this.weather.update(dt);
      this.player.move(dx, dy, wantRun, dt, this.building, this.survival, this.weather);
      this.building.update(dt, this.player);

      const shelter = this.building.getShelterAtWorld(this.player.x, this.player.y);
      const nearFire = this.building.isNearCampfire(this.player.x, this.player.y);
      const pTile = this.world.worldToTile(this.player.x, this.player.y);
      const flood = this.world.getFloodLevel(pTile.col, pTile.row);

      this.survival.update(dt, this.player, shelter, nearFire, this.weather, flood);
      this.stormPhysics.update(dt, this.world, this.building, this.player, this.survival, this.weather);
      this.renderer.updateEffects(dt, this.weather);
      this.audio.updateAmbient(dt, this.weather, shelter.enclosed && shelter.hasRoof);

      // Weather transition announcements & lightning thunder
      if (this.weather.stage !== this.prevStage) {
        this.prevStage = this.weather.stage;
        if (this.weather.stage === 'warning') {
          this.ui.toast('Storm Warning! Finish your walls and roof!', 'warn');
        } else if (this.weather.stage === 'final') {
          this.ui.toast('Gale winds rising! Get inside your shelter!', 'danger');
        } else if (this.weather.stage === 'storm') {
          this.ui.toast('THE STORM HAS ARRIVED! Repair any damage!', 'danger');
          this.renderer.triggerShake(8, 0.4);
        }
      }

      if (this.weather.justPlayedThunder) {
        this.audio.play('thunder', this.weather.thunderVolume);
        this.renderer.triggerShake(4, 0.25);
      }

      // Storm physics events
      const events = this.stormPhysics.popEvents();
      for (const ev of events) {
        if (ev.type === 'structure_broken') {
          this.audio.play('damage');
          this.renderer.triggerShake(7, 0.3);
          this.renderer.spawnBurst(ev.x, ev.y, '#ef4444', 14);
          this.ui.toast(`${ev.name} collapsed in the storm!`, 'danger');
        } else if (ev.type === 'hazard_hit_player') {
          this.audio.play('damage');
          this.renderer.triggerShake(10, 0.35);
          this.ui.toast('Struck by falling tree debris!', 'danger');
        } else if (ev.type === 'hazard_blocked') {
          this.audio.play('build');
          this.renderer.spawnBurst(ev.x, ev.y, '#facc15', 8);
          this.ui.toast('Shelter roof deflected falling debris!', 'warn');
        }
      }

      // Periodic auto-save
      this.autoSaveTimer += dt;
      if (this.autoSaveTimer >= 20) {
        this.autoSaveTimer = 0;
        this.saveProgress(false);
      }

      this.ui.updateHUD({
        survival: this.survival,
        weather: this.weather,
        building: this.building,
        inventory: this.inventory,
        player: this.player,
        buildMode: this.buildMode
      });

      // End conditions
      if (this.survival.dead) {
        this.gameState = 'ended';
        this.audio.play('defeat');
        Save.clearSave();
        this.ui.showGameOver(this.survival.causeOfDeath, this.weather.elapsedTime, this.building.getSummary());
      } else if (this.weather.stormSurvived) {
        this.gameState = 'ended';
        this.audio.play('victory');
        Save.clearSave();
        this.ui.showVictory(
          this.weather.elapsedTime,
          this.building.getSummary(),
          this.inventory,
          this.world.difficulty.label
        );
      }
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    window.stormShelterGame = new StormShelterGame();
  });
}());
