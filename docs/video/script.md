# Demo video script: Dead Air
Build: commit `40d66fe` on branch `spec/radio-visual-polish` (see `README.md` in this folder).
Cut: **v7**. Total length: **2:27.8**. Target: about 2:28. Hard limit: 2:32.
How to read this script:
- **VO** is the narrator, a synthetic voice (ZONOS3-Mini, `voices-new/narrator_en.wav`, whispered delivery with the controls `texture.deep` 2.0, `delivery.whisper` 3.0, `mood.tempo` 0.0, seed 1234 except VO-07 1236, VO-11 1235, VO-13 1237, VO-14 1236; no `atempo` on the voice).
- **GAME** is real in-game audio from the recordings: the host (synthetic voice), system lines and the game's own sounds.
- Times are times in the final cut and match `shot-list.md` and `captions.en.srt`. Captions are not burned in.
- **Voice rules.** The narrator never speaks while the game speaks; there are at least 0.35 s of air between two voices; no
  cut falls inside a host sentence (a piece ends at least 0.2 s after a sentence end); no stretch of digital silence over 0.6 s
  (checked with `silencedetect` at -50 dB). Times are on the final timeline: the whole programme is played 1.15 times faster
  (`setpts=PTS/1.15`, `atempo=1.15`, captions divided by 1.15), and every rule is checked on that timeline.
- **Human check.** The whispered narrator (all 15 lines) **needs human listen**. Speech-to-text heard every line as written, except VO-07,
  heard as "speck" for "spec" on four seeds, and VO-08, heard with digits ("20", "25").
---

## Shot 1 (0:00.0 to 0:09.0)
ON SCREEN: The Maze at Intensity 3: the carousel with its striped canopy and horses, ahead between the mirrors. Then the Tower lobby at Intensity 3 with the Shadow_Figure standing by the left wall (2.5 s, ambience, no speech).
GAME (0:00.2 to 0:01.5): "It turns slowly around you,"
GAME (0:01.8 to 0:02.9): "and bells ride on it,"
GAME (0:03.0 to 0:04.8): "ringing as they pass your left ear,"
GAME (0:05.0 to 0:06.6): "then behind you, then your right."

## Shot 2 (0:09.0 to 0:10.4)
ON SCREEN: Title card: "Dead Air" in amber over the game's own static.

## Shot 3 (0:10.4 to 0:20.3)
ON SCREEN: The Notice screen in English, name and city empty. Tab moves to "Start with headphones"; Enter starts the game (static).
VO (0:10.6 to 0:11.7) [VO-01]: "This is Dead Air,"
VO (0:11.9 to 0:14.7) [VO-01]: "a horror radio drama you play with your voice."
VO (0:15.1 to 0:17.9) [VO-02]: "It's made for blind and low-vision players."
VO (0:18.3 to 0:20.2) [VO-03]: "You can finish it with the screen off."

## Shot 4 (0:20.3 to 0:31.8)
ON SCREEN: The Tower, `f6_landing`: stairs going down in the floor of the view, the painted floor number 6 on the back wall, the television at the right edge.
GAME (0:20.5 to 0:24.2): "This is Dead Air, and you are on the sixth floor. The lights are out."
GAME (0:24.6 to 0:26.9): "Will you take the stairs, or knock on 6B?"
VO (0:27.3 to 0:28.9) [VO-04]: "The radio paints what you hear:"
VO (0:29.4 to 0:31.4) [VO-04]: "a stairwell going down into the dark."

## Shot 5 (0:31.8 to 0:36.6)
ON SCREEN: Key label "↑ Forward". `f5_landing`: floor number 5.
GAME (0:32.3 to 0:36.4): "Fifth floor. The elevator hums ahead and to your right, its doors half open."

## Shot 6 (0:36.6 to 0:41.7)
ON SCREEN: Key label "↑ Forward". `f4_landing`: floor number 4.
GAME (0:37.0 to 0:37.8): "Fourth floor."
GAME (0:37.9 to 0:41.5): "The footsteps are above you now, on the floor you just left."

## Shot 7 (0:41.7 to 0:51.2)
ON SCREEN: Key label "↑ Forward". `f3_landing`: checkered floor, the hanging lamp with its cone of light. VO-05 over the ambience.
GAME (0:42.2 to 0:46.0): "Third floor. The emergency light buzzes like an insect trapped in glass."
GAME (0:46.3 to 0:47.2): "Will you go down?"
VO (0:47.6 to 0:50.8) [VO-05]: "On the third floor, a lamp hangs and buzzes."

## Shot 8 (0:51.2 to 0:55.7)
ON SCREEN: The Maze, 94.7. The picture opens on the Maze with its caption: `m_entrance`, then `m_hall`.
GAME (0:51.4 to 0:53.2): "This is 94.7, and the fair is closed."
GAME (0:53.3 to 0:54.5): "Mirrors on every side."
GAME (0:54.9 to 0:55.7): "Which way?"

## Shot 9 (0:55.7 to 1:06.9)
ON SCREEN: Screen off: black with burned-in key labels "H · Help" and "→ Turn right". The picture fades to black at the start.
VO (0:56.0 to 0:57.3) [VO-06]: "Now the screen goes dark."
VO (0:57.8 to 0:59.6) [VO-06]: "Everything you need is in the sound."
GAME (1:00.2 to 1:02.3): "Turn slowly and listen to your steps."
GAME (1:02.7 to 1:05.2): "Three. The right path"
GAME (1:05.9 to 1:06.7): "The right path"

