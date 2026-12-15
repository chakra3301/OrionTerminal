import type { WorkflowRef } from "@/features/agents/workflowBudget";
import { Channel, invoke } from "@tauri-apps/api/core";
import { currentUiRun } from "@/features/agents/uiActionRuns";

export type TreeNode = {
  name: string;
  path: string;
  is_dir: boolean;
  children: TreeNode[] | null;
};

export type GitFileStatus = {
  path: string;
  index: string;
  worktree: string;
};

/** Per-run overrides for an agent CLI; unset = the CLI's own default. */
export type AgentRunOptions = { model?: string | null; effort?: string | null; mode?: string | null };

export type AgentCliInfo = {
  installed: boolean;
  path: string | null;
  version: string | null;
  install: string;
  models: { id: string; label: string; group: string | null }[];
  defaultModel: string | null;
  defaultEffort: string | null;
  efforts: string[];
  account: string | null;
};

export type GitStatus = {
  branch: string;
  ahead: number;
  behind: number;
  files: GitFileStatus[];
  is_repo: boolean;
  /** Tracks a remote branch; when false Push publishes the branch. */
  upstream?: boolean;
  has_remote?: boolean;
};

export type SearchMatch = {
  line: number;
  column: number;
  preview: string;
};

export type FileMatches = {
  path: string;
  matches: SearchMatch[];
};

export type InlineEditCtxPayload = {
  path: string;
  language: string;
  selectionText: string;
  contextBefore: string;
  contextAfter: string;
  /** Cross-file snippets from the codebase semantic index. */
  extraContext?: string;
};

