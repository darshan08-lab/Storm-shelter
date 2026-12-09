(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./config'));
  } else {
    root.StormShelter = root.StormShelter || {};
    root.StormShelter.UI = factory(root.StormShelter.Config);
  }
}(typeof self !== 'undefined' ? self : this, function (Config) {
  'use strict';

  const { DIFFICULTIES, ITEMS, STRUCTURES, RECIPES } = Config;

  class UIManager {
    constructor(callbacks) {
      this.cb = callbacks;
      this.craftCategory = 'All';
      this.touchMode = 'auto'; // 'auto' | 'on' | 'off'
      this.joystickVector = { x: 0, y: 0 };
      this.mobileRunHeld = false;
      this.joyPointerId = null;
      this.lastHudTick = 0;

      this.cacheElements();
      this.bindEvents();
      this.bindMobileTouch();
      this.updateTouchVisibility();
    }

    cacheElements() {
      const $ = id => document.getElementById(id);
      this.el = {
        hud: $('hud'),
        menu: $('screen-menu'),
        crafting: $('screen-crafting'),
        inventory: $('screen-inventory'),
        pause: $('screen-pause'),
        settings: $('screen-settings'),
        howto: $('screen-howto'),
        gameover: $('screen-gameover'),
        victory: $('screen-victory'),

        menuDiffBadge: $('menu-diff-badge'),
        btnMenuPlay: $('btn-menu-play'),
        btnMenuContinue: $('btn-menu-continue'),
        btnMenuHowto: $('btn-menu-howto'),
        btnMenuSettings: $('btn-menu-settings'),
        btnMenuSound: $('btn-menu-sound'),

        barHealth: $('bar-health'),
        valHealth: $('val-health'),
        barHunger: $('bar-hunger'),
        valHunger: $('val-hunger'),
        barThirst: $('bar-thirst'),
        valThirst: $('val-thirst'),
        barEnergy: $('bar-energy'),
        valEnergy: $('val-energy'),
        barStamina: $('bar-stamina'),
        valStamina: $('val-stamina'),

        stormPhaseTag: $('storm-phase-tag'),
        stormCountdown: $('storm-countdown'),
        weatherLabel: $('weather-label'),
        windLabel: $('wind-label'),
        shelterPill: $('shelter-status-pill'),

        btnHudCraft: $('btn-hud-craft'),
        btnHudBuild: $('btn-hud-build'),
        btnHudInventory: $('btn-hud-inventory'),
        btnHudPause: $('btn-hud-pause'),
        btnQuickEat: $('btn-quick-eat'),
        btnQuickDrink: $('btn-quick-drink'),
        quickFoodCount: $('quick-food-count'),
        quickWaterCount: $('quick-water-count'),
        resourceStrip: $('resource-strip'),
        toastContainer: $('toast-container'),

        buildPanel: $('build-panel'),
        buildPalette: $('build-palette'),
        btnBuildRotate: $('btn-build-rotate'),
        btnBuildConfirm: $('btn-build-confirm'),
        btnBuildCancel: $('btn-build-cancel'),

        craftCategories: $('craft-categories'),
        craftCampfireStatus: $('craft-campfire-status'),
        craftFeedback: $('craft-feedback'),
        craftList: $('craft-list'),
        btnCloseCrafting: $('btn-close-crafting'),

        inventoryGrid: $('inventory-grid'),
        btnCloseInventory: $('btn-close-inventory'),

        btnPauseResume: $('btn-pause-resume'),
        btnPauseSave: $('btn-pause-save'),
        btnPauseSettings: $('btn-pause-settings'),
        btnPauseRestart: $('btn-pause-restart'),
        btnPauseMenu: $('btn-pause-menu'),

        btnCloseSettings: $('btn-close-settings'),
        diffOpts: Array.from(document.querySelectorAll('.diff-opt')),
        diffDesc: $('diff-desc'),
        sliderPrepTime: $('slider-prep-time'),
        lblPrepTime: $('lbl-prep-time'),
        btnSettingSound: $('btn-setting-sound'),
        btnSettingParticles: $('btn-setting-particles'),
        btnSettingTouch: $('btn-setting-touch'),

        btnCloseHowto: $('btn-close-howto'),

        gameoverCause: $('gameover-cause'),
        gameoverStats: $('gameover-stats'),
        btnOverRetry: $('btn-over-retry'),
        btnOverMenu: $('btn-over-menu'),

        victoryStats: $('victory-stats'),
        btnVicRestart: $('btn-vic-restart'),
        btnVicMenu: $('btn-vic-menu'),

        mobileControls: $('mobile-controls'),
        joystickZone: $('joystick-zone'),
        joystickBase: $('joystick-base'),
        joystickKnob: $('joystick-knob'),
        mBtnInv: $('m-btn-inv'),
        mBtnCraft: $('m-btn-craft'),
        mBtnBuild: $('m-btn-build'),
        mBtnRun: $('m-btn-run'),
        mBtnGather: $('m-btn-gather'),
        mBtnInteract: $('m-btn-interact')
      };
    }

    bindEvents() {
      const e = this.el;
      e.btnMenuPlay.addEventListener('click', () => this.cb.startNewGame());
      e.btnMenuContinue.addEventListener('click', () => this.cb.continueGame());
      e.btnMenuHowto.addEventListener('click', () => this.showModal('howto'));
      e.btnMenuSettings.addEventListener('click', () => this.showModal('settings'));
      e.btnMenuSound.addEventListener('click', () => this.cb.toggleSound());

      e.btnHudCraft.addEventListener('click', () => this.cb.toggleScreen('crafting'));
      e.btnHudBuild.addEventListener('click', () => this.cb.toggleBuildMode());
      e.btnHudInventory.addEventListener('click', () => this.cb.toggleScreen('inventory'));
      e.btnHudPause.addEventListener('click', () => this.cb.togglePause());

      e.btnQuickEat.addEventListener('click', () => this.cb.quickEat());
      e.btnQuickDrink.addEventListener('click', () => this.cb.quickDrink());

      e.btnBuildRotate.addEventListener('click', () => this.cb.rotateBuild());
      e.btnBuildConfirm.addEventListener('click', () => this.cb.confirmBuild());
      e.btnBuildCancel.addEventListener('click', () => this.cb.cancelBuild());

      e.btnCloseCrafting.addEventListener('click', () => this.cb.closeModals());
      e.btnCloseInventory.addEventListener('click', () => this.cb.closeModals());
      e.btnCloseSettings.addEventListener('click', () => this.cb.closeSettings());
      e.btnCloseHowto.addEventListener('click', () => this.cb.closeModals());

      e.btnPauseResume.addEventListener('click', () => this.cb.resumeGame());
      e.btnPauseSave.addEventListener('click', () => this.cb.saveGame());
      e.btnPauseSettings.addEventListener('click', () => this.showModal('settings'));
      e.btnPauseRestart.addEventListener('click', () => this.cb.startNewGame());
      e.btnPauseMenu.addEventListener('click', () => this.cb.returnToMenu());

      e.btnOverRetry.addEventListener('click', () => this.cb.startNewGame());
      e.btnOverMenu.addEventListener('click', () => this.cb.returnToMenu());
      e.btnVicRestart.addEventListener('click', () => this.cb.startNewGame());
      e.btnVicMenu.addEventListener('click', () => this.cb.returnToMenu());

      e.diffOpts.forEach(btn => {
        btn.addEventListener('click', () => {
          this.cb.setDifficulty(btn.dataset.diff);
        });
      });

      e.sliderPrepTime.addEventListener('input', () => {
        const val = parseInt(e.sliderPrepTime.value, 10);
        this.cb.setCustomPrepSeconds(val);
      });

      e.btnSettingSound.addEventListener('click', () => this.cb.toggleSound());
      e.btnSettingParticles.addEventListener('click', () => this.cb.toggleParticles());
      e.btnSettingTouch.addEventListener('click', () => {
        const next = this.touchMode === 'auto' ? 'on' : this.touchMode === 'on' ? 'off' : 'auto';
        this.touchMode = next;
        this.updateTouchVisibility();
        e.btnSettingTouch.textContent = next.toUpperCase();
      });

      window.addEventListener('resize', () => this.updateTouchVisibility());
    }

    bindMobileTouch() {
      const e = this.el;

      const updateJoystick = (clientX, clientY) => {
        const rect = e.joystickBase.getBoundingClientRect();
        const cx = rect.left + rect.width * 0.5;
        const cy = rect.top + rect.height * 0.5;
        const maxR = rect.width * 0.42;
        let dx = clientX - cx;
        let dy = clientY - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > maxR) {
          dx = (dx / dist) * maxR;
          dy = (dy / dist) * maxR;
        }
        e.joystickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
        this.joystickVector.x = Math.abs(dx) < 6 ? 0 : dx / maxR;
        this.joystickVector.y = Math.abs(dy) < 6 ? 0 : dy / maxR;
      };

      const resetJoystick = () => {
        this.joyPointerId = null;
        this.joystickVector.x = 0;
        this.joystickVector.y = 0;
        e.joystickKnob.style.transform = 'translate(0px, 0px)';
      };

      e.joystickZone.addEventListener('pointerdown', ev => {
        ev.preventDefault();
        this.joyPointerId = ev.pointerId;
        e.joystickZone.setPointerCapture(ev.pointerId);
        updateJoystick(ev.clientX, ev.clientY);
      });

      e.joystickZone.addEventListener('pointermove', ev => {
        if (ev.pointerId !== this.joyPointerId) return;
        updateJoystick(ev.clientX, ev.clientY);
      });

      e.joystickZone.addEventListener('pointerup', ev => {
        if (ev.pointerId === this.joyPointerId) resetJoystick();
      });
      e.joystickZone.addEventListener('pointercancel', ev => {
        if (ev.pointerId === this.joyPointerId) resetJoystick();
      });

      e.mBtnRun.addEventListener('pointerdown', ev => {
        ev.preventDefault();
        this.mobileRunHeld = !this.mobileRunHeld;
        e.mBtnRun.classList.toggle('active', this.mobileRunHeld);
      });

      e.mBtnGather.addEventListener('pointerdown', ev => {
        ev.preventDefault();
        this.cb.mobileGather();
      });

      e.mBtnInteract.addEventListener('pointerdown', ev => {
        ev.preventDefault();
        this.cb.mobileAction();
      });

      e.mBtnBuild.addEventListener('click', () => this.cb.toggleBuildMode());
      e.mBtnCraft.addEventListener('click', () => this.cb.toggleScreen('crafting'));
      e.mBtnInv.addEventListener('click', () => this.cb.toggleScreen('inventory'));
    }

    updateTouchVisibility() {
      const isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0 || window.innerWidth <= 900;
      const show = this.touchMode === 'on' || (this.touchMode === 'auto' && isTouch);
      this.el.mobileControls.classList.toggle('hidden', !show);
    }

    showScreen(name) {
      const screens = ['menu', 'crafting', 'inventory', 'pause', 'settings', 'howto', 'gameover', 'victory'];
      for (const s of screens) {
        this.el[s].classList.toggle('hidden', s !== name);
      }
      this.el.hud.classList.toggle('hidden', name === 'menu');
    }

    showModal(name) {
      const modals = ['crafting', 'inventory', 'pause', 'settings', 'howto', 'gameover', 'victory'];
      for (const m of modals) {
        this.el[m].classList.toggle('hidden', m !== name);
      }
    }

    hideAllModals() {
      const modals = ['crafting', 'inventory', 'pause', 'settings', 'howto', 'gameover', 'victory'];
      for (const m of modals) {
        this.el[m].classList.add('hidden');
      }
    }

    syncSettingsUI(settings, hasSave) {
      const e = this.el;
      const diff = DIFFICULTIES[settings.difficulty] || DIFFICULTIES.hard;
      e.menuDiffBadge.textContent = diff.label.toUpperCase();
      e.menuDiffBadge.className = `diff-pill ${diff.id}`;
      e.btnMenuContinue.classList.toggle('hidden', !hasSave);
      e.btnMenuSound.textContent = `Sound: ${settings.soundEnabled ? 'ON' : 'OFF'}`;
      e.btnSettingSound.textContent = settings.soundEnabled ? 'ON' : 'OFF';
      e.btnSettingParticles.textContent = settings.particlesHigh ? 'ON' : 'ECO';
      e.diffOpts.forEach(b => b.classList.toggle('active', b.dataset.diff === diff.id));
      e.diffDesc.textContent = `${diff.description} (Prep: ${diff.prepSeconds}s, Storm: ${diff.stormSeconds}s)`;
      e.sliderPrepTime.value = settings.customPrepSeconds || 0;
      e.lblPrepTime.textContent = settings.customPrepSeconds > 0
        ? `${settings.customPrepSeconds}s (Custom)`
        : `Difficulty Default (${diff.prepSeconds}s)`;
    }

    formatTime(seconds) {
      const s = Math.max(0, Math.ceil(seconds));
      const m = Math.floor(s / 60);
      const rem = s % 60;
      return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    }

    updateHUD(state) {
      const now = performance.now();
      if (now - this.lastHudTick < 90) return;
      this.lastHudTick = now;

      const { survival, weather, building, inventory, player, buildMode } = state;
      const e = this.el;

      const setBar = (bar, valEl, val) => {
        const pct = Math.max(0, Math.min(100, Math.round(val)));
        bar.style.width = `${pct}%`;
        valEl.textContent = pct;
      };

      setBar(e.barHealth, e.valHealth, survival.health);
      setBar(e.barHunger, e.valHunger, survival.hunger);
      setBar(e.barThirst, e.valThirst, survival.thirst);
      setBar(e.barEnergy, e.valEnergy, survival.energy);
      setBar(e.barStamina, e.valStamina, survival.stamina);

      if (weather.isStormActive) {
        e.stormPhaseTag.textContent = 'STORM';
        e.stormPhaseTag.className = 'phase-tag storm';
        e.stormCountdown.textContent = this.formatTime(weather.stormRemaining);
      } else {
        e.stormPhaseTag.textContent = 'PREP';
        e.stormPhaseTag.className = weather.prepRemaining < 35 ? 'phase-tag warning' : 'phase-tag';
        e.stormCountdown.textContent = this.formatTime(weather.prepRemaining);
      }

      e.weatherLabel.textContent = weather.stageLabel;
      e.windLabel.textContent = `Wind: ${weather.getWindCompassLabel()}`;

      const shelter = building.getShelterAtWorld(player.x, player.y);
      e.shelterPill.textContent = shelter.status;
      e.shelterPill.className = 'shelter-pill ' + (
        shelter.status === 'Sheltered' ? 'sheltered' :
        (shelter.rainProtection > 0.3 || shelter.windProtection > 0.3) ? 'partial' : 'exposed'
      );

      e.btnHudBuild.classList.toggle('active', !!buildMode);

      // Resource strip
      const keys = ['wood', 'stone', 'leaves', 'fiber', 'rope', 'raw_water', 'repair_tools'];
      e.resourceStrip.innerHTML = keys.map(id => {
        const item = ITEMS[id];
        return `<div class="res-chip" title="${item.name}">${item.icon}<span>${inventory.getCount(id)}</span><span class="lbl">${item.name.split(' ')[0]}</span></div>`;
      }).join('');

      const foodCount = inventory.getCount('berries') + inventory.getCount('warm_meal');
      const waterCount = inventory.getCount('clean_water');
      e.quickFoodCount.textContent = foodCount;
      e.quickWaterCount.textContent = waterCount;
    }

    renderBuildPalette(inventory, selectedType, crafting) {
      this.el.buildPalette.innerHTML = Object.keys(STRUCTURES).map(type => {
        const def = STRUCTURES[type];
        const item = ITEMS[type];
        const held = inventory.getCount(type);
        const canQuick = crafting.canCraft(type, false).ok;
        const recipe = RECIPES.find(r => r.id === type);
        const reqText = recipe
          ? Object.entries(recipe.ingredients).map(([k, v]) => `${v}${ITEMS[k].icon}`).join(' ')
          : '';
        return `
          <div class="build-card ${selectedType === type ? 'selected' : ''}" data-build="${type}">
            <div class="b-icon">${item.icon}</div>
            <div class="b-name">${def.name}</div>
            <div class="b-count ${held > 0 ? 'has' : ''}">Held: ${held}</div>
            <button class="b-quick" data-quickcraft="${type}" ${canQuick ? '' : 'disabled'}>+1 (${reqText})</button>
          </div>
        `;
      }).join('');

      this.el.buildPalette.querySelectorAll('.build-card').forEach(card => {
        card.addEventListener('click', ev => {
          if (ev.target.dataset.quickcraft) return;
          this.cb.selectBuildType(card.dataset.build);
        });
      });

      this.el.buildPalette.querySelectorAll('.b-quick').forEach(btn => {
        btn.addEventListener('click', ev => {
          ev.stopPropagation();
          this.cb.quickCraftStructure(btn.dataset.quickcraft);
        });
      });
    }

    setBuildPanelVisible(visible) {
      this.el.buildPanel.classList.toggle('hidden', !visible);
    }

    renderCrafting(craftingSystem, nearCampfire, feedbackMsg = '', isErr = false) {
      const e = this.el;
      e.craftCampfireStatus.textContent = nearCampfire
        ? '🔥 Campfire nearby — water purification & cooking unlocked!'
        : 'Walk near a placed Campfire to purify water or roast berries.';

      if (feedbackMsg) {
        e.craftFeedback.textContent = feedbackMsg;
        e.craftFeedback.className = isErr ? 'feedback-line err' : 'feedback-line';
      }

      const cats = ['All', 'Tools', 'Materials', 'Shelter', 'Stations', 'Supplies'];
      e.craftCategories.innerHTML = cats.map(c =>
        `<button class="tab-btn ${this.craftCategory === c ? 'active' : ''}" data-cat="${c}">${c}</button>`
      ).join('');
      e.craftCategories.querySelectorAll('.tab-btn').forEach(b => {
        b.addEventListener('click', () => {
          this.craftCategory = b.dataset.cat;
          this.renderCrafting(craftingSystem, nearCampfire);
        });
      });

      const list = craftingSystem.getRecipeStatusList(nearCampfire)
        .filter(r => this.craftCategory === 'All' || r.category === this.craftCategory);

      e.craftList.innerHTML = list.map(r => {
        const reqs = r.ingredientList.map(ing =>
          `<span class="req-tag ${ing.owned >= ing.needed ? 'ok' : 'miss'}">${ing.icon} ${ing.owned}/${ing.needed} ${ing.name}</span>`
        ).join('');
        return `
          <div class="craft-item">
            <div>
              <div class="craft-head">
                <span class="craft-name">${r.outputIcon} ${r.outputName}${r.amount > 1 ? ` ×${r.amount}` : ''}</span>
                <span class="craft-owned">Held: ${r.ownedCount}</span>
              </div>
              <p class="craft-desc">${r.description}</p>
            </div>
            <div>
              <div class="craft-reqs">${reqs}</div>
              <button class="btn small primary" style="width:100%;margin-top:8px;" data-recipe="${r.id}" ${r.canCraft ? '' : 'disabled'}>
                ${r.canCraft ? 'Craft' : r.reason}
              </button>
            </div>
          </div>
        `;
      }).join('');

      e.craftList.querySelectorAll('button[data-recipe]').forEach(btn => {
        btn.addEventListener('click', () => {
          this.cb.craftRecipe(btn.dataset.recipe);
        });
      });
    }

    renderInventory(inventory) {
      const entries = inventory.getEntries();
      if (entries.length === 0) {
        this.el.inventoryGrid.innerHTML = '<p style="color:#94a3b8;">Your pack is empty. Gather wood, stones, and berries outside.</p>';
        return;
      }

      this.el.inventoryGrid.innerHTML = entries.map(item => `
        <div class="inv-card">
          <div class="inv-top">
            <span>${item.icon} ${item.name}</span>
            <span>×${item.count}</span>
          </div>
          <div class="inv-desc">${item.description}</div>
          ${item.category === 'consumable'
            ? `<button class="btn small accent" data-consume="${item.id}">Use</button>`
            : item.category === 'structure'
              ? `<button class="btn small primary" data-place="${item.id}">Place</button>`
              : ''}
        </div>
      `).join('');

      this.el.inventoryGrid.querySelectorAll('button[data-consume]').forEach(btn => {
        btn.addEventListener('click', () => this.cb.consumeItem(btn.dataset.consume));
      });
      this.el.inventoryGrid.querySelectorAll('button[data-place]').forEach(btn => {
        btn.addEventListener('click', () => {
          this.cb.closeModals();
          this.cb.selectBuildType(btn.dataset.place, true);
        });
      });
    }

    showGameOver(cause, survivalTime, summary) {
      this.el.gameoverCause.textContent = `Cause of Failure: ${cause}`;
      this.el.gameoverStats.innerHTML = `
        <div><strong>Time Survived:</strong> ${this.formatTime(survivalTime)}</div>
        <div><strong>Structures Built:</strong> ${summary.pieceCount}</div>
        <div><strong>Shelter Rating:</strong> ${summary.rating}</div>
      `;
      this.showModal('gameover');
    }

    showVictory(survivalTime, summary, inventory, difficultyLabel) {
      const remaining = inventory.getEntries()
        .slice(0, 6)
        .map(i => `${i.icon}${i.count}`)
        .join(' ');
      this.el.victoryStats.innerHTML = `
        <div><strong>Difficulty:</strong> ${difficultyLabel}</div>
        <div><strong>Survival Duration:</strong> ${this.formatTime(survivalTime)}</div>
        <div><strong>Shelter Condition:</strong> ${summary.avgDurability}% (${summary.rating}, ${summary.pieceCount} pieces)</div>
        <div><strong>Resources Remaining:</strong> ${remaining || 'None'}</div>
      `;
      this.showModal('victory');
    }

    toast(message, kind = 'normal') {
      if (!message) return;
      const div = document.createElement('div');
      div.className = `toast ${kind}`;
      div.textContent = message;
      this.el.toastContainer.appendChild(div);
      while (this.el.toastContainer.children.length > 3) {
        this.el.toastContainer.removeChild(this.el.toastContainer.firstChild);
      }
      setTimeout(() => {
        if (div.parentNode) div.parentNode.removeChild(div);
      }, 2800);
    }
  }

  return UIManager;
}));
