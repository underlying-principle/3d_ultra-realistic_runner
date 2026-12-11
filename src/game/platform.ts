import { MISSION_TPLS, newMission, newMissionSet, type MissionSlot } from "./meta";
// Playgama Bridge integration + persistent save data.
// Everything is defensive: the game runs fine outside the Playgama portal.

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    bridge?: any;
  }
}

export interface SaveData {
  coins: number;
  best: number;
  totalRuns: number;
  skin: number;
  owned: number[];
  muted: boolean;
  quality: "low" | "medium" | "high";
  tutorialDone: boolean;
  totalCoinsCollected: number;
  // --- v2 progression
  keys: number;
  boards: number;
  headstarts: number;
  ownedBoards: number[];
  boardSkin: number;
  useHead: boolean;
  cards: Record<string, number>;
  equipped: string[];
  missions: MissionSlot[];
  level: number;
  setDone: number;
  lastDaily: string;
  dailyStreak: number;
  view: "chase" | "fps" | "action";
  tod: "auto" | "day" | "sunset" | "night";
  totalDistance: number;
  updatedAt?: number;
}

const KEY = "rail_runner_save_v1";

function detectDefaultQuality(): "low" | "medium" {
  try {
    const cores = navigator.hardwareConcurrency || 4;
    const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
    const coarse = window.matchMedia?.("(pointer: coarse)").matches === true;
    if (cores <= 4 || (mem !== undefined && mem <= 4) || (coarse && cores <= 6)) return "low";
  } catch {
    /* ignore */
  }
  return "medium";
}

export const defaultSave = (): SaveData => ({
  coins: 0,
  best: 0,
  totalRuns: 0,
  skin: 0,
  owned: [0],
  muted: false,
  quality: detectDefaultQuality(),
  tutorialDone: false,
  totalCoinsCollected: 0,
  keys: 2,
  boards: 2,
  headstarts: 1,
  ownedBoards: [0],
  boardSkin: 0,
  useHead: false,
  cards: {},
  equipped: [],
  missions: newMissionSet(1),
  level: 1,
  setDone: 0,
  lastDaily: "",
  dailyStreak: 0,
  view: "chase",
  tod: "auto",
  totalDistance: 0,
  updatedAt: 0,
});

function sanitizeSave(raw: Partial<SaveData>): SaveData {
  const base = defaultSave();
  const s: SaveData = { ...base, ...raw };
  s.owned = Array.from(new Set([0, ...(Array.isArray(s.owned) ? s.owned : [])])).filter((n) => Number.isInteger(n) && n >= 0);
  s.ownedBoards = Array.from(new Set([0, ...(Array.isArray(s.ownedBoards) ? s.ownedBoards : [])])).filter((n) => Number.isInteger(n) && n >= 0);
  s.cards = s.cards && typeof s.cards === "object" ? { ...s.cards } : {};
  s.equipped = Array.isArray(s.equipped) ? s.equipped.slice(0, 3) : [];
  s.level = Math.max(1, Math.floor(s.level || 1));
  const rawMissions = Array.isArray(s.missions) && s.missions.length === 3 ? s.missions : null;
  if (!rawMissions) {
    s.missions = newMissionSet(s.level);
    s.setDone = 0;
  } else {
    const usedIds: string[] = [];
    s.missions = rawMissions.map((m) => {
      const tpl = MISSION_TPLS.find((x) => x.id === m?.tpl);
      if (!tpl) {
        const rep = newMission(s.level, usedIds);
        usedIds.push(rep.tpl);
        return rep;
      }
      usedIds.push(tpl.id);
      const target = Math.min(tpl.maxTarget ?? Infinity, Math.max(1, Math.floor(m.target || tpl.base)));
      const progress = Math.min(target, Math.max(0, Number(m.progress) || 0));
      const done = !!m.done || progress >= target;
      return { tpl: tpl.id, target, progress: done ? target : progress, done, coins: Math.max(40, Math.floor(m.coins || 120)), keys: Math.max(0, Math.floor(m.keys || 0)) };
    });
    s.setDone = s.missions.filter((m) => m.done).length;
  }
  return s;
}

let bridgeReady = false;
let pendingSavePayload: string | null = null;
let saveDebounce: number | undefined;
let initPromise: Promise<void> | null = null;
const lateReady: Array<() => void> = [];

function bridge(): any | null {
  return bridgeReady ? window.bridge ?? null : null;
}

/** true when the Playgama Bridge is initialised (saves then go through bridge.storage only) */
export function hasBridge(): boolean {
  return !!bridge();
}

/**
 * Playgama required step 2: the SDK script is the first, synchronous <script> in index.html and
 * initialize() finishes before the game loads or draws anything. main.tsx awaits this before React
 * mounts; later callers get the same promise. A slow portal (> 6 s) does not block the game forever:
 * it starts with local defaults and `onLateReady` callbacks run once the Bridge does come up.
 */
