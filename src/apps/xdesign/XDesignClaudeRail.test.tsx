import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runAgentTurn } from "@/features/agents/agentTurn";
import { SceneGraph } from "@open-pencil/scene-graph";
import { dispatchSend, selectionSupportsImages } from "@/features/agents/dispatchSend";
import { forgetStream, useAppChat } from "@/store/appChatStore";
import { useDesignSystems } from "@/store/designSystemStore";
import { useModelPrefs } from "@/store/modelPrefsStore";
import { BUILTIN_DESIGN_SYSTEMS } from "./designSystem";
import { useHtmlArtifact } from "./htmlArtifactStore";
import { serializeGraph } from "./pencil/document";
import * as pencil from "./pencil/runtime";
import { useXDProjects } from "./projectsStore";
import { useRailIntent } from "./railIntentStore";
import { xdesignProjectChangeReason } from "./runtimeActivity";
import { useXDesign } from "./store";
import { XDesignClaudeRail } from "./XDesignClaudeRail";

vi.mock("@/features/agents/dispatchSend", async original => ({
  ...await original<typeof import("@/features/agents/dispatchSend")>(),
  dispatchSend: vi.fn(), selectionSupportsImages: vi.fn(() => false),
}));
vi.mock("@/features/agents/agentTurn", () => ({ runAgentTurn: vi.fn() }));
vi.mock("@/features/agents/appChatSessions", async original => ({
  ...await original<typeof import("@/features/agents/appChatSessions")>(),
  persistAppChat: vi.fn(async () => {}),
  persistAppTurn: vi.fn(async () => useAppChat.getState().threads.xdesign.messages.at(-2)!.id),
}));

let host: HTMLDivElement, root: Root;
const rail = () => document.querySelector<HTMLElement>(".xd-claude-rail")!;
const input = () => rail().querySelector("textarea")!;
const dispatch = vi.mocked(dispatchSend);
const choose = vi.mocked(runAgentTurn);
const prompt = "I need something investors can click through during my talk";
const activeModel = "gpt-6.3-astra";

async function submit(text: string) {
  const composer = input();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(composer, text);
    composer.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    composer.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  useAppChat.getState().newThread("xdesign");
  useModelPrefs.getState().hydrate({ xdesign: activeModel });
  useXDesign.getState().hydrate(null);
  useXDProjects.setState({ activeId: "project", transitioning: false });
  useHtmlArtifact.getState().setProject("project");
  useDesignSystems.setState({ systems: BUILTIN_DESIGN_SYSTEMS, activeId: BUILTIN_DESIGN_SYSTEMS[0]!.id });
  choose.mockReset();
  dispatch.mockReset().mockImplementation(async options => {
    await options.checkpoint!();
    useAppChat.getState().finishAssistant("xdesign", null);
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<XDesignClaudeRail launcher="hidden" />));
  await act(async () => useRailIntent.getState().request("open"));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  forgetStream(useAppChat.getState().threads.xdesign.threadId);
  expect(xdesignProjectChangeReason()).toBeNull();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("keeps one composer with no tool menu and preserves the original request", async () => {
  expect(rail().querySelectorAll("textarea")).toHaveLength(1);
  expect(rail().querySelector(".xd-rail-tools, .xd-tool-mode-bar, [aria-label='Cancel tool']")).toBeNull();
  expect(rail().textContent).not.toContain("Tools");
  const text = "Show me two different directions for a vintage poster";
  await submit(text);
  expect(choose).not.toHaveBeenCalled();
  expect(dispatch).toHaveBeenCalledOnce();
  expect(dispatch.mock.calls[0]![0].prompt).toContain("produce 2 genuinely DISTINCT");
  expect(useAppChat.getState().threads.xdesign.messages[0]!.content).toBe(text);
});

it("starts an image-capable first brief on a blank canvas without exporting an empty page", async () => {
  const graph = new SceneGraph();
  const doc = { formatVersion: 1 as const, graph: serializeGraph(graph), pageId: graph.getPages()[0]!.id,
    panX: 0, panY: 0, zoom: 1, photoLinks: {} };
  let session!: ReturnType<typeof pencil.startPencilSession>;
  await act(async () => {
    useXDesign.setState({ pencilDocument: doc });
    session = pencil.startPencilSession(document.createElement("div"), doc, () => {});
  });
  try {
    const snapshot = vi.spyOn(pencil, "exportPencil");
    vi.mocked(selectionSupportsImages).mockReturnValueOnce(true);
    await submit("Create a jazz poster");
    expect(snapshot).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledOnce();
    expect(dispatch.mock.calls[0]![0].imagePath).toBeNull();
    expect(pencil.usePencilWorkspace.getState().error).toBeNull();
  } finally {
    await act(async () => session.dispose());
  }
});

it("shows a failed request once beside the composer", async () => {
  const message = "The selected model is unavailable.";
  await act(async () => useAppChat.getState().setError("xdesign", message));
  expect(rail().textContent!.split(message)).toHaveLength(2);
  expect(rail().querySelector(".ot-agent-notice [role=status]")?.textContent).toBe(message);
});

it("uses the selected model without tools to interpret an indirect creative brief", async () => {
  choose.mockResolvedValueOnce("  deck\n");
  await submit(prompt);
  expect(choose).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    chatId: expect.stringMatching(/^xdesign\.intent\./), value: activeModel, sessionId: null,
    history: [], extra: { toolScope: [] }, prompt: expect.stringContaining(prompt),
  }), expect.objectContaining({ requireResult: true }));
  expect(dispatch).toHaveBeenCalledOnce();
  expect(dispatch.mock.calls[0]![0]).toMatchObject({ value: activeModel, prompt: expect.stringContaining("presentable slide deck") });
  expect(useAppChat.getState().threads.xdesign.messages.filter(m => m.role === "user").map(m => m.content)).toEqual([prompt]);
});

