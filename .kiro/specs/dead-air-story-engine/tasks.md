# Implementation Plan: Dead Air story engine and radio player (Tower first)

## Overview

Implementation language: TypeScript (strict), as used in `design.md`. Stack: Vite, Vitest, fast-check, ESLint, Node 20 for build tools. The Tower world (13 nodes) is built end to end first. The engine is data-driven, so the Maze and the Cemetery are later additions as `story/*.json` with no engine change.

Order follows the approved plan: scaffold, TTS spike, engine and property tests, Tower data, audio pipeline, SFX pipeline, mixer, recognizers, gestures and guide, UI, hosting, hooks, final deliverables, optional Crew app. Pure logic comes first so every later adapter has something to plug into. Every adapter sits behind an interface from `design.md`.

Requirements 1 to 10 read "Station" as "World" and "scene" as "node" (see the scope update in `requirements.md`).

## Tasks

- [x] 1. Scaffold the project
  - [x] 1.1 Create the Vite + TypeScript strict + Vitest + fast-check + ESLint project
    - Add `package.json` with exact pinned versions, `tsconfig.json` (`strict: true`), `vite.config.ts`, `vitest.config.ts`, ESLint config
    - Create the folders `src/engine`, `src/intent`, `src/player`, `src/adapters`, `tools`, `story`, `public/audio`, `test`
    - Add npm scripts `dev`, `build`, `test` (`vitest --run`), `lint`, `typecheck`
    - Add one smoke test so `npm test` runs
    - _Requirements: 10.2_
  - [x] 1.2 Add repo hygiene files
    - `.gitignore` that never ignores `.kiro/`, plus a test or script that fails if `.kiro` is ignored
    - `LICENSE` placeholder (final license chosen in task 16.3)
    - `THIRD_PARTY.md` with a table header: asset, source, version, license, voice or model id, date checked, verified by
    - _Requirements: 10.1, 6.4_

- [x] 2. Day-1 TTS spike
  - [x] 2.1 Write the spike script `tools/spike/tts-spike.ts`
    - Render the same three lines with ZONOS3-Mini and with VoxCPM2 on the GPU box: an English narrator line, a Spanish (es-MX) narrator line, a scared whisper
    - Use only built-in voices or voices designed from a text description. No cloning of real people
    - Record peak VRAM and real-time factor (RTF) per engine and line into `docs/spike/tts-results.json`
    - Run the same `ffmpeg ebur128` loudness and duration measurements the pipeline will use
    - Keep adapter stubs for the fallback Chatterbox (check the PerTh watermark against the audio checks) and the emergency Kokoro-82M
    - _Requirements: 6.1, 6.2, 6.3, 6.5_
  - [x] 2.2 Record the decision
    - Read `docs/spike/tts-results.json` and write the chosen engine, the documented fallback (Chatterbox) and the emergency option (Kokoro) into `docs/spike/decision.md`
    - Add one `THIRD_PARTY.md` row per chosen voice (voice, engine, license checked from the primary page)
    - Create `story/cast.json` with the chosen voices and `clonesRealPerson: false`
    - Mark VRAM, RTF and accent as measured, replacing the UNVERIFIED notes
    - _Requirements: 6.4, 6.5_

