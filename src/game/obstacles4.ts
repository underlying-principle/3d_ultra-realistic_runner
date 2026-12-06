import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { CAR_LEN, TRAIN_TOP } from "./models";
import * as TX from "./textures";
import * as T2 from "./textures2";

/**
 * Ultra-realistic new train types, sky-fall payloads, dangerous hazards, and urban/industrial obstacles.
 */
const geoCache = new Map<string, THREE.BufferGeometry>();
function memoGeo<T extends THREE.BufferGeometry>(k: string, f: () => T): T {
  let g = geoCache.get(k);
  if (!g) geoCache.set(k, (g = f()));
  return g as T;
}

const std = (c: number, rough = 0.55, metal = 0.25, emissive = 0, ei = 0) =>
  new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal, emissive, emissiveIntensity: ei });

const hdr = (r: number, g: number, b: number, opacity = 1) =>
  new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), toneMapped: false, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });

function add(parent: THREE.Object3D, geom: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geom, mat);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

let glowTex: THREE.Texture | null = null;
const getGlow = () => (glowTex ??= TX.makeGlow());

let targetTex: THREE.Texture | null = null;
function getDropTargetTex() {
  if (targetTex) return targetTex;
  const [c, g] = TX.mk(256, 256);
  g.clearRect(0, 0, 256, 256);
  g.fillStyle = "rgba(255, 35, 35, 0.24)";
  g.fillRect(8, 8, 240, 240);
  g.strokeStyle = "rgba(255, 70, 50, 0.95)";
  g.lineWidth = 10;
  g.strokeRect(12, 12, 232, 232);
  g.beginPath();
  g.arc(128, 128, 84, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.arc(128, 128, 44, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = "rgba(255, 220, 60, 0.95)";
  g.beginPath();
  g.arc(128, 128, 14, 0, Math.PI * 2);
  g.fill();
  targetTex = TX.toTex(c, { repeat: false });
  return targetTex;
}

/** Ensures any obstacle used in a sky-drop has a pulsing warning decal named "mark". */
export function ensureDropMark(group: THREE.Group, w = 2.4, len = 4.0) {
  if (group.getObjectByName("mark")) return;
  const mat = new THREE.MeshBasicMaterial({
    map: getDropTargetTex(),
    color: new THREE.Color(2.4, 0.7, 0.5),
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    toneMapped: false,
  });
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(w, len), mat);
  mark.rotation.x = -Math.PI / 2;
  mark.position.y = 0.34;
  mark.name = "mark";
  mark.visible = false;
  group.add(mark);
}

// ============================================================================
// New Train Variants (Stationary + Moving, roof height = TRAIN_TOP = 3.3)
// ============================================================================
const BULLET_PALS: Array<[string, string, string]> = [
  ["#eef2f7", "#d4262e", "#1a1f29"],
  ["#dde6f2", "#1e6ae0", "#35e0ff"],
  ["#1d222b", "#f0a518", "#ffdf6a"],
  ["#e8f0ec", "#1f8f54", "#7dff6a"],
];

const bulletMats = new Map<number, THREE.MeshStandardMaterial>();
function bulletSideMat(pal: number) {
  const idx = pal % BULLET_PALS.length;
  let m = bulletMats.get(idx);
  if (!m) {
    const [b, s, a] = BULLET_PALS[idx];
    m = new THREE.MeshStandardMaterial({ map: T2.makeBulletLivery(b, s, a), metalness: 0.55, roughness: 0.25, envMapIntensity: 1.5 });
    bulletMats.set(idx, m);
  }
  return m;
}

export function makeBulletTrain(cars: number, pal: number, headlights: boolean): THREE.Group {
  const g = new THREE.Group();
  const L = cars * CAR_LEN;
  const darkMetal = std(0x1b1e25, 0.4, 0.8);
  const roofMat = std(0xd8dee8, 0.35, 0.6);
  const glassMat = std(0x0a1018, 0.08, 0.92);
  const sideMat = bulletSideMat(pal);

  // sleek under-chassis & bogies
  const under = memoGeo(`bltU${cars}`, () => new THREE.BoxGeometry(2.05, 0.45, L - 1.2));
  add(g, under, darkMetal, 0, 0.42, 0);

  for (let c = 0; c < cars; c++) {
    const cz = -L / 2 + c * CAR_LEN + CAR_LEN / 2;
    const isFront = c === cars - 1;
    const bodyLen = isFront ? CAR_LEN - 2.6 : CAR_LEN - 0.16;
    const bodyZ = isFront ? cz - 1.2 : cz;

    add(g, memoGeo(`bltB${isFront ? 1 : 0}`, () => new RoundedBoxGeometry(2.32, 2.72, bodyLen, 2, 0.16)), sideMat, 0, 1.94, bodyZ);
    // streamlined roof fairing up to TRAIN_TOP (3.3m)
    add(g, memoGeo(`bltR${isFront ? 1 : 0}`, () => new THREE.BoxGeometry(1.75, 0.14, bodyLen - 0.4)), roofMat, 0, TRAIN_TOP - 0.05, bodyZ, false);
    // bogie wheels
    for (const bz of [-3, 3]) {
      for (const s of [-1, 1]) {
        const w = memoGeo("bltW", () => new THREE.CylinderGeometry(0.38, 0.38, 0.12, 12).rotateZ(Math.PI / 2));
        add(g, w, darkMetal, s * 0.78, 0.38, cz + bz);
      }
    }
    // pantograph on rear/middle car
    if (c === 0) {
      add(g, memoGeo("panto1", () => new THREE.BoxGeometry(1.1, 0.08, 0.12)), darkMetal, 0, TRAIN_TOP + 0.16, cz, false);
      add(g, memoGeo("panto2", () => new THREE.BoxGeometry(0.1, 0.24, 0.7)), darkMetal, 0, TRAIN_TOP + 0.06, cz, false);
    }
  }

  // aerodynamic nose cone at +Z front
  const noseGeo = memoGeo("bltNose", () => {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0.56);
    sh.lineTo(3.1, 0.56);
    sh.quadraticCurveTo(3.3, 0.9, 2.6, 1.35);
    sh.quadraticCurveTo(1.2, 2.6, 0, 3.22);
    sh.lineTo(0, 0.56);
    const ex = new THREE.ExtrudeGeometry(sh, { depth: 2.26, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 2 });
    ex.translate(0, 0, -1.13);
    ex.rotateY(-Math.PI / 2);
    return ex;
  });
  add(g, noseGeo, sideMat, 0, 0, L / 2 - 3.1);
  // slanted cockpit visor
  const visor = add(g, memoGeo("bltVis", () => new THREE.BoxGeometry(1.86, 0.65, 1.5)), glassMat, 0, 2.25, L / 2 - 1.75, false);
  visor.rotation.x = 0.62;

  // LED headlights + glow
  const hlMat = headlights ? hdr(4.5, 4.8, 5.2) : hdr(0.6, 0.7, 0.8);
  for (const s of [-1, 1]) {
    const led = add(g, memoGeo("bltLED", () => new THREE.BoxGeometry(0.42, 0.12, 0.12)), hlMat, s * 0.68, 1.05, L / 2 - 0.15, false);
    led.rotation.y = -s * 0.25;
    if (headlights) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: getGlow(), color: 0xdff6ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
      );
      sp.scale.set(3.6, 3.6, 1);
      sp.position.set(s * 0.68, 1.05, L / 2 + 0.3);
      g.add(sp);
    }
  }
  return g;
}

