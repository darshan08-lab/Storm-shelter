(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.StormShelter = root.StormShelter || {};
    root.StormShelter.Save = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SAVE_KEY = 'storm_shelter_save_v1';
  const SETTINGS_KEY = 'storm_shelter_settings_v1';

  const SaveSystem = {
    saveGame(state) {
      try {
        const payload = {
          version: 1,
          savedAt: Date.now(),
          ...state
        };
        localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
        return true;
      } catch (e) {
        return false;
      }
    },

    loadGame() {
      try {
        const raw = localStorage.getItem(SAVE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || parsed.version !== 1) return null;
        return parsed;
      } catch (e) {
        return null;
      }
    },

    hasSavedGame() {
      return !!this.loadGame();
    },

    clearSave() {
      try {
        localStorage.removeItem(SAVE_KEY);
      } catch (e) {
        // ignore
      }
    },

    saveSettings(settings) {
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      } catch (e) {
        // ignore
      }
    },

    loadSettings() {
      const defaults = {
        difficulty: 'hard',
        soundEnabled: true,
        customPrepSeconds: 0, // 0 = use difficulty default
        particlesHigh: true
      };
      try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        if (!raw) return defaults;
        return { ...defaults, ...JSON.parse(raw) };
      } catch (e) {
        return defaults;
      }
    }
  };

  return SaveSystem;
}));
