# Manual accessibility test (Req 5.1, 5.4)

Automated tests cover palette contrast, keyboard mapping, gestures, captions in both languages and the engine.
They cannot prove the game works for a blind player. This manual pass does that part. **Full WCAG conformance is not
claimed**: it needs testing with assistive technologies and an expert accessibility review.

**The screen-reader pass itself (for example NVDA and TalkBack) stays manual.** `npm test` and `npm run e2e` check
the markup, the single live region and the credits text, not what a screen reader says. Steps 2, 3, 5, 7 and 11 to 14
check the radio interface of `.kiro/specs/haunted-radio-ui`: the dial (R2), the live region (R8.2, R8.3) and the
credits screen (R13). Quoted texts are the English ones; in Spanish they come from `src/player/i18n.ts` and the
Station titles in `story/*.json`.

## Setup
- Desktop: Chrome or Edge with NVDA (Windows) or Orca (Linux). Phone: Android TalkBack or iOS VoiceOver.
- Headphones on. Screen off, or a black overlay over the browser window.
- Clear site data before each run so the first-run notice appears.

## Steps (screen off)
1. Load the page. The screen reader reads the title, the age and content notice and the headphones advice.
2. Tab to "Credits", the last button on the notice, and press Enter. Focus moves at once to the heading
   "Credits and license" of the credits dialog, and nothing plays. Read on with the screen reader's reading keys or
   swipes: the credit line "Based on Dead Air (La Hora Muerta) by the Dead Air team"; directly after it, the link
   "Source code on GitHub", whose address is https://github.com/hora-muerta/dead-air (opening it leaves the game, so
   do that last); the copyright line from `NOTICE`; the license line, "License" followed by
   "GNU Affero General Public License v3.0 or later"; the "Voices" heading with one item per synthetic voice in
   `THIRD_PARTY.md`, each with its license; and the "Close" button.
