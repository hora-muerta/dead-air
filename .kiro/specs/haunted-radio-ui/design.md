# Design Document: haunted-radio-ui

## Overview

This design turns the placeholder player (`index.html`, `src/player/style.css`, the DOM parts of
`src/player/main.ts`) into the tube-radio Radio_UI described in `requirements.md`, without moving any game logic out
of the Engine. It keeps the seam in `docs/front-contract.md`: the Radio_UI sends Intents to `step` and
`resolveUtterance`, and reacts to `s.events`.

The design follows the same split the Engine already uses. Every decision the Radio_UI makes (which Station is next on
the Dial, which Intensity level to send, whether to play static or show a loading text, which Engine_Event goes to the
Live_Region and which to the Caption_Area, whether a tick is due, which Profile fields are valid, what the Credits_Screen
lists) becomes a small pure function in `src/player/`. `main.ts` stays the only file that touches the DOM, the Mixer,
the recognizer, timers and `localStorage`, and it only interprets what the pure functions return. That makes the
requirements testable with Vitest and fast-check in the existing `environment: 'node'` setup, with no new test
dependency.

What exists and is reused as is:

| Module | Reused for |
|---|---|
| `src/engine/step.ts` (`initialState`, `step`, `resolveUtterance`) | the whole loop (R1) |
| `src/engine/serialize.ts` (`loadSave`, `serializeState`) | saved state per Station (R1.7, R2.7) |
| `src/engine/radar.ts` (`soundRadar`, `RadarBlip`) | the Visualizer input (R5) |
| `src/engine/graph.ts` (`availableExits`) | number keys when no Option_List is shown |
| `src/adapters/touch-keyboard.ts` (`keyToAction`, `classifyStroke`, `tapsToAction`) | the only key and gesture map (R1.11) |
| `src/adapters/web-audio-mixer.ts` (`WebAudioSpatialMixer`, `ManifestNarration`) behind `SpatialMixer` (`src/adapters/mixer.ts`) | audio, static, cues, modes (R2.5, R3, R10.7) |
| `src/adapters/web-speech.ts` (`WebSpeechRecognizer`) | push-to-talk (R9) |
| `src/player/segments.ts` (`segmentsFor`) | event to clips, including the bulletin (R6.2) |
| `src/player/sentence.ts` (`playSentence`, `createFailureNotice`) | clip order, caption on `onStart`, Retry (R3.8, R6.1) |
| `src/player/i18n.ts` (`UI`) | every UI_String; new keys added in both locales (R14.3) |
| `src/intent/answer.ts` (`sanitizeName`) | character cleaning of Profile fields |
| `test/player-units.test.ts` | palette contrast from CSS variables (R6.4, R8.9) |
| `tools/e2e/play-all.mjs` (headless Chrome over CDP) | runtime checks a Node test cannot make (CSP, network, computed styles) |

New modules (the smallest set that keeps decisions out of `main.ts`):

| New module | Kind | Purpose |
|---|---|---|
| `src/player/dial.ts` | pure | Station order, wrap-around, labels, next Station for the end screen |
| `src/player/intensity.ts` | pure | clamp, "should send", knob text |
| `src/player/loading.ts` | pure | Loading_State machine: when to play the Static_Cue and when to put a loading text |
| `src/player/routing.ts` | pure | Engine_Event list to an ordered list of UI effects; Live_Region text rule; tick and focus gates |
| `src/player/profile.ts` | pure | parse, validate, serialize the Profile; the bulletin name line |
| `src/player/visualizer.ts` | pure core + thin canvas painter | Blip to mark geometry and brightness, fade limiter (no Flash) |
| `src/player/credits.ts` | pure | parse the Credit_Line, copyright line and voice rows from `NOTICE` and `THIRD_PARTY.md` text |
| `tools/gen-credits.ts` | build tool (Node) | writes `src/player/credits.generated.ts` from `NOTICE` and `THIRD_PARTY.md` |
| `src/player/credits.generated.ts` | generated data, committed | Credit_Line, copyright, license name, Repository_Link URL, voice list |

Two small changes touch backend-owned files (front contract split). The backend owner approved both on 2026-11-16:

1. **Approved (2026-11-16).** `WebAudioSpatialMixer.playCue('ui/static')` stops the previous static instance before
   it starts a new one. The Mixer today plays every cue as a fire-and-forget buffer, so the Radio_UI alone cannot
   guarantee R3.13 (at most one Static_Cue playing).
2. **Approved (2026-11-16).** `SpatialMixer` gains `resume(): void` next to the existing `suspend()`. The
   Credits_Screen pauses playback by suspending the AudioContext (and `mixer.pauseVoice()` for the live name) and
   resumes it on close, which keeps the playback position (R13.9, R13.11).

### Decisions on the known gaps

| Gap | Decision |
|---|---|
| Two `aria-live` regions in `index.html` (`#caption`, `#status`); R8.2 needs one | `#status` becomes the only Live_Region. `#caption` keeps its id and becomes the plain, non-live Caption_Area: `aria-live` and `aria-atomic` are removed; `#surface` keeps `aria-describedby="caption"` so the current caption is exposed to assistive technology (R8.6). Engine text (`announce`, `reask`, `clarify`, `offer_options`) and Radio_UI status text go to the Live_Region. **Provisional (Open Question 1).** Reason: narration is already heard as audio; making captions live too would make a screen reader talk over the voice cast. |
| `tune()` does not set the Intensity_Knob after a Station switch (R4.2, R4.5) | `tune()` and `start()` share one function, `beginGame(world, saved)`, that builds the state (R1.5, R1.7) and then sets the knob from `s.intensity` before the first narration. The fix happens in the code tasks. |
| When static plays and the loading text (R3.1 to R3.6, R3.14) | `loading.ts` owns both rules. A Loading_State with its one Static_Cue starts only on the first start from the Notice_Screen, a Station switch, Retry, or when the first `playNarration` call of a Narration_Sentence has not started 500 ms later and no Loading_State is active. Segments after the first one of a sentence never start a Loading_State. A loading text goes out on a Station switch, or at that 500 ms mark for a sentence or a Retry, at most once per Loading_State. |
| Default locale (R14.1) | The design keeps today's `main.ts` behaviour: `let lang = pickLang(navigator.language)`. `pickLang` in `src/intent/matcher.ts` returns `es` for any browser language whose primary subtag is `es`, and `en` otherwise (story-engine requirement 14.2). The player can still switch on the Notice_Screen. |
| No Credits_Screen (R13) | New `<section id="credits">` with a native heading, filled from `credits.generated.ts`. The voice list and the NOTICE text reach the static page at build time through a generated, committed TypeScript module. Nothing is fetched at run time, and nothing comes from another origin (R12.3). |
| Open Questions in `requirements.md` | Open Question 5 (when static plays) is resolved by R3.1 and R3.14. Open Question 9 is resolved for the Repository_Link URL and for the dialog question: the Credits_Screen is a dialog, and the rest of the page is inert while it is open. The others stay open, and every provisional choice below names its question number. |

## Architecture

