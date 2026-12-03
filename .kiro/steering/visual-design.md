---
inclusion: fileMatch
fileMatchPattern: ["index.html", "src/player/style.css", "public/*.svg", "src/player/visualizer.ts"]
---
# Visual design rules
## Goal
- The Costume Contest judges a haunting, polished, unforgettable UI.
- In an audio game the screen is the instrument. The radio, the dial and the sound visualizer are what gets judged.
- Black is the background, never the whole design.
## Design language
- A 1940s tube radio: a bakelite or wood cabinet, a backlit glass dial window with an FM scale (88 to 108 MHz)
  where the three Stations sit, a needle that slides behind the glass, a rotary intensity knob, a speaker grille,
  a warm tube glow and a magic-eye tuning tube.
- Dark, warm, analog, amber. Nothing flashes.
## Motion budget
- Flash means any luminance or color change that repeats more than 3 times in 1 second. Never do it.
- Slow moves only. A breathing cycle lasts 2 seconds or longer.
- Every animation and transition is off under `prefers-reduced-motion`, and every state still shows in its final form.
- Lit_Scenery: filled, lit surfaces in palette blends behind the vector lines, with the BONE and NIGHT scenery accents for drawn detail; still no bitmap.
## Assets
- Use inline SVG, CSS gradients, or same-origin files under `public/`.
- No external URL, CDN or remote font.
- A new font, raster image or dependency needs the engine owner's OK first and a credit in `THIRD_PARTY.md`.
## Accessibility does not move
- Real controls only.
- Text contrast is at least 4.5:1. The tests check it.
- The visualizer stays `aria-hidden` and decorative.
- The layout works at 390 px width and at 200% zoom.
