// Procedural fallback engine (used only if a sample is missing / undecodable) — layered instrument synthesis, convolution reverb,
// bus compression and sidechain pumping. No external assets, so the build stays
// asset-free and licence-clean for portal distribution.
//
// Signal flow:
//   sfxBus ─┐
//           ├─→ mix ─→ glue comp ─→ limiter ─→ master ─→ out
//   music ──┤
//     └─ duck ─┘
//   sends ─→ convolver ─→ reverb return ─→ mix

type Wave = OscillatorType;

const NOTE = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

/** chord voicing: pad = sustained, stab = short punch, arp = broken-chord pool */
interface Chord {
  root: number;
  pad: number[];
  stab: number[];
  arp: number[];
}

// A minor, two bars per chord. Voicings sit in the middle register so the pad
// supports the lead rather than fighting it.
const PROG: Chord[] = [
  { root: 45, pad: [57, 60, 64, 67, 71], stab: [69, 72, 76], arp: [69, 72, 76, 79] }, // Am9
  { root: 41, pad: [53, 57, 60, 64, 67], stab: [65, 69, 72], arp: [65, 69, 72, 77] }, // Fmaj9
  { root: 48, pad: [55, 59, 64, 67, 71], stab: [67, 71, 76], arp: [67, 71, 76, 79] }, // Cmaj7
  { root: 43, pad: [55, 59, 62, 64, 69], stab: [67, 71, 74], arp: [67, 71, 74, 79] }, // G6/9
];

/** [step, note, lengthInSteps] over 8 bars of the B section */
const HOOK: [number, number, number][] = [
  [0, 69, 2], [2, 72, 2], [4, 76, 4], [8, 74, 2], [10, 72, 6],
  [16, 71, 2], [18, 72, 2], [20, 76, 4], [24, 79, 8],
  [32, 77, 4], [36, 76, 2], [38, 72, 2], [40, 69, 8],
  [48, 72, 2], [50, 74, 2], [52, 76, 4], [56, 72, 8],
  [64, 79, 4], [68, 76, 2], [70, 74, 2], [72, 71, 8],
  [80, 72, 2], [82, 76, 2], [84, 79, 4], [88, 83, 8],
  [96, 81, 2], [98, 79, 2], [100, 76, 4], [104, 74, 4], [108, 71, 4],
  [112, 74, 4], [116, 71, 4], [120, 69, 8],
];

