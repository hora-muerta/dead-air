---
name: demo-video
description: Plan the Dead Air demo video for Devpost. Use when preparing the submission video. Produces a script and shot list under docs/video/ for a video under 3 minutes in English, with real gameplay only, no third-party music or trademarks, captions as an SRT file, and YouTube loudness near -14 LUFS.
---

# Demo video

Plan and document the Devpost demo video. This skill produces documents. A person records and uploads the video.

## Requirements

- Under 3 minutes in total. Aim for 2:45 so there is margin.
- English: narration, on-screen text and captions. Spanish may appear only as in-game audio, with English captions.
- Public on YouTube.
- Real gameplay only. Do not mock up screens or show features that do not exist.
- No third-party music, sound effects or trademarks. Use only the game's own audio and voices. Do not show other companies' logos or product names beyond what the contest requires. Do not use stock footage.
- Show only what really happened. Every claim about how Kiro built the game must match the repo: the spec in `.kiro/specs/`, the hooks in `.kiro/hooks/`, the voice rendering, the property tests. If a thing was not done, do not show it. If a tool was used by a person and not by Kiro, say so.
- No secrets on screen: no keys, tokens, hostnames, IPs, machine paths or personal data. Use a test name and city, not a real person's.
- Captions as an SRT file. Burned-in text is optional and must not replace captions.

## Structure and time budget

| Time | Part | Content |
|---|---|---|
| 0:00 to 0:10 | Hook | Black screen. Text: "Use headphones." Static, then the host's voice. |
| 0:10 to 0:30 | Who it is for | Blind and low-vision players. A horror game that can be finished with the screen off. State the problem and the idea in two or three sentences. |
| 0:30 to 1:35 | Play one station end to end | One station (for example Tower, 88.3) with captions on. Show the dial, the host's question, a spoken answer, a keyboard answer, a lock opened by listening, and an ending. Keep real timing, trimmed with cuts only. |
| 1:35 to 2:30 | How Kiro built it | Spec (requirements, design, tasks). Steering files. Hooks firing on a save or a task. A voice rendered through the tool the project uses (show an MCP server only if one was really used). Property tests passing (`npm test`). |
| 2:30 to 2:50 | Close | Accessibility notes, license, live URL on screen and spoken, repo URL. |

## Deliverables in `docs/video/`

1. `script.md`: spoken narration with timing, one block per part, written for the ear (see the voice-direction skill). Include on-screen text.
2. `shot-list.md`: a table with shot number, start and end time, what is on screen, audio, source (live recording, terminal, Kiro panel), and the action needed to capture it. Add a pre-recording checklist: browser zoom, clean profile, notifications off, test name and city set, URL ready.
3. `captions.en.srt`: valid SRT, one cue per sentence, at most two lines of 42 characters, 1 to 6 seconds per cue, no overlaps, and timings that match the script. Also caption the in-game audio, including Spanish lines (translated to English) and meaningful sounds in brackets, such as [static] or [door creaks].
4. `README.md` (short): how to record, the loudness step, and how to upload.

## Audio and loudness

- Mix to about -14 LUFS integrated, true peak at or below -1 dBTP, for YouTube.
- Measure with ffmpeg `ebur128` (or `loudnorm` in two passes) and record the measured numbers in `docs/video/README.md`.
- Keep the game's audio and the voice-over from fighting: duck game audio under the voice-over.
- The game audio is binaural. Record it with headphones-style output and say "use headphones" in the video.

## Checks before upload

- Total length under 3:00, measured on the exported file.
- Every claim in the script has a matching file or command in the repo.
- Search the script and SRT for a company name, a trademark or a personal name that should not appear.
- Captions play in sync, and the file loads in YouTube Studio.
- The live URL works from a clean browser in Replay Mode, with no login.
- Mark the video **needs human review**: a person watches the full export with sound before upload.
