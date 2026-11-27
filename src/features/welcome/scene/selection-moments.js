import * as THREE from 'three';
import { buildMushroom } from './mushroom-model.js';
import { makeAngelMoment } from './angel-moment.js';
import { makeSukiSkullAura } from './suki-skull-aura.js';
import { makeJesterConceptsMoment as makeJesterMoment } from './jester-concepts.js';

const TAU = Math.PI * 2;
const clamp = (x) => Math.max(0, Math.min(1, x));
const smooth = (a, b, t) => { const k = clamp((t - a) / (b - a)); return k * k * (3 - 2 * k); };
const decay = (t, at, rate) => t < at ? 0 : Math.exp(-(t - at) / rate);
const hash = (i) => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

export function makeSelectionMoments(api) {
  const angel = makeAngelMoment(api);
  const jester = makeJesterMoment(api);
  const { scene, renderer, camera, cam, ch, R, canvas, fx, o, b, base,
    setAnim, endChoose, sizeFx, view, toPx, glyphPass, impact, cover,
    getSword } = api;
  const state = { kind: '', burstAt: 0, endAt: 0, trail: [], snapshot: document.createElement('canvas') };
  const point = new THREE.Vector3(), right = new THREE.Vector3(), left = new THREE.Vector3();
  const direction = new THREE.Vector3(), normal = new THREE.Vector3(), axis = new THREE.Vector3();
  const rotation = new THREE.Quaternion(), basis = new THREE.Matrix4();
  const gripAxis = new THREE.Vector3(), faceAxis = new THREE.Vector3();
  let mushroom = null, skullAura = null;

  function begin(s, kind, clip, burstAt, endAt) {
    if (!s.actions[clip]) return false;
    Object.assign(state, { kind, burstAt, endAt, trail: [], captured: false });
    Object.assign(ch, { t: 0, hold: null, s, tok: api.token(), P: null, u: null });
    ch.fired.clear(); ch.cam0[0].copy(cam.pos); ch.cam0[1].copy(cam.look);
    s.selectionDriven = true; s.fx = 0; s.fy = 0; s.pivot.rotation.y = 0;
    s.mixer.stopAllAction(); s.current = null;
    setAnim(s, clip, { once: true, fade: 0 });
    s.after = null; s.mixer.setTime(0); s.model.updateMatrixWorld(true);
    sizeFx(); fx.classList.remove('impact'); fx.classList.add('on');
    o.clearRect(0, 0, ...[view().W, view().H]);
    return true;
  }

  function sample(s, t) {
    s.current.paused = false; s.current.enabled = true;
    s.mixer.setTime(Math.min(t, s.current.getClip().duration));
    s.model.updateMatrixWorld(true);
  }

  function clock(dt) {
    ch.t = ch.hold ?? ch.t + dt;
    if (ch.t >= state.burstAt) fx.classList.add('impact');
    if (ch.t >= state.endAt) { endChoose(true); return false; }
    return true;
  }

  function shake(t, at, amount) {
    const k = decay(t, at, .12);
    cam.pos.x += Math.sin(t * 151) * amount * k;
    cam.pos.y += Math.sin(t * 113 + 2) * amount * .6 * k;
    cam.look.x += Math.sin(t * 137) * amount * .2 * k;
  }

  function swordPose() {
    const s = ch.s, sword = getSword();
    const hand = s.model.getObjectByName('handR');
    hand.getWorldPosition(right); hand.getWorldQuaternion(rotation);
    direction.copy(gripAxis).applyQuaternion(rotation).normalize();
    normal.copy(faceAxis).applyQuaternion(rotation).normalize();
    normal.addScaledVector(direction, -normal.dot(direction)).normalize();
    axis.crossVectors(direction, normal).normalize();
    basis.makeBasis(axis, direction, normal);
    sword.group.position.copy(right);
    sword.group.quaternion.setFromRotationMatrix(basis);
    sword.group.updateMatrixWorld(true);
  }

  function startSuki(s) {
    if (!getSword().ready || !s.model.getObjectByName('handR') || !s.model.getObjectByName('handL')) return false;
    if (!begin(s, 'suki', 'GreatSwordSlash', 1.49, 2.6)) return false;
    const sword = getSword();
    s.model.getObjectByName('handR').getWorldPosition(right);
    s.model.getObjectByName('handL').getWorldPosition(left);
    s.model.getObjectByName('handR').getWorldQuaternion(rotation).invert();
    gripAxis.subVectors(left, right).normalize().applyQuaternion(rotation);
    faceAxis.set(0, 0, 1).applyQuaternion(rotation);
    sword.group.scale.setScalar(1.3); scene.add(sword.group);
    sword.clip.constant = .02;
    sword.motes.material.uniforms.uTime.value = -10;
    sword.ring.color.set('#ff6575');
    sword.material.envMapIntensity = 8;
    // Sample the authored swing once; the ribbon follows the weapon even when scrubbing backwards.
    for (let i = 0; i <= 108; i++) {
      const t = i / 60;
      sample(s, t); swordPose();
      state.trail.push({ t,
        tip: sword.mesh.localToWorld(new THREE.Vector3(.019, .012, 0)),
        heel: sword.mesh.localToWorld(new THREE.Vector3(.019, .52, 0)) });
    }
    sample(s, 0); swordPose();
    skullAura ??= makeSukiSkullAura(scene);
    skullAura.bind(state.trail, state.burstAt, point.set(.12, 1.44, R + 7.68));
    skullAura.update(0);
    return true;
  }

  function updateSuki(dt) {
    if (!clock(dt)) return;
    const t = ch.t, s = ch.s;
    sample(s, Math.min(t, state.burstAt)); swordPose();
    const k = smooth(0, .22, t), burst = smooth(state.burstAt, state.burstAt + .5, t);
    cam.pos.lerpVectors(ch.cam0[0], point.set(.12, 1.44, R + 7.2), k);
    cam.look.lerpVectors(ch.cam0[1], point.set(0, 1.3, R), k);
    cam.pos.z += .48 * burst;
    shake(t, state.burstAt, .13);
    const sword = getSword();
    sword.clip.constant = THREE.MathUtils.lerp(-1.1, .02, smooth(0, .2, t));
    sword.ring.color.setRGB(1 + decay(t, state.burstAt, .14) * 3, .18, .24);
    sword.mesh.localToWorld(point.set(.019, .38, 0));
    api.glow.position.copy(point); api.glow.color.set('#ff3b46');
    api.glow.intensity = 1.2 + 9 * decay(t, state.burstAt, .1);
    skullAura.update(t);
  }

  function drawRibbon(t) {
    const { S } = view();
    const path = state.trail.filter((p) => p.t <= t && p.t >= t - .1);
    if (path.length < 2 || t > state.burstAt + .06) return;
    o.save(); o.globalCompositeOperation = 'lighter';
    for (let i = 1; i < path.length; i++) {
      const a = toPx(path[i - 1].tip), b = toPx(path[i].tip);
      const c = toPx(path[i].heel), d = toPx(path[i - 1].heel);
      const weight = i / path.length;
      o.fillStyle = `rgba(255,45,65,${weight * .42})`;
      o.beginPath(); o.moveTo(...a); o.lineTo(...b); o.lineTo(...c); o.lineTo(...d); o.closePath(); o.fill();
      o.strokeStyle = `rgba(255,241,236,${weight * .92})`; o.lineWidth = 2.4 * S;
      o.beginPath(); o.moveTo(...a); o.lineTo(...b); o.stroke();
    }
    o.restore();
  }

  function makeMushroom() {
    if (!mushroom) mushroom = buildMushroom(scene.environment);
    return mushroom;
  }

  function startMushroom(s) {
    if (!begin(s, 'mxshy', 'CastSpell', 2.32, 3.55)) return false;
    const m = makeMushroom(); scene.add(m.group);
    m.group.position.set(.65, 0, R - .8); m.group.visible = true;
    return true;
  }

  function updateMushroom(dt) {
    if (!clock(dt)) return;
    const t = ch.t, m = mushroom;
    sample(ch.s, t);
    const grow = smooth(.58, 1.92, t), charge = smooth(1.8, state.burstAt, t);
    const recoil = decay(t, state.burstAt, .18), burst = Math.max(0, t - state.burstAt);
    const k = smooth(.15, 1.65, t);
    cam.pos.lerpVectors(ch.cam0[0], point.set(-.24, 1.6, R + 7.6), k);
    cam.look.lerpVectors(ch.cam0[1], point.set(.26, 1.55, R - .3), k);
    cam.pos.z += .5 * smooth(state.burstAt, state.burstAt + .4, t);
    const rumble = charge * .009 * (1 - smooth(state.burstAt, state.burstAt + .04, t));
    cam.pos.x += Math.sin(t * 83) * rumble;
    shake(t, state.burstAt, .18);
    m.update(t, charge);
    m.shards.visible = t >= state.burstAt;
    for (const p of m.pieces) {
      p.mesh.position.copy(p.dir).multiplyScalar(.25 + burst * p.speed).add(point.set(0, 1.65 - burst * burst * 2, 0));
      p.mesh.rotation.set(burst * p.spin, burst * p.spin * .7, burst * 3);
      p.mesh.scale.setScalar(p.size * (1 - smooth(.12, .65, burst)));
    }
    point.set(.65, 2.2, R + .7); api.glow.position.copy(point);
    api.glow.color.set('#ff8fc0'); api.glow.intensity = 2 * grow + charge * 3 + recoil * 18;
  }

  function drawMushroomCharge(t) {
    const { W, H, S } = view(), m = mushroom;
    if (t < .45 || t >= state.burstAt) return;
    const [x, y] = toPx(point.set(m.group.position.x, .02, m.group.position.z));
    const k = smooth(.45, 1.3, t), radius = 105 * S * k;
    o.save(); o.translate(x, y); o.scale(1, .25); o.rotate(-t * .4);
    o.strokeStyle = `rgba(159,232,228,${k * .8})`; o.lineWidth = 2 * S;
    for (const scale of [1, .78]) { o.beginPath(); o.arc(0, 0, radius * scale, 0, TAU); o.stroke(); }
    o.font = `500 ${14 * S}px "JetBrains Mono"`; o.fillStyle = '#ecb9d4'; o.textAlign = 'center';
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * TAU;
      o.save(); o.translate(Math.cos(a) * radius * .89, Math.sin(a) * radius * .89); o.rotate(a + Math.PI / 2);
      o.fillText('AEKNRX0479#%&@+='[i], 0, 0); o.restore();
    }
    o.restore();
    const amount = smooth(1.6, state.burstAt, t) * .38;
    if (amount > 0 && ch.hold === null) { b.drawImage(canvas, 0, 0, W, H); glyphPass(t, amount, amount * .25); }
  }

  function drawTransition(t) {
    const { W, H, S } = view(), at = state.burstAt, k = t - at;
    o.setTransform(1, 0, 0, 1, 0, 0); o.globalAlpha = 1; o.globalCompositeOperation = 'source-over';
    o.clearRect(0, 0, W, H);
    if (k < 0) {
      if (state.kind === 'suki') drawRibbon(t); else drawMushroomCharge(t);
      return;
    }
    if (!state.captured) {
      state.snapshot.width = W; state.snapshot.height = H;
      state.snapshot.getContext('2d').drawImage(canvas, 0, 0, W, H);
      ch.P = state.kind === 'suki' ? toPx(getSword().mesh.localToWorld(point.set(.019, .3, 0))) : toPx(point.set(.65, 2.5, R - .8));
      const path = state.trail, p = path[Math.round(at * 60)], q = path[Math.round((at - .06) * 60)];
      const pa = p ? toPx(p.tip) : [W, H], pb = q ? toPx(q.tip) : [0, 0];
      state.angle = Math.atan2(pa[1] - pb[1], pa[0] - pb[0]);
      state.captured = true;
    }
    const [px, py] = ch.P;
    b.setTransform(1, 0, 0, 1, 0, 0); b.globalAlpha = 1; b.globalCompositeOperation = 'source-over';
    cover(b);
    const fade = 1 - smooth(.25, .86, k), shakePx = 18 * S * decay(t, at, .13);
    const dx = Math.sin(t * 157) * shakePx, dy = Math.sin(t * 109) * shakePx * .65;
    if (state.kind === 'suki') {
      const sep = W * .42 * smooth(.12, .75, k), far = Math.hypot(W, H) * 2;
      for (const side of [-1, 1]) {
        b.save(); b.translate(px + dx, py + dy); b.rotate(state.angle);
        b.beginPath(); b.rect(-far, side > 0 ? 0 : -far, far * 2, far); b.clip();
        b.translate(0, side * sep); b.rotate(side * k * .08); b.rotate(-state.angle); b.translate(-px, -py);
        // The skull aura keeps moving through the split instead of freezing at contact.
        b.globalAlpha = fade; b.drawImage(canvas, 0, 0, W, H); b.restore();
      }
      b.save(); b.translate(px, py); b.rotate(state.angle); b.globalCompositeOperation = 'lighter';
      b.fillStyle = `rgba(255,75,90,${decay(t, at, .18)})`; b.fillRect(-far, -7 * S, far * 2, 14 * S);
      b.fillStyle = `rgba(255,255,255,${decay(t, at, .25)})`; b.fillRect(-far, -S, far * 2, 2 * S); b.restore();
    } else {
      const radius = Math.hypot(W, H) * smooth(.1, .8, k);
      b.globalAlpha = fade; b.drawImage(canvas, dx, dy, W, H); b.globalAlpha = 1;
      b.save(); b.beginPath(); b.arc(px, py, radius, 0, TAU); b.clip(); cover(b); b.restore();
      b.strokeStyle = `rgba(255,189,222,${1 - smooth(.35, .75, k)})`; b.lineWidth = (3 + 25 * decay(t, at, .1)) * S;
      b.beginPath(); b.arc(px, py, radius, 0, TAU); b.stroke();
    }
    o.drawImage(base, 0, 0);
    glyphPass(t, (state.kind === 'mxshy' ? .98 : .85) * (1 - smooth(.18, .9, k)), decay(t, at, .3));
    impact(t, at);
    if (state.kind === 'suki') {
      o.save(); o.font = `500 ${15 * S}px "JetBrains Mono"`; o.textAlign = 'center';
      for (let i = 0; i < 55; i++) {
        const angle = hash(i + 17) * TAU, speed = (140 + hash(i + 23) * 1200) * S;
        const age = Math.max(0, k - hash(i + 29) * .06), alpha = 1 - smooth(.2, .85, age);
        const x = px + Math.cos(angle) * speed * age, y = py + Math.sin(angle) * speed * age + age * age * 130 * S;
        o.fillStyle = i % 4 ? `rgba(255,186,218,${alpha})` : `rgba(159,232,228,${alpha})`;
        o.fillText('AEKNRX0479#%&@+='[i % 16], x, y);
      }
      o.restore();
    }
  }

  function end() {
    const s = ch.s;
    if (s) {
      s.selectionDriven = false;
      for (const [bone, q] of s.posed) q.copy(bone.quaternion);
      s.jiggle?.reset?.();
    }
    mushroom?.group.removeFromParent();
    skullAura?.end();
    const sword = getSword();
    sword.group.scale.setScalar(.9); sword.group.quaternion.identity(); sword.group.position.set(0, 0, 0);
    if (sword.material) sword.material.envMapIntensity = 6;
    api.glow.intensity = 0;
  }

  return {
    ang3l: angel,
    jester,
    suki: { start: startSuki, update: updateSuki, draw: drawTransition, end },
    mxshy: { start: startMushroom, update: updateMushroom, draw: drawTransition, end },
    inspect: () => ch.s?.c.id === 'ang3l' ? angel.inspect() : ch.s?.c.id === 'jester' ? jester.inspect() : ({ kind: state.kind, time: ch.t, burstAt: state.burstAt, endAt: state.endAt,
      clip: ch.s?.current?.getClip().name, sword: !!getSword().group.parent, mushroom: !!mushroom?.group.parent,
      growth: mushroom?.growth, skullAura: state.kind === 'suki' ? skullAura?.inspect() : undefined }),
  };
}
