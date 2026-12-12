# Orion Studio documentation

[Studio overview](../README.md) · [Build Alpha v1](../README.md#getting-started) · [Report a problem](https://github.com/chakra3301/OrionTerminal/issues/new/choose)

## Using Studio

| I want to… | Guide |
| --- | --- |
| Install a local build or move from Orion Terminal | [Installation and first launch](../BETA.md#install) |
| Explore the desktop, Archives 47, Orion and XDesign | [First projects and shortcuts](../BETA.md#what-to-try) |
| Run Orion, Archives 47, XDesign or EMP separately | [Standalone apps and build instructions](standalone-apps.md) |
| Pick a companion or check which models ship | [Companion library](companions.md) |
| Choose a model, switch accounts or understand billing | [Connect your AI](setup-and-verification.md#connect-your-ai) · [Supported tools](setup-and-verification.md#capability-matrix) |
| Review what can be sent to a provider | [Background uploads](setup-and-verification.md#background-uploads) · [Disconnect and sign out](setup-and-verification.md#disconnect-and-account-switching) |
| Create a theme from a design document | [Custom themes](custom-themes.md) |
| Understand autosave, backups and recovery | [Protect your work](../BETA.md#protect-your-work) · [Restore a database copy](../BETA.md#database-backups-and-recovery-copies) |

## Development

- [Development previews](../previews) run under the Vite server. For example, open `/previews/fx-preview.html` while running `npm run dev`.
- [Contributing and code map](../CONTRIBUTING.md) covers local setup, focused tests and pull requests.
- [Verification](setup-and-verification.md#repeatable-gates) explains the automated checks. The [desktop checklist](setup-and-verification.md#desktop-smoke-test--still-required) covers work that needs a real Mac.
- [Plugin SDK](plugin-sdk/getting-started.md) walks through installing the [Hello Orion example](../examples/plugins/hello-orion.orion-plugin). See [plugin appearance](plugin-sdk/appearance.md) for theming.
- [Design guidelines](../design/DESIGN.md) and [tokens](../design/tokens.json) describe the desktop UI.
- The [distribution guide](setup-and-verification.md#distribution-license-materials) explains how to refresh the bundled notices when dependencies change.
- [Security reporting](../SECURITY.md) explains how to share a sensitive finding privately.

## Versions

Use the source tag to reproduce a particular version. Older GitHub releases are archived source snapshots without attached macOS installers.

| Milestone | Source | Scope |
| --- | --- | --- |
| Alpha v1 · November 2026 | [`v0.1.0-alpha.v1`](https://github.com/chakra3301/OrionTerminal/tree/v0.1.0-alpha.v1) | [Integrated Studio checkpoint](releases/v0.1.0-alpha.v1.md) with Welcome, Atlas, Infinity and Rosie |
| Alpha 2 · November 2026 | [`v0.1.0-alpha.2`](https://github.com/chakra3301/OrionTerminal/tree/v0.1.0-alpha.2) | [Orion Studio rename and editor updates](releases/v0.1.0-alpha.2.md) |
| Alpha 1 · September 2026 | [`v0.1.0-alpha.1`](https://github.com/chakra3301/OrionTerminal/tree/v0.1.0-alpha.1) | [First public Orion Terminal alpha](releases/v0.1.0-alpha.1.md) |

The [development branch](https://github.com/chakra3301/OrionTerminal/compare/v0.1.0-alpha.v1...validation/alpha-2026-09-14) also contains Orion Browser, the WindowX layout and Rosie's interactive orb. Those changes came after the Alpha v1 tag.

Dated [architecture notes](architecture/), [audits](aaa-rebuild/) and [planning documents](superpowers/) describe the specific builds under review at the time. Check the corresponding version before following older instructions.
