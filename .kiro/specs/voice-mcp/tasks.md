# Implementation Plan: voice-mcp

## Overview

Ten tasks in the owner's order. Task 1 closes the live privacy leak: every browser-voice use is limited to voices that run on the device. Then come the Line_Catalog, the env file, single-line builds, the MCP server, the render lifecycle, the Player change, the release gate, the docs with a manual acceptance test, and the render of the system lines. Everything is TypeScript on Node 22.18 or newer. No npm package is added.

**After every task:** add one line at the top of the list in `docs/kiro-journal.md` (newest first: date, mode, model, what changed) and an entry in `.private/MEMORIA-KIRO.md` (R14.10). Every rendered Line_Id is recorded as "needs human listen" in the task notes and the journal line (R14.8). No file calls a clip verified (R14.9).

## Tasks

- [x] 1. Privacy fix: browser voice limited to local voices
  - [x] 1.1 Add `pickLocalVoice` and use it for every browser-voice call
    - New `src/adapters/local-voice.ts`: pure `pickLocalVoice(voices, lang)` returns the first voice with `localService === true` whose `lang` starts with the active language, else null (also while `getVoices()` is still empty). No fallback to the default voice.
    - `src/adapters/web-audio-mixer.ts`: `speakDraft` keeps its name and its callers for now, but it picks its voice only with `pickLocalVoice`. When it returns null, `speakDraft` speaks nothing and the text shows only in `#caption` (polite live region, set with `textContent`). This applies to every ref, `live:name` and system sentences alike, so no text leaves the device.
    - System sentences keep using the local browser voice until task 7.3 removes it, so the game stays audible meanwhile.
    - _Requirements: R13.13_
  - [x] 1.2 Write `test/local-voice.test.ts` (example tests)
    - Fake voice list with a remote voice first and a local one second: the local one is chosen.
    - Only remote voices: `speechSynthesis.speak` is not called and the caption shows the text. This holds for `live:name` and for a system sentence.
    - A local voice for another language only: nothing is spoken.
    - _Requirements: R13.13_

- [x] 2. Line_Catalog, system lines and id check
  - [x] 2.1 Add `story/system-lines.json` and the spoken exit phrases
    - `schemaVersion: 1`, the 24 fixed keys with the en and es texts of the design table (Spanish stinger "Esta va para ti, allá afuera, en la oscuridad."), and an empty `durationSec` map written with sorted keys.
    - `story/tower.json`: insert a new first phrase and keep every existing phrase: `door_6b` "knock on six b" / "toca en el seis b", `door_4c` "go to four c" / "ve al cuatro c", `open_4c` "open four c" / "abre el cuatro c".
    - `npm test` stays green, including the graph and lock property tests.
    - _Requirements: R4.1, R4.6, R4.7, R4.9, R4.10, R4.11, R4.12, R4.13, R4.14, R4.17_
  - [x] 2.2 Implement the Line_Catalog and `checkId`
    - `src/engine/types.ts`: `Line` type and optional `ManifestEntry.renderKey`.
    - `src/engine/assets.ts`: pure, browser-safe `lineCatalog(worlds, systemLines)` and the Line_Id builders of the design (exit label = `exit.phrases[lang][0]`, option numbers up to the largest exit count). Expected total: 300 Lines (170 World_Clips, 130 system and stinger Lines).
    - Move `renderKey()` and `MASTER_VERSION` from `tools/build-audio.ts` to `tools/audio-measure.ts`, formula unchanged.
    - New `tools/line-catalog.ts`: `catalog()`, `checkId()` (grammar, then exact `Set.has`; no trimming, case folding, normalization or decoding), `pendingReason()` (order `missing_file`, `missing_manifest_entry`, `failed_gate`, `stale`; unreadable Manifest counts as empty; non-finite numbers fail the gate), `voiceCleared()` (conditions (a) to (d)), `validateCatalog()`.
    - _Requirements: R4.1, R4.2, R4.3, R4.4, R4.5, R4.6, R4.7, R5.7, R5.8, R5.13, R6.1, R6.2, R6.3, R6.4, R6.7, R12.1, R12.2_
  - [x] 2.3 Write the Property 2 test in `test/voice-mcp.properties.test.ts`
    - **Property 2: Id validation**: for all strings x, `checkId(x)` returns a Line if and only if x is identical to a Line_Id of the catalog.
    - fast-check, at least 100 runs, test name tagged `Feature: voice-mcp, Property 2: Id validation`. Generator as in the design, plus one fixed example per R6.5 category.
    - **Validates: Requirements R6.1, R6.2, R6.3, R6.4, R6.5, R6.7, R14.1**
  - [x] 2.4 Write exhaustive catalog checks in `test/voice-lines.test.ts`
    - Unique Line_Ids; injective clip paths inside `public/audio` with no `..` and no absolute part.
    - One en and one es Line for every system key and the stinger.
    - Text rules for every `system_phrase` and `bulletin_stinger`; the stinger holds no name and no placeholder.
    - _Requirements: R4.3, R4.4, R4.5, R4.6, R4.7, R4.9, R4.10, R4.11, R4.12, R4.13, R4.14_

