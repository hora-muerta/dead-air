# Implementation Plan: haunted-radio-ui

## Overview

The plan turns the placeholder player into the tube-radio Radio_UI of `design.md` in TypeScript (strict), in small steps
that each end green. Pure decision modules in `src/player/` come first, each followed by its fast-check property tests
(Vitest, `numRuns: 100` or more, tag comment `// Feature: haunted-radio-ui, Property N: …`). Then come the two approved
backend changes (static replaces static, `SpatialMixer.resume()`), the credits generator, the `index.html` and
`style.css` changes, and the `main.ts` wiring, which only interprets what the pure modules return. The plan ends with the
source scanner (Property 22) and the browser checks in `tools/e2e/play-all.mjs`.

Rules for every task:

- Do not change `requirements.md`, `design.md` or `.config.kiro`. Do not run `build:audio` or `render_line`, and add no
  audio. Never use `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function` or a string
  argument to `setTimeout`/`setInterval`; write text with `textContent`.
- On this Windows machine, run npm as `npm.cmd` (PowerShell execution policy), for example `npm.cmd test`.
- The last step of every task is to append one line to `docs/kiro-journal.md` (date, mode, model, what changed), as
  `tech.md` requires.

Test files (from the design): `test/radio-ui.properties.test.ts` (Properties 1 to 21 and 23 to 28),
`test/radio-ui.hygiene.test.ts` (Property 22 plus markup and CSS examples), `test/radio-ui.units.test.ts` (credits,
Mixer, knob and Retry examples). The first task that writes a file creates it; later tasks add `describe` blocks.

## Tasks

- [x] 0. Fix the Windows path failures in test/voice-mcp.test.ts
  - Today `npm.cmd test` fails 4 tests on this Windows machine, all in `test/voice-mcp.test.ts` (build-audio `--line`
    and `--backfill-keys`): the test compares changed paths such as `audio-cache\index.json` with
    `audio-cache/index.json`, and one test gets an ESM load error
  - Normalize paths to forward slashes in the test helper (`changedPaths` / snapshot)
  - Find the ESM load error and fix it at its real cause
  - Do not change `tools/voice-mcp` behavior; do not run anything that writes real audio
  - Done when `npm.cmd test` shows 0 failed
  - Append one line to `docs/kiro-journal.md`

- [x] 1. UI_Strings for the Radio_UI
  - [x] 1.1 Add the new UI_Strings keys in both locales
    - In `src/player/i18n.ts`, add `skip`, `tuning`, `tuneFailed`, `reask`, `clarify`, `or`, `optionsLive`,
      `nextStation`, `credits`, `creditsTitle`, `close`, `creditsVoices`, `creditsLicense`, `creditsRepo` to `UI.en` and
      `UI.es` (neutral Mexican Spanish, short sentences, non-empty)
    - Keep `tower`, `maze` and `booth` for now; `main.ts` still reads them until task 14.1 removes them
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 14.2, 14.3, 3.3, 3.4, 2.13, 8.3, 8.7, 13.1, 13.10, 13.12_

  - [x] 1.2 Write property test for UI_Strings key parity
    - Create `test/radio-ui.properties.test.ts`; walk every key path of `UI.en` and `UI.es`, including array entries
    - Required, not optional: R14.3 asks for this automated test
    - Append one line to `docs/kiro-journal.md`
    - **Property 20: UI_Strings key parity**
    - **Validates: Requirements 14.3**

  - [x] 1.3 Write property test for the default locale
    - Test the existing `pickLang` from `src/intent/matcher.ts` with random strings, `es` primary subtags in any case
      with `-` or `_`, the empty string and random text
    - Append one line to `docs/kiro-journal.md`
    - **Property 27: Default locale from the browser language**
    - **Validates: Requirements 14.1**

