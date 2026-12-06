import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Assets } from "./models";
import * as TX from "./textures";
import * as T2 from "./textures2";
import type { PickupKind } from "./textures2";

const CAR_LEN = 10;
export const TUNNEL_A = 5.0;
export const TUNNEL_B = 9.5;

let glowTexShared: THREE.Texture | null = null;
const glowTex = () => (glowTexShared ??= TX.makeGlow());

const hdr = (r: number, g: number, b: number, opacity = 1) =>
  new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), toneMapped: false, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });

function glowSprite(color: number, scale: number, opacity = 0.8) {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  );
  s.scale.set(scale, scale, 1);
  return s;
}

function at<T extends THREE.Object3D>(o: T, x: number, y: number, z: number): T {
  o.position.set(x, y, z);
  return o;
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

// ---------------------------------------------------------------------------
// vehicles carried by the runner
// ---------------------------------------------------------------------------
export function makeHoverboard(): THREE.Group {
  const g = new THREE.Group();
  const deck = mesh(new RoundedBoxGeometry(0.62, 0.09, 1.5, 3, 0.04), new THREE.MeshStandardMaterial({ color: 0x14172b, metalness: 0.85, roughness: 0.22 }), 0, 0.2, 0);
  g.add(deck);
  const pad = mesh(new RoundedBoxGeometry(0.46, 0.02, 1.0, 2, 0.01), new THREE.MeshStandardMaterial({ color: 0x2a0f4a, metalness: 0.3, roughness: 0.9, emissive: 0x6a1fff, emissiveIntensity: 0.5 }), 0, 0.25, 0, false);
  g.add(pad);
  const edge = hdr(0.3, 2.4, 3.2);
  g.userData.edgeMat = edge;
  for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.03, 0.03, 1.46), edge, s * 0.31, 0.2, 0, false));
  const noseMat = hdr(3.0, 0.4, 2.6);
  g.userData.noseMat = noseMat;
  const nose = mesh(new THREE.BoxGeometry(0.4, 0.03, 0.03), noseMat, 0, 0.2, -0.76, false);
  g.add(nose);
  const thr = new THREE.MeshStandardMaterial({ color: 0x23262e, metalness: 0.9, roughness: 0.35 });
  for (const z of [-0.45, 0.45]) {
    g.add(mesh(new THREE.CylinderGeometry(0.15, 0.12, 0.1, 16), thr, 0, 0.1, z));
    const gl = glowSprite(0x35e0ff, 0.85, 0.9);
    gl.position.set(0, 0.03, z);
    gl.name = "glow";
    g.add(gl);
  }
  g.visible = false;
  return g;
}

export function tintBoard(g: THREE.Group, edge: number, glow: number) {
  (g.userData.edgeMat as THREE.MeshBasicMaterial).color.set(edge).multiplyScalar(2.6);
  (g.userData.noseMat as THREE.MeshBasicMaterial).color.set(glow).multiplyScalar(2.6);
  g.traverse((o) => {
    if ((o as THREE.Sprite).isSprite) (o as THREE.Sprite).material.color.set(glow);
  });
}

export function makeParachute(): THREE.Group {
  const g = new THREE.Group();
  const [c, ctx] = TX.mk(256, 32);
  const cols = ["#ff4d4d", "#ffffff"];
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = cols[i % 2];
    ctx.fillRect((i * 256) / 12, 0, 256 / 12 + 1, 32);
  }
  const tex = TX.toTex(c, { repeat: false });
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(2.0, 36, 14, 0, Math.PI * 2, 0, Math.PI * 0.5),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, side: THREE.DoubleSide })
  );
  canopy.scale.y = 0.62;
  canopy.position.y = 3.9;
  canopy.castShadow = true;
  g.add(canopy);
  const pts: number[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    pts.push(Math.cos(a) * 2.0, 3.9, Math.sin(a) * 2.0, 0, 1.5, 0.05);
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xeeeeee })));
  g.visible = false;
  return g;
}

// ---------------------------------------------------------------------------
// Props factory
// ---------------------------------------------------------------------------
export interface BlockDef {
  len: number;
  h: number;
}
export const BLOCK_DEFS: BlockDef[] = [
  { len: 6, h: 2.6 }, // 0 red container
  { len: 6, h: 2.6 }, // 1 blue container
  { len: 6, h: 2.6 }, // 2 yellow container
  { len: 3.2, h: 2.6 }, // 3 boulder
  { len: 2.8, h: 2.8 }, // 4 ice spires
  { len: 2.4, h: 2.4 }, // 5 crates
  { len: 3.0, h: 1.8 }, // 6 mine cart
  { len: 2.6, h: 2.8 }, // 7 crystal monolith
];

export const FREIGHT_VARIANTS = 4;