- [x] 3. Local env file for `ZONOS3_DIR`
  - [x] 3.1 Implement `tools/voice-mcp/env.ts` and the ignore rule
    - `parseEnv` (UTF-8, LF or CRLF, KEY rules, last entry wins, blank, comment and invalid lines skipped, one matching pair of outer quotes removed), `printEnv` (value always in double quotes, one LF per line, empty map gives empty text), `readZonosDir()` (reads the file at call time, 65,536-byte limit, relative value resolved from the Repository_Root, `config_missing` naming `ZONOS3_DIR` with no path).
    - New `.env.local.example` with one comment line and `ZONOS3_DIR=`. Add `.env.local` to `.gitignore`.
    - _Requirements: R3.1, R3.2, R3.3, R3.5, R3.7, R3.8, R3.9, R3.11, R3.12_
  - [x] 3.2 Write the Property 1 test in `test/voice-mcp.properties.test.ts`
    - **Property 1: Env round trip**: `parseEnv(printEnv(m))` equals `m` for 0 to 32 valid keys and single-line values of 0 to 1,000 characters.
    - fast-check, at least 100 runs, test name tagged `Feature: voice-mcp, Property 1: Env round trip`. Generator as in the design.
    - **Validates: Requirements R3.7, R3.8, R3.9, R3.10, R3.11, R3.12, R14.1**
  - [x] 3.3 Write env example tests in `test/voice-mcp.test.ts`
    - Duplicate key (last wins, also when empty), skipped lines, CRLF.
    - Each `config_missing` cause: file missing, unreadable, over 65,536 bytes; key absent, empty, not a folder. The message has no path.
    - _Requirements: R3.5, R3.8, R3.11_

