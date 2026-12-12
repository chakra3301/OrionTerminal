# FX builder workbench

**FX AI — November 17:** Assist now has 26 tools covering the rebuilt editor, typed controls, composition, Events, shared variables, breakpoints and variations. It can render a shader candidate as a PNG before committing it, with one Undo step and stale-preview/cancel protection. Native image transport, editor tests and frontend build pass; full native model acceptance remains open after a temporary CLI harness configuration error. [AI delivery, how to try it and Rosie roadmap](ai-orchestration-review.md). A native rebuild/restart is required for the new embedded tools; the installed owner app is unchanged.

**Layer dragging — November 17:** drag a layer's dotted handle or its row to reorder above/below another layer. A thin active-theme line marks the destination, long lists scroll at their edges, Escape cancels, and each completed move is one Undo step. Handles also support ↑/↓; Option-drop into a group remains available. Typecheck, 55 focused store/hierarchy tests and actual pointer, keyboard, cancellation, group, scrolling and light/dark browser checks pass.

**Timeline polish — November 17:** compact transport and Loop controls, separate Events/Keyframes headings, aligned ruler/track columns and shorter empty guidance. Endpoints remain accessible without horizontal scroll; narrow timelines reduce tick density and wrap the scrubber. Shared theme materials and sharp controls remain in use. Typecheck, 42 focused store/retiming tests and dark/light/narrow browser interaction checks pass. Evidence: `output/orion-alpha/fx-builder/timeline-*.png` under the owner’s home directory.

**Shared EMP styling — November 16:** the FX editor now follows Studio's selected accent, surface tint and opacity, sharp control recipes and reduced-glass settings. Library, shader, Assist, Events, timeline and Export controls share those rules; dropdown options and action menus use opaque theme surfaces. Typecheck, production build and Chromium light/dark/custom-colour/narrow-layout checks pass. [Open the local editor review](http://127.0.0.1:1420/previews/fx-preview.html?effect=nebula3). Styling evidence: `output/orion-alpha/fx-builder/style-*.png` under the owner's home directory.

**Approved integration — November 16:** the latest revision is available through **XDesign → FX scene → Add layer**, with Nebula 3 and Recursive Grid in Featured. Native project editing/save/reopen and frontend integration checks pass. [Current delivery and remaining reference differences](fx-reference-revision.md).

**November 16 reference revision:** 74 mapped effects revised; 89 default reference captures and a side-by-side viewer are available. Nebula 2/3 are separate additions; Feedback and both Dither renderers are preserved. Current registry: 125 types / 124 renderable. **Visual matching remains open.** See [the revision report and current evidence](fx-reference-revision.md). Earlier validation counts below describe the preceding rebuild.

> Superseded implementation status, November 16: [FX full rebuild delivery](fx-full-rebuild.md) records typed Events/customization, expanded composition, 122 renderable types and current export/runtime verification. This older workbench report remains historical. Reference output acceptance is still open.

Implemented locally on November 15, 2026, on `validation/alpha-2026-09-14`. Ready for owner review. Changes are uncommitted; the installed owner app has not been replaced.

The expanded fidelity work continues in the [foundation report](fx-fidelity-foundation.md), [Glyph calibration report](fx-glyph-calibration.md) and [November 16 composition report](fx-composition.md). The latest continuation adds nested groups, isolated group effects, clipping, multi-selection, snapping, shared transforms, alignment and distribution. Full Unicorn equivalence remains open.

## Open and use it

