import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { addAccessories, type SkinDef } from "./characters";
import { makeHoverboard, makeParachute } from "./props";
import * as TX from "./textures";
import type { Runner } from "./models";
import maleUrl from "../assets/models/rpm";
import femaleUrl from "../assets/models/michelle";
import soldierUrl from "../assets/models/soldier";

/**
 * Real 3D (skinned, textured) character models.
 *  - male    : Ready Player Me style avatar (three.js examples)
 *  - female  : "Michelle" Mixamo character (three.js examples)
 *  - soldier : "Vanguard" Mixamo character (three.js examples)
 * They are driven procedurally through the same pose system the runner always used.
 */
export type AvatarKind = "male" | "female" | "soldier";

const store: Partial<Record<AvatarKind, THREE.Object3D>> = {};
let loading: Promise<void> | null = null;

export const avatarsReady = () => !!(store.male && store.female && store.soldier);

export function preloadAvatars(): Promise<void> {
  if (loading) return loading;
  const loader = new GLTFLoader();
  const one = async (k: AvatarKind, url: string) => {
    try {
      const g = await loader.loadAsync(url);
      store[k] = g.scene;
    } catch (e) {
      console.warn("avatar load failed", k, e);
    }
  };
  loading = Promise.all([one("male", maleUrl), one("female", femaleUrl), one("soldier", soldierUrl)]).then(() => undefined);
  return loading;
}

export interface AvatarRig {
  kind: AvatarKind;
  model: THREE.Group;
  bones: Record<string, THREE.Bone | undefined>;
  rest: Record<string, THREE.Quaternion>;
  /** rotates each limb segment's rest direction onto "hanging straight down" */
  armNeutral: { L: THREE.Quaternion; R: THREE.Quaternion };
  foreNeutral: { L: THREE.Quaternion; R: THREE.Quaternion };
  handNeutral: { L: THREE.Quaternion; R: THREE.Quaternion };
  torsoMount: THREE.Group;
  handRMount: THREE.Group;
}

const BONE_NAMES = [
  "Hips", "Spine", "Spine1", "Spine2", "Neck", "Head",
  "LeftArm", "LeftForeArm", "LeftHand", "LeftHandMiddle1",
  "RightArm", "RightForeArm", "RightHand", "RightHandMiddle1",
  "LeftUpLeg", "LeftLeg", "LeftFoot", "RightUpLeg", "RightLeg", "RightFoot", "HeadTop_End",
];

const KIND_CFG: Record<AvatarKind, { height: number; hat: number }> = {
  male: { height: 1.8, hat: 0.82 },
  female: { height: 1.7, hat: 0.78 },
  soldier: { height: 1.82, hat: 0.95 },
};

/** orientation of an object expressed in the rig's frame (ignores scale) */
export function rigSpaceQ(o: THREE.Object3D, rig: THREE.Object3D, out = new THREE.Quaternion()) {
  out.identity();
  for (let n: THREE.Object3D | null = o; n && n !== rig; n = n.parent) out.premultiply(n.quaternion);
  return out;
}

function hsvOf(c: number) {
  const hs = { h: 0, s: 0, l: 0 };
  new THREE.Color(c).getHSL(hs);
  const v = hs.l + hs.s * Math.min(hs.l, 1 - hs.l);
  const s = v === 0 ? 0 : 2 * (1 - hs.l / v);
  return { h: hs.h, s, v };
}

let clothTex: THREE.Texture | null = null;

