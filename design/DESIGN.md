# Orion Studio — Design

Originally moved from the Design tokens section of the old CLAUDE.md (2026-10-09). [tokens.json](tokens.json) mirrors the base values in `src/styles/tokens.css`. Built-in theme and shared material overrides live in `src/styles/themes.css`, `lightThemes.css` and `materials.css`.

References: [design handoff](../design_handoff_orion_terminal/README.md) · [BMW M theme analysis](../DESIGN.md) · `src/styles/tokens.css`.

## Current geometry and controls (owner, 2026-11-10)

Match the sharp, clean geometry of `/Users/lucaorion/Desktop/EMP` and standalone Archives 47 (`/Users/lucaorion/Orion_Terminal-worktrees/archives-app`). Shared radii are 2/3/5/5px across Liquid, Minimal, BMW M, Ivory Keep and generated themes. Action buttons use one compact 34px recipe with 3px corners, 1px borders, 8px/12px padding, 12px medium UI text, consistent hover/disabled/focus/destructive states. Theme materials remain distinct; functional circles, switches, skill glyphs and the original Rosie orb retain their geometry. This supersedes the September rounded-chrome preference and the earlier Liquid/Forge button exceptions.

Appearance offers per-theme accent and surface tint, plus glass tint strength for glass themes and M stripe colours for BMW M. Liquid starts with neutral charcoal surfaces and its cool accent. Sparse overrides persist in versioned `theme_colors` app state, with independent reset, live preview, serialized saves and fail-closed hydration. Accent fills choose contrasting opaque ink (`--ui-on-accent`); links use a separately contrast-adjusted `--ui-accent-ink`. Surface tints retain the theme’s light/dark reading contrast. Semantic statuses, artwork, original dock accents and Rosie are preserved. Custom themes retain stored radius metadata for compatibility but render the common geometry. Existing editors/terminals and opted-in plugin appearance update in place.

**Studio layouts (owner, 2026-12-03):** OS is the existing desktop with floating windows, menubar, wallpaper, and a bottom dock with its original identity colors. WindowX uses the shared frosted window material as its outer frame, with the OS viewer’s 42px left rail (centered 28px icon column at rest, with a 14px strip reserved when the accent expands), 2px outer rim, and 16px workspace corner curve taken from the shared app frame. Only the active app is visible; its internal UI stays unchanged. Center the OS Dock’s actual glyphs, colors, magnification, and decoded names in the rail, using the same order: apps, Rosie, Spotlight, and Control Panel. The stack scrolls in short windows. Keep the curved accent slit below the Dock, at the top of the space reserved for app-specific actions, independent of Rosie’s position. In WindowX, Browser has no inner rail: its pinned sites sit immediately above the slit, History, Downloads, and Profiles stay below it, and the full vertical accent strip opens Browser Settings, including its curve around Rosie. Rosie’s orb remains a separate control. These controls disappear when another app is active. Rosie’s larger orb reaches the accent edge. The frosted rail opens into a 19px-radius semicircular notch around Rosie, with rounded shoulders joining the straight edge. The accent follows that same notch, and both move with the orb as the Dock scrolls without shifting the workspace. The slit, edge, and orb all follow `--ui-accent` live. The edge widens from 4px to 14px using the shared 140ms OS hover motion; the icon columns slide left in sync while Rosie’s notch and the workspace stay fixed. Dock magnification scales each glyph in place. The preference is under Settings → Appearance → Studio layout and does not change OS window positions or sizes. On macOS, WindowX replaces the native title bar with three neutral rail controls for the whole Studio window: minimize, expand/restore, and close. The title area remains draggable. OS retains the native traffic lights and its separate in-canvas window controls.

**Orion Browser identity (owner, 2026-12-04):** use the canonical Studio mark with an Internet Explorer–inspired diagonal orbit, not a globe. In both Dock placements it is neutrally embossed at rest and reveals its fixed crimson (`#dc143c`) through the shared frosted icon treatment on hover or focus. This is an icon identity, not a Browser chrome accent. The address field uses the plain Studio mark without the orbit. Tabs show the site's own favicon at 14px with a neutral globe fallback; pinned sites can reuse a favicon captured while visiting the site. Browser Settings includes a default-on Ad blocker switch with native status and a reload hint. This does not change the Dock icon or the Studio accent.

