# New companion models integrated — 2026-11-10

All five supplied companions are integrated into the main checkout and installed at `/Applications/Orion Studio.app`. Branch: `validation/alpha-2026-09-14`. Changes remain uncommitted; no push or public release.

**Current Dev selection (2026-11-11):** all five characters now use the owner's newly attached Dwarf Idle, Bored, Bashful, Happy and Talking FBXs (25 full-body retargets), replacing the earlier 74-clip correction. Happy is the default repeating idle; Talking loops in the speaking state and returns to Happy afterward. Jester's supplied `Downloads/JESTER-kisses-graffiti-card.png` artwork now appears in the character picker, preserving its transparent edges, original aspect ratio and Orion Studio branding through WebP conversion. Jester and the other four cards share the matching text reveals, bar wipe, name flicker and pulsing LEDs. The installed release is unchanged. Current sizes/durations, source comparison and validation are documented in [companion-fullbody-motion.md](companion-fullbody-motion.md). The installation and preservation record below describes the earlier delivered-GLB integration.

| Companion | Stable ID | Packaged bytes | Supplied clips |
| --- | --- | ---: | ---: |
| Rosie | `rosie` | 2,672,160 | 13 |
| Mushroom / M.X.S.H.Y | `mxshy` | 3,486,836 | 16 |
| Angel / A.N.G.3.L | `ang3l` | 3,693,196 | 16 |
| Suki | `suki` | 3,445,696 | 15 |
| Jester | `jester` | 3,488,016 | 14 |

## Owner acceptance — 2026-11-11

The owner accepted the completed companion models and animation work, including the five selected motions, continuously looping Happy idle, warm dimmed lighting and Jester’s animated selection card. Creative/integration review is complete. Sustained native battery/thermal checks, macOS Reduce Motion acceptance and packaging remain separate release gates. The installed release is unchanged; source remains uncommitted. The separate welcome entrance choreography is still unfinished.

## Jester card follow-up — 2026-11-11

Jester's card now shares the lineup's typing, name flicker, bar wipe, pulsing LEDs and replay-on-selection. Reduced motion shows the complete original artwork. The built-in imagegen tool prepared a blank label plate, used only in the hidden label regions; completed reveals and surrounding artwork come from the supplied card. [Assets, prompt, timing and validation](jester-card-animation.md).

## Review follow-up — neutral idle and lighting

The owner rejected the breathing idle during review. The current source now uses `idle_neutral` for all five built-ins, including reaction return and the reduced-motion resting pose. The supplied breathing clips remain available in the clip tester but are not selected as the default idle.

Both character views now share `CharacterLighting`: a locally generated RoomEnvironment/PMREM for metallic reflections, soft warm-white ambient/hemisphere fill, and key/fill/rim directional lights. The environment is generated once per mounted renderer and disposed on cleanup; no downloaded HDR, material recolouring or per-frame environment rendering is used.

After owner feedback that the first pass was too bright, environment intensity was reduced from 1 to 0.6, the direct/fill intensities were lowered by roughly 30–40%, and a subtle warm-white tint replaced the cool rim. A further owner-requested 15% reduction multiplies all six shared intensities by 0.85 (environment now 0.51), preserving the warm colours. This constants-only refinement was visually checked on native Jester after Vite hot reload and diff-reviewed; no new test/build run was needed.

The five-character browser review and native Jester preview show the updated lighting. All 23 focused asset/animation tests, TypeScript, production frontend build and diff check pass. This follow-up is open in **Orion Studio Dev**, served by Vite at `http://localhost:1420/`; it has not replaced the installed release app. The private dev launch wrapper is `~/Library/Caches/orion-studio-completion/Orion Studio Dev.app`, built from the current native debug binary and using Vite hot reload. The raw Tauri dev process was stopped after compiling; the frontend server remains running. Jester was already the user's selected character on opening Dev and remains selected. Final browser evidence: `characters-lighting-final-*.png` in the completion cache.

## Assets and provenance

