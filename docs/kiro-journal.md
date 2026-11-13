# How we built Dead Air with Kiro

A log of the sessions where Kiro did the work: mode, model, and what changed. Newest entries first.

- 13 Nov 2026. Mode: Spec, requirements-first. Model: Claude Opus 5.5. Applied the owner's second round to the voice-mcp spec (no MCP SDK: hand-written JSON-RPC loop; plain `npm audit` failing on high or critical with the eslint `minimatch` advisory accepted; R13 title; spoken exit phrases added; Spanish stinger; local-only browser voice for the name) and wrote `tasks.md`. No code or audio changed.
- 13 Nov 2026. Mode: Spec, requirements-first. Model: Claude Opus 5.5. Applied the owner's decisions and review findings to `.kiro/specs/voice-mcp/requirements.md` (bulletin name out of scope, renderKey in the Manifest, release audio gate, Node 22.18, Prohibited_Data), added `engines` to `package.json`, set Node 22.18+ in `tech.md`, and wrote `design.md`. No audio rendered.
- 13 Nov 2026. Mode: independent cross-model review. Model: GPT 5.6 Terra. Reviewed voice-mcp requirements against privacy, path, secret, dependency-pin and on-demand ZONOS3 rules; no source or spec files changed.
- 13 Nov 2026. Mode: Spec, requirements-first (subagent). Model: Claude Opus 5.5. Wrote `.kiro/specs/voice-mcp/requirements.md` (local stdio MCP server with `list_lines`, `render_line`, `measure`; ZONOS3 system phrases and bulletin-name stinger; no browser voice in the player). No audio rendered yet.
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
