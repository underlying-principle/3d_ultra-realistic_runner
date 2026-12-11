import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Static-batching for scenery.
 *
 * A trackside chunk is built from 60-80 small meshes (buildings, lamps, posts, rocks, rails) that never
 * move relative to the chunk. With 7 chunks on screen that was ~450 draw calls per frame (plus the same
 * again in the shadow pass on medium/high) and the main cause of stutter on mid-range hardware.
 *
 * bakeStatic() merges every plain opaque mesh of a freshly built group into one mesh per
 * (material, shadow flags, attribute layout). Sprites, points, instanced / skinned meshes, transparent
 * materials, multi-material meshes, hidden helpers and mirrored transforms are left untouched.
 * It runs before the group is ever rendered, so the source geometries never reach the GPU and are
 * simply dropped (nothing to dispose); merged geometries are flagged `own` so the decor pool disposes them.
 */
export function bakeStatic(root: THREE.Object3D): number {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map<string, { mat: THREE.Material; cast: boolean; recv: boolean; items: THREE.Mesh[] }>();
  const m = new THREE.Matrix4();

  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (!mesh.visible || mesh.name || Array.isArray(mesh.material)) return;
    if (mesh.morphTargetInfluences && mesh.morphTargetInfluences.length) return;
    const mat = mesh.material as THREE.Material;
    if (!mat || mat.transparent || mesh.userData.noBake) return;
    // a hidden ancestor (other than root) means the part is toggled at runtime: leave it alone
    for (let p = mesh.parent; p && p !== root; p = p.parent) if (!p.visible || p.name) return;
    const g = mesh.geometry;
    if (!g || !g.attributes.position || g.morphAttributes.position) return;
    m.multiplyMatrices(inv, mesh.matrixWorld);
    if (m.determinant() <= 0) return;
    const attrs = Object.keys(g.attributes).sort().join(",");
    const key = `${mat.uuid}|${mesh.castShadow ? 1 : 0}${mesh.receiveShadow ? 1 : 0}|${attrs}|${g.index ? 1 : 0}`;
    let e = groups.get(key);
    if (!e) groups.set(key, (e = { mat, cast: mesh.castShadow, recv: mesh.receiveShadow, items: [] }));
    e.items.push(mesh);
  });

  let removed = 0;
  for (const e of groups.values()) {
    if (e.items.length < 2) continue;
    const geos: THREE.BufferGeometry[] = [];
    for (const mesh of e.items) {
      const g = mesh.geometry.clone();
      // drop groups: a single material per bucket
      g.clearGroups();
      m.multiplyMatrices(inv, mesh.matrixWorld);
      g.applyMatrix4(m);
      geos.push(g);
    }
    let merged: THREE.BufferGeometry | null = null;
    try {
      merged = mergeGeometries(geos, false);
    } catch {
      merged = null;
    }
    for (const g of geos) g.dispose();
    if (!merged) continue;
    merged.userData.own = true;
    merged.computeBoundingSphere();
    const out = new THREE.Mesh(merged, e.mat);
    out.castShadow = e.cast;
    out.receiveShadow = e.recv;
    out.matrixAutoUpdate = false;
    root.add(out);
    out.updateMatrix();
    for (const mesh of e.items) {
      mesh.parent?.remove(mesh);
      removed++;
    }
  }
  // empty helper groups left behind are cheap but still traversed every frame: prune them
  const prune = (o: THREE.Object3D) => {
    for (let i = o.children.length - 1; i >= 0; i--) {
      const c = o.children[i];
      prune(c);
      if (c.type === "Group" && c.children.length === 0 && !c.name) o.remove(c);
    }
  };
  prune(root);
  return removed;
}
