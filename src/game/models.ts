import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import * as TX from "./textures";
import { addAccessories, type BodyDef, type SkinDef } from "./characters";
import { makeHoverboard, makeParachute } from "./props";
import { avatarsReady, buildAvatarRunner, driveAvatar, type AvatarRig } from "./avatars";

export const LANE_W = 2.6;
export const CHUNK_LEN = 40;
export const TRAIN_TOP = 3.3;
export const RAMP_LEN = 8;
export const CAR_LEN = 10;

// ============================================================================
// Runner (procedural articulated character)
// ============================================================================
export { SKINS, GUARD_SKIN, type SkinDef } from "./characters";

export interface ChaserGear {
  baton: THREE.Group;
  drone: THREE.Group;
  beacon: THREE.Mesh;
  beaconMat: THREE.MeshBasicMaterial;
  droneEye: THREE.Mesh;
}

export interface Runner {
  root: THREE.Group;
  pivot: THREE.Group;
  rig: THREE.Group;
  torso: THREE.Mesh;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  foreL: THREE.Group;
  foreR: THREE.Group;
  handL?: THREE.Group;
  handR?: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  shinL: THREE.Group;
  shinR: THREE.Group;
  jet: THREE.Group;
  flames: THREE.Mesh[];
  parts: THREE.Mesh[];
  flutter: THREE.Object3D[];
  board: THREE.Group;
  chute: THREE.Group;
  avatar?: AvatarRig;
  chaser?: ChaserGear;
}

let clothTex: THREE.Texture | null = null;

function capsule(r: number, len: number, mat: THREE.Material, hang = true) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 14), mat);
  if (hang) m.position.y = -(len / 2 + r);
  m.castShadow = true;
  return m;
}

export function buildRunner(def: SkinDef): Runner {
  if (avatarsReady()) {
    try {
      return buildAvatarRunner(def, def.model ?? "male");
    } catch (e) {
      console.warn("avatar build failed, using procedural runner", e);
    }
  }
  return buildProceduralRunner(def);
}

/** Upgraded pursuer character with glowing stun-baton, shoulder strobe beacon, and hovering cyber-hound drone */
export function buildChaser(def: SkinDef): Runner {
  const r = buildRunner(def);
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x171822, metalness: 0.9, roughness: 0.25 });
  const armor = new THREE.MeshStandardMaterial({ color: 0x2c1b4d, metalness: 0.75, roughness: 0.35 });
  const plasma = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 0.4, 1.4), toneMapped: false });
  const glow = TX.makeGlow();

  // 1. Plasma Stun-Baton mounted in right hand
  const baton = new THREE.Group();
  const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.28, 10), darkMetal);
  hilt.rotation.x = Math.PI / 2;
  baton.add(hilt);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, 0.04), armor);
  guard.position.set(0, 0, -0.14);
  baton.add(guard);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.62, 10), plasma);
  rod.rotation.x = Math.PI / 2;
  rod.position.set(0, 0, -0.45);
  baton.add(rod);
  const bGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glow, color: 0xff3088, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  );
  bGlow.scale.set(0.85, 0.85, 1);
  bGlow.position.set(0, 0, -0.68);
  baton.add(bGlow);
  if (r.avatar?.handRMount) {
    baton.position.set(0, -0.04, -0.05);
    r.avatar.handRMount.add(baton);
  } else if (r.handR) {
    baton.position.set(0, -0.04, -0.05);
    r.handR.add(baton);
  }

  // 2. Shoulder tactical strobe beacon
  const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.2, 0.5), toneMapped: false });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), beaconMat);
  const bParent = r.avatar?.torsoMount ?? r.rig;
  beacon.position.set(-0.27, 1.54, -0.02);
  bParent.add(beacon);
  const bSpr = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glow, color: 0xff3068, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  );
  bSpr.scale.set(0.95, 0.95, 1);
  beacon.add(bSpr);

  // 3. Hovering Cyber-Hound Enforcer Drone companion
  const drone = new THREE.Group();
  drone.position.set(-0.92, 0.76, -0.2);
  r.root.add(drone);
  const dBody = new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.24, 0.68, 2, 0.05), darkMetal);
  dBody.castShadow = true;
  drone.add(dBody);
  const dHead = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.2, 0.34, 2, 0.04), armor);
  dHead.position.set(0, 0.14, -0.34);
  dHead.rotation.x = 0.22;
  drone.add(dHead);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.16, 4), armor);
    ear.position.set(s * 0.11, 0.29, -0.28);
    ear.rotation.z = -s * 0.2;
    drone.add(ear);
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.08, 0.22, 10), darkMetal);
    pod.position.set(s * 0.26, -0.04, 0.05);
    drone.add(pod);
    const thr = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glow, color: 0xb06aff, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
    );
    thr.scale.set(0.55, 0.55, 1);
    thr.position.set(s * 0.26, -0.18, 0.05);
    drone.add(thr);
  }
  const droneEye = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.04), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 0.2, 0.3), toneMapped: false }));
  droneEye.position.set(0, 0.15, -0.52);
  drone.add(droneEye);

  r.chaser = { baton, drone, beacon, beaconMat, droneEye };
  return r;
}