- [x] 4. Single-line builds with atomic commit
  - [x] 4.1 Add auth handling to `tools/tts/engine.ts`
    - `Zonos3Engine.health()` returns `ok`, `down` or `auth` (HTTP 401 or 403).
    - `synthesize` throws an auth error when no Session_Token is found or the server answers 401 or 403, with no retry. Error text never includes request headers.
    - _Requirements: R8.2, R8.4, R8.5_
  - [x] 4.2 Extend `tools/build-audio.ts`
    - Validate the whole Line_Catalog before any render. On failure, name each Line_Id and criterion, change no file, exit 2.
    - `--line <id>`: only `--engine zonos3` (or `fake` in tests), no Piper fallback, Host_Voice `host-en` or `host-es`, exactly one JSON line on stdout as in the design.
    - `renderOne`: stage in `mkdtemp(os.tmpdir())`, master, measure, `checkClip`; delete the temp folder on failure.
    - Commit by sibling `.tmp` copy plus `rename` with `.prev` rollback, in the order clip, `manifest.json`, duration file (world JSON or `story/system-lines.json`), Cache_Index. SIGTERM during the commit rolls back. Manifest order kept, new entries appended, each with `renderKey`.
    - Full run: every Pending_Line, system lines included. Record each failure, continue, exit 1 naming each Line_Id and reason; failed Lines keep their previous files.
    - `--backfill-keys`: set `renderKey` from the Cache_Index where it equals the computed ZONOS3 key. One atomic Manifest write, no render.
    - _Requirements: R4.8, R4.15, R4.16, R9.1, R9.2, R9.3, R9.4, R9.6, R9.7, R9.8, R9.9, R9.14, R9.15, R9.16_
  - [x] 4.3 Backfill the existing Manifest
    - Run `node tools/build-audio.ts --backfill-keys` once on the 170 existing entries. No re-render.
    - Report how many entries got a key. A World_Clip still without a key stays `stale`; name it to the owner before task 10.
    - _Requirements: R5.8, R9.14_
  - [x] 4.4 Write build-audio example tests in `test/voice-mcp.test.ts`
    - On a temp copy of the fixtures with `FakeEngine`: `--line` changes only that Line (other entries byte-for-byte equal); commit order; rollback on a forced failure at each commit step; a gate failure leaves no file in `public/audio`.
    - Invalid catalog exits 2 with no change; full run continues after a failure and exits 1; `--backfill-keys` sets keys without a render; an auth error gives `code: "auth"`.
    - _Requirements: R4.15, R4.16, R8.5, R9.1, R9.6, R9.7, R9.8, R9.14, R9.15, R9.16_

- [x] 5. MCP server core: JSON-RPC, `list_lines` and `measure`
  - [x] 5.1 Implement `tools/voice-mcp/proc.ts`
    - `run(file, args, opts)`: `shell: false`, `stdio: ['ignore', 'pipe', 'pipe']`, `cwd` = Repository_Root, env allow-list from the design table (`ZONOS3_DIR` only for the Serve_Script, never `ZONOS3_ACCESS_TOKEN`), timeout and abort that kill the child.
    - `secretValues()` and `redact()`: replace every non-empty Secret_Value with `***` on the joined output (longest first, user name as a whole word), then keep the last 2,000 characters.
    - _Requirements: R1.5, R1.6, R1.10, R1.11, R3.4, R8.1, R11.1, R11.2, R11.3, R11.6_
  - [x] 5.2 Implement `tools/voice-mcp/jsonrpc.ts` and `tools/voice-mcp/server.ts` with `list_lines` and `measure`
    - JSON-RPC loop as in the design: line framing, 1 MiB limit, batches rejected, `initialize` with version echo, no reply to notifications, `tools/list`, `tools/call`, `ping`, codes `-32700`, `-32600`, `-32601`, `-32602`. Only `node:` imports. Stdout carries protocol messages only; logs go to stderr, redacted.
    - `tools/list`: `inputSchema` with `additionalProperties: false`, `readOnlyHint: true` for both tools. An unknown argument gets `-32602` before any id check.
    - `list_lines`: `lang` `en` (default), `es` or `all`; fields `id, kind, lang, text, reason`; system and stinger Lines first, catalog order inside each group; no process, no write, never `config_missing`.
    - `measure`: `checkId`, then `ffprobe` and `ffmpeg ebur128` through `proc.ts`, 30 s for the whole call; `withinGate`, `reasons` only when false, `sceneSequenceSec`, `sceneWithinLimit` and `sceneMissing` for narration and hints; errors `no_audio`, `tool_missing`, `timeout`; no write.
    - Paths relative to `public` or the Repository_Root. Error messages of at most 200 characters, no stack trace.
    - _Requirements: R1.1, R1.2, R1.3, R1.4, R1.7, R1.8, R3.6, R5.1, R5.2, R5.3, R5.4, R5.5, R5.6, R5.7, R5.9, R5.12, R5.13, R6.1, R6.2, R6.3, R6.6, R10.1, R10.2, R10.3, R10.4, R10.5, R10.6, R10.7, R10.8, R10.9, R11.4, R11.5_
  - [x] 5.3 Add `.kiro/settings/mcp.json`
    - Exactly the design's entry: `node tools/voice-mcp/server.ts`, `autoApprove` `list_lines` and `measure`. No `env`, no URL, no absolute path, no `disabled`.
    - _Requirements: R2.1, R2.2, R2.3, R2.4, R2.5, R2.6_
  - [x] 5.4 Write server example tests in `test/voice-mcp.test.ts`
    - JSON-RPC: version echo and fallback, no reply to notifications, `-32700`, `-32600` for a batch and an oversized line, `-32601`, `-32602` for an unknown argument and a bad `lang`, `ping`.
    - The server spawned from another working folder with no `.env.local` answers `tools/list` within 10 s and gives the same `list_lines` result as from the Repository_Root and as with `.env.local` set.
    - Redaction: overlapping Secret_Values, a secret split across two chunks, whole-word user name, 2,000-character tail. Child arguments with spaces, quotes, `;`, `$`, a backtick and a newline arrive as one argument each. The env allow-list never holds `ZONOS3_ACCESS_TOKEN`.
    - `list_lines` on a temp fixture copy: ordering, idempotence, removing one clip gives exactly one `missing_file`, unreadable Manifest, non-finite numbers. `measure` on a fixture clip: gate fields, `reasons`, scene sum, `sceneMissing`.
    - Every file in `tools/voice-mcp/` imports only `node:` modules or repository files.
    - _Requirements: R1.4, R1.6, R1.7, R1.11, R2.9, R3.6, R5.4, R5.7, R5.9, R5.11, R5.12, R5.13, R6.6, R8.1, R10.2, R10.3, R10.8, R10.9, R11.2, R11.3, R11.6, R14.6_

