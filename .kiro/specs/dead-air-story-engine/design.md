# Design: Dead Air story engine and radio player (Tower first)

## Overview

La Hora Muerta (Dead Air) is an audio-first, binaural horror game that runs as a static web app. This design covers the engine, the audio pipeline, the player shell, accessibility, hosting and the optional AI guide. Per the scope decision of 12 Nov 2026, only the Tower world is detailed: the player starts on floor 6 and descends to floor 1. The Maze and the Cemetery come later and must be addable as data (`story/maze.json`, `story/cemetery.json`) with no engine change.

Requirements 1 to 10 are read with "Station" meaning "World" and "scene" meaning "node" (see the Scope update in `requirements.md`). Requirements 11 to 16 are the new scope.

### Design principles

- The engine is a pure function `step(state, intent) -> state`. No I/O, no clock, no randomness.
- The world is data. Everything that can go wrong (dead ends, missing audio, unreachable nodes) is checked by a validator and by property tests, not by hand.
- All audio is pre-generated offline. The player path never calls a TTS service.
- Every I/O boundary sits behind an interface: `SpatialMixer` (audio rendering), `IntentRecognizer` (speech), `GuideMapper` (utterance to intent), `TtsEngine` (build step). Defaults are listed below; each can be swapped.
- Replay Mode is the default. It needs static files only, no secrets and no paid calls.

### Research summary that informs the design

Source: `docs/research/01-engines-and-stack.md` (12 Nov 2026). Items below keep the research doc's own verification status.

| Topic | Finding | Status |
|---|---|---|
| Binaural rendering | "8D audio" is a label, not a standard. Real binaural means sources fixed in 3D, filtered with HRTF, listener moves and turns. Looping left-right panning is not acceptable (Req 11.5). | Confirmed in research doc |
| Web Audio `PannerNode` (HRTF) | Native, no dependency, right-handed coordinates ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/PannerNode)). | Confirmed by MDN link in research doc |
| Resonance Audio Web SDK | Ambisonic soundfield and room model. Archived in April 2026 per the HF digest. Rejected. | Per `docs/research/02-huggingface-models-and-libraries.md` (not re-verified here) |
| Omnitone | Only useful for pre-recorded ambisonic beds. Not planned. | Not evaluated further |
| Web Speech API | Has `lang`, `phrases` and `processLocally`. Chromium yes, Firefox no, Safari UNVERIFIED. Many browsers send audio to a cloud service. No language auto-detect. | Safari support UNVERIFIED |
| Whisper in browser | Multilingual and private, but a heavy first download. Whisper-only model size UNVERIFIED. | Stretch goal |
| Offline TTS (build time) | The HF digest ranks Zyphra/ZONOS3-Mini and openbmb/VoxCPM2 (both Apache-2.0) as primary candidates, Qwen3-TTS-VoiceDesign as an alternative, ResembleAI/chatterbox (MIT) as fallback and Kokoro-82M as emergency. Real VRAM, RTF and Spanish accent are not measured yet. Each Piper voice has its own license. | VRAM, RTF and accent UNVERIFIED (day-1 spike) |
| Build-time SFX and ambience | The digest lists OpenMOSS-Team/MOSS-SoundEffect-v2.0 (Apache-2.0), ACE-Step 1.5 (MIT) and Freesound CC0 samples. Stability AI models use a Community License and gated repos. | Gated-repo access and license terms UNVERIFIED |
| Browser speech layers | Web Speech API first, optional Transformers.js with `onnx-community` multilingual Whisper tiny/base, Silero VAD via `@ricky0123/vad-web`. | Download sizes and `phrases` support per browser UNVERIFIED |

Source note: the digest `docs/research/02-huggingface-models-and-libraries.md` (12 Nov 2026) was produced by a separate research pass. Its claims (licenses, sizes, versions, archived status) have not been independently re-verified for this design. Each adopted item must be checked against its primary page before it is recorded in `THIRD_PARTY.md`.
| Local Piper | `/usr/bin/piper` on the dev machine is Arch package `piper 0.8-5`, which is not the TTS. | Confirmed locally |
| Device orientation (head turn on phone) | Behind a permission prompt. iOS behavior UNVERIFIED. | Optional, not in the first cut |

What this means in practice: the design must not depend on any UNVERIFIED item. Where one is involved (Resonance Audio, Kokoro, Safari speech, iOS orientation) there is a default that works without it and a spike to confirm it.

## Architecture

```mermaid
flowchart LR
  subgraph Build["Offline build (Node 20)"]
    T["story/tower.json + cast.json"] --> V["Graph validator"]
    T --> A["Audio pipeline: TtsEngine -> ffmpeg loudnorm -> checks"]
    A --> M["manifest.json + audio/*.opus"]
  end
  subgraph Player["Static web app (Vite, TypeScript strict)"]
    IN["Input layer: IntentRecognizer, Gestures, Keyboard"] --> MAP["Utterance matcher + GuideMapper"]
    MAP --> ENG["Engine: step(state, intent) -> state"]
    ENG --> FX["Effect runner"]
    FX --> MIX["SpatialMixer"]
    FX --> UI["Captions, live region, focus, radio dial"]
    HS["HintScheduler (tick)"] --> ENG
  end
  M --> Player
  subgraph Optional["Optional, capped, off in Replay Mode"]
    PX["Proxy on public VPS"] --> LLM["Live model"]
  end
  MAP -. "only when enabled" .-> PX
```

Layers and what each may do:

- Engine (`src/engine`): pure. Imports only types. This is what the property tests exercise.
- Matcher (`src/intent`): pure. Normalizes text and maps it to an intent for one node and one language.
- Effect runner (`src/player`): reads `state.events` after each step and calls the mixer, the caption area and the announcer. It holds no game rules.
- Adapters (`src/adapters`): `WebAudioSpatialMixer`, `WebSpeechRecognizer`, `TouchKeyboardInput`, `LiveLlmMapper`. All replaceable.
- Build tools (`tools/`): validator, audio pipeline, content check. Run by Node, never shipped to the browser.

### Key decisions and rationale

1. Engine returns state only. The signature stays `(state, intent) -> state`, as the steering file requires. Side effects are described as data in `state.events` (a list rewritten on every step) and run by the effect runner. This keeps determinism testable without mocks.
2. Time enters the engine as an intent. A `tick { dtSec }` intent lets the hint ladder stay pure and testable (Req 15.2, 16.4).
3. Intensity is handled by route filtering, not by separate graphs. Each node has an `intensity` and each exit can have several routes with intensity bands. The validator checks graph integrity for each level 1 to 3 (Req 4.4).
4. The AI guide only picks an intent. It has no write path to the world, the items or the state (Req 15.1).

### Engine adoption decision point (OPEN)

The user is researching ready-made engines in parallel. No third-party engine is chosen here. The interface below is the seam. Until the decision is made, the default is the zero-dependency implementation.

