import { expect, it, vi } from "vitest";
import { openEmpTransport, type LocalServiceApi } from "../../integrations/emp/transport";
import { empTheme } from "../../integrations/emp/theme";
import { validatePluginManifest } from "./manifest";
import manifest from "../../integrations/emp/orion-plugin.json";
it("declares EMP as a sandbox app with one named local service", () => {
  expect(validatePluginManifest(manifest).ok).toBe(true);
  expect(validatePluginManifest({ ...manifest, permissions: ["localService:shell"] }).ok).toBe(false);
});
it("serializes sends, relays events, and detaches once on remote failure", async () => {
  let message!: (value: unknown) => void, closed!: (reason?: string) => void;
  const detachMessage = vi.fn(), detachClose = vi.fn();
  const api: LocalServiceApi = { open: vi.fn(async () => "handle"), close: vi.fn(async () => {}), send: vi.fn(async () => {}),
    onMessage: (_channel, cb) => { message = cb; return detachMessage; }, onClose: (_channel, cb) => { closed = cb; return detachClose; } };
  const transport = await openEmpTransport(api);
  const got = vi.fn(), end = vi.fn(); transport.onMessage(got); transport.onClose(end);
  transport.send({ id: 1 }); transport.send({ id: 2 });
  await vi.waitFor(() => expect(api.send).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api.send).mock.calls.map(c => c[1])).toEqual([{ id: 1 }, { id: 2 }]);
  message({ event: "chunk" }); expect(got).toHaveBeenCalledWith({ event: "chunk" });
  closed("restart"); transport.close(); message({ event: "stale" });
  expect(end).toHaveBeenCalledExactlyOnceWith({ reason: "restart" });
  expect(got).toHaveBeenCalledOnce(); expect(detachMessage).toHaveBeenCalledOnce(); expect(detachClose).toHaveBeenCalledOnce(); expect(api.close).toHaveBeenCalledOnce();
});
it("maps appearance to EMP tokens and returns its own appearance in Original", () => {
  const input = { mode: "orion", colors: { text: "#111", accent: "#ffff00", onAccent: "#111", background: "#fff" }, radii: { small: 2, medium: 3, large: 5 } };
  expect(empTheme(input)).toMatchObject({ "--emp-color-background": "#fff", "--emp-color-text": "#111", "--emp-color-accent": "#ffff00", "--emp-color-send": "#ffff00", "--emp-color-on-send": "#111", "--emp-radius-medium": "3px" });
  expect(empTheme({ ...input, mode: "original" })).toEqual({});
});
it("uses live Studio surface roles and restores opaque fills with reduced transparency", () => {
  const input = { mode: "orion", colors: { background: "#102030", panel: "#203040", raised: "#304050", accent: "#ffff00", onAccent: "#111111" },
    radii: { small: 2, medium: 3, large: 5 }, surfaces: { reading: "rgba(16, 32, 48, .14)", navigation: "rgba(16, 32, 48, .105)", raised: "rgba(32, 48, 64, .24)", transient: "rgba(32, 48, 64, .9)", control: "rgba(32, 48, 64, .24)" } };
  expect(empTheme(input)).toMatchObject({ "--emp-color-background": input.surfaces.reading, "--emp-color-panel": input.surfaces.navigation,
    "--emp-color-raised": input.surfaces.raised, "--emp-color-overlay": input.surfaces.transient, "--emp-orion-control": input.surfaces.control });
  expect(empTheme({ ...input, reduceTransparency: true })).toMatchObject({ "--emp-color-background": input.colors.background,
    "--emp-color-panel": input.colors.panel, "--emp-color-overlay": input.colors.panel, "--emp-orion-control": input.colors.raised });
  expect(empTheme({ ...input, colors: { ...input.colors, accent: "#e39ac0" } })["--emp-color-send"]).toBe("#e39ac0");
});
