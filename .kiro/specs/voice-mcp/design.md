# Design Document: voice-mcp

## Overview

Every line the Player speaks becomes a pre-generated host clip. A local stdio MCP server gives Kiro three tools: `list_lines` (what still needs audio), `render_line` (render one line with ZONOS3 through `tools/build-audio.ts`) and `measure` (duration and loudness of one clip). ZONOS3 runs only during a render. The Player plays system sentences as sequences of clips (Segments) and keeps the Browser_Voice only for `live:name`. A release gate refuses a bundle with missing, stale or out-of-range audio. Requirements: R1 to R14 of `requirements.md`.

```mermaid
flowchart LR
  K["Kiro (MCP_Client)"] -- "stdio" --> V["Voice_MCP_Server<br/>tools/voice-mcp/server.ts"]
  V -- "spawn, no shell" --> S["tools/zonos3/serve.sh<br/>status, start, stop"]
  V -- "spawn, no shell" --> B["tools/build-audio.ts<br/>--engine zonos3 --line id"]
  S --> Z[("ZONOS3_Server<br/>127.0.0.1:1919")]
  B -- "HTTP + Session_Token" --> Z
  B --> M["public/audio clips<br/>+ manifest.json"]
  P["Player (browser)"] -- "static GET" --> M
```

### Key decisions

| Decision | Reason | Req |
|---|---|---|
| Hand-written JSON-RPC 2.0 loop over stdio with zero dependencies, like `proxy/server.ts` | No supply-chain surface; unknown arguments are rejected by our own check | R14.6, R6.6, R1.8 |
| One shared module `tools/line-catalog.ts` for the build, the MCP server and the gate | One definition of Line_Catalog and Pending_Line | R4, R5.8, R14.12 |
| `renderKey` = the key `build-audio.ts` already computes, stored in the Manifest | The 170 existing clips get a key by backfill, with no re-render | R9.14 |
| Engine `announce` events carry an optional structured `sys` tag | The Player maps events to Line_Ids without parsing text | R13.1, R13.9 |
| Exit labels are `exit.phrases[lang][0]` | Caption and clip share one text; R4.17 puts the spoken form first | R4.1, R13.5 |
| `live:name` uses only a local voice (`localService === true`) | Remote voices send the text to a server, so the name would leave the device | R13.13 |
| Env_Printer always wraps the value in double quotes | Trimming and quote removal make raw printing lossy | R3.10, R3.12 |
| Commit by sibling `.tmp` copy + `rename`, with `.prev` rollback | `rename` from the OS temp folder fails with EXDEV across filesystems | R9.6, R9.16 |

## Architecture

### Runtime rules for new files under `tools/`

- Run as `node tools/<file>.ts` on Node 22.18 or newer (native type stripping, no build step).
- Erasable TypeScript only: no `enum`, no `namespace`, no constructor parameter properties. Use `import type` for types and explicit `.ts` extensions in imports.
- Resolve every path from `import.meta.url` to the Repository_Root, never from `process.cwd()` (R1.7).
- In `tools/voice-mcp/`: no `console.log` and no `process.stdout.write`. Logs go to `console.error` after redaction (R1.4).

### JSON-RPC loop (`tools/voice-mcp/jsonrpc.ts`)

- Framing: UTF-8, one JSON-RPC message per line on stdin and stdout, no embedded newlines, read with `node:readline`. Lines over 1 MiB are dropped with `-32600`. JSON arrays (batches) get `-32600`.
- Methods:
  - `initialize` → `{ protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "dead-air-voice", version } }`. `protocolVersion` echoes the client's version when it is in the supported list (`2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05`), else the newest in that list.
  - `notifications/initialized` and any other notification (no `id`): no reply.
  - `tools/list` → the three tools with `inputSchema` (`additionalProperties: false`) and `annotations.readOnlyHint` (R1.8, R1.12).
  - `tools/call` → dispatch, with the R6.6 check first.
  - `ping` → `{}`.
- Errors: `-32700` parse error (id null), `-32600` invalid request, `-32601` unknown method (this also lets a newer, dual-era client fall back to `initialize`), `-32602` invalid params. Tool failures are results with `isError: true`, not JSON-RPC errors.
- Imports only `node:` built-ins and repository files.
- Fallback (R14.6): only if the manual acceptance test shows Kiro cannot connect, replace this file with `@modelcontextprotocol/sdk` 1.32.2, exact pin, with a `THIRD_PARTY.md` row.