const MAGLEV_COLS = [0x35e0ff, 0xff3fa0, 0x22ffb8, 0xffc933];
export function makeMaglevTrain(cars: number, pal: number, headlights: boolean): THREE.Group {
  const g = new THREE.Group();
  const L = cars * CAR_LEN;
  const neonHex = MAGLEV_COLS[pal % MAGLEV_COLS.length];
  const hull = std(0x161926, 0.28, 0.85);
  const armor = std(0x282d42, 0.35, 0.75);
  const neon = new THREE.MeshBasicMaterial({ color: new THREE.Color(neonHex).multiplyScalar(2.6), toneMapped: false });

  for (let c = 0; c < cars; c++) {
    const cz = -L / 2 + c * CAR_LEN + CAR_LEN / 2;
    const isFront = c === cars - 1;
    add(g, memoGeo("magH", () => new RoundedBoxGeometry(2.3, 2.55, CAR_LEN - 0.35, 2, 0.18)), hull, 0, 1.98, cz);
    // hover repulsor rail beneath
    add(g, memoGeo("magB", () => new THREE.BoxGeometry(1.9, 0.32, CAR_LEN - 0.8)), armor, 0, 0.56, cz);
    for (const s of [-1, 1]) {
      add(g, memoGeo("magStr", () => new THREE.BoxGeometry(0.08, 0.12, CAR_LEN - 0.6)), neon, s * 1.17, 1.85, cz, false);
      add(g, memoGeo("magTh", () => new THREE.BoxGeometry(0.28, 0.08, CAR_LEN - 1.4)), neon, s * 0.72, 0.36, cz, false);
    }
    // roof ridge (exact TRAIN_TOP)
    add(g, memoGeo("magRf", () => new THREE.BoxGeometry(1.85, 0.16, CAR_LEN - 0.6)), armor, 0, TRAIN_TOP - 0.06, cz, false);
    if (isFront) {
      const prow = add(g, memoGeo("magPr", () => new THREE.BoxGeometry(2.15, 1.65, 1.3)), armor, 0, 1.55, cz + CAR_LEN / 2 - 0.3);
      prow.rotation.x = -0.35;
      add(g, memoGeo("magVis", () => new THREE.BoxGeometry(1.95, 0.18, 0.2)), headlights ? neon : std(0x203040), 0, 2.05, cz + CAR_LEN / 2 + 0.1, false);
      if (headlights) {
        const sp = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: getGlow(), color: neonHex, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
        );
        sp.scale.set(4.5, 3.2, 1);
        sp.position.set(0, 1.9, cz + CAR_LEN / 2 + 0.45);
        g.add(sp);
      }
    }
  }
  return g;
}

