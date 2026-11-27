import './room.css';
import { initial, complete, failed, phaseChanged } from './bridge.js';

import * as THREE from 'three';
import { populateWelcomeCard, WELCOME_COPY } from './welcome-cards.js';
import { mountWelcomePolish } from './welcome-polish.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { makeJiggle } from './jiggle.js';
import { makeSelectionMoments } from './selection-moments.js';

const VOID = '#000000', INK = '#eceef0', MUTED = '#7c8088', FAINT = '#3d4148', CHROME = '#b8bcc2', RED = '#ff2a40';
const SCRAMBLE = 'AEKNRXZ0479#%&/<>+=*';
const COMPANIONS = [
  { id: 'rosie',  name: 'R.O.S.I.E',   code: 'OT-01', blurb: 'The original. Your default companion.',   color: '#00e0ff', card: true },
  { id: 'mxshy',  name: 'M.X.S.H.Y',   code: 'OT-02', blurb: 'Your companion. A little otherworldly.',  color: '#ff5fa8', card: true },
  { id: 'ang3l',  name: 'A.N.G.3.L',   code: 'OT-03', blurb: 'Cybernetic visor, mechanical wings.',     color: '#e8edf2', card: true },
  { id: 'suki',   name: 'S.U.K.I',     code: 'OT-04', blurb: 'Cream helmet, ruby eyes. System online.', color: '#ff3b46', card: true },
  { id: 'jester', name: 'J.E.S.T.E.R', code: 'OT-05', blurb: 'Your companion. A little unpredictable.', color: '#ffc23a', card: true },
];
const N = COMPANIONS.length, STEP = Math.PI * 2 / N;
const R = 4.6, MODEL_H = 1.7;
const NAME_POS = new THREE.Vector3(0, 1.5, 20), NAME_LOOK = new THREE.Vector3(0, 1.3, -20);
const PICK_POS = new THREE.Vector3(0, 1.12, R + 5.6), PICK_LOOK = new THREE.Vector3(0, 0.84, R);
const DONE_POS = new THREE.Vector3(0, 1.05, R + 4.5), DONE_LOOK = new THREE.Vector3(0, 0.95, R);
const TRAVERSE_FROM = 150, TRAVERSE_DUR = 3.2;

const params = new URLSearchParams(location.search);
const MODEL_DIR = '/characters';
const RESTS = ['Happy'];
const REST = 'Happy';
const ANIM = { dir: null, rest: 'Happy', greet: 'Bashful', happy: 'Happy', cheer: 'Happy' };
const FOLLOW = { headYaw: .5, headPitch: .25, bodyYaw: .22, rate: 4.8 };   // EMP site values
// Mixamo's reference body is slimmer than the companions, so hanging arms are held out just enough to clear their hips and sleeves:
// [upper arm at least this many degrees from vertical (front view), forearm carried out this many more at the elbow].
const ARM_CLEAR = { rosie: [13, 12], mxshy: [9, 9], ang3l: [8, 8], suki: [12, 11], jester: [10, 9] };
// Flesh jiggle on top of the hair/hat/sleeve springs every rig has. No rig has thigh bones, and Rosie's chest and seat and Jester's seat
// are weighted too faintly to show, so those weights are painted in at load.
const SOFT = { rosie: { thighs: true, boost: /^(breast|hip_soft)/ }, jester: { thighs: true, boost: /^hip_soft/ }, ang3l: { thighs: true } };
const JIGGLE = false;
const reduced = params.has('reduced') || matchMedia('(prefers-reduced-motion: reduce)').matches;
document.documentElement.classList.toggle('reduced', reduced);


const $ = (id) => document.getElementById(id);
const easeOutQuart = (k) => 1 - Math.pow(1 - k, 4);
const easeInOutCubic = (k) => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const TAU = Math.PI * 2;
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (e0, e1, x) => { const k = clamp01((x - e0) / (e1 - e0)); return k * k * (3 - 2 * k); };
const expo = (t, at, dur) => t <= at ? 0 : t >= at + dur ? 1 : 1 - Math.pow(2, -10 * (t - at) / dur);
const decay = (t, at, tau) => t < at ? 0 : Math.exp(-(t - at) / tau);
function hash(n) {
  let x = Math.imul(n | 0, 0x9E3779B1) ^ 0x85EBCA6B;
  x ^= x >>> 15; x = Math.imul(x, 0x2C1B3C6D); x ^= x >>> 12; x = Math.imul(x, 0x297A2D39); x ^= x >>> 15;
  return (x >>> 0) / 4294967295;
}
const hash2 = (a, b) => { const m = Math.imul(b | 0, 19349663); return hash(Math.imul(a | 0, 73856093) ^ ((m << 7) | (m >>> 25))); };

// ---------- grain ----------
{
  const c = document.createElement('canvas'); c.width = c.height = 160;
  const g = c.getContext('2d'), img = g.createImageData(160, 160), rnd = mulberry32(7);
  for (let i = 0; i < img.data.length; i += 4) { const v = rnd() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
  g.putImageData(img, 0, 0);
  $('grain').style.backgroundImage = `url(${c.toDataURL()})`;
}

// ---------- text decode ----------
function decode(el, text, dur = .7) {
  const id = el._dec = (el._dec || 0) + 1;
  if (reduced) { el.textContent = text; return; }
  const t0 = performance.now(), rnd = mulberry32(text.length * 97 + id);
  const tick = () => {
    if (el._dec !== id) return;
    const k = clamp01((performance.now() - t0) / (dur * 1000));
    const n = Math.floor(k * text.length);
    let out = '';
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      out += (i < n || ch === ' ' || ch === '.' || ch === ',') ? ch : SCRAMBLE[Math.floor(rnd() * SCRAMBLE.length)];
    }
    el.textContent = out;
    if (k < 1) setTimeout(tick, 45);
  };
  tick();
}

// ---------- renderer & scene ----------
const canvas = $('gl');
let renderer;
try {
  // alpha: Rosie's choose moment draws her alone on a clear canvas over the glyph field (scene.background keeps it opaque otherwise).
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
} catch (e) { $('err').style.display = 'block'; throw e; }
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.localClippingEnabled = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color(VOID);
scene.fog = new THREE.FogExp2(VOID, 0.12);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.05, 500);
const cam = { pos: new THREE.Vector3(0, 1.5, TRAVERSE_FROM), look: new THREE.Vector3(0, 1.3, TRAVERSE_FROM - 40) };
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  if (fxSized) sizeFx();
});

// ---------- star field, streaks, constellations ----------
const rnd = mulberry32(47);
const STAR_N = 2600;
const starPos = new Float32Array(STAR_N * 3), starCol = new Float32Array(STAR_N * 3);
for (let i = 0; i < STAR_N; i++) {
  let x, y, z;
  for (;;) {
    x = (rnd() * 2 - 1) * 70; y = -40 + rnd() * 90; z = -160 + rnd() * 330;
    if (Math.hypot(x, y - 1.4) < 5) continue;
    if (z > -25 && z < 40 && Math.hypot(x, y - 1) < 10) continue;
    break;
  }
  starPos.set([x, y, z], i * 3);
  const v = .25 + Math.pow(rnd(), 2.2) * .75;
  starCol.set([v, v, v * 1.03], i * 3);
}
const starGeo = new THREE.BufferGeometry();
starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
const starMat = new THREE.PointsMaterial({ size: 1.7, sizeAttenuation: false, vertexColors: true, fog: false, transparent: true, opacity: .9, depthWrite: false });
scene.add(new THREE.Points(starGeo, starMat));
// The sky is only for the flight in; from the name step on the room is pitch black.
let sky = 1;

const streakIdx = [];
for (let i = 0; i < STAR_N; i += 3) streakIdx.push(i);
const streakPos = new Float32Array(streakIdx.length * 6);
const streakGeo = new THREE.BufferGeometry();
streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPos, 3));
const streakMat = new THREE.LineBasicMaterial({ color: CHROME, transparent: true, opacity: 0, fog: false, depthWrite: false });
const streaks = new THREE.LineSegments(streakGeo, streakMat);
streaks.frustumCulled = false;
scene.add(streaks);
function updateStreaks(speed) {
  const len = Math.min(14, speed * .065);
  streakMat.opacity = clamp01(speed / 50) * .75 * sky;
  streaks.visible = streakMat.opacity > .01;
  if (!streaks.visible) return;
  streakIdx.forEach((s, j) => {
    const x = starPos[s * 3], y = starPos[s * 3 + 1], z = starPos[s * 3 + 2];
    streakPos.set([x, y, z, x, y, z - len], j * 6);
  });
  streakGeo.attributes.position.needsUpdate = true;
}

let constLines, constNodes;
{
  const pts = [], nodes = [];
  for (let g = 0; g < 7; g++) {
    const cx = (rnd() * 2 - 1) * 60, cy = 4 + rnd() * 34, cz = -150 + rnd() * 60;
    let px = cx, py = cy;
    const n = 4 + Math.floor(rnd() * 3);
    for (let k = 0; k < n; k++) {
      const nx = px + (rnd() * 2 - 1) * 9, ny = py + (rnd() * 2 - 1) * 6;
      pts.push(px, py, cz, nx, ny, cz);
      nodes.push(nx, ny, cz);
      px = nx; py = ny;
    }
  }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  constLines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: MUTED, transparent: true, opacity: .16, fog: false, depthWrite: false }));
  const ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.Float32BufferAttribute(nodes, 3));
  constNodes = new THREE.Points(ng, new THREE.PointsMaterial({ color: CHROME, size: 2.6, sizeAttenuation: false, fog: false, transparent: true, opacity: .8 }));
  scene.add(constLines, constNodes);
}

// ---------- floor ----------
const floor = new THREE.Mesh(new THREE.CircleGeometry(48, 128), new THREE.MeshStandardMaterial({ color: '#0b0d11', roughness: .82, metalness: .15 }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);
function circle(r, color, opacity, seg = 256) {
  const p = [];
  for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI * 2; p.push(Math.sin(a) * r, .003, Math.cos(a) * r); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
}

// ---------- lights ----------
const key = new THREE.SpotLight('#ffffff', 0, 0, .44, .8, 2);
key.position.set(1.7, 4.8, R + 3.6); key.target.position.set(0, .9, R);
const rim = new THREE.SpotLight(COMPANIONS[0].color, 0, 0, .4, .6, 2);
rim.position.set(-1.5, 2.6, R - 2.6); rim.target.position.set(0, 1.4, R);
const rim2 = new THREE.SpotLight('#ffffff', 0, 0, .55, .6, 2);
rim2.position.set(1.7, 2.3, R - 2.4); rim2.target.position.set(0, 1.0, R);
const fill = new THREE.DirectionalLight('#a9bccd', 0);
fill.position.set(-3, 2, R + 6);
// Lights the companion from the sword as it forms; always in the scene so adding it never recompiles the materials.
const glow = new THREE.PointLight('#ffffff', 0, 3, 2);
scene.add(key, key.target, rim, rim.target, rim2, rim2.target, fill, glow);
const rimTarget = new THREE.Color(COMPANIONS[0].color);
let lightLevel = 0;
function applyLights() {
  key.intensity = 62 * lightLevel;
  rim.intensity = 70 * lightLevel;
  rim2.intensity = 30 * lightLevel;
  fill.intensity = .35 * lightLevel;
  scene.fog.density = .2 - .14 * lightLevel;   // unlit, the far ring sinks fully into the dark
  scene.environmentIntensity = .05 + .15 * lightLevel;
  starMat.opacity = (.9 - .35 * lightLevel) * sky;
  constLines.material.opacity = .16 * sky; constNodes.material.opacity = .8 * sky;
}

// ---------- the boot's logo, standing in the middle of the ring ----------
// Same parser, graphite and edge lines as boot-prototype-v7.
function makeEnv(extra) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#1a1e26'); g.addColorStop(0.5, '#07080b'); g.addColorStop(1, '#020203');
  x.fillStyle = g; x.fillRect(0, 0, 1024, 512);
  x.fillStyle = '#ffffff';
  x.globalAlpha = 0.95; x.fillRect(380, 70, 260, 26);
  x.globalAlpha = 0.8; x.fillRect(120, 150, 34, 200);
  x.globalAlpha = 0.6; x.fillRect(820, 180, 60, 120);
  x.globalAlpha = 0.35; x.fillStyle = '#cfe0ff'; x.fillRect(0, 300, 1024, 6);
  if (extra) extra(x);
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping; tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
async function loadGLB(url) {
  const buf = await (await fetch(url)).arrayBuffer();
  const dv = new DataView(buf), jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  const bin = 20 + jsonLen + 8;
  const acc = (i) => {
    const a = json.accessors[i], bv = json.bufferViews[a.bufferView];
    const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const Arr = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array }[a.componentType];
    const off = bin + (bv.byteOffset || 0) + (a.byteOffset || 0);
    return new THREE.BufferAttribute(new Arr(buf.slice(off, off + a.count * n * Arr.BYTES_PER_ELEMENT)), n);
  };
  return json.nodes.map((node) => {
    const p = json.meshes[node.mesh].primitives[0], g = new THREE.BufferGeometry();
    g.setAttribute('position', acc(p.attributes.POSITION)); g.setAttribute('normal', acc(p.attributes.NORMAL)); g.setIndex(acc(p.indices));
    return { name: node.name, geometry: g, t: node.translation || [0, 0, 0], r: node.rotation || [0, 0, 0, 1], s: node.scale || [1, 1, 1] };
  });
}
const graphite = () => new THREE.MeshStandardMaterial({
  color: new THREE.Color().setRGB(0.012, 0.014, 0.018, THREE.LinearSRGBColorSpace), metalness: 0.55, roughness: 0.31, transparent: true,
});
const LOGO_Y = 1.45;
const logo = new THREE.Group(), logoMat = graphite();
const logoEdge = new THREE.LineBasicMaterial({ color: 0xe4e6e9, transparent: true, opacity: 0 });
logoMat.envMap = makeEnv();
logo.position.y = LOGO_Y; logo.scale.setScalar(1.4); logo.visible = false;
scene.add(logo);
let logoLoaded = false;
loadGLB('/welcome/boot-logo.glb').then((parts) => {
  const orient = new THREE.Group();
  orient.rotation.x = Math.PI / 2; logo.add(orient);
  for (const p of parts) for (const m of [new THREE.Mesh(p.geometry, logoMat), new THREE.LineSegments(new THREE.EdgesGeometry(p.geometry, 25), logoEdge)]) {
    m.position.fromArray(p.t); m.quaternion.fromArray(p.r); m.scale.fromArray(p.s); orient.add(m);
  }
  logoLoaded = true;
}).catch((e) => console.error('logo failed', e));

// ---------- ring of companions ----------
const ring = new THREE.Group();
scene.add(ring);
let ringTarget = 0, ringNudge = 0;

const shadowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,.9)'); gr.addColorStop(.55, 'rgba(0,0,0,.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();

const slots = COMPANIONS.map((c, i) => {
  const slot = new THREE.Group();
  const a = i * STEP;
  slot.position.set(Math.sin(a) * R, 0, Math.cos(a) * R);
  slot.rotation.y = a;
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: .8 }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = .002;
  const base = circle(.46, c.color, .15, 96);
  slot.add(shadow, base);
  ring.add(slot);
  return { c, slot, base, model: null, pivot: null, head: null, neck: null, arms: [], posed: new Map(), jiggle: null, fx: 0, fy: 0, mixer: null, actions: {}, mats: [], current: null, after: null, emph: 0 };
});

const fontsReady = Promise.all([
  document.fonts.load('500 46px "JetBrains Mono"'), document.fonts.load('400 12px "JetBrains Mono"'),
]);

function setAnim(s, name, { once = false, fade = .4, then = null } = {}) {
  if (reduced || !s.mixer) return;
  const next = s.actions[name];
  if (!next) return;
  s.after = then;
  if (s.current === next && !once) return;
  next.reset();
  next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
  next.clampWhenFinished = once;
  next.play();
  if (s.current && s.current !== next) s.current.crossFadeTo(next, fade, false);
  s.current = next;
}

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const loadTimes = {};
const modelsReady = Promise.all(slots.map(async (s) => {
  const t0 = performance.now();
  try {
    const [gltf, motions, selectionMotions] = await Promise.all([
      loader.loadAsync(initial.models[s.c.id]),
      // no-cache: the motions get re-baked while the page is in use, and a stale copy silently drops new clips.
      ANIM.dir ? fetch(`${ANIM.dir}/${s.c.id}.json`, { cache: 'no-cache' }).then((r) => r.json()) : null,
      fetch(`/welcome/motions/${s.c.id}.json`).then((r) => { if (!r.ok) throw new Error('Missing selection motion'); return r.json(); }),
    ]);
    const root = gltf.scene;
    // Ang3l's wings hang off the scene root, not her skeleton (authored for near-still clips), so full-body motion left them behind.
    // Pin them to her upper back while she's still in the bind pose.
    const wings = root.getObjectByName('Wings_Control'), chest = root.getObjectByName('chest');
    if (wings && chest) { root.updateMatrixWorld(true); chest.attach(wings); }
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      for (const m of [].concat(o.material)) { m.envMap = scene.environment; s.mats.push(m); }
    });
    s.mixer = new THREE.AnimationMixer(root);
    for (const clip of gltf.animations) s.actions[clip.name] = s.mixer.clipAction(clip);
    const pose = s.actions.Happy;
    pose?.play();
    s.mixer.update(0);
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const k = MODEL_H / (box.max.y - box.min.y);
    root.scale.multiplyScalar(k);
    root.position.set(-(box.min.x + box.max.x) / 2 * k, -box.min.y * k, -(box.min.z + box.max.z) / 2 * k);
    s.pivot = new THREE.Group();
    s.pivot.add(root);
    s.slot.add(s.pivot);
    s.model = root;
    s.head = root.getObjectByName('head'); s.neck = root.getObjectByName('neck');
    s.current = pose;
    if (!reduced) {
      pose?.stop();
      s.current = null;
      root.updateMatrixWorld(true);
      if (JIGGLE) s.jiggle = makeJiggle(root, s.slot, SOFT[s.c.id]);
      const bone = (n) => root.getObjectByName(n);
      if (motions && bone('thighL') && bone('thighR')) s.arms = [[bone('upper_armL'), bone('forearmL'), bone('handL'), 1], [bone('upper_armR'), bone('forearmR'), bone('handR'), -1]].filter(([a, f, h]) => a && f && h);
      s.thighs = [bone('thighL'), bone('thighR')];

      if (motions) s.actions = Object.fromEntries(motions.map((j) => { const c = THREE.AnimationClip.parse(j); return [c.name, s.mixer.clipAction(c)]; }));
      setAnim(s, ANIM.rest, { fade: 0 });
      if (s.current) s.current.time = rnd() * s.current.getClip().duration;
    }
    for (const j of selectionMotions) { const c = THREE.AnimationClip.parse(j); s.actions[c.name] = s.mixer.clipAction(c); }
    s.mixer.addEventListener('finished', (e) => {
      if (e.action === s.current && s.after) { const n = s.after; s.after = null; setAnim(s, n, { fade: .5 }); }
    });
    loadTimes[s.c.id] = Math.round(performance.now() - t0);
  } catch (e) {
    console.error(`model ${s.c.id} failed`, e);
    loadTimes[s.c.id] = 'failed'; failed('A companion could not load. You can continue with simple setup.');
  }
}));

// ---------- the sword: conjured on choose, one slash cuts to the desktop ----------
// Blade, chrome, ring and impact frame are boot-prototype-v7's. The arm swing is procedural, a stand-in until a Mixamo slash is picked.
const HOLE = [0.019, 0.7562], GRIP = new THREE.Vector3(0.019, 0.87, 0), SWORD_K = .9;
const REVEAL = [.45, 1.05], WIND = [1.7, 2.12], SWING = 2.12, SWING_DUR = .13, CUT = SWING + SWING_DUR / 2;
const IMPACT = [0.05, 0.09, 0.14], IMPACT_TAIL = 0.4, DESK_AT = CUT + .9;
const CHOSEN_POS = new THREE.Vector3(0, 1.22, R + 6.2), CHOSEN_LOOK = new THREE.Vector3(0, 1.12, R);
// Poses in the companion's slot space: hand offsets from the right shoulder in arm lengths, blade = grip-to-tip direction.
const CONJ_HAND = new THREE.Vector3(-.35, -.5, .55), CONJ_BLADE = new THREE.Vector3(-.12, 1, .1).normalize(), CONJ_FACE = new THREE.Vector3(0, 0, 1);
const WIND_HAND = new THREE.Vector3(-.15, .55, -.25), END_HAND = new THREE.Vector3(.6, -.6, .5);
// The slash turns the blade through the plane spanned by SW_X and SW_Y (tilted back at the top), clockwise as seen from the camera.
const SW_X = new THREE.Vector3(1, 0, 0), SW_Y = new THREE.Vector3(0, 1, -.35).normalize(), SW_FACE = new THREE.Vector3().crossVectors(SW_X, SW_Y);
const PHI0 = THREE.MathUtils.degToRad(145), THETA = Math.PI;
const ELBOW = new THREE.Vector3(-.5, -.8, -.3).normalize();
const glide = (t, at, dur) => { const u = clamp01((t - at) / dur); return u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; };

const swordG = new THREE.Group();
const clipLocal = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), swordClip = new THREE.Plane();
let blade3D = null, swordMat = null, ringMat = null, motes = null, swordReady = false, swordWarm = 0;

function ringTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d'), R = 138;
  x.translate(256, 256); x.strokeStyle = x.fillStyle = x.shadowColor = '#ffffff';
  x.shadowBlur = 44; x.lineWidth = 10; x.globalAlpha = 0.55; x.beginPath(); x.arc(0, 0, R, 0, TAU); x.stroke();
  x.shadowBlur = 12; x.lineWidth = 5; x.globalAlpha = 1; x.beginPath(); x.arc(0, 0, R, 0, TAU); x.stroke();
  x.lineWidth = 4;
  for (let k = 0; k < 4; k++) {
    x.save(); x.rotate(k * Math.PI / 2 + Math.PI / 2);
    x.clearRect(R - 17, -17, 34, 34); x.strokeRect(R - 14, -14, 28, 28); x.fillRect(R - 4, -4, 8, 8);
    x.restore();
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
}
function engraving() {
  const c = document.createElement('canvas'); c.width = 320; c.height = 60;
  const x = c.getContext('2d');
  x.font = '500 34px "JetBrains Mono"'; x.textAlign = 'center'; x.textBaseline = 'middle';
  [...'ORION'].forEach((ch, i) => { x.fillStyle = '#d6d9de'; x.fillText(ch, 160 + (i - 2) * 46, 32); });
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
}
function buildSword(geo) {
  swordMat = new THREE.MeshStandardMaterial({
    color: 0xe2e5e9, metalness: 1, roughness: 0.15, envMapIntensity: 6, fog: false, clippingPlanes: [swordClip],
    envMap: makeEnv((x) => {
      x.fillStyle = '#ffffff'; x.globalAlpha = 1; x.fillRect(560, 110, 7, 280); x.fillRect(300, 230, 160, 4);
      const rnd = mulberry32(11);
      for (let i = 0; i < 44; i++) { x.globalAlpha = 0.4 + 0.6 * rnd(); const s = 2 + rnd() * 5; x.fillRect(rnd() * 1024, 40 + rnd() * 320, s, s); }
    }),
  });
  blade3D = new THREE.Mesh(geo, swordMat);
  blade3D.position.copy(GRIP).negate();
  blade3D.frustumCulled = false;
  swordG.add(blade3D); swordG.scale.setScalar(SWORD_K);
  ringMat = new THREE.MeshBasicMaterial({ map: ringTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false, clippingPlanes: [swordClip] });
  const ringGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), ringMat);
  ringGlow.position.set(HOLE[0], HOLE[1], 0.044); blade3D.add(ringGlow);
  const word = new THREE.Mesh(new THREE.PlaneGeometry(0.042, 0.0079), new THREE.MeshBasicMaterial({
    map: engraving(), transparent: true, depthWrite: false, toneMapped: false, opacity: 0.85, fog: false, clippingPlanes: [swordClip] }));
  word.position.set(HOLE[0], 0.802, 0.036); blade3D.add(word);

  // Motes swirl in from around the companion and settle onto the blade just as the reveal passes them.
  const M = 560, rnd = mulberry32(5);
  const pos = new Float32Array(M * 3), off = new Float32Array(M * 3), info = new Float32Array(M * 4);
  for (let i = 0; i < M; i++) {
    const y = Math.pow(rnd(), .8) * .97, a = rnd() * TAU, r = .25 + rnd() * .6;
    pos.set([HOLE[0] + (rnd() - .5) * .05, y, (rnd() - .5) * .02], i * 3);
    off.set([Math.cos(a) * r, (rnd() - .35) * .5, Math.sin(a) * r], i * 3);
    const dur = .4 + rnd() * .3, front = lerp(REVEAL[0], REVEAL[1], (GRIP.y - y) / GRIP.y);
    info.set([front - dur + (rnd() - .5) * .12, dur, .8 + 3.4 * Math.pow(rnd(), 3), rnd() * 100], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('offset', new THREE.BufferAttribute(off, 3));
  g.setAttribute('info', new THREE.BufferAttribute(info, 4));
  motes = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { uTime: { value: -10 }, uScale: { value: 1 }, uColor: { value: new THREE.Color('#ffffff') } },
    vertexShader: `
      attribute vec3 offset; attribute vec4 info;
      uniform float uTime, uScale;
      varying float vA;
      void main() {
        float k = clamp((uTime - info.x) / info.y, 0.0, 1.0), e = 1.0 - pow(1.0 - k, 3.0), w = (1.0 - e) * 2.6;
        vec3 o = offset * (1.0 - e);
        o = vec3(o.x * cos(w) - o.z * sin(w), o.y, o.x * sin(w) + o.z * cos(w));
        vA = smoothstep(0.0, 0.2, k) * (1.0 - smoothstep(0.85, 1.0, k)) * (0.7 + 0.3 * sin(uTime * 23.0 + info.w));
        vec4 mv = modelViewMatrix * vec4(position + o, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = vA > 0.0 ? info.z * uScale * 14.0 / -mv.z : 0.0;
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      varying float vA;
      void main() {
        float a = vA * smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(uColor * a, a);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  motes.frustumCulled = false; blade3D.add(motes);
}
// Built after the companions; drawn once fully clipped so its shaders and 1.3M-vertex buffers are ready before anyone picks.
const swordAssetsReady = modelsReady.then(async () => {
  const draco = new DRACOLoader().setDecoderPath('/draco/gltf/');
  const gltf = await new GLTFLoader().setDRACOLoader(draco).loadAsync('/welcome/sword-chakra.glb');
  draco.dispose();
  await fontsReady;
  buildSword(gltf.scene.getObjectByProperty('type', 'Mesh').geometry);
  if (ch.t < 0) { clipLocal.constant = -2; swordG.position.set(0, 1, R); scene.add(swordG); swordWarm = 2; }
  sizeFx();
  // One glyph pass on a hidden canvas pays the atlas upload and first readback now instead of on the impact's first frame.
  b.fillStyle = '#888'; b.fillRect(0, 0, W, H); glyphPass(0, 1, 0); o.clearRect(0, 0, W, H);
  swordReady = true;
}).catch((e) => { console.error('sword failed', e); failed('An entrance effect could not load. You can continue with simple setup.'); });

const ch = { m: null, t: -1, hold: null, s: null, tok: 0, fired: new Set(), bones: null, L: .5, sh: new THREE.Vector3(), cam0: [new THREE.Vector3(), new THREE.Vector3()], P: null, u: null, shot: false };
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qI = new THREE.Quaternion(), _m4 = new THREE.Matrix4();
const _X = new THREE.Vector3(), _Y = new THREE.Vector3(), _Z = new THREE.Vector3(), _bd = new THREE.Vector3();
const _hand = new THREE.Vector3(), _grip = new THREE.Vector3(), _T = new THREE.Vector3(), _E = new THREE.Vector3(), _D = new THREE.Vector3(), _P = new THREE.Vector3();
function bladeQuat(b, n, q) {
  _Y.copy(b).negate();   // the model's +y runs from the tip to the pommel
  _Z.copy(n).addScaledVector(_Y, -n.dot(_Y)).normalize();
  _X.crossVectors(_Y, _Z);
  return q.setFromRotationMatrix(_m4.makeBasis(_X, _Y, _Z));
}
const swingBlade = (e, out) => out.copy(SW_X).multiplyScalar(Math.cos(PHI0 - THETA * e)).addScaledVector(SW_Y, Math.sin(PHI0 - THETA * e));
// Hand target and sword grip/orientation at time t, in slot space.
function swordAt(t, hand, grip, q) {
  const sw = glide(t, SWING, SWING_DUR), wd = glide(t, WIND[0], WIND[1] - WIND[0]);
  if (t < SWING) {
    hand.lerpVectors(CONJ_HAND, WIND_HAND, wd);
    hand.y += .03 * Math.sin(t * 3.1) * (1 - wd);
    bladeQuat(CONJ_BLADE, CONJ_FACE, _q2);
    bladeQuat(swingBlade(0, _bd), SW_FACE, q);
    q.slerpQuaternions(_q2, q, wd);
  } else {
    hand.lerpVectors(WIND_HAND, END_HAND, sw); hand.z += .45 * Math.sin(Math.PI * sw);
    bladeQuat(swingBlade(sw, _bd), SW_FACE, q);
  }
  if (hand.length() > .98) hand.setLength(.98);
  hand.multiplyScalar(ch.L).add(ch.sh);
  grip.copy(hand).sub(ch.sh).setLength(.055).add(hand);
}
function bladePoint(t, y, out) {
  swordAt(t, _hand, _grip, _q);
  return ch.s.slot.localToWorld(out.set(HOLE[0] - GRIP.x, y - GRIP.y, 0).multiplyScalar(SWORD_K).applyQuaternion(_q).add(_grip));
}
const _pa = new THREE.Vector3(), _pb = new THREE.Vector3();
function aimBone(bone, child, dir, w) {
  _pa.subVectors(child.getWorldPosition(_pa), bone.getWorldPosition(_pb)).normalize();
  _qs.setFromUnitVectors(_pa, dir).slerp(_qI, 1 - w);
  bone.parent.getWorldQuaternion(_pw);
  bone.quaternion.premultiply(_pw.clone().invert().multiply(_qs).multiply(_pw));
  bone.updateWorldMatrix(false, true);
}
// Two-bone IK on the right arm: the elbow bends toward ELBOW, the wrist lands on the target.
function reach(target, w) {
  const { ua, fa, hand } = ch.bones;
  const S = ua.getWorldPosition(new THREE.Vector3());
  const l1 = S.distanceTo(fa.getWorldPosition(_E)), l2 = _E.distanceTo(hand.getWorldPosition(_P));
  _D.subVectors(target, S);
  const d = Math.min(l1 + l2 - 1e-3, Math.max(Math.abs(l1 - l2) + 1e-3, _D.length()));
  _D.normalize();
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  ch.s.slot.getWorldQuaternion(_q2);
  _P.copy(ELBOW).applyQuaternion(_q2); _P.addScaledVector(_D, -_P.dot(_D)).normalize();
  _E.copy(S).addScaledVector(_D, a).addScaledVector(_P, h);
  aimBone(ua, fa, _T.subVectors(_E, S).normalize(), w);
  aimBone(fa, hand, _T.copy(S).addScaledVector(_D, d).sub(_E).normalize(), w);
}

function updateChoose(dt) {
  if (ch.tok !== token) { endChoose(false); return; }
  if (ch.m) { ch.m.update(dt); return; }
  ch.t = ch.hold ?? ch.t + dt;
  const t = ch.t, s = ch.s, c = s.c;
  const at = (name, when, fn) => { if (t >= when && !ch.fired.has(name)) { ch.fired.add(name); fn(); } };
  at('done', .55, () => {
    show('done', true);
    decode($('welcomeLine'), `Welcome, ${profileName}.`, .8);
    $('welcomeMeta').innerHTML = `<b></b> &middot; <span></span> &middot; Online`;
    $('welcomeMeta').querySelector('b').textContent = c.code;
    $('welcomeMeta').querySelector('span').textContent = c.name;
  });
  at('cut', CUT, () => { $('done').classList.add('cut'); show('done', false); fx.classList.add('impact'); });
  at('desk', DESK_AT, () => endChoose(true));
  if (ch.t < 0) return;

  const k = easeInOutCubic(clamp01(t / 1.4)), push = smooth(WIND[0], CUT, t);
  cam.pos.lerpVectors(ch.cam0[0], CHOSEN_POS, k); cam.look.lerpVectors(ch.cam0[1], CHOSEN_LOOK, k);
  cam.pos.z -= .55 * push; cam.look.y += .06 * push;

  // The body leans into it: chest turns away on the wind-up and through on the slash.
  const sw = glide(t, SWING, SWING_DUR);
  turnBone(ch.bones.chest, -.32 * glide(t, WIND[0], WIND[1] - WIND[0]) + .7 * sw, .08 * sw);
  ch.bones.chest.updateWorldMatrix(false, true);
  s.slot.updateWorldMatrix(true, false);
  ch.sh.copy(ch.bones.ua.getWorldPosition(_T)); s.slot.worldToLocal(ch.sh);
  swordAt(t, _hand, _grip, _q);
  reach(s.slot.localToWorld(_T.copy(_hand)), smooth(0, .45, t));
  swordG.position.copy(_grip); swordG.quaternion.copy(_q);

  clipLocal.constant = -lerp(GRIP.y + .13, -.01, smooth(REVEAL[0], REVEAL[1], t));
  motes.material.uniforms.uTime.value = t;
  swordMat.envMapRotation.y = lerp(.7, -.6, smooth(1.15, 1.75, t)) + 2.2 * sw;
  ringMat.color.setScalar(smooth(.8, 1.05, t) * (1 + .9 * decay(t, 1.08, .25) + .15 * Math.sin(t * 9)));
  glow.intensity = 4 * smooth(REVEAL[0], .8, t) * (1 - .7 * smooth(1.1, 1.6, t)) + 6 * decay(t, CUT, .08);
  bladePoint(t, .45, glow.position);
}

// ---------- impact frame (boot-prototype-v7's, drawn over the live scene) ----------
const VOID_FX = '#000000';
const fx = $('fx'), o = fx.getContext('2d'), under = $('under'), uc = under.getContext('2d');
const base = document.createElement('canvas'), b = base.getContext('2d');
const cutShot = document.createElement('canvas'), cutCtx = cutShot.getContext('2d');
const snap = document.createElement('canvas'), snapCtx = snap.getContext('2d'), chan = document.createElement('canvas'), chanCtx = chan.getContext('2d');
const small = document.createElement('canvas'), sctx = small.getContext('2d', { willReadFrequently: true });
const atlas = document.createElement('canvas');
const wallpaper = new Image(), wallFit = document.createElement('canvas');
wallpaper.onload = () => { if (fxSized) fitWall(); };
wallpaper.src = '/wallpapers/stock.png';
let W = 0, H = 0, S = 1, cw = 12, chh = 20, cols = 0, rows = 0, fxSized = false;
const LEVELS = [[], ['.', '·', ':', '-'], ['+', '=', '/', '<', '>', '*'], ['A', 'E', 'K', 'N', 'R', 'X', 'Z', '0', '4', '7', '9'], ['#', '%', '&', '@', '8', '$']];
const LEVEL_ALPHA = [0, 0.36, 0.56, 0.8, 1];
const ATLAS_COLORS = ['#dfe2e6', '#39ff88', '#00e0ff', '#ff3ea5'];
const GLYPHS = LEVELS.flat();
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const LEVEL_START = LEVELS.map((_, i) => LEVELS.slice(0, i).reduce((n, l) => n + l.length, 0));
function sizeFx() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  W = Math.round(innerWidth * dpr); H = Math.round(innerHeight * dpr); S = H / 1080;
  for (const c of [fx, under, base, cutShot, snap, chan, wallFit]) { c.width = W; c.height = H; }
  cw = Math.max(6, Math.round(12 * S)); chh = Math.max(10, Math.round(20 * S));
  cols = Math.ceil(W / cw); rows = Math.ceil(H / chh);
  small.width = cols; small.height = rows; sctx.imageSmoothingQuality = 'high';
  atlas.width = GLYPHS.length * cw; atlas.height = ATLAS_COLORS.length * chh;
  const a = atlas.getContext('2d');
  a.font = `500 ${Math.round(chh * 0.74)}px "JetBrains Mono"`; a.textAlign = 'center'; a.textBaseline = 'middle';
  ATLAS_COLORS.forEach((col, r) => { a.fillStyle = col; GLYPHS.forEach((g, i) => a.fillText(g, i * cw + cw / 2, r * chh + chh / 2 + 1)); });
  if (motes) motes.material.uniforms.uScale.value = renderer.getDrawingBufferSize(new THREE.Vector2()).y / 1080;
  fxSized = true;
  fitWall();
}
// Decoding the full-size wallpaper on its first draw stalls a frame, so it is fitted ahead of time, not mid-cut.
function fitWall() {
  if (!wallpaper.naturalWidth) return;
  const x = wallFit.getContext('2d'), k = Math.max(W / wallpaper.naturalWidth, H / wallpaper.naturalHeight), iw = wallpaper.naturalWidth * k, ih = wallpaper.naturalHeight * k;
  x.drawImage(wallpaper, (W - iw) / 2, (H - ih) / 2, iw, ih);
}
const _sp = new THREE.Vector3();
const toPx = (v) => { _sp.copy(v).project(camera); return [(_sp.x + 1) / 2 * W, (1 - _sp.y) / 2 * H]; };
const bladePx = (t, y) => toPx(bladePoint(t, y, _T));

function sparkle(ctx, x, y, s, ang) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 1.3);
  g.addColorStop(0, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, s * 1.3, 0, TAU); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(0, -s);
  ctx.quadraticCurveTo(0, 0, s, 0); ctx.quadraticCurveTo(0, 0, 0, s); ctx.quadraticCurveTo(0, 0, -s, 0); ctx.quadraticCurveTo(0, 0, 0, -s); ctx.fill();
  ctx.restore();
}
// The bright parts drawn over the 3D: reveal scan line, ring flare, a glint running down the blade, and the slash's smear.
function overlays(ctx, t) {
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  if (t > REVEAL[0] && t < REVEAL[1] + .06) {
    const y = -clipLocal.constant, half = y > .66 && y < .81 ? .14 : y > .81 ? .05 : .02 + .05 * Math.min(1, y / .4);
    const fade = smooth(REVEAL[0], REVEAL[0] + .06, t) * (1 - smooth(REVEAL[1], REVEAL[1] + .06, t));
    const [ax, ay] = toPx(bladePoint(t, y, _T).clone()), mid = [ax, ay];
    swordAt(t, _hand, _grip, _q);
    const across = (dx) => toPx(ch.s.slot.localToWorld(_T.set(HOLE[0] - GRIP.x + dx, y - GRIP.y, 0).multiplyScalar(SWORD_K).applyQuaternion(_q).add(_grip)));
    const [x0, y0] = across(-half * 1.8), [x1, y1] = across(half * 1.8);
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(.5, `rgba(255,255,255,${fade})`); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = g; ctx.lineWidth = 2 * S; ctx.shadowColor = '#fff'; ctx.shadowBlur = 14 * S;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); ctx.shadowBlur = 0;
    sparkle(ctx, mid[0], mid[1], 9 * S * fade, t * 4);
  }
  const flare = smooth(1.04, 1.1, t) * (1 - smooth(1.2, 1.55, t));
  if (flare > .01) { const [x, y] = bladePx(t, HOLE[1]); sparkle(ctx, x, y, 34 * S * flare, t * 1.5); }
  const gl = clamp01((t - 1.2) / .45);
  if (gl > 0 && gl < 1) { const [x, y] = bladePx(t, lerp(.66, .04, gl)); sparkle(ctx, x, y, 16 * S * Math.sin(Math.PI * gl), .4); }
  if (t > SWING && t < CUT + .12) {
    // A crescent: widest at the blade, tapering to the tip's path as it trails off.
    const n = 24, span = .07, fadeOut = 1 - smooth(CUT, CUT + .12, t), tip = [], inner = [];
    for (let j = 0; j <= n; j++) { const tt = Math.max(SWING, t - span * j / n); tip.push(bladePx(tt, .01)); inner.push(bladePx(tt, lerp(.3, .02, j / n))); }
    for (let j = 0; j < n; j++) {
      const a = Math.pow(1 - j / n, 1.6) * fadeOut, g = ctx.createLinearGradient(...tip[j], ...inner[j]);
      g.addColorStop(0, `rgba(236,242,255,${.75 * a})`); g.addColorStop(.35, `rgba(200,214,255,${.22 * a})`); g.addColorStop(1, 'rgba(200,214,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(...tip[j]); ctx.lineTo(...tip[j + 1]); ctx.lineTo(...inner[j + 1]); ctx.lineTo(...inner[j]); ctx.fill();
    }
    ctx.lineWidth = 2.5 * S; ctx.lineCap = 'round';
    for (let j = 0; j < n; j++) {
      ctx.strokeStyle = `rgba(255,255,255,${(1 - j / n) * fadeOut})`;
      ctx.beginPath(); ctx.moveTo(...tip[j]); ctx.lineTo(...tip[j + 1]); ctx.stroke();
    }
  }
  ctx.restore();
}
function glyphPass(t, d, g) {
  sctx.clearRect(0, 0, cols, rows); sctx.drawImage(base, 0, 0, cols, rows);
  const img = sctx.getImageData(0, 0, cols, rows).data;
  const lum = (i) => Math.max(0, (0.2126 * img[i] + 0.7152 * img[i + 1] + 0.0722 * img[i + 2]) / 255 - 0.035);
  const tick = Math.floor(t * 12), tearTick = Math.floor(t * 9);
  o.fillStyle = VOID_FX;
  for (let r = 0; r < rows; r++) {
    const band = Math.floor(r / 3), torn = hash2(band, tearTick) < 0.12 * g;
    const shift = torn ? Math.round((hash2(band, tearTick + 77) - 0.5) * 18) : 0;
    for (let c = 0; c < cols; c++) {
      if (hash2(Math.floor(c / 5) * 131 + Math.floor(r / 3), 9) * 0.65 + hash2(c, r) * 0.35 >= d) continue;
      const x = c * cw, y = r * chh;
      if (d < 1) o.fillRect(x, y, cw, chh);
      const sc = Math.min(cols - 2, Math.max(1, c - shift)), sr = Math.min(rows - 2, Math.max(1, r));
      const i = (sr * cols + sc) * 4;
      const edge = Math.abs(lum(i + 4) - lum(i - 4)) + Math.abs(lum(i + cols * 4) - lum(i - cols * 4));
      const v = Math.pow(lum(i), 0.55) * 4.5 + edge * 4 + (BAYER[(r & 3) * 4 + (c & 3)] - 7.5) / 16;
      const lvl = Math.max(0, Math.min(4, Math.round(v)));
      if (!lvl) continue;
      const set = LEVELS[lvl], slow = lvl > 2 ? 1 : 3;
      const gi = LEVEL_START[lvl] + Math.floor(hash2(c * 7 + r * 1931, Math.floor((tick + hash2(c, r) * 8) / slow)) * set.length);
      const color = torn && hash2(c, tick) < 0.07 ? 1 + (band % 3) : 0;
      o.globalAlpha = LEVEL_ALPHA[lvl];
      o.drawImage(atlas, gi * cw, color * chh, cw, chh, x, y, cw, chh);
    }
  }
  o.globalAlpha = 1;
}
function snapshot() { snapCtx.globalCompositeOperation = 'copy'; snapCtx.drawImage(fx, 0, 0); }
function invert() {
  o.globalCompositeOperation = 'difference'; o.fillStyle = '#fff'; o.fillRect(0, 0, W, H);
  snapshot(); o.globalCompositeOperation = 'multiply'; o.drawImage(snap, 0, 0);
  o.globalCompositeOperation = 'source-over';
}
// Speed lines converging on the point of impact.
function focusLines(seed, [px, py]) {
  o.save(); o.setTransform(S, 0, 0, S, px, py); o.fillStyle = VOID_FX;
  for (let i = 0; i < 96; i++) {
    const a = hash2(i, 300 + seed) * TAU, c = Math.cos(a), s = Math.sin(a);
    const r0 = 430 + 380 * hash2(i, 310 + seed), w = 1 + 11 * Math.pow(hash2(i, 320 + seed), 2.2);
    o.globalAlpha = 0.45 + 0.55 * hash2(i, 330 + seed);
    o.beginPath(); o.moveTo(c * r0, s * r0 * 0.62);
    o.lineTo(c * 2600 - s * w, s * 2600 + c * w); o.lineTo(c * 2600 + s * w, s * 2600 - c * w); o.fill();
  }
  o.restore();
}
function rgbSplit(dx) {
  if (dx < 1) return;
  snapshot();
  o.globalCompositeOperation = 'source-over'; o.fillStyle = '#000'; o.fillRect(0, 0, W, H);
  for (const [col, x] of [['#ff0000', dx], ['#00ffff', -dx]]) {
    chanCtx.globalCompositeOperation = 'copy'; chanCtx.drawImage(snap, 0, 0);
    chanCtx.globalCompositeOperation = 'multiply'; chanCtx.fillStyle = col; chanCtx.fillRect(0, 0, W, H);
    o.globalCompositeOperation = 'lighter'; o.drawImage(chan, x, 0);
  }
  o.globalCompositeOperation = 'source-over';
}
function slices(t, amt, seed) {
  if (amt <= 0.02) return;
  snapshot();
  const tick = Math.floor(t * 60);
  for (let k = 0; k < 12; k++) {
    if (hash2(k + seed, tick) > amt) continue;
    const y = Math.floor(hash2(k + 20 + seed, tick) * H), h = Math.max(2, Math.floor((0.004 + 0.06 * hash2(k + 40 + seed, tick)) * H));
    o.drawImage(snap, 0, y, W, h, Math.round((hash2(k + 60 + seed, tick) - 0.5) * 0.14 * W * amt), y, W, h);
  }
}
function impact(t, at = CUT) {
  const k = t - at;
  if (k < 0 || k > IMPACT_TAIL) return;
  const phase = k < IMPACT[0] ? 0 : k < IMPACT[1] ? 1 : k < IMPACT[2] ? 2 : 3;
  const e = phase < 3 ? 1 : Math.exp(-(k - IMPACT[2]) / 0.07);
  if (phase === 1) glyphPass(t, 0.75, 1);
  if (phase === 2) glyphPass(t, 0.45, 1);
  if (phase === 3 && e > 0.15) glyphPass(t, 0.3 * e, e);
  if (phase === 0 || phase === 2) { invert(); focusLines(phase, ch.P); }
  rgbSplit(Math.round((phase === 1 ? 16 : 9) * S * e));
  slices(t, 0.85 * e, phase * 13);
}
function cover(ctx) {
  if (!wallpaper.naturalWidth) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); return; }
  ctx.drawImage(wallFit, 0, 0);
}
function drawFx(t) {
  o.setTransform(1, 0, 0, 1, 0, 0); o.globalAlpha = 1; o.globalCompositeOperation = 'source-over';
  if (t < CUT) { o.clearRect(0, 0, W, H); overlays(o, t); return; }
  if (!ch.P) {
    // Where and which way the cut runs: through mid-blade, along the tip's travel at the moment of impact.
    ch.P = bladePx(CUT, .45);
    const [ax, ay] = bladePx(CUT - .02, .01), [bx, by] = bladePx(CUT + .02, .01), l = Math.hypot(bx - ax, by - ay) || 1;
    ch.u = [(bx - ax) / l, (by - ay) / l];
  }
  const k = t - CUT, [px, py] = ch.P, [ux, uy] = ch.u, ang = Math.atan2(uy, ux), M = Math.hypot(W, H) * 2;
  const shake = 9 * S * decay(t, CUT, .12), f = Math.floor(t * 60);
  const sx = (hash2(f, 3) - .5) * shake, sy = (hash2(f, 4) - .5) * shake;
  b.setTransform(1, 0, 0, 1, 0, 0); b.globalAlpha = 1; b.globalCompositeOperation = 'source-over';
  if (k < IMPACT[2]) {
    b.fillStyle = '#000'; b.fillRect(0, 0, W, H);
    b.drawImage(canvas, sx, sy, W, H);
    b.save(); b.translate(sx, sy); overlays(b, t); b.restore();
    if (!ch.shot) { cutCtx.globalCompositeOperation = 'copy'; cutCtx.drawImage(canvas, 0, 0, W, H); ch.shot = true; }
  } else {
    // The frozen frame splits along the cut and the two halves slide off, uncovering the desktop.
    cover(b);
    const kk = k - IMPACT[2], sep = .02 * W * (1 - Math.exp(-kk / .06)) + 1.6 * W * kk * kk, fade = 1 - smooth(.3, .62, kk);
    for (const side of [1, -1]) {
      b.save();
      b.translate(px, py); b.rotate(ang);
      b.beginPath(); b.rect(-M, side > 0 ? 0 : -M, 2 * M, M); b.clip();
      b.translate(0, side * sep); b.rotate(side * .035 * kk);
      b.rotate(-ang); b.translate(-px, -py);
      b.globalAlpha = fade; b.drawImage(cutShot, 0, 0);
      b.restore();
    }
  }
  const fw = Math.hypot(W, H) * 1.1 * expo(t, CUT, .5), fo = decay(t, CUT, .7);
  if (fo > .01 && fw > 1) {
    b.save(); b.globalCompositeOperation = 'lighter'; b.translate(px + sx, py + sy); b.rotate(ang);
    b.save(); b.scale(fw * .55, 26 * S);
    const fl = b.createRadialGradient(0, 0, 0, 0, 0, 1);
    fl.addColorStop(0, `rgba(255,255,255,${.35 * fo})`); fl.addColorStop(.3, `rgba(184,188,194,${.1 * fo})`); fl.addColorStop(1, 'rgba(184,188,194,0)');
    b.fillStyle = fl; b.beginPath(); b.arc(0, 0, 1, 0, TAU); b.fill(); b.restore();
    b.fillStyle = `rgba(255,255,255,${fo})`; b.fillRect(-fw / 2, -S, fw, 2 * S);
    b.restore();
  }
  if (k >= IMPACT[2]) { b.globalCompositeOperation = 'lighter'; b.fillStyle = `rgba(255,255,255,${.22 * decay(t, CUT + IMPACT[2], .07)})`; b.fillRect(0, 0, W, H); b.globalCompositeOperation = 'source-over'; }
  o.drawImage(base, 0, 0);
  impact(t);
}

function startChoose(s) {
  const bone = (n) => s.model.getObjectByName(n);
  ch.bones = { ua: bone('upper_armR'), fa: bone('forearmR'), hand: bone('handR'), chest: bone('chest') };
  if (Object.values(ch.bones).some((x) => !x)) return false;
  for (const x of [ch.bones.ua, ch.bones.fa, ch.bones.chest]) if (!s.posed.has(x)) s.posed.set(x, x.quaternion.clone());
  s.pivot.updateWorldMatrix(true, true);
  const { ua, fa, hand } = ch.bones;
  ch.L = ua.getWorldPosition(_T).distanceTo(fa.getWorldPosition(_E)) + _E.distanceTo(hand.getWorldPosition(_P));
  Object.assign(ch, { t: 0, hold: null, s, tok: token, P: null, u: null, shot: false });
  ch.fired.clear();
  ch.cam0[0].copy(cam.pos); ch.cam0[1].copy(cam.look);
  if (!fxSized) sizeFx();
  motes.material.uniforms.uColor.value.set(s.c.color).lerp(new THREE.Color('#ffffff'), .55);
  glow.color.set(s.c.color).lerp(new THREE.Color('#ffffff'), .5);
  clipLocal.constant = -(GRIP.y + .13);
  swordG.position.set(0, 0, 0);
  s.slot.add(swordG);
  o.setTransform(1, 0, 0, 1, 0, 0); o.clearRect(0, 0, W, H);
  fx.classList.remove('impact'); fx.classList.add('on');
  return true;
}
function endChoose(toDesk) {
  ch.m?.end();
  ch.m = null; ch.t = -1; ch.hold = null; ch.s = null;
  swordG.removeFromParent(); glow.intensity = 0;
  fx.classList.remove('on', 'impact');
  if (toDesk) { $('desk').classList.add('cut'); show('desk', true); setPhase('desk'); }
}

// ---------- R.O.S.I.E's choose moment: she draws the room in, then lets it all go ----------
// Played on Mixamo's "Standing 2H Magic Area Attack 02" (MagicArea in her motions). Beat 1: as she draws her hands together, the room
// breaks into glyph dither and drains into the light gathering in her hands, until the void has taken her too and only that light is left.
// Beat 2: as her hands burst apart, an inverted impact frame whose shockwave opens onto the desktop.
const MAGIC = { rosie: { row: 2 } };   // row: her colour in the glyph atlas
// Clip times: the wind-up peaks at .45s, her hands meet at 1.6s and burst apart over 1.67–1.77s.
const DECON = [.4, .95], PULL = [.7, 1.55], REL = 1.7, MAGIC_DESK = REL + .95;
const MAGIC_POS = new THREE.Vector3(0, 1.2, R + 5), MAGIC_LOOK = new THREE.Vector3(0, 1.08, R);
const _mh = new THREE.Vector3();
const scattered = [];

function startMagic(s) {
  const bone = (n) => s.model.getObjectByName(n);
  const hands = [bone('handR'), bone('handL')];
  if (!s.actions.MagicArea || hands.some((h) => !h)) return false;
  const hex = parseInt(s.c.color.slice(1), 16);
  Object.assign(ch, { t: 0, hold: null, s, tok: token, P: null, u: null, hands, rgb: [hex >> 16, hex >> 8 & 255, hex & 255] });
  ch.fired.clear();
  ch.cam0[0].copy(cam.pos); ch.cam0[1].copy(cam.look);
  if (!fxSized) sizeFx();
  setAnim(s, 'MagicArea', { once: true, fade: .3 });
  // She is drawn in a pass of her own (layer 1). Lights are layer-tested too.
  scene.traverse((x) => { if (x.isLight) x.layers.enable(1); });
  s.model.traverse((x) => { if (x.isMesh) x.layers.set(1); });
  glow.color.set(s.c.color).lerp(new THREE.Color('#ffffff'), .35);
  scattered.length = 0;
  const w = document.createTreeWalker($('corners'), NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) if (n.data.trim()) scattered.push([n, n.data]);
  o.setTransform(1, 0, 0, 1, 0, 0); o.clearRect(0, 0, W, H);
  fx.classList.remove('impact'); fx.classList.add('on'); under.classList.add('on');
  return true;
}
function endMagic() {
  ch.s?.model.traverse((x) => { if (x.isMesh) x.layers.set(0); });
  for (const [n, text] of scattered) n.data = text;
  scattered.length = 0;
  under.classList.remove('on');
}

function updateMagic(dt) {
  ch.t = ch.hold ?? ch.t + dt;
  const t = ch.t, s = ch.s;
  if (t >= REL && !ch.fired.has('rel')) { ch.fired.add('rel'); fx.classList.add('impact'); }
  if (t >= MAGIC_DESK) { endChoose(true); return; }

  const k = easeInOutCubic(clamp01(t / 1.6)), push = smooth(PULL[0], REL, t);
  cam.pos.lerpVectors(ch.cam0[0], MAGIC_POS, k); cam.look.lerpVectors(ch.cam0[1], MAGIC_LOOK, k);
  cam.pos.z += -.45 * push * push + .5 * expo(t, REL, .4);

  // The effects key off the clip's timeline, so it follows the sequence clock (and test holds) rather than running free.
  s.actions.MagicArea.time = t;
  glow.position.addVectors(ch.hands[0].getWorldPosition(_T), ch.hands[1].getWorldPosition(_mh)).multiplyScalar(.5);
  glow.intensity = 3.5 * smooth(PULL[0], 1.6, t) * (1 - smooth(REL, REL + .1, t)) + 10 * decay(t, REL, .1);

  // The corner text scrambles and drops out with the room.
  const p = smooth(DECON[0], DECON[1] + .15, t), tick = Math.floor(t * 20);
  if (p > 0) scattered.forEach(([n, text], j) => {
    let out = '';
    for (let i = 0; i < text.length; i++) {
      const h = hash2(i, j * 97 + 5) * .55;
      out += text[i] === ' ' || p <= h ? text[i] : p < h + .35 ? SCRAMBLE[Math.floor(hash2(i * 13 + j, tick) * SCRAMBLE.length)] : ' ';
    }
    n.data = out;
  });
}

// Two passes while the room is still there: it is rendered without her and copied off for the glyph field underneath,
// then she is rendered alone on a clear canvas above it.
function renderMagic() {
  if (ch.t < PULL[1]) {
    renderer.render(scene, camera);
    b.setTransform(1, 0, 0, 1, 0, 0); b.globalAlpha = 1; b.globalCompositeOperation = 'copy';
    b.drawImage(canvas, 0, 0, W, H); b.globalCompositeOperation = 'source-over';
  }
  // The void takes her as well: by the time her hands meet, only the light between them still reaches her.
  // Her materials carry their own envMap, so it's their envMapIntensity that lights her, not the scene's.
  const lit = 1 - smooth(PULL[0], PULL[1], ch.t), room = [key, rim, rim2, fill], li = room.map((l) => l.intensity), mats = ch.s.mats, env = mats.map((m) => m.envMapIntensity);
  room.forEach((l) => { l.intensity *= lit; }); mats.forEach((m) => { m.envMapIntensity *= lit; });
  // Until the burst, the ball's light only reaches her hands and chest; at full reach it would light her down to her boots.
  const reach = glow.distance;
  if (ch.t < REL) glow.distance = .6;
  const bg = scene.background;
  scene.background = null; camera.layers.set(1);
  renderer.render(scene, camera);
  scene.background = bg; camera.layers.set(0);
  room.forEach((l, i) => { l.intensity = li[i]; }); mats.forEach((m, i) => { m.envMapIntensity = env[i]; }); glow.distance = reach;
}
function drawMagic(t) {
  if (t >= REL) { drawRelease(t); return; }
  const dz = smooth(DECON[0], DECON[1], t), s = Math.pow(clamp01((t - PULL[0]) / (PULL[1] - PULL[0])), 2.4);
  uc.setTransform(1, 0, 0, 1, 0, 0); uc.globalAlpha = 1; uc.globalCompositeOperation = 'source-over';
  if (dz < 1 && t < PULL[1]) uc.drawImage(base, 0, 0);
  else { uc.fillStyle = VOID_FX; uc.fillRect(0, 0, W, H); }
  o.setTransform(1, 0, 0, 1, 0, 0); o.clearRect(0, 0, W, H);
  const P = toPx(glow.position);
  if (t < PULL[1] && dz > 0) gatherPass(t, dz, s, P);
  // Over everything (screen blend): the ball of light between her hands, a hard core in a halo that grows as the room pours in.
  const a = smooth(PULL[0], 1.6, t);
  if (a > .01) {
    const [hx, hy] = P, r = (40 + 110 * a) * S * (1 + .06 * Math.sin(t * 37)), c0 = .1 + .1 * a, [cr, cg, cb] = ch.rgb;
    const g = o.createRadialGradient(hx, hy, 0, hx, hy, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(c0, `rgba(255,255,255,${.9 * a})`);
    g.addColorStop(c0 + .12, `rgba(${cr},${cg},${cb},${.6 * a})`); g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
    o.fillStyle = g; o.fillRect(hx - r, hy - r, 2 * r, 2 * r);
  }
}
const cellLum = (img, i) => Math.max(0, (0.2126 * img[i] + 0.7152 * img[i + 1] + 0.0722 * img[i + 2]) / 255 - 0.035);
// glyphPass's tone mapping for one cell, sampling the small frame at (sc, sr). Returns the atlas column, or -1 for a blank cell.
function cellGlyph(img, c, r, sc, sr, tick, boost = 0) {
  const i = (sr * cols + sc) * 4;
  const edge = Math.abs(cellLum(img, i + 4) - cellLum(img, i - 4)) + Math.abs(cellLum(img, i + cols * 4) - cellLum(img, i - cols * 4));
  const v = Math.pow(cellLum(img, i), 0.55) * 4.5 + edge * 4 + (BAYER[(r & 3) * 4 + (c & 3)] - 7.5) / 16 + boost;
  const lvl = Math.max(0, Math.min(4, Math.round(v)));
  if (!lvl) return -1;
  const slow = lvl > 2 ? 1 : 3;
  return LEVEL_START[lvl] + Math.floor(hash2(c * 7 + r * 1931, Math.floor((tick + hash2(c, r) * 8) / slow)) * LEVELS[lvl].length);
}
const glyphLevel = (gi) => LEVEL_START.findLastIndex((n) => n <= gi);
function smallFrame() {
  sctx.clearRect(0, 0, cols, rows); sctx.drawImage(base, 0, 0, cols, rows);
  return sctx.getImageData(0, 0, cols, rows).data;
}
// The room as glyphs, draining into the light in her hands. Each cell shows what lay further out and a little further round, so the
// field slides inward in a spiral; content reaching the light is swallowed, and the field is gone once the far corner has arrived.
// The light is in front of her, so the stream moves onto the canvas over her as the pull takes hold.
function gatherPass(t, dz, s, [px, py]) {
  const img = smallFrame(), tick = Math.floor(t * 12), row = MAGIC[ch.s.c.id].row;
  const Dm = Math.hypot(Math.max(px, W - px), Math.max(py, H - py)), hole = (24 + 40 * s) * S;
  const fade = 1 - smooth(PULL[1] - .3, PULL[1], t), front = smooth(PULL[0], 1.15, t);
  uc.fillStyle = VOID_FX;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (hash2(Math.floor(c / 5) * 131 + Math.floor(r / 3), 9) * 0.65 + hash2(c, r) * 0.35 >= dz) continue;
    const x = c * cw, y = r * chh;
    if (dz < 1) uc.fillRect(x, y, cw, chh);
    const dx = x + cw / 2 - px, dy = y + chh / 2 - py, d = Math.hypot(dx, dy) || 1;
    const th = 2.4 * s * Math.pow(1 - Math.min(1, d / Dm), 2), k = (d + s * Dm) / d, cs = Math.cos(th), sn = Math.sin(th);
    const sc = Math.floor((px + (dx * cs - dy * sn) * k) / cw), sr = Math.floor((py + (dx * sn + dy * cs) * k) / chh);
    if (sc < 1 || sr < 1 || sc > cols - 2 || sr > rows - 2) continue;
    // Matter close to the light is compressed (brighter) and heats to her colour before it vanishes into it.
    const near = 1 - smooth(hole, hole + 300 * S, d);
    const gi = cellGlyph(img, c, r, sc, sr, tick, 1.2 * near * s);
    if (gi < 0) continue;
    const g = hash2(c + 7, r * 3) < front ? o : uc;
    g.globalAlpha = LEVEL_ALPHA[glyphLevel(gi)] * fade * smooth(hole * .5, hole, d);
    g.drawImage(atlas, gi * cw, (hash2(c, r + tick) < near * Math.min(1, s * 3) ? row : 0) * chh, cw, chh, x, y, cw, chh);
  }
  uc.globalAlpha = 1; o.globalAlpha = 1;
}
// The shockwave's front is a band of glyphs: the desktop decoding as the front passes over it.
function ringGlyphs(t, [px, py], rr, band, a) {
  if (a <= .01) return;
  const img = smallFrame(), tick = Math.floor(t * 12), row = MAGIC[ch.s.c.id].row;
  o.fillStyle = VOID_FX;
  for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) {
    const x = c * cw, y = r * chh, q = (rr - Math.hypot(x + cw / 2 - px, y + chh / 2 - py)) / band;   // 0 at the front, 1 at the band's inner edge
    if (q < -.12 || q > 1 || hash2(c, r) > (1 - q) * a) continue;
    o.fillRect(x, y, cw, chh);
    const gi = cellGlyph(img, c, r, c, r, tick, 1.5 * (1 - q));
    if (gi < 0) continue;
    o.globalAlpha = LEVEL_ALPHA[glyphLevel(gi)] * a;
    o.drawImage(atlas, gi * cw, (q < .3 && hash2(c, tick) < .5 ? row : 0) * chh, cw, chh, x, y, cw, chh);
  }
  o.globalAlpha = 1;
}
function drawRelease(t) {
  o.setTransform(1, 0, 0, 1, 0, 0); o.globalAlpha = 1; o.globalCompositeOperation = 'source-over';
  if (!ch.P) ch.P = toPx(glow.position);
  const k = t - REL, kk = k - IMPACT[2], [px, py] = ch.P, [cr, cg, cb] = ch.rgb;
  const Dm = Math.hypot(Math.max(px, W - px), Math.max(py, H - py));
  const shake = 14 * S * decay(t, REL, .12), f = Math.floor(t * 60);
  const sx = (hash2(f, 3) - .5) * shake, sy = (hash2(f, 4) - .5) * shake;
  b.setTransform(1, 0, 0, 1, 0, 0); b.globalAlpha = 1; b.globalCompositeOperation = 'source-over';
  let rr = 0;
  if (kk < 0) {
    b.fillStyle = VOID_FX; b.fillRect(0, 0, W, H);
    b.drawImage(canvas, sx, sy, W, H);
    // The burst's core opening out of her hands.
    const r0 = (90 + 1400 * k) * S, g = b.createRadialGradient(px + sx, py + sy, 0, px + sx, py + sy, r0);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.25, `rgba(${cr},${cg},${cb},.55)`); g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
    b.globalCompositeOperation = 'lighter'; b.fillStyle = g; b.fillRect(0, 0, W, H);
  } else {
    // She goes with the burst. The shockwave opens the desktop behind its front as it runs out past the corners.
    rr = Dm * 1.04 * (1 - Math.exp(-kk / .12)) + 40 * S;
    b.fillStyle = VOID_FX; b.fillRect(0, 0, W, H);
    b.save(); b.beginPath(); b.arc(px, py, rr, 0, TAU); b.clip(); cover(b); b.restore();
    const ra = 1 - smooth(.2, .5, kk);
    if (ra > .01) {
      b.globalCompositeOperation = 'lighter';
      b.beginPath(); b.arc(px, py, rr, 0, TAU);
      b.strokeStyle = `rgba(${cr},${cg},${cb},${.35 * ra})`; b.lineWidth = (14 + 40 * Math.exp(-kk / .1)) * S; b.stroke();
      b.strokeStyle = `rgba(255,255,255,${ra})`; b.lineWidth = (2 + 9 * Math.exp(-kk / .07)) * S; b.stroke();
    }
    // Afterglow from her hands: a flat flash only greys the void.
    const fl = decay(t, REL + IMPACT[2], .07);
    if (fl > .01) {
      const g = b.createRadialGradient(px, py, 0, px, py, Dm * .8);
      g.addColorStop(0, `rgba(255,255,255,${.6 * fl})`); g.addColorStop(.3, `rgba(${cr},${cg},${cb},${.2 * fl})`); g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
      b.globalCompositeOperation = 'lighter'; b.fillStyle = g; b.fillRect(0, 0, W, H);
    }
  }
  b.globalCompositeOperation = 'source-over';
  o.drawImage(base, 0, 0);
  if (rr) ringGlyphs(t, ch.P, rr, (60 + 160 * Math.exp(-kk / .15)) * S, 1 - smooth(.25, .55, kk));
  impact(t, REL);
}

// ---------- M.X.S.H.Y's choose moment: shy, a sneeze, and her mushrooms take the room ----------
// Mixamo's "Bashful" (0.6–3.8s, as she turns away), then Mixamo's sneeze (Sneeze in her motions). The website's jelly mushrooms
// (orion-site src/shrooms.js: the same lathe shapes, shaders and springs), some of them glyph-dithered, creep in around her feet while
// she is shy; the sneeze sets them off across the floor, up her body and right up to the lens, then everything melts into black.
const SHY = [.6, 3.8], SNEEZE_AT = SHY[1] - SHY[0] - .2;
const SNEEZE_RELEASE = .9;   // placeholder until the sneeze clip is baked: the "choo", in the clip's time
const SPRAY = SNEEZE_AT + SNEEZE_RELEASE, MX_COVER = SPRAY + 2.3, MX_MELT = 1.6, MX_BLACK = MX_COVER + MX_MELT, MX_DESK = MX_BLACK + 1;
const MX_CAM = [new THREE.Vector3(0, 1.05, R + 4.9), new THREE.Vector3(0, .72, R), new THREE.Vector3(0, .62, R + 3.6), new THREE.Vector3(0, .85, R)];
const MX_HER = new THREE.Vector3(0, 0, R);
const MX_PINK = '#FF8FC0', MX_MINT = '#9FE8E4', MX_WHITE = '#E6E8EC';   // orion-site tokens: mush-shroom, mush-shroom-cool, chrome-100
const MX_LAYER = 2;   // the glyph pass: the glyph mushrooms, and her as depth only so she hides the ones behind her
// The site's springs, solved in closed form so a held frame matches a live one: growth is the step response of k=120, c=9
// (it pops past full size and settles), and a poke is the impulse response of the jelly's k=160, c=6.
const boing = (a) => a <= 0 ? 0 : 1 - Math.exp(-4.5 * a) * (Math.cos(9.99 * a) + .45 * Math.sin(9.99 * a));
const jolt = (a, v) => a <= 0 ? 0 : v / 12.29 * Math.exp(-3 * a) * Math.sin(12.29 * a);

// shrooms.js's shaders, instanced: the per-mushroom uniforms ride in aI (seed, on, wobble, glow) and aCol.
const MX_VERT = `
  uniform float uTime, uMelt; attribute float aCap; attribute vec4 aI; attribute vec3 aCol;
  varying vec3 vN, vV, vP, vCol; varying vec2 vU; varying float vCap, vSeed, vOn, vGlow, vK;
  float h1(float x) { return fract(sin(x * 127.1) * 43758.5453); }
  float n1(float x) { float i = floor(x), f = fract(x); return mix(h1(i), h1(i + 1.0), f * f * (3.0 - 2.0 * f)); }
  void main() {
    vec3 p = position;
    float rim = smoothstep(0.0, 1.0, length(p.xz));
    p += normal * sin(uTime * 5.3 + p.x * 9.0 + p.z * 7.0) * 0.035 * aI.z * rim * aCap;
    vP = position; vCap = aCap; vU = uv; vCol = aCol; vSeed = aI.x * 40.0; vGlow = aI.w;
    mat4 M = modelMatrix * instanceMatrix;
    vK = max(1.0, length(M[0].xyz) / 0.12);
    vec4 wp = M * vec4(p, 1.0);
    // The melt: each one slumps, spreads into a puddle and runs down in drips, a little after or before its neighbours.
    float m = clamp(uMelt * 1.6 - aI.x * 0.6, 0.0, 1.0), h = max(wp.y, 0.0), d = n1(wp.x * 8.0 + aI.x * 31.0);
    vec3 c = (M * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    wp.xz += (wp.xz - c.xz) * m * 0.6;
    wp.y -= m * m * (h * 0.75 + d * d * d * (0.4 + h));
    vOn = aI.y * (1.0 - smoothstep(0.55, 1.0, m));
    vN = normalize(mat3(M) * normal); vV = cameraPosition - wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const MX_BODY = `
  uniform float uTime; uniform vec3 uWhite;
  varying vec3 vN, vV, vP, vCol; varying float vCap, vSeed, vOn, vGlow, vK;
  float h(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
  void main() {
    vec3 uColor = vCol, uCore = mix(vCol, uWhite, 0.55); float uSeed = vSeed, uOn = vOn, uGlow = vGlow;
    vec3 n = normalize(vN), v = normalize(vV);
    float ndv = abs(dot(n, v)), fres = pow(1.0 - ndv, 2.2);
    vec3 sP = vP * vK;   // the site's sparkle and caustics are sized for small mushrooms; the big ones keep the same grain
    float caus = n3(sP * 7.0 + vec3(0.0, uTime * 0.35, uSeed)) * n3(sP * 13.0 - vec3(uTime * 0.2, 0.0, uSeed));
    caus = smoothstep(0.15, 0.55, caus);
    vec3 col;
    float a;
    if (vCap > 0.5) {
      float under = 1.0 - smoothstep(-0.05, 0.35, vP.y);
      float dots = step(0.86, h(floor(sP * 26.0 + uSeed))) * smoothstep(0.2, 0.6, vP.y + 0.2);
      vec3 hl = normalize(vec3(-0.4, 1.0, 0.6));
      float spec = pow(max(dot(reflect(-v, n), hl), 0.0), 40.0);
      col = uColor * (0.35 + 0.9 * under + 0.5 * caus) + uCore * fres * 1.1 + vec3(1.0) * (spec * 1.4 + dots * 0.7);
      a = 0.32 + 0.55 * fres + 0.25 * under + 0.15 * caus + spec;
    } else {
      col = mix(uColor, uCore, 0.55) * (0.9 + 0.5 * caus) + uCore * fres * 0.8;
      a = 0.45 + 0.4 * fres;
    }
    col *= uGlow;
    gl_FragColor = vec4(col, clamp(a, 0.0, 1.0) * uOn);
  }`;
const MX_GILL = `
  uniform float uTime; uniform vec3 uWhite; varying vec2 vU; varying vec3 vCol; varying float vOn, vGlow;
  void main() {
    vec3 uColor = vCol, uCore = mix(vCol, uWhite, 0.55); float uOn = vOn, uGlow = vGlow;
    vec2 p = vU * 2.0 - 1.0; float r = length(p), ang = atan(p.y, p.x);
    if (r > 1.0) discard;
    float gills = pow(0.5 + 0.5 * cos(ang * 46.0), 6.0) * smoothstep(0.18, 0.35, r);
    float core = exp(-r * r * 6.0);
    vec3 col = (uColor * (0.6 + gills * 1.6) + uCore * core * 1.4) * (0.9 + 0.1 * sin(uTime * 3.0 + r * 9.0)) * uGlow;
    gl_FragColor = vec4(col, (0.55 * gills + 0.5 * core + 0.12) * smoothstep(1.0, 0.85, r) * uOn);
  }`;
// The site's glow sprite on the floor under each one (a camera-facing quad, 3.2 x 2.4 of its size).
const MX_GLOW_VERT = `
  uniform float uTime, uMelt; attribute vec4 aI; attribute vec3 aCol;
  varying vec2 vU; varying vec3 vCol; varying float vA;
  void main() {
    float s = length(instanceMatrix[0].xyz), m = clamp(uMelt * 1.6 - aI.x * 0.6, 0.0, 1.0);
    vec4 mv = viewMatrix * modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    mv.xy += position.xy * vec2(3.2, 2.4) * s;
    vU = uv; vCol = aCol;
    vA = 0.32 * min(1.0, aI.y) * (0.85 + 0.15 * sin(uTime * 2.1 + aI.x * 40.0)) * (1.0 - m);
    gl_Position = projectionMatrix * mv;
  }`;
const MX_GLOW_FRAG = `
  varying vec2 vU; varying vec3 vCol; varying float vA;
  void main() {
    float r = length(vU * 2.0 - 1.0);
    float a = r < 0.35 ? mix(0.9, 0.28, r / 0.35) : mix(0.28, 0.0, min(1.0, (r - 0.35) / 0.65));
    gl_FragColor = vec4(vCol, a * vA);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
const MX_CLIP_VERT = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
// glyphPass's tone mapping, per screen cell, on the glyph mushrooms rendered small: one glyph per cell in the mushroom's colour.
const glslFloats = (a) => a.map((v) => v.toFixed(3)).join(', ');
const MX_DITHER = `
  uniform sampler2D uRT, uAtlas; uniform vec2 uCell, uRes; uniform float uTick;
  const float LS[5] = float[5](${glslFloats(LEVEL_START)}), LC[5] = float[5](${glslFloats(LEVELS.map((l) => l.length))}), LA[5] = float[5](${glslFloats(LEVEL_ALPHA)});
  const float BAY[16] = float[16](${glslFloats(BAYER)});
  float hs(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    vec2 q = gl_FragCoord.xy / uCell, cell = floor(q), f = q - cell;
    vec4 s = texture2D(uRT, (cell + 0.5) * uCell / uRes), sp = texture2D(uRT, gl_FragCoord.xy / uRes);
    if (s.a < 0.01 && sp.a < 0.01) discard;
    float lum = max(0.0, dot(s.rgb, vec3(0.2126, 0.7152, 0.0722)) - 0.035);
    float v = pow(lum, 0.55) * 4.5 + (BAY[int(mod(cell.y, 4.0)) * 4 + int(mod(cell.x, 4.0))] - 7.5) / 16.0;
    int lvl = s.a < 0.01 ? 0 : int(clamp(floor(v + 0.5), 0.0, 4.0));
    float slow = lvl > 2 ? 1.0 : 3.0;
    float gi = LS[lvl] + floor(hs(vec2(cell.x * 7.0 + cell.y * 1931.0, floor((uTick + hs(cell) * 8.0) / slow))) * LC[lvl]);
    float a = lvl == 0 ? 0.0 : texture2D(uAtlas, vec2((gi + f.x) / ${GLYPHS.length}.0, 1.0 - (1.0 - f.y) / ${ATLAS_COLORS.length}.0)).a * LA[lvl];
    vec3 col = (s.a < 0.01 ? sp.rgb / sp.a : s.rgb / s.a) * 1.6;
    gl_FragColor = vec4(col, clamp(a + 0.12 * sp.a, 0.0, 1.0));
  }`;

function mxCapGeometry() {
  const pts = [];
  for (let i = 0; i <= 24; i++) { const t = i / 24, a = t * Math.PI * 0.5; pts.push(new THREE.Vector2(Math.sin(a) * 1.0, Math.cos(a) * 0.62 + 0.05)); }
  pts.push(new THREE.Vector2(1.04, 0.0), new THREE.Vector2(0.98, -0.07), new THREE.Vector2(0.7, -0.03), new THREE.Vector2(0.2, 0.02), new THREE.Vector2(0.0, 0.02));
  const g = new THREE.LatheGeometry(pts.reverse(), 48);
  g.setAttribute('aCap', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(1), 1));
  return g;
}
function mxStemGeometry() {
  const pts = [];
  for (let i = 0; i <= 16; i++) { const t = i / 16; pts.push(new THREE.Vector2(0.17 + 0.06 * Math.sin(t * Math.PI) - 0.04 * t + 0.08 * Math.pow(1 - t, 6), t)); }
  pts.unshift(new THREE.Vector2(0, 0)); pts.push(new THREE.Vector2(0, 1));
  const g = new THREE.LatheGeometry(pts, 24);
  g.setAttribute('aCap', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(0), 1));
  return g;
}

// Built on her first moment and kept: three instanced sets (floor and body, the giants at the lens, the glyph ones), the black,
// and the glyph composite with its small render target.
let MX = null;
function mxBuild() {
  if (MX) return MX;
  const U = { uTime: { value: 0 }, uMelt: { value: 0 }, uWhite: { value: new THREE.Color(MX_WHITE) } };
  const sh = (vertexShader, fragmentShader, blending) => new THREE.ShaderMaterial({ uniforms: U, vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending, toneMapped: false });
  const bodyM = sh(MX_VERT, MX_BODY, THREE.NormalBlending), gillM = sh(MX_VERT, MX_GILL, THREE.AdditiveBlending), glowM = sh(MX_GLOW_VERT, MX_GLOW_FRAG, THREE.AdditiveBlending);
  glowM.toneMapped = true;   // the site's glow is a SpriteMaterial, which is tone mapped; its jelly isn't
  const capG = mxCapGeometry(), stemG = mxStemGeometry(), gillG = new THREE.CircleGeometry(0.97, 48).rotateX(Math.PI / 2), glowG = new THREE.PlaneGeometry(1, 1);
  gillG.setAttribute('aCap', new THREE.Float32BufferAttribute(new Float32Array(gillG.attributes.position.count), 1));
  const group = new THREE.Group();
  const set = (n, order, withGlow, layer = 0) => {
    const aI = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage), aCol = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    const mesh = (g, mat, ro) => {
      const geo = g.clone(); geo.setAttribute('aI', aI); geo.setAttribute('aCol', aCol);
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.renderOrder = ro; m.frustumCulled = false; m.count = 0; m.layers.set(layer);
      group.add(m);
      return m;
    };
    const st = { n, aI, aCol, list: [], stem: mesh(stemG, bodyM, order), gill: mesh(gillG, gillM, order + 1), cap: mesh(capG, bodyM, order + 2), glow: null };
    st.meshes = [st.stem, st.gill, st.cap];
    if (withGlow) st.meshes.push(st.glow = mesh(glowG, glowM, order - .5));
    return st;
  };
  const far = set(280, 3, true), near = set(16, 7, true), glyph = set(160, 3, false, MX_LAYER);
  const clip = (fragmentShader, uniforms, order, blending = THREE.NormalBlending) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms, vertexShader: MX_CLIP_VERT, fragmentShader, transparent: true, depthTest: false, depthWrite: false, blending }));
    m.renderOrder = order; m.frustumCulled = false; group.add(m);
    return m;
  };
  // Over the room and her, under the mushrooms.
  const black = clip('uniform float uA; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, uA); }', { uA: { value: 0 } }, 2);
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const atlasTex = new THREE.CanvasTexture(atlas);
  atlasTex.minFilter = atlasTex.magFilter = THREE.NearestFilter; atlasTex.generateMipmaps = false;
  const dither = clip(MX_DITHER, { uRT: { value: rt.texture }, uAtlas: { value: atlasTex }, uCell: { value: new THREE.Vector2() }, uRes: { value: new THREE.Vector2() }, uTick: { value: 0 } }, 6, THREE.AdditiveBlending);
  return (MX = { U, sets: [far, near, glyph], far, near, glyph, group, black, dither, rt, atlasTex, depthOnly: new THREE.MeshBasicMaterial({ colorWrite: false }) });
}

const _mP = new THREE.Vector3(), _mN = new THREE.Vector3(), _mS = new THREE.Vector3(), _mUp = new THREE.Vector3(0, 1, 0);
const _mq = new THREE.Quaternion(), _mq2 = new THREE.Quaternion(), _mG = new THREE.Matrix4(), _mL = new THREE.Matrix4(), _mM = new THREE.Matrix4();
const MX_NONE = new THREE.Matrix4().makeScale(0, 0, 0);
// A vertex of her skinned body and its normal, in world space, as posed this frame.
function skinAt(mesh, i, k, pos, nrm) {
  pos.fromBufferAttribute(mesh.geometry.attributes.position, i);
  nrm.fromBufferAttribute(mesh.geometry.attributes.normal, i).multiplyScalar(k).add(pos);
  mesh.applyBoneTransform(i, pos).applyMatrix4(mesh.matrixWorld);
  mesh.applyBoneTransform(i, nrm).applyMatrix4(mesh.matrixWorld);
  return nrm.sub(pos).normalize();
}

// Where every mushroom grows and when, from a seed: a ring creeping out from her feet while she is shy, a wave across the floor from
// the sneeze, a climb up her body from her boots to her cap, and last the giants, one after another toward the lens.
function mxLayout(s) {
  const r = mulberry32(47), eye = MX_CAM[2], pink = new THREE.Color(MX_PINK), mint = new THREE.Color(MX_MINT);
  const all = [], floorAt = [];
  const add = (m) => {
    const seed = r();
    Object.assign(m, { seed, yaw: r() * TAU, stemH: .75 + .35 * Math.abs(Math.sin(seed * 41)), col: r() < .3 ? mint : pink });
    m.vi ??= -1;
    m.up ??= new THREE.Vector3((r() - .5) * .25, 1, (r() - .5) * .25).normalize();
    m.pokes = [[m.born + .22, 2.6 + 1.4 * r()], [m.born + 1.1 + 2 * r(), 2.2 + 2 * r()], [MX_COVER + seed * .5, -3]];
    if (m.born < SPRAY) m.pokes.push([SPRAY + .04 + m.pos.distanceTo(MX_HER) * .05, 4.2]);   // the sneeze shakes the ones already up
    all.push(m);
  };
  const onFloor = (x, z, glyph, size, born) => {
    if (!floorAt.every(([px, pz, ps]) => Math.hypot(x - px, z - pz) > (size + ps) * 1.05)) return false;
    floorAt.push([x, z, size]);
    add({ pos: new THREE.Vector3(x, 0, z), glyph, size, born });
    return true;
  };
  for (let n = 0, k = 0; n < 28 && k < 600; k++) {
    const a = r() * TAU, d = .24 + .5 * r(), glyph = r() < .3, size = (.045 + .05 * r()) * (glyph ? 1.5 : 1);
    if (onFloor(Math.sin(a) * d, R + Math.cos(a) * d, glyph, size, .5 + (SPRAY - .5) * Math.pow((d - .24) / .5, 1.3) + .15 * r())) n++;
  }
  for (let n = 0, k = 0; n < 150 && k < 3000; k++) {
    const a = (r() * 2 - 1) * Math.PI * (r() < .7 ? .5 : 1), d = .6 + 3.6 * Math.sqrt(r()), z = R + Math.cos(a) * d;
    if (z > R + 3.2) continue;
    const glyph = r() < .35, size = (.06 + .05 * r()) * (1 + .45 * d) * (glyph ? 1.5 : 1);
    if (onFloor(Math.sin(a) * d, z, glyph, size, SPRAY + .06 + 1.3 * Math.pow((d - .6) / 3.6, .8) + .12 * r())) n++;
  }
  let skin = null;
  s.model.traverse((x) => { if (x.isSkinnedMesh && (!skin || x.geometry.attributes.position.count > skin.geometry.attributes.position.count)) skin = x; });
  let nk = .01;
  if (skin) {
    if (!skin.geometry.boundingSphere) skin.geometry.computeBoundingSphere();
    nk = .01 * skin.geometry.boundingSphere.radius;
    s.slot.updateWorldMatrix(true, true);
    const n = skin.geometry.attributes.position.count, step = Math.max(1, Math.floor(n / 3000)), cand = [], kept = [];
    const face = s.head.getWorldPosition(new THREE.Vector3()).y;   // her face: from the head bone up to the hat's brim, facing us
    for (let i = 0; i < n; i += step) {
      skinAt(skin, i, nk, _mP, _mN);
      if (_mP.y > .12 && !(_mP.y > face - .02 && _mP.y < face + .24 && _mN.z > .25)) cand.push([i, _mP.clone()]);
    }
    for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
    for (const c of cand) if (kept.length < 60 && kept.every((q) => q[1].distanceTo(c[1]) > .1)) kept.push(c);
    for (const [vi, p] of kept) {
      const glyph = r() < .12;
      add({ vi, pos: p, up: new THREE.Vector3(), glyph, size: (.04 + .035 * r()) * (glyph ? 1.5 : 1), born: SPRAY + .12 + .95 * clamp01(p.y / 1.75) + .1 * r() });
    }
  }
  // The big ones frame her from the sides of the shot, clear of her silhouette, with two glyph ones rising behind her.
  const giants = Array.from({ length: 8 }, () => 1.4 + 1.6 * r()).sort((a, b) => b - a);
  giants.forEach((dist, k) => {
    const size = .25 + .2 * r();
    add({ pos: new THREE.Vector3((k % 2 ? 1 : -1) * (size * 1.15 + dist * (.1 + .2 * r())), 0, eye.z - dist), glyph: r() < .3, giant: true, size, born: SPRAY + 1.1 + k * .12 });
  });
  for (const side of [-1, 1]) add({ pos: new THREE.Vector3(side * (.45 + .3 * r()), 0, R - .7 - .5 * r()), glyph: true, size: .6 + .25 * r(), born: SPRAY + .7 + .3 * r() });
  for (const st of MX.sets) st.list.length = 0;
  for (const m of all) (m.glyph ? MX.glyph : m.giant ? MX.near : MX.far).list.push(m);
  // Back to front, so the see-through jelly layers over itself the right way round.
  for (const st of MX.sets) {
    st.list.sort((a, b) => b.pos.distanceTo(eye) - a.pos.distanceTo(eye));
    st.list.length = Math.min(st.list.length, st.n);
    st.list.forEach((m, i) => { m.i = i; st.aCol.setXYZ(i, m.col.r, m.col.g, m.col.b); });
    st.aCol.needsUpdate = true;
    for (const k of st.meshes) k.count = st.list.length;
  }
  const her = [];
  s.model.traverse((x) => { if (x.isMesh) her.push([x, x.material]); });
  return { skin, nk, her };
}

// shrooms.js's per-frame assembly: body squashed by the jelly spring, stem stretched to its height, cap on top tilting with the
// squash and a slow sway, glow at mid-stem. The ones on her follow her skin.
function mxPlace(t) {
  const M = ch.M;
  for (const st of MX.sets) {
    for (const m of st.list) {
      const j = m.i, g = boing(t - m.born);
      if (g <= 0) { for (const k of st.meshes) k.setMatrixAt(j, MX_NONE); st.aI.setXYZW(j, m.seed, 0, 0, 0); continue; }
      let q = 0;
      for (const [at, v] of m.pokes) q += jolt(t - at, v);
      q = Math.max(-.35, Math.min(.35, q));
      if (m.vi >= 0) { skinAt(M.skin, m.vi, M.nk, _mP, _mN); m.pos.copy(_mP).addScaledVector(_mN, -m.size * .25); m.up.copy(_mN).multiplyScalar(.6).add(_mUp).normalize(); }
      const sz = m.size * g;
      _mq.setFromUnitVectors(_mUp, m.up).multiply(_mq2.setFromAxisAngle(_mUp, m.yaw));
      _mG.compose(m.pos, _mq, _mS.set(sz * (1 - .45 * q), sz * (1 + q), sz * (1 - .45 * q)));
      st.stem.setMatrixAt(j, _mM.multiplyMatrices(_mG, _mL.makeScale(1, m.stemH, 1)));
      _mL.makeRotationZ(q * .25 + .03 * Math.sin(t * 1.3 + m.seed * 40)).setPosition(0, m.stemH * .96, 0);
      _mM.multiplyMatrices(_mG, _mL); st.cap.setMatrixAt(j, _mM); st.gill.setMatrixAt(j, _mM);
      if (st.glow) { _mP.set(0, m.stemH * .55, 0).applyMatrix4(_mG); st.glow.setMatrixAt(j, _mM.makeScale(sz, sz, sz).setPosition(_mP)); }
      st.aI.setXYZW(j, m.seed, Math.min(1, g * 1.4), .35 + Math.abs(q) * 3, .9 + .12 * Math.sin(t * 1.7 + m.seed * 40));
    }
    for (const k of st.meshes) k.instanceMatrix.needsUpdate = true;
    st.aI.needsUpdate = true;
  }
}

function startMxshy(s) {
  if (!s.actions.Bashful || !s.head) return false;
  const X = mxBuild();
  Object.assign(ch, { t: 0, hold: null, s, tok: token, P: null, u: null });
  ch.fired.clear();
  ch.cam0[0].copy(cam.pos); ch.cam0[1].copy(cam.look);
  if (!fxSized) sizeFx();
  ch.M = mxLayout(s);
  X.atlasTex.dispose(); X.atlasTex.needsUpdate = true;
  const buf = renderer.getDrawingBufferSize(new THREE.Vector2());
  X.rt.setSize(Math.ceil(buf.x / cw * 2), Math.ceil(buf.y / chh * 2));
  X.dither.material.uniforms.uCell.value.set(cw, chh); X.dither.material.uniforms.uRes.value.copy(buf);
  s.model.traverse((x) => { if (x.isMesh) x.layers.enable(MX_LAYER); });
  scene.add(X.group);
  setAnim(s, 'Bashful', { once: true, fade: .3 });
  return true;
}
function endMxshy() {
  MX?.group.removeFromParent();
  ch.s?.model.traverse((x) => { if (x.isMesh) x.layers.disable(MX_LAYER); });
  $('corners').style.opacity = '';
  ch.M = null;
}

function updateMxshy(dt) {
  ch.t = ch.hold ?? ch.t + dt;
  const t = ch.t, s = ch.s;
  if (t >= MX_DESK) { endChoose(true); return; }
  // The desktop fades up out of the black on its own CSS fade.
  if (t >= MX_BLACK && !ch.fired.has('desk')) { ch.fired.add('desk'); show('desk', true); }
  const k1 = easeInOutCubic(clamp01(t / 1.6)), k2 = easeInOutCubic(clamp01((t - SPRAY) / (MX_COVER - SPRAY)));
  cam.pos.lerpVectors(ch.cam0[0], MX_CAM[0], k1).lerp(MX_CAM[2], k2);
  cam.look.lerpVectors(ch.cam0[1], MX_CAM[1], k1).lerp(MX_CAM[3], k2);
  cam.pos.z -= .12 * expo(t, SPRAY, .25);
  cam.pos.y += .035 * decay(t, SPRAY, .14) * Math.sin(t * 70);
  const sneeze = s.actions.Sneeze;
  if (sneeze && t >= SNEEZE_AT && s.current !== sneeze) setAnim(s, 'Sneeze', { once: true, fade: .25 });
  if (sneeze && s.current === sneeze) sneeze.time = t - SNEEZE_AT; else s.actions.Bashful.time = SHY[0] + t;
  $('corners').style.opacity = 1 - smooth(MX_COVER + .2, MX_COVER + 1.1, t);
}

const _mxClear = new THREE.Color();
function renderMxshy() {
  const t = ch.t, X = MX, M = ch.M;
  ch.s.slot.updateWorldMatrix(true, true);
  mxPlace(t);
  X.U.uTime.value = t; X.U.uMelt.value = clamp01((t - MX_COVER) / MX_MELT);
  X.black.material.uniforms.uA.value = smooth(MX_COVER + .2, MX_COVER + 1.1, t);
  X.dither.material.uniforms.uTick.value = Math.floor(t * 14);
  // The glyph mushrooms go to the small target first, with her drawn there as depth only.
  const bg = scene.background, mask = camera.layers.mask, alpha = renderer.getClearAlpha();
  renderer.getClearColor(_mxClear);
  for (const [mesh] of M.her) mesh.material = X.depthOnly;
  scene.background = null; camera.layers.set(MX_LAYER);
  renderer.setRenderTarget(X.rt); renderer.setClearColor(0x000000, 0);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null); renderer.setClearColor(_mxClear, alpha);
  scene.background = bg; camera.layers.mask = mask;
  for (const [mesh, mat] of M.her) mesh.material = mat;
  renderer.render(scene, camera);
}

// Companions with a choose moment of their own; the rest conjure the sword.
const selectionMoments = makeSelectionMoments({
  scene, renderer, camera, cam, ch, R, canvas, fx, o, b, base, glow, slots,
  setAnim, endChoose, sizeFx, toPx, glyphPass, impact, cover,
  token: () => token,
  view: () => ({ W, H, S, cw, chh }),
  getSword: () => ({ group: swordG, mesh: blade3D, clip: clipLocal, material: swordMat, ring: ringMat, motes, ready: swordReady }),
});
if (import.meta.env.DEV) window.__selectionState = selectionMoments.inspect;
const MOMENTS = {
  rosie: { start: startMagic, update: updateMagic, render: renderMagic, draw: drawMagic, end: endMagic },
  jester: selectionMoments.jester,
  mxshy: selectionMoments.mxshy,
  suki: selectionMoments.suki,
  ang3l: selectionMoments.ang3l,
};

// ---------- tweens & phases ----------
let phase = 'boot', token = 0, sel = Math.max(0, COMPANIONS.findIndex(c => c.id === initial.companionId)), profileName = '';
ringTarget = -sel * STEP; ring.rotation.y = ringTarget;
const tweens = [];
function tween(dur, fn, ease = easeInOutCubic) {
  if (reduced || dur <= 0) { fn(1); return Promise.resolve(); }
  return new Promise((res) => tweens.push({ t0: performance.now() / 1000, dur, fn, ease, res }));
}
function setPhase(p) {
  phase = document.documentElement.dataset.phase = p;
  if (import.meta.env.DEV) window.__phase = p;
  phaseChanged(p, { name: profileName, companionId: COMPANIONS[sel].id });
  if (p === 'desk') complete({ name: profileName, companionId: COMPANIONS[sel].id });
  document.querySelectorAll('.tr span').forEach((el) => el.classList.toggle('on',
    (el.dataset.step === '1' && (p === 'name' || p === 'traverse')) || (el.dataset.step === '2' && (p === 'pick' || p === 'descend'))));
  $('hints').textContent = { name: '↵ Continue', pick: '← → or swipe · ↵ Choose · Esc Back' }[p] || '';
}
function show(id, on) { $(id).classList.toggle('on', on); }
function lerpCam(fromPos, fromLook, toPos, toLook, dur, ease) {
  const p0 = fromPos.clone(), l0 = fromLook.clone();
  return tween(dur, (k) => { cam.pos.lerpVectors(p0, toPos, k); cam.look.lerpVectors(l0, toLook, k); }, ease);
}
function tweenLights(to, dur) {
  const from = lightLevel;
  return tween(dur, (k) => { lightLevel = from + (to - from) * k; }, easeInOutCubic);
}

// ---------- name step ----------
const input = $('nameInput');
input.value = initial.name || '';
function nameValid() { const v = input.value.trim(); return v.length >= 1 && v.length <= 24 && !/[\u0000-\u001f\u007f]/u.test(v); }
// Draws the field's text with the caret where the field's cursor is; restarting the blink keeps it solid while typing.
function paintName() {
  const at = input.selectionStart ?? input.value.length;
  $('typedA').textContent = input.value.slice(0, at);
  $('typedB').textContent = input.value.slice(at);
  const c = $('caret'); c.style.animation = 'none'; void c.offsetWidth; c.style.animation = '';
}
for (const ev of ['input', 'keyup', 'select']) input.addEventListener(ev, paintName);
input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); e.stopPropagation(); submitName(); } });
// Nothing else on the page takes focus, so a click anywhere keeps typing.
input.addEventListener('blur', () => setTimeout(() => { if (phase === 'name' && [document.body, document.documentElement].includes(document.activeElement)) input.focus({ preventScroll: true }); }));

function enterName(fromPick = false) {
  setPhase('name');
  show('name', true);
  input.setSelectionRange(input.value.length, input.value.length);
  paintName();
  if (!fromPick) decode($('namePrompt'), 'username:', .8);
  setTimeout(() => input.focus({ preventScroll: true }), reduced ? 0 : 350);
}

async function submitName() {
  if (phase !== 'name') return;
  if (!nameValid()) return;
  const tok = ++token;
  profileName = input.value.trim();
  $('profile').innerHTML = `Profile &mdash; <b></b>`;
  $('profile').querySelector('b').textContent = profileName;
  input.blur();
  show('name', false);
  setPhase('descend');
  const lights = tweenLights(1, 2.2);
  await lerpCam(cam.pos, cam.look, PICK_POS, PICK_LOOK, 2.2, easeInOutCubic);
  await lights;
  if (tok !== token) return;
  enterPick();
}

// ---------- pick step ----------
const list = $('list');
COMPANIONS.forEach((c, i) => {
  const b = document.createElement('button');
  b.className = 'hit'; b.setAttribute('role', 'option'); b.style.setProperty('--c', c.color);
  b.innerHTML = `<i></i><span>${c.code}</span><span class="nm">${c.name}</span>`;
  b.onclick = () => focusCompanion(i);
  list.appendChild(b);
});
// Arrows, the side chevrons and trackpad swipes all turn the ring one companion at a time.
function step(d) {
  if (phase !== 'pick') return;
  focusCompanion((sel + d + N) % N);
  if (reduced) return;
  const el = $(d > 0 ? 'nextBtn' : 'prevBtn');
  el.classList.add('kick');
  clearTimeout(el._kick); el._kick = setTimeout(() => el.classList.remove('kick'), 160);
}
$('prevBtn').onclick = () => step(-1);
$('nextBtn').onclick = () => step(1);
$('chooseBtn').onclick = () => choose();

const CHAR_STEP = 0.028;
const cardSpecs = new Map();
const cardOf = id => ({ art: `/companions/cards/${id}.webp`, clean: `/companions/cards/${id}-clean.webp`, spec: `/companions/cards/${id}.json` });
function cardSpec(id) {
  if (!cardSpecs.has(id)) cardSpecs.set(id, fetch(cardOf(id).spec).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  return cardSpecs.get(id);
}
for (const c of COMPANIONS) if (c.card) { cardSpec(c.id); for (const u of [cardOf(c.id).art, cardOf(c.id).clean]) new Image().src = u; }

let cardToken = 0;
async function renderCard(c, animate) {
  const tok = ++cardToken;
  const host = $('card');
  if (!c.card) {
    host.innerHTML = `<div class="ccard-art"><div class="ccard-empty"><span></span><b></b><span>Card to come</span></div></div>`;
    host.querySelector('span').textContent = c.code;
    host.querySelector('b').textContent = c.name;
    return;
  }
  const spec = await cardSpec(c.id);
  if (tok !== cardToken) return;
  host.style.aspectRatio = spec ? `${spec.w} / ${spec.h}` : '';
  const card = cardOf(c.id);
  if (populateWelcomeCard({ host, companion: c, spec, card, animate, reduced })) return;
  const still = reduced || !spec || !animate;
  const art = document.createElement('div');
  art.className = `ccard-art${still ? ' is-still' : ''}`;
  const base = document.createElement('img');
  base.className = 'ccard-base'; base.alt = ''; base.draggable = false;
  base.src = still ? card.art : card.clean;
  art.append(base);
  if (!still) for (const r of spec.regions) {
    const n = Math.max(1, r.chars || 1);
    const t = document.createElement('i');
    t.className = `ccard-txt is-${r.type}`;
    Object.assign(t.style, {
      left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%`,
      backgroundImage: `url(${card.art})`,
      backgroundSize: `${10000 / r.w}% ${10000 / r.h}%`,
      backgroundPosition: `${r.w >= 100 ? 0 : (r.x / (100 - r.w)) * 100}% ${r.h >= 100 ? 0 : (r.y / (100 - r.h)) * 100}%`,
    });
    t.style.setProperty('--d', `${r.delay + 0.1}s`);
    t.style.setProperty('--n', n);
    t.style.setProperty('--t', `${r.type === 'wipe' ? r.dur || 0.9 : n * CHAR_STEP}s`);
    art.append(t);
  }
  for (const [x, y] of spec?.leds ?? []) {
    const b = document.createElement('b');
    b.className = 'ccard-led'; b.style.left = `${x}%`; b.style.top = `${y}%`;
    art.append(b);
  }
  host.replaceChildren(art);
}



