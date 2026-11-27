# FX templates

Open **Templates** in the FX Builder toolbar or select **FX templates** from **Add layer**. Filter by scene type or search by name. Open a card to see the live scene, then choose **Use template** to load its editable layers. Undo restores the previous scene.

The catalogue includes eleven editable scenes for motion, photography, typography, and 3D.

| Template | Starting point | Motion to try |
| --- | --- | --- |
| Fracture Core | Eight graphite blocks with a lime core on a dark olive stage | Watch the blocks close around the light, then sweep across the cube to tilt it. |
| Happy Fish | Freshwater aquarium in plum, coral and apricot halftone | Sweep the pointer over the fish to scatter the ink into a local blur. |
| Strata | ORION exhibition poster on deep green, with a silver and brass pavilion | Watch the flat wave turn into a 3D sculpture. Sweep the pointer across the slats to raise and light them. |
| Transit | A black tunnel with repeating ORION lettering, green guide lights and a dot-matrix screen | Move the pointer to steer and scroll over the preview to travel deeper. |
| Aerial | Rosie portrait with a printed ORION wordmark and blue and lavender signal breakup | Watch the opening resolve into Rosie, then move the pointer to pull color around her hair and shoulders. |
| Aperture | Product launch with a refractive 3D sculpture | Sweep the pointer across the sculpture to tilt it while it rotates. |
| Still Room | Architectural portfolio with a travertine interior | Watch the light move over the stone. |
| Dead Air | Underground radio poster with a cobalt portrait | Scrub the print layer to see the two halftone bursts. |
| Pelagic | Underwater editorial with caustics and suspended particles | Move the pointer through a light band to see the ripple wake. |
| Phase Shift | Violet and coral background for a hero or projection | Adjust the drift and line frequency, then move the pointer to shift the field. |
| Field Notes | Ivory and red terrain poster | Move the pointer through the contours to see them bend. |

Text, source images, effect settings and timeline events use standard FX layers. The gallery covers are frames captured from the FX renderer. The image-based templates embed their artwork in the scene so it travels with the editor document and HTML export.

## Fracture Core

