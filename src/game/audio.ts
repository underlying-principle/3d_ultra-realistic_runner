// Rail Runner sound engine.
//
//  - SFX      : real CC0 recordings (Kenney / rubberduck via OpenGameArt), re-encoded to small mono MP3,
//               layered per event with pitch / pan variation so nothing ever sounds machine-gunned.
//  - Music    : two CC0 tracks (menu / run) streamed through <audio> and cross-faded at the loop point.
//  - Trains   : moving trains each get a spatial voice (rail-clatter loop, Doppler pitch, pan, distance
//               low-pass) so you hear them coming, thundering past and fading away.
//  - Platform : every reason to be silent (tab hidden, ad playing, platform pause / audio-off, user mute)
//               is tracked in one place, as Playgama requires.
//
// If a sample is missing or cannot be decoded the original synth voice plays instead, so the game is never silent.
import { SynthEngine } from "./synth";
import { SFX } from "./samples";
import menuUrl from "../assets/audio/menu_theme.mp3";
import runUrl from "../assets/audio/run_theme.mp3";

interface PlayOpts {
  vol?: number;
  rate?: number;
  pan?: number;
  rev?: number;
  delay?: number;
  jitter?: number;
  lp?: number;
}

interface TrainVoice {
  src: AudioBufferSourceNode;
  gain: GainNode;
  lp: BiquadFilterNode;
  pan: StereoPannerNode;
}

interface Track {
  url: string;
  blob: string | null;
  els: HTMLAudioElement[];
  gains: GainNode[];
  level: GainNode | null;
  active: number;
  on: boolean;
  switching: boolean;
  hideTimer: number | null;
}

type Want = "menu" | "run" | "none";

const XF = 3.2; // loop cross-fade, seconds
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const pickOne = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

function b64ToBuf(uri: string): ArrayBuffer {
  const bin = atob(uri.slice(uri.indexOf(",") + 1));
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
}

export class AudioEngine extends SynthEngine {
  private buffers = new Map<string, AudioBuffer>();
  private extrasReady = false;
  private reasons = new Set<string>();
  private platformMuted = false;
  private sfxBus!: GainNode;
  private musicLP!: BiquadFilterNode;
  private tracks: Record<"menu" | "run", Track> = {
    menu: { url: menuUrl, blob: null, els: [], gains: [], level: null, active: 0, on: false, switching: false, hideTimer: null },
    run: { url: runUrl, blob: null, els: [], gains: [], level: null, active: 0, on: false, switching: false, hideTimer: null },
  };
  private want: Want = "none";
  musicTimer: number | null = null;
  private railSrc: AudioBufferSourceNode | null = null;
  private railGain!: GainNode;
  private railLP!: BiquadFilterNode;
  private trainVoices: TrainVoice[] = [];
  private lastHorn = -9;
  private muffled = false;
  private ticking = false;
  private activeVoices = 0;

  // ------------------------------------------------------------------ setup
  init() {
    super.init();
    const ctx = this.ctx;
    if (!ctx || this.extrasReady) return;
    this.extrasReady = true;
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 1;
    this.sfxBus.connect(this.sfx);
    this.music.gain.value = 0.62;
    // music path: tracks -> lowpass (used to muffle on death) -> music bus
    this.musicLP = ctx.createBiquadFilter();
    this.musicLP.type = "lowpass";
    this.musicLP.frequency.value = 20000;
    this.musicLP.connect(this.music);

    // player's own wheel clatter, driven by speed
    this.railGain = ctx.createGain();
    this.railGain.gain.value = 0;
    this.railLP = ctx.createBiquadFilter();
    this.railLP.type = "lowpass";
    this.railLP.frequency.value = 700;
    this.railLP.connect(this.railGain);
    this.railGain.connect(this.sfx);

    this.applyMaster();
    void this.decodeAll();
    this.musicTimer = window.setInterval(() => void this.tickMusic(), 120);
    if (this.reasons.size) this.suspend(true);
  }

