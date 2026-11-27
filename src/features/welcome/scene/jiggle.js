// Spring "jiggle" bones for the welcome companions.
// Simulated in the companion's slot frame, so the carousel turning doesn't shake them; only the character's own motion does.
import * as THREE from 'three';

// swing: the bone pivots on its origin while a tip, out along the vertices it moves, lags on a spring, pulled by gravity.
// shift: the bone slides on a spring, like soft tissue; the skin weights decide which flesh follows.
// hz = natural frequency, damp = damping ratio, max = radians (swing) or metres (shift), reached softly rather than as a wall.
// gravity = how much of a head tilt the hair gives back to hanging down (0 = rigid, 1 = hangs straight).
export const PRESETS = {
  hair:   { mode: 'swing', hz: 1.5, damp: .25, max: .5,  gravity: .3 },
  hat:    { mode: 'swing', hz: 1.1, damp: .18, max: .55, gravity: .45 },
  sleeve: { mode: 'swing', hz: 2,   damp: .3,  max: .3,  gravity: .15 },
  breast: { mode: 'shift', hz: 2.8, damp: .18, max: .03 },
  seat:   { mode: 'shift', hz: 3.2, damp: .22, max: .02 },
  thigh:  { mode: 'shift', hz: 4,   damp: .25, max: .012 },
};
// Every swing tip sits this far from its pivot, so a 2 cm tuft and a long hat tip lag through the same angle for the same motion,
// as a real pendulum does; the tuft's own length would turn a few millimetres of lag into a pinned 30°.
const TIP = .12;
const KIND = [[/^(secondary_)?hair/, 'hair'], [/^hat_tip/, 'hat'], [/^secondary_sleeve/, 'sleeve'], [/^breast/, 'breast'], [/^hip_soft/, 'seat']];
const OWNER = { breast: /^(chest|spine\d?|breast[LR])$/, seat: /^(hips|pelvis|thigh[LR]|hip_soft[LR])$/ };
const DOWN = new THREE.Vector3(0, -1, 0);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function skinned(root) { const out = []; root.traverse((o) => { if (o.isSkinnedMesh) out.push(o); }); return out; }

// Centre of the vertices `bone` moves (weight >= min), in world space at rest.
function weightedCentre(meshes, bone, min) {
  const c = new THREE.Vector3(), v = new THREE.Vector3(); let sum = 0;
  for (const m of meshes) {
    const j = m.skeleton.bones.indexOf(bone); if (j < 0) continue;
    const pos = m.geometry.attributes.position, si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight;
    for (let i = 0; i < pos.count; i++) for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w < min || si.getComponent(i, k) !== j) continue;
      c.addScaledVector(v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld), w); sum += w;
    }
  }
  return sum > 0 ? c.divideScalar(sum) : null;
}

// A new bone under `parent` at `world`; at rest it deforms exactly like its parent (inverse = local⁻¹ · parent inverse).
function addBone(meshes, parent, name, world) {
  const b = new THREE.Bone(); b.name = name;
  parent.add(b); b.position.copy(parent.worldToLocal(world.clone()));
  b.updateMatrixWorld(true);
  const lInv = new THREE.Matrix4().makeTranslation(-b.position.x, -b.position.y, -b.position.z);
  for (const m of meshes) {
    const sk = m.skeleton, p = sk.bones.indexOf(parent); if (p < 0) continue;
    m.bind(new THREE.Skeleton([...sk.bones, b], [...sk.boneInverses, lInv.clone().multiply(sk.boneInverses[p])]), m.bindMatrix);
  }
  return b;
}