Source folder: `/Users/lucaorion/Downloads/3d charactesr/`. The five `*_Mixamo_Animations.glb` source hashes match the previously prepared optimized assets in the companions worktree. Those exact optimized files were copied into `public/characters/`, with their manifest URLs updated to the main asset paths. The originals were not modified. The manifest records source filenames, both hashes, bytes, clip names and durations.

Total packaged size is 16,785,904 bytes. The existing pipeline preserves triangle counts, material parameters and texture slots, joints and animation keys; it quantizes geometry and converts textures to 1024 px WebP at quality 86. Texture compression is lossy. Meshopt animation compression uses no lossy filters or animation resampling. This integration reused the hash-verified outputs; it did not rerun the historical 30 fps source/output fidelity comparison or create new FBX retargeting.

`scripts/optimize-characters.mjs` now reproduces the five-character pipeline and writes `docs/alpha/companion-models-fidelity.md` when run:

```sh
npm run optimize:characters -- "/path/to/supplied/3d charactesr"
```

## Runtime behavior

- Both the picker preview and floating companion use the supplied clips through `CompanionAnimator`. Neutral is the current default idle (superseding the initially installed breathing idle). Shared app reactions resolve to available authored reactions, including sensible fallbacks where a character lacks thinking or acknowledgement.
- One-shot reactions queue and return to idle. The clip tester exposes each character's actual clip list. All 74 supplied clips remain available.
- Supplied secondary motion is already baked into the rigs. Built-in characters no longer receive the legacy sleeve rig, spring layer, procedural head/neck attention or root-anchor overlay. Custom uploaded models retain their existing behavior.
- Cloned skeletons keep picker and floating animations independent. Idle-pose bounds frame the full model, including Angel's wings. Hidden/offscreen views suspend rendering; reduced motion fixes the character at its authored idle pose.
- Jester is selectable and persists like the other companions. Its card uses a still 3D portrait because no matching approved card artwork was supplied. The four existing card images and original Rosie dock orb remain unchanged.

## Verification and installation

The final focused runs cover 68 passing tests across nine relevant files, including all 74 actual clips, asset hashes and manifest contracts, independent skeletons, finite skinned vertices, reaction-to-idle playback and reduced motion. Eight files passed in the combined run; after correcting a test-only comparison of randomly generated clip UUIDs, the remaining physics file passed all 27 tests. This is not a new full-suite pass.

TypeScript, production frontend, optimizer syntax and diff checks passed. One bounded native app build passed. Distribution license checks, deep/strict code signatures and the packaged MCP policy test on synthetic fixtures passed. No Rust source or dependencies changed; the full native suite was not repeated.

Browser checks visually verified all five characters in both views, supplied reactions, Angel's wing framing, Jester's victory action, and return to idle. The two character canvas regions remained identical over approximately 40 frames with reduced motion emulated. This does not assert that the entire page or other effects were static.

Native WKWebView checks visually verified all five new models and textures in the installed app, the new Jester picker entry, its 14 registered clips and its playing victory action. The app reopened the existing profile. Suki was restored after QA; Liquid theme, custom colours, Reduce transparency and Show in apps off were preserved. Saving selection normalized the previously absent `showInApps` field to explicit `false`, its existing default. The clip tester is exited and Settings → Characters is left open.

Installed binary SHA-256: `fb9843e2c375114adb731c0b32b44e690f2e0c54a288d1c866f78f369f6f3b68`.

Private backup of the previous app and integrity-checked SQLite profile: `~/Library/Caches/orion-studio-completion/characters-install-20261110-200240/`. Receipt: `~/Library/Caches/orion-studio-completion/characters-install-receipt.json`. Browser evidence: `companions-*.png` in the same completion cache.

## Remaining alpha acceptance

Owner review of the supplied movements, relaxed idle and any character-specific intersections remains open. Native OS reduced-motion acceptance and measured native frame timing/performance remain alpha gates; visual inspection and browser emulation do not close them. The original HTML checklist marks integration complete and final acceptance active.

Separate artwork follow-up: the four existing character card images still contain the old Orion Terminal wording. They were preserved during this 3D model replacement and need a future artwork rebrand pass. The original Rosie dock orb is unchanged.