### render_line sequence

⚑ marks the failure points of R7.10. A `try/finally` around steps 8 to 11 runs `stop` exactly once when the server is owned, including on an internal exception.

1. Argument keys other than `id` → JSON-RPC `-32602` (R6.6).
2. `checkId` → `invalid_id` or `unknown_id` (R6.1 to R6.5, R6.7).
3. `voiceCleared(lang)` → `voice_not_cleared` (R12.1, R12.2).
4. Read `.env.local` now; validate `ZONOS3_DIR` → `config_missing` within 1,000 ms (R3.1, R3.5).
5. Line not pending → `up_to_date` from the Manifest (R9.5).
6. Enqueue (FIFO). With 20 calls already waiting → `render_failed`, "render queue full" (R7.8, R7.13).
7. On dequeue: check pending again (→ `up_to_date`). Start the 300 s timer (R7.9).
8. `serve.sh status`, 10 s limit. An answer other than `running…` or `not running` → `server_unavailable`, no `start` and no `stop` (R7.11).
9. `not running` → set `owned = true`, then `serve.sh start` with `ZONOS3_DIR` in the child env only, then `status` again. Failure → `server_unavailable` ⚑ (R7.2, R7.7). `running` → reuse, `owned` unchanged (R7.3).
10. `node tools/build-audio.ts --engine zonos3 --line <id from the catalog entry>` ⚑. Render, gate and commit happen inside (R9.1, R9.2, R6.4).
11. Read the single JSON line on stdout: `ok` → `rendered`. Otherwise `gate_failed` ⚑, `auth` → `render_failed` ⚑ (R8.5), any other code → `render_failed` ⚑. At 300 s: SIGTERM, 10 s grace, SIGKILL → `timeout` ⚑.
12. If `owned` and (error, or success with an empty queue): `serve.sh stop`, 30 s limit (R7.4, R7.5). If `stop` fails: add `warning` "ZONOS3 may still be running; stop it by hand" and keep `owned` (R7.12).
13. Return the redacted result with `humanListen: "needed"` (R9.10, R9.11, R11).

Shutdown: when stdin closes or on SIGINT or SIGTERM, abort the running render, run `stop` if `owned`, and exit when `stop` ends or after 30 s (R7.6).

Bulk use: each call on a stopped server loads the model (up to 60 s in `serve.sh`). For many lines, start the server by hand first (the MCP reuses it and never stops it), or run `npm run build:audio`.

### build-audio changes (`tools/build-audio.ts`)

- `--line <id>`: render, master and check only that Line (R9.1). Accepts only `--engine zonos3`, or `fake` in tests. No Piper fallback (R9.2).
- Before any render, validate the whole Line_Catalog (R4.2 to R4.5). On failure: name each Line_Id and criterion, change no file, exit 2 (R4.16).
- Voice: `host-en` or `host-es`, with the existing cast checks (R9.3, R12).
- `renderOne(line)`: `mkdtemp(os.tmpdir())` → synthesize WAV → `master()` to MP3 in the temp folder → measure → `checkClip`. On failure, delete the temp folder and report `gate_failed` with reasons (R9.8, R9.9).
- Commit, all or nothing (R9.6, R9.7, R9.16): copy each new file to a sibling `.tmp` in its destination folder. Copy each existing target to a sibling `.prev`. Rename `.tmp` over the target in this order: clip, `manifest.json`, duration file (world JSON or `story/system-lines.json`, R9.15), Cache_Index. On any failure, rename the `.prev` files back, delete the `.tmp` files and any new target without a previous version, and exit non-zero. On success, delete the `.prev` files. SIGTERM during the commit rolls back, then exits.
- The Manifest keeps entry order; a new entry is appended; each entry gets `renderKey` (R9.14).
- Full run (no `--line`): loop `renderOne` over every Pending_Line (key of the engine in use). Record each failure and continue. Exit 1 after the last Line with each Line_Id and reason (R4.8, R4.15). The Piper fallback stays for the full run only.
- `--backfill-keys`: for each Manifest entry without `renderKey`, set it to the Cache_Index key when that key equals the computed ZONOS3 key. No render. One atomic Manifest write.
- `--line` stdout: exactly one JSON line, `{"ok":true,"entry":{…}}` or `{"ok":false,"code":"gate_failed|auth|server_down|catalog_invalid|failed","reasons":[…]}`. The MCP maps `server_down` to `server_unavailable`, `auth` to `render_failed` with "authentication failed", and the rest to `render_failed`.