function renderInfo(animate = true) {
  const c = COMPANIONS[sel];
  document.documentElement.style.setProperty('--accent', c.color);
  rimTarget.set(c.color);
  renderCard(c, animate);
  $('cSr').textContent = `${c.code}, ${c.name}. ${WELCOME_COPY[c.id]}`;
  $('chooseName').textContent = c.name;
  $('prevCode').textContent = COMPANIONS[(sel + N - 1) % N].code;
  $('nextCode').textContent = COMPANIONS[(sel + 1) % N].code;
  [...list.children].forEach((b, i) => { b.classList.toggle('on', i === sel); b.setAttribute('aria-selected', i === sel); });
}

function enterPick() {
  setPhase('pick');
  renderInfo(true);
  show('pick', true);
  greet(slots[sel]);
}

function greet(s) {
  setAnim(s, ANIM.greet, { once: true, fade: .35, then: ANIM.happy });
}

function focusCompanion(i) {
  if (phase !== 'pick' || i === sel) return;
  const prev = sel;
  let d = i - prev;
  if (d > N / 2) d -= N;
  if (d < -N / 2) d += N;
  ringTarget -= d * STEP;
  sel = i;
  setAnim(slots[prev], ANIM.rest, { fade: .6 });
  greet(slots[i]);
  renderInfo(true);
}

