# Requirements Document

## Introduction

This spec covers the front end of Dead Air (La Hora Muerta): the haunted tube-radio interface that sits on top of the
Engine and the audio graph. It covers the tube-radio Dial, Static as the loading state, the Intensity_Knob, the
Sound_Radar visualizer, captions, reduced motion, screen-reader parity, the first-load Notice_Screen and the
Credits_Screen required by accessibility rule 10.

Primary source: `docs/front-contract.md` (sections 1 to 7, especially the 10 rules in section 7). Other sources:
`.kiro/steering/product.md`, `tech.md`, `accessibility.md`, `hackathon-rules.md`, `NOTICE`, the current
placeholder `index.html`, and `.kiro/specs/dead-air-story-engine/requirements.md`.

Scope boundary. The front contract splits the work: the Radio_UI (radio, dial, visualizer, layout, motion,
typography) belongs to the designer; the Engine, voice pipeline, audio graph, proxy and security belong to the
backend. This spec only states what the Radio_UI does with the Engine's intents and events. It does not change
Engine behavior, story graph rules, lock rules, audio generation or the proxy. Those stay in
`dead-air-story-engine` (requirements 1, 2, 6, 15, 17, 20, 21) and `voice-mcp`. Where this spec touches a requirement
already stated there (story-engine 3.4, 4.1 to 4.6, 5.1 to 5.3, 7.1, 13.2, 18.2, 21.4), it refines the UI side of that
requirement and does not replace it.

The current `index.html`, `src/player/style.css` and the DOM parts of `src/player/main.ts` are a placeholder. The
designer may replace them, as long as every requirement below still holds.

## Glossary

Terms reused from `dead-air-story-engine`: **Station** (one story on the dial; the story-engine scope update also calls
it a World), **Engine**, **Replay_Mode**, **Intensity**, **Player**.

- **Player**: the browser application that runs the game (from `dead-air-story-engine`).
- **Radio_UI**: the visible and screen-reader-facing part of the Player: the cabinet, Dial, Intensity_Knob, control
  buttons, Game_Surface, Option_List, Say_Form, Caption_Area, Live_Region, Notice_Screen and Credits_Screen.
- **Engine**: the pure module `src/engine/step.ts` (`initialState`, `step`, `resolveUtterance`).
- **Intent**: one value of the `Intent` union in `src/engine/step.ts`: `turn`, `advance`, `go`, `act`, `listen`,
  `repeat`, `menu`, `help`, `set_lang`, `set_intensity`, `ambiguous`, `none`, `tick`, `answer`. Front contract
  section 2 lists the same values except `ambiguous`, which `resolveUtterance` can return. There is no Station or
  tune Intent: a Station switch is handled by the Radio_UI (Requirement 2) and sends no Intent.
- **Engine_Event**: one entry of `s.events` after a call to `step`, from the table in front contract section 3.
- **Mixer**: the audio graph behind the `SpatialMixer` interface in `src/adapters/web-audio-mixer.ts`.
- **Station**: one story on the Dial. The three Stations are the Tower (88.3, `story/tower.json`), the Mirror Maze
  (94.7, `story/maze.json`) and the Booth (101.1, `story/booth.json`). `world.dial` holds the frequency.
- **Dial**: the tube-radio station selector of the Radio_UI. Each Station is one selectable option on the Dial.
  Selecting a Station on the Dial sends no Intent to the Engine.
- **Needle**: the decorative pointer on the Dial that shows the selected frequency.
- **Static_Cue**: the Mixer cue `ui/static`, played with `mixer.playCue('ui/static')`.
- **Loading_State**: the period that starts on one of the triggers listed in Requirement 3.1 and ends when the Mixer
  calls `onStart` for the requested audio or returns `missing`.
- **Narration_Sentence**: one Engine line, that is, the clips that `segmentsFor` in `src/player/segments.ts` returns for
  one Engine_Event (for example a narration, a hint, an options announcement or a bulletin), played as one or more
  consecutive segments through `mixer.playNarration`.
- **Intensity**: the fear ceiling level, an integer from 1 to 3 (from `dead-air-story-engine`).
- **Intensity_Knob**: the Radio_UI control that sets Intensity by sending the `set_intensity` Intent.
- **Intensity_Ceiling**: the highest Intensity the Intensity_Knob can select, fixed at 3.
- **Sound_Radar**: the function `soundRadar(world, s, time)` in `src/engine/radar.ts`, which returns one Blip per
  sound source.
- **Blip**: one Sound_Radar entry: `id`, `soundRef`, `azimuthDeg`, `elevationDeg`, `distance`, `gain`, `moving`.
- **Visualizer**: the decorative drawing of Blips, the Needle and the tube glow.
- **Game_Surface**: the focusable element (`#surface` in the placeholder) that receives game keys and gestures.
- **Option_List**: the group of numbered buttons shown for the `offer_options` Engine_Event.
- **Say_Form**: the text field and submit button through which the player types an answer.
- **Caption_Area**: the element that shows the text of the narration, hint or bulletin line that is playing.
- **Live_Region**: the single element with `aria-live="polite"` through which the Radio_UI announces text to screen
  readers.
- **Talk_Button**: the push-to-talk control (the `btn-talk` button and the held Space key).
- **Notice_Screen**: the first screen, which shows the age and content notice, the headphones advice, the speech
  recognition privacy line, the language choice, the optional profile fields and the start buttons.
- **Profile**: the optional player name and city, stored under the `deadair.profile` key in `localStorage`.
- **Credits_Screen**: the credits/about screen required by accessibility rule 10.
- **Credit_Line**: the exact text `Based on Dead Air (La Hora Muerta) by the Dead Air team`, from `NOTICE`.
- **Repository_Link**: a link to the original public repository of the project,
  `https://github.com/hora-muerta/dead-air`, required next to the Credit_Line by the AGPL-3.0 section 7(b) term in
  `NOTICE`.
