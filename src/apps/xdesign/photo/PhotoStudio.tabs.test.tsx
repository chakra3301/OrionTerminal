import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SceneGraph } from "@open-pencil/core";
import { ulid } from "ulid";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { dispatchSend, selectionSupportsImages } from "@/features/agents/dispatchSend";
import { persistAppChat } from "@/features/agents/appChatSessions";
import { useAppChat } from "@/store/appChatStore";
import { useAssetsStore } from "@/store/assetsStore";
import { ipc } from "@/lib/ipc";
import { useXDesign } from "../store";
import { flushActive, useXDProjects } from "../projectsStore";
import { finishGenerationApplication, generationApplication, rejectPhotoGenerationApplication } from "../designGenerationRecovery";
import { XDesignApp } from "../XDesignApp";
import type { PhotoBuildStep } from "../buildPreviewStore";
import { emptyInfinity } from "../infinity/model";
import { closeInfinityEditor, useInfinity } from "../infinity/runtime";
import { serializeGraph } from "../pencil/document";
import { addPhotoTabs, editImage, runPhotoCommand, usePhotoWorkspace } from "./runtime";
import { loadImageBitmap } from "../previewImage";
import { readPhotoEdit } from "./designPartnerPhoto";
import { resolveImageProvider } from "../imageProviderRuntime";
import { CODEX_CLI_PROVIDER } from "@/features/agents/seedData";
import { PhotoStudio } from "./PhotoStudio";
import type { PhotoDocument, PhotoState } from "./types";

vi.mock("@tauri-apps/api/core", () => ({
  isTauri: vi.fn(() => false), invoke: vi.fn(), convertFileSrc: (path: string) => path,
  Channel: class<T> { constructor(public onmessage: (event: T) => void) {} },
}));
vi.mock("./runtime", async original => ({ ...await original<typeof import("./runtime")>(), runPhotoCommand: vi.fn(async () => undefined), editImage: vi.fn() }));
vi.mock("./PhotoTiles", async original => ({ ...await original<typeof import("./PhotoTiles")>(), PhotoTiles: () => <div data-testid="detail-tiles"/> }));
vi.mock("../pencil/PencilStudio", () => ({ PencilStudio: () => null }));
vi.mock("@/features/agents/dispatchSend", async original => ({
  ...await original<typeof import("@/features/agents/dispatchSend")>(),
  dispatchSend: vi.fn(), selectionSupportsImages: vi.fn(() => true),
}));
vi.mock("@/features/agents/appChatSessions", async original => ({
  ...await original<typeof import("@/features/agents/appChatSessions")>(),
  persistAppChat: vi.fn(async () => {}),
  persistAppTurn: vi.fn(async () => useAppChat.getState().threads.xdesign.messages.at(-2)!.id),
}));
vi.mock("../previewImage", async original => ({
  ...await original<typeof import("../previewImage")>(),
  loadImageBitmap: vi.fn(async () => ({ width: 800, height: 600, close() {} })),
  scaleToPng: vi.fn(async () => new Uint8Array([137, 80, 78, 71])),
}));
vi.mock("../designGenerationRecovery", async original => ({
  ...await original<typeof import("../designGenerationRecovery")>(),
  generationApplication: vi.fn(async () => null),
  claimGenerationApplication: vi.fn(async () => true),
  finishGenerationApplication: vi.fn(async () => {}),
  rejectPhotoGenerationApplication: vi.fn(async () => {}),
}));
vi.mock("../projectsStore", async original => ({
  ...await original<typeof import("../projectsStore")>(),
  flushActive: vi.fn(async () => {}),
}));
vi.mock("../imageProviderRuntime", async original => ({
  ...await original<typeof import("../imageProviderRuntime")>(),
  resolveImageProvider: vi.fn(),
}));

