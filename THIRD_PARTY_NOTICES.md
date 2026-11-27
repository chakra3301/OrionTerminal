# Third-party notices

## EMP plugin

The bundled EMP workspace is built from the separate, owner-maintained EMP
repository. Its pinned revision and entrypoint hash are recorded in
`resources/emp.orion-plugin/provenance.json`. The package includes its dependency
grants in `THIRD_PARTY_LICENSES.md` and its bundled font notices in
`FONTS-LICENSE.txt`. Orion's adapter source is in `integrations/emp/`; the package
contains no daemon executable or connection credentials.

## Welcome selection assets

The Suki entrance uses **Skull Salazar (Downloadable)** by
**jvitorsouzadesign**, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
Source: https://sketchfab.com/3d-models/skull-salazar-downloadable-eeed09437afb4e1ea8a6ff3b0e9964ad
Author: https://sketchfab.com/jvitorsouzadesign
Original textures/materials were removed; runtime applies red smoke/aura materials
and centering/scaling. Geometry is retained. Attribution, hashes and changes ship
in `public/welcome/NOTICE.md` and `suki-salazar-skull.source.json`.
The welcome fonts' OFL grants ship in `public/welcome/licenses/`.

The Strata FX template uses [Marcellus](https://fonts.google.com/specimen/Marcellus)
by Brian J. Bonislawsky under SIL OFL 1.1. Its license ships in
`public/fx-templates/Marcellus-OFL.txt`.

## LobeHub provider marks

The notch uses bundled LobeHub provider SVGs (MIT © 2023 LobeHub), sourced from
the pinned Codenotch reference and `@lobehub/icons-static-svg` 1.95.0.
Full grant: `THIRD_PARTY_LICENSES/LobeIcons-MIT.txt`; per-file provenance:
`src/shell/notch/logos/NOTICE.md` and `sources.json`. Marks identify their
respective products; trademark rights remain with their owners.

## Codenotch side-notch design implementation

Orion's monitor adapts Codenotch's measured geometry, ring proportions, spring
parameters and hover behavior into React/CSS/SVG, plus Claude/Codex read-only
subscription quota protocols and scoped credential lookup into Rust. Upstream:
https://github.com/vinzdg/codenotch, revision
`9156c615bcd75eb50683f047d733bc39738dd7c3`, copyright (c) 2026 Vinz, MIT.
The complete grant is retained in `THIRD_PARTY_LICENSES/Codenotch-MIT.txt`;
port scope is documented in `src/shell/notch/NOTICE.md`. No upstream credentials
or account data are included. Provider marks have separate provenance above.

## Libraries.dev thinking orbs

AI activity indicators use the unmodified `thinking-orbs` 0.3.1 npm package
by Jakub Antalik, MIT, copyright (c) 2026 Jakub Antalik. The grant is retained
in `THIRD_PARTY_LICENSES/thinking-orbs-MIT.txt` and collected in emitted
frontend notices. This replaces Orion's earlier custom orb design.

https://github.com/Jakubantalik/thinking-orbs

## OpenAI OAuth

Orion Studio's native ChatGPT subscription transport was informed by the
OpenAI OAuth project.

Copyright 2026 Evan Zhou and OpenAI OAuth contributors  
https://github.com/EvanZhouDev/openai-oauth

Licensed under the Apache License, Version 2.0. A copy is included at
`THIRD_PARTY_LICENSES/openai-oauth-Apache-2.0.txt`.

OpenAI OAuth and Orion Studio's subscription bridge are unofficial community
integrations and are not affiliated with, endorsed by, or sponsored by OpenAI.

## RepoLens adaptations

The repository analysis modules under `src/apps/archives/repolens/` and the
shared source-framing helper `src/features/repoAnalysis/sourceText.ts` include
modified TypeScript ports of New1Direction's RepoLens extension (URL detection,
ranking, prompts, verdicts, lenses and graph/layout logic). Copyright (c) 2026
New1Direction, MIT. The full grant is retained in
`THIRD_PARTY_LICENSES/RepoLens-MIT.txt`, inspected at upstream commit
`94816c57d2b7dd6aa87b95e8c416f99fb32fc8d6`:
https://github.com/New1Direction/repolens . This is the inspected notice baseline,
not an assertion that every port used that exact commit.

## Shader noise

