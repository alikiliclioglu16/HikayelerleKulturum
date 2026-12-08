import * as THREE from 'three';
import { loadGltf } from '../home3d/actors';
import { CHARACTERS, Performer, PUT_DOWN, RELAXED, blendKey, cloneState, mergeKey, smooth, type CharacterDef, type Key, type RootState, type State } from './performer';
import { NEUTRAL, POSES, runAct, type Beat, type ActResult } from './acts';
import { horseModels } from './horses';
import type { Pose } from './performer';

/**
 * A story character played like a toy on a pop-up page: the model itself never bends, it hops, turns, leans,
 * squashes and stretches as a whole, like a figure moved by a child's hand. This is how the tale characters of
 * Nasreddin Hoca and Keloğlan act (book.json → "toyCast": true). Things it holds float in front of it, and a
 * thing handed from one character to another flies over in a little arc of sparkles (see BookScene).
 * The state is the same as a Performer's; the root also uses lean (forward, degrees), tilt (sideways),
 * sq (squash: 1 normal) and y (a hop).
 */

const D2R = Math.PI / 180;

export class ToyPerformer {
  readonly root = new THREE.Group();
  /** Pivots at the feet: lean, tilt, squash and stretch. */
  private body = new THREE.Group();
  readonly hit: THREE.Mesh;
  private start!: State;
  private keys: Key[] = [];
  current!: State;
  private base = new THREE.Vector3();
  private lookYaw = 0;
  private held: { name: string; obj: THREE.Object3D; grip: THREE.Group } | null = null;
  /** An apron over the front of the body (Ebru: everyone in the workshop wears one). */
  private apronMesh: THREE.Object3D | null = null;
  private front = 0;
  private heldName: string | null = null;
  private dropped: THREE.Object3D[] = [];
  private phase = Math.random() * 6;
  /** A family member: its rigged model, bent only to sit down. */
  private inner: Performer | null = null;
  /** How much the arms are up carrying something (0…1), and the head's own turn towards what it looks at. */
  private carry = 0;
  private headYaw = 0;
  private nextBlink = 2 + Math.random() * 3;
  calm = false;
  makeProp: ((name: string) => THREE.Object3D | null) | null = null;
  surfaceAt: (p: THREE.Vector3) => THREE.Vector3 | null = () => null;
  targets: (name: string) => THREE.Vector3 | null = () => null;
  /** Something leaves the hands (given away, not put down): where it was. */
  onRelease: ((at: THREE.Vector3, obj: THREE.Object3D) => void) | null = null;
  /** Something comes into the hands. */
  onTake: ((obj: THREE.Object3D) => void) | null = null;

  /** A still model: the figure as it stands, and (made the first time it sits) the same figure with bent legs. */
  private standing: THREE.Object3D | null = null;
  private seatedModel: THREE.Object3D | null = null;
  private isSeated = false;
  private mouthMesh: THREE.Mesh | null = null;
  /** Sitting in a car: the world height below which nothing of it shows (null: never). */
  clipY: number | null = null;
  private clipped = false;
  private clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private beater: THREE.Object3D | null = null;

  private constructor(
    readonly id: string,
    readonly def: CharacterDef,
    model: THREE.Object3D,
    private height: number,
  ) {
    this.root.add(this.body);
    this.body.add(model);
    this.standing = model;
    if (def.bandage) {
      const [bx, by, bz, br, bh] = def.bandage;
      const cloth = new THREE.MeshStandardMaterial({ color: '#F8F6F0', roughness: 0.95 });
      const wrap = new THREE.Group();
      const band = new THREE.Mesh(new THREE.CylinderGeometry(br * height, br * height * 1.08, bh * height, 18), cloth);
      wrap.add(band);
      // the turns of the bandage
      for (let i = -1; i <= 1; i++) {
        const turn = new THREE.Mesh(new THREE.TorusGeometry(br * height * 1.04, 0.004 * height, 5, 18), cloth);
        turn.rotation.x = Math.PI / 2 + i * 0.12;
        turn.position.y = i * bh * height * 0.3;
        wrap.add(turn);
      }
      wrap.position.set(bx * height, by * height, bz * height);
      wrap.traverse((o) => ((o as THREE.Mesh).castShadow = true));
      model.add(wrap);
    }
    // a still model that talks: a mouth drawn on its face opens and closes while it speaks
    if (def.mouth) {
      const [mx, my, mz, mw] = def.mouth;
      const mouth = new THREE.Mesh(
        new THREE.CircleGeometry(0.5, 20),
        new THREE.MeshBasicMaterial({ color: '#5B1F1C', polygonOffset: true, polygonOffsetFactor: -2 }),
      );
      mouth.position.set(mx * height, my * height, mz * height);
      mouth.scale.set(mw * height, mw * height * 0.12, 1);
      mouth.visible = false;
      this.body.add(mouth);
      this.mouthMesh = mouth;
    }
    // how far the body reaches in front (for an apron), measured while it still faces +z at the origin
    this.front = Math.max(0, new THREE.Box3().setFromObject(model).max.z);
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
    this.hit = new THREE.Mesh(new THREE.BoxGeometry(height * 0.5, height, height * 0.4), new THREE.MeshBasicMaterial({ visible: false }));
    this.hit.position.y = height / 2;
    this.body.add(this.hit);
  }

  /**
   * A tale character comes from a still model (public/models/masal); a family member is the rigged model put
   * once in its relaxed pose (arms down) and then moved only as a whole.
   */
  static async load(id: string, src?: string) {
    const def = CHARACTERS[id];
    const h = def.height;
    if (def.src.includes('/models/aile/')) {
      const p = await Performer.load(id, undefined, src);
      p.reset({ pose: { ...RELAXED }, root: { x: 0, y: 0, z: 0, rotY: 0, lie: 0 }, eyes: 1, look: null }, new THREE.Vector3());
      const toy = new ToyPerformer(id, def, p.root, h);
      toy.inner = p;
      toy.standing = null;
      return toy;
    }
    const model = def.proc ? horseModels[def.proc as keyof typeof horseModels]() : (await loadGltf(def.src)).scene.clone(true);
    const box = new THREE.Box3().setFromObject(model);
    const s = h / (box.max.y - box.min.y);
    model.scale.setScalar(s);
    model.position.set(-((box.min.x + box.max.x) / 2) * s, -box.min.y * s, -((box.min.z + box.max.z) / 2) * s);
    const wrap = new THREE.Group();
    wrap.add(model);
    return new ToyPerformer(id, def, wrap, h);
  }

  reset(start: State, base: THREE.Vector3) {
    for (const o of this.dropped) o.parent?.remove(o);
    this.dropped = [];
    this.start = cloneState(start);
    Object.assign(this.start.root, { lean: 0, tilt: 0, sq: 1, spin: 0, ...start.root });
    this.base.copy(base);
    this.keys = [];
    this.lookYaw = 0;
    this.current = cloneState(this.start);
    this.apply(this.current, 0, true, 0);
  }

  /** Leaving the page: things it put down go too. */
  leave() {
    for (const o of this.dropped) o.parent?.remove(o);
    this.dropped = [];
  }

  add(keys: Key[]) {
    this.keys.push(...keys);
    this.keys.sort((a, b) => a.t - b.t);
  }

  endState(): State {
    const s = cloneState(this.start);
    for (const k of this.keys) mergeKey(s, k);
    return s;
  }

  /**
   * Toy acts (TOY_ACTS); looking acts are the same as for the bending characters. A family member has bones, so
   * it also moves its arms, legs and head with the act (GESTURES) and really walks instead of hopping along.
   */
  /** Until when something that comes into the hands was taken from a pocket (no magic pop). */
  quietTakeUntil = -1;

  run(s: State, b: Beat, t: number): ActResult {
    if (b.do === 'takeOut') this.quietTakeUntil = t + 1.2;
    if (this.inner && b.do === 'walkTo') return rigWalk(s, b, t);
    const a = TOY_ACTS[b.do];
    const res = a ? a(s, b, t, this.height) : b.do === 'lookAt' || b.do === 'lookAround' ? runAct(s, b, t) : TOY_ACTS.hop(s, b, t, this.height);
    const g = this.inner ? GESTURES[b.do] : undefined;
    if (g) res.keys.push(...g(s, b, t, res.dur));
    return res;
  }

