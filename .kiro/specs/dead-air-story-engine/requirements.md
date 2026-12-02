# Requirements Document

Dead Air story engine and radio player.

## Introduction
La Hora Muerta (Dead Air) is an audio-first interactive horror radio drama. This spec covers the story graph, the engine,
the audio pipeline, the radio UI, accessibility, and the nightly episode generator. Out of scope: user accounts, multiplayer, payments.

## Glossary
- Scene: one unit of audio plus transcript, ending in a question or an ending.
- Story_Graph: the directed graph of scenes in `story/*.json`.
- Station: one story, selected with the dial.
- Engine: the pure state-transition module.
- Replay_Mode: playing from pre-generated static audio, with no live generation.
- Intensity: the player-controlled fear ceiling (1 to 3).

## Requirements

### 1. Story graph integrity
**User story:** As a player, I never get stuck or hear silence.
1. THE Story_Graph SHALL have exactly one start scene per Station.
2. WHEN a Story_Graph is validated, THE Engine SHALL confirm that every scene is reachable from the start scene.
3. WHEN a Story_Graph is validated, THE Engine SHALL confirm that every non-ending scene has at least one choice with an existing target.
4. WHEN a Story_Graph is validated, THE Engine SHALL confirm that at least one ending is reachable from every scene.
5. THE Story_Graph SHALL give every scene an audio file and a transcript.
6. IF a Story_Graph contains a cycle, THEN THE Engine SHALL require an exit path from that cycle.

### 2. Engine behavior
**User story:** As a player, my answer always leads somewhere sensible.
1. WHEN the player gives a choice, THE Engine SHALL return the next scene as a pure function of state and choice.
2. IF the spoken answer matches no choice, THEN THE Engine SHALL re-ask the question once, then offer the numbered options.
3. IF the spoken answer matches more than one choice, THEN THE Engine SHALL ask a clarifying question and SHALL NOT pick one at random.
4. THE Engine SHALL be deterministic: the same state and choice SHALL give the same next scene.
5. THE Engine SHALL let the player repeat the last scene and go back to the station list at any time.

### 3. Voice and keyboard input
1. WHERE the browser supports speech recognition, THE Player SHALL accept spoken answers.
2. THE Player SHALL accept every action by keyboard alone (number keys, arrows, Enter, Escape).
3. THE Player SHALL work with no microphone permission.
4. WHEN the microphone is active, THE Player SHALL announce it by sound and by text for screen readers.

### 4. Radio UI
1. THE Player SHALL present a tube-radio dial that selects a Station.
2. WHILE audio is loading, THE Player SHALL play static noise instead of a spinner.
3. THE Player SHALL provide an intensity knob with three levels, default 1.
4. WHEN Intensity is lowered, THE Engine SHALL use only scenes at or below that level, and Story_Graph integrity SHALL still hold at each level.
5. THE Player SHALL show captions for every spoken line.
6. WHERE prefers-reduced-motion is set, THE Player SHALL disable animation.

### 5. Accessibility
1. THE Player SHALL be fully playable with a screen reader and a black screen.
2. THE Player SHALL meet a contrast ratio of at least 4.5:1 for all text.
3. THE Player SHALL set focus predictably after every scene and SHALL announce scene changes in a polite live region.
4. THE project SHALL document a manual test with at least one screen reader. Full WCAG conformance needs expert review and is not claimed.

### 6. Audio pipeline
1. THE pipeline SHALL generate scene audio offline from the transcript and a voice cast file.
2. WHEN scene audio is generated, THE pipeline SHALL reject any scene longer than 90 seconds.
3. WHEN scene audio is generated, THE pipeline SHALL measure integrated loudness and SHALL reject audio outside -19 to -15 LUFS.
4. THE pipeline SHALL record the voice, engine, and license of every voice in `THIRD_PARTY.md`.
5. THE pipeline SHALL NOT clone the voice of any real person.

### 7. Content safety
1. THE Player SHALL show an age and content notice before the first scene.
2. THE Story_Graph SHALL contain no graphic gore, sexual content, real people, or real tragedies.
3. WHEN generating a new episode, THE generator SHALL run a content check against the steering limits before publishing.

### 8. Replay Mode and hosting
1. THE live URL SHALL start in Replay_Mode with static files only.
2. THE live URL SHALL need no login and SHALL hold no secrets.
3. IF any paid service is used, THEN it SHALL have a spending cap and a rate limit.
4. THE live URL SHALL stay available until 29 Jan 2027.

### 9. Nightly episode (Crew app, optional bonus)
1. WHERE the Crew app is built, IT SHALL live in a separate repository created during the contest period.
2. WHEN the nightly job runs, THE Crew app SHALL generate one new episode, validate it against requirements 1, 6 and 7, and publish it only if all pass.
3. IF validation fails, THEN THE Crew app SHALL keep the previous episode live and report the failure.

