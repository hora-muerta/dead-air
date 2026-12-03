# Shot list: Dead Air demo video

Build: commit `644aeba` on `spec/radio-visual-polish`. Total: **2:37**. Times match `script.md` and
`captions.en.srt`.

Sources: **Live** = screen recording of the game in the browser. **Kiro** = the Kiro window. **Terminal** = a
terminal window. **Edit** = made in the video editor from material already recorded.

Record gameplay as a few long takes (one per Station), then cut. Times below are times in the final cut.

## Shots

| # | Start | End | On screen | Audio | Source | Action to capture |
|---|---|---|---|---|---|---|
| 1 | 0:00 | 0:07 | Black. Text "Use headphones." | [static], then the host: "Three a.m. bulletin from XDAM, the dead hour." | Edit (audio from shot 3's take) | Take the static and the first sentence of the no-name bulletin from the Tower take. Cut after "the dead hour." |
| 2 | 0:07 | 0:19 | Notice screen in English. Name and city fields **empty**. Focus ring moves with Tab to "Start with headphones". | VO-01 to VO-03 | Live | Load the page with a clean profile. Language English (the default). Press Tab until "Start with headphones" has focus. Press Enter at 0:18. |
| 3 | 0:19 | 0:36 | The radio on the Tower (88.3). First_Person_View at node `f6_landing`: amber floor grid, horizon line, a low Sound_Light ahead (the stairwell). **No doorway frames.** Caption box visible. | [static], the no-name bulletin (cut), then the `f6_landing` narration, cut to "This is Dead Air, and you are on the sixth floor. The lights are out." and "Will you take the stairs, or knock on 6B?". VO-04 and VO-05 over the ambience. | Live | Do not touch any key until the narration ends. Wait for both clips to finish before shot 4, so no hint plays (the first hint plays after 20 s idle; press E well before that). |
| 4 | 0:36 | 0:43 | Key label "E · Listen around". Two doorway frames fade in: centre (`stairs_down`, heading 0) and right wall (`door_6b`, heading 90). | System voice: "Options. One: go down. Two: knock on six B." | Live | Click into the game surface first (or Tab to it), then press **E** (or the "Listen" key on the Move pad). |
| 5 | 0:43 | 0:49 | The pan: the view turns right in 400 ms; the 6B doorway slides to the centre, the stairs doorway moves to the left wall, the television's light comes in front. Then the pan back. | [turn click] "Knock on six B." [turn click] "Go down." | Live | Press **→ (ArrowRight)**, wait 3 s, press **← (ArrowLeft)**. Facing is back to 0. |
| 6 | 0:49 | 0:57 | The walk: the grid moves forward one cell; node `f5_landing` fades in with its sound lights (elevator hum ahead right, footsteps below). No doorways. | [footsteps] then `f5_landing` narration, cut after "Below you, footsteps." | Live | Press **↑ (ArrowUp)**. This takes exit `stairs_down` to `f5_landing`. |
| 7 | 0:57 | 1:08 | The dial tunes to 94.7 The Maze: the needle slides, static, then the Maze view at `m_entrance`, then the walk into `m_hall`. | [tuning static]; "This is 94.7, and the fair is closed." (cut); [footsteps, echoing]; "Mirrors on every side." ... "Which way?" | Live | Tab to the Station dial, press **→** once to pick "94.7 · The Maze" (or click it). After the first sentence, click or Tab back into the game surface and press **↑** (exit `in` to `m_hall`). Wait for "Which way?". |
| 8 | 1:08 | 1:27 | **Screen off**: picture faded to black in the edit (1 s fade in, 1 s fade out). Only the burned-in key labels "H · Help", "→ Turn right", "↑ Forward". | VO-06; hint: "Turn slowly and listen to your steps. A long echo means the way is open."; "Options. One: go out. Two: the left path. Three: the right path."; [long echo] "The right path."; [footsteps] | Live, darkened in Edit | At `m_hall` press **H**, wait for the options, then **→** (faces exit `right_path`, the echo cue is long), then **↑** (to `m_right`). |
| 9 | 1:27 | 1:33 | Picture back. Node `m_right`, then turning left and walking. | "Keep going toward the music." (cut); "Toward the music."; [footsteps, music box waltz] | Live | Wait for the end of the `m_right` narration. Press **←** (faces `to_carousel`), then **↑** (to `m_carousel`). |
| 10 | 1:33 | 1:47 | Node `m_carousel`: the bells are a moving Sound_Light with its Trail (dots that fade within 700 ms), crossing the view. Waltz light steady. | `m_carousel` narration, cut after "Count them."; then [carousel bells circling] | Live | Do nothing for at least 16 s so the bells (8 s orbit) cross the front of the view at least once. Use the part where the light crosses the screen. Act before 20 s idle so the hint does not play. |
| 11 | 1:47 | 1:53 | Walk to `m_gate`, then the lock prompt. | "The gate." (cut); [low locked tone]; "The little lock rings once. How many ride the carousel?" | Live | Press **↑** (exit `to_gate` to `m_gate`). After the narration, press **Enter**. The exit ahead is `gate` (verb open, `requiresLock: "bells"`), so the engine plays the locked cue and the lock prompt. |
| 12 | 1:53 | 1:58 | The Say box under the caption, "No microphone? Type what you would say", with `four` typed in it; at 1:57.5 Enter, and the box clears. The knob row with "Hold to talk" (unpressed) is in frame. At the chime the tube glow rises once (the `lock_open` flourish, 800 ms). The typed text is not echoed in the caption. | VO-06b; no game sound while typing; [unlock chime] at 1:57.6 | Live | Click into the Say box, type `four`, press **Enter** at 1:57.5, after VO-06b ends. Keep the knob row and the Say box both in frame. Do **not** press "Hold to talk" or Space on the game surface. Do **not** press the 4 key: number keys pick options, not answers. |
| 13 | 1:58 | 2:10 | The lock opens and the view walks to the ending `end_maze_escape`; the ending screen. | "Four. The lock rings four times, and the chain slides to the ground."; "The gate opens onto the dark parking lot." (cut) "You are out of the fair. Turn the dial." | Live | No action. Let the clips play. |
| 14 | 2:10 | 2:17 | Kiro: `.kiro/specs/radio-visual-polish/requirements.md` at "Requirement 19: First_Person_View" (about line 402), then `tasks.md` at "24. First_Person_View (Requirement 19)" (about line 473) with the sub-tasks checked. | VO-07, VO-08 | Kiro | Open the spec in the Kiro spec view. Scroll slowly. Do not show the Kiro chat panel. |
| 15 | 2:17 | 2:24 | Kiro: `story/maze.json` open; a save fires the hook **validate-world** (`.kiro/hooks/validate-world.json`, trigger PostFileSave, matcher `story/[^/]+\.json$`). Its output shows `validate:world`, `check:content` and the `npm test` summary. | VO-09, VO-10 | Kiro | Add one blank line at the very end of `story/maze.json`, save; the hook runs. Then delete the line and save again. Run `git status`: it must show no change before you go on. Show the first run's output. |
| 16 | 2:24 | 2:29 | Terminal: the end of `npm test`: "Test Files 25 passed (25)", "Tests 734 passed (734)". | VO-11 | Terminal | Run `npm test` in the clean clone. Show only the last lines. If any test fails, do not cut around it: stop and report it (see `README.md`). |
| 17 | 2:29 | 2:32 | The Credits dialog: "Based on Dead Air (La Hora Muerta) by the Dead Air team", the copyright, the license, the voices. | VO-12 | Live | On the radio, Tab to "Credits" and press Enter. Close it with Escape after the take. |
| 18 | 2:32 | 2:37 | End card: "Dead Air", "Play: [LIVE URL]", "Code: github.com/hora-muerta/dead-air", "Use headphones." | VO-13, VO-14 | Edit | Plain amber text on black. No logos. Fade to black at 2:37. |

## Pre-recording checklist

Browser and page

- [ ] Use a browser with a **new, clean profile**: no extensions, no bookmarks bar, no signed-in account, no saved
      form data. The video uses no voice input, so any browser works.
- [ ] Record the **page only**. Use an app or kiosk window, or crop the capture to the page. No tab strip, no address
      bar, no browser or OS logo, no taskbar or dock.
- [ ] Viewport 1280×900, browser zoom 100 %. In the edit, scale the capture into a 1920×1080 black frame.
- [ ] Turn **off** "reduce motion" in the OS for the gameplay takes, so the pan, the walk and the Trail play.
- [ ] The video uses no microphone. Never press "Hold to talk" or hold Space on the game surface in a take.
- [ ] Clear site data for `127.0.0.1:5173` (or the live host) before the first take: the Notice screen must show,
      and the name and city fields must be **empty**. Never type a real name or city. If a later take needs them,
      use an obvious placeholder such as "Test Listener" and "Test City".
- [ ] Intensity stays at 1 (mild, the default).
- [ ] The URL is ready: `http://127.0.0.1:5173/` from `npm run dev`, or the live URL in Replay Mode.

Machine and audio

- [ ] Notifications off (do-not-disturb on). Close chat apps, mail and every unrelated window and tab.
- [ ] Headphones on. Record the game's output digitally (system audio capture), not through a microphone, at 48 kHz.
- [ ] No human voice is recorded. Mute or disconnect any microphone input in the recorder.
- [ ] Do not run a GPU job while recording.

Privacy for the Kiro and terminal shots (shots 14 to 16)

- [ ] Work in a **fresh clone at a neutral path**, for example `git clone <repo> /tmp/dead-air` (or a separate OS user
      named `demo`). A fresh clone has no `.private/` folder and no `.env.local`. Never open the everyday working copy
      for these shots.
- [ ] In the Kiro window, close every unrelated editor tab, the chat panel and any panel with history. Hide or crop
      the account avatar, the window title bar if it shows a path, and the status bar if it shows a user or host.
- [ ] In the terminal, hide the prompt: run `PS1='$ '` (bash) first, then `clear`. The prompt must not show a
      username, a machine name or a home path.
- [ ] Before each take, check what is visible: no home path, no username, no machine name, no email, no IP, no key,
      no `.private/`. Commit author lines must not be on screen.
- [ ] After shot 15, `git status` in the clone shows no change.

## Notes

- The doorway shot (4) depends on the Known_Exit rule (Requirement 19.7): doorways appear only for exits the
  Engine has named through `offer_options` or an `announce` of an exit or of the options list. A turn also names the
  exit it faces, so do shot 4 **before** the first turn.
- Shot 8's picture is darkened in the edit to show the screen-off experience. Say nothing in the VO that suggests
  the game itself turned the screen off.
- The carousel narration says the bells pass the left ear first; the orbit goes right first. Do not add a VO line
  about the direction.
- The privacy-gate hook (`.kiro/hooks/privacy-gate.json`, PostTaskExec, runs the security-gate skill after each spec
  task) is real but needs a spec task to run. Do not run a spec task just for the video. Shot 15 uses validate-world.
