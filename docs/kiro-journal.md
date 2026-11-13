# How we built Dead Air with Kiro

A log of the sessions where Kiro did the work: mode, model, and what changed. Newest entries first.

- 13 Nov 2026, 10:45 PST. Mode: Default agent. Model: Claude Haiku 5.5. Added conditional steering `story-authoring.md` (fileMatch `story/**/*.json`) and always-on `accessibility.md` (summary of the 10 rules in `docs/front-contract.md`), and added the journal rule to `tech.md`.

## 13 Nov 2026: repository baseline and license

- **Date:** Friday, 13 November 2026
- **Mode:** Default agent, Approve for me
- **Model:** Claude Haiku 5.5
- **What was done:**
  - Turned the workspace into a git repository and made the first commit, "Baseline: Kiro spec, steering and engine (12 Nov 2026)".
  - Licensed the project under AGPL-3.0-or-later. Added the official license text as `LICENSE`, a `NOTICE` file with the copyright line and the attribution term under AGPL-3.0 section 7(b), a License section in `README.md`, and the license field in `package.json`.
  - Checked that `.kiro/` is tracked and not listed in `.gitignore`.
  - Ran the test suite (13 files, 116 tests, all passing) and the linter (clean).
  - Added this journal.
  - Added four workspace skills in `.kiro/skills/`: `security-gate`, `mirror-review`, `voice-direction` and `demo-video`.
  - Added four agent hooks in `.kiro/hooks/` (`validate-world`, `audio-gate`, `a11y-review`, `privacy-gate`) and the `npm run check:audio` gate (170 clips pass).
  - Closed task 15.1: `validate-world` now also runs `npm test` (graph property tests) on `story/*.json` saves, and `audio-gate` now fires on any save under `public/audio/` or on `story/cast.json`.

## 12 Nov 2026: spec, steering, engine and voices (earlier work)

Done in Kiro on 12 November 2026:

- **Spec:** `.kiro/specs/dead-air-story-engine/` with requirements, design and task plan.
- **Steering:** `.kiro/steering/` with product, hackathon rules and tech conventions.
- **Engine:** a pure story engine `(state, choice) -> state`, with the story graph in `story/*.json` and property-based tests that check it.
- **Voices:** a spike that compared two local TTS engines. The team chose ZONOS3-Mini. Every voice and license is listed in `THIRD_PARTY.md`.
