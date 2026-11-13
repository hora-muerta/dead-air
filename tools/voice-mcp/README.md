# dead-air-voice: local MCP server for voice lines

A build-time tool for Kiro. It lists the lines that still need audio, renders one line with the local
ZONOS3 server through `tools/build-audio.ts`, and measures one clip. It never ships: the live demo is
static files only (Replay Mode), and `dist/` holds no file or string from this folder.

It runs on Node 22.18 or newer, straight from the TypeScript source. It has no npm dependency: JSON-RPC 2.0
over stdio is written by hand in `jsonrpc.ts`.

## 1. Set up `.env.local`

The server needs one setting: the folder of your ZONOS3 install (the folder that holds `src/` and `weights/`,
see `tools/zonos3/README.md`).

```sh
cp .env.local.example .env.local
# then edit .env.local and set the folder, for example:
# ZONOS3_DIR=../zonos3
```

- `.env.local` is listed in `.gitignore` and is never tracked. Only `.env.local.example` is committed.
- A relative value is resolved from the repository root.
- The file is read on every `render_line` call, so an edit takes effect without restarting the server.
- `list_lines` and `measure` do not need it. If it is missing, empty or names a folder that does not exist,
  `render_line` returns `config_missing` and starts no process.

## 2. Register the server in Kiro

The workspace entry lives in `.kiro/settings/mcp.json`:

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

- No `env` block, no URL and no absolute path. The folder of ZONOS3 comes only from `.env.local`.
- `list_lines` and `measure` are read-only and auto-approved. `render_line` writes files and starts the GPU
  server, so Kiro asks before each call.
- Kiro starts the server from the repository root. The server resolves every path from its own file
  location, so it gives the same results from any working folder.

You can also add or reconnect it from the MCP Server view in Kiro.

## 3. Tools

Every result has `structuredContent` (the object) and `content[0].text` (the same object as JSON).
Errors set `isError: true` with `{ code, message, output? }`. An unknown argument key is refused with
JSON-RPC error `-32602` before anything else is checked.

### `list_lines`

Lists every Pending_Line: a line with no clip, no Manifest entry, a clip outside the audio gate, or a clip
made from older text, voice settings or mastering. System phrases and the bulletin stinger come first, then
world clips, each group in catalog order. Reads files only.

| Argument | Type | Default | Values |
|---|---|---|---|
| `lang` | string | `"en"` | `"en"`, `"es"`, `"all"` |

Example call:

```json
{ "name": "list_lines", "arguments": { "lang": "all" } }
```

Example result (shortened):

```json
{ "lines": [ { "id": "sys/reask/en", "kind": "system_phrase", "lang": "en", "text": "…", "reason": "missing_file" } ] }
```

`reason` is one of `missing_file`, `missing_manifest_entry`, `failed_gate`, `stale`.

### `render_line`

Renders one line with ZONOS3 and the host voice of its language (`host-en` or `host-es`), then masters,
measures and checks it with the same chain as every other clip. The clip and the Manifest entry are replaced
only after the clip passes the gate.

| Argument | Type | Values |
|---|---|---|
| `id` | string | a Line_Id exactly as `list_lines` returns it |

Example call:

```json
{ "name": "render_line", "arguments": { "id": "sys/reask/en" } }
```

Result: `id`, `status` (`rendered` or `up_to_date`), `file` (relative to `public`), `durationSec`,
`integratedLufs`, `voiceId`, `humanListen: "needed"`, plus `engine: "zonos3"` when rendered and an optional
`warning`. A rendered clip is never called verified: a person still has to listen to it.

Errors: `invalid_id`, `unknown_id`, `voice_not_cleared`, `config_missing`, `server_unavailable`,
`render_failed` (also for a rejected session token or a full queue), `gate_failed` (with the gate reasons),
`timeout`. On any error no clip, Manifest entry, cache key or duration changes.

For many lines, start ZONOS3 by hand first (`tools/zonos3/serve.sh start`). The server reuses it and never
stops a server it did not start.

### `measure`

Measures one clip on disk with `ffprobe` and `ffmpeg ebur128`. Writes nothing.

| Argument | Type | Values |
|---|---|---|
| `id` | string | a Line_Id |

Example call:

```json
{ "name": "measure", "arguments": { "id": "tower/f1_lobby/en" } }
```

Result: `id`, `file`, `durationSec` (0.01 s), `integratedLufs`, `withinGate` (-19 to -15 LUFS and at most
90 s), and `reasons` only when `withinGate` is false. For a narration or a hint it also returns
`sceneSequenceSec` and `sceneWithinLimit` (narration plus all hints of that scene, at most 90 s); both are
null, with `sceneMissing`, when another clip of the scene is missing.

Errors: `invalid_id`, `unknown_id`, `no_audio`, `tool_missing` (ffmpeg or ffprobe not installed),
`timeout` (30 s for the whole call).

## 4. Security properties

Stdio only (requirement 1)

- The server talks to Kiro only through standard input and standard output. Stdout carries protocol
  messages only; diagnostics go to stderr.
- The server process opens no listening socket of any kind.
- The server process opens no network connection, loopback included. Only its `build-audio` child talks to
  ZONOS3 on 127.0.0.1.
- Child processes start without a shell, with stdin closed and an environment allow-list
  (`PATH`, `XDG_RUNTIME_DIR`, `TMPDIR`, plus `ZONOS3_DIR` for `serve.sh` only).

ZONOS3 lifecycle (requirement 7)

- ZONOS3 runs only during a `render_line` call that needs it. The server starts it when it is not running
  and stops it after the render.
- The server stops ZONOS3 only when it started it. A server you started by hand stays running.
- A render has 300 seconds, server start included. After that the build is killed and the call returns
  `timeout` with no file changed. One render runs at a time; at most 20 calls wait.
- ZONOS3 listens on 127.0.0.1 only (`serve.sh` passes `--host 127.0.0.1 --port 1919`) and refuses any request
  without the current session token.
- When Kiro closes the server (stdin closes, SIGINT or SIGTERM), it stops a ZONOS3 it started. If `stop`
  fails, the result says ZONOS3 may still be running and must be stopped by hand.

Session token (requirement 8)

- The server never reads, logs, returns or writes the session token, and never puts it in a child's
  arguments or environment. `build-audio` reads it from the 0600 token file that `serve.sh` creates.
- `serve.sh` creates a new 256-bit token on every `start` and deletes it on every `stop`.

Output (requirement 11)

- Secret values are replaced with `***` in every result, error and log line: the ZONOS3 folder, the
  repository root, the home folder, the runtime folder of ZONOS3 and the user name (as a whole word).
- Child output in an error is redacted as one joined text, then cut to its last 2,000 characters.
- Error messages have at most 200 characters and no stack trace.
- Paths in results are relative to `public`, or to the repository root otherwise. No path points outside
  the repository.

## 5. Tests

`npm test` covers this folder with no GPU, no ZONOS3 and no network: `test/voice-mcp.test.ts` (env, build,
server and lifecycle examples) and `test/voice-mcp.properties.test.ts` (env round trip and id validation).
The manual acceptance test with the real GPU is in `docs/voice-mcp-acceptance.md`.
