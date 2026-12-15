# Orion Studio architecture

[Repository map](../repo-map.md) · [System design](system-design.md) · [Performance plan](performance-plan.md) · [Development setup](../../CONTRIBUTING.md#local-development)

Orion Studio runs a **single native Mac window** with a React desktop inside it. The main webview runs the editors, DAW and Browser controls. Web content uses separate native views. The apps share the shell, commands and local services. Rust hosts the window, native operations and subprocesses. Editing local work does not require an AI account or a running room server.

## Runtime boundaries

```mermaid
flowchart TB
  subgraph View["Studio webview"]
    Desktop["React shell and commands"]
    Apps["Built-in apps"]
    Plugin["Sandboxed plugin frames"]
    State["Zustand stores and feature logic"]
    Desktop --> Apps
    Desktop --> Plugin
    Apps <--> State
    Apps --> Audio["Web Audio"]
    Apps --> Sessions[("DAW IndexedDB")]
    Desktop <--> State
  end
  subgraph Host["Tauri host"]
    SQL["SQL plugin"]
    Rust["Rust command handlers"]
    Broker["Plugin broker"]
  end
  State -->|SQL| SQL
  State -->|invoke| Rust
  Rust -->|events| State
  Plugin -->|host RPC| Broker
  SQL --> DB[("orion.db")]
  Rust --> DB
  Rust --> Pages["Browser WKWebViews"]
  Rust --> MIDI["CoreMIDI, capture and audio plug-ins"]
  Rust --> Disk["Projects and assets"]
  Rust --> Services["CLIs, language servers and APIs"]
  Broker --> Grants["Granted resources"]
```

The diagram follows the main data paths. The host page mediates plugin requests. Frontend workers also run local tasks such as [embedding inference](../../src/lib/embeddings.ts). The [Tauri configuration](../../src-tauri/tauri.conf.json) defines the native window, content security policy, asset scope and bundled resources. [Capabilities](../../src-tauri/capabilities/default.json) specify permissions for the main window.

## From launch to an open app

1. **Native startup.** [main.rs](../../src-tauri/src/main.rs) normally calls [`run()`](../../src-tauri/src/lib.rs). The host registers migrations and commands, attempts a synchronous [database backup](../../src-tauri/src/db_backup.rs) before the webview opens SQLite, and starts the local UI bridge. The same executable supports separate `--mcp-serve` and `--restore-db-copy` modes.
2. **Desktop startup.** [index.html](../../index.html) loads [main.tsx](../../src/main.tsx). [App.tsx](../../src/app/App.tsx) probes the local lock and loads persisted state concurrently. Hydration opens the database, applies first-launch defaults when eligible, restores settings and plugins, loads enabled app data, then restores windows. Boot, Welcome and lock state determine which screen appears.
3. **Registration.** [Built-in descriptors](../../src/plugins/builtinApps.ts) supply app IDs, lazy React components, window sizes, dock metadata and open commands. The [plugin manager](../../src/store/pluginManagerStore.ts) activates enabled apps through the [internal host](../../src/plugins/host.ts). Registrations belong to a plugin so deactivation can dispose of its commands and handlers.
4. **Opening a window.** [WindowX](../../src/shell/store/studioLayout.ts) is the default layout. The app rail, dock and Spotlight use the [app registry](../../src/plugins/appRegistry.ts). For example, `app.openOrion` calls `useShell.openApp("orion")`. [useShell](../../src/shell/store/useShell.ts) restores or focuses an existing window, or creates one from the descriptor. [Shell](../../src/shell/Shell.tsx) renders [WindowFrame](../../src/shell/WindowFrame.tsx) with a per-window error boundary.

**If an app is missing**, check its enabled state and registry entry first. [Fresh profiles](../../src/lib/firstLaunchDefaults.ts) enable Archives 47, Orion, XDesign, Orion DAW and Orion Browser. Incubator starts disabled. Command Center and Hermes are outside the active registry. Restoring a session filters out unavailable apps and clamps saved geometry to the current viewport.

## Who owns what

| Responsibility | Owner | Boundary to remember |
| --- | --- | --- |
| Desktop chrome and navigation | [Shell](../../src/shell/), [commands](../../src/commands/), [hotkeys](../../src/lib/hotkeys.tsx) | Shell focus refers to an app window. Orion panel focus and selected tabs live in the [workspace store](../../src/components/workspace/workspaceStore.ts). |
| Notes, journal, media and knowledge graph | [Archives 47](../../src/apps/archives/) | [NoteEditor](../../src/features/notes/NoteEditor.tsx) also opens in Orion. Both views use the same [notes store](../../src/store/notesStore.ts). |
| Code, project and terminal | [Orion](../../src/apps/orion/) | Monaco buffers live in [tabsStore](../../src/store/tabsStore.ts). File writes, Git, pseudo-terminals and language servers run natively. |
| Design, Photo, web and FX | [XDesign](../../src/apps/xdesign/) | The [project store](../../src/apps/xdesign/projectsStore.ts) coordinates editors. [Infinity boards](../../src/apps/xdesign/infinity/model.ts) can carry an FX scene or reference a photo. Native Photo owns layered image data. |
| Audio and MIDI | [Orion DAW](../../src/apps/daw/) | Sequencing and mixing use Web Audio. The Mac host provides [MIDI](../../src-tauri/src/daw_midi.rs), [audio plug-ins](../../src-tauri/src/daw_au.rs) and [file access](../../src-tauri/src/daw_files.rs). |
| Tabs and web pages | [Orion Browser](../../src/apps/browser/) | React controls tabs and navigation. [Rust](../../src-tauri/src/orion_browser.rs) connects them to [WKWebView](../../src-tauri/src/orion_browser.m). |
| Assistants and automation | [Rosie](../../src/features/rosie/), [shared agents](../../src/features/agents/), [Command Center](../../src/apps/command/), [Hermes](../../src/apps/hermes/) | Shared chat has multiple provider routes. The unregistered Command Center and Hermes apps use Pi and Claude respectively. See [AI routing](system-design.md#shared-ai-turns). |
| Imports and extensions | [Incubator](../../src/apps/incubator/), [community runtime](../../src/plugins/communityRuntime.ts) | Intake reviews packages. Plugin Manager controls activation. Community views use sandboxed frames and a [native broker](../../src-tauri/src/plugin_runtime.rs). |

## Following a change across layers

- **UI behavior** usually starts in an app or [shared feature](../../src/features/). Find the store action before changing persistence. Zustand holds live state. Only explicit writes survive a restart.
- **Local data** can go through [db.ts](../../src/lib/db.ts) and the Tauri SQL plugin. Some features use their own SQL helpers. Native transactions and file-backed resources have separate paths. See [what gets saved](system-design.md#what-gets-saved).
- **Native work** often starts at [ipc.ts](../../src/lib/ipc.ts). Search the literal command name in [lib.rs](../../src-tauri/src/lib.rs) and its Rust module. Some features, including [Photo](../../src/apps/xdesign/photo/runtime.ts), invoke Tauri directly.
- **Asynchronous output** can return via [EventBridge](../../src/app/EventBridge.tsx) or a feature listener. For example, [ptyTerminal](../../src/apps/orion/ptyTerminal.ts) consumes terminal output by `ptyId`. The global bridge observes the same event for file refresh.

## Build targets

[package.json](../../package.json) selects the scripts. [Vite](../../vite.config.ts) selects HTML and output, while [build.rs](../../src-tauri/build.rs) reads `ORION_APP_TARGET` for Rust configuration.

| Mac target | Web entry and output | Host |
| --- | --- | --- |
| Integrated Studio | [main.tsx](../../src/main.tsx) → `dist/` including [Welcome](../../welcome.html) | [Default config](../../src-tauri/tauri.conf.json) and [lib.rs](../../src-tauri/src/lib.rs) |
| Standalone Orion | [orion.html](../../orion.html) → [standalone entry](../../src/standalone/orion/main.tsx) → `dist-orion/` | [Orion config](../../src-tauri/tauri.orion.conf.json) and `lib.rs` with `orion_app` |
| Standalone XDesign | [xdesign.html](../../xdesign.html) → [standalone entry](../../src/standalone/xdesign/main.tsx) → `dist-xdesign/` | [XDesign config](../../src-tauri/tauri.xdesign.conf.json) and its own [command registration](../../src-tauri/src/xdesign_app.rs) |

The standalone targets reuse editor code and have separate application identifiers. A command available in Studio can be missing from standalone XDesign. A Vite preview exercises frontend behavior only.

[Standalone Archives 47 and EMP](../standalone-apps.md) have separate source locations. The [Archives Companion](../../archives-companion/README.md) includes a SwiftUI mobile app and a Mac sync helper. The [XDesign room service](xdesign/room-service.md) runs separately for opt-in collaboration. See [versions](../README.md#versions) for the Alpha source tag and development branch.

## Further reading

The [system design breakdown](system-design.md) traces writes, search, AI tool calls, failure handling and recovery. For a specific subsystem, see the [plugin platform](plugin-platform.md), [repository intake](incubator-repository-intake.md), [XDesign engineering notes](xdesign/README.md) or [download queue](archives-downloads-queue.md). Dated reports describe the revision they tested.