async function choose() {
  if (phase !== 'pick' || (!reduced && (!swordReady || !slots[sel].model))) return;
  $('err').style.display = 'none';
  const tok = ++token;
  setPhase('chosen');
  show('pick', false);
  if (reduced) { show('desk', true); setPhase('desk'); return; }
  const s = slots[sel], c = s.c;
  const m = MOMENTS[c.id];
  if (!reduced && s.model && m?.start(s)) { ch.m = m; return; }
  setPhase('pick'); show('pick', true);
  failed('The selected entrance is unavailable. You can continue with simple setup.');
}

function back() {
  if (phase !== 'pick') return;
  const tok = ++token;
  show('pick', false);
  setAnim(slots[sel], ANIM.rest, { fade: .6 });
  setPhase('ascend');
  tweenLights(0, 1.4);
  lerpCam(cam.pos, cam.look, NAME_POS, NAME_LOOK, 1.6, easeInOutCubic).then(() => { if (tok === token) enterName(true); });
}

// ---------- input ----------
addEventListener('keydown', (e) => {
  if (phase !== 'pick') return;
  if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
  else if (e.key === 'Enter' && !e.repeat && !(document.activeElement instanceof HTMLButtonElement)) { e.preventDefault(); choose(); }
  else if (e.key === 'Escape') { e.preventDefault(); back(); }
});
// A two-finger swipe (or a wheel) turns one companion per gesture. Momentum keeps sending events after the fingers lift,
// so a gesture only re-arms after a short quiet gap; until it commits, the ring leans a little toward where it would go.
const wheel = { acc: 0, lock: false, timer: 0 };
addEventListener('wheel', (e) => {
  if (phase !== 'pick') return;
  e.preventDefault();
  clearTimeout(wheel.timer);
  wheel.timer = setTimeout(() => { wheel.acc = 0; wheel.lock = false; ringNudge = 0; }, 180);
  if (wheel.lock) return;
  const d = Math.abs(e.deltaX) >= Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  wheel.acc += e.deltaMode === 1 ? d * 16 : d;
  ringNudge = -Math.max(-1, Math.min(1, wheel.acc / 70)) * STEP * .08;
  if (Math.abs(wheel.acc) < 70) return;
  wheel.lock = true; ringNudge = 0;
  step(Math.sign(wheel.acc));
}, { passive: false });

