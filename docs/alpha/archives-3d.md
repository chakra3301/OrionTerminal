# Archives 3D media

Implemented in Studio's Media library and mood boards on 2026-11-15. Changes remain uncommitted on `validation/alpha-2026-09-14`.

## Workflow

Import a model with Media's **Import media**, or drop it onto Archives. The **3D** tab includes new imports and previously stored models. Use the existing selection bar to add models to a board, or use a board's **Add asset** picker. Dropping into an open board also captures and attaches the model.

Media cards, board tiles, board covers and the picker show live 3D turntable thumbnails: one slow 360° rotation every 40 seconds. Previews pause offscreen, when the app is hidden and for reduced-motion preferences. Click a model to orbit, zoom, pan, reset, inspect wireframe or enable turntable rotation. Embedded animation clips can be selected and played/paused; playback loops and starts only after selection. Escape closes the preview and returns focus.

## Formats

| Format | Support |
| --- | --- |
| GLB | Preferred: embedded geometry, materials, textures and animations; Draco and meshopt decoding |
| glTF | Local `.bin` buffers and image dependencies copied with the model |
| FBX | Geometry, embedded textures and skeletal animation clips |
| OBJ | Geometry and local MTL/material textures |
| STL | Geometry with a neutral material |
| PLY | Indexed geometry / vertex colours, or unindexed point clouds |

Select the main `.gltf` or `.obj` file from its original folder. Referenced files must be in that folder or its subfolders. OBJ expects one material-library path per `mtllib` line; MTL texture names containing spaces work without options, while option-prefixed texture paths must have no spaces. Remote resources and references outside the selected folder are refused. GLB/FBX should embed their textures; external resources inside those formats are not collected by the importer. Export a self-contained GLB for the most portable result. Animation-only files cannot be displayed without their character geometry. Native Blender/3ds Max project files, USD/USDZ and compressed texture extensions needing additional decoders are not supported.

## Implementation

- `models/modelScene.ts` loads Three.js and the format loaders on demand. A single viewer owns and disposes its renderer, controls, environment, geometry, materials, textures and animation mixer. Offscreen/hidden views stop advancing. Static viewers render on changes rather than continuously redrawing.
- Thumbnails load lazily and serially, then share one WebGL renderer and lighting environment. Visible models rotate about their centred vertical axis at up to 24 fps; duplicate cards reuse the same loaded scene. Each card displays a 320×240 2D canvas. Offscreen scenes are disposed while their last rendered frame remains visible; the shared graphics stage is released when no cards remain. Hidden/reduced-motion previews stop the animation scheduler. Models larger than 64 MB retain a format placeholder until opened; thumbnails time out after 20 seconds. The interactive viewer accepts up to 512 MB.
- `src-tauri/src/asset_model.rs` makes each file import own an `assets/<ULID>/` directory, preserving relative glTF/OBJ dependencies. Imports are bounded to 512 MB total, 1,024 files and 16 MB per text model/material file. Failed bundles are removed. Deleting an asset removes its owned bundle; original source files are retained.
- Native asset URLs are normalized from Tauri's encoded filesystem path into URL segments before resolving model resources. Resource requests remain within the model's folder. No protocol scopes were expanded.
- Existing SQLite `kind` is plain TEXT. The new `model` value requires no migration. Legacy rows are recognized by extension/MIME without rewriting existing records.
- Reused installed Three.js 0.184.0, Draco assets and existing dependencies. No new packages, IPC commands or migrations.
- Fixed the unstable empty-array Zustand selector in empty mood boards while integrating models.

## Verification

Twelve focused model tests pass, including six thumbnail scheduler tests for shared rendering, full-turn timing, serialized loading, cancellation, hidden/reduced motion and cleanup. Browser review verifies moving Media cards, mood-board covers/tiles and picker thumbnails, plus static reduced-motion rendering.

Focused frontend tests cover format detection, native URL resolution, resource confinement, playback controls, load errors and unmount cleanup, alongside existing media-player/download tests. Native tests verify copied glTF buffers survive removal of source files, OBJ/MTL texture bundles and rejection/cleanup of missing, remote or escaping resources.

`previews/archives-3d-preview.html` is a development-only isolated archive using actual Media, mood-board and model-viewer components. It is excluded from production build inputs and does not access the owner's archive. Browser review covers all six formats (FBX tested with a temporary copy of the existing Jester model), Rosie embedded clips, light/dark, orbit/zoom, reset, wireframe, turntable, invalid-model errors and adding a model to an empty board. Evidence: `/Users/lucaorion/output/orion-alpha/archives-3d/`.

Production TypeScript/Vite build and isolated native QA build/import are recorded in the session's PROGRESS entry. The installed owner app and production archive are not replaced. Large-model performance and additional exporter-specific variations remain separate acceptance work.