let root: Root, container: HTMLDivElement, projectId: string, a: string, b: string;
const docs: Record<string, PhotoDocument> = {};
const openMenu = async (...path: string[]) => { for (const [index, label] of path.entries()) await act(async () => [...container.querySelectorAll<HTMLButtonElement>(index ? "[role=menu] > button" : "[role=menubar] > button")].find(el => el.textContent?.startsWith(label))!.click()); };
const closeMenus = async () => { for (let menu = container.querySelector("[role=menu]"); menu; menu = container.querySelector("[role=menu]")) await act(async () => { [...container.querySelectorAll("[role=menu]")].at(-1)!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); }); };
const rows = () => [...[...container.querySelectorAll<HTMLButtonElement>("[role=menu]")].at(-1)!.querySelectorAll<HTMLButtonElement>(":scope > button")];
const row = (label: string) => rows().find(el => el.textContent?.replace(/[^\p{L}\p{N}… ]/gu, "").trim().startsWith(label))!;
const key = (init: KeyboardEventInit) => act(async () => { container.querySelector(".xd-photo-stage")!.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })); });
const strip = () => [...container.querySelectorAll<HTMLElement>('[role=tablist][aria-label="Open images"] > [role=tab]')];
const tab = (name: string) => strip().find(el => el.textContent?.startsWith(name))!;
const button = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const tabs = () => usePhotoWorkspace.getState().tabs.map(item => item.placementId);
const active = () => usePhotoWorkspace.getState().shapeId;
const remove = (shapeId: string) => act(async () => useXDesign.setState(store => ({ shapes: store.shapes.filter(shape => shape.id !== shapeId) })));
const state: PhotoState = { name: "Portrait", width: 800, height: 600, mode: "RGB", depth: 8, resolution: 72, activeLayer: 2, hasSelection: false, selectionBounds: null, layers: [
  { id: 1, name: "Background", kind: "Pixel", visible: true, opacity: 1, fill: 1, blend: "Normal", clipped: false, hasMask: false },
  { id: 2, name: "Curves 1", kind: "Adjustment", visible: false, opacity: 1, fill: 1, blend: "Normal", clipped: false, hasMask: false }], canUndo: true, canRedo: false, paths: { saved: [], work: false } };
