// Fully synthesized audio: music sequencer + sound effects (no external assets).

type Wave = OscillatorType;

const NOTE = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

// A minor groove: Am - F - C - G
const CHORDS = [
  { root: 45, notes: [57, 60, 64, 67] }, // Am7
  { root: 41, notes: [53, 57, 60, 64] }, // Fmaj7
  { root: 48, notes: [55, 60, 64, 67] }, // C
  { root: 43, notes: [55, 59, 62, 66] }, // G
];

export class AudioEngine {
  ctx: AudioContext | null = null;
  master!: GainNode;
  sfx!: GainNode;
  music!: GainNode;
  windGain!: GainNode;
  windFilter!: BiquadFilterNode;
  noiseBuf!: AudioBuffer;
  comp!: DynamicsCompressorNode;
  muted = false;
  suspended = false;
  intensity = 0; // 0..1
  private timer: number | null = null;
  private nextTime = 0;
  private step = 0;
  private bar = 0;
  private musicPlaying = false;

  init() {
    if (this.ctx) {
      this.resume();
      return;
    }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC({ latencyHint: "interactive" });
    const ctx = this.ctx;
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14;
    this.comp.ratio.value = 4;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.9;
    this.music = ctx.createGain();
    this.music.gain.value = 0.42;
    this.sfx.connect(this.comp);
    this.music.connect(this.comp);
    this.comp.connect(this.master);
    this.master.connect(ctx.destination);

    // noise buffer
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // wind / rail rumble bed
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = "bandpass";
    this.windFilter.frequency.value = 500;
    this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    src.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.sfx);
    src.start();
  }

  resume() {
    if (this.ctx && this.ctx.state !== "running" && !this.suspended) this.ctx.resume().catch(() => {});
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.05);
  }

  /** hard suspend (ads / tab hidden) */
  suspend(s: boolean) {
    this.suspended = s;
    if (!this.ctx) return;
    if (s) this.ctx.suspend().catch(() => {});
    else this.ctx.resume().catch(() => {});
  }

  setWind(speedNorm: number, active: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(active ? 0.03 + speedNorm * 0.11 : 0, t, 0.2);
    this.windFilter.frequency.setTargetAtTime(350 + speedNorm * 1100, t, 0.2);
  }

  // ---------- low level helpers ----------
  private tone(
    freq: number,
    t: number,
    dur: number,
    type: Wave,
    vol: number,
    dest: AudioNode,
    opts: { slideTo?: number; attack?: number; detune?: number; filter?: number } = {}
  ) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (opts.slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), t + dur);
    if (opts.detune) o.detune.value = opts.detune;
    const a = opts.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node: AudioNode = o;
    if (opts.filter) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.setValueAtTime(opts.filter, t);
      f.frequency.exponentialRampToValueAtTime(Math.max(80, opts.filter * 0.25), t + dur);
      o.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noise(
    t: number,
    dur: number,
    vol: number,
    dest: AudioNode,
    filt: { type: BiquadFilterType; f0: number; f1?: number; q?: number }
  ) {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = filt.type;
    f.Q.value = filt.q ?? 1;
    f.frequency.setValueAtTime(filt.f0, t);
    if (filt.f1) f.frequency.exponentialRampToValueAtTime(filt.f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.02, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(dest);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }

  private get now() {
    return this.ctx!.currentTime;
  }

  // ---------- sound effects ----------
  coin(streak: number) {
    if (!this.ctx) return;
    const t = this.now;
    const base = 83 + (streak % 8) * 2; // rising pitch with streak
    const f = NOTE(base);
    this.tone(f, t, 0.1, "square", 0.1, this.sfx);
    this.tone(f * 1.5, t + 0.055, 0.22, "square", 0.09, this.sfx);
    this.tone(f * 3, t + 0.055, 0.15, "sine", 0.05, this.sfx);
  }
  jump(high = false) {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(high ? 260 : 220, t, 0.22, "sine", 0.22, this.sfx, { slideTo: high ? 900 : 640 });
    this.noise(t, 0.18, 0.08, this.sfx, { type: "highpass", f0: 1200, f1: 3000 });
  }
  land() {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(110, t, 0.12, "sine", 0.3, this.sfx, { slideTo: 50 });
    this.noise(t, 0.08, 0.1, this.sfx, { type: "lowpass", f0: 900 });
  }
  roll() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 0.35, 0.22, this.sfx, { type: "bandpass", f0: 2400, f1: 500, q: 1.2 });
    this.tone(300, t, 0.3, "sine", 0.1, this.sfx, { slideTo: 120 });
  }
  swipe() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 0.16, 0.12, this.sfx, { type: "bandpass", f0: 1200, f1: 2800, q: 0.9 });
  }
  footstep(alt: boolean) {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(alt ? 95 : 80, t, 0.06, "sine", 0.1, this.sfx, { slideTo: 45 });
    this.noise(t, 0.04, 0.035, this.sfx, { type: "lowpass", f0: 1800 });
  }
  stumble() {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(160, t, 0.35, "sawtooth", 0.2, this.sfx, { slideTo: 55, filter: 1400 });
    this.noise(t, 0.3, 0.3, this.sfx, { type: "lowpass", f0: 1500, f1: 200 });
  }
  crash() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 0.9, 0.6, this.sfx, { type: "lowpass", f0: 3000, f1: 120 });
    this.tone(120, t, 0.9, "sawtooth", 0.35, this.sfx, { slideTo: 28, filter: 1200 });
    this.tone(70, t, 0.6, "square", 0.25, this.sfx, { slideTo: 30 });
  }
  powerup() {
    if (!this.ctx) return;
    const t = this.now;
    [72, 76, 79, 84, 88].forEach((n, i) => {
      this.tone(NOTE(n), t + i * 0.06, 0.28, "triangle", 0.16, this.sfx);
      this.tone(NOTE(n + 12), t + i * 0.06, 0.2, "sine", 0.06, this.sfx);
    });
  }
  powerEnd() {
    if (!this.ctx) return;
    const t = this.now;
    [79, 74, 69].forEach((n, i) => this.tone(NOTE(n), t + i * 0.08, 0.2, "triangle", 0.12, this.sfx));
  }
  horn() {
    if (!this.ctx) return;
    const t = this.now;
    [196, 247, 294].forEach((f) => {
      this.tone(f, t, 0.9, "sawtooth", 0.07, this.sfx, { filter: 1600, attack: 0.04 });
    });
    this.tone(196 * 1.01, t + 0.02, 0.8, "square", 0.04, this.sfx, { filter: 900 });
  }
  jetpack() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 0.6, 0.3, this.sfx, { type: "bandpass", f0: 400, f1: 1800, q: 0.7 });
    this.tone(90, t, 0.6, "sawtooth", 0.14, this.sfx, { slideTo: 320, filter: 900 });
  }
  click() {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(660, t, 0.07, "triangle", 0.18, this.sfx);
    this.tone(990, t + 0.04, 0.09, "triangle", 0.12, this.sfx);
  }
  buy() {
    if (!this.ctx) return;
    const t = this.now;
    [76, 83, 88].forEach((n, i) => this.tone(NOTE(n), t + i * 0.07, 0.25, "square", 0.1, this.sfx));
  }
  countdown(go: boolean) {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(go ? 880 : 440, t, go ? 0.4 : 0.14, "square", 0.14, this.sfx);
  }

  portal() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 1.2, 0.35, this.sfx, { type: "bandpass", f0: 200, f1: 3500, q: 1.4 });
    [60, 64, 67, 72, 76, 79].forEach((n, i) => this.tone(NOTE(n), t + i * 0.09, 0.7, "sine", 0.14, this.sfx, { slideTo: NOTE(n + 12) }));
    this.tone(55, t, 1.0, "sawtooth", 0.15, this.sfx, { slideTo: 220, filter: 700 });
  }
  dive() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 1.4, 0.4, this.sfx, { type: "highpass", f0: 600, f1: 2600 });
    this.tone(880, t, 1.2, "sine", 0.1, this.sfx, { slideTo: 120 });
  }
  chute() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 0.35, 0.3, this.sfx, { type: "lowpass", f0: 2500, f1: 300 });
    this.tone(140, t, 0.25, "triangle", 0.2, this.sfx, { slideTo: 60 });
  }
  drill() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 1.0, 0.45, this.sfx, { type: "lowpass", f0: 1800, f1: 200 });
    for (let i = 0; i < 10; i++) this.tone(70 + (i % 2) * 14, t + i * 0.08, 0.1, "sawtooth", 0.14, this.sfx, { filter: 800 });
  }
  hover() {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(180, t, 0.5, "sine", 0.18, this.sfx, { slideTo: 520 });
    this.tone(360, t + 0.1, 0.4, "triangle", 0.1, this.sfx, { slideTo: 880 });
    this.noise(t, 0.4, 0.14, this.sfx, { type: "bandpass", f0: 700, f1: 2200, q: 1.1 });
  }
  shieldBreak() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 0.5, 0.35, this.sfx, { type: "highpass", f0: 1200, f1: 5000 });
    [88, 84, 79, 72].forEach((n, i) => this.tone(NOTE(n), t + i * 0.05, 0.3, "square", 0.09, this.sfx));
  }
  box() {
    if (!this.ctx) return;
    const t = this.now;
    [67, 71, 74, 79, 83, 86].forEach((n, i) => {
      this.tone(NOTE(n), t + i * 0.07, 0.3, "triangle", 0.15, this.sfx);
      this.tone(NOTE(n + 12), t + i * 0.07, 0.2, "sine", 0.06, this.sfx);
    });
  }
  near() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 0.2, 0.18, this.sfx, { type: "bandpass", f0: 900, f1: 3600, q: 1.3 });
    this.tone(NOTE(88), t + 0.03, 0.1, "square", 0.07, this.sfx);
  }
  levelUp() {
    if (!this.ctx) return;
    const t = this.now;
    [72, 76, 79, 84, 88, 91, 96].forEach((n, i) => this.tone(NOTE(n), t + i * 0.08, 0.35, "square", 0.1, this.sfx));
  }
  laser(on: boolean) {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(on ? 1400 : 700, t, 0.12, "sawtooth", 0.05, this.sfx, { slideTo: on ? 300 : 1200, filter: 3000 });
  }
  zone() {
    if (!this.ctx) return;
    const t = this.now;
    [60, 67, 72].forEach((n, i) => this.tone(NOTE(n), t + i * 0.12, 0.6, "sine", 0.14, this.sfx));
    this.noise(t, 0.8, 0.12, this.sfx, { type: "bandpass", f0: 300, f1: 1400, q: 0.8 });
  }
  vent() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 0.5, 0.2, this.sfx, { type: "bandpass", f0: 3500, f1: 1800, q: 0.8 });
  }
  thud() {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(70, t, 0.3, "sine", 0.35, this.sfx, { slideTo: 30 });
    this.noise(t, 0.25, 0.25, this.sfx, { type: "lowpass", f0: 800 });
  }

  // ---------- music ----------
  startMusic() {
    if (!this.ctx || this.musicPlaying) return;
    this.musicPlaying = true;
    this.nextTime = this.now + 0.08;
    this.step = 0;
    this.bar = 0;
    this.timer = window.setInterval(() => this.schedule(), 40);
  }

  stopMusic() {
    this.musicPlaying = false;
    if (this.timer) window.clearInterval(this.timer);
    this.timer = null;
  }

  private schedule() {
    if (!this.ctx || !this.musicPlaying) return;
    const bpm = 112 + this.intensity * 28;
    const stepDur = 60 / bpm / 4;
    // if the tab was frozen, resync
    if (this.nextTime < this.now - 0.5) this.nextTime = this.now + 0.05;
    while (this.nextTime < this.now + 0.18) {
      this.playStep(this.step, this.bar, this.nextTime, stepDur);
      this.nextTime += stepDur;
      this.step++;
      if (this.step >= 16) {
        this.step = 0;
        this.bar = (this.bar + 1) % 8;
      }
    }
  }

  private playStep(s: number, bar: number, t: number, sd: number) {
    const chord = CHORDS[bar % 4];
    const hi = this.intensity;
    const m = this.music;
    // kick
    if (s % 4 === 0) {
      this.tone(150, t, 0.16, "sine", 0.55, m, { slideTo: 42 });
      this.noise(t, 0.015, 0.08, m, { type: "highpass", f0: 3000 });
    }
    // snare / clap
    if (s === 4 || s === 12) {
      this.noise(t, 0.16, 0.2, m, { type: "bandpass", f0: 1800, q: 0.7 });
      this.tone(210, t, 0.08, "triangle", 0.12, m);
    }
    // hats
    if (s % 2 === 0) {
      const open = s % 4 === 2;
      this.noise(t, open ? 0.12 : 0.04, open ? 0.07 : 0.045, m, { type: "highpass", f0: 7000 });
    } else if (hi > 0.35) {
      this.noise(t, 0.03, 0.03, m, { type: "highpass", f0: 8000 });
    }
    // bass (offbeat pulse)
    const bassPat = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 0];
    if (bassPat[s]) {
      const n = chord.root + (s === 11 || s === 13 ? 12 : 0);
      this.tone(NOTE(n), t, sd * 2.2, "sawtooth", 0.2, m, { filter: 520 + hi * 700 });
      this.tone(NOTE(n - 12), t, sd * 2.2, "sine", 0.25, m);
    }
    // pad (on bar start)
    if (s === 0) {
      chord.notes.forEach((n, i) => {
        this.tone(NOTE(n), t, sd * 15, "triangle", 0.045, m, { attack: 0.25, detune: i * 4 });
      });
    }
    // arp
    const arpIdx = [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 3, 1, 2];
    if (s % 2 === 0 || hi > 0.5) {
      const n = chord.notes[arpIdx[s] % chord.notes.length] + 12;
      this.tone(NOTE(n), t, sd * 1.6, "square", 0.04 + hi * 0.03, m, { filter: 2400 });
    }
    // lead hook (second half)
    if (bar >= 4 && hi > 0.15) {
      const hook = [
        [0, 76],
        [3, 79],
        [6, 81],
        [10, 79],
        [12, 76],
      ];
      for (const [hs, hn] of hook) {
        if (hs === s) {
          const shift = chord.root === 41 ? -4 : chord.root === 43 ? -2 : 0;
          this.tone(NOTE(hn + shift), t, sd * 3, "sawtooth", 0.07, m, { filter: 3000, detune: 6 });
        }
      }
    }
  }
}

export const audio = new AudioEngine();
