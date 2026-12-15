# Better code context and clearer task results in Orion Studio

> Historical design notes from December 14. See [the current implementation](../architecture/system-design.md#code-context-and-verification) for the beta.

December 14, 2026 · `validation/alpha-2026-09-14` · working copy at `619e813` including local changes

**Start with two changes.** Check that automatic snippets still belong to the file revision Orion indexed. Show Rosie's project check results next to the run status. Both reuse data Studio already has. Then give the coding tools a way to find and read a declaration anywhere in a large file.

Studio already has a [recoverable agent runtime](../alpha/ai-orchestration-review.md#harness-v1-closeout), project binding, stored file revisions, local embeddings and provider usage totals. Keep those systems. Neither upstream service is required for the changes below.

## 1. Check the revision before attaching code

SDL-MCP uses [content identities within a session](https://github.com/GlitterKill/sdl-mcp/blob/2a20acbd283a5edf8290fb217eee0ecff86b31f5/src/mcp/session-delta.ts) and [versioned symbol summaries](https://github.com/GlitterKill/sdl-mcp/blob/2a20acbd283a5edf8290fb217eee0ecff86b31f5/docs/feature-deep-dives/iris-gate-ladder.md). Orion can use the same principle with its existing index.

[SQLite already returns a file hash](../../src/lib/db.ts#L1155) with each chunk. [Search](../../src/features/context/codebaseIndexer.ts#L277) drops it, then [automatic context](../../src/features/context/contextProviders.ts#L206) applies the old coordinates to the latest disk contents. That affects [editor chat](../../src/apps/orion/OrionClaudeRail.tsx#L107) and [inline edits](../../src/features/inlineEdit/InlineEditSession.tsx#L164). Rosie's delegated coding task has a separate path.

**Reproduction.** In a deterministic fixture, the index matched the timeout setting on line two. After a header was inserted, line two contained only a comment. Orion attached the comment with the old match label. Two matches from a single file also triggered two reads.

**Tested patch.** Preserve the indexed hash in each hit. Read and hash each file once per request. Only include ranges that match the snapshot. Four new tests failed on the original code and passed with the patch. The patched run passed 31 tests across seven files, including the four new cases. The fixture uses real scoring, hashing and context assembly with controlled vectors, database rows and disk reads. All three patch files passed targeted TypeScript diagnostics. I stopped the full typecheck after six minutes under memory pressure.

The patch is separate from the checkout. It changes no dependencies, tool grants or database schema. A changed file may contribute fewer snippets until reindexing. It uses saved disk contents and leaves unsaved buffers, manual attachments and refresh timing alone. Before shipping, verify an actual save followed immediately by chat, then check that the next request after reindexing includes the new lines.

## 2. Show whether saved changes passed checks

ARTEX [links conclusions to recorded evidence](https://github.com/BaaRai/ARTEX/tree/54e77fb04cfa10d0d614d4a011129c73f0d08ddf#how-it-works). Apply that idea to the distinction between finishing a run and validating the result.

[Orion records check results and clears them after an edit](../../src/features/rosie/codeTask.ts#L133). [Delegated work](../../src/features/rosie/rosieStore.ts#L868) and [scheduled work](../../src/features/rosie/scheduledTaskWork.ts#L64) can both finish successfully after a file is saved even when a script failed or never ran. The [task label](../../src/features/rosie/taskPresentation.ts#L20) describes the run. The detailed report already describes the checks.

| Simulated run after a save | Saved task state | Current code card | Proposed detail beside Completed |
| --- | --- | --- | --- |
| Test exited 0 | done | Completed | 1 check passed |
| Test exited 1 | done | Completed | Test failed · exit 1 |
| No test executed | done | Completed | No checks run |

Three offline probes exercised the scheduled workflow, code task handler and code card formatter with simulated tools and model. They did not run a project script or render the desktop.

Keep completion and verification separate. Derive the detail from structured checks. Use the saved [file revision](../../src/features/rosie/workVersion.ts#L49) and existing [file comparison](../../src/features/rosie/codeTask.ts#L66) to mark later changes for review. A page returning HTTP 200 establishes reachability only. Missing evidence should never produce a passing badge.

## 3. Let Orion reach code beyond the first page

[SDL-MCP's staged retrieval](https://github.com/GlitterKill/sdl-mcp/blob/2a20acbd283a5edf8290fb217eee0ecff86b31f5/docs/feature-deep-dives/agent-context.md) gives the model a location and short description before it requests source. Start with exact identifiers and bounded reads. Full graph indexing can wait.

Orion [searches paths and reads a prefix](../../src-tauri/src/mcp_server.rs#L1658). [Rosie's project tools](../../src-tauri/src/rosie_code.rs#L496) call those same helpers. The reader accepts a path and returns up to 65,536 Unicode characters. It has no offset. Repeating the read returns the same prefix.

I compiled the current Rust reader in isolation and ran it over 2,539 TypeScript, TSX and Rust files under `src` and `src-tauri/src`, including tests and local additions. **23 files were truncated.** The following deliberately selected examples show what gets cut off.

| Declaration | Last line reached by prefix | Declaration line | Bytes in a simulated 25-line excerpt |
| --- | ---: | ---: | ---: |
| [tool_read_note](../../src-tauri/src/mcp_server.rs#L1385) · control | 1,635 | 1,385 | 804 |
| [read_tool_file](../../src-tauri/src/mcp_server.rs#L1671) | 1,635 | 1,671 | 1,128 |
| [XDesignCanvasPreview](../../src/apps/xdesign/Canvas.tsx#L2030) | 1,878 | 2,030 | 1,114 |
| [FxEditor](../../src/apps/xdesign/fx/FxEditor.tsx#L1734) | 1,564 | 1,734 | 1,245 |
| [cycleCropGuide](../../src/apps/xdesign/photo/PhotoStudio.tsx#L536) | 530 | 536 | 4,259 |

Each simulated window started at a known match and was capped at 8 KiB. This measures reach and excerpt size. It says nothing about the model's ability to find a symbol, complete an edit or save tokens across a real task.

**Implementation order**

1. Extend the current read schema with optional line and byte bounds. Preserve existing path-only behavior and each route's project constraints. Return the actual interval, revision and continuation when a window is requested. Test Unicode, long single lines, changed files and end of file.
2. Offer an explicit identifier lookup returning path, line, declaration and revision. Require read permission for source snippets. A filename search grant alone should continue to expose paths only. Keep delegated work bound to the named project, even when a different editor is active.
3. Combine exact matches and semantic hits under one response budget. Include test references for debugging. Suppress repeated content only when the earlier text is still available in the same conversation context. Re-send it after compaction or a new session.

## 4. Keep native runs from wasting their remaining turns

The [native API loop](../../src-tauri/src/runtime/mod.rs#L323) allows 24 model rounds. Each request carries the accumulated working messages. [Resumable snapshots](../../src-tauri/src/runtime/journal.rs#L306) have a separate 4 MiB ceiling. Studio already counts provider tokens. The missing information is which parts of each request are growing.

- **Measure first.** Adapt ARTEX's [request size measurements](https://github.com/BaaRai/ARTEX/blob/54e77fb04cfa10d0d614d4a011129c73f0d08ddf/docs/context-telemetry.md) to local diagnostics. Count bytes for instructions, tool definitions, messages and images. Identify tool results within messages, count them once and keep content out of diagnostics. Track snapshot size separately from provider usage.
- **Detect a stalled run.** Adapt [repeated failure detection](https://github.com/BaaRai/ARTEX/blob/54e77fb04cfa10d0d614d4a011129c73f0d08ddf/agent/failloop.go) to confirmed deterministic errors. After three identical failures with the same input and unchanged state, ask the model to change approach. Clear the count on success or a relevant edit. Exclude transient errors, user steering and uncertain writes. Preserve every call and result pair through resume.
- **Reserve a final response.** Borrow [nested budgets](https://github.com/BaaRai/ARTEX/blob/54e77fb04cfa10d0d614d4a011129c73f0d08ddf/agent/budget.go) for Rosie workflows. Leave room to report saved files, outstanding checks and the reason work stopped. Start with a tool-free last round in the native loop. External CLIs own their internal loops, so apply only the controls Studio can actually enforce there.

## Packaging and decision

[ARTEX](https://github.com/BaaRai/ARTEX/blob/54e77fb04cfa10d0d614d4a011129c73f0d08ddf/LICENSE) uses AGPL-3.0. [SDL-MCP's community terms](https://github.com/GlitterKill/sdl-mcp/blob/2a20acbd283a5edf8290fb217eee0ecff86b31f5/LICENSE) allow internal use and require a separate license for commercial distribution. Its [package](https://github.com/GlitterKill/sdl-mcp/blob/2a20acbd283a5edf8290fb217eee0ecff86b31f5/package.json) requires Node 24 or later. [Studio](../../package.json) supports Node 22.13 and later, and [its native API route](../../src/features/agents/runtimeTools.ts#L16) currently accepts only Orion MCP tools. Implement the small features directly. A separate SDL-MCP trial would make sense later if measured cross-file retrieval still misses necessary callers or tests.

The source review used the linked upstream revisions. No upstream code was copied into Studio. Neither service was installed or run.