- [x] 3. Engine core: schema, step, validator, pure helpers and property tests
  - [x] 3.1 Define world schema and types
    - `src/engine/types.ts`: `Lang`, `Level`, `Vec3`, `World`, `Node`, `Asset`, `Exit`, `HintStep`, `AllowedIntent`, `SourceSpec`, `Acoustics`, `Intent`, `GameState`, `EngineEvent`, `ManifestEntry`, `CastEntry` exactly as in `design.md`
    - _Requirements: 1.1, 1.5, 11.1, 12.2, 14.3_
  - [x] 3.2 Implement world and state serialization
    - `src/engine/serialize.ts`: `parseWorld`, `serializeWorld`, `parseState`, `serializeState`
    - Reject a wrong `schemaVersion` and malformed input with a clear error
    - Corrupt or old saved state is discarded by the loader and the game restarts at `startNodeId`
    - _Requirements: 1.1, 2.1_
  - [x] 3.3 Implement the utterance matcher and language picker
    - `src/intent/matcher.ts`: `normalize`, `matchUtterance`, `pickLang`
    - Case, accents, spacing and punctuation are ignored; zero matches give `none`; several give `ambiguous` with candidate ids; global commands included (repeat, back, help, english, español)
    - _Requirements: 2.2, 2.3, 14.1, 14.2_
  - [x] 3.4 Implement the pure engine `step` and `initialState`
    - `src/engine/step.ts`: all intents from `design.md` (`turn`, `advance`, `go`, `act`, `listen`, `repeat`, `menu`, `help`, `set_lang`, `set_intensity`, `ambiguous`, `none`, `tick`)
    - No I/O, no clock, no randomness; effects are described as data in `state.events`
    - `set_intensity` moves the player to `calmerNodeId` when needed; `none` re-asks once then offers numbered options; the hint ladder runs on `tick`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 4.4, 11.2, 15.2_
  - [x] 3.5 Implement the world validator
    - `tools/validate-world.ts` (importable from `src/engine/validate.ts`): one start node, reachability, existing route targets, no dead ends, escape ending reachable from every node at each level 1 to 3, cycles have an exit path, both languages complete, finite source positions, `returnExitId` round trip unless `oneWay`, no phrase shared by two intents in one language, `calmerNodeId` rules
    - Errors name the node id and the rule
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 4.4, 11.1, 12.2, 14.3, 16.1, 16.2, 16.3_
  - [x] 3.6 Implement the clip checker
    - `src/engine/clip-checks.ts`: `checkClip({ durationSec, lufs })` accepts duration <= 90 s and loudness from -19 to -15 LUFS inclusive
    - _Requirements: 6.2, 6.3_
  - [x] 3.7 Implement `RecognizerSupervisor`
    - `src/intent/supervisor.ts`: pure state machine that sets `offerTouchChoices` after two consecutive non-matching outcomes and resets on a match
    - _Requirements: 14.4_
  - [x] 3.8 Implement guide output validation and `KeywordMapper`
    - `src/intent/guide.ts`: `GuideMapper` interface, `validateGuideOutput(raw, node)` returning an allowed intent or `none`, and `KeywordMapper` built on `matchUtterance`
    - _Requirements: 15.1, 15.3, 15.5_
  - [x] 3.9 Implement `toListenerSpace`
    - `src/adapters/spatial-math.ts`: pure helper that converts a world source position to listener space for a given listener position and yaw (right-handed, +y up, heading 0 faces -z)
    - _Requirements: 11.1, 11.2_
  - [x] 3.10 Write shared fast-check generators
    - `test/arbitraries.ts`: `arbWorld` (with optional injected defect), `arbValidWorld`, `arbIntentSequence`, `arbUtterance`, `arbRawModelOutput`, `arbBcp47`, `arbClip` (include boundary values)
    - Add a brute-force graph oracle in `test/oracle.ts`
    - _Requirements: 10.2_
  - [x]* 3.11 Write property test for validator vs oracle
    - **Property 1: Validator agrees with the graph oracle**
    - **Validates: Requirements 1.1, 1.2, 1.3**
  - [x]* 3.12 Write property test for escape reachability
    - **Property 2: An escape ending is reachable from every node at every intensity level**
    - **Validates: Requirements 1.4, 1.6, 4.4, 12.2, 16.1**
  - [x]* 3.13 Write property test for node completeness
    - **Property 3: Every node is complete in both languages**
    - **Validates: Requirements 1.5, 4.5, 11.1, 14.3, 16.3**
  - [x]* 3.14 Write property test for reversible exits
    - **Property 4: Reversible exits round trip**
    - **Validates: Requirements 16.2**
  - [x]* 3.15 Write property test for determinism
    - **Property 5: The engine is deterministic and does not mutate its inputs**
    - **Validates: Requirements 2.1, 2.4**
  - [x]* 3.16 Write property test for staying in the allowed graph
    - **Property 6: The engine never leaves the allowed graph**
    - **Validates: Requirements 2.1, 4.4**
  - [x]* 3.17 Write property test for re-ask then options
    - **Property 7: A non-matching answer re-asks once, then offers numbered options**
    - **Validates: Requirements 2.2**
  - [x]* 3.18 Write property test for ambiguous answers
    - **Property 8: Ambiguous answers never pick a choice**
    - **Validates: Requirements 2.3**
  - [x]* 3.19 Write property test for repeat and menu
    - **Property 9: Repeat and menu are always available**
    - **Validates: Requirements 2.5**
  - [x]* 3.20 Write property test for fixed sources
    - **Property 10: Fixed sources stay fixed when the listener turns**
    - **Validates: Requirements 11.2**
  - [x]* 3.21 Write property test for phrase matching under noise
    - **Property 11: Authored phrases map to their intent despite noise**
    - **Validates: Requirements 14.1**
  - [x]* 3.22 Write property test for language picking
    - **Property 12: The recognition language follows the browser language**
    - **Validates: Requirements 14.2**
  - [x]* 3.23 Write property test for the supervisor
    - **Property 13: Two consecutive failures offer touch choices**
    - **Validates: Requirements 14.4**
  - [x]* 3.24 Write property test for guide output
    - **Property 14: Guide output is always an allowed intent or none**
    - **Validates: Requirements 15.1, 15.3, 16.4**
  - [x]* 3.25 Write property test for the hint ladder
    - **Property 15: The hint ladder fires in order, once, at its thresholds**
    - **Validates: Requirements 15.2**
  - [x]* 3.26 Write property test for clip checks
    - **Property 16: Clip checks accept exactly the allowed range**
    - **Validates: Requirements 6.2, 6.3**
  - [x]* 3.27 Write property test for serialization
    - **Property 17: World and save-state serialization round trip**
    - **Validates: Requirements 1.1, 2.1**

