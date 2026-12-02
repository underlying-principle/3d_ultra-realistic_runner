import { useCallback, useEffect, useRef, useState } from "react";
import { Game, type GameState, type HudData, type Quality, type RunResult } from "./game/Game";
import { SKINS } from "./game/models";
import { audio } from "./game/audio";
import {
  defaultSave,
  gameReady,
  gameplayStarted,
  gameplayStopped,
  initPlatform,
  loadRemoteSave,
  loadSave,
  persistSave,
  rewardedSupported,
  showInterstitial,
  showRewarded,
  type SaveData,
} from "./game/platform";

const EMPTY_HUD: HudData = {
  score: 0,
  coins: 0,
  best: 0,
  magnet: 0,
  jet: 0,
  x2: 0,
  boots: 0,
  caught: false,
  warn: [false, false, false],
  speedNorm: 0,
};

const QUALITIES: Quality[] = ["low", "medium", "high"];

function Coin({ className = "" }: { className?: string }) {
  return <span className={`coin-icon ${className}`} />;
}

function IconBtn({ onClick, children, label }: { onClick: () => void; children: React.ReactNode; label: string }) {
  return (
    <button
      aria-label={label}
      onClick={onClick}
      className="btn-glass flex h-11 w-11 items-center justify-center rounded-2xl text-white active:scale-95 sm:h-12 sm:w-12"
    >
      {children}
    </button>
  );
}

const SoundIcon = ({ off }: { off: boolean }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M11 5 6 9H3v6h3l5 4V5Z" fill="currentColor" />
    {off ? (
      <>
        <path d="m16 9 5 6" />
        <path d="m21 9-5 6" />
      </>
    ) : (
      <>
        <path d="M15.5 8.5a5 5 0 0 1 0 7" />
        <path d="M18.5 5.5a9 9 0 0 1 0 13" />
      </>
    )}
  </svg>
);

const PauseIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
    <rect x="5" y="4" width="5" height="16" rx="1.5" />
    <rect x="14" y="4" width="5" height="16" rx="1.5" />
  </svg>
);

const GfxIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3 3 8l9 5 9-5-9-5Z" />
    <path d="m3 13 9 5 9-5" />
    <path d="m3 17.5 9 5 9-5" opacity=".5" />
  </svg>
);

