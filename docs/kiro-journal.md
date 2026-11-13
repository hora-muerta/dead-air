# How we built Dead Air with Kiro
A log of the sessions where Kiro did the work: mode, model, and what changed. Newest entries first.
- 13 Nov 2026. Mode: Spec task execution (voice-mcp 6.3). Model: Claude. Added 53-test `voice-mcp lifecycle and render_line (task 6.3)` block in `test/voice-mcp.test.ts` (Serve_Script and build stubs, fake clock): the four R14.3 call orders, one example per R7.10 failure point, full queue, unknown `status`, failed `stop` and re-stop, shutdown, `voice_not_cleared` (a)-(d), `config_missing`, `up_to_date`, `tools/list`, and `list_lines` minus the rendered Line. No bug found, no source change. No audio rendered in the repo; nothing to listen to.
- 13 Nov 2026. Mode: Spec task execution (voice-mcp 5.4). Model: Claude. Added 29-test `voice-mcp server (task 5.4)` block in `test/voice-mcp.test.ts`: JSON-RPC (version echo and fallback, notifications, -32700/-32600/-32601/-32602, 1 MiB line, ping), server from another folder and with/without `.env.local`, redaction and argument/env checks in `proc.ts`, `list_lines` and `measure` on a temp fixture, imports of `tools/voice-mcp/`. No bug found, no source change. No audio rendered; nothing to listen to.
- 13 Nov 2026. Mode: Spec task execution (voice-mcp 4.4). Model: Claude. Added 35-test `build-audio` block in `test/voice-mcp.test.ts` (fake engine, temp copy: `--line` scope, commit order, rollback at each step, gate failure, invalid catalog exit 2, full run continues and exits 1, `--backfill-keys`, auth). Fixed `tools/build-audio.ts`: duration of shared `station/*` clips is now written to every world file that holds them (it threw before). No real audio; nothing to listen to.
- 13 Nov 2026. Mode: Spec task execution (voice-mcp 4.3). Model: Claude. Ran `node tools/build-audio.ts --backfill-keys` on the real repo: 170 of 170 Manifest entries got a renderKey, none stale. Only `public/audio/manifest.json` changed (renderKey added to each entry). No render; nothing to listen to.
- 13 Nov 2026. Mode: Spec task execution (voice-mcp 8.1). Model: Claude. Added `tools/check-coverage.ts` (names each pending Line_Id and reason, optional root argument) and the scripts `check:coverage`, `check:deps`; `build:replay` now also runs `check:audio` and `check:coverage`. It fails now on 130 unrendered system lines and 170 stale entries until tasks 4.3 and 10. No audio rendered; nothing to listen to.
- 13 Nov 2026. Mode: Spec task execution (voice-mcp 4.2). Model: Claude. Rewrote `tools/build-audio.ts`: catalog validated first (exit 2), `--line` with one JSON line, `renderOne` in an OS temp folder, atomic commit with `.prev` rollback (clip, manifest, duration file, Cache_Index), full run over every Pending_Line, `--backfill-keys`. Checked with the fake engine on a temp copy only. No real audio rendered, nothing to listen to.
- 13 Nov 2026. Mode: Spec task execution (voice-mcp 5.2). Model: Claude. Added `tools/voice-mcp/jsonrpc.ts` (JSON-RPC loop, 1 MiB framing, version echo, batch rejection) and `tools/voice-mcp/server.ts` with `list_lines` and `measure` (`buildTools` is where 6.2 adds `render_line`). No audio rendered or changed; nothing to listen to.
- 13 Nov 2026. Mode: Spec task execution (voice-mcp 7.1). Model: Claude. Added `SysSay` type and optional `announce.sys` in `src/engine/types.ts`; `src/engine/step.ts` tags the system announces (no_way, no_exits, options, exit, intensity). `text` unchanged, engine still pure. No audio changed; nothing to listen to.
- 13 Nov 2026. Mode: Spec task execution (voice-mcp 2.2). Model: Claude. Added `Line` type and `lineCatalog()` (300 Lines: 170 world clips, 130 system), `tools/line-catalog.ts` (`catalog`, `checkId`, `pendingReason`, `voiceCleared`, `validateCatalog`); moved `renderKey()` and `MASTER_VERSION` to `tools/audio-measure.ts`. No audio rendered, nothing to listen to.
- 13 Nov 2026. Mode: Spec task execution (voice-mcp 6.1). Model: Claude. Added `tools/voice-mcp/lifecycle.ts`: `createRenderer` with injected `serve` and `build`, FIFO queue of 20, ownership flag, 10/30/300 s limits, SIGTERM-then-SIGKILL grace, one `stop` per owned call, stop-failure warning, shutdown on stdin close, SIGINT or SIGTERM. No audio changed; nothing to listen to.
- 13 Nov 2026. Mode: Spec task execution (voice-mcp 3.3). Model: Claude Opus 5.5. Added `test/voice-mcp.test.ts` (15 env example tests: duplicate key, skipped lines, CRLF, relative path, each `config_missing` cause with no path in the message); later tasks append describe blocks. No audio rendered, nothing to listen to.
- 13 Nov 2026. Mode: Spec task execution (voice-mcp 1.1). Model: Claude Opus 5.5. Added pure `pickLocalVoice` (`src/adapters/local-voice.ts`); `speakDraft` now picks only local voices and speaks nothing when none (text stays in `#caption`), so no text leaves the device. No audio rendered, nothing to listen to.
- 13 Nov 2026. Mode: Spec task execution (voice-mcp 1.2). Model: Claude Opus 5.5. Added `test/local-voice.test.ts` (6 example tests: local voice chosen over remote, remote-only and other-language-only speak nothing, caption keeps the text for `live:name` and system sentences); exported `speakDraft` for testing. No audio rendered, nothing to listen to.