`tools/tts/engine.ts`: `Zonos3Engine.health()` returns `ok`, `down` or `auth` (HTTP 401 or 403). `synthesize` throws an auth error when no Session_Token is found or the server answers 401 or 403, with no retry (R8.5). Error text never includes request headers (R8.4).

### Player change

**Segments.** `src/player/segments.ts` exports a pure `segmentsFor(event, ctx)` that returns `{ ref, text }[]`, where `ctx` = world, node, language and the catalog text map. `main.ts` passes the map built from `story/system-lines.json` and the worlds. Mapping:

| Engine event | Segments |
|---|---|
| `play_narration`, `play_hint` | the world clip |
| `announce` without `sys` | none (it repeats the clip just played) |
| `announce` `sys: no_way` / `no_exits` | `sys/no_way` / `sys/no_exits` |
| `announce` `sys: options` | `sys/options`, then for each exit i: `sys/num/<word i>`, exit label |
| `announce` `sys: exit` (turning toward an exit) | exit label |
| `announce` `sys: intensity` | `sys/intensity/<one, two or three>` |
| `reask` | `sys/reask` |
| `clarify` | `sys/clarify`, label 1, `sys/or`, label 2, … (`go:` → exit label; `turn:±90`, `advance`, `act`, `listen`, `global:*` → `sys/cmd/<name>`, duplicates removed) |
| touch-choices notice | `sys/touch_choices` |
| `bulletin` | unchanged: world clips plus `live:name` |

`speak()` plays the Segments one after another (R13.1). It sets the caption to each Segment's text when that clip starts (R13.5) through an `onStart` callback of `playNarration`. System clips go through `narrIn`, the Narration_Chain (R13.4).

**Engine tag.** `src/engine/types.ts` adds `sys?: SysSay` to `announce`, with `SysSay` = `no_way` | `no_exits` | `options {exitIds}` | `exit {exitId}` | `intensity {level}`. `step.ts` sets it at its five system announce sites. The `text` field stays, so existing tests keep passing. The engine stays pure.

**Failure path (R13.7).** `playNarration` returns `played` or `missing`. It returns `missing` when the Manifest has no entry, the file fails to load or decode, or the Manifest request fails, cannot be parsed or is empty. On `missing`, the Player shows the Segment text as the caption. On the first failure since the last Retry, it announces once in `#status` (polite) and shows `#btn-retry`, a real `<button>` in `index.html`. Retry calls `ManifestNarration.reload()`, hides the button and replays the last sentence. No other control changes.

**Browser_Voice and draft text (R13.2, R13.3, R13.8, R13.13).** `speakDraft` becomes `speakLiveName`, called only when `ref === 'live:name'` (R13.2, R13.3). It picks the voice with a pure `pickLocalVoice(voices, lang)` in `src/adapters/local-voice.ts`: the first voice with `localService === true` whose `lang` starts with the active language; no fallback to the default voice. When it returns null (including when `getVoices()` is still empty before `voiceschanged`), nothing is spoken and the name is shown only as the caption; `#caption` is already a polite live region, so a screen reader still reads it (R13.13). Remove `draftVoice` and its `status()` call. Remove `reask`, `clarify`, `or` and `touchChoices` from `i18n.ts`; their text now lives in `story/system-lines.json`. Add `audioFailed` and `retry` (UI text, not spoken).

## Components and Interfaces

### Files