const POWER_META: Array<{ key: "magnet" | "jet" | "x2" | "boots"; label: string; color: string }> = [
  { key: "magnet", label: "MAGNET", color: "#ff3b4a" },
  { key: "jet", label: "JETPACK", color: "#ffb52b" },
  { key: "x2", label: "SCORE x2", color: "#ffd23b" },
  { key: "boots", label: "SUPER JUMP", color: "#35e0ff" },
];

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<GameState>("menu");
  const [hud, setHud] = useState<HudData>(EMPTY_HUD);
  const [save, setSave] = useState<SaveData>(() => loadSave());
  const saveRef = useRef(save);
  const [result, setResult] = useState<RunResult | null>(null);
  const [revived, setRevived] = useState(false);
  const [adBusy, setAdBusy] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [noAd, setNoAd] = useState(false);
  const runsSinceAd = useRef(0);
  const stateRef = useRef<GameState>("menu");
  const [skinView, setSkinView] = useState(save.skin);
  const [webglError, setWebglError] = useState(false);

  const updateSave = useCallback((patch: Partial<SaveData>) => {
    const next = { ...saveRef.current, ...patch };
    saveRef.current = next;
    setSave(next);
    persistSave(next);
  }, []);

  // ---------------------------------------------------------------- boot
  useEffect(() => {
    let disposed = false;
    let game: Game | null = null;
    const boot = window.setTimeout(async () => {
      const local = loadSave();
      try {
        game = new Game(
          mountRef.current!,
          {
            onHud: (h) => setHud(h),
            onState: (s) => {
              stateRef.current = s;
              setState(s);
              if (s === "playing") gameplayStarted();
              else gameplayStopped();
            },
            onGameOver: (r) => {
              const s = saveRef.current;
              updateSave({
                coins: s.coins + r.coins,
                best: Math.max(s.best, r.score),
                totalRuns: s.totalRuns + 1,
                totalCoinsCollected: (s.totalCoinsCollected ?? 0) + r.coins,
              });
              setResult(r);
            },
          },
          { quality: local.quality, skin: local.skin, best: local.best, muted: local.muted }
        );
      } catch (e) {
        console.error(e);
        setWebglError(true);
        return;
      }
      if (disposed) {
        game.destroy();
        return;
      }
      gameRef.current = game;
      setReady(true);
      await initPlatform();
      const merged = await loadRemoteSave(saveRef.current);
      if (disposed) return;
      if (merged !== saveRef.current) {
        saveRef.current = merged;
        setSave(merged);
        setSkinView(merged.skin);
        game.setSkin(merged.skin);
        game.setBest(merged.best);
        game.setQuality(merged.quality);
        game.setMuted(merged.muted);
      }
      gameReady();
    }, 60);
    return () => {
      disposed = true;
      window.clearTimeout(boot);
      game?.destroy();
      gameRef.current = null;
    };
  }, [updateSave]);

  // ---------------------------------------------------------------- pause on blur
  useEffect(() => {
    const auto = () => {
      if (stateRef.current === "playing") gameRef.current?.pause();
    };
    const vis = () => {
      if (document.hidden) {
        auto();
        audio.suspend(true);
      } else audio.suspend(false);
    };
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("blur", auto);
    return () => {
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("blur", auto);
    };
  }, []);

  // ---------------------------------------------------------------- actions
  const play = useCallback(async () => {
    const g = gameRef.current;
    if (!g || adBusy) return;
    audio.init();
    audio.click();
    // interstitial every 3rd run (only on Playgama and only if supported)
    if (runsSinceAd.current >= 2 && stateRef.current !== "menu") {
      setAdBusy(true);
      await showInterstitial(
        () => audio.suspend(true),
        () => audio.suspend(false)
      );
      setAdBusy(false);
      runsSinceAd.current = 0;
    } else if (runsSinceAd.current >= 2) {
      runsSinceAd.current = 0;
    }
    runsSinceAd.current++;
    setResult(null);
    setRevived(false);
    setNoAd(false);
    g.setBest(saveRef.current.best);
    g.start();
    if (!saveRef.current.tutorialDone) {
      setShowTutorial(true);
      window.setTimeout(() => {
        setShowTutorial(false);
        updateSave({ tutorialDone: true });
      }, 5500);
    }
  }, [adBusy, updateSave]);

  const toMenu = useCallback(() => {
    audio.click();
    audio.stopMusic();
    gameRef.current?.enterMenu();
    setResult(null);
  }, []);

  const pause = useCallback(() => {
    audio.click();
    gameRef.current?.pause();
  }, []);

  const resume = useCallback(() => {
    audio.click();
    gameRef.current?.resume();
  }, []);

  const quitToMenu = useCallback(() => {
    audio.click();
    // count as finished run
    const r = hud;
    updateSave({ coins: saveRef.current.coins + r.coins, best: Math.max(saveRef.current.best, r.score), totalRuns: saveRef.current.totalRuns + 1 });
    audio.stopMusic();
    gameRef.current?.enterMenu();
  }, [hud, updateSave]);

  const revive = useCallback(async () => {
    const g = gameRef.current;
    if (!g || adBusy) return;
    setAdBusy(true);
    const ok = await showRewarded(
      () => audio.suspend(true),
      () => audio.suspend(false)
    );
    setAdBusy(false);
    if (ok) {
      // the run's coins were already banked on game over: take them back so they aren't counted twice
      if (result) updateSave({ coins: Math.max(0, saveRef.current.coins - result.coins), totalRuns: Math.max(0, saveRef.current.totalRuns - 1) });
      setRevived(true);
      setResult(null);
      g.revive();
    } else {
      setNoAd(true);
      window.setTimeout(() => setNoAd(false), 2500);
    }
  }, [adBusy, result, updateSave]);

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

  const browseSkin = (d: number) => {
    const n = (skinView + d + SKINS.length) % SKINS.length;
    setSkinView(n);
    gameRef.current?.setSkin(n);
    audio.click();
  };

  const owned = save.owned.includes(skinView);
  const skin = SKINS[skinView];
  const canBuy = !owned && save.coins >= skin.price;

  const selectOrBuy = () => {
    if (owned) {
      updateSave({ skin: skinView });
      audio.click();
    } else if (canBuy) {
      updateSave({ coins: save.coins - skin.price, owned: [...save.owned, skinView], skin: skinView });
      audio.buy();
    }
  };

  // keyboard shortcuts for menus
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = stateRef.current;
      if ((e.code === "Escape" || e.code === "KeyP") && s === "playing") {
        gameRef.current?.pause();
        e.preventDefault();
      } else if ((e.code === "Escape" || e.code === "KeyP") && s === "paused") {
        gameRef.current?.resume();
        e.preventDefault();
      } else if ((e.code === "Enter" || e.code === "Space") && (s === "menu" || s === "over") && !adBusy) {
        e.preventDefault();
        void play();
      } else if (s === "menu" && e.code === "ArrowLeft") browseSkin(-1);
      else if (s === "menu" && e.code === "ArrowRight") browseSkin(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const canRevive = !revived && rewardedSupported();
  const selected = save.skin === skinView;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0b1020] text-white">
      <div ref={mountRef} className="absolute inset-0" />

      {/* ------------------------------------------------ loading */}
      {!ready && !webglError && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-[radial-gradient(ellipse_at_center,#2a1f5c,#0b1020)]">
          <div className="title-font logo-grad text-6xl sm:text-7xl">RAIL RUNNER</div>
          <div className="h-2 w-56 overflow-hidden rounded-full bg-white/15">
            <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-yellow-300 to-orange-500" style={{ animation: "loader 1.1s ease-in-out infinite" }} />
          </div>
          <div className="text-sm tracking-widest text-white/60">BUILDING THE METRO…</div>
        </div>
      )}
      {webglError && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-[#0b1020] p-8 text-center">
          <div className="title-font logo-grad text-5xl">RAIL RUNNER</div>
          <p className="max-w-md text-white/80">WebGL is required to play this game. Please enable hardware acceleration or try another browser.</p>
        </div>
      )}

      {/* ------------------------------------------------ menu */}
      {ready && state === "menu" && (
        <div className="safe-pad pointer-events-none absolute inset-0 z-10 flex flex-col justify-between fade-in">
          <div className="pointer-events-auto flex items-start justify-between gap-2">
            <div className="btn-glass flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xl font-black sm:text-2xl">
              <Coin />
              <span className="tabular-nums">{save.coins.toLocaleString()}</span>
            </div>
            <div className="flex gap-2">
              <button onClick={cycleQuality} className="btn-glass flex h-11 items-center gap-2 rounded-2xl px-3 text-xs font-extrabold tracking-wider sm:h-12 sm:text-sm">
                <GfxIcon />
                {save.quality.toUpperCase()}
              </button>
              <IconBtn onClick={toggleMute} label="Toggle sound">
                <SoundIcon off={save.muted} />
              </IconBtn>
            </div>
          </div>

          <div className="pointer-events-none flex flex-col items-center">
            <div className="title-font logo-grad text-center text-6xl leading-none sm:text-8xl" style={{ transform: "rotate(-3deg)" }}>
              RAIL
              <br className="sm:hidden" /> <span className="sm:ml-3">RUNNER</span>
            </div>
            <div className="mt-2 rounded-full bg-black/35 px-4 py-1 text-[11px] font-bold tracking-[0.3em] text-white/85 backdrop-blur sm:text-sm">
              MIDNIGHT METRO DASH
            </div>
          </div>

          <div className="pointer-events-auto flex flex-col items-center gap-3 sm:gap-4">
            {/* character picker */}
            <div className="panel flex w-full max-w-md items-center justify-between gap-2 rounded-3xl px-3 py-2.5 sm:px-4">
              <button onClick={() => browseSkin(-1)} className="btn-glass flex h-11 w-11 items-center justify-center rounded-xl text-2xl font-black active:scale-90" aria-label="Previous runner">
                ‹
              </button>
              <div className="flex min-w-0 flex-1 flex-col items-center">
                <div className="title-font text-2xl tracking-wider sm:text-3xl">{skin.name}</div>
                <div className="flex items-center gap-1 text-xs font-bold text-white/70">
                  {skinView + 1}/{SKINS.length}
                  <span className="mx-1 inline-block h-1 w-1 rounded-full bg-white/40" />
                  <span className="inline-flex gap-1">
                    {SKINS.map((s, i) => (
                      <span key={s.name} className="h-2 w-2 rounded-full" style={{ background: i === skinView ? "#ffd23b" : "rgba(255,255,255,.3)" }} />
                    ))}
                  </span>
                </div>
              </div>
              <button
                onClick={selectOrBuy}
                disabled={selected || (!owned && !canBuy)}
                className={`flex h-11 min-w-[96px] items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-black tracking-wide active:scale-95 disabled:opacity-60 ${
                  owned ? (selected ? "btn-glass" : "btn-blue") : canBuy ? "btn-orange" : "btn-glass"
                }`}
              >
                {owned ? (
                  selected ? "✓ ACTIVE" : "SELECT"
                ) : (
                  <>
                    <Coin /> {skin.price}
                  </>
                )}
              </button>
              <button onClick={() => browseSkin(1)} className="btn-glass flex h-11 w-11 items-center justify-center rounded-xl text-2xl font-black active:scale-90" aria-label="Next runner">
                ›
              </button>
            </div>

            <button
              onClick={() => void play()}
              disabled={adBusy}
              className="btn-play title-font pulse w-full max-w-md rounded-3xl py-3.5 text-4xl tracking-wider text-white stroke-text sm:py-4 sm:text-5xl"
            >
              PLAY
            </button>
            <div className="flex items-center gap-4 text-[11px] font-bold tracking-wider text-white/75 sm:text-xs">
              <span>🏆 BEST {save.best.toLocaleString()}</span>
              <span className="hidden sm:inline">⌨ ARROWS / WASD · SPACE = JUMP</span>
              <span className="sm:hidden">👆 SWIPE TO PLAY</span>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------ HUD */}
      {ready && (state === "playing" || state === "paused" || state === "dying") && (
        <div className="safe-pad pointer-events-none absolute inset-0 z-10">
          {hud.caught && state === "playing" && <div className="danger-vignette absolute inset-0" />}
          <div className="flex items-start justify-between">
            <div className="flex flex-col gap-2">
              <div className="flex flex-col leading-none">
                <span className="title-font stroke-text text-4xl tabular-nums sm:text-5xl">{hud.score.toLocaleString()}</span>
                <span className="mt-1 text-[11px] font-extrabold tracking-widest text-white/80 drop-shadow">BEST {Math.max(hud.best, save.best).toLocaleString()}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="btn-glass flex items-center gap-2 rounded-2xl px-3 py-2 text-xl font-black sm:text-2xl">
                <Coin />
                <span className="tabular-nums">{hud.coins}</span>
              </div>
              <div className="pointer-events-auto">
                <IconBtn onClick={pause} label="Pause">
                  <PauseIcon />
                </IconBtn>
              </div>
            </div>
          </div>

          {/* power-ups */}
          <div className="mt-3 flex flex-col gap-1.5">
            {POWER_META.map((p) => {
              const v = hud[p.key];
              if (v <= 0) return null;
              return (
                <div key={p.key} className="flex w-40 items-center gap-2 rounded-full bg-black/40 px-2 py-1 backdrop-blur">
                  <span className="h-3 w-3 rounded-full" style={{ background: p.color, boxShadow: `0 0 10px ${p.color}` }} />
                  <div className="flex-1">
                    <div className="text-[10px] font-extrabold tracking-wider">{p.label}</div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/20">
                      <div className="h-full rounded-full" style={{ width: `${Math.max(0, v) * 100}%`, background: p.color }} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* oncoming train warning */}
          {hud.warn.some(Boolean) && state === "playing" && (
            <div className="absolute left-1/2 top-[18%] flex w-[min(78vw,420px)] -translate-x-1/2 justify-between">
              {hud.warn.map((w, i) => (
                <div key={i} className="flex w-1/3 justify-center">
                  {w && (
                    <div className="blink-red flex h-12 w-12 items-center justify-center rounded-full bg-red-600 text-3xl font-black shadow-[0_0_28px_rgba(255,40,60,.9)]">
                      !
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {hud.caught && state === "playing" && (
            <div className="absolute left-1/2 top-[11%] -translate-x-1/2 rounded-full bg-red-600/90 px-4 py-1 text-xs font-black tracking-widest shadow-lg">
              GUARD IS ON YOUR TAIL!
            </div>
          )}

          {showTutorial && state === "playing" && (
            <div className="fade-in absolute inset-x-0 bottom-[14%] flex flex-col items-center gap-3">
              <div className="panel flex items-center gap-6 rounded-3xl px-6 py-4">
                <div className="flex flex-col items-center gap-1 text-xs font-extrabold tracking-wider">
                  <span className="text-3xl" style={{ animation: "swipe-x 1.3s ease-in-out infinite" }}>
                    👆
                  </span>
                  CHANGE LANE
                </div>
                <div className="flex flex-col items-center gap-1 text-xs font-extrabold tracking-wider">
                  <span className="text-3xl" style={{ animation: "swipe-y 1.3s ease-in-out infinite" }}>
                    👆
                  </span>
                  JUMP / ROLL
                </div>
              </div>
              <div className="rounded-full bg-black/45 px-3 py-1 text-[11px] font-bold tracking-widest text-white/80">
                CLIMB RAMPS · GRAB COINS · DODGE TRAINS
              </div>
            </div>
          )}
        </div>
      )}

      {/* ------------------------------------------------ pause */}
      {ready && state === "paused" && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 backdrop-blur-sm fade-in">
          <div className="panel pop-in flex w-[min(88vw,380px)] flex-col items-center gap-4 rounded-[2rem] p-6">
            <div className="title-font logo-grad text-5xl">PAUSED</div>
            <button onClick={resume} className="btn-play title-font w-full rounded-2xl py-3 text-3xl tracking-wider stroke-text">
              RESUME
            </button>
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

      {/* ------------------------------------------------ game over */}
      {ready && state === "over" && result && (
        <div className="safe-pad absolute inset-0 z-20 flex items-center justify-center bg-gradient-to-b from-black/30 via-black/10 to-black/70 fade-in">
          <div className="panel pop-in flex w-[min(92vw,420px)] flex-col items-center gap-3 rounded-[2rem] p-5 sm:p-6">
            <div className="title-font text-4xl text-white stroke-text sm:text-5xl">{result.newBest ? "NEW RECORD!" : "BUSTED!"}</div>
            <div className="flex w-full flex-col items-center rounded-2xl bg-black/35 py-3">
              <div className="text-[11px] font-extrabold tracking-[0.3em] text-white/70">SCORE</div>
              <div className="title-font logo-grad text-6xl tabular-nums leading-none">{result.score.toLocaleString()}</div>
              <div className="mt-2 flex gap-5 text-sm font-bold text-white/85">
                <span className="flex items-center gap-1.5">
                  <Coin /> +{result.coins}
                </span>
                <span>📏 {result.distance.toLocaleString()} m</span>
                <span>🏆 {result.best.toLocaleString()}</span>
              </div>
            </div>
            {canRevive && (
              <button onClick={() => void revive()} disabled={adBusy} className="btn-orange pulse flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-lg font-black tracking-wide disabled:opacity-60">
                ▶ WATCH AD · CONTINUE RUN
              </button>
            )}
            {noAd && <div className="text-xs font-bold text-yellow-200">No ad available right now – try again later.</div>}
            <button onClick={() => void play()} disabled={adBusy} className="btn-play title-font w-full rounded-2xl py-3 text-3xl tracking-wider stroke-text disabled:opacity-60">
              {adBusy ? "…" : "PLAY AGAIN"}
            </button>
            <button onClick={toMenu} className="btn-glass w-full rounded-2xl py-2.5 text-sm font-extrabold tracking-widest">
              MAIN MENU
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export { defaultSave };
