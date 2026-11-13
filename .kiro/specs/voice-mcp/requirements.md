# Requirements Document

## Introduction

Dead Air still speaks some lines with the browser voice. In `src/player/main.ts`, system sentences (the re-ask, the clarifying question, the options list, "There is no way through here.", the intensity change, the touch-choices notice) and the player's name in the 3 a.m. bulletin are sent to narration playback with the refs `sys` and `live:name`. No clip exists for those refs in `public/audio/manifest.json`, so `speakDraft` in `src/adapters/web-audio-mixer.ts` falls back to the browser's `speechSynthesis`. That voice is not the host, does not pass the radio filter, and is not mastered or checked by the Audio_Gate.

This feature has two parts.

1. A local development tool: the Voice_MCP_Server, an MCP server for Kiro over stdio with three tools. `list_lines` shows which lines still need audio, system phrases and the bulletin-name stinger first. `render_line` renders one line with the local ZONOS3 server and the existing Build_Audio_Step. `measure` returns the duration and integrated loudness of one clip.
2. A Player change: after the system phrases and the stinger are rendered, the shipped game speaks every line except the player's name from a pre-generated clip, and calls the browser voice only for the player's name in the bulletin, and only with a voice that runs on the device.

The Voice_MCP_Server is a build-time tool. The live demo stays in Replay_Mode with static files only. This spec extends requirements 6, 8 and 20 of `.kiro/specs/dead-air-story-engine/requirements.md` and does not change requirement 18.3.

### Assumptions and decisions to confirm

- **Server ownership.** The Voice_MCP_Server stops the ZONOS3_Server only when the Voice_MCP_Server started it. A server that was already running when a render began stays running.
- **Locale.** English is required. Spanish is an optional extra locale. The Player offers Spanish today, so Spanish lines are required while that stays true.
- **One instance.** One Voice_MCP_Server instance runs per workspace. Coordination between several Kiro windows is out of scope.
- **Freshness.** `audio-cache/` is not tracked. The render key stored in each Manifest entry decides whether a clip is stale, so a fresh clone needs no Cache_Index. Existing entries get their key once from the local Cache_Index, with no re-render.
- **Out of scope.** Music, sound effects, live or cloud voices, automatic judgement of intelligibility, changes to the existing hooks, and the player's name and city in the bulletin. Requirement 18.3 of the story-engine spec is unchanged and the Player keeps its current name playback, limited by requirement 13.13 to a voice that runs on the device. A later spec will voice the name inside the browser, with no network and with the Radio_Filter. That spec also decides where the Bulletin_Name_Stinger plays.
- **Token enforcement.** The ZONOS3_Server is third-party code. This Repository passes the Session_Token to it through the Serve_Script and cannot change how it checks the token. The manual acceptance test of requirement 14 confirms it.
- **Working folder.** Kiro's documentation does not state the working folder of a workspace stdio server. Requirement 2 assumes the Repository_Root, and the manual acceptance test of requirement 14 confirms it. If the assumption fails, no absolute path may be added to the MCP_Config as a fix.

## Glossary

- **Voice_MCP_Server**: The local Model Context Protocol server of this feature. It runs on Node 22.18 or later, which runs its TypeScript source natively with no build step, speaks over standard input and output, and exposes the tools `list_lines`, `render_line` and `measure`.
- **MCP_Client**: The program that launches the Voice_MCP_Server and calls its tools. Today it is Kiro.
- **MCP_Config**: The file `.kiro/settings/mcp.json`, which registers the Voice_MCP_Server with the MCP_Client.
- **Repository**: The tracked files of the project's Git repository.
- **Repository_Root**: The top folder of the Repository.
- **Line**: One text that the game speaks in one language, with one Line_Id.
- **Line_Id**: The string that names a Line and its audio ref, for example `tower/f1_lobby/hint1/en`.
- **Line_Catalog**: The complete list of Lines: every World_Clip, every System_Phrase and the Bulletin_Name_Stinger.
- **World_Clip**: A Line declared in `story/tower.json`, `story/maze.json` or `story/booth.json`: node narration, hint, lock line or bulletin line (the list returned by `collectClips`).
- **System_Phrase**: A Line the Player speaks that is not story narration: the re-ask, the clarifying question and its joining word, the options header, the spoken option numbers, the spoken exit labels, "no way through", "no exits", the intensity change and the touch-choices notice.
- **Bulletin_Name_Stinger**: A short pre-generated host Line, one per language, for the name slot of the 3 a.m. bulletin. Where the Player plays it is out of scope (see Out of scope).
- **Pending_Line**: A Line for which at least one of these holds. (a) The clip file is absent from `public/audio`. (b) The Manifest has no entry for the Line_Id. (c) The Manifest entry fails the Audio_Gate. (d) The `renderKey` of the Manifest entry is absent or differs from the key computed from the current text, the ZONOS3 Host_Voice settings and the current mastering version.
- **Pending_Reason**: One of `missing_file`, `missing_manifest_entry`, `failed_gate`, `stale`, assigned in that order of precedence.
- **Manifest**: The file `public/audio/manifest.json`, one entry per clip with `ref`, `file`, `durationSec`, `integratedLufs`, `voiceId`, `sha256` and `renderKey`.
- **Cache_Index**: The local, untracked file `audio-cache/index.json`, which maps each ref to the key of its last render on this machine. It does not decide whether a Line is pending.
- **Build_Audio_Step**: The program `tools/build-audio.ts`, run by `npm run build:audio`.
- **Audio_Gate**: The rule in `src/engine/clip-checks.ts` and `npm run check:audio`: integrated loudness from -19 to -15 LUFS inclusive, and duration of at most 90 seconds.
- **Host_Voice**: The cast entries `host-en` and `host-es` in `story/cast.json`: ZONOS3-Mini with a documented synthetic reference clip.
- **ZONOS3_Server**: The local ZONOS3 text-to-speech server that `tools/zonos3/serve.sh` starts on the loopback interface.
- **Serve_Script**: The script `tools/zonos3/serve.sh` with the commands `start`, `stop` and `status`.
- **Session_Token**: The random access token that the Serve_Script creates when it starts the ZONOS3_Server and deletes when it stops the ZONOS3_Server.
- **Env_Local_File**: The file `.env.local` at the Repository_Root. It is not tracked.
- **Env_Parser**: The function of the Voice_MCP_Server that reads the Env_Local_File.
- **Env_Printer**: The function that formats a map of keys and values as Env_Local_File text. Tests use it for the round trip.
- **Secret_Values**: The Session_Token value, the value of `ZONOS3_DIR`, the absolute path of the Repository_Root, the absolute path of the home folder, the absolute path of the runtime folder in which the Serve_Script keeps its token and process files (`$XDG_RUNTIME_DIR/deadair-zonos3`, or `/tmp/deadair-zonos3` when `XDG_RUNTIME_DIR` is not set), and the operating system user name. The user name matches only as a whole word, meaning it is not preceded or followed by a letter, a digit or `_`.
- **Prohibited_Data**: Data that no tracked file may contain: real credential values (the Session_Token or any other key or password), user- or machine-specific absolute paths (home folders, mount points), user names, and player data (name and city). Generic path patterns in documentation and platform paths such as the system temporary folder are not Prohibited_Data.
- **Error_Code**: One of `invalid_id`, `unknown_id`, `config_missing`, `voice_not_cleared`, `server_unavailable`, `render_failed`, `gate_failed`, `timeout`, `no_audio`, `tool_missing`.
- **Human_Listen**: A person listens to the clip with headphones, in each shipped language, with the Radio_Filter on, and confirms intelligibility, pronunciation of names and numbers, and pacing.
- **Radio_Filter**: The band-limited voice chain with static that the mixer applies to narration on stations whose narration style is `radio`.
- **Narration_Chain**: The audio path in `src/adapters/web-audio-mixer.ts` through which every clip of the host voice plays, including the Radio_Filter or the behind-the-head placement of the active station.
- **Browser_Voice**: Speech produced by the page through the Web Speech synthesis API (`speechSynthesis`, `SpeechSynthesisUtterance`). A screen reader that reads the polite live region is not the Browser_Voice.
- **Spoken_Sentence**: Any text the Player asks narration playback to speak.
- **Segment**: A clip that carries the whole of a Spoken_Sentence or one part of it. The Player plays the Segments of one Spoken_Sentence in order.
- **Player**: The browser application in `src/player` and `src/adapters`.
- **Replay_Mode**: Playing from pre-generated static files only, with no live generation.
- **Replay_Bundle**: The static files that `npm run build` writes to `dist/`.