- [x] 4. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 5. Tower world data
  - [x] 5.1 Author `story/tower.json` structure and English text
    - The 13 nodes from `design.md`: `f6_landing` (start), `f6_door`, `f5_landing`, `f5_elevator`, `f4_landing`, `f4_door_calm`, `f4_door`, `f3_landing`, `f2_landing`, `f1_lobby`, `end_escape`, `end_elevator`, `end_door`
    - Positions (floors 3 m apart, floor 6 at y = 15), positioned sources, exits with headings, verbs, routes, `returnExitId`, `oneWay` on the stairs after floor 3, allowed intents with English phrases, English narration transcripts
    - World acoustics entry for the stairwell reverb
    - Content must respect the steering limits (no graphic gore, sexual content, real people or real tragedies)
    - _Requirements: 1.1, 1.5, 7.2, 11.1, 12.1, 12.2, 12.3, 12.4, 14.3_
  - [x] 5.2 Add the Spanish text
    - Spanish narration transcripts, exit phrases, allowed-intent phrases and `contentNotice` for every node (no shared phrase between intents in one language)
    - _Requirements: 14.1, 14.3, 7.1_
  - [x] 5.3 Add the hint ladder and intensity bands
    - Hint steps with `afterIdleSec`, text in both languages and audio refs for every non-ending node
    - Intensity levels: `f4_door` level 2 with `calmerNodeId = f4_door_calm`, `end_door` level 3 with `calmerNodeId = end_escape`, level 3 route only from `f4_door`, other nodes level 1
    - Run `validateWorld` and fix any report
    - _Requirements: 4.3, 4.4, 15.2, 16.1, 16.3_
  - [x]* 5.4 Run the property checks against the real Tower data
    - `test/tower.properties.test.ts`: validator, escape reachability, node completeness, reversible exits, never-leaves-graph and hint ladder run on `story/tower.json`
    - _Requirements: 10.2, 16.1, 16.2, 16.3_
  - [x]* 5.5 Write a scripted Tower playthrough test
    - `test/tower.playthrough.test.ts`: play `f6_landing` to `end_escape` at each intensity level with `step`
    - _Requirements: 12.4, 4.4_