```mermaid
flowchart LR
  subgraph DOM["main.ts (DOM, Mixer, timers, storage)"]
    IN[Inputs: Dial radios, knob, buttons,<br/>keys, gestures, Say_Form, talk]
    OUT[Interpreter: DOM writes via textContent,<br/>Mixer calls, focus, Live_Region]
  end
  subgraph PURE["src/player pure modules"]
    DIAL[dial.ts]
    INT[intensity.ts]
    LOAD[loading.ts]
    ROUTE[routing.ts]
    PROF[profile.ts]
    VIS[visualizer.ts core]
    CRED[credits.generated.ts]
  end
  subgraph ENGINE["src/engine (pure)"]
    STEP[step / resolveUtterance / initialState]
    RADAR[soundRadar]
  end
  TK[touch-keyboard.ts] --> IN
  IN -->|Intent| STEP
  STEP -->|state + events| ROUTE
  ROUTE -->|UiEffect list| OUT
  IN --> DIAL --> OUT
  IN --> INT -->|set_intensity| STEP
  OUT --> LOAD --> OUT
  RADAR --> VIS --> OUT
  PROF --> OUT
  CRED --> OUT
  OUT -->|playNarration, playCue, init| MIX[SpatialMixer]
```

### The loop

```mermaid
sequenceDiagram
  participant P as Player input
  participant M as main.ts
  participant E as Engine (step)
  participant R as routing.ts
  participant X as Mixer
  P->>M: key / button / text
  M->>E: step(world, s, intent) (one call per input)
  E-->>M: s' (s'.events)
  M->>M: s = s'; save unless ended
  M->>R: routeEvents(s'.events, ctx)
  R-->>M: UiEffect[] in event order
  loop each effect, in order
    M->>X: setListener / setSources / playCue
    M->>M: Live_Region text / options / menu / end screen
  end
  M->>X: playSentence(segments) (caption set on onStart)
  M->>M: focus Game_Surface (gate in routing.ts)
```

`apply(intent)` in `main.ts` keeps its current shape: stop narration for a non-tick Intent, call `step` once, replace
`s`, save, run the effects, move focus. The change is that `run(events)` stops deciding and only interprets the
`UiEffect[]` that `routeEvents` returns (R1.4, R1.8, R1.12, R1.13).

### Screens and focus

```mermaid
stateDiagram-v2
  [*] --> Notice: page load (no audio, no Intent)
  Notice --> Credits: credits button
  Credits --> Notice: close / Escape (focus to opener)
  Notice --> Radio: start button (setMode, static, focus surface)
  Radio --> Credits: credits button (suspend audio, stop ticks)
  Credits --> Radio: close / Escape (resume audio, then ticks)
  Radio --> EndScreen: ending event
  EndScreen --> Radio: next Station / play again
```

The end screen is part of the radio section (the `#options` area is replaced by an end panel), so the Dial stays
operable there too (R2.12).

### Reduced motion

One CSS block and one media-query listener:

- CSS: inside `@media (prefers-reduced-motion: reduce)`, `*, *::before, *::after { animation: none !important;
  transition-duration: 0s !important; }`. This covers every element, from the first paint of the Notice_Screen (R7.1,
  R7.6). The current per-element rules (`.glow`, `.needle`) are folded into it.
- Script: `matchMedia('(prefers-reduced-motion: reduce)')` with a `change` listener. The listener only switches the
  Visualizer between its animation-frame loop and its static mode (R7.2, R7.3). It does not touch `s`, the Station, the
  knob, the locale, the Mixer or focus.

## Components and Interfaces

All signatures are TypeScript. Types come from `src/engine/types.ts` (`World`, `GameState`, `EngineEvent`, `Intent`,
`Lang`, `Level`) and `src/engine/radar.ts` (`RadarBlip`).

### `src/player/dial.ts` (R2)

```ts
export type StationId = World['id'];
export interface StationInfo { id: StationId; dial: number; title: Record<Lang, string> }

/** Stations sorted by ascending frequency. Pure; input order does not matter. */
export function stationOrder(worlds: readonly StationInfo[]): StationInfo[];
/** Next (+1) or previous (-1) Station in frequency order, wrapping at both ends (R2.3, R2.4, R2.11). */
export function stepStation(order: readonly StationInfo[], current: StationId, dir: 1 | -1): StationId;
/** "88.3 · The Tower": frequency with one decimal plus the title in `lang` (R2.1, R2.9, R2.11). */
export function stationLabel(st: StationInfo, lang: Lang): string;
/** What a Dial selection should do (R2.5 to R2.8). */
export function tunePlan(current: StationId, next: StationId, clipPlaying: boolean, hasSave: boolean):
  | { kind: 'noop' }
  | { kind: 'switch'; stopNarrationFirst: boolean; sendRepeat: boolean };
/** The starting state of a game (R1.5, R1.7): the saved state with lang and playerName replaced and events
 *  emptied (intensity kept), or initialState when there is no valid save. Never copies the knob level. */
export function startState(world: World, saved: GameState | null, lang: Lang, playerName: string | null): GameState;
/** world.contentNotice[lang], or the English text when that one is blank (R10.2). */
export function noticeText(world: Pick<World, 'contentNotice'>, lang: Lang): string;
```

DOM: the Dial becomes a `<fieldset class="dial" data-station="tower">` with a `<legend>` (the `dial` UI_String) and
three `<label><input type="radio" name="station" value="tower|maze|booth"> <span>label</span></label>` in
`stationOrder`. Native radio inputs give R2.2 (group label from the legend, the checked state, "1 of 3" position) and
the arrow-key behaviour of R2.3 and R2.4 (the selection moves with focus and wraps). `main.ts` listens to `change` on the
group. If a browser does not wrap natively, a `keydown` handler on the group calls `stepStation` and checks the target
radio. The handler is the same for keyboard, pointer and touch, and stays active in every play state (R2.12).

The Needle is a `<div class="needle" aria-hidden="true">` with no focusable child (R2.14). Its position comes from CSS
rules keyed on `data-station` (`.dial[data-station="maze"] .needle { left: 50%; }`), so no `style` attribute is ever
written (R12.4). Reduced motion makes the move a single step (R7.6).

`tune(id)` order, from `tunePlan`:

1. `noop` when `id` is the current Station (no Mixer call, R2.5).
2. Otherwise: if a clip is playing, `mixer.stopNarration()` and bump `speechToken` (R2.6); send the `trigger` input
   with reason `station` to `loading.ts`, which plays one Static_Cue and puts one Live_Region text made of
   `stationLabel(...)` and the `tuning` UI_String (R2.9, R3.1 (b), R3.3, combined so the single Live_Region does not
   overwrite one with the other); `await mixer.init(next.acoustics)`; `mixer.setNarrationStyle(next.narrationStyle)`
   (R2.5).
3. Only after `init` resolves: set `world = next`, build the state with `beginGame` (R2.7), set the knob from
   `s.intensity` (R4.2, R4.5), `renderTexts()`, then run `s.events` or send one `repeat` when a save was restored (R2.8).
4. If the Station is not in `WORLDS` or `mixer.init` rejects: keep `world` and `s`, revert the checked radio, put the
   `tuneFailed` UI_String in the Live_Region, keep the Dial enabled (R2.13).

### `src/player/intensity.ts` (R4)