- **Primary_Locale**: English (`en`). The fallback locale: the Radio_UI selects it at load when the primary subtag of
  the browser language is not `es` or the browser language cannot be read (Requirement 14.1).
- **Optional_Locale**: neutral Mexican Spanish (`es`). The Radio_UI selects it at load when the primary subtag of the
  browser language is `es` (Requirement 14.1), and the player can select it at any time.
- **UI_Strings**: the `ui` strings in `src/player/i18n.ts`.
- **Reduced_Motion**: the state in which the browser reports `prefers-reduced-motion: reduce`.
- **Flash**: any change of luminance or color on screen that repeats more than 3 times within any 1 second period.
- **Game_Text**: any text that comes from the story files, the Engine, the Profile or player input.

## Requirements

### Requirement 1: Engine loop wiring

**User Story:** As the front-end owner, I want the Radio_UI to drive the Engine only through Intents and react only to Engine_Events, so that game logic never lives in the UI.

#### Acceptance Criteria

1. WHEN the player activates a Radio_UI control that maps to an Intent (a button, an Intensity_Knob change, a key or a gesture), THE Radio_UI SHALL send exactly one Intent, as defined in the Glossary, to the Engine through one call to `step(world, s, intent)`.
2. WHEN the player submits text through the Say_Form or a speech recognition result arrives, THE Radio_UI SHALL obtain the Intent by calling `resolveUtterance(world, s, text, matchUtterance)` with the submitted or recognized text, and SHALL pass the returned Intent to `step` with no change to its type or fields.
3. IF the text submitted through the Say_Form is empty or contains only whitespace, THEN THE Radio_UI SHALL send no Intent, SHALL keep the current state `s` unchanged and SHALL keep focus in the Say_Form.
4. WHEN a call to `step` returns, THE Radio_UI SHALL replace its current state with the returned state and SHALL process every Engine_Event in `s.events` exactly once, in array order, before it sends the next Intent, as described in front contract section 3.
5. WHEN a game starts with no saved state on the first start from the Notice_Screen or on a Station switch, THE Radio_UI SHALL build the starting state as `initialState(world, lang, playerName)` with no other change.
6. WHEN the player restarts the current Station, THE Radio_UI SHALL build the starting state as `initialState(world, lang, playerName)` with `intensity` set to the Intensity_Knob level.
7. WHEN a game starts from a saved state on the first start from the Notice_Screen or on a Station switch, THE Radio_UI SHALL build the restored state from the saved state with `lang` and `playerName` set to the current values and `events` set to empty, and SHALL keep the saved `intensity`.
8. WHILE a game state exists, THE Radio_UI SHALL change `s` only by building a state under criteria 5 to 7 or by replacing `s` with the value that `step` returns, and SHALL never write to fields of `s` or decide a scene, exit, lock result or ending itself.
9. WHILE the radio is shown, no narration, hint or bulletin clip is playing, no speech recognition session is active, and the Notice_Screen and Credits_Screen are closed, THE Radio_UI SHALL send one `{ type: 'tick', dtSec: 1 }` Intent every 1 second (±100 ms), and SHALL send no extra `tick` Intents to make up for time when ticks were not being sent.
10. WHEN a narration, hint or bulletin clip starts playing, THE Radio_UI SHALL stop sending `tick` Intents until no clip is playing.
11. THE Radio_UI SHALL map keys and gestures to Intents only through `src/adapters/touch-keyboard.ts`. A key or gesture that has no mapping there SHALL produce no Intent.
12. WHEN the Radio_UI receives a `set_scene` or `set_listener` Engine_Event, THE Radio_UI SHALL call `mixer.setListener(node.position, s.facingDeg)` and `mixer.setSources(node.sources)` for the current node of the returned state, before it processes the next Engine_Event in `s.events`.
13. IF `s.events` contains an Engine_Event type that is not in front contract section 3, THEN THE Radio_UI SHALL skip that Engine_Event, SHALL continue with the remaining Engine_Events in array order, and SHALL keep the returned state.

### Requirement 2: Tube-radio dial

**User Story:** As a player, I want to tune a tube-radio dial to pick a station, so that choosing a story feels like finding a frequency in the dark.

#### Acceptance Criteria

1. THE Dial SHALL present exactly one selectable option per Station (three options in total), ordered by ascending frequency (88.3, 94.7, 101.1). Each option's visible label and accessible name SHALL contain both the Station frequency from `world.dial`, written to one decimal place, and the Station title from `world.title`.
2. THE Dial SHALL expose the Station options to assistive technology as a single-choice group that has an accessible group label, reports which one Station is selected, and reports how many options there are and where each one sits in the group.
3. WHEN the Dial has keyboard focus and the player presses the Right Arrow or Down Arrow key, THE Dial SHALL move the selection and focus to the Station with the next higher frequency. From the highest-frequency Station, the selection SHALL wrap to the lowest-frequency Station.
4. WHEN the Dial has keyboard focus and the player presses the Left Arrow or Up Arrow key, THE Dial SHALL move the selection and focus to the Station with the next lower frequency. From the lowest-frequency Station, the selection SHALL wrap to the highest-frequency Station.
5. WHEN the player selects a Station other than the one already selected, THE Radio_UI SHALL call `mixer.init(world.acoustics)` and then `mixer.setNarrationStyle(world.narrationStyle)`, both with the values of the newly selected Station. If the player re-selects the Station that is already selected, THE Radio_UI SHALL make neither call.
6. WHEN the player selects a Station other than the one already selected while a narration, hint or bulletin clip is playing, THE Radio_UI SHALL call `mixer.stopNarration()` before it calls `mixer.init`. No clip from the previous Station SHALL be audible after the new Station's `mixer.init` call.
7. WHEN the player selects a Station other than the one already selected, THE Radio_UI SHALL start that Station's game from its saved state if one exists, as in Requirement 1.7, or else from `initialState(world, lang, playerName)`, as in Requirement 1.5, and SHALL send no Intent for the Station switch itself.
8. WHEN a Station switch restored a saved state under criterion 7, THE Radio_UI SHALL then send one `repeat` Intent so that the current line plays again.
9. WHEN the player selects a Station, THE Radio_UI SHALL put one text into the Live_Region that contains the Station frequency and title. It SHALL put that text there once per selection, in the current locale.
10. WHEN the Radio_UI receives a `show_menu` Engine_Event, THE Radio_UI SHALL show the Dial and move keyboard focus to the option of the currently selected Station.
11. WHEN the Radio_UI receives an `ending` Engine_Event, THE Radio_UI SHALL show an end screen with a focusable native button that selects the next Station. The next Station is the one with the next higher frequency than the current Station, wrapping from 101.1 to 88.3. The button's accessible name SHALL contain that Station's frequency and title.
12. WHILE the Radio_UI is showing the radio, THE Dial SHALL accept a Station change by keyboard, pointer and touch in every play state. This includes while a narration, hint or bulletin clip is playing, while a lock is waiting for an answer, and while the Option_List is shown (story-engine requirement 19.4).
13. IF the story file of the selected Station cannot be loaded, THEN THE Radio_UI SHALL keep the previously selected Station selected and its game state unchanged, put a text in the Live_Region saying the Station could not be tuned, and keep the Dial operable for another selection.
14. THE Needle SHALL be hidden from assistive technology and SHALL contain no focusable element.