// ============================================================================
// Sky-Fall Payloads (all include "mark" ground decal!)
// ============================================================================
export const METEOR_LEN = 3.4;
export const METEOR_H = 2.5;
export function makeMeteor(): THREE.Group {
  const g = new THREE.Group();
  const rockGeo = memoGeo("metGeo", () => {
    const ico = new THREE.IcosahedronGeometry(1.35, 3);
    const p = ico.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const k = 1 + 0.18 * Math.sin(x * 3.4 + z * 2.1) * Math.cos(y * 3.1 - x) + 0.08 * Math.sin(y * 8 + z * 6);
      p.setXYZ(i, x * k, y * k * 0.9, z * k * 1.12);
    }
    ico.computeVertexNormals();
    return ico;
  });
  add(g, rockGeo, std(0x271e22, 0.95, 0.05, 0xff3a08, 0.35), 0, 1.28, 0);
  const magma = std(0xff6b1a, 0.3, 0, 0xff5a0a, 2.2);
  for (const [x, y, z, r] of [[0.65, 1.5, 0.5, 0.45], [-0.55, 1.1, -0.6, 0.48], [0.1, 1.9, -0.2, 0.4]]) {
    add(g, memoGeo(`mg${r}`, () => new THREE.DodecahedronGeometry(r, 0)), magma, x, y, z, false);
  }
  const sp = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: getGlow(), color: 0xff6a1a, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  );
  sp.scale.set(5.2, 5.2, 1);
  sp.position.set(0, 1.4, 0);
  g.add(sp);
  ensureDropMark(g, 2.5, METEOR_LEN + 0.6);
  return g;
}

export const GIRDER_LEN = 5.4;
export const GIRDER_H = 1.9;
export function makeSteelGirder(): THREE.Group {
  const g = new THREE.Group();
  const steel = std(0x525a66, 0.5, 0.8);
  const rust = std(0x9a4822, 0.8, 0.35);
  const haz = std(0xe8aa1c, 0.5, 0.25);
  for (const x of [-0.55, 0.55]) {
    add(g, new THREE.BoxGeometry(0.95, 0.16, GIRDER_LEN), steel, x, 0.14, 0);
    add(g, new THREE.BoxGeometry(0.95, 0.16, GIRDER_LEN), steel, x, 1.0, 0);
    add(g, new THREE.BoxGeometry(0.18, 0.8, GIRDER_LEN), rust, x, 0.57, 0);
  }
  const top = add(g, new THREE.BoxGeometry(1.1, 0.86, GIRDER_LEN - 0.6), haz, 0, 1.46, 0);
  top.rotation.z = 0.04;
  // dangling snapped cables
  for (const s of [-1, 1]) {
    const cab = add(g, new THREE.CylinderGeometry(0.03, 0.03, 1.4, 6), std(0x202226, 0.6, 0.8), s * 0.6, 1.9, 1.2, false);
    cab.rotation.z = s * 0.35;
  }
  ensureDropMark(g, 2.4, GIRDER_LEN + 0.4);
  return g;
}