  private lastT = 0;
  update(t: number, dt: number) {
    this.lastT = t;
    const s = cloneState(this.start);
    for (const k of this.keys) {
      if (t < k.t) break;
      if (this.calm && k.minor) continue;
      const f = smooth((t - k.t) / Math.max(0.001, this.calm ? Math.min(k.dur, 0.35) : k.dur));
      blendKey(s, k, f);
    }
    this.current = s;
    this.apply(s, dt, false, t);
  }

  private apply(s: State, dt: number, snap: boolean, t: number) {
    const r = s.root as RootState;
    this.root.position.set(this.base.x + r.x, this.base.y + r.y, this.base.z + r.z);
    // not there yet (comes in later through a door) or growing into view
    const show = r.show ?? 1;
    this.root.visible = show > 0.02;
    this.root.scale.setScalar(Math.max(0.001, Math.min(1, show)));
    // turning towards what it looks at (the whole figure, a little)
    let want = 0;
    const target = s.look ? this.targets(s.look) : null;
    // lying in bed the body stays along the bed (only the eyes and head look)
    if (target && (r.lie ?? 0) < 0.3) {
      const d = target.clone().sub(this.root.position);
      let yaw = Math.atan2(d.x, d.z) - r.rotY * D2R;
      yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      // far enough to really face the one it looks at (someone talking beside it), not only glance over
      want = THREE.MathUtils.clamp(yaw, -1.1, 1.1);
    }
    const k = snap || this.calm ? 1 : 1 - Math.exp(-dt * 4);
    this.lookYaw += (want - this.lookYaw) * k;
    this.root.rotation.set(0, (r.rotY + (r.spin ?? 0)) * D2R + this.lookYaw, 0);
    // never quite still: a slow sway from foot to foot (not in calm mode, not while paused)
    const sway = this.calm || dt <= 0 ? 0 : Math.sin(t * 0.85 + this.phase * 1.7) * 0.035;
    // lying in bed (lie 1): the toy tips over backwards from its feet onto its back
    const lie = r.lie ?? 0;
    this.body.rotation.set((r.lean ?? 0) * D2R + (lie > 0.01 ? 0 : sway * 0.25) - lie * (Math.PI / 2), 0, (r.tilt ?? 0) * D2R + (lie > 0.01 ? 0 : sway), 'XYZ');
    // squash and stretch keep the volume; a soft breath while standing (not in calm mode, not while paused)
    const breath = this.calm || dt <= 0 ? 0 : Math.sin(t * 2.1 + this.phase) * 0.008;
    const sq = (r.sq ?? 1) + breath;
    const side = 1 / Math.sqrt(Math.max(0.3, sq));
    this.body.scale.set(side, sq, side);
    this.setHeld(s.hold ?? null);
    if (this.held) {
      const home = this.held.grip.userData.home as THREE.Vector3;
      this.held.grip.position.set(home.x + (r.tx ?? 0) * this.height, home.y + (r.ty ?? 0) * this.height, home.z + (r.tz ?? 0) * this.height);
      this.held.grip.rotation.set((r.tp ?? 0) * D2R, 0, (r.tr ?? 0) * D2R);
    }
    this.setApron((r.apron ?? 0) > 0.5);
    const inCar = this.clipY !== null && (r.inCar ?? 0) > 0.5;
    if (inCar !== this.clipped) {
      this.clipped = inCar;
      this.clipPlane.constant = -(this.clipY ?? 0);
      this.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !m.material) return;
        const one = (mat: THREE.Material) => {
          // its own copy of the material, so the same model elsewhere is not cut
          const own = mat.userData.clipOwn ? mat : Object.assign(mat.clone(), { userData: { ...mat.userData, clipOwn: true } });
          own.clippingPlanes = inCar ? [this.clipPlane] : null;
          own.needsUpdate = true;
          return own;
        };
        m.material = Array.isArray(m.material) ? m.material.map(one) : one(m.material);
      });
    }
    if (this.beater?.parent) {
      const bt = this.beater.userData.beater as { rest: number; swing: number };
      this.beater.rotation.z = bt.rest + bt.swing * Math.min(1, Math.max(0, (1 - (r.sq ?? 1)) / 0.08));
    }
    if (this.mouthMesh) {
      const talking = (r.mo ?? 0) > 0.5;
      this.mouthMesh.visible = talking;
      const w = this.def.mouth![3] * this.height;
      this.mouthMesh.scale.y = w * (talking ? 0.18 + 0.5 * Math.abs(Math.sin(t * 11)) : 0.12);
    }
    // a still model sits with bent legs (the figure itself is bent once, see seatedCopy)
    if (this.standing) {
      const sit = (r.sit ?? 0) > 0.5;
      if (sit !== this.isSeated) {
        this.isSeated = sit;
        if (sit && !this.seatedModel) {
          this.seatedModel = seatedCopy(this.standing, this.height, this.def.bend ?? [0.42, 0.22]);
          this.body.add(this.seatedModel);
        }
        this.standing.visible = !sit;
        if (this.seatedModel) this.seatedModel.visible = sit;
      }
    }
    // a family member: arms, legs and head move with the act; it sits with bent legs, carries things in both
    // arms, turns its head to what it looks at before the body follows, and blinks now and then
    if (this.inner) {
      const sitting = (r.sit ?? 0) > 0.5;
      const big = !!this.held && this.held.obj.userData.hand !== 'R';
      const kk = snap ? 1 : 1 - Math.exp(-dt * 7);
      this.carry += ((big ? 1 : 0) - this.carry) * kk;
      const pose: Pose = { ...RELAXED, ...s.pose, ...(sitting ? POSES.sit : {}) };
      if (this.carry > 0.01) {
        // the hands stay on the thing when it is used: reaching forward to lay a paper on the water, up to show it
        const ty = r.ty ?? 0;
        const tz = r.tz ?? 0;
        const up = THREE.MathUtils.clamp(-91 * ty - 73 * tz, -80, 40);
        const fore = THREE.MathUtils.clamp(-46 * ty + 227 * tz, -10, 72);
        // a narrow thing held round its body (a lantern): the arms come in so both hands close on it
        const inward = (this.held?.obj.userData.armsIn as number | undefined) ?? 0;
        const twist = (this.held?.obj.userData.armsTwist as number | undefined) ?? 0;
        for (const b of ['upper_arm_L', 'upper_arm_R', 'forearm_L', 'forearm_R']) {
          const from = pose[b] ?? [0, 0, 0];
          const c0 = CARRY[b];
          const c: [number, number, number] = b.startsWith('upper') ? [c0[0], c0[1], c0[2] + Math.sign(c0[2]) * inward] : [c0[0], c0[1] + (b.endsWith('_L') ? -1 : 1) * twist, c0[2]];
          const to: [number, number, number] = [c[0] + (b.startsWith('upper') ? up : fore), c[1], c[2]];
          pose[b] = [from[0] + (to[0] - from[0]) * this.carry, from[1] + (to[1] - from[1]) * this.carry, from[2] + (to[2] - from[2]) * this.carry];
        }
      }
      // the head leads: it turns further than the body towards the thing looked at
      const extra = target ? THREE.MathUtils.clamp(want * 0.9, -0.55, 0.55) : 0;
      this.headYaw += (extra - this.headYaw) * (snap ? 1 : 1 - Math.exp(-dt * 6));
      let eyes = s.eyes;
      if (!this.calm && dt > 0 && eyes > 0.5) {
        if (t > this.nextBlink + 0.14) this.nextBlink = t + 2.2 + Math.random() * 3.5;
        else if (t > this.nextBlink) eyes = 0;
        else if (this.nextBlink - t > 8) this.nextBlink = t + 1 + Math.random() * 2; // the clock went back
      }
      this.inner.bend(pose, eyes, this.headYaw, 0);
      // a small thing (a phone, a pencil) sits in the real hand and goes where the hand goes
      if (this.held && this.held.obj.userData.hand === 'R') {
        const w = this.inner.handWorld(this.tmpHand);
        if (w) {
          this.body.updateWorldMatrix(true, false);
          const local = this.body.worldToLocal(w);
          this.held.grip.position.set(local.x, local.y - 0.015 * this.height, local.z + 0.02 * this.height);
        }
      }
    }
  }
  private tmpHand = new THREE.Vector3();

  /** Two-handed things float in front of the chest, small ones beside the right hand. */
  private setHeld(name: string | null) {
    if (this.heldName === name) return;
    this.heldName = name;
    const H = this.height;
    if (this.held && name === PUT_DOWN) {
      const o = this.held.obj;
      const grip = this.held.grip;
      this.held = null;
      const host = this.root.parent;
      // attached while the grip is still on the body, so it stays where the hands were
      if (host) host.attach(o);
      grip.parent?.remove(grip);
      if (host) {
        const p = o.getWorldPosition(new THREE.Vector3());
        const onto = this.surfaceAt(p);
        if (onto) o.position.set(onto.x, onto.y + 0.004, onto.z);
        else o.position.y = this.base.y + 0.004;
        o.quaternion.copy(this.root.quaternion);
        o.scale.setScalar(1);
        this.dropped.push(o);
      } else o.parent?.remove(o);
      return;
    }
    if (this.held) {
      const o = this.held.obj;
      this.onRelease?.(o.getWorldPosition(new THREE.Vector3()), o);
      o.parent?.remove(o);
      this.held.grip.parent?.remove(this.held.grip);
      this.held = null;
    }
    if (name === PUT_DOWN || !name || !this.makeProp) return;
    const obj = this.makeProp(name);
    if (!obj) return;
    const small = obj.userData.hand === 'R';
    // the grip is where the hands hold it; the thing moves inside it when it is used (tx…tr)
    const grip = new THREE.Group();
    grip.position.set(small ? -0.24 * H : 0, H * (small ? 0.4 : (obj.userData.atHeight ?? 0.45)), H * (small ? 0.14 : Math.max(0.22, obj.userData.ahead ?? 0.22)));
    grip.userData.home = grip.position.clone();
    grip.add(obj);
    this.body.add(grip);
    this.held = { name, obj, grip };
    if (this.lastT <= this.quietTakeUntil) obj.userData.quiet = true;
    // a beater that swings with the beats (the drummer's tokmak)
    this.beater = null;
    obj.traverse((o) => {
      if (o.userData.beater) this.beater = o;
    });
    this.onTake?.(obj);
  }

  /** Puts the apron on (or takes it off): a cloth panel from the chest to the knees, just in front of the body. */
  private setApron(on: boolean) {
    if (!on) {
      if (this.apronMesh) this.apronMesh.visible = false;
      return;
    }
    if (!this.apronMesh) {
      const H = this.height;
      const front = THREE.MathUtils.clamp(this.front * 0.72, 0.06 * H, 0.12 * H);
      // a canvas apron wrapped round the front of the body, with a coloured trim and pocket
      const trims: Record<string, string> = { dede: '#8A5A36', elif: '#D2504A', can: '#3A78C0' };
      const trim = trims[this.id] ?? '#5E8C61';
      const cloth = new THREE.MeshStandardMaterial({ color: '#EADCC0', roughness: 0.95, side: THREE.DoubleSide });
      const band = new THREE.MeshStandardMaterial({ color: trim, roughness: 0.85, side: THREE.DoubleSide });
      const g = new THREE.Group();
      const top = 0.68 * H;
      const bottom = 0.28 * H;
      const r = Math.max(0.07 * H, front) + 0.006 * H;
      const arc = 1.7;
      const panel = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.08, top - bottom, 18, 1, true, -arc / 2, arc), cloth);
      panel.position.y = (top + bottom) / 2;
      g.add(panel);
      const hem = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.085, r * 1.09, 0.03 * H, 18, 1, true, -arc / 2, arc), band);
      hem.position.y = bottom + 0.015 * H;
      g.add(hem);
      const pocket = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.07, r * 1.075, 0.08 * H, 8, 1, true, -0.35, 0.7), band);
      pocket.position.y = bottom + (top - bottom) * 0.32;
      g.add(pocket);
      // the neck strap
      const strap = new THREE.Mesh(new THREE.TorusGeometry(r * 0.55, 0.009 * H, 6, 16, Math.PI), band);
      strap.position.set(0, top, r * 0.5);
      strap.rotation.x = -0.6;
      g.add(strap);
      g.traverse((n) => ((n as THREE.Mesh).castShadow = true));
      this.body.add(g);
      this.apronMesh = g;
    }
    this.apronMesh.visible = true;
  }

  get heldWord() {
    return this.held ? ((this.held.obj.userData.word as string | undefined) ?? null) : null;
  }
  get heldObject() {
    return this.held?.obj ?? null;
  }

  headPosition() {
    this.root.updateMatrixWorld(true);
    return this.body.localToWorld(new THREE.Vector3(0, this.height * 0.86, 0.02 * this.height));
  }

  get size() {
    return this.height;
  }
}

