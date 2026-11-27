# FX editor rebuild — November 16, 2026

**Approved integration — November 16:** the latest reference revision is integrated into the normal Studio FX workflow. Nebula 3 and Recursive Grid are Featured; new starters honor effect blend defaults. Seven focused tests, typecheck/build and native create/edit/save/reopen pass. See [the current revision report](fx-reference-revision.md). Remaining exact reference matching stays open.

**November 16 reference revision:** 74 mapped effects revised; 89 default reference captures and a side-by-side viewer are available. Nebula 2/3 are separate additions; Feedback and both Dither renderers are preserved. Current registry: 125 types / 124 renderable. **Visual matching remains open.** See [the revision report and current evidence](fx-reference-revision.md). Earlier validation counts below describe the preceding rebuild.

The expanded editor and independent effect catalogue are implemented locally and ready for review. **This is not accepted one-to-one Unicorn Studio fidelity.** The reference comparisons below remain open; implementation coverage and renderer tests do not close them. Branch: `validation/alpha-2026-09-14`. Changes are uncommitted. No installed owner app, production site, release or remote branch was replaced.

## Delivered editing

- Typed numbers, alpha colors, vectors, gradient stops, text, SVG and media controls, conditional sections, reset and settings copy/paste. Numeric drafts accept decimals without losing the edit. Long inspectors scroll without collapsing their children; controls wrap in narrow panels.
- Design/Events authoring for time, Appear, Hover, Scroll, Mouse X/Y and Click. Events support multiple typed channels, replace/add composition, smoothing, delay, repeats, alternating/reverse playback and 34 easing choices. Event bars support selection, move, trim, scale, copy/paste and time/scroll rulers.
- Responsive layer settings, visibility, events, placement and named shared values. Seven shared value types and captured scene variations are editable. Evaluation order is base → variation → broad-to-narrow breakpoints → linked shared values → motion. The editor and HTML player serialize the same value/motion implementation.
- Nested isolated groups, source/group/stack effect targets, clipping, transformed normal/inverted masks and 18 blends. Shared affine math supports multi-selection, snapping, ratio resize, alignment/distribution and reparenting. Bounds account for off-artboard geometry; effects can still extend beyond conservative geometry bounds.
- Source fitting, cropping, origins, flips and independent scale; SVG/text sources and auxiliary sprite/SDF resources. Responsive and variation media/fonts are packaged into standalone HTML. Missing packaging resources fail explicitly.

## Delivered renderers

The registry now has **123 types: 122 renderable source/effect types and one group container**. Every one of the 93 captured reference entries has an independent Orion implementation and an explicit mapping. [The catalogue](fx-unicorn-catalogue.json) records 1,156 observed default-inspector rows: 1,015 label mappings, 99 semantic mappings and 42 shared editor controls. Every mapping still requires behavioral/output comparison where indicated. Conditional reference inspectors were not exhaustively explored.

- Common effects now include broader color/gradient, grain, window light, halftone, print, blur, lighting, contour and stylization controls. Noise uses distinct Simplex/Perlin/Voronoi/Value fields; Blinds has seven rendering modes. Mondrian, Glitch, Bulge, Outline and spatial anti-alias controls affect real output.
- Spatial families add raymarched shapes, deformation, surface textures, opaqueness, lighting, refractive strips, SVG/SDF extrusion, blocks and noise-fill controls. These are independently implemented materials, not copied reference shaders or arbitrary imported-model rendering.
- Temporal families use persistent history targets; water uses bounded fixed-step simulation. Mouse trails have seven modes, Feedback nine distortion modes. Particle emission/formation, cloth, path drawing and blob tracking have their own state and lifecycle. Blob styles include dashed/dotted frames, corners, points, custom images and loop connectors.
- Video supports trim, rate, delay, looping and scene-clock/progress sequences. Sequence modes add Mouse Trail, Time Stretch, Slice and Noise, editable duration and pointer momentum/spring/axes. Temporal modes sample **observed decoded frame history**, with at most 32 frames per layer, 24 MiB per layer and 48 MiB across the temporal helper. PNG stills use a separate bounded pre-roll decoder. Scene/progress frame caches separately cap at 300 frames / 48 MiB per video layer. These are meaningful temporal modes, not established reference-algorithm matches.
- Custom effects expose typed controls, a local reusable library, up to eight passes, per-pass resolution, custom vertices and previous-frame input. Monaco supports Escape focus return and Command-Enter validation.
- Legacy output versions preserve prior shader behavior for upgraded effects. The full scene is guarded against invalid numbers, duplicate identities and excessive structure. GL targets/programs, simulation state and sources are disposed; hidden animation pauses and context recovery recreates resources. The initial synchronous paint now renders a preview even if the dedicated native QA window starts hidden.

