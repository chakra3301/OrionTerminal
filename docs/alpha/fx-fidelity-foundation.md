# FX fidelity foundation

Implemented locally on November 15, 2026, on `validation/alpha-2026-09-14`. Changes are uncommitted. This is the first implementation slice of the [approved expanded scope](fx-unicorn-scope.md); full Unicorn equivalence remains open. The subsequent [Glyph calibration report](fx-glyph-calibration.md) records the 21-preset and matched-input continuation.

## Delivered editing behavior

- **Apply to** targets a source or generator independently of its siblings. Adding an effect while an object or its attached effect is selected attaches it to that object. Choosing **Stack below** retains the original global behavior. The layer list indents attached effects; parent duplication/removal includes its attached effects in one undo action. Invalid/cyclic targets are rejected or repaired on import.
- Isolated passes preserve source alpha. Parent opacity, blend and mask apply once after its effects; attached effects also support their own opacity/blend/mask. Normal and inverted source masks are available. Two scratch render targets are reused across isolated objects and released on resize/dispose.
- All four source types gain independent X/Y scale, horizontal/vertical flip and X/Y origin. Existing position, rotation and dimensions remain. Gizmo bounds, hit testing, resizing and artboard alignment account for rotation, origins and scales. Source transform keys/bindings now affect live raster/video rendering.
- Inspector specifications support conditional sections, units and boolean switches. Copy/Paste settings works between instances of the same layer type; Reset restores that layer's parameter defaults and removes its keys/bindings while retaining its target relationship. Parameter batches undo together.
- Scene JSON carries targets, inverted masks and new controls. HTML playback mirrors isolated composition. Animated source transforms map a baked raster through the current affine transform. A negative startup frame delta is clamped so exported animation cannot jump to the end of its loop on its first frame.
- Saved Glyph scenes without the new preset field retain the original defaults, ramp, column setting and color response. Existing global-stack rendering remains available.

This foundation originally delivered one-level object targeting. The [November 16 composition continuation](fx-composition.md) adds nested groups, group effects/clipping, multi-selection, snapping, aspect-lock modifiers and align/distribute. Typed Events, breakpoint overrides and shared variables remain open.

## Glyph Dither control mapping

Inspected a disposable Unicorn project through the signed-in browser, rather than changing an existing owner composition. This created a scratch cloud project. No paid generation or source/shader recovery was performed. Evidence: `/Users/lucaorion/output/orion-alpha/fx-builder/parity-scope/glyph-dither-controls.txt`.

| Observed reference control | Current Orion behavior | Remaining fidelity work |
| --- | --- | --- |
| Sprite input | Tiled image atlas with editable column/row count | Compare sprite sizing, sampling and source replacement behavior |
| Preset / characters | 21 authored character/geometric/sprite choices, editable custom characters and font | Exact sprite artwork and output comparison remain open; see the calibration report |
| Scale 50%, Gamma 50%, Phase 0%, Mix 100% | Separate shader controls with those defaults, range 0–100%; Mix zero restores original source | Match exact response curves and output on identical inputs; these are independently authored implementations |
| Texture / Monochrome / Sprite | Sampled source color, editable ink, or atlas color | Match reference color/sampling behavior |
| Background / invert | Paper or transparent glyph gaps; reverse luminance ordering | Match edge, gamma and coverage behavior against the reference |
| Position and alignment | Glyph-grid offset X/Y; source objects have artboard alignment controls | Glyph-specific alignment and reference position semantics remain open |
| Blend | Existing nine blends; per-object isolation | Compare layered output and edge cases |
| Track mouse, momentum, spring, axes and Events | Existing numeric input bindings and keys remain | Richer reference interaction/event model remains open |

The 21 observed reference presets are Custom, Characters, Classic, Unicode, Redacted, Squares, Circles, CRT, Organic, Tilt, Stars, Vertical Lines, Horizontal Lines, Vertical Jitter, Horizontal Jitter, Waffle, Porthole, Zigzag, Eyes, Blue Noiseish and Diagonals. All 21 now have independently authored Orion choices. The calibration continuation corrects new-layer scale direction and logical spacing, adds a 64-step atlas and preserves earlier output versions. Matching names is not sufficient to close this work.

## Validation