function buildProceduralRunner(def: SkinDef): Runner {
  if (!clothTex) clothTex = TX.makeCloth();
  const cloth = (c: number, rough = 0.82) =>
    new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: 0.02, bumpMap: clothTex!, bumpScale: 0.6 });
  const hoodie = cloth(def.hoodie);
  const pants = cloth(def.pants, 0.78);
  const skin = new THREE.MeshStandardMaterial({ color: def.skin, roughness: 0.55, metalness: 0 });
  const capMat = cloth(def.cap, 0.7);
  const shoeMat = new THREE.MeshStandardMaterial({ color: def.shoes, roughness: 0.45, metalness: 0.05 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 });
  const accent = new THREE.MeshStandardMaterial({ color: def.accent, roughness: 0.4, metalness: 0.2, emissive: def.accent, emissiveIntensity: 0.25 });
  const pack = cloth(def.pack, 0.6);
  const parts: THREE.Mesh[] = [];
  const reg = (m: THREE.Mesh) => {
    parts.push(m);
    return m;
  };

  const root = new THREE.Group();
  const pivot = new THREE.Group();
  pivot.position.y = 0.7;
  root.add(pivot);
  const rig = new THREE.Group();
  rig.position.y = -0.7;
  pivot.add(rig);

  // pelvis
  const pelvis = reg(new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14), pants));
  {
    const shp = (def.body ?? {}) as BodyDef;
    pelvis.scale.set(1.15 * (shp.hips ?? 1), 0.8, 0.9 * (1 + ((shp.waist ?? 1) - 1) * 0.5));
  }
  pelvis.position.y = 0.93;
  pelvis.castShadow = true;
  rig.add(pelvis);

  // torso
  const torso = reg(new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.26, 8, 16), hoodie));
  {
    const shp = (def.body ?? {}) as BodyDef;
    torso.scale.set(1.18 * (shp.chest ?? 1), 1, 0.78 * (shp.waist ?? 1));
  }
  torso.position.y = 1.2;
  torso.castShadow = true;
  rig.add(torso);
  // hoodie pocket stripe / hem
  const hem = reg(new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.022, 8, 24), accent));
  hem.rotation.x = Math.PI / 2;
  hem.scale.set(1.18, 0.78, 1);
  hem.position.y = 0.9;
  rig.add(hem);
  // hood
  const hood = reg(new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12), hoodie));
  hood.position.set(0, 1.46, 0.1);
  hood.scale.set(1.3, 0.85, 0.8);
  rig.add(hood);

  // backpack
  const bp = reg(new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.42, 0.17, 3, 0.05), pack));
  bp.position.set(0, 1.22, 0.2);
  bp.castShadow = true;
  rig.add(bp);
  const bpStrip = reg(new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.05, 0.04, 2, 0.015), accent));
  bpStrip.position.set(0, 1.28, 0.295);
  rig.add(bpStrip);

  // head
  const head = new THREE.Group();
  head.position.set(0, 1.56, 0);
  rig.add(head);
  const skull = reg(new THREE.Mesh(new THREE.SphereGeometry(0.14, 24, 18), skin));
  skull.scale.set(0.98, 1.08, 1);
  skull.castShadow = true;
  head.add(skull);
  const cap = reg(new THREE.Mesh(new THREE.SphereGeometry(0.153, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), capMat));
  cap.position.y = 0.02;
  cap.scale.set(1, 1.0, 1.05);
  cap.castShadow = true;
  head.add(cap);
  const brim = reg(new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.018, 0.14, 2, 0.008), capMat));
  brim.position.set(0, 0.035, -0.165);
  brim.rotation.x = 0.15;
  head.add(brim);
  const logo = reg(new THREE.Mesh(new THREE.CircleGeometry(0.03, 14), accent));
  logo.position.set(0, 0.085, -0.15);
  logo.rotation.x = -0.35;
  head.add(logo);
  const eyeList: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const eye = reg(new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff })));
    eye.position.set(s * 0.05, -0.005, -0.127);
    head.add(eye);
    eyeList.push(eye);
    const pupil = reg(new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), new THREE.MeshBasicMaterial({ color: 0x111111 })));
    pupil.position.set(s * 0.05, -0.005, -0.145);
    head.add(pupil);
    eyeList.push(pupil);
    const ear = reg(new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), skin));
    ear.position.set(s * 0.138, -0.005, 0.01);
    ear.scale.set(0.5, 1, 0.8);
    head.add(ear);
    // headphone cups
    const cup = reg(new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.035, 16), accent));
    cup.rotation.z = Math.PI / 2;
    cup.position.set(s * 0.152, -0.005, 0.01);
    head.add(cup);
  }
  const band = reg(new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.011, 8, 24, Math.PI), accent));
  band.rotation.z = 0;
  band.position.set(0, 0.01, 0.02);
  band.rotation.y = Math.PI / 2;
  band.visible = false;
  head.add(band);

  // arms
  const mkArm = (s: number) => {
    const sh = new THREE.Group();
    sh.position.set(s * 0.26, 1.4, 0);
    rig.add(sh);
    const sj = reg(new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 10), hoodie));
    sh.add(sj);
    sh.add(reg(capsule(0.055, 0.2, hoodie)));
    const elbow = new THREE.Group();
    elbow.position.y = -0.3;
    sh.add(elbow);
    const ej = reg(new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), hoodie));
    elbow.add(ej);
    elbow.add(reg(capsule(0.048, 0.17, hoodie)));
    const cuff = reg(new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 12), accent));
    cuff.position.y = -0.25;
    elbow.add(cuff);
    const handGrp = new THREE.Group();
    handGrp.position.y = -0.27;
    elbow.add(handGrp);
    const hand = reg(new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), skin));
    hand.position.y = -0.04;
    hand.castShadow = true;
    handGrp.add(hand);
    return { sh, elbow, hand: handGrp };
  };
  const aL = mkArm(-1);
  const aR = mkArm(1);

  // legs
  const mkLeg = (s: number) => {
    const hip = new THREE.Group();
    hip.position.set(s * 0.1, 0.93, 0);
    rig.add(hip);
    hip.add(reg(capsule(0.087, 0.28, pants)));
    const knee = new THREE.Group();
    knee.position.y = -0.4;
    hip.add(knee);
    knee.add(reg(new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), pants)));
    knee.add(reg(capsule(0.07, 0.28, pants)));
    const shoe = reg(new THREE.Mesh(new RoundedBoxGeometry(0.13, 0.11, 0.3, 3, 0.04), shoeMat));
    shoe.position.set(0, -0.43, -0.045);
    shoe.castShadow = true;
    knee.add(shoe);
    const sole = reg(new THREE.Mesh(new RoundedBoxGeometry(0.14, 0.035, 0.31, 2, 0.015), soleMat));
    sole.position.set(0, -0.488, -0.045);
    knee.add(sole);
    const lace = reg(new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.02, 0.1, 2, 0.008), accent));
    lace.position.set(0, -0.375, -0.07);
    knee.add(lace);
    return { hip, knee };
  };
  const lL = mkLeg(-1);
  const lR = mkLeg(1);

  // jetpack
  const jet = new THREE.Group();
  jet.position.set(0, 1.25, 0.31);
  jet.visible = false;
  rig.add(jet);
  const jetMat = new THREE.MeshStandardMaterial({ color: 0xdfe5ee, roughness: 0.25, metalness: 0.9 });
  const flameMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(3.0, 1.5, 0.4),
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const flames: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.34, 6, 14), jetMat);
    tank.position.set(s * 0.1, 0, 0);
    tank.castShadow = true;
    jet.add(tank);
    const band2 = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.05, 14), accent);
    band2.position.set(s * 0.1, 0.08, 0);
    jet.add(band2);
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.085, 0.1, 14), new THREE.MeshStandardMaterial({ color: 0x2a2c32, metalness: 0.8, roughness: 0.4 }));
    nozzle.position.set(s * 0.1, -0.27, 0);
    jet.add(nozzle);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.7, 12, 1, true), flameMat);
    flame.rotation.x = Math.PI;
    flame.position.set(s * 0.1, -0.65, 0);
    jet.add(flame);
    flames.push(flame);
    const core = new THREE.Mesh(
      new THREE.ConeGeometry(0.045, 0.45, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.4, 2.4), transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
    );
    core.rotation.x = Math.PI;
    core.position.set(s * 0.1, -0.52, 0);
    jet.add(core);
    flames.push(core);
  }

  // ---- outfit accessories, vehicles, material styles
  const flutter: THREE.Object3D[] = [];
  addAccessories(def, {
    head,
    rig,
    skull,
    hidden: [cap, brim, logo],
    eyes: eyeList,
    accent,
    hoodie,
    capMat,
    clothFn: cloth,
    reg,
    flutter,
  });
  if (def.metal) {
    for (const m of [hoodie, pants, pack]) {
      m.metalness = 0.85;
      m.roughness = 0.3;
      m.bumpScale = 0;
    }
  }
  if (def.ghost) {
    for (const p of parts) {
      const mats = Array.isArray(p.material) ? p.material : [p.material];
      for (const m of mats) {
        const mm = m as THREE.MeshStandardMaterial;
        if (!mm.isMeshStandardMaterial) continue;
        mm.transparent = true;
        mm.opacity = 0.72;
        mm.emissive.copy(mm.color).multiplyScalar(0.55);
        mm.emissiveIntensity = 0.9;
      }
    }
  }
  const board = makeHoverboard();
  root.add(board);
  const chute = makeParachute();
  root.add(chute);

  return {
    root,
    pivot,
    rig,
    torso,
    head,
    armL: aL.sh,
    armR: aR.sh,
    foreL: aL.elbow,
    foreR: aR.elbow,
    handL: aL.hand,
    handR: aR.hand,
    legL: lL.hip,
    legR: lR.hip,
    shinL: lL.knee,
    shinR: lR.knee,
    jet,
    flames,
    parts,
    flutter,
    board,
    chute,
  };
}

export type PoseMode = "run" | "idle" | "jump" | "roll" | "stumble" | "fall" | "fly" | "surf" | "dive" | "chute" | "showcase" | "chase" | "catch" | "caught";

export interface Pose {
  mode: PoseMode;
  t: number; // time (s)
  phase: number; // run cycle phase
  prog: number; // roll progress / fall progress 0..1
  tilt: number; // lane change tilt -1..1
  vy: number;
  speed?: number;
  /** hoverboard trick progress 0..1 (flip while airborne) */
  flip?: number;
  /** seconds airborne */
  air?: number;
}

