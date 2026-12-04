# Design Document: Radio Visual Polish

## Overview

This design turns the Dead Air front end from a black page into a haunted 1940s tube radio, and gives sighted, mouse
and touch players on-screen controls for every game action. It changes `index.html`, `src/player/style.css`, the DOM
code in `src/player/main.ts`, the First_Person_View painter in `src/player/visualizer.ts` (D11, which replaces the flat
radar painter), two small pure helpers in
`src/player/dial.ts` and `src/player/i18n.ts`, and adds two pure modules (`src/player/exits.ts`, `src/player/map.ts`)
plus same-origin SVG files under `public/`.

It does not change the Engine (`src/engine/`, including `radar.ts`), the story graph, the audio graph, the proxy, the
Content Security Policy, any Intent or any Engine_Event. The phase rule (`src/player/phase.ts`) and the event routing
(`src/player/routing.ts`) stay as they are. Every on-screen control sends the Intent that the keyboard already sends,
through the same code path, and `#status` stays the only announcer. Every requirement of `haunted-radio-ui` stays true.

The starting point is the source-only baseline B1 to B15 in `requirements.md`. Each component section below says which
baseline item it closes and which requirements it serves.

### Decisions taken in this design

| # | Topic | Decision | Serves |
|---|---|---|---|
| D1 | FM_Scale mapping (requirements Open Question 1) | Not linear. The scale uses a quarter-sine dial law, `p(f) = sin(π/2 × (f − 88) / 20)`, from 0 at 88 MHz to 1 at 108 MHz. The Stations sit at **88.3 → 2.36 %**, **94.7 → 50.23 %**, **101.1 → 85.67 %** of the scale track. A linear 88 to 108 scale puts them at 1.50 %, 33.50 % and 65.50 %, which fails "94.7 near the middle" and "101.1 near the high end" in 4.3. The printed ticks and numerals use the same law, so the Needle always points at its true printed frequency; the ticks crowd toward 108 like a capacitor-tuned dial. | 4.1, 4.3 |
| D2 | Control_Pad and Exit_Button layout and Tab order (Open Question 2) | One DOM order for every size; CSS grid only re-flows it and never reorders it. The Control_Pad is a cross (Forward on top; Turn left, Act, Turn right in the middle; Back and Listen around at the bottom). The Exit_Buttons sit in a compass (ahead on top, left and right in the middle, behind at the bottom). The pad comes before the compass in the DOM and on screen, so exits that appear or vanish never move the pad under a finger. Full order in "Layout and Tab order". | 6.1, 7.5, 7.9, 15.3 |
| D3 | `PAD` in `visualizer.ts` | **Superseded by D11.** The radar is no longer drawn, so `PAD` stays `0.08` in the kept `paintRadar`. Original text: `PAD = 0.12` (was `0.08`). A rim mark with its glow then reaches 0.9724 of the canvas half-size, leaving a 2.76 % margin. Geometry in "Radar and Phosphor_Screen". | 9.5 |
| D4 | Flash bound for state looks | Every property that a `body[data-phase]` or `body[data-station]` rule changes moves through a transition declared on its base rule with a **350 ms delay** (the "hold"). A change can start only after the attribute has held its value for 350 ms, so any element changes at most 3 times in any 1 second, however fast the phase toggles. Under Reduced_Motion the existing global block makes every duration 0 s and leaves the delay, so each look changes in one step 350 ms after its phase starts, with no intermediate frame. That is a zero-length transition object, which this design reads as compatible with 2.5 ("final form within 1 second", nothing animates); it is the only CSS-only way to keep 2.6 when the phase toggles faster than 3 times a second. Owner review point. | 2.5, 2.6, 10.6, 10.7, 11.6 |
| D5 | One visible caption | `#status` stays the single polite Live_Region and is hidden visually with the clip pattern (exact CSS in "One visible caption"). Because that also hides system messages that have no caption ("Listening.", "Microphone is off…", "Tuning in…", "This station could not be tuned…", "The voice audio did not load…"), a new non-live `#sysline` (`aria-hidden="true"`) shows those messages, and only those, so sighted players without a screen reader keep them. Narration, hint and bulletin text appear only in `#caption`. | 14.1 to 14.6 |
| D6 | Known_Exit source | The Known_Exit set is folded from `s.events` only, the events the Engine produced. The touch-choices offer that `main.ts` builds itself after repeated misses already shows its own Option_List buttons and is not counted. | 7.1, 7.10 |
| D7 | Visited_Map scale | The map's bounds come from the visited nodes only, never from the whole world, so its framing reveals nothing about unvisited places. | 8.1, 8.2 |
| D8 | Radar Trail under Reduced_Motion | **Adapted by D11:** the same rule now applies to the First_Person_View, with Trail points in Listener_Space. With motion, the Trail comes from a short history of drawn positions (one `soundRadar` call per frame). With Reduced_Motion, each still snapshot draws a still tail from a few extra `soundRadar` samples taken at that snapshot only, never per frame. The snapshot is redrawn after every non-tick step; a tick changes neither `nodeId` nor `facingDeg`, so its redraw would only move orbiting sources, which is the motion Reduced_Motion removes. | 9.3, 9.6, 9.7 |
| D9 | Display_Font | Gated. A `--display` token holds the current serif stack and is used only by selectors at 1.25 rem or larger. No font file, no `@font-face` and no `THIRD_PARTY.md` row until the engine owner approves Limelight. | 18 |
| D10 | Reading of 3.4 | The Cabinet's own drawn parts (grille, glow, magic eye, lamp, badge, trim, scale) add no focusable element. The controls the Cabinet holds (3.1) keep their own Tab stops. | 3.1, 3.4 |
| D11 | First_Person_View instead of the flat radar | The Game_Surface draws the current node from the player's eyes on the same `canvas.radar`, with Canvas 2D only: a Floor_Grid in perspective, a Horizon_Line, Doorway_Frames, a Behind_Arrow and Sound_Lights, all in amber phosphor lines. A pinhole View_Projection with a 110 degree horizontal field of view (D13) maps Listener_Space points to the screen. A turn Pans in 400 ms, a walk runs a 600 ms Walk_Motion, and a slow Idle_Sway and Light_Flicker keep it alive, all bounded below 1 Hz. The old `paintRadar`, `blipMarks` and `PAD` stay in the module unchanged and are no longer called by `main.ts`, so their tests stay green. `#surface` keeps its current box; the round scope of the old Phosphor_Screen section is not adopted. | 19.1 to 19.24 (19.1 and 19.2 amended by D20), 9.1, 9.6 to 9.9 |
| D12 | Which exits get a Doorway_Frame | Only Known_Exits of the current node, the same set as the Exit_Buttons (`known` in `main.ts`, task 8.6). Doorway directions come from `exitDirection` in `src/player/exits.ts` (task 8.1), not from a second formula. Drawing every exit would show directions the audio has not given (requirements "Resolved during analysis" item 12). Owner review point. | 19.5 to 19.7, 7.2, 7.4 |
| D13 | View tuning (requirements Open Question 8) | **Decided by the owner at checkpoint 3.** `FOV_DEG` 90 → **110**, `HORIZON` 0.45 → **0.52**, `EYE_HEIGHT_M` stays **1.6**, `GRID_ALPHA` 0.45 → **0.75**, `HORIZON_ALPHA` 0.3 → **0.6**, Floor_Grid line width 1 → **1.25** CSS px (times `lineScale`). The doorway distances and light sizes keep their first values. `requirements.md` Open Question 8 is not edited by this design; this row records its answer. | 19.2 to 19.4, 19.12 |
| D14 | No jump at the start of a Pan (19.12) | **Decided by the owner at checkpoint 3.** (a) The Floor_Grid is the same in every direction: lines at x = −12 … 12 m and z = −12 … 12 m in 1 m cells, so a 90 degree rotation maps it onto itself. (b) During a Pan the OLD doorway set (built for the true facing before the turn) is drawn rotated with the view for the first half of the Pan, then the old set fades out and the NEW set fades in over the second half (`panDoorFade`), one monotone fade each, so no frame or segment vanishes at the first frame. Under Reduced_Motion nothing changes: the view snaps to the new set. Doorways stay Known_Exits only (D12) and a locked exit keeps the open look. | 19.3, 19.5, 19.12, 19.15, 19.16 |

| D15 | Room_Shell and Depth_Fog (Requirement 20.1, 20.2) | The First_Person_View draws a synthetic room: a floor (the Floor_Grid of 19.3), two side walls at `WALL_M` (1.8 m), a ceiling at `CEIL_M` (2.4 m above the floor plane), and a back wall at `BACK_WALL_M` (`DOOR_AHEAD_M` = 5 m). The Doorway_Frames of 19.5 are drawn as Doorway_Openings: the wall segments behind a frame are cut, so the opening is a hole in the wall rather than a free-standing outline. Depth_Fog multiplies every element's alpha by `fog(depth, level) = (1 − depth / GRID_FAR_M) ^ fogPow(level)`, clamped to [0, 1], so brightness never rises with depth. | 20.1, 20.2 |
| D16 | Prop_Table in a new `src/player/props.ts` (Requirement 20.3, 20.4) | A pure player-side module maps a `soundRef` to a Prop_Kind. It covers every `soundRef` in the three story files (re-grepped, see the Prop_Table); an unknown `soundRef` gives the Fallback_Prop (the 19.8 Sound_Light). `amb/*` sources map to an environment effect; `amb/stairwell_breath` maps to the stairs kind (requirements "Resolved during analysis" item 24). `src/player/props.ts` is a new player logic module, engine-owner work; the team-boundaries grant of Requirement 1 already lets this spec edit `visualizer.ts`, `main.ts` and `public/*.svg`, and a new `src/player/*.ts` module is engine-owner work that needs no new permission. | 20.3, 20.4, 20.5 |
| D17 | Fear_Params as a pure function of the Fear_Level (Requirement 20.8 to 20.10) | `fearParams(level)` in `visualizer.ts` clamps the level with `clampLevel` (1..3) and returns a frozen record: `fogPow`, `flickerDepth`, `flickerHz`, `grainStrength`, `staticStrength`, `swayPeriodMs` and `shadowChance`. Every field is bounded and monotone in the level (the fear table). `flickerHz` is 0, 1 and 2 at levels 1, 2 and 3, a margin below the 3-per-second Flash limit; `swayPeriodMs` rises (6000, 7000, 8000 ms) so the breathing slows; `shadowChance` is 0, 0 and a small value. The fear flicker is the pure `fearDim(fp, tMs)` in `visualizer.ts`, a smooth cosine dimming in [1 − `flickerDepth`, 1] at `flickerHz`; `main.ts` multiplies the drawn Sound_Light and Prop alphas by it each motion frame, and `paintView` does not read `flickerDepth` or `flickerHz`. Kept in `visualizer.ts` rather than a new module, to hold the new-file count at one (`props.ts`). | 20.8, 20.9, 20.10 |
| D18 | Flash, Static_Burst, Camera_Shake and the Shadow_Figure (Requirement 20.11 to 20.17) | Pure, clock-as-argument helpers in `visualizer.ts`: `filmGrain`/`radioStatic` re-roll their frame at most every `GRAIN_FRAME_MS` (500 ms: at most 3 distinct frames, so at most 2 changes, in any closed 1 s window); `staticBurst(elapsedMs)` is one rise-and-fall over `BURST_MS` (300 ms), gated in `main.ts` by a cooldown of `BURST_COOLDOWN_MS` (1000 ms); `cameraShake(elapsedMs, amp)` is a bounded one-shot that decays to 0 by `SHAKE_MS` (300 ms), amplitude ≤ `SHAKE_PX` (6 CSS px); `shadowFigure(nodeId, visitedCount, facingDeg, level, motionOn)` returns a silhouette placement or null, decided by an FNV-1a hash of the state (no `Math.random`), only at level 3 with motion on, never over a Doorway_Opening, gone on the next `facingDeg` or `nodeId` change. A unit-test helper `shadowStates(world)` lists the states that show it, so checkpoint 26 is reproducible. Under Reduced_Motion `main.ts` passes no burst, no shake, no grain animation and no figure (20.17). | 20.11 to 20.17 |
| D19 | Prop placement and visibility ("Props always visible", Requirement 20.22 to 20.35) | Two pure steps in `visualizer.ts` place every drawn-kind Prop before `drawProp` runs. `propAnchors` picks the Prop_Anchor in Listener_Space: the carousel of a node with a carousel Self_Source stands once, on the floor, `CAROUSEL_AHEAD_M` (4 m) ahead along the Arrival_Facing; any other Self_Source (horizontal distance < `SELF_M`, 0.5 m) stands on the floor `SELF_AHEAD_M` (1.5 m) ahead at yaw offset 0; a source below the floor plane moves to the floor with a `below` flag (steps going down); a Structural_Prop moves to the floor at its x and z; any other Prop keeps its source point. `propPlacements` then projects each anchor: on screen when it projects with x in [0, width], else an Edge_Silhouette on the side of its rotated x (none for a behind anchor with an absolute x below `EDGE_BEHIND_EPS_M`, except the room carousel, which keeps its right edge) at `EDGE_FRAC` (20 %) of the canvas height. On screen, `propScale` keeps a Prop at least `PROP_MIN_FRAC` (14 %) of the canvas height at 3 m or nearer and at most `PROP_MAX_FRAC` (60 %), and a vertical shift keeps its box inside the canvas. Fog uses `propFogDepth(d) = min(d, PROP_FOG_MAX_M)` (8 m); a Structural_Prop, the ON AIR lamp or the `lampBuzz` Prop keeps alpha ≥ `PROP_ALPHA_FLOOR` (0.35) × `placeAlpha`. `props.ts` changes `drip`, `chime`, `speaker`, `lampBuzz` and `onAir` to `structural: false` and adds `kindSpec`. `main.ts` keeps `arrivalFacingDeg` in the view state, set on a `nodeId` change, a Station change and a restart, and passes it with `facingDeg` in a new optional `placement` scene field. Without `placement`, Props draw as task 25.7 did. `GRID_FAR_M`, `src/engine/` and `story/` do not change. | 20.2, 20.3, 20.5, 20.22 to 20.35 |
| D20 | Lit_Scenery (Requirement 21; amends 19.1, 19.2 and 20.36) | A new module `src/player/scenery.ts` paints the room as opaque lit Scenery_Cells, Prop_Solids, Station_Dressing and an Atmosphere layer. `main.ts` paints the surfaces once into one Offscreen_Canvas (created in script, never attached to the DOM) and blits it under the lines with `destination-over`, so a frame costs one `drawImage`. `paintView` gains three optional scene fields, `shellScale`, `propUnder` and `frameScale`; with all three absent it issues the same canvas calls as before. `main.ts` passes `shellScale: 0` and `frameScale: 0`, so no wall, ceiling, Floor_Grid, Horizon_Line or Doorway_Frame outline is stroked over the scenery, and `scenery.ts` draws each Doorway_Opening as a Door_Frame_Solid (a solid door frame around the black opening). The Behind_Arrow is unchanged. 19.1 now names `scenery.ts` and the Offscreen_Canvas, 19.2 allows palette blends, BONE, NIGHT and Danger_Accent in the listed places, and 20.36 yields to `propUnder`. `#surface` gets a taller box and `.cabinet` two columns at 56em. | 21 (21.10, 21.16, 21.29 to 21.34), 19.1, 19.2, 20.36 |

Open Questions 3 (credits shortcut) and 4 (Spanish credit line) of `requirements.md` stay untouched: this design adds no
key and keeps the Credit_Line in English. Open Question 5 (blip elevation) is resolved by D11: the View_Projection
places each Sound_Light at its `elevationDeg`. Open Question 8 (view tuning) is answered by D13 at checkpoint 3.

### Open questions of this design

1. **Bells text and orbit direction (engine and story owner to decide).** The carousel transcript in
   `story/maze.json:778` says the bells pass the left ear first, then behind, then the right. The orbit in
   `src/engine/radar.ts:9` goes to the right first. The First_Person_View and the spatial audio both follow the orbit,
   so the screen and the sound agree with each other but not with the words. This spec changes neither `story/` nor
   `src/engine/`; the engine and story owner decides whether the text or the orbit changes. Raised at checkpoint 3.

## Architecture

### Layers

| Layer | Modules | Role in this spec |
|---|---|---|
| Engine (unchanged) | `src/engine/step.ts`, `src/engine/radar.ts` | Produces `GameState` and `s.events`; `soundRadar` gives Blips. Not edited. |
| Input adapter (unchanged) | `src/adapters/touch-keyboard.ts` | `keyToAction` is the only key-to-action map. The Control_Pad reuses it as is. |
| Pure view logic | `src/player/phase.ts` (unchanged), `src/player/dial.ts` (+ `fmPosition`, `fmTicks`), `src/player/exits.ts` (new), `src/player/map.ts` (new), `src/player/visualizer.ts` (+ First_Person_View functions and painter, D11), `src/player/i18n.ts` (+ strings) | Pure functions with no DOM, no storage, no clock and no I/O. Each one is unit and property tested in Node. |
| Shell | `src/player/main.ts` | The only module that touches the DOM. Calls the pure functions after each step and writes text with `textContent`, classes, `data-*` and SVG geometry attributes. |
| Markup | `index.html` | Static structure. Every decorative part carries `aria-hidden="true"` and holds no focusable element. |
| Looks | `src/player/style.css` | Every visual state. Reads `body[data-phase]`, `body[data-station]`, `body[data-intensity]`, `.dial[data-station]`, and the classes and `data-*` that `main.ts` puts on elements it creates. |
| Assets | `public/*.svg` | Same-origin images: logo, favicon, three Station silhouettes, the static grain. |

### Data flow

```mermaid
flowchart LR
  subgraph Input
    KEYS["Keys and gestures on the Game_Surface"]
    PAD["Control_Pad button (data-key)"]
    EXB["Exit_Button (exitId)"]
  end
  KEYS --> KTA["touch-keyboard.ts keyToAction"]
  PAD --> KTA
  KTA --> DOA["main.ts doAction"]
  DOA --> APPLY["main.ts apply: step(world, s, intent)"]
  EXB --> APPLY
  APPLY --> STATE[("GameState s and s.events")]
  STATE --> RUN["run: routeEvents, interpret"]
  RUN --> LIVE["status: the one Live_Region (visually hidden)"]
  RUN --> CAP["caption via playSentence"]
  STATE --> KNOWN["exits.ts knownExitsStep, exitButtons"] --> EXDOM["Exit_Buttons in the compass"]
  STATE --> MAP["map.ts projectMap"] --> MAPDOM["svg Visited_Map"]
  STATE --> RADAR["radar.ts soundRadar"] --> VIS["visualizer.ts View_Projection, doorways, Pan, Walk_Motion, Trail, paintView"] --> CANVAS["canvas.radar: First_Person_View"]
  KNOWN --> VIS
  PHASE["phase.ts phaseOf"] --> BODY["body data-phase, data-station, data-intensity"]
  BODY --> CSS["style.css looks"]
  SYS["main.ts system messages"] --> LIVE
  SYS --> SYSLINE["sysline (aria-hidden)"]
```

The Engine side of the diagram is unchanged. The new boxes are the pure view functions (`knownExitsStep` with
`exitButtons`, `projectMap`, and the First_Person_View functions of D11), the Control_Pad and Exit_Button inputs, and
`#sysline`. The First_Person_View reads the same Known_Exit set as the Exit_Buttons (D12).

### How values reach the screen without inline style

The CSP has `style-src 'self'`, and Requirement 2.3 forbids `style` attributes in markup and from script. Values reach
the screen through three channels only:

1. **Attribute-keyed CSS for fixed positions.** The Needle (three rules on `.dial[data-station]`), the
   Intensity_Pointer (three rules on `body[data-intensity]`), the Station_Silhouettes (`body[data-station]`) and every
   state look (`body[data-phase]`). The attribute values come from `main.ts` as today; this spec adds no writer.
2. **SVG geometry attributes for computed positions.** FM_Scale ticks (`x1`, `x2` as percentages), Station pips and
   numerals (`cx`, `x` as percentages), Visited_Map points (`cx`, `cy` in viewBox units) and the facing arrow
   (`transform`). These are presentation attributes, not `style`; `style-src` does not govern them.
3. **Canvas drawing** for the radar.

There is no `style` attribute, no `element.style`, no `setAttribute('style', …)` and no CSSOM write. `main.ts` creates
SVG children with `document.createElementNS(svg.namespaceURI, …)`, taking the namespace from the inline `<svg>` that
the HTML parser already placed in the SVG namespace. No namespace URL string appears in script or in `index.html` (the
inline SVGs carry no `xmlns`), so the source scanner, which reports `http(s)://` strings in `src/player` and
`index.html`, has nothing to report. Standalone files under `public/` carry `xmlns` as SVG files must; they are not
scanned sources, and they use presentation attributes only (no `<style>` element, no `style` attribute, no external
reference).

### Page structure after the change

Only the parts that change are spelled out; `…` keeps today's markup exactly. Fixture anchors that the hygiene test
edits (for example `<p id="caption"></p>`, `<div class="glow" aria-hidden="true">`,
`<canvas class="radar" aria-hidden="true" tabindex="-1"></canvas>`, `<div class="needle" aria-hidden="true">`, the
three Dial `<label>` lines, `<legend id="dial-label"></legend>`, `<details>` and the credits buttons) keep their exact
text.

```html
<body data-phase="notice">
  <a id="skip" class="skip" href="#surface">Skip to the game</a>
  <main id="app">
    <section id="notice" aria-labelledby="notice-title">
      <img class="logo" src="/logo.svg" alt="" aria-hidden="true" width="96" height="96" />
      <h1 id="notice-title">…</h1>
      … (every Notice element, unchanged and in today's order) …
      <button id="btn-credits-notice" type="button"></button>
    </section>

    <section id="radio" hidden aria-label="Radio">
      <div class="silhouette" aria-hidden="true">
        <span class="sil sil-tower"></span><span class="sil sil-maze"></span><span class="sil sil-booth"></span>
      </div>
      <div class="cabinet">
        <div class="cabinet-top" aria-hidden="true">
          <span class="on-air"><span id="on-air-text"></span></span>
          <img class="badge" src="/logo.svg" alt="" width="48" height="48" />
          <span class="magic-eye"></span>
        </div>
        <fieldset class="dial" data-station="tower">
          <legend id="dial-label"></legend>
          <div class="dial-window" aria-hidden="true">
            <div class="fm-track">
              <svg id="fm-scale" class="fm-scale"></svg>
              <div class="needle" aria-hidden="true"></div>
            </div>
          </div>
          <div class="dial-stations">
            <label><input id="dial-tower" … /><span id="dial-tower-text"></span></label>
            <label><input id="dial-maze" … /><span id="dial-maze-text"></span></label>
            <label><input id="dial-booth" … /><span id="dial-booth-text"></span></label>
          </div>
        </fieldset>
        <div class="knobs">
          <div class="knob">
            <label for="intensity" id="intensity-label"></label>
            <span class="knob-body">
              <input id="intensity" type="range" min="1" max="3" step="1" value="1" />
              <span class="knob-pointer" aria-hidden="true"></span>
            </span>
            <span class="knob-scale" aria-hidden="true"><span id="knob-l1"></span><span id="knob-l2"></span><span id="knob-l3"></span></span>
          </div>
          <button id="btn-lang" …></button> <button id="btn-talk" …></button> <button id="btn-help" …></button>
          <button id="btn-repeat" …></button> <button id="btn-credits-radio" type="button"></button>
        </div>
        <div class="grille">
          <div id="surface" tabindex="0" role="application" aria-roledescription="game" aria-describedby="caption">
            <div class="glow" aria-hidden="true"></div>
            <canvas class="radar" aria-hidden="true" tabindex="-1"></canvas>
            <div class="phosphor" aria-hidden="true"></div>
          </div>
        </div>
        <div class="deck">
          <svg id="visited-map" class="visited-map" viewBox="0 0 100 100" aria-hidden="true"></svg>
          <div id="pad" role="group" aria-labelledby="pad-label">
            <p id="pad-label" class="deck-label"></p>
            <div class="pad-grid">
              <button id="pad-forward" class="key" type="button" data-key="ArrowUp"></button>
              <button id="pad-left" class="key" type="button" data-key="ArrowLeft"></button>
              <button id="pad-act" class="key" type="button" data-key="Enter"></button>
              <button id="pad-right" class="key" type="button" data-key="ArrowRight"></button>
              <button id="pad-back" class="key" type="button" data-key="ArrowDown"></button>
              <button id="pad-listen" class="key" type="button" data-key="e"></button>
            </div>
          </div>
          <div id="exits" role="group" aria-labelledby="exits-label">
            <p id="exits-label" class="deck-label"></p>
            <div class="compass">
              <div class="exit-cell" data-dir="ahead"></div>
              <div class="exit-cell" data-dir="left"></div>
              <div class="exit-cell" data-dir="right"></div>
              <div class="exit-cell" data-dir="behind"></div>
            </div>
          </div>
        </div>
      </div>
      <p id="caption"></p>
      <p id="sysline" class="sysline" aria-hidden="true"></p>
      <div id="options" role="group" hidden></div>
      <form id="say-form" …> … </form>
      <p id="status" class="status" aria-live="polite"></p>
      <button id="btn-retry" type="button" hidden></button>
    </section>

    <section id="credits" role="dialog" aria-modal="true" aria-labelledby="credits-title" hidden> … unchanged … </section>
  </main>
  <script type="module" src="/src/player/main.ts"></script>
</body>
```

Structural notes that keep existing checks true:

- `#surface` moves inside the Cabinet (3.1). The skip link still targets it, `#surface canvas.radar` and
  `#surface .glow` still match, and there is still exactly one `<canvas>` (the hygiene test requires one
  `canvas.radar`), which is why the Visited_Map is an inline SVG.
- New elements live inside `#notice` or `#radio`, so the inert list `['skip', 'notice', 'radio']` still covers every
  sibling of `#credits` and of its ancestors.
- `#caption` and `#sysline` move up to right after the Cabinet. Neither is focusable, so the Tab order does not change;
  the reading order becomes radio, caption, then the Option_List and Say_Form.
- `body` gains `data-phase="notice"` (Requirement 17). The hygiene fixture that inserts a button after `<body>` moves
  its anchor to `<body data-phase="notice">`.

### Layout and Tab order

The Tab order is the DOM order and is the same at every width and zoom (15.3). No CSS `order`, no `tabindex` above 0,
and no grid placement that puts an element before one that comes earlier in the DOM.

1. Skip link
2. Dial (one stop for the radio group; arrows move the selection)
3. Intensity_Knob
4. Language button, Talk_Button, Help, Repeat, Credits
5. Game_Surface
6. Control_Pad: Forward, Turn left, Act, Turn right, Back, Listen around
7. Exit_Buttons that are shown: ahead, then left, right, behind (several in one direction keep Known_Exit order)
8. Option_List or end screen buttons, when shown
9. Say_Form field and its send button
10. Retry, when shown

Wide layout, viewport at least 56em (896 CSS px; media-query `em` is 16 px):

```
┌──────────────────────── Cabinet (bakelite) ─────────────────────────┐
│ (ON AIR lamp)                  (badge)                (magic eye)   │
│ Station                                                             │
│ ┌──────────────────── Dial_Window (backlit glass) ────────────────┐ │
│ │ 88        92           96          100              108         │ │
│ │ |   |   |   |   |   |   |   |  |  | | | |    |    |      |      │ │
│ │ •88.3                   •94.7                 •101.1            │ │
│ │                           ┃ Needle                              │ │
│ └─────────────────────────────────────────────────────────────────┘ │
│ (o) 88.3 · The Tower   ( ) 94.7 · The Mirror Maze   ( ) 101.1 · …  │
│ (knob) Intensity  mild · tense · dread  [Language][Hold to talk]…  │
│ ┌──── grille ──────────────────┐  ┌──── deck ─────────────────────┐ │
│ │      ( round phosphor        │  │ [Visited_Map]                 │ │
│ │        radar = Game_Surface ) │  │ Move:    [Forward]            │ │
│ │                              │  │  [Turn left][Act][Turn right] │ │
│ │                              │  │          [Back][Listen around]│ │
│ └──────────────────────────────┘  │ Ways you know: compass        │ │
│                                   └───────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────┘
Caption (large)            · sysline (small, dim)
Option_List / end screen · Say_Form · Retry
```

