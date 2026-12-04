# Requirements Document

## Introduction

This spec is the visual polish of the Dead Air (La Hora Muerta) front end. Today the game is a black page: a stacked
form, a faint ring with two dots, and the scene text shown twice. The goal is a haunted 1940s tube radio that is
beautiful, readable and navigable by sight, mouse and touch, while the game stays fully playable with no screen.

This spec changes how the Radio_UI looks and how a sighted, mouse or touch player drives it. It does not change the
Engine, the story graph, the audio graph, the proxy or any Intent or Engine_Event. Every requirement of
`haunted-radio-ui` (the behavior contract of the same front end) stays true. This spec reuses that spec's Glossary
terms and, on each new requirement, names the `haunted-radio-ui` requirements it must keep. Where this spec adds an
on-screen control, that control sends exactly the Intents the keyboard and touch already send, and the Live_Region
stays the only announcer.

Ownership changed. The visual work is now the engine owner's; Luis is no longer doing it. The first change this spec
makes is to `.kiro/steering/team-boundaries.md`, so the files this spec must edit stop being off-limits (Requirement
1). The spec is built on the branch `spec/radio-visual-polish`, which already carries the visual tooling and the
`data-phase` attributes from `dead-air-story-engine` task 23.

### Source-only visual baseline (first checkpoint)

The visual-review skill could not take captures today: the Playwright browser timed out on navigate three times and on
close. The owner chose a source-only baseline, so every capture is recorded as "not captured" and the review runs at
the first checkpoint instead. The starting point, read from the source, is:

- **B1** The Cabinet is a 1 px border with one radial gradient (`style.css` `.cabinet`); no grille, no glass window, no
  FM scale, no magic-eye tube.
- **B2** The Dial is three pill labels in a three-column grid; the Needle is a 2 px line under each column at fixed
  thirds, not at the frequency on an 88 to 108 scale.
- **B3** Station labels such as "94.7 · The Mirror Maze" at 18 px in three roughly 90 px columns wrap to four or five
  lines at 390 px width.
- **B4** The Intensity_Knob is a native slider with `accent-color`.
- **B5** The scene text shows twice: `#caption` and the visible Live_Region `#status` both show the narration.
- **B6** The Credits_Screen is a section in the main flex column with no overlay, so it shows as a block at the bottom
  of the page.
- **B7** The Visualizer draws one faint ring and the dots; `PAD` is `0.08`, which clips a rim mark's glow.
- **B8** On the Notice_Screen the Credits button follows the controls `<details>` with no gap.
- **B9** `<body>` has no `data-phase` at the first paint.
- **B10** There is no `public/logo.svg`.
- **B11** The Notice_Screen is plain stacked text and pill buttons.
- **B12** The body font is Georgia 18 px; there is no display face.
- **B13** The Visualizer behavior under Reduced_Motion is `haunted-radio-ui` Open Question 7, still open.
- **B14** `.playwright-mcp/` (the Playwright MCP scratch output) is not in `.gitignore`.
- **B15** The Option_List is a plain column of buttons.
- The listening look (`body.listening .glow`) is styled but was not seen.

Each baseline item above is covered by a requirement below.

### Change: First_Person_View replaces the flat radar

The Game_Surface is the largest panel on the radio, and a flat radar with a few dots leaves it looking empty.
Requirement 19 replaces the radar presentation with a First_Person_View: the player sees the current place from their
own eyes, in amber phosphor lines, and the view moves when the player turns or walks. Requirement 19 supersedes the
radar-only criteria of Requirement 9 (see the note under Requirement 9). The Phosphor_Screen of Requirement 9.1 stays
and is laid over the new view. Baseline B7 (the clipped rim glow) no longer applies, because the view has no rim.

### Change: Haunted_Scenery

The First_Person_View of Requirement 19 draws an empty black room: a floor grid, a horizon and doorway outlines, with
soft lights where sounds are. Requirement 20 makes that room scary and alive. It builds on Requirement 19 and keeps
every rule Requirement 19 keeps: the same single `canvas.radar`, Canvas 2D only, no WebGL, no new runtime dependency,
and no image file other than same-origin SVGs under `public/`. Requirement 20 adds a Room_Shell (walls and a ceiling,
not only a floor, with the Doorway_Frames of 19.5 drawn as real openings), Depth_Fog, a Prop for every sound source of
the current node (drawn from a player-side Prop_Table in a new `src/player/props.ts`), a Flashlight_Cone, a set of
Fear_Params that grow with the Intensity level (more fog, flicker, Film_Grain, Radio_Static and a slower breathing
sway, and at level 3 a rare Shadow_Figure), a Static_Burst and a Camera_Shake when the Engine plays a Scare or a lock
fails, and one dark red Danger_Accent for danger only. Requirement 20 changes no file in `src/engine/` or `story/`;
`src/player/props.ts` is a new player logic module. Requirement 20 amends Requirements 19.1 and 19.2 and draws the
19.5 Doorway_Frames as openings (see the note under Requirement 19).

### Change: Props always visible

At checkpoint 26 no Prop showed in the starting view of `f6_landing`, `f3_landing`, `m_carousel` or `b_lobby`. The
sources there sit beside or behind the player, at the player's own position, below the floor, or 12 m away, so they
did not project, projected off the canvas, or faded to almost nothing. Requirement 20.22 to 20.35 make every Prop
visible: a source behind or off-screen gets an Edge_Silhouette on its side, a Self_Source stands on the floor 1.5 m
ahead, far Props use a fog depth of at most 8 m, Structural_Props and the ON AIR lamp keep an alpha of at least 0.35,
a near Prop is at least 14 % of the canvas height, Structural_Props stand on the floor, the carousel stands 4 m ahead
along the Arrival_Facing, and a source below the floor draws steps going down. This change amends Requirement 20.5
and refines the position of 20.3. It changes no file in `src/engine/` or `story/`, and it does not change
`GRID_FAR_M`.

### Change: Lit_Scenery

Requirement 20 draws the room as lines on black, so the walls, floor and ceiling read as thin wire and the Props float
in the dark. Requirement 21 lights the room: opaque lit surfaces, solid Props, Station dressing, a lamp-lit
atmosphere and a wider, taller Game_Surface. It changes no file in `src/engine/` or `story/`, adds no dependency and
moves no information a blind player needs into the picture. It amends 19.1, 19.2, 19.5 and 20.36.

### Open Questions resolved

This spec resolves three `haunted-radio-ui` Open Questions and leaves the rest untouched:

- **Open Question 1** (one Live_Region versus two): resolved by Requirement 14. `#caption` is the Caption_Area and is
  not a live region; one polite Live_Region remains.
- **Open Question 7** (radar under Reduced_Motion): resolved by Requirement 10. Under Reduced_Motion the Visualizer
  shows one still snapshot, redrawn on each `step`.
- **Open Question 14** (200% zoom and text sizing): resolved by Requirement 15. The layout works at 390 px width and
  at 200% browser zoom with no lost content and no sideways scroll.

## Glossary

Reused from `haunted-radio-ui` (same meaning): **Radio_UI**, **Engine**, **Intent**, **Engine_Event**, **Mixer**,
**Station**, **Dial**, **Needle**, **Static_Cue**, **Loading_State**, **Intensity**, **Intensity_Knob**,
**Intensity_Ceiling**, **Sound_Radar**, **Blip**, **Visualizer**, **Game_Surface**, **Option_List**, **Say_Form**,
**Caption_Area**, **Live_Region**, **Talk_Button**, **Notice_Screen**, **Profile**, **Credits_Screen**, **Credit_Line**,
**Repository_Link**, **Primary_Locale**, **Optional_Locale**, **UI_Strings**, **Reduced_Motion**, **Flash**,
**Game_Text**. **Station** is also called a World in the Engine code.

New terms for this spec:

- **Cabinet**: the drawn tube-radio body that holds the Dial, the Intensity_Knob, the control buttons and the
  Game_Surface. It is the element with class `.cabinet` and its drawn parts.
- **Speaker_Grille**: the decorative grille pattern drawn on the Cabinet, built from CSS or inline SVG.
- **Tube_Glow**: the warm amber glow element (`.glow`) over the Game_Surface.
- **Magic_Eye**: the decorative tuning-tube element on the Cabinet that visibly narrows while a speech recognition
  session is active and rests open otherwise.
- **Dial_Window**: the backlit glass area of the Dial that shows the FM_Scale and the Needle.
- **FM_Scale**: the drawn frequency scale from 88 to 108 MHz, with tick marks and the three Station frequencies
  (88.3, 94.7, 101.1) marked.
- **Intensity_Pointer**: the drawn pointer on the Intensity_Knob that shows the current Intensity level.
- **Control_Pad**: the group of on-screen Navigation_Buttons on the radio.
- **Navigation_Button**: one on-screen button of the Control_Pad. The six Navigation_Buttons are turn left, forward,
  turn right, back, act and listen.
- **Exit_Button**: one on-screen button that sends `{ type: 'go', exitId }` for a Known_Exit of the current node.
- **Known_Exit**: an exit of the current node that the Engine has already named to the player through an
  Engine_Event in the current node, that is, an `offer_options` event (each listed exitId), an `announce` event whose
  `sys` is `{ kind: 'exit', exitId }`, or an `announce` event whose `sys` is `{ kind: 'options', exitIds }` (each
  listed exitId). Entering a node (a `set_scene` to a different node) empties the Known_Exit set for display.
- **Exit_Direction**: the position of an exit relative to where the player faces, one of ahead, right, behind or
  left, computed from the exit `headingDeg` and the state `facingDeg`.
- **Lock_Mark**: the drawn mark on an Exit_Button whose exit has a `requiresLock` that is not in the state `unlocked`.
- **Visited_Map**: the decorative per-Station map drawn from the positions of the visited nodes only.
- **Map_Projection**: the pure function that turns the visited nodes of a Station into two-dimensional map points.
- **Phosphor_Screen**: the glass look over the Visualizer canvas: scanlines, a vignette and a glass tint, drawn with
  CSS or inline SVG.
- **Listener_Head**: superseded by Requirement 19 and no longer drawn. It was the mark at the centre of the radar for
  the player's own position.
- **Range_Ring**: superseded by Requirement 19 and no longer drawn. It was one of the radar's concentric distance rings.
- **Degree_Tick**: superseded by Requirement 19 and no longer drawn. It was one of the radar's bearing ticks around the
  rim.
- **Trail**: the short fading tail the Visualizer draws behind a Blip whose `moving` is true. In the First_Person_View
  it follows the Sound_Light of that Blip.
- **First_Person_View**: the Visualizer's picture of the current node as the player would see it from their own eyes,
  drawn on `canvas.radar`. It holds the Floor_Grid, the Horizon_Line, the Doorway_Frames, the Behind_Arrow, the
  Sound_Lights and the Trails.
- **Listener_Space**: the coordinates of `toListenerSpace` in `src/adapters/spatial-math.ts`, in metres, centred on the
  player: +x to the right, +y up, −z ahead (the way the player faces).
- **View_Projection**: the pure function that turns a Listener_Space point into a screen position and a size, or into
  nothing when the point is not in front of the player.
- **Shown_Facing**: the facing, in degrees, that the First_Person_View draws at a given moment. It equals the state
  `facingDeg` except during a Pan.
- **Floor_Grid**: the perspective grid of lines drawn on the floor plane, fading into the dark with distance.
- **Horizon_Line**: the line across the First_Person_View where the floor meets the dark.
- **Doorway_Frame**: the outline of a doorway drawn in the First_Person_View for one Known_Exit whose Exit_Direction is
  ahead, left or right.
- **Behind_Arrow**: the faint arrow at the bottom of the First_Person_View that shows that at least one Known_Exit lies
  behind the player.
- **Sound_Light**: the soft glowing light the First_Person_View draws for one Blip.
- **Pan**: the animated turn of the First_Person_View from the old Shown_Facing to the new `facingDeg`.
- **Walk_Motion**: the animated forward move of the Floor_Grid and the fade-in of the new node after a change of
  `nodeId`.
- **Idle_Sway**: the slow, small, bounded offset of the whole First_Person_View that keeps it alive while nothing
  happens.
- **Light_Flicker**: the slow, small, bounded change of a Sound_Light's brightness over time.
- **Station_Silhouette**: the decorative per-Station background shape, chosen from `body[data-station]`.
- **Display_Font**: an optional self-hosted display typeface used only for the Dial and titles.
- **Logo**: the project mark drawn as `public/logo.svg`.
- **Phase_Attribute**: the `data-phase` attribute on `<body>`, written by `main.ts` from the phase rule in
  `src/player/phase.ts`, with the seven values `notice`, `loading`, `speaking`, `waiting`, `listening`, `ending`,
  `credits` (front contract section 8, `dead-air-story-engine` Requirement 22).

