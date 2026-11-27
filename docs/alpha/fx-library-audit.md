# FX library audit

November 19, 2026

The signed-in Unicorn Studio editor showed 97 cards with the search field empty. Four cards repeated under Featured. Searching letters, digits and effect families found ten additional entries, for **103 unique factory entries**, including Custom. The [catalogue](fx-unicorn-catalogue.json) maps every entry to Orion. Its original 93-entry inspector audit remains the baseline for checking individual controls.

| Unicorn Studio entry | Orion implementation |
| --- | --- |
| Atkinson Dither | Atkinson Dither. Black-and-white and custom color modes, mix, threshold, contrast and invert. The shader diffuses quantization error across small staggered tiles. |
| Scan | Scan. One-sided smear with editable amount, position and angle. The smear remains continuous through cardinal angles. |
| Extend | Extend. Opens a gap between the two sides of the cut and fills it with the center sample. Amount, position and angle are editable. |
| 3D SDF (Legacy) | 3D SDF (Legacy) uses the earlier refractive shape renderer. |
| Light Trail (Legacy) | Light Trail (Legacy) uses the earlier pointer glow and feedback renderer. |
| Video (Legacy) | Video (Legacy) opens the earlier video renderer in playback mode, with source, transform, timing and color controls. |
| Pattern (Legacy) | Pattern (Legacy) uses the earlier pattern renderer with its grid defaults. |
| FBM (Legacy) | FBM (Legacy) uses the earlier fractal displacement renderer. |
| Pixelate (Legacy) | Pixelate (Legacy) uses the earlier pixel grid renderer with independent mix axes. |
| Water Ripple (Legacy) | Water Ripple (Legacy) uses the earlier height-field refraction and lighting pass. |

The legacy cards have their own previews and are available under **Add layer → Legacy**. They save as ordinary Orion layers with an explicit rendering version. The legacy Video Displace control, Pixelate cell radius and background controls, and Water Ripple position control still differ. Atkinson’s tile boundaries, Scan’s angle transitions, and legacy differences leave exact visual and inspector fidelity open.

**Fluid Parallax Glitch** is an additional Orion layer under Distortion and Interactive. It applies the Aerial template’s moving color echoes, pointer warp and signal breakup to another scene or layer. Drift speed, echo, signal loss and tint are editable. Pointer pull, momentum, spring and axis selection control the hover response. The Unicorn factory search returned separate Parallax and Glitch layers. Its public HAVANTH preview served as the motion reference for Aerial. [HAVANTH motion reference](https://assets.unicorn.studio/media/inspiration/persistent_glitch.mp4)

Fog in the picker opened as Fast Fog, which maps to Orion’s existing Fog entry. Replicate was visible in the library. Its reference rendering remains restricted on the account used in the prior comparison pass. Custom layers authored or shared by individual users are open-ended. [Unicorn Studio changelog](https://www.unicorn.studio/docs/changelog/) · [Unicorn Studio FAQ](https://www.unicorn.studio/docs/faqs/)

Ego Chromium rendered all eleven new cards and verified agent insertion and saved rendering versions. Picker testing covered Legacy, live hover preview, search, insertion and undo. The four new effects and legacy Light Trail rendered in standalone HTML. Fluid Parallax Glitch moved over time and responded to different pointer positions in the editor. All 249 focused tests, TypeScript and the production build passed.

The closeout pass checked all 129 renderable entries in the current Orion registry. Each entry rendered at default settings, during playback, while paused, and in a grouped 160 px breakpoint fixture with one exposed control exercised. Chromium reported zero WebGL errors, and repeated paused frames held. Shatter v4 moved faster with smoother facet boundaries, and Guilloché v4 increased traveling line motion. Their measured brightness changes per frame moved toward the captured reference, from 13.42 to 14.97 against 19.16 for Shatter and from 7.02 to 8.80 against 10.40 for Guilloché. Previous rendering versions keep their timing. [Render results](../../../output/orion-alpha/xdesign-closeout/catalogue.json) · [Motion measurements](../../../output/orion-alpha/xdesign-closeout/motion-latest.json)

## November 24 motion follow-up

Shatter v5 ties fragmentation to the visible artwork. In a 20-frame, 10 Hz comparison, the central artwork's average luma change went from 20.17 to 22.02 against 22.57 in the recording. In the upper dark field it fell from 3.68 to 0.58 against 0.48 in the recording. The path of individual fragments still differs, especially outside the central artwork.

Guilloché v5 keeps source colors and brings a finer, nearly horizontal engraving into the Mesh style. Waves and Rings render independently. The central brightness change was 18.45 against 16.87 in the recording. Motion at zero speed held for both effects. Chromium produced identical editor and standalone export pixels in the fixed 640 × 400 zero-speed scenes. [Live comparison](../../../output/orion-alpha/fx-builder/reference-revision/index.html#shatter) · [Still comparisons](../../../output/orion-alpha/fx-builder/reference-revision/fx-refinement-comparison.png) · [Measurements](../../../output/orion-alpha/xdesign-closeout/fx-refinement-measurements.json)

## November 24 nine-effect review

The live comparison adds Noise Blur v4, Shatter v6, Fog v4, Reflective Surface v3, Feedback v2, 3D SDF v6, Point Light v4, 2D Light v3 and Glitch v2. Feedback v2 introduces gold and violet afterimages. Original Feedback retains its settings and its separate entry. In the sampled scenes, saved rendering versions matched the earlier renders within one 8-bit channel value. Zero Speed held for all five revised stateless effects that expose Speed. Pointer tracking and Feedback v2 history reset passed. Chromium played all nine comparison pairs and drew all nine standalone HTML exports without a WebGL error.

In the recorded motion fixtures, average whole-frame luma change was 3.08 for Noise Blur, 1.31 for Fog and 4.49 for Glitch, compared with 3.82, 1.49 and 4.82 in the respective references. Shatter still moves less across the whole frame and more in the upper dark area. Glass refraction contours and 2D shadow shapes differ. [Live comparison](../../../output/orion-alpha/fx-builder/reference-revision/index.html#glitch) · [Measurements](../../../output/orion-alpha/xdesign-closeout/fx-nine-refinement-measurements.json)
