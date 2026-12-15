# Orion Studio system design

[Architecture overview](README.md) · [Repository map](../repo-map.md) · [Verification guide](../setup-and-verification.md#repeatable-gates)

A Studio window can show edits before they reach disk. To diagnose a missing change, identify **which component owns the live value, which write makes it durable, and which response marks it saved**. The answers differ for each editor.

[Storage](#what-gets-saved) · [Save flows](#save-flows) · [Search](#search-and-indexing) · [AI](#shared-ai-turns) · [Extensions](#plugins-and-imports) · [Collaboration](#optional-collaboration) · [Recovery](#failure-and-recovery) · [Performance](#performance-and-limits)

## What gets saved

| Data | Source of truth after restart | Implementation |
| --- | --- | --- |
| Window layout, theme, enabled apps, model preferences | JSON values in SQLite `app_state`, including `shell.layout` (default `windowx`, alternative `os`), `shell.windows`, `shell.focusedWindowId`, `plugins.state` and `models` | [App hydration and subscriptions](../../src/app/App.tsx), [AppStateKey](../../src/lib/db.ts) |
| Notes, journals and chats | SQLite `notes` and `chats`. Search text and vectors support retrieval. | [Database helpers](../../src/lib/db.ts), [schema history](../../src-tauri/migrations/) |
| Imported media | SQLite asset metadata points to files or bundles under the app data directory. | [assetsStore](../../src/store/assetsStore.ts) calls [asset.rs](../../src-tauri/src/asset.rs) to copy bytes before inserting a row. Check both steps. |
| Orion source code | Files in the user's project directory | [File buffers](../../src/store/tabsStore.ts) track working text and the last saved baseline. [Workspace layout](../../src/components/workspace/workspaceStore.ts) tracks tabs and splits. |
| XDesign | `xdesign.projects` indexes `xdesign.project.<id>` and `xdesign.fx.<id>` in `app_state`. Design documents can reference native image versions. | [Project registry](../../src/apps/xdesign/projectsStore.ts), [history](../../src-tauri/src/xdesign_history.rs), [Photo bundles](../../src-tauri/src/xdesign_photo_bundle.rs) |
| Orion DAW (development only) | IndexedDB `orion-daw` stores sessions and catalog entries. Exported projects live separately on disk. | [DAW persistence](../../src/apps/daw/persistence.ts), [file commands](../../src-tauri/src/daw_files.rs) |
| Orion Browser | `browser.session` in SQLite `app_state` stores tab and history data. WebKit manages website data. | [Session state](../../src/apps/browser/browserSession.ts), [native browser](../../src-tauri/src/orion_browser.m) |
| Provider access | SQLite stores provider settings and key references. API keys use OS keychain entries. Subscription CLIs manage their own login state. | [Native provider policy](../../src-tauri/src/runtime/policy.rs), [provider keys](../../src-tauri/src/provider_keys.rs), [Anthropic key](../../src-tauri/src/api_key.rs), [CLI auth](../../src-tauri/src/cli_auth.rs) |

[`getDb()`](../../src/lib/db.ts) caches the SQL plugin's load promise for `sqlite:orion.db`. Native code can open the same profile database with Rust SQLite connections. A sequence of frontend calls does not automatically form one transaction. For an example of related writes committed together, see [XDesign registry updates](../../src-tauri/src/xdesign_state.rs).

**Schema changes** are append-only. Add a numbered [migration](../../src-tauri/migrations/) and register it in [`database_migrations()`](../../src-tauri/src/lib.rs). Preserve startup backup ordering and test upgrades with a disposable profile. The local lock controls the UI. The database and its backups are unencrypted.

## Save flows

### Archives 47 notes

```mermaid
sequenceDiagram
    participant E as NoteEditor
    participant S as notesStore
    participant D as SQLite
    E->>S: Stage blocks and plaintext for note N
    E->>S: Flush after debounce
    S->>D: Update N with snapshot A
    E->>S: Stage newer revision B
    D-->>S: A updated one row
    Note over S: Keep B pending
    E->>S: Flush B
    S->>D: Update N with snapshot B
    alt One row updated and B still current
        D-->>S: Success
        S->>S: Clear draft and schedule indexing
    else Write failed or row missing
        D-->>S: Error
        S-->>E: Keep draft and offer retry
    end
```

[NoteEditor](../../src/features/notes/NoteEditor.tsx) stages edits immediately. It flushes the shared draft on a timer or when an editor with a pending timer unmounts. [notesStore](../../src/store/notesStore.ts) serializes work by note ID. [`updateNote`](../../src/lib/db.ts) requires exactly one affected row. An earlier success cannot clear a newer revision. A failed write stays in `pendingWrites` even when no request is running. [Regression tests](../../src/store/notesStore.recovery.test.ts)

### Orion source files

1. The [Save command](../../src/commands/builtins.ts) calls [`saveFileBuffer`](../../src/apps/orion/saveFileBuffer.ts). It snapshots a loaded buffer and queues writes by path. Save All can run different paths concurrently.
2. [`ipc.saveFileAtomic`](../../src/lib/ipc.ts) invokes [`save_file_atomic`](../../src-tauri/src/fs_ops.rs). Rust creates a unique temporary file beside the destination, copies existing permissions when available, writes and syncs the file, then renames it.
3. On success, [`markSaved`](../../src/store/tabsStore.ts) updates `original` to the snapshot that reached disk. Newer typing remains dirty. Activity logging and code indexing run separately. A failed save leaves the baseline unchanged and reports an error.

The queue orders saves from this editor. Another process can still change a file. For stale results, trace [watch events](../../src-tauri/src/fs_watch.rs) separately from [save acknowledgements](../../src/apps/orion/saveFileBuffer.test.ts).

### XDesign documents and images

[Store subscriptions](../../src/apps/xdesign/pluginContributions.ts) mark a project dirty and debounce saves. [`flushActive`](../../src/apps/xdesign/projectsStore.ts) selects the snapshot by project kind, saves it, then updates the registry timestamp separately. A registry write can fail even after the document reached disk. [Save state](../../src/apps/xdesign/saveState.ts) clears only the matching revision. A pending name edit has its own state.

| Operation | Write path | Consistency rule |
| --- | --- | --- |
| Design autosave | `setAppState` routes `xdesign.project.*` to [`xdesign_state_save`](../../src-tauri/src/xdesign_history.rs). | A transaction saves the document and any due automatic checkpoint. Checkpoints are rate-limited and deduplicated. |
| FX project | [`saveFxDoc`](../../src/apps/xdesign/projectsStore.ts) writes the FX key through [db.ts](../../src/lib/db.ts). | A scene on an [Infinity board](../../src/apps/xdesign/infinity/model.ts) belongs to its containing design. Look up the project kind before inspecting the key. |
| Create, import or delete | `commitProjectState` includes the registry in [`xdesign_state_commit`](../../src-tauri/src/xdesign_state.rs). | Rust validates keys and commits the SQLite changes together. [Import receipts](../../src-tauri/src/xdesign_project_imports.rs) help reconcile staged files after interrupted replies. |
| Photo mutation | [Photo runtime](../../src/apps/xdesign/photo/runtime.ts) sends the project, photo and version to [native Photo](../../src-tauri/src/xdesign_photo.rs). | Stale versions can be rejected. [Storage cleanup](../../src-tauri/src/xdesign_photo_storage.rs) must preserve versions referenced by saved projects, checkpoints and drafts. |
| Portable `.xdesign` file | [Project files](../../src/apps/xdesign/projectFiles.ts) flush and validate the design before [native archive export](../../src-tauri/src/xdesign_archive.rs). | Opening an archive stages a fresh project identity. Check both archive validation and registry publication. |

### DAW projects and browser sessions

Beta 3 excludes the DAW renderer and native audio commands. The shell skips unavailable apps when it restores a layout. Existing session data stays on disk.

- **DAW.** [Persistence](../../src/apps/daw/persistence.ts) commits session data and a catalog entry together. If a write fails, a temporary session can remain in memory. Export the project before quitting. A SQLite restore does not restore the session library. [Clock listeners](../../src/apps/daw/midiClockInput.ts) use session IDs so a late [CoreMIDI disconnect](../../src-tauri/src/daw_midi.rs) cannot stop a newer listener.
- **Browser.** [Session restore](../../src/apps/browser/browserSession.ts) validates saved tabs and history and tracks active tabs separately for personal and Rosie spaces. URL cleanup removes recognized credential parameters. [BrowserApp](../../src/apps/browser/BrowserApp.tsx) coordinates visibility and geometry with the [native host](../../src-tauri/src/orion_browser.rs). When investigating a blank tab, check the active space, selected tab and native view visibility together.

## Search and indexing

[Spotlight](../../src/shell/Spotlight.tsx) uses Fuse for apps, commands and other desktop entries. The `>` prefix limits results to commands. [Archive search](../../src/lib/searchHybrid.ts) shows validated SQLite full-text matches first. A full result page skips [semantic search](../../src/lib/semanticSearch.ts). Spotlight preserves the selection as more matches arrive. Semantic results fill remaining slots after deduplication by entity type and ID.

SQLite [triggers](../../src-tauri/migrations/0004_fix_search_triggers.sql) maintain the [FTS5 index](../../src-tauri/migrations/0001_init.sql) as rows change. The [indexer](../../src/lib/embeddingIndexer.ts) updates vectors asynchronously and invalidates the in-memory cache. An [embedding worker](../../src/lib/embeddingsWorker.ts) handles inference. First use may require a model download. If the model is unavailable, text search can still return results. For a missing note, check the saved row, text index, app visibility and [navigation](../../src/apps/archives/searchNav.ts) before debugging the model. Orion uses a separate [source code indexer](../../src/features/context/codebaseIndexer.ts) for project context.

For a single changed item the embedding indexer looks up its stored hash directly. For a source file, [Rust](../../src-tauri/src/code_index.rs) compares the expected hash and chunk count before replacing that file’s chunks in one transaction. A conflicting writer causes the indexer to refresh its baseline and retry once. Failed replacements leave the previous index intact.

## Shared AI turns

The Archives and XDesign assistants, Orion's chat rail and Rosie use the [shared dispatcher](../../src/features/agents/dispatchSend.ts). An event named `claude:event` can come from any of the shared routes.

```mermaid
sequenceDiagram
    participant UI as App or Rosie
    participant D as Dispatcher
    participant R as Native connector
    participant P as CLI or endpoint
    UI->>D: Chat ID, prompt, selection, context
    D->>D: Resolve provider, grants and session
    alt Selection or capability unavailable
        D-->>UI: Report error before launch
    else Supported route
        D->>R: Start turn with run identity
        R->>P: Request
        loop While streaming
            P-->>R: Output
            R-->>UI: claude:event with chat ID
        end
        R-->>UI: claude:exit with status
    end
```

| Selection | Native entry | Where to follow it |
| --- | --- | --- |
| Claude subscription | `claude_send` | [Claude CLI](../../src-tauri/src/claude_cli.rs) |
| ChatGPT/Codex or Gemini CLI | `cli_send` | [CLI engine](../../src-tauri/src/cli_engine/mod.rs) and [event translation](../../src-tauri/src/cli_engine/transcode.rs) |
| Configured HTTP or local endpoint | `runtime_send` or `runtime_send_reviewed` | [Runtime](../../src-tauri/src/runtime/mod.rs), [provider policy](../../src-tauri/src/runtime/policy.rs) and [tool filtering](../../src-tauri/src/runtime/tools.rs) |

**Selection and permissions.** [resolveSend](../../src/features/agents/resolveSend.ts) resolves a model or [composes an agent](../../src/features/agents/composeAgent.ts) from skills. Preserve the distinction between `allowedTools: null` (connector defaults) and `[]` (no tools). Task scope and app grants can further constrain a turn. [Runtime mapping](../../src/features/agents/runtimeTools.ts) converts compatible grants to Orion tools. An unavailable selection or unsupported grant can fail before sending. Background tags and companion check-ins have [separate opt-ins](../setup-and-verification.md#background-uploads).

**Streaming and cancellation.** [EventBridge](../../src/app/EventBridge.tsx) uses the chat ID to route registered app streams to [appChatStore](../../src/store/appChatStore.ts) and forwards other events to internal subscribers such as [Orion](../../src/apps/orion/pluginContributions.ts). [Rosie](../../src/features/rosie/rosieStore.ts) also subscribes directly. `dispatchCancel` revokes the UI run, clears two-pass state and cancels the selected route. Already executed changes may persist. [Session ownership](../../src/features/agents/sessionOwnership.ts) and [run journals](../../src-tauri/src/runtime/journal.rs) govern different things. A reusable CLI session and an interrupted turn checkpoint have separate eligibility checks.

**Tool calls back into Studio.** The Model Context Protocol (MCP) server can read a [context snapshot](../../src/lib/contextSnapshot.ts) and run [permitted tools](../../src-tauri/src/mcp_server.rs). A live UI action such as opening a note needs the running webview. An external MCP process uses the authenticated loopback [UI bridge](../../src-tauri/src/ui_bridge.rs). In-process tools can dispatch directly. Both paths emit `ui:action` and correlate `ui_bridge_respond` by request ID. [Lifetime checks](../../src/features/agents/uiActionRuns.ts) reject expired actions and revoked run IDs.

**Separate paths.** Orion agent tabs use [`agent:event`](../../src-tauri/src/agent_chat.rs). Interactive terminals stream [`terminal:data`](../../src-tauri/src/terminal.rs) by PTY ID. Inline edits and Tab completion use the Anthropic API key. For specialist features, consult the [capability matrix](../setup-and-verification.md#capability-matrix) before changing shared routing.

### Code context and verification

1. [Context providers](../../src/features/context/contextProviders.ts) check the indexed revision before quoting a match. The [native reader](../../src-tauri/src/mcp_server/code_reader.rs) supports symbol lookup and bounded reads. A stale match must be refreshed or omitted.
2. Stages share a [workflow budget](../../src/features/agents/workflowBudget.ts). The native runtime tracks [context bytes](../../src-tauri/src/runtime/context_bytes.rs) and [workflow progress](../../src-tauri/src/runtime/workflow.rs). The [failure guard](../../src-tauri/src/runtime/failure_guard.rs) suppresses a fourth identical deterministic failure.
3. The runtime reserves the final round for a [report](../../src-tauri/src/runtime/final_report.rs) when work remains. Rosie displays [verification evidence](../../src/features/rosie/checkEvidence.ts) separately from task completion. A later edit can invalidate a passing check.

## Plugins and imports

| Boundary | How it works | Check when changing it |
| --- | --- | --- |
| Built-in app | Trusted React code registers commands, overlays and event handlers with an owner. | [Activation and disposal](../../src/plugins/host.ts), [disable checks](../../src/store/pluginManagerStore.ts) and [tests](../../src/plugins/builtinApps.test.ts) |
| Community app | A [sandboxed frame](../../src/plugins/SandboxPluginFrame.tsx) messages the host. The host checks the sender and session. The [Rust broker](../../src-tauri/src/plugin_runtime.rs) checks installed state, quarantine, method and granted permissions. | [Manifest](../../src/plugins/manifest.ts), [frame lifetime tests](../../src/plugins/SandboxPluginFrame.lifetime.test.tsx), [SDK example](../../examples/plugins/hello-orion.orion-plugin/) |
| Imported skill | [Incubator](../../src/apps/incubator/IncubatorApp.tsx) separates inspection, review and installation. [Turn activation](../../src/features/intake/skillActivation.ts) governs when reviewed instructions enter Orion text chat. | Installing a skill grants no tools by itself. Inspect [native intake](../../src-tauri/src/intake/) and [activation tests](../../src/features/intake/skillActivation.test.ts). |
| EMP | The [packaged plugin](../../resources/emp.orion-plugin/) connects to the separately installed daemon through a [dedicated local service](../../src-tauri/src/plugin_runtime/local_service.rs). | Check the [session lifecycle](../../src/plugins/localServiceSession.ts) as well as [transport tests](../../src/plugins/empTransport.test.ts). |

Plugin grants, AI tool grants and the main window's [Tauri capabilities](../../src-tauri/capabilities/default.json) apply at different boundaries. A grant in one layer does not imply access in another. A tool with shell access can still modify files.

## Optional collaboration

- **XDesign rooms.** [SharedDesign](../../src/apps/xdesign/pencil/sharedDesign.ts) maps the design graph to Yjs. An explicit [room connection](../../src/apps/xdesign/pencil/sharedRoomConnection.ts) sends updates through [native transport](../../src-tauri/src/xdesign_room.rs) to a separate [Node relay](../../scripts/xdesign-room-relay.mjs). Its [dedicated SQLite store](../../scripts/xdesign-room-store.mjs) holds membership, checkpoints and request receipts. Retries can reuse a pending request, and the client rejects backwards revisions. [Presence](../../scripts/xdesign-room-presence.mjs) is transient. See the [room service guide](xdesign/room-service.md) for deployment boundaries.
- **Archives Companion.** The [Mac sync helper](../../archives-companion/README.md) can import approved changes from the mobile app into the desktop library. Follow its instructions for closing editors and quitting Studio during sync. [Desktop focus refresh](../../src/app/App.tsx) reloads Archives data but does not merge concurrent edits to an open note.

## Failure and recovery

| Situation | Behavior and limit | Evidence |
| --- | --- | --- |
| Startup backup fails | Startup continues with a warning. An existing database is snapshotted before frontend migration. A restored copy goes to a new directory and only covers SQLite. | [Backup implementation](../../src-tauri/src/db_backup.rs), [recovery guide](../../BETA.md#database-backups-and-recovery-copies) |
| Dirty file or note at crash | A [debounced writer](../../src/features/recovery/useDraftRecovery.ts) journals dirty note and file snapshots to [native recovery storage](../../src-tauri/src/draft_recovery.rs). A copy can lag the latest edit. | [RecoveryPanel](../../src/features/recovery/RecoveryPanel.tsx) restores a new note or exports to an unused path. [Journal tests](../../src/features/recovery/draftJournal.test.ts) |
| Unsaved XDesign changes | Document and name revisions feed the quit check. [Photo draft references](../../src/apps/xdesign/photo/drafts.ts) and project checkpoints have their own recovery paths. | [History](../../src/apps/xdesign/projectHistory.ts), [import recovery](../../src/apps/xdesign/ProjectImportRecovery.tsx) |
| Main window closes or app quits | [Rust](../../src-tauri/src/quit_guard.rs) holds a pending request. The [frontend](../../src/features/recovery/useQuitGuard.ts) freezes input, checks [risks](../../src/features/recovery/quitRisks.ts) and asks before discarding unsaved work. Only the matching decision authorizes exit. | [Coordinator tests](../../src/features/recovery/quitCoordinator.test.ts), [native exit cleanup](../../src-tauri/src/lib.rs) |
| An app fails to render | A per-window [error boundary](../../src/app/ErrorBoundary.tsx) isolates render errors. The apps still share one webview and host process. | [Error boundary tests](../../src/app/ErrorBoundary.test.tsx) |

## Performance and limits

See the [performance plan](performance-plan.md) for measured costs, priorities and tests to run before moving work to Rust.

- **Startup and windowing.** [Vite](../../vite.config.ts) separates heavy vendor chunks. [Shell](../../src/shell/Shell.tsx) skips minimized windows. Windows covered by a higher maximized or fullscreen window stay mounted with painting suppressed. Check both paths for editor or terminal lifecycle changes.
- **Search.** [Semantic ranking](../../src/lib/semanticSearch.ts) scans cached vectors and sorts qualifying hits. Cost grows with the library. Measure cold model loading and warm queries separately.
- **Graphics.** [FX](../../src/apps/xdesign/fx/compositor.ts) reuses WebGL2 framebuffers for layer passes. Resolution, layers and effect type drive per-frame work. Photo uses [native preview jobs](../../src-tauri/src/xdesign_photo_preview_jobs.rs) and [tiles](../../src/apps/xdesign/photo/tiles.ts). Check the relevant renderer before changing React state.
- **Verification.** Start with the [focused checks](../repo-map.md#focused-checks). The [CI workflow](../../.github/workflows/ci.yml) adds a disposable recovery rehearsal and audits to `npm run verify`. Native window behavior, device access and live provider accounts still need the [desktop checklist](../setup-and-verification.md#desktop-smoke-test--still-required).
