# FX editor and effect parity scope

> November 19 library audit found 103 entries in the live editor, including ten surfaced through search. All have Orion counterparts. See the [library audit](fx-library-audit.md) for the new layers, legacy mappings and review limits.

> November 16 implementation update: the expanded editing workflow and independent 93-entry effect mapping are implemented locally. See [the current delivery report](fx-full-rebuild.md) and [checklist](fx-rebuild-checklist.md). The starting-point descriptions below are historical; the acceptance criteria remain in force. Full matched-output/reference acceptance is still open.

Match Unicorn Studio as closely as practical in **effect output, effect controls and composition editing**. Keep Orion Studio's sharp, minimal, theme-aware interface. Completion means comparable results and editing behavior, including the settings behind each effect, rather than matching effect names or counts.

This scope covers the FX workspace inside XDesign. Hosting, accounts, billing, community, collaboration and a separate AI-agent integration are outside it. Existing save and export workflows must continue to carry the authored result.

## Reference baseline

The November 15, 2026 browser inventory contains **93 unique library entries**, including Custom, across Generative, Distort, Post process, Blur and Misc. Four Featured cards repeat entries elsewhere. Orion has 62 source/effect types, including four source types and several Orion-specific effects, plus a group container; the totals are not directly comparable.

The [effect catalogue](fx-unicorn-catalogue.json) records every observed entry and possible Orion starting points. A candidate means related functionality exists, not that controls or visuals match. Detailed control audits remain open. Representative 3D Shape and Feedback inspectors were inspected directly; the owner's Glyph Dither screenshot establishes another concrete control gap.

Unicorn's current [composition guide](https://www.unicorn.studio/docs/getting-started/) describes effects on individual layers as well as whole scenes. Its [Events guide](https://www.unicorn.studio/docs/events/) and [changelog](https://www.unicorn.studio/docs/changelog/) describe richer animation and editing than Orion currently provides. The changelog's newer breakpoint behavior must be checked in the editor where it differs from older guidance.

## Editing scope

| Workstream | Required behavior | Orion starting point |
| --- | --- | --- |
| Property controls | Numbers with units, direct entry and dragging; booleans; enums; colors with alpha; vectors; gradient stops; media/SVG/sprite inputs; presets; reset and copy/paste; conditional sections | Generic number, color, select, text, image and video controls |
| Transforms | Position, dimensions, linked and independent scale, rotation, origin/anchor, alignment, flip and repeat; X/Y/Z rotation and perspective where relevant | Shared affine editing for groups/sources, ratio resize, origins, flips and alignment; spatial X/Y/Z and perspective remain effect-specific |
| Canvas editing | Accurate bounds, handles and hit targets at every zoom; snapping; aspect-lock modifiers; multi-select; align/distribute; group manipulation; visible animation paths | Fit/pan/zoom plus multi-selection, snapping, shared handles and align/distribute; animation paths and effect-expanded bounds remain open |
| Layer composition | Groups and nesting; effects targeting a source, a group or the scene; clipping; normal/inverted masks; predictable blend and opacity behavior | Nested isolated groups/targets, local clipping, source masks, nine blends, multi-selection and shared affine editing; bounds-aware off-artboard targets remain open |
| Motion editing | Design/Events views; property-level Appear, Hover, Scroll and Mousemove authoring; color and vector animation; staged events, richer easing and combined triggers | Numeric keys and one simple input binding per numeric property |
| Timeline | Event bars, delay/duration, loops and reverse, multi-select, move/trim/scale, copy/paste and easing editing; separate time and scroll rulers | Draggable numeric keys with three easing choices |
| Responsive editing | Base values plus breakpoint overrides for transforms, effect settings, visibility and events; inherited values and reset visible in the inspector | Scene-size presets only |
| Reusable customization | Named shared values and editable presets; reuse custom effects with their controls; local scene variations for side-by-side comparison | Independent layer parameters and whole-scene starters |
| Source editing | Strong image/video fitting and cropping; text/font controls; SVG sources; shape options; source changes preserve effects and transforms | Four rasterized/live source types with limited settings |

