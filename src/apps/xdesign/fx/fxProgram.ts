/** Uniform values belong to a linked WebGL program. They survive switching
 * programs and framebuffers. Store the last uploaded values here, never per
 * layer (multiple layers can draw with the same shader in a single frame). */
export class FxProgram {
  // The exported HTML player embeds this class verbatim. Explicit assignments
  // keep the constructor independent of bundler-generated field helpers.
  declare private readonly gl: WebGL2RenderingContext;
  declare readonly program: WebGLProgram;
  declare private readonly locations: Map<string, WebGLUniformLocation | null>;
  declare private readonly scalars: Map<string, number>;
  declare private readonly vectors: Map<string, number[]>;
  declare private readonly inputs: Map<string, string>;

  constructor(gl: WebGL2RenderingContext, program: WebGLProgram) {
    this.gl = gl;
    this.program = program;
    this.locations = new Map();
    this.scalars = new Map();
    this.vectors = new Map();
    this.inputs = new Map();
  }

  private location(name: string) {
    let location = this.locations.get(name);
    if (location === undefined) {
      location = this.gl.getUniformLocation(this.program, name);
      this.locations.set(name, location);
    }
    return location;
  }

  /** Skip parsing static colors and gradients. Vector controls can be mutated
   * in place, so they go through the component comparisons below. */
  changed(name: string, value: unknown) {
    if (typeof value !== "string") { this.inputs.delete(name); return true; }
    if (this.inputs.get(name) === value) return false;
    this.inputs.set(name, value);
    return true;
  }

  float(name: string, value: number) {
    if (this.scalars.get(name) === value) return;
    this.scalars.set(name, value);
    const location = this.location(name);
    if (location !== null) this.gl.uniform1f(location, value);
  }

  int(name: string, value: number) {
    if (this.scalars.get(name) === value) return;
    this.scalars.set(name, value);
    const location = this.location(name);
    if (location !== null) this.gl.uniform1i(location, value);
  }

  pair(name: string, x: number, y: number) {
    const location = this.location(name);
    if (location === null) return;
    const last = this.vectors.get(name);
    if (last) {
      if (last[0] === x && last[1] === y) return;
      last[0] = x; last[1] = y;
    } else this.vectors.set(name, [x, y]);
    this.gl.uniform2f(location, x, y);
  }

  /** Keep a value copy for shared scratch vectors (e.g. pointer, crop, masks). */
  vector(name: string, values: number[] | Float32Array, width: 1 | 2 | 3 | 4 | 9) {
    const location = this.location(name);
    if (location === null) return;
    const last = this.vectors.get(name);
    if (last && last.length === values.length) {
      let dirty = false;
      for (let i = 0; i < values.length; i++) {
        if (last[i] !== values[i]) { last[i] = values[i]!; dirty = true; }
      }
      if (!dirty) return;
    } else this.vectors.set(name, Array.from(values));
    switch (width) {
      case 1: this.gl.uniform1fv(location, values); break;
      case 2: this.gl.uniform2fv(location, values); break;
      case 3: this.gl.uniform3fv(location, values); break;
      case 4: this.gl.uniform4fv(location, values); break;
      case 9: this.gl.uniformMatrix3fv(location, false, values); break;
    }
  }
}
