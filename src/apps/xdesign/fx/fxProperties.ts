import { FX_EVENT_EASES, type FxEvent, type FxParamSpec, type FxParamValue, type FxLayer, type FxLayerOverride } from "./fxModel";
import { fxRuntime } from "./fxRuntime";

export type FxGradientStop = { offset: number; color: string };
export function gradientStops(value: unknown): FxGradientStop[] {
  try {
    const values = typeof value === "string" ? JSON.parse(value) : value;
    if (!Array.isArray(values)) return [];
    return values.filter(s => s && Number.isFinite(s.offset) && typeof s.color === "string" && fxRuntime.rgba(s.color))
      .slice(0, 8).map(s => ({ offset: Math.max(0, Math.min(1, s.offset)), color: s.color })).sort((a, b) => a.offset - b.offset);
  } catch { return []; }
}
export function sanitizeParam(spec: FxParamSpec, value: unknown): FxParamValue {
  if (spec.type === "number") return typeof value === "number" && Number.isFinite(value) ? Math.min(spec.max, Math.max(spec.min, value)) : spec.default;
  if (spec.type === "boolean") return value === 1 || value === true ? 1 : 0;
  if (spec.type === "select") return spec.options.some(o => o.value === value) ? value as number : spec.default;
  if (spec.type === "color") return typeof value === "string" && fxRuntime.rgba(value) ? value : spec.default;
  if (spec.type === "vector") return Array.isArray(value) && value.length === spec.default.length && value.every(v => typeof v === "number" && Number.isFinite(v)) ? value.map(v => Math.min(spec.max, Math.max(spec.min, v))) : [...spec.default];
  if (spec.type === "gradient") { const stops = gradientStops(value); return stops.length >= 2 ? JSON.stringify(stops) : spec.default; }
  return typeof value === "string" ? value.slice(0, spec.type === "text" ? 100_000 : 20_000_000) : spec.default;
}
export function sanitizeEvents(events: unknown, specs: FxParamSpec[]): FxEvent[] | undefined {
  if (!Array.isArray(events)) return undefined;
  const ids = new Set<string>();
  const out: FxEvent[] = [];
  const finite = (v: unknown, d: number, min: number, max: number) => typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : d;
  for (const raw of events.slice(0, 128)) {
    if (!raw || typeof raw.id !== "string" || ids.has(raw.id.slice(0,100)) || !["time", "appear", "hover", "scroll", "mouseX", "mouseY", "click"].includes(raw.trigger) || !Array.isArray(raw.channels)) continue;
    const channels: FxEvent["channels"] = raw.channels.slice(0, 64).flatMap((c: { key?: unknown; from?: unknown; to?: unknown; mode?: unknown }) => {
      const spec = c?.key==="$opacity" ? {key:"$opacity",label:"Opacity",type:"number" as const,min:0,max:1,step:.01,default:1} : specs.find(p => p.key === c?.key);
      if (!spec || spec.hidden || !["number", "color", "vector", "text", "boolean", "select"].includes(spec.type)) return [];
      return [{ key: spec.key, from: sanitizeParam(c.mode==="add"&&(spec.type==="number"||spec.type==="vector")?{...spec,min:-1e6,max:1e6}:spec, c.from), to: sanitizeParam(c.mode==="add"&&(spec.type==="number"||spec.type==="vector")?{...spec,min:-1e6,max:1e6}:spec, c.to), mode: c.mode === "add" && (spec.type === "number" || spec.type === "vector") ? "add" as const : "replace" as const }];
    });
    if (!channels.length) continue;
    ids.add(raw.id.slice(0,100));
    const normalized = ["scroll", "mouseX", "mouseY"].includes(raw.trigger);
    out.push({ id: raw.id.slice(0, 100), name: typeof raw.name === "string" ? raw.name.slice(0, 100) : "Event", trigger: raw.trigger,
      start: finite(raw.start, 0, 0, normalized ? 1 : 600), duration: finite(raw.duration, normalized ? 1 : 1, .001, normalized ? 1 : 600),
      delay: finite(raw.delay, 0, 0, normalized ? 1 : 600), repeat: Math.round(finite(raw.repeat, 0, -1, 1000)),
      smoothing:finite(raw.smoothing,0,0,5), alternate: Boolean(raw.alternate), reverse: Boolean(raw.reverse), disabled: Boolean(raw.disabled),
      ease: FX_EVENT_EASES.includes(raw.ease) ? raw.ease : "inOut", channels });
  }
  return out.length ? out : undefined;
}
export function sanitizeLayerOverride(raw: FxLayerOverride, layer: FxLayer, specs: FxParamSpec[]): FxLayerOverride {
  const params = Object.fromEntries(specs.filter(p => raw.params?.[p.key] !== undefined).map(p => [p.key, sanitizeParam(p, raw.params![p.key])]));
  const out: FxLayerOverride = {};
  if (Object.keys(params).length) out.params = params;
  if (typeof raw.hidden === "boolean") out.hidden = raw.hidden;
  if (typeof raw.opacity === "number" && Number.isFinite(raw.opacity)) out.opacity = Math.max(0, Math.min(1, raw.opacity));
  if (Array.isArray(raw.placement) && raw.placement.length === 6 && raw.placement.every(Number.isFinite) && Math.abs(raw.placement[0] * raw.placement[3] - raw.placement[1] * raw.placement[2]) > 1e-8) out.placement = [...raw.placement];
  if (raw.placementByVariation && typeof raw.placementByVariation === "object") {
    const entries = Object.entries(raw.placementByVariation).slice(0,24).filter(([id,m]) => id.length <= 100 && Array.isArray(m) && m.length === 6 && m.every(v=>Number.isFinite(v)&&Math.abs(v)<=1e6) && Math.abs(m[0]*m[3]-m[1]*m[2])>1e-8);
    if(entries.length) out.placementByVariation=Object.fromEntries(entries);
  }
  if (raw.events) out.events = sanitizeEvents(raw.events, specs) ?? [];
  void layer;
  return out;
}
