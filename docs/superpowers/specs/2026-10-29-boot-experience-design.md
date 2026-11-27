# Launch screen: star chart, sword cut and the 808

Date: 2026-10-29 · Branch: `validation/alpha-2026-09-14` · Status: approved by the owner ("do the launch screen right away", 2026-10-29)

## Intent

The launch is the first thing anyone sees of Orion Terminal. The owner wants it to land like a film title.

**The scene:**

1. A star chart draws itself, star by star.
2. The Orion logo drops in.
3. A sword is drawn and cuts through the logo.
4. An anime impact frame: inverted colours, focus lines, a glitch.
5. The picture dissolves into glyph dither.
6. The title decodes: "ORION / TERMINAL / Ready when you are."

**The sound:**

- One deep 808 in D carries the scene.
- Procedural cues sit on top of it.

**Later launches** skip the star chart and the title. They play only the logo, the sword cut and the impact.

The picture and sound were settled in a series of browser prototypes. The owner approved the picture as v4 and the sound as v7 ("amazing lets call this done here"). v7 has the v4 picture unchanged.

## The reference

- **Files:** `2026-10-29-boot-experience-reference/boot-v7.html` is the page; `boot-sound-deep.js` is its sound.
- **Runnable copy:** with the models, the Draco decoder and fonts, it lives at `/Users/lucaorion/Orion_Terminal-worktrees/logs/boot-prototype-v7/`.
  - Serve that folder with `python3 -m http.server <port> --bind 127.0.0.1`, open `/boot-v7.html`, and click once so the browser allows sound.
  - It has First/Later buttons, a scrubber, and a ¼-speed button.
- **The reference is the authority** on every visual and audio number: cue times, colours, easing, layout, the sound graph. Port it faithfully. Don't redesign, re-time or re-mix anything.
- **Where this document and the reference disagree:** this document wins only on app behaviour: when it plays, skipping, readiness, the full-window layout, settings and failure handling.

## Goals

- **Every launch plays the scene.**
  - The first launch plays the full scene: `0` → `MODES.first` (fade at 9.2 s).
  - Later launches start at `LATER_FROM` (3.2 s) and play to `MODES.later` (fade at 7.25 s): logo, sword, impact, no star chart, no title.
- **The sound plays with the picture,** in sync. The owner can turn it off in Settings.
- **The boot fades straight into whatever comes next:** the desktop, the lock screen, or first-run setup.
- **It never delays or blocks startup** beyond its own length. A click or a key skips to the fade.

## Non-goals

- **No rename.** The title stays "ORION / TERMINAL" and "Ready when you are." The rename is deferred to the end of the alpha.
- **No sounds for app interactions.** That's a later project.
- **No change to the lock screen or first-run setup.** They keep the calm idle energy core (`SplashScreen mode="idle"`).
- **No new dependencies. No Rust changes.**

## Anti-goals (a failure even if it technically works)

- **Changing the picture or the sound.** Every cue, colour and mix level is approved as it stands.
- **Picture and sound drifting apart.** The picture follows the audio clock while sound plays.
- **A launch stuck on the boot:** because hydrate is slow, a model failed, WebGL died, or the audio is blocked.
- **The boot replaying** on a dev hot reload or page reload within the same run.
- **Visible letterbox bars,** or the composition being cropped in a non-16:9 window.

## Behaviour

1. **When it plays.** Once per app launch.
   - A webview reload in the same run (HMR, dev reload) doesn't replay it. Mark it played in `sessionStorage`, which survives reloads and is cleared when the app quits.
   - *Claude's call:* it also plays when a saved session skips the lock screen. Today that "warm" start skips the splash entirely. The owner asked for the logo animation on every later launch, so warm launches get the boot too, then land straight in the shell.
2. **First or later.** A new `app_state` key, `boot.seen`.
   - Absent means first; present means later.
   - It's set when a first launch reaches its fade, or is skipped.
   - If reading the key fails, play later.
3. **Skip.** A click or any key jumps to the fade cue, as the prototype's `stage.onclick` does. The sound fades out over the picture's fade.
4. **Readiness.** The fade waits for `ready` (hydrate finished).
   - If the timeline reaches the fade cue first, hold that frame until `ready`, then fade.
   - A skip also waits for `ready`.