- [ ] 6. Audio pipeline
  - [x] 6.1 Implement the `TtsEngine` interface and the chosen adapter
    - `tools/tts/engine.ts` with `synthesize(text, voiceId, lang) -> wav`
    - Adapter for the engine picked in task 2.2, a Chatterbox fallback adapter and a fake adapter for tests
    - _Requirements: 6.1_
  - [x] 6.2 Implement the ffmpeg wrapper with `child_process`
    - `tools/ffmpeg.ts`: `loudnorm` to -16 LUFS, `ebur128` measurement, `ffprobe` duration, opus encode
    - Stop with an explicit message naming a missing tool; do not use `fluent-ffmpeg`
    - _Requirements: 6.1, 6.3_
  - [x] 6.3 Implement duration and loudness checks
    - `tools/audio-checks.ts`: read duration with `music-metadata`, measure loudness, apply `checkClip`; reject a clip longer than 90 s before encoding and a clip outside -19 to -15 LUFS
    - _Requirements: 6.2, 6.3_
  - [x] 6.4 Implement the `THIRD_PARTY.md` and no-cloning checks
    - `tools/third-party.ts`: parse the table, fail if a `voiceId` has no row, if a license differs from `cast.json`, or if `clonesRealPerson` is anything but `false`
    - Export a helper that other tools use to add rows
    - _Requirements: 6.4, 6.5_
  - [x] 6.5 Implement the build-audio orchestrator
    - `tools/build-audio.ts`: for every narration and hint clip in `story/tower.json` in both languages, synthesize, normalize, check, encode and write `public/audio/manifest.json` (ref, file, durationSec, integratedLufs, voiceId, sha256)
    - No manifest is written if any clip fails; failures are listed
    - Wire into `npm run build:audio`
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 1.5_
  - [x] 6.6 Implement the content check
    - `tools/content-check.ts`: scan transcripts against a steering word list (gore, sexual content, real people, real tragedies); print findings for human review
    - Wire into `npm run check:content`
    - _Requirements: 7.2, 7.3_
  - [ ]* 6.7 Write unit and integration tests for the pipeline
    - Two-node fixture with the fake `TtsEngine`; one real `ffmpeg` run where `ffmpeg` exists; fixtures for a missing `THIRD_PARTY.md` row, `clonesRealPerson: true`, a clip over 90 s, loudness out of range, and a banned word in the content check
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 7.3_

- [ ] 7. SFX and ambience pipeline
  - [ ] 7.1 Implement generators for point SFX and drones
    - `tools/sfx/generate.ts`: MOSS-SoundEffect-v2.0 for point SFX (several variations, fixed seed) and ACE-Step 1.5 for drones and beds
    - Each generated asset adds a `THIRD_PARTY.md` row through the helper from task 6.4
    - _Requirements: 11.1, 6.4_
  - [ ] 7.2 Implement the Freesound CC0 cache
    - `tools/sfx/freesound.ts`: filter to CC0, copy files into the repo under `assets/freesound/`, record id, author and license in `THIRD_PARTY.md`; the API is not called at build time
    - _Requirements: 6.4_
  - [ ] 7.3 Implement the Stability gate
    - `tools/sfx/stability-gate.ts`: refuse to use any Stability AI model unless `docs/terms-accepted.json` records a human acceptance with date and name
    - _Requirements: 6.4_
  - [x] 7.4 Implement the loop cutter
    - `tools/sfx/loop.ts`: cut ambience to 30 to 60 s with a crossfade at the seam using the ffmpeg wrapper; reject lengths outside the range; apply the loudness check
    - _Requirements: 6.3, 11.1_
  - [x] 7.5 Add per-world impulse responses
    - `tools/sfx/ir.ts` and `public/audio/ir/`: a distinct impulse response per world (long, hard stairwell for the Tower), each with a license row in `THIRD_PARTY.md`
    - _Requirements: 11.4, 6.4_
  - [ ]* 7.6 Write tests for the SFX tools
    - Loop length bounds, crossfade output duration, Stability gate refusal without acceptance, Freesound filter keeps only CC0
    - _Requirements: 6.3, 6.4_