| File | New or changed | Purpose |
|---|---|---|
| `tools/voice-mcp/server.ts` | new | MCP stdio entry. Lists three tools with `readOnlyHint` (R1.8, R1.12), checks arguments, runs handlers, redacts every outgoing string, handles shutdown |
| `tools/voice-mcp/jsonrpc.ts` | new | JSON-RPC 2.0 framing and dispatch over stdio (see JSON-RPC loop) |
| `tools/voice-mcp/env.ts` | new | `parseEnv`, `printEnv`, `readZonosDir()` (R3) |
| `tools/voice-mcp/proc.ts` | new | `run(file, args, opts)`: no shell, stdin ignored, output captured, env allow-list, timeout and abort (R1.5, R1.6, R1.10, R1.11). `secretValues()` and `redact()` (R11) |
| `tools/voice-mcp/lifecycle.ts` | new | `createRenderer({ serve, build, timers })`: FIFO queue (20), ownership flag, 10/30/300 s limits, stop rules, shutdown (R7). `serve` and `build` are injected so tests use stubs |
| `tools/line-catalog.ts` | new | Loads worlds, `system-lines.json` and `cast.json`. `catalog()`, `checkId()`, `pendingReason()`, `voiceCleared()`, `validateCatalog()`. Used by the build, the MCP and the gate |
| `story/system-lines.json` | new | System_Phrase and Bulletin_Name_Stinger texts (en, es) and their recorded durations |
| `tools/check-coverage.ts` | new | Release gate: fails on any Pending_Line of the whole catalog (R14.12) |
| `src/player/segments.ts` | new | Pure `segmentsFor()` (see Player change) |
| `src/adapters/local-voice.ts` | new | Pure `pickLocalVoice(voices, lang)` (R13.13) |
| `src/engine/assets.ts` | changed | Pure `lineCatalog(worlds, systemLines)` and Line_Id builders. Browser-safe |
| `src/engine/types.ts`, `src/engine/step.ts` | changed | `ManifestEntry.renderKey`, `Line`, `announce.sys` |
| `tools/build-audio.ts`, `tools/audio-measure.ts`, `tools/tts/engine.ts` | changed | See build-audio changes. `renderKey()` and `MASTER_VERSION` move to `audio-measure.ts` |
| `src/adapters/web-audio-mixer.ts`, `src/player/main.ts`, `src/player/i18n.ts`, `index.html` | changed | See Player change |
| `.kiro/settings/mcp.json` | new | Registration (below) |
| `.env.local.example` | new | A comment line and `ZONOS3_DIR=` (R3.3) |
| `.gitignore` | changed | Add `.env.local` (R3.2) |
| `package.json`, `package-lock.json` | changed | `check:coverage` script. `check:deps` = `npm audit --audit-level=high` (fails on high or critical only; needs the network, so it is not part of the offline `build:replay`; run before push). `build:replay` = `validate:world && check:content && check:audio && check:coverage && test && build` |
| `THIRD_PARTY.md` | changed | An "Accepted advisories" note for GHSA-g3hv-75wg-m249 (moderate, `minimatch` in the eslint development chain) (R14.6) |
| `tools/voice-mcp/README.md` | new | Setup, registration, tool arguments with one example each, security statements (R14.7) |
| `docs/voice-mcp-acceptance.md` | new | Manual acceptance test with date and outcome (R14.14) |
| `test/voice-mcp.properties.test.ts`, `test/voice-mcp.test.ts`, `test/voice-lines.test.ts`, `test/local-voice.test.ts` | new | See Testing Strategy |
| `test/smoke.replay.test.ts`, `test/repo-hygiene.test.ts` | changed | Bundle scan (R1.9); config and ignore checks (R14.4) |

No new package. Fallback only per R14.6: `@modelcontextprotocol/sdk` 1.32.2, exact pin.

### `.kiro/settings/mcp.json`

```json
{
  "mcpServers": {
    "dead-air-voice": {
      "command": "node",
      "args": ["tools/voice-mcp/server.ts"],
      "autoApprove": ["list_lines", "measure"]
    }
  }
}
```

No `env`, no URL, no absolute path, no `disabled` (R2.1 to R2.5).

### Child processes (`proc.ts`)

| Child | Program and args | Env (allow-list R1.6) |
|---|---|---|
| Serve_Script | `tools/zonos3/serve.sh` + `status`, `start` or `stop` | `PATH`, `XDG_RUNTIME_DIR`, `TMPDIR`, plus `ZONOS3_DIR` (R3.4) |
| Build_Audio_Step | `process.execPath` + `tools/build-audio.ts --engine zonos3 --line <id>` | `PATH`, `XDG_RUNTIME_DIR`, `TMPDIR` |
| ffprobe, ffmpeg (`measure`) | as in `audio-measure.ts` | `PATH`, `TMPDIR` |

