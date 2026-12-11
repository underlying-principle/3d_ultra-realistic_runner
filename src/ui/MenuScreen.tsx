import { useEffect, useState } from "react";
import type { Game, Quality, TodMode, ViewMode } from "../game/Game";
import { SKINS } from "../game/models";
import { audio } from "../game/audio";
import type { SaveData } from "../game/platform";
import {
  BOARDS,
  CARDS,
  DAILY,
  MISSION_TPLS,
  PACKS,
  SHOP,
  applyRunStats,
  awardCard,
  cardLevel,
  claimDaily,
  dailyState,
  grantReward,
  rollBox,
  rollCard,
  scoreMultiplierForLevel,
  type PackDef,
  type Reward,
} from "../game/meta";
import { CardView, Coin, EyeIcon, GfxIcon, IconBtn, SoundIcon } from "./common";
import { Glyph } from "./Glyph";

type Tab = "home" | "runners" | "boards" | "cards" | "missions" | "shop";

const VIEWS: Array<{ id: ViewMode; label: string }> = [
  { id: "chase", label: "CHASE" },
  { id: "fps", label: "1ST PERSON" },
  { id: "action", label: "ACTION" },
];
const TODS: Array<{ id: TodMode; label: string; icon: string }> = [
  { id: "auto", label: "AUTO", icon: "🔄" },
  { id: "day", label: "DAY", icon: "☀️" },
  { id: "sunset", label: "SUNSET", icon: "🌇" },
  { id: "night", label: "NIGHT", icon: "🌙" },
];

interface Props {
  save: SaveData;
  update: (p: Partial<SaveData>) => void;
  play: () => void;
  adBusy: boolean;
  game: () => Game | null;
  reveal: (r: Reward[], title: string) => void;
  landscape: boolean;
  toggleMute: () => void;
  cycleQuality: () => void;
  setView: (v: ViewMode) => void;
  setTod: (t: TodMode) => void;
  onSheetOpen?: (open: boolean) => void;
}

function Pill({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`btn-glass flex items-center gap-1.5 rounded-2xl px-3 py-2 text-base font-black sm:text-lg ${className}`}>{children}</div>;
}

function Sheet({ title, onBack, children, landscape }: { title: string; onBack: () => void; children: React.ReactNode; landscape: boolean }) {
  return (
    <div className={`pointer-events-auto panel pop-in flex min-h-0 flex-col rounded-[1.6rem] ${landscape ? "h-full w-[min(600px,58vw)]" : "h-[62%] w-full"}`}>
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3">
        <button onClick={onBack} className="btn-glass rounded-xl px-3 py-1.5 text-sm font-black tracking-wider active:scale-95">
          ‹ BACK
        </button>
        <div className="title-font text-2xl tracking-wider sm:text-3xl">{title}</div>
        <div className="w-[72px]" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 sm:px-4" style={{ touchAction: "pan-y" }}>
        {children}
      </div>
    </div>
  );
}

