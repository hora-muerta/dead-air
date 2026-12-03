---
name: visual-review
description: Visual review loop for the Dead Air UI. Use after a change to index.html, src/player/style.css, public/*.svg or src/player/visualizer.ts, and before recording the demo video. Starts the dev server, drives it with the playwright MCP, captures the Notice screen in English and Spanish, the radio on each Station, the Option_List, the push-to-talk state, the Credits dialog, an ending screen and the radio at 390x844, then judges every capture against visual-design.md and accessibility.md and returns a numbered fix list with file:line. It never edits files.
---
# Visual review
The Costume Contest judges the screen. This skill looks at the real UI the way a judge will and says what to fix.
It reports. It does not fix. It never edits a source file and never adds one.
The playwright MCP writes every snapshot, screenshot and console log as a file in `.playwright-mcp/` under the
working folder, even when no `filename` is passed. Those files are scratch output and must never reach the
repository. The last step of the review moves the screenshots to a folder outside the repository, where the owner
can look at them, and removes the rest (see "Start and stop the dev server").
## Ground rules
- Read `.kiro/steering/visual-design.md` and `.kiro/steering/accessibility.md` first. They are the rubric.
- Use only the `playwright` MCP tools that are auto-approved: `browser_navigate`, `browser_snapshot`,
  `browser_take_screenshot`, `browser_resize`, `browser_wait_for`, `browser_console_messages`,
  `browser_network_requests`, `browser_click`, `browser_press_key`, `browser_type`, `browser_tabs`, `browser_close`.
  Do not ask for `browser_evaluate` or `browser_run_code_unsafe`.
- Open only the local dev server. The MCP allows only local origins, so any other URL fails on purpose.
- Take a screenshot only at a capture listed below, not after every click. Use `browser_snapshot` (text) to find
  elements and to check state; it costs less than an image.
- Pass a CSS selector as `target` (for example `#start-binaural`, `#dial-maze`, `#say-input`) instead of reading a
  snapshot for a `ref` before every click. `browser_snapshot` with a `target` and `depth` is the cheap way to read
  one element, such as `#status` or which button is `[active]`.
- Run `browser_wait_for` after the call it waits on, never in the same batch. A text wait that starts early can
  pass on the old screen.
- After tuning a Station the app moves focus to the game surface, so arrow keys already reach the game.
- Say what you did not see. A state you could not reach is "not captured", never "fine".
## Start and stop the dev server
1. Check that the port is free: `curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:5173/`. If anything answers,
   do not kill it and do not pick another port, because the MCP allows 5173 and 4173 only. Tell the owner and stop.
2. Start it in the background, with its log outside the repository: `npm run dev > "$(mktemp)" 2>&1 & echo $!`.
   Keep the process ID.
3. Poll the URL until it answers 200, for at most 30 seconds.
4. When the review ends, call `browser_close` and stop the dev server. `npm run dev` leaves a child process, so end
   the children of the saved process ID first (`pkill -P <pid>`), then the process ID itself. Check that the port
   no longer answers.
5. Keep the screenshots outside the repository and delete the rest of the scratch output, and only that. Set
   `dest=/tmp/hora-muerta-capturas/<run>`, where `<run>` is the checkpoint name when the review is a spec checkpoint
   (for example `checkpoint-2`) and the output of `date +%Y%m%d-%H%M` otherwise. If that folder already exists, add
   `-$(date +%H%M%S)` to the name. Then run `mkdir -p -- "$dest"`, `mv -- .playwright-mcp/*.png "$dest"/`,
   `rm -f -- .playwright-mcp/*.yml .playwright-mcp/*.log` and `rmdir .playwright-mcp`. Run `git status --short` and
   confirm that nothing from `.playwright-mcp/` and no image file is left. Give the folder in the report. If
   `.gitignore` does not list `.playwright-mcp/`, say so in the report.
## Captures
Start at 1280x900 (`browser_resize` if the window differs). After each step read the `browser_console_messages`
output once and note any error or warning.
Save each screenshot with `filename` set to `.playwright-mcp/<nn>-<capture>-<width>.png`, for example
`.playwright-mcp/03-tower-1280.png`. A bare file name is saved in the repository root instead.
1. **Notice screen, English.** `browser_navigate` to `http://127.0.0.1:5173/`, click the button "English"
   (`#lang-en`), `browser_snapshot`, one screenshot. The page opens in the browser's language
   (`pickLang(navigator.language)` in `src/player/main.ts`), which may not be English. Checkpoint 1 of
   `radio-visual-polish` found that the Playwright browser on the owner's machine opens in Spanish.
2. **Notice screen, Spanish.** Click the button "Español", one screenshot. Compare the text length and wrapping with
   English.
3. **Radio, Tower (88.3).** Set the language back to English, click the primary start button (binaural), wait with
   `browser_wait_for` until the radio is shown and the first scene text appears in the caption, one screenshot.
4. **Radio, Maze (94.7).** Click the Maze radio in the Dial, wait for the Station text, one screenshot.
5. **Radio, Booth (101.1).** Same for the Booth, one screenshot.
6. **Option_List.** Tune back to a Station, focus the text field "No microphone? Type what you would say", type a
   nonsense word and press Enter, twice. Wait for the numbered option buttons, one screenshot. If the list does not
   appear, say so and give what the live region (`#status`) shows instead.
7. **Push-to-talk.** Focus the game surface and press Space, once, then take a screenshot and read `#status` from
   the snapshot. The key tool presses and releases at once, so a held "listening" look cannot be captured, and a
   headless browser has no microphone, so expect the voice-off text. Record exactly what appears. Judge the
   listening look from the CSS rules for `body.listening` and `[aria-pressed="true"]` (find them with
   `grep -n`), and mark it "styled but not seen".
8. **Credits dialog.** Click the "Credits" button on the radio, wait for the dialog, one screenshot. Check that the
   NOTICE credit line and the repository link are visible. Press Escape and check that focus returns to "Credits".
9. **Ending screen.** Start the Tower, walk down with Arrow Up as the manual test describes in
   `docs/a11y-manual-test.md` step 6, type "seven three" in the text field, and wait for the end screen buttons
   ("Tune to ..." and "Play again"). One screenshot. If the narration keeps the keypad from being reached in a
   reasonable time, say so and take the nearest state you could reach.
10. **Radio at 390x844.** `browser_resize` to 390x844, `browser_navigate` to `http://127.0.0.1:5173/` again, click
    the button "English" (`#lang-en`) as in step 1 and take one screenshot of the Notice screen, then start the
    game and take one of the radio. Check that nothing scrolls sideways, nothing is cut off, and each control is
    still a visible, reachable target. Return to 1280x900.
Finish with `browser_network_requests` once: every request must go to the local origin. Any other origin is a
finding.
## How to judge each screenshot
Rate each capture against these questions, with the rubric files open:
- Does it read as a 1940s tube radio (cabinet, glass dial window with the FM scale, needle behind the glass, rotary
  knob, speaker grille, tube glow, magic-eye tube), or as a black page with a few widgets?
- Is the palette dark, warm and amber? Is black the background and not the whole design?
- Could anything flash or pulse faster than the motion budget allows? Is any motion left under
  `prefers-reduced-motion`?
- Is the visualizer decorative and `aria-hidden`? Is anything only visible there?
- Does every control look and behave like a control? Is focus visible? Is text readable at 4.5:1?
- Does it work at 390 px?
- Does it come from the allowed sources only (inline SVG, CSS gradients, same-origin files)?
Find the source of every finding with `grep -n` in `index.html`, `src/player/style.css`, `src/player/visualizer.ts`
or `public/*.svg`. A finding without `file:line` is not finished.
## Output
Return the list in the chat, not in a file.
- A short table: capture, what it shows, pass or fix.
- A numbered fix list, most visible first. Each item has: the capture it comes from, what is wrong, `file:line`,
  the smallest change that fixes it, and the rule it breaks in `visual-design.md` or `accessibility.md`.
- A "not captured" list with the reason for each.
- Files owned by the front-end owner are named as such in the list, so the engine owner can pass them on.