The modified simplex-noise code in `src/shell/Splash/snoise.ts` and
`src/apps/xdesign/fx/fxModel.ts` derives from webgl-noise. Copyright (C) 2011
Ashima Arts; copyright (C) 2011–2016 Stefan Gustavson. MIT permission and warranty
text is retained at `THIRD_PARTY_LICENSES/webgl-noise-MIT.txt`, inspected at
`ashima/webgl-noise` commit `6abed1e77ed1e18b181627c35f688eb30c9fe75e`.
The shared FX shader string also carries that notice so standalone shader/HTML
exports retain it.

## WebGL Fluid Simulation

The XDesign FX Builder Fluid Simulation layer adapts the fluid solver and
lighting from WebGL Fluid Simulation by Pavel Dobryakov, copyright 2017.
The MIT license ships in `THIRD_PARTY_LICENSES/WebGL-Fluid-Simulation-MIT.txt`
and in standalone FX HTML. [Inspected source](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation/tree/a2d292931f19d9b3b9f564e23e6c32729d2121c3).

## Website cloner scaffold

The vendored scaffold in `resources/website-cloner-scaffold/` is provided under
the MIT License, copyright (c) 2025 JCodesMore. Its full license is retained at
`resources/website-cloner-scaffold/LICENSE` and included with the bundled scaffold.
The scaffold includes a shadcn-style UI button; the additional MIT notice,
copyright (c) 2023 shadcn, is retained at `THIRD_PARTY_LICENSES/shadcn-ui-MIT.txt`.
Scaffold dependencies installed later retain their own terms; the scaffold's MIT
license is not a blanket license for third-party sites reconstructed by users.

## Editable PowerPoint export

PptxGenJS 4.0.1 by Brent Ely is MIT-licensed. Orion uses that release's official
browser-only build in `src/vendor/pptxgenjs/`, with an ES-module import/export
adapter and the source-map directive removed; upstream implementation is unchanged.
The corresponding license is retained there and in
`THIRD_PARTY_LICENSES/PptxGenJS-MIT.txt`. Published-tarball integrity and per-file
checksums are recorded in `src/vendor/pptxgenjs/upstream.json`.

JSZip 3.10.1 remains a normal application dependency, not a hidden vendored bundle.
It retains its upstream MIT/GPL dual-license terms (used here under MIT).

## Monaco and frontend license inventory

Monaco Editor 0.56.0 is bundled locally, including its worker entry points; it
is no longer loaded from a CDN. Its MIT license and upstream supplementary
notices are retained at `THIRD_PARTY_LICENSES/monaco-editor-MIT.txt` and
`THIRD_PARTY_LICENSES/monaco-editor-ThirdPartyNotices.txt`.

Vite's `THIRD_PARTY_FRONTEND_LICENSES.md` is supplemented by collected
root license/notice texts in the built frontend's `licenses/main-*.md` and
`licenses/worker-*.md`, with corresponding JSON inventories. Main and worker
graphs are collected independently; missing texts/declarations fail the build.
Readable copies also ship at `Contents/Resources/_up_/dist/licenses/` inside the
macOS app, accessible through Finder → Show Package Contents.
Exact-version overrides retain missing published texts with hashes and source
provenance in `resources/frontend-license-overrides.json`. Prebundled runtimes
also retain their separately listed supplementary notices below.

## MPL source availability and native package inventory

BlockNote core/react/mantine 0.39.2 are MPL-2.0, not relicensed by Orion's Apache
license. Their matching published source archives are included in
`THIRD_PARTY_SOURCES/`, together with selected native MPL crates cssparser,
cssparser-macros, dtoa-short, option-ext and selectors. See that directory's
README for extraction/location details and `THIRD_PARTY_LICENSES/MPL-2.0.txt`.
The archives were integrity-checked against package locks and compared with
installed package files; the upstream packages are unmodified.

`THIRD_PARTY_LICENSES/native/` contains notices for the selected Apple Silicon
normal/build Cargo graph (including build-only crates conservatively).
`resources/distribution-license-manifest.json` records versions, declarations,
checksums, source archives and notice hashes. Native compound AND terms are not
collapsed into OR choices. Where OR offers MIT, Orion uses MIT; otherwise
Apache-2.0 when offered, or the remaining declared grant. Upstream objc2 notices
retain their Apple SDK derivation discussion; this inventory does not override
Xcode/SDK terms. Unicode/CDLA and nested third-party notices remain included.

## Local inference runtime

Hugging Face Transformers.js 4.2.0 and Hugging Face Tokenizers are licensed under
Apache-2.0. Their license texts are retained as
`THIRD_PARTY_LICENSES/transformers-Apache-2.0.txt` and
`THIRD_PARTY_LICENSES/tokenizers-Apache-2.0.txt`.

