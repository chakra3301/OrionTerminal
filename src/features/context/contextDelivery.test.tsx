// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OrionClaudeRail } from "@/apps/orion/OrionClaudeRail";
import { saveFileBuffer } from "@/apps/orion/saveFileBuffer";
import type { ClaudeChatProps } from "@/components/ClaudeChat";
import type { DispatchSendArgs } from "@/features/agents/dispatchSend";
import { runInlineRequest } from "@/features/inlineEdit/runInlineRequest";
import type { CodeIndexChange, CodeChunkRow } from "@/lib/db";
import { hashText, serializeVector } from "@/lib/embeddings";
import { useChatStore } from "@/store/chatStore";
import { useInlineEditStore } from "@/store/inlineEditStore";
import { useProjectStore } from "@/store/projectStore";
import { useTabsStore } from "@/store/tabsStore";
import { startCodebaseIndexing } from "./codebaseIndexer";
import { autoCodebaseContext } from "./contextProviders";

const m = vi.hoisted(() => ({
  props: null as unknown, send: vi.fn(), inline: vi.fn(), read: vi.fn(), save: vi.fn(),
  chunks: vi.fn(), replace: vi.fn(), fileHash: vi.fn(), vector: () => new Float32Array(384).fill(0.05),
}));
vi.mock("@/lib/ipc", () => ({ ipc: { readFile: m.read, saveFileAtomic: m.save, inlineEditRun: m.inline } }));
vi.mock("@/lib/db", async original => ({
  ...await original<typeof import("@/lib/db")>(), logActivity: async () => {},
  listCodeChunks: m.chunks, getCodeFileHash: m.fileHash, replaceCodeChunks: m.replace,
}));
vi.mock("@/lib/embeddings", async original => ({
  ...await original<typeof import("@/lib/embeddings")>(),
  embed: async () => m.vector(), embedBatch: async (texts: string[]) => texts.map(m.vector),
}));
vi.mock("@/components/ClaudeChat", () => ({ ClaudeChat: (props: ClaudeChatProps) => { m.props = props; return null; } }));
vi.mock("@/features/agents/dispatchSend", () => ({
  dispatchAgentTurn: m.send, forgetDispatch: vi.fn(), toRuntimeHistory: () => [],
}));
vi.mock("@/features/intake/SkillTurnPicker", () => ({ SkillTurnPicker: () => null }));
vi.mock("@/store/modelPrefsStore", async () => ({ useModelPrefs: (await import("zustand")).create(() => ({ modelFor: () => "model" })) }));
vi.mock("@/lib/log", () => ({ log: { error: vi.fn(), warn: vi.fn() } }));
vi.mock("@/apps/orion/ptyTerminal", () => ({}));

const project = { id: "project", name: "test", root_path: "/project", last_opened_at: 0 };
const path = "/project/other.ts", source = "export const timeout = 15;", moved = "// header\n" + source;
const ctx = { path: "/project/current.ts", language: "typescript", selectionText: "timeout", selStart: 0,
  selEnd: 7, fullContent: "timeout", contextBefore: "", contextAfter: "" };
