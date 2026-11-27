import { openChatById } from "@/apps/archives/searchNav";
import { useArchives } from "@/apps/archives/useArchives";
import { whenOrionLayoutReady } from "@/apps/orion/pluginContributions";
import { getChatById, getOrionRunCheckpoint, getProjectById } from "@/lib/db";
import { appRegistry } from "@/plugins/appRegistry";
import { useShell } from "@/shell/store/useShell";
import { useAppChat, type AppChatMessage } from "@/store/appChatStore";
import { useChatStore } from "@/store/chatStore";
import { useProjectStore } from "@/store/projectStore";
import { currentUiRun } from "@/features/agents/uiActionRuns";
import { fxTaskScope, type FocusedTask } from "./focusedTasks";

function lastPrompt(messages: string, beforeMessageId?: string) {
  const parsed: unknown = JSON.parse(messages);
  if (!Array.isArray(parsed)) throw new Error("The saved conversation could not be read.");
  const index = beforeMessageId ? parsed.findIndex(message => message?.id === beforeMessageId && message.role === "assistant") : parsed.length;
  if (index < 0) return;
  return parsed.slice(0, index).filter(message => message?.role === "user" && !message.steering).at(-1) as AppChatMessage | undefined;
}

async function openDesignProject(projectId: string, kind: "design" | "fx") {
  const { useXDProjects, projectKind } = await import("@/apps/xdesign/projectsStore");
  await useXDProjects.getState().init();
  const project = useXDProjects.getState().registry.find(item => item.id === projectId);
  if (!project || projectKind(project) !== kind) throw new Error("The original XDesign project is unavailable.");
  await useXDProjects.getState().openProject(projectId);
  if (useXDProjects.getState().activeId !== projectId) throw new Error("The active XDesign project changed. Open the task again.");
  return useXDProjects;
}

async function openDesignCanvas(prompt: AppChatMessage) {
  const target: unknown = prompt.recoveryCanvas && JSON.parse(prompt.recoveryCanvas);
  if (!Array.isArray(target) || target.length !== 2 || target.some(value => typeof value !== "string" || !value)) {
    throw new Error("This conversation does not have a saved XDesign project and page.");
  }
  const [projectId, pageId] = target as [string, string];
  const [{ useXDesign }, { useInfinity, focusInfinity }, { decodeGenerationTarget }] = await Promise.all([
    import("@/apps/xdesign/store"), import("@/apps/xdesign/infinity/runtime"), import("@/apps/xdesign/designGenerationRecovery"),
  ]);
  const projects = await openDesignProject(projectId, "design");
  const generation = decodeGenerationTarget(prompt.recoveryGeneration);
  const document = useXDesign.getState();
  const webBoardId = generation?.kind === "html" ? generation.boardId : undefined;
  if (webBoardId && !document.infinity?.boards.some(board => board.id === webBoardId && board.kind === "web")) {
    throw new Error("The original website board is unavailable.");
  }
  const boardId = webBoardId ?? (!document.pencilDocument ? document.infinity?.boards.find(board => board.kind === "design")?.id : undefined) ?? null;
  const view = useInfinity.getState();
  const focusedBoard = view.projectId === projectId ? view.focusId : null;
  if (focusedBoard !== boardId || (view.projectId === projectId && view.editId)) await focusInfinity(boardId);
  if (projects.getState().activeId !== projectId) throw new Error("The active XDesign project changed. Open the task again.");
  useShell.getState().openApp("xdesign");
  if (!document.pencilDocument) {
    if (!document.pages.some(page => page.id === pageId)) throw new Error("The original design page is unavailable.");
    if (document.activePageId !== pageId) document.switchPage(pageId);
    return;
  }

  const { usePencilWorkspace, pencilEditorProject } = await import("@/apps/xdesign/pencil/runtime");
  const editorForProject = () => pencilEditorProject() === projectId ? usePencilWorkspace.getState().editor : null;
  const editor = editorForProject() ?? await new Promise<ReturnType<typeof editorForProject>>(resolve => {
    const finish = () => {
      unsubscribe();
      clearTimeout(timeout);
      resolve(editorForProject());
    };
    const unsubscribe = usePencilWorkspace.subscribe(state => {
      if (editorForProject() || state.error) finish();
    });
    const timeout = setTimeout(finish, 5_000);
  });
  if (!editor || projects.getState().activeId !== projectId) throw new Error("The original canvas could not be opened.");
  if (!editor.graph.getPages().some(page => page.id === pageId)) throw new Error("The original design page is unavailable.");
  if (editor.state.currentPageId !== pageId) await editor.switchPage(pageId);
  if (editorForProject() !== editor || editor.state.currentPageId !== pageId) throw new Error("The active canvas changed. Open the task again.");
}

