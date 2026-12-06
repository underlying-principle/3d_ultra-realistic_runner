import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CHUNK_LEN, type Assets } from "./models";
import { TUNNEL_A, TUNNEL_B, type Props } from "./props";
import * as T2 from "./textures2";
import * as TX from "./textures";

type Rand = () => number;
export type Weather = "none" | "snow" | "rain" | "dust" | "motes" | "embers" | "leaves" | "storm";

export interface BiomeInfo {
  id: string;
  name: string;
  fog: number; // fog tint
  fogK: number; // how much of the tint replaces the time-of-day horizon colour
  blocks: number[];
  lows: number[];
  overs: number[];
  tunnel: number;
  weather: Weather;
  dark: number; // 0..1 baseline darkness (caves)
  sky?: { top: number; mid: number; hor: number; k: number; keepNight?: boolean };
  camMax?: number;
}

export const BIOMES: Record<string, BiomeInfo> = {
  city: { id: "city", name: "METRO CITY", fog: 0xffc58a, fogK: 0, blocks: [0, 1, 2, 5], lows: [0, 1, 5], overs: [0, 1], tunnel: 0, weather: "none", dark: 0 },
  desert: { id: "desert", name: "DESERT CANYON", fog: 0xe8b27a, fogK: 0.55, blocks: [3, 5, 2], lows: [3, 1, 5], overs: [1, 0], tunnel: 3, weather: "dust", dark: 0, sky: { top: 0x3a7ad0, mid: 0xf2b27a, hor: 0xf7d2a2, k: 0.45 } },
  harbor: { id: "harbor", name: "HARBOR DOCKS", fog: 0x9fb7c9, fogK: 0.4, blocks: [0, 1, 2, 5], lows: [0, 5, 1], overs: [1, 0], tunnel: 0, weather: "none", dark: 0, sky: { top: 0x2e6cb8, mid: 0x8fb8d8, hor: 0xcfe0ea, k: 0.35 } },
  snow: { id: "snow", name: "FROZEN PEAKS", fog: 0xcfdcea, fogK: 0.6, blocks: [4, 3, 5], lows: [4, 3, 2], overs: [3, 1], tunnel: 1, weather: "snow", dark: 0, sky: { top: 0x5a86c0, mid: 0xb9cfe6, hor: 0xe6eef7, k: 0.5 } },
  jungle: { id: "jungle", name: "EMERALD JUNGLE", fog: 0x8fb590, fogK: 0.5, blocks: [3, 5, 2], lows: [2, 3, 5], overs: [2, 1], tunnel: 1, weather: "motes", dark: 0.08, sky: { top: 0x2f7a8a, mid: 0x8fcab0, hor: 0xcfe8c0, k: 0.45 } },
  neon: { id: "neon", name: "NEON CITY", fog: 0x6a2a8a, fogK: 0.65, blocks: [0, 1, 7], lows: [0, 6, 5], overs: [4, 0], tunnel: 2, weather: "rain", dark: 0.25, sky: { top: 0x0a0420, mid: 0x4a1670, hor: 0xff3fa0, k: 0.7, keepNight: true } },
  bridge: { id: "bridge", name: "GRAND BRIDGE", fog: 0xb8cde0, fogK: 0.4, blocks: [0, 1, 5], lows: [0, 1, 5], overs: [1, 0], tunnel: 0, weather: "none", dark: 0, sky: { top: 0x2f78d8, mid: 0x86bdf0, hor: 0xdcefff, k: 0.3 } },
  sky: { id: "sky", name: "SKY RAIL", fog: 0xe3ecff, fogK: 0.6, blocks: [0, 5, 7], lows: [0, 1, 6], overs: [4, 0], tunnel: 2, weather: "none", dark: 0, sky: { top: 0x1f64d0, mid: 0x8cc8ff, hor: 0xf5f9ff, k: 0.6 } },
  mine: { id: "mine", name: "THE UNDERGROUND", fog: 0x120a1c, fogK: 0.9, blocks: [6, 3, 5], lows: [6, 3, 5], overs: [1, 2], tunnel: 1, weather: "embers", dark: 0.7, sky: { top: 0x040208, mid: 0x0a0612, hor: 0x120a1c, k: 1, keepNight: true }, camMax: 5.4 },
  rift: { id: "rift", name: "THE RIFT", fog: 0x2a0f5a, fogK: 0.85, blocks: [7, 4, 3], lows: [6, 6, 3], overs: [4, 4], tunnel: 2, weather: "motes", dark: 0.15, sky: { top: 0x10043a, mid: 0x5a1fb0, hor: 0xff4fd0, k: 0.92, keepNight: true } },
  autumn: { id: "autumn", name: "AUTUMN VALE", fog: 0xd4956a, fogK: 0.5, blocks: [3, 5, 2], lows: [2, 3, 5], overs: [2, 1], tunnel: 1, weather: "leaves", dark: 0, sky: { top: 0x3a6ab0, mid: 0xd4956a, hor: 0xf0c090, k: 0.45 } },
  storm: { id: "storm", name: "STORM COAST", fog: 0x4a5a6a, fogK: 0.65, blocks: [0, 1, 2, 5], lows: [0, 5, 1], overs: [1, 0], tunnel: 0, weather: "storm", dark: 0.2, sky: { top: 0x1a2a3a, mid: 0x3a4a5a, hor: 0x5a6a7a, k: 0.6 } },
};

export const ZONES = ["city", "desert", "harbor", "snow", "jungle", "neon", "bridge", "sky", "autumn", "storm"];
export const ZONE_LEN = 1100;

const col = (c: number) => new THREE.Color(c);