function styleMaterials(kind: AvatarKind, def: SkinDef, model: THREE.Object3D, hideHeadwear: boolean) {
  if (!clothTex) clothTex = TX.makeCloth();
  const skinTarget = new THREE.Color(def.skin);
  const baseSkin = new THREE.Color(kind === "female" ? 0x9a6a4a : 0xc99a78);
  const cl = (v: number) => THREE.MathUtils.clamp(v, 0.25, 1.45);
  const ratio = new THREE.Color(cl(skinTarget.r / baseSkin.r), cl(skinTarget.g / baseSkin.g), cl(skinTarget.b / baseSkin.b));
  const solid = (m: THREE.MeshStandardMaterial, color: number, rough = 0.8) => {
    m.map = null;
    m.color.set(color);
    m.roughness = rough;
    m.metalness = def.metal ? 0.8 : 0.02;
    m.metalnessMap = null;
    m.roughnessMap = null;
    m.bumpMap = clothTex;
    m.bumpScale = def.metal ? 0 : 0.6;
    m.needsUpdate = true;
  };
  const hue = hsvOf(def.hoodie);
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => (m as THREE.Material).clone() as THREE.MeshStandardMaterial);
    mesh.material = mats.length === 1 ? mats[0] : mats;
    for (const m of mats) {
      const n = m.name;
      if (kind === "male") {
        if (n === "Wolf3D_Outfit_Top") solid(m, def.hoodie);
        else if (n === "Wolf3D_Outfit_Bottom") solid(m, def.pants, 0.75);
        else if (n === "Wolf3D_Outfit_Footwear") solid(m, def.shoes, 0.5);
        else if (n === "Wolf3D_Headwear") {
          solid(m, def.cap, 0.7);
          if (hideHeadwear) mesh.visible = false;
        } else if (n === "Wolf3D_Skin") m.color.copy(ratio);
        else if (n === "Wolf3D_Body") m.color.copy(new THREE.Color(0.48, 0.23, 0.19).multiply(ratio));
        else if (n === "Wolf3D_Beard") m.color.set(0x1b0f08);
      } else if (kind === "female") {
        const uniforms = {
          uHue: { value: hue.h },
          uSat: { value: Math.min(1.3, hue.s / 0.85 + 0.05) },
          uVal: { value: THREE.MathUtils.clamp(hue.v * 1.15, 0.28, 1.15) },
          uSkin: { value: ratio },
        };
        m.onBeforeCompile = (sh) => {
          Object.assign(sh.uniforms, uniforms);
          sh.fragmentShader = sh.fragmentShader
            .replace(
              "void main() {",
              `uniform float uHue; uniform float uSat; uniform float uVal; uniform vec3 uSkin;
vec3 rgb2hsv(vec3 c){vec4 K=vec4(0.,-1./3.,2./3.,-1.);vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g));vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r));float d=q.x-min(q.w,q.y);float e=1e-10;return vec3(abs(q.z+(q.w-q.y)/(6.*d+e)),d/(q.x+e),q.x);}
vec3 hsv2rgb(vec3 c){vec4 K=vec4(1.,2./3.,1./3.,3.);vec3 p=abs(fract(c.xxx+K.xyz)*6.-K.www);return c.z*mix(K.xxx,clamp(p-K.xxx,0.,1.),c.y);}
void main() {`
            )
            .replace(
              "#include <map_fragment>",
              `#include <map_fragment>
{
  vec3 sc = pow(max(diffuseColor.rgb, vec3(0.0)), vec3(1.0/2.2));
  vec3 hv = rgb2hsv(sc);
  bool skin = hv.x > 0.0 && hv.x < 0.12 && hv.y > 0.16 && hv.y < 0.78 && hv.z > 0.16;
  if (skin) { diffuseColor.rgb *= uSkin; }
  else if (hv.y > 0.38 && hv.z > 0.22) {
    hv.x = uHue; hv.y = clamp(hv.y * uSat, 0.0, 1.0); hv.z = clamp(hv.z * uVal, 0.0, 1.0);
    diffuseColor.rgb = pow(hsv2rgb(hv), vec3(2.2));
  }
}`
            );
        };
        m.customProgramCacheKey = () => `avF${def.name}`;
        m.metalness = def.metal ? 0.6 : Math.min(m.metalness, 0.1);
        m.roughness = Math.max(0.55, m.roughness);
      } else if (mesh.name.toLowerCase().includes("visor")) {
        m.color.set(def.accent);
        m.emissive.set(def.accent);
        m.emissiveIntensity = def.name === "WARDEN" ? 1.4 : 0.35;
      } else {
        const t = new THREE.Color(def.hoodie);
        if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
        m.color.copy(
          def.name === "SHADE"
            ? new THREE.Color(0x2a2c34)
            : def.name === "WARDEN"
              ? new THREE.Color(0x524278)
              : t.lerp(new THREE.Color(0xffffff), 0.45)
        );
        m.emissive.setHex(0x000000);
        m.emissiveIntensity = 0;
        m.metalness = def.metal ? 0.68 : 0.05;
        m.roughness = def.metal ? 0.34 : 0.7;
      }
      if (def.ghost) {
        m.transparent = true;
        m.opacity = 0.7;
        m.emissive.set(def.hoodie);
        m.emissiveIntensity = 0.6;
        m.depthWrite = false;
      }
    }
  });
}