| Decision | Default now | Candidates to evaluate | Evidence needed before adopting |
|---|---|---|---|
| Spatial audio / rooms | `WebAudioSpatialMixer` (PannerNode HRTF + ConvolverNode reverb per world) behind `SpatialMixer`. Decided default. | Resonance Audio Web SDK: REJECTED (archived April 2026). Omnitone: only for pre-recorded ambisonic beds, not planned. Any other engine the user's research finds. | A replacement needs a license and maintenance status confirmed from a primary source; works on current Chrome, Firefox, Safari and a phone; one-day spike where the Tower stairwell sounds at least as clear as the default; passes the same `SpatialMixer` contract tests |
| Speech input | `TouchKeyboardInput` (always) + `WebSpeechRecognizer` | Transformers.js with `onnx-community` multilingual Whisper tiny or base (optional, lazy), `nvidia/parakeet-tdt-0.6b-v3` behind the capped proxy (not needed for the demo) | Download size measured; works on a mid-range phone; stays optional and lazy |
| Offline TTS | `TtsEngine` adapter. Primary candidates: Zyphra/ZONOS3-Mini and openbmb/VoxCPM2 | Qwen3-TTS-VoiceDesign (alternative), ResembleAI/chatterbox (fallback), Kokoro-82M (emergency), Piper voices with a per-voice license | Day-1 spike result (see Offline audio pipeline); license recorded in `THIRD_PARTY.md`; no voice cloning |

Swap rule: any replacement must implement the interface and pass the contract test suite for it (see Testing Strategy). Nothing else in the code base may import the third-party package.

## Components and Interfaces

### Engine core (`src/engine`)

```ts
export type Lang = 'en' | 'es';
export type Level = 1 | 2 | 3;

export type Intent =
  | { type: 'turn'; deltaDeg: 90 | -90 }
  | { type: 'advance' }                       // take the exit in front (swipe up / arrow up)
  | { type: 'go'; exitId: string }            // named exit, from voice ("take the stairs")
  | { type: 'act' }                           // act on what the player faces (double tap / Enter)
  | { type: 'listen' }                        // replay the ambient description of this node
  | { type: 'repeat' }                        // replay narration of this node (Req 2.5)
  | { type: 'menu' }                          // back to the world list (Req 2.5)
  | { type: 'help' }
  | { type: 'set_lang'; lang: Lang }
  | { type: 'set_intensity'; level: Level }
  | { type: 'ambiguous'; candidates: string[] }   // matcher found several matches (Req 2.3)
  | { type: 'none' }                              // matcher found nothing (Req 2.2)
  | { type: 'tick'; dtSec: number };

export interface GameState {
  worldId: string;
  nodeId: string;
  facingDeg: 0 | 90 | 180 | 270;   // world frame; 0 faces -z
  lang: Lang;
  intensity: Level;                // default 1
  visited: string[];               // node ids, in first-visit order
  idleSec: number;                 // seconds since last non-tick intent
  hintsGiven: number;              // index into the node's hint ladder
  unmatchedCount: number;          // consecutive 'none' at this node
  ended: null | { endingId: string; escaped: boolean };
  events: EngineEvent[];           // effects of the LAST step only
}

export type EngineEvent =
  | { kind: 'play_narration'; ref: string }
  | { kind: 'set_scene'; nodeId: string }          // mixer: new listener pose and sources
  | { kind: 'set_listener'; facingDeg: number }
  | { kind: 'play_cue'; cue: 'bump' | 'turn' | 'gesture_ok' | 'gesture_fail' | 'mic_on' | 'mic_off' }
  | { kind: 'reask' }                              // first 'none' (Req 2.2)
  | { kind: 'offer_options'; exitIds: string[] }   // second 'none': numbered options
  | { kind: 'clarify'; candidates: string[] }      // ambiguous (Req 2.3)
  | { kind: 'play_hint'; ref: string }
  | { kind: 'announce'; text: string }             // live region text
  | { kind: 'show_menu' }
  | { kind: 'ending'; endingId: string; escaped: boolean };

export function step(world: World, state: GameState, intent: Intent): GameState;
export function initialState(world: World, lang: Lang): GameState;
```

Rules of `step` (all derived from the requirements):

- `turn`: rotates `facingDeg` by the delta modulo 360. Position does not change. Emits `set_listener` and a `turn` cue. Sources stay fixed in the world (Req 11.2).
- `advance`: finds the exit whose `headingDeg` is within 45 degrees of `facingDeg`. If it exists and has a route for the current intensity, moves to the routed target. If not, emits a `bump` cue and a spoken wall hint, and the node stays.
- `go`: same as `advance` but for a named exit, regardless of facing.
- `act`: takes the exit in front if its `verb` is `open`, `press` or `listen_at`; otherwise behaves as `listen`.
- `none`: increments `unmatchedCount`. Count 1 emits `reask`. Count 2 or more emits `offer_options` (numbered, one per available exit). The node never changes (Req 2.2).
- `ambiguous`: emits `clarify` and does not move (Req 2.3). The engine never chooses among candidates.
- `repeat`, `menu`, `help`, `listen`: available in every state, never blocked, never change `nodeId` (except `menu`, which emits `show_menu`) (Req 2.5).
- `set_intensity`: sets the level. If the current node's `intensity` is above the new level, the player is moved to the node's `calmerNodeId` (required in data when `intensity > 1`). Afterwards `nodes[state.nodeId].intensity <= state.intensity` always holds (Req 4.4).
- `tick`: adds `dtSec` to `idleSec`. When `idleSec` reaches the next threshold of the node's hint ladder, emits `play_hint` and increments `hintsGiven`. Any other intent resets `idleSec` to 0 and, on a node change, resets `hintsGiven` to 0.
- Entering a node with an `ending` sets `ended` and emits `ending`.

### Utterance matcher (`src/intent/matcher.ts`)

```ts
export function normalize(text: string): string;   // lower-case, strip accents, collapse spaces, drop punctuation
export function matchUtterance(node: Node, lang: Lang, text: string): Intent;
export function pickLang(browserLang: string): Lang;   // 'es-MX' -> 'es', anything else -> 'en'
```

`matchUtterance` compares the normalized text to the normalized phrases of the node's allowed intents in the given language, plus the global commands ("repeat", "back", "help", "english", "español"). Exactly one match gives that intent. Zero gives `none`. More than one gives `ambiguous` with the candidate ids. The validator rejects a node where two different intents share a phrase in one language, so ambiguity only comes from partial or noisy speech, never from authored data.

### SpatialMixer (swappable audio engine)

```ts
export interface Vec3 { x: number; y: number; z: number }   // metres, right-handed, y up

export interface SourceSpec {
  id: string;
  soundRef: string;
  position: Vec3;
  loop: boolean;
  gain: number;               // 0..1
  refDistance: number;        // metres
  rolloff: number;
}

export interface Acoustics { reverbRef: string; wetGain: number }   // per world (Req 11.4)

export interface SpatialMixer {
  readonly capabilities: { hrtf: boolean; reverb: boolean };
  init(acoustics: Acoustics): Promise<void>;
  setListener(pos: Vec3, yawDeg: number): void;         // fixed sources must stay fixed (Req 11.2)
  setSources(sources: SourceSpec[]): void;              // replaces the active set with cross-fade
  playNarration(ref: string, lang: Lang): Promise<void>; // centered, non-spatial, resolves when done
  playCue(cue: string): void;
  setMode(mode: 'binaural' | 'stereo'): void;           // headphone fallback (Req 11.3)
  suspend(): void;
  dispose(): void;
}
```