- [x] 6. `render_line` and the ZONOS3 lifecycle
  - [x] 6.1 Implement `tools/voice-mcp/lifecycle.ts`
    - `createRenderer({ serve, build, timers })` with injected `serve` and `build`: FIFO queue of 20, ownership flag, `status` 10 s, `stop` 30 s, render 300 s (server start included; waiting and `stop` excluded), SIGTERM then SIGKILL after 10 s.
    - `try/finally` runs `stop` exactly once when owned, following R7.4 and R7.5. A failed `stop` adds the warning and keeps ownership. Shutdown on stdin close, SIGINT or SIGTERM.
    - _Requirements: R7.1, R7.2, R7.3, R7.4, R7.5, R7.6, R7.7, R7.8, R7.9, R7.10, R7.11, R7.12, R7.13_
  - [x] 6.2 Wire `render_line` into `tools/voice-mcp/server.ts`
    - Steps 1 to 13 of the design's render_line sequence: unknown argument, `checkId`, `voiceCleared`, `readZonosDir`, `up_to_date`, queue, lifecycle, `build-audio --engine zonos3 --line <catalog id>`, result mapping (`server_down` to `server_unavailable`, `auth` to `render_failed` "authentication failed", `gate_failed` with reasons, others to `render_failed`), `humanListen: "needed"`.
    - Add `render_line` to `tools/list` with `readOnlyHint: false`, so the list holds exactly the three tools.
    - _Requirements: R1.8, R1.12, R3.1, R3.5, R6.4, R7.1, R8.1, R8.5, R9.2, R9.5, R9.10, R9.11, R9.12, R9.16, R12.1, R12.2, R12.3_
  - [x] 6.3 Write lifecycle example tests in `test/voice-mcp.test.ts`
    - With a Serve_Script stub, a build stub and fake timers: the four call orders of R14.3 (a) to (d), with the 300 s limit reached by simulated time.
    - One example per failure point of R7.10, each asserting `stop` runs exactly once when owned. A full queue starts no process. An unknown `status` answer runs neither `start` nor `stop`. A failed `stop` adds the warning and the next trigger runs `stop` again. Shutdown stops an owned server.
    - `voice_not_cleared` for each condition (a) to (d), before the config check. `config_missing` within 1,000 ms with no process. `up_to_date` runs no build. `tools/list` holds exactly three tools with the right hints.
    - After a `rendered` result (build stub running `build-audio --line` with `FakeEngine` on a temp copy), `list_lines` returns the earlier list minus that Line.
    - _Requirements: R1.8, R1.12, R3.5, R5.10, R7.1, R7.2, R7.3, R7.4, R7.5, R7.6, R7.9, R7.10, R7.11, R7.12, R7.13, R9.5, R12.1, R12.2, R14.2, R14.3_
  - Checkpoint: `npm test`, `npm run lint` and `npm run typecheck` pass. Ask the user if questions arise.

