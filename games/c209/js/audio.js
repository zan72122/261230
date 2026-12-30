/**
 * js/audio.js
 * Web Audio API によるプロシージャル効果音シンセサイザ（外部音声ファイル不使用）
 */
(function (global) {
  'use strict';

  const HamsterJet = (global.HamsterJet = global.HamsterJet || {});

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.jetNoiseGain = null;
      this.jetFilter = null;
      this.ready = false;
    }

    unlock() {
      if (this.muted) return;
      try {
        if (!this.ctx) {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (!AudioCtx) return;
          this.ctx = new AudioCtx();
          this._setupContinuousJetSound();
        }
        if (this.ctx.state === 'suspended') {
          this.ctx.resume();
        }
        this.ready = true;
      } catch (e) {
        this.ready = false;
      }
    }

    setMuted(flag) {
      this.muted = !!flag;
      if (this.jetNoiseGain && this.ctx) {
        this.jetNoiseGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.05);
      }
    }

    toggleMute() {
      this.setMuted(!this.muted);
      if (!this.muted) this.unlock();
      return this.muted;
    }

    _setupContinuousJetSound() {
      if (!this.ctx) return;
      const sampleRate = this.ctx.sampleRate;
      const length = sampleRate * 2;
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const ch = buffer.getChannelData(0);
      let lastOut = 0.0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.06 * white) / 1.06;
        ch[i] = lastOut * 2.4;
      }

      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 340;
      filter.Q.value = 0.9;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      src.start();

      this.jetFilter = filter;
      this.jetNoiseGain = gain;
    }

    updateJetHum(totalThrust, boostActive) {
      if (!this.ready || !this.ctx || !this.jetNoiseGain) return;
      const now = this.ctx.currentTime;
      if (this.muted) {
        this.jetNoiseGain.gain.setTargetAtTime(0.0, now, 0.04);
        return;
      }
      const amt = Math.max(0.0, Math.min(1.5, totalThrust * 0.55));
      const targetGain = amt * 0.13;
      const targetFreq = 260 + amt * 520 + (boostActive ? 220 : 0);
      this.jetNoiseGain.gain.setTargetAtTime(targetGain, now, 0.05);
      this.jetFilter.frequency.setTargetAtTime(targetFreq, now, 0.06);
    }

    playTapPuff(side, fuelEmpty) {
      if (this.muted) return;
      this.unlock();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      if (fuelEmpty) {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(190, now);
        osc.frequency.exponentialRampToValueAtTime(95, now + 0.11);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      } else {
        osc.type = 'sine';
        const baseF = side < 0 ? 250 : side > 0 ? 285 : 268;
        osc.frequency.setValueAtTime(baseF, now);
        osc.frequency.exponentialRampToValueAtTime(baseF * 1.55, now + 0.13);
        gain.gain.setValueAtTime(0.11, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      }
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.16);
    }

    playFuelCollect(chainCount) {
      if (this.muted || !this.ready || !this.ctx) return;
      const now = this.ctx.currentTime;
      const step = Math.min(8, chainCount || 0);
      const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.5, 1567.98];
      const f1 = scale[step];
      const f2 = f1 * 1.25;

      [f1, f2].forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.055);
        gain.gain.setValueAtTime(0.13, now + idx * 0.055);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.30);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now + idx * 0.055);
        osc.stop(now + idx * 0.055 + 0.32);
      });
    }

    playCloudPierce(layerIndex) {
      if (this.muted || !this.ready || !this.ctx) return;
      const now = this.ctx.currentTime;
      const base = 392.0 * Math.pow(1.06, Math.min(10, layerIndex || 0));
      [1.0, 1.26, 1.5].forEach((mul, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(base * mul, now + idx * 0.045);
        gain.gain.setValueAtTime(0.09, now + idx * 0.045);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.045 + 0.34);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now + idx * 0.045);
        osc.stop(now + idx * 0.045 + 0.36);
      });
    }

    playSpinoutWhistle() {
      if (this.muted || !this.ready || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(640, now);
      osc.frequency.exponentialRampToValueAtTime(195, now + 0.65);
      gain.gain.setValueAtTime(0.13, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.70);
    }

    playCushionBoing() {
      if (this.muted || !this.ready || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.14);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.32);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.36);
    }

    playStarCrownFanfare() {
      if (this.muted || !this.ready || !this.ctx) return;
      const now = this.ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        const t0 = now + i * 0.09;
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.14, t0);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.55);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.58);
      });
    }
  }

  HamsterJet.SoundEngine = SoundEngine;
})(typeof window !== 'undefined' ? window : globalThis);
