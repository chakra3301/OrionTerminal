import { describe, expect, it, vi } from "vitest";
import { LocalServiceSession, navigateEmpThread, type LocalServiceEvent } from "./localServiceSession";

function fixture(visible = false, pluginId = "com.orion.emp") {
  let receive!: (event: LocalServiceEvent) => void;
  let active = true;
  const broker = {
    pluginLocalServiceOpen: vi.fn(async (_plugin: string, _service: string, cb: typeof receive) => { receive = cb; return "opaque-channel"; }),
    pluginLocalServiceSend: vi.fn(async () => {}), pluginLocalServiceClose: vi.fn(async () => {}),
  };
  const publish = vi.fn();
  const session = new LocalServiceSession(pluginId, broker, () => active, publish, visible);
  return { session, broker, publish, receive: (event: LocalServiceEvent) => receive(event), disable: () => { active = false; } };
}
describe("frame-owned local services", () => {
  it("delivers a selected thread to the connected EMP app frame only", async () => {
    const background = fixture();
    const other = fixture(true, "com.example.other");
    const emp = fixture(true);
    const frames = [background, other, emp];
    try {
      const opening = navigateEmpThread("saved-thread");
      for (const frame of frames) await frame.session.call("localService.open", { service: "emp" });
      for (const frame of frames) {
        await frame.session.call("localService.send", { channel: "opaque-channel", message: { id: 1, method: "threads.list" } });
      }
      await opening;
      expect(background.publish).not.toHaveBeenCalled();
      expect(other.publish).not.toHaveBeenCalled();
      expect(emp.publish).toHaveBeenCalledExactlyOnceWith({
        channel: "opaque-channel", type: "message",
        message: { jsonrpc: "2.0", method: "ui.openThread", params: { threadId: "saved-thread" } },
      });
      expect(emp.broker.pluginLocalServiceSend).toHaveBeenCalledOnce();
    } finally {
      for (const frame of frames) frame.session.dispose();
    }
  });
  it("forwards native messages only to the active frame and closes channels on teardown", async () => {
    const f = fixture();
    await f.session.call("localService.open", { service: "emp" });
    f.receive({ channel: "opaque-channel", type: "message", message: { id: 1 } });
    expect(f.publish).toHaveBeenCalledOnce();
    f.session.dispose();
    f.receive({ channel: "opaque-channel", type: "message", message: { id: 2 } });
    expect(f.publish).toHaveBeenCalledOnce();
    expect(f.broker.pluginLocalServiceClose).toHaveBeenCalledWith("com.orion.emp", "opaque-channel");
  });
  it("cannot send or close another frame's handle", async () => {
    const f = fixture();
    await expect(f.session.call("localService.send", { channel: "foreign", message: {} })).rejects.toThrow("this frame");
    expect(f.broker.pluginLocalServiceSend).not.toHaveBeenCalled();
    await expect(f.session.call("localService.open", { service: "shell" })).rejects.toThrow("Unknown");
  });
  it("closes an opening connection when its frame disappears before the native reply", async () => {
    const f = fixture(); let finish!: (channel: string) => void;
    f.broker.pluginLocalServiceOpen.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const opening = f.session.call("localService.open", { service: "emp" });
    f.session.dispose(); finish("late");
    await expect(opening).rejects.toThrow("closed while connecting");
    expect(f.broker.pluginLocalServiceClose).toHaveBeenCalledWith("com.orion.emp", "late");
  });
  it("drops revoked/version-stale events and refuses subsequent sends", async () => {
    const f = fixture(); await f.session.call("localService.open", { service: "emp" });
    f.disable(); f.receive({ channel: "opaque-channel", type: "message", message: "late" });
    expect(f.publish).not.toHaveBeenCalled();
    await expect(f.session.call("localService.send", { channel: "opaque-channel", message: {} })).rejects.toThrow("no longer active");
    f.session.dispose();
  });
  it("retires closed handles and keeps ordinary sends scoped to the plugin", async () => {
    const f = fixture(); await f.session.call("localService.open", { service: "emp" });
    await f.session.call("localService.send", { channel: "opaque-channel", message: { id: 3 } });
    expect(f.broker.pluginLocalServiceSend).toHaveBeenCalledWith("com.orion.emp", "opaque-channel", { id: 3 });
    f.receive({ channel: "opaque-channel", type: "closed", reason: "unavailable" });
    await expect(f.session.call("localService.send", { channel: "opaque-channel", message: {} })).rejects.toThrow("this frame");
  });
});