/**
 * A still figure (one piece, no bones) bent to sit: everything below the hips turns forward a quarter turn about
 * the hips and everything below the knees turns back down, with a soft bend at both joints, so the thighs lie on
 * the seat, the shins hang and the hands come to rest on the lap. `bend`: hips and knees in fractions of the height.
 */
function seatedCopy(model: THREE.Object3D, H: number, bend: [number, number]): THREE.Object3D {
  const copy = model.clone(true);
  copy.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(copy.matrixWorld).invert();
  const hipY = bend[0] * H;
  const kneeY = bend[1] * H;
  const band = 0.07 * H;
  const ss = (x: number) => {
    const t = Math.min(1, Math.max(0, x));
    return t * t * (3 - 2 * t);
  };
  /** Turns (y, z) about (py, 0) by `a` radians, forward (+z) for a > 0. */
  const turn = (y: number, z: number, py: number, a: number): [number, number] => {
    const dy = y - py;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return [py + dy * c + z * s, z * c - dy * s];
  };
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  copy.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
    const g = mesh.geometry.clone();
    mesh.geometry = g;
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const nor = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
    // into the figure's own space (feet at 0, height H), bend, and back
    const m = new THREE.Matrix4().multiplyMatrices(toRoot, mesh.matrixWorld);
    const back = new THREE.Matrix4().copy(m).invert();
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const nb = new THREE.Matrix3().getNormalMatrix(back);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      const ak = -(Math.PI / 2) * ss((kneeY + band / 2 - v.y) / band);
      const ah = (Math.PI / 2) * ss((hipY + band / 2 - v.y) / band);
      let [y, z] = turn(v.y, v.z, kneeY, ak);
      [y, z] = turn(y, z, hipY, ah);
      if (nor) {
        n.fromBufferAttribute(nor, i).applyMatrix3(nm);
        let [ny, nz] = turn(n.y, n.z, 0, ak);
        [ny, nz] = turn(ny, nz, 0, ah);
        n.set(n.x, ny, nz).applyMatrix3(nb).normalize();
        nor.setXYZ(i, n.x, n.y, n.z);
      }
      v.set(v.x, y, z).applyMatrix4(back);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    pos.needsUpdate = true;
    if (nor) nor.needsUpdate = true;
    g.computeBoundingBox();
    g.computeBoundingSphere();
  });
  copy.visible = false;
  return copy;
}

/* ---------------- a family member's own movements ---------------- */

/** Both forearms up in front, carrying something. */
const CARRY: Pose = { upper_arm_L: [-34, 0, -22], upper_arm_R: [-34, 0, 22], forearm_L: [-78, 0, 0], forearm_R: [-78, 0, 0] };
const pk = (t: number, dur: number, pose: Pose, minor = false): Key => ({ t, dur, pose, minor });
const ARMS_DOWN: Pose = { ...RELAXED, hand_R: [0, 0, 0], hand_L: [0, 0, 0] };
const BODY_UP: Pose = { spine: [0, 0, 0], chest: [0, 0, 0], head: [0, 0, 0] };

/**
 * Arm, head and body movements that go with the toy acts, for the characters that have bones. Each ends with the
 * arms back down. (s, b, start, how long the toy act lasts) → pose keys.
 */
