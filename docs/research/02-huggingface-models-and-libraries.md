# Hugging Face models and libraries for Dead Air (12 Nov 2026)

Purpose: give Kiro a verified shortlist of models and libraries, with license and runtime, so specs and tasks can reference exact model ids. Numbers below come from the Hugging Face API (`/api/models`, 12 Nov 2026, sorted by downloads / likes / trending). Items marked UNVERIFIED were not confirmed on a primary page.

Hard rules that drive every choice (see `.kiro/steering/tech.md` and `hackathon-rules.md`):
- Public MIT/Apache repo: every model must allow use in a public project; non-commercial licenses are flagged and avoided.
- No cloning of real people. Prefer built-in voices or text-described voice design.
- All speech is generated at build time (Node/Python on a Linux box with an NVIDIA GPU). The browser only plays files, recognises a few intents and renders binaural audio.
- English and Spanish (Mexican accent preferred).
- Every model and voice goes to `THIRD_PARTY.md` with its license.

## 1. Snapshot of the Hub (what is popular today)

### Text-to-speech (top by downloads, 12 Nov 2026)
| Model | Downloads | Likes | License tag | Langs | Updated |
|---|---|---|---|---|---|
| hexgrad/Kokoro-82M | 12.6M | 7,405 | apache-2.0 | en (+es voices) | 2025-04 |
| k2-fsa/OmniVoice | 3.8M | 1,692 | (no tag) | multilingual, en, es | 2026-07 |
| ResembleAI/chatterbox | 2.4M | 1,911 | mit | en, es | 2026-06 |
| Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice | 1.3M | 2,226 | apache-2.0 | multilingual | 2026-01 |
| Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign | 609k | 481 | apache-2.0 | multilingual | 2026-01 |
| Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice | 734k | 212 | apache-2.0 | en, es | 2026-01 |
| openbmb/VoxCPM2 | 985k | 1,783 | apache-2.0 | multilingual, en, es | 2026-11 |
| onnx-community/Kokoro-82M-v1.0-ONNX | 828k | 290 | apache-2.0 | en | 2025-02 |
| microsoft/VibeVoice-1.5B | 231k | 2,519 | mit | en | 2026-01 |
| Supertone/supertonic-3 | 92k | 1,043 | openrail | multilingual, en, es | 2026-05 |
| fishaudio/drama-3 | 48k | 1,262 | other | en, es | 2026-10 |
| Zyphra/ZONOS3-Mini (trending #1) | 8.5k | 235 | apache-2.0 | multilingual, en, es | 2026-11 |
| Edge0/Audio8-TTS-Realistic-Air (trending) | 18k | 482 | apache-2.0 | multilingual, en, es | 2026-11 |
| inclusionAI/Ming-3.0-tts-0.5B (trending) | 15k | 225 | mit | multilingual, en, es | 2026-10 |
| coqui/XTTS-v2 | 5.5M | 3,961 | other (CPML, non-commercial) | multilingual | 2023-12 |
| SWivid/F5-TTS | 1.3M | 1,230 | cc-by-nc-4.0 | multilingual | 2025-03 |

Spanish-specific fine-tunes on the Hub are tiny (tens of downloads: Orpheus/F5/SpeechT5 Spanish forks). Do not depend on them; use a multilingual model with Spanish built in.

### Speech-to-text and VAD (top by downloads / likes)
| Model | Downloads | Likes | License | Langs | Note |
|---|---|---|---|---|---|
| openai/whisper-large-v3-turbo | 5.0M | 3,525 | mit | en, es | reference quality |
| openai/whisper-base / small | 5.0M / 4.4M | 313 / 648 | apache-2.0 | en, es | browser-size candidates (ONNX via onnx-community) |
| Systran/faster-whisper-small | 5.9M | 95 | mit | en, es | server-side CTranslate2 |
| nvidia/parakeet-tdt-0.6b-v3 | 530k | 1,273 | cc-by-4.0 | en, es (25 EU langs) | fast, ONNX exports exist |
| Qwen/Qwen3-ASR-1.7B | 1.6M | 1,246 | apache-2.0 | multilingual | server-side |
| mistralai/Voxtral-Mini-4B-Realtime-2602 | 1.5M | 1,061 | apache-2.0 | en, es | streaming, server-side |
| Cactus-Compute/whistle (trending) | 94k | 570 | apache-2.0 | en, es | on-device oriented, UNVERIFIED |
| pyannote/segmentation-3.0 (VAD) | 5.0M | 2,667 | mit | — | server VAD |
| snakers4/silero-vad (GitHub; ONNX mirrors istupakov/silero-vad-onnx) | — | — | mit | — | browser VAD via @ricky0123/vad-web |

### Sound effects, ambience, music (text-to-audio)
| Model | Downloads | Likes | License tag | Use |
|---|---|---|---|---|
| stabilityai/stable-audio-open-1.0 | 25k | 1,952 | other (Stability community license) | SFX/ambience up to 47 s |
| stabilityai/stable-audio-open-small | 7k | 348 | other | fast SFX, small GPU |
| stabilityai/stable-audio-3-small-sfx | 66k | 383 | other | newest SFX model (Oct 2026) |
| OpenMOSS-Team/MOSS-SoundEffect-v2.0 | 6k | 158 | apache-2.0 | SFX, permissive |
| ACE-Step/Ace-Step1.5 · acestep-v15-xl-turbo | 98k · 9k | 955 · 235 | mit | music beds |
| google/magenta-realtime-2 | 20k | 266 | cc-by-4.0 | live/looping music |
| facebook/musicgen-* | 2.0M | 531 | cc-by-nc-4.0 | NOT usable (non-commercial) |
| laion/clap-htsat-fused | 8.2M | 178 | apache-2.0 | tag/search generated sounds |

### Audio classification helpers (optional)
- speechbrain/lang-id-voxlingua107-ecapa (apache-2.0): detect whether the player spoke English or Spanish, server-side.
- speechbrain/emotion-recognition-wav2vec2-IEMOCAP (apache-2.0): QA check that a generated line sounds "fear" vs "neutral". Nice-to-have for the LUFS hook.

### Small LLMs trending for intent mapping / nightly episode
| Model | License | Note |
|---|---|---|
| LiquidAI/LFM3-1.7B | other | on-device oriented, es+en; license to verify |
| Qwen3.5 / Qwen3 family (0.6B-27B) | apache-2.0 | safest license, good Spanish |
| prism-ml/Ternary-Bonsai-2-27B-gguf | apache-2.0 | already runs on our local machine (Bonsai) |
| meta-llama/Llama-3.1-8B-Instruct | llama3.1 | requires "Built with Llama" notice |
| manuelgscom/dale-0.8b-GGUF | apache-2.0 | Spanish-first tiny model, UNVERIFIED quality |

## 2. Verdicts (verified on model cards, READMEs and LICENSE files, 12 Nov 2026)

### 2.1 TTS for the cast (build-time, Node/Python on the GPU box)
| Rank | Model | License | ES / EN | Style control | Voice without a reference clip | Size / VRAM | Out | Verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | Zyphra/ZONOS3-Mini | Apache-2.0 | yes (2 ES voices) / yes | per-word emotion and pace steering | 27 built-in voices | 800M total, ~100M active; VRAM not published | 44.1 kHz | **Primary**: best fit for "old radio, whisper, fear"; GGUF and WebGPU runtimes |
| 2 | openbmb/VoxCPM2 | Apache-2.0 | yes (30 langs) / yes | style prefix in text, e.g. "(scared whisper)" | voice design from a text description | 2B, ~8 GB VRAM, RTF ~0.3 on a 4090 | 48 kHz | **Primary alternative**: highest fidelity, design the announcer by description |
| 3 | Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign | Apache-2.0 | yes (10 langs) / yes | natural-language instruction ("whisper, terrified, 1940s announcer") | yes, designed | 1.7B, ~4.5 GB files; VRAM not published | 24 kHz | **Primary alternative**: most flexible prompting; `pip install qwen-tts` |
| 4 | ResembleAI/chatterbox (multilingual) | MIT | yes (es-MX / es-ES finetunes) / yes | `exaggeration`, `cfg_weight` (screams, not fine whispers) | default voice | 500M | 24 kHz | **Fallback**: safest license + Mexican accent; every output carries a PerTh watermark; repo idle since Aug 2026 |
| 5 | hexgrad/Kokoro-82M (+ onnx-community ONNX) | Apache-2.0 | yes (ef_dora, em_alex, em_santa via espeak-ng `es`) / yes (28+ voices) | none | yes | 82M, 92 MB q8 | 24 kHz | **Emergency / English narrator**: zero VRAM, zero legal doubt; `kokoro-js` npm exposes English voices only |
| 6 | inclusionAI/Ming-3.0-tts-0.5B | MIT | yes with a reference clip / yes | explicit emotion, speed, pitch, volume | EN/ZH only | 0.5B | 44.1 kHz | Complement for emotion tags, not the base |
| 7 | Supertone/supertonic-3 | OpenRAIL-M (commercial OK; must disclose AI-generated, no impersonation) | yes / yes | tags `<laugh>` `<breath>` `<sigh>` | presets | ~99M, ONNX | 44.1 kHz | Plan B, light; license has use restrictions |
| 8 | Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice | Apache-2.0 | yes (9 fixed voices, "borrowed" accent) / yes | instruct | fixed voices | 0.6B | 24 kHz | Lighter Qwen; Spanish accent weaker |
| 9 | rhasspy/piper-voices `es_MX-claude-high`, `es_MX-ald-medium` (Unlicense), `es_ES-davefx-medium` (CC0) | MIT engine (archived; successor piper1-gpl is GPL-3.0); license per voice | yes / yes | none | yes | ~63 MB per voice | 22.05 kHz | Build-time only; `en_US-ryan-high` is CC-BY-NC-SA: do not use |

**Rejected**: k2-fsa/OmniVoice (code Apache, weights CC-BY-NC) · coqui/XTTS-v2 (CPML, non-commercial, cloning only) · SWivid/F5-TTS (CC-BY-NC) · microsoft/VibeVoice (no Spanish, "research only", audible AI disclaimer + watermark) · fishaudio/drama-3 (36B MoE, revenue-capped license) · bosonai/higgs-tts-3-4b (non-commercial research license; "Creator Use Grant" does not clearly cover a game) · nari-labs/Dia-1.6B, sesame/csm-1b, neuphonic/neutts-air, maya-research/maya2-native (no Spanish) · Edge0/Audio8 (no style control, unstable identity).

Decision for Kiro: spike day 1 = install ZONOS3-Mini and VoxCPM2, render the same 3 lines (narrator EN, narrator ES-MX, a scared whisper) with each, measure VRAM and RTF, run the LUFS hook, pick one. Keep Chatterbox as the documented fallback. Record voices in `THIRD_PARTY.md`.

### 2.2 Voice input (browser, intents only)
Layered plan (the game is 100 % playable with no microphone):
0. Keyboard + touch + gamepad, always. Also the path for deaf players and noisy rooms.
1. Web Speech API `SpeechRecognition` with `processLocally: true`, `lang` `es-MX`/`en-US`, `phrases` boosted with the scene's choice words. Desktop Chrome/Edge only; Safari/iOS partial, Firefox off by default. Zero download.
2. Transformers.js `@huggingface/transformers` 4.3.2 (Apache-2.0) + `onnx-community/whisper-tiny` (q8 ≈ 41 MB) or `whisper-base` (q8 ≈ 77 MB), multilingual (non-`.en`) checkpoint, WebGPU with WASM fallback. Public demo: `Xenova/whisper-webgpu`. Downloaded lazily as "improve recognition".
3. Optional server: `nvidia/parakeet-tdt-0.6b-v3` (CC-BY-4.0, best Spanish WER of the list) behind our rate-limited proxy. Not needed for the demo.

Gatekeeper on every layer: Silero VAD via `@ricky0123/vad-web` 0.0.31 (model MIT per LICENSE file; the README badge still says CC-BY-NC, cosmetic) with push-to-talk. No wake word: openWakeWord is non-commercial, Porcupine is proprietary, and a wake word breaks the diegesis.
Experimental flag: `Cactus-Compute/whistle` (Apache-2.0, 16.9 MB, en/es) if phone first-load matters. Rejected: Moonshine (English only), sherpa-onnx (no Spanish model proven in browser), Qwen3-ASR / Voxtral (server-size overkill).
Intent mapping: a deterministic keyword + fuzzy matcher in both languages first. A tiny LLM only if the matcher fails: `onnx-community/Qwen3-0.6B-ONNX` q4f16 (~570 MB) in Transformers.js, or WebLLM (`@mlc-ai/web-llm` 0.2.88) `Llama-3.2-1B` (~879 MB VRAM), constrained to an `enum`. Probably not worth the download for the hackathon.

### 2.3 Sound effects, ambience, music (build-time)
| Need | Model / source | License | Notes |
|---|---|---|---|
| Point SFX (steps, doors, chains, drips) | OpenMOSS-Team/MOSS-SoundEffect-v2.0 | Apache-2.0 | 48 kHz, up to 30 s, prompts in English; 5 variations per event, fixed seed |
| Point SFX, alt | stabilityai/stable-audio-3-small-sfx | Stability AI Community License (free under USD 1M revenue, revocable; gated repo, accept terms; pulls Gemma terms via the T5Gemma encoder) | 1.7-2.4 GB VRAM, up to 120 s, 44.1 kHz |
| Long ambiences (wind in the tower, maze hum, cemetery) | stabilityai/stable-audio-3-medium, or stable-audio-open-1.0 / open-small | same Stability license | up to 380 s (3-medium), 5-6.5 GB VRAM; cut into 30-60 s loops with crossfade |
| Music / drones | ACE-Step/acestep-v15-xl-turbo (ACE-Step 1.5) | MIT, outputs explicitly commercial-OK | <4 GB VRAM, 10-600 s |
| Music, alt | google/magenta-realtime-2 | CC-BY-4.0 (credit) | instrumental, live looping |
| Real samples | Freesound API filtered `license:"Creative Commons 0"` | CC0 (API free for non-commercial use: cache the files in the repo, do not call the API at build) | OpenGameArt: download originals, previews are unlicensed |
| Tag / search generated sounds | laion/clap-htsat-fused | Apache-2.0 | optional QA |

Rejected: facebook/musicgen and audiogen (CC-BY-NC) · declare-lab/TangoFlux (non-commercial + academic dataset) · HKUSTAudio/AudioX (NC + watermark) · Sonniss, Zapsplat, BBC RemArc (fine as assets, but forbid AI training; BBC is non-commercial) · EchoThief IRs (no license stated).

### 2.4 Spatial audio
- Base: Web Audio `PannerNode` with `panningModel: "HRTF"` + one `ConvolverNode` per world. No library needed. Wrap in our own `SpatialMixer`.
- Resonance Audio Web SDK is archived (April 2026): skip. Omnitone 2.0 (Apache-2.0) only if we ever ship ambisonic beds. `standardized-audio-context` only if Safari misbehaves. Howler and Tone: overkill, skip.
- Impulse responses: OpenAIR (check per-item license) or render our own from HRTF/BRIR sets.
- HRTF/BRIR datasets if we go custom (stretch): SADIE II (Apache-2.0, includes room BRIRs: good for the stairwell; cite DOI 10.3390/app8112029) · HUTUBS (CC-BY-4.0, 96 subjects) · MIT KEMAR (free with citation) · CIPIC (commercial OK with acknowledgement). Index: SONICOM ecosystem / sofaconventions.org.

### 2.5 LLM jobs
- Intent mapping: see 2.2. If a proxy is used: Groq `gpt-oss-20b` (or OpenRouter free tier) with JSON-schema `response_format`, server-side enum validation, per-IP daily cap + global monthly cap. Data retention terms per provider in the raw report.
- Nightly episode generator (Crew app, offline on the GPU box): llama.cpp + `Qwen3.5-27B` Q4_K_M (Apache-2.0) on 24 GB; `Qwen3.5-9B` / `Qwen3-8B` on 12-16 GB; `prism-ml/Ternary-Bonsai-2-27B-gguf` Q2_0 (7.6 GB, needs llama.cpp >= b11556, disable `xhigh` thinking) on 8-12 GB. Constrain with a GBNF grammar (`scene_graph.gbnf`), fixed seed per episode, two passes EN/ES sharing the same intent ids, validate with the story PBT, one retry with the validator error injected.
- License notes: Gemma 4 ships as plain Apache-2.0 (Gemma 3 is still gated under Gemma terms). LiquidAI LFM license = Apache-like with a USD 10M revenue cap. Llama requires "Built with Llama" attribution and naming rules: avoid. DeepSeek V4.1 Flash does not fit local VRAM.

### 2.6 JS / TS libraries (npm, verified 12 Nov 2026)
| Package | Version | License | Verdict |
|---|---|---|---|
| @huggingface/transformers | 4.3.2 | Apache-2.0 | USE (ASR in browser; TTS English via Kokoro if ever needed) |
| onnxruntime-web | 1.31.1 | MIT | USE (dependency); WebGPU EP `['webgpu','wasm']`; threads need COOP/COEP headers (`crossOriginIsolated`), `env.wasm.proxy` incompatible with WebGPU |
| @ricky0123/vad-web | 0.0.31 | ISC (+ Silero MIT) | USE |
| fast-check · vitest · music-metadata | 4.10.2 · 5.1.0 · 12.5.0 | MIT | USE (PBT, tests, duration) |
| ffmpeg via `child_process` (`loudnorm`, `ebur128`) | system | — | USE; `fluent-ffmpeg` is archived: skip |
| kokoro-js | 1.2.1 | Apache-2.0 | MAYBE (English only in the npm voice list) |
| @mlc-ai/web-llm · @wllama/wllama | 0.2.88 · 3.13.0 | Apache-2.0 · MIT | MAYBE (only if the keyword matcher is not enough) |
| sherpa-onnx | 2.0.1 | Apache-2.0 | MAYBE (plan B for ASR) |
| omnitone · standardized-audio-context | 2.0.0 · 25.3.77 | Apache-2.0 · MIT | MAYBE (niche) |
| @mintplex-labs/piper-tts-web · @diffusionstudio/vits-web · resonance-audio · binauralfir · howler · tone · fluent-ffmpeg | — | — | SKIP (stale, archived or overkill) |

Reference demos (building blocks, not games): `webml-community/kokoro-webgpu`, `webml-community/conversational-webgpu`, `Xenova/whisper-web` on Hugging Face Spaces.

## 3. Open points (UNVERIFIED, resolve in the spike)
- Real VRAM and RTF of ZONOS3-Mini, VoxCPM2 and Qwen3-TTS-VoiceDesign on the build GPU; perceived accent of the Spanish voices (Kokoro's 3 are "ungraded").
- Stability AI repos are gated: a human must accept the terms on the Hub before `huggingface-cli download` works.
- Web Speech API `phrases` support per browser; Edge row on caniuse looked wrong.
- Per-voice licenses of Piper voices not listed above.
- Groq / OpenRouter / NVIDIA NIM free-tier quotas and retention (NIM pricing page returned 404).
- `@fast-check/vitest` integration package.

## 4. Sources
Hugging Face API listing frozen in `.private/research-raw/hf-api-listing-2026-11-12.txt` (not in the public repo). Six agent reports with a URL per claim (TTS, STT, audio assets, LLM, JS libs, licenses) in `.private/research-raw/`. Spanish-language raw reports; this file is the English digest to cite from specs.
