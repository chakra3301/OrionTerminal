import * as THREE from 'three';
import { FLIGHT, flightLift } from './angel-flight-motion.js';
import { makeAngelGroundImpact } from './angel-ground-impact.js';
import { makeAngelSwordRain } from './angel-sword-rain.js';

const TAU = Math.PI * 2;
const clamp = (x) => Math.max(0, Math.min(1, x));
const smooth = (a, b, t) => { const k = clamp((t - a) / (b - a)); return k * k * (3 - 2 * k); };
const hash = (i) => { const k = Math.sin(i * 127.1 + 311.7) * 43758.5453; return k - Math.floor(k); };
const powerAt = (t) => smooth(.78, 1.16, t) * (1 - smooth(FLIGHT.dive, FLIGHT.impact, t));

export function makeAngelFlightFx(scene, getSword) {
  const group = new THREE.Group(); group.name = 'Ang3lFlightVFX';
  const ground = makeAngelGroundImpact(group);
  const point = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const tangent = new THREE.Vector3(), across = new THREE.Vector3(), eye = new THREE.Vector3();
  const floor = new THREE.Vector3(), landingFloor = new THREE.Vector3();
  const wingClones = new Map();
  let paths = [], duration = 0, materials = [], bindings = [], active = false;

  const glowCanvas = document.createElement('canvas'); glowCanvas.width = glowCanvas.height = 128;
  const ctx = glowCanvas.getContext('2d'), gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, '#fff'); gradient.addColorStop(.08, '#e9fbff');
  gradient.addColorStop(.22, '#65d7ffb3'); gradient.addColorStop(.5, '#279bff33'); gradient.addColorStop(1, '#0080ff00');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 128, 128);
  const glowMap = new THREE.CanvasTexture(glowCanvas); glowMap.colorSpace = THREE.SRGBColorSpace;
  const swords = makeAngelSwordRain(group, getSword, glowMap);
  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false };
  const glowMaterial = new THREE.SpriteMaterial({ ...additive, map: glowMap, color: '#b9f0ff' });
  const glows = Array.from({ length: 4 }, (_, i) => {
    const sprite = new THREE.Sprite(glowMaterial.clone()); sprite.name = `WingIgnition${i}`; group.add(sprite); return sprite;
  });
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.MeshBasicMaterial({ ...additive, map: glowMap, color: '#87daff', side: THREE.DoubleSide }));
  pad.rotation.x = -Math.PI / 2; group.add(pad);

  const ringGeometry = new THREE.RingGeometry(.97, 1, 96);
  const rings = [FLIGHT.launch, FLIGHT.launch + .16, FLIGHT.impact].map((at) => {
    const mesh = new THREE.Mesh(ringGeometry, new THREE.MeshBasicMaterial({ ...additive, color: '#b4e9ff', side: THREE.DoubleSide }));
    mesh.rotation.x = -Math.PI / 2; group.add(mesh); return { mesh, at };
  });

  const STEPS = 36;
  const ribbonCanvas = document.createElement('canvas'); ribbonCanvas.width = 128; ribbonCanvas.height = 8;
  const ribbonCtx = ribbonCanvas.getContext('2d'), ribbonGradient = ribbonCtx.createLinearGradient(0, 0, 128, 0);
  for (const [stop, color] of [[0, '#fff0'], [.25, '#ffffff16'], [.46, '#ffffffb3'], [.5, '#fff'], [.54, '#ffffffb3'], [.75, '#ffffff16'], [1, '#fff0']]) ribbonGradient.addColorStop(stop, color);
  ribbonCtx.fillStyle = ribbonGradient; ribbonCtx.fillRect(0, 0, 128, 8);
  const ribbonMap = new THREE.CanvasTexture(ribbonCanvas); ribbonMap.colorSpace = THREE.SRGBColorSpace;
  const ribbonMaterials = [
    new THREE.MeshBasicMaterial({ ...additive, map: ribbonMap, vertexColors: true, side: THREE.DoubleSide, opacity: .5 }),
    new THREE.MeshBasicMaterial({ ...additive, map: ribbonMap, vertexColors: true, side: THREE.DoubleSide, opacity: .92 }),
  ];
  const ribbons = Array.from({ length: 4 }, (_, i) => {
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array((STEPS + 1) * 6), colors = new Float32Array(positions.length), indices = [];
    for (let j = 0; j < STEPS; j++) { const k = j * 2; indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
    const uv = []; for (let j = 0; j <= STEPS; j++) uv.push(0, j / STEPS, 1, j / STEPS);
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    const mesh = new THREE.Mesh(geometry, ribbonMaterials[i % 2]); mesh.frustumCulled = false;
    group.add(mesh); return { mesh, side: Math.floor(i / 2), width: i % 2 ? .018 : .13 };
  });

  const COUNT = 128, SPANS = 40;
  const particleGeometry = new THREE.BufferGeometry();
  particleGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3).setUsage(THREE.DynamicDrawUsage));
  particleGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const particles = new THREE.Points(particleGeometry, new THREE.PointsMaterial({ ...additive, map: glowMap, size: .065, vertexColors: true }));
  particles.frustumCulled = false; group.add(particles);
  const speedGeometry = new THREE.BufferGeometry();
  speedGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPANS * 6), 3).setUsage(THREE.DynamicDrawUsage));
  speedGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SPANS * 6), 3).setUsage(THREE.DynamicDrawUsage));
  const speed = new THREE.LineSegments(speedGeometry, new THREE.LineBasicMaterial({ ...additive, vertexColors: true, opacity: .38 }));
  speed.frustumCulled = false; group.add(speed);

  function sample(index, t, target) {
    const frames = paths[index], f = clamp(t / duration) * (frames.length - 1), k = Math.floor(f);
    return target.lerpVectors(frames[k], frames[Math.min(k + 1, frames.length - 1)], f - k);
  }

  function bind(actor, applyPose, clipDuration) {
    duration = clipDuration; paths = [[], [], [], []];
    actor.slot.getWorldPosition(floor); floor.y = .012;
    const wings = actor.model.getObjectByName('Angel_Wings_Rigid');
    const anchors = [new THREE.Vector3(-.76, -.15, .08), new THREE.Vector3(.76, -.15, .08),
      new THREE.Vector3(-.88, .27, .03), new THREE.Vector3(.88, .27, .03)];
    applyPose(FLIGHT.impact);
    actor.model.getObjectByName('toeL').getWorldPosition(landingFloor); landingFloor.y = .012;
    actor.model.getObjectByName('toeR').getWorldPosition(point);
    point.add(landingFloor).multiplyScalar(.5); point.y = .012;
    ground.bind(point);
    swords.bind(point);
    const frames = Math.ceil(duration * 30);
    for (let frame = 0; frame <= frames; frame++) {
      applyPose(duration * frame / frames);
      anchors.forEach((anchor, i) => paths[i].push(wings.localToWorld(anchor.clone())));
    }
    const seen = new Set(); materials = []; bindings = [];
    wings.traverse((node) => {
      if (!node.isMesh) return;
      bindings.push({ node, material: node.material });
      // Wing and body meshes share source materials; only the wing copies receive ignition.
      const clones = [].concat(node.material).map((original) => {
        let material = wingClones.get(original);
        if (!material) { material = original.clone(); wingClones.set(original, material); }
        material.copy(original);
        if (material.emissive && !seen.has(material)) {
          seen.add(material); materials.push({ material, emissive: material.emissive.clone(), intensity: material.emissiveIntensity });
        }
        return material;
      });
      node.material = Array.isArray(node.material) ? clones : clones[0];
    });
    active = true; scene.add(group);
  }

  function update(t, eyePosition) {
    const power = powerAt(t), fade = 1 - smooth(FLIGHT.impact, FLIGHT.impact + .5, t);
    group.visible = t > .72 && t < duration;
    ground.update(t);
    swords.update(t);
    for (const { material, emissive, intensity } of materials) {
      material.emissive.copy(emissive).lerp(pointColor, power * .55);
      material.emissiveIntensity = intensity + power * .4;
    }
    glows.forEach((glow, i) => {
      sample(i, t, glow.position);
      glow.material.opacity = power * (i < 2 ? .95 : .6);
      glow.scale.setScalar((i < 2 ? .42 : .25) * (.9 + .1 * Math.sin(t * 41 + i)));
    });
    pad.position.copy(floor); pad.material.opacity = power * .3 * (1 - smooth(FLIGHT.launch, FLIGHT.launch + .4, t));
    pad.scale.setScalar(1 + flightLift(t) * .15);
    for (const { mesh, at } of rings) {
      const landing = at === FLIGHT.impact, u = (t - at) / (landing ? .65 : 1.05);
      mesh.visible = u >= 0 && u <= 1; mesh.position.copy(landing ? landingFloor : floor);
      mesh.scale.setScalar(.24 + clamp(u) * (landing ? 1.1 : 1.6));
      mesh.material.opacity = Math.pow(1 - clamp(u), 2) * .7;
    }
    for (const ribbon of ribbons) {
      const pos = ribbon.mesh.geometry.attributes.position, colors = ribbon.mesh.geometry.attributes.color;
      for (let j = 0; j <= STEPS; j++) {
        const u = j / STEPS, age = u * .72;
        sample(ribbon.side, t - age, a);
        a.y -= age * (1.65 + power * .9) + age * age * .35;
        a.x += (ribbon.side ? 1 : -1) * .13 * u + Math.sin(t * 17 - u * 11 + ribbon.side * 2) * .075 * u;
        a.z += Math.sin(t * 7 - u * 9) * .07 * u;
        sample(ribbon.side, t - age - .015, b); b.y -= age * (1.65 + power * .9) + .04;
        tangent.subVectors(a, b).normalize(); eye.subVectors(eyePosition, a).normalize();
        across.crossVectors(tangent, eye).normalize().multiplyScalar(ribbon.width * (1 - u * .86) * power);
        const alpha = power * Math.pow(1 - u, 1.6) * smooth(.02, .15, a.y) * smooth(.04, .2, t - age);
        pos.setXYZ(j * 2, a.x - across.x, a.y - across.y, a.z - across.z);
        pos.setXYZ(j * 2 + 1, a.x + across.x, a.y + across.y, a.z + across.z);
        for (const k of [j * 2, j * 2 + 1]) colors.setXYZ(k, alpha * .46, alpha * .83, alpha);
      }
      pos.needsUpdate = colors.needsUpdate = true;
    }
    const positions = particleGeometry.attributes.position, colors = particleGeometry.attributes.color;
    for (let i = 0; i < COUNT; i++) {
      const birth = FLIGHT.launch + hash(i + 13) * (FLIGHT.dive - FLIGHT.launch), age = t - birth, life = .55 + hash(i + 71) * .95;
      const angle = hash(i + 41) * TAU;
      sample(i % 2, birth, point);
      point.x += Math.cos(angle) * age * (.2 + hash(i + 2) * .65);
      point.z += Math.sin(angle) * age * .45;
      point.y -= age * (1.05 + hash(i + 99)) + age * age * .65;
      const alpha = age >= 0 && age < life ? Math.pow(1 - age / life, 2) * smooth(0, .06, age) * powerAt(birth) * fade * smooth(.01, .1, point.y) : 0;
      positions.setXYZ(i, point.x, point.y, point.z);
      colors.setXYZ(i, alpha * .65, alpha * .88, alpha);
    }
    positions.needsUpdate = colors.needsUpdate = true;
    const speedPos = speedGeometry.attributes.position, speedColor = speedGeometry.attributes.color;
    sample(0, t, point);
    for (let i = 0; i < SPANS; i++) {
      const phase = (t * (1.4 + hash(i + 31)) + hash(i + 7)) % 1;
      const x = point.x + (i % 2 ? 1 : -1) * (.65 + hash(i + 15) * 1.1);
      const y = point.y + 1.1 - phase * 4.5, z = point.z + (hash(i + 100) - .7) * 1.6;
      const length = .12 + hash(i + 18) * .5;
      const alpha = Math.sin(phase * Math.PI) * power * smooth(.03, .18, y - length);
      speedPos.setXYZ(i * 2, x, y, z); speedPos.setXYZ(i * 2 + 1, x, y - length, z);
      speedColor.setXYZ(i * 2, alpha * .4, alpha * .7, alpha); speedColor.setXYZ(i * 2 + 1, 0, 0, 0);
    }
    speedPos.needsUpdate = speedColor.needsUpdate = true;
  }
  const pointColor = new THREE.Color('#73ceff');

  function end() {
    ground.end();
    swords.end();
    for (const { material, emissive, intensity } of materials) { material.emissive.copy(emissive); material.emissiveIntensity = intensity; }
    for (const { node, material } of bindings) node.material = material;
    materials = []; bindings = []; paths = []; active = false; group.removeFromParent();
  }

  return { bind, update, end, inspect: () => ({ active, attached: !!group.parent,
    particles: COUNT, ribbons: ribbons.length, streaks: SPANS, ground: ground.inspect(), swords: swords.inspect(),
    finite: active ? [...ribbons.map(r => r.mesh.geometry), particleGeometry, speedGeometry].every(g =>
      Object.values(g.attributes).every(a => a.array.every(Number.isFinite))) : true }) };
}
