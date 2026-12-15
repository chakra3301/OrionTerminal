<div align="center">

<img src="docs/assets/orion-studio-banner.jpg" width="760" alt="Orion Studio" />

# Orion Studio

**An open-source Mac workspace for notes, code, design and browsing.**

[Website](https://orionterminal.app) · [Standalone apps](#standalone-apps) · [Build from source](#getting-started) · [User guide](BETA.md) · [Documentation](docs/README.md) · [Contribute](CONTRIBUTING.md)

[![Verification on main](https://github.com/chakra3301/OrionTerminal/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/chakra3301/OrionTerminal/actions/workflows/ci.yml?query=branch%3Amain)
[![License](https://img.shields.io/badge/license-Apache%202.0-3765a3)](LICENSE)

</div>

> **[Download Orion Studio 0.2.0 Beta 3 for Apple Silicon](https://github.com/chakra3301/OrionTerminal/releases/download/v0.2.0-beta.3/Orion-Studio_aarch64.dmg)**
>
> Ad hoc signed, without Apple notarization. Back up your work before upgrading. [Read the release notes and verify the download](docs/releases/v0.2.0-beta.3.md).

## Inside Studio

Keep a reference board open while editing a project, or switch to a full-screen canvas. Press **⌘K** to search across apps in Spotlight. Local editing works without an AI account.

| App | What you can do |
| --- | --- |
| **[Archives 47](src/apps/archives)** | Link notes, keep a journal, explore connections in Brain and collect images or 3D models on mood boards. |
| **[Orion](src/apps/orion)** | Open a project folder, edit code in Monaco, preview a site and run commands in the integrated terminal. Review Git changes and connect optional language servers. |
| **[XDesign](src/apps/xdesign)** | Arrange designs on the Infinity canvas, edit photos, draw in Pencil and open linked FX scenes to refine motion. |
| **[Orion Browser](src/apps/browser)** | Keep personal tabs and Rosie’s web research in separate spaces. |

**Rosie** keeps conversations and tasks across sessions and can work with a shared wiki in Archives. Choose Claude, ChatGPT/Codex, Gemini or a configured API or local model in **Control Panel → Providers**. You can set a default and override it per tool. [Provider support varies](docs/setup-and-verification.md#capability-matrix). Inline edits and Tab completion require an Anthropic API key.

**WindowX** puts the app rail and a movable Rosie panel alongside your work. Switch layouts in Control Panel to use the windowed desktop.

## Standalone apps

Use any of the three Studio editors on its own. **EMP** is a separate companion for coding agents. [Run each app from source →](docs/standalone-apps.md)

| [Orion](docs/standalone-apps.md#orion) | [Archives 47](docs/standalone-apps.md#archives-47) |
| :--- | :--- |
| [![Orion project tree, code editor and assistant](landing/consumer/assets/orion-capture.webp)](docs/standalone-apps.md#orion) | [![Archives 47 journal and recent captures on the Today dashboard](landing/consumer/assets/archives-capture.webp)](docs/standalone-apps.md#archives-47) |
| Edit code, run a terminal and review Git changes.<br>[Website](https://orion.orionterminal.app/) · [Source](src/standalone/orion) | Link notes, keep a journal and collect references.<br>[Website](https://archives.orionterminal.app/) · [Source](https://github.com/chakra3301/OrionTerminal/tree/alpha/archives-app) |
| **[XDesign](docs/standalone-apps.md#xdesign)** | **[EMP](docs/standalone-apps.md#emp)** |
| [![XDesign canvas with a wordmark study and a pink poster](landing/consumer/assets/xdesign-capture.webp)](docs/standalone-apps.md#xdesign) | [![EMP agent profiles and a list of scheduled tasks](docs/assets/emp-app.webp)](docs/standalone-apps.md#emp) |
| Draw vectors, edit photos and animate designs.<br>[Website](https://xdesign.orionterminal.app/) · [Source](src/standalone/xdesign) | Schedule agent sessions and take over a terminal.<br>[Website](https://emp.orionterminal.app/) · [Source](https://github.com/chakra3301/emp) |

## Getting started

Use a Mac with Apple Silicon, Xcode Command Line Tools, [Node.js](https://nodejs.org/) 22.13 or newer, npm and [stable Rust](https://rustup.rs/). Check the [Tauri 2 prerequisites](https://tauri.app/start/prerequisites/) for macOS.

### Build the beta

```sh
git clone --depth 1 --branch v0.2.0-beta.3 https://github.com/chakra3301/OrionTerminal.git
cd OrionTerminal
npm ci
npm run doctor -- --strict
NODE_OPTIONS=--max-old-space-size=4096 npm run tauri build
```

Open `src-tauri/target/release/bundle/macos/Orion Studio.app`. The disk image is in the adjacent `dmg/` directory. Personal builds use ad hoc signing and lack notarization. See the [installation guide](BETA.md#install) for macOS prompts and upgrade precautions.

Release maintainers can [sign and notarize a Mac download](docs/releases/mac-signing.md) with a local Developer ID identity.

### First session

1. Enter a display name in **Welcome** and choose a [companion](docs/companions.md). **Simple setup** skips the 3D introduction.
2. Open Archives 47 and create a test note. Use **⌘K** to find it again.
3. Try a project in Orion or XDesign. Open **Control Panel → Plugins** to enable Incubator for reviewing repositories and skills.

Studio stores workspace data locally. The database and its backups are unencrypted. Back up your work before testing an upgrade. AI requests can send relevant content to the provider you select. [Background AI](docs/setup-and-verification.md#background-uploads) starts off.

## Development

Start from a [working branch of `main`](CONTRIBUTING.md#local-development) for contributions. The desktop uses Tauri 2, Rust, React 19, TypeScript, Vite and SQLite.

[Repository map](docs/repo-map.md) · [Architecture overview](docs/architecture/README.md) · [System design](docs/architecture/system-design.md)

| Task | Command |
| --- | --- |
| Check prerequisites and optional connectors | `npm run doctor` |
| Generate the frontend and bundled license files | `npm run build` |
| Run the desktop in development mode | `npm run tauri dev` |
| Check types, run frontend and bridge tests, build and run Rust library tests | `npm run verify` |

[Build a plugin](docs/plugin-sdk/getting-started.md) · [Plugin SDK](https://github.com/chakra3301/OrionStudio-SDK) · [Test and recovery guides](docs/README.md#development) · [Version history](docs/README.md#versions)

## Help and contributions

[Report a bug or propose a change](https://github.com/chakra3301/OrionTerminal/issues/new/choose) with a minimal example. Read [Contributing](CONTRIBUTING.md) before opening a pull request. Report suspected vulnerabilities [privately](SECURITY.md).

## License

Original code and the creator-owned assets listed in [NOTICE](NOTICE) are licensed under [Apache 2.0](LICENSE). [Third-party materials](THIRD_PARTY_NOTICES.md), optional runtimes and user imports retain their own terms.