```ts
export const INTENSITY_CEILING = 3 as const;
/** Any number (NaN, fractions, out of range) to a Level in 1..INTENSITY_CEILING (R4.1, R4.4). NaN -> 1. */
export function clampLevel(raw: number): Level;
/** The Intent to send for a knob change, or null (R4.3, R4.10). */
export function intensityIntent(knobRaw: number, state: Pick<GameState, 'intensity'> | null): Intent | null;
/** aria-valuetext for the knob: the intensityText entry for the level in `lang` (R4.6, R4.12). */
export function knobText(level: Level, lang: Lang): string;
```

DOM: the existing `<input id="intensity" type="range" min="1" max="3" step="1">` stays. It is native, reachable by
Tab, operable by touch, and Right/Up raise while Left/Down lower, stopping at 1 and 3 (R4.7, R4.8). On `change`,
`main.ts` writes `clampLevel` back to `knob.value` (R4.4) and sends `intensityIntent(...)` through `apply` when it is not
null. After that `step` returns, the knob shows `s.intensity` and the `announce` text goes to the Live_Region through
`routing.ts` (R4.9). `restart()` keeps copying the knob level into the new state (R1.6, R4.11); no other path does.

### `src/player/loading.ts` (R3)

A reducer with explicit effects, so the at-most-once rules are properties of one pure function.

```ts
/** R3.1 (a) first start, (b) Station switch, (c) Retry, (d) a Narration_Sentence still silent after 500 ms. */
export type LoadingReason = 'first_start' | 'station' | 'retry' | 'sentence';
export interface LoadingModel {
  /** The active Loading_State, if any. */
  active: { id: number; reason: LoadingReason; textShown: boolean } | null;
  /** The watched playNarration call: the first call of the current Narration_Sentence, or of the Retry replay. */
  watch: { id: number } | null;
  nextId: number;
}
export type LoadingInput =
  | { kind: 'trigger'; reason: 'first_start' | 'station' | 'retry' } // R3.1 (a) to (c)
  | { kind: 'sentence_start' }                // first playNarration call of a Narration_Sentence
  | { kind: 'delay500'; id: number }          // the 500 ms timer of watched call `id` fired
  | { kind: 'started'; id: number }           // Mixer called onStart for watched call `id`
  | { kind: 'missing'; id: number };          // Mixer returned 'missing' for watched call `id`
export type LoadingEffect =
  | { kind: 'play_static' }
  | { kind: 'loading_text' }
  | { kind: 'arm_timer'; id: number; ms: 500 }
  | { kind: 'watch_id'; id: number };         // id the wrapper uses for started / missing / delay500
export const initialLoading: LoadingModel;
export function loadingStep(m: LoadingModel, input: LoadingInput): { model: LoadingModel; effects: LoadingEffect[] };

/** Flattens the segment groups of one speak() call (one group per Engine_Event, so one per Narration_Sentence) and
 *  marks the first segment of each non-empty group. Only marked segments are watched (R3.1 (d), R3.14). */
export function markSentenceStarts<T>(groups: readonly (readonly T[])[]): { item: T; first: boolean }[];
```

Rules inside `loadingStep`:

- `trigger` (any of the three reasons): end any active Loading_State (R3.11), drop the current watch (its sentence was
  stopped or is about to be replayed), open one new Loading_State with a new id and emit exactly one `play_static`
  (R3.1 (a) to (c), R3.12). Reason `station` also emits `loading_text` and marks it shown (R3.3). Reasons
  `first_start` and `retry` emit no text on the trigger; their text can only come from `delay500` (R3.4, R3.5).
- `sentence_start`: replace the watch with a new id and emit `watch_id` and `arm_timer` for it. It starts no
  Loading_State and emits no `play_static`: a sentence that starts within 500 ms gets no static at all (R3.1 (d)).
- `delay500` for the current watch id (the call has neither started nor returned `missing`):
  - no Loading_State active: open one with reason `sentence`, emit one `play_static` and one `loading_text`, and mark
    the text shown (R3.1 (d), R3.4, R3.6);
  - a Loading_State active with no text shown yet (first start or Retry): emit `loading_text` only and mark it (R3.4,
    R3.6);
  - a Loading_State active with its text already shown (Station switch): emit nothing (R3.6).
- Any other `delay500` (stale id, or a watch already settled) emits nothing (R3.5).
- `started` or `missing` for the current watch id: clear the watch and end the active Loading_State, if any, with no
  effect (R3.7). This is the "requested audio" of the Glossary: the first segment of the sentence that follows a
  trigger. Stale ids emit nothing.
- `play_static` is the only path to `mixer.playCue('ui/static')`, and the approved Mixer change above stops the
  previous static buffer, so at most one plays at a time (R3.13).

Wiring in `main.ts`:

- The start buttons on the Notice_Screen send `trigger` with reason `first_start` before `mixer.setMode` and the first
  `step` output plays (R3.1 (a), R10.6). `tune()` sends reason `station` (R3.1 (b)). The Retry button sends reason
  `retry` and then replays (R3.1 (c), R3.10).
- `speak()` builds its segment list with `markSentenceStarts`, one group per `speak` effect, and gives `playSentence`
  a wrapped `playNarration` for that list. The wrapper counts its calls; `playSentence` calls `playNarration` once per
  segment, in order, so call `k` is segment `k`.
- For a segment marked `first`, the wrapper sends `sentence_start`, keeps the returned `watch_id`, starts the 500 ms
  timer from `arm_timer`, wraps `onStart` so it also sends `started` for that id, and sends `missing` for that id when
  the result is `missing`.
- For every other segment, the wrapper calls the Mixer directly and sends nothing to `loading.ts`. A slow or missing
  later segment therefore never starts a Loading_State or a Static_Cue (R3.14); a missing one still goes through the
  failure notice below.
- Static is the only loading indicator: there is no spinner, progress bar or loading animation anywhere (R3.2).

Retry (R3.8 to R3.10): `createFailureNotice` stays. Its `onMissing` shows the transcript (already done by
`playSentence`), announces `audioFailed` once and shows `#btn-retry`. Retry calls `narration.reload()`, sends the
`retry` trigger, and replays `lastSentence` through the same wrapper, so its first segment is the watched call that
ends the Retry Loading_State. `failure.reset()` moves from the Retry click to the first `onStart` after Retry, so the
button hides only once a clip actually plays (R3.10). A `missing` result never calls `step` (R3.9).

### `src/player/routing.ts` (R1, R2.10, R2.11, R7.5, R8)