### Requirement 3: Static as the loading state

**User Story:** As a player, I want to hear radio static while something loads, so that waiting sounds like part of the radio rather than a broken page.

#### Acceptance Criteria

1. WHEN one of these triggers occurs, THE Radio_UI SHALL start one Loading_State and call `mixer.playCue('ui/static')` exactly once for that Loading_State, and SHALL start a Loading_State on no other event: (a) the first start, when the player activates a start button on the Notice_Screen; (b) a Station switch, when the player selects a Station other than the one already selected; (c) the player activates the Retry button (criterion 10); (d) 500 ms have passed since the first `mixer.playNarration` call of a Narration_Sentence, the Mixer has neither called `onStart` nor returned `missing` for that call, and no Loading_State is active.
2. THE Radio_UI SHALL use the Static_Cue as the only loading indicator, with no spinner, no progress bar, no progress percentage and no loading animation in any state.
3. WHEN the player selects a Station other than the one already selected, THE Radio_UI SHALL put one loading text from UI_Strings, in the current locale, in the Live_Region, so that a player who cannot hear the Static_Cue knows that audio is loading.
4. WHEN 500 ms have passed since the Radio_UI made the first `mixer.playNarration` call of a Narration_Sentence, or the `mixer.playNarration` call for a Retry under criterion 10, and the Mixer has neither called `onStart` nor returned `missing` for that call, THE Radio_UI SHALL put one loading text from UI_Strings, in the current locale, in the Live_Region.
5. THE Radio_UI SHALL put a loading text in the Live_Region only in the cases of criteria 3 and 4.
6. THE Radio_UI SHALL put at most one loading text in the Live_Region per Loading_State.
7. WHEN the Mixer calls the `onStart` callback of `playNarration` or returns `missing`, THE Radio_UI SHALL end the current Loading_State and SHALL start no second Static_Cue for that Loading_State.
8. IF the Mixer returns `missing` for a narration clip, THEN THE Radio_UI SHALL show the transcript of that clip in the Caption_Area in the current locale, announce the audio failure message from UI_Strings exactly once for that failure through the Live_Region, and show a focusable Retry button that is a native button reachable by the Tab key.
9. IF the Mixer returns `missing` for a narration clip, THEN THE Radio_UI SHALL leave the Engine state unchanged and SHALL keep every Intent available through the keyboard, touch, the Option_List and the Say_Form while the Retry button is shown.
10. WHEN the player activates the Retry button, THE Radio_UI SHALL request the same narration clip from the Mixer in the current locale, start a new Loading_State as in criterion 1 (c), with the loading text rules of criteria 4 to 6, and hide the Retry button once the Mixer calls `onStart` for that clip.
11. WHEN a new Loading_State starts while another Loading_State is active (for example, a Station change before the pending clip calls `onStart`), THE Radio_UI SHALL end the prior Loading_State before the new Loading_State starts.
12. WHEN a new Loading_State starts while another Loading_State is active, THE Radio_UI SHALL start exactly one new Loading_State, with one Static_Cue as in criterion 1.
13. THE Radio_UI SHALL keep at most one Static_Cue playing at any time.
14. THE Radio_UI SHALL start no Loading_State and play no Static_Cue between segments of the same Narration_Sentence (for example, between the segments of an options announcement or of a bulletin).

### Requirement 4: Intensity knob

**User Story:** As a player, I want an intensity knob with a safe default and a hard ceiling, so that I control how frightening the drama gets and it can never go past the limit.

#### Acceptance Criteria

