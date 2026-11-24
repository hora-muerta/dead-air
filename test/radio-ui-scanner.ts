// Radio_UI source scanner (haunted-radio-ui task 16.1; design Property 22; R8.2, R9.8, R12.2, R12.3, R12.4, R12.7).
// A test helper, not a test file: test/radio-ui.hygiene.test.ts runs it on the real tree and on planted copies, and
// task 16.2 adds the property test. Pure text checks: no DOM, no parser library, no I/O except radioUiFiles.
// Comments are blanked first (offsets and line numbers stay the same), so a comment that names a forbidden API is not
// reported. Strings, template literals and regular expression literals are kept, so `el['innerHTML']` still is.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/** The Repository_Link (requirements glossary, R12.8): the only URL on another origin a Radio_UI file may hold, and
 *  only as a link. Where it would be loaded (`src=`, `url()`, `@import` and the like) it is reported too. */
export const REPOSITORY_LINK = 'https://github.com/hora-muerta/dead-air';

/**
 * The browser files of src/adapters. All nine are reached from the page entry src/player/main.ts through imports
 * (directly, or through web-audio-mixer.ts, web-speech.ts and src/engine/radar.ts), and none imports a `node:` module
 * or reads `process`, so none is Node-only. mixer.ts and recognizer.ts are type-only imports that the bundler erases;
 * they are scanned anyway, because they sit in the same import graph and would ship as soon as they held code.
 * A hygiene test checks this list against the import graph of main.ts, so a new browser adapter cannot be missed.
 */
export const BROWSER_ADAPTERS: readonly string[] = [
  'src/adapters/live-llm-mapper.ts', // main.ts: the optional live guide; fetch to VITE_GUIDE_URL, unset in Replay_Mode
  'src/adapters/local-voice.ts', // web-audio-mixer.ts: picks an on-device speechSynthesis voice
  'src/adapters/mixer.ts', // web-audio-mixer.ts: the SpatialMixer interface (type-only import)
  'src/adapters/procedural-sounds.ts', // web-audio-mixer.ts: synthesizes every cue and ambience buffer at run time
  'src/adapters/recognizer.ts', // main.ts and web-speech.ts: recognizer types (type-only import)
  'src/adapters/spatial-math.ts', // web-audio-mixer.ts and src/engine/radar.ts: listener-space math
  'src/adapters/touch-keyboard.ts', // main.ts: keys and gestures to actions
  'src/adapters/web-audio-mixer.ts', // main.ts: AudioContext, speechSynthesis, fetch, requestAnimationFrame
  'src/adapters/web-speech.ts', // main.ts: SpeechRecognition for push-to-talk
];

/** The files the scanner covers, as paths relative to `root` with forward slashes: index.html, every file under
 *  src/player (style.css and credits.generated.ts included) and BROWSER_ADAPTERS. */
export function radioUiFiles(root: string): string[] {
  const walk = (dir: string): string[] =>
    readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
  return ['index.html', ...walk('src/player').sort(), ...BROWSER_ADAPTERS];
}

type Kind = 'markup' | 'css' | 'script' | 'text';
type Span = [number, number];

/** File kind from the extension: markup (.html, .htm, .svg), CSS, script (.ts, .js and their variants) or text. */
function kindOf(path: string): Kind {
  const ext = /\.(\w+)$/.exec(path)?.[1]?.toLowerCase() ?? '';
  if (ext === 'html' || ext === 'htm' || ext === 'svg') return 'markup';
  if (ext === 'css') return 'css';
  return /^[cm]?[jt]sx?$/.test(ext) ? 'script' : 'text';
}

// ---------------------------------------------------------------------------------------------------------------------
// Comments

