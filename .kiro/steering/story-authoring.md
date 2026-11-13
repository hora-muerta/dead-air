---
inclusion: fileMatch
fileMatchPattern: "story/**/*.json"
---

# Story authoring rules (story/*.json)

Source of truth: `.kiro/specs/dead-air-story-engine/requirements.md` (sections 1, 17 and 18).

## Graph rules
- Each station has exactly one start scene.
- Every scene is reachable from the start scene.
- Every non-ending scene has at least one choice, and every choice has an existing target.
- At least one ending is reachable from every scene.
- Every scene has an audio file and a transcript.
- A cycle needs an exit path out of it.
- Every scene in a world has `id`, `audio`, `transcript`, `durationSec`, `choices[]` (`keywords`, `key`, `target`) and `intensity`.

## Language
- Write English first. Spanish is an optional extra locale.
- Spanish uses neutral phrasing so the player is never gendered.

## Scene content
- One question per scene. Each scene ends with that question or with an ending.
- At most 90 seconds of audio per scene (`durationSec` must be 90 or less).
- Horror by suggestion only. No graphic gore, no sexual content, no real people, no real tragedies.
- Intensity runs 1 to 3. Lowering intensity must keep the graph valid at each level.

## Listening locks
- A lock opens only with an authored answer, or with the player's own name where the lock allows it.
- Every lock must be solvable by ear alone. The prompt and the clues are spoken, never only on screen.
- Number words and digits count as the same answer in English and Spanish.
- Every lock has a hint ladder. Its last step gives the answer, so no player gets stuck.
- The guide model never receives a lock answer. It maps utterances to intents and nothing more.
