# Welcome companion selection entrances

**All five entrances are owner-approved and locked — November 12, 2026.** The owner said: “okay thats it lets finialize all of the entries for character select and lock it in”. This closes the individual entrance reviews, including Jester’s latest hard glitch/body lag, Ang3l’s post-smash warning order and Mxshy’s jelly mushroom without glyph spores. Current choreography/runtime files are unchanged by this approval.

## Approved baseline

| Companion | Locked entrance | Preserve |
| --- | --- | --- |
| Rosie | Original gather → energy release → inverted impact | Existing MagicArea performance remains unchanged. |
| Suki | Great-sword slash → red smoke skull rush → split/glyph dither | Supplied Salazar skull, 20° downward pitch, hollow smoky material, depth rush; 1.49 s impact / 2.60 s ending. Preserve CC BY 4.0 attribution. |
| Mxshy | Cast → growing pink jelly mushroom → burst | Textured translucent tissue, staged stem/cap/collar growth and dew; no floating glyph spores or foreground glyph particles; 2.32 s burst / 3.55 s ending. |
| Ang3l | Immediate flip → ground rupture + eight Orion swords → warning during impact/glyph transition | 2.07 s landing, 2.08–2.39 s sword strikes, warning from 2.53 s, 3.73 s ending. No opening warning pause or circular reveal. |
| Jester | Hard-glitch Fake Crash → takeover → kick → shattered screen/glyph breakup | Dramatic whole-body hold/repeat/rewind/catch-up, Orion-themed errors and pixel arcade; 3.48 s contact / 120 ms hit-stop / 5.00 s ending. Other four concepts remain historical alternatives. |

Reproducible lock: [character-selection-lock.json](character-selection-lock.json). The manifest records SHA-256 hashes of every preview file and the self-contained ZIP at `/Users/lucaorion/output/orion-alpha/character-selection-lock-2026-11-12/orion-studio-character-entrances-2026-11-12.zip`. Model symlinks are captured as actual file contents, so subsequent model edits cannot change the saved baseline. The archive includes a local-server README, fonts, cards, models, motion packs, effects and source attribution. Historical/inactive assets are retained for reproducibility; only the five variants above are approved. Treat this snapshot as the creative handoff baseline; further entrance changes need a new owner-approved revision.

