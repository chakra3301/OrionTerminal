import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FLIGHT } from './angel-flight-motion.js';
import { brokenStone } from './angel-stone-surface.js';

const clamp = (x) => Math.max(0, Math.min(1, x));
const smooth = (a, b, t) => { const k = clamp((t - a) / (b - a)); return k * k * (3 - 2 * k); };
const hash = (i) => { const x = Math.sin(i * 127.1 + 71.7) * 43758.5453; return x - Math.floor(x); };
const gltf = await new GLTFLoader().loadAsync('/welcome/sword-rain-lod.glb');
const geometry = gltf.scene.getObjectByProperty('type', 'Mesh').geometry;
// Heights and spacing frame the landing; the front pair stay below her torso.
const layout = [
  [-1.75, -.70, 2.65, .01, -.10, .16, .20], [1.72, -.95, 2.40, .08, .12, -.19, -.24],
  [-.85, -1.50, 1.45, .05, -.08, .09, -.15], [.75, -1.55, 2.10, .13, .14, -.09, .32],
  [-2.05, .20, 1.70, .17, -.12, .24, -.25], [2.10, .05, 1.95, .23, .08, -.22, .20],
  [-1.30, 1.25, .85, .26, .18, .18, -.22], [1.35, 1.45, 1.15, .32, .16, -.20, .15],
].map(([x, z, height, delay, rx, rz, yaw], i) => ({ x, z, height, at: FLIGHT.impact + delay,
  fall: .29 + hash(i + 9) * .06, rx, rz, yaw, embed: height * .055 }));