The browser runtime ships matching ONNX Runtime JavaScript/WASM assets from
`onnxruntime-web` version `1.26.0-dev.20260416-b7804b056c`, as pinned by
Transformers.js. Its MIT license and upstream third-party notices, retrieved
from Microsoft/onnxruntime revision `b7804b056c`, are retained as
`THIRD_PARTY_LICENSES/onnxruntime-MIT.txt` and
`THIRD_PARTY_LICENSES/onnxruntime-ThirdPartyNotices.txt`.

Model weights (`Xenova/all-MiniLM-L6-v2`, `Xenova/whisper-tiny.en`) download from
Hugging Face on first use and retain their respective upstream terms; they are
not relicensed by Orion's root license or bundled in the application.

## Pinned 2048 preparation recipe

`src/features/staticApps/` contains an owned deterministic preparation layer and an inert base64 golden fixture from gabrielecirulli/2048 at `478b6ec346e3787f589e4af751378d06ded4cbbc`. Upstream engine bytes are never evaluated by preparation tests. The core MIT grant is retained in `THIRD_PARTY_LICENSES/2048-MIT.txt`; generated candidates carry exact source and attribution.

The test fixture's unchanged Clear Sans WOFF bytes originate from that pinned 2048 source. Full Intel Apache-2.0 notice and README at `1993725b24a36af21e7ebaa8977103983b608572` are retained in the fixture; license copy: `THIRD_PARTY_LICENSES/ClearSans-Apache-2.0.txt`. Font conversion/metadata identity remains uncertified. These fixture fonts are not imported into the host UI.

Sassy Math readme/helper at observed `60d130108bcd20c5cd5aa50b52505afab9a40519` retain MIT2012 Sam Richard, Mario Valencia and Scott Kellum attribution in `THIRD_PARTY_LICENSES/SassyMath-MIT.txt`. Original copied-helper revision is not known. Preparation supplies these notices to candidates; matching hashes are not legal/security clearance or permission to execute/install.

## XDesign design and image engines

XDesign uses OpenPencil 0.15.1 under MIT, including locally adapted component slot
semantics, Figma slot protocol, interactive behavior contracts/binding helpers and
pattern tile rendering and fractional sibling ordering. Adaptations from the inspected repository revision are
recorded in `resources/adapted-license-upstreams.json`. The complete grant is retained in
`THIRD_PARTY_LICENSES/OpenPencil-MIT.txt`; bundled Inter retains its OFL grant.
PhotoCraft native crates are pinned to
`47f9306fd06d5dee11acb84b108606f4c867222a` and retain their MIT/Apache grants
and identified dependency notices under `THIRD_PARTY_LICENSES/native/`.
The acceptance checksum manifest comes from that PhotoCraft revision.
The continuous retouch adapters in `src-tauri/src/xdesign_photo_retouch.rs`
and `src-tauri/src/xdesign_photo_retouch_dabs.rs` adapt native coverage, clone
sampling, healing/inpainting and tone/focus formulas from that revision's
`crates/engine/src/retouch_cmds.rs`; mixer/replacement paint from
`crates/paint/src/mixer.rs` and `replace.rs`; and nonseparable color helpers
from `crates/color/src/blend.rs`. Copyright (c) 2026 ArtCraft Team and the
PhotoCraft contributors; MIT OR Apache-2.0. Full grants and NOTICE are retained
in `THIRD_PARTY_LICENSES/native/photocraft-engine-0.3.0.md`; scope/provenance is
in `resources/adapted-license-upstreams.json`.
`src-tauri/src/xdesign_photo_retouch_admission.rs` adds Orion-owned dab/geometry
admission before native allocations. Retouch cancellation uses the pinned public
raster Interrupt and inpaint/Poisson APIs; interruptible seamless cloning retains
native boundary data and final mixing without an engine fork.
`src-tauri/src/xdesign_photo_retouch_sparse.rs` uses the pinned public native
coverage lookup and tail-preview APIs for Clone/History Brush feedback, retaining
native sampling/blending with Orion-owned dirty patch restoration.
`src-tauri/src/xdesign_photo_retouch_working.rs` provides Orion-owned float tile
working/source caches and native dab/halo neighborhoods; sequential publication
retains the pinned tone/focus/mixer/replacement formulas and exact float carry.
`src-tauri/src/xdesign_photo_smudge.rs` uses the same revision's public Smudge
API and retains native source/composite sampling and final stroke mixing,
with Orion-owned boundary dependencies and float tile checkpoints.
History Brush coverage and source-target lookup in the retouch/history adapters
follow the pinned native formulas; snapshot identity and retention validation
use an Orion-owned weak registry over public history APIs.
Prepared retouch completion uses the public native jobs API and retained native
edit/history, clone-result and final mixer-carry semantics, with an Orion-owned
guarded transfer/coalescing adapter and terminal-event cleanup.

