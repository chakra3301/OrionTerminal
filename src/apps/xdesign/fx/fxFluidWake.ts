import type { FxParamValue } from './fxModel';

/** Light Trail and Fluid Simulation share the solver with the HTML player. */
export function createFxFluidWake(gl: WebGL2RenderingContext, fullColor = false, rgba?: (value: string) => number[] | null) {
  type Target = { texture: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number };
  type Pair = [Target, Target];
  type Point = readonly [number, number];
  type State = {
    velocity: Pair; pressure: Pair; ink: Pair; curl: Target; divergence: Target;
    lighting: Target | null; time: number; age: number; pointer: Point | null; bursts: number;
    lightingDirty: boolean; lightingSettings: string;
  };
  const layers = new Map<string, State>();
  let program: WebGLProgram | null = null;
  let supported: boolean | undefined;
  const uniforms = new Map<string, WebGLUniformLocation | null>();

  function compile() {
    const sources = [
      `#version 300 es
      out vec2 uv;
      void main() {
        uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
        gl_Position = vec4(uv * 2. - 1., 0., 1.);
      }`,
      `#version 300 es
      ${fullColor ? '#define FULL_COLOR' : ''}
      precision highp float;
      in vec2 uv;
      uniform sampler2D field, other;
      uniform vec2 cell, start, end;
      #ifdef FULL_COLOR
      uniform vec3 deposit;
      uniform float bloomThreshold, rayWeight;
      #else
      uniform vec2 deposit;
      #endif
      uniform float aspect, radius, dt, decay, swirl, phase;
      uniform int pass;
      out vec4 value;

      vec2 at(sampler2D source, vec2 offset) {
        return texture(source, uv + cell * offset).xy;
      }

      #ifdef FULL_COLOR
      vec3 threshold(vec2 point) {
        vec3 color = texture(field, point).rgb;
        float peak = max(color.r, max(color.g, color.b));
        float knee = bloomThreshold * .7 + .0001;
        float soft = clamp(peak - bloomThreshold + knee, 0., 2. * knee);
        return color * max(soft * soft / (4. * knee), peak - bloomThreshold) / max(peak, .0001);
      }

      vec4 lighting() {
        vec3 bloom = vec3(0.);
        if (bloomThreshold >= 0.) {
          bloom = threshold(uv) * .16;
          for (int i = 0; i < 8; i++) {
            float angle = float(i) * .78539816;
            vec2 offset = vec2(cos(angle) / aspect, sin(angle));
            bloom += threshold(uv + offset * .011) * .061;
            bloom += threshold(uv + offset * .032) * .044;
          }
        }
        float rays = 1.;
        if (rayWeight > 0.) {
          vec3 color = texture(field, uv).rgb;
          rays = 1. - min(max(color.r, max(color.g, color.b)) * 20., .8);
          vec2 point = uv, stepToLight = (uv - .5) * (.3 / 16.);
          float energy = 1.;
          for (int i = 0; i < 16; i++) {
            point -= stepToLight;
            vec3 tint = texture(field, point).rgb;
            float mask = 1. - min(max(tint.r, max(tint.g, tint.b)) * 20., .8);
            rays += mask * energy * rayWeight;
            energy *= .95;
          }
          rays *= .7;
        }
        return vec4(bloom, rays);
      }
      #endif

      void main() {
        vec2 center = at(field, vec2(0.));
        #ifdef FULL_COLOR
        if (pass == 8) {
          value = vec4(center.x * decay, 0., 0., 1.);
          return;
        }
        if (pass == 9) {
          value = lighting();
          return;
        }
        if (pass == 10) {
          value = texture(field, uv);
          return;
        }
        #endif
        if (pass == 0 || pass == 7) {
          vec2 scale = vec2(aspect, 1.);
          vec2 offset = (uv - start) * scale, segment = (end - start) * scale;
          offset -= segment * clamp(dot(offset, segment) / max(1e-8, dot(segment, segment)), 0., 1.);
          float weight = exp(-dot(offset, offset) / (radius * radius));
          #ifdef FULL_COLOR
          value = vec4(texture(field, uv).rgb + deposit * weight, 1.);
          #else
          vec2 amount = deposit * weight;
          if (pass == 0) {
            vec2 tangent = normalize(segment);
            vec2 crosswise = vec2(-tangent.y, tangent.x);
            float side = sin(phase * 19.) + .24 * sin(phase * 33.);
            vec2 eddy = ((uv - end) * scale + tangent * radius * .83) / (radius * 1.6) - crosswise * .5 * side;
            float circulation = exp(-dot(eddy, eddy) * 1.1) * side * min(2.5, swirl * .13);
            amount += vec2(-eddy.y / aspect, eddy.x) * circulation * length(deposit);
          }
          value = vec4(center + amount, 0., 1.);
          #endif
          return;
        }
        if (pass == 1) {
          vec2 velocity = at(other, vec2(0.));
          vec2 upstream = clamp(uv - dt * velocity * cell, vec2(0.), vec2(1.));
          #ifdef FULL_COLOR
          value = vec4(texture(field, upstream).rgb / (1. + dt * decay), 1.);
          #else
          value = vec4(texture(field, upstream).xy * exp(-dt * decay), 0., 1.);
          #endif
          return;
        }
        vec2 l = at(field, vec2(-1, 0)), r = at(field, vec2(1, 0));
        vec2 b = at(field, vec2(0, -1)), t = at(field, vec2(0, 1));
        if (pass == 2) {
          value = vec4(.5 * (r.y - l.y - t.x + b.x), 0., 0., 1.);
        } else if (pass == 3) {
          vec2 curlSlope = vec2(abs(t.x) - abs(b.x), abs(l.x) - abs(r.x));
          #ifdef FULL_COLOR
          vec2 force = curlSlope * (dt * swirl * center.x / (length(curlSlope) + .0002));
          value = vec4(clamp(at(other, vec2(0.)) + force, -1000., 1000.), 0., 1.);
          #else
          vec2 force = curlSlope * (dt * swirl * center.x / max(.015, length(curlSlope)));
          value = vec4(clamp(at(other, vec2(0.)) + force, -180., 180.), 0., 1.);
          #endif
        } else if (pass == 4) {
          if (uv.x < cell.x) l.x = -center.x;
          if (uv.x > 1. - cell.x) r.x = -center.x;
          if (uv.y < cell.y) b.y = -center.y;
          if (uv.y > 1. - cell.y) t.y = -center.y;
          value = vec4(.5 * (r.x - l.x + t.y - b.y), 0., 0., 1.);
        } else if (pass == 5) {
          float pressure = (l.x + r.x + b.x + t.x - at(other, vec2(0.)).x) * .25;
          value = vec4(pressure, 0., 0., 1.);
        } else {
          vec2 gradient = vec2(r.x - l.x, t.x - b.x);
          value = vec4(at(other, vec2(0.)) - gradient, 0., 1.);
        }
      }`,
    ];
    const linked = gl.createProgram();
    if (!linked) return null;
    for (const [index, source] of sources.entries()) {
      const shader = gl.createShader(index === 0 ? gl.VERTEX_SHADER : gl.FRAGMENT_SHADER);
      if (!shader) {
        gl.deleteProgram(linked);
        return null;
      }
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(linked, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(linked);
    if (gl.getProgramParameter(linked, gl.LINK_STATUS)) return linked;
    gl.deleteProgram(linked);
    return null;
  }

  function release(target: Target) {
    gl.deleteTexture(target.texture);
    gl.deleteFramebuffer(target.framebuffer);
  }

  function drop(id: string) {
    const state = layers.get(id);
    if (!state) return;
    for (const target of [...state.velocity, ...state.pressure, ...state.ink, state.curl, state.divergence]) release(target);
    if (state.lighting) release(state.lighting);
    layers.delete(id);
  }

  function allocate(width: number, height: number, time: number, dyeWidth = width * 3, dyeHeight = height * 3): State | null {
    const targets: Target[] = [];
    function target(w: number, h: number): Target {
      const texture = gl.createTexture(), framebuffer = gl.createFramebuffer();
      if (!texture || !framebuffer) {
        gl.deleteTexture(texture);
        gl.deleteFramebuffer(framebuffer);
        throw new Error('Fluid texture allocation failed');
      }
      const result = { texture, framebuffer, width: w, height: h };
      targets.push(result);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        throw new Error('Fluid requires renderable half-float textures');
      }
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
      return result;
    }
    try {
      gl.activeTexture(gl.TEXTURE0);
      const pair = (w: number, h: number): Pair => [target(w, h), target(w, h)];
      return {
        velocity: pair(width, height), pressure: pair(width, height), ink: pair(dyeWidth, dyeHeight),
        curl: target(width, height), divergence: target(width, height),
        lighting: fullColor ? target(Math.min(192, dyeWidth), Math.min(192, dyeHeight)) : null,
        time, age: Infinity, pointer: null, bursts: 0, lightingDirty: true, lightingSettings: '',
      };
    } catch {
      targets.forEach(release);
      return null;
    }
  }

  function ensureProgram() {
    supported ??= Boolean(gl.getExtension('EXT_color_buffer_float'));
    if (!supported) return false;
    program ??= compile();
    if (!program) {
      supported = false;
      return false;
    }
    return true;
  }

  function setup(width: number, height: number, aspect: number) {
    gl.disable(gl.BLEND);
    gl.useProgram(program);
    gl.uniform1i(loc('field'), 0);
    gl.uniform1i(loc('other'), 1);
    gl.uniform2f(loc('cell'), 1 / width, 1 / height);
    gl.uniform1f(loc('aspect'), aspect);
  }

  function loc(name: string) {
    if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(program!, name));
    return uniforms.get(name) ?? null;
  }

  function draw(mode: number, out: Target, field: Target, other = field) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.framebuffer);
    gl.viewport(0, 0, out.width, out.height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, field.texture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, other.texture);
    gl.uniform1i(loc('pass'), mode);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function advance(pair: Pair, mode: number, field = pair[0], other = field) {
    draw(mode, pair[1], field, other);
    pair.reverse();
  }

  function project(state: State, iterations: number, damping?: number) {
    const { velocity, pressure, curl, divergence } = state;
    draw(2, curl, velocity[0]);
    advance(velocity, 3, curl, velocity[0]);
    draw(4, divergence, velocity[0]);
    if (damping !== undefined) {
      gl.uniform1f(loc('decay'), damping);
      advance(pressure, 8);
    }
    for (let i = 0; i < iterations; i++) advance(pressure, 5, pressure[0], divergence);
    advance(velocity, 6, pressure[0], velocity[0]);
  }

  function prepare(
    id: string, time: number, elapsed: number, pointer: number[], previous: number[],
    params: Record<string, FxParamValue>, aspect: number,
  ) {
    const number = (key: string, fallback: number) => {
      const value = params[key];
      return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
    };
    const tail = Math.min(1, Math.max(0, number('persistence', .5)));
    if (tail <= .001) {
      drop(id);
      return null;
    }
    if (!ensureProgram()) return null;
    const width = Math.min(256, Math.round(96 * Math.max(1, aspect)));
    const height = Math.min(256, Math.round(96 * Math.max(1, 1 / aspect)));
    let state = layers.get(id);
    if (state && (state.velocity[0].width !== width || state.velocity[0].height !== height || time < state.time || time - state.time > .2)) {
      drop(id);
      state = undefined;
    }
    const auto = number('auto', 0) > .5;
    const speed = number('speed', 1), track = 1 + number('trackMouse', 0), axes = number('mouseAxes', 0);
    const position = Array.isArray(params.position) ? params.position : [.5, .5];
    const point = (p: number[], t: number): [number, number] => [
      (position[0] ?? .5) + (auto ? .3 * Math.sin(t * speed) : (p[0]! - .5) * track * (axes > 1.5 ? 0 : 1)),
      (position[1] ?? .5) + (auto ? .3 * Math.cos(t * speed * 1.3) : (p[1]! - .5) * track * (axes > .5 && axes < 1.5 ? 0 : 1)),
    ];
    const from = point(previous, time - elapsed), to = point(pointer, time);
    const dx = to[0] - from[0], dy = to[1] - from[1], distance = Math.hypot(dx * aspect, dy);
    const moving = elapsed > 0 && distance > .00009 && distance < .25;
    if (!state && !moving) return null;
    if (!state) {
      const initial = allocate(width, height, time);
      if (!initial) {
        supported = false;
        return null;
      }
      state = initial;
      layers.set(id, state);
    }
    state.time = time;
    if (elapsed <= 0) return state.ink[0].texture;
    state.age = moving ? 0 : state.age + elapsed;
    if (state.age > .7 + tail * 1.25) {
      drop(id);
      return null;
    }

    setup(width, height, aspect);
    gl.uniform1f(loc('swirl'), number('turbulence', .3) * 52);
    const steps = Math.ceil(elapsed * 36), dt = elapsed / steps;
    gl.uniform1f(loc('dt'), dt);
    const { velocity, ink } = state;
    const size = Math.max(0, number('size', .4));
    const inkRadius = .007 + .133 * size;
    const force = 2.5 + number('distortion', .25) * 5;
    const heading = (dx * aspect + .42 * dy) / Math.max(.0001, distance);
    const hue = Math.min(1, Math.max(0, (heading - .13) / .78));
    const light = Math.min(1, distance / elapsed * 2.8) * tail * dt * 34;
    const release = Math.min(1, state.age / .28) * (1 - .52 * tail);
    for (let i = 0; i < steps; i++) {
      if (moving) {
        const setback = inkRadius * .45 / distance;
        const a = i / steps - setback, b = (i + 1) / steps - setback;
        gl.uniform2f(loc('start'), from[0] + dx * a, from[1] + dy * a);
        gl.uniform2f(loc('end'), from[0] + dx * b, from[1] + dy * b);
        gl.uniform1f(loc('phase'), time - elapsed + i * dt);
        gl.uniform1f(loc('radius'), inkRadius * .92);
        gl.uniform2f(loc('deposit'), dx * width * force / steps, dy * height * force / steps);
        advance(velocity, 0);
        gl.uniform1f(loc('radius'), inkRadius);
        gl.uniform2f(loc('deposit'), light * hue, light * (1 - hue));
        advance(ink, 7);
      }
      project(state, 10);
      gl.uniform1f(loc('decay'), 4.1);
      advance(velocity, 1);
      gl.uniform1f(loc('decay'), 11.4 - 8.7 * tail + 2.8 * release);
      advance(ink, 1, ink[0], velocity[0]);
    }
    return ink[0].texture;
  }

  function prepareSimulation(
    id: string, time: number, pointer: Point | null, burstCount: number,
    params: Record<string, FxParamValue>, aspect: number, hold = false,
  ) {
    const setting = (key: string, fallback: number, min: number, max: number) => {
      const value = params[key];
      return typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
    };
    const resolution = setting('simulationResolution', 128, 32, 256);
    const quality = setting('quality', 1024, 128, 1024);
    function dimensions(shortEdge: number, longestAllowed: number) {
      const ratio = Math.max(aspect, 1 / aspect);
      const small = Math.min(shortEdge, longestAllowed / ratio);
      return [Math.max(1, Math.round(small * Math.max(1, aspect))), Math.max(1, Math.round(small * Math.max(1, 1 / aspect)))] as const;
    }
    const [width, height] = dimensions(resolution, 512);
    const [dyeWidth, dyeHeight] = dimensions(quality, 2048);
    if (!ensureProgram()) return null;
    setup(width, height, aspect);
    let state = layers.get(id);
    if (state && time < state.time) {
      drop(id);
      state = undefined;
    }
    const elapsed = state ? Math.min(1 / 30, time - state.time) : 0;
    const needsSeed = !state;
    if (!state || state.ink[0].width !== dyeWidth || state.ink[0].height !== dyeHeight
        || state.velocity[0].width !== width || state.velocity[0].height !== height) {
      const resized = allocate(width, height, time, dyeWidth, dyeHeight);
      if (!resized) return null;
      if (state) {
        draw(10, resized.ink[0], state.ink[0]);
        draw(10, resized.velocity[0], state.velocity[0]);
        resized.bursts = state.bursts;
        resized.pointer = state.pointer;
        drop(id);
      }
      state = resized;
      layers.set(id, state);
    }
    state.time = time;
    const { velocity, ink, lighting } = state;
    const colorful = params.colorful !== 0;
    const selected = typeof params.dyeColor === 'string' ? params.dyeColor : '#5aaeff';
    const fixedColor = rgba?.(selected) ?? [90 / 255, 174 / 255, 1];
    const hue = (turn: number) => [0, 4, 2].map(offset => Math.max(0, Math.min(1, Math.abs((turn * 6 + offset) % 6 - 3) - 1)));
    const radius = Math.sqrt(setting('splatRadius', .25, .01, 1) / 100 * Math.max(aspect, 1));
    const splatForce = setting('splatForce', 6000, 0, 12000);

    function splat(from: Point, to: Point, vx: number, vy: number, color: number[], strength: number) {
      gl.uniform2f(loc('start'), from[0], from[1]);
      gl.uniform2f(loc('end'), to[0], to[1]);
      gl.uniform1f(loc('radius'), radius);
      gl.uniform3f(loc('deposit'), vx, vy, 0);
      advance(velocity, 7);
      gl.uniform3f(loc('deposit'), color[0]! * strength, color[1]! * strength, color[2]! * strength);
      advance(ink, 7);
    }

    // A fixed initial seed gives the editor, library and exports the same opening image.
    const bursts = (needsSeed ? 1 : 0) + Math.min(4, burstCount);
    for (let i = 0; i < bursts; i++) {
      let seed = 0x36c95d9f ^ Math.imul(++state.bursts, 0x9e3779b9);
      const random = () => {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        return (seed >>> 0) / 4294967296;
      };
      const count = 5 + Math.floor(random() * 20);
      for (let j = 0; j < count; j++) {
        const point: Point = [.06 + random() * .88, .06 + random() * .88];
        const vx = (random() - .5) * splatForce / 6, vy = (random() - .5) * splatForce / 6;
        splat(point, point, vx, vy, colorful ? hue(random()) : fixedColor, 1.5);
      }
      state.lightingDirty = true;
    }

    if (pointer) {
      const from = state.pointer ?? pointer;
      const dx = pointer[0] - from[0], dy = pointer[1] - from[1];
      const distance = Math.hypot(dx * aspect, dy);
      if (!state.pointer || distance > .0001) {
        const color = colorful ? hue((Math.floor(time * 10) * .618034 + .55) % 1) : fixedColor;
        const impulse = Math.min(1, .2 / Math.max(.001, distance)) * splatForce;
        splat(from, pointer, dx * Math.min(1, aspect) * impulse, dy / Math.max(1, aspect) * impulse,
          color, Math.min(.34, .12 + distance * 2));
        state.lightingDirty = true;
      }
    }
    state.pointer = pointer;

    if (elapsed > 0 && !hold && params.paused !== 1) {
      gl.uniform1f(loc('dt'), elapsed);
      gl.uniform1f(loc('swirl'), setting('vorticity', 30, 0, 50));
      project(state, 20, setting('pressure', .8, 0, 1));
      gl.uniform1f(loc('decay'), setting('velocityDiffusion', .2, 0, 4));
      advance(velocity, 1);
      gl.uniform1f(loc('decay'), setting('densityDiffusion', 1, 0, 4));
      advance(ink, 1, ink[0], velocity[0]);
      state.lightingDirty = true;
    }
    const threshold = params.bloom !== 0 ? setting('bloomThreshold', .6, 0, 1) : -1;
    const rayWeight = params.sunrays !== 0 ? setting('sunraysWeight', 1, .3, 1) : 0;
    const lightingSettings = `${threshold}/${rayWeight}`;
    if (lighting && (threshold >= 0 || rayWeight > 0) && (state.lightingDirty || state.lightingSettings !== lightingSettings)) {
      gl.uniform1f(loc('bloomThreshold'), threshold);
      gl.uniform1f(loc('rayWeight'), rayWeight);
      draw(9, lighting, ink[0]);
      state.lightingSettings = lightingSettings;
      state.lightingDirty = false;
    }
    return { dye: ink[0].texture, lighting: lighting?.texture };
  }

  return {
    prepare, prepareSimulation,
    prune(ids: Set<string>) { for (const id of layers.keys()) if (!ids.has(id)) drop(id); },
    dispose() {
      for (const id of layers.keys()) drop(id);
      if (program) gl.deleteProgram(program);
      program = null;
    },
  };
}
