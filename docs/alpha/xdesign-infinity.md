# XDesign Infinity and responsive FX

Implemented locally on `validation/alpha-2026-09-14`, November 17, 2026. The changes are uncommitted and available in the development preview.

## In plain English

Infinity puts design frames, websites, images, FX scenes, slides and motion previews on one canvas in a single XDesign project. The design tools work directly on the canvas. Arrange and resize instances, open their editors in a floating panel, or use **Focus** for the full workspace. The XDesign start screen and editors share the FX workbench's sharp controls, selected accent, theme materials and opaque menus.

New Infinity projects and empty older Infinity projects use the current design editor. Its engine and undo history stay alive while another editor is open. Each FX scene retains its own editing history during the session. **Bring in** copies FX projects, saved HTML from Design projects, and standalone HTML files.

Images use the native image editor and the same photo documents as Design. Imported or created photo documents appear as image boards. Website generation and refinement use XDesign’s Design Partner. **Insert into website** packages the selected FX scene into your chosen website while preserving its content and direct editing. Use the action again after changing the scene to refresh its embed.

## Responsive FX

The editor now exposes breakpoint selection, preview width, Tablet/Mobile shortcuts and “Compare sizes” directly above the canvas. The inspector still supports custom breakpoint names, widths and overrides. Choosing a breakpoint changes which overrides you edit; changing only the preview width does not change the editing target. Comparison images come from the actual renderer and current variation.

The AI already had breakpoint and PNG-preview tool implementations in source, but the native connector embeds its tool definitions when compiled. Frontend hot reload cannot update an older running connector. FX Assist now checks the running native tool list before starting and reports an outdated connector clearly. Rebuild and restart the development application to load the command and current tool definitions. A connected-model acceptance test remains necessary; browser tool execution does not establish that acceptance.

## Using Infinity

1. Choose **XDesign → Infinity** on the start screen, or **Infinity mode** in an existing design project.
2. Draw with the toolbar at the bottom, add FX scenes or images at the top, and use **Bring in** for a saved project or HTML file.
3. Drag an instance's header to move it and its corner to resize it. Space + drag pans, Cmd/Ctrl + scroll zooms, and **Fit all** shows the whole canvas.
4. Use **Edit here** or the pencil icon to open an editor on the canvas. Use the arrow or **Focus** to open its full workspace. **Infinity canvas** returns from Focus.
5. Select an FX board before asking Design Partner to edit it. FX tools stay in this project and target that board. **Interact** enables the selected live preview.
6. Use **Insert into website** to add or refresh a scene. Choose the destination when more than one website is on the canvas. Resizing a website board previews its actual width.
7. Save normally, including **File → Save project file…** for a portable project.

Design Partner can add an editable FX board, move, resize, or rename boards from the overview, and open a board's focused editor or return to Infinity. It reads the current project and board IDs before acting. Apply related moves together and use **Undo instance layout** to reverse the whole layout edit.

## Persistence and implementation

- `XDDoc.infinity` stores instance layout, FX documents and imported HTML. The design graph, photo documents and main website use their existing project storage. Imported HTML is saved separately from the main website.
- Per-board FX selection, undo/redo, breakpoint/variation context and Assist session are retained in a bounded memory cache while switching focus. These session histories are not durable across an application restart.
- Canvas-layout undo preserves later FX document edits. Active operations prevent destructive layout undo, focus changes and scene removal. Project identity guards prevent late previews/scene writes crossing projects.
- Overview previews use actual design rendering, photo previews, sandboxed website/FX playback and serialized offscreen FX snapshots. Offscreen board content is culled; FX thumbnail jobs are debounced and serialized. Only the selected visible FX tile runs live.
- The native portable archive walker includes embedded FX file/sprite sources and media variables, including breakpoint and variation overrides. Shared resources are packed once and rewritten on import.
- No new dependency or database migration.

## Current boundaries

