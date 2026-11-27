import { getChatById, type SearchHit } from "@/lib/db";
import { useArchives } from "@/apps/archives/useArchives";
import { useShell } from "@/shell/store/useShell";
import { appRegistry } from "@/plugins/appRegistry";
import { useAppChat, type AppChatMessage, type AppChatThread } from "@/store/appChatStore";
import { useWorkspace } from "@/components/workspace/workspaceStore";
import { useLayoutStore } from "@/store/layoutStore";
import { log } from "@/lib/log";
import { getAppRunCheckpoint, restoreAppRun } from "@/features/agents/appChatSessions";

/**
 * Resume a Claude conversation by chat id. Routes by `origin` first (set
 * since migration 0012), then falls back to `project_id`:
 *   - origin='xdesign' → useAppChat.threads.xdesign + open XDesign
 *   - origin='orion' or project_id set → useChatStore + open Orion claude tab
 *   - origin='archives' or null (legacy) → useAppChat.threads.archives + open Archives
 * Safe to call from anywhere (sidebar search, command palette, Past chats list).
 */
export async function openChatById(chatId: string): Promise<void> {
  const row = await getChatById(chatId);
  if (!row) {
    log.warn("openChatById: chat not found", chatId);
    return;
  }
  let messages: unknown = [];
  try {
    messages = JSON.parse(row.messages_json);
  } catch {
    messages = [];
  }

  // R.O.S.I.E lives in its own store + floating overlay. Resume there
  // directly rather than rebuilding the message shape for the app-chat path.
  if (row.origin === "rosie") {
    const m = await import("@/features/rosie/rosieStore");
    await m.useRosie.getState().loadThread(row.id);
    m.useRosie.getState().openPanel();
    return;
  }

  // Orion has a different message shape (tool blocks, etc.) — keep its
  // restore path distinct from the simple {role,content} app-chat path.
  if (row.origin === "orion" || (!row.origin && row.project_id)) {
    if (!appRegistry.has("orion")) {
      log.warn("openChatById: Orion editor plugin is disabled", chatId);
      return;
    }
    const { openOrionChat } = await import("@/apps/orion/chatSessions");
    const { chatFromRow } = await import("@/apps/orion/PastChats");
    await openOrionChat(chatFromRow(row));
    useShell.getState().openApp("orion");
    useWorkspace.getState().openTab({ kind: "claude" });
    useLayoutStore.getState().setRightOpen(true);
    return;
  }

  const appChatMessages: AppChatMessage[] = Array.isArray(messages)
    ? (messages as Array<unknown>)
        .filter(
          (m): m is AppChatMessage =>
            !!m &&
            typeof m === "object" &&
            (("role" in (m as object) && (m as { role: string }).role === "user") ||
              (m as { role: string }).role === "assistant") &&
            typeof (m as { content: unknown }).content === "string",
        )
        .map((m) => ({
          id: typeof m.id === "string" ? m.id : crypto.randomUUID(),
          role: m.role,
          content: m.content,
          pending: m.pending === true,
          checkpointTurnId: typeof m.checkpointTurnId === "string" ? m.checkpointTurnId : undefined,
          recoveryCanvas: typeof m.recoveryCanvas === "string" ? m.recoveryCanvas : undefined,
          recoveryGeneration: typeof m.recoveryGeneration === "string" ? m.recoveryGeneration : undefined,
          editResult: m.role === "assistant" && typeof m.editResult === "string" ? m.editResult : undefined,
        }))
    : [];

  const restored: AppChatThread = {
    threadId: row.id,
    title: row.title,
    messages: appChatMessages,
    running: false,
    pendingAssistantId: null,
    activeStreamId: null,
    sessionId: row.session_id,
    totalCostUsd: row.total_cost_usd,
    error: null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  const app = row.origin === "xdesign" ? "xdesign" : "archives";
  if (app === "xdesign" && !appRegistry.has(app)) {
    log.warn("openChatById: XDesign plugin is disabled", chatId);
    return;
  }
  const previous = useAppChat.getState().threads[app].threadId;
  const checkpoint = await getAppRunCheckpoint(app, row.id).catch(error => {
    log.warn("Agent run checkpoint unavailable", error);
    return null;
  });
  const current = useAppChat.getState().threads[app];
  if (!current.running && current.threadId === previous) {
    useAppChat.getState().restoreThread(app, restoreAppRun(app, restored, checkpoint));
  }
  useShell.getState().openApp(app);
}

/**
 * Navigate to a search hit. Shared between the Archives sidebar search and
 * the global Spotlight (⌘K) so both surfaces stay in sync about what
 * "opening" each entity kind means.
 */
export async function routeToSearchHit(hit: SearchHit): Promise<void> {
  const archives = useArchives.getState();

  if (hit.entityType === "asset") {
    useShell.getState().openApp("archives");
    archives.setView("media");
    archives.setPreviewingAssetId(hit.entityId);
    return;
  }

  if (hit.entityType === "chat") {
    await openChatById(hit.entityId);
    return;
  }

  // Notes — route by kind.
  useShell.getState().openApp("archives");
  switch (hit.noteKind) {
    case "project":
      archives.setView("projects");
      archives.setOpenProjectId(hit.entityId);
      return;
    case "journal":
      archives.setView("journal");
      archives.setSelectedNoteId(hit.entityId);
      return;
    case "note":
    default:
      archives.setView("notes");
      archives.setOpenNoteId(hit.entityId);
      return;
  }
}
