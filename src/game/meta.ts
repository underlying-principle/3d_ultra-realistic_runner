import { SKINS } from "./characters";
import { baseMods, mergeMods, type Mods } from "./mods";
import type { SaveData } from "./platform";

// ============================================================================
// Cards
// ============================================================================
export type Rarity = "common" | "rare" | "epic" | "legendary";

export interface CardDef {
  id: string;
  name: string;
  rarity: Rarity;
  icon: string;
  desc: (l: number) => string;
  mods: (l: number) => Partial<Mods>;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

export const CARDS: CardDef[] = [
  { id: "coin", name: "Coin Collector", rarity: "common", icon: "🪙", desc: (l) => `Coins worth +${pct(0.08 * l)}`, mods: (l) => ({ coin: 1 + 0.08 * l }) },
  { id: "magnet", name: "Magnet Master", rarity: "common", icon: "🧲", desc: (l) => `Magnet lasts +${pct(0.15 * l)}`, mods: (l) => ({ magnet: 1 + 0.15 * l }) },
  { id: "score", name: "Score Surge", rarity: "common", icon: "📈", desc: (l) => `Score +${pct(0.06 * l)}`, mods: (l) => ({ score: 1 + 0.06 * l }) },
  { id: "boots", name: "Spring Heels", rarity: "common", icon: "👟", desc: (l) => `Sneakers last +${pct(0.15 * l)}`, mods: (l) => ({ boots: 1 + 0.15 * l }) },
  { id: "jet", name: "Jet Engineer", rarity: "rare", icon: "🚀", desc: (l) => `Jetpack lasts +${pct(0.12 * l)}`, mods: (l) => ({ jet: 1 + 0.12 * l }) },
  { id: "luck", name: "Lucky Charm", rarity: "rare", icon: "🍀", desc: (l) => `Pickups spawn +${pct(0.2 * l)} more`, mods: (l) => ({ luck: 1 + 0.2 * l }) },
  { id: "hover", name: "Riftboard Pro", rarity: "rare", icon: "🛹", desc: (l) => `Riftboards last +${pct(0.2 * l)}`, mods: (l) => ({ hover: 1 + 0.2 * l }) },
  { id: "sky", name: "Sky Pilot", rarity: "rare", icon: "🪂", desc: (l) => `Sky Dive coins +${pct(0.25 * l)}`, mods: (l) => ({ sky: 1 + 0.25 * l }) },
  { id: "head", name: "Rocket Start", rarity: "rare", icon: "🏁", desc: (l) => `Head Start +${(0.5 * l).toFixed(1)}s`, mods: (l) => ({ head: 0.5 * l }) },
  { id: "owl", name: "Night Owl", rarity: "rare", icon: "🦉", desc: (l) => `Score +${pct(0.1 * l)} at night`, mods: (l) => ({ night: 1 + 0.1 * l }) },
  { id: "guardian", name: "Guardian Angel", rarity: "epic", icon: "😇", desc: (l) => `Start with ${l >= 3 ? 2 : 1} shield${l >= 3 ? "s" : ""}`, mods: (l) => ({ shield: l >= 3 ? 2 : 1 }) },
  { id: "flow", name: "Flow State", rarity: "epic", icon: "🌊", desc: (l) => `Flow builds +${pct(0.2 * l)} faster`, mods: (l) => ({ flow: 1 + 0.2 * l }) },
  { id: "mole", name: "Mole King", rarity: "epic", icon: "⛏️", desc: (l) => `Underground lasts +${pct(0.25 * l)}`, mods: (l) => ({ drill: 1 + 0.25 * l }) },
  { id: "surfer", name: "Train Surfer", rarity: "epic", icon: "🚆", desc: (l) => `Roof score +${pct(0.25 * l)}`, mods: (l) => ({ surfer: 1 + 0.25 * l }) },
  { id: "rift", name: "Rift Walker", rarity: "legendary", icon: "🌀", desc: (l) => `Rift lasts & pays +${pct(0.3 * l)}`, mods: (l) => ({ rift: 1 + 0.3 * l }) },
  { id: "wind", name: "Second Wind", rarity: "legendary", icon: "💫", desc: (l) => `Free revive each run${l >= 4 ? " (x2)" : ""}`, mods: (l) => ({ revive: l >= 4 ? 2 : 1 }) },
  { id: "gold", name: "Golden Touch", rarity: "legendary", icon: "👑", desc: (l) => `Coins +${pct(0.12 * l)} · Score +${pct(0.05 * l)}`, mods: (l) => ({ coin: 1 + 0.12 * l, score: 1 + 0.05 * l }) },
];

export const RARITY: Record<Rarity, { label: string; color: string; weight: number }> = {
  common: { label: "COMMON", color: "#9fb3c8", weight: 60 },
  rare: { label: "RARE", color: "#35a7ff", weight: 28 },
  epic: { label: "EPIC", color: "#b04dff", weight: 9 },
  legendary: { label: "LEGENDARY", color: "#ffb52b", weight: 3 },
};

const LEVEL_AT = [0, 1, 3, 6, 11, 20];
export const MAX_CARD_LEVEL = 5;
export const MAX_CARD_COPIES = 20;
export const DUPLICATE_CARD_COINS: Record<Rarity, number> = { common: 75, rare: 150, epic: 300, legendary: 600 };
export const cardLevel = (copies: number) => {
  let l = 0;
  for (let i = 1; i < LEVEL_AT.length; i++) if (copies >= LEVEL_AT[i]) l = i;
  return l;
};
export const nextLevelAt = (copies: number) => {
  const l = cardLevel(copies);
  return l >= MAX_CARD_LEVEL ? null : LEVEL_AT[l + 1];
};
export const cardById = (id: string) => CARDS.find((c) => c.id === id) ?? CARDS[0];

/** adds card copies up to MAX_CARD_COPIES and converts overflow duplicates into bonus coins */
export function awardCard(cards: Record<string, number>, id: string, amount = 1): { cards: Record<string, number>; added: number; bonusCoins: number } {
  const cur = cards[id] ?? 0;
  const room = Math.max(0, MAX_CARD_COPIES - cur);
  const added = Math.min(amount, room);
  const overflow = Math.max(0, amount - added);
  const bonusCoins = overflow * DUPLICATE_CARD_COINS[cardById(id).rarity];
  const next = added > 0 ? { ...cards, [id]: cur + added } : cards;
  return { cards: next, added, bonusCoins };
}

export function rollCard(minRarity: Rarity = "common"): string {
  const order: Rarity[] = ["common", "rare", "epic", "legendary"];
  const min = order.indexOf(minRarity);
  const pool = CARDS.filter((c) => order.indexOf(c.rarity) >= min);
  let tot = 0;
  for (const c of pool) tot += RARITY[c.rarity].weight / CARDS.filter((x) => x.rarity === c.rarity).length;
  let r = Math.random() * tot;
  for (const c of pool) {
    r -= RARITY[c.rarity].weight / CARDS.filter((x) => x.rarity === c.rarity).length;
    if (r <= 0) return c.id;
  }
  return pool[0].id;
}

export interface PackDef {
  id: string;
  name: string;
  price: number;
  count: number;
  min: Rarity;
  color: string;
  blurb: string;
}
export const PACKS: PackDef[] = [
  { id: "bronze", name: "Bronze Pack", price: 400, count: 2, min: "common", color: "#c98550", blurb: "2 cards" },
  { id: "silver", name: "Silver Pack", price: 1400, count: 3, min: "rare", color: "#c9d3e0", blurb: "3 cards · 1 Rare+" },
  { id: "gold", name: "Gold Pack", price: 3600, count: 4, min: "epic", color: "#ffc933", blurb: "4 cards · 1 Epic+" },
];

// ============================================================================
// Hoverboards
// ============================================================================
export interface BoardDef {
  name: string;
  price: number;
  edge: number;
  glow: number;
  perk: string;
  dur: number; // duration multiplier
  coin: number;
  score: number;
  hits: number; // hits absorbed
}
export const BOARDS: BoardDef[] = [
  { name: "Classic", price: 0, edge: 0x35e0ff, glow: 0x35e0ff, perk: "Absorbs 1 crash", dur: 1, coin: 1, score: 1, hits: 1 },
  { name: "Inferno", price: 1500, edge: 0xff7a1c, glow: 0xff5a14, perk: "+25% coins while riding", dur: 1, coin: 1.25, score: 1, hits: 1 },
  { name: "Aurora", price: 2500, edge: 0x7dff6a, glow: 0x7dff6a, perk: "+30% ride time", dur: 1.3, coin: 1, score: 1, hits: 1 },
  { name: "Royal", price: 4000, edge: 0xffc933, glow: 0xffc933, perk: "+25% score while riding", dur: 1, coin: 1, score: 1.25, hits: 1 },
  { name: "Phantom", price: 6000, edge: 0xffffff, glow: 0xb06aff, perk: "Absorbs 2 crashes", dur: 1, coin: 1, score: 1, hits: 2 },
];

export const BOARD_TIME = 30;

// ============================================================================
// Shop
// ============================================================================
export interface ShopItem {
  id: string;
  name: string;
  icon: string;
  price: number;
  blurb: string;
  grant: Partial<Pick<SaveData, "boards" | "headstarts" | "keys">> & { box?: number };
}
export const SHOP: ShopItem[] = [
  { id: "board1", name: "Riftboard", icon: "🛹", price: 300, blurb: "Crash shield · ride 30s", grant: { boards: 1 } },
  { id: "board5", name: "Riftboard x5", icon: "🛹", price: 1200, blurb: "Save 20%", grant: { boards: 5 } },
  { id: "head1", name: "Head Start", icon: "🚀", price: 250, blurb: "Rocket launch at start", grant: { headstarts: 1 } },
  { id: "head5", name: "Head Start x5", icon: "🚀", price: 1000, blurb: "Save 20%", grant: { headstarts: 5 } },
  { id: "key1", name: "Key", icon: "🔑", price: 700, blurb: "Continue after a crash", grant: { keys: 1 } },
  { id: "key3", name: "Keys x3", icon: "🔑", price: 1800, blurb: "Save 14%", grant: { keys: 3 } },
  { id: "box", name: "Mystery Box", icon: "🎁", price: 500, blurb: "Random loot!", grant: { box: 1 } },
];

export type Reward = { kind: "coins" | "keys" | "boards" | "headstarts" | "card"; amount: number; id?: string; label: string; icon: string };

export function rollBox(): Reward {
  const r = Math.random();
  if (r < 0.4) {
    const a = 100 + Math.floor(Math.random() * 5) * 60;
    return { kind: "coins", amount: a, label: `${a} Coins`, icon: "🪙" };
  }
  if (r < 0.55) return { kind: "keys", amount: 1, label: "1 Key", icon: "🔑" };
  if (r < 0.7) return { kind: "boards", amount: 1, label: "Riftboard", icon: "🛹" };
  if (r < 0.82) return { kind: "headstarts", amount: 1, label: "Head Start", icon: "🚀" };
  const id = rollCard(Math.random() < 0.2 ? "rare" : "common");
  return { kind: "card", amount: 1, id, label: cardById(id).name, icon: cardById(id).icon };
}

export function grantReward(s: SaveData, r: Reward): Partial<SaveData> {
  switch (r.kind) {
    case "coins":
      return { coins: s.coins + r.amount };
    case "keys":
      return { keys: s.keys + r.amount };
    case "boards":
      return { boards: s.boards + r.amount };
    case "headstarts":
      return { headstarts: s.headstarts + r.amount };
    case "card": {
      const aw = awardCard(s.cards, r.id!, r.amount);
      return aw.bonusCoins > 0 ? { cards: aw.cards, coins: s.coins + aw.bonusCoins } : { cards: aw.cards };
    }
  }
}

// ============================================================================
// Missions
// ============================================================================
export interface MissionTpl {
  id: string;
  text: (n: number) => string;
  stat: string;
  base: number;
  maxTarget?: number;
  mode: "sum" | "max";
  icon: string;
}
export const MISSION_TPLS: MissionTpl[] = [
  { id: "coins", text: (n) => `Collect ${n} coins`, stat: "coins", base: 250, mode: "sum", icon: "🪙" },
  { id: "dist", text: (n) => `Run ${n} meters`, stat: "distance", base: 2500, mode: "sum", icon: "📏" },
  { id: "jump", text: (n) => `Jump ${n} times`, stat: "jumps", base: 40, mode: "sum", icon: "⤴️" },
  { id: "roll", text: (n) => `Roll ${n} times`, stat: "rolls", base: 30, mode: "sum", icon: "🌀" },
  { id: "near", text: (n) => `Pull off ${n} near-misses`, stat: "near", base: 12, mode: "sum", icon: "😮" },
  { id: "roof", text: (n) => `Surf train roofs for ${n}s`, stat: "roof", base: 25, mode: "sum", icon: "🚆" },
  { id: "hover", text: (n) => `Ride a riftboard ${n} time${n > 1 ? "s" : ""}`, stat: "hover", base: 2, mode: "sum", icon: "🛹" },
  { id: "power", text: (n) => `Grab ${n} power-ups`, stat: "power", base: 8, mode: "sum", icon: "⚡" },
  { id: "rings", text: (n) => `Fly through ${n} sky rings`, stat: "rings", base: 10, mode: "sum", icon: "🪂" },
  { id: "rift", text: (n) => `Enter the Rift ${n} time${n > 1 ? "s" : ""}`, stat: "rift", base: 1, mode: "sum", icon: "🌀" },
  { id: "drill", text: (n) => `Dig underground ${n} time${n > 1 ? "s" : ""}`, stat: "drill", base: 1, mode: "sum", icon: "⛏️" },
  { id: "boxes", text: (n) => `Open ${n} mystery boxes`, stat: "boxes", base: 2, mode: "sum", icon: "🎁" },
  { id: "flow", text: (n) => `Reach Flow x${n} in one run`, stat: "flowMax", base: 3, maxTarget: 8, mode: "max", icon: "🌊" },
  { id: "score", text: (n) => `Score ${n} in a single run`, stat: "score", base: 8000, mode: "max", icon: "🏆" },
];

export interface MissionSlot {
  tpl: string;
  target: number;
  progress: number;
  done: boolean;
  coins: number;
  keys: number;
}

const roundNice = (n: number) => (n >= 1000 ? Math.round(n / 500) * 500 : n >= 100 ? Math.round(n / 10) * 10 : Math.round(n));

export function newMission(level: number, avoid: string[]): MissionSlot {
  const pool = MISSION_TPLS.filter((t) => !avoid.includes(t.id));
  const t = pool[Math.floor(Math.random() * pool.length)] ?? MISSION_TPLS[0];
  const k = 1 + (level - 1) * 0.35;
  const raw = Math.max(1, roundNice(t.base * k * (0.85 + Math.random() * 0.4)));
  const target = Math.min(t.maxTarget ?? Infinity, raw);
  return { tpl: t.id, target, progress: 0, done: false, coins: 120 + level * 40, keys: Math.random() < 0.25 ? 1 : 0 };
}

export function newMissionSet(level: number): MissionSlot[] {
  const out: MissionSlot[] = [];
  for (let i = 0; i < 3; i++) out.push(newMission(level, out.map((m) => m.tpl)));
  return out;
}

export const scoreMultiplierForLevel = (level: number) => 1 + (level - 1) * 0.1;

export interface MissionResult {
  save: Partial<SaveData>;
  completed: MissionSlot[];
  leveledUp: boolean;
}

export function applyRunStats(s: SaveData, stats: Record<string, number>): MissionResult {
  let coins = 0;
  let keys = 0;
  const completed: MissionSlot[] = [];
  let level = s.level;
  let setDone = s.setDone;
  const slots = s.missions.map((m) => ({ ...m }));
  for (const m of slots) {
    if (m.done) continue;
    const t = MISSION_TPLS.find((x) => x.id === m.tpl);
    if (!t) {
      m.done = true;
      setDone++;
      continue;
    }
    const target = Math.min(t.maxTarget ?? Infinity, Math.max(1, m.target));
    m.target = target;
    const v = stats[t.stat] ?? 0;
    m.progress = t.mode === "max" ? Math.max(m.progress, v) : m.progress + v;
    if (m.progress >= target) {
      m.progress = target;
      m.done = true;
      coins += m.coins;
      keys += m.keys;
      completed.push({ ...m });
      setDone++;
    }
  }
  let leveledUp = false;
  let missions = slots;
  if (slots.every((m) => m.done)) {
    // whole set cleared -> level up and fresh missions
    level++;
    leveledUp = true;
    setDone = 0;
    missions = newMissionSet(level);
    coins += 300;
  } else {
    // completed slots stay visible (as done) until the whole set is cleared
    missions = slots;
  }
  return { save: { missions, level, setDone, coins: s.coins + coins, keys: s.keys + keys }, completed, leveledUp };
}

// ============================================================================
// Daily reward
// ============================================================================
export interface DailyDef {
  day: number;
  icon: string;
  label: string;
  reward: Reward[];
}
export const DAILY: DailyDef[] = [
  { day: 1, icon: "🪙", label: "250 Coins", reward: [{ kind: "coins", amount: 250, label: "250 Coins", icon: "🪙" }] },
  { day: 2, icon: "🛹", label: "Riftboard", reward: [{ kind: "boards", amount: 1, label: "Riftboard", icon: "🛹" }] },
  { day: 3, icon: "🪙", label: "500 Coins", reward: [{ kind: "coins", amount: 500, label: "500 Coins", icon: "🪙" }] },
  { day: 4, icon: "🃏", label: "Card x2", reward: [] },
  { day: 5, icon: "🔑", label: "2 Keys", reward: [{ kind: "keys", amount: 2, label: "2 Keys", icon: "🔑" }] },
  { day: 6, icon: "🚀", label: "Head Start x3", reward: [{ kind: "headstarts", amount: 3, label: "3 Head Starts", icon: "🚀" }] },
  { day: 7, icon: "🎁", label: "MEGA", reward: [{ kind: "coins", amount: 1500, label: "1500 Coins", icon: "🪙" }, { kind: "keys", amount: 3, label: "3 Keys", icon: "🔑" }, { kind: "boards", amount: 2, label: "2 Riftboards", icon: "🛹" }] },
];

export const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

export function dailyState(s: SaveData) {
  const today = todayStr();
  if (s.lastDaily === today) {
    const claimed = s.dailyStreak > 0 ? ((s.dailyStreak - 1) % 7) + 1 : 0;
    return { canClaim: false, day: Math.max(0, claimed - 1), claimedCount: claimed };
  }
  const last = s.lastDaily ? new Date(s.lastDaily.split("-").map(Number).join("/")) : null;
  const diff = last ? Math.round((new Date(today.split("-").join("/")).getTime() - last.getTime()) / 86400000) : 99;
  const streak = diff === 1 ? s.dailyStreak : 0;
  return { canClaim: true, day: streak % 7, claimedCount: streak % 7 };
}

export function claimDaily(s: SaveData): { save: Partial<SaveData>; rewards: Reward[] } {
  const st = dailyState(s);
  const def = DAILY[st.day];
  let rewards = def.reward;
  if (def.day === 4) {
    const a = rollCard("rare");
    const b = rollCard("common");
    rewards = [a, b].map((id) => ({ kind: "card" as const, amount: 1, id, label: cardById(id).name, icon: cardById(id).icon }));
  }
  let cur: SaveData = { ...s };
  for (const r of rewards) cur = { ...cur, ...grantReward(cur, r) };
  return { save: { ...cur, lastDaily: todayStr(), dailyStreak: st.day + 1 }, rewards };
}

// ============================================================================
// Final modifiers
// ============================================================================
export function computeMods(s: SaveData): Mods {
  const m = baseMods();
  const skin = SKINS[s.skin] ?? SKINS[0];
  mergeMods(m, skin.mods);
  for (const id of s.equipped) {
    const c = CARDS.find((x) => x.id === id);
    const copies = s.cards[id] ?? 0;
    const l = cardLevel(copies);
    if (c && l > 0) mergeMods(m, c.mods(l));
  }
  return m;
}