  private async decodeAll() {
    const ctx = this.ctx!;
    await Promise.all(
      Object.keys(SFX).map(async (n) => {
        try {
          const ab = b64ToBuf(SFX[n]);
          const buf: AudioBuffer = await new Promise((res, rej) => {
            const p = ctx.decodeAudioData(ab, res, rej) as unknown as Promise<AudioBuffer> | undefined;
            if (p && typeof p.catch === "function") p.catch(rej);
          });
          this.buffers.set(n, buf);
        } catch {
          /* sample stays missing -> synth fallback */
        }
      })
    );
    this.syncRail();
  }

  // ------------------------------------------------------- mute / pause plumbing
  private applyMaster() {
    if (!this.ctx || !this.master) return;
    const off = this.muted || this.platformMuted;
    this.master.gain.setTargetAtTime(off ? 0 : 0.85, this.ctx.currentTime, 0.04);
  }

  setMuted(m: boolean) {
    this.muted = m;
    this.applyMaster();
  }

  /** the host platform asked for silence (Playgama audio state) */
  setPlatformMuted(m: boolean) {
    this.platformMuted = m;
    this.applyMaster();
  }

  /** hold silence for a named reason ("hidden", "ad", "platform-pause"); resumes when no reasons remain */
  hold(reason: string, on: boolean) {
    if (on) this.reasons.add(reason);
    else this.reasons.delete(reason);
    this.suspend(this.reasons.size > 0);
  }

  suspend(s: boolean) {
    super.suspend(s);
    for (const k of ["menu", "run"] as const) {
      const t = this.tracks[k];
      if (s) t.els.forEach((e) => e.pause());
      else if (t.on) t.els[t.active]?.play().catch(() => {});
    }
  }

