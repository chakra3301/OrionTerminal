# Studio AI review and first FX delivery

November 17, 2026 · `validation/alpha-2026-09-14` · local, uncommitted.

The target is Rosie as the studio organizer, with a specialist for each app and project. Specialists should produce editable artifacts, inspect their work and exchange useful context through Rosie. The initial audit focused on FX Assist.

## Harness verification and launch checklist · November 23

A connected ChatGPT subscription recovered stopped runs through Rosie and the Design Partner canvas dispatcher after restarting the isolated Mac app. Each recovery used the original Codex session and turn and kept one visible copy of the prompt. Design Partner checks the original project and page before offering recovery. FX can continue from its saved scene or use API recovery. See [FX Assist Codex recovery](#resume-fx-assist-in-codex--november-23) for the post-v1 work on exact session recovery.

Rosie, Archives, Design Partner and FX Assist can branch a completed reply. Each branch keeps the messages up to that reply and starts a fresh model session. FX branches edit the original scene. Fresh app requests prioritize relevant older excerpts within a bounded context. **Steer this run** becomes available when a supported API run is ready. An applied instruction appears in the conversation. An instruction that never reaches the model returns to the composer. The isolated Mac app reopened a Rosie branch. Rosie, Archives chat, the Design Partner canvas dispatcher and FX Assist applied steering against a scripted API and restored the original prompt and correction.

Rosie can run two independent scheduled jobs at once. Jobs on the same Orion or XDesign project wait for the active job to settle. Scheduled and delegated work checks the selected model and account before using a native subscription route. An account mismatch stopped Codex before launch in the Mac QA app. When a name matches several projects or FX boards, Rosie asks which one to use before sending the original brief. Recent tasks includes work started directly in EMP when its plugin is available. **Open in app** goes to the exact EMP chat, where its controls are available.

Website **Check linked work** verifies cited Archives items, published image contents, editable artboards, FX and the saved Orion page. Changed or missing sources flag dependent outputs for review. Reusable feedback on Rosie-delegated and scheduled Archives, FX, Orion and website results references the saved revision in Shared Memory. Recall checks both the saved result and the original feedback.

### Harness v1 closeout

1. **Task history.** Recent tasks shows direct, delegated and scheduled work with its state and a link back to the originating conversation. It includes Rosie, Archives, Orion, Design Partner, FX Assist and EMP. It shows the latest run in each focused conversation and can reopen saved focused conversations without a retained connector receipt. EMP owns its task controls.
2. **Two Rosie workflows.** One brief can build a website using Archives, XDesign, FX and Orion. One brief can also research Archives and update a named Orion project. Rosie asks which folder to use when the target is ambiguous. The Mac coding scenario restarted after Archives confirmed its result and then wrote exactly one file in the selected Orion project. It ran the project’s test and verified the saved file’s revision. Archives ran once. The shared scheduler supports two independent jobs and serializes jobs for the same Orion or XDesign project.
3. **Results and feedback.** Rosie links to cited Archives sources, saved Orion files, editable XDesign and FX work, and the published preview where the task produces them. Result checks report later changes or missing inputs and flag affected work. Direct Archives, Orion and Design Partner feedback links to the saved reply and its tool results. FX Assist also records the scene revision for a confirmed live reply. Delegated and scheduled feedback links to the saved work revision. Removing feedback or withdrawing its source removes it from recall.
4. **Capabilities and recovery.** Studio model selectors show image support, app access and available recovery controls. Rosie shows the connections for the specialists in a recognized brief. Stop, saved resume, reply branches and live corrections are available on eligible routes. An uncertain write or FX action pauses for review. Scoped FX continuation uses the saved scene and checks the original binding where the connector supports it.
5. **Mac acceptance.** Fresh onboarding, automatic Wiki capture and recall, long Rosie chats, and website recovery were verified with connected Codex. The Archives-to-Orion workflow passed on a fresh Mac profile against a scripted API through the native task runtime. After restart it flagged an edited source and an edited Orion file, and withdrawn feedback stayed out of recall. The production frontend build, native debug build and 318 focused frontend tests passed.

The agreed post-v1 work covered exact Codex session resume for tool-scoped FX and live configured API onboarding and billing verification. [Launch checklist](../../../output/orion-alpha/orion-alpha-launch.html) · [Mac coding workflow](../../../output/orion-alpha/xdesign-closeout/harness-v1/checks.json) · [Mac connector and task controls](../../../output/orion-alpha/xdesign-closeout/harness-closeout/checks.json) · [Mac Wiki and website recovery](../../../output/orion-alpha/xdesign-closeout/rosie-mac-onboarding-and-recovery/checks.json) · [Mac long chat](../../../output/orion-alpha/xdesign-closeout/rosie-long-chat/checks.json)

### Resume FX Assist in Codex · November 23

For a qualifying FX Assist turn on Codex CLI 0.169.0, open the original scene or Infinity board from **Recent tasks** and choose **Resume saved run**. Studio checks the original account, model, instructions, working directory and FX grants before reopening the saved session. The session keeps its read-only sandbox and its scene tools. If the FX conversation and Codex journal disagree about a tool result, Studio holds the edit for review.

An isolated Mac build used the installed Codex CLI with a scripted local model. FX Assist inspected a standalone scene and saved a gradient. The test stopped the run, restarted Studio and confirmed the sibling scene had no resume action. Recent tasks identified the saved request and FX Assist completed it in the original Codex session. The scene kept one copy of the gradient and the conversation kept one copy of the prompt. [Mac recovery checks](../../../output/orion-alpha/xdesign-closeout/fx-codex-resume/checks.json)

### Verify API usage and billing · November 23

Studio now retains provider-reported totals and cached input when OpenAI-compatible and Gemini API streams supply them. The usage monitor also shows cache writes when the provider reports them. The chat views label dollar amounts as estimates.

An isolated Mac build completed one request against a scripted local provider. The usage monitor showed 1,200 input tokens, 12 output tokens, 1,024 cached input tokens and 128 cache writes. Studio counted the repeated usage report once and restored the same record from SQLite after restart. [Mac API usage checks](../../../output/orion-alpha/xdesign-closeout/api-billing/checks.json)

The installed and validation Mac profiles have no enabled metered API connection. Live billing still needs one short request through a configured provider, followed by a comparison with its API project’s usage and spend in the same UTC window. ChatGPT subscription billing is managed separately from OpenAI API billing. [OpenAI billing guide](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform) · [Review API usage and costs](https://help.openai.com/en/articles/10478918-reviewing-api-usage-and-costs)

## Rosie’s Archives Wiki · November 23

Open **Archives → Brain → Wiki** to see named facts Rosie saved from completed conversations. New chats can add topics automatically through local processing. Each topic links back to its source, and a correction to the same topic can replace the earlier fact. **Pause capture** stops future local additions. **Added notes** keeps sources you choose to include, and **Remember site decisions** still creates an editable Archives note. [LLM Wiki](https://github.com/nashsu/llm_wiki) · [Pi project memory](https://github.com/XYenon/pi-project-memory#features)

Optional model enrichment uses the Archives model selected in Studio. It processes up to four changed sources per background call, using short excerpts from notes and new user and assistant messages. It drops temporary conversation excerpts after processing. Changes, exclusions and deletions affect future recall. Rosie searches Wiki topics locally and includes up to three matches in a 2,400-byte packet on the normal chat request. The full conversation stays saved and visible.

An empty Mac profile went through Studio’s standard welcome and selected the built-in ChatGPT subscription connection. A first Rosie chat automatically created an Archives Wiki topic with one model call for the chat and zero extra calls for capture. After restart, Rosie answered from a new conversation and linked to the original one. The Wiki added 378 bytes to that request. Deleting the source chat removed its finding from future Wiki retrieval. Focused tests cover correction, source exclusion and pause. Earlier Chromium checks verified optional enrichment and recall after reload.

## Long conversations in Rosie · November 23

Rosie saves the full chat and reopens the active conversation after a restart. For each turn, she sends a bounded window of recent messages and looks locally for older exchanges relevant to the question. Related Wiki and Shared Memory entries are retrieved separately when available.

An isolated Mac profile used saved transcripts with 4, 40 and 200 exchanges. The same live question recalled an exact decision from the first exchange in all three. The 40- and 200-exchange transcripts sent 15,133 bytes each from Orion and returned 20,650 input tokens each from the Codex connector. First text arrived in 3.4 to 5.5 seconds across the three requests. After restart, Rosie reopened the 200-exchange chat in 1.5 seconds and answered a follow-up from that thread. All 404 messages remained saved after the follow-up. The local assembler also kept the same recent-history and recall sizes at 1,000 seeded exchanges.

The Mac run measured four live requests. Codex reported input, cached and output token counts. Dollar spend remains unverified for configured API routes. [Long chat verification](../../../output/orion-alpha/xdesign-closeout/rosie-long-chat/checks.json)

## Rosie learns from conversations · November 20

**Learn from conversations** is on by default. Say “I prefer short answers” in a normal chat and a future request can use that preference. Give a repeatable correction such as “That didn’t work. Next time, use sentence case for headings.” Rosie updates the matching learned topic. A preference learned in Rosie can follow you across Studio. A preference learned inside an app stays scoped to that app by default, and saying “across all Studio apps” shares it with the other Studio apps.

The learning rules check the user's original message for a standing preference or actionable feedback after a reply. They require a reusable topic and filter out one-off requests, pasted material and operational instructions. Rosie stores the short preference and where it was learned. The evaluation borrows Hermes’s feedback and validation pattern and applies it to personal preferences and working habits. Learning runs locally. The configured AI model receives only relevant saved entries as part of the usual request. [Hermes Agent Self-Evolution](https://github.com/NousResearch/hermes-agent-self-evolution)

Open **Shared Memory** in Rosie to see what was learned, remove an entry or pause learning. Previously saved entries are still available while paused. **Advanced** keeps the individual entry editor, app scope, source links and Archives passage picker. A manual entry takes precedence over an automatic update for the same topic and scope. Removing a learned entry keeps the same wording from being learned again when repeated.

The browser fixture used the production panel, dispatch and memory code with disposable SQLite and a stub model connector. The preference taught in Rosie reached Orion, a correction replaced it across reload, and the pause switch prevented a later update. In the fresh Mac profile, a normal Rosie conversation updated the response-length preference to revision two. Orion’s connected specialist explicitly applied the corrected preference. The focused tests also cover relevance, scope, manual precedence and forgetting. [Automatic learning checks](../../../output/orion-alpha/xdesign-closeout/rosie-automatic-learning/checks.json)

## Shared Memory across apps · November 20

Open an Archives note and use **More → Add to Shared Memory**. Pick a passage, give it a topic you would use in a brief and choose which apps can reuse it. Under **Advanced** in Rosie’s **Shared Memory** panel, you can also add your own preference, open the original note, edit the topic or scope, or remove the entry.

The relevant foreground requests in Rosie, Archives chat, Design Partner, FX Assist and Orion look up matching memories. Rosie’s FX and coding delegations use the named project when matching. Website design and implementation stages use the brief. **EMP delegations only** lets an approved entry follow a task Rosie sends to EMP. Up to four relevant entries are supplied to the handling model with their sources. The memory pool stays local and does not run background model calls. Past replies and any content already sent to another app remain in that app’s history.

**Check sources** shows changed or deleted passages and flags different contents with the same topic and scope. Changed, deleted and conflicting entries are withheld from later recall. To correct a note-based memory, update the note and approve the new passage. A scope applies to an app or the Studio apps collectively. A narrower scope can override a Studio-wide entry with the same topic. The working record retains a source pointer and content hash for Archives passages, plus timestamps and a revision number.

In Chromium with an isolated SQLite database, an approved passage was selected, recalled for FX and Orion, and reopened after reload. Editing it withheld the previous content and a new approval supplied only the new text. Source deletion and memory removal stopped recall and persisted across reload. Focused dispatch tests checked scope and that the old connector session does not supply withdrawn memories. Connected-model acceptance in the installed Mac app remains open. [Shared memory checks](../../../output/orion-alpha/xdesign-closeout/rosie-shared-memory/checks.json)

## Rosie delegates to EMP · November 20

Choose **Delegate to EMP** in Rosie, then enter an existing EMP agent, an existing EMP project, and the task. For example, `/emp "Writer" in "Studio": Draft the project brief`. EMP opens a normal chat using that agent’s existing profile. Rosie shows the project, chat title, progress, and the latest reply. Use **Open EMP** to find that chat by title or respond to a question from the agent.

**Stop EMP task** asks EMP to interrupt that chat. **Resume in EMP** continues in the same conversation with the work already on disk. After a Studio restart, **Check progress** reconnects to the saved chat ID. If EMP never returns a chat ID, Rosie prompts you to check EMP’s recent chats for the brief. Studio’s shared context includes the agent, project, status, and chat ID from recent linked tasks in the current Rosie conversation.

An isolated EMP daemon running Codex with GPT-5.6 Sol verified that a job wrote a checkpoint in the selected project, kept running when the client disconnected, stopped through EMP, and resumed in the same chat. The final file kept the checkpoint and added the completion line. [EMP acceptance checks](../../../output/orion-alpha/xdesign-closeout/rosie-emp-delegation/checks.json)

## Rosie researches Archives · November 20

Choose **Research Archives** in Rosie or type `/archives` followed by a project name or question. The Archives specialist searches saved notes, media, and mood boards. It uses the model and instructions selected for Archives and returns numbered source buttons that open the original records. Media findings use the names, formats, and descriptions saved in Archives.

**Use in website** and **Use in coding task** attach the cited sources to the next brief. You decide what the receiving app should make or change. Rosie checks that the cited excerpts still match before handing them over. Website designs can reuse the original attached image by its Archives ID. The finished report stays in the conversation, and interrupted research can be retried from there.

In the isolated macOS app, GPT-5.6 Sol cited the Lunar Observatory note, image, and mood board. Each citation opened its original. Orion used the attached material to write a project file, passed its existing test, and verified the live preview. XDesign and the Orion website reused the original photograph with an identical SHA-256 hash. Remember site decisions saved an Archives note. After restart, Rosie restored the original links and retrieved the approved headline and motion from that note. [Archives acceptance checks](../../../output/orion-alpha/xdesign-closeout/rosie-archives-delegation/checks.json)

## Rosie website workflow · November 19

Ask Rosie to build a one-page website, or start a message with `/website`. Name the project and any Archives notes or images you want to use. Rosie finds relevant notes and sends excerpts to the configured Archives model. XDesign builds editable desktop and phone layouts, reuses or generates artwork, and adds a live FX board. Orion turns the design into a responsive site with the same image files and FX scene. Each stage shows progress in the chat.

The result opens the Infinity project or the running site in Orion. Use the preview toolbar to switch to phone width. **Remember site decisions** saves an editable Archives note with the headline, palette, motion and source titles. Name that note in a later brief to reuse it.

The packaged Mac app built the Undercurrent exhibition site with a connected GPT-5.6 Sol model. The exact Archives image bytes made it into the HTML package and the Infinity website. Orion recovered the local preview after restart. Chromium verified the desktop and phone layouts and live Aurora motion. The approval action created a note available to Archives search. This first workflow builds a static one-page site and previews it locally. The following revision workflow adds restart recovery for specialist edits. Agent-led visual checks and memory maintenance across apps remain open.

### Resume a new website build · November 23

New website builds have their own saved task in the original Rosie conversation. XDesign saves the editable artboards and live FX to a real project before Orion starts. Choose **Open XDesign** on the task to inspect that work. If the build stops, reopen the original chat and choose **Resume website build**. Rosie reuses completed research, design and artwork. An unfinished step uses that app’s configured model when it runs.

Rosie checks the original design and source versions before transferring the handoff. Once Orion has a validated package, Rosie can retry publication against the same project and site IDs. In the connected Mac test, Studio was force-quit after XDesign saved the handoff and again after Orion wrote the site files but before Rosie recorded the save. **Resume website build** continued from the original conversation both times. The final preview returned HTTP 200. SQLite contained one XDesign project, and disk contained one website with the original photo and unchanged file hashes. The original page and FX board IDs survived both restarts. Automated tests also cover reuse of completed generated images and uncertain image requests. [Mac acceptance checks](../../../output/orion-alpha/xdesign-closeout/rosie-mac-onboarding-and-recovery/checks.json)

**Recent tasks** opens a task at its original message across Rosie conversations. Code, FX, Archives and website specialists record a fingerprint of their effective model, configured provider and tool scope. Completed website artwork is reused when resuming. An image request with an uncertain result is held for review. A website result records the versions of the artboards, FX, images, copy and research used to build it. A later Rosie revision links each changed output to its previous version and preserves the existing artwork references. Explicit reusable feedback after a build or revision links that version and the original decision in Shared Memory.

Before saving a new site, Rosie renders it at desktop and phone sizes and checks overflow, contrast on solid backgrounds, image decoding and the main heading. She samples the live FX with normal and reduced motion settings. If the page has layout findings, Orion tries one targeted correction and Rosie renders it again. On Mac, Rosie then captures the first 760 pixels of the 1280px and 390px layouts. If Orion’s configured connection accepts images, the model reports visible issues with typography, spacing, contrast, cropping and overlap. The report includes those observations and any remaining measured findings. Studio deletes the temporary screenshot after the review.

### Reopen saved app work and check linked website versions · November 23

**Recent tasks** also includes the latest saved run from each Orion, Archives, Design Partner and FX Assist conversation with a recovery record. **Open in app** returns to the original conversation in the saved project, design page or FX scene. A saved resume and an uncertain edit have distinct statuses. **Stop** is available for a live run with a matching receipt. Use the app’s own controls to continue or review the result.

**Check linked work** on a Rosie website result compares its version record with the saved Orion page, XDesign artboards and FX scenes. The check shows which versions match that result and which have changed. It also flags a removed FX scene or Orion edits that are still unsaved. Automatic tracking across other artifact types remains open.

In the isolated Mac app, the connected ChatGPT subscription through Codex completed an Orion turn. After restart, **Recent tasks** reopened that conversation in its original project with one prompt and the saved reply. It also reopened an Archives conversation marked **Needs review**, a Design Partner conversation in its original project and page, and an FX Assist conversation in its original scene. **Stop** terminated running Orion, Design Partner and FX Assist CLI processes in controlled Mac tests. Scripted recovery tests cover Claude and Gemini, and live subscription checks for those providers are optional for alpha.

### Resume an Archives chat in Codex · November 23

When Archives uses the connected ChatGPT subscription through Codex with default tool access, a text turn can continue in the original Codex session. Open the same Archives conversation from **Recent tasks** and choose **Resume saved run**. Studio checks the saved account, model and instructions, and asks for review if it could not confirm a tool outcome. A completed note operation becomes resumable after Codex has returned to the model with its result.

In the isolated Mac app, Codex saved an Archives note. The test held the completion event so Studio could stop after it recorded the note result. After a Mac app restart, the original conversation showed **Resume saved run**. The connector returned the same Codex session ID and saved its answer to the chat. There was one original prompt and one copy of the note. [Mac recovery checks](../../../output/orion-alpha/xdesign-closeout/archives-codex-resume/checks.json)

### Schedule work across Studio apps · November 23

Use **Schedule a task** in Rosie or enter a one-time request such as `/schedule 15m /code "Project": Update the header`, `/schedule 30m /fx "Scene": Slow Aurora`, `/schedule 1h /website Your brief` or `/schedule 1h /archives Launch notes`. Up to two independent tasks can run while Studio is open and unlocked. Jobs on the same Orion or XDesign project run in order. The result appears in the original chat with links to the saved work. Cancel a pending schedule, pause a running task or run an interrupted task again from its card.

An isolated Mac build held a scheduled Orion edit across restart. The connected ChatGPT subscription through Codex saved `verified.txt` in the original project, and its bytes matched the fixture. A scheduled FX edit changed the original standalone scene to an 11-second loop. The same build sent actual desktop and phone screenshots to Codex, which reported the deliberate mobile overlap and low-contrast text. A visible Mac window also verified that the live FX moved at both widths and stayed still with reduced motion.

## Rosie website revisions · November 19

**Revise website** targets the existing linked Orion site and XDesign project. Rosie gives the XDesign specialist the current phone artboard and FX controls, then passes the validated edit plan to Orion’s layout specialist. The first revision workflow supports phone typography and spacing plus the speed of an editable linked FX layer. Broad copy, artwork and scene replacements remain outside this workflow.

Stop saves the job in its Rosie conversation. Resume continues from the most recent saved step, including after Studio restarts. A revision verifies the current site and design against the versions used to plan the edits. Applying it adds an XDesign checkpoint and keeps the previous website available under **Preview before revision**. A native receipt lets an interrupted publication finish without creating duplicate checkpoints. Changes to the original project or site during planning surface as a conflict.

In the isolated signed Mac app, GPT-5.6 Sol revised Undercurrent in the original project and site. Stop held both artifacts at their original hashes after XDesign saved its edit plan. After a full restart, Resume continued at Orion and applied 14 phone layer edits. Aurora’s speed changed from 0.25 to 0.125. Chromium verified live motion, a 60px shorter hero at 320px and 390px without horizontal overflow, and the same desktop layout at 1440px. Both previews opened from Rosie. The original photo hash and all design layer IDs matched. [Phone before](../../../output/orion-alpha/xdesign-closeout/rosie-undercurrent-revision/before-phone.png) · [Phone after](../../../output/orion-alpha/xdesign-closeout/rosie-undercurrent-revision/after-phone.png) · [Browser measurements](../../../output/orion-alpha/xdesign-closeout/rosie-undercurrent-revision/browser-checks.json).

## Rosie delegates to FX Assist · November 20

Choose **Delegate an FX edit** in Rosie and name an existing standalone FX project or an FX board inside Infinity. Use `/fx "Project": edit` for a standalone scene or `/fx "Project" / "Board": edit` for a specific board. Rosie identifies the saved scene and sends the brief to FX Assist with the model selected in FX settings. FX Assist can inspect the scene, edit its layers and preview frames with the editor tools.

Each completed edit is saved in a draft attached to the conversation. **Stop** pauses the draft and **Resume FX task** continues from it after you reopen Studio. You can switch projects while FX Assist works. If the target scene has changed since the draft began, Rosie keeps the newer scene and reports the conflict. After the save, **Open live FX scene** opens the editable result with playback running.

In the isolated signed macOS build, GPT-5.6 Sol used the reviewed Codex CLI 0.154.0. It saved Emerald Veil in the named Infinity board while a different project was open. The sibling board, original Gradient and unrelated project were preserved. A second edit stopped with its nine-second loop and one Night Current layer still in the draft. After a full restart, Resume kept that same layer, completed the edit and opened the standalone scene with playback running. TypeScript, the debug app build and 170 focused tests passed. [FX acceptance checks](../../../output/orion-alpha/xdesign-closeout/rosie-fx-delegation/checks.json)

## Rosie delegates to Orion’s coding agent · November 20

Choose **Delegate a coding task** in Rosie and name a project you have already opened in Orion. You can also type `/code "Project name": Describe the change`. Rosie uses the model, instructions, skills and tool grants configured for Orion. The agent works in the named project even if another project is open. It reads and edits text files, runs existing package scripts and checks the response from a running local site.

Rosie reports which files were saved and the actual results of checks and previews. The result buttons open the changed files and the running site in Orion. **Stop** cancels the current run and keeps files already saved to disk. **Resume coding task** reads those files again and continues from the saved conversation. Automated checks use scripts already defined in `package.json`. A live preview uses a `dev`, `preview` or `start` script that supports the assigned local port.

GPT-5.6 Sol changed the heading and copy of the named observatory project and updated its existing test while the control project was active. The control files retained their original hashes. The native result links opened the changed file and rendered the updated heading and copy in Orion’s live preview. The test exited with code 0 and the preview returned HTTP 200. In a second task, Stop terminated a running check and preserved the saved paragraph. After a full restart, **Open live preview** started a fresh local server and **Resume coding task** completed the same task with the updated page and passing check. [Coding acceptance checks](../../../output/orion-alpha/xdesign-closeout/rosie-code-delegation/checks.json)

## What the audit found on November 17

| Area | Existing behavior | Gap against the requested experience |
| --- | --- | --- |
| App identity | Per-app model preferences; separate Orion, Archives and XDesign instructions, skills and conversations | No uniform specialist identity/task interface across apps and projects |
| Rosie | Persistent conversations, provider routing, cross-app MCP tools, shell/editor/archive context, archive search and recent activity | Direct tool use rather than delegation; no durable app-agent task lifecycle or shared learned-memory service |
| FX Assist | Agent loop with ten live editing tools, streaming, cancellation and scene undo | Most of the rebuilt editor was outside its tools; no rendered image inspection before committing a shader; conversation is transient |
| EMP | Installed plugin integration and its own service/agent workflow | No Rosie-to-EMP task adapter or structured EMP context in the shared snapshot |
| Context | Active documents and conversations plus archive retrieval | Finite context windows; no automatic, sourced knowledge transfer from every app event |
| Cross-app output | Individual tools and existing file/project workflows | No common artifact/task contract tying a brief to design, copy, images, FX, code and acceptance checks |

Audit entry points: `modelPrefsStore.ts`, `appConfigStore.ts`, `appChatStore.ts`, `dispatchSend.ts`, `agentTurn.ts`, `rosieStore.ts`, `contextSnapshot.ts`, the FX Assist/editor store, MCP/runtime/UI bridges and the EMP integration.

“Infinite context” should mean durable knowledge with retrieval, summaries and resumable work. Every model call still has a finite context window. Rosie should retrieve the relevant evidence, know where it came from, and distinguish remembered facts from guesses or stale information. She should not claim to know content from an app that has not supplied it.

## Implemented now: FX AI

FX Assist now exposes **26 tools** through the existing provider router and native bridge. Its generated MCP definitions are synchronized in `resources/fx-tools.json`.

| Capability | Tools |
| --- | --- |
| Inspect and discover | Get scene, list effects, describe exact versioned/custom controls |
| Build and tune | Add registry/custom layers, set typed controls, patch metadata, duplicate/remove |
| Compose | Move/reorder, group/ungroup, reparent, transform selections |
| Animate and interact | Numeric bindings, add/remove keyframes, typed event clips |
| Customize | Shared variables and links, breakpoints, variations, edit context, scene settings |
| Inspect rendered output | Offscreen PNG preview, commit a rendered custom candidate |

The agent discovers exact controls rather than inventing parameter names. The prompt includes the current authored/resolved scene, selection and edit context, along with a compact registry index. Large media strings are summarized instead of sending base64 as scene-description text.

Custom shader workflow:

1. Read the scene and discover relevant controls.
2. Submit a shader candidate with editable controls to `orion_fx_preview`.
3. Compile and render offscreen without changing the document; return a real PNG image plus metadata.
4. Inspect the image, refine if necessary, then call `orion_fx_commit_preview`.
5. Sample the completed composition at useful times/input states and report any unverified motion.

Preview samples support time, pointer position, hover and scroll, with 24 temporal warmup frames. They are static samples, not proof of full animation quality. Compilation now fails explicitly when WebGL2 validation is unavailable. A preview is bounded to 1024 pixels per dimension and a 2 MB PNG. Candidates expire after ten minutes, cancel/clear/project changes, or the end of the Assist turn; edits or context changes invalidate commits. At most four candidates are retained.

Tool changes validate types, identifiers and controls before applying edits, respect inherited locks, and group each successful edit into one Undo action. Global names remain separate from contextual opacity/visibility. Capturing a variation at the editor limit fails rather than evicting an existing alternative.

The native MCP response now carries image content. OpenAI-compatible HTTP transports preview images as user image parts after all outstanding tool results; Gemini HTTP transports inline PNG data. The UI receives compact metadata rather than encoded pixels in its result chips. Vision support still depends on the selected model/connector. The agent must disclose when it cannot inspect an image.

The shared agent wrapper no longer duplicates previous conversation text when the dispatcher starts a fresh CLI session. The shared context snapshot now includes active XDesign/FX project metadata and selection/edit context; identical snapshots no longer rewrite merely because the clock changed. Rosie’s instructions use the real available capabilities and explicitly distinguish future delegation/memory work from current tools.

### Try in the native app after rebuilding/restarting

Open **XDesign → FX scene → Assist**, select a connected model, and try:

> Build an editable monochrome silk ripple hero with large ORION typography. Give the custom shader an editable Grain control. On hover, increase the grain over 0.4 seconds. Preview it before committing, then preview the finished composition. Keep it restrained and readable.

Then ask for a phone breakpoint and a quieter named variation. Check that controls/events remain editable, Undo restores individual edits, the base design stays intact, and Stop prevents late edits. The running browser fixture has no AI provider connected; it proves editor execution/rendering, not a complete model conversation.

Native tool definitions are embedded at build time. Frontend HMR alone does not add the new MCP tools to an older native binary. The installed owner app has not been replaced.

## Reference benchmark

Reviewed Unicorn’s signed-in dashboard and official [AI workflow](https://www.unicorn.studio/docs/ai/) / [MCP documentation](https://www.unicorn.studio/docs/mcp/) read-only. The relevant benchmark is editable scene operations plus shader validation, rendered preview and commit. Orion’s implementation uses its own editor/store/compositor; this is not a copy of Unicorn’s agent backend, and matching this workflow is not proof of identical output quality.

Image transport was checked against official [OpenAI vision documentation](https://developers.openai.com/api/docs/guides/images-vision?api-mode=chat) and the [Gemini GenerateContent API](https://ai.google.dev/api/generate-content). No external project was edited and no Unicorn generation credit was used.

## Validation and limits

**November 17 follow-up.** FX Assist saves its conversation in Studio’s local database, with separate histories for a standalone project and every FX board in Infinity. It restores messages, completed action summaries, preview times and reusable effect names. If the app quits during a response, the next session shows where it stopped. A follow-up uses recent messages and a small set of relevant older excerpts. The app retains up to 500 entries and 300,000 characters per conversation. Preview images and raw shader tool payloads stay out of the conversation record.

Custom preview accepts one shader body or up to eight ordered shader passes. Each pass can use its own vertex code, resolution and previous-frame buffer. All passes compile before rendering. The model can add the preview as an editable layer in one Undo step and save it to the shared Shader Workbench library. It can discover and reuse saved effects in other scenes.

GPT-5.6 Sol authored a two-pass effect with an explicit vertex shader, a half-resolution first pass and editable feedback in the isolated macOS app. It committed the preview to the scene and saved the effect. After an app restart the same project displayed its previous conversation and the model answered a follow-up from that history. Chromium verified identical output when reusing the saved effect in a fresh scene and confirmed Undo removes the committed layer. The earlier isolated harness failure predates these production-path checks.

- **128 frontend tests pass** across ten focused files: atomic invalid edits, locks, typed controls, grouping/transforms/undo, events, shared values, responsive/variation scope, media summarization, render/commit, stale/in-flight cancellation, provider history routing and store/composition/runtime/context/UI-action regressions. TypeScript, production frontend build and generated tool-schema parity pass. Existing bundle-size and mixed-import warnings remain.
- **Six focused native FX checks pass** for semantic tool errors, bounded/validated PNG content, MCP images, OpenAI parallel tool-result/image ordering, Gemini inline images and a bounded preview timeout. The separate runtime/provider regression filter passes **90 tests, two ignored**, including two of those FX checks.
- Real Chromium/WebGL2 rendered a 768 × 480 custom silk candidate in about 1.46 seconds, left the original scene unchanged, committed it as one Undo step and exposed its Grain control and hover event in the inspector. The PNG is saved at `/Users/lucaorion/output/orion-alpha/fx-builder/ai-shader-preview.png`.
- A bounded live Codex acceptance run against an isolated in-memory FX fixture was attempted. Its MCP calls were rejected before execution: **“MCP tool call requires approval, but approval policy is never.”** The temporary harness omitted Orion’s existing scoped-server configuration (`cli_engine/codex.rs::mcp_overrides`); this is not evidence that the production connector is broken. No changes were made by that run. Model-driven visual inspection/completion through the native app remain **unverified**, despite the editor and transport tests passing. No user or app approval configuration was changed.
- The follow-up covers the installed workflow in an isolated native QA build. Provider-wide acceptance, animated input states, codecs and long-running GPU workloads still need coverage.

FX Assist opened from the editor follows that editor. FX edits delegated by Rosie bind to a named project and scene for the duration of the task. Automatic restart and versioned cross-app artifact history remain part of the broader task system. Native acceptance has used the reviewed Codex connector. Coverage across the other supported providers remains open.

## Next implementation phases

### 1. Durable specialists and tasks

- Define a shared app-agent identity with app/project/resource IDs, selected model, instructions, skills and explicit tool scope. Separate a conversation from a running task.
- Bind every editor action to an expected project/resource version; reject a task that targets the wrong active resource. Preserve cancel/deadline checks across async work.
- Define task input/output: brief, context references, artifact references/versions, acceptance criteria, progress, result, error and cancellation. Checkpoint long tasks and resume after restart.
- Consolidate the app specialists’ delegation, status, cancellation, and results into a shared task interface. Rosie’s direct tool use remains useful for small tasks.
- Make tool grants explicit intersections with the task scope, and expose unavailable models/tools before starting work.

Rosie has direct delegation to FX, Orion, Archives and EMP. Shared Memory delivers reviewed preferences and Archives excerpts to those workflows.

### 2. Memory maintenance and learning

- Propose memory updates from accepted or rejected work, saved designs and task outcomes. Preserve the source app, artifact and decision so the proposal can be reviewed in context.
- Suggest merges and narrower scope when memories overlap. Let the user approve each change. The current panel checks sources and flags conflicts.
- Test recall with real connected specialists. Check whether accepted decisions improve later output and whether corrections replace obsolete preferences.
- Keep unsupported model claims out of saved memory and preserve the user’s per-app agent instructions.

Acceptance: Rosie proposes a useful memory from a completed task, cites the original artifact or approval, and applies it to a later task after the user reviews it.

### 3. Cross-app artifact production

- Add an artifact registry and versioned references for research/briefs, copy, images, designs, scenes, embeds and code. Carry actual artifacts between apps rather than only prose descriptions.
- Let Rosie plan a website task with explicit outputs: audience/content brief, visual direction, copy, layout, real generated/imported media, FX scene, implementation, responsive states and verification.
- Route each output to the specialist/tool that can produce it; allow parallel work only where inputs are independent. Surface missing capabilities instead of claiming assets exist.
- Add a review loop using real screenshots/previews, contrast/readability, interaction/reduced-motion checks and the user’s accepted design direction. Reject generic filler through concrete acceptance criteria and visual evidence.

Acceptance: one request yields linked editable design/FX artifacts and running Orion code, with media/copy sources, responsive checks and a clear report of anything unfinished.

### 4. Reliability and quality gates

- Keep a small task suite: build an FX scene, revise it, adapt phone/desktop, transfer an archive brief, cancel a delegation, resume it, correct a memory and assemble a website.
- Run it across supported connectors, including tools without vision. Measure useful completion, artifact correctness, latency/cost, recovery and source accuracy, not just fluent final messages.
- Add model-driven native acceptance with the actual scoped connector configuration. Keep the unsuccessful bare-CLI fixture attempt as an explicit gap until that run passes.

No new dependency, database migration, commit, push or release was introduced for this first FX delivery.
