import * as THREE from 'three';
import { loadGltf } from '../home3d/actors';

/**
 * A model from the books' own 3D files in place of a thing drawn in code: `stand` (the drawn thing) keeps its place
 * until the model has come in, then the model takes its place, fitted into the same box (by default the largest size
 * that fits its height, width and depth; `fit: 'h'` matches the height only), standing where it stood. So every
 * page, move and hand that was laid out for the drawn thing stays as it was.
 */
export function swapModel(
  url: string,
  stand: THREE.Object3D,
  opts: { rotY?: number; fit?: 'box' | 'h' | 'w'; scale?: number; lift?: number; keep?: THREE.Object3D[] } = {},
) {
  const g = new THREE.Group();
  g.add(stand);
  g.updateMatrixWorld(true);
  const want = new THREE.Box3().setFromObject(stand);
  loadGltf(url).then((gltf) => {
    const m = gltf.scene.clone(true);
    m.rotation.y = THREE.MathUtils.degToRad(opts.rotY ?? 0);
    m.updateMatrixWorld(true);
    const have = new THREE.Box3().setFromObject(m);
    const ws = want.getSize(new THREE.Vector3());
    const hs = have.getSize(new THREE.Vector3()).max(new THREE.Vector3(1e-6, 1e-6, 1e-6));
    let s =
      opts.fit === 'h'
        ? ws.y / hs.y
        : opts.fit === 'w'
          ? Math.max(ws.x, ws.z) / Math.max(hs.x, hs.z)
          : Math.min(ws.y / hs.y, ws.x / hs.x, ws.z / hs.z);
    s *= opts.scale ?? 1;
    m.scale.setScalar(s);
    const hc = have.getCenter(new THREE.Vector3());
    const wc = want.getCenter(new THREE.Vector3());
    m.position.set(wc.x - hc.x * s, want.min.y - have.min.y * s + (opts.lift ?? 0), wc.z - hc.z * s);
    m.traverse((n) => {
      const mesh = n as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    // parts of the drawn thing that the model does not have (the bread in a basket) stay
    stand.parent?.remove(stand);
    for (const k of opts.keep ?? []) g.add(k);
    g.add(m);
  });
  return g;
}

