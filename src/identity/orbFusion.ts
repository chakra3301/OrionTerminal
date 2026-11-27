import type { OrbCanvas } from "@/shell/dock/orbCanvas";
import { stepParticle } from "@/shell/dock/orbModel";
import { drawSurfaceLayer, particleSurface, type ParticleSurface } from "./particleSurface";

export type OrbAttachment = { identity: string; accent: string };
type Pose = { x: number; y: number; diameter: number; amount: number };
type FusionNode = OrbAttachment & {
  from: Pose; to: Pose; pose: Pose; surface: ParticleSurface;
};
export type OrbFusion = { nodes: FusionNode[]; started: number; settled: boolean };
export const FUSION_DURATION = 240;
export const FUSION_SIZE = 224;
const TAU = Math.PI * 2;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function attachmentLayout(count: number) {
  const diameter = Math.min(36 / FUSION_SIZE, TAU * .35 / Math.max(1, count) * .68);
  return Array.from({ length: count }, (_, i) => ({
    x: Math.sin(i * TAU / count) * .35,
    y: -Math.cos(i * TAU / count) * .35,
    diameter, amount: 1,
  }));
}

// Matches the controls' cubic-bezier(.23, 1, .32, 1), including interrupted changes.
function morphEase(progress: number) {
  const p = clamp(progress);
  let t = p;
  for (let i = 0; i < 6; i++) {
    const s = 1 - t;
    const x = 3 * s * s * t * .23 + 3 * s * t * t * .32 + t * t * t;
    const dx = 3 * s * s * .23 + 6 * s * t * (.32 - .23) + 3 * t * t * (1 - .32);
    t = clamp(t - (x - p) / Math.max(.001, dx));
  }
  return 1 - (1 - t) ** 3;
}

export function sampleFusion(fusion: OrbFusion, now: number, reduced = false) {
  const progress = reduced ? 1 : clamp((now - fusion.started) / FUSION_DURATION);
  const t = morphEase(progress);
  for (const node of fusion.nodes) {
    for (const key of ["x", "y", "diameter", "amount"] as const) node.pose[key] = progress === 1 ? node.to[key] : mix(node.from[key], node.to[key], t);
  }
  fusion.settled = progress === 1;
  if (fusion.settled) fusion.nodes = fusion.nodes.filter((node) => node.to.amount > 0);
}

export function reconcileFusion(fusion: OrbFusion, attachments: readonly OrbAttachment[], now: number, reduced: boolean) {
  sampleFusion(fusion, now, reduced);
  const previous = new Map(fusion.nodes.map((node) => [node.identity, node]));
  const layout = attachmentLayout(attachments.length);
  const next = attachments.map((attachment, i) => {
    const to = layout[i]!;
    const old = previous.get(attachment.identity);
    previous.delete(attachment.identity);
    const from = old ? { ...old.pose } : { ...to, x: to.x * .65, y: to.y * .65, amount: 0 };
    return { ...attachment, from, to, pose: { ...from }, surface: old?.surface ?? particleSurface(attachment.identity, 36) };
  });
  for (const old of previous.values()) next.push({ ...old, from: { ...old.pose }, to: { ...old.pose, amount: 0 } });
  fusion.nodes = next; fusion.started = now; fusion.settled = false;
  if (reduced) sampleFusion(fusion, now, true);
}

const smoothMax = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * .25;
};

function profile(position: number, distance: number, radius: number) {
  const root = .28 * Math.exp(-(((position - .48) / .22) ** 2));
  const bud = Math.sqrt(Math.max(0, radius * radius - (position - distance) ** 2));
  const neck = .105 * clamp((distance + radius - position) / radius);
  return smoothMax(smoothMax(root, neck, .035), bud, .035);
}

export function prepareFusion(o: OrbCanvas, time: number) {
  if (!o.fusion) return;
  const { P, R, q, m: mouse } = o;
  const velocity = mouse && o.last ? { x: Math.max(-R * .15, Math.min(R * .15, mouse.x - o.last.x)), y: Math.max(-R * .15, Math.min(R * .15, mouse.y - o.last.y)) } : { x: 0, y: 0 };
  for (const node of o.fusion.nodes) {
    const { pose, surface } = node;
    surface.buckets.forEach((bucket) => { bucket.length = 0; });
    if (pose.amount < .001) continue;
    const distance = Math.hypot(pose.x, pose.y) * P / R;
    const dx = pose.x / Math.max(.001, Math.hypot(pose.x, pose.y)), dy = pose.y / Math.max(.001, Math.hypot(pose.x, pose.y));
    const radius = pose.diameter * P / (2 * R), length = distance + radius - .48;
    const phase = surface.seed % 6283 / 1000;
    for (let i = 0; i < surface.group.pts.length; i++) {
      const p = surface.group.pts[i]!, u = (p[1] + 1) / 2, a = Math.atan2(p[2], p[0]) + time * .16 + phase;
      const axial = .48 + u * length;
      const base = profile(axial, distance, radius);
      const fold = Math.sin(a * 4 + axial * 12 - time * .7 + phase);
      const r = base * (1 + fold * .065) * pose.amount;
      const dr = (profile(axial + .004, distance, radius) - profile(axial - .004, distance, radius)) / .008;
      const cs = Math.cos(a), sn = Math.sin(a), normal = Math.hypot(dr, 1);
      const nx = (-dx * dr - dy * cs) / normal, ny = (-dy * dr + dx * cs) / normal, nz = sn / normal;
      const bend = Math.sin(u * Math.PI) * Math.sin(time * .4 + phase) * .025;
      const px = dx * axial - dy * (r * cs + bend), py = dy * axial + dx * (r * cs + bend), z = r * sn;
      const k = R / (1 - z * .12), point = { x: P / 2 + px * k, y: P / 2 + py * k, z };
      const near = stepParticle(surface.state, surface.group, i, point, mouse, velocity, R);
      const light = .2 + Math.max(0, -nx * .48 - ny * .57 + nz * .66) * .85 + Math.pow(Math.max(0, -nx * .28 - ny * .35 + nz * .89), 18) * .5 + near * .2;
      const opening = z > 0 && axial > distance - radius ? .28 + .72 * clamp(Math.abs(cs) * 1.6) : 1;
      const opacity = pose.amount * opening * (.25 + .75 * clamp(u / .16));
      const j = i * 7;
      surface.frame[j] = point.x; surface.frame[j + 1] = point.y; surface.frame[j + 2] = z;
      surface.frame[j + 3] = q * (.65 + fold * .09); surface.frame[j + 4] = light;
      surface.frame[j + 5] = fold; surface.frame[j + 6] = opacity;
      const band = Math.min(2, Math.floor(u * 3)), level = Math.min(11, Math.max(0, Math.round(light * 11))), alpha = Math.min(3, Math.floor(opacity * 4));
      surface.buckets[(z > 0 ? surface.buckets.length / 2 : 0) + alpha * 36 + band * 12 + level]!.push(i);
    }
  }
}

function blend(a: string, b: string, t: number) {
  return `#${[1, 3, 5].map((i) => Math.round(mix(parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16), t)).toString(16).padStart(2, "0")).join("")}`;
}

export function drawFusionLayer(o: OrbCanvas, front: boolean) {
  for (const node of o.fusion?.nodes ?? []) {
    if (node.pose.amount < .001) continue;
    drawSurfaceLayer(o, node.surface, front, [o.color, blend(o.color, node.accent, .55), node.accent]);
  }
}
