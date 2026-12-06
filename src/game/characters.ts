import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Mods } from "./mods";
import type { AvatarKind } from "./avatars";

export type Hat = "cap" | "beanie" | "astro" | "mohawk" | "headband" | "crown" | "catears" | "knight" | "pharaoh" | "robot" | "goggles" | "ninja" | "hood" | "afro" | "bun";
export type Extra = "cape" | "scarf" | "tail" | "spikes" | "shoulders" | "pauldrons" | "collar" | "antenna" | "dinoback" | "visor";

export interface SkinDef {
  name: string;
  title: string;
  price: number;
  hoodie: number;
  pants: number;
  skin: number;
  cap: number;
  shoes: number;
  accent: number;
  pack: number;
  hat?: Hat;
  extras?: Extra[];
  model?: AvatarKind;
  /** per-runner body proportions (all multipliers, 1 = model default) */
  body?: BodyDef;
  ghost?: boolean;
  metal?: boolean;
  perk: string;
  mods: Partial<Mods>;
}

export interface BodyDef {
  h: number;
  spine: number;
  head: number;
  legs: number;
  arms: number;
  /** silhouette widths: waist / pelvis / chest-shoulder girth (1 = model default) */
  waist?: number;
  hips?: number;
  chest?: number;
}

export const SKINS: SkinDef[] = [
  { name: "KAI", body: { h: 1.0, spine: 1.0, head: 1.0, legs: 1.0, arms: 1.0 }, model: "male", title: "Street Runner", price: 0, hoodie: 0xff5a36, pants: 0x26324a, skin: 0xc98f62, cap: 0x1b1f2a, shoes: 0xf4f4f4, accent: 0x35e0ff, pack: 0x35e0ff, perk: "Balanced runner · +5% score", mods: { score: 1.05 } },
  { name: "MIRA", body: { h: 0.94, spine: 0.92, head: 1.06, legs: 1.08, arms: 0.92 }, model: "female", title: "Coin Diva", price: 250, hoodie: 0x7a3cff, pants: 0x1d1d26, skin: 0x8d5a3c, cap: 0xff6fb1, shoes: 0xffd23b, accent: 0xff6fb1, pack: 0xff6fb1, perk: "Coins are worth +15%", mods: { coin: 1.15 } },
  { name: "ZED", body: { h: 1.1, spine: 0.9, head: 0.94, legs: 1.1, arms: 1.12 }, model: "male", title: "Magnet Mind", price: 600, hoodie: 0x22b866, pants: 0x3b3f48, skin: 0xf0c8a0, cap: 0xffd23b, shoes: 0xff3b4a, accent: 0xffd23b, pack: 0x2b2f38, hat: "goggles", perk: "Magnets last 40% longer", mods: { magnet: 1.4 } },
  { name: "NOVA", body: { h: 1.04, spine: 0.96, head: 0.96, legs: 1.16, arms: 1.0 }, model: "female", title: "Spring Legs", price: 1200, hoodie: 0xf4c430, pants: 0x101014, skin: 0x5a3a28, cap: 0xf4f4f4, shoes: 0x35e0ff, accent: 0x111111, pack: 0x1a1a22, perk: "Higher jumps · sneakers last 30% longer", mods: { jump: 1.08, boots: 1.3 } },
  { name: "JUNO", body: { h: 0.98, spine: 1.12, head: 1.12, legs: 0.98, arms: 1.0 }, model: "female", title: "Astronaut", price: 1500, hoodie: 0xf2f4f8, pants: 0xdfe3ea, skin: 0xe0b48c, cap: 0xf2f4f8, shoes: 0xff7a1c, accent: 0xff7a1c, pack: 0xd7dce6, hat: "astro", extras: ["antenna"], perk: "Jetpack +30% · Sky Dive coins x1.5", mods: { jet: 1.3, sky: 1.5 } },
  { name: "SHADE", body: { h: 0.96, spine: 0.93, head: 0.94, legs: 1.06, arms: 1.04 }, model: "soldier", title: "Rooftop Ninja", price: 1800, hoodie: 0x14161c, pants: 0x0c0d12, skin: 0xd9a77c, cap: 0x14161c, shoes: 0x14161c, accent: 0xe0213a, pack: 0x1e2028, hat: "ninja", extras: ["scarf"], perk: "Flow meter builds 50% faster", mods: { flow: 1.5 } },
  { name: "BOLT", body: { h: 1.12, spine: 1.3, head: 0.9, legs: 0.96, arms: 1.2 }, model: "soldier", title: "Combat Bot", price: 2200, hoodie: 0x9aa4b4, pants: 0x4b5260, skin: 0xb9c3d1, cap: 0x4b5260, shoes: 0x2a2f38, accent: 0x35ffa8, pack: 0x394050, hat: "robot", metal: true, perk: "Starts every run with a shield", mods: { shield: 1 } },
  { name: "REX", body: { h: 0.92, spine: 1.2, head: 1.1, legs: 0.86, arms: 0.9 }, model: "male", title: "Dino Dash", price: 2600, hoodie: 0x3fae4f, pants: 0x2b7a38, skin: 0x7fd08a, cap: 0x3fae4f, shoes: 0xffd23b, accent: 0xffd23b, pack: 0x2b7a38, hat: "hood", extras: ["dinoback", "tail"], perk: "Train-roof score x1.5 · coins +10%", mods: { surfer: 1.5, coin: 1.1 } },
  { name: "LUNA", body: { h: 0.9, spine: 0.9, head: 1.1, legs: 1.02, arms: 0.95 }, model: "female", title: "Night Cat", price: 3000, hoodie: 0x2b2f6e, pants: 0x1a1a3a, skin: 0xe8c3a2, cap: 0x2b2f6e, shoes: 0xff6fe0, accent: 0xff6fe0, pack: 0x35e0ff, hat: "catears", extras: ["tail"], perk: "+35% score at night · luckier pickups", mods: { night: 1.35, luck: 1.2 } },
  { name: "SIR RAIL", body: { h: 1.08, spine: 1.22, head: 0.92, legs: 1.0, arms: 1.1 }, model: "soldier", title: "Iron Knight", price: 3600, hoodie: 0x8e98a8, pants: 0x5a6270, skin: 0xe0b48c, cap: 0x8e98a8, shoes: 0x3a3f4a, accent: 0xd4262e, pack: 0x5a6270, hat: "knight", extras: ["cape", "pauldrons"], metal: true, perk: "Riftboards last 50% longer", mods: { hover: 1.5 } },
  { name: "RIOT", body: { h: 1.02, spine: 0.95, head: 1.0, legs: 1.06, arms: 1.1 }, model: "male", title: "Punk Rocker", price: 4200, hoodie: 0x1a1a1f, pants: 0x4a1a1a, skin: 0xcf9a72, cap: 0x1a1a1f, shoes: 0xe8e8e8, accent: 0xb6ff2a, pack: 0x2b2b30, hat: "mohawk", extras: ["shoulders"], perk: "x2 multiplier lasts 50% longer", mods: { x2: 1.5, score: 1.1 } },
  { name: "RA", body: { h: 0.98, spine: 1.15, head: 1.04, legs: 0.94, arms: 0.98 }, model: "male", title: "Pharaoh", price: 5000, hoodie: 0xf1e3b8, pants: 0xe9d6a0, skin: 0x9a643f, cap: 0xffc933, shoes: 0xc99a2e, accent: 0x1fb6d4, pack: 0xc99a2e, hat: "pharaoh", extras: ["collar", "cape"], perk: "Coins +25% · Drill lasts 40% longer", mods: { coin: 1.25, drill: 1.4 } },
  { name: "SPECTRE", body: { h: 1.08, spine: 0.88, head: 1.0, legs: 1.14, arms: 1.15 }, model: "female", title: "Rift Ghost", price: 6500, hoodie: 0x5ad7ff, pants: 0x2f7fb0, skin: 0xa9ecff, cap: 0x5ad7ff, shoes: 0xbff3ff, accent: 0xffffff, pack: 0x7fe3ff, hat: "hood", ghost: true, perk: "1 free revive per run · Rift +50%", mods: { revive: 1, rift: 1.5 } },
  // --- diverse cast: different builds, ages and origins on the same three rigs ---
  { name: "KOJO", body: { h: 1.06, spine: 1.02, head: 0.98, legs: 1.05, arms: 1.08, waist: 1.05, hips: 0.95, chest: 1.22 }, model: "male", title: "Track Star", price: 3300, hoodie: 0x1e7a4a, pants: 0x14202e, skin: 0x5a3a26, cap: 0x120c08, shoes: 0xffd23b, accent: 0xffd23b, pack: 0x1e7a4a, hat: "afro", perk: "Flow builds 15% faster · jumps 6% higher", mods: { flow: 1.15, jump: 1.06 } },
  { name: "GISELLE", body: { h: 0.99, spine: 0.98, head: 1.0, legs: 1.07, arms: 0.94, waist: 1.1, hips: 1.3, chest: 1.12 }, model: "female", title: "Snow Dancer", price: 3800, hoodie: 0xe8ecf4, pants: 0x2a3140, skin: 0xf2cfae, cap: 0xd8487c, shoes: 0xe8ecf4, accent: 0xd8487c, pack: 0xd8487c, hat: "beanie", perk: "Sneakers last 20% longer · coins +8%", mods: { boots: 1.2, coin: 1.08 } },
  { name: "ROSE", body: { h: 0.85, spine: 1.0, head: 1.1, legs: 0.95, arms: 0.96, waist: 1.16, hips: 1.12 }, model: "female", title: "Grandmaster", price: 4400, hoodie: 0x7a4a9e, pants: 0x33284a, skin: 0xeec4a0, cap: 0xd9d9e0, shoes: 0x4a3a5a, accent: 0xffd23b, pack: 0x7a4a9e, hat: "bun", perk: "Magnets last 35% longer · +5% score", mods: { magnet: 1.35, score: 1.05 } },
  { name: "PIP", body: { h: 0.74, spine: 0.95, head: 1.5, legs: 1.02, arms: 0.98, waist: 0.86 }, model: "male", title: "Kid Prodigy", price: 5200, hoodie: 0x2a9df4, pants: 0x1a2434, skin: 0xe8b48c, cap: 0xff5a36, shoes: 0x35e0ff, accent: 0xffd23b, pack: 0x2a9df4, perk: "Luckiest runner: pickups +35%", mods: { luck: 1.35 } },
  { name: "BRUNO", body: { h: 0.97, spine: 1.0, head: 1.0, legs: 0.94, arms: 1.06, waist: 1.5, hips: 1.22, chest: 1.14 }, model: "male", title: "Freight Tank", price: 5800, hoodie: 0xd85a20, pants: 0x2b2f38, skin: 0xd9a06c, cap: 0x2b2f38, shoes: 0x1a1a1a, accent: 0xffd23b, pack: 0xd85a20, hat: "beanie", perk: "Starts with a shield · underground +20%", mods: { shield: 1, drill: 1.2 } },
];

