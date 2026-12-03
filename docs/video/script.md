# Demo video script: Dead Air

Build: commit `644aeba` on branch `spec/radio-visual-polish` (see `README.md` in this folder).
Total length: **2:37**. Hard limit for this cut: under 2:45.

How to read this script:

- **VO** is the voice-over, rendered with a synthetic voice (see `README.md`, "Voice-over"). Times are when the
  line plays. Numbers are written the way they must be spoken.
- **GAME** is real in-game audio from the recording: the host (synthetic ZONOS3-Mini voice), system lines and the
  game's own procedural sounds. Duck game audio about 10 dB under every VO line.
- **ON SCREEN** is burned-in text. Captions come from `captions.en.srt` and are not burned in.
- Every time below matches `shot-list.md` and `captions.en.srt`.

---

## 1. Hook (0:00 to 0:07)

ON SCREEN (0:00 to 0:07, centred, amber on black): **Use headphones.**

GAME (0:00.5 to 0:02.4): [radio static]

GAME (0:02.5 to 0:06.5), host: "Three a.m. bulletin from XDAM, the dead hour."

Source: the opening of the Tower's no-name bulletin (`story/tower.json`, `bulletin.noName`), taken from the shot 3
recording. Trimmed with a cut after the first sentence.

## 2. Who it is for (0:07 to 0:19)

ON SCREEN: the Notice screen in English. The name and city fields are empty.

VO (0:07.0 to 0:10.8): "This is Dead Air, a horror radio drama you play with your voice."

VO (0:11.0 to 0:13.8): "It's made for blind and low-vision players."

VO (0:14.0 to 0:17.0): "You can finish it with the screen off."

Action at 0:18: focus is on "Start with headphones"; the player presses Enter.

## 3. The Tower, first node (0:19 to 0:36)

ON SCREEN (0:19 to 0:23, small, top left): **88.3 · The Tower**

GAME (0:18.0 to 0:19.4): [static]

GAME (0:19.5 to 0:22.9), host: "This is Dead Air, and you are on the sixth floor."

GAME (0:23.0 to 0:24.8), host: "The lights are out."

(Cut inside the narration.)

GAME (0:25.0 to 0:28.0), host: "Will you take the stairs, or knock on 6B?"

VO (0:28.2 to 0:32.8): "The radio shows where you stand: a floor, a horizon, a light for each sound."

VO (0:33.0 to 0:35.8): "No doorways yet. The host hasn't named any."

Picture: the First_Person_View at node `f6_landing`. Amber floor grid fading into the dark, one horizon line, a soft
Sound_Light low and ahead where the stairwell breathes. No doorway frames.

## 4. Listen around: doorways appear (0:36 to 0:43)

ON SCREEN (0:36 to 0:41, small key label, bottom right): **E · Listen around**

GAME (0:36.5 to 0:41.0), system voice: "Options. One: go down. Two: knock on six B."

Picture: two doorway frames fade in. One in the centre (the stairs, `stairs_down`) and one on the right wall
(apartment 6B, `door_6b`). They are the exits the audio has just named.

## 5. A turn: the pan (0:43 to 0:49)

ON SCREEN (0:43 to 0:46): **→ Turn right**, then (0:46 to 0:49) **← Turn left**

GAME (0:43.0 to 0:44.0): [turn click]

GAME (0:44.1 to 0:46.0), system voice: "Knock on six B."

GAME (0:47.0 to 0:48.8): [turn click] "Go down."

Picture: the view pans right in 400 ms. The 6B doorway slides to the centre and the television's light comes in
front. The left turn pans back.

## 6. A walk (0:49 to 0:57)

ON SCREEN (0:49 to 0:52): **↑ Forward**

GAME (0:49.0 to 0:50.0): [footsteps on stairs]

GAME (0:50.1 to 0:51.5), host: "Fifth floor."

GAME (0:51.6 to 0:55.4), host: "The elevator hums ahead and to your right, its doors half open."

GAME (0:55.5 to 0:57.0), host: "Below you, footsteps."

Picture: the floor grid moves forward one cell. The new place, `f5_landing`, fades in with its own sound lights.
No doorways, because the host has not named an exit here yet.

## 7. The Maze: tuning (0:57 to 1:08)

ON SCREEN (0:57 to 1:01, small, top left): **94.7 · The Maze**

GAME (0:57.2 to 0:59.0): [tuning static]

GAME (0:59.1 to 1:02.5), host: "This is 94.7, and the fair is closed."

(Cut. The player walks in with ↑.)

GAME (1:02.7 to 1:03.7): [footsteps, echoing]

GAME (1:03.8 to 1:05.8), host: "Mirrors on every side."

GAME (1:06.0 to 1:07.5), host: "Which way?"

## 8. Screen off (1:08 to 1:33)