export const POD_LEN = 3.4;
export const POD_H = 2.4;
export function makeSupplyPod(): THREE.Group {
  const g = new THREE.Group();
  const hull = std(0xd8dde6, 0.38, 0.72);
  const trim = std(0x242934, 0.5, 0.8);
  const cyan = hdr(0.4, 2.6, 3.2);
  add(g, new THREE.CylinderGeometry(0.92, 1.15, 2.0, 8), hull, 0, 1.2, 0);
  add(g, new THREE.CylinderGeometry(0.65, 0.92, 0.45, 8), trim, 0, 2.38, 0);
  add(g, new THREE.CylinderGeometry(1.18, 1.18, 0.25, 8), trim, 0, 0.18, 0);
  add(g, new THREE.TorusGeometry(0.98, 0.055, 8, 24), cyan, 0, 1.5, 0).rotation.x = Math.PI / 2;
  for (const s of [-1, 1]) {
    add(g, new THREE.BoxGeometry(0.26, 1.3, 0.36), std(0xff7a1c, 0.4, 0.3), s * 1.05, 0.9, 0);
  }
  ensureDropMark(g, 2.4, POD_LEN + 0.5);
  return g;
}

export const OBELISK_LEN = 2.8;
export const OBELISK_H = 3.0;
export function makeRiftObelisk(): THREE.Group {
  const g = new THREE.Group();
  const dark = std(0x160c28, 0.25, 0.8);
  const glow = std(0xb06aff, 0.15, 0.2, 0x9040ff, 1.8);
  add(g, new THREE.CylinderGeometry(0.2, 0.95, 2.95, 4), dark, 0, 1.5, 0);
  add(g, new THREE.OctahedronGeometry(0.62, 0), glow, 0, 1.45, 0);
  const sp = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: getGlow(), color: 0xb06aff, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  );
  sp.scale.set(4.5, 4.5, 1);
  sp.position.set(0, 1.5, 0);
  g.add(sp);
  ensureDropMark(g, 2.4, OBELISK_LEN + 0.4);
  return g;
}

// ============================================================================
// New Dangerous Obstacles & Track Hazards
// ============================================================================
export function makeTrackSaw(sweeping = false): THREE.Group {
  const g = new THREE.Group();
  const steel = std(0xcfd6e2, 0.22, 0.95);
  const casing = std(0xd99e1a, 0.45, 0.4);
  const dark = std(0x1e2128, 0.55, 0.75);
  const hot = hdr(3.4, 0.55, 0.15);

  if (sweeping) {
    // cross-track rail gantry spanning all 3 lanes
    add(g, new THREE.BoxGeometry(8.2, 0.16, 0.22), dark, 0, 0.1, 0);
  }
  const cart = new THREE.Group();
  cart.name = "cart";
  g.add(cart);
  add(cart, new RoundedBoxGeometry(1.5, 0.34, 1.5, 2, 0.06), casing, 0, 0.26, 0);
  add(cart, new THREE.BoxGeometry(1.6, 0.12, 1.6), dark, 0, 0.1, 0);

  const blade = new THREE.Group();
  blade.name = "blade";
  blade.position.set(0, 0.72, 0);
  cart.add(blade);
  const disc = add(blade, memoGeo("sawDisc", () => new THREE.CylinderGeometry(0.95, 0.95, 0.06, 24).rotateZ(Math.PI / 2)), steel, 0, 0, 0);
  disc.castShadow = true;
  // serrated glowing saw teeth around rim
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const t = add(blade, memoGeo("sawTooth", () => new THREE.ConeGeometry(0.11, 0.24, 4)), hot, 0, Math.cos(a) * 0.98, Math.sin(a) * 0.98, false);
    t.rotation.x = -a;
  }
  const beacon = add(cart, new THREE.SphereGeometry(0.13, 10, 8), hdr(3.2, 0.2, 0.15), 0, 0.56, 0.58, false);
  beacon.name = "beacon";
  g.userData.reset = () => {
    cart.position.x = 0;
    blade.rotation.set(0, 0, 0);
  };
  return g;
}

