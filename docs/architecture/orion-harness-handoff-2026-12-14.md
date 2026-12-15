# Orion Studio agent harness • Implementation handoff

> Historical design notes from December 14. See [the current implementation](../architecture/system-design.md#code-context-and-verification) for the beta.

Prepared December 14, 2026 · Five changes · Local implementation and verification

**Goal** — Orion should give its coding agent the right code, show what Rosie actually verified, and finish long runs with an accurate account of the work. Implement all five changes in the existing Studio harness. Keep each change independently testable. Start with the two P0 items.

| Order | Priority | Deliverable | Completion signal |
| --- | --- | --- | --- |
| 1 | P0 | Fresh automatic code context | An edit cannot put unrelated lines into a prompt under an old match |
| 2 | P0 | Verification beside task status | The user can distinguish passed, failed and absent checks at a glance |
| 3 | P1 | Symbol lookup and bounded reads | Both direct Orion and Rosie can reach a declaration beyond the current cutoff |
| 4 | P1 | Repeated failure handling | A fourth identical deterministic failure is prevented without replaying edits |
| 5 | P2 | Context diagnostics and shared budgets | A multi-stage task respects a shared allowance and reports unfinished work |

## 1 • Match snippets to the indexed revision

**Entry points** — `src/features/context/codebaseIndexer.ts` → `contextProviders.ts` → `src/apps/orion/OrionClaudeRail.tsx` and `src/features/inlineEdit/InlineEditSession.tsx`.

The stored chunk already has the hash from `hashText`. Carry that value through the vector cache and search result. Resolve one saved snapshot per distinct path per request. Drop unreadable or mismatched ranges. Preserve valid hits in rank order, pinned attachments, visible context receipts and inline exclusion of the current file.

The prototype deliberately skips stale hits until indexing catches up. Verify that the normal save path actually restores the hit. If external changes leave a permanent miss, reuse the existing debounced indexer with the original project identity and root. Avoid a synchronous project scan or attaching unrequested unsaved buffers.

**Acceptance** — Pass the four regression cases in the patch. Insert a header, send immediately, then send after reindex. Inspect the assembled request and displayed receipt both times. A warm vector cache must recheck disk. A project switch or cancellation during lookup must not dispatch stale context. Cover chat and inline edit separately.

## 2 • Separate run completion from project checks

**Entry points** — Under `src/features/rosie/` inspect `codeTask.ts`, `rosieStore.ts`, `scheduledTaskWork.ts`, `scheduledResearch.ts`, `taskPresentation.ts`, `workVersion.ts` and `Rosie.tsx`.

Keep the existing run state and retry controls. Add one shared formatter for structured check evidence. Use it in `TaskHeader`, `ScheduledResearchCard` and Recent tasks. Scheduled rows need safe decoding of `payload_json`. Treat task answers as prose. Never infer success from model text, a saved file or a successful HTTP preview.

| Evidence at the last saved revision | Suggested visible detail |
| --- | --- |
| Two scripts passed | 2 checks passed |
| One of two failed | 1 of 2 checks failed · test exited 1 |
| Explicit empty check list | No checks run |
| Missing or malformed legacy evidence | Checks unavailable |
| Later change, missing file, unsaved buffer or pending write | Needs review |

Use the newest result per script. Keep invalidation on subsequent writes. Reuse `codeWorkVersion` and `checkCodeOutputs`. Label historical checks as belonging to the saved revision. Confirmed changes override any current-success indication. Keep the list fast by avoiding a workspace scan on render.

**Acceptance** — Adapt the supplied `verificationProbe.test.ts` into regression tests for the new detail. The old probe documents the ambiguity. Cover pass, failure, mixed, absent, malformed, edit after check, repeated script and restart. Verify delegated and scheduled flows in chat and Recent tasks. Check narrow widths and accessible text. Leave unrelated task types unchanged.

## 3 • Find a symbol and read the relevant lines

**Entry points** — `src-tauri/src/mcp_server.rs` defines the direct schema and reader. `rosie_code.rs` clones the schema and dispatches delegated reads separately. Follow `src/features/rosie/codeTask.ts` through `codeTaskRuns.ts` and `src/app/EventBridge.tsx`.

1. Preserve the path-only response, including its 65,536-character cap. Add an explicit range mode to both read paths. Use one-based lines, bounded UTF-8 bytes and a response containing the actual range, revision, truncation and a continuation that always advances. Handle oversized lines without splitting a code point. Reject stale continuation requests.
2. Support project-scoped exact identifier lookup. Start with TypeScript, TSX and Rust. Return compact matches with path, line, declaration and revision. Prefer definitions, report ambiguity and label plain text fallbacks. Use the bound project even when its editor is inactive. Return a bounded excerpt on demand. A practical starting point is 25 lines and 8 KiB per excerpt. Keep the limits configurable in code.
3. Keep path-only search grants path-only. Enforce read permission on lookup at dispatch and in the advertised tools. Check `mcp_grants.rs`, `runtime/policy.rs`, `runtime/tools.rs`, `src/features/agents/runtimeTools.ts` and the delegated aliases. Preserve disabled-plugin behavior, project boundaries and existing CLI policy. Native `Request::binding` hashes tool definitions. Test older interrupted runs and give a clear recovery message for incompatible bindings. Never bypass a mismatch.

**Acceptance** — Find `read_tool_file`, `XDesignCanvasPreview`, `FxEditor` and `cycleCropGuide` by name without supplying their line numbers. Read each declaration through both routes. Retain `tool_read_note` as an early-file control. Add generated fixtures for Unicode, CRLF, end of file, duplicate symbols, stale revisions, denied reads and the wrong project. Measure actual response bytes. The bundled historical probe only demonstrates the prefix limitation.

## 4 • Break deterministic failure loops

**Entry points** — `src-tauri/src/runtime/mod.rs` in `drive`, plus `runtime/policy.rs`, `runtime/journal.rs` and `runtime/provider.rs`. Studio owns this loop on native API routes. External CLIs own their internal retries.

Count confirmed deterministic failures per turn by tool, canonical arguments and stable error category within the same relevant workspace state. Use structured outcomes before converting them to display strings. Use three matching failures as the initial threshold. Feed a concise correction back to the model after the third. Block the next identical dispatch while allowing a different approach. If the run continues repeating, finish with a clear explanation.

Reset on success, relevant state change or revised instructions. Exclude transient network errors, cancellation and skipped calls. Uncertain side effects still require review immediately. Keep exactly one matching result for each tool call, including suppressed calls, and no phantom in-flight writes. Restore the guard on resume without counting replayed results twice.

**Acceptance** — Script interleaved failures, reordered JSON keys, success between retries, distinct errors, edits, steering, cancellation, restart mid-batch and an uncertain write. Assert actual dispatch counts and ordered call IDs across OpenAI Chat, Responses and Gemini fixtures.

## 5 • Measure request size and share a workflow budget

**5a • Diagnostics.** Measure the outgoing native request by round after provider formatting. Track UTF-8 bytes for instructions, schemas, messages and images. Treat tool results as a subset of messages. Keep categories disjoint when totaling. Record snapshot size separately against the current 4 MiB recovery threshold. Expose a compact last-run breakdown through the existing usage detail. Store only bounded counts and identifiers. Keep prompts, arguments, results, paths and image data out of diagnostics. Keep provider-reported tokens independent from byte estimates. Missing measurements remain unavailable.

Trace `src-tauri/src/runtime/{mod,openai,responses,gemini}.rs` → `src/app/EventBridge.tsx` → `src/store/providerUsageStore.ts` → `src/features/agents/providerUsage.ts` → `src/shell/notch/monitorCells.tsx`. Preserve deduplication of cumulative usage reports and backward compatibility with saved history.

**5b • Budgets.** Start with Studio-controlled model calls. Reserve the final round within the existing 24-round native ceiling for a tool-free report. Reject unexpected tool requests in that round. Preserve valid provider history and original grant bindings. Report saved artifacts, checks, unfinished work and why the run stopped. Keep partial outcomes distinct from verified success.

Carry one shared allowance across Rosie’s Archives-to-Orion and website workflows, including scheduled equivalents where supported. Use a stable workflow ID across child chat IDs. Inspect `src/features/agents/{agentTurn,textCall,dispatchSend,workflowTasks}.ts` and `src/features/rosie/{archivesResearch,websiteWorkflow,scheduledTaskWork}.ts`. Persist remaining allowance with existing checkpoints. Charge actual dispatches once, including retries. A replayed receipt consumes nothing. For CLI connectors count only launches Studio can observe. Leave monetary ceilings and arbitrary new global token limits out of this pass.

**Acceptance** — With a tiny test allowance, spend one call in research, restart, finish within the remaining calls and retain a final summary. Verify two simultaneous workflows remain independent. Cover missing usage, repeated stream totals, large FX images, a near-limit snapshot, cancellation and a provider asking for a tool during wrap-up. No task should restart completed edits to recover a summary.

## Verification and return

Run focused tests after each change. The packet includes `CHECKS.md` with exact commands and earlier results. Add tests for new behavior alongside the existing suites. Use a rebuilt local binary for native policy checks. Exercise one offline desktop scenario from save through retrieval, delegated edit, failed check, corrected check and restart. Keep native, scripted and connected results distinct.

Report a five-row checklist with files changed, evidence, remaining gaps and the commands run. Update `PROGRESS.md` as required by the checkout. A passing prototype, a simulated line range and a successful provider exit each prove different things. Mark any missing integration evidence explicitly.