`src-tauri/src/xdesign_photo_healing_publish.rs` uses the public native coverage
application API in bounded patches, with Orion-owned coverage staging and channel
restoration. `src-tauri/src/xdesign_photo_spot_inpaint.rs` adapts deterministic
proximity search, texture synthesis, SplitMix64 and hole/integral geometry from
that revision's `crates/algo/src/inpaint.rs`, adding cooperative cancellation
without changing search order, float math or the complete solve domain. The
empty-source fallback uses the public interruptible Poisson API. The same
PhotoCraft copyright and full MIT/Apache-2.0 grants above apply.

`src-tauri/src/xdesign_photo_healing_solve.rs` retains the pinned healing
mask-bounds, clamp and public Poisson semantics with Orion-owned strided staging
and borrowed/lazy paint publication. It removes full destination and cropped
input copies while retaining the complete solve region and native float output.
The same PhotoCraft copyright and retained grants above apply.

`src-tauri/src/xdesign_photo_healing_sources.rs` retains native current/below/all
source visibility and complete composition/source regions. Bounded reads,
conversion and affine batches use public native APIs with Orion-owned staging
and cancellation; source interpolation and premultiplied-alpha math are unchanged.
The same PhotoCraft copyright and retained grants above apply.

`src-tauri/src/xdesign_photo_brush_feedback.rs` uses the pinned public native
LiveStroke API for Brush/Pencil/Eraser previews and prepared completion. Implicit
mask/channel/Quick Mask routing and single-color-channel restoration follow
`crates/engine/src/channel_cmds.rs`, with bounded restoration patches and
Orion-owned source/tool/target/symmetry guards. Native paint math is unchanged.
The same PhotoCraft copyright and retained grants above apply.

Image storage compaction in `src-tauri/src/xdesign_photo_bundle_compaction.rs`
and `src-tauri/src/xdesign_photo_maintenance.rs` uses the same public format
ZIP/directory APIs. Byte-preserving conversion, recovery intents, equal-object
sharing, startup scheduling and reporting are Orion-owned; version and source
identities are retained without modifying the native engine.

`src-tauri/src/xdesign_photo_history_persistence.rs` uses pinned public native
History, format and raster tile APIs. Snapshot references, weak source identities,
native history reconstruction and exact-byte tile re-sharing are Orion-owned
adapters. Native labels, layer targets, past/redo and source pixels are retained.
The same PhotoCraft copyright and retained grants above apply.

## SQLx SQLite compatibility patch

`src-tauri/vendor/sqlx-sqlite` contains the published SQLx SQLite 0.8.6 driver
(MIT OR Apache-2.0), with its original licenses. Only its SQLite FFI requirement
changes to `libsqlite3-sys` 0.39.1 so Tauri 2 and rusqlite share patched SQLite
3.54.1. The Rust driver source is unchanged. Upstream archive identity and the
modification are recorded in `src-tauri/vendor/sqlx-sqlite/ORION_CHANGES.md`;
the distribution inventory checks the complete vendored source tree.

## Scope and provenance limits

The included manifests cover the selected native graph and main/worker frontend
graphs; the notices above cover identified adapted source and built-in assets.
They document package declarations, retained grants and source availability, not
a comprehensive source-level legal opinion. Historical port commits are not all
reconstructed; inspected upstream baselines must not be confused with exact
original inputs.
The project owner confirmed creation and redistribution rights for the GLBs in
`public/characters/` and `public/companion/` on 2026-09-11. Those creator-owned
assets and original Orion code are covered by the root Apache-2.0 `LICENSE` and
`NOTICE`. The owner also confirmed creation of `app-icon.png` on 2026-09-13;
that icon and its generated `src-tauri/icons/` variants are covered likewise.
User-imported and third-party content are not relicensed.
Final distribution approval must review these recorded limits and the exact
artifact. Neither automated checks nor experimental feature labels establish
rights to arbitrary imported, generated, or reconstructed third-party content.
