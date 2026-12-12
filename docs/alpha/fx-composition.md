# FX hierarchy and canvas editing

Implemented locally on November 16, 2026, on `validation/alpha-2026-09-14`; uncommitted and ready for owner review. Continues the [approved FX scope](fx-unicorn-scope.md). Full Unicorn effect and editing equivalence remains open.

## Delivered

- Nested groups with shared position, scale, rotation and origin; isolated group effects, opacity, blending, source masks and local clipping. Child effects leave outside siblings unchanged. Scene coordinates run downward; aspect-correct affine matrices define local/parent/world placement consistently in the editor and standalone player.
- Shift/⌘-click multi-selection in Layers, canvas picking of top-level objects/groups, and background marquee selection. Shared move, resize and rotation handles; Shift constrains movement, locks resize ratio and snaps rotation to 15°. Option bypasses movement snapping or resizes from the center. Arrow keys nudge by one scene pixel; Shift nudges by ten.
- Pixel X/Y center and W/H fields, linked or independent dimensions, artboard/selection alignment and equal-gap distribution for three or more selected objects. Numeric entry commits on Enter/blur and cancels on Escape. Movement snaps to artboard and other object edges/centers with quiet guides.
- Group selection with the button or ⌘G. Collapse/expand the hierarchy; choose a Parent group or Option-drop a row onto a group. Reparenting preserves world geometry, including rotated/nonuniform parent scales. Cycles and moves that exceed twelve ancestors are rejected before mutation.
- Duplicate/delete an entire subtree, preserving internal effect and mask relationships. Layer locks protect canvas edits and apply through ancestors. One gesture is one undo step; grouping, alignment, reparenting, distribution and dimension entry also undo. Inspector properties remain editable on locked layers.
- Ungroup with the button or ⇧⌘G when removing the group cannot discard its isolation settings. Groups with effects, clipping, a mask, non-normal blending, partial opacity or motion retain their group until those settings are removed explicitly. This is exposed in the disabled button's help text.
- Scene JSON and native project storage retain hierarchy, placements, locks and group motion. HTML exports recursively render the same hierarchy and affine transforms. A depth-indexed scratch framebuffer pool is reused and released when no longer needed or on resize/disposal. Eight finishing shaders now retain incoming alpha so adjustments do not fill the transparent area around a group.

All controls use the existing sharp, neutral Studio theme roles. Artwork colors remain independent. FX remains raw WebGL2 with no new dependency or native-source change. There are now 62 source/effect layer types plus the group container: 63 registry entries, not 63 reference-equivalent effects.

## Review

Open [the live editor](http://127.0.0.1:1420/previews/fx-preview.html), or the dedicated `/tmp/Orion FX Fidelity QA.app`. Import `/Users/lucaorion/output/orion-alpha/fx-builder/composition/composition-study.json` through **Export → Import → Scene JSON…**. The browser is left on its original nested Assembly; native QA is left on the additional group made during the save/reopen check. This development-only fixture uses the actual editor; only the browser persistence bridge is mocked. Native QA uses its own profile and real `saveFxDoc`/`loadFxDoc`.

Select Pearl and Block with Shift, move/resize them, group them, then Undo. Select Assembly to see its nested Ring, source children and shared grain effect. Try clipping, numeric transforms, Parent, locks and alignment. Canvas picking selects top-level groups; select their children in Layers.

## Validation

- **94 focused tests in six files pass**, including world-geometry preservation, group boundaries, invalid hierarchy repair, depth rejection, recursive duplicate/delete, internal/external mask references, JSON round trips, unequal-object distribution, snapping and atomic gesture undo. TypeScript and the production frontend build pass; existing bundle-size warnings remain. Logs: `/tmp/orion-fx-composition-{tests,typecheck,build,schemas}.log`.
- Real Chromium WebGL2 verifies nested translation, isolated color adjustment, retained outside alpha, transformed clipping, normal/inverted masks and animated group X overrides. A static nested, rotated, nonuniformly scaled and masked HTML export matches its editor fixture with **maximum/mean channel error 0/0**. Identity grouping matches the flat normal composition exactly. All 63 registry shaders compile/link without errors; all fixture renders report GPU error zero.
- A bounded 120-submit nested/flat pool reuse check finishes without GL errors. Its CPU submission duration does not establish presented frame rate, thermal behavior or a 60-fps acceptance result.
- Browser review uses actual JSON import and UI controls to check multi-selection, shared drag/undo, grouping/ungrouping, exact numeric entry, ratio resize, reparenting, collapse, marquee and ancestor locks. Light/dark layouts and a 184px inspector have no horizontal overflow. A pointer-bound live group moves its measured object center by 0.152 of scene width between pointer positions, with zero GPU errors: the selection overlay preserves pointer reactivity.
- Native WebKit imports the study, selects/groups objects and saves through actual project storage. The dedicated QA process was terminated and relaunched, then **Reopen QA scene** restored all twelve layers, three groups and both placement matrices. The original Welcome QA/active EMP app, its daemon/chat and installed owner app were untouched. No native rebuild was needed for these frontend changes.

Evidence, scripts, metrics, JSON and screenshots: `/Users/lucaorion/output/orion-alpha/fx-builder/composition/`. Pre-turn source backup: `~/Library/Caches/orion-studio-completion/fx-composition-20261116/fx/`.

## Remaining limits

Group isolation textures are artboard-sized. Content outside a group's local artboard can clip before an ancestor transform brings it back on screen; unbounded group rendering needs a separate bounds-aware target pass. Selection bounds use geometric boxes, with conservative nested bounds and no effect-expanded extents. Gizmos show design geometry rather than continuously following runtime motion. These limits remain visible review items.

Reparenting preserves geometry, but changing isolation or stacking can intentionally change compositing. Canvas picking does not drill into nested groups; Layers exposes those children. Resampling after nested transforms can differ from flattened pixels. Static HTML equality is verified only for the controlled fixture, not every shader or animated input. Existing video still-frame exports, animated baked-raster/mask limits and demanding-scene performance remain open.

Next editing slice: typed color/vector Events and coordinated triggers, followed by event bars, responsive overrides and shared values. Continue the separate Glyph phase/placement/color comparisons and control/output audits for effect batches A–E. Do not mark the overall fidelity scope complete from this composition milestone.
