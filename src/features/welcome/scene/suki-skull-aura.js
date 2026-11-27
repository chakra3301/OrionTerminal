import * as THREE from 'three';
import { makeSukiSkull } from './suki-skull-model.js';

const clamp = (x) => Math.max(0, Math.min(1, x));
const smooth = (a, b, t) => { const u = clamp((t - a) / (b - a)); return u * u * (3 - 2 * u); };
const hash = (i) => { const x = Math.sin(i * 127.1 + 53.7) * 43758.5453; return x - Math.floor(x); };
const WISPS = 18, TAIL = 24, SPARKS = 192;

export function makeSukiSkullAura(scene) {
  const group = new THREE.Group(); group.name = 'SukiSkullAura';
  const origin = new THREE.Vector3(), forward = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3();
  const delta = new THREE.Vector3(), basis = new THREE.Matrix4();
  let at = 0, start = 0, end = 0, distance = 0, time = 0, angle = 0, travel = 0;

  const skull = makeSukiSkull(); group.add(skull.group);

  const wispsGeometry = new THREE.BufferGeometry(), wPos = new Float32Array(WISPS * (TAIL + 1) * 6);
  const wColor = new Float32Array(wPos.length), wIndices = [];
  for (let i = 0; i < WISPS; i++) for (let j = 0; j < TAIL; j++) {
    const k = (i * (TAIL + 1) + j) * 2; wIndices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  wispsGeometry.setAttribute('position', new THREE.BufferAttribute(wPos, 3).setUsage(THREE.DynamicDrawUsage));
  wispsGeometry.setAttribute('color', new THREE.BufferAttribute(wColor, 3).setUsage(THREE.DynamicDrawUsage));
  wispsGeometry.setIndex(wIndices);
  const wisps = new THREE.Mesh(wispsGeometry, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true,
    depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }));
  wisps.name = 'SukiSkullWisps'; wisps.frustumCulled = false; group.add(wisps);

  const sprite = document.createElement('canvas'); sprite.width = sprite.height = 64;
  const ctx = sprite.getContext('2d'), glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [stop, color] of [[0, '#fff'], [.12, '#ff2a20'], [.3, '#ff140abb'], [1, '#ff140000']]) glow.addColorStop(stop, color);
  ctx.fillStyle = glow; ctx.fillRect(0, 0, 64, 64);
  const map = new THREE.CanvasTexture(sprite); map.colorSpace = THREE.SRGBColorSpace;
  const sparkGeometry = new THREE.BufferGeometry();
  sparkGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3).setUsage(THREE.DynamicDrawUsage));
  sparkGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const sparks = new THREE.Points(sparkGeometry, new THREE.PointsMaterial({ map, vertexColors: true, size: .07, transparent: true,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }));
  wisps.material.opacity = .10; sparks.material.opacity = .55;
  sparks.name = 'SukiSkullSparks'; sparks.frustumCulled = false; group.add(sparks);

  function bind(trail, burstAt, target) {
    at = burstAt; start = at - .42; end = at + .44;
    const hit = trail[Math.round((at - .06) * 60)], before = trail[Math.round((at - .14) * 60)];
    origin.copy(hit.tip).lerp(hit.heel, .45);
    forward.subVectors(target, origin).normalize(); distance = target.distanceTo(origin);
    side.crossVectors(new THREE.Vector3(0, 1, 0), forward).normalize(); up.crossVectors(forward, side).normalize();
    delta.subVectors(hit.tip, before.tip); angle = Math.atan2(delta.dot(up), delta.dot(side));
    basis.makeBasis(side, up, forward); group.quaternion.setFromRotationMatrix(basis);
    wisps.rotation.z = sparks.rotation.z = angle * .10;
    group.visible = false; scene.add(group);
  }

  function update(t) {
    time = t; const u = clamp((t - start) / .48), past = Math.max(0, t - (start + .48));
    travel = -6.5 + (6.5 + distance - .85) * u * u + past * 18;
    group.position.copy(origin).addScaledVector(forward, travel);
    group.scale.setScalar(.68 + u * .64);
    group.visible = t >= start && t < end;
    const fade = smooth(start, start + .06, t) * (1 - smooth(at + .18, end, t));
    skull.update(t, fade, u);
    const wp = wispsGeometry.attributes.position, wc = wispsGeometry.attributes.color;
    for (let i = 0; i < WISPS; i++) {
      const a = hash(i + 2) * Math.PI * 2, x = Math.cos(a) * .84, y = .12 + Math.sin(a) * 1.12;
      for (let j = 0; j <= TAIL; j++) {
        const v = j / TAIL, spin = v * 6 + t * 7 + i * 2.4;
        const width = (.006 + hash(i + 8) * .013) * Math.sin(Math.PI * v) * (1 - v * .7);
        const xx = x + Math.sin(spin) * .14 * v, yy = y - v * (.18 + hash(i + 11) * .35) + Math.cos(spin) * .13 * v;
        const z = -.05 - v * (1.2 + hash(i + 23) * 2.8), brightness = fade * Math.pow(1 - v, 1.6);
        const k = (i * (TAIL + 1) + j) * 2;
        for (let side = 0; side < 2; side++) {
          wp.setXYZ(k + side, xx + (side ? width : -width), yy, z);
          wc.setXYZ(k + side, brightness * 1.5, brightness * .025, brightness * .045);
        }
      }
    }
    wp.needsUpdate = wc.needsUpdate = true;
    const sp = sparkGeometry.attributes.position, sc = sparkGeometry.attributes.color;
    for (let i = 0; i < SPARKS; i++) {
      const a = hash(i + 71) * Math.PI * 2, age = Math.max(0, t - start - hash(i + 91) * .25);
      const swirl = hash(i + 113) * Math.PI * 2 + age * (2 + hash(i + 63) * 5);
      const spread = age * (.4 + hash(i + 127) * 1.5);
      sp.setXYZ(i, Math.cos(a) * .88 + Math.cos(swirl) * spread,
        .12 + Math.sin(a) * 1.15 + Math.sin(swirl) * spread - age * age * .7,
        -.1 - hash(i + 131) * 2.2 - age * (1 + hash(i + 159) * 4));
      const light = fade * (.25 + hash(i + 171) * .75) * smooth(0, .04, age);
      sc.setXYZ(i, light * 1.6, light * .06, light * .09);
    }
    sp.needsUpdate = sc.needsUpdate = true;
  }

  function endAura() { group.removeFromParent(); group.visible = false; }
  return { bind, update, end: endAura, inspect: () => ({ attached: !!group.parent, visible: group.visible,
    time, startsAt: start, foregroundAt: start + .48, endAt: end, travel, angle,
    form: 'red smoke skull', origin: origin.toArray(), position: group.position.toArray(), wisps: WISPS, sparks: SPARKS, skull: skull.inspect(),
    finite: skull.inspect().finite && [wispsGeometry, sparkGeometry].every(g => Object.values(g.attributes).every(a => a.array.every(Number.isFinite))) }) };
}