const image = (name: string) => {
  const version = ulid(), doc: PhotoDocument = { id: ulid(), version, name, width: 800, height: 600, previewWidth: 800, previewHeight: 600, bundlePath: `/assets/${version}.pcraft`, previewPath: `/assets/${version}.png`, originalPath: null };
  const placement = useXDesign.getState().applyPhotoDocument(doc); docs[placement] = doc; return placement;
};
const show = (shapeId: string) => { const doc = docs[shapeId]!; usePhotoWorkspace.setState({ shapeId, documentId: doc.id, projectId, source: "legacy", smartTrail: [], state: { ...state, name: doc.name }, stateVersion: doc.version, busy: false, error: null, warnings: [] }); };

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.mocked(isTauri).mockReturnValue(false);
  vi.mocked(generationApplication).mockReset().mockResolvedValue(null);
  vi.mocked(rejectPhotoGenerationApplication).mockClear();
  vi.mocked(finishGenerationApplication).mockClear();
  vi.mocked(flushActive).mockReset().mockResolvedValue(undefined);
  vi.mocked(invoke).mockReset().mockImplementation(async command => command === "xdesign_photo_catalog" ? {
    partnerCommands: [
      { id: "edit.contentAwareFill", params: '{"output":"new"}' },
      { id: "studio.replaceSelectedMark", params: '{"mark":"archives"}' },
    ],
  } : undefined);
  useXDesign.getState().hydrate(null);
  projectId = ulid(); useXDProjects.setState({ activeId: projectId, transitioning: false });
  vi.mocked(editImage).mockReset().mockImplementation(async shapeId => { show(shapeId); });
  a = image("Portrait"); b = image("Second");
  show(a); addPhotoTabs("legacy", [b], projectId);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(<PhotoStudio/>));
});
afterEach(() => { act(() => root.unmount()); container.remove(); usePhotoWorkspace.setState({ busy: false }); usePhotoWorkspace.getState().close(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function openPartner(mode: "focused" | "inline") {
  useAppChat.getState().newThread("xdesign");
  const graph = new SceneGraph();
  await act(async () => useXDesign.setState({
    pencilDocument: { formatVersion: 1, graph: serializeGraph(graph), pageId: graph.getPages()[0]!.id, panX: 0, panY: 0, zoom: 1, photoLinks: {} },
  }));
  if (mode === "inline") {
    const infinity = emptyInfinity();
    const board = { id: ulid(), kind: "image" as const, name: "Portrait", x: 0, y: 500, w: 800, h: 600, photoId: docs[a]!.id };
    infinity.boards.push(board);
    await act(async () => {
      useXDesign.setState({ infinity });
      useInfinity.setState({ projectId, editId: board.id, selectedId: board.id, focusId: null });
    });
  }
  await act(async () => root.render(<XDesignApp />));
  const launcher = [...container.querySelectorAll<HTMLButtonElement>(".xd-photo-header button")]
    .find(element => element.textContent?.trim() === "Design Partner")!;
  expect(!!launcher.closest(".xd-infinity-editor")).toBe(mode === "inline");
  await act(async () => launcher.click());

  const panels = document.body.querySelectorAll(".xd-claude-rail.floating");
  expect(panels).toHaveLength(1);
  const panel = panels[0]!;
  expect(panel.parentElement).toBe(document.body);
  expect(panel.querySelector("textarea")?.placeholder).toBe("Ask about this image or describe an edit…");
  expect(panel.textContent).toContain("Portrait");
  expect(panel.querySelector(".xd-rail-tools, .xd-tool-mode-bar, [aria-label='Cancel tool']")).toBeNull();
  expect([...panel.querySelectorAll("button")].some(button => button.textContent?.trim() === "Tools")).toBe(false);
  return panel;
}

it.each(["focused", "inline"] as const)("sends the Photo composite and applies replies to the %s image workspace", async mode => {
  const panel = await openPartner(mode);
  const invocations = vi.mocked(runPhotoCommand);
  invocations.mockClear();
  vi.spyOn(ipc, "xdesignSnapshotWrite").mockResolvedValue("/snapshots/photo.png");
  const send = vi.mocked(dispatchSend);
  send.mockReset().mockImplementation(async options => {
    const turn = await options.checkpoint!();
    useAppChat.getState().appendDelta("xdesign", 'I’ll reveal Curves 1.<photo-edit>{"operation":"layer","layer":2,"values":{"visible":true}}</photo-edit>');
    useAppChat.getState().finishAssistant("xdesign", null, false, turn);
  });
  await sendPrompt(panel, "Make Curves 1 visible");
  expect(loadImageBitmap).toHaveBeenLastCalledWith(docs[a]!.previewPath);
  const options = send.mock.calls[0]![0];
  expect(options).toMatchObject({ imagePath: "/snapshots/photo.png", sessionId: null, extra: { toolScope: [] } });
  expect(options.prompt).toContain('"activeLayer":2');
  expect(options.prompt).toContain('"name":"Curves 1"');
  expect(invocations).toHaveBeenCalledExactlyOnceWith("layer.setProps", { visible: true, layer: 2 }, expect.any(Function));
  expect(flushActive).toHaveBeenCalled();
  expect(panel.textContent).not.toContain("<photo-edit>");
  await act(async () => panel.querySelector<HTMLButtonElement>('button[aria-label="Hide design partner"]')!.click());
  expect(document.body.querySelector(".xd-claude-rail.floating")).toBeNull();
});

it("opens a selected Infinity image and targets its own Photo layers automatically", async () => {
  const panel = await openPartner("inline");
  const selected = useInfinity.getState().selectedId;
  await act(async () => closeInfinityEditor());
  expect(useInfinity.getState().editId).toBeNull();
  expect(panel.querySelector("textarea")?.placeholder).toContain("selected image");
  vi.mocked(resolveImageProvider).mockClear();
  vi.mocked(runPhotoCommand).mockClear();
  vi.spyOn(ipc, "xdesignSnapshotWrite").mockResolvedValue("/snapshots/photo.png");
  vi.mocked(dispatchSend).mockReset().mockImplementation(async options => {
    const turn = await options.checkpoint!();
    useAppChat.getState().appendDelta("xdesign", '<photo-edit>{"operation":"layer","layer":2,"values":{"visible":true}}</photo-edit>');
    useAppChat.getState().finishAssistant("xdesign", null, false, turn);
  });
  await sendPrompt(panel, "Bring back the hidden adjustment layer");
  expect(useInfinity.getState().editId).toBe(selected);
  expect(editImage).toHaveBeenCalledWith(a);
  expect(dispatchSend).toHaveBeenCalledOnce();
  expect(vi.mocked(dispatchSend).mock.calls[0]![0].prompt).toContain("Current Photo document");
  expect(resolveImageProvider).not.toHaveBeenCalled();
  expect(runPhotoCommand).toHaveBeenCalledExactlyOnceWith("layer.setProps", { visible: true, layer: 2 }, expect.any(Function));
});

it("shows the plan, fabricates the selected icon replacement, and reports saved layers", async () => {
  const panel = await openPartner("focused");
  const selection: PhotoState = {
    ...state, activeLayer: 1, hasSelection: true, selectionBounds: [72, 105, 80, 64], viewKey: "view", revision: 18,
  };
  const original = docs[a]!;
  const version = ulid();
  const document = { ...original, version, bundlePath: `/assets/${version}.pcraft`, previewPath: `/assets/${version}.png` };
  const steps = [{ command: "studio.replaceSelectedMark", params: { mark: "archives" } }];
  const prior = vi.mocked(invoke).getMockImplementation()!;
  let finishPlan!: () => void;
  let finishNative!: () => void;
  let finishSave!: () => void;
  vi.mocked(flushActive).mockImplementationOnce(() => new Promise(resolve => { finishSave = resolve; }));
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command !== "xdesign_photo_partner_apply") return prior(command, args);
    const { progress } = args as unknown as { progress: { onmessage: (event: PhotoBuildStep) => void } };
    progress.onmessage({ step: 1, total: 1, label: "Replacing selected mark", layer: "Background",
      bounds: selection.selectionBounds!, points: [], setting: null, png: null });
    return new Promise(resolve => {
      finishNative = () => resolve({
        document, state: { ...selection, hasSelection: false, selectionBounds: null, revision: 23,
          layers: [...selection.layers, { ...selection.layers[0]!, id: 3, name: "Archives 47" }] },
        warnings: [],
      });
    });
  });
  await act(async () => usePhotoWorkspace.setState({ state: selection }));
  vi.mocked(isTauri).mockReturnValue(true);
  vi.spyOn(ipc, "xdesignSnapshotWrite").mockResolvedValue("/snapshots/photo.png");
  vi.mocked(dispatchSend).mockReset().mockImplementation(async options => {
    expect(options.extra?.systemAppend).toContain("Choose and combine the necessary native commands yourself");
    expect(options.extra?.systemAppend).toContain("edit.contentAwareFill");
    expect(options.extra?.systemAppend).toContain("studio.replaceSelectedMark");
    expect(options.prompt).toContain('"selectionBounds":[72,105,80,64]');
    const turn = await options.checkpoint!();
    await new Promise<void>(resolve => { finishPlan = resolve; });
    useAppChat.getState().appendDelta("xdesign", ` <photo-plan>${JSON.stringify(steps)}</photo-plan>`);
    useAppChat.getState().finishAssistant("xdesign", null, false, turn);
  });
  await sendPrompt(panel, "replace the icon here with the archives 47 symbol");
  expect(panel.querySelector(".ot-ai-progress")?.textContent).toBe("thinking");
  await act(async () => useAppChat.getState().appendDelta("xdesign", "I’ll replace the selected icon."));
  expect(panel.querySelector(".ot-ai-progress")?.textContent).toBe("responding");
  await act(async () => finishPlan());
  expect(invoke).toHaveBeenCalledWith("xdesign_photo_partner_apply", {
    projectId, photoId: original.id, version: original.version, viewKey: "view", revision: 18, steps, progress: expect.any(Object),
  });
  expect(container.querySelector(".xd-build-status")?.textContent).toContain("Replacing selected mark");
  expect(container.querySelector(".xd-build-photo .xd-build-laser")?.getAttribute("x")).toBe("72");
  expect(container.querySelector(".xd-build-photo .xd-build-pointer")).not.toBeNull();
  expect(useXDesign.getState().photoDocuments[original.id]?.version).toBe(original.version);
  expect(panel.textContent).toContain("I’ll replace the selected icon.");
  expect(panel.querySelector(".ot-ai-progress")?.textContent).toBe("Fabricating…");
  expect(panel.querySelector(".ot-chat-edit-result")).toBeNull();
  await act(async () => finishNative());
  expect(useXDesign.getState().photoDocuments[original.id]?.version).toBe(document.version);
  expect(panel.querySelector(".ot-ai-progress")?.textContent).toBe("Fabricating…");
  expect(panel.querySelector(".ot-chat-edit-result")).toBeNull();
  await act(async () => finishSave());
  expect(panel.querySelector(".ot-ai-progress")).toBeNull();
  expect(panel.querySelector(".ot-chat-edit-result")?.textContent).toBe("Photo edit applied. Added “Archives 47”.");
  expect(vi.mocked(persistAppChat).mock.calls.at(-1)?.[1].messages.at(-1)?.editResult).toBe("Photo edit applied. Added “Archives 47”.");
  expect(panel.textContent).not.toContain("studio.replaceSelectedMark");
});

