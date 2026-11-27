# FX reference revision — November 16, 2026

A default-output review and revision pass is implemented locally. **Full Unicorn visual fidelity is still open.** The owner requested broader effect corrections after Nebula and Recursive Grid, with existing Feedback and Dither preserved. Branch: `validation/alpha-2026-09-14`; uncommitted, no installed-app or production replacement.

## November 24 visual review

The frozen Mac installer passed native playback, a saved edit, reopen and video export. This visual review used the current development shaders, which follow that installer. Reference fidelity remains open for all four entries below.

| Before | After | Why |
| --- | --- | --- |
| Shatter v7 scatters bright fragments widely and leaves faint intact type between pieces. | Keep the fragments closer to their source, use sharper breaks, and reduce the intact image showing through. | The reference breaks up the bright artwork while retaining more of its silhouette. Mean frame-to-frame luma change in the central artwork was 30.13 in Orion and 22.41 in the reference. |
| 3D SDF v7 turns at a similar pace. A bright rim gets wider at narrow angles and bends the inner image differently. | Concentrate refraction in a thinner rim near edge-on and match the path of the inner reflection. | Mean luma change in the central artwork was 12.31 in Orion and 11.10 in the reference. The remaining difference is easy to see at the edge of the glass. |
| 2D Light v4 holds still at default settings. Thin outlines and rulers cast heavier shadows in Orion. | Reduce the shadow contribution from fine strokes and soften the edge near the casting shape. | The reference holds still and leaves more of the surrounding details visible. |
| Glyph Dither v8 renders all 21 presets. Eyes changes direction earlier, Blue Noiseish fills differently, and Classic places faint marks differently. | Calibrate the transition on the grayscale ramp and confirm the thresholds on shared artwork. | The comparison contains 17 reference ramps and a separate Classic artwork pair. Custom, Characters and Unicode render in Orion and still need matching reference captures. |

The motion samples use the 640 × 400 shared artwork and 0.1 s intervals. Their timestamps are relative to each capture start. Shatter and 3D SDF held when Speed was zero. All three effects responded to the pointer when enabled. All 21 glyph presets held with the pointer stationary. Gamma, Phase, Mix, Monochrome and Scale changed the rendered output. The live comparison and still now serve Glyph v8, with the old v6 still retained alongside the earlier evidence. Sixteen focused tests passed.

