import * as THREE from "three";

/**
 * Extra obstacle varieties (all low-poly instanced-friendly groups, geometry + materials are shared).
 *  - bus / container / lorry : tall solid blocks you can climb onto from above
 *  - crates / jersey barrier / handcar : low things to hop over
 *  - gantry beam : overhead hazard to slide under
 */
const geo = new Map<string, THREE.BufferGeometry>();
const box = (w: number, h: number, d: number) => {
  const k = `b${w}|${h}|${d}`;
  let g = geo.get(k);
  if (!g) geo.set(k, (g = new THREE.BoxGeometry(w, h, d)));
  return g;
};
const cyl = (r: number, l: number) => {
  const k = `c${r}|${l}`;
  let g = geo.get(k);
  if (!g) {
    g = new THREE.CylinderGeometry(r, r, l, 16);
    g.rotateZ(Math.PI / 2);
    geo.set(k, g);
  }
  return g;
};

const mats = new Map<string, THREE.Material>();
const std = (c: number, rough = 0.6, metal = 0.2, emissive = 0, ei = 0) => {
  const k = `${c}|${rough}|${metal}|${emissive}|${ei}`;
  let m = mats.get(k);
  if (!m) mats.set(k, (m = new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal, emissive, emissiveIntensity: ei })));
  return m;
};
const hdr = (r: number, g: number, b: number) => {
  const k = `h${r}${g}${b}`;
  let m = mats.get(k);
  if (!m) mats.set(k, (m = new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), toneMapped: false })));
  return m;
};

function add(g: THREE.Group, geom: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, shadow = true) {
  const m = new THREE.Mesh(geom, mat);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  g.add(m);
  return m;
}

const BUS_COL = [0xe8b020, 0xd8402e, 0x2f78c8, 0x3b9a5a];
const BOX_COL = [0xc8522c, 0x2d6fb0, 0x3f8f4a, 0xd9a21b, 0x8a3a8f];

export const BUS_LEN = 9.5;
export const BUS_H = 2.9;
export function makeBus(v: number) {
  const g = new THREE.Group();
  const col = BUS_COL[v % BUS_COL.length];
  add(g, box(2.3, 2.3, BUS_LEN), std(col, 0.45, 0.35), 0, 1.15 + 0.35, 0);
  add(g, box(2.34, 0.18, BUS_LEN + 0.06), std(0x1a1c22, 0.6, 0.3), 0, 0.45, 0);
  add(g, box(2.36, 0.85, BUS_LEN - 1.2), std(0x0f1620, 0.15, 0.7, 0x2a5a8a, 0.25), 0, 2.15, -0.2, false);
  add(g, box(2.1, 0.12, BUS_LEN - 0.4), std(0xdfe3ea, 0.5, 0.3), 0, BUS_H - 0.03, 0);
  for (const z of [-3.1, 3.1]) for (const s of [-1, 1]) add(g, cyl(0.42, 0.28), std(0x15161a, 0.9, 0.1), s * 1.12, 0.42, z);
  for (const s of [-1, 1]) add(g, box(0.4, 0.22, 0.08), hdr(4.5, 4, 3), s * 0.75, 0.85, BUS_LEN / 2 + 0.02, false);
  for (const s of [-1, 1]) add(g, box(0.4, 0.2, 0.08), hdr(2.4, 0.15, 0.1), s * 0.75, 0.85, -BUS_LEN / 2 - 0.02, false);
  return g;
}

export const BOX_LEN = 6.4;
export const BOX_H = 1.72;
export function makeContainer(v: number) {
  const g = new THREE.Group();
  const col = BOX_COL[v % BOX_COL.length];
  const mat = std(col, 0.7, 0.35);
  add(g, box(2.3, 1.5, BOX_LEN), mat, 0, 0.95, 0);
  for (let i = -5; i <= 5; i++) for (const s of [-1, 1]) add(g, box(0.06, 1.35, 0.22), std(col, 0.8, 0.3), s * 1.17, 0.95, i * 0.56, false);
  add(g, box(2.34, 0.14, BOX_LEN + 0.04), std(0x222428, 0.6, 0.6), 0, 0.12, 0);
  add(g, box(2.34, 0.1, BOX_LEN + 0.04), std(0x2c2f36, 0.5, 0.6), 0, BOX_H - 0.0, 0);
  return g;
}

