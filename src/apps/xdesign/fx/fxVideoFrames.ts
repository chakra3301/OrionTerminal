import type {createFxMediaClock} from "./fxMediaClock";
import type {FxLayer} from "./fxModel";

type VideoSample = ReturnType<ReturnType<typeof createFxMediaClock>["sample"]>;

/** Shared decoder and raster for Video Sequence v2. Exports serialize this factory. */
export function createFxVideoFrames() {
  type Bank = {
    video: HTMLVideoElement;
    signature: string;
    width: number;
    height: number;
    frameCount: number;
    sampling: number[];
    ready: Set<number>;
    nearest: Int32Array;
    pending?: number;
    texture?: WebGLTexture;
    still?: HTMLCanvasElement;
    bytes: number;
    phase: number;
    frame: number;
    sourceFrame: number;
    trail: [number, number];
  };
  const MAX_FRAMES = 32;
  const layerBudget = 12 * 1024 * 1024;
  const globalBudget = layerBudget * 5;
  const banks = new Map<string, Bank>();
  let bytes = 0;
  let raster: HTMLCanvasElement | undefined;
  let gl: WebGL2RenderingContext | null | undefined;
  let program: WebGLProgram | null = null;
  let locations = new Map<string, WebGLUniformLocation | null>();

  const n = (p: FxLayer["params"], key: string, fallback: number) => {
    const value = p[key];
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
  };
  const modern = (layer: FxLayer) => layer.effectId === "videoSequence" && n(layer.params, "renderVersion", 1) >= 2;
  const strength = (layer: FxLayer) => Math.max(0, Math.min(1, n(layer.params, "amount", 100) / 100));

  function init() {
    if (gl === null || program) return program;
    raster = document.createElement("canvas");
    gl = raster.getContext("webgl2", { alpha: false, antialias: false });
    if (!gl) return null;
    const context = gl;
    const vertex = `#version 300 es
      out vec2 uv;
      void main() {
        vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
        uv=vec2(p.x,1.-p.y);
        gl_Position=vec4(p*2.-1.,0.,1.);
      }`;
    const fragment = `#version 300 es
      precision highp float;
      precision highp sampler2DArray;
      in vec2 uv;
      out vec4 color;
      uniform sampler2DArray frames;
      uniform int count, mode, direction, sourceFrame, lookup[32];
      uniform float phase, amount, radius, decay, perspective, density, frequency, aspect;
      uniform vec2 tilt, cursor, trailCursor;
      uniform bool loop;
      float hash(vec2 p) {
        vec3 q=fract(p.xyx*.1031);
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float field(vec2 p) {
        vec2 cell=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(cell),hash(cell+vec2(1,0)),f.x),
                   mix(hash(cell+vec2(0,1)),hash(cell+1.),f.x),f.y);
      }
      vec4 sampleFrame(vec2 p,float t) {
        float frame=(loop?fract(t):clamp(t,0.,1.))*float(count-1);
        int lo=int(floor(frame)), hi=min(count-1,lo+1);
        vec4 a=texture(frames,vec3(p,float(lookup[lo])));
        return mix(a,texture(frames,vec3(p,float(lookup[hi]))),fract(frame));
      }
      void main() {
        vec2 p=uv-.5;
        if(amount<=0.) {
          color=texture(frames,vec3(uv,float(lookup[sourceFrame])));
        } else if(mode==2) {
          vec2 aspectScale=vec2(max(1.,aspect),max(1.,1./aspect));
          vec2 path=(cursor-trailCursor)*aspectScale;
          vec2 radial=(uv-trailCursor)*aspectScale;
          float t=clamp(dot(radial,path)/max(.0001,dot(path,path)),0.,1.);
          float influence=1.-smoothstep(0.,max(.001,radius),length(radial-path*t));
          float sweep=clamp(length((cursor-.5)*vec2(1.1,1.55))+.9*length(path),0.,1.);
          color=sampleFrame(uv,phase+amount*sweep*pow(influence,mix(.65,3.8,decay))*mix(.56,1.,t));
        } else if(mode==3) {
          vec2 xy=p*vec2(max(1.,aspect),max(1.,1./aspect));
          float z=length(xy)+dot(xy,tilt)*.8;
          float depth=amount*(.24+z*.73);
          vec2 center=.5+tilt*.19;
          vec2 ray=uv-center;
          vec2 q=center+ray/(1.+amount*perspective*(2.5+z*1.8));
          vec2 offset=ray*amount*perspective*.23;
          float trail=decay*.62;
          color=sampleFrame(q,phase-depth)*(1.-trail)
               +sampleFrame(q-offset,phase-depth*.44)*(trail*.65)
               +sampleFrame(q+offset,phase-depth*1.62)*(trail*.35);
        } else if(mode==4) {
          float along=direction==0?uv.y:uv.x;
          float band=floor(along*mix(5.,200.,density*density));
          color=sampleFrame(uv,phase+amount*(hash(vec2(band,11.))-.46));
        } else {
          vec2 q=uv*vec2(max(1.,aspect),max(1.,1./aspect))*mix(2.,21.,frequency);
          q+=vec2(field(q*.73+vec2(phase,7.)),field(q*.65+vec2(11.,-phase)))*2.1;
          float offset=field(q)*.77+field(q*1.93+9.)*.23;
          color=sampleFrame(uv,phase+amount*(offset-.45)*1.37);
        }
      }`;
    function compile(kind: number, shader: string) {
      const compiled = context.createShader(kind)!;
      context.shaderSource(compiled, shader);
      context.compileShader(compiled);
      return compiled;
    }
    const vs = compile(context.VERTEX_SHADER, vertex);
    const fs = compile(context.FRAGMENT_SHADER, fragment);
    const next = context.createProgram()!;
    context.attachShader(next, vs);
    context.attachShader(next, fs);
    context.linkProgram(next);
    context.deleteShader(vs);
    context.deleteShader(fs);
    if (!context.getProgramParameter(next, context.LINK_STATUS)) {
      console.error("Video Sequence shader", context.getProgramInfoLog(next));
      context.deleteProgram(next);
      context.getExtension("WEBGL_lose_context")?.loseContext();
      gl = null;
      return null;
    }
    program = next;
    locations = new Map();
    raster.addEventListener("webglcontextlost", event => event.preventDefault());
    raster.addEventListener("webglcontextrestored", () => {
      for (const id of banks.keys()) drop(id);
      program = null;
      gl = undefined;
    }, { once: true });
    return program;
  }

  function drop(id: string) {
    const bank = banks.get(id);
    if (!bank) return;
    if (bank.texture) gl?.deleteTexture(bank.texture);
    if (bank.still) bank.still.width = bank.still.height = 1;
    bytes -= bank.bytes;
    banks.delete(id);
  }

  function update(layer: FxLayer, video: HTMLVideoElement, sample: VideoSample): boolean {
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return false;
    video.pause();
    const p = layer.params, mode = n(p, "mode", 0);
    const temporal = mode >= 2 && !gl?.isContextLost() && Boolean(init());
    const count = temporal ? Math.min(MAX_FRAMES, sample.frames) : 1;
    const quality = Math.max(0, Math.min(1, n(p, "sequenceQuality", 70) / 100));
    const originalPixels = video.videoWidth * video.videoHeight;
    const scale = Math.min(.2 + .8 * quality, 2048 / Math.max(video.videoWidth, video.videoHeight),
      Math.sqrt(layerBudget / (count * 4 * originalPixels)));
    const width = Math.max(1, Math.floor(video.videoWidth * scale));
    const height = Math.max(1, Math.floor(video.videoHeight * scale));
    const signature = [width, height, count, sample.start, sample.end, sample.frames].join(":");
    let bank = banks.get(layer.id);
    if (bank && (bank.video !== video || bank.signature !== signature)) {
      drop(layer.id);
      bank = undefined;
    }
    if (!bank) {
      const cost = width * height * count * 4;
      if (bytes + cost > globalBudget) {
        if (!video.seeking && Math.abs(video.currentTime - sample.time) > .0005) video.currentTime = sample.time;
        return !video.seeking;
      }
      const sampling = count > 1
        ? Array.from({length: count}, (_, i) => sample.start + Math.round(i * (sample.frames - 1) / (count - 1)) / sample.frames * (sample.end - sample.start))
        : [];
      bank = {
        video, signature, width, height, frameCount: count, sampling, ready: new Set(),
        nearest: new Int32Array(count), bytes: cost, phase: sample.phase, frame: -1, sourceFrame: 0, trail: [.5, .5],
      };
      if (count > 1 && gl) {
        const texture = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, width, height, count);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        bank.texture = texture;
      }
      bytes += cost;
      banks.set(layer.id, bank);
    }
    bank.phase = count > 1 ? sample.phase : sample.frame / Math.max(sample.frames - 1, 1);
    bank.sourceFrame = Math.round(sample.frame / Math.max(sample.frames - 1, 1) * (count - 1));
    if (count > 1 ? bank.ready.size >= count : bank.frame === sample.frame) return true;
    if (video.seeking) return false;
    const position = Math.round(sample.phase * (count - 1));
    // Fill across the clip first so the first few decoded frames span the effect.
    let next = bank.pending ?? position;
    if (bank.pending === undefined && bank.ready.has(next)) {
      let gap = -1;
      for (let i = 0; i < count; i++) {
        if (bank.ready.has(i)) continue;
        const distance = Math.min(...Array.from(bank.ready, index => Math.abs(index - i)));
        if (distance > gap) { gap = distance; next = i; }
      }
    }
    const seekTime = count > 1 ? bank.sampling[next]! : sample.time;
    if (Math.abs(video.currentTime - seekTime) > .0005) {
      bank.pending = count > 1 ? next : undefined;
      video.currentTime = seekTime;
      return false;
    }
    if (!bank.still) {
      bank.still = document.createElement("canvas");
      bank.still.width = width;
      bank.still.height = height;
    }
    const ctx = bank.still.getContext("2d")!;
    ctx.drawImage(video, 0, 0, width, height);
    if (bank.texture && gl) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, bank.texture);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, next, width, height, 1, gl.RGBA, gl.UNSIGNED_BYTE, bank.still);
      bank.ready.add(next);
      bank.pending = undefined;
      for (let i = 0; i < count; i++) {
        let nearest = next;
        for (const frame of bank.ready) if (Math.abs(i - frame) < Math.abs(i - nearest)) nearest = frame;
        bank.nearest[i] = nearest;
      }
      return bank.ready.size >= count;
    }
    bank.frame = sample.frame;
    return true;
  }

  function draw(layer: FxLayer, video: HTMLVideoElement, mouse: number[], dt = 0) {
    const bank = banks.get(layer.id);
    if (!bank || !bank.still) return video;
    if (!bank.texture || !bank.ready.size || !gl || !raster || !program || gl.isContextLost()) return bank.still;
    const context = gl, p = layer.params, mode = n(p, "mode", 0);
    if (raster.width !== bank.width || raster.height !== bank.height) {
      raster.width = bank.width;
      raster.height = bank.height;
    }
    context.viewport(0, 0, bank.width, bank.height);
    context.useProgram(program);
    context.activeTexture(context.TEXTURE0);
    context.bindTexture(context.TEXTURE_2D_ARRAY, bank.texture);
    const loc = (name: string) => {
      if (!locations.has(name)) locations.set(name, context.getUniformLocation(program!, name));
      return locations.get(name) ?? null;
    };
    context.uniform1iv(loc("lookup[0]"), bank.nearest);
    context.uniform1i(loc("count"), bank.frameCount);
    context.uniform1i(loc("mode"), mode);
    context.uniform1i(loc("sourceFrame"), bank.sourceFrame);
    context.uniform1i(loc("direction"), n(p, "direction", 0));
    context.uniform1i(loc("loop"), mode === 5 || (mode !== 2 && Boolean(p.loop ?? 1)) ? 1 : 0);
    context.uniform1f(loc("phase"), bank.phase);
    context.uniform1f(loc("amount"), strength(layer));
    context.uniform1f(loc("radius"), n(p, "radius", 40) / 100);
    context.uniform1f(loc("decay"), n(p, "decay", 50) / 100);
    context.uniform1f(loc("perspective"), n(p, "perspective", 45) / 100);
    context.uniform1f(loc("density"), n(p, "sliceDensity", 35) / 100);
    context.uniform1f(loc("frequency"), n(p, "frequency", 35) / 100);
    context.uniform1f(loc("aspect"), bank.width / bank.height);
    context.uniform2f(loc("tilt"), n(p, "tiltX", 50) / 50 - 1, n(p, "tiltY", 50) / 50 - 1);
    const axes = n(p, "mouseAxes", 0);
    const cursor = [axes === 2 ? .5 : mouse[0] ?? .5, axes === 1 ? .5 : 1 - (mouse[1] ?? .5)];
    if (mode === 2) {
      const follow = dt > 0 ? 1 - Math.exp(-Math.min(.1, dt) / (.045 + .22 * n(p, "decay", 50) / 100)) : 1;
      bank.trail[0] += (cursor[0]! - bank.trail[0]) * follow;
      bank.trail[1] += (cursor[1]! - bank.trail[1]) * follow;
    }
    context.uniform2fv(loc("cursor"), cursor);
    context.uniform2fv(loc("trailCursor"), bank.trail);
    context.drawArrays(context.TRIANGLES, 0, 3);
    return raster;
  }

  function dispose() {
    for (const id of banks.keys()) drop(id);
    if (program) gl?.deleteProgram(program);
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    gl = undefined;
    program = null;
    raster = undefined;
    locations.clear();
  }

  return { modern, update, draw, drop, dispose };
}
