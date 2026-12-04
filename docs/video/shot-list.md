# Shot list: Dead Air demo video
Build: commit `51d45a3` on `spec/radio-visual-polish`. Cut v5, total: **2:31.3**. Times match `script.md` and
`captions.en.srt`.
Sources: **Live** = screen recording of the game in the browser (1280x900). **Kiro** = the Kiro window. **Terminal** = a
terminal window. **Edit** = made in the editor from material already recorded.
Shots 16, 17 and 18 are black placeholders: each opens 0.10 s before its narrator line and closes at most 0.5 s after it.
Replace each with the real recording of the same length. The narrator lines stay where they are.
## Shots
| # | Start | End | On screen | Audio | Source | Action to capture |
|---|---|---|---|---|---|---|
| 1 | 0:00.0 | 0:10.3 | The Maze at Intensity 3: the carousel with its striped canopy and horses, ahead between the mirrors. Then the Tower lobby at Intensity 3 with the Shadow_Figure standing by the left wall (2.5 s, ambience, no speech). | no narrator; host and game sound | Live (takes D and F) | Take D: Maze, Intensity 3, walk to the carousel. Take F: save at `f2_landing` (Intensity 3, one node visited), Right and Up walk down, Left faces 270; recorded after the host has finished. |
| 2 | 0:10.3 | 0:12.5 | Title card: "Dead Air" in amber over the game's own static. | no narrator | Edit |  |
| 3 | 0:12.5 | 0:22.0 | The Notice screen in English, name and city empty. Tab moves to "Start with headphones"; Enter starts the game (static). | VO-01, VO-02, VO-03 | Live (take A) | Clean profile. Start with headphones. |
| 4 | 0:22.0 | 0:34.1 | The Tower, `f6_landing`: stairs going down in the floor of the view, the painted floor number 6 on the back wall, the television at the right edge. | VO-04; host and game sound | Live (take A) | Wait for the narration to end; VO-04 plays after the question. |
| 5 | 0:34.1 | 0:39.6 | Key label "↑ Forward". `f5_landing`: floor number 5. | no narrator; host and game sound | Live (take A) | Press Up. |
| 6 | 0:39.6 | 0:45.5 | Key label "↑ Forward". `f4_landing`: floor number 4. | no narrator; host and game sound | Live (take A) | Press Up. |
| 7 | 0:45.5 | 0:55.5 | Key label "↑ Forward". `f3_landing`: checkered floor, the hanging lamp with its cone of light. VO-05 over the ambience. | VO-05; host and game sound | Live (take A) | Press Up. Hold after "Will you go down?". |
| 8 | 0:55.5 | 1:00.7 | The Maze, 94.7. The picture opens on the Maze with its caption: `m_entrance`, then `m_hall`. | no narrator; host and game sound | Live (take B) | Click "94.7 · The Mirror Maze" on the dial; Up after the first sentence. |
| 9 | 1:00.7 | 1:12.6 | Screen off: black with burned-in key labels "H · Help" and "→ Turn right". The picture fades to black at the start. | VO-06; host and game sound | Live, darkened in the edit (take B) | Help, option three, Right. |
| 10 | 1:12.6 | 1:16.6 | The picture fades back in: the glass bends, then a turn left (key label "← Turn left"). | no narrator; host and game sound | Live (take B) | Left. |
| 11 | 1:16.6 | 1:25.5 | The carousel ahead (canopy and horses between the mirrors), then at the left edge after a turn right (bells circling), then the turn back toward the gate. | no narrator; host and game sound | Live (take B) | Up, Right, Left. |
| 12 | 1:25.5 | 1:30.7 | The gate (key label "↑ Forward"), then "Enter · Act": the lock prompt. | no narrator; host and game sound | Live (take B) | Up, Enter. |
| 13 | 1:30.7 | 1:36.3 | Key label "Type · Enter". The Say box scrolled into view with `four` typed. VO-06b plays before the typing. | VO-06B | Live (take B) | Wheel to the Say box, click, type `four`, Enter. |
| 14 | 1:36.3 | 1:46.4 | The lock opens and the ending, `end_maze_escape`. | no narrator; host and game sound | Live (take B) | No action. |
| 15 | 1:46.4 | 2:06.3 | 101.1 · The Booth. The picture opens on the Booth with its caption: portraits and the carpet runner, the phone at the right edge, then the hallway and, last, the red ON AIR lamp. VO-13 over the ambience. | VO-13; host and game sound | Live (take E) | Click "101.1 · The Booth"; Up. |
| 16 | 2:06.3 | 2:13.1 | Kiro IDE (placeholder, black): the spec, `requirements.md` Requirement 20 and `tasks.md` task 25. | VO-07, VO-08 | Kiro (to be recorded) | Open the spec in the Kiro spec view. Scroll slowly. No chat panel. |
| 17 | 2:13.1 | 2:19.7 | Kiro IDE (placeholder, black): `story/maze.json` saved; the hook `validate-world` runs. | VO-09, VO-10 | Kiro (to be recorded) | Add a blank line at the end of `story/maze.json`, save, then undo and save. `git status` must be clean. |
| 18 | 2:19.7 | 2:25.5 | Terminal (placeholder, black): the end of `npm test`, every test file and every test passing. | VO-11 | Terminal (to be recorded) | Run `npm test` in the clean clone. Show only the last lines. |
| 19 | 2:25.5 | 2:28.7 | The Credits dialog (game audio is paused while it is open). VO-12. | VO-12 | Live (take C) | Tab to "Credits", Enter, Escape after the take. |
| 20 | 2:28.7 | 2:31.3 | End card: "Dead Air" in amber on black. VO-14. The tail is silent. | VO-14 | Edit |  |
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
- [ ] Intensity stays at 1 (mild, the default), except the cold open (Maze) and take F (Tower lobby): Intensity 3.
- [ ] The URL is ready: `http://127.0.0.1:5173/` from `npm run dev`, or the live URL in Replay Mode.

Machine and audio

- [ ] Notifications off (do-not-disturb on). Close chat apps, mail and every unrelated window and tab.
- [ ] Headphones on. Record the game's output digitally (system audio capture), not through a microphone, at 48 kHz.
- [ ] No human voice is recorded. Mute or disconnect any microphone input in the recorder.
- [ ] Do not run a GPU job while recording.

Privacy for the Kiro and terminal shots (shots 16 to 18)

- [ ] Work in a **fresh clone at a neutral path**, for example `git clone <repo> /tmp/dead-air` (or a separate OS user
      named `demo`). A fresh clone has no `.private/` folder and no `.env.local`. Never open the everyday working copy
      for these shots.
- [ ] In the Kiro window, close every unrelated editor tab, the chat panel and any panel with history. Hide or crop
      the account avatar, the window title bar if it shows a path, and the status bar if it shows a user or host.
- [ ] In the terminal, hide the prompt: run `PS1='$ '` (bash) first, then `clear`. The prompt must not show a
      username, a machine name or a home path.
- [ ] Before each take, check what is visible: no home path, no username, no machine name, no email, no IP, no key,
      no `.private/`. Commit author lines must not be on screen.
- [ ] After shot 17, `git status` in the clone shows no change.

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