- [x] 2. Dial logic (`src/player/dial.ts`)
  - [x] 2.1 Implement `src/player/dial.ts`
    - Export `StationId`, `StationInfo`, `stationOrder`, `stepStation`, `stationLabel` (frequency with `toFixed(1)` plus
      `world.title[lang]`), `tunePlan`, `startState` (saved state with `lang`, `playerName` replaced and `events`
      emptied, `intensity` kept; else `initialState`; never reads the knob) and `noticeText` (English when the Spanish
      text is blank)
    - Pure: no DOM, no storage, no Mixer
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 1.5, 1.7, 2.1, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.11, 4.2, 4.5, 10.2_

  - [x] 2.2 Write property test for Dial order and labels
    - Permutations of three Stations, titles with markup characters
    - Append one line to `docs/kiro-journal.md`
    - **Property 6: Dial order and labels**
    - **Validates: Requirements 2.1, 2.9, 12.6**

  - [x] 2.3 Write property test for Dial wrap-around
    - Station lists of length 1 or more with distinct frequencies, random start and direction sequences
    - Append one line to `docs/kiro-journal.md`
    - **Property 7: Dial wrap-around**
    - **Validates: Requirements 2.3, 2.4, 2.11**

  - [x] 2.4 Write property test for the Station switch plan
    - Append one line to `docs/kiro-journal.md`
    - **Property 8: Station switch plan**
    - **Validates: Requirements 2.5, 2.6, 2.7, 2.8**

  - [x] 2.5 Write property test for the starting state
    - Use the real story files and valid saved states built with `step` from `test/arbitraries.ts` Intents
    - Append one line to `docs/kiro-journal.md`
    - **Property 9: Starting state**
    - **Validates: Requirements 1.5, 1.7, 2.7, 4.2, 4.5**

  - [x] 2.6 Write property test for the content notice fallback
    - Append one line to `docs/kiro-journal.md`
    - **Property 23: Content notice fallback**
    - **Validates: Requirements 10.2**

- [x] 3. Intensity logic (`src/player/intensity.ts`)
  - [x] 3.1 Implement `src/player/intensity.ts`
    - Export `INTENSITY_CEILING = 3`, `clampLevel` (nearest level, NaN to 1), `intensityIntent` (null with no state or no
      change) and `knobText` (the `intensityText` entry in `lang`)
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 4.1, 4.3, 4.4, 4.6, 4.10, 4.12_

  - [x] 3.2 Write property test for Intensity clamping
    - Include NaN, infinities, negatives and fractions
    - Append one line to `docs/kiro-journal.md`
    - **Property 10: Intensity clamping**
    - **Validates: Requirements 4.1, 4.4**

  - [x] 3.3 Write property test for the Intensity Intent
    - Append one line to `docs/kiro-journal.md`
    - **Property 11: Intensity Intent only on a real change**
    - **Validates: Requirements 4.3, 4.4, 4.10**

  - [ ]* 3.4 Write unit tests for `knobText`
    - Create `test/radio-ui.units.test.ts`; one example per level and locale
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 4.6, 4.12_

- [x] 4. Loading_State logic (`src/player/loading.ts`)
  - [x] 4.1 Implement the Loading_State reducer
    - Export `LoadingReason`, `LoadingModel`, `LoadingInput`, `LoadingEffect`, `initialLoading` and `loadingStep` with
      the rules in the design: a trigger ends any active Loading_State, drops the watch and emits one `play_static`
      (plus `loading_text` for `station`); `sentence_start` only arms a watch; `delay500` for the current watch opens a
      `sentence` Loading_State or adds the one missing text; `started` or `missing` for the current watch ends the
      Loading_State; stale ids emit nothing
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 3.1, 3.3, 3.4, 3.5, 3.6, 3.7, 3.10, 3.11, 3.12, 3.13_

  - [x] 4.2 Implement `markSentenceStarts`
    - Add `markSentenceStarts<T>(groups)` to `src/player/loading.ts`: flatten the groups in order and mark `first` on the
      first item of each non-empty group only
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 3.1, 3.14_

  - [x] 4.3 Write property test for static once per Loading_State
    - Random `LoadingInput` sequences of all kinds, with current and stale ids
    - Append one line to `docs/kiro-journal.md`
    - **Property 12: Static plays only on the R3.1 triggers, once per Loading_State**
    - **Validates: Requirements 3.1, 3.7, 3.11, 3.12, 3.13, 3.14**

  - [x] 4.4 Write property test for the loading text rule
    - Append one line to `docs/kiro-journal.md`
    - **Property 13: The loading text rule**
    - **Validates: Requirements 3.3, 3.4, 3.5, 3.6, 3.10**

  - [x] 4.5 Write property test for sentence-start marking
    - Groups of any size, including empty groups
    - Append one line to `docs/kiro-journal.md`
    - **Property 28: Only the first segment of each Narration_Sentence is watched**
    - **Validates: Requirements 3.1, 3.14**

