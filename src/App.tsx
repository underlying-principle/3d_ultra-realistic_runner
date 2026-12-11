import { useCallback, useEffect, useRef, useState } from "react";
import { Game, type GameState, type HudData, type Quality, type RunResult, type TodMode, type TutorialInfo, type ViewMode } from "./game/Game";
import { audio } from "./game/audio";
import { preloadAvatars } from "./game/avatars";
import {
  defaultSave,
  bindPlatformEvents,
  flushSave,
  gameReady,
  levelStarted,
  levelPaused,
  levelResumed,
  levelFailed,
  initPlatform,
  loadRemoteSave,
  mergeSaves,
  setLoadingProgress,
  loadSave,
  persistSave,
  rewardedSupported,
  showInterstitial,
  showRewarded,
  platformLanguage,
  gotAchievement,
  type SaveData,
} from "./game/platform";
import { MISSION_TPLS, applyRunStats, awardCard, cardById, computeMods, grantReward, rollCard, scoreMultiplierForLevel, type MissionSlot, type Reward } from "./game/meta";
import { CardView, Coin, RewardModal, SoundIcon } from "./ui/common";
import Hud, { type ToastItem } from "./ui/Hud";
import MenuScreen from "./ui/MenuScreen";
import { Glyph } from "./ui/Glyph";

const EMPTY_HUD: HudData = {
  score: 0,
  coins: 0,
  best: 0,
  magnet: 0,
  jet: 0,
  x2: 0,
  boots: 0,
  hover: 0,
  dive: 0,
  chute: 0,
  drill: 0,
  rift: 0,
  caught: false,
  warn: [false, false, false],
  speedNorm: 0,
  flow: 1,
  flowFill: 0,
  shield: 0,
  hoverHits: 0,
  zone: "",
  zoneId: "city",
  todLabel: "SUNSET",
  todN: 0,
  alt: 0,
  inTunnel: false,
  sky: 3,
  edgeFall: false,
};

const QUALITIES: Quality[] = ["low", "medium", "high"];
const VIEWS: ViewMode[] = ["chase", "fps", "action"];
const MAX_STATS = ["flowMax", "score"];

const modsFor = (s: SaveData) => {
  const m = computeMods(s);
  m.score *= scoreMultiplierForLevel(s.level);
  return m;
};

