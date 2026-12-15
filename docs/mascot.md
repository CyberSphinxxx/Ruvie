# Rui — Ruvie’s cinema companion

Production asset: `public/mascot/rui.png`.

Created with the built-in Image Generation tool on 2026-12-05. This is an original anime-inspired fox character, not a copy of the reference application’s mascot or any existing franchise character. The delivered PNG preserves the generated alpha channel. Keep the cream, charcoal and coral artwork intact across application themes; theme the surrounding surface and typography through the existing tokens.

The character is used as a small sidebar signature, in the Meet Rui panel, in the movie-night picker and in welcoming empty states. It does not interrupt viewing or continuously animate. Decorative copies have empty alternative text; standalone meaningful copies describe Rui as an anime fox cinema companion.

## Toast reactions

The [reaction sheet](../src/assets/rui-reactions.png) contains 12 transparent portraits generated with the built-in image generation tool using [Rui’s app icon](../src/assets/ruvie-logo.png) as the reference. [RuiToast](../src/components/RuiToast.tsx) pairs each action with a portrait and a status icon. Keep the reaction tied to the action so changes to the wording leave the expression intact. The message carries the meaning for screen readers.

The sheet measures 1448 × 1086 pixels. Each portrait uses a 340-pixel square. If you replace the sheet, check the frame coordinates against the new artwork, especially the ears and props.