- [x] 5. Event routing and gates (`src/player/routing.ts`)
  - [x] 5.1 Implement `routeEvents`
    - Export `UiEffect`, `RouteCtx` and `routeEvents` following the routing table in the design: `set_scene` and
      `set_listener` to `sync_scene`; narration, hint and bulletin to `speak`; `announce`, `reask` and `clarify` to
      `live` then `speak`; `offer_options` to `options` then `live`; `play_cue`, `lock_open` (`flourish`), `show_menu`
      (`live` then `show_menu`) and `ending` (`end` with `ctx.nextStation`); unknown kinds skipped
    - Option labels start with their number; `clarify` text lists every candidate label; Game_Text passes through
      unchanged
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 1.4, 1.12, 1.13, 2.10, 2.11, 4.9, 5.6, 7.5, 8.3, 8.4, 8.6, 12.6_

  - [x] 5.2 Implement the small gates in `routing.ts`
    - Add `liveText` (toggle a trailing U+00A0 when the text repeats), `shouldTick` (`TickGate` including `listening`),
      `focusSurfaceAfter`, `optionKeyIntent` (keys 1 to 9 only) and `sayText` (trim, null when blank, cap at 120)
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 1.2, 1.3, 1.9, 1.10, 8.5, 8.10, 8.11, 8.12, 13.9, 13.13_

  - [x] 5.3 Write property test for event order and unknown events
    - Use the Engine_Event arbitraries in `test/arbitraries.ts` plus random unknown values
    - Append one line to `docs/kiro-journal.md`
    - **Property 1: Event routing keeps order and skips unknown events**
    - **Validates: Requirements 1.4, 1.12, 1.13**

  - [x] 5.4 Write property test for Live_Region text events
    - Append one line to `docs/kiro-journal.md`
    - **Property 2: Text events always reach the Live_Region**
    - **Validates: Requirements 8.3, 4.9, 5.6, 2.10**

  - [x] 5.5 Write property test for option numbering and number keys
    - Lists of 0 to 20 exitIds
    - Append one line to `docs/kiro-journal.md`
    - **Property 3: Option numbering and number keys agree**
    - **Validates: Requirements 8.4, 8.10, 8.11**

  - [x] 5.6 Write property test for repeated live text
    - Append one line to `docs/kiro-journal.md`
    - **Property 4: Identical live text is still announced again**
    - **Validates: Requirements 8.12**

  - [x] 5.7 Write property test for the tick gate
    - Enumerate all flag combinations as well as the fast-check run
    - Append one line to `docs/kiro-journal.md`
    - **Property 5: The tick gate**
    - **Validates: Requirements 1.9, 1.10, 13.9, 13.13**

  - [x] 5.8 Write property test for blank Say_Form text
    - Append one line to `docs/kiro-journal.md`
    - **Property 25: Blank Say_Form text sends nothing**
    - **Validates: Requirements 1.3, 1.2**

  - [x] 5.9 Write property test for the focus rule
    - Enumerate every Intent type and focus holder as well as the fast-check run
    - Append one line to `docs/kiro-journal.md`
    - **Property 26: Focus returns to the Game_Surface**
    - **Validates: Requirements 8.5**

- [x] 6. Profile logic (`src/player/profile.ts`)
  - [x] 6.1 Implement `src/player/profile.ts`
    - Export `Profile`, `PROFILE_KEY`, `PROFILE_MAX = 40`, `profileField` (trim, empty to null, then `sanitizeName`),
      `parseProfile` (never throws; a non-string field or one over 40 characters is null, checked before
      `sanitizeName`; fields independent), `serializeProfile` and `bulletinName` (name and city, name only, or null)
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 6.2, 10.5, 10.8, 11.1, 11.4, 11.5, 11.7, 11.8, 11.9, 11.10_

  - [x] 6.2 Write property test for Profile parsing
    - Random text, valid JSON, wrong types, fields of 0 to 60 characters
    - Append one line to `docs/kiro-journal.md`
    - **Property 16: Profile parsing never fails and keeps fields independent**
    - **Validates: Requirements 11.5, 11.7, 11.8, 11.9, 11.10**

  - [x] 6.3 Write property test for the Profile round trip
    - Append one line to `docs/kiro-journal.md`
    - **Property 17: Profile round trip**
    - **Validates: Requirements 11.1, 10.8, 11.4**

  - [x] 6.4 Write property test for the bulletin name line
    - Append one line to `docs/kiro-journal.md`
    - **Property 18: Bulletin name line**
    - **Validates: Requirements 6.2, 11.4, 11.7, 11.8, 11.9**

  - [x] 6.5 Write property test for Profile privacy
    - Scripted play through each real Station; `segmentsFor` with `bulletinName` output and `playSentence` with a fake
      narration source that records requested refs (as `makeMixer` in `test/player-units.test.ts`); check no recorded
      ref and no live guide request body holds a marker
    - Append one line to `docs/kiro-journal.md`
    - **Property 19: The Profile never leaves the device**
    - **Validates: Requirements 11.2, 11.3**

  - [x] 6.6 Write property test for literal Game_Text
    - Markup-heavy strings as world title, exit label, `announce` text and Profile name through `stationLabel`,
      `routeEvents` and `bulletinName`
    - Append one line to `docs/kiro-journal.md`
    - **Property 21: Game_Text is passed through literally**
    - **Validates: Requirements 12.6, 12.1**

