# Brief 04: Build the approved launch screen

Assigned to: GPT 6.1 (Codex). Coordinator: Claude. Owner: Luca.

## Where you work

- **Worktree:** `/Users/lucaorion/Orion_Terminal-worktrees/boot`, branch `alpha/boot-experience`, cut from `487becb`.
- **`node_modules`** in the worktree is a symlink to the main checkout's. Never edit anything inside it.
- **The main checkout** `/Users/lucaorion/Orion_Terminal` is the owner's live dev app, running on port 1420. Read from it, but never write to it.
- **Leave all changes uncommitted.** No commits, pushes, deploys, GitHub edits, or anything that leaves this machine. The coordinator reviews the diff, and the owner approves before anything is committed.
- Read `AGENTS.md` (the repo rules) and `CLAUDE.md` before you start.

## What to build

The owner approved this design on 2026-10-29. Build it exactly as specified.

- **The spec** is the authority on app behaviour: `/Users/lucaorion/Orion_Terminal/docs/superpowers/specs/2026-10-29-boot-experience-design.md`.
- **The reference** is the authority on every visual and audio number:
  - the page `boot-v7.html` and its sound `files/boot-sound-deep.js`;
  - both are in the runnable folder `/Users/lucaorion/Orion_Terminal-worktrees/logs/boot-prototype-v7/`, which is read-only for you;
  - serve that folder with `python3 -m http.server 1536 --bind 127.0.0.1` from inside it, and stop the server when you're done.
- **Port it to TypeScript faithfully.** The canvas 2D and three.js drawing, cue times, colours, easing, glyph dither, impact frame, title decode and sound graph all carry over unchanged.
  - Change only what the spec's Behaviour section requires: the full-window layout, the reveal instead of `wp-stock.jpg`, skip, readiness, mode selection, settings and failure handling.
- **Where the spec and reference are both silent:** decide, and list the decision in your report.
- **Don't re-open settled decisions.** Items marked "*Claude's call*" in the spec are settled; build them as written.

## Method

1. **Read first.**
   - The spec, `boot-v7.html` and `boot-sound-deep.js`.
   - `src/app/App.tsx`: the `probed`, `warm` and `splashDone` gating.
   - `src/shell/Splash/SplashScreen.tsx`: `CoreBoundary`, how it reads reduced motion, and the fade.
   - `src/features/auth/authStore.ts`: `probe()`, and what `warm` means.
   - `src/lib/db.ts`: `AppStateKey`, `getAppState` and `setAppState`.
   - `src/store/themeStore.ts`: how `reduce_glass` is saved and hydrated, the pattern for `boot.sound`.
   - `src/features/settings/SettingsPanel.tsx`: the "Reduce transparency" toggle.
   - `src/lib/earcon.ts`: the existing Web Audio helper.
2. **Plan.** Write a short plan at the top of `docs/alpha/boot-report.md`: the files you'll create or change, and the tasks in order.
3. **Build test-first.** The spec's Constraints → Tests line names the logic to test. Put it in plain TS modules, for example under `src/shell/boot/`. Write each test, watch it fail, implement, and watch it pass.
4. **Visual check.** See Live-app safety below.
5. **Gates, then the report.**

## You may change

- **New files for the boot,** for example `src/shell/boot/BootScreen.tsx`, the drawing modules, the sound module and tests.
- **The models:** copy `boot-logo.glb` and `sword-chakra.glb` from the reference `files/` into `src/assets/boot/` unchanged.
- **The Draco decoder:** copy `draco_decoder.wasm` and `draco_wasm_wrapper.js` from `node_modules/three/examples/jsm/libs/draco/gltf/` into, for example, `public/draco/gltf/`, unchanged. Or load them through Vite, whichever you can prove works.
- **`src/app/App.tsx`:** replace the cold-start `SplashScreen mode="launch"` with the boot, and add the reveal (the next screen mounting under the fading boot) and the once-per-run rule.
  - Keep the `!probed` → `BootBlank` gate.
  - Keep the hydrate and auth flow, and the LockScreen and FirstRunSetup branches.
  - Onboarding's `maybeAutoStart` waits until the boot has unmounted.