export function initPlatform(onLateReady?: () => void): Promise<void> {
  if (onLateReady && !bridgeReady) lateReady.push(onLateReady);
  if (initPromise) return initPromise;
  initPromise = (async () => {
    try {
      const b = window.bridge;
      if (!b || typeof b.initialize !== "function") return;
      const initP = Promise.resolve(b.initialize());
      let timedOut = false;
      await Promise.race([
        initP.then(() => {
          bridgeReady = true;
        }),
        new Promise<void>((res) =>
          setTimeout(() => {
            timedOut = true;
            res();
          }, 6000)
        ),
      ]);
      if (timedOut) {
        initP.then(
          () => {
            bridgeReady = true;
            for (const f of lateReady.splice(0)) f();
          },
          () => {
            bridgeReady = false;
          }
        );
      }
    } catch {
      bridgeReady = false;
    }
  })();
  return initPromise;
}

/** report asset-loading progress to the platform UI (Playgama required step) */
export function setLoadingProgress(pct: number) {
  try {
    bridge()?.setGameLoadingProgress?.(Math.max(0, Math.min(100, Math.round(pct))));
  } catch {
    /* ignore */
  }
}

export function loadSave(): SaveData {
  // Playgama 3.2.1: on the portal progress lives only in bridge.storage (see loadRemoteSave);
  // localStorage is used solely when the game runs without the Bridge (local dev / file preview)
  if (window.bridge) return defaultSave();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return sanitizeSave(JSON.parse(raw) as Partial<SaveData>);
  } catch {
    /* ignore */
  }
  return defaultSave();
}

export function mergeSaves(aRaw: SaveData, bRaw: SaveData): SaveData {
  const a = sanitizeSave(aRaw);
  const b = sanitizeSave(bRaw);
  const aTs = a.updatedAt ?? 0;
  const bTs = b.updatedAt ?? 0;
  const aRich = a.totalRuns + (a.lastDaily ? 1 : 0) + a.owned.length + Object.keys(a.cards).length;
  const bRich = b.totalRuns + (b.lastDaily ? 1 : 0) + b.owned.length + Object.keys(b.cards).length;
  const newer = bTs !== aTs ? (bTs > aTs ? b : a) : bRich > aRich ? b : a;
  const cards: Record<string, number> = { ...a.cards };
  for (const [k, v] of Object.entries(b.cards)) cards[k] = Math.max(cards[k] ?? 0, v ?? 0);
  const useBMissions = b.level !== a.level ? b.level > a.level : b.setDone !== a.setDone ? b.setDone > a.setDone : newer === b;
  const priM = useBMissions ? b : a;
  const secM = useBMissions ? a : b;
  const missions = priM.missions.map((m, i) => {
    const o = secM.missions[i];
    if (priM.level === secM.level && o && o.tpl === m.tpl) {
      const progress = Math.min(m.target, Math.max(m.progress, o.progress));
      const done = m.done || o.done || progress >= m.target;
      return { ...m, progress: done ? m.target : progress, done };
    }
    return m;
  });
  return sanitizeSave({
    ...newer,
    best: Math.max(a.best, b.best),
    totalRuns: Math.max(a.totalRuns, b.totalRuns),
    totalCoinsCollected: Math.max(a.totalCoinsCollected, b.totalCoinsCollected),
    totalDistance: Math.max(a.totalDistance, b.totalDistance),
    tutorialDone: a.tutorialDone || b.tutorialDone,
    owned: Array.from(new Set([...a.owned, ...b.owned])),
    ownedBoards: Array.from(new Set([...a.ownedBoards, ...b.ownedBoards])),
    cards,
    level: Math.max(a.level, b.level),
    missions,
    setDone: missions.filter((m) => m.done).length,
    updatedAt: Math.max(aTs, bTs),
  });
}

export async function loadRemoteSave(local: SaveData): Promise<SaveData> {
  const b = bridge();
  if (!b?.storage) return local;
  try {
    // one storage.get([...]) call for every key at startup (required step 4)
    const res = await Promise.race([
      Promise.resolve(b.storage.get([KEY])),
      new Promise((r) => setTimeout(() => r(null), 3000)),
    ]);
    const remote = Array.isArray(res) ? res[0] : res;
    const parsed = typeof remote === "string" ? (remote.length > 2 ? JSON.parse(remote) : null) : remote && typeof remote === "object" ? remote : null;
    if (parsed) return mergeSaves(local, parsed as SaveData);
  } catch {
    /* ignore */
  }
  return local;
}

export function flushSave() {
  if (saveDebounce !== undefined) {
    window.clearTimeout(saveDebounce);
    saveDebounce = undefined;
  }
  const payload = pendingSavePayload;
  if (!payload) return;
  pendingSavePayload = null;
  const st = bridge()?.storage;
  if (st?.set) {
    try {
      Promise.resolve(st.set([KEY], [payload])).catch(() => {
        /* ignore */
      });
    } catch {
      /* ignore */
    }
  }
}