export function poseRunner(r: Runner, p: Pose) {
  // reset
  r.pivot.rotation.set(0, 0, 0);
  r.rig.rotation.set(0, 0, 0);
  r.rig.position.set(0, -0.7, 0);
  r.torso.rotation.set(0, 0, 0);
  r.head.rotation.set(0, 0, 0);
  r.armL.rotation.order = "XYZ";
  r.armR.rotation.order = "XYZ";
  r.foreL.rotation.order = "XYZ";
  r.foreR.rotation.order = "XYZ";
  r.armL.rotation.set(0, 0, 0);
  r.armR.rotation.set(0, 0, 0);
  r.legL.rotation.set(0, 0, 0);
  r.legR.rotation.set(0, 0, 0);
  r.shinL.rotation.set(0, 0, 0);
  r.shinR.rotation.set(0, 0, 0);
  r.foreL.rotation.set(0, 0, 0);
  r.foreR.rotation.set(0, 0, 0);
  if (r.handL) {
    r.handL.rotation.order = "XYZ";
    r.handL.rotation.set(0, 0, 0);
  }
  if (r.handR) {
    r.handR.rotation.order = "XYZ";
    r.handR.rotation.set(0, 0, 0);
  }
  r.torso.scale.y = 1;

  const set = (a: number, aR: number, fL: number, fR: number, lL: number, lR: number, kL: number, kR: number) => {
    r.armL.rotation.x = a;
    r.armR.rotation.x = aR;
    r.foreL.rotation.x = fL;
    r.foreR.rotation.x = fR;
    r.legL.rotation.x = lL;
    r.legR.rotation.x = lR;
    r.shinL.rotation.x = kL;
    r.shinR.rotation.x = kR;
  };

  switch (p.mode) {
    case "run": {
      const ph = p.phase;
      const a = Math.sin(ph);
      const c = Math.cos(ph);
      set(
        -a * 1.05,
        a * 1.05,
        1.25 + Math.max(0, a) * 0.5,
        1.25 + Math.max(0, -a) * 0.5,
        a * 0.95,
        -a * 0.95,
        -(0.3 + 0.95 * Math.max(0, c)),
        -(0.3 + 0.95 * Math.max(0, -c))
      );
      r.rig.position.y = -0.7 + Math.abs(Math.sin(ph)) * 0.07 - 0.02;
      r.rig.rotation.x = -0.2;
      r.torso.rotation.y = a * 0.2;
      r.head.rotation.y = -a * 0.1;
      r.head.rotation.x = 0.12;
      r.rig.rotation.z = -p.tilt * 0.22;
      r.armL.rotation.z = -0.14;
      r.armR.rotation.z = 0.14;
      break;
    }
    case "idle": {
      const b = Math.sin(p.t * 2.2);
      set(0.12 + b * 0.04, 0.12 - b * 0.04, 0.35, 0.35, 0.04, -0.04, -0.06, -0.12);
      r.armL.rotation.z = -0.16;
      r.armR.rotation.z = 0.16;
      r.torso.scale.y = 1 + b * 0.012;
      r.head.rotation.y = Math.sin(p.t * 0.8) * 0.35;
      r.head.rotation.x = Math.sin(p.t * 1.1) * 0.05;
      r.rig.position.y = -0.7 + b * 0.006;
      r.torso.rotation.y = Math.sin(p.t * 0.8) * 0.06;
      break;
    }
    case "jump": {
      const rise = p.vy > 0;
      set(rise ? -0.7 : -1.3, rise ? 1.15 : 0.85, 0.9, 0.55, rise ? 1.0 : 0.7, rise ? -0.5 : -0.2, rise ? -1.3 : -0.9, rise ? -0.9 : -0.4);
      r.armL.rotation.z = rise ? -0.45 : -0.8;
      r.armR.rotation.z = rise ? 0.45 : 0.8;
      r.rig.rotation.x = rise ? -0.15 : -0.05;
      r.rig.rotation.z = -p.tilt * 0.2;
      r.head.rotation.x = 0.1;
      break;
    }
    case "roll": {
      const ang = -p.prog * Math.PI * 2;
      r.pivot.rotation.x = ang;
      set(1.1, 1.1, 1.9, 1.9, 1.7, 1.7, -2.3, -2.3);
      r.armL.rotation.z = -0.14;
      r.armR.rotation.z = 0.14;
      r.rig.rotation.x = -0.5;
      r.head.rotation.x = 0.5;
      r.rig.position.y = -0.7 - 0.12;
      break;
    }
    case "stumble": {
      const w = Math.sin(p.t * 22);
      set(w * 1.3 + 0.6, -w * 1.3 + 0.6, 0.9, 0.9, w * 0.8, -w * 0.8, -(0.5 + Math.max(0, w) * 0.6), -(0.5 + Math.max(0, -w) * 0.6));
      r.armL.rotation.z = -0.25;
      r.armR.rotation.z = 0.25;
      r.rig.rotation.x = -0.55;
      r.pivot.rotation.z = Math.sin(p.t * 17) * 0.12;
      r.head.rotation.x = 0.35;
      r.rig.position.y = -0.7 - 0.05;
      break;
    }
    case "fall": {
      const k = Math.min(1, p.prog);
      r.pivot.rotation.x = -k * 1.5;
      set(-1.2, -0.9, 0.6, 0.4, 0.3, -0.5, -0.4, -0.2);
      r.armL.rotation.z = -0.9 * k - 0.15;
      r.armR.rotation.z = 0.9 * k + 0.15;
      r.head.rotation.x = 0.4;
      break;
    }
    case "surf": {
      // stylish carving stance: knees bent, torso twisting into the turn, arms balancing, tuck in the air
      const sway = Math.sin(p.t * 2.3);
      const sw2 = Math.sin(p.t * 3.4 + 1.2);
      const air = (p.air ?? 0) > 0 ? 1 : 0;
      const tuck = air ? 0.35 : 0;
      set(-0.45 + sway * 0.12 - air * 0.5, -0.25 - sway * 0.12 + air * 0.4, 0.65, 0.55, -0.7 - tuck + sw2 * 0.04, -0.22 - tuck * 0.6, -1.0 - tuck, -0.62 - tuck * 0.7);
      r.armL.rotation.z = -(1.0 + Math.max(0, p.tilt) * 0.55 + air * 0.35);
      r.armR.rotation.z = 1.0 + Math.max(0, -p.tilt) * 0.55 + air * 0.35;
      r.rig.rotation.x = -0.3 - air * 0.08;
      r.rig.rotation.z = -p.tilt * 0.5 + sway * 0.03;
      r.pivot.rotation.z = p.tilt * 0.2;
      r.torso.rotation.y = p.tilt * 0.55 + sway * 0.07;
      r.head.rotation.y = -p.tilt * 0.35;
      r.head.rotation.x = 0.2;
      r.rig.position.y = -0.7 - 0.12 - Math.abs(sway) * 0.02 - air * 0.05;
      break;
    }
    case "dive": {
      const fl = Math.sin(p.t * 24) * 0.05;
      r.pivot.rotation.x = -1.42 + p.tilt * 0.0;
      set(-0.2, -0.2, 0.15, 0.15, 0.25 + fl, 0.1 - fl, -0.25, -0.2);
      r.armL.rotation.z = -(1.25 + fl * 2);
      r.armR.rotation.z = 1.25 + fl * 2;
      r.legL.rotation.z = -0.22;
      r.legR.rotation.z = 0.22;
      r.head.rotation.x = -0.9;
      r.rig.rotation.z = -p.tilt * 0.4;
      break;
    }
    case "chute": {
      const sw = Math.sin(p.t * 2.4);
      set(-2.85, -2.85, 0.1, 0.1, 0.35 + sw * 0.12, -0.1 - sw * 0.12, -0.45, -0.25);
      r.armL.rotation.z = 0.28;
      r.armR.rotation.z = -0.28;
      r.rig.rotation.z = -p.tilt * 0.3 + sw * 0.04;
      r.head.rotation.x = -0.15;
      break;
    }
    case "showcase": {
      // Friendly greeting loop using anatomical shoulder external rotation ("ZXY") + elbow hinge (foreR.x)
      // + subtle wrist wave (handR.x) so both arms stay clear of torso/accessories from any rotation angle.
      const CYC = 9;
      const c = p.t % CYC;
      const ss = (a: number, b: number, x: number) => {
        const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
        return k * k * (3 - 2 * k);
      };
      const up = ss(0.2, 1.15, c) * (1 - ss(6.2, 7.35, c)); // 0 = rested, 1 = raised
      const b = Math.sin(p.t * 2.2);
      const sway = Math.sin(p.t * 1.1);
      const wv = Math.sin((c - 1.1) * 5.6) * ss(1.1, 1.65, c) * (1 - ss(5.7, 6.35, c));
      // relaxed stance & free left arm clearing wide torsos / pauldrons
      set(0.08 + b * 0.04, 0.08 + 0.22 * up, 0.26 + b * 0.04, 0.24 * (1 - up) + (1.58 + wv * 0.26) * up, 0.04, -0.04, -0.06, -0.12);
      r.armL.rotation.z = -0.18 - sway * 0.025;
      r.armL.rotation.y = sway * 0.04;
      // waving right arm: external shoulder rotation turns palm toward front (-Z), abducts outward (+X)
      r.armR.rotation.order = "ZXY";
      r.armR.rotation.y = -1.35 * up;
      r.armR.rotation.z = 0.18 + 1.06 * up + wv * 0.035;
      if (r.handR) r.handR.rotation.x = wv * 0.18 * up;
      r.torso.scale.y = 1 + b * 0.012;
      r.torso.rotation.z = -0.03 * up;
      r.torso.rotation.y = -0.06 * up;
      r.head.rotation.y = Math.sin(p.t * 0.8) * 0.14 - 0.08 * up;
      r.head.rotation.z = 0.04 * up;
      r.rig.position.y = -0.7 + b * 0.006;
      break;
    }
    case "fly": {
      const fl = Math.sin(p.t * 14) * 0.06;
      set(-0.4, -0.4, 0.2, 0.2, -0.25 + fl, -0.4 - fl, -0.25, -0.15);
      r.armL.rotation.z = -0.35;
      r.armR.rotation.z = 0.35;
      r.rig.rotation.x = -0.85;
      r.head.rotation.x = 0.75;
      r.rig.rotation.z = -p.tilt * 0.3;
      r.rig.position.y = -0.7 + 0.1;
      break;
    }
    case "chase": {
      const ph = p.phase;
      const a = Math.sin(ph);
      const c = Math.cos(ph);
      // aggressive reaching pursuit sprint (left arm reaches forward, right arm grips plasma baton)
      set(
        -0.55 - a * 0.85,
        -0.35 + a * 0.9,
        1.05 + Math.max(0, a) * 0.4,
        1.15 + Math.max(0, -a) * 0.4,
        a * 1.05,
        -a * 1.05,
        -(0.32 + 0.98 * Math.max(0, c)),
        -(0.32 + 0.98 * Math.max(0, -c))
      );
      r.rig.position.y = -0.7 + Math.abs(Math.sin(ph)) * 0.08 - 0.02;
      r.rig.rotation.x = -0.28;
      r.torso.rotation.y = a * 0.22;
      r.head.rotation.x = 0.18;
      r.rig.rotation.z = -p.tilt * 0.24;
      r.armL.rotation.z = -0.12;
      r.armR.rotation.z = 0.22;
      break;
    }
    case "catch": {
      // chaser lunges forward, plants feet, grabs runner's shoulder & raises stun baton
      const k = Math.min(1, Math.max(0, p.prog));
      const lunge = Math.min(1, k / 0.32);
      const slam = Math.max(0, (k - 0.32) / 0.68);
      const e = slam * slam * (3 - 2 * slam);
      set(
        -1.25 * lunge - 0.08 * e,
        -1.95 * lunge + 0.55 * e,
        0.55 * lunge + 0.2 * e,
        0.95 * lunge - 0.15 * e,
        0.48 * lunge,
        -0.52 * lunge,
        -0.82 * lunge,
        -0.32 * lunge
      );
      r.armL.rotation.z = 0.14 * e;
      r.armR.rotation.z = 0.38 * lunge;
      r.rig.rotation.x = -0.42 * (1 - 0.55 * e);
      r.torso.rotation.y = -0.34 * e;
      r.head.rotation.x = 0.12;
      r.head.rotation.y = 0.15 * e;
      r.rig.position.y = -0.7 - 0.08 * e;
      break;
    }
    case "caught": {
      // runner jolts backward, twists to look over shoulder at the Warden, arms flailing defensively
      const k = Math.min(1, Math.max(0, p.prog));
      const e = k * k * (3 - 2 * k);
      const sq = Math.sin(p.t * 28) * 0.08 * e;
      set(
        -0.95 * e + sq,
        -1.15 * e - sq,
        1.15 * e,
        1.2 * e,
        0.42 * e,
        -0.25 * e,
        -1.05 * e,
        -0.62 * e
      );
      r.armL.rotation.z = -0.72 * e;
      r.armR.rotation.z = 0.72 * e;
      r.pivot.rotation.y = 0.72 * e;
      r.rig.rotation.x = 0.22 * e;
      r.torso.rotation.y = 0.22 * e + sq;
      r.head.rotation.y = 0.45 * e;
      r.head.rotation.x = -0.18 * e;
      r.rig.position.y = -0.7 - 0.14 * e;
      break;
    }
  }

  if (r.avatar) driveAvatar(r);

  if (r.chaser) {
    const ch = r.chaser;
    const strobe = Math.floor(p.t * 14) % 2 === 0;
    ch.beaconMat.color.setRGB(strobe ? 3.6 : 0.4, 0.25, strobe ? 0.5 : 3.4);
    if (p.mode === "catch") {
      const k = Math.min(1, Math.max(0, p.prog));
      ch.drone.position.set(-0.92 + k * 0.32, 0.85 + Math.sin(p.t * 10) * 0.06, -0.2 - k * 1.15);
      ch.drone.rotation.set(0.28, -0.35 * k, 0.15);
    } else {
      ch.drone.position.set(-0.92, 0.76 + Math.sin(p.t * 7) * 0.08, -0.2 + Math.cos(p.t * 5) * 0.12);
      ch.drone.rotation.set(0.18, 0, Math.sin(p.t * 4) * 0.1);
    }
  }

  // cloth / plume flutter
  if (r.flutter.length) {
    const sp = Math.min(1, (p.speed ?? 0) / 30);
    const fly = p.mode === "fly" || p.mode === "dive" ? 0.7 : 0;
    r.flutter.forEach((o, i) => {
      const kind = o.userData?.flutterKind;
      const osc = Math.sin(p.t * (8 + i * 1.7) + i);
      if (kind === "plume") {
        o.rotation.x = 0.06 + sp * 0.25 + fly * 0.4 + osc * 0.04;
      } else if (kind === "tail") {
        o.rotation.y = Math.sin(p.t * (3.5 + sp * 4.5) + i) * 0.22;
        o.rotation.x = -0.04 + sp * 0.22 + fly * 0.3;
      } else {
        // hanging cape / scarf / ninja headband tails point -Y, so negative X tilts backward (+Z)
        o.rotation.x = -(0.12 + sp * 0.55 + fly + osc * (0.05 + sp * 0.12));
      }
    });
  }

  // flames flicker
  if (r.jet.visible) {
    const f = 0.85 + Math.sin(p.t * 60) * 0.12 + Math.random() * 0.12;
    r.flames.forEach((m, i) => {
      m.scale.set(1 + Math.random() * 0.2, f * (i % 2 ? 1.1 : 1), 1 + Math.random() * 0.2);
    });
  }
}