- [x] 7. Visualizer (`src/player/visualizer.ts`)
  - [x] 7.1 Implement the Visualizer core
    - Export `Mark`, `MAX_DISTANCE_M = 12`, `FADE_MS = 400`, `blipMarks` (`x = r·sin(az)`, `y = -r·cos(az)`,
      `r = min(distance, 12) / 12`, `alpha = 0.25 + 0.6·clamp(gain, 0, 1)`) and `fadeMarks` (alpha step at most
      `dtMs / FADE_MS`, absent marks fade out and drop at 0, reduced motion returns the target)
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 5.1, 5.2, 5.3, 5.7, 5.8, 5.10, 7.4_

  - [x] 7.2 Add the thin canvas painter
    - Add `paintRadar(g, width, height, marks)` to `src/player/visualizer.ts`, typed against a minimal 2D-context
      interface so the module still imports in the Node test environment
    - Draw a faint ring, the tube glow and one dot per mark at its alpha; an empty list draws only the ring; no colour
      or brightness change outside `fadeMarks`
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 5.1, 5.7, 5.8, 7.4_

  - [x] 7.3 Write property test for radar geometry
    - Blip lists with azimuth in (-180, 180], including the empty list
    - Append one line to `docs/kiro-journal.md`
    - **Property 14: Radar geometry**
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.8**

  - [x] 7.4 Write property test for no Flash
    - Sequences of target lists and frame intervals of 1 to 100 ms; empty `prev` for a Station change
    - Append one line to `docs/kiro-journal.md`
    - **Property 15: No Flash from the Visualizer**
    - **Validates: Requirements 7.4, 5.7, 5.10**

- [x] 8. Credits parsing (`src/player/credits.ts`)
  - [x] 8.1 Implement `src/player/credits.ts`
    - Export `creditLine` (the quoted line in `NOTICE`, throws when absent), `copyrightLine` (first line of `NOTICE`) and
      `voiceRows` (rows of `THIRD_PARTY.md` whose "Voice or model id" cell starts with `<role>-<lang> =`, with Asset and
      License cells)
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 13.3, 13.5, 13.6_

  - [x] 8.2 Write property test for the voice list
    - Generated markdown tables mixing voice rows and other rows in any order
    - Append one line to `docs/kiro-journal.md`
    - **Property 24: Credits list exactly the recorded voices**
    - **Validates: Requirements 13.6**

  - [ ]* 8.3 Write unit tests for the real `NOTICE`
    - In `test/radio-ui.units.test.ts`: `creditLine` returns exactly `Based on Dead Air (La Hora Muerta) by the Dead Air team`
      and `copyrightLine` the first line, from the real files
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 13.3, 13.5_

- [x] 9. Checkpoint: pure modules
  - Depends on task 0 (the Windows test fixes must be done first)
  - Run `npm.cmd test`, `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd run validate:world` and
    `npm.cmd run check:content`; all must pass. Ensure all tests pass, ask the user if questions arise.
  - Append one line to `docs/kiro-journal.md`

- [x] 10. Approved Mixer changes (backend owner approval 2026-11-16)
  - [x] 10.1 Make `playCue('ui/static')` replace the previous static
    - In `src/adapters/web-audio-mixer.ts`, keep a reference to the last `ui/static` buffer source and stop it (inside
      `try`) before starting a new one; other cues stay fire-and-forget; `dispose()` also stops it
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 3.13_

  - [x] 10.2 Add `SpatialMixer.resume()`
    - Add `resume(): void` next to `suspend()` in `src/adapters/mixer.ts` and implement it in `WebAudioSpatialMixer`
      as `void this.ctx?.resume()`; update any fake or contract test in `test/contract/` that implements the interface
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 13.9, 13.11_

  - [x] 10.3 Write unit tests for the Mixer changes
    - In `test/radio-ui.units.test.ts`, with a fake AudioContext as in `test/player-units.test.ts`: two
      `playCue('ui/static')` calls leave one static source playing; another cue does not stop the static;
      `suspend()` then `resume()` calls the context's `suspend` and `resume`
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 3.13, 13.9, 13.11_

- [x] 11. Generated credits
  - [x] 11.1 Write `tools/gen-credits.ts` and commit `src/player/credits.generated.ts`
    - Export a pure `renderCredits(notice, thirdPartyMd): string` that uses the parsers in `src/player/credits.ts` and
      returns the module text of the design (header comment, `CREDITS` with `creditLine`, `copyright`, `license`
      `GNU Affero General Public License v3.0 or later`, `repositoryUrl` from the constant
      `https://github.com/hora-muerta/dead-air`, `voices`); the CLI reads `NOTICE` and `THIRD_PARTY.md` and writes the file
    - Add the `gen:credits` script (`node tools/gen-credits.ts`) to `package.json` and run it before `vite build` inside
      `build:replay`; run the generator once to write `src/player/credits.generated.ts`
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 13.3, 13.4, 13.5, 13.6, 12.3_

  - [x] 11.2 Write unit tests for credits freshness
    - In `test/radio-ui.units.test.ts`: `renderCredits` of the real files equals the committed
      `src/player/credits.generated.ts`; `CREDITS.repositoryUrl` is exactly `https://github.com/hora-muerta/dead-air`;
      `CREDITS.voices` equals `voiceRows` of `THIRD_PARTY.md`
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 13.3, 13.5, 13.6_

