# Companion Mixamo motion

## Current owner-selected set — 2026-11-11

**Studio Dev uses the five newly attached FBXs on all five characters: 25 retargeted clips.** This replaces the previous 74-clip active library. The original files in Downloads are read-only; their exact filenames and SHA-256 hashes are registered in `scripts/companion-motion-selection.json`. Source remains uncommitted on `validation/alpha-2026-09-14`; the installed release has not been replaced.

| Animation | Full duration | Use |
| --- | --- | --- |
| Dwarf Idle | 7.0 s | Alternate motion available in the reviewer |
| Bored | 10.67 s | Idle variation and unavailable/error response |
| Bashful | 11.0 s | Greeting, shy response and idle variation |
| Happy | 10.0 s | Default idle, repeating continuously; return from reactions |
| Talking | 5.93 s | Speaking loop and explanatory gestures |

At the owner's follow-up request, Happy is now the default idle on all five companions and repeats indefinitely. Talking loops while the companion is in the speaking state, crossfades back to Happy afterward, and uses a separate action from one-shot Talking gestures. Queued reactions still complete before returning to the current base loop. Reduced motion freezes Happy's starting pose. The native reviewer exposes all five clips with complete playback, Replay and completion-driven Auto; exiting the reviewer restores the repeating Happy idle. The synchronized source review opens on Happy.

The FBXs include Rosie geometry and embedded textures. The offline importer reads their transforms and skin structure without decoding those image pixels; the shipped characters retain their existing geometry/materials/textures. Unmapped secondary bones keep their local rest rotations: a previous empty-name lookup could incorrectly map those bones to an unnamed source scene root, and is now fixed. Existing bounded runtime follow-through and warm, dimmed lighting remain.

Serialized source comparison passes for **25 clips, 6,725 frames and 333,560 mapped joint samples**, with maximum bone-direction error 0.00043 degrees and scaled hip error below 3e-8 model units. Meshes, skins, node rest transforms, materials and textures match the prior models. Total assets are 18,494,516 bytes; every model is below 5 MB. Forty focused tests pass, including speaking loops/reaction return, source registry identity, all actual assets and reduced motion. Browser inspection covers all five motions on Jester plus representative motions on the other four characters. The owner accepted the current companion models and animation work on November 11, including the repeating Happy idle and Jester’s animated card. Sustained native battery/thermal and macOS Reduce Motion acceptance remain separate release gates; the separate welcome entrances are still unfinished.

The frontend production build, including TypeScript, and diff check also pass. Existing dependency/chunk warnings remain. Native Dev was stepped through all five new named clips; its expanded reviewer stays open for owner testing.

Reproduce with the attached files in `SOURCE_DIR`:

```sh
node scripts/retarget-companions.mjs MODEL_INPUT_DIR SOURCE_DIR OUTPUT_DIR --selection scripts/companion-motion-selection.json
node scripts/validate-companion-motions.mjs MODEL_INPUT_DIR OUTPUT_DIR SOURCE_DIR
```

Previous models, manifests and source reference are backed up at `~/Library/Caches/orion-studio-completion/before-owner-motions-20261111/`; validated candidates are in `owner-motion-candidates-20261111/`. `public/characters/motion-provenance.json` and `motion-validation.json` describe the current set. Review screenshots are `owner-motion-*.png` in the completion cache.

## Previous full-body correction — 2026-11-10

Before the November 11 selection, Studio Dev used 74 full-body retargets of the original archive's Mixamo FBXs. The following records that earlier correction and the shared playback improvements.

## Why the earlier motions were wrong

The supplied `*_Mixamo_Animations.glb` files were already altered before integration. Their `APP_README.txt`, `EDITABLE_README.txt` and the shared starter pack explicitly describe standing upper-body adaptations with planted lower bodies and fitted shoulders/elbows/wrists. The prior preservation checks established that those delivered GLBs were preserved; they did **not** establish fidelity to the original Mixamo choreography. That distinction was missed during integration.

Unchanged source FBXs are included in `Orion_Animation_App_Starter_and_Mixamo_Sources.zip`, under `Original_Mixamo_Sources/`. The pack's `source_provenance.json` records their official Mixamo selections and hashes. Every used source is checked against that registry before retargeting. The owner's Downloads files remain untouched.

## Replacement

- Retains all five models, their existing clip names and per-character availability, with neutral idle still the default. Durations now match the original FBXs, including their original final keys.
- Transfers full-body bone directions in world space, converts bone roll between rigs, and scales hip translation by rest hip height. Spine chains with different joint counts are handled through world-space orientation. The rigs all use local +Y along their bones.
- Preserves hip/leg motion and full arm gestures. No planted-leg pass, motion attenuation, shoulder fitting or endpoint closure is applied. Model proportions still affect the resulting hand/foot positions.
- Replaces the fitted animation tracks. Old baked secondary tracks are not overlaid on different body motion. A separate runtime follow-through pass now animates only the delivered secondary bones (see the fluidity follow-up below). Angel's rigid wings retain their delivered master-local attachment policy.
- Keeps mesh/index/attribute data, inverse bind matrices, node rest transforms, textures and material JSON unchanged. Total model size increases from 16,785,904 to 20,715,676 bytes; each model remains below 5 MB.