export function makeMineBomb(): THREE.Group {
  const g = new THREE.Group();
  const red = std(0xc82424, 0.38, 0.45);
  const dark = std(0x1b1e24, 0.5, 0.8);
  const haz = std(0xf2b418, 0.45, 0.3);
  // heavy explosive barrel cluster / rail mine
  add(g, new THREE.CylinderGeometry(0.55, 0.62, 0.95, 16), red, 0, 0.52, 0);
  add(g, new THREE.CylinderGeometry(0.58, 0.58, 0.12, 16), haz, 0, 0.76, 0);
  add(g, new THREE.CylinderGeometry(0.6, 0.6, 0.12, 16), dark, 0, 0.24, 0);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const sp = add(g, new THREE.ConeGeometry(0.08, 0.24, 6), dark, Math.cos(a) * 0.58, 0.52, Math.sin(a) * 0.58, false);
    sp.rotation.z = -Math.cos(a) * (Math.PI / 2);
    sp.rotation.x = Math.sin(a) * (Math.PI / 2);
  }
  const strobe = add(g, new THREE.SphereGeometry(0.16, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.5, 0.2, 0.2), toneMapped: false }), 0, 1.06, 0, false);
  strobe.name = "strobe";
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.75, 1.05, 24),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.2, 0.2), side: THREE.DoubleSide, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.12;
  ring.name = "ring";
  g.add(ring);
  return g;
}

export function makePatrolDrone(high: boolean): THREE.Group {
  const g = new THREE.Group();
  const y = high ? 1.58 : 0.62;
  const body = new THREE.Group();
  body.name = "body";
  body.position.y = y;
  g.add(body);

  const hull = std(0x202530, 0.3, 0.85);
  const accent = std(0xd8283a, 0.35, 0.5, 0xaa1020, 0.6);
  const eye = hdr(3.4, 0.25, 0.2);

  add(body, new RoundedBoxGeometry(1.2, 0.36, 0.9, 2, 0.08), hull, 0, 0, 0);
  add(body, new THREE.BoxGeometry(1.85, 0.08, 0.22), accent, 0, 0.06, 0);
  add(body, new THREE.SphereGeometry(0.16, 12, 10), eye, 0, -0.02, 0.44, false);

  // forward scanner cone
  const scan = new THREE.Mesh(
    new THREE.ConeGeometry(0.7, 2.2, 16, 1, true),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.15, 0.2), transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
  );
  scan.rotation.x = -Math.PI / 2;
  scan.position.set(0, -0.1, 1.5);
  scan.name = "scan";
  body.add(scan);

  // spinning twin rotors
  const rotors = new THREE.Group();
  rotors.name = "rotors";
  body.add(rotors);
  for (const s of [-1, 1]) {
    add(body, new THREE.CylinderGeometry(0.14, 0.16, 0.1, 10), accent, s * 0.88, 0.14, 0, false);
    const blade = add(rotors, new THREE.BoxGeometry(0.85, 0.02, 0.1), std(0xdde4f0, 0.3, 0.8), s * 0.88, 0.21, 0, false);
    blade.userData.sx = s * 0.88;
  }
  g.userData.baseY = y;
  g.userData.reset = () => {
    body.position.set(0, y, 0);
  };
  return g;
}

export function makeHydraulicPress(): THREE.Group {
  const g = new THREE.Group();
  const steel = std(0x464c56, 0.45, 0.85);
  const dark = std(0x1c1f24, 0.5, 0.8);
  const haz = std(0xe8ac18, 0.45, 0.25);
  // side gantry columns + overhead frame
  for (const s of [-1, 1]) {
    add(g, new THREE.BoxGeometry(0.28, 3.8, 0.36), steel, s * 1.26, 1.9, 0);
  }
  add(g, new THREE.BoxGeometry(2.8, 0.38, 0.5), steel, 0, 3.8, 0);
  // hammer piston head
  const hammer = new THREE.Group();
  hammer.name = "hammer";
  hammer.position.y = 2.2;
  g.add(hammer);
  add(hammer, new THREE.CylinderGeometry(0.22, 0.22, 2.2, 12), std(0x9ca4b0, 0.2, 0.95), 0, 1.1, 0);
  add(hammer, new RoundedBoxGeometry(2.15, 0.85, 1.35, 2, 0.06), haz, 0, 0.42, 0);
  add(hammer, new THREE.BoxGeometry(2.2, 0.14, 1.4), dark, 0, 0.07, 0);

  const lamp = add(g, new THREE.SphereGeometry(0.14, 10, 8), hdr(3.0, 0.2, 0.15), 0, 3.8, 0.3, false);
  lamp.name = "lamp";
  g.userData.reset = () => {
    hammer.position.y = 2.2;
  };
  return g;
}