**Shared app customisation (owner, 2026-11-15):** imported apps in Orion appearance use Settings' selected accent for primary actions and its material roles for tinted glass backgrounds. EMP's local colour overrides apply in Original appearance; Orion appearance follows Studio live. Plugin frames share their host window's frost and match colour schemes through both sandbox layers, keeping transparent surfaces clear.

Dropdown menus and prompt dialogs use the opaque raised theme colour. Spotlight uses the active window material with extra backing for search readability. Glass windows, panels and controls follow the selected surface tint.

**No neon chrome (owner, 2026-11-13):** the Forge's earlier vivid-neon exception is revoked. Brain and Action equipment use the active theme's neutral surfaces, hairline borders and secondary text; no glowing rails, tinted card gradients or coloured focus glow. Forge counters, name focus, colour-selection rings and saved-agent cards use quiet chrome too. Future interface controls follow this direction. Approved particle orb artwork, spatial glyphs, their colours and animation remain the reference for identity visuals.

**Archives Brain appearance (owner refinement, 2026-11-13):** keep standalone Archives soft junction lights, Studio movement/interactions and ruled name-card styling. Show a name card only for the currently hovered node; selection, search matches, neighbours and hubs do not pin cards. Hide it when the pointer leaves the node or canvas. Each real connection has one crisp 0.5px centreline following the exact curve, without glow or zoom-based thickening, inside one continuous translucent fibre with per-pixel rounded cross-section lighting, smooth flared joins, a shaded cool side, wet edge reflections, irregular bevelled pores and glassy dew attached to the surface. A small WebGL2 material pass supplies the surface lighting; the existing Canvas 2D fibre material remains the fallback for unavailable or lost contexts. Camera zoom reveals more material detail; geometry is batched and offscreen fibre bodies are culled. Match the material of the owner’s organic-web image (`01M7BJ2EM42SJ60M42HNFX73YX`); graph density comes from actual archive connections. Primary and secondary theme inks shade the material; existing accent signals use the same curve. Preserve force layout, orbit, camera auto-fit/zoom, drag/release, hit targets, labels and navigation. Interface controls remain quiet and theme-aware.

## Base design tokens

```
--bg-0  #121312   deepest
--bg-1  #171817   card / section
--bg-2  #1d1f1d   raised
--bg-3  #252825   hover / focused

--neon-green   #39ff88   Archives accent, primary CTA, success, Claude online
--neon-cyan    #00e0ff   Orion accent, info, git markers
--neon-yellow  #e6ff3a   warnings, unsaved-changes dot
--neon-magenta #ff3ea5   XDesign accent, errors, selection handles
--neon-violet  #b14cff   aurora layer, syntax keywords

--t-primary    #e6f4ec
--t-secondary  #9ab0a8
--t-tertiary   #5a706a
--t-faint      #324036

--r-sm 2px   --r-md 3px   --r-lg 5px (windows)   --r-xl 5px (dock)   --r-pill 999px

--shadow-window:       0 30px 80px -20px rgba(0,0,0,0.7), 0 8px 24px -8px rgba(0,0,0,0.5)
--shadow-glow-green:   0 0 24px -4px rgba(57, 255, 136, 0.5)
--shadow-glow-cyan:    0 0 24px -4px rgba(0, 224, 255, 0.5)
--shadow-glow-magenta: 0 0 24px -4px rgba(255, 62, 165, 0.5)
```

**Historical preference, superseded by 2026-11-10 geometry:** keep soft, rounded chrome—only **15% less radius than the original**, not the rejected angular 2/4/6/8px pass. Preserve each theme's original corner proportions (Liquid windows 20→17px, medium controls 14→11.9px); circles and functional pills stay round. Filled controls use opaque `--t-on-accent`, never translucent glass `--bg-*` for text. Theme choices use material spheres; wallpaper previews share the real overlay renderers.