- [x] 8. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 9. SpatialMixer
  - [x] 9.1 Implement `WebAudioSpatialMixer`
    - `src/adapters/web-audio-mixer.ts` behind the `SpatialMixer` interface: one HRTF `PannerNode` per source (`distanceModel = 'inverse'`), one shared `ConvolverNode` per world, listener position and forward vector from `setListener`, `setSources` with cross-fade, centered `playNarration`, `playCue`, `suspend`, `dispose`
    - No looping left-right panning anywhere in the interface or code
    - Resume the `AudioContext` on first user input
    - _Requirements: 11.1, 11.2, 11.4, 11.5_
  - [x] 9.2 Add the stereo fallback
    - `setMode('binaural' | 'stereo')`: in stereo mode use `StereoPannerNode` driven by `toListenerSpace`
    - _Requirements: 11.3_
  - [x]* 9.3 Write the `SpatialMixer` contract suite and mock tests
    - `test/contract/spatial-mixer.contract.ts`: sources keep world positions after `setListener`, `setSources` replaces the previous set, stereo mode works without HRTF; run it against `WebAudioSpatialMixer` with a mock `AudioContext`
    - Assert `panningModel = 'HRTF'`, one convolver per world with different impulse responses, and no looping pan node
    - _Requirements: 11.1, 11.2, 11.4, 11.5_

- [ ] 10. IntentRecognizer layers
  - [x] 10.1 Implement the interface and `TouchKeyboardInput`
    - `src/adapters/recognizer.ts` (`IntentRecognizer`, `RecognizerHints`, `RecognizeResult`) and `src/adapters/touch-keyboard.ts`: keys (arrows, Enter, Escape, H, R, L, number keys, Space) produce intents with no microphone
    - _Requirements: 3.2, 3.3, 13.3_
  - [x] 10.2 Implement `WebSpeechRecognizer`
    - Set `lang` to `en-US` or `es-MX`, pass the current node's phrases as hints and `processLocally: true` where supported; detect missing support and report `unsupported`
    - Transcript always goes through `matchUtterance`; announce mic start and stop by sound and text
    - _Requirements: 3.1, 3.4, 14.1, 14.2_
  - [ ] 10.3 Add Silero VAD with push-to-talk
    - `src/adapters/vad.ts` using `@ricky0123/vad-web`, gated by long press or held Space; no wake word
    - _Requirements: 3.1, 3.4_
  - [x] 10.4 Wire the recognizer chain and supervisor
    - `src/player/voice-input.ts`: order touch and keyboard (always) then Web Speech; feed outcomes to `RecognizerSupervisor`; after two failures read out numbered choices without leaving the node
    - _Requirements: 3.3, 14.2, 14.4_
  - [ ] 10.5 Add the optional lazy `WhisperRecognizer` (stretch)
    - `src/adapters/whisper-recognizer.ts` using Transformers.js with multilingual `onnx-community` whisper-tiny or base on WebGPU with a WASM fallback; downloads only after the player opts in
    - Add `docs/coop-coep.md` explaining the COOP/COEP headers needed for threaded WASM and the matching header config for the dev server and hosting
    - _Requirements: 14.1, 14.4_
  - [ ]* 10.6 Write recognizer tests
    - Mocked `SpeechRecognition`: unsupported, `not-allowed`, no-speech, success; mic announcements; supervisor wiring; `IntentRecognizer` contract tests shared by all layers
    - _Requirements: 3.1, 3.3, 3.4, 14.4_

- [x] 11. Touch gestures and guide
  - [x] 11.1 Implement the touch gesture map
    - `src/adapters/gestures.ts`: swipe left or right to turn, swipe up to move, swipe down to step back, double tap to act, long press to speak, two-finger tap for help, triple tap to repeat, three-finger tap to switch language, two-finger swipe left for the world list
    - Each result emits a cue and a live region text; same intents as the keyboard
    - _Requirements: 13.1, 13.2, 13.3_
  - [x] 11.2 Implement `LiveLlmMapper` with timeout fallback
    - `src/adapters/live-llm-mapper.ts`: sends utterance, language and allowed intent ids only; validates output with `validateGuideOutput`; aborts after 2.5 s and falls back to `KeywordMapper`, then authored text; disabled in Replay Mode
    - _Requirements: 15.1, 15.3, 15.5_
  - [x] 11.3 Implement the capped proxy
    - `proxy/server.ts` (Node 20): `POST /guide` with an utterance capped at 200 characters, per-IP rate limit, global daily cap returning 429, CORS limited to the game origin, key only in the environment, counters only (no utterance logs)
    - _Requirements: 15.4, 8.2, 8.3_
  - [x]* 11.4 Write gesture, guide and proxy tests
    - Table-driven gesture vs keyboard equality; fake mapper that never resolves triggers fallback after 2.5 s; fetch mock records zero calls in Replay Mode; proxy 429 after the rate limit and after the daily cap
    - _Requirements: 13.1, 13.3, 15.3, 15.4, 15.5_

