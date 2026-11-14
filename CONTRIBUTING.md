# Contributing to La Hora Muerta (Dead Air)

This guide covers what you need before your first change: setup, how the `.kiro` folder works, the branch
workflow, commit identity, the public-safe rules and the audio pipeline.

Read `AGENTS.md` and the spec for the area you will touch before you change code.

## Requirements

- Node.js 22.18 or newer. Check with `node -v`. The code runs TypeScript without a build step.
- git.
- Kiro, if you want the spec, steering, skill, hook and MCP setup described below. The game, the tests and the
  build run without Kiro.
- Optional: an NVIDIA GPU with ZONOS3, only for rendering new audio. See [Audio](#audio).

## Setup

```bash
git clone <repository URL>
cd hora-muerta
npm ci
npm test
```

`npm test` must report **352 passing tests** in 18 files. If the count is different or a test fails, check your
Node version and run `git status` to make sure your working tree is clean before you change anything.

Other commands:

- `npm run dev` starts the game locally. Open the printed URL in Chrome or Edge.
- `npm run lint` and `npm run typecheck` check the code.
- `npm run build:replay` runs the full release gate: world validation, content check, audio check, coverage check,
  tests and the build. It writes `dist/`, which git ignores.

`npm ci` may print moderate advisories for development tools. The accepted one is listed under "Accepted
advisories" in `THIRD_PARTY.md`. `npm run check:deps` fails only on high or critical findings and needs a network
connection.

## The `.kiro` folder

Kiro reads `.kiro/` from the repository root. Keep it there. Never add it to `.gitignore`.

- **Specs** (`.kiro/specs/`). Each spec folder holds `requirements.md`, `design.md` and `tasks.md`.
  `dead-air-story-engine` covers the game and its story. `voice-mcp` covers the local voice tool and the Player change.
  Work through the tasks in order. Tick a task only after its checks pass.
- **Steering** (`.kiro/steering/`). Guidance that Kiro loads into sessions: product, accessibility, tech conventions
  and hackathon rules. Most files load in every session. `story-authoring.md` loads only when you edit files in `story/`.
- **Skills** (`.kiro/skills/`). Procedures that Kiro loads when a request matches the skill's description:
  - `security-gate`: the pre-push and pre-task security check.
  - `mirror-review`: an attacker-minded review of locks, the guide model, the proxy, personal data and dependencies.
  - `voice-direction`: direction for every spoken line and for generating audio.
  - `demo-video`: planning for the submission video.
- **Hooks** (`.kiro/hooks/`). JSON files that run when an event happens. Kiro reads hooks when a session starts,
  so restart the session after you change one.
  - `a11y-review`: after you save `src/player/*` or `index.html`, checks the change against the rules in
    `docs/front-contract.md`.
  - `audio-gate`: after you save `public/audio/*` or `story/cast.json`, runs `npm run check:audio`.
  - `validate-world`: after you save `story/*.json`, runs world validation, the content check and the tests.
  - `privacy-gate`: after each spec task, runs the `security-gate` skill on the changed files.

  `audio-gate` and `validate-world` run shell commands on your machine. The other two ask the agent to run a review.
  Review a change to `.kiro/hooks/` the same way you review code.
- **MCP** (`.kiro/settings/mcp.json`). Registers `dead-air-voice`, the local voice server in `tools/voice-mcp/`.
  `list_lines` and `measure` are auto-approved. `render_line` asks for approval each time, because it starts the GPU
  server. The file holds no paths and no secrets. Each developer sets their own ZONOS3 folder in `.env.local`.

## Workflow

- Use one branch per spec, named after the spec folder. For example, `spec/voice-mcp`.
- Never commit straight to `master`. Push your branch and open a pull request into `master`. Merge only through a
  pull request.
- Work in small, verified steps. After each task, run `npm test` and commit with the task number in the message,
  for example `voice-mcp: task 5.4 server example tests`.
- After each finished task, add one line at the top of `docs/kiro-journal.md`: the date, the mode, the model and
  what changed. The newest line goes first. Two branches that add lines at the same place will conflict. When you
  resolve the conflict, keep both lines, newest first.
- `.private/` is ignored by git and holds personal notes. Keep it on your machine. Never commit it.

## Commit identity

Commit with your GitHub noreply address, the `@users.noreply.github.com` address that GitHub shows under
Settings, Emails. Set it for this repository only, so your other projects keep their own identity:

```bash
git config user.name "Your name"
git config user.email "<your noreply address>"
```

Do not commit with a personal or work email address. The `security-gate` skill checks commit authors before a push.

## Public-safe rules

This repository is public. Anyone can read everything that git tracks, so do not commit:

- machine-specific absolute paths, such as a home folder, a mount point or a drive path. In docs, write
  `$ZONOS3_DIR` or `<repo>` instead;
- IP addresses, except loopback (127.0.0.1) in tests and docs;
- your operating system user name, or any email address other than a noreply address;
- keys, tokens, passwords, `.env.local`, or the ZONOS3 session token;
- player data, such as a name or a city;
- client files, internal data, or code from other projects;
- audio or voices that you cannot redistribute. Voices must be synthetic or licensed, and each one must be listed
  in `THIRD_PARTY.md`.

Run the `security-gate` skill before every push. Run `mirror-review` when locks, the guide model, the proxy, personal
data or dependencies change, and before each release. `npm test` includes repository hygiene checks, but they do not
replace these reviews.

A new dependency needs an exact version (no `^`, `~`, `*` or `latest`), a license check, and a row in
`THIRD_PARTY.md` with its source, version, license and the date you checked the license.

Every UI change must keep the accessibility rules in `docs/front-contract.md`, section 7: keyboard and screen-reader
access, captions, reduced motion, and no innerHTML with player text.

## Audio

The game plays 300 pre-generated clips that are already committed in `public/audio/`: 170 world clips and 130
system lines. You do not need a GPU to play, test or build the game. `npm run check:audio` and
`npm run check:coverage` verify the committed clips.

You need a GPU only to render new or changed lines:

- ZONOS3-Mini runs on a local NVIDIA GPU with CUDA. Setup: [tools/zonos3/README.md](tools/zonos3/README.md).
- Kiro renders lines through the local MCP server. Setup, arguments and security notes:
  [tools/voice-mcp/README.md](tools/voice-mcp/README.md).
- Copy `.env.local.example` to `.env.local` and set `ZONOS3_DIR` to your ZONOS3 folder. Git ignores `.env.local`.
- Every rendered clip needs a human listen before anyone calls it verified. Record each new Line_Id as
  "needs human listen" in the task notes and in the journal line.
- Commit only clips rendered with ZONOS3, which is the published host voice. Do not commit clips from another engine.
- After you change a line's text, `npm run check:coverage` lists the lines that need a new render.