- Design Partner uses the main website for generation. Additional HTML websites, decks and motion previews can be imported and opened individually. Each website can receive FX. Imported decks support direct editing and PPTX export. Imported motion previews support playback and recording through the existing HTML preview.
- Existing documents with legacy Design shapes retain their compatible overview and focused editors. Blank older Infinity projects open in the current canvas automatically.
- **Insert into website** packages the current scene. Use it again to refresh the website after editing the FX scene.
- FX edits and Design Partner board actions can run from the overview. Durable per-board conversations and Rosie delegation are separate follow-ups.
- Shared board layout and content are verified in the isolated macOS QA app. The browser fixture uses mocked native services for repeatable UI checks.
- Shared memory, cross-app task orchestration and a complete website-from-one-brief workflow remain on the Studio AI roadmap.

## Validation

- Board actions passed browser checks for batch edits, opening the new FX board, returning to the overview, and undoing the entire batch. Automated tests cover invalid and stale project requests, mixed operations, and prompt routing between board layout and content edits.
- The November 17 closeout passed 325 focused tests, TypeScript, a production frontend build and a native development build. A native regression fix prevents duplicate editor mutations after React Strict Mode remounts the shared event bridge.

- The inline editing pass passed 40 focused frontend tests, typecheck and a production build. Browser checks covered drawing on the live canvas, moving and undoing an instance, inline FX edits, insertion into the main and imported websites, saving a website style edit around an embedded scene, mobile width, slide and motion imports, theme switching, and the themed image setup dialog. Native image editing, PPTX export and video export were outside this browser check.
- Current evidence lives in `~/output/orion-alpha/infinity-canvas-final.png` and `~/output/orion-alpha/infinity-inline-*.png`.
- 96 focused frontend tests across six files: project persistence/validation, per-scene history, correct AI targeting, cross-project isolation, layout undo preserving FX edits, interaction suspension, connector capability checks and the existing Assist/context regressions.
- TypeScript and production frontend build pass. Existing mixed-import, browser externalization and bundle-size warnings remain.
- Native portable round-trip test verifies embedded FX resources and responsive/variation media variables. Full native suite passes: 1,571 tests, zero failures, 20 ignored, with two test threads. An initial contention-sensitive performance failure passed both its isolated retry and the complete rerun; details are in `PROGRESS.md`.
- Actual browser review covered desktop/tablet/mobile rendered comparisons, mobile-only edits preserving base values, focus round-trips, separate board movement/undo, a running FX embed inside the existing website, a live modern Design engine edited from the overview, design-engine identity surviving FX focus, light/dark and 640px layout without horizontal document overflow.
- Evidence: `~/output/orion-alpha/infinity-{final,responsive,shared-web,modern-light,narrow-light}.png`. Review page: `http://127.0.0.1:1420/previews/infinity-preview.html` (development-only, isolated fixtures).

## macOS verification

- Connected GPT-5.6 Sol through the reviewed Codex CLI 0.154.0 in an isolated rebuild. Design Partner created one editable FX board and moved an image in one tool call. Undo reverted both changes and Redo restored them.
- FX Assist built a three-layer scene with a pointer-responsive glow, compared rendered previews at desktop and 420 px, lowered the glow from 78% to 72%, and left the 55% base-gradient opacity override scoped to the phone. The base value stayed at 100%. The imported copy rendered both sizes in the desktop comparison panel. The editor accepted Undo and Redo, and Stop ended a separate live read-only turn.
- Imported a PNG, added and edited a photo layer, attached the responsive scene to an imported website page, reopened the source from Recent, and saved and imported a portable `.xdesign` copy. The website copy retained its page content and scene embed. The imported copy retained its board positions, separate FX scenes, responsive values, and editable photo layers.
- In the imported project, FX Assist previewed and added a new vignette shader with an editable Amount, saved a lower-glow variation and added a reversible Hover event. Reinserting the revised FX replaced the existing website embed and retained the page content.
- Verification used synthetic projects in the isolated QA profile. The Mac’s default Codex CLI 0.169.0 is outside the current tooling allowlist for restricted editor calls. The installed Orion Studio app is still on the previous build.