## Requirements

### Requirement 1: Local stdio server with no network listener

**User Story:** As a developer, I want the voice tools to run as a local process that talks only over stdio, so that no port or network path is exposed on my machine.

#### Acceptance Criteria

1. THE Voice_MCP_Server SHALL exchange messages with the MCP_Client only through standard input and standard output.
2. THE Voice_MCP_Server process, excluding any child process that it starts, SHALL open no listening socket of any kind (TCP, UDP or Unix domain) from its start until its exit.
3. THE Voice_MCP_Server process, excluding any child process that it starts, SHALL open no network connection (TCP or UDP) to any address, loopback included, from its start until its exit.
4. WHILE the Voice_MCP_Server runs, THE Voice_MCP_Server SHALL write only complete protocol messages to standard output and SHALL write diagnostic text, meaning any log, warning or error text that is not part of a protocol message, only to standard error.
5. WHEN the Voice_MCP_Server starts a child process, THE Voice_MCP_Server SHALL start the child process without a shell.
6. WHEN the Voice_MCP_Server starts a child process, THE Voice_MCP_Server SHALL give the child process only environment variables whose names are on a fixed allow-list of at most 20 names, whatever variables the environment of the Voice_MCP_Server holds, except `ZONOS3_DIR`, which Requirement 3 governs. Each name on the allow-list SHALL be a variable that the Serve_Script, the Build_Audio_Step or `ffmpeg` reads. The allow-list SHALL include `XDG_RUNTIME_DIR`, so that the Serve_Script and the Build_Audio_Step use the same folder for the Session_Token.
7. THE Voice_MCP_Server SHALL resolve every Repository path from the location of its own source file and not from the current working directory, so that launching it from any current working directory gives identical tool results.
8. WHEN the MCP_Client asks for the list of tools, THE Voice_MCP_Server SHALL mark `list_lines` and `measure` as read-only and `render_line` as not read-only in the tool metadata of its answer.
9. THE Replay_Bundle SHALL contain no file copied from the source of the Voice_MCP_Server, no file from the MCP software development kit, and no occurrence of the tool names `list_lines` or `render_line` in any of its files.
10. WHEN the Voice_MCP_Server starts a child process, THE Voice_MCP_Server SHALL give the child process no access to the standard input of the Voice_MCP_Server and SHALL capture the standard output and standard error of the child process inside the Voice_MCP_Server, so that no byte written by a child process reaches the standard output of the Voice_MCP_Server.
11. WHEN the Voice_MCP_Server starts a child process, THE Voice_MCP_Server SHALL pass each argument as a separate array element, so that FOR ALL argument values, including values that contain spaces, quotes, `;`, `&`, `|`, `$`, a backtick or a newline, the child process receives the value unchanged as exactly one argument.
12. WHEN the MCP_Client asks for the list of tools, THE Voice_MCP_Server SHALL list exactly the three tools `list_lines`, `render_line` and `measure` and no other tool.

### Requirement 2: Registration with no machine-specific or secret data

**User Story:** As a maintainer of a public repository, I want the Kiro registration to carry no paths, user names or tokens, so that I can publish it safely.

#### Acceptance Criteria