const GESTURES: Record<string, (s: State, b: Beat, t: number, dur: number) => Key[]> = {
  /** Reaching down with both hands. */
  bend: (_s, _b, t, dur) => [
    pk(t, 0.4, { upper_arm_L: [-70, 0, -10], upper_arm_R: [-70, 0, 10], forearm_L: [-20, 0, 0], forearm_R: [-20, 0, 0], head: [20, 0, 0] }),
    pk(t + dur - 0.5, 0.5, { ...ARMS_DOWN, head: [0, 0, 0] }),
  ],
  /** Both arms reach forwards to the thing being used. */
  useTool: (s, b, t, dur) => {
    // eating: the right hand goes from the table to the mouth and back, again and again
    if (b.style === 'eat') {
      const mouth: Pose = { upper_arm_R: [-48, 0, 18], forearm_R: [-128, 0, 0], head: [6, 0, 0] };
      const table: Pose = { upper_arm_R: [-50, 0, 12], forearm_R: [-34, 0, 0], head: [16, 0, 0] };
      const ks = [pk(t, 0.35, table)];
      for (let at = t + 0.4, i = 0; at < t + dur - 0.6; at += 0.55, i++) ks.push(pk(at, 0.27, i % 2 ? table : mouth, true));
      if (!b.keep) ks.push(pk(t + dur - 0.45, 0.45, { ...ARMS_DOWN, head: [0, 0, 0] }));
      return ks;
    }
    // holding a door open: the right arm out to the edge of the door, the other at the side
    if (b.style === 'door') {
      const ks = [pk(t, 0.35, { upper_arm_R: [-74, 0, 18], forearm_R: [-12, 0, 0], hand_R: [0, 0, 0], head: [0, 0, 0] })];
      if (!b.keep) ks.push(pk(t + dur - 0.45, 0.45, { ...ARMS_DOWN, head: [0, 0, 0] }));
      return ks;
    }
    // sprinkling (cinnamon over a tray): the right arm out over the table, the wrist shaking the shaker
    if (b.style === 'sprinkle') {
      const ks = [pk(t, 0.35, { upper_arm_R: [-84, 0, 8], forearm_R: [-14, 0, 0], upper_arm_L: [-56, 0, -12], forearm_L: [-34, 0, 0], head: [18, 0, 0] })];
      for (let at = t + 0.4, i = 0; at < t + dur - 0.6; at += 0.17, i++)
        ks.push(pk(at, 0.17, { hand_R: [i % 2 ? -38 : 22, 0, 0], forearm_R: [i % 2 ? -22 : -8, 0, 0] }, true));
      if (!b.keep) ks.push(pk(t + dur - 0.45, 0.45, { ...ARMS_DOWN, head: [0, 0, 0] }));
      return ks;
    }
    // stirring a pot: the right hand, in front of the middle of the body, goes round and round over the pot with the
    // ladle (look at the pot so the body faces it); the left hand rests
    if (b.style === 'stir') {
      const ks = [pk(t, 0.35, { upper_arm_R: [-84, 0, -2], forearm_R: [-16, 0, 0], hand_R: [0, 0, 0], upper_arm_L: [-24, 0, -18], forearm_L: [-44, 0, 0], head: [20, 0, 0] })];
      const ring: Pose[] = [
        { upper_arm_R: [-90, 0, -4], forearm_R: [-10, 0, 0] },
        { upper_arm_R: [-84, 0, -9], forearm_R: [-20, 0, 0] },
        { upper_arm_R: [-78, 0, -4], forearm_R: [-18, 0, 0] },
        { upper_arm_R: [-84, 0, 2], forearm_R: [-8, 0, 0] },
      ];
      for (let at = t + 0.4, i = 0; at < t + dur - 0.6; at += 0.22, i++) ks.push(pk(at, 0.22, ring[i % 4], true));
      if (!b.keep) ks.push(pk(t + dur - 0.45, 0.45, { ...ARMS_DOWN, head: [0, 0, 0] }));
      return ks;
    }
    // a phone to the ear: the right hand up beside the head; hanging up, it comes down in front, the thumb taps
    // the screen and the arm goes down
    if (b.style === 'ear' && b.hangUp) {
      const len = dur - 1.75;
      return [
        pk(t, 0.4, { upper_arm_R: [-100, 0, 50], forearm_R: [-110, 20, 0], hand_R: [0, 0, 0], head: [0, 0, -8] }),
        pk(t + 0.4 + len, 0.4, { upper_arm_R: [-30, 0, 18], forearm_R: [-84, 0, 0], hand_R: [-10, 0, 0], head: [18, 0, 0] }),
        pk(t + 0.4 + len + 0.45, 0.15, { hand_R: [-24, 0, 0] }, true),
        pk(t + 0.4 + len + 0.6, 0.15, { hand_R: [-10, 0, 0] }, true),
        pk(t + dur - 0.45, 0.45, { ...ARMS_DOWN, head: [0, 0, 0] }),
      ];
    }
    if (b.style === 'ear')
      return [pk(t, 0.4, { upper_arm_R: [-100, 0, 50], forearm_R: [-110, 20, 0], hand_R: [0, 0, 0], head: [0, 0, -8] }), ...(b.keep ? [] : [pk(t + dur - 0.45, 0.45, { ...ARMS_DOWN, head: [0, 0, 0] })])];
    const ks = [pk(t, 0.35, { upper_arm_L: [-55, 0, -12], upper_arm_R: [-62, 0, 12], forearm_L: [-30, 0, 0], forearm_R: [-34, 0, 0], head: [14, 0, 0] })];
    // tapping with nothing in the hands (moving stones, closing a lid): the hands go out and come back in turn
    // kneading dough: leaning over the trough, the two hands push down into it in turn
    if (b.style === 'knead') {
      ks.length = 0;
      ks.push(pk(t, 0.35, { upper_arm_L: [-38, 0, -8], upper_arm_R: [-38, 0, 8], forearm_L: [-28, 0, 0], forearm_R: [-28, 0, 0], head: [22, 0, 0] }));
      for (let at = t + 0.4, i = 0; at < t + dur - 0.6; at += 0.42, i++) {
        const r = i % 2 === 0;
        ks.push(pk(at, 0.2, r ? { upper_arm_R: [-30, 0, 6], forearm_R: [-6, 0, 0], upper_arm_L: [-44, 0, -10], forearm_L: [-40, 0, 0] } : { upper_arm_L: [-30, 0, -6], forearm_L: [-6, 0, 0], upper_arm_R: [-44, 0, 10], forearm_R: [-40, 0, 0] }, true));
      }
    } else if ((b.style ?? 'tap') === 'tap' && !s.hold)
      for (let at = t + 0.4, i = 0; at < t + dur - 0.6; at += 0.34, i++) {
        const r = i % 2 === 0;
        ks.push(pk(at, 0.17, r ? { upper_arm_R: [-78, 0, 6], forearm_R: [-8, 0, 0], upper_arm_L: [-48, 0, -14], forearm_L: [-40, 0, 0] } : { upper_arm_L: [-74, 0, -6], forearm_L: [-10, 0, 0], upper_arm_R: [-50, 0, 14], forearm_R: [-42, 0, 0] }, true));
      }
    if (!b.keep) ks.push(pk(t + dur - 0.45, 0.45, { ...ARMS_DOWN, head: [0, 0, 0] }));
    return ks;
  },
  /** Waves with the right hand held up in front of the shoulder. */
  wave: (_s, _b, t, dur) => {
    const up: Pose = { upper_arm_R: [-112, 0, 4], forearm_R: [-52, 0, 0] };
    const ks = [pk(t, 0.28, up)];
    const n = Math.max(3, Math.round((dur - 0.7) / 0.2));
    for (let i = 0; i < n; i++) ks.push(pk(t + 0.28 + i * 0.2, 0.2, { forearm_R: [-52, 0, i % 2 ? 26 : -26], hand_R: [0, 0, i % 2 ? 12 : -12] }, true));
    ks.push(pk(t + 0.28 + n * 0.2, 0.35, ARMS_DOWN));
    return ks;
  },
  /** Both arms thrown up, twice with the hops. */
  cheer: (_s, _b, t) => [
    pk(t, 0.22, { ...POSES.cheer }),
    pk(t + 0.38, 0.14, { upper_arm_L: [-8, 0, 80], upper_arm_R: [-8, 0, -80] }, true),
    pk(t + 0.55, 0.2, { ...POSES.cheer }),
    pk(t + 0.95, 0.4, { ...ARMS_DOWN, ...BODY_UP }),
  ],
  /** Speaks with the hands: one hand opens towards the listener, then the other, with small nods. */
  talk: (_s, _b, t, dur) => {
    const R: Pose = { upper_arm_R: [-40, 0, 24], forearm_R: [-58, 18, 0], hand_R: [0, 0, -18] };
    const L: Pose = { upper_arm_L: [-36, 0, -22], forearm_L: [-52, -18, 0], hand_L: [0, 0, 18] };
    const ks: Key[] = [pk(t + 0.15, 0.4, R)];
    let at = t + 0.75;
    for (let i = 0; at < t + dur - 1.0; i++, at += 0.7) {
      if (i % 2 === 0) ks.push(pk(at, 0.4, { ...L, head: [7, 0, 0] }, true), pk(at + 0.35, 0.3, { upper_arm_R: RELAXED.upper_arm_R, forearm_R: RELAXED.forearm_R }, true));
      else ks.push(pk(at, 0.4, { ...R, head: [0, 0, 0] }, true), pk(at + 0.35, 0.3, { upper_arm_L: RELAXED.upper_arm_L, forearm_L: RELAXED.forearm_L }, true));
    }
    ks.push(pk(t + dur - 0.5, 0.5, { ...ARMS_DOWN, ...BODY_UP }));
    return ks;
  },
  /** Points with the right arm stretched out. */
  point: (_s, _b, t, dur) => [pk(t, 0.35, { upper_arm_R: [-74, 0, 14], forearm_R: [-6, 0, 0] }), pk(t + dur - 0.45, 0.45, ARMS_DOWN)],
  /** A hand up high to ask for a turn. */
  raise: (_s, _b, t, dur) => [
    pk(t, 0.3, { upper_arm_R: [-150, 0, 6], forearm_R: [-14, 0, 0], head: [-6, 0, 0] }),
    pk(t + 0.35, 0.15, { forearm_R: [-26, 0, 0] }, true),
    pk(t + 0.5, 0.15, { forearm_R: [-14, 0, 0] }, true),
    pk(t + dur - 0.4, 0.4, { ...ARMS_DOWN, head: [0, 0, 0] }),
  ],
  nod: (_s, _b, t) => [pk(t, 0.2, { head: [16, 0, 0] }), pk(t + 0.22, 0.2, { head: [0, 0, 0] }), pk(t + 0.45, 0.2, { head: [16, 0, 0] }, true), pk(t + 0.67, 0.25, { head: [0, 0, 0] })],
  bow: (_s, _b, t, dur) => [pk(t, 0.45, { head: [14, 0, 0], chest: [8, 0, 0] }), pk(t + dur - 0.5, 0.5, BODY_UP)],
  knock: (_s, _b, t) => {
    const up: Pose = { upper_arm_R: [-72, 0, 16], forearm_R: [-70, 0, 0] };
    const hit: Pose = { forearm_R: [-40, 0, 0] };
    return [pk(t, 0.22, up), pk(t + 0.25, 0.1, hit), pk(t + 0.37, 0.1, up), pk(t + 0.5, 0.1, hit), pk(t + 0.62, 0.1, up), pk(t + 0.9, 0.35, ARMS_DOWN)];
  },
  /** Arms stretched out with the thing, then down. */
  give: (_s, _b, t) => [pk(t, 0.35, { upper_arm_L: [-62, 0, -14], upper_arm_R: [-62, 0, 14], forearm_L: [-30, 0, 0], forearm_R: [-30, 0, 0] }), pk(t + 0.85, 0.4, ARMS_DOWN)],
  offer: (_s, _b, t, dur) => [pk(t, 0.35, { upper_arm_L: [-58, 0, -14], upper_arm_R: [-58, 0, 14], forearm_L: [-34, 0, 0], forearm_R: [-34, 0, 0] }), pk(t + dur - 0.4, 0.4, ARMS_DOWN)],
  receive: (_s, _b, t) => [pk(t, 0.35, { upper_arm_L: [-60, 0, -14], upper_arm_R: [-60, 0, 14], forearm_L: [-30, 0, 0], forearm_R: [-30, 0, 0] }), pk(t + 0.7, 0.4, ARMS_DOWN)],
  /** Reaches down to set the thing on its place. */
  put: (_s, _b, t) => [pk(t, 0.4, { upper_arm_L: [-52, 0, -14], upper_arm_R: [-52, 0, 14], forearm_L: [-12, 0, 0], forearm_R: [-12, 0, 0], head: [12, 0, 0] }), pk(t + 0.7, 0.4, { ...ARMS_DOWN, head: [0, 0, 0] })],
  hug: (_s, _b, t) => [pk(t, 0.35, { ...POSES.hug }), pk(t + 1.3, 0.4, { ...ARMS_DOWN, ...BODY_UP })],
  /** Fists on the hips. */
  angry: (_s, _b, t, dur) => [
    pk(t, 0.2, { upper_arm_L: [8, 0, -52], upper_arm_R: [8, 0, 52], forearm_L: [-70, -60, 0], forearm_R: [-70, 60, 0], head: [8, 0, 0] }),
    pk(t + Math.max(0.9, dur - 0.4), 0.4, { ...ARMS_DOWN, head: [0, 0, 0] }),
  ],
  /** Beats the davul: the arms strike in turn. */
  drum: (_s, _b, t, dur) => {
    const ks: Key[] = [];
    const n = Math.floor((dur - 0.35) / 0.5);
    for (let i = 0; i < n; i++) {
      const r = i % 2 === 0;
      ks.push(pk(t + i * 0.5, 0.1, { upper_arm_R: [r ? -30 : -56, 0, 22], forearm_R: [r ? -40 : -76, 0, 0], upper_arm_L: [r ? -56 : -30, 0, -22], forearm_L: [r ? -76 : -40, 0, 0] }, i > 0));
    }
    ks.push(pk(t + dur - 0.35, 0.35, ARMS_DOWN));
    return ks;
  },
  /** Halay: arms out to the sides at shoulder height, shoulders shimmy. */
  dance: (_s, _b, t, dur) => {
    const ks: Key[] = [pk(t, 0.3, { upper_arm_L: [0, 0, 44], upper_arm_R: [0, 0, -44], forearm_L: [-30, 0, 0], forearm_R: [-30, 0, 0] })];
    for (let at = t + 0.3, i = 0; at < t + dur - 0.6; at += 0.5, i++) ks.push(pk(at, 0.25, { chest: [0, i % 2 ? 9 : -9, 0], thigh_L: [i % 2 ? -22 : 0, 0, 0], shin_L: [i % 2 ? 30 : 0, 0, 0], thigh_R: [i % 2 ? 0 : -22, 0, 0], shin_R: [i % 2 ? 0 : 30, 0, 0] }, true));
    ks.push(pk(t + dur - 0.4, 0.4, { ...NEUTRAL }));
    return ks;
  },
  rest: (_s, _b, t) => [pk(t, 0.4, { ...NEUTRAL })],
  /** The right hand into the coat pocket, then up in front with what it took. */
  takeOut: (_s, _b, t) => [
    pk(t, 0.4, { upper_arm_R: [8, 0, 26], forearm_R: [-30, 0, 0], head: [16, 0, 0] }),
    pk(t + 0.6, 0.4, { upper_arm_R: [-40, 0, 20], forearm_R: [-60, 0, 0], head: [6, 0, 0] }),
  ],
};
GESTURES.kissHand = GESTURES.bow;
GESTURES.offerHand = GESTURES.offer;
GESTURES.fixBow = GESTURES.hug;
GESTURES.kissForehead = GESTURES.hug;
GESTURES.blowKiss = GESTURES.wave;

