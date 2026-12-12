# Brain appearance — approved and integrated

Owner approved the final pair on **November 15, 2026**. `BrainView` now uses the accepted shared spatial engine against the real `useBrainGraph()` archive. There are exactly two designs: **Atlas** and **Studio Original**. The original HTML alpha checklist marks `archives-brain` done. Broader standalone Archives reconciliation and the EMP plugin remain open.

## Shipped local behavior

- Atlas uses the approved Three.js perspective shaders, depth focus, fine single lines, constant slow XYZ motion, node pulses and packets that travel and relay only along actual archive links. The bound is 32 packets / four batched draw calls. No synthetic preview dataset or gallery enters production.
- Studio Original uses the captured Archives translucent fibre artwork (`veins.ts` / `wetFibre.ts`), one thin crisp core per actual connection and soft junction lights. Optional node ink preserves the default material.
- Both share the approved fixed 120 Hz spring/collision solver, damped camera, node drag/release, orbit, Shift/middle/right pan, wheel/pinch zoom, hover-only ruled names and real record selection/opening. Search, type filters, detail links and Ask AI remain. Keyboard arrows select; Enter opens; Home resets. Stable record IDs retain positions and camera through graph refresh/filtering.
- Atlas forms: Atlas, Carbon, Tidal, Bloom, Relay, Silt. Each node gets an individual start time across a nine-second assembly; retargeting starts from the current rest volume. Optional idle cycling waits 28 seconds. Hover/drag hold building; settings hold idle cycling. Manual choice disables cycling. Forms retain every actual node and connection.
- Light, dark or match Studio theme; independent node/thread colours; Original/Sage/Glacier/Rose/Amber presets. Versioned validated preferences use `orion.brain-appearance.v1`, scoped by design and mode, independently of the portable preview. Resetting Original only removes the current colour override. No database/schema change.
- Pause freezes motion, assembly and activity. OS reduced motion disables added drift, light packets and automatic camera/form travel; manual forms apply immediately. Native input cancellation releases pins on blur, lost capture, visibility change, graph replacement and unmount.
- WebGL failure/context loss falls back to the live Studio material view, keeping graph navigation and interaction. Recovery resumes Atlas. GPU geometry/materials, renderer contexts, events, observers and frames are cleaned up on replacement/unmount.

## Implementation and review

`BrainCanvas.tsx` is the typed React lifecycle boundary; `scene/BrainScene.js` owns rendering and input. Approved mathematical modules are carried over from the portable explorer, replacing absolute file imports and preview globals. `sceneRecipe.ts` supplies only actual archive nodes and edges through Studio's topology-aware layout; it fits the initial volume and preserves stable identities across later rebuilds.

`previews/brain-preview.html` / `src/dev/BrainPreview.tsx` exercise the actual component and graph hook with isolated in-memory store fixtures and mocked database reads. This dev-only entry is excluded from production inputs and cannot open the owner's vault. Portable exploration remains at `/Users/lucaorion/output/orion-alpha/brain-design-explorer/index.html` as design history.

Validation: 20 focused tests cover graph building, material invariants, validated scoped preferences, actual-data adaptation, sequential forms/holds/retargeting and connected bounded packets. Browser review verifies both designs/light/dark, 109-node/280-link archive, 813-node/2,392-link archive, empty state, selection/opening, search/filtering, saved colours after reload, pause, precise moving-node drag (0.03px error), reduced motion and actual GPU context loss/recovery. Four Atlas draw calls; shaders runnable and GPU error zero. UI fits a 720px viewport. Frontend build passes. Evidence: `/Users/lucaorion/output/orion-alpha/brain-integration/` plus integration screenshots beside it.

Native debug build also passes using the isolated `Orion Studio Welcome QA` identifier. Relaunched the rebuilt app and visually verified Atlas, its controls and Studio Original on the QA archive's 24 real nodes / 114 links. No owner vault or installed application was replaced.

Work remains local and uncommitted. Release packaging and sustained native battery/thermal/performance acceptance remain separate checklist work. Rollback of the pre-integration dirty source/checklist is at `~/Library/Caches/orion-studio-completion/brain-integration-20261115/`.
