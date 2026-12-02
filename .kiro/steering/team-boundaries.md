---
inclusion: always
---
# Team boundaries (engine and front end)
Two owners work in this repository at the same time. The engine owner works on the engine, story, audio, tools,
proxy and deploy. The front-end owner works on `spec/radio-visual-polish`, visual changes only.
Check this list before you edit a file.

## Engine work never edits
- `index.html`
- `src/player/style.css`
- `public/logo.svg`
- `public/favicon.svg`
- the contrast block of `test/player-units.test.ts`: the `lum`, `ratio` and `cssRules` helpers and the
  `describe('palette contrast from style.css ...')` block
- `test/radio-ui.hygiene.test.ts`

If an engine task needs to change one of these files, stop and ask the engine owner first.

## Front-end work never edits
- `src/engine/`, `src/intent/`, `src/adapters/`
- `src/player/main.ts`, `src/player/visualizer.ts` and the other `src/player/*.ts` logic modules
- `story/`, `proxy/`, `deploy/`, `public/audio/`, `tools/`
- `package.json`, `THIRD_PARTY.md`

## Visual work under `spec/radio-visual-polish`
The engine owner runs this spec. Its tasks may edit these files:
- `index.html`
- `src/player/style.css`
- `public/*.svg`
- `src/player/visualizer.ts`
- `src/player/main.ts`
- the contrast block of `test/player-units.test.ts`: the `lum`, `ratio` and `cssRules` helpers and the
  `describe('palette contrast from style.css ...')` block
- `test/radio-ui.hygiene.test.ts`

These grants apply to this spec's tasks only. For these files, those tasks do not need to stop and ask first.
Every other boundary in this file still holds. The "Ask the engine owner first" list still applies, so a font
still needs the engine owner's approval.

## Shared file: `docs/kiro-journal.md`
- Each task adds one new line at the top, as `CONTRIBUTING.md` describes.
- On a merge conflict, keep both lines, newest first.

## Ask the engine owner first
Do not add any of these without asking the engine owner:
- a new runtime dependency
- a new external URL
- a font
- a change to the Content Security Policy
