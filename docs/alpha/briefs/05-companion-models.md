# Brief 05: Optimise the new companion models

Assigned to: GPT 6.1 (Codex). Coordinator: Claude. Owner: Luca.

## Why

The owner supplied new 3D models for the five companions. They'll be used first in the new welcome flow (username, then companion select), then across the app. They're 12–17 MB each, about five times the size of the models the app ships now, so they need shrinking before the app can use them. **The look and every animation must stay exactly as supplied.** This job prepares the files only. It doesn't wire them into the app.

## Where you work

- **Worktree:** `/Users/lucaorion/Orion_Terminal-worktrees/companions`, branch `alpha/companion-models`, cut from `45f1b14`.
- **`node_modules`** is a symlink to the main checkout's. Never edit anything inside it.
- **Never write to the main checkout** `/Users/lucaorion/Orion_Terminal`. It's the owner's live dev app.
- **Leave everything uncommitted.** No commits, pushes or anything that leaves this machine.
- Read `AGENTS.md` and `CLAUDE.md` first.

## Inputs (read-only)

`/Users/lucaorion/Orion_Terminal-worktrees/logs/companion-src/` holds copies of the owner's files, renamed to the app's companion ids:

| File | Owner's original | Companion |
|---|---|---|
| `rosie.glb` | `Rosie_Mixamo_Animations.glb` | R.O.S.I.E, OT-01 |
| `mxshy.glb` | `Mushroom_Mixamo_Animations.glb` | M.X.S.H.Y, OT-02 |
| `ang3l.glb` | `Angel_Mixamo_Animations.glb` | A.N.G.3.L, OT-03 |
| `suki.glb` | `Suki_Mixamo_Animations.glb` | S.U.K.I, OT-04 |
| `jester.glb` | `Jester_Mixamo_Animations.glb` | Jester (new, no card yet) |

**Facts about the inputs:**
- Each has 13–16 named clips, including `idle_breathing`, `idle_neutral`, `idle_weight_shift`, `idle_happy`, `reaction_*`, `bored_*` and `celebrate_*`.
- Secondary motion (cloth, hair, accessories) is **baked into the clips**.
- They use 2K JPEG and PNG textures with `KHR_materials_clearcoat`, uncompressed geometry, 115k–174k triangles, and 48–63 joints.

Never modify the originals in `~/Downloads/3d charactesr/`, and never copy anything into it.

## What to build

1. **The script `scripts/optimize-companions.mjs`.**
   - Base it on the existing `scripts/optimize-characters.mjs`.
   - Read the input directory from an argument.
   - Write `public/characters/v2/<id>.glb`.
   - Write `public/characters/v2/manifest.json`. Use the same shape as `public/characters/manifest.json` (schemaVersion, sha256 and the optimization note), plus each model's clip names and durations.
2. **The pipeline.** Match what the current shipped models use, as recorded in `public/characters/manifest.json` ("gltf-transform: dedup, prune, WebP 1024px q86, quantize, meshopt"). Use the repo's existing `@gltf-transform/*` and `sharp` packages.
   - **No mesh simplification.** Keep every triangle.
   - **Keep every material extension:** clearcoat, and anything else present.
   - **Keep every texture slot,** including normal, ORM and emissive.
   - **Keep every clip,** by name.
   - **Lossless keyframe cleanup only.** Resampling is allowed only with a tolerance you prove invisible: see the fidelity check.
   - **Target:** about 4 MB per file or less. If a file can't reach it without breaking a rule above, keep the rules and report the size.
3. **A test, `src/features/characters/companionModelsV2.test.ts`.** Base it on `companionAssets.test.ts`. It loads each v2 GLB with three's `GLTFLoader` and `MeshoptDecoder`, and asserts:
   - the clip names match the manifest;
   - each has a skinned mesh;
   - the manifest's sha256 values match the files.

## The fidelity check (required)

For every model and every clip, sample the joint transforms (local position, rotation and scale) at 30 fps from the original and from the optimised file. Use gltf-transform or three in Node.

Report the max and mean error per clip:
- position, in model units relative to the model's height;
- rotation, in degrees.

Also report bounding boxes before and after.

**Pass:** max rotation error ≤ 0.5°, and max position error ≤ 0.2 % of the model height. If quantisation breaks this, raise its bits until it passes, and say what you changed.

## Don't touch

- App code beyond the new test.
- `public/characters/*.glb` and `public/characters/manifest.json` at the top level. The current companions keep working as they are.
- `src-tauri/`, Photocraft and `src-tauri/vendor/`.
- `PROGRESS.md` and `CLAUDE_LOG_ARCHIVE.md`. The coordinator logs everything.
- **No new dependencies.** If you need one, stop and say so.

## Gates (paste the result lines into the report)

- `node scripts/optimize-companions.mjs /Users/lucaorion/Orion_Terminal-worktrees/logs/companion-src`
- `npx vitest run src/features/characters/companionModelsV2.test.ts src/features/characters/companionAssets.test.ts`
- `npm run typecheck`
- `npm run licenses:check`

## Deliverable

Write `docs/alpha/companion-models-report.md` in the worktree with:
1. Per model: size before and after, triangles before and after, texture list with sizes, material extensions kept, and clips with durations.
2. The fidelity table.
3. The gate results.
4. Anything you couldn't do, and why.

The coordinator checks the models visually in a browser afterwards. End your final message with the report's path and the gate results.