export default function MenuScreen(p: Props) {
  const { save, update, game, reveal, landscape } = p;
  const [tab, setTab] = useState<Tab>("home");
  const [skinView, setSkinView] = useState(save.skin);
  const [selCard, setSelCard] = useState<string | null>(null);
  const daily = dailyState(save);
  const [vh, setVh] = useState(window.innerHeight);
  useEffect(() => {
    const r = () => setVh(window.innerHeight);
    window.addEventListener("resize", r);
    return () => window.removeEventListener("resize", r);
  }, []);
  const sc = Math.min(1, vh / 700);

  // keep the 3D showcase framed beside the UI
  useEffect(() => {
    const g = game();
    if (!g) return;
    if (landscape) g.setShowcase(tab === "home" ? 0.76 : 0.8, 0.54);
    else g.setShowcase(0.5, tab === "home" ? 0.4 : 0.26);
  }, [tab, landscape, game]);

  useEffect(() => {
    p.onSheetOpen?.(tab !== "home");
    return () => p.onSheetOpen?.(false);
  }, [tab, p.onSheetOpen]);

  const browse = (d: number) => {
    const n = (skinView + d + SKINS.length) % SKINS.length;
    setSkinView(n);
    game()?.setSkin(n);
    audio.click();
  };
  const pickSkin = (n: number) => {
    setSkinView(n);
    game()?.setSkin(n);
    audio.click();
  };

  useEffect(() => {
    if (tab !== "runners") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === "ArrowLeft") {
        e.preventDefault();
        browse(-1);
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        browse(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab, skinView]);

  const back = () => {
    audio.click();
    if (tab === "runners") {
      setSkinView(save.skin);
      game()?.setSkin(save.skin);
    }
    setTab("home");
  };
  const open = (t: Tab) => {
    audio.click();
    if (t === "runners") setSkinView(save.skin);
    setTab(t);
  };

  // ---------------------------------------------------------------- runners tab
  const skin = SKINS[skinView];
  const owned = save.owned.includes(skinView);
  const canBuy = !owned && save.coins >= skin.price;
  const selectedSkin = save.skin === skinView;

  const runners = (
    <Sheet title="RUNNERS" onBack={back} landscape={landscape}>
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-black/30 p-3">
          <button onClick={() => browse(-1)} className="btn-glass flex h-11 w-11 items-center justify-center rounded-xl text-2xl font-black active:scale-90" aria-label="Previous runner">
            ‹
          </button>
          <div className="flex min-w-0 flex-1 flex-col items-center text-center">
            <div className="title-font text-3xl tracking-wider">{skin.name}</div>
            <div className="text-xs font-extrabold tracking-widest text-yellow-300">{skin.title.toUpperCase()}</div>
            <div className="mt-1 rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-white/90"><Glyph e="⭐" /> {skin.perk}</div>
          </div>
          <button onClick={() => browse(1)} className="btn-glass flex h-11 w-11 items-center justify-center rounded-xl text-2xl font-black active:scale-90" aria-label="Next runner">
            ›
          </button>
        </div>
        <button
          disabled={selectedSkin || (!owned && !canBuy)}
          onClick={() => {
            if (owned) {
              update({ skin: skinView });
              audio.click();
            } else if (canBuy) {
              update({ coins: save.coins - skin.price, owned: [...save.owned, skinView], skin: skinView });
              audio.buy();
            }
          }}
          className={`flex h-12 items-center justify-center gap-2 rounded-xl text-lg font-black tracking-wide active:scale-95 disabled:opacity-60 ${owned ? (selectedSkin ? "btn-glass" : "btn-blue") : canBuy ? "btn-orange" : "btn-glass"}`}
        >
          {owned ? (selectedSkin ? "✓ ACTIVE RUNNER" : "SELECT RUNNER") : (<><Coin /> {skin.price.toLocaleString()} · {canBuy ? "BUY" : "NOT ENOUGH COINS"}</>)}
        </button>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
          {SKINS.map((s, i) => {
            const own = save.owned.includes(i);
            return (
              <button
                key={s.name}
                onClick={() => pickSkin(i)}
                className={`relative flex flex-col items-center gap-1 rounded-xl p-2 active:scale-95 ${i === skinView ? "bg-white/20 ring-2 ring-yellow-300" : "bg-white/8"}`}
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-full text-lg" style={{ background: `linear-gradient(135deg,#${s.hoodie.toString(16).padStart(6, "0")},#${s.accent.toString(16).padStart(6, "0")})` }}>
                  {own ? "" : <Glyph e="🔒" />}
                </span>
                <span className="text-[10px] font-black tracking-wide">{s.name}</span>
                {i === save.skin && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-green-400" />}
              </button>
            );
          })}
        </div>
        <div className="text-center text-[11px] font-bold text-white/55">Drag the character to rotate · ← → to browse</div>
      </div>
    </Sheet>
  );

  // ---------------------------------------------------------------- boards tab
  const boards = (
    <Sheet title="RIFTBOARDS" onBack={back} landscape={landscape}>
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between rounded-2xl bg-black/30 p-3">
          <div className="flex items-center gap-2 text-xl font-black"><Glyph e="🛹" /> x{save.boards}</div>
          <div className="text-[11px] font-bold text-white/70">Double-tap the screen while running</div>
        </div>
        {BOARDS.map((b, i) => {
          const own = save.ownedBoards.includes(i);
          const sel = save.boardSkin === i;
          const hex = "#" + b.edge.toString(16).padStart(6, "0");
          return (
            <div key={b.name} className={`flex items-center gap-3 rounded-2xl p-3 ${sel ? "bg-white/15 ring-2 ring-yellow-300" : "bg-black/25"}`}>
              <div className="relative h-12 w-20 shrink-0">
                <div className="absolute inset-x-0 top-3 h-5 -skew-x-12 rounded-md bg-[#14172b]" style={{ boxShadow: `0 0 16px ${hex}, inset 0 0 0 2px ${hex}` }} />
                <div className="absolute inset-x-3 top-9 h-2 rounded-full opacity-70 blur-[3px]" style={{ background: hex }} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-lg font-black leading-tight">{b.name}</div>
                <div className="text-[11px] font-bold text-white/70">{b.perk}</div>
              </div>
              <button
                disabled={sel || (!own && save.coins < b.price)}
                onClick={() => {
                  if (own) {
                    update({ boardSkin: i });
                    game()?.setBoardSkin(i);
                    audio.click();
                  } else if (save.coins >= b.price) {
                    update({ coins: save.coins - b.price, ownedBoards: [...save.ownedBoards, i], boardSkin: i });
                    game()?.setBoardSkin(i);
                    audio.buy();
                  }
                }}
                className={`flex h-10 min-w-[92px] items-center justify-center gap-1 rounded-xl px-3 text-sm font-black active:scale-95 disabled:opacity-60 ${own ? (sel ? "btn-glass" : "btn-blue") : save.coins >= b.price ? "btn-orange" : "btn-glass"}`}
              >
                {own ? (sel ? "✓ USING" : "USE") : (<><Coin /> {b.price}</>)}
              </button>
            </div>
          );
        })}
      </div>
    </Sheet>
  );

  // ---------------------------------------------------------------- cards tab
  const equipToggle = (id: string) => {
    audio.click();
    if (save.equipped.includes(id)) update({ equipped: save.equipped.filter((x) => x !== id) });
    else if (save.equipped.length < 3) update({ equipped: [...save.equipped, id] });
  };

  const buyPack = (pk: PackDef) => {
    if (save.coins < pk.price) return;
    const ids: string[] = [];
    for (let i = 0; i < pk.count; i++) ids.push(rollCard(i === 0 ? pk.min : "common"));
    let cards = save.cards;
    let bonusCoins = 0;
    for (const id of ids) {
      const aw = awardCard(cards, id, 1);
      cards = aw.cards;
      bonusCoins += aw.bonusCoins;
    }
    update({ coins: save.coins - pk.price + bonusCoins, cards });
    audio.box();
    const rewards: Reward[] = ids.map((id) => ({ kind: "card" as const, amount: 1, id, label: id, icon: "" }));
    if (bonusCoins > 0) rewards.push({ kind: "coins", amount: bonusCoins, label: `${bonusCoins} Max-Card Coins`, icon: "🪙" });
    reveal(rewards, pk.name.toUpperCase());
  };

  const sel = selCard ? CARDS.find((c) => c.id === selCard) : null;
  const cards = (
    <Sheet title="CARDS" onBack={back} landscape={landscape}>
      <div className="flex flex-col gap-3">
        <div className="rounded-2xl bg-black/30 p-2.5">
          <div className="mb-1.5 text-[11px] font-extrabold tracking-widest text-white/70">LOADOUT · {save.equipped.length}/3 EQUIPPED</div>
          <div className="grid grid-cols-3 gap-2">
            {[0, 1, 2].map((i) => {
              const id = save.equipped[i];
              return id ? (
                <CardView key={id} id={id} copies={save.cards[id] ?? 0} equipped onClick={() => equipToggle(id)} />
              ) : (
                <div key={i} className="flex min-h-[110px] items-center justify-center rounded-2xl border-2 border-dashed border-white/25 text-xs font-bold text-white/45">
                  EMPTY SLOT
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {PACKS.map((pk) => (
            <button
              key={pk.id}
              onClick={() => buyPack(pk)}
              disabled={save.coins < pk.price}
              className="flex flex-col items-center gap-0.5 rounded-2xl p-2 text-center active:scale-95 disabled:opacity-50"
              style={{ background: `linear-gradient(160deg, ${pk.color}66, #10142e)`, border: `2px solid ${pk.color}` }}
            >
              <span className="text-3xl">🃏</span>
              <span className="text-[11px] font-black">{pk.name}</span>
              <span className="text-[9px] font-bold text-white/70">{pk.blurb}</span>
              <span className="mt-0.5 flex items-center gap-1 text-xs font-black">
                <Coin /> {pk.price.toLocaleString()}
              </span>
            </button>
          ))}
        </div>

        {sel && (
          <div className="flex items-center gap-2 rounded-2xl bg-white/10 p-2.5 text-xs font-bold">
            <span className="flex-1">
              {(save.cards[sel.id] ?? 0) > 0 ? `${sel.name}: ${sel.desc(Math.max(1, cardLevel(save.cards[sel.id] ?? 0)))}` : "Not collected yet — open packs, mystery boxes and run rewards!"}
            </span>
            {(save.cards[sel.id] ?? 0) > 0 && (
              <button onClick={() => equipToggle(sel.id)} className="btn-blue rounded-xl px-3 py-1.5 font-black">
                {save.equipped.includes(sel.id) ? "UNEQUIP" : save.equipped.length >= 3 ? "FULL" : "EQUIP"}
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {CARDS.map((c) => (
            <CardView key={c.id} id={c.id} copies={save.cards[c.id] ?? 0} equipped={save.equipped.includes(c.id)} small onClick={() => setSelCard(c.id)} />
          ))}
        </div>
        <div className="text-center text-[11px] font-bold text-white/55">Collect duplicates to level up (max lv 5 / 20 copies; extras convert to coins) · Equip up to 3</div>
      </div>
    </Sheet>
  );

  // ---------------------------------------------------------------- missions tab
  const claim = () => {
    const r = claimDaily(save);
    update(r.save);
    audio.box();
    reveal(r.rewards, `DAY ${daily.day + 1} REWARD`);
  };

  const missions = (
    <Sheet title="MISSIONS" onBack={back} landscape={landscape}>
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between rounded-2xl bg-gradient-to-r from-violet-600/50 to-blue-600/40 p-3">
          <div>
            <div className="text-[11px] font-extrabold tracking-widest text-white/70">PLAYER LEVEL</div>
            <div className="title-font text-4xl">LV {save.level}</div>
          </div>
          <div className="text-right">
            <div className="text-[11px] font-extrabold tracking-widest text-white/70">SCORE BONUS</div>
            <div className="title-font logo-grad text-4xl">x{scoreMultiplierForLevel(save.level).toFixed(1)}</div>
          </div>
        </div>
        {save.missions.map((m, i) => {
          const t = MISSION_TPLS.find((x) => x.id === m.tpl) ?? MISSION_TPLS[0];
          const pct = Math.min(100, (m.progress / m.target) * 100);
          return (
            <div key={i} className={`rounded-2xl p-3 ${m.done ? "bg-green-600/30 ring-2 ring-green-400/60" : "bg-black/30"}`}>
              <div className="flex items-center gap-2">
                <span className="text-2xl"><Glyph e={m.done ? "✅" : t.icon} /></span>
                <div className="min-w-0 flex-1 text-sm font-black">{t.text(m.target)}</div>
                <div className="flex items-center gap-1 text-xs font-black">
                  <Coin /> {m.coins}
                  {m.keys > 0 && <span className="ml-1">🔑</span>}
                </div>
              </div>
              <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/15">
                <div className="h-full rounded-full bg-gradient-to-r from-yellow-300 to-orange-500" style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-0.5 text-right text-[10px] font-bold text-white/60">
                {Math.floor(m.progress)}/{m.target}
              </div>
            </div>
          );
        })}
        <div className="text-center text-[11px] font-bold text-white/60">Clear all 3 missions to level up and raise your score bonus!</div>

        <div className="rounded-2xl bg-black/30 p-3">
          <div className="mb-2 flex items-center justify-between">
            <div className="text-[11px] font-extrabold tracking-widest text-white/70">DAILY REWARDS</div>
            <button
              disabled={!daily.canClaim}
              onClick={claim}
              className={`rounded-xl px-4 py-1.5 text-sm font-black active:scale-95 ${daily.canClaim ? "btn-orange pulse" : "btn-glass opacity-60"}`}
            >
              {daily.canClaim ? "CLAIM TODAY" : "COME BACK TOMORROW"}
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {DAILY.map((d, i) => {
              const done = i < daily.claimedCount;
              const today = daily.canClaim && i === daily.day;
              return (
                <div key={d.day} className={`flex flex-col items-center rounded-xl p-1.5 text-center ${today ? "bg-yellow-400/30 ring-2 ring-yellow-300" : done ? "bg-green-500/25" : "bg-white/8"}`}>
                  <span className="text-[9px] font-black text-white/70">DAY {d.day}</span>
                  <span className="text-xl"><Glyph e={done ? "✅" : d.icon} /></span>
                  <span className="text-[8px] font-bold leading-tight">{d.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </Sheet>
  );

  // ---------------------------------------------------------------- shop tab
  const buy = (id: string) => {
    const it = SHOP.find((x) => x.id === id)!;
    if (save.coins < it.price) return;
    if (it.grant.box) {
      const r = rollBox();
      const afterSpend = { ...save, coins: save.coins - it.price };
      const granted = { ...afterSpend, ...grantReward(afterSpend, r) };
      const mr = applyRunStats(granted, { boxes: 1 });
      update({ ...granted, ...mr.save });
      audio.box();
      if (mr.leveledUp) audio.levelUp();
      reveal([r], "MYSTERY BOX");
      return;
    }
    update({
      coins: save.coins - it.price,
      boards: save.boards + (it.grant.boards ?? 0),
      headstarts: save.headstarts + (it.grant.headstarts ?? 0),
      keys: save.keys + (it.grant.keys ?? 0),
    });
    audio.buy();
  };
  const shop = (
    <Sheet title="SHOP" onBack={back} landscape={landscape}>
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-3 gap-2 rounded-2xl bg-black/30 p-2.5 text-center text-sm font-black">
          <div><Glyph e="🛹" /> {save.boards}</div>
          <div><Glyph e="🚀" /> {save.headstarts}</div>
          <div><Glyph e="🔑" /> {save.keys}</div>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {SHOP.map((it) => (
            <button
              key={it.id}
              onClick={() => buy(it.id)}
              disabled={save.coins < it.price}
              className="flex flex-col items-center gap-0.5 rounded-2xl bg-gradient-to-b from-white/15 to-black/30 p-3 text-center ring-1 ring-white/20 active:scale-95 disabled:opacity-50"
            >
              <span className="text-4xl"><Glyph e={it.icon} /></span>
              <span className="text-sm font-black">{it.name}</span>
              <span className="text-[10px] font-bold text-white/65">{it.blurb}</span>
              <span className="mt-1 flex items-center gap-1 rounded-full bg-black/40 px-3 py-1 text-sm font-black">
                <Coin /> {it.price.toLocaleString()}
              </span>
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  );

  // ---------------------------------------------------------------- home
  const navBtn = (t: Tab, icon: string, label: string, dot = false) => (
    <button key={t} onClick={() => open(t)} className="btn-glass relative flex flex-1 flex-col items-center gap-0.5 rounded-2xl px-2 py-2 text-[10px] font-black tracking-wider active:scale-95 sm:text-xs">
      <span className="text-2xl sm:text-3xl"><Glyph e={icon} /></span>
      {label}
      {dot && <span className="absolute right-1.5 top-1.5 h-3 w-3 animate-ping rounded-full bg-red-500" />}
      {dot && <span className="absolute right-1.5 top-1.5 h-3 w-3 rounded-full bg-red-500" />}
    </button>
  );

  const home = (
    <div className={`pointer-events-none flex min-h-0 flex-1 ${landscape ? "flex-row items-center" : "flex-col justify-between"}`}>
      <div className={`flex flex-col ${landscape ? "w-[50%] items-start gap-4 pl-2" : "items-center gap-2"}`} style={landscape && sc < 1 ? { transform: `scale(${sc})`, transformOrigin: "left center", width: `${50 / sc}%` } : undefined}>
        <div className={`title-font logo-grad leading-none ${landscape ? "text-left text-7xl" : "text-center text-5xl"}`} style={{ transform: "rotate(-3deg)" }}>
          RAIL
          <br className={landscape ? "" : "hidden"} /> <span className={landscape ? "" : "ml-2"}>RUNNER</span>{" "}
          <span className="align-super text-[0.38em] tracking-widest">3D</span>
        </div>
        <div className="rounded-full bg-black/40 px-4 py-1 text-[10px] font-bold tracking-[0.3em] text-white/90 sm:text-xs">DIMENSION BREAK</div>
        {landscape && (
          <div className="pointer-events-auto mt-2 flex w-full max-w-[470px] flex-col gap-3">
            <PlayBlock {...p} />
            <div className="flex w-full gap-2">
              {navBtn("runners", "🏃", "RUNNERS")}
              {navBtn("boards", "🛹", "BOARDS")}
              {navBtn("cards", "🃏", "CARDS")}
              {navBtn("missions", "🎯", "MISSIONS", daily.canClaim)}
              {navBtn("shop", "🛒", "SHOP")}
            </div>
          </div>
        )}
      </div>
      {!landscape && (
        <div className="pointer-events-auto flex w-full flex-col items-center gap-2">
          <div className="w-full max-w-md">
            <PlayBlock {...p} />
          </div>
          <div className="flex w-full max-w-md gap-1.5">
            {navBtn("runners", "🏃", "RUNNERS")}
            {navBtn("boards", "🛹", "BOARDS")}
            {navBtn("cards", "🃏", "CARDS")}
            {navBtn("missions", "🎯", "MISSIONS", daily.canClaim)}
            {navBtn("shop", "🛒", "SHOP")}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="safe-pad pointer-events-none absolute inset-0 z-10 flex flex-col gap-2 fade-in">
      <div className="pointer-events-auto flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          <Pill>
            <Coin />
            <span className="tabular-nums">{save.coins.toLocaleString()}</span>
          </Pill>
          <Pill className="text-sm sm:text-base"><Glyph e="🔑" /> {save.keys}</Pill>
          <Pill className="text-sm sm:text-base"><Glyph e="🛹" /> {save.boards}</Pill>
        </div>
        <div className="flex gap-1.5">
          <button onClick={p.cycleQuality} className="btn-glass flex h-11 items-center gap-1.5 rounded-2xl px-3 text-[10px] font-extrabold tracking-wider sm:h-12 sm:text-xs">
            <GfxIcon />
            {save.quality.toUpperCase()}
          </button>
          <IconBtn onClick={p.toggleMute} label="Toggle sound">
            <SoundIcon off={save.muted} />
          </IconBtn>
        </div>
      </div>

      {tab === "home" ? (
        home
      ) : (
        <div className={`pointer-events-none flex min-h-0 flex-1 ${landscape ? "items-stretch justify-start pb-1" : "items-end"}`}>
          {tab === "runners" && runners}
          {tab === "boards" && boards}
          {tab === "cards" && cards}
          {tab === "missions" && missions}
          {tab === "shop" && shop}
        </div>
      )}
    </div>
  );
}

function PlayBlock({ save, update, play, adBusy, setView, setTod }: Props) {
  return (
    <>
      <button onClick={play} disabled={adBusy} className="btn-play title-font pulse w-full rounded-3xl py-3 text-4xl tracking-wider text-white stroke-text sm:py-4 sm:text-5xl">
        PLAY
      </button>
      <div className="flex w-full items-stretch gap-2">
        <button
          onClick={() => {
            audio.click();
            update({ useHead: !save.useHead });
          }}
          className={`flex flex-1 items-center justify-center gap-2 rounded-2xl px-2 py-2 text-xs font-black active:scale-95 sm:text-sm ${save.useHead && save.headstarts > 0 ? "btn-orange" : "btn-glass"}`}
        >
          <Glyph e="🚀" /> HEAD START <span className="rounded-full bg-black/40 px-2">x{save.headstarts}</span>
        </button>
        <button
          onClick={() => {
            const order = VIEWS.map((v) => v.id);
            setView(order[(order.indexOf(save.view) + 1) % order.length]);
          }}
          className="btn-glass flex flex-1 items-center justify-center gap-2 rounded-2xl px-2 py-2 text-xs font-black active:scale-95 sm:text-sm"
        >
          <EyeIcon /> {VIEWS.find((v) => v.id === save.view)?.label}
        </button>
      </div>
      <div className="flex w-full items-center justify-between gap-1 rounded-2xl bg-black/35 p-1">
        {TODS.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              audio.click();
              setTod(t.id);
            }}
            className={`flex flex-1 items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-[10px] font-black tracking-wide active:scale-95 sm:text-xs ${save.tod === t.id ? "bg-white/25 ring-1 ring-yellow-300" : ""}`}
          >
            <span><Glyph e={t.icon} /></span>
            {t.label}
          </button>
        ))}
      </div>
      <div className="text-center text-[11px] font-bold tracking-wider text-white/80 sm:text-xs">
        <Glyph e="🏆" /> BEST {save.best.toLocaleString()} · LV {save.level} · x{scoreMultiplierForLevel(save.level).toFixed(1)}
      </div>
      <div className="text-center text-[10px] font-bold tracking-wider text-white/55 sm:text-[11px]">
        <Glyph e="🏃" /> {save.totalRuns.toLocaleString()} RUNS · <Glyph e="📏" /> {(save.totalDistance / 1000).toFixed(1)} KM · <Glyph e="🪙" /> {save.totalCoinsCollected.toLocaleString()} SHARDS
      </div>
    </>
  );
}

export type { Quality };