1. THE Intensity_Knob SHALL offer exactly the Intensity levels 1, 2 and 3, in ascending order.
2. WHEN a game starts from `initialState` on the first start from the Notice_Screen or on a Station switch (no saved state, or a saved state that the Engine rejects as invalid), THE Intensity_Knob SHALL show Intensity 1, the value that `initialState` sets. Today `start()` in `src/player/main.ts` sets the knob this way, but `tune()` does not; this criterion requires it on a Station switch too.
3. WHEN the player changes the Intensity_Knob to a level that differs from the Intensity of the current game state, THE Radio_UI SHALL send exactly one `set_intensity` Intent whose level equals the selected level.
4. IF a requested Intensity is above the Intensity_Ceiling or below 1, THEN THE Radio_UI SHALL clamp the value to the nearest allowed level (1 to the Intensity_Ceiling) before sending the `set_intensity` Intent, and SHALL show the clamped level on the Intensity_Knob.
5. WHEN a saved state is restored on the first start from the Notice_Screen or on a Station switch, THE Intensity_Knob SHALL show the Intensity of the restored state before the first narration of that state plays. Today `start()` in `src/player/main.ts` sets the knob this way, but `tune()` does not; this criterion requires it on a Station switch too.
6. THE Intensity_Knob SHALL expose to assistive technology its label (the `intensity` UI_String), its current level as a number from 1 to 3, and the text description of that level from the `intensityText` UI_Strings in the current locale.
7. WHEN the Intensity_Knob has keyboard focus and the player presses an arrow key, THE Intensity_Knob SHALL move the selection by exactly one level, with Right and Up raising the level and Left and Down lowering it, and SHALL leave the level unchanged at 1 when lowering and at the Intensity_Ceiling when raising.
8. THE Intensity_Knob SHALL be a native interactive element that is reachable by the Tab key and that is operable by touch, where a touch selection of a level has the same effect as selecting that level by keyboard.
9. WHEN a `step` call with a `set_intensity` Intent returns, THE Intensity_Knob SHALL show the Intensity of the returned state, and THE Radio_UI SHALL put the Engine's `announce` text for the new level in the Live_Region.
10. IF the player changes the Intensity_Knob before a game state exists, THEN THE Radio_UI SHALL send no Intent, and SHALL replace the knob level with the Intensity of the starting or restored state when the game starts, under criteria 2 and 5.
11. WHEN the player restarts the current Station, THE Radio_UI SHALL copy the Intensity_Knob level into the starting state, as in Requirement 1.6, and SHALL copy the Intensity_Knob level into no other starting or restored state.
12. WHEN the player switches the locale, THE Intensity_Knob SHALL keep its current level and SHALL update its label and level description to the new locale.

### Requirement 5: Sound radar visualizer

**User Story:** As a sighted player, I want a faint radar of where sounds are around me, so that I can see the soundscape, while blind players lose nothing.

#### Acceptance Criteria

1. WHILE the radio is shown and Reduced_Motion is off, THE Visualizer SHALL call `soundRadar(world, s, audioContext.currentTime)` at most once per animation frame, using the `world` of the currently selected Station and the latest state `s` returned by `step`, and SHALL draw exactly one mark per Blip returned by that call.
2. THE Visualizer SHALL place each Blip mark at the angle given by its `azimuthDeg`, with 0 degrees ahead (top of the radar), +90 degrees right, -90 degrees left and 180 degrees behind (bottom of the radar), and SHALL redraw the mark at the new angle on the next frame when a Blip with `moving` set to true reports a changed `azimuthDeg`.
3. THE Visualizer SHALL draw each Blip mark at a distance from the radar centre that does not decrease as the Blip `distance` grows, and at a brightness that does not decrease as the Blip `gain` grows, so that of two Blips that differ only in `distance` the nearer one is drawn closer to the centre, and of two Blips that differ only in `gain` the higher one is drawn at equal or higher brightness.
4. THE Visualizer SHALL be hidden from assistive technology with `aria-hidden="true"` on its outermost element.
5. THE Visualizer SHALL contain no focusable element, no element in the Tab order and no interactive control, and SHALL ignore pointer and keyboard input.
6. FOR ALL Blips at the current node, THE Player SHALL make the location of the matching sound source available through spatial audio from the Mixer, and SHALL make the Engine text that names exits and sounds (the `announce`, `offer_options` and `listen` results) available through the Live_Region, so that the Visualizer is never the only way to locate a source.
7. THE Visualizer SHALL draw the marks, the Needle and the tube glow with no Flash, as defined in the Glossary, in every state, including Blips that appear, disappear or move between frames.
8. IF `soundRadar` returns an empty list, THEN THE Visualizer SHALL draw no Blip marks, SHALL keep the rest of the Radio_UI working unchanged, and SHALL show no error to the player.
9. WHILE the Notice_Screen or the Credits_Screen is shown in place of the radio, THE Visualizer SHALL make no `soundRadar` calls and SHALL draw no Blip marks.
10. WHEN the player selects a different Station on the Dial, THE Visualizer SHALL draw no marks from the previous Station after the first frame that follows the change.

### Requirement 6: Captions

**User Story:** As a deaf, hard-of-hearing or noisy-room player, I want every spoken line captioned, so that I miss nothing.

#### Acceptance Criteria

1. WHEN the Mixer starts playing the clip for a `play_narration` or `play_hint` Engine_Event, THE Radio_UI SHALL replace the Caption_Area text with the full transcript of that clip in the current locale within 200 ms of the start of playback.
2. WHEN each part of a bulletin starts playing, THE Radio_UI SHALL replace the Caption_Area text with the text of that part within 200 ms. When the Profile has a name, the parts are, in this order: the intro transcript, then the live line built from the Profile name and city, then the outro transcript. When the Profile has no name, the only part is the no-name bulletin clip, and its caption is the transcript of that clip itself, not a UI_String.
3. WHILE the radio is shown, THE Radio_UI SHALL keep the Caption_Area visible in every locale and in both Reduced_Motion states, and SHALL provide no control, key or setting that hides, collapses or turns off the Caption_Area.
4. THE Radio_UI SHALL render Caption_Area text with a contrast ratio of at least 4.5:1 against its background, as checked by `test/player-units.test.ts`.
5. WHEN the player sends a `repeat` Intent and the Mixer starts playing the repeated line, THE Radio_UI SHALL show a caption in the Caption_Area within 200 ms whose text is identical to the caption first shown for that line in the current locale.
6. WHEN a narration, hint or bulletin clip finishes playing, THE Radio_UI SHALL keep its caption in the Caption_Area until the caption of the next clip replaces it.
7. WHEN the player switches the locale, THE Radio_UI SHALL show the caption of every clip that starts after the switch in the new locale.