- **`src/lib/db.ts`:** add `"boot.seen"` and `"boot.sound"` to `AppStateKey` only. These are `app_state` keys, so no migration.
- **`src/features/settings/SettingsPanel.tsx`:** the "Startup sound" switch only, plus the small store or helper it needs.
- **Licence materials:** only if `npm run licenses:check` fails because of the decoder.
- **Your report:** `docs/alpha/boot-report.md`.

## Don't touch

- **Coordinator's files:** `PROGRESS.md` and `CLAUDE_LOG_ARCHIVE.md`. The coordinator logs everything.
- **Other jobs' files:**
  - `src/shell/MenuBar.tsx`, `src/components/BrandMark*`, `app-icon.png`, and `src-tauri/` (including icons and `tauri.conf.json`). The CSP already allows what the boot needs. If it doesn't, stop and say so.
  - The dock (`src/shell/Dock.tsx`, `src/shell/dock/`) and `src/styles/tokens.css`.
  - `SplashScreen`, `EnergyCore`, `LockScreen`, `FirstRunSetup` and `SplashPreview`. Leave them as they are.
- **Off-limits areas:** Photocraft and `src-tauri/vendor/`.
- **The app's name.** The rename is deferred. The title text stays "ORION / TERMINAL" and "Ready when you are."
- **Dependencies and Rust.** No new dependencies and no Rust changes. If you find you need either, stop and say so in the report.

## Things that must keep working

- **Startup flows:** a cold start with an expired session still reaches the lock screen, and a fresh vault still reaches first-run setup. Both now come after the boot.
- **Auth safety:** the auth probe still fails open.
- **Hydrate errors:** a hydrate failure still shows its toast, and the boot still ends.
- **Reloads:** an HMR or page reload in the same run doesn't replay the boot.
- **The settings panel:** it renders without errors, and the existing toggles behave as before.
- **Performance:** window drag still runs at 60fps after the boot. Once the boot unmounts, nothing it created keeps running.

## Live-app safety (visual check)

Check the result in a browser against the reference, using headless `playwright-cli` if it runs in your sandbox.

- **Dev server:** start Vite from the worktree on port **1535** with `--strictPort`, pointed at a separate cache directory under `/tmp`. For example, use a temporary wrapper config that sets `cacheDir: "/tmp/boot-vite-cache"`, and delete it afterwards.
  - Never use port 1420.
  - Never write to the main checkout's `node_modules/.vite/deps`.
- **Sound in Chromium:** launch it with `--autoplay-policy=no-user-gesture-required` to test the sound path. Test the blocked-audio path without that flag, and confirm the boot runs silently.
- **Screenshots:** they go to `/tmp/boot-check/`, not into the repo.
- **What to capture, from both the reference and your build at the same times:**
  - **First launch:** the star chart (about 2 s), the logo landing (4.0 s), the impact (5.2 s), the glyph dither (7.0 s) and the title (8.5 s).
  - **Later launch:** 4.0 s and 5.2 s.
  - **Window sizes:** one non-16:9 window, for example 1440×900, showing no bars.
  - **The reveal:** mid-fade over the desktop.
- **If you can't check:** if the browser or dev server can't run in your sandbox, say so in the report. The coordinator will do the visual check.
- **Clean up:** stop every server you started before you finish.

## Gates (paste the result lines into the report)

- `npm run typecheck`
- `npx vitest run <your test files> <existing test files that import a file you changed>`. Find those with `git grep`. Include the App, settings and `db` tests.
- `npm run licenses:check`
- `npm test`, run once at the end.

## Deliverable

Write `docs/alpha/boot-report.md` in the worktree with:

1. The plan.
2. What changed, file by file.
3. The decisions you made where the spec and reference were silent.
4. The visual check: screenshot paths, what matched the reference, and what didn't. Or why the check couldn't be done.
5. The measurements: time to first frame, model load, sound render, and frame times.
6. The gate results.
7. Anything not done, or done differently from the spec, with the reason.

End your final message with the report's path and the gate results.