Picture: in the edit, fade the picture to black over 1 second at 1:08. Only the burned-in key labels stay. The
audio and the captions are the real recording. Bring the picture back over 1 second at 1:27.

VO (1:08.0 to 1:11.8): "Now the screen goes dark. Everything you need is in the sound."

ON SCREEN (1:12 to 1:17): **H · Help**

GAME (1:12.5 to 1:15.0), host: "Turn slowly and listen to your steps."

GAME (1:15.1 to 1:17.4), host: "A long echo means the way is open."

GAME (1:17.6 to 1:22.0), system voice: "Options. One: go out. Two: the left path. Three: the right path."

ON SCREEN (1:22 to 1:25): **→ Turn right**

GAME (1:22.1 to 1:23.4): [long echo]

GAME (1:23.5 to 1:25.0), system voice: "The right path."

ON SCREEN (1:25 to 1:27): **↑ Forward**

GAME (1:25.2 to 1:27.0): [footsteps]

(Picture returns.)

GAME (1:27.5 to 1:29.5), host: "Keep going toward the music."

ON SCREEN (1:29.8 to 1:33): **← Turn left**, then **↑ Forward**

GAME (1:30.0 to 1:31.5), system voice: "Toward the music."

GAME (1:31.7 to 1:33.0): [footsteps, a music box waltz grows louder]

## 9. The carousel bells (1:33 to 1:47)

GAME (1:33.5 to 1:35.4), host: "You are at the carousel."

GAME (1:35.5 to 1:38.9), host: "It turns slowly around you, and bells ride on it,"

GAME (1:39.0 to 1:43.4), host: "ringing as they pass your left ear, then behind you, then your right."

GAME (1:43.5 to 1:45.0), host: "Count them."

GAME (1:45.1 to 1:47.0): [carousel bells circling]

Picture: node `m_carousel`. The bells are a moving Sound_Light with a fading Trail. They cross the view while they
are in front of the player.

## 10. A lock opened by listening (1:47 to 2:03)

ON SCREEN (1:47 to 1:49): **↑ Forward**, then (1:48.6 to 1:50) **Enter · Act**

GAME (1:47.2 to 1:48.6), host: "The gate."

(Cut inside the `m_gate` narration.)

GAME (1:48.8 to 1:49.8): [low locked tone]

GAME (1:49.9 to 1:53.0), host: "The little lock rings once. How many ride the carousel?"

ON SCREEN (1:53 to 1:58): **Type · Enter**

VO (1:53.2 to 1:56.5): "Type the answer, or hold to talk."

Picture (1:53 to 1:57.5): the player clicks into the Say box ("No microphone? Type what you would say"), types
"four" and presses Enter at 1:57.5. The box clears. The knob row stays in frame with "Hold to talk" unpressed; it is
not used. The typed text is not echoed in the caption, and no sound plays while typing.

GAME (1:57.6 to 1:58.7): [unlock chime] (the `unlock` cue; the tube glow rises once, the `lock_open` flourish)

GAME (1:58.8 to 2:03.0), host: "Four. The lock rings four times, and the chain slides to the ground."

## 11. The ending (2:03 to 2:10)

GAME (2:03.2 to 2:06.2), host: "The gate opens onto the dark parking lot."

(Cut inside the `end_maze_escape` narration.)

GAME (2:06.5 to 2:09.5), host: "You are out of the fair. Turn the dial."

Picture: the ending screen of the Maze.

## 12. How Kiro built it (2:10 to 2:29)

ON SCREEN (2:10 to 2:17): **Kiro spec: radio-visual-polish**

VO (2:10.0 to 2:12.4): "Kiro built this view from a spec."

VO (2:12.5 to 2:16.8): "Requirement nineteen became task twenty-four, with property tests for every motion."

Picture: `requirements.md`, Requirement 19 "First_Person_View", then `tasks.md`, task 24 with its sub-tasks checked.

ON SCREEN (2:17 to 2:24): **Hook: validate-world**

VO (2:17.0 to 2:20.4): "A hook re-checks the story graph when a station file is saved."

VO (2:20.5 to 2:23.6): "No dead ends. No room you can't reach."

Picture: a save of `story/maze.json` fires the `validate-world` hook (`.kiro/hooks/validate-world.json`).

ON SCREEN (2:24 to 2:29): **npm test**

VO (2:24.0 to 2:27.0): "All seven hundred thirty-four tests pass."

Picture: the terminal summary "Test Files 25 passed (25)" and "Tests 734 passed (734)".

## 13. Close (2:29 to 2:37)

Picture: the Credits dialog opened from the keyboard (Tab to "Credits", Enter). It shows the line "Based on Dead Air
(La Hora Muerta) by the Dead Air team", the license and the synthetic voices.