// ============================================================================
// World assets
// ============================================================================
type Rand = () => number;

const _geoCache = new Map<string, THREE.BufferGeometry>();

/** BoxGeometry with metric UVs (tu/tv metres per texture tile). */
function boxGeo(w: number, h: number, d: number, tu: number, tv: number) {
  const key = `b${w}|${h}|${d}|${tu}|${tv}`;
  let g = _geoCache.get(key);
  if (g) return g;
  g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const dims: Array<[number, number]> = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let i = 0; i < uv.count; i++) {
    const f = Math.floor(i / 4);
    uv.setXY(i, (uv.getX(i) * dims[f][0]) / tu, (uv.getY(i) * dims[f][1]) / tv);
  }
  _geoCache.set(key, g);
  return g;
}

function lightMatHDR(r: number, g: number, b: number, opacity = 1) {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), toneMapped: false, transparent: opacity < 1, opacity });
}

export interface ObstacleModel {
  group: THREE.Group;
}

export class Assets {
  gravel = TX.makeGravel();
  concrete = TX.makeConcrete(5);
  concreteDark = TX.makeConcrete(8, "#6c6963");
  platformTexR = TX.makePlatformTop();
  platformTexL: THREE.Texture;
  hazard = TX.makeHazard();
  hazardRamp = TX.makeHazard("#d9ac22", "#1c1c20");
  redWhite = TX.makeRedWhite();
  glowTex = TX.makeGlow();
  walls: THREE.Texture[] = [TX.makeGraffitiWall(101), TX.makeGraffitiWall(202, "#7d8088"), TX.makeGraffitiWall(303, "#8e7f72")];
  facades: THREE.MeshStandardMaterial[] = [];
  billboardMats: THREE.MeshStandardMaterial[] = [];
  icons: Record<TX.PowerKind, THREE.Texture>;