it("reports when the Photo reply supplied prose without an edit", async () => {
  const panel = await openPartner("focused");
  vi.mocked(dispatchSend).mockReset().mockImplementation(async options => {
    const turn = await options.checkpoint!();
    useAppChat.getState().appendDelta("xdesign", "I’ll separate the mark from the background.");
    useAppChat.getState().finishAssistant("xdesign", null, false, turn);
  });
  await sendPrompt(panel, "Separate the mark from the background");
  expect(panel.textContent).toContain("I’ll separate the mark from the background.");
  expect(panel.querySelector(".ot-chat-edit-result")?.textContent).toBe("No Photo edits were applied.");
  expect(panel.querySelector(".ot-ai-progress")).toBeNull();
  expect(finishGenerationApplication).not.toHaveBeenCalled();
  expect(flushActive).not.toHaveBeenCalled();
});

it.each([true, false])("replans a rejected Photo edit once and only confirms a successful commit (corrected: %s)", async corrected => {
  const panel = await openPartner("focused");
  const styledState: PhotoState = {
    ...state, activeLayer: 2, viewKey: "view", revision: 18,
    layers: state.layers.map(layer => layer.id === 2 ? { ...layer, effects: { enabled: true, items: [
      { type: "ColorOverlay", kind: "Color Overlay", enabled: true, settings: { common: { opacity: 1 }, color: {} }, colors: {} },
    ] } } : layer),
  };
  await act(async () => usePhotoWorkspace.setState({ state: styledState }));
  const original = docs[a]!;
  const version = ulid();
  const document = { ...original, version, bundlePath: `/assets/${version}.pcraft`, previewPath: `/assets/${version}.png` };
  const rejected = "Photo step 11 (layer.layerStyle.editEffect) could not run. This effect setting does not exist";
  let attempts = 0;
  const prior = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command !== "xdesign_photo_partner_apply") return prior(command, args);
    attempts += 1;
    const { progress } = args as unknown as { progress: { onmessage: (event: PhotoBuildStep) => void } };
    progress.onmessage({ step: 1, total: 2, label: "Adjusting layer style", layer: "Curves 1",
      bounds: [30, 40, 100, 200], points: [], setting: "Opacity 75%", png: null });
    return attempts === 2 && corrected ? { document, state: { ...styledState, revision: 19 }, warnings: [] } : { rejected };
  });
  vi.mocked(isTauri).mockReturnValue(true);
  vi.spyOn(ipc, "xdesignSnapshotWrite").mockResolvedValue("/snapshots/photo.png");
  const send = vi.mocked(dispatchSend);
  send.mockReset().mockImplementation(async options => {
    const turn = await options.checkpoint!();
    const path = send.mock.calls.length === 1 ? ["missing"] : ["common", "opacity"];
    useAppChat.getState().appendDelta("xdesign", `<photo-plan>${JSON.stringify([
      { command: "layer.layerStyle.editEffect", params: { layer: 2, index: 0, path, value: 0.75 } },
    ])}</photo-plan>`);
    useAppChat.getState().finishAssistant("xdesign", null, false, turn);
  });
  await sendPrompt(panel, "Match the styling of the icon to the image");
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[0]![0].prompt).toContain('"type":"ColorOverlay"');
  expect(send.mock.calls[1]![0].prompt).toContain(rejected);
  expect(attempts).toBe(2);
  expect(rejectPhotoGenerationApplication).toHaveBeenCalledTimes(corrected ? 1 : 2);
  expect(finishGenerationApplication).toHaveBeenCalledTimes(corrected ? 1 : 0);
  expect(useXDesign.getState().photoDocuments[original.id]?.version).toBe(corrected ? version : original.version);
  expect(panel.textContent).toContain(corrected ? "Photo edit applied." : "Photo rejected the edit. Your image is unchanged.");
  if (!corrected) expect(container.querySelector(".xd-build-photo")).toBeNull();
});