const _v = new THREE.Vector3();
function nearestSlot(x, y) {
  let best = -1, bestD = Infinity;
  slots.forEach((s, i) => {
    if (!s.model) return;
    s.slot.getWorldPosition(_v); _v.y += .95; _v.project(camera);
    if (_v.z > 1) return;
    const px = (_v.x + 1) / 2 * innerWidth, py = (1 - _v.y) / 2 * innerHeight;
    const d = Math.hypot(px - x, (py - y) * .6);
    if (d < bestD) { bestD = d; best = i; }
  });
  return bestD < Math.max(90, innerHeight * .13) ? best : -1;
}
canvas.addEventListener('pointerdown', (e) => { if (phase === 'pick') { const i = nearestSlot(e.clientX, e.clientY); if (i >= 0) focusCompanion(i); } });
const mouse = { x: 0, y: 0, sx: 0, sy: 0, in: false };
addEventListener('pointerout', (e) => { if (!e.relatedTarget) mouse.in = false; });
addEventListener('pointermove', (e) => {
  mouse.x = e.clientX / innerWidth * 2 - 1; mouse.y = e.clientY / innerHeight * 2 - 1; mouse.in = true;
  if (phase === 'pick') canvas.style.cursor = nearestSlot(e.clientX, e.clientY) >= 0 ? 'pointer' : 'default';
});