- [ ] 12. Dark radio UI
  - [x] 12.1 Build the player shell and effect runner
    - `src/player/main.ts`, `src/player/effects.ts`: load manifest and world, run `step`, read `state.events` and call the mixer, caption area and announcer; focus moves to a fixed game surface element after every node change
    - Audio missing or undecodable: play static, show the caption and announce it
    - _Requirements: 5.3, 12.3, 1.5_
  - [x] 12.2 Build the radio dial, intensity knob and static loading
    - Tube-radio dial that selects a world, knob with three detents (default 1), static noise instead of a spinner; real `<button>` and `role="slider"` with `aria-valuetext`; near-black palette
    - _Requirements: 4.1, 4.2, 4.3, 12.3_
  - [x] 12.3 Add captions, live region, contrast and reduced motion
    - Always-on captions for every spoken line; one `aria-live="polite"` region for captions and announcements; text contrast at least 4.5:1; static dial and vignette under `prefers-reduced-motion`; nothing flashes
    - _Requirements: 4.5, 4.6, 5.1, 5.2, 5.3_
  - [x] 12.4 Add the first screen and language switch
    - Age and content notice, headphones advice with a stereo fallback choice, shown before the first node; nothing plays until a key or tap; language switch by gesture, key or voice
    - _Requirements: 7.1, 11.3, 14.2_
  - [ ]* 12.5 Write UI tests
    - Contrast ratio for every palette pair, reduced motion, notice before first audio, headphone notice and stereo choice, static while loading, knob with three detents defaulting to 1, live region announcements, focus after scene change, mic announcements
    - _Requirements: 3.4, 4.2, 4.3, 4.6, 5.2, 5.3, 7.1, 11.3, 13.2_

- [x] 13. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 14. Replay Mode and hosting
  - [x] 14.1 Build Replay Mode
    - `npm run build:replay`: static bundle with `manifest.json`, world JSON and audio; Replay Mode is the default; live guide off; no secrets in the bundle
    - _Requirements: 8.1, 8.2, 15.5_
  - [x] 14.2 Add static hosting config for the public VPS
    - `deploy/Caddyfile` (or nginx) with HTTPS, cache headers, COOP/COEP headers where needed and a deploy script `deploy/deploy.sh` that uploads only the built static files
    - _Requirements: 8.1, 8.4_
  - [x] 14.3 Add proxy deployment and cap config
    - `proxy/.env.example`, systemd unit and rate-limit and spending-cap settings; document the hard monthly cap to set in the provider console
    - _Requirements: 8.3, 15.4_
  - [x]* 14.4 Write smoke tests
    - Bundle contains no key patterns; `.kiro` is not in `.gitignore`; hook files exist; `docs/a11y-manual-test.md` exists; Replay Mode makes no network calls beyond static files
    - _Requirements: 8.1, 8.2, 10.1, 10.3, 5.4_

- [ ] 15. Kiro hooks
  - [x] 15.1 Add the save hooks
    - `.kiro/hooks/graph-tests-on-save.json`: runs the graph property tests when `story/*.json` is saved
    - `.kiro/hooks/audio-checks-on-save.json`: runs the audio checks when `public/audio/**` or `story/cast.json` changes
    - _Requirements: 10.3_

