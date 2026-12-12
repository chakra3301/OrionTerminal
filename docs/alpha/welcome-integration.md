# Welcome integrated into Orion Studio — November 13, 2026

The owner approved the silent welcome polish and requested app integration. The actual first-run path now runs the original approved boot, collects a local display name, presents the five companions and plays the chosen approved entrance into the real Studio desktop. This replaces the earlier wallpaper completion stand-in. Existing account/sign-in paths remain available; local welcome does not require another password step.

## Profile and shell handoff

`WelcomeFlow` mounts after `BootScreen` finishes. Completion validates the name and built-in companion, then atomically saves `welcome.profile`, the selected companion in `characters`, and `auth.setupSkipped` in one SQLite statement. Existing account/profile guards prevent overwriting established setup. Custom companions and the show-in-apps preference are preserved. The shell unlocks only after a successful save; failures leave a retryable setup screen.

The stored profile restores the display name and skips first-run welcome on later launches. **Replay welcome** in Spotlight uses the same renderer without changing the saved profile or companion. The desktop's **Quick tour** button starts the existing optional five-step guide. Account setup remains available in Control Panel.

November 13 follow-up: desktop welcome actions now use the shared sharp 34px controls, single-line labels and no sparkle icons. Each app guide starts with a brief introduction, followed by four control steps. Archives highlights library/capture/content/assistant controls; Orion and XDesign adapt between their home screens and open workspaces. **Archives 47 guide**, **Orion guide** and **XDesign guide** are also available from Spotlight and the corresponding Help section. Guides do not create projects, notes or generated content, and app-guide completion does not overwrite the Studio tour marker. Highlights use one sharp border, track window animations and clip to visible panel bounds. Missing targets remain unhighlighted. The coach card handles keyboard focus, Back/Next/Skip and viewport clamping, placing itself beside tall panels when space permits.

## Approved visual contract

All five locked performances are carried into the app: Rosie's original energy impact, Suki's sword/red smoke skull, Mxshy's growing jelly mushroom without glyph spores, Ang3l's flip/ground rupture/sword rain followed by warnings, and Jester's hard-glitch Fake Crash. The original 98-file creative snapshot is unchanged.

The renderer loads the accepted Studio models and cards. Happy is the looping idle; Bashful is the greeting. Older breathing/weight-shift and procedural idle adjustments are disabled. Studio card copy, keyboard controls, skip/replay and the underline-only Choose focus treatment are preserved. Entrance sounds remain disconnected at the owner's request. The original approved boot and its sound remain unchanged.

The accepted models and reference models have matching bone names, local bind transforms and ancestor transforms, allowing the locked clips to bind directly without another FBX bake. `public/welcome/provenance.json` records model and clip hashes. Focused asset tests bind every entrance track against the actual accepted GLBs and check finite transforms and looping Happy clips.

## Bundled implementation

`welcome.html` is a second Vite production entry. An isolated local iframe owns the original Three.js scene, using the installed Three dependency and bundled assets rather than the standalone preview server. The host bridge validates the iframe window, origin and per-mount session nonce. Preview sampling hooks are development-only. Unmount explicitly ends the scene and releases its WebGL context.

The active motion packs contain approximately 4.9 MB of JSON; all new welcome public assets total approximately 11 MB. They include the existing Orion sword, sword-rain LOD, supplied Salazar skull and fonts. Skull Salazar CC BY 4.0 and font notices are retained in `public/welcome/NOTICE.md` and the root third-party notices.

Reduced motion uses static selection/completion. A simple setup form remains available if WebGL, loading or an entrance asset fails. A failed save never silently marks setup complete. The separate `previews/welcome-preview.html` development host mounts the actual app component for review and is excluded from production build inputs.

## Verification

- Highlight/intro follow-up: **10 focused onboarding tests in three files**, TypeScript, production frontend and bundled native debug builds pass. Regression coverage includes targets moving during window animation, ancestor/viewport clipping and card placement beside a tall sidebar. Native QA confirms all three introductions, aligned Archives/XDesign/Orion highlights, Back and Archives completion.
- Desktop-guide follow-up: **12 focused tests in three files**, TypeScript, production frontend and bundled native debug builds pass. Native QA confirms the sharp, icon-free single-line buttons; all three app guides through completion; Spotlight and Help entry points; and the original Studio quick tour. Orion/XDesign home variants were checked natively; their project-workspace variants were not exercised with real projects in this pass.
- **51 focused tests in seven files pass:** profile validation and real SQLite atomicity/rollback, auth gates and restore, bridge validation, retry/fallback, preview isolation, accepted model/clip bindings and boot ordering.
- All five full browser playbacks reach host completion with no captured runtime errors and a released WebGL context. Evidence: `/Users/lucaorion/output/orion-alpha/welcome-integration-playback.json`.
- Reduced-motion and forced WebGL-unavailable flows complete. Silent selection playback creates no audio/media elements or external resource requests.
- TypeScript and the production frontend build pass. The license inventory passes. The frozen 98-file entrance snapshot and original boot asset copies retain their hashes.
- An isolated native QA identifier/database verifies boot → setup → actual desktop, persisted name/companion and the optional Quick tour. The bundled debug executable loads `tauri://localhost/welcome.html` from its embedded frontend, restores Luca/Suki after restart and plays Jester's replay back into the actual desktop. The saved Suki profile and completion timestamp remain unchanged after replay. Evidence: `/Users/lucaorion/output/orion-alpha/welcome-integration-native.json`.

Native OS reduced-motion acceptance, sustained thermal/battery performance and release packaging remain separate alpha checks. This integration is local and uncommitted; no push, release or installed-app replacement was performed.

Branch: `validation/alpha-2026-09-14`.
