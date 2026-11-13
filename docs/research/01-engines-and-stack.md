# Engines and stack research (12 Nov 2026)

Goal: an audio-first 3D horror game in the browser. Immersive binaural sound, voice in English and Spanish, touch, three dark worlds, an AI guide.
Items marked UNVERIFIED were not confirmed against a primary source and must be checked before we depend on them.
Superseded in part (same day): Resonance Audio is archived (see `02-huggingface-models-and-libraries.md`); the voice engine is
ZONOS3-Mini, measured locally (`../spike/decision.md`); the world plan is three stations (`03-team-proposal-merge.md`).

## 1. "8D audio" is binaural 3D audio
"8D" is a popular label, not a standard. What we want is binaural rendering: sources placed in 3D around the listener and filtered with HRTFs, so the player hears direction and distance on headphones. It does not work well on speakers. The game must say "use headphones" at start and offer a plain stereo fallback.
Do not fake it with a looping left-right pan. Sources stay fixed in the world and the listener moves and turns.

## 2. Spatial audio options
| Option | What it gives | Notes |
|---|---|---|
| Web Audio `PannerNode` with `panningModel: "HRTF"` | Native binaural per source, distance models, cones | Zero dependencies, runs everywhere Web Audio runs. Per [MDN](https://developer.mozilla.org/en-US/docs/Web/API/PannerNode) it uses a right-handed coordinate system. Recommended base. |
| [Resonance Audio Web SDK](https://developers.google.com/resonance-audio/develop/web/getting-started) | Ambisonic soundfield, rooms (size, wall materials), reverb | Good for "inside a building" vs "open cemetery" acoustics. HRTF applied once to the whole field, so cheaper with many sources. Project is old and may be unmaintained; license UNVERIFIED (fetch of the repo failed). |
| [Omnitone](https://github.com/GoogleChrome/omnitone) | Ambisonic decoding and binaural rendering | Only needed for pre-recorded ambisonic beds. Probably skip. |
| Engine audio (Three.js `PositionalAudio`, Babylon.js, Howler spatial) | Same Web Audio underneath | Useful only if we render a scene. Not needed for a dark audio game. |

Decision proposal: plain Web Audio (PannerNode HRTF + ConvolverNode reverb per world), wrapped in our own small `SpatialMixer` module. Evaluate Resonance Audio in a 1-day spike only if room acoustics sound weak.

## 3. Voice input (English and Spanish)
- Web Speech API `SpeechRecognition` ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition)): has `lang`, `phrases` (contextual biasing) and `processLocally`. Browser support is uneven (Chromium-based yes; Firefox no; Safari UNVERIFIED) and many browsers send audio to a cloud service. It does not auto-detect language: set `lang` to `en-US` or `es-MX`.
- Whisper in the browser (Transformers.js on WebGPU, or whisper.cpp in WASM): multilingual with language detection, private, but a heavy first download and weaker on phones. One source describes a browser voice-agent stack with a ~400 MB first load ([LogRocket](https://blog.logrocket.com/voice-ai-agent-browser/)). Model size for Whisper alone UNVERIFIED.
- Server-side STT behind our own endpoint (Whisper on a GPU box, or a hosted API with a spending cap): most reliable, costs money, needs rate limits.

Design: do not do free dictation. The game only needs to recognise a small set of intents per scene (choices, "repeat", "back", "help", "english/español"). So: Web Speech API first (hinted with the scene's choice phrases), keyword matching in both languages, then touch as a guaranteed fallback. Whisper-in-browser is a stretch goal.
Language: start in the browser language, switch by saying "español"/"English" or by a two-finger tap.

## 4. Voices (TTS) and cast
- Generate all scene audio offline at build time (no live TTS in the player path, so no latency).
- Candidates: Kokoro-82M (runs in browser or Node; see [HeadTTS](https://github.com/met4citizen/HeadTTS) and [kokoro.js](https://github.com/hexgrad/kokoro/blob/main/kokoro.js/README.md)) and Piper voices (engine is MIT per the [piper-tts-web README](https://github.com/Mintplex-Labs/piper-tts-web); each voice model has its own license, check one by one). Kokoro license and Spanish voice quality UNVERIFIED.
- Local note: `/usr/bin/piper` on this machine is Arch package `piper 0.8-5`, which is not the TTS (its help has no model or voice options). Install the real Piper TTS or Kokoro.
- Rule: no cloning of real people. Log every voice and license in `THIRD_PARTY.md`.

## 5. The AI guide
Two layers, so the game never breaks:
1. Authored layer (always on): the world is a graph of rooms/nodes with 3D positions. Each node has pre-generated narration and spatial cues ("the stairwell door is to your left, a drip sounds ahead"). Replay Mode uses only this.
2. Live layer (optional, capped): an LLM receives the player's utterance plus the current node's allowed intents and returns one intent id plus an optional short in-character hint. It can never invent exits or state. Output is validated against the graph. If it times out, the authored fallback speaks.
Latency: hints should be pre-written per node and per stuck-time. The LLM only maps messy speech to an intent. Hint audio comes from pre-generated lines.

## 6. Three worlds (all dark, minimal graphics)
- The Tower: start on floor 5 or 6, descend to floor 1. Stairwell echo, elevator that lies, doors, footsteps on other floors. Strong vertical audio cues.
- The Maze: hedge or concrete maze. Walls change reverb; a thing circles you. Direction-heavy.
- The Cemetery: open space, wind, distant bell, whispers by the graves. Distance cues, long reverb.
Visuals: near-black canvas with faint, optional light (a flashlight cone, a breathing vignette) and always-on captions. Rendering budget is tiny: Canvas 2D is enough; no 3D engine needed.

## 7. Controls
- Voice: intents ("left", "open the door", "listen", "help").
- Touch: screen split in zones; swipe left/right to turn, swipe up to move forward, double tap to act, long press to speak, two-finger tap for help. All announced by sound and text.
- Keyboard: arrows and Enter for desktop and screen readers.
- Optional: device orientation to turn your head (phone), behind a permission prompt. UNVERIFIED on iOS.

## 8. Hosting
- Mic access needs HTTPS. Static files plus one tiny API proxy for the LLM (with spending cap and rate limit).
- Recommendation: a small public VPS, not the internal servers. Judges need it live until 29 Jan 2027, and nothing from the internal network may be exposed. Replay Mode keeps working even if the proxy is down or the cap is hit.
- Not decided: which provider, domain.

## 9. Risks
- Headphones only for the full effect; test on phone speakers and say so.
- Voice accuracy in noisy rooms and accents: touch fallback is mandatory.
- Scope: three worlds is the ceiling. Build the Tower first, ship it end to end, then clone the engine to Maze and Cemetery.
- Content: horror by suggestion, intensity knob, age notice.
- Originality: the story engine, worlds, and Kiro workflow must be ours; list every library.