Open **XDesign → FX scene**, then **Add layer**. The isolated native FX QA app is left on the **Local / Collective composition study**. The development-only [component review](http://127.0.0.1:1420/previews/fx-preview.html) uses the actual editor with an in-memory scene. Browser native calls are mocked; the separate native FX QA app uses its own fresh identifier/profile. Production projects are not loaded by the fixture.

- Search the library or choose a category. Hover/focus a card for its moving preview. Only one library preview runs at a time. **Scene starters** replace the scene; Undo restores the previous scene.
- Drag layers to reorder them. Existing duplicate, visibility, blend, opacity, mask and parameter controls remain available. Undo/redo buttons expose the existing scene history and include the new operations.
- Shift/⌘-click layers or marquee-select objects, then move/resize/rotate together, align or distribute. Group with ⌘G, choose a Parent, or Option-drop into a group. Shared transforms, local clipping, locks and group effects are covered in the [composition guide and review limits](fx-composition.md).
- Fit the artboard with **F** or Fit. **Space + drag** or the middle mouse button pans. Ctrl/⌘ + wheel zooms around the pointer; the zoom buttons and actual-size control also work. Preview hides the editing panels; Escape returns.
- Choose a canvas-size preset in the scene inspector, or enter dimensions in the toolbar. These change the scene dimensions; they do not create responsive breakpoint overrides.
- Add keys with the diamond beside a numeric property. Pause/scrub the timeline, select a key, then edit its time, value and easing. Drag keys across the track; one drag is one undo action. Arrow keys move a focused key, with Shift for a larger step. Resume playback clears the scrub position.
- Bind a numeric parameter to mouse X/Y, mouse speed, hover, appear, audio or **Page scroll**. A scroll-preview slider appears when a scroll binding exists. Exported standalone HTML reads scrolling in its own containing document.

## What changed

The builder has **62 source/effect layer types, a group container and 12 starter scenes**. Ten new, independently authored effects extend the earlier 52 types:

| Effect | Purpose |
| --- | --- |
| Sculpture | Raymarched 3D sphere/ring/rounded-cube interpolation, metallic highlights, surface shading and pointer orbit |
| Particle field | Depth-layered drifting points with soft focus and pointer response |
| Flow field | Organic animated image displacement |
| Swirl | Movable vortex distortion |
| Transform | Stack translation, rotation, scale and repeat |
| Zoom blur | Blur radiating from a focal point |
| Frosted glass | Fine surface distortion and diffusion |
| Stipple print | Luminance-driven ink-dot coverage |
| Window light | Soft pane shadows and drifting architectural light |
| Pattern | Animated dots, stripes and grid |

The three new starters are **Pearl study**, **Night drift** and **Printed light**. The categorized library includes media/text, generators, distortion, colour/light, texture/print, blur, interactive, custom shader and scene starters. Search covers words across names/descriptions. Quiet sharp controls follow Studio's active light/dark theme and customization; artwork colours stay editable independently. The inspector uses compact property rows with 2px corners, thin dividers, inline selects, monospace numeric values and small colour swatches with hex readouts. Thin neutral sliders with square handles also cover the timeline and scroll preview; the selected accent appears only on interaction. Numeric interaction/keyframe actions stay beside their values, with expanded binding controls beneath the property.

The existing raw WebGL2 compositor, source media/text/shape layers, masks, blends, audio, custom GLSL editor, FX Assist and PNG/video/HTML/JSON export workflows remain in place. No Three.js or new application dependency was added. The tool schema still has the same ten tools and grants; its binding-source enum now includes scroll. The schema generator reads only the model's schema constants, avoiding execution of unrelated raw asset imports.

## Unicorn inspection and REA evidence

The owner requested `https://www.unicorn.studio/dashboard`. Inspected the signed-in dashboard/editor through the owner's browser, including an existing composition's layer stack, effect library, inspector, Appear/Scroll animation controls, device sizes, variables and export. Existing cloud projects were not edited; no paid generation was run.

Downloaded only the public JavaScript asset URLs observed in that page, then ran **REA 6.9.0** using temporary npm-cache packages and Node 24. No repository dependency or global tool configuration changed. An initial broad scan hit its time limit; the successful focused pass selected `StudioView-CLD808lR.js`:

```text
rea analyze-javascript-application /tmp/orion-fx-unicorn-evidence
  --source-path StudioView-CLD808lR.js --detail summary
  --evidence_output /tmp/orion-fx-unicorn-rea-editor-full.json
  --analysis-timeout-ms 150000
  --max-semantic-nodes 3000 --max-semantic-nodes-per-file 3000
  --format json
```

The selected 4,039,480-byte bundle parsed successfully: **1,019,692 AST nodes, 1,268 findings, zero parse failures**. Function metadata included `addTimelineEvent`, `drawEasingEffect`, `selectedAnimationClipValue`, `createLayerVariable`, `bindLayerVariable`, `getMaskedLayerIds` and state-effect selection/duplication handlers. These names corroborate the editing model; they do not establish complete runtime behavior. Decisions about the workflow came from observed UI behavior plus inspection of Orion's existing engine.

Coverage is **partial**: one selected file out of eight relevant files, with semantic output capped at 3,000 nodes and alias analysis bounded. No complete application recovery or full Unicorn parity is claimed. Product code and shaders were authored for Orion; proprietary implementation was not copied.

Durable local evidence:

- `~/Library/Caches/orion-studio-completion/fx-builder-20261115/`: public reference bundles, full REA evidence, summaries and analysis logs.
- `/Users/lucaorion/output/orion-alpha/fx-builder/rea-observations.json`: compact metadata and analysis limits.
- Evidence ID: `ev_af3a9393e4110f4ea46ef55a5bbf8138d00dd3d97b4f5782bae45e3a5c5eda91`.
- Root SHA-256: `cfa192ec9ead80458b57ff888d24834ba7d7e2c4677932f3c40487e6636d8812`.

## Validation

- **125 tests across all 16 FX test files pass**, including history, reorder, starter replacement, crossing keyframes, gesture grouping, zoom/fit, registry/preset integrity, scroll evaluation and native tool-schema parity. Log: `/tmp/orion-fx-tests-verified.log`.
- TypeScript and Vite production build pass. Isolated Tauri debug build passes, with existing vendor/chunk and Rust warnings. Build logs: `/tmp/orion-fx-build-final.log`, `/tmp/orion-fx-native.log`.
- Compiled, linked and rendered **all 62 shaders** in the browser GPU with zero errors. This caught and corrected a constructor error in Window light before final verification.
- Browser review covered library search/live previews, focus trap/Escape/focus restoration, add/undo/redo, arbitrary layer reorder, starter replacement/undo, key dragging and exact time/easing edits, playback resume, fit/zoom/pan, mobile canvas dimensions, light/dark, preview mode and text-source editing with the existing canvas gizmo.
- A real standalone HTML export rendered in a separate page. Scrolling to approximately 50% changed the sculpture's bound orbit uniform from 0.3 to approximately 1.836 with GPU error zero. Export: `/Users/lucaorion/output/orion-alpha/fx-builder/export-smoke.html`.
- Actual native QA opened XDesign's FX scene, rendered the new library and Pearl study, exercised page-scroll preview, authored a timeline key and undid it. A full QA-app restart and recent-project reopen preserved the three new-effect layers and scroll binding. Left the clean scene playing with its sculpture inspector open. Owner app and active EMP daemon/chat were untouched.

## Inspector refinement · November 15

Owner requested a sharper, more minimal version of the supplied compact inspector reference. Replaced vertically separated native controls with a compact property sheet: 2px corners, quiet row fills and hairline dividers, inline dropdowns, thin neutral sliders with square handles, aligned monospace values, and small colour swatches with hex readouts. Timeline and scroll-preview sliders share the same treatment. Theme colours and artwork parameters remain independent. Added explicit accessible names to numeric controls, interaction actions and colour wells; numeric groups no longer wrap several interactive controls in a single label.

Validation for this refinement: typecheck, production frontend and isolated native debug builds pass, with existing warnings. Browser review covers light/dark, the 185px-wide inspector without horizontal overflow, numeric entry/keyboard slider adjustment, text/select changes, binding source selection, and keyframe add/remove. Native WebKit review confirms the final rows, sliders and colour swatches on the owner's saved four-layer scene; the QA app is left with Glyph dither selected. Captures: `/Users/lucaorion/output/orion-alpha/fx-builder/inspector-{before,dark,light,narrow}.png`. Logs: `/tmp/orion-fx-inspector-{typecheck,build,native}.log`. No new tests or broad suite rerun for this reversible presentation change.

## Remaining scope

Owner expanded the target on November 15 to match Unicorn's effect output and transformation/editing options as closely as practical. The [editor and effect scope](fx-unicorn-scope.md) and [93-entry catalogue](fx-unicorn-catalogue.json) now track that work separately from this earlier delivery. The first foundation is now implemented locally: per-object targets, source transforms, inverted masks, expanded Glyph Dither controls and matching static HTML export. See [implementation, validation and open fidelity gaps](fx-fidelity-foundation.md). Full control audits and visual equivalence remain open; related shaders are starting points, not verified equivalents. Hosting and collaboration are excluded from the owner's narrowed target.

Owner visual review is still pending. Responsive per-breakpoint overrides, global/shared variables, named interaction-state editing, cloud publishing, hosted project collaboration and FX model import remain open. Layer groups and canvas editing are now implemented with the [documented bounds/export limits](fx-composition.md). Sculpture is procedural 3D, not the Archives GLB/FBX pipeline. Existing video-source exports freeze those sources to stills. Scroll bindings read the exported document's scroll; a cross-origin iframe does not automatically receive its parent's progress. Pass flattening, per-layer downsampling, ML depth estimation and sustained native thermal/battery acceptance remain separate work.

The original HTML launch map records the reference study as done and the builder as ready for review, preserving existing task identities and saved notes/checks while adding explicit expanded-fidelity tasks. No commit, push, release or owner-app replacement was performed.

## Fidelity foundation · November 15

[Detailed report and Glyph control mapping](fx-fidelity-foundation.md). The same live editor supports effects attached to a source/generator independently of siblings, normal/inverted source masks, common source scales/origins/flips/alignment, conditional sections and switches, settings copy/paste/reset, and a fuller Glyph Dither inspector. Scene JSON and HTML export carry the target relationships. Existing Glyph scenes migrate with their original defaults/ramp/color response. Group hierarchy and canvas editing follow in the [composition milestone](fx-composition.md); richer events, responsive/shared values and the remaining effect batches are still open.