- [ ] 16. Final deliverables
  - [x] 16.1 Write the manual screen-reader test doc
    - `docs/a11y-manual-test.md`: steps for at least one screen reader on desktop and phone with the screen black, a results table, and a statement that full WCAG conformance is not claimed
    - _Requirements: 5.1, 5.4_
  - [ ] 16.2 Record the Analyze Requirements findings
    - `docs/analyze-requirements.md`: findings of running Analyze Requirements on `requirements.md`, how each was handled
    - _Requirements: 10.4_
  - [ ] 16.3 Write the README and choose the license
    - `README.md` with live URL, how to run, how Kiro was used (specs, steering, hooks), headphones advice; replace the `LICENSE` placeholder with the chosen license
    - _Requirements: 10.1, 8.4_
  - [ ] 16.4 Prepare submission assets
    - `submission/` with the video script and shot list (under 3 minutes), blog post draft and `#KiroweenHackathon26` post draft
    - _Requirements: 10.1_

- [ ] 17. Optional: nightly episode generator (Crew app, separate repository)
  - [ ] 17.1 Scaffold the Crew app in a new repository
    - New repo created during the contest period; reuse `validate-world`, audio checks and content check as a package or git submodule
    - _Requirements: 9.1_
  - [ ] 17.2 Implement the episode generator
    - llama.cpp with Qwen3.5 and a GBNF grammar that forces the world schema; output is parsed with `parseWorld`
    - _Requirements: 9.2_
  - [ ] 17.3 Implement validate-and-publish
    - Nightly job: validate against requirements 1, 6 and 7, publish only if all pass, otherwise keep the previous episode live and report the failure
    - _Requirements: 9.2, 9.3_

- [ ] 18. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 19. Stations, locks and bulletin (team proposal merge)
  - [x] 19.1 Extend the schema and engine with locks, answers, profile name, bulletin, echo and orbits
    - `src/engine/types.ts`, `src/engine/step.ts` (`activeLock`, `solvesLock`, `resolveUtterance`), `src/intent/answer.ts`
    - _Requirements: 17.1, 17.2, 17.3, 17.6, 18.3, 19.3, 19.5_
  - [x] 19.2 Add the Tower keypad lock and the bulletin; author the Mirror Maze and the Booth in English and Spanish
    - `story/tower.json`, `story/maze.json`, `story/booth.json`
    - _Requirements: 17.4, 18.3, 18.4, 19.1, 19.2_
  - [x]* 19.3 Write property tests 18 to 22 and the station play-throughs
    - `test/lock.properties.test.ts`, `test/stations.test.ts`, `test/radar.test.ts`
    - _Requirements: 17.1, 17.2, 17.5, 17.6, 19.5_

- [x] 20. Build-time voices with ZONOS3
  - [x] 20.1 Build zonos3.cpp with CUDA, run the spike against VoxCPM2 and Piper, record the decision
    - `tools/spike/zonos3_spike.py`, `docs/spike/decision.md`
    - _Requirements: 20.1, 20.2_
  - [x] 20.2 Add the `Zonos3Engine` adapter, the synthetic reference voices and the multi-station pipeline
    - `tools/tts/engine.ts`, `story/cast.json`, `story/voices/`, `tools/build-audio.ts`, `src/engine/assets.ts`
    - _Requirements: 20.1, 20.2, 20.4_
  - [x] 20.3 Lock down the local server: loopback, per-session token, model hashes
    - `tools/zonos3/serve.sh`, `tools/zonos3/MODELS.sha256`
    - _Requirements: 20.3_

- [x] 21. Mirror-mode security review and fixes
  - [x] 21.1 Write the review and apply the patches
    - `docs/security/2026-11-12-mirror-review.md`, `proxy/server.ts`, `deploy/Caddyfile`, `vite.config.ts`, `src/player/i18n.ts`
    - _Requirements: 21.1, 21.2, 21.3, 21.4_
  - [x]* 21.2 Write regression tests and the attack corpus
    - `test/security.test.ts`
    - _Requirements: 17.1, 21.1, 21.2, 21.3_

- [ ] 22. Front end by the designer
  - [x] 22.1 Write the front-end contract
    - `docs/front-contract.md`
    - _Requirements: 4.1, 5.1_
  - [ ] 22.2 Replace the placeholder radio, dial and visualizer (designer)
    - Use `soundRadar` for the visualizer; keep the rules of the contract
    - _Requirements: 4.1, 4.2, 4.3, 4.5, 4.6, 5.1, 5.2, 5.3, 12.3_