- [x] 7. Player: segments, captions and Retry
  - [x] 7.1 Tag system announces in the engine
    - `src/engine/types.ts`: `SysSay` and optional `announce.sys`. `src/engine/step.ts`: set it at the five system announce sites. `text` stays; the engine stays pure.
    - _Requirements: R13.1, R13.9_
  - [x] 7.2 Implement `src/player/segments.ts`
    - Pure `segmentsFor(event, ctx)` returning `{ ref, text }[]`, following the design's mapping table (options with number words and exit labels, intensity, re-ask, clarify with `sys/or` and `sys/cmd/*`, touch-choices; bulletin unchanged).
    - _Requirements: R13.1, R13.5, R13.9_
  - [x] 7.3 Play Segments in order with captions and the failure path
    - `src/adapters/web-audio-mixer.ts`: `playNarration` returns `played` or `missing` and takes an `onStart` callback; system clips go through `narrIn`; add `ManifestNarration.reload()`. Rename `speakDraft` to `speakLiveName` and call it only for `ref === 'live:name'`; no system sentence reaches `speechSynthesis` any more, whether or not a clip is missing. It keeps using `pickLocalVoice` from task 1.
    - `src/player/main.ts`: `speak()` plays the Segments one after another and sets the caption to each Segment's text when it starts (`textContent`). On the first `missing` since the last Retry: caption shows the text, one polite announce in `#status`, `#btn-retry` shown. Retry reloads the Manifest, hides the button and replays the last sentence. Build the text map from `story/system-lines.json`. Remove the `draftVoice` `status()` call.
    - `index.html`: `#btn-retry`, a real `<button>`, hidden by default, reachable by keyboard and screen reader.
    - `src/player/i18n.ts`: remove `reask`, `clarify`, `or`, `touchChoices` and `draftVoice`; add `audioFailed` and `retry` in en and es.
    - _Requirements: R13.1, R13.2, R13.3, R13.4, R13.5, R13.7, R13.8, R13.13_
  - [x] 7.4 Write Player tests
    - `test/voice-lines.test.ts`: for all stations, nodes, intensities 1 to 3, both languages and every allowed intent, every Segment from `segmentsFor` except `live:name` is a Line_Catalog entry. The release gate of task 8 then requires a Manifest clip for each.
    - `test/player-units.test.ts`: one example per row of the mapping table; a missing clip shows the caption, announces once, shows Retry and never calls `speechSynthesis`: no ref other than `live:name` reaches `speechSynthesis`, with or without a clip.
    - _Requirements: R13.1, R13.2, R13.5, R13.7, R13.9_

- [x] 8. Release gate and repository hygiene
  - [x] 8.1 Add `tools/check-coverage.ts` and the scripts
    - `tools/check-coverage.ts` uses `tools/line-catalog.ts` and fails, naming each Line_Id and Pending_Reason, when any Line of the catalog is pending.
    - `package.json`: `check:coverage`; `check:deps` = `npm audit --audit-level=high` (needs the network, run before push); `build:replay` = `validate:world && check:content && check:audio && check:coverage && test && build`. No dependency added.
    - _Requirements: R14.5, R14.6, R14.12_
  - [x] 8.2 Update `THIRD_PARTY.md`
    - Add an "Accepted advisories" note for GHSA-g3hv-75wg-m249 (moderate, `minimatch` in the eslint development chain).
    - Check that the `host-en`, `host-es` and ZONOS3-Mini weights rows hold source, version, an allowed license, id and date checked.
    - _Requirements: R12.4, R12.5, R14.6_
  - [x] 8.3 Write hygiene and bundle tests
    - `test/repo-hygiene.test.ts`: R14.4 (a) to (c), each with a failing sample; `engines.node` is `>=22.18` and `tech.md` states 22.18; every dependency is an exact pin equal to `package-lock.json`; the new files of this feature hold no Prohibited_Data; `check-coverage` fails on a temp fixture with one missing clip.
    - `test/smoke.replay.test.ts`: `dist/` has no Voice_MCP_Server or SDK file and no `list_lines` or `render_line` string; `speechSynthesis` appears only in the `live:name` path; the existing privacy checks stay green.
    - _Requirements: R1.9, R2.7, R2.8, R13.3, R13.6, R13.10, R13.11, R13.12, R14.4, R14.5, R14.12, R14.13_
  - Checkpoint: `npm test`, `npm run lint` and `npm run typecheck` pass. `check:coverage` and `build:replay` fail only on the unrendered system and stinger Lines until task 10. Ask the user if questions arise.

