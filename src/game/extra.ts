import * as THREE from "three";
import { LANE_W } from "./models";

/** extra obstacle models: rolling barrel, crossing gate, rail trolley */
const std = (c: number, rough = 0.6, metal = 0.2, e = 0, ei = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal, emissive: e, emissiveIntensity: ei });
const add = (p: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
  const me = new THREE.Mesh(g, m);
  me.position.set(x, y, z);
  me.castShadow = true;
  me.receiveShadow = true;
  p.add(me);
  return me;
};

export function makeBarrel(): THREE.Group {
  const g = new THREE.Group();
  const spin = new THREE.Group();
  spin.name = "spin";
  spin.position.y = 0.55;
  g.add(spin);
  const body = std(0xc2561f, 0.55, 0.35);
  const band = std(0x2b2f38, 0.4, 0.8);
  const b = add(spin, new THREE.CylinderGeometry(0.5, 0.5, 1.0, 20), body);
  b.rotation.z = Math.PI / 2;
  for (const x of [-0.34, 0, 0.34]) {
    const r = add(spin, new THREE.CylinderGeometry(0.515, 0.515, 0.07, 20), band, x, 0, 0);
    r.rotation.z = Math.PI / 2;
  }
  // hazard stripe so the spin is readable
  const stripe = add(spin, new THREE.BoxGeometry(1.02, 0.12, 0.12), std(0xffd23b, 0.5, 0, 0xffb000, 0.5), 0, 0.46, 0);
  stripe.rotation.x = 0;
  g.rotation.y = Math.PI / 2;
  const wrap = new THREE.Group();
  wrap.add(g);
  g.rotation.y = 0;
  spin.rotation.y = Math.PI / 2; // barrel axis along X (rolls along Z)
  return wrap;
}

export function makeSweeper(): THREE.Group {
  const g = new THREE.Group();
  const frame = std(0xe6b422, 0.5, 0.4);
  const dark = std(0x23262e, 0.5, 0.6);
  add(g, new THREE.BoxGeometry(1.7, 0.22, 2.6), frame, 0, 0.42, 0);
  add(g, new THREE.BoxGeometry(1.5, 0.45, 1.0), std(0x2f6fd6, 0.5, 0.3), 0, 0.78, 0.5);
  add(g, new THREE.BoxGeometry(1.1, 0.04, 0.7), std(0x9fd8ff, 0.1, 0.3, 0x35e0ff, 0.25), 0, 1.02, 0.5);
  for (const sx of [-0.7, 0.7]) for (const sz of [-1.0, 1.0]) {
    const w = add(g, new THREE.CylinderGeometry(0.22, 0.22, 0.12, 14), dark, sx, 0.22, sz);
    w.rotation.z = Math.PI / 2;
  }
  // rotating beacon
  const beacon = add(g, new THREE.SphereGeometry(0.12, 12, 8), std(0xff7a00, 0.3, 0, 0xff6a00, 2.2), 0, 1.12, -0.4);
  beacon.name = "beacon";
  // warning chevrons
  for (const sx of [-0.55, 0, 0.55]) add(g, new THREE.BoxGeometry(0.3, 0.12, 0.02), dark, sx, 0.5, -1.31);
  return g;
}

export function makeGate(): THREE.Group {
  const g = new THREE.Group();
  const post = std(0xeeeeee, 0.5, 0.2);
  add(g, new THREE.CylinderGeometry(0.12, 0.14, 1.9, 12), post, -LANE_W * 0.46, 0.95, 0);
  add(g, new THREE.CylinderGeometry(0.12, 0.14, 1.9, 12), post, LANE_W * 0.46, 0.95, 0);
  const arm = new THREE.Group();
  arm.name = "arm";
  arm.position.set(-LANE_W * 0.46, 0.8, 0);
  g.add(arm);
  const stripeA = std(0xf4f4f4, 0.5, 0.1);
  const stripeB = std(0xd8202a, 0.5, 0.1);
  const n = 8;
  const L = LANE_W * 0.92;
  for (let i = 0; i < n; i++) add(arm, new THREE.BoxGeometry(L / n, 0.14, 0.14), i % 2 ? stripeA : stripeB, (i + 0.5) * (L / n), 0, 0);
  for (const s of [-1, 1]) {
    const lamp = add(g, new THREE.SphereGeometry(0.13, 12, 8), std(0xff2a2a, 0.3, 0, 0xff2020, 0), s * LANE_W * 0.46, 1.98, 0);
    lamp.name = "lamp";
  }
  return g;
}