All children: `shell: false`, `stdio: ['ignore', 'pipe', 'pipe']`, `cwd` = Repository_Root. `ZONOS3_ACCESS_TOKEN` is never passed: `build-audio` reads the token file under `XDG_RUNTIME_DIR` itself (R8.1). Output is buffered whole, redacted once, then cut to its last 2,000 characters (R11.3, R11.6).

### Tool contracts

Every result: `structuredContent` = the object and `content[0].text` = its JSON. Errors set `isError: true` with `{ code, message, output? }`, where `message` has at most 200 characters (R11.5). Paths are relative to `public` (R11.4).

**`list_lines`**: read-only, auto-approved (R5)

| Item | Contract |
|---|---|
| Args | `lang?`: `"en"`, `"es"` or `"all"`, default `"en"`. No other key |
| Result | `{ lines: [{ id, kind, lang, text, reason }] }`. `system_phrase` and `bulletin_stinger` first, then `world_clip`, each group in catalog order (R5.3 to R5.5) |
| Errors | `-32602` for a bad `lang` (naming the allowed values) or an unknown key (R5.12, R6.6). Never `config_missing` (R3.6) |
| Side effects | None. Reads files only, starts no process (R5.6) |

**`render_line`**: not read-only, needs approval (R9)

| Item | Contract |
|---|---|
| Args | `id: string`. No other key |
| `rendered` | `id, status, file, durationSec, integratedLufs, engine: "zonos3", voiceId, humanListen: "needed"`, plus `warning?` (R9.10, R7.12) |
| `up_to_date` | `id, status, file, durationSec, integratedLufs, voiceId, humanListen: "needed"`, from the Manifest (R9.5) |
| Errors | `invalid_id`, `unknown_id`, `voice_not_cleared`, `config_missing`, `server_unavailable`, `render_failed`, `gate_failed`, `timeout` |

**`measure`**: read-only, auto-approved (R10)

| Item | Contract |
|---|---|
| Args | `id: string`. No other key |
| Result | `id, file, durationSec` (0.01 s), `integratedLufs` (as `ebur128` prints it), `withinGate`, `reasons` only when `withinGate` is false (R10.1, R10.2, R10.8) |
| Narration or hint | Also `sceneSequenceSec` and `sceneWithinLimit`. Both are null, plus `sceneMissing: [ids]`, when another clip of the scene is missing (R10.3, R10.9) |
| Errors | `invalid_id`, `unknown_id`, `no_audio`, `tool_missing`, `timeout` (30 s for the whole call, children killed) (R10.4 to R10.6) |
| Side effects | None (R10.7) |

## Data Models

### Line (built by `lineCatalog`)

| Field | Type | Note |
|---|---|---|
| `id` | Line_Id | Grammar below |
| `lang` | `en` or `es` | Equals the last segment of `id` |
| `kind` | `world_clip`, `system_phrase` or `bulletin_stinger` | |
| `text` | 1 to 700 characters | Spoken text and caption |
| `scene?` | `<world>/<node>` | Narration and hints only (R10.3) |
| `asset?` | world `Asset` | World clips: where `durationSec` is recorded (R9.15) |

Line_Id grammar (R4.4): `^[a-z0-9_]{1,32}(\/[a-z0-9_]{1,32}){1,3}\/(en|es)$`, at most 128 characters. JavaScript `$` does not match before a trailing line feed. `checkId(x)`: not a string or no grammar match → `invalid_id`; match but not in the catalog → `unknown_id`; otherwise the catalog `Line`. The comparison is exact `Set.has`, with no trimming, case folding, normalization or decoding (R6.7).

### Line_Ids of system lines

`<l>` is `en` or `es`. Files follow the existing `clipFile` rule, for example `sys/reask/en` → `audio/sys/reask.en.mp3`. `.` is not in the segment alphabet, so `clipFile` is injective over the grammar; the exhaustive R4.5 check still runs.