export function makeAngelSwordRain(parent, getSword, glowMap) {
  const root = new THREE.Group(); root.name = 'Ang3lOrionSwordRain'; parent.add(root);
  const transform = new THREE.Object3D(), offset = new THREE.Matrix4(), matrix = new THREE.Matrix4();
  const bladeOffset = new THREE.Matrix4().makeTranslation(-.019, 0, 0);
  const tip = new THREE.Vector3(), direction = new THREE.Vector3();
  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false };
  let active = false, time = 0, blades = null, ornaments = [], source = null;

  const ringGeometry = new THREE.RingGeometry(.92, 1, 48);
  const hits = layout.map((sword, i) => {
    const ring = new THREE.Mesh(ringGeometry, new THREE.MeshBasicMaterial({ ...additive, color: '#d5edff', side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(sword.x, .024 + i * .0002, sword.z); root.add(ring);
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({ ...additive, map: glowMap, color: '#e3f4ff' }));
    flash.position.set(sword.x, .08, sword.z); root.add(flash);
    const crater = new THREE.Mesh(new THREE.CircleGeometry(1, 24), new THREE.MeshBasicMaterial({ color: '#080c13', transparent: true, opacity: .65, depthWrite: false }));
    crater.rotation.x = -Math.PI / 2; crater.position.set(sword.x, .006, sword.z); root.add(crater);
    const crackVertices = [];
    for (let ray = 0; ray < 6; ray++) {
      const angle = ray / 6 * Math.PI * 2 + hash(i * 13 + ray) * .5;
      let x = sword.x, z = sword.z;
      for (let j = 1; j <= 3; j++) {
        const r = j / 3 * (.2 + sword.height * .13), a = angle + (hash(i * 23 + ray * 5 + j) - .5) * .3;
        const nx = sword.x + Math.cos(a) * r, nz = sword.z + Math.sin(a) * r;
        crackVertices.push(x, .018, z, nx, .018, nz); x = nx; z = nz;
      }
    }
    const cracks = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(crackVertices, 3)),
      new THREE.LineBasicMaterial({ ...additive, color: '#aecaff' })); root.add(cracks);
    return { ring, flash, crater, cracks };
  });

  const trailGeometry = new THREE.BufferGeometry();
  const trailPosition = new THREE.BufferAttribute(new Float32Array(layout.length * 9), 3).setUsage(THREE.DynamicDrawUsage);
  const trailColor = new THREE.BufferAttribute(new Float32Array(layout.length * 9), 3).setUsage(THREE.DynamicDrawUsage);
  trailGeometry.setAttribute('position', trailPosition); trailGeometry.setAttribute('color', trailColor);
  const trails = new THREE.Mesh(trailGeometry, new THREE.MeshBasicMaterial({ ...additive, vertexColors: true, side: THREE.DoubleSide }));
  trails.frustumCulled = false; root.add(trails);
  const CHIP_COUNT = layout.length * 12;
  const chips = new THREE.InstancedMesh(brokenStone(2), new THREE.MeshStandardMaterial({ vertexColors: true, color: '#9da9b5', roughness: .88, metalness: .08, flatShading: true }), CHIP_COUNT);
  chips.instanceMatrix.setUsage(THREE.DynamicDrawUsage); chips.frustumCulled = false; root.add(chips);

  function build() {
    if (blades) return;
    source = getSword();
    if (!source.ready || !source.mesh) throw new Error('Orion sword is not ready');
    const metal = source.material.clone(); metal.clippingPlanes = []; metal.envMapIntensity = 3.2;
    metal.roughness = .21; metal.emissive.set('#8ca9c6'); metal.emissiveIntensity = .045;
    blades = new THREE.InstancedMesh(geometry, metal, layout.length); blades.name = 'OrionSwordBlades';
    blades.instanceMatrix.setUsage(THREE.DynamicDrawUsage); blades.frustumCulled = false; root.add(blades);
    ornaments = source.mesh.children.filter(node => node.isMesh).map(node => {
      const material = node.material.clone(); material.clippingPlanes = [];
      const mesh = new THREE.InstancedMesh(node.geometry, material, layout.length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; root.add(mesh);
      node.updateMatrix(); return { mesh, local: node.matrix.clone() };
    });
  }

  function bind(center) { build(); root.position.copy(center); active = true; update(0); }

  function update(t) {
    time = t; root.visible = active && t >= layout[0].at - layout[0].fall;
    if (!blades) return;
    for (let i = 0; i < layout.length; i++) {
      const sword = layout[i], elapsed = t - sword.at, fall = clamp((elapsed + sword.fall) / sword.fall);
      const visible = elapsed >= -sword.fall;
      const altitude = (1 - fall * fall) * (5.3 + sword.height * .45);
      const settle = elapsed >= 0 ? Math.sin(elapsed * 75) * Math.exp(-elapsed * 27) * .025 : 0;
      const travel = altitude * .10;
      transform.position.set(sword.x + sword.rz * travel, altitude - sword.embed, sword.z - sword.rx * travel);
      transform.rotation.set(sword.rx + settle, sword.yaw, sword.rz - settle * .6);
      transform.scale.setScalar(visible ? sword.height / .9847717 : 0); transform.updateMatrix();
      matrix.multiplyMatrices(transform.matrix, bladeOffset); blades.setMatrixAt(i, matrix);
      for (const ornament of ornaments) ornament.mesh.setMatrixAt(i, offset.multiplyMatrices(matrix, ornament.local));

      const hit = hits[i], landed = elapsed >= 0;
      hit.ring.visible = landed && elapsed < .32;
      hit.ring.scale.setScalar(.05 + clamp(elapsed / .32) * (.45 + sword.height * .22));
      hit.ring.material.opacity = Math.pow(1 - clamp(elapsed / .32), 2) * .8;
      hit.flash.visible = landed && elapsed < .18;
      hit.flash.material.opacity = Math.exp(-Math.max(0, elapsed) * 26) * .85;
      hit.flash.scale.setScalar((.75 + sword.height * .3) * (1 + clamp(elapsed / .18)));
      hit.crater.visible = landed; hit.crater.scale.setScalar(.08 + sword.height * .055);
      hit.cracks.visible = landed; hit.cracks.material.opacity = .25 + .65 * Math.exp(-Math.max(0, elapsed) * 12);

      tip.copy(transform.position); direction.set(sword.rz * .1, 1, -sword.rx * .1).normalize();
      const tailLength = .4 + sword.height * 1.05, width = (.024 + sword.height * .018) * Math.sin(fall * Math.PI);
      const alpha = visible && !landed ? smooth(0, .18, fall) * .9 : 0;
      for (let k = 0; k < 3; k++) {
        const end = k === 2, side = end ? 0 : k === 0 ? -1 : 1;
        const length = end ? tailLength + sword.height : sword.height * .15;
        trailPosition.setXYZ(i * 3 + k, tip.x + direction.x * length + side * width, tip.y + direction.y * length, tip.z + direction.z * length);
        const brightness = end ? 0 : alpha;
        trailColor.setXYZ(i * 3 + k, brightness * .75, brightness * .9, brightness);
      }

      for (let j = 0; j < 12; j++) {
        const age = elapsed - hash(i * 101 + j + 400) * .025, h = hash(i * 33 + j + 30);
        const angle = j / 12 * Math.PI * 2 + h, speed = .6 + h * 2.5, r = Math.max(0, age) * speed;
        const y = .04 + age * (1 + hash(i * 42 + j + 90) * 2.6) - age * age * 7;
        transform.position.set(sword.x + Math.cos(angle) * r, y, sword.z + Math.sin(angle) * r);
        transform.rotation.set(age * (8 + h * 9), angle + age * 6, age * 11);
        const size = age >= 0 && age < .6 && y > 0 ? (.025 + h * .07) * (1 - smooth(.4, .6, age)) : 0;
        transform.scale.set(size, size * (1.2 + h), size * .7); transform.updateMatrix(); chips.setMatrixAt(i * 12 + j, transform.matrix);
      }
    }
    blades.instanceMatrix.needsUpdate = chips.instanceMatrix.needsUpdate = true;
    for (const { mesh } of ornaments) mesh.instanceMatrix.needsUpdate = true;
    trailPosition.needsUpdate = trailColor.needsUpdate = true;
  }

  function end() { active = false; root.visible = false; }
  function inspect() {
    const batches = [blades, chips, ...ornaments.map(o => o.mesh)].filter(Boolean);
    return { active, visible: root.visible, count: layout.length, time, heights: layout.map(s => s.height),
      impactTimes: layout.map(s => s.at), landed: layout.filter(s => time >= s.at).length,
      trianglesPerSword: geometry.index.count / 3, debris: CHIP_COUNT, usesDerivedGeometry: source?.mesh.geometry !== geometry,
      sourceClippingPreserved: source?.material.clippingPlanes.length === 1,
      finite: batches.every(mesh => mesh.instanceMatrix.array.every(Number.isFinite)) && trailPosition.array.every(Number.isFinite) };
  }
  return { bind, update, end, inspect };
}
