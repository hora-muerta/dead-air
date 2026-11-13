---
inclusion: always
---

# Accessibility rules (summary of docs/front-contract.md section 7)

Every UI change must keep these 10 rules. Full text: `docs/front-contract.md`.

1. The game is playable with no screen. Every control is a real element reachable by keyboard, with one polite live region.
2. Captions are always on. Text contrast is at least 4.5:1.
3. Respect `prefers-reduced-motion`. Nothing flashes.
4. The visualizer is decorative (`aria-hidden`). It is never the only way to know where something is.
5. Never use `innerHTML`, `document.write` or `eval` with game or player text. Use `textContent`.
6. The player's name and city stay in `localStorage` only. They never go in a URL, a request or analytics.
7. No third-party scripts, fonts or images from other origins. The CSP allows only 'self'.
8. No camera. The microphone works only on push-to-talk, with a sound and a text when it starts and stops.
9. No wake word and no always-on listening.
10. A credits/about screen is reachable by keyboard and screen reader, and it shows the NOTICE credit line.