Fracture Core is a procedural 1440 × 900 scene. Eight beveled blocks move along their diagonals, opening and closing around the luminous center on a 5.236-second cycle. The cycle runs independently of the pointer. The cube tilts with a slight spring overshoot and settles toward the nearest edge when the pointer moves past the artboard. The bright rim around the core softens into a green glow that catches the inner faces. [Fracture Core live reference in the Unicorn template gallery](https://www.unicorn.studio/templates)

Adjust the core and shell colors, glow, separation, cycle length, and pointer response on the **Fractured cube** layer. **Track outside canvas** controls whether movement outside the artwork drives the tilt. **Olive stage**, **Glyph dither**, **Motion blur**, and **Optical falloff** have their own controls. The exported scene renders the same live geometry without loading any images.

## Happy Fish

Happy Fish is an editable 1440 × 900 motion poster. The reference editor shows a white background beneath the image, Fast Blur, Gradient Map, Blue Noise Dither, text and CMYK Halftone, in that order. Happy Fish uses the same order with a generated aquarium and a plum, coral and apricot grade. The aquarium occupies the lower 79% of the composition. [Halftone Happy Glitch reference](https://www.unicorn.studio/templates)

Move the pointer across the fish to see the ink scatter. Fast Blur samples in four directions with a different spread for each pixel. The radius tapers from the blur center, which starts in the middle of the artboard and follows the pointer with momentum. In the gallery and exported player, it settles at the frame edge when the pointer moves outside. The blue-noise pattern refreshes at 30 Hz in the aquarium. The title sits above the moving effects and is printed by the final halftone layer. **CMYK sampling → Dot centers** samples each color separation once per dot so the dots can carry ink across the edges of the fish and title.

The aquarium plate was made with the built-in ImageGen tool and refined in a second pass to separate the plants with white sand and water. [Source artwork](../../src/assets/fx/templates/happy-fish-aquarium.webp)

> Generate a single ultra-wide 2.02:1 photographic grayscale aquarium plate for a high-end editorial print poster, all grayscale. Crystal clear water backlit like a white seamless studio, a completely empty pure white strip across the top 5%, nearly white open water in the upper half with substantial white between distinct silhouettes. Make the main recognizable fancy fantail goldfish an isolated dark medium-sized accent at 50% across and 44% down, body and tail together only 24% of total image width, viewed in profile swimming diagonally left, its elaborate layered tail visible. A small distinct black fish near 25% across and 12% down, and two small dark fish near 72% across/23% down and 87% across/30% down. A few medium distinct fish or slender dark aquatic leaves appear across the lower half. A dense dark underwater aquascape of curling broad-leaf plants, fine aquarium grasses and darker textured stones rises irregularly from the bottom edge across the width, concentrated in the bottom 32% with a few leaves reaching upward. Strongly separate black and charcoal shapes and their textured edges from the seamless almost pure white water, with no wall lines or tank edges. Premium actual photography, real flowing fins and leaves, midtones inside fish and foliage, soft halation only at genuine high contrast edges, shadows begin mostly below upper half. Subjects remain in the middle and lower parts, nothing comes close to the camera, no giant fish, no cropped fish. This is a clean image source for live recoloring. No lettering, graphics, color, filters, stipple, halftone or glitch. Frame for a centered 2.02:1 crop if the image canvas is slightly less wide.

> Edit this existing grayscale aquarium photograph as a clean image plate. Keep the high-key backlit photography, exact shape and position of the central fancy goldfish, black-and-white exposure, pure white water behind the animals and the ultra-wide 2.02:1 crop. Replace the solid dark wall of soil and rocks along the bottom edge with independent, individually readable clusters of aquatic foliage on the left, center and right, with bright white sand gaps reaching all the way down to the edge between them. Use a handful of broad, backlit pale gray or white leaves clustered over darker roots, mixed with the thin, dark ribbon-like stems. Keep dense detail in the lower third, but broken up by many little bright pockets all across. Add one dark medium fancy goldfish around 13% of the frame width in the middle left, and one around 13% width near the upper right, still much smaller than the retained main fish. Move the isolated little fish high on the left slightly higher, and make the other few small fish at scattered heights across the middle. Leave plenty of pure white space and a totally empty white strip at the top 4%. Keep the photograph sharp, lifelike and gracious, authentic underwater scales and translucent fins. The subjects' silhouettes must be separated by white or light gray water. No glass edges, text, color, borders, graphic filters or dot patterns.

## Strata

Strata is an editable 1440 × 900 exhibition poster based on the BANQ pavilion’s motion. It opens with two rows of flat slats before the **Turn the pavilion** clip rotates them into an isometric view. The **ORION wordmark** and the exhibition copy are text layers. The **Metal pavilion** layer controls the angle, elevation, profile depth, idle movement, pointer lift, silver and brass. Sweep across the model to light and raise paired slats. The HTML export embeds the Marcellus typeface. [BANQ live preview in the Unicorn template gallery](https://www.unicorn.studio/templates)

## Transit

Transit is an editable 1440 × 900 scene inspired by the live Deeper tunnel. **Tunnel lettering** is a text layer in Tektur. **Corridor projection** repeats it across four perspective planes, with an adjustable drift, panel spacing, steering and guide-light color. **RGB dot matrix** adds the curved display’s colored phosphor grid. [Unicorn Studio template gallery](https://www.unicorn.studio/templates)

Move the pointer to steer the vanishing point. Scroll over the gallery preview or use **Page scroll preview** in the editor to advance. The standalone HTML file also accepts wheel input over the scene, and the player uses page scroll when placed on a scrollable document. The HTML export embeds the lettering font.

## Motion reference workflow

1. Open the live reference in Ego. Record its canvas size and aspect ratio, visible layer order, blend modes, materials and interaction inputs. Measure entrance and idle timing from sampled frames. Move slowly and quickly across the scene, then leave it to check the release.
2. Build editable layers on the same aspect ratio. Compare the opening, midpoint, settled state and interactions at corresponding times and pointer positions. Use the clips and captured frames to tune the motion, geometry and material separately.
3. Once the motion reads correctly, apply the Orion lettering or artwork. Keep editable text, material values, effect settings and timeline clips in their own layers. Recheck that the branding still reads under the live effects.
4. Capture the gallery cover from a settled FX render. Verify the live gallery, applying and undoing the template, JSON round-trip and standalone HTML under the same inputs. Leave the Orion preview and the reference in Ego for review.

## Artwork

Still Room, Dead Air, and Pelagic use 1600 × 900 ImageGen artwork encoded as WebP. Text and effects are separate editable layers.

### Aerial

Aerial is a 1440 × 900 motion poster featuring Orion’s R.O.S.I.E. companion. The color grade uses blue and lavender with rose highlights. ORION is a separate image layer. The opening dissolves through blocks over one second. The wordmark starts printing after 725 ms and its reveal lasts 1.65 seconds. The timing and interaction came from studying Persistent Glitch side by side. [Live reference in the Unicorn template gallery](https://www.unicorn.studio/templates)

Fluid Parallax Glitch’s Surface wake mode uses an aligned depth map built from Rosie’s silhouette and the visible depth of her face and shoulders. The previous frame feeds the wake as it disperses and fades. Gradient map and Film grain cover the full composition. All three image assets are embedded in applied scenes and HTML exports. [Portrait](../../src/assets/fx/templates/aerial.webp) · [Depth map](../../src/assets/fx/templates/aerial-depth.webp) · [Wordmark](../../src/assets/fx/templates/aerial-wordmark.webp)

#### Rosie portrait prompt

Built-in ImageGen used Orion’s Rosie model for identity and the reference portrait for framing and light.

> Use case: stylized-concept. Generate the full-bleed clean backing plate for a premium sci-fi motion poster, wide landscape 8:5. Image 1 is the identity reference: two views of the user's original Orion Studio companion R.O.S.I.E. (OT-01). Keep HER exact face design (a smooth blank porcelain faceplate with no drawn features), black sculpted china-gloss curls in two side ponytails behind her head, the thin pale metal hair bands, glossy black engineered high neck/chest panels, and white ceramic and chrome robotic upper arm hardware. Image 2 is solely a framing/lighting reference for the poster, not an identity reference. Render only Rosie, a dramatic chest-up three-quarter profile mostly facing LEFT with her chin subtly raised. Match image 2's composition: her head occupying about the center-right 31% of image width, top of her curls within 6% of top edge, the neck and shoulder grow to about half the composition width at the bottom edge. Leave generous clean backdrop left and right for separately composited typography. The backdrop is one uniform saturate peacock teal studio sweep (#13adad), brighter than the figure, with at most a very soft radial brightness variation. Pale icy teal rim on the white ceramic and her outline, dark graphite sheen on the face and torso, controlled specular highlights, showroom-quality industrial product photography of a real high-end sculpted figurine. High contrast recognizable silhouette suitable for a depth map and displacement. Don't add facial features, sunglasses, ears on a helmet, accessories, text, UI, frames, logos, data, glitch or graphic effects. Produce the candid physical still, edge to edge.

### Still Room

[Source artwork](../../src/assets/fx/templates/still-room.webp)

> Create an image asset for a high-end architecture studio website hero. Wide horizontal 16:9 cinematic interior photograph. An austere gallery built of pale warm limestone, with a monumental circular skylight above and a sequence of subtly curved travertine walls all converging toward a simple dark round stone plinth on the RIGHT third. A raked path of sun spills diagonally across the dusty ochre-gray floor from upper right. The LEFT third is quiet soft shadow, flat plaster and floor with low contrast, intentionally clear for separately overlaid typography. Sophisticated architecture editorial, film grain almost imperceptible, delicately exposed, near-monochromatic cream and clay, cropped architectural forms, plausible real stone and lighting, no people. Full bleed. No lettering, no branding, no watermarks or graphic overlays.

### Dead Air

[Source artwork](../../src/assets/fx/templates/dead-air.webp)

> Create a wide 16:9 art plate for a contemporary experimental radio broadcaster poster. A single anonymous young adult with close-cropped dark hair and silver high-collar technical jacket, photographed in three-quarter profile with head bowed, subject occupying the RIGHT half, cropped at the chest and the side of the face barely visible. Cobalt blue and bright ultraviolet rim light from the right, rich ink-black shadows, bright foil details, exposure echo in an in-camera long exposure along the right silhouette. The LEFT 40 percent is clean nearly black blue-black negative space. Moody high-end editorial photo, style of experimental analog album photography, strong simple silhouette that will survive a live halftone filter. Full bleed edge to edge; photographic tonal values; no words, graphics, logo, grid, frame, or watermark.

### Pelagic

[Source artwork](../../src/assets/fx/templates/pelagic.webp)

> Create a wide cinematic 16:9 asset for an interactive editorial website about deep water. Camera under the surface looking upwards and sideways across a cavernous body of black-blue water. Thin cool cyan grazing daylight comes through an opening at the upper right. A thick veil of suspended sea particles, one sweeping large translucent fold of algae-like marine silk rendered as a fine irregular mesh of fibers drifts on the RIGHT half, catching pale silver blue light, curling towards the middle. Subtle light scatter, charcoal navy left third intentionally clear and dark for separate headline, rich true photographic blacks, analog 35mm fine grain, unusual luxe science photography. Restrained color saturation. No people, bubbles in foreground, typography, marks, interface or logos. Full bleed.
