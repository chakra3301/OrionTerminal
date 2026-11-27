# Glyph Dither calibration

Implemented locally on November 15, 2026, on `validation/alpha-2026-09-14`; uncommitted. Continues the [FX fidelity foundation](fx-fidelity-foundation.md). Glyph remains **partial**, with reference output acceptance open.

## November 24 Eyes and Blue Noiseish

Version 8 starts the Eyes rotation earlier and gives the midtones wider strokes. Blue Noiseish fills the same set of cells in increasing density order, so crossing a brightness threshold keeps existing marks in place. In the captured grayscale ramp crop, Eyes mean luma difference moved from 22.69 to 21.87 on a 0–255 scale. Blue Noiseish remained near 32.6. Classic and Diagonals produced identical v7 and v8 pixels. Saved versions continue to render. [Preset comparison](../../../output/orion-alpha/fx-builder/reference-revision/fx-refinement-comparison.png)

## November 19 preset refinement

Version 7 rotates the Eyes stripes through the brightness range, adds staggered Blue Noiseish perforations, and refines Diagonals spacing and phase. Existing layers keep their stored rendering versions. On the same calibration ramp, mean absolute luma error on a 0–255 scale moved from 49.85 to 20.54 for Eyes, 43.91 to 32.51 for Blue Noiseish, and 36.63 to 29.04 for Diagonals. Classic produced the same pixels as version 6. Chromium rendered all 21 presets, and the fixture verified phase changes, axis locks, motion, momentum, pause, and settling. Sprite texture and density still differ in some presets. [Comparison](../../../output/orion-alpha/xdesign-closeout/glyph-comparison.png)

## November 18 preset and pointer verification

Version 6 refines Squares, CRT, Stars, Vertical Lines, Organic, Tilt and Zigzag. Both Jitter presets now step across four positions as brightness increases. The sprite renderer keeps the frame order and Phase behavior verified in version 5. Saved versions 1–5 remain available.

The signed-in reference's glyph grid followed small pointer movements by about one rendered pixel per rendered pointer pixel along each axis. The Orion fixture verified that tracks honor each axis lock, respond to motion, settle and hold while paused. Chromium exercised all 21 presets and matched a Jitter export to the editor pixel for pixel. Remaining preset texture and density differences are visible in the [readiness comparisons](fx-reference-revision.md#november-18-readiness-pass).

## November 18 sprite calibration

Glyph Dither version 5 packs uploaded sprite sheets by row and keeps frame edges separate during sampling. With Sprite columns at 0, it infers columns from the sheet's aspect ratio and row count. Set columns explicitly for non-square frames. Phase advances the selected sprite by whole frames and wraps at 100%. Saved versions 1–4 retain their image sampling, and stock glyphs retain the version 4 appearance.

The same four-frame sprite produced matching step boundaries in 20 settings in Orion and Unicorn. On this fixture, integer Phase values 0–12 and 88–100 select the base frame, 13–37 advance one, 38–62 advance two, and 63–87 advance three. At Phase 10%, mean channel error on the 0–255 scale fell from 24.39 to 3.90. The frame boundaries match, while tile pixels and pointer motion still differ. Desktop and grouped phone sprite exports matched the Orion editor. See `fx-live-glyph-sprites.jpg` and `fx-live-verification.json` in the reference revision folder.

## November 17 renderer verification

Version 4 counts columns across the scene width, preserves its logical grid inside cropped groups, wraps Phase at 100%, and applies ink and paper alpha. Geometric updates include stepped Diagonals, reversed Tilt and Zigzag directions, and perforated Blue Noiseish highlights. Custom ramps keep multi-codepoint characters together. A preset or sprite change keeps the pointer controls and shares one Undo with its dependent updates. Saved versions 1–3 retain their rendering.

Chromium rendered all 21 presets and checked axis lock, momentum, pause and settling. Eight controlled 480 × 300 HTML exports matched the editor exactly, including versions 1–4, a custom color sprite, a different sprite at a 280 px preview width, RGBA ink/paper, and a custom character ramp. On the reference strip, Tilt error fell from 39.55 to 20.84, Diagonals from 49.03 to 39.60, and Zigzag from 51.09 to 14.56. Classic's default artwork remains at 5.09. Some presets still differ in texture and coverage. The reference editor redirected to sign-in during this check, so exact reference pointer and sprite matching remain in review. See `fx-finish-comparison.jpg` and `fx-finish-verification.json` in the evidence directory.

## Earlier November 17 refinement

New Glyph Dither layers use renderer version 3. The grid is centered on the scene. Gamma uses a measured exposure response, and the stock Classic preset uses a filled tile with a cutout glyph for high luminance. Track mouse, Momentum, Spring and axis filters use the shared pointer runtime. Saved versions 1 and 2 retain their renderers. The editable ramp, sprite sheet and geometry presets remain available.

On the same Orion artwork, mean absolute RGB channel error against the reference decreased from 8.15 to 5.09 on the 0–255 scale. On the calibration ramp it decreased from 29.66 to 21.35. WebGL2 rendered the gamma endpoints, phase and shifted pointer samples without errors. The editor and exported HTML produced identical pixels in fixed 480 × 300 scenes with renderers 2 and 3. Sprite shapes, exact phase/color response and matched motion still differ or await synchronized evidence. See `~/output/orion-alpha/fx-builder/reference-revision/fx-closeout-comparison.jpg` and `fx-closeout-metrics.json` in the same folder.