const MARKUP_COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
// CSS strings are matched as well, so a `/*` inside a string opens no comment; only the comment matches are kept.
const CSS_STRING_OR_COMMENT = /"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'|\/\*[\s\S]*?(?:\*\/|$)/g;
/** Words after which a `/` starts a regular expression literal rather than a division. */
const REGEX_AFTER = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
/** A `//` right after one of these schemes is a URL pasted into code, not a comment, so the URL check still sees it. */
const SCHEME_BEFORE = /(?:https?|wss?):$/i;
const SPACE = /\s/;
const WORD = /[\w$\u0080-\uffff]/;
const DIGIT = /\d/;
const LETTER = /[A-Za-z]/;
const LINE_BREAK = /[\n\r]/;

/** Comment spans [start, end) of `text`, in order. Markup: `<!-- -->`. CSS: block comments. Script: line and block
 *  comments outside strings, template literals and regular expression literals. Other kinds: none. */
export function commentSpans(path: string, text: string): Span[] {
  const kind = kindOf(path);
  if (kind === 'script') return scriptCommentSpans(text);
  if (kind === 'text') return [];
  const re = kind === 'markup' ? MARKUP_COMMENT : CSS_STRING_OR_COMMENT;
  return [...text.matchAll(re)]
    .filter((m) => m[0].startsWith('<!--') || m[0].startsWith('/*'))
    .map((m): Span => [m.index, m.index + m[0].length]);
}

/** `text` with every comment replaced by spaces and its line breaks kept, so offsets and line numbers do not move. */
export function blankComments(path: string, text: string): string {
  let out = '';
  let at = 0;
  for (const [from, to] of commentSpans(path, text)) {
    out += text.slice(at, from) + text.slice(from, to).replace(/[^\r\n]/g, ' ');
    at = to;
  }
  return out + text.slice(at);
}

/**
 * Comment spans of a TypeScript or JavaScript text. A small scanner steps over strings, template literals (nested
 * `${}` included) and regular expression literals, so the `//` in `'https://x'` or in `/^https:\/\//` opens no comment.
 * A `/` starts a regular expression after an operator, an opening bracket or a word of REGEX_AFTER, and is a division
 * after a name, a number, a literal, `)` or `]`, also after the TypeScript non-null assertion `x!`.
 */
function scriptCommentSpans(src: string): Span[] {
  const spans: Span[] = [];
  const braces: boolean[] = []; // one entry per open `{`; true when it is the `{` of a template `${`
  let regexOk = true;
  let i = 0;
  /** From inside a template literal to just after its closing backtick, or just into its next `${`. */
  const template = (): void => {
    while (i < src.length) {
      const c = src.charAt(i);
      if (c === '\\') i += 2;
      else if (c === '`') { i += 1; regexOk = false; return; }
      else if (c === '$' && src.charAt(i + 1) === '{') { i += 2; braces.push(true); regexOk = true; return; }
      else i += 1;
    }
  };
  while (i < src.length) {
    const c = src.charAt(i);
    const next = src.charAt(i + 1);
    if (c === '/' && next === '/' && !SCHEME_BEFORE.test(src.slice(Math.max(0, i - 6), i))) {
      let j = i + 2;
      while (j < src.length && !LINE_BREAK.test(src.charAt(j))) j += 1;
      spans.push([i, j]);
      i = j;
    } else if (c === '/' && next === '*') {
      const close = src.indexOf('*/', i + 2);
      const end = close === -1 ? src.length : close + 2;
      spans.push([i, end]);
      i = end;
    } else if (c === '"' || c === '\'') {
      let j = i + 1;
      while (j < src.length && src.charAt(j) !== c && src.charAt(j) !== '\n') j += src.charAt(j) === '\\' ? 2 : 1;
      i = j + 1;
      regexOk = false;
    } else if (c === '`') {
      i += 1;
      template();
    } else if (c === '/') {
      const end: number = regexOk ? regexLiteralEnd(src, i) : -1;
      regexOk = end === -1; // an operand follows a division; an operator follows a literal
      i = end === -1 ? i + 1 : end;
    } else if (c === '{') {
      braces.push(false);
      regexOk = true;
      i += 1;
    } else if (c === '}') {
      i += 1;
      if (braces.pop() === true) template();
      else regexOk = true;
    } else if (c === ')' || c === ']') {
      regexOk = false;
      i += 1;
    } else if (SPACE.test(c)) {
      i += 1;
    } else if (WORD.test(c)) {
      let j = i + 1;
      while (j < src.length && WORD.test(src.charAt(j))) j += 1;
      regexOk = !DIGIT.test(c) && REGEX_AFTER.has(src.slice(i, j)) && src.charAt(i - 1) !== '.';
      i = j;
    } else if (c === '!' && !regexOk && next !== '=') {
      i += 1; // TypeScript non-null assertion: `x! / 2` is still a division
    } else if ((c === '+' || c === '-') && next === c) {
      i += 2; // `++` and `--` keep the state
    } else {
      regexOk = true; // any other punctuator
      i += 1;
    }
  }
  return spans;
}

