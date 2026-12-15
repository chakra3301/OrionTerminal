# Orion Studio performance plan

[Architecture overview](README.md) · [System design](system-design.md) · [Repository map](../repo-map.md)

> **December 14 baseline.** Steps 1–3 shipped in 0.2.0 Beta 1. See [current search and indexing](system-design.md#search-and-indexing). The measurements and estimates below describe the earlier checkout.

**Start with one database lookup, then make Spotlight show text matches sooner.** Reserve the first Rust change for a file index update that must succeed or fail as a unit. Keep the React shell, editor integrations, TypeScript workflow logic and Rust host.

Rust can own a transaction on one database connection and keep large data near storage. TypeScript can update the visible results immediately and reuse existing keyboard handling. Moving a loop across that boundary adds another request and still leaves the cost of loading the data unless ownership moves too.

This is a proposal against `05b7ebc`. Estimates assume one engineer familiar with Studio, an existing development environment and focused regression tests. A day means about eight hours. Estimates exclude release work and depend on the target checkout. Check for existing equivalents before scheduling any item.

[First week](#first-week) · [Measurements](#what-the-tests-show) · [Search](#search-and-indexing) · [Desktop](#desktop-and-startup) · [Other areas](#where-more-rust-might-help) · [Decision criteria](#how-to-decide)

## First week

| Order | Work | Effort | Reason to do it |
| --- | --- | --- | --- |
| 0 | Record the target build, search timings and query counts | 1–2 h | Separates waiting on the model from work on the UI thread. |
| 1 | Read one hash when one item changes | 1–3 h | Removes a table scan from a repeated background task. Lowest risk. |
| 2 | Show full-text results as they arrive | 4–8 h | The first change a person searching a large library is likely to notice. |
| 3 | Replace one file’s code index atomically | 1–2 days | Avoids partial search results after a failed write. First justified Rust change. |
| 4 | Update changed vectors in a loaded cache | 1–2 days | Do this if an edit makes the next search slow again. |
| 5 | Defer model warm-up on an unchanged library | 2–4 h | Try this if idle usage is a problem. Check for a slower first semantic query. |

**Day one.** Capture a baseline, land the small query change independently and start Spotlight. The first three rows total 6–13 hours. If there are only two hours, verify the query plan and implement the single lookup first.

**Then** finish the Spotlight tests and tackle index integrity. Rows 0–3 total 14–29 hours. Use the rest of the week to verify with realistic data. Pick at most one conditional task if its symptom reproduces. If shipping a build with eager editor startup, use the [desktop track](#desktop-and-startup) first when launch is the main complaint.

## What the tests show

Synthetic measurements on an Apple M3 Pro, 14 December 2026. Numbers are medians of three runs, each with three warm-up batches and seven timed batches. These isolate operations. They exclude native app startup, model inference, Tauri communication, disk latency and drawing results on screen.

| Operation | 1,000 items | 10,000 items |
| --- | ---: | ---: |
| Decode stored JSON byte arrays and copy into aligned vectors in WebKit | 22 ms | 211 ms |
| Rank the loaded vectors in WebKit | 0.28 ms | 2.85 ms |
| Rank the same vectors in an optimized Rust comparison | 0.39 ms | 3.97 ms |
| Serialized result of reading all hashes, in bytes | 129,334 | 1,293,334 |
| Serialized result of reading one matching hash, in bytes | 58 | 58 |

**Interpretation.** Decoding 10,000 vectors took about 74 times as long as ranking them in WebKit. The 54.6 MB of JSON represents 15.36 MB of packed floats. Total memory use needs a separate measurement. Both implementations returned the same top 12 in the same order. A direct port of the scoring loop has little upside in this workload. A native service could still help by keeping large vectors out of the webview entirely.

**Method.** Use the [vector codec](../../src/lib/vectorStorage.ts), [float conversion](../../src/lib/embeddings.ts) and [search loop](../../src/lib/semanticSearch.ts) with seeded normalized 384-float rows, about one quarter related to a fixed query. Use a 0.35 floor, double-precision accumulation and a stable full sort in both engines. WebKit 26.6 used precomputed query and cache inputs. Rust 1.95 used `-O` with resident data. At 10,000 rows the run medians ranged from 208–217 ms for decoding, 2.8–3.0 ms for WebKit ranking and 3.17–6.74 ms for Rust ranking. Runtime variability and differences in harnesses preclude a general language ranking.

For the hash test, use the [existing schema](../../src-tauri/migrations/0010_embeddings.sql) in memory with 36-character IDs, three entity kinds and 40-character hashes. Measure UTF-8 JSON result size before transport. SQLite plans changed from a scan to a primary-key lookup. Node timings varied considerably, so use row counts and payload size for the decision.

## Search and indexing

### 1. Read one hash

[After a note save](../../src/store/notesStore.ts), the [indexer](../../src/lib/embeddingIndexer.ts) waits two seconds after the last scheduled edit to that item. A single `reindexEntity` calls `listEmbeddingHashes` and constructs a map of the entire library. This cost happens in the background. The primary save has already completed.

Add `getEmbeddingHash(kind, id)` beside [`getCodeFileHash`](../../src/lib/db.ts). Bind the existing composite key and return `null` on a miss.

```sql
SELECT text_hash FROM embeddings WHERE entity_kind = $1 AND entity_id = $2
```

Change only the single-item path. Keep the bulk map for a full backfill. One SQL call remains one call, with at most one result row. No migration or new native command is needed.

**Check** identical IDs across different kinds, missing rows, changed text, unchanged text, disable during work and rapid saves. Confirm an unchanged item does no inference and that backfill still does one bulk read.

### 2. Show keyword matches sooner

[Spotlight](../../src/shell/Spotlight.tsx) displays local Fuse matches separately. Its Archives search waits 120 ms after typing. [Hybrid search](../../src/lib/searchHybrid.ts) then waits for both keyword and semantic work before showing archive hits. A controlled test supplied 12 keyword hits for 12 places. The function still started semantic work and held all hits until that work resolved.

1. Time the [caption freshness check](../../src-tauri/src/media_download/sidecars.rs) separately from the [SQLite full-text query](../../src/lib/db.ts). Keep both checks. Start by keeping the current delay so the first comparison isolates the change.
2. Expose an optional early-results callback for Spotlight. Filter for enabled apps, publish valid text hits and return immediately if 12 places are full. Otherwise fetch semantic matches and append unique, visible items. Time sparse queries too. If starting the model later hurts them, overlap the two requests while publishing keyword hits independently.
3. Preserve a selected item by stable key. Ignore callbacks from old queries, closed windows or disabled plugins. Keep `>` command mode separate. A failed model must leave text hits usable.
4. Keep the final-result contract for [Ask your Archive](../../src/features/notes/askArchive.ts) and the [sidebar](../../src/apps/archives/SidebarSearch.tsx), which defaults to keyword-only. Test duplicates, hidden chats, slow models, no matches and fast typing. Check [caption tests](../../src/lib/archiveCaptionSearch.test.ts) and [sidebar tests](../../src/apps/archives/SidebarSearch.test.tsx).

**Success** means a full page of visible text hits triggers zero semantic requests and remains usable with the model deliberately stalled. Measure keypress to first visible hit and to the final list separately. The [under-50 ms perceived target](../../AGENTS.md#quality-bar) cannot apply to archive results while a 120 ms delay remains. Measure local feedback independently. Then trial a shorter keyword delay while watching query count and typing latency.

### 3. Make code indexing atomic

[The code indexer](../../src/features/context/codebaseIndexer.ts) embeds chunks in batches of eight. Missing vectors can be skipped. [`replaceCodeChunks`](../../src/lib/db.ts) deletes the previous rows, then awaits one SQL call per insertion. Each chunk carries the [whole-file hash](../../src-tauri/migrations/0018_code_embeddings.sql). A partial set can appear up to date on a later sweep.

**Failure test.** Start with three old chunks and force a duplicate chunk index on the third insert. Separate statements left two new chunks, both with the new hash. A transaction kept all three old chunks. Successful replacement produced exactly three new chunks. The test used isolated SQLite statements. Only the derived index was affected.

- Validate a complete result for all expected chunks before publishing. An inference failure should retain the previous set for retry. Distinguish this from a genuinely empty file or intentional removal.
- Send one bounded request per file with the project, path, expected previous revision, new hash and rows. In Rust, validate input, use a single connection and transaction, reject stale replacements and roll back on error. Keep inference outside the write lock. Follow the transaction pattern in [`xdesign_state.rs`](../../src-tauri/src/xdesign_state.rs) with a dedicated command in [the integrated and Orion host](../../src-tauri/src/lib.rs).
- Preserve the current vector encoding. Invalidate the right project cache after commit. Verify rollback on insertion failure, incomplete batches, competing saves, project switches, empty files, deletions and retry. Update [database boundary tests](../../src/lib/db.vectorStorage.test.ts) and run focused native transaction tests for both affected targets.

**Value** comes from consistency even for small files. A 20-chunk replacement would also drop from 21 write calls to one. A transaction cannot repair a batch that arrived incomplete, so the validation belongs in the same change.

### 4. Keep a loaded cache useful after edits

Every successful single-item upsert or deletion [invalidates the cache](../../src/lib/embeddingIndexer.ts). The next [semantic query](../../src/lib/semanticSearch.ts) reads and decodes all vectors. A load already in progress can also republish an outdated array, and a rejected load can leave a failed promise in place.

First add a generation counter and clear pending loads safely on failure. Apply one committed change to an already loaded cache by kind and ID. Keep an unloaded cache lazy. Retain full invalidation for bulk changes and fall back to it on uncertainty. Test stale and failed reads, deletion during loading, edits under the same ID, corrupt rows and the [legacy byte representation](../../src/lib/vectorStorage.test.ts). Keep the project-specific code cache separate.

**Stop** if a warm search after editing now reads zero full vector tables, produces the same ordered results as a clean reload and meets the interaction budget. A slow first-ever query still needs separate diagnosis.

### 5. Avoid unnecessary background work

[Archives activation](../../src/apps/archives/pluginContributions.ts) schedules backfill after 1.5 seconds. The [backfill](../../src/lib/embeddingIndexer.ts) warms the [inference worker](../../src/lib/embeddingsWorker.ts) before checking hashes. For an unchanged library, try warming only when the first mismatch is found. Compare idle CPU and memory with the delay on the first semantic query. Revert if frequent early searches suffer. Keep cancellation, offline fallback and bounded backfill.

[Orion indexing](../../src/features/context/codebaseIndexer.ts) separately schedules a project sweep after four seconds. It calls [native file reads](../../src-tauri/src/fs_ops.rs) and hashes contents in the webview even for unchanged files. Count transferred bytes and worker time on a 1,000-file unchanged reopen and a 1% edit. If reading and transfer dominate, prototype bounded native hashing that returns only changes **in 2–4 days**. Preserve file filters, UTF-8 hash parity, project boundaries, deletion handling and cancellation. Skip this if model inference dominates. File timestamps alone can miss changes.

## Desktop and startup

Check the target tree first. These tasks apply where the older behavior remains. Keep optional apps enabled or disabled exactly as the user configured them.

| Symptom | Smallest change | Test before keeping it |
| --- | --- | --- |
| Palette activity writes window state | In [shell persistence](../../src/app/App.tsx), compare windows and focus before scheduling a write. **1–2 h** | Open and close Spotlight three times with no layout edits. Expect zero layout writes. Move, quit and restore a window. |
| Drag or resize stutters | Coalesce [drag](../../src/shell/useDraggable.ts) and [resize](../../src/shell/WindowFrame.tsx) to one bounds update per animation frame. **4–8 h** | Flush the final pointer position, test all resize handles and compare frame times against the 60 fps goal. |
| Slow launch without a code editor | Group [startup settings](../../src/app/App.tsx) reads, then separately defer [Monaco initialization](../../src/main.tsx) to the first consumer. **1–2 days** | Compare blank workspace and restored code sessions. Include first edit, local [language workers](../../src/lib/monacoRuntime.test.ts), inline completion and FX shader editing with Orion disabled. |
| Hidden activity or battery drain | Count idle requests and hidden rendering before gating any source. **2–4 h to trace** | Check connected and disconnected services, sleep, resume and restored focus. Compare CPU, wakeups and energy in a fixed session. |

Keep the [pre-migration backup](../../src-tauri/src/db_backup.rs) and first-launch defaults. Start the native launch timer at process creation. Break out backup, webview startup, JavaScript, database hydration and time to first accepted input. Check for work shifted to the first edit.

## Where more Rust might help

Estimates below cover an experiment, with a separate decision before production work. A useful native boundary takes a compact request, owns the expensive work and returns a compact result. Passing entire documents or thousands of vectors to Rust for each interaction would keep the transfer cost.

| Area | Easiest next step | Decision |
| --- | --- | --- |
| Large-library semantic search | Test a persistent worker or a native cache after steps 2 and 4. **3–5 days** for one prototype | If decoding and transport still stall the UI, send one query vector and return ranked IDs and scores. Test 1k, 10k and 50k rows. Keep legacy reads, text fallback, result parity and a memory limit. |
| XDesign saves | Time [snapshot creation](../../src/apps/xdesign/projectsStore.ts), [JSON encoding](../../src/lib/db.ts), transport, [native history](../../src-tauri/src/xdesign_history.rs) and registry writes separately. **3–5 h** | Try skipping identical revisions if duplicate work dominates. Only consider a new format if real edits still stall. Preserve retry, quit protection, checkpoint restore and newer edits. |
| Photo and media | Trace a large import, repeated edits and export. Inspect [Photo requests](../../src/apps/xdesign/photo/runtime.ts), [native preview jobs](../../src-tauri/src/xdesign_photo_preview_jobs.rs) and [file ingest](../../src-tauri/src/asset.rs). **4–8 h** | Most heavy work here already runs natively. Reduce duplicate previews or copied pixels first. Check peak memory, undo, cancellation, image fidelity and output before extending native processing. |
| Design and FX | Profile [OpenPencil input](../../src/apps/xdesign/pencil/CanvasHost.ts) and [WebGL2 passes](../../src/apps/xdesign/fx/compositor.ts) separately. **4–8 h** | Cull unnecessary work first. Only move a repeated CPU calculation if it causes missed frames. Keep pointer and frame updates local. GPU saturation needs fewer or cheaper passes. |
| AI and Rosie | Replay a recorded synthetic stream. Time [dispatch](../../src/features/agents/dispatchSend.ts), [native execution](../../src-tauri/src/runtime/), first provider event, [delivery](../../src/app/EventBridge.tsx) and paint. **3–5 h** | Batch excessive visual updates if local rendering lags. Preserve the first token, event order, final flush, permissions, cancellation and per-chat isolation. Provider wait will remain. |
| React, menus, settings and editors | Keep the current stack. Trace a specific interaction only if it feels slow. | Limit broad subscriptions or avoid unnecessary mounts. A rewrite would require rebuilding editor behavior and testing accessibility, focus and keyboard interactions without a measured payoff. |

In an isolated WebKit test, encoding roughly 1, 5 and 10 MiB of synthetic ASCII layer objects took 0.4, 2 and 4 ms respectively. These timings cover `JSON.stringify` alone. They give no reason to replace XDesign storage before timing real documents and recovery.

## How to decide

1. Record the target commit and plugin set. Use a disposable profile, equivalent data and the same device, power mode and build type. Record cold launch, warm use, first search, repeated search and search after an edit separately. Keep content out of timing logs.
2. Alternate baseline and candidate builds over at least ten paired launches. For interactions, collect at least 100 samples per workload and report median and p95. Track main-thread stalls, bytes and calls across the native boundary, and peak and settled memory across the host, web content, workers and graphics processes. Avoid double-counting shared pages.
3. **Proposed thresholds for a larger port.** Investigate repeated UI tasks over 16.7 ms at 60 Hz. Require evidence that the candidate owns the delay. Prefer the simpler implementation unless a prototype saves at least 20 ms and 20% at p95 on the affected interaction, or materially reduces sustained memory pressure on a representative workload. A reproducible integrity failure justifies a transaction independently of speed.
4. Require equivalent results, recovery and permissions. Keep changes separately reversible. Test actual desktop behavior on each [affected target](README.md#build-targets) before release. Use [focused checks](../repo-map.md#focused-checks) while iterating.