export const GUARD_SKIN: SkinDef = {
  // upgraded Rift Warden pursuer: armored suit, pauldrons, cloak, glowing magenta-crimson trim
  name: "WARDEN",
  model: "soldier",
  title: "Rift Enforcer",
  price: 0,
  hoodie: 0x1f1636,
  pants: 0x130d24,
  skin: 0xbfa8d6,
  cap: 0x261248,
  shoes: 0x0f0a18,
  accent: 0xff2e6e,
  pack: 0xb06aff,
  extras: ["pauldrons", "cape"],
  body: { h: 1.1, spine: 1.1, head: 1.0, legs: 1.05, arms: 1.14, chest: 1.18 },
  metal: true,
  perk: "",
  mods: {},
};

export interface AccessoryCtx {
  head: THREE.Group;
  rig: THREE.Group;
  skull: THREE.Mesh;
  hidden: THREE.Object3D[]; // cap parts hidden when a custom hat replaces them
  eyes: THREE.Object3D[];
  accent: THREE.Material;
  hoodie: THREE.Material;
  capMat: THREE.Material;
  clothFn: (c: number, rough?: number) => THREE.Material;
  reg: (m: THREE.Mesh) => THREE.Mesh;
  flutter: THREE.Object3D[];
}

const std = (c: number, rough = 0.5, metal = 0.1, emissive = 0, ei = 0) =>
  new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal, emissive, emissiveIntensity: ei });

