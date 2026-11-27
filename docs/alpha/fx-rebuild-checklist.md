# FX rebuild completion checklist

**November 18 readiness pass.** FX Builder is ready in the local Studio build. The pass covers Video Sequence timing and per-mode controls, Cloth Physics motion and Liquid Glass, Glyph Dither presets, undo, and responsive export. The two reference fidelity items stay in Review for the outstanding visual comparisons. See [verification and remaining differences](fx-reference-revision.md#november-18-readiness-pass).

**Approved integration — November 16:** the latest revision is integrated into Studio's normal XDesign FX workflow. Featured includes Nebula 3 and Recursive Grid; new starters honor effect blend defaults. Seven focused tests, typecheck/build and native create/edit/save/reopen checks pass. The original launch checklist marks the builder implementation Done; catalogue fidelity remains Active.

**November 16 reference revision:** 74 mapped effects revised; 89 default reference captures and a side-by-side viewer are available. Nebula 2/3 are separate additions; Feedback and both Dither renderers are preserved. Current registry: 125 types / 124 renderable. **Visual matching remains open.** See [the revision report and current evidence](fx-reference-revision.md). Earlier validation counts below describe the preceding rebuild.

**November 17 editor closeout.** Composition and responsive editing are verified in the rebuilt macOS QA app. FX Assist built an editable scene, rendered desktop and 420 px preview images, and adjusted contrast from those images. Recursive Grid version 4 restores fine bright details. Both the current and previous grid versions matched their own controlled desktop and HTML export renders. Exact Glyph Dither and catalogue fidelity remain open. See [the macOS verification](xdesign-infinity.md#macos-verification) and [the Recursive Grid results](fx-reference-revision.md).

**November 17 FX Assist closeout.** Project and Infinity-board conversations restore on reopen. A connected model authored a reusable two-pass effect in macOS and resumed the discussion after restart. Chromium verified one-step Undo and identical output when reusing the library effect in a fresh scene. [Verification and limits](ai-orchestration-review.md#validation-and-limits).

**November 18 live reference check.** Calibrated custom Glyph Phase and the Cloth Physics default. Tested five reference Video Sequence modes with an authored MP4. The viewer now covers 91 entries. Two fidelity items remain in Review. [Comparisons and verification](fx-reference-revision.md#what-changed).

Owner directive, November 16, 2026: list the remaining work and implement it without routine approval stops. The expanded editor and independent catalogue are now implemented locally. **Reference fidelity acceptance remains open.** [Delivery, validation and limits](fx-full-rebuild.md) · [original scope](fx-unicorn-scope.md).

No commits, push, release or installed-app replacement are authorized. Existing scenes and the launch HTML's task IDs, checks and notes must survive. A checked implementation item does not claim identical Unicorn output.

## Implemented and verified locally

- [x] Typed properties: alpha colors, vectors, gradients, conditional controls, source inputs, resets and copy/paste; direct decimal editing and scrolling inspector.
- [x] Typed Events: time, Appear, Hover, Scroll, Mouse X/Y and Click; multi-channel replace/add, interruption, reversal and smoothing.
- [x] Event timeline: delays/durations, loops, reverse, multi-selection, move/trim/scale, copy/paste, 34 easing choices and time/scroll rulers.
- [x] Responsive values: breakpoint transforms, effects, visibility, events and shared overrides; inheritance and reset.
- [x] Shared customization: seven typed named values, links and scene variations; shared editor/export evaluation order.
- [x] Source editing: crop/fit, text/fonts, SVG and procedural shape depth; transforms preserved through editing.
- [x] Composition: nested isolation, off-artboard geometry, masks/clipping, shared transforms, accurate runtime placement and multi-object canvas tools.
- [x] Independent effect batches A–C: common, spatial/material, distortion and finishing renderers; 93 reference entries mapped to working implementations.
- [x] Batch D implementation: persistent feedback/trails, fixed-step water/particles/cloth, blob/path state, motion blur and six video sequence modes.
- [x] Batch E implementation: auxiliary SVG/sprite/SDF sources, typed custom controls, reusable library and up to eight custom passes with resolution/vertex/history settings.
- [x] Persistence and supported exports: typed/responsive/hierarchy round-trips, real native storage review, packaged media/fonts and controlled editor/HTML comparisons.
- [x] Runtime guards: hidden-work pause, initial native paint, context recovery, finite structure and bounded render/simulation/history resources.
- [x] Effect library thumbnails: all 123 types and 12 starters render actual compositor output, including authored Orion image/SVG artwork, real video inputs and warmed temporal/simulation previews. Progressive session cache, live hover, visibility/reduced-motion pause and cleanup; normal document defaults preserved.
- [x] Local verification: 197 focused tests, frontend typecheck/build, ten tool schemas, 123 shader compile/link checks, 122 rendered catalogue fixtures, parameter behavior, actual H.264 and dark/light/narrow UI checks.
- [x] Handoff and original launch HTML updated while preserving all 60 task IDs and personal checks/notes.

## Reference revision delivered

- [x] Default calibration captures for 89 reference entries and 95 current visual fixtures; comparison viewer with live editor links.
- [x] Revised 74 mapped effects, separate original Astro Nebula 2 and new volume Nebula 3, versioned scene compatibility and protected Feedback/Dither outputs.
- [x] Current checks: 204 FX tests, frontend build, 125 shader checks and five exact controlled editor/HTML fixtures.
- [x] Integrate the approved revision into Studio, verify Featured previews/insertion and new starter blends, and save/reopen a native FX project.
- [x] Recalibrate Glyph Dither and Gradient Map defaults, preserve saved render versions and verify their fixed editor/HTML export fixtures.
- [x] Verify current Glyph presets, sprite placement/color, Undo, pointer physics and grouped phone export. Calibrate Retro Screen and verify its five HTML playback styles.
- [x] Exercise all 124 renderable types in Chromium and macOS WebKit and confirm repeated paused frames are stable. Chromium also covers a narrow layered scene for each entry.
- [x] Match the four-frame Glyph sprite Phase steps across 20 settings, capture Cloth Physics and Video Sequence live, and verify the versioned sprite and Cloth export fixtures.
- [x] Exercise all six Video Sequence modes in the editor, verify separate Undo steps and a 390 px override, and compare live preview, PNG and standalone HTML from the same H.264 file in Chromium and macOS WebKit.
- [x] Verify the new Cloth surfaces and Glyph Dither artwork in the compositor and HTML player, including existing sprite versions and a grouped phone override.
- [ ] Full matched visual acceptance, including remaining visible differences in the viewer.

## Acceptance work still open

- [ ] Reference inventory beyond default inspectors: conditional modes, exact ranges/units/defaults and all dependent control states.
- [ ] Batch A matched-output acceptance, including Glyph procedural preset artwork, placement, color and pointer response.
- [ ] Batches B/C matched default, extreme, animated and layered output acceptance.
- [ ] Batch D matched temporal/simulation behavior, including Cloth folds and Liquid Glass, Video Sequence conditional controls, playback history and device/codec coverage.
- [ ] Batch E reference source/material/customization comparison; reference Replicate behavior is account locked.
- [ ] Demanding whole-editor frame-time/thermal measurement on the owner's hardware and review of conservative effect extents.
- [ ] Owner acceptance of the completed workflow and effect comparisons.

All 1,156 captured control rows have explicit mappings/dispositions in [the catalogue](fx-unicorn-catalogue.json). Label or semantic correspondence is not behavioral equivalence. Source and HTML backups: `~/Library/Caches/orion-studio-completion/fx-full-rebuild-20261116/`.