interface FullResult extends RunResult {
  completed: MissionSlot[];
  leveledUp: boolean;
  newLevel: number;
  drop: string | null;
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
  } catch {
    return false;
  }
}

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [ready, setReady] = useState(false);
  const [bootKey, setBootKey] = useState(0);
  const [state, setState] = useState<GameState>("menu");
  const [hud, setHud] = useState<HudData>(EMPTY_HUD);
  const [save, setSave] = useState<SaveData>(() => loadSave());
  const saveRef = useRef(save);
  const [result, setResult] = useState<FullResult | null>(null);
  const [adBusy, setAdBusy] = useState(false);
  const [tutorial, setTutorial] = useState<TutorialInfo | null>(null);
  const [noAd, setNoAd] = useState(false);
  const [bootError, setBootError] = useState<{ kind: "webgl" | "error"; msg: string } | null>(null);
  const [ctxLost, setCtxLost] = useState(false);
  const [resumeCount, setResumeCount] = useState<number | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [flash, setFlash] = useState<{ color: string; key: number } | null>(null);
  const [reward, setReward] = useState<{ rewards: Reward[]; title: string } | null>(null);
  const [landscape, setLandscape] = useState(() => window.innerWidth / window.innerHeight > 1.15);
  const stateRef = useRef<GameState>("menu");
  const sheetOpenRef = useRef(false);
  const adBusyRef = useRef(false);
  const rewardRef = useRef(reward);
  const resumeTimerRef = useRef<number | undefined>(undefined);
  const toastId = useRef(0);
  const reviveCount = useRef(0);
  /** Playgama 2.2.4: a rewarded revive is offered at most once per attempt */
  const [adReviveUsed, setAdReviveUsed] = useState(false);
  const bank = useRef<{ coins: number; stats: Record<string, number>; distance: number; counted: boolean; completed: MissionSlot[]; leveledUp: boolean }>({
    coins: 0,
    stats: {},
    distance: 0,
    counted: false,
    completed: [],
    leveledUp: false,
  });
  adBusyRef.current = adBusy;
  rewardRef.current = reward;

  /** `persist: false` keeps the change in memory only (mid-run checkpoints): the next real save carries it */
  const updateSave = useCallback((patch: Partial<SaveData>, persist = true) => {
    const next = { ...saveRef.current, ...patch };
    saveRef.current = next;
    setSave(next);
    if (persist) persistSave(next);
  }, []);

  // ---------------------------------------------------------------- run banking
  const bankRun = useCallback(
    (r: RunResult, finalize = true, persist = true) => {
      const s = saveRef.current;
      const base = bank.current;
      const dCoins = Math.max(0, r.coins - base.coins);
      const delta: Record<string, number> = {};
      for (const k of Object.keys(r.stats)) delta[k] = MAX_STATS.includes(k) ? r.stats[k] : Math.max(0, r.stats[k] - (base.stats[k] ?? 0));
      const mr = applyRunStats({ ...s, coins: s.coins + dCoins }, delta);
      let cards = s.cards;
      let extraCoins = 0;
      let drop: string | null = null;
      const isFinal = finalize && !base.counted;
      if (isFinal && r.score > 1200 && Math.random() < 0.4) {
        drop = rollCard(Math.random() < 0.15 ? "rare" : "common");
        const aw = awardCard(cards, drop, 1);
        cards = aw.cards;
        extraCoins += aw.bonusCoins;
      }
      const nextCompleted = [...base.completed, ...mr.completed];
      const leveledUp = base.leveledUp || mr.leveledUp;
      const basePatch: Partial<SaveData> = {
        ...mr.save,
        coins: (mr.save.coins ?? s.coins + dCoins) + extraCoins,
        cards,
        best: Math.max(s.best, r.score),
        totalRuns: s.totalRuns + (isFinal ? 1 : 0),
        totalCoinsCollected: (s.totalCoinsCollected ?? 0) + dCoins,
        totalDistance: (s.totalDistance ?? 0) + Math.max(0, r.distance - base.distance),
      };
      bank.current = {
        coins: r.coins,
        stats: { ...r.stats },
        distance: r.distance,
        counted: finalize ? true : base.counted,
        completed: finalize ? [] : nextCompleted,
        leveledUp: finalize ? false : leveledUp,
      };
      updateSave(basePatch, persist || finalize);
      if (finalize) flushSave();
      return {
        completed: nextCompleted,
        leveledUp,
        newLevel: mr.save.level ?? s.level,
        drop,
      };
    },
    [updateSave]
  );

  // ---------------------------------------------------------------- boot
  useEffect(() => {
    let disposed = false;
    let game: Game | null = null;
    const syncGameToSave = (g: Game, s: SaveData) => {
      g.setSkin(s.skin);
      g.setBest(s.best);
      g.setQuality(s.quality);
      g.setMuted(s.muted);
      g.setView(s.view);
      g.setTod(s.tod);
      g.setBoardSkin(s.boardSkin);
      g.setMods(modsFor(s));
    };
    const bindPlatform = (g: Game | null) => {
      bindPlatformEvents({
        onAudio: (enabled) => audio.setPlatformMuted(!enabled),
        onPause: (paused) => {
          audio.hold("platform-pause", paused);
          if (paused && stateRef.current === "playing") g?.pause();
        },
      });
    };
    const boot = window.setTimeout(async () => {
      setBootError(null);
      const local = loadSave();
      await initPlatform(async () => {
        if (disposed) return;
        const langLate = platformLanguage();
        if (langLate) document.documentElement.lang = langLate;
        bindPlatform(gameRef.current);
        const synced = await loadRemoteSave(saveRef.current);
        if (disposed) return;
        const merged = mergeSaves(saveRef.current, synced);
        saveRef.current = merged;
        setSave(merged);
        persistSave(merged);
        if (gameRef.current) syncGameToSave(gameRef.current, merged);
      });
      const lang = platformLanguage();
      if (lang) document.documentElement.lang = lang;
      setLoadingProgress(8);
      // Resolve remote save BEFORE constructing Game & showing the menu so returning players
      // never overwrite cloud progress or replay the tutorial before cloud save loads.
      const initial = await loadRemoteSave(local);
      if (disposed) return;
      saveRef.current = initial;
      setSave(initial);
      try {
        await preloadAvatars();
        if (disposed) return;
        setLoadingProgress(35);
        game = new Game(
          mountRef.current!,
          {
            onHud: (h) => setHud(h),
            onState: (s) => {
              const prev = stateRef.current;
              stateRef.current = s;
              setState(s);
              if (s !== "paused") {
                if (resumeTimerRef.current !== undefined) {
                  window.clearTimeout(resumeTimerRef.current);
                  resumeTimerRef.current = undefined;
                }
                setResumeCount(null);
              }
              // Playgama v2 lifecycle: level_started / paused / resumed / failed
              if (s === "playing") (prev === "paused" ? levelResumed() : levelStarted());
              else if (s === "paused") levelPaused();
              else if (s === "over") levelFailed();
            },
            onGameOver: (r) => {
              try {
                const extra = bankRun(r, true);
                setResult({ ...r, ...extra });
                if (r.newBest) gotAchievement();
                if (extra.leveledUp) audio.levelUp();
              } catch (e) {
                console.error("onGameOver error", e);
                setResult({ ...r, completed: [], leveledUp: false, newLevel: saveRef.current.level, drop: null });
              }
            },
            onToast: (t) => {
              const id = ++toastId.current;
              setToasts((a) => [...a.slice(-2), { id, ...t }]);
              window.setTimeout(() => setToasts((a) => a.filter((x) => x.id !== id)), t.big ? 2600 : 1700);
            },
            onFlash: (color) => setFlash({ color, key: Date.now() }),
            onReward: (r) => updateSave(grantReward(saveRef.current, r)),
            onView: (v) => updateSave({ view: v }),
            onHoverRequest: () => {
              const s = saveRef.current;
              if (s.boards <= 0) return false;
              updateSave({ boards: s.boards - 1 });
              return true;
            },
            onQuit: (r) => {
              try {
                bankRun(r, true);
              } catch (e) {
                console.error("onQuit error", e);
              }
            },
            onTutorial: (t) => setTutorial(t),
            onTutorialDone: () => updateSave({ tutorialDone: true }),
            onContextLost: (lost) => setCtxLost(lost),
          },
          { quality: initial.quality, skin: initial.skin, best: initial.best, muted: initial.muted, view: initial.view, tod: initial.tod, boardSkin: initial.boardSkin, mods: modsFor(initial) }
        );
      } catch (e) {
        console.error(e);
        const msg = e instanceof Error ? e.message : String(e);
        setBootError({ kind: hasWebGL() ? "error" : "webgl", msg });
        return;
      }
      if (disposed) {
        game.destroy();
        return;
      }
      gameRef.current = game;
      // Headless-harness / debug hook. Gated behind ?debug so the public build
      // exposes no save-editing or god-mode console.
      if (new URLSearchParams(location.search).has("debug")) {
        (window as unknown as { __rr?: unknown }).__rr = { game, setSave: updateSave, audio };
      }
      bindPlatform(game);
      setReady(true);
      setLoadingProgress(100);
      // game_ready once the first playable frame is actually on screen and the loading overlay is gone
      requestAnimationFrame(() => requestAnimationFrame(() => !disposed && gameReady()));
    }, 60);
    return () => {
      disposed = true;
      window.clearTimeout(boot);
      if (resumeTimerRef.current !== undefined) window.clearTimeout(resumeTimerRef.current);
      game?.destroy();
      gameRef.current = null;
    };
  }, [bootKey, updateSave, bankRun]);

  // perks follow the equipped runner / cards / level
  useEffect(() => {
    gameRef.current?.setMods(modsFor(save));
  }, [save]);

  useEffect(() => {
    const onResize = () => setLandscape(window.innerWidth / window.innerHeight > 1.15);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // ---------------------------------------------------------------- music follows the screen
  const unlocked = useRef(false);
  useEffect(() => {
    const unlock = () => {
      if (unlocked.current) return;
      unlocked.current = true;
      audio.init();
      audio.setMuted(saveRef.current.muted);
      if (stateRef.current === "menu" || stateRef.current === "over") audio.menuMusic();
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);
  useEffect(() => {
    if (!unlocked.current) return;
    if (state === "menu" || state === "over") audio.menuMusic();
    // duck the music a little while a panel sits on top of it
    audio.musicLevel(state === "paused" || state === "over" ? 0.7 : 1);
  }, [state]);

  // ---------------------------------------------------------------- pause on blur + mid-run progress checkpointing
  useEffect(() => {
    const checkpoint = () => {
      if (stateRef.current === "playing" || stateRef.current === "paused") {
        const snap = gameRef.current?.snapshot();
        if (snap && (snap.coins > 0 || snap.distance > 0)) bankRun(snap, false);
      }
      flushSave();
    };
    const auto = () => {
      if (stateRef.current === "playing") gameRef.current?.pause();
      checkpoint();
    };
    const vis = () => {
      if (document.hidden) {
        auto();
        audio.hold("hidden", true);
      } else audio.hold("hidden", false);
    };
    // in-memory checkpoint only: Playgama flags storage that is written every few seconds;
    // it is persisted on run end, pause / tab hide, page hide and settings changes instead
    const periodic = window.setInterval(() => {
      if (stateRef.current === "playing") {
        const snap = gameRef.current?.snapshot();
        if (snap && (snap.coins > 0 || snap.distance > 0)) bankRun(snap, false, false);
      }
    }, 5000);
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("blur", auto);
    window.addEventListener("pagehide", checkpoint);
    return () => {
      window.clearInterval(periodic);
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("blur", auto);
      window.removeEventListener("pagehide", checkpoint);
    };
  }, [bankRun]);

  // ---------------------------------------------------------------- actions
  const play = useCallback(async () => {
    const g = gameRef.current;
    if (!g || adBusy) return;
    audio.init();
    audio.click();
    if (stateRef.current === "over") {
      setAdBusy(true);
      await showInterstitial(
        () => audio.hold("ad", true),
        () => audio.hold("ad", false)
      );
      setAdBusy(false);
    }
    setResult(null);
    setNoAd(false);
    setAdReviveUsed(false);
    reviveCount.current = 0;
    bank.current = { coins: 0, stats: {}, distance: 0, counted: false, completed: [], leveledUp: false };
    const s = saveRef.current;
    const tutorialRun = !s.tutorialDone;
    const head = !tutorialRun && s.useHead && s.headstarts > 0;
    if (head) updateSave({ headstarts: s.headstarts - 1 });
    g.setBest(s.best);
    g.setMods(modsFor(saveRef.current));
    g.start({ head, tutorial: tutorialRun });
  }, [adBusy, updateSave]);

  const toMenu = useCallback(async () => {
    if (adBusyRef.current) return;
    audio.click();
    if (stateRef.current === "over") {
      // natural pause: game over -> main menu (the Bridge decides whether an ad is due)
      setAdBusy(true);
      await showInterstitial(
        () => audio.hold("ad", true),
        () => audio.hold("ad", false)
      );
      setAdBusy(false);
    }
    audio.stopMusic();
    gameRef.current?.goMenu();
    setResult(null);
  }, []);

  const pause = useCallback(() => {
    audio.click();
    gameRef.current?.pause();
  }, []);
  const startResumeCountdown = useCallback((immediate = false) => {
    if (resumeTimerRef.current !== undefined) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = undefined;
    }
    if (immediate) {
      setResumeCount(null);
      gameRef.current?.resume();
      return;
    }
    audio.click();
    const step = (n: number) => {
      setResumeCount(n);
      if (n <= 0) {
        resumeTimerRef.current = undefined;
        setResumeCount(null);
        gameRef.current?.resume();
        return;
      }
      audio.click();
      resumeTimerRef.current = window.setTimeout(() => step(n - 1), 420);
    };
    step(3);
  }, []);
  const resume = useCallback(() => startResumeCountdown(false), [startResumeCountdown]);
  const quitToMenu = useCallback(() => {
    if (resumeTimerRef.current !== undefined) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = undefined;
    }
    setResumeCount(null);
    audio.click();
    gameRef.current?.quit();
  }, []);

  const keyCost = 1 << Math.min(reviveCount.current, 3);
  const reviveWithKey = useCallback(() => {
    const g = gameRef.current;
    const s = saveRef.current;
    const cost = 1 << Math.min(reviveCount.current, 3);
    if (!g || s.keys < cost) return;
    updateSave({ keys: s.keys - cost });
    reviveCount.current++;
    setResult(null);
    g.revive();
  }, [updateSave]);

  const revive = useCallback(async () => {
    const g = gameRef.current;
    if (!g || adBusy) return;
    setAdBusy(true);
    const ok = await showRewarded(
      () => audio.hold("ad", true),
      () => audio.hold("ad", false)
    );
    setAdBusy(false);
    if (ok) {
      setAdReviveUsed(true);
      reviveCount.current++;
      setResult(null);
      g.revive();
    } else {
      setNoAd(true);
      window.setTimeout(() => setNoAd(false), 2500);
    }
  }, [adBusy]);

  const toggleMute = useCallback(() => {
    const m = !saveRef.current.muted;
    audio.init();
    gameRef.current?.setMuted(m);
    updateSave({ muted: m });
    if (!m) audio.click();
  }, [updateSave]);

  const cycleQuality = useCallback(() => {
    const cur = QUALITIES.indexOf(saveRef.current.quality);
    const next = QUALITIES[(cur + 1) % QUALITIES.length];
    gameRef.current?.setQuality(next);
    updateSave({ quality: next });
    audio.click();
  }, [updateSave]);

  const setView = useCallback(
    (v: ViewMode) => {
      audio.click();
      gameRef.current?.setView(v);
      updateSave({ view: v });
    },
    [updateSave]
  );
  const cycleView = useCallback(() => setView(VIEWS[(VIEWS.indexOf(saveRef.current.view) + 1) % VIEWS.length]), [setView]);
  const setTod = useCallback(
    (t: TodMode) => {
      gameRef.current?.setTod(t);
      updateSave({ tod: t });
    },
    [updateSave]
  );

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const s = stateRef.current;
      const el = document.activeElement as HTMLElement | null;
      const tag = el?.tagName;
      const interactiveFocused = tag === "BUTTON" || tag === "A" || tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || el?.getAttribute("role") === "button";
      // Esc is reserved by the browser for exiting full screen (Playgama 1.5.2) — pause is P only
      if (e.code === "KeyP" && s === "playing") {
        gameRef.current?.pause();
        e.preventDefault();
      } else if (e.code === "KeyP" && s === "paused") {
        startResumeCountdown(false);
        e.preventDefault();
      } else if (e.code === "Enter" && s === "menu" && !adBusyRef.current && !rewardRef.current && !sheetOpenRef.current && !interactiveFocused) {
        e.preventDefault();
        void play();
      } else if ((e.code === "Enter" || e.code === "Space") && s === "over" && !adBusyRef.current && !interactiveFocused) {
        e.preventDefault();
        void play();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [play, startResumeCountdown]);

  const canRevive = rewardedSupported() && !adReviveUsed;
  const getGame = useCallback(() => gameRef.current, []);
  const reveal = useCallback((rewards: Reward[], title: string) => setReward({ rewards, title }), []);
  const onSheetOpen = useCallback((open: boolean) => {
    sheetOpenRef.current = open;
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0b1020] text-white">
      <div ref={mountRef} className="absolute inset-0" />

      {/* ------------------------------------------------ loading */}
      {!ready && !bootError && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-[radial-gradient(ellipse_at_center,#2a1f5c,#0b1020)]">
          <div className="title-font logo-grad px-4 text-center text-5xl sm:text-6xl">RAIL RUNNER 3D</div>
          <div className="h-2 w-56 overflow-hidden rounded-full bg-white/15">
            <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-yellow-300 to-orange-500" style={{ animation: "loader 1.1s ease-in-out infinite" }} />
          </div>
          <div className="text-sm tracking-widest text-white/60">BUILDING THE METRO…</div>
        </div>
      )}
      {bootError && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-[#0b1020] p-8 text-center">
          <div className="title-font logo-grad text-4xl sm:text-5xl">RAIL RUNNER 3D</div>
          <p className="max-w-md text-white/80">
            {bootError.kind === "webgl"
              ? "WebGL is required to play this game. Please enable hardware acceleration or try another browser."
              : `Could not start the game (${bootError.msg || "unexpected boot error"}).`}
          </p>
          <button onClick={() => setBootKey((k) => k + 1)} className="btn-blue mt-2 rounded-2xl px-6 py-2.5 text-sm font-black tracking-wider active:scale-95">
            RETRY
          </button>
        </div>
      )}
      {ctxLost && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-2 bg-black/80 p-6 text-center">
          <div className="title-font text-3xl text-yellow-300">GRAPHICS PAUSED</div>
          <p className="max-w-sm text-xs font-bold text-white/75">WebGL graphics context was interrupted by the browser. Restoring automatically…</p>
        </div>
      )}

      {/* ------------------------------------------------ screen flash (zone / dimension warps) */}
      {flash && <div key={flash.key} className="warp-flash pointer-events-none absolute inset-0 z-30" style={{ background: flash.color }} />}

      {/* ------------------------------------------------ rewind cinematic */}
      {ready && state === "rewind" && (
        <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
          <div className="rewind-fx absolute inset-0" />
          <div className="rewind-lines absolute inset-y-0 left-0" />
          <div className="title-font stroke-text absolute left-1/2 top-[14%] -translate-x-1/2 text-3xl tracking-[0.4em] text-cyan-100 fade-in">⏪ REWIND</div>
        </div>
      )}

      {/* ------------------------------------------------ menu */}
      {ready && state === "menu" && (
        <MenuScreen
          save={save}
          update={updateSave}
          play={() => void play()}
          adBusy={adBusy}
          game={getGame}
          reveal={reveal}
          landscape={landscape}
          toggleMute={toggleMute}
          cycleQuality={cycleQuality}
          setView={setView}
          setTod={setTod}
          onSheetOpen={onSheetOpen}
        />
      )}

      {/* ------------------------------------------------ HUD */}
      {ready && (state === "playing" || state === "paused" || state === "dying") && (
        <Hud
          hud={hud}
          best={save.best}
          paused={state === "paused"}
          dying={state === "dying"}
          view={save.view}
          boards={save.boards}
          toasts={toasts}
          tutorial={tutorial}
          onFly={() => gameRef.current?.tryFly()}
          onSkipTutorial={() => gameRef.current?.skipTutorial()}
          onPause={pause}
          onView={cycleView}
          onHover={() => gameRef.current?.tryHover()}
        />
      )}

      {/* ------------------------------------------------ pause */}
      {ready && state === "paused" && resumeCount === null && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/60 fade-in">
          <div className="panel pop-in flex w-[min(90vw,400px)] flex-col items-center gap-3 rounded-[2rem] p-5">
            <div className="title-font logo-grad text-5xl">PAUSED</div>
            <button onClick={resume} className="btn-play title-font w-full rounded-2xl py-3 text-3xl tracking-wider stroke-text">
              RESUME
            </button>
            <div className="grid w-full grid-cols-3 gap-1.5">
              {(["chase", "fps", "action"] as ViewMode[]).map((v) => (
                <button key={v} onClick={() => setView(v)} className={`rounded-xl py-2 text-[11px] font-black tracking-wider active:scale-95 ${save.view === v ? "btn-blue" : "btn-glass"}`}>
                  {v === "fps" ? <><Glyph e="👁" /> 1ST PERSON</> : v === "chase" ? <><Glyph e="🎥" /> CHASE</> : <><Glyph e="🎬" /> ACTION</>}
                </button>
              ))}
            </div>
            <div className="grid w-full grid-cols-4 gap-1.5">
              {(["auto", "day", "sunset", "night"] as TodMode[]).map((t) => (
                <button key={t} onClick={() => setTod(t)} className={`rounded-xl py-2 text-[11px] font-black tracking-wider active:scale-95 ${save.tod === t ? "btn-orange" : "btn-glass"}`}>
                  {t === "auto" ? <><Glyph e="🔄" /> AUTO</> : t === "day" ? <><Glyph e="☀" /> DAY</> : t === "sunset" ? <><Glyph e="🌇" /> DUSK</> : <><Glyph e="🌙" /> NIGHT</>}
                </button>
              ))}
            </div>
            <div className="flex w-full gap-3">
              <button onClick={toggleMute} className="btn-glass flex flex-1 items-center justify-center gap-2 rounded-2xl py-3 font-extrabold">
                <SoundIcon off={save.muted} /> {save.muted ? "OFF" : "ON"}
              </button>
              <button onClick={quitToMenu} className="btn-blue flex-1 rounded-2xl py-3 font-extrabold">
                MENU
              </button>
            </div>
          </div>
        </div>
      )}

      {ready && state === "paused" && resumeCount !== null && (
        <div onClick={() => startResumeCountdown(true)} className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-black/45">
          <div className="title-font logo-grad text-8xl drop-shadow">{resumeCount > 0 ? resumeCount : "GO!"}</div>
          <div className="text-xs font-extrabold tracking-widest text-white/75">TAP TO SKIP COUNTDOWN</div>
        </div>
      )}

      {/* ------------------------------------------------ game over */}
      {ready && state === "over" && result && (
        <div className="safe-pad absolute inset-0 z-20 flex items-center justify-center overflow-y-auto bg-gradient-to-b from-black/30 via-black/10 to-black/70 fade-in">
          <div className="panel pop-in relative my-auto flex w-[min(92vw,440px)] flex-col items-center gap-2.5 rounded-[2rem] p-4 sm:p-5">
            <button onClick={toMenu} aria-label="Close" className="absolute right-2.5 top-2.5 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/40 text-lg font-black text-white/85 ring-1 ring-white/25 active:scale-95">
              ✕
            </button>
            <div className="title-font text-4xl text-white stroke-text sm:text-5xl">
              {result.newBest ? "NEW RECORD!" : result.reason === "caught" ? "CAUGHT!" : result.reason === "fall" ? "INTO THE VOID!" : "DERAILED!"}
            </div>
            <div className="flex w-full flex-col items-center rounded-2xl bg-black/35 py-2.5">
              <div className="text-[11px] font-extrabold tracking-[0.3em] text-white/70">SCORE</div>
              <div className="title-font logo-grad text-6xl tabular-nums leading-none">{result.score.toLocaleString()}</div>
              <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm font-bold text-white/85">
                <span className="flex items-center gap-1.5">
                  <Coin /> +{result.coins}
                </span>
                <span><Glyph e="📏" /> {result.distance.toLocaleString()} m</span>
                <span><Glyph e="🏆" /> {result.best.toLocaleString()}</span>
                <span><Glyph e="🌊" /> x{result.stats.flowMax}</span>
              </div>
              {result.zone && <div className="mt-1 text-[11px] font-bold tracking-widest text-white/60"><Glyph e="📍" /> {result.zone}</div>}
            </div>

            {(result.rewards.length > 0 || result.drop) && (
              <div className="flex w-full flex-wrap items-center justify-center gap-2 rounded-2xl bg-white/8 p-2 text-xs font-bold">
                {result.rewards.map((r, i) => (
                  <span key={i} className="rounded-full bg-black/40 px-2.5 py-1">
                    <Glyph e={r.icon} /> {r.label}
                  </span>
                ))}
                {result.drop && (
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black tracking-widest text-yellow-300">CARD DROP!</span>
                    <div className="w-[92px]">
                      <CardView id={result.drop} copies={save.cards[result.drop] ?? 1} small />
                    </div>
                  </div>
                )}
              </div>
            )}

            {result.leveledUp && (
              <div className="reveal w-full rounded-2xl bg-gradient-to-r from-violet-600 to-fuchsia-500 py-2 text-center">
                <div className="title-font text-2xl">LEVEL UP! LV {result.newLevel}</div>
                <div className="text-xs font-bold">Score bonus x{scoreMultiplierForLevel(result.newLevel).toFixed(1)} · +300 coins</div>
              </div>
            )}

            <div className="flex w-full flex-col gap-1">
              {save.missions.map((m, i) => {
                const t = MISSION_TPLS.find((x) => x.id === m.tpl) ?? MISSION_TPLS[0];
                const justDone = result.completed.some((c) => c.tpl === m.tpl && c.target === m.target);
                return (
                  <div key={i} className={`rounded-xl px-2.5 py-1.5 ${justDone ? "bg-green-600/35 ring-1 ring-green-400" : "bg-black/30"}`}>
                    <div className="flex items-center justify-between text-[11px] font-black">
                      <span>
                        <Glyph e={m.done ? "✅" : t.icon} /> {t.text(m.target)}
                      </span>
                      <span>{justDone ? <>+{m.coins} <Glyph e="🪙" /></> : `${Math.floor(m.progress)}/${m.target}`}</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/15">
                      <div className="h-full rounded-full bg-gradient-to-r from-yellow-300 to-orange-500" style={{ width: `${Math.min(100, (m.progress / m.target) * 100)}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>

            {save.keys >= keyCost && (
              <button onClick={reviveWithKey} className="btn-orange pulse flex w-full items-center justify-center gap-2 rounded-2xl py-2.5 text-lg font-black tracking-wide">
                <Glyph e="🔑" /> USE {keyCost} KEY{keyCost > 1 ? "S" : ""} · CONTINUE <span className="text-xs opacity-80">({save.keys} owned)</span>
              </button>
            )}
            {canRevive && (
              <button onClick={() => void revive()} disabled={adBusy} className="btn-blue flex w-full items-center justify-center gap-2 rounded-2xl py-2.5 text-base font-black tracking-wide disabled:opacity-60">
                ▶ WATCH AD · CONTINUE RUN
              </button>
            )}
            {noAd && <div className="text-xs font-bold text-yellow-200">No ad available right now – try again later.</div>}
            <button onClick={() => void play()} disabled={adBusy} className="btn-play title-font w-full rounded-2xl py-2.5 text-3xl tracking-wider stroke-text disabled:opacity-60">
              {adBusy ? "…" : "PLAY AGAIN"}
            </button>
            <button onClick={toMenu} className="btn-glass w-full rounded-2xl py-2 text-sm font-extrabold tracking-widest">
              MAIN MENU
            </button>
          </div>
        </div>
      )}

      {reward && <RewardModal rewards={reward.rewards.map((r) => (r.kind === "card" ? { ...r, label: cardById(r.id!).name, icon: cardById(r.id!).icon } : r))} title={reward.title} onClose={() => setReward(null)} />}
    </div>
  );
}

export { defaultSave };
