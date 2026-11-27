import * as THREE from 'three';

const hash = (i) => { const x = Math.sin(i * 127.1 + 91.7) * 43758.5453; return x - Math.floor(x); };

function stoneMaps() {
  const size = 1024, canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
  const relief = canvas.cloneNode(), ctx = canvas.getContext('2d'), height = relief.getContext('2d');
  const image = ctx.createImageData(size, size), bump = height.createImageData(size, size);
  const grids = [16, 64, 256].map((n, octave) => ({ n, values: Float32Array.from({ length: n * n }, (_, i) => hash(i + octave * 70001)) }));
  const noise = (x, y, { n, values }) => {
    const px = x / size * n, py = y / size * n, ix = Math.floor(px), iy = Math.floor(py);
    const u = px - ix, v = py - iy, a = values[(iy % n) * n + ix % n], b = values[(iy % n) * n + (ix + 1) % n];
    const c = values[((iy + 1) % n) * n + ix % n], d = values[((iy + 1) % n) * n + (ix + 1) % n];
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const k = (y * size + x) * 4;
    const a = noise(x, y, grids[0]), b = noise(x, y, grids[1]), c = noise(x, y, grids[2]);
    const strata = Math.sin(y * .17 + x * .023 + a * 8) * 5 + Math.sin(y * .61 + x * .05) * 2;
    const grain = c * 14, value = 115 + a * 41 + b * 29 + grain + strata;
    image.data[k] = value * .91; image.data[k + 1] = value * .96; image.data[k + 2] = value;
    image.data[k + 3] = bump.data[k + 3] = 255;
    bump.data[k] = bump.data[k + 1] = bump.data[k + 2] = 105 + b * 48 + c * 30 + strata * 2;
  }
  ctx.putImageData(image, 0, 0); height.putImageData(bump, 0, 0);
  for (let i = 0; i < 74; i++) {
    let x = hash(i + 12) * size, y = hash(i + 50) * size;
    const points = [[x, y]], count = 5 + Math.floor(hash(i + 90) * 10), direction = hash(i + 130) * Math.PI * 2;
    for (let j = 1; j <= count; j++) {
      const angle = direction + (hash(i * 31 + j) - .5) * 1.1, step = 14 + hash(i * 19 + j) * 36;
      x += Math.cos(angle) * step; y += Math.sin(angle) * step; points.push([x, y]);
    }
    for (const [target, color, offset, width] of [[ctx, '#dce6f08c', -1.6, 3], [ctx, '#131b25d9', 0, 1.2 + hash(i + 150) * 2.8],
      [height, '#343434', 0, 3.5], [height, '#dddddd', -2, 1]]) {
      target.beginPath(); points.forEach(([px, py], j) => j ? target.lineTo(px + offset, py + offset) : target.moveTo(px + offset, py + offset));
      target.strokeStyle = color; target.lineWidth = width; target.lineJoin = 'bevel'; target.stroke();
    }
  }
  for (let i = 0; i < 1300; i++) {
    const x = hash(i + 3000) * size, y = hash(i + 5000) * size, length = 1 + hash(i + 7000) * 13;
    ctx.strokeStyle = i % 4 ? '#18233042' : '#edf5fc66'; ctx.lineWidth = .5 + hash(i + 9000);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + length, y - length * .29); ctx.stroke();
  }
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(relief);
  for (const texture of [map, bumpMap]) { texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.anisotropy = 4; }
  return { map, bumpMap };
}