### Requirement 7: Reduced motion and no flashing

**User Story:** As a player who is sensitive to motion or flashing, I want a still, calm screen, so that the game is safe for me to play.

#### Acceptance Criteria

1. WHILE Reduced_Motion is on, THE Radio_UI SHALL run no CSS animation, CSS transition or script-driven animation in any part of the Radio_UI, including the tube glow, the Needle, the Intensity_Knob, the Option_List, the Notice_Screen, the end screen and the Credits_Screen. Two checks apply to every visible element. First, the computed animation is none or has a duration of 0 seconds. Second, the computed transition duration is 0 seconds. This holds from the first paint of the Notice_Screen onward.
2. WHILE Reduced_Motion is on, THE Visualizer SHALL make no per-frame call to `soundRadar` and SHALL make no per-frame redraw.
3. WHEN the Reduced_Motion setting changes during play, THE Radio_UI SHALL apply the new setting within 1 second. It SHALL do so without a page reload and without changing the Engine state, the selected Station, the Intensity, the current locale, the narration playback position or the element that holds keyboard focus.
4. THE Radio_UI SHALL produce no Flash in any state, with or without Reduced_Motion. This covers the `lock_open` flourish, the `ending` screen, any visual shown during a Loading_State while the Static_Cue plays, the tube glow and the Visualizer.
5. WHEN the Radio_UI receives a `lock_open` Engine_Event, THE Radio_UI SHALL limit any visual flourish to at most one rise in brightness and one return to the previous brightness, completed within 1 second of the Engine_Event, with no Flash.
6. WHEN the selected Station changes on the Dial while Reduced_Motion is on, THE Needle SHALL appear at the new frequency position in a single step, with no intermediate positions drawn.
7. WHILE Reduced_Motion is on, THE Radio_UI SHALL show every state change in its final form within 1 second of the triggering Engine_Event or player action. This covers the selected Station, the Intensity level, the Option_List, the Caption_Area, the end screen and the Credits_Screen. It SHALL also keep the same text and Live_Region announcements as when Reduced_Motion is off, so that turning motion off removes no game information.

### Requirement 8: Screen-reader and keyboard parity

**User Story:** As a blind or low-vision player, I want to play the whole game with a screen reader and a black screen, so that I get the same game as everyone else.

#### Acceptance Criteria

1. THE Radio_UI SHALL provide every control as a native interactive element (button, link, input, select or radio input) that is reachable by the Tab key, operable with the Enter key or the Space key, and shows a visible focus indicator with a contrast ratio of at least 3:1 against its adjacent background.
2. THE Radio_UI SHALL contain exactly one element with `aria-live="polite"`, the Live_Region, and SHALL contain no element with `aria-live="assertive"` or `role="alert"`.
3. WHEN the Radio_UI receives an `announce`, `reask`, `clarify` or `offer_options` Engine_Event, THE Radio_UI SHALL put the matching text from the Engine or UI_Strings, in the current locale, in the Live_Region while processing that Engine_Event in `s.events` array order, and for `clarify` SHALL include every candidate the Engine_Event lists.
4. WHEN the Radio_UI receives an `offer_options` Engine_Event, THE Radio_UI SHALL replace any previous Option_List content with one numbered button per exitId, in the order of the exitIds, each labeled with its number and a text name of the exit in the current locale.
5. WHEN a `step` call with an Intent other than `tick` returns, THE Radio_UI SHALL move keyboard focus to the Game_Surface, except while the Option_List, the Say_Form, the Intensity_Knob, the Dial, the end screen or the Credits_Screen holds focus by the player's own action, and except when `s.events` contains a `show_menu` Engine_Event, in which case focus stays on the Dial option that Requirement 2.10 moved it to.
6. THE Radio_UI SHALL keep every lock prompt, clue, hint and Option_List label available as audio and as Live_Region text, and SHALL show no Game_Text on screen that is absent from both the Live_Region and the elements exposed to assistive technology.
7. THE Radio_UI SHALL provide a skip link as the first focusable element in Tab order, which becomes visible when it receives focus and moves keyboard focus to the Game_Surface when activated.
8. WHEN the Player loads and WHEN the player switches the locale, THE Radio_UI SHALL set the `lang` attribute of the document to the current locale (`en` or `es`) without a page reload.
9. THE Radio_UI SHALL render all text, including UI_Strings, Option_List labels, the skip link and text in focus and hover states, with a contrast ratio of at least 4.5:1 against its background, as checked by `test/player-units.test.ts` from the CSS variables.
10. WHEN the player presses a number key from 1 to 9 while the Option_List is shown, THE Radio_UI SHALL send the same Intent that the Option_List button with that number sends, and SHALL send no Intent for a number key with no matching button.
11. IF an `offer_options` Engine_Event lists more than 9 exitIds, THEN THE Radio_UI SHALL show a button for every exitId, keep options 10 and above reachable by the Tab key and button activation, and map only options 1 to 9 to number keys.
12. WHEN the Live_Region receives text identical to the text it currently holds (for example, two `reask` Engine_Events in a row), THE Radio_UI SHALL update the Live_Region so that screen readers announce the text again.

### Requirement 9: Push-to-talk microphone

**User Story:** As a player, I want the microphone to listen only while I hold the talk control, so that the game never listens to me without my action.

#### Acceptance Criteria