Narrow layout, below 56em (390 px phones and 1280 px windows at 200 % zoom, which give a 640 CSS px viewport): one
column in the same order. Cabinet top, Dial_Window, the three Station tiles stacked one per row, knob row (wraps),
grille with the radar, deck (map, pad, compass), then caption, sysline, Option_List, Say_Form, Retry. The page may
scroll vertically; it never scrolls sideways.

### Files that change

**Requirement 1 comes first.** The edit to `.kiro/steering/team-boundaries.md` is the first change of this spec. Its
commit holds that edit and the `.playwright-mcp/` line in `.gitignore`, nothing else, and lands before any task
touches a file it grants (1.4, 1.5). The `.gitignore` line is the owner's choice for baseline B14 (requirements
"Resolved during analysis", item 11), so no requirement changes; `/.kiro` is never added to `.gitignore`.

| File | New or edited | What changes | Requirements |
|---|---|---|---|
| `.kiro/steering/team-boundaries.md` | edited, first commit | A section that lets this spec edit `index.html`, `src/player/style.css`, `public/*.svg`, `src/player/visualizer.ts`, `src/player/main.ts`, the contrast block of `test/player-units.test.ts` and `test/radio-ui.hygiene.test.ts`; every other boundary and the ask-first list stay. | 1.1 to 1.5 |
| `.gitignore` | edited, in the group 0 commit | One line, `.playwright-mcp/`, so Playwright MCP captures can never be committed. `/.kiro` is never added. | none (owner's choice for baseline B14, requirements "Resolved during analysis" item 11) |
| `index.html` | edited | `data-phase="notice"` on `body`; Cabinet structure; `#surface` inside the grille; Dial_Window; knob body; Control_Pad; compass; Visited_Map SVG; Phosphor_Screen; silhouettes; logo images; caption and sysline order. | 3, 4, 5, 6, 7, 8, 9.1, 11, 12, 14, 16, 17 |
| `src/player/style.css` | edited | Palette tokens; Cabinet, grille, glow, magic eye, lamp; Dial_Window and Needle; knob; keys, pad, compass; Phosphor_Screen; silhouettes; phase looks with the hold; Notice card and warm-up; Credits overlay; `#status` hidden; sysline; responsive rules; `--display` token. | 2.3, 2.5, 2.6, 3 to 5, 6.1, 6.8, 7.11, 8.7, 9.1, 10 to 15, 18 |
| `src/player/main.ts` | edited | Builds the FM_Scale once; wires the Control_Pad through `keyToAction`; keeps the Known_Exit set and renders Exit_Buttons; renders the Visited_Map; drives the First_Person_View (Pan, Walk_Motion, Idle_Sway, Light_Flicker, Trail and the Reduced_Motion snapshot) and calls `paintView` instead of `paintRadar`; for Requirement 20 reads the Fear_Level from `s.intensity`, detects a Scare or Lock_Fail from `s.events`, drives the Static_Burst, Camera_Shake, Film_Grain and Shadow_Figure, and builds the Prop map from the Blips; writes `#sysline`; writes the new UI strings. No new writer of `data-phase`, `data-station` or `data-intensity`. | 4.1, 5.4, 6, 7, 8, 9.6, 9.7, 10.1, 14, 19, 20 |
| `src/player/visualizer.ts` | edited | First_Person_View (D11): `blipToListenerPoint`, `projectPoint`, `doorways`, `doorwayQuad`, `shortestDelta`, `panStep`, `walkStep`, `idleSway`, `flicker`, `lightAlpha`, `lightRadius`, `fadeLights`, the Listener_Space Trail functions and `paintView`; `RadarContext` gains `moveTo`, `lineTo`, `closePath`. Haunted_Scenery (D15 to D18): the Room_Shell and Doorway_Opening drawing, `fog`, `coneFactor`, `fearParams`, `grainFrame`, `staticBurst`, `cameraShake`, `shadowFigure`, `shadowStates`, the `DANGER_ACCENT` and the new constants, and the extended `paintView`. `blipMarks`, `fadeMarks`, `paintRadar` and `PAD` stay unchanged. | 19, 20, 9.6 to 9.9 |
| `src/player/props.ts` | new | The Prop_Table: `propFor`, `knownSoundRefs`, `PropKind`, `PropSpec` (pure). Engine-owner work (D16). | 20.3, 20.4, 20.5 |
| `src/player/dial.ts` | edited | `fmPosition`, `fmTicks` (pure). | 4.1, 4.3 |
| `src/player/exits.ts` | new | `exitDirection`, `noKnownExits`, `knownExitsStep`, `exitButtons` (pure). | 7.1 to 7.8 |
| `src/player/map.ts` | new | `mapMode`, `projectMap` (pure). | 8.1 to 8.5, 8.8 |
| `src/player/i18n.ts` | edited | Strings for the six Navigation_Buttons, the pad and compass labels, the locked suffix and the lamp, in English and Spanish. | 6.6, 7.6, 7.8, 10.2 |
| `public/logo.svg` | new | The project mark. | 16.1, 16.3, 16.4 |
| `public/favicon.svg` | edited | Same mark, simplified. | 16.2, 16.4 |
| `public/silhouette-tower.svg`, `public/silhouette-maze.svg`, `public/silhouette-booth.svg` | new | The three backdrops. | 11.1 to 11.4 |
| `public/static-grain.svg` | new | A still noise tile for the loading look. | 10.4 |
| `test/radio-visual.units.test.ts` | new, then extended | Examples for the new pure functions, the pad mapping, the Doorway_Frame placement at all 16 heading and facing pairs, `paintView`, and (Requirement 20) the Prop_Table coverage, `fearParams`, `staticBurst`, `cameraShake`, `shadowFigure`/`shadowStates` and the Room_Shell and Prop drawing. | 2.10, 4.3, 6.2 to 6.4, 7, 8, 19, 20 |
| `test/radio-visual.properties.test.ts` | new, then extended | fast-check properties of this design (Properties 1 to 6, 8, 10 to 15, and 16 to 20 for Requirement 20). | 2.10, 4.3, 7, 8, 9.8, 19, 20 |
| `test/player-units.test.ts` | edited | The contrast block (granted by 1.2) gains the new surfaces and text colours. The `paintRadar` examples of `haunted-radio-ui` task 7.2 do not change, because `paintRadar` stays as it is (D11). | 2.8 |
| `test/radio-ui.hygiene.test.ts` | edited | New markup and CSS checks; fixture anchors that this design moves (`<body>`, the two Needle rules). | 2.3, 2.5, 2.7, 4, 10, 12.4, 13, 14, 17 |
| `docs/front-contract.md` | edited | Section 8: `index.html` now carries `data-phase="notice"`; a line that `#status` is visually hidden and `#sysline` mirrors system messages. | 14, 17 |
| `docs/kiro-journal.md` | one new top line per task | As `CONTRIBUTING.md` describes. | (tech steering) |
| `public/fonts/Limelight-Regular.ttf`, `public/fonts/OFL.txt`, a `THIRD_PARTY.md` row | new, **only after the owner approves** | The Display_Font. | 18 |
| `tools/e2e/play-all.mjs` | edited, optional (approved by the engine owner) | The new e2e assertions of "End-to-end" under Testing Strategy; skipped in the first pass. | 2.5, 6.2, 6.3, 7.1, 7.2, 7.4, 7.7, 10.7, 13.1, 13.2, 14.1, 15.1 to 15.3 |

Not changed: `src/engine/`, `src/intent/`, `src/adapters/` (the Control_Pad uses `touch-keyboard.ts` as it is),
`src/player/phase.ts`, `src/player/routing.ts`, `story/`, `proxy/`, `deploy/` (the CSP stays
`default-src 'self'`, `style-src 'self'`, `img-src 'self' data:`), `package.json` (no dependency) and `tools/` other than `tools/e2e/play-all.mjs`.

### Delivery groups

tasks.md will order the work by impact for tomorrow's demo video. Each component section below is written so that its
group can ship, be tested and be reviewed on its own, on top of the groups before it.

| Group | Contents | Review checkpoint |
|---|---|---|
| 0 | Requirement 1: one commit that holds the team-boundaries edit and the `.playwright-mcp/` line in `.gitignore` | none |
| 1 | Cabinet (with the lamp and magic eye at rest, the badge), Logo and favicon, Dial (window, FM_Scale, Needle, tiles), one visible caption with `#sysline`, the responsive skeleton (Cabinet grid, narrow layout) | visual-review checkpoint 1 |
| 2 | Control_Pad, Exit_Buttons (with `exits.ts` and the strings) | checkpoint 2 |
| 3 | First_Person_View (D11, D12) with the Phosphor_Screen overlay in the current `#surface` box; Station_Silhouettes. The flat radar painter work (old `PAD`, rings, ticks, head, round scope) is not needed. | checkpoint 3 |
| 4 | State looks; Intensity_Knob; Visited_Map; Notice card and warm-up; Credits overlay; first-paint phase; the 200 % zoom pass; the Display_Font gate | checkpoint 4 (full capture list) |
| 5 | Haunted_Scenery (Requirement 20): the Prop_Table in `props.ts`, the Room_Shell and Depth_Fog, the Flashlight_Cone, the Props, the Fear_Params, the Film_Grain, Radio_Static, Static_Burst, Camera_Shake and Shadow_Figure, wired into `main.ts`; then the Prop placement and visibility of D19 | checkpoint 26, then checkpoint 26b |

## Components and Interfaces

### Shared visual rules

These rules apply to every component below. Each component section only names the parts it adds.

**Palette.** Today's tokens stay (`--bg #070605`, `--ink #eadfca`, `--dim #a99c86`, `--amber #e8a33d`, `--line
#3a2f22`, `--focus #ffd27a`). New tokens in `:root`, with the lowest text contrast each text-bearing surface gives
(WCAG ratios computed with the `lum` and `ratio` helpers of the contrast block):

| Token | Value | Used for | Lowest text contrast on it |
|---|---|---|---|
| `--bakelite-0`, `--bakelite-1`, `--bakelite-2` | `#110b07`, `#1f140c`, `#2e1d10` | Cabinet body stops (darkest to lightest) | `--dim` 5.99, `--amber` 7.49, `--ink` 12.24 on `--bakelite-2` |
| `--brass`, `--brass-dark` | `#a8834f`, `#5c4528` | trim lines and borders, never text | n/a |
| `--glass-0`, `--glass-1` | `#1a1108`, `#4a2f14` | Dial_Window edge and backlit centre | `--dial-ink` 9.94, `--focus` 8.64 on `--glass-1` |
| `--dial-ink` | `#f3e6c9` | FM numerals and ticks | see above |
| `--needle` | `#ff7a3d` | Needle, never text | n/a |
| `--key-0`, `--key-1` | `#2a1b0f`, `#1d130b` | key caps (pad, compass, knob row, Option_List) | `--amber` 7.72, `--ink` 12.60 on `--key-0` |
| `--lamp-off`, `--lamp-on-0`, `--lamp-on-1`, `--lamp-ink` | `#24110b`, `#8a2e16`, `#7a2914`, `#f6d2b0` | ON AIR lamp | `--lamp-ink` 5.95 on `--lamp-on-0`, 12.73 on `--lamp-off` |
| `--panel-0`, `--panel-1` | `#1a120b`, `#120d09` | Notice card and Credits panel | `--dim` 6.86, `--amber` 8.58, `--ink` 14.01 on `--panel-0` |
| `--display` | `Georgia, 'Times New Roman', serif` | Dial legend and titles (Requirement 18) | n/a |

**Contrast rule.** Every surface that holds text uses the `background` shorthand with hex or `var(--…)` stops only, so
the contrast block can read every stop; its darkest and lightest stops bound the luminance of the whole surface.
Overlays drawn on a text-bearing surface (the speaking backlight, the loading grain on the Dial_Window) use colours
whose luminance lies between that surface's darkest and lightest listed stops, so every mix keeps the checked ratio.
`rgba()` colours appear only on parts that hold no text (glow, phosphor, shadows, silhouettes). Every new rule that sets
`color` is added to the checked list of the contrast block (that test already fails on an unlisted `color` rule).

**The hold (D4).** A look that `body[data-phase]` or `body[data-station]` selects is written as two rules:

```css
.x { opacity: 0; transition: opacity 600ms ease 350ms; }   /* base rule: the only place the transition is declared */
body[data-phase="speaking"] .x { opacity: 1; }              /* look rule: changes the target value only */
```

The transition parameters come from the after-change style, so declaring them only on the base rule gives the 350 ms
delay in both directions. If the attribute changes back during the delay, the browser cancels the pending transition
and nothing visible changes. Each visible change is therefore preceded by at least 350 ms of stillness, so in any
1 second window at most three changes can touch an element (the one running at the start of the window, then one at
least 350 ms later, then one at least 700 ms later; a fourth would start at 1050 ms or later). 334 ms is the smallest
hold that gives this bound; 350 ms leaves margin. Under Reduced_Motion the unchanged global block
(`transition-duration: 0s !important`) turns each change into one step at the end of its hold.

**Keys.** One rule styles every key cap: `.key, .knobs button, #options button { … }` with a bakelite gradient
(`--key-0` to `--key-1`), a `--brass-dark` edge, `min-height: 44px; min-width: 44px`, `overflow-wrap: anywhere` and a
pressed look on `:active` (an inset shadow, no transition). The existing `button[aria-pressed=true]` rule keeps the
Talk_Button's amber pressed look. Focus stays the global `:focus-visible { outline: 3px solid var(--focus) }`, which
the contrast block checks at 3:1 on every surface. This closes baseline B15 (the Option_List as plain buttons) without
changing its behavior.

**Decorative parts.** Every new decorative element carries `aria-hidden="true"`, has no `tabindex`, contains no
focusable element and has `pointer-events: none` where it overlaps a control. Text that a decorative part shows (lamp,
knob scale, FM numerals) is a UI string or a number and is never the only place a piece of game information appears.

### Cabinet (Requirement 3; baseline B1)

**Parts.** `.cabinet` is the radio body and the layout grid. `.cabinet-top` (`aria-hidden="true"`) holds the ON AIR
lamp, the maker's badge and the Magic_Eye. `.grille` wraps the Game_Surface; the Speaker_Grille is its background, so it
has no element of its own (3.2). The Tube_Glow is the existing `.glow` inside `#surface`.

**Markup.** As in "Page structure after the change". `#surface` moves from after `.cabinet` to inside `.grille`
(3.1). The lamp text goes in `#on-air-text`; the badge is `<img class="badge" src="/logo.svg" alt="">`.

**CSS.**

- `.cabinet`: `position: relative; display: grid; gap: 1rem; grid-template-columns: minmax(0, 1fr);
  grid-template-areas: "top" "dial" "knobs" "screen" "deck"`, padding `clamp(.75rem, 2.5vw, 1.5rem)`, a radio-shaped
  outline (`border-radius: 2.25rem 2.25rem 1.25rem 1.25rem`), a `--brass-dark` border, an inner trim ring through two
  inset box-shadows, and the bakelite body as layered gradients: a vertical sheen
  `linear-gradient(180deg, var(--bakelite-2), var(--bakelite-1) 40%, var(--bakelite-0))` over a faint wood grain
  `repeating-linear-gradient(100deg, #24170d 0 3px, var(--bakelite-1) 3px 7px)`. All stops sit between
  `--bakelite-0` and `--bakelite-2`, so the existing `.cabinet` entry of the contrast block bounds them.
- From `@media (min-width: 56em)`: `grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); grid-template-areas: "top
  top" "dial dial" "knobs knobs" "screen deck"`. `#radio` grows to `max-width: 64rem` so the radio fills a 1280 px
  window (3.3). `html, body` keep the black `--bg`.
- `.grille`: `grid-area: screen`, the speaker cloth as a dot grid,
  `radial-gradient(circle, #3a2716 0 1.2px, transparent 1.6px) 0 0 / 7px 7px` over
  `linear-gradient(#1a110a, #0f0a06)`, a rounded inset shadow, and centred content.
- `.cabinet-top`: a three-column flex row (lamp, badge, eye) with `pointer-events: none`.
- ON AIR lamp `.on-air`: a small pill with `isolation: isolate`, background `var(--lamp-off)`, text
  `color: var(--lamp-ink)`, `font-variant: small-caps`, letter spacing. Its lit layer `.on-air::before` (gradient
  `var(--lamp-on-0)` to `var(--lamp-on-1)`, `z-index: -1`) rests at `opacity: 0` with
  `transition: opacity 500ms ease 350ms` (the hold). The State looks section lights it.
- Magic_Eye `.magic-eye`: a 2.25 rem disc. A registered property
  `@property --eye-shadow { syntax: '<angle>'; inherits: false; initial-value: 64deg; }` drives a conic gradient: a
  dark wedge of `--eye-shadow` degrees at the top (`#140d07`) and an amber fan for the rest (`#d9a441`), inside a dark
  glass ring (radial gradient). It rests at 64 degrees with `transition: --eye-shadow 600ms ease 350ms` (the hold). A
  browser without `@property` support shows the same angles as a step.
- Tube_Glow `.glow`: unchanged rest opacity `.6`, the 6 s `breathe` cycle (inside the 2 s minimum) and the `.flourish`
  rule and keyframes byte for byte (the hygiene test reads them).

**Script.** `renderTexts()` writes `#on-air-text` from `ui().onAir` ("ON AIR", "AL AIRE"). Nothing else.

**Accessibility and motion.** The lamp, badge and eye sit in the `aria-hidden` top row; the badge image has `alt=""`;
nothing in the Cabinet's drawn parts is focusable (3.4, D10). The only animations on the Cabinet are `breathe`, the
one-shot `flourish` and the Notice warm-up; the global Reduced_Motion block stops all three, so the Cabinet shows its
final form (3.5). Gradients are still; `breathe` changes once every 6 s and `flourish` rises and returns once (3.6).

**Requirements.** 3.1 to 3.6; 2.3, 2.7 (no `style`, decorative `aria-hidden`).

**Tests.** Hygiene: `.cabinet-top` is `aria-hidden="true"` and holds no focusable element; `#surface` is a descendant
of `.cabinet`; `.grille` has no role and no text; the `.flourish` and Reduced_Motion checks stay green. Contrast: the
`.cabinet` stops with `.dial legend`, `.knobs label`, `.knob-scale` and `.deck-label`; `.on-air` text on
`.on-air` and on `.on-air::before`.

**Ships in** group 1. The lamp and eye show their rest look; their phase looks come with group 4.

### Dial (Requirement 4; baselines B2, B3)

**Parts.** The fieldset stays the Dial (4.2). After its legend come the Dial_Window (`aria-hidden="true"`), which holds
the FM_Scale and the Needle on a `.fm-track`, then `.dial-stations` with the three radio tiles in today's exact markup.

**FM_Scale law (D1).** `fmPosition(mhz)` in `src/player/dial.ts` gives the fraction along the track,
`sin(π/2 × clamp((mhz − 88) / 20, 0, 1))`. Printed positions:

| MHz | 88 | 88.3 | 90 | 92 | 94.7 | 96 | 100 | 101.1 | 104 | 108 |
|---|---|---|---|---|---|---|---|---|---|---|
| Track position | 0.00 % | **2.36 %** | 15.64 % | 30.90 % | **50.23 %** | 58.78 % | 80.90 % | **85.67 %** | 95.11 % | 100.00 % |

Ticks: every 1 MHz from 88 to 100, then 102, 104 and 108 (at 106 the spacing would drop under 4 px on a 300 px track).
Long ticks and numerals at 88, 92, 96, 100 and 108 (104 is too close to 108 for a numeral). Station pips at the three
Station frequencies read from `world.dial`.

**Markup.** `<div class="dial-window" aria-hidden="true"><div class="fm-track"><svg id="fm-scale" class="fm-scale">
</svg><div class="needle" aria-hidden="true"></div></div></div>`. The SVG is empty in the markup; `main.ts` fills it
once at boot (the radio is hidden until a start button, so the first paint never shows it empty).

**Script.** One new function in `main.ts`:

```ts
/** Builds the FM_Scale once at boot (D1): one <line> per fmTicks() entry, one <text> per labelled tick and one <circle>
 *  per Dial Station, at fmPosition as a percentage of the track. Children are created with the namespace of
 *  #fm-scale itself, and only geometry attributes, classes and data-station are set. The parent is aria-hidden. */
function buildFmScale(): void;
```

Ticks are `<line class="fm-tick" x1="P%" x2="P%" y1="38%" y2="58%">` (`fm-tick major` runs to 66 %), numerals are
`<text class="fm-num" x="P%" y="26%">` with `text-anchor` `start` at 88, `end` at 108 and `middle` otherwise, and pips
are `<circle class="fm-pip" data-station="tower" cx="2.36%" cy="82%" r="4">`. Percentages resolve against the SVG
width, and the SVG has no `viewBox`, so text and pips keep their size at every width and zoom.

**CSS.**

- `.dial`: resets the generic `fieldset` border and padding; `display: grid; gap: .75rem`. `.dial legend` keeps
  `color: var(--dim)` and uses `font: 1.25rem/1.2 var(--display)` (18.1).
- `.dial-window`: `position: relative; overflow: hidden; padding: .5rem 1.5rem; border: 2px solid var(--brass-dark);
  border-radius: 1rem 1rem .6rem .6rem`, background
  `radial-gradient(ellipse at 50% 115%, var(--glass-1), var(--glass-0) 72%)` with a glass sheen layer
  `linear-gradient(170deg, #5a3a1a 0 6%, var(--glass-0) 30%)`, and an inset shadow for depth. Its `::before` (speaking
  backlight) and `::after` (loading grain) are added by the State looks section.
- `.fm-track`: `position: relative; height: 4.25rem`. The 1.5 rem side padding of the window leaves room for the "88"
  and "108" numerals at 0 % and 100 %.
- `.fm-scale`: `position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; color: var(--dial-ink)`.
  `.fm-tick { stroke: currentColor; stroke-width: 1px; }`, `.fm-num { fill: currentColor; font: .8rem/1 Georgia,
  serif; }` (under 1.25 rem, so not the Display_Font), `.fm-pip { fill: var(--brass-dark); transition: fill 300ms ease
  350ms; }` and `.dial[data-station="tower"] .fm-pip[data-station="tower"] { fill: var(--amber); }` for each Station.
- Needle: `.needle { position: absolute; top: 0; bottom: 0; width: 3px; margin-left: -1.5px; background:
  linear-gradient(var(--needle), #b8461f); box-shadow: 0 0 .4rem #ff7a3d80; pointer-events: none; transition: left .6s
  ease; }`, and the three position rules the hygiene test reads:

  ```css
  .dial[data-station="tower"] .needle { left: 2.36%; }
  .dial[data-station="maze"] .needle { left: 50.23%; }
  .dial[data-station="booth"] .needle { left: 85.67%; }
  ```

- Station tiles: `.dial-stations { display: grid; gap: .5rem; grid-template-columns: minmax(0, 1fr); }`, three columns
  `repeat(3, minmax(0, 1fr))` from 56em. `.dial label` becomes a key-cap tile (background `var(--key-1)`, which keeps
  the `dialTile` entry of the contrast block) with `overflow-wrap: anywhere`; `.dial label:has(input:checked)` keeps
  its amber look. The native radio stays visible with `accent-color: var(--amber)`.

**Two lines at 390 px (4.7, 15.4).** Below 56em the tiles stack one per row, so each label has about 290 px of text
width at 390 px. The longest label, "94.7 · El Laberinto de Espejos", is about 260 px at 18 px Georgia, so it fits on
one line and never needs more than two.

**Accessibility and motion.** The radio group, its legend, the three radios, their order and their accessible names do
not change (4.2). The Dial_Window, FM_Scale and Needle are `aria-hidden`, hold nothing focusable and only repeat what
the checked radio already reports (4.4, 4.8). The Needle slides with a 600 ms ease (4.6); under Reduced_Motion the
global block zeroes the duration and the Needle appears at its new position in one step (4.5). A Needle slide moves a
3 px line and changes no area's brightness; the pip colour obeys the hold.

**Requirements.** 4.1 to 4.8, 15.4, 18.1; 2.3 (no `style`), 2.7.

**Tests.** Unit: `fmPosition` at 88, 88.3, 94.7, 101.1 and 108 (to two decimals), clamping and `NaN`; `fmTicks` holds
the tick list and the five labels. Property: `fmPosition` strictly increases on [88, 108] and stays in [0, 1]. CSS check
(hygiene): each `.dial[data-station="X"] .needle` rule gives `left` equal to `(fmPosition(world.dial) × 100).toFixed(2)`
percent for the world `X` read from `story/X.json`, and the three values are distinct; the two Needle fixture anchors
in the hygiene test move to the new rules. E2E: at 390×844, each tile's label box is at most two line heights tall.

**Ships in** group 1.

### Intensity_Knob (Requirement 5; baseline B4)

**Parts.** `.knob` holds the existing label, a `.knob-body` with the native range input and a decorative
`.knob-pointer`, and a decorative `.knob-scale` with the three level words. The input stays the control: `min` 1,
`max` 3, `step` 1, in the Tab order, with its `change` handler and `aria-valuetext` as today (5.1, 5.4).

**CSS.** The input itself is drawn as the knob face, so the focused element is the visible one and keeps the global
focus ring:

```css
#intensity {
  -webkit-appearance: none; appearance: none; width: 4.5rem; height: 4.5rem; margin: 0; border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #4a3320, var(--bakelite-1) 60%, var(--bakelite-0));
  border: 2px solid var(--brass-dark); box-shadow: 0 .3rem .6rem #000, inset 0 0 0 .35rem var(--key-0); cursor: pointer;
}
#intensity::-webkit-slider-runnable-track { height: 100%; background: transparent; }
#intensity::-webkit-slider-thumb { -webkit-appearance: none; width: 1px; height: 100%; opacity: 0; }
#intensity::-moz-range-track { background: transparent; }
#intensity::-moz-range-thumb { width: 1px; height: 100%; border: 0; opacity: 0; }
.knob-body { position: relative; display: inline-grid; place-items: center; }
.knob-pointer { position: absolute; inset: 0; pointer-events: none; transform: rotate(-120deg); transition: transform .4s ease; }
.knob-pointer::before { content: ""; position: absolute; left: 50%; top: .45rem; width: 4px; height: 1.2rem;
  margin-left: -2px; border-radius: 2px; background: var(--amber); }
body[data-intensity="2"] .knob-pointer { transform: rotate(0deg); }
body[data-intensity="3"] .knob-pointer { transform: rotate(120deg); }
.knob-scale { display: flex; justify-content: space-between; gap: .5rem; color: var(--dim); font-size: .85rem; }
@media (forced-colors: active) { #intensity { -webkit-appearance: auto; appearance: auto; } }
```

The Intensity_Pointer points to about 8 o'clock at level 1, 12 o'clock at level 2 and 4 o'clock at level 3 (5.3). It
reads `body[data-intensity]`, which `main.ts` already keeps equal to the game's level, or to the knob's level before a
game starts; with no attribute yet the base rule shows level 1, the markup value. The old `input[type=range]` rule is
replaced. A tap on the left, centre or right third of the knob sets level 1, 2 or 3 and a horizontal drag moves through
them, as the native range does; the arrow keys, Home and End work as today.

**Script.** `renderTexts()` writes `#knob-l1` to `#knob-l3` from `ui().intensityText`. The level words are decorative
copies; the accessible level text stays `aria-valuetext` (5.4).

**Accessibility and motion.** The pointer rotates with a 400 ms ease, and in one step under Reduced_Motion (5.5). No
colour or brightness changes with the level, so a level change cannot flash (5.6). In forced-colors mode the native
slider comes back so the control never disappears.

**Requirements.** 5.1 to 5.6; 2.3.

**Tests.** Hygiene CSS: three `body[data-intensity]` pointer rules with distinct transforms (the base rule counts as
level 1); `#intensity` keeps `type="range" min="1" max="3" step="1"`. Contrast: `.knob-scale` on `.cabinet`. E2E: the
knob takes focus by Tab and arrows change the level as before.

**Ships in** group 4 (it is self-contained and can move to group 1 if time allows).

### Control_Pad (Requirement 6)

**Parts.** `#pad` is a `role="group"` labelled by its visible `#pad-label` ("Move", "Moverse"). Its `.pad-grid` holds
six native `<button type="button" class="key">`, each with a `data-key` that names the key it stands for:

| Button | `data-key` | `keyToAction` gives | `doAction` sends | Label en / es |
|---|---|---|---|---|
| `#pad-forward` | `ArrowUp` | `forward` | `{ type: 'advance' }` | Forward / Avanzar |
| `#pad-left` | `ArrowLeft` | `turn_left` | `{ type: 'turn', deltaDeg: -90 }` | Turn left / Girar a la izquierda |
| `#pad-act` | `Enter` | `act` | `{ type: 'act' }` | Act / Actuar |
| `#pad-right` | `ArrowRight` | `turn_right` | `{ type: 'turn', deltaDeg: 90 }` | Turn right / Girar a la derecha |
| `#pad-back` | `ArrowDown` | `back` | `go` toward the exit behind, or the `bump` cue | Back / Atrás |
| `#pad-listen` | `e` | `listen` | `{ type: 'listen' }` | Listen around / Escuchar alrededor |

"Listen around" names the `listen` action (describe the exits) and keeps it apart from "Hold to talk", the
Talk_Button that alone starts speech recognition (6.5).

**Script.**

```ts
/** Control_Pad (R6): a button's data-key goes through keyToAction, the one key map in touch-keyboard.ts, then doAction,
 *  exactly as the same key on the Game_Surface does (6.2 to 6.4). No announce here: the Live_Region text comes from
 *  the step's Engine_Events (6.7). */
function wirePad(): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('#pad button[data-key]')) {
    b.addEventListener('click', () => {
      const a = keyToAction(b.dataset.key ?? '');
      if (a && s) doAction(a);
    });
  }
}
```

`boot()` calls it once. `renderTexts()` writes the six labels and `#pad-label` from new `ui()` strings with
`textContent` (6.6). `doAction` already ignores input while the Credits_Screen is open, and `back` already resolves to a
`go` or a `bump` (6.3). After the step, `apply()` moves focus to the Game_Surface as haunted-radio-ui R8.5 requires (the
pad is not in that rule's list of exceptions); a keyboard player then has the arrow keys there, and a pointer player
sees no focus ring. A held Enter that repeats on the Game_Surface is ignored, because `keyToAction` drops repeats.

**CSS.**

```css
.pad-grid { display: grid; gap: .5rem; max-width: 24rem; margin-inline: auto;
  grid-template-columns: repeat(3, minmax(0, 1fr)); grid-template-areas: ". fwd ." "left act right" ". back listen"; }
#pad-forward { grid-area: fwd; } #pad-left { grid-area: left; } #pad-act { grid-area: act; }
#pad-right { grid-area: right; } #pad-back { grid-area: back; } #pad-listen { grid-area: listen; }
```

The grid reads row by row in DOM order (Forward; Turn left, Act, Turn right; Back, Listen around), so the visual order
and the Tab order match at every size. Each key shows a direction glyph above its text through
`#pad-forward::before { content: "\2191" / ""; color: var(--amber); }` and the like (↑ ← ● → ↓ ◎); the empty
alternative text keeps the glyph out of the accessible name, and a browser that does not support that syntax drops the
declaration and shows the text alone. Keys are at least 44 by 44 px (6.1). No transition or animation (6.8).

**Requirements.** 6.1 to 6.8; 2.4 (`textContent`).

**Tests.** Unit (reads `index.html` as text): exactly six `#pad button[data-key]`, and `keyToAction` of their keys
gives `forward`, `turn_left`, `act`, `turn_right`, `back`, `listen`, in DOM order; no `data-key` names a key that
`keyToAction` maps to `talk_start`, `help`, `repeat`, `toggle_lang`, `menu` or `option`. Source check: `main.ts`
contains no `case 'ArrowUp'`-style key switch outside `touch-keyboard.ts` (the only map). Contrast: `.key` text and the
glyph colour on `.key`. E2E: pressing each pad button gives the same Live_Region text as pressing its key from the same
state.

**Ships in** group 2.

### Exit_Buttons (Requirement 7)

**Parts.** `#exits` is a `role="group"` labelled by its visible `#exits-label` ("Ways you know", "Caminos que
conoces"). Its `.compass` holds four static cells, `.exit-cell[data-dir="ahead|left|right|behind"]`, in that DOM
order. `main.ts` puts one native button per Known_Exit into the cell of its Exit_Direction.

**Logic (pure, `src/player/exits.ts`; signatures in Data Models).**

- `knownExitsStep(prev, worldId, nodeId, events)` folds one step's `s.events`. A `set_scene` whose `nodeId` differs
  from the model's node empties the set and moves it to that node; a `set_scene` to the same node (sent by `listen` and
  by `act` with nothing to open) keeps it. `offer_options` adds each `exitId`; `announce` with
  `sys: { kind: 'exit', exitId }` adds that id; `announce` with `sys: { kind: 'options', exitIds }` adds each id. Every
  other event, and any malformed value, changes nothing. Ids keep the order in which they were first named, with no
  duplicates. A different `worldId` starts from an empty set, and if the folded node is not `nodeId` at the end, the
  set is emptied for `nodeId` (a safety net; the Engine always emits `set_scene` when the node changes) (7.1, 7.3).
- `exitButtons(node, known, state)` turns the set into button models: only ids that are exits of the current node and
  only while `known.nodeId` is the current node; `direction = exitDirection(exit.headingDeg, state.facingDeg)`;
  `label = exit.phrases[lang][0] ?? exit.id`, as `main.ts` labels exits today; `locked` when `requiresLock` is set and
  not in `state.unlocked`. Sorted by direction (ahead, left, right, behind), then by Known_Exit order (7.2, 7.5, 7.6,
  7.8).
- `exitDirection(headingDeg, facingDeg)` takes `(headingDeg − facingDeg + 360) mod 360` and maps 0 to ahead, 90 to
  right, 180 to behind, 270 to left; any other angle goes to the nearest quarter, and a non-finite input gives ahead.
  It agrees with `main.ts`'s back rule, which picks the exit whose heading is `(facingDeg + 180) % 360` (7.5).

**Maze rule (7.4).** No Station-specific code is needed: in every Station only exits the Engine has named appear. In
the Mirror Maze the Engine names an exit when the player turns to face it (`announce` with `sys.kind 'exit'`) or asks
for the options (`listen`, `help`, a second miss), so a button never shows a direction before the audio has given it.
At the Maze start (`m_entrance`, facing 0) the first state names no exit, so the compass is empty; turning away and
back to face `in` adds one "ahead" button.

**Script.**

```ts
/** The Known_Exit set of the current node (D6). Reset by beginGame and restart; folded in run() from s.events. */
let known: KnownExits = noKnownExits(world.id, world.startNodeId);
/** Rebuilds the Exit_Buttons from exitButtons(): one native button per model in its direction cell, the label with
 *  textContent, and for a locked exit a decorative .lock-mark and a visually hidden ", <locked>" text so the accessible
 *  name says it is locked (7.8). A click sends one { type: 'go', exitId } through apply (7.7). No announce (7.9). */
function renderExits(): void;
```

`run(events)` sets `known = knownExitsStep(known, world.id, s.nodeId, events)` and then calls `renderExits()`;
`beginGame()` and `restart()` reset `known` for the new state; `renderTexts()` calls `renderExits()` so labels follow a
locale change. A button is `<button type="button" class="key exit">` with child spans `.exit-label`, and when locked
`.lock-mark` (`aria-hidden="true"`) and `.vh` (`, locked` or `, bajo llave`). It stays operable when locked, so the
player can try the exit and hear the lock prompt (7.8).

**CSS.**

```css
.compass { display: grid; gap: .5rem; min-height: calc(3 * 44px + 1rem);
  grid-template-columns: repeat(3, minmax(0, 1fr)); grid-template-areas: ". ahead ." "left you right" ". behind ."; }
.exit-cell { display: flex; flex-direction: column; gap: .4rem; }
.exit-cell[data-dir="ahead"] { grid-area: ahead; } .exit-cell[data-dir="left"] { grid-area: left; }
.exit-cell[data-dir="right"] { grid-area: right; } .exit-cell[data-dir="behind"] { grid-area: behind; }
.compass::after { content: ""; grid-area: you; place-self: center; width: .9rem; height: .9rem; border-radius: 50%;
  background: var(--amber); box-shadow: 0 0 .5rem #e8a33d80; }
```

The centre dot marks the player and is generated content with no text. `.lock-mark` draws a small amber padlock from a
box and a `::before` shackle (borders only). The compass keeps its height when empty, so the Option_List and caption
below do not jump when exits appear. Cells read in DOM order (ahead; left, right; behind), matching the grid rows, so
the Tab order matches the picture (7.9, 15.3). No transition or animation (7.11).

**Requirements.** 7.1 to 7.11; 2.4, 2.10 (pure tests).

**Tests.** Unit: `exitDirection` table for all 16 heading and facing pairs; the Maze start example above; the Tower
lobby `front_door` shows a Lock_Mark and the accessible name "…, locked" until `keypad` is in `unlocked`;
`knownExitsStep` keeps the set on `set_scene` to the same node and empties it on a different node. Properties:
Known_Exit model check and the button view model (Correctness Properties 1 to 3). E2E: in the Maze, no Exit_Button
exists before the first exit announcement; clicking one sends the player through as `go` does.

**Ships in** group 2.

### Visited_Map (Requirement 8)

**Parts.** `<svg id="visited-map" class="visited-map" viewBox="0 0 100 100" aria-hidden="true">`, first in the deck.
`main.ts` rebuilds its children after each step from `projectMap()`.

**Projection (pure, `src/player/map.ts`).**

- Mode: `mapMode(world.id)` is `'stacked'` for the Tower and `'plan'` for every other Station (8.5).
- Raw coordinates in metres. Plan: `u = x`, `v = z`, a top-down plan with forward (−z) up. Stacked: `v = −y`, so a
  higher floor is higher on the map, and `u = x − 0.5 × z`, which spreads the rooms of one floor sideways (on the Tower,
  the lobby at `z = −6` and the front door ending at `z = −14` no longer overlap). The vertical position depends on
  `y` only, so floors never cross.
- Scale: bounds from the visited nodes only (D7). One scale for both axes, `span = max(du, dv, 6 m)`, centred, with a
  12 % margin, into the unit square (`+y` down). A single visited node sits in the centre.
- Output: one point per distinct visited id that is a node of this world (duplicates and unknown ids are ignored),
  `current` on the current node, the facing marker at the current point with `deg = facingDeg` (0 up, clockwise, the
  same compass convention as the radar), and in stacked mode the screen `y` of each visited floor
  (`round(y / 3) × 3`, one floor is 3 m) for faint floor lines.

**Script.**

```ts
/** Rebuilds the Visited_Map from projectMap(world, s.visited, s.nodeId, s.facingDeg): floor lines, one circle per
 *  point (current larger, with a ring), the facing arrow as a path with a transform attribute. Children are created
 *  with the namespace of #visited-map; geometry goes in attributes (cx, cy, r, x1, y1, x2, y2, transform). */
function renderMap(): void;
```

Called where `syncRadar()` is called after a non-tick step, and in `beginGame()` (Station switch, first start) and
`restart()`. A tick changes neither `visited`, `nodeId` nor `facingDeg`, so it needs no redraw. A Station switch draws
only the new world's state, whose `visited` holds only that world's nodes (8.8).

**CSS.** `.visited-map { width: min(100%, 10rem); aspect-ratio: 1; justify-self: center; border-radius: .75rem;
border: 1px solid var(--brass-dark); background: radial-gradient(#1a120b, #0d0906); }`, `.map-floor { stroke:
var(--line); stroke-width: .6; }`, `.map-node { fill: #8a6a42; }`, `.map-current { fill: var(--amber); }`,
`.map-ring { fill: none; stroke: var(--amber); stroke-width: .8; }`, `.map-facing { fill: var(--amber); }`. No text.

**Accessibility and motion.** The map is `aria-hidden`, holds no focusable element, and only redraws what the Engine's
`announce` and the scene audio already said (8.6). It has no transition or animation (8.7). It changes once per player
step and never repeats a change by itself; its largest moving part, the facing arrow, covers well under 1 % of the
screen.

**Requirements.** 8.1 to 8.8; 2.7, 2.10.

**Tests.** Unit: the Tower after visiting `f6_landing`, `f5_landing`, `f4_landing` puts floor 6 above floor 5 above
floor 4; a Maze plan with `m_entrance` and `m_hall` puts the hall above the entrance; one visited node lands at the
centre. Properties: visited-only output and floor order (Correctness Properties 5 and 6). Hygiene: `#visited-map` is
`aria-hidden="true"` and holds no focusable element.

**Ships in** group 4.

### Radar and Phosphor_Screen (Requirement 9; baselines B7, B13)

> **Superseded in part by "First_Person_View (Requirement 19)" below (D11).** Only the `.phosphor` element and its CSS
> rule in "Phosphor_Screen (9.1) and the scope" still apply, and they are built by task 24.11. These parts are
> superseded and are not built: "Geometry and `PAD` (D3)", "What the painter draws", "Trail (D8)" (replaced by the
> Listener_Space Trail), "Frame loop and Reduced_Motion" (replaced by the new frame loop) and the `#surface` round-scope
> rule (`#surface` keeps its current box). The text below is kept for the record.

**Parts.** The painter in `src/player/visualizer.ts` draws the scope (Range_Rings, Degree_Ticks, Listener_Head), the
Trail and the marks on `canvas.radar`. `#surface` becomes a round scope inside the grille, and a new
`<div class="phosphor" aria-hidden="true">` after the canvas lays the Phosphor_Screen over it. `src/engine/radar.ts`
does not change.

**Geometry and `PAD` (D3).** `radarGeometry(width, height)` returns the centre `(cx, cy)`, the rim radius
`R = H × (1 − PAD)` with `H = min(width, height) / 2`, the dot radius `dot = max(1, R × DOT_SCALE)` and the glow radius
`glow = dot × GLOW_SCALE`, or `null` when `R` is not a positive finite number. With today's `DOT_SCALE = 0.035` and
`GLOW_SCALE = 3`, a mark on the rim reaches `R + glow = R × 1.105` from the centre (once `R × DOT_SCALE ≥ 1`).

| `PAD` | Rim radius | Rim mark with glow reaches | Result |
|---|---|---|---|
| 0.08 (today) | 0.92 H | 1.0166 H (the glow passes the ring by 0.0966 H) | clipped by 1.66 % of H |
| 0.0950 | 0.905 H | 1.0000 H | touches the edge |
| **0.12** | 0.88 H | 0.9724 H | 2.76 % of H free |

At the smallest scope the layout allows (about 300 CSS px at 390 px width, so `H ≥ 150` device px) the free margin is
at least 4 px, more than the 0.5 px half-stroke of the rim ring and a pixel of anti-aliasing. With the 1 px minimum dot,
the fit holds for any `H` of 30 device px or more. Degree_Ticks are drawn inward from the rim, and the Trail stays inside
the unit disc with a smaller dot and no glow, so neither needs more room (9.5).

**What the painter draws.** `paintRadar(g, width, height, marks, trail = [])`, in this order, with `globalAlpha` reset
to 1 at the end:

1. `clearRect` of the whole canvas.
2. Range_Rings: three circles at `R/3`, `2R/3` and `R` (4, 8 and 12 m, since `MAX_DISTANCE_M = 12`), `RING_COLOUR`,
   alpha 0.6 for the rim and 0.35 for the inner two, line width 1 device px.
3. Degree_Ticks: twelve ticks every 30 degrees from the rim inward, `0.07 R` long at 0, 90, 180 and 270 degrees and
   `0.035 R` otherwise, `RING_COLOUR` at alpha 0.5.
4. Listener_Head: a small chevron at the centre pointing up, the way the player faces (the radar is drawn in listener
   space), `0.06 R` tall, `MARK_COLOUR` at alpha 0.7.
5. Trail: one dot of radius `dot × TRAIL_DOT` per Trail point at `trailAlpha(point)`, `MARK_COLOUR`, no glow.
6. Marks: as today, the glow at `alpha × GLOW_SHARE`, then the dot at `alpha`. Position and brightness still come from
   `blipMarks`: angle from `azimuthDeg` (0 top, +90 right, −90 left, 180 bottom), radius non-decreasing in `distance`,
   brightness non-decreasing in `gain` (9.4, unchanged and already covered by haunted-radio-ui Property 14).

Every scope alpha is a constant, so the scope never changes brightness. `RadarContext` gains `moveTo`, `lineTo` and
`closePath` for the ticks and the chevron; a real `CanvasRenderingContext2D` still satisfies it. An empty mark list
draws the scope and nothing else, with no error (9.10).

**Trail (D8).** Pure functions in `visualizer.ts`:

- `trailStep(prev, marks, moving, dtMs)` ages every point by `dtMs` (negative or non-finite counts as 0), drops points
  aged `TRAIL_MS` (700 ms) or more, and adds a point at the current position of each mark whose id is in `moving` and
  whose newest point is at least `TRAIL_SPACING_MS` (80 ms) old or missing. A new point stores
  `alpha0 = clamp01(mark.alpha) × TRAIL_SHARE` (0.45).
- `trailAlpha(p) = p.alpha0 × (1 − p.ageMs / TRAIL_MS)`, clamped to [0, 1].
- `stillTrail(samples, moving)` builds the still tail for Reduced_Motion: `samples[k]` are the marks at
  `(k + 1) × TRAIL_SPACING_MS` before the snapshot, giving points of age `(k + 1) × 80 ms` for the ids in `moving`.
- `movingIds(blips)` is the set of ids whose `moving` is true.

A Trail point never moves and its alpha only falls. It is born where the brighter mark dot was a moment before, and it
is smaller than that dot, so a pixel on the path only gets darker after the mark passes. The Maze bells orbit once every
8 s, so a pixel on their path is passed once every 8 s. The Trail therefore cannot repeat a luminance change (9.3,
9.8).

**Frame loop and Reduced_Motion (`main.ts`).** `drawRadar(dtMs, still)` keeps one `soundRadar` call per frame (9.6):

```ts
const t = ctx.currentTime;
const blips = soundRadar(world, s, t); // the one call of this frame (9.6)
marks = fadeMarks(marks, blipMarks(blips), dtMs, still);
const moving = movingIds(blips);
trail = still
  ? stillTrail(Array.from({ length: STILL_TRAIL_SAMPLES }, (_, k) =>
      blipMarks(soundRadar(world, s, t - ((k + 1) * TRAIL_SPACING_MS) / 1000))), moving) // per snapshot only (9.7)
  : trailStep(trail, marks, moving, dtMs);
paintRadar(gfx.g, gfx.canvas.width, gfx.canvas.height, marks, trail);
```

With motion on, the existing animation-frame loop runs, and `fadeMarks` limits each mark's change to `dtMs / 400 ms`
(9.6). With Reduced_Motion on, the loop stays stopped and `syncRadar()` paints one still snapshot after each non-tick
step, after a Station change, after a restart and when the Credits_Screen closes. The eight extra samples
(`STILL_TRAIL_SAMPLES = 8`, spanning 640 ms) are taken only at that snapshot, never per frame (9.7, resolving
haunted-radio-ui Open Question 7 as a snapshot). `clearRadar()` and a `fresh` sync also empty `trail`.

**Phosphor_Screen (9.1) and the scope.**

```css
#surface { position: relative; width: min(100%, 28rem, 70vh); aspect-ratio: 1; margin-inline: auto; border-radius: 50%;
  background: radial-gradient(circle, #1c1006, #070402 70%); overflow: hidden; touch-action: none; user-select: none;
  -webkit-user-select: none; box-shadow: inset 0 0 2rem #000, 0 0 0 .4rem var(--bakelite-0), 0 0 0 .55rem var(--brass-dark); }
.phosphor { position: absolute; inset: 0; border-radius: inherit; pointer-events: none;
  background: linear-gradient(150deg, rgba(255, 220, 160, .07), transparent 40%),          /* glass tint */
              radial-gradient(circle, transparent 58%, rgba(0, 0, 0, .7) 100%),           /* vignette */
              repeating-linear-gradient(0deg, rgba(0, 0, 0, .22) 0 1px, transparent 1px 3px); /* scanlines */ }
```

The scanlines do not roll; nothing on the Phosphor_Screen moves. The old `height: 46vh; min-height: 220px` goes; the
`70vh` term keeps the scope inside a 450 px tall viewport at 200 % zoom. `#surface` keeps the `background` shorthand
that the contrast block reads, its `role`, `tabindex`, `aria-describedby` and gesture handlers, and its focus ring,
which follows the round border. The canvas keeps `aria-hidden="true"`, `tabindex="-1"` and `pointer-events: none`
(9.9).

**Requirements.** 9.1 to 9.10; 2.7, 2.10.

**Tests (superseded by D11, not written).** Unit: `radarGeometry` examples and `null` for a zero-size canvas; `paintRadar` on a fake context draws three
rings, twelve ticks and one head for an empty list, then trail dots and marks; `trailStep` adds, ages and drops points;
`stillTrail` ages. The `paintRadar` examples of haunted-radio-ui task 7.2 in `test/player-units.test.ts` change
accordingly (an empty list now draws the scope, not only one ring). Properties: geometry fits (Property 7), Trail fades
once (Property 8), painter brightness is bounded (Property 9). Existing haunted-radio-ui Property 15 (`fadeMarks`) stays.

**Ships in** group 3.

### First_Person_View (Requirement 19; D11, D12)

**Parts.** The painter `paintView` in `src/player/visualizer.ts` draws the First_Person_View on the existing
`canvas.radar` inside `#surface`. A `<div class="phosphor" aria-hidden="true">` after the canvas lays the
Phosphor_Screen over it. `src/engine/` and `story/` do not change. The view reads only `soundRadar(world, s, t)`, the
exits of `world.nodes[s.nodeId]`, the Known_Exit set `known` of task 8.6, `s.facingDeg` and `s.nodeId` (19.18).

**Listener_Space and the camera.** `soundRadar` reports each Blip as `azimuthDeg` (0 ahead, +90 right, 180 behind),
`elevationDeg` and `distance`, computed from `toListenerSpace` with +x right, +y up and −z ahead. `blipToListenerPoint`
inverts those formulas: with `h = distance × cos(el)`, the point is `x = h × sin(az)`, `y = distance × sin(el)`,
`z = −h × cos(az)`. The camera sits at the player's ear (y = 0) and looks along −z. The floor is the plane
`y = −EYE_HEIGHT_M` (1.6 m).

**View_Projection.** `projectPoint(p, view)` first rotates the point by `view.yawOffsetDeg`, the Shown_Facing minus
`facingDeg` (positive when the shown view is turned right of the true facing):

```
d  = yawOffsetDeg × π / 180
x' = x cos d + z sin d
z' = −x sin d + z cos d
depth = −z'                         // metres in front of the camera
if depth < NEAR_M (0.1) or any value is not finite → null
f  = (width / 2) / tan(FOV_DEG / 2) // FOV_DEG = 110 (D13), so f ≈ 0.35 × width
sx = width / 2 + f × x' / depth + view.swayX
sy = height × HORIZON (0.52, D13) − f × y / depth + view.swayY
size = f / depth                    // pixels per metre at that depth
```

So a point straight ahead lands on the centre line, a point to the left (x < 0) lands left of centre, a point to the
right lands right of it, and `size` falls as `depth` grows. A point behind the player, or closer than 0.1 m, returns
`null` and is not drawn (19.10). A Blip above the player has a positive `y` and lands above the Horizon_Line level of
its direction, which resolves Open Question 5 (19.8).

**Floor_Grid and Horizon_Line (19.3, 19.4; D13, D14).** Lines on the floor plane every `GRID_M` (1 m), the same in
every direction (D14): cross lines at `z = k × GRID_M + gridShiftM` for k = −12 to 12, and long lines at
`x = −12 … 12` m from z = −12 to 12 m (`GRID_HALF_M = 12`), all cut into 1 m segments. A 90 degree rotation maps this
grid onto itself, so the first frame of a Pan shows the same grid as the frame before it. Each segment is projected at
its ends; a segment with an end behind the player or closer than `NEAR_M` is skipped. It is stroked in `MARK_COLOUR`,
1.25 CSS px wide times `lineScale` (D13), with `alpha = GRID_ALPHA (0.75) × (1 − depth / GRID_FAR_M)` at the mean depth
of its ends, where `GRID_FAR_M = MAX_DISTANCE_M` (12 m). The alpha never rises with depth, so the grid fades into the
dark. The Horizon_Line runs across the full width at `height × HORIZON + swayY`, in `MARK_COLOUR` at alpha 0.6 (D13).

**Doorway_Frames and the Behind_Arrow (19.5 to 19.7, D12).** `doorways(node, known, facingDeg)` returns one model per
Known_Exit id that is an exit of `node`, only while `known.nodeId === node.id`, with
`dir = exitDirection(exit.headingDeg, facingDeg)` from `src/player/exits.ts`. Models are sorted by direction (ahead,
left, right, behind), then by Known_Exit order, and each carries `slot` (its index among exits of the same direction)
and `of` (their count). `doorwayQuad(model)` gives the four Listener_Space corners of the frame:

| `dir` | Plane | Corners (metres) for `slot` i of n |
|---|---|---|
| ahead | `z = −DOOR_AHEAD_M` (5) | centre `x = (i − (n − 1) / 2) × 1.6`, width 1.2, from the floor to `y = 0.5` |
| left | `x = −WALL_M` (1.8) | from `z = −(2.4 + 1.6 i)` to `z = −(3.6 + 1.6 i)`, from the floor to `y = 0.5` |
| right | `x = +WALL_M` | as left, mirrored |
| behind | none | no quad; the painter draws one Behind_Arrow for all behind exits |

The painter projects the four corners and strokes the frame in `MARK_COLOUR` at `DOOR_ALPHA` (0.8) × `placeAlpha`, with
a faint inner glow line at a quarter of that alpha. If any corner returns `null` (only possible during a Pan), that
frame is skipped for that frame. When at least one model has `dir` behind, the painter draws one chevron pointing down
at the bottom centre, `0.04 × min(w, h)` tall, at alpha 0.35 × `placeAlpha` (19.6). The doorway look does not show a
lock (requirements "Resolved during analysis" item 17). Doorways are fixed to the room, so a Pan moves them across the
view.

**Doorways during a Pan (19.12, 19.15; D14).** The doorway models of the new facing use other planes than those of the
old facing (a right-wall frame becomes an ahead frame), so swapping the set at the first frame would make frames vanish
or jump. `paintView` therefore takes, besides `doorways` (the new set, drawn at `doorFade`), an optional `oldDoorways`:
the set built for the true facing before the turn, drawn with its own yaw offset (Shown_Facing minus that old facing)
at `fade`. `panDoorFade(elapsedMs)` gives both shares:

```
half     = PAN_MS / 2                                 // 200 ms
newAlpha = ease(clamp01((elapsedMs − half) / half))   // 0 for the first half, then up to 1 at PAN_MS
oldAlpha = 1 − newAlpha
```

Both are in [0, 1], sum to 1, and are monotone in elapsed time: each set makes one one-way fade per Pan, with no
repeat. A negative elapsed gives (1, 0) and a non-finite one the rest state (0, 1). The frame alpha of each set is
`DOOR_ALPHA × placeAlpha × share`. The Behind_Arrow takes `ARROW_ALPHA × placeAlpha × min(1, s)`, where `s` sums the
shares of the sets that have a behind exit, so it stays steady when both sets have one. `main.ts` keeps the old set in
`panOld` (node id, true facing, doorway models from the Known_Exit set before the step). On a turn that starts during a
Pan, the old set stays the previous old set while that one still dominates (`oldAlpha > newAlpha`), and otherwise
becomes the set at the previous true facing. A walk in the same step, or a node change, drops the old set; the
Walk_Motion fade then brings in the new set. Under Reduced_Motion there is no Pan, so `oldDoorways` is never passed and
the snapshot shows the new set at once (19.16).

**Sound_Lights (19.8, 19.9).** For each Blip, `blipToListenerPoint` then `projectPoint`. A light is drawn as a glow
(radius `3 × r`, alpha `a × GLOW_SHARE`) and a core (radius `r`, alpha `a`), the same tube look as the old marks, with:

- `r = lightRadius(size, w, h) = min(LIGHT_MAX × min(w, h), max(1.5, LIGHT_RADIUS_M × size))`, with
  `LIGHT_RADIUS_M = 0.15` and `LIGHT_MAX = 0.08`. It does not increase with depth, and in a fixed direction depth grows
  with distance.
- `a = lightAlpha(gain, distance) × fade × flicker × placeAlpha`. `lightAlpha = (MIN_ALPHA + ALPHA_SPAN × clamp01(gain))
  × (1 − 0.6 × clamp01(distance / MAX_DISTANCE_M))`: non-decreasing in gain, non-increasing in distance. `fade` comes
  from `fadeLights`, which reuses `fadeMarks` for each light's alpha (at most `dtMs / FADE_MS` per frame, new lights
  start at 0, vanished lights fade out at their last point), so haunted-radio-ui Property 15 still covers the fade.

**Trail (19.11, D8 adapted).** The Trail functions keep the D8 rules with Listener_Space points: `trailStep(prev,
lights, moving, dtMs)` ages points, drops those at `TRAIL_MS` (700 ms) or older, and adds a point at a moving light's
current Listener_Space position when its newest point is at least `TRAIL_SPACING_MS` (80 ms) old or missing, with
`alpha0 = clamp01(light.alpha) × TRAIL_SHARE` (0.45). `trailAlpha(p) = p.alpha0 × (1 − p.ageMs / TRAIL_MS)`.
`stillTrail(samples, moving)` builds the Reduced_Motion tail and `movingIds(blips)` picks the moving ids. The painter
projects each point and draws a dot of radius `TRAIL_DOT × r` with no glow. Points live in Listener_Space, so `main.ts`
empties the Trail on a turn and on a walk (requirements "Resolved during analysis" item 18).

**Motion functions (pure, no clock; time is an argument).**

| Function | Rule | Bound |
|---|---|---|
| `shortestDelta(from, to)` | `((to − from) mod 360 + 540) mod 360 − 180`, with −180 mapped to +180 | in (−180, 180] |
| `panStep(pan, elapsedMs)` | `pan.fromDeg + shortestDelta(pan.fromDeg, pan.toDeg) × ease(clamp01(elapsedMs / PAN_MS))`, `ease(t) = 3t² − 2t³`, `PAN_MS = 400` | stays on the short arc; monotone; equals `toDeg` from 400 ms on |
| `walkStep(walk, elapsedMs)` | `t = clamp01(walk.startT + elapsedMs / WALK_MS)`, `WALK_MS = 600`; `gridShiftM = ease(t) × GRID_M`; `placeAlpha = ease(t)` | both in [0, 1 m] and [0, 1], non-decreasing; at t = 1 the grid is back on its cell, so no jump |
| `idleSway(tMs, ampPx)` | `dx = ampPx × sin(2π tMs / SWAY_PERIOD_MS)`, `dy = 0.5 × ampPx × sin(4π tMs / SWAY_PERIOD_MS)`, `SWAY_PERIOD_MS = 6000` | `|dx|, |dy| ≤ ampPx`; slowest cycle 3 s |
| `flicker(id, tMs)` | `1 − FLICKER_DEPTH × (0.5 − 0.5 cos(2π tMs / period(id)))`, `period(id) = 1500 + (hash(id) mod 1500)` ms, `FLICKER_DEPTH = 0.12` | in [0.88, 1]; at most one cycle per 1.5 s |

`ampPx` is 3 CSS px times `devicePixelRatio` (19.14 allows 4). A non-finite time or angle returns the rest value (0
offset, flicker 1, the target angle). A walk that starts during a Walk_Motion passes the current `t` as `startT`, so the
fade does not restart (19.13). A turn during a Pan starts a new Pan from the current Shown_Facing (19.12).

**Why this has no Flash (19.15).** Flicker and sway are smooth sines with periods of 1.5 s or more and 3 s or more. The
Pan and the Walk_Motion are one-way moves per player step that never restart from zero, and the Walk_Motion fade can
start at most once per 600 ms. The doorway cross-fade of a Pan is one monotone fade out of the old set and one into the
new set per turn (D14). Light fades are capped at `dtMs / 400 ms` per frame and Trail points only darken. So no
element's luminance repeats a change more than once per second, below the limit of three.

**Painter.** `paintView(g, width, height, scene)` draws, in this order: `clearRect`; the Floor_Grid; the Horizon_Line;
the Doorway_Frames (the new set at `doorFade`, then any `oldDoorways` set) and the Behind_Arrow; the Trail dots; the Sound_Lights; then resets `globalAlpha` to 1. Every alpha
is a fixed constant times values from the scene, clamped to [0, 1], and the same scene always issues the same calls.
A zero-size canvas, or a scene with no lights and no doorways, draws what is left with no error (19.20). `RadarContext`
gains only `moveTo`, `lineTo` and `closePath`, which a real `CanvasRenderingContext2D` has.

**Frame loop (`main.ts`).** View state kept in `main.ts`: `pan` (from, to, start time), `walk` (start `t`, start time),
`lights` and `trail`. `run(events)` compares the state before and after the step: a new `facingDeg` starts a Pan from
the current Shown_Facing and empties the Trail; a new `nodeId` starts a Walk_Motion and empties the Trail and the
lights. Each frame with motion on:

```ts
const t = ctx.currentTime;
const blips = soundRadar(world, s, t); // the one call of this frame (19.17)
const shown = panStep(pan, nowMs - pan.startMs);
const fade = panDoorFade(nowMs - pan.startMs); // D14: old set rotated with the view, then a one-way cross-fade
const w = walkStep(walk, nowMs - walk.startMs);
lights = fadeLights(lights, targetLights(blips), dtMs, false);
trail = trailStep(trail, lights, movingIds(blips), dtMs);
paintView(gfx.g, cw, ch, buildScene({ shown, w, sway: idleSway(nowMs, amp), flickerAt: nowMs, lights, trail,
  doors: doorways(node, known, s.facingDeg), doorFade: fade.newAlpha,
  oldDoorways: { doorways: panOld.doors, yawOffsetDeg: shortestDelta(panOld.facingDeg, shown), fade: fade.oldAlpha } }));
```

With Reduced_Motion on, the loop stays stopped. `syncRadar()` paints one still snapshot after each non-tick step, after
a Station change, after a restart and when the Credits_Screen closes, with `yawOffsetDeg = 0`, `gridShiftM = 0`,
`placeAlpha = 1`, sway 0, flicker 1, lights at their target alpha, and a still tail from `STILL_TRAIL_SAMPLES` extra
`soundRadar` samples taken at that snapshot only (19.16, D8). A missing canvas, 2D context or `AudioContext` still makes
the draw return false and stops the loop, as today.

**Box and overlay (19.21, 19.22).** `#surface` keeps its current rule in `style.css` (box, height, radius and the
`background: #000` that the contrast block reads); the round scope of the superseded section is not built. The
`.phosphor` overlay is the rule from "Phosphor_Screen (9.1) and the scope": `position: absolute; inset: 0;
border-radius: inherit; pointer-events: none` with the glass tint, vignette and still scanlines. Task 14.2 later adds
`.phosphor::before` and `::after` for the loading and ending looks. The canvas keeps `aria-hidden="true"`,
`tabindex="-1"` and `pointer-events: none` (19.19). The Station_Silhouettes stay behind the Cabinet; the black
`#surface` hides them inside the view (19.23).

**Requirements.** 19.1 to 19.24; 9.1, 9.6 to 9.9; 2.3, 2.5 to 2.7, 2.10.

**Tests.** Properties 8 and 10 to 15 (Correctness Properties). Unit: `doorways` for all 16 heading and facing pairs,
projection examples, motion examples, `panDoorFade` examples, the first frame of a 90 degree turn, and `paintView` on a
recording fake context (Testing Strategy).

**Ships in** group 3. Needs `exitDirection` (task 8.1) and the `known` set in `main.ts` (task 8.6).

### Haunted_Scenery (Requirement 20; D15 to D18)

**Parts.** Requirement 20 turns the empty room of the First_Person_View into a haunted, living one, on the same
`canvas.radar`, with Canvas 2D paths only. It adds the pure module `src/player/props.ts` (the Prop_Table), new pure
functions and constants in `src/player/visualizer.ts` (the Room_Shell, Depth_Fog, the Flashlight_Cone, `fearParams`,
the Film_Grain, Radio_Static, Static_Burst, Camera_Shake and Shadow_Figure helpers, and an extended `paintView`), and
frame-loop changes in `src/player/main.ts` (the Fear_Level, the Scare and Lock_Fail detection, and the Reduced_Motion
gating). It changes no file in `src/engine/` or `story/` (20.20). The view reads the same `soundRadar` Blips it already
reads, plus `body[data-intensity]`'s source, the game state `intensity` (the Fear_Level).

**Room_Shell geometry (20.1; D15).** New constants in `visualizer.ts`:

```
CEIL_M = 2.4        // ceiling height above the floor plane (y = −EYE_HEIGHT_M + CEIL_M = 0.8 m above the ear)
BACK_WALL_M = 5     // = DOOR_AHEAD_M; the back wall sits at z = −BACK_WALL_M
WALL_M = 1.8        // existing; the two side walls at x = ±WALL_M
```

The floor is the Floor_Grid of 19.3 (unchanged geometry). The two side walls are the quads from the floor edge
`y = −EYE_HEIGHT_M` up to the ceiling `y = −EYE_HEIGHT_M + CEIL_M` at `x = ±WALL_M`, from `z = 0` to `z = −BACK_WALL_M`,
drawn as vertical and horizontal lines cut into 1 m cells like the floor. The ceiling is the mirror of the floor grid
at the ceiling height, drawn fainter. The back wall is the quad at `z = −BACK_WALL_M` between the two side walls and
the floor and ceiling. A Doorway_Opening is drawn by skipping the wall lines that fall inside a Doorway_Frame's screen
rectangle and stroking the frame edges of 19.5, so the opening reads as a hole; an ahead opening cuts the back wall, a
left or right opening cuts the matching side wall. Every wall and ceiling segment is projected end to end with
`projectPoint`; a segment with an end behind the player or closer than `NEAR_M` is skipped.

**Depth_Fog (20.2; D15).** `fog(depth, level)` returns `clamp01((1 − depth / GRID_FAR_M) ** fogPow(level))`, where
`fogPow(level)` comes from `fearParams` (1.4, 1.8, 2.4 at levels 1, 2, 3): a higher power darkens the far room faster,
so a higher Fear_Level means more fog. Every drawn alpha (Room_Shell lines, Props, Doorway_Openings, Sound_Lights) is
multiplied by `fog(meanDepth, level)`. Because `fog` never rises with depth, nothing far is brighter than something
near (20.2, 19.9).

**Flashlight_Cone (20.7).** The cone is centred on the view centre (`width / 2 + swayX`, `height × HORIZON + swayY`),
so it sways with the Idle_Sway and pans with the Pan (the centre moves with `swayX`/`swayY`, and the whole room is drawn
at the Shown_Facing, so a Pan sweeps the lit part across the room). `coneFactor(sx, sy, view)` returns a multiplier in
`[CONE_AMBIENT, 1]` that falls with the screen angle from the cone axis: inside the half-angle `CONE_DEG / 2`
(`CONE_DEG = 70`) it is near 1, outside it falls to the floor `CONE_AMBIENT` (0.08), so the edges stay readable (20.7).
Each element's alpha is multiplied by `coneFactor` of its screen position. The cone is a brightness mask only; it draws
no hard circle.

**Prop_Table (20.3, 20.4; D16).** `src/player/props.ts` maps a `soundRef` to a Prop_Kind. The full table, re-grepped
from `story/*.json`:

| `soundRef` | Prop_Kind | What is drawn | Animation (motion on) | Reduced_Motion form | Story |
|---|---|---|---|---|---|
| `sfx/drip` | `drip` | a thin vertical line with a drop that falls and an expanding ripple ring on the floor | the drop falls and the ripple grows on a loop ≥ 1 s | one still drop and ring | tower |
| `sfx/tv_murmur` | `tv` | a squat screen with a cold glow (wider than tall, rounded outline, inner glow ellipse, short legs; no door frame, no handle; 20.38) | the glow brightness breathes slowly (one cycle ≥ 1.5 s) | a still glow | tower |
| `sfx/elevator_hum` | `elevator` | two half-open sliding doors with a thin bright gap between them | the gap light breathes slowly | a still gap | tower |
| `sfx/chime`, `sfx/chime_loop` | `chime` | a small round call-button / indicator light | a slow pulse (≥ 1.5 s) | a still dot | tower |
| `sfx/speaker_voice` | `speaker` | a small speaker grille of short horizontal lines, lit | a slow brightness breathe | still lines | tower |
| `sfx/voice_calling` | `voice` | a soft vertical mouth-shaped glow at a door gap | a slow breathe | a still glow | tower |
| `sfx/knock_inside`, `sfx/door_slam_far`, `sfx/door_rattle`, `sfx/door_creak`, `sfx/door_ajar_draft` | `door` | a closed door panel (the ajar one drawn slightly open with a draft line) | a faint shiver on the panel edge (bounded, ≥ 1 s) | a still panel | tower |
| `sfx/light_buzz` | `lampBuzz` | a small ceiling lamp shape | the fear flicker only, capped below the Flash limit | a still lamp | tower |
| `sfx/slow_breath`, `sfx/heavy_breath` | `breath` | a low, wide dim haze (no solid object) | the haze swells and shrinks slowly (≥ 1.5 s) | a still haze | tower |
| `amb/stairwell_breath` | `stairs` (structural) | a descending stairwell: receding step lines going down into black, with a faint breath haze | the haze breathes slowly | still steps and haze | tower |
| `sfx/footsteps_stop`, `sfx/footsteps_walk`, `sfx/shuffle_behind` | `footsteps` | a short line of faint footfall marks on the floor | the marks fade in and out in sequence (≥ 1 s) | still marks | tower |
| `amb/rain_street` | `rain` (environment) | thin diagonal rain streaks over the far part of the view | the streaks drift slowly (frame change ≥ 500 ms) | a still streak texture | tower |
| `sfx/music_box`, `sfx/carousel_bells` | `carousel` | a carousel: a ring with a few horse silhouettes under a striped canopy | the horses turn slowly around the ring (orbit ≥ 8 s) | a still carousel | maze |
| `sfx/mirror_whisper` | `mirror` | tall mirror panels with a faint second light inside them | the second light drifts slowly | a still second light | maze |
| `sfx/gate_chain` | `gate` | a gate of vertical bars with a hanging chain loop | the chain sways slightly (≥ 1.5 s) | a still gate | maze |
| `amb/fair_wind` | `wind` (environment) | a slow drifting dark haze across the view | a slow horizontal drift (frame change ≥ 500 ms) | a still haze | maze |
| `sfx/phone_ring`, `sfx/phone_line` | `phone` | a desk phone shape (the ringing one shakes) | the ringing phone shakes in a bounded, decaying wobble; the line one is still | a still phone | booth |
| `sfx/on_air_hum` | `onAir` (Danger_Accent) | the red ON AIR lamp, a boxed bar in the Danger_Accent | a slow brightness breathe, no flash | a still red lamp | booth |
| `sfx/tape_reels` | `tape` | two turning tape reels | the reels turn slowly (≥ 1.5 s per revolution look) | still reels | booth |
| `sfx/heartbeat` | `heartbeat` | a soft round pulsing light | a slow double-pulse (one cycle ≥ 1 s) | a still light | booth |
| `amb/dawn_birds` | `dawn` (environment) | a pale horizontal dawn band low on the back wall | a very slow brighten (one-way, ≥ 2 s) | a still band | booth |
| (any other) | `fallback` | the soft amber Sound_Light of 19.8 | the 19.14 Light_Flicker only | the still Sound_Light | — |

Every Prop is drawn at its source's Listener_Space point (from `blipToListenerPoint` then `projectPoint`), behind the
player is not drawn (20.5), and its alpha passes through Depth_Fog and the Flashlight_Cone. Props that look like exits
(`stairs`, `elevator`, `door`) get no Exit_Button and are not Doorway_Openings, because they come from sound sources,
not exits (requirements "Resolved during analysis" item 23; Open Question 11). Every Prop animation is a smooth cycle
of 1 s or more, or a frame swap no faster than every 500 ms (at most 3 distinct frames, 2 changes, in any closed 1 s
window), so no Prop flashes (20.16). Only `onAir` uses the
Danger_Accent (20.6).

**Amended by D19 ("Props always visible").** A Prop now stands at its Prop_Anchor, not always at its source point, and
a source behind the player or off-screen is drawn as an Edge_Silhouette instead of nothing (20.5 amended, 20.22). The
`structural` flag is true for exactly nine kinds: `carousel`, `phone`, `tv`, `elevator`, `door`, `mirror`, `gate`,
`tape` and `stairs`. Task 25.1 had also set it for `drip`, `chime`, `speaker`, `lampBuzz` and `onAir`; those five
change to `false` (requirements "Resolved during analysis" item 30). The table above is otherwise unchanged. Details in
"Prop placement and visibility" below.

**Fear_Params table (20.8, 20.9; D17).** `fearParams(level)` after `clampLevel`:

| Field | Level 1 | Level 2 | Level 3 | Bound / meaning |
|---|---|---|---|---|
| `fogPow` | 1.4 | 1.8 | 2.4 | fog power; higher = more fog |
| `flickerDepth` | 0.0 | 0.08 | 0.16 | fraction a lit element dims at the flicker trough |
| `flickerHz` | 0 | 1 | 2 | flicker cycles per second; ≤ 2 < 3 (Flash margin) |
| `grainStrength` | 0.04 | 0.09 | 0.16 | Film_Grain alpha, in [0, 0.2] |
| `staticStrength` | 0.03 | 0.07 | 0.12 | Radio_Static alpha, in [0, 0.2] |
| `swayPeriodMs` | 6000 | 7000 | 8000 | Idle_Sway period; non-decreasing (slower breathing) |
| `shadowChance` | 0 | 0 | 0.14 | share of eligible states that show the Shadow_Figure |

Every field is bounded and monotone in the level (no field falls as the level rises, and `swayPeriodMs` does not fall,
a slower breathing). A non-integer, out-of-range or non-finite level is clamped to 1..3 by `clampLevel` (20.10). The
record is frozen. The fear flicker is `fearDim(fp, tMs) = 1 − flickerDepth × (0.5 − 0.5·cos(2π·flickerHz·t))`, which
`main.ts` applies to the drawn light alphas on motion frames only; `paintView` does not read the two flicker fields.

**Film_Grain and Radio_Static (20.16; D18).** `filmGrain(frameIndex, strength)` and `radioStatic(strength)` draw a
speckle wash and a flat noise tint at the given alpha. The grain frame index advances at most once per
`GRAIN_FRAME_MS` (500 ms), so `grainFrame` takes at most 3 distinct values in any closed 1 s window and the grain
changes at most 2 times a second, below the 3-per-second Flash limit (20.16). Radio_Static is a steady tint whose strength changes only with the Fear_Level and the Static_Burst, never
per frame. Both are drawn over the whole view, through the Flashlight_Cone so the lit centre stays legible.

**Static_Burst and Camera_Shake (20.13 to 20.15; D18).** `staticBurst(elapsedMs)` returns an extra static strength in
[0, 1] that rises to a peak at `BURST_MS / 2` and falls back to 0 at `BURST_MS` (300 ms), one rise-and-fall, 0 before 0
and after `BURST_MS` and for a non-finite input. `main.ts` starts a burst only when the last burst was at least
`BURST_COOLDOWN_MS` (1000 ms) ago, so repeated Lock_Fails cannot flash (20.14): at most one rise-and-fall per second is
two luminance direction changes per second, below the limit. `cameraShake(elapsedMs, amp)` returns `{ dx, dy }` with
`|dx|, |dy| ≤ amp` (amp ≤ `SHAKE_PX` = 6 CSS px) that decays to 0 by `SHAKE_MS` (300 ms); it is a bounded one-shot
added to the view sway. The burst tint uses the Danger_Accent (20.6).

**Shadow_Figure (20.11, 20.12; D18).** `shadowFigure(nodeId, visitedCount, facingDeg, level, motionOn)` returns a
placement `{ side: 'left' | 'right'; xFrac: number }` or `null`. It is `null` unless `level === 3` and `motionOn`.
Otherwise it hashes the three state values with FNV-1a and shows the figure when `hash mod 7 === 0` (about 14 %,
`shadowChance`), on the side the hash picks, at the edge of the Flashlight_Cone, never over a Doorway_Opening (if the
chosen edge holds an opening, the figure is suppressed for that state). Because it depends only on `nodeId`,
`visitedCount` and `facingDeg`, it stays put within a node and facing and disappears the moment either changes (20.11).
The painter draws a plain dark silhouette (head and shoulders), with a thin Danger_Accent rim, no gore and no real
person (20.12). A unit-test helper `shadowStates(world)` enumerates the `(nodeId, facingDeg)` pairs that show the
figure, so checkpoint 26 can set the knob to 3 and reach one reproducibly.

**Painter draw order (`paintView`).** `paintView` is extended to take the Fear_Params and the extra scene fields and
draws, in this order: `clearRect`; the Room_Shell back wall, side walls, ceiling and floor (with the Doorway_Openings
cut); the Doorway_Opening frames and the Behind_Arrow; the Props (far to near); the Trail dots; the Sound_Lights;
then, over the whole view, the Radio_Static (steady plus any Static_Burst), the Film_Grain, and the Shadow_Figure at
the cone edge; then resets `globalAlpha` to 1. Every alpha is a fixed constant times scene values times Depth_Fog
times the Flashlight_Cone factor, clamped to [0, 1]; the same scene and Fear_Params always issue the same calls. The
Flashlight_Cone is applied as a per-element alpha factor, not a separate layer.

**Frame loop changes (`main.ts`).** The view state gains `burstStartMs`, `burstLastMs`, `shakeStartMs` and the current
`level` (read from `s.intensity`). `run(events)` computes, from `s.events` only: `isLockFail` (an event is `play_cue`
with `cue` `locked` or `gesture_fail`) and `isScare` (a `bulletin` event, or a `set_scene` to a node of `intensity` 3,
or to a node of higher `intensity` than the node before the step, compared with the `viewNodeId` the view held). When
either is true and Reduced_Motion is off and `now − burstLastMs ≥ BURST_COOLDOWN_MS`, it sets `burstStartMs = now`,
`burstLastMs = now` and `shakeStartMs = now`. Each frame with motion on reads `fp = fearParams(s.intensity)`, uses
`fp.swayPeriodMs` for the Idle_Sway, `fearDim(fp, now)` (from `fp.flickerDepth`/`fp.flickerHz`) for the fear flicker
on the drawn light alphas, `fp.fogPow` for the fog,
`fp.grainStrength`/`fp.staticStrength` for the grain and static (plus `staticBurst(now − burstStartMs)`),
`cameraShake(now − shakeStartMs, SHAKE_PX × dpr)` added to the sway, and `shadowFigure(s.nodeId, s.visited.length,
s.facingDeg, s.intensity, true)`. It still makes one `soundRadar` call per frame and reuses its Blips for the Props and
the Sound_Lights (20.20, 19.17). Under Reduced_Motion, `syncRadar` paints the still snapshot with a still fog and a
still grain frame, no sway, no flicker, no burst, no shake and no figure (20.17).

**Error Handling (added rows).**

| Situation | Handling | Requirement |
|---|---|---|
| A `soundRef` not in the Prop_Table | `propFor` returns the `fallback` kind, so the source draws the 19.8 Sound_Light; never throws | 20.4 |
| A non-finite or out-of-range Fear_Level | `fearParams` clamps it with `clampLevel` (NaN → 1) before reading the table | 20.10 |
| A non-finite elapsed time to `staticBurst`, `cameraShake` or a Prop animation | the function returns its rest value (0 burst, 0 shake, the still Prop); never throws | 20.13 to 20.16 |
| A Prop or Room_Shell corner that does not project (behind or too close) | that segment or Prop is skipped for the frame, as the Floor_Grid and Doorway_Frames already are | 20.1, 20.5 |
| A chosen Shadow_Figure edge that holds a Doorway_Opening | the figure is suppressed for that state, so it never stands in a doorway | 20.11 |

**Box and overlay.** Unchanged from the First_Person_View: `#surface` keeps its current box, and the `.phosphor`
overlay of task 24.11 still lays the glass look over the view (20.19, 19.21, 19.22).

**Requirements.** 20.1 to 20.21; 19.1 to 19.3, 19.5, 19.8 to 19.10, 19.14, 19.16 to 19.19, 19.21; 9.6; 2.3, 2.5 to
2.7, 2.10.

**Tests.** Properties 16 to 20 (Correctness Properties). Unit: the Prop_Table coverage over every `soundRef` in
`story/*.json`, `propFor` examples, `fearParams` examples, `staticBurst`, `cameraShake`, `shadowFigure` and
`shadowStates` examples, and `paintView` with the Room_Shell and the fear fields on the recording fake context
(Testing Strategy).

**Ships in** group 5 (Requirement 20), with checkpoint 26. Needs the First_Person_View of task 24.

#### Prop placement and visibility (Requirement 20.22 to 20.35; D19)

**Why.** At checkpoint 26 the four nodes below showed no Prop in their starting view. The points are the
`soundRadar` Listener_Space points at the Arrival_Facing (0 in each case: the Tower and the Booth start at facing 0,
and the forward exits into `f3_landing` and `m_carousel` have heading 0). Every source of these nodes is listed.

| Node | Source (Prop_Kind) | Listener_Space point (m) | Before D19 | After D19 |
|---|---|---|---|---|
| `f6_landing` | `drip` (`drip`) | (−3, 1, 0) | depth 0, not drawn | Edge_Silhouette, left |
| `f6_landing` | `tv` (`tv`) | (3, 0, 0) | depth 0, not drawn | floor anchor (3, −1.6, 0), Edge_Silhouette, right, alpha ≥ 0.35 |
| `f6_landing` | `stairwell` (`stairs`) | (0, −3, −2) | below the canvas bottom | floor anchor (0, −1.6, −2), `below`, steps going down, shifted up into view |
| `f3_landing` | `buzz` (`lampBuzz`) | (0.5, 2.2, −0.5) | above the canvas top | source point, on screen at about 0.85 × width, shifted down to the top edge |
| `f3_landing` | `slam` (`door`) | (0, 3, 2) | behind, not drawn | floor anchor (0, −1.6, 2), straight behind (absolute x below `EDGE_BEHIND_EPS_M`), no Edge_Silhouette |
| `m_carousel` | `bells` (`carousel`) | orbit of radius 2.5 m around (0, 1.2, 0) | circles the player, mostly not drawn | one carousel, floor anchor 4 m ahead along the Arrival_Facing |
| `m_carousel` | `waltz` (`carousel`) | (0, 1, 0) | depth 0, not drawn | Self_Source, shares that one carousel |
| `b_lobby` | `ring` (`phone`) | (3, 1, 0) | depth 0, not drawn | floor anchor (3, −1.6, 0), Edge_Silhouette, right, alpha ≥ 0.35 |
| `b_lobby` | `onair` (`onAir`) | (0, 2.2, −12) | on screen, alpha about 0.04 | on screen, fog depth 8 m, alpha ≥ 0.35 |

**Step 1: the Prop_Anchor (`propAnchors`, 20.24, 20.29, 20.30, 20.33).** For each light whose id the scene `props` map
names with a drawn Prop_Kind and whose point is finite, the first rule that matches gives the anchor. `h` is the
horizontal distance `hypot(p.x, p.z)`, `F = −EYE_HEIGHT_M` is the floor plane, `f` is `facingDeg` and `a` is the
Arrival_Facing.

1. **Room carousel (20.30, 20.32).** If any carousel-kind light of the frame has `h < SELF_M` (0.5 m), every
   carousel-kind light of the frame gives one anchor together: `(4·sin(a − f), F, −4·cos(a − f))` with
   `CAROUSEL_AHEAD_M` = 4, `rule: 'room'`, the id of the first carousel-kind light in `lights` order and the largest
   alpha among them. The point is a fixed point of the room written in Listener_Space at the true facing, so
   `projectPoint` turns it with the room during a Pan, and it does not depend on time or on the bells' orbit.
2. **Self_Source (20.24).** If `h < SELF_M`, the anchor is `(0, F, −SELF_AHEAD_M)` (1.5 m ahead), `rule: 'self'`,
   `fixedYaw: true`: it is projected at yaw offset 0, so it stays ahead during a Pan. A source at the player's own
   place has no direction, so drawing it ahead adds nothing the audio does not give.
3. **Below the floor (20.33).** If `p.y < F`, the anchor is `(p.x, F, p.z)`, `rule: 'below'`, `below: true`.
4. **Structural_Prop (20.29).** If `kindSpec(kind).structural`, the anchor is `(p.x, F, p.z)`, `rule: 'floor'`.
5. **Any other Prop.** The anchor is the source point `p`, `rule: 'source'`, drawn centred on it as task 25.7 does.

Rules 1 to 4 set `base: true`: the projected anchor is the bottom of the Prop's own box (for a `below` anchor, the
top of the steps). A fallback or unmapped light gets no anchor and stays the 19.8 Sound_Light, which keeps 19.10
(nothing behind the player).