- [x] 12. Markup and styles
  - [x] 12.1 Update `index.html`
    - `#status` stays the only `aria-live="polite"` element; remove `aria-live` and `aria-atomic` from `#caption`;
      `#surface` keeps `aria-describedby="caption"`; no `role="alert"` or `aria-live="assertive"`
    - Skip link stays the first focusable element, with an id for its UI_String text
    - Replace the Dial with `<fieldset class="dial" data-station="tower">`, a `<legend id="dial-label">` and three
      `<label><input type="radio" name="station" value="tower|maze|booth"><span></span></label>` in frequency order,
      plus `<div class="needle" aria-hidden="true">` with no focusable child
    - Add `<canvas class="radar" aria-hidden="true" tabindex="-1">` inside `#surface`
    - Add `<section id="credits" role="dialog" aria-modal="true" aria-labelledby="credits-title" hidden>` with
      `<h2 id="credits-title" tabindex="-1">`, the Credit_Line `<p lang="en">` directly followed by
      `<a id="credits-repo" rel="noopener">`, copyright and license lines, the voice `<ul>` and a close `<button>`
    - Add native buttons `#btn-credits-notice` (Notice_Screen) and `#btn-credits-radio` (radio)
    - Keep the privacy line before the start buttons and the two `maxlength="40"` fields; no inline `<style>`,
      `style=""`, inline handler or external URL
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 2.1, 2.2, 2.14, 5.4, 5.5, 8.1, 8.2, 8.6, 8.7, 10.3, 10.4, 10.5, 12.4, 13.1, 13.3, 13.4, 13.5, 13.6, 13.7, 13.12_

  - [x] 12.2 Update `src/player/style.css`
    - Replace the per-element reduced-motion rules with one block:
      `@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition-duration: 0s !important; } }`
    - Needle positions per `.dial[data-station="…"] .needle` (drop the `--needle` custom property); Dial radio styling
      with a visible `:focus-visible` outline in `--focus`
    - A `.flourish` keyframe on `.glow`: one rise to `opacity: 1` and one return over 800 ms
    - `.radar { pointer-events: none; }`; skip link hidden until focused, then visible; credits section styles
    - Any new text colour as a CSS variable in `:root`; no spinner, progress bar or loading animation
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 2.14, 3.2, 5.5, 6.3, 6.4, 7.1, 7.4, 7.5, 7.6, 8.1, 8.7, 8.9_

  - [x] 12.3 Write markup and CSS example tests
    - Create `test/radio-ui.hygiene.test.ts` reading `index.html` and `style.css` as text: skip link is the first
      focusable element; Dial is a `fieldset` with a `legend` and three radio inputs; Needle and canvas are
      `aria-hidden`; privacy line before both start buttons; exactly two text fields with `maxlength="40"`; credits
      heading, link directly after the Credit_Line, close button; global reduced-motion block; `.flourish` has one rise
      and one return within 1 s; needle positions keyed on `data-station`
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 2.1, 2.2, 2.14, 5.4, 7.1, 7.5, 7.6, 8.7, 10.4, 10.5, 13.4, 13.7, 13.12_

  - [x] 12.4 Extend the contrast test
    - In `test/player-units.test.ts`, add every new text colour variable to the 4.5:1 checks against `--bg` and the
      button background, and check `--focus` at 3:1 or more against each adjacent background
    - Required, not optional: R6.4 and R8.9 name this test
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 6.4, 8.1, 8.9_

- [x] 13. Checkpoint: backend changes, credits and markup
  - Depends on task 0 (the Windows test fixes must be done first)
  - Run `npm.cmd test`, `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd run validate:world` and
    `npm.cmd run check:content`; all must pass. Ensure all tests pass, ask the user if questions arise.
  - Append one line to `docs/kiro-journal.md`