export function makeTeslaArc(high: boolean): THREE.Group {
  const g = new THREE.Group();
  const steel = std(0x282d38, 0.35, 0.85);
  const copper = std(0xc87438, 0.28, 0.9);
  const y = high ? 1.55 : 0.55;
  for (const s of [-1, 1]) {
    add(g, new THREE.CylinderGeometry(0.12, 0.22, 2.8, 10), steel, s * 1.28, 1.4, 0);
    add(g, new THREE.TorusGeometry(0.22, 0.07, 8, 16), copper, s * 1.28, y, 0).rotation.x = Math.PI / 2;
    add(g, new THREE.SphereGeometry(0.16, 10, 8), hdr(0.6, 2.4, 3.6), s * 1.28, 2.85, 0, false);
  }
  const arc = new THREE.Group();
  arc.name = "arc";
  arc.position.y = y;
  g.add(arc);
  const arcMat = hdr(0.8, 2.8, 3.8);
  for (let i = 0; i < 4; i++) {
    const b = add(arc, new THREE.BoxGeometry(0.64, 0.055, 0.055), arcMat, -0.9 + i * 0.6, (i % 2 ? 1 : -1) * 0.07, 0, false);
    b.rotation.z = (i % 2 ? -1 : 1) * 0.24;
  }
  const sp = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: getGlow(), color: 0x35e0ff, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  );
  sp.scale.set(3.2, 2.0, 1);
  arc.add(sp);
  return g;
}

// ============================================================================
// More Standard Climbable & Overhead Obstacles
// ============================================================================
export const DOZER_LEN = 4.6;
export const DOZER_H = 2.15;
export function makeDozer(): THREE.Group {
  const g = new THREE.Group();
  const yellow = std(0xe6a818, 0.42, 0.35);
  const dark = std(0x1f2228, 0.7, 0.6);
  const glass = std(0x121c26, 0.12, 0.85);
  add(g, new RoundedBoxGeometry(2.15, 0.95, 3.2, 2, 0.08), yellow, 0, 0.85, -0.35);
  add(g, new RoundedBoxGeometry(1.6, 0.9, 1.5, 2, 0.06), glass, 0, 1.65, -0.5);
  add(g, new THREE.BoxGeometry(1.7, 0.14, 1.6), yellow, 0, DOZER_H - 0.04, -0.5);
  // tracks
  for (const s of [-1, 1]) add(g, new RoundedBoxGeometry(0.45, 0.56, 3.3, 2, 0.12), dark, s * 0.95, 0.32, -0.35);
  // steel bulldozer blade at front (+Z)
  add(g, new THREE.BoxGeometry(2.35, 0.95, 0.45), std(0x6c727e, 0.4, 0.85), 0, 0.52, 1.85);
  add(g, new THREE.SphereGeometry(0.12, 10, 8), hdr(3.2, 1.8, 0.2), 0, DOZER_H + 0.1, -0.5, false).name = "beacon";
  return g;
}

export const PIPES_LEN = 4.2;
export const PIPES_H = 1.85;
export function makePipeStack(): THREE.Group {
  const g = new THREE.Group();
  const conc = std(0x9ca0a4, 0.88, 0.06);
  const wood = std(0x7c542c, 0.9, 0.02);
  add(g, new THREE.BoxGeometry(2.2, 0.18, PIPES_LEN), wood, 0, 0.09, 0);
  const geo = memoGeo("pipeC", () => new THREE.CylinderGeometry(0.48, 0.48, PIPES_LEN - 0.2, 14).rotateX(Math.PI / 2));
  for (const [x, y] of [[-0.55, 0.66], [0.55, 0.66], [0, 1.42]]) {
    add(g, geo, conc, x, y, 0);
  }
  add(g, new THREE.BoxGeometry(2.2, 0.12, 0.16), hdr(2.8, 1.6, 0.2), 0, 0.24, PIPES_LEN / 2 + 0.02, false);
  return g;
}

export function makeNeonArch(): THREE.Group {
  const g = new THREE.Group();
  const dark = std(0x161822, 0.4, 0.8);
  const neon = hdr(3.2, 0.45, 2.2);
  for (const s of [-1, 1]) add(g, new THREE.BoxGeometry(0.24, 2.8, 0.24), dark, s * 1.26, 1.4, 0);
  add(g, new THREE.BoxGeometry(2.76, 0.28, 0.3), dark, 0, 2.75, 0);
  add(g, new THREE.BoxGeometry(2.36, 0.44, 0.34), dark, 0, 1.48, 0);
  add(g, new THREE.BoxGeometry(2.2, 0.14, 0.38), neon, 0, 1.48, 0, false);
  return g;
}
