(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.StormShelter = root.StormShelter || {};
    root.StormShelter.Audio = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  class AudioSystem {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.masterGain = null;
      this.noiseBuffer = null;
      this.windGain = null;
      this.windFilter = null;
      this.rainGain = null;
      this.rainFilter = null;
      this.forestGain = null;
      this.ambientStarted = false;
      this.birdTimer = 3.5;
    }

    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        return;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 0.55 : 0;
      this.masterGain.connect(this.ctx.destination);

      // Create reusable 2-second pink/white noise buffer
      const sampleRate = this.ctx.sampleRate;
      const len = sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, len, sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.96300 * b1 + white * 0.2965164;
        b2 = 0.57000 * b2 + white * 1.0526913;
        data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.18;
      }

      this.startAmbientLayers();
    }

    setEnabled(enabled) {
      this.enabled = !!enabled;
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.enabled ? 0.55 : 0, this.ctx.currentTime, 0.06);
      }
    }

    startAmbientLayers() {
      if (this.ambientStarted || !this.ctx || !this.noiseBuffer) return;
      this.ambientStarted = true;

      // Wind bed (bandpass noise)
      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = this.noiseBuffer;
      windSrc.loop = true;
      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 340;
      this.windFilter.Q.value = 1.6;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.02;
      windSrc.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.masterGain);
      windSrc.start();

      // Rain bed (highpass/bandpass noise)
      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = this.noiseBuffer;
      rainSrc.loop = true;
      this.rainFilter = this.ctx.createBiquadFilter();
      this.rainFilter.type = 'bandpass';
      this.rainFilter.frequency.value = 1800;
      this.rainFilter.Q.value = 0.6;
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0;
      rainSrc.connect(this.rainFilter);
      this.rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.masterGain);
      rainSrc.start();
    }

    updateAmbient(dt, weather, sheltered) {
      if (!this.ctx || !this.enabled || !this.ambientStarted) return;
      const now = this.ctx.currentTime;
      const muffle = sheltered ? 0.42 : 1.0;

      const windLevel = Math.min(0.45, (weather ? weather.windSpeed : 0.1) * 0.28) * muffle;
      const windFreq = 260 + (weather ? weather.windSpeed : 0.1) * 420;
      this.windGain.gain.setTargetAtTime(windLevel, now, 0.2);
      this.windFilter.frequency.setTargetAtTime(sheltered ? windFreq * 0.65 : windFreq, now, 0.2);

      const rainLevel = (weather ? weather.rainIntensity : 0) * 0.36 * muffle;
      this.rainGain.gain.setTargetAtTime(rainLevel, now, 0.15);
      this.rainFilter.frequency.setTargetAtTime(sheltered ? 850 : 1900, now, 0.2);

      // Gentle forest bird chirps during calm sunny prep
      if (weather && !weather.isStormActive && weather.rainIntensity < 0.05 && weather.windSpeed < 0.45) {
        this.birdTimer -= dt;
        if (this.birdTimer <= 0) {
          this.playBirdChirp();
          this.birdTimer = 4 + Math.random() * 6;
        }
      }
    }

    playBirdChirp() {
      if (!this.ctx || !this.enabled) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const base = 1800 + Math.random() * 900;
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(base * 1.35, now + 0.07);
      osc.frequency.exponentialRampToValueAtTime(base * 0.9, now + 0.14);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.05, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.17);
    }

    play(name, volume = 1.0) {
      if (!this.enabled) return;
      this.init();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;

      switch (name) {
        case 'chop':
          this.playTone(130, 58, 0.12, 'triangle', 0.28 * volume);
          this.playNoiseBurst(900, 0.07, 0.16 * volume);
          break;
        case 'mine':
          this.playTone(540, 220, 0.11, 'square', 0.16 * volume);
          this.playNoiseBurst(2400, 0.06, 0.18 * volume);
          break;
        case 'rustle':
          this.playNoiseBurst(1600, 0.14, 0.18 * volume);
          break;
        case 'water':
          this.playTone(320, 620, 0.14, 'sine', 0.18 * volume);
          this.playNoiseBurst(1200, 0.12, 0.1 * volume);
          break;
        case 'craft':
          this.playTone(440, 660, 0.12, 'triangle', 0.18 * volume);
          setTimeout(() => this.playTone(660, 880, 0.15, 'triangle', 0.16 * volume), 70);
          break;
        case 'build':
          this.playTone(150, 75, 0.14, 'sine', 0.3 * volume);
          this.playNoiseBurst(600, 0.08, 0.16 * volume);
          break;
        case 'thunder':
          this.playNoiseBurst(120, 1.35, 0.55 * volume, 'lowpass');
          this.playTone(75, 34, 0.9, 'sawtooth', 0.18 * volume);
          break;
        case 'damage':
          this.playTone(110, 42, 0.22, 'sawtooth', 0.28 * volume);
          this.playNoiseBurst(420, 0.18, 0.24 * volume);
          break;
        case 'click':
          this.playTone(640, 500, 0.05, 'sine', 0.1 * volume);
          break;
        case 'error':
          this.playTone(210, 140, 0.14, 'sawtooth', 0.14 * volume);
          break;
        case 'victory':
          [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
            setTimeout(() => this.playTone(freq, freq, 0.35, 'triangle', 0.2 * volume), idx * 110);
          });
          break;
        case 'defeat':
          [329.63, 277.18, 220.0, 146.83].forEach((freq, idx) => {
            setTimeout(() => this.playTone(freq, freq * 0.94, 0.38, 'sawtooth', 0.16 * volume), idx * 160);
          });
          break;
        default:
          break;
      }
      void now;
    }

    playTone(startFreq, endFreq, duration, type, peakGain) {
      if (!this.ctx || !this.enabled) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(Math.max(20, startFreq), now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      g.gain.setValueAtTime(peakGain, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playNoiseBurst(freq, duration, peakGain, filterType = 'bandpass') {
      if (!this.ctx || !this.enabled || !this.noiseBuffer) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(freq, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(peakGain, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + duration);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.masterGain);
      src.start(now);
      src.stop(now + duration + 0.02);
    }
  }

  return AudioSystem;
}));
