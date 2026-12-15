# Orion Studio repository map

[Architecture overview](architecture/README.md) · [System design](architecture/system-design.md) · [Agent instructions](../AGENTS.md) · [Setup and checks](../CONTRIBUTING.md#local-development)

**Start with one row.** Open the first file, follow the next link only if the issue crosses that boundary, then look for a nearby test. To pull just the relevant rows into an agent session, run `grep -i '^| .*autosave' docs/repo-map.md` from the root. Replace `autosave` with a feature, filename or command.

This map follows `main`. **Studio** is the desktop. **Orion** is the code editor. `@/` resolves to [src/](../src/). Check the [target matrix](architecture/README.md#build-targets) for standalone apps and [version notes](README.md#versions) for branch-specific features.

[Desktop](#desktop) · [Archives 47](#archives-47) · [Orion](#orion) · [XDesign](#xdesign) · [DAW and Browser](#daw-and-browser) · [AI and extensions](#ai-and-extensions) · [Storage and recovery](#storage-and-recovery) · [Other directories](#other-directories)

## Repository layout

```text
src/
  app/  shell/  commands/       Startup, desktop, menus and shortcuts
  apps/                         archives, orion, xdesign, daw, browser, incubator, command, hermes
  components/  features/        Shared views and workflows
  store/  lib/  plugins/        State, data access, native calls and extensions
  styles/  identity/  assets/   Themes, app artwork and imported assets
  standalone/  dev/             Separate editors and preview harnesses
src-tauri/
  src/                          Rust host, command handlers and services
  capabilities/  migrations/    Window permissions and SQLite schema history
archives-companion/             Mobile Archives and Mac sync helper
scripts/  .github/workflows/    Tooling, room service, tests and CI
design/  docs/                  Design source, guides and engineering notes
```

## Desktop

| Task | Start here | Follow through |
| --- | --- | --- |
| Native startup and target selection | [main.rs](../src-tauri/src/main.rs) → [lib.rs](../src-tauri/src/lib.rs) | [build.rs](../src-tauri/build.rs), [Vite modes](../vite.config.ts), [Tauri configuration](../src-tauri/tauri.conf.json) · [packaging tests](../scripts/packaging-contract.test.mjs) |
| Mac release signing and notarization | [Release guide](releases/mac-signing.md) → [signing script](../scripts/notarize-macos.mjs) | [Entitlements](../src-tauri/DeveloperID.entitlements) · [signing tests](../scripts/notarize-macos.test.mjs) · [tag workflow](../.github/workflows/release.yml) |
| Launch, lock, Welcome | [main.tsx](../src/main.tsx) → [App.tsx](../src/app/App.tsx) | [Boot](../src/shell/boot/), [auth](../src/features/auth/), [Welcome](../src/features/welcome/) |
| Missing app or dock icon | [builtinApps.ts](../src/plugins/builtinApps.ts) | [First launch](../src/lib/firstLaunchDefaults.ts) → [pluginManagerStore](../src/store/pluginManagerStore.ts) → [appRegistry](../src/plugins/appRegistry.ts) → [Dock](../src/shell/Dock.tsx) |
| Focus, placement, fullscreen | [useShell](../src/shell/store/useShell.ts) | [Shell](../src/shell/Shell.tsx) → [WindowFrame](../src/shell/WindowFrame.tsx). Session restore lives in `App.tsx`. |
| WindowX rail or desktop layout | [studioLayout](../src/shell/store/studioLayout.ts) → [Shell](../src/shell/Shell.tsx) | [Native window chrome](../src/shell/useStudioWindowChrome.ts) and the `shell.layout` preference |
| Menu, command, shortcut | [registry](../src/commands/registry.ts) → [builtins](../src/commands/builtins.ts) | [Shell commands](../src/shell/commands/), [menus](../src/shell/menus.ts), [hotkeys](../src/lib/hotkeys.tsx) and each editor's `pluginContributions.ts` |
| Spotlight search | [Spotlight](../src/shell/Spotlight.tsx) | [Archive ranking](../src/lib/searchHybrid.ts) → [open a result](../src/apps/archives/searchNav.ts) |
| Theme or shared controls | [Design rules](../design/DESIGN.md) → [tokens](../design/tokens.json) | [CSS values](../src/styles/tokens.css), [shared controls](../src/styles/sharpChrome.css), [theme colors](../src/features/settings/themeColors.ts) |
| Companions and artwork | [Characters](../src/features/characters/) → [characterStore](../src/store/characterStore.ts) | [Identity artwork](../src/identity/), [assets and tooling](companions.md) |

## Archives 47

| Task | Start here | Follow through |
| --- | --- | --- |
| Views, journal, collections | [ArchivesApp](../src/apps/archives/ArchivesApp.tsx) → [useArchives](../src/apps/archives/useArchives.ts) | [Journal](../src/apps/archives/Journal.tsx), [collections](../src/store/collectionsStore.ts), [database views](../src/apps/archives/database/) |
| Note editing or autosave | [NoteEditor](../src/features/notes/NoteEditor.tsx) → [notesStore](../src/store/notesStore.ts) | `flushNote` → [updateNote](../src/lib/db.ts) · [recovery tests](../src/store/notesStore.recovery.test.ts) |
| Brain graph or missing links | [graphBuild](../src/apps/archives/brain/graphBuild.ts) → [useBrainGraph](../src/apps/archives/brain/useBrainGraph.ts) | [BrainCanvas](../src/apps/archives/brain/BrainCanvas.tsx), [note links](../src/features/notes/noteLinks.ts) |
| Media, mood boards, downloads | [assetsStore](../src/store/assetsStore.ts) → [asset.rs](../src-tauri/src/asset.rs) | [Mood boards](../src/store/moodBoardsStore.ts), [download queue](../src/apps/archives/downloads/downloadStore.ts) → [native downloader](../src-tauri/src/media_download/) |
| Learn or RepoLens | [learn/](../src/apps/archives/learn/) → [learn.rs](../src-tauri/src/learn.rs) | [repolens/](../src/apps/archives/repolens/) → [repo fetch](../src-tauri/src/repolens.rs) or [website jobs](../src-tauri/src/repolens_website.rs) |

## Orion

| Task | Start here | Follow through |
| --- | --- | --- |
| Projects, panels, tab layout | [OrionApp](../src/apps/orion/OrionApp.tsx) → [workspaceStore](../src/components/workspace/workspaceStore.ts) | [projectStore](../src/store/projectStore.ts), [layout persistence](../src/apps/orion/pluginContributions.ts) |
| Monaco buffer or file save | [Editor](../src/apps/orion/Editor.tsx) → [tabsStore](../src/store/tabsStore.ts) | [saveFileBuffer](../src/apps/orion/saveFileBuffer.ts) → [fs_ops.rs](../src-tauri/src/fs_ops.rs) · [save tests](../src/apps/orion/saveFileBuffer.test.ts) |
| File tree, Git, language servers | [FileTree](../src/apps/orion/FileTree.tsx) → [watcher](../src-tauri/src/fs_watch.rs) | [Git store](../src/store/gitStore.ts) → [git_ops.rs](../src-tauri/src/git_ops.rs), [LSP](../src/features/lsp/) → [lsp.rs](../src-tauri/src/lsp.rs) |
| Live preview or Markdown rendering | [Preview](../src/apps/orion/Preview.tsx) → [previewStore](../src/store/previewStore.ts) | [Active panel](../src/components/workspace/workspaceStore.ts), [file buffers](../src/store/tabsStore.ts) |
| Codebase context and indexing | [contextProviders](../src/features/context/contextProviders.ts) → [codebaseIndexer](../src/features/context/codebaseIndexer.ts) | [Chunking](../src/features/context/codeChunker.ts), [embeddings](../src/lib/embeddings.ts) · [chunk tests](../src/features/context/codeChunker.test.ts) |
| Terminal or headless agent tab | [ptyTerminal](../src/apps/orion/ptyTerminal.ts) → [terminal.rs](../src-tauri/src/terminal.rs) | Agent tab chat uses [ClaudeCodePanel](../src/apps/orion/ClaudeCodePanel.tsx) → [agent_chat.rs](../src-tauri/src/agent_chat.rs) |
| Inline edits, Tab completion, diff review | [inlineEdit/](../src/features/inlineEdit/) → [inline_edit.rs](../src-tauri/src/inline_edit.rs) | [autocomplete/](../src/features/autocomplete/) → [autocomplete.rs](../src-tauri/src/autocomplete.rs), [pending edits](../src/features/aiEdits/) |

## XDesign

| Task | Start here | Follow through |
| --- | --- | --- |
| Editor selection or Infinity boards | [XDesignApp](../src/apps/xdesign/XDesignApp.tsx) → [InfinityCanvas](../src/apps/xdesign/infinity/InfinityCanvas.tsx) | [Board runtime](../src/apps/xdesign/infinity/runtime.ts), [focused editor](../src/apps/xdesign/infinity/InfinityEditor.tsx), [legacy workspace](../src/apps/xdesign/LegacyWorkspace.tsx) |
| Design tools and vector canvas | [PencilStudio](../src/apps/xdesign/pencil/PencilStudio.tsx) → [Pencil runtime](../src/apps/xdesign/pencil/runtime.ts) | [CanvasHost](../src/apps/xdesign/pencil/CanvasHost.ts), [document format](../src/apps/xdesign/pencil/document.ts) |
| Photo tools and pixels | [PhotoStudio](../src/apps/xdesign/photo/PhotoStudio.tsx) → [runPhotoCommand](../src/apps/xdesign/photo/runtime.ts) | Find the command string in [xdesign_photo.rs](../src-tauri/src/xdesign_photo.rs) and its `xdesign_photo_*.rs` modules. [Command inventory](architecture/xdesign/photocraft-commands.json) |
| FX layers, shaders, export | [FxEditor](../src/apps/xdesign/fx/FxEditor.tsx) → [fxStore](../src/apps/xdesign/fx/fxStore.ts) | [Effect registry](../src/apps/xdesign/fx/fxRegistry.ts) → [WebGL2 compositor](../src/apps/xdesign/fx/compositor.ts) → [export](../src/apps/xdesign/fx/fxExport.ts) |
| Website preview or Design Partner | [HtmlArtifactPreview](../src/apps/xdesign/HtmlArtifactPreview.tsx) → [preview bridge](../src/apps/xdesign/htmlPreviewBridge.ts) | [XDesignClaudeRail](../src/apps/xdesign/XDesignClaudeRail.tsx) → [request routing](../src/apps/xdesign/designPartnerRouting.ts) |
| Project autosave, history, import | [projectsStore](../src/apps/xdesign/projectsStore.ts) → [saveState](../src/apps/xdesign/saveState.ts) | [History](../src-tauri/src/xdesign_history.rs), [registry transactions](../src-tauri/src/xdesign_state.rs), [portable files](../src/apps/xdesign/projectFiles.ts) · [tests](../src/apps/xdesign/projectsStore.test.ts) |
| Shared rooms | [roomSession](../src/apps/xdesign/pencil/roomSession.ts) → [native transport](../src-tauri/src/xdesign_room.rs) | [Node relay](../scripts/xdesign-room-relay.mjs) → [room storage](../scripts/xdesign-room-store.mjs) · [protocol tests](../scripts/xdesign-room-relay.test.mjs) |

## DAW and Browser

Orion Browser ships in the beta. The DAW is development-only. To work on it locally, use `VITE_ORION_DAW=1 npm run tauri dev`. The [frontend switch](../src/plugins/developmentApps.ts) requires development mode. The [native build](../src-tauri/build.rs) excludes the DAW modules, helper and handlers from release builds.

| Task | Start here | Follow through |
| --- | --- | --- |
| Sequencing, playback or mixer | [DawApp](../src/apps/daw/DawApp.tsx) → [audio](../src/apps/daw/audio.ts) | [Mixer](../src/apps/daw/audioMixer.ts), [native plug-ins](../src-tauri/src/daw_au.rs), [capture](../src-tauri/src/daw_capture.rs) |
| MIDI clock or devices | [Clock input](../src/apps/daw/midiClockInput.ts) | [CoreMIDI input](../src-tauri/src/daw_midi.rs), [output and device listing](../src-tauri/src/daw_midi_out.rs) |
| Missing sessions or exports | [IndexedDB sessions and versions](../src/apps/daw/persistence.ts) | [File operations](../src-tauri/src/daw_files.rs), [audio encoding](../src-tauri/src/daw_encode.rs) |
| Browser tabs, spaces or history | [BrowserApp](../src/apps/browser/BrowserApp.tsx) → [browserSession](../src/apps/browser/browserSession.ts) | [Tauri commands](../src-tauri/src/orion_browser.rs) → [native webviews](../src-tauri/src/orion_browser.m) |

## AI and extensions

| Task | Start here | Follow through |
| --- | --- | --- |
| Rosie, shared memory, scheduled tasks | [rosieStore](../src/features/rosie/rosieStore.ts) | [Memory](../src/features/memory/sharedMemory.ts), [scheduled research](../src/features/rosie/scheduledResearch.ts) |
| Model selection, routing, Stop | [Providers](../src/features/controlpanel/ProvidersPanel.tsx) → [resolveSend](../src/features/agents/resolveSend.ts) | [dispatchSend](../src/features/agents/dispatchSend.ts) → [native routes](architecture/system-design.md#shared-ai-turns) · [routing tests](../src/features/agents/dispatchSend.routing.test.ts) |
| Chat streaming | [OrionClaudeRail](../src/apps/orion/OrionClaudeRail.tsx) → [chatStore](../src/store/chatStore.ts) | [EventBridge](../src/app/EventBridge.tsx) routes Archives and XDesign to [appChatStore](../src/store/appChatStore.ts). Rosie also listens directly. |
| Agent Forge, skills, MCP tools | [AgentForge](../src/features/controlpanel/AgentForge.tsx) → [composeAgent](../src/features/agents/composeAgent.ts) | [Grants](../src-tauri/src/mcp_grants.rs), [MCP server](../src-tauri/src/mcp_server.rs), [UI bridge](../src-tauri/src/ui_bridge.rs) |
| Stale snippets or missing symbols | [Context providers](../src/features/context/contextProviders.ts) → [file indexer](../src/features/context/codebaseIndexer.ts) | [Atomic index updates](../src-tauri/src/code_index.rs), [bounded reads and symbols](../src-tauri/src/mcp_server/code_reader.rs) |
| Verification, retries or task limits | [Check evidence](../src/features/rosie/checkEvidence.ts), [workflow budget](../src/features/agents/workflowBudget.ts) | [Workflow](../src-tauri/src/runtime/workflow.rs), [failure guard](../src-tauri/src/runtime/failure_guard.rs), [final report](../src-tauri/src/runtime/final_report.rs) |
| Command Center or Hermes (unregistered) | [CommandCenterApp](../src/apps/command/CommandCenterApp.tsx) → [commandStore](../src/store/commandStore.ts) → [Pi](../src-tauri/src/pi_engine/) | [HermesApp](../src/apps/hermes/HermesApp.tsx) → [hermesStore](../src/store/hermesStore.ts) → [hermes.rs](../src-tauri/src/hermes.rs) |
| Incubator import and review | [IncubatorApp](../src/apps/incubator/IncubatorApp.tsx) → [intake](../src/features/intake/) | [Native inspection](../src-tauri/src/intake/), [static apps](../src/features/staticApps/), [skill activation](../src/features/intake/skillActivation.ts) |
| Community plugins and EMP | [Plugin Manager](../src/features/controlpanel/PluginManagerPanel.tsx) → [communityPluginStore](../src/store/communityPluginStore.ts) | [SandboxPluginFrame](../src/plugins/SandboxPluginFrame.tsx) → [plugin_runtime.rs](../src-tauri/src/plugin_runtime.rs), [EMP integration](../integrations/emp/) |

## Storage and recovery

| Task | Start here | Follow through |
| --- | --- | --- |
| Tauri command or event | [ipc.ts](../src/lib/ipc.ts) → [lib.rs](../src-tauri/src/lib.rs) | Search the literal command across both trees. Feature modules also invoke directly. Check [standalone XDesign](../src-tauri/src/xdesign_app.rs) when applicable. |
| SQLite or settings | [db.ts](../src/lib/db.ts) → [migrations](../src-tauri/migrations/) | Append a migration and register it in `database_migrations()` in [lib.rs](../src-tauri/src/lib.rs). |
| Backups, drafts, quit | [Recovery hooks](../src/features/recovery/) → [quitRisks](../src/features/recovery/quitRisks.ts) | [Database backup](../src-tauri/src/db_backup.rs), [draft journal](../src-tauri/src/draft_recovery.rs), [quit guard](../src-tauri/src/quit_guard.rs) |

## Other directories

- [src/components/](../src/components/) and [hooks/](../src/hooks/) hold reusable React code. [features/](../src/features/) groups workflows. [store/](../src/store/) holds shared Zustand state. [lib/](../src/lib/) contains shared adapters and utilities. Check app-local stores too.
- [src/standalone/](../src/standalone/) contains separate Mac entry points. [archives-companion/](../archives-companion/README.md) holds the iOS app and Mac sync helper. [examples/plugins/](../examples/plugins/) has installable examples.
- [src/assets/](../src/assets/) and [public/](../public/) supply frontend assets. [resources/](../resources/) includes native bundle inputs and generated schemas. [previews/](../previews/) uses [src/dev/](../src/dev/). [landing/](../landing/) holds website materials.
- [scripts/](../scripts/) includes generators, bridge tests and the room service. [package.json](../package.json), [Vite](../vite.config.ts), [Cargo](../src-tauri/Cargo.toml), [Tauri](../src-tauri/tauri.conf.json) and [workflows](../.github/workflows/) define builds. Check [distribution guidance](setup-and-verification.md#distribution-license-materials) for [vendored Rust](../src-tauri/vendor/), [vendored JS](../src/vendor/) or third-party notices.
- [docs/](README.md) indexes guides and versions. Treat dated audits, [design handoff](../design_handoff_orion_terminal/) and [plans](../PLAN.md) as context. Confirm behavior in the source for the target branch.

## Focused checks

Run from the root after [setup](../CONTRIBUTING.md#local-development). Replace the example paths with the nearest test.

```sh
git grep -n 'save_file_atomic' -- src src-tauri/src
git ls-files 'src/apps/orion/*test*' 'src/store/*recovery*'
npm test -- src/apps/orion/saveFileBuffer.test.ts
node --test scripts/xdesign-room-relay.test.mjs
npm run test:native -- fs_ops::save_tests
```

The native check needs the [frontend build](../CONTRIBUTING.md#verify-a-change) first. When paths move, update the affected row and the related design guide. Run `node --test scripts/architecture-links.test.mjs` to check file and directory links across all three guides without building Studio.
