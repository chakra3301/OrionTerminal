# Approved boot integrated in Studio Dev

2026-11-11 · Branch `validation/alpha-2026-09-14` · Uncommitted

The owner selected the original v7 opening and deep 808 sound, then requested integration into the app. Imported the implementation from `alpha/boot-experience` into the main checkout, preserving the existing theme colours and companion changes. The current rebrand is retained: the full opening decodes **ORION STUDIO**.

The boot now runs once per native launch, including a valid-session launch. First launch plays the complete chart, logo, sword, impact, dither and title; subsequent launches use the shorter cut. A key or click skips to the reveal, which waits for hydration. The desktop, lock screen or setup mounts beneath the fade. Onboarding waits for boot disposal. The existing idle splash remains in lock/setup and the dev preview.

The original sound graph follows the audio clock when available and falls back to silent playback when unavailable. Appearance contains a default-on **Startup sound** switch saved as `boot.sound`; `boot.seen` selects the first/later mode. Neither requires a migration. Models, Draco decoder and fonts are local. Cleanup and bounded asset loading are included in the imported implementation. The v8 and FL Studio auditions are not used.

## Validation

- Focused Vitest: **14 files / 75 tests passed**, covering the boot, auth store, DB and affected Appearance components. Includes mode selection, skip, readiness, failure, cleanup, reduced-motion policy, sound preference and App reveal branches.
- `npm run typecheck`: passed.
- `npm run build`: passed; existing large-chunk/externalization warnings remain.
- `npm run licenses:check`: passed — 442 native notices and 8 source archives verified.
- `git diff --check`: passed. Original checklist JSON and inline JavaScript parse; embedded artwork/fonts/icons/sources preserved.

Native checks used the existing private `Orion Studio Dev.app` wrapper against Vite on port 1420. Observed the full first-launch star chart, logo/sword, glyph dissolve, Studio title and automatic desktop reveal; also observed the shorter later launch reaching the desktop. Toggled Startup sound off in Appearance, confirmed SQLite held `false`, and verified the switch remained off after a fresh process launch. Restored sound on and relaunched. Testing reset only the boot's seen marker; normal playback marked it seen again.

Warm native sample: first frame 998 ms, model preparation 975 ms, offline sound render 796 ms. Across 238 drawn frames, draw duration median 2 ms / p95 24 ms / max 123 ms; frame interval median 17 ms / p95 35 ms / max 251 ms. A prior cold/instrumented sample was slower (first frame 1,076 ms, maximum draw 599 ms). These are development measurements, not a consistent 60 fps acceptance claim.

One reload initiated inside Web Inspector while closing its panel left the webview blank; recovered by restarting the Dev process. Fresh launches subsequently completed normally. No startup source change was needed for that recovery. Native manual skip was not conclusively timed because the later boot ended before the accessibility click; automated key/skip coverage passes.

Logs, pre-integration source backups, imported file hashes and checklist backup: `~/Library/Caches/orion-studio-completion/boot-integration-20261111/`.

## Next

Continue to character selection and its welcome entrances. Broader alpha acceptance still includes native OS reduced motion, manual lock/setup reveal, critical listening and post-boot window-drag performance. No account/auth data or OS settings were changed to simulate those checks. There was no commit, push, release build or replacement of the installed desktop app. Studio Dev is open; Vite remains running for review.