  // ------------------------------------------------------------- sample playback
  private play(names: string | string[], o: PlayOpts = {}): boolean {
    const ctx = this.ctx;
    if (!ctx || this.suspended || this.activeVoices >= 28) return false;
    const n = Array.isArray(names) ? pickOne(names) : names;
    const buf = this.buffers.get(n);
    if (!buf) return false;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    this.activeVoices++;
    src.onended = () => {
      if (this.activeVoices > 0) this.activeVoices--;
    };
    const j = o.jitter ?? 0.06;
    src.playbackRate.value = (o.rate ?? 1) * (1 + (Math.random() * 2 - 1) * j);
    const g = ctx.createGain();
    g.gain.value = o.vol ?? 1;
    let node: AudioNode = src;
    if (o.lp) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = o.lp;
      node.connect(f);
      node = f;
    }
    node.connect(g);
    let out: AudioNode = g;
    if (o.pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(o.pan, -1, 1);
      g.connect(p);
      out = p;
    }
    out.connect(this.sfxBus);
    if (o.rev) {
      const s = ctx.createGain();
      s.gain.value = o.rev;
      out.connect(s);
      s.connect((this as unknown as { revSend: AudioNode }).revSend);
    }
    src.start(ctx.currentTime + (o.delay ?? 0));
    return true;
  }

  // ------------------------------------------------------------------- sfx
  coin(streak: number) {
    const ladder = [0, 2, 4, 5, 7, 9, 11, 12];
    const semi = ladder[streak % 8];
    const ok = this.play(["pluck1", "pluck2"], { vol: 0.62, rate: Math.pow(2, (semi + 5) / 12), jitter: 0.004, rev: 0.12, pan: (Math.random() - 0.5) * 0.2 });
    if (!ok) return super.coin(streak);
    this.play("pluck2", { vol: 0.2, rate: Math.pow(2, (semi + 17) / 12), delay: 0.045, jitter: 0.004, rev: 0.2 });
    if (streak % 4 === 3) this.play("coins", { vol: 0.28, rate: 1.1 });
  }

  jump(high = false) {
    if (!this.play(["cloth1", "cloth3"], { vol: 0.5, rate: high ? 1.15 : 1 })) return super.jump(high);
    this.play("slice2", { vol: 0.2, rate: 1.4, delay: 0.02 });
    this.play("step1", { vol: 0.3, rate: 0.8 });
  }

  land() {
    if (!this.play("leather", { vol: 0.55, rate: 0.85 })) return super.land();
    this.play(["step0", "step2"], { vol: 0.5, rate: 0.62 });
    this.play("slam5", { vol: 0.12, rate: 1.4, lp: 900 });
  }

  roll() {
    if (!this.play("cloth2", { vol: 0.55, rate: 0.85 })) return super.roll();
    this.play("slice1", { vol: 0.22, rate: 0.8, delay: 0.04 });
    this.play("leather", { vol: 0.35, rate: 1.1, delay: 0.3 });
  }

  swipe() {
    if (!this.play(["slice2", "slice1"], { vol: 0.3, rate: 1.35, pan: (Math.random() - 0.5) * 0.7, lp: 6000 })) super.swipe();
  }

  footstep(alt: boolean) {
    if (!this.play(["step0", "step1", "step2", "step3"], { vol: 0.34, rate: 0.9, pan: alt ? 0.12 : -0.12, lp: 3500, jitter: 0.12 })) super.footstep(alt);
  }

  stumble() {
    if (!this.play("hit3", { vol: 0.8, rate: 0.9 })) return super.stumble();
    this.play("cloth4", { vol: 0.5, rate: 0.8, delay: 0.03 });
    this.play("metalHit3", { vol: 0.3, rate: 0.8, delay: 0.02 });
  }

  crash() {
    if (!this.play("explosion", { vol: 0.9, rate: 0.75 })) return super.crash();
    this.play("slam3", { vol: 0.9, rate: 0.7 });
    this.play("metalHit2", { vol: 0.65, rate: 0.85, delay: 0.02 });
    this.play("metalFall3", { vol: 0.5, rate: 0.9, delay: 0.12, rev: 0.2 });
    this.play("rockBreak2", { vol: 0.4, rate: 1, delay: 0.08 });
    this.play("sciExp1", { vol: 0.28, rate: 0.6, delay: 0.01, lp: 1200 });
  }

  /** muffle the music (death) and bring it back (revive / restart) */
  muffle(on: boolean) {
    if (!this.ctx || !this.musicLP || this.muffled === on) return;
    this.muffled = on;
    const t = this.ctx.currentTime;
    this.musicLP.frequency.cancelScheduledValues(t);
    this.musicLP.frequency.setTargetAtTime(on ? 420 : 20000, t, on ? 0.12 : 0.35);
  }

  powerup() {
    if (!this.play("conf4", { vol: 0.75, rate: 1 })) return super.powerup();
    this.play("max4", { vol: 0.5, rate: 1.1, delay: 0.05, rev: 0.2 });
    this.play("tele1", { vol: 0.3, rate: 1.4, delay: 0.02 });
  }

  powerEnd() {
    if (!this.play("min4", { vol: 0.6, rate: 0.95 })) super.powerEnd();
  }

  /** train horn - optional pan so approaching trains announce which side they come from */
  horn(pan = 0, vol = 0.55) {
    const now = this.ctx?.currentTime ?? 0;
    if (now - this.lastHorn < 0.8) return;
    this.lastHorn = now;
    if (!this.play("horn", { vol, rate: 0.96 + Math.random() * 0.1, pan, rev: 0.25, jitter: 0 })) super.horn();
  }

  jetpack() {
    if (!this.play("rocket", { vol: 0.55, rate: 1.05 })) return super.jetpack();
    this.play("tele1", { vol: 0.25, rate: 0.7 });
  }

  click() {
    if (!this.play("click1", { vol: 0.7, rate: 1.1 })) return super.click();
    this.play("tick4", { vol: 0.35, rate: 1.3, delay: 0.01 });
  }

  buy() {
    if (!this.play("coinsBig", { vol: 0.6 })) return super.buy();
    this.play("conf1", { vol: 0.6, delay: 0.1 });
  }

  portal() {
    if (!this.play("tele2", { vol: 0.75, rev: 0.3 })) return super.portal();
    this.play("weird3", { vol: 0.35, rate: 0.8, delay: 0.1 });
  }

  dive() {
    if (!this.play("tele2", { vol: 0.6, rate: 0.7 })) return super.dive();
    this.play("rocket", { vol: 0.3, rate: 1.4, delay: 0.05 });
  }

  chute() {
    if (!this.play("cloth1", { vol: 0.7, rate: 0.6 })) return super.chute();
    this.play("spring3", { vol: 0.3, rate: 0.9, delay: 0.02 });
  }

  drill() {
    if (!this.play("rocket", { vol: 0.5, rate: 0.5 })) return super.drill();
    for (let i = 0; i < 6; i++) this.play("metalSheet3", { vol: 0.28, rate: 0.7 + (i % 2) * 0.15, delay: i * 0.13 });
    this.play("rockBreak1", { vol: 0.35, rate: 1.1 });
  }

  hover() {
    if (!this.play("tele1", { vol: 0.6, rate: 1.1 })) return super.hover();
    this.play("misc2", { vol: 0.35, rate: 1.2, delay: 0.05 });
  }

  shieldBreak() {
    if (!this.play(["glass2", "glass3"], { vol: 0.85, rev: 0.2 })) return super.shieldBreak();
    this.play("conf3", { vol: 0.4, rate: 1.5, delay: 0.02 });
  }

  box() {
    if (!this.play("bell2", { vol: 0.7, rev: 0.2 })) return super.box();
    this.play("conf3", { vol: 0.55, delay: 0.06 });
    this.play("coins", { vol: 0.4, delay: 0.12 });
  }

  near() {
    if (!this.play("slice1", { vol: 0.5, rate: 1.25, lp: 7000 })) return super.near();
    this.play("pluck2", { vol: 0.25, rate: 2.2, delay: 0.04 });
  }

  levelUp() {
    if (!this.play("bell1", { vol: 0.7, rev: 0.3 })) return super.levelUp();
    this.play("conf2", { vol: 0.65, delay: 0.05 });
    this.play("max4", { vol: 0.45, delay: 0.15 });
    this.play("coinsBig", { vol: 0.4, delay: 0.2 });
  }

  laser(on: boolean) {
    if (!this.play(on ? "laser1" : "laser2", { vol: 0.35, rate: on ? 1.2 : 0.9, pan: (Math.random() - 0.5) * 0.5 })) super.laser(on);
  }

  zone() {
    if (!this.play("gong2", { vol: 0.55, rate: 0.8, rev: 0.3 })) return super.zone();
    this.play("weird1", { vol: 0.3, rate: 0.9, delay: 0.05 });
  }

  thud() {
    if (!this.play(["rock2", "rock3"], { vol: 0.85, rate: 0.9 })) return super.thud();
    this.play("slam4", { vol: 0.7, rate: 0.7 });
  }

  /** heavy impact when a boulder / pole / crusher lands or smashes */
  smash(kind: "rock" | "wood" | "metal" = "rock") {
    const n = kind === "wood" ? ["woodBreak", "woodFall"] : kind === "metal" ? ["metalSlam", "metalFall1"] : ["rock1", "rockBreak1"];
    if (!this.play(n, { vol: 0.85, rate: 0.9 })) return super.thud();
    this.play("slam7", { vol: 0.5, rate: 0.75 });
  }

  /** creak / groan that telegraphs a hazard about to fail */
  creak() {
    this.play(["metalSheet3", "metalFall3"], { vol: 0.35, rate: 0.55, jitter: 0.1, rev: 0.2 });
  }

  caught() {
    if (!this.play("slam3", { vol: 0.85, rate: 0.85 })) return super.caught();
    this.play("hit5", { vol: 0.75, rate: 0.8, delay: 0.02 });
    this.play("metalHit3", { vol: 0.5, rate: 0.9, delay: 0.05 });
    this.play("err3", { vol: 0.45, rate: 0.78, delay: 0.1 });
  }

  edgeFall() {
    if (!this.play("weird3", { vol: 0.7, rate: 0.65, rev: 0.35 })) return super.edgeFall();
    this.play("tele2", { vol: 0.45, rate: 0.55, delay: 0.05 });
    this.play("slice1", { vol: 0.4, rate: 0.55, delay: 0.1 });
  }

  explode() {
    if (!this.play("explosion", { vol: 0.95, rate: 0.85 })) return super.explode();
    this.play("sciExp1", { vol: 0.65, rate: 0.75, delay: 0.02 });
    this.play("slam7", { vol: 0.75, rate: 0.7 });
  }

  zap() {
    if (!this.play("laser1", { vol: 0.65, rate: 1.3 })) return super.zap();
    this.play("sciExp1", { vol: 0.45, rate: 1.6, delay: 0.02 });
  }

  // ----------------------------------------------------- wheels + wind (speed bed)
  private syncRail() {
    const ctx = this.ctx;
    if (!ctx || this.railSrc) return;
    const b = this.buffers.get("railLoop");
    if (!b) return;
    const s = ctx.createBufferSource();
    s.buffer = b;
    s.loop = true;
    s.connect(this.railLP);
    s.start();
    this.railSrc = s;
  }

  setWind(speedNorm: number, active: boolean) {
    super.setWind(speedNorm, active);
    if (!this.ctx || !this.railGain) return;
    const t = this.ctx.currentTime;
    const s = clamp(speedNorm, 0, 1);
    this.railGain.gain.setTargetAtTime(active ? 0.1 + s * 0.28 : 0, t, 0.3);
    this.railLP.frequency.setTargetAtTime(380 + s * 900, t, 0.3);
    if (this.railSrc) this.railSrc.playbackRate.setTargetAtTime(0.7 + s * 0.55, t, 0.3);
  }

  // ------------------------------------------------------------ moving trains
  private makeTrainVoice(): TrainVoice | null {
    const ctx = this.ctx;
    const buf = this.buffers.get("railLoop");
    if (!ctx || !buf) return null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 800;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan = ctx.createStereoPanner();
    src.connect(lp);
    lp.connect(gain);
    gain.connect(pan);
    pan.connect(this.sfxBus);
    src.start(0, Math.random() * buf.duration);
    return { src, gain, lp, pan };
  }

  /**
   * Called every frame with each moving train near the player.
   * x: lateral offset (m, + = right), z: distance of the train centre (negative = ahead, positive = behind),
   * v: closing speed (m/s), len: train length.
   */
  trains(list: { x: number; z: number; v: number; len: number }[]) {
    const ctx = this.ctx;
    if (!ctx || !this.extrasReady || this.suspended) return;
    while (this.trainVoices.length < 4) {
      const v = this.makeTrainVoice();
      if (!v) return;
      this.trainVoices.push(v);
    }
    const t = ctx.currentTime;
    const sorted = list.slice().sort((a, b) => Math.abs(a.z) - Math.abs(b.z)).slice(0, this.trainVoices.length);
    this.trainVoices.forEach((tv, i) => {
      const d = sorted[i];
      if (!d || !Number.isFinite(d.z) || !Number.isFinite(d.x) || !Number.isFinite(d.v) || !Number.isFinite(d.len)) {
        tv.gain.gain.setTargetAtTime(0, t, 0.12);
        return;
      }
      const edge = Math.max(0, Math.abs(d.z) - d.len / 2); // distance to the nearest end of the train body
      const dist = Math.hypot(edge, d.x * 0.8);
      const near = clamp(1 - dist / 120, 0, 1);
      const loud = Math.pow(near, 1.6) * 0.95 + (dist < 4 ? 0.25 : 0);
      const approaching = d.z < 0;
      const pass = clamp(1 - edge / 6, 0, 1);
      const doppler = (approaching ? 1 : -1) * clamp(d.v / 70, 0, 1) * 0.22 * (1 - pass * 0.6);
      if (!Number.isFinite(loud) || !Number.isFinite(doppler) || !Number.isFinite(near)) {
        tv.gain.gain.setTargetAtTime(0, t, 0.12);
        return;
      }
      tv.gain.gain.setTargetAtTime(loud, t, 0.08);
      tv.src.playbackRate.setTargetAtTime(clamp(1 + doppler, 0.6, 1.4), t, 0.1);
      tv.lp.frequency.setTargetAtTime(500 + near * near * 6500, t, 0.1);
      tv.pan.pan.setTargetAtTime(clamp(d.x / 9, -1, 1) * (1 - pass * 0.5), t, 0.08);
    });
  }

  silenceTrains() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.trainVoices.forEach((tv) => tv.gain.gain.setTargetAtTime(0, t, 0.1));
  }

  // ------------------------------------------------------------------- music
  private async ensureTrack(k: "menu" | "run") {
    const tr = this.tracks[k];
    const ctx = this.ctx;
    if (!ctx || tr.els.length) return;
    if (!tr.blob) {
      try {
        tr.blob = URL.createObjectURL(await (await fetch(tr.url)).blob());
      } catch {
        tr.blob = tr.url;
      }
    }
    if (tr.els.length) return;
    tr.level = ctx.createGain();
    tr.level.gain.value = 0;
    tr.level.connect(this.musicLP);
    for (let i = 0; i < 2; i++) {
      const el = new Audio();
      el.src = tr.blob;
      el.preload = "auto";
      el.loop = false;
      const g = ctx.createGain();
      g.gain.value = 0;
      ctx.createMediaElementSource(el).connect(g);
      g.connect(tr.level);
      tr.els.push(el);
      tr.gains.push(g);
    }
  }

  startMusic() {
    this.want = "run";
    void this.tickMusic();
  }
  menuMusic() {
    this.want = "menu";
    void this.tickMusic();
  }
  stopMusic() {
    this.want = "none";
    void this.tickMusic();
  }
  /** keep the music a little lower under panels */
  musicLevel(v: number) {
    if (this.ctx && this.music) this.music.gain.setTargetAtTime(0.62 * v, this.ctx.currentTime, 0.3);
  }

  private async tickMusic() {
    const ctx = this.ctx;
    if (!ctx || this.suspended || this.ticking) return;
    this.ticking = true;
    try {
      for (const k of ["menu", "run"] as const) {
        const tr = this.tracks[k];
        const should = this.want === k;
        if (should && !tr.els.length) await this.ensureTrack(k);
        if (!tr.els.length || !tr.level) continue;
        const t = ctx.currentTime;
        if (should && this.want === k) {
          if (tr.hideTimer) {
            window.clearTimeout(tr.hideTimer);
            tr.hideTimer = null;
          }
          const cur = tr.els[tr.active];
          if (!tr.on) {
            tr.on = true;
            cur.currentTime = 0;
            tr.gains[tr.active].gain.cancelScheduledValues(t);
            tr.gains[tr.active].gain.setValueAtTime(1, t);
            cur.play().catch(() => {
              tr.on = false; // blocked by the autoplay policy: retried on the next tick
            });
            tr.level.gain.cancelScheduledValues(t);
            tr.level.gain.setValueAtTime(0, t);
            tr.level.gain.linearRampToValueAtTime(k === "menu" ? 0.9 : 1, t + 1.4);
          } else if (cur.paused) {
            cur.play().catch(() => {});
          }
          if (k === "run") cur.playbackRate = 1 + this.intensity * 0.05;
          const dur = cur.duration;
          if (!tr.switching && Number.isFinite(dur) && dur > XF * 3 && cur.currentTime > dur - XF) {
            const nxt = tr.active ^ 1;
            const ne = tr.els[nxt];
            ne.currentTime = 0;
            ne.play().catch(() => {});
            tr.gains[nxt].gain.cancelScheduledValues(t);
            tr.gains[nxt].gain.setValueAtTime(0, t);
            tr.gains[nxt].gain.linearRampToValueAtTime(1, t + XF);
            tr.gains[tr.active].gain.cancelScheduledValues(t);
            tr.gains[tr.active].gain.setValueAtTime(1, t);
            tr.gains[tr.active].gain.linearRampToValueAtTime(0, t + XF);
            const old = tr.active;
            tr.active = nxt;
            tr.switching = true;
            window.setTimeout(() => {
              tr.els[old].pause();
              tr.switching = false;
            }, XF * 1000 + 100);
          }
        } else if (tr.on) {
          tr.on = false;
          tr.level.gain.cancelScheduledValues(t);
          tr.level.gain.setValueAtTime(tr.level.gain.value, t);
          tr.level.gain.linearRampToValueAtTime(0, t + 0.9);
          if (tr.hideTimer) window.clearTimeout(tr.hideTimer);
          tr.hideTimer = window.setTimeout(() => {
            if (!tr.on) tr.els.forEach((e) => e.pause());
          }, 1000);
        }
      }
    } finally {
      this.ticking = false;
    }
  }
}

export const audio = new AudioEngine();
