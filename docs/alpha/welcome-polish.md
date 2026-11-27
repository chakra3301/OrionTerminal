# Welcome polish — November 12, 2026

**Owner-approved November 13, 2026**, including the removed Choose/name box and silent entrance revision. Entrance sound stays off for now; do not restore the rejected synthesized effects.

**Integrated into Studio November 13:** [application integration handoff](welcome-integration.md). The standalone notes below preserve the approved polish history.

Approved standalone preview:
<http://127.0.0.1:1537/welcome-polished.html?models=%2Fmodels-v2>.

The five [approved character entrances](welcome-selection-effects.md) retain their choreography, effects, motion packs and timing. All **98 files** in [the entrance lock manifest](character-selection-lock.json) still match their recorded SHA-256 hashes. The original `welcome-v1.html` remains available; the approved boot opening and deep 808 audio are unchanged.

## What changed

- Companion cards now read **ORION STUDIO**, with short, distinct descriptions. Existing clean plates, artwork, region reveals and LEDs are reused. Jester uses the accepted Studio card. Text is rendered separately from the artwork, including the static/reduced-motion path and missing-spec fallback.
- Added replay welcome, skip entrance, return to username, and completion controls to replay an entrance or choose another companion.
- **November 13 owner decision: no entrance sound for now.** The synthesized effects were rejected. Their module is disconnected, the sound toggle is removed, and saved sound preferences cannot re-enable them. The synthesis source remains inactive for reference; future sound design is deferred. The previously approved original boot sound is unchanged.
- Sharpened the surrounding welcome controls and copy, added a visible username Enter button and preparation state, and hid developer review controls unless `?review` is present.
- Fixed arrow-key focus, Escape cancellation and username focus handling. Inactive layers are inert and hidden from accessibility navigation. Reduced motion uses a quiet static completion path. Narrow layouts keep all five companion choices accessible.

November 13 refinement: removed the rectangular focus outline around the Choose/name action at the owner's request. Keyboard focus now expands its existing accent underline; the 44 px action target and other controls' focus styles remain intact.

## Files

New files under `/Users/lucaorion/Orion_Terminal-worktrees/logs/welcome-prototype/`:

| File | Purpose |
| --- | --- |
| `welcome-polished.html` | Separate polished entry, wrapping the existing entrance modules. |
| `welcome-cards.js` | Studio wording, companion descriptions and card fallback. |
| `welcome-impact-audio.js` | Inactive sound experiment; not imported by the preview. |
| `welcome-polish.js` | Controls and phase/focus handling; entrance sound disabled. |
| `welcome-polish.css` | Sharp controls, completion view and responsive/reduced-motion treatment. |
| `files/cards-polished/jester.{webp,json}` and `jester-clean.webp` | Copies of the accepted app card. |
| `files/tektur.ttf` and `files/licenses/Tektur-OFL.txt` | Existing project brand font and its license. |

No new dependency or generated bitmap was needed. Existing source attribution, including Skull Salazar's CC BY 4.0 credit, remains intact.

## Verification

November 13 silent revision: module syntax passes; an actual Ang3l Choose/playback reaches completion with entrance audio disabled, no sound control, no loaded audio module and no media elements. The checks below record the earlier polish pass before sound was deferred.

- All five actual Choose/playback flows reach completion with their intended cue events, no active voices afterward, cleared effects and restored companions. No captured runtime/unhandled-rejection errors.
- Mute survives reload; muted playback stays silent. Replay, skip, cancel/Escape, username Enter and arrow-key selection/focus pass.
- All five reduced-motion choices reach static completion without entrance effects or cue playback.
- Visually inspected the desktop cards/completion view and 700 × 844 / 390 × 844 layouts; no horizontal overflow. Narrow companion targets are 44 px high.
- All 13 synthesis profiles pass deterministic, finite, bounded PCM checks at 44.1 and 48 kHz (26 profile checks). Cue cursor checks pass for all five timelines, including held/repeated/skipped frames.
- Focused JS/inline HTML syntax, 98-file lock preservation and all 53 checklist task IDs pass. No broad app build or native-performance acceptance was repeated for standalone polish.

Evidence and before-copies:
`/Users/lucaorion/Library/Caches/orion-studio-completion/welcome-polish-20261112/`.

## Application handoff

The owner approved the welcome prototype and final polish on November 13, then requested application integration. The checklist now marks the welcome build done. [The integration handoff](welcome-integration.md) records the actual Studio route, persisted local profile, accepted models/Happy idle/cards, optional guide and verification. Native performance and release acceptance remain separate alpha checks.

The historical standalone preview retains its older models-v2/EMP library and wallpaper completion stand-in for reference. The integrated app uses the accepted Studio model/card library and the real desktop. Sound remains deferred; the old preview sound preference is not read or written.

Branch: `validation/alpha-2026-09-14`. All work remains uncommitted; no push, release or installed-app replacement.