/** merge coloured parts into one vertex-coloured geometry */
function colored(parts: Array<[THREE.BufferGeometry, number]>) {
  const gs = parts.map(([g, c]) => {
    const n = g.index ? g.toNonIndexed() : g.clone();
    n.deleteAttribute("uv");
    const cc = col(c);
    const arr = new Float32Array(n.attributes.position.count * 3);
    for (let i = 0; i < n.attributes.position.count; i++) {
      arr[i * 3] = cc.r;
      arr[i * 3 + 1] = cc.g;
      arr[i * 3 + 2] = cc.b;
    }
    n.setAttribute("color", new THREE.BufferAttribute(arr, 3));
    return n;
  });
  return mergeGeometries(gs)!;
}

const T = (g: THREE.BufferGeometry, x = 0, y = 0, z = 0) => g.translate(x, y, z);

export class World {
  private memoMap = new Map<string, unknown>();
  private vcMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.02 });
  private vcMetal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.7 });
  private groundMats: Record<string, THREE.MeshStandardMaterial> = {};
  private matWater: THREE.MeshStandardMaterial;
  private matMesa: THREE.MeshStandardMaterial;
  private matMountain: THREE.MeshStandardMaterial;
  private matSnowGround: THREE.MeshStandardMaterial;
  private matCrystalCols: THREE.MeshStandardMaterial[];
  private matNeon: THREE.MeshBasicMaterial[] = [];
  private contMats: THREE.MeshStandardMaterial[] = [];
  private matVoid: THREE.MeshStandardMaterial;
  private matGlass = new THREE.MeshStandardMaterial({ color: 0x150a30, roughness: 0.2, metalness: 0.8, emissive: 0x4a1fb0, emissiveIntensity: 0.55 });
  private signMats: THREE.MeshBasicMaterial[] = [];
  private glow: THREE.Texture;
  private glowMats = new Map<number, THREE.SpriteMaterial>();

  constructor(private a: Assets, private p: Props) {
    const rep = (t: THREE.Texture, x: number, y: number) => T2.applyRepeat(t, x, y);
    const mkG = (map: THREE.Texture, rough = 1, color = 0xffffff) => new THREE.MeshStandardMaterial({ map, roughness: rough, color });
    this.groundMats = {
      desert: mkG(rep(T2.makeSand(), 15, 5), 1),
      snow: mkG(rep(T2.makeSnow(), 15, 5), 0.9),
      jungle: mkG(rep(T2.makeGrass(), 15, 5), 1),
      mine: mkG(rep(T2.makeRock(41, "#4a4038"), 12, 4), 1, 0xaaaaaa),
      harbor: new THREE.MeshStandardMaterial({ map: rep(TX.makeConcrete(9, "#7d7a74"), 14, 5), roughness: 0.55, metalness: 0.1 }),
      neon: new THREE.MeshStandardMaterial({ map: rep(T2.makeVoidFloor(), 18, 6), roughness: 0.25, metalness: 0.7, emissive: 0xffffff, emissiveMap: rep(T2.makeVoidFloor(), 18, 6), emissiveIntensity: 0.55, color: 0x2a2036 }),
    };
    this.matWater = new THREE.MeshStandardMaterial({ map: rep(T2.makeWater(), 14, 6), roughness: 0.08, metalness: 0.4, envMapIntensity: 1.8, color: 0xbfe4ff });
    this.matMesa = new THREE.MeshStandardMaterial({ map: rep(T2.makeSandstone(), 3, 3), roughness: 0.95 });
    this.matMountain = new THREE.MeshStandardMaterial({ map: rep(T2.makeRock(60, "#6d7280"), 4, 3), roughness: 0.95 });
    this.matSnowGround = new THREE.MeshStandardMaterial({ map: rep(T2.makeSnow(), 4, 4), roughness: 0.9 });
    this.matCrystalCols = [0x35e0ff, 0xff4fd0, 0x7dff6a, 0xffb52b].map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.12, metalness: 0.2, emissive: c, emissiveIntensity: 1.5, transparent: true, opacity: 0.92 })
    );
    this.matVoid = new THREE.MeshStandardMaterial({ map: rep(T2.makeVoidFloor(), 40, 40), roughness: 0.3, metalness: 0.5, emissive: 0xffffff, emissiveMap: rep(T2.makeVoidFloor(), 40, 40), emissiveIntensity: 0.9 });
    for (const [t, c] of [
      ["NEO·TOKYO", "#ff3fa0"],
      ["HYPER LINE", "#35e0ff"],
      ["RAMEN 24H", "#ffd23b"],
      ["VOID CLUB", "#a66bff"],
    ] as const) {
      this.signMats.push(new THREE.MeshBasicMaterial({ map: T2.makeNeonSign(t, c), toneMapped: false }));
    }
    for (const c of [0xff3fa0, 0x35e0ff, 0xffd23b, 0xa66bff]) this.matNeon.push(new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(3), toneMapped: false }));
    for (const c of ["#b3382c", "#2c5fa8", "#d1a21f", "#3a7d44", "#8a4a2a", "#c9ced6"]) {
      this.contMats.push(new THREE.MeshStandardMaterial({ map: T2.makeContainer(c, ""), metalness: 0.5, roughness: 0.55 }));
    }
    this.glow = TX.makeGlow();
  }

  private memo<T>(k: string, f: () => T): T {
    if (!this.memoMap.has(k)) this.memoMap.set(k, f());
    return this.memoMap.get(k) as T;
  }

  private glowMat(c: number, op = 0.8) {
    const k = c * 10 + Math.round(op * 9);
    let m = this.glowMats.get(k);
    if (!m) {
      m = new THREE.SpriteMaterial({ map: this.glow, color: c, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      this.glowMats.set(k, m);
    }
    return m;
  }

  groundFor(id: string): THREE.Material | null {
    return this.groundMats[id] ?? null;
  }

  private vc(geo: THREE.BufferGeometry, x: number, y: number, z: number, s = 1, ry = 0, metal = false, shadow = true) {
    const m = new THREE.Mesh(geo, metal ? this.vcMetal : this.vcMat);
    m.position.set(x, y, z);
    m.scale.setScalar(s);
    m.rotation.y = ry;
    m.castShadow = shadow;
    return m;
  }

  private clear(decor: THREE.Group) {
    for (let i = decor.children.length - 1; i >= 0; i--) {
      const c = decor.children[i];
      decor.remove(c);
      c.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry?.userData?.own) m.geometry.dispose();
      });
    }
  }

  // ===================================================================== geometry templates
  private pine(snow: boolean) {
    return this.memo(`pine${snow}`, () => {
      const parts: Array<[THREE.BufferGeometry, number]> = [[T(new THREE.CylinderGeometry(0.22, 0.32, 1.6, 7), 0, 0.8, 0), 0x4a3424]];
      const g = 0x1f4d2c;
      parts.push([T(new THREE.ConeGeometry(1.7, 2.7, 9), 0, 2.4, 0), g]);
      parts.push([T(new THREE.ConeGeometry(1.35, 2.3, 9), 0, 3.8, 0), 0x255a33]);
      parts.push([T(new THREE.ConeGeometry(0.95, 2.0, 9), 0, 5.0, 0), 0x2b663a]);
      if (snow) {
        parts.push([T(new THREE.ConeGeometry(1.6, 1.4, 9), 0, 3.1, 0), 0xf2f7ff]);
        parts.push([T(new THREE.ConeGeometry(1.2, 1.2, 9), 0, 4.45, 0), 0xf2f7ff]);
        parts.push([T(new THREE.ConeGeometry(0.8, 1.1, 9), 0, 5.55, 0), 0xffffff]);
      }
      return colored(parts);
    });
  }

  private jungleTree(v: number) {
    return this.memo(`jt${v}`, () => {
      const parts: Array<[THREE.BufferGeometry, number]> = [[T(new THREE.CylinderGeometry(0.35, 0.6, 8 + v * 2, 8), 0, 4 + v, 0), 0x5a4333]];
      const cs = [0x2f7a35, 0x3c9140, 0x256a2e, 0x4aa04a];
      for (let i = 0; i < 4; i++) {
        const s = new THREE.SphereGeometry(2.1 + (i % 2) * 0.5, 10, 8);
        s.scale(1.2, 0.8, 1.2);
        parts.push([T(s, Math.cos(i * 1.7) * 1.3, 8 + v * 2 + (i % 2) * 0.8, Math.sin(i * 1.7) * 1.3), cs[i]]);
      }
      return colored(parts);
    });
  }

  private cactus(v: number) {
    return this.memo(`cac${v}`, () => {
      const c = 0x3d7a3f;
      const parts: Array<[THREE.BufferGeometry, number]> = [[T(new THREE.CapsuleGeometry(0.35, 2.6 + v, 6, 10), 0, 1.6 + v / 2, 0), c]];
      parts.push([T(new THREE.CapsuleGeometry(0.2, 0.9, 6, 8).rotateZ(Math.PI / 2), 0.6, 1.8, 0), c]);
      parts.push([T(new THREE.CapsuleGeometry(0.2, 0.9, 6, 8), 0.95, 2.4, 0), c]);
      if (v) {
        parts.push([T(new THREE.CapsuleGeometry(0.2, 0.7, 6, 8).rotateZ(Math.PI / 2), -0.55, 2.4, 0), c]);
        parts.push([T(new THREE.CapsuleGeometry(0.2, 0.7, 6, 8), -0.88, 2.9, 0), c]);
      }
      return colored(parts);
    });
  }

  private crane() {
    return this.memo("crane", () => {
      const y = 0xe8a31c;
      const dk = 0x2b2f38;
      const parts: Array<[THREE.BufferGeometry, number]> = [];
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push([T(new THREE.BoxGeometry(0.5, 20, 0.5), sx * 4.5, 10, sz * 3.5), y]);
      parts.push([T(new THREE.BoxGeometry(10, 0.6, 0.6), 0, 20, 3.5), y], [T(new THREE.BoxGeometry(10, 0.6, 0.6), 0, 20, -3.5), y]);
      parts.push([T(new THREE.BoxGeometry(0.6, 0.6, 8), -4.5, 20, 0), y], [T(new THREE.BoxGeometry(0.6, 0.6, 8), 4.5, 20, 0), y]);
      parts.push([T(new THREE.BoxGeometry(1.4, 1.4, 34), 0, 21.2, -10), y]);
      parts.push([T(new THREE.BoxGeometry(3, 2.5, 3), 0, 19, 3), dk]);
      for (let i = 0; i < 4; i++) parts.push([T(new THREE.BoxGeometry(0.2, 0.2, 9), sidex(i) * 4.5, 12, 0).rotateX(0.0), dk]);
      return colored(parts);
    });
  }

  private ship() {
    return this.memo("ship", () => {
      const hull = new THREE.BoxGeometry(12, 5, 70);
      const p = hull.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setX(i, p.getX(i) * 0.7);
      for (let i = 0; i < p.count; i++) if (p.getZ(i) < -30) p.setX(i, p.getX(i) * 0.25);
      const parts: Array<[THREE.BufferGeometry, number]> = [
        [T(hull, 0, 2.5, 0), 0x2a3a52],
        [T(new THREE.BoxGeometry(12.2, 0.5, 70.2), 0, 5, 0), 0xb33a2c],
        [T(new THREE.BoxGeometry(9, 8, 8), 0, 9, 24), 0xe6e6e6],
        [T(new THREE.BoxGeometry(9.2, 1.4, 8.2), 0, 11.5, 24), 0x2b3340],
      ];
      for (let i = 0; i < 8; i++) {
        const cc = [0xb3382c, 0x2c5fa8, 0xd1a21f, 0x3a7d44][i % 4];
        parts.push([T(new THREE.BoxGeometry(2.6, 2.5, 6), -2.8 + (i % 2) * 5.6, 6.5, -24 + Math.floor(i / 2) * 8), cc]);
      }
      return colored(parts);
    });
  }

  private truss() {
    return this.memo("truss", () => {
      const c = 0x5a6d86;
      const parts: Array<[THREE.BufferGeometry, number]> = [];
      for (let z = -20; z < 20; z += 8) {
        parts.push([T(new THREE.BoxGeometry(0.45, 12, 0.45), 0, 6, z + 4), c]);
        const L = Math.hypot(8, 11);
        const d = new THREE.BoxGeometry(0.22, L, 0.22);
        d.rotateX(Math.atan2(8, 11));
        parts.push([T(d, 0, 5.8, z + 0), c]);
        for (let k = 1; k < 4; k++) parts.push([T(new THREE.BoxGeometry(0.08, 8, 0.08), 0, 4, z + k * 2), 0x3a4558]);
      }
      parts.push([T(new THREE.BoxGeometry(0.5, 0.5, 40), 0, 12.2, 0), c]);
      parts.push([T(new THREE.BoxGeometry(0.4, 0.7, 40), 0, 0.5, 0), 0x3a4558]);
      parts.push([T(new THREE.BoxGeometry(0.3, 0.3, 40), 0, 6, 0), 0x3a4558]);
      return colored(parts);
    });
  }

  private crystalGeo() {
    return this.memo("crys", () => {
      const g = new THREE.Group();
      const geos: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 5; i++) {
        const h = 0.8 + ((i * 53) % 7) * 0.35;
        const c = new THREE.ConeGeometry(0.2 + (i % 3) * 0.06, h, 5);
        c.rotateZ((i - 2) * 0.22);
        c.rotateX(((i * 37) % 5) * 0.1 - 0.2);
        c.translate((i - 2) * 0.28, h / 2, ((i * 17) % 5) * 0.1);
        geos.push(c.index ? c.toNonIndexed() : c);
      }
      void g;
      const m = mergeGeometries(geos.map((x) => { x.deleteAttribute("uv"); return x; }))!;
      return m;
    });
  }

  // ===================================================================== helpers
  private scatter(r: Rand, n: number, x0: number, x1: number, fn: (x: number, z: number, side: number) => void) {
    for (const side of [-1, 1]) for (let i = 0; i < n; i++) fn(side * (x0 + r() * (x1 - x0)), (r() - 0.5) * CHUNK_LEN, side);
  }

  private plane(decor: THREE.Group, mat: THREE.Material, w: number, x: number, y: number, uvRep = 0) {
    const g = new THREE.PlaneGeometry(w, CHUNK_LEN).rotateX(-Math.PI / 2);
    if (uvRep) {
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / uvRep), uv.getY(i) * (CHUNK_LEN / uvRep));
    }
    g.userData.own = true;
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, y, 0);
    m.receiveShadow = true;
    decor.add(m);
    return m;
  }

  private sprite(decor: THREE.Group, c: number, s: number, x: number, y: number, z: number, op = 0.8) {
    const sp = new THREE.Sprite(this.glowMat(c, op));
    sp.scale.set(s, s, 1);
    sp.position.set(x, y, z);
    decor.add(sp);
    return sp;
  }

  // ===================================================================== main
  populate(decor: THREE.Group, id: string, r: Rand, quality: number, ground: THREE.Mesh | null) {
    this.clear(decor);
    const qk = quality === 0 ? 0.5 : quality === 1 ? 0.8 : 1;
    const n = (v: number) => Math.max(1, Math.round(v * qk));
    if (ground) {
      const gm = this.groundFor(id);
      ground.visible = !(id === "harbor" || id === "bridge" || id === "sky" || id === "rift");
      ground.material = gm ?? this.a.matGround;
    }
    switch (id) {
      case "desert":
        return this.desert(decor, r, n);
      case "snow":
        return this.snow(decor, r, n);
      case "jungle":
        return this.jungle(decor, r, n);
      case "harbor":
        return this.harbor(decor, r, n);
      case "neon":
        return this.neon(decor, r, n);
      case "bridge":
        return this.bridge(decor, r, n);
      case "sky":
        return this.skyrail(decor, r, n);
      case "mine":
        return this.mine(decor, r, n);
      case "rift":
        return this.rift(decor, r, n);
      case "autumn":
        return this.autumn(decor, r, n);
      case "storm":
        return this.stormCoast(decor, r, n);
    }
  }

  private desert(decor: THREE.Group, r: Rand, n: (v: number) => number) {
    this.scatter(r, n(5), 6.5, 40, (x, z) => {
      const v = r() < 0.4 ? 1 : 0;
      decor.add(this.vc(this.cactus(v), x, 0, z, 0.8 + r() * 0.7, r() * 6));
    });
    this.scatter(r, n(4), 6, 26, (x, z) => {
      const rk = new THREE.Mesh(this.memo("rockS", () => new THREE.DodecahedronGeometry(1, 1)), this.p.matRock);
      const s = 0.5 + r() * 1.6;
      rk.scale.set(s * 1.3, s * 0.8, s);
      rk.position.set(x, s * 0.4, z);
      rk.rotation.y = r() * 6;
      rk.castShadow = true;
      decor.add(rk);
    });
    // canyon walls and mesas
    for (const side of [-1, 1]) {
      const wallH = 10 + r() * 10;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(6, wallH, CHUNK_LEN + 0.2), this.matMesa);
      wall.geometry.userData.own = true;
      const uv = wall.geometry.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * (wallH / 6));
      wall.position.set(side * (17 + r() * 4), wallH / 2 - 0.2, 0);
      wall.rotation.z = side * 0.06;
      wall.castShadow = true;
      wall.receiveShadow = true;
      decor.add(wall);
      for (let i = 0; i < n(2); i++) {
        const h = 16 + r() * 30;
        const rad = 6 + r() * 7;
        const mesa = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.8, rad, h, 8), this.matMesa);
        mesa.position.set(side * (36 + r() * 40), h / 2 - 0.4, (r() - 0.5) * CHUNK_LEN);
        mesa.castShadow = true;
        decor.add(mesa);
      }
    }
    // telegraph poles
    for (const side of [-1, 1]) {
      const z = (r() - 0.5) * 30;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 8, 7), this.p.matBark);
      pole.position.set(side * 6.3, 4, z);
      pole.castShadow = true;
      decor.add(pole);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 0.12), this.p.matBark);
      arm.position.set(side * 6.3, 7.5, z);
      decor.add(arm);
    }
  }

  private snow(decor: THREE.Group, r: Rand, n: (v: number) => number) {
    this.scatter(r, n(8), 6.5, 34, (x, z) => decor.add(this.vc(this.pine(r() < 0.7), x, 0, z, 0.7 + r() * 0.9, r() * 6)));
    this.scatter(r, n(2), 7, 22, (x, z) => {
      const rk = new THREE.Mesh(this.memo("rockS", () => new THREE.DodecahedronGeometry(1, 1)), this.p.matRock);
      const s = 0.7 + r() * 1.5;
      rk.scale.set(s * 1.2, s * 0.9, s);
      rk.position.set(x, s * 0.4, z);
      rk.castShadow = true;
      decor.add(rk);
      const cap = new THREE.Mesh(this.memo("rockS", () => new THREE.DodecahedronGeometry(1, 1)), this.p.matSnow);
      cap.scale.set(s * 1.0, s * 0.45, s * 0.85);
      cap.position.set(x, s * 0.78, z);
      decor.add(cap);
    });
    for (const side of [-1, 1]) {
      const rad = 22 + r() * 16;
      const h = 30 + r() * 30;
      const mt = new THREE.Mesh(new THREE.ConeGeometry(rad, h, 8), this.matMountain);
      const x = side * (60 + r() * 50);
      const z = (r() - 0.5) * CHUNK_LEN;
      mt.position.set(x, h / 2 - 1, z);
      decor.add(mt);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(rad * 0.42, h * 0.42, 8), this.matSnowGround);
      cap.position.set(x, h * 0.8 - 1, z);
      decor.add(cap);
    }
    if (r() < 0.5) {
      const side = r() < 0.5 ? -1 : 1;
      const x = side * (10 + r() * 5);
      const z = (r() - 0.5) * 20;
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(5, 3, 4), this.p.matWood);
      cabin.position.set(x, 1.5, z);
      cabin.castShadow = true;
      decor.add(cabin);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(4.2, 2, 4), this.p.matSnow);
      roof.rotation.y = Math.PI / 4;
      roof.position.set(x, 4, z);
      decor.add(roof);
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), this.a.lampMat);
      win.position.set(x - side * 2.52, 1.7, z);
      win.rotation.y = -side * Math.PI / 2;
      decor.add(win);
      this.sprite(decor, 0xffc77a, 5, x - side * 3, 1.7, z, 0.5);
    }
    const ice = this.plane(decor, this.p.matIce, 14, (r() < 0.5 ? -1 : 1) * 24, 0.04);
    ice.visible = r() < 0.45;
  }

  private jungle(decor: THREE.Group, r: Rand, n: (v: number) => number) {
    this.scatter(r, n(7), 6.5, 30, (x, z) => decor.add(this.vc(this.jungleTree(r() < 0.5 ? 0 : 1), x, 0, z, 0.8 + r() * 0.7, r() * 6)));
    this.scatter(r, n(6), 5.5, 14, (x, z) => {
      const f = new THREE.Mesh(this.memo("fern", () => new THREE.ConeGeometry(0.9, 1.1, 7)), new THREE.MeshStandardMaterial({ color: 0x3c9a44, roughness: 0.8 }));
      f.position.set(x, 0.5, z);
      f.scale.set(1.3, 0.8 + r() * 0.8, 1.3);
      decor.add(f);
    });
    for (const side of [-1, 1]) {
      const h = 9 + r() * 6;
      const cl = new THREE.Mesh(new THREE.BoxGeometry(5, h, CHUNK_LEN + 0.2), new THREE.MeshStandardMaterial({ map: T2.applyRepeat(T2.makeRock(70, "#5a6a50"), 2, h / 6), roughness: 1 }));
      cl.geometry.userData.own = true;
      cl.position.set(side * (15 + r() * 3), h / 2, 0);
      cl.castShadow = true;
      decor.add(cl);
    }
    if (r() < 0.45) {
      const side = r() < 0.5 ? -1 : 1;
      const z = (r() - 0.5) * 24;
      for (let i = 0; i < 2; i++) {
        const pil = new THREE.Mesh(new THREE.BoxGeometry(1.2, 7 - i * 2, 1.2), this.p.matRock);
        pil.position.set(side * (7 + i * 3.4), (7 - i * 2) / 2, z + i * 3);
        pil.castShadow = true;
        decor.add(pil);
      }
    }
  }

  private harbor(decor: THREE.Group, r: Rand, n: (v: number) => number) {
    this.plane(decor, this.groundFor("harbor")!, 30, 0, -0.02, 6);
    for (const side of [-1, 1]) {
      this.plane(decor, this.matWater, 100, side * 65, -1.4, 0);
      const quay = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.8, CHUNK_LEN), this.a.matConcreteDark);
      quay.position.set(side * 15.6, -0.7, 0);
      decor.add(quay);
      for (let i = 0; i < 3; i++) {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.7, 10), this.a.matDarkMetal);
        b.position.set(side * 14.5, 0.35, -14 + i * 14);
        decor.add(b);
      }
      // container stacks
      const stacks = n(3);
      for (let i = 0; i < stacks; i++) {
        const z = -CHUNK_LEN / 2 + 5 + (i / stacks) * CHUNK_LEN + r() * 3;
        const h = 1 + Math.floor(r() * 3);
        for (let k = 0; k < h; k++) {
          const cm = this.contMats[Math.floor(r() * this.contMats.length)];
          const c = new THREE.Mesh(this.memo("cbox2", () => new THREE.BoxGeometry(2.4, 2.6, 6)), cm);
          c.position.set(side * (7.4 + r() * 0.5), 1.3 + k * 2.6, z);
          c.rotation.y = r() < 0.2 ? 0.05 : 0;
          c.castShadow = true;
          c.receiveShadow = true;
          decor.add(c);
        }
      }
      if (r() < 0.6) decor.add(this.vc(this.crane(), side * 12.5, 0, (r() - 0.5) * 14, 1, 0, true));
      if (r() < 0.55) {
        const sh = this.vc(this.ship(), side * (34 + r() * 10), -1.2, (r() - 0.5) * 20, 1, 0, false);
        decor.add(sh);
      }
      const lz = (r() - 0.5) * 16;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 9, 8), this.a.matDarkMetal);
      pole.position.set(side * 6.2, 4.5, lz);
      decor.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.15, 0.5), this.a.lampMat);
      head.position.set(side * 5.5, 9, lz);
      decor.add(head);
      this.sprite(decor, 0xffd9a0, 5, side * 5.5, 8.8, lz, 0.5);
    }
  }

  private neon(decor: THREE.Group, r: Rand, n: (v: number) => number) {
    for (const side of [-1, 1]) {
      let z = -CHUNK_LEN / 2;
      while (z < CHUNK_LEN / 2) {
        const w = 8 + Math.floor(r() * 6);
        const h = 18 + r() * 50;
        const d = 9 + r() * 5;
        const x = 8 + r() * 6;
        const geo = this.memo(`nb${w}|${Math.round(h)}|${Math.round(d)}`, () => {
          const g = new THREE.BoxGeometry(d, h, w);
          const uv = g.attributes.uv as THREE.BufferAttribute;
          const dims: Array<[number, number]> = [[w, h], [w, h], [d, w], [d, w], [d, h], [d, h]];
          for (let i = 0; i < uv.count; i++) {
            const f = Math.floor(i / 4);
            uv.setXY(i, (uv.getX(i) * dims[f][0]) / 8, (uv.getY(i) * dims[f][1]) / 16);
          }
          return g;
        });
        const b = new THREE.Mesh(geo, this.a.facades[Math.floor(r() * this.a.facades.length)]);
        b.position.set(side * (x + d / 2), h / 2 - 0.2, z + w / 2);
        decor.add(b);
        // neon edge strips & signs
        if (r() < 0.8) {
          const nm = this.matNeon[Math.floor(r() * 4)];
          const strip = new THREE.Mesh(new THREE.BoxGeometry(0.15, h * (0.4 + r() * 0.5), 0.15), nm);
          strip.position.set(side * (x - 0.1), (h * 0.5) - 0.2, z + 0.4);
          decor.add(strip);
          this.sprite(decor, 0xff6ad0, 6, side * (x - 0.6), h * 0.4, z + 0.4, 0.28);
        }
        if (r() < 0.5) {
          const sg = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), this.signMats[Math.floor(r() * this.signMats.length)]);
          sg.position.set(side * (x - 0.1), 5 + r() * 14, z + w / 2);
          sg.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
          decor.add(sg);
        }
        z += w + r() * 2;
      }
    }
    // holo-ad blimps / gantries
    for (let i = 0; i < n(2); i++) {
      const sg = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.5), this.signMats[Math.floor(r() * this.signMats.length)]);
      sg.position.set((r() < 0.5 ? -1 : 1) * (24 + r() * 10), 22 + r() * 14, (r() - 0.5) * CHUNK_LEN);
      sg.rotation.y = (r() - 0.5) * 0.6 + (sg.position.x > 0 ? -Math.PI / 2 : Math.PI / 2);
      decor.add(sg);
    }
    // floor light strips along the track
    for (const s of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, CHUNK_LEN), this.matNeon[s < 0 ? 1 : 0]);
      strip.position.set(s * 5.4, 0.06, 0);
      decor.add(strip);
    }
  }

  private bridge(decor: THREE.Group, r: Rand, n: (v: number) => number) {
    void n;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.9, CHUNK_LEN), this.a.matConcreteDark);
    deck.position.set(0, -0.45, 0);
    deck.receiveShadow = true;
    decor.add(deck);
    for (const s of [-1, 1]) {
      const t = this.vc(this.truss(), s * 5.7, 0, 0, 1, 0, true);
      decor.add(t);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.1, CHUNK_LEN), this.a.matSteel);
      rail.position.set(s * 5.4, 0.55, 0);
      decor.add(rail);
    }
    // cross beams overhead
    for (let z = -16; z < CHUNK_LEN / 2; z += 8) {
      const bm = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.35, 0.35), this.a.matSteel);
      bm.position.set(0, 12.2, z + 4);
      decor.add(bm);
    }
    this.plane(decor, this.matWater, 220, 0, -22, 0);
    for (const side of [-1, 1]) {
      const rad = 30 + r() * 25;
      const hl = new THREE.Mesh(new THREE.ConeGeometry(rad, rad * 0.8, 9), new THREE.MeshStandardMaterial({ color: 0x4a6a4a, roughness: 1 }));
      hl.position.set(side * (90 + r() * 40), rad * 0.4 - 22, (r() - 0.5) * CHUNK_LEN);
      decor.add(hl);
    }
    // pylon (every few chunks)
    if (r() < 0.5) {
      for (const s of [-1, 1]) {
        const py = new THREE.Mesh(new THREE.BoxGeometry(2.2, 24, 2.2), this.a.matConcrete);
        py.position.set(s * 5.2, -11, 12);
        decor.add(py);
      }
    }
  }

  private skyrail(decor: THREE.Group, r: Rand, n: (v: number) => number) {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(11.2, 0.7, CHUNK_LEN), this.a.matSteel);
    deck.position.set(0, -0.36, 0);
    decor.add(deck);
    for (const s of [-1, 1]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, CHUNK_LEN), this.matNeon[s < 0 ? 1 : 3]);
      edge.position.set(s * 5.5, 0.12, 0);
      decor.add(edge);
    }
    // clouds below + beside
    for (let i = 0; i < n(7); i++) {
      this.sprite(decor, 0xffffff, 40 + r() * 50, (r() - 0.5) * 120, -10 - r() * 26, (r() - 0.5) * CHUNK_LEN * 1.4, 0.55 + r() * 0.2);
    }
    // floating islands
    for (let i = 0; i < n(3); i++) {
      const s = 3 + r() * 6;
      const base = new THREE.Mesh(this.memo("islandBase", () => new THREE.ConeGeometry(1, 1.6, 7).rotateX(Math.PI)), this.p.matRock);
      const x = (r() < 0.5 ? -1 : 1) * (14 + r() * 40);
      const y = -4 + r() * 24;
      const z = (r() - 0.5) * CHUNK_LEN;
      base.scale.set(s, s, s);
      base.position.set(x, y - s * 0.8, z);
      decor.add(base);
      const top = new THREE.Mesh(this.memo("islandTop", () => new THREE.CylinderGeometry(1, 1, 0.2, 7)), this.groundFor("jungle")!);
      top.scale.set(s, 1, s);
      top.position.set(x, y, z);
      decor.add(top);
      if (r() < 0.8) decor.add(this.vc(this.pine(false), x, y, z, s * 0.18, 0));
    }
    // halo rings
    if (r() < 0.5) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(8, 0.2, 10, 48), this.matNeon[r() < 0.5 ? 1 : 0]);
      ring.position.set(0, 5, (r() - 0.5) * 20);
      decor.add(ring);
    }
  }

  private caveGeo(len: number) {
    // wide cavern shell (open at both ends, continuous across chunks)
    return this.memo(`cave${len}`, () => {
      const s = new THREE.Shape();
      const a = 8.2;
      const b = 7.2;
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i <= 26; i++) {
        const t = (Math.PI * i) / 26;
        const wob = 1 + Math.sin(i * 2.3) * 0.05;
        pts.push(new THREE.Vector2(Math.cos(t) * a * wob, Math.sin(t) * b * wob));
      }
      s.moveTo(pts[0].x, 0);
      pts.forEach((p) => s.lineTo(p.x, p.y));
      s.lineTo(-a - 3, 0);
      s.lineTo(-a - 3, 14);
      s.lineTo(a + 3, 14);
      s.lineTo(a + 3, 0);
      s.closePath();
      const g = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false });
      g.translate(0, 0, -len / 2);
      return g;
    });
  }

  private mine(decor: THREE.Group, r: Rand, n: (v: number) => number) {
    const shell = new THREE.Mesh(this.caveGeo(CHUNK_LEN), new THREE.MeshStandardMaterial({ map: T2.applyRepeat(T2.makeRock(88, "#4a4038"), 0.12, 0.12), roughness: 1, side: THREE.DoubleSide }));
    decor.add(shell);
    // support frames
    for (let z = -CHUNK_LEN / 2 + 5; z < CHUNK_LEN / 2; z += 10) {
      for (const s of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, 6.2, 0.4), this.p.matWood);
        post.position.set(s * 5.2, 3.1, z);
        post.castShadow = true;
        decor.add(post);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(11.2, 0.4, 0.45), this.p.matWood);
      beam.position.set(0, 6.2, z);
      decor.add(beam);
      this.sprite(decor, 0xffa84a, 4.5, 0, 5.8, z, 0.6);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), this.a.lampMat);
      lamp.position.set(0, 5.8, z);
      decor.add(lamp);
    }
    // glowing crystal clusters
    this.scatter(r, n(5), 5.8, 8, (x, z, side) => {
      const m = this.matCrystalCols[Math.floor(r() * 4)];
      const c = new THREE.Mesh(this.crystalGeo(), m);
      const s = 0.8 + r() * 1.3;
      c.scale.setScalar(s);
      c.position.set(x, 0, z);
      c.rotation.set(0, r() * 6, -side * 0.3);
      decor.add(c);
      this.sprite(decor, (m.emissive as THREE.Color).getHex(), 3.5 * s, x, 0.9 * s, z, 0.5);
    });
    // stalactites
    for (let i = 0; i < n(10); i++) {
      const h = 0.8 + r() * 2.2;
      const st = new THREE.Mesh(this.memo("stal", () => new THREE.ConeGeometry(0.4, 1, 6).rotateX(Math.PI)), this.p.matRock);
      st.scale.set(1, h, 1);
      st.position.set((r() - 0.5) * 12, 6.4 - h / 2 + (r() - 0.5) * 0.6, (r() - 0.5) * CHUNK_LEN);
      decor.add(st);
    }
  }

  private rift(decor: THREE.Group, r: Rand, n: (v: number) => number) {
    // glass deck for the floating track
    const deck = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.5, CHUNK_LEN), this.matGlass);
    deck.position.set(0, -0.27, 0);
    decor.add(deck);
    for (const s of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, CHUNK_LEN), this.matNeon[s < 0 ? 1 : 0]);
      e.position.set(s * 5.6, 0.0, 0);
      decor.add(e);
    }
    const floor = this.plane(decor, this.matVoid, 260, 0, -34, 0);
    floor.geometry = new THREE.PlaneGeometry(260, CHUNK_LEN).rotateX(-Math.PI / 2);
    floor.geometry.userData.own = true;
    // rings
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(7.5 + i * 1.5, 0.16, 10, 56), this.matNeon[(i + Math.floor(r() * 3)) % 4]);
      ring.position.set(0, 3.2, -10 + i * 20 + r() * 4);
      decor.add(ring);
    }
    // floating islands + crystal shards
    for (let i = 0; i < n(5); i++) {
      const s = 2 + r() * 5;
      const x = (r() < 0.5 ? -1 : 1) * (9 + r() * 40);
      const y = -6 + r() * 30;
      const z = (r() - 0.5) * CHUNK_LEN;
      const rk = new THREE.Mesh(this.memo("riftRock", () => new THREE.DodecahedronGeometry(1, 0)), this.p.matRock);
      rk.scale.set(s * 1.4, s * 0.7, s);
      rk.position.set(x, y, z);
      rk.rotation.set(r(), r() * 6, r());
      decor.add(rk);
      const cr = new THREE.Mesh(this.crystalGeo(), this.matCrystalCols[Math.floor(r() * 4)]);
      cr.scale.setScalar(s * 0.6);
      cr.position.set(x, y + s * 0.5, z);
      decor.add(cr);
      this.sprite(decor, 0xb06aff, s * 4, x, y + s * 0.6, z, 0.35);
    }
    for (let i = 0; i < 3; i++) this.sprite(decor, [0xff4fd0, 0x35e0ff, 0x8a5aff][i], 60 + r() * 60, (r() - 0.5) * 220, 20 + r() * 50, (r() - 0.5) * CHUNK_LEN - 40, 0.25);
  }

  private autumn(decor: THREE.Group, r: Rand, n: (v: number) => number) {
    // orange / gold trees with falling leaves
    this.scatter(r, n(8), 6.5, 32, (x, z) => {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 5 + r() * 3, 8), this.p.matBark);
      const h = 5 + r() * 3;
      trunk.position.set(x, h / 2, z);
      trunk.castShadow = true;
      decor.add(trunk);
      const cols = [0xd4691e, 0xc94020, 0xe8a020, 0xb85c10];
      const leafMat = new THREE.MeshStandardMaterial({ color: cols[Math.floor(r() * cols.length)], roughness: 0.8 });
      for (let i = 0; i < 3; i++) {
        const s = new THREE.SphereGeometry(1.4 + r() * 0.8, 10, 8);
        s.scale(1.2, 0.85, 1.2);
        const lm = new THREE.Mesh(s, leafMat);
        lm.position.set(x + (r() - 0.5) * 1.5, h + i * 1.2, z + (r() - 0.5) * 1.5);
        lm.castShadow = true;
        decor.add(lm);
      }
    });
    // rolling hills
    for (const side of [-1, 1]) {
      const rad = 18 + r() * 20;
      const hill = new THREE.Mesh(new THREE.SphereGeometry(rad, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x6a8a3a, roughness: 1 }));
      hill.position.set(side * (40 + r() * 40), -rad * 0.3, (r() - 0.5) * CHUNK_LEN);
      decor.add(hill);
    }
    // hay bales
    this.scatter(r, n(3), 7, 16, (x, z) => {
      const hay = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 1.2, 12), new THREE.MeshStandardMaterial({ color: 0xc9a040, roughness: 0.9 }));
      hay.rotation.z = Math.PI / 2;
      hay.position.set(x, 0.8, z);
      hay.castShadow = true;
      decor.add(hay);
    });
  }

  private stormCoast(decor: THREE.Group, r: Rand, n: (v: number) => number) {
    // dark rocky coastline with crashing waves
    this.plane(decor, this.matWater, 120, 0, -1.8, 0);
    for (const side of [-1, 1]) {
      const quay = new THREE.Mesh(new THREE.BoxGeometry(2, 2.2, CHUNK_LEN), this.a.matConcreteDark);
      quay.position.set(side * 14, -0.9, 0);
      decor.add(quay);
      // jagged rocks
      for (let i = 0; i < n(4); i++) {
        const rk = new THREE.Mesh(this.memo("rockS", () => new THREE.DodecahedronGeometry(1, 1)), this.p.matRock);
        const s = 1.5 + r() * 3;
        rk.scale.set(s * 1.4, s, s * 1.2);
        rk.position.set(side * (18 + r() * 30), s * 0.3 - 1, (r() - 0.5) * CHUNK_LEN);
        rk.rotation.set(r(), r() * 6, r());
        rk.castShadow = true;
        decor.add(rk);
      }
      // broken lighthouse / tower
      if (r() < 0.4) {
        const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.2, 14, 8), this.a.matConcrete);
        tower.position.set(side * (22 + r() * 10), 5, (r() - 0.5) * 20);
        tower.castShadow = true;
        decor.add(tower);
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.6, 10, 8), this.a.lampMat);
        lamp.position.set(side * (22 + r() * 10), 12.5, (r() - 0.5) * 20);
        decor.add(lamp);
        this.sprite(decor, 0xffd9a0, 6, side * (22 + r() * 10), 12.5, (r() - 0.5) * 20, 0.6);
      }
    }
    // distant storm clouds (dark sprites)
    for (let i = 0; i < n(5); i++) {
      this.sprite(decor, 0x2a3a4a, 50 + r() * 60, (r() - 0.5) * 140, 25 + r() * 40, (r() - 0.5) * CHUNK_LEN, 0.4 + r() * 0.2);
    }
  }

  // tunnel / cavern helper for Game (enclosed look uses TUNNEL consts)
  static tunnelDims() {
    return { a: TUNNEL_A, b: TUNNEL_B };
  }
}

function sidex(i: number) {
  return i % 2 ? 1 : -1;
}
