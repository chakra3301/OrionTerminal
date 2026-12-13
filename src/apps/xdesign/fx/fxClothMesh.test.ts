import { describe, expect, it, vi } from "vitest";
import { CLOTH_MESH_VERSION, createFxClothMesh } from "./fxClothMesh";
import { buildEmbedHtml } from "./fxExport";
import { defaultParams, emptyScene, type FxLayer } from "./fxModel";
import { FxProgram } from "./fxProgram";
import { fxEffect } from "./fxRegistry";
import { fxRuntime } from "./fxRuntime";
import { createFxSimulation } from "./fxSimulation";
import { sanitizeScene } from "./fxStore";

function cloth(): FxLayer {
  return { id: "fabric", effectId: "clothPhysics", name: "Cloth", opacity: 1,
    params: { ...defaultParams(fxEffect("clothPhysics")!), mode: 0 } };
}

function setup(linked = true) {
  const api = {
    createProgram: () => ({}), createBuffer: () => ({}), createVertexArray: () => ({}), createShader: () => ({}),
    shaderSource: vi.fn(), compileShader: vi.fn(), attachShader: vi.fn(), linkProgram: vi.fn(),
    getProgramParameter: () => linked, getUniformLocation: () => null,
    createFramebuffer: () => ({}), createTexture: vi.fn(() => ({})), bindTexture: vi.fn(),
    texImage2D: vi.fn(), texParameteri: vi.fn(), checkFramebufferStatus: vi.fn(() => 1),
    FRAMEBUFFER_COMPLETE: 1, framebufferTexture2D: vi.fn(), bindFramebuffer: vi.fn(),
    bindVertexArray: vi.fn(), vertexAttribPointer: vi.fn(), bindBuffer: vi.fn(),
    enableVertexAttribArray: vi.fn(), bufferData: vi.fn(), bufferSubData: vi.fn(),
    activeTexture: vi.fn(), pixelStorei: vi.fn(), viewport: vi.fn(), useProgram: vi.fn(),
    clear: vi.fn(), clearColor: vi.fn(), drawElements: vi.fn(), deleteShader: vi.fn(),
    deleteTexture: vi.fn(), deleteFramebuffer: vi.fn(), deleteBuffer: vi.fn(),
    deleteVertexArray: vi.fn(), deleteProgram: vi.fn(),
  };
  const sim = createFxSimulation();
  const gl = api as unknown as WebGL2RenderingContext;
  const quad = {} as WebGLVertexArrayObject;
  const layer = cloth(), asset = document.createElement("canvas"), target = {} as WebGLTexture;
  const factory = new Function("return (" + createFxClothMesh.toString() + ")")() as typeof createFxClothMesh;
  const mesh = factory(gl, quad, {} as WebGLTexture, FxProgram, sim.grid);
  const advance = vi.fn(() => sim.step(layer, 0, [.5, .5], 0).cloth);
  const draw = (width = 432, source = asset) => mesh!.draw(layer, target, source, width, 280, fxRuntime.rgba, advance);
  return { api, quad, draw, mesh, advance, target, layer };
}

describe("cloth surface", () => {
  it("keeps the indexed renderer out of older scenes and unrelated exports", () => {
    const layer = cloth();
    expect(layer.params.renderVersion).toBe(CLOTH_MESH_VERSION);
    const scene = { ...emptyScene(), layers: [layer] };
    expect(buildEmbedHtml(scene, {})).toContain("gl_VertexID % stride");
    expect(buildEmbedHtml(emptyScene(), {})).not.toContain("gl_VertexID % stride");
    for (const version of [3, 2, 1, undefined]) {
      if (version) layer.params.renderVersion = version;
      else delete layer.params.renderVersion;
      const old = sanitizeScene(scene);
      expect(old.layers[0]!.params.renderVersion).toBe(version ?? 1);
      expect(buildEmbedHtml(old, {})).not.toContain("gl_VertexID % stride");
    }
  });
  it("submits 800 triangles in one draw and retains the media and static index buffer", () => {
    const { api, draw, mesh, quad } = setup();
    for (let i = 0; i < 12; i++) {
      expect(draw()).toBe(true);
      mesh!.prune();
    }
    expect(api.drawElements).toHaveBeenCalledTimes(12);
    expect(api.drawElements.mock.calls[0]![1]).toBe(2400);
    const ids = api.bufferData.mock.calls[0]![1] as Uint16Array;
    expect(ids.length).toBe(2400);
    expect(Math.max(...ids)).toBe(440);
    expect(api.bufferSubData).toHaveBeenCalledTimes(12);
    const data = api.bufferSubData.mock.calls[0]![2] as Float32Array;
    expect(data.length).toBe(441 * 5);
    expect(data.every(Number.isFinite)).toBe(true);
    expect(api.bufferSubData.mock.calls[11]![2]).toBe(data);
    expect(api.bindVertexArray.mock.calls.at(-1)![0]).toBe(quad);
    expect(api.texImage2D).toHaveBeenCalledTimes(2);
    expect(api.deleteTexture).not.toHaveBeenCalled();
    mesh!.prune();
    expect(api.deleteTexture).toHaveBeenCalledTimes(1);
    expect(api.deleteFramebuffer).toHaveBeenCalledTimes(1);
  });
  it("retargets changed artwork, sizes and layers without deleting caller-owned textures", () => {
    const { api, draw, mesh, target, layer } = setup();
    draw();
    draw(432, document.createElement("canvas"));
    expect(api.texImage2D).toHaveBeenCalledTimes(3);
    draw(863);
    expect(api.deleteFramebuffer).toHaveBeenCalledTimes(1);
    layer.id = "another";
    layer.params.mode = 1;
    draw();
    mesh!.forget(layer.id);
    mesh!.dispose();
    expect(api.deleteTexture).toHaveBeenCalledTimes(2);
    expect(api.deleteTexture.mock.calls.some(([value]) => value === target)).toBe(false);
    expect(api.deleteFramebuffer).toHaveBeenCalledTimes(3);
    expect(api.deleteBuffer).toHaveBeenCalledTimes(2);
    expect(api.deleteVertexArray).toHaveBeenCalledOnce();
    expect(api.deleteProgram).toHaveBeenCalledOnce();
  });
  it("falls back before advancing physics when the framebuffer is unavailable", () => {
    const { api, draw, advance } = setup();
    api.checkFramebufferStatus.mockReturnValueOnce(0);
    expect(draw()).toBe(false);
    expect(advance).not.toHaveBeenCalled();
    expect(api.deleteFramebuffer).toHaveBeenCalledOnce();
    expect(draw()).toBe(true);
    expect(advance).toHaveBeenCalledOnce();
  });
  it("releases a failed pipeline immediately", () => {
    const { api, mesh } = setup(false);
    expect(mesh).toBeNull();
    expect(api.deleteShader).toHaveBeenCalledTimes(2);
    expect(api.deleteBuffer).toHaveBeenCalledTimes(2);
    expect(api.deleteProgram).toHaveBeenCalledOnce();
  });
});