New terms for Requirement 20 (Haunted_Scenery):

- **Room_Shell**: the drawn box of the current place in the First_Person_View: a floor, two side walls at the existing
  `WALL_M`, a ceiling at a fixed height, and a back wall at `DOOR_AHEAD_M` or beyond. It replaces the bare floor grid
  of Requirement 19.3.
- **Doorway_Opening**: a Doorway_Frame of Requirement 19.5 drawn as a hole cut in a Room_Shell wall (or the back wall
  for an ahead exit), rather than a free-standing outline.
- **Depth_Fog**: the fade of every drawn element (the Room_Shell, the Props, the Doorway_Openings and the
  Sound_Lights) into black as its distance from the player grows.
- **Prop**: a shape the First_Person_View draws at the Listener_Space position of one sound source of the current
  node, chosen by that source's `soundRef`.
- **Prop_Kind**: one visual family a Prop belongs to (for example dripping water, a flickering television glow, a
  descending stairwell, half-open elevator doors, a ringing phone, a turning carousel, mirror panels, the ON AIR
  lamp).
- **Prop_Table**: the player-side table in `src/player/props.ts` that maps a `soundRef` to a Prop_Kind. An unknown
  `soundRef` maps to the Fallback_Prop.
- **Fallback_Prop**: the soft amber Sound_Light of Requirement 19.8, drawn for a source whose `soundRef` is not in the
  Prop_Table.
- **Flashlight_Cone**: the cone of brighter light the First_Person_View draws around the view centre. It sways with
  Idle_Sway and pans with the Pan. Outside it the Room_Shell is almost black but stays readable at the edges down to a
  minimum ambient level.
- **Fear_Level**: the First_Person_View's current effective Intensity, the value of `body[data-intensity]`, which is
  the game state's `intensity` (the knob level capped by the Intensity_Ceiling), an integer from 1 to 3.
- **Fear_Params**: the bounded set of scenery parameters computed as a pure function of the Fear_Level: fog density,
  flicker depth and rate, Film_Grain strength, Radio_Static strength, Idle_Sway period and Shadow_Figure chance.
- **Film_Grain**: the moving speckle texture drawn over the whole view, stronger at a higher Fear_Level.
- **Radio_Static**: the steady faint noise wash drawn over the whole view, stronger at a higher Fear_Level.
- **Static_Burst**: one short rise-and-fall of Radio_Static the First_Person_View plays in reaction to a Scare or a
  Lock_Fail.
- **Camera_Shake**: the small, bounded, one-shot offset of the whole view the First_Person_View plays in reaction to a
  Scare or a Lock_Fail.
- **Shadow_Figure**: a silhouette the First_Person_View draws at the edge of the Flashlight_Cone, only at Fear_Level 3,
  rarely, and only while motion is on. It is decorative and carries no game meaning.
- **Scare**: a step whose Engine_Events, read on the player side only, mark a rise in dread: a `bulletin` event, or a
  `set_scene` to a node whose `intensity` is 3, or a `set_scene` to a node whose `intensity` is higher than the node
  the player was in before the step.
- **Lock_Fail**: a step whose Engine_Events hold a `play_cue` event whose `cue` is `locked` or `gesture_fail`.
- **Danger_Accent**: the one dark red colour the First_Person_View may use, for danger only (the ON AIR lamp Prop, the
  Static_Burst tint and the Shadow_Figure edge). Every other drawn element stays in the amber phosphor palette.

New terms for the "Props always visible" change (Requirement 20.22 to 20.35):

- **Structural_Prop**: a Prop whose Prop_Kind is one of `carousel`, `phone`, `tv`, `elevator`, `door`, `mirror`,
  `gate`, `tape` or `stairs`. These are the kinds whose `structural` flag is true in `src/player/props.ts`.
- **Self_Source**: a sound source of the current node whose Listener_Space point lies less than 0.5 m from the player
  in the horizontal plane (the distance from the player measured in x and z only).
- **Arrival_Facing**: the state `facingDeg` at the moment the player entered the current node, kept by `main.ts` in
  the view state. It is set on a change of `nodeId`, on a Station change and on a restart.
- **Prop_Anchor**: the Listener_Space point where the First_Person_View stands a Prop. It is the source's point,
  moved to the floor plane (y = −`EYE_HEIGHT_M`) for a Structural_Prop or a source below the floor, set 1.5 m ahead
  for a Self_Source, and set 4 m ahead along the Arrival_Facing for the carousel of the node the player stands in.
- **Edge_Silhouette**: the Prop's own shape drawn at a fixed scale against the left or right canvas edge, for a Prop
  whose Prop_Anchor is behind the player, closer than `NEAR_M`, or outside the canvas width. It shows the source's
  side only.

New terms for Requirement 21 (Lit_Scenery):

- **Lit_Scenery**: the lit, opaque picture of the room that `src/player/scenery.ts` draws under the lines of the
  First_Person_View: surfaces, Door_Frame_Solids, Prop solids, Station_Dressing and Atmosphere.
- **Scenery_Cell**: one square patch of a Room_Shell surface, 0.2 m wide (0.4 m when the paint is coarse), filled with
  one colour.
- **Offscreen_Canvas**: the one canvas that `main.ts` creates in script, never attaches to the DOM, and uses to hold
  the Lit_Scenery between repaints.
- **Shell_Scale**: the optional `ViewScene.shellScale` number that multiplies the base alpha of the walls, the
  ceiling, the Floor_Grid and the Horizon_Line. `main.ts` passes 0 while the Lit_Scenery is on, so that these lines
  are not stroked over the scenery.
- **Frame_Scale**: the optional `ViewScene.frameScale` number that multiplies the alpha of the Doorway_Frame strokes
  in `paintView`. `main.ts` passes 0 while the Lit_Scenery is on.
- **Door_Frame_Solid**: the solid door frame that `scenery.ts` draws around a Doorway_Opening while the
  Lit_Scenery is on: filled jambs and a lintel a little lighter than the wall they sit in, around the black opening.
- **Prop_Solid**: the filled drawing of one Prop under its outline, from `paintPropUnderlay`.
- **Station_Dressing**: the fixed decoration of a Station's room (Tower, Maze or Booth) plus the common skirting,
  wainscot and swung side-door leaves.
- **Atmosphere**: the translucent layer of warm bloom, fog bands, dust motes, lamp glows and vignette that
  `paintAtmosphere` draws over the lines.
- **Scenery_Accent**: one of the two colours BONE `#cfc4ae` and NIGHT `#1c2633`, used only inside `scenery.ts` for
  drawn detail.

## Requirements

### Requirement 1: Ownership boundary update

**User Story:** As the engine owner who now also owns the visual work, I want the team-boundaries file to allow this spec to edit the visual files, so that the work does not violate the steering it must follow.

#### Acceptance Criteria

1. THE first change of this spec SHALL edit `.kiro/steering/team-boundaries.md` so that this spec (the engine owner doing visual work) may edit `index.html`, `src/player/style.css`, `public/*.svg`, `src/player/visualizer.ts` and `src/player/main.ts`.
2. THE edited `.kiro/steering/team-boundaries.md` SHALL state that this spec may edit the contrast block of `test/player-units.test.ts`, that is, the `lum`, `ratio` and `cssRules` helpers and the `describe('palette contrast from style.css ...')` block, and may edit `test/radio-ui.hygiene.test.ts`.
3. THE edited `.kiro/steering/team-boundaries.md` SHALL keep every other boundary it holds today, including the rule that a new runtime dependency, a new external URL, a new font or a Content Security Policy change needs the engine owner's approval first.
4. WHERE a task of this spec edits a file listed in criterion 1 or 2, THE task SHALL proceed without a separate stop-and-ask step, because criteria 1 and 2 have already granted the permission.
5. THE change in criteria 1 and 2 SHALL be committed before any task of this spec edits one of those files, so that no edit to a visual file precedes the permission.

### Requirement 2: Visual work constraints

**User Story:** As the team, I want every visual change to stay inside the project's safety, accessibility and licensing rules, so that the polish never breaks the contract the game already keeps.

#### Acceptance Criteria

