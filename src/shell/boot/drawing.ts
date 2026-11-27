import { prepareDecoder } from './decoder';
import { bootLayout } from './layout';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import logoUrl from '@/assets/boot/boot-logo.glb?url';
import swordUrl from '@/assets/boot/sword-chakra.glb?url';
import { Lifetime, type BootMode } from './policy';
import { BELT, LOGO_IN, DRAW, WIND, STRIKE, CUT, SLOW_END, GONE, IMPACT, IMPACT_TAIL, DITHER_A, DITHER_B, TITLE, LATER_FROM, STARS, EDGES, SWORD } from './cues';
type Star = typeof STARS[number];
type Vec3 = [number, number, number];
type Part = { name: string; geometry: THREE.BufferGeometry; t: Vec3; r: [number, number, number, number]; s: Vec3; edges?: THREE.EdgesGeometry };
type Half = { g: THREE.Group; local: THREE.Plane; plane: THREE.Plane; mat: THREE.MeshStandardMaterial; cap: THREE.MeshBasicMaterial; edge: THREE.LineBasicMaterial };
type Spark = { p: Vec3; v: Vec3; life: number };
type Shard = { p: Vec3; v: Vec3; r: Vec3; w: Vec3; sc: Vec3 };
type Dust = Spark & { birth: number; size: number; kind: number; s: number; seed: number };
function context(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Boot requires canvas 2D');
  return ctx;
}
export function createDrawing(stage: HTMLElement, out: HTMLCanvasElement, mode: BootMode, lifetime: Lifetime, onFailure: (error: unknown) => void = () => {}, fontsReady: Promise<unknown> = Promise.resolve()) {
const VOID = '#06070a', INK = '#eceef0', MUTED = '#7c8088', FAINT = '#3d4148', CHROME = '#b8bcc2', CHROME_HI = '#e4e6e9', RED = '#ff2a40';
const TAU = Math.PI * 2;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (e0: number, e1: number, x: number) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
const expo = (t: number, at: number, dur: number) => t <= at ? 0 : t >= at + dur ? 1 : 1 - Math.pow(2, -10 * (t - at) / dur);
const glide = (t: number, at: number, dur: number) => { const u = clamp01((t - at) / dur); return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; };
const decay = (t: number, at: number, tau: number) => t < at ? 0 : Math.exp(-(t - at) / tau);
const pop = (t: number, at: number) => { if (t <= at) return 0; const x = Math.min(t - at, 1.2); return 1 - Math.exp(-7 * x) * Math.cos(11 * x); };
function hash(n: number) {
  let x = Math.imul(n | 0, 0x9E3779B1) ^ 0x85EBCA6B;
  x ^= x >>> 15; x = Math.imul(x, 0x2C1B3C6D); x ^= x >>> 12; x = Math.imul(x, 0x297A2D39); x ^= x >>> 15;
  return (x >>> 0) / 4294967295;
}
const hash2 = (a: number, b: number) => { const m = Math.imul(b | 0, 19349663); return hash(Math.imul(a | 0, 73856093) ^ ((m << 7) | (m >>> 25))); };
function noise1(x: number, seed: number) { const i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f); const a = hash2(i, seed), b = hash2(i + 1, seed); return (a + (b - a) * s) * 2 - 1; }
function mulberry32(a: number) { return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const SCRAMBLE = 'AEKNRXZ0479#%&/<>+=*';
function decodeChar(real: string, t: number, lockAt: number, scrambleFor: number, seed: number) {
  if (t < lockAt - scrambleFor) return null;
  if (t >= lockAt || real === ' ') return real;
  return SCRAMBLE[Math.floor(hash2(Math.floor(t * 30), seed) * SCRAMBLE.length) % SCRAMBLE.length]!;
}
const typed = (t: number, at: number, per: number) => t < at ? 0 : Math.floor((t - at) / per) + 1;

const o = context(out);
const base = document.createElement('canvas'), b = base.getContext('2d')!;
const sky = document.createElement('canvas');
const small = document.createElement('canvas'), sctx = small.getContext('2d', { willReadFrequently: true })!;
const smallGL = document.createElement('canvas'), gctx = smallGL.getContext('2d', { willReadFrequently: true })!;
const atlas = document.createElement('canvas');
const snap = document.createElement('canvas'), snapCtx = snap.getContext('2d')!, chan = document.createElement('canvas'), chanCtx = chan.getContext('2d')!;
let W = 0, H = 0, S = 1, cw = 15, ch = 25, cols = 0, rows = 0, OX = 0, OY = 0;

const grainTiles = [0, 1, 2].map(i => {
  const c = document.createElement('canvas'); c.width = c.height = 192;
  const x = c.getContext('2d')!, d = x.createImageData(192, 192), rnd = mulberry32(100 + i);
  for (let p = 0; p < d.data.length; p += 4) { const v = rnd() * 255; d.data[p]! = d.data[p + 1]! = d.data[p + 2]! = v; d.data[p + 3]! = 255; }
  x.putImageData(d, 0, 0); return c;
});
let grainPatterns: (CanvasPattern | null)[] = [];

function buildSky() {
  sky.width = W; sky.height = H;
  const c = sky.getContext('2d')!; c.fillStyle = VOID; c.fillRect(0, 0, W, H); c.setTransform(S, 0, 0, S, OX, OY);
  c.fillStyle = VOID; c.fillRect(-OX / S, -OY / S, W / S, H / S);
  const g = c.createRadialGradient(960, 560, 0, 960, 560, 1100);
  g.addColorStop(0, 'rgba(22,26,34,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.fillRect(-OX / S, -OY / S, W / S, H / S);
  const rnd = mulberry32(7);
  for (let i = 0; i < 900; i++) {
    const x = rnd() * (W / S) - OX / S, y = rnd() * (H / S) - OY / S, m = rnd();
    c.globalAlpha = 0.1 + 0.45 * m * m; c.fillStyle = m > 0.93 ? '#dfe6ff' : CHROME;
    c.beginPath(); c.arc(x, y, 0.35 + m * m * 1.1, 0, TAU); c.fill();
  }
  c.globalAlpha = 1;
  const v = c.createRadialGradient(960, 540, 300, 960, 540, 1150);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.6)');
  c.fillStyle = v; c.fillRect(-OX / S, -OY / S, W / S, H / S);
}

const LEVELS = [[], ['.', '·', ':', '-'], ['+', '=', '/', '<', '>', '*'], ['A', 'E', 'K', 'N', 'R', 'X', 'Z', '0', '4', '7', '9'], ['#', '%', '&', '@', '8', '$']];
const LEVEL_ALPHA = [0, 0.36, 0.56, 0.8, 1];
const ATLAS_COLORS = ['#dfe2e6', '#39ff88', '#00e0ff', '#ff3ea5'];
const GLYPHS = LEVELS.flat();
function buildAtlas() {
  atlas.width = GLYPHS.length * cw; atlas.height = ATLAS_COLORS.length * ch;
  const a = atlas.getContext('2d')!;
  a.font = `500 ${Math.round(ch * 0.74)}px "JetBrains Mono"`; a.textAlign = 'center'; a.textBaseline = 'middle';
  ATLAS_COLORS.forEach((col, r) => { a.fillStyle = col; GLYPHS.forEach((g, i) => a.fillText(g, i * cw + cw / 2, r * ch + ch / 2 + 1)); });
}

function resize() {
  const layout = bootLayout(stage.clientWidth, stage.clientHeight, window.devicePixelRatio);
  W = layout.width; H = layout.height; S = layout.scale; OX = layout.x; OY = layout.y;
  out.width = base.width = snap.width = chan.width = W; out.height = base.height = snap.height = chan.height = H;
  cw = Math.max(6, Math.round(12 * S)); ch = Math.max(10, Math.round(20 * S));
  cols = Math.ceil(W / cw); rows = Math.ceil(H / ch);
  small.width = smallGL.width = cols; small.height = smallGL.height = rows;
  sctx.imageSmoothingQuality = gctx.imageSmoothingQuality = 'high';
  buildSky(); buildAtlas();
  grainPatterns = grainTiles.map(c => o.createPattern(c, 'repeat'));
  if (renderer) renderer.setSize(Math.round(1920 * S), Math.round(1080 * S), false);
  if (dust) dust.material.uniforms.uScale!.value = S;

}

function chartCam(t: number) {
  let scale = lerp(1.24, 1, expo(t, BELT, 1.5)) * (1 + 0.04 * smooth(1.6, LOGO_IN, t));
  scale *= 1 + 0.32 * glide(t, LOGO_IN, 2.8);
  const rot = lerp(-3.2, 0.6, clamp01((t - BELT) / (LOGO_IN - BELT))) + 0.8 * clamp01((t - LOGO_IN) / 3);
  return { scale, rot: rot * Math.PI / 180, op: lerp(1, 0.2, smooth(LOGO_IN, LOGO_IN + 0.7, t)) };
}
function chartPoint(cam: ReturnType<typeof chartCam>, x: number, y: number): [number, number] {
  const dx = (x - 960) * cam.scale, dy = (y - 530) * cam.scale, c = Math.cos(cam.rot), s = Math.sin(cam.rot);
  return [960 + dx * c - dy * s, 530 + dx * s + dy * c];
}
function drawStar(ctx: CanvasRenderingContext2D, s: Star, i: number, t: number, boost: number, alpha: number) {
  if (t < s.at || alpha <= 0) return;
  const k = pop(t, s.at), flash = decay(t, s.at, 0.25);
  const r = Math.max(0.5, s.size * Math.max(k, 0) * (1 + 0.08 * Math.sin(t * 8 + i * 1.7)) * (1 + boost * 0.3));
  const spike = s.size * (9 + 26 * flash + 6 * boost);
  const u = clamp01((t - s.at) / 0.7);
  const hr = Math.max(0.1, s.size * (9 + 8 * flash) * Math.max(k, 0.01));
  ctx.globalAlpha = alpha;
  const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, hr);
  g.addColorStop(0, 'rgba(228,230,233,.28)'); g.addColorStop(0.35, 'rgba(228,230,233,.07)'); g.addColorStop(1, 'rgba(228,230,233,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s.x, s.y, hr, 0, TAU); ctx.fill();
  if (u < 1) {
    ctx.globalAlpha = alpha * (1 - u) * 0.6; ctx.strokeStyle = CHROME_HI; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.size * 2 + 80 * expo(t, s.at, 0.7), 0, TAU); ctx.stroke();
  }
  ctx.save(); ctx.translate(s.x, s.y); ctx.globalAlpha = alpha * (0.55 + 0.45 * flash);
  const sg = ctx.createLinearGradient(-spike, 0, spike, 0);
  sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.5, 'rgba(255,255,255,.95)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sg; ctx.fillRect(-spike, -0.9, spike * 2, 1.8); ctx.rotate(Math.PI / 2); ctx.fillRect(-spike, -0.9, spike * 2, 1.8);
  ctx.restore();
  ctx.globalAlpha = alpha; ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, TAU); ctx.fill();
}
function drawNebula(ctx: CanvasRenderingContext2D, k: number, t: number) {
  const cell = 7; ctx.fillStyle = CHROME_HI;
  for (let gy = -12; gy <= 12; gy++) for (let gx = -16; gx <= 16; gx++) {
    const r = Math.hypot(gx / 15, gy / 11); if (r > 1) continue;
    const v = clamp01(Math.pow(1 - r, 1.4) + noise1(gx * 0.45 + t * 0.4, 31 + gy) * 0.25) * k;
    const size = Math.floor(v * cell * 0.85);
    if (size >= 1) ctx.fillRect(955 + gx * cell - size / 2, 739 + gy * cell - size / 2, size, size);
  }
}
function drawChart(ctx: CanvasRenderingContext2D, t: number, later: boolean) {
  const cam = chartCam(t), all = later ? 0 : cam.op;
  const boost = decay(t, LOGO_IN, 0.35) + 0.55 * decay(t, 3.39, 0.3);
  ctx.save();
  ctx.translate(960, 530); ctx.rotate(cam.rot); ctx.scale(cam.scale, cam.scale); ctx.translate(-960, -530);
  const sword = expo(t, STARS[SWORD]!.at, 0.8) * (1 - smooth(DRAW + 0.2, WIND + 0.1, t));
  if (sword > 0 && all > 0) {
    ctx.globalAlpha = all * sword; drawNebula(ctx, sword, t);
    ctx.globalAlpha = all * sword * 0.5; ctx.strokeStyle = CHROME; ctx.lineWidth = 1; ctx.setLineDash([2, 6]);
    ctx.beginPath(); ctx.moveTo(947, 581); ctx.lineTo(954, 759); ctx.stroke(); ctx.setLineDash([]);
  }
  if (all > 0) {
    ctx.strokeStyle = CHROME; ctx.lineWidth = 1; ctx.globalAlpha = all * Math.min(1, 0.55 + 0.45 * boost);
    for (const [a, c] of EDGES) {
      const A = STARS[a]!, B = STARS[c]!, k = expo(t, Math.max(A.at, B.at) + 0.05, 0.5);
      if (k <= 0) continue;
      const [f, to] = A.at >= B.at ? [A, B] : [B, A];
      ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(lerp(f.x, to.x, k), lerp(f.y, to.y, k)); ctx.stroke();
    }
  }
  STARS.forEach((s, i) => {
    if (i !== SWORD) return drawStar(ctx, s, i, t, boost, all);
    // The sword star stays bright as the chart recedes, then leaves as a streak of light.
    const swordAlpha = Math.max(all, smooth(LOGO_IN, LOGO_IN + 0.5, t) * 0.9, later ? 1 : 0) * (1 - smooth(DRAW + 0.25, WIND + 0.02, t));
    drawStar(ctx, s, i, t, boost + 1.6 * smooth(DRAW - 0.3, DRAW, t), swordAlpha);
  });
  ctx.restore(); ctx.globalAlpha = 1;
}