Default implementation `WebAudioSpatialMixer`:

- One `PannerNode` per source with `panningModel = 'HRTF'` and `distanceModel = 'inverse'`, using `refDistance` and `rolloff` from the source.
- One shared `ConvolverNode` per world loaded from `acoustics.reverbRef` (an impulse response file). The Tower uses a long, hard, vertical stairwell impulse response.
- The `AudioListener` position and forward vector are set from `setListener`. Sources keep their world positions. Turning the player changes only the listener.
- In `stereo` mode each `PannerNode` is replaced by a `StereoPannerNode` driven from the same listener-relative vector, so nothing is lost for speaker users.
- Coordinate convention: right-handed, +y up, heading 0 faces -z (the Web Audio default). One floor is 3 m of height.

A pure helper `toListenerSpace(source: Vec3, listener: Vec3, yawDeg: number): Vec3` is used by the stereo fallback, by tests and by any engine that wants listener-relative input. It is the testable core of Req 11.2.

Looping left-right panning is not provided anywhere in the interface (Req 11.5).

### IntentRecognizer (swappable speech input)

```ts
export interface RecognizerHints { lang: Lang; phrases: string[] }   // phrases of the current node

export type RecognizeResult =
  | { ok: true; transcript: string; confidence?: number }
  | { ok: false; reason: 'no-speech' | 'not-allowed' | 'unsupported' | 'network' | 'error' };

export interface IntentRecognizer {
  readonly id: string;
  readonly available: boolean;
  listen(hints: RecognizerHints, signal: AbortSignal): Promise<RecognizeResult>;
}
```

Recognition is layered. The game is fully playable at layer 0.

