(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./config'));
  } else {
    root.StormShelter = root.StormShelter || {};
    root.StormShelter.Weather = factory(root.StormShelter.Config);
  }
}(typeof self !== 'undefined' ? self : this, function (Config) {
  'use strict';

  const { DIFFICULTIES } = Config;

  class WeatherSystem {
    constructor(difficultyId = 'hard', customPrepSeconds = null) {
      this.difficulty = DIFFICULTIES[difficultyId] || DIFFICULTIES.hard;
      this.prepTotal = customPrepSeconds && customPrepSeconds > 0
        ? customPrepSeconds
        : this.difficulty.prepSeconds;
      this.prepRemaining = this.prepTotal;

      this.stormTotal = this.difficulty.stormSeconds;
      this.stormRemaining = this.stormTotal;

      this.isStormActive = false;
      this.stormSurvived = false;
      this.elapsedTime = 0;

      this.stage = 'sunny';
      this.stageLabel = 'Sunny & Clear';

      this.windAngle = Math.PI * 0.25; // radians, direction wind blows TOWARDS
      this.windBaseAngle = Math.PI * 0.25;
      this.windSpeed = 0.12; // 0..1.5
      this.rainIntensity = 0; // 0..1
      this.stormIntensity = 0; // 0..1
      this.darkness = 0; // 0..0.72
      this.cloudCover = 0.15; // 0..1

      this.lightningFlash = 0; // 0..1
      this.lightningTimer = 8;
      this.pendingThunderDelay = -1;
      this.justStruckLightning = false;
      this.justPlayedThunder = false;
      this.thunderVolume = 0.5;
    }

    update(dt) {
      this.elapsedTime += dt;
      this.justStruckLightning = false;
      this.justPlayedThunder = false;

      if (this.lightningFlash > 0) {
        this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.2);
      }

      if (this.pendingThunderDelay >= 0) {
        this.pendingThunderDelay -= dt;
        if (this.pendingThunderDelay <= 0) {
          this.pendingThunderDelay = -1;
          this.justPlayedThunder = true;
        }
      }

      if (!this.isStormActive && !this.stormSurvived) {
        this.prepRemaining = Math.max(0, this.prepRemaining - dt);
        const ratio = this.prepTotal > 0 ? (this.prepRemaining / this.prepTotal) : 0;

        if (ratio > 0.65) {
          this.stage = 'sunny';
          this.stageLabel = 'Sunny & Calm';
          this.cloudCover = 0.15 + (1 - ratio) * 0.4;
          this.windSpeed = 0.12 + (1 - ratio) * 0.18;
          this.rainIntensity = 0;
          this.darkness = 0;
        } else if (ratio > 0.40) {
          this.stage = 'breeze';
          this.stageLabel = 'Clouds Gathering';
          const p = (0.65 - ratio) / 0.25;
          this.cloudCover = 0.30 + p * 0.35;
          this.windSpeed = 0.20 + p * 0.25;
          this.rainIntensity = 0;
          this.darkness = p * 0.14;
        } else if (ratio > 0.15) {
          this.stage = 'warning';
          this.stageLabel = 'Storm Warning';
          const p = (0.40 - ratio) / 0.25;
          this.cloudCover = 0.65 + p * 0.25;
          this.windSpeed = 0.45 + p * 0.25;
          this.rainIntensity = p > 0.5 ? (p - 0.5) * 0.45 : 0;
          this.darkness = 0.14 + p * 0.22;
          this.updateLightning(dt, 14, 0.35);
        } else {
          this.stage = 'final';
          this.stageLabel = 'Imminent Gale!';
          const p = (0.15 - ratio) / 0.15;
          this.cloudCover = 0.90 + p * 0.1;
          this.windSpeed = 0.70 + p * 0.35;
          this.rainIntensity = 0.22 + p * 0.35;
          this.darkness = 0.36 + p * 0.18;
          this.updateLightning(dt, 9, 0.55);
        }

        if (this.prepRemaining <= 0) {
          this.isStormActive = true;
          this.stage = 'storm';
          this.stageLabel = 'Severe Storm';
          this.triggerLightning(0.95);
        }
      } else if (this.isStormActive) {
        this.stormRemaining = Math.max(0, this.stormRemaining - dt);
        const progress = this.stormTotal > 0 ? 1 - (this.stormRemaining / this.stormTotal) : 1;

        // Intensity curve: rises quickly, peaks in middle/late storm, eases slightly in final 8%
        let curve = 0.55 + Math.sin(Math.min(1, progress * 1.1) * Math.PI * 0.85) * 0.55;
        if (progress > 0.9) {
          curve *= 1 - (progress - 0.9) * 3.2;
        }
        this.stormIntensity = Math.max(0.35, Math.min(1.15, curve));

        if (progress < 0.25) this.stageLabel = 'Storm Front';
        else if (progress < 0.75) this.stageLabel = 'Catastrophic Tempest';
        else if (progress < 0.92) this.stageLabel = 'Squall Fury';
        else this.stageLabel = 'Storm Subsiding';

        const gust = Math.sin(this.elapsedTime * 1.7) * 0.16 + Math.sin(this.elapsedTime * 0.43) * 0.12;
        this.windSpeed = Math.max(0.5, (0.75 + this.stormIntensity * 0.55 + gust) * this.difficulty.windMultiplier);
        this.rainIntensity = Math.min(1.0, 0.65 + this.stormIntensity * 0.35);
        this.cloudCover = 1.0;
        this.darkness = Math.min(0.68, 0.48 + this.stormIntensity * 0.18);

        this.updateLightning(dt, 6.5 - this.stormIntensity * 2.5, 0.9);

        if (this.stormRemaining <= 0) {
          this.isStormActive = false;
          this.stormSurvived = true;
          this.stage = 'cleared';
          this.stageLabel = 'Storm Cleared!';
          this.rainIntensity = 0.05;
          this.windSpeed = 0.15;
          this.darkness = 0.05;
        }
      }

      // Dynamic wind direction rotation + gust sway
      const rotSpeed = this.isStormActive ? 0.085 : 0.025;
      this.windBaseAngle = (this.windBaseAngle + rotSpeed * dt) % (Math.PI * 2);
      this.windAngle = this.windBaseAngle + Math.sin(this.elapsedTime * 0.9) * 0.22;
    }

    updateLightning(dt, avgInterval, thunderVol) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.triggerLightning(thunderVol);
        this.lightningTimer = Math.max(2.2, avgInterval * (0.55 + Math.random() * 0.9));
      }
    }

    triggerLightning(thunderVol = 0.85) {
      this.lightningFlash = 1.0;
      this.justStruckLightning = true;
      this.thunderVolume = thunderVol;
      this.pendingThunderDelay = 0.18 + Math.random() * 0.45;
    }

    getWindCompassLabel() {
      const deg = (((this.windAngle * 180) / Math.PI) % 360 + 360) % 360;
      const dirs = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
      return dirs[Math.round(deg / 45) % 8];
    }

    serialize() {
      return {
        prepTotal: this.prepTotal,
        prepRemaining: this.prepRemaining,
        stormTotal: this.stormTotal,
        stormRemaining: this.stormRemaining,
        isStormActive: this.isStormActive,
        stormSurvived: this.stormSurvived,
        elapsedTime: this.elapsedTime,
        windAngle: this.windAngle,
        windBaseAngle: this.windBaseAngle
      };
    }

    restore(data) {
      if (!data) return;
      for (const k of [
        'prepTotal',
        'prepRemaining',
        'stormTotal',
        'stormRemaining',
        'isStormActive',
        'stormSurvived',
        'elapsedTime',
        'windAngle',
        'windBaseAngle'
      ]) {
        if (data[k] !== undefined) this[k] = data[k];
      }
      this.update(0);
    }
  }

  return WeatherSystem;
}));