- [x] 14. Wire the Radio_UI in `src/player/main.ts`
  - [x] 14.1 Single Live_Region and locale texts
    - Replace `status()` with `announce(text)`, the only writer of `#status`, through `liveText` and `textContent`
    - `renderTexts()` also sets the skip link text, the Dial labels from `stationLabel`, the checked radio and
      `data-station`, the credits labels and `CREDITS` texts, `aria-valuetext` from `knobText`, the notice from
      `noticeText` and `document.documentElement.lang`; call it synchronously before any `step` after a locale switch
    - Keep `let lang = pickLang(navigator.language)`; remove the `tower`, `maze` and `booth` keys from
      `src/player/i18n.ts` once nothing reads them
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 2.1, 2.9, 4.6, 4.12, 8.2, 8.8, 8.12, 10.2, 10.9, 13.10, 14.1, 14.5, 14.7, 14.8_

  - [x] 14.2 Profile wiring
    - Replace `loadProfile` with `parseProfile` (inside `try`); in `start()` build the Profile with `profileField` and
      write `serializeProfile` inside `try`, falling back to `{ name: null, city: null }` on failure
    - Fill the fields with the `value` property instead of `setAttribute('value', …)`; build the live bulletin line with
      `bulletinName`; the Profile goes nowhere else
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 6.2, 10.8, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 12.1_

  - [x] 14.3 Route Engine_Events through `routeEvents`
    - `run(events)` calls `routeEvents` and interprets each `UiEffect` in order: `sync_scene`, `speak` (one segment
      group per effect), `live` through `announce`, `cue`, `options` (buttons, `shownOptions`), `flourish` (add and
      remove the `.flourish` class), `show_menu` (focus the checked radio), `end`
    - `showEnd(next)` puts a native "Tune to `stationLabel(next)`" button and the existing "Play again" button in
      `#options` and removes the save
    - Number keys use `optionKeyIntent(shownOptions, n)` while the Option_List is shown, else `availableExits`
    - `apply()` moves focus with `focusSurfaceAfter`; the Say_Form uses `sayText` and keeps focus in the field when blank
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.8, 1.12, 1.13, 2.10, 2.11, 7.5, 8.3, 8.4, 8.5, 8.10, 8.11_

  - [x] 14.4 Shared `beginGame`, the Dial and the knob
    - Add `beginGame(world, saved)` that builds `s` with `startState` and sets the knob from `s.intensity`; use it in
      `start()` and `tune()`
    - `tune(id)` follows `tunePlan`: noop for the same Station; else stop narration first when a clip plays, `await
      mixer.init`, `mixer.setNarrationStyle`, then `beginGame`, `renderTexts()`, and `repeat` or `run(s.events)`; on an
      unknown Station or a rejected `init`, keep `world` and `s`, re-check the previous radio and announce `tuneFailed`
    - Listen to `change` on the radio group; a `keydown` fallback calls `stepStation` when a browser does not wrap;
      active in every play state
    - Knob `change`: write `clampLevel` back to the knob and send `intensityIntent` when not null; `restart()` keeps
      copying the knob level, and no other path does
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 1.5, 1.6, 1.7, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.12, 2.13, 4.2, 4.3, 4.4, 4.5, 4.7, 4.8, 4.9, 4.10, 4.11_

  - [x] 14.5 Loading wiring and Retry
    - Keep a `LoadingModel` and one effect runner: `play_static` calls `mixer.playCue('ui/static')`, `loading_text`
      announces `tuning`, `arm_timer` starts a 500 ms `setTimeout` with a function callback
    - Send `trigger` `first_start` from the start buttons, `station` from `tune()`, `retry` from Retry; remove the old
      direct `playCue('ui/static')` calls
    - `speak()` takes the segment groups, flattens them with `markSentenceStarts` and wraps `playNarration`: for a
      `first` segment send `sentence_start`, then `started` on `onStart` and `missing` on a `missing` result; later
      segments go straight to the Mixer
    - Retry calls `narration.reload()`, sends the `retry` trigger and replays `lastSentence`; move `failure.reset()` to
      the first `onStart` after Retry; a `missing` result never calls `step`
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 3.12, 3.13, 3.14, 10.6_

  - [x] 14.6 Tick gate and push-to-talk hardening
    - The 1 s `setInterval` (function callback) sends `tick` only when `shouldTick` is true, with `listening`,
      `creditsOpen`, notice and ended state in the gate; missed seconds are never made up
    - Call `stopTalking()` on window `blur` and on `visibilitychange` to hidden; keep the `mic_on`/`mic_off` cues and
      texts once each, `aria-pressed`, the voice-off path and no Intent on a session with no result
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 1.9, 1.10, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 9.12_

  - [x] 14.7 Credits_Screen open and close
    - Fill `#credits` from `CREDITS` with `textContent`; set `#credits-repo` `href` from `CREDITS.repositoryUrl` only
    - Open from `#btn-credits-notice` or `#btn-credits-radio`: remember the opener, set `creditsOpen`, `mixer.suspend()`
      and `mixer.pauseVoice()`, show the section and focus `#credits-title` in the same task; send no Intent
    - Close by the close button or Escape inside the section: hide it, `mixer.resume()` and `mixer.resumeVoice()`,
      clear `creditsOpen`, focus the opener
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 12.8, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.10, 13.11, 13.12, 13.13_

  - [x] 14.8 Visualizer wiring and reduced motion
    - With reduced motion off, a `requestAnimationFrame` loop calls `soundRadar(world, s, mixer.audioContext.currentTime)`
      once per frame only while the radio is shown and the notice and credits are closed, then `fadeMarks` and
      `paintRadar`
    - With reduced motion on, stop the loop and paint one still frame after each non-tick `step` and after a Station
      change; pass an empty `prev` on a Station change
    - A `matchMedia('(prefers-reduced-motion: reduce)')` `change` listener only switches the Visualizer mode (guard
      when `matchMedia` is missing); it touches no state, Station, knob, locale, Mixer or focus
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 5.1, 5.2, 5.3, 5.6, 5.8, 5.9, 5.10, 7.2, 7.3, 7.6, 7.7_

  - [ ]* 14.9 Write unit test for the Retry reset
    - In `test/radio-ui.units.test.ts`, with `makeMixer`-style fakes: replaying a sentence through `playSentence` with a
      `playNarration` wrapper that calls `failure.reset()` on the first `onStart` keeps Retry visible while the clip is
      missing and hides it once a clip starts
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 3.8, 3.10_