  // dynamic emissive scalars (time of day)
  lampMat = lightMatHDR(2.8, 2.1, 1.2);
  glowMat: THREE.SpriteMaterial;
  amberMat = lightMatHDR(3.2, 1.6, 0.2);
  redLampMat = lightMatHDR(3.0, 0.2, 0.15);
  greenLampMat = lightMatHDR(0.3, 2.6, 0.5);

  matGround: THREE.MeshStandardMaterial;
  matBallast: THREE.MeshStandardMaterial;
  matSleeper = new THREE.MeshStandardMaterial({ color: 0x3b2c21, roughness: 0.92 });
  matRail = new THREE.MeshStandardMaterial({ color: 0xc4c9d2, metalness: 0.95, roughness: 0.25 });
  matConcrete: THREE.MeshStandardMaterial;
  matConcreteDark: THREE.MeshStandardMaterial;
  matSteel = new THREE.MeshStandardMaterial({ color: 0x4a4f58, metalness: 0.85, roughness: 0.38 });
  matDarkMetal = new THREE.MeshStandardMaterial({ color: 0x1d1f24, metalness: 0.7, roughness: 0.5 });
  matRoofTop = new THREE.MeshStandardMaterial({ color: 0x777b82, metalness: 0.6, roughness: 0.55 });
  matPlatL: THREE.MeshStandardMaterial;
  matPlatR: THREE.MeshStandardMaterial;
  matHazard = new THREE.MeshStandardMaterial({ map: this.hazard, roughness: 0.55, metalness: 0.2 });
  matRedWhite = new THREE.MeshStandardMaterial({ map: this.redWhite, roughness: 0.4, metalness: 0.1 });
  matRoofRoof = new THREE.MeshStandardMaterial({ color: 0x3b3e44, roughness: 0.9 });

  private trainMats = new Map<string, THREE.Material[]>();
  private trainGeos = new Map<number, { body: THREE.BufferGeometry; chassis: THREE.BufferGeometry; roof: THREE.BufferGeometry }>();
  private trainLights: THREE.Material;
  private trainLightsDim: THREE.Material;
  private trainTail: THREE.Material;
  private trackTemplate: THREE.Group | null = null;
  private lampGeo: THREE.BufferGeometry;

  coinGeo: THREE.BufferGeometry;
  coinMat: THREE.MeshStandardMaterial;