/**
 * A family member walks to a place (`to`) on its own legs: turns the way it goes, steps with swinging arms and
 * a light bounce in every step, then stands and turns to `face`.
 */
function rigWalk(s: State, b: Beat, t: number): ActResult {
  const to = b.to ?? [s.root.x, s.root.y, s.root.z];
  const dx = to[0] - s.root.x;
  const dz = to[2] - s.root.z;
  const dist = Math.hypot(dx, dz);
  const dir = near(s.root.rotY, (Math.atan2(dx, dz) * 180) / Math.PI);
  const steps = Math.max(2, Math.round(dist / 0.042));
  const stepT = 0.3;
  const y = s.root.y;
  const keys: Key[] = [key(t, 0.3, { root: { rotY: dir, ...upright, sit: 0 }, look: null })];
  const t0 = t + 0.22;
  for (let i = 0; i < steps; i++) {
    const l = i % 2 === 0;
    const at = t0 + i * stepT;
    keys.push(
      key(at, stepT, {
        minor: true,
        root: { x: s.root.x + (dx * (i + 1)) / steps, z: s.root.z + (dz * (i + 1)) / steps, lean: 4, tilt: l ? 2.2 : -2.2 },
        pose: {
          ...NEUTRAL,
          thigh_L: [l ? -26 : 16, 0, 0], thigh_R: [l ? 16 : -26, 0, 0],
          shin_L: [l ? 8 : 34, 0, 0], shin_R: [l ? 34 : 8, 0, 0],
          upper_arm_L: [l ? 18 : -18, 0, -30], upper_arm_R: [l ? -18 : 18, 0, 30],
          forearm_L: [l ? -10 : -26, 0, 0], forearm_R: [l ? -26 : -10, 0, 0],
        },
      }),
      key(at, stepT / 2, { minor: true, root: { y: y + 0.006 } }),
      key(at + stepT / 2, stepT / 2, { minor: true, root: { y } }),
    );
  }
  const end = t0 + steps * stepT;
  keys.push(key(end, 0.35, { pose: { ...NEUTRAL }, root: { x: to[0], z: to[2], y, rotY: b.face !== undefined ? near(dir, b.face) : dir, ...upright }, look: b.look ?? s.look }));
  return { keys, dur: end - t + 0.4 };
}