### Transform and composition behavior

Use one consistent transform model across source layers, groups and applicable effects. Define local versus scene coordinates, pixel versus percentage units, anchor behavior, rotation order and parent inheritance before adding controls. Moving, resizing or reparenting must preserve the visible result unless the user explicitly changes it. A group transform must move its children together; a child effect must leave siblings unchanged.

Keep artwork transparency through source, effect and group rendering. Masking and clipping must work on the actual transformed bounds. Multi-layer edits should expose common properties and use one undo step per gesture. Layer locks, visibility, duplication, reordering and property copy/paste belong in this composition pass.

### Effect inspector depth

For each reference effect, capture every mode and its dependent controls, defaults, ranges, units, presets, source requirements, animation support and visible output. Build controls only when the renderer implements their behavior. Preserve useful Orion-specific controls separately where they extend the reference.

Start with **Glyph Dither**: sprite/source, position and alignment, preset, character set, scale, gamma, phase, mix, texture/ink color behavior, background, invert and blend. Compare these against the existing font/ramp/columns/ink/paper/contrast model before choosing a migration. A renamed Contrast slider is not automatically equivalent to Gamma.

The inspected **3D Shape** has a much larger surface than Orion's Sculpture: SVG input, three rotation axes, shape/deformation, extrusion, repetition, refractive behavior, surface texture, lighting and pointer response. These require rendering work as well as a fuller inspector. **Feedback** needs temporal persistence and controls for its region, transforms, distortion and color; ordinary within-frame layer ping-pong does not implement that history.

### Motion and reusable values

Property events must support typed values and predictable combinations. Define what happens when an animation is interrupted, restarted or combined with another trigger. Preview should show the same state as runtime playback. Interaction smoothing and spring response must remain stable across frame rates.