export function makeCrates() {
  const g = new THREE.Group();
  const wood = std(0x9a6a3a, 0.85, 0.02);
  const dark = std(0x5a3a1e, 0.9, 0.02);
  for (const s of [-0.55, 0.55]) {
    add(g, box(1.0, 0.8, 0.95), wood, s, 0.4, 0);
    add(g, box(1.04, 0.07, 0.99), dark, s, 0.04, 0);
    add(g, box(1.04, 0.07, 0.99), dark, s, 0.76, 0);
    add(g, box(0.07, 0.82, 0.99), dark, s - 0.46, 0.4, 0);
    add(g, box(0.07, 0.82, 0.99), dark, s + 0.46, 0.4, 0);
  }
  add(g, box(2.2, 0.06, 0.2), hdr(2.8, 1.6, 0.2), 0, 0.84, 0.5, false);
  return g;
}

export function makeJersey() {
  const g = new THREE.Group();
  const conc = std(0xa7a79f, 0.95, 0.02);
  add(g, box(2.2, 0.28, 0.7), conc, 0, 0.14, 0);
  add(g, box(2.0, 0.34, 0.5), conc, 0, 0.45, 0);
  add(g, box(1.8, 0.22, 0.3), conc, 0, 0.7, 0);
  for (const x of [-0.7, -0.2, 0.3, 0.8]) {
    const m = add(g, box(0.28, 0.34, 0.06), std(0xe8b020, 0.6, 0.1), x, 0.46, 0.27, false);
    m.rotation.z = 0.5;
  }
  add(g, box(0.34, 0.1, 0.1), hdr(3, 0.5, 0.15), 0, 0.84, 0, false);
  return g;
}

export function makeBeam() {
  const g = new THREE.Group();
  const steel = std(0x5a606b, 0.5, 0.85);
  const haz = std(0xe0a81a, 0.55, 0.2);
  add(g, box(0.28, 2.6, 0.28), steel, -1.28, 1.3, 0);
  add(g, box(0.28, 2.6, 0.28), steel, 1.28, 1.3, 0);
  add(g, box(2.9, 0.42, 0.42), steel, 0, 2.35, 0);
  for (let i = -5; i <= 5; i++) {
    const m = add(g, box(0.16, 0.44, 0.44), i % 2 ? haz : std(0x1c1c20, 0.7, 0.2), i * 0.24, 2.35, 0, false);
    m.scale.z = 1.02;
  }
  add(g, box(0.3, 0.1, 0.1), hdr(3, 0.2, 0.15), 0, 2.08, 0.25, false);
  return g;
}

export function makeHandcar() {
  const g = new THREE.Group();
  add(g, box(1.7, 0.18, 2.1), std(0x6a4a2a, 0.8, 0.05), 0, 0.5, 0);
  add(g, box(1.8, 0.14, 2.2), std(0x23262c, 0.6, 0.6), 0, 0.36, 0);
  for (const z of [-0.75, 0.75]) for (const s of [-1, 1]) add(g, cyl(0.26, 0.1), std(0x15161a, 0.9, 0.2), s * 0.85, 0.28, z);
  const lever = add(g, box(0.08, 0.08, 1.7), std(0xb0b6c0, 0.3, 0.9), 0, 0.88, 0);
  lever.name = "lever";
  add(g, box(0.1, 0.4, 0.1), std(0x3a3e46, 0.5, 0.8), 0, 0.7, 0);
  add(g, box(0.5, 0.12, 0.08), hdr(3, 1.8, 0.2), 0, 0.62, 1.1, false);
  return g;
}
