# Jester card animation

Studio Dev now uses the lineup's existing CSS sequence for Jester: 11 reveal regions, a 900 ms progress-bar wipe, 28 ms character steps, a 620 ms name flicker and two 2.4 s pulsing LEDs with a 600 ms offset. The specification lines finish at 2.54 s. Selecting Jester replays the sequence. Reduced motion shows the complete static artwork.

Assets:

- Original artwork: `public/companions/cards/jester.webp`, converted from the owner's unchanged `Downloads/JESTER-kisses-graffiti-card.png`.
- Blank text plate: `public/companions/cards/jester-clean.webp`, 1102 × 1427 with transparency; prepared with the built-in imagegen tool and converted to WebP.
- Region coordinates and timing: `public/companions/cards/jester.json`.

The generated plate supplies only the small label regions while they are hidden. The original artwork supplies the rest of the card and every finished reveal, preserving the supplied jewels, graffiti, silhouette and branding. The other four cards retain their existing assets and sequence.

Validation: 21 existing actual-asset tests, TypeScript and diff check pass. Browser inspection covers the blank, 600 ms, 1.4 s and completed states, replay restarting at zero, two LED animations, and reduced motion with zero CSS animations/reveal patches. Native Studio Dev was opened on Jester and its reveal inspected. Screenshots are `jester-card-reveal-{0,600,1400,2800}.png` in `~/Library/Caches/orion-studio-completion/`. No production/native build or installed release replacement.

Owner accepted the completed character/animation work, including this card, on November 11. The accepted Dev changes remain uncommitted and are not yet packaged into the installed release.

## Built-in imagegen prompt

Edit target: `/Users/lucaorion/Downloads/JESTER-kisses-graffiti-card.png`. Transparent background requested. Generated source retained at `/Users/lucaorion/.codex/generated_images/01a1c1ac-b6b9-79a2-9d3f-2e3db80283ba/exec-d2764dcd-c879-493a-b7a0-3b3991cde7cb.png`.

```text
Use case: precise-object-edit. Asset type: blank text plate for animating an existing UI card. Edit target: the provided Jester gold-and-pink jeweled Orion Studio companion card. Produce the SAME card at exactly the same position, proportions, crop, transparent silhouette and composition. Remove ONLY these printed machine-label elements, restoring the underlying brushed metal / dark carbon / gold texture where they were: the yellow diagonal progress strip near the very top; SYSTEM ONLINE near the upper right; ORION STUDIO on the middle dark plate; the three white specification lines CHROMED JESTER CROWN / MECHANICAL HANDS / CARD-SUIT ARMOR; the large black JESTER name on the bottom silver plate; J.E.S.T.E.R COMPANION directly below it; COMPANION 05 inside its small rectangle; the bottom small sentence Your companion. A little unpredictable. Keep the empty label rectangle outline. Preserve EVERYTHING else: ALL pink graffiti, kisses, handwritten HA HA and 3301, hearts, the handwritten i <3 orion phrase, all jewels, gold and chrome borders, tiny logos, all barcodes, arrows, screen diagrams, OT-05 label, two bottom glowing circles and silhouette. Do not redraw or redesign the card. Do not move any panel or change typography of remaining elements. The removed labels should be naturally blank texture, not blurred or covered by opaque boxes. The transparent margin and original artwork placement must remain unchanged.
```