- [x] 15. Checkpoint: wired Radio_UI
  - Depends on task 0 (the Windows test fixes must be done first)
  - Run `npm.cmd test`, `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd run validate:world` and
    `npm.cmd run check:content`; all must pass. Ensure all tests pass, ask the user if questions arise.
  - Run `npm.cmd run build:replay`, then the browser checks `npm.cmd run e2e` (`tools/e2e/play-all.mjs` on `dist`);
    both must pass
  - `build:replay` runs `check:audio` and `check:coverage`, which only read existing audio; it must not trigger
    `build:audio`
  - Append one line to `docs/kiro-journal.md`

- [ ] 16. Source hygiene and browser checks
  - [x] 16.1 Write the Radio_UI source scanner
    - Add `test/radio-ui-scanner.ts` exporting `scanRadioUi(path, text): string[]` for `index.html`, `src/player/**`,
      browser files in `src/adapters/**` and `style.css`: forbidden APIs of R12.2, string first argument to
      `setTimeout`/`setInterval`, `aria-live="assertive"`, `role="alert"`, more than one `aria-live`, `http(s)://` URLs
      in `src`, `href`, CSS `url()` or `@import` other than the Repository_Link, `video: true`, `getUserMedia({ video`
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 8.2, 9.8, 12.2, 12.3, 12.4, 12.7_

  - [x] 16.2 Write property test for the source scanner
    - In `test/radio-ui.hygiene.test.ts`: the clean tree reports nothing and holds exactly one `aria-live="polite"`;
      as a property, copies of real files with a generated forbidden token at a generated position are reported
    - Required, not optional: R12.7 asks for this check in the test suite
    - Append one line to `docs/kiro-journal.md`
    - **Property 22: The source scanner catches forbidden code**
    - **Validates: Requirements 8.2, 12.2, 12.3, 12.4, 12.7, 9.8**

  - [x] 16.3 Update `tools/e2e/play-all.mjs` for the new markup
    - Select Stations through the radio inputs instead of `#st-maze` and `#st-booth`; send the CSP header from
      `deploy/Caddyfile` on every response of the local test server
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 2.12, 12.4_

  - [ ] 16.4 Add the browser checks to `tools/e2e/play-all.mjs`
    - One `aria-live` element and no `assertive` or `alert` at run time; zero CSP violation messages and zero requests
      to another origin across all three Stations; Profile marker values in no request URL, header or body, console
      message or `document.title`
    - With `Emulation.setEmulatedMedia` set to `prefers-reduced-motion: reduce`, every visible element has computed
      `animation-name: none` or 0 s duration and 0 s `transition-duration` from the Notice_Screen on; switching the
      setting during play keeps Station, Intensity, locale and focused element
    - Nothing plays and no Intent is sent before a start button; the Dial changes Station while a clip plays and while
      the Option_List is shown; markup Game_Text shows literally and creates no element
    - Append one line to `docs/kiro-journal.md`
    - _Requirements: 2.12, 7.1, 7.3, 8.2, 10.1, 11.2, 12.3, 12.4, 12.5, 12.6_

