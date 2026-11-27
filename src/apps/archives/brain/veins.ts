import { drawWetFibres } from "./wetFibre";

/**
 * "Veins" rendering for the Brain graph. Neurons are the concept, not the
 * costume (owner, 2026-11-07: "everything on this should be intentional and
 * have a purpose"). Every mark carries data:
 * - a vein is one translucent string per real link, with rounded shading and dew;
 * - a note is soft light at that meeting point, brighter with more links;
 *   nothing is drawn that doesn't connect to something;
 * - a signal is a faint pulse in the user's highlight colour travelling a
 *   real link, sometimes passing on to the next note.
 * The caller owns moving note targets; strings sway without detaching.
 * Pure model + drawing: the caller owns layout, camera and input.
 */

const TAU = Math.PI * 2;

/** Deterministic 0..1 from two integers (stable shapes per link). */
export function seeded(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

// ── Network: firing and signals ───────────────────────────────────────────

export type Pulse = { e: number; dir: 1 | -1; u: number; speed: number };

export type Network = {
  n: number;
  key: string;
  /** ia, ib per link. */
  ends: Int32Array;
  /** Link indices per note. */
  adj: number[][];
  /** 0..1 flash per note; decays after it fires. */
  fire: Float32Array;
  /** Seconds until the note can fire again. */
  rest: Float32Array;
  /** Time of the next spontaneous firing per note. */
  next: Float32Array;
  pulses: Pulse[];
};

export const MAX_PULSES = 10;
export const REFRACTORY = 1.4;

function edgeKey(n: number, edges: ReadonlyArray<readonly [number, number]>): string {
  let h = 0;
  for (const [a, b] of edges) h = (Math.imul(h, 31) + a * 7919 + b) | 0;
  return `${n}:${edges.length}:${h}`;
}

/** Rebuilds the network only when notes or links change, so firing never resets mid-flow. */
export function ensureNetwork(
  net: Network | null,
  n: number,
  edges: ReadonlyArray<readonly [number, number]>,
  rnd: () => number = Math.random,
): Network {
  const key = edgeKey(n, edges);
  if (net && net.key === key) return net;
  const ends = new Int32Array(edges.length * 2);
  const adj: number[][] = Array.from({ length: n }, () => []);
  edges.forEach(([a, b], e) => {
    ends[e * 2] = a;
    ends[e * 2 + 1] = b;
    adj[a]?.push(e);
    adj[b]?.push(e);
  });
  return {
    n,
    key,
    ends,
    adj,
    fire: new Float32Array(n),
    rest: new Float32Array(n),
    next: Float32Array.from({ length: n }, () => 2 + rnd() * 30),
    pulses: [],
  };
}

/** Fires a note: it glows and sends signals down some of its links. */
export function fireCell(
  net: Network,
  i: number,
  opts: { from?: number; force?: boolean; rnd?: () => number } = {},
): boolean {
  const rnd = opts.rnd ?? Math.random;
  if (!opts.force && net.rest[i]! > 0) return false;
  net.fire[i] = 1;
  net.rest[i] = REFRACTORY;
  for (const e of net.adj[i] ?? []) {
    if (e === opts.from) continue;
    if (net.pulses.length >= MAX_PULSES) break;
    if (rnd() > 0.4) continue;
    net.pulses.push({ e, dir: net.ends[e * 2] === i ? 1 : -1, u: 0, speed: 0.22 + rnd() * 0.18 });
  }
  return true;
}

/** Advances glows and signals; an arriving signal may fire the next note. */
export function stepNetwork(
  net: Network,
  t: number,
  dt: number,
  opts: { spontaneous?: boolean; rnd?: () => number } = {},
): void {
  const rnd = opts.rnd ?? Math.random;
  const decay = Math.exp(-dt * 1.6);
  for (let i = 0; i < net.n; i++) {
    net.fire[i] = net.fire[i]! * decay;
    net.rest[i] = Math.max(0, net.rest[i]! - dt);
    if (opts.spontaneous !== false && t >= net.next[i]!) {
      net.next[i] = t + 22 + rnd() * 40;
      if (net.adj[i]!.length > 0) fireCell(net, i, { rnd });
    }
  }
  const live: Pulse[] = [];
  const arrived: Pulse[] = [];
  for (const p of net.pulses) {
    p.u += p.speed * dt;
    (p.u >= 1 ? arrived : live).push(p);
  }
  net.pulses = live;
  for (const p of arrived) {
    const target = p.dir === 1 ? net.ends[p.e * 2 + 1]! : net.ends[p.e * 2]!;
    net.fire[target] = Math.max(net.fire[target]!, 0.35);
    if (rnd() < 0.25) fireCell(net, target, { from: p.e, rnd });
  }
}

// ── Drawing ───────────────────────────────────────────────────────────────

export type VeinNode = {
  i: number;
  /** Junction light size, px (grows with link count). */
  root: number;
  alpha: number;
  /** 0..1: selected or hovered, shown as highlight-coloured light. */
  focus: number;
};
export type Vein = { e: number; alpha: number };

export type VeinFrame = {
  ctx: CanvasRenderingContext2D;
  t: number;
  /** [sx, sy, persp] per note index. */
  proj: Float32Array;
  net: Network;
  nodes: VeinNode[];
  veins: Vein[];
  /** "r, g, b" of the ink (veins, notes) and the highlight (signals, focus). */
  ink: string;
  nodeInk?: string;
  accent: string;
  /** Secondary theme ink shades the fibre independently of the activity accent. */
  cool?: string;
  /** Material detail grows with the camera without changing its geometry or behaviour. */
  zoom?: number;
  /** Additive light on dark grounds; plain alpha on light ones. */
  additive: boolean;
  /** "r, g, b" of the ground: a dark field under the network on dark themes. */
  paper: string;
  fieldRadius: number;
  cx: number;
  cy: number;
  /** 1 = normal sway; lower for reduced motion. */
  sway: number;
};

/** A link's curve: a gentle arc with its own slow sway; ends pinned to the notes. */
function veinCurve(f: VeinFrame, e: number) {
  const ia = f.net.ends[e * 2]!;
  const ib = f.net.ends[e * 2 + 1]!;
  const ax = f.proj[ia * 3]!;
  const ay = f.proj[ia * 3 + 1]!;
  const bx = f.proj[ib * 3]!;
  const by = f.proj[ib * 3 + 1]!;
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const s = seeded(ia * 31 + 7, ib * 17 + 3);
  const bend = (s - 0.5) * 0.36 * len + Math.sin(f.t * (0.2 + s * 0.25) + s * TAU) * len * 0.025 * f.sway;
  const qx = (ax + bx) / 2 + nx * bend;
  const qy = (ay + by) / 2 + ny * bend;
  const at = (u: number): [number, number] => {
    const v = 1 - u;
    return [v * v * ax + 2 * v * u * qx + u * u * bx, v * v * ay + 2 * v * u * qy + u * u * by];
  };
  return { ia, ib, ax, ay, qx, qy, bx, by, len, at };
}

export function drawVeins(f: VeinFrame): void {
  const { ctx, proj, ink, accent, net } = f;
  const tissue = (a: number) => `rgba(${ink}, ${a})`;
  const signal = (a: number) => `rgba(${accent}, ${a})`;
  const light = f.additive ? 1 : 0.8;
  const fibre = (a: number) => `rgba(${f.additive ? f.cool ?? ink : ink}, ${a})`;
  const materialScale = Math.max(0.65, Math.min(1.6, Math.pow(f.zoom ?? 1, 0.2)));
  const roots = new Float32Array(net.n);
  for (const node of f.nodes) roots[node.i] = node.root;

  ctx.save();
  if (f.fieldRadius > 0) {
    const field = ctx.createRadialGradient(f.cx, f.cy, 0, f.cx, f.cy, f.fieldRadius);
    field.addColorStop(0, `rgba(${f.paper}, 0.86)`);
    field.addColorStop(0.62, `rgba(${f.paper}, 0.62)`);
    field.addColorStop(1, `rgba(${f.paper}, 0)`);
    ctx.fillStyle = field;
    ctx.fillRect(f.cx - f.fieldRadius, f.cy - f.fieldRadius, f.fieldRadius * 2, f.fieldRadius * 2);
  }
  ctx.globalCompositeOperation = f.additive ? "lighter" : "source-over";

  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (!drawWetFibres(f, veinCurve, seeded)) for (const v of f.veins) {
    const c = veinCurve(f, v.e);
    if (c.len < 3) continue;
    const margin = Math.max(roots[c.ia]!, roots[c.ib]!) * 4 + 12;
    if (Math.max(c.ax, c.bx, c.qx) < -margin || Math.min(c.ax, c.bx, c.qx) > f.cx * 2 + margin
      || Math.max(c.ay, c.by, c.qy) < -margin || Math.min(c.ay, c.by, c.qy) > f.cy * 2 + margin) continue;
    const seed = seeded(c.ia * 19, c.ib * 43);
    const alpha = Math.min(1.25, v.alpha) * light * 0.76;
    const depth = Math.max(0.35, Math.min(1.5, (proj[c.ia * 3 + 2]! + proj[c.ib * 3 + 2]!) / 2));
    const steps = Math.max(16, Math.min(materialScale > 1.25 ? 72 : 32, Math.ceil(c.len / 5)));
    const samples = new Float32Array((steps + 1) * 5);
    for (let j = 0; j <= steps; j++) {
      const u = 0.5 - 0.5 * Math.cos(Math.PI * j / steps);
      const [x, y] = c.at(u);
      const tx = (1 - u) * (c.qx - c.ax) + u * (c.bx - c.qx);
      const ty = (1 - u) * (c.qy - c.ay) + u * (c.by - c.qy);
      const length = Math.hypot(tx, ty) || 1;
      const core = (0.7 + seed * 0.55) * (0.65 + depth * 0.35) * materialScale;
      const taper = roots[c.ia]! / Math.pow(1 + u * c.len / (18 * materialScale), 1.8)
        + roots[c.ib]! / Math.pow(1 + (1 - u) * c.len / (18 * materialScale), 1.8);
      const radius = core * (0.92 + 0.09 * Math.sin(u * TAU * (5 + seed * 5) + seed * TAU) + 0.04 * Math.sin(u * TAU * 13 + seed * 5)) + taper * 0.75;
      samples.set([x, y, -ty / length, tx / length, radius], j * 5);
    }

    const strip = (lo: number, hi: number) => {
      ctx.beginPath();
      for (let side = 0; side < 2; side++) {
        const offset = side === 0 ? lo : hi;
        for (let j = 0; j <= steps; j++) {
          const k = (side === 0 ? j : steps - j) * 5;
          const x = samples[k]! + samples[k + 2]! * samples[k + 4]! * offset;
          const y = samples[k + 1]! + samples[k + 3]! * samples[k + 4]! * offset;
          if (j === 0 && side === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
      ctx.closePath();
    };
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = fibre(0.38 * alpha);
    strip(-1, 1);
    ctx.fill();

    // Cross-section lighting stays inside a single silhouette, giving the fibre volume.
    const bands = materialScale > 1.25 ? [-1, -0.62, -0.12, 0.4, 0.78, 1] : [-1, -0.35, 0.55, 1];
    ctx.globalCompositeOperation = f.additive ? "lighter" : "source-over";
    for (let band = 0; band < bands.length - 1; band++) {
      const lo = bands[band]!;
      const hi = bands[band + 1]!;
      const offset = (lo + hi) / 2;
      const z = Math.sqrt(1 - offset * offset);
      const sheen = ctx.createLinearGradient(c.ax, c.ay, c.bx, c.by);
      for (const u of [0, 0.5, 1]) {
        const k = Math.round(u * steps) * 5;
        const facing = (-0.55 * samples[k + 2]! - 0.83 * samples[k + 3]!) * offset;
        const diffuse = Math.max(0, facing * 0.7 + z * 0.5);
        const specular = Math.pow(Math.max(0, facing * 0.4 + z * 0.85), 18);
        sheen.addColorStop(u, tissue((0.07 + diffuse * 0.25 + specular * 0.55) * alpha));
      }
      ctx.fillStyle = sheen;
      strip(lo, hi);
      ctx.fill();
    }

    ctx.beginPath();
    for (const end of [0, 1]) {
      const root = roots[end === 0 ? c.ia : c.ib]!;
      for (let j = 0; j < 3; j++) {
        const distance = root * (1.1 + j * 1.65);
        const u = Math.min(0.4, distance / c.len);
        const k = Math.round(Math.acos(1 - (end === 0 ? u : 1 - u) * 2) / Math.PI * steps) * 5;
        const width = samples[k + 4]!;
        if (width < 1.3) continue;
        const offset = (seeded(v.e * 7 + end, j) - 0.5) * width;
        const x = samples[k]! + samples[k + 2]! * offset;
        const y = samples[k + 1]! + samples[k + 3]! * offset;
        const radius = Math.min(1.2 * materialScale, width * 0.26);
        const angle = Math.atan2(samples[k + 3]!, samples[k + 2]!);
        ctx.moveTo(x + radius * Math.cos(angle), y + radius * Math.sin(angle));
        ctx.ellipse(x, y, radius, radius * 0.65, angle, 0, TAU);
      }
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = `rgba(${f.paper}, ${0.7 * alpha})`;
    ctx.fill();
    ctx.globalCompositeOperation = f.additive ? "lighter" : "source-over";
    ctx.strokeStyle = tissue(0.38 * alpha);
    ctx.lineWidth = 0.3;
    ctx.stroke();

    ctx.strokeStyle = tissue(0.42 * alpha);
    ctx.lineWidth = 0.32 * materialScale;
    ctx.beginPath();
    for (let j = 0; j <= steps; j++) {
      const k = j * 5;
      const side = -0.55 * samples[k + 2]! - 0.83 * samples[k + 3]!;
      const offset = samples[k + 4]! * Math.tanh(side * 4) * 0.72;
      const x = samples[k]! + samples[k + 2]! * offset;
      const y = samples[k + 1]! + samples[k + 3]! * offset;
      if (j === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    const grains = Math.min(24, Math.floor(300 / Math.max(1, f.veins.length)), Math.floor(c.len / 8));
    ctx.beginPath();
    for (let j = 0; j < grains; j++) {
      const u = seeded(v.e * 53 + 3, j * 17 + 1);
      const k = Math.round(Math.acos(1 - u * 2) / Math.PI * steps) * 5;
      const [cx, cy] = c.at(u);
      const offset = (seeded(v.e + 19, j + 2) - 0.5) * samples[k + 4]! * 1.35;
      const x = cx + samples[k + 2]! * offset;
      const y = cy + samples[k + 3]! * offset;
      const radius = 0.15 + seeded(v.e + 7, j + 81) * Math.min(0.65 * materialScale, samples[k + 4]! * 0.3);
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, TAU);
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = `rgba(${f.paper}, ${0.45 * alpha})`;
    ctx.fill();
    ctx.globalCompositeOperation = f.additive ? "lighter" : "source-over";
    ctx.strokeStyle = tissue(0.3 * alpha);
    ctx.lineWidth = 0.25;
    ctx.stroke();

    const highlights = Math.min(14, Math.floor(240 / Math.max(1, f.veins.length)), Math.floor(c.len / 20));
    for (let j = 0; j < highlights; j++) {
      const u = 0.035 + seeded(v.e * 59 + 31, j * 17 + 1) * 0.93;
      const [x, y] = c.at(u);
      const shimmer = 0.85 + 0.15 * Math.sin(f.t * 0.65 * f.sway + seed * TAU + j * 2);
      const radius = (0.35 + Math.pow(seeded(v.e + 7, j), 3) * 3.4) * (0.65 + depth * 0.35) * materialScale;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = `rgba(${f.paper}, ${0.85 * alpha})`;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, TAU);
      ctx.fill();
      ctx.globalCompositeOperation = f.additive ? "lighter" : "source-over";
      const bead = ctx.createRadialGradient(x - radius * 0.35, y - radius * 0.4, 0, x, y, radius);
      bead.addColorStop(0, tissue(0.9 * alpha * shimmer));
      bead.addColorStop(0.18, tissue(0.8 * alpha * shimmer));
      bead.addColorStop(0.45, fibre(0.1 * alpha));
      bead.addColorStop(0.78, fibre(0.22 * alpha));
      bead.addColorStop(1, tissue(0.5 * alpha));
      ctx.fillStyle = bead;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, TAU);
      ctx.fill();
    }
  }

  // One crisp hairline follows the exact centre of each translucent body.
  // Fixed screen width and plain alpha keep it sharp at every camera zoom.
  ctx.globalCompositeOperation = "source-over";
  ctx.lineWidth = 0.5;
  for (const v of f.veins) {
    const c = veinCurve(f, v.e);
    if (c.len < 3) continue;
    const margin = Math.max(roots[c.ia]!, roots[c.ib]!) * 4 + 12;
    if (Math.max(c.ax, c.bx, c.qx) < -margin || Math.min(c.ax, c.bx, c.qx) > f.cx * 2 + margin
      || Math.max(c.ay, c.by, c.qy) < -margin || Math.min(c.ay, c.by, c.qy) > f.cy * 2 + margin) continue;
    ctx.strokeStyle = tissue(Math.min(0.9, v.alpha * 0.8) * light);
    ctx.beginPath();
    ctx.moveTo(c.ax, c.ay);
    ctx.quadraticCurveTo(c.qx, c.qy, c.bx, c.by);
    ctx.stroke();
  }

  ctx.globalCompositeOperation = f.additive ? "lighter" : "source-over";

  // ── Signals: faint highlight pulses travelling real links ───────────
  ctx.lineCap = "round";
  for (const p of net.pulses) {
    const c = veinCurve(f, p.e);
    const pos = (u: number) => c.at(p.dir === 1 ? u : 1 - u);
    const TAIL = 10;
    ctx.lineWidth = 1;
    for (let j = 0; j < TAIL; j++) {
      const u1 = p.u - j * 0.022;
      if (u1 <= 0) break;
      const [x0, y0] = pos(Math.max(0, u1 - 0.022));
      const [x1, y1] = pos(u1);
      ctx.strokeStyle = signal(0.32 * (1 - j / TAIL));
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    const [hx, hy] = pos(p.u);
    const glow = ctx.createRadialGradient(hx, hy, 0, hx, hy, 6);
    glow.addColorStop(0, signal(0.25));
    glow.addColorStop(1, signal(0));
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(hx, hy, 6, 0, TAU);
    ctx.fill();
  }

  const note = (a: number) => `rgba(${f.nodeInk ?? ink}, ${a})`;
  // ── Notes: soft light where the veins meet; no hard shapes ──────────
  for (const node of f.nodes) {
    const x = proj[node.i * 3]!;
    const y = proj[node.i * 3 + 1]!;
    // Each note's light breathes slowly on its own rhythm.
    const r = Math.max(2.5, node.root * 3) * (1 + 0.14 * f.sway * Math.sin(f.t * (0.35 + seeded(node.i, 9) * 0.4) + seeded(node.i, 11) * TAU));
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, note(Math.min(1, 0.85 * node.alpha * light)));
    g.addColorStop(0.3, note(0.35 * node.alpha * light));
    g.addColorStop(1, note(0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    // Highlight light: firing (faint) or focus (hover/selection).
    const lit = Math.max(net.fire[node.i]! * 0.3, node.focus * 0.45);
    if (lit > 0.01) {
      const lr = r * 2.2;
      const a = ctx.createRadialGradient(x, y, 0, x, y, lr);
      a.addColorStop(0, signal(lit));
      a.addColorStop(1, signal(0));
      ctx.fillStyle = a;
      ctx.beginPath();
      ctx.arc(x, y, lr, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}
