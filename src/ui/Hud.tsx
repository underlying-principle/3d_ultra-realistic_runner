import { useEffect, useState } from "react";
import type { HudData, TutorialInfo, ViewMode } from "../game/Game";
import { platformDeviceType, isTouchDevice } from "../game/platform";
import { Coin, EyeIcon, IconBtn, PauseIcon } from "./common";
import { Glyph } from "./Glyph";

function useIsCoarse() {
  const [coarse, setCoarse] = useState(() => typeof window !== "undefined" && isTouchDevice());
  useEffect(() => {
    // Playgama 1.5.4: the control scheme follows bridge.device.type when the platform reports it
    if (platformDeviceType()) return;
    const mq = window.matchMedia?.("(pointer: coarse)");
    const onMq = () => setCoarse(mq.matches);
    const onTouch = () => setCoarse(true);
    mq?.addEventListener?.("change", onMq);
    window.addEventListener("touchstart", onTouch, { passive: true, once: true });
    return () => {
      mq?.removeEventListener?.("change", onMq);
      window.removeEventListener("touchstart", onTouch);
    };
  }, []);
  return coarse;
}

export interface ToastItem {
  id: number;
  text: string;
  sub?: string;
  color?: string;
  big?: boolean;
}

const POWER_META: Array<{ key: keyof HudData; label: string; color: string }> = [
  { key: "rift", label: "DIMENSION", color: "#b06aff" },
  { key: "drill", label: "UNDERGROUND", color: "#ffb52b" },
  { key: "dive", label: "SKY DIVE", color: "#7fd8ff" },
  { key: "chute", label: "PARACHUTE", color: "#ff6a6a" },
  { key: "hover", label: "RIFTBOARD", color: "#35e0ff" },
  { key: "jet", label: "JETPACK", color: "#ffb52b" },
  { key: "magnet", label: "MAGNET", color: "#ff3b4a" },
  { key: "x2", label: "SCORE x2", color: "#ffd23b" },
  { key: "boots", label: "SUPER JUMP", color: "#35e0ff" },
];

const VIEW_LABEL: Record<ViewMode, string> = { chase: "CHASE", fps: "1ST", action: "ACTION" };
const TOD_ICON: Record<string, string> = { DAY: "☀️", SUNSET: "🌇", NIGHT: "🌙" };

interface Props {
  hud: HudData;
  best: number;
  paused: boolean;
  dying: boolean;
  view: ViewMode;
  boards: number;
  toasts: ToastItem[];
  tutorial: TutorialInfo | null;
  onFly: () => void;
  onSkipTutorial: () => void;
  onPause: () => void;
  onView: () => void;
  onHover: () => void;
}