// three's mixer only writes a bone when its clip value changes, so offsets added after it (arm spread, cursor follow)
// are undone before each update; otherwise they pile up frame after frame (the head spun during Breathing).
function animate(s, dt) {
  if (s.selectionDriven) return;
  for (const [b, q] of s.posed) b.quaternion.copy(q);
  s.mixer.update(dt);
  for (const [b, q] of s.posed) q.copy(b.quaternion);
  clearHips(s);
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _ax = new THREE.Vector3(), _side = new THREE.Vector3(), _qs = new THREE.Quaternion();
function clearHips(s) {
  const lim = ARM_CLEAR[s.c.id];
  if (!lim || !s.arms.length) return;
  s.pivot.updateWorldMatrix(true, true);
  _side.subVectors(s.thighs[0].getWorldPosition(_a), s.thighs[1].getWorldPosition(_b)).setY(0).normalize();
  for (const [arm, fore, hand, sign] of s.arms) {
    // Soft max(angle, minimum): the clip's own small sway still shows, and arms already clear of the hips are left as they are.
    swingOut(arm, fore, sign, (deg) => 3 * Math.log1p(Math.exp((lim[0] - deg) / 3)));
    // Hands brought in front of the body (bashful, clasped) keep their pose.
    if (lim[1]) swingOut(fore, hand, sign, (deg) => lim[1] * THREE.MathUtils.smoothstep(deg, -12, -2));
  }
}
// Turns a hanging bone outward in the front view by extra(currentAngle) degrees; raised arms (waves, cheers) are left alone.
function swingOut(bone, child, sign, extra) {
  const dir = child.getWorldPosition(_a).sub(bone.getWorldPosition(_b)).normalize();
  const hang = THREE.MathUtils.smoothstep(-dir.y, .25, .85);
  if (hang <= 0) return;
  const deg = THREE.MathUtils.radToDeg(Math.atan2(dir.dot(_side) * sign, -dir.y));
  _qs.setFromAxisAngle(_ax.crossVectors(dir, _side).multiplyScalar(sign).normalize(), THREE.MathUtils.degToRad(extra(deg) * hang));
  bone.parent.getWorldQuaternion(_pw);
  bone.quaternion.premultiply(_pw.clone().invert().multiply(_qs).multiply(_pw));
  bone.updateWorldMatrix(false, true);
}

// The picked companion's head and body turn toward the cursor, on top of the playing clip (as on the EMP site).
const _pw = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _e = new THREE.Euler();
function turnBone(bone, yaw, pitch) {
  if (!bone?.parent) return;
  bone.parent.getWorldQuaternion(_pw);
  _qa.setFromEuler(_e.set(pitch, yaw, 0, 'YXZ'));
  bone.quaternion.premultiply(_pw.clone().invert().multiply(_qa).multiply(_pw));
}
function follow(dt) {
  let tx = 0, ty = 0;
  const f = slots[sel];
  if (phase === 'pick' && mouse.in && f.model) {
    f.slot.getWorldPosition(_v); _v.y += MODEL_H * .9; _v.project(camera);
    tx = Math.max(-1, Math.min(1, mouse.x - _v.x)); ty = Math.max(-1, Math.min(1, mouse.y + _v.y));
  }
  const k = 1 - Math.exp(-dt * FOLLOW.rate);
  for (const s of slots) {
    if (!s.pivot || s.selectionDriven) continue;
    s.fx += ((s === f ? tx : 0) - s.fx) * k; s.fy += ((s === f ? ty : 0) - s.fy) * k;
    s.pivot.rotation.y = s.fx * FOLLOW.bodyYaw;
    if (Math.abs(s.fx) + Math.abs(s.fy) < 1e-4) continue;
    turnBone(s.neck, s.fx * FOLLOW.headYaw * .4, s.fy * FOLLOW.headPitch * .4);
    turnBone(s.head, s.fx * FOLLOW.headYaw * .6, s.fy * FOLLOW.headPitch * .6);
  }
}

// ---------- frame loop ----------
let last = performance.now() / 1000, lastCamZ = cam.pos.z, frames = 0;
const _look = new THREE.Vector3();
let stopped = false, frameId;
function frame() {
  if (stopped) return;
  const now = performance.now() / 1000, dt = Math.min(.05, now - last); last = now; frames++;
  for (let i = tweens.length - 1; i >= 0; i--) {
    const t = tweens[i];
    const k = clamp01((now - t.t0) / t.dur);
    t.fn(t.ease(k));
    if (k >= 1) { tweens.splice(i, 1); t.res(); }
  }
  if (!reduced) { for (const s of slots) if (s.mixer) animate(s, dt);  }
  ring.rotation.y = reduced ? ringTarget : ring.rotation.y + (ringTarget + ringNudge - ring.rotation.y) * (1 - Math.exp(-dt * 5.5));
  if (ch.t >= 0) updateChoose(dt);
  rim.color.lerp(rimTarget, reduced ? 1 : 1 - Math.exp(-dt * 4));
  const skyTo = phase === 'boot' || phase === 'traverse' ? 1 : 0;
  sky = reduced ? skyTo : sky + (skyTo - sky) * (1 - Math.exp(-dt * 2.5));
  applyLights();
  logo.visible = logoLoaded && lightLevel > .01;
  logoMat.opacity = lightLevel; logoMat.envMapIntensity = 2.6 * lightLevel; logoEdge.opacity = .22 * lightLevel;
  if (!reduced) {
    // A slow sway, and a lag behind the ring when it turns.
    logo.rotation.set(.05 * Math.sin(now * .37), .2 * Math.sin(now * .23) + (ring.rotation.y - ringTarget) * .25, 0);
    logo.position.y = LOGO_Y + .04 * Math.sin(now * .61);
    logoMat.envMapRotation.y = now * .12;
  }
  slots.forEach((s, i) => {
    const want = (phase === 'pick' || phase === 'chosen' || phase === 'desk') && i === sel ? 1 : 0;
    s.emph += (want - s.emph) * (reduced ? 1 : 1 - Math.exp(-dt * 5));
    s.base.material.opacity = (.12 + .78 * s.emph) * lightLevel;
    const env = (.04 + lightLevel * (.08 + .3 * s.emph));
    for (const m of s.mats) m.envMapIntensity = env;
  });

  const speed = Math.max(0, (lastCamZ - cam.pos.z) / Math.max(dt, 1e-3));
  lastCamZ = cam.pos.z;
  updateStreaks(reduced ? 0 : speed);

  mouse.sx += (mouse.x - mouse.sx) * (1 - Math.exp(-dt * 3));
  mouse.sy += (mouse.y - mouse.sy) * (1 - Math.exp(-dt * 3));
  camera.position.copy(cam.pos);
  if (!reduced) {
    if (phase === 'name' || phase === 'traverse') {
      camera.position.x += Math.sin(now * .21) * .22;
      camera.position.y += Math.sin(now * .17) * .1;
    }
    if (phase === 'pick') {
      camera.position.x += mouse.sx * .16;
      camera.position.y -= mouse.sy * .06;
    }
  }
  _look.copy(cam.look);
  camera.lookAt(_look);
  if (!reduced) for (const s of slots) if (!s.selectionDriven) s.jiggle?.update(dt);
  if (swordG.parent) { swordG.updateWorldMatrix(true, true); swordClip.copy(clipLocal).applyMatrix4(blade3D.matrixWorld); }
  if (ch.m?.render) ch.m.render(); else renderer.render(scene, camera);
  if (swordWarm && --swordWarm === 0 && ch.t < 0) swordG.removeFromParent();
  if (ch.t >= 0) (ch.m ? ch.m.draw : drawFx)(ch.t);
  frameId = requestAnimationFrame(frame);
}
frameId = requestAnimationFrame(frame);

// ---------- run ----------
async function run() {
  setPhase('boot');
  await Promise.all([modelsReady, fontsReady, wait(.7)]);
  if (import.meta.env.DEV) { window.__ready = true; window.__loadTimes = loadTimes; window.__slots = slots; }
  if (phase !== 'boot') return;
  const tok = ++token;
  setPhase('traverse');
  $('boot').classList.add('out');
  if (reduced) { cam.pos.copy(NAME_POS); cam.look.copy(NAME_LOOK); }
  else {
    const p0 = cam.pos.clone();
    const nameAt = wait(TRAVERSE_DUR - .7).then(() => { if (tok === token) enterName(); });
    await tween(TRAVERSE_DUR, (k) => {
      cam.pos.set(0, p0.y + (NAME_POS.y - p0.y) * k, TRAVERSE_FROM + (NAME_POS.z - TRAVERSE_FROM) * k);
      cam.look.set(0, 1.3, cam.pos.z - 40);
    }, easeOutQuart);
    await nameAt;
    return;
  }
  if (tok === token) enterName();
}
void run().catch(() => failed("The welcome could not load. You can continue with simple setup."));

async function go(p, o = {}) {
  await Promise.all([modelsReady, fontsReady]);
  const tok = ++token;
  tweens.length = 0;
  $('boot').classList.add('out'); $('boot').style.transition = 'none'; $('boot').style.opacity = '0';
  if (ch.t >= 0) endChoose(false);
  ['name', 'pick', 'done'].forEach((id) => show(id, false));
  show('desk', false);
  void $('desk').offsetWidth;
  $('desk').classList.remove('cut'); $('done').classList.remove('cut');
  if (o.name !== undefined) input.value = o.name;
  input.dispatchEvent(new Event('input'));
  if (p === 'name') { cam.pos.copy(NAME_POS); cam.look.copy(NAME_LOOK); lightLevel = 0; enterName(); return; }
  if (!nameValid()) { enterName(); return; }
  profileName = input.value.trim();
  $('profile').innerHTML = `Profile &mdash; <b></b>`; $('profile').querySelector('b').textContent = profileName;
  const i = o.index ?? 0;
  slots.forEach((s, j) => { if (j !== i) setAnim(s, ANIM.rest, { fade: 0 }); });
  sel = i; ringTarget = -i * STEP; ring.rotation.y = ringTarget;
  cam.pos.copy(PICK_POS); cam.look.copy(PICK_LOOK); lightLevel = 1;
  if (p === 'pick') { enterPick(); return; }
  if (p === 'chosen' || p === 'desk') {
    setPhase('pick'); renderInfo(false); await choose();
  }
  if (tok !== token) return;
};
const polish = mountWelcomePolish({
  integrated: true,
  state: () => ({ phase, companion: COMPANIONS[sel], name: profileName || input.value.trim(), time: ch.t, held: ch.hold !== null, reduced, ready: reduced || (swordReady && !!slots[sel].model) }),
  ready: swordAssetsReady,
  validName: nameValid,
  submit: submitName,
  back,
  name: () => go('name', { name: input.value }),
  pick: () => go('pick', { name: input.value, index: sel }),
  replay: () => go('chosen', { name: input.value, index: sel }),
  cancel: () => go('pick', { name: input.value, index: sel }),
  skip: () => { ++token; if (ch.t >= 0) endChoose(true); else { show('done', false); show('desk', true); setPhase('desk'); } },
});


addEventListener("pagehide", () => { stopped = true; cancelAnimationFrame(frameId); for (const s of slots) { s.mixer?.stopAllAction(); if(s.model) s.mixer?.uncacheRoot(s.model); } pmrem.dispose(); renderer.dispose(); renderer.forceContextLoss(); }, { once: true });

if (import.meta.env.DEV) { window.__go = go; window.__hold = t => { ch.hold = t; }; window.__swordReady = () => swordReady; window.__welcomePolish = polish; }
