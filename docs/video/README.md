# Demo video: how to record, mix and upload

Status: **planned, not recorded. Needs human review** before upload: a person watches the full export with sound.

Files in this folder:

- `script.md`: narration, in-game lines and on-screen text, with times.
- `shot-list.md`: every shot with times, source and the exact actions, plus the pre-recording checklist.
- `captions.en.srt`: English captions for the whole video, 55 cues, last cue ends at 2:36.8.

Target length: **2:37** (limit for this cut: under 2:45; contest limit: under 3:00).

## Build

- Frozen at commit **`644aeba`** on branch **`spec/radio-visual-polish`** ("radio-visual-polish: task 24
  First_Person_View").
- The later commit `3d6baca` changes only `.kiro/specs/radio-visual-polish/tasks.md` (it tracks Property 15, task
  24.13). The game, the story data and the tests are the same, so recording from either commit gives the same game.
  Check with `git diff --stat 644aeba 3d6baca`.
- At this build `npm test` reports **25 test files and 734 tests**. This was checked by running it on 2 Dec 2026, and
  it matches the 2 Dec journal entry in `docs/kiro-journal.md`.
- **Flaky test, open:** in 1 of 7 runs on 2 Dec 2026, one test failed ("1 failed | 733 passed"); the other 6 runs
  passed 734 of 734. The failing test was not identified. Before recording shot 16, run `npm test` a few times. If a
  failure shows, report it to the engine owner. Do not cut around it, and do not show a run you had to repeat
  without saying so.

## Run it

```bash
git clone <repo> /tmp/dead-air      # neutral path; a fresh clone has no .private/ and no .env.local
cd /tmp/dead-air
git checkout 644aeba                # or stay on spec/radio-visual-polish (3d6baca), same game
npm ci
npm run dev                         # Vite on http://127.0.0.1:5173/
```

Open `http://127.0.0.1:5173/` in a browser with a clean profile. The video uses no voice input: the answer in
shot 12 is typed in the Say box, so any browser works and no microphone is used.

**Replay Mode.** The game runs in Replay Mode unless `VITE_GUIDE_URL` is set to an `https://` address
(`src/adapters/live-llm-mapper.ts`, `liveGuideUrl()`). In Replay Mode the player makes no network calls to a guide
model: static files only, no secrets, no paid calls, no login. Do not set `VITE_GUIDE_URL` for the recording. The
live URL for judges serves the same static build in Replay Mode. The live URL is still pending in the root
`README.md`. Replace `[LIVE URL]` in `script.md`, `shot-list.md` (shot 18) and `captions.en.srt` (cue 54) before
the final export.

## What a human must do

Every step below needs a person. No agent recorded, mixed or listened to anything for this video.

| Step | Shots | What |
|---|---|---|
| Record gameplay | 2 to 13, 17 | Screen and system audio of the game, following `shot-list.md`. |
| Record Kiro and terminal | 14 to 16 | In the fresh clone at a neutral path, with the privacy checklist done. |
| Render the voice-over | VO-01 to VO-14, plus VO-06b | See "Voice-over" below. |
| Edit | 1, 8, 18 | Cuts, the screen-off fade in shot 8, key labels, end card, ducking. |
| Fill in the live URL | 18, cue 54, VO-13 | When the live URL exists. |
| Listen check | all | See "Listen check" below. |
| Upload | all | See "Upload" below. |

## Voice-over

- Use a synthetic voice listed in `THIRD_PARTY.md`. The suggested voice is Piper **`en_US-joe-medium`** (dataset
  license CC0-1.0, installed by `npm run setup:tts`). It runs on the CPU, so it needs no GPU, and it sounds different
  from the in-game host.
- Render each line of the "VO lines for rendering" table in `script.md` as its own clip, for example:
  `echo "It's made for blind and low-vision players." | piper --model <path to en_US-joe-medium.onnx> --output_file vo-02.wav`.
- Keep the VO clips and all video project files **outside the repository**. Do not put them in `public/audio/`.
- Never clone a real person's voice and never use a reference recording of a real person.
- If you use the ZONOS3-Mini host voice instead, run `nvidia-smi` first and stop if another model is loaded. The
  repo has no tool that renders free text for the video, so this is a manual step.

## Loudness

Targets for YouTube: about **−14 LUFS integrated**, true peak at or below **−1 dBTP**. The game clips are mastered
near −16.4 LUFS (`public/audio/manifest.json`), so the final mix needs a small gain step.

1. In the editor, duck the game audio about 10 dB under each VO line. Keep the game's binaural mix as stereo.
2. Export the mixed audio as WAV (`mix.wav`).
3. Pass 1, measure:
   `ffmpeg -i mix.wav -af loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json -f null -`
4. Pass 2, apply with the measured values from pass 1:
   `ffmpeg -i mix.wav -af loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=<I>:measured_TP=<TP>:measured_LRA=<LRA>:measured_thresh=<thresh>:offset=<offset>:linear=true -ar 48000 mix-14.wav`
5. Mux `mix-14.wav` with the picture and export (H.264, AAC 320 kb/s, 48 kHz).
6. Measure the exported file and write the numbers here:
   `ffmpeg -i dead-air-demo.mp4 -af ebur128=peak=true -f null -`

| Measure | Target | Measured |
|---|---|---|
| Integrated loudness | about −14 LUFS | _not measured yet_ |
| True peak | ≤ −1 dBTP | _not measured yet_ |
| Loudness range | (for information) | _not measured yet_ |
| Length of the export | under 2:45 | _not measured yet_ |

## Listen check

**Needs human listen.** Machine checks do not prove the audio is clear. Before upload, a person listens to the full
export with headphones and confirms:

- every VO line is clear and correctly pronounced ("XDAM", "ninety-four point seven", "seven hundred thirty-four");
- the host stays intelligible under the VO ducking and after the radio filter;
- left, right and behind are audible in the binaural parts (bells, turns, echoes);
- nothing clips;
- the captions are in sync with the sound.

## Checks before upload

- [ ] The export is under 2:45 (measured on the file).
- [ ] The captions load in YouTube Studio and stay in sync to the end.
- [ ] Every claim matches the "Where each claim comes from" table in `script.md`.
- [ ] Search the script, the captions and the end card for a company name, a trademark or a personal name. Allowed:
      Kiro (contest), the credited voice and model names, the repository address.
- [ ] No screen shows a home path, a username, a machine name, an email, an IP, a key or `.private/`.
- [ ] The name and city fields are empty in every frame.
- [ ] The live URL works in a clean browser, in Replay Mode, with no login.
- [ ] A person has watched the full export with sound.

## Upload

- YouTube, visibility **Public**. Not made for kids (the game's notice says ages 13 and up).
- Title: "Dead Air: a horror radio drama you play with your voice (Kiroween 2026)".
- Upload `captions.en.srt` as **English** subtitles (Subtitles, Upload file, With timing).
- Description: one line on what the game is, the live URL, the repository URL, the license (AGPL-3.0-or-later),
  "Use headphones.", and these credits, as in `THIRD_PARTY.md`:
  - Host voices: ZONOS3-Mini (Apache-2.0 weights), with synthetic speaker references designed with VoxCPM2
    (Apache-2.0). No real person's voice.
  - Voice-over: Piper `en_US-joe-medium` (CC0-1.0 dataset), or the voice actually used.
  - All sound effects, ambiences and music: synthesized in the game's own code.
  - "Based on Dead Air (La Hora Muerta) by the Dead Air team".
- Put the YouTube link in the Devpost submission.