const query = "How long is the timeout?";
const props = () => m.props as ClaudeChatProps;
const inline = () => {
  useInlineEditStore.getState().show(ctx);
  useInlineEditStore.getState().startStream("edit", "edit");
  return runInlineRequest("edit", ctx, query, "timeout", false);
};
let root: Root, dispose: () => void, files: Map<string, string>;
beforeEach(async () => {
  vi.resetAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("crypto", webcrypto);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  useProjectStore.setState({ active: project });
  useChatStore.setState({ active: null, running: false });
  useChatStore.getState().newChat(project.id);
  useTabsStore.getState().markLoaded(path, source);
  files = new Map([[path, source], [ctx.path, "current file"]]);
  const rows: CodeChunkRow[] = await Promise.all([...files].map(async ([name, text]) => ({
    path: name.slice(9), chunk_idx: 0, start_line: 1, end_line: 1,
    hash: await hashText(text), vector: serializeVector(m.vector()),
  })));
  m.chunks.mockImplementation(async () => rows);
  m.fileHash.mockImplementation(async () => rows[0]!.hash);
  m.replace.mockImplementation(async (change: CodeIndexChange) => {
    if (change.kind !== "replace") throw new Error("expected saved source");
    const chunk = change.chunks[0]!;
    rows[0] = { ...rows[0]!, hash: change.hash, start_line: chunk.startLine, end_line: chunk.endLine, vector: chunk.vector };
    return "committed";
  });
  m.save.mockImplementation(async (name, text) => { files.set(name, text); });
  m.read.mockImplementation(async name => files.get(name));
  m.send.mockImplementation(async (args: DispatchSendArgs) => { args.onReady?.([]); useChatStore.getState().setRunning(false); });
  dispose = startCodebaseIndexing();
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(<OrionClaudeRail />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  dispose();
  useInlineEditStore.getState().reset();
  useProjectStore.setState({ active: null });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("sends and displays the same saved revision after reindex, excluding displaced lines and unsaved buffers", async () => {
  await act(async () => props().onSend(query));
  expect(m.send.mock.calls[0]![0].prompt).toContain(source);
  useTabsStore.getState().updateBuffer(path, moved);
  expect(await saveFileBuffer(path)).toBe(true);
  useTabsStore.getState().updateBuffer(path, "unsaved draft");
  await act(async () => props().onSend(query));
  await inline();
  expect(m.send.mock.calls[1]![0].prompt).not.toContain("other.ts");
  expect(props().messages.at(-1)?.pills?.map(p => p.label)).toEqual(["current.ts:1-1"]);
  expect(m.inline.mock.calls[0]![2].extraContext).toBeUndefined();
  expect(m.chunks).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1500);
  await vi.waitFor(() => expect(m.replace).toHaveBeenCalledOnce());
  await act(async () => props().onSend(query));
  await inline();
  expect(m.send.mock.calls[2]![0].prompt).toContain('name="other.ts:1-2">\n' + moved);
  expect(m.send.mock.calls[2]![0].prompt).not.toContain("unsaved draft");
  expect(props().messages.at(-1)?.pills?.[0]).toMatchObject({ label: "other.ts:1-2", preview: moved });
  expect(m.inline.mock.calls[1]![2].extraContext).toBe("// other.ts:1-2\n" + moved);
  await act(async () => props().onSend(query, [{ id: "pin", kind: "file", label: "other.ts", detail: path }]));
  expect(m.send.mock.calls[3]![0].prompt).not.toContain("current.ts");
  expect(props().messages.at(-1)?.pills).toMatchObject([{ kind: "file", label: "other.ts", preview: moved }]);
});

it("queues one background refresh for an external edit without postponing it on a warm search", async () => {
  files.set(path, moved);
  const lookup = () => autoCodebaseContext(query, project.id, project.root_path);
  await lookup();
  await vi.advanceTimersByTimeAsync(1000);
  await lookup();
  await vi.advanceTimersByTimeAsync(500);
  await vi.waitFor(() => expect(m.replace).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ projectId: project.id, path: "other.ts" })));
  expect((await lookup())[0]?.content).toBe(moved);
});

it.each(["chat", "inline"])("discards a %s lookup across a project switch, even back to the same name", async kind => {
  m.read.mockImplementationOnce(async () => {
    useProjectStore.setState({ active: { ...project, id: "other", root_path: "/other" } });
    useProjectStore.setState({ active: project });
    return moved;
  });
  await act(async () => {
    if (kind === "chat") await expect(props().onSend(query)).rejects.toThrow(/project changed/);
    else await inline();
  });
  await vi.advanceTimersByTimeAsync(1600);
  expect(m.send).not.toHaveBeenCalled();
  expect(m.inline).not.toHaveBeenCalled();
  expect(m.replace).not.toHaveBeenCalled();
});

it("does not start a cancelled inline edit after a late file read", async () => {
  m.read.mockImplementationOnce(async () => { useInlineEditStore.getState().reset(); return source; });
  await inline();
  expect(m.inline).not.toHaveBeenCalled();
});

it("cancels a chat during the disk read before creating a receipt or starting the connector", async () => {
  m.read.mockImplementationOnce(async () => { props().onCancel?.(); return source; });
  await act(async () => {
    await expect(props().onSend(query)).rejects.toThrow(/cancelled/i);
  });
  expect(useChatStore.getState().running).toBe(false);
  expect(useChatStore.getState().active?.messages).toEqual([]);
  expect(m.send).not.toHaveBeenCalled();
});