export function makeStoneMaterial() {
  const maps = stoneMaps();
  const material = new THREE.MeshStandardMaterial({ ...maps, vertexColors: true, bumpScale: .026,
    roughnessMap: maps.bumpMap, roughness: .93, metalness: .04, emissive: '#526577', emissiveIntensity: .065, flatShading: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute vec3 barycentric; attribute vec3 cutEdges; varying vec3 vBary; varying vec3 vCut;\n${shader.vertexShader}`;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBary = barycentric; vCut = cutEdges;');
    shader.fragmentShader = `varying vec3 vBary; varying vec3 vCut;\n${shader.fragmentShader}`;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec3 edgeWidth = fwidth(vBary);
      vec3 edges = mix(vec3(1.), smoothstep(edgeWidth * .2, edgeWidth * .95, vBary), vCut);
      float ink = min(min(edges.x, edges.y), edges.z);
      vec3 rims = mix(vec3(1.), smoothstep(edgeWidth * .95, edgeWidth * 1.8, vBary), vCut);
      float rim = 1. - min(min(rims.x, rims.y), rims.z);
      diffuseColor.rgb *= mix(.34, 1., ink);
      diffuseColor.rgb += vec3(.07, .09, .12) * rim * ink;
    `);
  };
  material.customProgramCacheKey = () => 'Ang3lChippedStoneInk1';
  material.userData.surface = '1024px mineral grain / strata / recessed fractures / bump relief / inked cut edges';
  return material;
}

export function brokenStone(seed) {
  const N = 7, rings = [], vertices = [], positions = [], colors = [], uv = [], barycentric = [], cutEdges = [];
  const color = new THREE.Color(), a = new THREE.Vector3(), b = new THREE.Vector3(), normal = new THREE.Vector3();
  const levels = [0, .19, .48, .76], widths = [1, .99, .72, .32];
  for (let ring = 0; ring < 4; ring++) {
    const indices = [];
    for (let i = 0; i < N; i++) {
      const angle = i / N * Math.PI * 2 + seed * .17;
      const notch = ring === 2 && i === seed % N ? .45 : 1;
      const radius = widths[ring] * (.42 + hash(seed * 47 + i * 7 + ring) * .15) * notch;
      vertices.push([Math.cos(angle) * radius + levels[ring] * .22,
        levels[ring] + (ring ? (hash(i + seed * 9) - .5) * .08 : 0), Math.sin(angle) * radius * .72]);
      indices.push(vertices.length - 1);
    }
    rings.push(indices);
  }
  const tip = vertices.push([.28 + hash(seed) * .15, 1, -.09 + hash(seed + 1) * .17]) - 1;
  function triangle(indices, mask, face) {
    const vs = indices.map(i => vertices[i]);
    a.fromArray(vs[1]).sub(b.fromArray(vs[0])); b.fromArray(vs[2]).sub(normal.fromArray(vs[0])); normal.crossVectors(a, b).normalize();
    color.set(['#d8e0e5', '#8793a2', '#bac4cf', '#697587', '#e5e9ed'][(face + seed) % 5]);
    vs.forEach((v, k) => {
      positions.push(...v); colors.push(color.r, color.g, color.b);
      const side = Math.abs(normal.x) > Math.abs(normal.z), offset = hash(face * 19 + seed) * .7;
      uv.push((side ? v[2] : v[0]) * 1.35 + offset, v[1] * 1.4 + hash(seed + 8) * .4);
      barycentric.push(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0); cutEdges.push(...mask);
    });
  }
  for (let r = 0; r < 3; r++) for (let i = 0; i < N; i++) {
    const j = (i + 1) % N, face = r * N + i;
    triangle([rings[r][i], rings[r + 1][i], rings[r][j]], [0, 1, 1], face);
    triangle([rings[r][j], rings[r + 1][i], rings[r + 1][j]], [1, 1, 0], face);
  }
  for (let i = 0; i < N; i++) triangle([rings[3][i], tip, rings[3][(i + 1) % N]], [1, 1, 1], 21 + i);
  const geometry = new THREE.BufferGeometry();
  for (const [name, values, count] of [['position', positions, 3], ['color', colors, 3], ['uv', uv, 2], ['barycentric', barycentric, 3], ['cutEdges', cutEdges, 3]]) {
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, count));
  }
  geometry.computeVertexNormals(); geometry.computeBoundingSphere(); return geometry;
}
