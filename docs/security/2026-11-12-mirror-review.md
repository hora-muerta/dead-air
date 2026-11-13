# Security review, mirror mode · Dead Air · 2026-11-12

Method: mirror mode (think like the attacker of this system,
turn every gap into a rule, a code check and a test). Public version: no internal hosts, IPs or machine paths.

## Scope and authorization
- Target: this repository (our own code). Also the local build-time TTS runtime ZONOS3 (open source, MIT code,
  Apache-2.0 weights), studied and run locally under its license. Nothing in production; no real user data.
- Executed: unit and property tests, a headless Chrome play-through with network capture, local HTTP requests against
  our proxy (test server) and against the local zonos3-server. Read: all source under `src/`, `proxy/`, `tools/`,
  `deploy/`, the upstream `servers/ggml/src/server/http.cpp`.
- Not touched: any server on the internet, any account, any third-party service.

## Already correct (read and tested)
- The engine decides; no model output can change state (`validateGuideOutput`, engine re-checks every intent).
- Lock answers never reach the live model; the request carries only utterance, language and allowed intent ids
  (Property 21). The proxy forces a JSON-schema enum and re-checks it server-side; the client validates again.
- No `innerHTML`, `document.write` or `eval` in `src/` (grep). All text goes through `textContent`.
- TTS calls use argument arrays (no shell). The ZONOS3 client refuses non-loopback URLs.
- Play-through evidence: 25 requests, all GET, all same origin; the player's name and city appear in none.

## Findings

### H1 · Per-IP rate limit bypass with X-Forwarded-For, and unbounded limiter memory · high
Evidence (observed): `proxy/server.ts` took the first entry of `X-Forwarded-For`, which the client controls; the
per-IP map was never pruned.
Attacker and effect: a cost abuser rotates fake values to bypass the per-IP limit (only the daily cap still holds) and
grows the map until the process runs out of memory.
Patch (applied 2026-11-12): `clientIp()` ignores `X-Forwarded-For` and trusts `X-Real-IP` only from a loopback peer;
Caddy sets `header_up X-Real-IP {remote_host}` and strips `X-Forwarded-For`; the limiter tracks at most 10,000 IPs.
Rule: rate-limit identity comes only from our own reverse proxy, never from client headers.
Tests: `test/security.test.ts` "rotating fake X-Forwarded-For values still hits the limit", "the limiter map stays bounded".

### H2 · Dev listening pages shipped in the public bundle · medium
Evidence (observed): `dist/spike/` existed after `npm run build` (Vite copies `public/`).
Effect: unreviewed pages (with `document.write`) and spike audio published on the live URL.
Patch (applied): a build plugin removes `dist/spike`; `deploy/deploy.sh` refuses to upload if it exists.
Rule: dev-only pages never reach `dist/`. Test: "dist has no spike pages".

### H3 · Local TTS server accepts requests from any web origin · medium
Evidence (observed): zonos3-server answers `Access-Control-Allow-Origin: *` (upstream `http.cpp`), bound to loopback.
Attacker and effect: any web page open in the build machine's browser can POST to the loopback port and use the GPU.
Patch (applied, our side): `tools/zonos3/serve.sh` starts it with `ZONOS3_ACCESS_TOKEN` (random per session, file mode
600); our client sends it as a Bearer header. Observed: without the token the server answers 403 before reading the
body, also for a foreign Origin. Upstream proposal (not applied, third-party code): make the CORS origin configurable.
Rule: local model servers run only during a build, on loopback, behind a token, and are stopped afterwards.

### H4 · Privacy notice promised in the design but missing in the UI · medium (drift)
Evidence (observed): the design says the first-run notice tells players that browser speech recognition may send
audio to the browser vendor; no such text existed.
Patch (applied): `voicePrivacy` text on the first screen, both languages.
Rule: every privacy statement in the design has a matching UI string. Pending test: UI string test (front-end owner).

### H5 · Model files not pinned · low
Patch (applied): `tools/zonos3/MODELS.sha256` and `tools/piper-voices.sha256`; `serve.sh` refuses to start on a
mismatch.

### H6 · No kill switch on the live guide · low
Patch (applied): `GUIDE_DISABLED=1` makes the proxy answer 503; the client turns the live layer off for the session.
Test: "GUIDE_DISABLED answers 503".

### Accepted: lock answers are visible in the static bundle
In Replay Mode there is no server, so the answers ship in the world JSON. That spoils a puzzle; it is not a security
boundary. Rule 2 of the design ("the model never knows the answer") is about the model, and it holds.

## Matrix (rule -> where it is said -> code -> test)
| Rule | Said in | Code | Test |
|---|---|---|---|
| Engine decides, model only maps to intents | design, story bible | `step`, `validateGuideOutput`, proxy enum | Properties 14, 18, attack corpus |
| Model never sees answers or the player's name | story bible, front contract | `LiveLlmMapper` body | Property 21 |
| Name and city stay in the browser | front contract | `loadProfile` (localStorage), no request carries it | Property 21, E2E network capture |
| Spending cap and rate limit | hackathon rules, design | `Limiter`, `clientIp`, daily cap, kill switch | security tests H1, H6 |
| No secrets in the bundle | hackathon rules | `deploy.sh` grep | `smoke.replay.test.ts` |
| No dev pages in the bundle | this review | build plugin, `deploy.sh` | H2 test |
| No cloning of real people | hackathon rules, cast | `build-audio` checks `clonesRealPerson` and a documented synthetic reference | pipeline refuses otherwise |
| Local model servers locked down | this review | `serve.sh` token, loopback, hashes | observed 403; hash check |

## Pending
1. Choose and pin the live-guide provider; set the monthly hard cap in its console (human, before going live).
2. Front-end owner: a UI test for the `voicePrivacy` string and for "no innerHTML" in the new front end.
3. Re-run this review after the front end lands (new inputs, new third parties).

Tool versions: Node 26.13.1, Vitest 5.1.0, fast-check 4.10.2, Chrome headless (system), zonos3.cpp commit bcb66617.