it("can retry an interrupted legacy Photo edit without applying its saved plan", async () => {
  const panel = await openPartner("focused");
  vi.mocked(generationApplication).mockResolvedValueOnce("applying").mockResolvedValue("applying");
  vi.spyOn(ipc, "xdesignSnapshotWrite").mockResolvedValue("/snapshots/photo.png");
  const send = vi.mocked(dispatchSend);
  send.mockReset().mockImplementation(async options => {
    const turn = await options.checkpoint!();
    useAppChat.getState().appendDelta("xdesign", '<photo-plan>[{"command":"layer.layerStyle.editEffect","params":{"index":0,"path":["opacity"],"value":75}}]</photo-plan>');
    useAppChat.getState().finishAssistant("xdesign", null, false, turn);
  });
  await sendPrompt(panel, "Match the mark to the rest of the image");
  const retry = [...panel.querySelectorAll("button")].find(el => el.textContent === "Retry Photo edit")!;
  await act(async () => retry.click());
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1]![0].prompt).toContain("Account for any work already present.");
  expect(invoke).not.toHaveBeenCalledWith("xdesign_photo_partner_apply", expect.anything());
});

async function sendPrompt(panel: Element, value: string) {
  const textarea = panel.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, value);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
}

it("refuses a late reply after switching Photo tabs and explains when the connector has no image input", async () => {
  const panel = await openPartner("focused");
  vi.mocked(selectionSupportsImages).mockReturnValueOnce(false);
  const send = vi.mocked(dispatchSend);
  send.mockReset().mockImplementation(async options => { await options.checkpoint!(); });
  vi.mocked(runPhotoCommand).mockClear();
  await sendPrompt(panel, "Brighten this image");
  expect(send.mock.calls[0]![0].imagePath).toBeNull();
  expect(send.mock.calls[0]![0].prompt).toContain("This turn has no Photo attachment");
  await act(async () => {
    show(b);
    const chat = useAppChat.getState();
    const turn = chat.threads.xdesign.messages.at(-2)!.id;
    chat.appendDelta("xdesign", '<photo-edit>{"operation":"adjustment","action":"brightnessContrast","values":{"brightness":20}}</photo-edit>');
    chat.finishAssistant("xdesign", null, false, turn);
  });
  expect(runPhotoCommand).not.toHaveBeenCalled();
  expect(panel.textContent).toContain("Second");
});