export const ipc = {
  readDirTree: (path: string, maxDepth = 6): Promise<TreeNode> =>
    invoke<TreeNode>("read_dir_tree", { path, maxDepth }),
  readFile: (path: string): Promise<string> =>
    invoke<string>("read_file", { path }),
  themeReadMarkdown: (path: string): Promise<string> =>
    invoke<string>("theme_read_markdown", { path }),
  readFileBase64: (path: string): Promise<string> =>
    invoke<string>("read_file_base64", { path }),
  countFiles: (path: string): Promise<number> =>
    invoke<number>("count_files", { path }),
  analysisWorkDir: (): Promise<string> => invoke("analysis_work_dir"),
  pathExists: (path: string): Promise<boolean> =>
    invoke<boolean>("path_exists", { path }),
  saveFileAtomic: (path: string, contents: string): Promise<void> =>
    invoke("save_file_atomic", { path, contents }),
  writeFileBase64: (path: string, data: string): Promise<void> =>
    invoke("write_file_base64", { path, data }),
  searchInFiles: (
    root: string,
    query: string,
    caseSensitive = false,
    maxResults = 2000,
  ): Promise<FileMatches[]> =>
    invoke<FileMatches[]>("search_in_files", {
      root,
      query,
      caseSensitive,
      maxResults,
    }),
  createPath: (path: string, isDir: boolean): Promise<void> =>
    invoke("create_path", { path, isDir }),
  renamePath: (from: string, to: string): Promise<void> =>
    invoke("rename_path", { from, to }),
  deletePath: (path: string): Promise<void> =>
    invoke("delete_path", { path }),
  revealInOs: (path: string): Promise<void> =>
    invoke("reveal_in_os", { path }),

  gitWorkingDiff: (root: string): Promise<string> =>
    invoke<string>("git_working_diff", { root }),
  gitStatus: (root: string): Promise<GitStatus> =>
    invoke<GitStatus>("git_status", { root }),
  gitHeadContent: (root: string, path: string): Promise<string> =>
    invoke<string>("git_head_content", { root, path }),
  gitStage: (root: string, paths: string[]): Promise<void> =>
    invoke("git_stage", { root, paths }),
  gitUnstage: (root: string, paths: string[]): Promise<void> =>
    invoke("git_unstage", { root, paths }),
  gitDiscard: (root: string, paths: string[]): Promise<void> =>
    invoke("git_discard", { root, paths }),
  gitCommit: (root: string, message: string): Promise<string> =>
    invoke<string>("git_commit", { root, message }),
  gitPush: (root: string): Promise<string> => invoke<string>("git_push", { root }),
  gitPull: (root: string): Promise<string> => invoke<string>("git_pull", { root }),
  gitCreateBranch: (root: string, name: string): Promise<string> =>
    invoke<string>("git_create_branch", { root, name }),
  // Agent tabs' Chat view: one headless CLI turn, streamed as `agent:event`.
  agentChatSend: (
    agent: "claude" | "codex" | "hermes" | "pi",
    chatId: string,
    prompt: string,
    cwd: string,
    sessionId: string | null,
    options: AgentRunOptions = {},
  ): Promise<void> => invoke("agent_chat_send", { agent, chatId, prompt, cwd, sessionId, options }),
  agentCliInfo: (agent: "claude" | "codex" | "hermes" | "pi"): Promise<AgentCliInfo> =>
    invoke<AgentCliInfo>("agent_cli_info", { agent }),
  agentChatCancel: (chatId: string): Promise<void> => invoke("agent_chat_cancel", { chatId }),
  gitBranches: (root: string): Promise<{ current: string; branches: string[] }> =>
    invoke("git_branches", { root }),
  gitCheckout: (root: string, branch: string): Promise<string> =>
    invoke<string>("git_checkout", { root, branch }),
  gitFileDiff: (root: string, path: string): Promise<string> =>
    invoke<string>("git_file_diff", { root, path }),
  gitBlameLine: (
    root: string,
    path: string,
    line: number,
  ): Promise<{ author: string; time: number; summary: string; sha: string } | null> =>
    invoke("git_blame_line", { root, path, line }),

  lspProbe: (cmd: string): Promise<boolean> => invoke<boolean>("lsp_probe", { cmd }),
  lspStart: (
    serverId: string,
    cmd: string,
    args: string[],
    root: string,
  ): Promise<void> => invoke("lsp_start", { serverId, cmd, args, root }),
  lspSend: (serverId: string, message: string): Promise<void> =>
    invoke("lsp_send", { serverId, message }),
  lspStop: (serverId: string): Promise<void> => invoke("lsp_stop", { serverId }),

  autocompleteRun: (ctx: {
    path: string;
    language: string;
    prefix: string;
    suffix: string;
    diagnostics?: string;
    recentEdits?: string;
  }): Promise<string> => invoke<string>("autocomplete_run", { ctx }),

  apiKeySet: (key: string): Promise<void> => invoke("api_key_set", { key }),
  apiKeyClear: (): Promise<void> => invoke("api_key_clear"),
  apiKeyStatus: (): Promise<boolean> => invoke<boolean>("api_key_status"),


  providerKeySet: (keyRef: string, key: string): Promise<void> =>
    invoke("provider_key_set", { keyRef, key }),
  providerKeyClear: (keyRef: string): Promise<void> =>
    invoke("provider_key_clear", { keyRef }),
  providerKeyStatus: (keyRef: string): Promise<boolean> =>
    invoke("provider_key_status", { keyRef }),
  providerListModels: (providerId: string): Promise<{ id: string; label: string }[]> =>
    invoke("provider_list_models", { providerId }),

  nousDeviceStart: (): Promise<{
    deviceCode: string;
    userCode: string;
    verificationUriComplete: string;
    interval: number;
    expiresIn: number;
  }> => invoke("nous_device_start"),
  nousDevicePoll: (
    keyRef: string,
    deviceCode: string,
    interval: number,
    expiresIn: number,
  ): Promise<void> =>
    invoke("nous_device_poll", { keyRef, deviceCode, interval, expiresIn }),
  nousOauthStatus: (keyRef: string): Promise<boolean> =>
    invoke("nous_oauth_status", { keyRef }),
  nousOauthClear: (keyRef: string): Promise<void> =>
    invoke("nous_oauth_clear", { keyRef }),

  inlineEditRun: (
    streamId: string,
    prompt: string,
    ctx: InlineEditCtxPayload,
    mode?: "edit" | "ask",
  ): Promise<void> =>
    invoke("inline_edit_run", { streamId, prompt, ctx, mode: mode ?? null }),
  inlineEditCancel: (streamId: string): Promise<void> =>
    invoke("inline_edit_cancel", { streamId }),

  messagesChatRun: (
    chatId: string,
    system: string,
    messages: Array<{ role: "user" | "assistant"; content: unknown }>,
    tools?: unknown,
    model?: string,
  ): Promise<void> =>
    invoke("messages_chat_run", {
      chatId,
      system,
      messages,
      tools: tools ?? null,
      model: model ?? null,
    }),
  messagesChatCancel: (chatId: string): Promise<void> =>
    invoke("messages_chat_cancel", { chatId }),

  claudeSend: (
    chatId: string,
    prompt: string,
    projectRoot: string | null,
    sessionId: string | null,
    imagePath: string | null = null,
    model: string | null = null,
    systemAppend: string | null = null,
    allowedTools: string[] | null = null,
    checkpointTurnId?: string,
    cliRecovery?: { scope: string; projectId?: string },
    expectedAccount?: string,
    workflow?: WorkflowRef,
  ): Promise<void> =>
    invoke("claude_send", {
      chatId,
      ...(workflow && { workflow }),
      uiRunId: currentUiRun(chatId),
      prompt,
      projectRoot,
      sessionId,
      imagePath,
      model,
      systemAppend,
      allowedTools,
      ...(checkpointTurnId === undefined ? {} : { checkpointTurnId }),
      ...(cliRecovery === undefined ? {} : { cliRecovery }),
      ...(expectedAccount === undefined ? {} : { expectedAccount }),
    }),
  claudeCancel: (chatId: string): Promise<void> =>
    invoke("claude_cancel", { chatId }),
  runtimeSend: (
    chatId: string,
    providerId: string,
    model: string,
    system: string,
    history: Array<{ role: "user" | "assistant"; content: string }>,
    allowedTools: string[],
    reviewedProviderIdentity?: string,
    checkpointTurnId?: string,
    recoveryPreamble?: string,
    workflow?: WorkflowRef,
  ): Promise<void> =>
    invoke(reviewedProviderIdentity === undefined ? "runtime_send" : "runtime_send_reviewed", {
      chatId,
      ...(workflow && { workflow }),
      uiRunId: currentUiRun(chatId),
      providerId,
      model,
      system,
      history,
      allowedTools,
      ...(checkpointTurnId === undefined ? {} : { checkpointTurnId, recoveryPreamble }),
      ...(reviewedProviderIdentity === undefined ? {} : { reviewedProviderIdentity }),
    }),
  runtimeResume: (args: {
    chatId: string;
    turnId: string;
    projectId?: string;
    projectRoot?: string;
    providerId: string;
    model: string;
    system: string;
    allowedTools: string[];
    recoveryPreamble: string;
  }): Promise<void> =>
    invoke("runtime_resume", { ...args, uiRunId: currentUiRun(args.chatId) }),
  runtimeCancel: (chatId: string): Promise<void> =>
    invoke("runtime_cancel", { chatId }),
  runtimeSteer: (chatId: string, text: string): Promise<void> =>
    invoke("runtime_steer", { chatId, text }),
  cliSend: (
    engine: "codex_cli" | "gemini_cli",
    chatId: string,
    prompt: string,
    projectRoot: string | null,
    sessionId: string | null,
    model: string,
    systemAppend: string,
    imagePath: string | null = null,
    allowedTools: string[] | null = null,
    checkpointTurnId?: string,
    cliRecovery?: { scope: string; projectId?: string; resumeChat?: boolean },
    expectedAccount?: string,
    workflow?: WorkflowRef,
  ): Promise<void> =>
    invoke("cli_send", {
      ...(workflow && { workflow }),
      uiRunId: currentUiRun(chatId),
      engine,
      chatId,
      prompt,
      projectRoot,
      sessionId,
      model,
      systemAppend,
      imagePath,
      allowedTools,
      ...(checkpointTurnId === undefined ? {} : { checkpointTurnId }),
      ...(cliRecovery === undefined ? {} : { cliRecovery }),
      ...(expectedAccount === undefined ? {} : { expectedAccount }),
    }),
  cliCancel: (chatId: string): Promise<void> => invoke("cli_cancel", { chatId }),
  cliStatus: (
    engine: "codex_cli" | "gemini_cli",
  ): Promise<{
    installed: boolean;
    loggedIn: boolean;
    version: string | null;
    detail: string;
    authMode: string | null;
    subscriptionReady: boolean;
    imageReady: boolean;
  }> => invoke("cli_status", { engine }),
  openDevtools: (): Promise<void> => invoke("open_devtools"),
  claudeStatus: (): Promise<{ installed: boolean; loggedIn: boolean; version: string | null; detail: string }> =>
    invoke("claude_status"),
  cliLogin: (engine: "claude" | "codex_cli" | "gemini_cli"): Promise<void> =>
    invoke("cli_login", { engine }),
  cliLogout: (engine: "claude" | "codex_cli"): Promise<void> => invoke("cli_logout", { engine }),
  cliAuthScope: (engine: "claude" | "codex_cli" | "gemini_cli"): Promise<{ directory: string; shared: boolean }> =>
    invoke("cli_auth_scope", { engine }),

  // Command Center — drive a profile as a headless `pi` run.
  piSend: (
    runId: string,
    prompt: string,
    model: string,
    sessionId: string,
    systemAppend: string,
    wikiRoot: string,
  ): Promise<void> =>
    invoke("pi_send", {
      runId,
      prompt,
      model,
      sessionId,
      systemAppend,
      wikiRoot,
    }),
  piCancel: (runId: string): Promise<void> => invoke("pi_cancel", { runId }),
  piOneshot: (
    prompt: string,
    model: string,
    systemAppend: string,
    wikiRoot: string,
  ): Promise<{ result: string; cost: number }> =>
    invoke("pi_oneshot", { prompt, model, systemAppend, wikiRoot }),
  ccWorkspacePath: (wikiRoot: string): Promise<string> =>
    invoke("cc_workspace_path", { wikiRoot }),
  ccRecentArtifacts: (
    wikiRoot: string,
    sinceMs: number,
    limit: number,
  ): Promise<string[]> =>
    invoke("cc_recent_artifacts", { wikiRoot, sinceMs, limit }),
  ccOpenPath: (path: string, reveal: boolean): Promise<void> =>
    invoke("cc_open_path", { path, reveal }),
  ccReadImage: (path: string): Promise<string> =>
    invoke("cc_read_image", { path }),
  ccVaultPages: (
    wikiRoot: string,
    limit: number,
  ): Promise<{ title: string; path: string; kind: string; mtime: number }[]> =>
    invoke("cc_vault_pages", { wikiRoot, limit }),
  ccVaultGraph: (
    wikiRoot: string,
  ): Promise<{
    nodes: { id: string; title: string; kind: string; path: string }[];
    edges: { from: string; to: string }[];
  }> => invoke("cc_vault_graph", { wikiRoot }),
  piStatus: (): Promise<{
    installed: boolean;
    loggedIn: boolean;
    version: string | null;
    detail: string;
  }> => invoke("pi_status", {}),
  // Learn section — one-shot subscription-CLI call. `allowWeb=true` enables
  // WebSearch so the model can find real links; `allowWeb=false` (default) is
  // tool-less and faster (graph/lesson/grade generation).
  learnClaudeCall: (
    prompt: string,
    model: string,
    allowWeb = false,
  ): Promise<{ result: string; cost: number; model: string }> =>
    invoke("learn_claude_call", { prompt, model, allowWeb }),

  // RepoLens — JSON-envelope claude call (model-parameterized), public-registry
  // fetchers, and an optional GitHub token (keychain) for higher rate limits.
  repolensClaudeCall: (
    prompt: string,
    model: string,
  ): Promise<{ result: string; cost: number; model: string }> =>
    invoke("repolens_claude_call", { prompt, model }),
  repolensFetchRepo: (
    platform: string,
    repoId: string,
  ): Promise<import("@/apps/archives/repolens/types").RepoData> =>
    invoke("repolens_fetch_repo", { platform, repoId }),
  repolensFetchSource: (
    repoId: string,
  ): Promise<import("@/apps/archives/repolens/types").RepoSource> =>
    invoke("repolens_fetch_source", { repoId }),
  githubTokenSet: (token: string): Promise<void> =>
    invoke("github_token_set", { token }),
  githubTokenClear: (): Promise<void> => invoke("github_token_clear"),
  githubTokenStatus: (): Promise<boolean> => invoke("github_token_status"),

  // Hermes — dispatch a task's swarm of parallel claude agents. Returns the
  // number of agents launched; progress arrives via `hermes:*` events.
  hermesDispatchTask: (
    taskId: string,
    projectRoot: string | null = null,
  ): Promise<number> =>
    invoke<number>("hermes_dispatch_task", { taskId, projectRoot }),
  hermesContinueAgent: (
    agentId: string,
    projectRoot: string | null,
  ): Promise<void> =>
    invoke("hermes_continue_agent", { agentId, projectRoot }),
  hermesStopTask: (taskId: string): Promise<void> =>
    invoke("hermes_stop_task", { taskId }),
  hermesStopAgent: (agentId: string): Promise<void> =>
    invoke("hermes_stop_agent", { agentId }),

  // RepoLens website rip — kick off a rip (returns the rip id); progress
  // arrives via events. Cancel/continue/delete operate on the rip id.
  repolensWebsiteRip: (
    url: string,
    model: string | null = null,
  ): Promise<string> =>
    invoke<string>("repolens_website_rip", { url, model }),
  repolensWebsiteCancel: (id: string): Promise<void> =>
    invoke("repolens_website_cancel", { id }),
  repolensWebsiteContinue: (id: string): Promise<void> =>
    invoke("repolens_website_continue", { id }),
  repolensWebsiteDelete: (id: string): Promise<void> =>
    invoke("repolens_website_delete", { id }),
  repolensWebsiteExtractDesign: (
    id: string,
    model: string | null = null,
  ): Promise<string> =>
    invoke<string>("repolens_website_extract_design", { id, model }),

  terminalOpen: (
    ptyId: string,
    cwd: string,
    cols: number,
    rows: number,
  ): Promise<void> => invoke("terminal_open", { ptyId, cwd, cols, rows }),
  terminalOpenClaude: (
    ptyId: string,
    cwd: string,
    cols: number,
    rows: number,
  ): Promise<void> =>
    invoke("terminal_open_claude", { ptyId, cwd, cols, rows }),
  terminalOpenAgent: (
    agent: "claude" | "codex" | "hermes" | "pi",
    ptyId: string,
    cwd: string,
    cols: number,
    rows: number,
  ): Promise<void> =>
    invoke("terminal_open_agent", { agent, ptyId, cwd, cols, rows }),
  terminalWrite: (ptyId: string, data: string): Promise<void> =>
    invoke("terminal_write", { ptyId, data }),
  terminalResize: (ptyId: string, cols: number, rows: number): Promise<void> =>
    invoke("terminal_resize", { ptyId, cols, rows }),
  terminalKill: (ptyId: string): Promise<void> =>
    invoke("terminal_kill", { ptyId }),

  assetStoreFile: (
    sourcePath: string,
  ): Promise<{
    id: string;
    kind: "image" | "video" | "audio" | "doc" | "model" | "other";
    mimeType: string;
    sizeBytes: number;
    originalName: string;
    filePath: string;
  }> => invoke("asset_store_file", { sourcePath }),
  assetStoreBytes: (
    bytes: number[],
    suggestedName: string,
    mimeTypeHint: string,
  ): Promise<{
    id: string;
    kind: "image" | "video" | "audio" | "doc" | "model" | "other";
    mimeType: string;
    sizeBytes: number;
    originalName: string;
    filePath: string;
  }> =>
    invoke("asset_store_bytes", { bytes, suggestedName, mimeTypeHint }),
  assetDeleteFile: (filePath: string): Promise<void> =>
    invoke("asset_delete_file", { filePath }),
  xdesignSnapshotWrite: (bytes: number[]): Promise<string> =>
    invoke("xdesign_snapshot_write", { bytes }),
  xdesignImageGen: (
    providerKind: string,
    baseUrl: string,
    keyRef: string,
    model: string,
    prompt: string,
    size: string,
    workflow?: WorkflowRef,
  ): Promise<{ b64: string; mime: string }> =>
    invoke("xdesign_image_gen", { providerKind, baseUrl, keyRef, model, prompt, size, ...(workflow && { workflow }) }),
  xdesignGenerateCanvasImage: (request: {
    chatId: string; turnId: string; providerKind: string; baseUrl: string;
    keyRef: string; model: string; prompt: string; size: string;
  }): Promise<string> => invoke("xdesign_generate_canvas_image", { request }),
  xdesignRecoverCanvasImage: (chatId: string, turnId: string): Promise<boolean> =>
    invoke("xdesign_recover_canvas_image", { chatId, turnId }),
  xdesignFetchUrl: (url: string): Promise<string> =>
    invoke("xdesign_fetch_url", { url }),
  xdesignSaveBytes: (path: string, bytes: number[]): Promise<void> =>
    invoke("xdesign_save_bytes", { path, bytes }),
  fsWatchSetRoot: (path: string | null): Promise<void> =>
    invoke("fs_watch_set_root", { path }),
  uiBridgeRespond: (
    requestId: string,
    ok: boolean,
    data: unknown,
    error: string | null,
  ): Promise<void> =>
    invoke("ui_bridge_respond", { requestId, ok, data, error }),

  wallpaperStoreFile: (
    sourcePath: string,
  ): Promise<{ filePath: string; originalName: string }> =>
    invoke("wallpaper_store_file", { sourcePath }),
  wallpaperClearFile: (filePath: string): Promise<void> =>
    invoke("wallpaper_clear_file", { filePath }),

  characterStoreFile: (
    sourcePath: string,
  ): Promise<{ filePath: string; originalName: string }> =>
    invoke("character_store_file", { sourcePath }),
  characterClearFile: (filePath: string): Promise<void> =>
    invoke("character_clear_file", { filePath }),

  pluginInspectIntakeDirectory: (sourcePath: string): Promise<import("@/plugins/communityTypes").CommunityPluginInspection> =>
    invoke("plugin_inspect_intake_directory", { sourcePath }),
  pluginInstallIntakeDirectory: (sourcePath: string, expectedFingerprint: string, approvedPermissions: string[], rightsReviewed: boolean): Promise<import("@/plugins/communityTypes").InstalledCommunityPlugin> =>
    invoke("plugin_install_intake_directory", { sourcePath, expectedFingerprint, approvedPermissions, rightsReviewed }),
  pluginInstallPrepared: (selection: import("@/plugins/communityTypes").PreparedInstallSelection, rightsReviewed: boolean): Promise<import("@/plugins/communityTypes").InstalledCommunityPlugin> =>
    invoke("intake_prepared_install", { approval: { schemaVersion: 1, id: selection.id, outputHash: selection.outputHash, captureHash: selection.captureHash, fingerprint: selection.inspection.fingerprint, permissions: selection.inspection.manifest.permissions, rightsReviewed } }),
  pluginInspectDirectory: (sourcePath: string): Promise<import("@/plugins/communityTypes").CommunityPluginInspection> =>
    invoke("plugin_inspect_directory", { sourcePath }),
  pluginPreviousVersion: (pluginId: string): Promise<import("@/plugins/communityTypes").InstalledCommunityPlugin> =>
    invoke("plugin_previous_version", { pluginId }),
  pluginRollbackReviewed: (pluginId: string, expectedCurrent: import("@/plugins/communityTypes").InstalledCommunityPlugin, expectedPrevious: import("@/plugins/communityTypes").InstalledCommunityPlugin): Promise<import("@/plugins/communityTypes").InstalledCommunityPlugin> =>
    invoke("plugin_rollback_reviewed", { pluginId, expectedCurrent, expectedPrevious }),
  pluginInstallReviewedDirectory: (sourcePath: string, expectedFingerprint: string, approvedPermissions: string[], expectedState: import("@/plugins/communityTypes").InstalledCommunityPlugin | null): Promise<import("@/plugins/communityTypes").InstalledCommunityPlugin> =>
    invoke("plugin_install_reviewed_directory", { sourcePath, expectedFingerprint, approvedPermissions, expectedState }),
  pluginInstallDirectory: (
    sourcePath: string,
    expectedFingerprint: string,
    approvedPermissions: string[],
  ): Promise<import("@/plugins/communityTypes").InstalledCommunityPlugin> =>
    invoke("plugin_install_directory", { sourcePath, expectedFingerprint, approvedPermissions }),
  pluginRecoverInstalled: (): Promise<import("@/plugins/communityTypes").InstalledCommunityPlugin[]> =>
    invoke("plugin_recover_installed"),
  pluginListInstalled: (): Promise<import("@/plugins/communityTypes").InstalledCommunityPlugin[]> =>
    invoke("plugin_list_installed"),
  pluginSetEnabled: (pluginId: string, enabled: boolean): Promise<void> =>
    invoke("plugin_set_enabled", { pluginId, enabled }),
  pluginQuarantine: (pluginId: string, reason: string): Promise<void> =>
    invoke("plugin_quarantine", { pluginId, reason }),
  pluginRemoveReviewed: (pluginId: string, expectedCurrent: import("@/plugins/communityTypes").InstalledCommunityPlugin): Promise<void> =>
    invoke("plugin_remove_reviewed", { pluginId, expectedCurrent }),
  pluginRemove: (pluginId: string): Promise<void> =>
    invoke("plugin_remove", { pluginId }),
  pluginReadEntrypoint: (
    pluginId: string,
    kind: "ui" | "background",
  ): Promise<import("@/plugins/communityTypes").CommunityPluginEntrypoint> =>
    invoke("plugin_read_entrypoint", { pluginId, kind }),
  pluginWorkspaceGrant: (
    pluginId: string,
    selectedPath: string,
    mode: "read" | "readwrite",
  ): Promise<import("@/plugins/communityTypes").CommunityWorkspaceHandle> =>
    invoke("plugin_workspace_grant", { pluginId, selectedPath, mode }),
  pluginWorkspaceRevoke: (
    pluginId: string,
    handle: string,
  ): Promise<import("@/plugins/communityTypes").CommunityWorkspaceHandle[]> =>
    invoke("plugin_workspace_revoke", { pluginId, handle }),
  pluginBrokerCall: (pluginId: string, method: string, params: unknown): Promise<unknown> =>
    invoke("plugin_broker_call", { pluginId, method, params }),
  pluginEmpPackage: (): Promise<string> => invoke("plugin_emp_package"),
  pluginLocalServiceOpen: (pluginId: string, service: string, receive: (event: import("@/plugins/localServiceSession").LocalServiceEvent) => void): Promise<string> => {
    const onEvent = new Channel<import("@/plugins/localServiceSession").LocalServiceEvent>();
    onEvent.onmessage = receive;
    return invoke("plugin_local_service_open", { pluginId, service, onEvent });
  },
  pluginLocalServiceSend: (pluginId: string, channel: string, message: unknown): Promise<void> =>
    invoke("plugin_local_service_send", { pluginId, channel, message }),
  pluginLocalServiceClose: (pluginId: string, channel: string): Promise<void> =>
    invoke("plugin_local_service_close", { pluginId, channel }),
  pluginBootStatus: (): Promise<import("@/plugins/communityTypes").CommunityPluginSafeMode> =>
    invoke("plugin_boot_status"),
  pluginRuntimeBegin: (pluginIds: string[]): Promise<void> =>
    invoke("plugin_runtime_begin", { pluginIds }),
  pluginRuntimeReady: (): Promise<void> => invoke("plugin_runtime_ready"),
  pluginSafeModeClear: (): Promise<void> => invoke("plugin_safe_mode_clear"),

  systemStats: (): Promise<SystemStats> => invoke("system_stats"),
  claudeUsage: (): Promise<ClaudeUsage> => invoke("claude_usage"),
  claudeLimits: (): Promise<ClaudeLimits> => invoke("claude_limits"),
  subscriptionQuota: (providerId: string, allowKeychain = false): Promise<SubscriptionQuota> => invoke("subscription_quota", { providerId, allowKeychain }),

  spotifyNowPlaying: (): Promise<SpotifyNowPlaying> =>
    invoke("spotify_now_playing"),
  spotifyControl: (
    action: "playpause" | "play" | "pause" | "next" | "previous",
  ): Promise<void> => invoke("spotify_control", { action }),
  spotifySeek: (positionS: number): Promise<void> =>
    invoke("spotify_seek", { positionS }),
  spotifyConnect: (clientId: string): Promise<{ connected: boolean }> =>
    invoke("spotify_connect", { clientId }),
  spotifyStatus: (): Promise<{ connected: boolean }> =>
    invoke("spotify_status"),
  spotifyDisconnect: (): Promise<void> => invoke("spotify_disconnect"),
};