export function buildAvatarRunner(def: SkinDef, kind: AvatarKind): Runner {
  const cfg = KIND_CFG[kind];
  const root = new THREE.Group();
  const pivot = new THREE.Group();
  pivot.position.y = 0.7;
  root.add(pivot);
  const rig = new THREE.Group();
  rig.position.y = -0.7;
  pivot.add(rig);

  const model = new THREE.Group();
  const inst = cloneSkinned(store[kind]!) as THREE.Group;
  model.add(inst);
  // male (RPM) and female (Mixamo Michelle) natively face +Z, whereas soldier already faces -Z
  model.rotation.y = kind === "soldier" ? 0 : Math.PI;
  rig.add(model);

  const hat = def.hat ?? "cap";
  styleMaterials(kind, def, inst, hat !== "cap");

  // ---- per-runner body type (bone scales only, so skinning + pose axes stay valid)
  const body = def.body ?? { h: 1, spine: 1, head: 1, legs: 1, arms: 1 };
  {
    const bn = (n: string) => {
      let f: THREE.Bone | undefined;
      inst.traverse((o) => {
        if (!f && (o as THREE.Bone).isBone && o.name.replace(/^mixamorig:?/, "") === n) f = o as THREE.Bone;
      });
      return f;
    };
    const sc = (n: string, v: number) => bn(n)?.scale.multiplyScalar(v);
    sc("Spine", body.spine);
    sc("Head", body.head / body.spine);
    for (const nm of ["Left", "Right"]) {
      sc(nm + "Arm", body.arms / body.spine);
      sc(nm + "UpLeg", body.legs);
      sc(nm + "Foot", 1 / body.legs);
    }
    // silhouette widths (x/z only): waist, pelvis, chest & shoulder girth.
    // children inherit a joint's width, so each shaped joint's kids are compensated back.
    const setXZ = (n: string, w: number) => {
      const b = bn(n);
      if (!b) return;
      b.scale.x *= w;
      b.scale.z *= 1 + (w - 1) * 0.6;
    };
    if (body.hips && body.hips !== 1) setXZ("Hips", body.hips);
    if (body.waist && body.waist !== 1) {
      setXZ("Spine", body.waist);
      setXZ("Spine1", 1 / body.waist);
    }
    if (body.chest && body.chest !== 1) {
      setXZ("Spine2", body.chest);
      setXZ("Neck", 1 / body.chest);
      setXZ("LeftArm", 1 / body.chest);
      setXZ("RightArm", 1 / body.chest);
    }
  }

  // normalise height and plant the feet on the ground
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inst);
  const s = (cfg.height * body.h) / Math.max(0.01, box.max.y - box.min.y);
  model.scale.setScalar(s);
  root.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(inst);
  model.position.y = -box2.min.y;
  root.updateMatrixWorld(true);

  const bones: AvatarRig["bones"] = {};
  const all: THREE.Bone[] = [];
  inst.traverse((o) => {
    if ((o as THREE.Bone).isBone) all.push(o as THREE.Bone);
  });
  for (const n of BONE_NAMES) bones[n] = all.find((b) => b.name.replace(/^mixamorig:?/, "") === n);
  const rest: AvatarRig["rest"] = {};
  for (const n of BONE_NAMES) if (bones[n]) rest[n] = rigSpaceQ(bones[n]!, rig);

  const wp = (b: THREE.Object3D) => rig.worldToLocal(b.getWorldPosition(new THREE.Vector3()));
  const neutral = (a: string, f: string) => {
    const q = new THREE.Quaternion();
    if (bones[a] && bones[f]) {
      const d = wp(bones[f]!).sub(wp(bones[a]!)).normalize();
      q.setFromUnitVectors(d, new THREE.Vector3(0, -1, 0));
    }
    return q;
  };
  const armNeutral = { L: neutral("LeftArm", "LeftForeArm"), R: neutral("RightArm", "RightForeArm") };
  const foreNeutral = { L: neutral("LeftForeArm", "LeftHand"), R: neutral("RightForeArm", "RightHand") };
  const handNeutral = {
    L: bones.LeftHandMiddle1 ? neutral("LeftHand", "LeftHandMiddle1") : foreNeutral.L,
    R: bones.RightHandMiddle1 ? neutral("RightHand", "RightHandMiddle1") : foreNeutral.R,
  };

  // anchors so accessories keep working in the old "rig" coordinate system
  const anchorFor = (bone: THREE.Bone | undefined, posRig: THREE.Vector3, key: string, fit = 1) => {
    const g = new THREE.Group();
    if (!bone) {
      rig.add(g);
      g.position.copy(posRig);
      return g;
    }
    bone.add(g);
    const ws = new THREE.Vector3();
    bone.getWorldScale(ws);
    const rs = new THREE.Vector3();
    rig.getWorldScale(rs);
    g.scale.setScalar((fit * rs.x) / ws.x);
    g.quaternion.copy(rest[key] ?? new THREE.Quaternion()).invert();
    g.position.copy(bone.worldToLocal(rig.localToWorld(posRig.clone())));
    return g;
  };
  const hp = bones.Head ? wp(bones.Head) : new THREE.Vector3(0, 1.55, 0);
  const ht = bones.HeadTop_End ? wp(bones.HeadTop_End) : hp.clone().add(new THREE.Vector3(0, 0.22, 0));
  const headCenter = hp.clone().lerp(ht, 0.45);
  const headAnchor = anchorFor(bones.Head, headCenter, "Head", cfg.hat * body.head);
  const torsoAnchor = anchorFor(bones.Spine2, new THREE.Vector3(0, 0, 0), "Spine2", 1);
  const handRPos = bones.RightHand ? wp(bones.RightHand) : new THREE.Vector3(0.32, 0.85, 0);
  const handRMount = anchorFor(bones.RightHand, handRPos, "RightHand", 1);

  const parts: THREE.Mesh[] = [];
  const reg = (m: THREE.Mesh) => {
    parts.push(m);
    return m;
  };
  const std = (c: number, rough = 0.5, metal = 0.1) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal });
  const accent = new THREE.MeshStandardMaterial({ color: def.accent, roughness: 0.4, metalness: 0.2, emissive: def.accent, emissiveIntensity: 0.25 });
  const hoodie = std(def.hoodie, 0.82, 0.02);
  const capMat = std(def.cap, 0.7, 0.02);

  const flutter: THREE.Object3D[] = [];
  addAccessories(def, {
    head: headAnchor,
    rig: torsoAnchor,
    skull: new THREE.Mesh(),
    hidden: [],
    eyes: [],
    accent,
    hoodie,
    capMat,
    clothFn: (c: number, r = 0.8) => std(c, r, 0.02),
    reg,
    flutter,
  });
  // the male model's own headwear is the default cap; others keep their hair / helmet

  // jetpack (on the back, follows the spine)
  const jet = new THREE.Group();
  jet.position.set(0, 1.28, 0.2);
  jet.visible = false;
  torsoAnchor.add(jet);
  const jetMat = new THREE.MeshStandardMaterial({ color: 0xdfe5ee, roughness: 0.25, metalness: 0.9 });
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 1.5, 0.4), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const flames: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) {
    const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.34, 6, 14), jetMat);
    tank.position.set(sx * 0.1, 0, 0);
    tank.castShadow = true;
    jet.add(tank);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 14), accent);
    band.position.set(sx * 0.1, 0.08, 0);
    jet.add(band);
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.08, 0.1, 14), new THREE.MeshStandardMaterial({ color: 0x2a2c32, metalness: 0.8, roughness: 0.4 }));
    nozzle.position.set(sx * 0.1, -0.27, 0);
    jet.add(nozzle);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.7, 12, 1, true), flameMat);
    flame.rotation.x = Math.PI;
    flame.position.set(sx * 0.1, -0.65, 0);
    jet.add(flame);
    flames.push(flame);
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.45, 10, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.4, 2.4), transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    core.rotation.x = Math.PI;
    core.position.set(sx * 0.1, -0.52, 0);
    jet.add(core);
    flames.push(core);
  }
  // small backpack keeps each runner's signature colour
  if (kind !== "soldier") {
    const bp = new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.34, 0.12, 3, 0.04), std(def.pack, 0.6, 0.05));
    bp.position.set(0, 1.2, 0.15);
    bp.castShadow = true;
    torsoAnchor.add(bp);
    const strip = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.04, 0.03, 2, 0.01), accent);
    strip.position.set(0, 1.26, 0.215);
    torsoAnchor.add(strip);
    parts.push(bp, strip);
  }

  const board = makeHoverboard();
  root.add(board);
  const chute = makeParachute();
  root.add(chute);

  // proxy joints written by poseRunner() and converted to bone rotations by driveAvatar()
  const mk = () => new THREE.Group();
  return {
    root, pivot, rig, torso: new THREE.Mesh(), head: mk(),
    armL: mk(), armR: mk(), foreL: mk(), foreR: mk(), handL: mk(), handR: mk(),
    legL: mk(), legR: mk(), shinL: mk(), shinR: mk(),
    jet, flames, parts, flutter, board, chute,
    avatar: { kind, model, bones, rest, armNeutral, foreNeutral, handNeutral, torsoMount: torsoAnchor, handRMount },
  };
}

