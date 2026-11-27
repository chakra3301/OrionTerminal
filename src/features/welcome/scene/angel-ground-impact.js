import * as THREE from 'three';
import { FLIGHT } from './angel-flight-motion.js';
import { brokenStone, makeStoneMaterial } from './angel-stone-surface.js';
import { makeImpactAtmosphere } from './angel-impact-atmosphere.js';

const TAU = Math.PI * 2;
const clamp = (x) => Math.max(0, Math.min(1, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash = (i) => { const x = Math.sin(i * 127.1 + 91.7) * 43758.5453; return x - Math.floor(x); };

export function makeAngelGroundImpact(parent) {
  const group = new THREE.Group(); group.name = 'Ang3lGroundRupture'; parent.add(group);
  const transform = new THREE.Object3D();
  const center = new THREE.Vector3();
  const stone = makeStoneMaterial();
  const atmosphere = makeImpactAtmosphere(group);
  const geometries = Array.from({ length: 4 }, (_, i) => brokenStone(i + 1));
  const SPIKES = 32, DEBRIS = 96, PLATES = 16;
  const spikes = geometries.map((geometry, i) => {
    const mesh = new THREE.InstancedMesh(geometry, stone, SPIKES / 4);
    mesh.name = `GroundSpikes${i}`; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false; group.add(mesh); return mesh;
  });
  const plates = new THREE.InstancedMesh(geometries[1], stone, PLATES);
  plates.name = 'BrokenFloorPlates'; plates.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  plates.frustumCulled = false; group.add(plates);
  const debris = new THREE.InstancedMesh(geometries[2], stone, DEBRIS);
  debris.name = 'LandingDebris'; debris.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  debris.frustumCulled = false; group.add(debris);
  const spikeData = Array.from({ length: SPIKES }, (_, i) => {
    const outer = i >= 12, count = outer ? 20 : 12, k = outer ? i - 12 : i;
    const angle = k / count * TAU + (hash(i + 2) - .5) * .16 + (outer ? .17 : 0);
    const radius = (outer ? 1.25 : .63) + hash(i + 70) * (outer ? .56 : .3);
    const front = smooth(-.15, .65, Math.sin(angle));
    return { angle, radius, birth: .016 + radius * .035 + hash(i + 18) * .025,
      height: (outer ? .55 + hash(i + 40) * .75 : .25 + hash(i + 40) * .28) * (1 - front * .75),
      width: .32 + hash(i + 30) * .38, lean: .18 + hash(i + 90) * .45 };
  });

  const crackPositions = [], incisionPositions = [], crackEnds = [], crackDirections = [];
  const crackSegment = (a, b, width, reveal) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
    const x = -dz / length * width, z = dx / length * width;
    for (const v of [[a[0] - x * 3.8, a[1] - z * 3.8], [a[0] + x * 3.8, a[1] + z * 3.8], [b[0] - x * 3.8, b[1] - z * 3.8],
      [a[0] + x * 3.8, a[1] + z * 3.8], [b[0] + x * 3.8, b[1] + z * 3.8], [b[0] - x * 3.8, b[1] - z * 3.8]]) incisionPositions.push(v[0], .006, v[1]);
    for (const v of [[a[0] - x, a[1] - z], [a[0] + x, a[1] + z], [b[0] - x, b[1] - z],
      [a[0] + x, a[1] + z], [b[0] + x, b[1] + z], [b[0] - x, b[1] - z]]) {
      crackPositions.push(v[0], .009, v[1]); crackEnds.push(reveal); crackDirections.push(Math.hypot(...v));
    }
  };
  for (let i = 0; i < 18; i++) {
    const angle = i / 18 * TAU + hash(i + 210) * .2;
    let a = [Math.cos(angle) * .18, Math.sin(angle) * .18];
    for (let j = 1; j <= 6; j++) {
      const r = .18 + j * (.33 + hash(i + 270) * .12), turn = angle + (hash(i * 6 + j + 300) - .5) * .17;
      const b = [Math.cos(turn) * r, Math.sin(turn) * r];
      crackSegment(a, b, .003 + (6 - j) * .0016, r / 3);
      if (j === 3 || j === 5) {
        const branch = turn + (i % 2 ? .55 : -.55);
        crackSegment(b, [b[0] + Math.cos(branch) * .46, b[1] + Math.sin(branch) * .46], .0035, (r + .4) / 3);
      }
      a = b;
    }
  }
  const crackGeometry = new THREE.BufferGeometry();
  crackGeometry.setAttribute('position', new THREE.Float32BufferAttribute(crackPositions, 3));
  crackGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(crackPositions.length), 3).setUsage(THREE.DynamicDrawUsage));
  const crackMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const cracks = new THREE.Mesh(crackGeometry, crackMaterial); cracks.name = 'RadialFloorFissures'; group.add(cracks);
  const incisionGeometry = new THREE.BufferGeometry(); incisionGeometry.setAttribute('position', new THREE.Float32BufferAttribute(incisionPositions, 3));
  const incisions = new THREE.Mesh(incisionGeometry, new THREE.MeshBasicMaterial({ color: '#010307', transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  incisions.name = 'BrokenGroundIncisions'; incisions.renderOrder = 1; cracks.renderOrder = 2; group.add(incisions);

  const crater = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({
    color: '#020407', transparent: true, opacity: .8, depthWrite: false }));
  crater.rotation.x = -Math.PI / 2; crater.position.y = .004; group.add(crater);
  let active = false, elapsed = -1;
  group.visible = false;

  function bind(position) { center.copy(position); group.position.copy(position); active = true; update(0); }

  function update(t) {
    elapsed = t - FLIGHT.impact;
    group.visible = active && elapsed >= 0 && elapsed < 1.06;
    if (!group.visible) return;
    const fade = 1 - smooth(.80, 1.04, elapsed);
    atmosphere.update(elapsed);
    incisions.material.opacity = smooth(0, .055, elapsed) * fade;
    for (let i = 0; i < SPIKES; i++) {
      const p = spikeData[i], age = elapsed - p.birth;
      const rise = 1 - Math.pow(1 - clamp(age / .125), 3);
      const settle = 1 + (age > .125 ? Math.sin((age - .125) * 35) * Math.exp(-(age - .125) * 18) * .04 : 0);
      transform.position.set(Math.cos(p.angle) * p.radius, -.12 * (1 - rise), Math.sin(p.angle) * p.radius);
      transform.rotation.set(Math.sin(p.angle) * p.lean * rise, -p.angle + hash(i + 8) * .8, -Math.cos(p.angle) * p.lean * rise);
      transform.scale.set(p.width, Math.max(.001, rise * p.height * settle), p.width * (.38 + hash(i + 60) * .48));
      if (age < 0) transform.scale.setScalar(.0001);
      transform.updateMatrix(); spikes[i % 4].setMatrixAt(Math.floor(i / 4), transform.matrix);
    }
    spikes.forEach((mesh) => { mesh.instanceMatrix.needsUpdate = true; });
    for (let i = 0; i < PLATES; i++) {
      const angle = i / PLATES * TAU, age = elapsed - .01 - hash(i + 100) * .035;
      const rise = 1 - Math.pow(1 - clamp(age / .1), 3), radius = .42 + hash(i + 130) * .18 + rise * .12;
      transform.position.set(Math.cos(angle) * radius, -.03 + rise * .04, Math.sin(angle) * radius);
      transform.rotation.set(Math.sin(angle) * rise * .4, -angle, -Math.cos(angle) * rise * .4);
      transform.scale.set(.58, Math.max(.001, rise * (.15 + hash(i + 140) * .14)), .67);
      transform.updateMatrix(); plates.setMatrixAt(i, transform.matrix);
    }
    plates.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < DEBRIS; i++) {
      const angle = hash(i + 200) * TAU, age = Math.max(0, elapsed - .035 - hash(i + 240) * .06);
      const speed = 1.6 + hash(i + 310) * 4.7, radius = .36 + age * speed;
      const height = age * (2 + hash(i + 280) * 4.2) - age * age * 8;
      const size = .022 + hash(i + 320) * (i % 4 ? .052 : .12);
      transform.position.set(Math.cos(angle) * radius, .06 + Math.max(0, height), Math.sin(angle) * radius);
      transform.rotation.set(age * (8 + i % 8), angle + age * 5, age * 12);
      transform.scale.set(size, size * (1.1 + hash(i + 370)), size * .72);
      if (age <= 0 || height < 0) transform.scale.setScalar(.0001);
      transform.updateMatrix(); debris.setMatrixAt(i, transform.matrix);
    }
    debris.instanceMatrix.needsUpdate = true;
    const crackColors = crackGeometry.attributes.color;
    for (let i = 0; i < crackEnds.length; i++) {
      const alpha = smooth(crackEnds[i] * .08, crackEnds[i] * .08 + .025, elapsed) * fade;
      const heat = .24 + .66 * Math.exp(-Math.max(0, elapsed - crackDirections[i] * .028) / .12);
      crackColors.setXYZ(i, alpha * heat * .67, alpha * heat * .83, alpha * heat);
    }
    crackColors.needsUpdate = true;
    stone.emissiveIntensity = .065 + .21 * Math.exp(-elapsed / .10);
    crater.scale.setScalar(.16 + .86 * smooth(0, .12, elapsed)); crater.material.opacity = .8 * fade;

  }

  function end() { active = false; group.visible = false; elapsed = -1; }
  function inspect() {
    const finite = [...spikes, plates, debris].every(mesh => mesh.instanceMatrix.array.every(Number.isFinite))
      && [...geometries, crackGeometry, incisionGeometry].every(g => Object.values(g.attributes).every(a => a.array.every(Number.isFinite)));
    return { active, visible: group.visible, elapsed, spikes: SPIKES, plates: PLATES, debris: DEBRIS,
      cracks: 18, surface: stone.userData.surface, textureSize: stone.map.image.width, bumpScale: stone.bumpScale,
      trianglesPerStone: geometries[0].attributes.position.count / 3, atmosphere: atmosphere.inspect(), center: center.toArray(), finite };
  }
  return { bind, update, end, inspect };
}