const BASS_PAT = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 0];
const ARP_ORDER = [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 3, 1, 2];

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class SynthEngine {
  ctx: AudioContext | null = null;
  master!: GainNode;
  sfx!: GainNode;
  music!: GainNode;
  comp!: DynamicsCompressorNode;
  windGain!: GainNode;
  windFilter!: BiquadFilterNode;
  noiseBuf!: AudioBuffer;
  muted = false;
  suspended = false;
  /** 0..1, driven by speed — gates layers and tempo */
  intensity = 0;

  protected mix!: GainNode;
  protected duck!: GainNode;
  protected drumBus!: GainNode;
  protected revSend!: GainNode;
  protected revReturn!: GainNode;
  protected windBody!: GainNode;
  protected windBodyFilter!: BiquadFilterNode;
  protected intSmooth = 0;
  protected timer: number | null = null;
  protected nextTime = 0;
  protected step = 0;
  protected bar = 0;
  protected musicPlaying = false;

  // ------------------------------------------------------------------ setup
  init() {
    if (this.ctx) {
      this.resume();
      return;
    }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC({ latencyHint: "interactive" });
    const ctx = this.ctx;

    // --- master chain: glue then brickwall
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -16;
    this.comp.knee.value = 12;
    this.comp.ratio.value = 3.5;
    this.comp.attack.value = 0.004;
    this.comp.release.value = 0.18;

    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -2.5;
    limit.knee.value = 0;
    limit.ratio.value = 20;
    limit.attack.value = 0.002;
    limit.release.value = 0.09;

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.82;

    this.mix = ctx.createGain();
    this.mix.gain.value = 1;

    this.mix.connect(this.comp);
    this.comp.connect(limit);
    limit.connect(this.master);
    this.master.connect(ctx.destination);

    // --- buses
    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.82;
    this.music = ctx.createGain();
    this.music.gain.value = 0.46;
    this.duck = ctx.createGain();
    this.duck.gain.value = 1;

    this.sfx.connect(this.mix);
    this.music.connect(this.duck);
    this.duck.connect(this.mix);

    // drums bypass the duck so the sidechain pump never cancels the kick
    this.drumBus = ctx.createGain();
    this.drumBus.gain.value = 1;
    this.drumBus.connect(this.mix);

    // --- convolution reverb from a synthesised impulse response
    const conv = ctx.createConvolver();
    conv.buffer = this.makeIR(2.4, 2.6);
    this.revSend = ctx.createGain();
    this.revSend.gain.value = 1;
    this.revReturn = ctx.createGain();
    this.revReturn.gain.value = 0.5;
    this.revSend.connect(conv);
    conv.connect(this.revReturn);
    this.revReturn.connect(this.mix);

    // --- noise source shared by every noise-based voice
    const len = Math.floor(ctx.sampleRate * 2);
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // --- rail rumble + wind bed, two layers
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = "bandpass";
    this.windFilter.frequency.value = 500;
    this.windFilter.Q.value = 0.55;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;

    this.windBodyFilter = ctx.createBiquadFilter();
    this.windBodyFilter.type = "lowpass";
    this.windBodyFilter.frequency.value = 160;
    this.windBody = ctx.createGain();
    this.windBody.gain.value = 0;

    src.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.sfx);
    src.connect(this.windBodyFilter);
    this.windBodyFilter.connect(this.windBody);
    this.windBody.connect(this.sfx);
    src.start();

    // A context created outside a user gesture starts suspended; kick it here so
    // the first real interaction does not have to wait for another resume pass.
    this.resume();
  }

  /** synthetic hall: lowpassed noise under an exponential decay envelope */
  protected makeIR(seconds: number, decay: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const n = Math.random() * 2 - 1;
        lp += (n - lp) * 0.44; // tail darkens as it decays
        const env = Math.pow(1 - i / len, decay);
        d[i] = lp * env * Math.min(1, i / 160);
      }
    }
    return buf;
  }

  resume() {
    if (this.ctx && this.ctx.state !== "running" && !this.suspended) this.ctx.resume().catch(() => {});
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.82, this.ctx.currentTime, 0.05);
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
    const s = Math.max(0, Math.min(1, speedNorm));
    this.windGain.gain.setTargetAtTime(active ? 0.022 + s * 0.09 : 0, t, 0.25);
    this.windFilter.frequency.setTargetAtTime(320 + s * 1250, t, 0.25);
    this.windBody.gain.setTargetAtTime(active ? 0.05 + s * 0.14 : 0, t, 0.3);
    this.windBodyFilter.frequency.setTargetAtTime(110 + s * 180, t, 0.3);
  }

  // ------------------------------------------------------------------ voices
  protected get now() {
    return this.ctx!.currentTime;
  }

  /** destination for a voice: optional stereo pan and reverb send */
  protected route(dest: AudioNode, pan: number, rev: number): AudioNode {
    const ctx = this.ctx!;
    let node: AudioNode = dest;
    if (pan !== 0) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      p.connect(dest);
      node = p;
    }
    if (rev > 0) {
      const s = ctx.createGain();
      s.gain.value = rev;
      s.connect(this.revSend);
      // fan out: the send taps the voice without removing it from the dry path
      const fan = ctx.createGain();
      fan.connect(node);
      fan.connect(s);
      return fan;
    }
    return node;
  }

  protected tone(
    freq: number,
    t: number,
    dur: number,
    type: Wave,
    vol: number,
    dest: AudioNode,
    opts: {
      slideTo?: number;
      attack?: number;
      detune?: number;
      filter?: number;
      filterTo?: number;
      q?: number;
      pan?: number;
      rev?: number;
      hold?: number;
    } = {}
  ) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (opts.slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), t + dur);
    if (opts.detune) o.detune.value = opts.detune;

    const a = opts.attack ?? 0.006;
    const hold = opts.hold ?? Math.max(a + 0.001, dur * 0.35);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    if (hold < dur) g.gain.setValueAtTime(vol, t + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    let node: AudioNode = o;
    if (opts.filter) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.Q.value = opts.q ?? 0.7;
      f.frequency.setValueAtTime(opts.filter, t);
      f.frequency.exponentialRampToValueAtTime(Math.max(60, opts.filterTo ?? opts.filter * 0.3), t + dur);
      o.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(this.route(dest, opts.pan ?? 0, opts.rev ?? 0));
    o.start(t);
    o.stop(t + dur + 0.06);
  }

  /** 2-operator FM — bells, plucks, mallets, chimes */
  protected fm(
    freq: number,
    t: number,
    dur: number,
    vol: number,
    dest: AudioNode,
    opts: { ratio?: number; index?: number; pan?: number; rev?: number; attack?: number } = {}
  ) {
    const ctx = this.ctx!;
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const g = ctx.createGain();

    car.type = "sine";
    mod.type = "sine";
    car.frequency.setValueAtTime(freq, t);
    mod.frequency.setValueAtTime(freq * (opts.ratio ?? 2), t);

    const idx = (opts.index ?? 3) * freq;
    modGain.gain.setValueAtTime(idx, t);
    modGain.gain.exponentialRampToValueAtTime(Math.max(0.001, idx * 0.02), t + dur * 0.7);
    mod.connect(modGain);
    modGain.connect(car.frequency);

    const a = opts.attack ?? 0.004;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    car.connect(g);
    g.connect(this.route(dest, opts.pan ?? 0, opts.rev ?? 0.12));
    car.start(t);
    mod.start(t);
    car.stop(t + dur + 0.06);
    mod.stop(t + dur + 0.06);
  }

  protected noise(
    t: number,
    dur: number,
    vol: number,
    dest: AudioNode,
    filt: { type: BiquadFilterType; f0: number; f1?: number; q?: number; attack?: number; pan?: number; rev?: number }
  ) {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = filt.type;
    f.Q.value = filt.q ?? 1;
    f.frequency.setValueAtTime(filt.f0, t);
    if (filt.f1) f.frequency.exponentialRampToValueAtTime(Math.max(40, filt.f1), t + dur);
    const g = ctx.createGain();
    const a = filt.attack ?? Math.min(0.014, dur * 0.25);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(this.route(dest, filt.pan ?? 0, filt.rev ?? 0));
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }

  /** detuned multi-saw through a filter envelope — the workhorse for pads/leads */
  protected saw(
    freq: number,
    t: number,
    dur: number,
    vol: number,
    dest: AudioNode,
    opts: { voices?: number; spread?: number; cutoff?: number; cutoffTo?: number; attack?: number; hold?: number; pan?: number; rev?: number; q?: number } = {}
  ) {
    const ctx = this.ctx!;
    const voices = opts.voices ?? 3;
    const spread = opts.spread ?? 9;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.Q.value = opts.q ?? 0.9;
    f.frequency.setValueAtTime(opts.cutoff ?? 2400, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(80, opts.cutoffTo ?? (opts.cutoff ?? 2400) * 0.35), t + dur);

    const g = ctx.createGain();
    const a = opts.attack ?? 0.008;
    const hold = opts.hold ?? Math.max(a + 0.001, dur * 0.5);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    if (hold < dur) g.gain.setValueAtTime(vol, t + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    f.connect(g);
    g.connect(this.route(dest, opts.pan ?? 0, opts.rev ?? 0));

    for (let i = 0; i < voices; i++) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(freq, t);
      o.detune.value = (i - (voices - 1) / 2) * spread;
      o.connect(f);
      o.start(t);
      o.stop(t + dur + 0.06);
    }
  }

  // ------------------------------------------------------------------ drums
  protected kick(t: number, vol = 0.62) {
    const m = this.drumBus;
    this.tone(168, t, 0.34, "sine", vol, m, { slideTo: 44, attack: 0.002, hold: 0.05, rev: 0.03 });
    this.tone(84, t, 0.22, "sine", vol * 0.55, m, { slideTo: 38, attack: 0.002, hold: 0.04 });
    this.noise(t, 0.018, vol * 0.16, m, { type: "highpass", f0: 3800 });
    // sidechain: duck the tonal bus so the kick punches through. The drums sit
    // on their own bus, so the pump never eats the kick that caused it.
    this.duck.gain.cancelScheduledValues(t);
    this.duck.gain.setValueAtTime(1, t);
    this.duck.gain.linearRampToValueAtTime(0.62, t + 0.008);
    this.duck.gain.linearRampToValueAtTime(1, t + 0.16);
  }

  protected snare(t: number, vol = 0.3, pan = 0) {
    const m = this.drumBus;
    this.noise(t, 0.19, vol, m, { type: "bandpass", f0: 1900, f1: 1200, q: 0.8, pan, rev: 0.14 });
    this.tone(196, t, 0.1, "triangle", vol * 0.5, m, { slideTo: 138, attack: 0.002, hold: 0.02, pan });
    this.noise(t, 0.05, vol * 0.4, m, { type: "highpass", f0: 5200, pan });
  }

  protected hat(t: number, open: boolean, vol = 0.07, pan = 0) {
    const m = this.drumBus;
    this.noise(t, open ? 0.15 : 0.042, vol, m, {
      type: "highpass",
      f0: open ? 7200 : 9000,
      q: 0.8,
      pan,
      rev: open ? 0.1 : 0.02,
    });
  }

  // ------------------------------------------------------------- sound effects
  coin(streak: number) {
    if (!this.ctx) return;
    const t = this.now;
    const idx = streak % 8;
    const n = 84 + idx * 2;
    const f = NOTE(n);
    this.fm(f, t, 0.14, 0.24, this.sfx, { ratio: 2.01, index: 2.4 });
    this.fm(f * 1.5, t + 0.045, 0.26, 0.2, this.sfx, { ratio: 3.01, index: 1.6, rev: 0.18 });
    this.tone(f * 3, t + 0.045, 0.16, "sine", 0.07, this.sfx, { pan: rand(-0.2, 0.2), rev: 0.2 });
  }

  jump(high = false) {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(high ? 300 : 250, t, 0.26, "sine", 0.24, this.sfx, {
      slideTo: high ? 980 : 700,
      attack: 0.004,
      hold: 0.05,
      rev: 0.08,
    });
    this.tone(high ? 150 : 125, t, 0.18, "triangle", 0.12, this.sfx, { slideTo: high ? 480 : 340 });
    this.noise(t, 0.22, 0.09, this.sfx, { type: "highpass", f0: 1400, f1: 3400 });
  }

  land() {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(128, t, 0.16, "sine", 0.34, this.sfx, { slideTo: 46, attack: 0.002, hold: 0.03 });
    this.noise(t, 0.1, 0.11, this.sfx, { type: "lowpass", f0: 1100, f1: 260 });
    this.noise(t, 0.05, 0.05, this.sfx, { type: "bandpass", f0: 2600, q: 1.1 });
  }

  roll() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 0.42, 0.2, this.sfx, { type: "bandpass", f0: 2600, f1: 420, q: 1.3, rev: 0.1 });
    this.tone(320, t, 0.34, "sine", 0.1, this.sfx, { slideTo: 110 });
    this.noise(t + 0.16, 0.2, 0.06, this.sfx, { type: "lowpass", f0: 900, f1: 300 });
  }

  swipe() {
    if (!this.ctx) return;
    const t = this.now;
    const p = rand(-0.35, 0.35);
    this.noise(t, 0.14, 0.26, this.sfx, { type: "bandpass", f0: 1300, f1: 3000, q: 1.1, pan: p });
    this.tone(720, t, 0.09, "sine", 0.12, this.sfx, { slideTo: 1150, pan: p });
  }

  footstep(alt: boolean) {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(alt ? 100 : 86, t, 0.07, "sine", 0.09, this.sfx, { slideTo: 44 });
    this.noise(t, 0.045, 0.035, this.sfx, { type: "lowpass", f0: 1700, f1: 700, pan: alt ? 0.12 : -0.12 });
  }

  stumble() {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(172, t, 0.4, "sawtooth", 0.18, this.sfx, { slideTo: 52, filter: 1500, filterTo: 220 });
    this.tone(181, t, 0.3, "square", 0.07, this.sfx, { slideTo: 61, filter: 900 });
    this.noise(t, 0.34, 0.24, this.sfx, { type: "lowpass", f0: 1600, f1: 180, rev: 0.12 });
  }

  crash() {
    if (!this.ctx) return;
    const t = this.now;
    // sub boom
    this.tone(96, t, 0.85, "sine", 0.45, this.sfx, { slideTo: 26, attack: 0.002, hold: 0.08 });
    // mid crack
    this.noise(t, 0.55, 0.42, this.sfx, { type: "lowpass", f0: 3400, f1: 130, rev: 0.2 });
    // debris
    this.noise(t + 0.02, 0.42, 0.16, this.sfx, { type: "bandpass", f0: 2600, f1: 700, q: 0.7, pan: 0.2 });
    // metallic ring
    [1, 1.51, 2.13].forEach((r, i) => this.fm(320 * r, t, 0.5 - i * 0.08, 0.06, this.sfx, { ratio: 3.4, index: 2 }));
    this.tone(120, t, 0.5, "sawtooth", 0.14, this.sfx, { slideTo: 40, filter: 1300, filterTo: 200 });
  }

  powerup() {
    if (!this.ctx) return;
    const t = this.now;
    [72, 76, 79, 84, 88].forEach((n, i) => {
      this.fm(NOTE(n), t + i * 0.055, 0.34, 0.15, this.sfx, { ratio: 2, index: 2.2, rev: 0.22 });
      this.tone(NOTE(n + 12), t + i * 0.055, 0.22, "sine", 0.05, this.sfx, { pan: i % 2 ? 0.25 : -0.25 });
    });
    this.noise(t, 0.5, 0.07, this.sfx, { type: "highpass", f0: 5000, f1: 9000 });
  }

  powerEnd() {
    if (!this.ctx) return;
    const t = this.now;
    [79, 74, 69].forEach((n, i) => {
      this.fm(NOTE(n), t + i * 0.075, 0.24, 0.16, this.sfx, { ratio: 2, index: 1.6, rev: 0.18 });
    });
    this.noise(t, 0.3, 0.05, this.sfx, { type: "lowpass", f0: 2400, f1: 500 });
  }

  horn() {
    if (!this.ctx) return;
    const t = this.now;
    [196, 247, 294].forEach((f, i) => {
      this.saw(f, t, 1.0, 0.06, this.sfx, { voices: 2, spread: 7, cutoff: 1700, cutoffTo: 1200, attack: 0.05, rev: 0.3, pan: (i - 1) * 0.3 });
    });
    this.tone(196 * 1.004, t + 0.02, 0.9, "square", 0.035, this.sfx, { filter: 900, attack: 0.06, rev: 0.25 });
  }

  jetpack() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 0.7, 0.26, this.sfx, { type: "bandpass", f0: 380, f1: 1900, q: 0.7, rev: 0.12 });
    this.noise(t, 0.5, 0.12, this.sfx, { type: "highpass", f0: 3200, f1: 5200 });
    this.tone(88, t, 0.65, "sawtooth", 0.13, this.sfx, { slideTo: 340, filter: 1000, filterTo: 1800 });
  }

  click() {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(700, t, 0.06, "triangle", 0.2, this.sfx, { attack: 0.001, hold: 0.01 });
    this.fm(1400, t + 0.03, 0.1, 0.09, this.sfx, { ratio: 2, index: 1.2, rev: 0.06 });
  }

  buy() {
    if (!this.ctx) return;
    const t = this.now;
    [76, 83, 88].forEach((n, i) => this.fm(NOTE(n), t + i * 0.065, 0.3, 0.16, this.sfx, { ratio: 2.01, index: 2, rev: 0.2 }));
    this.noise(t, 0.18, 0.05, this.sfx, { type: "highpass", f0: 6000, f1: 9000 });
  }

  portal() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 1.3, 0.3, this.sfx, { type: "bandpass", f0: 190, f1: 3600, q: 1.5, rev: 0.3 });
    [60, 64, 67, 72, 76, 79].forEach((n, i) => {
      this.tone(NOTE(n), t + i * 0.085, 0.75, "sine", 0.12, this.sfx, {
        slideTo: NOTE(n + 12),
        pan: (i % 2 ? 1 : -1) * 0.3,
        rev: 0.28,
      });
    });
    this.tone(55, t, 1.1, "sawtooth", 0.14, this.sfx, { slideTo: 230, filter: 800, filterTo: 1800, rev: 0.2 });
  }

  dive() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 1.5, 0.34, this.sfx, { type: "highpass", f0: 700, f1: 2900, rev: 0.25 });
    this.tone(920, t, 1.3, "sine", 0.1, this.sfx, { slideTo: 110, rev: 0.2 });
    this.tone(460, t, 1.1, "triangle", 0.06, this.sfx, { slideTo: 70 });
  }

  chute() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 0.4, 0.28, this.sfx, { type: "lowpass", f0: 2800, f1: 260, rev: 0.14 });
    this.noise(t, 0.1, 0.14, this.sfx, { type: "bandpass", f0: 1500, q: 1.4 });
    this.tone(150, t, 0.28, "triangle", 0.18, this.sfx, { slideTo: 58 });
  }

  drill() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 1.1, 0.38, this.sfx, { type: "lowpass", f0: 2000, f1: 190, rev: 0.12 });
    for (let i = 0; i < 10; i++) {
      this.tone(72 + (i % 2) * 15, t + i * 0.075, 0.11, "sawtooth", 0.12, this.sfx, { filter: 850, filterTo: 300 });
    }
  }

  hover() {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(175, t, 0.55, "sine", 0.17, this.sfx, { slideTo: 540, rev: 0.14 });
    this.tone(350, t + 0.09, 0.45, "triangle", 0.09, this.sfx, { slideTo: 900, pan: 0.2 });
    this.noise(t, 0.45, 0.13, this.sfx, { type: "bandpass", f0: 720, f1: 2300, q: 1.2 });
  }

  shieldBreak() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 0.55, 0.32, this.sfx, { type: "highpass", f0: 1400, f1: 5200, rev: 0.2 });
    [88, 84, 79, 72].forEach((n, i) => {
      this.fm(NOTE(n), t + i * 0.045, 0.32, 0.08, this.sfx, { ratio: 3.01, index: 1.8, pan: (i % 2 ? 1 : -1) * 0.25 });
    });
  }

  box() {
    if (!this.ctx) return;
    const t = this.now;
    [67, 71, 74, 79, 83, 86].forEach((n, i) => {
      this.fm(NOTE(n), t + i * 0.062, 0.36, 0.13, this.sfx, { ratio: 2.01, index: 2.4, rev: 0.24 });
      this.tone(NOTE(n + 12), t + i * 0.062, 0.22, "sine", 0.05, this.sfx, { pan: i % 2 ? 0.3 : -0.3 });
    });
  }

  near() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 0.22, 0.38, this.sfx, { type: "bandpass", f0: 1000, f1: 3800, q: 1.4, rev: 0.16 });
    this.fm(NOTE(88), t + 0.03, 0.12, 0.15, this.sfx, { ratio: 2, index: 1.4 });
  }

  levelUp() {
    if (!this.ctx) return;
    const t = this.now;
    [72, 76, 79, 84, 88, 91, 96].forEach((n, i) => {
      this.fm(NOTE(n), t + i * 0.075, 0.42, 0.3, this.sfx, { ratio: 2.01, index: 2.2, rev: 0.28, pan: (i % 2 ? 0.25 : -0.25) });
    });
    this.noise(t, 0.7, 0.06, this.sfx, { type: "highpass", f0: 6000, f1: 10000 });
  }

  laser(on: boolean) {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(on ? 1450 : 720, t, 0.13, "sawtooth", 0.22, this.sfx, {
      slideTo: on ? 320 : 1250,
      filter: 3200,
      filterTo: 900,
      pan: rand(-0.3, 0.3),
    });
  }

  zone() {
    if (!this.ctx) return;
    const t = this.now;
    [60, 67, 72].forEach((n, i) => {
      this.saw(NOTE(n), t + i * 0.11, 0.75, 0.06, this.sfx, { voices: 2, spread: 8, cutoff: 1400, cutoffTo: 700, attack: 0.08, rev: 0.32, pan: (i - 1) * 0.3 });
    });
    this.noise(t, 0.9, 0.1, this.sfx, { type: "bandpass", f0: 280, f1: 1500, q: 0.9, rev: 0.2 });
  }

  vent() {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 0.55, 0.18, this.sfx, { type: "bandpass", f0: 3600, f1: 1700, q: 0.9, pan: rand(-0.4, 0.4) });
  }

  thud() {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(74, t, 0.32, "sine", 0.34, this.sfx, { slideTo: 28, attack: 0.002, hold: 0.05 });
    this.noise(t, 0.26, 0.22, this.sfx, { type: "lowpass", f0: 900, f1: 200 });
  }

  caught() {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(160, t, 0.28, "sawtooth", 0.25, this.sfx, { slideTo: 55, attack: 0.004 });
    this.tone(440, t + 0.08, 0.14, "square", 0.14, this.sfx, { slideTo: 210 });
    this.noise(t, 0.25, 0.22, this.sfx, { type: "lowpass", f0: 1400, f1: 300 });
  }

  edgeFall() {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(480, t, 0.75, "sine", 0.18, this.sfx, { slideTo: 95, attack: 0.02 });
    this.noise(t, 0.75, 0.16, this.sfx, { type: "bandpass", f0: 1800, f1: 260 });
  }

  explode() {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(95, t, 0.45, "sine", 0.36, this.sfx, { slideTo: 24, attack: 0.002 });
    this.noise(t, 0.55, 0.3, this.sfx, { type: "lowpass", f0: 1800, f1: 180 });
  }

  zap() {
    if (!this.ctx) return;
    const t = this.now;
    this.tone(980, t, 0.18, "sawtooth", 0.18, this.sfx, { slideTo: 220, attack: 0.002 });
    this.noise(t, 0.16, 0.14, this.sfx, { type: "bandpass", f0: 4200, f1: 1200 });
  }

  // ------------------------------------------------------------------- music
  startMusic() {
    if (!this.ctx || this.musicPlaying) return;
    this.musicPlaying = true;
    this.nextTime = this.now + 0.1;
    this.step = 0;
    this.bar = 0;
    this.intSmooth = this.intensity;
    this.timer = window.setInterval(() => this.schedule(), 40);
  }

  stopMusic() {
    this.musicPlaying = false;
    if (this.timer) window.clearInterval(this.timer);
    this.timer = null;
  }

  protected schedule() {
    if (!this.ctx || !this.musicPlaying) return;
    this.intSmooth += (this.intensity - this.intSmooth) * 0.07;
    const bpm = 122 + this.intSmooth * 14;
    const stepDur = 60 / bpm / 4;
    if (this.nextTime < this.now - 0.5) this.nextTime = this.now + 0.05;
    while (this.nextTime < this.now + 0.2) {
      this.playStep(this.step, this.bar, this.nextTime, stepDur);
      this.nextTime += stepDur;
      this.step++;
      if (this.step >= 16) {
        this.step = 0;
        this.bar = (this.bar + 1) % 24;
      }
    }
  }

  protected playStep(s: number, bar: number, t: number, sd: number) {
    const m = this.music;
    const hi = this.intSmooth;
    const chord = PROG[Math.floor(bar / 2) % 4];
    const section = Math.floor(bar / 8); // 0 groove · 1 lead · 2 breakdown
    const build = section === 2 && bar >= 20; // last four bars ramp back in
    const barIn = bar % 8;

    // ---- pad: one chord per two bars, swelling through the breakdown
    if (s === 0 && bar % 2 === 0) {
      const dur = sd * 32;
      const padVol = section === 2 ? 0.05 : 0.038;
      chord.pad.forEach((n, i) => {
        this.saw(NOTE(n), t, dur, padVol, m, {
          voices: 2,
          spread: 11,
          cutoff: section === 2 ? 900 : 1900 + hi * 900,
          cutoffTo: 700,
          attack: section === 2 ? 0.5 : 0.35,
          hold: dur * 0.6,
          pan: (i % 2 ? 1 : -1) * 0.22,
          rev: 0.3,
        });
      });
    }

    // ---- drums
    const drumsIn = section !== 2 || build;
    if (drumsIn) {
      if (s === 0 || s === 4 || s === 8 || s === 12) this.kick(t, s === 0 ? 0.64 : 0.56);
      if (hi > 0.55 && s === 10) this.kick(t, 0.34); // ghost kick
      if (s === 4 || s === 12) this.snare(t, 0.29, 0.06);
      if (s === 14 && hi > 0.3) this.snare(t, 0.12, -0.12); // ghost snare
      if (s % 2 === 0) this.hat(t, s === 6 || s === 14, s % 4 === 0 ? 0.075 : 0.055, 0.18);
      else if (hi > 0.4) this.hat(t, false, 0.03, -0.22);
      if (hi > 0.65 && s % 2 === 1) this.hat(t, false, 0.022, 0.3);
      if (s === 7 || s === 15) this.noise(t, 0.08, 0.05, m, { type: "bandpass", f0: 3200, q: 1.6, pan: -0.3 });
    } else if (s === 0 || s === 8) {
      this.kick(t, 0.4);
      this.noise(t, 0.2, 0.1, m, { type: "bandpass", f0: 2200, q: 1, rev: 0.2 });
    }

    // ---- bass
    const bassIn = section !== 2 || build;
    if (bassIn && BASS_PAT[s]) {
      const oct = s === 11 || s === 13 ? 12 : 0;
      const n = chord.root + oct;
      this.saw(NOTE(n), t, sd * 2.1, 0.16, m, {
        voices: 2,
        spread: 6,
        cutoff: 420 + hi * 780,
        cutoffTo: 240,
        attack: 0.004,
        hold: sd * 0.9,
      });
      this.tone(NOTE(n - 12), t, sd * 2.1, "sine", 0.24, m, { attack: 0.004, hold: sd * 0.9 });
    }

    // ---- arp: 16ths, widening as intensity climbs
    const arpIn = section !== 2 || barIn >= 4;
    if (arpIn && (hi > 0.12 || section === 1)) {
      const n = chord.arp[ARP_ORDER[s] % chord.arp.length] + 12;
      const v = 0.032 + hi * 0.028;
      this.fm(NOTE(n), t, sd * 1.5, v, m, {
        ratio: 2,
        index: 1.8,
        pan: s % 2 ? 0.34 : -0.34,
        rev: 0.2,
      });
    }

    // ---- chord stabs on the offbeat, once the groove is up
    if (hi > 0.45 && (s === 3 || s === 11)) {
      chord.stab.forEach((n, i) => {
        this.saw(NOTE(n), t, sd * 1.4, 0.03, m, {
          voices: 2,
          spread: 9,
          cutoff: 3200,
          cutoffTo: 900,
          attack: 0.004,
          hold: sd * 0.5,
          pan: (i - 1) * 0.28,
          rev: 0.18,
        });
      });
    }

    // ---- lead hook (B section, plus the last two bars of the breakdown)
    if (section === 1 || (section === 2 && barIn >= 6)) {
      // section 1 spans hook steps 0-127; the breakdown callback reuses its
      // final two bars so the melody returns over the build
      const off = section === 1 ? (bar - 8) * 16 : 96 + (barIn - 6) * 16;
      for (const [hs, hn, len] of HOOK) {
        if (hs !== off + s) continue;
        const dur = sd * len * 0.92;
        this.saw(NOTE(hn), t, dur, 0.075, m, {
          voices: 3,
          spread: 12,
          cutoff: 3400,
          cutoffTo: 2200,
          attack: 0.012,
          hold: dur * 0.55,
          rev: 0.26,
          pan: 0.05,
        });
        this.tone(NOTE(hn - 12), t, dur, "triangle", 0.03, m, { attack: 0.012, hold: dur * 0.5 });
      }
    }

    // ---- riser into the loop point
    if (section === 2 && bar === 23 && s === 8) {
      this.noise(t, sd * 8, 0.16, m, { type: "bandpass", f0: 400, f1: 7000, q: 1.6, attack: 0.4, rev: 0.3 });
    }
    // ---- downbeat impact at the top of the cycle
    if (bar === 0 && s === 0) {
      this.tone(48, t, 1.1, "sine", 0.3, m, { slideTo: 32, attack: 0.004, hold: 0.12, rev: 0.2 });
      this.noise(t, 0.5, 0.1, m, { type: "lowpass", f0: 1800, f1: 200, rev: 0.3 });
    }
  }
}

