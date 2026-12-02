// ============================================================================
// WEB AUDIO SYNTHESIZER ENGINE (Ancient Persian Modal Scales & Timbres)
// Zero external audio files — 100% procedural Web Audio API.
// ============================================================================

// Dastgah Shur & Homayoun intervals (semitones; 1.5 approximates Persian Koron!)
const SHUR_SCALE = [0, 1.5, 3, 5, 7, 8, 10, 12, 13.5, 15, 17, 19];
const HOMAYOUN_SCALE = [0, 1.5, 4, 5, 7, 8, 10, 12, 13.5, 16, 17, 19];

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.noiseBuffer = null;
    this.musicVol = 0.55;
    this.sfxVol = 0.85;
    this.muted = false;
    this.mode = 'menu'; // 'menu' | 'play' | 'result' | 'silent'
    this.comboIntensity = 0;
    this.step = 0;
    this._timer = null;
    this._unlocked = false;
    this._pausedByLifecycle = false;
  }

  _ensureCtx() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    this.musicGain = this.ctx.createGain();
    this.sfxGain = this.ctx.createGain();
    this.musicGain.connect(this.ctx.destination);
    this.sfxGain.connect(this.ctx.destination);
    this._applyGains();

    // Reusable white noise buffer
    const len = this.ctx.sampleRate * 1.2;
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return this.ctx;
  }

  unlock() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (!this._unlocked) {
      this._unlocked = true;
      this._startMusicLoop();
    }
  }

  setSettings({ musicVol, sfxVol, muted }) {
    if (musicVol !== undefined) this.musicVol = musicVol;
    if (sfxVol !== undefined) this.sfxVol = sfxVol;
    if (muted !== undefined) this.muted = muted;
    this._applyGains();
  }

  _applyGains() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const m = this.muted || this._pausedByLifecycle ? 0 : this.musicVol * 0.42;
    const s = this.muted || this._pausedByLifecycle ? 0 : this.sfxVol * 0.75;
    this.musicGain.gain.setTargetAtTime(m, now, 0.04);
    this.sfxGain.gain.setTargetAtTime(s, now, 0.02);
  }

  setLifecyclePaused(paused) {
    this._pausedByLifecycle = paused;
    if (!this.ctx) return;
    if (paused && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    } else if (!paused && this._unlocked && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this._applyGains();
  }

  setMusicMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.step = 0;
  }

  setComboIntensity(combo) {
    this.comboIntensity = Math.min(1, Math.max(0, combo / 10));
  }

  _startMusicLoop() {
    if (this._timer) clearInterval(this._timer);
    // 6/8 & 4/4 adaptive step scheduler
    let lastTick = performance.now();
    this._timer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || this.muted || this._pausedByLifecycle) return;
      const intervalMs = this.mode === 'play'
        ? Math.max(128, 175 - this.comboIntensity * 35)
        : this.mode === 'result' ? 165 : 260;
      const nowMs = performance.now();
      if (nowMs - lastTick < intervalMs - 10) return;
      lastTick = nowMs;
      this._tickMusic();
    }, 45);
  }

  _tickMusic() {
    if (this.mode === 'silent' || this.musicVol <= 0.01) return;
    const s = this.step++;
    const baseMidi = 57; // A3

    if (this.mode === 'menu') {
      // Calm drone on steps 0 & 6 + gentle Santur arpeggio
      if (s % 12 === 0) this._playSetar(midiToFreq(baseMidi - 12), 1.4, 0.25);
      const pattern = [0, 3, 4, 2, 5, 4, 3, 1];
      if (s % 2 === 0) {
        const deg = pattern[(s / 2) % pattern.length];
        this._playSantur(midiToFreq(baseMidi + SHUR_SCALE[deg]), 0.14);
      }
      if (s % 6 === 0) this._playTombak(true, 0.16);
      if (s % 6 === 4) this._playTombak(false, 0.10);
    } else if (this.mode === 'play') {
      // Energetic 6/8 Persian rhythm (Tombak + Daf) + Setar ostinato + Ney lead on high combo
      const barStep = s % 6;
      if (barStep === 0) this._playTombak(true, 0.34);
      else if (barStep === 3) this._playTombak(true, 0.24);
      else if (barStep === 2 || barStep === 5) this._playTombak(false, 0.22);
      if (this.comboIntensity > 0.35 && (barStep === 1 || barStep === 4)) {
        this._playDafJingle(0.12);
      }

      // Setar rhythmic pluck
      const ostinato = [0, 4, 3, 4, 2, 1];
      const deg = ostinato[barStep] + (Math.floor(s / 12) % 2 === 1 ? 2 : 0);
      this._playSetar(midiToFreq(baseMidi + SHUR_SCALE[deg % SHUR_SCALE.length]), 0.28, 0.22);

      // Ney lead phrase when flying with combo
      if (barStep === 0 || (this.comboIntensity > 0.2 && barStep === 3)) {
        const neyPattern = [7, 8, 7, 5, 4, 5, 3, 4];
        const nDeg = neyPattern[(Math.floor(s / 3)) % neyPattern.length];
        this._playNey(midiToFreq(baseMidi + 12 + SHUR_SCALE[nDeg % SHUR_SCALE.length]), 0.32, 0.14 + this.comboIntensity * 0.1);
      }
    } else if (this.mode === 'result') {
      // Joyful Homayoun celebration
      const barStep = s % 8;
      if (barStep === 0 || barStep === 4) this._playTombak(true, 0.26);
      if (barStep === 2 || barStep === 6) this._playTombak(false, 0.18);
      if (barStep % 2 === 0) this._playDafJingle(0.11);
      const melody = [0, 2, 4, 5, 7, 5, 4, 2];
      const deg = melody[barStep];
      this._playSantur(midiToFreq(baseMidi + 12 + HOMAYOUN_SCALE[deg]), 0.22);
    }
  }

  // --- Emulated Persian Instruments ---
  _playSetar(freq, dur = 0.4, vol = 0.24) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, t);
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, t);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq * 6, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(200, freq * 1.4), t + dur);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);

    osc.start(t);
    osc2.start(t);
    osc.stop(t + dur + 0.02);
    osc2.stop(t + dur + 0.02);
  }

  _playSantur(freq, vol = 0.2, toSfx = false) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const dest = toSfx ? this.sfxGain : this.musicGain;
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const g = ctx.createGain();

    o1.type = 'triangle';
    o1.frequency.setValueAtTime(freq, t);
    o2.type = 'sine';
    o2.frequency.setValueAtTime(freq * 2.003, t); // subtle double-string shimmer

    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.45);

    o1.connect(g);
    o2.connect(g);
    g.connect(dest);
    o1.start(t);
    o2.start(t);
    o1.stop(t + 0.48);
    o2.stop(t + 0.48);
  }

  _playNey(freq, dur = 0.35, vol = 0.14) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const g = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);

    lfo.frequency.setValueAtTime(5.2, t);
    lfoGain.gain.setValueAtTime(4.5, t);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    osc.connect(g);
    g.connect(this.musicGain);

    // Breathy air layer
    if (this.noiseBuffer) {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(freq * 1.5, t);
      bp.Q.value = 6;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(vol * 0.25, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + dur);
      n.connect(bp);
      bp.connect(ng);
      ng.connect(this.musicGain);
      n.start(t);
      n.stop(t + dur + 0.02);
    }

    osc.start(t);
    lfo.start(t);
    osc.stop(t + dur + 0.02);
    lfo.stop(t + dur + 0.02);
  }

  _playTombak(isTon, vol = 0.25) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    if (isTon) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(135, t);
      osc.frequency.exponentialRampToValueAtTime(58, t + 0.14);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(g);
      g.connect(this.musicGain);
      osc.start(t);
      osc.stop(t + 0.2);
    } else if (this.noiseBuffer) {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(1200, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
      n.connect(hp);
      hp.connect(g);
      g.connect(this.musicGain);
      n.start(t);
      n.stop(t + 0.08);
    }
  }

  _playDafJingle(vol = 0.1) {
    if (!this.noiseBuffer) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(5800, t);
    bp.Q.value = 3.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    n.connect(bp);
    bp.connect(g);
    g.connect(this.musicGain);
    n.start(t);
    n.stop(t + 0.1);
  }

  // --- Gameplay & UI SFX ---
  playUiTap() {
    if (!this.ctx || this.muted || this.sfxVol <= 0.01) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(620, t);
    o.frequency.exponentialRampToValueAtTime(880, t + 0.045);
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    o.connect(g);
    g.connect(this.sfxGain);
    o.start(t);
    o.stop(t + 0.07);
  }

  playLaunch() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(520, t + 0.22);
    g.gain.setValueAtTime(0.35, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(g);
    g.connect(this.sfxGain);
    o.start(t);
    o.stop(t + 0.27);
  }

  playBoing(mult = 1) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    const base = 180 * mult;
    o.frequency.setValueAtTime(base, t);
    o.frequency.exponentialRampToValueAtTime(base * 2.4, t + 0.09);
    o.frequency.exponentialRampToValueAtTime(base * 1.45, t + 0.22);
    g.gain.setValueAtTime(0.36, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(g);
    g.connect(this.sfxGain);
    o.start(t);
    o.stop(t + 0.26);
  }

  playBoop() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(340, t);
    o.frequency.exponentialRampToValueAtTime(540, t + 0.08);
    g.gain.setValueAtTime(0.28, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    o.connect(g);
    g.connect(this.sfxGain);
    o.start(t);
    o.stop(t + 0.15);
  }

  playSneeze() {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    // "Hah-CHOO!"
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1800, t);
    bp.frequency.exponentialRampToValueAtTime(420, t + 0.24);
    bp.Q.value = 1.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.45, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    n.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    n.start(t);
    n.stop(t + 0.3);
  }

  playCannon() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(160, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.28);
    g.gain.setValueAtTime(0.45, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g);
    g.connect(this.sfxGain);
    o.start(t);
    o.stop(t + 0.32);
  }

  playBoost() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(400, t);
      bp.frequency.exponentialRampToValueAtTime(2200, t + 0.2);
      const ng = ctxGain(this.ctx, 0.28, 0.24, t);
      n.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxGain);
      n.start(t);
      n.stop(t + 0.26);
    }
    this._playSantur(midiToFreq(76), 0.22, true);
  }

  playCoin(combo = 0) {
    if (!this.ctx || this.muted) return;
    const deg = combo % SHUR_SCALE.length;
    const freq = midiToFreq(72 + SHUR_SCALE[deg]);
    this._playSantur(freq, 0.22, true);
  }

  playPerfect() {
    if (!this.ctx || this.muted) return;
    this._playSantur(midiToFreq(76), 0.26, true);
    setTimeout(() => this._playSantur(midiToFreq(81), 0.26, true), 55);
  }

  playFlop() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(175, t);
    o.frequency.exponentialRampToValueAtTime(52, t + 0.25);
    g.gain.setValueAtTime(0.38, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    o.connect(g);
    g.connect(this.sfxGain);
    o.start(t);
    o.stop(t + 0.3);
  }

  playPurchaseFanfare() {
    if (!this.ctx || this.muted) return;
    const notes = [69, 73, 76, 81];
    notes.forEach((m, i) => {
      setTimeout(() => this._playSantur(midiToFreq(m), 0.26, true), i * 75);
    });
  }

  playRecordFanfare() {
    if (!this.ctx || this.muted) return;
    const notes = [69, 72.5, 76, 81, 84];
    notes.forEach((m, i) => {
      setTimeout(() => this._playSantur(midiToFreq(m), 0.28, true), i * 85);
    });
  }
}

function ctxGain(ctx, startVol, dur, t) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(startVol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  return g;
}
