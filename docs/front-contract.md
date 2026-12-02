# Front-end contract (for the design and front-end owner)

Split of work: the front end (radio, dial, visualizer, layout, motion, typography) belongs to the designer. The
engine, the voice pipeline, the audio graph, the proxy and security belong to the backend. This file is the seam.
The current `index.html`, `src/player/style.css` and the DOM parts of `src/player/main.ts` are a functional,
accessible placeholder: replace them freely, as long as the rules at the end still hold.

## 1. The loop
```ts
import { initialState, step, resolveUtterance } from './src/engine/step.ts';
let s = initialState(world, lang, playerName /* or null */);
s = step(world, s, intent);   // pure; read s.events after every step
```
- `world`: one of `story/tower.json` (88.3), `story/maze.json` (94.7), `story/booth.json` (101.1). `world.dial` is the frequency.
- Text from voice or a text field: `resolveUtterance(world, s, text, matchUtterance)` returns the intent (it turns
  unmatched text into a lock answer when a lock is waiting). Never decide anything in the UI.
- Time: send `{ type: 'tick', dtSec: 1 }` once per second while nothing is playing (drives the hint ladder).

## 2. Intents the UI can send
`turn` (deltaDeg 90 / -90), `advance`, `go` (exitId), `act`, `listen`, `repeat`, `menu`, `help`, `set_lang`,
`set_intensity` (1 to 3), `answer` (text), `none`, `tick`. Gesture and key mapping: `src/adapters/touch-keyboard.ts`.

## 3. Events the UI must handle (`s.events`, effects of the last step only)
| Event | What the UI does |
|---|---|
| `set_scene`, `set_listener` | call `mixer.setListener(node.position, s.facingDeg)` and `mixer.setSources(node.sources)` |
| `play_narration` (ref) | play the clip (mixer), show its caption |
| `announce` (text) | put the text in the polite live region (captions are always on) |
| `play_cue` (cue) | `mixer.playCue(cue)`: bump, turn, gesture_ok, gesture_fail, mic_on, mic_off, echo_open, echo_wall, unlock, locked |
| `reask`, `clarify` (candidates), `offer_options` (exitIds) | speak or show; `offer_options` = numbered buttons |
| `play_hint` (ref) | like narration |
| `bulletin` | play the bulletin: intro clip, then the player's name and city live, then outro (`bulletinLines()` in main.ts) |
| `lock_open` (lockId) | a good moment for a visual flourish; the solved line comes as narration |
| `show_menu` | show the dial / station list |
| `ending` (endingId, escaped) | end screen; offer the next station |

## 4. Audio graph (`src/adapters/web-audio-mixer.ts`, interface `SpatialMixer`)
`init(acoustics)` (call again on a station change: swaps the room), `setMode('binaural' | 'stereo')`,
`setNarrationStyle(world.narrationStyle)` ('radio' = band-limited voice with static; 'behind' = the host behind the
head, used on 101.1), `setListener`, `setSources`, `playNarration(ref, lang, text, onStart)` (returns `played` or `missing`), `stopNarration`, `playCue`.
Narration files come from `public/audio/manifest.json` (ref -> file). Static is the loading state (`playCue('ui/static')`).

## 5. Sound radar (for the visualizer)
```ts
import { soundRadar } from './src/engine/radar.ts';
const blips = soundRadar(world, s, audioContext.currentTime);
// [{ id, soundRef, azimuthDeg (0 ahead, +90 right, 180 behind), elevationDeg, distance, gain, moving }]
```
Pure and cheap: call it every animation frame. Moving sources (the Maze bells) orbit, so their azimuth changes.

## 6. Data the UI may show
`world.title`, `world.dial`, `world.contentNotice`, node `narration[lang].transcript`, hint texts, lock prompts, and
`ui` strings in `src/player/i18n.ts` (add keys there for both languages).

## 7. Rules the UI must keep (they are tested or reviewed)
1. Everything playable with no screen: every control is a real element reachable by keyboard; one polite live region.
2. Captions always on. Text contrast at least 4.5:1 (`test/player-units.test.ts` reads the CSS variables).
3. Respect `prefers-reduced-motion`. Nothing flashes.
4. The visualizer is decorative (`aria-hidden`): it may never be the only way to know where something is.
5. Never use `innerHTML`, `document.write` or `eval` with game or player text. Use `textContent`.
6. The player's name and city stay in `localStorage` only. Never put them in a URL, a request or analytics.
7. No third-party scripts, fonts or images from other origins (the CSP in `deploy/Caddyfile` allows only 'self').
8. No camera. The microphone only on push-to-talk, with a sound and a text when it starts and stops.
9. No wake word, no always-on listening.
10. The UI has a credits/about screen, reachable by keyboard and screen reader, that shows the NOTICE credit line.

## 8. Game state on `document.body` (style it with CSS only)
`src/player/main.ts` keeps three attributes on `<body>` (dead-air-story-engine Requirement 22). Read them in CSS. Never
write them, and add no script logic for them: the phase rule is `src/player/phase.ts`.

| Attribute | Values | Meaning |
|---|---|---|
| `data-phase` | one of the seven below | what the game is doing now |
| `data-intensity` | `1`, `2`, `3` | the current Intensity level (the knob's level before a game starts) |
| `data-station` | `tower`, `maze`, `booth` | the selected Station; always the same value as `.dial[data-station]` |

`body.listening` stays as before and is set exactly while `data-phase="listening"`.

| `data-phase` | Starts | Ends |
|---|---|---|
| `notice` | page load (the Notice_Screen) | a start button |
| `loading` | a Loading_State: its static plays or "Tuning…" is announced | the clip starts, the clip is missing, its sentence is stopped, or the Station switch fails |
| `speaking` | the first sound of a narration, hint, options or bulletin line | the speech ends, is stopped (push-to-talk, Station switch), or a clip is missing |
| `waiting` | none of the others applies: the game waits for the player | another phase starts |
| `listening` | a push-to-talk session starts | the session ends |
| `ending` | the `ending` Engine_Event; it stays while the ending's narration plays | Play again or a Station switch |
| `credits` | the Credits_Screen opens | it closes; the phase it had before comes back |

- When more than one applies, the first of this list wins: `credits`, `notice`, `listening`, `loading`, `ending`,
  `speaking`, `waiting`.
- A key press during a line stops it and starts the next one. The phase keeps its value until the next line sounds,
  so it does not blink through `waiting`.
- Something that happens while the Credits_Screen is open still counts. Opening it ends push-to-talk, so after closing
  it the phase is `waiting` (or what else applies), not `listening`.
- The values and the moments they change are the same with `prefers-reduced-motion` on or off. Your CSS decides how
  a change looks; under reduced motion it must change with no animation or transition (rule 3).
- The phase can change several times a second, for example when a player taps push-to-talk quickly. Keep phase styles
  within the motion budget: no luminance or color change that could repeat more than 3 times in 1 second.
- `main.ts` writes the attributes when it boots. Before that (the first paint) `body` has none, so style
  `body:not([data-phase])` like `notice` if the difference shows. `index.html` has no attribute on `<body>` today.

```css
body[data-phase="speaking"] .glow { /* the tube glows while the host talks */ }
body[data-phase="loading"] .dial { /* tuning look while static plays */ }
body[data-phase="ending"] #surface { /* end screen mood */ }
body[data-intensity="3"] .knobs { /* the knob at its ceiling */ }
body[data-station="booth"] .cabinet { /* a per-Station tint */ }
```
