---
name: security-gate
description: Pre-push security check for Dead Air. Use before any git push and before closing a task that touches proxy/, deploy/ or src/player/. Lists what ships publicly, scans tracked files for secrets and personal data, audits dependencies, checks server headers and proxy rules, and verifies commit author emails. Reports findings by severity with file:line evidence.
---

# Security gate

Run this before any push and before closing a task that touches `proxy/`, `deploy/` or `src/player/`.
The goal is evidence, not reassurance. Do not write "secure" unless every check below has output that supports it.

## Rules

- Report only what you observed. If a check could not run, say so and why.
- Never auto-fix a leaked secret. Tell the human to rotate it first. Removing it from the files does not remove it from git history.
- Never print a secret value in the report. Refer to it by file, line and key name.
- Never push as part of this skill. It only reports.

## Steps

### 1. List what ships publicly

- Repo: `git ls-files` (everything tracked goes public). Confirm `.private/`, `node_modules/`, `dist/`, `audio-cache/` and any `.env` are not tracked.
- Site: list `dist/` if it exists. Confirm it has no `spike/` folder and no source maps that expose private paths.
- Confirm `.kiro/` is tracked and not in `.gitignore` (hackathon rule): `git check-ignore -v .kiro` must print nothing.

### 2. Scan tracked files

Use `git grep -n -I -i -E` so only tracked files are searched. Look for:

- Keys and tokens: `sk-`, `hf_`, `AKIA`, `-----BEGIN .*PRIVATE KEY`, `api[_-]?key\s*[:=]`, `token\s*[:=]`, `password\s*[:=]`.
- IP addresses: `\b([0-9]{1,3}\.){3}[0-9]{1,3}\b`. Allow loopback, `0.0.0.0` and documentation ranges (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24) only when they are test fixtures. Flag everything else.
- Home and machine paths: `/home/`, `/Users/`, `/mnt/`, `C:\\Users`.
- Personal names, emails and internal hostnames: any real person's name outside the credits, any email that is not a `users.noreply.github.com` address, any hostname that is not a documented placeholder such as `example.com`.
- Placeholder values in `proxy/.env.example` must stay placeholders (`replace-me`).

### 3. Dependencies

Run `npm audit --omit=dev`. Report each advisory with package, severity and fix version. Dev-only advisories (`npm audit` without `--omit=dev`) are reported separately as lower priority.
Also check `package.json` for unpinned ranges (`^`, `~`, `*`, `latest`). Dependencies must be exact versions.

### 4. Server headers (`deploy/Caddyfile`)

Check each exists, with the line number:

- `Content-Security-Policy` with `default-src 'self'`, no `unsafe-inline`, no `unsafe-eval`, no remote origins, and `frame-ancestors 'none'`.
- `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`.
- `Permissions-Policy` that allows the microphone for self only and denies camera and geolocation.
- `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.
- `request_body max_size 4KB` on the guide route.
- The guide route drops `X-Forwarded-For` before the proxy.

### 5. Proxy rules (`proxy/server.ts`)

Check each rule in code and in a test, with file:line:

- No trust in `X-Forwarded-For`. The client IP comes from the socket or from the single header the reverse proxy sets.
- Request body capped at 4 KB.
- The model output is checked against an intent enum on the server, and `none` is the fallback.
- Per-IP rate limit, with bounded memory for tracked IPs.
- Global daily cap.
- Kill switch (`GUIDE_DISABLED`) answers 503.
- Listens on loopback only.
- A reminder that the daily cap is not a billing limit: a hard monthly limit must also be set in the provider console. This cannot be verified from the repo, so list it as "needs human check".

### 6. Player code (`src/player/`)

- No `innerHTML`, `document.write`, `eval` or `new Function` with game or player text.
- No third-party scripts, fonts or images.
- The player's name and city are not placed in URLs, requests or analytics. They stay in `localStorage`.
- The microphone starts only on push-to-talk.

### 7. Commit authors

Run `git log --format='%h %ae'`. Every author and committer email must end in `@users.noreply.github.com`. Also check `git log --format='%ce'`. Flag any other address.

### 8. Run the tests

Run `npm test` and `npm run lint`. Security tests live in `test/security.test.ts` and `test/guide-proxy.test.ts`.

## Report format

Group findings under **Critical**, **High**, **Medium**, **Low**, then **Needs human check** and **Checks passed**.
Each finding: `file:line`, what was seen, why it matters, suggested fix.

- Critical: a live secret, a private key, or a public path that exposes private data.
- High: a missing control from step 4 or 5, or a production dependency advisory rated high.
- Medium: weak or partial control, unpinned dependency, non-noreply commit email.
- Low: hygiene.

End with one of two lines:

- "No findings with evidence for: <list of checks run>. Not verified: <list>."
- "Do not push: <count> critical or high findings."

Never end with "secure" or "safe".
