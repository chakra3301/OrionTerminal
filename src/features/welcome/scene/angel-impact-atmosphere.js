import * as THREE from 'three';

const TAU = Math.PI * 2;
const clamp = (x) => Math.max(0, Math.min(1, x));
const smooth = (a, b, t) => { const k = clamp((t - a) / (b - a)); return k * k * (3 - 2 * k); };
const hash = (i) => { const k = Math.sin(i * 127.1 + 311.7) * 43758.5453; return k - Math.floor(k); };

function billowMap(seed) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d'), gradient = c.createLinearGradient(0, 30, 0, 225);
  gradient.addColorStop(0, '#d2dae2'); gradient.addColorStop(.24, '#a7b4c1');
  gradient.addColorStop(.6, '#526171'); gradient.addColorStop(1, '#26344100');
  const path = new Path2D();
  for (let i = 0; i < 12; i++) {
    const angle = i / 12 * TAU, r = 68 + hash(i + seed * 19) * 19;
    const x = 128 + Math.cos(angle) * r * .75, y = 128 + Math.sin(angle) * r * .66;
    path.moveTo(x + 28, y); path.ellipse(x, y, 28 + hash(i + seed * 31) * 16, 22 + hash(i + seed * 7) * 16, 0, 0, TAU);
  }
  path.ellipse(128, 133, 72, 64, 0, 0, TAU);
  c.fillStyle = gradient; c.fill(path); c.save(); c.clip(path);
  c.strokeStyle = '#15232d70'; c.lineWidth = 3;
  for (let i = 0; i < 8; i++) {
    const x = 60 + hash(i + seed * 101) * 130, y = 83 + hash(i + seed * 51) * 96;
    c.beginPath(); c.ellipse(x, y, 15 + hash(i + 83) * 19, 11 + hash(i + 105) * 12, -.4, .1, Math.PI * 1.25); c.stroke();
  }
  c.strokeStyle = '#ebf7ffb3'; c.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    const x = 55 + hash(i + seed * 41) * 145, y = 59 + hash(i + seed * 67) * 70;
    c.beginPath(); c.ellipse(x, y, 18 + hash(i + 381) * 19, 13, -.2, Math.PI * 1.1, Math.PI * 1.85); c.stroke();
  }
  c.globalAlpha = .12; c.lineWidth = 1; c.strokeStyle = '#12202b';
  for (let i = 0; i < 40; i++) { const x = hash(i + seed * 13) * 256, y = hash(i + seed * 17) * 256;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + 15, y - 13); c.stroke(); }
  c.restore();
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; return map;
}

function tornRing(seed) {
  const positions = [], colors = [], STEPS = 160;
  for (let i = 0; i < STEPS; i++) {
    if (hash(Math.floor(i / 3) + seed * 17) < .19) continue;
    const a = i / STEPS * TAU, b = (i + 1) / STEPS * TAU;
    const radiusAt = (angle) => 1 + Math.sin(angle * 7 + seed) * .009 + Math.sin(angle * 19 + seed * 3) * .004;
    const r = radiusAt(a), next = radiusAt(b);
    for (const [angle, radius, alpha] of [[a, r, 1], [a, r - .018, 0], [b, next, 1], [a, r - .018, 0], [b, next - .018, 0], [b, next, 1]]) {
      positions.push(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
      colors.push(alpha * .7, alpha * .87, alpha);
    }
  }
  const g = new THREE.BufferGeometry();g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));return g;
}