- **133 tests in 17 FX files pass**, followed by **42 targeted composition/store tests** after adding one more duplication case (134 distinct FX cases total). New cases cover interleaved sibling targets, invalid targets, duplicate/delete/undo, settings reset/undo, legacy defaults, source transform bounds, JSON round trips, boolean tool controls and atomic parameter batches. A duplicated effect's self-source mask now follows the copied object and its motion arrays are independent. Logs: `/tmp/orion-fx-fidelity-final-tests.log`, `/tmp/orion-fx-fidelity-duplicate-tests.log`. Existing jsdom canvas warnings remain in raster tests.
- Final TypeScript check passes. The frontend production build passes with existing vendor/chunk warnings. An isolated native debug build also passes with existing Rust warnings. Logs: `/tmp/orion-fx-fidelity-final-typecheck.log`, `/tmp/orion-fx-fidelity-build.log`, `/tmp/orion-fx-fidelity-webkit.log`.
- All 62 registry shader types compile in real Chromium WebGL2. This is a regression check, not catalogue acceptance.
- GPU fixture: a shape receives Glyph Dither while a sibling stays pixel-identical. Mix zero restores the original exactly. Normal/inverted masks match the expected processed/unprocessed fixtures. Static standalone HTML matches editor pixels exactly at 256×128; GPU errors are zero. Script/result: `/Users/lucaorion/output/orion-alpha/fx-builder/fidelity-checks{.js,-result.json}`.
- Animated source export at 0.25 seconds follows the authored translation/rotation/origin/scales, with mean channel error 0.102/255 versus rerasterizing in the editor. Maximum edge error is 104/255 across 731 channels because HTML resamples a baked raster. This is not pixel-identical animation export.
- Native WebKit review used `/tmp/Orion FX Fidelity QA.app` with its own identifier/profile and the live development fixture. Verified the effect library, targeted Glyph rendering, direct gamma entry, background transparency, Reset and Copy/Paste restoring settings. The saved four-layer Glyph study was imported through the native file picker, saved with the real `saveFxDoc` project-storage path, then reopened with `loadFxDoc` after terminating/relaunching only the dedicated QA process. Target, transparent background, independent scales, rotation and noncentral origin survived. The original Welcome QA app with the active EMP session was left running and untouched. The development-only fixture avoids installing Tauri mocks over native read-only internals and exposes explicit native storage review buttons.
- Browser review verifies actual JSON file import, light/dark appearance, and a 185px inspector with no horizontal overflow. Settings buttons remain on one line. Captures: `/Users/lucaorion/output/orion-alpha/fx-builder/fidelity-{dark,light,narrow,checklist}.png`. The original checklist retains its 54 existing task identities, adds six fidelity tasks, and leaves broader equivalence open.

Browser JSON import and the native project-storage restart verify the new scene serialization path. The fixture invokes the production FX persistence functions directly; it does not repeat the whole Studio project-tab workflow covered by the earlier workbench review. Existing video exports still freeze to stills. Animated source masks, non-transform source edits such as text/shape changes, and baked-raster quality at large output scales require further export work. Sustained performance/thermal acceptance is open; no new 60-fps claim is made.

## Continue here

1. Continue the matched-input Glyph calibration: exact phase, placement, sprite/color response and richer pointer behavior remain open after the 21-preset and scale-spacing upgrade. Keep the catalogue entry partial until both controls and output are comparable.
2. Extend the same composition foundation to group hierarchy/local transforms, canvas multi-selection/snapping and clipping. Then deliver typed Events/event bars, breakpoints and shared values.
3. Continue effect batches A–E. Temporal/simulation entries need persistent history/simulation scheduling; related stateless shaders cannot substitute for them.

Main boundaries: `fxComposition.ts`, `compositor.ts`, `fxModel.ts`, `fxSourceTransform.ts`, `fxGizmo.ts`, `fxRaster.ts`, `fxVideo.ts`, `fxRegistry.ts`, `fxGlyph.ts`, `FxEditor.tsx`, `FxCanvasOverlay.tsx`, `fxStore.ts`, `fxExport.ts` and `fxAssist.ts` under `src/apps/xdesign/fx/`. No dependencies were added and the raw WebGL2 architecture is retained. Pre-turn backups: `~/Library/Caches/orion-studio-completion/fx-fidelity-20261115/`.
