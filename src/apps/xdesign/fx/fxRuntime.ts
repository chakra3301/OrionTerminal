import type { FxEvent, FxLayer, FxParamValue, FxScene } from "./fxModel";

export type FxMotionInputs = { hover?: number; scroll?: number; mouseX?: number; mouseY?: number; clicks?: number };
export type FxValueOverrides = Map<string, Record<string, FxParamValue>>;

// The standalone player serializes this factory, keeping motion/value rules identical.
export function createFxRuntime() {
  const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  function rgba(value: string): number[] | null {
    let h = value.replace(/^#/, "");
    if (!/^(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(h)) return null;
    if (h.length <= 4) h = h.split("").map(c => c + c).join("");
    return [0, 2, 4, 6].map((i) => i === 6 && h.length === 6 ? 1 : parseInt(h.slice(i, i + 2), 16) / 255);
  }
  function interpolate(a: FxParamValue, b: FxParamValue, t: number): FxParamValue {
    if (typeof a === "number" && typeof b === "number") return a + (b - a) * t;
    if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) return a.map((v, i) => v + (b[i]! - v) * t);
    if (typeof a === "string" && typeof b === "string") {
      const ac = rgba(a), bc = rgba(b);
      if (ac && bc) {
        const channels = ac.map((v, i) => Math.round(clamp(v + (bc[i]! - v) * t) * 255).toString(16).padStart(2, "0"));
        return `#${channels.slice(0, ac[3] === 1 && bc[3] === 1 ? 3 : 4).join("")}`;
      }
    }
    return t >= 1 ? b : a;
  }
  function gradient(value:unknown):{colors:Float32Array;offsets:Float32Array;count:number} {
    let stops:{offset:number;color:string}[]=[];
    try {const raw=typeof value==="string"?JSON.parse(value):value;if(Array.isArray(raw))stops=raw.filter(s=>s&&Number.isFinite(s.offset)&&typeof s.color==="string"&&rgba(s.color)).slice(0,8).sort((a,b)=>a.offset-b.offset);}catch{/* Invalid imported palettes fall back safely. */}
    if(stops.length<2)stops=[{offset:0,color:"#000000"},{offset:1,color:"#ffffff"}];
    const colors=new Float32Array(32),offsets=new Float32Array(8);
    stops.forEach((s,i)=>{colors.set(rgba(s.color)!,i*4);offsets[i]=clamp(s.offset);});
    return {colors,offsets,count:stops.length};
  }
  function ease(kind: FxEvent["ease"], t: number): number {
    const p = clamp(t);
    if (kind === "hold") return p === 1 ? 1 : 0;
    if (kind === "inOut") return p < .5 ? 4*p**3 : 1-(-2*p+2)**3/2;
    if (kind === "out") return 1-(1-p)**3;
    if (kind === "in") return p**3;
    const family=kind?.replace(/^(inOut|out|in)/, "").toLowerCase();
    function bounce(x:number):number {const n=7.5625,d=2.75;return x<1/d?n*x*x:x<2/d?n*(x-=1.5/d)*x+.75:x<2.5/d?n*(x-=2.25/d)*x+.9375:n*(x-=2.625/d)*x+.984375;}
    function out(x:number):number {
      if(family==="quad")return 1-(1-x)**2;
      if(family==="quart")return 1-(1-x)**4;
      if(family==="quint")return 1-(1-x)**5;
      if(family==="sine")return Math.sin(x*Math.PI/2);
      if(family==="expo")return x===1?1:1-2**(-10*x);
      if(family==="circ")return Math.sqrt(1-(x-1)**2);
      if(family==="back")return 1+2.70158*(x-1)**3+1.70158*(x-1)**2;
      if(family==="elastic")return x===0||x===1?x:2**(-10*x)*Math.sin((x*10-.75)*(2*Math.PI/3))+1;
      if(family==="bounce")return bounce(x);
      return x;
    }
    if(kind?.startsWith("inOut"))return p<.5?(1-out(1-2*p))/2:(1+out(2*p-1))/2;
    if(kind?.startsWith("in"))return 1-out(1-p);
    if(kind?.startsWith("out")||kind==="back"||kind==="elastic")return out(p);
    return p;
  }
  function resolve(scene: FxScene, width: number, variationId?: string): FxScene {
    const variation = scene.variations?.find(v => v.id === variationId);
    const responsive = [...scene.breakpoints ?? []].filter(b => width <= b.maxWidth).sort((a, b) => b.maxWidth - a.maxWidth);
    const values = Object.fromEntries((scene.variables ?? []).map(v => [v.id, v.value]));
    Object.assign(values, variation?.variables);
    for (const b of responsive) Object.assign(values, b.variables);
    const patches = [variation?.layers, ...responsive.map(b => b.layers)];
    return { ...scene, variables:scene.variables?.map(v=>({...v,value:values[v.id]??v.value})), layers: scene.layers.map(layer => {
      let result = layer;
      for (const overrides of patches) {
        const patch = overrides?.[layer.id];
        if (patch) {
          const placement = variationId ? patch.placementByVariation?.[variationId] ?? patch.placement : patch.placement;
          result = { ...result, ...patch, ...(placement ? {placement} : {}), params: { ...result.params, ...patch.params } };
        }
      }
      for (const [key, id] of Object.entries(layer.variableLinks ?? {})) {
        if (values[id] !== undefined) result = { ...result, params: { ...result.params, [key]: values[id]! } };
      }
      return result;
    }) };
  }
  type Transition = { target: number; from: number; value: number; elapsed: number; wait: number };
  function motion() {
    const states = new Map<string, Transition>();
    let lastTime = -1, previousClicks = 0;
    const clickStarts = new Map<string, number>();
    const continuous = new Map<string,number>();
    const reset = () => { states.clear(); clickStarts.clear(); continuous.clear(); previousClicks = 0; lastTime = -1; };
    function tick(scene: FxScene, time: number, inputs: FxMotionInputs, dt: number, base?: FxValueOverrides, seek = false): FxValueOverrides {
      if (time < lastTime - .001) reset();
      lastTime = time;
      const clicked = (inputs.clicks ?? 0) > previousClicks;
      previousClicks = inputs.clicks ?? 0;
      const out: FxValueOverrides = new Map([...base ?? []].map(([id, values]) => [id, { ...values }]));
      const live = new Set<string>();
      for (const layer of scene.layers) {
        if (layer.hidden) continue;
        for (const event of layer.events ?? []) {
          if (event.disabled) continue;
          const id = `${layer.id}:${event.id}`; live.add(id);
          const duration = Math.max(.001, event.duration);
          let progress = 0;
          if (event.trigger === "hover") {
            const target = (inputs.hover ?? 0) > .5 ? 1 : 0;
            let state = states.get(id);
            if (!state) { state = { target, from: 0, value: 0, elapsed: 0, wait: target ? Math.max(0, event.delay ?? 0) : 0 }; states.set(id, state); }
            if (target !== state.target) Object.assign(state, { target, from: state.value, elapsed: 0, wait: target ? Math.max(0, event.delay ?? 0) : 0 });
            if (seek) state.value = target;
            else {
              const delta = clamp(dt, 0, .1), wait = state.wait;
              state.wait = Math.max(0, wait - delta);
              state.elapsed += Math.max(0, delta - wait);
              // Reversals continue at the current value and use proportional duration.
              const span = duration * Math.max(.001, Math.abs(state.target - state.from));
              state.value = state.from + (state.target - state.from) * ease(event.ease, state.elapsed / span);
            }
            progress = state.value;
          } else {
            let position: number;
            if (event.trigger === "scroll" || event.trigger === "mouseX" || event.trigger === "mouseY") {
              const target=inputs[event.trigger]??0,previous=continuous.get(id)??target;
              position=seek||!event.smoothing?target:previous+(target-previous)*(1-Math.exp(-Math.max(0,dt)/Math.max(.001,event.smoothing)));
              continuous.set(id,position);
            }
            else if (event.trigger === "click") {
              if (clicked) clickStarts.set(id, time);
              const start = clickStarts.get(id);
              if (start === undefined) continue;
              position = time - start;
            } else position = time;
            const phase = (position - event.start - (event.delay ?? 0)) / duration;
            const repeats = event.repeat === -1 ? Infinity : Math.max(0, event.repeat ?? 0) + 1;
            const cycle = phase >= repeats ? Math.max(0, repeats - 1) : Math.max(0, Math.floor(phase));
            let p = phase < 0 ? 0 : phase >= repeats ? 1 : phase - cycle;
            if (event.alternate && cycle % 2 === 1) p = 1 - p;
            progress = ease(event.ease, p);
          }
          if (event.reverse) progress = 1 - progress;
          const values = out.get(layer.id) ?? {};
          for (const channel of event.channels) {
            const value = interpolate(channel.from, channel.to, progress);
            const original = values[channel.key] ?? (channel.key === "$opacity" ? layer.opacity : layer.params[channel.key]);
            if (channel.mode === "add" && typeof value === "number" && typeof original === "number") values[channel.key] = original + value;
            else if (channel.mode === "add" && Array.isArray(value) && Array.isArray(original) && value.length === original.length) values[channel.key] = value.map((v, i) => v + original[i]!);
            else values[channel.key] = value;
          }
          out.set(layer.id, values);
        }
      }
      for (const id of states.keys()) if (!live.has(id)) states.delete(id);
      for (const id of clickStarts.keys()) if (!live.has(id)) clickStarts.delete(id);
      for (const id of continuous.keys()) if (!live.has(id)) continuous.delete(id);
      return out;
    }
    return { tick, reset };
  }
  const tracksOutsideCanvas = (effectId: string, params: FxLayer["params"]) =>
    effectId === "custom" && Number(params.trackOutside) === 1;
  const usesWindowPointer = (layer: Pick<FxLayer, "effectId" | "params">) =>
    layer.effectId === "fastBlur" || tracksOutsideCanvas(layer.effectId, layer.params);
  function pointer(){
    const states=new Map<string,{position:number[];velocity:number[]}>();
    const tick=(id:string,target:number[],dt:number,momentum=0,spring=0,followRate=0)=>{
      let state=states.get(id);if(!state){state={position:[...target],velocity:[0,0]};states.set(id,state);}
      if(momentum<=0&&spring<=0){
        if(followRate>0){
          const blend=1-Math.exp(-Math.max(0,dt)*followRate);
          state.position=state.position.map((value,i)=>value+(target[i]!-value)*blend);
        }else state.position=[...target];
        state.velocity=[0,0];
        return [...state.position];
      }
      if(dt<=0)return [...state.position];
      const delta=Math.max(0,Math.min(.1,dt)),omega=30-Math.max(0,Math.min(1,momentum))*23,zeta=1-Math.max(0,Math.min(1,spring))*.85;
      for(let i=0;i<2;i++){
        const x=state.position[i]!-target[i]!,v=state.velocity[i]!,decay=Math.exp(-zeta*omega*delta);
        if(zeta>=.999){const b=v+omega*x;state.position[i]=target[i]!+(x+b*delta)*decay;state.velocity[i]=(v-omega*b*delta)*decay;}
        else {const wd=omega*Math.sqrt(1-zeta*zeta),b=(v+zeta*omega*x)/wd,s=Math.sin(wd*delta),c=Math.cos(wd*delta),offset=x*c+b*s;state.position[i]=target[i]!+decay*offset;state.velocity[i]=decay*(-zeta*omega*offset+wd*(-x*s+b*c));}
      }
      return [...state.position];
    };
    // Surface Wake follows the raw pointer with a quarter-step at 60 Hz at its default setting.
    const surfaceWake = (id: string, target: number[], dt: number, momentum: number, spring: number) => {
      if (spring > 0 || momentum <= 0) return tick(id, target, dt, momentum, spring);
      const rate = -60 * Math.log(.75) * .35 / momentum;
      return tick(id, target, dt, 0, 0, rate);
    };
    const fastBlur = (id: string, target: number[] | null, dt: number, momentum: number, spring: number) => {
      if (!target) return [.5, .5];
      if (momentum <= 0 || spring > 0) return tick(id, target, dt, momentum, spring);
      return tick(id, target, dt, 0, 0, 8 / momentum);
    };
    const outsideCanvas = (id: string, target: number[] | null, dt: number, momentum: number, spring: number) =>
      tick(id, target ? [clamp(target[0]!), clamp(target[1]!)] : [.5, .5], dt, momentum, spring);
    return {tick,surfaceWake,fastBlur,outsideCanvas,prune:(ids:string[])=>{const live=new Set(ids);for(const id of states.keys())if(!live.has(id))states.delete(id);},reset:()=>states.clear()};
  }
  return { rgba, interpolate, gradient, ease, resolve, motion, pointer, tracksOutsideCanvas, usesWindowPointer };
}

export const fxRuntime = createFxRuntime();

/** Include the desktop variant above the widest breakpoint even when the
 * authoring canvas itself is currently within a mobile breakpoint. */
export function fxExportContexts(scene: FxScene) {
  const contexts = [scene];
  const widths = new Set([Infinity, ...(scene.breakpoints ?? []).map(point => point.maxWidth)]);
  for (const width of widths) {
    if (width !== Infinity || scene.variables?.length) contexts.push(fxRuntime.resolve(scene, width));
    for (const variant of scene.variations ?? []) contexts.push(fxRuntime.resolve(scene, width, variant.id));
  }
  return contexts;
}

/** One entry per viewport. Store edits replace the authored scene, while
 * playback applies time-varying overrides separately on each frame. */
export function createPreviewResolver() {
  let last: { source: FxScene; width: number; variation?: string; result: FxScene } | undefined;
  return (source: FxScene, width: number, variation?: string) => {
    if (!last || last.source !== source || last.width !== width || last.variation !== variation) {
      last = { source, width, variation, result: fxRuntime.resolve(source, width, variation) };
    }
    return last.result;
  };
}
