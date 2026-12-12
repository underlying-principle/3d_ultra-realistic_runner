import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { makeBarrel, makeGate, makeSweeper } from "./extra";
import { bakeStatic } from "./bake";
import { isTouchDevice } from "./platform";
import { CRUMBLE_LEN, makeBoulder, makeCrumble, makePole } from "./obstacles3";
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
  buildChaser,
  buildRunner,
  poseRunner,
  type Pose,
  type PoseMode,
  type Runner,
} from "./models";
import { Particles, Sky, makeTOD, sampleTOD, type TOD } from "./environment";
import { makeGlow, rng, setMaxAniso } from "./textures";
import { BOX_H, BOX_LEN, BUS_H, BUS_LEN, makeBeam, makeBus, makeContainer, makeCrates, makeHandcar, makeJersey } from "./obstacles2";
import {
  DOZER_H,
  DOZER_LEN,
  GIRDER_H,
  GIRDER_LEN,
  METEOR_H,
  METEOR_LEN,
  OBELISK_H,
  OBELISK_LEN,
  PIPES_H,
  PIPES_LEN,
  POD_H,
  POD_LEN,
  ensureDropMark,
  makeBulletTrain,
  makeDozer,
  makeHydraulicPress,
  makeMaglevTrain,
  makeMeteor,
  makeMineBomb,
  makeNeonArch,
  makePatrolDrone,
  makePipeStack,
  makeRiftObelisk,
  makeSteelGirder,
  makeSupplyPod,
  makeTeslaArc,
  makeTrackSaw,
} from "./obstacles4";
import type { PickupKind } from "./textures2";
import { BLOCK_DEFS, Props, tintBoard } from "./props";
import { BIOMES, RIFT_DIMS, UNDER_DIMS, World, ZONES, type BiomeInfo } from "./biomes";
import { baseMods, type Mods } from "./mods";
import { BOARDS, BOARD_TIME, rollBox, type Reward } from "./meta";

export type GameState = "menu" | "playing" | "paused" | "dying" | "over" | "rewind";
export type Quality = "low" | "medium" | "high";
export type ViewMode = "chase" | "fps" | "action";
export type TodMode = "auto" | "day" | "sunset" | "night";

export interface HudData {
  score: number;
  coins: number;
  best: number;
  magnet: number;
  jet: number;
  x2: number;
  boots: number;
  hover: number;
  dive: number;
  chute: number;
  drill: number;
  rift: number;
  caught: boolean;
  warn: [boolean, boolean, boolean];
  speedNorm: number;
  flow: number;
  flowFill: number;
  shield: number;
  hoverHits: number;
  zone: string;
  zoneId: string;
  todLabel: string;
  todN: number;
  alt: number;
  inTunnel: boolean;
  sky: number;
  edgeFall?: boolean;
}

export interface RunResult {
  score: number;
  coins: number;
  distance: number;
  best: number;
  newBest: boolean;
  stats: Record<string, number>;
  rewards: Reward[];
  zone: string;
  reason?: "caught" | "fall" | "crash";
}

export interface Toast {
  text: string;
  sub?: string;
  color?: string;
  big?: boolean;
}

export type TutKind = "intro" | "lane" | "jump" | "roll" | "hover" | "fly";
export interface TutorialInfo {
  step: number;
  total: number;
  kind: TutKind;
  title: string;
  text: string;
  wait: boolean;
}
const TUT_STEPS = ["lane", "jump", "roll", "hover", "fly"] as const;
// Device-neutral wording: the HUD adds the per-device gesture (swipe anim on
// touch, key chips on desktop) below this text.
const TUT_TEXT: Record<TutKind, { title: string; text: string }> = {
  intro: { title: "WELCOME, RUNNER!", text: "You run forward automatically. Grab coins and dodge everything." },
  lane: { title: "CHANGE LANE", text: "Dodge sideways into another lane" },
  jump: { title: "JUMP!", text: "Leap over the low barriers" },
  roll: { title: "SLIDE UNDER!", text: "Duck under the overhead beams" },
  hover: { title: "RIFTBOARD", text: "Summon your riftboard · absorbs a crash" },
  fly: { title: "SKY FLIGHT", text: "Launch skyward and soar above the city · 3 free flights every run" },
};

export interface GameEvents {
  onHud: (h: HudData) => void;
  onState: (s: GameState) => void;
  onGameOver: (r: RunResult) => void;
  onToast: (t: Toast) => void;
  onFlash: (color: string) => void;
  onReward: (r: Reward) => void;
  onView: (v: ViewMode) => void;
  onHoverRequest: () => boolean;
  onQuit: (r: RunResult) => void;
  onTutorial: (t: TutorialInfo | null) => void;
  onTutorialDone: () => void;
  onContextLost?: (lost: boolean) => void;
}

// Pixel-ratio caps are the single biggest GPU cost on phones (a 3x screen at dpr 1.75 shades ~3x the
// pixels of dpr 1). Medium was the default on most desktops and was fill-rate bound with a 2048 shadow map.
const QUALITY: Record<Quality, { dpr: number; shadow: number; bloom: boolean; decor: number }> = {
  low: { dpr: 1, shadow: 0, bloom: false, decor: 0 },
  medium: { dpr: 1.5, shadow: 1024, bloom: false, decor: 1 },
  high: { dpr: 2, shadow: 2048, bloom: true, decor: 2 },
};
/** touch-first devices get a lower pixel-ratio ceiling on every tier (tiny screens, hot GPUs) */
const TOUCH_DPR_CAP = 1.5;
/** distance (m) over which row difficulty ramps from 0 to 1 (was 5 km: most sessions never got hard) */
const DIFF_DIST = 2800;
/** distance (m) at which the distance-driven speed curve reaches ~63% of the way to MAX_SPEED */
const SPEED_DIST = 3200;

const NUM_CHUNKS = 7;
const SPAWN_Z = -215;
/** how far ahead (negative z) obstacles may live before they return to the pool.
 *  Chained rows (convoys, jump sequences, bombardments) reach ~340 m. */
const CULL_STATIC = SPAWN_Z - 200;
/** moving trains are parked far deeper and only driven in when their slot arrives (see moverZ) */
const CULL_MOVER = SPAWN_Z - 1100;
/** a moving train is not drawn until it is inside this range - it emerges from the fog instead of popping in */
const DRAW_Z = SPAWN_Z - 200;
/** a moving train visibly sweeps its lane up to this far ahead, so nothing may stand in that corridor */
const CORRIDOR = 260;
/**
 * Train cadence (Subway-Surfers density). The runner may never cross more than this many metres of
 * track without a train in the corridor; the cap tightens as the run goes on, so the line gets busier.
 * Rows are spawned ~215 m ahead in ~10-16 m steps, so the cap must stay ABOVE the row pitch - if it
 * drops below it the watchdog fires on every single row and the weight table never gets a turn.
 */
const TRAIN_GAP_MAX = 34;
const TRAIN_GAP_MIN = 16;
const BASE_SPEED = 11;
const MAX_SPEED = 38;
const REWIND_T = 1.5;
const REWIND_V = 100;
const POOL_MIN = 4;
const POOL_MAX = 9;
const TAU = Math.PI * 2;
const MAX_COINS = 900;
const DIVE_SPEED = 30;
const T_UP = 0.8;
/** soaring phase of the sky flight. Rebalanced from 27.2 s (a 45.6 s fully invulnerable
 *  flight x3 per run) to ~15 s: the flight stays a spectacle but ground play remains the core loop. */
const T_DIVE = 14.4;
/** parachute glide that ends the flight: 44 m at 5 m/s ≈ 8.8 s (whole flight ≈ 24 s). */
const CHUTE_ALT = 44;
const CHUTE_FALL = 5;
const DIVE_ALT = 62;
/** seconds of flight path kept stocked ahead of the flyer */
const DIVE_AHEAD = 6;
const PORTAL_EVERY = 340;
/** guaranteed power-up cadence (metres, shortened by luck) */
const PICKUP_EVERY = 230;

type PK = "magnet" | "jet" | "x2" | "boots" | "hover" | "chute" | "dive" | "drill" | "rift";
const POWER_TIME: Record<PK, number> = { magnet: 10, jet: 7, x2: 12, boots: 10, hover: BOARD_TIME, chute: 9, dive: T_UP + T_DIVE, drill: 12, rift: 18 };

/** pickup tokens that make sense to catch while airborne (jetpack / dive / drill would fight the flight) */
const AIR_PICKUPS: PickupKind[] = ["magnet", "x2", "boots", "hover", "shield", "key", "box"];

const laneX = (l: number) => (l - 1) * LANE_W;
/**
 * Which lane stays open for the next row. Mostly sticky: a lane that is already the runner's lane
 * tends to stay open, so the two other lanes can chain trains back-to-back instead of the open lane
 * hopping every row (which spread the traffic thin and left long bare stretches).
 */
const openLaneNext = (safe: number, stick: number) =>
  Math.random() < stick ? safe : clamp(safe + (Math.random() < 0.5 ? -1 : 1), 0, 2);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const rnd = (n: number) => Math.floor(Math.random() * n);
const pick = <T,>(a: T[]): T => a[rnd(a.length)];
const shuffle = <T,>(a: T[]): T[] => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

type ObKind = "train" | "ramp" | "low" | "over" | "block" | "pit" | "laser" | "swing" | "vent" | "portal" | "tunnel" | "gate" | "saw" | "bomb" | "drone" | "press" | "arc";

/** row kinds that put a train on the track (used by the cadence watchdog) */
const TRAIN_ROWS = new Set([
  "train",
  "trainwall",
  "climb",
  "convoy",
  "station",
  "oncoming",
  "express",
  "crawler",
  "traffic",
  "switcher",
  "freightroll",
  "crossfire",
]);

interface Obstacle {
  kind: ObKind;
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
  topH: number;
  data: number;
  phase: number;
  near: boolean;
  label: string;
  drop: { state: number; y: number; vy: number } | null;
  passed: boolean;
  parts: Record<string, THREE.Object3D | null>;
  /** lane-switching train state */
  sw?: { from: number; to: number; t: number };
  /** seconds since a telegraphed hazard was triggered (0 = dormant) */
  st?: number;
  /** player-travel distance at which a moving hazard reaches the runner (drives its position) */
  arrive?: number;
}

interface Coin {
  x: number;
  y: number;
  z: number;
  alive: boolean;
  phase: number;
  sky: boolean;
  ringId: number;
}

interface Pickup {
  kind: PickupKind;
  mesh: THREE.Group;
  lane: number;
  x: number;
  y: number;
  z: number;
}

interface Chunk {
  group: THREE.Group;
  decor: THREE.Group;
  ground: THREE.Mesh;
  bed: THREE.Mesh;
  biome: string;
  variant: THREE.Group | null;
  vkey: string;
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
  private props: Props;
  private world: World;
  private sun: THREE.DirectionalLight;
  private fill: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private tod: TOD = makeTOD();
  private todCycle = Math.random() * 3;
  private todMode: TodMode = "auto";
  private sunDir = new THREE.Vector3();

  private runner!: Runner;
  private guard: Runner;
  private skinIndex = 0;
  private boardSkin = 0;
  private sparks: Particles;
  private dust: Particles;
  private weather: Particles;
  private stage: THREE.Group;
  private shieldMesh: THREE.Mesh;