function drawBlade(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, a: number) {
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  ctx.translate(x, y);
  ctx.save(); ctx.scale(len * 0.62, 22);
  const h = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  h.addColorStop(0, `rgba(228,234,255,${0.34 * a})`); h.addColorStop(1, 'rgba(228,234,255,0)');
  ctx.fillStyle = h; ctx.beginPath(); ctx.arc(0, 0, 1, 0, TAU); ctx.fill();
  ctx.restore();
  ctx.fillStyle = `rgba(255,255,255,${a})`;
  ctx.beginPath(); ctx.moveTo(-len / 2, 0);
  ctx.quadraticCurveTo(-len * 0.1, -2.6, len / 2, 0); ctx.quadraticCurveTo(-len * 0.1, 2.6, -len / 2, 0); ctx.fill();
  ctx.restore();
}
function blade(t: number) {
  if (t < DRAW || t >= STRIKE) return null;
  const [hx, hy] = chartPoint(chartCam(t), 954, 759);
  if (t < WIND) return { x: hx, y: hy, len: 30 + 210 * expo(t, DRAW, 0.3), a: smooth(DRAW, DRAW + 0.08, t) };
  const u = (t - WIND) / (STRIKE - WIND);
  return { x: lerp(hx, -300, u * u), y: lerp(hy, 540, smooth(0, 1, Math.min(1, u * 1.3))), len: 240 + 60 * u, a: 1 };
}

