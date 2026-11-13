# Tech conventions
- One language: TypeScript (strict). Node 22.18+ (native TypeScript). Static web app (Vite, no framework required). Tests: Vitest + fast-check.
- Story is data: `story/*.json` (scene graph). The engine is a pure function `(state, choice) -> state`. No I/O in the engine.
- Every scene has: `id`, `audio` (file ref), `transcript`, `durationSec`, `choices[]` (each with `keywords`, `key`, `target`), `intensity`.
- Audio is PRE-GENERATED per scene and branch (no live TTS in the player path) so voice latency is zero. Live generation only in the offline build step.
- Voice input: Web Speech API when available, with keyboard and spoken-number fallback. Never require a microphone.
- Audio checks (hooks): duration <= 90 s per scene; loudness within -19 to -15 LUFS integrated (ffmpeg `loudnorm`/`ebur128`).
- TTS: local open-source engine (Piper) for development; a licensed cloud voice only behind an MCP server with a spending cap. Record every voice and its license in `THIRD_PARTY.md`.
- Live demo URL runs in Replay Mode by default: static files only, no secrets, no paid calls.
- Property-based tests (graph): every scene reachable from start; no dead ends (every non-ending scene has >=1 choice with a valid target);
  every ending reachable; every scene has audio + transcript; no cycles without an exit; max path duration bounded.
- After finishing any task, append one line to docs/kiro-journal.md (date, mode, model, what changed).