```ts
export type UiEffect =
  | { kind: 'sync_scene' }                                  // setListener + setSources for s.nodeId
  | { kind: 'speak'; event: SegmentEvent }                  // segmentsFor(event) appended to the sentence
  | { kind: 'live'; text: string }                          // Live_Region
  | { kind: 'cue'; cue: Cue }
  | { kind: 'options'; items: { n: number; exitId: string; label: string }[] }
  | { kind: 'flourish' }                                    // lock_open
  | { kind: 'show_menu' }                                   // show Dial, focus checked radio
  | { kind: 'end'; endingId: string; escaped: boolean; next: StationId };

export interface RouteCtx {
  lang: Lang;
  exitLabel(exitId: string): string;   // phrases[lang][0], as main.ts does today
  ui: UiStrings;
  nextStation: StationId;              // stepStation(order, world.id, 1)
}
/** Engine_Events to effects, preserving array order; unknown kinds are skipped (R1.4, R1.12, R1.13, R8.3, R8.4). */
export function routeEvents(events: readonly unknown[], ctx: RouteCtx): UiEffect[];

/** Text to write so a screen reader announces even an identical text again (R8.12). */
export function liveText(previous: string, next: string): string;

export interface TickGate {
  radioShown: boolean; clipPlaying: boolean; noticeOpen: boolean; creditsOpen: boolean;
  listening: boolean; hasState: boolean; ended: boolean;
}
/** True when one tick Intent is due this second (R1.9, R1.10, R13.9, R13.13). */
export function shouldTick(g: TickGate): boolean;

export type FocusHolder = 'surface' | 'options' | 'say' | 'end' | 'credits' | 'other';
/** Whether to move focus to the Game_Surface after a step (R8.5). */
export function focusSurfaceAfter(intent: Intent['type'], holder: FocusHolder, byPlayer: boolean): boolean;

/** The Intent for number key n while the Option_List is shown, or null (R8.10, R8.11). */
export function optionKeyIntent(shown: readonly string[], n: number): Intent | null;

/** Say_Form text to send, or null when it is empty or whitespace only (R1.3). Trims and caps at 120 characters. */
export function sayText(raw: string): string | null;
```

Routing table (one row per Engine_Event in front contract section 3):