- [x] 23. Game state attributes for CSS (engine side; no file the front end owns)
  - [x] 23.1 Write the pure phase rule
    - `src/player/phase.ts`: `PHASES`, `PhaseModel`, `PhaseInput`, `initialPhase`, `phaseStep`, `phaseOf` as in the design addendum of 1 Dec 2026
    - _Requirements: 22.1 to 22.10, 22.12, 22.13_
  - [x]* 23.2 Write the unit tests
    - `test/phase.test.ts`: one example per criterion, no mutation, and a source check: `phase.ts` imports nothing and names no DOM, clock or media-query API; `main.ts` writes `dataset.phase` in one place
    - _Requirements: 22.2 to 22.10, 22.12, 22.13_
  - [x]* 23.3 Write the property test
    - **Property 23: exactly one phase, and the Credits_Screen gives back the phase before it**
    - **Validates: Requirements 22.1, 22.9, 22.10**
  - [x] 23.4 Apply the rule in `src/player/main.ts`
    - Send each input from the call site in the design table; write `data-phase`, `data-intensity` and `data-station` on `document.body`; write `.dial[data-station]` and `body[data-station]` from one helper; keep `body.listening`
    - _Requirements: 22.1 to 22.11, 22.13, 22.14_
  - [x]* 23.5 Check the attributes in Chrome
    - `tools/e2e/play-all.mjs`: record every change of the three attributes and `body.listening`, and check them as in the design's test list, with Reduced_Motion on
    - _Requirements: 22.1 to 22.11, 22.13_
  - [x] 23.6 Document the attributes for the front end
    - `docs/front-contract.md`: a section on the three attributes, the seven phases, when each starts and ends, the order, and CSS examples
    - _Requirements: 22.15_
  - [x] 23.7 Checkpoint: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build` and `CHROME=/usr/bin/google-chrome-stable npm run e2e` pass; `git diff` shows no file the front end owns
    - _Requirements: 22.14_

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP
- Each task references specific requirements for traceability
- Each of the 17 correctness properties in `design.md` has its own sub-task (3.11 to 3.27)
- Task 2 needs the GPU box. Tasks 6.5, 7.1 and 10.5 need GPU or network access to download models; those downloads and license acceptances (Stability, Hugging Face gated repos) are done by a human
- Task 16.4 only drafts the files. Recording the video, publishing the blog and posting are manual steps outside the coding agent
- Task 17 is the optional bonus for requirement 9; skip it if time runs out
- Verify every license and size claim from the research digest against the primary page before it goes into `THIRD_PARTY.md`

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "3.1"] },
    { "id": 2, "tasks": ["2.2", "3.2", "3.3", "3.4", "3.5", "3.6", "3.7", "3.9", "3.10", "6.2"] },
    { "id": 3, "tasks": ["3.8", "3.11", "3.12", "3.13", "3.14", "3.15", "3.16", "3.17", "3.18", "3.19", "3.20", "3.21", "3.22", "3.23", "3.25", "3.26", "3.27", "5.1", "6.1", "6.3", "9.1", "10.1"] },
    { "id": 4, "tasks": ["3.24", "5.2", "6.4", "6.6", "9.2", "10.2", "10.3", "10.4", "11.1", "11.2", "11.3"] },
    { "id": 5, "tasks": ["5.3", "7.1", "7.2", "7.3", "7.4", "7.5", "9.3", "10.5", "11.4", "12.1", "14.3"] },
    { "id": 6, "tasks": ["5.4", "5.5", "6.5", "7.6", "10.6", "12.2", "12.3", "12.4"] },
    { "id": 7, "tasks": ["6.7", "12.5", "14.1", "14.2", "15.1"] },
    { "id": 8, "tasks": ["14.4", "16.1", "16.2", "16.3", "17.1"] },
    { "id": 9, "tasks": ["16.4", "17.2"] },
    { "id": 10, "tasks": ["17.3"] }
  ]
}
```