- [x] 9. Docs and manual acceptance test
  - [x] 9.1 Write `tools/voice-mcp/README.md`
    - `.env.local` setup from `.env.local.example`, registration in `.kiro/settings/mcp.json`, each tool's arguments with one example call, and one statement per security property of R1, R7, R8 and R11.
    - _Requirements: R14.7_
  - [x] 9.2 Write `docs/voice-mcp-acceptance.md`
    - Steps: (a) a synthesis request with no token and one with a stale token are both refused and write no audio; (b) `ss -ltn` shows `127.0.0.1:1919` and no other address; (c) Kiro launches the server from the Repository_Root, lists exactly the three tools and gets a `list_lines` result.
    - The token stays in a shell variable and is never printed. Empty fields for date and outcome.
    - _Requirements: R8.3, R8.6, R8.7, R14.14_
  - [x] 9.3 HUMAN-RUN: run the acceptance test and record date and outcome
    - Needs a person, the GPU and ZONOS3. Record the date (YYYY-MM-DD) and the outcome of each step in `docs/voice-mcp-acceptance.md`.
    - If Kiro cannot connect, apply the R14.6 fallback: `@modelcontextprotocol/sdk` 1.32.2, exact pin, with a `THIRD_PARTY.md` row. If Kiro speaks only the 2026-07-28 MCP revision, the owner decides (design, Risks and Open Points 1).
    - _Requirements: R2.9, R14.6, R14.14_