1. THE MCP_Config SHALL be valid JSON and SHALL register the Voice_MCP_Server as exactly one entry under one server name, with a stdio `command` that is a non-empty string, `args` that is an array of strings, no remote URL, and no disabled flag set to true.
2. THE MCP_Config SHALL contain no value in `command` or in `args` that starts with `/`, `\`, `~` or a drive letter followed by `:`, and no value that contains a `..` path segment, and each element of `args` that contains `/` SHALL resolve from the Repository_Root to a file tracked in the Repository.
3. THE MCP_Config SHALL define no `env` entry for the Voice_MCP_Server, not even an empty one.
4. THE MCP_Config SHALL contain no Prohibited_Data and no string value that starts with `/`, `\`, `~` or a drive letter followed by `:`.
5. THE MCP_Config SHALL list in `autoApprove` exactly the two tool names `list_lines` and `measure`, and SHALL NOT list `render_line` or a wildcard.
6. THE Repository SHALL track `.kiro/settings/mcp.json`.
7. THE Repository SHALL contain no `.gitignore` rule, at any folder level, that causes Git to ignore `.kiro` or any path inside `.kiro`.
8. THE Repository SHALL contain no Prohibited_Data in any file that this feature adds or changes.
9. WHEN the MCP_Client launches the Voice_MCP_Server from the MCP_Config with the Repository_Root as working folder, on a clone where dependencies are installed and the Env_Local_File is absent, THE Voice_MCP_Server SHALL start and report the tools `list_lines`, `render_line` and `measure` within 10 seconds.

### Requirement 3: ZONOS3_DIR from an untracked local file

**User Story:** As a developer, I want my ZONOS3 location in a file that Git ignores, so that my machine layout never reaches the public repository.

#### Acceptance Criteria

1. WHEN `render_line` is called, THE Voice_MCP_Server SHALL read `ZONOS3_DIR` from the Env_Local_File as the file is at the time of that call.
2. THE Repository SHALL list `.env.local` in `.gitignore`, so that Git reports `.env.local` as ignored and no tracked file of the Repository is named `.env.local`.
3. THE Repository SHALL track a file `.env.local.example` at the Repository_Root that contains the line `ZONOS3_DIR=` with an empty value, contains no other assignment line, and contains no absolute path.
4. WHEN the Voice_MCP_Server starts the Serve_Script, THE Voice_MCP_Server SHALL set `ZONOS3_DIR` in the environment of that child process to the validated folder path, and SHALL NOT put the value of `ZONOS3_DIR` in any argument of that child process, in any tool result, or in any diagnostic text on standard error.
5. IF the Env_Local_File is missing, cannot be read or is larger than 65,536 bytes, or IF `ZONOS3_DIR` is absent, is empty or does not name an existing folder (a relative value is resolved against the Repository_Root), THEN THE Voice_MCP_Server SHALL answer `render_line` within 1,000 ms with an error result that carries the Error_Code `config_missing` and a message that names the key `ZONOS3_DIR` and contains no path, SHALL start no process, and SHALL leave every rendered clip and the Manifest unchanged.
6. WHILE `ZONOS3_DIR` is not configured (any condition listed in criterion 5), THE Voice_MCP_Server SHALL answer `list_lines` and `measure` with the same results, for the same arguments and the same repository files, as it gives while `ZONOS3_DIR` is configured, and SHALL NOT answer either tool with `config_missing`.
7. THE Env_Parser SHALL read the Env_Local_File as UTF-8 text with lines ended by LF or CRLF, and SHALL read each line of the form `KEY=VALUE` as one entry, where KEY is the text before the first `=` and VALUE is the text after it, each with leading and trailing spaces and tabs removed, and where KEY is case-sensitive, has 1 to 64 characters, starts with an ASCII letter or underscore, and continues with ASCII letters, digits or underscores.
8. WHEN a key appears more than once in the Env_Local_File, THE Env_Parser SHALL use the value of the last entry of that key in file order, including when that value is empty.
9. THE Env_Printer SHALL format each entry of a map of keys and values as one line of the form `KEY=VALUE`, in the order of the map, with each line ended by one LF character, and SHALL format an empty map as empty text.
10. FOR ALL maps of 0 to 32 entries whose keys are valid under criterion 7 and whose values are single-line strings of 0 to 1,000 valid Unicode characters (a single-line string contains no LF and no CR, and may contain spaces, tabs, `#`, `=`, quote characters, and leading or trailing whitespace), parsing the text that the Env_Printer formats SHALL return a map equal to the original map (round-trip property).
11. WHEN the Env_Parser reads a blank line (zero or more spaces and tabs only), a comment line (the first character other than spaces and tabs is `#`), or any other line that is not a valid entry under criterion 7 (no `=`, or an invalid KEY), THE Env_Parser SHALL skip that line, SHALL continue with the next line, SHALL raise no error, and SHALL copy no part of the skipped line to any output.
12. WHEN VALUE has at least 2 characters and its first and last characters are the same quote character (`"` or `'`), THE Env_Parser SHALL remove that first character and that last character once, and SHALL keep every other character of VALUE unchanged, including spaces, `#` and `=`.

### Requirement 4: One catalog of every spoken line

**User Story:** As a developer, I want one list of every line the game speaks, including system phrases and the bulletin stinger, so that no line is left to the browser voice.

#### Acceptance Criteria