export function makeImpactAtmosphere(parent) {
  const group = new THREE.Group(); group.name = 'AnimeImpactAtmosphere'; parent.add(group);
  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide };
  const rings = [0, .055, .135].map((delay, i) => {
    const material = new THREE.MeshBasicMaterial({ ...additive, vertexColors: true });
    const mesh = new THREE.Mesh(tornRing(i + 1), material);mesh.position.y = .034 + i * .017;group.add(mesh);
    return { mesh, delay };
  });
  const jetPositions = [], jetColors = [], rayPositions = [], rayColors = [];
  for (let i = 0; i < 18; i++) {
    const angle = Math.PI + (i + .5) / 18 * Math.PI, r = .6 + hash(i + 900) * .8;
    const x = Math.cos(angle), z = Math.sin(angle), width = .035 + hash(i + 910) * .055;
    const height = .65 + hash(i + 920) * 1.8;
    for (const [radial, y, side, power] of [[r, 0, -1, .7], [r, 0, 1, .7], [r + .5, height, 0, .05]]) {
      jetPositions.push(x * radial - z * width * side, y, z * radial + x * width * side);
      jetColors.push(power * .58, power * .84, power);
    }
  }
  for (let i = 0; i < 42; i++) {
    const a = i / 42 * TAU + hash(i + 70) * .08, x = Math.cos(a), z = Math.sin(a);
    const start = .35 + hash(i + 90) * .4, end = 1.5 + hash(i + 110) * 2, width = .012 + hash(i + 130) * .026;
    for (const [radius, side, power] of [[start, -1, .7], [start, 1, .7], [end, 0, 0]]) {
      rayPositions.push(x * radius - z * width * side, .02, z * radius + x * width * side);
      rayColors.push(power * .6, power * .83, power);
    }
  }
  function coloredMesh(positions, colors, name) {
    const g = new THREE.BufferGeometry();g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ ...additive, vertexColors: true }));mesh.name = name;group.add(mesh);return mesh;
  }
  const jets = coloredMesh(jetPositions, jetColors, 'PressureLances'), rays = coloredMesh(rayPositions, rayColors, 'GroundBlastRays');
  const SPARKS = 144, sparkGeometry = new THREE.BufferGeometry();
  sparkGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 6), 3).setUsage(THREE.DynamicDrawUsage));
  sparkGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SPARKS * 6), 3).setUsage(THREE.DynamicDrawUsage));
  const sparks = new THREE.LineSegments(sparkGeometry, new THREE.LineBasicMaterial({ ...additive, vertexColors: true }));
  sparks.frustumCulled = false;sparks.name = 'ImpactSplinterStreaks';group.add(sparks);
  const maps = Array.from({ length: 4 }, (_, i) => billowMap(i + 1));
  const dust = Array.from({ length: 28 }, (_, i) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: maps[i % maps.length], transparent: true,
      depthWrite: false, toneMapped: false, color: '#bbc9d6', rotation: (hash(i + 400) - .5) * .5 }));
    sprite.name = `CelDust${i}`;group.add(sprite);return sprite;
  });

  function update(elapsed) {
    const fade = 1 - smooth(.78, 1.04, elapsed);
    rings.forEach(({ mesh, delay }, i) => {
      const age = elapsed - delay;mesh.visible = age >= 0;
      mesh.scale.setScalar(.35 + Math.max(0, age) * (10 - i * 1.5));
      mesh.material.opacity = age >= 0 ? Math.exp(-age / (.21 + i * .035)) * fade : 0;
    });
    jets.scale.y = .3 + 1.1 * smooth(0, .12, elapsed);
    jets.material.opacity = smooth(0, .018, elapsed) * (1 - smooth(.10, .26, elapsed)) * 1.1;
    rays.scale.setScalar(1 + elapsed * 3.4);rays.material.opacity = Math.exp(-elapsed / .12) * .85;
    const positions = sparkGeometry.attributes.position, colors = sparkGeometry.attributes.color;
    for (let i = 0; i < SPARKS; i++) {
      const age = elapsed - hash(i + 700) * .055, angle = hash(i + 720) * TAU;
      const speed = 3 + hash(i + 740) * 7, up = .4 + hash(i + 760) * 5.6, life = .18 + hash(i + 780) * .4;
      const alpha = age > 0 && age < life ? Math.pow(1 - age / life, 1.5) : 0;
      for (let j = 0; j < 2; j++) {
        const a = Math.max(0, age - j * (.006 + hash(i + 800) * .02)), radius = .25 + a * speed;
        positions.setXYZ(i * 2 + j, Math.cos(angle) * radius, Math.max(.025, .035 + a * up - a * a * 5), Math.sin(angle) * radius);
        const power = alpha * (j ? .05 : 1.4);colors.setXYZ(i * 2 + j, power * .68, power * .9, power);
      }
    }
    positions.needsUpdate = colors.needsUpdate = true;
    dust.forEach((sprite, i) => {
      const age = Math.max(0, elapsed - .065 - hash(i + 430) * .10), angle = i / dust.length * TAU;
      const front = Math.sin(angle) > 0, radius = .9 + age * (2.8 + hash(i + 450) * 1.7);
      sprite.position.set(Math.cos(angle) * radius, .05 + age * (front ? .25 : .4 + hash(i + 470) * 1.1), Math.sin(angle) * radius);
      const size = .45 + hash(i + 510) * .7 + age * 1.8;
      sprite.scale.set(size, size * .62, 1);
      sprite.material.opacity = smooth(0, .07, age) * (1 - smooth(.34, .88, age)) * (front ? .22 : .60) * fade;
    });
  }
  function inspect() {
    return { dust: dust.length, dustVariants: maps.length, splinters: SPARKS, pressureLances: 18, blastRays: 42, shockwaves: rings.length,
      finite: [jets.geometry, rays.geometry, sparkGeometry, ...rings.map(r => r.mesh.geometry)].every(g => Object.values(g.attributes).every(a => a.array.every(Number.isFinite))) };
  }
  return { update, inspect };
}