  private chunks: Chunk[] = [];
  private obstacles: Obstacle[] = [];
  private pools = new Map<string, THREE.Group[]>();
  private coinMesh: THREE.InstancedMesh;
  private coins: Coin[] = [];
  private pickups: Pickup[] = [];
  private dummy = new THREE.Object3D();
  private zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  // state
  state: GameState = "menu";
  private quality: Quality = "medium";
  private dprScale = 1;
  /** runtime auto-degrade steps taken by the frame-rate governor: 1 = bloom off, 2 = shadows off */
  private perfTier = 0;
  private perfLow = 0;
  private touchFirst = typeof window !== "undefined" && isTouchDevice();
  /** near-miss chain (combo) state */
  private nearChain = 0;
  private nearT = 0;
  private slowmoT = 0;
  private fovKick = 0;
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
  private coinsF = 0;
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
  private fallDeath = false;
  private caughtDeath = false;
  private edgeFallDir = 0;
  private edgeFallVx = 0;
  private edgeBump = 0;
  private edgeBumpV = 0;
  private edgeCooldown = 0;
  private chaserIntroT = 0;
  private deathReason: "caught" | "fall" | "crash" = "crash";
  private shake = 0;
  private hudT = 0;
  private dustT = 0;
  private reviveRamp = 1;
  private power: Record<PK, number> = { magnet: 0, jet: 0, x2: 0, boots: 0, hover: 0, chute: 0, dive: 0, drill: 0, rift: 0 };
  private powerMax: Record<PK, number> = { ...POWER_TIME };
  private hoverHits = 0;
  private hoverDef = BOARDS[0];
  private shield = 0;
  private reviveLeft = 0;
  private headT = 0;
  private skyMode = 0; // 0 none, 1 dive, 2 glide
  private skyT = 0;
  private flowLvl = 1;
  private flowFill = 0;
  private flowT = 0;
  private forced: string | null = null;
  private lastZone = "city";
  private zoneId = "city";
  private menuZone = "city";
  private lastPortalDist = 0;
  private lastPickupDist = 0;
  /** player-travel distance up to which each lane is a moving-train corridor (nothing may stand there) */
  private laneHold = [0, 0, 0];
  /**
   * Per-lane [from, to] player-travel windows in which a moving train sweeps the lane. A parked hazard
   * placed well BEFORE a train's arrival slot is passed by the runner before the train gets there and the
   * train only crosses that spot behind the camera, so it never clips through it. The old single
   * `laneHold` end-mark blocked the whole lane from now until the train had gone, which is why most rows
   * near moving trains fell back to empty coin strips.
   */
  private laneHolds: Array<Array<[number, number]>> = [[], [], []];
  /** lanes reserved at the row currently being spawned */
  private heldLane = [false, false, false];
  /**
   * Absolute player-travel distance up to which a train already fills the corridor ahead
   * (near edge of the last train we parked + its length). Drives the train-cadence watchdog in
   * spawnRow(): a row is forced to be a train row whenever the track ahead has gone empty.
   */
  private trainReach = 0;
  /** bumped by addTrain(): lets a forced row tell whether the pattern it ran actually placed a train */
  private trainSeq = 0;
  private riftCoins = 0;
  private diveLaid = 0;
  private diveIdx = 0;
  private nextRingId = 1;
  private ringCounts = new Map<number, number>();
  private ringScored = new Set<number>();
  private coinCursor = 0;
  private coinsDirty = false;
  private runStartBest = 0;
  private reducedMotion = false;
  private pickupPool = new Map<PickupKind, THREE.Group[]>();
  private trainAudioList: Array<{ x: number; z: number; v: number; len: number }> = [];
  private tunnelEnd = 0;
  private tunnelK = 0;
  private inTunnel = false;
  private onRoof = false;
  private toastT = 0;
  private stats: Record<string, number> = {};
  private rewards: Reward[] = [];
  private mods: Mods = baseMods();
  private view: ViewMode = "chase";
  private eyeH = 1.6;
  private bio = { top: new THREE.Color(), mid: new THREE.Color(), hor: new THREE.Color(), fog: new THREE.Color(), k: 0, fogK: 0, dark: 0, keep: 0 };
  private god = false;
  private bioInit = false;
  private weatherKind = "none";
  private weatherAcc = 0;
  private showcase = { x: 0.5, y: 0.5 };
  private showcaseNow = { x: 0.5, y: 0.5 };
  private menuDrag = 0;
  private cloudSprites: THREE.Sprite[] = [];
  private decorPool = new Map<string, THREE.Group[]>();
  private ctxLost = false;
  private dtSm = 1 / 60;
  private errored = false;
  private timeScale = 1;
  private passedCount = 0;
  /** row-type histogram of the current run (debug / balancing probe) */
  private rowTypes: Record<string, number> = {};
  private rowMeters: Record<string, number> = {};
  private lastRowType = "";
  private baseSp = BASE_SPEED;
  private skyCharges = 3;
  private tut: { step: number; phase: "intro" | "approach" | "gap" | "wait" | "flying"; wait: boolean; need: string; t: number; obs: Record<string, Obstacle | undefined> } | null = null;
  private tutRows = 0;
  private rewindT = 0;
  private rewindNext: { kind: "menu" } | { kind: "play"; opts: { head?: boolean; tutorial?: boolean } } | null = null;
  private menuT = 0;
  private stageK = 1;
  private airT = 0;
  private flipT = 0;
  private flipKind = 0;
  private trail: [number, number, number] = [0.35, 1.5, 2.0];
  private _tc = new THREE.Color();
  private _tp = new THREE.Vector3();
  private _tl = new THREE.Vector3();
  private _fpsPos = new THREE.Vector3();
  private _fpsLook = new THREE.Vector3();
  private _sunOff = new THREE.Vector3(0, 0, -20);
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
    yaw: Math.PI,
  };
  private guardZ = 14;
  private camPos = new THREE.Vector3(3, 1.4, 3.4);
  private camLook = new THREE.Vector3(0, 1, 0);
  private camY = 0;
  private camFov = 58;

  // input
  private touches = new Map<number, { x: number; y: number; t: number; moved: boolean; sx: number; sy: number; dir: number }>();
  private lastTap = 0;
  private cleanup: Array<() => void> = [];

  constructor(
    container: HTMLElement,
    events: GameEvents,
    opts: { quality: Quality; skin: number; best: number; muted: boolean; view: ViewMode; tod: TodMode; boardSkin: number; mods: Mods }
  ) {
    this.container = container;
    this.events = events;
    this.quality = opts.quality;
    this.skinIndex = opts.skin;
    this.best = opts.best;
    this.view = opts.view;
    this.todMode = opts.tod;
    this.boardSkin = opts.boardSkin;
    this.mods = opts.mods;
    audio.muted = opts.muted;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setClearColor(0x0b1020, 1);
    setMaxAniso(this.renderer.capabilities.getMaxAnisotropy());
    {
      const cv = this.renderer.domElement;
      const lost = (e: Event) => {
        e.preventDefault();
        this.ctxLost = true;
        this.events.onContextLost?.(true);
      };
      const back = () => {
        this.ctxLost = false;
        this.lastT = performance.now();
        this.applyPixelRatio();
        this.events.onContextLost?.(false);
      };
      const rmMq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
      this.reducedMotion = rmMq?.matches === true;
      const onRm = () => {
        this.reducedMotion = rmMq?.matches === true;
      };
      rmMq?.addEventListener?.("change", onRm);
      cv.addEventListener("webglcontextlost", lost);
      cv.addEventListener("webglcontextrestored", back);
      this.cleanup.push(
        () => rmMq?.removeEventListener?.("change", onRm),
        () => cv.removeEventListener("webglcontextlost", lost),
        () => cv.removeEventListener("webglcontextrestored", back)
      );
    }
    this.renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;outline:none;";
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(58, 1, 0.1, 1200);
    this.assets = new Assets();
    this.props = new Props(this.assets);
    this.world = new World(this.assets, this.props);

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
      const track = this.assets.getTrackChunk();
      group.add(track);
      const decor = new THREE.Group();
      group.add(decor);
      group.position.z = CHUNK_LEN / 2 - i * CHUNK_LEN;
      this.scene.add(group);
      this.chunks.push({ group, decor, ground: track.children[0] as THREE.Mesh, bed: track.children[1] as THREE.Mesh, biome: "city", variant: null, vkey: "" });
    }

    // coins
    this.coinMesh = new THREE.InstancedMesh(this.assets.coinGeo, this.assets.coinMat, MAX_COINS);
    this.coinMesh.frustumCulled = false;
    this.coinMesh.castShadow = false;
    for (let i = 0; i < MAX_COINS; i++) {
      this.coins.push({ x: 0, y: 0, z: 0, alive: false, phase: Math.random() * 6, sky: false, ringId: 0 });
      this.coinMesh.setMatrixAt(i, this.zeroMatrix);
    }
    this.scene.add(this.coinMesh);

    // particles
    const glow = makeGlow();
    this.sparks = new Particles(300, 0.34, glow);
    this.dust = new Particles(200, 0.9, glow);
    this.weather = new Particles(520, 0.16, glow);
    this.scene.add(this.sparks.points, this.dust.points, this.weather.points);

    // clouds used while sky-diving
    const cm = new THREE.SpriteMaterial({ map: glow, color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false });
    for (let i = 0; i < 26; i++) {
      const s = new THREE.Sprite(cm);
      s.scale.set(22 + Math.random() * 20, 12 + Math.random() * 8, 1);
      s.visible = false;
      this.scene.add(s);
      this.cloudSprites.push(s);
    }

    // menu stage
    this.stage = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.14, 48), new THREE.MeshStandardMaterial({ color: 0x1a1d2b, metalness: 0.8, roughness: 0.3 }));
    disc.position.y = 0.07;
    disc.receiveShadow = true;
    disc.castShadow = true;
    this.stage.add(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.97, 0.03, 10, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 2.4, 3.2), toneMapped: false }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.15;
    this.stage.add(ring);
    const sg = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0x35e0ff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    sg.scale.set(3.8, 3.8, 1);
    sg.position.y = 0.2;
    this.stage.add(sg);
    this.stage.position.y = 0.26;
    this.stage.visible = false;
    this.scene.add(this.stage);

    // shield bubble
    this.shieldMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 24, 16),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.6, 2.4), transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
    );
    this.shieldMesh.visible = false;
    this.scene.add(this.shieldMesh);

    // characters
    this.setSkin(this.skinIndex);
    this.guard = buildChaser(GUARD_SKIN);
    this.guard.root.visible = false;
    this.scene.add(this.guard.root);

    this.applyQuality(this.quality);
    this.resize();
    this.bind();
    this.enterMenu();
    this.lastT = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  // ===================================================================== setup
  private pmremGen: THREE.PMREMGenerator | null = null;
  private envCache = new Map<number, THREE.WebGLRenderTarget>();
  private envPhase = -1;

  /** reflections follow the time of day: cached once per sunset / night / day phase */
  private buildEnvironmentMap(phase = 0) {
    const key = ((phase % 3) + 3) % 3;
    let rt = this.envCache.get(key);
    if (!rt) {
      if (!this.pmremGen) this.pmremGen = new THREE.PMREMGenerator(this.renderer);
      const envScene = new THREE.Scene();
      const s = new Sky();
      const tod = makeTOD();
      sampleTOD(key, tod);
      this.applySkyUniforms(s, tod);
      envScene.add(s.mesh);
      rt = this.pmremGen.fromScene(envScene, 0.02, 0.1, 1000);
      this.envCache.set(key, rt);
      s.mesh.geometry.dispose();
      s.mat.dispose();
    }
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.9;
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

  /** toggles the sun's shadow pass; materials must recompile when shadow receiving changes */
  private setShadows(on: boolean) {
    if (this.renderer.shadowMap.enabled === on && this.sun.castShadow === on) return;
    this.sun.castShadow = on;
    this.renderer.shadowMap.enabled = on;
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (m) (Array.isArray(m) ? m : [m]).forEach((mm) => (mm.needsUpdate = true));
    });
  }

  applyQuality(q: Quality) {
    this.quality = q;
    this.perfTier = 0;
    this.perfLow = 0;
    const cfg = QUALITY[q];
    const prevShadow = this.renderer.shadowMap.enabled;
    this.sun.castShadow = cfg.shadow > 0;
    this.renderer.shadowMap.enabled = cfg.shadow > 0;
    const shadowChanged = prevShadow !== this.renderer.shadowMap.enabled;
    if (cfg.shadow > 0 && this.sun.shadow.mapSize.x !== cfg.shadow) {
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      this.sun.shadow.mapSize.set(cfg.shadow, cfg.shadow);
    }
    this.coinMesh.castShadow = false; // coin shadows read as ghost coins sliding ahead of the real ones
    if (cfg.bloom) this.ensureComposer();
    this.dprScale = 1;
    this.perfWarm = 0;
    this.applyPixelRatio();
    this.clearDecorPool();
    if (this.chunks.length) this.populateAllChunks();
    if (shadowChanged) {
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (m) (Array.isArray(m) ? m : [m]).forEach((mm) => (mm.needsUpdate = true));
      });
    }
  }

  private ensureComposer() {
    if (this.composer) return;
    const rt = new THREE.WebGLRenderTarget(this.w, this.h, { type: THREE.HalfFloatType });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(this.w, this.h), 0.16, 0.4, 1.4);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(this.w, this.h);
  }

  private applyPixelRatio() {
    const cfg = QUALITY[this.quality];
    const cap = this.touchFirst ? Math.min(cfg.dpr, TOUCH_DPR_CAP) : cfg.dpr;
    const full = Math.max(1, Math.min(window.devicePixelRatio || 1, cap));
    // allow scaling down to 0.75 even on 1x DPR displays when FPS drops
    const pr = Math.round(Math.max(0.75, full * this.dprScale) * 4) / 4;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(this.w, this.h, false);
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(this.w, this.h);
    }
  }

  // ---------------------------------------------------------------- zones
  private zoneAt(distAhead: number): string {
    if (distAhead < 500) return "city";
    return ZONES[(1 + Math.floor((distAhead - 500) / 550)) % ZONES.length];
  }

  private biomeFor(c: Chunk): string {
    if (this.state === "menu" || this.state === "over") return this.menuZone;
    if (this.forced) return this.forced;
    return this.zoneAt(this.distance - c.group.position.z);
  }

  private populateChunk(c: Chunk) {
    const id = this.biomeFor(c);
    const cfg = QUALITY[this.quality];
    const key = `${id}|${this.quality}`;
    let pool = this.decorPool.get(key);
    if (!pool) this.decorPool.set(key, (pool = []));
    let v: THREE.Group;
    if (pool.length >= POOL_MIN) {
      v = pool.splice(rnd(pool.length), 1)[0];
    } else {
      v = this.buildVariant(id, cfg.decor);
    }
    if (c.variant) {
      c.decor.remove(c.variant);
      const old = this.decorPool.get(c.vkey);
      if (old && old.length < POOL_MAX) old.push(c.variant);
      else this.disposeVariant(c.variant);
    }
    c.decor.add(v);
    c.variant = v;
    c.vkey = key;
    c.biome = id;
    const bInfo = BIOMES[id];
    c.bed.visible = !bInfo?.edgeFall;
    if (id === "city") {
      c.ground.visible = true;
      c.ground.material = this.assets.matGround;
    } else {
      c.ground.visible = !bInfo?.hideGround;
      c.ground.material = this.world.groundFor(id) ?? this.assets.matGround;
    }
  }

  /** builds one scenery variant for a chunk and static-batches it (see bake.ts) */
  private buildVariant(id: string, decor: number): THREE.Group {
    const v = new THREE.Group();
    const seed = rng((Math.random() * 1e9) | 0);
    if (id === "city") this.assets.populate(v, seed, decor);
    else this.world.populate(v, id, seed, decor, null);
    bakeStatic(v);
    return v;
  }

  /**
   * Builds scenery for the zone the runner is about to enter a little at a time (one variant per frame,
   * only while the frame budget allows), and pre-compiles its shaders. Previously a whole zone's worth of
   * variants was generated - and its shaders compiled - on the frame the first chunk crossed into it,
   * which was the hitch players saw as "buffering" at every zone gate.
   */
  private warmT = 0;
  private warmDecor(dt: number) {
    if (this.state !== "playing" && this.state !== "menu") return;
    this.warmT -= dt;
    if (this.warmT > 0 || this.dtSm > 1 / 40) return;
    const want: string[] = [];
    if (this.state === "playing") {
      want.push(this.forced ?? this.zoneAt(this.distance + 120));
      if (!this.forced) want.push(this.zoneAt(this.distance + 650));
      if (this.obstacles.some((o) => o.kind === "portal")) want.push(RIFT_DIMS[(this.stats.rift ?? 0) % RIFT_DIMS.length]);
      if (this.pickups.some((pk) => pk.kind === "drill")) want.push(UNDER_DIMS[(this.stats.drill ?? 0) % UNDER_DIMS.length]);
    } else want.push(this.menuZone);
    const cfg = QUALITY[this.quality];
    for (const id of want) {
      if (!BIOMES[id] && id !== "city") continue;
      const key = `${id}|${this.quality}`;
      let pool = this.decorPool.get(key);
      if (!pool) this.decorPool.set(key, (pool = []));
      if (pool.length >= POOL_MIN) continue;
      const v = this.buildVariant(id, cfg.decor);
      pool.push(v);
      try {
        void this.renderer.compileAsync(v, this.camera, this.scene).catch(() => undefined);
      } catch {
        /* compileAsync unsupported: shaders compile on first draw as before */
      }
      this.warmT = 0.05;
      return;
    }
    this.warmT = 0.5;
  }

  private disposeVariant(v: THREE.Group) {
    v.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry?.userData?.own) m.geometry.dispose();
    });
  }

  private clearDecorPool() {
    for (const c of this.chunks) {
      if (c.variant) {
        c.decor.remove(c.variant);
        this.disposeVariant(c.variant);
        c.variant = null;
      }
    }
    for (const arr of this.decorPool.values()) for (const v of arr) this.disposeVariant(v);
    this.decorPool.clear();
  }

  private populateAllChunks() {
    for (const c of this.chunks) this.populateChunk(c);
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
  setView(v: ViewMode) {
    this.view = v;
  }
  setTod(m: TodMode) {
    this.todMode = m;
  }
  setMods(m: Mods) {
    this.mods = m;
  }
  setShowcase(x: number, y: number) {
    this.showcase.x = x;
    this.showcase.y = y;
  }
  dragMenu(dx: number) {
    this.menuDrag += dx * 0.012;
  }
  setBoardSkin(i: number) {
    this.boardSkin = i;
    const b = BOARDS[i] ?? BOARDS[0];
    tintBoard(this.runner.board, b.edge, b.glow);
  }

  setSkin(i: number) {
    this.skinIndex = i;
    if (this.runner) {
      this.scene.remove(this.runner.root);
      this.disposeRunner(this.runner);
    }
    this.runner = buildRunner(SKINS[i] ?? SKINS[0]);
    this.runner.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true;
    });
    this.scene.add(this.runner.root);
    const b = BOARDS[this.boardSkin] ?? BOARDS[0];
    tintBoard(this.runner.board, b.edge, b.glow);
    if (this.state === "menu") {
      for (let k = 0; k < 26; k++) {
        const a = Math.random() * Math.PI * 2;
        this.sparks.spawn(Math.cos(a) * 0.9, 0.2, Math.sin(a) * 0.9, 0, 1.5 + Math.random() * 2, 0, 0.9, 0.5, 1.8, 2.4, -0.5);
      }
      this.menuDrag = 0;
    }
  }

  // ===================================================================== input
  private bind() {
    const el = this.renderer.domElement;
    const onKey = (e: KeyboardEvent) => {
      if (this.state !== "playing") return;
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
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
        case "KeyH":
        case "KeyB":
          this.tryHover();
          break;
        case "KeyF":
        case "KeyQ":
          this.tryFly();
          break;
        case "KeyV":
        case "KeyC": {
          const order: ViewMode[] = ["chase", "fps", "action"];
          this.view = order[(order.indexOf(this.view) + 1) % order.length];
          this.events.onView(this.view);
          break;
        }
        default:
          return;
      }
      e.preventDefault();
    };
    let menuDown: { id: number; x: number } | null = null;
    const onDown = (e: PointerEvent) => {
      if (this.state === "menu") {
        menuDown = { id: e.pointerId, x: e.clientX };
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        return;
      }
      if (this.state !== "playing") return;
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), moved: false, sx: e.clientX, sy: e.clientY, dir: -1 });
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    };
    const onMove = (e: PointerEvent) => {
      if (menuDown && menuDown.id === e.pointerId) {
        this.dragMenu(e.clientX - menuDown.x);
        menuDown.x = e.clientX;
        return;
      }
      const t = this.touches.get(e.pointerId);
      if (!t || this.state !== "playing") return;
      const dx = e.clientX - t.x;
      const dy = e.clientY - t.y;
      const th = Math.max(22, Math.min(this.w, this.h) * 0.045);
      if (Math.abs(dx) < th && Math.abs(dy) < th) return;
      // 0 left, 1 right, 2 up, 3 down. One long swipe used to fire a lane change every `th` pixels and
      // throw the runner two lanes; repeating the same direction inside one touch now needs a much longer drag.
      const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 0) : dy < 0 ? 2 : 3;
      if (dir === t.dir && Math.abs(dx) < th * 2.6 && Math.abs(dy) < th * 2.6) return;
      t.moved = true;
      t.dir = dir;
      if (dir === 0 || dir === 1) this.moveLane(dir === 1 ? 1 : -1);
      else if (dir === 2) this.jump();
      else this.roll();
      t.x = e.clientX;
      t.y = e.clientY;
    };
    const onUp = (e: PointerEvent) => {
      if (menuDown && menuDown.id === e.pointerId) menuDown = null;
      const t = this.touches.get(e.pointerId);
      if (t) {
        const now = performance.now();
        // a very fast flick can lift before any pointermove crossed the threshold: still honour it
        if (!t.moved && this.state === "playing" && e.type === "pointerup" && now - t.t < 260) {
          const fx = e.clientX - t.sx;
          const fy = e.clientY - t.sy;
          const fth = Math.max(14, Math.min(this.w, this.h) * 0.028);
          if (Math.abs(fx) >= fth || Math.abs(fy) >= fth) {
            t.moved = true;
            if (Math.abs(fx) > Math.abs(fy)) this.moveLane(fx > 0 ? 1 : -1);
            else if (fy < 0) this.jump();
            else this.roll();
          }
        }
        if (!t.moved && now - t.t < 220) {
          if (now - this.lastTap < 320) {
            this.tryHover();
            this.lastTap = 0;
          } else this.lastTap = now;
        }
        this.touches.delete(e.pointerId);
      }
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
      this.handleEdgeAttempt(d);
      return;
    }
    p.prevLane = p.lane;
    p.lane = nl;
    audio.swipe();
    this.tutAct("lane");
  }

  private handleEdgeAttempt(d: number) {
    if (this.state !== "playing" || this.tut || this.skyMode > 0 || this.power.jet > 0) return;
    const p = this.player;
    const b = BIOMES[this.forced ?? this.zoneId];

    // Rift dimensions have exposed void edges: swiping past lane 0 or lane 2 drops you into the abyss!
    if (b?.edgeFall) {
      if (this.god || this.reviveRamp < 0.75 || this.edgeCooldown > 0) {
        this.addShake(0.2);
        return;
      }
      if (this.hoverHits > 0 || this.shield > 0) {
        this.absorb();
        this.edgeBump = d * 1.1;
        this.edgeBumpV = -d * 5.2;
        this.edgeCooldown = 0.3;
        p.vy = Math.max(p.vy, 11.5);
        p.grounded = false;
        this.toast({ text: "VOID EDGE RESCUE!", sub: "Board / shield saved your fall!", color: "#35e0ff" });
        return;
      }
      this.triggerEdgeFall(d);
      return;
    }

    // Grounded / walled places: NO fall option — Subway Surfers style edge bump + 2nd-hit chaser catch!
    if (this.edgeCooldown > 0) return;
    this.edgeCooldown = 0.18;
    if (this.god) {
      this.edgeBump = d * 0.7;
      this.edgeBumpV = -d * 5;
      this.addShake(0.25);
      return;
    }
    this.edgeBump = d * 0.85;
    this.edgeBumpV = -d * 6.5;
    const wx = laneX(p.lane) + d * 1.1;
    for (let i = 0; i < 14; i++) {
      this.sparks.spawn(wx, p.y + 0.5 + Math.random() * 0.9, (Math.random() - 0.5) * 0.6, -d * (1.5 + Math.random() * 3), 1 + Math.random() * 3, (Math.random() - 0.5) * 2, 0.45, 2.2, 1.4, 0.4, 8);
    }
    if (this.stumbleT > 0) {
      if (this.hoverHits > 0 || this.shield > 0) {
        this.absorb();
        this.stumbleT = 0;
        this.edgeCooldown = 0.25;
        this.toast({ text: "WARDEN REPELLED!", sub: "Safe for now", color: "#35e0ff" });
        return;
      }
      this.catchRunner();
      return;
    }
    this.flowBreak();
    this.stumbleT = 4.6;
    this.stumbleAnim = 0.58;
    this.slowT = 0.45;
    this.chaserIntroT = 0;
    this.addShake(0.95);
    audio.stumble();
    this.guardZ = Math.min(this.guardZ, 9.5);
    this.guard.root.visible = true;
    this.vibrate(65);
    this.toast({ text: "WATCH THE EDGE!", sub: "The Warden is right behind you — hit again & you're caught!", color: "#ff7a7a" });
  }

  private vibrate(ms: number) {
    const nav = navigator as Navigator & { userActivation?: { hasBeenActive: boolean } };
    if (nav.userActivation && !nav.userActivation.hasBeenActive) return;
    navigator.vibrate?.(ms);
  }

  private triggerEdgeFall(d: number) {
    if (this.reviveLeft > 0) {
      this.reviveLeft--;
      this.doRevive(2.6);
      this.flowBreak();
      this.toast({ text: "SECOND WIND!", sub: this.reviveLeft > 0 ? `${this.reviveLeft} more` : "Revive used", color: "#b06aff", big: true });
      this.flashScreen("#b06aff");
      audio.powerup();
      return;
    }
    this.setState("dying");
    this.dyingT = 0;
    this.fallDeath = true;
    this.caughtDeath = false;
    this.deathReason = "fall";
    this.edgeFallDir = d;
    this.edgeFallVx = d * 5.8;
    const p = this.player;
    p.vy = Math.max(p.vy, 3.8);
    p.grounded = false;
    this.addShake(1.2);
    this.power.jet = 0;
    this.power.hover = 0;
    this.power.chute = 0;
    this.skyMode = 0;
    this.runner.jet.visible = false;
    this.runner.board.visible = false;
    this.runner.chute.visible = false;
    audio.edgeFall();
    audio.stopMusic();
    audio.muffle(true);
    audio.setWind(0, false);
    this.vibrate(200);
    this.toast({ text: "LOST IN THE VOID!", color: "#b06aff", big: true });
    for (let i = 0; i < 36; i++) {
      this.sparks.spawn(p.x + d * 1.1, p.y + 0.5 + Math.random(), (Math.random() - 0.5) * 1.2, d * (1 + Math.random() * 4), 1 + Math.random() * 5, (Math.random() - 0.5) * 3, 0.85, 1.4, 0.5, 2.5, 6);
    }
  }

  private catchRunner() {
    if (this.reviveLeft > 0) {
      this.reviveLeft--;
      this.doRevive(2.6);
      this.flowBreak();
      this.toast({ text: "SECOND WIND!", sub: this.reviveLeft > 0 ? `${this.reviveLeft} more` : "Revive used", color: "#b06aff", big: true });
      this.flashScreen("#b06aff");
      audio.powerup();
      return;
    }
    this.setState("dying");
    this.dyingT = 0;
    this.fallDeath = false;
    this.caughtDeath = true;
    this.deathReason = "caught";
    this.edgeFallDir = 0;
    this.edgeFallVx = 0;
    this.guard.root.visible = true;
    this.guardZ = Math.min(this.guardZ, 3.3);
    this.addShake(1.3);
    this.power.jet = 0;
    this.power.hover = 0;
    this.power.chute = 0;
    this.skyMode = 0;
    this.runner.jet.visible = false;
    this.runner.board.visible = false;
    this.runner.chute.visible = false;
    audio.caught();
    audio.stopMusic();
    audio.muffle(true);
    audio.setWind(0, false);
    this.vibrate(220);
    this.toast({ text: "CAUGHT BY THE WARDEN!", color: "#ff3b7a", big: true });
    const p = this.player;
    for (let i = 0; i < 38; i++) {
      const a = Math.random() * Math.PI * 2;
      this.sparks.spawn(p.x, p.y + 1.0, 0.3, Math.cos(a) * (2 + Math.random() * 4), 1 + Math.random() * 4, Math.sin(a) * 3, 0.7, 2.5, 0.4, 1.4, 8);
    }
  }

  private jump() {
    const p = this.player;
    if (this.power.jet > 0 || this.skyMode === 1) return;
    if (p.grounded) {
      const boots = this.power.boots > 0;
      const rift = this.power.rift > 0;
      p.vy = (rift ? 14.2 : boots ? 15.2 : 12.4) * this.mods.jump;
      p.grounded = false;
      p.rolling = 0;
      this.stats.jumps++;
      this.tutAct("jump");
      if (this.power.hover > 0) this.flipKind = (this.flipKind + 1) % 2;
      audio.jump(boots);
      for (let i = 0; i < 6; i++)
        this.dust.spawn(p.x + (Math.random() - 0.5) * 0.5, p.y + 0.05, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 2, 0.8 + Math.random(), 1 + Math.random() * 2, 0.5, 0.35, 0.33, 0.3);
    } else {
      p.jumpBuf = 0.14;
    }
  }

  private roll() {
    const p = this.player;
    if (this.power.jet > 0 || this.skyMode === 1) return;
    if (p.grounded) {
      if (p.rolling <= 0) {
        this.tutAct("roll");
        p.rolling = 0.62;
        this.stats.rolls++;
        audio.roll();
      }
    } else {
      p.vy = Math.min(p.vy, -26);
      p.rollQueued = true;
    }
  }

  tryHover() {
    // allowed even while sky-flying: grab a board mid-air and ride it after landing
    if (this.state !== "playing" || this.power.hover > 0 || this.power.jet > 0) return;
    if (!this.tut && !this.events.onHoverRequest()) {
      this.toast({ text: "NO RIFTBOARDS", sub: "Grab one in the shop or find a token!", color: "#ff7a7a" });
      return;
    }
    this.startHover();
  }

  private flashScreen(color: string) {
    if (!this.reducedMotion) this.events.onFlash(color);
  }

  private addShake(v: number) {
    if (!this.reducedMotion) this.shake = Math.max(this.shake, v);
  }

  private startHover(recharge = false) {
    const b = BOARDS[this.boardSkin] ?? BOARDS[0];
    this.hoverDef = b;
    const t = BOARD_TIME * this.mods.hover * b.dur;
    this.power.hover = t;
    this.powerMax.hover = t;
    this.hoverHits = b.hits;
    if (!recharge) this.stats.hover++;
    {
      const gc = new THREE.Color(b.glow);
      this.trail = [gc.r * 2.4, gc.g * 2.4, gc.b * 2.4];
    }
    this.tutAct("hover");
    audio.hover();
    this.addShake(0.3);
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * Math.PI * 2;
      this.sparks.spawn(this.player.x + Math.cos(a) * 0.6, this.player.y + 0.2, Math.sin(a) * 0.6, Math.cos(a) * 2, 1 + Math.random() * 2, Math.sin(a) * 2, 0.6, 0.5, 2.0, 2.6, 0);
    }
    this.toast({
      text: recharge ? "RIFTBOARD RECHARGED!" : "RIFTBOARD!",
      sub: `${b.name} · absorbs ${b.hits} crash${b.hits > 1 ? "es" : ""}`,
      color: "#35e0ff",
    });
  }

  private toast(t: Toast) {
    this.events.onToast(t);
  }

  // ===================================================================== state API
  private setState(s: GameState) {
    if (s !== "playing") audio.silenceTrains();
    this.state = s;
    this.events.onState(s);
  }

  goMenu() {
    if (this.state === "over") this.beginRewind({ kind: "menu" });
    else this.enterMenu();
  }

  enterMenu(keepWorld = false) {
    // leftovers from the run (barriers, pits, portals) clutter the menu backdrop;
    // keep only the terrain when keepWorld, drop all gameplay obstacles either way
    if (!keepWorld) this.clearWorld();
    else {
      for (let i = this.obstacles.length - 1; i >= 0; i--) this.releaseObstacle(i);
      for (let i = 0; i < MAX_COINS; i++) {
        if (this.coins[i].alive) {
          this.coins[i].alive = false;
          this.coinMesh.setMatrixAt(i, this.zeroMatrix);
          this.coinsDirty = true;
        }
      }
      for (const pk of this.pickups) this.releasePickup(pk);
      this.pickups.length = 0;
    }
    this.speed = 0;
    this.inTunnel = false;
    this.menuT = 0;
    this.resetPowers();
    this.player.lane = 1;
    this.player.prevLane = 1;
    this.player.x = 0;
    this.player.y = 0;
    this.player.vy = 0;
    this.player.rolling = 0;
    this.player.grounded = true;
    this.guard.root.visible = false;
    this.stumbleT = 0;
    this.caughtDeath = false;
    this.fallDeath = false;
    this.edgeFallDir = 0;
    this.edgeFallVx = 0;
    this.edgeBump = 0;
    this.edgeBumpV = 0;
    this.edgeCooldown = 0;
    this.chaserIntroT = 0;
    this.skyMode = 0;
    this.forced = null;
    this.errored = false;
    this.touches.clear();
    this.runner.jet.visible = false;
    this.runner.board.visible = false;
    this.runner.chute.visible = false;
    this.cloudSprites.forEach((c) => (c.visible = false));
    this.setState("menu");
    audio.setWind(0, false);
    // random showcase backdrop
    if (keepWorld) {
      this.menuZone = this.zoneId;
      this.setWeather(BIOMES[this.zoneId]?.weather ?? "none");
    } else {
      const nz = ZONES[rnd(ZONES.length)];
      this.menuZone = nz;
      this.populateAllChunks();
      this.setWeather(BIOMES[nz].weather);
    }
  }

  private resetPowers() {
    this.power = { magnet: 0, jet: 0, x2: 0, boots: 0, hover: 0, chute: 0, dive: 0, drill: 0, rift: 0 };
    this.hoverHits = 0;
  }

  start(opts: { head?: boolean; tutorial?: boolean } = {}) {
    if (this.state === "over") {
      this.beginRewind({ kind: "play", opts });
      return;
    }
    this.startNow(opts);
  }

  private startNow(opts: { head?: boolean; tutorial?: boolean }) {
    audio.init();
    audio.resume();
    this.clearWorld();
    this.runTime = 0;
    this.errored = false;
    this.touches.clear();
    this.runStartBest = this.best;
    this.nextRingId = 1;
    this.ringCounts.clear();
    this.ringScored.clear();
    this.distance = 0;
    this.scoreF = 0;
    this.coinsF = 0;
    this.cursor = opts.tutorial ? -30 : -70;
    this.rows = 0;
    this.rowTypes = {};
    this.rowMeters = {};
    this.passedCount = 0;
    this.baseSp = opts.tutorial ? 9 : BASE_SPEED;
    this.skyCharges = 3;
    this.timeScale = 1;
    this.inTunnel = false;
    this.tut = null;
    this.safe = 1;
    this.streak = 0;
    this.slowT = 0;
    this.stumbleT = 0;
    this.stumbleAnim = 0;
    this.inv = 0;
    this.dyingT = 0;
    this.fallDeath = false;
    this.caughtDeath = false;
    this.edgeFallDir = 0;
    this.edgeFallVx = 0;
    this.edgeBump = 0;
    this.edgeBumpV = 0;
    this.edgeCooldown = 0;
    this.deathReason = "crash";
    this.chaserIntroT = opts.tutorial ? 0 : 2.8;
    this.reviveRamp = 1;
    this.resetPowers();
    this.skyMode = 0;
    this.skyT = 0;
    this.flowLvl = 1;
    this.flowFill = 0;
    this.flowT = 0;
    this.forced = null;
    this.lastZone = "city";
    this.zoneId = "city";
    this.lastPortalDist = 200;
    this.lastPickupDist = 0;
    this.laneHold = [0, 0, 0];
    this.laneHolds = [[], [], []];
    this.heldLane = [false, false, false];
    this.trainReach = 0;
    this.riftCoins = 0;
    this.tunnelEnd = 0;
    this.tunnelK = 0;
    this.headT = 0;
    this.shield = this.mods.shield;
    this.reviveLeft = this.mods.revive;
    this.rewards = [];
    this.stats = { coins: 0, distance: 0, jumps: 0, rolls: 0, near: 0, roof: 0, hover: 0, power: 0, rings: 0, rift: 0, drill: 0, boxes: 0, flowMax: 1, score: 0, chainMax: 0 };
    this.nearChain = 0;
    this.nearT = 0;
    this.slowmoT = 0;
    this.fovKick = 0;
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
    this.runner.board.visible = false;
    this.runner.chute.visible = false;
    this.guard.root.visible = this.chaserIntroT > 0;
    this.guardZ = this.chaserIntroT > 0 ? 4.4 : 14;
    this.speed = 0;
    this.menuZone = "city";
    if (this.chunks.some((c) => c.biome !== "city" || !c.variant)) this.populateAllChunks();
    this.setWeather("none");
    this.setState("playing");
    // open with a train already in frame: the first thing the runner sees is the line they will
    // be threading, not an empty track (this is also the first link of the cadence chain)
    if (!opts.tutorial && !opts.head) {
      const l = Math.random() < 0.5 ? 0 : 2;
      this.addTrain(l, -62, 3, rnd(6), Math.random() < 0.5, 0, Math.random() < 0.4);
    }
    audio.muffle(false);
    audio.startMusic();
    this.emitHud(true);
    if (opts.tutorial) this.beginTutorial();
    if (opts.head && !opts.tutorial) {
      const t = 3 + this.mods.head;
      this.power.jet = t;
      this.powerMax.jet = t;
      this.headT = t;
      this.inv = t + 1.5;
      audio.jetpack();
      this.spawnAirNow();
      this.toast({ text: "HEAD START!", sub: "Rocket launch", color: "#ffb52b" });
    }
    if (this.shield > 0) this.toast({ text: `SHIELD x${this.shield}`, sub: "Protects you from a crash", color: "#35e0ff" });
  }

  pause() {
    if (this.state !== "playing") return;
    this.setState("paused");
    audio.setWind(0, false);
  }

  resume() {
    if (this.state !== "paused") return;
    this.lastT = performance.now();
    this.setState("playing");
  }

  private buildResult(): RunResult {
    const score = Math.floor(this.scoreF);
    const newBest = score > 0 && score > this.runStartBest;
    this.stats.distance = Math.floor(this.distance);
    this.stats.score = score;
    this.stats.coins = Math.floor(this.coinsF);
    return { score, coins: Math.floor(this.coinsF), distance: Math.floor(this.distance), best: Math.max(this.best, score), newBest, stats: { ...this.stats }, rewards: [...this.rewards], zone: BIOMES[this.zoneId]?.name ?? "", reason: this.deathReason };
  }

  snapshot(): RunResult {
    return this.buildResult();
  }

  quit() {
    const r = this.buildResult();
    audio.stopMusic();
    this.beginRewind({ kind: "menu" });
    this.events.onQuit(r);
  }

  revive() {
    if (this.state !== "over") return;
    this.doRevive(3.2);
    this.setState("playing");
    audio.muffle(false);
    audio.startMusic();
    audio.powerup();
  }

  private doRevive(inv: number) {
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const o = this.obstacles[i];
      if (o.kind === "tunnel" || o.kind === "gate") continue;
      if (o.z - o.len / 2 < 30 && o.z + o.len / 2 > -110) this.releaseObstacle(i);
    }
    for (const c of this.coins) if (c.alive && c.z > -110) c.alive = false;
    const p = this.player;
    p.y = 0;
    p.vy = 0;
    p.grounded = true;
    p.rolling = 0;
    this.fallDeath = false;
    this.caughtDeath = false;
    this.edgeFallDir = 0;
    this.edgeFallVx = 0;
    this.edgeBump = 0;
    this.edgeBumpV = 0;
    this.edgeCooldown = 0;
    this.chaserIntroT = 0;
    this.stumbleT = 0;
    this.stumbleAnim = 0;
    this.inv = inv;
    this.dyingT = 0;
    this.reviveRamp = 0;
    this.guard.root.visible = false;
    this.lastT = performance.now();
  }

  private clearWorld() {
    for (let i = this.obstacles.length - 1; i >= 0; i--) this.releaseObstacle(i);
    // the trains that reserved these corridors are gone: stale holds used to keep every row after a
    // portal / drill warp an empty coin strip for the next ~150 m
    this.laneHold = [0, 0, 0];
    this.laneHolds = [[], [], []];
    this.heldLane = [false, false, false];
    // every train ahead was just released, so the corridor is empty again: without this the cadence
    // watchdog kept believing a train still covered the next ~200 m and let the track go bare
    this.trainReach = 0;
    for (let i = 0; i < MAX_COINS; i++) {
      if (this.coins[i].alive) {
        this.coins[i].alive = false;
        this.coinMesh.setMatrixAt(i, this.zeroMatrix);
        this.coinsDirty = true;
      }
    }
    for (const pk of this.pickups) this.releasePickup(pk);
    this.pickups.length = 0;
    this.sparks.clear();
    this.dust.clear();
    this.weather.clear();
  }

  /** instant dimension / zone change hidden behind a flash */
  private warp(forced: string | null, flash: string) {
    this.forced = forced;
    this.populateAllChunks();
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const o = this.obstacles[i];
      if (o.z + o.len / 2 < -4) this.releaseObstacle(i);
    }
    for (let i = 0; i < MAX_COINS; i++) {
      const c = this.coins[i];
      if (c.alive && c.z < -3) {
        c.alive = false;
        this.coinMesh.setMatrixAt(i, this.zeroMatrix);
        this.coinsDirty = true;
      }
    }
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      if (this.pickups[i].z < -3) {
        this.releasePickup(this.pickups[i]);
        this.pickups.splice(i, 1);
      }
    }
    this.cursor = -46;
    this.tunnelEnd = 0;
    // the trains that reserved these corridors are gone with the old dimension: drop their holds or
    // every train row spawned after the portal finds all three lanes "busy" and falls back to coins
    this.laneHold = [0, 0, 0];
    this.laneHolds = [[], [], []];
    this.heldLane = [false, false, false];
    // the warp emptied the track: restart the train cadence from the runner's position
    this.trainReach = this.distance;
    this.inv = Math.max(this.inv, 1.3);
    this.addShake(0.8);
    this.flashScreen(flash);
    const b = BIOMES[forced ?? this.zoneAt(this.distance)];
    this.setWeather(b.weather);
  }

  // ===================================================================== v3 helpers
  private part(o: Obstacle, name: string): THREE.Object3D | undefined {
    let v = o.parts[name];
    if (v === undefined) {
      v = o.mesh.getObjectByName(name) ?? null;
      o.parts[name] = v;
    }
    return v ?? undefined;
  }

  private disposeRunner(r: Runner) {
    r.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (!(m as THREE.SkinnedMesh).isSkinnedMesh) m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mm of mats) mm?.dispose();
    });
  }

  tryFly() {
    if (this.state !== "playing" || this.skyMode > 0 || this.power.jet > 0) return;
    if (this.tut && !(this.tut.wait && this.tut.need === "fly")) return;
    if (this.skyCharges <= 0 && !this.tut) {
      this.toast({ text: "NO FLIGHTS LEFT", sub: "3 free flights per run — or grab a Sky Dive token", color: "#ff7a7a" });
      return;
    }
    let blocked = this.forced !== null || this.inTunnel || this.inTunnelAhead();
    for (const o of this.obstacles) if (o.kind === "tunnel" && o.z + o.len / 2 > -45 && o.z - o.len / 2 < 14) blocked = true;
    if (blocked) {
      this.toast({ text: "CAN'T FLY HERE", sub: "Not inside tunnels or other dimensions", color: "#ffd23b" });
      return;
    }
    if (!this.tut) this.skyCharges--;
    this.startDive();
    if (!this.tut) this.toast({ text: `${this.skyCharges} FREE FLIGHT${this.skyCharges === 1 ? "" : "S"} LEFT`, color: "#7fd8ff" });
  }

  // ------------------------------------------------------------------ interactive tutorial (new players)
  private beginTutorial() {
    this.tut = { step: 0, phase: "intro", wait: false, need: "", t: 0, obs: {} };
    this.tutRows = 0;
    this.emitTut("intro");
  }

  private emitTut(kind: TutKind) {
    const T = TUT_TEXT[kind];
    const step = this.tut ? Math.min(5, this.tut.step + 1) : 5;
    this.events.onTutorial({ step, total: 5, kind, title: T.title, text: T.text, wait: !!this.tut?.wait });
  }

  skipTutorial() {
    this.endTutorial(true);
  }

  private endTutorial(done: boolean) {
    if (!this.tut) return;
    this.tut = null;
    this.timeScale = 1;
    this.rows = 3;
    this.passedCount = 0;
    this.events.onTutorial(null);
    if (done) {
      this.events.onTutorialDone();
      this.toast({ text: "YOU'RE READY!", sub: "Speed builds as you clear obstacles", color: "#7dff6a", big: true });
    }
  }

  private tutPrompt(kind: TutKind) {
    const t = this.tut!;
    t.phase = "wait";
    t.wait = true;
    t.need = kind;
    this.emitTut(kind);
  }

  private tutDone() {
    const t = this.tut!;
    t.step++;
    t.wait = false;
    t.need = "";
    this.timeScale = 1;
    this.events.onTutorial(null);
    this.toast({ text: "NICE!", color: "#7dff6a" });
    const next = TUT_STEPS[t.step];
    if (next === "hover") {
      t.phase = "gap";
      t.t = 1.4;
    } else if (next === "fly") {
      t.phase = "gap";
      t.t = 2.8;
    } else t.phase = "approach";
  }

  private tutAct(kind: string) {
    const t = this.tut;
    if (!t || !t.wait || t.need !== kind) return;
    if (kind === "fly") {
      t.phase = "flying";
      t.t = 0;
      t.step++;
      t.wait = false;
      t.need = "";
      this.timeScale = 1;
      this.events.onTutorial(null);
      return;
    }
    this.tutDone();
  }

  private tutTick(dt: number) {
    if (this.fovKick > 0) this.fovKick = Math.max(0, this.fovKick - dt * 9);
    if (!this.tut) {
      // near-miss bullet time: dip to ~45% and ease back (real-time timer, so it never drags on)
      if (this.slowmoT > 0 && this.state === "playing") {
        this.slowmoT -= dt;
        this.timeScale += (0.45 - this.timeScale) * (1 - Math.exp(-14 * dt));
      } else {
        this.slowmoT = 0;
        this.timeScale += (1 - this.timeScale) * (1 - Math.exp(-6 * dt));
        if (this.timeScale > 0.995) this.timeScale = 1;
      }
      return;
    }
    const target = this.tut.wait && this.state === "playing" ? 0.012 : 1;
    this.timeScale += (target - this.timeScale) * (1 - Math.exp(-(target < 1 ? 7 : 12) * dt));
  }

  private tutUpdate(dt: number) {
    const t = this.tut!;
    const kind = TUT_STEPS[t.step];
    if (t.phase === "intro") {
      t.t += dt;
      if (t.t > 3) {
        t.phase = "approach";
        this.events.onTutorial(null);
      }
      return;
    }
    if (t.phase === "flying") {
      t.t += dt;
      if (this.skyMode === 0 && t.t > 1) this.endTutorial(true);
      return;
    }
    if (t.phase === "wait") return;
    if (t.phase === "gap") {
      t.t -= dt;
      if (t.t <= 0 && kind) this.tutPrompt(kind);
      return;
    }
    if (kind === "lane" || kind === "jump" || kind === "roll") {
      const o = t.obs[kind];
      if (!o) return;
      if (o.z + o.len / 2 > -(this.speed * 0.36 + 0.5)) {
        if (kind === "lane" && this.player.lane !== o.lane) this.tutDone();
        else this.tutPrompt(kind);
      }
    }
  }

  private spawnTutorialRow(z0: number): number {
    if (this.skyMode > 0 && this.skyT < 1.8) return 14;
    const n = this.tutRows++;
    const T = this.tut;
    const last = () => this.obstacles[this.obstacles.length - 1];
    if (T && n === 1) {
      const l = this.player.lane;
      const len = this.addTrain(l, z0, 2, 0, false);
      T.obs.lane = last();
      for (let o = 0; o < 3; o++) if (o !== l) this.coinLine(o, z0, z0 - len, 0.9, 2.2);
      return len + 6;
    }
    if (T && n === 2) {
      for (let l = 0; l < 3; l++) this.addLow(l, z0 - 2);
      T.obs.jump = last();
      this.coinArc(1, z0 - 2);
      return 9;
    }
    if (T && n === 3) {
      for (let l = 0; l < 3; l++) this.addOver(l, z0 - 2);
      T.obs.roll = last();
      for (let l = 0; l < 3; l++) this.coinLine(l, z0 - 0.2, z0 - 4.2, 0.6, 1.3);
      return 9;
    }
    return this.rowCoins(z0);
  }

  // ------------------------------------------------------------------ cinematic rewind (death -> start / menu)
  private beginRewind(next: { kind: "menu" } | { kind: "play"; opts: { head?: boolean; tutorial?: boolean } }) {
    this.rewindNext = next;
    this.rewindT = 0;
    this.resetPowers();
    this.skyMode = 0;
    this.stumbleT = 0;
    this.caughtDeath = false;
    this.fallDeath = false;
    this.edgeFallDir = 0;
    this.edgeFallVx = 0;
    this.edgeBump = 0;
    this.edgeBumpV = 0;
    this.edgeCooldown = 0;
    this.chaserIntroT = 0;
    this.inTunnel = false;
    this.guard.root.visible = false;
    this.runner.jet.visible = false;
    this.runner.board.visible = false;
    this.runner.chute.visible = false;
    this.cloudSprites.forEach((c) => (c.visible = false));
    this.showcaseNow.x = 0.5;
    this.showcaseNow.y = 0.5;
    for (const o of this.obstacles) if (!(o.drop && o.drop.state === 0)) o.mesh.visible = true;
    const p = this.player;
    p.lane = 1;
    p.prevLane = 1;
    p.rolling = 0;
    audio.stopMusic();
    audio.setWind(0, false);
    audio.swipe();
    this.setState("rewind");
  }

  private updateRewind(dt: number) {
    this.rewindT += dt;
    const u = clamp(this.rewindT / REWIND_T, 0, 1);
    const v = REWIND_V * Math.pow(Math.sin(Math.PI * u), 0.75);
    const dz = -v * dt;
    this.speed = v;
    this.scroll(dz, dt);
    this.updateCoins(dt, dz, 0.2, true);
    this.updatePickups(dt, dz);
    this.updateObstacleLogic(dt);
    const p = this.player;
    const k = 1 - Math.exp(-7 * dt);
    p.x += (0 - p.x) * k;
    p.y *= Math.exp(-9 * dt);
    p.vy = 0;
    p.grounded = true;
    p.tilt += (0 - p.tilt) * k;
    p.phase -= dt * (7 + v * 0.22);
    // streaking time-rewind sparks
    if (v > 12) {
      for (let i = 0; i < 2; i++) this.sparks.spawn(p.x + (Math.random() - 0.5) * 7, 0.4 + Math.random() * 3.5, -8 - Math.random() * 20, 0, 0, 0, 0.35, 0.4, 1.5, 2.2, 0);
    }
    if (u >= 1) {
      const n = this.rewindNext;
      this.rewindNext = null;
      this.speed = 0;
      audio.land();
      if (n && n.kind === "play") this.startNow(n.opts);
      else this.enterMenu(this.forced === null);
    }
  }

  // ------------------------------------------------------------------ living menu backdrop
  private menuCanSpawnTrain(lane: number, zNear: number, extra: number): boolean {
    for (const o of this.obstacles) {
      if (o.kind !== "train" || Math.round(o.lane) !== lane) continue;
      const tailOld = o.z - o.len * 0.5;
      if (tailOld - zNear < 14) return false;
      const spdOld = Math.max(o.extra, 1);
      const tExit = Math.max(0, (26 - tailOld) / spdOld);
      const gapAtExit = tailOld + spdOld * tExit - (zNear + extra * tExit);
      if (gapAtExit < 10) return false;
    }
    return true;
  }

  private menuSpawn(dt: number) {
    this.menuT -= dt;
    if (this.menuT > 0) return;
    this.menuT = 2.4 + Math.random() * 3.4;
    const pref = Math.random() < 0.5 ? 0 : 2;
    const extra = 22 + rnd(16);
    const r = Math.random();
    if (r < 0.4) {
      const lane = this.menuCanSpawnTrain(pref, -215, extra) ? pref : this.menuCanSpawnTrain(2 - pref, -215, extra) ? 2 - pref : -1;
      if (lane >= 0) {
        this.addTrain(lane, -215, 2 + rnd(3), rnd(6), Math.random() < 0.5, extra, Math.random() < 0.35);
        return;
      }
    }
    if (r < 0.75) this.coinLine(pref, -170, -205, 0.9, 2.2);
    else this.coinArc(pref, -185, 3.6);
  }

  // ===================================================================== pooling
  private acquire(key: string, make: () => THREE.Group) {
    const arr = this.pools.get(key);
    const m = arr && arr.length ? arr.pop()! : make();
    // a previous use may have hidden parts (falling payloads): restore the intact look
    for (const c of m.children) c.visible = true;
    m.visible = true;
    m.position.y = 0;
    (m.userData.reset as (() => void) | undefined)?.();
    const mark = m.getObjectByName("mark");
    if (mark) mark.visible = false;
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

  private addObstacle(kind: ObKind, lane: number, z: number, len: number, halfW: number, key: string, make: () => THREE.Group, extra = 0, topH = 0, data = 0) {
    const mesh = this.acquire(key, make);
    mesh.position.set(laneX(lane), 0, z);
    if (kind === "train") mesh.rotation.y = 0;
    const o: Obstacle = { kind, lane, z, len, halfW, mesh, key, hit: false, extra, moving: extra > 0, warned: false, topH, data, phase: Math.random() * 6, near: false, label: "", drop: null, passed: false, parts: {} };
    if (extra > 0) {
      // spawned by moverZ(): remember when this slot arrives, then keep the lane clear for exactly
      // the window the train sweeps. A closing train covers ground (v+extra)/v times faster than the
      // runner, so it sweeps the whole CORRIDOR ahead of it during CORRIDOR/r metres of player travel
      // BEFORE it arrives - and only its own length after. Reserving metres after the arrival (the
      // old formula reserved ~190 of them) blocked lanes that were already behind the runner and is
      // what starved every following row of train lanes.
      const v = Math.max(this.baseSp, 4);
      const r = (v + extra) / v;
      const arrive = this.distance - (z * v) / (v + extra);
      o.arrive = arrive;
      this.holdLane(lane, arrive, (6 + len * 0.5) / r, (CORRIDOR + len * 0.5) / r);
    }
    this.obstacles.push(o);
    return o;
  }

  /** reserves a lane for a moving train until `for_` metres after its arrival slot */
  private holdLane(lane: number, arrive: number, for_: number, before = 22) {
    this.laneHold[lane] = Math.max(this.laneHold[lane], arrive + for_);
    const hs = this.laneHolds[lane];
    for (let i = hs.length - 1; i >= 0; i--) if (hs[i][1] < this.distance) hs.splice(i, 1);
    hs.push([arrive - before, arrive + for_]);
  }

  private pairConflicts(arrA: number, lenA: number, extA: number, arrB: number, lenB: number, extB: number, gap: number): boolean {
    const vNow = Math.max(this.baseSp, 4);
    const vMid = (vNow + MAX_SPEED) * 0.5;
    const hA = lenA * 0.5;
    const hB = lenB * 0.5;
    const w = hA + hB + gap;
    for (const v of [vNow, vMid, MAX_SPEED]) {
      const rA = 1 + extA / v;
      const rB = 1 + extB / v;
      const d0 = Math.max(this.distance, arrA - (CORRIDOR + hA) / rA, arrB - (CORRIDOR + hB) / rB);
      const d1 = Math.min(arrA + (6 + hA) / rA, arrB + (6 + hB) / rB);
      if (d0 > d1) continue;
      const dz0 = (d0 - arrB) * rB - (d0 - arrA) * rA;
      const dz1 = (d1 - arrB) * rB - (d1 - arrA) * rA;
      if (Math.max(dz0, dz1) >= -w && Math.min(dz0, dz1) <= w) return true;
    }
    return false;
  }

  private laneConflicts(lane: number, zCenter: number, len: number, extra = 0, gap?: number): boolean {
    const vNow = Math.max(this.baseSp, 4);
    const arrB = this.distance - (zCenter * vNow) / (vNow + extra);
    const lx = laneX(lane);
    for (const o of this.obstacles) {
      if (o.kind === "gate" || o.kind === "tunnel") continue;
      const sameLane = Math.abs(lx - laneX(o.lane)) < o.halfW + 1.2 || (o.sw !== undefined && lane >= Math.min(o.sw.from, o.sw.to) && lane <= Math.max(o.sw.from, o.sw.to));
      if (!sameLane) continue;
      const g = gap ?? (extra > 0 || o.extra > 0 ? 7 : 3);
      const arrA = o.arrive ?? this.distance - o.z;
      if (this.pairConflicts(arrA, o.len, o.extra, arrB, len, extra, g)) return true;
    }
    return false;
  }

  /**
   * Spawn depth for a hazard closing at `extra` m/s whose slot is `zTarget`: it reaches the runner
   * exactly when a parked obstacle at zTarget would. Speed-independent (the hazard is driven by
   * the runner's progress in scroll()), so the formula only has to be the inverse of that motion.
   */
  private moverZ(zTarget: number, extra: number): number {
    const v = Math.max(this.baseSp, 4);
    return (zTarget * (v + extra)) / v;
  }

  /** lanes where a hazard may stand at the row being spawned */
  private openLanes(zCenter = SPAWN_Z - 4, len = 8, extra = 0): number[] {
    return [0, 1, 2].filter((l) => !this.heldLane[l] && !this.laneConflicts(l, zCenter, len, extra));
  }

  /**
   * Moves hazards out of lanes occupied or swept by moving trains so no hazard overlaps
   * or sits inside an incoming train's path. Drops lanes that cannot be relocated cleanly.
   */
  private unholdHazard(lanes: number[], free: number, zCenter = SPAWN_Z - 4, len = 8, extra = 0): number[] {
    const out: number[] = [];
    for (const l of lanes) {
      if (!this.heldLane[l] && !this.laneConflicts(l, zCenter, len, extra)) {
        out.push(l);
        continue;
      }
      const alt = [0, 1, 2].find((x) => x !== free && !this.heldLane[x] && !out.includes(x) && !this.laneConflicts(x, zCenter, len, extra));
      if (alt !== undefined) out.push(alt);
    }
    return out;
  }

  /** `count` random lanes that may take hazards (never a moving-train corridor) */
  private pickLanes(count: number, zCenter = SPAWN_Z - 4, len = 8, extra = 0): number[] {
    return shuffle(this.openLanes(zCenter, len, extra)).slice(0, count);
  }

  /**
   * Picks the clear lane plus the lanes that may take hazards for a row.
   * The clear lane stays within one lane change of the previous row's. A lane a moving train is
   * still sweeping is clear *right now*, so it may be the free lane, but never a hazard lane.
   * Returns no hazard lanes only when every lane is a corridor (caller falls back to coins).
   */
  private splitLanes(zCenter = SPAWN_Z - 12, len = 24, extra = 0): { free: number; others: number[] } {
    const all = [0, 1, 2];
    const blocked = (l: number) => this.heldLane[l] || this.laneConflicts(l, zCenter, len, extra);
    let free = clamp(this.safe + rnd(3) - 1, 0, 2);
    let others = all.filter((l) => l !== free && !blocked(l));
    if (!others.length && all.some((l) => !blocked(l))) {
      free = all.find((l) => blocked(l)) ?? free;
      others = all.filter((l) => l !== free && !blocked(l));
    }
    return { free, others };
  }

  private addCoin(x: number, y: number, z: number, sky = false, ringId = 0) {
    for (let step = 0; step < MAX_COINS; step++) {
      const idx = (this.coinCursor + step) % MAX_COINS;
      const c = this.coins[idx];
      if (!c.alive) {
        c.alive = true;
        c.x = x;
        c.y = y;
        c.z = z;
        c.sky = sky;
        c.ringId = ringId;
        this.coinCursor = (idx + 1) % MAX_COINS;
        return;
      }
    }
    // Pool saturated: recycle the farthest-behind / farthest-ahead coin so new lines have no holes
    let bestIdx = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < MAX_COINS; i++) {
      const c = this.coins[i];
      const sc = c.z > 2 ? c.z + 1000 : -c.z;
      if (sc > bestScore) {
        bestScore = sc;
        bestIdx = i;
      }
    }
    const c = this.coins[bestIdx];
    c.alive = true;
    c.x = x;
    c.y = y;
    c.z = z;
    c.sky = sky;
    c.ringId = ringId;
    this.coinCursor = (bestIdx + 1) % MAX_COINS;
  }

  // ===================================================================== spawning
  private biomeAt(z: number): BiomeInfo {
    if (this.forced) return BIOMES[this.forced];
    return BIOMES[this.zoneAt(this.distance - z)];
  }

  private inTunnelAhead() {
    return this.cursor > this.tunnelEnd && this.tunnelEnd !== 0;
  }

  private addLow(lane: number, z: number) {
    const b = this.biomeAt(z);
    const v = pick(b.lows);
    this.addObstacle("low", lane, z, 0.7, 1.2, `low${v}`, () => (v < 2 ? this.assets.makeLowBarrier(v) : this.props.makeLow(v)));
  }

  private addOver(lane: number, z: number) {
    const b = this.biomeAt(z);
    const v = pick(b.overs);
    this.addObstacle("over", lane, z, 0.7, 1.3, `over${v}`, () => (v === 0 ? this.assets.makeOverhead() : this.props.makeOver(v)));
  }

  private addTrain(
    lane: number,
    zNear: number,
    cars: number,
    pal: number,
    graf: boolean,
    extra = 0,
    freight = false,
    style?: "metro" | "freight" | "bullet" | "maglev"
  ) {
    const len = cars * CAR_LEN;
    const head = extra > 0;
    const b = this.biomeAt(zNear);
    let st = style;
    if (!st) {
      if (b.isRiftDim || b.id === "neon" || b.id === "sky") {
        st = Math.random() < 0.55 ? "maglev" : Math.random() < 0.5 ? "bullet" : freight ? "freight" : "metro";
      } else if (freight) {
        st = "freight";
      } else if (extra >= 25 || b.id === "sakura" || (extra > 0 && Math.random() < 0.55) || Math.random() < 0.28) {
        st = "bullet";
      } else {
        st = "metro";
      }
    }
    if (st === "maglev") {
      const v = pal % 4;
      this.addObstacle("train", lane, zNear - len / 2, len, 1.15, `mglv${cars}|${v}|${head ? 1 : 0}`, () => makeMaglevTrain(cars, v, head), extra, TRAIN_TOP);
    } else if (st === "bullet") {
      const v = pal % 4;
      this.addObstacle("train", lane, zNear - len / 2, len, 1.15, `blt${cars}|${v}|${head ? 1 : 0}`, () => makeBulletTrain(cars, v, head), extra, TRAIN_TOP);
    } else if (st === "freight") {
      const v = pal % 4;
      this.addObstacle("train", lane, zNear - len / 2, len, 1.15, `f${cars}|${v}`, () => this.props.makeFreight(cars, v), extra, TRAIN_TOP);
    } else {
      this.addObstacle("train", lane, zNear - len / 2, len, 1.15, `t${cars}|${pal}|${graf ? 1 : 0}|${head ? 1 : 0}`, () => this.assets.makeTrain(cars, pal, graf, head), extra, TRAIN_TOP);
    }
    // cadence bookkeeping: extend the contiguous stretch of track that already has a train in it.
    // A *parked* train stands exactly where the row is, so it always starts a new stretch (the hole
    // before it is already spawned and cannot be fixed retroactively). A *closing* train is parked
    // deep and only occupies its slot when it arrives, so it may only extend coverage when its
    // arrival is contiguous with what we already have - otherwise the corridor would look covered
    // while the lane is visually empty.
    const o = this.lastOb();
    const at = o.arrive !== undefined ? o.arrive : this.distance - zNear;
    const end = at + len;
    const gapMax = TRAIN_GAP_MAX - (TRAIN_GAP_MAX - TRAIN_GAP_MIN) * clamp(this.distance / DIFF_DIST, 0, 1);
    if (end > this.trainReach && (o.arrive === undefined || this.trainReach === 0 || at <= this.trainReach + gapMax)) this.trainReach = end;
    this.trainSeq++;
    return len;
  }

  private addRamp(lane: number, zNear: number) {
    this.addObstacle("ramp", lane, zNear - RAMP_LEN / 2, RAMP_LEN, 1.05, "ramp", () => this.assets.makeRamp());
  }

  private addBlock(lane: number, z: number, v: number) {
    const d = BLOCK_DEFS[v];
    return this.addObstacle("block", lane, z - d.len / 2, d.len, 1.15, `blk${v}`, () => this.props.makeBlock(v), 0, d.h, v);
  }

  private addPit(lane: number, z: number) {
    this.addObstacle("pit", lane, z, 6, 1.3, "pit", () => this.props.makePit());
  }

  private addLaser(lane: number, z: number, high: boolean) {
    this.addObstacle("laser", lane, z, 0.8, 1.3, `laser${high ? 1 : 0}`, () => this.props.makeLaser(high), 0, 0, high ? 1 : 0);
  }

  private coinLine(lane: number, zA: number, zB: number, y = 0.9, step = 1.9) {
    const x = laneX(lane);
    for (let z = zA; z > zB; z -= step) this.addCoin(x, y, z);
  }

  private coinArc(lane: number, zc: number, span = 3.6) {
    const x = laneX(lane);
    for (let t = -span; t <= span + 0.01; t += 1.2) this.addCoin(x, 0.95 + 1.35 * (1 - (t / span) * (t / span)), zc + t);
  }

  private maybePickup(lane: number, z: number, chance: number, y = 1.2) {
    if (this.skyMode > 0 || this.tut) return;
    if (Math.random() > chance * this.mods.luck) return;
    const special = !this.forced && !this.inTunnelAhead() && this.power.jet <= 0;
    const w: Array<[PickupKind, number]> = [
      ["magnet", 0.13],
      ["x2", 0.13],
      ["boots", 0.11],
      ["jetpack", 0.1],
      ["hover", 0.09],
      ["shield", 0.1],
      ["chute", 0.06],
      ["box", 0.1],
      ["key", 0.08],
      ["dive", special ? 0.05 : 0],
      ["drill", special ? 0.05 : 0],
    ];
    let tot = 0;
    for (const [, v] of w) tot += v;
    let r = Math.random() * tot;
    let kind: PickupKind = "magnet";
    for (const [k, v] of w) {
      r -= v;
      if (r <= 0) {
        kind = k;
        break;
      }
    }
    const mesh = this.acquirePickup(kind);
    mesh.position.set(laneX(lane), y, z);
    this.scene.add(mesh);
    this.pickups.push({ kind, mesh, lane, x: laneX(lane), y, z });
  }

  private rowGap(speed: number, d: number): number {
    return 3.2 + Math.max(speed, 16) * (0.42 - 0.16 * d);
  }

  private spawnRow(z0: number): number {
    const d = clamp(this.distance / DIFF_DIST, 0, 1);
    this.rows++;
    const b = this.biomeAt(z0);
    if (!this.forced && b.id !== this.lastZone) {
      this.lastZone = b.id;
      const o = this.addObstacle("gate", 1, z0, 1.5, 0, `gate|${b.id}`, () => this.props.makeZoneGate(b.name));
      o.label = b.id;
      o.mesh.position.x = 0;
    }
    if (this.skyMode > 0 && this.skyT < 1.8) return 14;
    if (this.power.jet > 0) return this.rowAir(z0);
    if (this.rows <= 1) return this.rowCoins(z0);
    const inTun = this.inTunnelAhead();
    const rift = !!b.isRiftDim;
    const mine = !!b.isUnderground;

    // dimension portal
    const dAhead = this.distance - z0;
    if (!this.forced && !inTun && this.skyMode === 0 && dAhead - this.lastPortalDist > PORTAL_EVERY && this.rows > 6) {
      this.lastPortalDist = dAhead;
      return this.rowPortal(z0);
    }

    // ---- train cadence -------------------------------------------------------------------------
    // Subway-Surfers rule: there is always a train in the corridor. Rows spawn ~215 m ahead, so the
    // corridor at *this row's* travel position is `this.distance - z0`. If the last train we placed
    // ends further back than the (distance-scaled) cap, the track ahead has gone empty and this row
    // has to be a train row - checked AFTER the weighted pick so the row table keeps its variety.
    const atRow = this.distance - z0;
    const gapMax = TRAIN_GAP_MAX - (TRAIN_GAP_MAX - TRAIN_GAP_MIN) * d;
    const corridorEmpty = atRow - this.trainReach > gapMax;

    const W: Record<string, number> = {
      coins: 0.1,
      low: 3.0,
      over: 2.6,
      // train-family rows carry the run: they are what the player actually sees, and they get
      // heavier (and longer) with distance so the line is visibly busier every minute
      train: 40 + d * 24,
      trainwall: 11 + d * 11,
      climb: 10 + d * 5,
      convoy: 19 + d * 10,
      station: 14 + d * 8,
      combo: 3.0,
      seq: d > 0.08 ? 2.2 : 0,
      // closing-train rows park their trains deep and reserve their lane for the whole sweep, so a
      // diet of them starves the parked-train rows of lanes: kept rarer than the parked family
      oncoming: 5,
      express: d > 0.01 ? 4 : 3,
      crawler: 3,
      traffic: 3,
      switcher: d > 0.02 ? 2 : 0,
      avalanche: d > 0.03 ? 5 : 0,
      skyfall: d > 0.01 ? 7 + d * 3 : 3.0,
      meteor: d > 0.02 ? 5.0 + d * 2 : 1.4,
      pole: d > 0.05 ? 3.0 : 0,
      crumble: d > 0.03 ? 3.0 : 0,
      barrels: d > 0.01 ? 2.2 : 0,
      gate: d > 0.03 ? 0.8 : 0,
      sweeper: d > 0.06 ? 0.8 : 0,
      block: 5 + d * 2,
      pit: d > 0.02 ? 2.0 : 0.6,
      laser: d > 0.05 ? 2.0 : 0,
      swing: d > 0.12 ? 0.7 : 0,
      vent: d > 0.04 ? 0.7 : 0,
      drop: d > 0.04 ? 2.2 : 0.8,
      tunnel: 0.9,
      vehicles: 2.6,
      crates: 2.6,
      jersey: d > 0.01 ? 2.2 : 1,
      beam: 2.6,
      handcar: d > 0.03 ? 1.0 : 0,
      yard: d > 0.05 ? 1.0 : 0,
      rockslide: d > 0.02 ? 4.5 + d * 2 : 0,
      geyser: d > 0.04 ? 3.0 : 0,
      freightroll: d > 0.02 ? 3 : 0,
      saw: d > 0.02 ? 3.6 + d * 2.0 : 1.0,
      bomb: d > 0.02 ? 3.2 + d * 1.8 : 0.9,
      drone: d > 0.02 ? 3.4 + d * 1.8 : 0.9,
      press: d > 0.04 ? 2.8 + d * 1.6 : 0,
      arc: d > 0.02 ? 3.0 + d * 1.6 : 0.7,
      crossfire: d > 0.04 ? 2 : 0,
    };
    if (inTun) {
      W.swing = 0;
      W.tunnel = 0;
      W.drop = 0;
      W.skyfall = 0;
      W.meteor = 0;
      W.train *= 1.4;
      W.oncoming *= 1.6;
      W.trainwall *= 0.5;
      W.pole = 0;
      W.sweeper = 0;
      W.gate = 0;
      W.rockslide = 0;
      W.geyser = 0;
      W.freightroll *= 0.5;
      W.press = 0;
    }
    if (mine) {
      W.tunnel = 0;
      W.swing = 0;
      W.coins *= 2.0;
      W.train *= 0.75;
      W.trainwall *= 0.4;
      W.convoy *= 0.5;
      W.oncoming *= 0.6;
      W.block *= 1.4;
      W.drop = 0;
      W.skyfall = 0;
      W.meteor = 0;
      W.express *= 0.4;
      W.crawler *= 0.6;
      W.gate = 0;
      W.rockslide *= 1.3;
      W.geyser *= 1.5;
      W.freightroll *= 0.5;
      W.press = 0;
    }
    if (rift) {
      W.tunnel = 0;
      W.coins *= 1.7;
      W.pit *= 1.7;
      W.train *= 0.8;
      W.trainwall *= 0.5;
      W.convoy *= 0.6;
      W.oncoming *= 0.7;
      W.express *= 0.7;
      W.laser *= 1.4;
      W.arc *= 1.5;
      W.drone *= 1.4;
      W.block *= 1.3;
      W.swing = 0;
      W.skyfall *= 1.25;
      W.meteor *= 1.35;
      W.rockslide = 0;
      W.geyser = 0;
    }
    if (mine || rift) {
      W.crossfire *= 0.5;
      W.switcher *= 0.5;
      W.pole = 0;
      W.crumble = 0;
      W.traffic *= 0.55;
      W.vehicles = 0;
      W.handcar = 0;
      W.yard = 0;
    }
    // rows that cover all three lanes have no lane to spare for a moving-train corridor:
    // while one is being swept or has an active conflict they would park a hazard in its path
    if (this.heldLane.some(Boolean) || [0, 1, 2].some((l) => this.laneConflicts(l, z0 - 20, 48, 0))) {
      W.trainwall = 0;
      W.gate = 0;
      W.sweeper = 0;
      W.swing = 0;
      W.pole = 0;
    }
    let tot = 0;
    for (const k in W) tot += W[k];
    let r = Math.random() * tot;
    let type = "coins";
    for (const k in W) {
      r -= W[k];
      if (r <= 0) {
        type = k;
        break;
      }
    }
    // a tunnel spawned mid-flight would be clipped through on the parachute descent
    if (type === "tunnel" && this.skyMode > 0) type = "coins";
    // an empty corridor outranks the draw: swap a non-train row for a guaranteed train row
    if (corridorEmpty && !TRAIN_ROWS.has(type)) {
      this.rowTypes.trainRequired = (this.rowTypes.trainRequired ?? 0) + 1;
      this.lastRowType = "trainRequired";
      return this.rowTrainForced(z0, d);
    }
    this.rowTypes[type] = (this.rowTypes[type] ?? 0) + 1;
    this.lastRowType = type;
    switch (type) {
      case "low":
        return this.rowLow(z0, d);
      case "over":
        return this.rowOver(z0, d);
      case "train":
        return this.rowTrain(z0, d);
      case "trainwall":
        return this.rowTrainWall(z0);
      case "climb":
        return this.rowClimb(z0, d);
      case "convoy": {
        const l1 = this.rowTrain(z0, d);
        const l2 = this.rowTrain(z0 - l1 - 5, d);
        return l1 + l2 + 5;
      }
      case "station":
        return this.rowStation(z0, d);
      case "combo":
        return this.rowCombo(z0);
      case "seq":
        return this.rowSeq(z0);
      case "oncoming":
        return this.rowOncoming(z0, d);
      case "express":
        return this.rowMovers(z0, d, true);
      case "crawler":
        return this.rowMovers(z0, d, false);
      case "traffic":
        return this.rowTraffic(z0, d);
      case "switcher":
        return this.rowSwitcher(z0);
      case "avalanche":
        return this.rowAvalanche(z0, d);
      case "skyfall":
        return this.rowSkyFall(z0, d);
      case "meteor":
        return this.rowMeteorShower(z0, d);
      case "pole":
        return this.rowPole(z0);
      case "crumble":
        return this.rowCrumble(z0, d);
      case "barrels":
        return this.rowBarrels(z0, d);
      case "gate":
        return this.rowGate(z0);
      case "sweeper":
        return this.rowSweeper(z0);
      case "block":
        return this.rowBlock(z0, d);
      case "pit":
        return this.rowPit(z0, d);
      case "laser":
        return this.rowLaser(z0, d);
      case "swing":
        return this.rowSwing(z0);
      case "vent":
        return this.rowVent(z0, d);
      case "drop":
        return this.rowDrop(z0);
      case "tunnel":
        return this.rowTunnel(z0, b);
      case "vehicles":
        return this.rowVehicles(z0, d);
      case "crates":
        return this.rowCrates(z0, d);
      case "jersey":
        return this.rowJersey(z0, d);
      case "beam":
        return this.rowBeam(z0, d);
      case "handcar":
        return this.rowHandcar(z0, d);
      case "yard":
        return this.rowYard(z0);
      case "rockslide":
        return this.rowRockslide(z0, d);
      case "geyser":
        return this.rowGeyser(z0, d);
      case "freightroll":
        return this.rowFreightRoll(z0, d);
      case "saw":
        return this.rowSaw(z0, d);
      case "bomb":
        return this.rowBomb(z0, d);
      case "drone":
        return this.rowDrone(z0, d);
      case "press":
        return this.rowPress(z0, d);
      case "arc":
        return this.rowArc(z0, d);
      case "crossfire":
        return this.rowCrossfire(z0, d);
      default:
        return this.rowCoins(z0);
    }
  }

  private lastOb() {
    return this.obstacles[this.obstacles.length - 1];
  }

  /** busy line: several trains per lane thundering at the runner at different speeds, one after another */
  private rowTraffic(z0: number, d: number) {
    const { free, others } = this.splitLanes(z0 - 30, 60, 20);
    if (!others.length) return this.rowCoins(z0);
    const blocked = Math.random() < 0.5 + d * 0.3 ? others : [pick(others)];
    const pal = rnd(6);
    let used = 0;
    for (const l of blocked) {
      const freight = Math.random() < 0.4;
      const waves = 1 + rnd(2) + (d > 0.3 ? 1 : 0);
      const extra = 14 + rnd(26); // one speed per lane, so the waves of a lane never overtake each other
      let delta = 2 + rnd(8);
      for (let i = 0; i < waves; i++) {
        const cars = 2 + rnd(3);
        const len = cars * CAR_LEN;
        const zNear = this.moverZ(z0 - delta, extra);
        if (this.laneConflicts(l, zNear - len / 2, len, extra)) break;
        this.addTrain(l, zNear, cars, (pal + i) % 6, Math.random() < 0.5, extra, freight);
        used = Math.max(used, delta + len);
        delta += len + 16 + rnd(12);
      }
    }
    if (!used) return this.rowCoins(z0);
    // long traffic stretches: the clear lane still asks for jumps / slides every ~25 m
    if (d > 0.02) for (let z = z0 - 14; z > z0 - used + 6; z -= 22 + rnd(10)) if (Math.random() < 0.5 + d * 0.3) this.sideHazard(free, z, true);
    if (blocked.length === 1) {
      const other = others.find((l) => l !== blocked[0]);
      if (other !== undefined && Math.random() < 0.6) this.sideHazard(other, z0 - 6 - rnd(8), this.heldLane[free]);
    }
    this.coinLine(free, z0 - 1, z0 - used + 4, 0.9, 2.2);
    if (Math.random() < 0.25) this.maybePickup(free, z0 - 14, 0.4);
    this.safe = free;
    return used + 4;
  }

  /** a train that horns, then slides across to the neighbouring lane while it charges you */
  private rowSwitcher(z0: number) {
    // it sweeps only adjacent neighbouring lanes (so it never crosses an intermediate lane), and both must be clear
    const extra = 22 + rnd(8);
    const cars = 1 + rnd(2);
    const len = cars * CAR_LEN;
    const zNear = this.moverZ(z0 - 4, extra);
    const open = new Set(this.openLanes(zNear - len / 2, len, extra));
    const pairs = shuffle<[number, number]>([[0, 1], [1, 0], [1, 2], [2, 1]]).filter(([x, y]) => open.has(x) && open.has(y));
    if (!pairs.length) return this.rowMovers(z0, 0.5, false);
    const [a, b] = pairs[0];
    const c = [0, 1, 2].find((l) => l !== a && l !== b)!;
    this.addTrain(a, zNear, cars, rnd(6), Math.random() < 0.5, extra, Math.random() < 0.3);
    const o = this.lastOb();
    o.data = 31;
    o.sw = { from: a, to: b, t: 0 };
    o.st = 0;
    const v = Math.max(this.baseSp, 4);
    const r = (v + extra) / v;
    this.holdLane(a, o.arrive!, (6 + len * 0.5) / r, (CORRIDOR + len * 0.5) / r);
    this.holdLane(b, o.arrive!, (6 + len * 0.5) / r, (CORRIDOR + len * 0.5) / r);
    this.coinLine(c, z0, z0 - 24, 0.9, 2.2);
    this.safe = c;
    return 26;
  }

  /** boulders rolling down the lanes at different speeds - dodge sideways */
  private rowAvalanche(z0: number, d: number) {
    const { free, others } = this.splitLanes(z0 - 18, 36, 15);
    if (!others.length) return this.rowCoins(z0);
    const lanes = d > 0.2 || Math.random() < 0.45 ? others : [pick(others)];
    let span = 0;
    for (const l of lanes) {
      const n = 1 + rnd(2);
      const extra = 11 + rnd(9); // one speed per lane
      let delta = 2 + rnd(6);
      for (let i = 0; i < n; i++) {
        const z = this.moverZ(z0 - delta, extra);
        if (this.laneConflicts(l, z, 2.1, extra)) break;
        const o = this.addObstacle("block", l, z, 2.1, 1.0, "boulder", () => makeBoulder(), extra, 99, 35);
        o.phase = Math.random() * 6;
        span = Math.max(span, delta + 3);
        delta += 14 + rnd(8);
      }
    }
    if (!span) return this.rowCoins(z0);
    this.coinLine(free, z0, z0 - span - 8, 0.9, 2.1);
    this.safe = free;
    return span + 8;
  }

  /**
   * Keeps the band between two rows from reading as empty: a coin trail on the clear lane, the
   * guaranteed power-up cadence, and - while the runner is still slow enough to have time for it -
   * a lone barrier on that trail so even the gaps ask for a jump or a roll.
   */
  private fillGap(from: number, span: number, d: number) {
    if (span < 6) return;
    const lane = this.safe;
    const x = laneX(lane);
    // guaranteed power-up: always on the clear lane, mid-gap, so every run hands out magnets / boots / keys
    const give = this.distance - this.lastPickupDist > PICKUP_EVERY / this.mods.luck;
    const pkZ = from - span * 0.5;
    if (give) {
      this.lastPickupDist = this.distance;
      this.maybePickup(lane, pkZ, 1);
    }
    for (let z = from - 2; z > from - span + 1.5; z -= 2.2) if (!give || Math.abs(z - pkZ) > 2.6) this.addCoin(x, 0.9, z);
    if (give || d < 0.015 || this.heldLane[lane] || this.laneConflicts(lane, pkZ, 4, 0) || this.inTunnelAhead() || span / Math.max(this.speed, 1) < 1.0 || Math.random() > 0.75) return;
    if (Math.random() < 0.6) {
      this.addLow(lane, pkZ);
      this.coinArc(lane, pkZ);
    } else {
      this.addOver(lane, pkZ);
      this.coinLine(lane, pkZ + 3, pkZ - 3, 0.6, 1.3);
    }
  }

  /**
   * Bombardment from the sky: meteors, orbital pods, steel girders, buses, boulders,
   * cargo containers, rift obelisks and train cars crash down onto telegraphed spots.
   */
  private rowSkyFall(z0: number, d: number) {
    const hit = this.pickLanes(Math.random() < 0.45 + d * 0.35 ? 2 : 1, z0 - 20, 44, 0);
    if (!hit.length) return this.rowCoins(z0);
    const free = [0, 1, 2].filter((l) => !hit.includes(l));
    const n = 2 + rnd(2 + Math.round(d * 2));
    const b = this.biomeAt(z0);
    let span = 0;
    for (let i = 0; i < n; i++) {
      const lane = pick(hit);
      const z = z0 - 2 - i * (11 + rnd(7));
      if (this.laneConflicts(lane, z, CAR_LEN, 0)) continue;
      const r = Math.random();
      let o: Obstacle;
      if ((b.isRiftDim || b.id === "neon") && r < 0.28) {
        o = this.addObstacle("block", lane, z, OBELISK_LEN, 1.15, "skyOb", () => makeRiftObelisk(), 0, OBELISK_H, 40);
      } else if (r < 0.2) {
        o = this.addObstacle("block", lane, z, METEOR_LEN, 1.15, "skyMet", () => makeMeteor(), 0, METEOR_H, 41);
      } else if (r < 0.38) {
        o = this.addObstacle("block", lane, z, POD_LEN, 1.15, "skyPod", () => makeSupplyPod(), 0, POD_H, 42);
      } else if (r < 0.54) {
        o = this.addObstacle("block", lane, z, GIRDER_LEN, 1.15, "skyGird", () => makeSteelGirder(), 0, GIRDER_H, 43);
      } else if (r < 0.7) {
        o = this.addBlock(lane, z, 3); // granite boulder
      } else if (r < 0.85) {
        o = this.addBlock(lane, z, rnd(3)); // cargo container
      } else {
        // a train car dropped from above - lands as a climbable wagon
        this.addTrain(lane, z + CAR_LEN / 2, 1, rnd(6), Math.random() < 0.5, 0, Math.random() < 0.45);
        o = this.lastOb();
      }
      this.armDrop(o, 26 + Math.random() * 14);
      span = Math.max(span, z0 - z + o.len / 2);
    }
    if (!span) return this.rowCoins(z0);
    const cl = free.length ? free[rnd(free.length)] : hit[0];
    this.coinLine(cl, z0 - 1, z0 - span, 0.9, 2.1);
    this.safe = cl;
    if (Math.random() < 0.45) this.maybePickup(cl, z0 - span * 0.5, 0.65);
    return span + 6;
  }

  /** rapid multi-wave meteor / orbital debris shower across up to 2 lanes */
  private rowMeteorShower(z0: number, d: number) {
    const hit = this.pickLanes(2, z0 - 24, 52, 0);
    if (!hit.length) return this.rowCoins(z0);
    const free = [0, 1, 2].find((l) => !hit.includes(l)) ?? this.safe;
    const count = 3 + rnd(2 + Math.round(d * 2));
    const b = this.biomeAt(z0);
    let span = 0;
    for (let i = 0; i < count; i++) {
      const lane = hit[i % hit.length];
      const z = z0 - 2 - i * (9 + rnd(5));
      if (this.laneConflicts(lane, z, METEOR_LEN + 2, 0)) continue;
      let o: Obstacle;
      if (b.isRiftDim && i % 2 === 0) {
        o = this.addObstacle("block", lane, z, OBELISK_LEN, 1.15, "skyOb", () => makeRiftObelisk(), 0, OBELISK_H, 40);
      } else if (i % 3 === 1) {
        o = this.addObstacle("block", lane, z, POD_LEN, 1.15, "skyPod", () => makeSupplyPod(), 0, POD_H, 42);
      } else {
        o = this.addObstacle("block", lane, z, METEOR_LEN, 1.15, "skyMet", () => makeMeteor(), 0, METEOR_H, 41);
      }
      this.armDrop(o, 28 + Math.random() * 14);
      span = Math.max(span, z0 - z + o.len / 2);
    }
    if (!span) return this.rowCoins(z0);
    this.coinLine(free, z0 - 1, z0 - span, 0.9, 2.0);
    this.safe = free;
    if (Math.random() < 0.4) this.maybePickup(free, z0 - span * 0.5, 0.5);
    return span + 6;
  }

  /** puts a payload in the sky above its landing zone: only the payload is hidden, its warning decal stays visible */
  private armDrop(o: Obstacle, height: number) {
    ensureDropMark(o.mesh, 2.4, o.len + 0.6);
    o.parts.mark = o.mesh.getObjectByName("mark") ?? null;
    o.drop = { state: 0, y: height, vy: 0 };
    o.mesh.visible = true;
    for (const c of o.mesh.children) if (c.name !== "mark") c.visible = false;
    const m = this.part(o, "mark");
    if (m) m.visible = true;
  }

  /** the payload has been released: show it falling in */
  private releaseDrop(o: Obstacle) {
    for (const c of o.mesh.children) c.visible = true;
  }

  /** floating pickup token at an arbitrary air position (dive paths, jetpack lanes) */
  private airPickupAt(x: number, y: number, z: number) {
    const kind = pick(AIR_PICKUPS);
    const mesh = this.acquirePickup(kind);
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.pickups.push({ kind, mesh, lane: 1, x, y, z });
  }

  /** a trackside pylon creaks, tips over and lies across all three lanes: jump it */
  private rowPole(z0: number) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const o = this.addObstacle("low", 1, z0 - 3, 1.2, 4.7, `pole${side}`, () => makePole(side), 0, 0, 32);
    o.st = 0;
    for (let l = 0; l < 3; l++) this.coinArc(l, z0 - 3, 3);
    return 12;
  }

  /** rotten planks over the track: the cracks glow, then the deck collapses into a shaft */
  private rowCrumble(z0: number, d: number) {
    const count = 1 + (Math.random() < 0.25 + d * 0.3 ? 1 : 0);
    const lanes = this.unholdHazard(shuffle([0, 1, 2]).slice(0, count), this.safe, z0 - 4, CRUMBLE_LEN);
    if (!lanes.length) return this.rowCoins(z0);
    for (const l of lanes) {
      const o = this.addObstacle("pit", l, z0 - 4, CRUMBLE_LEN, 1.2, "crumble", () => makeCrumble(), 0, 0, 36);
      o.st = 0;
      this.coinArc(l, z0 - 4, 3.4);
    }
    const free = [0, 1, 2].find((l) => !lanes.includes(l)) ?? this.safe;
    this.coinLine(free, z0, z0 - 8, 0.9);
    this.safe = free;
    return 11;
  }

  private rowCoins(z0: number) {
    const n = 6 + rnd(6);
    let lane = this.safe;
    const lane0 = lane;
    const snake = Math.random() < 0.5;
    const x0 = z0 - 1;
    for (let i = 0; i < n; i++) {
      if (snake && i === Math.floor(n / 2)) lane = clamp(lane + (Math.random() < 0.5 ? -1 : 1), 0, 2);
      this.addCoin(laneX(lane), 0.9, x0 - i * 1.9);
      if (this.forced === "mine" && i % 2 === 0) this.addCoin(laneX(clamp(lane + 1, 0, 2)), 0.9, x0 - i * 1.9);
    }
    this.safe = lane;
    this.maybePickup((lane + 1 + rnd(2)) % 3, z0 - 2 - n * 0.95, 0.13);
    const span = n * 1.9 + 2;
    this.coinRowHazards(z0, lane0, lane, span);
    return span;
  }

  /**
   * rowCoins() is also the fallback of every row that could not place its hazards (usually because a
   * moving train holds a lane). Measured over a 3-minute run that was ~half of all rows: long, empty
   * coin strips. Fill the lanes the coin trail does not use with parked hazards (never inside a
   * moving-train corridor), and later on ask for a jump / slide on the trail itself.
   * The coin lane(s) always stay passable, so the row is never a wall.
   */
  private coinRowHazards(z0: number, laneA: number, laneB: number, span: number) {
    if (this.rows <= 2 || this.tut || this.skyMode > 0 || this.power.jet > 0) return;
    const d = clamp(this.distance / DIFF_DIST, 0, 1);
    const zc = z0 - span * 0.5;
    const b = this.biomeAt(zc);
    // with a train corridor anywhere in this row only passable hazards are used: the coin lane may be the corridor
    const solidOk = !this.heldLane[laneA] && !this.heldLane[laneB];
    for (const l of [0, 1, 2]) {
      if (l === laneA || l === laneB) continue;
      if (Math.random() > 0.7 + d * 0.25) continue;
      if (this.heldLane[l]) continue;
      const r = Math.random();
      if (r < 0.45 && solidOk && b.blocks.length) {
        const v = pick(b.blocks);
        const len = BLOCK_DEFS[v].len;
        if (this.laneConflicts(l, zc - len / 2, len + 2, 0)) continue;
        this.addBlock(l, zc + len / 2, v);
      } else {
        if (this.laneConflicts(l, zc, 3, 0)) continue;
        if (r < 0.75) this.addLow(l, zc);
        else this.addOver(l, zc);
      }
    }
    // lanes swept by a moving train cannot take parked hazards, but they can take more traffic: a follow-up
    // train at the same closing speed never overlaps its leader. Only while the coin lane is not a corridor,
    // so there is always one clear lane.
    if (!this.heldLane[laneA] && !this.heldLane[laneB] && Math.random() < 0.55 + d * 0.35) {
      for (const l of shuffle([0, 1, 2])) {
        if (l === laneA || l === laneB || !this.heldLane[l]) continue;
        let lead: Obstacle | undefined;
        for (const o of this.obstacles) if (o.kind === "train" && o.lane === l && o.extra > 0 && !o.sw && (!lead || (o.arrive ?? 0) > (lead.arrive ?? 0))) lead = o;
        if (!lead) continue;
        const cars = 1 + rnd(2);
        const len = cars * CAR_LEN;
        const zNear = this.moverZ(zc + len / 2, lead.extra);
        if (this.laneConflicts(l, zNear - len / 2, len, lead.extra)) continue;
        this.addTrain(l, zNear, cars, rnd(6), Math.random() < 0.5, lead.extra, Math.random() < 0.35);
        break;
      }
    }
    // the coin trail itself: a jumpable barrier / slide beam on the straight part, once the run has warmed up
    if (d > 0.03 && laneA === laneB && Math.random() < 0.35 + d * 0.3 && !this.heldLane[laneA] && !this.inTunnelAhead()) {
      const z = z0 - span * 0.3;
      if (!this.laneConflicts(laneA, z, 3, 0)) {
        if (Math.random() < 0.6) this.addLow(laneA, z);
        else this.addOver(laneA, z);
      }
    }
  }

  /**
   * One extra parked hazard in a lane a moving-train row left empty. `passable` limits it to a jump /
   * slide obstacle (used on the row's clear lane, which must never become a wall).
   */
  private sideHazard(lane: number, z: number, passable: boolean): boolean {
    if (lane < 0 || lane > 2 || this.heldLane[lane]) return false;
    const b = this.biomeAt(z);
    if (!passable && Math.random() < 0.5 && b.blocks.length) {
      const v = pick(b.blocks);
      const len = BLOCK_DEFS[v].len;
      if (this.laneConflicts(lane, z - len / 2, len + 2, 0)) return false;
      this.addBlock(lane, z, v);
      return true;
    }
    if (this.laneConflicts(lane, z, 3, 0)) return false;
    if (Math.random() < 0.6 || this.inTunnelAhead()) {
      this.addLow(lane, z);
      this.coinArc(lane, z);
    } else {
      this.addOver(lane, z);
    }
    return true;
  }

  private rowLow(z0: number, d: number) {
    const count = 1 + rnd(d > 0.3 ? 3 : 2);
    const lanes = this.unholdHazard(shuffle([0, 1, 2]).slice(0, count), this.safe, z0 - 2, 2);
    if (!lanes.length) return this.rowCoins(z0);
    for (const l of lanes) this.addLow(l, z0 - 2);
    const cl = lanes[rnd(lanes.length)];
    this.coinArc(cl, z0 - 2);
    const free = [0, 1, 2].find((l) => !lanes.includes(l));
    if (free !== undefined) this.coinLine(free, z0 - 0, z0 - 5, 0.9);
    return 7;
  }

  private rowOver(z0: number, d: number) {
    const count = 1 + rnd(d > 0.3 ? 3 : 2);
    const lanes = this.unholdHazard(shuffle([0, 1, 2]).slice(0, count), this.safe, z0 - 2, 2);
    if (!lanes.length) return this.rowCoins(z0);
    for (const l of lanes) {
      this.addOver(l, z0 - 2);
      this.coinLine(l, z0 - 0.2, z0 - 4.2, 0.6, 1.3);
    }
    return 7;
  }

  /**
   * Cadence row: the track ahead has gone empty, so this row must put a train in it. Picks from the
   * whole train family so the forced link still varies, and falls back to the plain
   * `rowTrainRequired` filler when the chosen pattern could not place one.
   */
  private rowTrainForced(z0: number, d: number): number {
    const before = this.trainSeq;
    const r = Math.random();
    let len: number;
    if (r < 0.34) len = this.rowTrain(z0, d);
    else if (r < 0.5) len = this.rowClimb(z0, d);
    else if (r < 0.63) len = this.rowTrainWall(z0);
    else if (r < 0.8) len = this.rowStation(z0, d);
    else len = this.rowTrainRequired(z0, d);
    // rowTrain / rowStation / rowClimb can degrade to a coin strip when every lane is busy: top the
    // row up with the plain filler so a cadence row always leaves a train behind
    if (this.trainSeq === before) len = Math.max(len, this.rowTrainRequired(z0, d));
    return len;
  }

  /**
   * Train-cadence filler: the track ahead has gone `gapMax` metres without a train, so this row
   * always parks a real train (2-6 cars, longer later in the run) in a lane the runner can reach in
   * one lane change, and ramps it often enough that the roof is a legit route. Only degrades to a
   * coin row when both other lanes are already swept by closing trains - i.e. when the corridor is
   * not empty at all.
   */
  private rowTrainRequired(z0: number, d: number) {
    const free = openLaneNext(this.safe, 0.65);
    const lanes = shuffle([0, 1, 2].filter((l) => l !== free));
    const cars = 3 + rnd(2 + Math.round(d * 3));
    const pal = rnd(6);
    const freight = Math.random() < 0.4;
    // later in the run both spare lanes take a train far more often: the line gets busier
    const want = Math.random() < 0.5 + d * 0.45 ? 2 : 1;
    let placed = 0;
    let maxLen = 0;
    const done: number[] = [];
    // first pass honours the coarse per-lane holds; a second pass falls back to the precise
    // per-obstacle test so one stale hold can never leave the corridor bare
    for (let pass = 0; pass < 2 && placed < want; pass++) {
      for (const l of lanes) {
        if (pass === 0 && this.heldLane[l]) continue;
        if (done.includes(l)) continue;
        const ramp = Math.random() < 0.42;
        const total = (ramp ? RAMP_LEN : 0) + cars * CAR_LEN;
        if (this.laneConflicts(l, z0 - total / 2, total, 0)) continue;
        let zn = z0;
        if (ramp) {
          this.addRamp(l, zn);
          for (let s = 1.2; s < RAMP_LEN - 0.5; s += 1.6) this.addCoin(laneX(l), 0.9 + (TRAIN_TOP * s) / RAMP_LEN, zn - s);
          zn -= RAMP_LEN;
        }
        const len = this.addTrain(l, zn, cars, (pal + placed) % 6, Math.random() < 0.5, 0, freight && Math.random() < 0.85);
        if (ramp) {
          for (let z = zn - 1.5; z > zn - len + 1; z -= 1.9) this.addCoin(laneX(l), TRAIN_TOP + 0.95, z);
          if (Math.random() < 0.5) this.maybePickup(l, zn - len / 2, 0.4, TRAIN_TOP + 0.95);
        }
        maxLen = Math.max(maxLen, total);
        placed++;
        done.push(l);
        if (placed >= want) break;
      }
    }
    if (!placed) return this.rowCoins(z0);
    this.coinLine(free, z0 - 1, z0 - maxLen + 2, 0.9, 2.2);
    if (d > 0.06 && maxLen > 16 && !this.heldLane[free] && !this.laneConflicts(free, z0 - maxLen * 0.5, 6, 0)) {
      const r = Math.random();
      if (r < 0.3) {
        this.addLow(free, z0 - maxLen * 0.5);
        this.coinArc(free, z0 - maxLen * 0.5);
      } else if (r < 0.45) this.addOver(free, z0 - maxLen * 0.5);
    }
    this.safe = free;
    return maxLen + 3;
  }

  /** a long train with a ramp in front of it: the clean, guaranteed way up onto the roofs */
  private rowClimb(z0: number, d: number) {
    const free = openLaneNext(this.safe, 0.6);
    const others = shuffle([0, 1, 2].filter((l) => l !== free));
    const cars = 3 + rnd(3 + Math.round(d * 2));
    const total = RAMP_LEN + cars * CAR_LEN;
    for (const l of others) {
      if (this.heldLane[l] || this.laneConflicts(l, z0 - total / 2, total, 0)) continue;
      this.addRamp(l, z0);
      for (let s = 1.2; s < RAMP_LEN - 0.5; s += 1.6) this.addCoin(laneX(l), 0.9 + (TRAIN_TOP * s) / RAMP_LEN, z0 - s);
      const len = this.addTrain(l, z0 - RAMP_LEN, cars, rnd(6), Math.random() < 0.5, 0, Math.random() < 0.35);
      for (let z = z0 - RAMP_LEN - 1.5; z > z0 - RAMP_LEN - len + 1; z -= 1.9) this.addCoin(laneX(l), TRAIN_TOP + 0.95, z);
      this.maybePickup(l, z0 - RAMP_LEN - len * 0.5, 0.45, TRAIN_TOP + 0.95);
      this.coinLine(free, z0 - 1, z0 - total + 2, 0.9, 2.2);
      this.safe = free;
      // extra clearance so the runner is back on the ground before the next row arrives
      return total + 14;
    }
    return this.rowTrainRequired(z0, d);
  }

  private rowTrain(z0: number, d: number) {
    const free = openLaneNext(this.safe, 0.6);
    const others = [0, 1, 2].filter((l) => l !== free);
    const two = Math.random() < 0.45 + d * 0.45;
    const candidates = this.unholdHazard(two ? others : [others[rnd(2)]], free, z0 - 28, 56);
    if (!candidates.length) return this.rowCoins(z0);
    const pal = rnd(6);
    const freight = Math.random() < 0.42;
    let maxLen = 0;
    for (const l of candidates) {
      const cars = 3 + rnd(3 + Math.round(d * 2));
      const ramp = Math.random() < 0.55;
      // a share of the parked trains roll toward the runner instead (more traffic, same lane layout)
      if (!ramp && Math.random() < 0.3 + d * 0.35) {
        const extra = 6 + rnd(9);
        const mLen = Math.min(cars, 3) * CAR_LEN;
        const zNear = this.moverZ(z0, extra);
        if (!this.laneConflicts(l, zNear - mLen / 2, mLen, extra)) {
          this.addTrain(l, zNear, Math.min(cars, 3), (pal + 1 + rnd(5)) % 6, Math.random() < 0.55, extra, freight && Math.random() < 0.85);
          maxLen = Math.max(maxLen, mLen);
          continue;
        }
      }
      const totalLen = (ramp ? RAMP_LEN : 0) + cars * CAR_LEN;
      if (this.laneConflicts(l, z0 - totalLen / 2, totalLen, 0)) continue;
      let zn = z0;
      let used = 0;
      if (ramp) {
        this.addRamp(l, zn);
        for (let s = 1.2; s < RAMP_LEN - 0.5; s += 1.6) this.addCoin(laneX(l), 0.9 + (TRAIN_TOP * s) / RAMP_LEN, zn - s);
        zn -= RAMP_LEN;
        used += RAMP_LEN;
      }
      const len = this.addTrain(l, zn, cars, ramp ? pal : (pal + 1 + rnd(5)) % 6, Math.random() < 0.55, 0, freight && Math.random() < 0.85);
      used += len;
      if (ramp) {
        for (let z = zn - 1.5; z > zn - len + 1; z -= 1.9) this.addCoin(laneX(l), TRAIN_TOP + 0.95, z);
        if (Math.random() < 0.5) this.maybePickup(l, zn - len / 2, 0.38, TRAIN_TOP + 0.95);
      }
      maxLen = Math.max(maxLen, used);
    }
    if (!maxLen) return this.rowCoins(z0);
    const r = Math.random();
    if (!this.heldLane[free] && !this.laneConflicts(free, z0 - maxLen * 0.5, 6, 0)) {
      if (maxLen > 14 && r < 0.3) {
        this.addLow(free, z0 - maxLen * 0.5);
        this.coinArc(free, z0 - maxLen * 0.5);
      } else if (maxLen > 14 && r < 0.45) {
        this.addOver(free, z0 - maxLen * 0.5);
      } else if (maxLen > 18 && r < 0.55) {
        this.addPit(free, z0 - maxLen * 0.5);
        this.coinArc(free, z0 - maxLen * 0.5, 3);
      }
    }
    this.coinLine(free, z0 - 1, z0 - maxLen + 2, 0.9, 2.2);
    this.safe = free;
    return maxLen + 3;
  }

  /**
   * The wall: all three lanes blocked by trains whose faces line up flush, so there is no gap to
   * thread and no way through on the ground. A ramp sits in the lane the coin trail leads to (one
   * lane change at most), and a jump peaks at ~2.1 m against a 3.3 m roof, so the ONLY way past is
   * up the ramp and over the roofs.
   */
  private rowTrainWall(z0: number) {
    const cars = 4 + rnd(3); // 40-70 m of roof to surf
    const spanLen = RAMP_LEN + cars * CAR_LEN + 8;
    if ([0, 1, 2].some((l) => this.heldLane[l] || this.laneConflicts(l, z0 - spanLen / 2, spanLen, 0))) {
      return this.rowTrainRequired(z0, 0.5);
    }
    // ramp lane: the coin lane, or exactly one lane to the side - never a two-lane dash into a wall
    const rampLane = openLaneNext(this.safe, 0.7);
    const pal = rnd(6);
    const freight = Math.random() < 0.35;
    for (let l = 0; l < 3; l++) {
      let zn = z0;
      if (l === rampLane) {
        this.addRamp(l, zn);
        for (let s = 1.2; s < RAMP_LEN - 0.5; s += 1.6) this.addCoin(laneX(l), 0.9 + (TRAIN_TOP * s) / RAMP_LEN, zn - s);
        zn -= RAMP_LEN;
      }
      const len = this.addTrain(l, zn, cars, (pal + l) % 6, Math.random() < 0.5, 0, freight);
      for (let z = zn - 1.5; z > zn - len + 1; z -= 1.9) this.addCoin(laneX(l), TRAIN_TOP + 0.95, z);
    }
    this.maybePickup(rampLane, z0 - RAMP_LEN - 6, 0.5, TRAIN_TOP + 0.95);
    this.safe = rampLane;
    // the two side walls reach 8 m deeper than the ramp lane, so leave room to land after the roof run
    return RAMP_LEN + cars * CAR_LEN + 16;
  }

  private rowOncoming(z0: number, d: number) {
    const extra = 22;
    const zNear = this.moverZ(z0, extra);
    const { free, others } = this.splitLanes(zNear - CAR_LEN * 1.5, CAR_LEN * 3, extra);
    if (!others.length) return this.rowCoins(z0);
    const two = d > 0.08 && Math.random() < 0.35 + d * 0.3;
    const blocked = two ? others : [pick(others)];
    const pal = rnd(6);
    const freight = Math.random() < 0.4;
    let placed = 0;
    for (const l of blocked) {
      const cars = 2 + rnd(3);
      const len = cars * CAR_LEN;
      if (this.laneConflicts(l, zNear - len / 2, len, extra)) continue;
      this.addTrain(l, zNear, cars, pal, false, extra, freight);
      placed++;
    }
    if (!placed) return this.rowCoins(z0);
    if (!two && Math.random() < 0.55 + d * 0.35) {
      const other = others.find((l) => !blocked.includes(l));
      if (other !== undefined) this.sideHazard(other, z0 - 4 - rnd(6), this.heldLane[free]);
    }
    this.coinLine(free, z0 - 1, z0 - 14, 0.9, 2.2);
    this.safe = free;
    // a closing train only occupies its slot for len·v/(v+extra) metres of travel: keep the next row close
    return 15;
  }

  /** pincer: trains charge down both outer lanes at once while the middle lane asks for a jump or a slide */
  private rowCrossfire(z0: number, d: number) {
    const extra = 16 + rnd(10);
    const cars = 1 + rnd(2);
    const len = cars * CAR_LEN;
    const zNear = this.moverZ(z0 - 4, extra);
    const outerBlocked = [0, 2].some((l) => this.heldLane[l] || this.laneConflicts(l, zNear - len / 2, len, extra));
    if (outerBlocked || this.heldLane[1] || this.laneConflicts(1, z0 - 12, 24, 0)) return this.rowMovers(z0, d, Math.random() < 0.5);
    const pal = rnd(6);
    this.addTrain(0, zNear, cars, pal, Math.random() < 0.5, extra, Math.random() < 0.3);
    this.addTrain(2, zNear, cars, (pal + 3) % 6, Math.random() < 0.5, extra, Math.random() < 0.3);
    const zm = z0 - 6;
    if (Math.random() < 0.6) {
      this.addLow(1, zm);
      this.coinArc(1, zm);
    } else {
      this.addOver(1, zm);
      this.coinLine(1, zm + 3, zm - 3, 0.6, 1.3);
    }
    if (d > 0.3 && Math.random() < 0.5) {
      const z2 = zm - Math.max(11, this.speed * 0.55);
      this.addLow(1, z2);
      this.coinArc(1, z2);
    }
    this.coinLine(1, z0, zm + 4, 0.9, 2.2);
    this.safe = 1;
    return 26;
  }

  /** fast "express" or slow "crawler" trains driving at the runner, each lane with its own speed */
  private rowMovers(z0: number, d: number, fast: boolean) {
    const free = openLaneNext(this.safe, 0.6);
    const others = [0, 1, 2].filter((l) => l !== free);
    const two = d > 0.02 && Math.random() < 0.58;
    const blocked = two ? others : [others[rnd(2)]];
    const pal = rnd(6);
    const freight = Math.random() < 0.4;
    let placed = 0;
    for (const cand of blocked) {
      const extra = fast ? 30 + rnd(10) : 7 + rnd(4);
      const cars = 2 + rnd(fast ? 2 : 3);
      const len = cars * CAR_LEN;
      const zNear = this.moverZ(z0 - rnd(12), extra);
      let l: number | undefined = cand;
      if (this.heldLane[l] || this.laneConflicts(l, zNear - len / 2, len, extra)) {
        l = [0, 1, 2].find((x) => x !== free && !this.heldLane[x] && !this.laneConflicts(x, zNear - len / 2, len, extra));
      }
      if (l === undefined) continue;
      this.addTrain(l, zNear, cars, pal, Math.random() < 0.5, extra, freight);
      placed++;
    }
    if (!placed) return this.rowCoins(z0);
    if (placed < 2 && Math.random() < 0.5 + d * 0.35) {
      const other = others.find((l) => !this.obstacles.some((o) => o.lane === l && o.extra > 0 && o.arrive !== undefined && Math.abs((o.arrive ?? 0) - (this.distance - z0)) < 25));
      if (other !== undefined) this.sideHazard(other, z0 - 4 - rnd(6), this.heldLane[free]);
    }
    this.coinLine(free, z0 - 1, z0 - 16, 0.9, 2.2);
    if (Math.random() < 0.3) this.maybePickup(free, z0 - 12, 0.4);
    this.safe = free;
    return fast ? 15 : 18;
  }

  /** rolling barrels: jump them */
  private rowBarrels(z0: number, d: number) {
    const extra = 13;
    const { free, others } = this.splitLanes(this.moverZ(z0 - 10, extra), 20, extra);
    if (!others.length) return this.rowCoins(z0);
    const lanes = d > 0.15 && Math.random() < 0.5 ? others : [pick(others)];
    let placed = 0;
    for (const l of lanes) {
      const n = 1 + rnd(2);
      for (let i = 0; i < n; i++) {
        const z = this.moverZ(z0 - 2 - i * 9, extra);
        if (this.laneConflicts(l, z, 1.3, extra)) break;
        this.addObstacle("low", l, z, 1.3, 0.62, "barrel", () => makeBarrel(), extra, 0, 7);
        placed++;
      }
    }
    if (!placed) return this.rowCoins(z0);
    this.coinLine(free, z0, z0 - 16, 0.9, 2.1);
    this.safe = free;
    return 20;
  }

  /** railway crossing: all three arms open and close together, hop over a closed arm or wait for it to rise */
  private rowGate(z0: number) {
    const ph = Math.random() * 3;
    for (let l = 0; l < 3; l++) {
      const o = this.addObstacle("low", l, z0 - 2, 0.9, 1.3, "gate", () => makeGate(), 0, 0, 8);
      o.phase = ph;
    }
    for (let l = 0; l < 3; l++) this.coinArc(l, z0 - 2, 3);
    return 9;
  }

  /** maintenance trolley that sweeps across the lanes */
  private rowSweeper(z0: number) {
    const o = this.addObstacle("low", 1, z0 - 3, 2.4, 0.9, "sweeper", () => makeSweeper(), 0, 0, 9);
    o.phase = Math.random() * 6;
    for (let l = 0; l < 3; l++) this.coinLine(l, z0 + 1, z0 - 8, 0.9, 2.4);
    return 12;
  }

  private rowCombo(z0: number) {
    const kinds = [0, 1, 2].map(() => rnd(3));
    for (let l = 0; l < 3; l++) if (this.heldLane[l] || this.laneConflicts(l, z0 - 2, 4, 0)) kinds[l] = 0; // never park a hazard in a mover corridor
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
    const n = 2 + rnd(2);
    const dz = Math.max(16, Math.max(this.speed, 22) * 0.95);
    const span = (n - 1) * dz + 4;
    const cand = this.pickLanes(1, z0 - span / 2, span, 0);
    if (!cand.length) return this.rowCoins(z0);
    const lane = cand[0];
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

  private rowBlock(z0: number, d: number) {
    const b = this.biomeAt(z0);
    const free = clamp(this.safe + rnd(3) - 1, 0, 2);
    const others = [0, 1, 2].filter((l) => l !== free);
    const two = Math.random() < 0.3 + d * 0.3;
    const blocked = this.unholdHazard(two ? others : [pick(others)], free, z0 - 6, 12);
    if (!blocked.length) return this.rowCoins(z0);
    let maxLen = 0;
    for (const l of blocked) {
      const v = pick(b.blocks);
      const def = BLOCK_DEFS[v];
      if (this.laneConflicts(l, z0 - 1 - def.len / 2, def.len, 0)) continue;
      this.addBlock(l, z0 - 1, v);
      if (Math.random() < 0.6) this.coinLine(l, z0 - 1, z0 - def.len, def.h + 0.9, 1.5);
      maxLen = Math.max(maxLen, def.len);
    }
    if (!maxLen) return this.rowCoins(z0);
    this.coinLine(free, z0, z0 - maxLen - 3, 0.9, 2.1);
    this.safe = free;
    return maxLen + 5;
  }

  private rowPit(z0: number, d: number) {
    const count = 1 + (Math.random() < 0.3 + d * 0.3 ? 1 : 0);
    const lanes = this.unholdHazard(shuffle([0, 1, 2]).slice(0, count), this.safe, z0 - 3, 6);
    if (!lanes.length) return this.rowCoins(z0);
    for (const l of lanes) {
      this.addPit(l, z0 - 3);
      this.coinArc(l, z0 - 3, 3.4);
    }
    const free = [0, 1, 2].find((l) => !lanes.includes(l)) ?? this.safe;
    this.coinLine(free, z0, z0 - 7, 0.9);
    if (Math.random() < 0.25) this.maybePickup(free, z0 - 3, 0.5);
    this.safe = free;
    return 9;
  }

  private rowLaser(z0: number, d: number) {
    const count = 1 + (Math.random() < 0.3 + d * 0.3 ? 1 : 0);
    const lanes = this.unholdHazard(shuffle([0, 1, 2]).slice(0, count), this.safe, z0 - 2, 2);
    if (!lanes.length) return this.rowCoins(z0);
    for (const l of lanes) {
      this.addLaser(l, z0 - 2, Math.random() < 0.5);
      this.coinLine(l, z0 + 1, z0 - 5, 0.9, 2.2);
    }
    const free = [0, 1, 2].find((l) => !lanes.includes(l)) ?? this.safe;
    this.coinLine(free, z0, z0 - 6, 0.9);
    this.safe = free;
    return 7;
  }

  private rowSwing(z0: number) {
    this.addObstacle("swing", 1, z0 - 3, 1.6, 6, "swing", () => this.props.makeSwing());
    this.coinLine(rnd(3), z0 + 2, z0 - 8, 0.9, 2.2);
    return 11;
  }

  private rowVent(z0: number, d: number) {
    const count = 1 + (Math.random() < 0.3 + d * 0.3 ? 1 : 0);
    const lanes = this.unholdHazard(shuffle([0, 1, 2]).slice(0, count), this.safe, z0 - 2, 2);
    if (!lanes.length) return this.rowCoins(z0);
    for (const l of lanes) {
      this.addObstacle("vent", l, z0 - 2, 1.5, 1.1, "vent", () => this.props.makeVent());
      this.coinArc(l, z0 - 2, 3);
    }
    const free = [0, 1, 2].find((l) => !lanes.includes(l)) ?? this.safe;
    this.coinLine(free, z0, z0 - 6, 0.9);
    this.safe = free;
    return 7;
  }

  private rowDrop(z0: number) {
    const cand = this.pickLanes(1, z0 - 5, 8);
    if (!cand.length) return this.rowCoins(z0);
    const lane = cand[0];
    const r = Math.random();
    let o: Obstacle;
    if (r < 0.35) o = this.addObstacle("block", lane, z0 - 3, METEOR_LEN, 1.15, "skyMet", () => makeMeteor(), 0, METEOR_H, 41);
    else if (r < 0.65) o = this.addObstacle("block", lane, z0 - 3, GIRDER_LEN, 1.15, "skyGird", () => makeSteelGirder(), 0, GIRDER_H, 43);
    else o = this.addBlock(lane, z0 - 2, pick(this.biomeAt(z0).blocks));
    this.armDrop(o, 25);
    for (let l = 0; l < 3; l++) if (l !== lane) this.coinLine(l, z0, z0 - 12, 0.9, 2);
    return 14;
  }

  /** busy station layout: stationary ramp-climb trains paired with a staggered train or oncoming express */
  private rowStation(z0: number, d: number) {
    const free = openLaneNext(this.safe, 0.6);
    const others = [0, 1, 2].filter((l) => l !== free);
    const pal = rnd(6);
    let span = 0;
    const l0 = others[0];
    if (!this.heldLane[l0] && !this.laneConflicts(l0, z0 - 18, 34, 0)) {
      this.addRamp(l0, z0);
      for (let s = 1.2; s < RAMP_LEN - 0.5; s += 1.6) this.addCoin(laneX(l0), 0.9 + (TRAIN_TOP * s) / RAMP_LEN, z0 - s);
      const len = this.addTrain(l0, z0 - RAMP_LEN, 2, pal, true, 0, false, Math.random() < 0.45 ? "bullet" : undefined);
      for (let z = z0 - RAMP_LEN - 1.5; z > z0 - RAMP_LEN - len + 1; z -= 1.9) this.addCoin(laneX(l0), TRAIN_TOP + 0.95, z);
      span = Math.max(span, RAMP_LEN + len);
    }
    const l1 = others[1];
    if (l1 !== undefined) {
      const moving = d > 0.05 && Math.random() < 0.55;
      const extra = moving ? 22 + rnd(12) : 0;
      const cars = 2 + rnd(2);
      const len = cars * CAR_LEN;
      const zNear = moving ? this.moverZ(z0 - 6, extra) : z0 - 4;
      if (!this.heldLane[l1] && !this.laneConflicts(l1, zNear - len / 2, len, extra)) {
        this.addTrain(l1, zNear, cars, (pal + 2) % 6, false, extra, !moving && Math.random() < 0.5, moving ? "bullet" : undefined);
        span = Math.max(span, (moving ? 14 : 4) + len);
      }
    }
    if (!span) return this.rowCoins(z0);
    this.coinLine(free, z0 - 1, z0 - span + 2, 0.9, 2.2);
    if (Math.random() < 0.35) this.maybePickup(free, z0 - span * 0.5, 0.5);
    this.safe = free;
    return span + 4;
  }

  /** spinning track sawblades: stationary on lanes or sweeping across the rails */
  private rowSaw(z0: number, d: number) {
    const canSweep = !this.heldLane.some(Boolean) && ![0, 1, 2].some((l) => this.laneConflicts(l, z0 - 4, 8, 0));
    if (canSweep && Math.random() < 0.38) {
      const o = this.addObstacle("saw", 1, z0 - 3, 1.8, 1.05, "sawSweep", () => makeTrackSaw(true), 0, 0, 2);
      o.phase = Math.random() * 6;
      for (let l = 0; l < 3; l++) this.coinArc(l, z0 - 3, 3.2);
      return 11;
    }
    const count = 1 + (Math.random() < 0.35 + d * 0.3 ? 1 : 0);
    const lanes = this.unholdHazard(shuffle([0, 1, 2]).slice(0, count), this.safe, z0 - 3, 3);
    if (!lanes.length) return this.rowCoins(z0);
    for (const l of lanes) {
      this.addObstacle("saw", l, z0 - 2.5, 1.6, 0.95, "saw", () => makeTrackSaw(false), 0, 0, 0);
      this.coinArc(l, z0 - 2.5, 3);
    }
    const free = [0, 1, 2].find((l) => !lanes.includes(l)) ?? this.safe;
    this.coinLine(free, z0, z0 - 6, 0.9);
    this.safe = free;
    return 9;
  }

  /** explosive rail mines / hazard canisters: lethal detonation on direct impact */
  private rowBomb(z0: number, d: number) {
    const count = 1 + (Math.random() < 0.35 + d * 0.35 ? 1 : 0);
    const lanes = this.unholdHazard(shuffle([0, 1, 2]).slice(0, count), this.safe, z0 - 2.5, 2.5);
    if (!lanes.length) return this.rowCoins(z0);
    for (const l of lanes) {
      const o = this.addObstacle("bomb", l, z0 - 2.5, 1.4, 0.95, "bomb", () => makeMineBomb(), 0, 0, 0);
      o.phase = Math.random() * 6;
    }
    const free = [0, 1, 2].find((l) => !lanes.includes(l)) ?? this.safe;
    this.coinLine(free, z0, z0 - 7, 0.9, 2.0);
    this.safe = free;
    return 8;
  }

  /** hovering security drones: ankle-height (jump) or chest-height (slide under) */
  private rowDrone(z0: number, d: number) {
    const count = 1 + (Math.random() < 0.35 + d * 0.35 ? 1 : 0);
    const lanes = this.unholdHazard(shuffle([0, 1, 2]).slice(0, count), this.safe, z0 - 2.5, 2.5);
    if (!lanes.length) return this.rowCoins(z0);
    for (const l of lanes) {
      const high = Math.random() < 0.5;
      const o = this.addObstacle("drone", l, z0 - 2.5, 1.3, 1.0, `drone${high ? 1 : 0}`, () => makePatrolDrone(high), 0, 0, high ? 1 : 0);
      o.phase = Math.random() * 6;
      if (high) this.coinLine(l, z0 - 0.5, z0 - 4.5, 0.55, 1.4);
      else this.coinArc(l, z0 - 2.5, 3);
    }
    const free = [0, 1, 2].find((l) => !lanes.includes(l)) ?? this.safe;
    this.coinLine(free, z0, z0 - 7, 0.9);
    this.safe = free;
    return 8;
  }

  /** timed hydraulic crusher presses slamming onto the track */
  private rowPress(z0: number, d: number) {
    const count = 1 + (Math.random() < 0.3 + d * 0.3 ? 1 : 0);
    const lanes = this.unholdHazard(shuffle([0, 1, 2]).slice(0, count), this.safe, z0 - 2.5, 2.5);
    if (!lanes.length) return this.rowCoins(z0);
    for (const l of lanes) {
      const o = this.addObstacle("press", l, z0 - 2.5, 1.5, 1.15, "press", () => makeHydraulicPress());
      o.phase = Math.random() * 2.6;
    }
    const free = [0, 1, 2].find((l) => !lanes.includes(l)) ?? this.safe;
    this.coinLine(free, z0, z0 - 7, 0.9);
    this.safe = free;
    return 8;
  }

  /** high-voltage electric arc barriers (low jump or high slide) */
  private rowArc(z0: number, d: number) {
    const count = 1 + (Math.random() < 0.3 + d * 0.3 ? 1 : 0);
    const lanes = this.unholdHazard(shuffle([0, 1, 2]).slice(0, count), this.safe, z0 - 2, 2);
    if (!lanes.length) return this.rowCoins(z0);
    for (const l of lanes) {
      const high = Math.random() < 0.5;
      const o = this.addObstacle("arc", l, z0 - 2, 0.9, 1.25, `arc${high ? 1 : 0}`, () => makeTeslaArc(high), 0, 0, high ? 1 : 0);
      o.phase = Math.random() * 6;
      if (high) this.coinLine(l, z0 - 0.2, z0 - 3.8, 0.55, 1.3);
      else this.coinArc(l, z0 - 2, 3);
    }
    const free = [0, 1, 2].find((l) => !lanes.includes(l)) ?? this.safe;
    this.coinLine(free, z0, z0 - 6, 0.9);
    this.safe = free;
    return 7;
  }

  private rowPortal(z0: number) {
    const open = this.openLanes(z0 - 8, 28);
    if (!open.length) {
      // retry portal once a lane clears instead of placing it in front of an oncoming train
      this.lastPortalDist = this.distance - z0 - PORTAL_EVERY + 60;
      return this.rowCoins(z0);
    }
    const lane = open.includes(this.safe) ? this.safe : pick(open);
    const o = this.addObstacle("portal", lane, z0 - 2, 1.4, 1.4, "portal", () => this.props.makePortal());
    o.hit = false;
    const others = this.unholdHazard([0, 1, 2].filter((l) => l !== lane), lane, z0 - 10, 26);
    const pal = rnd(6);
    if (others[0] !== undefined && !this.laneConflicts(others[0], z0 + 4 - CAR_LEN, 2 * CAR_LEN, 0)) {
      this.addTrain(others[0], z0 + 4, 2, pal, true, 0, Math.random() < 0.5);
    }
    if (others[1] !== undefined && !this.laneConflicts(others[1], z0 - 4, 8, 0)) {
      this.addBlock(others[1], z0 - 1, pick([0, 1, 2]));
    }
    this.coinLine(lane, z0 + 12, z0 - 1, 0.9, 1.8);
    // the alert fires when the portal is about to enter view (updateObstacleLogic), not here at spawn depth
    this.safe = lane;
    return 20;
  }

  private rowTunnel(z0: number, b: BiomeInfo) {
    const len = pick([60, 80, 100]);
    const v = b.tunnel;
    const o = this.addObstacle("tunnel", 1, z0 - 2 - len / 2, len, 0, `tun${len}|${v}`, () => this.props.makeTunnel(len, v));
    o.mesh.position.x = 0;
    this.tunnelEnd = z0 - 2 - len;
    this.coinLine(rnd(3), z0, z0 - 8, 0.9);
    return 8;
  }

  /** buses, cargo containers, bulldozers & culvert pipes */
  private rowVehicles(z0: number, d: number) {
    const free = clamp(this.safe + rnd(3) - 1, 0, 2);
    const others = [0, 1, 2].filter((l) => l !== free);
    const two = Math.random() < 0.4 + d * 0.3;
    const blocked = this.unholdHazard(two ? others : [pick(others)], free, z0 - 8, Math.max(BUS_LEN, BOX_LEN));
    if (!blocked.length) return this.rowCoins(z0);
    let maxLen = 0;
    for (const l of blocked) {
      const r = Math.random();
      const v = rnd(5);
      let len: number, h: number, key: string, mk: () => THREE.Group;
      let climbable = false;
      if (r < 0.34) {
        len = BUS_LEN; h = BUS_H; key = `bus${v % 4}`; mk = () => makeBus(v);
      } else if (r < 0.64) {
        len = BOX_LEN; h = BOX_H; key = `box${v}`; mk = () => makeContainer(v); climbable = true;
      } else if (r < 0.84) {
        len = DOZER_LEN; h = DOZER_H; key = "dozer"; mk = () => makeDozer(); climbable = true;
      } else {
        len = PIPES_LEN; h = PIPES_H; key = "pipes"; mk = () => makePipeStack(); climbable = true;
      }
      if (this.laneConflicts(l, z0 - 1 - len / 2, len, 0)) continue;
      this.addObstacle("block", l, z0 - 1 - len / 2, len, 1.15, key, mk, 0, h);
      if (climbable && Math.random() < 0.7) this.coinLine(l, z0 - 1, z0 - len, h + 0.9, 1.6);
      maxLen = Math.max(maxLen, len + 1);
    }
    if (!maxLen) return this.rowCoins(z0);
    this.coinLine(free, z0, z0 - maxLen - 3, 0.9, 2.1);
    this.safe = free;
    return maxLen + 5;
  }

  private rowCrates(z0: number, d: number) {
    const count = 1 + rnd(d > 0.3 ? 3 : 2);
    const lanes = this.unholdHazard(shuffle([0, 1, 2]).slice(0, count), this.safe, z0 - 2, 2);
    if (!lanes.length) return this.rowCoins(z0);
    for (const l of lanes) {
      this.addObstacle("low", l, z0 - 2, 1.1, 1.2, "crates", () => makeCrates());
      this.coinArc(l, z0 - 2);
    }
    const free = [0, 1, 2].filter((l) => !lanes.includes(l));
    if (free.length) this.coinLine(free[0], z0, z0 - 5, 0.9);
    return 7;
  }

  /** concrete barriers in a zig-zag chicane */
  private rowJersey(z0: number, d: number) {
    const a0 = shuffle([0, 1, 2]).slice(0, 2);
    const a = this.unholdHazard(a0, [0, 1, 2].find((l) => !a0.includes(l))!, z0 - 2, 2);
    const b0 = shuffle([0, 1, 2]).slice(0, d > 0.2 ? 2 : 1);
    const b = this.unholdHazard(b0, [0, 1, 2].find((l) => !b0.includes(l))!, z0 - 12, 2);
    if (!a.length && !b.length) return this.rowCoins(z0);
    for (const l of a) this.addObstacle("low", l, z0 - 2, 0.8, 1.2, "jersey", () => makeJersey());
    for (const l of b) this.addObstacle("low", l, z0 - 12, 0.8, 1.2, "jersey", () => makeJersey());
    const fa = [0, 1, 2].find((l) => !a.includes(l)) ?? this.safe;
    this.coinLine(fa, z0, z0 - 6, 0.9, 2);
    const fb = [0, 1, 2].filter((l) => !b.includes(l));
    if (fb.length) this.coinLine(fb[rnd(fb.length)], z0 - 8, z0 - 16, 0.9, 2);
    return 17;
  }

  /** overhead gantry beams & neon arches: slide under */
  private rowBeam(z0: number, d: number) {
    const count = 1 + rnd(d > 0.3 ? 3 : 2);
    const lanes = this.unholdHazard(shuffle([0, 1, 2]).slice(0, count), this.safe, z0 - 2, 2);
    if (!lanes.length) return this.rowCoins(z0);
    const b = this.biomeAt(z0);
    for (const l of lanes) {
      const neon = b.isRiftDim || b.id === "neon" || b.id === "sky" || Math.random() < 0.3;
      this.addObstacle("over", l, z0 - 2, 0.7, 1.3, neon ? "neonArch" : "beam", () => (neon ? makeNeonArch() : makeBeam()));
      this.coinLine(l, z0 - 0.2, z0 - 4.2, 0.6, 1.3);
    }
    return 7;
  }

  /** rail trolleys rolling toward you */
  private rowHandcar(z0: number, d: number) {
    const free = clamp(this.safe + rnd(3) - 1, 0, 2);
    const others = [0, 1, 2].filter((l) => l !== free);
    const blocked = Math.random() < 0.4 + d * 0.3 ? others : [pick(others)];
    let placed = 0;
    for (const cand of blocked) {
      const extra = 9 + rnd(5);
      const n = 1 + rnd(2);
      const l = !this.heldLane[cand] && !this.laneConflicts(cand, this.moverZ(z0 - 8, extra), 16, extra)
        ? cand
        : [0, 1, 2].find((x) => x !== free && !this.heldLane[x] && !this.laneConflicts(x, this.moverZ(z0 - 8, extra), 16, extra));
      if (l === undefined) continue;
      for (let i = 0; i < n; i++) {
        const zs = this.moverZ(z0 - 2 - i * 11 - rnd(6), extra);
        if (this.laneConflicts(l, zs, 2.2, extra)) break;
        this.addObstacle("low", l, zs, 2.2, 0.95, "handcar", () => makeHandcar(), extra, 0, 20);
        placed++;
      }
    }
    if (!placed) return this.rowCoins(z0);
    this.coinLine(free, z0, z0 - 18, 0.9, 2.1);
    this.safe = free;
    return 21;
  }

  /** rockslide: a wave of boulders tumbles across multiple lanes at staggered speeds */
  private rowRockslide(z0: number, d: number) {
    const { free, others } = this.splitLanes(z0 - 18, 36, 15);
    if (!others.length) return this.rowCoins(z0);
    const lanes = d > 0.15 || Math.random() < 0.5 ? others : [pick(others)];
    let span = 0;
    for (const l of lanes) {
      const n = 2 + rnd(2 + Math.round(d * 2));
      const extra = 10 + rnd(10); // consistent speed per lane so boulders never overtake each other
      let delta = 2 + rnd(4);
      for (let i = 0; i < n; i++) {
        const z = this.moverZ(z0 - delta, extra);
        if (this.laneConflicts(l, z, 2.1, extra)) break;
        const o = this.addObstacle("block", l, z, 2.1, 1.0, "boulder", () => makeBoulder(), extra, 99, 35);
        o.phase = Math.random() * 6;
        span = Math.max(span, delta + 3);
        delta += 8 + rnd(10);
      }
    }
    if (!span) return this.rowCoins(z0);
    this.coinLine(free, z0, z0 - span - 6, 0.9, 2.0);
    if (Math.random() < 0.35) this.maybePickup(free, z0 - span * 0.5, 0.5);
    this.safe = free;
    return span + 6;
  }

  /** geyser: timed steam vents that erupt periodically, blocking the lane when active */
  private rowGeyser(z0: number, d: number) {
    const count = 1 + rnd(d > 0.2 ? 3 : 2);
    const lanes = this.unholdHazard(shuffle([0, 1, 2]).slice(0, count), this.safe, z0 - 2, 2);
    if (!lanes.length) return this.rowCoins(z0);
    for (const l of lanes) {
      const o = this.addObstacle("vent", l, z0 - 2, 1.5, 1.1, "vent", () => this.props.makeVent());
      o.phase = Math.random() * 3;
      this.coinArc(l, z0 - 2, 3);
    }
    const free = [0, 1, 2].find((l) => !lanes.includes(l)) ?? this.safe;
    this.coinLine(free, z0, z0 - 8, 0.9);
    this.safe = free;
    return 9;
  }

  /** rolling freight cars: individual train cars rolling toward the player cleanly spaced per lane */
  private rowFreightRoll(z0: number, d: number) {
    const { free, others } = this.splitLanes(z0 - 28, 56, 20);
    if (!others.length) return this.rowCoins(z0);
    const blocked = Math.random() < 0.5 + d * 0.3 ? others : [pick(others)];
    let span = 0;
    for (const l of blocked) {
      const n = 1 + rnd(2);
      const extra = 12 + rnd(18); // one speed per lane so rear freight cars never ram front cars
      let delta = 3 + rnd(5);
      for (let i = 0; i < n; i++) {
        const cars = 1;
        const pal = rnd(6);
        const zNear = this.moverZ(z0 - delta, extra);
        if (this.laneConflicts(l, zNear - CAR_LEN / 2, CAR_LEN, extra)) break;
        this.addTrain(l, zNear, cars, pal, Math.random() < 0.5, extra, Math.random() < 0.6);
        span = Math.max(span, delta + CAR_LEN);
        delta += CAR_LEN + 14 + rnd(12);
      }
    }
    if (!span) return this.rowCoins(z0);
    this.coinLine(free, z0 - 1, z0 - span + 4, 0.9, 2.2);
    if (Math.random() < 0.3) this.maybePickup(free, z0 - span * 0.4, 0.45);
    this.safe = free;
    return span + 4;
  }

  /** rail-yard mix: every lane gets crates, a beam, a barrier or stays open */
  private rowYard(z0: number) {
    const kinds = [0, 1, 2].map(() => rnd(4));
    for (let l = 0; l < 3; l++) if (this.heldLane[l] || this.laneConflicts(l, z0 - 2, 4, 0)) kinds[l] = 0; // never park a hazard in a mover corridor
    if (kinds.every((k) => k !== 0)) kinds[rnd(3)] = 0;
    for (let l = 0; l < 3; l++) {
      const k = kinds[l];
      if (k === 1) {
        this.addObstacle("low", l, z0 - 2, 1.1, 1.2, "crates", () => makeCrates());
        this.coinArc(l, z0 - 2);
      } else if (k === 2) {
        this.addObstacle("over", l, z0 - 2, 0.7, 1.3, "beam", () => makeBeam());
      } else if (k === 3) {
        this.addObstacle("low", l, z0 - 2, 0.8, 1.2, "jersey", () => makeJersey());
        this.coinArc(l, z0 - 2);
      } else this.coinLine(l, z0, z0 - 7, 0.9);
    }
    return 9;
  }

  private rowAir(z0: number) {
    const n = 16;
    for (let i = 0; i < n; i++) {
      const lane = 1 + Math.round(Math.sin(i * 0.45 + this.rows) * 1.0);
      this.addCoin(laneX(clamp(lane, 0, 2)), 6.2 + Math.sin(i * 0.7) * 0.3, z0 - i * 2);
    }
    // power tokens float in the flight lanes too
    if (Math.random() < 0.65) {
      const lane = clamp(1 + Math.round(Math.sin(9 * 0.45 + this.rows)), 0, 2);
      this.airPickupAt(laneX(lane), 6.2, z0 - 18);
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

  // sky-dive rings: coins laid along the exact descent path
  private diveY(t: number) {
    if (t < T_UP + T_DIVE) return DIVE_ALT - (DIVE_ALT - CHUTE_ALT) * ((t - T_UP) / T_DIVE);
    return CHUTE_ALT - CHUTE_FALL * (t - T_UP - T_DIVE);
  }

  /**
   * Lays dive coins for the path window (fromT, toT]. Called incrementally from
   * updateSky so the whole 5x-longer flight never needs more coins alive than
   * the pool holds: coins scroll with the world, and the path is time-based,
   * so a window laid `t` seconds ahead stays on the flight line as it scrolls.
   */
  private layDiveCoins(fromT: number, toT: number) {
    for (let t = fromT; t <= toT; t += 0.4) {
      const lane = clamp(1 + Math.round(Math.sin(this.diveIdx * 0.6) * 1.0), 0, 2);
      const x = laneX(lane);
      const y = this.diveY(t) + 0.9;
      const z = -DIVE_SPEED * (t - this.skyT);
      if (this.diveIdx % 4 === 0) {
        const rid = this.nextRingId++;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * TAU;
          this.addCoin(x + Math.cos(a) * 1.0, y + Math.sin(a) * 1.0, z, true, rid);
        }
      } else this.addCoin(x, y, z, true, 0);
      // power tokens ride the flight path too
      if (this.diveIdx % 12 === 6 && t > 1.6) this.airPickupAt(x, this.diveY(t) + 1.5, z);
      this.diveIdx++;
    }
    this.diveLaid = toT;
  }

  // ===================================================================== gameplay update
  private flowAdd(a: number) {
    this.flowFill += a * this.mods.flow;
    this.flowT = 0;
    while (this.flowFill >= 1 && this.flowLvl < 8) {
      this.flowFill -= 1;
      this.flowLvl++;
      this.stats.flowMax = Math.max(this.stats.flowMax, this.flowLvl);
      this.toast({ text: `FLOW x${this.flowLvl}`, sub: "Keep it going!", color: "#7dff6a" });
      audio.powerup();
    }
    if (this.flowLvl >= 8) this.flowFill = Math.min(this.flowFill, 1);
  }

  private flowBreak() {
    this.flowLvl = 1;
    this.flowFill = 0;
  }

  private scoreMult() {
    let m = (this.power.x2 > 0 ? 2 : 1) * (1 + (this.flowLvl - 1) * 0.25) * this.mods.score;
    if (this.tod.night > 0.5) m *= this.mods.night;
    if (this.power.hover > 0) m *= this.hoverDef.score;
    if (this.onRoof) m *= 1.3 * this.mods.surfer;
    if (this.power.rift > 0) m *= 1.5;
    return m;
  }

  private updatePlaying(dt: number) {
    const p = this.player;
    this.runTime += dt;
    if (this.reviveRamp < 1) this.reviveRamp = Math.min(1, this.reviveRamp + dt / 1.2);
    // speed builds naturally with every obstacle the runner clears
    // speed builds with every obstacle cleared, but never lags behind the distance curve
    // (sparse stretches used to keep runs crawling at ~15 m/s for minutes)
    const kPass = 1 - Math.exp(-this.passedCount / 130);
    const kDist = 1 - Math.exp(-this.distance / SPEED_DIST);
    const target = BASE_SPEED + (MAX_SPEED - BASE_SPEED) * Math.max(kPass, kDist);
    this.baseSp += (target - this.baseSp) * (1 - Math.exp(-1.6 * dt));
    const ramp = Math.min(1, this.runTime / 1.6);
    let speed = (this.tut ? 9 : this.baseSp) * (0.25 + 0.75 * ramp * ramp) * (0.4 + 0.6 * this.reviveRamp);
    if (this.headT > 0) {
      speed *= 1.3;
      this.headT -= dt;
    }
    if (this.power.rift > 0) speed *= 1.08;
    if (this.skyMode > 0) speed = Math.max(speed, DIVE_SPEED);
    if (this.slowT > 0) {
      speed *= 0.5 + 0.5 * (1 - this.slowT / 0.45);
      this.slowT -= dt;
    }
    this.speed = speed;
    const dz = speed * dt;
    this.distance += dz;
    const mult = this.scoreMult();
    this.scoreF += dz * mult * 0.6;

    // timers (pause hoverboard decay while sky-diving or on a jetpack)
    for (const k of ["magnet", "jet", "x2", "boots", "hover", "drill", "rift"] as const) {
      if (k === "hover" && (this.skyMode > 0 || this.power.jet > 0)) continue;
      if (this.power[k] > 0) {
        this.power[k] -= dt;
        if (this.power[k] <= 0) {
          this.power[k] = 0;
          audio.powerEnd();
          this.onPowerEnd(k);
        }
      }
    }
    if (this.power.chute > 0 && this.skyMode !== 2) {
      this.power.chute -= dt;
      if (this.power.chute <= 0) this.power.chute = 0;
    }
    if (this.god) this.inv = Math.max(this.inv, 5);
    if (this.inv > 0) this.inv -= dt;
    if (this.stumbleT > 0) this.stumbleT -= dt;
    if (this.stumbleAnim > 0) this.stumbleAnim -= dt;
    if (this.edgeCooldown > 0) this.edgeCooldown -= dt;
    if (this.chaserIntroT > 0) this.chaserIntroT -= dt;
    if (this.edgeBump !== 0 || this.edgeBumpV !== 0) {
      this.edgeBump += this.edgeBumpV * dt;
      this.edgeBumpV += (-this.edgeBump * 95 - this.edgeBumpV * 14) * dt;
      if (Math.abs(this.edgeBump) < 0.005 && Math.abs(this.edgeBumpV) < 0.05) {
        this.edgeBump = 0;
        this.edgeBumpV = 0;
      }
    }
    if (this.streakT > 0) {
      this.streakT -= dt;
      if (this.streakT <= 0) this.streak = 0;
    }
    if (this.nearT > 0) {
      this.nearT -= dt;
      if (this.nearT <= 0) this.nearChain = 0;
    }
    if (p.jumpBuf > 0) p.jumpBuf -= dt;
    if (this.toastT > 0) this.toastT -= dt;

    // flow decay
    this.flowT += dt;
    if (this.flowT > 3.5 && this.flowLvl + this.flowFill > 1) {
      this.flowFill -= dt * 0.1;
      if (this.flowFill < 0) {
        if (this.flowLvl > 1) {
          this.flowLvl--;
          this.flowFill = 0.7;
        } else this.flowFill = 0;
      }
    }

    this.scroll(dz, dt);

    // spawn
    while (this.cursor > SPAWN_Z) {
      const d = clamp(this.distance / DIFF_DIST, 0, 1);
      const gap = this.tut ? 14 : this.rowGap(speed, d);
      const z0 = this.cursor - gap;
      // lanes a moving train is still sweeping when this row arrives stay clear of parked hazards
      const x0 = this.distance - z0;
      for (let l = 0; l < 3; l++) this.heldLane[l] = this.laneHolds[l].some(([a, b]) => b > x0 && a < x0 + 30);
      // keep the band between rows alive: coins + (later on) a lone jumpable hazard
      if (!this.tut) this.fillGap(this.cursor, gap, d);
      // guaranteed power-up cadence so magnets / boots / keys show up on every run
      if (!this.tut && this.distance - this.lastPickupDist > PICKUP_EVERY / this.mods.luck) {
        this.lastPickupDist = this.distance;
        this.maybePickup(this.safe, this.cursor - 3, 1);
      }
      this.lastRowType = "special";
      const len = this.tut ? this.spawnTutorialRow(z0) : this.spawnRow(z0);
      this.rowMeters[this.lastRowType] = (this.rowMeters[this.lastRowType] ?? 0) + len + gap;
      this.cursor = z0 - len;
    }

    // sky dive sequencing
    if (this.skyMode > 0) this.updateSky(dt);

    // lane smoothing
    const tx = laneX(p.lane);
    p.x += (tx - p.x) * (1 - Math.exp(-17 * dt));
    if (Math.abs(tx - p.x) < 0.002) p.x = tx;
    p.tilt += (clamp((tx - p.x) / LANE_W, -1, 1) - p.tilt) * (1 - Math.exp(-14 * dt));

    // vertical
    const flying = this.power.jet > 0;
    const sky1 = this.skyMode === 1;
    const ph = p.rolling > 0 ? 0.8 : 1.7;
    this.onRoof = false;
    const ground = flying || sky1 ? 0 : this.resolveCollisions(dt);
    if (flying) {
      p.y += (5.2 - p.y) * (1 - Math.exp(-3.2 * dt));
      p.vy = 0;
      p.grounded = false;
      p.rolling = 0;
    } else if (sky1) {
      p.vy = 0;
      p.grounded = false;
      p.rolling = 0;
    } else {
      const rift = this.power.rift > 0;
      let g = this.power.boots > 0 ? 38 : 36;
      if (rift) g = 20;
      p.vy -= g * dt;
      if (this.power.chute > 0 && p.vy < -CHUTE_FALL) p.vy = -CHUTE_FALL;
      p.y += p.vy * dt;
      p.wasGrounded = p.grounded;
      if (p.y <= ground) {
        p.y = ground;
        if (!p.grounded && p.vy < -6) {
          audio.land();
          if (this.power.hover > 0) {
            const tr = this.trail;
            for (let i = 0; i < 16; i++) {
              const a = Math.random() * TAU;
              this.sparks.spawn(p.x + Math.cos(a) * 0.4, p.y + 0.12, Math.sin(a) * 0.5, Math.cos(a) * 3, 0.5 + Math.random() * 1.6, Math.sin(a) * 2, 0.5, tr[0], tr[1], tr[2], 4);
            }
          }
          for (let i = 0; i < 7; i++)
            this.dust.spawn(p.x + (Math.random() - 0.5) * 0.6, p.y + 0.05, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 3, 0.6 + Math.random(), 1 + Math.random() * 2, 0.5, 0.3, 0.28, 0.25);
        }
        p.vy = 0;
        p.grounded = true;
        if (this.power.chute > 0) this.landFromChute();
        if (p.rollQueued) {
          p.rollQueued = false;
          p.rolling = 0.62;
          this.stats.rolls++;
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

    // roof surfing bonus
    if (this.onRoof && p.grounded) {
      this.stats.roof += dt;
      this.flowAdd(dt * 0.08);
    }

    // coins & pickups
    this.updateCoins(dt, dz, ph);
    this.updatePickups(dt, dz);
    this.updateObstacleLogic(dt);

    // guard
    if (this.stumbleT > 0 || this.state === "dying") {
      this.guard.root.visible = true;
      this.guardZ += (3.1 - this.guardZ) * (1 - Math.exp(-5.5 * dt));
    } else if (this.chaserIntroT > 0) {
      this.guard.root.visible = true;
      const tgt = this.chaserIntroT > 1.1 ? 4.4 : 11;
      this.guardZ += (tgt - this.guardZ) * (1 - Math.exp(-3.5 * dt));
    } else if (this.guard.root.visible) {
      this.guardZ += (18 - this.guardZ) * (1 - Math.exp(-2.5 * dt));
      if (this.guardZ > 14) this.guard.root.visible = false;
    } else this.guardZ = 14;

    // time of day progression
    if (this.todMode === "auto") this.todCycle += (dz / 1100) * 1.0;

    // tunnel darkness state
    let inT = false;
    for (const o of this.obstacles) {
      if (o.kind === "tunnel" && o.z - o.len / 2 < 1 && o.z + o.len / 2 > -1 && p.y < 9) {
        inT = true;
        break;
      }
    }
    this.inTunnel = inT;

    // footsteps + dust
    if (p.grounded && p.rolling <= 0 && !flying) {
      p.phase += dt * (8.6 + speed * 0.3);
      const s = Math.sign(Math.sin(p.phase));
      if (s !== p.stepSign) {
        p.stepSign = s;
        if (this.power.hover <= 0) audio.footstep(s > 0);
      }
      this.dustT -= dt;
      if (this.dustT <= 0) {
        this.dustT = this.power.hover > 0 ? 0.022 : 0.05;
        if (this.power.hover > 0) {
          const tr = this.trail;
          for (let k = 0; k < 2; k++) this.sparks.spawn(p.x + (Math.random() - 0.5) * 0.4 - p.tilt * 0.5 * k, p.y + 0.08 + Math.random() * 0.08, 0.7 + k * 0.25, (Math.random() - 0.5) * 0.8 + p.tilt * 1.5, 0.3 + Math.random() * 0.6, 0, 0.6, tr[0], tr[1], tr[2], 0);
        }
        else this.dust.spawn(p.x + (Math.random() - 0.5) * 0.3, p.y + 0.06, 0.2, (Math.random() - 0.5) * 1.4, 0.4 + Math.random() * 0.6, 1.0, 0.55, 0.28, 0.26, 0.23);
      }
    } else {
      p.phase += dt * 6;
    }
    if (flying) {
      for (let i = 0; i < 3; i++)
        for (const s of [-1, 1])
          this.sparks.spawn(p.x + s * 0.1 + (Math.random() - 0.5) * 0.08, p.y + 0.55, 0.36, (Math.random() - 0.5) * 0.8, -3 - Math.random() * 3, 3 + Math.random() * 2, 0.4, 2.2, 1.0, 0.25, 0);
    }
    if (this.skyMode === 1) {
      for (let i = 0; i < 2; i++) this.sparks.spawn(p.x + (Math.random() - 0.5) * 2, p.y + 0.5 + (Math.random() - 0.5) * 1.5, 1 + Math.random(), 0, 0, 14, 0.35, 1.2, 1.6, 2.0, 0);
    }

    if (this.tut) this.tutUpdate(dt);
    audio.intensity = clamp((speed - 11) / 22, 0, 1);
    audio.setWind(clamp(speed / MAX_SPEED, 0, 1), true);

    this.emitHud(false, dt);
  }

  private updateSky(dt: number) {
    const p = this.player;
    this.skyT += dt;
    const t = this.skyT;
    if (this.skyMode === 1) {
      let y: number;
      if (t < T_UP) {
        const u = t / T_UP;
        y = DIVE_ALT * (1 - Math.pow(1 - u, 3));
      } else y = DIVE_ALT - (DIVE_ALT - CHUTE_ALT) * clamp((t - T_UP) / T_DIVE, 0, 1);
      p.y = y;
      p.vy = 0;
      this.power.dive = Math.max(0, T_UP + T_DIVE - t);
      this.inv = Math.max(this.inv, 0.5);
      // keep the flight path stocked ahead of the flyer (coins, rings, power tokens)
      const horizon = Math.min(t + DIVE_AHEAD, T_UP + T_DIVE + CHUTE_ALT / CHUTE_FALL - 0.4);
      if (this.diveLaid < horizon) this.layDiveCoins(this.diveLaid + 0.4, horizon);
      if (t >= T_UP + T_DIVE) {
        this.skyMode = 2;
        this.power.dive = 0;
        this.power.chute = 12;
        this.powerMax.chute = 12;
        p.vy = -CHUTE_FALL;
        p.grounded = false;
        audio.chute();
        this.shake = Math.max(this.shake, 0.5);
        this.toast({ text: "PARACHUTE!", sub: "Glide down to the rails", color: "#ff7a7a" });
      }
    } else if (this.skyMode === 2) {
      this.inv = Math.max(this.inv, 0.5);
    }
    // keep clouds streaming past
    for (const c of this.cloudSprites) {
      c.visible = true;
      c.position.z += this.speed * dt;
      if (c.position.z > 20) {
        c.position.set((Math.random() - 0.5) * 70, p.y - 6 + (Math.random() - 0.3) * 30, -140 - Math.random() * 80);
      }
    }
  }

  private landFromChute() {
    const p = this.player;
    this.power.chute = 0;
    this.runner.chute.visible = false;
    if (this.skyMode > 0) {
      this.skyMode = 0;
      this.inv = Math.max(this.inv, 1.6);
      this.cloudSprites.forEach((c) => (c.visible = false));
      this.toast({ text: "PERFECT LANDING", sub: "+ bonus", color: "#7dff6a" });
      this.coinsF += 25 * this.mods.sky;
      audio.land();
      for (let i = 0; i < 30; i++) {
        const a = Math.random() * Math.PI * 2;
        this.sparks.spawn(p.x, p.y + 0.3, 0, Math.cos(a) * 4, 1 + Math.random() * 4, Math.sin(a) * 4, 0.8, 2.2, 1.7, 0.4, 8);
      }
    }
  }

  private onPowerEnd(k: PK) {
    const p = this.player;
    if (k === "jet") this.inv = Math.max(this.inv, 1.8);
    if (k === "hover") {
      this.hoverHits = 0;
      this.inv = Math.max(this.inv, 0.6);
    }
    if (k === "drill") {
      this.warp(null, "#ffe9b0");
      this.toast({ text: "SURFACE BREACH!", sub: "+100 coins", color: "#ffb52b", big: true });
      this.coinsF += 100;
      audio.portal();
      for (let i = 0; i < 40; i++) this.sparks.spawn(p.x, p.y + 0.5, 0, (Math.random() - 0.5) * 8, 2 + Math.random() * 7, (Math.random() - 0.5) * 8, 1, 2.2, 1.6, 0.5, 12);
    }
    if (k === "rift") {
      this.warp(null, "#ffffff");
      const bonus = Math.round(120 * this.mods.rift);
      this.coinsF += bonus;
      this.toast({ text: "RIFT CLEARED", sub: `+${bonus} coins · ${Math.floor(this.riftCoins)} rift coins`, color: "#b06aff", big: true });
      audio.portal();
    }
  }

  private scroll(dz: number, dt: number) {
    for (const c of this.chunks) {
      c.group.position.z += dz;
      if (dz >= 0) {
        if (c.group.position.z > CHUNK_LEN * 1.5) {
          c.group.position.z -= NUM_CHUNKS * CHUNK_LEN;
          this.populateChunk(c);
        }
      } else if (c.group.position.z < CHUNK_LEN * 1.5 - NUM_CHUNKS * CHUNK_LEN) {
        c.group.position.z += NUM_CHUNKS * CHUNK_LEN;
        this.populateChunk(c);
      }
    }
    this.cursor += dz;
    if (this.tunnelEnd !== 0) this.tunnelEnd += dz;
    const guided = dz >= 0 && this.state === "playing";
    const v = Math.max(this.baseSp, 4);
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const o = this.obstacles[i];
      if (guided && o.arrive !== undefined) {
        // moving hazards are driven by the runner's progress: they reach z = 0 exactly when their
        // row slot does, whatever the current speed (ramp-up, slow-mo, sky flight, head start),
        // and keep rolling out behind the runner afterwards
        o.z = -((v + o.extra) * (o.arrive - this.distance)) / v;
      } else o.z += dz + (dz >= 0 ? o.extra * dt : 0);
      o.mesh.position.z = o.z;
      // parked trains wait deep ahead for their slot: skip drawing them until they are inside the fogged corridor
      if (o.moving) o.mesh.visible = o.z + o.len / 2 > DRAW_Z;
      if (o.z - o.len / 2 > 24 || o.z + o.len / 2 < (o.moving ? CULL_MOVER : CULL_STATIC)) this.releaseObstacle(i);
    }
    this.sparks.update(dt, dz);
    this.dust.update(dt, dz);
    this.weather.update(dt, dz);
    this.spawnWeather(dt);
  }

  // per-frame behaviour of animated obstacles
  private updateObstacleLogic(dt: number) {
    const p = this.player;
    for (const o of this.obstacles) {
      if (!o.passed && o.z + o.len / 2 > 1) {
        o.passed = true;
        if (this.state === "playing" && !this.tut && o.kind !== "gate" && o.kind !== "tunnel" && o.kind !== "portal" && o.kind !== "ramp") this.passedCount++;
      }
      if (o.kind === "train" && o.moving && !o.warned && this.state === "playing" && o.z - o.len / 2 > -165) {
        o.warned = true;
        audio.horn(clamp(laneX(o.lane) / 6, -1, 1));
      }
      if (o.kind === "laser") {
        const t = (this.time + o.phase) % 2.6;
        const on = t < 1.7;
        const beam = this.part(o, "beam");
        const tele = this.part(o, "tele");
        const glow = this.part(o, "beamGlow");
        if (beam) beam.visible = on;
        if (glow) glow.visible = on;
        if (tele) tele.visible = !on;
        // audible toggle so the timing hazard can be read by ear as well as sight
        if (on !== o.warned) {
          o.warned = on;
          if (o.z > -70 && o.z < 12) audio.laser(on);
        }
        o.hit = o.hit && on;
      } else if (o.kind === "swing") {
        const pend = this.part(o, "pend");
        if (pend) pend.rotation.z = Math.sin(((this.time + o.phase) * Math.PI * 2) / 2.8) * 0.46;
      } else if (o.kind === "vent") {
        const t = (this.time + o.phase) % 3.0;
        const on = t < 1.1;
        if (on && !o.warned) {
          o.warned = true;
          if (o.z > -70 && o.z < 12) audio.vent();
        } else if (!on) o.warned = false;
        o.data = on ? 1 : 0;
        const slots = o.mesh.children.filter((c) => c.name === "slot");
        const pulse = t > 2.4 ? 0.6 + 0.4 * Math.sin(this.time * 30) : on ? 1 : 0.15;
        for (const s of slots) s.scale.y = pulse > 0.5 ? 1 : 0.4;
        if (on && o.z > -50 && o.z < 12 && Math.random() < 0.7) {
          this.dust.spawn(laneX(o.lane) + (Math.random() - 0.5) * 1.8, 0.3, o.z + (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, 4 + Math.random() * 3, 0, 0.7, 0.9, 0.95, 1.0, -0.5);
        }
      } else if (o.kind === "low" && o.data === 7) {
        const sp = this.part(o, "spin");
        if (sp) sp.rotation.x += dt * 9;
      } else if (o.kind === "low" && o.data === 9) {
        o.lane = 1 + Math.sin((this.time + o.phase) * 1.5) * 1.15;
        o.mesh.position.x = laneX(o.lane);
        const bc = this.part(o, "beacon");
        if (bc) bc.visible = Math.floor(this.time * 8) % 2 === 0;
      } else if (o.kind === "low" && (o.data === 8 || o.data === 18)) {
        const t = (this.time + o.phase) % 3.2;
        const up = t > 1.7;
        o.data = up ? 18 : 8;
        const arm = this.part(o, "arm");
        if (arm) arm.rotation.z += ((up ? 1.25 : 0) - arm.rotation.z) * Math.min(1, dt * 9);
        const flash = !up || t > 1.5 ? (Math.floor(this.time * 6) % 2 === 0 ? 2.4 : 0.2) : 0.1;
        o.mesh.children.forEach((c) => {
          if (c.name === "lamp") ((c as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = flash;
        });
        if (up) o.hit = false;
      } else if (o.kind === "portal") {
        const sw = this.part(o, "swirl");
        if (sw) sw.rotation.z += dt * 2.4;
        const r1 = this.part(o, "ring");
        const r2 = this.part(o, "ring2");
        if (r1) r1.rotation.z -= dt * 0.8;
        if (r2) r2.rotation.z += dt * 1.6;
        // alert only once the portal is close enough to actually see and act on
        // (firing at spawn depth, ~220 m out, warned the player long before anything was visible)
        if (!o.warned && o.z > -150) {
          o.warned = true;
          if (this.state === "playing") {
            this.toast({ text: "RIFT DETECTED", sub: "Steer into the portal ahead!", color: "#b06aff" });
            audio.zone();
          }
        }
        // the warp itself is gameplay-only: never trigger during the rewind cinematic or the menu
        if (this.state === "playing" && !o.hit && Math.abs(p.x - laneX(o.lane)) < 1.5 && o.z - o.len / 2 < 0.3 && o.z + o.len / 2 > -0.3 && p.y < 4.6 && this.skyMode === 0) {
          o.hit = true;
          this.enterRift();
        }
      } else if (o.kind === "gate") {
        // zone banner only while actually running: rewind and menu must not re-trigger it
        if (this.state === "playing" && !o.hit && o.z > 0) {
          o.hit = true;
          this.zoneId = o.label;
          this.toast({ text: BIOMES[o.label].name, sub: "NEW ZONE", color: "#ffd23b", big: true });
          audio.zone();
        }
      } else if (o.kind === "saw") {
        const blade = this.part(o, "blade");
        if (blade) blade.rotation.x += dt * 18;
        const cart = this.part(o, "cart");
        if (o.data === 2 && cart) {
          const sx = Math.sin((this.time + o.phase) * 1.9);
          o.lane = 1 + sx;
          cart.position.x = sx * LANE_W;
        }
        const bc = this.part(o, "beacon");
        if (bc) bc.visible = Math.floor(this.time * 12) % 2 === 0;
        if (o.z > -55 && o.z < 10 && Math.random() < 0.45) {
          this.sparks.spawn(laneX(o.lane) + (Math.random() - 0.5) * 0.6, 0.2, o.z, (Math.random() - 0.5) * 3, 1.5 + Math.random() * 2.5, 1.5, 0.35, 2.6, 1.4, 0.3, 8);
        }
      } else if (o.kind === "bomb") {
        const st = this.part(o, "strobe");
        const ring = this.part(o, "ring") as THREE.Mesh | undefined;
        const fast = o.z > -45 ? 18 : 6;
        if (st) st.visible = Math.floor((this.time + o.phase) * fast) % 2 === 0;
        if (ring) {
          const sc = 0.9 + 0.2 * Math.sin((this.time + o.phase) * 10);
          ring.scale.set(sc, sc, 1);
        }
      } else if (o.kind === "drone") {
        const rotors = this.part(o, "rotors");
        if (rotors) {
          for (const c of rotors.children) c.rotation.y += dt * 28;
        }
        const body = this.part(o, "body");
        if (body) {
          const baseY = (o.mesh.userData.baseY as number) ?? (o.data === 1 ? 1.58 : 0.62);
          body.position.y = baseY + Math.sin(this.time * 5 + o.phase) * 0.1;
          body.rotation.z = Math.sin(this.time * 2.5 + o.phase) * 0.08;
        }
      } else if (o.kind === "press") {
        const t = (this.time + o.phase) % 2.6;
        let hy = 2.35;
        if (t < 1.1) hy = 0.08;
        else if (t < 1.45) hy = 0.08 + ((t - 1.1) / 0.35) * 2.27;
        else if (t < 2.35) hy = 2.35;
        else {
          const k = (t - 2.35) / 0.25;
          hy = 2.35 - k * k * 2.27;
        }
        o.topH = hy;
        const hammer = this.part(o, "hammer");
        if (hammer) hammer.position.y = hy;
        const lamp = this.part(o, "lamp");
        if (lamp) lamp.visible = t > 2.0 || t < 1.1 ? Math.floor(this.time * 16) % 2 === 0 : true;
        if (t < 0.06 && !o.warned && o.z > -70 && o.z < 12) {
          o.warned = true;
          audio.thud();
          for (let i = 0; i < 8; i++) this.sparks.spawn(laneX(o.lane) + (Math.random() - 0.5) * 1.4, 0.2, o.z, (Math.random() - 0.5) * 3, 1 + Math.random() * 2, (Math.random() - 0.5) * 2, 0.4, 2.4, 1.5, 0.3, 6);
        } else if (t > 1.2) o.warned = false;
      } else if (o.kind === "arc") {
        const arc = this.part(o, "arc");
        if (arc) {
          arc.visible = Math.sin(this.time * 42 + o.phase) > -0.7;
          arc.scale.y = 0.85 + Math.sin(this.time * 55 + o.phase) * 0.3;
        }
        if (o.z > -50 && o.z < 10 && Math.random() < 0.3) {
          const ay = o.data === 1 ? 1.55 : 0.55;
          this.sparks.spawn(laneX(o.lane) + (Math.random() - 0.5) * 2, ay, o.z, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, 0, 0.25, 0.6, 2.4, 3.2, 0);
        }
      }
      if (o.kind === "train" && o.data === 31 && o.sw && this.state === "playing") {
        const sw = o.sw;
        const rel = this.speed + o.extra;
        if (o.st === 0 && o.z - o.len / 2 > -rel * 2.5) {
          o.st = 0.0001;
          audio.horn(clamp(laneX(sw.to) / 6, -1, 1), 0.7);
          this.toast({ text: "TRACK SWITCH!", sub: "Train changing lanes", color: "#ffb52b" });
        }
        if ((o.st ?? 0) > 0) {
          o.st = (o.st ?? 0) + dt;
          const k = clamp(((o.st ?? 0) - 0.75) / 0.85, 0, 1);
          const e = k * k * (3 - 2 * k);
          o.lane = sw.from + (sw.to - sw.from) * e;
          o.mesh.position.x = laneX(o.lane);
          o.mesh.rotation.y = k > 0 && k < 1 ? (sw.to - sw.from) * 0.05 * Math.sin(k * Math.PI) : 0;
          if (o.z > -90 && Math.random() < 0.4) this.sparks.spawn(laneX(o.lane) + (Math.random() - 0.5) * 1.6, 0.25, o.z - o.len / 2 + Math.random() * o.len, (Math.random() - 0.5) * 2, 1 + Math.random() * 1.5, 0, 0.35, 2.2, 1.6, 0.4, 0);
        }
      } else if (o.kind === "block" && o.data === 35) {
        const sp = this.part(o, "spin");
        if (sp) sp.rotation.x += (dt * (this.speed + o.extra)) / 1.05;
        if (o.z > -60 && o.z < 6 && Math.random() < 0.35) this.dust.spawn(laneX(o.lane) + (Math.random() - 0.5) * 1.6, 0.15, o.z + 1.0, (Math.random() - 0.5) * 1.5, 0.6 + Math.random(), 2, 0.6, 0.55, 0.5, 0.45, 0.8);
      } else if (o.kind === "low" && o.data >= 32 && o.data <= 34) {
        const pv = o.mesh.getObjectByName("pivot");
        const side = (o.mesh.userData.side as number) ?? 1;
        const lampMat = o.mesh.userData.lampMat as THREE.MeshStandardMaterial | undefined;
        if (o.st === 0 && this.state === "playing" && o.z > -(this.speed * 1.6 + 10)) {
          o.st = 0.0001;
          audio.creak();
        }
        if (o.st && pv) {
          o.st += dt;
          const t = o.st;
          let ang = 0;
          if (t < 0.5) ang = Math.sin(t * 38) * 0.018 + (t / 0.5) * 0.06;
          else if (t < 1.1) {
            const e = (t - 0.5) / 0.6;
            ang = 0.06 + (Math.PI / 2 - 0.06) * e * e;
            o.data = 33;
          } else {
            ang = Math.PI / 2 + (t < 1.25 ? Math.sin((t - 1.1) * 40) * 0.03 * (1 - (t - 1.1) / 0.15) : 0);
            if (o.data !== 34) {
              o.data = 34;
              audio.smash("metal");
              this.shake = Math.max(this.shake, 0.7);
              for (let i = 0; i < 14; i++) this.sparks.spawn((Math.random() - 0.5) * 7, 0.3, o.z + (Math.random() - 0.5), (Math.random() - 0.5) * 4, 1 + Math.random() * 3, (Math.random() - 0.5) * 3, 0.6, 2.2, 1.7, 0.5, 4);
              for (let i = 0; i < 12; i++) this.dust.spawn((Math.random() - 0.5) * 8, 0.2, o.z + (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 3, 1 + Math.random() * 2, (Math.random() - 0.5) * 2, 0.8, 0.5, 0.45, 0.4, 1);
            }
          }
          pv.rotation.z = side * ang;
          if (lampMat) lampMat.emissiveIntensity = t < 0.5 ? (Math.floor(t * 18) % 2 ? 2.4 : 0.2) : 0.3;
        }
      } else if (o.kind === "pit" && o.data >= 36 && o.data <= 37) {
        const planks = o.mesh.userData.planks as THREE.Mesh[];
        const crackMat = o.mesh.userData.crackMat as THREE.MeshStandardMaterial;
        if (o.st === 0 && this.state === "playing" && o.z - o.len / 2 > -(this.speed * 1.9 + 6)) {
          o.st = 0.0001;
          audio.creak();
        }
        if (o.st) {
          o.st += dt;
          const t = o.st;
          if (t < 0.9) {
            crackMat.emissiveIntensity = 0.6 + 1.6 * (0.5 + 0.5 * Math.sin(t * 30));
            planks.forEach((p, i) => (p.position.y = 0.1 + Math.sin(t * 44 + i * 1.7) * 0.02 * (t / 0.9)));
          } else {
            if (o.data !== 37) {
              o.data = 37;
              const hole = o.mesh.getObjectByName("hole");
              if (hole) hole.visible = true;
              audio.smash("wood");
              this.shake = Math.max(this.shake, 0.45);
              for (let i = 0; i < 12; i++) this.dust.spawn(laneX(o.lane) + (Math.random() - 0.5) * 2, 0.2, o.z + (Math.random() - 0.5) * CRUMBLE_LEN, (Math.random() - 0.5) * 2, 1.5 + Math.random() * 2.5, 0, 0.7, 0.45, 0.4, 0.35, 1);
            }
            crackMat.emissiveIntensity = Math.max(0, 1.6 - (t - 0.9) * 3);
            planks.forEach((p) => {
              if (!p.visible) return;
              p.userData.vy = (p.userData.vy ?? 0) - 24 * dt;
              p.position.y += p.userData.vy * dt;
              p.position.x += p.userData.vx * dt;
              p.rotation.z += p.userData.spin * dt;
              p.rotation.x += p.userData.spin * 0.6 * dt;
              if (p.position.y < -3) p.visible = false;
            });
          }
        }
      }
      if (o.drop) {
        const dr = o.drop;
        const mark = this.part(o, "mark") as THREE.Mesh | undefined;
        if (dr.state === 0 && this.state === "playing" && o.z > -Math.max(46, this.speed * 1.9)) {
          dr.state = 1;
          o.mesh.visible = true;
          this.releaseDrop(o);
        }
        if (dr.state === 1) {
          dr.vy -= 46 * dt;
          dr.y += dr.vy * dt;
          if ((o.data === 41 || o.data === 40) && o.z > -120 && Math.random() < 0.7) {
            const c = o.data === 40 ? [1.6, 0.6, 2.6] : [2.6, 1.2, 0.3];
            this.sparks.spawn(laneX(o.lane) + (Math.random() - 0.5) * 1.4, dr.y + 1.2, o.z, (Math.random() - 0.5) * 2, 2 + Math.random() * 4, (Math.random() - 0.5) * 2, 0.45, c[0], c[1], c[2], -2);
          }
          if (dr.y <= 0) {
            dr.y = 0;
            dr.state = 2;
            if (o.z > -90) {
              if (o.data === 43) audio.smash("metal");
              else audio.thud();
              for (let i = 0; i < 16; i++) this.dust.spawn(laneX(o.lane) + (Math.random() - 0.5) * 2.4, 0.2, o.z + (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 4, 1.5 + Math.random() * 2.5, (Math.random() - 0.5) * 3, 0.85, 0.55, 0.45, 0.4, 1);
              if (o.data === 41 || o.data === 40 || o.data === 43) {
                const c = o.data === 40 ? [1.6, 0.6, 2.6] : [2.6, 1.3, 0.3];
                for (let i = 0; i < 18; i++) this.sparks.spawn(laneX(o.lane) + (Math.random() - 0.5) * 2, 0.35, o.z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 6, 2 + Math.random() * 5, (Math.random() - 0.5) * 5, 0.6, c[0], c[1], c[2], 8);
              }
              if (o.z > -48) this.shake = Math.max(this.shake, 0.65);
            }
          }
        }
        o.mesh.position.y = dr.state === 0 ? 100 : dr.y;
        if (mark) {
          mark.position.y = 0.34 - o.mesh.position.y;
          mark.visible = dr.state < 2;
          (mark.material as THREE.MeshBasicMaterial).opacity = 0.25 + 0.25 * Math.sin(this.time * 14);
        }
      }
    }
  }

  /** returns supporting ground height under the player; triggers hits */
  private resolveCollisions(dt: number): number {
    const p = this.player;
    const ph = p.rolling > 0 ? 0.8 : 1.7;
    const hw = 0.3;
    const hz = 0.32;
    let ground = 0;
    const tol = 0.5 + Math.max(0, -p.vy) * dt;
    for (const o of this.obstacles) {
      const zMin = o.z - o.len / 2;
      const zMax = o.z + o.len / 2;
      const solid = o.kind === "train" || o.kind === "block" || o.kind === "ramp";
      const sm = solid ? 0.55 : hz; // roofs keep supporting you a little past their edge: no phantom falls
      if (zMax < -sm || zMin > sm) continue;
      const inHz = !(zMax < -hz || zMin > hz);
      if (!solid && !inHz) continue;
      if (o.kind === "tunnel" || o.kind === "gate" || o.kind === "portal") continue;
      const xc = laneX(o.lane);
      if (o.kind === "swing") {
        const ang = Math.sin(((this.time + o.phase) * Math.PI * 2) / 2.8) * 0.46;
        const L = 6.8;
        const bx = Math.sin(ang) * L;
        const by = 8.1 - Math.cos(ang) * L;
        if (Math.abs(p.x - bx) < 0.72 + hw && p.y < by + 0.72 && p.y + ph > by - 0.72 && !o.hit && Math.abs(o.z) < 0.9) {
          this.hit(o, "front");
          o.hit = true;
        }
        continue;
      }
      const dx = Math.abs(p.x - xc);
      if (dx >= o.halfW + hw) {
        // near-miss detection for solid obstacles
        // oncoming trains thundering past in the neighbouring lane count too: threading traffic is the core thrill
        const nearW = o.moving && o.kind === "train" ? 1.35 : 0.5;
        if ((o.kind === "train" || o.kind === "block") && !o.near && dx < o.halfW + hw + nearW && p.y < o.topH - 0.2 && this.inv <= 0) {
          o.near = true;
          this.nearMiss();
        }
        continue;
      }
      if (o.kind === "ramp") {
        const t = clamp(zMax / o.len, 0, 1);
        const hgt = TRAIN_TOP * t;
        const rampTol = (this.speed * dt * TRAIN_TOP) / o.len;
        if (p.y >= hgt - tol - rampTol) ground = Math.max(ground, hgt);
        else if (inHz && !o.hit) this.hit(o, "side");
      } else if (o.kind === "train" || o.kind === "block") {
        if (o.drop && o.drop.state < 2) continue;
        if (p.y >= o.topH - tol) {
          ground = Math.max(ground, o.topH);
          if (o.kind === "train") this.onRoof = true;
        } else if (inHz && !o.hit) {
          const depth = zMax + hz;
          this.hit(o, depth < (o.moving ? 2.4 : 1.0) ? "front" : "side");
        }
      } else if (o.kind === "low") {
        if (!o.hit && o.data !== 18 && o.data !== 32 && o.data !== 33 && p.y < (o.data === 8 ? 1.0 : 0.92)) this.hit(o, "front");
      } else if (o.kind === "over") {
        if (!o.hit && p.y + ph > 1.12 && p.y < 2.9) this.hit(o, "front");
      } else if (o.kind === "pit") {
        if (o.data !== 36 && p.y < 0.3 && this.power.hover <= 0) {
          if (this.inv > 0) {
            p.y = 0.35;
            p.vy = 11.5;
            p.grounded = false;
            audio.jump(false);
          } else this.crash(true);
        }
      } else if (o.kind === "laser") {
        const t = (this.time + o.phase) % 2.6;
        if (t < 1.7 && !o.hit) {
          const high = o.data === 1;
          if (high ? p.y + ph > 1.15 && p.y < 2.0 : p.y < 0.75) {
            o.hit = true;
            this.hit(o, "front");
          }
        }
      } else if (o.kind === "vent") {
        if (o.data === 1 && !o.hit && p.y < 0.9) {
          o.hit = true;
          this.hit(o, "front");
        }
      } else if (o.kind === "saw") {
        if (!o.hit && p.y < 1.25) {
          o.hit = true;
          this.dangerHit(o, "saw");
        }
      } else if (o.kind === "bomb") {
        if (!o.hit && p.y < 1.15) {
          o.hit = true;
          this.dangerHit(o, "bomb");
        }
      } else if (o.kind === "drone") {
        if (!o.hit) {
          const high = o.data === 1;
          if (high ? p.y + ph > 1.15 && p.y < 2.25 : p.y < 1.05) {
            o.hit = true;
            audio.zap();
            this.hit(o, "front");
          }
        }
      } else if (o.kind === "press") {
        if (!o.hit && o.topH < 1.55 && p.y < o.topH + 0.88) {
          o.hit = true;
          this.dangerHit(o, "press");
        }
      } else if (o.kind === "arc") {
        if (!o.hit) {
          const high = o.data === 1;
          if (high ? p.y + ph > 1.15 && p.y < 2.15 : p.y < 0.98) {
            o.hit = true;
            audio.zap();
            this.hit(o, "front");
          }
        }
      }
    }
    return ground;
  }

  /**
   * Near misses chain into a "Rail Dance" combo: each one inside the 2.4 s window raises the chain,
   * pays more and fills Flow faster. Every 3rd link triggers a short bullet-time beat with a FOV punch,
   * the signature move that makes threading between trains feel earned.
   */
  private nearMiss() {
    this.stats.near++;
    this.nearChain = this.nearT > 0 ? this.nearChain + 1 : 1;
    this.nearT = 2.4;
    this.stats.chainMax = Math.max(this.stats.chainMax ?? 0, this.nearChain);
    const chain = this.nearChain;
    this.flowAdd(0.34 + Math.min(chain - 1, 5) * 0.08);
    const pts = 25 * this.flowLvl * Math.min(chain, 8);
    this.scoreF += pts;
    audio.near();
    const p = this.player;
    const beat = chain >= 3 && chain % 3 === 0;
    if (beat) {
      this.slowmoT = this.reducedMotion ? 0 : 0.55;
      this.fovKick = Math.max(this.fovKick, 7);
      this.coinsF += chain * 2;
      audio.powerup();
      this.vibrate(25);
      this.toast({ text: `RAIL DANCE x${chain}`, sub: `+${pts} · +${chain * 2} coins`, color: "#7dff6a", big: chain >= 6 });
      this.toastT = 0.9;
      for (let i = 0; i < 26; i++) {
        const a = Math.random() * TAU;
        this.sparks.spawn(p.x, p.y + 0.9, 0, Math.cos(a) * 4, Math.sin(a) * 3 + 1, (Math.random() - 0.5) * 2, 0.6, 0.6, 2.2, 1.4, 2);
      }
    } else if (this.toastT <= 0) {
      this.toast({ text: chain > 1 ? `NEAR MISS x${chain}` : "NEAR MISS!", sub: `+${pts}`, color: "#ffd23b" });
      this.toastT = 0.5;
      this.fovKick = Math.max(this.fovKick, 2.5);
    }
    for (let i = 0; i < 8; i++) this.sparks.spawn(p.x, p.y + 0.8, 0, (Math.random() - 0.5) * 3, Math.random() * 2, (Math.random() - 0.5) * 3, 0.4, 2.0, 1.8, 0.5, 0);
  }

  /** absorbs a hit with hoverboard / shield. returns true when absorbed */
  private absorb(): boolean {
    const p = this.player;
    let used = false;
    if (this.hoverHits > 0) {
      this.hoverHits--;
      used = true;
      if (this.hoverHits <= 0) this.power.hover = 0;
      this.toast({ text: this.hoverHits > 0 ? "BOARD DAMAGED!" : "BOARD BROKE!", sub: "Saved you from a crash", color: "#35e0ff" });
    } else if (this.shield > 0) {
      this.shield--;
      used = true;
      this.toast({ text: "SHIELD POP!", sub: this.shield > 0 ? `${this.shield} left` : "", color: "#35e0ff" });
    }
    if (used) {
      this.inv = 1.6;
      this.addShake(1);
      audio.shieldBreak();
      this.vibrate(40);
      for (let i = 0; i < 36; i++) {
        const a = Math.random() * Math.PI * 2;
        this.sparks.spawn(p.x, p.y + 0.9, 0, Math.cos(a) * (2 + Math.random() * 5), 1 + Math.random() * 5, Math.sin(a) * 4, 0.7, 0.5, 1.9, 2.5, 6);
      }
    }
    return used;
  }

  private dangerHit(o: Obstacle, kind: "saw" | "bomb" | "press") {
    if (this.inv > 0 || this.state !== "playing" || this.tut) return;
    if (this.absorb()) {
      o.hit = true;
      return;
    }
    this.flowBreak();
    const p = this.player;
    if (kind === "bomb") {
      audio.explode();
      for (let i = 0; i < 42; i++) {
        const a = Math.random() * Math.PI * 2;
        this.sparks.spawn(p.x, p.y + 0.8, 0, Math.cos(a) * (3 + Math.random() * 6), 2 + Math.random() * 7, Math.sin(a) * 5, 0.75, 2.8, 1.1, 0.2, 10);
      }
      for (let i = 0; i < 16; i++) {
        this.dust.spawn(p.x + (Math.random() - 0.5), p.y + 0.5, 0, (Math.random() - 0.5) * 4, 2 + Math.random() * 4, (Math.random() - 0.5) * 3, 0.9, 0.25, 0.22, 0.2, -1);
      }
    } else {
      audio.smash("metal");
      for (let i = 0; i < 28; i++) {
        const a = Math.random() * Math.PI * 2;
        this.sparks.spawn(p.x, p.y + 0.8, 0, Math.cos(a) * (3 + Math.random() * 5), 2 + Math.random() * 5, Math.sin(a) * 4, 0.65, 2.8, 1.5, 0.3, 12);
      }
    }
    if (this.stumbleT > 0) this.catchRunner();
    else this.crash(false);
  }

  private hit(o: Obstacle, type: "front" | "side") {
    if (this.inv > 0 || this.state !== "playing" || this.tut) return;
    if (this.absorb()) {
      o.hit = true;
      if (type === "front" && (o.kind === "train" || (o.kind === "block" && o.topH < 8)) && this.skyMode === 0 && this.power.jet <= 0) {
        // pop runner up onto the train/container roof instead of clipping through its cab
        this.player.y = Math.max(this.player.y, o.topH + 0.08);
        this.player.vy = Math.max(this.player.vy, 3);
        this.player.grounded = false;
      }
      return;
    }
    this.flowBreak();
    if (type === "front" && (o.kind === "train" || o.kind === "block")) {
      this.crash(false);
      return;
    }
    if (this.stumbleT > 0) {
      this.catchRunner();
      return;
    }
    this.stumbleT = 4.6;
    this.stumbleAnim = 0.6;
    this.slowT = 0.45;
    this.inv = 0.7;
    this.chaserIntroT = 0;
    this.shake = 1;
    if (type === "side") {
      if (this.player.prevLane !== this.player.lane) this.player.lane = this.player.prevLane;
      else this.player.lane = clamp(this.player.lane + (this.player.lane === 0 ? 1 : -1), 0, 2);
    } else o.hit = true;
    audio.stumble();
    this.guardZ = Math.min(this.guardZ, 9.5);
    this.guard.root.visible = true;
    this.vibrate(60);
  }

  private crash(fall: boolean) {
    if (this.state !== "playing" || this.tut) return;
    if (this.inv > 0 && !fall) return;
    if (!fall && this.absorb()) return;
    if (fall && (this.hoverHits > 0 || this.shield > 0)) {
      // rescued from the pit by the board / shield
      this.absorb();
      this.player.y = 0.35;
      this.player.vy = 13;
      this.player.grounded = false;
      return;
    }
    if (this.reviveLeft > 0) {
      this.reviveLeft--;
      this.doRevive(2.6);
      this.flowBreak();
      this.toast({ text: "SECOND WIND!", sub: this.reviveLeft > 0 ? `${this.reviveLeft} more` : "Revive used", color: "#b06aff", big: true });
      this.flashScreen("#b06aff");
      audio.powerup();
      return;
    }
    this.setState("dying");
    this.dyingT = 0;
    this.fallDeath = fall;
    this.caughtDeath = false;
    this.edgeFallDir = 0;
    this.deathReason = fall ? "fall" : "crash";
    this.addShake(1.7);
    this.power.jet = 0;
    this.power.hover = 0;
    this.power.chute = 0;
    this.skyMode = 0;
    this.runner.jet.visible = false;
    audio.crash();
    audio.stopMusic();
    audio.muffle(true);
    audio.setWind(0, false);
    this.vibrate(220);
    const p = this.player;
    if (fall) this.player.vy = -2;
    for (let i = 0; i < 46; i++) {
      const a = Math.random() * Math.PI * 2;
      this.sparks.spawn(p.x, p.y + 0.9, 0, Math.cos(a) * (2 + Math.random() * 6), 2 + Math.random() * 6, Math.sin(a) * 4, 0.8 + Math.random() * 0.5, 2.2, 1.4, 0.4, 14);
    }
  }

  private enterRift(forcedDim?: string) {
    this.stats.rift++;
    const dim = forcedDim && BIOMES[forcedDim] ? forcedDim : RIFT_DIMS[(this.stats.rift - 1) % RIFT_DIMS.length];
    const b = BIOMES[dim];
    const t = POWER_TIME.rift * this.mods.rift;
    this.power.rift = t;
    this.powerMax.rift = t;
    this.riftCoins = 0;
    audio.portal();
    const flash = dim === "cyber" ? "#88fff2" : dim === "astral" ? "#ffd88a" : "#c9a0ff";
    const col = dim === "cyber" ? "#22ffd0" : dim === "astral" ? "#ffd23b" : "#b06aff";
    this.warp(dim, flash);
    this.toast({ text: b.name, sub: "Open void edges · Low gravity · Coins x2", color: col, big: true });
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2;
      this.sparks.spawn(this.player.x, this.player.y + 1, 0, Math.cos(a) * 5, Math.sin(a) * 5 + 1, (Math.random() - 0.5) * 3, 1, 1.6, 0.6, 2.4, 0);
    }
  }

  private enterDrill(forcedDim?: string) {
    this.stats.drill++;
    const dim = forcedDim && BIOMES[forcedDim] ? forcedDim : UNDER_DIMS[(this.stats.drill - 1) % UNDER_DIMS.length];
    const b = BIOMES[dim];
    const t = POWER_TIME.drill * this.mods.drill;
    this.power.drill = t;
    this.powerMax.drill = t;
    audio.drill();
    this.warp(dim, dim === "icecave" ? "#88d8ff" : "#1a0f08");
    this.toast({ text: b.name, sub: dim === "icecave" ? "Frozen subterranean cavern" : "Dig for gold", color: dim === "icecave" ? "#35e0ff" : "#ffb52b", big: true });
    this.shake = 1.4;
    const p = this.player;
    for (let i = 0; i < 50; i++) this.sparks.spawn(p.x + (Math.random() - 0.5) * 2, 0.2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 6, 2 + Math.random() * 6, (Math.random() - 0.5) * 6, 1, 1.4, 0.9, 0.5, 14);
  }

  private startDive() {
    const p = this.player;
    this.skyMode = 1;
    this.tutAct("fly");
    this.skyT = 0;
    this.diveLaid = 0;
    this.diveIdx = 0;
    this.power.dive = T_UP + T_DIVE;
    this.powerMax.dive = T_UP + T_DIVE;
    p.grounded = false;
    p.rolling = 0;
    this.inv = 1.5;
    this.layDiveCoins(0.3, DIVE_AHEAD);
    audio.dive();
    this.flashScreen("#bfe6ff");
    this.addShake(0.6);
    this.toast({ text: "SKY FLIGHT!", sub: "Soar the sky lanes · grab power-ups up there", color: "#7fd8ff", big: true });
  }

  private updateDying(dt: number) {
    this.dyingT += dt;
    this.speed *= Math.exp(-(this.caughtDeath ? 9 : this.edgeFallDir ? 3.2 : 5) * dt);
    const dz = this.speed * dt;
    this.scroll(dz, dt);
    const targetGz = this.caughtDeath ? 0.72 : 2.2;
    this.guardZ += (targetGz - this.guardZ) * (1 - Math.exp(-(this.caughtDeath ? 9 : 4) * dt));
    this.updateCoins(dt, dz, 0.2, true);
    this.updatePickups(dt, dz);
    this.updateObstacleLogic(dt);
    const p = this.player;
    if (this.edgeFallDir !== 0) {
      p.x += this.edgeFallVx * dt;
      this.edgeFallVx *= Math.exp(-1.5 * dt);
      p.vy -= 30 * dt;
      p.y += p.vy * dt;
      if (Math.random() < 0.75) {
        this.sparks.spawn(p.x, p.y + 0.7, 0, (Math.random() - 0.5) * 2, 2 + Math.random() * 3, (Math.random() - 0.5) * 2, 0.55, 1.4, 0.6, 2.4, 0);
      }
    } else if (this.fallDeath) {
      p.vy -= 36 * dt;
      p.y += p.vy * dt;
    } else if (p.y > 0) {
      p.vy -= 36 * dt;
      p.y = Math.max(0, p.y + p.vy * dt);
    }
    const endT = this.caughtDeath ? 1.6 : this.edgeFallDir !== 0 ? 1.45 : 1.15;
    if (this.dyingT > endT) {
      const r = this.buildResult();
      if (r.newBest) this.best = r.score;
      // clear the foreground so the result view isn't blocked by hazards
      for (const o of this.obstacles) if (o.z + o.len / 2 > 1 && o.z - o.len / 2 < 12) o.mesh.visible = false;
      this.inTunnel = false;
      this.setState("over");
      this.events.onGameOver(r);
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
      if (c.z > 18 || c.z < -245) {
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
      const reach = c.sky ? 1.2 : 0.85;
      if (!noCollect && Math.abs(c.x - p.x) < reach && Math.abs(c.z) < (c.sky ? 1.6 : 1.0) && c.y > p.y - (c.sky ? 1.2 : 0.25) && c.y < p.y + ph + (c.sky ? 1.2 : 0.45)) {
        this.collectCoin(c);
        this.coinMesh.setMatrixAt(i, this.zeroMatrix);
        continue;
      }
      dm.position.set(c.x, c.y + Math.sin(this.time * 4 + c.phase) * 0.04, c.z);
      dm.rotation.set(0, this.time * 3.2 + c.phase, 0);
      dm.scale.setScalar(c.sky ? 1.25 : 1);
      dm.updateMatrix();
      this.coinMesh.setMatrixAt(i, dm.matrix);
    }
    this.coinsDirty = true;
  }

  private collectCoin(c: Coin) {
    c.alive = false;
    let v = this.mods.coin;
    if (this.power.hover > 0) v *= this.hoverDef.coin;
    if (this.power.rift > 0) v *= 2 * this.mods.rift;
    if (c.sky) v *= 1.5 * this.mods.sky;
    this.coinsF += v;
    if (this.power.rift > 0) this.riftCoins += v;
    if (c.ringId > 0 && !this.ringScored.has(c.ringId)) {
      const n = (this.ringCounts.get(c.ringId) ?? 0) + 1;
      this.ringCounts.set(c.ringId, n);
      if (n >= 3) {
        this.ringScored.add(c.ringId);
        this.stats.rings++;
      }
    }
    this.streak++;
    this.streakT = 0.7;
    this.flowAdd(0.011);
    this.scoreF += 8 * this.scoreMult();
    audio.coin(this.streak);
    for (let i = 0; i < 5; i++) this.sparks.spawn(c.x, c.y, c.z, (Math.random() - 0.5) * 3, Math.random() * 3, (Math.random() - 0.5) * 3, 0.45, 2.2, 1.7, 0.4, 6);
  }

  private updatePickups(dt: number, dz: number) {
    const p = this.player;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      pk.z += dz;
      pk.mesh.position.set(pk.x, pk.y + Math.sin(this.time * 3 + i) * 0.12, pk.z);
      const ring = pk.mesh.getObjectByName("ring");
      const ring2 = pk.mesh.getObjectByName("ring2");
      if (ring) ring.rotation.set(this.time * 1.5, this.time * 2.1, 0);
      if (ring2) ring2.rotation.set(this.time * 1.1, this.time * 1.3 + 1, 0);
      if (pk.z > 18 || pk.z < -245) {
        this.releasePickup(pk);
        this.pickups.splice(i, 1);
        continue;
      }
      if (this.state === "playing" && Math.abs(pk.z) < 1.3 && Math.abs(pk.x - p.x) < 1.1 && pk.y + 0.6 > p.y && pk.y - 0.6 < p.y + 1.8) {
        this.activate(pk.kind);
        for (let k = 0; k < 24; k++) {
          const a = Math.random() * Math.PI * 2;
          this.sparks.spawn(pk.mesh.position.x, pk.mesh.position.y, pk.z, Math.cos(a) * 3, Math.random() * 3 + 1, Math.sin(a) * 3, 0.7, 1.8, 1.8, 1.8, 2);
        }
        this.releasePickup(pk);
        this.pickups.splice(i, 1);
      }
    }
    void dt;
  }

  private acquirePickup(kind: PickupKind): THREE.Group {
    const arr = this.pickupPool.get(kind);
    return arr && arr.length ? arr.pop()! : this.props.makePickup(kind);
  }

  private releasePickup(pk: Pickup) {
    this.scene.remove(pk.mesh);
    let arr = this.pickupPool.get(pk.kind);
    if (!arr) this.pickupPool.set(pk.kind, (arr = []));
    if (arr.length < 12) arr.push(pk.mesh);
    else this.disposePickup(pk.mesh);
  }

  private disposePickup(mesh: THREE.Object3D) {
    mesh.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !m.geometry.userData?.shared) m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mm of mats) (mm as THREE.Material).dispose();
    });
    this.scene.remove(mesh);
  }

  private activate(kind: PickupKind) {
    const m = this.mods;
    const set = (k: PK, mult: number) => {
      const t = POWER_TIME[k] * mult;
      this.power[k] = t;
      this.powerMax[k] = t;
    };
    this.flowAdd(0.2);
    switch (kind) {
      case "magnet":
        audio.powerup();
        set("magnet", m.magnet);
        this.stats.power++;
        break;
      case "x2":
        audio.powerup();
        set("x2", m.x2);
        this.stats.power++;
        break;
      case "boots":
        audio.powerup();
        set("boots", m.boots);
        this.stats.power++;
        break;
      case "shield": {
        audio.powerup();
        this.stats.power++;
        if (this.shield < 3) {
          this.shield++;
          this.toast({ text: "SHIELD UP!", sub: this.shield > 1 ? `${this.shield} shields active` : "Blocks one crash", color: "#35e0ff" });
        } else {
          this.coinsF += 60;
          this.toast({ text: "SHIELD FULL", sub: "+60 coins", color: "#35e0ff" });
        }
        break;
      }
      case "jetpack":
        audio.powerup();
        set("jet", m.jet);
        audio.jetpack();
        this.player.rolling = 0;
        this.spawnAirNow();
        this.stats.power++;
        break;
      case "hover":
        audio.powerup();
        this.startHover(this.power.hover > 0);
        this.stats.power++;
        break;
      case "chute": {
        audio.chute();
        set("chute", 1);
        this.power.chute = 10;
        this.powerMax.chute = 10;
        const p = this.player;
        p.vy = 17;
        p.grounded = false;
        p.rolling = 0;
        this.stats.power++;
        this.toast({ text: "PARACHUTE!", sub: "Float over danger", color: "#ff7a7a" });
        break;
      }
      case "dive":
        audio.powerup();
        this.stats.power++;
        this.startDive();
        break;
      case "drill":
        audio.powerup();
        this.stats.power++;
        this.enterDrill();
        break;
      case "box": {
        audio.box();
        const r = rollBox();
        this.rewards.push(r);
        this.stats.boxes++;
        this.events.onReward(r);
        this.toast({ text: `${r.icon} ${r.label}`, sub: "MYSTERY BOX", color: "#b06aff", big: true });
        break;
      }
      case "key": {
        audio.box();
        const r: Reward = { kind: "keys", amount: 1, label: "Key", icon: "🔑" };
        this.rewards.push(r);
        this.events.onReward(r);
        this.toast({ text: "KEY FOUND", sub: "Use it to continue after a crash", color: "#ffd23b" });
        break;
      }
    }
    this.addShake(0.3);
  }

  private emitHud(force: boolean, dt = 0) {
    this.hudT -= dt;
    if (!force && this.hudT > 0) return;
    this.hudT = 0.09;
    const warn: [boolean, boolean, boolean] = [false, false, false];
    for (const o of this.obstacles) if (o.moving && o.z - o.len / 2 < 6 && o.z + o.len / 2 > -190) warn[o.lane] = true;
    const f = (k: PK) => (this.powerMax[k] > 0 ? this.power[k] / this.powerMax[k] : 0);
    const base = ((this.todCycle % 3) + 3) % 3;
    const key = Math.floor(base + 0.5) % 3;
    this.events.onHud({
      score: Math.floor(this.scoreF),
      coins: Math.floor(this.coinsF),
      best: Math.max(this.best, Math.floor(this.scoreF)),
      magnet: f("magnet"),
      jet: f("jet"),
      x2: f("x2"),
      boots: f("boots"),
      hover: f("hover"),
      dive: f("dive"),
      chute: this.skyMode === 0 ? f("chute") : 0,
      drill: f("drill"),
      rift: f("rift"),
      caught: this.stumbleT > 0,
      warn,
      speedNorm: clamp(this.speed / MAX_SPEED, 0, 1),
      flow: this.flowLvl,
      flowFill: this.flowFill,
      shield: this.shield,
      hoverHits: this.hoverHits,
      zone: BIOMES[this.forced ?? this.zoneId]?.name ?? "",
      zoneId: this.forced ?? this.zoneId,
      todLabel: key === 0 ? "SUNSET" : key === 1 ? "NIGHT" : "DAY",
      todN: base / 3,
      alt: Math.max(0, Math.round(this.player.y)),
      inTunnel: this.inTunnel,
      sky: this.skyCharges,
      edgeFall: !!BIOMES[this.forced ?? this.zoneId]?.edgeFall,
    });
  }

  // ===================================================================== weather
  private setWeather(k: string) {
    this.weatherKind = k;
  }

  private lightningT = 0;
  private spawnWeather(dt: number) {
    const k = this.weatherKind;
    if (k === "none") return;
    // precipitation stays outside the tunnel shell
    if (this.inTunnel && (k === "rain" || k === "snow" || k === "storm")) return;
    // storm lightning: periodic screen flash + shake
    if (k === "storm") {
      this.lightningT -= dt;
      if (this.lightningT <= 0) {
        this.lightningT = 3 + Math.random() * 6;
        this.flashScreen("#c0d8ff");
        this.addShake(0.25);
      }
    }
    const w = this.weather;
    const p = this.player;
    const rate =
      k === "rain" ? 420
      : k === "snow" ? 150
      : k === "dust" ? 90
      : k === "motes" || k === "matrix" || k === "stardust" ? 50
      : k === "leaves" || k === "petals" ? 85
      : k === "storm" ? 520
      : 55;
    this.weatherAcc += rate * dt;
    while (this.weatherAcc >= 1) {
      this.weatherAcc -= 1;
      const x = p.x + (Math.random() - 0.5) * 26;
      const z = -Math.random() * 60 + 6;
      if (k === "snow") w.spawn(x, 6 + Math.random() * 9, z, (Math.random() - 0.5) * 1.2, -2 - Math.random(), (Math.random() - 0.5) * 0.6, 4, 0.9, 0.95, 1.0, 0);
      else if (k === "rain") w.spawn(x, 8 + Math.random() * 8, z, -1, -22, 0, 0.55, 0.35, 0.5, 0.8, 0);
      else if (k === "dust") w.spawn(p.x - 14, 0.3 + Math.random() * 4, z, 6 + Math.random() * 3, 0.2, 0, 2.4, 0.55, 0.4, 0.25, 0);
      else if (k === "motes") w.spawn(x, 0.5 + Math.random() * 6, z, (Math.random() - 0.5) * 0.6, 0.3 + Math.random() * 0.4, (Math.random() - 0.5) * 0.6, 3.2, 0.7, 1.6, 0.9, 0);
      else if (k === "leaves") w.spawn(x, 5 + Math.random() * 7, z, (Math.random() - 0.5) * 2.5, -1.5 - Math.random() * 1.5, (Math.random() - 0.5) * 1.2, 5, 0.9, 0.5, 0.15, 0);
      else if (k === "petals") w.spawn(x, 5 + Math.random() * 7, z, (Math.random() - 0.5) * 2.4, -1.2 - Math.random() * 1.2, (Math.random() - 0.5) * 1.1, 4.8, 1.3, 0.72, 0.92, 0);
      else if (k === "matrix") w.spawn(x, 1 + Math.random() * 8, z, 0, -2.2 - Math.random() * 1.8, 0, 2.2, 0.2, 2.0, 1.5, 0);
      else if (k === "stardust") w.spawn(x, 0.8 + Math.random() * 7, z, (Math.random() - 0.5) * 0.5, 0.25 + Math.random() * 0.4, (Math.random() - 0.5) * 0.5, 3.4, 1.9, 1.5, 0.6, 0);
      else if (k === "storm") w.spawn(x, 9 + Math.random() * 9, z, -2 - Math.random() * 2, -28 - Math.random() * 8, 0, 0.45, 0.3, 0.4, 0.7, 0);
      else w.spawn(x, 0.3 + Math.random() * 3, z, (Math.random() - 0.5) * 0.6, 0.8 + Math.random(), 0, 2.4, 2.2, 1.0, 0.3, 0);
    }
  }

  // ===================================================================== visuals
  private updateTOD(dt: number) {
    // time-of-day mode
    if (this.todMode !== "auto" && this.state !== "paused") {
      const targetKey = this.todMode === "sunset" ? 0 : this.todMode === "night" ? 1 : 2;
      const base = ((this.todCycle % 3) + 3) % 3;
      const diff = ((targetKey - base + 4.5) % 3) - 1.5;
      this.todCycle += diff * (1 - Math.exp(-2.2 * dt));
    }
    const t = this.tod;
    sampleTOD(this.todCycle, t);
    // refresh the reflection map when the day phase rolls over (cached across 3 normalized phases)
    const ph = ((Math.floor(this.todCycle + 0.5) % 3) + 3) % 3;
    if (ph !== this.envPhase) {
      this.envPhase = ph;
      this.buildEnvironmentMap(ph);
    }

    // zone / biome blending target
    const id = this.forced ?? (this.state === "menu" || this.state === "over" ? this.menuZone : this.zoneId);
    const b = BIOMES[id];
    const bio = this.bio;
    let k = 1 - Math.exp(-1.6 * dt);
    if (!this.bioInit) {
      this.bioInit = true;
      k = 1;
    }
    const night = t.night;
    const sk = b.sky;
    const tint = (c: number, keep: boolean) => this._tc.set(c).multiplyScalar(keep ? 1 : 1 - night * 0.7);
    if (sk) {
      bio.top.lerp(tint(sk.top, !!sk.keepNight), k);
      bio.mid.lerp(tint(sk.mid, !!sk.keepNight), k);
      bio.hor.lerp(tint(sk.hor, !!sk.keepNight), k);
      bio.k += (sk.k - bio.k) * k;
    } else bio.k += (0 - bio.k) * k;
    bio.fog.lerp(tint(b.fog, !!b.keepFogColor), k);
    bio.fogK += (b.fogK - bio.fogK) * k;
    bio.dark += (clamp(b.dark + this.tunnelK * 0.78, 0, 0.92) - bio.dark) * k;
    const tgtTun = this.inTunnel && (this.state === "playing" || this.state === "dying" || this.state === "paused") ? 1 : 0;
    this.tunnelK += (tgtTun - this.tunnelK) * (1 - Math.exp(-4 * dt));

    t.top.lerp(bio.top, bio.k);
    t.mid.lerp(bio.mid, bio.k);
    t.hor.lerp(bio.hor, bio.k);
    this.applySkyUniforms(this.sky, t);
    // sun direction follows time of day
    const e = t.elev;
    const s = Math.sqrt(Math.max(0, 1 - e * e));
    this.sunDir.set(-0.55 * s, e, -0.83 * s).normalize();
    (this.sky.mat.uniforms.uSunDir.value as THREE.Vector3).copy(this.sunDir);
    this.sky.mat.uniforms.uTime.value = this.time;
    this.sun.position.copy(this.sunDir).multiplyScalar(90).add(this._sunOff);

    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(t.hor).lerp(bio.fog, bio.fogK);
    fog.near = 60 - bio.dark * 42;
    fog.far = 235 - bio.dark * 120;
    const dk = bio.dark;
    this.sun.color.copy(t.sun);
    this.sun.intensity = t.sunInt * (1 - dk * 0.92);
    this.fill.color.copy(t.fill);
    this.fill.intensity = t.fillInt * (1 - dk * 0.5);
    this.hemi.color.copy(t.hemiSky);
    this.hemi.groundColor.copy(t.hemiGround);
    this.hemi.intensity = t.hemiInt * (1 - dk * 0.6);
    this.scene.environmentIntensity = t.env * (1 - dk * 0.8);
    this.renderer.toneMappingExposure = t.exposure * (1 + dk * 0.25);
    this.assets.setEmissive(Math.max(t.night, dk * 0.9));
    if (this.bloom) this.bloom.strength = 0.14 + Math.max(t.night, dk) * 0.14;
  }

  private updateCharacters(dt: number) {
    const p = this.player;
    const r = this.runner;
    let mode: PoseMode = "idle";
    let prog = 0;
    const menu = this.state === "menu" || this.state === "over";
    const playing = this.state === "playing" || this.state === "paused";
    const hover = this.power.hover > 0 && playing && this.skyMode === 0 && this.power.jet <= 0;
    if (this.state === "menu") mode = "showcase";
    if (this.state === "rewind") mode = "run";
    const rwMenu = this.state === "rewind" && this.rewindNext?.kind === "menu" && this.rewindT / REWIND_T > 0.55;
    this.stageK += ((menu || rwMenu ? 1 : 0) - this.stageK) * (1 - Math.exp(-5 * dt));
    if (playing && !p.grounded) this.airT += dt;
    else this.airT = 0;
    if (this.airT > 0) this.flipT = Math.min(1, this.flipT + dt / 0.62);
    else this.flipT = 0;
    if (this.state === "dying") {
      if (this.caughtDeath) {
        mode = "caught";
        prog = clamp(this.dyingT / 0.85, 0, 1);
      } else {
        mode = "fall";
        prog = Math.min(1, this.dyingT / (this.edgeFallDir !== 0 ? 0.65 : 0.35));
      }
    } else if (playing) {
      if (this.stumbleAnim > 0) mode = "stumble";
      else if (this.skyMode === 1) mode = "dive";
      else if (this.power.chute > 0 && !p.grounded) mode = "chute";
      else if (this.power.jet > 0) mode = "fly";
      else if (p.rolling > 0) {
        mode = "roll";
        prog = 1 - p.rolling / 0.62;
      } else if (hover) mode = "surf";
      else if (!p.grounded) mode = "jump";
      else mode = "run";
    }
    const pose: Pose = { mode, t: this.time, phase: p.phase, prog, tilt: p.tilt, vy: p.vy, speed: playing || this.state === "rewind" ? this.speed : 0, air: this.airT, flip: this.flipT };
    poseRunner(r, pose);
    r.jet.visible = this.power.jet > 0 && this.state !== "dying";
    r.board.visible = hover && this.state !== "dying";
    r.chute.visible = this.power.chute > 0 && this.state === "playing" && (this.skyMode === 2 || !p.grounded);
    if (r.chute.visible) {
      r.chute.rotation.z = -p.tilt * 0.15;
      const s = 0.9 + Math.sin(this.time * 3) * 0.02;
      r.chute.scale.set(s, 1, s);
    }
    if (r.board.visible) {
      // stylish hoverboard: banks + yaws into turns, pitches with the jump, kick-flips / shove-its in the air
      const e = this.flipT * this.flipT * (3 - 2 * this.flipT);
      const sway = Math.sin(this.time * 2.3);
      const yaw = -p.tilt * 0.55 + sway * 0.04 + (this.flipKind === 1 ? e * TAU : 0);
      const bank = -p.tilt * 0.75 + (this.flipKind === 0 ? e * TAU : 0);
      const pitch = clamp(-p.vy * 0.022, -0.4, 0.4) + (p.grounded ? Math.sin(this.time * 5.2) * 0.02 : 0);
      r.board.rotation.set(pitch, yaw, bank);
      r.board.position.y = p.grounded ? Math.sin(this.time * 5.2) * 0.015 : 0.02;
      r.board.children.forEach((c) => {
        if (c.name === "glow") (c as THREE.Sprite).material.opacity = 0.6 + Math.sin(this.time * 30) * 0.2;
      });
    }
    r.board.scale.setScalar(1);

    // yaw
    const showYaw = Math.PI + 0.45 + Math.sin(this.time * 0.5) * 0.12 + this.menuDrag;
    const targetYaw = menu || rwMenu ? showYaw : -p.tilt * 0.38;
    if (menu) {
      p.yaw = targetYaw;
    } else p.yaw += (targetYaw - p.yaw) * (1 - Math.exp(-(rwMenu ? 6 : 14) * dt));
    const lift = hover ? 0.22 + Math.sin(this.time * 5.2) * 0.02 : 0;
    const base = 0.4 * this.stageK;
    r.root.position.set(p.x + this.edgeBump, p.y + lift + base, 0);
    r.root.rotation.y = p.yaw;
    r.root.rotation.z = this.state === "dying" && this.edgeFallDir !== 0 ? -this.edgeFallDir * clamp(this.dyingT * 2.4, 0, 1.35) : 0;
    if (this.state === "dying") {
      r.pivot.position.y = this.caughtDeath ? 0.7 : 0.7 - Math.min(1, this.dyingT / 0.3) * 0.5;
    } else r.pivot.position.y = 0.7;

    // invulnerability blink (disabled under debug god-mode so the runner never disappears mid-preview)
    const blink = this.inv > 0 && !this.god && this.state === "playing" && this.power.jet <= 0 && this.skyMode === 0 && this.power.hover <= 0 && Math.floor(this.time * 18) % 2 === 0;
    const fps = this.view === "fps" && this.state === "playing";
    r.root.visible = !blink && !fps;

    // shield bubble
    this.shieldMesh.visible = this.shield > 0 && playing && !fps;
    if (this.shieldMesh.visible) {
      this.shieldMesh.position.set(p.x, p.y + 0.9 + lift, 0);
      const s = 1 + Math.sin(this.time * 5) * 0.03;
      this.shieldMesh.scale.set(s, s, s);
    }
    this.stage.visible = this.stageK > 0.02;
    this.stage.scale.setScalar(Math.max(0.01, this.stageK));
    if (this.stage.visible) this.stage.rotation.y += dt * 0.4;

    // guard
    if (menu) this.guard.root.visible = false;
    if (this.guard.root.visible) {
      const g = this.guard;
      if (this.state === "dying" && this.caughtDeath) {
        const gMode: PoseMode = this.dyingT < 0.18 ? "chase" : "catch";
        const gProg = clamp((this.dyingT - 0.18) / 0.8, 0, 1);
        poseRunner(g, { mode: gMode, t: this.time, phase: p.phase * 1.12 + 1, prog: gProg, tilt: 0, vy: 0, speed: this.speed });
        g.root.position.set(p.x + this.edgeBump * 0.5, 0, this.guardZ);
        g.root.rotation.y = 0;
      } else if (this.state === "dying" && this.edgeFallDir !== 0) {
        poseRunner(g, { mode: "idle", t: this.time, phase: p.phase, prog: clamp(this.dyingT * 2, 0, 1), tilt: 0, vy: 0, speed: 0 });
        g.root.position.set(clamp(p.x * 0.85, -3.2, 3.2), 0, Math.max(this.guardZ, 0.9));
        g.root.rotation.y = this.edgeFallDir * 0.55;
      } else {
        const chasing = this.stumbleT > 0 || this.chaserIntroT > 0;
        poseRunner(g, { mode: chasing ? "chase" : "run", t: this.time, phase: p.phase * 1.12 + 1, prog: 0, tilt: chasing ? p.tilt * 0.4 : 0, vy: 0, speed: this.speed });
        g.root.position.set(p.x * 0.88, 0, this.guardZ);
        g.root.rotation.y = 0;
      }
    }
  }

  private updateCamera(dt: number) {
    const aspect = this.w / this.h;
    const p = this.player;
    const rwU = clamp(this.rewindT / REWIND_T, 0, 1);
    const rwMenu = this.state === "rewind" && this.rewindNext?.kind === "menu" && rwU > 0.55;
    const menu = this.state === "menu" || this.state === "over" || rwMenu;
    const portraitK = clamp((1.25 - aspect) / 0.8, 0, 1);
    const vfov = 56 + portraitK * 16;
    const half = 5.7;
    const biome = BIOMES[this.forced ?? this.zoneId];
    const fpsActive = this.view === "fps" && this.state === "playing";
    const actionCam = this.view === "action";
    let dist = clamp(half / (Math.tan(THREE.MathUtils.degToRad(vfov) / 2) * aspect), 8.4, 17);
    if (actionCam) dist *= 0.72;
    const airK = this.skyMode > 0 ? 1 : 0;
    this.camY += (p.y - this.camY) * (1 - Math.exp(-(airK ? 3 : 5) * dt));

    const tp = this._tp;
    const tl = this._tl;
    let k = 3.2;
    if (menu) {
      const dd = this.state === "over" ? 5.8 : 4.7 + portraitK * 2.2;
      tp.set(Math.sin(0.12) * dd, 1.45, Math.cos(0.12) * dd);
      tl.set(0, 1.08, 0);
      if (this.state === "menu") {
        // slow cinematic drift around the runner
        tp.x += Math.sin(this.time * 0.33) * 0.6;
        tp.y += Math.sin(this.time * 0.23 + 1) * 0.1 + 0.05;
        tp.z += Math.sin(this.time * 0.19) * 0.25;
        tl.x += Math.sin(this.time * 0.17) * 0.18;
      }
      k = this.state === "rewind" ? 3 : 4.5;
      // shift the framing so the runner sits beside / above the UI
      const f = 1 - Math.exp(-4 * dt);
      this.showcaseNow.x += (this.showcase.x - this.showcaseNow.x) * f;
      this.showcaseNow.y += (this.showcase.y - this.showcaseNow.y) * f;
      this.camera.setViewOffset(this.w, this.h, (0.5 - this.showcaseNow.x) * this.w, (0.5 - this.showcaseNow.y) * this.h, this.w, this.h);
    } else {
      if (this.camera.view?.enabled) this.camera.clearViewOffset();
      const speedK = clamp(this.speed / MAX_SPEED, 0, 1);
      const lowY = actionCam ? 0.55 : 1;
      tp.set(p.x * 0.55, (3.2 + dist * 0.29) * lowY + this.camY * 0.42, dist - speedK * 0.4);
      tl.set(p.x * 0.4, 1.0 + this.camY * 0.75, -11);
      k = 6.5;
      if (this.skyMode > 0) {
        tp.set(p.x * 0.4, p.y + 4.2, dist * 0.8);
        tl.set(p.x * 0.4, p.y - 6, -20);
        k = 4;
      } else if (this.state === "dying" && this.caughtDeath) {
        // dramatic 3/4 side-rear camera showing both the Warden catching and the runner caught
        const sx = p.x > 0 ? -3.2 : 3.2;
        tp.set(p.x + sx, Math.max(p.y + 1.85, 1.85), 4.4);
        tl.set(p.x * 0.85, Math.max(p.y + 1.05, 1.05), 0.35);
        k = 5.5;
      } else if (this.state === "dying" && this.edgeFallDir !== 0) {
        // cinematic edge look-down over the Rift glass deck into the abyss
        tp.set(p.x * 0.6 + this.edgeFallDir * 2.5, Math.max(p.y + 5.2, 3.8), 6.2);
        tl.set(p.x, p.y + 0.5, -1.5);
        k = 5.0;
      }
      const cap = this.inTunnel ? 7.2 : biome?.camMax;
      if (cap && this.skyMode === 0) tp.y = Math.min(tp.y, cap);
    }
    const f = 1 - Math.exp(-k * dt);
    this.camPos.lerp(tp, f);
    this.camLook.lerp(tl, f);
    if (!Number.isFinite(this.camPos.x + this.camPos.y + this.camPos.z + this.camLook.x + this.camLook.y)) {
      this.camPos.set(3, 1.4, 3.4);
      this.camLook.set(0, 1, 0);
    }

    const sh = this.reducedMotion ? 0 : this.shake;
    const ox = (Math.sin(this.time * 61) * 0.6 + Math.sin(this.time * 37 + 1) * 0.4) * sh * 0.11;
    const oy = (Math.sin(this.time * 47 + 2) * 0.6 + Math.sin(this.time * 29) * 0.4) * sh * 0.09;
    this.shake = Math.max(0, this.shake - dt * 3.2);

    let targetFov = menu ? 38 + portraitK * 12 + (this.state === "menu" ? Math.sin(this.time * 0.4) * 1.2 : 0) : vfov + clamp(this.speed / MAX_SPEED, 0, 1) * 6 + (this.power.jet > 0 ? 5 : 0) + (this.skyMode === 1 ? 14 : 0) + (this.power.rift > 0 ? 4 : 0);
    if (this.state === "rewind" && !menu) targetFov += 10 * Math.sin(Math.PI * rwU);
    if (this.power.hover > 0 && this.state === "playing") targetFov += 3;
    if (this.state === "playing") targetFov += this.fovKick;
    if (fpsActive) {
      // ---- first person: eyes of the runner
      const wantEye = p.rolling > 0 ? 0.95 : 1.58;
      this.eyeH += (wantEye - this.eyeH) * (1 - Math.exp(-16 * dt));
      const bob = p.grounded && this.power.hover <= 0 ? Math.sin(p.phase * 2) * 0.045 * clamp(this.speed / 25, 0, 1) : 0;
      const eyeY = p.y + this.eyeH + bob + (this.power.hover > 0 ? 0.22 : 0);
      const pos = this._fpsPos.set(p.x + ox * 0.5, eyeY + oy * 0.5, -0.05);
      let pitch = 0;
      if (this.skyMode === 1) pitch = -14;
      else if (this.power.jet > 0) pitch = -2.5;
      else if (this.power.chute > 0) pitch = -1.5;
      const look = this._fpsLook.set(p.x * 0.8 - p.tilt * 2.2, eyeY - 0.08 + pitch, -16);
      this.camPos.copy(pos);
      this.camLook.copy(look);
      this.camera.position.copy(pos);
      this.camera.lookAt(look);
      this.camera.rotateZ(-p.tilt * 0.12);
      targetFov = 80 + clamp(this.speed / MAX_SPEED, 0, 1) * 10 + (this.skyMode === 1 ? 12 : 0);
    } else {
      this.camera.position.set(this.camPos.x + ox, this.camPos.y + oy, this.camPos.z);
      this.camera.lookAt(this.camLook);
      if (this.power.hover > 0 && this.state === "playing") this.camera.rotateZ(-p.tilt * 0.05);
    }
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
    if (this.ctxLost) return;
    const raw = (now - this.lastT) / 1000;
    this.lastT = now;
    if (!(raw > 0)) return;
    let dt = Math.min(raw, 1 / 20);
    // light smoothing of frame-time jitter keeps motion buttery
    if (Math.abs(dt - this.dtSm) < 0.012) this.dtSm += (dt - this.dtSm) * 0.5;
    else this.dtSm = dt;
    dt = this.dtSm;
    this.time += dt;

    try {
      this.tutTick(dt);
      switch (this.state) {
        case "playing": {
          // fixed-size sub-steps: collisions behave identically at any frame rate
          let rem = dt * this.timeScale;
          let n = 0;
          while (rem > 1e-5 && n++ < 8) {
            const st = Math.min(rem, 1 / 120 + 1e-4);
            this.updatePlaying(st);
            rem -= st;
            if (this.state !== "playing") break;
          }
          break;
        }
        case "dying":
          this.updateDying(dt);
          break;
        case "rewind":
          this.updateRewind(dt);
          break;
        case "menu": {
          const mdz = 3.6 * dt;
          this.scroll(mdz, dt);
          this.menuSpawn(dt);
          this.updateCoins(dt, mdz, 0.2, true);
          this.updateObstacleLogic(dt);
          if (this.todMode === "auto") this.todCycle += dt * 0.02;
          break;
        }
        case "over":
          this.sparks.update(dt, 0);
          this.dust.update(dt, 0);
          this.weather.update(dt, 0);
          this.spawnWeather(dt);
          if (this.todMode === "auto") this.todCycle += dt * 0.012;
          break;
        case "paused":
          break;
      }
      if (this.state === "playing") {
        let count = 0;
        for (const o of this.obstacles) {
          if (o.kind === "train" && o.extra > 0 && o.z - o.len / 2 < 40 && o.z + o.len / 2 > -200) {
            let entry = this.trainAudioList[count];
            if (!entry) entry = this.trainAudioList[count] = { x: 0, z: 0, v: 0, len: 0 };
            entry.x = laneX(o.lane);
            entry.z = o.z;
            entry.v = this.speed + o.extra;
            entry.len = o.len;
            count++;
          }
        }
        this.trainAudioList.length = count;
        audio.trains(this.trainAudioList);
      }
      this.updateTOD(dt);
      if (this.state !== "paused") {
        this.updateCharacters(dt);
        this.updateCamera(dt);
      }
      this.warmDecor(dt);
      if (this.coinsDirty) {
        this.coinMesh.instanceMatrix.needsUpdate = true;
        this.coinsDirty = false;
      }
    } catch (e) {
      if (!this.errored) {
        console.error("update error", e);
        this.errored = true;
        if (this.state === "playing") {
          this.pause();
          this.toast({ text: "SIMULATION PAUSED", sub: "Recovered from an unexpected error", color: "#ff7a7a" });
        }
      }
    }

    const q = QUALITY[this.quality];
    try {
      if (q.bloom && this.composer && this.perfTier < 1) this.composer.render(dt);
      else this.renderer.render(this.scene, this.camera);
    } catch (e) {
      console.error("render error", e);
      // permanent graceful fallback: never leave the player on a black frame
      this.composer = null;
      try {
        this.renderer.render(this.scene, this.camera);
      } catch {
        /* ignore */
      }
    }

    // adaptive resolution (ignore alt-tab / sleep frame spikes > 0.25s so quality doesn't spuriously drop)
    if (raw > 0.25) {
      this.perfAcc = 0;
      this.perfFrames = 0;
    } else {
      this.perfWarm += raw;
      if (this.perfWarm > 2.5 && this.state !== "paused") {
        this.perfAcc += raw;
        this.perfFrames++;
        if (this.perfAcc >= 1.0) {
          const fps = this.perfFrames / this.perfAcc;
          this.perfAcc = 0;
          this.perfFrames = 0;
          const cfgQ = QUALITY[this.quality];
          if (fps < 40 && this.perfTier < 1 && cfgQ.bloom) {
            // cheapest big win first: the bloom chain costs 5+ full-screen passes
            this.perfTier = 1;
            this.perfGood = 0;
          } else if (fps < 40 && this.dprScale > 0.6) {
            this.dprScale = Math.max(0.6, this.dprScale - 0.15);
            this.perfGood = 0;
            this.applyPixelRatio();
          } else if (fps < 36 && this.perfTier < 2 && cfgQ.shadow > 0) {
            // still struggling at reduced resolution: drop the shadow pass (re-enabled by picking a quality again)
            if (++this.perfLow >= 2) {
              this.perfLow = 0;
              this.perfTier = 2;
              this.setShadows(false);
            }
          } else if (fps > 56) {
            this.perfGood++;
            if (this.perfGood >= 5 && this.dprScale < 1) {
              this.dprScale = Math.min(1, this.dprScale + 0.1);
              this.perfGood = 0;
              this.applyPixelRatio();
            }
          } else this.perfGood = 0;
        }
      }
    }
  };

  /** debug / test hook */
  debug(cmd: string, arg?: unknown) {
    switch (cmd) {
      case "give":
        this.activate(arg as PickupKind);
        break;
      case "skip":
        this.distance += arg as number;
        break;
      case "portal":
        this.enterRift(typeof arg === "string" ? arg : undefined);
        break;
      case "drill":
        this.enterDrill(typeof arg === "string" ? arg : undefined);
        break;
      case "state":
        return {
          state: this.state,
          y: this.player.y,
          zone: this.zoneId,
          forced: this.forced,
          obstacles: this.obstacles.length,
          speed: this.speed,
          sky: this.skyMode,
          inTunnel: this.inTunnel,
          view: this.view,
          power: { ...this.power },
          flow: this.flowLvl,
          dist: this.distance,
          tut: this.tut ? { step: this.tut.step, phase: this.tut.phase, wait: this.tut.wait, need: this.tut.need } : null,
          passed: this.passedCount,
          charges: this.skyCharges,
          lane: this.player.lane,
          px: this.player.x,
          py: this.player.y,
          grounded: this.player.grounded,
          stumbleT: this.stumbleT,
          guardZ: this.guardZ,
          guardVisible: this.guard.root.visible,
          caughtDeath: this.caughtDeath,
          edgeFallDir: this.edgeFallDir,
          deathReason: this.deathReason,
          edgeFallBiome: !!BIOMES[this.forced ?? this.zoneId]?.edgeFall,
        };
      case "inv":
        this.god = true;
        break;
      case "menuzone":
        this.menuZone = arg as string;
        this.populateAllChunks();
        this.setWeather(BIOMES[this.menuZone].weather);
        break;
      case "skin":
        this.setSkin(arg as number);
        break;
      case "row": {
        for (let i = this.obstacles.length - 1; i >= 0; i--) this.releaseObstacle(i);
        for (const c of this.coins) c.alive = false;
        this.laneHold = [0, 0, 0];
    this.laneHolds = [[], [], []];
        this.heldLane = [false, false, false];
        const z0 = -34;
        const b = this.biomeAt(z0);
        const fn: Record<string, () => number> = {
          pit: () => this.rowPit(z0, 0.5),
          laser: () => this.rowLaser(z0, 0.5),
          swing: () => this.rowSwing(z0),
          vent: () => this.rowVent(z0, 0.5),
          drop: () => this.rowDrop(z0),
          skyfall: () => this.rowSkyFall(z0, 0.5),
          block: () => this.rowBlock(z0, 0.5),
          tunnel: () => this.rowTunnel(z0, b),
          trainwall: () => this.rowTrainWall(z0),
          climb: () => this.rowClimb(z0, 0.5),
          trainRequired: () => this.rowTrainRequired(z0, 0.5),
          portal: () => this.rowPortal(z0),
          train: () => this.rowTrain(z0, 0.5),
          oncoming: () => this.rowOncoming(z0, 0.5),
          express: () => this.rowMovers(z0, 0.5, true),
          crawler: () => this.rowMovers(z0, 0.5, false),
          barrels: () => this.rowBarrels(z0, 0.5),
          gate: () => this.rowGate(z0),
          sweeper: () => this.rowSweeper(z0),
          vehicles: () => this.rowVehicles(z0, 0.5),
          crates: () => this.rowCrates(z0, 0.5),
          jersey: () => this.rowJersey(z0, 0.5),
          beam: () => this.rowBeam(z0, 0.5),
          handcar: () => this.rowHandcar(z0, 0.5),
          yard: () => this.rowYard(z0),
          rockslide: () => this.rowRockslide(z0, 0.5),
          geyser: () => this.rowGeyser(z0, 0.5),
          freightroll: () => this.rowFreightRoll(z0, 0.5),
          station: () => this.rowStation(z0, 0.5),
          meteor: () => this.rowMeteorShower(z0, 0.5),
          saw: () => this.rowSaw(z0, 0.5),
          bomb: () => this.rowBomb(z0, 0.5),
          drone: () => this.rowDrone(z0, 0.5),
          press: () => this.rowPress(z0, 0.5),
          arc: () => this.rowArc(z0, 0.5),
          crossfire: () => this.rowCrossfire(z0, 0.5),
        };
        fn[arg as string]?.();
        break;
      }
      case "sim": {
        const n = Math.round((arg as number) * 30);
        for (let i = 0; i < n; i++) {
          const dt = 1 / 30;
          this.time += dt;
          if (this.state === "playing") {
            if (!(this.tut && this.tut.wait)) this.updatePlaying(dt);
          }
          else if (this.state === "dying") this.updateDying(dt);
          this.updateTOD(dt);
          this.updateCharacters(dt);
          this.updateCamera(dt);
        }
        return null;
      }
      case "lane":
        this.moveLane(arg as number);
        break;
      case "fly":
        this.tryFly();
        break;
      case "key": {
        window.dispatchEvent(new KeyboardEvent("keydown", { code: arg as string }));
        break;
      }
      case "pose":
        return this.runner.root.visible;
      case "rowtypes":
        return { n: { ...this.rowTypes }, m: { ...this.rowMeters } };
      case "kinds": {
        const m: Record<string, number> = {};
        for (const o of this.obstacles) m[o.kind] = (m[o.kind] ?? 0) + 1;
        return m;
      }
    }
    return null;
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.cleanup.forEach((f) => f());
    audio.stopMusic();
    this.clearDecorPool();
    for (const arr of this.pickupPool.values()) for (const m of arr) this.disposePickup(m);
    this.pickupPool.clear();
    this.envCache.forEach((rt) => rt.dispose());
    this.envCache.clear();
    this.pmremGen?.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
