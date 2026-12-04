# La Hora Muerta · Dead Air

Horror radio you play with your voice. From 3:00 to 3:22 a.m. a station nobody owns goes on the air, reads a bulletin
about a missing listener, and pulls you into three places, one per frequency: your own building (88.3), a closed
fair's mirror maze (94.7) and the station's booth (101.1). Every sound has a place around you. You answer the host out
loud, or with keys, touch or typing, and open each place's lock by listening. The name in the bulletin is yours.

Built to be played with the screen off. The team has played it end to end with the screen off; playtests with blind and low-vision players are the next step.

Kiroween 2026 entry, Costume Contest category. **Use headphones.**

## Play
- Live: https://hora-muerta.github.io/dead-air/ (Replay Mode, no login)
- Local: `npm ci && npm run dev`, then open the printed URL in Chrome or Edge.

| Action | Voice (en / es) | Keyboard | Touch |
|---|---|---|---|
| Walk / take the stairs down | "go down" / "baja" | Up | Swipe up |
| Turn | "turn left" / "gira a la izquierda" | Left, Right | Swipe left or right |
| Step back | "go back" / "regresa" | Down | Swipe down |
| Act on what is ahead | "open the door" / "abre la puerta" | Enter | Double tap |
| Help, repeat, language | "help", "repeat", "español" | H, R, L | Two-finger tap, triple tap, three-finger tap |
| Talk | (hold) | Hold Space | Long press |

## How it works
- **Three stations as data.** `story/tower.json`, `story/maze.json`, `story/booth.json`. The Tower is a graph of 13 nodes with 3D positions, exits, positioned sounds,
  narration and hints in English and Spanish. A validator rejects any world with a dead end, an unreachable
  node, a missing translation or a way out that is not reachable at some intensity level.
- **Pure engine.** `step(world, state, intent) -> state` has no I/O, no clock and no randomness. Effects come back as
  data and the player turns them into sound and captions.
- **Binaural sound.** Every source is a Web Audio `PannerNode` with HRTF at a fixed position in the world, plus one
  reverb per world. Turning moves only the listener. A stereo mode serves speakers.
- **Procedural sound bank.** Every ambience, effect, cue and the stairwell reverb is synthesized in code. No samples.
- **Voice in, intents out.** Speech goes through a deterministic English/Spanish matcher. After two misses the game
  reads numbered choices. An optional live model can only pick one of the allowed intents, behind a capped proxy.
- **Locks the engine decides.** A spoken or typed answer opens a lock only if it contains the authored answer; a model
  never sees answers. An attack corpus in English and Spanish tries to talk its way through every lock.
- **Pre-generated narration with ZONOS3-Mini.** The host's voice is designed from a text description (VoxCPM2) and
  rendered on our own GPU with ZONOS3-Mini (`tools/zonos3/README.md`). `npm run build:audio` renders only the lines that
  are missing or out of date, on this machine with no internet access (it calls ZONOS3 on loopback only). It uses the GPU
  when the ZONOS3 server is running, and Piper on the CPU otherwise. Every clip is loudness-normalized, and the build
  refuses any clip over 90 s or outside -19 to -15 LUFS, and any voice that `THIRD_PARTY.md` does not list. A person
  checks the license of each voice there.

## How Kiro was used
- Specs (requirements, design, tasks each): `dead-air-story-engine`, `haunted-radio-ui`, `radio-visual-polish`, `voice-mcp`.
- 72 correctness properties in the designs: 17 + 28 + 25 + 2. fast-check property tests implement them; `npm test` runs them.
- 7 steering files in `.kiro/steering/`. Always included: `accessibility`, `team-boundaries`.
- Steering with `fileMatch`: `story-authoring` (`story/**/*.json`), `visual-design` (page, style sheet, SVGs, visualizer).
- Steering with no front matter: `hackathon-rules`, `product`, `tech`.
- 5 hooks in `.kiro/hooks/`. Command hooks on file save: `audio-gate`, `contrast-gate`, `validate-world`.
- Agent hooks: `a11y-review` (on file save of the player or page) and `privacy-gate` (after each spec task).
- 5 skills we wrote in `.kiro/skills/`: `demo-video`, `mirror-review`, `security-gate`, `visual-review`, `voice-direction`.
- 2 MCP servers in `.kiro/settings/mcp.json`: `dead-air-voice` (ours, `tools/voice-mcp`) and `playwright`.
- `docs/kiro-journal.md` records the modes used: Spec task execution, Vibe, Agent task, and a requirements-first subagent.

## Develop
Contributors: read [CONTRIBUTING.md](CONTRIBUTING.md) before your first change. It covers setup, the `.kiro` folder,
branches, commit identity, the public-safe rules and audio.

```bash
npm ci
npm test              # unit and property tests
npm run validate:world
npm run check:content
npm run setup:tts && npm run build:audio   # optional: render lines that need audio (see below)
npm run build:replay  # static bundle in dist/
```

The 300 clips in `public/audio/` are committed, so you only need the audio steps after a line's text changes.
`npm run setup:tts` installs Piper (CPU) and its two narrator voices into `tools/`; it needs `uv`. It does not install
ZONOS3. `npm run build:audio` renders only the lines that are missing or out of date. When the ZONOS3 server is
running on 127.0.0.1:1919, it renders them on the GPU with the host voices. Otherwise it falls back to Piper on the
CPU. Piper clips are drafts: `npm run check:coverage` still lists them, so `build:replay` fails until they are
re-rendered with ZONOS3. ZONOS3 setup and the start and stop commands are in `tools/zonos3/README.md`.

## Credits
Third-party tools, voices and their licenses: `THIRD_PARTY.md`. Decisions: `docs/decisions.md`. Story: `docs/story-bible.md`.
Security review: `docs/security/2026-11-12-mirror-review.md`. Front-end seam: `docs/front-contract.md`.

## License
Dead Air is free software under the GNU Affero General Public License v3.0 or later. See `LICENSE` for the full text
and `NOTICE` for the copyright line and the additional attribution term under AGPL-3.0 section 7(b).
Any copy, modified version or hosted service based on this work must show the line
"Based on Dead Air (La Hora Muerta) by the Dead Air team" with a link to the original repository.
