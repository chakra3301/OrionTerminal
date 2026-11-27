import * as THREE from 'three';

const TAU = Math.PI * 2;
const hash = (i) => { const n = Math.sin(i * 127.1 + 311.7) * 43758.5453; return n - Math.floor(n); };
const mix = THREE.MathUtils.lerp;
const smooth = (a, b, t) => { const k = THREE.MathUtils.clamp((t - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const rose = new THREE.Color('#cf438f'), blush = new THREE.Color('#efa9ce');
const petal = new THREE.Color('#ffc9e4'), berry = new THREE.Color('#bb347d');

function surface(rows, columns, at, tint, closed = true) {
  const positions = [], colors = [], uv = [], indices = [];
  const color = new THREE.Color();
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) {
    const u = i / columns, v = j / rows;
    positions.push(...at(u * TAU, v)); uv.push(u, v);
    tint(color, u * TAU, v); colors.push(color.r, color.g, color.b);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const a = j * (columns + 1) + i, b = a + columns + 1;
    indices.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices); geo.computeVertexNormals();
  // The duplicated UV seam otherwise produces a visible lighting stripe on the curved stem.
  if (closed) {
    const n = geo.attributes.normal;
    for (let j = 0; j <= rows; j++) {
      const a = j * (columns + 1), b = a + columns;
      const v = new THREE.Vector3().fromBufferAttribute(n, a).add(new THREE.Vector3().fromBufferAttribute(n, b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z);
    }
  }
  geo.computeBoundingSphere(); return geo;
}

function stemCenter(t) {
  return new THREE.Vector3(.18 * Math.sin(t * Math.PI * .85) - .06 * t, t * 1.43, .06 * Math.sin(t * Math.PI * 1.4));
}

function stemRadius(t) {
  return .102 + .10 * Math.exp(-t * 8) + .025 * t * t + .028 * Math.sin(t * Math.PI * 2.4);
}

function capPoint(a, t) {
  const r = Math.sin(t * Math.PI / 2) * .88;
  const warp = 1 + (.019 * Math.sin(a * 7 + 1) + .012 * Math.sin(a * 13)) * t;
  const pleat = .0045 * Math.sin(a * 88 + t * 3) * Math.pow(t, 6);
  const edge = (.021 * Math.sin(a * 11) + .008 * Math.sin(a * 23)) * Math.pow(t, 9);
  const tissue = .006 * Math.sin(a * 17 + t * 113) * Math.sin(a * 29 - t * 89) * Math.sin(t * Math.PI);
  const y = .56 * Math.pow(Math.cos(t * Math.PI / 2), 1.35) + .025 + edge + pleat + tissue;
  return new THREE.Vector3(Math.cos(a) * r * warp, y, Math.sin(a) * r * warp);
}

function capGeometry() {
  return surface(64, 192, (a, t) => capPoint(a, t).toArray(), (c, a, t) => {
    const marbling = Math.sin(a * 9 + t * 13) * Math.sin(a * 3 - t * 21) * .055;
    c.copy(rose).lerp(blush, .18 + .4 * Math.pow(t, 9) + marbling);
    const vein = Math.pow(Math.max(0, Math.sin(a * 88 + t * 3)), 9) * Math.pow(t, 5);
    c.lerp(petal, vein * .32);
  });
}

function gillGeometry() {
  const p = [], c = [], ix = [], color = new THREE.Color();
  const ribs = 144, steps = 20;
  for (let i = 0; i < ribs; i++) {
    const offset = p.length / 3, start = i % 2 ? .34 + hash(i) * .1 : .105;
    for (let j = 0; j <= steps; j++) {
      const t = j / steps, r = mix(start, .872, t);
      const a = i / ribs * TAU + Math.sin(t * Math.PI) * (hash(i + 8) - .5) * .05;
      const wave = .021 * Math.sin(a * 11) + .008 * Math.sin(a * 23);
      const top = .023 + wave * Math.pow(t, 7) - .015 * Math.sin(t * Math.PI);
      const depth = .018 + .093 * Math.pow(Math.sin(t * Math.PI), .7);
      const w = .0025 + .004 * Math.sin(t * Math.PI);
      for (let side = 0; side < 4; side++) {
        const da = (side < 2 ? -w : w) / r, y = top - (side === 1 || side === 2 ? depth : 0);
        p.push(Math.cos(a + da) * r, y, Math.sin(a + da) * r);
        color.copy(side === 1 || side === 2 ? petal : berry).lerp(rose, t * .16);
        c.push(color.r, color.g, color.b);
      }
      if (j < steps) for (let side = 0; side < 4; side++) {
        const a0 = offset + j * 4 + side, b = offset + j * 4 + (side + 1) % 4;
        ix.push(a0, a0 + 4, b, b, a0 + 4, b + 4);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  geo.setIndex(ix); geo.computeVertexNormals(); geo.computeBoundingSphere(); return geo;
}

function beadMesh(count, at, stem = false) {
  const geometry = new THREE.SphereGeometry(1, 16, 12);
  const material = new THREE.MeshPhysicalMaterial({
    color: '#ffeff9', metalness: 0, roughness: .08, clearcoat: 1, clearcoatRoughness: .04,
    transmission: .65, thickness: .035, ior: 1.36, attenuationColor: new THREE.Color('#f9c7e4'), attenuationDistance: .2,
    iridescence: .85, iridescenceIOR: 1.35, iridescenceThicknessRange: [180, 420],
    emissive: '#8dadd0', emissiveIntensity: .04, envMapIntensity: .65,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const dummy = new THREE.Object3D(), p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const size = (stem ? .012 : .014) + hash(i + 500) * (stem ? .018 : .017);
    at(i, p, n); dummy.position.copy(p).addScaledVector(n, size * .15);
    dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n.normalize());
    dummy.scale.set(size, size * .78, size); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, new THREE.Color(i % 11 === 0 ? '#93ddf6' : i % 3 === 0 ? '#f5b6df' : '#fff2fd'));
  }
  mesh.instanceMatrix.needsUpdate = true; return mesh;
}

function tissueMaps(stalk = false) {
  const w = 512, h = 256, relief = new Uint8Array(w * h * 4), jelly = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = x / w * TAU, t = y / (h - 1), i = (y * w + x) * 4;
    const warp = Math.sin(a * 7 + t * 18) * .3 + Math.sin(a * 13 - t * 31) * .12;
    const fiber = Math.pow(.5 + .5 * Math.sin(a * (stalk ? 68 : 114) + warp * 3 + t * (stalk ? 8 : 36)), 10);
    const cells = Math.sin(a * 29 + t * 71 + warp) * Math.sin(a * 43 - t * 103);
    const pores = hash(x + y * w) * .18;
    const patch = Math.sin(a * 5 + Math.sin(t * 10)) + Math.sin(a * 9 - t * 19) * .5 + Math.sin(t * 24 + a * 2) * .4;
    const wet = smooth(.05, .7, patch) * (stalk ? .95 : .9);
    relief[i] = Math.round((.36 + fiber * .26 + cells * .07 + pores) * 255);
    relief[i + 1] = Math.round(mix(.92, .25, wet) * 255); relief[i + 2] = relief[i]; relief[i + 3] = 255;
    jelly[i] = jelly[i + 1] = jelly[i + 2] = Math.round(wet * 255); jelly[i + 3] = 255;
  }
  const texture = (bytes) => {
    const map = new THREE.DataTexture(bytes, w, h); map.needsUpdate = true;
    map.wrapS = THREE.RepeatWrapping; map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter; map.generateMipmaps = true;
    return map;
  };
  return { relief: texture(relief), jelly: texture(jelly) };
}

function glowTexture() {
  const size = 64, pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4, r = Math.hypot(x / (size - 1) * 2 - 1, y / (size - 1) * 2 - 1);
    pixels[i] = pixels[i + 1] = pixels[i + 2] = 255; pixels[i + 3] = Math.round(Math.pow(Math.max(0, 1 - r), 3) * 255);
  }
  const map = new THREE.DataTexture(pixels, size, size); map.needsUpdate = true;
  map.magFilter = map.minFilter = THREE.LinearFilter; return map;
}

export function buildMushroom(environment) {
  const group = new THREE.Group(), crown = new THREE.Group(), stem = new THREE.Group();
  group.name = 'MxshyJellyMushroom';
  const capMaps = tissueMaps(), stemMaps = tissueMaps(true), haloMap = glowTexture();
  const material = new THREE.MeshPhysicalMaterial({
    color: '#ffffff', vertexColors: true, emissive: '#8b1c62', emissiveIntensity: .14,
    metalness: 0, roughness: .5, clearcoat: 1, clearcoatRoughness: .08,
    bumpMap: capMaps.relief, bumpScale: .018, roughnessMap: capMaps.relief,
    transmission: .88, transmissionMap: capMaps.jelly, thickness: .16, ior: 1.34,
    attenuationColor: new THREE.Color('#f7a6d7'), attenuationDistance: .8,
    iridescence: .22, iridescenceThicknessRange: [260, 380], sheen: .35, sheenColor: new THREE.Color('#ffcbe7'),
    envMapIntensity: .42, side: THREE.DoubleSide,
  });
  const cap = new THREE.Mesh(capGeometry(), material);
  const gillMat = new THREE.MeshStandardMaterial({
    vertexColors: true, emissive: '#f732a9', emissiveIntensity: .35, metalness: .02,
    roughness: .38, side: THREE.DoubleSide, envMapIntensity: .2,
  });
  const gills = new THREE.Mesh(gillGeometry(), gillMat);
  const underside = new THREE.Mesh(surface(12, 192, (a, t) => {
    const r = t * .878, edge = (.021 * Math.sin(a * 11) + .008 * Math.sin(a * 23)) * Math.pow(t, 9);
    return [Math.cos(a) * r, .026 + edge, Math.sin(a) * r];
  }, (c, a, t) => c.copy(berry).lerp(rose, t * .5)), material);

  const rimPoints = [];
  for (let i = 0; i < 192; i++) rimPoints.push(capPoint(i / 192 * TAU, 1));
  const rim = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPoints, true), 192, .013, 7, true),
    new THREE.MeshStandardMaterial({ color: '#ffc5e8', emissive: '#ff7bd0', emissiveIntensity: .65, roughness: .3 }));

  const stemGeo = surface(80, 80, (a, t) => {
    const center = stemCenter(t), r = stemRadius(t) * (1 + .026 * Math.sin(a * 13 + t * 11) + .012 * Math.sin(a * 47 - t * 3));
    return [center.x + Math.cos(a) * r, center.y, center.z + Math.sin(a) * r];
  }, (c, a, t) => {
    const fiber = Math.pow(Math.max(0, Math.sin(a * 47 - t * 5)), 7);
    c.copy(blush).lerp(rose, .2 + Math.sin(t * 8 + a * 3) * .08).lerp(petal, fiber * .45);
  });
  const stemMat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff', vertexColors: true, emissive: '#9b3f7a', emissiveIntensity: .08,
    metalness: 0, roughness: .48, clearcoat: 1, clearcoatRoughness: .06,
    bumpMap: stemMaps.relief, bumpScale: .012, roughnessMap: stemMaps.relief,
    transmission: .94, transmissionMap: stemMaps.jelly, thickness: .22, ior: 1.34,
    attenuationColor: new THREE.Color('#f6bcdf'), attenuationDistance: .6,
    iridescence: .25, envMapIntensity: .4, side: THREE.DoubleSide,
  });
  stem.add(new THREE.Mesh(stemGeo, stemMat));

  const collarBase = stemCenter(.66);
  const collarGeo = surface(18, 144, (a, t) => {
    const r = .112 + .185 * Math.sin(t * Math.PI / 2), folds = Math.sin(a * 18 + t * .5);
    return [Math.cos(a) * r * (1 + folds * .075 * t),
      -t * .17 + folds * .027 * t * t, Math.sin(a) * r * (1 + folds * .075 * t)];
  }, (c, a, t) => c.copy(petal).lerp(rose, t * .58 + Math.sin(a * 18) * .08));
  const collar = new THREE.Mesh(collarGeo, stemMat); collar.position.copy(collarBase); stem.add(collar);

  const inner = new THREE.Group(); inner.name = 'VisibleInnerMycelium';
  const veinMat = new THREE.MeshStandardMaterial({ color: '#fdb3da', emissive: '#e65ba7', emissiveIntensity: .35, roughness: .5 });
  for (let i = 0; i < 7; i++) {
    const points = [];
    for (let j = 0; j <= 32; j++) {
      const t = j / 32, p = stemCenter(t), a = i / 7 * TAU + t * 4.5;
      p.x += Math.cos(a) * .05; p.z += Math.sin(a) * .05; points.push(p);
    }
    inner.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 48, .005, 5, false), veinMat));
  }
  inner.add(beadMesh(24, (i, p, n) => {
    const t = .12 + hash(i + 400) * .8, a = i * 2.399963;
    p.copy(stemCenter(t)).add(new THREE.Vector3(Math.cos(a) * .05, 0, Math.sin(a) * .05)); n.set(0, 1, 0);
  }, true));
  stem.add(inner);

  crown.add(cap, underside, gills, rim);
  const capVeins = new THREE.Group(); capVeins.name = 'SubsurfaceCapVeins';
  const capVeinMat = new THREE.MeshStandardMaterial({ color: '#aa286d', emissive: '#ff3ea5', emissiveIntensity: .18, roughness: .46 });
  for (let i = 0; i < 22; i++) {
    const points = [], a = i / 22 * TAU;
    for (let j = 0; j <= 24; j++) {
      const t = .17 + j / 24 * .76, p = capPoint(a + Math.sin(t * 9 + i) * .022, t);
      p.y -= .028; points.push(p);
    }
    capVeins.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 32, .004 + hash(i + 5) * .002, 5, false), capVeinMat));
  }
  crown.add(capVeins);
  crown.add(beadMesh(112, (i, p, n) => {
    const a = i * 2.399963, t = i < 40 ? .97 : .13 + Math.sqrt(hash(i + 70)) * .75;
    p.copy(capPoint(a, t)); n.set(Math.cos(a) * t * .8, Math.max(.15, 1 - t * .78), Math.sin(a) * t * .8);
  }));
  stem.add(beadMesh(28, (i, p, n) => {
    const t = .08 + hash(i + 82) * .84, a = i * 2.399963;
    p.copy(stemCenter(t)); n.set(Math.cos(a), .15, Math.sin(a)); p.addScaledVector(n, stemRadius(t));
  }, true));
  crown.position.copy(stemCenter(1)); crown.rotation.set(-.22, .16, -.075);
  group.add(stem, crown);

  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloMap, color: '#ff229f', opacity: .25,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  halo.position.set(0, -.08, 0); halo.scale.set(3.5, 1.7, 1); crown.add(halo);
  const shards = new THREE.Group(), pieces = [];
  const shardGeo = new THREE.TetrahedronGeometry(.065, 1);
  const shardMat = new THREE.MeshPhysicalMaterial({ color: '#f694d0', emissive: '#dc508f', emissiveIntensity: .6, metalness: .12, roughness: .2, clearcoat: 1 });
  for (let i = 0; i < 100; i++) {
    const mesh = new THREE.Mesh(shardGeo, shardMat), a = hash(i + 94) * TAU, h = .12 + hash(i + 15) * .88;
    const dir = new THREE.Vector3(Math.cos(a) * Math.sqrt(1 - h * h), h, Math.sin(a) * Math.sqrt(1 - h * h));
    pieces.push({ mesh, dir, speed: 2.6 + hash(i + 17) * 6, spin: hash(i + 29) * 8, size: .4 + hash(i + 37) * 1.7 }); shards.add(mesh);
  }
  group.add(shards);
  group.traverse((mesh) => {
    if (!mesh.material?.isMeshStandardMaterial) return;
    mesh.material.envMap = environment;
  });
  const growth = { stem: 0, cap: 0, collar: 0 };
  function update(t, charge) {
    const stalk = smooth(.58, 1.58, t), bloom = smooth(1.02, 1.98, t), frill = smooth(1.32, 1.98, t);
    const settle = Math.sin((t - 1.02) * 17) * Math.exp(-Math.max(0, t - 1.02) * 4) * bloom * .045;
    const girth = .44 + .56 * smooth(.6, 1.76, t), height = .09 + stalk * .91;
    group.scale.setScalar(1.65); stem.visible = crown.visible = t >= .58 && t < 2.32;
    stem.scale.set(girth, height, girth);
    crown.position.copy(stemCenter(1)).multiply(new THREE.Vector3(girth, height, girth));
    crown.scale.set(.2 + .8 * bloom + charge * .12 + settle, .78 + .22 * bloom - charge * .22, .2 + .8 * bloom + charge * .12 - settle);
    crown.rotation.set(-.22 * bloom + settle, .16, -.075 * bloom + Math.sin(t * 18) * charge * .015);
    collar.scale.set(.28 + .72 * frill, .4 + .6 * frill, .28 + .72 * frill);
    halo.material.opacity = (.14 + charge * .14) * bloom;
    cap.material.emissiveIntensity = .14 + charge * .4;
    gills.material.emissiveIntensity = .35 + charge * .5;
    Object.assign(growth, { stem: stalk, cap: bloom, collar: frill });
  }
  return { group, crown, stem, cap, gills, halo, shards, pieces, update, growth };
}