async function openFocusedFxTask(task: FocusedTask, messageId?: string) {
  const scope = fxTaskScope(task.chatId);
  if (!scope) throw new Error("The original FX scene is unavailable.");
  const [{ useFxAssist }, { loadFxThread }, { useInfinity, focusInfinity }, { useXDesign }] = await Promise.all([
    import("@/apps/xdesign/fx/fxAssist"), import("@/apps/xdesign/fx/fxAssistThread"),
    import("@/apps/xdesign/infinity/runtime"), import("@/apps/xdesign/store"),
  ]);
  const key = task.chatId as Parameters<typeof loadFxThread>[0];
  const { thread } = await loadFxThread(key);
  if (messageId ? !thread.items.some(item => item.kind === "assistant" && item.id === messageId)
    : thread.runId ? thread.runId !== task.id : thread.inProgress || !thread.items.some(item => item.kind === "user")) {
    throw new Error("This task has changed. Refresh Recent tasks to see the latest run.");
  }
  const assist = useFxAssist.getState;
  if (assist().busy && assist().scope !== key) throw new Error("Wait for the current FX Assist response before opening another scene.");
  await openDesignProject(scope.projectId, scope.boardId ? "design" : "fx");
  if (scope.boardId) {
    if (!useXDesign.getState().infinity?.boards.some(board => board.id === scope.boardId && board.kind === "fx")) {
      throw new Error("The original FX board is unavailable.");
    }
    const view = useInfinity.getState();
    if (view.fxBoardId !== scope.boardId || (view.focusId !== scope.boardId && view.editId !== scope.boardId)) {
      await focusInfinity(scope.boardId);
    }
  }
  const active = fxTaskScope(assist().scope ?? "");
  if (active?.projectId === scope.projectId && active.boardId === scope.boardId && assist().scope !== key) {
    assist().openBranch(scope.branchId);
  }
  if (assist().scope !== key) throw new Error("The active FX scene changed. Open the task again.");
  assist().setOpen(true);
  useShell.getState().openApp("xdesign");
}

export async function openFocusedTask(task: FocusedTask, messageId?: string) {
  const { surface, chatId } = task;
  if (!appRegistry.has(surface === "fx" ? "xdesign" : surface)) throw new Error(`Enable ${task.app} to open this task.`);
  if (!task.savedConversation && !messageId) {
    const receipt = await getOrionRunCheckpoint(chatId, surface === "fx" ? "fx" : undefined);
    if (receipt?.turn_id !== task.id) throw new Error("This task has changed. Refresh Recent tasks to see the latest run.");
  }
  if (surface === "fx") return openFocusedFxTask(task, messageId);

  const row = await getChatById(chatId);
  if (!row || row.origin !== surface) throw new Error("The original conversation is unavailable.");
  const prompt = lastPrompt(row.messages_json, messageId);
  if (!prompt || (!messageId && prompt.id !== task.id)) throw new Error("The original task is unavailable. Refresh Recent tasks to see saved work.");

  if (surface === "orion") {
    const project = row.project_id ? await getProjectById(row.project_id) : null;
    if (!project) throw new Error("The original Orion project is unavailable.");
    const chat = useChatStore.getState();
    const projects = useProjectStore.getState();
    if (chat.running && (chat.active?.id !== chatId || projects.active?.id !== project.id)) {
      throw new Error("Wait for the current Orion response before opening another task.");
    }
    await projects.switchToProject(project);
    await whenOrionLayoutReady(project.id);
    if (useProjectStore.getState().active?.id !== project.id) throw new Error("The active Orion project changed. Open the task again.");
    await openChatById(chatId);
    if (useChatStore.getState().active?.id !== chatId) throw new Error("The active Orion conversation changed. Open the task again.");
    return;
  }

  const active = () => useAppChat.getState().threads[surface];
  if (active().running && active().threadId !== chatId) throw new Error(`Wait for the current ${task.app} response before opening another task.`);
  if (surface === "xdesign" && !active().running && prompt.recoveryCanvas) await openDesignCanvas(prompt);
  await openChatById(chatId);
  if (active().threadId !== chatId) throw new Error("The active conversation changed. Open the task again.");
  if (surface === "archives") useArchives.getState().revealChat();
  else (await import("@/apps/xdesign/railIntentStore")).useRailIntent.getState().request("open");
}

export async function stopFocusedTask(task: FocusedTask) {
  const { chatId, surface, activeRunId } = task;
  const receipt = await getOrionRunCheckpoint(chatId, surface === "fx" ? "fx" : undefined);
  const assertActiveRun = () => {
    if (!activeRunId || receipt?.state !== "running" || receipt.turn_id !== task.id || currentUiRun(chatId) !== activeRunId) {
      throw new Error("This run has ended or changed. Refresh Recent tasks to see its status.");
    }
  };
  if (surface === "fx") {
    const [{ useFxAssist }, { loadFxThread }] = await Promise.all([
      import("@/apps/xdesign/fx/fxAssist"), import("@/apps/xdesign/fx/fxAssistThread"),
    ]);
    const { thread } = await loadFxThread(chatId as Parameters<typeof loadFxThread>[0]);
    const assist = useFxAssist.getState();
    assertActiveRun();
    if (assist.scope !== chatId || !assist.busy || thread.runId !== task.id) throw new Error("The original FX run is no longer active.");
    assist.cancel();
    return;
  }
  const [{ dispatchCancel }, { useModelPrefs }] = await Promise.all([
    import("@/features/agents/dispatchSend"), import("@/store/modelPrefsStore"),
  ]);
  const active = surface === "orion" ? useChatStore.getState().active : useAppChat.getState().threads[surface];
  const id = active && ("id" in active ? active.id : active.threadId);
  const prompt = active?.messages.filter(message => message.role === "user" && !("steering" in message && message.steering)).at(-1);
  assertActiveRun();
  if (id !== chatId || prompt?.id !== task.id) throw new Error("The original run is no longer active.");
  await dispatchCancel(chatId, useModelPrefs.getState().modelFor(surface));
}
