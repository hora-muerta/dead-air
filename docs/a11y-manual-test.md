# Manual accessibility test (Req 5.1, 5.4)

Automated tests cover palette contrast, keyboard mapping, gestures, captions in both languages and the engine.
They cannot prove the game works for a blind player. This manual pass does that part. **Full WCAG conformance is not
claimed**: it needs testing with assistive technologies and an expert accessibility review.

## Setup
- Desktop: Chrome or Edge with NVDA (Windows) or Orca (Linux). Phone: Android TalkBack or iOS VoiceOver.
- Headphones on. Screen off, or a black overlay over the browser window.
- Clear site data before each run so the first-run notice appears.

## Steps (screen off)
1. Load the page. The screen reader reads the title, the age and content notice and the headphones advice.
2. Tab to the language buttons and pick one. Tab to "Start with headphones" and press Enter.
3. Static plays, then the narrator starts. Focus lands on the game surface; the caption is read by the live region.
4. Without the microphone: press Up four times, then Up twice more. You should reach the lobby and escape.
5. Press H for help, R to repeat, L to switch language. Each is announced.
6. Press an unknown key and then say nonsense twice (if voice is available): numbered options appear and are read.
7. Change the intensity knob with arrow keys: its value is read as mild, tense or dread.
8. On the phone: swipe up to walk, swipe left and right to turn, double tap to act, two-finger tap for help.
9. Long press (or hold Space) and say "go down" / "baja". The mic start and stop cues play and are announced.

## Results
| Date | Tester | Device / browser | Screen reader | Steps passed | Issues found |
|---|---|---|---|---|---|
| | | | | | |