1. WHEN no speech recognition session is active and the player presses the Talk_Button with a pointer, presses Space or Enter while the Talk_Button has keyboard focus, or presses Space while the Game_Surface has keyboard focus, THE Radio_UI SHALL start exactly one speech recognition session in the current locale.
2. IF a key press that would start speech recognition is an auto-repeat event, or comes from a Space key press while the Say_Form text field has keyboard focus, THEN THE Radio_UI SHALL not start a speech recognition session and SHALL not start a second session.
3. WHEN the player releases the pointer or key that started the session, moves the pointer off the Talk_Button, or the page loses focus or becomes hidden, THE Radio_UI SHALL stop the active speech recognition session.
4. WHEN a speech recognition session starts, THE Radio_UI SHALL play the `mic_on` cue once and put a "listening" text from UI_Strings in the Live_Region once.
5. WHEN a speech recognition session stops for any reason, THE Radio_UI SHALL play the `mic_off` cue once and put a "stopped listening" text from UI_Strings in the Live_Region once.
6. THE Talk_Button SHALL expose `aria-pressed="true"` to assistive technology while a speech recognition session is active and `aria-pressed="false"` at all other times.
7. THE Radio_UI SHALL start speech recognition only from the player actions in criterion 1, and SHALL never start it from page load, an Engine_Event, a timer, the end of a clip, a wake word or any always-on listening.
8. THE Radio_UI SHALL request no camera access at any point, including when it requests microphone permission.
9. IF speech recognition is unavailable in the browser or microphone permission is denied, THEN THE Radio_UI SHALL announce through the Live_Region once that voice input is off, SHALL leave the Talk_Button's pressed state false, SHALL play no `mic_on` cue, and SHALL keep every Intent available through the keyboard, touch, the Option_List and the Say_Form.
10. IF the player presses the Talk_Button after voice input has been reported off, THEN THE Radio_UI SHALL start no speech recognition session and SHALL announce again through the Live_Region that voice input is off.
11. WHEN a speech recognition session starts while a narration, hint or bulletin clip is playing, THE Radio_UI SHALL stop that clip before listening.
12. IF a speech recognition session ends with no recognized speech, with a recognition error, or because the player released the control before any result, THEN THE Radio_UI SHALL send no Intent to the Engine and SHALL leave the game state as it was before the session.

### Requirement 10: Notice screen and age notice

**User Story:** As a first-time player, I want to see what kind of content this is and how my data is used before anything plays, so that I can decide to continue.

#### Acceptance Criteria

1. WHEN the Player loads, THE Radio_UI SHALL show the Notice_Screen and SHALL play no narration, hint, bulletin clip or Static_Cue, start no speech recognition, request no microphone permission and send no Intent until the player activates a start button.
2. THE Notice_Screen SHALL show the age and content notice from `world.contentNotice` in the current locale, and IF `world.contentNotice` has no text for the Optional_Locale, THEN THE Notice_Screen SHALL show the Primary_Locale text of the notice instead.
3. THE Notice_Screen SHALL show the headphones advice, the stereo fallback start button and the binaural start button, each start button being a native button with a visible text label from UI_Strings in the current locale (story-engine requirement 11.3).
4. THE Notice_Screen SHALL show a line from UI_Strings in the current locale telling players that browser speech recognition may send audio to the browser vendor (story-engine requirement 21.4), and SHALL show that line before either start button in reading order.
5. THE Notice_Screen SHALL offer exactly two optional text fields, name and city, each with a visible label, each accepting from 0 to 40 characters and rejecting any 41st typed or pasted character, and SHALL contain no other field that asks for personal data.
6. WHEN the player activates a start button, THE Radio_UI SHALL hide the Notice_Screen, show the radio, start one Loading_State with its one Static_Cue under Requirement 3.1 (a) and move keyboard focus to the Game_Surface.
7. WHEN the player activates the binaural start button, THE Radio_UI SHALL call `mixer.setMode('binaural')`, and WHEN the player activates the stereo fallback start button, THE Radio_UI SHALL call `mixer.setMode('stereo')`, before the first narration clip plays.
8. WHEN the player activates a start button, THE Radio_UI SHALL save the name and city field values as the Profile under Requirement 11, and IF both fields are empty, THEN THE Radio_UI SHALL start the game with no name and no city stored, so that the bulletin plays the no-name bulletin clip, captioned with that clip's transcript (Requirement 6.2).
9. THE Notice_Screen SHALL offer the language choice as native buttons for the Primary_Locale and the Optional_Locale, with the locale set under Requirement 14.1 selected by default, and WHEN the player selects a language on the Notice_Screen, THE Radio_UI SHALL update every Notice_Screen text to that locale under Requirement 14.7 without clearing the name and city field values.

### Requirement 11: Profile privacy

**User Story:** As a player who gives a name and a city, I want them to stay on my device, so that nobody else gets that data.

#### Acceptance Criteria

1. WHEN the player activates a start button on the Notice_Screen, THE Radio_UI SHALL save the name and city field values, with leading and trailing whitespace removed and each at most 40 characters, as the Profile under the `deadair.profile` key in `localStorage`, and SHALL write the Profile to no other browser storage (no cookie, `sessionStorage` or IndexedDB entry).
2. THE Radio_UI SHALL keep the Profile name and city out of every URL (path, query and fragment), every network request (URL, headers and body), every analytics call, every console or log line and the document title. A test passes when a session with a Profile set to unique marker values produces none of those values in any of these channels.
3. WHEN the bulletin plays, THE Radio_UI SHALL insert the Profile name and city only into local playback and the Caption_Area, and SHALL write them to the Caption_Area only through `textContent` (Requirement 12.1).
4. IF the name field is empty or contains only whitespace when the player activates a start button, THEN THE Radio_UI SHALL store no name in the Profile, and SHALL play the no-name bulletin and show the transcript of the no-name bulletin clip in the Caption_Area when the bulletin plays (Requirement 6.2, story-engine requirement 18.3).
5. IF the stored Profile cannot be read, cannot be parsed, or holds a name or city longer than 40 characters, THEN THE Radio_UI SHALL treat the invalid field as not given, play the no-name bulletin when the name is not given, keep the game playable, and send no request that reports the failure.
6. IF `localStorage` is unavailable or a write to it fails when the player activates a start button, THEN THE Radio_UI SHALL start the game without a stored Profile, play the no-name bulletin when the bulletin plays, and keep the name and city out of every other storage and every network request.
7. IF only the stored city is invalid under criterion 5, THEN THE Radio_UI SHALL use the valid name for the named bulletin and in the Caption_Area.
8. IF only the stored city is invalid under criterion 5, THEN THE Radio_UI SHALL omit the city from the bulletin and from the Caption_Area.
9. IF only the stored name is invalid under criterion 5, THEN THE Radio_UI SHALL play the no-name bulletin.
10. IF only the stored name is invalid under criterion 5, THEN THE Radio_UI SHALL keep the valid city in the Profile, and SHALL caption the no-name bulletin with the transcript of the no-name bulletin clip under Requirement 6.2 and the story-engine bulletin rules (story-engine requirement 18).

