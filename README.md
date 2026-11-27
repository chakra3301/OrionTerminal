<div align="center">

<img src="docs/assets/icon.png" width="128" alt="Orion Studio" />

# Orion Studio

**A personal workstation — one desktop shell, deeply integrated apps, and your choice of context-aware AI collaborator.**

[![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Rust](https://img.shields.io/badge/Rust-stable-CE412B?logo=rust&logoColor=white)](https://www.rust-lang.org)

**Alpha v1** · [Release notes](docs/releases/v0.1.0-alpha.v1.md)

</div>

---

## Download & install (macOS, Apple Silicon)

**Alpha v1 is a source checkpoint.** Build it from the tagged source using the instructions below. Installers on the [Releases page](https://github.com/chakra3301/OrionTerminal/releases) correspond to earlier tags. See the [alpha guide](BETA.md).

1. Use a trusted **`.dmg`**. For a downloaded installer, compare its SHA-256 with the checksum provided for that exact build.
2. Open the `.dmg` and drag **Orion Studio** into **Applications**.
3. The app is **ad-hoc signed, not notarized**, so macOS may warn it can’t verify the developer. Approve only a build you trust:
   - **macOS 14 Sonoma & earlier:** right-click the app → **Open** → **Open** in the dialog.
   - **macOS 15 Sequoia & later:** double-click (it’s blocked once), then go to **System Settings → Privacy & Security** → scroll down → **Open Anyway**.
   - If macOS refuses approval, stop and report the exact warning. Do not disable Gatekeeper.
4. On first launch, enter a display name and choose a companion in **Welcome**. Use **Simple setup** to skip the 3D sequence. Set up the optional local lock later in **Control Panel → Sign-in** and enable additional apps in **Control Panel → Plugins**.

> macOS Apple Silicon (`aarch64`) is the release target. Other platforms are not verified. See [Getting started](#getting-started).

---

## What it is

Orion Studio is a single desktop OS-style shell — wallpaper, menubar, dock, draggable in-canvas windows, and a unified Spotlight (`⌘K`) — hosting three core apps plus Hermes and Command. Shared AI rails receive app-specific context and use the connector/model you select. Specialist capabilities differ; see the [setup and capability matrix](docs/setup-and-verification.md).

| App | What it is | Accent |
| --- | --- | --- |
| 🟢 **Archives 47** | Notes, journals, linked knowledge, 3D media, mood boards and Studio Original or Atlas Brain views | Green |
| 🔵 **Orion** | Code editor with Monaco, terminal, Git, LSP and a project-aware agent | Cyan |
| 🟣 **XDesign** | Editable Infinity canvas with linked FX, Photo, Pencil, website and presentation projects | Magenta |

All three share a command registry, configurable AI routing, and cross-app memory surfaced in Spotlight.

## Highlights

- **In-canvas windowing** — draggable app windows, fullscreen and a `⌃⌘Tab` app switcher.
- **Choose your AI** — Claude, ChatGPT/Codex, Gemini, and configured API/local connectors. Set a global default or choose per surface. Inline editing and Tab completion still use the Anthropic API.
- **Appearance** — Liquid glass, Minimal, BMW M and Ivory Keep, with configurable colours and surface finishes.
- **Local-first** — SQLite via `tauri-plugin-sql`, append-only migrations, atomic file saves, rotating backups.
- **R.O.S.I.E.** — saved conversations, a shared local wiki and delegated work across Studio apps.
- **EMP** — an optional workspace available from **Control Panel → Plugins**.

## Tech stack

Tauri 2 · React 19 · Vite · TypeScript · Rust · Monaco · BlockNote · xterm.js · Zustand · SQLite · `fuse.js` · Three.js

## Getting started

**Prerequisites:** [Node 22.13+](https://nodejs.org), [Rust (stable)](https://rustup.rs), and the [Tauri 2 system deps](https://tauri.app/start/prerequisites/).

```bash
# install locked JS deps
npm ci

# run the app in dev (hot-reload)
npm run tauri dev

# inspect setup without printing credentials or making AI requests
npm run doctor

# type-check, frontend/bridge/native tests, and production web build
npm run verify

# produce a release .app + .dmg
npm run tauri build
```

Optional language servers for Orion's LSP features:

```bash
npm i -g typescript-language-server typescript@5 pyright
rustup component add rust-analyzer
```

## Project structure

```
src/shell/        wallpaper, menubar, dock, windowframe, spotlight, fullscreen nav
src/apps/         archives · orion · xdesign · command · hermes
src/components/   ClaudeChat (props-driven, reused per app) + workspace
src/features/     auth, onboarding, settings, lsp, ai edits, rosie, …
src/styles/       design tokens + themes
src-tauri/        Rust backend — SQLite, connectors, image generation, MCP
```

## Verification and release status

See the [Alpha v1 release notes](docs/releases/v0.1.0-alpha.v1.md) for the scope of the source checkpoint and the earlier Apple Silicon installer acceptance. Provider access and model entitlements vary by account.

[Setup, connector limitations, and smoke tests](docs/setup-and-verification.md) · [Polish audit and remaining gates](docs/aaa-rebuild/2026-09-11-polish-audit.md).

See the [alpha guide](BETA.md) for installation, provider setup and recovery.

## License

Original code and creator-owned bundled character/companion models are licensed under [Apache-2.0](LICENSE). See [NOTICE](NOTICE) and [third-party notices](THIRD_PARTY_NOTICES.md) for attribution and exceptions. User-imported content and third-party dependencies retain their own licenses. Licensing the original work does not certify every optional integration for redistribution; current release gates are tracked in [the closure audit](docs/aaa-rebuild/2026-09-11-release-closure.md).
