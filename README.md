<div align="center">

<img src="landing/consumer/assets/social-studio.jpg" width="760" alt="Orion Studio — Think. Make. Connect." />

# Orion Studio

**Linked notes, a code editor and a design canvas in one Mac app.**

[Website](https://orionterminal.app) · [Build from source](#getting-started) · [User guide](BETA.md) · [Documentation](docs/README.md) · [Contribute](CONTRIBUTING.md)

[![Verification on main](https://github.com/chakra3301/OrionTerminal/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/chakra3301/OrionTerminal/actions/workflows/ci.yml?query=branch%3Amain)
[![License](https://img.shields.io/badge/license-Apache%202.0-3765a3)](LICENSE)

</div>

> **Alpha v1 · Apple Silicon Macs**
>
> [`v0.1.0-alpha.v1`](https://github.com/chakra3301/OrionTerminal/tree/v0.1.0-alpha.v1) is a source checkpoint. Build it using the steps below. GitHub has no installer attached for this version. See [what was tested](docs/releases/v0.1.0-alpha.v1.md) before using it with important work.

## Inside Studio

Keep a reference board open while editing a project, or switch to a full-screen canvas. Press **⌘K** to search across apps in Spotlight. Local editing works without an AI account.

| App | What you can do |
| --- | --- |
| **[Archives 47](src/apps/archives)** | Link notes, keep a journal, explore connections in Brain and collect images or 3D models on mood boards. |
| **[Orion](src/apps/orion)** | Open a project folder, edit code in Monaco, preview a site and run commands in the integrated terminal. Review Git changes and connect optional language servers. |
| **[XDesign](src/apps/xdesign)** | Arrange designs on the Infinity canvas, edit photos, draw in Pencil and open linked FX scenes to refine motion. |

**Rosie** keeps conversations and tasks across sessions and can work with a shared wiki in Archives. Choose Claude, ChatGPT/Codex, Gemini or a configured API or local model in **Control Panel → Providers**. You can set a default and override it per tool. [Provider support varies](docs/setup-and-verification.md#capability-matrix). Inline edits and Tab completion require an Anthropic API key.

**Development preview.** The [December development branch](https://github.com/chakra3301/OrionTerminal/tree/validation/alpha-2026-09-14) adds the WindowX app rail, a browser with separate tabs for you and Rosie, and a draggable Rosie panel. These changes came after the Alpha v1 source tag.

## Getting started

Use a Mac with Apple Silicon, Xcode Command Line Tools, [Node.js](https://nodejs.org/) 22.13 or newer, npm and [stable Rust](https://rustup.rs/). Check the [Tauri 2 prerequisites](https://tauri.app/start/prerequisites/) for macOS.

### Build Alpha v1

```sh
git clone --depth 1 --branch v0.1.0-alpha.v1 https://github.com/chakra3301/OrionTerminal.git
cd OrionTerminal
npm ci
npm run doctor -- --strict
NODE_OPTIONS=--max-old-space-size=4096 npm run tauri build
```

Open `src-tauri/target/release/bundle/macos/Orion Studio.app`. The disk image is in the adjacent `dmg/` directory. Personal builds use ad hoc signing and lack notarization. See the [installation guide](BETA.md#install) for macOS prompts and upgrade precautions.

### First session

1. Enter a display name in **Welcome** and choose a [companion](docs/companions.md). **Simple setup** skips the 3D introduction.
2. Open Archives 47 and create a test note. Use **⌘K** to find it again.
3. Try a project in Orion or XDesign. Open **Control Panel → Plugins** to enable Incubator for reviewing repositories and skills.

Studio stores workspace data locally. The database and its backups are unencrypted. Back up your work before testing an upgrade. AI requests can send relevant content to the provider you select. [Background AI](docs/setup-and-verification.md#background-uploads) starts off.

## Development

Start from a [working branch of `main`](CONTRIBUTING.md#local-development) for contributions. The desktop uses Tauri 2, Rust, React 19, TypeScript, Vite and SQLite.

| Task | Command |
| --- | --- |
| Check prerequisites and optional connectors | `npm run doctor` |
| Generate the frontend and bundled license files | `npm run build` |
| Run the desktop in development mode | `npm run tauri dev` |
| Check types, run frontend and bridge tests, build and run Rust library tests | `npm run verify` |

[Code map](CONTRIBUTING.md#code-map) · [Plugin SDK](docs/plugin-sdk/getting-started.md) · [Test and recovery guides](docs/README.md#development) · [Version history](docs/README.md#versions)

## Help and contributions

[Report a bug or propose a change](https://github.com/chakra3301/OrionTerminal/issues/new/choose) with a minimal example. Read [Contributing](CONTRIBUTING.md) before opening a pull request. Report suspected vulnerabilities [privately](SECURITY.md).

## License

Original code and the creator-owned assets listed in [NOTICE](NOTICE) are licensed under [Apache 2.0](LICENSE). [Third-party materials](THIRD_PARTY_NOTICES.md), optional runtimes and user imports retain their own terms.