export function addAccessories(def: SkinDef, k: AccessoryCtx) {
  const { head, rig, reg } = k;
  const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const m = reg(new THREE.Mesh(geo, mat));
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  const hat = def.hat ?? "cap";
  const gold = std(0xffc933, 0.28, 0.95);
  const steel = std(0xaeb6c4, 0.3, 0.9);
  const dark = std(0x16181e, 0.4, 0.6);

  if (hat !== "cap" && hat !== "goggles") k.hidden.forEach((o) => (o.visible = false));

  switch (hat) {
    case "goggles": {
      const lens = std(0x35e0ff, 0.1, 0.4, 0x35e0ff, 0.5);
      const strap = std(0x222222, 0.6, 0.1);
      const band = add(head, new THREE.TorusGeometry(0.152, 0.014, 8, 28), strap, 0, 0.055, 0.0);
      band.rotation.x = Math.PI / 2;
      for (const s of [-1, 1]) {
        const l = add(head, new THREE.CylinderGeometry(0.04, 0.04, 0.03, 16), lens, s * 0.055, 0.075, -0.15);
        l.rotation.x = Math.PI / 2;
        add(head, new THREE.TorusGeometry(0.042, 0.01, 8, 16), dark, s * 0.055, 0.075, -0.158);
      }
      break;
    }
    case "beanie": {
      add(head, new THREE.SphereGeometry(0.155, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), k.capMat, 0, 0.02, 0);
      break;
    }
    case "afro": {
      // chunky natural hair: overlapping puffs crowning the head
      const hair = std(def.cap, 0.88, 0);
      for (const [x, y, z, s] of [
        [0, 0.17, 0.03, 1.0],
        [-0.1, 0.11, 0.07, 0.75],
        [0.1, 0.11, 0.07, 0.75],
        [-0.09, 0.14, -0.09, 0.7],
        [0.09, 0.14, -0.09, 0.7],
        [0, 0.08, 0.14, 0.55],
      ] as number[][]) {
        add(head, new THREE.SphereGeometry(0.12, 12, 10), hair, x, y, z).scale.setScalar(s);
      }
      break;
    }
    case "bun": {
      // senior look: hair knot at the crown, held by a thin band
      const hair = std(def.cap, 0.88, 0);
      add(head, new THREE.SphereGeometry(0.085, 14, 12), hair, 0, 0.14, 0.09);
      add(head, new THREE.SphereGeometry(0.15, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.42), hair, 0, 0.03, 0);
      const band = add(head, new THREE.TorusGeometry(0.15, 0.016, 8, 26), k.accent, 0, 0.05, 0);
      band.rotation.x = Math.PI / 2;
      break;
    }
    case "astro": {
      const glass = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0.26, envMapIntensity: 2.2 });
      const g = add(head, new THREE.SphereGeometry(0.2, 28, 20), glass, 0, 0.01, 0);
      g.castShadow = false;
      const ring = add(head, new THREE.TorusGeometry(0.17, 0.035, 10, 28), std(0xe8edf5, 0.4, 0.5), 0, -0.14, 0);
      ring.rotation.x = Math.PI / 2;
      add(head, new THREE.BoxGeometry(0.05, 0.03, 0.02), std(0xff7a1c, 0.4, 0.2, 0xff7a1c, 0.5), 0.14, 0.12, -0.12);
      break;
    }
    case "mohawk": {
      const m = std(def.accent, 0.5, 0.0, def.accent, 0.35);
      for (let i = 0; i < 7; i++) {
        const c = add(head, new THREE.ConeGeometry(0.03, 0.14 - Math.abs(i - 3) * 0.012, 8), m, 0, 0.17 - Math.abs(i - 3) * 0.012, -0.1 + i * 0.033);
        c.rotation.x = (i - 3) * 0.08;
      }
      break;
    }
    case "headband": {
      const b = add(head, new THREE.TorusGeometry(0.146, 0.016, 8, 28), k.accent, 0, 0.05, 0);
      b.rotation.x = Math.PI / 2;
      break;
    }
    case "ninja": {
      const cloth = std(def.cap, 0.8, 0.0);
      // hood-wrap over the head with a face slit
      add(head, new THREE.SphereGeometry(0.152, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), cloth, 0, 0.01, 0.005);
      const mask = add(head, new THREE.SphereGeometry(0.147, 24, 14, 0, Math.PI * 2, Math.PI * 0.62, Math.PI * 0.3), cloth, 0, 0.005, 0.005);
      mask.scale.set(1, 1, 1);
      const hb = add(head, new THREE.TorusGeometry(0.147, 0.017, 8, 28), k.accent, 0, 0.06, 0);
      hb.rotation.x = Math.PI / 2;
      for (const i of [0, 1]) {
        const tail = new THREE.Group();
        tail.position.set(0, 0.06, 0.15);
        head.add(tail);
        add(tail, new THREE.BoxGeometry(0.04, 0.2, 0.012), k.accent, 0, -0.1, 0);
        tail.rotation.z = i ? 0.25 : -0.2;
        k.flutter.push(tail);
      }
      break;
    }
    case "hood": {
      const h = add(head, new THREE.SphereGeometry(0.165, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.6), k.hoodie, 0, 0.012, 0.025);
      h.scale.set(1.05, 1.02, 1.1);
      if (def.extras?.includes("dinoback")) {
        for (let i = 0; i < 3; i++) add(head, new THREE.ConeGeometry(0.03 - i * 0.004, 0.08, 6), k.accent, 0, 0.16 - i * 0.012, -0.05 + i * 0.07);
        for (const s of [-1, 1]) add(head, new THREE.SphereGeometry(0.035, 10, 8), std(0xffffff, 0.3), s * 0.065, 0.085, -0.15);
      }
      break;
    }
    case "catears": {
      for (const s of [-1, 1]) {
        const e = add(head, new THREE.ConeGeometry(0.058, 0.14, 4), k.capMat, s * 0.085, 0.175, 0.01);
        e.rotation.z = -s * 0.28;
        const inner = add(head, new THREE.ConeGeometry(0.03, 0.085, 4), std(def.accent, 0.5, 0, def.accent, 0.5), s * 0.085, 0.165, -0.012);
        inner.rotation.z = -s * 0.28;
      }
      add(head, new THREE.SphereGeometry(0.153, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), k.capMat, 0, 0.02, 0);
      break;
    }
    case "crown": {
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        add(head, new THREE.ConeGeometry(0.025, 0.07, 6), gold, Math.cos(a) * 0.1, 0.17, Math.sin(a) * 0.1);
      }
      break;
    }
    case "knight": {
      const sh = add(head, new THREE.SphereGeometry(0.168, 26, 18, 0, Math.PI * 2, 0, Math.PI * 0.78), steel, 0, 0.0, 0);
      sh.scale.set(1, 1.08, 1.05);
      add(head, new THREE.BoxGeometry(0.2, 0.03, 0.04), dark, 0, 0.0, -0.165);
      add(head, new THREE.BoxGeometry(0.03, 0.14, 0.04), dark, 0, -0.04, -0.165);
      const plume = new THREE.Group();
      plume.position.set(0, 0.17, 0);
      plume.userData.flutterKind = "plume";
      head.add(plume);
      const pm = add(plume, new THREE.SphereGeometry(0.05, 12, 10), std(def.accent, 0.7, 0), 0, 0.03, 0.05);
      pm.scale.set(0.5, 1.1, 2.4);
      k.flutter.push(plume);
      break;
    }
    case "pharaoh": {
      const stripeA = std(0xffc933, 0.3, 0.9);
      const stripeB = std(0x1b4fb0, 0.45, 0.3);
      const dome = add(head, new THREE.SphereGeometry(0.158, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.58), stripeA, 0, 0.02, 0.01);
      dome.scale.set(1, 1.05, 1.05);
      for (const s of [-1, 1]) {
        for (let i = 0; i < 4; i++) add(head, new THREE.BoxGeometry(0.052, 0.058, 0.17), i % 2 ? stripeB : stripeA, s * 0.158, -0.02 - i * 0.052, 0.05);
      }
      add(head, new THREE.ConeGeometry(0.018, 0.06, 6), gold, 0, 0.155, -0.14);
      break;
    }
    case "robot": {
      k.skull.visible = false;
      k.eyes.forEach((e) => (e.visible = false));
      const body = add(head, new RoundedBoxGeometry(0.3, 0.27, 0.27, 3, 0.06), std(def.hoodie, 0.28, 0.9), 0, 0, 0);
      body.castShadow = true;
      const vis = add(head, new RoundedBoxGeometry(0.23, 0.09, 0.03, 2, 0.02), std(0x04070a, 0.1, 0.5), 0, 0.01, -0.135);
      vis.castShadow = false;
      const glowM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 3.0, 1.9), toneMapped: false });
      for (const s of [-1, 1]) add(head, new THREE.BoxGeometry(0.07, 0.035, 0.012), glowM, s * 0.06, 0.012, -0.153);
      add(head, new THREE.CylinderGeometry(0.008, 0.008, 0.12, 6), steel, 0.08, 0.2, 0);
      add(head, new THREE.SphereGeometry(0.02, 10, 8), std(0xff3b4a, 0.3, 0.2, 0xff3b4a, 1.2), 0.08, 0.265, 0);
      break;
    }
  }

  for (const ex of def.extras ?? []) {
    switch (ex) {
      case "cape": {
        const g = new THREE.Group();
        g.position.set(0, 1.42, 0.2);
        rig.add(g);
        const capeMat = new THREE.MeshStandardMaterial({ color: def.accent, roughness: 0.7, side: THREE.DoubleSide });
        const m = add(g, new THREE.PlaneGeometry(0.46, 0.85, 1, 4), capeMat, 0, -0.42, 0.02);
        m.castShadow = false;
        k.flutter.push(g);
        break;
      }
      case "scarf": {
        const g = new THREE.Group();
        g.position.set(0, 1.44, 0.14);
        rig.add(g);
        const sm = new THREE.MeshStandardMaterial({ color: def.accent, roughness: 0.7, side: THREE.DoubleSide });
        add(g, new THREE.PlaneGeometry(0.1, 0.55, 1, 3), sm, 0, -0.28, 0.0);
        k.flutter.push(g);
        const ring = add(rig, new THREE.TorusGeometry(0.1, 0.035, 8, 18), sm, 0, 1.43, -0.01);
        ring.rotation.x = Math.PI / 2;
        break;
      }
      case "tail": {
        const g = new THREE.Group();
        g.position.set(0, 0.95, 0.15);
        g.userData.flutterKind = "tail";
        rig.add(g);
        const tm = def.hat === "catears" ? std(def.cap, 0.8, 0) : std(def.hoodie, 0.8, 0);
        const a = add(g, new THREE.CapsuleGeometry(0.045, 0.28, 6, 10), tm, 0, 0, 0.14);
        a.rotation.x = Math.PI / 2 + 0.3;
        const b = new THREE.Group();
        b.position.set(0, 0.04, 0.3);
        g.add(b);
        const bb = add(b, new THREE.CapsuleGeometry(0.035, 0.22, 6, 10), tm, 0, 0.06, 0.08);
        bb.rotation.x = Math.PI / 2 + 0.9;
        k.flutter.push(g);
        break;
      }
      case "dinoback": {
        for (let i = 0; i < 5; i++) {
          const c = add(rig, new THREE.ConeGeometry(0.05 - i * 0.004, 0.14, 6), k.accent, 0, 1.4 - i * 0.1, 0.32);
          c.rotation.x = 1.0;
        }
        break;
      }
      case "spikes": {
        for (let i = 0; i < 5; i++) add(rig, new THREE.ConeGeometry(0.03, 0.12, 6), k.accent, 0, 1.4 - i * 0.08, 0.3);
        break;
      }
      case "shoulders": {
        for (const s of [-1, 1]) {
          const base = add(rig, new THREE.CylinderGeometry(0.09, 0.1, 0.05, 12), dark, s * 0.28, 1.46, 0);
          base.rotation.z = -s * 0.3;
          for (let i = 0; i < 3; i++) {
            const c = add(rig, new THREE.ConeGeometry(0.022, 0.1, 6), steel, s * (0.28 + (i - 1) * 0.045), 1.54 + (i === 1 ? 0.02 : 0), (i - 1) * 0.04);
            c.rotation.z = -s * 0.35;
          }
        }
        break;
      }
      case "pauldrons": {
        for (const s of [-1, 1]) {
          const p = add(rig, new THREE.SphereGeometry(0.1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), steel, s * 0.27, 1.43, 0);
          p.rotation.z = -s * 0.5;
          p.scale.set(1.1, 1, 1.1);
        }
        break;
      }
      case "collar": {
        const c = add(rig, new THREE.TorusGeometry(0.14, 0.04, 8, 24), gold, 0, 1.42, -0.02);
        c.rotation.x = Math.PI / 2;
        c.scale.set(1.1, 1, 0.8);
        add(rig, new THREE.CylinderGeometry(0.14, 0.09, 0.02, 20), std(def.accent, 0.4, 0.3), 0, 1.395, -0.05);
        break;
      }
      case "antenna": {
        const a = add(rig, new THREE.CylinderGeometry(0.008, 0.008, 0.26, 6), steel, 0.12, 1.55, 0.3);
        a.rotation.z = -0.2;
        add(rig, new THREE.SphereGeometry(0.02, 8, 6), std(0xff3b4a, 0.3, 0.2, 0xff3b4a, 1.0), 0.15, 1.68, 0.3);
        break;
      }
      case "visor":
        break;
    }
  }
}