// Raises `bone`'s weight to weightAt(vertex) where that's higher, taking the difference evenly from the vertex's other bones.
// Only vertices whose main bone matches `owner` are touched, so hands, hair and the other leg resting nearby stay put.
function paint(meshes, bone, owner, weightAt) {
  const v = new THREE.Vector3(), idx = [0, 0, 0, 0], w = [0, 0, 0, 0];
  for (const m of meshes) {
    const bones = m.skeleton.bones, j = bones.indexOf(bone); if (j < 0) continue;
    const pos = m.geometry.attributes.position, si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight;
    for (let i = 0; i < pos.count; i++) {
      for (let k = 0; k < 4; k++) { idx[k] = si.getComponent(i, k); w[k] = sw.getComponent(i, k); }
      let main = 0; for (let k = 1; k < 4; k++) if (w[k] > w[main]) main = k;
      if (!owner.test(bones[idx[main]].name)) continue;
      const f = weightAt(v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
      let s = idx.findIndex((x, k) => x === j && w[k] > 0);
      const had = s >= 0 ? w[s] : 0;
      if (f <= had) continue;
      if (s < 0) {
        s = w.indexOf(Math.min(...w));
        const drop = w[s]; w[s] = 0;
        if (drop > 0) for (let k = 0; k < 4; k++) w[k] /= 1 - drop;
      }
      const keep = (1 - f) / (1 - had);
      for (let k = 0; k < 4; k++) if (k !== s) w[k] *= keep;
      idx[s] = j; w[s] = f;
      for (let k = 0; k < 4; k++) { si.setComponent(i, k, idx[k]); sw.setComponent(i, k, w[k]); }
    }
    si.needsUpdate = sw.needsUpdate = true;
  }
}

// root must be at rest. thighs: add a soft bone per thigh. boost: soft bones (by name) whose rig weights are too faint to show.
export function makeJiggle(root, frame, { thighs = false, boost = null } = {}) {
  root.updateWorldMatrix(true, true);
  const meshes = skinned(root), byName = {};
  root.traverse((o) => { if (o.isBone) byName[o.name] = o; });
  const wp = (b) => b.getWorldPosition(new THREE.Vector3());
  const legLen = byName.thighL && byName.shinL ? wp(byName.thighL).distanceTo(wp(byName.shinL)) : .4;
  const found = [];
  for (const b of Object.values(byName)) { const k = KIND.find(([re]) => re.test(b.name)); if (k) found.push([b, k[1]]); }

  for (const [b, kind] of found) {
    if (!boost?.test(b.name) || !OWNER[kind]) continue;
    const c = weightedCentre(meshes, b, .01); if (!c) continue;
    const r = (kind === 'breast' ? .2 : .26) * legLen, peak = kind === 'breast' ? .7 : .65;
    paint(meshes, b, OWNER[kind], (v) => peak * (1 - smooth(.4, 1, v.distanceTo(c) / r)));
  }
  if (thighs) for (const S of ['L', 'R']) {
    const t = byName[`thigh${S}`], sh = byName[`shin${S}`]; if (!t || !sh) continue;
    const a = wp(t), ax = wp(sh).sub(a), l2 = ax.lengthSq();
    const b = addBone(meshes, t, `jiggle_thigh${S}`, a.clone().addScaledVector(ax, .4));
    const along = new THREE.Vector3();
    paint(meshes, b, new RegExp(`^thigh${S}$`), (v) => { const u = along.copy(v).sub(a).dot(ax) / l2; return .55 * smooth(.08, .28, u) * (1 - smooth(.62, .85, u)); });
    found.push([b, 'thigh']);
  }

  frame.updateWorldMatrix(true, false);
  const fq = frame.getWorldQuaternion(new THREE.Quaternion()).invert();
  const list = found.map(([bone, kind]) => {
    const p = PRESETS[kind], w = 2 * Math.PI * p.hz;
    const j = { ...p, bone, k: w * w, c: 2 * p.damp * w, restPos: bone.position.clone(), restQuat: bone.quaternion.clone(), restScale: bone.scale.clone(),
      p: new THREE.Vector3(), v: new THREE.Vector3(), prev: new THREE.Vector3(), init: false };
    if (p.mode === 'swing') {
      const c = weightedCentre(meshes, bone, .2); if (!c) return null;
      const o = wp(bone);
      j.tail = bone.worldToLocal(c.sub(o).setLength(TIP).add(o));
      // Down in the bone's frame at rest; only the change from it acts, so the authored rest shape doesn't sag.
      j.gRest = DOWN.clone().applyQuaternion(fq.clone().multiply(bone.getWorldQuaternion(new THREE.Quaternion())).invert());
    }
    return j;
  }).filter(Boolean);

  const _m = new THREE.Matrix4(), _fi = new THREE.Matrix4(), _fq = new THREE.Quaternion(), _q = new THREE.Quaternion(), _pq = new THREE.Quaternion();
  const A = new THREE.Vector3(), vA = new THREE.Vector3(), tgt = new THREE.Vector3(), g = new THREE.Vector3(), acc = new THREE.Vector3(), d = new THREE.Vector3();
  const piv = new THREE.Vector3(), d1 = new THREE.Vector3(), d2 = new THREE.Vector3(), _s = new THREE.Vector3(), _t = new THREE.Vector3();
  return {
    springs: list,
    update(dt) {
      if (!(dt > 0)) return;
      frame.updateWorldMatrix(true, true);
      _fi.copy(frame.matrixWorld).invert(); frame.getWorldQuaternion(_fq);
      const n = Math.ceil(dt * 240), h = dt / n;
      for (const j of list) {
        const { bone } = j;
        // Where the bone would be with no jiggle (its rest offset under the animated parent), in the slot frame.
        _m.compose(j.restPos, j.restQuat, j.restScale).premultiply(bone.parent.matrixWorld).premultiply(_fi);
        if (j.mode === 'swing') A.copy(j.tail).applyMatrix4(_m); else A.setFromMatrixPosition(_m);
        if (!j.init || dt > .2) { j.p.copy(A); j.v.set(0, 0, 0); j.prev.copy(A); j.init = true; }
        g.set(0, 0, 0);
        if (j.gravity) { _m.decompose(_t, _q, _s); g.copy(j.gRest).applyQuaternion(_q).negate().add(DOWN).multiplyScalar(j.gravity * TIP); }
        vA.copy(A).sub(j.prev).divideScalar(dt);
        for (let i = 1; i <= n; i++) {
          tgt.lerpVectors(j.prev, A, i / n).add(g);
          acc.copy(j.p).sub(tgt).multiplyScalar(-j.k).addScaledVector(d.copy(j.v).sub(vA), -j.c);
          j.v.addScaledVector(acc, h); j.p.addScaledVector(j.v, h);
        }
        j.prev.copy(A);
        // The state may travel to twice max; what's shown eases into max (tanh), so hard landings squash softly instead of hitting a stop.
        const lim = 2 * j.max;
        if (j.mode === 'shift') {
          d.copy(j.p).sub(A);
          if (d.length() > lim) {
            d.setLength(lim); j.p.copy(A).add(d);
            d1.copy(d).normalize(); const out = d2.copy(j.v).sub(vA).dot(d1); if (out > 0) j.v.addScaledVector(d1, -out);
          }
          const len = d.length(); if (len > 1e-9) d.multiplyScalar(j.max * Math.tanh(len / j.max) / len);
          bone.position.copy(bone.parent.worldToLocal(d.add(A).applyMatrix4(frame.matrixWorld)));
          bone.quaternion.copy(j.restQuat);
        } else {
          piv.setFromMatrixPosition(_m);
          d1.copy(A).sub(piv); const len = d1.length(); d1.divideScalar(len);
          d2.copy(j.p).sub(piv).normalize();
          _q.setFromUnitVectors(d1, d2);
          let ang = d1.angleTo(d2);
          const over = ang > lim;
          if (over) { _q.slerp(_pq.identity(), 1 - lim / ang); ang = lim; }
          // Keep the tip at its length from the pivot and drop the speed along the bone (and outward, at the limit).
          d2.copy(d1).applyQuaternion(_q); j.p.copy(piv).addScaledVector(d2, len);
          j.v.addScaledVector(d2, -d.copy(j.v).sub(vA).dot(d2));
          if (over) { _s.copy(d2).sub(d1); _s.addScaledVector(d2, -_s.dot(d2)).normalize(); const out = d.copy(j.v).sub(vA).dot(_s); if (out > 0) j.v.addScaledVector(_s, -out); }
          if (ang > 1e-6) _q.slerp(_pq.identity(), 1 - j.max * Math.tanh(ang / j.max) / ang);
          _q.premultiply(_fq).multiply(_pq.copy(_fq).invert());
          bone.parent.getWorldQuaternion(_pq);
          bone.quaternion.copy(_pq).invert().multiply(_q).multiply(_pq).multiply(j.restQuat);
          bone.position.copy(j.restPos);
        }
      }
    },
  };
}