- 13 Nov 2026. Mode: Spec, task execution (voice-mcp 5.1). Model: Claude. Added `tools/voice-mcp/proc.ts`: `run()` (no shell, stdin ignored, env allow-list, timeout and abort), `secretValues()`, `redact()`. No audio changed; nothing to listen to.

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
- 2026-11-13 | Kiro task | voice-mcp 2.1: added story/system-lines.json (24 keys, en/es, empty durationSec) and spoken first phrases for door_6b, door_4c, open_4c in story/tower.json.
- 2026-11-13 | Kiro task | voice-mcp 4.1: Zonos3Engine.health() now returns ok/down/auth (401/403); synthesize throws TtsAuthError (no retry, no headers in text) on missing token or 401/403; build-audio.ts getEngine compares health() to 'ok'.- 2026-11-13 | Kiro task | voice-mcp 3.1: added tools/voice-mcp/env.ts (parseEnv, printEnv, readZonosDir with config_missing and no path), .env.local.example, and .env.local in .gitignore.

- 2026-11-13 | Kiro task | voice-mcp 8.2: THIRD_PARTY.md gets an "Accepted advisories" section for GHSA-g3hv-75wg-m249 (moderate, minimatch via eslint, dev only); host-en, host-es and ZONOS3-Mini rows checked (source, license Apache-2.0, id, date present; version is a file name plus date, not a revision hash).

- 2026-11-13 | Kiro task | voice-mcp 3.2: added test/voice-mcp.properties.test.ts with Property 1 (Env round trip, fast-check, 200 runs); no bug found in env.ts.
- 2026-11-13 | Kiro task | voice-mcp 2.3: added Property 2 (Id validation, fast-check, 300 runs, all R6.5 categories) plus a fixed-examples test to test/voice-mcp.properties.test.ts; Property 1 kept; no bug found in checkId.
- 2026-11-13 | Kiro task | voice-mcp 2.4: added test/voice-lines.test.ts (19 example tests over the real Line_Catalog: unique ids, injective clip paths, en+es per key and stinger, R4.9-R4.13 text rules, R4.14 stinger). No real text violated a rule; story files unchanged. No audio.2026-11-14 | spec task 6.2 | Kiro | voice-mcp: render_line wired into tools/voice-mcp/server.ts (lifecycle, build/serve via proc.run, installShutdown); ToolOutcome error gained optional warning; lifecycle gained req.tag
- 2026-11-13 | Kiro task | voice-mcp 7.2: added src/player/segments.ts (pure segmentsFor + touch_choices event + optional liveName in ctx) and test/segments.test.ts (5 tests over all worlds/nodes/langs). Not wired into main.ts (7.3). No audio.