  constructor() {
    this.platformTexL = this.platformTexR.clone();
    this.platformTexL.repeat.x = -1;
    this.platformTexL.offset.x = 1;
    this.platformTexL.needsUpdate = true;
    this.matPlatL = new THREE.MeshStandardMaterial({ map: this.platformTexL, roughness: 0.85 });
    this.matPlatR = new THREE.MeshStandardMaterial({ map: this.platformTexR, roughness: 0.85 });

    const groundTex = this.concreteDark.clone();
    groundTex.repeat.set(20, CHUNK_LEN / 6);
    groundTex.needsUpdate = true;
    this.matGround = new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1, color: 0xb0aaa0 });
    const gv = this.gravel.clone();
    gv.repeat.set(10.4 / 3, CHUNK_LEN / 3);
    gv.needsUpdate = true;
    this.matBallast = new THREE.MeshStandardMaterial({ map: gv, bumpMap: gv, bumpScale: 2.2, roughness: 0.95 });
    this.matConcrete = new THREE.MeshStandardMaterial({ map: this.concrete, roughness: 0.9 });
    this.matConcreteDark = new THREE.MeshStandardMaterial({ map: this.concreteDark, roughness: 0.95 });

    this.glowMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: 0xffc77a,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const sets: Array<[string, string]> = [
      ["#b89a85", "#8a6f5d"],
      ["#8f969f", "#6c737c"],
      ["#a9a08f", "#7c7466"],
      ["#7b86a0", "#59627b"],
      ["#c0b7a8", "#8f877b"],
    ];
    sets.forEach(([wall, trim], i) => {
      const f = TX.makeFacade(40 + i * 17, wall, trim);
      this.facades.push(
        new THREE.MeshStandardMaterial({
          map: f.map,
          emissiveMap: f.emissive,
          emissive: new THREE.Color(0xffffff),
          emissiveIntensity: 0.3,
          roughness: 0.8,
          metalness: 0.05,
        })
      );
    });
    for (let i = 0; i < 3; i++) {
      const t = TX.makeBillboard(900 + i * 31);
      this.billboardMats.push(new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.9, roughness: 0.5 }));
    }
    this.icons = { magnet: TX.makeIcon("magnet"), jetpack: TX.makeIcon("jetpack"), x2: TX.makeIcon("x2"), boots: TX.makeIcon("boots") };

    this.trainLights = lightMatHDR(5, 4.6, 3.8);
    this.trainLightsDim = lightMatHDR(0.7, 0.65, 0.5);
    this.trainTail = lightMatHDR(2.2, 0.15, 0.1);
    this.lampGeo = new THREE.SphereGeometry(0.16, 12, 8);

    // collectible: a gold dimension shard instead of a flat coin (identity, not a subway clone)
    this.coinGeo = new THREE.OctahedronGeometry(0.34, 0);
    this.coinGeo.scale(0.74, 1.22, 0.74);
    this.coinGeo.computeVertexNormals();
    this.coinMat = new THREE.MeshStandardMaterial({
      color: 0xffc933,
      metalness: 1,
      roughness: 0.26,
      emissive: 0xff9a00,
      emissiveIntensity: 0.38,
      envMapIntensity: 1.6,
    });
  }

  // ------------------------------------------------------------------ time of day
  setEmissive(k: number) {
    // k: 0 = day, 1 = night
    for (const m of this.facades) m.emissiveIntensity = 0.08 + k * 1.15;
    for (const m of this.billboardMats) m.emissiveIntensity = 0.5 + k * 1.2;
    const s = 0.55 + k * 1.0;
    this.lampMat.color.setRGB(2.8 * s, 2.1 * s, 1.2 * s);
    this.glowMat.opacity = 0.12 + k * 0.7;
  }

  // ------------------------------------------------------------------ track
  getTrackChunk(): THREE.Group {
    if (!this.trackTemplate) this.trackTemplate = this.buildTrackTemplate();
    return this.trackTemplate.clone(true);
  }

  private buildTrackTemplate() {
    const g = new THREE.Group();
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, CHUNK_LEN), this.matGround);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    g.add(ground);

    const bed = new THREE.Mesh(new THREE.PlaneGeometry(10.4, CHUNK_LEN), this.matBallast);
    bed.rotation.x = -Math.PI / 2;
    bed.position.y = 0.02;
    bed.receiveShadow = true;
    g.add(bed);

    // sleepers
    const per = Math.round(CHUNK_LEN / 0.8);
    const sl = new THREE.InstancedMesh(new THREE.BoxGeometry(2.5, 0.12, 0.3), this.matSleeper, per * 3);
    const m = new THREE.Matrix4();
    let idx = 0;
    for (let l = -1; l <= 1; l++)
      for (let i = 0; i < per; i++) {
        m.makeTranslation(l * LANE_W, 0.08, -CHUNK_LEN / 2 + (i + 0.5) * (CHUNK_LEN / per));
        sl.setMatrixAt(idx++, m);
      }
    sl.receiveShadow = true;
    sl.castShadow = false;
    g.add(sl);

    // rails
    const rails: THREE.BufferGeometry[] = [];
    for (let l = -1; l <= 1; l++)
      for (const s of [-1, 1]) {
        const head = new THREE.BoxGeometry(0.09, 0.16, CHUNK_LEN);
        head.translate(l * LANE_W + s * 0.72, 0.18, 0);
        const web = new THREE.BoxGeometry(0.05, 0.1, CHUNK_LEN);
        web.translate(l * LANE_W + s * 0.72, 0.1, 0);
        const foot = new THREE.BoxGeometry(0.22, 0.03, CHUNK_LEN);
        foot.translate(l * LANE_W + s * 0.72, 0.065, 0);
        rails.push(head, web, foot);
      }
    const railMesh = new THREE.Mesh(mergeGeometries(rails)!, this.matRail);
    railMesh.castShadow = false;
    railMesh.receiveShadow = true;
    g.add(railMesh);

    // overhead catenary wires
    const wires: THREE.BufferGeometry[] = [];
    for (let l = -1; l <= 1; l++) {
      const w1 = new THREE.BoxGeometry(0.035, 0.035, CHUNK_LEN);
      w1.translate(l * LANE_W, 9.0, 0);
      const w2 = new THREE.BoxGeometry(0.03, 0.03, CHUNK_LEN);
      w2.translate(l * LANE_W, 8.5, 0);
      wires.push(w1, w2);
      for (let z = -CHUNK_LEN / 2 + 2; z < CHUNK_LEN / 2; z += 4) {
        const d = new THREE.BoxGeometry(0.02, 0.5, 0.02);
        d.translate(l * LANE_W, 8.75, z);
        wires.push(d);
      }
    }
    const wm = new THREE.Mesh(mergeGeometries(wires)!, new THREE.MeshStandardMaterial({ color: 0x2c2f35, roughness: 0.6, metalness: 0.6 }));
    g.add(wm);
    return g;
  }

  // ------------------------------------------------------------------ decor
  private building(r: Rand, x: number, z: number, side: number, far: boolean, parent: THREE.Group) {
    const widths = [8, 10, 12, 14];
    const w = widths[Math.floor(r() * widths.length)];
    const floors = far ? 8 + Math.floor(r() * 10) : 4 + Math.floor(r() * 6);
    const h = floors * 3.2;
    const d = far ? 14 : 10 + Math.floor(r() * 3) * 2;
    const mat = this.facades[Math.floor(r() * this.facades.length)];
    // faces towards the tracks use the facade texture; box uses a single material (cheap)
    const geo = boxGeo(d, h, w, 8, 16);
    const mesh = new THREE.Mesh(geo, mat);
    // geometry: x=depth, z=width along the track
    mesh.position.set(side * (x + d / 2), h / 2 - 0.2, z);
    mesh.receiveShadow = false;
    parent.add(mesh);
    // rooftop details
    if (r() < 0.6) {
      const tank = new THREE.Mesh(boxGeo(2.2, 2.2, 2.2, 4, 4), this.matConcreteDark);
      tank.position.set(side * (x + d / 2 + (r() - 0.5) * 3), h + 1, z + (r() - 0.5) * 4);
      parent.add(tank);
    }
    // billboard on near buildings
    if (!far && r() < 0.35) {
      const bw = 7.5,
        bh = 3.75;
      const bb = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), this.billboardMats[Math.floor(r() * 3)]);
      bb.position.set(side * (x - 0.05), 6 + r() * 6, z);
      bb.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      parent.add(bb);
    }
  }

  private lampPost(parent: THREE.Group, x: number, z: number, side: number, y0: number) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 4.2, 8), this.matDarkMetal);
    pole.position.set(x, y0 + 2.1, z);
    pole.castShadow = true;
    parent.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.07, 0.07), this.matDarkMetal);
    arm.position.set(x - side * 0.5, y0 + 4.15, z);
    parent.add(arm);
    const head = new THREE.Mesh(this.lampGeo, this.lampMat);
    head.scale.set(1.4, 0.45, 0.9);
    head.position.set(x - side * 1.0, y0 + 4.08, z);
    parent.add(head);
    const glow = new THREE.Sprite(this.glowMat);
    glow.scale.set(3.4, 3.4, 1);
    glow.position.set(x - side * 1.0, y0 + 4.0, z);
    parent.add(glow);
  }

  private gantry(parent: THREE.Group, z: number, r: Rand) {
    const g = new THREE.Group();
    const postGeo = new THREE.BoxGeometry(0.28, 9.8, 0.28);
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(postGeo, this.matSteel);
      p.position.set(s * 5.3, 4.9, 0);
      p.castShadow = true;
      g.add(p);
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.0, 0.12), this.matSteel);
      brace.position.set(s * 4.8, 6.4, 0);
      brace.rotation.z = s * 0.6;
      g.add(brace);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(10.9, 0.3, 0.4), this.matSteel);
    beam.position.set(0, 7.1, 0);
    beam.castShadow = true;
    g.add(beam);
    const beam2 = new THREE.Mesh(new THREE.BoxGeometry(10.9, 0.1, 0.1), this.matSteel);
    beam2.position.set(0, 6.5, 0);
    g.add(beam2);
    const beam3 = new THREE.Mesh(new THREE.BoxGeometry(10.9, 0.28, 0.36), this.matSteel);
    beam3.position.set(0, 9.7, 0);
    g.add(beam3);
    // signals above each lane
    for (let l = -1; l <= 1; l++) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.2, 0.3), this.matDarkMetal);
      box.position.set(l * LANE_W, 6.3, 0.3);
      g.add(box);
      const green = r() < 0.7;
      const lamp1 = new THREE.Mesh(new THREE.CircleGeometry(0.14, 12), green ? this.greenLampMat : this.redLampMat);
      lamp1.position.set(l * LANE_W, 6.55, 0.46);
      g.add(lamp1);
      const lamp2 = new THREE.Mesh(new THREE.CircleGeometry(0.14, 12), this.amberMat);
      lamp2.position.set(l * LANE_W, 6.05, 0.46);
      lamp2.visible = !green;
      g.add(lamp2);
      const gl = new THREE.Sprite(this.glowMat.clone());
      gl.material.color.set(green ? 0x55ff88 : 0xff5544);
      gl.scale.set(1.4, 1.4, 1);
      gl.position.set(l * LANE_W, green ? 6.55 : 6.55, 0.6);
      g.add(gl);
    }
    g.position.z = z;
    parent.add(g);
  }

  populate(decor: THREE.Group, r: Rand, quality: number) {
    // clear
    for (let i = decor.children.length - 1; i >= 0; i--) {
      const c = decor.children[i];
      decor.remove(c);
      // dispose cloned sprite materials only
      c.traverse((o) => {
        if ((o as THREE.Sprite).isSprite) {
          const mat = (o as THREE.Sprite).material;
          if (mat !== this.glowMat) mat.dispose();
        }
      });
    }

    for (const side of [-1, 1]) {
      const roll = r();
      const kind = roll < 0.4 ? "platform" : roll < 0.7 ? "sidetrack" : "wall";
      if (kind === "platform") {
        const body = new THREE.Mesh(boxGeo(4, 1.05, CHUNK_LEN, 4, 4), this.matConcrete);
        body.position.set(side * 7.2, 0.525, 0);
        body.receiveShadow = true;
        body.castShadow = true;
        decor.add(body);
        const topGeo = new THREE.PlaneGeometry(4, CHUNK_LEN);
        topGeo.rotateX(-Math.PI / 2);
        const uv = topGeo.attributes.uv as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i), uv.getY(i) * (CHUNK_LEN / 4));
        const top = new THREE.Mesh(topGeo, side < 0 ? this.matPlatL : this.matPlatR);
        top.position.set(side * 7.2, 1.052, 0);
        top.receiveShadow = true;
        decor.add(top);
        // lamps + benches
        const lz = (r() - 0.5) * 8;
        this.lampPost(decor, side * 8.7, lz - 10, side, 1.05);
        this.lampPost(decor, side * 8.7, lz + 10, side, 1.05);
        if (r() < 0.7) {
          const bench = new THREE.Mesh(new RoundedBoxGeometry(2, 0.12, 0.5, 2, 0.04), new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.7 }));
          bench.position.set(side * 8.5, 1.5, lz + (r() - 0.5) * 12);
          bench.castShadow = true;
          decor.add(bench);
          const legs = new THREE.Mesh(boxGeo(1.8, 0.45, 0.4, 1, 1), this.matDarkMetal);
          legs.position.set(bench.position.x, 1.27, bench.position.z);
          decor.add(legs);
        }
        // canopy columns
        if (r() < 0.5 && quality > 0) {
          for (const zz of [-14, 0, 14]) {
            const col = new THREE.Mesh(new THREE.BoxGeometry(0.35, 4.2, 0.35), this.matSteel);
            col.position.set(side * 5.6, 3.1, zz);
            col.castShadow = true;
            decor.add(col);
          }
          const roof = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.22, CHUNK_LEN - 2), this.matRoofRoof);
          roof.position.set(side * 7.1, 5.3, 0);
          roof.castShadow = quality > 1;
          decor.add(roof);
        }
        // backing wall
        const wall = new THREE.Mesh(boxGeo(0.6, 4.5, CHUNK_LEN, 8, 4), this.matConcreteDark);
        wall.position.set(side * 9.5, 2.25, 0);
        decor.add(wall);
      } else if (kind === "sidetrack") {
        // extra tracks with parked train
        const bed = new THREE.Mesh(new THREE.PlaneGeometry(4, CHUNK_LEN), this.matBallast);
        bed.rotation.x = -Math.PI / 2;
        bed.position.set(side * 8.2, 0.025, 0);
        bed.receiveShadow = true;
        decor.add(bed);
        const sl = new THREE.Mesh(boxGeo(2.5, 0.1, CHUNK_LEN - 0.1, 1, 1), this.matSleeper);
        sl.position.set(side * 8.2, 0.08, 0);
        decor.add(sl);
        for (const s of [-1, 1]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.18, CHUNK_LEN), this.matRail);
          rail.position.set(side * 8.2 + s * 0.72, 0.17, 0);
          decor.add(rail);
        }
        if (r() < 0.8) {
          const cars = 2 + Math.floor(r() * 2);
          const t = this.makeTrain(cars, Math.floor(r() * 6), r() < 0.6, false);
          t.position.set(side * 8.2, 0, (r() - 0.5) * (CHUNK_LEN - cars * CAR_LEN));
          decor.add(t);
        }
        const wall = new THREE.Mesh(boxGeo(0.6, 5, CHUNK_LEN, 8, 4), this.matConcreteDark);
        wall.position.set(side * 11.2, 2.5, 0);
        decor.add(wall);
      } else {
        const idx = Math.floor(r() * this.walls.length);
        const mat = new THREE.MeshStandardMaterial({ map: this.walls[idx], roughness: 0.92 });
        const gw = new THREE.BoxGeometry(0.7, 3.4, CHUNK_LEN);
        const uv = gw.attributes.uv as THREE.BufferAttribute;
        const dims: Array<[number, number]> = [
          [CHUNK_LEN, 3.4],
          [CHUNK_LEN, 3.4],
          [0.7, CHUNK_LEN],
          [0.7, CHUNK_LEN],
          [0.7, 3.4],
          [0.7, 3.4],
        ];
        for (let i = 0; i < uv.count; i++) {
          const f = Math.floor(i / 4);
          uv.setXY(i, (uv.getX(i) * dims[f][0]) / 6.8, (uv.getY(i) * dims[f][1]) / 3.4);
        }
        const wall = new THREE.Mesh(gw, mat);
        wall.position.set(side * 5.9, 1.7, 0);
        wall.castShadow = true;
        wall.receiveShadow = true;
        decor.add(wall);
        wall.onBeforeRender = () => {};
        // fence posts / lights on top
        for (const zz of [-15, 0, 15]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.0, 0.1), this.matDarkMetal);
          post.position.set(side * 5.7, 3.9, zz);
          decor.add(post);
        }
        const fence = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.9, CHUNK_LEN), new THREE.MeshStandardMaterial({ color: 0x20242a, roughness: 0.6, metalness: 0.7, transparent: true, opacity: 0.55 }));
        fence.position.set(side * 5.7, 3.85, 0);
        decor.add(fence);
        this.lampPost(decor, side * 6.5, (r() - 0.5) * 20, side, 3.4);
      }

      // buildings (near layer + far layer)
      const nearStart = kind === "wall" ? 8 : 12.5;
      let z = -CHUNK_LEN / 2 - 4 + r() * 2;
      const nearCount = quality > 0 ? 4 : 3;
      for (let i = 0; i < nearCount; i++) {
        this.building(r, nearStart + r() * 2, z + 6, side, false, decor);
        z += 10 + r() * 3;
      }
      z = -CHUNK_LEN / 2 - 6;
      const farCount = quality > 0 ? 3 : 2;
      for (let i = 0; i < farCount; i++) {
        this.building(r, 32 + r() * 8, z + 8, side, true, decor);
        z += 14 + r() * 3;
      }
    }

    // gantry / masts
    this.gantry(decor, (r() - 0.5) * 20, r);
    if (quality > 0) {
      // second structure: stripe markers on ground
      const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 3), this.matHazard);
      mark.visible = false;
      decor.add(mark);
    }
  }

  // ------------------------------------------------------------------ trains
  private trainMaterials(pal: number, variant: number): THREE.Material[] {
    const key = `${pal}|${variant}`;
    let m = this.trainMats.get(key);
    if (m) return m;
    const p = TX.TRAIN_PALETTES[pal % TX.TRAIN_PALETTES.length];
    const side = TX.makeTrainSide(p, 700 + pal * 13 + variant * 101, variant === 1);
    const front = TX.makeTrainFront(p);
    const roof = TX.makeTrainRoof(p);
    m = [
      new THREE.MeshStandardMaterial({ map: side, metalness: 0.35, roughness: 0.42, envMapIntensity: 1.1 }),
      new THREE.MeshStandardMaterial({ map: roof, metalness: 0.4, roughness: 0.6 }),
      new THREE.MeshStandardMaterial({ map: front, metalness: 0.35, roughness: 0.42, envMapIntensity: 1.1 }),
    ];
    this.trainMats.set(key, m);
    return m;
  }

  private trainGeometry(cars: number) {
    let t = this.trainGeos.get(cars);
    if (t) return t;
    const L = cars * CAR_LEN;
    const W = 2.3,
      H = 2.8;
    const body = new THREE.BoxGeometry(W, H, L);
    body.translate(0, 0.5 + H / 2, 0);
    const uv = body.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      const f = Math.floor(i / 4);
      if (f < 2) uv.setX(i, uv.getX(i) * cars);
      else if (f < 4) uv.setXY(i, uv.getX(i), uv.getY(i) * cars * 3);
    }
    body.clearGroups();
    body.addGroup(0, 12, 0);
    body.addGroup(12, 12, 1);
    body.addGroup(24, 12, 2);

    const ch: THREE.BufferGeometry[] = [];
    const under = new THREE.BoxGeometry(2.0, 0.34, L - 0.4);
    under.translate(0, 0.42, 0);
    ch.push(under);
    for (let c = 0; c < cars; c++) {
      const cz = -L / 2 + c * CAR_LEN + CAR_LEN / 2;
      for (const bz of [-3, 3]) {
        const bog = new THREE.BoxGeometry(1.7, 0.26, 2.2);
        bog.translate(0, 0.32, cz + bz);
        ch.push(bog);
        for (const az of [-0.8, 0.8])
          for (const s of [-1, 1]) {
            const wheel = new THREE.CylinderGeometry(0.4, 0.4, 0.1, 14);
            wheel.rotateZ(Math.PI / 2);
            wheel.translate(s * 0.72, 0.4, cz + bz + az);
            ch.push(wheel);
          }
      }
      if (c > 0) {
        const bell = new THREE.BoxGeometry(2.05, 2.55, 0.32);
        bell.translate(0, 0.5 + 1.3, -L / 2 + c * CAR_LEN);
        ch.push(bell);
      }
    }
    const chassis = mergeGeometries(ch)!;

    const rf: THREE.BufferGeometry[] = [];
    for (let c = 0; c < cars; c++) {
      const cz = -L / 2 + c * CAR_LEN + CAR_LEN / 2;
      for (const s of [-1, 1]) {
        const ac = new THREE.BoxGeometry(0.55, 0.26, 2.0);
        ac.translate(s * 0.82, 0.5 + H + 0.12, cz + 2.0);
        rf.push(ac);
        const ac2 = new THREE.BoxGeometry(0.55, 0.26, 2.0);
        ac2.translate(s * 0.82, 0.5 + H + 0.12, cz - 2.4);
        rf.push(ac2);
      }
      const vent = new THREE.CylinderGeometry(0.13, 0.13, 0.12, 10);
      vent.translate(0, 0.5 + H + 0.05, cz);
      rf.push(vent);
    }
    const roof = mergeGeometries(rf)!;
    t = { body, chassis, roof };
    this.trainGeos.set(cars, t);
    return t;
  }

  makeTrain(cars: number, pal: number, graffiti: boolean, headlights: boolean): THREE.Group {
    const g = new THREE.Group();
    const geo = this.trainGeometry(cars);
    const mats = this.trainMaterials(pal, graffiti ? 1 : 0);
    const L = cars * CAR_LEN;
    const body = new THREE.Mesh(geo.body, mats);
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    const ch = new THREE.Mesh(geo.chassis, this.matDarkMetal);
    ch.castShadow = true;
    g.add(ch);
    const roof = new THREE.Mesh(geo.roof, this.matRoofTop);
    roof.castShadow = true;
    g.add(roof);
    // lights
    const lights: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const l = new THREE.CircleGeometry(0.17, 14);
      l.translate(s * 0.78, 1.15, L / 2 + 0.012);
      lights.push(l);
    }
    const lm = new THREE.Mesh(mergeGeometries(lights)!, headlights ? this.trainLights : this.trainLightsDim);
    g.add(lm);
    const tl: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const l = new THREE.CircleGeometry(0.1, 10);
      l.rotateY(Math.PI);
      l.translate(s * 0.9, 1.0, -L / 2 - 0.012);
      tl.push(l);
    }
    g.add(new THREE.Mesh(mergeGeometries(tl)!, this.trainTail));
    if (headlights) {
      for (const s of [-1, 1]) {
        const sp = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: this.glowTex, color: 0xfff1d0, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
        );
        sp.scale.set(3.2, 3.2, 1);
        sp.position.set(s * 0.78, 1.15, L / 2 + 0.5);
        g.add(sp);
      }
    }
    return g;
  }

  // ------------------------------------------------------------------ ramp
  private rampGeo?: { slope: THREE.BufferGeometry; rest: THREE.BufferGeometry };

  makeRamp(): THREE.Group {
    if (!this.rampGeo) {
      const H = TRAIN_TOP,
        hl = RAMP_LEN / 2,
        hw = 1.05;
      const A = [-hw, 0, hl],
        B = [hw, 0, hl],
        C = [hw, H, -hl],
        D = [-hw, H, -hl],
        E = [-hw, 0, -hl],
        F = [hw, 0, -hl];
      const slope = new THREE.BufferGeometry();
      const sl = Math.hypot(RAMP_LEN, H);
      const pos = [...A, ...B, ...C, ...A, ...C, ...D];
      const uvs = [0, 0, 1, 0, 1, sl / 2, 0, 0, 1, sl / 2, 0, sl / 2];
      slope.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      slope.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
      slope.computeVertexNormals();
      const rest = new THREE.BufferGeometry();
      const rp = [...A, ...D, ...E, ...B, ...F, ...C, ...E, ...D, ...C, ...E, ...C, ...F];
      rest.setAttribute("position", new THREE.Float32BufferAttribute(rp, 3));
      rest.computeVertexNormals();
      this.rampGeo = { slope, rest };
    }
    const g = new THREE.Group();
    const hz = new THREE.MeshStandardMaterial({ map: this.hazardRamp, roughness: 0.6, metalness: 0.3 });
    const slope = new THREE.Mesh(this.rampGeo.slope, hz);
    slope.castShadow = true;
    slope.receiveShadow = true;
    g.add(slope);
    const rest = new THREE.Mesh(this.rampGeo.rest, this.matSteel);
    rest.castShadow = true;
    g.add(rest);
    // side rails
    const ang = Math.atan2(TRAIN_TOP, RAMP_LEN);
    for (const s of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, Math.hypot(RAMP_LEN, TRAIN_TOP)), this.matRedWhite);
      rail.position.set(s * 1.05, TRAIN_TOP / 2 + 0.06, 0);
      rail.rotation.x = ang;
      g.add(rail);
    }
    return g;
  }

  // ------------------------------------------------------------------ barriers
  private jerseyGeo?: THREE.BufferGeometry;

  makeLowBarrier(variant: number): THREE.Group {
    const g = new THREE.Group();
    if (variant === 0) {
      if (!this.jerseyGeo) {
        const s = new THREE.Shape();
        s.moveTo(-0.42, 0);
        s.lineTo(0.42, 0);
        s.lineTo(0.38, 0.22);
        s.lineTo(0.2, 0.62);
        s.lineTo(0.16, 0.96);
        s.lineTo(-0.16, 0.96);
        s.lineTo(-0.2, 0.62);
        s.lineTo(-0.38, 0.22);
        s.closePath();
        const geo = new THREE.ExtrudeGeometry(s, { depth: 2.2, bevelEnabled: false });
        geo.translate(0, 0, -1.1);
        geo.rotateY(Math.PI / 2);
        this.jerseyGeo = geo;
      }
      const m = new THREE.Mesh(this.jerseyGeo, this.matConcrete);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      const band = new THREE.Mesh(boxGeo(2.2, 0.2, 0.36, 0.8, 0.4), this.matRedWhite);
      band.position.y = 0.86;
      band.castShadow = true;
      g.add(band);
      const lamp = new THREE.Mesh(this.lampGeo, this.amberMat);
      lamp.scale.setScalar(0.7);
      lamp.position.set(0.8, 1.08, 0);
      g.add(lamp);
      const gl = new THREE.Sprite(this.glowMat.clone());
      gl.material.color.set(0xffa21a);
      gl.scale.set(1.5, 1.5, 1);
      gl.position.copy(lamp.position);
      g.add(gl);
    } else {
      for (let i = 0; i < 3; i++) {
        const plank = new THREE.Mesh(boxGeo(2.3, 0.2, 0.08, 0.8, 0.2), this.matRedWhite);
        plank.position.set(0, 0.34 + i * 0.27, 0);
        plank.castShadow = true;
        g.add(plank);
      }
      for (const s of [-1, 1]) {
        for (const zs of [-1, 1]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.05, 0.08), this.matSteel);
          leg.position.set(s * 1.0, 0.5, zs * 0.22);
          leg.rotation.x = -zs * 0.22;
          leg.castShadow = true;
          g.add(leg);
        }
      }
      const lamp = new THREE.Mesh(this.lampGeo, this.amberMat);
      lamp.scale.setScalar(0.7);
      lamp.position.set(-0.9, 1.15, 0);
      g.add(lamp);
      const gl = new THREE.Sprite(this.glowMat.clone());
      gl.material.color.set(0xffa21a);
      gl.scale.set(1.5, 1.5, 1);
      gl.position.copy(lamp.position);
      g.add(gl);
    }
    return g;
  }

  makeOverhead(): THREE.Group {
    const g = new THREE.Group();
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.9, 0.22), this.matSteel);
      post.position.set(s * 1.25, 1.45, 0);
      post.castShadow = true;
      g.add(post);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.5), this.matDarkMetal);
      foot.position.set(s * 1.25, 0.05, 0);
      g.add(foot);
    }
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.26, 0.3), this.matSteel);
    top.position.y = 2.85;
    top.castShadow = true;
    g.add(top);
    const beam = new THREE.Mesh(boxGeo(2.45, 0.55, 0.42, 1.2, 0.55), this.matHazard);
    beam.position.y = 1.4;
    beam.castShadow = true;
    g.add(beam);
    for (const s of [-1, 1]) {
      const chain = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.0, 0.04), this.matDarkMetal);
      chain.position.set(s * 1.0, 2.2, 0);
      g.add(chain);
      const lamp = new THREE.Mesh(this.lampGeo, this.redLampMat);
      lamp.scale.setScalar(0.6);
      lamp.position.set(s * 1.0, 1.05, 0.22);
      g.add(lamp);
    }
    return g;
  }

  // ------------------------------------------------------------------ power-ups
  makePowerup(kind: TX.PowerKind): THREE.Group {
    const colors: Record<TX.PowerKind, number> = { magnet: 0xff3b4a, jetpack: 0xffb52b, x2: 0xffd23b, boots: 0x35e0ff };
    const g = new THREE.Group();
    const col = new THREE.Color(colors[kind]);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.05, 10, 36),
      new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(2.2), toneMapped: false })
    );
    ring.name = "ring";
    g.add(ring);
    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.03, 8, 36),
      new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(1.6), toneMapped: false })
    );
    ring2.name = "ring2";
    ring2.rotation.y = Math.PI / 2;
    g.add(ring2);
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.58, 24, 16),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.22, depthWrite: false })
    );
    g.add(orb);
    const icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.icons[kind], transparent: true, depthWrite: false, toneMapped: false }));
    icon.scale.set(0.95, 0.95, 1);
    g.add(icon);
    const gl = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.glowTex, color: col, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
    );
    gl.scale.set(2.6, 2.6, 1);
    g.add(gl);
    return g;
  }
}

// Debug hook for the headless test harness — only exposed with ?debug, so the
// shipped build carries no cheat console.
if (new URLSearchParams(location.search).has("debug")) {
  (globalThis as unknown as Record<string, unknown>).__rrDrive = driveAvatar;
}
