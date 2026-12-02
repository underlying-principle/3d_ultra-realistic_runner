import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { audio } from "./audio";
import {
  Assets,
  CAR_LEN,
  CHUNK_LEN,
  GUARD_SKIN,
  LANE_W,
  RAMP_LEN,
  SKINS,
  TRAIN_TOP,
  buildRunner,
  poseRunner,
  type Pose,
  type PoseMode,
  type Runner,
} from "./models";
import { Particles, Sky, makeTOD, sampleTOD, type TOD } from "./environment";
import { makeGlow, rng, type PowerKind } from "./textures";

export type GameState = "menu" | "playing" | "paused" | "dying" | "over";
export type Quality = "low" | "medium" | "high";

export interface HudData {
  score: number;
  coins: number;
  best: number;
  magnet: number;
  jet: number;
  x2: number;
  boots: number;
  caught: boolean; // currently being chased (one more mistake = out)
  warn: [boolean, boolean, boolean];
  speedNorm: number;
}

export interface RunResult {
  score: number;
  coins: number;
  distance: number;
  best: number;
  newBest: boolean;
}

export interface GameEvents {
  onHud: (h: HudData) => void;
  onState: (s: GameState) => void;
  onGameOver: (r: RunResult) => void;
}

const QUALITY: Record<Quality, { dpr: number; shadow: number; bloom: boolean; decor: number }> = {
  low: { dpr: 1, shadow: 0, bloom: false, decor: 0 },
  medium: { dpr: 1.5, shadow: 1024, bloom: false, decor: 1 },
  high: { dpr: 2, shadow: 2048, bloom: true, decor: 2 },
};

const NUM_CHUNKS = 7;
const SPAWN_Z = -215;
const BASE_SPEED = 17;
const MAX_SPEED = 37;
const MAX_COINS = 420;
const POWER_TIME = { magnet: 10, jet: 7, x2: 12, boots: 10 };

const laneX = (l: number) => (l - 1) * LANE_W;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const rnd = (n: number) => Math.floor(Math.random() * n);

interface Obstacle {
  kind: "train" | "ramp" | "low" | "over";
  lane: number;
  z: number;
  len: number;
  halfW: number;
  mesh: THREE.Group;
  key: string;
  hit: boolean;
  extra: number;
  moving: boolean;
  warned: boolean;
}

interface Coin {
  x: number;
  y: number;
  z: number;
  alive: boolean;
  phase: number;
}

interface Pickup {
  kind: PowerKind;
  mesh: THREE.Group;
  lane: number;
  y: number;
  z: number;
}

export class Game {
  private container: HTMLElement;
  private events: GameEvents;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private sky = new Sky();
  private assets: Assets;
  private sun: THREE.DirectionalLight;
  private fill: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private tod: TOD = makeTOD();
  private todCycle = 0;

  private runner!: Runner;
  private guard: Runner;
  private skinIndex = 0;
  private sparks: Particles;
  private dust: Particles;

  private chunks: { group: THREE.Group; decor: THREE.Group }[] = [];
  private obstacles: Obstacle[] = [];
  private pools = new Map<string, THREE.Group[]>();
  private coinMesh: THREE.InstancedMesh;
  private coins: Coin[] = [];
  private pickups: Pickup[] = [];
  private dummy = new THREE.Object3D();
  private zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  // state
  state: GameState = "menu";
  private prevState: GameState = "menu";
  private quality: Quality = "medium";
  private dprScale = 1;
  private raf = 0;
  private lastT = 0;
  private time = 0;
  private perfAcc = 0;
  private perfFrames = 0;
  private perfGood = 0;
  private perfWarm = 0;
  private w = 1;
  private h = 1;

  // run
  private best = 0;
  private speed = 0;
  private runTime = 0;
  private distance = 0;
  private scoreF = 0;
  private coinsRun = 0;
  private cursor = -80;
  private rows = 0;
  private safe = 1;
  private streak = 0;
  private streakT = 0;
  private slowT = 0;
  private stumbleT = 0;
  private stumbleAnim = 0;
  private inv = 0;
  private dyingT = 0;
  private shake = 0;
  private hudT = 0;
  private dustT = 0;
  private reviveRamp = 1;
  private power = { magnet: 0, jet: 0, x2: 0, boots: 0 };
  private player = {
    x: 0,
    y: 0,
    vy: 0,
    lane: 1,
    prevLane: 1,
    grounded: true,
    rolling: 0,
    rollQueued: false,
    jumpBuf: 0,
    phase: 0,
    tilt: 0,
    wasGrounded: true,
    stepSign: 1,
    yaw: -2.2,
  };
  private guardZ = 14;
  private camPos = new THREE.Vector3(3, 1.4, 3.4);
  private camLook = new THREE.Vector3(0, 1, 0);
  private camY = 0;
  private camFov = 58;

  // input
  private touch: { id: number; x: number; y: number; done: boolean } | null = null;
  private cleanup: Array<() => void> = [];

  constructor(container: HTMLElement, events: GameEvents, opts: { quality: Quality; skin: number; best: number; muted: boolean }) {
    this.container = container;
    this.events = events;
    this.quality = opts.quality;
    this.skinIndex = opts.skin;
    this.best = opts.best;
    audio.muted = opts.muted;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;outline:none;";
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(58, 1, 0.1, 1200);
    this.assets = new Assets();

    // sky + environment lighting
    this.scene.add(this.sky.mesh);
    this.scene.fog = new THREE.Fog(0xffc58a, 60, 235);
    this.buildEnvironmentMap();

    // lights
    this.hemi = new THREE.HemisphereLight(0xa6c0ff, 0x7a5642, 0.75);
    this.scene.add(this.hemi);
    const sunDir = this.sky.mat.uniforms.uSunDir.value as THREE.Vector3;
    this.sun = new THREE.DirectionalLight(0xffb06a, 3.4);
    this.sun.position.copy(sunDir).multiplyScalar(90).add(new THREE.Vector3(0, 0, -20));
    this.sun.target.position.set(0, 0, -20);
    this.sun.shadow.camera.left = -40;
    this.sun.shadow.camera.right = 40;
    this.sun.shadow.camera.top = 40;
    this.sun.shadow.camera.bottom = -40;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 220;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);
    this.fill = new THREE.DirectionalLight(0x9db8ff, 0.7);
    this.fill.position.set(2, 6, 14);
    this.scene.add(this.fill);