let renderer: THREE.WebGLRenderer | null = null
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(28, 16 / 9, 0.1, 50);
camera.position.set(0, 0, 6);
const root = new THREE.Group(); scene.add(root);
const key = new THREE.DirectionalLight(0xffffff, 0); key.position.set(-2, 3, 4); scene.add(key);
const rim = new THREE.DirectionalLight(0xdfe6ff, 0); rim.position.set(2.5, 2.2, -3); scene.add(rim);
const cutLight = new THREE.PointLight(0xffffff, 0, 0, 2); cutLight.position.set(0, 0, 0.35); root.add(cutLight);
// The sword renders in its own pass so the cut light that heats the logo doesn't blow out its chrome.
const swordScene = new THREE.Scene();
const swordKey = new THREE.DirectionalLight(0xffffff, 3); swordKey.position.set(-2, 3, 4);
const swordRim = new THREE.DirectionalLight(0xdfe6ff, 5); swordRim.position.set(2.5, 2.2, -3);
swordScene.add(swordKey, swordRim);
const halves: Half[] = [], shardData: Shard[] = [], sparkData: Spark[] = [];
let shards: THREE.InstancedMesh, sparks: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;

function makeEnv(extra?: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const x = c.getContext('2d')!;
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

const graphite = () => new THREE.MeshStandardMaterial({
  color: new THREE.Color().setRGB(0.012, 0.014, 0.018, THREE.LinearSRGBColorSpace), metalness: 0.55, roughness: 0.31, transparent: true,
});

// Model units: the tip is at TIP, the pommel near y 0.98, and the hole in the guard is centred at HOLE.
const TIP = [0.0187, 0, -0.0011] as const, HOLE = [0.019, 0.7562] as const;
const TIP_FROM = -3.7, TIP_CUT = 0.9, SLOW_V = 1.75;
const sword = new THREE.Group(), lay = new THREE.Group(), roll = new THREE.Group();
sword.scale.setScalar(2.6); lay.rotation.z = Math.PI / 2;
sword.add(lay); lay.add(roll); swordScene.add(sword);
let blade3D: THREE.Mesh, swordMat: THREE.MeshStandardMaterial, ringMat: THREE.MeshBasicMaterial, dust: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
const dustData: Dust[] = [], marks: Dust[] = [];

function tipX(t: number) {
  if (t < CUT) return lerp(TIP_FROM, TIP_CUT, (t - STRIKE) / (CUT - STRIKE));
  const d = Math.max(0, Math.min(t, SLOW_END) - CUT - IMPACT[2]!);
  let x = TIP_CUT + SLOW_V * d + 0.3 * (1 - Math.exp(-d / 0.05));
  if (t > SLOW_END) { const e = t - SLOW_END; x += SLOW_V * e + 34 * e * e; }
  return x;
}
function swordPose(t: number) {
  sword.visible = t >= STRIKE && t < GONE;
  sword.position.set(tipX(t), 0, 0.12);
  sword.rotation.y = 0.1;
  roll.rotation.y = lerp(-0.45, 0.3, smooth(STRIKE, SLOW_END + 0.2, t));
  sword.updateMatrixWorld(true);
}

function ringTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d')!, R = 138;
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
  const x = c.getContext('2d')!;
  x.font = '500 34px "JetBrains Mono"'; x.textAlign = 'center'; x.textBaseline = 'middle';
  ([...'ORION'] as const).forEach((ch, i) => { x.fillStyle = '#d6d9de'; x.fillText(ch, 160 + (i - 2) * 46, 32); });
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
}

