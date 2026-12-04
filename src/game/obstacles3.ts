import * as THREE from "three";
import { LANE_W } from "./models";

/**
 * Dynamic hazards: toppling lamp pylon, crumbling track section, rolling boulder.
 * Each model exposes `userData.reset()` so pooled meshes always start in their intact state.
 */
const std = (c: number, rough = 0.6, metal = 0.2, e = 0, ei = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal, emissive: e, emissiveIntensity: ei });
const add = (p: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
  const me = new THREE.Mesh(g, m);
  me.position.set(x, y, z);
  me.castShadow = true;
  me.receiveShadow = true;
  p.add(me);
  return me;
};

export const POLE_LEN = 11.5;
export const POLE_BASE_X = 4.9;
export const CRUMBLE_LEN = 7;

/** steel lamp pylon on the trackside; `side` = which side of the track it stands on (-1 left, +1 right) */
export function makePole(side: number): THREE.Group {
  const root = new THREE.Group();
  const pivot = new THREE.Group();
  pivot.name = "pivot";
  pivot.position.set(side * POLE_BASE_X, 0, 0);
  root.add(pivot);
  const steel = std(0x4a4f57, 0.45, 0.8);
  const dark = std(0x23262c, 0.5, 0.7);
  add(pivot, new THREE.CylinderGeometry(0.2, 0.3, POLE_LEN, 14), steel, 0, POLE_LEN / 2, 0);
  add(pivot, new THREE.CylinderGeometry(0.42, 0.5, 0.5, 14), dark, 0, 0.25, 0);
  for (const y of [3, 6.5, 10]) add(pivot, new THREE.CylinderGeometry(0.27, 0.27, 0.1, 14), dark, 0, y, 0);
  // cross-arm with two lamps pointing at the tracks
  add(pivot, new THREE.BoxGeometry(2.2, 0.16, 0.2), dark, -side * 1.0, POLE_LEN - 0.9, 0);
  const lampMat = std(0xfff2c4, 0.4, 0, 0xffe7a0, 1.6);
  lampMat.name = "lampMat";
  add(pivot, new THREE.BoxGeometry(0.7, 0.18, 0.4), lampMat, -side * 1.9, POLE_LEN - 1.0, 0);
  add(pivot, new THREE.BoxGeometry(0.7, 0.18, 0.4), lampMat, -side * 0.5, POLE_LEN - 1.0, 0);
  // hazard bands so it reads as "unstable"
  const band = std(0xffd23b, 0.5, 0, 0xffb000, 0.5);
  for (const y of [1.0, 1.5]) add(pivot, new THREE.CylinderGeometry(0.31, 0.31, 0.2, 14), band, 0, y, 0);
  root.userData.side = side;
  root.userData.lampMat = lampMat;
  root.userData.reset = () => {
    pivot.rotation.set(0, 0, 0);
    lampMat.emissiveIntensity = 1.6;
  };
  root.userData.reset();
  return root;
}

/** damaged plank deck laid over the track. Planks drop away on `collapse` to reveal a black shaft. */
export function makeCrumble(): THREE.Group {
  const g = new THREE.Group();
  const hole = new THREE.Mesh(new THREE.PlaneGeometry(LANE_W - 0.3, CRUMBLE_LEN), new THREE.MeshBasicMaterial({ color: 0x020203 }));
  hole.rotation.x = -Math.PI / 2;
  hole.position.y = 0.07;
  hole.name = "hole";
  g.add(hole);
  const planks: THREE.Mesh[] = [];
  const cracks: THREE.Mesh[] = [];
  const n = 10;
  const pl = CRUMBLE_LEN / n;
  const crackMat = std(0x3a1a08, 0.8, 0, 0xff5a10, 1.4);
  for (let i = 0; i < n; i++) {
    const shade = 0x4a3524 + ((i * 7) % 5) * 0x050300;
    const m = add(g, new THREE.BoxGeometry(LANE_W - 0.35, 0.16, pl - 0.05), std(shade, 0.95, 0), 0, 0.1, -CRUMBLE_LEN / 2 + pl * (i + 0.5));
    m.userData.z0 = m.position.z;
    m.userData.spin = (i % 2 ? 1 : -1) * (0.6 + (i % 3) * 0.4);
    m.userData.vx = ((i * 37) % 7 - 3) * 0.25;
    planks.push(m);
    const c = add(g, new THREE.BoxGeometry(LANE_W - 0.9, 0.02, 0.05), crackMat, ((i * 13) % 5 - 2) * 0.1, 0.19, -CRUMBLE_LEN / 2 + pl * (i + 1));
    c.castShadow = false;
    cracks.push(c);
  }
  g.userData.planks = planks;
  g.userData.cracks = cracks;
  g.userData.crackMat = crackMat;
  g.userData.reset = () => {
    hole.visible = false;
    planks.forEach((p) => {
      p.visible = true;
      p.position.set(0, 0.1, p.userData.z0);
      p.rotation.set(0, 0, 0);
      p.userData.vy = 0;
    });
    crackMat.emissiveIntensity = 0.2;
    cracks.forEach((c) => (c.visible = true));
  };
  g.userData.reset();
  return g;
}

/** big rolling granite boulder (radius ~1.05) */
export function makeBoulder(): THREE.Group {
  const wrap = new THREE.Group();
  const spin = new THREE.Group();
  spin.name = "spin";
  spin.position.y = 1.05;
  wrap.add(spin);
  const geo = new THREE.IcosahedronGeometry(1.05, 3);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = 1 + 0.13 * Math.sin(v.x * 3.1 + v.y * 2.3) * Math.cos(v.z * 2.7 - v.x * 1.3) + 0.06 * Math.sin(v.y * 7.7 + v.z * 5.1);
    v.multiplyScalar(k);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  const rock = add(spin, geo, new THREE.MeshStandardMaterial({ color: 0x7b7266, roughness: 1, metalness: 0, flatShading: true }));
  rock.castShadow = true;
  const moss = new THREE.MeshStandardMaterial({ color: 0x3f5a2e, roughness: 1, flatShading: true });
  for (let i = 0; i < 4; i++) {
    const m = add(spin, new THREE.IcosahedronGeometry(0.34, 1), moss, Math.sin(i * 1.9) * 0.8, Math.cos(i * 2.7) * 0.7, Math.sin(i * 3.3 + 1) * 0.7);
    m.scale.set(1, 0.5, 1);
    m.lookAt(0, 0, 0);
  }
  wrap.userData.reset = () => {
    spin.rotation.set(0, 0, 0);
  };
  return wrap;
}
