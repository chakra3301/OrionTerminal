# Contributing to Orion Studio

A small fix, a reproducible bug report or a clearer setup step all help. Look through [open issues](https://github.com/chakra3301/OrionTerminal/issues) before starting. For a change that affects saved projects, provider access or the desktop workflow, describe the use case first so reviewers can help assess compatibility.

- [Report a bug](https://github.com/chakra3301/OrionTerminal/issues/new?template=bug_report.yml) using a scratch project and redacted screenshots.
- [Suggest a feature](https://github.com/chakra3301/OrionTerminal/issues/new?template=feature_request.yml) by describing what you tried and where you got stuck.
- [Report a vulnerability privately](SECURITY.md). Keep sensitive details out of issues, pull requests and public forks.

Please follow the [community guidelines](CODE_OF_CONDUCT.md).

## Local development

Use an Apple Silicon Mac with Xcode Command Line Tools, Node.js 22.13+, npm, stable Rust and the [Tauri 2 prerequisites](https://tauri.app/start/prerequisites/). Fork the repository on GitHub and replace `YOUR-USERNAME` with your account name.

```sh
git clone https://github.com/YOUR-USERNAME/OrionTerminal.git
cd OrionTerminal
git remote add upstream https://github.com/chakra3301/OrionTerminal.git
git fetch upstream main
git switch -c my-change upstream/main
npm ci
npm run doctor -- --strict
NODE_OPTIONS=--max-old-space-size=4096 npm run build
npm run tauri dev
```

The web build generates license files required by the native bundle. Repeat it after clearing `dist/`. The development desktop can access existing local data. Quit other copies of Studio and [back up important work](BETA.md#protect-your-work) before testing. Use disposable projects and mock providers wherever possible. Optional provider warnings do not block local editing.

## Code map

The [repository map](docs/repo-map.md) links tasks to the files and tests that cover them. Read the [architecture overview](docs/architecture/README.md) for runtime and build boundaries or the [system design breakdown](docs/architecture/system-design.md) to trace a save, AI turn or recovery.

| Area | Where to start |
| --- | --- |
| Startup and desktop | [App entry](src/app/App.tsx) · [Windows, dock and Spotlight](src/shell/) |
| Workspaces | [Archives 47](src/apps/archives/) · [Orion](src/apps/orion/) · [XDesign](src/apps/xdesign/) |
| Shared UI and state | [Components](src/components/) · [Features](src/features/) · [Stores](src/store/) |
| Appearance | [Design guidelines](design/DESIGN.md) · [Tokens](design/tokens.json) · [Styles](src/styles/) |
| Extensions | [Plugin host](src/plugins/) · [SDK guide](docs/plugin-sdk/getting-started.md) · [Examples](examples/plugins/) |
| Native services | [Tauri entry and command registration](src-tauri/src/lib.rs) · [Rust modules](src-tauri/src/) · [SQLite migrations](src-tauri/migrations/) |
| Packaging and automation | [Scripts](scripts/) · [Verification workflow](.github/workflows/ci.yml) · [Release workflow](.github/workflows/release.yml) |

Keep migrations append-only. Add a new migration and register it in `database_migrations()` instead of editing one already applied to profiles. If a dependency changes, update the relevant lockfile and [review the distribution materials](docs/setup-and-verification.md#distribution-license-materials).

## Verify a change

Choose the smallest check that exercises your change. Include a regression test for a bug fix when practical.

| Change | Example check |
| --- | --- |
| Documentation | Preview the Markdown and follow the changed links from the rendered page. |
| React or TypeScript | `npm run typecheck` and a focused test such as `npm test -- src/features/characters/companionAssets.test.ts` |
| Node scripts or integration contracts | `npm run test:bridges` |
| Native Rust | `npm run test:native` after the frontend build. This runs `cargo test --locked --lib`. |
| Dependencies and notices | `npm run licenses:check` |

For the full local suite, run `NODE_OPTIONS=--max-old-space-size=4096 npm run verify`. CI also runs a disposable recovery rehearsal and dependency audits. See [verification and desktop checks](docs/setup-and-verification.md#repeatable-gates) for manual checks and audit prerequisites.

## Pull requests

Target `main`, keep the diff focused and link the relevant issue. Explain the user-visible result, list checks you actually ran and call out anything untested. For UI changes, include a redacted before-and-after view with the theme and macOS version. For performance work, give the workload, baseline, hardware and measurement method so someone else can repeat it.

Keep credentials, real profiles, personal files, installers and generated build directories out of the change. Identify the source and license of any bundled asset. See [LICENSE](LICENSE), [NOTICE](NOTICE) and [third-party notices](THIRD_PARTY_NOTICES.md).