3. Press Tab and Shift+Tab a few times: focus moves only between the link and "Close" (it may pass through the
   browser's own toolbar) and never reaches the notice behind the dialog. Reading on past the end or back past the
   start of the dialog does not reach the notice either. Press Escape: the dialog closes and focus is back on
   "Credits". Press the other language button, then open the credits again: the title, the link text, the license
   label, the "Voices" heading and the close button change language (in Spanish "Créditos y licencia",
   "Código fuente en GitHub", "Licencia", "Voces" and "Cerrar"), while the credit line, the copyright line, the
   license name and the voice list stay in English. Press the close button: the dialog closes and focus is back on
   the credits button.
4. Tab to the language buttons and pick one. Tab to "Start with headphones" and press Enter.
5. Static plays, then the narrator starts. Focus lands on the game surface. The narrator is heard as audio, and the
   text of each scene is also announced once through the status line (`#status`, the only live region). The caption
   (`#caption`) shows the same line on screen but is not a live region, so the screen reader does not read it a
   second time. To hear the current caption, report the focused game surface (NVDA+Tab in NVDA): the caption is its
   description.
6. Without the microphone: press Up Arrow five times on the game surface to walk down the stairs. Each floor is
   announced as you reach it, from "Fifth floor" to "The lobby". In the lobby, press Up Arrow again to try the front
   door: the keypad prompt plays and is announced, "The keypad beeps. It wants two numbers. Say them, or type them."
   Press Tab once to the text field "No microphone? Type what you would say", type a wrong code, "one two", and press
   Enter. The wrong-code line plays and is announced, "A long, low tone. Not those numbers. Somewhere upstairs,
   something laughed." The door stays shut, and focus stays in the field, which is empty again.
   Now type "seven three" (or "7 3") and press Enter; with the microphone, you can instead hold Space on the game
   surface and say the code. You hear "Two beeps, and the lock gives.", then the escape ending plays and its text is
   announced, starting "You push the door and the rain hits your face." Waiting in the lobby without input plays
   three hints in turn (after about 15, 35 and 60 seconds), and the last one says the code; both numbers are also
   heard upstairs, from the television behind 6B and the knocks at door 4C, so the lock can be solved by ear.
7. After the ending, two buttons appear between the game surface and the text field:
   "Tune to 94.7 · The Mirror Maze" and "Play again". Focus stays where it was (provisional, Open Question 13 in
   `.kiro/specs/haunted-radio-ui`). If you typed the code, focus is still in the text field: Shift+Tab once reaches
   "Play again" and once more "Tune to 94.7 · The Mirror Maze". If you said it, focus is on the game surface: Tab once
   reaches "Tune to 94.7 · The Mirror Maze". The screen reader reads each one as a button with that name. Press Enter
   on "Tune to 94.7 · The Mirror Maze": static plays, the status line announces the Station and the loading text
   once, "94.7 · The Mirror Maze. Tuning in. Audio is loading.", focus moves to the game surface, and the Maze's
   first scene plays and its text is announced. Then go back to the Tower, where the next steps start: press
   Shift+Tab until the screen reader reads the dial, the radio button "94.7 · The Mirror Maze", checked, 2 of 3, and
   press Left Arrow (switch to focus mode first if needed, as in step 11) to tune to 88.3 · The Tower. The Tower
   starts again from the top floor, as on the first start, because the end screen removed its save.
8. Tab to the game surface. Press H for help, R to repeat, L to switch language. Each is announced.
9. Press an unknown key and then say nonsense twice (if voice is available): numbered options appear and are read.
10. Change the intensity knob with arrow keys: its value is read as mild, tense or dread.
11. Press Shift+Tab until the screen reader reads the dial: the group "Station" and the radio button
    "88.3 · The Tower", checked, 1 of 3. The dial is a `fieldset` with a legend and three radio buttons in
    frequency order: `#dial-tower` "88.3 · The Tower", `#dial-maze` "94.7 · The Mirror Maze" and `#dial-booth`
    "101.1 · The Booth". If the arrow keys only move the screen reader's reading cursor, switch to focus mode
    (NVDA+Space in NVDA).
12. Press Right Arrow: the selection and focus move to 94.7 · The Mirror Maze. Any line that was playing stops,
    static plays, and the status line announces the Station and the loading text once:
    "94.7 · The Mirror Maze. Tuning in. Audio is loading." Then the Maze's first line plays and its text is
    announced. Focus stays on the dial.
13. Press Down Arrow: 101.1 · The Booth. At the Booth, press Right Arrow: the dial wraps to 88.3 · The Tower. At the
    Tower, press Up Arrow: it wraps to 101.1 · The Booth. Then press Down Arrow at the Booth (it wraps to the Tower)
    and Left Arrow at the Tower (it wraps to the Booth). Each switch gives one burst of static and one status
    announcement with the new frequency and title, and focus stays on the dial, so the next arrow key tunes again.
14. While a line is playing, Tab to "Credits", the last button before the game surface, and press Enter. If the
    line has ended first, Shift+Tab once to "Repeat" and press Enter: the line plays again and focus moves to the
    game surface; then Shift+Tab once back to "Credits" and press Enter. Focus moves at once to the heading
    "Credits and license", the voice and every other game sound pause, and nothing plays while the dialog is open.
    Tab and the reading keys stay inside the dialog, as in step 3, and never reach the radio behind it.
    Press Escape: the dialog closes, focus is back on "Credits", and the line goes on from where it paused. Open the
    credits again and press "Close": the same happens.
15. On the phone: swipe up to walk, swipe left and right to turn, double tap to act, two-finger tap for help.
16. Long press (or hold Space) and say "go down" / "baja". The mic start and stop cues play and are announced.

## Results
| Date | Tester | Device / browser | Screen reader | Steps passed | Issues found |
|---|---|---|---|---|---|
| | | | | | |