export function persistSave(data: SaveData) {
  const stamped: SaveData = { ...data, updatedAt: Date.now() };
  const raw = JSON.stringify(stamped);
  if (bridge()?.storage) {
    // Bridge only (no localStorage on the portal); bursts of changes coalesce into one write
    pendingSavePayload = raw;
    if (saveDebounce !== undefined) window.clearTimeout(saveDebounce);
    saveDebounce = window.setTimeout(flushSave, 1500);
    return;
  }
  if (window.bridge) return; // Bridge present but not initialised yet: never bypass it
  try {
    localStorage.setItem(KEY, raw);
  } catch {
    /* ignore */
  }
}

export function gameReady() {
  sendPlatformMessage("game_ready");
}

// --- lifecycle reporting (Bridge v2 message set: level_started / paused / resumed / failed) ---
export function levelStarted() {
  sendPlatformMessage("level_started");
}
export function levelPaused() {
  sendPlatformMessage("level_paused");
}
export function levelResumed() {
  sendPlatformMessage("level_resumed");
}
export function levelFailed() {
  sendPlatformMessage("level_failed");
}

/** host language for localization decisions (Playgama required step: read after init) */
export function platformLanguage(): string | null {
  try {
    return bridge()?.platform?.language ?? null;
  } catch {
    return null;
  }
}

function sendPlatformMessage(msg: string) {
  try {
    bridge()?.platform?.sendMessage(msg);
  } catch {
    /* ignore */
  }
}

/** bridge.device.type ("mobile" | "tablet" | "desktop" | "tv") once the Bridge is initialised, else null */
export function platformDeviceType(): string | null {
  try {
    const t = bridge()?.device?.type;
    return typeof t === "string" && t ? t : null;
  } catch {
    return null;
  }
}

/** touch controls / touch hints: the platform's device type first, the pointer media query outside the portal */
export function isTouchDevice(): boolean {
  const t = platformDeviceType();
  if (t) return t === "mobile" || t === "tablet";
  try {
    return window.matchMedia?.("(pointer: coarse)").matches === true;
  } catch {
    return false;
  }
}

/** a notable moment (new personal best): relayed to platforms that track it */
export function gotAchievement() {
  sendPlatformMessage("player_got_achievement");
}

export function rewardedSupported(): boolean {
  try {
    return !!bridge()?.advertisement?.isRewardedSupported;
  } catch {
    return false;
  }
}

export async function showInterstitial(onOpen?: () => void, onClose?: () => void): Promise<void> {
  const b = bridge();
  if (!b?.advertisement || !b.advertisement.isInterstitialSupported) return;
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try {
        b.advertisement.off?.(b.EVENT_NAME.INTERSTITIAL_STATE_CHANGED, handler);
      } catch {
        /* ignore */
      }
      onClose?.();
      resolve();
    };
    const handler = (state: string) => {
      if (state === "opened") onOpen?.();
      if (state === "closed" || state === "failed") finish();
    };
    try {
      b.advertisement.on(b.EVENT_NAME.INTERSTITIAL_STATE_CHANGED, handler);
      b.advertisement.showInterstitial();
    } catch {
      finish();
    }
    setTimeout(finish, 45_000);
  });
}

export async function showRewarded(onOpen?: () => void, onClose?: () => void): Promise<boolean> {
  const b = bridge();
  if (!b?.advertisement || !b.advertisement.isRewardedSupported) return false;
  return new Promise<boolean>((resolve) => {
    let rewarded = false;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try {
        b.advertisement.off?.(b.EVENT_NAME.REWARDED_STATE_CHANGED, handler);
      } catch {
        /* ignore */
      }
      onClose?.();
      resolve(rewarded);
    };
    const handler = (state: string) => {
      if (state === "opened") onOpen?.();
      if (state === "rewarded") rewarded = true;
      if (state === "closed" || state === "failed") finish();
    };
    try {
      b.advertisement.on(b.EVENT_NAME.REWARDED_STATE_CHANGED, handler);
      b.advertisement.showRewarded("revive");
    } catch {
      finish();
    }
    setTimeout(finish, 120_000);
  });
}

/**
 * Playgama requires the game to mute / pause whenever the platform says so (ads, tab switches, host pause).
 * The initial values must be applied manually - the events only fire on later changes.
 */
export function bindPlatformEvents(h: { onAudio: (enabled: boolean) => void; onPause: (paused: boolean) => void }) {
  const b = bridge();
  if (!b?.platform) return;
  try {
    if (b.platform.isAudioEnabled === false) h.onAudio(false);
    b.platform.on?.(b.EVENT_NAME.AUDIO_STATE_CHANGED, (enabled: boolean) => h.onAudio(!!enabled));
    b.platform.on?.(b.EVENT_NAME.PAUSE_STATE_CHANGED, (paused: boolean) => h.onPause(!!paused));
  } catch {
    /* ignore */
  }
}