| Line | Line_Id |
|---|---|
| Re-ask | `sys/reask/<l>` |
| Clarifying question, joining word | `sys/clarify/<l>`, `sys/or/<l>` |
| Options header | `sys/options/<l>` |
| Option numbers (max exits = 3 today) | `sys/num/one/<l>`, `sys/num/two/<l>`, `sys/num/three/<l>` |
| No way through, no exits | `sys/no_way/<l>`, `sys/no_exits/<l>` |
| Intensity change | `sys/intensity/one/<l>`, `…/two/<l>`, `…/three/<l>` |
| Touch-choices notice | `sys/touch_choices/<l>` |
| Clarify labels for non-exit candidates | `sys/cmd/<name>/<l>`, name ∈ `turn_left`, `turn_right`, `advance`, `act`, `listen`, `repeat`, `menu`, `help`, `english`, `spanish` |
| Exit label (41 exits) | `sys/<world>/<node>/<exit>/<l>` (5 segments) |
| Bulletin_Name_Stinger | `sys/bulletin_stinger/<l>` |

Totals: 24 fixed keys + 41 exit labels = 65 per language, 130 new Lines. With the 170 World_Clips, the catalog has 300 Lines.

### `story/system-lines.json`

```json
{
  "schemaVersion": 1,
  "lines": [
    { "key": "sys/reask", "kind": "system_phrase", "text": { "en": "I didn't catch that. Say it again?", "es": "No te entendí. ¿Me lo repites?" } }
  ],
  "durationSec": { "sys/reask/en": 1.62 }
}
```

`lines` holds the 24 fixed keys. Exit labels are derived from the worlds. `durationSec` maps each system or stinger Line_Id to its measured duration. It is written with sorted keys so that one render changes one key only (R9.1, R9.15).

### Manifest entry

The 6 existing fields plus `renderKey`: the sha256 hex of `JSON.stringify([engineId, voice.model, voice.reference ?? '', voice.controls ?? {}, voice.seed ?? 0, text, MASTER_VERSION])`, with `MASTER_VERSION = 'master-v3'`. This is the existing `build-audio` formula, unchanged. `pendingReason` compares it with the key for engine `zonos3` and the Host_Voice of the Line's language. Reasons are checked in this order: `missing_file`, `missing_manifest_entry`, `failed_gate` (including non-finite numbers, R5.13), `stale`. An unreadable Manifest counts as empty (R5.7).

### System_Phrase texts (rewritten to R4.9 to R4.13 and the voice-direction skill)

| Key | English | Spanish |
|---|---|---|
| `sys/reask` | I didn't catch that. Say it again? | No te entendí. ¿Me lo repites? |
| `sys/clarify` | Which one did you mean? | ¿Cuál quisiste decir? |
| `sys/or` | or | o |
| `sys/options` | Here are your options. | Estas son tus opciones. |
| `sys/num/one`, `two`, `three` | One. / Two. / Three. | Uno. / Dos. / Tres. |
| `sys/no_way` | There's no way through here. | No hay paso por aquí. |
| `sys/no_exits` | There are no exits here. | Aquí no hay salidas. |
| `sys/intensity/one`, `two`, `three` | Intensity one. Mild. / Intensity two. Tense. / Intensity three. Dread. | Intensidad uno. Suave. / Intensidad dos. Tensa. / Intensidad tres. Pavor. |
| `sys/touch_choices` | I'm having trouble hearing you. Pick a number, or tap an option. | Me cuesta oírte. Elige un número o toca una opción. |
| `sys/cmd/*` | turn left, turn right, go forward, use it, listen, repeat that, the station list, help, English, Spanish | gira a la izquierda, gira a la derecha, avanza, úsalo, escucha, repite, la lista de estaciones, ayuda, inglés, español |
| `sys/bulletin_stinger` | This one's for you, out there in the dark. | Esta va para ti, allá afuera, en la oscuridad. |

Story data (R4.17): three exits have a digit in their first phrase. Insert a spoken form as the new first phrase and keep every existing phrase: `tower/f6_landing/door_6b` en "knock on six b", es "toca en el seis b"; `tower/f4_landing/door_4c` en "go to four c", es "ve al cuatro c"; `tower/f4_door/open_4c` en "open four c", es "abre el cuatro c". The graph and lock tests must stay green. Every new clip is marked **needs human listen** (R14.8). No clip is called verified.


## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

By the owner's rule (R14.1) this feature has exactly two property-based tests. Both run with fast-check, at least 100 runs each, and each test name carries its tag, for example `Feature: voice-mcp, Property 1: Env round trip`. No other property-based test is planned. Every other FOR ALL criterion is checked by example tests or exhaustive checks over the Line_Catalog (see Testing Strategy).