### 10. Kiro usage evidence
1. THE repo SHALL keep `/.kiro` at its root with specs, steering, and hooks, and SHALL NOT ignore it.
2. THE project SHALL include property-based tests for requirements 1 and 4.4.
3. THE project SHALL include hooks that run the graph tests and the audio checks on save.
4. WHEN Kiro's Analyze Requirements is run on this file, THE team SHALL record the findings before writing design.md.

## Scope update (12 Nov 2026): immersive worlds
The first draft was a station-based story player. The product is now an immersive binaural audio game with three dark worlds.
In requirements 1 to 10, read "Station" as "World", and "scene" as "node" where a node has a position in the world.
Requirements 11 to 16 add the new scope.

### 11. Binaural spatial audio
1. THE Player SHALL render every world sound as a source with a 3D position, filtered with HRTF binaural panning.
2. WHEN the player turns or moves, THE Player SHALL update the listener position and orientation so fixed sources stay fixed in the world.
3. THE Player SHALL tell the player at start to use headphones and SHALL offer a stereo fallback.
4. THE Player SHALL apply a distinct reverb per world.
5. THE Player SHALL NOT use looping left-right panning as a substitute for positioned sources.

### 12. Three worlds
1. THE game SHALL ship three worlds: the Tower (descend from floor 5 or 6 to floor 1), the Maze, and the Cemetery.
2. EACH world SHALL be a graph of nodes with positions, exits, and at least one ending that escapes.
3. THE visuals SHALL stay near-black with captions always available.
4. THE Tower SHALL be playable end to end before work on the other two worlds starts.

### 13. Touch and keyboard controls
1. THE Player SHALL support swipe to turn, swipe to move, double tap to act, long press to speak, and two-finger tap for help.
2. THE Player SHALL announce each gesture result by sound and by text.
3. THE Player SHALL support the same actions by keyboard.

### 14. Bilingual voice
1. THE Player SHALL accept voice commands in English and Spanish.
2. THE Player SHALL set the recognition language from the browser language and SHALL let the player switch by voice or gesture.
3. THE narration and captions SHALL exist in both languages for every node (English first).
4. IF speech recognition is unavailable or fails twice, THEN THE Player SHALL offer touch or keyboard choices without leaving the scene.

### 15. AI guide
1. THE guide SHALL map an utterance to one allowed intent of the current node and SHALL NOT create exits, items, or state.
2. THE guide SHALL give hints at authored thresholds of stuck time, using pre-generated audio.
3. WHERE a live model is used, THE system SHALL validate its output against the node's allowed intents and SHALL fall back to authored text on timeout or invalid output.
4. THE live model SHALL be behind a proxy with a spending cap and rate limit.
5. IN Replay_Mode THE guide SHALL work with no live model.

### 16. Property tests for the new scope
1. FOR ALL worlds and positions, every node SHALL have a path to an escape ending.
2. FOR ALL nodes, every exit direction SHALL resolve to a node, and traversing it and going back SHALL return to the start node unless the exit is one-way and marked so.
3. FOR ALL nodes and both languages, narration audio and caption SHALL exist.
4. FOR ALL intents, the guide mapper SHALL return an intent allowed at the current node or "none".

## Scope update (12 Nov 2026, night): team proposal merged
Source: `docs/research/03-team-proposal-merge.md` and `docs/story-bible.md`. The three worlds are now three stations
on the dial: the Tower (88.3), the Mirror Maze (94.7) and the Booth (101.1). The Cemetery moves after the contest.
The front end and visual design belong to the designer; requirements 17 to 21 are engine, voice and security.

### 17. Listening locks
**User story:** As a player, I open locks by listening and saying the answer, and nothing else opens them.
1. THE Engine SHALL open a lock only when the normalized utterance contains an authored answer, or the player's own name where the lock allows it.
2. WHEN a player tries an exit that requires a closed lock, THE Engine SHALL keep the player at the node and play the lock prompt.
3. THE Engine SHALL accept number words and digits in English and Spanish as the same answer.
4. EVERY lock node SHALL have a hint ladder whose last step gives the answer, so no player is stuck.
5. THE live guide SHALL NOT receive any lock answer.
6. THE Player SHALL accept typed answers the same as spoken ones.

### 18. Optional personalization and the bulletin
**User story:** As a player, I can give a name and a city so the 3 a.m. bulletin names me, and nobody else gets that data.
1. THE Player SHALL ask for a name and a city, both optional, and SHALL ask for nothing else.
2. THE Player SHALL store the name and city only in the browser and SHALL NOT send them in any request.
3. WHEN the bulletin plays, THE Player SHALL speak the pre-generated intro and outro and the name and city live; WHERE no name was given, THE Player SHALL play the no-name bulletin.
4. THE Spanish script SHALL use neutral phrasing so the player is never gendered.

