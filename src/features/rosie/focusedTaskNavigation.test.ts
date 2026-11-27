import { beforeEach, expect, it, vi } from "vitest";
import { beginUiRun, currentUiRun } from "@/features/agents/uiActionRuns";
import { openFocusedTask, stopFocusedTask } from "./focusedTaskNavigation";
import type { FocusedTask } from "./focusedTasks";

const fixture = vi.hoisted(() => ({
  getChatById: vi.fn(), checkpoint: vi.fn(), getProjectById: vi.fn(), layoutReady: vi.fn(),
  getCodeChat: vi.fn(), getAppChats: vi.fn(), getProjects: vi.fn(), openChatById: vi.fn(),
  openApp: vi.fn(), revealChat: vi.fn(), enabled: vi.fn(),
  getDesignProjects: vi.fn(), getDesign: vi.fn(), loadFxThread: vi.fn(), getAssist: vi.fn(),
  getInfinity: vi.fn(), focusInfinity: vi.fn(), requestRail: vi.fn(),
  dispatchCancel: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ getChatById: fixture.getChatById, getProjectById: fixture.getProjectById, getOrionRunCheckpoint: fixture.checkpoint }));
vi.mock("@/apps/archives/searchNav", () => ({ openChatById: fixture.openChatById }));
vi.mock("@/apps/archives/useArchives", () => ({ useArchives: { getState: () => ({ revealChat: fixture.revealChat }) } }));
vi.mock("@/apps/orion/pluginContributions", () => ({ whenOrionLayoutReady: fixture.layoutReady }));
vi.mock("@/plugins/appRegistry", () => ({ appRegistry: { has: fixture.enabled } }));
vi.mock("@/shell/store/useShell", () => ({ useShell: { getState: () => ({ openApp: fixture.openApp }) } }));
vi.mock("@/store/appChatStore", () => ({ useAppChat: { getState: fixture.getAppChats } }));
vi.mock("@/store/chatStore", () => ({ useChatStore: { getState: fixture.getCodeChat } }));
vi.mock("@/store/projectStore", () => ({ useProjectStore: { getState: fixture.getProjects } }));
vi.mock("@/apps/xdesign/projectsStore", () => ({ useXDProjects: { getState: fixture.getDesignProjects }, projectKind: () => "design" }));
vi.mock("@/apps/xdesign/store", () => ({ useXDesign: { getState: fixture.getDesign } }));
vi.mock("@/apps/xdesign/infinity/runtime", () => ({ useInfinity: { getState: fixture.getInfinity }, focusInfinity: fixture.focusInfinity }));
vi.mock("@/apps/xdesign/fx/fxAssist", () => ({ useFxAssist: { getState: fixture.getAssist } }));
vi.mock("@/apps/xdesign/fx/fxAssistThread", () => ({ loadFxThread: fixture.loadFxThread }));
vi.mock("@/apps/xdesign/designGenerationRecovery", () => ({ decodeGenerationTarget: () => null }));
vi.mock("@/apps/xdesign/railIntentStore", () => ({ useRailIntent: { getState: () => ({ request: fixture.requestRail }) } }));
vi.mock("@/features/agents/dispatchSend", () => ({ dispatchCancel: fixture.dispatchCancel }));
vi.mock("@/store/modelPrefsStore", () => ({ useModelPrefs: { getState: () => ({ modelFor: () => "model" }) } }));

function task(surface: FocusedTask["surface"], chatId = "original"): FocusedTask {
  return { source: "focused", surface, chatId, app: surface, target: "Original task", id: "turn", updatedAt: 0, state: "resumable" };
}

beforeEach(() => {
  vi.resetAllMocks();
  fixture.enabled.mockReturnValue(true);
  fixture.checkpoint.mockResolvedValue({ turn_id: "turn" });
  fixture.getChatById.mockImplementation(async () => ({
    origin: "archives", messages_json: JSON.stringify([{ role: "user", id: "turn" }]),
  }));
  fixture.getDesignProjects.mockReturnValue({ init: vi.fn(), openProject: vi.fn(), activeId: "project", registry: [{ id: "project" }] });
  fixture.getInfinity.mockReturnValue({});
});