- [x] 10. Render the system lines and close the release gate
  - [x] 10.1 GPU-RUN: render every pending system line with `render_line`
    - Needs ZONOS3 and the GPU. For many lines, start the server by hand first; the MCP reuses it and never stops it.
    - Call `list_lines` with `lang: "all"`, then `render_line` for each System_Phrase and the stinger in that order, then `measure` each.
    - List each rendered Line_Id here as "needs human listen", and in the journal line. Nothing is called verified.
    - Status: complete. All 130 system lines are rendered and measured. Kiro's action guard blocked `render_line` for `sys/tower/f6_landing/stairs_down/en` once, reporting it as a world clip. The owner confirmed that the id is a System_Phrase and authorized the remaining 82, which then ran in `list_lines` order. No block was worked around.
    - Rendered, needs human listen (nothing is verified; all 130 measured within the gate, from -17.8 to -16.0 LUFS and 0.67 to 4.07 s): sys/reask/en, sys/reask/es, sys/clarify/en, sys/clarify/es, sys/or/en, sys/or/es, sys/options/en, sys/options/es, sys/num/one/en, sys/num/one/es, sys/num/two/en, sys/num/two/es, sys/num/three/en, sys/num/three/es, sys/no_way/en, sys/no_way/es, sys/no_exits/en, sys/no_exits/es, sys/intensity/one/en, sys/intensity/one/es, sys/intensity/two/en, sys/intensity/two/es, sys/intensity/three/en, sys/intensity/three/es, sys/touch_choices/en, sys/touch_choices/es, sys/cmd/turn_left/en, sys/cmd/turn_left/es, sys/cmd/turn_right/en, sys/cmd/turn_right/es, sys/cmd/advance/en, sys/cmd/advance/es, sys/cmd/act/en, sys/cmd/act/es, sys/cmd/listen/en, sys/cmd/listen/es, sys/cmd/repeat/en, sys/cmd/repeat/es, sys/cmd/menu/en, sys/cmd/menu/es, sys/cmd/help/en, sys/cmd/help/es, sys/cmd/english/en, sys/cmd/english/es, sys/cmd/spanish/en, sys/cmd/spanish/es, sys/bulletin_stinger/en, sys/bulletin_stinger/es, sys/tower/f6_landing/stairs_down/en, sys/tower/f6_landing/stairs_down/es, sys/tower/f6_landing/door_6b/en, sys/tower/f6_landing/door_6b/es, sys/tower/f6_door/back/en, sys/tower/f6_door/back/es, sys/tower/f5_landing/stairs_down/en, sys/tower/f5_landing/stairs_down/es, sys/tower/f5_landing/stairs_up/en, sys/tower/f5_landing/stairs_up/es, sys/tower/f5_landing/elevator/en, sys/tower/f5_landing/elevator/es, sys/tower/f5_elevator/button_1/en, sys/tower/f5_elevator/button_1/es, sys/tower/f5_elevator/back/en, sys/tower/f5_elevator/back/es, sys/tower/f4_landing/stairs_down/en, sys/tower/f4_landing/stairs_down/es, sys/tower/f4_landing/stairs_up/en, sys/tower/f4_landing/stairs_up/es, sys/tower/f4_landing/door_4c/en, sys/tower/f4_landing/door_4c/es, sys/tower/f4_door_calm/back/en, sys/tower/f4_door_calm/back/es, sys/tower/f4_door/back/en, sys/tower/f4_door/back/es, sys/tower/f4_door/open_4c/en, sys/tower/f4_door/open_4c/es, sys/tower/f3_landing/stairs_down/en, sys/tower/f3_landing/stairs_down/es, sys/tower/f3_landing/stairs_up/en, sys/tower/f3_landing/stairs_up/es, sys/tower/f2_landing/stairs_down/en, sys/tower/f2_landing/stairs_down/es, sys/tower/f1_lobby/front_door/en, sys/tower/f1_lobby/front_door/es, sys/tower/f1_lobby/elevator/en, sys/tower/f1_lobby/elevator/es, sys/maze/m_entrance/in/en, sys/maze/m_entrance/in/es, sys/maze/m_hall/out/en, sys/maze/m_hall/out/es, sys/maze/m_hall/left_path/en, sys/maze/m_hall/left_path/es, sys/maze/m_hall/right_path/en, sys/maze/m_hall/right_path/es, sys/maze/m_left/back/en, sys/maze/m_left/back/es, sys/maze/m_right/back/en, sys/maze/m_right/back/es, sys/maze/m_right/to_carousel/en, sys/maze/m_right/to_carousel/es, sys/maze/m_carousel/back_out/en, sys/maze/m_carousel/back_out/es, sys/maze/m_carousel/to_gate/en, sys/maze/m_carousel/to_gate/es, sys/maze/m_gate/gate/en, sys/maze/m_gate/gate/es, sys/maze/m_gate/mirror/en, sys/maze/m_gate/mirror/es, sys/maze/m_gate/to_carousel/en, sys/maze/m_gate/to_carousel/es, sys/booth/b_lobby/hallway/en, sys/booth/b_lobby/hallway/es, sys/booth/b_lobby/phone/en, sys/booth/b_lobby/phone/es, sys/booth/b_phone/back/en, sys/booth/b_phone/back/es, sys/booth/b_hall/lobby/en, sys/booth/b_hall/lobby/es, sys/booth/b_hall/control/en, sys/booth/b_hall/control/es, sys/booth/b_hall/booth/en, sys/booth/b_hall/booth/es, sys/booth/b_control/back/en, sys/booth/b_control/back/es, sys/booth/b_booth/mic/en, sys/booth/b_booth/mic/es, sys/booth/b_booth/chair/en, sys/booth/b_booth/chair/es, sys/booth/b_booth/back/en, sys/booth/b_booth/back/es.
    - Order deviations: `sys/no_exits/en` ran before `sys/no_way/en` and `sys/no_way/es`. `sys/intensity/three/es` ran before `sys/intensity/three/en`. `sys/cmd/advance/es` and `sys/cmd/act/en` ran before `sys/cmd/advance/en`. Each line rendered exactly once.
    - The 82 renders after the clearance ran in list order. Their `measure` calls were sent in batches that were not always in list order (read-only, no effect on results). All 130 were measured, and every `withinGate` is true.
    - `list_lines` with `lang: "all"` returns an empty list.
    - _Requirements: R4.8, R9.10, R9.13, R10.1, R14.8, R14.9_
  - [x] 10.2 Run the release checks
    - `npm run check:audio`, `npm run check:coverage` and `npm run build:replay` all pass. `list_lines` with `lang: "all"` returns an empty list.
    - Result (13 Nov 2026): `check:audio` OK, 300 clips. `check:coverage` OK, 300 of 300 Lines. `build:replay` exit 0. `npm test` 352 passed. Lint and typecheck clean. `list_lines` with `lang: "all"` returns an empty list.
    - Test fix needed for this gate: two example tests in `test/voice-mcp.test.ts` (5.4) assumed some system lines were still pending. The first now compares the server count with the catalog's pending set. The second removes one clip per language on the fixture. Neither weakens what it checks.
    - The 130 system lines still need a human listen. Nothing is verified.
    - _Requirements: R9.13, R13.9, R14.12_
  - Final checkpoint: ensure all tests pass, ask the user if questions arise.

