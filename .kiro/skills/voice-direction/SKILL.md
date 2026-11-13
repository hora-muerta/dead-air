---
name: voice-direction
description: Direction for every line spoken by text-to-speech in Dead Air. Use when writing or editing narration, hints, lock prompts or bulletin text, and when generating or replacing audio. Covers spoken style in English and neutral Mexican Spanish, loudness and length targets, the radio filter on the host, voice licensing, and marking new audio as needing a human listen.
---

# Voice direction

Applies to every line that will be spoken by TTS: narration, hints, lock prompts, bulletin text, system lines.
The narrator is a calm late-night radio host. Short sentences. One question per scene.

## Writing for the ear

- Short spoken sentences. Aim for under 15 words. One idea per sentence.
- Write what people say, not what they write. Use contractions in English ("don't", "it's").
- Punctuation sets the pace: a comma is a small breath, a period is a stop, an ellipsis is a longer pause. Use ellipses rarely. Avoid long dashes and parentheses, which TTS reads unpredictably.
- Spell out what must be heard a certain way: numbers in words when the reading matters ("seven, three"), frequencies as "eighty-eight point three", times as "three a.m.".
- No tongue twisters, no stacked sibilants, no rhyming runs, no long lists of similar sounding words.
- Avoid abbreviations, symbols, emoji, URLs and anything that depends on being seen.
- End a scene with one clear question, so the player knows it is their turn.
- Horror by suggestion only. No graphic gore, no sexual content, no real people, no real tragedies.

### English

Natural, plain, warm and a little tired. Short words. Avoid slang that dates the line.

### Spanish

Neutral Mexican Spanish. Prefer words understood across Latin America. Use "tú". Avoid regional slang and Spain-only forms (no "vosotros", no "coger" for "take"). Keep accents and opening question and exclamation marks, since TTS uses them for pacing. Check that numbers, names and place names read correctly. The Spanish line should sound written in Spanish, not translated word for word.

## Audio targets

- Loudness: -19 to -15 LUFS integrated, measured with ffmpeg `ebur128`.
- Length: each scene at most 90 seconds of audio, including hints that play in sequence.
- The host passes through the radio filter (band-limited voice with static). Check the line stays intelligible after the filter, since the filter hides soft consonants.
- Run `npm run build:audio`. It must refuse any clip over 90 seconds or outside the loudness range. Do not relax those limits to make a clip pass. Rewrite or re-render instead.

## Voices and licensing

- Synthetic voices only. Never clone a real person, never use a reference recording of a real person, and never describe a voice as "like" a named person.
- Every voice, model and reference file gets a row in `THIRD_PARTY.md` with source, version, license, voice id and date checked, before it is used.
- Do not use a voice whose license or origin is undocumented. Do not use non-commercial or restricted-license models.
- A paid or cloud voice may be used only behind an MCP server with a spending cap, and it must be recorded in `THIRD_PARTY.md`.
- No third-party music or sound effects unless the license allows redistribution and it is recorded.

## Human check

Machine checks do not prove that speech is understandable. A clip can pass loudness and length and still be mumbled, mispronounced or wrong in tone.

- Mark every new or re-rendered clip **needs human listen** in the task notes and in `docs/kiro-journal.md`.
- The human listens with headphones, in both languages, with the radio filter on, and confirms intelligibility, pronunciation of names and numbers, and pacing.
- Do not write "verified" for audio quality until a person has listened.
