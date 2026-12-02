// Gameplay modifiers produced by runner perks + equipped cards.
export interface Mods {
  coin: number; // coin value multiplier
  score: number; // score multiplier
  magnet: number; // magnet duration multiplier
  jet: number; // jetpack duration multiplier
  boots: number; // super-sneakers duration multiplier
  x2: number; // x2 duration multiplier
  hover: number; // hoverboard duration multiplier
  luck: number; // pickup spawn multiplier
  flow: number; // flow gain multiplier
  shield: number; // free shields at start of run
  revive: number; // free auto-revives per run
  head: number; // extra head-start seconds
  sky: number; // sky-dive coin multiplier
  drill: number; // underground duration multiplier
  rift: number; // dimension duration + coin multiplier
  surfer: number; // train-roof score multiplier
  night: number; // score multiplier during night
  jump: number; // jump height multiplier
}

export const baseMods = (): Mods => ({
  coin: 1,
  score: 1,
  magnet: 1,
  jet: 1,
  boots: 1,
  x2: 1,
  hover: 1,
  luck: 1,
  flow: 1,
  shield: 0,
  revive: 0,
  head: 0,
  sky: 1,
  drill: 1,
  rift: 1,
  surfer: 1,
  night: 1,
  jump: 1,
});

const ADDITIVE: Array<keyof Mods> = ["shield", "revive", "head"];

export function mergeMods(target: Mods, add: Partial<Mods>) {
  for (const k of Object.keys(add) as Array<keyof Mods>) {
    const v = add[k]!;
    if (ADDITIVE.includes(k)) target[k] += v;
    else target[k] *= v;
  }
}
