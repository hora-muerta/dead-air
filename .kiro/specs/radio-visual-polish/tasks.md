# Implementation Plan: Radio Visual Polish

## Overview

This plan builds the haunted tube-radio front end of `design.md` in the order of its "Delivery groups" table, which is
the order of impact for the demo video:

| Group | Tasks | What it gives the screen | Ends with |
|---|---|---|---|
| 0 | 1 | Nothing visible. `.kiro/steering/team-boundaries.md` grants this spec its files and `.gitignore` gains `.playwright-mcp/`, in one commit that holds those two files only. | none |
| 1 | 2 to 6 | The Cabinet with its badge, the Dial with the FM_Scale and Needle, one visible caption, the responsive skeleton. | Checkpoint 1 (task 6) |
| 2 | 7 to 9 | The Control_Pad and the Exit_Buttons. | Checkpoint 2 (task 9) |
| 3 | 24, 12, 13 (10 and 11 not needed) | The First_Person_View with the CRT overlay in the current `#surface` box, the Station_Silhouettes. | Checkpoint 3 (task 13) |
| 4 | 14 to 23 | State looks, Intensity_Knob, Visited_Map, Notice card, Credits overlay, favicon, first-paint phase, 200 % zoom, front contract, the gated Display_Font. | Checkpoint 4 (task 22) and the full-suite checkpoint (task 23) |
| 5 | 25 (25.1 to 25.35), 26 | Haunted_Scenery: the Prop_Table, the Room_Shell and Depth_Fog, the Flashlight_Cone, the Props, the Fear_Params, the Film_Grain, Radio_Static, Static_Burst, Camera_Shake and Shadow_Figure (Requirement 20). Then 25.16 to 25.27, "Props always visible" (Requirement 20.22 to 20.35, design D19): Edge_Silhouettes, floor-standing Props, the Self_Source and carousel anchors, steps going down, the 8 m fog depth, the 0.35 alpha floor and the 14 % minimum height. Then 25.28 to 25.31, the checkpoint 26b fixes (Requirement 11.7, 20.22, 20.27, 20.36): the Station_Silhouettes visible beside the Cabinet, no false exit at the edge, the ON AIR lamp minimum size and the black fill under each Prop. Scheduled right after group 3 (graph waves 19 to 39), before group 4, so the scenery is ready for the demo video. | Checkpoint 26, then checkpoint 26b, then checkpoint 26c |

Each group builds on the groups before it and can ship and be reviewed on its own. The code is TypeScript (strict),
tested with Vitest and fast-check, as in `design.md`.

### Rules for every task

- Work on the branch `spec/radio-visual-polish`.
- Edit only the files the task names. Every one of them is in the "Files that change" table of `design.md`, including
  `tools/e2e/play-all.mjs`, which only the e2e sub-tasks may edit (approved by the engine owner; see Notes). Task 8.6
  may also edit it, for one change to its added-element watcher (next rule).
- Do not touch `src/engine/`, `src/intent/`, `src/adapters/`, `src/player/phase.ts`, `src/player/routing.ts`,
  `story/`, `proxy/`, `deploy/`, `package.json` or `tools/` (design "Files that change", "Not changed"). The one
  exception is `tools/e2e/play-all.mjs`, and only inside the e2e sub-tasks (3.6, 4.3, 7.4, 8.8, 14.4, 15.3, 17.3,
  18.3, 20.2). Task 8.6 may also change the added-element watcher `WATCH_APP` in that file, as 8.6 describes, and
  nothing else there (approved by the owner at checkpoint 1). Checkpoint 1 (task 6) changed the markup check and that
  watcher with the owner's approval (see Notes).
- Add no runtime dependency and no external URL, and make no change to the Content Security Policy in
  `deploy/Caddyfile` (Requirement 2.1, 2.2).
