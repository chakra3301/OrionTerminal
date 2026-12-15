// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { EventCallback } from "@tauri-apps/api/event";
import { ipc } from "@/lib/ipc";
import { internalActionRegistry } from "@/plugins/internalActionRegistry";
import { EventBridge } from "./EventBridge";
import { registerStream, useAppChat } from "@/store/appChatStore";
import { beginUiRun, currentUiRun } from "@/features/agents/uiActionRuns";

const { subscriptions } = vi.hoisted(() => ({ subscriptions: new Map<string, {
  handle: EventCallback<unknown>;
  ready: () => void;
  unlisten: ReturnType<typeof vi.fn>;
}[]>() }));

vi.mock("@tauri-apps/api/event", async (original) => ({
  ...await original<typeof import("@tauri-apps/api/event")>(),
  listen: (name: string, handle: EventCallback<unknown>) => new Promise<() => void>((resolve) => {
    const unlisten = vi.fn();
    subscriptions.set(name, [...subscriptions.get(name) ?? [], { handle, unlisten, ready: () => resolve(unlisten) }]);
  }),
}));

it("executes a native tool request once when subscriptions finish after Strict Mode cleanup", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  const reply = vi.spyOn(ipc, "uiBridgeRespond").mockResolvedValue(undefined);
  const edit = vi.fn(() => ({ applied: 1 }));
  const contribution = internalActionRegistry.register("test", { id: "test_edit", handle: edit });
  try {
    await act(async () => root.render(<StrictMode><EventBridge /></StrictMode>));
    const listeners = subscriptions.get("ui:action")!;
    expect(listeners).toHaveLength(2);
    await act(async () => {
      for (const listener of listeners) {
        listener.handle({ event: "ui:action", id: 1, payload: {
          requestId: "req-1", expiresAt: Date.now() + 10_000, kind: "test_edit", payload: {},
        } });
      }
      for (const entries of subscriptions.values()) for (const entry of entries) entry.ready();
    });
    expect(edit).toHaveBeenCalledOnce();
    expect(reply).toHaveBeenCalledExactlyOnceWith("req-1", true, { applied: 1 }, null);
    expect(listeners[0]!.unlisten).toHaveBeenCalledOnce();
    expect(listeners[1]!.unlisten).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    contribution.dispose();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
  expect(subscriptions.get("ui:action")![1]!.unlisten).toHaveBeenCalledOnce();
});