### Property 1: Env round trip

*For all* maps of 0 to 32 entries whose keys are valid under R3.7 and whose values are single-line strings of 0 to 1,000 characters (including spaces, tabs, `#`, `=`, `"`, `'`, and leading or trailing whitespace), `parseEnv(printEnv(m))` equals `m`.

Generator: unique keys from `[A-Za-z_][A-Za-z0-9_]{0,63}`, values from full-Unicode code points with no lone surrogates, no LF and no CR, mixed with an alphabet biased toward space, tab, `#`, `=` and both quote characters.

**Validates: Requirements 3.7, 3.8, 3.9, 3.10, 3.11, 3.12**

### Property 2: Id validation

*For all* strings x, `checkId(x)` returns a Line if and only if x is identical to a Line_Id of the catalog; otherwise it returns `invalid_id` or `unknown_id`.

Generator: a mix of real catalog ids, mutated real ids (one character inserted, deleted or replaced, one segment dropped or added), arbitrary strings, and each category of R6.5 built from a real id: a `..` segment, a leading `/`, a backslash, `%2e%2e`, NUL, leading or trailing whitespace, a trailing LF, uppercase letters, and full-width or Cyrillic look-alikes of Latin letters, `_` and `/`. One string of each category is also passed as a fixed example, so every run includes all categories (R14.1).

**Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 6.7**

## Error Handling

Every error is a tool result with `isError: true` and `{ code, message, output? }`.

| Error_Code | When (requirement) | Side effects |
|---|---|---|
| `invalid_id` | `id` absent, not a string, or no grammar match (R6.2, R6.5) | None |
| `unknown_id` | Grammar match, not in the catalog (R6.3) | None |
| `voice_not_cleared` | Host_Voice fails a condition of R12.1, is missing, or cast or `THIRD_PARTY.md` cannot be read (R12.2) | None |
| `config_missing` | `.env.local` missing, unreadable or over 65,536 bytes; `ZONOS3_DIR` absent, empty or not a folder (R3.5) | None |
| `server_unavailable` (start) | `start` fails, or the server is not running after `start` (R7.7) | No file changed (R9.16); stop if owned (R7.5, R7.10) |
| `server_unavailable` (status) | `status` fails, gives another answer, or takes over 10 s (R7.11) | No start, no stop (R7.11) |
| `render_failed` | Build_Audio_Step exits non-zero with no other code (R9.12); no token or token refused (R8.5) | No file changed (R9.16); stop if owned (R7.5, R7.10) |
| `render_failed` (queue full) | 20 calls already waiting (R7.13) | None; no process started (R7.13) |
| `gate_failed` | The new clip fails the Audio_Gate (R9.8) | No file changed (R9.16); stop if owned (R7.5, R7.10) |
| `timeout` (render) | Render still running after 300 s (R7.9) | No file changed (R9.16); stop if owned (R7.5, R7.10) |
| `no_audio` | Clip absent, cannot be decoded, or gives no loudness value (R10.4) | None |
| `tool_missing` | `ffmpeg` or `ffprobe` not installed (R10.5) | None |
| `timeout` (measure) | `measure` call over 30 s (R10.6) | None; children killed on timeout (R10.6) |

- Unknown arguments (R6.6) and a bad `lang` (R5.12) get the JSON-RPC error `-32602`, which names the unexpected key or the allowed values. No file is read and no process starts.
- When `stop` fails or takes over 30 s, the result keeps its outcome and adds `warning`: "ZONOS3 may still be running; stop it by hand". `owned` stays true, so the next stop trigger runs `stop` again (R7.12).
- Every message has at most 200 characters, is redacted and has no stack trace (R11.5). The token value is never logged or returned (R8.4).

## Testing Strategy

