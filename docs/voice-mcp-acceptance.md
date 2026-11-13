# voice-mcp manual acceptance test

A person runs this once on the machine with the GPU and ZONOS3, then fills in the date and outcome below.
It checks what the automated tests cannot: the third-party ZONOS3 server refuses bad tokens, it listens on
loopback only, and Kiro can launch the dead-air-voice MCP server. Spec: `.kiro/specs/voice-mcp/`
(requirements 8.3, 8.6, 8.7 and 14.14).

## Rules while running it

- The session token stays in a shell variable. Never `echo`, `cat` or paste it, and never put it in a
  command argument: the commands below pass it to `curl` through a header file made by `printf`, which is a
  shell built-in, so it never appears in `ps` or in the terminal.
- Record only what you saw (HTTP status codes, yes or no). Do not record the token, your home folder or your
  ZONOS3 folder.
- Run every command from the repository root, in bash, with `.env.local` set up as described in
  `tools/voice-mcp/README.md`.

## Setup

```sh
set -a; . ./.env.local; set +a          # exports ZONOS3_DIR for serve.sh only in this shell
RUN="${XDG_RUNTIME_DIR:-/tmp}/deadair-zonos3"
OUT="$(mktemp -d)"                      # scratch folder for curl output; deleted at the end
BODY='{"text":"Acceptance test.","language":"en_us","stream":false,"format":"wav"}'
tools/zonos3/serve.sh start
```

## (a) Requests with no token and with a stale token are refused, and no audio is made

1. Keep the current token in a variable, then restart so it becomes stale:

   ```sh
   OLD="$(< "$RUN/token")"
   tools/zonos3/serve.sh stop
   test -e "$RUN/token" && echo "token file still there" || echo "token file deleted"
   tools/zonos3/serve.sh start
   ```

   Expected: `token file deleted` (the stop deletes the token, requirement 8.3).

2. Check that the new token differs from the old one, without printing either:

   ```sh
   [ "$OLD" != "$(< "$RUN/token")" ] && echo "new token differs" || echo "SAME TOKEN"
   stat -c '%a' "$RUN/token"
   ```

   Expected: `new token differs` and `600` (requirement 8.6).

3. Synthesis request with no token:

   ```sh
   curl -s -o "$OUT/none.wav" -w '%{http_code}\n' -H 'content-type: application/json' \
     --data "$BODY" http://127.0.0.1:1919/v2/generate
   head -c 4 "$OUT/none.wav" | grep -q RIFF && echo "AUDIO MADE" || echo "no audio"
   ```

   Expected: `403`, then `no audio`.

4. Synthesis request with the stale token:

   ```sh
   curl -s -o "$OUT/stale.wav" -w '%{http_code}\n' -H 'content-type: application/json' \
     -H @<(printf 'authorization: Bearer %s\n' "$OLD") \
     --data "$BODY" http://127.0.0.1:1919/v2/generate
   head -c 4 "$OUT/stale.wav" | grep -q RIFF && echo "AUDIO MADE" || echo "no audio"
   ```

   Expected: `403`, then `no audio` (requirement 8.7).

   Anything other than exactly `403` in step 3 or 4 (for example `401`, `400` or `200`) is a `fail`: write
   the code in the notes. The ZONOS3 token gate is a pre-routing handler in
   `src/servers/ggml/src/server/http.cpp` of the ZONOS3 checkout. It runs before routing and before the body
   is read, compares the token in constant time, and answers `403` "Access denied" when the token is missing
   or wrong. It never answers `401`.

## (b) ZONOS3 listens on 127.0.0.1 only

```sh
ss -ltn | grep ':1919'
```

Expected: exactly one line, with local address `127.0.0.1:1919`. No `0.0.0.0:1919`, `*:1919`, `[::]:1919`
or any other address.

## (c) Kiro launches the MCP server, lists three tools and answers `list_lines`

1. Stop ZONOS3 and clean up the shell:

   ```sh
   tools/zonos3/serve.sh stop
   unset OLD
   rm -rf "$OUT"
   ```

2. Make sure `.kiro/settings/mcp.json` holds the `dead-air-voice` entry from `tools/voice-mcp/README.md`.
3. Open this repository in Kiro. In the MCP Server view, connect or reconnect `dead-air-voice`.
4. Check that the server is connected and lists exactly three tools: `list_lines`, `measure`, `render_line`.
5. In chat, ask Kiro to call `list_lines` with `lang: "all"`. Check that it returns a `lines` list (it may be
   empty once every line is rendered).

If Kiro cannot connect, keep the outcome as `fail` and follow task 9.3 in `.kiro/specs/voice-mcp/tasks.md`
(fallback to `@modelcontextprotocol/sdk` 1.32.2, exact pin, with a `THIRD_PARTY.md` row).

## Record

Date (YYYY-MM-DD): 2026-11-13

Who ran it: the Kiro agent ran every command in a bash terminal and made the `list_lines` call, with the
owner watching. The owner checked the MCP panel. The token was kept in a shell variable and never printed.

| Step | Expected | Outcome (`pass` or `fail`) | Notes (status codes, no secrets) |
|---|---|---|---|
| (a) 1. stop deletes the token | `token file deleted` | pass | `token file deleted` |
| (a) 2. new token differs, mode 600 | `new token differs`, `600` | pass | `new token differs`, `600` |
| (a) 3. no token refused, no audio | exactly `403`, `no audio` | pass | `403`, `no audio` |
| (a) 4. stale token refused, no audio | exactly `403`, `no audio` | pass | `403`, `no audio` |
| (b) listens on 127.0.0.1:1919 only | one line, `127.0.0.1:1919` | pass | one line: `127.0.0.1:1919` |
| (c) Kiro connects, three tools | `list_lines`, `measure`, `render_line` | pass | MCP panel: dead-air-voice Connected (3 tools); the agent saw exactly these three |
| (c) `list_lines` answers | a `lines` list | pass | `lang: "all"`: 130 lines, all system phrases and the stinger, all `missing_file`; no world clip pending |

Overall outcome: pass

Deviations from the written steps:

- `serve.sh` was called by its absolute path, not as `tools/zonos3/serve.sh`. This run found a bug: called
  by a relative path, `start` failed with a false "model hash mismatch". The script built the path of
  `MODELS.sha256` from `$0` inside a subshell that had already changed into the weights folder, so the
  relative path no longer resolved. The MCP server was not affected because it calls `serve.sh` by its
  absolute path. The hash check itself was not changed or skipped during the run: `start` ran it and passed.
  The bug was fixed right after the run, in the commit "zonos3: fix serve.sh hash check with a relative
  path": the script folder is now resolved once before any `cd`, and a missing `MODELS.sha256` says so
  instead of reporting a hash mismatch. After the fix, `tools/zonos3/serve.sh stop` then
  `tools/zonos3/serve.sh start` from the repository root printed `zonos3-server up`. Wrong hashes still
  give "model hash mismatch". The steps above can now be followed as written.
- Step (c) 1 did not stop ZONOS3: the owner asked to leave it running for task 10.1. The token variable was
  unset and the scratch folder deleted.