## Notes

- No test sub-task is optional, because R14.1 to R14.4 require them. Property tests exist only for Property 1 and Property 2 (R14.1). Every other check is an example test or an exhaustive check over the Line_Catalog.
- Tests need no GPU, no ZONOS3 and no network (R14.2).
- No npm package is added (R14.6). The MCP SDK appears only as the fallback in 9.3.
- `tools/zonos3/serve.sh` already deletes the token on `stop`, creates a new 256-bit token readable only by its user, and passes it as `ZONOS3_ACCESS_TOKEN` (R8.3, R8.6, R8.7). No change is planned; 9.3 confirms the server side.
  - **Owner-approved exception (2026-11-13):** the 9.3 run found that `serve.sh start` failed with a false "model hash mismatch" when called by a relative path, because the path of `MODELS.sha256` was built from `$0` after the `cd` into the weights folder. The owner approved a fix to `serve.sh` as an exception to "no change is planned": the script folder is resolved once before any `cd`, and a missing `MODELS.sha256` gives "missing MODELS.sha256". The token handling (R8.3, R8.6, R8.7), the loopback flags and the hash check itself are unchanged.
- After task 1, the browser voice is used only through `pickLocalVoice`, so no text leaves the device. System sentences still use it, when a local voice exists, until task 7.3 removes it. From task 7.3, system sentences are caption-only (polite live region) until their clips are rendered in task 10. After task 8, `build:replay` fails on purpose until task 10.
- A Human_Listen is recorded with the Line_Id, the date (YYYY-MM-DD) and the outcome (`accepted` or `rejected`) in the task notes and the journal line (R14.11).

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "3.1", "4.1", "5.1", "8.2"] },
    { "id": 1, "tasks": ["1.2", "2.2", "3.2", "3.3", "6.1"] },
    { "id": 2, "tasks": ["2.3", "2.4", "4.2", "5.2", "7.1", "8.1"] },
    { "id": 3, "tasks": ["4.3", "4.4", "5.3", "6.2", "7.2"] },
    { "id": 4, "tasks": ["5.4", "7.3", "9.1", "9.2"] },
    { "id": 5, "tasks": ["6.3", "7.4", "8.3"] },
    { "id": 6, "tasks": ["9.3"] },
    { "id": 7, "tasks": ["10.1"] },
    { "id": 8, "tasks": ["10.2"] }
  ]
}
```