## Reference experiment

Used the existing disposable Unicorn scratch project through the signed-in browser. Uploaded an independently authored 1440×900 SVG containing grayscale and color gradients and three circles. Compared scale endpoints and intermediate values, gamma extremes, phase, and geometric presets on that input. The scratch composition autosaves; no owner composition was edited. No proprietary sprite files, source code or shaders were copied into Orion.

The reference's Scale runs from larger cells to smaller cells. At 38.4% canvas zoom, observed pitches were approximately 19.2, 14.88, 10.56, 6.24 and 1.92 CSS pixels at Scale 0, 25, 50, 75 and 100. Those correspond to **50, 38.75, 27.5, 16.25 and 5 scene pixels**. The former Orion exponential progression ran in the opposite direction. Geometric reference presets use sprite artwork rather than alternate fonts. Gamma behaves more like exposure than the prior contrast exponent; its precise curve is still subject to comparison.

## Implementation

- All **21 preset choices** are available. Existing numeric preset identities remain stable; nine new choices are appended. Custom, Classic, Characters and Unicode use font ramps. The other 17 use independently drawn geometric/text/sprite artwork, including Organic, Tilt, both Jitters, Waffle, Porthole, Zigzag, Eyes and Blue Noiseish. Redacted mixes characters and barred strips. Custom sheets retain their color and editable row/column layout.
- New layers use a 64-step atlas and scene-pixel spacing, so changing render DPI does not change the logical glyph grid. New gamma uses an exposure-style response. The visible inspector previews eight samples from the **actual renderer atlas**; it responds to preset/source changes. Character/font fields appear for character presets. Selecting a preset clears an existing custom sprite in the same undo action.
- Hidden `renderVersion` separates old and new output. Imported scenes without it retain version 1, the prior 16-step atlas, spacing, gamma and paper default. Newly added effects and explicitly selected new presets use version 2. JSON save/reopen retains the choice. No silent visual migration is applied to old documents.
- The compositor and standalone HTML player both supply logical scene resolution. Source isolation, transparency, blend/mask behavior and the existing global stack remain in place. The inspector preview uses existing theme tokens and a checkerboard artwork surface. A flex-shrink issue found during review was corrected.

The authored presets are not exact copies of the reference sprites. Grid placement/edge sampling, phase, precise gamma/color response, sprite calibration and richer pointer/Events behavior remain open. Control and preset counts alone do not close Glyph parity. Group hierarchy, canvas multi-selection/snapping, typed Events, breakpoint overrides, shared values and effect batches A–E remain separate approved work.

## Validation

- **35 focused tests across four files pass**: Glyph calibration, source rasterization, composition and model. They cover spacing endpoints/clamps, preset identities, atlas shader selection, explicit legacy backfill and old/new JSON round trips. TypeScript passes. Existing jsdom canvas warnings remain. Logs: `/tmp/orion-fx-glyph-tests.log`, `/tmp/orion-fx-glyph-final-typecheck.log`.
- Actual Chromium WebGL2 renders all 21 presets with **zero GPU errors**. The calibration image produces 20 distinct outputs because Custom and Classic share the default character ramp. Atlas alpha checks confirm nonempty density variants for all 17 sprite presets.
- At DPI 0.5, 1 and 2, measured glyph centers follow the 27.5 scene-pixel pitch within one output pixel. A version-1 scene compared with the pre-turn shader has **maximum/mean channel difference 0/0**. Static version-2 Porthole standalone HTML and editor output also have **0/0** difference at 440×220 and DPR 1. These are controlled fixtures, not universal export or reference-equivalence claims.
- Browser review imports the authored study through the actual JSON picker, switches geometric/character presets, confirms conditional fields and undo, and reviews light/dark. The inspector preview remains visible at 186px panel width; fields have matching client/scroll width (174px), with no horizontal overflow.
- Native WebKit review uses only `/tmp/Orion FX Fidelity QA.app`. Imported the modern study through the native file picker, reviewed the 21-choice menu and actual Organic/Porthole output, saved Porthole with Scale 74 through production `saveFxDoc`, changed Scale to 40, then reopened through `loadFxDoc`: Porthole and Scale 74 returned. The original Welcome QA/EMP app remains untouched. No native rebuild was necessary for this frontend-only continuation; no sustained performance claim is made.

## Evidence / continue here

Artifacts: `/Users/lucaorion/output/orion-alpha/fx-builder/glyph-calibration/` contains the authored `input.svg`, controlled reference captures, all 21 Orion renders, `checks.js`, `metrics.json`, and final inspector captures. `reference-canvas25.png` and `reference-canvas50.png` are unusable WebGL buffer reads; early preset screenshots may predate sprite load and are not acceptance evidence. Use the explicitly loaded Square/Circle/Organic captures and `eyes-confirm.png` / `redacted-confirm.png` for those comparisons. The calibrated review document is `/Users/lucaorion/output/orion-alpha/fx-builder/glyph-calibrated-study.json`.

Next: finish phase/placement/color and pointer behavior on controlled fixtures. Groups/local transforms and canvas editing now have a separate [November 16 implementation and review report](fx-composition.md). Keep the catalogue partial until accepted output comparisons exist. Pre-edit backup: `~/Library/Caches/orion-studio-completion/fx-glyph-calibration-20261115/`.