function ell(a: number, b: number, n: number, t0: number, t1: number) {
  const out: THREE.Vector2[] = [];
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    out.push(new THREE.Vector2(Math.cos(t) * a, Math.sin(t) * b));
  }
  return out;
}

export class Props {
  private a: Assets;
  icons: Record<string, THREE.Texture>;
  private cache = new Map<string, unknown>();
  private tunnelMats: THREE.MeshStandardMaterial[] = [];
  private tunnelLamp: THREE.MeshBasicMaterial[] = [];
  glowMats: THREE.SpriteMaterial[] = [];

  matRock: THREE.MeshStandardMaterial;
  matIce = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.78, envMapIntensity: 2.4 });
  matWood = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.85 });
  matBark = new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 0.95 });
  matRust = new THREE.MeshStandardMaterial({ color: 0x8a4a2a, roughness: 0.8, metalness: 0.4 });
  matCrystal = new THREE.MeshStandardMaterial({ color: 0x9a5cff, roughness: 0.15, metalness: 0.2, emissive: 0x7a2cff, emissiveIntensity: 1.1, transparent: true, opacity: 0.9 });
  matSnow = new THREE.MeshStandardMaterial({ color: 0xf2f7ff, roughness: 0.95 });
  matLaser = hdr(3.6, 0.15, 0.2, 0.95);
  matLaserTele = hdr(0.8, 0.05, 0.08, 0.35);

  constructor(assets: Assets) {
    this.a = assets;
    this.icons = {
      hover: T2.makeIconExt("hover"),
      chute: T2.makeIconExt("chute"),
      dive: T2.makeIconExt("dive"),
      drill: T2.makeIconExt("drill"),
      shield: T2.makeIconExt("shield"),
      box: T2.makeIconExt("box"),
      key: T2.makeIconExt("key"),
    };
    this.matRock = new THREE.MeshStandardMaterial({ map: T2.makeRock(), roughness: 0.95 });
  }

  private memo<T>(k: string, f: () => T): T {
    if (!this.cache.has(k)) this.cache.set(k, f());
    return this.cache.get(k) as T;
  }

  private sharedGeo<T extends THREE.BufferGeometry>(k: string, f: () => T): T {
    return this.memo(k, () => {
      const g = f();
      g.userData.shared = true;
      return g;
    });
  }

  // ---------------------------------------------------------------- pickups
  makePickup(kind: PickupKind): THREE.Group {
    const colors: Record<PickupKind, number> = {
      magnet: 0xff3b4a,
      jetpack: 0xffb52b,
      x2: 0xffd23b,
      boots: 0x35e0ff,
      hover: 0x35e0ff,
      shield: 0x35c8ff,
      chute: 0xff5a5a,
      dive: 0x7fd8ff,
      drill: 0xffb52b,
      box: 0xb06aff,
      key: 0xffd23b,
    };
    const tex = (this.a.icons as Record<string, THREE.Texture>)[kind] ?? this.icons[kind];
    const g = new THREE.Group();
    const col = new THREE.Color(colors[kind]);
    const ringGeo = this.sharedGeo("pkRing1", () => new THREE.TorusGeometry(0.62, 0.05, 10, 36));
    const ring2Geo = this.sharedGeo("pkRing2", () => new THREE.TorusGeometry(0.62, 0.03, 8, 36));
    const coreGeo = this.sharedGeo("pkCore", () => new THREE.SphereGeometry(0.58, 24, 16));
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(2.2), toneMapped: false }));
    ring.name = "ring";
    g.add(ring);
    const ring2 = new THREE.Mesh(ring2Geo, new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(1.6), toneMapped: false }));
    ring2.name = "ring2";
    ring2.rotation.y = Math.PI / 2;
    g.add(ring2);
    g.add(new THREE.Mesh(coreGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.22, depthWrite: false })));
    const icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
    icon.scale.set(0.95, 0.95, 1);
    g.add(icon);
    g.add(glowSprite(colors[kind], 2.6, 0.9));
    return g;
  }

  // ---------------------------------------------------------------- tunnel
  private tunnelMat(v: number) {
    return this.memo(`tm${v}`, () => {
      let map: THREE.Texture;
      if (v === 1) map = T2.applyRepeat(T2.makeRock(21, "#6d6256"), 0.2, 0.2);
      else if (v === 2) map = T2.applyRepeat(T2.makeTunnelTile("#2c3042"), 0.25, 0.25);
      else if (v === 3) map = T2.applyRepeat(T2.makeSandstone(), 0.12, 0.12);
      else map = T2.applyRepeat(T2.makeTunnelTile("#d8d6c8"), 0.25, 0.25);
      const m = new THREE.MeshStandardMaterial({ map, roughness: v === 2 ? 0.35 : 0.85, metalness: v === 2 ? 0.5 : 0.02, side: THREE.DoubleSide });
      this.tunnelMats.push(m);
      return m;
    });
  }

  /** enclosed arch over all 3 lanes. variant: 0 metro tile, 1 mountain rock, 2 neon, 3 canyon sandstone */
  makeTunnel(len: number, v: number): THREE.Group {
    const g = new THREE.Group();
    const ai = TUNNEL_A;
    const bi = TUNNEL_B;
    const ao = ai + 0.8;
    const bo = bi + 0.8;
    const shell = this.memo(`shell${len}`, () => {
      const s = new THREE.Shape();
      const outer = ell(ao, bo, 28, 0, Math.PI);
      s.moveTo(outer[0].x, 0);
      outer.forEach((p) => s.lineTo(p.x, p.y));
      s.lineTo(-ai, 0);
      ell(ai, bi, 28, Math.PI, 0).forEach((p) => s.lineTo(p.x, p.y));
      s.closePath();
      const geo = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false, steps: 1 });
      geo.translate(0, 0, -len / 2);
      return geo;
    });
    const m = new THREE.Mesh(shell, this.tunnelMat(v));
    m.receiveShadow = false;
    m.castShadow = true;
    g.add(m);

    // portals
    const portalGeo = this.memo("portal", () => {
      const s = new THREE.Shape();
      const W = 7.4;
      const H = 12.4;
      s.moveTo(-W, 0);
      s.lineTo(W, 0);
      s.lineTo(W, H);
      s.lineTo(-W, H);
      s.closePath();
      const hole = new THREE.Path(ell(ai + 0.02, bi + 0.02, 28, 0, Math.PI));
      hole.lineTo(ai + 0.02, 0);
      s.holes.push(hole);
      const geo = new THREE.ExtrudeGeometry(s, { depth: 1.4, bevelEnabled: false });
      return geo;
    });
    const pm = v === 1 || v === 3 ? this.tunnelMat(v) : this.a.matConcreteDark;
    for (const sgn of [-1, 1]) {
      const p = new THREE.Mesh(portalGeo, pm);
      p.position.z = sgn > 0 ? len / 2 - 0.2 : -len / 2 - 1.2;
      p.castShadow = false;
      g.add(p);
    }
    // hazard markers at the portal lips
    for (const sgn of [-1, 1])
      for (const s of [-1, 1]) {
        const mk = mesh(new THREE.BoxGeometry(0.5, 4, 0.3), this.a.matHazard, s * (ai - 0.35), 2, sgn * (len / 2 + 0.55), false);
        g.add(mk);
      }

    // light strips
    const lamp = this.memo(`tl${v}`, () => {
      const col = v === 2 ? [0.5, 2.6, 3.4] : v === 1 ? [2.8, 1.8, 0.8] : [2.6, 2.4, 1.9];
      const mm = hdr(col[0], col[1], col[2]);
      this.tunnelLamp.push(mm);
      return mm;
    });
    const strips: THREE.BufferGeometry[] = [];
    for (let z = -len / 2 + 3; z < len / 2 - 1; z += 5) {
      for (const t of [Math.PI / 2 - 0.62, Math.PI / 2 + 0.62]) {
        const b = new THREE.BoxGeometry(0.28, 0.1, 1.8);
        b.rotateZ(t - Math.PI / 2);
        b.translate(Math.cos(t) * (ai - 0.08), Math.sin(t) * (bi - 0.08), z);
        strips.push(b);
      }
      for (const s of [-1, 1]) {
        const b = new THREE.BoxGeometry(0.1, 0.2, 1.2);
        b.translate(s * (ai - 0.05), 1.4, z + 2);
        strips.push(b);
      }
    }
    if (strips.length) g.add(new THREE.Mesh(mergeGeometries(strips)!, lamp));
    const sm = this.memo(`tg${v}`, () => {
      const mat = new THREE.SpriteMaterial({ map: glowTex(), color: v === 2 ? 0x55ddff : 0xffd9a0, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      this.glowMats.push(mat);
      return mat;
    });
    for (let z = -len / 2 + 3; z < len / 2 - 1; z += 10) {
      const sp = new THREE.Sprite(sm);
      sp.scale.set(6, 3, 1);
      sp.position.set(0, bi - 0.6, z);
      g.add(sp);
    }
    // ribs
    const ribs: THREE.BufferGeometry[] = [];
    for (let z = -len / 2 + 1; z < len / 2; z += 10) {
      const sh = new THREE.Shape();
      const o = ell(ai + 0.15, bi + 0.15, 20, 0, Math.PI);
      sh.moveTo(o[0].x, 0);
      o.forEach((p) => sh.lineTo(p.x, p.y));
      sh.lineTo(-ai + 0.12, 0);
      ell(ai - 0.15, bi - 0.15, 20, Math.PI, 0).forEach((p) => sh.lineTo(p.x, p.y));
      const e = new THREE.ExtrudeGeometry(sh, { depth: 0.35, bevelEnabled: false });
      e.translate(0, 0, z);
      ribs.push(e);
    }
    if (ribs.length) g.add(mesh(mergeGeometries(ribs)!, this.a.matDarkMetal, 0, 0, 0, false));
    return g;
  }

  // ---------------------------------------------------------------- zone gate banner
  makeZoneGate(text: string): THREE.Group {
    const g = new THREE.Group();
    for (const s of [-1, 1]) {
      g.add(mesh(new THREE.BoxGeometry(0.5, 11, 0.5), this.a.matSteel, s * 6.6, 5.5, 0));
      g.add(mesh(new THREE.BoxGeometry(1.2, 0.4, 1.2), this.a.matDarkMetal, s * 6.6, 0.2, 0));
    }
    g.add(mesh(new THREE.BoxGeometry(13.8, 0.6, 0.6), this.a.matSteel, 0, 11, 0));
    const tex = T2.makeZoneBanner(text);
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(10.5, 2), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    banner.position.set(0, 9.4, 0.32);
    g.add(banner);
    const back = banner.clone();
    back.rotation.y = Math.PI;
    back.position.z = -0.32;
    g.add(back);
    return g;
  }

  // ---------------------------------------------------------------- pit
  makePit(): THREE.Group {
    const g = new THREE.Group();
    const len = 6;
    const tex = this.memo("pitTex", () => T2.makePitTex());
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(2.7, len), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.32;
    g.add(floor);
    // inner side walls give depth
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.4), new THREE.MeshBasicMaterial({ color: 0x050507 }));
      w.position.set(s * 1.35, 0.15, 0);
      w.rotation.y = -s * Math.PI / 2;
      g.add(w);
    }
    for (const z of [-len / 2 - 0.15, len / 2 + 0.15]) {
      g.add(mesh(new THREE.BoxGeometry(2.7, 0.18, 0.34), this.a.matHazard, 0, 0.3, z));
      for (const s of [-1, 1]) {
        const l = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), this.a.amberMat);
        l.position.set(s * 1.1, 0.6, z);
        g.add(l);
        const gl = glowSprite(0xffa21a, 1.4, 0.8);
        gl.position.copy(l.position);
        g.add(gl);
      }
    }
    const lava = glowSprite(0xff5a14, 4.2, 0.35);
    lava.position.set(0, 0.5, 0);
    g.add(lava);
    return g;
  }

  // ---------------------------------------------------------------- laser gate
  makeLaser(high: boolean): THREE.Group {
    const g = new THREE.Group();
    for (const s of [-1, 1]) {
      g.add(mesh(new THREE.BoxGeometry(0.3, 2.9, 0.3), this.a.matDarkMetal, s * 1.3, 1.45, 0));
      const em = mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.35, 12), this.a.matSteel, s * 1.18, high ? 1.55 : 0.45, 0);
      em.rotation.z = Math.PI / 2;
      g.add(em);
      g.add(mesh(new THREE.SphereGeometry(0.1, 10, 8), this.a.redLampMat, s * 1.3, 2.7, 0, false));
    }
    const y = high ? 1.55 : 0.45;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.4, 8), this.matLaser);
    beam.rotation.z = Math.PI / 2;
    beam.position.y = y;
    beam.name = "beam";
    g.add(beam);
    const glow = glowSprite(0xff2a3a, 2.6, 0.7);
    glow.position.y = y;
    glow.name = "beamGlow";
    g.add(glow);
    const tele = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 2.4, 6), this.matLaserTele);
    tele.rotation.z = Math.PI / 2;
    tele.position.y = y;
    tele.name = "tele";
    g.add(tele);
    return g;
  }

  // ---------------------------------------------------------------- wrecking ball swing
  makeSwing(): THREE.Group {
    const g = new THREE.Group();
    for (const s of [-1, 1]) {
      g.add(mesh(new THREE.BoxGeometry(0.4, 8.4, 0.4), this.a.matSteel, s * 4.7, 4.2, 0));
      const br = mesh(new THREE.BoxGeometry(0.16, 2.6, 0.16), this.a.matSteel, s * 4.1, 7.0, 0);
      br.rotation.z = s * 0.7;
      g.add(br);
    }
    g.add(mesh(new THREE.BoxGeometry(9.8, 0.5, 0.5), this.a.matSteel, 0, 8.3, 0));
    g.add(mesh(new THREE.BoxGeometry(9.8, 0.1, 0.1), this.a.matDarkMetal, 0, 7.7, 0, false));
    const pend = new THREE.Group();
    pend.position.y = 8.1;
    pend.name = "pend";
    g.add(pend);
    const L = 6.6;
    pend.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, L, 6), this.a.matDarkMetal, 0, -L / 2, 0, false));
    const ball = mesh(new THREE.SphereGeometry(0.72, 24, 18), new THREE.MeshStandardMaterial({ color: 0x2a2d33, metalness: 0.95, roughness: 0.28 }), 0, -L - 0.2, 0);
    pend.add(ball);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const sp = mesh(new THREE.ConeGeometry(0.1, 0.34, 6), this.a.matSteel, Math.cos(a) * 0.72, -L - 0.2, Math.sin(a) * 0.72);
      sp.rotation.z = -Math.cos(a) * Math.PI / 2;
      sp.rotation.x = Math.sin(a) * Math.PI / 2;
      pend.add(sp);
    }
    pend.add(at(glowSprite(0xff6a2a, 1.6, 0.35), 0, -L - 0.2, 0));
    return g;
  }

  // ---------------------------------------------------------------- steam vent
  makeVent(): THREE.Group {
    const g = new THREE.Group();
    g.add(mesh(new RoundedBoxGeometry(2.2, 0.22, 1.5, 2, 0.05), this.a.matDarkMetal, 0, 0.15, 0));
    const slot = hdr(3.0, 1.2, 0.2, 0.9);
    slot.name = "slotmat";
    for (let i = -3; i <= 3; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 1.2), slot);
      s.position.set(i * 0.28, 0.27, 0);
      s.name = "slot";
      g.add(s);
    }
    g.add(mesh(new THREE.BoxGeometry(2.4, 0.12, 0.12), this.a.matHazard, 0, 0.1, 0.8, false));
    g.add(mesh(new THREE.BoxGeometry(2.4, 0.12, 0.12), this.a.matHazard, 0, 0.1, -0.8, false));
    return g;
  }

  // ---------------------------------------------------------------- big solid blocks
  makeBlock(v: number): THREE.Group {
    const g = new THREE.Group();
    const d = BLOCK_DEFS[v];
    if (v <= 2) {
      const cols = ["#b3382c", "#2c5fa8", "#d1a21f"];
      const labels = ["CARGO·EX", "BLUE LINE", "SAFE·LOAD"];
      const tex = this.memo(`ct${v}`, () => T2.makeContainer(cols[v], labels[v]));
      const side = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.5, roughness: 0.55 });
      const roof = new THREE.MeshStandardMaterial({ color: new THREE.Color(cols[v]).multiplyScalar(0.7), metalness: 0.5, roughness: 0.7 });
      const geo = this.memo("cbox", () => new THREE.BoxGeometry(2.3, 2.6, 6));
      const m = new THREE.Mesh(geo, [side, side, roof, roof, side, side]);
      m.position.y = 1.3;
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      g.add(mesh(new THREE.BoxGeometry(2.0, 0.1, 6.1), this.a.matDarkMetal, 0, 0.05, 0, false));
    } else if (v === 3) {
      const geo = this.memo("boulder", () => {
        const ico = new THREE.IcosahedronGeometry(1.4, 3);
        const p = ico.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < p.count; i++) {
          const x = p.getX(i);
          const y = p.getY(i);
          const z = p.getZ(i);
          const n = 1 + 0.16 * Math.sin(x * 3.1 + z * 1.7) * Math.cos(y * 2.7 + x) + 0.07 * Math.sin(z * 7.3 + y * 5.1);
          p.setXYZ(i, x * n, y * n * 0.95, z * n * 1.1);
        }
        ico.computeVertexNormals();
        return ico;
      });
      g.add(mesh(geo, this.matRock, 0, 1.25, 0));
    } else if (v === 4) {
      for (const [x, z, h, r] of [
        [0, 0, 2.8, 0.75],
        [0.7, 0.5, 2.0, 0.55],
        [-0.65, -0.55, 1.7, 0.5],
      ] as number[][]) {
        const c = mesh(new THREE.ConeGeometry(r, h, 5), this.matIce, x, h / 2, z);
        c.rotation.y = x * 2;
        g.add(c);
      }
    } else if (v === 5) {
      for (const [x, y, z, s] of [
        [-0.6, 0.6, 0, 1.2],
        [0.6, 0.6, 0.05, 1.2],
        [0, 1.8, 0, 1.2],
      ] as number[][]) {
        const c = mesh(new RoundedBoxGeometry(s, s, s, 2, 0.04), this.matWood, x, y, z);
        c.rotation.y = x * 0.08;
        g.add(c);
        g.add(mesh(new THREE.BoxGeometry(s + 0.02, 0.08, s + 0.02), this.matBark, x, y + 0.2, z, false).rotateY(c.rotation.y));
      }
    } else if (v === 6) {
      g.add(mesh(new THREE.CylinderGeometry(1.1, 0.8, 1.2, 4, 1).rotateY(Math.PI / 4), this.matRust, 0, 1.0, 0));
      g.add(mesh(new THREE.SphereGeometry(1.0, 12, 8), new THREE.MeshStandardMaterial({ color: 0xffc933, metalness: 1, roughness: 0.35 }), 0, 1.5, 0));
      for (const z of [-0.9, 0.9]) for (const s of [-1, 1]) g.add(mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.12, 12).rotateZ(Math.PI / 2), this.a.matDarkMetal, s * 0.8, 0.28, z));
    } else {
      const m = mesh(new THREE.OctahedronGeometry(1.2, 0), this.matCrystal, 0, 1.4, 0);
      m.scale.set(0.9, 1.2, 0.9);
      g.add(m);
      g.add(at(glowSprite(0x9a5cff, 4, 0.6), 0, 1.4, 0));
    }
    // ground warning marker (used by dropping cargo)
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(2.4, d.len + 0.4), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.2, 0.2), transparent: true, opacity: 0.4, depthWrite: false, toneMapped: false }));
    mark.rotation.x = -Math.PI / 2;
    mark.position.y = 0.34;
    mark.name = "mark";
    mark.visible = false;
    g.add(mark);
    return g;
  }

  // ---------------------------------------------------------------- low (jump) variants
  makeLow(v: number): THREE.Group {
    const g = new THREE.Group();
    if (v === 2) {
      const log = mesh(new THREE.CylinderGeometry(0.4, 0.44, 2.3, 14), this.matBark, 0, 0.42, 0);
      log.rotation.z = Math.PI / 2;
      g.add(log);
      for (const s of [-1, 1]) {
        const cap = mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.03, 14), new THREE.MeshStandardMaterial({ color: 0xc9a06a, roughness: 0.8 }), s * 1.16, 0.42, 0);
        cap.rotation.z = Math.PI / 2;
        g.add(cap);
      }
    } else if (v === 3) {
      for (const [x, z, s] of [
        [-0.6, 0, 0.55],
        [0.35, 0.1, 0.7],
        [0.85, -0.2, 0.4],
      ] as number[][]) {
        const r = mesh(new THREE.DodecahedronGeometry(s, 1), this.matRock, x, s * 0.7, z);
        r.scale.set(1.2, 0.85, 1);
        g.add(r);
      }
    } else if (v === 4) {
      const d = mesh(new THREE.SphereGeometry(0.9, 16, 10), this.matSnow, 0, 0.1, 0);
      d.scale.set(1.35, 0.7, 0.8);
      g.add(d);
    } else if (v === 5) {
      for (const x of [-0.55, 0.55]) g.add(mesh(new RoundedBoxGeometry(0.9, 0.85, 0.9, 2, 0.04), this.matWood, x, 0.43, 0));
    } else {
      for (const [x, h] of [
        [-0.6, 0.7],
        [0.0, 0.9],
        [0.55, 0.6],
      ] as number[][]) {
        const c = mesh(new THREE.ConeGeometry(0.25, h, 5), this.matCrystal, x, h / 2, 0);
        c.rotation.z = x * 0.3;
        g.add(c);
      }
      g.add(at(glowSprite(0x9a5cff, 2.2, 0.5), 0, 0.5, 0));
    }
    return g;
  }

  // ---------------------------------------------------------------- overhead (roll) variants
  makeOver(v: number): THREE.Group {
    const g = new THREE.Group();
    const posts = (mat: THREE.Material) => {
      for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.22, 2.9, 0.22), mat, s * 1.25, 1.45, 0));
      g.add(mesh(new THREE.BoxGeometry(2.7, 0.2, 0.26), mat, 0, 2.85, 0));
    };
    if (v === 1) {
      posts(this.matRust);
      const pipe = mesh(new THREE.CylinderGeometry(0.24, 0.24, 2.6, 14), this.matRust, 0, 1.6, 0);
      pipe.rotation.z = Math.PI / 2;
      g.add(pipe);
      for (const s of [-0.8, 0.8]) g.add(mesh(new THREE.TorusGeometry(0.27, 0.05, 6, 14), this.a.matDarkMetal, s, 1.6, 0).rotateY(Math.PI / 2));
      g.add(mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.3, 10), new THREE.MeshStandardMaterial({ color: 0xd4262e, roughness: 0.4 }), 0.3, 1.9, 0));
    } else if (v === 2) {
      posts(this.matBark);
      const log = mesh(new THREE.CylinderGeometry(0.26, 0.3, 2.7, 12), this.matBark, 0, 1.6, 0);
      log.rotation.z = Math.PI / 2 + 0.06;
      g.add(log);
      const leaf = new THREE.MeshStandardMaterial({ color: 0x2f7a35, roughness: 0.8 });
      for (const [x, y] of [
        [-0.9, 1.35],
        [0.1, 1.3],
        [0.9, 1.4],
      ] as number[][]) {
        const l = mesh(new THREE.SphereGeometry(0.34, 10, 8), leaf, x, y, 0);
        l.scale.set(1.1, 0.8, 1);
        g.add(l);
      }
    } else if (v === 3) {
      posts(this.a.matSteel);
      g.add(mesh(new RoundedBoxGeometry(2.5, 0.35, 0.4, 2, 0.08), this.matSnow, 0, 1.75, 0));
      for (let i = 0; i < 7; i++) {
        const h = 0.35 + ((i * 37) % 5) * 0.08;
        g.add(mesh(new THREE.ConeGeometry(0.07, h, 5).rotateX(Math.PI), this.matIce, -1.0 + i * 0.33, 1.58 - h / 2 + 0.05, 0));
      }
    } else {
      posts(this.a.matDarkMetal);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.16, 0.16), hdr(0.6, 2.6, 3.4));
      bar.position.y = 1.6;
      g.add(bar);
      g.add(at(glowSprite(0x35e0ff, 3.4, 0.55), 0, 1.6, 0));
    }
    return g;
  }

  // ---------------------------------------------------------------- rift portal
  makePortal(): THREE.Group {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.16, 14, 48), hdr(2.6, 0.7, 3.4));
    ring.position.y = 2.4;
    ring.name = "ring";
    g.add(ring);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.07, 10, 40), hdr(0.5, 2.8, 3.2));
    ring2.position.y = 2.4;
    ring2.name = "ring2";
    g.add(ring2);
    const tex = this.memo("swirl", () => {
      const [c, ctx] = TX.mk(256, 256);
      const gr = ctx.createRadialGradient(128, 128, 4, 128, 128, 128);
      gr.addColorStop(0, "rgba(255,255,255,1)");
      gr.addColorStop(0.35, "rgba(150,90,255,0.9)");
      gr.addColorStop(0.8, "rgba(40,200,255,0.5)");
      gr.addColorStop(1, "rgba(40,200,255,0)");
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = "rgba(255,255,255,0.7)";
      ctx.lineWidth = 6;
      for (let k = 0; k < 4; k++) {
        ctx.beginPath();
        for (let t = 0; t < 6; t += 0.1) {
          const r = 8 + t * 19;
          const a = t * 1.2 + (k * Math.PI) / 2;
          ctx.lineTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r);
        }
        ctx.stroke();
      }
      return TX.toTex(c, {});
    });
    const swirl = new THREE.Mesh(
      new THREE.CircleGeometry(2.1, 40),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide })
    );
    swirl.position.y = 2.4;
    swirl.name = "swirl";
    g.add(swirl);
    const gl = glowSprite(0xa66bff, 9, 0.7);
    gl.position.y = 2.4;
    g.add(gl);
    for (const s of [-1, 1]) {
      g.add(mesh(new THREE.BoxGeometry(0.4, 4.8, 0.4), this.a.matDarkMetal, s * 2.35, 2.4, 0));
      g.add(mesh(new THREE.OctahedronGeometry(0.34), this.matCrystal, s * 2.35, 5.0, 0));
    }
    return g;
  }

  // ---------------------------------------------------------------- freight trains
  private freightGeo(cars: number) {
    return this.memo(`fg${cars}`, () => {
      const L = cars * CAR_LEN;
      const ch: THREE.BufferGeometry[] = [];
      const under = new THREE.BoxGeometry(2.0, 0.34, L - 0.3);
      under.translate(0, 0.42, 0);
      ch.push(under);
      for (let c = 0; c < cars; c++) {
        const cz = -L / 2 + c * CAR_LEN + CAR_LEN / 2;
        for (const bz of [-3.2, 3.2]) {
          const bog = new THREE.BoxGeometry(1.7, 0.26, 2.2);
          bog.translate(0, 0.32, cz + bz);
          ch.push(bog);
          for (const az of [-0.8, 0.8])
            for (const s of [-1, 1]) {
              const w = new THREE.CylinderGeometry(0.4, 0.4, 0.1, 14);
              w.rotateZ(Math.PI / 2);
              w.translate(s * 0.72, 0.4, cz + bz + az);
              ch.push(w);
            }
        }
        const coup = new THREE.BoxGeometry(0.3, 0.3, 0.7);
        coup.translate(0, 0.55, cz + CAR_LEN / 2 - 0.1);
        ch.push(coup);
      }
      return mergeGeometries(ch)!;
    });
  }

  /** mixed freight consist: loco on the front (+z) followed by container / tank / box cars. All roofs at 3.3m. */
  makeFreight(cars: number, v: number): THREE.Group {
    const g = new THREE.Group();
    const L = cars * CAR_LEN;
    const chassis = new THREE.Mesh(this.freightGeo(cars), this.a.matDarkMetal);
    chassis.castShadow = true;
    g.add(chassis);
    const palettes = [
      ["#b3382c", "#2c5fa8", "#d1a21f", "#3a7d44"],
      ["#2c5fa8", "#d1a21f", "#b3382c", "#7a3cff"],
      ["#3a7d44", "#8a4a2a", "#2c5fa8", "#c9ced6"],
      ["#d1a21f", "#7a3cff", "#3a7d44", "#b3382c"],
    ][v % 4];
    const locoCols = ["#d1a21f", "#2c5fa8", "#b3382c", "#3a7d44"];
    for (let c = 0; c < cars; c++) {
      const cz = -L / 2 + c * CAR_LEN + CAR_LEN / 2;
      const front = c === cars - 1 && cars >= 2;
      if (front) {
        const tex = this.memo(`loco${v}`, () => T2.makeContainer(locoCols[v % 4], ""));
        const mat = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.45, roughness: 0.45 });
        g.add(mesh(this.memo("locoBody", () => new THREE.BoxGeometry(2.3, 2.8, 9.6)), mat, 0, 0.5 + 1.4, cz));
        const dark = new THREE.MeshStandardMaterial({ color: 0x0b0e13, roughness: 0.15, metalness: 0.7 });
        g.add(mesh(new THREE.BoxGeometry(1.9, 0.9, 0.04), dark, 0, 3.0, cz + 4.82, false));
        g.add(mesh(new THREE.BoxGeometry(0.04, 0.8, 1.6), dark, -1.16, 2.9, cz + 3.2, false));
        g.add(mesh(new THREE.BoxGeometry(0.04, 0.8, 1.6), dark, 1.16, 2.9, cz + 3.2, false));
        g.add(mesh(new THREE.BoxGeometry(2.4, 0.5, 0.3), this.a.matHazard, 0, 0.95, cz + 4.78, false));
        const hl = this.a as unknown as { trainLights?: THREE.Material };
        void hl;
        for (const s of [-1, 1]) {
          const l = new THREE.Mesh(new THREE.CircleGeometry(0.2, 14), hdr(5, 4.6, 3.8));
          l.position.set(s * 0.75, 1.6, cz + 4.83);
          g.add(l);
        }
        g.add(mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.8, 12), this.a.matDarkMetal, 0.5, 3.7, cz - 2, false));
        g.add(mesh(new THREE.BoxGeometry(1.9, 0.18, 4.6), this.a.matRoofTop, 0, 3.39, cz - 1.5, false));
        continue;
      }
      const type = (c + v) % 3;
      const col = palettes[c % 4];
      if (type === 0) {
        g.add(mesh(new THREE.BoxGeometry(2.1, 0.12, 9.6), this.a.matDarkMetal, 0, 0.95, cz, false));
        const tex = this.memo(`ct${col}`, () => T2.makeContainer(col, c % 2 ? "RAIL·CO" : "TRANS-AM"));
        const side = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.5, roughness: 0.55 });
        const top = new THREE.MeshStandardMaterial({ color: new THREE.Color(col).multiplyScalar(0.65), metalness: 0.4, roughness: 0.7 });
        const m = new THREE.Mesh(this.memo("fc", () => new THREE.BoxGeometry(2.3, 2.34, 9.2)), [side, side, top, top, side, side]);
        m.position.set(0, 1.01 + 1.17, cz);
        m.castShadow = true;
        g.add(m);
      } else if (type === 1) {
        g.add(mesh(new THREE.BoxGeometry(2.0, 0.12, 9.6), this.a.matDarkMetal, 0, 0.95, cz, false));
        const tank = new THREE.Mesh(
          this.memo("tankGeo", () => new THREE.CylinderGeometry(1.15, 1.15, 8.8, 24).rotateX(Math.PI / 2)),
          new THREE.MeshStandardMaterial({ color: new THREE.Color(col), metalness: 0.7, roughness: 0.3, envMapIntensity: 1.4 })
        );
        tank.position.set(0, 2.15, cz);
        tank.castShadow = true;
        g.add(tank);
        for (const z of [-2.5, 2.5]) g.add(mesh(new THREE.BoxGeometry(1.8, 0.4, 0.3), this.a.matSteel, 0, 1.15, cz + z, false));
        g.add(mesh(new THREE.BoxGeometry(0.9, 0.1, 6), this.a.matSteel, 0, 3.32, cz, false));
        g.add(mesh(new THREE.CylinderGeometry(0.35, 0.4, 0.2, 12), this.a.matDarkMetal, 0, 3.45, cz, false));
      } else {
        const tex = this.memo(`bx${col}`, () => T2.makeContainer(col, ""));
        const mat = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.3, roughness: 0.7 });
        const m = new THREE.Mesh(this.memo("boxcar", () => new THREE.BoxGeometry(2.3, 2.8, 9.6)), mat);
        m.position.set(0, 0.5 + 1.4, cz);
        m.castShadow = true;
        g.add(m);
        for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.06, 2.2, 2.4), this.a.matDarkMetal, s * 1.17, 1.9, cz, false));
      }
    }
    return g;
  }
}
