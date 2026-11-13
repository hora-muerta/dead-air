# Decisions log

Short records of choices that change the plan in `.kiro/specs/dead-air-story-engine/`. Newest first.

## 2026-11-12 night · Team proposal merged: three stations, listening locks, the bulletin twist
- 88.3 Tower, 94.7 Mirror Maze, 101.1 Booth; Cemetery after the contest. Details: `docs/research/03-team-proposal-merge.md`.
- Work split: the designer owns front end and visuals; the backend team owns engine, voices, audio graph, proxy, security.

## 2026-11-12 night · ZONOS3-Mini is the build voice engine (supersedes the Piper interim)
- Built locally with CUDA; RTF 0.16, 170 clips in 292 s. Speaker references are synthetic (VoxCPM2 voice design).
- Bundled ZONOS3 voices are not used: their origin is undocumented. Piper stays as the CPU fallback.

## 2026-11-12 night · Name and city only, no pronouns
- Spanish lines are written neutral, so a pronoun field is not needed. Less personal data.

## 2026-11-12 · Procedural sound instead of generated or sampled SFX (supersedes tasks 7.1 to 7.4)
- All ambiences, point effects, UI cues and the stairwell impulse response are synthesized in code
  (`src/adapters/procedural-sounds.ts`): seeded noise, filters, envelopes and tones.
- Why: zero third-party license risk (no Stability terms, no CC attribution chains), no model downloads, no GPU,
  deterministic output that the tests can check, and the whole bank is ~0.35 s of CPU at 48 kHz.
- Kept open: MOSS-SoundEffect-v2.0 or ACE-Step 1.5 can still replace a single sound if it sounds weak.
  Any replacement needs a `THIRD_PARTY.md` row.

## 2026-11-12 · Interim narrator voices: Piper on CPU (superseded the same night by ZONOS3)
- The GPU (RTX 3080 Ti, 12 GB) is busy with the shared local LLM server, so the ZONOS3-Mini vs VoxCPM2 spike
  was not run. Narration is rendered with Piper voices `en_US-joe-medium` (CC0 dataset) and
  `es_MX-ald-medium` (Unlicense dataset). Piper itself (GPL-3.0) is a build tool only and is not distributed.
- When the spike runs, only `story/cast.json`, `THIRD_PARTY.md` and a new `TtsEngine` adapter change;
  `npm run build:audio` re-renders everything.

## 2026-11-12 · MP3 instead of Opus for narration
- Opus in Ogg is not reliably decoded by Safari's `decodeAudioData`. MP3 at 80 kbps mono plays everywhere.

## 2026-11-12 · TypeScript 6.0.3, not 7.x
- typescript-eslint 8.72.2 requires TypeScript below 6.1.

## 2026-11-12 · Team entry, not an organization
- Entering as a team keeps the organization free for other teams. Prize goes to the team representative.