/* ---------------- toy acts ---------------- */

type ToyAct = (s: State, b: Beat, t: number, H: number) => ActResult;
const key = (t: number, dur: number, k: Partial<Key>): Key => ({ t, dur, ...k });

/** One hop on the spot (or to `to`): crouch, spring up stretched, land squashed, settle. */
function hopKeys(s: State, t: number, height: number, to?: Partial<RootState>, big = false): Key[] {
  const y = s.root.y;
  const up = big ? 1.12 : 1.07;
  return [
    key(t, 0.1, { root: { sq: 0.86 } }),
    key(t + 0.1, 0.17, { root: { y: y + height, sq: up, ...(to ? halfway(s, to) : {}) } }),
    key(t + 0.27, 0.15, { root: { y, sq: 0.9, ...(to ?? {}) } }),
    key(t + 0.42, 0.14, { root: { sq: 1 } }),
  ];
}
function halfway(s: State, to: Partial<RootState>): Partial<RootState> {
  const o: Partial<RootState> = {};
  if (to.x !== undefined) o.x = (s.root.x + to.x) / 2;
  if (to.z !== undefined) o.z = (s.root.z + to.z) / 2;
  return o;
}

const upright = { lean: 0, tilt: 0, sq: 1 };

/** An angle (degrees) that turns the short way from `from`. */
function near(from: number, to: number) {
  return from + ((((to - from) % 360) + 540) % 360) - 180;
}