1. THE Line_Catalog SHALL contain every World_Clip, every System_Phrase and the Bulletin_Name_Stinger, including one spoken option number for each whole number from one up to the greatest number of exits that any node offers at any intensity level, and one spoken exit label for each exit in each language, which is the first phrase of that exit in that language.
2. THE Line_Catalog SHALL give each Line a Line_Id, a language (`en` or `es`), a kind (`system_phrase`, `bulletin_stinger` or `world_clip`) and the text to speak, and the text SHALL have 1 to 700 characters.
3. THE Line_Catalog SHALL give no two Lines the same Line_Id, whatever their kind or language.
4. THE Line_Id SHALL have 3 to 5 segments separated by `/`, each segment SHALL have 1 to 32 characters from `a-z`, `0-9` and `_`, the last segment SHALL be `en` or `es` and SHALL equal the language of the Line, and the whole Line_Id SHALL have at most 128 characters.
5. FOR ALL pairs of distinct Line_Ids in the Line_Catalog, the clip file paths that the Build_Audio_Step derives from the Line_Ids SHALL differ, and each path SHALL resolve to a location inside `public/audio` with no `..` component and no absolute component.
6. THE Line_Catalog SHALL give every System_Phrase, and the Bulletin_Name_Stinger, exactly one Line with the language `en`.
7. WHERE the Player offers the Spanish locale (the Player accepts `es` as its language), THE Line_Catalog SHALL give every System_Phrase, and the Bulletin_Name_Stinger, exactly one Line with the language `es`.
8. WHEN the Build_Audio_Step runs without arguments, THE Build_Audio_Step SHALL render every Pending_Line of the Line_Catalog, so that after a run in which every render passes the Audio_Gate the Manifest holds one entry for every Line_Id of the Line_Catalog, including every System_Phrase and the Bulletin_Name_Stinger.
9. THE text of every Line of kind `system_phrase` or `bulletin_stinger` SHALL have sentences of at most 14 words, where a sentence ends at `.`, `?`, `!` or `…` that is followed by whitespace or the end of the text (text with no such mark is one sentence), and a word is a run of characters between whitespace.
10. THE text of every Line of kind `system_phrase` or `bulletin_stinger` SHALL contain none of the following: a dash (U+2012 to U+2015, U+2212, or any hyphen-minus that is not between two letters); a parenthesis or bracket (`(`, `)`, `[`, `]`, `{`, `}`); an emoji (Unicode property Extended_Pictographic); a symbol (Unicode category Sm, Sc, Sk or So, or any of `#`, `%`, `&`, `@`, `*`, `/`, `\`, `_`); a digit or other numeric character (Unicode category N); a URL (the text `://`, a word that starts with `www.`, or letters, a dot and two or more letters with no space between them).
11. THE text of every Line of kind `system_phrase` or `bulletin_stinger` SHALL write each number, time and frequency that it speaks as words of the language of the Line (for example "three a.m." and "eighty-eight point three" in English), and SHALL write each spoken option number as one number word.
12. THE English text of every Line of kind `system_phrase` or `bulletin_stinger` SHALL contain none of the phrases of the contraction list, matched as whole words without regard to case, and SHALL write each contraction it uses with the apostrophe U+0027 (for example "didn't", "don't", "it's"). The contraction list holds at least these phrases: do not, does not, did not, is not, are not, was not, were not, have not, has not, had not, will not, would not, could not, should not, can not, cannot, it is, that is, there is, you are, we are, they are, I am, you will, let us. The phrases from "it is" to "let us" are allowed when they are the last words of a sentence.
13. THE Spanish text of every Line of kind `system_phrase` or `bulletin_stinger` SHALL be in Unicode NFC form with the standard Spanish accent marks and `ñ`, SHALL open each question with `¿` and close it with `?`, SHALL open each exclamation with `¡` and close it with `!`, SHALL address the listener in the singular informal `tú` form (as in the existing phrases "Usa flechas" and "¿Me lo repites?"), and SHALL contain none of the words of the Spain-only and usted list, matched as whole words without regard to case. The Spain-only and usted list holds at least these words: vosotros, vosotras, vuestro, vuestra, vuestros, vuestras, os, vos, usted, ustedes, ordenador, coger, coge, cogen, cogemos, cojo, coja, and any word that ends in `áis` or `éis`.
14. THE text of the Bulletin_Name_Stinger SHALL contain no personal name and no placeholder.
15. IF a Line fails to render or fails the Audio_Gate during a run of the Build_Audio_Step without arguments, THEN THE Build_Audio_Step SHALL continue with the remaining Lines, SHALL exit with a non-zero status after the last Line, SHALL name the Line_Id and the reason of each failed Line, and SHALL leave the clip file, the Manifest entry and the Cache_Index key of each failed Line as they were before the run.
16. IF, before any render, the Line_Catalog breaks criterion 2, 3, 4 or 5, THEN THE Build_Audio_Step SHALL render no Line, SHALL exit with a non-zero status, SHALL name each offending Line_Id and the criterion it breaks, and SHALL change no file.
17. WHERE the first phrase of an exit contains a digit, THE Repository SHALL insert, in the story files `story/*.json`, the same phrase with its numbers written as words (for example "knock on six b") as the new first phrase and SHALL keep every existing phrase, so that keyword matching and the graph and lock tests keep passing.

### Requirement 5: list_lines

**User Story:** As a developer, I want to ask which lines still lack audio, with the system phrases and the stinger first, so that I render the most urgent lines first.

#### Acceptance Criteria

1. WHEN `list_lines` is called with `lang` equal to `en`, `es` or `all`, THE Voice_MCP_Server SHALL return a list that holds exactly the Pending_Lines of the Line_Catalog whose language equals `lang`, or the Pending_Lines of both languages when `lang` is `all` (an empty list when no Line is pending).
2. WHEN `list_lines` is called without the argument `lang`, THE Voice_MCP_Server SHALL return the same result as for `lang` equal to `en`.
3. THE Voice_MCP_Server SHALL return, for each Pending_Line, exactly the fields `id` (the Line_Id), `kind` (`system_phrase`, `bulletin_stinger` or `world_clip`), `lang` (`en` or `es`), `text` (the text of the Line in the Line_Catalog) and `reason` (the Pending_Reason).
4. THE Voice_MCP_Server SHALL order the result so that every Pending_Line of kind `system_phrase` or `bulletin_stinger` comes before every Pending_Line of kind `world_clip`.
5. THE Voice_MCP_Server SHALL keep the Pending_Lines of kind `system_phrase` or `bulletin_stinger` in Line_Catalog order among themselves, and SHALL keep the Pending_Lines of kind `world_clip` in Line_Catalog order among themselves.
6. WHEN `list_lines` is called, THE Voice_MCP_Server SHALL start no child process and SHALL create, modify, rename or delete no file.
7. IF the Manifest file is absent, cannot be opened or cannot be parsed, THEN THE Voice_MCP_Server SHALL treat every Line as a Pending_Line, SHALL give each Line the Pending_Reason `missing_file` when its clip file is absent and `missing_manifest_entry` otherwise, and SHALL return the list without an error.
8. THE Voice_MCP_Server SHALL decide condition (d) of the Pending_Line definition from the `renderKey` of the Manifest entry, and SHALL return the same result whether or not the Cache_Index exists or can be parsed.
9. WHEN `list_lines` is called twice with the same `lang` and no file in the Repository changes between the calls, THE Voice_MCP_Server SHALL return two results with the same Pending_Lines, the same field values and the same order (idempotence).
10. WHEN `render_line` returns the status `rendered` for the Line X and no file other than the files changed by that render changes afterwards, THE Voice_MCP_Server SHALL return, on the next `list_lines` call with a given `lang`, the result that a `list_lines` call with that `lang` returned immediately before the render, minus the entry for X, with every other entry unchanged in field values and relative order.
11. FOR ALL fully rendered states (states in which `list_lines` with `lang` equal to `all` returns an empty list), WHEN the clip file of exactly one Line is removed and no other file changes, THE Voice_MCP_Server SHALL return, for `list_lines` with `lang` equal to `all`, a list that holds exactly one Pending_Line, that Line, with the Pending_Reason `missing_file` (metamorphic property).
12. IF `list_lines` is called with a `lang` value other than `en`, `es` or `all` (including a different letter case, an empty string or a value that is not a string), THEN THE Voice_MCP_Server SHALL reject the call with an error that names the allowed values, SHALL return no Pending_Line, SHALL start no child process and SHALL change no file.
13. IF the Manifest can be read and its entry for a Line has no finite numeric `durationSec` or no finite numeric `integratedLufs`, THEN THE Voice_MCP_Server SHALL treat that entry as failing the Audio_Gate under condition (c) of the Pending_Line definition and SHALL still return the list without an error.

### Requirement 6: Validation of the id argument

**User Story:** As a developer, I want `render_line` and `measure` to accept only ids that exist in the catalog, so that a bad id cannot reach the file system or a process.

#### Acceptance Criteria

1. WHEN `render_line` or `measure` receives a call, THE Voice_MCP_Server SHALL check the `id` argument against the Line_Id grammar of requirement 4 criterion 4 before any file access or process start.
2. IF the `id` argument is absent, is not a string, or is a string that does not match the Line_Id grammar (including the empty string and any string longer than 128 characters), THEN THE Voice_MCP_Server SHALL return the Error_Code `invalid_id` and SHALL access no file and start no process.
3. IF the `id` argument matches the Line_Id grammar and is not in the Line_Catalog, THEN THE Voice_MCP_Server SHALL return the Error_Code `unknown_id`, SHALL start no process and SHALL change no file.
4. THE Voice_MCP_Server SHALL derive every file path from the matching Line_Catalog entry and SHALL NOT build a file path or a child process argument from the received id string.
5. FOR ALL input strings, THE Voice_MCP_Server SHALL accept the string as an id, meaning it returns neither `invalid_id` nor `unknown_id` and continues the call, if and only if the string is identical to a Line_Id in the Line_Catalog. THE Voice_MCP_Server SHALL return `invalid_id` or `unknown_id` for every other string, including strings with `..` segments, a leading `/`, backslashes, percent encodings (for example `%2e%2e`), null characters, leading or trailing whitespace, a trailing line feed, uppercase letters, and full-width or Cyrillic look-alikes of Latin letters, `_` and `/`.
6. IF a tool call has an argument that is not declared for the tool, THEN THE Voice_MCP_Server SHALL reject the call with an error response that indicates an unexpected argument, SHALL access no file and start no process, and SHALL apply this check before it checks the `id` argument.
7. THE Voice_MCP_Server SHALL compare the received id string with each Line_Id by exact, case-sensitive equality, with no trimming, no case folding, no Unicode normalization and no percent-decoding of the received string.

### Requirement 7: ZONOS3 server lifecycle

**User Story:** As a developer, I want the GPU server to run only while a render needs it, so that it does not stay open and exposed.

#### Acceptance Criteria

1. THE Voice_MCP_Server SHALL start the ZONOS3_Server only while it handles a `render_line` call for a Pending_Line that has passed the checks that can return `invalid_id`, `unknown_id`, `config_missing` or `voice_not_cleared`. In this requirement, such a call is a render that needs the ZONOS3_Server.
2. WHEN a render needs the ZONOS3_Server and the `status` command of the Serve_Script reports that it is not running, THE Voice_MCP_Server SHALL record that it started the ZONOS3_Server and SHALL then run the `start` command of the Serve_Script.
3. WHEN a render needs the ZONOS3_Server, the `status` command reports that it is running, and the Voice_MCP_Server has no record that it started it, THE Voice_MCP_Server SHALL reuse the running ZONOS3_Server, SHALL make no record that it started it, and SHALL run no `stop` command for it at any later point.
4. WHEN a render ends successfully, the Voice_MCP_Server has a record that it started the ZONOS3_Server, and no other `render_line` call is waiting, THE Voice_MCP_Server SHALL run the `stop` command of the Serve_Script and wait up to 30 seconds for it to end before it returns the result of that call.
5. IF a render ends with an Error_Code and the Voice_MCP_Server has a record that it started the ZONOS3_Server, THEN THE Voice_MCP_Server SHALL run the `stop` command of the Serve_Script and wait up to 30 seconds for it to end before it returns the Error_Code, even when other `render_line` calls are waiting.
6. WHILE the Voice_MCP_Server has a record that it started the ZONOS3_Server, WHEN standard input closes or the Voice_MCP_Server receives SIGINT or SIGTERM, THE Voice_MCP_Server SHALL end any running render, SHALL run the `stop` command of the Serve_Script, and SHALL exit when `stop` ends or after 30 seconds, whichever comes first.
7. IF the `start` command of the Serve_Script ends with a failure, for example because a model hash does not match, or the ZONOS3_Server is not running when `start` ends, THEN THE Voice_MCP_Server SHALL return the Error_Code `server_unavailable`, SHALL NOT fall back to another voice engine, and SHALL change no clip file and no Manifest entry.
8. WHEN a `render_line` call arrives while another render is running, THE Voice_MCP_Server SHALL hold the call and SHALL start it after the running render ends, in order of arrival, so that at most one render runs at any time.
9. IF a render has not ended 300 seconds after it started running, THEN THE Voice_MCP_Server SHALL end the Build_Audio_Step process of that render, SHALL return the Error_Code `timeout`, and SHALL change no Manifest entry and no published clip. The 300 seconds include the server start and exclude both the time the call waited and the `stop` command.
10. FOR ALL `render_line` calls with a failure at any one of these points: during the `start` command, during the Build_Audio_Step, during the Audio_Gate check, during the Manifest write, when the ZONOS3_Server process ends by itself, when the ZONOS3_Server rejects the Session_Token, at the 300-second timeout, and on an unexpected internal error of the Voice_MCP_Server, IF the Voice_MCP_Server has a record that it started the ZONOS3_Server, THEN THE Voice_MCP_Server SHALL run the `stop` command of the Serve_Script exactly once before the tool call returns (failure-injection property).
11. IF the `status` command of the Serve_Script fails, answers neither "running" nor "not running", or does not end within 10 seconds, THEN THE Voice_MCP_Server SHALL end the `status` process, SHALL return the Error_Code `server_unavailable`, SHALL run neither `start` nor `stop`, and SHALL change no file.
12. IF the `stop` command of the Serve_Script fails or does not end within 30 seconds, THEN THE Voice_MCP_Server SHALL keep the outcome of the render unchanged, SHALL add to the tool result a message that says the ZONOS3_Server may still be running and must be stopped by hand, and SHALL keep the record that it started the ZONOS3_Server so that the next stop trigger runs `stop` again.
13. IF 20 `render_line` calls are already waiting when another `render_line` call arrives, THEN THE Voice_MCP_Server SHALL return the Error_Code `render_failed` with a message that says the render queue is full, and SHALL start no process for that call.

### Requirement 8: Session token handling

**User Story:** As a developer, I want the render to use the token that the Serve_Script creates without that token ever being exposed, so that no web page or log can use or leak the GPU server.

#### Acceptance Criteria

1. THE Voice_MCP_Server SHALL NOT read, copy, log or return the Session_Token, and SHALL NOT put it in the arguments or the environment of any child process.
2. WHEN the Build_Audio_Step sends a synthesis request, THE Build_Audio_Step SHALL authenticate to the ZONOS3_Server with the Session_Token that the Serve_Script created at the most recent `start` of the running ZONOS3_Server, and SHALL send that Session_Token to no destination other than the ZONOS3_Server.
3. WHEN the `stop` command of the Serve_Script runs, THE Serve_Script SHALL delete the Session_Token before the `stop` command returns, whether or not the ZONOS3_Server was still running, so that no Session_Token outlives its ZONOS3_Server session.
4. THE Voice_MCP_Server and the Build_Audio_Step SHALL write the Session_Token value to no file, log or output, including the Manifest, the Cache_Index, the Env_Local_File, standard error and error messages.
5. IF the Build_Audio_Step finds no Session_Token for the running ZONOS3_Server, or reports that the ZONOS3_Server refused the Session_Token, THEN THE Voice_MCP_Server SHALL return the Error_Code `render_failed` with a short message that indicates an authentication failure, SHALL NOT retry the request, SHALL leave the published clip file, the Manifest and the Cache_Index unchanged, and, when the Voice_MCP_Server started the ZONOS3_Server, SHALL run the `stop` command of the Serve_Script according to requirement 7 before the tool call returns.
6. WHEN the Serve_Script starts the ZONOS3_Server, THE Serve_Script SHALL create a new Session_Token of at least 128 bits of randomness that differs from the previous Session_Token, and SHALL make it readable only by the operating system user who runs the Serve_Script.
7. THE Serve_Script SHALL start the ZONOS3_Server with the Session_Token as the access token of the ZONOS3_Server (the `ZONOS3_ACCESS_TOKEN` variable of the server process), so that the ZONOS3_Server, which is third-party code outside this Repository, refuses a request that carries no Session_Token, a Session_Token from an earlier session, or any other value, and synthesizes no audio for it.

### Requirement 9: Render one line

**User Story:** As a developer, I want `render_line` to render one catalog line with ZONOS3 through the existing audio step, so that the new clip is mastered and checked like every other clip.

#### Acceptance Criteria

1. THE Build_Audio_Step SHALL accept one Line_Id and SHALL render, master and check only the Line with that Line_Id, leaving the Manifest entries, the Cache_Index keys, the clip files and the recorded durations of every other Line byte-for-byte unchanged.
2. WHEN `render_line` is called for a Pending_Line, THE Voice_MCP_Server SHALL run the Build_Audio_Step for that one Line_Id with the engine `zonos3` and SHALL NOT run Piper or any other engine at any point of the call.
3. THE Build_Audio_Step SHALL render each System_Phrase and the Bulletin_Name_Stinger with the Host_Voice `host-en` for a Line in `en` and `host-es` for a Line in `es`, and SHALL record the `voiceId` of that Host_Voice in the Manifest entry.
4. THE Build_Audio_Step SHALL master every clip that `render_line` renders with the one mastering chain and the one mastering version that it applies to every World_Clip, so that the Cache_Index key of a System_Phrase or the Bulletin_Name_Stinger holds the same mastering version as the key of a World_Clip.
5. WHEN `render_line` is called with a valid Line_Id of a Line that is not a Pending_Line and the configuration check of requirement 3 passes, THE Voice_MCP_Server SHALL return `id`, `status` set to `up_to_date`, `file`, `durationSec`, `integratedLufs` and `voiceId` with the values of the Manifest entry, and `humanListen` set to `needed`, SHALL start no ZONOS3_Server, SHALL NOT run the Build_Audio_Step and SHALL change no file.
6. WHEN `render_line` renders a Line, THE Build_Audio_Step SHALL write the rendered and mastered clip into an untracked temporary folder outside `public/audio`, and only after the clip passes the Audio_Gate SHALL replace the published clip and then the Manifest entry for that Line_Id, each by an atomic rename, with the `ref`, `file`, `durationSec`, `integratedLufs`, `voiceId`, `sha256` and `renderKey` of the published clip, so that the Manifest never names a clip file that is absent or incomplete.
7. THE Build_Audio_Step SHALL write the Manifest so that a reader, at any instant during the write, reads either the complete previous content or the complete new content, and both parse as valid JSON.
8. IF a rendered clip fails the Audio_Gate, THEN THE Voice_MCP_Server SHALL return the Error_Code `gate_failed` with the reasons that the Audio_Gate reports, SHALL leave the previously published clip file, the Manifest and the Cache_Index unchanged, and SHALL discard the rejected render so that no file of it remains in `public/audio`.
9. THE Build_Audio_Step SHALL apply to every clip that `render_line` renders the Audio_Gate limits of -19 to -15 LUFS inclusive and 90 seconds inclusive, with no `render_line` argument that changes either limit.
10. WHEN `render_line` renders a Line successfully, THE Voice_MCP_Server SHALL return `id` equal to the requested Line_Id, `status` equal to `rendered`, `file` as the path of the published clip relative to `public`, `durationSec` in seconds and `integratedLufs` equal to the values of the new Manifest entry, `engine` equal to `zonos3`, `voiceId` equal to the `voiceId` of the new Manifest entry, and `humanListen` equal to `needed`.
11. THE Voice_MCP_Server SHALL NOT state or imply in any tool result that a clip is verified, intelligible or of good quality, and its only reference to Human_Listen in a tool result SHALL be the field `humanListen` set to `needed`.
12. IF the Build_Audio_Step exits with a non-zero status for a cause to which no other Error_Code applies, THEN THE Voice_MCP_Server SHALL return the Error_Code `render_failed` with a message that follows requirement 11.
13. WHEN `npm run check:audio` runs after a successful `render_line`, THE Audio_Gate SHALL report no violation for the clip of that Line_Id.
14. WHEN a rendered clip passes the Audio_Gate, THE Build_Audio_Step SHALL record the key computed from the current text, the ZONOS3 Host_Voice settings and the current mastering version as the `renderKey` of the Manifest entry and in the Cache_Index, so that the Line is not a Pending_Line afterwards.
15. WHEN a rendered clip passes the Audio_Gate, THE Build_Audio_Step SHALL record the measured duration, equal to the `durationSec` of the Manifest entry, in the story asset of the Line for a World_Clip and in the Line_Catalog entry of the Line for a System_Phrase or the Bulletin_Name_Stinger.
16. IF a `render_line` call returns any Error_Code, THEN THE Voice_MCP_Server SHALL leave the clip file, the Manifest, the Cache_Index and the recorded durations of every Line exactly as they were before the call, and SHALL leave no new file in `public/audio`.

### Requirement 10: measure

**User Story:** As a developer, I want to measure one clip on disk, so that I can see its duration and loudness against the limits.

#### Acceptance Criteria

1. WHEN `measure` receives a Line_Id that is in the Line_Catalog and whose clip file exists, THE Voice_MCP_Server SHALL return `id`, `file` (relative to `public`), `durationSec` (in seconds, rounded to 0.01 s) and `integratedLufs` (in LUFS, to one decimal place as `ebur128` reports it), measured on the clip file at the time of the call with `ffprobe` and `ffmpeg` `ebur128`, and not read from the Manifest or the Cache_Index.
2. WHEN `measure` returns a measurement, THE Voice_MCP_Server SHALL include the boolean `withinGate`, computed by the Audio_Gate on the returned `durationSec` and `integratedLufs`, true if and only if `integratedLufs` is from -19 to -15 inclusive and `durationSec` is at most 90, and SHALL include no `reasons` when `withinGate` is true.
3. WHEN `measure` returns a measurement for a Line whose Line_Id names a node narration or a hint, THE Voice_MCP_Server SHALL also return `sceneSequenceSec` and `sceneWithinLimit`, and SHALL omit both fields for every other kind of Line. `sceneSequenceSec` is the sum, rounded to 0.01 s, of the `durationSec` values, each measured on its clip file as in criterion 1, of the narration and all hints of that node in that language, including the measured Line. `sceneWithinLimit` is true when the returned `sceneSequenceSec` is at most 90, and false otherwise.
4. IF the Line_Id is in the Line_Catalog and its clip file does not exist, or exists but cannot be decoded as audio or yields no loudness value, THEN THE Voice_MCP_Server SHALL return the Error_Code `no_audio` and no measurement fields.
5. IF the clip file exists and `ffmpeg` or `ffprobe` cannot be started because it is not installed, THEN THE Voice_MCP_Server SHALL return the Error_Code `tool_missing` and no measurement fields.
6. IF a `measure` call, counted from the start of the call and including every child process it starts, lasts longer than 30 seconds, THEN THE Voice_MCP_Server SHALL terminate every child process of that call, SHALL return the Error_Code `timeout` and SHALL return no measurement fields.
7. WHEN `measure` is called, THE Voice_MCP_Server SHALL start no ZONOS3_Server and SHALL create, modify or delete no file in the Repository, including the Manifest, the Cache_Index and every clip file, whatever the outcome of the call.
8. IF `withinGate` is false, THEN THE Voice_MCP_Server SHALL include `reasons`, a list with one text for each Audio_Gate limit that the clip breaks, as the Audio_Gate reports them, and SHALL return the measurement as a normal result and not as the Error_Code `gate_failed`.
9. IF `sceneSequenceSec` is required and the clip file of at least one other Line of that node in that language does not exist or cannot be decoded as audio, THEN THE Voice_MCP_Server SHALL return `sceneSequenceSec` and `sceneWithinLimit` as null, SHALL return `sceneMissing` with the Line_Ids of those Lines, and SHALL still return the measurement of the requested Line.

### Requirement 11: No secrets or machine paths in output

**User Story:** As a developer who publishes logs and screenshots, I want tool results and logs free of secrets and local paths, so that they are safe to share.

#### Acceptance Criteria

1. THE Voice_MCP_Server SHALL replace every exact, case-sensitive occurrence of every Secret_Value that exists and is not empty with the fixed placeholder `***`, in every string of every tool result, every error message and every log line written to standard error, before the Voice_MCP_Server emits it.
2. FOR ALL child process output strings, including strings in which Secret_Values overlap or contain one another, THE Voice_MCP_Server SHALL emit a redacted string that contains none of the non-empty Secret_Values.
3. WHEN the Voice_MCP_Server includes child process output in an error message, THE Voice_MCP_Server SHALL include at most the last 2000 characters of that output, counted after redaction, and SHALL include the whole output when it has 2000 characters or fewer.
4. THE Voice_MCP_Server SHALL express every file path in a tool result relative to `public` when the path is inside `public`, and relative to the Repository_Root otherwise, with no leading `/`, no drive letter and no `..` segment, and SHALL include no path that is outside the Repository.
5. IF a tool call returns an error, THEN THE Voice_MCP_Server SHALL return exactly one Error_Code from the Error_Code list and a message of at most 200 characters, not counting the child process output of criterion 3, and SHALL include no stack trace of its own, meaning no line that starts with `at ` followed by a function name or a file location.
6. WHEN child process output arrives in more than one chunk, THE Voice_MCP_Server SHALL redact the joined output, so that a Secret_Value split across two chunks is replaced like any other occurrence.

### Requirement 12: Synthetic and licensed voices only

**User Story:** As a project owner in a contest with voice rules, I want every rendered clip to use a cleared synthetic voice, so that no clip imitates a real person or breaks a license.

#### Acceptance Criteria

1. WHEN `render_line` receives an id that passed the id check of requirement 6, THE Voice_MCP_Server SHALL check that the Host_Voice entry of the Line's language meets all of conditions (a) to (d). The Voice_MCP_Server SHALL run the check before it starts any process, before it changes any file, before the `config_missing` check of requirement 3 and before the `up_to_date` decision of requirement 9.
   - (a) `clonesRealPerson` is the boolean value false. A missing, null, string or any other value fails.
   - (b) The reference origin text starts with the exact, case-sensitive text `Synthetic:`, and the reference clip file that the entry names exists in the Repository.
   - (c) One row of `THIRD_PARTY.md` records both the voice id of the entry and the license of the entry.
   - (d) The license of the entry is one of the licenses listed in criterion 5.
2. IF any condition of criterion 1 fails, or no Host_Voice entry exists for the Line's language, or the Host_Voice entries or `THIRD_PARTY.md` cannot be read, THEN THE Voice_MCP_Server SHALL return the Error_Code `voice_not_cleared` with a short message that indicates which condition failed, SHALL start no child process (so no ZONOS3_Server and no Build_Audio_Step run), SHALL change no file, and SHALL NOT fall back to another voice or engine.
3. THE Voice_MCP_Server SHALL render each Line only with the Host_Voice entry of that Line's language and the ZONOS3-Mini weights that this entry names and `THIRD_PARTY.md` records, and SHALL use no other entry, no other engine and no other weights.
4. WHEN a commit adds or replaces a voice, a model weights file or a reference clip file that the Voice_MCP_Server renders with, THE Repository SHALL contain, in that commit or in an earlier commit, one row in `THIRD_PARTY.md` for the item with non-empty source, version, license, voice or model id, and date checked in the form YYYY-MM-DD.
5. THE Repository SHALL record in `THIRD_PARTY.md`, for every voice and every model weights file that criterion 3 permits the Voice_MCP_Server to render with, a license that is one of `Apache-2.0`, `MIT`, `BSD-2-Clause`, `BSD-3-Clause`, `CC0-1.0` or `Unlicense`, so that each license permits commercial use.

### Requirement 13: The Player uses pre-generated voice for every line except the player's name

**User Story:** As a player, I want every line except my name to be the host, in the radio, so that the game sounds the same everywhere and my name never leaves my device.

#### Acceptance Criteria

1. WHEN the Player speaks a Spoken_Sentence, THE Player SHALL play the Manifest clip of each of its Segments, one after another in sentence order, with no two Segments playing at the same time.
2. THE Player SHALL NOT call the Browser_Voice for any Spoken_Sentence other than the player's name and city in the bulletin (ref `live:name`), including when a Segment has no clip, when a clip fails to load, and when the Manifest is empty or missing.
3. THE Player SHALL call the Browser_Voice from one place only: the playback of the ref `live:name`.
4. WHEN the Player plays a System_Phrase, THE Player SHALL route the clip through the Narration_Chain of the active station.
5. WHEN a clip starts playing, THE Player SHALL show the text of that clip as the caption, replacing the previous caption, no later than 250 milliseconds after the clip starts.
6. THE Player SHALL keep the name and city (each at most 40 characters) in `localStorage` only, and SHALL NOT store them in cookies, in `sessionStorage`, or in the page address.
7. IF the Manifest has no entry for a requested Segment, the clip file of that entry fails to load or decode, or the Manifest request fails, cannot be parsed or has zero entries, THEN THE Player SHALL show the text of the Segment as the caption, SHALL announce once in the polite live region that the voice audio failed to load, SHALL offer a Retry control, reachable by keyboard and screen reader, that requests the audio again, and SHALL keep every other control working. This is a failure path and not a supported way to play.
8. THE Player SHALL NOT show or announce any text that says a draft voice is speaking.
9. FOR ALL stations, nodes, intensity levels 1 to 3, each language the Player offers, and each allowed intent of each node, every Segment of every Spoken_Sentence that the Player can request SHALL have an entry in the Manifest whose clip file is present in the Replay_Bundle, except the ref `live:name` (coverage property).
10. THE Player SHALL send no request to any speech synthesis service (a network service that turns text into audio), in any mode.
11. THE Player SHALL include no part of the player's name or city in the address, the headers or the body of any network request, in any clip file name, or in any Line_Id.
12. THE live URL SHALL stay in Replay_Mode, so that every Spoken_Sentence is played from static pre-generated files and no voice audio is generated while the player plays.
13. WHEN the Player speaks the ref `live:name`, THE Player SHALL use only a Browser_Voice whose `localService` is true and whose language matches the active language, and SHALL NOT fall back to the default voice. IF no such voice is available when the name plays, THEN THE Player SHALL NOT speak the name and SHALL show it only as the caption.

### Requirement 14: Property tests, dependencies and process

**User Story:** As a maintainer, I want tests, exact dependency pins and a written trail, so that the feature stays correct, reproducible and honest about audio quality.

#### Acceptance Criteria

1. THE project SHALL include fast-check property tests only for requirement 3 criterion 10 and requirement 6 criterion 5, SHALL run each for at least 100 generated cases, and SHALL generate, for requirement 6 criterion 5, at least one string of each category that criterion names. THE project SHALL check the other FOR ALL criteria of this document with example tests or with exhaustive checks over the Line_Catalog.
2. THE tests SHALL pass on a machine that has no GPU, no running ZONOS3_Server and no network connection, using the test double `FakeEngine` and a stub of the Serve_Script, and SHALL open no network connection and run no real Serve_Script.
3. THE tests SHALL include example tests that assert the order of calls to the Serve_Script stub and to `FakeEngine` in each of these cases, with the 300-second limit of requirement 7 criterion 9 reached by simulated time and not by real waiting:
   - (a) the ZONOS3_Server is not running and the render succeeds: `status`, `start`, render, `stop`, with `stop` called before the tool call returns;
   - (b) the ZONOS3_Server is not running and the render fails: `status`, `start`, render, `stop`, with `stop` called before the tool call returns and the Error_Code `render_failed` returned;
   - (c) the ZONOS3_Server is not running and the render reaches the timeout: `status`, `start`, render, `stop`, with `stop` called before the tool call returns and the Error_Code `timeout` returned;
   - (d) the ZONOS3_Server is already running and the render succeeds: `status`, render, with no `start` call and no `stop` call.
4. THE tests SHALL include checks that (a) the rules of `.gitignore` ignore `.env.local`, (b) no rule of `.gitignore` ignores `.kiro` or any path inside `.kiro`, including `.kiro/settings/mcp.json`, and (c) `.kiro/settings/mcp.json` has no `env` key at any depth, no string that is an absolute path (a string that starts with `/`, `\`, `~` or a drive letter followed by `:`), no string that contains the operating system user name of the machine that runs the tests as a whole word, and no key or string value that contains the text `token` in any letter case, and each check SHALL fail on a sample input that violates it.
5. THE Repository SHALL pin each dependency that this feature adds to `package.json` to a full version of the form MAJOR.MINOR.PATCH, with no range operator (`^`, `~`, `>`, `<`, `=`, `*`) and no tag such as `latest`, and SHALL record the same version for that dependency in `package-lock.json`.
6. THE Voice_MCP_Server SHALL depend on no package: it SHALL implement JSON-RPC 2.0 over stdio by hand, handling `initialize`, `notifications/initialized`, `tools/list`, `tools/call` and `ping`. IF the manual acceptance test of criterion 14 shows that the MCP_Client cannot connect, THEN THE project SHALL replace the hand-written loop with `@modelcontextprotocol/sdk` 1.32.2 as an exact-pinned devDependency with a `THIRD_PARTY.md` row. For every dependency that this feature adds, THE project SHALL check the license, SHALL add no package that runs install scripts unless the reason is written in its `THIRD_PARTY.md` row, and SHALL give it a `THIRD_PARTY.md` row with source, version equal to the pin, license and date checked in the form YYYY-MM-DD. THE dependency check SHALL run plain `npm audit` and SHALL fail on any high or critical finding. The moderate `minimatch` advisory GHSA-g3hv-75wg-m249 in the eslint development chain is a documented, accepted exception.
7. THE project SHALL document in tracked documentation of the Repository (a) the setup of `.env.local`: copying `.env.local.example`, setting `ZONOS3_DIR`, and the fact that `.env.local` is not tracked, (b) how to register the Voice_MCP_Server in the MCP_Config, (c) for each of `list_lines`, `render_line` and `measure`, its arguments and one example call, and (d) one statement for each security property of requirement 1 (stdio only, no listening socket, no network connection), requirement 7 (ZONOS3_Server runs only during a render, is stopped only when the Voice_MCP_Server started it, 300-second limit, the ZONOS3_Server listens on 127.0.0.1 only and refuses requests without the Session_Token), requirement 8 (the Voice_MCP_Server never reads, logs, returns or writes the Session_Token) and requirement 11 (Secret_Values removed from output, error text of at most 2000 characters, paths relative to `public` or the Repository_Root).
8. WHEN `render_line` returns the status `rendered` for a Line_Id, THE project SHALL record that Line_Id, marked "needs human listen", in the notes of the task that rendered it in the tasks document of this spec and in the line that criterion 10 adds to `docs/kiro-journal.md`, before that task finishes.
9. WHILE no Human_Listen of a Line_Id is recorded under criterion 11, THE project SHALL NOT state in any file that the intelligibility, the pronunciation of names and numbers or the pacing of the clip of that Line_Id is verified, approved or confirmed.
10. WHEN a task of this spec finishes, THE project SHALL add one line to `docs/kiro-journal.md` that gives the date, the mode, the model and what changed, following the format and order of the existing entries, SHALL change no other line of that file, and SHALL add an entry that names the task and the date to `.private/MEMORIA-KIRO.md`.
11. WHEN a person completes a Human_Listen of a Line_Id, THE project SHALL record the Line_Id, the date in the form YYYY-MM-DD and the outcome (`accepted` or `rejected`) in the notes of the task and in the line that criterion 10 adds to `docs/kiro-journal.md`.
12. WHEN `npm run build:replay` runs, THE build SHALL run `npm run check:audio` and a catalog coverage check, and SHALL fail when any Line of the Line_Catalog has no clip file, has no Manifest entry, is stale under condition (d) of the Pending_Line definition, or is outside the Audio_Gate.
13. THE Repository SHALL declare `"engines": { "node": ">=22.18" }` in `package.json`, and `.kiro/steering/tech.md` SHALL state Node 22.18 or newer.
14. THE project SHALL keep in tracked documentation a written manual acceptance test, with a recorded date and outcome, that checks (a) a synthesis request with no token and one with a stale token are both refused and neither generates audio, (b) the ZONOS3_Server listens on 127.0.0.1 only, and (c) the MCP_Client launches the Voice_MCP_Server from the Repository_Root, lists exactly the three tools, and gets a result from a `list_lines` call.
