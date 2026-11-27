import * as THREE from 'three';

const COUNT = 480, BODY = 384;
const fract = x => x - Math.floor(x);
const hash = x => fract(Math.sin(x * 127.1 + 53.7) * 43758.5453);

function smokeAtlas() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d'), image = ctx.createImageData(256, 256);
  const rand = (x, y) => fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);
  function noise(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y), fx = fract(x), fy = fract(y);
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    return (rand(ix, iy) * (1 - u) + rand(ix + 1, iy) * u) * (1 - v)
      + (rand(ix, iy + 1) * (1 - u) + rand(ix + 1, iy + 1) * u) * v;
  }
  function fbm(x, y) {
    return noise(x, y) * .55 + noise(x * 2.1 + 7, y * 2.1) * .28 + noise(x * 4.3, y * 4.3 + 19) * .17;
  }
  for (let tile = 0; tile < 4; tile++) for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const px = (x + .5) / 64 - 1, py = (y + .5) / 64 - 1;
    const warp = fbm(px * 2 + tile * 13, py * 2 + 7);
    const cloud = fbm(px * 5 + warp * 3 + tile * 19, py * 5 + warp * 2);
    const radius = Math.hypot(px, py), feather = Math.max(0, 1 - radius);
    const density = Math.pow(feather, 1.25) * Math.max(0, cloud * 1.8 - .40);
    const i = ((y + Math.floor(tile / 2) * 128) * 256 + x + tile % 2 * 128) * 4;
    const light = 100 + cloud * 155;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = light;
    image.data[i + 3] = Math.min(255, density * 650);
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas); texture.generateMipmaps = false;
  texture.minFilter = texture.magFilter = THREE.LinearFilter; return texture;
}

export function makeSkullSmoke(model) {
  model.updateWorldMatrix(true, true);
  const triangles = [], cumulative = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const normal = new THREE.Vector3(), edge = new THREE.Vector3(); let area = 0;
  model.traverse(m => {
    if (!m.isMesh) return;
    const p = m.geometry.attributes.position, indices = m.geometry.index;
    for (let i = 0; i < (indices?.count ?? p.count); i += 3) {
      a.fromBufferAttribute(p, indices ? indices.getX(i) : i).applyMatrix4(m.matrixWorld);
      b.fromBufferAttribute(p, indices ? indices.getX(i + 1) : i + 1).applyMatrix4(m.matrixWorld);
      c.fromBufferAttribute(p, indices ? indices.getX(i + 2) : i + 2).applyMatrix4(m.matrixWorld);
      normal.subVectors(b, a).cross(edge.subVectors(c, a));
      const weight = normal.length() * .5;
      if (weight < 1e-10) continue;
      normal.normalize(); triangles.push([...a.toArray(), ...b.toArray(), ...c.toArray(), ...normal.toArray()]);
      area += weight; cumulative.push(area);
    }
  });
  const anchors = new Float32Array(COUNT * 3), normals = new Float32Array(COUNT * 3);
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(COUNT * 3), sizes = new Float32Array(COUNT), alphas = new Float32Array(COUNT);
  const seeds = new Float32Array(COUNT), rotations = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    const target = hash(i + 4) * area; let lo = 0, hi = cumulative.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cumulative[mid] < target) lo = mid + 1; else hi = mid; }
    const t = triangles[lo], u = Math.sqrt(hash(i + 19)), v = hash(i + 83), weights = [1 - u, u * (1 - v), u * v];
    for (let axis = 0; axis < 3; axis++) {
      anchors[i * 3 + axis] = t[axis] * weights[0] + t[axis + 3] * weights[1] + t[axis + 6] * weights[2];
      normals[i * 3 + axis] = t[axis + 9];
    }
    seeds[i] = hash(i + 217);
  }
  for (const [name, array, n] of [['position', positions, 3], ['aSize', sizes, 1], ['aAlpha', alphas, 1], ['aRotation', rotations, 1]])
    geometry.setAttribute(name, new THREE.BufferAttribute(array, n).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  const uniforms = { uMap: { value: smokeAtlas() }, uFade: { value: 0 }, uHeight: { value: 1 } };
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, toneMapped: false, fog: false,
    vertexShader: `attribute float aSize,aAlpha,aRotation,aSeed;uniform float uHeight;
      varying float vAlpha,vRotation,vSeed;
      void main(){vAlpha=aAlpha;vRotation=aRotation;vSeed=aSeed;
        vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;
        gl_PointSize=clamp(aSize*projectionMatrix[1][1]*uHeight*.5/max(.1,-p.z),1.,220.);}`,
    fragmentShader: `uniform sampler2D uMap;uniform float uFade;varying float vAlpha,vRotation,vSeed;
      void main(){vec2 p=gl_PointCoord-.5;float c=cos(vRotation),s=sin(vRotation);
        vec2 uv=mat2(c,-s,s,c)*p+.5;if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))discard;
        float tile=floor(vSeed*3.999);vec2 offset=vec2(mod(tile,2.),floor(tile/2.));
        vec4 cloud=texture2D(uMap,(uv+offset)*.5);
        float alpha=cloud.a*vAlpha*uFade;if(alpha<.003)discard;
        vec3 color=mix(vec3(.07,.007,.012),vec3(.78,.025,.038),pow(cloud.r,1.6));
        gl_FragColor=vec4(color,alpha);}`,
  });
  const points = new THREE.Points(geometry, material); points.name = 'SukiSkullSmoke'; points.frustumCulled = false;
  function update(t, fade) {
    uniforms.uFade.value = fade; uniforms.uHeight.value = innerHeight * Math.min(devicePixelRatio, 2);
    for (let i = 0; i < COUNT; i++) {
      const seed = seeds[i], age = fract(t * (.65 + seed * .35) + hash(i + 61)), tail = i >= BODY;
      const curl = t * 2.2 + seed * 13 + age * 5, spread = age * (tail ? .20 : .045);
      const k = i * 3, lift = age * age * (tail ? .65 : .24);
      positions[k] = anchors[k] + normals[k] * spread + Math.sin(curl) * age * .065;
      positions[k + 1] = anchors[k + 1] + normals[k + 1] * spread + lift;
      positions[k + 2] = anchors[k + 2] + normals[k + 2] * spread - age * (tail ? 1.7 : .11) + Math.cos(curl) * age * .035;
      sizes[i] = (.075 + seed * .13) * (1 + age * (tail ? 2.8 : 1.3));
      const facing = .25 + .75 * Math.max(0, Math.min(1, normals[k + 2] * .8 + .35));
      alphas[i] = Math.pow(Math.sin(Math.PI * age), .8) * (tail ? .20 : .34) * facing;
      rotations[i] = seed * 6.28 + t * (.2 + seed * .4);
    }
    for (const name of ['position', 'aSize', 'aAlpha', 'aRotation']) geometry.attributes[name].needsUpdate = true;
  }
  return { points, update, inspect: () => ({ puffs: COUNT, surfacePuffs: BODY, trailingPuffs: COUNT - BODY,
    finite: Object.values(geometry.attributes).every(a => a.array.every(Number.isFinite)) }) };
}