export type SpotifyNowPlaying = {
  connected: boolean;
  active: boolean;
  is_playing: boolean;
  track: string;
  artist: string;
  album: string;
  artwork_url: string;
  duration_ms: number;
  position_s: number;
  url: string;
  needs_reauth: boolean;
};

export type SystemStats = {
  cpu_percent: number;
  mem_used: number;
  mem_total: number;
  cpu_count: number;
};

export type UsageWindow = {
  input: number;
  output: number;
  cache_creation: number;
  cache_read: number;
  cost_usd: number;
  messages: number;
};

export type ClaudeUsage = {
  block: UsageWindow;
  block_start_ms: number;
  last_24h: UsageWindow;
};

/** Account endpoint readings, never estimated from local token totals. */
export type QuotaWindow = { id: string; label: string; usedPercent: number; resetAt: string | number | null; windowSeconds: number | null };
export type SubscriptionQuota = {
  status: "ok" | "auth" | "keychain_access" | "rate_limited" | "error" | "unavailable";
  message: string | null;
  plan: string | null;
  windows: QuotaWindow[];
  fetchedAt: number;
  retryAt: number | null;
  profile: null | {
    lifetime_tokens: number | null; peak_daily_tokens: number | null;
    longest_running_turn_sec: number | null; current_streak_days: number | null; longest_streak_days: number | null;
    daily_usage_buckets?: { start_date: string; tokens: number }[];
  };
  resetCredits: null | { availableCount: number; expiresAt: string[] };
};

/** Legacy unavailable response; retained for older monitor clients. */
export type ClaudeLimits = {
  ok: boolean;
  session_pct: number | null;
  session_reset: string | null;
  week_pct: number | null;
  week_reset: string | null;
  week_sonnet_pct: number | null;
  week_sonnet_reset: string | null;
};

export const learnClaudeCall = (
  prompt: string,
  model: string,
  allowWeb = false,
): Promise<{ result: string; cost: number; model: string }> =>
  ipc.learnClaudeCall(prompt, model, allowWeb);