export default function Hud({ hud, best, paused, dying, view, boards, toasts, tutorial, onFly, onSkipTutorial, onPause, onView, onHover }: Props) {
  const coarse = useIsCoarse();
  const playing = !paused && !dying;
  const fill = Math.min(1, hud.flowFill);
  const hoverOn = hud.hover > 0;
  return (
    <div className="safe-pad pointer-events-none absolute inset-0 z-10">
      {hud.caught && playing && <div className="danger-vignette absolute inset-0" />}
      {(hud.edgeFall || hud.zoneId === "rift") && <div className="rift-vignette absolute inset-0" />}
      {hud.inTunnel && <div className="tunnel-vignette absolute inset-0" />}
      {view === "fps" && <div className="fps-vignette absolute inset-0" />}

      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-col leading-none">
            <span className="title-font stroke-text text-4xl tabular-nums sm:text-5xl">{hud.score.toLocaleString()}</span>
            <span className="mt-1 text-[11px] font-extrabold tracking-widest text-white/80 drop-shadow">BEST {Math.max(hud.best, best).toLocaleString()}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <span className="rounded-full bg-black/55 px-2.5 py-0.5 text-[10px] font-black tracking-widest"><Glyph e="📍" /> {hud.zone}</span>
            <span className="rounded-full bg-black/55 px-2.5 py-0.5 text-[10px] font-black tracking-widest">
              <Glyph e={TOD_ICON[hud.todLabel] ?? "☀"} /> {hud.todLabel}
            </span>
            {hud.edgeFall && playing && (
              <span className="rounded-full bg-fuchsia-700/80 px-2.5 py-0.5 text-[10px] font-black tracking-widest text-white ring-1 ring-fuchsia-300/60">
                <Glyph e="⚠" /> VOID EDGE
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="btn-glass flex items-center gap-2 rounded-2xl px-3 py-2 text-xl font-black sm:text-2xl">
            <Coin />
            <span className="tabular-nums">{hud.coins}</span>
          </div>
          <div className="pointer-events-auto flex gap-1.5">
            <button onClick={onView} aria-label="Change camera" className="btn-glass flex h-11 items-center gap-1 rounded-2xl px-2.5 text-[10px] font-black tracking-wider active:scale-95 sm:h-12">
              <EyeIcon />
              {VIEW_LABEL[view]}
            </button>
            <IconBtn onClick={onPause} label="Pause">
              <PauseIcon />
            </IconBtn>
          </div>
        </div>
      </div>

      {/* power-ups */}
      <div className="mt-2 flex flex-col gap-1.5">
        {POWER_META.map((p) => {
          const v = hud[p.key] as number;
          if (v <= 0) return null;
          return (
            <div key={p.key} className="flex w-44 items-center gap-2 rounded-full bg-black/55 px-2 py-1">
              <span className="h-3 w-3 rounded-full" style={{ background: p.color, boxShadow: `0 0 10px ${p.color}` }} />
              <div className="flex-1">
                <div className="text-[10px] font-extrabold tracking-wider">
                  {p.label}
                  {p.key === "hover" && hud.hoverHits > 0 ? <> · <Glyph e="🛡" /> x{hud.hoverHits}</> : ""}
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/20">
                  <div className="h-full rounded-full" style={{ width: `${Math.max(0, v) * 100}%`, background: p.color }} />
                </div>
              </div>
            </div>
          );
        })}
        {hud.shield > 0 && (
          <div className="flex w-44 items-center gap-2 rounded-full bg-cyan-500/25 px-2 py-1 text-[11px] font-black tracking-wider ring-1 ring-cyan-300/60"><Glyph e="🛡" /> SHIELD x{hud.shield}</div>
        )}
      </div>

      {/* flow meter */}
      <div className="absolute bottom-[26%] left-3 flex items-center gap-2 sm:bottom-[30%]">
        <div className="relative h-16 w-16 rounded-full p-[5px]" style={{ background: `conic-gradient(${hud.flow >= 5 ? "#ff7a1c" : "#7dff6a"} ${fill * 360}deg, rgba(255,255,255,.16) 0deg)` }}>
          <div className="flex h-full w-full flex-col items-center justify-center rounded-full bg-[#0b1020]/90 leading-none">
            <span className="text-[8px] font-black tracking-widest text-white/70">FLOW</span>
            <span className="title-font text-2xl">x{hud.flow}</span>
          </div>
        </div>
      </div>

      {/* sky dive altitude */}
      {hud.dive > 0 && (
        <div className="absolute right-3 top-[30%] flex flex-col items-center rounded-2xl bg-black/55 px-3 py-2">
          <span className="text-[9px] font-black tracking-widest text-sky-200">ALTITUDE</span>
          <span className="title-font text-3xl tabular-nums">{hud.alt}</span>
          <span className="text-[10px] font-bold text-white/70">METERS</span>
        </div>
      )}

      {/* oncoming train warning */}
      {hud.warn.some(Boolean) && playing && (
        <div className="absolute left-1/2 top-[18%] flex w-[min(78vw,420px)] -translate-x-1/2 justify-between">
          {hud.warn.map((w, i) => (
            <div key={i} className="flex w-1/3 justify-center">
              {w && <div className="blink-red flex h-12 w-12 items-center justify-center rounded-full bg-red-600 text-3xl font-black shadow-[0_0_28px_rgba(255,40,60,.9)]">!</div>}
            </div>
          ))}
        </div>
      )}

      {hud.caught && playing && <div className="absolute left-1/2 top-[11%] -translate-x-1/2 rounded-full bg-purple-700/90 px-4 py-1 text-xs font-black tracking-widest shadow-lg">THE WARDEN IS CLOSING IN!</div>}

      {/* toasts */}
      <div className="absolute inset-x-0 top-[22%] flex flex-col items-center gap-1.5">
        {toasts.map((t) => (
          <div key={t.id} className="toast-pop flex flex-col items-center rounded-2xl bg-black/55 px-5 py-1.5 text-center" style={{ borderBottom: `3px solid ${t.color ?? "#fff"}` }}>
            <span className={`title-font tracking-wide ${t.big ? "text-3xl sm:text-4xl" : "text-xl"}`} style={{ color: t.color ?? "#fff", textShadow: `0 0 18px ${t.color ?? "#fff"}88` }}>
              {t.text}
            </span>
            {t.sub && <span className="text-[11px] font-bold text-white/80">{t.sub}</span>}
          </div>
        ))}
      </div>

      {/* sky flight button (available on both touch and desktop / touch laptops) */}
      {playing && hud.dive <= 0 && hud.jet <= 0 && hud.chute <= 0 && (
        <div className="pointer-events-auto absolute bottom-[calc(7%+88px)] right-3 sm:bottom-[calc(8%+88px)]">
          <button onClick={onFly} aria-label="Sky flight" className={`relative flex h-[72px] w-[72px] flex-col items-center justify-center rounded-full text-3xl active:scale-90 ${tutorial?.kind === "fly" ? "ring-ping btn-orange pulse" : hud.sky > 0 ? "btn-orange" : "btn-glass opacity-60"}`}>
            <Glyph e="✈" />
            <span className="-mt-1 text-[10px] font-black">x{hud.sky}{!coarse ? " · F" : ""}</span>
          </button>
        </div>
      )}

      {/* riftboard button — available on both touch and desktop */}
      {!hoverOn && playing && hud.jet <= 0 && (
        <div className="pointer-events-auto absolute bottom-[7%] right-3 sm:bottom-[8%]">
          <button onClick={onHover} aria-label="Riftboard" className={`relative flex h-[72px] w-[72px] flex-col items-center justify-center rounded-full text-3xl active:scale-90 ${tutorial?.kind === "hover" ? "ring-ping " : ""}${boards > 0 || tutorial ? "btn-blue pulse" : "btn-glass opacity-70"}`}>
            <Glyph e="🛹" />
            <span className="-mt-1 text-[10px] font-black">{tutorial ? "FREE" : `x${boards}`}{!coarse ? " · H" : ""}</span>
          </button>
        </div>
      )}

      {tutorial && playing && <TutorialCard t={tutorial} coarse={coarse} onSkip={onSkipTutorial} />}
    </div>
  );
}

const GESTURE: Record<string, { icon: string; anim: string; keys: string[] }> = {
  intro: { icon: "🏃", anim: "", keys: [] },
  lane: { icon: "👆", anim: "swipe-x 1.1s ease-in-out infinite", keys: ["←", "→", "A", "D"] },
  jump: { icon: "👆", anim: "swipe-y 1.1s ease-in-out infinite", keys: ["↑", "W", "SPACE"] },
  roll: { icon: "👆", anim: "swipe-down 1.1s ease-in-out infinite", keys: ["↓", "S"] },
  hover: { icon: "👆", anim: "tap-pulse 1.1s ease-in-out infinite", keys: ["H", "2× TAP"] },
  fly: { icon: "✈️", anim: "tap-pulse 1.1s ease-in-out infinite", keys: ["F", "Q"] },
};

function TutorialCard({ t, coarse, onSkip }: { t: TutorialInfo; coarse: boolean; onSkip: () => void }) {
  const g = GESTURE[t.kind];
  return (
    <>
      {t.wait && <div className="tut-dim pointer-events-none absolute inset-0" />}
      {/* pointer-events-none so swipes pass through to the canvas; only SKIP needs input */}
      <div className="pointer-events-none absolute inset-x-0 top-[27%] flex flex-col items-center gap-2 px-3 fade-in">
        <div className="panel flex w-[min(92vw,460px)] items-center gap-4 rounded-3xl px-4 py-3">
          <div className="flex h-16 w-16 flex-none items-center justify-center rounded-2xl bg-white/10 text-4xl">
            <span style={g.anim ? { animation: g.anim } : undefined}><Glyph e={g.icon} /></span>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="title-font logo-grad text-2xl leading-none">{t.title}</span>
              <span className="text-[10px] font-black tracking-widest text-white/60">
                {t.kind === "intro" ? "DEMO" : `STEP ${t.step}/${t.total}`}
              </span>
            </div>
            <span className="text-[12px] font-bold leading-tight text-white/90">{t.text}</span>
            {!coarse && g.keys.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {g.keys.map((k) => (
                  <span key={k} className="rounded-md bg-white/15 px-1.5 py-0.5 text-[10px] font-black tracking-wider">
                    {k}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3">
          {t.wait && <span className="pulse rounded-full bg-yellow-400 px-3 py-1 text-[11px] font-black tracking-widest text-black">DO IT NOW TO CONTINUE</span>}
          <button onClick={onSkip} className="btn-glass pointer-events-auto rounded-full px-3 py-1 text-[10px] font-black tracking-widest active:scale-95">
            SKIP DEMO ›
          </button>
        </div>
      </div>
    </>
  );
}