Use shared values for palettes, intensities, text and supported sources, with named preset snapshots. Breakpoints supply inherited defaults, explicit variable overrides customize them, and active motion composes on top. This is a proposed Orion evaluation model based on the [variable reference](https://www.unicorn.studio/docs/variables/); type-specific combination rules need tests before implementation.

## Effect delivery batches

The full captured catalogue stays in scope. These batches determine implementation order, not a reduced final library.

| Batch | Priority examples | Main work |
| --- | --- | --- |
| A — Common effects and control depth | Glyph Dither, Transform, Gradient, Adjust, Film Grain, Window Light, Flow Field, Swirl, Bloom, Blur, Halftone, Chromatic Aberration | Establish property/control fidelity, targeting and comparison scenes; improve existing shaders where necessary |
| B — Generators and spatial materials | 2D/3D SDF, Shape Blocks, Pattern, Aurora, Nebula, Water Caustics, Beam, Wisps, Noise Fill | Shape modes, deformation, source inputs, gradients, lighting, surface and material settings |
| C — Distortion and finishing | Remaining distortion, print, lighting, stylization and blur catalogue entries | Fill missing families and distinguish effects that currently share a rough Orion approximation |
| D — Simulation and frame history | Feedback, Light Trail, Mouse Trail, Water Ripple, Particle Emission, Particle Formation, Cloth Physics, Motion Blur, Video Sequence | Persistent buffers, simulation lifecycle, deterministic stepping, input history and media timing |
| E — Advanced sources and reusable shaders | Model/SVG/text extrusion where used by effects; custom shader controls and reusable custom effects | Depth/material/source integration, multipass shaders, typed exposed controls and resource cleanup |

Keep related-looking effects distinct when they behave differently. Orion's drifting Particle field does not cover Particle Emission and Particle Formation. Zoom blur does not cover every blur family. Sculpture is a starting point for spatial forms, not a substitute for the reference's material system or imported models.

## Implementation sequence

1. **Complete the control inventory.** Capture every catalogue entry, including mode-dependent fields and source requirements. Use disposable reference scenes for behavioral experiments. Produce explicit control mappings and visual fixtures; unresolved fields remain open.
2. **Upgrade properties and composition.** Extend typed parameter data and inspectors, then add common transforms, hierarchy, isolated effect targets and masks. Preserve existing scenes through explicit version handling. Deliver a source with two siblings where only one receives Glyph Dither, with working local transforms, transparency, undo and reopen.
3. **Upgrade motion and customization.** Add typed events and event-bar editing, then breakpoint overrides, shared values and presets. Demonstrate a composition with coordinated appear/hover/scroll behavior and independently editable desktop/mobile values.
4. **Deliver effects in reviewed batches.** Run A first to prove the workflow, then B and C. Add the temporal/simulation renderer capabilities required by D before shipping those effects. E follows its source/depth dependencies. Each effect carries its control mapping and comparison scenes.
5. **Verify the completed workspace.** Review all catalogue entries, editing combinations, save/reopen, supported exports and resource behavior in browser and native Studio. Close individual gaps with evidence; retain visible exceptions until owner review.

Keep the locked React/TypeScript/raw-WebGL2 architecture. Extend the current engine rather than embedding Unicorn's runtime. Group isolation and simulation effects need additional render targets and scheduling. New dependencies require their own justification; none are assumed here. Pass merging and downsampling are optimization tools after output is correct.

## Acceptance criteria

- Every reference entry has a control-by-control disposition: implemented, deliberately combined with an equivalent control, or explicitly unresolved. A same-name shader cannot pass by itself.
- Compare matched inputs, dimensions, parameter values, time, pointer and scroll states. Review default, extreme, animated and layered results side by side. Shader compilation is a prerequisite, not visual acceptance.
- Controls change real output, reset correctly and preserve alpha. Preset application, source replacement, grouping, masking and event edits are undoable and survive save/reopen.
- Old scenes keep their appearance and remain editable. New parameter types and layer structures round-trip through scene JSON and supported exports; unsupported cases are identified before export.
- Ordinary compositions should target fluid 60 fps on the owner's desktop. Record actual frame time, passes and memory for demanding scenes before setting quality limits. Dispose simulation/source resources, pause hidden work and recover from context loss.
- Review the real native WebKit app as well as the Chromium preview. Keep theme-aware sharp controls and readable menus without changing document colors to match the shell.

The first implementation milestone is **in progress**. The [November 16 composition delivery](fx-composition.md) adds nested groups, group effects/clipping, shared transforms, multi-selection, snapping and alignment/distribution, with native persistence and controlled export checks. It is ready for owner review with explicit bounds/export limits. The [foundation implementation report](fx-fidelity-foundation.md) records the delivered per-object targeting, alpha/mask behavior, source transforms and expanded Glyph Dither controls. The core Glyph inspector and 21 choices have been observed directly. The [calibration continuation](fx-glyph-calibration.md) adds authored preset artwork, measured logical spacing and explicit output compatibility; exact phase/placement/color/pointer behavior and accepted output equivalence remain open. This foundation does not complete the broader property, composition or effect-parity scope.

## Evidence and implementation references

- [Current FX implementation report](fx-builder.md)
- [Captured catalogue and initial mappings](fx-unicorn-catalogue.json)
- Local inspection evidence: `/Users/lucaorion/output/orion-alpha/fx-builder/parity-scope/` — catalogue cards, 3D Shape/Feedback/Events snapshots and current Orion parameter inventory.
- Main implementation boundaries: `fxModel.ts`, `fxStore.ts`, `FxEditor.tsx`, `FxCanvasOverlay.tsx`, `FxTimelineEditor.tsx`, `compositor.ts`, `fxRegistry.ts`, `fxExtraEffects.ts` and `fxExport.ts` under `src/apps/xdesign/fx/`.