**Welcome prototype and final polish approved — November 13:** [polish handoff](welcome-polish.md), [polished preview](http://127.0.0.1:1537/welcome-polished.html?models=%2Fmodels-v2). The approved revision adds Studio card wording, replay/skip controls, keyboard cleanup and narrow/reduced-motion layouts, with the Choose/name box removed. Entrance sounds were rejected and disconnected; sound stays off for now. The original approved boot sound is preserved. The entrance lock remains the choreography baseline.

**Integrated into Studio — November 13:** [application integration handoff](welcome-integration.md). The app uses the accepted Studio models, looping Happy idle and cards, persists the local profile/companion, and transitions into the real desktop with an optional Quick tour. Entrance audio remains off. The frozen standalone snapshot and its older models remain historical references; native performance/release acceptance is still separate. No commit, push, release or installed-app replacement was performed.

The dated implementation log below preserves the previous review history. Earlier “awaits review” or “needs rework” statements are superseded by this approved baseline.

Preview: <http://127.0.0.1:1537/welcome-v1.html?models=/models-v2>. The top-right **Ang3l · Mixamo**, **Suki · sword**, **Mxshy · cast** and **Jester · crash** buttons select and replay each entrance. **Selection** returns to the room. Original username, arrows, Choose and Replay controls remain available. Preview name is Luca; no application account data is saved.

## Jester: harder glitch and dramatic body lag — November 12

Owner requested a much stronger glitch and dramatic stuttering/lag on Jester. Added `jester-crash-signal.js`: a shared, time-sampled pose clock from **0.58–3.24 s** with 110–190 ms holds, short replay loops, rewind, four-step dropped frames and fast catch-ups. Position/yaw offsets and the forward approach use the same clock. The Greeting excerpt extends to source 2.40 s so the failing performance has motion to repeat; casting and kick clips are retained. This deliberately edits source timing for the requested lag effect. The final kick plays normally after 3.24 s; **3.48 s contact / 120 ms contact hold / 5.00 s ending** remain unchanged.

Added `jester-crash-damage.js`: wider cyan/magenta body afterimages, nine strongly shifted horizontal bands, dark/magenta data-block dropouts and a FRAME SYNC LOST readout. One reusable Canvas2D composite buffer; damage follows the pose clock and clears before the final kick. Orion Studio windows, pixel art/HUD, existing shards/glyph transition and other companions are preserved. No new audio, dependency or app integration.

QA: **1,501** finite pure-clock samples, four exact holds, rewind and final-kick/contact checks pass. **26 held browser stages / 16,562 finite bone/pivot components**; repeated pose samples have zero drift, and four hold pairs have zero skeleton/pivot movement. Actual full playback, chapter seek after completion, pause/resume, skip, cancel and reduced-motion static flow pass with restored companions, cleared overlay and no captured runtime/console errors. Visually inspected heavy tearing at failure and takeover. Focused module/HTML syntax, other-concept/companion source, themed/pixel asset and 53 checklist ID/status preservation checks pass. No broad app build or native-performance claim.

Evidence/backups: `~/Library/Caches/orion-studio-completion/jester-lag-20261112/`. **New harder-glitch pass awaits owner review** at the existing focused preview. Complete welcome approval still precedes retarget/integration to the accepted Studio Dev rigs. All work remains uncommitted.

## Jester: Orion Studio windows and pixel arcade — November 12

Owner likes the Fake Crash direction and requested Orion Studio themed errors plus pixel game assets, using the supplied pixel dog as reference and playful anime hacker energy. **New themed pass awaits review** at the same focused preview. The accepted direction is preserved; this is a visual refinement of the existing five-second sequence.

`jester-crash-windows.js` draws the actual mark from `src/components/BrandMark.tsx`, shared sharp window geometry, Space Grotesk / JetBrains Mono and the canon palette. Errors belong to **Orion, Archives 47, XDesign and Orion Studio**, with app-specific accents, workspace/companion recovery copy, status codes and compact window controls. Recovery and takeover use matching Studio chrome. These are fictional cinematic windows, not real application errors or interactive dialogs.

`jester-pixel-arcade.js` contains **12 original pixel-art types**: dog, cat, heart, star, ghost, skull, potion, sword, cherries, floppy disk, invader and mushroom. **16 floating sprites** enter from the errors, hop at stepped timing, blink or change pose where applicable, and scatter in quarter turns after the kick. Cat/dog process labels and a **PLAYER 02 / J.E.S.T.E.R** three-heart HUD complete the takeover. Tiny grids render once into cached canvases, then draw at integer pixel sizes without smoothing. Art is authored in code from the supplied reference direction; no emoji font, downloaded sprite pack or image-generation dependency.

No character-motion or contact/end timing changes. Other concept definitions and other companions are preserved; only the Fake Crash visuals and necessary Jester import versions/review caption change. Reduced motion still bypasses the cinematic. QA: **21 held stages** with finite sprite/shard transforms, repeated 2.38 s and 3.92 s checksums match after backward seeking. Actual full playback, chapter seek after completion, skip/cancel and reduced-motion flow pass; overlay and all companions restore, with no captured runtime/console errors. Visually inspected failure, takeover and breach. Focused module/HTML syntax and preservation checks pass, including all 53 checklist IDs/statuses and unrelated dashboard data. No broad app build or native acceptance claim.

Evidence/backups: `~/Library/Caches/orion-studio-completion/jester-pixel-20261112/`. Complete welcome approval still precedes retarget/integration to accepted Studio Dev rigs. No new audio or dependency; all work remains uncommitted.

## Jester: expanded Fake Crash — November 12

Owner selected Fake Crash and requested a more intense sequence with more features. Focused review: <http://127.0.0.1:1537/welcome-v1.html?models=%2Fmodels-v2&jester-crash>. **Jester · crash** opens this view; five beat buttons, Replay, Pause / Play, a scrubber, keyboard Space / R and Skip → Studio support inspection. The earlier five-concept comparison remains accessible.

| Time | Sequence |
| --- | --- |
| 0–0.72 s | Greeting gives way to a signal fault. |
| 0.72–2.04 s | Frozen-scene ghosts, RGB tearing, 48 code-rain columns, 16 cascading error windows and failed recovery. |
| 2.04–2.80 s | **JESTER HAS CONTROL**; her casting gesture sweeps the errors away. |
| 2.80–3.48 s | Forward Mixamo kick with approach, speed lines and charge lighting. |
| 3.48–5.00 s | 120 ms contact hold, pale/inverted impact, 224 captured-image triangles, 180 neon-rimmed debris pieces and glyph breakup; **YOUR TURN. / CONNECTION RESTORED** leads into the Studio wallpaper stand-in. |

New `jester-crash-fx.js` and `jester-crash-review.js`; targeted changes in the concept controller/screen dispatcher and Jester review wiring. Reuses Greeting, cast and Standing Melee Kick at 1× outside the intentional contact hold. No new source animation, audio or dependency. Other four concept configurations and non-Jester choreography remain unchanged. Default Jester entrance is now Fake Crash. No app integration or installed-app replacement.

QA: 22 held stages with **13,860 finite bone components**; finite fragment transforms throughout the breach. Contact pose has **zero drift across 630 bone components** after backward scrubbing; repeated 3.92 s fragment checksums match. Actual full replay, chapter seek after completion, pause/resume, slider input, skip and cancel pass with restored companions/pose-driving and no captured runtime/console errors. Reduced-motion route reaches the wallpaper stand-in with the cinematic controls disabled. Visually inspected failure, takeover, kick and breach. Focused module/HTML syntax and preservation checks pass; all 53 checklist IDs/statuses and unrelated embedded data retained. No broad app build or native-performance claim. The lazy fault-frame capture is not a claim of pixel-identical playback after arbitrary fresh seeks.

Evidence/backups: `~/Library/Caches/orion-studio-completion/jester-crash-20261112/`. **Expanded pass awaits owner review.** Complete welcome approval precedes retarget/integration to accepted Studio Dev rigs and native acceptance.

## Jester: five entrance concept previews — November 12

Comparison: <http://127.0.0.1:1537/welcome-v1.html?models=%2Fmodels-v2&jester-ideas>. The focused Fake Crash view links to this comparison; the normal welcome **Jester · crash** button opens the selected direction. Five concept buttons, **Replay**, **Pause / Play**, a time scrubber, **Play all five**, and a return to selection support comparison. Fake Crash was chosen and expanded above. The other four remain concept alternatives; none is approved final choreography.

| Concept | Sequence | Duration |
| --- | --- | --- |
| Break the fourth wall | Greeting and approach → punch at 1.72 s → 78 glass shards scatter into wallpaper/glyphs | 3.12 s |
| Fake crash — selected | Expanded failure cascade → takeover → forward kick → shattered screen/glyph breakup (current pass above) | 5.00 s |
| Rigged coin toss | Cast releases a coin → 121 spinning coins / 220 sparks → freeze at 2.64–2.90 s → rush into lens | 4.35 s |
| Steals the screen | Rope-pulling mocap → captured room bends and curls away as a textured 5,529-vertex sheet | 4.20 s |
| Disappearing act | Formal bow → pink smoke vanish → close reappearance and head tilt → second vanish → floating hat/jagged closure | 5.05 s |

Fresh Mixamo **Standing Melee Punch**, **Standing Melee Kick**, **Pulling A Rope**, and **Quick Formal Bow**, exported on X Bot as FBX Binary 2019 / Without Skin / 30 FPS / no reduction, defaults, full trim and no mirror. Original uploaded Mxshy backup restored afterward. Existing Greeting and Standing 2H Magic Attack 01 clips are reused. Selected excerpts play at 1× with pose blends and root/contact alignment; approach, teleport, head tilt and effects are authored accents. Coin gesture uses the casting motion, not a downloaded literal coin-flip performance. Screen peeling is a deformed captured image; smoke is layered sprites, not fluid simulation. Procedural hat is a concept prop. No new audio or dependencies.

Sources/settings/hashes/manifest: `~/Downloads/Orion Studio - Jester Concepts Mixamo 2026-11-12/`. Retarget checks: **52 mapped joints / 603 samples**, maximum direction error below **0.000016°**, hip-position error below **3.1e-8**. Prior clips/provenance and other companion code preserved.

Implementation is standalone: `jester-concepts.js`, `jester-concept-motion.js`, `jester-concept-props.js`, `jester-screen-effects.js`, `jester-review.js` and `jester-review.css`. Jester dispatch points here; giant-card/chain source and assets stay preserved but inactive. Lifecycle restores model/pivot/bones, action state, other companions, selection ring, shadow and effects. Reduced motion keeps the static path. Rosie/Suki/Ang3l/Mxshy choreography remains unchanged. Final view still uses the Studio wallpaper stand-in. No app integration or installed-app replacement.

Verification: **45 held stages / 341,865 finite body/effect components**, zero bone drift after backward scrubbing. Actual **Play all five** completes all five in order, restoring companions, model/ring, pose-driving and overlay with no captured runtime/console errors. Replay, pause, scrub, resume, active switching, scrub after completion, cancellation and reduced-motion static flow pass. Focused JavaScript/HTML syntax and preservation checks pass: non-Jester choreography, previous clips/provenance, all **53 checklist task IDs/statuses**, and unrelated dashboard data remain unchanged. No broad app build, native acceptance or performance claim.

Evidence/backups: `~/Library/Caches/orion-studio-completion/jester-five-20261112/`. Current follow-up: Fake Crash selected and expanded above; owner review is next. Complete welcome approval precedes retarget/integration to accepted Studio Dev rigs and native acceptance.

## Superseded and rejected: Jester magic trick and falling wild card — November 12

Historical record only. This pass is inactive; the selected Fake Crash above is current.

The owner replaced the knockout/dance/middle-finger direction with a magic trick. Downloaded **Standing 2H Magic Attack 01** (“Two Handed Casting Spell Fowards”) through the signed-in Mixamo browser on **X Bot**: FBX Binary 2019, Without Skin, 30 FPS, no reduction, default 50 Overdrive/Arm-Space, no mirror, full source trim. The uploaded Mxshy backup was restored afterward. The 2.70 s source plays at **1×**, after a 0.18 s lead, with an opening pose blend and constant root/foot alignment. No authored replacement arm/finger performance.

| Time | Sequence |
| --- | --- |
| 0.18–0.77 s | Mixamo gathers magic; small cards and gold sparks form around her hand. |
| 0.77–1.55 s | A small wild card grows from her hand into a giant **3.16 × 4.74** prop behind her. |
| 1.39 s | Source forward-release beat; full-size card and surrounding cards settle into view. |
| 1.94–3.08 s | Card tips toward the viewer as the camera moves in; its face covers the lens. |
| 3.08–3.78 s | Inverted impact, focus lines, RGB fracture and glyph/cell dither reveal the Studio wallpaper stand-in. No circular reveal. |

The card has beveled metallic thickness, front and back printing, a split porcelain Joker face, forked cap, mirrored corner pips, guilloche lines and paper grain drawn with CanvasTexture. Three dimensional **38 small cards / 280 sparks / 54 ink-wisp layers** reuse instanced geometry. Time sampling is deterministic, including backward scrubbing. Other characters hide during the entrance and restore with the card effects, contact shadow, selection ring, pivot/bones and animation state on finish/cancel. Reduced motion retains the static path. Rosie, Suki, Ang3l and Mxshy source bodies are unchanged.

Implementation: standalone `jester-magic-motion.js`, `jester-card-art.js`, `jester-card-fx.js`, replacement `jester-moment.js`; only Jester imports/cache versions and review-button wording change in shared entry points. Original rejected sequence files/clips remain preserved but inactive. No dependency, audio, app integration or installed-app replacement.

Source: `~/Downloads/Orion Studio - Jester Magic Mixamo 2026-11-12/`, with manifest/settings/hash. FBX SHA-256 `aa70c988abfea2c14b44bb6e71da2531bfe22f996ed7be5d592e8765fbedbad6`. Bake validation: **52 mapped joints, 83 frames**, maximum direction error **0.0000104°**, scaled hip error **1.48e-8**. Evidence/backups: `~/Library/Caches/orion-studio-completion/jester-magic-20261112/`.

Verification: **25 held stages / 163,075 finite body/effect components**, exactly reproduced after backward scrubbing. Actual-button full playback finishes in **3.81 s**; repeated playback, cancellation and reduced-motion bypass pass, restoring visibility, selection ring, contact shadow, pivot/animation state and overlay with no captured page/console errors. Shared HTML/import checks prove only the intended Jester entry-point changes; all other companion source bodies, prior clips/provenance and the **53 checklist task IDs/statuses** remain unchanged. Focused JavaScript/HTML syntax passes. No broad app suite/build or native performance/acceptance claim.

Use **Jester · magic** to replay and **Selection** to cancel/return. New entrance **awaits owner review**. Complete welcome approval precedes integration/retargeting to the accepted Studio Dev rigs and native acceptance.

## Superseded and rejected: Jester knockout, recovery, spin and gesture — November 12

Replaces the rejected cartwheel-only entrance. The owner requested a knockout, get-up, breakdance with a spin, and a middle finger toward the user. Downloaded through their signed-in Mixamo browser on standard **X Bot**: **Knocked Out** (falling to back), **Getting Up** (from back), and matching **Breakdance 1990** start, loop and end. Downloads are FBX Binary, Without Skin, 30 FPS, no keyframe reduction, default sliders, no mirror or source trim. Restored the uploaded Mxshy backup to Mixamo afterward.

| Sequence time | Movement |
| --- | --- |
| 0–0.24 s | Blend from the selection pose into the fall. |
| 0.24–2.54 s | Knocked Out, source 0.78–3.08 s; impact/contact accent around 1.94 s. |
| 2.26–6.14 s | Getting Up, source 2.32–6.20 s, with a 0.28 s moving crossfade. |
| 5.90–9.40 s | Breakdance 1990 Start, full 3.50 s; footwork into the handstand. |
| 9.335–10.270 s | Two 0.50 s handstand-spin cycles, with 0.065 s joins. |
| 10.205–12.672 s | Full Breakdance 1990 End, spinning out into the landing. |
| 12.552–13.252 s | Authored closing stance and raised right hand; fingers curl around an extended middle finger and thumb folds across the fist. |
| 13.252–14.302 s | Gesture holds in a camera close-up. |
| 14.302–15.002 s | Inverted impact and glyph/cell breakup reveal the Studio wallpaper stand-in. |

All source clips play at **1×**, using a wall-time clock that does not slow the sequence when frames are late. Native limb motion is retained outside the closing gesture; constant heading/position alignment and moving crossfades connect the clips. Root-height contact corrections accommodate this rig’s proportions during the handstand entry and exit. The final body/arm/finger pose is authored on the current Jester skeleton, using her bind finger rotations; it is **not a downloaded Mixamo middle-finger clip**. This is edited mocap plus an authored ending, not a single untouched performance or full foot/hand IK.

Implementation: standalone `jester-chain-motion.js`, `jester-hand-rest.js`, `jester-moment.js`; Jester selection pack, loader/dispatch/replay/inspection wiring. Other characters hide for the shot; Jester’s selection ring hides and her contact shadow follows her travel. Visibility, shadow, pivot, bones, animation state and pose caches restore on completion/cancel. Reduced motion uses the existing static path. No dependency, audio, app integration or source model replacement. Rosie and the Suki/Mxshy/Ang3l source choreography remain unchanged.

Sources, settings, SHA-256 hashes and rebuild manifest: `~/Downloads/Orion Studio - Jester Mixamo 2026-11-12/`. Retarget validation covers **52 mapped joints / 599 source samples** across all five clips: maximum direction error **0.000013°**, scaled hip-position error **5.83e-8**. Rebuild without replacing other packs:

```sh
node scripts/bake-welcome-selection.mjs \
  /Users/lucaorion/Orion_Terminal-worktrees/logs/welcome-prototype \
  '/Users/lucaorion/Downloads/Orion Studio - Jester Mixamo 2026-11-12' \
  jester '/Users/lucaorion/Downloads/Orion Studio - Jester Mixamo 2026-11-12/manifest.json'
```

Verification: 39 held stages, **17,199 finite bone components**, zero difference after backward scrubbing. Inspected fall, recovery, handstand entry/spin, landing, gesture and critical impact-frame phases. Actual-button complete playback finishes in **15.09 s**; repeated playback/cancel restore other characters, ring, shadow, pose-driving and overlays. Reduced motion reaches the desktop without the cinematic. No captured page errors. JS/HTML syntax and preservation checks pass. No broad app build, native acceptance or performance claim. Evidence/backups: `~/Library/Caches/orion-studio-completion/jester-chain-20261112/`.

**For owner review.** Click **Jester · magic** to replay; **Selection** cancels/returns to the room. Complete welcome approval still precedes integration and retargeting to the accepted Studio Dev rigs.

## Suki red smoke skull — November 12

Owner requested that the skull look made of smoke. Replaced the continuous additive red surface with animated, domain-warped turbulent density, transparent gaps and broken contours; slight shader displacement softens its silhouette. Added `suki-skull-smoke.js`: **480 soft cloud puffs**, sampled by triangle area from the supplied skull, with **384 surface puffs / 96 trailing puffs**. They swell, curl upward and peel behind it, using four procedural cloud sprites in one atlas and one reusable Points batch. Back-facing smoke is quieter to keep the sockets readable. This is a procedural surface/particle smoke treatment, not a fluid simulation.

Kept the supplied asset bytes, two meshes, **20° downward pitch**, depth rush, slash/sword and transition. Aura **1.07–1.93 s**, foreground **1.55 s**, impact **1.49 s**, ending **2.60 s**. Legacy thin ribbons are dimmed to 10% and embers to 55%. Resources are created once and reused; smoke is time-sampled and detaches with the aura on complete/cancel. No new dependency, audio, bitmap download or app integration. Rosie, Mxshy and Ang3l remain unchanged. Existing source attribution below applies.

Verification: seven held stages; **10,371** sampled body/effect values are finite and reproduce exactly after backward scrubbing. Actual-button complete/repeated playback, cancellation and reduced-motion bypass pass with clean smoke/aura/overlay/pivot restoration and no captured runtime/console/shader errors. Focused JS/HTML syntax, unchanged source asset/20° pitch/choreography/other companions and all 53 checklist task IDs/statuses pass. No broad app suite/build or native-performance claim.

Use **Suki · sword** to replay. Owner accepted the final smoke entrance November 12 (“okay perfect”); complete welcome approval still precedes integration/retargeting to accepted Studio Dev rigs. Evidence/backups: `~/Library/Caches/orion-studio-completion/suki-smoke-skull-20261112/`.

## Suki supplied Salazar skull — November 12

Pitch correction: owner requested a downward tilt to straighten the face. The skull now holds **20° downward pitch**, with yaw/roll at zero. This supersedes the zero-pitch orientation below. Materials, geometry, travel and timing are unchanged. Visually checked in the welcome preview at 1.43 s; syntax/preservation checks pass. Evidence: `~/Library/Caches/orion-studio-completion/suki-skull-pitch-20261112/`.

Owner replaced the demon mask with `~/Downloads/skull_salazar_downloadable.glb`. Both supplied meshes remain intact: **17,025 vertices / 31,016 triangles**. A **1,193,136-byte** geometry-only copy removes original texture/material payload from the 11,194,364-byte source while retaining mesh attributes, indices and export hierarchy. The Downloads original is unchanged. The skull’s native forward axis differs from the demon mask, so its fixed local orientation is **0 / 0 / 0**, facing the screen with no tilt or animated turn.

Existing hollow red aura shader, **18 red wisps / 192 embers**, source slash, Orion sword and transition are retained. Aura **1.07–1.93 s**, foreground **1.55 s**, impact **1.49 s**, ending **2.60 s**. Only the model URL/identity, orientation correction and import cache metadata changed in source; the earlier demon-mask asset is preserved. No dependency, audio or app integration. Other companions are untouched.

Asset credit: [Skull Salazar (Downloadable)](https://sketchfab.com/3d-models/skull-salazar-downloadable-eeed09437afb4e1ea8a6ff3b0e9964ad) by [jvitorsouzadesign](https://sketchfab.com/jvitorsouzadesign), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), from embedded metadata. Changes: original texture removal, runtime red aura materials, centering/scale. Provenance: `files/suki-salazar-skull.source.json`; original SHA-256 `ad47f05b6a24982bab30600ca7f2fbca4a54e2316243a91b37a885d6cc0c2ac4`.

Verification: seven held stages; **7,011** sampled dynamic values are finite and reproduce exactly after backward scrubbing. Actual-button complete/repeated playback, cancellation and reduced-motion bypass pass with clean effect/overlay/pivot restoration and no captured runtime/console/shader errors. Focused JS/HTML syntax, original geometry-byte preservation, shader/choreography/other-source preservation and all 53 checklist task IDs/statuses pass.

Use **Suki · sword** to replay. New skull pass awaits owner review; complete welcome approval precedes integration/retargeting to accepted Studio Dev rigs. Evidence/backups: `~/Library/Caches/orion-studio-completion/suki-salazar-aura-20261112/`.

## Superseded: Suki supplied demon mask and hollow red aura — November 12

Orientation follow-up: removed the three-quarter yaw, pitch, roll and animated head turn. The mask now holds a fixed frontal orientation toward the screen throughout the rush. Material, mesh, path and timings are unchanged. Three held stages and full actual-button playback pass with clean cleanup and no captured runtime/console errors. Evidence: `~/Library/Caches/orion-studio-completion/suki-mask-facing-20261112/`.

Replaced the procedural skull with the owner’s `~/Downloads/demon_mask.glb`. Its **3,807 vertices / 5,686 triangles**, mesh attributes, indices and export hierarchy are preserved. A **253,584-byte** geometry-only copy removes the original texture payload from the 26,531,476-byte source; the Downloads original is untouched. The runtime centers/scales the mask and faces it toward the camera, with no added jaw or geometry animation.

A translucent additive red shader gives it glowing contours, a nearly transparent center, flowing filaments and hollow cavities. The surrounding **18 wisps / 192 embers** now use red too. Depth path, source slash and Orion sword stay the same: aura **1.07–1.93 s**, foreground **1.55 s**, impact **1.49 s**, ending **2.60 s**. `suki-skull-model.js` now loads the supplied mask through the existing GLTFLoader; other source changes are material colors, inspection metadata and import cache versions. Rosie, Mxshy and Ang3l are preserved. No dependency, audio or app integration.

Verification: seven held stages; **7,009** dynamic values are finite and reproduce exactly after backward scrubbing. Actual-button full/repeated playback, cancellation and reduced-motion bypass pass with clean effect/overlay/pivot restoration and no captured runtime/console/shader errors. Focused JS/HTML syntax, original geometry-byte preservation, other-companion source preservation and original 53 checklist task IDs/statuses pass. Evidence/backups: `~/Library/Caches/orion-studio-completion/suki-demon-aura-20261112/`.

Asset credit: [Demon Mask](https://sketchfab.com/3d-models/demon-mask-e8f1ddf1cd344a50bdb4a30beaff8333) by [egorova.e](https://sketchfab.com/silentegor), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), from embedded source metadata. Changes: texture removal and runtime red aura materials, centering, scale and orientation. Attribution/source hashes also remain in `files/suki-demon-mask.source.json` and the derived GLB metadata. Original SHA-256: `bb52ee7d486dad710e243a658c7992b681f3e2c896c1f10af6a7dfad524d3eea`.

Use **Suki · sword** to replay. Supplied-mask/material pass awaits owner review; complete welcome approval precedes integration/retargeting to accepted Studio Dev rigs.

## Superseded: Suki procedural skull aura — November 12

The owner clarified **skull aura**. Replaced the crescent with a real 3D spectral skull: a rounded cranium, curved beveled face with hollow eye/nose sockets, cheek contours, **16 teeth**, a separately opening jaw and recessed red eye embers. Animated surface filaments and glowing edges, **18** surrounding wisps and **192** embers retain the spectral treatment. The head turns slightly toward the viewer as it rushes forward. Geometry is built once, with subdivided curved surfaces and shared tooth geometry/materials.

The skull preserves the previous depth path: **1.07 s** start, 6.5 scene units behind the sampled sword origin, foreground around **1.55 s**, clear **1.93 s**. Existing source slash, sword mounting/asset, **1.49 s** impact, live split/glyph transition and **2.60 s** ending remain. New `suki-skull-model.js` and `suki-skull-aura.js` replace the earlier crescent module; lifecycle and inspection hooks now identify the skull. Previous crescent source is saved in the evidence backup. Rosie, Ang3l and Mxshy are preserved. No dependency, audio or app integration.

Verification: eleven held stages show the skull approaching from behind Suki, passing the slash and filling the foreground before clearing. All **7,263** sampled dynamic values are finite and reproduce exactly after backward scrubbing. Actual-button full/repeated playback, cancellation and reduced-motion bypass pass with clean aura/overlay/pivot restoration and no captured runtime/console/shader errors. Focused JS/HTML syntax, other-source preservation and all 53 checklist task IDs/statuses pass. No broad app suite/build or native-performance claim.

Use **Suki · sword** to replay. The corrected skull aura and Suki’s entrance await owner review; complete welcome approval precedes integration/retargeting to accepted Studio Dev rigs. Evidence/backups: `~/Library/Caches/orion-studio-completion/suki-skull-aura-20261112/`.

## Superseded: Suki non-skull soul crescent — November 12

The owner requested a soul aura travelling from deep within the screen into the foreground with Suki’s slash. Added `suki-soul-aura.js`: a curved 3D crimson wave with an ink-dark interior, pale luminous leading edge, animated procedural filaments, **18** trailing wisps and **192** glowing embers. Its origin and orientation come from the sampled real sword downstroke. It begins **6.5 scene units behind** that origin and accelerates toward and past the camera; ordinary scene depth keeps it behind the character until it reaches her.

Aura starts **1.07 s**, reaches the foreground **1.55 s**, and clears **1.93 s**. Existing **1.49 s** slash impact, split/glyph transition and **2.60 s** ending remain. The split now samples the live scene so the wave continues travelling during the transition. Her source animation, sword mounting and actual weapon asset are unchanged. Geometry/materials are reused; effects are time-sampled for backward inspection and detach on completion/cancel. Reduced motion keeps the static path. No dependency, audio or app integration.

Verification: nine held stages show the wave behind Suki, crossing her blade and enlarging into the foreground, then entering the split/glyph transition. All **14,333** sampled body/effect values are finite and reproduce exactly after backward scrubbing. Actual-button full/repeated playback, cancellation and reduced-motion bypass pass; the aura detaches, overlays clear and pivot returns to zero with no captured runtime/console/shader errors. JS/HTML syntax, other-source preservation and all 53 checklist task IDs/statuses pass. No broad app suite/build or native-performance claim.

Use **Suki · sword** in the existing welcome preview. This VFX addition and Suki’s entrance await owner review. Complete welcome approval precedes integration/retargeting to accepted Studio Dev rigs. Evidence and previous-version backups: `~/Library/Caches/orion-studio-completion/suki-soul-aura-20261112/`.

## Ang3l warning during the post-smash transition — November 12

The owner revised the ordering: flight/flip first, warning after the ground smash during the transition. Removed the 1.10-second opening pause. The accepted takeoff/flip starts immediately on selection at its original pace; landing is **2.07 s**, with the eight sword contacts **2.08–2.39 s**. No warning appears during takeoff, flight or the initial ground/sword impacts.

At **2.53 s**, the inverted impact starts the glyph transition and the warning HUD assembles over it. The warning retains its **1.10-second** animation. The existing glyph/scattered-cell progression is spread across that beat to keep the warning readable: breakup **2.76–3.58 s**, warning/glyphs clear **3.63 s**, completion **3.73 s**. Body animation and physical VFX retain their original time; the flight-path bake extends through the longer transition. No circular reveal. Rosie and Suki/Mxshy remain unchanged. Reduced motion retains its static bypass.

Verification: eleven held samples confirm motion starts immediately and no warning appears before the post-smash transition; all eight swords are landed when it appears. Backward scrubbing reproduces the body pose exactly. Actual-button playback/replay, cancellation during the warning and reduced-motion bypass pass; overlays clear, FX detach and the pivot restores with no captured runtime/console errors. Focused JS/HTML syntax, source preservation and original 53 checklist task IDs/statuses pass.

This supersedes the warning-first section below. Earlier original action times (landing 2.07 s and sword contacts 2.08–2.39 s) apply directly again; the longer post-smash warning/transition timing above is current. Revised ordering/transition await owner review. Full welcome approval/app integration remain pending. Evidence and preceding-version backups: `~/Library/Caches/orion-studio-completion/ang3l-warning-impact-20261112/`.

## Superseded: Ang3l warning-first ordering — November 12

The warning now runs as a separate **0–1.10 s** opening. Ang3l holds her selection pose and the flight, ground and sword effects remain hidden until the warning has fully cleared. The accepted action sequence then starts at its original speed. Its local motion, VFX and transition timing is unchanged; all action events move **1.10 s later** on the overall timeline.

Current overall timing: warning ends/action starts **1.10 s**; landing **3.17 s**; eight sword contacts **3.18–3.49 s**; inverted impact/glyph transition starts **3.63 s**; scattered-cell breakup **3.73–4.09 s**; glyphs clear **4.11 s**; completion **4.21 s**. The implementation offsets the action clock in `angel-moment.js`; source motion/packs, VFX geometry, sword assets and warning artwork remain unchanged. The bake of wing paths still samples local action time. Rosie and Suki/Mxshy are unchanged. Reduced motion retains its immediate static path.

Verification: the bones and pivot are identical at 0.15 and 0.95 s with no visible flight/ground/swords. Warning is hidden at 1.10 s before motion begins. Twelve held samples confirm the shifted sequence through flight, all eight swords and the glyph transition; backward scrubbing reproduces the body pose exactly. Actual-button playback/replay, warning cancellation and reduced-motion bypass pass; cleanup clears overlays, detaches FX and leaves zero pivot displacement with no captured runtime/console errors. Focused JS/HTML syntax, source preservation and all 53 checklist task IDs/statuses pass. Evidence/backups: `~/Library/Caches/orion-studio-completion/ang3l-warning-first-20261112/`. The revised ordering and transition await owner review; full welcome approval/app integration remain pending.

The following sections record earlier passes. Their action times are relative to the action sequence; add **1.10 s** for current overall times. Earlier descriptions of overlapping warning/movement are superseded by this separate opening.

## Ang3l impact-frame and glyph-dither transition — November 12

The owner accepted the sword rain and requested an impact frame/glyph dither in place of the circular transition. The landing contact and eight sword strikes remain visible at their accepted timings. At **2.53 s**, an inverted high-contrast impact with focus lines, RGB separation and short tears converts the image into dense luminance-mapped glyphs. The existing welcome glyph atlas/renderer is reused. Stable scattered rectangular cells replace the room with the Studio stand-in across the whole image; there is no expanding circular mask, ring outline or room crossfade. The breakup runs **2.63–2.99 s**, glyphs clear by **3.01 s**, and the cinematic still ends at **3.11 s**.

Only Ang3l’s 2D compositor/inspection metadata and required import cache versions changed. Her accepted motion, sword, flight and ground modules/assets remain byte-for-byte unchanged. Rosie and Suki/Mxshy choreography remain unchanged. Existing cancellation and reduced-motion bypass apply. This remains a standalone preview, with no new audio, dependency or app integration.

Verification: seven inspected transition stages show all eight swords landed and finite FX, from the unobscured scene through inverted impact, dense glyphs, scattered breakup and clean Studio. Backward scrubbing reproduces the exact **308** remaining-room tile rectangles and transition parameters at 2.80 s. Actual-button playback/replay and cancellation clear overlays, detach FX and leave zero pivot offset with no captured runtime/console/shader errors. Reduced motion reaches the desktop without cinematic effects. JS/HTML syntax, source preservation and original 53 checklist task IDs/statuses pass. No broad app suite/build or native-performance claim.

Evidence and preceding circle-transition backups: `~/Library/Caches/orion-studio-completion/ang3l-impact-glyph-20261112/`. Use **Ang3l · Mixamo** to replay. The replacement transition awaits owner review; complete welcome approval/integration remain pending.

## Ang3l Orion sword rain — November 12

After accepting the detailed ground VFX, the owner requested multiple differently sized Orion swords slamming into the ground. Eight copies of the actual `files/sword-chakra.glb` blade now fall around the landing, with heights **0.85–2.65 scene units**, varied lean/yaw and staggered contact at **2.08–2.39 s**. Larger rear/side swords frame Ang3l; the short front pair leaves the landing pose visible. Each accelerates down, embeds its tip, briefly settles, and stays planted through the reveal. Thin blue-white trails, local contact flashes, expanding shock rings, six small branching fissures and twelve flying chips per sword reinforce each strike. No blade crosses the central body space.

`angel-sword-rain.js` owns the reusable instanced sword/decor/chip batches and time-sampled animation. It copies the original chrome material, ring artwork and ORION engraving into independent materials with no clipping planes. Suki’s source mesh/material/clipping references remain intact. A derived **19,999-triangle** LOD preserves the real sword silhouette and details while avoiding eight copies of the **1,960,733-triangle** source. The original asset is unchanged. `scripts/bake-welcome-sword-lod.mjs` uses the already-installed Draco decoder and meshoptimizer to regenerate `files/sword-rain-lod.glb` and its provenance JSON; no dependency was added. The simplifier’s normalized attribute-error metric is **0.000487** (not a Hausdorff-distance guarantee).

The accepted body module/serialized motion and ground/stone/atmosphere helpers are byte-for-byte unchanged. Existing **2.07 s** foot contact, **2.53–3.05 s** reveal and **3.11 s** ending remain. The sword group follows the flight FX lifecycle, hides on cancel/completion and detaches with its parent. Reduced motion retains the static path. No new audio or app integration.

Verification: eleven browser stages have finite sword/body/ground buffers and show the stagger from zero to eight landed swords. All **13,136** sampled dynamic body/effect values reproduce exactly after backward scrubbing. Actual-button complete/repeated playback and cancellation restore original sword/wing material and clipping references, leave zero pivot offset and detach all FX; no captured runtime, console or shader errors. Reduced motion reaches the desktop without sword/flight effects. Module/HTML syntax, derived-asset bounds/indices, checklist preservation and focused diff checks pass. Visually inspected descent, individual strikes, embedded blades and reveal. No broad app suite/build or native performance claim.

Evidence and preceding-version backups: `~/Library/Caches/orion-studio-completion/ang3l-sword-rain-20261112/`. The owner accepted this sword pass before requesting the replacement transition above. Full welcome approval and integration remain pending.

## Ang3l detailed anime ground-break impact — November 12

After accepting the real Mixamo movement, the owner requested ground spikes, then stronger anime VFX and sharper textured stone. The current standalone version replaces the first plain faceted pass. The approved `angel-flight-motion.js` and serialized animation pack remain byte-for-byte unchanged.

- **Stone:** four chipped, asymmetrical blade/slab profiles, each with 49 triangles (previously 13), notched shoulders and narrow cutting tips. Procedural **1024×1024** mineral/strata artwork, recessed branching fractures, grain, scratches and relief/roughness maps add surface detail. A material shader inks major cut edges and adds a narrow bright rim. These maps are generated once and reused.
- **Ground:** the existing **2.07 s** foot contact triggers 18 branching fissures with dark incisions, **32 spikes**, **16 tilting floor plates** and a dark crater. Short front rubble and taller side/rear shards frame the landing. **96** textured fragments tumble outward in varied sizes.
- **Force:** three staggered broken shockwave rings, 18 upward pressure lances, 42 ground blast rays and **144** bright splinter streaks. **28** billowing dust sprites use four illustrated cloud variations, with internal curls, rim marks and hatching; lower-opacity front dust preserves the body silhouette. Screen-space tapered ink streaks and a short edge vignette reinforce contact.
- **Timing:** impact remains at **2.07 s**. Existing digital impact flashes compress into roughly **0.09 s**; ink streaks clear by **0.30 s** after contact. This pass originally used a radial Studio stand-in reveal at **2.53–3.05 s**, superseded by the impact/glyph transition above. Overall end remains **3.11 s**, 0.20 s longer for effect readability. Source movement continues at 1× and holds its final sample behind the last reveal; no body keys or retarget data changed. Contact light and decaying camera shake are stronger.
- **Lifecycle:** six stone batches are instanced; effects/materials are reused. Full playback/replay and cancellation detach the flight/ground group, clear warning/effect overlays, restore wing material references and leave no pivot offset. Reduced motion reaches the desktop without the cinematic or rupture. No new dependency, audio or external asset.

Verification: ten inspected browser stages have finite body, geometry, UV, instance and atmospheric data, with no ground effects before contact. All **52,157** sampled body/effect values reproduce with **zero difference** after backward scrubbing. Actual-button complete/repeated playback, cancellation, material restoration and reduced-motion bypass pass with no captured runtime or console/shader errors. Module/HTML/checklist syntax and preservation checks pass. Visually inspected impact, pressure lances, texture, dust and reveal. No broad app suite/build or native performance claim.

Evidence/backups: `~/Library/Caches/orion-studio-completion/ang3l-ground-detail-20261112/`. First ground-pass backup/evidence remains in `ang3l-ground-spikes-20261112/`. The owner accepted this detailed ground impact before requesting the sword rain above. Full welcome approval/app integration remain pending.

## Ang3l real Mixamo takeoff and aerial flip — November 12

The owner rejected the authored flight as unnatural and asked for actual Mixamo clips through their browser. The current preview replaces the nine pose keys with **Jumping Up** (0.833 s) and **Stylish Flip** (2.133 s; aerial backflip to land), downloaded directly from the signed-in Mixamo catalogue on the standard X Bot source rig. The earlier custom-character export has incompatible scale/root travel and is not used. The uploaded Mxshy character was backed up before switching source rigs and restored to Mixamo after the downloads.

- **0–0.32 s:** blend from the current selection pose into the real takeoff. The original website warning begins immediately and clears by **1.10 s**.
- **0.32–0.97 s:** Jumping Up plays at its original speed. Foot lift is at about **0.83 s**. A short vertical root boost joins the takeoff height to the aerial clip; limb poses are sampled from Mixamo.
- **0.97–1.15 s:** a **0.18-second moving crossfade** joins Jumping Up at source 0.65 s to Stylish Flip from source 0.20 s. Ground offsets and a constant horizontal alignment join the two clips. This is edited mocap with a spatial join, not an entirely untouched single performance.
- **1.15–2.07 s:** the real aerial rotation and descent run at **1×**. No extra authored yaw, bank, limb keys or airborne hair overlay. Native horizontal travel is retained, and the camera tracks the pelvis through the shot.
- **2.07–3.11 s:** source foot contact triggers the impact and ground rupture described above. The approved clip continues compressing naturally into its landing; the detailed VFX pass adds 0.20 s to the ending for readability. This remains the standalone Studio stand-in, not application integration.

Blue-white wing trails, sparks, ignition and air streaks follow sampled wing anchors. Launch effects stay at takeoff; the landing ripple/reveal follow the actual landing location. Original wing material references, pivot, bones, prior animation and pose cache restore on cancel/completion. Reduced motion retains the static path without the cinematic.

Retarget validation compares 41 source/target joint directions and scaled hip positions every 1/30 second: **Jumping Up**, 26 samples, max direction error 0.000010° / hip error 2.79e-8; **Stylish Flip**, 66 samples, max direction error 0.000014° / hip error 1.18e-7. This establishes source fidelity. The owner accepted this movement before requesting the ground VFX above. Original JumpComposite and the Suki/Mxshy packs are retained.

Source FBXs, settings/hashes, manifest and uploaded-character backup: `/Users/lucaorion/Downloads/Orion Studio - Ang3l Mixamo 2026-11-12/`. Rebuild the two additional clips without replacing existing packs:

```sh
node scripts/bake-welcome-selection.mjs \
  /Users/lucaorion/Orion_Terminal-worktrees/logs/welcome-prototype \
  '/Users/lucaorion/Downloads/Orion Studio - Ang3l Mixamo 2026-11-12' \
  ang3l '/Users/lucaorion/Downloads/Orion Studio - Ang3l Mixamo 2026-11-12/manifest.json'
```

Verification: eight inspected stages have finite poses/effects; 8,814 sampled bone/effect values reproduce with zero error after backward scrubbing. All 41 runtime joint rotations at a pure-flip sample match the serialized clip (maximum angular difference 0.000004°). Complete/repeated playback and cancel restore the original pivot/material references and detach effects with no captured runtime errors. Reduced motion reaches the desktop without the warning or cinematic. JS/HTML/checklist syntax checks pass. No broad app build/suite or native performance claim.

Browser evidence and preceding-version backups: `~/Library/Caches/orion-studio-completion/ang3l-mixamo-20261112/`. Use **Ang3l · Mixamo** to replay. The Mixamo movement is accepted; the ground VFX addition above awaits review. Rosie’s approved entrance is unchanged.

## Rejected historical pass: authored flight, spin and slam — November 11

**Rejected by the owner as unnatural; superseded by the November 12 Mixamo version above.** The owner rejected the jump-based flight and a generated-video attempt. Replaced the continuous jump playback with an authored 3D entrance on the existing rig. No generated video or additional animation download is needed. This remains a standalone creative review, not approval or application integration.

- **0–1.24 s:** the website's original warning artwork assembles immediately on selection: angular white frame/struts, grid/scan, WARNING triangle, signal labels and red alert triangle. Its assembly is compressed into the opening beat and collapses as she launches. The exact SVG paths/colours in `angel-warning-art.js` are unchanged. Source: <https://orionterminal.app/>, bundle `/assets/companion-ui-B7OL6_rn.js`, stylesheet `/assets/index-3K-PvVgs.css` at retrieval.
- **0–1.02 s:** blend from her current selection pose to a stable neutral, then into the supplied jump's initial crouch. Grounded key poses align the lowest toe marker to 0.095 scene units; the source rig's boot sole extends below this marker.
- **1.02–2.12 s:** rise **3.8 scene units** (over two character heights), decelerating toward the apex. Authored joint directions give her open arms, trailing legs and pointed feet instead of the former cycling jump pose. The camera follows her up with only a modest pullback, keeping the body readable while the floor leaves view.
- **2.08–3.28 s:** exactly **one 360-degree turn**, with a slight bank and a tighter arm/leg pose through the middle. She opens out again and briefly suspends. The mechanical wings remain rigid and attached to her chest; this does not add independently rigged wing hinges.
- **3.56–4.02 s:** accelerating downward slam, blending through a forward-pitched dive into the supplied jump's deep landing pose. The landed pose holds for the impact. No claim of a newly captured flight animation or hand-to-floor IK.
- **4.02–4.85 s:** grounded impact, inverted silhouette/focus lines, RGB separation, dither/tears and a decaying shake. An expanding shockwave reveals the existing Studio wallpaper stand-in; the sequence completes at **4.85 s**. This does not enter the real application yet.

`angel-flight-motion.js` builds nine pose keys from Neutral at 0 s, JumpComposite at 0 / 4.02 s, and authored flight/turn/dive joint directions. It blends local positions/quaternions directly and applies a separate timed root path and unwrapped turn. Hair gets a small time-sampled airborne offset. This is deterministic keyframe choreography, not a ragdoll or a full-body flight mocap. Idle/follow/jiggle overlays remain disabled for the active actor.

`angel-flight-fx.js` retains the approved-direction blue-white wing trails/cores, four ignition glows, 128 falling sparks, 40 downward air streaks, takeoff/landing ripples and launch-pad glow, retimed to the new sequence. Anchor paths are sampled from the authored poses once per start. Wing-only cached material clones leave the body materials untouched; original references restore on finish/cancel. The effect group detaches on exit. The pivot, bones, prior animation and pose cache restore as well. Reduced motion uses the existing static welcome path without warnings, flight, flashes or shake. No new audio, dependency or external asset.

The supplied GLB and all serialized motion packs are unchanged. Original GLB SHA-256: `1fa4effbafc1264513e44e405680a1447b4bbd0697592ad1ecc218c911071ee2`. Its earlier base-retarget validation (41 mapped joints / 154 frames, max direction error 0.000089 degrees, max scaled hip error 1.48e-8) still describes that source clip, **not** this authored entrance. Metadata credits ActionForge composition of Quaternius CC0 clips.

Validation: JS/HTML syntax; sixteen browser samples with finite bones and VFX buffers; exactly one turn; warning restricted to the opening; 3,700 sampled bone/effect values reproduce with zero error after backward scrubbing. Real-button playback and cancel return with zero pivot displacement, original wing materials, no attached FX and no captured runtime errors. Reduced motion reaches the desktop with no warning/flight/effect canvas. Visually inspected warning, ascent, turn, suspension, slam, impact and reveal. Rosie, Suki/Mxshy choreography and all three selection packs are unchanged. No broad app suite/build or native-performance claim.

Current evidence and previous powered-jump version: `~/Library/Caches/orion-studio-completion/ang3l-spin-slam-20261111/`. Earlier versions remain in `ang3l-flight-20261111/`, `ang3l-jump-20261111/` and `ang3l-ascent-20261111/`.

Use **Ang3l · spin + slam** to review. Creative acceptance remains pending; Jester still needs rework, and complete welcome approval precedes app integration.

## Mushroom model revision — November 11

The owner's three pink-mushroom references establish the curved stem, frilled collar, pink cap, deep gills and dew. The follow-up adds detail and growth within that silhouette:

- **Latest owner revision:** removed the floating 3D glyph spores and foreground glyph burst. The mushroom, refractive dew and 100 physical burst fragments remain. Original screen-transition dither and the casting circle remain unchanged.
- **Textured jelly tissue:** procedural 512×256 bump/roughness maps add pores and fibers. Separate transmission masks create translucent pockets within the cap, underside, stem and collar. Seven internal mycelial strands, internal droplets and 22 subsurface cap veins add depth through those pockets. Dew uses refractive physical materials. Existing 144 deep gills and pearlescent finish remain.
- **Staged growth:** the stem elongates from **0.58–1.58 s**, the narrow bud opens from **1.02–1.98 s**, and the collar unfurls from **1.32–1.98 s**. Stem girth catches up separately; a small damped settling motion follows the opening. The complete model no longer scales uniformly from nothing. Charge, **2.32 s** burst and **3.55 s** reveal remain tied to the same cast.

**Inspect mushroom** starts the cast and holds at 2.10 s without pre-burst dither. It becomes **Play burst** to resume; **Mxshy · cast** replays the full growth. Inspector is disabled under reduced motion. Model transforms and particle paths are sampled from time, so replay/inspection do not accumulate animation drift. Rosie’s selection block and Suki’s choreography remain byte-for-byte unchanged.

Local references: `references/mushroom/01-pink-sculpture.png`, `02-luminous-forest.png`, `03-pink-caps.png` in the standalone directory. All assets remain procedural; no downloaded model or new dependency. Droplets total 164 instances (112 cap, 28 stem, 24 internal), plus the existing 100 burst pieces; geometry/materials are shared.

Verification: finite geometry/instance buffers and transforms across growth/burst samples; module/HTML syntax passes. Browser hold/resume, full replay, scene removal and pose cleanup pass without captured runtime errors. Reduced motion reaches the desktop with the inspector disabled and no mushroom/effects active. Visually inspected early bud, rising stem, open cap, material finish, outlined glyphs and burst. A short held-model browser RAF sample measured median **19.2 ms / p95 23.8 ms**; this is not native or sustained performance acceptance. The glyph-related evidence below records the preceding pass; latest removal evidence/backups: `~/Library/Caches/orion-studio-completion/mushroom-no-glyphs-20261111/`. Earlier evidence/backups: `~/Library/Caches/orion-studio-completion/mushroom-jelly-20261111/`; preceding model revision: `~/Library/Caches/orion-studio-completion/mushroom-20261111/`.

## Initial Suki/Mxshy choreography record

- **Suki:** the supplied `Great Sword Slash.fbx` drives the full body at its original speed. The existing `files/sword-chakra.glb` Orion sword follows her right hand, with the initial two-hand grip defining its axis. A red ribbon follows sampled weapon positions. The downstroke triggers an inverted impact at **1.49 s**, RGB separation, focus lines, screen tearing, glyph dither and camera shake. The frozen room splits along the swing and reveals the desktop stand-in; complete at **2.60 s**. The camera is wider to retain the sword tip.
- **Mxshy:** the supplied `Standing 2H Cast Spell 01.fbx` drives the cast. A giant pink jelly mushroom grows in stages from **0.58–1.98 s**, with a textured cap, curved stem, translucent pockets, luminous gills/rim and casting circle. Its charge compresses the cap before the **2.32 s** burst. One hundred 3D fragments, an inverted impact, RGB separation and decaying shake open a radial desktop reveal; complete at **3.55 s**.
- **Reduced motion:** both use the existing static welcome path, without the new cinematics, flashes, dither or shake. No new audio was added.

Rosie’s existing MagicArea selection source is byte-for-byte preserved (SHA-256 `33d8e1b5b257dacd5e9aea409d359decf3d5617bc0425fd7514573712d9f4936`). This paragraph records the initial Suki/Mxshy pass; the approved Jester and Ang3l versions are specified in the baseline above.

## Files and reproducibility

Standalone directory: `~/Orion_Terminal-worktrees/logs/welcome-prototype/`.

- `selection-moments.js`: new choreography, sword attachment/trail, procedural mushroom, burst and compositing.
- `mushroom-model.js`: reusable 3D model geometry, procedural tissue maps, masked jelly materials, internal strands, instanced dew and deterministic growth.
- `angel-moment.js`, `angel-flight-motion.js`, `angel-flight-fx.js`, `angel-warning-art.js`: Ang3l sequencing/compositing, source-clip sampling/crossfade, reusable flight VFX and preserved website warning artwork.
- `angel-sword-rain.js`, `files/sword-rain-lod.glb` and its provenance JSON: instanced copies of the actual Orion sword, with staggered drop/contact animation and local impacts. Rebuild with `node scripts/bake-welcome-sword-lod.mjs` from the repository root.
- `welcome-v1.html`: loads the three additional motion packs, connects their moments, disables procedural posing/jiggle on the active actor during those clips and adds review buttons. Also fixes the invisible boot overlay intercepting selection clicks.
- `motions-selection/suki.json`, `mxshy.json`, `ang3l.json`: serialized Three.js clips, added separately from the existing motion library.
- `motions-selection/provenance.json`: source/model hashes and serialized-motion comparison results.
- Main checkout: `scripts/bake-welcome-selection.mjs` uses the existing FBX loader, Three.js GLTFLoader and companion retargeter; no dependencies added. It verifies both joint directions and the scaled source hip trajectory.

For historical bake research only, the command below rebuilds the original supplied packs and restores a historical Ang3l pack. It does not reproduce the approved baseline. Use the locked ZIP/manifest above for the approved handoff; do not run this command over the locked source:

```sh
node scripts/bake-welcome-selection.mjs \
  /Users/lucaorion/Orion_Terminal-worktrees/logs/welcome-prototype \
  /Users/lucaorion/Downloads
```

| Source | SHA-256 | Clip / duration | Joint directions compared |
| --- | --- | --- | --- |
| Great Sword Slash.fbx | `b9614adf04b3ac24f495b7d49752efcaab30709024069733521a8c9bc19fe938` | GreatSwordSlash / 1.800 s | 51 joints × 55 frames; max error 0.000627° |
| Standing 2H Cast Spell 01.fbx | `e871fd67b3400a6b56082c3e181e3cb24f6539cd31a1a8c7e0b2de6404f09a7b` | CastSpell / 2.167 s | 52 joints × 67 frames; max error 0.000063° |
| jump_start_jump_loop_ninjajump_land_composite_mirrored_fit_anim_only.glb | `1fa4effbafc1264513e44e405680a1447b4bbd0697592ad1ecc218c911071ee2` | JumpComposite / 5.100 s | 41 joints × 154 frames; max error 0.000089° |

Pass an optional companion ID (`ang3l`, `suki` or `mxshy`) as the final argument to rebuild only that pack and preserve the others.

The comparison reparses the emitted clips and samples every 1/30 s against the original source world joint directions and scaled hip positions. Downloads are unchanged. This validates retarget fidelity, not subjective choreography/contact approval.

## Verification and remaining work

Syntax checks pass for the new module, baker, welcome inline script and checklist inline script. Browser checks cover Suki and Mxshy through the desktop, repeated playback, removal of the sword and clearing the active procedural-pose suppression flags, with no captured runtime errors. Rosie still plays MagicArea and reaches the desktop. Both reduced-motion paths reach the desktop without enabling the effects canvas or selection-driven animation. Visually inspected sword windup/impact/split, giant mushroom/impact/desktop reveal, and the actual native browser window showing the review controls.

Evidence and original HTML/checklist backups: `~/Library/Caches/orion-studio-completion/selection-fx-20261111/`. The original HTML launch checklist now marks these two entrances **ready for review**, preserving all embedded art/fonts/icons and its 53 task IDs.

These are standalone preview changes, not integrated welcome runtime. This room still uses its older `models-v2` rigs, EMP motion library, WeightShift rest and old cards. The accepted Studio Dev model/Happy/card library is separate; the new packs must be retargeted to those rigs during welcome integration. Do not replace the model files blindly. All five individual entrances are now approved and locked. Finish the remaining welcome polish and complete-flow approval before app integration/native acceptance. No broad application build or suite was repeated for this standalone change. All work remains uncommitted; no release or installed-app replacement.