    // world
    for (let i = 0; i < NUM_CHUNKS; i++) {
      const group = new THREE.Group();
      group.add(this.assets.getTrackChunk());
      const decor = new THREE.Group();
      group.add(decor);
      group.position.z = CHUNK_LEN / 2 - i * CHUNK_LEN;
      this.scene.add(group);
      this.chunks.push({ group, decor });
    }

    // coins
    this.coinMesh = new THREE.InstancedMesh(this.assets.coinGeo, this.assets.coinMat, MAX_COINS);
    this.coinMesh.frustumCulled = false;
    this.coinMesh.castShadow = false;
    for (let i = 0; i < MAX_COINS; i++) {
      this.coins.push({ x: 0, y: 0, z: 0, alive: false, phase: Math.random() * 6 });
      this.coinMesh.setMatrixAt(i, this.zeroMatrix);
    }
    this.scene.add(this.coinMesh);

    // particles
    const glow = makeGlow();
    this.sparks = new Particles(260, 0.34, glow);
    this.dust = new Particles(160, 0.9, glow);
    this.scene.add(this.sparks.points, this.dust.points);

    // characters
    this.setSkin(this.skinIndex);
    this.guard = buildRunner(GUARD_SKIN);
    this.guard.root.visible = false;
    this.scene.add(this.guard.root);

    this.applyQuality(this.quality);
    this.populateAllChunks();
    this.resize();
    this.bind();
    this.enterMenu();
    this.lastT = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  // ===================================================================== setup
  private buildEnvironmentMap() {
    const pm = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const s = new Sky();
    const tod = makeTOD();
    sampleTOD(0, tod);
    this.applySkyUniforms(s, tod);
    envScene.add(s.mesh);
    const rt = pm.fromScene(envScene, 0.02, 0.1, 1000);
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.9;
    pm.dispose();
    s.mesh.geometry.dispose();
    s.mat.dispose();
  }

  private applySkyUniforms(s: Sky, t: TOD) {
    const u = s.mat.uniforms;
    (u.uTop.value as THREE.Color).copy(t.top);
    (u.uMid.value as THREE.Color).copy(t.mid);
    (u.uHor.value as THREE.Color).copy(t.hor);
    (u.uSunColor.value as THREE.Color).copy(t.sun);
    (u.uCloud.value as THREE.Color).copy(t.cloud);
    u.uNight.value = t.night;
    u.uSunVis.value = clamp(1 - t.night * 1.3, 0, 1) * 0.9 + t.night * 0.25;
  }