## Shot 10 (1:06.9 to 1:10.3)
ON SCREEN: The picture fades back in: the glass bends, then a turn left (key label "← Turn left").
GAME (1:07.1 to 1:08.7): "Keep going toward the music."
GAME (1:09.2 to 1:10.1): "Toward the music"

## Shot 11 (1:10.3 to 1:18.1)
ON SCREEN: The carousel ahead (canopy and horses between the mirrors), then at the left edge after a turn right (bells circling), then the turn back toward the gate.
GAME (1:10.8 to 1:12.0): "You are at the carousel."
GAME (1:16.6 to 1:17.9): "The gate"

## Shot 12 (1:18.1 to 1:22.6)
ON SCREEN: The gate (key label "↑ Forward"), then "Enter · Act": the lock prompt.
GAME (1:18.4 to 1:19.2): "The gate."
GAME (1:19.5 to 1:20.9): "The little lock rings once."
GAME (1:21.0 to 1:22.4): "How many ride the carousel?"

## Shot 13 (1:22.6 to 1:27.5)
ON SCREEN: Key label "Type · Enter". The Say box scrolled into view with `four` typed. VO-06b plays before the typing.
VO (1:22.8 to 1:25.2) [VO-06B]: "Type the answer, or hold to talk."

## Shot 14 (1:27.5 to 1:36.3)
ON SCREEN: The lock opens and the ending, `end_maze_escape`.
GAME (1:27.8 to 1:30.0): "Four. The lock rings four times,"
GAME (1:30.2 to 1:34.0): "and the chain slides to the ground. The gate opens onto the dark parking lot."
GAME (1:34.2 to 1:36.1): "You are out of the fair. Turn the dial."

## Shot 15 (1:36.3 to 1:54.3)
ON SCREEN: 101.1 · The Booth. The picture opens on the Booth with its caption: portraits and the carpet runner, the phone at the right edge, then the hallway and, last, the red ON AIR lamp. VO-13 over the ambience.
GAME (1:36.5 to 1:38.4): "101.1."
GAME (1:38.9 to 1:40.5): "You are inside the station now."
GAME (1:40.8 to 1:43.4): "At the front desk, to your right, a phone is ringing."
GAME (1:44.1 to 1:47.2): "The hallway is lined with framed photographs of the station's hosts,"
GAME (1:47.2 to 1:48.3): "one for every year."
GAME (1:48.7 to 1:50.0): "Ahead, the red light."
VO (1:50.4 to 1:51.7) [VO-13]: "A phone rings at the edge."
VO (1:52.1 to 1:53.9) [VO-13]: "The ON AIR lamp waits ahead."

## Shot 16 (1:54.3 to 2:01.5)
ON SCREEN: Kiro IDE (placeholder, black): the spec, `requirements.md` Requirement 20 and `tasks.md` task 25.
VO (1:54.4 to 1:56.5) [VO-07]: "Kiro built this view from a spec."
VO (1:56.9 to 1:59.9) [VO-08]: "Requirement twenty became task twenty-five,"
VO (2:00.2 to 2:01.2) [VO-08]: "with property tests."

## Shot 17 (2:01.5 to 2:08.5)
ON SCREEN: Kiro IDE (placeholder, black): `story/maze.json` saved; the hook `validate-world` runs.
VO (2:01.6 to 2:05.3) [VO-09]: "A hook re-checks the story graph when a station file is saved."
VO (2:05.6 to 2:08.3) [VO-10]: "No dead ends. No room you can't reach."

## Shot 18 (2:08.6 to 2:10.2)
ON SCREEN: Terminal (placeholder, black): the end of `npm test`, every test file and every test passing.
VO (2:08.6 to 2:09.8) [VO-11]: "Every test passes."

## Shot 19 (2:10.2 to 2:13.9)
ON SCREEN: The Credits dialog (game audio is paused while it is open). VO-12.
VO (2:10.3 to 2:11.5) [VO-12]: "It's free software,"
VO (2:11.9 to 2:13.7) [VO-12]: "and every voice is synthetic."

## Shot 20 (2:13.9 to 2:23.2)
ON SCREEN: Card "How it was made" in amber serif over the game's static, six lines: Kiro (4 specs, 5 hooks, 7 steering files, 5 skills, 2 MCP servers); TypeScript, Web Audio, Canvas 2D, no runtime dependencies; Vitest and fast-check, 849 tests; voices ZONOS3-Mini and VoxCPM2, synthetic, rendered on one local GPU; free software, AGPL-3.0-or-later. VO-15 over it.
VO (2:14.1 to 2:17.3) [VO-15]: "Built with Kiro: four specs, five hooks,"
VO (2:17.6 to 2:20.5) [VO-15]: "steering files, and two MCP servers."

## Shot 21 (2:23.2 to 2:26.3)
ON SCREEN: Card "Created by" in amber serif over the game's static, three lines: "Created by"; "Emigdio Zárate · Engineering · Master's in IT Engineering"; "Luis Daniel García · Design". 3.0 s, no narrator, no caption.

## Shot 22 (2:26.3 to 2:27.8)
ON SCREEN: End card: "Dead Air" in amber on black. VO-14.
VO (2:26.5 to 2:27.3) [VO-14]: "Use headphones."
