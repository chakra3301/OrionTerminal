# Orion Studio

<!-- CLAUDE.md in this repo is a symlink to this file. Edit AGENTS.md only. -->

**Start with the [repository map](docs/repo-map.md).** Search one task with `grep -i 'autosave' docs/repo-map.md` and follow the linked files. Use the [architecture overview](docs/architecture/README.md) for runtime boundaries and the [system design](docs/architecture/system-design.md) for data flow, failures and recovery.

Read [PLAN.md](PLAN.md) for the rebuild plan and [design/](design/DESIGN.md) for design decisions. Session logs stay local. Use Git history for changes shared across checkouts.

## Summary

**Orion Studio** is a Mac desktop with in-canvas windows, a dock, Spotlight (⌘K) and Rosie. Four apps are enabled on fresh profiles.

- **Archives 47** manages notes, journal entries, media, mood boards and the Brain graph.
- **Orion** edits code with Monaco, preview, terminal, Git and AI assistance.
- **XDesign** combines Design, Photo, websites and FX on the Infinity canvas.
- **Orion Browser** hosts personal and Rosie tabs in native webviews.

Orion DAW is development-only. Release builds exclude its UI and native commands. Incubator is optional. Command Center and Hermes are present in source but absent from the [built-in registry](src/plugins/builtinApps.ts). See [first-launch defaults](src/lib/firstLaunchDefaults.ts).

"Orion Studio" is the product. "Orion" is the editor app inside it. **Never reuse `OrionTerminal` as a component name.**

## Session routine

**Start of session, before touching code:**

1. Read this file, `PLAN.md`, the latest local `PROGRESS.md` entry if present, and `design/` (`DESIGN.md` + `tokens.json`).
2. Check the working branch with `git branch --show-current` and compare it with any local session notes.

**End of session, before stopping — even if the work is unfinished:**

1. Add an entry at the top of the local `PROGRESS.md` with the changes, next steps, open questions and branch. Create it if missing. Keep long session details in the local `CLAUDE_LOG_ARCHIVE.md`. Both files are ignored.
2. Commit only if the owner has authorized commits for this work (see Repo rules). Otherwise leave the changes uncommitted and say so in the entry.

Read the local handoff and recent commits when resuming a session.

## Stack (locked — do not propose alternatives)

- Tauri 2 + React 19 + Vite + TypeScript
- Monaco editor, BlockNote (notes), xterm.js (terminal), cmdk (legacy palette internals), Zustand (state), react-resizable-panels
- SQLite via `tauri-plugin-sql`; migrations are **append-only**
- Subscription Claude path = Claude CLI subprocess (`claude --print --output-format stream-json --verbose --permission-mode acceptEdits`)
- Inline-edit path = Messages API directly (streaming, OS-keychain key)
- Fonts: EMP's system stack for the UI and JetBrains Mono for code and mono labels. Space Grotesk is available in XDesign artwork.
- Spotlight fuzzy match: `fuse.js`

## Commands

Node **22.13+**.

| Task | Command |
|------|---------|
| dev (desktop app) | `npm run tauri dev` |
| dev (frontend only) | `npm run dev` |
| test | `npm test` (vitest) · `npm run test:bridges` (Node) · `npm run test:native` (`cargo test --lib`) |
| typecheck | `npm run typecheck` |
| build | `npm run build` (tsc + vite) · `npm run tauri build` (app bundle) |
| full gate | `npm run verify` |
| environment check | `npm run doctor` |

## Locked architectural decisions

1. **In-canvas windowing.** Keep one native window. React positions app windows inside the desktop webview.
2. **Hard cutover on aesthetics.** All surfaces move to new design tokens in one pass — no half-old / half-new state for more than a day.
3. **Unified Spotlight**, replacing the standalone `cmdk` palette. Same command registry underneath. `>` prefix = commands only; otherwise fuzzy match across apps, notes, files, recent chats, commands.
4. **Reference fidelity is the default.** When the user says “just like” a supplied reference, match its visuals, actual brand marks, motion, behavior and visibility rules—not an approximation—unless explicitly told otherwise. Provider trackers show only providers enabled and connected/configured in Orion; idle is not disconnected.
5. **Imported app cohesion (2026-10-01 owner request).** Apps brought through Incubator should adopt Orion's active-theme typography, controls, surfaces and soft chrome/interior UI—not remain visually foreign websites. Preserve functionality, brand/attribution and content/semantic colors; no rewriting skill instructions. Scoped opt-in appearance layer/Original option precedes repository preparation, not universal CSS injection or silent retrofits.

## Architecture map

- [Desktop startup](src/app/App.tsx) hydrates enabled apps before restoring [windows and focus](src/shell/store/useShell.ts). [Built-in descriptors](src/plugins/builtinApps.ts) connect apps to the dock and commands.
- [Editor code](src/apps/) shares [features](src/features/), [components](src/components/) and [stores](src/store/). Check the [build target](docs/architecture/README.md#build-targets) before changing a standalone app.
- Trace SQLite via [db.ts](src/lib/db.ts). For native commands search the literal name in [ipc.ts](src/lib/ipc.ts), feature code and [lib.rs](src-tauri/src/lib.rs). Events reach [EventBridge](src/app/EventBridge.tsx) or feature listeners.
- Trace shared AI through [dispatchSend](src/features/agents/dispatchSend.ts). [Routing and grants](docs/architecture/system-design.md#shared-ai-turns) vary by surface.

## Conventions

### Don'ts (carry-forward rules)

- Don't edit prior migrations — append only.
- Don't break any Week 1/2 functionality. If a feature used to work, it works after the refactor.
- Don't propose alternatives to the locked stack.
- Don't reuse `OrionTerminal` as a component name.
- Don't couple ClaudeChat to a specific backend — props-driven, `onSend` callback.
- Don't add comments narrating what code does. Only the why, and only when non-obvious.
- Don't introduce dependencies outside the approved list without asking.
- Don't bring back the old single-window architecture.

### Quality bar

- Window drag at 60fps
- Spotlight under 50ms perceived
- Claude streaming feels like claude.ai (visible token-by-token)
- Inline-edit diff within ~500ms of submit
- Copy from the design handoff appears exactly as specified (typos and capitalization included): `Ready when you are.`, `⌘K claude`, `claude · listening`, etc.
- Atomic file saves (.tmp + rename) preserved

### Repo rules

These rules come from the project owner.

- No commits, pushes, releases or production replacement unless the owner authorizes that specific action.
- Preserve pre-existing dirty work.
- Keep turns short and cost-conscious: focused tests and native inspection are allowed; avoid repeated broad suites/builds (owner, 2026-09-16).
- Freeze new migrations immediately after registration while the dev watcher runs.
- The Rust gate is `cargo test --lib`, not `cargo check` (check never compiles tests).

## Design

The design source of truth is [design/DESIGN.md](design/DESIGN.md) (direction, rules, theme decisions) plus [design/tokens.json](design/tokens.json) (Phase A canon values). Read both before UI work. Implemented values live in `src/styles/tokens.css`; if it disagrees with `design/`, flag it in `PROGRESS.md` instead of picking one.

The root `DESIGN.md` is the BMW M theme analysis, referenced by docs in `docs/architecture/`. It is a theme reference, not the system spec.

Never invent tokens. If a value you need is missing, use the closest existing token and add the gap to the open questions in `PROGRESS.md` for the design owner (Hermes).