[Live comparison](../../../output/orion-alpha/fx-builder/reference-revision/index.html?review=20261124-final#shatter) · [Review measurements](../../../output/orion-alpha/fx-builder/reference-revision/final-review/measurements.json)

**Approved integration — November 16:** this revision is now available in Studio's regular **XDesign → FX scene → Add layer** workflow. Nebula 3 and Recursive Grid are in Featured with actual compositor previews. New scene starters honor an effect's default blend unless the recipe overrides it; existing saved scenes are not migrated. The isolated review page also has an **Open Studio** action.

Seven focused preset/workbench tests, TypeScript and the production build pass after integration. Browser insertion loads Recursive Grid's current rendering version; Depth edits undo correctly. In the isolated native Studio profile, a new FX project was created, Nebula 3 was inserted and its Amplitude changed to **0.35**, then saved, closed and reopened through Recent. The native database retained that value. This approves the delivered pass, not every remaining reference difference listed below.

Integration evidence: `integration-native.json` in the evidence directory below; logs `/tmp/orion-fx-integration-{tests,typecheck,build}.log`.

**November 17 Recursive Grid refinement.** New layers sample nearby highlights within a cell so small strokes and bright bars survive. The default grid size was calibrated against the same Orion test artwork, and subdivision depth uses scene pixels. Earlier saved grids retain their rendering. The previous version reproduced its stored reference capture byte for byte. The editor and HTML export produced identical pixels at time zero in the controlled 320 × 200 fixture. In the stored comparison, mean absolute channel error across bright reference pixels fell from 68.92 to 43.07 on a 0–255 scale. Fine alignment and exact subdivision still differ. See `recursive-grid-closeout.jpg` and `recursive-grid-closeout-export.json` in the evidence directory.

**November 17 Glyph Dither and Gradient Map.** Glyph Dither version 3 centers glyph cells and adds calibrated Gamma and Classic highlights. Gradient Map version 4 restores midtones using a fitted luminance curve. On the Orion artwork, fixed default comparisons reduced mean absolute channel error from 8.15 to 5.09 for Glyph and from 6.96 to 0.32 for Gradient Map. Older scenes retain their rendering. Both tested versions of each effect matched their own HTML export pixel for pixel in the 480 × 300 fixture. The viewer now shows the new default captures. See `fx-closeout-comparison.jpg` and `fx-closeout-metrics.json` in the evidence directory.

## What changed

### November 19 catalogue motion pass

Reviewed all 95 entries in the comparison viewer. Checked 80 in the running Unicorn editor, used saved recordings for 11, and checked four entries using Orion output. The live pass used the shared artwork, each app’s factory settings, and a repeatable pointer sweep for interactive effects. Some earlier recordings had the effect’s animation paused. Replicate remains restricted in the reference account.

Revised 28 effects. Flow Field folds continuously with Track mouse at zero. Swirl tightens and opens, Polar rotates, and Hologram cycles through saturated colors. Water Ripple follows the pointer with a localized wake that fades after movement stops. The pass also corrected several effects’ movement and appearance, including the separate slats in Blinds, the drifting pieces in Shatter, and the turn from face-on to edge-on in 3D Shape. Previously reviewed effects such as Light Trail, Noise Fill, and Interference Field keep their versions.

The viewer pairs 40 fresh Unicorn recordings with live Orion output. Play, Pause, Replay, Stills, and Open editor work from the same page. The 640 × 400 test fixtures matched across 113 editor and standalone HTML frame pairs. All 113 saved-version comparisons stayed within one color-channel level, with 100 exact. All 241 FX tests and the production build passed. Individual procedural contours, fragment paths, and glass lighting still differ. See `motion-review/` in the evidence directory for the motion measurements and playback checks.

### November 18 Interference Field

The running reference continuously sends ripples outward. At 25% Speed, the owner's scene completed a cycle about every 3.2 seconds. The calibration scene used the same shared artwork and completed a cycle about every 3.33 seconds. The viewer aligns the recording's phase and speeds it up about 4% to show two cycles at the owner's observed pace.

Interference Field v4 spaces its points around a ring. Blend controls the transition from separate ripples to one combined field. Wave Superposition adds the waves and Moire Product multiplies them. Falloff reduces each source's influence over distance. Speed at zero freezes the field, and pointer tracking is optional. Saved versions keep their rendering when opened or reset.

On the shared 640 × 400 artwork, mean RGB error across 49 phase-aligned frames fell from 20.77 to 4.34 on a 0–255 scale. Highlight softness and the exact shape of the Moire pattern still differ. Thirteen editor and exported HTML frames matched exactly on a gradient, and two frames from each of the three saved versions matched their previous renderers. All 241 FX tests and TypeScript passed. See `interference-field/motion-comparison.jpg` and `interference-field/render-check.json` in the evidence directory.

### November 18 Noise Fill

The owner's running Unicorn scene showed gold and violet bands swelling, parting, and reconnecting with no pointer movement at 25% Speed. The earlier comparison captured the reference while Noise Fill's animation was paused. The current viewer pairs a 10-second recording of the running scene with live Orion output at 25% Speed and Track mouse off.

Noise Fill v6 evolves the noise field locally so the bands change shape continuously. Speed at zero holds the starting field, while Drift and Track mouse remain optional. Perlin, Voronoi and the other noise types also evolve over time. The first frame matches v5. Individual shapes and longer-term evolution still differ from Unicorn. Across the 10-second recording, median mean RGB change between frames 0.2 seconds apart was 8.12 in Unicorn and 8.20 in Orion on a 0–255 scale. Fourteen WebGL editor and HTML export frame pairs matched exactly. Saved versions 1 through 5 reproduced their earlier pixels at two sample times each. All 240 FX tests and TypeScript passed. See `noise-fill/continuous-motion-comparison.jpg` and `noise-fill/continuous-render-check.json` in the evidence directory.

The earlier appearance pass introduced broader gold and violet contours and a subtle fringe. At 640 × 400, mean absolute RGB channel error against the paused default reference fell from 39.77 to 22.64. See `noise-fill/default-comparison.jpg`.

### November 18 Nebula 3

The live Unicorn recording shows dark pockets opening between blue filaments and softer wisps traveling at different depths. New Nebula 3 layers use a folded 3D cloud field with thin emissive edges, translucent mist and more visible movement at the default speed. The motion comparison pairs the live Orion shader with about 11 seconds recorded in the Unicorn editor at 25% Speed and 100% Scale. Orion keeps its existing Scale range and default. The two volumes still produce different cloud shapes.

In the first 0.2 seconds of the matched-background comparison, mean channel change was 10.1 levels in the reference, 3.0 in the previous Orion shader and 11.1 in the revision on a 0–255 scale. Seven default editor and HTML frames and one composited frame matched pixel for pixel. Each of the three saved rendering versions matched its previous pixels at two sample times. Speed at zero freezes the volume. Circle, square, line, pointer controls and positioned layers rendered correctly. The isolated editor ran at about 47 fps at 2880 × 1800 on the test Mac. See `nebula-3/motion-comparison.jpg` and `nebula-3/render-check.json` in the evidence directory.

### November 18 Aurora

The motion pass uses a full cycle recorded in the live Unicorn editor at the default 25% speed. The warm and cool folds travel, cross and change width over about 8.4 seconds. Orion v4 uses continuous waves to move the folds and their highlights. At the default speed the loop closes pixel for pixel. Halving Speed doubles the cycle time, and Speed at zero holds the image. The comparison plays the full reference recording beside the live shader on the same clock. Fine fold shapes and lighting still differ. See `aurora/motion-comparison.jpg` and `aurora/motion-render-check.json` in the evidence directory.

Aurora v4 projects a translucent ribbon with warm and cool lit edges. The palette, shape, wave controls and pointer response remain editable. New layers use v4. A saved v3 layer matched its previous shader output exactly in the Chromium check.

Iterations now controls the number of bands across the ribbon. A low count gives the bands room to separate, and a high count makes the sheet fuller. The editor slider and numeric stepper updated the render while the preview was paused. See `aurora/iteration-levels.png` in the evidence directory.

Seven default compositor and HTML frames matched. Circle, Line, Square, Polygon and Custom SVG rendered. The earlier still-frame pass reduced mean absolute channel error from 12.90 to 6.25 on a 0–255 scale in the original artwork fixture at 1.8 seconds. See `aurora/comparison.png` and `aurora/render-check.json` in the evidence directory.

### November 18 Path Draw

New Path Draw layers use a white stroke with a rounded head, a tapered tail and an adjustable fade. At the reference defaults, the head is 34 px wide on a 640 × 400 canvas and the ink clears within 0.84 seconds of the last movement. The pointer follows immediately at zero Momentum. Reentering the artboard starts a separate stroke. Saved Path Draw versions retain their rendering.

The editor compositor and standalone HTML matched across 32 Chromium frames covering entry, movement, reentry and fade. The editor also passed hover and PNG capture checks. The three matched stills show the biggest remaining differences at the end of the tail. See `path-draw/comparison.png` and `path-draw/render-check.json` in the evidence directory.

The follow-up brush pass joins the stroke edges through corners and uses a single gradient along the fading tail. A stroke begins with pointer movement. Thirty-three compositor and HTML frames matched, and a sparse sweep through tight turns rendered as one connected stroke. The comparison stills now include the brush pass. See `path-draw/brush-check.json`.

### November 18 Fluid Simulation

**XDesign → FX Builder → Add layer → Fluid Simulation** adds an interactive generator. Move the pointer across the artboard to paint, swipe on touchscreens, or use **Random splats**. The inspector puts the fluid and lighting controls first, with resolution and background settings under **Advanced** and transform and compositing settings under **Layer**. PNG export captures the painted frame. HTML export supports the same hover and touch input. Saved scenes retain the settings and begin with a fresh simulation.

The generator shares Light Trail's GPU solver and adapts pressure, dye transport, shading, bloom and sunrays from Pavel Dobryakov's MIT-licensed implementation. The lighting uses a compact pass that combines bloom and sunrays. [WebGL Fluid Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation).

### November 18 Light Trail fluid polish

The owner approved the v12 polish. The glow blends gradually into a slightly wider wake. The wake carries through turns and thins faster late in the release. It retains 250 ms of visible drift in the fixed-pointer GPU test.

Across 178 matched frames the median channel error fell from 3.15 to 3.12 on a 0–255 scale. The glow still covers less area than in the recording. All 30 editor and HTML export frame pairs matched exactly. All 52 Tail-at-zero frames matched the earlier build. Seventy-eight focused tests and TypeScript passed. See `light-trail/footage-fluid-polish.jpg`, `light-trail/fluid-polish-quick-turn.jpg` and `light-trail/editor-export-fluid-polish.json`.

### November 18 Light Trail fluid wake

Light Trail v12 keeps the broad leading glow and deposits colored dye behind it. WebGL advects the dye through a velocity field, so it rolls around turns and continues to drift after pointer motion ends. Tail controls how strongly the wake develops and how long it lasts. The editor and HTML player share this implementation. Devices without renderable half-float textures use the v11 renderer. Technique references include [React Bits Splash Cursor](https://reactbits.dev/animations/splash-cursor) and [WebGL Fluid Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation).

The live comparison supports synchronized replay, pause, matched stills and drawing on black. In Chromium the dye kept moving and fading with a fixed pointer for 250 ms, held exactly when paused, and cleared after settling. All 30 editor and HTML export frame pairs matched exactly. Fifty-two frames with Tail at zero matched v11, and previously saved v11 layers differed from the prior captures by at most one 8-bit channel value. All 237 FX tests and TypeScript passed.

Median per-frame channel error was 3.15 across 178 matched Unicorn frames on a 0–255 scale. The fluid wake was narrower in the matched clip and the hue still differs on some turns. Evidence in `light-trail/` includes `footage-v12-fluid-comparison.jpg`, `fluid-quick-turn.jpg`, `fluid-wake-physics.json` and `editor-export-fluid.json`.

### November 18 Light Trail smoke wake

New Light Trail layers use v11. The broad leading glow feeds a wake that opens into drifting wisps. The tail curls with the gesture and cooler fragments fade after the pointer slows. Tail controls the wake’s length and dissipation. Saved versions retain their rendering.

The comparison plays the owner’s original Unicorn recording alongside the live Orion renderer on the same artwork. Black canvas isolates the wake on Orion. Across 178 matched frames, the wider wake changes median per-frame channel error from 3.20 in v9 to 3.52 in v11 on a 0–255 scale. The median position error for the brightest point changes from 12.84 to 13.38 px. The strength of the curl and the end of the fade still differ from the recording.

All 3,456 sampled v9 and v10 frames reproduced byte for byte. Thirty Chromium frame pairs matched between the editor and HTML export, including Auto, zero Tail, zero Bloom, pause and release. All 237 FX tests and TypeScript passed. Evidence in `light-trail/` includes `footage-v11-smoke-comparison.jpg`, `smoke-quick-turn.jpg` and `editor-export-smoke.json`.

### November 18 Light Trail reference default

Restored v9 for new layers after comparing both versions with the owner's actual Unicorn Studio recording. The reference has a broad illuminated body and turns from cyan toward blue or violet. The v10 comet has a much smaller hotspot and a thin line that follows behind it. Saved layers still use their selected version.

Across 178 matched 480 × 300 frames, v9 had a median per-frame channel error of 3.20, compared with 4.03 for v10 on a 0–255 scale. The median error in brightest-point position was 12.84 px on v9 and 14.82 px on v10. The restored renderer still pools light too widely when the reference glow draws in at the end of the gesture. See `light-trail/footage-v9-v10-comparison.jpg` for the same frames across all three views.

### November 18 Light Trail comet tail

New Light Trail layers use v10. The moving head deposits a continuous blue ribbon as it follows the pointer. The older light narrows and cools, so the taper follows curved paths and fades when the pointer comes to rest. Tail sets the lifetime of the wake. The comparison's **Black canvas** switch isolates the light over black on the Orion side.

In the straight sweep at 480 × 300, the head measured 18 px across at half its peak blue value. At 100 px behind it, the tail measured 12 px at half the local blue peak. A separate curved sweep showed the tail stay attached through the turn. The v9 compatibility run reproduced all 1,428 baseline frames byte for byte. Thirty editor and standalone HTML frame pairs matched in Chromium. That included Auto, Tail and Bloom at zero, and full Color Mix. All 237 FX tests and TypeScript passed.

Evidence in the `light-trail/` folder includes `comet-straight-sweep.jpg`, `comet-quick-turn.jpg`, `comparison-comet-viewer.png` and `editor-export-comet.json`. The comet shape is ready for the owner's visual review.

### November 18 Light Trail recording match

The two recordings showed different artboard zoom and artwork. The comparison aligns the Unicorn footage to the shared Orion artwork, tracks the recorded cursor, and replays the same gesture through the old and revised renderers. The new Light Trail takes raw pointer input in the editor and HTML export and applies its own shorter smoothing. The soft hotspot lies along the edge of a curved blue wake that continues forward as input slows.

Across 178 matched 480 × 300 motion frames, the median distance between the recorded hotspot and Orion's fell from 36.97 to 12.84 px. Median per-frame channel error across the visible artboard fell from 5.04 to 3.20 on a 0–255 scale. Tight turns still show differences in hue, wake contour, and the final fade. The measurements exclude the cursor and areas obstructed by the reference editor. See `light-trail/footage-matched-frames.jpg`.

The previous renderer reproduced 1,079 sampled frames byte for byte. In Chromium, 30 sampled frame pairs matched between the editor compositor and the self-contained HTML player, including automatic motion, zero Tail, zero Bloom, pause and release. The live comparison plays and pauses both sides together and still supports drawing over Orion.

### November 18 Light Trail crescent and release

Light Trail v8 draws one filled crescent with the hotspot embedded along its curved edge. The glow starts small and widens over the first quarter-second of a stroke. The renderer measures the direction of the turn, rolls the illuminated surface, and carries the wake forward after release. The brighter part coasts briefly before it fades into blue. The editor and standalone HTML share the shader and pointer history.

The comparison uses the same recorded pointer gestures at 480 × 300. RGB error is averaged across the full frame on a 0–255 scale after subtracting each renderer's settled background.

| Matched gesture | v7 motion error | v8 motion error | v7 release travel | v8 release travel | Unicorn release travel |
| --- | ---: | ---: | ---: | ---: | ---: |
| Clockwise circle on black | 2.41 | 2.09 | 32.6 px | 47.4 px | 45.6 px |
| Counterclockwise circle on black | 2.93 | 2.13 | 29.7 px | 48.1 px | 46.7 px |
| Figure-eight on the artwork | 2.31 | 1.88 | 22.4 px | 30.7 px | 31.9 px |
| Straight sweep on black | 1.88 | 1.57 | 37.2 px | 7.0 px | 11.4 px |
| Clockwise circle with Bloom at zero | 2.09 | 2.12 | 31.8 px | 46.0 px | 41.4 px |

Release travel measures the brightest point from the frame just after the last pointer movement to approximately 175 ms after release. The exact span and color of the illuminated edge still differ. The Bloom-at-zero clip has slightly higher motion error, and the exact reference timing varies between captures.

All 1,010 sampled v7 frames matched byte for byte. Eighteen pointer fixtures rendered without WebGL errors and passed pause checks on both versions. Thirty editor and HTML frame pairs matched pixel for pixel, including Auto, Tail at zero, Bloom at zero and full Color Mix. All 236 FX tests and TypeScript passed. Evidence is in `light-trail/fidelity-study.jpg`, `light-trail/fidelity-metrics.json` and `light-trail/editor-export-v8.json`. The local comparison plays the clockwise trace on both sides and allows live drawing in Orion.

### November 18 Light Trail comet force field

Light Trail v7 adds a curved translucent shield in front of the moving hotspot. A narrow lit rim defines the front and gradually thins along the shoulders. Light fades from the inside of the shield into a longer blue crescent. The shield turns with the pointer and dissipates with the wake on release. Bloom affects the outer haze. The rim stays visible at zero Bloom, and Tail at zero keeps the short response.

The shield extends farther forward than the reference's glow. The comparison replays the same circular gesture, and the stills show both sides just after release. See `force-field-study.jpg` in the `light-trail/` evidence directory for matched frames on black and with Bloom at zero.

All 1,010 sampled v6 frames stayed byte-identical. Seventeen fixtures rendered at both versions without WebGL errors. Thirty editor and standalone HTML frame pairs matched exactly, including Auto, Tail at zero, Bloom at zero and full Color Mix. All 91 focused tests and TypeScript passed. See `editor-export-v7.json` and `force-field-webgl.log` in the evidence directory.

### November 18 Light Trail comet crescent

Light Trail v6 adds a compact rounded hotspot and a blue tail shaped along an arc. The outer edge is defined, with light falling away into the inside of the curve. The tail tapers and fades along its length. The arc turns with the gesture and keeps coasting after release. Tail at zero preserves the previous short response.

In the 480 × 300 circle on black, the light above half its peak spanned 52 × 44 px just after release. The same span was 69 × 65 px in v5 and 65 × 42 px in Unicorn. Over the following 167 ms the v6 peak moved 32.6 px, compared with 34.8 px in v5 and 45.6 px in Unicorn. The reference still carries a wider glow after release.

All 1,010 sampled v5 frames stayed byte-identical. The two renderers ran through 17 matched fixtures without WebGL errors. All 25 sampled editor and standalone HTML frame pairs matched exactly, including Auto, Tail at zero, and full Color Mix. All 91 focused tests and TypeScript passed. The live comparison pairs the reference recording with the new renderer and shows matching timestamps in Stills. See `crescent-study.jpg`, `crescent-metrics.json`, and `editor-export-v6.json` in the `light-trail/` evidence directory.

### November 18 Light Trail revolving aura

A timed circular gesture and sudden stop show the reference light rolling to one side of the trail and coasting after release. The rim is visible with Bloom at zero. Light Trail v5 uses a curved, directionally lit edge and turns the previous wake around the moving tip. The wake keeps some of its last measured pointer velocity and expands as it fades.

| Brightest point after release at 480 × 300 | Orion v4 | Orion v5 | Unicorn |
| --- | ---: | ---: | ---: |
| Circle on black, 8–175 ms after release | 2.2 px | 34.8 px | 45.6 px |
| Figure-eight on black, 25–150 ms after release | 1.0 px | 23.5 px | 21.2 px |

Across the circle on shared artwork, mean RGB error during motion fell from 2.39 to 2.36 on a 0–255 scale. The v5 aura is broader and its released highlight fades faster in the sampled circle. Straight sweeps and figure-eight gestures have higher mean RGB error in v5.

The viewer pairs the live Orion render with a Unicorn recording driven by the same pointer path. Playback, pause, replay, stills and manual drawing passed in Chromium. All 804 sampled v4 frames stayed byte-identical. Twenty editor and standalone HTML frame pairs matched exactly. The 96 focused tests and TypeScript passed. See `orbit-study.jpg`, `aura-results.json`, `aura-release.json` and `editor-export-v5.json` in the `light-trail/` evidence directory.

### November 18 Light Trail motion

Captured Unicorn's live Light Trail during a timed straight sweep, a figure-eight and the pause after each gesture. The reference was tested over the Orion artwork and on black. Separate sweeps measured Radius, Tail, Color Mix, Bloom, Strength, Turbulence and Distortion. Light Trail v4 uses a wider highlight, a rounded front and a blue wake that follows the path. Tail changes how long the history remains visible. At the extremes, Color Mix produces red or cyan emission.

| Matched input at 480 × 300 | Orion v3 | Orion v4 | Unicorn |
| --- | ---: | ---: | ---: |
| Figure-eight on artwork, mean RGB error during motion (0–255) | 2.81 | 2.34 | 0 |
| Straight sweep on black, mean RGB error during motion (0–255) | 2.25 | 1.90 | 0 |
| Straight sweep on black, highlight height at half peak | 23 px | 40 px | 45 px |
| Tail at zero, peak light in the measured moving frame (0–255) | 255 | 76 | 74 |

The motion error is averaged over the full frame after subtracting each renderer's settled background. The reference continues drifting farther at some turns and after the pointer stops. Distortion was sampled on black, so these measurements do not establish how it affects underlying artwork.

The review viewer pairs the recorded Unicorn figure-eight with live Orion rendering driven by the same pointer path. Pause, Replay, Stills and manual drawing passed in Chromium. The `light-trail/` evidence directory contains the pointer path, matched stills, motion measurements and editor/HTML results. The 364 sampled v3 frames remained byte-identical. Four configurations matched between the compositor and exported HTML at five points from rest through release. The 86 focused tests and TypeScript passed.

### November 18 Water Caustics motion

Unicorn's built-in video export produced four seconds of motion at 1152 × 720 and 25 fps. Separate two-second exports show the light alone on black, the artwork bend at Distortion 25 and 100 with Mix set to zero, half speed and zero speed. The light changes much faster than the artwork bends. The animated artwork remains visible with Mix at zero, and Speed zero freezes the effect. Unicorn's editor preview held a fixed frame in the previous pass.

Water Caustics v6 uses smaller, rounder pools, faster light movement and a separate clock for distortion. Each row below measures mean absolute RGB change over the first two seconds at 320 × 200. A value of 0 represents the same image over time.

| Fixture | Frame gap | Unicorn | Orion v5 | Orion v6 |
| --- | ---: | ---: | ---: | ---: |
| Default on artwork | 40 ms | 5.34 | 0.39 | 5.14 |
| Default on artwork | 240 ms | 23.81 | 2.29 | 22.18 |
| Default on artwork | 480 ms | 29.54 | 4.51 | 27.15 |
| Half speed on artwork | 40 ms | 2.79 | | 2.62 |
| Distortion only at 25% | 40 ms | 0.85 | | 0.86 |
| Distortion only at 100% | 40 ms | 2.92 | | 2.72 |

The default still's mean RGB error on shared artwork fell from 31.67 to 29.83 at 1167 × 729. Exact highlight placement and motion phase continue to differ. The comparison viewer synchronizes the original Unicorn export and the live Orion clock. Original clips and isolates are in `water-caustics/motion-study/` in the evidence directory.

Twenty-eight v5 fixtures still match the previous renderer pixel for pixel. The editor and standalone HTML matched at time zero across all six versions and at 480 ms for v6. The 80 focused tests and TypeScript passed.

### November 18 Water Caustics

Water Caustics version 5 uses a smooth light field with brighter intersections. Scale changes pattern density linearly. Position, Angle and Skew follow the observed reference transforms. Refraction adjusts light concentration. Distortion displaces the underlying artwork independently of Mix, and Mix Radius limits both in space. Speed zero freezes the frame.

Captured at 1167 × 729 with matching source artwork and a fixed clock, mean absolute RGB error on a 0–255 scale fell from 37.36 to 31.67 on artwork and from 36.88 to 30.11 on black. At the default Distortion, the original artwork changes by 4.26 channel levels in Orion and 4.11 in the reference with Mix at zero. Both render the source exactly when Mix and Distortion are zero. This pass used fixed reference frames. The following pass acquired motion through video export.

Twenty-eight version 4 samples matched byte for byte against the previous build. Each of the five versions matched its HTML export in a 320 × 200 Chromium frame. TypeScript and 79 focused tests passed. Evidence is in `~/output/orion-alpha/fx-builder/reference-revision/water-caustics/`. Changes are local and uncommitted.

### November 18 matched-input Astra pass

GPT-6.2 Astra worked on Flow Field, 3D Strip and Nebula 3 while Codex calibrated Circle, Gradient, Vignette and Polar. The 44 active calibration fixtures use identical authored source images and fixed controls at 1167 × 729. Three unmodified source comparisons match exactly and confirm the input pipeline.

| Effect | Matched-input result |
| --- | --- |
| Vignette | Hard falloff matches all 850,743 pixels on both test images. The default coordinate ramp differs at four pixels by one channel level. At 25% skew, mean RGB error fell from 11.83 to 0.0000024. |
| Circle | The default coordinate ramp differs at six pixels by one channel level. A 75% skew and 45° rotation on the authored artwork differs at 17 pixels by one channel level. |
| Gradient | On the coordinate ramp, setting Angle to 90° reduced mean RGB error from 69.18 to 0.22. Setting Scale to 75% reduced it from 6.45 to 0.24. Tested gradient differences are at most one channel level and vary with the reference’s dither. |
| Polar | The default coordinate ramp differs at seven pixels by one channel level. Tests cover rotation, scale, center, distortion and seam blending. One pixel differs by 255 at the exact wrap boundary with Scale 150% and Distortion 75%. |
| Flow Field | At 320 × 200, mean RGB error fell from 27.85 to 8.57 in the default still. The independent displacement ramp measures 1.74 mean RGBA error at default and 6.65 at Phase 25%. |
| 3D Strip | At 320 × 200, default-still mean RGB error fell from 26.60 to 5.70. With Show background off and width 50%, mean RGB error on black fell from 84.11 to 7.45. The cutout matches reference coverage at 826,131 of 850,743 pixels. Isolated groups retain alpha, and the root uses the scene background. |
| Nebula 3 | At 320 × 200, mean RGB error fell from 48.10 to 31.89 in the default still. The exact cloud field and its evolution still differ. |

Errors use the 0–255 channel scale. The seven effects retain earlier renderers for saved projects. Thirty legacy calibration PNGs matched byte for byte. Fourteen renderer version cases and two 3D Strip cutout cases matched between Orion's editor and exported HTML. The 234 focused FX tests passed. The viewer runs the revised Orion output for all 95 scenes and retains the reference recordings. Whole-catalogue pixel parity remains open, including effects with unavailable or uncontrolled references.

Evidence is in `~/output/orion-alpha/fx-builder/precision-pass-20261118/`. The files `fx-matched-input-pass.json`, `astra-three-effects.json` and `strip-alpha.json` contain individual pixel measurements. Build and test logs are in `/tmp/orion-fx-exact-20261118/`.

### November 18 Astra fidelity review

GPT-6.2 Astra and Codex reviewed all 91 pairs in stills and recorded motion and revised 14 effects. The comparison viewer now runs Orion’s actual renderer in a 1440 × 900 logical scene at 1296 × 810, follows the reference clip’s playback clock, and provides fresh full-size stills. Reveal’s reference still retains transparency and appears on the same backdrop as Orion. The original reference video remains accessible.

Representative default-still mean RGB channel errors on a 0–255 scale fell from 16.54 to 0.24 for Circle, 16.34 to 0.34 for Gradient, 19.78 to 5.70 for Recursive Grid, and 43.16 to 9.86 for Polar. The independent 240 × 150 Astra fixture measured Vignette at 9.79 before and 0.13 after. The full catalogue scores are descriptive because the reference’s exact phase and pointer history are uncontrolled. Light Trail received a separate matched pointer draw and rest check. Reveal’s targeted-layer alpha was verified over contrasting backgrounds, with default coverage still differing.

All 95 current visual fixtures rendered without GL errors in Chromium. Nineteen controlled editor and standalone HTML comparisons matched pixel for pixel. Prior-version samples for the revised effects differed only in a small number of channels of Circle and Nebula 3, each by one channel level. Existing Feedback, Dither, Glyph Dither and both legacy Nebulas matched the prior controlled renders. All 234 FX tests, TypeScript and the production frontend build passed.

See `astra-catalogue-review.json`, `astra-nine-effect-review.jpg`, `astra-nine-effect-verification.json` and `astra-reveal-target-alpha.json` in the viewer directory. Native effects still differ, particularly Nebula 3’s cloud fields, 3D Strip materials, flow/noise deformation, and some video timing and physics. Custom and Replicate lack usable paired references. Changes are local and uncommitted.

### November 18 readiness pass

Video Sequence version 2 adds mode-specific controls for Playback, Progress, Mouse Trail, Time Stretch, Slice and Noise. The editor, PNG snapshots and standalone HTML share the same timing, trim and frame sampling. Old layers keep their renderer and control units. Quick changes to a dropdown or toggle now undo one at a time. The editor verified all six menus and a 390 px phone-only mode override.

Cloth Physics version 3 smooths motion and lighting across folds and adjusts light transmission in Liquid Glass. Glyph Dither version 6 refines several geometric presets, including both four-position Jitter patterns. Existing cloth and glyph documents keep their saved renderer. Axis lock, momentum, pause and settling pass controlled Glyph checks.

Chromium matched 11 H.264 fixtures pixel for pixel across editor, PNG and HTML. macOS WebKit matched seven, including the phone override. Mouse Trail responds to the pointer in both editor and HTML in both engines. Chromium also matched eight Cloth and Glyph HTML fixtures. All 248 focused tests passed.

The independently rendered Video Sequence warps, Cloth folds and some Glyph artwork still differ from the reference. The two reference review items track those visual differences. Replicate remains unavailable under the reference account. The disposable reference project was restored to its baseline pixels. The comparison images, editor capture and machine-readable results are in `fx-ready-comparison.jpg`, `fx-ready-editor.png` and `fx-ready-verification.json` in the evidence directory.

**November 18 signed-in follow-up.** Glyph Dither version 5 moves through custom sprite frames in discrete, repeatable Phase steps. The four-frame fixture agrees with all 20 observed reference settings, including wraparound. At Phase 10%, mean absolute RGB channel error fell from 24.39 to 3.90. Cloth Physics version 2 adopts the measured gray material, larger size and directional lighting. Its rest state comparison reduced mean channel error from 70.04 to 3.58. Cloth motion and Liquid Glass remain open.

The same two-second video was decoded in both editors and captured in Playback, Mouse Trail, Time Stretch, Slice and Noise. The captures expose remaining differences in timing, conditional controls and spatial sampling. The viewer now contains 91 reference captures. Custom and Replicate still lack usable paired captures. Glyph sprite and Cloth changes are versioned. Eight controlled Orion editor and exported HTML cases matched pixel for pixel in Chromium. WebKit passed the focused sprite and Cloth pause checks. See `fx-live-glyph-sprites.jpg`, `fx-live-cloth.jpg`, `fx-live-video-modes.jpg` and `fx-live-verification.json` in the evidence directory.

**November 17 renderer closeout.** Glyph Dither version 4 fixes preset and sprite editing and revises the tile raster, columns, phase and alpha. Retro Screen version 4 restores the image midtones and approximates the reference's phosphor pitch and curved screen geometry. Compared at 178 × 112, its mean channel error fell from 29.87 to 25.67. At full resolution it rose from 37.20 to 44.11 as the individual phosphor phases differ. Motion Blur and Mouse Trail no longer apply stale pointer velocity when paused. All 124 renderable entries passed pause and render checks in Chromium and macOS WebKit. Chromium also exercised each entry in a narrow layered scene. Fourteen fixed Glyph and Retro Screen editor/HTML captures matched exactly, including a grouped phone sprite override and all five Retro Screen styles. Validation was local and uses the saved reference captures. The live reference editor currently redirects to sign-in. See `fx-finish-comparison.jpg`, `fx-finish-verification.json` and `fx-catalogue-playback.json` in the evidence directory.

- Preserved existing Nebula and added **Nebula 2**, the original astro shader and parameters, plus **Nebula 3**, a separate independently authored raymarched volume. Nebula 3 has blue emission, dark warm cloud interiors, shape/depth controls and flowing pointer-aware motion. Existing scene IDs remain valid.
- Rebuilt **Recursive Grid** around image-driven hierarchical subdivision, sampled cell fills, cell boundaries and numeric labels. The previous regular decorative grid is no longer the new-layer default; earlier scene versions retain their rendering.
- Revised **74 of the 93 mapped reference effects** in this pass (75 changed/new registry shader entries including Nebula variants). Default reference captures now exist for 89 entries on the same authored Orion calibration artwork. This includes corrections across generator, distortion, spatial, lighting, print/filter and blur families. Remaining renderers were reviewed/retained or lacked a suitable default reference setup; this is not a claim that all 93 are matched.
- Added Gaussian highlight sampling and mip-filtered wide halos for Bloom/Fast Bloom; corrected wave folding, projection edge extension, dissolve/glow regions, particle defaults, and multiple distortion/print/light responses. Spatial torus/strip proportions and refraction were revised, but their materials remain different.
- Light Trail captures its own isolated emission instead of repeatedly accumulating the source background. Zero elapsed time no longer injects additional strokes, so paused playback is stable. Editor and HTML use the same logic.
- **Feedback and Dither retain their previous output.** Glyph Dither has a versioned follow-up described above. Exact Glyph phase, sampling, sprites and pointer behavior remain in review.
- Newly inserted effects can specify their appropriate default blend. Missing blends in older scenes keep their previous normal behavior. Rendering versions retain both original and previous expanded parameter defaults; old controls stay available for old scenes. The render-target budget reserves retained mip storage even after Bloom is removed.

## Review viewer

Open `http://127.0.0.1:18889/` while the local review server is running. File: `/Users/lucaorion/output/orion-alpha/fx-builder/reference-revision/index.html`.

The viewer contains 93 reference mappings plus the two retained Orion Nebula variants. Search/filter, previous/next, 50% overlay, current controls and captured reference inspector JSON are available. **Live Orion editor** opens the actual isolated editor for the selected effect; it uses the same artwork at its original aspect ratio. Closing it removes the iframe and renderer.

Static comparisons use a 1440 × 900 logical scene rendered at 1296 × 810. Animation phase, pointer path and temporal history vary between captures. Custom and Replicate still lack usable pairs. Replicate was restricted in the earlier reference inspection. The disposable reference project was restored to its pre-test render.

## Validation

| Check | Result |
| --- | --- |
| Focused FX suite | **204 tests / 27 files pass**. Final render-budget adjustment also passes its five focused boundary tests. Known jsdom canvas warnings remain. |
| Frontend | TypeScript and production build pass; ten FX Assist schemas synchronized. Existing bundler warnings remain. No dependency or native backend changes. |
| GPU | All **125 registry shaders** compile/link in Chromium. All **95 current visual fixtures** render at 1296 × 810 without GL errors. Registry count is 124 renderable entries plus the group container. |
| Saved output compatibility | Independent pre-turn registry/compositor compared with current legacy modes for 123 old IDs. 122 are pixel-identical; old 3D Strip differs by at most one channel level, mean absolute error 0.0000042867. Feedback and both Dither outputs are exact. This is a controlled Chromium fixture, not a device-wide guarantee. |
| Editor / exported HTML | Bloom, Fast Bloom, Light Trail, Nebula 3 and Recursive Grid each match at time zero: max/mean channel error **0/0**, no GL errors, 320 × 200 controlled fixtures. This is not a full animated export matrix. |
| Behavior | Nine focused effects respond to changed controls and remain pixel-stable over repeated paused frames. Seven time-driven effects change while advancing; Reveal/Bloom are static with unchanged controls. No GL errors. |

Evidence: `/Users/lucaorion/output/orion-alpha/fx-builder/reference-revision/`. See `native-revision-metrics.json`, `final-compatibility.json`, `revision-export-parity.json`, `revision-behavior.json`, `implementation-specs.json`, per-effect PNGs and `controls-*.json`. Logs: `/tmp/orion-fx-revision-{tests,build,schemas,budget-test}.log`. Reference and legacy GPU checks use separate compositors; temporary baseline source copies were removed afterward.

## Still to finish

1. **Nebula 3:** cloud morphology, translucent light transport and exact emission/fog response still differ.
2. **Recursive Grid:** exact subdivision thresholds, cell alignment, sampled colors and label placement still differ.
3. **Spatial materials:** torus/strip lighting, refraction, texture and silhouette require further matching.
4. **Other effects:** the viewer exposes remaining default differences in flow/noise/wave/ripple, print/engraving, lighting and blur response. Correcting one default does not validate extremes or conditional modes.
5. Matched time/pointer/history capture, extreme values, layered effects, conditional reference controls, full device/native codec coverage, whole-editor performance and owner visual acceptance remain open. No native suite was repeated for this frontend shader pass.

The catalogue retains all 1,156 existing control-row dispositions and dropdown evidence. They remain implementation mappings, not an equivalence score. The original launch HTML keeps all 60 IDs, personal checks/notes and unrelated content. Following approval, `fx-build` moves from Review to Done; all other task statuses are preserved, including active catalogue fidelity work.


## November 18 · 3D SDF Strip

New layers use the fourth rendering version. The new ribbon has a rounded glass face, a separate reflection along the lower edge and narrower highlights. Thickness and roughness change the glass directly. Texture and deformation apply to the same strip geometry. The new shader samples the scene at logical coordinates when the preview is cropped.

The default layer is still with Track mouse and Axis tilt at zero. The Motion view pairs Orion’s live rendering with a 5.36-second Unicorn editor recording using 35% Track mouse and 22% Axis tilt on the shared Orion calibration artwork. Stills show the default controls. Move the pointer over Orion to try the tilt directly.

The default still’s mean RGB error on the shared 640 × 400 fixture fell from 5.87 to 3.39 on a 0–255 scale. The dispersed highlights and lower reflection still differ in individual frames. Editor and HTML export output matched across eight tested frames covering default, animated, frosted, cutout and isolated group cases. Versions 1–3 matched their prior output across six sampled frames. All 239 FX tests and TypeScript passed. The comparison artifacts are in `~/output/orion-alpha/fx-builder/reference-revision/3d-strip/`.