### 19. Stations
**User story:** As a player, I tune three stations on the dial, each its own place with its own sound.
1. THE game SHALL ship three stations with distinct dial frequencies, rooms (reverb) and narration styles.
2. WHERE a station uses the 'behind' narration style, THE Player SHALL place the host's voice behind the listener's head.
3. WHERE a station uses echo, THE Engine SHALL emit an echo cue on every turn: open toward an exit, dead toward a wall.
4. THE Player SHALL let the player tune any station at any time.
5. Moving sources SHALL follow an authored orbit; narration SHALL never be auto-panned.

### 20. Build-time voices
**User story:** As the team, we render every line with an open-weight model on our own GPU, with a voice that imitates nobody.
1. THE pipeline SHALL render with ZONOS3-Mini when the local server answers and SHALL fall back to Piper otherwise.
2. A ZONOS3 voice SHALL use a documented synthetic reference clip; THE pipeline SHALL refuse any other reference.
3. THE local model server SHALL bind to loopback only, require a per-session access token and verify model hashes before starting.
4. THE pipeline SHALL send the script only to a loopback server.

### 21. Security review findings as requirements
1. THE proxy SHALL take the client identity only from its own reverse proxy and SHALL ignore client-supplied forwarding headers.
2. THE proxy SHALL bound the memory used for rate limiting and SHALL provide a kill switch.
3. THE public bundle SHALL contain no development pages and no secrets.
4. THE first screen SHALL tell players that browser speech recognition may send audio to the browser vendor.

## Scope update (1 Dec 2026): game state for styling
Terms from the `haunted-radio-ui` glossary: Notice_Screen, Credits_Screen, Loading_State, Narration_Sentence, Mixer,
Engine_Event, Dial, Reduced_Motion, Flash. The phase is the value of the `data-phase` attribute on `document.body`.

### 22. Game state attributes for CSS
**User story:** As the front-end owner, I can style every game state with CSS only, with no new logic on my side.
1. FROM boot on, THE Player SHALL keep a `data-phase` attribute on `document.body` whose value is exactly one of `notice`, `loading`, `speaking`, `waiting`, `listening`, `ending`, `credits`.
2. WHEN the page boots, THE Player SHALL set the phase to `notice` and SHALL keep it until a start button closes the Notice_Screen.
3. WHILE a Loading_State runs (haunted-radio-ui Requirement 3), THE Player SHALL set the phase to `loading`. The phase SHALL leave `loading` when the Mixer calls `onStart` or returns `missing` for a clip, when the sentence the Loading_State waits for is stopped with no sentence after it, or when the Station switch that started it fails.
4. WHEN the Mixer calls `onStart` for a clip of a Narration_Sentence, THE Player SHALL set the phase to `speaking` and SHALL keep it until the speech ends: its last clip ends, it is stopped with no new sentence after it, or one of its clips is missing.
5. WHEN a player action stops a sentence and starts a new one, THE Player SHALL keep the phase it had until the new sentence's first clip starts, a Loading_State starts or a clip is missing. Reason: each key press during a sentence would otherwise give a `speaking`, `waiting`, `speaking` change, and four presses in one second would be a Flash for any style that differs between the two.
6. WHILE the Engine waits for the player, that is, when no other phase applies, THE Player SHALL set the phase to `waiting`.
7. WHILE a push-to-talk session is on, THE Player SHALL set the phase to `listening` and SHALL keep the existing `listening` class on `document.body`.
8. WHEN the `ending` Engine_Event arrives, THE Player SHALL set the phase to `ending` and SHALL keep it, also while the ending's narration plays, until a new game starts (Play again or a Station switch).
9. WHILE the Credits_Screen is open, THE Player SHALL set the phase to `credits`. WHEN it closes, THE Player SHALL give back the phase it had before it opened. An event that arrives while it is open SHALL count as if the Credits_Screen had not opened. For example, opening it ends push-to-talk (haunted-radio-ui R13.9), so after closing it the phase is not `listening`.
10. WHERE more than one phase applies, THE Player SHALL use the first of `credits`, `notice`, `listening`, `loading`, `ending`, `speaking`, `waiting`.
11. THE Player SHALL keep `data-intensity` on `document.body` equal to the current Intensity level (1 to 3; the Intensity_Knob's level before a game state exists), and `data-station` equal to the selected Station id, the same value as `.dial[data-station]`, written in the same task.
12. THE phase rule SHALL be a pure function in a `src/player` logic module, with no DOM, no clock and no Reduced_Motion input, covered by unit tests and one property test (always exactly one phase; closing the Credits_Screen gives back the phase before it). `src/player/main.ts` SHALL only feed it inputs and write its result.
13. WHERE Reduced_Motion is on, THE Player SHALL set the same attributes, with the same values, at the same moments as with it off.
14. THE change SHALL make no visual change and SHALL NOT edit `index.html`, `src/player/style.css` or any other file the front end owns (`.kiro/steering/team-boundaries.md`).
15. `docs/front-contract.md` SHALL document the three attributes, their values, when each phase starts and ends, and the order of criterion 10.