- Layer 0, `TouchKeyboardInput` (always available): gestures and keys map straight to intents. It needs no microphone (Req 3.3).
- Layer 1, `WebSpeechRecognizer` (first voice layer): sets `lang` to `en-US` or `es-MX`, passes `phrases` (the current node's choice words) for biasing where supported, and sets `processLocally: true` where supported. It never uses free dictation; the transcript always goes through `matchUtterance`. It announces mic start by sound and text (Req 3.4). Because audio may go to a cloud service in some browsers, the first-run notice says so. Support for `phrases` and `processLocally` per browser is UNVERIFIED.
- Layer 2, `WhisperRecognizer` (optional, lazy, not in the first cut): same interface, using Transformers.js with a multilingual (not `.en`) `onnx-community` Whisper tiny or base checkpoint on WebGPU with a WASM fallback. It downloads only when the player opts in ("improve recognition"). Adoption needs the measured download size and a mid-range phone test.
- Voice activity: Silero VAD through `@ricky0123/vad-web` gates layers 1 and 2, with push-to-talk (long press or held Space, see the input table). There is no wake word: it would break the diegesis, and the digest lists the known wake-word options as non-commercial or proprietary.
- Intent mapping: the deterministic keyword and fuzzy matcher (`matchUtterance`) in English and Spanish always runs first. A browser-side LLM for intent mapping is probably not worth its download and is not planned. The live guide stays the optional capped-proxy layer described below.

`RecognizerSupervisor` is a small pure state machine: it counts consecutive failed recognitions (`ok: false`, or `ok: true` followed by `none`). After two in a row it sets `offerTouchChoices = true`, and the shell reads out the numbered choices without leaving the node (Req 14.4). A success resets the count.

### Guide (two layers)

```ts
export interface GuideMapper {
  map(utterance: string, node: Node, lang: Lang, signal: AbortSignal): Promise<Intent>;  // never rejects
}
```

1. Authored layer (always on). `KeywordMapper` is `matchUtterance` plus per-node synonym lists. The `HintScheduler` is the `tick` handling in the engine. Hints are pre-generated audio lines with a text caption, in both languages (Req 15.2, 15.5).
2. Live layer (optional, off in Replay Mode). `LiveLlmMapper` sends the utterance, the language and the list of allowed intent ids (not the whole world) to the proxy. It expects one JSON object `{ "intent": "<id>" | "none" }`. Output goes through `validateGuideOutput(raw, node)`, which returns an allowed intent or `none` for anything else: malformed JSON, unknown id, extra fields, wrong type. A timeout of 2.5 s aborts the call and falls back to `KeywordMapper`, then to authored text (Req 15.3). The mapper has no way to create exits, items or state because its return type is `Intent` and the engine re-checks every intent.

Optional in-character hint text from the model is not in the first cut. All hint audio is authored and pre-generated, which also removes the latency problem.

### Capped proxy (optional)

A small Node 20 HTTP service on the public VPS, not on the internal network:

- One route: `POST /guide` with `{ utterance, lang, allowedIntents }`. Utterance capped at 200 characters.
- Per-IP rate limit and a global daily request cap. When the cap is hit it returns 429 and the client falls back to authored text.
- The model API key lives only in the proxy environment. The client holds no secret (Req 8.2).
- A hard monthly spending limit is set in the model provider's console as well as in the proxy (Req 8.3, 15.4).
- CORS limited to the game's origin. No logging of utterances beyond counters.
- Provider, model and domain are not decided (OPEN).

### Input mapping: touch, keyboard and voice

All three produce the same `Intent` values (Req 13.3). Each gesture result is announced by a short cue and by text in the live region (Req 13.2).

| Action | Touch gesture | Keyboard | Voice (en / es) |
|---|---|---|---|
| Turn left | Swipe left | Left arrow | "turn left" / "gira a la izquierda" |
| Turn right | Swipe right | Right arrow | "turn right" / "gira a la derecha" |
| Move forward | Swipe up | Up arrow | "go forward" / "avanza" |
| Step back (undo move where the exit is reversible) | Swipe down | Down arrow | "go back" / "regresa" |
| Act on what is ahead | Double tap | Enter | "open it" / "ábrela" |
| Speak (hold to talk) | Long press | Space (hold) | n/a |
| Help | Two-finger tap | H or ? | "help" / "ayuda" |
| Repeat narration | Triple tap | R | "repeat" / "repite" |
| Switch language | Three-finger tap | L | "español" / "English" |
| World list (the dial) | Two-finger swipe left | Escape | "menu" / "menú" |
| Numbered option 1 to 9 | n/a | Number keys | "one" / "uno" |

Note: Req 13.1 lists swipe to turn, swipe to move, double tap, long press and two-finger tap for help. Triple tap and two-finger swipe are additions to cover Req 2.5 (repeat, back to list). Req 14.2 says the language can be switched "by voice or gesture", so the language switch gets a three-finger tap (the table cell for it is filled below). To confirm with the user.

### Radio shell and accessibility (`src/player`)

- Radio UI: a tube-radio dial selects a World; static noise is the loading state (Req 4.2); an intensity knob has 3 detents, default 1 (Req 4.3). Canvas 2D and plain DOM only, near-black background (Req 12.3).
- Screen reader and black screen (Req 5.1): the whole game works with the visual layer hidden. The dial, the knob and every control are real elements (`<button>`, `role="slider"` with `aria-valuetext`) reachable by Tab.
- Live region: one `aria-live="polite"` element receives the caption and every announcement (Req 5.3, 4.5). Captions are always on; there is no setting to hide them (Req 12.3).
- Focus: after each node change focus moves to a fixed "game surface" element, so the position is the same every time (Req 5.3).
- Contrast: text at least 4.5:1 against the background. The palette is checked by a unit test that computes the ratio (Req 5.2).
- Reduced motion: when `prefers-reduced-motion: reduce` is set, the dial needle, the vignette and any flicker are static (Req 4.6). Nothing ever flashes.
- Mic: a start and stop sound plus a live region message (Req 3.4).
- First screen: age and content notice, headphone advice and a stereo fallback choice, before the first node (Req 7.1, 11.3). Nothing plays until the player presses a key or taps, which also satisfies browser autoplay rules.
- Conformance: the design targets the checks above. Full WCAG conformance needs manual testing with assistive technologies and expert review, so it is not claimed. The repo will contain `docs/a11y-manual-test.md` with at least one screen reader pass (Req 5.4). Which screen reader is not decided.

## Data Models

### World file (`story/tower.json`)

```ts
export interface World {
  schemaVersion: 1;
  id: 'tower' | 'maze' | 'cemetery';
  title: Record<Lang, string>;
  startNodeId: string;                  // exactly one (Req 1.1)
  acoustics: Acoustics;
  contentNotice: Record<Lang, string>;
  nodes: Record<string, Node>;
}

export interface Node {
  id: string;
  position: Vec3;                       // listener position in the world (Req 12.2)
  intensity: Level;
  calmerNodeId?: string;                // required when intensity > 1
  narration: Record<Lang, Asset>;       // spoken text + audio (Req 1.5, 14.3)
  ambienceRef?: string;                 // optional bed, not narration
  sources: SourceSpec[];                // positioned sounds (Req 11.1)
  exits: Exit[];
  hints: HintStep[];                    // the hint ladder (Req 15.2)
  intents: AllowedIntent[];             // what voice can map to at this node (Req 15.1)
  ending?: { id: string; escaped: boolean };
}

export interface Asset {
  audio: string;                        // path in manifest
  transcript: string;                   // caption text
  durationSec: number;                  // filled by the pipeline, <= 90
}

export interface Exit {
  id: string;
  headingDeg: 0 | 90 | 180 | 270;
  verb: 'walk' | 'descend' | 'ascend' | 'open' | 'press';
  routes: { minIntensity: Level; maxIntensity: Level; target: string }[];   // first match wins
  oneWay?: true;                        // a way back is not required (Req 16.2)
  returnExitId?: string;                // exit at the target that comes back here
  phrases: Record<Lang, string[]>;
}

export interface HintStep { afterIdleSec: number; text: Record<Lang, string>; audio: Record<Lang, string> }

export interface AllowedIntent {
  intent: 'turn' | 'advance' | 'go' | 'act' | 'listen';
  exitId?: string;
  phrases: Record<Lang, string[]>;
}
```

Data rules enforced by the validator (`tools/validate-world.ts`) and described as properties below:

- Exactly one `startNodeId`, and it exists.
- Every exit route target exists. Every non-ending node has at least one exit with a route at each level 1 to 3 that the node itself is reachable at.
- For each level L in 1..3, the subgraph of nodes with `intensity <= L` is checked on its own: reachability from start, no dead ends, an escape ending reachable from every node.
- Every node has narration for both languages, each with audio and transcript. Hint steps have audio and text in both languages.
- Every non-one-way exit has a `returnExitId` at its target whose route leads back (Req 16.2).
- Within a node and a language, no phrase belongs to two different intents.
- Every source has a finite 3D position (Req 11.1).
- `calmerNodeId` exists and has a lower intensity, and is required when `intensity > 1`.

### Tower node list (design level)

Floors are 3 m apart (floor 6 at y = 15 m down to floor 1 at y = 0). Positions are illustrative and are set in the data file. 13 nodes: 10 places and 3 endings. Intensity bands are a first proposal; story text is not part of this design.

| # | Node id | Place | Level | Key sound sources (positioned) | Exits |
|---|---|---|---|---|---|
| 1 | `f6_landing` (start) | Floor 6 landing, stairwell door and apartment 6B | 1 | Dripping pipe to the left, stairwell echo below, a TV murmur behind door 6B | stairs down to `f5_landing` (reversible), door 6B to `f6_door` |
| 2 | `f6_door` | Door of apartment 6B | 1 | Slow breathing behind the door | back to `f6_landing` |
| 3 | `f5_landing` | Floor 5, stairwell and elevator | 1 | Elevator hum ahead, footsteps one floor below | stairs down to `f4_landing` (reversible), stairs up to `f6_landing`, elevator to `f5_elevator` |
| 4 | `f5_elevator` | Elevator on floor 5, "the elevator that lies" | 1 | Chime, a voice that says floor 1 | button 1 leads to `end_elevator` (one-way); back to `f5_landing` |
| 5 | `f4_landing` | Floor 4, footsteps overhead then below | 1 | Footsteps that move between floors, a door ajar to the right | stairs down to `f3_landing` (reversible), stairs up, door 4C: at level 1 to `f4_door_calm`, at level 2 and 3 to `f4_door` |
| 6 | `f4_door_calm` | Calm version of door 4C: someone knocks from inside | 1 | Knocking | back to `f4_landing` |
| 7 | `f4_door` | Door 4C, stronger version | 2 | A voice calling the player's floor number | back to `f4_landing`; open the door to `end_door` (level 3 route only); `calmerNodeId = f4_door_calm` |
| 8 | `f3_landing` | Floor 3, the lights hum and the stairs behind lock | 1 | Light buzz, a locked door slamming above | stairs down to `f2_landing` (one-way, marked) |
| 9 | `f2_landing` | Floor 2, the long dark stretch | 1 | Heavy breathing that follows, distant lobby door | stairs down to `f1_lobby` (one-way) |
| 10 | `f1_lobby` | Floor 1 lobby, front door at the far end | 1 | Street noise through the front door, something behind | front door to `end_escape`; elevator back to `end_elevator`; mailboxes (listen) |
| 11 | `end_escape` | Ending: the player steps outside | 1 | Rain, a car passing | none, `escaped: true` |
| 12 | `end_elevator` | Ending: the elevator never stops | 1 | Chime repeating, fading | none, `escaped: false` |
| 13 | `end_door` | Ending: the player opens 4C | 3 | Door creak, then silence | none, `escaped: false`; `calmerNodeId = end_escape` |

Note on intensity: to stay inside 10 to 14 nodes, only two places have a stronger variant. `f4_door` is level 2 with `calmerNodeId = f4_door_calm`. `end_door` is level 3 with `calmerNodeId = end_escape`; it is reached only through a level 3 route from `f4_door`, so at levels 1 and 2 that route does not exist. Floors 3 and 2 stay level 1 and build tension with sound only. The intensity bands and the node count are a proposal to confirm with the user.

Cycles: `f4_landing` and `f4_door_calm` / `f4_door` form a cycle, as do `f6_landing`/`f6_door` and `f5_landing`/`f5_elevator`. Each has an exit down the stairs, which is the exit path required by Req 1.6. After floor 3 the stairs are one-way, so the path after that point is acyclic.

At least one ending escapes (`end_escape`), as required by Req 12.2. The Tower is playable end to end before work on the Maze or Cemetery starts (Req 12.4).

### Manifest (`public/audio/manifest.json`)

Written by the pipeline, read by the player and by the validator.

```ts
export interface ManifestEntry {
  ref: string;           // 'tower/f6_landing/en'
  file: string;          // 'audio/tower/f6_landing.en.opus'
  durationSec: number;
  integratedLufs: number;
  voiceId: string;       // key in cast.json and THIRD_PARTY.md
  sha256: string;
}
```

### Voice cast (`story/cast.json`)

```ts
export interface CastEntry {
  voiceId: string;
  engine: 'piper' | 'kokoro' | 'other';
  model: string;
  lang: Lang;
  license: string;       // must match THIRD_PARTY.md
  clonesRealPerson: false;   // literal type: cloning is not allowed (Req 6.5)
}
```

### Offline audio pipeline (`tools/build-audio.ts`)

```mermaid
flowchart LR
  W["tower.json transcripts"] --> TTS["TtsEngine.synthesize(text, voice)"]
  C["cast.json"] --> TTS
  TTS --> N["ffmpeg loudnorm -> target -16 LUFS"]
  N --> D{"ffprobe duration <= 90 s?"}
  D -- no --> X["fail build"]
  D -- yes --> L{"ebur128 integrated in -19..-15?"}
  L -- no --> X
  L -- yes --> E["encode opus + write manifest"]
  E --> TP{"every voiceId listed in THIRD_PARTY.md?"}
  TP -- no --> X
```

- `TtsEngine` is an interface (`synthesize(text, voiceId, lang) -> wav`), so any engine below, or a capped cloud voice, can be swapped.

#### TTS candidates and day-1 spike

Candidates come from `docs/research/02-huggingface-models-and-libraries.md` and are not independently re-verified.

| Role | Model | License (per digest) | Note |
|---|---|---|---|
| Primary candidate | Zyphra/ZONOS3-Mini | Apache-2.0 | Built-in voices including Spanish, per-word emotion and pace steering |
| Primary candidate | openbmb/VoxCPM2 | Apache-2.0 | Voice design from a text description, style prefix in text |
| Alternative | Qwen3-TTS-VoiceDesign | Apache-2.0 | Natural-language voice instructions |
| Fallback | ResembleAI/chatterbox | MIT | Mexican Spanish finetunes. Every output carries a PerTh watermark; this must be checked against the audio checks |
| Emergency | Kokoro-82M | Apache-2.0 | No GPU needed; Spanish voices exist but quality is unverified |

Rejected for license or fit: coqui/XTTS-v2 (non-commercial), SWivid/F5-TTS (non-commercial), k2-fsa/OmniVoice (weights non-commercial), microsoft/VibeVoice (no Spanish, research-only terms), facebook/MusicGen (non-commercial, relevant to music beds). Voice cloning of real people is not allowed (Req 6.5); only built-in voices or voices designed from a text description are used.

Day-1 spike (decides the TTS engine): render the same three lines with each primary candidate: an English narrator line, a Spanish (es-MX) narrator line and a scared whisper. For each, record peak VRAM and real-time factor (RTF) on the build GPU, run the same loudness and duration checks as the pipeline (`ebur128`, 90 s), and listen on headphones. Pick one engine, keep Chatterbox as the documented fallback, and record the chosen voices in `THIRD_PARTY.md` and `story/cast.json`. VRAM, RTF and Spanish accent are UNVERIFIED until the spike runs.

#### SFX and ambience (build time)

Positioned sources and beds are also generated or collected offline. Nothing is generated in the browser.

| Use | Source | License (per digest) | Condition |
|---|---|---|---|
| Point SFX (steps, doors, drips) | OpenMOSS-Team/MOSS-SoundEffect-v2.0 | Apache-2.0 | Several variations per event with a fixed seed |
| Long ambience and SFX | Stability AI models (for example stable-audio-open or stable-audio-3 variants) | Stability AI Community License, gated repos | Used only if the license terms are accepted by a human on the Hub and the acceptance is recorded in `THIRD_PARTY.md`; otherwise not used |
| Drones and music beds | ACE-Step 1.5 | MIT | |
| Real samples | Freesound filtered to CC0 | CC0 | Files are cached in the repo; the API is not called at build time |

Rules: every asset (model, sample, impulse response) gets a row in `THIRD_PARTY.md` with source and license before it is used. Ambience loops are cut to 30 to 60 seconds with a crossfade at the loop point so the seam is inaudible. Impulse responses for the per-world `ConvolverNode` need a license check item by item. Gated-repo access and Stability license terms are UNVERIFIED.
- Normalization targets -16 LUFS, the middle of the allowed range. The check after normalization measures with `ebur128` and rejects clips outside -19 to -15 (Req 6.3). Clips longer than 90 seconds fail before encoding (Req 6.2).
- The checks apply to every narration and hint clip. Ambience beds are measured too and reported, but their limits are not set by the requirements; the requirement says "scene audio". Decision for now: the same range is used for beds so the mix stays balanced. To confirm.
- The pipeline refuses a cast entry with `clonesRealPerson` other than false and a voice with no `THIRD_PARTY.md` row (Req 6.4, 6.5).
- A content check (`tools/content-check.ts`) scans transcripts against the steering limits (no graphic gore, sexual content, real people or real tragedies) with a word list plus a manual review checklist. A word list cannot judge context, so the check is a gate for obvious violations and a prompt for human review, not a guarantee (Req 7.2, 7.3).
- Hooks (Req 10.3): one hook runs the graph tests when `story/*.json` is saved; another runs the audio checks when `public/audio/**` or `story/cast.json` changes.

### Replay Mode and hosting

- Replay Mode is the default. The player loads `manifest.json`, the world JSON and audio as static files. The guide uses the authored layer only (Req 8.1, 15.5).
- Static hosting on a small public VPS behind HTTPS (the microphone needs HTTPS). Not the internal network. Provider and domain are not decided (OPEN).
- The live URL needs no login and holds no secrets (Req 8.2). The URL must stay up until 29 Jan 2027 (Req 8.4).
- The proxy is optional. If it is down or its cap is hit, the game keeps working in Replay Mode.
- The nightly Crew app (Req 9) is optional and separate. It is out of scope for this design except for one rule: it must call the same `validate-world`, audio checks and content check before publishing, and keep the previous episode on failure.


## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Randomized testing with fast-check applies to the engine, the validator, the matcher, the guide output validator, the hint ladder, the recognizer supervisor and the clip checks. These are pure functions with large input spaces. It does not apply to the UI, the Web Audio wiring, the proxy or the hosting, which use example, mock and smoke tests (see Testing Strategy).

Reflection on the prework: criteria 1.2, 1.3 and 1.1 share one validator and are grouped into Property 1. Criteria 1.4, 1.6, 12.2, 16.1 and the integrity half of 4.4 all reduce to "an escape ending is reachable from every node at every level", so they are one property (a cycle with no exit would break it). Criteria 1.5, 4.5, 11.1, 14.3 and 16.3 are one completeness property. 15.1 and 16.4 are the same guide property. Engine criteria 2.1 and the engine half of 4.4 are one invariant. Criteria with no meaningful input variation are left to example tests.

### Property 1: Validator agrees with the graph oracle

For any generated world graph (random nodes, exits, start node and endings, with injected defects such as an unreachable node, a dangling exit target, an extra start node or a non-ending node with no exits), `validateWorld` reports a structural error if and only if an independent brute-force oracle finds one of: not exactly one start node, a node unreachable from the start, a route whose target does not exist, or a non-ending node with no route.

**Validates: Requirements 1.1, 1.2, 1.3**

### Property 2: An escape ending is reachable from every node at every intensity level

For any world and for each intensity level L in 1 to 3, every node of the subgraph made of nodes with `intensity <= L` that is reachable from the start can reach an ending with `escaped = true` using only routes valid at L. This also means every cycle has an exit path. The same check holds on the real Tower data, and `validateWorld` agrees with the oracle on generated graphs.

**Validates: Requirements 1.4, 1.6, 4.4, 12.2, 16.1**

### Property 3: Every node is complete in both languages

For any node in a valid world and for each language in `en` and `es`, the node has a narration audio reference, a non-empty transcript, a `durationSec` of at most 90, a caption for each hint step with its audio, and every sound source has a finite 3D position (no NaN, no infinity). The validator flags any node in which one such field is removed or emptied.

**Validates: Requirements 1.5, 4.5, 11.1, 14.3, 16.3**

### Property 4: Reversible exits round trip

For any node and any exit that is not marked `oneWay`, taking the exit with `step` and then taking the exit named by `returnExitId` at the target returns to the original node at the same intensity level. For any one-way exit the validator requires the `oneWay` mark and does not require a way back.

**Validates: Requirements 16.2**

### Property 5: The engine is deterministic and does not mutate its inputs

For any world, any reachable state and any intent, calling `step` twice with deep copies of the same state and intent gives deeply equal results, and the original state and intent are unchanged afterwards.

**Validates: Requirements 2.1, 2.4**

### Property 6: The engine never leaves the allowed graph

For any world and any sequence of intents, including `set_intensity`, every state reached has `nodeId` equal to a node of the world, `nodes[nodeId].intensity <= state.intensity`, and `facingDeg` in {0, 90, 180, 270}. After `set_intensity(L)` the current node has intensity at most L.

**Validates: Requirements 2.1, 4.4**

### Property 7: A non-matching answer re-asks once, then offers numbered options

For any reachable state, applying `none` once emits `reask`, and applying `none` two or more times in a row emits `offer_options` listing the exits available at the current intensity. In both cases `nodeId` is unchanged. Any other intent resets the unmatched count.

**Validates: Requirements 2.2**

### Property 8: Ambiguous answers never pick a choice

For any node and any utterance that matches phrases of two or more different intents, `matchUtterance` returns `ambiguous` with those candidates, and applying that intent leaves `nodeId` unchanged and emits `clarify`.

**Validates: Requirements 2.3**

### Property 9: Repeat and menu are always available

For any reachable state, `repeat` leaves `nodeId` unchanged and emits `play_narration` with the current node's narration in the current language. `menu` emits `show_menu`. Neither is ever blocked by `ended`, by the unmatched count or by the intensity level.

**Validates: Requirements 2.5**

### Property 10: Fixed sources stay fixed when the listener turns

For any source position, listener position and yaw angle, `toListenerSpace` returns a vector whose length equals the distance between source and listener. Rotating the listener by an angle θ rotates the returned vector by −θ around the vertical axis, and rotating by θ and then by −θ returns the original vector. The world positions of the sources are never modified by `setListener`.

**Validates: Requirements 11.2**

### Property 11: Authored phrases map to their intent despite noise

For any node, any language and any authored phrase of an allowed intent, `matchUtterance` returns that intent. The result is unchanged if the phrase is upper-cased, has accents added or removed, has repeated spaces, or has trailing punctuation. Phrases of one language never produce an intent that belongs only to the other language's phrases at that node.

**Validates: Requirements 14.1**

### Property 12: The recognition language follows the browser language

For any language tag string, `pickLang` returns `es` if and only if its primary subtag (case-insensitive) is `es`, and `en` in every other case, including empty and malformed strings.

**Validates: Requirements 14.2**

### Property 13: Two consecutive failures offer touch choices

For any sequence of recognition outcomes (success with a match, success with no match, failure), `RecognizerSupervisor` sets `offerTouchChoices` if and only if the sequence ends with at least two consecutive non-matching outcomes since the last match. The node is not changed by the supervisor.

**Validates: Requirements 14.4**

### Property 14: Guide output is always an allowed intent or none

For any node, any utterance and any raw model output (arbitrary JSON, arbitrary strings, unknown intent ids, extra fields, null, empty), `validateGuideOutput` returns an intent that is in the node's allowed intents or `none`. The guide never returns an exit id that is not in the node.

**Validates: Requirements 15.1, 15.3, 16.4**

### Property 15: The hint ladder fires in order, once, at its thresholds

For any node with a hint ladder and any sequence of `tick` intents with non-negative `dtSec` and no other intent, `hintsGiven` never decreases, never exceeds the ladder length, and equals the number of thresholds that are less than or equal to the accumulated idle time. One `play_hint` event is emitted per threshold crossed. Any non-tick intent resets `idleSec`.

**Validates: Requirements 15.2**

### Property 16: Clip checks accept exactly the allowed range

For any duration and any integrated loudness, `checkClip` accepts the clip if and only if the duration is at most 90 seconds and the loudness is between −19 and −15 LUFS inclusive. The boundary values are included in the generators.

**Validates: Requirements 6.2, 6.3**

### Property 17: World and save-state serialization round trip

For any valid world and any valid game state, parsing the serialized form returns an equal value, and the parser rejects input with a wrong `schemaVersion`.

**Validates: Requirements 1.1, 2.1** (the loader and save format back the whole engine; no separate requirement states this)

## Error Handling

| Situation | Handling |
|---|---|
| World JSON fails validation | Build fails with the node id and rule name. The player refuses to load an unvalidated world. |
| Audio file missing or fails to decode at runtime | Play static noise, show the caption, announce "audio unavailable" in the live region, and continue; the game stays playable from captions. |
| Autoplay blocked or `AudioContext` suspended | Nothing plays until the first key or tap; resume the context on that input. |
| Microphone denied (`not-allowed`) or speech API missing | Switch to touch and keyboard at once, with one spoken and written message. No retry loop. |
| Recognition fails or matches nothing twice | Offer numbered touch or keyboard choices in the same node (Req 14.4). |
| No exit in the faced direction | `bump` cue and a spoken wall hint. State unchanged except `idleSec`. |
| Live guide times out (2.5 s), errors, returns invalid output or gets 429 | Fall back to `KeywordMapper`, then to authored text. The player sees no error. |
| Proxy down or spending cap reached | Replay Mode continues; the live layer disables itself for the session. |
| `ffmpeg` or TTS not installed, or wrong Piper package | Pipeline stops with an explicit message naming the missing tool. |
| Clip over 90 s or outside −19 to −15 LUFS | Pipeline fails for that clip and lists it. No manifest is written. |
| Voice missing from `THIRD_PARTY.md`, or `clonesRealPerson` not false | Pipeline fails (Req 6.4, 6.5). |
| Content check hit | Publishing stops and the finding is listed for human review. |
| Corrupt or old save state | Discard it, start at `startNodeId`, keep the chosen language and intensity if valid. |

## Testing Strategy

### Approach

Both kinds of tests are used. Property tests cover the pure logic across many inputs. Unit, mock and smoke tests cover specific examples, the browser adapters and the infrastructure. Tooling follows the steering file: Vitest and fast-check, TypeScript strict, Node 20. Audio duration is read with `music-metadata`. Loudness and encoding run `ffmpeg` (`loudnorm`, `ebur128`) through `child_process`; `fluent-ffmpeg` is not used because it is archived.

### Property-based tests (fast-check)

- Library: `fast-check`. Nothing is implemented from scratch.
- Each of Properties 1 to 17 is implemented as a single property test, with a minimum of 100 runs (`numRuns: 100`). Graph-generator tests use 200 or more, since defects are rare in random graphs.
- Each test carries a tag comment in this format: `Feature: dead-air-story-engine, Property N: <property text>`.
- Generators: `arbWorld` (random graphs with optional injected defect), `arbValidWorld` (graph built to satisfy the rules), `arbIntentSequence`, `arbUtterance` (including accents, case, spacing), `arbRawModelOutput`, `arbBcp47`, `arbClip`.
- Properties 1 to 4, 6 and 15 also run once against the real `story/tower.json`, so a content edit that breaks the Tower fails the test run. A save-hook runs them (Req 10.3).
- Properties 1, 2 and 6 cover Req 10.2 (property tests for requirements 1 and 4.4).

### Unit, mock and smoke tests

- Gestures, keys and voice commands: table-driven test over the input mapping table; for each action the gesture intent equals the keyboard intent (Req 13.1, 13.3).
- Announcements: mock mixer and live region assert a cue and a text for each gesture result and for mic start and stop (Req 3.4, 13.2).
- `WebAudioSpatialMixer`: mock `AudioContext` asserts `panningModel = 'HRTF'`, one `ConvolverNode` per world with a different impulse response per world, and that no looping pan node exists (Req 11.1, 11.4, 11.5).
- Contrast: compute the ratio for every text and background pair in the palette; at least 4.5 (Req 5.2).
- Reduced motion, age notice before first audio, headphone notice and stereo choice, static noise while loading, knob with 3 detents and default 1: component tests (Req 3.x, 4.x, 7.1, 11.3).
- Guide timeout: a fake mapper that never resolves; the fallback runs after 2.5 s (Req 15.3). Replay Mode: fetch mock records zero calls (Req 15.5).
- Pipeline: run on a two-node fixture with a fake `TtsEngine`; one real `ffmpeg` run as an integration test where `ffmpeg` is installed; fixtures for a missing `THIRD_PARTY.md` row and for `clonesRealPerson: true` (Req 6.1, 6.4, 6.5).
- Content check: a fixture with a banned word fails (Req 7.3).
- Proxy: a fake provider; 429 after the per-IP rate limit and after the daily cap (Req 8.3, 15.4).
- Smoke: bundle contains no key patterns; `.kiro` is not in `.gitignore`; hook files exist; `docs/a11y-manual-test.md` exists (Req 8.2, 10.1, 10.3, 5.4).
- Scripted playthrough of the Tower from `f6_landing` to `end_escape` at each intensity level (Req 12.4).

### Contract tests for swappable engines

The same test suite runs against every implementation of `SpatialMixer`, `IntentRecognizer` and `TtsEngine`. A third-party engine is adopted only after it passes its contract suite (see the engine adoption decision point). The contract suite for `SpatialMixer` checks that sources keep their world positions after `setListener`, that `setSources` replaces the previous set, and that `stereo` mode works without HRTF.

### Manual tests (not automatable)

- Screen reader pass on desktop and phone with the screen black (Req 5.1, 5.4). The result does not claim WCAG conformance.
- Headphone listening test of stairwell direction and floor height cues. Speaker and phone speaker results are noted, since binaural is weak there.
- Spanish and English voice quality, and speech recognition in noise and with accents.
- Content review of the transcripts against the steering limits (Req 7.2).

### Open items and risks

- Spatial engine: Resonance Audio is rejected (archived April 2026, per the digest, not re-verified here). The default `WebAudioSpatialMixer` stays; any other engine must pass the contract suite.
- Research digest: all claims in `docs/research/02-huggingface-models-and-libraries.md` come from a separate research pass and are not independently re-verified. Check each primary page before recording it in `THIRD_PARTY.md`.
- TTS: VRAM, RTF and Spanish accent of ZONOS3-Mini, VoxCPM2 and Qwen3-TTS-VoiceDesign are UNVERIFIED until the day-1 spike. Kokoro Spanish voice quality is UNVERIFIED. Piper voices need a per-voice license check, and the real Piper must be installed (not the Arch `piper 0.8-5` package) if Piper is used.
- Stability AI repos are gated; a human must accept the terms before download. Terms and access are UNVERIFIED.
- Web Speech API `phrases` and `processLocally` support per browser: UNVERIFIED. Safari speech recognition and iOS device orientation: UNVERIFIED. Touch is the guaranteed fallback and orientation is not in the first cut.
- Whisper in the browser: download size and phone performance are UNVERIFIED. Optional and lazy only.
- `@fast-check/vitest` integration package: UNVERIFIED; plain `fast-check` inside Vitest is the default.
- Hosting provider, domain, live model and proxy stack: not decided.
- Tower node count, intensity bands and the added gestures (triple tap, two-finger swipe, three-finger tap): proposals to confirm.
- Headphones give the full effect only; this is said on the first screen.
- Req 10.4 asks that Analyze Requirements findings be recorded before design; that step is not done in this document.

## Addendum (12 Nov 2026, night): stations, locks, voices, security

Sources: `docs/research/03-team-proposal-merge.md`, `docs/story-bible.md`, `docs/spike/decision.md`,
`docs/security/2026-11-12-mirror-review.md`, `docs/front-contract.md`.

### Data model additions
- `World.dial`, `World.narrationStyle` ('radio' | 'behind'), `World.echo`, `World.bulletin` (intro, outro, noName assets), `World.bulletinAtStart`.
- `Node.lock` (`Lock`: id, opensExitId, answers per language, optional `acceptPlayerName`, prompt, solved and wrong assets), `Node.bulletin`.
- `Exit.requiresLock`; `SourceSpec.orbit` (radius, periodSec); `GameState.unlocked`, `GameState.playerName`.
- New intent `answer` (text). New events `bulletin`, `lock_open`; new cues `echo_open`, `echo_wall`, `unlock`, `locked`.

### Engine rules added
- A closed lock blocks its exit and plays the prompt. `answer` checks `containsAnswer` (number words become digits) against the authored answers and, where allowed, the player's name; success records the lock and takes `opensExitId`.
- `resolveUtterance` tries authored phrases first and treats unmatched text as an answer only when a lock waits.
- `help` advances the hint ladder, so asking is never worse than waiting; the last hint of a lock gives the answer.
- In an echo world every turn emits `echo_open` or `echo_wall`.

### Audio
- Buses: ambience (into the room reverb), narration (radio band-pass 300 to 3,400 Hz with static, or an HRTF panner behind the head), cues. At most 8 positioned voices, quietest dropped first.
- Orbiting sources move every animation frame from `sourcePositionAt`; `soundRadar` gives the same positions to the front end.
- Build voices: ZONOS3-Mini through a local token-protected zonos3-server (RTF 0.16 on the RTX 3080 Ti), speaker references designed from text with VoxCPM2; Piper as fallback. 170 clips, about 22 minutes of audio.

### Correctness properties added
- Property 18: an utterance opens a lock if and only if it contains an authored answer (or the allowed player name). Validates: Requirements 17.1, 17.3.
- Property 19: random play never escapes through a locked exit without solving the lock. Validates: Requirements 17.2.
- Property 20: authored phrases keep their intent at a lock node; only unmatched text becomes an answer. Validates: Requirements 17.6.
- Property 21: the live guide request never contains a lock answer or the player's name. Validates: Requirements 17.5, 18.2.
- Property 22: orbiting sources keep their radius and period; fixed sources never move. Validates: Requirements 19.5.

## Addendum (1 Dec 2026): game state attributes for CSS (Requirement 22)

Goal: the front end styles every game state with CSS only. `main.ts` writes three attributes on `document.body`; the
front end reads them and adds no logic. Nothing visual changes: `index.html` and `style.css` are not edited.

### Requirements analysis
Kiro's Analyze Requirements is an IDE action that the agent cannot start, so the agent checked Requirement 22 by hand
against `main.ts`, `loading.ts` and the Mixer before this design. Findings and how the criteria resolve them:
- The Credits_Screen ends push-to-talk when it opens (`openCredits` calls `stopTalking`, haunted-radio-ui R13.9), and
  the session ends later, while the screen is open. "The previous phase comes back" cannot mean `listening` then.
  Criterion 22.9: an event during the Credits_Screen counts as if it had not opened.
- A key press during a sentence stops the clip and starts the next sentence a few milliseconds later. A literal rule
  gives `speaking`, `waiting`, `speaking` on each press, which repeated quickly is a Flash. Criterion 22.5 keeps the phase.
- `loading.ts` keeps a Loading_State active when the clip it watches is stopped before it starts (the Mixer returns
  `played` with no `onStart`), until the next watched clip starts. A phase mirrored from it would stay `loading` while
  the game waits. Criterion 22.3 ends `loading` when its sentence is stopped or its Station switch fails.
- `ending` and `speaking` both hold while the ending's narration plays. Criterion 22.8 and the order in 22.10 give `ending`.

### Module `src/player/phase.ts`
Pure: no DOM, no clock, no timers, no Reduced_Motion input.
- `PHASES`: the seven values. `Phase`: their union.
- `PhaseModel`: six flags, `notice`, `loading`, `speaking`, `listening`, `ended`, `credits`. `initialPhase` has only `notice` set.
- `phaseStep(model, input)`: returns a new frozen model, or the same model when nothing changes. Never mutates.
- `phaseOf(model)`: the first of credits, notice, listening, loading, ending, speaking; `waiting` when none applies.

| Input | Flags | Sent by `main.ts` |
|---|---|---|
| `notice_closed` | notice off | `start()`, when the Notice_Screen is hidden |
| `loading_started` | loading on | `feedLoading`, on a `play_static` or `loading_text` effect |
| `loading_cancelled` | loading off | `tune()`, when `mixer.init` fails for the current selection |
| `clip_started` | loading off, speaking on | `clipStarted`, the `onStart` wrapper of every clip, for the current speech only |
| `clip_missing` | loading off, speaking off | `speak()`, the `onMissing` of the current speech |
| `audio_idle` | loading off, speaking off | `speak()` when the current speech played to its end; `stopSentence()` |
| `listen_started`, `listen_ended` | listening on, off | `startTalking()`, next to `body.classList` add and remove of `listening` |
| `ending` | ended on | `interpret()`, on the `end` effect of the `ending` Engine_Event |
| `game_started` | ended off | `beginGame()` and `restart()` |
| `credits_opened`, `credits_closed` | credits on, off | `openCredits()`, `closeCredits()` |

A speech that a newer one replaces sends no input: `apply()` stops the clip and `run()` starts the next speech, and the
old `speak()` call returns false. So the phase holds until the next `clip_started`, `loading_started` or `clip_missing`
(22.5). Only `speak()` calls for the current `speechToken` send inputs.

### Writing the attributes
- `feedPhase(input)` steps the model and `showPhase()` writes `phaseOf` to `body.dataset.phase`, the only writer.
- `showIntensity()` writes `s.intensity`, or the knob's clamped level before a game state exists. Called at boot, after
  each `step` in `apply()`, in `beginGame()` and in `restart()`.
- `showStation()` writes `world.id` to `.dial[data-station]` and `body[data-station]` together. It replaces the two
  existing writes of the Dial's attribute, in `renderTexts()` and `tuneFailed()`, so the two values always match.
- A value is written only when it changes. Boot writes all three after world validation; before `main.ts` runs, and
  on the validation error page, `body` has none.
- No input depends on `reducedMotion`, and `phase.ts` has no motion input, so the values and their moments are the
  same with Reduced_Motion on or off (22.13).

### Correctness property added
- Property 23: for any input sequence, the phase is exactly one of the seven values, and every phase while the
  Credits_Screen is open is `credits`. For any sequences `a` and `b` with no Credits_Screen input in `b`, the phase after
  `a`, open, `b`, close equals the phase after `a`, `b`; with `b` empty, it is the phase before the Credits_Screen
  opened. Validates: Requirements 22.1, 22.9, 22.10.

### Tests
- `test/phase.test.ts`: examples for each criterion (start, Loading_State, speech, a replaced speech, a missing clip,
  push-to-talk, ending, Credits_Screen from each phase, order), no mutation, Property 23 with fast-check, and a source
  check that `phase.ts` imports nothing and names no DOM, clock or media-query API, and that `main.ts` writes
  `dataset.phase` in one place only.
- `tools/e2e/play-all.mjs`: records every change of the three attributes and of `body.listening` from before the page's
  scripts run. It checks the values in every record, the start order notice, loading, speaking, `waiting` after the
  Tower's wrong-code line, `listening` exactly while `body.listening` is set, `ending` at each Station's end, the
  Credits_Screen on the Tower end screen (credits, then ending again), the Station and Intensity order, and all seven
  phases while Reduced_Motion is on.