**Step 2: on screen or at the edge (`propPlacements`, 20.22, 20.23, 20.27, 20.28).** For each anchor, with
`d = fixedYaw ? 0 : view.yawOffsetDeg` and the rotated `xr = p.x·cos d + p.z·sin d` (the rotation of
`projectPoint`):

- **On screen** when `projectPoint(p, { ...view, yawOffsetDeg: d })` is not null and its `x` is in `[0, width]`. The
  scale is `k = propScale(kind, below, pr.size, pr.depth, width, height)`. A `base` anchor puts the box bottom at
  `pr.y` (a `below` anchor puts the top of its steps there); a `source` anchor puts the box centre at `pr.y`. Then
  the vertical shift: if the box crosses `0` or `height`, it moves by the smallest amount that puts it inside
  (20.28). The fog depth is `propFogDepth(pr.depth)`.
- **Edge_Silhouette** otherwise. The side is `'left'` when `xr < 0`, else `'right'`. An anchor that does not project
  and has `|xr| < EDGE_BEHIND_EPS_M` (straight behind) gets no placement, except an anchor of rule `room` (the room
  carousel), which keeps its right-edge Edge_Silhouette, so `m_carousel` at facing 180 still shows a Prop. The Prop's own shape (no steps) is drawn at
  `k = min(EDGE_FRAC × height / (up + down), EDGE_W_FRAC × width / (2 × hw))`, so it is 20 % of the canvas height for
  every kind unless that would make it wider than 25 % of the canvas width (a wide shape such as `rain` on a tall
  canvas), with its base at `EDGE_BASE × height` (80 %). Its box hugs the edge at an inset
  of `EDGE_INSET_FRAC × width`; several silhouettes on one side take slots inward by `EDGE_STEP_FRAC × width` each,
  nearest (by `h` of the anchor, then id) at the edge, with slots past `EDGE_MAX_SLOT` sharing the last slot, so every
  box stays inside the canvas. An Edge_Silhouette takes no Idle_Sway and no Camera_Shake (it is fixed to the canvas
  edge) and no Flashlight_Cone factor (requirements "Resolved during analysis" item 36). Its fog depth is
  `propFogDepth(h)`.