it("places an explicitly generated image inside Photo as a layer", async () => {
  const panel = await openPartner("focused");
  vi.mocked(dispatchSend).mockClear();
  vi.mocked(resolveImageProvider).mockResolvedValueOnce(CODEX_CLI_PROVIDER);
  vi.spyOn(ipc, "xdesignGenerateCanvasImage").mockResolvedValueOnce("Image generated");
  vi.spyOn(useAssetsStore.getState(), "acceptDownload").mockResolvedValueOnce(undefined);
  vi.spyOn(useAssetsStore.getState(), "loadAsset").mockResolvedValueOnce({
    id: "generated", kind: "image", title: "Sunrise", filePath: "/assets/generated.png",
    mimeType: "image/png", sizeBytes: 42, originalName: "sunrise.png", createdAt: 0, tags: [], favorite: false,
  });
  vi.mocked(runPhotoCommand).mockClear();
  await sendPrompt(panel, "Generate an image of a sunrise");
  expect(dispatchSend).not.toHaveBeenCalled();
  expect(runPhotoCommand).toHaveBeenCalledExactlyOnceWith(
    "file.placeEmbedded", { path: "/assets/generated.png", name: "Generated image", fit: true }, expect.any(Function),
  );
});

it("validates Photo edits against the supported commands, layers, and image bounds", () => {
  const edit = (value: object) => readPhotoEdit(`<photo-edit>${JSON.stringify(value)}</photo-edit>`, state);
  expect(edit({ operation: "adjustment", action: "brightnessContrast", values: { brightness: 15 } }))
    .toEqual({ command: "layer.newAdjustmentLayer.brightnessContrast", params: { brightness: 15, contrast: 0, legacy: false } });
  expect(edit({ operation: "crop", values: { x: 0, y: 10, width: 800, height: 590 } })?.params.deleteCroppedPixels).toBe(false);
  expect(() => edit({ operation: "crop", values: { x: 1, y: 0, width: 800, height: 600 } })).toThrow("invalid");
  expect(() => edit({ operation: "layer", layer: 42, values: { visible: true } })).toThrow("invalid");
  expect(() => edit({ operation: "text", layer: 2, values: { text: "New headline" } })).toThrow("invalid");
  expect(readPhotoEdit('<photo-edit>{"operation":"text","layer":2,"values":{"text":"New headline"}}</photo-edit>', {
    ...state, layers: [{ ...state.layers[1]!, kind: "Text", text: { text: "Old headline", font: "Arial", sizePt: 24 } }],
  })).toEqual({ command: "type.edit", params: { layer: 2, text: "New headline" } });
  expect(() => edit({ operation: "filter", action: "file.placeEmbedded", values: {} })).toThrow("invalid");
  expect(() => readPhotoEdit('<canvas-command>{"op":"add"}</canvas-command>', state)).toThrow("invalid");
  expect(readPhotoEdit("Which part of the image are you referring to?", state)).toBeNull();
});