- [ ] 18. Update `docs/a11y-manual-test.md` for the Radio_UI
  - Follow design.md, Testing Strategy, Manual: update the steps for the single Live_Region (`#status`; the step that
    says the caption is read by the live region)
  - Add Dial steps: a `fieldset` of radio inputs, arrow keys change Station, wrap-around at both ends
  - Add Credits_Screen steps: open it from the Notice_Screen and from the radio, focus moves to the heading, Escape
    returns focus to the opener, the Credit_Line and the Repository_Link are present
  - The screen-reader pass itself stays manual; this task only edits the document
  - Append one line to `docs/kiro-journal.md`
  - _Requirements: 8.2, 8.3, 2.1, 2.3, 2.4, 2.11, 13.1, 13.2, 13.3, 13.4, 13.7, 13.12_

- [ ] 17. Final checkpoint
  - Depends on task 0 (the Windows test fixes must be done first) and on task 18 (manual test document)
  - Run `npm.cmd test`, `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd run validate:world` and
    `npm.cmd run check:content`; all must pass. Ensure all tests pass, ask the user if questions arise.
  - Run `npm.cmd run build:replay`, then the browser checks `npm.cmd run e2e` (`tools/e2e/play-all.mjs` on `dist`);
    both must pass
  - `build:replay` runs `check:audio` and `check:coverage`, which only read existing audio; it must not trigger
    `build:audio`
  - Append one line to `docs/kiro-journal.md`

## Notes

- Only 3.4, 8.3 and 14.9 are marked with `*` (optional unit tests). Every property test sub-task is required, because
  design.md says each correctness property is implemented by a property test. 10.3, 11.2, 12.3, 12.4, 16.2 and 16.4
  are also required, because R11.2, R12.4, R7.1, R7.3, R14.3, R6.4/R8.9 and R12.7 describe their own automated checks.
- Task 0 comes first: every checkpoint (9, 13, 15, 17) depends on it, because `npm.cmd test` cannot pass on this
  Windows machine until it is done.
- Task 18 is numbered after the existing ids so that no reference changes; it is placed before the final checkpoint 17,
  which depends on it.
- Each task references requirement criteria for traceability; property tasks name their design property.
- Property tests use fast-check with at least 100 runs and the tag comment from the design.
- Between tasks 12.1 and 14.4 the page markup and `main.ts` disagree (for example the old `#st-*` buttons), so the
  browser build is not usable until 14.4; the Node test suite stays green throughout.
- Do not push or open a PR while tasks 12.1 to 14.4 are in progress (the browser build is broken in that window).
- Task 18 updates `docs/a11y-manual-test.md`; the screen-reader pass (NVDA, TalkBack) and the no-screen play-through
  stay manual. `AGENTS.md` also asks to update `.private/MEMORIA-KIRO.md` when it exists.
- Open Questions 1, 7, 10, 11, 13 and 15 stay provisional as in the design; no task decides them. Open Question 9 was decided on 2026-11-17 (dialog, inert background; see task 14.7).

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["0", "1.1", "2.1", "3.1", "4.1", "6.1", "7.1", "8.1", "10.1"] },
    { "id": 1, "tasks": ["1.2", "3.4", "4.2", "5.1", "7.2", "10.2", "11.1", "12.1", "12.2"] },
    { "id": 2, "tasks": ["1.3", "5.2", "8.3", "12.3", "12.4"] },
    { "id": 3, "tasks": ["2.2", "10.3"] },
    { "id": 4, "tasks": ["2.3", "11.2"] },
    { "id": 5, "tasks": ["2.4", "14.1"] },
    { "id": 6, "tasks": ["2.5", "14.2"] },
    { "id": 7, "tasks": ["2.6", "14.3"] },
    { "id": 8, "tasks": ["3.2", "14.4"] },
    { "id": 9, "tasks": ["3.3", "14.5"] },
    { "id": 10, "tasks": ["4.3", "14.6"] },
    { "id": 11, "tasks": ["4.4", "14.7"] },
    { "id": 12, "tasks": ["4.5", "14.8", "16.1", "16.3"] },
    { "id": 13, "tasks": ["5.3", "14.9", "16.2"] },
    { "id": 14, "tasks": ["5.4", "16.4", "18", "15"] },
    { "id": 15, "tasks": ["5.5"] },
    { "id": 16, "tasks": ["5.6"] },
    { "id": 17, "tasks": ["5.7"] },
    { "id": 18, "tasks": ["5.8"] },
    { "id": 19, "tasks": ["5.9"] },
    { "id": 20, "tasks": ["6.2"] },
    { "id": 21, "tasks": ["6.3"] },
    { "id": 22, "tasks": ["6.4"] },
    { "id": 23, "tasks": ["6.5"] },
    { "id": 24, "tasks": ["6.6"] },
    { "id": 25, "tasks": ["7.3"] },
    { "id": 26, "tasks": ["7.4"] },
    { "id": 27, "tasks": ["8.2"] },
    { "id": 28, "tasks": ["17"] }
  ]
}
```