**Alpha (20.25, 20.26).** `a0` is the light's shown alpha before fog, as `shown` in `paintView` already computes it
(the faded alpha × Light_Flicker × `placeAlpha`; `main.ts` has already applied the fear flicker). Then
`propShownAlpha(a0, fog(propFogDepth(depth), fogPow), coneF, floored, placeAlpha)` =
`clamp01(max(floored ? PROP_ALPHA_FLOOR × placeAlpha : 0, a0 × fogF × coneF))`, where `coneF` is
`coneFactor(x, y, view)` on screen and 1 at the edge, and `floored` is `kindSpec(kind).structural ||
kindSpec(kind).danger` or the kind is `lampBuzz` (owner-approved in task 25.29: the `f3_landing` buzz source alpha is 0.031). Both `propFogDepth` and the floor keep the alpha non-increasing in depth, so 20.2 still holds.
At `placeAlpha` 1 a Structural_Prop, the ON AIR lamp or the `lampBuzz` Prop is never below 0.35. During a Walk_Motion the floor fades in
with `placeAlpha`, so a floored Prop does not pop in.

**Scale (20.27).** `propBox(kind, below)` gives the Prop's box in metres around its draw centre: half width `hw`,
extent `up` above and `down` below, read from that kind's `drawProp` shape (first values: `door` 0.45/1/1, `tv`
0.59/1/1.08, `elevator` 0.68/1.13/1.05, `carousel` 1/0.95/0.62, `stairs` 0.6/0.2/0.67, `mirror` 0.6/0.9/0.9, `phone`
0.17/0.12/0.08, `tape` 0.43/0.18/0.18, `onAir` 0.42/0.2/0.2; the task measures every kind from its shape). A `below`
box adds the steps under the floor line and the Prop's own box at `BELOW_FOOT_SCALE` (0.5) at their foot. With
`hM = up + down`:

```
minPx = height × min(PROP_MAX_FRAC, PROP_MIN_FRAC × PROP_REF_DEPTH_M / max(depth, NEAR_M))
px    = min(PROP_MAX_FRAC × height, max(hM × size, minPx, PROP_MIN_SCALE_PX × hM))
k     = px / hM
```

At a depth of 3 m or less `minPx ≥ 0.14 × height`, so the box is at least 14 % of the canvas height; it is never
above 60 %; and both terms fall with depth (`size = f / depth`), so a Prop never grows as it moves away.

**Scale note (20.37, 20.38; checkpoint 26c).** The box floor only helps if the drawn shape fills the box.
Checkpoint 26c measured the ON AIR outline at about 6 % and its bar at about 3 % of the view height inside a 10 % box.
`drawProp` case `onAir` therefore draws an outline of `0.84k × 0.4k` and an inner bar of about `0.6k × 0.2k`
(`k = px / hM`), and `propBox('onAir')` is changed to match that outline, so the visible outline is at least
`0.10 × height` at 12 m. `ONAIR_MIN_FRAC` is raised from 0.10 to 0.12 (task 25.34), so the lamp box is at least
`0.12 × height` at every depth. The `tv` shape is a squat screen, so `propBox('tv')` has `hw > up + down`; it no longer
uses the door-height values above (the `tv` first values 0.59/1/1.08 are replaced by the measured squat shape). This replaces
the task 25.7 cap of `PROP_MAX_SCALE × min(width, height)` per metre when `placement` is present (requirements
"Resolved during analysis" item 38). `PROP_MAX_SCALE` stays exported.

**Step 3: drawing (`paintView`).** When the scene carries `placement` and `props`, the Props are drawn from
`propPlacements(propAnchors(...))`: on-screen Props far to near (by fog depth), then the Edge_Silhouettes. A `below`
placement first draws the descending steps (the `stairs` shape) with the top step on the floor line at its base, then,
for a kind that is not `stairs`, the kind's own shape at the foot of the steps at `BELOW_FOOT_SCALE`. Every other
placement calls `drawProp` at its `x`, its draw centre and `k`, animated at `flickerAt` as today (the still form under
Reduced_Motion). The palette rule holds: only `onAir` uses `DANGER_ACCENT` in `paintView` (Lit_Scenery, Requirement 21, widens it for `scenery.ts` only). When the scene carries `propUnder` (D20), it is called for each placement instead of the black box fill of 20.36. Without `placement`, the painter draws the
Props exactly as task 25.7 did, so the task 25.14 tests stay green.

**Frame loop (`main.ts`, 20.31).** The view state gains `arrivalFacingDeg`. `resetView` sets it to `s.facingDeg`
(boot, Station change, restart, canvas cleared), and `viewStep` sets it to `s.facingDeg` when `s.nodeId` differs from
`viewNodeId` (a walk, including a walk under Reduced_Motion). A turn leaves it alone, so the carousel stays put in the
room. `drawRadar` passes `placement: { facingDeg: s.facingDeg, arrivalFacingDeg }` with the existing `props` map. It
still makes one `soundRadar` call per frame, and the still snapshot uses the same placement (with `placeAlpha` 1).

**What stays.** The canvas stays `aria-hidden` and decorative (20.18). No Flash: a Prop changes between on screen and
Edge_Silhouette only when its anchor crosses the canvas edge or the side plane, a change of place, at most once each
way per turn or per orbit of 8 s or more (item 37), and the alpha floor only holds a value up. Under Reduced_Motion the
snapshot is still. The `#surface` box, the 390×844 layout and the caption above the fold at 1280×900 do not change.
Canvas 2D only, no new dependency and no new file. `GRID_FAR_M` stays `MAX_DISTANCE_M` (12 m): the 8 m clamp is a
Prop fog depth only.

**Error Handling.** The rows are in the "Error Handling" table, marked D19.

**Requirements.** 20.2, 20.3, 20.5, 20.22 to 20.36 (20.36 amended by Requirement 21.11); 19.10, 19.12, 19.16, 19.18, 19.21.

**Tests.** Properties 21 to 25. Unit: the Structural_Prop list and `kindSpec`, `propAnchors` and `propPlacements`
examples, the four checkpoint nodes at their Arrival_Facing, and `paintView` with `placement` on the recording fake
context (Testing Strategy).

**Ships in** group 5, tasks 25.16 to 25.27, with checkpoint 26b; the checkpoint 26b fixes (no false exit, ON AIR minimum size, black fill) are tasks 25.29 to 25.31, with checkpoint 26c.

### Lit_Scenery (Requirement 21; D20)

**Parts.** The new module `src/player/scenery.ts` draws the lit room under the lines of `paintView`. It needs no DOM, no
clock and no `Math.random`; every function takes the time as an argument (`tMs | null`, with `null` meaning the still
form, `t = 0`). `src/engine/` and `story/` do not change, and no file, font, dependency or URL is added. `index.html`
keeps its one `canvas.radar`; `.glow` and `.phosphor` already exist.

**Module layout.**

```ts
import type { Vec3 } from '../engine/types.ts';
import type { ViewParams, Doorway, PropPlacement } from './visualizer.ts';

export type SceneryStation = 'tower' | 'maze' | 'booth';
export interface SceneryLamp { p: Vec3; danger: boolean; gain: number }
export interface SceneryInput {
  view: ViewParams;                 // camera, shown yaw, canvas size, as for paintView
  doorways: readonly Doorway[];     // cut as black Doorway_Opening quads (doorwayQuad)
  fogPow: number;                   // from fearParams(level)
  station: SceneryStation | null;   // null draws no Station_Dressing
  lamps: readonly SceneryLamp[];    // one per lamp-like source; danger lamps feed the red channel
  coarse: boolean;                  // true while a Pan runs
}
export const BONE = '#cfc4ae', NIGHT = '#1c2633';   // Scenery_Accents, drawn detail only
export function paintScenery(g: CanvasRenderingContext2D, width: number, height: number, input: SceneryInput): void;
export function paintPropUnderlay(g: CanvasRenderingContext2D, pl: PropPlacement, tMs: number | null, onAirText: string): void;
export function paintAtmosphere(g: CanvasRenderingContext2D, width: number, height: number, input: SceneryInput): void;
```

`ViewScene` in `visualizer.ts` gains three optional fields: `shellScale?: number` (a missing or non-finite value is 1;
the value is clamped to [0, 1]; it multiplies the base alpha of the walls, the ceiling, the Floor_Grid and the
Horizon_Line), `propUnder?: (g, pl) => void` (called instead of the black box fill of 20.36) and
`frameScale?: number` (the Frame_Scale: a missing or non-finite value is 1, the value is clamped to [0, 1], and it
multiplies the alpha of the Doorway_Frame strokes only; 21.31). With all three absent, `paintView` issues the same
canvas calls as before (21.10), so the earlier tests stay green. `main.ts` passes `shellScale: 0` and
`frameScale: 0` while the Lit_Scenery is on (21.16, 21.32), so the lines of the shell and of the Doorway_Frames are not
stroked over the scenery. The Behind_Arrow keeps its alpha and is unchanged (21.33).

**`paintScenery` (21.2 to 21.8).** It fills the canvas with black. It then walks the floor, the ceiling, the back wall
and the two side walls in 0.2 m cells (0.4 m when `coarse`). A cell wider than 26 CSS px on screen is split 2 by 2, at
most twice, and never when `coarse`. A cell is skipped when it is off the canvas, does not project, or has its centre
inside a Doorway_Opening (`doorwayQuad`). The light of a cell is

`a = (0.02 + 0.44 * fog * coneFactor^1.6 + lampTerms) * base * stain`

with `base` 1 for the floor, 0.9 for the walls and 0.32 for the ceiling, `stain` a deterministic hash of the cell
indices (no grime on the ceiling), and `lampTerms` summed over `input.lamps`. A lamp with `danger` adds its term to a
separate `red` value instead. The colour ramp runs black to RING_COLOUR over `a` in [0, 0.3], to MARK_COLOUR over
[0.3, 1.1], to HIGHLIGHT_COLOUR over [1.1, 1.7], and adds DANGER_ACCENT times `1.6 * clamp(red)`. Each cell is filled
opaque and stroked 0.8 px in the same colour, which hides the seams. Each Doorway_Opening quad is filled pure black
last, and each Doorway_Opening is then drawn as a Door_Frame_Solid (21.29, 21.30): filled jambs and a lintel around the
black opening, lit like the wall the opening sits in (same fog, cone and lamp terms) and slightly lighter than that wall
by a visible margin. A Known_Exit whose Exit_Direction is ahead, left or right therefore reads as a solid frame
without an outline. The solid uses the same palette ramp and adds no new colour. The coarse mode and the offscreen cache keep the cell count affordable: the surfaces are not repainted per frame.

**Prop_Solids (`paintPropUnderlay`, 21.12, 21.13).** The function receives the placement `pl` (centre, scale, alpha)
and fills the solid under the Prop's outline. Colours are blends of the palette, plus BONE and NIGHT for drawn detail.

| Kind | Solid |
|---|---|
| `lampBuzz` | a small warm bulb with a halo disc in MARK_COLOUR and HIGHLIGHT_COLOUR |
| `stairs` | stacked step treads, each tread lighter than the riser below it, fading into black down the flight |
| `door` | a dark leaf in RING_COLOUR with a BONE frame edge and a NIGHT gap at the bottom |
| `carousel` | a canopy disc, a pole and a base disc in RING_COLOUR and MARK_COLOUR, with NIGHT shading |
| `mirror` | a NIGHT glass pane with a faint HIGHLIGHT_COLOUR diagonal sheen |
| `gate` | vertical bars in RING_COLOUR over NIGHT, with a BONE top rail |
| `phone` | a RING_COLOUR body with a BONE handset and a NIGHT dial |
| `tv` | a squat RING_COLOUR case with a NIGHT screen and a MARK_COLOUR glow (wider than tall, as 20.38) |
| `elevator` | two RING_COLOUR door leaves with a NIGHT centre gap and a MARK_COLOUR floor indicator |
| `onAir` | a NIGHT plate with the lamp lit in `DANGER_ACCENT` and the `onAirText` label in BONE |
| any other kind | a RING_COLOUR box |

Only `onAir` uses `DANGER_ACCENT` in this table. The light under the Booth door, the Booth carpet runner, the
Static_Burst and the Shadow_Figure use it elsewhere (21.13).

**Station_Dressing (21.20).** `paintScenery` adds, after the surfaces: a skirting board and a wainscot band on the side
walls, and the side-door leaves swung 0.45 rad open, in every Station. Then by `input.station`: the **Tower** gets
stair rails and a window with a pale NIGHT sky; the **Maze** gets mirror panels along the walls and fairground bunting
in dull amber; the **Booth** gets a carpet runner and a strip of light under the door in `DANGER_ACCENT`. With
`station: null` only the common parts are drawn.

**`paintAtmosphere` (21.18, 21.19).** Drawn over the lines in this order: a warm bloom (a radial gradient, peak alpha
0.06); three fog bands at the floor depths 2.5, 4.1 and 5.7 m, which drift sideways over a 40 s cycle; 70 dust motes
inside the Flashlight_Cone, whose positions come from a hash of the index and drift over 40 s or more; the lamp glows,
each scaled by the fear dim factor that the existing fear flicker produces (at most 2 Hz); and a vignette. With `tMs`
`null` (Reduced_Motion) the function uses `t = 0` and everything is still.

**Repaint triggers and the offscreen cache (21.14 to 21.16).** `main.ts` keeps one Offscreen_Canvas created with
`document.createElement('canvas')`, never attached, sized to the view plus a margin of `(SWAY_PX + SHAKE_PX) * dpr` on
each side. It repaints it with `paintScenery` only when one of these changes: the node, `facingDeg`, the shown yaw
offset, the canvas size, the Fear_Level, the Station, or the lamp set. While a Pan runs it repaints with `coarse: true`
(the shown yaw changes every frame); the frame after the Pan ends repaints once with `coarse: false`.

**Blit order and z-order (21.16, 21.17).** Each frame: clear, `paintView` with `shellScale: 0`, `frameScale: 0` and `propUnder`, then
`g.globalCompositeOperation = 'destination-over'` and `g.drawImage(offscreen, swayX - margin, swayY - margin)`, then
`paintAtmosphere`, and the composite operation goes back to `source-over`. The surfaces therefore land under the lines.
Because the Idle_Sway and the Camera_Shake move the blit position, the margin keeps their offsets inside the cache. In
CSS the order from bottom to top is `canvas.radar`, then `.glow` (`z-index: 1`, `mix-blend-mode: screen`), then
`.phosphor` (`z-index: 2`).

**Shadow_Figure body (21.21).** `scenery.ts` receives no new state for it. WHEN the existing rules of 20.11 show the
figure (Fear_Level 3), the frame loop passes the figure's place and `paintScenery` draws the lower body (legs and a
hem) as a NIGHT silhouette under the existing figure. `drawShadowFigure` is unchanged.

**Layout (21.25, 21.26).** In `style.css`, `.cabinet` uses `grid-template-columns: minmax(0, 2fr) minmax(0, 1fr)` in
a `@media (min-width: 56em)` block, and `#surface` uses `height: clamp(220px, 52vh, 34rem)`. Checkpoint 26 measures the
`#caption` box at 1280×900; when it leaves the fold, the height becomes `48vh`. The Tab order is the DOM order, so it
does not change (Requirement 15.3), and the 390 px layout stays one column.

**Flash and motion (21.22, 21.23).** The only new time-driven changes are the lamp glows, which follow the existing
fear flicker at 2 Hz or less, and the fog bands and dust motes, which move over 40 s or more. Under Reduced_Motion the
frame loop passes `null`, so one still frame is drawn per snapshot.

**Error handling.** A zero or non-finite canvas size makes `paintScenery` and `paintAtmosphere` return after the black
fill; a non-finite lamp point is skipped; an unknown `station` draws only the common parts; a missing Offscreen_Canvas
context makes `main.ts` skip the blit.

**Requirements.** 21.1 to 21.34; amends 19.1, 19.2 and 20.36.
**Tests.** Unit tests on the recording fake context: `paintScenery` fills black first, skips doorway cells, strokes
0.8 px, and draws no `Math.random` dependence (equal calls for equal input); `shellScale` clamp and the unchanged call
list when all optional fields are absent; `paintPropUnderlay` per kind, with `DANGER_ACCENT` only for `onAir`;
`paintAtmosphere` with `null` equal to `t = 0`. Properties: the cell light and colour ramp are bounded and monotone in
`a`; `shellScale` outside [0, 1] clamps. Test totals stay at 25 files and 849 tests (21.34): the Door_Frame_Solid and
`frameScale` changes (21.29 to 21.32) edit no test file and add no test.
**Ships in** group 5, after checkpoint 26c.

### Station_Silhouettes (Requirement 11)

**Parts.** `<div class="silhouette" aria-hidden="true">` is the first child of `#radio`, with three empty spans
`.sil-tower`, `.sil-maze`, `.sil-booth`. Each shows one same-origin SVG as a CSS background.

**CSS.**

```css
#radio { position: relative; isolation: isolate; }
.silhouette { position: fixed; inset: 0; z-index: -1; pointer-events: none; overflow: hidden; }
.sil { position: absolute; inset: auto 0 0 0; height: min(70vh, 40rem); background: no-repeat 50% 100% / contain;
  opacity: 0; transition: opacity 900ms ease 350ms; }
.sil-tower { background-image: url(/silhouette-tower.svg); }
.sil-maze { background-image: url(/silhouette-maze.svg); }
.sil-booth { background-image: url(/silhouette-booth.svg); }
body[data-station="tower"] .sil-tower, body[data-station="maze"] .sil-maze, body[data-station="booth"] .sil-booth { opacity: .55; }
```

`isolation: isolate` on `#radio` makes it a stacking context, so `z-index: -1` paints the backdrop above the black body
background and below the radio. `position: fixed` lets it fill the whole window behind the Cabinet. Each layer
cross-fades with the hold, so a fast run through the Dial still changes each layer at most three times a second, and
under Reduced_Motion each swap is one step (11.6).

**Assets.** Each file is a wide SVG (`viewBox="0 0 1600 700"`), presentation attributes only, no text element:

- `silhouette-tower.svg`: a tall apartment block against the night, rows of dark windows, one window high up lit in
  dim amber (`#7a5424`) (11.2).
- `silhouette-maze.svg`: a dark fairground carousel, a striped cone roof, poles and three horse shapes, unlit (11.3).
- `silhouette-booth.svg`: a studio wall with a boxed "ON AIR" sign whose letters are drawn as paths (no font), in dim
  red-amber (`#6b2414` on `#24110b`) (11.4).

Fills stay between `#120c08` and `#2a1c10` except the lit window and the sign, so at 0.55 opacity the backdrop stays
faint. The silhouettes hold no text a player needs; the Dial radios report the Station (11.5).

**Requirements.** 11.1 to 11.6; 2.3, 2.7.

**Tests.** Hygiene: `.silhouette` is `aria-hidden="true"` and holds nothing focusable; each `.sil-X` background URL is
same-origin and the file exists under `public/`; each SVG file has no `<style`, no `style=` and no reference to another
origin. CSS check: the hold (see State looks tests).

**Ships in** group 3.

### State looks (Requirement 10)

Every look is CSS keyed on `body[data-phase]`, which `main.ts` already writes from `phase.ts`; this spec adds no writer
(10.1). Each look changes only pre-drawn layers, with the hold on their base rules (D4).

| `data-phase` | Look | Properties changed (base value → look value) |
|---|---|---|
| `waiting` | rest | none |
| `speaking` | the ON AIR lamp lights and the dial backlight rises (10.2) | `.on-air::before` opacity 0 → 1; `.on-air` `text-shadow` none → `0 0 .6em #ff6a3d`; `.dial-window::before` opacity .45 → 1 |
| `listening` | the Magic_Eye closes and the tube glow rises (10.3) | `.magic-eye` `--eye-shadow` 64deg → 10deg; `.glow::after` opacity 0 → 1 |
| `loading` | still static on the glass and the scope (10.4) | `.dial-window::after` opacity 0 → .55; `.phosphor::before` opacity 0 → .4 |
| `ending` | the set goes cold (10.5) | `.phosphor::after` opacity 0 → 1; `.dial-window::before` → .15; `.magic-eye` `--eye-shadow` → 150deg |
| `notice`, `credits` | no radio look (the radio is hidden, or behind the overlay) | none |

Base rules added (the look rules change only the values in the table):

```css
.dial-window::before { content: ""; position: absolute; inset: 0; pointer-events: none;
  background: radial-gradient(ellipse at 50% 110%, var(--glass-1), var(--glass-0) 65%); opacity: .45;
  transition: opacity 600ms ease 350ms; }
.dial-window::after { content: ""; position: absolute; inset: 0; pointer-events: none;
  background: url(/static-grain.svg) 0 0 / 160px 160px; opacity: 0; transition: opacity 400ms linear 350ms; }
.fm-track { z-index: 1; } /* numerals and Needle above both overlays */
.on-air { text-shadow: none; transition: text-shadow 500ms ease 350ms; }
.glow::after { content: ""; position: absolute; inset: 0;
  background: radial-gradient(circle at 50% 60%, rgba(232, 163, 61, .46), transparent 50%); opacity: 0;
  transition: opacity 500ms ease 350ms; }
.phosphor::before { content: ""; position: absolute; inset: 0; border-radius: inherit;
  background: url(/static-grain.svg) 0 0 / 160px 160px; opacity: 0; transition: opacity 400ms linear 350ms; }
.phosphor::after { content: ""; position: absolute; inset: 0; border-radius: inherit;
  background: radial-gradient(circle, transparent 20%, rgba(20, 6, 2, .85) 70%); opacity: 0;
  transition: opacity 900ms ease 350ms; }
```

Notes:

- The listening glow that `body.listening .glow` drew as an instant background swap becomes `.glow::after`, so it now
  moves with the same hold as the Magic_Eye and the two stay in step (10.3). `main.ts` still sets `body.listening`
  exactly as the front contract says; no CSS needs it any more. `.glow` itself, its `breathe` animation and the
  `.flourish` rule do not change.
- `public/static-grain.svg` is a still `feTurbulence` noise tile whose colours are mapped into `#0d0906` to `#4a2f14`
  (never lighter than `--glass-1`), so the grain over the Dial_Window keeps the numeral contrast. There is no keyframe;
  the grain does not move, so it stays visible under Reduced_Motion (10.4). No spinner, no progress bar, and no keyframe
  whose name contains `load`, `spin`, `rotat` or `progress` (the hygiene test checks this).
- The speaking backlight uses `--glass-0` and `--glass-1`, the Dial_Window's own stops, so every mix keeps the checked
  numeral contrast.
- With motion on, a look reaches its final value 350 ms plus its duration after the phase starts. With Reduced_Motion
  on, it jumps to its final value at 350 ms. The look starts at the same moment in both modes, and in both it holds
  through phases shorter than 350 ms (10.7, D4).
- Every look is a decorative layer over the controls; what it shows is already in the Live_Region and the audio:
  speaking is the narration itself, listening is the `mic_on` cue and "Listening.", loading is the Static_Cue and
  "Tuning in.", ending is the ending narration and the end screen (10.8).