export const TOY_ACTS: Record<string, ToyAct> = {
  /** Asleep in bed: lying on its back, eyes closed. */
  sleep: (_s, _b, t) => ({ keys: [key(t, 0.01, { root: { lie: 1 }, eyes: 0 })], dur: 0.01 }),
  /** Wakes up in bed: eyes open with a sleepy blink, lifts its head a little and looks around. */
  wake: (_s, b, t) => ({
    keys: [
      key(t, 0.5, { eyes: 0.5 }),
      key(t + 0.55, 0.2, { eyes: 0.1 }),
      key(t + 0.8, 0.4, { eyes: 1, look: b.look ?? 'up' }),
      key(t + 1.2, 0.8, { root: { lie: 0.8 } }),
    ],
    dur: 2.2,
  }),
  /** Jumps out of bed and lands standing beside it (`to`: where, `face`: which way). */
  hopOut: (s, b, t, H) => {
    const to = b.to ?? [s.root.x, 0, s.root.z + 0.15];
    return {
      keys: [
        key(t, 0.3, { root: { lie: 0.6 } }),
        key(t + 0.3, 0.35, { root: { x: (s.root.x + to[0]) / 2, y: Math.max(s.root.y, to[1]) + 0.12 * H, z: (s.root.z + to[2]) / 2, lie: 0.2 } }),
        key(t + 0.65, 0.3, { root: { x: to[0], y: to[1], z: to[2], lie: 0, rotY: b.face ?? s.root.rotY, sq: 0.9 }, eyes: 1, look: b.look ?? 'reader' }),
        key(t + 0.95, 0.2, { root: { sq: 1 } }),
      ],
      dur: 1.3,
    };
  },
  /** Climbs into bed and lies down (`to`: on the mattress, `face`: which way), then closes its eyes. */
  lieDown: (s, b, t, H) => {
    const to = b.to ?? [s.root.x, 0.1, s.root.z];
    return {
      keys: [
        key(t, 0.35, { root: { x: (s.root.x + to[0]) / 2, y: Math.max(s.root.y, to[1]) + 0.1 * H, z: (s.root.z + to[2]) / 2, rotY: b.face ?? s.root.rotY } }),
        key(t + 0.35, 0.4, { root: { x: to[0], y: to[1], z: to[2] } }),
        key(t + 0.8, 0.8, { root: { lie: 1 } }),
        key(t + 1.8, 1.0, { eyes: 0 }),
      ],
      dur: 2.8,
    };
  },
  /** A happy little hop. */
  hop: (s, b, t, H) => ({ keys: [...hopKeys(s, t, 0.08 * H), key(t + 0.3, 0.3, { look: b.look ?? s.look })], dur: 0.6 }),

  /** Hops along to a place (`to`), facing where it goes, then turns to `face`. */
  /** Glides to `to` in `len` seconds keeping its pose (riding a sled down the slope). */
  glideTo: (s, b, t) => {
    const to = b.to ?? [s.root.x, s.root.y, s.root.z];
    const len = b.len ?? 2;
    return { keys: [key(t, len, { root: { x: to[0], z: to[2] }, look: b.look ?? s.look })], dur: len };
  },
  /** Walks to `to` (if given) and is gone (into a car, out through a door). */
  exit: (s, b, t, H) => {
    const keys: Key[] = [];
    let at = t;
    if (b.to) {
      const walk = TOY_ACTS.walkTo(s, b, t, H);
      keys.push(...walk.keys);
      at += walk.dur;
    }
    keys.push(key(at, 0.35, { root: { show: 0 } }));
    return { keys, dur: at + 0.35 - t };
  },
  walkTo: (s, b, t, H) => {
    const to = b.to ?? [s.root.x, s.root.y, s.root.z];
    const dx = to[0] - s.root.x;
    const dz = to[2] - s.root.z;
    const dist = Math.hypot(dx, dz);
    const dir = near(s.root.rotY, (Math.atan2(dx, dz) * 180) / Math.PI);
    const n = Math.max(2, Math.round(dist / 0.05));
    const keys: Key[] = [key(t, 0.25, { root: { rotY: dir, ...upright }, look: null })];
    let at = t + 0.2;
    let cur: State = { ...s, root: { ...s.root } };
    for (let i = 1; i <= n; i++) {
      const p = { x: s.root.x + (dx * i) / n, z: s.root.z + (dz * i) / n };
      // a waddle: small quick steps, rocking from foot to foot and leaning into the walk
      const hop = hopKeys(cur, at, 0.034 * H, p).map((k, j) => (j === 1 ? { ...k, minor: true } : k));
      keys.push(...hop, key(at, 0.2, { root: { tilt: i % 2 ? 5 : -5, lean: 5 }, minor: true }));
      cur = { ...cur, root: { ...cur.root, ...p } };
      at += 0.3;
    }
    keys.push(key(at + 0.1, 0.35, { root: { x: to[0], z: to[2], rotY: b.face !== undefined ? near(dir, b.face) : dir, ...upright }, look: b.look ?? s.look }));
    return { keys, dur: at + 0.45 - t };
  },

  /** Talks: leans towards the listener and bobs as if speaking, a small step forward and back. */
  talk: (_s, b, t) => {
    const len = Math.max(1.6, b.len ?? 2.4);
    const keys: Key[] = [key(t, 0.35, { root: { lean: 6 }, look: b.look ?? b.target ?? 'reader' }), key(t + 0.1, 0.05, { root: { mo: 1 } }), key(t + len - 0.35, 0.05, { root: { mo: 0 } })];
    for (let i = 0; i < Math.floor((len - 0.8) / 0.36); i++) {
      keys.push(key(t + 0.35 + i * 0.36, 0.16, { root: { sq: 1.035, tilt: i % 2 ? 2.5 : -2.5 }, minor: true }));
      keys.push(key(t + 0.53 + i * 0.36, 0.16, { root: { sq: 0.975 }, minor: true }));
    }
    keys.push(key(t + len - 0.4, 0.4, { root: { ...upright } }));
    return { keys, dur: len };
  },

  /** Nods twice. */
  nod: (s, b, t) => ({
    keys: [
      key(t, 0.2, { root: { lean: 14 }, look: b.look ?? s.look }),
      key(t + 0.22, 0.2, { root: { lean: 0 } }),
      key(t + 0.45, 0.2, { root: { lean: 14 }, minor: true }),
      key(t + 0.67, 0.25, { root: { lean: 0 } }),
    ],
    dur: 1,
  }),

  /** Bows (sad, sorry, respectful): leans far forward, stays a moment, comes back up. */
  bow: (s, b, t) => {
    const len = Math.max(1.4, b.len ?? 1.8);
    return {
      keys: [key(t, 0.45, { root: { lean: 24, sq: 0.97 }, look: b.look ?? s.look }), key(t + len - 0.5, 0.5, { root: { ...upright } })],
      dur: len,
    };
  },

  /** Cheers: two big joyful hops, the second with a full turn. */
  cheer: (s, b, t, H) => ({
    keys: [
      key(t, 0.1, { look: b.look ?? 'reader' }),
      ...hopKeys(s, t, 0.12 * H, undefined, true),
      ...hopKeys(s, t + 0.5, 0.14 * H, undefined, true),
      key(t + 0.55, 0.4, { root: { spin: 360 } }),
      key(t + 1.0, 0.001, { root: { spin: 0 } }),
    ],
    dur: 1.1,
  }),

  /** Waves hello: rocks from side to side and gives a little hop. */
  wave: (s, b, t, H) => ({
    keys: [
      key(t, 0.2, { root: { tilt: 9 }, look: b.look ?? b.target ?? 'reader' }),
      key(t + 0.2, 0.2, { root: { tilt: -9 }, minor: true }),
      key(t + 0.4, 0.2, { root: { tilt: 9 }, minor: true }),
      key(t + 0.6, 0.2, { root: { tilt: 0 } }),
      ...hopKeys(s, t + 0.8, 0.06 * H),
    ],
    dur: 1.3,
  }),

  /** Points out or calls out something: leans towards it with a tiny hop. */
  point: (s, b, t, H) => {
    const len = b.len ?? 1.8;
    return {
      keys: [key(t, 0.3, { root: { lean: 10 }, look: b.target ?? b.look ?? 'reader' }), ...hopKeys(s, t + 0.3, 0.04 * H).map((k) => ({ ...k, root: { ...k.root, lean: 10 } })), key(t + len - 0.4, 0.4, { root: { ...upright } })],
      dur: len,
    };
  },

  /** Angry: little stomps and a shake. */
  angry: (s, b, t, H) => {
    const keys: Key[] = [key(t, 0.15, { root: { lean: 8 }, look: b.target ?? b.look ?? s.look })];
    for (let i = 0; i < 6; i++) keys.push(key(t + 0.15 + i * 0.11, 0.11, { root: { tilt: i % 2 ? -6 : 6, y: s.root.y + (i % 2 ? 0 : 0.02 * H), sq: i % 2 ? 0.94 : 1.03 }, minor: true }));
    keys.push(key(t + 0.85, 0.3, { root: { ...upright, y: s.root.y } }));
    return { keys, dur: b.len ?? 1.6 };
  },

  /** Knocks on a door: two quick leans towards it. */
  knock: (_s, b, t) => ({
    keys: [
      key(t, 0.2, { root: { lean: 6 }, look: b.target ?? b.look }),
      key(t + 0.25, 0.1, { root: { lean: 14 } }),
      key(t + 0.37, 0.1, { root: { lean: 6 } }),
      key(t + 0.5, 0.1, { root: { lean: 14 } }),
      key(t + 0.62, 0.1, { root: { lean: 6 } }),
      key(t + 0.9, 0.35, { root: { ...upright } }),
    ],
    dur: 1.3,
  }),

  /** Turns to face a direction (degrees) with a little hop. */
  turn: (s, b, t, H) => ({ keys: [...hopKeys(s, t, 0.035 * H, { rotY: near(s.root.rotY, b.face ?? 0) }), key(t, 0.4, { look: b.look ?? s.look })], dur: 0.6 }),

  /** Gives away what it holds (or, with `target`, takes that out first): leans towards the other, lets go. */
  give: (_s, b, t) => ({
    keys: [
      ...(b.target ? [key(t, 0.05, { hold: b.target })] : []),
      key(t, 0.35, { root: { lean: 12 }, look: b.look ?? b.target }),
      key(t + 0.5, 0.05, { hold: null }),
      key(t + 0.9, 0.4, { root: { ...upright } }),
    ],
    dur: 1.3,
  }),

  /** Takes something (`target`): it arrives in the hands, then a pleased little hop. */
  receive: (s, b, t, H) => ({
    keys: [key(t, 0.3, { root: { lean: 6 }, look: b.look ?? s.look }), key(t + 0.55, 0.05, { hold: b.target ?? null }), key(t + 0.6, 0.3, { root: { lean: 0 } }), ...hopKeys(s, t + 1.3, 0.05 * H)],
    dur: 1.8,
  }),

  /** Holds out what it has: leans forward with two small bobs. */
  offer: (_s, b, t) => {
    const len = b.len ?? 2.2;
    return {
      keys: [
        ...(b.target ? [key(t, 0.05, { hold: b.target })] : []),
        key(t, 0.35, { root: { lean: 12 }, look: b.look ?? (b.target ? undefined : b.target) }),
        key(t + 0.5, 0.2, { root: { sq: 1.04 }, minor: true }),
        key(t + 0.7, 0.2, { root: { sq: 0.98 }, minor: true }),
        key(t + len - 0.4, 0.4, { root: { ...upright } }),
      ],
      dur: len,
    };
  },

  /** Puts down what it holds: bends, lets go, straightens. */
  put: (_s, b, t) => ({
    keys: [key(t, 0.4, { root: { lean: 22, sq: 0.95 }, look: b.look ?? 'down' }), key(t + 0.45, 0.05, { hold: PUT_DOWN }), key(t + 0.7, 0.4, { root: { ...upright }, look: b.look ?? null })],
    dur: 1.1,
  }),

  /** A hug: leans towards the other and squeezes (squash) twice. */
  hug: (_s, b, t) => ({
    keys: [
      key(t, 0.3, { root: { lean: 10 }, look: b.target }),
      key(t + 0.35, 0.2, { root: { sq: 0.92 } }),
      key(t + 0.6, 0.2, { root: { sq: 1.02 } }),
      key(t + 0.85, 0.2, { root: { sq: 0.92 } }),
      key(t + 1.3, 0.4, { root: { ...upright }, look: b.look ?? b.target }),
    ],
    dur: 1.7,
  }),

  /** A turn all the way round with a hop. */
  spin: (s, b, t, H) => ({ keys: [...hopKeys(s, t, 0.08 * H, undefined, true), key(t + 0.05, 0.4, { root: { spin: 360 } }), key(t + 0.6, 0.001, { root: { spin: 0 }, look: b.look ?? s.look })], dur: 0.7 }),

  /** Raises a hand to speak: stretches up tall on tiptoe with a little bounce. */
  raise: (s, b, t, H) => ({
    keys: [
      key(t, 0.25, { root: { sq: 1.1, tilt: -5, y: s.root.y + 0.02 * H }, look: b.look ?? b.target ?? 'reader' }),
      key(t + 0.3, 0.15, { root: { sq: 1.05 }, minor: true }),
      key(t + 0.45, 0.15, { root: { sq: 1.1 }, minor: true }),
      key(t + (b.len ?? 1.4) - 0.35, 0.35, { root: { ...upright, y: s.root.y } }),
    ],
    dur: b.len ?? 1.4,
  }),

  /** Halay steps: side step, side step back with a shoulder shimmy and a little hop, again and again. */
  dance: (s, b, t, H) => {
    const len = b.len ?? 4;
    const keys: Key[] = [key(t, 0.2, { look: b.look ?? s.look })];
    const x = s.root.x;
    let at = t;
    for (let i = 0; at < t + len - 0.5; i++) {
      const side = i % 2 ? 0 : 0.03;
      keys.push(...hopKeys({ ...s, root: { ...s.root, x: i % 2 ? x + 0.03 : x } }, at, 0.035 * H, { x: x + side }));
      keys.push(key(at + 0.05, 0.2, { root: { tilt: i % 2 ? 7 : -7, lean: 4 }, minor: true }));
      at += 0.5;
    }
    keys.push(key(at, 0.35, { root: { x, ...upright } }));
    return { keys, dur: at + 0.35 - t };
  },

  /** Plays the davul: bobs on every beat. */
  drum: (s, b, t) => {
    const len = b.len ?? 4;
    const keys: Key[] = [key(t, 0.2, { root: { lean: 6 }, look: b.look ?? s.look })];
    for (let i = 0; i < Math.floor(len / 0.5); i++) {
      keys.push(key(t + i * 0.5, 0.08, { root: { sq: 0.92, tilt: i % 2 ? 4 : -4 } }));
      keys.push(key(t + i * 0.5 + 0.1, 0.2, { root: { sq: 1 }, minor: true }));
    }
    keys.push(key(t + len, 0.35, { root: { ...upright } }));
    return { keys, dur: len + 0.35 };
  },

  /**
   * Uses the thing in its hands over `to` ([sideways, up, forwards] in its heights, from where it holds it):
   * `style` "tap" (a brush tapped over the water: drops), "shake" (shaken hard from side to side), "draw" (small
   * strokes with the biz), "lay" (a paper laid flat on the water, then held there), "lift" (raised up to show,
   * tipped towards the reader), "ear" (a phone held up to the ear). `swap` changes what it holds halfway (the blank paper comes up with the pattern).
   */
  useTool: (_s, b, t) => {
    const to = b.to ?? [0.24, 0, 0.32];
    const style = b.style ?? 'tap';
    const len = b.len ?? 1.6;
    const at = { tx: to[0], ty: to[1], tz: to[2] };
    const keys: Key[] = [key(t, 0.4, { root: { ...at, lean: style === 'lift' || style === 'eat' ? 0 : style === 'knead' ? 24 : 10, tp: style === 'lift' ? 70 : style === 'lay' ? 0 : 15 }, look: b.look ?? (style === 'lift' ? 'reader' : 'down') })];
    const t0 = t + 0.4;
    if (style === 'tap') {
      const n = Math.max(2, Math.round(len / 0.32));
      for (let i = 0; i < n; i++) {
        keys.push(key(t0 + i * 0.32, 0.12, { root: { ty: to[1] - 0.05, tp: 28 }, minor: true }));
        keys.push(key(t0 + i * 0.32 + 0.12, 0.2, { root: { ty: to[1], tp: 15 }, minor: true }));
      }
    } else if (style === 'shake') {
      const n = Math.max(3, Math.round(len / 0.13));
      for (let i = 0; i < n; i++) keys.push(key(t0 + i * 0.13, 0.13, { root: { tx: to[0] + (i % 2 ? -0.07 : 0.07), tr: i % 2 ? -30 : 30 }, minor: true }));
      keys.push(key(t0 + n * 0.13, 0.15, { root: { tx: to[0], tr: 0 } }));
    } else if (style === 'draw') {
      const n = Math.max(2, Math.round(len / 0.35));
      for (let i = 0; i < n; i++) keys.push(key(t0 + i * 0.35, 0.35, { root: { tx: to[0] + (i % 2 ? -0.05 : 0.05), tz: to[2] + (i % 3 === 1 ? -0.04 : 0.02) }, minor: true }));
    } else if (style === 'lay') {
      keys.push(key(t0, 0.5, { root: { ty: to[1] - 0.04 } }));
    } else if (style === 'ear') {
      // a phone held to the ear while talking
      keys[0] = key(t, 0.4, { root: { ...at, lean: 0, tp: 0, tr: 0 }, look: b.look ?? 'reader' });
    }
    if (b.swap) keys.push(key(t0 + len * 0.5, 0.05, { hold: b.swap }));
    if (style === 'ear' && b.hangUp) {
      // the call is over: the phone comes down in front of the chest, a look and a tap on it, and it goes away
      keys.push(key(t0 + len, 0.4, { root: { tx: 0.06, ty: -0.08, tz: 0.06, tp: 50, tr: 0, lean: 6 }, look: 'down' }));
      keys.push(key(t0 + len + 0.9, 0.05, { hold: null }));
      keys.push(key(t0 + len + 0.95, 0.4, { root: { tx: 0, ty: 0, tz: 0, tp: 0, tr: 0, lean: 0 }, look: b.look ?? null }));
      return { keys, dur: len + 1.75 };
    }
    const end = t0 + len;
    if (!b.keep) keys.push(key(end, 0.45, { root: { tx: 0, ty: 0, tz: 0, tp: 0, tr: 0, lean: 0 }, look: b.look ?? null }));
    return { keys, dur: end - t + (b.keep ? 0 : 0.45) };
  },
  /** Bends down low over something on the ground (freeing a foal's leg) for `len` seconds, then stands up. */
  bend: (s, b, t) => {
    const len = b.len ?? 2;
    return {
      keys: [
        key(t, 0.5, { root: { lean: 34, sq: 0.86 }, look: b.look ?? 'down' }),
        key(t + 0.6, 0.4, { root: { lean: 28 }, minor: true }),
        key(t + 1.0, 0.4, { root: { lean: 36 }, minor: true }),
        key(t + 0.5 + len, 0.5, { root: { lean: 0, sq: 1 }, look: b.look ?? s.look }),
      ],
      dur: len + 1,
    };
  },
  /** Puts on an apron: a little hop and it is on. */
  wearApron: (s, b, t, H) => ({ keys: [key(t, 0.3, { look: b.look ?? s.look }), key(t + 0.25, 0.05, { root: { apron: 1 } }), ...hopKeys(s, t + 0.2, 0.05 * H)], dur: 0.8 }),

  /**
   * Comes in: steps out from behind a door or a wall where it was hidden (cast `hidden`), with a little hop,
   * then walks to `to` if given.
   */
  enter: (s, b, t, H) => {
    // `target`: comes in already carrying it (a tray brought from inside)
    const keys: Key[] = [
      ...(b.target ? [key(t - 0.04, 0.01, { hold: b.target })] : []),
      key(t, 0.35, { root: { show: 1 }, look: b.look ?? s.look }),
      ...hopKeys(s, t + 0.1, 0.05 * H),
    ];
    let dur = 0.6;
    if (b.to) {
      const walk = TOY_ACTS.walkTo({ ...s, root: { ...s.root, show: 1 } }, b, t + 0.6, H);
      keys.push(...walk.keys);
      dur += walk.dur;
    }
    return { keys, dur };
  },
  /**
   * Sits down on a seat: hops onto it (`to`: the place, its y the seat's height above the page minus the hips'
   * height), turns to `face` and sits. Without `to` it sits where it is.
   */
  sit: (s, b, t, H) => {
    const to = b.to ? { x: b.to[0], y: b.to[1], z: b.to[2] } : {};
    const face = b.face !== undefined ? near(s.root.rotY, b.face) : s.root.rotY;
    return {
      keys: [key(t, 0.2, { root: { rotY: face }, look: b.look ?? s.look }), ...hopKeys(s, t + 0.15, 0.1 * H, { ...to, rotY: face }), key(t + 0.4, 0.05, { root: { sit: 1, ...(b.style === 'car' ? { inCar: 1 } : {}) } })],
      dur: 0.8,
    };
  },
  /** Stands up from a seat and hops down to `to` (or just in front). */
  stand: (s, b, t, H) => {
    const to = b.to ? { x: b.to[0], y: b.to[1], z: b.to[2] } : { y: 0 };
    return { keys: [key(t, 0.05, { root: { sit: 0, inCar: 0 } }), ...hopKeys(s, t + 0.05, 0.08 * H, to), key(t + 0.5, 0.3, { look: b.look ?? s.look })], dur: 0.8 };
  },

  /** Takes something (`target`) out of a pocket: looks down, the hand goes to the side, and it is in the hand. */
  takeOut: (s, b, t) => ({
    keys: [key(t, 0.35, { root: { tilt: -4 }, look: 'down' }), key(t + 0.55, 0.05, { hold: b.target ?? null }), key(t + 0.65, 0.35, { root: { tilt: 0 }, look: b.look ?? s.look })],
    dur: 1.1,
  }),
  /** Back upright. */
  rest: (_s, b, t) => ({ keys: [key(t, 0.4, { root: { ...upright }, look: b.look ?? null })], dur: 0.4 }),
  /** Named poses mean nothing to a toy; it just stands up straight and looks. */
  pose: (_s, b, t) => ({ keys: [key(t, 0.4, { root: { ...upright }, look: b.look })], dur: b.len ?? 0.6 }),
};
TOY_ACTS.twirl = TOY_ACTS.spin;
TOY_ACTS.kissHand = TOY_ACTS.bow;
TOY_ACTS.offerHand = TOY_ACTS.offer;
TOY_ACTS.fixBow = TOY_ACTS.hug;
TOY_ACTS.kissForehead = TOY_ACTS.hug;
TOY_ACTS.blowKiss = TOY_ACTS.wave;