| Engine_Event | Effects, in order |
|---|---|
| `set_scene`, `set_listener` | `sync_scene` (before the next event, R1.12) |
| `play_narration`, `play_hint` | `speak` (caption on `onStart`, R6.1) |
| `bulletin` | `speak` (intro, live name, outro, or the no-name clip, R6.2, R11.3) |
| `announce` | `live` (the Engine text) then `speak` (the system clip) (R8.3, R4.9, R5.6) |
| `reask` | `live` (`reask` UI_String) then `speak` |
| `clarify` | `live` (`clarify` UI_String plus every candidate's label) then `speak` (R8.3) |
| `offer_options` | `options` (numbered items in exitId order) then `live` (the numbered list as text) (R8.3, R8.4) |
| `play_cue` | `cue` |
| `lock_open` | `flourish` (R7.5) |
| `show_menu` | `live` (`menu` UI_String) then `show_menu` (R2.10) |
| `ending` | `end` with the next Station (R2.11) |
| anything else | skipped, the rest still routed (R1.13) |

`liveText` rule: if `next` differs from `previous`, return `next`; if equal, return `next` with a trailing U+00A0 added
or removed, so the DOM text changes and the polite region re-announces (R8.12). The Live_Region is written only through
one function in `main.ts`, `announce(text)`, which applies `liveText` and writes `textContent`.

`shouldTick` is true only when the radio is shown, no clip plays, the Notice_Screen and Credits_Screen are closed, a
state exists, the game has not ended, and no recognition session is active (R1.9). The
`setInterval(…, 1000)` in `start()` stays, so missed seconds never produce extra ticks (R1.9). A `setInterval` callback
is a function, never a string (R12.2).

Like the `repeat` that the Dial sends for a restored save, the Intensity_Knob change sends its step with
`apply(..., { moveFocus: false })`, so `focusSurfaceAfter` is skipped and focus stays on the knob for the next arrow key
(R4.7, R8.5).

### `src/player/profile.ts` (R10.5, R10.8, R11)

```ts
export interface Profile { name: string | null; city: string | null }
export const PROFILE_KEY = 'deadair.profile';
export const PROFILE_MAX = 40;
/** Field from the Notice_Screen: trim; empty -> null; otherwise sanitizeName (R11.1, R11.4). */
export function profileField(raw: string): string | null;
/** Stored text to a Profile. Any parse error -> both null; a field that is not a string or is longer than 40
 *  characters -> that field null; the other field is kept (R11.5, R11.7 to R11.10). */
export function parseProfile(stored: string | null): Profile;
export function serializeProfile(p: Profile): string;
/** The live bulletin line: "Name, from City." / "Name." / null when there is no name (R6.2, R11.4, R11.9). */
export function bulletinName(p: Profile, ui: UiStrings): string | null;
```

`parseProfile` checks length before `sanitizeName`. Today `loadProfile` passes stored values through `sanitizeName`,
which truncates to 40 characters; R11.5 needs a value longer than 40 treated as not given, not truncated.

`main.ts` keeps `localStorage` as the only Profile store. Writes are wrapped in `try`; a failure leaves
`profile = { name: null, city: null }` for the session and writes nowhere else (R11.6). The Profile is used in two
places only: `bulletinName` for the `live:name` segment and the Caption_Area (through `playSentence`, which writes
`textContent`), and `initialState(world, lang, profile.name)` for the Engine's own name lock. It never goes into
`document.title`, a URL, a `fetch` body or header, `console.*`, or the live guide (R11.2; the guide already strips it,
test Property 21).

The Notice_Screen fields keep `maxlength="40"` (typed and pasted input stop at 40, R10.5). Today `boot()` writes the
saved values with `setAttribute('value', …)`; the design sets the `value` property instead, which is a non-executable
attribute either way (R12.1).

### `src/player/visualizer.ts` (R5, R7.2, R7.4)

Pure core:

```ts
export interface Mark { id: string; x: number; y: number; alpha: number } // unit radar: centre (0,0), radius 1
export const MAX_DISTANCE_M = 12;   // distance at the rim
export const FADE_MS = 400;         // time from 0 to full brightness or back
/** One mark per Blip: angle from azimuthDeg (0 = top, +90 = right, 180 = bottom), radius non-decreasing in
 *  distance, target brightness non-decreasing in gain (R5.1 to R5.3). */
export function blipMarks(blips: readonly RadarBlip[]): Mark[];
/** Moves each mark's alpha toward its target by at most dtMs / FADE_MS; marks absent from `target` fade out and
 *  are dropped at 0 (R5.10, R7.4). With reducedMotion, returns `target` as is (no animation). */
export function fadeMarks(prev: readonly Mark[], target: readonly Mark[], dtMs: number, reducedMotion: boolean): Mark[];
```

Geometry: `x = r * sin(az)`, `y = -r * cos(az)` with `r = min(distance, MAX_DISTANCE_M) / MAX_DISTANCE_M`; target
`alpha = 0.25 + 0.6 * clamp(gain, 0, 1)`. The 0.85 maximum keeps the marks dim. `elevationDeg` is not drawn
(**provisional, Open Question 15**).

Flash bound: a mark's alpha changes by at most `dt / 400 ms`, so one rise and one fall take at least 800 ms. That is at
most 1.25 brightness cycles per second, under the 3-per-second Flash limit (R7.4). On a Station change, `main.ts` passes
an empty `prev` so no mark from the previous Station is drawn after the first frame (R5.10).

Painter: a `<canvas class="radar" aria-hidden="true" tabindex="-1">` inside `#surface`. It is not in the Tab order,
and it has `pointer-events: none` in CSS so it ignores input (R5.4, R5.5). It draws the marks, a faint ring and the tube
glow. With reduced motion off, it runs a `requestAnimationFrame` loop that calls `soundRadar(world, s,
mixer.audioContext.currentTime)` once per frame, only while the radio is shown and the Notice_Screen and Credits_Screen
are closed (R5.1, R5.9). With reduced motion on, the loop stops and the painter draws one still frame after each
non-tick `step` and after a Station change. **Provisional, Open Question 7** (static snapshot rather than hidden).
An empty Blip list draws only the ring (R5.8). Location is never visual-only: the Mixer places every source in space
and the `listen` and `announce` texts reach the Live_Region (R5.6; whether to add a text summary from `soundRadar` stays
**Open Question 8**).

### `src/player/credits.ts`, `tools/gen-credits.ts`, `src/player/credits.generated.ts` (R13)

```ts
/** The quoted line in NOTICE: "Based on Dead Air (La Hora Muerta) by the Dead Air team" (R13.3). Throws if absent. */
export function creditLine(notice: string): string;
/** The first line of NOTICE, the copyright line (R13.5). */
export function copyrightLine(notice: string): string;
/** Voice rows of THIRD_PARTY.md: rows whose "Voice or model id" cell starts with `<role>-<lang> =`
 *  (host-en, host-es, narrator-en, narrator-es today), each with its Asset and License cells (R13.6). */
export function voiceRows(thirdPartyMd: string): { asset: string; voiceId: string; license: string }[];
```

How the data reaches the static page: `tools/gen-credits.ts` (run with `node`, like the other tools) reads `NOTICE` and
`THIRD_PARTY.md`, calls the three parsers and writes `src/player/credits.generated.ts`:

```ts
// Generated by tools/gen-credits.ts from NOTICE and THIRD_PARTY.md. Do not edit.
export const CREDITS = {
  creditLine: 'Based on Dead Air (La Hora Muerta) by the Dead Air team',
  copyright: 'Dead Air (La Hora Muerta). Copyright (C) 2026 The Dead Air team.',
  license: 'GNU Affero General Public License v3.0 or later',
  repositoryUrl: 'https://github.com/hora-muerta/dead-air',
  voices: [{ asset: '…', voiceId: '…', license: '…' }],
} as const;
```

The file is committed. Vite bundles it into the same-origin script, so the page needs no runtime `fetch` and loads
nothing from another origin (R12.3). A unit test regenerates the content in memory and compares it with the committed
file, so a change to `NOTICE` or `THIRD_PARTY.md` without regeneration fails the suite. `build:replay` will run the
generator before `vite build` (a code task). The Repository_Link URL is a constant in the generator,
`https://github.com/hora-muerta/dead-air`, because `NOTICE` and `package.json` do not hold it. A unit test fails if
the generated `repositoryUrl` differs from that exact value.

DOM: `<section id="credits" role="dialog" aria-modal="true" aria-labelledby="credits-title" hidden>` with
`<h2 id="credits-title" tabindex="-1">`. **Resolved, Open Question 9** (2026-11-17): the Credits_Screen is a dialog and the rest of the page is inert while it is open. Its
content, in order: the Credit_Line in a `<p lang="en">` followed directly by the `<a id="credits-repo" href=…
rel="noopener">` Repository_Link (R13.4, R13.10); the copyright and license lines (R13.5); a `<ul>` of voices as
"asset: license" (R13.6); a close `<button>` (R13.12). Two opener buttons, `#btn-credits-notice` and
`#btn-credits-radio`, are native buttons with the `credits` UI_String (R13.1). Opening: remember the opener, set
`creditsOpen`, `mixer.suspend()` and `mixer.pauseVoice()` (R13.9), show the section, focus the heading in the same
task (R13.2). Closing (button or Escape inside the section): hide it, `mixer.resume()` and `mixer.resumeVoice()`
(R13.11), clear `creditsOpen` so `shouldTick` allows ticks again (R13.13), focus the opener (R13.8). Opening credits
sends no Intent (**provisional, Open Question 11**). No keyboard shortcut is added (**Open Question 10**). The
Repository_Link is a plain link and is the only cross-origin navigation; it loads nothing until it is activated
(R12.8).

### `main.ts` changes (interpreter only)

- `beginGame(world, saved)`: one function used by `start()` and `tune()`. It calls `startState` from `dial.ts`
  (R1.5, R1.7, the same rule as today's code), then sets the knob from `s.intensity`.
- `run(events)`: `routeEvents` then a `switch` over `UiEffect` that calls the Mixer, `announce`, `showOptions`,
  `showEnd`, `flourish`; collects `speak` events into one sentence for `speak()`.
- `announce(text)`: the only writer of `#status` (the Live_Region), through `liveText` and `textContent`. All `live`
  texts of one step are written to `#status` once, joined in order by `joinLive` in `routing.ts`, so none is
  overwritten (R8.3, R8.6).
- Ending screen: `showEnd(next)` puts two native buttons in `#options`: "Tune to `stationLabel(next)`" (R2.11), and
  the existing "Play again" (restart). It removes the save. Focus stays where it is (**provisional, Open Question 13**).
- `renderTexts()`: also sets the skip link text, the Dial labels from `stationLabel`, the credits labels, the
  `aria-valuetext` from `knobText`, `document.documentElement.lang` (R8.8, R14.7). It is called synchronously before any
  `step` that follows a locale switch, so locale updates finish before the next Engine_Event (R14.8).
- Notice_Screen text: `noticeText(world, lang)` returns `world.contentNotice[lang]` when it is not blank, otherwise
  `world.contentNotice.en` (R10.2). The notice shows the Tower's text (the default Station).
- Push-to-talk: the existing `startTalking` / `stopTalking` stay. Additions: `stopTalking` on `blur` of the window and
  on `visibilitychange` to hidden (R9.3); a session that ends with no result, an error or `aborted` sends no Intent
  (R9.12, already true). The recognizer is created only from the player actions of R9.1 and never asks for video
  (R9.7, R9.8).
- Say_Form: empty or whitespace text sends nothing and keeps focus in the field (R1.3); otherwise `resolveUtterance`
  and `apply` with the returned Intent unchanged (R1.2).
- Number keys: while the Option_List is shown, `optionKeyIntent(shownExitIds, n)`; otherwise the current
  `availableExits` lookup (R8.10).

### `index.html` and `style.css` changes

- Remove `aria-live` and `aria-atomic` from `#caption`; `#status` keeps `aria-live="polite"` (R8.2). No element gets
  `role="alert"` or `aria-live="assertive"`.
- The skip link stays the first focusable element; its text comes from UI_Strings; `main.ts` focuses `#surface` on
  activation (R8.7).
- The Dial markup as above; the credits section and its two buttons; the canvas inside `#surface`.
- CSS: the global reduced-motion block; needle positions per `data-station`; a `.flourish` keyframe on `.glow` (one
  rise to `opacity: 1` and back over 800 ms, R7.5) that the reduced-motion block disables; `:focus-visible` keeps the
  `--focus` outline, which `test/player-units.test.ts` already checks against the backgrounds (R8.1, R8.9). Any new
  text colour is a CSS variable so that test can read it.
- No inline `<style>`, no `style=""`, no inline handlers, no external URL (R12.4).

### New UI_Strings keys (both locales, R14.3)

`skip`, `tuning` (loading text), `tuneFailed`, `reask`, `clarify`, `or`, `optionsLive`, `nextStation`, `credits`,
`creditsTitle`, `close`, `creditsVoices`, `creditsLicense`, `creditsRepo`. The existing `tower`, `maze` and `booth`
keys are replaced by `stationLabel(world, lang)`, which reads `world.title` (R2.1).

## Data Models

### Radio_UI session (in `main.ts`, not persisted)

| Field | Type | Notes |
|---|---|---|
| `world` | `World` | the selected Station |
| `s` | `GameState \| undefined` | replaced only by `beginGame`, `restart` or the return of `step` (R1.8) |
| `lang` | `Lang` | current locale; `pickLang(navigator.language)` on load (R14.1) |
| `profile` | `Profile` | from `parseProfile` |
| `loading` | `LoadingModel` | `loading.ts` |
| `marks` | `Mark[]` | last drawn Visualizer marks |
| `liveLast` | `string` | last text written to the Live_Region (for `liveText`) |
| `shownOptions` | `string[]` | exitIds of the visible Option_List (for number keys) |
| `creditsOpen`, `creditsOpener` | `boolean`, `HTMLElement \| null` | R13 |
| `narrating`, `listening`, `voiceDisabled` | as today | |

The design keeps today's `main.ts` line `let lang = pickLang(navigator.language)`. `pickLang` in
`src/intent/matcher.ts` returns `es` when the primary subtag of the browser language is `es` in any letter case, and
`en` for anything else, including an empty or unreadable value (R14.1, story-engine requirement 14.2). The player can
switch on the Notice_Screen (R10.9, R14.6).

### Browser storage

| Key | Store | Content |
|---|---|---|
| `deadair.profile` | `localStorage` | `{"name": string \| null, "city": string \| null}` (each at most 40 characters) |
| `deadair.save.<worldId>` | `localStorage` | `serializeState(s)` (unchanged) |

Nothing else is stored, and nothing goes into cookies, `sessionStorage` or IndexedDB (R11.1).

### Generated credits

`CREDITS` as shown above. Field sources: `creditLine` and `copyright` from `NOTICE`; `license` fixed to the name in
`NOTICE`; `voices` from `THIRD_PARTY.md`; `repositoryUrl` from the generator constant.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Reflection on redundancy: the prework found about 50 testable criteria. Criteria that state the same rule from two sides
were merged: R2.3 and R2.4 (wrap both ways) with R2.11 (next Station); R2.5 to R2.8 into one plan property; R3.1,
R3.7, R3.11 to R3.13 into one static rule; R3.3 to R3.6 and R3.10 into one loading-text rule; R3.14 is split between
the static rule (no input but a trigger or a watched delay plays static) and the segment-marking property; R1.9, R1.10, R13.9 and R13.13 into
one tick gate; R8.4, R8.10 and R8.11 into one option-numbering property; R11.5 and R11.7 to R11.10 into one
field-independence property. Criteria about native element behaviour, markup order, CSS and timing in a real browser are
examples or e2e checks (see Testing Strategy), not properties.

### Property 1: Event routing keeps order and skips unknown events

*For any* list of Engine_Events, with values of unknown `kind` inserted at any positions, `routeEvents` returns the
concatenation, in list order, of the effects of each known event taken alone, and the unknown values add no effect. In
particular a `sync_scene` effect from a `set_scene` or `set_listener` event comes before every effect of the events
that follow it.

**Validates: Requirements 1.4, 1.12, 1.13**

### Property 2: Text events always reach the Live_Region

*For any* `announce`, `reask`, `clarify`, `offer_options` or `show_menu` event and either locale, `routeEvents` returns
exactly one `live` effect for it, with non-empty text in that locale. For `announce` the text equals the Engine's
`text`, and for `clarify` it contains the label of every listed candidate.

**Validates: Requirements 8.3, 4.9, 5.6, 2.10**

### Property 3: Option numbering and number keys agree

*For any* list of 0 to 20 exitIds, the `options` effect has one item per exitId in the same order, item `i` has
number `i + 1` and a label that starts with that number. For every key number `n` from 1 to 9, `optionKeyIntent(shown,
n)` is `{ type: 'go', exitId: shown[n - 1] }` when that item exists and null otherwise. Items numbered 10 and above
exist but no number key maps to them.

**Validates: Requirements 8.4, 8.10, 8.11**

### Property 4: Identical live text is still announced again

*For any* previous Live_Region text `p` and new text `t`, `liveText(p, t)` differs from `p`, and removing trailing
U+00A0 characters from it gives `t` without its own trailing U+00A0 characters.

**Validates: Requirements 8.12**

### Property 5: The tick gate

*For any* combination of the `TickGate` flags, `shouldTick` is true exactly when the radio is shown, no clip is
playing, the Notice_Screen and Credits_Screen are closed, no recognition session is active, a state exists and the game
has not ended.

**Validates: Requirements 1.9, 1.10, 13.9, 13.13**

### Property 6: Dial order and labels

*For any* permutation of the three Stations, and for any title strings (including markup characters), `stationOrder`
returns them in strictly ascending `dial` order, and `stationLabel(st, lang)` contains `st.dial.toFixed(1)` and
`st.title[lang]` character for character.

**Validates: Requirements 2.1, 2.9, 12.6**

### Property 7: Dial wrap-around

*For any* Station list of length `n >= 1` with distinct frequencies, any start Station and any sequence of directions,
`stepStation` with `+1` always moves to the next higher frequency or wraps from the highest to the lowest. A `+1`
followed by a `-1` returns the start Station, and `n` steps of `+1` return the start Station.

**Validates: Requirements 2.3, 2.4, 2.11**

### Property 8: Station switch plan

*For any* current Station, selected Station, clip-playing flag and save flag, `tunePlan` returns `noop` exactly when
the two Stations are equal. Otherwise it returns `switch` with `stopNarrationFirst` equal to the clip-playing flag and
`sendRepeat` equal to the save flag.

**Validates: Requirements 2.5, 2.6, 2.7, 2.8**

### Property 9: Starting state

*For any* world, any valid saved state, any locale and any player name, `startState(world, saved, lang, name)` equals
`saved` except that `lang` is `lang`, `playerName` is `name` and `events` is empty, so `intensity` is kept. With
`saved` null it equals `initialState(world, lang, name)`.

**Validates: Requirements 1.5, 1.7, 2.7, 4.2, 4.5**

### Property 10: Intensity clamping

*For any* number, including NaN, infinities, negatives and fractions, `clampLevel` returns 1, 2 or 3. It returns the
level nearest to the input for finite inputs, 1 for NaN, and is idempotent: `clampLevel(clampLevel(x)) ===
clampLevel(x)`.

**Validates: Requirements 4.1, 4.4**

### Property 11: Intensity Intent only on a real change

*For any* knob value and any state intensity (or no state), `intensityIntent` returns null when there is no state or
when `clampLevel(knob)` equals the state's intensity, and otherwise returns one `set_intensity` Intent whose level is
`clampLevel(knob)`, never above the Intensity_Ceiling.

**Validates: Requirements 4.3, 4.4, 4.10**

### Property 12: Static plays only on the R3.1 triggers, once per Loading_State

*For any* sequence of `LoadingInput` values (triggers of the three reasons, `sentence_start`, `delay500`, `started`,
`missing`, with current and stale ids), every `trigger` emits exactly one `play_static`; a `delay500` emits exactly one
`play_static` when its id is the current watch and no Loading_State is active, and none otherwise; `sentence_start`,
`started` and `missing` never emit `play_static`. So the number of `play_static` effects equals the number of
Loading_States opened. At most one Loading_State is active after every input, and after `started` or `missing` for the
current watch none is active.

**Validates: Requirements 3.1, 3.7, 3.11, 3.12, 3.13, 3.14**

### Property 13: The loading text rule

*For any* sequence of `LoadingInput` values, each Loading_State gets at most one `loading_text` effect. A `station`
Loading_State gets it on its trigger. A `first_start` or `retry` Loading_State gets it only when a `delay500` for the
current watch arrives before that watch's `started` or `missing`. A `sentence` Loading_State gets it together with its
`play_static`. No other input emits `loading_text`.

**Validates: Requirements 3.3, 3.4, 3.5, 3.6, 3.10**

### Property 14: Radar geometry

*For any* list of Blips (including the empty list), `blipMarks` returns one mark per Blip with the same ids and
order. For a Blip with `distance > 0`, the mark's angle `atan2(x, -y)` equals the Blip's `azimuthDeg` modulo 360
(within 1e-6 degrees). Every radius is at most 1. For any
two Blips that differ only in `distance`, the nearer one has a radius no greater than the farther one. For any two that
differ only in `gain`, the higher gain has an alpha no lower than the other.

**Validates: Requirements 5.1, 5.2, 5.3, 5.8**

### Property 15: No Flash from the Visualizer

*For any* sequence of target mark lists and frame intervals from 1 to 100 ms with reduced motion off, between two
consecutive `fadeMarks` outputs no mark's alpha changes by more than `dtMs / FADE_MS`, and every alpha stays in 0 to 1.
With an empty `prev` (a Station change), the output holds only ids from the new target.

**Validates: Requirements 7.4, 5.7, 5.10**

### Property 16: Profile parsing never fails and keeps fields independent

*For any* stored string (random text, valid JSON, JSON with wrong types, fields of any length), `parseProfile`
returns without throwing. A field that is not a string, or is longer than 40 characters, is null. A valid field gives
the same value whatever the other field holds.

**Validates: Requirements 11.5, 11.7, 11.8, 11.9, 11.10**

### Property 17: Profile round trip

*For any* name and city made of letters, digits, spaces, hyphens and apostrophes, trimmed and 1 to 40 characters
long (or null), `parseProfile(serializeProfile(p))` equals `p`. *For any* whitespace-only field text,
`profileField` returns null.

**Validates: Requirements 11.1, 10.8, 11.4**

### Property 18: Bulletin name line

*For any* Profile, `bulletinName` returns null exactly when the name is null. With a name and a city, it contains both
character for character; with a name and no city, it contains the name and no city text.

**Validates: Requirements 6.2, 11.4, 11.7, 11.8, 11.9**

### Property 19: The Profile never leaves the device

*For any* Profile with unique marker values, for every Engine_Event of a scripted play through each Station,
the clip refs that `segmentsFor` produces and that `playSentence` passes to the narration loader contain neither
marker (only the `live:name` segment carries them, and it is never fetched). The live guide request body also holds
neither marker (extends test Property 21).

**Validates: Requirements 11.2, 11.3**

### Property 20: UI_Strings key parity

*For all* key paths in `UI.en` and `UI.es`, including entries of array values, both locales define the same set of
paths, and every value is a non-empty string after trimming.

**Validates: Requirements 14.3**

### Property 21: Game_Text is passed through literally

*For any* string containing markup characters or fragments (`<`, `>`, `&`, `"`, `<script>`, `<img onerror=…>`),
used as a world title, an exit label, an Engine `announce` text or a Profile name, the matching output of
`stationLabel`, `routeEvents` (`live` text and option labels) and `bulletinName` contains the string unchanged. No
function escapes, strips or parses it; safety comes from writing it with `textContent` (Property 22).

**Validates: Requirements 12.6, 12.1**

### Property 22: The source scanner catches forbidden code

*For any* Radio_UI source file (`index.html`, `src/player/**`, `src/adapters/**` browser files, `style.css`) and any
forbidden token (`innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `document.writeln`, `eval(`,
`new Function`, a string first argument to `setTimeout` or `setInterval`, `aria-live="assertive"`, `role="alert"`, a
second `aria-live`, an `http://` or `https://` URL in a `src`, `href` or CSS `url()`/`@import` other than the
Repository_Link, `video: true` or `getUserMedia({ video`) inserted at a random position, the scanner reports that file.
The unmodified tree reports nothing, and holds exactly one `aria-live="polite"`.

**Validates: Requirements 8.2, 12.2, 12.3, 12.4, 12.7, 9.8**

### Property 23: Content notice fallback

*For any* `contentNotice` record whose Spanish text is any string, `noticeText(w, 'es')` is the Spanish text when it
has a non-whitespace character and the English text otherwise, and `noticeText(w, 'en')` is always the English text.

**Validates: Requirements 10.2**

### Property 24: Credits list exactly the recorded voices

*For any* generated `THIRD_PARTY.md`-style table with a random mix of voice rows (id cell `<role>-<lang> = …`) and
other rows, in any order, `voiceRows` returns exactly the voice rows in table order, each with its own Asset and
License cells, and nothing else.

**Validates: Requirements 13.6**

### Property 25: Blank Say_Form text sends nothing

*For any* string made only of whitespace characters (including the empty string), `sayText` returns null. *For any*
string with a non-whitespace character, it returns the trimmed text cut to 120 characters.

**Validates: Requirements 1.3, 1.2**

### Property 26: Focus returns to the Game_Surface

*For any* Intent type and focus holder, `focusSurfaceAfter` is false for `tick`, false when the Option_List, Say_Form,
end screen or Credits_Screen holds focus by the player's own action, and true otherwise. The Intensity_Knob and Dial
exceptions of R8.5 are handled outside this function: the knob's change, and the `repeat` that a Dial selection sends
for a restored save, call `apply` with `moveFocus: false`, so `focusSurfaceAfter` is skipped. When a `show_menu`
Engine_Event has moved focus to the Dial (R2.10), `run(events)` reports it and `apply` skips `focusSurfaceAfter` as
well, so focus stays on the Dial.

**Validates: Requirements 8.5**

### Property 27: Default locale from the browser language

*For any* string `b`, `pickLang(b)` is `'es'` when the part of `b` before the first `-` or `_`, trimmed, equals `es`
in any letter case (for example `es`, `es-MX`, `ES_mx`), and `'en'` for every other string, including the empty string
and random text.

**Validates: Requirements 14.1**

### Property 28: Only the first segment of each Narration_Sentence is watched

*For any* list of segment groups (including empty groups), `markSentenceStarts` returns the concatenation of the groups
in order, and marks `first` exactly on the first item of each non-empty group. So the number of `sentence_start`
inputs a `speak()` call can send equals the number of non-empty groups, and no later segment of a group can start a
Loading_State.

**Validates: Requirements 3.1, 3.14**

## Error Handling

| Failure | Where it is caught | What the player gets | Engine state |
|---|---|---|---|
| A narration clip is missing (`playNarration` returns `missing`) | `playSentence` and `createFailureNotice` | transcript in the Caption_Area, one `audioFailed` announcement, a Retry button; keys, touch, Option_List and Say_Form keep working | unchanged (R3.8, R3.9) |
| Audio has not started (no AudioContext) | Mixer returns `missing` | same as above | unchanged |
| The first segment of a Narration_Sentence has not started after 500 ms | `loading.ts` 500 ms timer | one `tuning` text in the Live_Region (at most one per Loading_State); the Static_Cue starts then only if no Loading_State is active | unchanged (R3.1 (d), R3.4, R3.6) |
| A later segment of the same Narration_Sentence is slow | nowhere (by design) | no static and no loading text; the caption appears when that segment starts | unchanged (R3.14) |
| Selected Station not in `WORLDS`, or `mixer.init` rejects | `tune()` | `tuneFailed` in the Live_Region; previous radio checked again; Dial still operable | previous Station and state kept (R2.13) |
| Saved state corrupt, old or invalid for the world | `loadSave` returns null | new game from `initialState`; knob shows 1 | fresh (R4.2) |
| A world fails `validateWorld` at boot | `boot()` | the existing validation message as `textContent`; nothing plays | none |
| Engine returns an event kind the UI does not know | `routeEvents` | nothing for that event; the rest plays | returned state kept (R1.13) |
| Stored Profile unreadable, not JSON, wrong types, or a field over 40 characters | `parseProfile` | that field is not given; the no-name bulletin when the name is not given | unaffected (R11.5) |
| `localStorage` unavailable or a write throws | `try` around every storage call | the game runs without a stored Profile or save; no other storage is used, nothing is reported over the network | unaffected (R11.6) |
| Speech recognition unsupported or permission denied | `startTalking` | one "voice input is off" text (again on each later press), no `mic_on`, Talk_Button stays not pressed | unchanged (R9.9, R9.10) |
| Recognition ends with no result, an error or a release before a result | recognizer promise | `mic_off` cue and text; no Intent | unchanged (R9.12) |
| Page loses focus or becomes hidden while listening | `blur`, `visibilitychange` | session stops, `mic_off` | unchanged (R9.3) |
| `matchMedia` missing | `main.ts` guard | treated as reduced motion off; CSS media query still applies | unaffected |
| Generated credits out of date | unit test | the suite fails before release | n/a |
| Repository_Link differs from `https://github.com/hora-muerta/dead-air` | unit test | the suite fails before release | n/a |

No failure path sends a network request, writes to `console` with Profile data, or uses `alert`. Error texts are
UI_Strings in both locales and go through the one Live_Region.

## Testing Strategy

### Dual approach

- **Property tests (fast-check, Vitest)** cover the pure modules: `dial.ts`, `intensity.ts`, `loading.ts`,
  `routing.ts`, `profile.ts`, `visualizer.ts`, `credits.ts`, plus `pickLang`, `UI` key parity and the source scanner. They run in
  the existing `environment: 'node'` setup with no new dependency. fast-check 4.10.2 is already a dev dependency.
- **Unit (example) tests** cover specific cases and wiring that does not vary with input: the exact Credit_Line from
  the real `NOTICE`; the committed `credits.generated.ts` equals a fresh generation; the Repository_Link is exactly
  `https://github.com/hora-muerta/dead-air`; `knobText` for each level and locale; markup checks on `index.html` (skip link first
  focusable element, Dial is a `fieldset` of three radio inputs with a `legend`, Needle and canvas `aria-hidden`, privacy
  line before the start buttons, two text fields with `maxlength="40"`, credits heading and close button); CSS checks on
  `style.css` (global reduced-motion block, the `.flourish` keyframe has one rise and one return within 1 s, needle
  positions use `data-station`); the Mixer stops the previous static before a new one (fake AudioContext as in
  `test/player-units.test.ts`); `createFailureNotice` reset on first `onStart` after Retry.
- **Existing tests stay green**: `test/player-units.test.ts` (contrast, keys, gestures, `segmentsFor`,
  `playSentence`), `test/segments.test.ts`, `test/radar.test.ts`, `test/lock.properties.test.ts` (Property 21), and the
  story-graph property tests. New colours are added as CSS variables so the contrast test covers them (R6.4, R8.9).
- **E2E (headless Chrome over CDP, `tools/e2e/play-all.mjs`)** covers what needs a real browser:
  - one `aria-live` element and no `assertive` or `alert` at run time (R8.2);
  - zero CSP violation messages and zero requests to another origin during a play-through of each Station (R12.3,
    R12.4, R12.5);
  - a Profile with marker values never appears in any request URL, header or body, any console message, or
    `document.title` (R11.2);
  - with `Emulation.setEmulatedMedia` set to `prefers-reduced-motion: reduce`, every visible element has computed
    `animation-name: none` or a 0 s duration and a 0 s `transition-duration`, from the Notice_Screen on; switching the
    setting during play keeps the Station, Intensity, locale and focused element (R7.1, R7.3);
  - nothing plays and no Intent is sent before a start button (R10.1); the Dial changes Station while a clip plays and
    while the Option_List is shown (R2.12);
  - markup Game_Text in a test world shows literally and creates no element (R12.6).
- **Manual**: `docs/a11y-manual-test.md` is updated for the single Live_Region (step 3 says the caption is read by the
  live region, which changes under Open Question 1) and gains the credits screen and Dial steps. A screen-reader pass
  (NVDA, TalkBack) and a no-screen play-through remain manual; full WCAG conformance is not claimed.

### Property test configuration

- Each correctness property is implemented by a **single** property-based test with `fc.assert(fc.property(...), {
  numRuns: 100 })` at least. Small finite domains (Property 5, Property 26) enumerate every combination as well.
- Each test carries a tag comment in the form
  `// Feature: haunted-radio-ui, Property 12: One Static_Cue per Loading_State`.
- Generators reuse `test/arbitraries.ts` where they fit (Engine_Events, Intents, levels). New arbitraries: Station
  lists with distinct frequencies, `LoadingInput` sequences with stale ids, Blip lists with azimuth in (-180, 180],
  stored Profile strings (random text, JSON with wrong types, fields of 0 to 60 characters), markdown tables, and
  markup-heavy strings.
- Property 22 runs the scanner once over the clean tree and then, as a property, over copies of real files with a
  generated forbidden token inserted at a generated position.
- Property 19 uses the real story files and `segmentsFor` with a fake narration source that records requested refs,
  in the same style as `makeMixer` in `test/player-units.test.ts`.

### Files

- `test/radio-ui.properties.test.ts`: Properties 1 to 21 and 23 to 28 (Property 27 tests the existing `pickLang` from
  `src/intent/matcher.ts`, which `main.ts` keeps using).
- `test/radio-ui.hygiene.test.ts`: Property 22 and the markup and CSS examples.
- `test/radio-ui.units.test.ts`: credits generation, Mixer static, Retry and knob examples.
- `tools/e2e/play-all.mjs`: extended with the browser checks above.

### Out of scope for this spec's tests

Engine behaviour, story-graph rules, lock rules, audio generation, loudness and the proxy keep their own tests in
`dead-air-story-engine` and `voice-mcp`. If design review finds a gap in the requirements, the requirements should be
updated first and this design aligned after.