**Requirements.** 10.1 to 10.8; 2.5, 2.6.

**Tests.** Hygiene CSS checks: (1) no rule whose selector holds `[data-phase=` or `body[data-station=` declares
`transition` or `animation`; (2) every property such a rule sets (with its target element, the selector after
`body[...]`) appears in that element's base rule `transition`, with a delay of at least 350 ms; (3) `.glow` still has
no `transition` and the `.flourish` check stays green; (4) the existing single Reduced_Motion block is unchanged; (5)
no keyframe looks like a loading indicator. Each check also runs on broken copies (a look rule that declares
`transition`, a base rule with a 100 ms delay) and must report them. E2E with Reduced_Motion emulated: every visible
element's computed `transition-duration` is 0 s and its animation is none (haunted-radio-ui R7.1 as written).

**Ships in** group 4.

### Notice_Screen as a broadcast card (Requirement 12; baselines B8, B11)

**Markup.** One addition at the top of `#notice`: `<img class="logo" src="/logo.svg" alt="" aria-hidden="true"
width="96" height="96" />`. Every Notice element keeps its markup and reading order: title, content notice,
headphones advice, privacy line, language buttons, name and city fields, the two start buttons, the controls
`<details>`, the Credits button (12.1).

**CSS.**

- `#notice`: `max-width: 38rem; padding: clamp(1rem, 4vw, 2rem); border-radius: 1.25rem; border: 1px solid
  var(--brass-dark); background: linear-gradient(180deg, var(--panel-0), var(--panel-1))`, and a station-card double
  rule from two inset box-shadows (`inset 0 0 0 .3rem var(--panel-1), inset 0 0 0 calc(.3rem + 1px) var(--brass-dark)`).
- `.logo` centred above the title; `h1` uses `var(--display)` at 1.6 rem in `--amber` with wide letter spacing and a
  thin `--brass-dark` rule under it; the content notice in `--ink`; the privacy and profile help lines keep `.status`
  in `--dim`.
- `#notice button` joins the key-cap rule; `button.primary` keeps its amber edge and text.
- `#btn-credits-notice { display: block; margin: 1.25rem auto 0; }`. The `<details>` above it has no bottom margin, so
  the gap is 1.25 rem, above the 1 rem minimum (12.4).

**Warm-up (12.2, 12.3).**

```css
@keyframes warmup { from { filter: brightness(.3) saturate(.5); } to { filter: none; } }
#radio:not([hidden]) .cabinet { animation: warmup 1.6s ease-out 1 both; }
```

The animation starts when a start button removes `hidden` from `#radio`, which happens once per session, and it is
one monotone rise in 1.6 s, inside the 2 s limit, with no Flash. Under Reduced_Motion the global block sets
`animation: none !important`, so the radio appears in its final form at once. The name `warmup` passes the
loading-keyframe check.

**Accessibility.** Texts are still written by `renderTexts()` with `textContent` (12.5). The card is a new text surface,
so the contrast block checks `h1`, `#notice p`, `details`, `summary`, `legend`, `label`, `.status`, the inputs and the
keys on `#notice` as well as on the page (12.5). No animation on the Notice_Screen itself (12.6).

**Requirements.** 12.1 to 12.6.

**Tests.** Hygiene: the privacy-before-start and two-fields checks stay green; the Notice order check lists the ids in
order; `#btn-credits-notice` has `margin-top` of at least 1 rem and the element before it has no bottom margin; the
warm-up keyframes are one rise ending at `filter: none`, played once, at most 2 s. Contrast: the notice surface. E2E:
the gap between the `<details>` and the Credits button is at least 18 px (1 rem) at 1280×900 and 390×844.

**Ships in** group 4.

### Credits_Screen as a modal overlay (Requirement 13; baseline B6)

**CSS only.** The markup and the script (`openCredits`, `closeCredits`, the inert list, the focus moves) do not change
(13.2 to 13.4).

```css
#credits {
  position: fixed; inset: 0; z-index: 30; margin: auto; width: min(40rem, calc(100% - 2rem)); height: fit-content;
  max-height: calc(100vh - 2rem); max-height: calc(100dvh - 2rem); overflow-y: auto; overscroll-behavior: contain;
  padding: 1.5rem; color: var(--ink); background: linear-gradient(180deg, var(--panel-0), var(--panel-1));
  border: 1px solid var(--brass-dark); border-radius: 18px;
  box-shadow: 0 0 0 100vmax rgb(0 0 0 / .8), 0 1.5rem 3rem #000;
}
```

The first shadow, spread over `100vmax`, is the dimmed overlay. It covers the radio, and the Notice_Screen when the
dialog opens from there, and it is not an element: it holds nothing focusable and announces nothing (13.1, 13.4). A
box shadow adds no scroll area. A click on the dim area lands on the page behind, which `openCredits` has made inert,
so nothing happens. The panel is centred by `inset: 0; margin: auto; height: fit-content`, and a long voice list
scrolls inside the panel at 200 % zoom. The existing `#credits h2`, `h3`, `p`, `li` and link colours stay, and the
`#credits` entry of the contrast block reads the new hex stops. No transition or animation (13.5); CSS only, no
`style` attribute (13.6). The Credit_Line, Repository_Link, license, copyright and voice list stay text (13.3).

**Requirements.** 13.1 to 13.6.

**Tests.** Hygiene: the existing Credits checks stay green; `#credits` is `position: fixed` with a spread shadow and no
`transition` or `animation`. E2E: when open, the panel is inside the viewport at 1280×900 and at 640×450, the heading
has focus, and Tab stays inside the dialog.

**Ships in** group 4.

### One visible caption (Requirement 14; baseline B5)

**Markup.** `#caption` (no `aria-live`) and `#status` (`aria-live="polite"`, class `status`) keep their markup; the
hygiene test still finds exactly one live region (14.2, 14.3). New `<p id="sysline" class="sysline"
aria-hidden="true"></p>` right after `#caption`.

**CSS: the exact visually-hidden technique.**

```css
/* Hidden from sight, kept in the accessibility tree, so the Live_Region keeps announcing (D5). Never display: none,
   visibility: hidden, the hidden attribute, aria-hidden, or a zero font size, which would remove it or silence it. */
#status, .vh {
  position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; border: 0;
  overflow: hidden; clip-path: inset(50%); white-space: nowrap;
}
.sysline { min-height: 1.5em; margin: 0; color: var(--dim); font-size: .95rem; }
```

`clip-path: inset(50%)` clips the 1 px box to nothing; `overflow: hidden` and the 1 px size keep any long text from
showing; `white-space: nowrap` stops some screen readers from reading a 1 px wide line word by word. `#radio` is
`position: relative`, so the box stays inside the radio section. `.vh` reuses the same technique for the locked suffix
of an Exit_Button.

**Script (`main.ts`).**

```ts
/** A system message that has no caption (D5): the Live_Region announces it through announce(), and #sysline shows it
 *  to sighted players. Used for micOn, micOff, micDenied, noVoice, the loading text, tuneFailed and audioFailed.
 *  Never used for narration, hint or bulletin text, which only #caption shows (14.1). */
function announceSystem(text: string): void {
  announce(text);
  $('sysline').textContent = text;
}
```

- `startTalking()` and its session end call `announceSystem` where they call `announce` today; `feedLoading()` does so
  for the `loading_text` effect; `tuneFailed()` does; `createFailureNotice` receives `announce: announceSystem`.
- `interpret()` keeps calling `announce(joinLive(…))`, one write per routed batch (14.6). Those texts are narration,
  hint, bulletin and system lines that `playSentence` captions, the options list whose buttons are shown, and the
  Station-list text that comes with focus on the Dial.
- `speak()` empties `#sysline` when a new sentence starts, so a stale message does not sit under a new caption.

**Why this keeps haunted-radio-ui R6 and R8 (14.4, 14.5).** `playSentence`, `liveText`, `joinLive` and `announce` do not
change, so the caption timing, the hold until the next clip, the locale switch, the single polite region and the
re-announce of identical text all behave as today. `#caption` stays visible in every locale and motion state with no
control to hide it. The text that leaves the screen (the copy in `#status`) is still exposed to assistive technology.

**Requirements.** 14.1 to 14.6.

**Tests.** Hygiene: the single-live-region check stays green; a CSS check that `#status` has the clip pattern
(`position: absolute`, 1 px size, `overflow: hidden`, `clip-path: inset(50%)`) and that no rule sets `display: none`,
`visibility: hidden` or `aria-hidden` on it; `#sysline` is `aria-hidden="true"` and not live. Source check: `main.ts`
writes `#sysline` only inside `announceSystem` and `speak`. E2E: while a narration plays, its transcript is in
`#caption`, `#status` holds it too, `#status` has a 1×1 bounding box, and no other visible element holds that text.

**Ships in** group 1.

### Responsive layout (Requirement 15)

The layout rules, collected:

- One DOM order; grid areas follow it; no CSS `order`; no positive `tabindex` (15.3).
- One breakpoint, `@media (min-width: 56em)` (896 CSS px, since media-query `em` is 16 px): two Cabinet columns and
  three Station tiles in a row. Below it everything is one column. 1280×900 at 100 % is wide; 390×844 and 1280×900 at
  200 % (a 640×450 CSS px viewport) are narrow.
- `main` padding `clamp(.75rem, 3vw, 1.5rem)`; grids use `minmax(0, …)` tracks; flex rows wrap; tiles and keys use
  `overflow-wrap: anywhere`.
- Every width over 20 rem is capped with `min()` against `100%`: `#radio` 64 rem, `#notice` 38 rem, `#credits`
  `min(40rem, 100% − 2rem)`, `#surface` `min(100%, 28rem, 70vh)`, `.pad-grid` 24 rem, `.visited-map` 10 rem.
- Text sizes are in `rem`, so browser zoom scales them.
- Decorative full-window layers (the silhouettes, the Credits shadow) add no scroll width.
- Media queries change layout only, never a colour, so the contrast checks hold at every size (15.5).

**Requirements.** 15.1 to 15.5 (15.4 is the Dial rule in the Dial section).

**Tests.** E2E at 1280×900, 390×844 and 640×450 with device scale factor 2 (the CSS-pixel equivalent of 1280×900 at
200 % zoom): `document.documentElement.scrollWidth` is at most `innerWidth`; every control and `#caption` has a
non-empty bounding box inside the viewport width; the Tab sequence of element ids is the same at all three sizes.
Visual-review captures at 390×844 at each checkpoint.

**Ships in** group 1 (the skeleton) and group 4 (the 200 % pass).

### Logo and favicon (Requirement 16; baseline B10)

- `public/logo.svg` (`viewBox="0 0 128 128"`): an arched cathedral-radio cabinet in `#1f140c` with a `#a8834f` edge, an
  amber (`#e8a33d`) dial arc with a needle, three grille slots, and a small glowing tube dot (`#ffb347`). No text, no
  `<style>`, no `style` attribute, no reference to another file or origin; presentation attributes and the `xmlns`
  declaration only (16.1).
- `public/favicon.svg` (`viewBox="0 0 64 64"`): the same arch and dial arc with thicker strokes on `#070605`, replacing
  today's ring-and-needle mark (16.2).
- Shown twice, both decorative: on the Notice card (`<img class="logo" … alt="" aria-hidden="true">`) and as the
  Cabinet badge inside the `aria-hidden` top row (`alt=""`). Neither is a link or focusable (16.3).
- Both load from the same origin; `img-src 'self' data:` and `<link rel="icon" href="/favicon.svg">` already allow
  them (16.4).

**Tests.** Hygiene: both files exist; neither holds `<style`, `style=`, `href=` or `xlink:href`, nor any `http` text
other than the `xmlns` value; every `<img>` in `index.html` has a same-origin `src`, `alt=""`, and sits in an
`aria-hidden` subtree or carries `aria-hidden="true"`.

**Ships in** group 1 (the badge uses it).

### First-paint phase (Requirement 17; baseline B9)

`index.html` opens the body as `<body data-phase="notice">`, with no other `data-phase` value, no inline script and no
`style` (17.1, 17.3). At boot, `showPhase()` writes `phaseOf(initialPhase)`, which is `notice`; `setData` writes only
on a change, so the first write is a no-op and the value already matches (17.2). `docs/front-contract.md` section 8
drops the line that says `body` has no attribute at first paint.

**Tests.** Hygiene: `body` has exactly `data-phase="notice"`, and that value equals `phaseOf(initialPhase)` imported
from `src/player/phase.ts`; the `skipLinkFirst` fixture anchor moves to `<body data-phase="notice">`.

**Ships in** group 4.

### Display_Font gate (Requirement 18; baseline B12)

- **Until the engine owner approves:** `:root { --display: Georgia, 'Times New Roman', serif; }`. The token is used
  only by `h1` (1.6 rem), `#credits h2` (1.4 rem) and `.dial legend` (1.25 rem). Body text keeps the current serif
  stack. No `@font-face`, no font file, no `THIRD_PARTY.md` change (18.1, 18.3).
- **After approval** (one separate task that records the approval in the journal line):
  `public/fonts/Limelight-Regular.ttf` (the original TTF, unmodified, not subset, not converted) and
  `public/fonts/OFL.txt` beside it; in `style.css`
  `@font-face { font-family: 'Limelight'; src: url(/fonts/Limelight-Regular.ttf) format('truetype'); font-display: swap; }`
  and `--display: 'Limelight', Georgia, 'Times New Roman', serif`; a `THIRD_PARTY.md` row naming Limelight, Nicole
  Fally / Sorkin Type Co, SIL OFL 1.1 and the Reserved Font Name "Limelight" (18.2, 18.4, 18.5). Fonts fall under
  `default-src 'self'`, so the CSP does not change. Colours do not change, so contrast holds (18.6). With
  `font-display: swap`, text shows in the serif stack until the file loads and stays in it if the file fails (18.7).

**Tests.** CSS check: every rule that uses `var(--display)` sets a font size of at least 1.25 rem; `@font-face` appears
only when both font files exist under `public/fonts/`.

**Ships in** group 4 (the token); the font task waits for approval.

## Data Models

All new logic lives in pure modules: no DOM, no storage, no clock, no randomness, no I/O. They import only engine types
and `RadarBlip`, so they run in a Node test. `main.ts` is the only caller that touches the DOM.

### `src/player/dial.ts` additions (Requirement 4)

```ts
/** Fraction along the FM_Scale track for a frequency, quarter-sine dial law (D1):
 *  sin(π/2 × clamp((mhz − 88) / 20, 0, 1)). Always in [0, 1]; strictly increasing on [88, 108]; NaN → 0. */
export function fmPosition(mhz: number): number;

export interface FmTick { mhz: number; major: boolean; label: string | null }
/** The ticks to draw: every 1 MHz from 88 to 100, then 102, 104, 108; major (with a numeral) at 88, 92, 96, 100, 108.
 *  A pure constant table, independent of the Stations. */
export function fmTicks(): FmTick[];
```

### `src/player/exits.ts` (new, Requirement 7)

```ts
import type { EngineEvent, GameState, Heading, Node } from '../engine/types.ts';

export type ExitDir = 'ahead' | 'right' | 'behind' | 'left';

/** (headingDeg − facingDeg + 360) mod 360 → ahead 0, right 90, behind 180, left 270; any other angle to the nearest
 *  quarter; a non-finite input → 'ahead'. Agrees with main.ts's back rule (headingDeg === (facingDeg + 180) % 360). */
export function exitDirection(headingDeg: number, facingDeg: number): ExitDir;

/** The Known_Exit set of one node: which node it belongs to and the exit ids named so far, in first-named order. */
export interface KnownExits { worldId: string; nodeId: string; ids: readonly string[] }

/** An empty set for a node (beginGame, restart, and the reset inside knownExitsStep). */
export function noKnownExits(worldId: string, nodeId: string): KnownExits;

/** Folds one step's events into the set (D6, 7.1, 7.3). A set_scene to a different node (or a different worldId)
 *  starts a fresh empty set at that node before reading the rest of the events; a set_scene to the same node keeps
 *  the set. offer_options adds each exitId; announce {sys:{kind:'exit',exitId}} adds that id; announce
 *  {sys:{kind:'options',exitIds}} adds each id. Ids are de-duplicated, first-named order kept. Any other event or
 *  malformed value changes nothing. If the final node is not `nodeId`, an empty set at `nodeId` is returned (safety). */
export function knownExitsStep(prev: KnownExits, worldId: string, nodeId: string, events: readonly EngineEvent[]): KnownExits;

export interface ExitButton { exitId: string; direction: ExitDir; label: string; locked: boolean }

/** The buttons to show (7.2, 7.5, 7.6, 7.8): one per Known_Exit id that is an exit of `node`, only while
 *  known.nodeId === node.id; direction = exitDirection(exit.headingDeg, state.facingDeg); label =
 *  exit.phrases[state.lang][0] ?? exit.id; locked = requiresLock set and not in state.unlocked. Sorted by direction
 *  (ahead, left, right, behind) then Known_Exit order. */
export function exitButtons(node: Node, known: KnownExits, state: Pick<GameState, 'facingDeg' | 'lang' | 'unlocked'>): ExitButton[];
```

### `src/player/map.ts` (new, Requirement 8)

```ts
import type { GameState, World } from '../engine/types.ts';

export type MapMode = 'plan' | 'stacked';
/** 'stacked' for the Tower (floors by y), 'plan' for every other Station (top-down x/z). */
export function mapMode(worldId: string): MapMode;

export interface MapPoint { id: string; x: number; y: number; current: boolean } // x, y in 0..100 viewBox units, +y down
export interface MapModel { points: MapPoint[]; facing: { x: number; y: number; deg: number } | null; floors: number[] }

/** Projects the visited nodes only (D7, 8.1, 8.2, 8.5): one point per distinct visited id that is a node of `world`
 *  (unknown ids and duplicates dropped); current on `nodeId`; bounds from the visited points only; one shared scale,
 *  span at least 6 m, 12 % margin; stacked mode places a higher-y node higher on screen (smaller y). `facing` is the
 *  current point with deg = facingDeg (0 up, clockwise), or null when the current node is not visited. `floors` holds
 *  the distinct screen-y of visited floors in stacked mode, empty in plan mode. Empty `visited` → empty model. */
export function projectMap(world: World, visited: readonly string[], nodeId: string, facingDeg: number): MapModel;
```

### `src/player/visualizer.ts` additions for the First_Person_View (Requirement 19, D11)

```ts
import type { Vec3, Node } from '../engine/types.ts';
import { exitDirection, type ExitDir, type KnownExits } from './exits.ts'; // task 8.1, no second formula (D12)

export const FOV_DEG = 110, NEAR_M = 0.1, HORIZON = 0.52, EYE_HEIGHT_M = 1.6, GRID_M = 1; // D13
export const GRID_FAR_M = MAX_DISTANCE_M; // 12 m
export const GRID_HALF_M = 12;            // D14: grid lines at x and z = −12 … 12 m
export const GRID_ALPHA = 0.75, HORIZON_ALPHA = 0.6; // D13; grid line width 1.25 CSS px (module constant)
export const DOOR_AHEAD_M = 5, WALL_M = 1.8;
export const PAN_MS = 400, WALK_MS = 600, SWAY_PERIOD_MS = 6000, SWAY_PX = 3;
export const FLICKER_DEPTH = 0.12, FLICKER_MIN_PERIOD_MS = 1500;
export const LIGHT_RADIUS_M = 0.15, LIGHT_MAX = 0.08;
export const TRAIL_MS = 700, TRAIL_SPACING_MS = 80, TRAIL_SHARE = 0.45, TRAIL_DOT = 0.7, STILL_TRAIL_SAMPLES = 8;

export interface ViewParams { width: number; height: number; fovDeg: number; yawOffsetDeg: number; swayX: number; swayY: number }
export interface Projected { x: number; y: number; size: number; depth: number } // size = pixels per metre at depth

/** Listener_Space point of a Blip, the inverse of soundRadar's azimuth, elevation and distance. null if not finite. */
export function blipToListenerPoint(b: Pick<RadarBlip, 'azimuthDeg' | 'elevationDeg' | 'distance'>): Vec3 | null;
/** View_Projection (19.8, 19.10): rotate by yawOffsetDeg, pinhole project; null when depth < NEAR_M or not finite. */
export function projectPoint(p: Vec3, view: ViewParams): Projected | null;

export interface Doorway { exitId: string; dir: ExitDir; slot: number; of: number }
/** One model per Known_Exit of node (only while known.nodeId === node.id); dir from exitDirection; sorted ahead, left,
 *  right, behind, then Known_Exit order; slot/of count exits of the same dir (19.5 to 19.7). */
export function doorways(node: Node, known: KnownExits, facingDeg: number): Doorway[];
/** The four Listener_Space corners of a frame (design table), or null for dir 'behind'. */
export function doorwayQuad(d: Doorway): [Vec3, Vec3, Vec3, Vec3] | null;

export function shortestDelta(fromDeg: number, toDeg: number): number;        // (−180, 180]
export interface Pan { fromDeg: number; toDeg: number }
export function panStep(pan: Pan, elapsedMs: number): number;                    // the Shown_Facing (19.12)
/** Doorway cross-fade during a Pan (D14): (1, 0) for the first half, then a monotone fade to (0, 1) at PAN_MS. */
export function panDoorFade(elapsedMs: number): { oldAlpha: number; newAlpha: number };
export interface Walk { startT: number }
export function walkStep(walk: Walk, elapsedMs: number): { t: number; gridShiftM: number; placeAlpha: number }; // 19.13
export function idleSway(tMs: number, amplitudePx: number): { dx: number; dy: number };                       // 19.14
export function flicker(id: string, tMs: number): number;                       // in [1 − FLICKER_DEPTH, 1] (19.14)

export function lightAlpha(gain: number, distance: number): number;            // non-decreasing in gain, non-increasing in distance
export function lightRadius(size: number, width: number, height: number): number; // non-decreasing in size
export interface Light { id: string; p: Vec3; distance: number; alpha: number; moving: boolean }
/** Per-light alpha fade; reuses fadeMarks for the alpha (haunted-radio-ui Property 15), carries p by id. */
export function fadeLights(prev: readonly Light[], target: readonly Light[], dtMs: number, reducedMotion: boolean): Light[];

export interface TrailPoint { id: string; p: Vec3; ageMs: number; alpha0: number } // Listener_Space
export function trailStep(prev: readonly TrailPoint[], lights: readonly Light[], moving: ReadonlySet<string>, dtMs: number): TrailPoint[];
export function trailAlpha(p: TrailPoint): number;
export function stillTrail(samples: readonly (readonly Light[])[], moving: ReadonlySet<string>): TrailPoint[];
export function movingIds(blips: readonly RadarBlip[]): Set<string>;

export interface ViewScene {
  view: ViewParams; gridShiftM: number; placeAlpha: number;
  doorways: readonly Doorway[]; lights: readonly Light[]; trail: readonly TrailPoint[];
  flickerAt: number | null; // null under Reduced_Motion: flicker = 1
  lineScale?: number;        // stroke width factor (devicePixelRatio); default 1
  doorFade?: number;         // D14: share of `doorways` during a Pan; default 1
  oldDoorways?: { doorways: readonly Doorway[]; yawOffsetDeg: number; fade: number }; // D14: the set before the turn
}
/** RadarContext gains moveTo, lineTo and closePath only (Canvas 2D methods). */
export interface RadarContext { /* …existing… */ moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; closePath(): void }
/** Draws the First_Person_View: grid, horizon, doorways and Behind_Arrow, trail, lights; resets globalAlpha to 1. */
export function paintView(g: RadarContext, width: number, height: number, scene: ViewScene): void;
```

`blipMarks`, `fadeMarks`, `paintRadar`, `Mark`, `PAD`, `MAX_DISTANCE_M`, `FADE_MS`, `RING_COLOUR` and `MARK_COLOUR`
stay as they are. `main.ts` no longer calls `blipMarks` or `paintRadar`. Their tests (haunted-radio-ui Properties 14 and
15 and the task 7.2 examples) stay green with no edit; `fadeMarks` keeps real use through `fadeLights`.

### `src/player/props.ts` (new, Requirement 20, D16)

Pure, browser-safe: no DOM, no clock, no randomness, no I/O. It holds the Prop_Table only; the painter in
`visualizer.ts` reads a Prop_Kind and draws the shape.

```ts
export type PropKind =
  | 'drip' | 'tv' | 'elevator' | 'chime' | 'speaker' | 'voice' | 'door' | 'lampBuzz' | 'breath' | 'stairs'
  | 'footsteps' | 'rain' | 'carousel' | 'mirror' | 'gate' | 'wind' | 'phone' | 'onAir' | 'tape' | 'heartbeat'
  | 'dawn' | 'fallback';

export interface PropSpec {
  kind: PropKind;
  /** true for a solid structural Prop (door, stairs, carousel…); false for an environment effect (rain, wind, dawn). */
  structural: boolean;
  /** true only for the ON AIR lamp, the one Prop that uses the Danger_Accent (20.6). */
  danger: boolean;
}

/** The Prop for a soundRef (20.3, 20.4): a table lookup; an unknown soundRef gives { kind: 'fallback', … }. Pure. */
export function propFor(soundRef: string): PropSpec;

/** Every soundRef the Prop_Table names (not 'fallback'), for the coverage unit test over story/*.json. */
export function knownSoundRefs(): readonly string[];
```

The coverage unit test asserts that for every `soundRef` in `story/tower.json`, `story/maze.json` and
`story/booth.json`, `propFor(soundRef).kind !== 'fallback'`, so every story sound has an intentional Prop (20.4).

### `src/player/visualizer.ts` additions for the Haunted_Scenery (Requirement 20, D15 to D18)

