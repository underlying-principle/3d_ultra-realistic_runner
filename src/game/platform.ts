import { newMissionSet, type MissionSlot } from "./meta";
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
}

const KEY = "rail_runner_save_v1";

export const defaultSave = (): SaveData => ({
  coins: 0,
  best: 0,
  totalRuns: 0,
  skin: 0,
  owned: [0],
  muted: false,
  quality: "medium",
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
});

let bridgeReady = false;

function bridge(): any | null {
  return bridgeReady ? window.bridge ?? null : null;
}

export async function initPlatform(): Promise<void> {
  try {
    const b = window.bridge;
    if (!b || typeof b.initialize !== "function") return;
    await Promise.race([
      b.initialize(),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 4000)),
    ]);
    bridgeReady = true;
  } catch {
    bridgeReady = false;
  }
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
  let data = defaultSave();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) data = { ...data, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return data;
}

export async function loadRemoteSave(local: SaveData): Promise<SaveData> {
  const b = bridge();
  if (!b?.storage) return local;
  try {
    const remote = await Promise.race([
      b.storage.get(KEY),
      new Promise((res) => setTimeout(() => res(null), 2500)),
    ]);
    if (typeof remote === "string" && remote.length > 2) {
      const parsed = JSON.parse(remote) as SaveData;
      // keep whichever progress is further along
      if ((parsed.totalCoinsCollected ?? 0) > (local.totalCoinsCollected ?? 0) || parsed.best > local.best) {
        return { ...defaultSave(), ...parsed };
      }
    }
  } catch {
    /* ignore */
  }
  return local;
}

export function persistSave(data: SaveData) {
  const raw = JSON.stringify(data);
  // Playgama requirement: saves go through Bridge storage on the portal;
  // localStorage is only the fallback for local / offline play
  if (bridge()?.storage) {
    try {
      bridge().storage.set(KEY, raw);
    } catch {
      /* ignore */
    }
    return;
  }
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
