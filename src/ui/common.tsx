import { Glyph } from "./Glyph";
import type { ReactNode } from "react";
import { RARITY, cardById, cardLevel, nextLevelAt, type Reward } from "../game/meta";

export function Coin({ className = "" }: { className?: string }) {
  return <span className={`coin-icon ${className}`} />;
}

export function IconBtn({ onClick, children, label, active = false }: { onClick: () => void; children: ReactNode; label: string; active?: boolean }) {
  return (
    <button
      aria-label={label}
      onClick={onClick}
      className={`btn-glass flex h-11 w-11 items-center justify-center rounded-2xl text-white active:scale-95 sm:h-12 sm:w-12 ${active ? "ring-2 ring-yellow-300" : ""}`}
    >
      {children}
    </button>
  );
}

export const SoundIcon = ({ off }: { off: boolean }) => (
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

export const PauseIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
    <rect x="5" y="4" width="5" height="16" rx="1.5" />
    <rect x="14" y="4" width="5" height="16" rx="1.5" />
  </svg>
);

export const GfxIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3 3 8l9 5 9-5-9-5Z" />
    <path d="m3 13 9 5 9-5" />
    <path d="m3 17.5 9 5 9-5" opacity=".5" />
  </svg>
);

export const EyeIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
    <circle cx="12" cy="12" r="3" fill="currentColor" />
  </svg>
);

export function CardView({ id, copies, equipped = false, onClick, small = false, owned = true }: { id: string; copies: number; equipped?: boolean; onClick?: () => void; small?: boolean; owned?: boolean }) {
  const c = cardById(id);
  const r = RARITY[c.rarity];
  const lvl = Math.max(1, cardLevel(copies));
  const next = nextLevelAt(copies);
  const have = owned && copies > 0;
  return (
    <button
      onClick={onClick}
      className={`relative flex flex-col items-center overflow-hidden rounded-2xl text-left transition active:scale-95 ${small ? "w-[104px] p-2" : "w-full p-2.5"} ${have ? "" : "opacity-45 grayscale"}`}
      style={{
        background: `linear-gradient(160deg, ${r.color}55 0%, #10142e 55%, #0a0c1c 100%)`,
        border: `2px solid ${equipped ? "#ffd23b" : r.color}`,
        boxShadow: equipped ? `0 0 0 2px #ffd23b88, 0 0 22px ${r.color}88` : `0 0 14px ${r.color}44`,
      }}
    >
      {c.rarity === "legendary" && <span className="card-shine pointer-events-none absolute inset-0" />}
      <span className="mb-0.5 rounded-full px-2 text-[8px] font-black tracking-widest" style={{ background: r.color, color: "#0a0c1c" }}>
        {r.label}
      </span>
      <span className={small ? "text-3xl" : "text-4xl"} style={{ filter: `drop-shadow(0 0 8px ${r.color})` }}>
        <Glyph e={have ? c.icon : "❓"} />
      </span>
      <span className={`mt-0.5 w-full text-center font-black leading-tight ${small ? "text-[10px]" : "text-xs"}`}>{have ? c.name : "???"}</span>
      {have && <span className={`w-full text-center leading-tight text-white/75 ${small ? "text-[8px]" : "text-[10px]"}`}>{c.desc(lvl)}</span>}
      {have && (
        <>
          <span className="mt-1 flex gap-0.5">
            {[1, 2, 3, 4, 5].map((i) => (
              <span key={i} className="h-1.5 w-3 rounded-sm" style={{ background: i <= lvl ? r.color : "rgba(255,255,255,.18)" }} />
            ))}
          </span>
          <span className="mt-0.5 text-[9px] font-bold text-white/60">{next ? `${copies}/${next} copies` : "MAX"}</span>
        </>
      )}
      {equipped && <span className="absolute right-1 top-1 rounded-full bg-yellow-300 px-1.5 text-[8px] font-black text-black">EQUIPPED</span>}
    </button>
  );
}

export function RewardModal({ rewards, title, onClose }: { rewards: Reward[]; title: string; onClose: () => void }) {
  return (
    <div className="fade-in absolute inset-0 z-40 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="panel pop-in relative flex w-[min(92vw,460px)] flex-col items-center gap-3 rounded-[2rem] p-5" onClick={(e) => e.stopPropagation()}>
        <button onClick={onClose} aria-label="Close" className="absolute right-2.5 top-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-black/40 text-lg font-black text-white/85 ring-1 ring-white/25 active:scale-95">
          ✕
        </button>
        <div className="title-font logo-grad text-4xl">{title}</div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {rewards.map((r, i) => {
            const card = r.kind === "card" ? cardById(r.id!) : null;
            return (
              <div key={i} className="reveal flex flex-col items-center gap-1" style={{ animationDelay: `${i * 0.18}s` }}>
                {card ? <div className="w-[130px]"><CardView id={card.id} copies={1} /></div> : (
                  <div className="flex h-24 w-24 flex-col items-center justify-center rounded-2xl bg-white/10 text-4xl ring-2 ring-yellow-300/60">
                    <Glyph e={r.icon} />
                    <span className="mt-1 text-[10px] font-extrabold">{r.label}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <button onClick={onClose} className="btn-play title-font w-full rounded-2xl py-2.5 text-2xl tracking-wider stroke-text">
          AWESOME!
        </button>
      </div>
    </div>
  );
}