- `test/voice-mcp.properties.test.ts`: Property 1 and Property 2 only, fast-check, at least 100 runs each, tagged in the test names (R14.1).
- `test/voice-mcp.test.ts`:
  - Lifecycle orders R14.3 (a) to (d) with an injected serve stub, an injected build stub and fake timers. The 300 s, 30 s and 10 s limits are reached by simulated time.
  - One example per failure point of R7.10, asserting `stop` runs exactly once when owned.
  - The queue of 20 (R7.13).
  - Redaction examples, including overlapping Secret_Values and a secret split across two chunks (R11.2, R11.6).
  - Child arguments with spaces, quotes, `;`, `$`, a backtick and a newline arrive as one argument each (R1.11).
  - The env allow-list never contains `ZONOS3_ACCESS_TOKEN` (R8.1).
  - `list_lines` ordering, idempotence and the remove-one-clip example (R5.4, R5.9 to R5.11) on a temp copy of the fixtures.
  - `build-audio --line` with the fake engine: commit order, rollback on a forced failure, other entries untouched (R9.1, R9.6 to R9.8, R9.16).
  - JSON-RPC examples: version echo and fallback, no reply to notifications, `-32700`, `-32600` for a batch, `-32601`, `-32602` for an unknown argument, `ping` (R14.6, R6.6).
  - Every file in `tools/voice-mcp/` imports only `node:` modules or repository files (R14.6).
- `test/local-voice.test.ts`: a fake voice list with a remote voice first and a local one second picks the local one; only remote voices gives null, `speechSynthesis.speak` is not called and the caption shows the name (R13.13).
- `test/voice-lines.test.ts`: exhaustive checks over the real Line_Catalog.
  - Unique ids, and injective paths inside `public/audio` (R4.3 to R4.5).
  - The voice-direction text rules (R4.9 to R4.13).
  - The stinger has no name and no placeholder (R4.14).
  - Coverage of every Segment that `segmentsFor` can return, for all stations, nodes, intensity 1 to 3, both languages and every allowed intent, except `live:name` (R13.9).
- `test/repo-hygiene.test.ts` and `test/smoke.replay.test.ts`:
  - R14.4 checks, each with one failing sample.
  - The bundle has no Voice_MCP_Server file and no tool names (R1.9).
  - `speechSynthesis` appears only in the `live:name` path (R13.3).
- Manual: `docs/voice-mcp-acceptance.md` (R14.14).
  - A request with no token and one with a stale token are both refused, and no audio is written.
  - The ZONOS3_Server binds 127.0.0.1 only, for example `ss -ltn` shows `127.0.0.1:1919` and no other address.
  - Kiro connects from the Repository_Root, lists exactly the three tools and gets a result from `list_lines`.
  - The procedure keeps the token in a shell variable and never prints it. Record date and outcome.
- Human listen: every rendered Line_Id is recorded "needs human listen" (R14.8). Nothing is called verified (R14.9).
- All automated tests run with no GPU, no ZONOS3 and no network (R14.2).

## Security Notes

- The MCP process talks over stdio only, through the hand-written loop, which imports only `node:` built-ins, and opens no socket of any kind (R1.1 to R1.3).
- Children start with no shell, an env allow-list and captured output; they never see the MCP's stdin (R1.5, R1.6, R1.10).
- Only build-audio reads the token, from the 0600 file under `XDG_RUNTIME_DIR`, and sends it only to the loopback ZONOS3_Server (R8).
- The ZONOS3 child server listens on 127.0.0.1 only and refuses requests without the Session_Token. The manual acceptance test checks both (R14.14).
- Outputs are redacted and paths are relative (R11).
- `mcp.json` and every changed tracked file hold no Prohibited_Data (R2.4, R2.8).

## Risks and Open Points

1. MCP era. The current MCP revision is 2026-07-28: stateless, with the version in each request's `_meta` and a mandatory `server/discover`. Revisions up to 2025-11-25 use the `initialize` handshake, which this loop implements. Kiro's era is not documented. Answering unknown methods with `-32601` lets a dual-era client fall back to `initialize`. If the acceptance test shows Kiro speaks only the new revision, adding `server/discover` and per-request version checks is smaller than the SDK fallback; the owner decides then. Source: [MCP versioning](https://modelcontextprotocol.io/specification/versioning).
2. `npm audit` needs the network, so `check:deps` runs before push and not inside the offline `build:replay`.
3. Many desktop browsers offer only remote voices for some languages, so the name may be caption-only there. Accepted until the later name spec.
4. The new spoken first phrases of three exits touch story data used for keyword matching. They are inserted, not replaced, so every existing phrase still matches. The lock and graph property tests must stay green.
5. Each `render_line` on a stopped server waits for the model to load (up to 60 s in `serve.sh`). For many lines, start the server by hand first (the MCP reuses it and never stops it), or use `npm run build:audio`.