VO (2:29.0 to 2:32.0): "It's free software, and every voice is synthetic."

End card (2:32 to 2:37), amber on black:

- **Dead Air**
- **Play: [LIVE URL]** (Replay Mode, no login)
- **Code: github.com/hora-muerta/dead-air** (AGPL-3.0-or-later)
- **Use headphones.**

VO (2:32.2 to 2:35.0): "Play it in your browser at [LIVE URL, spoken]."

VO (2:35.1 to 2:36.8): "Use headphones."

Fade to black at 2:37.0.

---

## VO lines for rendering (in order)

Render each line as its own clip. File names are a suggestion; keep the clips outside the repository. vo-06b was
added after vo-07 to vo-14 were numbered; the suffix keeps the other numbers stable.

| # | Start | Line |
|---|---|---|
| vo-01 | 0:07.0 | This is Dead Air, a horror radio drama you play with your voice. |
| vo-02 | 0:11.0 | It's made for blind and low-vision players. |
| vo-03 | 0:14.0 | You can finish it with the screen off. |
| vo-04 | 0:28.2 | The radio shows where you stand: a floor, a horizon, a light for each sound. |
| vo-05 | 0:33.0 | No doorways yet. The host hasn't named any. |
| vo-06 | 1:08.0 | Now the screen goes dark. Everything you need is in the sound. |
| vo-06b | 1:53.2 | Type the answer, or hold to talk. |
| vo-07 | 2:10.0 | Kiro built this view from a spec. |
| vo-08 | 2:12.5 | Requirement nineteen became task twenty-four, with property tests for every motion. |
| vo-09 | 2:17.0 | A hook re-checks the story graph when a station file is saved. |
| vo-10 | 2:20.5 | No dead ends. No room you can't reach. |
| vo-11 | 2:24.0 | All seven hundred thirty-four tests pass. |
| vo-12 | 2:29.0 | It's free software, and every voice is synthetic. |
| vo-13 | 2:32.2 | Play it in your browser at [LIVE URL, spoken]. |
| vo-14 | 2:35.1 | Use headphones. |

If a rendered line runs longer than its slot, shorten the words, not the gap to the next line. Keep the captions in
step with any change.

## Where each claim comes from

| Claim | Evidence in the repository |
|---|---|
| Playable with the screen off; built for blind and low-vision players | `.kiro/steering/product.md`, `docs/front-contract.md` section 7 |
| Doorways only for exits the audio has named | `.kiro/specs/radio-visual-polish/requirements.md` Requirement 19.5 and 19.7; `src/player/exits.ts` `knownExitsStep` |
| Pan, walk, Sound_Lights and Trail | Requirement 19.8 to 19.13; `src/player/visualizer.ts`; `src/player/main.ts` |
| Property tests for every motion | `tasks.md` task 24.6 (Property 13: Pan, Walk_Motion, Idle_Sway, Light_Flicker) and 24.7 (Property 8: Trail); `test/radio-visual.properties.test.ts` |
| The bells lock opens by listening | `story/maze.json`: node `m_gate`, lock `bells`, exit `gate` (`requiresLock: "bells"`), answers "4" and "four bells"; `src/intent/answer.ts` turns "four" into "4"; `tools/e2e/play-all.mjs` plays the same path with the answer "four" |
| The answer can be typed, or spoken with push-to-talk | `index.html` `#say-form` and `#btn-talk`; `src/player/i18n.ts` `sayLabel` ("No microphone? Type what you would say") and `talk` ("Hold to talk"); `src/player/main.ts` say-form submit handler sends the text through `resolveUtterance` to `step` |
| A hook re-checks the story graph on save | `.kiro/hooks/validate-world.json`: PostFileSave on `story/*.json`, runs `npm run validate:world && npm run check:content && npm test` |
| No dead ends, no unreachable room | `README.md` "How it works" (the validator); `src/engine/validate.ts` |
| 734 tests pass | `npm test` at this build: 25 files, 734 tests (see `README.md` in this folder) |
| Free software | `LICENSE` (AGPL-3.0-or-later), `NOTICE` |
| Every voice is synthetic | `THIRD_PARTY.md`: host voices are ZONOS3-Mini with synthetic speaker references designed with VoxCPM2; the VO voice is Piper `en_US-joe-medium` |
| Replay Mode, no login | `src/adapters/live-llm-mapper.ts` `liveGuideUrl()` returns null unless `VITE_GUIDE_URL` is set; `.kiro/steering/tech.md` |

Note for the editor: the carousel narration says the bells pass the left ear first. The sound and the view follow
the orbit in `src/engine/radar.ts`, which goes right first (open question logged in `docs/kiro-journal.md`, 2 Dec
2026). The VO makes no claim about the direction, so the video is accurate either way.
