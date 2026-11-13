# Team proposal merge (12 Nov 2026)

Input: Luis Daniel's proposal "La Hora Muerta, propuesta para Kiroween 2026" (12 pages, 12 Nov 2026; private copy in
`.private/team-inputs/`). This file records what we adopt, what we change and why, so the spec can cite it.
Numbers quoted from that proposal come from third-party blogs and were not measured by us.

## 1. Adopted as-is
| Idea from the proposal | Where it lands |
|---|---|
| Three levels are three stations on the dial (88.3, 94.7, 101.1), 5 to 7 minutes each, about 22 minutes total ("the dead hour" of the station) | Worlds: Tower 88.3, Mirror Maze 94.7, Booth 101.1 |
| Locks that open by listening, not by looking | New engine concept: `Lock` on a node, opened by a spoken or typed answer |
| Rule 1, "the model acts, the engine decides": state, locks and endings belong to our state machine | Already our design (Req 15.1). Now also covered by a lock property test |
| Rule 2, "the model never knows the answer": the live model gets intents only, never lock answers | `allowedIds` never contains answers; property test checks it |
| Rule 3, playable with eyes closed: screen reader and keyboard | Already Req 5. Adds a typed-answer field: "no microphone? type it" |
| A radio filter on the narrator (300 to 3,400 Hz plus static), dropped for the scare so the voice moves behind your head | Mixer: narration style `radio` or `behind` per world |
| One AudioContext, separate buses (ambience, effects, voice), a cap on simultaneous voices | Mixer buses; voice cap |
| The screen is the instrument: radio, dial and a visualizer that shows where each sound is | New sound radar on canvas. Costume Contest judges the interface, so this is not decoration |
| Personalization with the player's name and city, nothing else, and the twist: the missing person in the 3 a.m. bulletin is you | Optional profile, stored only in the browser; bulletin; Booth finale |
| Static covers waiting (it is part of the fiction, not a spinner) | Already Req 4.2 |
| Day-7 cut: if live dialogue is not end to end with acceptable latency by 19 Nov, ship pre-generated branches and voice only chooses | Adopted as the rule for the optional live layer |
| A Kiro Crew app that plays a full run every night and reports breakage | Replaces our "nightly episode" idea as the safer bonus (Req 9) |
| A sceptic agent that tries to break the game by talking, and a hook that runs an attack corpus in English and Spanish | Attack corpus test (`test/attacks.test.ts`) |
| Scripts written by us; Hugging Face has no clean-license horror corpus for plot, and no Mexican legends dataset | Story bible in `docs/story-bible.md` |
| No camera | Agreed: no camera permission anywhere |

## 2. Changed, with reason
| Proposal | Our version | Why |
|---|---|---|
| "No keyboard" | Voice first, keyboard, touch and typing always available | Rule 3 of the same proposal and Req 5 need keyboard and screen reader. Judges may not grant the microphone |
| Grandfather's house at 88.3 (make the clock strike the right hour) | 88.3 stays the Tower (escape from floor 6 to the street), already built and tested | The user chose the building first and it works end to end. The house idea is kept for a later station |
| Ask name, pronouns (he/she/none) and city | Ask name and city only, both optional. The Spanish script uses neutral phrasing, so pronouns are not needed | Less personal data. Neutral Spanish avoids gendered forms without a third field |
| Live voice-to-voice dialogue (OpenAI Realtime first, Gemini Live as plan B) | Optional layer behind the capped proxy, off in Replay Mode; v1 ships pre-generated scenes and intent mapping | Cost until 29 Jan 2027, p95 latency, and the day-7 cut in the proposal itself |
| ElevenLabs for the fixed script | Open-weight TTS rendered at build time (VoxCPM2 measured; Piper interim; ZONOS3 under evaluation) | No per-character cost, no vendor lock-in, license recorded per voice. ElevenLabs stays an option if the team prefers its Spanish |
| VibeVoice-Realtime as a small alternative | Rejected | Our license review: research-only terms, audible AI disclaimer and watermark, weak Spanish (`02-huggingface-models-and-libraries.md`) |
| "8D" as an orbiting panner | Orbit allowed only for a moving creature with a real path; never a looping left-right pan on the narration | Req 11.5. Fixed sources keep the space believable |
| binauralFIR (IRCAM) or Songbird for custom HRTF | Not in v1 | Same conclusion as the proposal; native HRTF passes our tests |

## 3. Engines named in the proposal, and our position
| Engine | Role in the proposal | Our position |
|---|---|---|
| OpenAI Realtime (WebRTC) | Live dialogue | Candidate for the optional live layer. Needs the week-1 latency test (p95, not mean) |
| Gemini Live (WebSocket) | Plan B for live dialogue | Same |
| ElevenLabs | Fixed-script voices | Optional; not needed for v1 |
| Pipecat / LiveKit Agents | Orchestration of mic, STT, LLM, TTS | Only if live dialogue ships; our intent path needs no orchestrator |
| Magpie TTS Multilingual (NVIDIA) | Open weights, Spanish | License not reviewed yet; reported latency is on datacenter GPUs |
| VibeVoice-Realtime | Small streaming TTS | Rejected (see above) |

## 4. Team notes
Representative, team membership and other internal decisions are tracked outside this repository.