  applyQuality(q: Quality) {
    this.quality = q;
    const cfg = QUALITY[q];
    this.sun.castShadow = cfg.shadow > 0;
    this.renderer.shadowMap.enabled = cfg.shadow > 0;
    if (cfg.shadow > 0 && this.sun.shadow.mapSize.x !== cfg.shadow) {
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      this.sun.shadow.mapSize.set(cfg.shadow, cfg.shadow);
    }
    this.coinMesh.castShadow = q === "high";
    if (cfg.bloom) this.ensureComposer();
    this.dprScale = 1;
    this.perfWarm = 0;
    this.applyPixelRatio();
    if (this.chunks.length) this.populateAllChunks();
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (m) (Array.isArray(m) ? m : [m]).forEach((mm) => (mm.needsUpdate = true));
    });
  }

  private ensureComposer() {
    if (this.composer) return;
    const rt = new THREE.WebGLRenderTarget(this.w, this.h, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(this.w, this.h), 0.42, 0.65, 0.95);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(this.w, this.h);
  }

  private applyPixelRatio() {
    const cfg = QUALITY[this.quality];
    const pr = Math.max(0.5, Math.min(window.devicePixelRatio || 1, cfg.dpr) * this.dprScale);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(this.w, this.h, false);
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(this.w, this.h);
    }
  }

  private populateAllChunks() {
    const cfg = QUALITY[this.quality];
    for (const c of this.chunks) this.assets.populate(c.decor, rng((Math.random() * 1e9) | 0), cfg.decor);
  }

  setQuality(q: Quality) {
    if (q !== this.quality) this.applyQuality(q);
  }

  setMuted(m: boolean) {
    audio.setMuted(m);
  }

  setBest(b: number) {
    this.best = b;
  }

  setSkin(i: number) {
    this.skinIndex = i;
    if (this.runner) {
      this.scene.remove(this.runner.root);
    }
    this.runner = buildRunner(SKINS[i] ?? SKINS[0]);
    this.runner.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true;
    });
    this.scene.add(this.runner.root);
  }

  // ===================================================================== input
  private bind() {
    const el = this.renderer.domElement;
    const onKey = (e: KeyboardEvent) => {
      if (this.state !== "playing") return;
      switch (e.code) {
        case "ArrowLeft":
        case "KeyA":
          this.moveLane(-1);
          break;
        case "ArrowRight":
        case "KeyD":
          this.moveLane(1);
          break;
        case "ArrowUp":
        case "KeyW":
        case "Space":
          this.jump();
          break;
        case "ArrowDown":
        case "KeyS":
          this.roll();
          break;
        default:
          return;
      }
      e.preventDefault();
    };
    const onDown = (e: PointerEvent) => {
      if (this.state !== "playing") return;
      this.touch = { id: e.pointerId, x: e.clientX, y: e.clientY, done: false };
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    };
    const onMove = (e: PointerEvent) => {
      const t = this.touch;
      if (!t || t.id !== e.pointerId || this.state !== "playing") return;
      const dx = e.clientX - t.x;
      const dy = e.clientY - t.y;
      const th = Math.max(22, Math.min(this.w, this.h) * 0.045);
      if (Math.abs(dx) < th && Math.abs(dy) < th) return;
      if (Math.abs(dx) > Math.abs(dy)) this.moveLane(dx > 0 ? 1 : -1);
      else if (dy < 0) this.jump();
      else this.roll();
      // allow chained swipes without lifting the finger
      t.x = e.clientX;
      t.y = e.clientY;
    };
    const onUp = (e: PointerEvent) => {
      if (this.touch && this.touch.id === e.pointerId) this.touch = null;
    };
    const onCtx = (e: Event) => e.preventDefault();
    window.addEventListener("keydown", onKey);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("contextmenu", onCtx);
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.container);
    const onWin = () => this.resize();
    window.addEventListener("resize", onWin);
    this.cleanup.push(
      () => window.removeEventListener("keydown", onKey),
      () => el.removeEventListener("pointerdown", onDown),
      () => el.removeEventListener("pointermove", onMove),
      () => el.removeEventListener("pointerup", onUp),
      () => el.removeEventListener("pointercancel", onUp),
      () => el.removeEventListener("contextmenu", onCtx),
      () => ro.disconnect(),
      () => window.removeEventListener("resize", onWin)
    );
  }

  private moveLane(d: number) {
    const p = this.player;
    const nl = clamp(p.lane + d, 0, 2);
    if (nl === p.lane) {
      // bumped the edge – little wobble
      this.shake = Math.max(this.shake, 0.15);
      return;
    }
    p.prevLane = p.lane;
    p.lane = nl;
    audio.swipe();
  }

  private jump() {
    const p = this.player;
    if (this.power.jet > 0) return;
    if (p.grounded) {
      const boots = this.power.boots > 0;
      p.vy = boots ? 15.2 : 12.4;
      p.grounded = false;
      p.rolling = 0;
      audio.jump(boots);
      for (let i = 0; i < 6; i++)
        this.dust.spawn(p.x + (Math.random() - 0.5) * 0.5, p.y + 0.05, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 2, 0.8 + Math.random(), 1 + Math.random() * 2, 0.5, 0.35, 0.33, 0.3);
    } else {
      p.jumpBuf = 0.14;
    }
  }

  private roll() {
    const p = this.player;
    if (this.power.jet > 0) return;
    if (p.grounded) {
      if (p.rolling <= 0) {
        p.rolling = 0.62;
        audio.roll();
      }
    } else {
      p.vy = Math.min(p.vy, -26);
      p.rollQueued = true;
    }
  }

  // ===================================================================== state API
  private setState(s: GameState) {
    this.state = s;
    this.events.onState(s);
  }

  enterMenu() {
    this.clearWorld();
    this.speed = 0;
    this.power = { magnet: 0, jet: 0, x2: 0, boots: 0 };
    this.player.lane = 1;
    this.player.prevLane = 1;
    this.player.x = 0;
    this.player.y = 0;
    this.player.vy = 0;
    this.player.rolling = 0;
    this.player.grounded = true;
    this.guard.root.visible = false;
    this.stumbleT = 0;
    this.runner.jet.visible = false;
    this.setState("menu");
    audio.setWind(0, false);
  }

  start() {
    audio.init();
    audio.resume();
    this.clearWorld();
    this.runTime = 0;
    this.distance = 0;
    this.scoreF = 0;
    this.coinsRun = 0;
    this.cursor = -70;
    this.rows = 0;
    this.safe = 1;
    this.streak = 0;
    this.slowT = 0;
    this.stumbleT = 0;
    this.stumbleAnim = 0;
    this.inv = 0;
    this.dyingT = 0;
    this.reviveRamp = 1;
    this.power = { magnet: 0, jet: 0, x2: 0, boots: 0 };
    const p = this.player;
    p.lane = 1;
    p.prevLane = 1;
    p.x = 0;
    p.y = 0;
    p.vy = 0;
    p.grounded = true;
    p.rolling = 0;
    p.rollQueued = false;
    p.jumpBuf = 0;
    p.phase = 0;
    this.camY = 0;
    this.runner.jet.visible = false;
    this.guard.root.visible = false;
    this.speed = 0;
    this.setState("playing");
    audio.startMusic();
    this.emitHud(true);
  }

  pause() {
    if (this.state !== "playing") return;
    this.prevState = this.state;
    this.setState("paused");
    audio.setWind(0, false);
  }

  resume() {
    if (this.state !== "paused") return;
    this.lastT = performance.now();
    this.setState(this.prevState === "paused" ? "playing" : "playing");
  }

  revive() {
    if (this.state !== "over") return;
    // clear everything near the player
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const o = this.obstacles[i];
      if (o.z - o.len / 2 < 30 && o.z + o.len / 2 > -110) this.releaseObstacle(i);
    }
    for (const c of this.coins) if (c.alive && c.z > -110) c.alive = false;
    const p = this.player;
    p.y = 0;
    p.vy = 0;
    p.grounded = true;
    p.rolling = 0;
    this.stumbleT = 0;
    this.stumbleAnim = 0;
    this.inv = 3.2;
    this.dyingT = 0;
    this.reviveRamp = 0;
    this.guard.root.visible = false;
    this.lastT = performance.now();
    this.setState("playing");
    audio.startMusic();
    audio.powerup();
  }

  private clearWorld() {
    for (let i = this.obstacles.length - 1; i >= 0; i--) this.releaseObstacle(i);
    for (const c of this.coins) c.alive = false;
    for (const pk of this.pickups) this.scene.remove(pk.mesh);
    this.pickups.length = 0;
    this.sparks.clear();
    this.dust.clear();
  }

  // ===================================================================== pooling
  private acquire(key: string, make: () => THREE.Group) {
    const arr = this.pools.get(key);
    const m = arr && arr.length ? arr.pop()! : make();
    m.visible = true;
    this.scene.add(m);
    return m;
  }

  private releaseObstacle(i: number) {
    const o = this.obstacles[i];
    this.scene.remove(o.mesh);
    let arr = this.pools.get(o.key);
    if (!arr) this.pools.set(o.key, (arr = []));
    arr.push(o.mesh);
    this.obstacles.splice(i, 1);
  }

  private addObstacle(kind: Obstacle["kind"], lane: number, z: number, len: number, halfW: number, key: string, make: () => THREE.Group, extra = 0) {
    const mesh = this.acquire(key, make);
    mesh.position.set(laneX(lane), 0, z);
    this.obstacles.push({ kind, lane, z, len, halfW, mesh, key, hit: false, extra, moving: extra > 0, warned: false });
  }

  private addCoin(x: number, y: number, z: number) {
    for (let i = 0; i < MAX_COINS; i++) {
      const c = this.coins[i];
      if (!c.alive) {
        c.alive = true;
        c.x = x;
        c.y = y;
        c.z = z;
        return;
      }
    }
  }

  // ===================================================================== spawning
  private addLow(lane: number, z: number) {
    const v = rnd(2);
    this.addObstacle("low", lane, z, 0.7, 1.2, `low${v}`, () => this.assets.makeLowBarrier(v));
  }

  private addOver(lane: number, z: number) {
    this.addObstacle("over", lane, z, 0.7, 1.3, "over", () => this.assets.makeOverhead());
  }

  private addTrain(lane: number, zNear: number, cars: number, pal: number, graf: boolean, extra = 0) {
    const len = cars * CAR_LEN;
    const head = extra > 0;
    this.addObstacle("train", lane, zNear - len / 2, len, 1.15, `t${cars}|${pal}|${graf ? 1 : 0}|${head ? 1 : 0}`, () => this.assets.makeTrain(cars, pal, graf, head), extra);
    return len;
  }

  private addRamp(lane: number, zNear: number) {
    this.addObstacle("ramp", lane, zNear - RAMP_LEN / 2, RAMP_LEN, 1.05, "ramp", () => this.assets.makeRamp());
  }

  private coinLine(lane: number, zA: number, zB: number, y = 0.9, step = 1.9) {
    const x = laneX(lane);
    for (let z = zA; z > zB; z -= step) this.addCoin(x, y, z);
  }

  private coinArc(lane: number, zc: number, span = 3.6) {
    const x = laneX(lane);
    for (let t = -span; t <= span + 0.01; t += 1.2) this.addCoin(x, 0.95 + 1.35 * (1 - (t / span) * (t / span)), zc + t);
  }

  private maybePickup(lane: number, z: number, chance: number) {
    if (Math.random() > chance) return;
    const r = Math.random();
    const kind: PowerKind = r < 0.28 ? "magnet" : r < 0.55 ? "x2" : r < 0.8 ? "boots" : "jetpack";
    const mesh = this.assets.makePowerup(kind);
    mesh.position.set(laneX(lane), 1.2, z);
    this.scene.add(mesh);
    this.pickups.push({ kind, mesh, lane, y: 1.2, z });
  }

  private spawnRow(z0: number): number {
    const d = clamp(this.distance / 5000, 0, 1);
    this.rows++;
    if (this.power.jet > 0) return this.rowAir(z0);
    let type = "coins";
    if (this.rows > 2) {
      const w: Array<[string, number]> = [
        ["coins", 1.6 - d * 0.8],
        ["low", 2.2],
        ["over", 1.8],
        ["train", 2.6 + d],
        ["combo", 1.0 + d * 1.4],
        ["seq", d > 0.2 ? 1.1 : 0],
        ["oncoming", d > 0.1 ? 0.9 + d : 0],
      ];
      let tot = 0;
      for (const [, v] of w) tot += v;
      let r = Math.random() * tot;
      for (const [k, v] of w) {
        r -= v;
        if (r <= 0) {
          type = k;
          break;
        }
      }
    }
    switch (type) {
      case "low":
        return this.rowLow(z0, d);
      case "over":
        return this.rowOver(z0, d);
      case "train":
        return this.rowTrain(z0, d);
      case "combo":
        return this.rowCombo(z0);
      case "seq":
        return this.rowSeq(z0);
      case "oncoming":
        return this.rowOncoming(z0, d);
      default:
        return this.rowCoins(z0);
    }
  }

  private rowCoins(z0: number) {
    const n = 6 + rnd(6);
    let lane = this.safe;
    const snake = Math.random() < 0.5;
    const x0 = z0 - 1;
    for (let i = 0; i < n; i++) {
      if (snake && i === Math.floor(n / 2)) lane = clamp(lane + (Math.random() < 0.5 ? -1 : 1), 0, 2);
      this.addCoin(laneX(lane), 0.9, x0 - i * 1.9);
    }
    this.safe = lane;
    this.maybePickup((lane + 1 + rnd(2)) % 3, z0 - 2 - n * 0.95, 0.12);
    return n * 1.9 + 2;
  }

  private rowLow(z0: number, d: number) {
    const count = 1 + rnd(d > 0.3 ? 3 : 2);
    const lanes = [0, 1, 2].sort(() => Math.random() - 0.5).slice(0, count);
    for (const l of lanes) this.addLow(l, z0 - 2);
    const cl = lanes[rnd(lanes.length)];
    this.coinArc(cl, z0 - 2);
    const free = [0, 1, 2].filter((l) => !lanes.includes(l));
    if (free.length) this.coinLine(free[0], z0 - 0, z0 - 5, 0.9);
    return 7;
  }

  private rowOver(z0: number, d: number) {
    const count = 1 + rnd(d > 0.3 ? 3 : 2);
    const lanes = [0, 1, 2].sort(() => Math.random() - 0.5).slice(0, count);
    for (const l of lanes) {
      this.addOver(l, z0 - 2);
      this.coinLine(l, z0 - 0.2, z0 - 4.2, 0.6, 1.3);
    }
    return 7;
  }

  private rowTrain(z0: number, d: number) {
    const free = clamp(this.safe + rnd(3) - 1, 0, 2);
    const others = [0, 1, 2].filter((l) => l !== free);
    const two = d > 0.2 && Math.random() < 0.45;
    const blocked = two ? others : [others[rnd(2)]];
    const pal = rnd(6);
    let maxLen = 0;
    for (const l of blocked) {
      const cars = 1 + rnd(3);
      const ramp = Math.random() < 0.55;
      let zn = z0;
      let used = 0;
      if (ramp) {
        this.addRamp(l, zn);
        // coins on the slope
        for (let s = 1.2; s < RAMP_LEN - 0.5; s += 1.6) this.addCoin(laneX(l), 0.9 + (TRAIN_TOP * s) / RAMP_LEN, zn - s);
        zn -= RAMP_LEN;
        used += RAMP_LEN;
      }
      const len = this.addTrain(l, zn, cars, ramp ? pal : (pal + 1 + rnd(5)) % 6, Math.random() < 0.55);
      used += len;
      if (ramp) {
        for (let z = zn - 1.5; z > zn - len + 1; z -= 1.9) this.addCoin(laneX(l), TRAIN_TOP + 0.95, z);
        if (Math.random() < 0.5) this.maybePickup(l, zn - len / 2, 0.35);
      }
      maxLen = Math.max(maxLen, used);
    }
    // free lane content
    const r = Math.random();
    if (maxLen > 14 && r < 0.3) {
      this.addLow(free, z0 - maxLen * 0.5);
      this.coinArc(free, z0 - maxLen * 0.5);
    } else if (maxLen > 14 && r < 0.45) {
      this.addOver(free, z0 - maxLen * 0.5);
    }
    this.coinLine(free, z0 - 1, z0 - maxLen + 2, 0.9, 2.2);
    this.safe = free;
    return maxLen + 3;
  }

  private rowOncoming(z0: number, d: number) {
    const free = clamp(this.safe + rnd(3) - 1, 0, 2);
    const others = [0, 1, 2].filter((l) => l !== free);
    const two = d > 0.35 && Math.random() < 0.4;
    const blocked = two ? others : [others[rnd(2)]];
    const extra = 22;
    const sp = Math.max(this.speed, 20);
    const zs = z0 * ((sp + extra) / sp);
    const pal = rnd(6);
    for (const l of blocked) this.addTrain(l, zs, 1 + rnd(2), pal, false, extra);
    this.coinLine(free, z0 - 1, z0 - 18, 0.9, 2.2);
    this.safe = free;
    return 22;
  }

  private rowCombo(z0: number) {
    const kinds = [0, 1, 2].map(() => rnd(3)); // 0 none,1 low,2 over
    if (kinds.every((k) => k !== 0)) kinds[rnd(3)] = 0;
    for (let l = 0; l < 3; l++) {
      if (kinds[l] === 1) {
        this.addLow(l, z0 - 2);
        if (Math.random() < 0.5) this.coinArc(l, z0 - 2);
      } else if (kinds[l] === 2) this.addOver(l, z0 - 2);
      else this.coinLine(l, z0, z0 - 7, 0.9);
    }
    return 8;
  }

  private rowSeq(z0: number) {
    const lane = rnd(3);
    const n = 2 + rnd(2);
    const dz = Math.max(16, Math.max(this.speed, 22) * 0.95);
    for (let i = 0; i < n; i++) {
      const z = z0 - 2 - i * dz;
      if (i % 2 === 0) {
        this.addLow(lane, z);
        this.coinArc(lane, z, 3);
      } else {
        this.addOver(lane, z);
        this.coinLine(lane, z + 3, z - 3, 0.6, 1.3);
      }
    }
    const other = (lane + 1 + rnd(2)) % 3;
    this.coinLine(other, z0, z0 - (n - 1) * dz, 0.9, 2.4);
    return (n - 1) * dz + 6;
  }

  private rowAir(z0: number) {
    const n = 16;
    for (let i = 0; i < n; i++) {
      const lane = 1 + Math.round(Math.sin(i * 0.45 + this.rows) * 1.0);
      this.addCoin(laneX(clamp(lane, 0, 2)), 6.2 + Math.sin(i * 0.7) * 0.3, z0 - i * 2);
    }
    return n * 2 + 6;
  }

  private spawnAirNow() {
    for (let z = -26; z > -200; z -= 36) {
      const n = 16;
      for (let i = 0; i < n; i++) {
        const lane = 1 + Math.round(Math.sin(i * 0.45 + z * 0.1));
        this.addCoin(laneX(clamp(lane, 0, 2)), 6.2 + Math.sin(i * 0.7) * 0.3, z - i * 2);
      }
    }
  }

  // ===================================================================== gameplay update
  private updatePlaying(dt: number) {
    const p = this.player;
    this.runTime += dt;
    if (this.reviveRamp < 1) this.reviveRamp = Math.min(1, this.reviveRamp + dt / 1.2);
    const target = BASE_SPEED + (MAX_SPEED - BASE_SPEED) * (1 - Math.exp(-this.runTime / 90));
    const ramp = Math.min(1, this.runTime / 1.3);
    let speed = target * (0.25 + 0.75 * ramp * ramp) * (0.4 + 0.6 * this.reviveRamp);
    if (this.slowT > 0) {
      speed *= 0.5 + 0.5 * (1 - this.slowT / 0.45);
      this.slowT -= dt;
    }
    this.speed = speed;
    const dz = speed * dt;
    this.distance += dz;
    const mult = this.power.x2 > 0 ? 2 : 1;
    this.scoreF += dz * mult * 0.6;

    // timers
    for (const k of ["magnet", "jet", "x2", "boots"] as const) {
      if (this.power[k] > 0) {
        this.power[k] -= dt;
        if (this.power[k] <= 0) {
          this.power[k] = 0;
          audio.powerEnd();
          if (k === "jet") {
            this.inv = Math.max(this.inv, 1.8);
          }
        }
      }
    }
    if (this.inv > 0) this.inv -= dt;
    if (this.stumbleT > 0) this.stumbleT -= dt;
    if (this.stumbleAnim > 0) this.stumbleAnim -= dt;
    if (this.streakT > 0) {
      this.streakT -= dt;
      if (this.streakT <= 0) this.streak = 0;
    }
    if (p.jumpBuf > 0) p.jumpBuf -= dt;

    this.scroll(dz, dt);

    // spawn
    while (this.cursor > SPAWN_Z) {
      const d = clamp(this.distance / 5000, 0, 1);
      const gap = 8 + Math.max(speed, 22) * (0.95 - 0.3 * d);
      const z0 = this.cursor - gap;
      const len = this.spawnRow(z0);
      this.cursor = z0 - len;
    }

    // lane smoothing
    const tx = laneX(p.lane);
    const prevX = p.x;
    p.x += (tx - p.x) * (1 - Math.exp(-17 * dt));
    if (Math.abs(tx - p.x) < 0.002) p.x = tx;
    p.tilt += (clamp((tx - p.x) / LANE_W, -1, 1) - p.tilt) * (1 - Math.exp(-14 * dt));
    void prevX;

    // vertical
    const flying = this.power.jet > 0;
    const ph = p.rolling > 0 ? 0.8 : 1.7;
    const ground = flying ? 0 : this.resolveCollisions(dt);
    if (flying) {
      p.y += (5.2 - p.y) * (1 - Math.exp(-3.2 * dt));
      p.vy = 0;
      p.grounded = false;
      p.rolling = 0;
    } else {
      const g = this.power.boots > 0 ? 38 : 36;
      p.vy -= g * dt;
      p.y += p.vy * dt;
      p.wasGrounded = p.grounded;
      if (p.y <= ground) {
        p.y = ground;
        if (!p.grounded && p.vy < -6) {
          audio.land();
          for (let i = 0; i < 7; i++)
            this.dust.spawn(p.x + (Math.random() - 0.5) * 0.6, p.y + 0.05, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 3, 0.6 + Math.random(), 1 + Math.random() * 2, 0.5, 0.3, 0.28, 0.25);
        }
        p.vy = 0;
        p.grounded = true;
        if (p.rollQueued) {
          p.rollQueued = false;
          p.rolling = 0.62;
          audio.roll();
        }
        if (p.jumpBuf > 0) {
          p.jumpBuf = 0;
          this.jump();
        }
      } else if (p.y > ground + 0.02) {
        p.grounded = false;
      }
    }
    if (p.rolling > 0) p.rolling -= dt;

    // coins & pickups
    this.updateCoins(dt, dz, ph);
    this.updatePickups(dt, dz);

    // moving trains: horn + warnings
    for (const o of this.obstacles) {
      if (o.moving && !o.warned && o.z - o.len / 2 > -165) {
        o.warned = true;
        audio.horn();
      }
    }

    // guard
    if (this.stumbleT > 0 || this.state === "dying") {
      this.guard.root.visible = true;
      this.guardZ += (3.4 - this.guardZ) * (1 - Math.exp(-5 * dt));
    } else if (this.guard.root.visible) {
      this.guardZ += (18 - this.guardZ) * (1 - Math.exp(-2.5 * dt));
      if (this.guardZ > 14) this.guard.root.visible = false;
    } else this.guardZ = 14;

    // tod
    this.todCycle += (dz / 1500) * 1.0;

    // footsteps + dust
    if (p.grounded && p.rolling <= 0 && !flying) {
      p.phase += dt * (8.6 + speed * 0.3);
      const s = Math.sign(Math.sin(p.phase));
      if (s !== p.stepSign) {
        p.stepSign = s;
        audio.footstep(s > 0);
      }
      this.dustT -= dt;
      if (this.dustT <= 0) {
        this.dustT = 0.05;
        this.dust.spawn(p.x + (Math.random() - 0.5) * 0.3, p.y + 0.06, 0.2, (Math.random() - 0.5) * 1.4, 0.4 + Math.random() * 0.6, 1.0, 0.55, 0.28, 0.26, 0.23);
      }
    } else {
      p.phase += dt * 6;
    }
    if (flying) {
      for (let i = 0; i < 3; i++)
        for (const s of [-1, 1])
          this.sparks.spawn(p.x + s * 0.1 + (Math.random() - 0.5) * 0.08, p.y + 0.55, 0.36, (Math.random() - 0.5) * 0.8, -3 - Math.random() * 3, 3 + Math.random() * 2, 0.4, 2.2, 1.0, 0.25, 0);
    }

    audio.intensity = clamp((speed - 17) / 20, 0, 1);
    audio.setWind(clamp(speed / MAX_SPEED, 0, 1), true);

    this.emitHud(false, dt);
  }

  private scroll(dz: number, dt: number) {
    for (const c of this.chunks) {
      c.group.position.z += dz;
      if (c.group.position.z > CHUNK_LEN * 1.5) {
        c.group.position.z -= NUM_CHUNKS * CHUNK_LEN;
        this.assets.populate(c.decor, rng((Math.random() * 1e9) | 0), QUALITY[this.quality].decor);
      }
    }
    this.cursor += dz;
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const o = this.obstacles[i];
      o.z += dz + o.extra * dt;
      o.mesh.position.z = o.z;
      if (o.z - o.len / 2 > 24) this.releaseObstacle(i);
    }
    this.sparks.update(dt, dz);
    this.dust.update(dt, dz);
  }

  /** returns supporting ground height under the player; triggers hits */
  private resolveCollisions(dt: number): number {
    const p = this.player;
    const ph = p.rolling > 0 ? 0.8 : 1.7;
    const hw = 0.3;
    const hz = 0.32;
    let ground = 0;
    const tol = 0.42 + Math.max(0, -p.vy) * dt;
    for (const o of this.obstacles) {
      const zMin = o.z - o.len / 2;
      const zMax = o.z + o.len / 2;
      if (zMax < -hz || zMin > hz) continue;
      const xc = laneX(o.lane);
      if (Math.abs(p.x - xc) >= o.halfW + hw) continue;
      if (o.kind === "ramp") {
        const t = clamp(zMax / o.len, 0, 1);
        const hgt = TRAIN_TOP * t;
        if (p.y >= hgt - tol) ground = Math.max(ground, hgt);
        else this.hit(o, "side");
      } else if (o.kind === "train") {
        if (p.y >= TRAIN_TOP - tol) ground = Math.max(ground, TRAIN_TOP);
        else {
          const depth = zMax + hz;
          this.hit(o, depth < (o.moving ? 2.4 : 1.0) ? "front" : "side");
        }
      } else if (o.kind === "low") {
        if (!o.hit && p.y < 0.92) this.hit(o, "front");
      } else if (o.kind === "over") {
        if (!o.hit && p.y + ph > 1.12 && p.y < 2.9) this.hit(o, "front");
      }
    }
    return ground;
  }

  private hit(o: Obstacle, type: "front" | "side") {
    if (this.inv > 0 || this.state !== "playing") return;
    if (type === "front" && o.kind === "train") {
      this.crash();
      return;
    }
    if (this.stumbleT > 0) {
      this.crash();
      return;
    }
    // stumble
    this.stumbleT = 3.4;
    this.stumbleAnim = 0.6;
    this.slowT = 0.45;
    this.inv = 0.7;
    this.shake = 1;
    if (type === "side") {
      if (this.player.prevLane !== this.player.lane) this.player.lane = this.player.prevLane;
      else this.player.lane = clamp(this.player.lane + (this.player.lane === 0 ? 1 : -1), 0, 2);
    } else o.hit = true;
    audio.stumble();
    this.guardZ = 12;
    this.guard.root.visible = true;
    navigator.vibrate?.(60);
  }

  private crash() {
    if (this.state !== "playing") return;
    this.setState("dying");
    this.dyingT = 0;
    this.shake = 1.7;
    this.power.jet = 0;
    this.runner.jet.visible = false;
    audio.crash();
    audio.stopMusic();
    audio.setWind(0, false);
    navigator.vibrate?.(220);
    const p = this.player;
    for (let i = 0; i < 46; i++) {
      const a = Math.random() * Math.PI * 2;
      this.sparks.spawn(p.x, p.y + 0.9, 0, Math.cos(a) * (2 + Math.random() * 6), 2 + Math.random() * 6, Math.sin(a) * 4, 0.8 + Math.random() * 0.5, 2.2, 1.4, 0.4, 14);
    }
  }

  private updateDying(dt: number) {
    this.dyingT += dt;
    this.speed *= Math.exp(-5 * dt);
    const dz = this.speed * dt;
    this.scroll(dz, dt);
    this.guardZ += (2.2 - this.guardZ) * (1 - Math.exp(-4 * dt));
    this.updateCoins(dt, dz, 0.2, true);
    this.updatePickups(dt, dz);
    const p = this.player;
    // slide / settle
    if (p.y > 0) {
      p.vy -= 36 * dt;
      p.y = Math.max(0, p.y + p.vy * dt);
    }
    if (this.dyingT > 1.15) {
      const score = Math.floor(this.scoreF);
      const newBest = score > this.best;
      if (newBest) this.best = score;
      this.setState("over");
      this.events.onGameOver({ score, coins: this.coinsRun, distance: Math.floor(this.distance), best: this.best, newBest });
    }
  }

  private updateCoins(dt: number, dz: number, ph: number, noCollect = false) {
    const p = this.player;
    const magnet = this.power.magnet > 0 || this.power.jet > 0;
    const dm = this.dummy;
    for (let i = 0; i < MAX_COINS; i++) {
      const c = this.coins[i];
      if (!c.alive) continue;
      c.z += dz;
      if (c.z > 18) {
        c.alive = false;
        this.coinMesh.setMatrixAt(i, this.zeroMatrix);
        continue;
      }
      if (magnet && !noCollect) {
        const dx = p.x - c.x,
          dy = p.y + 0.9 - c.y,
          dzz = -c.z;
        const d2 = dx * dx + dy * dy + dzz * dzz;
        if (d2 < 100) {
          const d = Math.sqrt(d2) + 0.001;
          const sp = Math.min(d, 46 * dt + (10 - d) * 3 * dt);
          c.x += (dx / d) * sp;
          c.y += (dy / d) * sp;
          c.z += (dzz / d) * sp;
        }
      }
      if (!noCollect && Math.abs(c.x - p.x) < 0.85 && Math.abs(c.z) < 1.0 && c.y > p.y - 0.25 && c.y < p.y + ph + 0.45) {
        this.collectCoin(c);
        this.coinMesh.setMatrixAt(i, this.zeroMatrix);
        continue;
      }
      dm.position.set(c.x, c.y + Math.sin(this.time * 4 + c.phase) * 0.04, c.z);
      dm.rotation.set(0, this.time * 3.2 + c.phase, 0);
      dm.scale.setScalar(1);
      dm.updateMatrix();
      this.coinMesh.setMatrixAt(i, dm.matrix);
    }
    this.coinMesh.instanceMatrix.needsUpdate = true;
  }

  private collectCoin(c: Coin) {
    c.alive = false;
    this.coinsRun++;
    this.streak++;
    this.streakT = 0.7;
    const mult = this.power.x2 > 0 ? 2 : 1;
    this.scoreF += 8 * mult;
    audio.coin(this.streak);
    for (let i = 0; i < 5; i++) this.sparks.spawn(c.x, c.y, c.z, (Math.random() - 0.5) * 3, Math.random() * 3, (Math.random() - 0.5) * 3, 0.45, 2.2, 1.7, 0.4, 6);
  }

  private updatePickups(dt: number, dz: number) {
    const p = this.player;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      pk.z += dz;
      pk.mesh.position.set(laneX(pk.lane), pk.y + Math.sin(this.time * 3 + i) * 0.12, pk.z);
      const ring = pk.mesh.getObjectByName("ring");
      const ring2 = pk.mesh.getObjectByName("ring2");
      if (ring) ring.rotation.set(this.time * 1.5, this.time * 2.1, 0);
      if (ring2) ring2.rotation.set(this.time * 1.1, this.time * 1.3 + 1, 0);
      if (pk.z > 18) {
        this.scene.remove(pk.mesh);
        this.pickups.splice(i, 1);
        continue;
      }
      if (this.state === "playing" && Math.abs(pk.z) < 1.3 && Math.abs(laneX(pk.lane) - p.x) < 1.1 && pk.y + 0.6 > p.y && pk.y - 0.6 < p.y + 1.8) {
        this.activate(pk.kind);
        for (let k = 0; k < 24; k++) {
          const a = Math.random() * Math.PI * 2;
          this.sparks.spawn(pk.mesh.position.x, pk.mesh.position.y, pk.z, Math.cos(a) * 3, Math.random() * 3 + 1, Math.sin(a) * 3, 0.7, 1.8, 1.8, 1.8, 2);
        }
        this.scene.remove(pk.mesh);
        this.pickups.splice(i, 1);
      }
    }
    void dt;
  }

  private activate(kind: PowerKind) {
    audio.powerup();
    switch (kind) {
      case "magnet":
        this.power.magnet = POWER_TIME.magnet;
        break;
      case "x2":
        this.power.x2 = POWER_TIME.x2;
        break;
      case "boots":
        this.power.boots = POWER_TIME.boots;
        break;
      case "jetpack":
        this.power.jet = POWER_TIME.jet;
        audio.jetpack();
        this.player.rolling = 0;
        this.spawnAirNow();
        break;
    }
    this.shake = Math.max(this.shake, 0.3);
  }

  private emitHud(force: boolean, dt = 0) {
    this.hudT -= dt;
    if (!force && this.hudT > 0) return;
    this.hudT = 0.09;
    const warn: [boolean, boolean, boolean] = [false, false, false];
    for (const o of this.obstacles) if (o.moving && o.z - o.len / 2 < 6 && o.z + o.len / 2 > -190) warn[o.lane] = true;
    this.events.onHud({
      score: Math.floor(this.scoreF),
      coins: this.coinsRun,
      best: Math.max(this.best, Math.floor(this.scoreF)),
      magnet: this.power.magnet / POWER_TIME.magnet,
      jet: this.power.jet / POWER_TIME.jet,
      x2: this.power.x2 / POWER_TIME.x2,
      boots: this.power.boots / POWER_TIME.boots,
      caught: this.stumbleT > 0,
      warn,
      speedNorm: clamp(this.speed / MAX_SPEED, 0, 1),
    });
  }

  // ===================================================================== visuals
  private updateTOD() {
    const t = this.tod;
    sampleTOD(this.todCycle, t);
    this.applySkyUniforms(this.sky, t);
    this.sky.mat.uniforms.uTime.value = this.time;
    (this.scene.fog as THREE.Fog).color.copy(t.hor);
    this.sun.color.copy(t.sun);
    this.sun.intensity = t.sunInt;
    this.fill.color.copy(t.fill);
    this.fill.intensity = t.fillInt;
    this.hemi.color.copy(t.hemiSky);
    this.hemi.groundColor.copy(t.hemiGround);
    this.hemi.intensity = t.hemiInt;
    this.scene.environmentIntensity = t.env;
    this.renderer.toneMappingExposure = t.exposure;
    this.assets.setEmissive(t.night);
    if (this.bloom) this.bloom.strength = 0.38 + t.night * 0.35;
  }

  private updateCharacters(dt: number) {
    const p = this.player;
    const r = this.runner;
    let mode: PoseMode = "idle";
    let prog = 0;
    const menu = this.state === "menu" || this.state === "over";
    if (this.state === "dying") {
      mode = "fall";
      prog = Math.min(1, this.dyingT / 0.35);
    } else if (this.state === "playing" || this.state === "paused") {
      if (this.stumbleAnim > 0) mode = "stumble";
      else if (this.power.jet > 0) mode = "fly";
      else if (p.rolling > 0) {
        mode = "roll";
        prog = 1 - p.rolling / 0.62;
      } else if (!p.grounded) mode = "jump";
      else mode = "run";
    }
    const pose: Pose = { mode, t: this.time, phase: p.phase, prog, tilt: p.tilt, vy: p.vy };
    poseRunner(r, pose);
    r.jet.visible = this.power.jet > 0 && this.state !== "dying";

    // yaw
    const targetYaw = menu ? -2.2 : -p.tilt * 0.38;
    p.yaw += (targetYaw - p.yaw) * (1 - Math.exp(-(menu ? 6 : 14) * dt));
    r.root.position.set(p.x, p.y, 0);
    r.root.rotation.y = p.yaw;
    if (this.state === "dying") {
      r.root.position.y = p.y + (1 - Math.min(1, this.dyingT / 0.35)) * 0;
      r.pivot.position.y = 0.7 - Math.min(1, this.dyingT / 0.3) * 0.5;
    } else r.pivot.position.y = 0.7;

    // invulnerability blink
    const blink = this.inv > 0 && this.state === "playing" && this.power.jet <= 0 && Math.floor(this.time * 18) % 2 === 0;
    r.root.visible = !blink;

    // guard
    if (this.guard.root.visible) {
      const g = this.guard;
      poseRunner(g, { mode: "run", t: this.time, phase: p.phase * 1.08 + 1, prog: 0, tilt: 0, vy: 0 });
      g.root.position.set(p.x * 0.85, 0, this.guardZ);
      g.root.rotation.y = 0;
    }
  }

  private updateCamera(dt: number) {
    const aspect = this.w / this.h;
    const p = this.player;
    const menu = this.state === "menu" || this.state === "over";
    const portraitK = clamp((1.25 - aspect) / 0.8, 0, 1);
    const vfov = 56 + portraitK * 16;
    const half = 5.7;
    const dist = clamp(half / (Math.tan(THREE.MathUtils.degToRad(vfov) / 2) * aspect), 8.4, 17);
    this.camY += (p.y - this.camY) * (1 - Math.exp(-5 * dt));

    const tp = new THREE.Vector3();
    const tl = new THREE.Vector3();
    let k = 3.2;
    if (menu) {
      const a = Math.sin(this.time * 0.35) * 0.28;
      const L = clamp((aspect - 1.1) / 0.5, 0, 1);
      const rr = 3.6 + portraitK * 1.6 + L * 0.8;
      const off = L * 3.6;
      const rx = Math.cos(0.8 + a);
      const rz = -Math.sin(0.8 + a);
      tp.set(Math.sin(0.8 + a) * rr - rx * off, 1.5 + portraitK * 0.2 - L * 0.3, Math.cos(0.8 + a) * rr - rz * off);
      tl.set(-rx * off, 1.55 + portraitK * 0.15 - L * 0.55, -rz * off);
      if (this.state === "over") k = 2.0;
    } else {
      const speedK = clamp(this.speed / MAX_SPEED, 0, 1);
      tp.set(p.x * 0.55, 3.2 + dist * 0.29 + this.camY * 0.42, dist - speedK * 0.4);
      tl.set(p.x * 0.4, 1.0 + this.camY * 0.75, -11);
      k = 6.5;
    }
    const f = 1 - Math.exp(-k * dt);
    this.camPos.lerp(tp, f);
    this.camLook.lerp(tl, f);

    const sh = this.shake;
    const ox = (Math.random() - 0.5) * sh * 0.22;
    const oy = (Math.random() - 0.5) * sh * 0.18;
    this.shake = Math.max(0, this.shake - dt * 3.2);
    this.camera.position.set(this.camPos.x + ox, this.camPos.y + oy, this.camPos.z);
    this.camera.lookAt(this.camLook);
    const targetFov = menu ? 42 + portraitK * 14 : vfov + clamp(this.speed / MAX_SPEED, 0, 1) * 6 + (this.power.jet > 0 ? 5 : 0);
    this.camFov += (targetFov - this.camFov) * (1 - Math.exp(-4 * dt));
    if (Math.abs(this.camera.fov - this.camFov) > 0.01) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }
    this.sky.mesh.position.copy(this.camera.position);
  }

  private resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.w = w;
    this.h = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.applyPixelRatio();
  }

  // ===================================================================== loop
  private loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const raw = (now - this.lastT) / 1000;
    this.lastT = now;
    const dt = Math.min(raw, 1 / 20);
    if (dt <= 0) return;
    this.time += dt;

    switch (this.state) {
      case "playing":
        this.updatePlaying(dt);
        break;
      case "dying":
        this.updateDying(dt);
        break;
      case "menu":
      case "over":
        this.sparks.update(dt, 0);
        this.dust.update(dt, 0);
        this.todCycle += dt * 0.004;
        break;
      case "paused":
        break;
    }
    this.updateTOD();
    if (this.state !== "paused") {
      this.updateCharacters(dt);
      this.updateCamera(dt);
    }

    const q = QUALITY[this.quality];
    if (q.bloom && this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);

    // adaptive resolution
    this.perfWarm += raw;
    if (this.perfWarm > 2.5 && this.state !== "paused") {
      this.perfAcc += raw;
      this.perfFrames++;
      if (this.perfAcc >= 1.0) {
        const fps = this.perfFrames / this.perfAcc;
        this.perfAcc = 0;
        this.perfFrames = 0;
        if (fps < 42 && this.dprScale > 0.55) {
          this.dprScale = Math.max(0.55, this.dprScale - 0.12);
          this.perfGood = 0;
          this.applyPixelRatio();
        } else if (fps > 57) {
          this.perfGood++;
          if (this.perfGood >= 5 && this.dprScale < 1) {
            this.dprScale = Math.min(1, this.dprScale + 0.08);
            this.perfGood = 0;
            this.applyPixelRatio();
          }
        } else this.perfGood = 0;
      }
    }
  };

  destroy() {
    cancelAnimationFrame(this.raf);
    this.cleanup.forEach((f) => f());
    audio.stopMusic();
    this.composer?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