const E = new THREE.Euler();
const I = new THREE.Quaternion();
const eul = (o: THREE.Object3D) => new THREE.Quaternion().copy(o.quaternion);
const qp = new THREE.Quaternion();
const qt = new THREE.Quaternion();

/** converts the proxy joint rotations written by poseRunner() into real bone rotations */
export function driveAvatar(r: Runner) {
  const av = r.avatar;
  if (!av) return;
  const { bones, rest } = av;
  const rig = r.rig;
  const set = (name: string, target: THREE.Quaternion) => {
    const b = bones[name];
    if (!b || !rest[name]) return;
    qt.copy(target).multiply(rest[name]);
    if (b.parent) rigSpaceQ(b.parent, rig, qp);
    else qp.identity();
    b.quaternion.copy(qp.invert().multiply(qt));
  };
  const Wt = eul(r.torso);
  const half = I.clone().slerp(Wt, 0.4);
  const mid = I.clone().slerp(Wt, 0.75);
  const Rh = eul(r.head);

  set("Hips", I);
  set("Spine", half);
  set("Spine1", mid);
  set("Spine2", Wt);
  set("Neck", Wt.clone().multiply(I.clone().slerp(Rh, 0.4)));
  set("Head", Wt.clone().multiply(Rh));

  for (const side of ["L", "R"] as const) {
    const nm = side === "L" ? "Left" : "Right";
    const A = side === "L" ? r.armL : r.armR;
    const F = side === "L" ? r.foreL : r.foreR;
    const H = side === "L" ? r.handL : r.handR;
    const nq = av.armNeutral[side];
    const fnq = av.foreNeutral[side];
    const hnq = av.handNeutral[side];
    const base = Wt.clone().multiply(eul(A));
    set(nm + "Arm", base.clone().multiply(nq));
    const fore = base.clone().multiply(eul(F));
    set(nm + "ForeArm", fore.clone().multiply(fnq));
    set(nm + "Hand", H ? fore.clone().multiply(eul(H)).multiply(hnq) : fore.clone().multiply(hnq));

    const L = side === "L" ? r.legL : r.legR;
    const S = side === "L" ? r.shinL : r.shinR;
    const rl = eul(L);
    set(nm + "UpLeg", rl);
    set(nm + "Leg", rl.clone().multiply(eul(S)));
    const pitch = THREE.MathUtils.clamp((L.rotation.x + S.rotation.x) * 0.42, -0.9, 0.9);
    set(nm + "Foot", new THREE.Quaternion().setFromEuler(E.set(pitch, 0, L.rotation.z * 0.5, "XYZ")));
  }
}
