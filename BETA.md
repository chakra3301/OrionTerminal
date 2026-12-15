# Orion Studio · Beta 3 guide

[Build from source](README.md#getting-started) · [Release notes](docs/releases/v0.2.0-beta.3.md) · [Backups and recovery](#database-backups-and-recovery-copies) · [Report a bug](#reporting-bugs)

**[Download Orion Studio 0.2.0 Beta 3](https://github.com/chakra3301/OrionTerminal/releases/download/v0.2.0-beta.3/Orion-Studio_aarch64.dmg)** for macOS on Apple Silicon. The disk image contains the integrated desktop.

## Install

1. **Back up important work.** If you used Orion Terminal or a previous Studio build, quit it first. Studio uses the same bundle identifier and data directory.
2. [Download the DMG](https://github.com/chakra3301/OrionTerminal/releases/download/v0.2.0-beta.3/Orion-Studio_aarch64.dmg) and [checksums](https://github.com/chakra3301/OrionTerminal/releases/download/v0.2.0-beta.3/SHA256SUMS.txt). Compare the SHA-256 digest before opening the image. Drag **Orion Studio** into **Applications** and eject the image. You can also [build the tagged source](README.md#build-the-beta).
3. Open **Orion Studio**. The beta uses ad hoc signing and lacks Apple notarization. Only approve a build you trust. If macOS blocks launch, use the app-specific **Open Anyway** option in **System Settings → Privacy & Security** where available. If approval fails, stop and record the warning. Leave Gatekeeper and quarantine protections in place.
4. In **Welcome**, enter a display name and choose a [companion](docs/companions.md). **Simple setup** offers the same choices in a form. Upgrading an existing profile may skip Welcome.

If you have a previously downloaded disk image, compare `shasum -a 256 <downloaded-file>` with the checksum for that exact build. A match alone cannot establish trust in its publisher.

## Optional setup

Local editing works without a provider account. The **Help** menu can replay the tour.

| Control Panel section | What you can change |
| --- | --- |
| **Sign-in** | Enable a local lock. The database and backups remain unencrypted. |
| **Appearance** and **Wallpaper** | Choose a theme, reduce transparency or change wallpaper animation. |
| **Characters** and **Plugins** | Change companions or enable optional apps. |
| **Providers** | Choose a default model, connect a CLI account or configure an API or local provider. |

**AI and billing.** Shared chat supports Claude, ChatGPT/Codex, Gemini and compatible configured endpoints. Availability varies by model and account. Inline edits and Tab completion use the Anthropic API. Eligible ChatGPT accounts may support image generation. Configured OpenAI or Google image providers bill separately. See [connection steps and capability limits](docs/setup-and-verification.md#connect-your-ai) for individual tools.

**Background AI** starts off. Enabling a feature sends the described data to its selected provider. Changing that provider changes the recipient. [Disconnecting a provider](docs/setup-and-verification.md#disconnect-and-account-switching) keeps credentials. Signing out can also affect other apps using the same CLI account.

For code intelligence in Orion, see [optional language server setup](docs/setup-and-verification.md#development-setup).

## What to try

- **Desktop** — Drag a window, search with **⌘K** or toggle full screen with **⌃⌘F**. Use **⌃⌘Tab** to switch apps in full screen.
- **Archives 47** — Create two linked notes, compare Studio Original and Atlas in Brain, then import a 3D model into a mood board.
- **Orion** — Open a folder, edit a file and try live preview or the terminal. Save and reopen the file to check your changes.
- **XDesign** — Edit a Photo document or place an FX scene in an Infinity project. Save and reopen the project to continue editing.
- **Rosie** — Type `/help` in chat to see available commands or reopen a saved task.

## Known issues and limits

Read the [beta limits](docs/releases/v0.2.0-beta.3.md#beta-limits) before using live data. If you made music in an earlier build, export your projects there before upgrading. Beta 3 excludes the DAW and leaves its separate session library untouched.

Intel Macs, Windows and Linux are unverified. Advanced FX, shader and video export, website reconstruction and some provider combinations remain experimental. XDesign multiplayer is outside this beta.

## Protect your work

- **Before an upgrade or import**, make a separate backup. Try changes in a disposable project first.
- **If a save fails**, use **Save now** or **Retry save** in Archives. XDesign keeps failed drafts in memory and offers **Retry save**. For a failed name change, Enter retries and Escape discards the draft.
- **When quitting**, select **Keep working** to resolve unsaved notes, files, XDesign drafts or running operations. **Quit without saving** discards memory-only drafts. The prompt covers known work and cannot catch every unsaved change.
- **After a crash**, use **Review local draft recovery** for note and file snapshots that reached disk. Copies stay local and unencrypted until discarded. The last edits can be missing. XDesign and other specialist drafts can exist only in memory.
- **If a project fails to open**, preserve the original database and report the error. An older snapshot may omit newer work.
- **When approving tools**, review file and shell access carefully. A running command can finish even after you press Stop. Stopping a task cannot undo changes it already made.

## Database backups and recovery copies

When an existing database is present, Studio takes startup snapshots in `backups/` under the app configuration directory. SQLite's online backup includes committed write-ahead log data. Studio checks integrity and migration checksums, then keeps five recognized compatible snapshots. Unrecognized or invalid files remain for review, so the folder can contain more than five files.

The per-database limit is 2 GiB with a 30-second cooperative deadline. If **Database backup needs attention** appears, startup continues. Preserve the database and existing backups before investigating. Treat these unencrypted files as private.

### Rehearse a restore

Use an executable built from the tagged source. Replace both example paths and choose a **new directory that does not exist**.

```sh
"/Applications/Orion Studio.app/Contents/MacOS/orion-terminal" \
  --restore-db-copy "/path/to/backups/orion-example.db" "/path/to/new-directory"
```

Success creates a verified `orion.db` in the new directory and leaves your live profile in place. It includes sensitive data stored in SQLite. External media, CLI credentials, keychains, browser state and unsaved drafts require separate handling.

Before replacing any profile, stop all writers including the app, CLI, MCP and sync tools. Preserve the original database and its WAL and SHM files together. Never pair stale sidecars with a restored database.

The [recovery rehearsal](docs/aaa-rebuild/2026-09-13-native-profile-recovery.md) covered generated profiles, upgrades and rollback. [Saved webpage HTML](docs/aaa-rebuild/2026-09-13-webpage-durability.md) lives in SQLite project documents. Browser originals remain separate and orphaned entries can require review. See [recovery limits](docs/aaa-rebuild/2026-09-13-alpha-release-gates.md) for what remains unverified.

## Licenses and included source

In Finder, choose **Show Package Contents** on the built app and open `Contents/Resources/_up_/`. It includes third-party notices, `dist/licenses/` for the frontend and workers, and `THIRD_PARTY_SOURCES/` for matching MPL source archives and instructions. See [NOTICE](NOTICE) and the [distribution inventory](docs/aaa-rebuild/2026-09-13-distribution-licenses.md).

## Reporting bugs

[Open a bug report](https://github.com/chakra3301/OrionTerminal/issues/new?template=bug_report.yml) with your build, macOS version, steps, expected result and actual result. Mention the theme or provider if relevant. Remove credentials, private prompts, paths and personal information from screenshots and error text. Never upload a profile, database or session transcript. [Report security issues privately](SECURITY.md).