/** Index just after the flags of the regular expression literal that starts at `start`, or -1 when the line ends
 *  before it closes (then that `/` was a division). */
function regexLiteralEnd(src: string, start: number): number {
  let inClass = false;
  for (let j = start + 1; j < src.length; j += 1) {
    const c = src.charAt(j);
    if (LINE_BREAK.test(c)) return -1;
    if (c === '\\') {
      if (LINE_BREAK.test(src.charAt(j + 1))) return -1;
      j += 1;
    } else if (c === '[') {
      inClass = true;
    } else if (c === ']') {
      inClass = false;
    } else if (c === '/' && !inClass) {
      let k = j + 1;
      while (LETTER.test(src.charAt(k))) k += 1;
      return k;
    }
  }
  return -1;
}

// ---------------------------------------------------------------------------------------------------------------------
// Checks. Each regular expression runs on the comment-blanked text of every kind of file, so a token planted anywhere
// outside a comment is found whatever the file type. Matching ignores whitespace and accepts ", ' and ` quotes.

/** R12.2: APIs that parse HTML or run code from a string. */
const API_RULES: readonly (readonly [RegExp, (m: RegExpExecArray) => string])[] = [
  [/innerhtml/gi, () => 'innerHTML'],
  [/outerhtml/gi, () => 'outerHTML'],
  [/insertadjacenthtml/gi, () => 'insertAdjacentHTML'],
  [/document\s*\.\s*(writeln|write)(?![\w$])/gi, (m) => `document.${(m[1] ?? '').toLowerCase()}`],
  [/(?<![\w$])eval\s*\(/g, () => 'eval'],
  [/(?<![\w$])(?:new\s+Function(?![\w$])|Function\s*\()/g, () => 'new Function'],
  [/(?<![\w$])(setTimeout|setInterval)\s*(?:\?\.\s*)?\(\s*["'`]/g, (m) => `a string first argument to ${m[1] ?? ''}`],
];

/** R8.2: an assertive live region, an alert role (attribute, property or setAttribute) and any aria-live attribute. */
const ASSERTIVE = /(?<![\w-])aria-live\s*=\s*["'`]?\s*assertive(?![\w-])/gi;
const ROLE_ALERT = /(?<![\w-])role["'`]?\s*[=:]\s*(?:["'`][^"'`\n]*?(?<![\w-]))?alert(?![\w-])|setAttribute\s*\(\s*["'`]role["'`]\s*,\s*["'`][^"'`\n]*?(?<![\w-])alert(?![\w-])/gi;
const ARIA_LIVE = /(?<![\w$-])(?:aria-live|arialive)(?![\w$-])/gi;

/** R12.3, R12.7: absolute URLs (http, https, ws, wss) and protocol-relative ones where a URL is expected. */
const ABSOLUTE_URL = /(?:https?|wss?):\/\/[^\s"'`<>\\]*/gi;
const PROTOCOL_RELATIVE = /(?:(?<![\w-])(?:src|srcset|href|poster|data|action|formaction)\s*=\s*["'`]?\s*|url\(\s*["'`]?\s*|@import\s+(?:url\(\s*)?["'`]?\s*|["'`])(\/\/[\w[][^\s"'`<>\\]*)/gi;
/** Text just before a URL that loads it, or sends a form to it, instead of linking to it (R12.8). */
const LOADED_BY = /(?:(?<![\w-])(?:src|srcset|poster|data|action|formaction)\s*=\s*|url\(\s*|@import\s+(?:url\(\s*)?)["'`]?\s*$/i;

/** R9.8: a camera constraint. VIDEO_KEY is a `video` key or name inside getUserMedia arguments, except `video: false`. */
const VIDEO_TRUE = /(?<![\w$-])(["'`]?)video\1\s*:\s*true(?![\w$])/g;
const GET_USER_MEDIA = /getusermedia\s*(?:\?\.\s*)?\(/gi;
const VIDEO_KEY = /(?<![\w$-])(["'`]?)video\1(?![\w$"'`-])(?!\s*:\s*false(?![\w$]))/;

/** A URL as shown in a finding: trailing `)`, `,`, `.` and `;` dropped, at most 80 characters. */
function shown(url: string): string {
  const u = url.replace(/[),.;]+$/, '');
  return u.length > 80 ? `${u.slice(0, 77)}...` : u;
}

/** The argument text of the call whose `(` is at `open`, up to the matching `)`, or to the end of the text. */
function callArgs(code: string, open: number): string {
  let depth = 0;
  for (let j = open; j < code.length; j += 1) {
    const c = code.charAt(j);
    if (c === '(') depth += 1;
    else if (c === ')') {
      depth -= 1;
      if (depth === 0) return code.slice(open + 1, j);
    }
  }
  return code.slice(open + 1);
}

/** 1-based line number of offset `at`. */
function lineAt(text: string, at: number): number {
  let line = 1;
  for (let k = text.indexOf('\n'); k !== -1 && k < at; k = text.indexOf('\n', k + 1)) line += 1;
  return line;
}

/**
 * Findings in one Radio_UI file as "<path>:<line>: <what>", in source order, each at most once; an empty list means
 * clean. The kind of file comes from the extension of `path`. In markup one aria-live is allowed (the Live_Region,
 * #status); in any other file every aria-live is a finding.
 */
export function scanRadioUi(path: string, text: string): string[] {
  const markup = kindOf(path) === 'markup';
  const code = blankComments(path, text);
  const hits: { at: number; what: string }[] = [];
  const find = (re: RegExp, what: (m: RegExpExecArray) => string | null): void => {
    for (const m of code.matchAll(re)) {
      const w = what(m);
      if (w !== null) hits.push({ at: m.index, what: w });
    }
  };
  for (const [re, name] of API_RULES) find(re, (m) => `${name(m)} (R12.2)`);
  find(ASSERTIVE, () => 'aria-live="assertive" (R8.2)');
  find(ROLE_ALERT, () => 'role="alert" (R8.2)');
  let live = 0;
  find(ARIA_LIVE, () => {
    if (!markup) return 'aria-live outside index.html; #status is the only Live_Region (R8.2)';
    live += 1;
    return live > 1 ? 'a second aria-live; #status is the only Live_Region (R8.2)' : null;
  });
  find(ABSOLUTE_URL, (m) => {
    if (m[0] !== REPOSITORY_LINK) return `URL on another origin: ${shown(m[0])} (R12.3, R12.7)`;
    const loaded = LOADED_BY.test(code.slice(Math.max(0, m.index - 80), m.index));
    return loaded ? `the Repository_Link loaded as a resource, not a link: ${m[0]} (R12.3, R12.8)` : null;
  });
  find(PROTOCOL_RELATIVE, (m) => `URL on another origin: ${shown(m[1] ?? '')} (R12.3, R12.7)`);
  find(VIDEO_TRUE, () => 'camera: video: true (R9.8)');
  find(GET_USER_MEDIA, (m) =>
    VIDEO_KEY.test(callArgs(code, m.index + m[0].length - 1)) ? 'camera: getUserMedia with a video constraint (R9.8)' : null);
  hits.sort((a, b) => a.at - b.at);
  return [...new Set(hits.map((h) => `${path}:${lineAt(code, h.at)}: ${h.what}`))];
}
