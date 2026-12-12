# Orion Studio marketing website — concept 26

A crisp, responsive implementation of the approved ice-white THINK. MAKE. CONNECT. design. This folder updates only the marketing website at `/Users/lucaorion/Orion_Terminal/landing/consumer`; the app source and original `landing/index.html` are separate.

## Local preview

From `landing/consumer/`, run the following command and open [the local preview](http://127.0.0.1:4320/).

```sh
python3 -m http.server 4320 --bind 127.0.0.1
```

No packages need installation. HTML, CSS and browser JavaScript are the complete runtime.

```sh
npm run check
npm run build
```

The build writes a self-contained static website to `dist/`. There is no TypeScript compiler or application bundler in this stack. No production deployment, DNS change or publishing action is included.

## What changed and why

The previous site enlarged an 858px mockup's decorative crops and 551px app windows. Its entrance animation also temporarily scaled the image layer. The new page keeps headings, paragraphs, navigation, buttons and borders as semantic HTML/CSS, with no scaling/filtering on text. Sharp Tektur headings replace the condensed display font. `sharp.css` contains the concept-26 corrections after the preserved base styles.

- Hero artwork: newly recreated **1672 × 941**, text-free, faithfully based on the approved sphere/Rosie/ice illustration.
- Closing artwork: newly recreated **2120 × 742**, text-free Rosie scene.
- The three 1600 px screenshots show the standalone apps. Each preview opens the matching image in a dialog.
- Workflow strip: real captures, CSS perspective and a vector green/cyan/magenta ribbon.
- Responsive phone layout, native dialogs, mobile menu and optional night mode retained.
- The primary action opens the Alpha v1 source build guide. GitHub has no attached installer for this tag.

## Assets and provenance

The original approved concept measured 858 × 1832 pixels. The Orion Studio social banner was created with the built-in image generator. The app screenshots come from the former Orion Studio product repository.

New decorative images used the built-in imagegen tool. See `asset-prompts.md` for their input, prompt set and original output paths. Their delivered resolution is recorded above; no full-page screenshot was upscaled into the website. Hero imagery is a raster illustration, so at extreme display density it is bounded by its intrinsic resolution. Typography and page chrome remain resolution-independent.

The real product mark is the existing repository asset. Original concept app marks are preserved. Tektur comes from Google's official `google/fonts` repository under SIL OFL; Space Grotesk, JetBrains Mono and Lucide remain self-hosted with their original licenses. Original concept-derived crops and `prepare-assets.py` remain as legacy assets; the current page uses the new `*-art.webp` and `*-capture.webp` files.

## Verification

- `npm run check`: JavaScript syntax plus 10 static checks and 3 motion behavior tests passed.
- `npm run build`: complete static output and local references verified.
- Actual local Chrome browser on this Mac: desktop and phone visually inspected; navigation and scrolling checked.
- Widths 360, 390, 700, 900, 1024, 1370 and 1920px: no horizontal overflow, heading clipping, navigation overflow or broken loaded image.
- All three app dialogs, app → build handoff, Escape, opener focus restoration, 10 consecutive Tab actions inside the build dialog, and phone menu checked.
- Final screenshots and browser QA evidence are saved in the task workspace's sibling `qa/` directory.

The existing `check-browser.mjs` is the prior Ego-specific test harness; it is retained for provenance and was not used to claim this task's Chrome checks. Safari/VoiceOver and public deployment are outside this local verification.

## Motion pass

`motion.css` and `motion.js` add a restrained 5px artwork drift, device-pixel-rounded hero scroll/pointer depth, a slow ice highlight, a 2px floating navigation mark, staggered app-preview entrances and a traveling pulse along the workflow ribbon. Preview borders, arrows and buttons respond to hover and keyboard focus. Headings and body copy never scale, blur or animate. Content is fully visible before JavaScript; previews already in view are not hidden for an entrance.

IntersectionObserver pauses ambient motion offscreen, and visibility changes pause CSS animation and cancel pending depth work. JavaScript schedules a single frame only in response to input, resize or visibility events, with no timer or continuously running render loop. Mobile uses smaller preview offsets. System reduced-motion preferences disable motion, and the footer's **Reduce motion** control lets visitors choose a static view even if their system preference is unset; a system reduction cannot be overridden by that control.

Local Chrome QA captured eight timed hero frames and eight flow frames. Artwork positions and the ribbon pulse change while heading bounds remain identical. App previews were observed entering with staggered opacity/translation and resolving to full visibility. All seven responsive widths still pass; phone navigation, preview dialogs, download handoff and Escape pass. Desktop and phone reduced-motion views were checked through the footer control. System preference changes and hidden-tab cancellation pass isolated controller tests; native Chrome foreground changes prevented reliable DevTools media emulation and an actual background-tab check. See the task's `qa/motion-checks.json` and timed-frame video for the scope and evidence.
