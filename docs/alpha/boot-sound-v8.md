# Dark digital boot sound — v8 audition (not selected)

Owner direction, November 11: more digital, dark and deep; imagine breakcore sounds.

**Owner decision, November 11:** keep the original v7 opening and deep 808 sound; call opening/sound design done for now. The owner reviewed `boot-v7.html` again before choosing it. The v8 dark-digital candidate and both FL Studio scores are retained as unused auditions. Further sound iteration is closed for now.

The original v7 sound graph is already ported in the boot worktree. Native boot checks and integration remain separate; this choice does not mark them complete. The installed app and original v7 prototype/sound module are unchanged.

## Preview and files

- Preview: `http://127.0.0.1:1536/boot-v8.html`.
- Source HTML: `~/Orion_Terminal-worktrees/logs/boot-prototype-v7/boot-v8.html`.
- New synthesis: `~/Orion_Terminal-worktrees/logs/boot-prototype-v7/files/boot-sound-breakcore.js`.
- Original comparison: same folder's `boot-v7.html` and `files/boot-sound-deep.js`.
- WAVs: `~/output/orion-alpha/boot-sound-v8/orion-studio-dark-digital-{first,later}.wav`.
- PCM inspection and exact export hashes: `~/output/orion-alpha/boot-sound-v8/audio-check.json`.

Press Replay. Dark / digital and Original 808 each restart the selected first/later launch mode. The original's live comparison level is attenuated to match the new candidate's RMS over the audible picture interval (first ×0.4910; later ×0.5786). This is basic RMS matching, not a perceptual loudness claim. Original source/export samples are unaltered. Sound on/off, pause, scrub and ¼× silent picture review remain available. Save WAV exports the selected style/mode; the later export starts at timeline 3.2 rather than including leading silence.

## Sound direction

- Original synthesized kick, snare and metallic hat assembled into a break, then sliced, reversed, pitched and retriggered at 196 BPM. No downloaded or recorded samples, external service or new dependency.
- Mono low-D sub foundation; saturated sub drops at the logo, cut and glyph exit. Detuned bass above the sub adds texture and translation to smaller speakers.
- Dark FM data pulses for the stars and title; crushed bit bursts for frame inversions. Replaces the bright bell/chord direction in this candidate.
- Rhythmic build at 3.5, a hard master-bus gap immediately before the sword cut, impact at 5.09, slower break fragments under slow motion and a retrigger fill at 6.2. Low electronic decay into the desktop.
- The picture uses the existing composition/cues, with STUDIO corrected in this new copy's subtitle. The older standalone v7 still says TERMINAL and is retained intact as historical comparison; the native rebrand was already handled separately.

## Validation and remaining review

Both modules and the preview script parse. Both new rendered buffers contain finite samples, peak at −2 dBFS and start/end at zero. PCM WAV checks: 48 kHz stereo, exactly 10.00 seconds first launch and 4.85 seconds later launch. The 5.015–5.07 pre-impact interval is silent in both; the following impact has nonzero energy. See `audio-check.json` for hashes and measurements.

Browser inspection verifies ready state, running audio clock, Replay, original/digital switching, later mode, mute and return to full first mode. Existing drawing and native app tests were not rerun for this standalone audition. The owner subsequently selected the original v7 opening and sound, so this v8 candidate is not selected. Next: retain the original graph and finish the existing native boot checks and integration. No further sound pass is planned for now.
