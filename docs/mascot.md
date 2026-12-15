# Rui — Ruvie’s cinema companion

Production asset: `public/mascot/rui.png`.

Created with the built-in Image Generation tool on 2026-12-05. This is an original anime-inspired fox character, not a copy of the reference application’s mascot or any existing franchise character. The delivered PNG preserves the generated alpha channel. Keep the cream, charcoal and coral artwork intact across application themes; theme the surrounding surface and typography through the existing tokens.

The character is used as a small sidebar signature, in the Meet Rui panel, in the movie-night picker and in welcoming empty states. It does not interrupt viewing or continuously animate. Decorative copies have empty alternative text; standalone meaningful copies describe Rui as an anime fox cinema companion.

## Toast reactions

The [reaction sheet](../src/assets/rui-reactions.png) contains 12 transparent portraits generated with the built-in image generation tool using [Rui’s app icon](../src/assets/ruvie-logo.png) as the reference. [RuiToast](../src/components/RuiToast.tsx) pairs each action with a portrait and a status icon. Keep the reaction tied to the action so changes to the wording leave the expression intact. The message carries the meaning for screen readers.

The sheet measures 1448 × 1086 pixels. Each portrait uses a 340-pixel square. If you replace the sheet, check the frame coordinates against the new artwork, especially the ears and props.

<details>
<summary>Reaction sheet generation prompt</summary>

```text
Use case: identity-preserve. A single transparent PNG sprite sheet for a React notification component. Image 1 is the exact character and illustration reference. Draw ONE clean landscape 4:3 sprite atlas with precisely FOUR columns and THREE rows, 12 isolated, equally-sized, uniform portraits of this same mascot, Rui, with different expressions and gestures. The sheet will be used directly in CSS. No other marks. Each cell is a square with the head centered and sized to fill ~80% of its height, leaving about 10% TRANSPARENT GAP on ALL sides, including ABOVE the ears and BELOW the scarf, no overlap between cells. All 12 cells show the whole head including BOTH ear tips and the coral scarf. No torso, only tiny cream paws for gestures. Keep Rui IDENTICAL to the reference: cream fluffy anime fox, extra-large upright ears with dark cocoa tips and peach inner ear tufts, fluffy ivory bangs, shining amber/coral eyes with brown lashes, tiny nose, orange coral knotted neckerchief. Same clean delicate dark brown anime linework, sharp simple cel shading and bright cream silhouette in every cell. Clear, bold expression differences readable even at 56px.
Order MUST be exactly the following left to right, row by row:
TOP ROW: 1. Oops, worried apologetic face, raised inner eyebrows, big watery amber eyes, downturned little mouth, one distinct blue sweat droplet by temple. 2. In love, blushing, red HEART shaped eyes, delighted smile. 3. Calm accepting face eyes closed soft neutral mouth, ears slightly relaxed. 4. Friendly cheeky WINK one eye closed, one open, open smile, one paw up waving.
MIDDLE ROW: 5. Reading, looking down at a small open red book held in paws below chin. 6. Clever smile wearing round dark rim glasses. 7. Thinking, glancing upward with paw on chin and small o mouth. 8. Cool grin wearing opaque black sunglasses.
BOTTOM ROW: 9. Excited, happy fox holding a little golden movie ticket near chin. 10. Celebrating, joyous squeezed closed chevron eyes laughing mouth, both paws up, tiny gold stars. 11. Shushing with a paw at the lips, alert round eyes. 12. Hugging a little yellow file folder, pleased gentle smile.
Make every one a distinct cute reaction. No letters, text, labels, numbers, boxes, frames, backgrounds, grid lines, speech balloons, drop shadows, white outline or white sticker borders. No full bodies, no humans. Use true transparent alpha in the entire empty area and gutters. Leave clean transparent space between all poses.
```

</details>

## Original full-body generation prompt

> Use case: stylized-concept. Create ONE original anime-style mascot character for Ruvie, a premium personal movie and anime streaming app. A charming small fox cinema usher named Rui: cream fur, charcoal ear tips, very large expressive coral amber eyes, a short charcoal jacket with a small coral scarf and tiny gold star lapel pin. Elegant clean anime linework, polished cel shading, refined Japanese character-design sensibility, warm confident and welcoming personality, gender neutral. Full body, seated relaxed with fluffy tail curled beside it, one forepaw raised in a subtle welcoming wave and the other holding a small blank cinema ticket. Mostly natural cream and charcoal with restrained warm coral accents that match a dark premium movie app. Sophisticated adorable proportions, distinct ears and silhouette readable at 96 pixels. Three-quarter front view, character centered, generous clear padding around all ears/tail/paws, no crop. Transparent background with genuine alpha; no backdrop, no scenery, no ground plane, no glow, no surrounding particles, no text, no watermark, no existing characters or franchise references. This is a production UI illustration, a single isolated high-quality cutout, not a logo, icon sheet or multiple character poses.