it.each(["image", "applyBrand", "<canvas-command>clearCanvas</canvas-command>", "deck with a rewritten prompt"])(
  "never executes a classifier response as an editor command or image request – %s", async answer => {
    choose.mockResolvedValueOnce(answer);
    await submit(prompt);
    expect(dispatch).toHaveBeenCalledOnce();
    expect(dispatch.mock.calls[0]![0].prompt).toContain(prompt);
    expect(dispatch.mock.calls[0]![0].cliCanvasRecovery).toBe(true);
    expect(useAppChat.getState().threads.xdesign.messages[0]!.recoveryGeneration).toBeUndefined();
  },
);

it("protects a saved preview from a guessed replacement", async () => {
  await act(async () => useHtmlArtifact.getState().setProject("project", { version: 1, html: "<p>Keep</p>", title: "Keep", open: false }));
  choose.mockResolvedValueOnce("deck");
  await submit(prompt);
  expect(dispatch.mock.calls[0]![0].cliCanvasRecovery).toBe(true);
  expect(useHtmlArtifact.getState().html).toBe("<p>Keep</p>");
});

it("opens the preview locally without a model request", async () => {
  await act(async () => useHtmlArtifact.getState().setProject("project", { version: 1, html: "<p>Preview</p>", title: "Preview", open: false }));
  await submit("Open the preview");
  expect(useHtmlArtifact.getState().open).toBe(true);
  expect(dispatch).not.toHaveBeenCalled();
  expect(choose).not.toHaveBeenCalled();
});

it("lets a clear request supersede a starter and uses ordinary chat for the next edit", async () => {
  await act(async () => useRailIntent.getState().request("webpage"));
  expect(input().placeholder).toContain("page");
  expect(rail().querySelector(".xd-tool-mode-bar")).toBeNull();
  await submit("Build a slide deck for my band");
  expect(dispatch.mock.calls[0]![0].prompt).toContain("presentable slide deck");
  await submit("Make this smaller");
  expect(dispatch.mock.calls[1]![0].cliCanvasRecovery).toBe(true);
  expect(choose).not.toHaveBeenCalled();
});

it.each([
  ["Apply the brand to the heading only", "Restyle the EXISTING canvas"],
  ["Extract the brand from this design", "REUSABLE design system"],
  ["Critique and refine the type scale", "senior design critic"],
])("prepares %s on the open canvas without losing constraints", async (text, instructions) => {
  await act(async () => { useXDesign.getState().addShape({ kind: "rect", x: 10, y: 10, w: 150, h: 50, fill: "#aaa", stroke: "none", strokeWidth: 0, radius: 0 }); });
  await submit(text);
  expect(choose).not.toHaveBeenCalled();
  expect(dispatch).toHaveBeenCalledOnce();
  const options = dispatch.mock.calls[0]![0];
  expect(options.prompt).toContain(instructions);
  expect(options.prompt).toContain(text);
  expect(options.recoveryScope).toContain("project");
});

it("restores a request that lacks a target", async () => {
  await submit("Extract the brand");
  expect(input().value).toBe("Extract the brand");
  expect(rail().textContent).toContain("canvas is empty");
  expect(dispatch).not.toHaveBeenCalled();
});

it.each(["selection", "model", "cancel"])("stops a delayed choice after %s changes", async change => {
  let release!: (value: string) => void;
  choose.mockImplementationOnce(() => new Promise<string>(resolve => { release = resolve; }));
  await submit(prompt);
  expect(rail().querySelector(".ot-ai-progress")?.textContent).toBe("thinking");
  expect(rail().textContent).toContain(prompt);
  await act(async () => {
    if (change === "selection") useXDesign.setState({ selection: new Set(["another"]) });
    if (change === "model") useModelPrefs.getState().hydrate({ xdesign: "gemini-4-neon" });
    if (change === "cancel") rail().querySelector<HTMLButtonElement>('[aria-label="Stop response"]')!.click();
    release("generate");
  });
  expect(dispatch).not.toHaveBeenCalled();
  expect(input().value).toBe(prompt);
  expect(useAppChat.getState().threads.xdesign.messages).toHaveLength(0);
});