### Requirement 12: Safe rendering and same-origin assets

**User Story:** As the team, I want the UI to render text safely and load nothing from other origins, so that player input and story text cannot inject code and the CSP stays 'self' only.

#### Acceptance Criteria

1. THE Radio_UI SHALL write Game_Text into the DOM only through `textContent` or through attribute setters for non-executable attributes (such as `aria-label`, `title`, `value` and `lang`), and SHALL never write Game_Text into an event-handler attribute (any attribute whose name starts with `on`), a `style` attribute, or a URL-bearing attribute (`href`, `src`, `action`, `formaction`).
2. THE Radio_UI source code SHALL contain no use of `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `document.writeln`, `eval`, `new Function`, or a string first argument to `setTimeout` or `setInterval`.
3. THE Radio_UI SHALL load every script, style, font, image and audio file from the same origin as the page, apart from the `blob:` media sources and `data:` images that the Content Security Policy in `deploy/Caddyfile` permits, and SHALL start no network request (fetch, XHR, WebSocket, CSS import, font or image load) to any other origin.
4. THE Radio_UI SHALL run under the Content Security Policy in `deploy/Caddyfile` with no source added to any directive, no inline `<script>` element, no inline event-handler attribute, no `style` attribute in markup or set through `setAttribute`, and no `<style>` element, so that a full play-through of each Station logs zero Content Security Policy violation reports in the browser console.
5. WHILE the Player runs in Replay_Mode, THE Radio_UI SHALL request only static files from the same origin and SHALL make no request to the optional live guide, to any paid service, or to any endpoint that needs a secret.
6. IF Game_Text contains markup characters or markup (for example `<`, `>`, `&`, `"` or a `<script>` or `<img onerror>` fragment), THEN THE Radio_UI SHALL display that text literally, character for character, and SHALL create no DOM element, run no script and fire no network request as a result.
7. WHEN the test suite runs, THE test suite SHALL fail if any Radio_UI source file contains one of the APIs listed in criterion 2 or a reference to a script, style, font, image or audio URL on another origin.
8. WHEN the player activates the Repository_Link on the Credits_Screen, THE Radio_UI SHALL allow that one navigation to the other origin as the only exception to criterion 3, and SHALL fetch no resource from that origin before the player activates the link.

### Requirement 13: Credits and about screen

**User Story:** As a player, a judge or someone who reuses the code, I want a credits/about screen I can reach by keyboard and screen reader, so that I can read who made the game, its license and the required credit line.

#### Acceptance Criteria

1. THE Radio_UI SHALL provide one native button that opens the Credits_Screen on the Notice_Screen and one on the radio. Each button SHALL be reachable with the Tab key, operable with the Enter and Space keys, and SHALL have a visible text label from UI_Strings in the current locale.
2. WHEN the player opens the Credits_Screen, THE Radio_UI SHALL move keyboard focus to the Credits_Screen heading within 100 milliseconds.
3. THE Credits_Screen SHALL show the Credit_Line as text, character for character as written in `NOTICE`, and SHALL never show it only as an image.
4. THE Credits_Screen SHALL show the Repository_Link as a native link with a visible text label. The link SHALL be placed directly before or after the Credit_Line in both DOM order and reading order, with no other content between them.
5. THE Credits_Screen SHALL show, as text, the license name "GNU Affero General Public License v3.0 or later" and the copyright line exactly as written in `NOTICE`.
6. THE Credits_Screen SHALL list every synthetic voice recorded in `THIRD_PARTY.md`, each with the license name recorded for it there. The Credits_Screen SHALL list no voice that `THIRD_PARTY.md` does not record.
7. THE Credits_Screen SHALL expose its content to screen readers as one region or dialog. That region or dialog SHALL get its accessible name from the Credits_Screen heading, and the heading SHALL be a native heading element.
8. WHEN the player activates the Credits_Screen close button, or presses the Escape key while focus is inside the Credits_Screen, THE Radio_UI SHALL hide the Credits_Screen and return keyboard focus to the button that opened it.
9. WHILE the Credits_Screen is open, THE Radio_UI SHALL keep narration, hint and bulletin playback paused and SHALL send no `tick` Intent.
10. THE Credits_Screen SHALL show the Credit_Line in English in every locale. Every other Credits_Screen label that comes from UI_Strings SHALL be shown in the current locale.
11. WHEN the player closes the Credits_Screen, whether it was opened from the radio or from the Notice_Screen, THE Radio_UI SHALL resume any clip that was paused when the Credits_Screen opened, from the position where it paused.
12. THE Credits_Screen close button SHALL be a native button with a visible text label from UI_Strings in the current locale, and it SHALL be reachable with the Tab key from inside the Credits_Screen.
13. WHEN the player closes the Credits_Screen after it was opened from the radio, THE Radio_UI SHALL resume sending one `tick` Intent per second under the same conditions as Requirement 1.9, after any paused clip has resumed under criterion 11.

### Requirement 14: Locales

**User Story:** As an English or Spanish listener, I want the interface to start in my browser's language, with English as the fallback, so that I understand every control.

#### Acceptance Criteria

