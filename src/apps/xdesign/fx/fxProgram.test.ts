import { expect, it, vi } from "vitest";
import { FxProgram } from "./fxProgram";

function setup() {
  const gl = {
    getUniformLocation: vi.fn((_, name: string) => name === "unused" ? null : name),
    uniform1f: vi.fn(), uniform1i: vi.fn(), uniform2f: vi.fn(), uniform2fv: vi.fn(),
    uniform3fv: vi.fn(), uniform4fv: vi.fn(), uniformMatrix3fv: vi.fn(),
  };
  const create = () => new FxProgram(gl as unknown as WebGL2RenderingContext, {} as WebGLProgram);
  return { gl, create, program: create() };
}

it("caches locations, including absent ones, per linked program", () => {
  const { gl, program, create } = setup();
  for (let i = 0; i < 10; i++) {
    program.int("tex", 0);
    program.float("unused", i);
    program.pair("size", 200, 150);
  }
  expect(gl.getUniformLocation).toHaveBeenCalledTimes(3);
  expect(gl.uniform1i).toHaveBeenCalledTimes(1);
  expect(gl.uniform2f).toHaveBeenCalledTimes(1);
  expect(gl.uniform1f).not.toHaveBeenCalled();
  create().int("tex", 0);
  expect(gl.uniform1i).toHaveBeenCalledTimes(2);
});

it("restores the first layer's uniforms after another layer uses the same program", () => {
  const { gl, program } = setup();
  for (const value of [0, 0, .5, 0]) program.float("opacity", value);
  expect(gl.uniform1f.mock.calls.map(([, n]) => n)).toEqual([0, .5, 0]);
  expect(program.changed("gradient", "a")).toBe(true);
  expect(program.changed("gradient", "a")).toBe(false);
  expect(program.changed("gradient", [1, 0])).toBe(true);
  expect(program.changed("gradient", "a")).toBe(true);
});

it("snapshots mutable vectors and matrices before reusing scratch space", () => {
  const { gl, program } = setup();
  const values = new Float32Array([1, 2, 3, 4]);
  const matrix = new Float32Array(9);
  for (const n of [1, 1, 2, 2]) {
    values[0] = matrix[8] = n;
    program.vector("crop", values, 4);
    program.vector("transform", matrix, 9);
    program.vector("color", [0, 1, 2], 3);
  }
  expect(gl.uniform4fv).toHaveBeenCalledTimes(2);
  expect(gl.uniformMatrix3fv).toHaveBeenCalledTimes(2);
  expect(gl.uniform3fv).toHaveBeenCalledTimes(1);
});

it("runs outside the module when serialized for standalone HTML", () => {
  const PlayerProgram = new Function("return (" + FxProgram.toString() + ")")() as typeof FxProgram;
  const { gl } = setup();
  const player = new PlayerProgram(gl as unknown as WebGL2RenderingContext, {} as WebGLProgram);
  player.float("opacity", 0.25);
  player.float("opacity", 0.25);
  expect(gl.getUniformLocation).toHaveBeenCalledTimes(1);
  expect(gl.uniform1f).toHaveBeenCalledTimes(1);
});
