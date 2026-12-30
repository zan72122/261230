/**
 * にんじゃ エアホッケー — Web Audio API 和風効果音シンセサイザ (js/audio.js)
 * 外部音声ファイルを一切読み込まず、最初のタップ／ドラッグ操作で AudioContext を起動して合成。
 */
(function (root, factory) {
  root.NinjaAudio = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  let ctx = null;
  let masterGain = null;

  function ensureAudio() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      masterGain = ctx.createGain();
      masterGain.gain.value = 0.36;
      masterGain.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(function () {});
    }
    return ctx;
  }

  function playTone(freq, endFreq, duration, type, peakGain, delaySec) {
    if (!ctx || ctx.state !== 'running') return;
    const t0 = ctx.currentTime + (delaySec || 0);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peakGain, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  function playNoiseBurst(duration, filterFreq, peakGain) {
    if (!ctx || ctx.state !== 'running') return;
    const t0 = ctx.currentTime;
    const sampleCount = Math.max(256, Math.floor(ctx.sampleRate * duration));
    const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * 0.35));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq || 1200;
    filter.Q.value = 1.4;

    const g = ctx.createGain();
    g.gain.setValueAtTime(peakGain || 0.25, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(masterGain);
    src.start(t0);
  }

  function onPaddleHit() {
    playTone(540, 260, 0.11, 'triangle', 0.36, 0);
    playTone(1080, 620, 0.06, 'sine', 0.18, 0);
  }

  function onWallBounce(isPowered) {
    playTone(isPowered ? 680 : 440, 210, 0.09, 'triangle', isPowered ? 0.32 : 0.22, 0);
  }

  function onChargeStageUp(stage) {
    const base = stage === 1 ? 440 : stage === 2 ? 587.33 : 783.99;
    playTone(base, base * 1.25, 0.18, 'sine', 0.22, 0);
    playTone(base * 1.5, base * 1.8, 0.16, 'triangle', 0.12, 0.03);
  }

  function onChargedShot(stage) {
    // 太鼓の重低音＋風切り音
    playTone(145, 48, 0.28, 'sine', 0.55, 0);
    playTone(360, 740, 0.18, 'sawtooth', 0.16, 0);
    playNoiseBurst(0.18, stage >= 3 ? 1650 : 1150, 0.28);
  }

  function onParryWave() {
    playNoiseBurst(0.09, 1900, 0.16);
    playTone(620, 880, 0.08, 'sine', 0.14, 0);
  }

  function onJustParry(chain) {
    // 刀鍔鳴り・風鈴閃光の倍音チャイム
    const boost = Math.min(chain || 1, 3) * 110;
    playTone(1174.66 + boost, 1760 + boost, 0.26, 'sine', 0.42, 0);
    playTone(1760 + boost, 2349.32 + boost, 0.32, 'triangle', 0.25, 0.02);
    playTone(180, 58, 0.22, 'sine', 0.46, 0);
  }

  function onOpponentParry() {
    playTone(880, 1318.5, 0.20, 'triangle', 0.32, 0);
    playNoiseBurst(0.10, 2100, 0.18);
  }

  function onGoalScored(bannerType, cycleComplete) {
    // 和風ヨナ抜き五音音階の祝祭フレーズ
    const notes =
      bannerType === 'PARRY'
        ? [587.33, 659.25, 880, 1174.66]
        : bannerType === 'CHARGE'
        ? [440, 587.33, 659.25, 880]
        : [440, 523.25, 659.25, 783.99];

    for (let i = 0; i < notes.length; i++) {
      playTone(notes[i], notes[i] * 1.01, 0.22, 'triangle', 0.30, i * 0.07);
    }
    playTone(120, 46, 0.32, 'sine', 0.48, 0);
    if (cycleComplete) {
      playTone(1174.66, 1567.98, 0.45, 'sine', 0.34, 0.28);
    }
  }

  function onSelfWhiff() {
    // コミカルな変わり身「ポンッ！」音（怖くない愛嬌ある太鼓ポン）
    playTone(280, 420, 0.11, 'sine', 0.32, 0);
    playTone(210, 135, 0.18, 'triangle', 0.26, 0.09);
    playNoiseBurst(0.12, 850, 0.18);
  }

  function onServeLaunch() {
    playTone(392, 587.33, 0.14, 'triangle', 0.26, 0);
  }

  return {
    unlock: ensureAudio,
    onPaddleHit: onPaddleHit,
    onWallBounce: onWallBounce,
    onChargeStageUp: onChargeStageUp,
    onChargedShot: onChargedShot,
    onParryWave: onParryWave,
    onJustParry: onJustParry,
    onOpponentParry: onOpponentParry,
    onGoalScored: onGoalScored,
    onSelfWhiff: onSelfWhiff,
    onServeLaunch: onServeLaunch
  };
});