5. **The reveal.** At the fade, the next screen mounts underneath and the boot fades out over `FADE_DUR` (0.8 s), revealing it. Then the boot unmounts completely: no WebGL context, no `AudioContext`, no animation frame left running.
   - This replaces the prototype's `wp-stock.jpg` stand-in, so don't ship that image.
   - The sound's tail may ring out past the unmount only if it's cleaned up when it ends. Otherwise fade it with the picture.
6. **Full window.** The canvas fills the window at `devicePixelRatio` capped at 2.
   - The 16:9 composition (the prototype's 1920×1080 space) is fitted inside the window ("contain") and centred.
   - The black void, the sky, the glyph-dither grid, the grain and the impact frame cover the whole window, so no bars show.
   - Resizing during the boot is handled with the prototype's debounce.
7. **Sound.**
   - Port `boot-sound-deep.js` to TypeScript: rendered offline for the one mode being played, at 48 kHz stereo, normalised to −1 dBFS, and played from the mode's start time at 1× (the prototype's `syncSound`).
   - Load the models, fonts and sound in parallel, then start picture and sound together.
   - If the `AudioContext` isn't `running` after `resume()` (blocked autoplay), or the render fails, play silently on the performance clock. Never wait for a click.
8. **The Startup sound setting.** A switch in Settings, default on, stored as `app_state` `boot.sound`.
   - When it's off, no `AudioContext` is created.
   - *Claude's call:* it goes in the Appearance section, directly after "Reduce transparency", in the same markup. There's no sound section yet.
   - Copy: name "Startup sound", blurb "Plays the sound with the launch animation."
9. **Reduced motion** (the OS setting, read the way `SplashScreen` reads it). *Claude's call:*
   - No animation, no flash or inversion, and no sound.
   - Show the frame at t = 4.4 s still, for 1.0 s: the logo has landed and the sword hasn't been drawn. Then the 0.8 s fade.
   - Still mark `boot.seen`.
10. **Failure never blocks.**
    - If WebGL, a model, the Draco decoder or anything else in the boot fails, go straight to the reveal fade.
    - If the models and sound aren't ready within 4 s, give up on the sound and play silently. If the models aren't ready either, go to the reveal.
    - Use an error boundary like `SplashScreen`'s `CoreBoundary`. Log failures with the app logger.
11. **Leave the old splash in place.** `SplashScreen`'s launch mode is no longer used at cold start, but don't delete it. The lock screen, first-run setup and the dev `SplashPreview` harness still use `SplashScreen`.

## Constraints

- **Stack:**
  - Use the app's `three` (^0.184) with its `GLTFLoader` and `DRACOLoader`.
  - The Draco decoder comes from `three/examples/jsm/libs/draco/gltf/`. Copy it into `public/` or load it through Vite, whichever works with `setDecoderPath`.
  - It passes the CSP in `src-tauri/tauri.conf.json`, which already allows `'unsafe-eval'` for wasm and `blob:` workers.
  - Add a licence entry only if `npm run licenses:check` requires one.
- **Assets:**
  - Copy `boot-logo.glb` and `sword-chakra.glb` into `src/assets/boot/` unchanged. Both are the owner's own models.
  - Fonts come from the app's `@fontsource` imports (Space Grotesk 500/700, JetBrains Mono 400/500), loaded with `document.fonts.load` before the first frame, as the prototype does.
- **WKWebView:** no `ctx.filter`. The prototype already avoids it.
- **Cleanup:** on unmount, cancel every animation frame, dispose the renderer, geometries, materials and textures, close the `AudioContext`, and remove all listeners.
- **Performance:** measure and report:
  - the time to the first frame;
  - the model-load and sound-render times;
  - frame times during the boot in the dev browser.
- **Tests:** keep the logic in plain TS modules and test it:
  - picking the mode from `boot.seen`, with its start, fade and end times;
  - once per run;
  - skipping to the fade cue;
  - holding until ready;
  - the reduced-motion plan;
  - the sound setting respected, with no `AudioContext` when it's off;
  - failures going to the reveal;
  - cleanup on unmount.