it("opens the Archives conversation and reveals its existing chat, while leaving a different running chat alone", async () => {
  fixture.getAppChats.mockReturnValue({ threads: { archives: { threadId: "other", running: true } } });
  await expect(openFocusedTask(task("archives"))).rejects.toThrow("Wait for the current");
  expect(fixture.openChatById).not.toHaveBeenCalled();
  fixture.getAppChats.mockReturnValue({ threads: { archives: { threadId: "original" } } });
  await openFocusedTask(task("archives"));
  expect(fixture.openChatById).toHaveBeenCalledWith("original");
  expect(fixture.revealChat).toHaveBeenCalledOnce();
});

it("waits for the original Orion project layout before opening the chat", async () => {
  const project = { id: "project", name: "Original project" };
  fixture.getChatById.mockResolvedValue({ origin: "orion", project_id: "project", messages_json: '[{"role":"user","id":"turn"}]' });
  fixture.getProjectById.mockResolvedValue(project);
  fixture.getCodeChat.mockReturnValue({ active: { id: "original" } });
  const steps: string[] = [];
  fixture.getProjects.mockReturnValue({ active: project, switchToProject: async () => { steps.push("project"); } });
  fixture.layoutReady.mockImplementation(async () => { steps.push("layout"); });
  fixture.openChatById.mockImplementation(async () => { steps.push("chat"); });
  await openFocusedTask(task("orion"));
  expect(steps).toEqual(["project", "layout", "chat"]);
});

it("opens the saved XDesign page before restoring the conversation", async () => {
  const switchPage = vi.fn();
  fixture.getDesign.mockReturnValue({ pages: [{ id: "page-a" }, { id: "page-b" }], activePageId: "page-a", switchPage });
  fixture.getChatById.mockResolvedValue({ origin: "xdesign", messages_json: JSON.stringify([
    { role: "user", id: "turn", recoveryCanvas: JSON.stringify(["project", "page-b"]) },
  ]) });
  fixture.getAppChats.mockReturnValue({ threads: { xdesign: { threadId: "original" } } });
  await openFocusedTask(task("xdesign"));
  expect(switchPage).toHaveBeenCalledWith("page-b");
  expect(fixture.openChatById).toHaveBeenCalledWith("original");
  expect(fixture.requestRail).toHaveBeenCalledWith("open");
});

it("opens the original FX board and rejects a replaced run before changing scenes", async () => {
  const key = "xdesign.fxThread.project.board.board-b";
  const setOpen = vi.fn();
  fixture.getDesign.mockReturnValue({ infinity: { boards: [{ id: "board-b", kind: "fx" }] } });
  fixture.loadFxThread.mockResolvedValue({ thread: { runId: "new-turn" } });
  await expect(openFocusedTask(task("fx", key))).rejects.toThrow("This task has changed");
  expect(fixture.focusInfinity).not.toHaveBeenCalled();
  fixture.loadFxThread.mockResolvedValue({ thread: { runId: "turn" } });
  fixture.getAssist.mockReturnValue({ scope: key, setOpen });
  await openFocusedTask(task("fx", key));
  expect(fixture.focusInfinity).toHaveBeenCalledWith("board-b");
  expect(setOpen).toHaveBeenCalledWith(true);
  expect(fixture.openApp).toHaveBeenCalledWith("xdesign");
});

it("can stop the listed run and refuses to stop a replacement run in the same conversation", async () => {
  fixture.checkpoint.mockResolvedValue({ turn_id: "turn", state: "running" });
  fixture.getAppChats.mockReturnValue({ threads: { archives: { running: true, threadId: "original", messages: [{ id: "turn", role: "user" }] } } });
  const endRun = beginUiRun("original");
  const entry = { ...task("archives"), activeRunId: currentUiRun("original")! };
  try {
    await stopFocusedTask(entry);
    expect(fixture.dispatchCancel).toHaveBeenCalledWith("original", "model");
  } finally { endRun(); }

  const endReplacement = beginUiRun("original");
  try {
    await expect(stopFocusedTask(entry)).rejects.toThrow("ended or changed");
    expect(fixture.dispatchCancel).toHaveBeenCalledOnce();
  } finally { endReplacement(); }
});