`public/characters/manifest.json` contains current hashes, sizes and clip durations. `motion-provenance.json` records each source hash, target mapping and translation scale. `motion-validation.json` contains the independent serialized-output comparison.

## Validation

All 74 clips were checked at 30 fps plus their exact endpoints: **11,327 frames and 560,224 joint samples**. Serialized target bone +Y directions match their original FBX counterparts within 0.00045 degrees. Maximum hip-position error is below 3e-8 model units after the documented scaling. This checks motion transfer, not pixel-identical appearance or collision-free skin deformation.

All 28 focused asset/playback tests pass, including a regression check that each character's weight-shift motion actually moves the thighs and hips. TypeScript and the production frontend build pass. No Rust changes or native rebuild were needed. All five characters were visually checked against the synchronized source skeleton; native Dev was also inspected with Jester's new neutral idle.

## Review and reproduction

Open `http://localhost:1420/previews/motion-review.html` while Vite runs. The development-only page plays the original source skeleton and current character together, with character/clip selection, pause, 0.5× speed, scrubbing and orbit controls. Its reference GLB is a development asset, not a production public asset.

To reproduce, extract the original FBX folder and place the delivered `source_provenance.json` beside those FBXs. Run against a copy of the packaged models, then validate before installing the output:

```sh
node scripts/retarget-companions.mjs MODEL_INPUT_DIR ORIGINAL_FBX_DIR OUTPUT_DIR
node scripts/validate-companion-motions.mjs MODEL_INPUT_DIR OUTPUT_DIR ORIGINAL_FBX_DIR
```

The earlier `optimize:characters` pipeline creates the initial model assets with the delivered fitted animations; run this retarget step afterward. Keep the two verification stages distinct.

Previous Dev assets are backed up at `~/Library/Caches/orion-studio-completion/before-fullbody-retarget-20261110/`. Candidate outputs and validation evidence are archived in `fullbody-candidates-20261110/`; browser images are `mixamo-fullbody-*.png` in the parent completion cache.

Owner review of the original choreography and model-specific fit remains open. In particular, full-body motion exposes proportions, garment intersections and the rigid-wing attachment that the old planted adaptations concealed. Native performance and OS reduced-motion acceptance remain existing alpha gates.

## Fluidity follow-up — owner comparison with EMP

The owner's second review identified a separate playback problem. The desktop companion used timer-driven demand rendering at a nominal 30 fps, unlike the [EMP website](https://emp.orionterminal.app/), which renders on animation frames and adds live follow-through. Four five-second native WKWebView samples measured 27.7–27.8 fps with 50–51 ms 95th-percentile frame intervals. After replacing the timer with visible-only, display-synchronized rendering, native samples measured 58.9–60.1 fps with 18 ms 95th-percentile intervals. These are short Dev playback measurements, not a battery/thermal acceptance run.

`CompanionSecondaryMotion` now adds bounded, translation-only follow-through to existing hat, hair, soft-body and garment attachment bones. Jester's frequencies, damping and travel caps come from EMP's live reference implementation; the other supplied rigs use the matching existing groups. Humanoid joint rotations and the serialized animation assets are unchanged. Simulation runs in model space so display scale does not change deformation, uses 240 Hz substeps, and resets across suspension, character changes, reduced motion and preview changes. Custom uploads retain their behavior. Hidden/dismissed canvases remain parked; reduced motion remains static.

The native gesture reviewer plays the full selected clip once and holds its endpoint, with an explicit Replay button and playing/complete status. Auto now advances 600 ms after the actual mixer completion event rather than truncating each preview at 3.5 seconds. The live native 16.6-second weight-shift preview stayed selected past the old cutoff, then Auto advanced through subsequent complete performances. The source comparison page uses the same follow-through while playing and restores it when paused for pose inspection.

Validation: 39 tests across the actual companion assets, animator, secondary simulation, tester and companion visibility/drag behavior pass. Tests cover full-length one-shot previews, replay, completion-driven Auto, bounded settling at 30/60/120 Hz, unchanged humanoid pose, display-scale independence and suspension resets. TypeScript and final frontend production build pass. Temporary local-only native instrumentation and its collector were removed; the captured samples remain at `~/Library/Caches/orion-studio-completion/native-motion-fluidity-20261110.jsonl`. The installed release is unchanged. Owner visual acceptance remains open.

Mixamo was opened directly, but the browser reached Adobe sign-in. No new Mixamo download was made, and no source replacement is claimed for this follow-up. The observed frame pacing and omitted follow-through could be corrected with the existing source files. A specific clip whose choreography or contact remains wrong can still require a different source selection or a proportion-specific retarget adjustment.