1. THE Radio_UI SHALL add no new runtime dependency to `package.json` for any change in this spec (`haunted-radio-ui` Requirement 12.3; team-boundaries).
2. THE Radio_UI SHALL add no new external URL and SHALL require no change to the Content Security Policy in `deploy/Caddyfile`, which stays `default-src 'self'` with `style-src 'self'` and `img-src 'self' data:` (`haunted-radio-ui` Requirement 12.3, 12.4).
3. THE Radio_UI SHALL load every drawn asset (every image, SVG and font) from the same origin, as an inline SVG in the markup, a CSS gradient, or a file under `public/`, and SHALL use no inline `<style>` element and no `style` attribute, whether written in the markup or set through `setAttribute` (`haunted-radio-ui` Requirement 12.1, 12.3, 12.4).
4. THE Radio_UI SHALL write Game_Text into the DOM only through `textContent` or non-executable attribute setters, and SHALL use none of `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `document.writeln`, `eval` or `new Function` (`haunted-radio-ui` Requirement 12.1, 12.2).
5. WHILE Reduced_Motion is on, THE Radio_UI SHALL run no CSS animation, CSS transition or script-driven animation in any part added by this spec, and SHALL show every state that this spec adds in its final form within 1 second of its triggering Engine_Event or player action (`haunted-radio-ui` Requirement 7.1, 7.7; visual-design steering).
6. THE Radio_UI SHALL produce no Flash in any part added by this spec, where Flash is any change of luminance or color that repeats more than three times within any 1 second period (`haunted-radio-ui` Requirement 7.4; visual-design steering).
7. THE Visualizer, the Visited_Map and the Station_Silhouette SHALL each carry `aria-hidden="true"`, SHALL contain no focusable element, and SHALL never be the only way to learn a piece of game information (`haunted-radio-ui` Requirement 4.4, 5.4, 5.6).
8. THE test suite in `test/player-units.test.ts` SHALL check that every text color this spec adds has a contrast ratio of at least 4.5:1 against the background it sits on (`haunted-radio-ui` Requirement 6.4, 8.9).
9. WHEN the project test suites run with `npm test` and with `CHROME=/usr/bin/google-chrome-stable npm run e2e`, THE suites SHALL pass with every change of this spec applied.
10. WHERE this spec adds a pure function, THE spec SHALL add Vitest unit tests and, for a function whose behavior varies with its input, fast-check property tests, covering at least the Exit_Direction of an exit relative to `facingDeg`, the Known_Exit set (never more than the Engine announced, and the Maze case), the Map_Projection of visited nodes (Tower floors stacked, unvisited never drawn), the View_Projection (ahead in the centre, left and right on their sides, farther smaller, behind not projected), the Doorway_Frame placement for all 16 pairs of exit `headingDeg` and `facingDeg`, the bounds of the Pan, Walk_Motion, Idle_Sway and Light_Flicker functions, the Trail fade (Requirement 19), the Prop_Table coverage over every `soundRef` in `story/*.json` (a unit test), and the Fear_Params (bounded per level, monotone in level), the Flash limit of the fear flicker, the Film_Grain and the Static_Burst, and the Shadow_Figure rule (Requirement 20).

### Requirement 3: Radio cabinet

**User Story:** As a player and a Costume Contest judge, I want the screen to show a warm 1940s tube radio instead of a black page, so that the interface looks like the instrument the game is played on.

#### Acceptance Criteria

1. THE Radio_UI SHALL draw the Cabinet as a bakelite or wood body that holds the Dial, the Intensity_Knob, the control buttons and the Game_Surface, using only CSS or inline SVG (`haunted-radio-ui` Requirement 12.3; visual-design steering).
2. THE Cabinet SHALL show a Speaker_Grille and a warm Tube_Glow, both decorative, drawn with CSS or inline SVG, each carrying `aria-hidden="true"` or being a background with no element of its own (`haunted-radio-ui` Requirement 4.4).
3. THE Cabinet SHALL keep the page background black and SHALL fill the screen with the radio design rather than leaving the page mostly black (visual-design steering, baseline B1).
4. THE Cabinet and its decorative parts SHALL contain no focusable element and SHALL add no entry to the Tab order (`haunted-radio-ui` Requirement 8.1).
5. WHILE Reduced_Motion is on, THE Cabinet, the Speaker_Grille and the Tube_Glow SHALL show in their final form with no animation and no transition (`haunted-radio-ui` Requirement 7.1).
6. THE Cabinet and its decorative parts SHALL produce no Flash in any state (`haunted-radio-ui` Requirement 7.4).

### Requirement 4: Glass dial window and FM scale

**User Story:** As a player, I want a backlit glass dial with an FM scale and a needle that slides to the station I pick, so that choosing a story feels like tuning a frequency.

#### Acceptance Criteria

1. THE Dial SHALL draw a Dial_Window with a backlit FM_Scale from 88 to 108 MHz, with tick marks, and SHALL mark the three Station frequencies 88.3, 94.7 and 101.1 on that scale (visual-design steering, baseline B2).
2. THE Dial SHALL stay a single fieldset of three native radio inputs, one per Station, in ascending frequency order, and SHALL keep each option's accessible name holding both the frequency to one decimal place and the Station title (`haunted-radio-ui` Requirement 2.1, 2.2).
3. WHEN the selected Station changes, THE Needle SHALL move to the position of that Station's frequency on the FM_Scale, where 88.3 sits near the low end, 94.7 near the middle and 101.1 near the high end, and the three positions SHALL be distinct (`haunted-radio-ui` Requirement 2.14, 7.6; baseline B2).
4. THE Needle SHALL carry `aria-hidden="true"` and SHALL contain no focusable element (`haunted-radio-ui` Requirement 2.14).
5. WHILE Reduced_Motion is on, WHEN the selected Station changes, THE Needle SHALL appear at the new frequency position in a single step with no intermediate position drawn (`haunted-radio-ui` Requirement 7.6).
6. WHILE Reduced_Motion is off, THE Needle SHALL slide between positions within the motion budget and SHALL produce no Flash (`haunted-radio-ui` Requirement 7.4; visual-design steering).
7. WHEN the viewport is 390 px wide, THE Dial SHALL render each Station option's visible label on at most two lines, so that the three labels stay readable on a phone (baseline B3).
8. THE FM_Scale, its ticks and its Station marks SHALL be decorative, carry `aria-hidden="true"` or be a background, and SHALL not be the only way to tell which Station is selected, which the radio inputs already report (`haunted-radio-ui` Requirement 4.4, 2.2).

### Requirement 5: Rotary intensity knob

**User Story:** As a player, I want the intensity control to look like a rotary knob with a pointer, so that the fear ceiling feels like a dial on the radio.

#### Acceptance Criteria

1. THE Intensity_Knob SHALL stay the native range input with `min` 1, `max` 3 and `step` 1, reachable by the Tab key and operable by keyboard and touch (`haunted-radio-ui` Requirement 4.1, 4.7, 4.8).
2. THE Intensity_Knob SHALL be styled as a rotary knob with an Intensity_Pointer that shows the current level, drawn with CSS or inline SVG and no `style` attribute (`haunted-radio-ui` Requirement 12.4; baseline B4).
3. WHEN the current Intensity level is 1, 2 or 3, THE Intensity_Pointer SHALL show a distinct position for each of the three levels (`haunted-radio-ui` Requirement 4.6).
4. THE Intensity_Knob SHALL keep exposing its label, its current level as a number from 1 to 3 and the level description from the `intensityText` UI_Strings in the current locale (`haunted-radio-ui` Requirement 4.6, 4.12).
5. WHILE Reduced_Motion is on, THE Intensity_Knob and its Intensity_Pointer SHALL show the current level in its final form with no animation and no transition (`haunted-radio-ui` Requirement 7.1).
6. THE Intensity_Knob SHALL produce no Flash when its level changes (`haunted-radio-ui` Requirement 7.4).

### Requirement 6: On-screen control pad

**User Story:** As a sighted, mouse or touch player, I want visible buttons for the game actions, so that I can play without knowing the keyboard shortcuts, while the game stays identical for keyboard and voice players.

#### Acceptance Criteria

1. THE Radio_UI SHALL show a Control_Pad on the radio with six Navigation_Buttons: turn left, forward, turn right, back, act and listen, each a native button at least 44 px by 44 px, reachable by the Tab key and operable with Enter and Space (`haunted-radio-ui` Requirement 8.1).
2. WHEN the player activates the turn left, turn right, forward, act or listen Navigation_Button, THE Radio_UI SHALL perform exactly the action that `keyToAction` maps for `ArrowLeft`, `ArrowRight`, `ArrowUp`, `Enter` and `e` in `src/adapters/touch-keyboard.ts`, that is `turn_left`, `turn_right`, `forward`, `act` and `listen`, producing the same Intent that the key produces (`haunted-radio-ui` Requirement 1.1, 1.11).
3. WHEN the player activates the back Navigation_Button, THE Radio_UI SHALL perform the same `back` action as `ArrowDown`, which the Radio_UI already resolves to a `go` Intent toward the exit behind the player or to a `bump` cue when there is none (`haunted-radio-ui` Requirement 1.1, 1.11).
4. THE Radio_UI SHALL map each Navigation_Button to its action only through `src/adapters/touch-keyboard.ts`, and SHALL add no new key or gesture mapping outside that module (`haunted-radio-ui` Requirement 1.11).
5. THE listen Navigation_Button SHALL be separate from the Talk_Button, SHALL send the `listen` Intent, and SHALL not start a speech recognition session, which only the Talk_Button does (`haunted-radio-ui` Requirement 9.1, 9.7).
6. EACH Navigation_Button SHALL have a visible text or clearly labelled accessible name from the UI_Strings in the current locale, and its label SHALL be written with `textContent` (`haunted-radio-ui` Requirement 8.1, 12.1).
7. THE Control_Pad SHALL add no announcement of its own; the Live_Region stays the only announcer, driven by the Engine_Events of the step each button triggers (`haunted-radio-ui` Requirement 8.2, 8.3).
8. WHILE Reduced_Motion is on, THE Control_Pad SHALL show in its final form with no animation and no transition, and SHALL produce no Flash in any state (`haunted-radio-ui` Requirement 7.1, 7.4).

### Requirement 7: On-screen exit buttons

**User Story:** As a sighted, mouse or touch player, I want a button for each exit I already know about, placed by its direction, so that I can choose where to go without memorising the exit phrases, and the screen never reveals more than the audio told me.

#### Acceptance Criteria

1. THE Radio_UI SHALL compute the Known_Exit set of the current node with a pure function from the Engine_Events the Engine has produced in that node, counting an `offer_options` event's exitIds, an `announce` event whose `sys` is `{ kind: 'exit', exitId }`, and an `announce` event whose `sys` is `{ kind: 'options', exitIds }` (`haunted-radio-ui` Requirement 1.4).
2. THE Radio_UI SHALL show exactly one Exit_Button per Known_Exit of the current node and SHALL show no Exit_Button for an exit that is not a Known_Exit (`haunted-radio-ui` Requirement 4.4, 5.6).
3. WHEN the Engine emits a `set_scene` event that changes the current node, THE Radio_UI SHALL empty the Known_Exit set so that the new node starts with no Exit_Button shown until the Engine names an exit of the new node (`haunted-radio-ui` Requirement 1.4).
4. WHILE the selected Station is the Mirror Maze (the echo Station, `world.echo` true), THE Radio_UI SHALL show no Exit_Button for an exit before the Engine has named that exit in the current node, so that an Exit_Button never reveals a direction the audio has not given (`haunted-radio-ui` Requirement 5.6).
5. THE Radio_UI SHALL place each Exit_Button by its Exit_Direction, computed by a pure function from the exit `headingDeg` and the state `facingDeg` as `(headingDeg - facingDeg + 360) mod 360`, mapping 0 to ahead, 90 to right, 180 to behind and 270 to left (`haunted-radio-ui` Requirement 1.1).
6. EACH Exit_Button SHALL be labelled with that exit's phrase in the current locale (`phrases[lang][0]`), written with `textContent` (`haunted-radio-ui` Requirement 8.6, 12.1).
7. WHEN the player activates an Exit_Button, THE Radio_UI SHALL send exactly one `{ type: 'go', exitId }` Intent with that exit's id, through one call to `step` (`haunted-radio-ui` Requirement 1.1).
8. WHERE an exit has a `requiresLock` value that is not in the state `unlocked`, THE matching Exit_Button SHALL show a Lock_Mark, SHALL keep its accessible name stating that the exit is locked in the current locale, and SHALL stay operable so the player can try the locked exit (`haunted-radio-ui` Requirement 8.6).
9. EACH Exit_Button SHALL be a native button reachable by the Tab key and operable with Enter and Space, and the set of Exit_Buttons SHALL add no announcement of its own; the Live_Region stays the only announcer (`haunted-radio-ui` Requirement 8.1, 8.2, 8.3).
10. THE Exit_Buttons SHALL never be the only way to know an exit; every exit the Radio_UI shows was already named by the Engine through the Live_Region and the audio (`haunted-radio-ui` Requirement 5.6, 8.6).
11. WHILE Reduced_Motion is on, THE Exit_Buttons SHALL show in their final form with no animation and no transition, and SHALL produce no Flash (`haunted-radio-ui` Requirement 7.1, 7.4).

### Requirement 8: Visited map

**User Story:** As a sighted player, I want a small map of the places I have already visited, so that I can picture where I am, while blind players lose nothing.

#### Acceptance Criteria

1. THE Radio_UI SHALL draw a Visited_Map per Station from the positions of the visited nodes only, using a pure Map_Projection function from the Station world, the state `visited` list, the current node id and `facingDeg` (`haunted-radio-ui` Requirement 4.4).
2. THE Map_Projection SHALL place one point per visited node and SHALL draw no point for a node that is not in the `visited` list (`haunted-radio-ui` Requirement 5.6).
3. THE Visited_Map SHALL highlight the current node distinctly from the other visited nodes (`haunted-radio-ui` Requirement 4.4).
4. THE Visited_Map SHALL draw an arrow or marker that shows `facingDeg`, the direction the player faces (`haunted-radio-ui` Requirement 4.4).
5. WHILE the selected Station is the Tower, THE Map_Projection SHALL stack the floors vertically from the node `y` positions, so that a higher floor is drawn above a lower floor (visual-design steering).
6. THE Visited_Map SHALL carry `aria-hidden="true"`, SHALL contain no focusable element, and SHALL never be the only way to know the player's location, which the Engine's `announce` and scene audio already give (`haunted-radio-ui` Requirement 4.4, 5.6).
7. WHILE Reduced_Motion is on, THE Visited_Map SHALL show its current state in its final form with no animation and no transition, and SHALL produce no Flash in any state (`haunted-radio-ui` Requirement 7.1, 7.4).
8. WHEN the player selects a different Station, THE Visited_Map SHALL draw only that Station's visited nodes and SHALL draw no node from the previous Station (`haunted-radio-ui` Requirement 5.10).

### Requirement 9: Phosphor radar screen

**User Story:** As a sighted player, I want the radar to look like a glowing phosphor tube with range rings, a listener at the centre and moving sounds that leave a short trail, so that the soundscape is beautiful and legible, while blind players lose nothing.

#### Acceptance Criteria

1. THE Visualizer SHALL draw, over the radar canvas, a Phosphor_Screen of scanlines, a vignette and a glass tint, using CSS or inline SVG and no `style` attribute, each part decorative and `aria-hidden` (`haunted-radio-ui` Requirement 4.4, 12.4).
2. THE Visualizer painter in `src/player/visualizer.ts` SHALL draw concentric Range_Rings, Degree_Ticks around the rim, and a Listener_Head at the centre of the radar (`haunted-radio-ui` Requirement 5.1, 5.8).
3. THE Visualizer SHALL draw a short fading Trail behind each Blip whose `moving` is true, and SHALL draw no Trail that repeats a luminance change more than three times in 1 second (`haunted-radio-ui` Requirement 5.2, 5.7, 7.4).
4. THE Visualizer SHALL place each Blip mark at the angle from its `azimuthDeg` with 0 degrees at the top, +90 at the right, -90 at the left and 180 at the bottom, at a distance from the centre that does not decrease as `distance` grows, and at a brightness that does not decrease as `gain` grows (`haunted-radio-ui` Requirement 5.2, 5.3).
5. THE Visualizer SHALL draw a Blip that sits on the rim, together with its glow, its Trail and the Degree_Ticks, fully inside the canvas with no clipping at the edge; the `PAD` constant in `src/player/visualizer.ts` SHALL be large enough for this, which the current value `0.08` is not, since a rim mark's glow reaches about 0.097 of the canvas half-size while `PAD` leaves only 0.08 (baseline B7).
6. WHILE Reduced_Motion is off, THE Visualizer SHALL run the animation-frame loop, calling `soundRadar` at most once per frame and fading marks between frames within the motion budget (`haunted-radio-ui` Requirement 5.1, 5.7).
7. WHILE Reduced_Motion is on, THE Visualizer SHALL draw one still snapshot of the current state, redrawn on each `step`, with no per-frame call to `soundRadar` and no per-frame redraw; this resolves `haunted-radio-ui` Open Question 7 (`haunted-radio-ui` Requirement 7.2, baseline B13).
8. THE Visualizer SHALL produce no Flash in any state, including Blips that appear, disappear or move and the Trail, with or without Reduced_Motion, and this spec SHALL prove it with a property test over Blip inputs (`haunted-radio-ui` Requirement 5.7, 7.4).
9. THE Visualizer SHALL carry `aria-hidden="true"`, contain no focusable element, ignore pointer and keyboard input, and never be the only way to locate a sound source, which the Mixer's spatial audio and the Engine's `announce`, `offer_options` and `listen` text already give (`haunted-radio-ui` Requirement 5.4, 5.5, 5.6).
10. IF `soundRadar` returns an empty list, THEN THE Visualizer SHALL draw the Range_Rings, Degree_Ticks and Listener_Head with no Blip mark and SHALL show no error (`haunted-radio-ui` Requirement 5.8).

**Note: Requirement 19 supersedes part of this requirement.** The flat radar is no longer drawn.

- Superseded by Requirement 19: 9.2 (rings, ticks and head, replaced by 19.3 to 19.7), 9.3 (the Trail, replaced by
  19.11), 9.4 (Blip placement on the radar, replaced by 19.8 and 19.9), 9.5 (the rim and `PAD`, which the view does not
  have) and 9.10 (the empty radar, replaced by 19.20).
- Still hold, applied to the First_Person_View: 9.1 (the Phosphor_Screen, laid over the view in its current box, see
  19.22), 9.6 (at most one `soundRadar` call per frame, restated in 19.17), 9.7 (one still snapshot per step under
  Reduced_Motion, restated in 19.16), 9.8 (no Flash, proved by property tests, see 19.15 and 19.24) and 9.9
  (decorative, `aria-hidden`, ignores input, never the only way to locate a sound, restated in 19.19).

### Requirement 10: Game-state looks

**User Story:** As a player watching the screen, I want the radio to show what the game is doing, so that the state is clear at a glance without any new announcement.

#### Acceptance Criteria

1. THE Radio_UI SHALL drive every state look from the Phase_Attribute on `<body>` and from `body[data-station]` through CSS only, and SHALL add no script that writes these attributes beyond what `main.ts` already writes (front contract section 8; `dead-air-story-engine` Requirement 22).
2. WHILE the Phase_Attribute is `speaking`, THE Radio_UI SHALL light an "ON AIR" lamp or an equivalent amber speaking look on the Cabinet (front contract section 8).
3. WHILE the Phase_Attribute is `listening`, THE Radio_UI SHALL show the Magic_Eye narrowing or an equivalent listening look, in step with the existing `body.listening` look (`haunted-radio-ui` Requirement 9.6; front contract section 8).
4. WHILE the Phase_Attribute is `loading`, THE Radio_UI SHALL show a static texture that stays visible under Reduced_Motion, with no spinner, no progress bar and no loading animation (`haunted-radio-ui` Requirement 3.2, 7.1).
5. WHILE the Phase_Attribute is `ending`, THE Radio_UI SHALL show a distinct ending look different from the `waiting` and `speaking` looks (front contract section 8).
6. THE Radio_UI SHALL produce no Flash in any state look, including the `speaking`, `listening`, `loading` and `ending` looks, in either Reduced_Motion state (`haunted-radio-ui` Requirement 7.4).
7. WHILE Reduced_Motion is on, THE Radio_UI SHALL show each state look in its final form with no animation and no transition, and the look SHALL change at the same moments as when Reduced_Motion is off (`haunted-radio-ui` Requirement 7.1, 7.7).
8. THE state looks SHALL carry no game information that is not also in the Live_Region and the audio; they are decorative cues layered over the controls (`haunted-radio-ui` Requirement 4.4, 8.6).

### Requirement 11: Station silhouettes

**User Story:** As a player, I want each station to have its own faint backdrop, so that the three stories feel distinct, while the backdrop carries no information a blind player needs.

#### Acceptance Criteria

1. THE Radio_UI SHALL show a Station_Silhouette chosen from `body[data-station]` through CSS only, decorative and `aria-hidden`, drawn with CSS or inline SVG from a same-origin asset (`haunted-radio-ui` Requirement 4.4, 12.3).
2. WHILE `body[data-station]` is `tower`, THE Station_Silhouette SHALL show a building with one lit window (product steering).
3. WHILE `body[data-station]` is `maze`, THE Station_Silhouette SHALL show a dark fairground carousel (product steering).
4. WHILE `body[data-station]` is `booth`, THE Station_Silhouette SHALL show an "ON AIR" sign (product steering).
5. THE Station_Silhouette SHALL contain no focusable element and SHALL never be the only way to know which Station is selected, which the Dial radio inputs already report (`haunted-radio-ui` Requirement 2.2, 4.4).
6. WHILE Reduced_Motion is on, THE Station_Silhouette SHALL show in its final form with no animation and no transition, and SHALL produce no Flash in any state (`haunted-radio-ui` Requirement 7.1, 7.4).
7. WHILE the viewport is 1280×900, THE Station_Silhouette SHALL be placed in the visible bottom band or in the side gutters, so that the lit window of the `tower` silhouette (criterion 2) and the "ON AIR" sign of the `booth` silhouette (criterion 4) are not covered by the Cabinet (the checkpoint 26b finding; criteria 2, 4).

### Requirement 12: Notice screen as a broadcast card

**User Story:** As a first-time player, I want the notice screen to look like a late-night broadcast card, so that the game sets its tone before anything plays, while every notice rule still holds.

#### Acceptance Criteria

1. THE Notice_Screen SHALL present the age and content notice, the headphones advice, the speech-recognition privacy line, the language buttons, the optional name and city fields, the two start buttons, the controls list and the Credits button as a styled late-night broadcast card, keeping every element and reading order that `haunted-radio-ui` Requirement 10 requires (`haunted-radio-ui` Requirement 10.1 to 10.9).
2. WHEN the player activates a start button WHILE Reduced_Motion is off, THE Radio_UI SHALL play one tube warm-up rise of at most 2 seconds, within the motion budget and with no Flash (`haunted-radio-ui` Requirement 7.4; visual-design steering).
3. WHEN the player activates a start button WHILE Reduced_Motion is on, THE Radio_UI SHALL show the radio in its final form with no warm-up animation and no transition (`haunted-radio-ui` Requirement 7.1, 7.7).
4. THE Notice_Screen SHALL keep a visible gap of at least 1 rem between the Credits button and the controls `<details>`, so the two do not touch (baseline B8).
5. THE Notice_Screen SHALL render every text through `textContent` and SHALL keep each text's contrast ratio at least 4.5:1 against its background (`haunted-radio-ui` Requirement 8.9, 12.1).
6. WHILE Reduced_Motion is on, THE Notice_Screen SHALL run no animation and no transition and SHALL produce no Flash (`haunted-radio-ui` Requirement 7.1, 7.4).

### Requirement 13: Credits screen as a modal overlay

**User Story:** As a player who opens the credits, I want them to appear as a dimmed overlay over the radio, so that the credits read as a dialog rather than a block at the bottom of the page.

#### Acceptance Criteria

1. THE Credits_Screen SHALL appear as a centred panel over a dimmed overlay that covers the radio, and over the Notice_Screen when it is opened from there, rather than as a block in the page flow (baseline B6).
2. THE Credits_Screen SHALL stay the existing dialog (`role="dialog"`, `aria-modal="true"`) with the rest of the page made inert while it is open, keeping every behavior of `haunted-radio-ui` Requirement 13 (`haunted-radio-ui` Requirement 13.2, 13.7, 13.8).
3. THE Credits_Screen SHALL keep showing the Credit_Line, the Repository_Link, the license name, the copyright line and the voice list as text, each written through `textContent` or a non-executable attribute (`haunted-radio-ui` Requirement 13.3 to 13.6, 13.10; Requirement 12.1).
4. THE dimmed overlay SHALL carry no focusable element and SHALL not announce itself; focus goes to the Credits_Screen heading on open and back to the opener on close (`haunted-radio-ui` Requirement 13.2, 13.8).
5. WHILE Reduced_Motion is on, THE Credits_Screen and its overlay SHALL show in their final form with no animation and no transition, and SHALL produce no Flash (`haunted-radio-ui` Requirement 7.1, 7.4).
6. THE overlay and panel SHALL be drawn with CSS or inline SVG and no `style` attribute (`haunted-radio-ui` Requirement 12.4).

### Requirement 14: One visible caption

**User Story:** As a player, I want the scene text shown once, not twice, so that the screen is clean, while screen reader and caption behavior stay correct.

#### Acceptance Criteria

1. THE Radio_UI SHALL show the text of a narration, hint or bulletin line in exactly one visible place, the Caption_Area (`#caption`), and SHALL not also show that text in a second visible element (baseline B5).
2. THE Radio_UI SHALL keep exactly one element with `aria-live="polite"`, the Live_Region, and SHALL keep no element with `aria-live="assertive"` or `role="alert"` (`haunted-radio-ui` Requirement 8.2).
3. THE Caption_Area SHALL not be a live region, so the scene text is announced by a screen reader only once, through the Live_Region, and not a second time from the Caption_Area; this resolves `haunted-radio-ui` Open Question 1 (`haunted-radio-ui` Requirement 6, 8.2).
4. THE Radio_UI SHALL keep every criterion of `haunted-radio-ui` Requirement 6 true: the Caption_Area shows the full transcript of each spoken line in the current locale within 200 ms (6.1, 6.2, 6.5), stays visible in every locale and Reduced_Motion state with no control to hide it (6.3), renders at a contrast ratio of at least 4.5:1 (6.4), holds its caption until the next clip replaces it (6.6), and follows a locale switch (6.7).
5. THE Radio_UI SHALL keep every criterion of `haunted-radio-ui` Requirement 8 true that concerns announcements, in particular: the Live_Region carries the `announce`, `reask`, `clarify` and `offer_options` text in the current locale (8.3), no Game_Text is shown that is absent from both the Live_Region and the elements exposed to assistive technology (8.6), and an identical text written again is still announced again (8.12).
6. WHEN a narration, hint or bulletin line plays, THE Radio_UI SHALL put its text in the Live_Region and in the Caption_Area, keeping the single Live_Region write per routed batch that the Radio_UI already performs (`haunted-radio-ui` Requirement 8.3).

### Requirement 15: Responsive layout

**User Story:** As a player on a phone or a player who zooms in, I want the whole radio to work at 390 px width and at 200% zoom, so that no content is lost and I never scroll sideways.

#### Acceptance Criteria

1. WHEN the viewport is 390 px wide, THE Radio_UI SHALL show every control and every caption with no content lost and with no horizontal scrollbar on the page (`haunted-radio-ui` Requirement 8; visual-design steering; resolves `haunted-radio-ui` Open Question 14).
2. WHEN the browser zoom is 200%, THE Radio_UI SHALL show every control and every caption with no content lost and with no horizontal scrollbar on the page (resolves `haunted-radio-ui` Open Question 14).
3. THE Radio_UI SHALL keep every control reachable by the Tab key and operable at 390 px width and at 200% zoom, in the same order as at the default size (`haunted-radio-ui` Requirement 8.1).
4. THE Radio_UI SHALL keep the Dial labels on at most two lines at 390 px width, as Requirement 4.7 states (`haunted-radio-ui` Requirement 2.1).
5. THE Radio_UI SHALL keep every text's contrast ratio at least 4.5:1 at 390 px width and at 200% zoom (`haunted-radio-ui` Requirement 8.9).

### Requirement 16: Logo and favicon

**User Story:** As a judge and a player, I want the game to have a mark in the radio's style, so that it looks finished.

#### Acceptance Criteria

1. THE Radio_UI SHALL add a new `public/logo.svg` drawn in the dark, warm, amber tube-radio style, as an inline or same-origin SVG with no external reference and no `style` attribute (`haunted-radio-ui` Requirement 12.3, 12.4; baseline B10).
2. THE `public/favicon.svg` SHALL stay in the same visual style as `public/logo.svg` (visual-design steering).
3. THE Logo SHALL be decorative where it is shown, carrying `aria-hidden="true"` or an accessible name that names the game, and SHALL contain no focusable element unless it is itself a link to the game (`haunted-radio-ui` Requirement 4.4).
4. THE Logo and favicon SHALL load only from the same origin and SHALL add no external URL and no Content Security Policy change (`haunted-radio-ui` Requirement 12.3).

### Requirement 17: First-paint phase attribute

**User Story:** As the front end, I want the body to carry a phase before the script runs, so that the very first paint already shows the notice look and the gap in the contract is closed.

#### Acceptance Criteria

1. THE `index.html` markup SHALL set `data-phase="notice"` on the `<body>` element, so the first paint carries a phase before `main.ts` boots (front contract section 8; `dead-air-story-engine` Requirement 22; baseline B9).
2. THE `main.ts` module SHALL keep writing `data-phase` from the phase rule as it does today, and the static `notice` value SHALL match the value `main.ts` writes at boot (`dead-air-story-engine` Requirement 22.2).
3. THE `index.html` markup SHALL set no other `data-phase` value and SHALL add no inline script and no `style` attribute to set it (`haunted-radio-ui` Requirement 12.2, 12.4).

### Requirement 18: Optional display font

**User Story:** As the engine owner, I want a display font added only after I approve it, so that the dial and titles can look like a period radio without breaking the licensing and dependency rules.

#### Acceptance Criteria

1. THE body text of the Radio_UI SHALL keep the current serif font stack, and the Display_Font SHALL be used only for the Dial and the titles (visual-design steering; baseline B12).
2. WHERE the engine owner has approved the Display_Font, THE Radio_UI SHALL self-host the font file under `public/` and SHALL load it only from the same origin with no Content Security Policy change, which `default-src 'self'` already permits for same-origin fonts (`haunted-radio-ui` Requirement 12.3).
3. WHERE the engine owner has not approved the Display_Font, THE Radio_UI SHALL add no font file and SHALL use the current serif font stack for the Dial and the titles (team-boundaries; visual-design steering).
4. WHERE the Display_Font is the candidate verified today, THE Radio_UI SHALL use Limelight by Nicole Fally / Sorkin Type Co, licensed under SIL OFL 1.1 with the Reserved Font Name "Limelight", shipping the original TTF unmodified with no subsetting and no format change to respect the Reserved Font Name, and SHALL use it only at a font size of 1.25 rem or larger.
5. WHERE the Display_Font is added, THE repository SHALL credit the font in `THIRD_PARTY.md` with its license and SHALL ship the font's `OFL.txt` next to the font file (hackathon-rules; tech steering).
6. WHERE the Display_Font is added, THE text that uses it SHALL keep a contrast ratio of at least 4.5:1 against its background, as checked by `test/player-units.test.ts` (`haunted-radio-ui` Requirement 8.9).
7. WHERE the Display_Font is not available to the browser, THE Radio_UI SHALL fall back to the current serif stack with no loss of text (`haunted-radio-ui` Requirement 8.6).

### Requirement 19: First_Person_View

**User Story:** As a sighted player, I want the big panel of the radio to show the place I am in from my own eyes, with doorways where the exits I know are and soft lights where the sounds are, and I want it to move when I turn or walk, so that the screen feels alive and haunting, while blind players lose nothing.

This requirement replaces the radar presentation of Requirement 9 (see the note under Requirement 9).

#### Acceptance Criteria

1. THE Visualizer SHALL draw the First_Person_View on the existing single `canvas.radar` inside the Game_Surface, with the Canvas 2D context in `src/player/visualizer.ts`, `src/player/main.ts` and the new pure module `src/player/props.ts` (and, from Requirement 21, `src/player/scenery.ts`) only, using no WebGL, no new runtime dependency and no image file other than same-origin SVG files under `public/` (the existing files, and any new hand-written same-origin SVG this spec adds, each with presentation attributes only, no `<style>` element and no external reference); `src/player/scenery.ts` is a fifth module that may draw on the Canvas 2D context, and `main.ts` may keep one Offscreen_Canvas created in script and never attached to the DOM (Requirement 2.1, 2.3; amended by Requirements 20 and 21).
2. THE First_Person_View SHALL draw only lines, filled surfaces and gradients whose colours are blends, with alpha, of `#000000`, RING_COLOUR `#3a2f22`, MARK_COLOUR `#e8a33d` (`--amber`) and HIGHLIGHT_COLOUR `#ffb347`, on the black Game_Surface background, and MAY use the single Danger_Accent dark red colour `#7a1f14` for danger only, as Requirement 20.6 allows; `src/player/scenery.ts` MAY also use the scenery accents BONE `#cfc4ae` and NIGHT `#1c2633` for drawn detail only, and Danger_Accent for the ON AIR lamp, the light under the Booth door, the Booth carpet runner, the Static_Burst and the Shadow_Figure (visual-design steering; amended by Requirements 20 and 21).
3. THE First_Person_View SHALL draw a Floor_Grid in perspective on the floor plane, with a line brightness that does not increase with distance from the player, so that the grid fades into the dark.
4. THE First_Person_View SHALL draw one Horizon_Line across the full width of the view.
5. THE First_Person_View SHALL draw one Doorway_Frame for each Known_Exit of the current node (Requirement 7.1) whose Exit_Direction (Requirement 7.5, computed by the same function) is ahead, left or right, placing an ahead Doorway_Frame in the centre of the view, a left Doorway_Frame on the left wall and a right Doorway_Frame on the right wall.
6. WHEN at least one Known_Exit of the current node has the Exit_Direction behind, THE First_Person_View SHALL draw one faint Behind_Arrow at the bottom centre of the view.
7. THE First_Person_View SHALL draw a Doorway_Frame or a Behind_Arrow only for a Known_Exit of the current node, so that the view never shows an exit the Engine has not named (Requirement 7.2, 7.4).
8. THE First_Person_View SHALL draw each Blip that `soundRadar` returns and that lies in front of the player as one Sound_Light, placed by the View_Projection from the Blip's `azimuthDeg`, `elevationDeg` and `distance`; this resolves Open Question 5 (Blip elevation).
9. THE First_Person_View SHALL draw each Sound_Light at a size and a brightness that do not increase as the Blip's `distance` grows, and at a brightness that does not decrease as the Blip's `gain` grows.
10. IF a Listener_Space point lies less than 0.1 m in front of the player, or behind the player, THEN THE View_Projection SHALL return no screen point, and THE First_Person_View SHALL draw no Sound_Light for that Blip.
11. WHILE Reduced_Motion is off, THE First_Person_View SHALL draw the Sound_Light of each Blip whose `moving` is true at the Blip's current position on every frame, with a Trail whose points live at most 700 ms and whose brightness only decreases with age.
12. WHILE Reduced_Motion is off, WHEN the state `facingDeg` changes, THE First_Person_View SHALL Pan from the current Shown_Facing to the new `facingDeg` along the shortest angle in 400 ms ± 50 ms, with no jump; a turn that starts during a Pan SHALL start from the current Shown_Facing.
13. WHILE Reduced_Motion is off, WHEN the state `nodeId` changes, THE First_Person_View SHALL run a Walk_Motion that moves the Floor_Grid forward by one grid cell and fades in the Doorway_Frames and Sound_Lights of the new node in 600 ms ± 50 ms; a walk that starts during a Walk_Motion SHALL continue from the current grid shift and fade value instead of restarting them.
14. WHILE Reduced_Motion is off, THE First_Person_View SHALL apply an Idle_Sway with a period of at least 3 seconds and an offset of at most 4 CSS px in each axis, and a Light_Flicker to each Sound_Light with a period of at least 1.5 seconds and a brightness change of at most 15 % of that light's brightness.
15. THE First_Person_View SHALL produce no Flash: every time-driven change of brightness (Light_Flicker, Walk_Motion fade, Trail fade, Sound_Light fade) SHALL be a bounded change that completes at most one cycle, or one one-way fade, per second for each element, which stays below the limit of three repeats in 1 second (Requirement 2.6; visual-design steering).
16. WHILE Reduced_Motion is on, THE First_Person_View SHALL draw one still snapshot after each step that is not a `tick`, after a Station change, after a restart and when the Credits_Screen closes, with the Shown_Facing equal to `facingDeg`, no Pan, no Walk_Motion, no Idle_Sway, no Light_Flicker, a still Trail, no per-frame call to `soundRadar` and no per-frame redraw (Requirement 2.5, 9.7).
17. WHILE Reduced_Motion is off, THE Visualizer SHALL call `soundRadar` at most once per animation frame (Requirement 9.6).
18. THE First_Person_View SHALL use only data the Radio_UI already holds: the `soundRadar` result, the exits of the current node, the Known_Exit set, `facingDeg` and `nodeId`, with no change to any file in `src/engine/` or `story/`.
19. THE First_Person_View SHALL stay decorative inside the `aria-hidden` canvas, SHALL contain no focusable element, SHALL ignore pointer and keyboard input, and SHALL never be the only way to learn an exit or the place of a sound, which the Mixer's spatial audio and the Engine's `announce`, `offer_options` and `listen` text already give (Requirement 2.7, 9.9).
20. IF `soundRadar` returns an empty list, or the current node has no Known_Exit (an ending node included), THEN THE First_Person_View SHALL draw the Floor_Grid and the Horizon_Line with no Sound_Light or no Doorway_Frame respectively, and SHALL show no error.
21. THE Game_Surface SHALL keep its current box from `src/player/style.css` at every viewport size, with no round scope and no change of height rule, so that at 1280×900 the whole `#caption` box stays inside the viewport with the page scrolled to the top on the first scene of each Station, and at 390×844 the view keeps the same box as before this requirement (Requirement 15; "Caption above the fold" in `tasks.md`).
22. THE Visualizer SHALL lay the Phosphor_Screen of Requirement 9.1 (scanlines, vignette and glass tint) over the First_Person_View, inside the Game_Surface's current box.
23. THE Station_Silhouettes of Requirement 11 SHALL stay a faint backdrop behind the Cabinet, changed only in their placement by Requirement 11.7, and THE First_Person_View SHALL draw no Station_Silhouette of its own.
24. THE spec SHALL add fast-check property tests in `test/radio-visual.properties.test.ts` for the View_Projection, for the Doorway_Frame placement, for the bounds and rates of the Pan, Walk_Motion, Idle_Sway and Light_Flicker functions, and for the Trail fade, and Vitest unit tests in `test/radio-visual.units.test.ts` for the Doorway_Frame placement at all 16 pairs of exit `headingDeg` and `facingDeg` (Requirement 2.10).

**Note: Requirement 20 (Haunted_Scenery) builds on this requirement.** The Floor_Grid of 19.3 becomes the floor of the
Room_Shell, and the Doorway_Frames of 19.5 are drawn as Doorway_Openings cut in the Room_Shell walls (Requirement
20.1). Requirements 19.1 and 19.2 are amended above. Every other criterion of Requirement 19 still holds.

**Note: Requirement 21 (Lit_Scenery) amends Requirements 19.1, 19.2 and 20.36.** 19.1 now allows the module
`src/player/scenery.ts` and one Offscreen_Canvas that is never attached to the DOM. 19.2 now allows filled surfaces and
gradients in the palette blends, the scenery accents BONE and NIGHT, and Danger_Accent for the ON AIR lamp, the light
under the Booth door, the Booth carpet runner, the Static_Burst and the Shadow_Figure. 20.36 now yields to `propUnder`
when the scene carries it. Every other criterion of Requirements 19 and 20 still holds.

### Requirement 20: Haunted_Scenery

**User Story:** As a sighted player, I want the place I am in to feel like a real, haunted room that reacts to the
story and grows more frightening as the intensity rises, so that the screen is alive and scary, while blind players
lose nothing and no rule of the First_Person_View is broken.

This requirement builds on Requirement 19 and keeps every rule Requirement 19 keeps. It changes no file in
`src/engine/` or `story/`.

#### Acceptance Criteria

1. THE First_Person_View SHALL draw a Room_Shell of a floor, two side walls at `WALL_M`, a ceiling at a fixed height and a back wall at `DOOR_AHEAD_M` or beyond, and SHALL draw each Doorway_Frame of Requirement 19.5 as a Doorway_Opening cut in the matching wall, keeping the Floor_Grid of Requirement 19.3 as the floor of the Room_Shell (Requirement 19.3, 19.5).
2. THE First_Person_View SHALL apply Depth_Fog so that the drawn brightness of the Room_Shell, every Prop, every Doorway_Opening and every Sound_Light does not increase as its distance from the player grows, fading into black with distance (Requirement 19.3, 19.9).
3. THE First_Person_View SHALL draw one Prop for each sound source of the current node whose Listener_Space point is in front of the player, at that source's Listener_Space position from `blipToListenerPoint` and the View_Projection, choosing the Prop_Kind from the source's `soundRef` through the Prop_Table in `src/player/props.ts` (Requirement 19.8, 19.18). (Refined by the "Props always visible" change: the Prop stands at its Prop_Anchor, criteria 24, 29, 30 and 33, and a source that is not in front of the player gets an Edge_Silhouette, criterion 22.)
4. THE Prop_Table SHALL hold an entry for every `soundRef` used in `story/tower.json`, `story/maze.json` and `story/booth.json`, and IF a source's `soundRef` is not in the Prop_Table, THEN THE First_Person_View SHALL draw the Fallback_Prop, the soft amber Sound_Light of Requirement 19.8 (Requirement 19.8).
5. IF a source's Prop_Anchor is behind the player or closer than `NEAR_M`, THEN THE First_Person_View SHALL draw no Prop at a projected point for that source and SHALL draw its Prop as an Edge_Silhouette on the source's side (criterion 22), which gives the side only, as the spatial audio already does; a Fallback_Prop for such a source draws nothing (Requirement 19.10, 19.19). (Amended by the "Props always visible" change. The earlier text drew no Prop at all for such a source. See "Resolved during analysis" item 29.)
6. THE First_Person_View SHALL keep the amber phosphor palette of Requirement 19.2 for every drawn element and SHALL use the single Danger_Accent dark red colour only for the ON AIR lamp Prop, the Static_Burst tint and the Shadow_Figure edge (Requirement 19.2).
7. THE First_Person_View SHALL draw a Flashlight_Cone around the view centre that sways with the Idle_Sway and pans with the Pan, and outside the cone SHALL keep the Room_Shell at or above a fixed minimum ambient level so its edges stay readable (Requirement 19.12, 19.14).
8. THE First_Person_View SHALL compute its scenery from the Fear_Params, a pure function of the Fear_Level (the value of `body[data-intensity]`, the game state `intensity`), giving fog density, flicker depth and rate, Film_Grain strength, Radio_Static strength, Idle_Sway period and Shadow_Figure chance (Requirement 2.6).
9. THE Fear_Params SHALL be bounded at every level and monotone in the Fear_Level: a higher level SHALL give no less fog, flicker, Film_Grain, Radio_Static or Shadow_Figure chance and no shorter Idle_Sway period (a slower breathing sway) (Requirement 2.6).
10. IF the Fear_Level given to the Fear_Params is not an integer from 1 to 3 (a fraction, out of range, or not finite), THEN THE Fear_Params SHALL clamp it to the range 1 to 3 as `clampLevel` does (Requirement 2.6).
11. WHILE Reduced_Motion is off AND the Fear_Level is 3, THE First_Person_View SHALL rarely draw one Shadow_Figure at the edge of the Flashlight_Cone, decided by a hash of the state (the `nodeId`, the visited-node count and `facingDeg`) with no use of `Math.random`, never over a Doorway_Opening, and SHALL remove the Shadow_Figure on the next change of `facingDeg` or `nodeId` (Requirement 2.7, 19.19).
12. THE Shadow_Figure SHALL be a silhouette only, with no graphic gore and no recognisable real person, and SHALL carry no game information, so it is decorative and `aria-hidden` like the rest of the view (Requirement 2.7, 19.19; product content limits).
13. WHEN a step is a Scare or a Lock_Fail, THE First_Person_View SHALL play one Static_Burst (one rise-and-fall) and one Camera_Shake (Requirement 2.6).
14. THE Static_Burst SHALL play at most once per qualifying step and SHALL keep a cooldown of at least 1 second between bursts, so repeated Lock_Fails cannot flash (Requirement 2.6).
15. THE Camera_Shake SHALL be a one-shot offset bounded to a fixed number of CSS pixels and SHALL settle within 300 milliseconds (Requirement 2.5, 2.6).
16. THE First_Person_View SHALL produce no Flash in any part added by this requirement: the fear flicker SHALL complete at most three luminance cycles in any 1 second window (the design keeps a margin at Fear_Level 3), the Film_Grain and Radio_Static SHALL change their drawn frames no more than three times in any 1 second window, and the Static_Burst cooldown of criterion 14 SHALL keep bursts below the same limit (Requirement 2.6; visual-design steering).
17. WHILE Reduced_Motion is on, THE First_Person_View SHALL draw no Idle_Sway, no fear flicker, no Camera_Shake, no animated Film_Grain and no Shadow_Figure, SHALL play no Static_Burst, and SHALL keep the still-snapshot behaviour of Requirement 19.16, and a still (non-animated) fog and grain texture is allowed (Requirement 2.5, 19.16).
18. THE First_Person_View SHALL keep every decorative rule of Requirement 19.19: it stays inside the `aria-hidden` canvas, holds no focusable element, ignores pointer and keyboard input, and is never the only way to learn an exit or the place of a sound, which the Mixer's spatial audio and the Engine's `announce`, `offer_options` and `listen` text already give (Requirement 2.7, 19.19).
19. THE First_Person_View SHALL keep the caption above the fold at 1280×900 on the first scene of each Station and SHALL keep the `#surface` box at 390×844 unchanged, as Requirement 19.21 requires (Requirement 19.21).
20. THE First_Person_View SHALL call `soundRadar` at most once per animation frame, reusing its Blips for both the Sound_Lights and the Props, and SHALL read only `soundRadar`, the exits of the current node, the Known_Exit set, `facingDeg`, `nodeId` and the Fear_Level, with no change to any file in `src/engine/` or `story/` (Requirement 9.6, 19.17, 19.18).
21. THE spec SHALL add fast-check property tests in `test/radio-visual.properties.test.ts` for the Fear_Params (bounded and monotone in level, clamp of a bad level), for the Flash limit of the fear flicker, the Film_Grain and the Static_Burst, and for the Shadow_Figure rule (only at level 3, deterministic in the state, gone after a turn or step), and Vitest unit tests in `test/radio-visual.units.test.ts` for the Prop_Table coverage over every `soundRef` in `story/*.json` and for the Prop and scenery drawing (Requirement 2.10).

Criteria 22 to 35 come from the "Props always visible" change. Every rule of criteria 1 to 21 still holds, with 20.5
amended and 20.3 refined as noted above.

22. IF a drawn-kind Prop's Prop_Anchor is behind the player, closer than `NEAR_M`, or projects outside the canvas width, THEN THE First_Person_View SHALL draw that Prop as an Edge_Silhouette at the left canvas edge when the Prop_Anchor's Listener_Space x at the Shown_Facing is negative, and at the right canvas edge when that x is positive, and SHALL draw no Edge_Silhouette when the Prop_Anchor is behind the player and that x has an absolute value below `EDGE_BEHIND_EPS_M` (0.05 m), except that the room carousel (anchor rule `room`) keeps its right-edge Edge_Silhouette even then, so `m_carousel` at a facing of 180 still shows a Prop, because a source straight behind the player would read as a false exit at the right edge (criterion 5; "Resolved during analysis" item 29; the checkpoint 26b finding).
23. THE First_Person_View SHALL draw every Edge_Silhouette with its own Prop shape at a fixed height of 20 % of the canvas height (smaller only when that would make the shape wider than 25 % of the canvas width), with its base at 80 % of the canvas height, fully inside the canvas, and with no Flashlight_Cone factor on its alpha, so its size and place say the side and nothing about distance or exits (criterion 18).
24. WHEN a source of the current node is a Self_Source, THE First_Person_View SHALL draw its Prop standing on the floor plane 1.5 m straight ahead of the player at the view centre, at a yaw offset of 0 so the Prop stays ahead during a Pan.
25. THE First_Person_View SHALL compute the Depth_Fog of every Prop from its depth clamped to at most 8 m (the projected depth on screen, the horizontal distance for an Edge_Silhouette), so a Prop beyond 8 m keeps the fog of 8 m (criterion 2).
26. THE First_Person_View SHALL draw every Structural_Prop, the ON AIR lamp Prop and the `lampBuzz` Prop at an alpha of at least 0.35 times the Walk_Motion fade (`placeAlpha`), after Depth_Fog and the Flashlight_Cone, so at rest such a Prop never goes below alpha 0.35 (criteria 2, 7). The `lampBuzz` Prop joins the floored kinds with the owner's approval (task 25.29) because the buzz source at `f3_landing` has a source alpha of 0.031, which Depth_Fog alone would hide.
27. WHEN a Prop is drawn on screen at a depth of 3 m or less, THE First_Person_View SHALL draw it at least 14 % of the canvas height tall, and THE First_Person_View SHALL draw every Prop at most 60 % of the canvas height tall and no taller than the same Prop at a smaller depth, except that the ON AIR lamp Prop SHALL be drawn at least `ONAIR_MIN_FRAC` (0.10) of the canvas height tall at every depth, a constant floor that keeps the lamp readable at 1280×900 and does not raise the height as the depth grows (the checkpoint 26b finding).
28. IF an on-screen Prop's drawn box crosses the top or the bottom canvas edge, THEN THE First_Person_View SHALL shift that Prop vertically by the smallest amount that puts its whole drawn box inside the canvas.
29. THE First_Person_View SHALL draw every Structural_Prop standing with its base on the floor plane (y = −`EYE_HEIGHT_M` in Listener_Space) at its source's Listener_Space x and z.
30. WHEN a carousel-kind source of the current node is a Self_Source, THE First_Person_View SHALL draw exactly one carousel Prop for all carousel-kind sources of that node, standing on the floor plane 4 m ahead of the player along the Arrival_Facing, at a place that does not depend on time or on the position of the orbiting bells source.
31. WHEN the state `nodeId` changes, the selected Station changes or the game restarts, THE Radio_UI SHALL store the state `facingDeg` as the Arrival_Facing in the `main.ts` view state, reading no data other than `facingDeg` and `nodeId` (criterion 20).
32. WHEN the player turns, THE First_Person_View SHALL keep the carousel Prop of criterion 30 at the same place in the room, so it turns with the room during the Pan and may leave the view and become an Edge_Silhouette (criteria 22, 30; Requirement 19.12).
33. IF a source's Listener_Space point is below the floor plane, THEN THE First_Person_View SHALL place its Prop_Anchor on the floor plane at the source's x and z and SHALL draw steps going down from the floor line at the Prop's base, with the Prop's own shape at the foot of the steps when its Prop_Kind is not `stairs`.
34. WHEN the First_Person_View draws the first frame at `f6_landing`, `f3_landing`, `m_carousel` or `b_lobby` at the Arrival_Facing, THE First_Person_View SHALL draw at least one Prop, on screen or as an Edge_Silhouette, at an alpha of at least 0.35, where the Prop at `f3_landing` is the `lampBuzz` Prop on screen (criterion 22; the checkpoint 26 finding).
35. THE spec SHALL add fast-check property tests in `test/radio-visual.properties.test.ts` for the Prop placement (on screen or an Edge_Silhouette on the source's side), the alpha floor and fog clamp, the floor-plane base, the minimum Prop height and the carousel anchor, and Vitest unit tests in `test/radio-visual.units.test.ts` for the Structural_Prop list, the Prop_Anchor rules and the four nodes of criterion 34 at their Arrival_Facing (Requirement 2.10).

Criterion 36 comes from the checkpoint 26b findings (the faint drip stays as specified).

36. THE First_Person_View SHALL fill the box of every drawn Prop placement with opaque black (the background colour, so the palette gains no entry) at the Prop's shown alpha factor with canvas 2D, before it strokes that Prop's shape, so the Floor_Grid and the Doorway_Frame lines do not show through an outline-only Prop. WHEN the scene carries `propUnder` (Requirement 21.12), THE First_Person_View SHALL call `propUnder` for that placement instead of the black box fill (Requirement 21).

Criteria 37 and 38 come from the checkpoint 26c findings.

37. THE First_Person_View SHALL draw the ON AIR lamp Prop so that its visible outline, and not only its box, has a visible height of at least 0.10 times the canvas height at every depth up to 12 m (the guaranteed box of criterion 27 is `ONAIR_MIN_FRAC` = 0.12 times the canvas height), with the inner bar filling the outline in proportion and the Danger_Accent colour kept (criteria 6, 27).
38. THE First_Person_View SHALL draw the `tv` Prop as a squat screen that is wider than tall, with a rounded screen outline, an inner glow ellipse and short legs or a stand, and with no door-height frame and no handle, so that the `tv` Prop does not read as a door (Open Question 11; criteria 22, 27).

### Requirement 21: Lit_Scenery

**User Story:** As a sighted player, I want the haunted room drawn as lit walls, floor, ceiling and solid objects with a warm, foggy atmosphere, so that the screen looks like a real place instead of wire lines on black, while blind players lose nothing and no rule of the First_Person_View is broken.

This requirement builds on Requirements 19 and 20 and amends 19.1, 19.2, 19.5 and 20.36. It changes no file in `src/engine/` or `story/`.

#### Acceptance Criteria

1. THE Visualizer SHALL draw the Lit_Scenery from the new module `src/player/scenery.ts`, which exports `paintScenery(g, width, height, input)`, `paintPropUnder`-style `paintPropUnderlay(g, pl, tMs | null, onAirText)` and `paintAtmosphere(g, width, height, input)`, and which reads no clock and calls no `Math.random`.
2. WHEN `paintScenery` is called, THE Lit_Scenery SHALL fill the canvas with black, then draw the floor, the ceiling, the back wall and the two side walls as Scenery_Cells of 0.2 m, or of 0.4 m when `input.coarse` is true.
3. WHILE `input.coarse` is false, THE Lit_Scenery SHALL split a Scenery_Cell that is wider than 26 CSS px into 2 by 2 cells, at most twice, and WHILE `input.coarse` is true, THE Lit_Scenery SHALL split no cell.
4. THE Lit_Scenery SHALL skip a Scenery_Cell that lies off the canvas, that does not project, or whose centre lies inside a Doorway_Opening (`doorwayQuad`).
5. THE Lit_Scenery SHALL compute the light `a` of a Scenery_Cell as `0.02 + 0.44 * fog * coneFactor^1.6` plus the terms of the lamps in `input.lamps`, multiplied by the surface base (floor 1, walls 0.9, ceiling 0.32) and by a deterministic stain term, with no grime on the ceiling, so that deep blacks stay.
6. WHEN a lamp in `input.lamps` has `danger` set to true, THE Lit_Scenery SHALL add that lamp's term to the red channel of the Scenery_Cell and not to the amber light.
7. THE Lit_Scenery SHALL colour a Scenery_Cell by a ramp from black to RING_COLOUR over `a` in [0, 0.3], to MARK_COLOUR over [0.3, 1.1], to HIGHLIGHT_COLOUR over [1.1, 1.7], plus DANGER_ACCENT times `1.6 * clamp(red)`.
8. THE Lit_Scenery SHALL draw each Scenery_Cell opaque with a 0.8 px stroke of the same colour, and SHALL fill each Doorway_Opening quad with pure black.
9. WHERE the scene carries `shellScale`, THE First_Person_View SHALL multiply the base alpha of the walls, the ceiling, the Floor_Grid and the Horizon_Line by `shellScale`, treating a missing or non-finite value as 1 and clamping the value to [0, 1].
10. WHERE the scene carries none of `shellScale`, `propUnder` and `frameScale`, THE `paintView` function SHALL issue the same canvas calls as before this requirement.
11. WHERE the scene carries `propUnder`, THE `paintView` function SHALL call `propUnder` for each drawn Prop placement instead of the black box fill of Requirement 20.36.
12. THE `paintPropUnderlay` function SHALL draw a Prop_Solid for each of the kinds `lampBuzz`, `stairs`, `door`, `carousel`, `mirror`, `gate`, `phone`, `tv`, `elevator` and `onAir`, and a RING_COLOUR box for every other kind.
13. THE Prop_Solids SHALL use only blends of the palette colours of Requirement 19.2, BONE and NIGHT for drawn detail, and DANGER_ACCENT only for the ON AIR Prop, the light under the Booth door, the Booth carpet runner, the Static_Burst and the Shadow_Figure.
14. THE `main.ts` module SHALL keep one Offscreen_Canvas, created in script with a margin of `(SWAY_PX + SHAKE_PX) * dpr` on every side and never attached to the DOM, and SHALL call `paintScenery` on it.
15. THE `main.ts` module SHALL repaint the Offscreen_Canvas only when the node, `facingDeg`, the shown yaw offset, the canvas size, the Fear_Level, the Station or the set of lamps changes, and SHALL repaint it with `coarse` true while a Pan runs.
16. WHEN the First_Person_View draws a frame, THE `main.ts` module SHALL call `paintView` with `shellScale` 0 and `frameScale` 0, then blit the Offscreen_Canvas with the `destination-over` composite operation at `(swayX - margin, swayY - margin)`.
17. THE `src/player/style.css` file SHALL give `.glow` a `z-index` of 1 with `mix-blend-mode: screen`, and `.phosphor` a `z-index` of 2, so that the order from bottom to top is the canvas, the glow and the Phosphor_Screen.
18. THE `paintAtmosphere` function SHALL draw a warm bloom with a peak alpha of 0.06, three fog bands at the floor depths 2.5 m, 4.1 m and 5.7 m that drift over 40 s, 70 dust motes inside the Flashlight_Cone, the lamp glows scaled by the fear dim factor, and a vignette.
19. WHEN `paintAtmosphere` or `paintPropUnderlay` is called with a time of `null`, THE Lit_Scenery SHALL draw its still form as if `t` were 0.
20. THE Lit_Scenery SHALL draw Station_Dressing for the `tower`, `maze` and `booth` Stations chosen by `input.station`, and the common skirting, wainscot and side-door leaves swung 0.45 rad, and SHALL draw no Station_Dressing when `input.station` is null.
21. WHILE the Shadow_Figure is shown under the rules of Requirement 20.11 (Fear_Level 3), THE Lit_Scenery SHALL draw its lower body, and THE `drawShadowFigure` function SHALL stay unchanged.
22. THE Lit_Scenery SHALL produce no Flash: no part added by this requirement SHALL change luminance more than three times in any 1 second window, the lamp glows SHALL follow the existing fear flicker at 2 Hz or less, and the fog bands and the dust motes SHALL drift over 40 s or more (Requirement 2.6).
23. WHILE Reduced_Motion is on, THE Lit_Scenery SHALL pass a time of `null` and SHALL show every part added by this requirement still (Requirement 2.5, 19.16).
24. THE Lit_Scenery SHALL use no WebGL, no bitmap image, no SVG backdrop, no font file, no new dependency, no external URL, no `innerHTML` and no `eval` (Requirement 2.1 to 2.4).
25. THE `.cabinet` element SHALL lay out as the two columns `minmax(0, 2fr) minmax(0, 1fr)` at a viewport width of 56em or more, and `#surface` SHALL have a height of `clamp(220px, 52vh, 34rem)`.
26. IF the `#caption` box leaves the viewport at 1280×900 on the first scene of a Station, THEN THE `#surface` height SHALL be lowered to 48vh (Requirement 19.21).
27. THE Lit_Scenery SHALL stay decorative inside the `aria-hidden` canvas and SHALL move no information a blind player needs into the picture: the captions, the sounds, the controls, the focus order and the Live_Region stay unchanged, and `index.html` keeps exactly one `canvas.radar` (Requirement 19.19).
28. THE test suites SHALL keep their totals unchanged, and THE spec SHALL add unit tests for `paintScenery`, `paintPropUnderlay` and `paintAtmosphere` on the recording fake context and fast-check property tests for the cell light bounds and the `shellScale` clamp (Requirement 2.10).
29. WHILE the Lit_Scenery is on, THE `scenery.ts` module SHALL draw each Doorway_Opening as a Door_Frame_Solid: filled jambs and a lintel, lit like the wall the Doorway_Opening sits in and lighter than that wall by a visible margin, around the black opening of criterion 8.
30. WHILE the Lit_Scenery is on, THE First_Person_View SHALL keep every Known_Exit whose Exit_Direction is ahead, left or right visible in the view as a Door_Frame_Solid, so that an exit reads at a glance without an outline (Requirement 19.5, 19.7).
31. WHERE the scene carries `frameScale`, THE `paintView` function SHALL multiply the alpha of the Doorway_Frame strokes by `frameScale`, treating a missing or non-finite value as 1 and clamping the value to [0, 1].
32. WHILE the Lit_Scenery is on, THE `main.ts` module SHALL pass `frameScale` 0 to `paintView`, so that no Doorway_Frame outline is stroked over the Door_Frame_Solid.
33. THE First_Person_View SHALL keep the Behind_Arrow unchanged, and THE Radio_UI SHALL keep the caption, the Live_Region status, the hints and the keyboard path unchanged.
34. THE test suites SHALL keep their totals at 25 files and 849 tests, and THE change of criteria 29 to 32 SHALL edit no test file.

## Resolved during analysis

These ambiguities and conflicts were found while writing and resolved with the safest reading, so design can proceed
without re-opening them:

1. **Exit-button disclosure rule applies to every Station, not only the Maze.** The brief singles out the Maze echo
   world, but "the screen never tells more than the audio already told" is safest applied uniformly. The Known_Exit
   set (Requirement 7.1) is derived from Engine events in every Station; the Maze is the case where it bites hardest
   because exits are announced only after the player turns to face them.
2. **Known exits reset per node.** A player only needs the exits of the current node. The Known_Exit set is emptied on
   a `set_scene` to a different node (Requirement 7.3), so no Exit_Button from a previous node lingers.
3. **Exit-direction mapping.** `headingDeg` is absolute (0/90/180/270) and `facingDeg` is the player's facing. The
   relative heading `(headingDeg - facingDeg + 360) mod 360` gives 0 ahead, 90 right, 180 behind, 270 left
   (Requirement 7.5). This matches how `main.ts` already finds the "behind" exit for the back action.
4. **Listen button versus talk button.** The `listen` action (the `e` key) asks the Engine to describe exits; it is
   not push-to-talk. Requirement 6.5 keeps the listen Navigation_Button separate from the Talk_Button so the
   microphone still starts only on the player's hold of the Talk_Button (`haunted-radio-ui` Requirement 9.1, 9.7).
5. **One visible caption keeps two DOM nodes.** `#caption` stays the Caption_Area and `#status` stays the single
   Live_Region. Today both show the narration (baseline B5); after this spec, the scene text shows visibly only in
   `#caption`, and `#status` keeps being the sole `aria-live="polite"` element (Requirement 14). This resolves
   `haunted-radio-ui` Open Question 1 in favor of a non-live Caption_Area.
6. **Radar under Reduced_Motion shows a still snapshot, not nothing.** `haunted-radio-ui` Open Question 7 asked whether
   to hide the radar or show a snapshot. A snapshot keeps the decorative value without per-frame motion and matches
   the existing `syncRadar` still-frame path, so Requirement 9.7 chooses the snapshot.
7. **200% zoom is a requirement, not just contrast.** `haunted-radio-ui` Open Question 14 is resolved yes: 390 px
   width and 200% zoom with no lost content and no sideways scroll (Requirement 15).
8. **PAD must rise above 0.095.** Requirement 9.5 states the geometry: a rim mark's glow reaches about 0.097 of the
   canvas half-size, so `PAD` of 0.08 clips it. Design will pick a `PAD` that also fits the Trail and Degree_Ticks,
   leaving headroom.
9. **No new dependency, no CSP change, no external font URL.** Every drawn asset is inline SVG, a CSS gradient or a
   same-origin file (Requirement 2). The display font is self-hosted and gated on the owner's approval (Requirement
   18); `default-src 'self'` already covers same-origin fonts, so no CSP change is needed.
10. **Decorative layers never carry sole information.** The Visualizer, Visited_Map, Station_Silhouette, FM_Scale,
    Needle and state looks are all `aria-hidden` and duplicate information the Live_Region and audio already give
    (Requirements 7.7, 8.6 of this spec map to `haunted-radio-ui` Requirement 4.4 and 5.6).
11. **`.playwright-mcp/` and the capture gap (baseline B14).** The missing captures and the untracked scratch folder
    are tooling and repository hygiene, not visual front-end behavior, so they are noted in the baseline but are not
    written as requirements of this spec. They are left for the owner to handle in tooling or `.gitignore` work.
12. **Doorway_Frames show Known_Exits only.** The change request asked for one doorway for each exit of the current
    node. Drawing every exit would show directions the audio has not given, which breaks the disclosure rule of
    Requirement 7 (item 1 above), most of all in the Mirror Maze. Requirement 19.5 and 19.7 therefore draw a
    Doorway_Frame only for a Known_Exit, the same set that gets an Exit_Button. Owner review point.
13. **No silhouette inside the view.** The Game_Surface keeps its black background and the Station_Silhouettes stay
    behind the Cabinet as Requirement 11 has them (Requirement 19.23). The view draws no Station shape.
14. **Walk into a node with no Known_Exit.** The Walk_Motion still runs: the Floor_Grid moves one cell and the
    Sound_Lights of the new node fade in. There is no Doorway_Frame to fade in until the Engine names an exit
    (Requirement 19.13, 19.20).
15. **Ending node.** An ending node draws the Floor_Grid, the Horizon_Line and any Sound_Lights, and no Doorway_Frame.
    The ending look of Requirement 10.5 on the Phosphor_Screen covers the rest. The view adds no ending drawing of its
    own.
16. **Blips behind the player.** A first-person view cannot show a sound behind the player, so such a Blip draws no
    Sound_Light (Requirement 19.10). The spatial audio still places it, so no information is lost.
17. **Locked exits.** A Doorway_Frame looks the same whether its exit is locked or not. The Exit_Button's Lock_Mark and
    the lock prompt in the audio already give the lock state. No new lock drawing is added.
18. **Trail on a turn or a walk.** Trail points are kept in Listener_Space, which changes with `facingDeg` and
    `nodeId`, so the Trail is emptied on a turn and on a walk. A Trail lives at most 700 ms, so the loss is small.
19. **Fast repeated walks and turns.** A new Pan starts from the current Shown_Facing and a new Walk_Motion continues
    from the current fade (Requirement 19.12, 19.13), so a player who presses keys quickly causes no jump and no
    restarted fade, which keeps the Flash bound.
20. **Turn of exactly 180 degrees.** The shortest angle of ±180 degrees is taken as +180 (to the right). A single turn
    is ±90 degrees, so this case appears only when two turns land inside one Pan.

These items were resolved while writing Requirement 20 (Haunted_Scenery):

21. **Fear_Level is the game state intensity.** `main.ts` writes `body[data-intensity]` from `s.intensity`, the knob
    level capped by the Intensity_Ceiling and lowered by a `set_intensity` step. The Fear_Params read that value
    (Requirement 20.8), so the scenery follows the same level the rest of the UI shows. A value that is not an
    integer 1 to 3 is clamped by `clampLevel` (Requirement 20.10).
22. **Scare has no engine event.** `EngineEvent` has no `scare` kind. Scare is defined on the player side from the
    step's events: a `bulletin` event, a `set_scene` to a node of `intensity` 3, or a `set_scene` to a node of higher
    `intensity` than the node the player was in before the step (Requirement 20, Glossary). Lock_Fail is a step whose
    events hold `play_cue` `locked` or `gesture_fail`, which `src/engine/step.ts` emits for a locked exit and a wrong
    lock answer. No `src/engine/` or `story/` change. Owner review point (Open Question 10).
23. **Props disclose nothing new.** A Prop is drawn only where a sound source already plays, at that source's
    Listener_Space position, and only in front of the player (Requirement 20.3, 20.5). So the Props reveal nothing the
    spatial audio does not. Some Prop_Kinds (stairs, elevator doors, a door) look like exits; they get no Exit_Button
    and are not Doorway_Openings, because they are drawn from sound sources, not from exits. Owner review point (Open
    Question 11).
24. **Ambient sources map to an environment effect.** The `amb/*` sources (`amb/rain_street`, `amb/fair_wind`,
    `amb/dawn_birds`) map to an environment Prop_Kind (a drifting texture over the view) rather than a solid object;
    `amb/stairwell_breath` maps to the stairs Prop_Kind, a descending stairwell with a faint breath haze, because the
    Tower needs a visible stairwell and no other `soundRef` gives one. The design Prop_Table marks each entry as a
    solid Prop or an environment effect.
25. **No new SVG file.** Requirement 20 draws the Room_Shell, the Props and the fear effects with pure Canvas 2D
    paths. It adds no SVG file, so the amendment to Requirement 19.1 that permits new same-origin SVGs is kept open
    but unused. Pure Canvas keeps the view free of any new same-origin asset to review.
26. **Danger_Accent stays minimal.** The one dark red colour is used only on the ON AIR lamp Prop, the Static_Burst
    tint and the Shadow_Figure edge (Requirement 20.6). Everything else stays amber. The accent is drawn inside the
    `aria-hidden` canvas, so it carries no text and needs no contrast row.
27. **Shadow_Figure is deterministic.** The figure is decided by a hash of the state, not `Math.random`, so the view
    logic stays pure and testable, and checkpoint 26 can reach a state that shows it by trying knob level 3 and the
    states a unit-test helper lists. It appears only at Fear_Level 3, only with motion on, at most once in a small
    number of steps, never over a Doorway_Opening, and is gone on the next `facingDeg` or `nodeId` change
    (Requirement 20.11).
28. **Reduced_Motion static burst.** Under Reduced_Motion the Static_Burst and the Camera_Shake do not play at all
    (Requirement 20.17), the safest reading, since both are time-driven motion. A still fog and grain texture is
    still allowed in the snapshot.

These items were resolved while writing the "Props always visible" change (Requirement 20.22 to 20.35):

29. **Edge_Silhouettes do not over-disclose (amends 20.5).** Criterion 20.5 drew no Prop for a source behind the
    player, so the view would show nothing the audio had not placed. An Edge_Silhouette keeps that rule: the spatial
    audio already places the source on that side, and the silhouette gives the side only (left or right), at a fixed
    size and place, with no distance and no direction inside the side. It is drawn from a sound source, never from an
    exit: it gets no Exit_Button, it is not a Doorway_Opening, and the Doorway_Frames, the Behind_Arrow and the
    Known_Exit set do not change. A Fallback_Prop behind the player still draws nothing (Requirement 19.10). A source
    straight behind the player (rotated x with an absolute value below `EDGE_BEHIND_EPS_M`, 0.05 m) draws no
    Edge_Silhouette: checkpoint 26b showed `f3_landing` drawing a door at the right edge where there is no exit. This
    replaces the earlier rule that sent x = 0 to the right edge by the choice of item 20, which now concerns the Pan
    only (±180 degrees is +180). This links to Open Question 11: a door, stairs or elevator shape at the edge may still read as a way to
    go, and the owner re-checks it at checkpoint 26b.
30. **The Structural_Prop list.** `src/player/props.ts` marks 14 kinds as `structural`. The owner's list has 9:
    `carousel`, `phone`, `tv`, `elevator`, `door`, `mirror`, `gate`, `tape`, `stairs`. So `drip`, `chime`,
    `speaker`, `lampBuzz` and `onAir` change to `structural: false`. They are small things on a wall or the ceiling,
    so they stay at their source point and do not stand on the floor. This is a code change for a later task.
    `lampBuzz` still gets the alpha floor of criterion 26 (item 31), an owner-approved amendment made in task 25.29.
31. **The ON AIR lamp needs the alpha floor too.** At `b_lobby` the lamp is 12 m away. With the 8 m fog clamp alone,
    its alpha is about 0.04 at Fear_Level 1 (`lightAlpha(0.3, 12)` ≈ 0.17 times `fog(8, 1.4)` ≈ 0.21), which does
    not show. So criterion 26 gives the 0.35 floor to every Structural_Prop and to the ON AIR lamp, the one Prop whose
    `danger` flag is true. No new flag is needed. Task 25.29 adds the `lampBuzz` Prop to the floored kinds, with the
    owner's approval, because the buzz source at `f3_landing` has an alpha of 0.031.
32. **The music box and the carousel.** `sfx/music_box` maps to the `carousel` kind, because it is the carousel's
    music heard from afar in `m_entrance`, `m_hall` and `m_right`. In `m_carousel` both the bells and the music box
    are carousel-kind sources, and the music box is a Self_Source. Drawing it 1.5 m ahead and the bells' carousel 4 m
    ahead would show two carousels on one line. So in that node the carousel-kind sources share one carousel at the
    room anchor (criterion 30), and the 1.5 m rule of criterion 24 covers every other Self_Source (for example the
    mirror whisper in `end_reflection`, the phone line in `b_phone`, the heartbeat in `b_booth` and the door creak
    in `end_door`). Owner review point at checkpoint 26b.
33. **Self_Source uses the horizontal distance.** The music box sits 1 m above the ear at `m_carousel`, so its full
    distance is 1 m, not 0. A Self_Source is judged in x and z only, with a 0.5 m threshold, so a source above or
    below the player still counts.
34. **Arrival_Facing needs no engine data.** The Engine keeps `facingDeg` when the player enters a node (`enter` in
    `src/engine/step.ts` does not change it), so the Arrival_Facing is the `facingDeg` of the step that changed
    `nodeId`. It is a stored past value of `facingDeg`, so the data list of 20.20 still holds. No `src/engine/` or
    `story/` change.
35. **Why the vertical shift (criterion 28) is needed.** On a wide canvas the floor nearer than
    `f × EYE_HEIGHT_M / (height × (1 − HORIZON))`, with `f = (width / 2) / tan(FOV_DEG / 2)`, projects below the
    bottom edge. At the 1280×900 layout (`#surface` about 580×414 px, 46vh tall) that is about 1.6 m, so a
    Self_Source 1.5 m ahead would be cut off, and the steps of the `f6_landing` stairwell (2 m ahead) would hang
    below the bottom edge. At the 390×844 layout (about 350×388 px) the limit is about 1.1 m.
36. **Edge_Silhouettes skip the Flashlight_Cone.** They sit at the canvas edge, where the cone is at its ambient floor
    of 0.08, which would hide them. They still take the Depth_Fog at the clamped distance and the alpha floor.
37. **A mode change does not flash.** A Prop changes between on screen and Edge_Silhouette only when its anchor
    crosses the canvas edge or the player's side plane. That is a change of place, not of brightness. An orbiting
    source (period at least 8 s) or a 400 ms Pan crosses at most once each way per orbit or turn, below the Flash
    limit.
38. **The 14 % rule wins over the old Prop scale cap.** `PROP_MAX_SCALE` capped a Prop at 0.25 × the smaller canvas
    side per metre. A desk phone is about 0.2 m tall, so at 3 m it would be far below 14 %. Criterion 27 draws small
    Props larger than true scale when they are near, with a cap of 60 % of the canvas height.

## Open Questions

These items could not be fully resolved while writing and are recorded for the design phase:

1. **Exact FM-scale mapping.** Requirement 4.3 fixes the three Station positions as low, middle and high on an 88 to
   108 scale and requires them distinct, but the exact pixel or percentage positions and whether the scale is linear
   across 88 to 108 are left to design.
2. **Control_Pad and Exit_Button layout.** Requirements 6 and 7 fix the buttons, their Intents and the direction
   mapping, but the on-screen arrangement (a directional cross, a row, placement around the Game_Surface) is a design
   choice, as long as the Tab order and 390 px and 200% rules hold.
3. **Keyboard shortcut for credits.** `haunted-radio-ui` Open Question 10 is left untouched; this spec adds no new
   key for the Credits_Screen.
4. **Spanish credit line.** `haunted-radio-ui` Open Question 12 is left untouched; the Credit_Line stays English.
5. **Blip elevation.** Resolved by Requirement 19.8. `haunted-radio-ui` Open Question 15 asked how the Visualizer
   should use `elevationDeg`. The First_Person_View places each Sound_Light at its elevation: a sound above the player
   is drawn above the Horizon_Line level of its direction, a sound below is drawn lower.
6. **Display font approval.** Requirement 18 is gated on the engine owner's explicit approval, which has not been
   recorded yet; until it is, no font file is added.
7. **The old radar painter.** `paintRadar`, `blipMarks` and `PAD` stay in `src/player/visualizer.ts` unchanged and are
   no longer drawn, so their existing tests in `test/player-units.test.ts` stay green with no edit. Removing them is a
   later cleanup for the owner to decide; this spec does not do it.
8. **View tuning values.** The field of view, the eye height, the doorway distances and the light sizes in the design
   are first guesses. The owner may tune them at checkpoint 3 within the bounds of Requirement 19.
9. **Doorway disclosure.** Item 12 of "Resolved during analysis" draws Known_Exits only, not every exit as the change
   request said. The owner should confirm this at checkpoint 3.
10. **Scare definition.** "Resolved during analysis" item 22 defines a Scare on the player side as a `bulletin` event
    or a `set_scene` into a node of intensity 3 or of a higher intensity than the previous node. There is no `scare`
    engine event, so this is a best reading from existing data. The owner should confirm it at checkpoint 26, in
    particular whether the Static_Burst and Camera_Shake should also fire on other events (for example a
    `play_cue` `echo_wall` in the Maze).
11. **Props that look like exits.** "Resolved during analysis" item 23 draws Props such as stairs, elevator doors and
    doors wherever a sound source plays, even when they are not Known_Exits. They get no button and are not
    Doorway_Openings, but a sighted player may read a drawn stairwell as a way to go. The owner should confirm at
    checkpoint 26 that this is acceptable and does not over-disclose. The "Props always visible" change adds
    Edge_Silhouettes (Requirement 20.22, "Resolved during analysis" item 29), which also show such shapes at the
    canvas edge for a source beside or behind the player. The owner re-checks this at checkpoint 26b.
12. **Room_Shell and fear tuning values.** The ceiling height, the back-wall distance, the fog curve, the
    Flashlight_Cone angle and ambient floor, the Fear_Params numbers per level, the Shadow_Figure rate and the
    Camera_Shake amplitude in the design are first guesses, bounded by Requirement 20. The owner may tune them at
    checkpoint 26, as with Open Question 8 for Requirement 19.