function buildSword(geo: THREE.BufferGeometry) {
  swordMat = new THREE.MeshStandardMaterial({
    color: 0xe2e5e9, metalness: 1, roughness: 0.15, envMapIntensity: 6,
    envMap: makeEnv(x => {
      // Hard thin strips and pin lights give the chrome its travelling glints.
      x.fillStyle = '#ffffff'; x.globalAlpha = 1; x.fillRect(560, 110, 7, 280); x.fillRect(300, 230, 160, 4);
      const rnd = mulberry32(11);
      for (let i = 0; i < 44; i++) { x.globalAlpha = 0.4 + 0.6 * rnd(); const s = 2 + rnd() * 5; x.fillRect(rnd() * 1024, 40 + rnd() * 320, s, s); }
    }),
  });
  blade3D = new THREE.Mesh(geo, swordMat);
  blade3D.position.set(-TIP[0]!, -TIP[1]!, -TIP[2]!);
  roll.add(blade3D);

  ringMat = new THREE.MeshBasicMaterial({ map: ringTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), ringMat);
  ring.position.set(HOLE[0]!, HOLE[1]!, 0.044); blade3D.add(ring);
  const word = new THREE.Mesh(new THREE.PlaneGeometry(0.042, 0.0079), new THREE.MeshBasicMaterial({
    map: engraving(), transparent: true, depthWrite: false, toneMapped: false, opacity: 0.85 }));
  word.position.set(HOLE[0]!, 0.802, 0.036); blade3D.add(word);

  // Dust and marks are shed where the blade is at their birth time, then stay behind in the world.
  const rnd = mulberry32(77), v = new THREE.Vector3();
  const shed = (spread: number, lift: [number, number], life: [number, number], n: number, into: Dust[]) => {
    for (let i = 0; i < n; i++) {
      const birth = lerp(CUT - 0.02, SLOW_END + 0.1, rnd());
      swordPose(birth);
      blade3D.localToWorld(v.set(TIP[0]! + (rnd() - 0.5) * spread, 0.86 * Math.pow(rnd(), 1.25), 0.012 + rnd() * 0.02));
      const up = rnd() < 0.7 ? 1 : -1;
      into.push({ p: v.toArray(), v: [-(0.04 + rnd() * 0.22), up * (lift[0]! + rnd() * lift[1]!), rnd() * 0.3],
        birth, life: life[0]! + rnd() * life[1]!, size: 1.1 + 4.2 * Math.pow(rnd(), 4), kind: rnd() < 0.6 ? 0 : 1, s: 4 + rnd() * 4, seed: rnd() * 100 });
    }
  };
  shed(0.05, [0.03, 0.3], [0.6, 1.0], 820, dustData);
  shed(0.12, [0.08, 0.4], [0.8, 1.0], 64, marks);

  const N = dustData.length, pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), info = new Float32Array(N * 4);
  dustData.forEach((d, i) => { pos.set(d.p, i * 3); vel.set(d.v, i * 3); info.set([d.birth, d.life, d.size, d.seed], i * 4); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('vel', new THREE.BufferAttribute(vel, 3));
  g.setAttribute('info', new THREE.BufferAttribute(info, 4));
  dust = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: S } },
    vertexShader: `
      attribute vec3 vel; attribute vec4 info;
      uniform float uTime, uScale;
      varying float vA;
      void main() {
        float age = uTime - info.x, k = age / info.y;
        vA = (age < 0.0 || k > 1.0) ? 0.0 : smoothstep(0.0, 0.08, k) * (1.0 - k) * (1.0 - k) * (0.65 + 0.35 * sin(uTime * 27.0 + info.w));
        float go = age + 0.3 * (1.0 - exp(-age / 0.2));
        vec4 mv = modelViewMatrix * vec4(position + vel * max(go, 0.0), 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = vA > 0.0 ? info.z * uScale * 6.0 / -mv.z : 0.0;
      }`,
    fragmentShader: `
      varying float vA;
      void main() {
        float a = vA * smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(vec3(1.0, 0.99, 0.97) * a, a);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  dust.frustumCulled = false; swordScene.add(dust);
  dustData.sort((p, q) => q.size - p.size);
}

function build3D(parts: Part[], swordGeo: THREE.BufferGeometry) {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  const lost = (event: Event) => { event.preventDefault(); onFailure(new Error('Boot WebGL context lost')); };
  renderer.domElement.addEventListener('webglcontextlost', lost);
  const glCanvas = renderer.domElement;
  lifetime.add(() => glCanvas.removeEventListener('webglcontextlost', lost));
  renderer.setPixelRatio(1); renderer.setSize(Math.round(1920 * S), Math.round(1080 * S), false); renderer.setClearColor(0x000000, 0);
  renderer.localClippingEnabled = true; renderer.autoClear = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
  scene.environment = makeEnv();

  // The cut is the horizontal plane through the logo's centre: the upper half keeps the
  // upper-left node, the lower half the lower-right one.
  for (const sign of ([1, -1] as const)) {
    const g = new THREE.Group(), orient = new THREE.Group();
    orient.rotation.x = Math.PI / 2; g.add(orient);
    const local = new THREE.Plane(new THREE.Vector3(0, sign, 0), 0), plane = local.clone();
    const mat = graphite(); mat.clippingPlanes = [plane];
    // Back faces seen through the open cut stand in for the cut face.
    const cap = new THREE.MeshBasicMaterial({ side: THREE.BackSide, clippingPlanes: [plane], toneMapped: false });
    const edge = new THREE.LineBasicMaterial({ color: 0xe4e6e9, transparent: true, opacity: 0, clippingPlanes: [plane], toneMapped: false });
    for (const p of parts) {
      if ((p.name.startsWith('Upper') && sign < 0) || (p.name.startsWith('Lower') && sign > 0)) continue;
      p.edges ??= new THREE.EdgesGeometry(p.geometry, 25);
      for (const m of ([new THREE.Mesh(p.geometry, mat), new THREE.LineSegments(p.edges, edge), ...(p.name.startsWith('Upper') || p.name.startsWith('Lower') ? [] : [new THREE.Mesh(p.geometry, cap)])] as const)) {
        m.position.fromArray(p.t); m.quaternion.fromArray(p.r); m.scale.fromArray(p.s); orient.add(m);
      }
    }
    root.add(g); halves.push({ g, local, plane, mat, cap, edge });
  }

  const ring = parts.find(p => !p.name.startsWith('Upper') && !p.name.startsWith('Lower'));
  const pos = ring!.geometry.attributes.position!, onCut: [number, number][] = [];
  for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getZ(i)) < 0.09) onCut.push([pos.getX(i), pos.getY(i)]);
  if (!onCut.length) onCut.push([-0.72, 0], [0.72, 0]);
  const rnd = mulberry32(42);
  const pick = () => onCut[Math.floor(rnd() * onCut.length)]!;

  const shardMat = graphite(); shardMat.transparent = false; shardMat.flatShading = true;
  shards = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1), shardMat, 170); shards.frustumCulled = false; root.add(shards);
  for (let i = 0; i < 170; i++) {
    const [x, z] = pick(), up = rnd() < 0.5 ? 1 : -1, big = rnd() < 0.12 ? 2.2 : 1;
    shardData.push({
      p: [x + (rnd() - 0.5) * 0.06, (rnd() - 0.5) * 0.02, z + (rnd() - 0.5) * 0.06],
      v: [(rnd() - 0.5) * 0.5 + 0.22, up * (0.08 + rnd() * 0.42), (rnd() - 0.3) * 0.6],
      r: [rnd() * 6, rnd() * 6, rnd() * 6], w: [(rnd() - 0.5) * 5, (rnd() - 0.5) * 5, (rnd() - 0.5) * 5],
      sc: [(0.01 + rnd() * 0.03) * big, (0.006 + rnd() * 0.018) * big, (0.01 + rnd() * 0.026) * big],
    });
  }
  const M = 280, sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(M * 3), 3));
  sg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(M * 3), 3));
  sparks = new THREE.Points(sg, new THREE.PointsMaterial({ size: 0.02, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }));
  sparks.frustumCulled = false; root.add(sparks);
  for (let i = 0; i < M; i++) {
    const [x, z] = pick();
    sparkData.push({ p: [x, 0, z], v: [0.3 + rnd() * 1.5, (rnd() - 0.5) * 0.9, (rnd() - 0.2) * 0.8], life: 0.35 + rnd() * 1.3 });
  }
  buildSword(swordGeo);
}

const dummy = new THREE.Object3D();
function update3D(t: number) {
  const rev = smooth(LOGO_IN, LOGO_IN + 0.9, t), settle = expo(t, LOGO_IN, 1.8);
  root.rotation.set((1 - settle) * -0.12 + 0.02 * Math.sin(t * 0.6 + 1), (1 - settle) * 0.6 + 0.03 * Math.sin(t * 0.8), 0);
  root.scale.setScalar(lerp(0.92, 1, settle));
  scene.environmentRotation.y = lerp(-1.4, 0.5, glide(t, LOGO_IN, 2.0)) + 0.05 * t;
  scene.environmentIntensity = 3.2 * rev;
  key.intensity = 3 * rev; rim.intensity = 5 * rev;
  const cut = t >= CUT, dt = Math.max(0, t - CUT), burst = 1 - Math.exp(-dt / 0.15);
  cutLight.intensity = 5 * decay(t, CUT, 0.8);
  const s = cut ? 0.1 * burst + 0.28 * dt : 0;
  const [U, L] = [halves[0]!, halves[1]!] as const;
  U.g.position.set(0.02 * burst, s, 0.05 * dt); U.g.rotation.set(-0.1 * dt, 0, 0.035 * dt);
  L.g.position.set(-0.015 * burst, -s * 0.96, 0.04 * dt); L.g.rotation.set(0.08 * dt, 0, -0.045 * dt);
  const heat = decay(t, CUT, 0.9);
  for (const h of halves) {
    h.mat.opacity = rev; h.cap.visible = cut; h.edge.opacity = 0.42 * rev;
    h.cap.color.setRGB(lerp(0.09, 1.6, heat), lerp(0.1, 1.6, heat), lerp(0.115, 1.7, heat));
  }
  root.updateMatrixWorld(true);
  for (const h of halves) h.plane.copy(h.local).applyMatrix4(h.g.matrixWorld);

  swordPose(t);
  swordMat.envMapRotation.y = lerp(0.2, 2.4, smooth(STRIKE, SLOW_END + 0.3, t));
  ringMat.color.setScalar(1 + 0.9 * decay(t, CUT, 0.25) + 0.15 * Math.sin(t * 9));
  dust.visible = t > CUT - 0.05; dust.material.uniforms.uTime!.value = t;

  shards.visible = sparks.visible = cut;
  if (!cut) return;
  const fling = 1.2 * (1 - Math.exp(-dt / 0.12)) + dt, spin = 0.3 * (1 - Math.exp(-dt / 0.12)) + 0.5 * dt;
  shardData.forEach((d, i) => {
    dummy.position.set(d.p[0]! + d.v[0]! * fling, d.p[1]! + d.v[1]! * fling, d.p[2]! + d.v[2]! * fling);
    dummy.rotation.set(d.r[0]! + d.w[0]! * spin, d.r[1]! + d.w[1]! * spin, d.r[2]! + d.w[2]! * spin);
    dummy.scale.set(d.sc[0]!, d.sc[1]!, d.sc[2]!); dummy.updateMatrix(); shards.setMatrixAt(i, dummy.matrix);
  });
  shards.instanceMatrix.needsUpdate = true;
  const sp = sparks.geometry.attributes.position!, sc = sparks.geometry.attributes.color!, go = 0.6 * (1 - Math.exp(-dt / 0.1)) + 0.6 * dt;
  sparkData.forEach((d, i) => {
    const k = Math.exp(-dt / d.life);
    sp.setXYZ(i, d.p[0]! + d.v[0]! * go, d.p[1]! + d.v[1]! * go - 0.15 * dt * dt, d.p[2]! + d.v[2]! * go);
    sc.setXYZ(i, k, k * 0.98, k * 0.95);
  });
  sp.needsUpdate = sc.needsUpdate = true;
}

const tmp = new THREE.Vector3();
const toScreen = (v: THREE.Vector3): [number, number] => { v.project(camera); return [(v.x + 1) * 960, (1 - v.y) * 540]; };
const onBlade = (x: number, y: number, z: number) => toScreen(blade3D.localToWorld(tmp.set(x, y, z)));
const lifeAlpha = (age: number, life: number) => { const k = age / life; return k < 0 || k > 1 ? 0 : smooth(0, 0.08, k) * (1 - k) * (1 - k); };
function shedAt(d: Dust, t: number) {
  const age = t - d.birth, go = age + 0.3 * (1 - Math.exp(-age / 0.2));
  return tmp.set(d.p[0]! + d.v[0]! * go, d.p[1]! + d.v[1]! * go, d.p[2]! + d.v[2]! * go);
}
function sparkle(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, ang: number) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 1.3);
  g.addColorStop(0, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, s * 1.3, 0, TAU); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(0, -s);
  ctx.quadraticCurveTo(0, 0, s, 0); ctx.quadraticCurveTo(0, 0, 0, s); ctx.quadraticCurveTo(0, 0, -s, 0); ctx.quadraticCurveTo(0, 0, 0, -s); ctx.fill();
  ctx.restore();
}
function crosshair(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
  ctx.moveTo(x - r * 2.1, y); ctx.lineTo(x - r * 0.4, y); ctx.moveTo(x + r * 0.4, y); ctx.lineTo(x + r * 2.1, y);
  ctx.moveTo(x, y - r * 2.1); ctx.lineTo(x, y - r * 0.4); ctx.moveTo(x, y + r * 0.4); ctx.lineTo(x, y + r * 2.1);
  ctx.stroke();
}

// A comet tail behind x: brightest at x, fading back along the length and out from the axis.
function trail(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, h: number, a: number) {
  ctx.save(); ctx.translate(x, y); ctx.scale(len, h);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, `rgba(228,234,255,${a})`); g.addColorStop(0.35, `rgba(228,234,255,${0.4 * a})`); g.addColorStop(1, 'rgba(228,234,255,0)');
  ctx.fillStyle = g; ctx.fillRect(-1, -1, 1, 2);
  ctx.scale(h / len, 1); ctx.fillRect(0, -1, 1, 2); ctx.restore();
}
function drawStrike(ctx: CanvasRenderingContext2D, t: number) {
  if (t < STRIKE || t > GONE + 0.1) return;
  const [tx, ty] = onBlade(TIP[0]!, TIP[1]!, TIP[2]!);
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const k = t < CUT ? 1 : decay(t, CUT, 0.35);
  if (k > 0.01) { ctx.fillStyle = `rgba(255,255,255,${0.9 * k})`; ctx.fillRect(-300, ty - 1, Math.min(tx, 2300) + 300, 2); }
  const smear = t < CUT ? 1 : decay(t, CUT, 0.06);
  if (smear > 0.01) { trail(ctx, tx, ty, 1500, 30, 0.4 * smear); trail(ctx, tx, ty, 1500, 2.5, 0.8 * smear); }
  if (t > SLOW_END) {
    const [px, py] = onBlade(TIP[0]!, 0.97, 0), len = Math.min(1500, 4080 * (t - SLOW_END));
    trail(ctx, px, py, len, 46, 0.3); trail(ctx, px, py, len, 3, 0.6);
  }
  const fw = 1920 * expo(t, CUT, 0.8), fo = decay(t, CUT, 0.9);
  if (fo > 0.01 && fw > 1) {
    ctx.save(); ctx.translate(960, 540); ctx.scale(fw * 0.55, 26);
    const fl = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    fl.addColorStop(0, `rgba(255,255,255,${0.35 * fo})`); fl.addColorStop(0.3, `rgba(184,188,194,${0.1 * fo})`); fl.addColorStop(1, 'rgba(184,188,194,0)');
    ctx.fillStyle = fl; ctx.beginPath(); ctx.arc(0, 0, 1, 0, TAU); ctx.fill(); ctx.restore();
    ctx.fillStyle = `rgba(255,255,255,${fo})`; ctx.fillRect(960 - fw / 2, 539, fw, 2);
  }
  ctx.restore();
}

function drawSwordMarks(ctx: CanvasRenderingContext2D, t: number) {
  if (t < CUT - 0.05) return;
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineWidth = 1; ctx.strokeStyle = CHROME_HI;
  for (const m of marks) {
    const a = lifeAlpha(t - m.birth, m.life); if (a <= 0) continue;
    const [x, y] = toScreen(shedAt(m, t)), h = m.s / 2;
    ctx.globalAlpha = a * 0.8; ctx.beginPath();
    if (m.kind === 0) ctx.rect(x - h, y - h, m.s, m.s);
    else { ctx.moveTo(x - h, y); ctx.lineTo(x + h, y); ctx.moveTo(x, y - h); ctx.lineTo(x, y + h); }
    ctx.stroke();
  }
  for (let i = 0; i < 26; i++) {
    const d = dustData[i]!, a = lifeAlpha(t - d.birth, d.life); if (a <= 0) continue;
    const [x, y] = toScreen(shedAt(d, t));
    ctx.globalAlpha = a; sparkle(ctx, x, y, d.size * 2.6 * (0.7 + 0.3 * Math.sin(t * 21 + d.seed)), 0);
  }
  const ov = smooth(CUT, CUT + 0.12, t) * (1 - smooth(SLOW_END - 0.12, SLOW_END + 0.04, t));
  if (ov > 0 && sword.visible) {
    const [ax, ay] = onBlade(TIP[0]!, 0.02, 0), [bx, by] = onBlade(TIP[0]!, 0.95, 0);
    const len = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / len, uy = (by - ay) / len;
    ctx.globalAlpha = 0.22 * ov;
    for (const [off, from, to] of ([[-36, -0.08, 0.5], [-22, 0.12, 0.42], [24, -0.02, 0.6], [40, 0.25, 0.75]] as const)) {
      const x0 = ax + ux * len * from - uy * off, y0 = ay + uy * len * from + ux * off;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + ux * len * (to - from), y0 + uy * len * (to - from)); ctx.stroke();
    }
    ctx.globalAlpha = 0.85 * ov;
    for (const [y, z] of ([[0.139, 0.016], [0.234, 0.022]] as const)) { const [x, yy] = onBlade(TIP[0]!, y, z); crosshair(ctx, x, yy, 8); }
    const along = lerp(0.03, 0.62, smooth(CUT + 0.04, SLOW_END - 0.1, t)), [gx, gy] = onBlade(TIP[0]! + 0.024, along, 0.012);
    ctx.globalAlpha = ov * (0.75 + 0.25 * Math.sin(t * 15)); sparkle(ctx, gx, gy, 15, t * 2);
  }
  const tipFlash = decay(t, CUT, 0.16);
  if (tipFlash > 0.02 && sword.visible) { const [x, y] = onBlade(TIP[0]!, 0.004, 0); ctx.globalAlpha = tipFlash; sparkle(ctx, x, y, 34 * tipFlash + 6, 0.3); }
  ctx.restore();
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const LEVEL_START = LEVELS.map((_, i) => LEVELS.slice(0, i).reduce((n, l) => n + l.length, 0));
function glyphPass(t: number, d: number, g: number) {
  sctx.clearRect(0, 0, cols, rows); sctx.drawImage(base, 0, 0, cols, rows);
  const img = sctx.getImageData(0, 0, cols, rows).data;
  gctx.clearRect(0, 0, cols, rows); if (renderer && t > LOGO_IN) gctx.drawImage(renderer.domElement, OX / W * cols, OY / H * rows, 1920 * S / W * cols, 1080 * S / H * rows);
  const cov = gctx.getImageData(0, 0, cols, rows).data;
  const lum = (i: number) => Math.max(0, (0.2126 * img[i]! + 0.7152 * img[i + 1]! + 0.0722 * img[i + 2]!) / 255 - 0.035);
  const tick = Math.floor(t * 12), tearTick = Math.floor(t * 9);
  o.fillStyle = VOID;
  for (let r = 0; r < rows; r++) {
    const band = Math.floor(r / 3), torn = hash2(band, tearTick) < 0.12 * g;
    const shift = torn ? Math.round((hash2(band, tearTick + 77) - 0.5) * 18) : 0;
    for (let c = 0; c < cols; c++) {
      if (hash2(Math.floor(c / 5) * 131 + Math.floor(r / 3), 9) * 0.65 + hash2(c, r) * 0.35 >= d) continue;
      const x = c * cw, y = r * ch;
      if (d < 1) o.fillRect(x, y, cw, ch);
      const sc = Math.min(cols - 2, Math.max(1, c - shift)), sr = Math.min(rows - 2, Math.max(1, r));
      const i = (sr * cols + sc) * 4;
      const edge = Math.abs(lum(i + 4) - lum(i - 4)) + Math.abs(lum(i + cols * 4) - lum(i - cols * 4));
      let v = Math.pow(lum(i), 0.55) * 4.5 + edge * 4 + (cov[i + 3]! > 120 ? 0.75 : 0) + (BAYER[(r & 3) * 4 + (c & 3)]! - 7.5) / 16;
      const lvl = Math.max(0, Math.min(4, Math.round(v)));
      if (!lvl) continue;
      const set = LEVELS[lvl]!, slow = lvl > 2 ? 1 : 3;
      const gi = LEVEL_START[lvl]! + Math.floor(hash2(c * 7 + r * 1931, Math.floor((tick + hash2(c, r) * 8) / slow)) * set.length);
      const color = torn && hash2(c, tick) < 0.07 ? 1 + (band % 3) : 0;
      o.globalAlpha = LEVEL_ALPHA[lvl]!;
      o.drawImage(atlas, gi * cw, color * ch, cw, ch, x, y, cw, ch);
    }
  }
  o.globalAlpha = 1;
}
function tears(t: number, g: number) {
  const tick = Math.floor(t * 11);
  for (let k = 0; k < 7; k++) {
    if (hash2(k, tick) > g * 0.55) continue;
    const y = Math.floor(hash2(k + 20, tick) * H), h = Math.max(2, Math.floor((0.006 + 0.04 * hash2(k + 40, tick)) * H));
    o.drawImage(base, 0, y, W, h, Math.round((hash2(k + 60, tick) - 0.5) * 0.06 * W * g), y, W, h);
  }
}

function snapshot() { snapCtx.globalCompositeOperation = 'copy'; snapCtx.drawImage(out, 0, 0); }
function invert() {
  o.globalCompositeOperation = 'difference'; o.fillStyle = '#fff'; o.fillRect(0, 0, W, H);
  // Multiplying the inverted frame by itself pushes the mid-greys toward ink, so it reads as a hard two-tone flash.
  snapshot(); o.globalCompositeOperation = 'multiply'; o.drawImage(snap, 0, 0);
  o.globalCompositeOperation = 'source-over';
}
function focusLines(seed: number) {
  o.save(); o.setTransform(S, 0, 0, S, OX, OY); o.fillStyle = VOID;
  for (let i = 0; i < 96; i++) {
    const a = hash2(i, 300 + seed) * TAU, c = Math.cos(a), s = Math.sin(a);
    const r0 = 430 + 380 * hash2(i, 310 + seed), w = 1 + 11 * Math.pow(hash2(i, 320 + seed), 2.2);
    o.globalAlpha = 0.45 + 0.55 * hash2(i, 330 + seed);
    o.beginPath(); o.moveTo(960 + c * r0, 540 + s * r0 * 0.62);
    o.lineTo(960 + c * Math.max(1600, Math.hypot(W, H) / (2 * S)) - s * w, 540 + s * Math.max(1600, Math.hypot(W, H) / (2 * S)) + c * w); o.lineTo(960 + c * Math.max(1600, Math.hypot(W, H) / (2 * S)) + s * w, 540 + s * Math.max(1600, Math.hypot(W, H) / (2 * S)) - c * w); o.fill();
  }
  o.restore();
}
function rgbSplit(dx: number) {
  if (dx < 1) return;
  snapshot();
  o.globalCompositeOperation = 'source-over'; o.fillStyle = '#000'; o.fillRect(0, 0, W, H);
  for (const [col, x] of ([['#ff0000', dx], ['#00ffff', -dx]] as const)) {
    chanCtx.globalCompositeOperation = 'copy'; chanCtx.drawImage(snap, 0, 0);
    chanCtx.globalCompositeOperation = 'multiply'; chanCtx.fillStyle = col; chanCtx.fillRect(0, 0, W, H);
    o.globalCompositeOperation = 'lighter'; o.drawImage(chan, x, 0);
  }
  o.globalCompositeOperation = 'source-over';
}
function slices(t: number, amt: number, seed: number) {
  if (amt <= 0.02) return;
  snapshot();
  const tick = Math.floor(t * 60);
  for (let k = 0; k < 12; k++) {
    if (hash2(k + seed, tick) > amt) continue;
    const y = Math.floor(hash2(k + 20 + seed, tick) * H), h = Math.max(2, Math.floor((0.004 + 0.06 * hash2(k + 40 + seed, tick)) * H));
    o.drawImage(snap, 0, y, W, h, Math.round((hash2(k + 60 + seed, tick) - 0.5) * 0.14 * W * amt), y, W, h);
  }
}
function impact(t: number) {
  const k = t - CUT;
  if (k < 0 || k > IMPACT_TAIL) return;
  const phase = k < IMPACT[0]! ? 0 : k < IMPACT[1]! ? 1 : k < IMPACT[2]! ? 2 : 3;
  const e = phase < 3 ? 1 : Math.exp(-(k - IMPACT[2]!) / 0.07);
  if (phase === 1) glyphPass(t, 0.75, 1);
  if (phase === 2) glyphPass(t, 0.45, 1);
  if (phase === 3 && e > 0.15) glyphPass(t, 0.3 * e, e);
  if (phase === 0 || phase === 2) { invert(); focusLines(phase); }
  rgbSplit(Math.round((phase === 1 ? 16 : 9) * S * e));
  slices(t, 0.85 * e, phase * 13);
}

const WORD = 'ORION', WS = 150, TRACK = 24, BASE_Y = 538, SUBLINE = 'STUDIO', SUB_S = 28, SUB_SP = 21, TAG = 'Ready when you are.', TAG_S = 20;
function drawTitle(t: number, a: number) {
  if (t < TITLE - 0.3 || a <= 0) return;
  o.save(); o.setTransform(S, 0, 0, S, OX, OY);
  o.save(); o.globalAlpha = a * smooth(TITLE - 0.3, TITLE + 0.4, t); o.translate(960, BASE_Y + 10); o.scale(560, 190);
  const bed = o.createRadialGradient(0, 0, 0, 0, 0, 1);
  bed.addColorStop(0, 'rgba(6,7,10,.88)'); bed.addColorStop(1, 'rgba(6,7,10,0)');
  o.fillStyle = bed; o.beginPath(); o.arc(0, 0, 1, 0, TAU); o.fill(); o.restore();

  o.font = `700 ${WS}px system-ui, sans-serif`; o.textAlign = 'center'; o.textBaseline = 'alphabetic';
  const widths = [...WORD].map(c => o.measureText(c).width);
  let x = 960 - (widths.reduce((p, q) => p + q, 0) + TRACK * (WORD.length - 1)) / 2, oc: [number, number] | null = null;
  ([...WORD] as const).forEach((c, i) => {
    const slot = x + widths[i]! / 2; x += widths[i]! + TRACK;
    if (i === 0) oc = [slot, BASE_Y - WS * 0.36];
    const lock = TITLE + 0.12 + i * 0.085, glyph = decodeChar(c, t, lock, 0.3, 40 + i);
    if (!glyph) return;
    const rise = (1 - expo(t, lock - 0.3, 0.4)) * 18, split = 10 * decay(t, lock, 0.08);
    if (split > 0.3) { o.globalAlpha = a * 0.55; o.fillStyle = MUTED; o.fillText(glyph, slot + split, BASE_Y + rise); }
    o.globalAlpha = a; o.fillStyle = t >= lock ? INK : MUTED; o.fillText(glyph, slot, BASE_Y + rise);
  });
  const oLock = TITLE + 0.17;
  if (t >= oLock) { o.globalAlpha = a; sparkle(o, oc![0]!, oc![1]!, 18 * Math.max(0, pop(t, oLock)) * (1 + 0.08 * Math.sin(t * 7)), t * 25 * Math.PI / 180); }

  o.font = `500 ${SUB_S}px "JetBrains Mono"`;
  const cell = SUB_S * 0.6, subW = SUBLINE.length * cell + (SUBLINE.length - 1) * SUB_SP, subX = 960 - subW / 2, subY = BASE_Y + 56;
  ([...SUBLINE] as const).forEach((c, i) => {
    const lock = TITLE + 0.5 + i * 0.045, glyph = decodeChar(c, t, lock, 0.22, 90 + i);
    if (!glyph) return;
    o.globalAlpha = a; o.fillStyle = t >= lock ? CHROME : FAINT; o.fillText(glyph, subX + i * (cell + SUB_SP) + cell / 2, subY);
  });
  const rule = expo(t, TITLE + 0.75, 0.7) * 120;
  if (rule > 0) { o.globalAlpha = a * 0.6; o.fillStyle = CHROME; o.fillRect(subX - 28 - rule, subY - 11, rule, 1); o.fillRect(subX + subW + 28, subY - 11, rule, 1); }

  const tagAt = TITLE + 1.05, shown = Math.min(TAG.length, typed(t, tagAt, 0.04));
  const tagX = 960 - TAG.length * TAG_S * 0.6 / 2, tagY = BASE_Y + 112;
  o.font = `400 ${TAG_S}px "JetBrains Mono"`; o.textAlign = 'left';
  o.globalAlpha = a; o.fillStyle = MUTED; o.fillText(TAG.slice(0, shown), tagX, tagY);
  const blink = t < tagAt || (t * 2.4) % 1 < 0.55 ? 1 : 0;
  o.globalAlpha = a * blink * smooth(TITLE + 0.9, TITLE + 1.0, t); o.fillStyle = RED;
  o.fillRect(tagX + shown * TAG_S * 0.6 + 4, tagY - 17, 11, 21);
  o.restore();
}


let lastRenderedTime: number | null = null;
function render(t: number) {
  lastRenderedTime = t;
  const later = mode === 'later';
  b.setTransform(1, 0, 0, 1, 0, 0); b.globalAlpha = 1; b.globalCompositeOperation = 'source-over';
  b.fillStyle = '#000'; b.fillRect(0, 0, W, H);
  b.globalAlpha = later ? smooth(LATER_FROM, LATER_FROM + 0.3, t) : smooth(0, 0.6, t); b.drawImage(sky, 0, 0); b.globalAlpha = 1;
  const shake = 9 * decay(t, CUT, 0.12), f = Math.floor(t * 60);
  const sx = (hash2(f, 3) - 0.5) * shake, sy = (hash2(f, 4) - 0.5) * shake;
  b.setTransform(S, 0, 0, S, OX + sx * S, OY + sy * S);
  drawChart(b, t, later);
  if (renderer && t > LOGO_IN - 0.05) {
    update3D(t); renderer.clear(); renderer.render(scene, camera); renderer.render(swordScene, camera);
    b.setTransform(1, 0, 0, 1, sx * S, sy * S); b.drawImage(renderer.domElement, OX, OY); b.setTransform(S, 0, 0, S, OX + sx * S, OY + sy * S);
    drawSwordMarks(b, t);
    drawStrike(b, t);
  }
  const bl = blade(t);
  if (bl) drawBlade(b, bl.x, bl.y, bl.len, bl.a);
  b.setTransform(1, 0, 0, 1, 0, 0);
  if (t >= CUT + IMPACT[2]!) { b.globalCompositeOperation = 'lighter'; b.fillStyle = `rgba(255,255,255,${0.22 * decay(t, CUT + IMPACT[2]!, 0.07)})`; b.fillRect(0, 0, W, H); b.globalCompositeOperation = 'source-over'; }

  o.setTransform(1, 0, 0, 1, 0, 0); o.globalAlpha = 1; o.globalCompositeOperation = 'source-over';
  const d = smooth(DITHER_A, DITHER_B, t);
  const g = smooth(SLOW_END - 0.15, DITHER_A + 0.3, t) * (1 - 0.65 * smooth(DITHER_B, DITHER_B + 0.6, t));
  if (d < 1) { o.drawImage(base, 0, 0); if (g > 0) tears(t, g); } else { o.fillStyle = VOID; o.fillRect(0, 0, W, H); }
  if (d > 0) glyphPass(t, d, g);
  impact(t);
  if (!later) drawTitle(t, 1);
  o.setTransform(1, 0, 0, 1, 0, 0);
  o.globalCompositeOperation = 'screen'; o.globalAlpha = 0.05;
  const tile = Math.floor(t * 24) % 3, ox = Math.floor(hash2(Math.floor(t * 24), 1) * 192), oy = Math.floor(hash2(Math.floor(t * 24), 2) * 192);
  o.save(); o.translate(-ox, -oy); o.fillStyle = grainPatterns[tile]!; o.fillRect(0, 0, W + 192, H + 192); o.restore();
  o.globalCompositeOperation = 'source-over';
  o.globalAlpha = 1;
}


const disposed = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>();
function disposeObject(object: THREE.Object3D) {
  const dispose = (value: THREE.BufferGeometry | THREE.Material | THREE.Texture) => {
    if (disposed.has(value)) return;
    disposed.add(value); value.dispose();
  };
  object.traverse(node => {
    if (!(node instanceof THREE.Mesh || node instanceof THREE.Points || node instanceof THREE.Line)) return;
    dispose(node.geometry);
    for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
      for (const value of Object.values(mat)) if (value instanceof THREE.Texture) dispose(value);
      dispose(mat);
    }
  });
  if (object instanceof THREE.Scene && object.environment) dispose(object.environment);
}
const manager = new THREE.LoadingManager();
const draco = new DRACOLoader(manager).setDecoderPath(`${import.meta.env.BASE_URL}draco/gltf/`).setDecoderConfig({ type: 'wasm' });
const decoderReady = prepareDecoder(draco, manager, lifetime);
const loader = new GLTFLoader(manager).setDRACOLoader(draco);
const abort = new AbortController();
async function load(url: string) {
  const [response] = await Promise.all([fetch(url, { signal: abort.signal }), decoderReady]);
  if (!response.ok) throw new Error(`Boot model: ${response.status}`);
  const buffer = await response.arrayBuffer();
  if (lifetime.disposed) throw new Error('Boot disposed');
  const gltf = await loader.parseAsync(buffer, '');
  if (lifetime.disposed) { disposeObject(gltf.scene); throw new Error('Boot disposed'); }
  lifetime.add(() => disposeObject(gltf.scene));
  return gltf;
}
const modelLoadAt = performance.now();
const models = Promise.all([load(logoUrl), load(swordUrl)]).then(async ([logo, blade]) => {
  performance.measure('boot.model-load', { start: modelLoadAt });
  await fontsReady;
  if (lifetime.disposed) return;
  const parts: Part[] = [];
  logo.scene.traverse(node => {
    if (node instanceof THREE.Mesh) parts.push({ name: node.name, geometry: node.geometry, t: node.position.toArray(), r: node.quaternion.toArray(), s: node.scale.toArray() });
  });
  const mesh = blade.scene.getObjectByProperty('type', 'Mesh');
  if (!(mesh instanceof THREE.Mesh) || !parts.length) throw new Error('Boot models contain no mesh');
  resize(); build3D(parts, mesh.geometry);
});
let resizeTimer: ReturnType<typeof setTimeout> | undefined;
const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { try { resize(); if (lastRenderedTime !== null) render(lastRenderedTime); } catch (error) { onFailure(error); } }, 120); };
window.addEventListener('resize', onResize);
lifetime.add(() => {
  clearTimeout(resizeTimer); window.removeEventListener('resize', onResize);
  abort.abort(); disposeObject(scene); disposeObject(swordScene);
  renderer?.dispose(); renderer?.forceContextLoss();
  for (const canvas of ([base, sky, small, smallGL, atlas, snap, chan, ...grainTiles] as const)) canvas.width = canvas.height = 0;
});
return { models, render };
}