- Use no `style` attribute, no `element.style`, no `setAttribute('style', …)`, no CSSOM write and no inline `<style>`.
  Values reach the screen only through attribute-keyed CSS, SVG geometry attributes and canvas drawing (design "How
  values reach the screen without inline style"; Requirement 2.3).
- Write Game_Text and UI strings with `textContent` only. Never use `innerHTML`, `outerHTML`, `insertAdjacentHTML`,
  `document.write`, `document.writeln`, `eval` or `new Function` (Requirement 2.4).
- Keep `#status` as the one `aria-live="polite"` element. A new control adds no announcement of its own (Requirement
  6.7, 7.9, 14.2).
- Give every decorative part `aria-hidden="true"`, no `tabindex` and no focusable child, and never make it the only
  source of a piece of game information (Requirement 2.7).
- Under Reduced_Motion nothing this spec adds may animate. A look selected by `body[data-phase]` or
  `body[data-station]` declares its transition, with the 350 ms hold, on its base rule only (design D4). Nothing may
  flash (Requirement 2.5, 2.6).
- When a task adds a rule that sets `color`, add the matching rows to the contrast block of
  `test/player-units.test.ts` in the same task: 4.5:1 for text, 3:1 for the focus ring (Requirement 2.8). The block
  already fails on an unlisted `color` rule, so this keeps `npm test` green.
- Keep the hygiene fixture anchors that `design.md` lists ("Page structure after the change") byte for byte, unless
  the task says it moves one.
- Run `npm test` before you close a task.
- Only task 1.1 commits, with `.kiro/steering/team-boundaries.md` and `.gitignore` in one commit. Every other task
  leaves its changes in the working tree for the owner to review and commit.
- End every task by adding one new line at the top of `docs/kiro-journal.md`, as `CONTRIBUTING.md` describes (see
  Notes for the format).

## Tasks

### Group 0: ownership

- [x] 1. Grant this spec its files in the team-boundaries steering (Requirement 1)
  - [x] 1.1 Edit `.kiro/steering/team-boundaries.md` and `.gitignore`, and commit the two files together
    - Check the branch with `git branch --show-current`. If it is not `spec/radio-visual-polish`, stop and ask.
    - Check that no file this task grants (index.html, style.css, public/*.svg, visualizer.ts, main.ts, the two test
      files) has an uncommitted change from this spec. If one has, stop and ask, because 1.5 requires the grant first.
    - Add a section, for example "Visual work under `spec/radio-visual-polish`", stating that this spec, run by the
      engine owner, may edit `index.html`, `src/player/style.css`, `public/*.svg`, `src/player/visualizer.ts` and
      `src/player/main.ts` (1.1).
    - In the same section, state that this spec may edit the contrast block of `test/player-units.test.ts` (the
      `lum`, `ratio` and `cssRules` helpers and the `describe('palette contrast from style.css ...')` block) and
      `test/radio-ui.hygiene.test.ts` (1.2).
    - State that these grants make the stop-and-ask step unnecessary for those files in this spec's tasks (1.4).
    - Add, do not remove: every existing line, every other boundary and the whole "Ask the engine owner first" list
      stay as they are. A font still needs the engine owner's approval (1.3; Requirement 18).
    - `.gitignore`: append the line `.playwright-mcp/` if it is not there, so Playwright captures can never be
      committed (owner's choice for baseline B14, requirements "Resolved during analysis", item 11). Confirm that
      `.gitignore` contains no `/.kiro` or `.kiro` line; it must never (hackathon rules).
    - Read `git diff` and confirm it shows added lines only, in these two files only.
    - Commit only these two files: `git add .kiro/steering/team-boundaries.md .gitignore` then
      `git commit -m "radio-visual-polish: task 1.1 team-boundaries grant and ignore .playwright-mcp"`. Check with
      `git show --stat HEAD` that the commit holds exactly these two files (1.5).
    - Kiro loads steering when a session starts. Start task 2.1 in a new session so the new boundaries are in context.
    - After the commit, add the journal line. It stays uncommitted, so the grant commit holds exactly the two files.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_
    - _Design: Files that change ("Requirement 1 comes first", the `.gitignore` row), Delivery groups (group 0)_

### Group 1: the radio and its dial (highest impact)

- [x] 2. Cabinet, badge and key caps (Requirement 3, 16)
  - [x] 2.1 Draw `public/logo.svg`
    - `viewBox="0 0 128 128"`: an arched cathedral-radio cabinet in `#1f140c` with a `#a8834f` edge, an amber
      (`#e8a33d`) dial arc with a needle, three grille slots, and a small glowing tube dot (`#ffb347`).
    - No text, no `<style>` element, no `style` attribute, no `href` or `xlink:href`, and no URL other than the
      `xmlns` declaration. Presentation attributes only.
    - The badge in task 2.2 and the Notice card in task 17.1 use this file. The favicon follows in task 19.1.
    - Journal line.
    - _Requirements: 16.1, 16.4_
    - _Design: Logo and favicon_

  - [x] 2.2 Build the Cabinet in `index.html`, `src/player/style.css`, `src/player/i18n.ts` and `src/player/main.ts`
    - `style.css` `:root`: add the palette tokens of the design table (`--bakelite-0..2`, `--brass`, `--brass-dark`,
      `--glass-0`, `--glass-1`, `--dial-ink`, `--needle`, `--key-0`, `--key-1`, `--lamp-off`, `--lamp-on-0`,
      `--lamp-on-1`, `--lamp-ink`, `--panel-0`, `--panel-1`) and `--display: Georgia, 'Times New Roman', serif`. The
      token lands here because the Dial legend in task 3.4 uses it. It holds the current serif stack, so no font
      changes (18.1, 18.3). Today's tokens stay.
    - `index.html`: wrap the radio in `.cabinet` as in "Page structure after the change": `.cabinet-top`
      (`aria-hidden="true"`) with `.on-air` holding `#on-air-text`, `<img class="badge" src="/logo.svg" alt=""
      width="48" height="48" />` and `.magic-eye`; the Dial and the knob row; then `.grille` holding `#surface`, which
      moves inside the Cabinet (3.1). Keep the skip link target, the single `canvas.radar` and every fixture anchor
      text. Add no `.deck` yet; task 7.2 adds it.
    - `style.css` Cabinet: `.cabinet` as a one-column grid with areas `"top" "dial" "knobs" "screen"`, the
      radio-shaped radius, the `--brass-dark` border, the inset trim ring and the bakelite gradients with every stop
      between `--bakelite-0` and `--bakelite-2`; `.grille` (area `screen`) with the dot-grid speaker cloth;
      `.cabinet-top` as a three-column flex row with `pointer-events: none`. `html, body` keep `--bg` (3.2, 3.3).
    - ON AIR lamp at rest: `.on-air` pill on `--lamp-off` with `color: var(--lamp-ink)`, small caps and
      `isolation: isolate`; `.on-air::before` lit layer (`--lamp-on-0` to `--lamp-on-1`, `z-index: -1`) at
      `opacity: 0` with `transition: opacity 500ms ease 350ms`. Task 14.2 adds the speaking look.
    - Magic_Eye at rest: `@property --eye-shadow { syntax: '<angle>'; inherits: false; initial-value: 64deg; }`, the
      conic gradient (dark wedge `#140d07`, amber fan `#d9a441`) in a dark glass ring, and
      `transition: --eye-shadow 600ms ease 350ms`. Task 14.2 adds the listening and ending looks.
    - Leave `.glow`, its `breathe` animation and the `.flourish` rule and keyframes byte for byte.
    - Key caps (baseline B15): one rule `.key, .knobs button, #options button` with the `--key-0` to `--key-1`
      gradient, a `--brass-dark` edge, `min-height: 44px; min-width: 44px`, `overflow-wrap: anywhere`, and an
      `:active` inset shadow with no transition. Keep `button[aria-pressed=true]` and the global `:focus-visible`
      outline.
    - `i18n.ts`: add `onAir` ("ON AIR" / "AL AIRE") to both locales. `main.ts` `renderTexts()` writes
      `#on-air-text` from `ui().onAir` with `textContent`.
    - Contrast block: `.on-air` text on `--lamp-off` and on the `.on-air::before` stops; key-cap text (`--ink`,
      `--amber`) on `--key-0` and `--key-1`; `.knobs label` on the `.cabinet` stops; the focus ring at 3:1 on each new
      surface (2.8).
    - Journal line.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 2.3, 2.7, 2.8, 16.3_
    - _Design: Shared visual rules (palette, contrast rule, the hold, keys, decorative parts), Cabinet, D10_

  - [ ]* 2.3 Add Cabinet and logo checks to `test/radio-ui.hygiene.test.ts`
    - `.cabinet-top` is `aria-hidden="true"` and holds no focusable element; `#surface` is a descendant of `.cabinet`;
      `.grille` has no role and no text; the `.flourish` and Reduced_Motion checks stay green.
    - `public/logo.svg` exists and holds no `<style`, `style=`, `href=` or `xlink:href`, and no `http` text other
      than the `xmlns` value.
    - Every `<img>` in `index.html` has a same-origin `src` and `alt=""`, and carries `aria-hidden="true"` or sits in
      an `aria-hidden` subtree.
    - Run each check on the real files (expect no finding) and on broken copies (expect a finding), as the file does.
    - Journal line.
    - _Requirements: 3.2, 3.4, 16.1, 16.3, 16.4, 2.7_

- [x] 3. Dial: Dial_Window, FM_Scale and Needle (Requirement 4)
  - [x] 3.1 Add `fmPosition` and `fmTicks` to `src/player/dial.ts`
    - `fmPosition(mhz)` = `sin(π/2 × clamp((mhz − 88) / 20, 0, 1))`; `NaN` gives 0 (design D1).
    - `fmTicks()` returns the constant table: every 1 MHz from 88 to 100, then 102, 104 and 108; `major` with a
      `label` at 88, 92, 96, 100 and 108; `label: null` elsewhere.
    - Pure: no DOM, no storage, no clock. Signatures and `FmTick` as in design "Data Models".
    - Journal line.
    - _Requirements: 4.1, 4.3_
    - _Design: Dial (FM_Scale law), Data Models (`dial.ts` additions)_

  - [x] 3.2 Write unit tests for `fmPosition` and `fmTicks` in `test/radio-visual.units.test.ts` (new file)
    - `fmPosition` at 88 → 0, 88.3 → 2.36 %, 94.7 → 50.23 %, 101.1 → 85.67 %, 108 → 100 %, to two decimals.
    - `NaN` → 0; values below 88 clamp to 0 and above 108 clamp to 1.
    - `fmTicks` holds exactly the listed frequencies, and the five labelled ticks are 88, 92, 96, 100 and 108.
    - Required by Requirement 2.10 (unit tests for every pure function this spec adds).
    - Journal line.
    - _Requirements: 2.10, 4.1, 4.3_

  - [x] 3.3 Write property test for `fmPosition` in `test/radio-visual.properties.test.ts` (new file)
    - **Property 4: FM_Scale position is monotone and bounded**
    - **Validates: Requirements 4.3**
    - Generator: `fc.double({ min: 88, max: 108 })` pairs. Oracle: result in [0, 1], 0 at 88, 1 at 108, strictly
      increasing; 88.3, 94.7 and 101.1 map to three increasing, distinct positions, 94.7 above the midpoint and 101.1
      in the upper part.
    - At least 100 runs. Tag: `// Feature: radio-visual-polish, Property 4: FM_Scale position is monotone and bounded`.
    - Required by Requirement 2.10.
    - Journal line.

  - [x] 3.4 Build the Dial_Window, FM_Scale and Needle in `index.html`, `src/player/style.css` and `src/player/main.ts`
    - `index.html`: after the legend, `<div class="dial-window" aria-hidden="true"><div class="fm-track"><svg
      id="fm-scale" class="fm-scale"></svg><div class="needle" aria-hidden="true"></div></div></div>`, then
      `.dial-stations` holding the three Dial `<label>` lines with their exact text. The SVG has no `viewBox` and no
      `xmlns`. The fieldset stays one group of three native radios in ascending frequency order (4.2).
    - `main.ts`: `buildFmScale()`, called once at boot. It creates children with
      `document.createElementNS(fmScale.namespaceURI, …)`: one `<line class="fm-tick">` per `fmTicks()` entry
      (`x1`/`x2` as `fmPosition × 100` percent, `y1="38%"`, `y2="58%"`, `fm-tick major` runs to 66 %), one
      `<text class="fm-num">` per labelled tick at `y="26%"` with `text-anchor` `start` at 88, `end` at 108 and
      `middle` otherwise and its numeral set with `textContent`, and one `<circle class="fm-pip" data-station="…"
      r="4" cy="82%">` per Station at `fmPosition(world.dial)`. Only geometry attributes, classes and `data-station`
      are set. No namespace URL string appears in the source.
    - `style.css` Dial: `.dial` resets the fieldset border and padding (`display: grid; gap: .75rem`);
      `.dial legend` keeps `color: var(--dim)` with `font: 1.25rem/1.2 var(--display)`; `.dial-window` with its
      brass border, radius, `--glass-1`/`--glass-0` radial gradient, glass sheen layer and inset shadow;
      `.fm-track { position: relative; height: 4.25rem; z-index: 1; }`; `.fm-scale` with `color: var(--dial-ink)`;
      `.fm-tick`, `.fm-num` (`.8rem` Georgia), `.fm-pip` (`fill: var(--brass-dark); transition: fill 300ms ease
      350ms`) and one lit-pip rule per Station on `.dial[data-station="X"] .fm-pip[data-station="X"]`.
    - Needle: the base rule from the design (3 px line, `--needle` gradient, glow shadow, `pointer-events: none`,
      `transition: left .6s ease`) and exactly these three position rules:
      `.dial[data-station="tower"] .needle { left: 2.36%; }`, `.dial[data-station="maze"] .needle { left: 50.23%; }`,
      `.dial[data-station="booth"] .needle { left: 85.67%; }` (4.3, 4.5, 4.6).
    - Station tiles: `.dial-stations` one per row, three columns `repeat(3, minmax(0, 1fr))` from 56em;
      `.dial label` as a key-cap tile on `var(--key-1)` (keeps the `dialTile` contrast entry) with
      `overflow-wrap: anywhere`; `.dial label:has(input:checked)` keeps its amber look; radios stay visible with
      `accent-color: var(--amber)` (4.7, 15.4).
    - `test/radio-ui.hygiene.test.ts`: move the two Needle fixture anchors in the "Needle positions are keyed on
      data-station" broken copies (`.dial[data-station="booth"] .needle { left: calc(100% - (100% - 1rem) / 6); }`
      and `.dial[data-station="maze"] .needle { left: 50%; }`) to the new rules, so the broken copies still break.
    - Contrast block: `.fm-num` (`--dial-ink`) and the focus ring on the `--glass-0` and `--glass-1` stops;
      `.dial legend` on the `.cabinet` stops.
    - Journal line.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 15.4, 18.1, 2.3, 2.7, 2.8_
    - _Design: Dial, D1, Page structure after the change_

  - [ ]* 3.5 Add Dial checks to `test/radio-ui.hygiene.test.ts`
    - Each `.dial[data-station="X"] .needle` rule gives `left` equal to `(fmPosition(world.dial) × 100).toFixed(2)`
      percent for the world `X` read from `story/X.json`, and the three values are distinct.
    - `.dial-window`, `#fm-scale` and `.dial-stations` exist; `.dial-window` is `aria-hidden="true"` and holds no
      focusable element; the Dial stays one fieldset of three radios in ascending frequency order.
    - Real files give no finding; broken copies (a wrong percentage, a missing rule) give one.
    - Journal line.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.8_

  - [ ]* 3.6 Add the Dial label e2e check
    - At 390×844, each Station tile's label box is at most two line heights tall.
    - Edits `tools/e2e/play-all.mjs` (approved by the engine owner). Deferred: skipped in the first pass (see Notes).
    - Journal line.
    - _Requirements: 4.7, 15.4_

- [x] 4. One visible caption (Requirement 14)
  - [x] 4.1 Hide `#status` visually and add `#sysline` in `index.html`, `src/player/style.css` and `src/player/main.ts`
    - `index.html`: move `#caption` (no `aria-live`) to right after the Cabinet and add
      `<p id="sysline" class="sysline" aria-hidden="true"></p>` after it. `#status` keeps its markup, its
      `aria-live="polite"` and its class (14.2, 14.3). Neither moved element is focusable, so the Tab order does not
      change.
    - `style.css`: the exact clip pattern from the design on `#status, .vh` (`position: absolute; width: 1px;
      height: 1px; margin: -1px; padding: 0; border: 0; overflow: hidden; clip-path: inset(50%); white-space:
      nowrap;`). Never `display: none`, `visibility: hidden`, the `hidden` attribute, `aria-hidden` or a zero font
      size on `#status`. `.sysline { min-height: 1.5em; margin: 0; color: var(--dim); font-size: .95rem; }`.
    - `main.ts`: add `announceSystem(text)`, which calls `announce(text)` and sets `#sysline` with `textContent`.
      Use it where `startTalking()` and its session end announce today (micOn, micOff, micDenied, noVoice), in
      `feedLoading()` for the `loading_text` effect, in `tuneFailed()`, and as `announce: announceSystem` for
      `createFailureNotice` (audioFailed). Never use it for narration, hint or bulletin text (14.1).
    - `interpret()` keeps calling `announce(joinLive(…))`, one Live_Region write per routed batch (14.6).
      `playSentence`, `liveText`, `joinLive` and `announce` do not change (14.4, 14.5).
    - `speak()` empties `#sysline` when a new sentence starts.
    - Contrast block: `.sysline` (`--dim`) on the page background.
    - Journal line.
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 2.4, 2.8_
    - _Design: One visible caption, D5_

  - [ ]* 4.2 Add caption checks to `test/radio-ui.hygiene.test.ts`
    - Exactly one element has `aria-live`, it is `polite`, and none has `aria-live="assertive"` or `role="alert"`.
    - `#status` has the clip pattern (`position: absolute`, 1 px size, `overflow: hidden`, `clip-path: inset(50%)`),
      and no rule sets `display: none` or `visibility: hidden` on it.
    - `#sysline` is `aria-hidden="true"` and not live.
    - Source check: `main.ts` writes `#sysline` only inside `announceSystem` and `speak`.
    - Real files give no finding; broken copies (a second live region, `display: none` on `#status`, a third writer
      of `#sysline`) give one.
    - Journal line.
    - _Requirements: 14.1, 14.2, 14.3_

  - [ ]* 4.3 Add the one-caption e2e check
    - While a narration plays: `#caption` holds its transcript, `#status` holds it too with a 1×1 bounding box, and
      no other visible element holds that text.
    - Edits `tools/e2e/play-all.mjs` (approved by the engine owner). Deferred: skipped in the first pass (see Notes).
    - Journal line.
    - _Requirements: 14.1, 14.3_

- [x] 5. Responsive skeleton (Requirement 15)
  - [x] 5.1 Add the single breakpoint and the narrow layout in `src/player/style.css`
    - One breakpoint, `@media (min-width: 56em)`. Below it everything is one column in DOM order.
    - `main` padding `clamp(.75rem, 3vw, 1.5rem)`; grid tracks use `minmax(0, …)`; flex rows wrap; tiles and keys
      keep `overflow-wrap: anywhere`; text sizes in `rem`.
    - Cap widths with `min()` against `100%`; `#radio { max-width: 64rem; }` so the radio fills a 1280 px window
      (3.3). The Cabinet stays one column until task 7.2 adds the deck and the two-column rule.
    - No CSS `order`, no grid placement that puts an element before an earlier DOM element, no positive `tabindex`
      (15.3).
    - Media queries change layout only, never a colour (15.5).
    - Journal line.
    - _Requirements: 15.1, 15.3, 15.4, 15.5, 3.3_
    - _Design: Responsive layout, Layout and Tab order, D2_

- [x] 6. Checkpoint 1: visual review of group 1
  - Run `npm test` and make sure every test passes.
  - Run the existing e2e suite with `CHROME=/usr/bin/google-chrome-stable npm run e2e`. Every check that passes today
    must still pass (Requirement 2.9). The deferred e2e sub-tasks add no new checks in the first pass.
  - Run the `visual-review` skill. It starts `npm run dev` (Vite on 127.0.0.1:5173), drives the Playwright MCP, takes
    captures at 1280×900 and 390×844 only, then stops the server and deletes `.playwright-mcp/`.
  - Captures for this checkpoint (design "Visual-review checkpoints", checkpoint 1): the Notice card in English and in
    Spanish (still plain until task 17.1), the Cabinet at rest, the Dial with the Needle on each Station (Tower, Maze,
    Booth), the one visible caption, and the phone layout at 390×844.
  - Captures are scratch output. Never commit them. Check with `git status --short` that nothing from
    `.playwright-mcp/` and no image file is left.
  - Fix every item of the returned list, most visible first, before group 2 starts, then run `npm test` again. Pass an
    item that needs a file outside this spec's list to the owner.
  - Ensure all tests pass, ask the user if questions arise.
  - Journal line.

### Group 2: on-screen controls

- [x] 7. Control_Pad (Requirement 6)
  - [x] 7.1 Add the Control_Pad and Exit_Button strings to `src/player/i18n.ts`
    - English and Spanish, in the existing `UI` shape: `move` ("Move" / "Moverse"), `navForward` ("Forward" /
      "Avanzar"), `navLeft` ("Turn left" / "Girar a la izquierda"), `navAct` ("Act" / "Actuar"), `navRight`
      ("Turn right" / "Girar a la derecha"), `navBack` ("Back" / "Atrás"), `navListen` ("Listen around" /
      "Escuchar alrededor"), `waysYouKnow` ("Ways you know" / "Caminos que conoces"), `lockedSuffix` (", locked" /
      ", bajo llave").
    - "Listen around" names the `listen` action and keeps it apart from "Hold to talk" (6.5).
    - Journal line.
    - _Requirements: 6.5, 6.6, 7.6, 7.8_
    - _Design: Data Models (`i18n.ts` additions), Control_Pad (label table)_

  - [x] 7.2 Build the Control_Pad and the deck in `index.html`, `src/player/style.css` and `src/player/main.ts`
    - `index.html`: add `<div class="deck">` inside `.cabinet` after `.grille`, holding `#pad` (`role="group"`,
      `aria-labelledby="pad-label"`) with `<p id="pad-label" class="deck-label"></p>` and `.pad-grid` holding six
      `<button class="key" type="button">` in this DOM order: `#pad-forward` (`data-key="ArrowUp"`), `#pad-left`
      (`ArrowLeft`), `#pad-act` (`Enter`), `#pad-right` (`ArrowRight`), `#pad-back` (`ArrowDown`), `#pad-listen`
      (`e`) (6.1).
    - `main.ts`: `wirePad()`, called once from `boot()`. Each click runs `keyToAction(b.dataset.key ?? '')` from
      `src/adapters/touch-keyboard.ts` and, when it returns an action and a game state exists, `doAction(a)`, exactly
      as the same key on the Game_Surface (6.2, 6.3, 6.4). No announce call (6.7). Do not edit `src/adapters/` and add
      no key or gesture mapping anywhere else.
    - `apply()` keeps moving focus to the Game_Surface after the step (haunted-radio-ui R8.5); add no exception for
      the pad.
    - `renderTexts()` writes `#pad-label` from `ui().move` and the six labels from `navForward`, `navLeft`, `navAct`,
      `navRight`, `navBack` and `navListen` with `textContent` (6.6).
    - `style.css` layout: `.deck` takes grid area `deck`; from `@media (min-width: 56em)` the Cabinet becomes
      `grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); grid-template-areas: "top top" "dial dial" "knobs knobs"
      "screen deck"`. Below 56em the area list gains `"deck"` after `"screen"`.
    - `style.css` pad: `.pad-grid` as in the design (three columns, areas `". fwd ." "left act right" ". back
      listen"`, `max-width: 24rem`, centred); one `grid-area` rule per button; a direction glyph per key through
      `::before { content: "…" / ""; color: var(--amber); }` (↑ ← ● → ↓ ◎). Keys stay at least 44 × 44 px through the
      key-cap rule. No transition and no animation (6.8).
    - Contrast block: the glyph colour (`--amber`) on the key-cap stops; `.deck-label` on the `.cabinet` stops.
    - Keep the caption above the fold at 1280×900 (Notes, "Caption above the fold").
    - Journal line.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 2.4, 2.8, 15.3_
    - _Design: Control_Pad, D2, Layout and Tab order, Cabinet (wide layout)_

  - [ ]* 7.3 Write unit tests for the Control_Pad mapping in `test/radio-visual.units.test.ts`
    - Read `index.html` as text: exactly six `#pad button[data-key]`, and `keyToAction` of their keys gives `forward`,
      `turn_left`, `act`, `turn_right`, `back` and `listen`, in DOM order.
    - No `data-key` names a key that `keyToAction` maps to `talk_start`, `help`, `repeat`, `toggle_lang`, `menu` or
      `option`.
    - Source check: `main.ts` holds no `case 'ArrowUp'`-style key switch; `touch-keyboard.ts` stays the only key map.
    - Journal line.
    - _Requirements: 6.2, 6.4, 6.5_

  - [ ]* 7.4 Add the Control_Pad parity e2e check
    - From the same game state, each pad button produces the same Live_Region text as its key.
    - Edits `tools/e2e/play-all.mjs` (approved by the engine owner). Deferred: skipped in the first pass (see Notes).
    - Journal line.
    - _Requirements: 6.2, 6.3_

- [x] 8. Exit_Buttons (Requirement 7)
  - [x] 8.1 Create `src/player/exits.ts`
    - Export `ExitDir`, `exitDirection`, `KnownExits`, `noKnownExits`, `knownExitsStep`, `ExitButton` and
      `exitButtons` with the signatures in design "Data Models". Import only engine types.
    - `exitDirection(headingDeg, facingDeg)`: `(headingDeg − facingDeg + 360) mod 360` → ahead 0, right 90, behind
      180, left 270; other angles snap to the nearest quarter; a non-finite input gives `'ahead'` (7.5).
    - `knownExitsStep(prev, worldId, nodeId, events)`: a `set_scene` to a different node, or a different `worldId`,
      starts an empty set at that node; a `set_scene` to the same node keeps the set; `offer_options` adds each
      `exitId`; `announce` with `sys: { kind: 'exit', exitId }` adds that id; `announce` with
      `sys: { kind: 'options', exitIds }` adds each id. First-named order, no duplicates. Any other event or a
      malformed value changes nothing. If the folded node is not `nodeId` at the end, return an empty set at `nodeId`
      (7.1, 7.3).
    - `exitButtons(node, known, state)`: only ids that are exits of `node`, and only while `known.nodeId === node.id`;
      `direction` from `exitDirection`; `label` = `exit.phrases[state.lang][0] ?? exit.id`; `locked` when
      `requiresLock` is set and not in `state.unlocked`. Sort by direction (ahead, left, right, behind), then by
      Known_Exit order (7.2, 7.5, 7.6, 7.8).
    - Pure: no DOM, no storage, no clock, never throws on bad input.
    - Journal line.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.8_
    - _Design: Exit_Buttons (logic, Maze rule), Data Models (`exits.ts`), D6, Error Handling_

  - [x] 8.2 Write property test for `exitDirection` in `test/radio-visual.properties.test.ts`
    - **Property 2: Exit_Direction is the relative heading**
    - **Validates: Requirements 7.5**
    - Generator: `fc.constantFrom(0, 90, 180, 270)` for both angles, plus a few non-`Heading` and non-finite values.
      Oracle: the mod formula, and `'behind'` exactly when `headingDeg === (facingDeg + 180) % 360`, as `main.ts`'s
      back rule.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 2: …`. Required by Requirement 2.10.
    - Journal line.

  - [x] 8.3 Write property test for the Known_Exit fold in `test/radio-visual.properties.test.ts`
    - **Property 1: The Known_Exit set never exceeds what the Engine named, and resets on a node change**
    - **Validates: Requirements 7.1, 7.3, 7.4**
    - Generator: random lists of events built from a real world's exit ids (`offer_options`, `announce` exit,
      `announce` options, `set_scene` to any node, noise events). Oracle: after folding, `ids` are a subset of the ids
      named since the last `set_scene` to a different node, with no duplicate and in first-named order, and the set
      belongs to the current node.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 1: …`. Required by Requirement 2.10.
    - Journal line.

  - [x] 8.4 Write property test for the Exit_Button view model in `test/radio-visual.properties.test.ts`
    - **Property 3: Exit_Buttons show every Known_Exit of the node and nothing more**
    - **Validates: Requirements 7.2, 7.4, 7.8**
    - Generator: a real world node, a folded Known_Exit set, a random `facingDeg` and random `unlocked` subsets.
      Oracle: button ids equal the named ids that are exits of the node, one button each; `locked` and `direction`
      match their definitions.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 3: …`. Required by Requirement 2.10.
    - Journal line.

  - [x] 8.5 Write unit tests for `exits.ts` in `test/radio-visual.units.test.ts`
    - `exitDirection` table for all 16 `Heading` pairs, plus `NaN`.
    - `knownExitsStep` keeps the set on a `set_scene` to the same node (the `listen` and `act` case) and empties it on
      a different node; first-named order with a duplicate id.
    - Maze case with the real `step` and `story/maze.json`: the set is empty at `m_entrance` facing 0; after turning
      away and back to face `in`, it holds `in`, and `exitButtons` gives one "ahead" button.
    - `exitButtons` on the Tower node that holds `front_door`: `locked` is true until `keypad` is in `unlocked`, then
      false; an id that is not an exit of the node gives no button.
    - Required by Requirement 2.10 (including the Maze case).
    - Journal line.
    - _Requirements: 2.10, 7.3, 7.4, 7.5, 7.8_

  - [x] 8.6 Render the Exit_Buttons in `index.html`, `src/player/style.css` and `src/player/main.ts`
    - `index.html`: in `.deck` after `#pad`, add `#exits` (`role="group"`, `aria-labelledby="exits-label"`) with
      `<p id="exits-label" class="deck-label"></p>` and `.compass` holding four empty
      `<div class="exit-cell" data-dir="…">` in the order ahead, left, right, behind.
    - `main.ts`: `let known = noKnownExits(world.id, world.startNodeId)`. `run(events)` sets
      `known = knownExitsStep(known, world.id, s.nodeId, events)` from `s.events` only, then calls `renderExits()`.
      The touch-choices offer that `main.ts` builds after repeated misses is not counted (D6). `beginGame()` and
      `restart()` reset `known` for the new state. `renderTexts()` writes `#exits-label` from `ui().waysYouKnow` and
      calls `renderExits()`.
    - `renderExits()`: empties each cell with `replaceChildren()`, then adds one `<button type="button" class="key
      exit">` per `exitButtons()` model to the cell of its direction, with a `.exit-label` span set by
      `textContent`. For a locked exit it adds a `.lock-mark` span (`aria-hidden="true"`) and a `.vh` span holding
      `ui().lockedSuffix`, so the accessible name says it is locked; the button stays operable (7.8). A click sends
      one `{ type: 'go', exitId }` through `apply` (7.7). No announce call (7.9).
    - `style.css`: the `.compass` grid from the design (areas `". ahead ." "left you right" ". behind ."`, kept height
      when empty), the four `.exit-cell[data-dir]` area rules, the `.compass::after` centre dot, and `.lock-mark` as a
      small amber padlock from borders only. No transition and no animation (7.11).
    - `tools/e2e/play-all.mjs` (approved by the owner at checkpoint 1): in the added-element watcher `WATCH_APP`,
      allow an added `button` only when its parent is an `.exit-cell` inside `#exits`, together with the spans
      `renderExits()` puts inside it (`.exit-label`, and for a locked exit `.lock-mark` and `.vh`). This follows the
      same pattern as the `#options` buttons. Every other added element is still recorded. Change nothing else in
      that file, and the existing e2e suite must still pass.
    - Keep the caption above the fold at 1280×900 (Notes, "Caption above the fold").
    - Journal line.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 2.4, 15.3_
    - _Design: Exit_Buttons (parts, script, CSS), D2, D6_

  - [ ]* 8.7 Add Control_Pad and compass checks to `test/radio-ui.hygiene.test.ts`
    - Six `#pad button[data-key]`; four `.exit-cell[data-dir]` in the order ahead, left, right, behind.
    - `#pad` and `#exits` are `role="group"` and their `aria-labelledby` points at an existing element.
    - Real files give no finding; broken copies (a missing pad button, cells out of order) give one.
    - Journal line.
    - _Requirements: 6.1, 7.9, 15.3_

  - [ ]* 8.8 Add the Exit_Button e2e check
    - In the Maze, no Exit_Button exists before the first exit announcement; clicking one moves the player as a `go`
      does.
    - Edits `tools/e2e/play-all.mjs` (approved by the engine owner). Deferred: skipped in the first pass (see Notes).
    - Journal line.
    - _Requirements: 7.2, 7.4, 7.7_

- [x] 9. Checkpoint 2: visual review of group 2
  - Run `npm test` and make sure every test passes.
  - Run the existing e2e suite with `CHROME=/usr/bin/google-chrome-stable npm run e2e`. Every check that passes today
    must still pass (Requirement 2.9). The deferred e2e sub-tasks add no new checks in the first pass.
  - Run the `visual-review` skill (it starts and stops `npm run dev` and deletes `.playwright-mcp/`). Captures at
    1280×900 and 390×844 only.
  - Captures for this checkpoint (design checkpoint 2): the Control_Pad, and Exit_Buttons in each direction including a
    locked exit. These go beyond the skill's standard list, so take one screenshot per state: press Listen around at a
    node with several exits so the Engine names them, and capture the Tower node with `front_door` before the keypad
    is solved for the Lock_Mark.
  - Check "Caption above the fold" (Notes) at 1280×900 on the first scene of each Station.
  - Never commit captures. Check with `git status --short` that nothing from `.playwright-mcp/` and no image is left.
  - Fix every item of the returned list before group 3 starts, then run `npm test` again.
  - Ensure all tests pass, ask the user if questions arise.
  - Journal line.

### Group 3: First_Person_View and backdrops

Task 24 replaces the flat radar of tasks 10 and 11 (design D11). Tasks 10 and 11 keep their numbers for the record and
are not needed; do not run them. Task 24 needs `exitDirection` and `KnownExits` from `src/player/exits.ts` (task 8.1)
and the `known` set in `src/player/main.ts` (task 8.6), so it starts only after group 2.

- [x] 24. First_Person_View (Requirement 19)
  - [x] 24.1 Add the First_Person_View pure functions to `src/player/visualizer.ts`
    - Add the constants and functions of design "Data Models" (First_Person_View block): `blipToListenerPoint`,
      `projectPoint`, `doorways`, `doorwayQuad`, `shortestDelta`, `panStep`, `walkStep`, `idleSway`, `flicker`,
      `lightAlpha`, `lightRadius`, `fadeLights`, and the Listener_Space Trail functions `trailStep`, `trailAlpha`,
      `stillTrail` and `movingIds`, with the types `ViewParams`, `Projected`, `Doorway`, `Pan`, `Walk`, `Light`,
      `TrailPoint` and `ViewScene`.
    - `doorways` imports `exitDirection` and `KnownExits` from `src/player/exits.ts` (task 8.1). Write no second
      direction formula (D12). Only Known_Exit ids that are exits of the node, only while `known.nodeId === node.id`.
    - `fadeLights` reuses `fadeMarks` for each light's alpha and carries the Listener_Space point by id.
    - Every function is pure: no DOM, no clock (time is an argument), no randomness, never throws. A non-finite input
      returns the rest value the design names.
    - `blipMarks`, `fadeMarks`, `paintRadar`, `Mark`, `PAD`, `MAX_DISTANCE_M`, `FADE_MS`, `RING_COLOUR` and
      `MARK_COLOUR` do not change, so `test/player-units.test.ts` needs no edit.
    - Journal line.
    - _Requirements: 19.5, 19.6, 19.7, 19.8, 19.9, 19.10, 19.11, 19.12, 19.13, 19.14, 19.15, 19.18_
    - _Design: First_Person_View (Listener_Space, View_Projection, doorways, Sound_Lights, Trail, motion functions),
      D11, D12, Data Models_

  - [x] 24.2 Add the painter `paintView` to `src/player/visualizer.ts`
    - `RadarContext` gains `moveTo`, `lineTo` and `closePath` only; a real `CanvasRenderingContext2D` still satisfies
      it, and `paintRadar` still compiles against it.
    - `paintView(g, width, height, scene)` draws in this order: `clearRect`; the Floor_Grid (alpha falls with depth);
      the Horizon_Line; the Doorway_Frames and one Behind_Arrow when a doorway has `dir` behind; the Trail dots; the
      Sound_Lights (glow, then core); then resets `globalAlpha` to 1 (19.2 to 19.6, 19.9).
    - Colours from the Cabinet palette only (`MARK_COLOUR` `#e8a33d`, `RING_COLOUR` `#3a2f22`, highlight `#ffb347`).
    - A zero-size canvas draws nothing; a scene with no lights or no doorways draws the rest with no error (19.20).
    - Journal line.
    - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.9, 19.20_
    - _Design: First_Person_View (Floor_Grid and Horizon_Line, Doorway_Frames and the Behind_Arrow, Sound_Lights,
      Painter)_

  - [x] 24.3 Write property test for the View_Projection in `test/radio-visual.properties.test.ts`
    - **Property 10: The View_Projection keeps left, right, ahead and depth**
    - **Validates: Requirements 19.8, 19.9, 19.10, 19.12**
    - Generators and oracle as in design "Testing Strategy", row 10: ahead on the centre line, left and right by the
      sign of `x`, farther on a ray gives a smaller `size`, `null` behind or closer than 0.1 m.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 10: …`. Required by Requirement 2.10.
    - Journal line.

  - [x] 24.4 Write property test for `blipToListenerPoint` in `test/radio-visual.properties.test.ts`
    - **Property 11: A Blip's Listener_Space point round-trips to its azimuth, elevation and distance**
    - **Validates: Requirements 19.8**
    - Generators and oracle as in design "Testing Strategy", row 11.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 11: …`. Required by Requirement 2.10.
    - Journal line.

  - [x] 24.5 Write property test for the Doorway_Frame placement in `test/radio-visual.properties.test.ts`
    - **Property 12: Doorway_Frames follow the Known_Exits and Exit_Direction**
    - **Validates: Requirements 19.5, 19.6, 19.7, 7.2, 7.5**
    - Generators and oracle as in design "Testing Strategy", row 12, on real nodes of `story/*.json`.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 12: …`. Required by Requirement 2.10.
    - Journal line.

  - [x] 24.6 Write property test for the motion bounds in `test/radio-visual.properties.test.ts`
    - **Property 13: Pan, Walk_Motion, Idle_Sway and Light_Flicker are bounded and slower than the Flash limit**
    - **Validates: Requirements 19.12, 19.13, 19.14, 19.15**
    - Generators and oracle as in design "Testing Strategy", row 13, including negative, `NaN` and `Infinity` inputs.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 13: …`. Required by Requirement 2.10.
    - Journal line.

  - [x] 24.7 Write property test for the Trail fade in `test/radio-visual.properties.test.ts`
    - **Property 8: The Trail only fades and never flashes**
    - **Validates: Requirements 19.11, 19.15, 9.8**
    - Generators and oracle as in design "Testing Strategy", row 8, with Listener_Space Trail points.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 8: …`. Required by Requirement 2.10 and 9.8.
    - Journal line.

  - [x] 24.8 Write property test for the Sound_Lights and the painter in `test/radio-visual.properties.test.ts`
    - **Property 14: Sound_Lights grow and brighten with nearness and gain, and the painter stays bounded**
    - **Validates: Requirements 19.9, 19.15, 9.8**
    - Generators and oracle as in design "Testing Strategy", row 14, through a recording fake `RadarContext`.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 14: …`. Required by Requirement 9.8.
    - Journal line.

  - [x] 24.9 Write unit tests for the First_Person_View in `test/radio-visual.units.test.ts`
    - `doorways` at all 16 pairs of exit `headingDeg` and `facingDeg` (0, 90, 180, 270 each) on a one-exit fake node:
      ahead, right, behind or left as the relative heading says. Two exits in one direction give slots 0 and 1; an id
      that is not a Known_Exit gives no doorway; `doorwayQuad` is `null` for behind.
    - `projectPoint`, `panStep`, `walkStep`, `idleSway`, `flicker`, `trailStep`, `stillTrail`, `movingIds`,
      `fadeLights` and `paintView` examples as listed in design "Testing Strategy", "Unit tests".
    - Required by Requirement 2.10 and 19.24.
    - Journal line.
    - _Requirements: 2.10, 19.5, 19.6, 19.7, 19.10, 19.12, 19.13, 19.14, 19.20, 19.24_

  - [x] 24.10 Wire the First_Person_View and the Reduced_Motion snapshot in `src/player/main.ts`
    - Keep the view state: `pan`, `walk`, `lights` and `trail`. In `run(events)`, a new `facingDeg` starts a Pan from
      the current Shown_Facing and empties the Trail; a new `nodeId` starts a Walk_Motion (continuing from the current
      `t` if one is running) and empties the Trail and the lights (19.12, 19.13).
    - With motion on, each frame makes one `soundRadar(world, s, t)` call (19.17), then `panStep`, `walkStep`,
      `fadeLights`, `trailStep`, `idleSway` (3 CSS px × `devicePixelRatio`) and `doorways(node, known, s.facingDeg)`,
      and calls `paintView` instead of `paintRadar`.
    - With Reduced_Motion on, the loop stays stopped. `syncRadar()` paints one still snapshot after each non-tick
      step, after a Station change, after a restart and when the Credits_Screen closes, with no Pan, no Walk_Motion,
      no sway, flicker 1, and a still tail from `STILL_TRAIL_SAMPLES` extra `soundRadar` samples taken at that
      snapshot only (19.16).
    - `clearRadar()` and a `fresh` sync also reset the view state. A missing canvas, 2D context or `AudioContext`
      still makes the draw return false and stops the loop, as today.
    - Read only `soundRadar`, the node's exits, `known`, `facingDeg` and `nodeId`. Do not edit `src/engine/` or
      `story/` (19.18).
    - Keep the caption above the fold at 1280×900 (Notes, "Caption above the fold").
    - Journal line.
    - _Requirements: 19.11, 19.12, 19.13, 19.14, 19.16, 19.17, 19.18, 19.19, 19.21, 9.6, 9.7_
    - _Design: First_Person_View (Frame loop), D8, D11, D12, Error Handling_

  - [x] 24.11 Add the CRT overlay in `index.html` and `src/player/style.css`, keeping the current box
    - This moves the Phosphor_Screen work of the old task 11.1 here, without the round scope.
    - `index.html`: add `<div class="phosphor" aria-hidden="true"></div>` inside `#surface`, after the canvas. The
      canvas keeps `aria-hidden="true"`, `tabindex="-1"` and its exact fixture text.
    - `style.css` `.phosphor`: `position: absolute; inset: 0; border-radius: inherit; pointer-events: none` with the
      glass tint, the vignette and the still scanlines as three background layers. Nothing moves (19.22, 9.1).
    - `style.css` `#surface`: no change. It keeps its current box, height rule, radius and `background: #000`; do not
      add the round scope, `aspect-ratio` or the bezel shadows (19.21).
    - The canvas keeps `pointer-events: none` (19.19). The Station_Silhouettes stay as task 12 builds them (19.23).
    - Contrast block: no change, since `#surface` keeps its background.
    - Keep the caption above the fold at 1280×900 (Notes, "Caption above the fold").
    - Journal line.
    - _Requirements: 19.19, 19.21, 19.22, 19.23, 9.1, 2.3, 2.7_
    - _Design: First_Person_View (Box and overlay), Radar and Phosphor_Screen (the `.phosphor` rule only)_

  - [x] 24.13 Write property test for the doorway fade and grid symmetry in `test/radio-visual.properties.test.ts`
    - **Property 15: Doorways cross-fade once during a Pan, and the Floor_Grid maps onto itself under a quarter turn**
    - **Validates: Requirements 19.3, 19.5, 19.12, 19.15**
    - Added at checkpoint 3 (task 13 follow-up, owner-approved turn-jump fix, design D14).
    - Tests: the `describe('Property 15: …')` block in `test/radio-visual.properties.test.ts` (about line 1158) with
      three properties at 200 runs each, tagged `// Feature: radio-visual-polish, Property 15: …`.
    - Unit tests in `test/radio-visual.units.test.ts`: `describe('panDoorFade: the doorway cross-fade during a Pan
      (R19.12, R19.15; D14)')` › "keeps the old set for the first half, then fades monotonically to the new set, alphas
      in [0, 1]", and in `describe('paintView on a recording fake context …')` › "the first frame of a 90 degree turn
      still draws doorway frames and as many grid segments as at rest (D14)".
    - Journal line already written at checkpoint 3.

    - Flaky fix (3 Dec 2026): the no-Flash test sorted values that could be NaN, which left NaN mid-array and counted a false direction change. It now filters non-finite values before sorting and asserts separately that `panDoorFade` of a non-finite value returns the rest state (0, 1). Test only; `src/` unchanged.
  - [ ]* 24.12 Add First_Person_View checks to `test/radio-ui.hygiene.test.ts`
    - `.phosphor` is `aria-hidden="true"` and holds no focusable element; there is still exactly one `canvas.radar`;
      the `.radar ignores pointer input` check stays green.
    - The `#surface` rule has no `aspect-ratio` and no `border-radius: 50%`.
    - Source check: `src/player/visualizer.ts` and `src/player/main.ts` hold no `getContext('webgl` and no
      `getContext('webgl2`.
    - Real files give no finding; broken copies (`.phosphor` without `aria-hidden`, a second canvas, a round
      `#surface`) give one.
    - Journal line.
    - _Requirements: 19.1, 19.19, 19.21, 9.1_

- [ ] 10. Not needed (replaced by task 24): Radar painter and Trail (Requirement 9)
  - [ ]* 10.1 Not needed (replaced by task 24.1 and 24.2): Extend the painter in `src/player/visualizer.ts`
    - Not needed. Do not run. Superseded by design D11.

  - [ ]* 10.2 Not needed (replaced by task 24.3): Write property test for the radar geometry
    - Not needed. Do not run. Property 7 is superseded by Property 10.

  - [ ]* 10.3 Not needed (replaced by task 24.7): Write property test for the Trail
    - Not needed. Do not run. Property 8 is adapted and tested in task 24.7.

  - [ ]* 10.4 Not needed (replaced by task 24.8): Write property test for the painter's brightness
    - Not needed. Do not run. Property 9 is superseded by Property 14.

  - [ ]* 10.5 Not needed (replaced by task 24.9): Write unit tests for the painter and the Trail
    - Not needed. Do not run.

  - [ ]* 10.6 Not needed (replaced by task 24.10): Wire the Trail and the still snapshot in `src/player/main.ts`
    - Not needed. Do not run.

- [ ] 11. Not needed (replaced by task 24): Phosphor_Screen and round scope (Requirement 9.1)
  - [ ]* 11.1 Not needed (replaced by task 24.11): Add the Phosphor_Screen in `index.html` and `src/player/style.css`
    - Not needed. Do not run. The `.phosphor` overlay moves to task 24.11; the round scope is dropped and `#surface`
      keeps its current box.

  - [ ]* 11.2 Not needed (replaced by task 24.12): Add Phosphor_Screen checks to `test/radio-ui.hygiene.test.ts`
    - Not needed. Do not run.

- [x] 12. Station_Silhouettes (Requirement 11)
  - [x] 12.1 Draw `public/silhouette-tower.svg`, `public/silhouette-maze.svg` and `public/silhouette-booth.svg`
    - Each file: `viewBox="0 0 1600 700"`, presentation attributes only, no `<text>` element, no `<style>`, no
      `style` attribute, no reference to another file or origin.
    - Tower: a tall apartment block against the night with rows of dark windows and one window high up lit in dim
      amber (`#7a5424`) (11.2).
    - Maze: a dark fairground carousel with a striped cone roof, poles and three horse shapes, unlit (11.3).
    - Booth: a studio wall with a boxed "ON AIR" sign whose letters are paths, in `#6b2414` on `#24110b` (11.4).
    - Fills stay between `#120c08` and `#2a1c10`, except the lit window and the sign.
    - Journal line.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 2.3_
    - _Design: Station_Silhouettes (assets)_

  - [x] 12.2 Show the silhouettes in `index.html` and `src/player/style.css`
    - `index.html`: `<div class="silhouette" aria-hidden="true">` as the first child of `#radio`, with three empty
      spans `.sil.sil-tower`, `.sil.sil-maze` and `.sil.sil-booth`.
    - `style.css`: `#radio { position: relative; isolation: isolate; }`; `.silhouette` fixed full-window at
      `z-index: -1` with `pointer-events: none` and `overflow: hidden`; `.sil` base rule at `opacity: 0` with
      `transition: opacity 900ms ease 350ms` (the hold); one `background-image: url(/silhouette-X.svg)` per span;
      `body[data-station="X"] .sil-X { opacity: .55; }` for the three Stations, with no transition on the look rule.
    - The Dial radios keep reporting the Station; the backdrop adds no text (11.5).
    - Journal line.
    - _Requirements: 11.1, 11.5, 11.6, 2.5, 2.6, 2.7_
    - _Design: Station_Silhouettes (parts, CSS), D4_

  - [ ]* 12.3 Add silhouette checks to `test/radio-ui.hygiene.test.ts`
    - `.silhouette` is `aria-hidden="true"` and holds nothing focusable.
    - Each `.sil-X` background URL is same-origin and the file exists under `public/`.
    - Each silhouette SVG holds no `<style`, no `style=` and no reference to another origin.
    - Real files give no finding; broken copies give one.
    - Journal line.
    - _Requirements: 11.1, 11.5, 2.3_

- [x] 13. Checkpoint 3: visual review of group 3
  - Run `npm test` and make sure every test passes.
  - Run the existing e2e suite with `CHROME=/usr/bin/google-chrome-stable npm run e2e`. Every check that passes today
    must still pass (Requirement 2.9). The deferred e2e sub-tasks add no new checks in the first pass.
  - Run the `visual-review` skill (it starts and stops `npm run dev` and deletes `.playwright-mcp/`). Captures at
    1280×900 and 390×844 only.
  - Captures for this checkpoint (design checkpoint 3): the First_Person_View on each Station (Tower, Maze, Booth); a
    turn (one screenshot mid-Pan and one after it); a walk (one during the Walk_Motion and one after it); the Maze bells
    with their Trail; the view in its 390×844 box; and each Station_Silhouette (Tower, Maze, Booth). These go beyond
    the skill's standard list, so take one screenshot per state.
  - Ask the owner to confirm two review points: Doorway_Frames for Known_Exits only (design D12), and the view tuning
    values (requirements Open Questions 8 and 9).
  - Check "Caption above the fold" (Notes) at 1280×900 on the first scene of each Station.
  - Never commit captures. Check with `git status --short` that nothing from `.playwright-mcp/` and no image is left.
  - Fix every item of the returned list before group 4 starts, then run `npm test` again.
  - Ensure all tests pass, ask the user if questions arise.
  - Journal line.

### Group 4: state looks and the remaining screens

- [ ] 14. State looks from `data-phase` (Requirement 10)
  - [ ] 14.1 Draw `public/static-grain.svg`
    - A still `feTurbulence` noise tile whose colours are mapped into `#0d0906` to `#4a2f14`, never lighter than
      `--glass-1`, so the grain over the Dial_Window keeps the numeral contrast.
    - No `<animate>` element, no `<style>`, no `style` attribute, no reference to another file or origin.
    - Journal line.
    - _Requirements: 10.4, 2.3_
    - _Design: State looks (notes on `static-grain.svg`)_

  - [ ] 14.2 Add the phase looks to `src/player/style.css`
    - Base rules, each the only place its transition is declared, with the 350 ms hold: `.dial-window::before`
      (speaking backlight, `--glass-1` to `--glass-0`, rest `opacity: .45`), `.dial-window::after` (grain,
      `url(/static-grain.svg)`, rest 0), `.on-air` (`text-shadow: none` with its transition), `.glow::after`
      (listening glow, rest 0), `.phosphor::before` (grain, rest 0) and `.phosphor::after` (cold vignette, rest 0), as
      written in design "State looks".
    - Look rules, which change target values only: `speaking` lights `.on-air::before` (1), gives `.on-air` its
      `0 0 .6em #ff6a3d` text-shadow and raises `.dial-window::before` to 1 (10.2); `listening` sets `.magic-eye`
      `--eye-shadow` to 10deg and `.glow::after` to 1 (10.3); `loading` sets `.dial-window::after` to .55 and
      `.phosphor::before` to .4, still, so it stays visible under Reduced_Motion (10.4); `ending` sets
      `.phosphor::after` to 1, `.dial-window::before` to .15 and `--eye-shadow` to 150deg (10.5). `waiting`,
      `notice` and `credits` add no look.
    - Replace the instant `body.listening .glow` background swap with the `.glow::after` look, so the glow and the
      Magic_Eye move together. `main.ts` keeps setting `body.listening`; add no writer of `data-phase`,
      `data-station` or `data-intensity` (10.1).
    - Leave `.glow`, `breathe`, the `.flourish` rule and the single Reduced_Motion block unchanged. Add no spinner, no
      progress bar and no keyframe whose name holds `load`, `spin`, `rotat` or `progress`.
    - Every look is decorative and repeats what the Live_Region and the audio already give (10.8).
    - Journal line.
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 2.5, 2.6_
    - _Design: State looks, Shared visual rules (the hold), D4_

  - [ ]* 14.3 Add the hold checks to `test/radio-ui.hygiene.test.ts`
    - No rule whose selector holds `[data-phase=` or `body[data-station=` declares `transition` or `animation`.
    - Every property such a rule sets appears in the `transition` of its target element's base rule, with a delay of
      at least 350 ms.
    - `.glow` still has no `transition`; the `.flourish`, single Reduced_Motion block and no-spinner-keyframe checks
      stay green.
    - Broken copies must be reported: a look rule with its own `transition`, and a base rule with a 100 ms delay.
    - This check is the only automated guard of the Flash bound for state looks (D4); keep it even when time is short.
    - Journal line.
    - _Requirements: 10.6, 10.7, 2.5, 2.6, 11.6_

  - [ ]* 14.4 Add the Reduced_Motion e2e check
    - With Reduced_Motion emulated, every visible element's computed animation is `none` and its
      `transition-duration` is `0s`, in the notice, loading, speaking, listening, waiting, ending and credits phases.
    - Edits `tools/e2e/play-all.mjs` (approved by the engine owner). Deferred: skipped in the first pass (see Notes).
    - Journal line.
    - _Requirements: 2.5, 10.7_

- [ ] 15. Rotary Intensity_Knob (Requirement 5)
  - [ ] 15.1 Build the knob in `index.html`, `src/player/style.css` and `src/player/main.ts`
    - `index.html`: `.knob` holds the existing `#intensity-label`, a `.knob-body` with the range input
      (`type="range" min="1" max="3" step="1" value="1"`, unchanged) and `<span class="knob-pointer"
      aria-hidden="true"></span>`, and `<span class="knob-scale" aria-hidden="true">` with `#knob-l1`, `#knob-l2`,
      `#knob-l3` (5.1).
    - `style.css`: replace the old `input[type=range]` rule with the knob CSS from the design (`#intensity` drawn as
      the knob face with `appearance: none`, transparent track, invisible thumb, `.knob-body`, `.knob-pointer` at
      `rotate(-120deg)` with `transition: transform .4s ease`, its `::before` amber pointer,
      `body[data-intensity="2"]` at `0deg` and `body[data-intensity="3"]` at `120deg`, `.knob-scale`) and the
      `@media (forced-colors: active)` fallback to the native slider (5.2, 5.3).
    - `main.ts` `renderTexts()` writes `#knob-l1` to `#knob-l3` from `ui().intensityText` with `textContent`. The
      `change` handler and `aria-valuetext` stay as today (5.4).
    - No colour or brightness changes with the level (5.6); the pointer moves in one step under Reduced_Motion (5.5).
    - Contrast block: `.knob-scale` (`--dim`) on the `.cabinet` stops; the focus ring on the knob face.
    - Keep the caption above the fold at 1280×900 (Notes, "Caption above the fold").
    - Journal line.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 2.3, 2.8_
    - _Design: Intensity_Knob_

  - [ ]* 15.2 Add knob checks to `test/radio-ui.hygiene.test.ts`
    - Three `body[data-intensity]` pointer states with distinct transforms (the base rule counts as level 1).
    - `#intensity` keeps `type="range" min="1" max="3" step="1"`; `.knob-pointer` and `.knob-scale` are
      `aria-hidden="true"`.
    - Real files give no finding; broken copies give one.
    - Journal line.
    - _Requirements: 5.1, 5.3_

  - [ ]* 15.3 Add the knob e2e check
    - The knob takes focus by Tab, and the arrow keys change the level as before.
    - Edits `tools/e2e/play-all.mjs` (approved by the engine owner). Deferred: skipped in the first pass (see Notes).
    - Journal line.
    - _Requirements: 5.1_

- [ ] 16. Visited_Map (Requirement 8)
  - [ ] 16.1 Create `src/player/map.ts`
    - Export `MapMode`, `mapMode`, `MapPoint`, `MapModel` and `projectMap` with the signatures in design "Data
      Models". Import only engine types.
    - `mapMode(worldId)`: `'stacked'` for the Tower, `'plan'` otherwise (8.5).
    - `projectMap(world, visited, nodeId, facingDeg)`: plan `u = x`, `v = z`; stacked `v = −y`, `u = x − 0.5 × z`.
      Bounds from the visited nodes only (D7), one scale for both axes, `span = max(du, dv, 6 m)`, centred, 12 %
      margin, into 0..100 with `+y` down. One point per distinct visited id that is a node of the world; `current` on
      `nodeId`; `facing` at the current point with `deg = facingDeg`, or `null` when the current node is not visited;
      `floors` holds the screen `y` of each visited floor (`round(y / 3) × 3`) in stacked mode. Empty `visited` gives
      an empty model (8.1, 8.2, 8.3, 8.4).
    - Pure, never throws on bad input.
    - Journal line.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.8_
    - _Design: Visited_Map (projection), Data Models (`map.ts`), D7, Error Handling_

  - [ ] 16.2 Write property test for visited-only output in `test/radio-visual.properties.test.ts`
    - **Property 5: The Visited_Map draws visited nodes only**
    - **Validates: Requirements 8.1, 8.2**
    - Generator: random subsets of a real world's node ids, with duplicates and unknown ids, as `visited`, plus a
      current id and a facing. Oracle: point ids equal the distinct visited ids that are nodes; no unvisited point;
      exactly the current point is `current`, and `facing` is non-null, when the current node is visited.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 5: …`. Required by Requirement 2.10.
    - Journal line.

  - [ ] 16.3 Write property test for Tower floor stacking in `test/radio-visual.properties.test.ts`
    - **Property 6: Tower floors stack by height**
    - **Validates: Requirements 8.5**
    - Generator: random subsets of Tower node ids at distinct `y`. Oracle: the higher-`y` node gets the smaller screen
      `y`, and a node's screen `y` depends only on its `y`.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 6: …`. Required by Requirement 2.10.
    - Journal line.

  - [ ] 16.4 Write unit tests for `map.ts` in `test/radio-visual.units.test.ts`
    - The Tower after visiting `f6_landing`, `f5_landing` and `f4_landing` draws floor 6 above floor 5 above floor 4.
    - A Maze plan with `m_entrance` and `m_hall` draws the hall above the entrance.
    - One visited node lands at the centre; an empty `visited` gives an empty model.
    - Required by Requirement 2.10.
    - Journal line.
    - _Requirements: 2.10, 8.2, 8.5_

  - [ ] 16.5 Render the Visited_Map in `index.html`, `src/player/style.css` and `src/player/main.ts`
    - `index.html`: `<svg id="visited-map" class="visited-map" viewBox="0 0 100 100" aria-hidden="true"></svg>` as
      the first child of `.deck`, before `#pad`. It is not focusable, so the Tab order does not change.
    - `main.ts` `renderMap()`: rebuild the children from `projectMap(world, s.visited, s.nodeId, s.facingDeg)` with
      `document.createElementNS(map.namespaceURI, …)`: floor lines (`.map-floor`), one circle per point
      (`.map-node`, the current one larger as `.map-current` with a `.map-ring`), and the facing arrow as a path
      (`.map-facing`) placed with a `transform` attribute. Geometry goes in attributes only. Call it where
      `syncRadar()` runs after a non-tick step, and in `beginGame()` and `restart()`, so a Station switch draws only
      the new Station's nodes (8.8).
    - `style.css`: `.visited-map` (`width: min(100%, 10rem); aspect-ratio: 1`, brass border, dark radial background)
      and the `.map-*` fills and strokes from the design. No text, no transition, no animation (8.7).
    - Keep the caption above the fold at 1280×900 (Notes, "Caption above the fold").
    - Journal line.
    - _Requirements: 8.1, 8.3, 8.4, 8.6, 8.7, 8.8, 2.3, 2.7_
    - _Design: Visited_Map (parts, script, CSS)_

  - [ ]* 16.6 Add Visited_Map checks to `test/radio-ui.hygiene.test.ts`
    - `#visited-map` is `aria-hidden="true"` and holds no focusable element.
    - Real files give no finding; a broken copy without `aria-hidden` gives one.
    - Journal line.
    - _Requirements: 8.6_

- [ ] 17. Notice_Screen as a broadcast card (Requirement 12)
  - [ ] 17.1 Style the Notice card and the warm-up in `index.html` and `src/player/style.css`
    - `index.html`: add `<img class="logo" src="/logo.svg" alt="" aria-hidden="true" width="96" height="96" />` at
      the top of `#notice`. Every Notice element keeps its markup and reading order (12.1).
    - `style.css` card: `#notice` with `max-width: 38rem`, `clamp()` padding, radius, `--brass-dark` border, the
      `--panel-0` to `--panel-1` gradient and the double inset rule; `.logo` centred; `h1` in `var(--display)` at
      1.6 rem in `--amber` with letter spacing and a thin `--brass-dark` rule; the content notice in `--ink`; the help
      lines keep `.status` in `--dim`; `#notice button` joins the key-cap rule and `button.primary` keeps its amber
      edge and text.
    - `#btn-credits-notice { display: block; margin: 1.25rem auto 0; }`, and the `<details>` above it gets no bottom
      margin, so the gap is 1.25 rem (12.4).
    - Warm-up: `@keyframes warmup { from { filter: brightness(.3) saturate(.5); } to { filter: none; } }` and
      `#radio:not([hidden]) .cabinet { animation: warmup 1.6s ease-out 1 both; }`: one rise in 1.6 s, once per
      session, stopped by the global Reduced_Motion block (12.2, 12.3).
    - Contrast block: `h1`, `#notice p`, `details`, `summary`, `legend`, `label`, `.status`, the inputs and the keys on
      the `--panel-0` and `--panel-1` stops (12.5).
    - Journal line.
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 16.3, 18.1, 2.8_
    - _Design: Notice_Screen as a broadcast card_

  - [ ]* 17.2 Add Notice checks to `test/radio-ui.hygiene.test.ts`
    - The privacy-before-start and two-fields checks stay green; the Notice order check lists the ids in order.
    - `#btn-credits-notice` has a `margin-top` of at least 1 rem and the element before it has no bottom margin.
    - The `warmup` keyframes are one rise that ends at `filter: none`, played once, in at most 2 s.
    - Real files give no finding; broken copies (a 0 margin, a 3 s warm-up, an infinite warm-up) give one.
    - Journal line.
    - _Requirements: 12.1, 12.2, 12.4_

  - [ ]* 17.3 Add the Notice gap e2e check
    - The gap between the `<details>` and the Credits button is at least 18 px (1 rem) at 1280×900 and 390×844.
    - Edits `tools/e2e/play-all.mjs` (approved by the engine owner). Deferred: skipped in the first pass (see Notes).
    - Journal line.
    - _Requirements: 12.4_

- [ ] 18. Credits_Screen as a modal overlay (Requirement 13)
  - [ ] 18.1 Style the Credits overlay in `src/player/style.css`
    - `#credits` as in the design: `position: fixed; inset: 0; z-index: 30; margin: auto`, `width: min(40rem,
      calc(100% - 2rem))`, `height: fit-content`, `max-height` in `vh` then `dvh`, `overflow-y: auto`,
      `overscroll-behavior: contain`, the `--panel-0` to `--panel-1` gradient, the `--brass-dark` border, and the
      `0 0 0 100vmax rgb(0 0 0 / .8)` spread shadow as the dimmed overlay (13.1, 13.4).
    - `#credits h2` uses `var(--display)` at 1.4 rem (18.1). The existing `h2`, `h3`, `p`, `li` and link colours stay.
    - Markup and script do not change: `role="dialog"`, `aria-modal="true"`, the inert list and the focus moves stay
      (13.2, 13.3). No transition and no animation (13.5); CSS only (13.6).
    - Contrast block: the `#credits` entry reads the new stops.
    - Journal line.
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 18.1, 2.8_
    - _Design: Credits_Screen as a modal overlay_

  - [ ]* 18.2 Add Credits checks to `test/radio-ui.hygiene.test.ts`
    - The existing Credits checks stay green.
    - `#credits` is `position: fixed` with a spread box-shadow and declares no `transition` or `animation`.
    - Real files give no finding; broken copies give one.
    - Journal line.
    - _Requirements: 13.1, 13.5_

  - [ ]* 18.3 Add the Credits overlay e2e check
    - Opened from the radio: the heading has focus, the panel is inside the viewport at 1280×900 and 640×450, Tab
      stays inside the dialog, and closing it returns focus to the opener.
    - Edits `tools/e2e/play-all.mjs` (approved by the engine owner). Deferred: skipped in the first pass (see Notes).
    - Journal line.
    - _Requirements: 13.1, 13.2, 13.4_

- [ ] 19. Favicon and first-paint phase (Requirements 16, 17)
  - [ ] 19.1 Redraw `public/favicon.svg`
    - `viewBox="0 0 64 64"`: the same arch and dial arc as `public/logo.svg`, with thicker strokes on `#070605`,
      replacing today's ring-and-needle mark. `<link rel="icon" href="/favicon.svg">` stays.
    - No text, no `<style>`, no `style` attribute, no `href` or `xlink:href`, no URL other than `xmlns`.
    - Journal line.
    - _Requirements: 16.2, 16.4_
    - _Design: Logo and favicon_

  - [ ] 19.2 Set `data-phase="notice"` on `<body>` in `index.html`
    - Open the body as `<body data-phase="notice">`, with no other `data-phase` value, no inline script and no
      `style` (17.1, 17.3).
    - `main.ts` does not change: `showPhase()` writes `phaseOf(initialPhase)`, which is `notice`, and `setData` writes
      only on a change (17.2).
    - `test/radio-ui.hygiene.test.ts`: move the `skipLinkFirst` broken-copy anchor `swap('<body>', …)` to
      `<body data-phase="notice">`, so that broken copy still breaks.
    - Journal line.
    - _Requirements: 17.1, 17.2, 17.3_
    - _Design: First-paint phase_

  - [ ]* 19.3 Add favicon and first-paint checks to `test/radio-ui.hygiene.test.ts`
    - `public/favicon.svg` holds no `<style`, `style=`, `href=` or `xlink:href`, and no `http` text other than the
      `xmlns` value.
    - `body` carries exactly `data-phase="notice"`, and it equals `phaseOf(initialPhase)` imported from
      `src/player/phase.ts`.
    - Real files give no finding; broken copies (a `loading` value, a missing attribute) give one.
    - Journal line.
    - _Requirements: 16.2, 16.4, 17.1, 17.2_

- [ ] 20. 200 % zoom pass and front contract (Requirements 15, 14, 17)
  - [ ] 20.1 Finish the 200 % zoom layout in `src/player/style.css`
    - Check every width rule against a 640×450 CSS px viewport (1280×900 at 200 %) and add any cap that is still
      missing: `#notice` 38 rem, `#credits` `min(40rem, 100% − 2rem)`, `#surface` `min(100%, 28rem, 70vh)`,
      `.pad-grid` 24 rem, `.visited-map` 10 rem.
    - The full-window layers (silhouettes, the Credits shadow) add no scroll width; a long voice list scrolls inside
      the Credits panel.
    - Fix any rule that still makes the page scroll sideways or cuts off a control or the caption. Layout only, never a
      colour (15.5).
    - Keep the caption above the fold at 1280×900 (Notes, "Caption above the fold").
    - Journal line.
    - _Requirements: 15.1, 15.2, 15.3, 15.5_
    - _Design: Responsive layout_

  - [ ]* 20.2 Add the responsive e2e check
    - At 1280×900, 390×844 and 640×450 with device scale factor 2: `document.documentElement.scrollWidth` is at most
      `innerWidth`; every control and `#caption` has a non-empty box inside the viewport width; the Tab sequence of
      element ids is the same at all three sizes.
    - Edits `tools/e2e/play-all.mjs` (approved by the engine owner). Deferred: skipped in the first pass (see Notes).
    - Journal line.
    - _Requirements: 15.1, 15.2, 15.3_

  - [ ] 20.3 Update section 8 of `docs/front-contract.md`
    - `index.html` now carries `data-phase="notice"` on `<body>`; remove the line that says `body` has no attribute at
      first paint.
    - Add that `#status` is visually hidden (still the one polite Live_Region) and that `#sysline` (`aria-hidden`)
      shows the system messages that have no caption.
    - Journal line.
    - _Requirements: 14.1, 14.3, 17.1_
    - _Design: First-paint phase, One visible caption, Files that change_

- [ ] 21. Display_Font gate (Requirement 18)
  - [ ]* 21.1 Add the `--display` checks to `test/radio-ui.hygiene.test.ts`
    - Every rule that uses `var(--display)` sets a font size of at least 1.25 rem (the `font` shorthand counts).
    - `@font-face` appears only when both `public/fonts/Limelight-Regular.ttf` and `public/fonts/OFL.txt` exist.
    - Real files give no finding; broken copies (a 1 rem title, an `@font-face` with no file) give one.
    - Journal line.
    - _Requirements: 18.1, 18.3, 18.4_

  - [ ]* 21.2 Add Limelight, only after the engine owner approves it
    - Do not start without the engine owner's explicit approval of Limelight in the current session. Without it, skip
      this task: `--display` keeps the serif stack and no font file is added (18.3; team-boundaries "Ask the engine
      owner first").
    - Add `public/fonts/Limelight-Regular.ttf`, the original TTF from the source the owner names, unmodified, not
      subset and not converted, and `public/fonts/OFL.txt` beside it (18.4, 18.5).
    - `style.css`: `@font-face { font-family: 'Limelight'; src: url(/fonts/Limelight-Regular.ttf)
      format('truetype'); font-display: swap; }` and `--display: 'Limelight', Georgia, 'Times New Roman', serif`.
      Use it only at 1.25 rem or larger; colours do not change (18.2, 18.6, 18.7).
    - `THIRD_PARTY.md`: a row naming Limelight, Nicole Fally / Sorkin Type Co, SIL OFL 1.1, the Reserved Font Name
      "Limelight", the source, the version and the date you checked the license (18.5).
    - No CSP change: `default-src 'self'` already allows same-origin fonts (18.2).
    - Journal line, recording the approval.
    - _Requirements: 18.2, 18.4, 18.5, 18.6, 18.7_
    - _Design: Display_Font gate, D9_

- [ ] 22. Checkpoint 4: final visual review (full capture list for the video)
  - Run `npm test` and make sure every test passes.
  - Run the existing e2e suite with `CHROME=/usr/bin/google-chrome-stable npm run e2e`. Every check that passes today
    must still pass (Requirement 2.9). The deferred e2e sub-tasks add no new checks in the first pass.
  - Run the `visual-review` skill with its full capture list (Notice in English and Spanish, the radio on each
    Station, the Option_List, push-to-talk, the Credits dialog, an ending screen, the radio at 390×844). It starts and
    stops `npm run dev` and deletes `.playwright-mcp/`. Captures at 1280×900 and 390×844 only.
  - Also capture (design checkpoint 4): the speaking, loading and ending looks; the Intensity_Knob at each level; the
    Visited_Map; the Credits overlay; the radar at 390×844. The skill cannot hold the listening state, so the
    listening look is judged from its CSS and reported as "styled but not seen". A state that could not be reached is
    reported as "not captured".
  - Check "Caption above the fold" (Notes) at 1280×900 on the first scene of each Station.
  - Never commit captures. Check with `git status --short` that nothing from `.playwright-mcp/` and no image is left.
  - Fix every item of the returned list before the demo video is recorded, then run `npm test` again.
  - Ensure all tests pass, ask the user if questions arise.
  - Journal line.

- [ ] 23. Final checkpoint: full suite
  - Run `npm test`, `npm run lint`, `npm run typecheck` and `CHROME=/usr/bin/google-chrome-stable npm run e2e`.
    Every one must pass with all changes of this spec applied (Requirement 2.9).
  - Every e2e check that passes today must still pass. If a deferred e2e sub-task was done, its new checks pass too.
  - Check that `package.json`, `deploy/` and `src/engine/` have no change from this spec (Requirement 2.1, 2.2).
  - Ensure all tests pass, ask the user if questions arise.
  - Journal line.

### Group 5: Haunted_Scenery (Requirement 20)

This group makes the First_Person_View scary and alive (design "Haunted_Scenery (Requirement 20)", D15 to D18). In the
Task Dependency Graph it is scheduled right after group 3 (waves 19 to 28, and waves 29 to 36 for 25.16 to 25.27, and waves 37 to 39 for 25.28 to 25.31), so the scenery is ready before the demo
video is recorded; group 4 and the final checkpoint (task 23) then run after it and cover it. Task 25 needs the
First_Person_View of task 24 (done). Every sub-task is required (no `*`): Requirement 20.21 and 2.10 ask for the
Prop_Table coverage test, the Fear_Params and Flash property tests and the Shadow_Figure test. The "Rules for every
task" above apply. Task 25 edits `src/player/props.ts` (new), `src/player/visualizer.ts`, `src/player/main.ts`,
`test/radio-visual.units.test.ts` and `test/radio-visual.properties.test.ts` only; it edits no file in `src/engine/`
or `story/`. No new SVG file is added (design "Resolved during analysis" item 25).

Sub-tasks 25.16 to 25.27 come from the "Props always visible" change (Requirement 20.22 to 20.35, design D19), after
checkpoint 26 found no Prop in the starting view of `f6_landing`, `f3_landing`, `m_carousel` and `b_lobby`. They edit
the same five files as task 25 and nothing in `src/engine/` or `story/`, and they do not change `GRID_FAR_M`. Every one
is required (no `*`): Requirement 20.35 asks for their property and unit tests. They run in graph waves 29 to 36, and
checkpoint 26b (a re-run of task 26) follows them.
Sub-tasks 25.28 to 25.31 come from the checkpoint 26b findings (the faint drip is skipped and stays as specified):
25.28 moves the Station_Silhouettes (Requirement 11.7), 25.29 draws no Edge_Silhouette for a source straight behind
(Requirement 20.22, 20.34), 25.30 gives the ON AIR lamp a minimum size (Requirement 20.27) and 25.31 fills each Prop
box with black before its strokes (Requirement 20.36). 25.28 edits `index.html`, `src/player/style.css` and
`public/silhouette-*.svg` only (granted by team-boundaries); 25.29 to 25.31 edit `src/player/visualizer.ts` and the two
test files. None edits `src/engine/` or `story/`, and none changes `GRID_FAR_M`. Every one is required (no `*`).
Checkpoint 26c (a re-run of task 26) follows them.

- [x] 25. Haunted_Scenery (Requirement 20)
  - [x] 25.1 Add the Prop_Table module `src/player/props.ts`
    - Add `propFor(soundRef)`, `knownSoundRefs()`, and the `PropKind` and `PropSpec` types of design "Data Models"
      (`src/player/props.ts` block). Pure: no DOM, no clock, no randomness; never throws.
    - Cover every `soundRef` of the three story files, one Prop_Kind each (several refs may share a kind), as the
      design Prop_Table lists. An unknown `soundRef` returns `{ kind: 'fallback', structural: false, danger: false }`.
      Only `onAir` has `danger` true; the `amb/*` refs are environment effects, except `amb/stairwell_breath`, which
      maps to `stairs`.
    - Journal line.
    - _Requirements: 20.3, 20.4, 20.5_
    - _Design: Haunted_Scenery (Prop_Table), `src/player/props.ts`, D16_

  - [x] 25.2 Write the Prop_Table coverage unit test in `test/radio-visual.units.test.ts`
    - For every `soundRef` read from `story/tower.json`, `story/maze.json` and `story/booth.json`, assert
      `propFor(soundRef).kind !== 'fallback'`; an invented `soundRef` gives `fallback`; `knownSoundRefs()` holds no
      duplicate; only `onAir` has `danger` true; `amb/stairwell_breath` maps to `stairs`.
    - Required by Requirement 2.10 and 20.4.
    - Journal line.
    - _Requirements: 2.10, 20.4_
    - _Design: Testing Strategy (Unit tests, Prop_Table coverage)_

  - [x] 25.3 Add `fearParams`, `fog` and the Haunted_Scenery constants to `src/player/visualizer.ts`
    - Add `CEIL_M`, `BACK_WALL_M`, `CONE_DEG`, `CONE_AMBIENT`, `GRAIN_FRAME_MS`, `BURST_MS`, `BURST_COOLDOWN_MS`,
      `SHAKE_MS`, `SHAKE_PX`, `DANGER_ACCENT`, the `FearParams` type, `fearParams(level)` and `fog(depthM, fogPow)`
      from design "Data Models" (Haunted_Scenery block) and the fear table of D17.
    - `fearParams` clamps the level with `clampLevel` (1..3), returns a frozen record whose fields are bounded and
      monotone in the level, with `flickerHz` ≤ 2 and `swayPeriodMs` non-decreasing. `fog` never rises with depth.
    - Pure: time and depth are arguments; a non-finite input returns the rest value; never throws.
    - Journal line.
    - _Requirements: 20.2, 20.8, 20.9, 20.10_
    - _Design: Haunted_Scenery (Depth_Fog, Fear_Params table), D15, D17_

  - [x] 25.4 Write property test for the Fear_Params in `test/radio-visual.properties.test.ts`
    - **Property 16: Fear_Params are bounded and monotone in the Fear_Level**
    - **Validates: Requirements 20.8, 20.9, 20.10**
    - Generators and oracle as in design "Testing Strategy", row 16: any double as the level clamps; every field in
      bound; no field falls as the level rises; `swayPeriodMs` non-decreasing; `flickerHz` ≤ 2.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 16: …`. Required by Requirement 2.10.
    - Journal line.

  - [x] 25.5 Add the Room_Shell, Doorway_Openings and Depth_Fog to `paintView` in `src/player/visualizer.ts`
    - Draw the Room_Shell: the floor (the existing Floor_Grid), two side walls at `WALL_M`, a ceiling at `CEIL_M` and
      a back wall at `BACK_WALL_M`, all in cut cells. Draw each Doorway_Frame of 19.5 as a Doorway_Opening: skip the
      wall lines inside the frame rectangle and stroke the frame edges (an ahead opening cuts the back wall, a left or
      right opening the side wall).
    - Multiply every drawn alpha by `fog(meanDepth, fear.fogPow)`, so nothing far is brighter than something near.
      `paintView` takes the optional `fear` scene field; when it is omitted the painter draws the empty Requirement 19
      room (no fog power change, no grain or static), so the existing task 24 tests stay green.
    - Canvas 2D paths only, amber palette (Doorway_Openings and walls are not Danger_Accent). A zero-size canvas or a
      corner that does not project is skipped with no error.
    - Keep the caption above the fold at 1280×900 (Notes, "Caption above the fold"); `#surface` keeps its box (19.21).
    - Journal line.
    - _Requirements: 20.1, 20.2, 20.19_
    - _Design: Haunted_Scenery (Room_Shell geometry, Depth_Fog, Painter draw order), D15_

  - [x] 25.6 Add the Flashlight_Cone to `src/player/visualizer.ts` and apply it in `paintView`
    - Add `coneFactor(sx, sy, view)` returning a multiplier in `[CONE_AMBIENT, 1]` that falls with the screen angle
      from the cone axis (the view centre, which carries `swayX`/`swayY`, so the cone sways and pans). Multiply every
      element's alpha by `coneFactor` of its screen position, so outside the cone the room stays at the ambient floor
      and its edges stay readable.
    - Pure; a non-finite input returns the ambient floor. No hard circle is drawn.
    - Journal line.
    - _Requirements: 20.7_
    - _Design: Haunted_Scenery (Flashlight_Cone), D17_

  - [x] 25.7 Paint the Props from the Prop_Table in `paintView` (`src/player/visualizer.ts`)
    - For each Sound_Light, look up its Prop_Kind through the scene `props` map (built in `main.ts` from
      `propFor(blip.soundRef).kind`) and draw the Prop shape of the design Prop_Table at the light's position; an id
      with no entry, or a `fallback` kind, draws the 19.8 Sound_Light. A source behind the player or closer than
      `NEAR_M` draws nothing (it has no projected point).
    - Each Prop's alpha passes through Depth_Fog and the Flashlight_Cone. Only the `onAir` Prop uses `DANGER_ACCENT`;
      every other Prop stays amber. Each Prop animation is a smooth cycle of 1 s or more, or a frame swap no faster
      than every `GRAIN_FRAME_MS`, so no Prop flashes.
    - Props that look like exits (`stairs`, `elevator`, `door`) get no button and are not Doorway_Openings.
    - Journal line.
    - _Requirements: 20.3, 20.4, 20.5, 20.6, 20.16_
    - _Design: Haunted_Scenery (Prop_Table, Painter draw order), D16_

  - [x] 25.8 Add the Film_Grain, Radio_Static, Static_Burst and Camera_Shake to `src/player/visualizer.ts`
    - Add `grainFrame(tMs)` (advances at most once per `GRAIN_FRAME_MS`), `staticBurst(elapsedMs)` (one rise-and-fall
      over `BURST_MS`, 0 outside it and for a non-finite input), `cameraShake(elapsedMs, amplitudePx)` (a bounded
      one-shot decaying to 0 by `SHAKE_MS`, `|dx|, |dy| ≤ amp`), and the Film_Grain and Radio_Static drawing in
      `paintView` over the whole view, through the Flashlight_Cone. The Static_Burst adds to the static strength and
      tints with `DANGER_ACCENT`.
    - Pure helpers: time is an argument; a non-finite input returns the rest value. The grain and static change their
      drawn frame no more than three times in any 1 second window (20.16).
    - `GRAIN_FRAME_MS` is 500 ms: `grainFrame` takes at most 3 distinct values (2 changes) in any closed 1 s window
      (400 ms gave 4, found by Property 17 in task 25.9).
    - Journal line.
    - _Requirements: 20.13, 20.14, 20.15, 20.16_
    - _Design: Haunted_Scenery (Film_Grain and Radio_Static, Static_Burst and Camera_Shake), D18_

  - [x] 25.9 Write property test for the fear flicker and Film_Grain Flash limit in `test/radio-visual.properties.test.ts`
    - **Property 17: The fear flicker and the Film_Grain never flash**
    - **Validates: Requirements 20.16**
    - Generators and oracle as in design "Testing Strategy", row 17: the flicker sampled every 10 ms over any 1 s
      window changes direction at most `2 × flickerHz` times; `grainFrame` takes at most three distinct values in any
      1 s window.
    - `GRAIN_FRAME_MS` is 500 ms (at most 3 distinct grain frames in any closed 1 s window). The fear flicker is the
      pure exported `fearDim(fp, tMs)` in `src/player/visualizer.ts` (moved out of `main.ts`), so both halves of
      Property 17 are tested; no `it.todo` remains.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 17: …`. Required by Requirement 2.10.
    - Journal line.

  - [x] 25.10 Write property test for the Static_Burst in `test/radio-visual.properties.test.ts`
    - **Property 18: The Static_Burst rises and falls once and respects the cooldown**
    - **Validates: Requirements 20.13, 20.14, 20.16**
    - Generators and oracle as in design "Testing Strategy", row 18: `staticBurst` in [0, 1], 0 outside
      [0, `BURST_MS`], one peak inside; for start times at least `BURST_COOLDOWN_MS` apart the summed strength changes
      direction at most twice per 1 s window.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 18: …`. Required by Requirement 2.10.
    - Journal line.

  - [x] 25.11 Write property test for the Camera_Shake in `test/radio-visual.properties.test.ts`
    - **Property 20: The Camera_Shake is bounded and settles**
    - **Validates: Requirements 20.15**
    - Generators and oracle as in design "Testing Strategy", row 20: `|dx|, |dy| ≤ amp`; 0 at or past `SHAKE_MS` and
      for a non-finite input; the magnitude does not grow with elapsed time past the first frames.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 20: …`. Required by Requirement 2.10.
    - Journal line.

  - [x] 25.12 Add the Shadow_Figure to `src/player/visualizer.ts` and draw it in `paintView`
    - Add `shadowFigure(nodeId, visitedCount, facingDeg, level, motionOn)` returning a placement or `null`, and the
      test helper `shadowStates(world)`. Decide with an FNV-1a hash of the state, no `Math.random`; `null` unless the
      level is 3 and motion is on; never over a Doorway_Opening (suppress that state). Draw a plain dark silhouette
      (head and shoulders) with a thin `DANGER_ACCENT` rim, no gore, no real person; purely decorative.
    - Pure; the same arguments always give the same result.
    - Journal line.
    - _Requirements: 20.11, 20.12, 20.6_
    - _Design: Haunted_Scenery (Shadow_Figure, Painter draw order), D18_

  - [x] 25.13 Write property test for the Shadow_Figure in `test/radio-visual.properties.test.ts`
    - **Property 19: The Shadow_Figure appears only at level 3, is deterministic, and clears on a turn or step**
    - **Validates: Requirements 20.11, 20.12**
    - Generators and oracle as in design "Testing Strategy", row 19: `null` unless level 3 and motion on; same
      arguments give the same result; a non-selected `facingDeg`/`nodeId` gives `null`; the selected share is at most
      `shadowChance` within tolerance.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 19: …`. Required by Requirement 2.10.
    - Journal line.

  - [x] 25.14 Write unit tests for the Haunted_Scenery drawing and helpers in `test/radio-visual.units.test.ts`
    - `fearParams` at the three levels and for a fraction, an out-of-range and a `NaN` level (clamped, frozen);
      `staticBurst`, `cameraShake` and `grainFrame` examples; `shadowFigure` null at levels 1 and 2 and with motion
      off, a known level-3 state returning a placement, and `shadowStates` listing at least one Tower state.
    - `paintView` with the Room_Shell and fear fields on the recording fake context: walls, ceiling and back wall
      stroke; a Doorway_Opening cuts the wall lines; a Prop map draws its Prop shape; the ON AIR Prop, the
      Static_Burst and the Shadow_Figure edge use `DANGER_ACCENT` and no other call uses a non-palette colour;
      `globalAlpha` ends at 1; a zero-size canvas only clears.
    - Required by Requirement 2.10 and 20.21.
    - Journal line.
    - _Requirements: 2.10, 20.1, 20.4, 20.11, 20.13, 20.15, 20.21_
    - _Design: Testing Strategy (Unit tests)_

  - [x] 25.15 Wire the Haunted_Scenery into `src/player/main.ts`
    - Read the Fear_Level from `s.intensity` each frame and pass `fearParams(s.intensity)` to `paintView`; build the
      scene `props` map from the frame's Blips (`propFor(blip.soundRef).kind`), reusing the single `soundRadar` call
      (20.20).
    - Detect a Scare and a Lock_Fail from `s.events` only: a Lock_Fail is a `play_cue` event with `cue` `locked` or
      `gesture_fail`; a Scare is a `bulletin` event, or a `set_scene` to a node of `intensity` 3, or to a node of
      higher `intensity` than the node held before the step. On either, with motion on and the burst cooldown elapsed
      (`BURST_COOLDOWN_MS`), start a Static_Burst and a Camera_Shake (20.13, 20.14).
    - Each motion frame uses `fp.swayPeriodMs` for the Idle_Sway, `fp.flickerDepth`/`fp.flickerHz` for the fear
      flicker (through `fearDim(fp, now)` from `visualizer.ts`, applied to the drawn light alphas), `fp.fogPow`, `fp.grainStrength`/`fp.staticStrength` (plus `staticBurst`), `cameraShake(…)` added to the
      sway, `grainFrame(now)` and `shadowFigure(s.nodeId, s.visited.length, s.facingDeg, s.intensity, true)`.
    - Under Reduced_Motion the still snapshot keeps the still fog and a still grain frame, with no sway, flicker,
      burst, shake or Shadow_Figure (20.17), keeping the Requirement 19.16 behaviour.
    - Read only `soundRadar`, the node's exits, `known`, `facingDeg`, `nodeId` and `s.intensity`. Do not edit
      `src/engine/` or `story/` (20.20). Keep the caption above the fold at 1280×900.
    - Journal line.
    - _Requirements: 20.3, 20.6, 20.7, 20.11, 20.13, 20.14, 20.15, 20.16, 20.17, 20.18, 20.19, 20.20_
    - _Design: Haunted_Scenery (Frame loop changes, Painter draw order), D15 to D18, Error Handling_

  - [x] 25.16 Set the Structural_Prop flags and add `kindSpec` in `src/player/props.ts`
    - Change `drip`, `chime`, `speaker`, `lampBuzz` and `onAir` to `structural: false`, so exactly `carousel`,
      `phone`, `tv`, `elevator`, `door`, `mirror`, `gate`, `tape` and `stairs` are structural. `onAir` keeps
      `danger: true`.
    - Add `kindSpec(kind)` from design "Data Models" (Prop placement block): the frozen spec of a kind, the fallback
      spec for an unknown kind. Pure; never throws.
    - Run `npm test`: the task 25.2 assertions still hold (`amb/stairwell_breath` is `stairs` and structural, the
      `amb/*` effects are not).
    - Journal line.
    - _Requirements: 20.26, 20.29_
    - _Design: D19, Haunted_Scenery (Prop_Table, "Amended by D19"), Data Models (Prop placement block)_

  - [x] 25.17 Add the Prop_Anchor rules to `src/player/visualizer.ts`
    - Add `SELF_M`, `SELF_AHEAD_M`, `CAROUSEL_AHEAD_M`, `PROP_FOG_MAX_M`, `PROP_ALPHA_FLOOR`, the `PropRule` and
      `PropAnchor` types, `propAnchors(lights, props, facingDeg, arrivalFacingDeg)`, `propFogDepth(depthM)` and
      `propShownAlpha(a0, fogF, coneF, floored, placeAlpha)` from design "Data Models" (Prop placement block).
    - `propAnchors` applies the rules of design "Prop placement and visibility", Step 1, in order: room carousel,
      Self_Source, below the floor, Structural_Prop, source point. The room carousel is one anchor for all
      carousel-kind lights of a frame with a carousel Self_Source, at `(4·sin(a − f), −EYE_HEIGHT_M, −4·cos(a − f))`.
    - Pure: no clock, no DOM; a non-finite angle counts as a relative angle of 0; a light with a non-finite point or a
      fallback or unmapped kind is skipped. Never throws.
    - Journal line.
    - _Requirements: 20.24, 20.25, 20.26, 20.29, 20.30, 20.32, 20.33_
    - _Design: Prop placement and visibility (Step 1, Alpha), D19, Error Handling (D19 rows)_

  - [x] 25.18 Add the on-screen and Edge_Silhouette placement to `src/player/visualizer.ts`
    - Add `PROP_MIN_FRAC`, `PROP_REF_DEPTH_M`, `PROP_MAX_FRAC`, `EDGE_FRAC`, `EDGE_W_FRAC`, `EDGE_BASE`,
      `EDGE_INSET_FRAC`, `EDGE_STEP_FRAC`, `EDGE_MAX_SLOT`, `BELOW_FOOT_SCALE`, the `PropBox` and `PropPlacement`
      types, `propBox(kind, below)`, the exported `propScale(kind, below, size, depth, width, height)` and
      `propPlacements(anchors, view, fogPow, placeAlpha)` from design "Data Models" (Prop placement block).
    - Measure every kind's `propBox` from its `drawProp` shape (the design gives first values for nine kinds).
    - `propPlacements` follows design "Prop placement and visibility", Step 2: on screen when the anchor projects
      with x in [0, width], with the vertical shift that keeps the box inside the canvas; otherwise an
      Edge_Silhouette on the side of the rotated x (x = 0 → right), 20 % of the canvas height (less only when wider
      than 25 % of the width), base at 80 %, in a side slot, with no sway, no shake and no Flashlight_Cone factor.
      Alpha through `propShownAlpha` with the fog depth from `propFogDepth`.
    - The existing `PROP_MAX_SCALE` stays exported. The old internal scale is still used when `placement` is absent.
    - Pure; a view with no positive size gives `[]`. Never throws.
    - Journal line.
    - _Requirements: 20.5, 20.22, 20.23, 20.25, 20.26, 20.27, 20.28_
    - _Design: Prop placement and visibility (Step 2, Alpha, Scale), D19_

  - [x] 25.19 Write property test for the Prop placement in `test/radio-visual.properties.test.ts`
    - **Property 21: Every Prop is placed on screen or as an Edge_Silhouette on its source's side**
    - **Validates: Requirements 20.5, 20.22, 20.23, 20.28, 20.34**
    - Generators and oracle as in design "Testing Strategy", row 21.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 21: …`. Required by Requirement 20.35.
    - Journal line.

  - [x] 25.20 Write property test for the fog clamp and the alpha floor in `test/radio-visual.properties.test.ts`
    - **Property 22: The fog depth is clamped and Structural_Props, the ON AIR lamp and the lampBuzz Prop keep the alpha floor**
    - **Validates: Requirements 20.2, 20.25, 20.26**
    - Generators and oracle as in design "Testing Strategy", row 22.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 22: …`. Required by Requirement 20.35.
    - Journal line.

  - [x] 25.21 Write property test for the floor-plane base in `test/radio-visual.properties.test.ts`
    - **Property 23: Floor-standing Props have their base on the floor plane**
    - **Validates: Requirements 20.24, 20.29, 20.33**
    - Generators and oracle as in design "Testing Strategy", row 23.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 23: …`. Required by Requirement 20.35.
    - Journal line.

  - [x] 25.22 Write property test for the minimum Prop height in `test/radio-visual.properties.test.ts`
    - **Property 24: A near Prop is at least 14 % of the canvas height, and no Prop grows as it moves away**
    - **Validates: Requirements 20.27**
    - Generators and oracle as in design "Testing Strategy", row 24.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 24: …`. Required by Requirement 20.35.
    - Journal line.

  - [x] 25.23 Write property test for the carousel anchor in `test/radio-visual.properties.test.ts`
    - **Property 25: The carousel stands still in the room**
    - **Validates: Requirements 20.30, 20.32**
    - Generators and oracle as in design "Testing Strategy", row 25.
    - At least 100 runs, tagged `// Feature: radio-visual-polish, Property 25: …`. Required by Requirement 20.35.
    - Journal line.

  - [x] 25.24 Write unit tests for the Prop placement and the four checkpoint nodes in `test/radio-visual.units.test.ts`
    - The Structural_Prop list and `kindSpec`, the `propAnchors` examples and the `propPlacements` examples of design
      "Testing Strategy" (Unit tests, D19 bullets).
    - The four checkpoint nodes: `f6_landing`, `f3_landing`, `m_carousel` and `b_lobby` at their Arrival_Facing (0),
      with `soundRadar` at t = 0, 2 and 5 s, on a 580×414 and a 350×388 view, each give at least one placement with
      alpha ≥ 0.35, plus the node-specific checks of the design (the `below` stairs and the right-edge `tv`; the
      right-edge `door`; one still carousel near the centre line; the on-screen `onAir` and the right-edge `phone`).
      The same nodes at facings 90, 180 and 270 still give at least one placement.
    - Read the story files as the task 25.2 test does. Required by Requirement 20.34 and 20.35.
    - Journal line.
    - _Requirements: 20.22, 20.23, 20.24, 20.26, 20.27, 20.28, 20.29, 20.30, 20.33, 20.34, 20.35_
    - _Design: Testing Strategy (Unit tests, D19 bullets), Prop placement and visibility ("Why" table)_

  - [x] 25.25 Draw the placed Props in `paintView` (`src/player/visualizer.ts`)
    - Add the optional `placement` scene field. With `placement` and `props`, build the anchors from the lights'
      shown alpha before fog (as `shown` computes it), run `propPlacements`, and draw: on-screen Props far to near,
      then the Edge_Silhouettes. A `below` placement draws the descending steps from the floor line at its base, then
      the kind's own shape at the foot at `BELOW_FOOT_SCALE` when the kind is not `stairs`. Every other placement
      calls `drawProp` at its draw centre and `k`, animated at `flickerAt` (still form under Reduced_Motion).
    - Floor-standing Props, the alpha floor, the 8 m fog depth and the 14 % minimum come from the placement. Only
      `onAir` uses `DANGER_ACCENT`. Canvas 2D paths only. Lights drawn as Props are still skipped as Sound_Lights;
      a fallback light behind the player still draws nothing (19.10).
    - Without `placement`, draw the Props exactly as task 25.7 does, so the task 25.14 tests stay green.
    - Keep the caption above the fold at 1280×900 (Notes, "Caption above the fold"); `#surface` keeps its box
      (19.21, 20.19).
    - Journal line.
    - _Requirements: 20.3, 20.5, 20.6, 20.16, 20.18, 20.19, 20.22, 20.23, 20.26, 20.27, 20.28, 20.29, 20.33_
    - _Design: Prop placement and visibility (Step 3, What stays), Painter draw order, D19_

  - [x] 25.26 Write unit tests for `paintView` with `placement` in `test/radio-visual.units.test.ts`
    - On the recording fake context, as design "Testing Strategy" (Unit tests, last D19 bullet) lists: a `below`
      placement draws step lines under its floor line; an Edge_Silhouette draws inside the canvas on its side; only
      `onAir` uses `DANGER_ACCENT`; every alpha is in [0, 1]; the same scene twice issues the same calls; without
      `placement` the calls equal those of task 25.7 for the same scene.
    - Required by Requirement 20.35.
    - Journal line.
    - _Requirements: 20.6, 20.22, 20.23, 20.33, 20.35_
    - _Design: Testing Strategy (Unit tests)_

  - [x] 25.27 Wire the Arrival_Facing and the placement into `src/player/main.ts`
    - Add `arrivalFacingDeg` to the view state. `resetView` sets it to `s.facingDeg`; `viewStep` sets it to
      `s.facingDeg` when `s.nodeId` differs from `viewNodeId`, under Reduced_Motion too. A turn leaves it alone, so
      the carousel turns with the room on a Pan.
    - `drawRadar` passes `placement: { facingDeg: s.facingDeg, arrivalFacingDeg }` with the existing `props` map, in
      the motion frames and in the Reduced_Motion snapshot. Still one `soundRadar` call per frame (20.20, 19.17).
    - Read only `soundRadar`, the node's exits, `known`, `facingDeg`, `nodeId` and `s.intensity`. Do not edit
      `src/engine/` or `story/`. Keep the caption above the fold at 1280×900.
    - Journal line.
    - _Requirements: 20.20, 20.30, 20.31, 20.32, 20.34_
    - _Design: Prop placement and visibility (Frame loop), D19, Data Models (`main.ts` view state)_

  - [x] 25.28 Move the Station_Silhouettes out from behind the Cabinet (`index.html`, `src/player/style.css`, `public/silhouette-*.svg`)
    - Checkpoint 26b found the Cabinet hides the silhouettes at 1280×900. Measure the Cabinet box at 1280×900, then
      place the `.silhouette` layers (the `.sil` rules and, if needed, the `viewBox` or composition of the three
      SVG files) in the visible bottom band or the side gutters, so the Tower lit window and the Booth ON AIR sign show
      (design "Station_Silhouettes", placement note). Keep the layer `aria-hidden`, behind the Cabinet, with no
      focusable element, the same opacity and hold, and the 390×844 layout working.
    - Edit only `index.html`, `src/player/style.css` and `public/silhouette-*.svg` (granted to this spec by
      team-boundaries). Add no font, no external URL and no dependency. Keep the caption above the fold at 1280×900.
    - Tests: add a hygiene check in `test/radio-ui.hygiene.test.ts` only if it is cheap (for example that the
      `.sil` rule no longer centres the layer behind the Cabinet only); run the existing hygiene test of the
      silhouettes and `npm test`. The proof is the checkpoint 26c capture.
    - Journal line.
    - _Requirements: 11.2, 11.4, 11.7, 19.23_
    - _Design: Station_Silhouettes (Requirement 11), including its placement note_
  - [x] 25.29 No false exit Edge_Silhouette for a source straight behind (`src/player/visualizer.ts`, tests)
    - Add `EDGE_BEHIND_EPS_M = 0.05` and make `propPlacements` return no placement for an anchor that does not project
      (behind the player or closer than `NEAR_M`) with a rotated `|x|` below it (design D19, Step 2). A behind anchor
      with x above it keeps its Edge_Silhouette on its side. `f3_landing` keeps the `lampBuzz` Prop on screen.
    - Update the Property 21 test in `test/radio-visual.properties.test.ts` (no placement for a straight-behind
      source; `'right'` only for x > 0). Update the `propPlacements` examples and the four checkpoint-node test of
      `test/radio-visual.units.test.ts`: a door at (0, −1.6, 2) gives no placement, one at (0.2, −1.6, 2) gives a right
      Edge_Silhouette, and `f3_landing` gives the `lampBuzz` placement with alpha ≥ 0.35 and no `door` placement, at
      t = 0, 2 and 5 s and both view sizes; the facings 90, 180 and 270 still give at least one placement each.
    - Run `npm test`. Edit no file in `src/engine/` or `story/`; leave `GRID_FAR_M` alone.
    - Journal line.
    - _Requirements: 20.5, 20.22, 20.34, 20.35_
    - _Design: Prop placement and visibility (Step 2), D19 table (`f3_landing` rows), Property 21, Testing Strategy (Unit tests)_
  - [x] 25.30 Give the ON AIR lamp a minimum size (`src/player/visualizer.ts`, tests)
    - Add `ONAIR_MIN_FRAC = 0.1` and apply it in `propScale` (and so in the box `propBox` feeds) for kind `onAir`
      only: the box is at least `0.10 × height` at every depth, at most 60 %, and still non-increasing in depth
      (design D19, Scale).
    - Update the Property 24 test in `test/radio-visual.properties.test.ts` for the `onAir` floor at depths up to
      12 m, and add unit examples to `test/radio-visual.units.test.ts`: an `onAir` lamp at 12 m on a 580×414 view is at
      least 10 % of the canvas height; at 3 m it is at least 14 %; other kinds are unchanged.
    - Run `npm test`. Edit no file in `src/engine/` or `story/`; leave `GRID_FAR_M` alone.
    - Journal line.
    - _Requirements: 20.27, 20.35_
    - _Design: Prop placement and visibility (Scale), Property 24, Testing Strategy (Unit tests)_
  - [x] 25.31 Fill each Prop box with black before its strokes (`src/player/visualizer.ts`, tests)
    - In `paintView`, with `placement`, fill the placement's box with opaque black at the Prop's shown alpha factor
      before the Prop's strokes (design D19, Step 3). Canvas 2D only; black is the background colour, so the palette
      gains no entry. Without `placement` the calls stay those of task 25.7.
    - Implemented note: the black fill is a closed-path fill (`beginPath`, `moveTo`/`lineTo`, `closePath`, `fill`), not
      `fillRect`.
    - Add a unit test to `test/radio-visual.units.test.ts` on the recording fake context: for each Prop placement a
      `fillRect` (or `fill`) with black precedes that Prop's stroke calls and carries the same alpha; the other
      `paintView` checks of task 25.26 still pass.
    - Run `npm test`. Edit no file in `src/engine/` or `story/`; leave `GRID_FAR_M` alone.
    - Journal line.
    - _Requirements: 20.36, 20.6, 20.35_
    - _Design: Prop placement and visibility (Step 3), Testing Strategy (Unit tests, `paintView` bullet)_
  - [x] 25.32 Redraw the ON AIR lamp so its visible outline fills its minimum box (`src/player/visualizer.ts`, tests)
    - Checkpoint 26c found the visible ON AIR outline at about 6 % and the inner bar at about 3 % of the view height,
      although the box is at least `ONAIR_MIN_FRAC` (0.10). In `drawProp` case `'onAir'`, redraw the lamp so the
      outline and the bar fill the guaranteed box. Suggested shape, with `k` the metres-to-pixels factor: outline
      `0.84k × 0.4k`, inner bar about `0.6k × 0.2k`; keep the `DANGER_ACCENT` colour. Update `propBox` for `onAir` to
      match the new shape (design D19, Scale).
    - Add a unit test to `test/radio-visual.units.test.ts` on the recording fake context: the stroked outline
      rectangle of the `onAir` Prop on a 580×414 view at 12 m has a height of at least `0.09 × 414`. Add a unit check
      that `propBox('onAir')` matches the drawn outline (the box and the outline share the same width and height).
    - Property 24 (`test/radio-visual.properties.test.ts`) must stay green; adjust only the `onAir` box values if the
      test hard-codes them.
    - Run `npm test`. Edit no file in `src/engine/` or `story/`; leave `GRID_FAR_M` alone.
    - Journal line.
    - _Requirements: 20.37, 20.27, 20.35_
    - _Design: Prop placement and visibility (Scale), Property 24, Testing Strategy (Unit tests)_
  - [x] 25.33 Draw the `tv` Prop as a squat screen (`src/player/visualizer.ts`, tests)
    - In `drawProp` case `'tv'` and in `propBox` for `'tv'`, replace the door-like frame with a squat screen that is
      wider than tall: a rounded screen outline with an inner glow ellipse and short legs or a stand. Draw no
      door-height frame and no handle, so the `tv` never reads as a door (requirements Open Question 11).
    - Add unit tests to `test/radio-visual.units.test.ts`: `propBox('tv')` has `hw > up + down`; on the recording fake
      context the `tv` draw issues no door-like tall rectangle (no stroked rectangle taller than it is wide).
    - Property 21 and Property 24 must stay green. The `f6_landing` four-node test (stairs placement on screen and the
      `tv` Edge_Silhouette on the right) must still pass.
    - Run `npm test`. Edit no file in `src/engine/` or `story/`; leave `GRID_FAR_M` alone.
    - Journal line.
    - _Requirements: 20.38, 20.27, 20.35_
    - _Design: Prop placement and visibility (Scale), D19 table (`f6_landing` rows), Prop_Table (`tv`), Property 21, Property 24_
  - [x] 25.34 Make the ON AIR lamp legible at 12 m (`src/player/visualizer.ts`, tests)
    - Checkpoint 26d found the lamp still too small to read. In `drawProp` case `'onAir'`, raise the outline alpha and
      the outline line width, in the Danger_Accent colour (still a palette colour, no new entry, no flash, no
      animation change).
    - Make the visible box clearly at least 0.11 times the canvas height at 12 m: raise `ONAIR_MIN_FRAC` to 0.12 and
      keep the drawn outline equal to the box. Update `propBox('onAir')` to match the outline.
    - Update the tests that name the old value. Add a unit test to `test/radio-visual.units.test.ts`: on a 580 × 414
      canvas at 12 m, the stroked ON AIR outline on the recording fake context has a height of at least 0.10 × 414.
    - Property 24 must stay green. Run `npm test`. Edit no file in `src/engine/` or `story/`; leave `GRID_FAR_M` alone.
    - Journal line.
    - _Requirements: 20.37, 20.27, 20.35_
    - _Design: Prop placement and visibility (Scale), Property 24, Testing Strategy (Unit tests)_
  - [x] 25.35 Cover the whole phone stroke with its black fill (`src/player/visualizer.ts`, tests)
    - With the recording fake context, check that the opaque black fill of the `phone` Prop's placement box (criterion
      36) covers every stroked point of the phone: the body, the dial circle and the handset. The fill box must be at
      least as large as the stroked extent on every side.
    - If any stroked point lies outside the fill box, widen the fill or the `phone` `propBox` so it covers the whole
      stroke, without changing the Prop's drawn size or adding a palette colour.
    - Add a unit test to `test/radio-visual.units.test.ts` for this: at several depths, the bounding box of every
      stroked point of the phone is inside the black fill box.
    - Property 21 and Property 24 must stay green. Run `npm test`. Edit no file in `src/engine/` or `story/`; leave
      `GRID_FAR_M` alone.
    - Journal line.
    - _Requirements: 20.36, 20.27, 20.35_
    - _Design: Prop placement and visibility (black fill), Property 24, Testing Strategy (Unit tests, `paintView` bullet)_
- [x] 26. Checkpoint: visual review of Haunted_Scenery
  - Run `npm test` and make sure every test passes.
  - Run the existing e2e suite with `CHROME=/usr/bin/google-chrome-stable npm run e2e`. Every check that passes today
    must still pass (Requirement 2.9).
  - Run the `visual-review` skill (it starts and stops `npm run dev` and deletes `.playwright-mcp/`). Captures at
    1280×900 only for this checkpoint's list.
  - Captures (all at 1280×900): the Tower 6th floor (`f6_landing`, which shows the stairwell breath Prop and the
    stairs-down Doorway_Opening), the Tower stairs (`f3_landing`, the stairs-down Doorway_Opening descending into the
    dark), the Maze carousel (`m_carousel`, the turning carousel Prop), the Booth front desk (`b_lobby`, the ringing
    phone Prop and the ON AIR lamp in the Danger_Accent); one at Intensity 3 with the Shadow_Figure (set the knob to 3 and
    go to a `(nodeId, facingDeg)` from `shadowStates(world)`, which is reproducible because `shadowFigure` is
    deterministic); and one with `prefers-reduced-motion` on (emulated), which shows the still fog and grain and no
    Shadow_Figure.
  - Check "Caption above the fold" (Notes) at 1280×900 on the first scene of each Station.
  - Never commit captures. Check with `git status --short` that nothing from `.playwright-mcp/` and no image is left.
  - Ask the owner to confirm the review points: the Scare definition (requirements Open Question 10), the Props that
    look like exits (Open Question 11), and the Room_Shell and fear tuning values (Open Question 12).
  - Checkpoint 26b, the re-run after tasks 25.16 to 25.27 (its findings became tasks 25.28 to 25.31): take the same captures again, and check that each of
    `f6_landing`, `f3_landing`, `m_carousel` and `b_lobby` shows at least one Prop at its Arrival_Facing (the stairwell
    steps going down and the `tv` at the right edge; the `door` at the right edge; one carousel standing ahead; the ON
    AIR lamp and the `phone` at the right edge). Add one capture at `m_carousel` after one turn, which shows the
    carousel moved with the room. Ask the owner to confirm the Edge_Silhouette reading (Open Question 11) and the
    music box reading (requirements "Resolved during analysis" item 32).
  - Checkpoint 26c, the re-run after tasks 25.28 to 25.31: take the same 7 captures as checkpoint 26b, plus one
    silhouette capture each for the Maze and the Booth at 1280×900. Check that the Tower lit window and the Booth ON AIR
    sign are not covered by the Cabinet (11.7), that `f3_landing` shows the `lampBuzz` Prop and no door at the right
    edge (20.22), that the ON AIR lamp at `b_lobby` reads at 1280×900 (20.27), and that no Floor_Grid line shows through
    a Prop (20.36).
  - Checkpoint 26d, the re-run after tasks 25.32 to 25.35: retake only `b_lobby` at 1280×900.
    Check that the ON AIR lamp at `b_lobby` shows an outline of at least 10 % of the view height (20.37) and that no Floor_Grid
    line shows through the phone (20.36). Reduced motion is covered
    by the e2e suite, so take no reduced-motion capture. If the lamp still falls short after 25.34, record an accepted
    deviation in the journal and mark task 26 done; take no further capture for it.
  - Fix every item of the returned list, then run `npm test` again.
  - Ensure all tests pass, ask the user if questions arise.
  - Journal line.

- [ ] 27. Lit_Scenery without lines (Requirement 21.10, 21.16, 21.29 to 21.34)
  - [x] 27.1 Spec amendment (docs only: `requirements.md`, `design.md`, `tasks.md`)
    - Done: criteria 21.29 to 21.34 are in `requirements.md`, the matching design text is in `design.md`, and this task
      is in `tasks.md`. No other file changed.
    - _Requirements: 21.10, 21.16, 21.29 to 21.34_
  - [ ] 27.2 Remove the Room_Shell lines (`src/player/main.ts`)
    - Pass `shellScale` 0 to `paintView` (it was 0.45). Change nothing else in the file.
    - Verify with `npm test` (25 files, 849 tests) and `npm run build`. Make one local commit. Never push.
    - Never edit `test/`, `story/`, `src/engine/` or `src/adapters/`.
    - Journal line.
    - _Requirements: 21.10, 21.16, 21.34_
  - [ ] 27.3 Draw each Doorway_Opening as a solid door frame (`src/player/scenery.ts`, `src/player/visualizer.ts`, `src/player/main.ts`)
    - In `src/player/scenery.ts`, draw each Doorway_Opening as a Door_Frame_Solid: filled jambs and a lintel a little
      lighter than the wall, lit like the wall, around the black opening.
    - In `src/player/visualizer.ts`, add the optional `ViewScene` field `frameScale`. Change only that field and its
      read in `paintView`. When the field is absent, `paintView` makes the same canvas calls as before.
    - In `src/player/main.ts`, pass `frameScale` 0. Leave the Behind_Arrow unchanged.
    - Verify with `npm test` (25 files, 849 tests) and `npm run build`. Make one local commit. Never push.
    - Never edit `test/`, `story/`, `src/engine/` or `src/adapters/`.
    - Journal line.
    - _Requirements: 21.29, 21.30, 21.31, 21.32, 21.33, 21.34_
  - [ ] 27.4 Look for what is left (report only)
    - Retake the 13 captures into `/tmp/hora-muerta-capturas/look-21/` (outside the repository).
    - List every amber stroke still on screen and what draws it (file and function). Report only: remove nothing and
      edit no file.
    - Never edit `test/`, `story/`, `src/engine/` or `src/adapters/`. Never push. Commit no capture.
    - _Requirements: 21.10, 21.16, 21.29 to 21.33_

## Notes

- **Optional tasks.** Sub-tasks marked `*` are optional and can be skipped for a faster demo build: the new hygiene
  markup and CSS checks (2.3, 3.5, 4.2, 8.7, 24.12, 12.3, 14.3, 15.2, 16.6, 17.2, 18.2, 19.3, 21.1), the e2e checks
  (3.6, 4.3, 7.4, 8.8, 14.4, 15.3, 17.3, 18.3, 20.2), the Control_Pad mapping unit test (7.3), and the Display_Font
  task (21.2), which also waits for the engine owner's approval. Of these, 14.3 is the one to keep if there is time
  for any: it is the only automated guard of the Flash bound for state looks.
- **Not needed tasks.** Tasks 10 (10.1 to 10.6) and 11 (11.1, 11.2) are replaced by task 24 (design D11). Their
  sub-tasks carry the `*` marker so they are not queued, and their text says "Not needed". Do not run them. They are not
  in the Task Dependency Graph.
- **Tests that are not optional.** Requirement 2.10 requires unit tests for every new pure function and fast-check
  properties for the ones whose behavior varies with input, Requirement 9.8 requires the Trail property, Requirement
  19.24 requires the First_Person_View tests, and Requirement 20.21 requires the Prop_Table coverage, Fear_Params,
  Flash and Shadow_Figure tests, and Requirement 20.35 requires the Prop placement tests. So 3.2, 3.3, 8.2 to 8.5,
  24.3 to 24.9, 24.13, 16.2 to 16.4, all of 25.1 to 25.15 and all of 25.16 to 25.31 have no `*`. The contrast rows (Requirement 2.8) and the hygiene fixture-anchor moves (3.4, 19.2) sit inside
  implementation tasks, because without them the existing suite fails. `paintRadar` stays unchanged (design D11), so
  its examples in `test/player-units.test.ts` need no update.
- **The e2e script.** The engine owner approved editing `tools/e2e/play-all.mjs` for the e2e sub-tasks (3.6, 4.3,
  7.4, 8.8, 14.4, 15.3, 17.3, 18.3, 20.2). It is the only file under `tools/` this spec may edit, and only inside
  those sub-tasks (design "Files that change"). All nine stay optional and are deferred: the first pass skips them.
  Every checkpoint (tasks 6, 9, 13, 22 and 23) runs the existing e2e suite with
  `CHROME=/usr/bin/google-chrome-stable npm run e2e`, and every check that passes today must still pass. Two edits
  outside those sub-tasks have the owner's approval, given at checkpoint 1. Checkpoint 1 (task 6) changed the markup
  check and the added-element watcher `WATCH_APP`: the watcher now also allows SVG elements added inside the page's
  own `svg` elements, and the markup check leaves out the page's own `img` and `svg` nodes, read once after boot.
  Task 8.6 changes `WATCH_APP` once more, to allow its Exit_Button `button` elements in the `.exit-cell` divs of
  `#exits` and the spans `renderExits()` puts inside them, the same pattern as the `#options` buttons. It changes
  nothing else in the file.
- **Property tests.** fast-check, at least 100 runs each, one test per property, each tagged
  `// Feature: radio-visual-polish, Property N: <title>`. Properties 1 to 6, 8, 10 to 15, 16 to 20 and 21 to 25 are
  in `design.md` "Correctness Properties"; Properties 7 and 9 are superseded and not tested. Properties 16 to 20 are
  the Haunted_Scenery properties (tasks 25.4, 25.9, 25.10, 25.11, 25.13). Properties 21 to 25 are the Prop placement
  properties of D19 (tasks 25.19, 25.20, 25.21, 25.22, 25.23). `blipMarks` stays covered by haunted-radio-ui
  Property 14 and `fadeMarks` by its Property 15; `fadeLights` reuses `fadeMarks`.
- **Journal line.** One new line directly under the two header lines of `docs/kiro-journal.md`, newest first, in the
  form `- <D Mon YYYY>. Mode: Spec task execution (radio-visual-polish <task>). Model: <model>. <What changed, test
  counts>. No audio changed; nothing to listen to.` This spec changes no audio.
- **Commits.** Only task 1.1 commits, and its commit holds exactly `.kiro/steering/team-boundaries.md` and
  `.gitignore`. The owner reviews and commits the rest, for example as
  `radio-visual-polish: task 3.4 dial window` (CONTRIBUTING.md). Run the `security-gate` skill before any push.
- **`.playwright-mcp/` in `.gitignore`.** No longer out of scope: task 1.1 adds the line, the owner's choice for
  baseline B14 (requirements "Resolved during analysis", item 11). `/.kiro` is never added to `.gitignore`. The
  visual-review skill still deletes that folder after each run.
- **Checkpoints and the graph.** Checkpoints are not in the graph. Checkpoint 1 (task 6) runs after wave 6,
  checkpoint 2 (task 9) after wave 11, checkpoint 3 (task 13) after wave 18, checkpoint 26 after wave 28, checkpoint
  26b (the re-run of task 26) after wave 36, checkpoint 26c after wave 39, checkpoint 26d after wave 43, and tasks 22 and 23 after wave 51. Tasks 25.34 and 25.35 take waves 42 and 43, and group 4 moved two waves later, to waves 44 to 53. Task 24 starts in wave 12, after task 8.1 (`exitDirection`, wave 7) and task 8.6 (`known` in
  `main.ts`, wave 10). Task 25 (Haunted_Scenery) runs in waves 19 to 28, after task 24 (done by wave 18), so the
  scenery lands before group 4 and the demo video; the former waves 19 to 28 (group 4 and the tails of task 12 and
  16 to 21) moved to waves 29 to 38. Tasks 25.16 to 25.27 (D19) then took waves 29 to 36, and group 4 moved again,
  to waves 37 to 46. Tasks 25.28 to 25.31 (checkpoint 26b fixes) then took waves 37 to 39 (25.28 shares wave 37 with 25.29 because it edits only `index.html`, `style.css` and the SVG files), and group 4 moved a last time, to waves 40 to 49. The five Prop placement property tests share `test/radio-visual.properties.test.ts`, and the two
  unit-test tasks share `test/radio-visual.units.test.ts`, so each sits in its own wave.
- **Shared journal file.** Every task adds a journal line, so the graph does not count `docs/kiro-journal.md` as a
  shared-file conflict. When two parallel tasks both add a line, keep both, newest first (team-boundaries).
- **Caption above the fold (owner decision, checkpoint 1).** At 1280×900, with the page scrolled to the top, the whole
  `#caption` box is inside the viewport on the first scene of each Station (Tower, Maze, Booth). Checkpoint 1 (task 6)
  met the rule by tightening the Cabinet and Dial spacing in `src/player/style.css`. Every task that adds or sizes
  anything in the Cabinet keeps the rule: at least 7.2, 8.6, 24.10, 24.11, 15.1, 16.5, 20.1, 25.5, 25.15, 25.25, 25.27 and 25.28. The rule
  wins over a size in `design.md`. `#surface` keeps its current box (Requirement 19.21); the round `min(100%, 28rem, 70vh)` scope of
  the old task 11.1 is not built. Never shrink text below its current size, or a control below 44 × 44 px, to
  meet the rule. The checkpoint tasks 9, 13 and 22 check it, and task 23 too if it runs the visual-review skill.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["2.1", "3.1"] },
    { "id": 2, "tasks": ["2.2", "3.2", "3.3"] },
    { "id": 3, "tasks": ["3.4"] },
    { "id": 4, "tasks": ["4.1", "2.3", "3.6"] },
    { "id": 5, "tasks": ["5.1", "3.5", "4.3"] },
    { "id": 6, "tasks": ["4.2"] },
    { "id": 7, "tasks": ["7.1", "8.1"] },
    { "id": 8, "tasks": ["7.2", "8.2", "8.5"] },
    { "id": 9, "tasks": ["8.3", "7.3", "7.4"] },
    { "id": 10, "tasks": ["8.4", "8.6"] },
    { "id": 11, "tasks": ["8.7", "8.8"] },
    { "id": 12, "tasks": ["24.1", "12.1"] },
    { "id": 13, "tasks": ["24.2", "24.3", "24.11", "24.13"] },
    { "id": 14, "tasks": ["24.4", "24.9", "24.10", "12.2"] },
    { "id": 15, "tasks": ["24.5", "24.12"] },
    { "id": 16, "tasks": ["24.6", "12.3"] },
    { "id": 17, "tasks": ["24.7"] },
    { "id": 18, "tasks": ["24.8"] },
    { "id": 19, "tasks": ["25.1"] },
    { "id": 20, "tasks": ["25.3", "25.2"] },
    { "id": 21, "tasks": ["25.5", "25.4"] },
    { "id": 22, "tasks": ["25.6"] },
    { "id": 23, "tasks": ["25.7"] },
    { "id": 24, "tasks": ["25.8"] },
    { "id": 25, "tasks": ["25.12", "25.9"] },
    { "id": 26, "tasks": ["25.10", "25.14"] },
    { "id": 27, "tasks": ["25.11"] },
    { "id": 28, "tasks": ["25.13", "25.15"] },
    { "id": 29, "tasks": ["25.16"] },
    { "id": 30, "tasks": ["25.17"] },
    { "id": 31, "tasks": ["25.18"] },
    { "id": 32, "tasks": ["25.19", "25.24"] },
    { "id": 33, "tasks": ["25.20", "25.25"] },
    { "id": 34, "tasks": ["25.21", "25.26", "25.27"] },
    { "id": 35, "tasks": ["25.22"] },
    { "id": 36, "tasks": ["25.23"] },
    { "id": 37, "tasks": ["25.28", "25.29"] },
    { "id": 38, "tasks": ["25.30"] },
    { "id": 39, "tasks": ["25.31"] },
    { "id": 40, "tasks": ["25.32"] },
    { "id": 41, "tasks": ["25.33"] },
    { "id": 42, "tasks": ["25.34"] },
    { "id": 43, "tasks": ["25.35"] },
    { "id": 44, "tasks": ["14.1", "16.1", "19.1"] },
    { "id": 45, "tasks": ["14.2", "16.2", "16.4"] },
    { "id": 46, "tasks": ["15.1", "16.3", "14.3"] },
    { "id": 47, "tasks": ["16.5", "15.2", "15.3"] },
    { "id": 48, "tasks": ["17.1", "16.6"] },
    { "id": 49, "tasks": ["18.1", "17.2", "17.3"] },
    { "id": 50, "tasks": ["19.2", "18.3"] },
    { "id": 51, "tasks": ["18.2", "20.1", "20.3"] },
    { "id": 52, "tasks": ["19.3", "20.2", "21.2"] },
    { "id": 53, "tasks": ["21.1", "14.4"] },
    { "id": 54, "tasks": ["27.2"] },
    { "id": 55, "tasks": ["27.3"] },
    { "id": 56, "tasks": ["27.4"] }
  ]
}
```