1. WHEN the Player loads and the player has not selected a locale, THE Radio_UI SHALL set the locale to `pickLang(navigator.language)` from `src/intent/matcher.ts` (story-engine requirement 14.2): the Optional_Locale (`es`) when the primary subtag of the browser language is `es` in any letter case (for example `es`, `es-MX` or `ES_mx`), and the Primary_Locale (`en`) for any other or unreadable browser language; and SHALL use that locale for every UI_String, caption, Live_Region announcement, the `world.contentNotice` text and the document `lang` attribute.
2. WHERE the Optional_Locale is selected, THE Radio_UI SHALL show every UI_String, caption, Live_Region announcement and the `world.contentNotice` text in neutral Mexican Spanish, SHALL request the `es` version of every narration, hint and bulletin clip, and SHALL start speech recognition with the `es` locale.
3. THE UI_Strings SHALL define the same set of keys in the Primary_Locale and the Optional_Locale, with a non-empty value for every key in both locales, as checked by an automated test.
4. WHEN the player switches the locale while the radio is shown, through a language button, the language key or the language gesture mapped in `src/adapters/touch-keyboard.ts`, THE Radio_UI SHALL send exactly one `set_lang` Intent that carries the newly selected locale.
5. THE language buttons SHALL be native buttons that expose `aria-pressed="true"` for the current locale and `aria-pressed="false"` for the other locale to assistive technology.
6. WHEN the player activates a language button on the Notice_Screen, THE Radio_UI SHALL switch the locale used by the Notice_Screen and by the game that the next start button begins, and SHALL send no Intent to the Engine.
7. WHEN the locale changes, THE Radio_UI SHALL update every visible UI_String, the Intensity_Knob level description, the language button pressed states and the document `lang` attribute to the new locale without a page reload, before it processes any later Engine_Event.
8. WHEN an Engine_Event arrives while a locale switch is being applied, THE Radio_UI SHALL complete every locale update listed in criterion 7 (UI_Strings, the Intensity_Knob level description, the language button pressed states and the document `lang` attribute) before it processes that Engine_Event, including when this delays the visible effect of that Engine_Event.

## Open Questions

The front contract and steering files are silent on the items below. They are recorded here instead of guessed;
resolve each before or during design.

1. **One live region versus two.** Rule 1 asks for one polite live region, but the placeholder `index.html` has two
   (`#caption` and `#status`, both `aria-live="polite"`). Requirement 8.2 follows the rule. Should captions live in a
   non-live Caption_Area while all announcements go through one Live_Region, or should `#caption` be the Live_Region?
2. **Hard ceiling value.** The product steering says the knob has a hard ceiling; the contract says `set_intensity`
   takes 1 to 3. The Intensity_Ceiling is fixed at 3 today. A lower ceiling (for the public demo or per Station) may be
   added later; that would need new criteria in Requirement 4 (for example, how levels above the ceiling are shown and
   blocked).
3. **Age notice frequency.** Product steering says "age notice on first load"; story-engine 7.1 says "before the first
   scene". Should the Notice_Screen show on every visit, or only until the player accepts once (stored in
   `localStorage`)? Requirement 10.1 assumes every load, which the placeholder does today.
4. **Age gate.** Is the notice informational only, or must the player confirm an age before starting?
5. **When static plays.** Resolved: a Loading_State and its one Static_Cue start only on the first start from the
   Notice_Screen, a Station switch, the player activating Retry, or when a Narration_Sentence has not started (no
   `onStart`) 500 ms after its first `playNarration` call (Requirement 3.1). No Loading_State or Static_Cue starts
   between segments of the same Narration_Sentence (Requirement 3.14). The Loading_State ends when the Mixer calls
   `onStart` or returns `missing` (Requirement 3.7).
6. **Loading text.** Requirements 3.3 to 3.6 add a loading text so the loading state is not audio-only. The text goes
   to the Live_Region only when the player selects a different Station, or when a Narration_Sentence (or a Retry
   request) has not started 500 ms after its first `playNarration` call, and at most once per Loading_State. The contract does not mention a
   loading text. Confirm the rule and the 500 ms threshold, and add the UI_Strings key.
7. **Radar under reduced motion.** Requirement 7.2 stops the per-frame redraw. Should the Visualizer show a static
   snapshot updated on each `step`, or hide entirely?
8. **Radar text equivalent.** The contract makes the Visualizer decorative but defines no text equivalent of Blips.
   Requirement 5.6 relies on the Engine's `announce` and `listen` results. Is that enough, or should the Radio_UI add a
   "what do I hear" text summary built from `soundRadar` output?
9. **Credits_Screen content and entry points.** The contract requires the Credit_Line only. The license line, voice
   list and the button on both screens (13.1, 13.5, 13.6) are proposed. Confirm the content and whether the
   Credits_Screen is a dialog or a separate section. Resolved for the URL only: the Repository_Link points to
   `https://github.com/hora-muerta/dead-air`. Resolved (2026-11-17) for the dialog question: the Credits_Screen is a
   dialog and the rest of the page is inert while it is open.
10. **Keyboard shortcut for credits.** `touch-keyboard.ts` has no key for the Credits_Screen. Is a shortcut wanted, and
    which key is free?
11. **Credits_Screen and the Engine.** Requirement 13.9 pauses narration and ticks while credits are open. The
    contract does not say whether opening credits should send `menu` or no Intent at all.
12. **Spanish credit line.** Requirement 13.10 keeps the Credit_Line in English, since `NOTICE` gives only English
    text. May a Spanish translation be shown beside it?
13. **End-screen focus.** Requirement 8.5 lets the end screen keep focus. Should focus move to the "next Station"
    button automatically when the `ending` Engine_Event arrives?
14. **Text sizing.** The contract sets contrast but no minimum text size or zoom behavior. Is 200% browser zoom without
    loss of content a requirement?
15. **Blip elevation.** `elevationDeg` is part of each Blip but nothing says how the Visualizer should use it.