## Validation

### Effect library previews

The library now renders all 123 effect thumbnails and 12 scene starters through the real compositor, progressively and with session caching. Filters use detailed sample artwork featuring the exact Orion brand mark; its background, grid, warm/cool material and calibration details are preserved. Image/SVG sources have actual artwork, and video/sequence sources decode a small authored H.264 sample. Temporal/simulation cards receive warmup and moving pointer input. Demo settings are isolated from document defaults; the footer explains that distinction.

Hover/focus activates one live preview with a static thumbnail beneath it until ready. Hidden/offscreen/reduced-motion previews pause; leaving or dismissing releases the live compositor and video resources. Ten focused thumbnail/library/preset tests and TypeScript pass. Chromium generated and decoded all 123 cards plus 12 starters; every effect thumbnail has visible tonal variation. Actual insertion retained normal effect defaults and undo restored the prior scene. Contact sheets and `thumbnail-*` evidence are in the directory below. These library checks do not close the reference-fidelity or native hardware gates.

Evidence: `/Users/lucaorion/output/orion-alpha/fx-builder/full-rebuild/`.

| Check | Result and limit |
| --- | --- |
| Focused FX tests | 197 tests in 27 files pass; includes typed runtime, geometry/context preservation, store undo/persistence data, media clock and temporal history bounds/serialization. jsdom emits its known unimplemented canvas warnings; real render checks run separately. |
| TypeScript / production frontend build | Pass. Existing bundler externalization/chunk-size warnings remain. No new dependencies. |
| FX Assist schemas | Ten schemas synchronized. |
| Direct GPU compile/link | All 123 registry shaders pass in Chromium. |
| Render catalogue | All 122 renderable entries render non-flat controlled fixtures with no GL errors or exceptions. Source-dependent entries use the calibration source; this does not validate every media type or reference output. Six contact sheets and per-entry metrics retained. |
| Parameter behavior | 56 cases across 12 control groups confirm distinct modes change the controlled render, with no GL errors. This is not an exhaustive parameter matrix. |
| Editor / HTML | Three controlled composition/custom/typed fixtures have max/mean channel difference 0/0. Actual H.264 video and progress sequence fixtures also match 0/0. |
| Temporal video | All six sequence modes decode the authored H.264 fixture and yield distinct image hashes. Four temporal modes produce identical live/serialized-helper pixels on controlled decoded frames. Standalone HTML collects history, reports GL error 0 and releases its history on pagehide. |
| Demanding scene | Controlled 1920×1080 render microbenchmark: ten layers, five nested groups, eight custom passes, bounded work budget 2,649,034 pixels. This measures render calls after warmup, not complete editor FPS, playback, thermals or all hardware. |
| Native WebKit | Dedicated `/tmp/Orion FX Fidelity QA.app`: 122 catalogue entries report no GL/shader errors after process restart. Native UI saved Slice / 3.25s, edited duration to 1.75s, then Reopen restored Slice / 3.25s through real project storage. Hidden initial paint is visibly populated at 2560×1440. Owner's installed app and active EMP/chat were untouched. |
| UI | Sharp theme controls; dark/light and narrow-inspector screenshots. Actual typed Event, breakpoint, shared-value/link and variation UI edits recorded in `editor-ui.json`. |

## Acceptance still open

1. Matched-input reference review for defaults, extremes, animation, pointer/scroll and layering across the full catalogue. The 93 mappings and 1,156 rows are implementation inventory, not a visual acceptance score. Conditional mode combinations need further direct inspection.
2. Glyph Dither: preset/scale calibration is recorded, but exact phase, placement/sampling, sprite/color and pointer/Events equivalence is not accepted. Replicate's live reference behavior was unavailable under the reference account.
3. Native video codec/device coverage and demanding whole-editor performance. Browser/WKWebView media decode and real-time MediaRecorder capture are timing dependent. Temporal history is bounded and cannot preserve arbitrarily long videos or reproduce an unseen playback history during arbitrary scrubbing; independent still pre-roll is a defined approximation.
4. Owner review of the completed editing workflow and effects. Conservative bounds exclude unbounded shader extents. Hosting, billing, collaboration and reference runtime/proprietary shader copying remain outside this rebuild.

The [completion checklist](fx-rebuild-checklist.md) separates delivered features from reference acceptance. The original launch HTML retains its existing task identities, checks and personal notes.