**No neon (owner, 2026-10-12):** the owner dislikes the neon accents, especially in Liquid. Liquid now retunes the existing `--neon-*` tokens (no new tokens) to clear, cool tints—green `#7ccfa6`, cyan `#9ccbe6`, yellow `#e2cf8e`, magenta `#e39ac0`, violet `#b2a4ee`—with glow shadows cut to `0 0 18px -8px` at 0.22 alpha and the desktop aurora (WebGL sky + CSS fallback) dimmed to roughly half. The keyboard focus ring is neutral ink, not cyan. The Phase A values above remain the base fallback; extend this direction to other themes only on request. Brain (Archives knowledge graph) is a monochrome annotation wireframe that inks with `--t-primary`, not per-type neon colors. Follow-up the same day: focus is quiet everywhere. Buttons and tabs get a 1px ink ring (`--t-primary` at 55%); text fields show focus only through their border, never a ring. Active tabs are underlined in ink, not cyan. On Liquid, primary buttons are raised glass (translucent ink gradient, light top rim, blur), not solid white. The former Agent Forge neon exception is superseded by the November 13 no-neon chrome direction above. The dock keeps the approved fixed Phase A neon colours in every theme for lifted glyphs, decoded names, open dots and the Rosie orb; at rest its other icons are uncoloured raised glass (owner-approved dock redesign, 2026-10-29).

**Built-in theme lineup (user-pruned 2026-09-16):** **Ivory Keep** only in light; **Liquid, Minimal, BMW M** only in dark. Retired themes' palettes and sphere materials removed; saved retired light choices map to Ivory, retired/unknown dark choices to Liquid (new default), without hydration writes or deleting saved finish metadata. Ivory retains a material sphere, strong ink, 22% shell tint/58% menus/34% controls and 6px frost with bounded backdrop brightness (raw alpha is not perceived transparency). Glass uses positive capability + positive OS reduced-transparency override; never negated preference queries (both failed in native WebKit). Explicit Reduce transparency remains. Quiet rims exclude genuine effects; welcome hides behind Settings to avoid stacked glass. Renderer palette tokens stay solid and editor/terminal/effect instances update in place. 24 focused theme/finish/border tests and tsc pass; retained-theme native visual acceptance pending.

**Typography (2026-11-23).** Studio chrome uses the native system sans-serif stack from EMP through `--f-display`. Code and technical labels use JetBrains Mono. XDesign ships fonts for existing artwork and document editing.

**Frontend direction (refined 2026-09-16):** extend the modern Control Panel's restrained look across app chrome. `styles/workstation.css` + `workstationApps.css` own shared typography, controls and surfaces; second pass uses compact Orion recent-project rows, quieter XDesign start options, explicit theme selection and mode-aware menu shadows. Preserve theme identity, shared sharp radii, semantic colors and independent document/canvas/code styling. Code-only; no new UI/native acceptance.

**Custom themes (2026-09-16):** Appearance accepts a design Markdown (64 KiB), explicitly generates through the selected `theme` AI surface with zero tools, validates token data (never executable CSS), offers a 30s reversible desktop preview, then saves up to 24 custom themes. Strict `custom_themes` hydration precedes active theme; failed/unknown-version loads block registry writes. Saved PBR spheres, per-theme finishes and live Monaco/PTY updates supported. New native `theme_read_markdown` requires an updated binary. 57 focused frontend tests + bounded native importer test + tsc pass; live-provider/native visual acceptance pending. [Guide](docs/custom-themes.md).

Spacing scale: 4 / 8 / 12 / 14 / 18 / 28 / 44. Window padding 14–18px; section padding 28–44px.

**The previously-deprecated `--signal / --void / --obsidian / --graphite / --steel / --ash / --bone / --ember` tokens do not exist in the actual codebase — they were named in the brief but never present.** The existing palette was the Tailwind theme keys (`bg`, `bg-panel`, `accent`, etc.). The migration plan: introduce the new `--*` tokens at the CSS level, then remap the Tailwind theme to point at them so all existing Tailwind classes pick up the new colors. No mass find-replace needed for Tailwind class usage.