```ts
import { propFor, type PropKind } from './props.ts';

export const CEIL_M = 2.4, BACK_WALL_M = 5;      // D15; WALL_M, DOOR_AHEAD_M, GRID_HALF_M already exported
export const CONE_DEG = 70, CONE_AMBIENT = 0.08; // D17: Flashlight_Cone half-angle and ambient floor
export const GRAIN_FRAME_MS = 500, BURST_MS = 300, BURST_COOLDOWN_MS = 1000, SHAKE_MS = 300, SHAKE_PX = 6;
export const DANGER_ACCENT = '#7a1f14';          // the one dark red, danger only (20.6)

export interface FearParams {
  fogPow: number; flickerDepth: number; flickerHz: number; grainStrength: number;
  staticStrength: number; swayPeriodMs: number; shadowChance: number;
}
/** Pure function of the Fear_Level (20.8 to 20.10): clampLevel(level), then the frozen fear table. Bounded and
 *  monotone in the level; swayPeriodMs non-decreasing (slower breathing). A non-finite or out-of-range level clamps. */
export function fearParams(level: number): Readonly<FearParams>;
/** The fear flicker: 1 − flickerDepth × (0.5 − 0.5·cos(2π·flickerHz·t)), in [1 − flickerDepth, 1]; 1 when flickerHz is
 *  not positive and for a non-finite input. main.ts multiplies the drawn light alphas by it (20.8, 20.16). */
export function fearDim(fp: Readonly<FearParams>, tMs: number): number;

/** Depth_Fog multiplier in [0, 1], never rising with depth (20.2). */
export function fog(depthM: number, fogPow: number): number;
/** Flashlight_Cone multiplier in [CONE_AMBIENT, 1] for a screen point, falling with its angle from the cone axis (20.7). */
export function coneFactor(sx: number, sy: number, view: ViewParams): number;

/** Film_Grain frame index for a time, advancing at most once per GRAIN_FRAME_MS (500 ms): at most 3 distinct values,
 *  so at most 2 changes, in any closed 1 s window (20.16). */
export function grainFrame(tMs: number): number;
/** One rise-and-fall extra static strength in [0, 1] over BURST_MS; 0 outside [0, BURST_MS] and for a non-finite input (20.13). */
export function staticBurst(elapsedMs: number): number;
/** A bounded one-shot offset that decays to 0 by SHAKE_MS; |dx|,|dy| ≤ amp; 0 at rest and for a non-finite input (20.15). */
export function cameraShake(elapsedMs: number, amplitudePx: number): { dx: number; dy: number };

export interface ShadowPlacement { side: 'left' | 'right'; xFrac: number }
/** The Shadow_Figure placement or null (20.11): null unless level is 3 and motionOn; else an FNV-1a hash of
 *  (nodeId, visitedCount, facingDeg) shows it for a share ≈ shadowChance, never over a Doorway_Opening (the painter
 *  suppresses that case). Deterministic: no Math.random. */
export function shadowFigure(nodeId: string, visitedCount: number, facingDeg: number, level: number, motionOn: boolean): ShadowPlacement | null;
/** Test helper: the (nodeId, facingDeg) states of a world that show the Shadow_Figure at level 3, so checkpoint 26 is
 *  reproducible. Pure, no drawing. */
export function shadowStates(world: World): { nodeId: string; facingDeg: number }[];

/** paintView's scene gains the Haunted_Scenery fields (all optional, so the First_Person_View calls still type-check). */
export interface ViewScene {
  /* …existing fields… */
  fear?: Readonly<FearParams>;                 // omitted → the empty room of Requirement 19 (no fog power change, no grain/static)
  props?: ReadonlyMap<string, PropKind>;       // Blip id → Prop_Kind, from propFor(blip.soundRef); omitted → Fallback_Prop for every light
  grainFrameIndex?: number;                    // from grainFrame(now); omitted or under Reduced_Motion → a still frame
  staticBurstStrength?: number;                // from staticBurst(now − burstStartMs); default 0
  shadow?: ShadowPlacement | null;             // from shadowFigure(...); default null
}
/** paintView now draws the Room_Shell with Doorway_Openings, the Props, the Depth_Fog and Flashlight_Cone on every
 *  alpha, then the Radio_Static, Film_Grain and Shadow_Figure; resets globalAlpha to 1. Same scene → same calls. */
export function paintView(g: ViewContext, width: number, height: number, scene: ViewScene): void;
```

`fog`, `coneFactor`, `grainFrame`, `staticBurst`, `cameraShake`, `shadowFigure` and `fearParams` take no clock and no
DOM; time is an argument and a non-finite input returns the rest value. The existing First_Person_View functions and
the flat-radar functions are unchanged. `main.ts` builds the `props` map once per frame from the same Blips it already
reads (`propFor(blip.soundRef).kind`), so `soundRadar` is still called once per frame (20.20).

### Additions for Prop placement and visibility (Requirement 20.22 to 20.35, D19)

`src/player/props.ts`: `drip`, `chime`, `speaker`, `lampBuzz` and `onAir` change to `structural: false`, so exactly
`carousel`, `phone`, `tv`, `elevator`, `door`, `mirror`, `gate`, `tape` and `stairs` are structural. One new pure
function:

```ts
/** The frozen PropSpec of a Prop_Kind (the same object propFor returns for any soundRef of that kind); an unknown
 *  kind gives the fallback spec. Pure; never throws. The painter reads `structural` and `danger` through it. */
export function kindSpec(kind: PropKind): PropSpec;
```

`src/player/visualizer.ts`:

```ts
import { kindSpec, type PropKind } from './props.ts';

export const SELF_M = 0.5, SELF_AHEAD_M = 1.5, CAROUSEL_AHEAD_M = 4;            // 20.24, 20.30
export const PROP_FOG_MAX_M = 8, PROP_ALPHA_FLOOR = 0.35;                       // 20.25, 20.26
export const PROP_MIN_FRAC = 0.14, PROP_REF_DEPTH_M = 3, PROP_MAX_FRAC = 0.6;   // 20.27
export const EDGE_FRAC = 0.2, EDGE_W_FRAC = 0.25, EDGE_BASE = 0.8, EDGE_INSET_FRAC = 0.02; // 20.23
export const EDGE_STEP_FRAC = 0.08, EDGE_MAX_SLOT = 5, BELOW_FOOT_SCALE = 0.5;  // 20.23, 20.33

export type PropRule = 'room' | 'self' | 'below' | 'floor' | 'source';
export interface PropAnchor {
  id: string; kind: Exclude<PropKind, 'fallback'>;
  p: Vec3;            // Listener_Space at the true facing
  rule: PropRule;
  base: boolean;      // true: p is the bottom of the box (rules room, self, below, floor)
  below: boolean;     // true only for rule 'below': steps going down from the floor line
  fixedYaw: boolean;  // true only for rule 'self': projected at yaw offset 0
  alpha: number;      // the light's shown alpha before fog (a0)
}
/** Prop_Anchors for one frame (20.24, 20.29, 20.30, 20.33): one per light whose id `props` maps to a drawn kind and
 *  whose point is finite, except that all carousel-kind lights of a frame with a carousel Self_Source give one 'room'
 *  anchor at (4·sin(a − f), −EYE_HEIGHT_M, −4·cos(a − f)). A non-finite facingDeg or arrivalFacingDeg counts as a
 *  relative angle of 0. Output in `lights` order. Pure; no clock. */
export function propAnchors(lights: readonly Light[], props: ReadonlyMap<string, PropKind>, facingDeg: number, arrivalFacingDeg: number): PropAnchor[];

export interface PropBox { hw: number; up: number; down: number } // metres around the draw centre
/** The box of a kind's drawProp shape; with `below`, the steps under the floor line plus the own box at
 *  BELOW_FOOT_SCALE at their foot. Every value positive and finite. */
export function propBox(kind: Exclude<PropKind, 'fallback'>, below: boolean): PropBox;
/** Pixels per metre for an on-screen Prop (20.27): the box is ≥ PROP_MIN_FRAC × height at depth ≤ PROP_REF_DEPTH_M,
 *  ≤ PROP_MAX_FRAC × height always, non-increasing in depth. A non-finite size or depth counts as the far limit. */
export function propScale(kind: Exclude<PropKind, 'fallback'>, below: boolean, size: number, depth: number, width: number, height: number): number;
/** min(depth, PROP_FOG_MAX_M) for a finite depth ≥ 0; a negative depth gives 0; NaN gives PROP_FOG_MAX_M (20.25). */
export function propFogDepth(depthM: number): number;
/** clamp01(max(floored ? PROP_ALPHA_FLOOR × placeAlpha : 0, a0 × fogF × coneF)) (20.26). Non-finite inputs count as 0. */
export function propShownAlpha(a0: number, fogF: number, coneF: number, floored: boolean, placeAlpha: number): number;

export interface PropPlacement {
  id: string; kind: Exclude<PropKind, 'fallback'>;
  mode: 'screen' | 'edge';
  side: 'left' | 'right' | null;  // null on screen
  x: number; centreY: number; k: number; // draw centre in canvas pixels, pixels per metre
  box: PropBox; below: boolean;
  fogDepthM: number;              // propFogDepth of the projected depth (screen) or of the anchor's h (edge)
  alpha: number;                  // propShownAlpha
}
/** Screen or Edge_Silhouette placement of every anchor (20.22, 20.23, 20.27, 20.28): on screen when the anchor
 *  projects with x in [0, width], with the box shifted vertically inside the canvas; else an Edge_Silhouette on the
 *  side of the rotated x (x = 0 → right), EDGE_FRAC × height tall (less only if wider than EDGE_W_FRAC × width), base
 *  at EDGE_BASE × height, in a side slot. Every
 *  box inside the canvas. Order: on-screen far to near, then the edge ones. A view with no positive size → []. */
export function propPlacements(anchors: readonly PropAnchor[], view: ViewParams, fogPow: number, placeAlpha: number): PropPlacement[];

/** ViewScene gains one optional field. With it (and `props`), paintView draws the Props from propPlacements;
 *  without it, the Props draw exactly as task 25.7 did. */
export interface ViewScene {
  /* …existing fields… */
  placement?: { facingDeg: number; arrivalFacingDeg: number };
}
```

`src/player/main.ts` view state:

```ts
/** The Arrival_Facing (20.31): s.facingDeg when the view took in the current node. Set by resetView and by viewStep
 *  on a nodeId change; a turn does not change it. */
let arrivalFacingDeg = 0;
```

### `src/player/visualizer.ts` additions for the flat radar (Requirement 9), superseded by D11

Kept for the record only; not built.

```ts
export const PAD = 0.12;              // was 0.08 (D3): a rim mark with its glow stays inside the canvas
export const TRAIL_MS = 700;          // a Trail point's lifetime
export const TRAIL_SPACING_MS = 80;   // minimum gap between a moving mark's Trail points
export const TRAIL_SHARE = 0.45;      // a Trail point's birth alpha, as a share of the mark's alpha
export const TRAIL_DOT = 0.7;         // a Trail dot's radius, as a share of a mark dot
export const STILL_TRAIL_SAMPLES = 8; // extra soundRadar samples for the Reduced_Motion still tail

export interface RadarGeometry { cx: number; cy: number; radius: number; dot: number; glow: number }
/** Centre, rim radius R = (min(w,h)/2)(1 − PAD), dot = max(1, R·DOT_SCALE), glow = dot·GLOW_SCALE; null when R is not
 *  a positive finite number. A rim mark with its glow reaches R + glow ≤ min(w,h)/2 (9.5). */
export function radarGeometry(width: number, height: number): RadarGeometry | null;

export interface TrailPoint { id: string; x: number; y: number; ageMs: number; alpha0: number } // unit radar coords
/** Ages points by dtMs (negative/non-finite → 0), drops those at TRAIL_MS or older, adds a point for each id in
 *  `moving` whose newest point is missing or at least TRAIL_SPACING_MS old. alpha0 = clamp01(mark.alpha)·TRAIL_SHARE. */
export function trailStep(prev: readonly TrailPoint[], marks: readonly Mark[], moving: ReadonlySet<string>, dtMs: number): TrailPoint[];
/** p.alpha0 × (1 − p.ageMs / TRAIL_MS), clamped to [0, 1]; monotone non-increasing in ageMs. */
export function trailAlpha(p: TrailPoint): number;
/** The still tail for Reduced_Motion: samples[k] are the marks TRAIL_SPACING_MS·(k+1) before the snapshot; a point
 *  per id in `moving`, aged (k+1)·TRAIL_SPACING_MS. Built once per snapshot, never per frame (9.7). */
export function stillTrail(samples: readonly (readonly Mark[])[], moving: ReadonlySet<string>): TrailPoint[];
/** The ids of the Blips whose `moving` is true. */
export function movingIds(blips: readonly RadarBlip[]): Set<string>;

/** RadarContext gains moveTo, lineTo and closePath for the Degree_Ticks and the Listener_Head chevron. */
export interface RadarContext { /* …existing… */ moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; closePath(): void }
/** Draws the scope (Range_Rings, Degree_Ticks, Listener_Head), then the Trail, then the marks; empty marks draw only
 *  the scope (9.2, 9.10). Brightness comes only from constant scope alphas, trailAlpha and mark alpha. */
export function paintRadar(g: RadarContext, width: number, height: number, marks: readonly Mark[], trail?: readonly TrailPoint[]): void;
```

`blipMarks`, `fadeMarks`, `Mark`, `MAX_DISTANCE_M`, `FADE_MS`, `RING_COLOUR` and `MARK_COLOUR` do not change.

### `src/player/i18n.ts` additions (one key set per locale)

`onAir` ("ON AIR" / "AL AIRE"), `move` ("Move" / "Moverse"), `waysYouKnow` ("Ways you know" / "Caminos que conoces"),
`navForward`, `navLeft`, `navRight`, `navAct`, `navBack`, `navListen` (the six Navigation_Button labels), and
`lockedSuffix` (", locked" / ", bajo llave"). English and Spanish, matching the existing `UI` shape.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially
a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications
and machine-verifiable correctness guarantees.*

These properties cover the input-varying logic this spec adds. Properties 7 and 9 belonged to the flat radar and are
superseded by D11; their numbers are kept so references stay readable. Property 8 is adapted to the
First_Person_View. Properties 10 to 14 are new for Requirement 19, Property 15 was added at checkpoint 3 (D14),
Properties 16 to 20 are new for Requirement 20 (Haunted_Scenery), and Properties 21 to 25 are new for the "Props
always visible" change (Requirement 20.22 to 20.35, D19). The rest of the spec is CSS, markup and
accessibility, which the Testing Strategy covers with hygiene example tests, contrast checks and e2e; those are not
property-based (a stylesheet is not a function over inputs). Requirement 2.10 asks for property tests over Exit_Direction
(Property 2), the Known_Exit set with the Maze case (Properties 1 and 3, and the Maze example) and the Map_Projection
with Tower floors stacked and unvisited never drawn (Properties 5 and 6), the View_Projection (Properties 10 and 11),
the Doorway_Frame placement (Property 12, plus the 16-pair unit table), the motion bounds (Property 13, and Property 15
for the doorway cross-fade) and the Trail fade (Property 8); all are present.

### Property 1: The Known_Exit set never exceeds what the Engine named, and resets on a node change

*For all* sequences of `EngineEvent` lists folded by `knownExitsStep` over a fixed world, the resulting `ids` are a
subset of the exit ids the events carry (through `offer_options`, `announce` `sys.kind` `exit`, and `announce`
`sys.kind` `options`), hold no duplicate, keep first-named order, and contain only ids named since the last `set_scene`
to a node different from the current one; after such a `set_scene` the set belongs to the new node.

**Validates: Requirements 7.1, 7.3, 7.4**

### Property 2: Exit_Direction is the relative heading

*For all* `Heading` values `headingDeg` and `facingDeg`, `exitDirection(headingDeg, facingDeg)` equals the mapping of
`(headingDeg − facingDeg + 360) mod 360` to ahead (0), right (90), behind (180), left (270), and equals `'behind'`
exactly when `headingDeg === (facingDeg + 180) mod 360`, agreeing with the back-exit rule in `main.ts`.

**Validates: Requirements 7.5**

### Property 3: Exit_Buttons show every Known_Exit of the node and nothing more

*For all* worlds, nodes and folded Known_Exit sets, the `exitId`s that `exitButtons` returns equal the Known_Exit ids
that are exits of that node, with one button each; no button is produced for an id the Engine did not name or for an
exit of another node; each button's `locked` is true exactly when the exit's `requiresLock` is set and absent from
`state.unlocked`; each button's `direction` is `exitDirection(exit.headingDeg, state.facingDeg)`.

**Validates: Requirements 7.2, 7.4, 7.8**

### Property 4: FM_Scale position is monotone and bounded

*For all* frequencies in [88, 108], `fmPosition` returns a value in [0, 1], gives 0 at 88 and 1 at 108, and is strictly
increasing, so the three Station frequencies 88.3 < 94.7 < 101.1 map to three increasing, distinct positions with 94.7
above the midpoint and 101.1 in the upper part of the scale.

**Validates: Requirements 4.3**

### Property 5: The Visited_Map draws visited nodes only

*For all* worlds and lists of visited ids, the point ids `projectMap` returns equal the set of distinct visited ids that
are nodes of that world; no unvisited node and no unknown id produces a point; exactly the point on the current node
is marked `current` (and `facing` is non-null) when the current node is visited.

**Validates: Requirements 8.1, 8.2**

### Property 6: Tower floors stack by height

*For all* pairs of visited Tower nodes at different `y`, `projectMap` in stacked mode gives the higher-`y` node the
smaller screen `y` (drawn higher), and a node's screen `y` depends only on its `y`, so floors never cross.

**Validates: Requirements 8.5**

### Property 7: A rim Blip fits inside the canvas (superseded by Property 10)

Superseded by D11: the view has no rim and `radarGeometry` is not built. Not tested. Original text:

*For all* canvas sizes with a positive finite smaller side, `radarGeometry` returns a rim radius `R > 0` such that a
mark on the rim with its glow, `R + glow`, is at most `min(width, height) / 2`, so no rim mark, glow, Degree_Tick or
Trail point is clipped.

**Validates: Requirements 9.5**

### Property 8: The Trail only fades and never flashes (adapted to the First_Person_View)

*For all* sequences of Sound_Light lists, moving-id sets and frame intervals (including negative and non-finite ones),
every `trailStep` point's `trailAlpha` lies in [0, 1] and does not increase as the point ages; a point dropped at
`TRAIL_MS` never reappears; and a point is born dimmer than the light that spawned it, so a pixel on a Trail path
changes luminance at most once as a light passes, below the three-per-second Flash limit.

**Validates: Requirements 19.11, 19.15, 9.8**

### Property 9: The painter's brightness is bounded and input-independent (superseded by Property 14)

Superseded by D11: `paintRadar` is no longer drawn. Not tested by this spec. Original text:

*For all* mark lists and Trail lists, every drawing `paintRadar` issues uses an alpha that is either a fixed scope
constant (Range_Rings, Degree_Ticks, Listener_Head) or a value derived only from a mark's or Trail point's own alpha
(never from time or frame count), and every alpha stays in [0, 1]; drawing the same marks and trail twice issues the
same calls.

**Validates: Requirements 9.3, 9.8** (superseded)

### Property 10: The View_Projection keeps left, right, ahead and depth

*For all* finite Listener_Space points and view sizes with positive width and height, and `yawOffsetDeg = 0`:
`projectPoint` returns `null` exactly when `−z < NEAR_M`; otherwise a point with `x = 0` lands on the centre line
(`x = width / 2 + swayX`), a point with `x < 0` lands left of it and `x > 0` right of it; and for two points on the same
ray from the player, the farther one has a strictly smaller `size`. For any `yawOffsetDeg`, rotating the point with the
rotation of the View_Projection formula and projecting with offset 0 gives the same result within 1e-9.

**Validates: Requirements 19.8, 19.9, 19.10, 19.12**

### Property 11: A Blip's Listener_Space point round-trips to its azimuth, elevation and distance

*For all* Blips with finite `azimuthDeg` in (−180, 180], `elevationDeg` in (−90, 90) and `distance` > 0, the point from
`blipToListenerPoint` gives back the same azimuth (`atan2(x, −z)`), elevation (`atan2(y, hypot(x, z))`) and distance
(`hypot(x, y, z)`) within 1e-9, the formulas `soundRadar` uses.

**Validates: Requirements 19.8**

### Property 12: Doorway_Frames follow the Known_Exits and Exit_Direction

*For all* real nodes of the three Stations, folded Known_Exit sets and `facingDeg` in {0, 90, 180, 270}, the ids that
`doorways` returns are exactly the Known_Exit ids that are exits of that node (none while `known.nodeId` differs), each
`dir` equals `exitDirection(exit.headingDeg, facingDeg)`, `slot` runs 0 to `of − 1` inside each direction, and, with
offset 0, the centre of every left `doorwayQuad` projects into the left half of the view, every right one into the
right half, a single ahead one onto the centre line, and several ahead ones in slot order from left to right,
symmetric about the centre line.

**Validates: Requirements 19.5, 19.6, 19.7, 7.2, 7.5**

### Property 13: Pan, Walk_Motion, Idle_Sway and Light_Flicker are bounded and slower than the Flash limit

*For all* angles, ids, times and elapsed times (including negative and non-finite ones): `shortestDelta` is in
(−180, 180]; `panStep` stays on the short arc between `fromDeg` and `toDeg`, moves monotonically, and equals `toDeg` for
`elapsedMs ≥ PAN_MS`; `walkStep` gives `gridShiftM` in [0, `GRID_M`] and `placeAlpha` in [0, 1], both non-decreasing in
elapsed time and never below the value at `startT`; `idleSway` gives `|dx|` and `|dy|` at most the amplitude and is
periodic with period `SWAY_PERIOD_MS`; `flicker` stays in [1 − `FLICKER_DEPTH`, 1] and, sampled every 10 ms over any 1 s
window, has at most one local minimum.

**Validates: Requirements 19.12, 19.13, 19.14, 19.15**

### Property 14: Sound_Lights grow and brighten with nearness and gain, and the painter stays bounded

*For all* Blips in front of the player: along one direction, `lightRadius` of the projected `size` and `lightAlpha` do
not increase as `distance` grows, and `lightAlpha` does not decrease as `gain` grows. *For all* scenes drawn through a
recording fake `RadarContext`, every alpha the painter sets is in [0, 1], and painting the same scene twice issues the
same calls.

**Validates: Requirements 19.9, 19.15, 9.8**

### Property 15: Doorways cross-fade once during a Pan, and the Floor_Grid maps onto itself under a quarter turn

*For all* Pan elapsed times (including negative and non-finite ones), `panDoorFade` gives `oldAlpha` and `newAlpha` in
[0, 1] with a sum of 1; over any increasing sequence of elapsed times each of them changes direction at most once (in
fact `oldAlpha` never rises and `newAlpha` never falls), so no doorway Flashes; and every alpha `paintView` sets while
drawing an old and a new doorway set for that elapsed time is in [0, 1], with frames at most `DOOR_ALPHA`. *For all*
view sizes, sways and yaw offsets `d`, the Floor_Grid segments drawn at `d` and at `d ± 90` with `gridShiftM = 0` are the
same set of screen segments with the same alphas (within rounding), so the grid does not jump when a Pan starts.

**Validates: Requirements 19.3, 19.5, 19.12, 19.15**

### Property 16: Fear_Params are bounded and monotone in the Fear_Level

*For all* numbers given as the level (including fractions, out-of-range and non-finite values), `fearParams(level)`
first clamps the level to 1, 2 or 3 as `clampLevel` does, and returns fields all within their fixed bounds; and *for
all* levels `a < b` in {1, 2, 3}, no field falls from `a` to `b` except that `swayPeriodMs` does not fall either (it is
non-decreasing, a slower breathing), and `flickerHz` is at most 2, below the Flash limit.

**Validates: Requirements 20.8, 20.9, 20.10**

### Property 17: The fear flicker and the Film_Grain never flash

*For all* Fear_Levels and times, the fear flicker `fearDim(fearParams(level), t)`, sampled every 10 ms over any closed
1 second window, stays in [1 − `flickerDepth`, 1] and changes direction at most `2 × flickerHz` times (at most 4 at
level 3, so at most two full cycles), and `grainFrame`, sampled every 10 ms over any closed 1 second window, takes at
most three distinct values (at most 2 changes, with `GRAIN_FRAME_MS` = 500), so neither the flicker nor the
Film_Grain changes luminance more than three times in any 1 second window.

**Validates: Requirements 20.16**

### Property 18: The Static_Burst rises and falls once and respects the cooldown

*For all* elapsed times (including negative and non-finite ones), `staticBurst` returns a value in [0, 1] that is 0
outside [0, `BURST_MS`] and rises to a single peak then falls back to 0 inside it (one rise-and-fall, two direction
changes); and for any sequence of burst start times at least `BURST_COOLDOWN_MS` apart, the summed burst strength over
any 1 second window changes direction at most twice, below the three-per-second Flash limit.

**Validates: Requirements 20.13, 20.14, 20.16**

### Property 19: The Shadow_Figure appears only at level 3, is deterministic, and clears on a turn or step

*For all* states `(nodeId, visitedCount, facingDeg)`, levels and motion flags, `shadowFigure` returns `null` whenever
the level is not 3 or motion is off; the same arguments always return the same result (no `Math.random`); and whenever
it returns a placement, changing `facingDeg` or `nodeId` to any other value that the hash does not also select returns
`null`, so the figure does not survive a turn or a step. The share of eligible states that show it is at most
`shadowChance`.

**Validates: Requirements 20.11, 20.12**

### Property 20: The Camera_Shake is bounded and settles

*For all* elapsed times (including negative and non-finite ones) and amplitudes, `cameraShake` returns `dx` and `dy`
with `|dx|` and `|dy|` at most the amplitude, returns a zero offset for an elapsed time at or past `SHAKE_MS` and for a
non-finite input, and its magnitude does not grow with elapsed time past the first frames, so the shake is a bounded
one-shot that settles within 300 ms.

**Validates: Requirements 20.15**

### Property 21: Every Prop is placed on screen or as an Edge_Silhouette on its source's side

*For all* light lists (with finite and non-finite points and any alphas), Prop_Kind maps, `facingDeg`,
Arrival_Facings and views with a positive size and any yaw offset, `propPlacements(propAnchors(...))` returns exactly
one placement per light that has a drawn Prop_Kind and a finite point (except a straight-behind non-carousel light, see below), except that the carousel-kind lights of a frame
with a carousel Self_Source give exactly one placement together, and no placement for a fallback or unmapped light.
Every placement is either on screen, with its anchor projecting at an x in [0, width] and its whole box inside
[0, height], or an Edge_Silhouette, with an anchor that does not project or projects outside [0, width], `side`
`'left'` exactly when the anchor's rotated x is negative (`'right'` for x > 0; a straight-behind anchor with |x| below `EDGE_BEHIND_EPS_M` gets no placement unless its rule is `room`, which gets `'right'`), a box height of at most
`EDGE_FRAC × height`, equal to it within 1e-9 whenever that height keeps the box width at most `EDGE_W_FRAC × width`,
and its whole box inside the canvas.

**Validates: Requirements 20.5, 20.22, 20.23, 20.28, 20.34**

### Property 22: The fog depth is clamped and Structural_Props, the ON AIR lamp and the lampBuzz Prop keep the alpha floor

*For all* finite depths `d ≥ 0`, `propFogDepth(d)` equals `min(d, 8)`, is at most 8 and does not fall as `d` grows.
*For all* inputs of Property 21 with any Fear_Params and `placeAlpha` in [0, 1], every placement's alpha is in
[0, 1]; the alpha of a Structural_Prop, `onAir` or `lampBuzz` placement is at least `0.35 × placeAlpha`; and for one light moved
along one ray in front of the player, the alpha of its on-screen placement does not rise as its depth grows.

**Validates: Requirements 20.2, 20.25, 20.26**

### Property 23: Floor-standing Props have their base on the floor plane

*For all* lights and Prop_Kind maps, every anchor with rule `room`, `self`, `below` or `floor` has `p.y` equal to
`−EYE_HEIGHT_M` and `base` true; a `floor` or `below` anchor keeps the light's x and z; a `self` anchor is exactly
`(0, −EYE_HEIGHT_M, −1.5)` with `fixedYaw` true; `below` is true exactly for a light below the floor plane that is not
a Self_Source and not part of a room carousel; and a light that is not a Structural_Prop, not a Self_Source and not
below the floor keeps its point unchanged with rule `source`. Every Structural_Prop light gets a rule other than
`source`.

**Validates: Requirements 20.24, 20.29, 20.33**

### Property 24: A near Prop is at least 14 % of the canvas height, and no Prop grows as it moves away

*For all* drawn Prop_Kinds, both `below` values, canvas sizes with positive width and height, and depths, the box
height `propScale(...) × (up + down)` is at least `0.14 × height` for a depth in [`NEAR_M`, 3] with the projected
size `f / depth`, is at most `0.6 × height` for every depth, and does not rise as the depth grows.

**Validates: Requirements 20.27**

### Property 25: The carousel stands still in the room

*For all* frames with a carousel Self_Source and any number of other carousel-kind lights at any points (any orbit
phase of the bells, any time), and for all `facingDeg` and Arrival_Facings, `propAnchors` returns exactly one carousel
anchor, at `(4·sin(a − f), −EYE_HEIGHT_M, −4·cos(a − f))` within 1e-9, whatever the other carousel lights' points
are; and turning it back by `facingDeg` gives the same room point for every `facingDeg`, so the carousel turns with
the room and not with the bells.

**Validates: Requirements 20.30, 20.32**

## Error Handling

The engine, routing and phase code already handle game errors (missing clips, failed `localStorage`, a failed Station
switch, unknown events). This spec adds only view code, and keeps every path defensive so a drawing glitch never breaks
play, which stays possible with no screen.