it("routes standalone XDesign requests before Studio plugin settings are loaded", async () => {
  subscriptions.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  const reply = vi.spyOn(ipc, "uiBridgeRespond").mockResolvedValue(undefined);
  const contribution = internalActionRegistry.register("test", {
    id: "xdesign_get_canvas",
    handle: () => ({ shapes: [] }),
  });
  try {
    await act(async () => root.render(<EventBridge xdesignOnly />));
    await act(async () => {
      for (const entries of subscriptions.values()) for (const entry of entries) entry.ready();
      const emit = subscriptions.get("ui:action")![0]!.handle;
      for (const kind of ["xdesign_get_canvas", "open_note"]) {
        emit({ event: "ui:action", id: 1, payload: {
          requestId: kind, expiresAt: Date.now() + 10_000, kind, payload: {},
        } });
      }
    });
    expect(reply).toHaveBeenCalledWith("xdesign_get_canvas", true, { shapes: [] }, null);
    expect(reply).toHaveBeenCalledWith("open_note", false, null, "This action is unavailable in XDesign.");
  } finally {
    await act(async () => root.unmount());
    contribution.dispose();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("reports streamed canvas edits only after the project is saved", async () => {
  subscriptions.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  const projects = await import("@/apps/xdesign/projectsStore");
  const { bindDesignPartnerRun, designPartnerCanvas } = await import("@/apps/xdesign/designPartnerRecovery");
  const prior = projects.useXDProjects.getState();
  projects.useXDProjects.setState({ activeId: "canvas-receipt-fixture", transitioning: false });
  let finishSave!: () => void;
  const save = vi.spyOn(projects, "flushActive").mockImplementation(() => new Promise(resolve => { finishSave = resolve; }));
  const reply = vi.spyOn(ipc, "uiBridgeRespond").mockResolvedValue(undefined);
  const outcome = { applied: 1, results: [{ ok: true }, { ok: false }] };
  const contribution = internalActionRegistry.register("test", { id: "xdesign_apply", handle: () => outcome });
  const onEdit = vi.fn();
  const stop = beginUiRun("canvas-receipt");
  const unbind = bindDesignPartnerRun("canvas-receipt", designPartnerCanvas(), onEdit);
  try {
    await act(async () => root.render(<EventBridge xdesignOnly />));
    await act(async () => {
      for (const entries of subscriptions.values()) for (const entry of entries) entry.ready();
      subscriptions.get("ui:action")![0]!.handle({ event: "ui:action", id: 1, payload: {
        requestId: "canvas-save", kind: "xdesign_apply", runId: currentUiRun("canvas-receipt"), payload: {},
      } });
    });
    expect(save).toHaveBeenCalledOnce();
    expect(onEdit.mock.calls).toEqual([["start"]]);
    expect(reply).not.toHaveBeenCalled();
    await act(async () => finishSave());
    expect(onEdit.mock.calls).toEqual([["start"], [{ applied: 1, failed: 1 }]]);
    expect(reply).toHaveBeenCalledWith("canvas-save", true, outcome, null);
  } finally {
    await act(async () => root.unmount());
    unbind();
    stop();
    contribution.dispose();
    projects.useXDProjects.setState(prior);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it.each([0, 1])("waits for connector exit code %s before settling the Archives turn", async code => {
  subscriptions.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  const chatId = "archives-queue-test";
  const store = useAppChat.getState();
  store.newThread("archives");
  store.beginAssistant("archives", chatId);
  registerStream(chatId, "archives");
  try {
    await act(async () => root.render(<EventBridge />));
    for (const entries of subscriptions.values()) for (const entry of entries) entry.ready();
    subscriptions.get("claude:event")![0]!.handle({
      event: "claude:event", id: 1, payload: { chatId, event: { type: "result", total_cost_usd: 2 } },
    });
    expect(useAppChat.getState().threads.archives.running).toBe(true);
    subscriptions.get("claude:exit")![0]!.handle({
      event: "claude:exit", id: 2, payload: { chatId, code, error: null },
    });
    expect(useAppChat.getState().threads.archives).toMatchObject({
      running: false, totalCostUsd: 2, error: code === 0 ? null : "The selected model exited early.",
    });
  } finally {
    await act(async () => root.unmount());
    store.newThread("archives");
    vi.unstubAllGlobals();
  }
});

it("keeps late events from a previous Archives conversation out of the active one", async () => {
  subscriptions.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  const store = useAppChat.getState();
  store.newThread("archives");
  store.beginAssistant("archives", "previous-stream");
  registerStream("previous-stream", "archives");
  store.newThread("archives");
  store.beginAssistant("archives", "current-stream");
  try {
    await act(async () => root.render(<EventBridge />));
    for (const entries of subscriptions.values()) for (const entry of entries) entry.ready();
    subscriptions.get("claude:exit")![0]!.handle({
      event: "claude:exit", id: 1, payload: { chatId: "previous-stream", code: 1, error: "Old failure" },
    });
    expect(useAppChat.getState().threads.archives).toMatchObject({
      activeStreamId: "current-stream", running: true, error: null,
    });
  } finally {
    await act(async () => root.unmount());
    store.newThread("archives");
    vi.unstubAllGlobals();
  }
});

it.each(["archives", "xdesign"] as const)("acknowledges native steering for the active %s conversation", async app => {
  subscriptions.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  const store = useAppChat.getState();
  store.newThread(app);
  const chatId = useAppChat.getState().threads[app].threadId;
  store.appendUser(app, "Draft the brief");
  const promptId = useAppChat.getState().threads[app].messages[0]!.id;
  const reply = store.beginAssistant(app, chatId);
  registerStream(chatId, app);
  try {
    await act(async () => root.render(<EventBridge />));
    for (const entries of subscriptions.values()) for (const entry of entries) entry.ready();
    const event = (type: string, text?: string) => subscriptions.get("claude:event")![0]!.handle({
      event: "claude:event", id: 1, payload: { chatId, event: { type, text } },
    });
    expect(store.queueSteering(app, chatId, "Use sentence case")).toBe(false);
    event("runtime_ready");
    expect(store.queueSteering(app, chatId, "Use sentence case")).toBe(true);
    event("steering", "Use sentence case");
    expect(useAppChat.getState().threads[app].messages).toMatchObject([
      { id: promptId, content: "Draft the brief" },
      { role: "user", content: "Use sentence case", steering: true },
      { id: reply, pending: true },
    ]);
    expect(store.queueSteering(app, chatId, "Keep the original title")).toBe(true);
    event("result");
    expect(useAppChat.getState().threads[app]).toMatchObject({ steeringReady: false, unsentSteering: "Keep the original title" });
  } finally {
    store.newThread(app);
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("forwards delegated lookups and excerpts only to the live run with the editor enabled", async () => {
  subscriptions.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  const { usePluginManager } = await import("@/store/pluginManagerStore");
  const { bindCodeTask } = await import("@/features/rosie/codeTaskRuns");
  const prior = usePluginManager.getState();
  const stop = beginUiRun("inactive-project");
  const runId = currentUiRun("inactive-project");
  const handler = vi.fn(async (_kind, payload, guard) => { guard(); return payload; });
  const unbind = bindCodeTask("inactive-project", handler);
  const reply = vi.spyOn(ipc, "uiBridgeRespond").mockResolvedValue(undefined);
  try {
    await act(async () => root.render(<EventBridge />));
    for (const entries of subscriptions.values()) for (const entry of entries) entry.ready();
    const emit = (requestId: string, payload: object) => subscriptions.get("ui:action")![0]!.handle({
      event:"ui:action",id:1,payload:{kind:"code_read_file",requestId,runId,payload},
    });
    usePluginManager.setState({hydrated:true,disabledIds:[]});
    const lookup = {symbol:"FxEditor"};
    const excerpt = {path:"editor.tsx",startLine:12,revision:"original"};
    await act(async () => { emit("lookup", lookup); emit("range", excerpt); });
    expect(reply).toHaveBeenCalledWith("lookup", true, lookup, null);
    expect(reply).toHaveBeenCalledWith("range", true, excerpt, null);
    usePluginManager.setState({disabledIds:["@orion/editor"]});
    await act(async () => emit("disabled",lookup));
    expect(reply).toHaveBeenCalledWith("disabled",false,null,expect.stringMatching(/disabled/));
    stop();
    await act(async () => emit("expired",lookup));
    expect(reply).toHaveBeenCalledWith("expired",false,null,expect.stringMatching(/ended|cancelled/));
    expect(handler).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    unbind(); stop(); usePluginManager.setState(prior);
    vi.restoreAllMocks(); vi.unstubAllGlobals();
  }
});