describe("Document tabs", () => {
  it("shows a tab per open image in a tablist, the active one with zoom and detail", () => {
    expect(container.querySelector(".xd-ps-doctabs")!.getAttribute("role")).toBe("tablist");
    expect(strip()).toHaveLength(2);
    expect(strip().map(el => el.getAttribute("aria-selected"))).toEqual(["true", "false"]);
    expect(strip()[0]!.textContent).toMatch(/^Portrait @ \d+% \(Curves 1, RGB\/8\)$/);
    expect(strip()[1]!.textContent).toBe("Second");
  });

  it("clicking a background tab switches to it and its label is kept", async () => {
    const label = tab("Portrait").textContent;
    await act(async () => tab("Second").click());
    expect(editImage).toHaveBeenCalledWith(b);
    expect(active()).toBe(b);
    expect(tab("Second").getAttribute("aria-selected")).toBe("true");
    expect(tab("Portrait").textContent).toBe(label);
  });

  it("each tab closes on its own", async () => {
    await act(async () => button("Close Second").click());
    expect(tabs()).toEqual([a]); expect(editImage).not.toHaveBeenCalled(); expect(strip()).toHaveLength(1);
    await act(async () => button("Close image").click());
    expect(active()).toBeNull(); expect(tabs()).toEqual([]);
  });

  it("keeps zoom per tab and fits a tab seen for the first time", async () => {
    await openMenu("View"); await act(async () => row("200").click());
    expect(tab("Portrait").textContent).toMatch(/^Portrait @ 200% /);
    await act(async () => tab("Second").click());
    expect(tab("Second").textContent).not.toMatch(/@ 200% /);
    await act(async () => tab("Portrait").click());
    expect(tab("Portrait").textContent).toMatch(/^Portrait @ 200% /);
  });

  it("File menu: Close All ⌥⌘W and Close Others ⌥⌘P after Close", async () => {
    await openMenu("File");
    const labels = rows().map(el => el.textContent!.replace(/[^\p{L}\p{N}… ]/gu, "").trim()), at = labels.indexOf("Close");
    expect(labels.slice(at, at + 3)).toEqual(["Close", "Close All", "Close Others"]);
    expect([row("Close All").dataset.shortcut, row("Close Others").dataset.shortcut]).toEqual(["⌥⌘W", "⌥⌘P"]);
    expect(row("Close Others").disabled).toBe(false);
    await closeMenus();
    await key({ key: "π", code: "KeyP", altKey: true, metaKey: true });
    expect(tabs()).toEqual([a]); expect(active()).toBe(a);
    await openMenu("File");
    expect(row("Close Others").disabled).toBe(true);
    await closeMenus();
    useXDesign.setState({ photoResume: { source: "legacy", placementId: a, documentId: docs[a]!.id } });
    await key({ key: "∑", code: "KeyW", altKey: true, metaKey: true });
    expect(active()).toBeNull(); expect(tabs()).toEqual([]); expect(useXDesign.getState().photoResume).toBeNull();
  });

  it("⌃Tab and ⌃⇧Tab move between tabs with wrap", async () => {
    const c = image("Third");
    await act(async () => addPhotoTabs("legacy", [c], projectId));
    await key({ key: "Tab", code: "Tab", ctrlKey: true, shiftKey: true });
    expect(editImage).toHaveBeenLastCalledWith(c); expect(active()).toBe(c);
    await key({ key: "Tab", code: "Tab", ctrlKey: true });
    expect(editImage).toHaveBeenLastCalledWith(a); expect(active()).toBe(a);
    await key({ key: "Tab", code: "Tab", ctrlKey: true });
    expect(active()).toBe(b);
  });

  it("Window menu lists every open image with a check on the active one", async () => {
    await openMenu("Window");
    const documents = () => rows().filter(el => el.getAttribute("role") === "menuitemradio");
    expect(documents().map(el => [el.textContent, el.getAttribute("aria-checked")])).toEqual([["Portrait", "true"], ["Second", "false"]]);
    await act(async () => documents()[1]!.click());
    expect(editImage).toHaveBeenCalledWith(b); expect(active()).toBe(b);
  });

  it("Back to design keeps the tabs", async () => {
    useXDesign.setState({ photoResume: { source: "legacy", placementId: a, documentId: docs[a]!.id } });
    await act(async () => button("Back to design").click());
    expect(active()).toBeNull(); expect(tabs()).toEqual([a, b]); expect(useXDesign.getState().photoResume).toBeNull();
  });

  it("drops a background tab whose image was deleted", async () => {
    await remove(b);
    expect(strip().map(el => el.getAttribute("aria-selected"))).toEqual(["true"]);
    expect(tabs()).toEqual([a]);
    await openMenu("Window");
    expect(rows().filter(el => el.getAttribute("role") === "menuitemradio").map(el => el.textContent)).toEqual(["Portrait"]);
  });

  it("the active image vanishing hands over to the next tab", async () => {
    await remove(a);
    await vi.waitFor(() => expect(active()).toBe(b));
    expect(editImage).toHaveBeenCalledWith(b); expect(tabs()).toEqual([b]);
  });

  it("tabs are disabled while busy", async () => {
    await act(async () => usePhotoWorkspace.setState({ busy: true, quiet: false }));
    expect(tab("Second").getAttribute("aria-disabled")).toBe("true");
    await act(async () => tab("Second").click());
    expect(editImage).not.toHaveBeenCalled(); expect(active()).toBe(a);
    expect([button("Close image").disabled, button("Close Second").disabled]).toEqual([true, true]);
  });

  it("swallows close shortcuts while busy", async () => {
    await act(async () => usePhotoWorkspace.setState({ busy: true, quiet: false }));
    for (const init of [{ key: "w", code: "KeyW", metaKey: true }, { key: "∑", code: "KeyW", altKey: true, metaKey: true }]) {
      const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
      await act(async () => { container.querySelector(".xd-photo-stage")!.dispatchEvent(event); });
      expect(event.defaultPrevented).toBe(true);
    }
    expect(active()).toBe(a); expect(tabs()).toEqual([a, b]);
  });
});