| Situation | Handling | Requirement |
|---|---|---|
| A malformed or unknown value in `s.events` while folding the Known_Exit set | `knownExitsStep` reads only the three known shapes and ignores anything else, as `routeEvents` already does; the set is unchanged | 7.1 |
| A Known_Exit id that is no longer an exit of the node (stale data) | `exitButtons` keeps only ids that are real exits of the current node, so no button points nowhere | 7.2 |
| A non-finite or unexpected `headingDeg`/`facingDeg` | `exitDirection` snaps to the nearest quarter and returns `'ahead'` for a non-finite input; never throws | 7.5 |
| `visited` holds an unknown id, a duplicate, or is empty | `projectMap` drops unknown ids and duplicates and returns an empty model for empty `visited`; `renderMap` then clears the SVG | 8.1, 8.2 |
| A zero-size or not-yet-laid-out canvas | `paintView` clears and draws nothing when width or height is not a positive finite number; the game is unaffected | 19.20 |
| The radar canvas, its 2D context or the `AudioContext` is missing | the draw returns false and the loop stops, as today; the Trail, lights, Pan and Walk_Motion reset cleanly | 9.6, 9.9, 19.17 |
| A Blip with a non-finite `azimuthDeg`, `elevationDeg` or `distance`, or a point behind or too close to the player | `blipToListenerPoint` or `projectPoint` returns `null`, and that Sound_Light or Trail point is skipped for the frame | 19.10 |
| A Doorway_Frame corner does not project (only possible during a Pan) | that frame is skipped for that frame; the next frames draw it once it is in front again. The old doorway set of D14 keeps the frames that were on screen before the turn, so the first frame of a Pan loses none | 19.5, 19.12 |
| The current node is missing from the world, or has no Known_Exit (an ending node included) | `doorways` returns an empty list; the view draws the Floor_Grid, the Horizon_Line and any Sound_Lights | 19.20 |
| A non-finite time, angle or elapsed time reaches a motion function | `panStep` returns `toDeg`, `walkStep` returns the end state, `idleSway` returns 0 offset, `flicker` returns 1 | 19.12 to 19.14 |
| Several turns or walks arrive within one Pan or Walk_Motion | a new Pan starts from the current Shown_Facing; a new Walk_Motion continues from the current `t`; nothing jumps or restarts | 19.12, 19.13, 19.15 |
| `#fm-scale`, `#visited-map` or a pad button is missing from the DOM (a bad edit) | each builder guards its lookup and returns; the game still runs, and the hygiene test catches the missing element in CI | 4.1, 6.1, 8.1 |
| `@property` or the `content: … / ""` glyph syntax is unsupported | the declaration is dropped; the Magic_Eye shows its angle as a step and a pad key shows its text with no glyph | 5.5, 6.6 |
| `prefers-reduced-motion` unknown to the browser | the CSS media query simply does not match (motion stays on in CSS); `main.ts` already treats a missing `matchMedia` as motion off | 9.7 |
| The Display_Font file fails to load | `font-display: swap` keeps the serif stack; no text is lost | 18.7 |
| A browser in forced-colors mode | the Intensity_Knob falls back to the native slider (`@media (forced-colors: active)`); every control stays operable | 5.1 |
| D19: a non-finite `facingDeg` or `arrivalFacingDeg` in `placement` | `propAnchors` uses a relative angle of 0, so the room carousel stands 4 m straight ahead; never throws | 20.30 |
| D19: a light with a non-finite point, or with a `fallback` or unmapped kind | `propAnchors` skips it; a fallback light stays the 19.8 Sound_Light and still draws nothing behind the player | 20.4, 20.5, 19.10 |
| D19: several carousel-kind lights in a frame with a carousel Self_Source | one `room` anchor, with the first such light's id and the largest of their alphas | 20.30 |
| D19: more Edge_Silhouettes on one side than slots | slots past `EDGE_MAX_SLOT` share the last slot, so no box leaves the canvas (they may overlap) | 20.23 |
| D19: a Prop box taller than the canvas allows | `propScale` caps the box at `PROP_MAX_FRAC × height`, so the vertical shift always fits it inside | 20.27, 20.28 |
| D19: an Edge_Silhouette wider than the canvas allows | its scale drops so the box is at most `EDGE_W_FRAC × width` wide | 20.23 |
| D19: `placement` omitted, or a view with no positive size | Props draw as task 25.7 did; with no positive size `propPlacements` returns `[]` and the painter only clears | 20.3, 19.20 |

No new code throws on bad input; every pure function returns a safe default, matching the engine's "never break the
invariant" style.

## Testing Strategy

Dual approach: fast-check properties for the input-varying pure logic, and example-based unit, hygiene, contrast and
e2e tests for concrete behavior, structure and looks. No new runtime dependency; fast-check and Vitest are already dev
dependencies, and `npm test` and `CHROME=/usr/bin/google-chrome-stable npm run e2e` must stay green with every change
(2.9).

### Property-based tests (`test/radio-visual.properties.test.ts`, new)

fast-check, at least 100 runs each (`fc.assert(fc.property(...), { numRuns: 100 })` or more), one test per property,
each tagged with a comment:

```
// Feature: radio-visual-polish, Property 1: The Known_Exit set never exceeds what the Engine named, and resets on a node change
```

| Property | Generators | Oracle |
|---|---|---|
| 1 | random lists of events built from a real world's exit ids: `offer_options`, `announce` exit, `announce` options, `set_scene` to any node, and noise events | fold, then compare `ids` to the union named since the last differing `set_scene`; subset, no duplicates, order |
| 2 | `fc.constantFrom(0, 90, 180, 270)` for both angles, plus a few non-`Heading` and non-finite values | the mod formula and the `main.ts` back-rule equality |
| 3 | a real world node, a folded Known_Exit set, random `facingDeg` and `unlocked` subsets | button ids = named ∩ node exits; `locked` and `direction` match |
| 4 | `fc.double({ min: 88, max: 108 })` pairs | range [0,1], endpoints, strict monotonicity; the three Stations distinct and ordered |
| 5 | random subsets (with duplicates and unknown ids) of a real world's node ids as `visited`, a current id, a facing | point ids = distinct visited ∩ nodes; current flag; no unvisited point |
| 6 | random subsets of Tower node ids at distinct `y` | screen-y order is the reverse of node-y order; screen-y a function of y only |
| 7 | superseded by D11, not tested | none |
| 8 | sequences of Sound_Light lists with Listener_Space points, `moving` sets and `dtMs` in 1..100 (and some negative/non-finite) | each point's `trailAlpha` in [0,1] and non-increasing in age; dropped points do not return; birth alpha < light alpha |
| 9 | superseded by D11 (Property 14 replaces it), not tested | none |
| 10 | finite Listener_Space points (`fc.double` per axis, `noNaN`), view sizes from `fc.integer({ min: 1, max: 4000 })`, a distance factor > 1 for the same-ray pair, any `yawOffsetDeg` | `null` exactly when `−z < NEAR_M`; centre, left and right by the sign of `x`; strictly smaller `size` farther on a ray; yaw offset equals pre-rotation |
| 11 | `azimuthDeg` in (−180, 180], `elevationDeg` in (−89, 89), `distance` in (0.01, 50] | `atan2`, `hypot` give back the inputs within 1e-9 |
| 12 | a real node from `story/*.json`, a random subset of its exit ids (plus foreign ids) folded as a Known_Exit set, `facingDeg` from `fc.constantFrom(0, 90, 180, 270)`, sometimes a `known.nodeId` of another node | ids = known ∩ node exits (empty for another node); `dir` = `exitDirection`; slots 0..of−1; projected quad centres on the right side, ahead ones in slot order and symmetric |
| 13 | angles, ids (`fc.string`), times and elapsed times from `fc.double` including negative, `NaN` and `Infinity`, amplitudes in [0, 8] | the bounds and monotonicity of Property 13; flicker sampled every 10 ms over a random 1 s window has at most one local minimum |
| 14 | Blips along one random direction with increasing distance, random gains; random `ViewScene`s (sometimes with `doorFade` and `oldDoorways`, D14) through a recording fake `RadarContext` | radius and `lightAlpha` non-increasing in distance, `lightAlpha` non-decreasing in gain; every alpha in [0,1]; same calls on a repeat |
| 15 | Pan elapsed times from `fc.double` in [−100, PAN_MS + 100] plus any double, turns of ±90, random old and new doorway lists, `placeAlpha` in [0, 1]; view sizes in [50, 2000], yaw offsets in [−180, 180], sways within `SWAY_PX` | `panDoorFade` in [0,1] with sum 1; at most one change of direction per share over sorted times; drawn alphas in [0,1], frames ≤ `DOOR_ALPHA`; grid segments at `d` and `d ± 90` match within 1e-6 (relative) with equal alphas |
| 16 | any `fc.double` as the level (fractions, out of range, `NaN`, `±Infinity`), and the pairs (1,2), (1,3), (2,3) | `fearParams` clamps the level; every field within its bound; no field falls as the level rises; `swayPeriodMs` non-decreasing; `flickerHz` ≤ 2 |
| 17 | Fear_Levels from `fc.constantFrom(1, 2, 3)`, a random closed 1 s window start from `fc.double` (0 to 1e7 ms), `fearDim(fearParams(level), t)` and `grainFrame(t)` sampled every 10 ms over the window | `fearDim` in [1 − `flickerDepth`, 1] with direction changes ≤ `2 × flickerHz`; `grainFrame` takes ≤ 3 distinct values in the window |
| 18 | elapsed times from `fc.double` including negative, `NaN`, `Infinity`; sequences of start times ≥ `BURST_COOLDOWN_MS` apart | `staticBurst` in [0, 1], 0 outside [0, `BURST_MS`], one peak inside; summed bursts change direction ≤ 2 per 1 s window |
| 19 | `nodeId` (`fc.string`), `visitedCount` (`fc.nat`), `facingDeg` from `fc.constantFrom(0, 90, 180, 270)` plus any double, levels, motion flags | `null` unless level 3 and motion on; same args → same result; a different `facingDeg`/`nodeId` not also selected → `null`; selected share ≤ `shadowChance` + tolerance |
| 20 | elapsed times from `fc.double` including negative, `NaN`, `Infinity`; amplitudes in [0, 12] | `|dx|, |dy| ≤ amp`; 0 at or past `SHAKE_MS` and for non-finite; magnitude does not grow after the first frames |
| 21 | 0 to 8 lights with points from `fc.double` per axis in [−15, 15] (some `NaN`), alphas in [0, 1]; a Prop_Kind map over `fc.constantFrom` of every kind including `fallback` and missing ids; sometimes a carousel light with `h < SELF_M`; `facingDeg` and Arrival_Facing from {0, 90, 180, 270} plus any double; views of width and height in [50, 2000] with any `yawOffsetDeg` in [−180, 180] and sways within `SWAY_PX` | one placement per drawn-kind finite light (one in total for a room carousel), none for fallback or unmapped; on screen: anchor x in [0, width] and box in [0, height]; edge: anchor does not project or x outside, side by the sign of the rotated x, no placement for a straight-behind anchor unless rule `room` (right), box height ≤ `EDGE_FRAC × height` and equal to it when the width allows, box inside the canvas |
| 22 | depths from `fc.double({ min: 0, max: 100 })`; the inputs of row 21 with Fear_Params of levels 1 to 3 and `placeAlpha` in [0, 1]; one light moved along a random ray in front at increasing depths | `propFogDepth` = min(d, 8), ≤ 8, non-decreasing; every alpha in [0, 1]; Structural_Prop, `onAir` and `lampBuzz` alpha ≥ 0.35 × `placeAlpha`; on-screen alpha non-increasing along the ray |
| 23 | lights as in row 21, with y in [−6, 4] so some are below the floor plane, every Prop_Kind | `p.y = −EYE_HEIGHT_M` and `base` for rules room, self, below, floor; floor and below keep x and z; self is (0, −1.6, −1.5) with `fixedYaw`; `below` iff below the floor and not self or room; other lights keep their point with rule `source`; no Structural_Prop with rule `source` |
| 24 | every drawn Prop_Kind, `below` true and false, widths and heights in [50, 2000], depths from `fc.double({ min: NEAR_M, max: 30 })` with size `f / depth` | box height ≥ 0.14 × height for depth ≤ 3; ≤ 0.6 × height always; non-increasing as depth grows |
| 25 | one carousel light with `h < SELF_M` plus 0 to 3 carousel lights at random points (orbit phases from `fc.double` on a circle of radius in [0, 6]), `facingDeg` and Arrival_Facing from `fc.double` | exactly one carousel anchor at (4·sin(a − f), −1.6, −4·cos(a − f)) within 1e-9, the same for every set of other carousel points; rotated back by `facingDeg` it is the same room point for every `facingDeg` |

### Unit tests (`test/radio-visual.units.test.ts`, new, and additions to `test/player-units.test.ts`)

- `fmPosition` at 88, 88.3, 94.7, 101.1, 108 to two decimals; `NaN`; clamping below 88 and above 108. `fmTicks` list
  and the five labelled ticks.
- `exitDirection` table for all 16 `Heading` pairs, plus `NaN`.
- `knownExitsStep`: empties on a `set_scene` to a different node; keeps the set on a `set_scene` to the same node (the
  `listen`/`act` case); the Maze start example (empty at `m_entrance`, then `{ in }` after facing it); first-named
  order with a duplicate.
- `exitButtons`: the Tower lobby `front_door` is locked with the "…, locked" accessible name until `keypad` is in
  `unlocked`, then operable and unlocked; ids outside the node are dropped.
- `projectMap`: the Tower with `f6_landing`, `f5_landing`, `f4_landing` stacks 6 above 5 above 4; the Maze plan with
  `m_entrance` and `m_hall`; a single visited node at the centre; an empty model for empty `visited`.
- (Superseded by D11: the `radarGeometry` and new `paintRadar` scope examples are not written. The existing
  `paintRadar` examples of `haunted-radio-ui` task 7.2 in `test/player-units.test.ts` stay unchanged.)
- `doorways` at all 16 pairs of exit `headingDeg` and `facingDeg` (0, 90, 180, 270 each): `dir` is ahead, right, behind
  or left as the relative heading says, on a one-exit fake node; a real node with two exits in one direction gives
  slots 0 and 1; an id that is not a Known_Exit gives no doorway; `doorwayQuad` is `null` for behind.
- `projectPoint` examples: `(0, 0, −5)` lands on the centre line; `(−1, 0, −5)` left and `(1, 0, −5)` right of it;
  `(0, 0, 1)` and `(0, 0, −0.05)` give `null`; `yawOffsetDeg = 30` (view turned right) moves `(0, 0, −5)` left of the
  centre line.
- Motion examples: `panStep` at 0, 200 and 400 ms for a +90 and a −90 turn and for 350 to 10 degrees across 0;
  `walkStep` at 0, 300 and 600 ms and with a `startT` of 0.5; `idleSway` at 0 and a quarter period; `flicker` at 0 and
  half its period.
- `paintView` on the recording fake context: an empty scene draws grid lines and one Horizon_Line; a scene with a
  behind doorway draws one Behind_Arrow; a scene with lights draws a glow and a core per light; `globalAlpha` ends at 1.
  The first frame of a 90 degree turn (new set at offset −90 and share 0, old set at offset 0 and share 1) still draws
  the old doorway frames and as many grid segments as at rest (D14).
- `panDoorFade` at 0, `PAN_MS / 2`, `0.75 × PAN_MS`, `PAN_MS`, a negative and a non-finite elapsed; sampled every 10 ms
  it is monotone, in [0, 1] and sums to 1 (D14).
- `trailStep` adds, ages and drops points; `stillTrail` ages points by sample index; `movingIds` picks the `moving`
  Blips; `fadeLights` keeps the last point of a vanished light while it fades.
- The Control_Pad mapping, read from `index.html` as text: six `#pad button[data-key]`, and `keyToAction` of each key
  gives `forward`, `turn_left`, `act`, `turn_right`, `back`, `listen` in DOM order; none maps to `talk_start`.
- Prop_Table coverage: for every `soundRef` in `story/tower.json`, `story/maze.json` and `story/booth.json` (read from
  the files), `propFor(soundRef).kind !== 'fallback'`; an invented `soundRef` gives `fallback`; `knownSoundRefs` holds
  no duplicate; only `onAir` has `danger` true; the `amb/*` refs are not `structural` except `amb/stairwell_breath`,
  which maps to `stairs`.
- `fearParams` examples: the three levels give the fear table; a fraction, an out-of-range value and `NaN` clamp to
  1..3; the record is frozen.
- `staticBurst` at 0, `BURST_MS / 2`, `BURST_MS`, a negative and a non-finite elapsed; `cameraShake` at 0, `SHAKE_MS`,
  past `SHAKE_MS` and non-finite, with an amplitude; `grainFrame` advances at most once per `GRAIN_FRAME_MS`.
- `shadowFigure`: `null` at levels 1 and 2 and with motion off; a known level-3 state returns a placement and the same
  one on a repeat; a state the hash does not pick returns `null`; a placement never sits over a Doorway_Opening.
  `shadowStates` lists at least one `(nodeId, facingDeg)` for the Tower at level 3 (used by checkpoint 26).
- `paintView` with the Room_Shell and fear fields on the recording fake context: walls, ceiling and back wall stroke;
  a Doorway_Opening cuts the wall lines (fewer wall segments than a closed wall); a Prop map draws its Prop shape; the
  ON AIR Prop and the Static_Burst and Shadow_Figure edge use `DANGER_ACCENT`, and no other call in `paintView` uses a non-palette
  colour (`scenery.ts` may also use BONE, NIGHT and `DANGER_ACCENT`, Requirement 19.2 as amended); `globalAlpha` ends at 1; a zero-size canvas only clears.
- Structural_Prop list (D19): `kindSpec(kind).structural` is true exactly for `carousel`, `phone`, `tv`, `elevator`,
  `door`, `mirror`, `gate`, `tape` and `stairs`; `kindSpec(propFor(r).kind)` equals `propFor(r)` for every known
  `soundRef`; an unknown kind gives the fallback spec.
- `propAnchors` examples: a Structural_Prop at (2, 0.5, −3) gives (2, −1.6, −3) with rule `floor`; a Self_Source at
  (0.2, 1, 0.1) gives (0, −1.6, −1.5) with rule `self`; a light at (0, −3, −2) gives rule `below`; the `m_carousel`
  bells at two orbit phases with the waltz give the same single carousel anchor; a non-finite Arrival_Facing gives
  the anchor straight ahead.
- `propPlacements` examples: a door at (0, −1.6, 2) (behind, x = 0) is an Edge_Silhouette on the right; one at
  (−3, −1.6, 0) is on the left; two on the left take slots 0 and 1; a floor anchor 1.5 m ahead on a 580×414 canvas is
  shifted up so its box ends at the canvas bottom; a lamp at (0.5, 2.2, −0.5) is shifted down to the top edge; a phone
  at 3 m is at least 14 % of the canvas height.
- The four checkpoint nodes (20.34). For each of `f6_landing`, `f3_landing`, `m_carousel` and `b_lobby`, build a state
  at that node with `facingDeg` equal to its Arrival_Facing (0 for all four) and the Arrival_Facing equal to it, take
  `soundRadar(world, state, t)` at t = 0, 2 and 5 s, build the lights and the `props` map as `main.ts` does, and run
  `propAnchors` and `propPlacements` on a 580×414 view (about the `#surface` box at 1280×900) and a 350×388 view
  (about the box at 390×844).
  Each node gives at least one placement with alpha ≥ 0.35 at every t and both sizes. In addition: `f6_landing` gives a
  `below` stairs placement on screen and a `tv` Edge_Silhouette on the right; `f3_landing` gives a `door`
  Edge_Silhouette on the right; `m_carousel` gives exactly one `carousel` placement, on screen near the centre line,
  at the same place for every t; `b_lobby` gives an `onAir` placement on screen with alpha ≥ 0.35 and a `phone`
  Edge_Silhouette on the right. The same nodes at facings 90, 180 and 270 (Arrival_Facing kept at 0) still give at
  least one placement each.
- `paintView` with `placement` on the recording fake context: a `below` placement draws step lines under its floor
  line; an Edge_Silhouette draws inside the canvas on its side; only `onAir` uses `DANGER_ACCENT`; every alpha is in
  [0, 1]; the same scene twice issues the same calls; without `placement` the calls equal those of task 25.7 for the
  same scene.

### Contrast checks (contrast block of `test/player-units.test.ts`, granted by Requirement 1.2)

Extend `BG` and `TEXT` so every new text surface and colour is checked at 4.5:1 and every focus outline at 3:1 (2.8):
the Cabinet stops with the Dial legend, knob labels, `.knob-scale` and `.deck-label`; `.on-air` text on both lamp
states; the Dial_Window stops with the FM numerals; the key caps with their text and direction glyph; the compass and
pad labels; the Notice card and Credits panel stops with their text; the `.lock-mark` colour is decorative (no text).
The block's own guard ("every rule that sets a `color` is listed") forces every new `color` rule into the check.

### Hygiene and markup checks (`test/radio-ui.hygiene.test.ts`, extended; granted by Requirement 1)

Each check runs on the real file (expects none) and on broken copies (expects some), as the file already does. New or
updated:

- Fixture anchors this design moves: the `skipLinkFirst` body insert → `<body data-phase="notice">`; the two Needle
  rules → the new percentages.
- `body` carries exactly `data-phase="notice"` and it equals `phaseOf(initialPhase)` from `phase.ts` (17.1, 17.2).
- `#surface` is inside `.cabinet`; `.cabinet-top`, `.silhouette`, `.phosphor`, `#visited-map` and `.needle` are
  `aria-hidden="true"` and hold nothing focusable; still exactly one `canvas.radar` (3.4, 8.6, 9.1, 9.9).
- The Dial_Window, FM_Scale (`#fm-scale`) and tiles exist; the three `.dial[data-station] .needle` rules give the
  `fmPosition`-derived percentages and are distinct (4.1, 4.3).
- Six `#pad button[data-key]`; four `.exit-cell[data-dir]` in order ahead, left, right, behind (6.1, 7.9).
- The hold (10.6, 2.5): no `[data-phase=`/`body[data-station=` rule declares `transition` or `animation`; every
  property such a rule changes has a base-rule `transition` on the same element with a delay ≥ 350 ms; the single
  Reduced_Motion block is unchanged; the `.flourish` and no-spinner-keyframe checks stay green; broken copies (a look
  rule with its own `transition`, a 100 ms delay) are reported.
- `#status` has the clip pattern and no `display:none`/`visibility:hidden`/`aria-hidden`; `#sysline` is
  `aria-hidden="true"` and not live; exactly one `aria-live` remains (14.2, 14.3).
- `#credits` is `position: fixed` with a spread box-shadow overlay and no `transition`/`animation` (13.1, 13.5).
- The warm-up keyframes are one monotone rise, played once, ≤ 2 s (12.2); the Credits gap ≥ 1 rem (12.4).
- `public/logo.svg`, `favicon.svg`, the three silhouettes and `static-grain.svg` exist, hold no `<style`, no `style=`,
  no `href`/`xlink:href`/`url(http…)` to another origin (16.1, 16.4, 11.1); every `<img>` in `index.html` is
  same-origin, `alt=""`, and `aria-hidden` (16.3). The Radio_UI source scanner over `index.html`, `src/player/*` and
  the browser adapters stays at zero findings (2.3, 2.4), including the new `main.ts` code (no `innerHTML`, no cross-
  origin URL, SVG children made with the parsed element's namespace, text via `textContent`).
- Every rule that uses `var(--display)` sets `font-size` ≥ 1.25 rem; `@font-face` appears only when the font files
  exist (18.1, 18.4).

### End-to-end (`CHROME=/usr/bin/google-chrome-stable npm run e2e`, existing harness; 2.9)

The assertions below are optional and deferred: the engine owner approved adding them to `tools/e2e/play-all.mjs`,
and the first pass skips them. The existing e2e suite runs unchanged at every visual-review checkpoint, so nothing
that passes today breaks (2.9).

Added assertions, driven through the existing script, not the keyboard shortcuts under test where parity is the point:

- Control_Pad parity: from the same state, each pad button produces the same Live_Region text as its key (6.2, 6.3).
- Exit_Buttons: in the Maze, no Exit_Button exists before the first exit announcement; clicking one moves the player
  as `go` does (7.2, 7.4, 7.7).
- One caption: during a narration, `#caption` holds the transcript, `#status` holds it too with a 1×1 box, and no
  other visible element holds it (14.1).
- Responsive: at 1280×900, 390×844 and a 1280×900 viewport at device-scale 2 (the 200 % case), `scrollWidth ≤
  innerWidth`, every control and `#caption` has a visible box inside the viewport, and the Tab-order id sequence is
  identical (15.1, 15.2, 15.3).
- Reduced_Motion emulated: every visible element's computed animation is none and transition-duration is 0 s, in the
  notice, loading, speaking, listening, waiting, ending and credits phases (2.5, 10.7, 7.1).
- Credits overlay: open from the radio, the heading has focus, the panel is inside the viewport at 1280×900 and
  640×450, Tab stays inside, and closing restores focus (13.1, 13.2).

### Visual-review checkpoints

The `visual-review` skill runs at the end of each delivery group (`npm run dev`, then the Playwright MCP, captures at
1280×900 and 390×844, judged against `visual-design.md` and `accessibility.md`). Every checkpoint, 1 to 4, also runs
`npm test` and the existing e2e suite with `CHROME=/usr/bin/google-chrome-stable npm run e2e`, and both pass (2.9):

- Checkpoint 1 (group 1): the Notice card in English and Spanish, the Cabinet at rest, the Dial with the Needle on each
  Station, the one visible caption, the phone layout.
- Checkpoint 2 (group 2): the Control_Pad, Exit_Buttons in each direction including a locked exit.
- Checkpoint 3 (group 3): the First_Person_View on each Station (Tower, Maze, Booth); a turn (one capture mid-Pan and
  one after); a walk (one capture during the Walk_Motion and one after); the Maze bells with their Trail; the view in
  its 390×844 box; the caption above the fold at 1280×900; each Station silhouette.
- Checkpoint 4 (group 4): the speaking, listening, loading and ending looks; the Intensity_Knob at each level; the
  Visited_Map; the Credits overlay; an ending screen; the First_Person_View at 390×844; the full capture list for the
  demo video.
- Checkpoint 26 (group 5, Haunted_Scenery): the Tower 6th floor (`f6_landing`, the stairwell breath Prop and the
  stairs-down Doorway_Opening), the Tower stairs (`f3_landing`, the stairs-down Doorway_Opening descending into the
  dark), the Maze carousel (`m_carousel`, the turning carousel Prop), the Booth front desk (`b_lobby`, the ringing
  phone and the ON AIR lamp in the Danger_Accent); one at Intensity 3 with the Shadow_Figure (knob at 3, at a
  `(nodeId, facingDeg)` from `shadowStates`); and one with `prefers-reduced-motion` on. All at 1280×900, with the
  caption above the fold checked on each Station's first scene. The owner confirms the Scare definition (Open
  Question 10) and the Props-that-look-like-exits reading (Open Question 11).
- Checkpoint 26b (re-run of checkpoint 26 after D19, tasks 25.16 to 25.27): the same captures, and each of
  `f6_landing`, `f3_landing`, `m_carousel` and `b_lobby` shows at least one Prop at its Arrival_Facing (the stairwell
  steps going down and the `tv` at the right edge; the `door` at the right edge; one carousel standing ahead; the ON
  AIR lamp and the `phone` at the right edge). One extra capture at `m_carousel` after one turn shows the carousel
  moved with the room. The owner confirms the Edge_Silhouette reading (Open Question 11) and the music box reading
  (requirements "Resolved during analysis" item 32).

Captures stay out of the repository (they are scratch output).
