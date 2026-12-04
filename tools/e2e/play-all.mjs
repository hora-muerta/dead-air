// E2E: headless Chrome plays the three Stations of the built bundle over the DevTools protocol and checks the result.
// Usage: npm run build && npm run e2e   (runs: node tools/e2e/play-all.mjs dist)
// Optional: CHROME=<path to Chrome>, E2E_PROFILE=<Chrome profile folder>. Node built-ins only, no dependencies.
// Every step is an assertion. All failures are collected, a PASS/FAIL summary is printed, and the exit code is 1 when any
// check fails, a step is not reached in time, or the whole run passes the hard deadline.
// Browser checks of haunted-radio-ui (design.md, Testing Strategy): one aria-live element and no assertive or alert
// (R8.2); the Tower lock's solved line and the ending text both in the #status history (R8.6); Enter on the Tower end
// screen's "Tune to" button starts the Maze, with one Station text in #status and focus on the Game_Surface (R2.9,
// R2.11); no CSP violation and no request to another origin in any Station (R12.3 to R12.5); the Profile markers in no
// request, console message, page URL or title (R11.2); Reduced_Motion emulated from before the Notice_Screen loads and
// switched during play (R7.1, R7.3); nothing plays and no Intent before a start button (R10.1); the Dial while a clip
// plays and while the Option_List is shown (R2.12); markup Game_Text shown literally and creating no element (R12.6).
// Body attributes for CSS (dead-air-story-engine R22): every change of body[data-phase], [data-intensity],
// [data-station] and body.listening is recorded from before the page's scripts run; the values, the order of the
// phases, the Credits_Screen round trip on the Tower end screen and all seven phases with Reduced_Motion on are checked.
// The instrumentation only observes: scripts that run before the page's own scripts record securitypolicyviolation
// events, audio starts and the #status texts, and one push-to-talk session gets a stand-in for the browser's speech
// service (headless Chrome recognizes nothing), so a recognized transcript with markup reaches main.ts. No file in src/
// or story/ changes.
/* global process, setTimeout, clearTimeout, fetch, WebSocket, URL, console */
import { Buffer } from 'node:buffer';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UI } from '../../src/player/i18n.ts';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const ROOT = resolve(process.argv[2] ?? 'dist');
const HOST = '127.0.0.1';
const PORT = 4317;
const ORIGIN = `http://${HOST}:${PORT}`;
/** URL base the site is served under: '/' by default, '/dead-air/' for GitHub Pages (E2E_BASE). */
const BASE = process.env.E2E_BASE ?? '/';
/** Longest wait for one step, polled every POLL_MS. */
const STEP_MS = 15_000;
/** The Tower bulletin: the intro clip alone is about 8 s before the name line starts. */
const BULLETIN_MS = 25_000;
/** The whole run, setup included. Past it the run stops with exit code 1. */
const HARD_MS = 180_000;
const POLL_MS = 100;
/** Longest wait for one DevTools protocol answer. */
const CDP_MS = 10_000;
/** Time on the Notice_Screen before the start button, so that a stray timer, clip or Intent would show (R10.1). */
const NOTICE_WAIT_MS = 1_200;
/** R7.3: a Reduced_Motion change applies within 1 s. */
const MOTION_MS = 1_000;
// Profile markers (R11.2): letters only, so sanitizeName keeps them; they occur nowhere in the repository.
const NAME = 'Quillara';
const CITY = 'Brekkenholm';
const MARKER = /quillara|brekkenholm/i;
// Markup Game_Text (R12.6). Each Profile field takes at most 40 characters. No word of MARKUP_SAY is a phrase at the
// Maze's first scene, so typed or recognized it maps to the `none` Intent there.
const PROBE_FILE = 'e2eprobe';
const MARKUP_NAME = '<script>alert(1)</script>&"';
const MARKUP_CITY = `<img src=${PROBE_FILE} onerror=alert(1)>`;
const MARKUP_SAY = `${MARKUP_NAME} ${MARKUP_CITY} <b>bold</b>`;
const AUDIO_FILE = /\.(mp3|ogg|oga|wav|m4a|aac|opus|flac|webm)$/i;
const EN = UI.en;
const T0 = Date.now();

// ---------- results ----------
const results = [];
/** The step the run is on, printed by the hard deadline and by a step that throws. */
let stepName = 'setup';
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
  return ok;
}
const errors = [];
const warnings = [];
/** Every console message, log entry and exception as text, for the Profile marker check (R11.2). */
const logs = [];
/** Console or log lines that name the Content Security Policy (R12.4). */
const cspLogs = [];
const reqs = [];
/** Request headers as Chrome sent them (Network.requestWillBeSentExtraInfo), as JSON text. */
const sentHeaders = [];
const wsFrames = [];
const resps = [];
const served404 = [];
const dialogs = [];
/** Page URLs from navigations and probes, and every document.title the probes saw (R11.2). */
const pageUrls = new Set();
const titles = new Set();
/** What the requests are attributed to: the Notice_Screen, one Station, or the final Dial checks. */
let phase = 'notice';
/** The privacy check is not vacuous: the markers did reach the bulletin caption and localStorage. */
const seen = { bulletin: false, storage: false };
/** What the Profile fields held after the markup was typed into them. */
const fields = { name: null, city: null };

function summary() {
  const failed = results.filter((r) => !r.ok);
  console.log('');
  console.log(`LOGS (errors): ${errors.length ? `\n  ${errors.join('\n  ')}` : 'none'}`);
  console.log(`LOGS (warnings, not failing): ${warnings.length ? `\n  ${warnings.join('\n  ')}` : 'none'}`);
  if (served404.length) console.log(`404 from the test server: ${served404.join(', ')}`);
  console.log('');
  console.log('--- e2e summary ---');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${!r.ok && r.detail ? `: ${r.detail}` : ''}`);
  console.log(`elapsed: ${Math.round((Date.now() - T0) / 1000)} s (hard deadline ${HARD_MS / 1000} s)`);
  const ok = results.length > 0 && failed.length === 0;
  console.log(ok ? `RESULT: PASS (${results.length} checks)` : `RESULT: FAIL (${failed.length} of ${results.length} checks failed)`);
  return ok;
}

// ---------- the headers of deploy/Caddyfile ----------
/** The site-wide `header { ... }` block of the Caddyfile as name -> value. Removal lines (`-Name`) are skipped. */
function caddyHeaders(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^\s*header\s*\{\s*$/.test(l));
  const out = {};
  if (start < 0) return out;
  for (const raw of lines.slice(start + 1)) {
    const line = raw.trim();
    if (line === '}') break;
    if (line === '' || line.startsWith('#')) continue;
    const m = /^([A-Za-z][A-Za-z0-9-]*)\s+(?:"((?:[^"\\]|\\.)*)"|(\S.*))$/.exec(line);
    if (m) out[m[1]] = m[2] !== undefined ? m[2].replace(/\\(.)/g, '$1') : m[3];
  }
  return out;
}
const SECURITY = caddyHeaders(readFileSync(join(REPO, 'deploy', 'Caddyfile'), 'utf8'));
const CSP = SECURITY['Content-Security-Policy'];
if (!CSP) {
  console.log('FAIL setup: no Content-Security-Policy line in the header block of deploy/Caddyfile');
  process.exit(1);
}
if (!existsSync(join(ROOT, 'index.html'))) {
  console.log(`FAIL setup: ${join(ROOT, 'index.html')} is missing; run npm run build first`);
  process.exit(1);
}

// ---------- the story, for expected captions ----------
const story = (id) => JSON.parse(readFileSync(join(REPO, 'story', `${id}.json`), 'utf8'));
const TOWER = story('tower');
const MAZE = story('maze');
const BOOTH = story('booth');
const narrationText = (w, nodeId) => w.nodes[nodeId].narration.en.transcript;
/** A Station's English label as the Dial shows it (stationLabel in src/player/dial.ts): the frequency with one decimal,
 *  a space, a middle dot (U+00B7), a space and the title. */
const dialLabel = (w) => `${w.dial.toFixed(1)} \u00B7 ${w.title.en}`;

// ---------- local test server: dist/ with the Caddyfile headers on every response ----------
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
};
const server = createServer(async (req, res) => {
  try {
    const fullPath = decodeURIComponent(new URL(req.url ?? '/', ORIGIN).pathname);
    if (!fullPath.startsWith(BASE)) throw new Error('outside base');
    const urlPath = `/${fullPath.slice(BASE.length)}`;
    const file = resolve(ROOT, `.${urlPath === '/' ? '/index.html' : urlPath}`);
    if (!file.startsWith(ROOT + sep)) throw new Error('outside dist');
    const body = await readFile(file);
    res.writeHead(200, { ...SECURITY, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    served404.push(req.url ?? '?');
    res.writeHead(404, { ...SECURITY, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('not found');
  }
});

// ---------- Chrome ----------
function chromePath() {
  if (process.env.CHROME) return process.env.CHROME;
  if (process.platform === 'win32') return 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  return 'google-chrome';
}
const PROFILE = process.env.E2E_PROFILE ?? join(tmpdir(), 'deadair-e2e-profile');
let chrome = null;
let page = null;

/** Kills Chrome and its child processes. On Windows `kill()` can leave the children, so taskkill /T goes first. */
function killChrome() {
  if (!chrome || chrome.exitCode !== null || chrome.signalCode !== null) return;
  if (process.platform === 'win32' && chrome.pid) {
    try { spawnSync('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore', timeout: 10_000 }); } catch { /* ignored */ }
  }
  try { chrome.kill(); } catch { /* already gone */ }
  chrome.stderr?.destroy();
}
let cleaned = false;
function cleanup() {
  if (cleaned) return;
  cleaned = true;
  try { page?.close(); } catch { /* already closed */ }
  killChrome();
  try { server.closeAllConnections(); server.close(() => {}); } catch { /* not listening */ }
}

const hardTimer = setTimeout(() => {
  check('hard deadline', false, `no result after ${HARD_MS / 1000} s; the run was on step "${stepName}"`);
  cleanup();
  summary();
  process.exit(1);
}, HARD_MS);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Calls `get` every `every` ms until it returns something other than null, undefined or false, or `ms` passes.
 *  Returns that value, or null at the deadline. */
async function until(get, ms, every = POLL_MS) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await get();
    if (v !== null && v !== undefined && v !== false) return v;
    if (Date.now() >= end) return null;
    await sleep(every);
  }
}

/** The DevTools port Chrome prints on stderr for --remote-debugging-port=0. */
function devtoolsPort(child, ms) {
  return new Promise((ok, no) => {
    let buf = '';
    const timer = setTimeout(() => no(new Error(`Chrome printed no DevTools address within ${ms / 1000} s`)), ms);
    child.stderr.on('data', (d) => {
      buf = (buf + d).slice(-8192);
      const m = /DevTools listening on ws:\/\/[^\s/]+:(\d+)\//.exec(buf);
      if (m) { clearTimeout(timer); ok(Number(m[1])); }
    });
    child.on('error', (e) => { clearTimeout(timer); no(new Error(`Chrome did not start (${chromePath()}): ${e.message}`)); });
    child.on('exit', (code) => { clearTimeout(timer); no(new Error(`Chrome exited with code ${code} before DevTools was ready`)); });
  });
}

async function pageTarget(port) {
  const end = Date.now() + STEP_MS;
  for (;;) {
    try {
      const list = await (await fetch(`http://${HOST}:${port}/json/list`)).json();
      const p = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (p) return p.webSocketDebuggerUrl;
    } catch { /* DevTools not ready yet */ }
    if (Date.now() >= end) throw new Error(`no page target on DevTools port ${port}`);
    await sleep(250);
  }
}

/** A minimal DevTools protocol client: send() with a timeout, and one listener list for events. */
function cdp(url) {
  const ws = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.addEventListener('message', (m) => {
    const d = JSON.parse(String(m.data));
    if (d.id !== undefined) {
      const p = pending.get(d.id);
      if (!p) return;
      pending.delete(d.id);
      clearTimeout(p.timer);
      if (d.error) p.reject(new Error(`${p.method}: ${d.error.message}`));
      else p.resolve(d.result);
      return;
    }
    for (const l of listeners) l(d);
  });
  ws.addEventListener('close', () => {
    for (const p of pending.values()) { clearTimeout(p.timer); p.reject(new Error(`${p.method}: DevTools connection closed`)); }
    pending.clear();
  });
  const opened = new Promise((ok, no) => {
    ws.addEventListener('open', () => ok(), { once: true });
    ws.addEventListener('error', () => no(new Error('DevTools WebSocket failed')), { once: true });
  });
  return {
    opened,
    on: (fn) => { listeners.push(fn); },
    send(method, params = {}) {
      return new Promise((ok, no) => {
        const i = ++id;
        const timer = setTimeout(() => { pending.delete(i); no(new Error(`${method}: no answer within ${CDP_MS / 1000} s`)); }, CDP_MS);
        pending.set(i, { resolve: ok, reject: no, timer, method });
        ws.send(JSON.stringify({ id: i, method, params }));
      });
    },
    close: () => ws.close(),
  };
}

const CSP_TEXT = /content security policy/i;

function record(d) {
  const p = d.params;
  switch (d.method) {
    case 'Network.requestWillBeSent': {
      const r = p.request;
      const entries = (r.postDataEntries ?? []).map((e) => (e.bytes ? Buffer.from(e.bytes, 'base64').toString('utf8') : ''));
      reqs.push({
        url: `${r.url}${r.urlFragment ?? ''}`,
        method: r.method,
        body: [r.postData ?? '', ...entries].join(''),
        headers: JSON.stringify(r.headers ?? {}),
        phase,
      });
      break;
    }
    case 'Network.requestWillBeSentExtraInfo':
      sentHeaders.push(JSON.stringify({ headers: p.headers ?? {}, cookies: p.associatedCookies ?? [] }));
      break;
    case 'Network.webSocketCreated':
      reqs.push({ url: p.url, method: 'WebSocket', body: '', headers: '', phase });
      break;
    case 'Network.webSocketFrameSent':
      wsFrames.push(String(p.response?.payloadData ?? ''));
      break;
    case 'Network.responseReceived':
      resps.push({ url: p.response.url, status: p.response.status, headers: p.response.headers ?? {} });
      break;
    case 'Runtime.exceptionThrown': {
      const text = `EXCEPTION ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`;
      errors.push(text);
      logs.push(`${text} ${JSON.stringify(p.exceptionDetails)}`);
      if (CSP_TEXT.test(text)) cspLogs.push(text);
      break;
    }
    case 'Runtime.consoleAPICalled': {
      const text = p.args.map((a) => a.value ?? a.description ?? '').join(' ');
      if (p.type === 'error' || p.type === 'assert') errors.push(`console.${p.type} ${text}`);
      else if (p.type === 'warning') warnings.push(`console.warning ${text}`);
      // The whole argument list, object previews included, so a logged object is searched too (R11.2).
      logs.push(`console.${p.type} ${text} ${JSON.stringify(p.args)}`);
      if (CSP_TEXT.test(text)) cspLogs.push(`console.${p.type} ${text}`);
      break;
    }
    case 'Log.entryAdded': {
      const e = p.entry;
      const line = `log(${e.source}) ${e.text}${e.url ? ` ${e.url}` : ''}`;
      if (e.level === 'error') errors.push(line);
      else if (e.level === 'warning') warnings.push(line);
      logs.push(line);
      if (CSP_TEXT.test(e.text)) cspLogs.push(line);
      break;
    }
    case 'Page.frameNavigated':
      pageUrls.add(`${p.frame.url}${p.frame.urlFragment ?? ''}`);
      break;
    case 'Page.navigatedWithinDocument':
      pageUrls.add(p.url);
      break;
    case 'Page.javascriptDialogOpening':
      // A dialog means markup ran as script (R12.6). Dismiss it so the page does not block.
      dialogs.push(`${p.type}: ${p.message}`);
      if (page) page.send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});
      break;
  }
}

// ---------- page instrumentation ----------
/** Runs in the page before its own scripts (Page.addScriptToEvaluateOnNewDocument; DevTools scripts are not subject to
 *  the page CSP). It only observes: every call goes through to the browser's own method.
 *  - __e2eCsp: one entry per securitypolicyviolation event of the document (R12.4).
 *  - __e2eAudio: buffer sources and media elements started, speechSynthesis.speak calls, and the narration clips that
 *    are playing now. A narration clip is a source whose buffer came from decodeAudioData, which only the narration
 *    source uses; cues and ambience are synthesized buffers. */
const INSTRUMENT = `(() => {
  const keep = (name, value) => Object.defineProperty(window, name, { value, configurable: true });
  const csp = [];
  keep('__e2eCsp', csp);
  document.addEventListener('securitypolicyviolation', (e) => {
    csp.push(e.effectiveDirective + ' blocked ' + e.blockedURI + ' at ' + e.sourceFile + ':' + e.lineNumber);
  }, true);
  const audio = { sources: 0, clips: 0, speaks: 0, active: [] };
  keep('__e2eAudio', audio);
  try {
    const decoded = new WeakSet();
    const decode = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = function (...args) {
      return decode.apply(this, args).then((b) => { try { decoded.add(b); } catch { /* not an object */ } return b; });
    };
    const start = AudioBufferSourceNode.prototype.start;
    let next = 0;
    AudioBufferSourceNode.prototype.start = function (...args) {
      try {
        audio.sources += 1;
        if (this.buffer && decoded.has(this.buffer)) {
          const id = ++next;
          audio.clips += 1;
          audio.active.push(id);
          this.addEventListener('ended', () => {
            const i = audio.active.indexOf(id);
            if (i >= 0) audio.active.splice(i, 1);
          }, { once: true });
        }
      } catch { /* bookkeeping only */ }
      return start.apply(this, args);
    };
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (...args) { audio.sources += 1; return play.apply(this, args); };
    if (typeof SpeechSynthesis === 'function') {
      const speak = SpeechSynthesis.prototype.speak;
      SpeechSynthesis.prototype.speak = function (...args) { audio.speaks += 1; return speak.apply(this, args); };
    }
    keep('__e2eReady', true);
  } catch (e) {
    keep('__e2eReady', String(e));
  }
})();`;

/** Runs before the page's own scripts, like INSTRUMENT. __e2eStatus gets the text of #status (the Live_Region) after
 *  every change in it, for the whole run, the U+00A0 re-announce toggles included (R8.6, R8.12). The observer watches
 *  the document from before #status is parsed and keeps only changes inside #status. It reads the text when its
 *  callback runs, after the synchronous code that made the change, so a text that the same code replaced at once
 *  leaves no entry: a screen reader does not get to read it either. */
const WATCH_STATUS = `(() => {
  const history = [];
  Object.defineProperty(window, '__e2eStatus', { value: history, configurable: true });
  new MutationObserver((records) => {
    const st = document.getElementById('status');
    if (st && records.some((r) => st.contains(r.target))) history.push(st.textContent ?? '');
  }).observe(document, { childList: true, characterData: true, subtree: true });
})();`;

/** Runs before the page's own scripts, like INSTRUMENT. __e2eBody gets one entry per change of body[data-phase],
 *  [data-intensity], [data-station], .dial[data-station] or body.listening, read when the observer's callback runs, with
 *  the Reduced_Motion state at that moment (dead-air-story-engine R22). Equal consecutive entries are kept once. */
const WATCH_BODY = `(() => {
  const log = [];
  Object.defineProperty(window, '__e2eBody', { value: log, configurable: true });
  const read = () => {
    const b = document.body;
    if (!b) return null;
    const dial = document.querySelector('fieldset.dial');
    return {
      t: Math.round(performance.now()),
      phase: b.getAttribute('data-phase'),
      intensity: b.getAttribute('data-intensity'),
      station: b.getAttribute('data-station'),
      dial: dial ? dial.getAttribute('data-station') : null,
      listening: b.classList.contains('listening'),
      reduce: matchMedia('(prefers-reduced-motion: reduce)').matches,
    };
  };
  const keys = ['phase', 'intensity', 'station', 'dial', 'listening', 'reduce'];
  new MutationObserver(() => {
    const now = read();
    const last = log[log.length - 1];
    if (now && !(last && keys.every((k) => last[k] === now[k]))) log.push(now);
  }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-phase', 'data-intensity', 'data-station', 'class'] });
})();`;

/** The body attributes now (dead-air-story-engine R22). */
const BODY_NOW = `(() => ({
  phase: document.body.getAttribute('data-phase'),
  intensity: document.body.getAttribute('data-intensity'),
  station: document.body.getAttribute('data-station'),
  dial: document.querySelector('fieldset.dial')?.getAttribute('data-station') ?? null,
  credits: document.getElementById('credits')?.hidden === false,
}))()`;

/** Records every element added under #app, except the ones main.ts adds by design: the #options buttons (Option_List
 *  and end screen), the list items of #controls-list and #credits-voices, and SVG elements added inside one of the
 *  page's own svg elements, such as the FM_Scale ticks (R12.6). An element in the HTML namespace added inside one of
 *  those svg elements is still recorded.
 *  __e2eOwn: the page's own img and svg elements, read once here, after boot and before any Game_Text reaches the page:
 *  the markup of index.html and what main.ts builds at boot. FINAL leaves exactly these nodes out of its element
 *  check, so any img or svg created later, by Game_Text or a broken copy of main.ts, is still reported. */
const WATCH_APP = `(() => {
  const added = [];
  Object.defineProperty(window, '__e2eAdded', { value: added, configurable: true });
  const own = new Set(document.querySelectorAll('img, svg'));
  Object.defineProperty(window, '__e2eOwn', { value: own, configurable: true });
  const SVG = 'http://www.w3.org/2000/svg';
  const ownSvg = [...own].filter((n) => n.namespaceURI === SVG && n.localName === 'svg');
  const inOwnSvg = (el, parent) => el.namespaceURI === SVG && ownSvg.some((s) => s === parent || s.contains(parent));
  const where = (n) => (n.id ? '#' + n.id : n.nodeName.toLowerCase());
  const exitCell = (p) => !!p && p.nodeName === 'DIV' && p.classList.contains('exit-cell') && p.closest('#exits') !== null;
  const exitButton = (p) => !!p && p.nodeName === 'BUTTON' && exitCell(p.parentElement);
  const exitPart = (el) => el.nodeName === 'SPAN' && ['exit-label', 'lock-mark', 'lock-word', 'vh'].some((c) => el.classList.contains(c));
  const exitSpan = (el, parent) => exitPart(el) && exitButton(parent);
  const allowed = (el, parent) =>
    (el.nodeName === 'BUTTON' && parent.id === 'options') ||
    (el.nodeName === 'BUTTON' && exitCell(parent)) ||
    exitSpan(el, parent) ||
    (el.nodeName === 'LI' && (parent.id === 'controls-list' || parent.id === 'credits-voices')) ||
    inOwnSvg(el, parent);
  new MutationObserver((records) => {
    for (const r of records) {
      for (const node of r.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (!allowed(node, r.target)) added.push(node.nodeName.toLowerCase() + ' in ' + where(r.target));
        const svgPart = inOwnSvg(node, r.target);
        const exitBtn = node.nodeName === 'BUTTON' && exitCell(r.target);
        for (const d of node.querySelectorAll('*')) {
          if (!(svgPart && d.namespaceURI === SVG) && !(exitBtn && d.parentElement === node && exitPart(d))) added.push(d.nodeName.toLowerCase() + ' inside ' + node.nodeName.toLowerCase() + ' in ' + where(r.target));
        }
      }
    }
  }).observe(document.getElementById('app'), { childList: true, subtree: true });
  return true;
})()`;

/** A stand-in for the browser's speech service for one push-to-talk session: headless Chrome recognizes nothing. Its
 *  start() answers with one result that holds `transcript` and then ends, as a real SpeechRecognition does. */
const fakeRecognition = (transcript) => `(() => {
  const transcript = ${JSON.stringify(transcript)};
  class E2eRecognition {
    constructor() {
      this.lang = ''; this.continuous = false; this.interimResults = false; this.maxAlternatives = 1;
      this.onresult = null; this.onerror = null; this.onend = null; this.done = false;
    }
    start() {
      setTimeout(() => {
        if (this.done) return;
        if (this.onresult) this.onresult({ results: [[{ transcript }]] });
        this.end();
      }, 50);
    }
    end() { if (this.done) return; this.done = true; if (this.onend) this.onend(); }
    stop() { this.end(); }
    abort() { this.end(); }
  }
  Object.defineProperty(window, '__e2eRealRecognition', { value: Object.getOwnPropertyDescriptor(window, 'SpeechRecognition') ?? null, configurable: true });
  Object.defineProperty(window, 'SpeechRecognition', { value: E2eRecognition, configurable: true, writable: true });
  return true;
})()`;
const RESTORE_RECOGNITION = `(() => {
  const real = window.__e2eRealRecognition;
  if (real) Object.defineProperty(window, 'SpeechRecognition', real);
  else delete window.SpeechRecognition;
  return true;
})()`;

/** Every rendered element and its ::before and ::after (when they have content): the computed animation must be none
 *  or 0 s long and the computed transition 0 s (R7.1). `running` lists document.getAnimations(), which also holds
 *  script-driven Web Animations. */
const MOTION = `(() => {
  const zero = (list) => list.split(',').every((t) => parseFloat(t) === 0);
  const none = (list) => list.split(',').every((t) => t.trim() === 'none');
  const label = (el) => (el.id ? '#' + el.id : el.nodeName.toLowerCase() + (el.classList && el.classList.length ? '.' + [...el.classList].join('.') : ''));
  const bad = [];
  let n = 0;
  for (const el of document.querySelectorAll('*')) {
    const shown = typeof el.checkVisibility === 'function'
      ? el.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true })
      : el.getClientRects().length > 0;
    if (!shown) continue;
    for (const pseudo of [null, '::before', '::after']) {
      const cs = getComputedStyle(el, pseudo);
      if (pseudo && (cs.content === 'none' || cs.content === 'normal')) continue;
      n += 1;
      if (!(none(cs.animationName) || zero(cs.animationDuration)) || !zero(cs.transitionDuration)) {
        bad.push(label(el) + (pseudo ?? '') + ' animation ' + cs.animationName + ' ' + cs.animationDuration + ', transition ' + cs.transitionDuration);
      }
    }
  }
  const running = document.getAnimations().map((a) =>
    (a.animationName || a.transitionProperty || a.constructor.name) + ' on ' + (a.effect && a.effect.target ? label(a.effect.target) : '?'));
  return { n, bad, running, reduce: matchMedia('(prefers-reduced-motion: reduce)').matches };
})()`;

/** What a Reduced_Motion change must keep (R7.3), plus the media query and the tube glow's computed animation. */
const MOTION_STATE = `(() => {
  const dial = document.querySelector('fieldset.dial');
  const glow = document.querySelector('#surface .glow');
  const el = document.activeElement;
  return {
    station: dial ? (dial.dataset.station ?? null) : null,
    checked: document.querySelector('fieldset.dial input[name="station"]:checked')?.value ?? null,
    knob: document.getElementById('intensity')?.value ?? null,
    lang: document.documentElement.lang,
    focus: el ? (el.id || el.nodeName.toLowerCase()) : null,
    reduce: matchMedia('(prefers-reduced-motion: reduce)').matches,
    glow: glow ? getComputedStyle(glow).animationName : null,
  };
})()`;

/** The Intensity_Knob's level and the focused element, for the knob's arrow keys (R4.7, R8.5). */
const KNOB = `(() => {
  const el = document.activeElement;
  return { level: document.getElementById('intensity')?.value ?? null, focus: el ? (el.id || el.nodeName.toLowerCase()) : null };
})()`;

/** Live regions in the live DOM (R8.2): explicit aria-live, assertive or alert, and roles that are live regions. */
const LIVE = `(() => {
  const id = (e) => (e.id ? '#' + e.id : e.nodeName.toLowerCase());
  return {
    radio: document.getElementById('radio')?.hidden === false,
    live: [...document.querySelectorAll('[aria-live]')].map((e) => id(e) + '=' + e.getAttribute('aria-live')),
    loud: [...document.querySelectorAll('[aria-live="assertive" i], [role~="alert" i]')].map(id),
    implicit: [...document.querySelectorAll('[role~="status" i], [role~="log" i], [role~="marquee" i], [role~="timer" i], output')].map(id),
  };
})()`;

/** The page state the end checks need, read once after the run. `tags` leaves out the page's own img and svg nodes
 *  that WATCH_APP kept in __e2eOwn; without that set every img and svg counts. */
const FINAL = `(() => {
  const label = (el) => (el.id ? '#' + el.id : el.nodeName.toLowerCase());
  const handlers = [];
  for (const el of document.querySelectorAll('*')) {
    for (const a of el.attributes) if (/^on/i.test(a.name)) handlers.push(label(el) + '[' + a.name + ']');
  }
  const own = window.__e2eOwn ?? new Set();
  return {
    ready: window.__e2eReady ?? null,
    csp: window.__e2eCsp ? window.__e2eCsp.slice() : null,
    added: window.__e2eAdded ? window.__e2eAdded.slice() : null,
    own: window.__e2eOwn ? [...own].map(label) : null,
    tags: [...document.querySelectorAll('img, b, iframe, object, embed, svg, style, script:not([src])')].filter((el) => !own.has(el)).map(label),
    body: window.__e2eBody ? window.__e2eBody.slice() : null,
    handlers,
    title: document.title,
    href: location.href,
  };
})()`;

// ---------- page helpers ----------
async function ev(expression) {
  const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`page script failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
  return r.result?.value;
}

/** What the page shows now: the caption and every caption written since the observer was installed, the Dial's
 *  Station and checked radio, the buttons of #options while it is shown, the node of the Station's save, whether the
 *  radio is shown, the narration clips playing, the document title and the page URL. */
const PROBE = `(() => {
  const opts = document.getElementById('options');
  const dial = document.querySelector('fieldset.dial');
  const station = dial ? (dial.dataset.station ?? null) : null;
  let node = null;
  try { node = station ? (JSON.parse(localStorage.getItem('deadair.save.' + station) ?? 'null')?.state?.nodeId ?? null) : null; } catch { node = null; }
  return {
    caption: document.getElementById('caption')?.textContent ?? '',
    captions: window.__e2eCaptions ?? [],
    station,
    checked: document.querySelector('fieldset.dial input[name="station"]:checked')?.value ?? null,
    options: opts && !opts.hidden ? [...opts.querySelectorAll('button')].map((b) => b.textContent ?? '') : [],
    node,
    radio: document.getElementById('radio')?.hidden === false,
    active: window.__e2eAudio ? window.__e2eAudio.active.slice() : [],
    title: document.title,
    href: location.href,
  };
})()`;
async function probe() {
  const p = await ev(PROBE);
  titles.add(p.title);
  pageUrls.add(p.href);
  return p;
}
const describe = (p) => `station=${p.station} checked=${p.checked} node=${p.node} options=${JSON.stringify(p.options)} caption="${p.caption.slice(0, 80)}"`;
/** The end screen of R2.11 in #options: "Tune to <next Station>" and "Play again". */
const ended = (p) => p.options.length === 2 && p.options[0].startsWith(EN.nextStation) && p.options[1] === EN.again;
/** The numbered Option_List of R8.4 in #options ("1. ...", "2. ..."), not the end screen. */
const numbered = (options) => options.length > 0 && options.every((t, i) => t.startsWith(`${i + 1}. `));
const captionsSince = (p, mark) => p.captions.slice(mark);

/** Polls the page every POLL_MS until `test` holds, or fails the step at its deadline. */
async function waitFor(name, test, ms = STEP_MS) {
  stepName = name;
  const end = Date.now() + ms;
  for (;;) {
    const p = await probe();
    if (test(p)) return check(name, true);
    if (Date.now() >= end) return check(name, false, `not reached within ${ms / 1000} s; ${describe(p)}`);
    await sleep(POLL_MS);
  }
}

/** One key press: a keyDown, then a keyUp. With `text`, the keyDown also carries the character the key types, as a real
 *  key press does: Chrome activates a focused button on Enter only then. */
async function key(k, vk, text) {
  const base = { key: k, code: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  const typed = text === undefined ? {} : { text, unmodifiedText: text };
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...typed });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}

/** Types into the Say_Form and submits it, as a player without a microphone does. */
async function say(text) {
  stepName = `say "${text}"`;
  await ev(`(() => { const i = document.getElementById('say-input'); i.value = ${JSON.stringify(text)}; document.getElementById('say-form').requestSubmit(); })()`);
}

/** Types `text` into a field as a player does (Input.insertText into the focused field) and returns the field value. */
async function typeInto(id, text) {
  stepName = `type into #${id}`;
  await ev(`document.getElementById(${JSON.stringify(id)}).focus()`);
  await page.send('Input.insertText', { text });
  return ev(`document.getElementById(${JSON.stringify(id)}).value`);
}

/** Clicks a Station's Dial radio, which checks it and fires a bubbling `change`. Returns, read just before the click:
 *  the caption count, the narration clips playing and the #options buttons; then whether the radio is checked. */
async function selectStation(id) {
  stepName = `select the ${id} radio`;
  return ev(`(() => {
    const opts = document.getElementById('options');
    const at = {
      captions: (window.__e2eCaptions ?? []).length,
      active: window.__e2eAudio ? window.__e2eAudio.active.slice() : [],
      options: opts && !opts.hidden ? [...opts.querySelectorAll('button')].map((b) => b.textContent ?? '') : [],
      checked: null,
    };
    const r = document.querySelector('fieldset.dial input[type="radio"][name="station"]#dial-${id}');
    if (r) { r.click(); at.checked = r.checked; }
    return at;
  })()`);
}

/** Selects a Station the way a player does: a click on its Dial radio. Returns the caption count before the click,
 *  so later checks look only at captions written after it. */
async function tuneTo(id) {
  phase = id;
  const at = await selectStation(id);
  check(`Dial: a click on #dial-${id} checks that radio`, at.checked === true, at.checked === null ? `#dial-${id} not found` : '');
  return at.captions;
}

/** Selects the next Station from the end screen as a keyboard player does: focus on the first #options button,
 *  "Tune to <Station>", then Enter as real key events (R2.11). For playStation it returns `mark`, the caption count
 *  from before the press, and `started`, the check to run once the Station's first scene plays (R2.9, R2.11). When
 *  the button is missing or does not take focus, that check fails at once and no key is pressed; a wrong button text
 *  fails it after the press. */
async function pressTuneButton(world, label) {
  const name = `End screen: Enter on the "${EN.nextStation}" button starts the ${label}, #status gets the Station text once, focus is on #surface (R2.9, R2.11)`;
  const station = dialLabel(world);
  const want = `${EN.nextStation} ${station}`;
  stepName = `${label}: focus the end screen's "${EN.nextStation}" button`;
  const at = await ev(`(() => {
    const opts = document.getElementById('options');
    const b = opts && !opts.hidden ? opts.querySelector('button') : null;
    if (b) b.focus();
    return {
      text: b ? (b.textContent ?? '') : null,
      focused: b !== null && document.activeElement === b,
      status: window.__e2eStatus ? window.__e2eStatus.length : null,
      captions: (window.__e2eCaptions ?? []).length,
    };
  })()`);
  phase = world.id;
  const button = `button ${at.text === null ? 'missing from #options' : JSON.stringify(at.text)} (want ${JSON.stringify(want)}), `
    + `focused before the key press: ${at.focused ? 'yes' : 'no'}`;
  if (!at.focused) {
    check(name, false, `${button}; no key pressed`);
    return { mark: at.captions, started: null };
  }
  stepName = `${label}: Enter on the "${EN.nextStation}" button`;
  await key('Enter', 13, '\r');
  const started = async (on) => {
    stepName = name;
    const after = await ev(`(() => {
      const el = document.activeElement;
      return {
        status: window.__e2eStatus ? window.__e2eStatus.slice(${Number(at.status)}) : null,
        focus: el ? (el.id || el.nodeName.toLowerCase()) : null,
      };
    })()`);
    // A first scene can name the frequency too (the Maze's does), so only an entry with the whole label counts.
    const named = (after.status ?? []).filter((t) => t.includes(station));
    const entries = at.status === null || after.status === null ? 'the #status recorder is missing'
      : `${after.status.map(statusEntry).join(', ') || 'no change'} (${named.length} with "${station}")`;
    check(name, on && at.text === want && at.status !== null && after.status !== null && named.length === 1
      && named[0].includes(EN.tuning) && after.focus === 'surface',
      `${button}; #status since the press: ${entries}; active element: ${after.focus ?? 'none'}`);
  };
  return { mark: at.captions, started };
}

/** Waits until the Notice_Screen has rendered its texts. Navigation can destroy the context between polls. */
async function waitBoot() {
  stepName = 'load the Notice_Screen';
  const end = Date.now() + STEP_MS;
  let last;
  for (;;) {
    try {
      const v = await ev(`document.readyState === 'complete' && (document.getElementById('start-binaural')?.textContent ?? '') !== '' ? localStorage.length : -1`);
      if (typeof v === 'number' && v >= 0) return check('Page: the Notice_Screen loads from dist/ with empty storage', v === 0, `localStorage keys: ${v}`);
      last = 'page not ready';
    } catch (e) {
      last = e.message;
    }
    if (Date.now() >= end) return check('Page: the Notice_Screen loads from dist/', false, `not loaded within ${STEP_MS / 1000} s (${last})`);
    await sleep(POLL_MS);
  }
}

const originOf = (u) => { try { return new URL(u).origin; } catch { return 'invalid'; } };
const pathOf = (u) => { try { return new URL(u).pathname; } catch { return ''; } };
const headerOf = (headers, name) => Object.entries(headers).find(([k]) => k.toLowerCase() === name)?.[1];
const parseJson = (text) => { try { return JSON.parse(text); } catch { return null; } };

// ---------- browser checks (task 16.4) ----------
/** R7.1: no animation and no transition on any rendered element while Reduced_Motion is on. */
async function motionCheck(name) {
  stepName = name;
  const r = await ev(MOTION);
  return check(name, r.reduce === true && r.n > 0 && r.bad.length === 0 && r.running.length === 0,
    `${r.n} rendered elements and pseudo-elements, prefers-reduced-motion: reduce ${r.reduce ? 'on' : 'OFF'}; moving: ${[...r.bad, ...r.running].slice(0, 5).join('; ') || 'none'}`);
}

/** R7.3: Reduced_Motion off and on again during play. Each change shows within 1 s (the tube glow's computed
 *  animation follows the media query), and the Station, the Intensity, the locale and the focused element stay. */
async function motionSwitch() {
  const name = 'Reduced motion: switching it off and on during play keeps the Station, Intensity, locale and focus';
  stepName = name;
  const kept = ['station', 'checked', 'knob', 'lang', 'focus'];
  const before = await ev(MOTION_STATE);
  let ok = before.reduce === true && before.glow === 'none';
  const steps = [];
  for (const value of ['no-preference', 'reduce']) {
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
    const t0 = Date.now();
    const on = value === 'reduce';
    const applied = await until(async () => {
      const v = await ev(MOTION_STATE);
      return v.reduce === on && (on ? v.glow === 'none' : v.glow !== null && v.glow !== 'none');
    }, MOTION_MS, 25);
    const ms = Date.now() - t0;
    await sleep(300); // main.ts's media-query listener runs in the next rendering steps
    const after = await ev(MOTION_STATE);
    const changed = kept.filter((k) => after[k] !== before[k]);
    ok = ok && applied === true && changed.length === 0;
    steps.push(`${value} ${applied ? `applied in ${ms} ms` : `not applied within ${MOTION_MS} ms`} (glow animation ${after.glow}), `
      + (changed.length ? `changed: ${changed.map((k) => `${k} ${before[k]} -> ${after[k]}`).join(', ')}` : 'nothing else changed'));
  }
  return check(name, ok, `${kept.map((k) => `${k}=${before[k]}`).join(' ')}; ${steps.join('; ')}`);
}

/** R8.2 in the live DOM once the radio is shown. */
async function liveCheck(name) {
  stepName = name;
  const r = (await until(async () => { const v = await ev(LIVE); return v.radio ? v : null; }, STEP_MS)) ?? (await ev(LIVE));
  return check(name, r.radio && r.live.length === 1 && r.live[0] === '#status=polite' && r.loud.length === 0 && r.implicit.length === 0,
    `radio shown: ${r.radio}; aria-live: ${r.live.join(', ') || 'none'}; assertive or alert: ${r.loud.join(', ') || 'none'}; implicit live roles: ${r.implicit.join(', ') || 'none'}`);
}

/** An entry of the #status history for a check detail: U+00A0 shown as [nbsp], a long text cut in the middle so that
 *  its start and its end (where a re-announce toggle goes) both show. */
const statusEntry = (t) => {
  const s = t.replace(/\u00A0/g, '[nbsp]');
  return JSON.stringify(s.length > 120 ? `${s.slice(0, 70)} ... ${s.slice(-40)}` : s);
};

/** R8.3, R8.6: each text of `want` is in the #status history from entry `from` on, in the order given. A text may
 *  share an entry with the next one, since main.ts writes all the texts of one step at once. */
async function statusOrderCheck(name, from, want) {
  stepName = name;
  const history = await ev(`window.__e2eStatus ? window.__e2eStatus.slice(${Number(from)}) : null`);
  const all = (history ?? []).join('\n');
  let ok = history !== null;
  let at = 0;
  for (const t of want) {
    const i = ok ? all.indexOf(t, at) : -1;
    ok = i >= 0;
    if (ok) at = i + t.length;
  }
  return check(name, ok, history === null ? 'the #status recorder is missing'
    : `looked for ${want.map((t) => JSON.stringify(t)).join(' then ')}; #status since then: ${history.map(statusEntry).join(', ') || 'no change'}`);
}

/** R10.1: on the Notice_Screen, before a start button, no audio file is requested, nothing plays, no save is written
 *  (every step writes one) and the caption stays empty. */
async function nothingBeforeStart() {
  const name = 'Notice_Screen: nothing plays and no Intent is sent before a start button';
  stepName = name;
  await sleep(NOTICE_WAIT_MS);
  const r = await ev(`(() => {
    const a = window.__e2eAudio;
    return {
      ready: window.__e2eReady ?? null,
      notice: document.getElementById('notice')?.hidden === false,
      caption: document.getElementById('caption')?.textContent ?? '',
      keys: Object.keys(localStorage),
      sources: a ? a.sources : null,
      speaks: a ? a.speaks : null,
    };
  })()`);
  const audio = reqs.filter((q) => AUDIO_FILE.test(pathOf(q.url)));
  const saved = r.keys.filter((k) => k.startsWith('deadair.'));
  return check(name, r.ready === true && r.notice && r.caption === '' && saved.length === 0 && r.sources === 0 && r.speaks === 0 && audio.length === 0,
    `after ${NOTICE_WAIT_MS} ms on the Notice_Screen: ${reqs.length} requests, audio files ${audio.length ? audio.slice(0, 3).map((q) => q.url).join(', ') : 'none'}; `
    + `audio sources started ${r.sources}, speech ${r.speaks}; storage keys ${saved.join(', ') || 'none'}; caption "${r.caption}"; instrumentation ${r.ready === true ? 'on' : r.ready}`);
}

// ---------- body attributes (dead-air-story-engine R22) ----------
const PHASES = ['notice', 'loading', 'speaking', 'waiting', 'listening', 'ending', 'credits'];
const STATIONS = ['tower', 'maze', 'booth'];
/** Consecutive equal values kept once. */
const runs = (values) => values.filter((v, i) => i === 0 || v !== values[i - 1]);

/** R22.2, R22.11: the attributes main.ts writes at boot, on the Notice_Screen. */
async function bootAttributesCheck() {
  const name = 'Phase: on the Notice_Screen body has data-phase=notice, data-intensity=1, data-station=tower like .dial (R22.2, R22.11)';
  stepName = name;
  const b = await ev(BODY_NOW);
  return check(name, b.phase === 'notice' && b.intensity === '1' && b.station === 'tower' && b.dial === 'tower', JSON.stringify(b));
}

/** Polls body[data-phase] until it is `want`. */
async function phaseWait(name, want, ms = STEP_MS) {
  stepName = name;
  let last = null;
  const ok = await until(async () => { last = await ev(BODY_NOW); return last.phase === want; }, ms);
  return check(name, ok === true, `data-phase=${last?.phase ?? 'unread'}`);
}

/** R22.8, R22.9: on the Tower end screen the Credits_Screen shows credits while open and gives back ending; the
 *  Station and the Intensity stay. */
async function creditsPhaseCheck() {
  const name = 'Phase: the Credits_Screen on the Tower end screen gives credits, then ending again; Station and Intensity stay (R22.8, R22.9)';
  stepName = name;
  await until(async () => (await ev(BODY_NOW)).phase === 'ending', STEP_MS);
  const before = await ev(BODY_NOW);
  const opened = await ev(`(() => { document.getElementById('btn-credits-radio').click(); return document.body.getAttribute('data-phase'); })()`);
  await sleep(300);
  const during = await ev(BODY_NOW);
  const closed = await ev(`(() => { document.getElementById('credits-close').click(); return document.body.getAttribute('data-phase'); })()`);
  await sleep(300);
  const after = await ev(BODY_NOW);
  return check(name, before.phase === 'ending' && opened === 'credits' && during.credits && during.phase === 'credits'
    && closed === 'ending' && !after.credits && after.phase === 'ending' && after.station === before.station && after.intensity === before.intensity,
  `before ${JSON.stringify(before)}; at the open click ${opened}; open ${JSON.stringify(during)}; at the close click ${closed}; after ${JSON.stringify(after)}`);
}

/** The checks on the whole record of body attribute changes (R22.1, R22.2 to R22.11, R22.13). */
function phaseChecks(final) {
  stepName = 'body attribute checks';
  const log = final?.body ?? null;
  if (log === null || log.length === 0) {
    check('Phase: body attribute changes were recorded', false, log === null ? 'the recorder is missing' : 'no change recorded');
    return;
  }
  const show = (r) => `${r.t} ms ${r.phase}/${r.intensity}/${r.station}/dial=${r.dial}${r.listening ? '/listening-class' : ''}${r.reduce ? '' : '/motion'}`;
  const bad = log.filter((r) => !PHASES.includes(r.phase) || !['1', '2', '3'].includes(r.intensity) || !STATIONS.includes(r.station) || r.station !== r.dial);
  check('Phase: in every recorded change data-phase is one of the seven values, data-intensity 1 to 3, data-station a Station equal to .dial[data-station] (R22.1, R22.11)',
    bad.length === 0, `${log.length} changes; wrong: ${bad.slice(0, 5).map(show).join(', ') || 'none'}`);

  const phases = runs(log.map((r) => r.phase));
  check('Phase: the run starts notice, loading, speaking (R22.2 to R22.4)',
    phases[0] === 'notice' && phases[1] === 'loading' && phases[2] === 'speaking', phases.slice(0, 8).join(' > '));

  const listenBad = log.filter((r) => (r.phase === 'listening') !== r.listening && !(r.phase === 'credits' && r.listening));
  const listened = log.filter((r) => r.phase === 'listening').length;
  check('Phase: data-phase is listening exactly while body.listening is set (R22.7)', listened > 0 && listenBad.length === 0,
    `${listened} listening changes; mismatches: ${listenBad.slice(0, 5).map(show).join(', ') || 'none'}`);

  const endings = phases.filter((p, i) => p === 'ending' && phases[i - 1] !== 'credits').length;
  check('Phase: data-phase becomes ending once at the end of each Station (R22.8)', endings === 3, `${endings} endings in: ${phases.join(' > ')}`);

  const stations = runs(log.map((r) => r.station));
  const levels = runs(log.map((r) => r.intensity));
  check('Phase: data-station follows the Dial (tower, maze, booth, maze, booth) and data-intensity the knob (1, 2, 3, 2, 1) (R22.11)',
    stations.join() === 'tower,maze,booth,maze,booth' && levels.join() === '1,2,3,2,1', `stations ${stations.join(', ')}; intensity ${levels.join(', ')}`);

  const reduced = new Set(log.filter((r) => r.reduce).map((r) => r.phase));
  const missing = PHASES.filter((p) => !reduced.has(p));
  check('Phase: with Reduced_Motion on, data-phase took all seven values (R22.13)', missing.length === 0,
    `seen with reduce: ${[...reduced].join(', ')}; missing: ${missing.join(', ') || 'none'}; changes with motion on: ${log.filter((r) => !r.reduce).length}`);
}

// ---------- the run ----------
async function setup() {
  stepName = `start the test server on ${ORIGIN}`;
  await new Promise((ok, no) => {
    server.on('error', (e) => no(new Error(`test server: ${e.message}`)));
    server.listen(PORT, HOST, () => ok());
  });
  stepName = 'start Chrome';
  console.log(`Chrome: ${chromePath()}\nProfile: ${PROFILE}\nServing: ${ROOT} on ${ORIGIN} with ${Object.keys(SECURITY).join(', ')}`);
  chrome = spawn(chromePath(), [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${PROFILE}`, '--autoplay-policy=no-user-gesture-required',
    '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  const port = await devtoolsPort(chrome, STEP_MS);
  stepName = 'connect to the page';
  page = cdp(await pageTarget(port));
  await page.opened;
  page.on(record);
  for (const domain of ['Network', 'Runtime', 'Log', 'Page']) await page.send(`${domain}.enable`);
  // A fresh game every run: a save or Profile left by an earlier run in the same profile folder would change the path.
  await page.send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'local_storage' });
  // Before the page loads: Reduced_Motion on from the first paint (R7.1), and the observers of INSTRUMENT and
  // WATCH_STATUS.
  stepName = 'emulate Reduced_Motion and instrument the page';
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: INSTRUMENT });
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: WATCH_STATUS });
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: WATCH_BODY });
}

async function playTower() {
  stepName = 'open the page';
  await page.send('Page.navigate', { url: `${ORIGIN}${BASE}` });
  if (!(await waitBoot())) throw new Error('the page did not load');
  await bootAttributesCheck();
  await motionCheck('Reduced motion: the Notice_Screen runs no animation or transition (emulated before it loaded)');
  stepName = 'watch #app for new elements';
  await ev(WATCH_APP);
  stepName = 'fill the Notice_Screen';
  await ev(`document.getElementById('lang-en').click()`);
  // R12.6: markup typed into the Profile fields stays literal there. The markers then replace it, because sanitizeName
  // strips markup characters before the Profile is stored, so markup cannot reach the bulletin caption by design.
  fields.name = await typeInto('p-name', MARKUP_NAME);
  fields.city = await typeInto('p-city', MARKUP_CITY);
  stepName = 'fill the Notice_Screen';
  await ev(`(() => { document.getElementById('p-name').value = ${JSON.stringify(NAME)}; document.getElementById('p-city').value = ${JSON.stringify(CITY)}; })()`);
  // Every caption the page writes, so a short-lived caption (the bulletin name line) is not missed between polls.
  await ev(`(() => {
    const c = document.getElementById('caption');
    window.__e2eCaptions = [];
    new MutationObserver(() => window.__e2eCaptions.push(c.textContent ?? '')).observe(c, { childList: true, characterData: true, subtree: true });
  })()`);
  await nothingBeforeStart();
  phase = 'tower';
  await ev(`document.getElementById('start-binaural').click()`);
  await liveCheck('Live_Region: one aria-live element (#status, polite) and no assertive or alert after the start button');
  const nameLine = `${NAME}, ${EN.from} ${CITY}`;
  seen.bulletin = await waitFor(`Tower: the bulletin caption has "${nameLine}"`, (p) => p.captions.some((c) => c.includes(nameLine)), BULLETIN_MS);

  // Keyboard play on the Game_Surface: ArrowUp walks forward, down the stairs to the lobby.
  await ev(`document.getElementById('surface').focus()`);
  await motionSwitch();
  for (const node of ['f5_landing', 'f4_landing', 'f3_landing', 'f2_landing', 'f1_lobby']) {
    stepName = `Tower: ArrowUp to ${node}`;
    await key('ArrowUp', 38);
    await waitFor(`Tower: ArrowUp walks to ${node}`, (p) => p.station === 'tower' && p.node === node);
  }
  const lock = TOWER.nodes.f1_lobby.lock;
  let mark = (await probe()).captions.length;
  stepName = 'Tower: ArrowUp at the locked front door';
  await key('ArrowUp', 38);
  await waitFor('Tower: the locked front door asks for the code', (p) => captionsSince(p, mark).includes(lock.prompt.en.transcript));
  mark = (await probe()).captions.length;
  await say('one two');
  await waitFor('Tower: a wrong code keeps the door shut', (p) => p.node === 'f1_lobby' && !ended(p) && captionsSince(p, mark).includes(lock.wrong.en.transcript));
  await phaseWait('Phase: data-phase is waiting once the wrong-code line ends (R22.4, R22.6)', 'waiting');
  stepName = 'Tower: read the #status history';
  const statusMark = await ev('window.__e2eStatus ? window.__e2eStatus.length : 0');
  await say('seven three');
  await waitFor(`Tower: the run ends (end screen with "${EN.again}")`, (p) => p.station === 'tower' && ended(p));
  // The right code gives the lock's solved line and the escape ending's narration in one step (R8.3, R8.6).
  const escapeStart = narrationText(TOWER, 'end_escape').split(' ').slice(0, 4).join(' ');
  await statusOrderCheck("Live_Region: the lock's solved line and the ending text both reach #status (R8.6)", statusMark,
    [lock.solved.en.transcript, escapeStart]);
  await motionCheck('Reduced motion: the radio and its end screen run no animation or transition');
  await creditsPhaseCheck();
}

/** Plays one Station from its first scene to an ending. `tune(world, label)` selects the Station and returns `mark`,
 *  the caption count from before the selection, so the first-scene check looks only at captions written after it,
 *  and `started`, a check to run with that check's result, or null. The default is a click on the Dial radio. */
async function playStation(world, label, path, last, tune = async () => ({ mark: await tuneTo(world.id), started: null })) {
  const { mark, started } = await tune(world, label);
  const on = await waitFor(`${label}: the Dial is on the ${label} and its first scene plays`, (p) =>
    p.station === world.id && p.checked === world.id && captionsSince(p, mark).includes(narrationText(world, world.startNodeId)));
  if (started) await started(on);
  for (const [text, node] of path) {
    await say(text);
    await waitFor(`${label}: "${text}" leads to ${node}`, (p) => p.station === world.id && p.node === node);
  }
  await say(last);
  await waitFor(`${label}: "${last}" ends the run (end screen with "${EN.again}")`, (p) => p.station === world.id && ended(p));
}

/** After the three Stations: the Dial while a clip plays and while the Option_List is shown (R2.12, R2.6), markup
 *  Game_Text through the recognized transcript and the Say_Form (R12.6), and the Intensity_Knob's arrow keys with
 *  focus kept on the knob (R4.7, R8.5). */
async function finalPhase() {
  phase = 'final';
  // The Booth end screen plays the solved line (6 s) and the dawn ending (19 s): tune while one of them plays.
  stepName = 'Final: wait for a narration clip on the Booth end screen';
  await until(async () => (await probe()).active.length > 0, STEP_MS);
  const atClip = await selectStation('maze');
  const clipName = "Dial: a change while a clip plays stops that clip and starts the Maze's first scene";
  if (atClip.checked !== true || atClip.active.length === 0) {
    check(clipName, false, `at the click: #dial-maze checked=${atClip.checked}, narration clips playing=${atClip.active.length}`);
  } else {
    await waitFor(clipName, (p) => p.station === 'maze' && p.checked === 'maze'
      && captionsSince(p, atClip.captions).includes(narrationText(MAZE, MAZE.startNodeId))
      && !atClip.active.some((id) => p.active.includes(id)));
  }

  // A recognized transcript is the one place where player text is echoed on screen: #caption, in quotes (main.ts).
  stepName = 'Markup: a recognized transcript';
  await ev(fakeRecognition(MARKUP_SAY));
  const before = (await probe()).captions.length;
  await ev(`document.getElementById('btn-talk').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
  const echo = `\u201c${MARKUP_SAY}\u201d`;
  await waitFor('Markup: a recognized transcript with markup shows literally in #caption', (p) => captionsSince(p, before).includes(echo), 5_000);
  await ev(`document.getElementById('btn-talk').dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))`);
  await ev(RESTORE_RECOGNITION);

  // Markup typed into the Say_Form matches nothing; two unmatched texts in a row bring up the Option_List (offer_options).
  let typed = null;
  let listed = false;
  for (let i = 0; i < 3 && !listed; i += 1) {
    const value = await typeInto('say-input', MARKUP_SAY);
    typed ??= value;
    stepName = 'Markup: submit the Say_Form';
    await ev(`document.getElementById('say-form').requestSubmit()`);
    listed = (await until(async () => numbered((await probe()).options), 3_000)) === true;
  }
  check('Markup: typed into the name, city and Say_Form fields, it stays literal in each field',
    fields.name === MARKUP_NAME && fields.city === MARKUP_CITY && typed === MARKUP_SAY,
    `name ${JSON.stringify(fields.name)}, city ${JSON.stringify(fields.city)}, Say_Form ${JSON.stringify(typed)}`);

  // Tune while #options holds the numbered Option_List buttons.
  const atList = await selectStation('booth');
  const listName = "Dial: a change while the Option_List is shown starts the Booth's first scene";
  if (atList.checked !== true || !numbered(atList.options)) {
    check(listName, false, `at the click: #dial-booth checked=${atList.checked}, #options=${JSON.stringify(atList.options)}`);
  } else {
    await waitFor(listName, (p) => p.station === 'booth' && p.checked === 'booth'
      && captionsSince(p, atList.captions).includes(narrationText(BOOTH, BOOTH.startNodeId)));
  }

  // The Intensity_Knob while the Booth's first scene plays: a game state exists and has not ended, so each arrow key
  // sends one set_intensity step. Focus must stay on the knob, so the next arrow key steps it again (R4.7, R8.5). The
  // two ArrowDown presses leave the default level 1 for the end-of-run checks.
  const knobName = 'Intensity_Knob: two ArrowUp presses change the level twice and focus stays on the knob (R4.7, R8.5)';
  stepName = knobName;
  await ev(`document.getElementById('intensity').focus()`);
  const knobStart = await ev(KNOB);
  const knobSteps = [`focused: level ${knobStart.level}, focus ${knobStart.focus}`];
  let knobOk = knobStart.level === '1' && knobStart.focus === 'intensity';
  let level = knobStart.level;
  for (const [k, vk, want] of [['ArrowUp', 38, '2'], ['ArrowUp', 38, '3'], ['ArrowDown', 40, '2'], ['ArrowDown', 40, '1']]) {
    if (!knobOk) break;
    const prev = level;
    await key(k, vk);
    const at = (await until(async () => { const v = await ev(KNOB); return v.level !== prev ? v : null; }, 3_000)) ?? (await ev(KNOB));
    level = at.level;
    knobOk = at.level === want && at.focus === 'intensity';
    knobSteps.push(`${k}: level ${prev} -> ${at.level}, focus ${at.focus}`);
  }
  check(knobName, knobOk, knobSteps.join('; '));
}

async function play() {
  await playTower();
  // The Maze starts from the Tower end screen's "Tune to" button, pressed with Enter; the Booth from a click on its
  // Dial radio, on the Maze end screen.
  await playStation(MAZE, 'Maze', [['go in', 'm_hall'], ['the right path', 'm_right'], ['follow the music', 'm_carousel'], ['the gate', 'm_gate']], 'four',
    pressTuneButton);
  await playStation(BOOTH, 'Booth', [['the hallway', 'b_hall'], ['the booth', 'b_booth']], NAME);
  stepName = 'Profile storage';
  const stored = await ev(`({ profile: localStorage.getItem('deadair.profile'), session: JSON.stringify(Object.entries(sessionStorage)), cookie: document.cookie })`);
  const profile = parseJson(stored.profile);
  seen.storage = check('Profile: name and city stay in localStorage only', profile?.name === NAME && profile?.city === CITY && !MARKER.test(`${stored.session} ${stored.cookie}`),
    `localStorage deadair.profile=${stored.profile}`);
  await finalPhase();
  await liveCheck('Live_Region: one aria-live element (#status, polite) and no assertive or alert at the end of the run');
}

/** Checks on what the DevTools protocol recorded during the run. */
function networkChecks() {
  stepName = 'network checks';
  const foreign = reqs.filter((r) => !r.url.startsWith('data:') && originOf(r.url) !== ORIGIN);
  check(`Network: every request goes to ${HOST}:${PORT}`, reqs.length > 0 && foreign.length === 0,
    `${reqs.length} requests; other origins: ${foreign.length ? foreign.slice(0, 5).map((r) => r.url).join(', ') : 'none'}`);
  const leaks = reqs.filter((r) => MARKER.test(`${r.url} ${r.body}`));
  check('Privacy: no request URL or body holds the name or city', leaks.length === 0, leaks.length ? leaks.slice(0, 5).map((r) => r.url).join(', ') : '');
  const ours = resps.filter((r) => originOf(r.url) === ORIGIN);
  const noCsp = ours.filter((r) => headerOf(r.headers, 'content-security-policy') !== CSP);
  check('CSP: every test-server response carries the Caddyfile policy', ours.length > 0 && noCsp.length === 0,
    `${ours.length} responses; without it: ${noCsp.length ? noCsp.slice(0, 5).map((r) => r.url).join(', ') : 'none'}`);
  check('Console: no exception or error log line', errors.length === 0, errors.length ? `${errors.length} lines, see LOGS` : '');
}

/** The page state for the end checks, or null when it cannot be read. */
async function readFinal() {
  stepName = 'read the page state';
  try {
    return await ev(FINAL);
  } catch (e) {
    check('read the page state at the end', false, e instanceof Error ? e.message : String(e));
    return null;
  }
}

/** The task 16.4 checks that need the whole run: CSP, network per Station, Profile markers, markup. */
function browserChecks(final) {
  stepName = 'browser checks';
  const events = final?.csp ?? null;
  check('CSP: zero Content Security Policy violations in the three Stations', events !== null && events.length === 0 && cspLogs.length === 0,
    `securitypolicyviolation events: ${events === null ? 'listener missing' : events.length ? events.slice(0, 5).join('; ') : 'none'}; `
    + `console and log lines: ${cspLogs.length ? cspLogs.slice(0, 5).join('; ') : 'none'}`);

  const perPhase = ['notice', 'tower', 'maze', 'booth', 'final'].map((ph) => `${ph} ${reqs.filter((r) => r.phase === ph).length}`).join(', ');
  const foreign = reqs.filter((r) => !r.url.startsWith('data:') && originOf(r.url) !== ORIGIN);
  const notGet = reqs.filter((r) => r.method !== 'GET');
  const guide = reqs.filter((r) => pathOf(r.url).startsWith(`${BASE}guide`));
  const list = (rs) => (rs.length ? rs.slice(0, 5).map((r) => `${r.method} ${r.url}`).join(', ') : 'none');
  check("Network: no request to another origin in any Station's play-through, only GET, no live guide",
    ['tower', 'maze', 'booth'].every((st) => reqs.some((r) => r.phase === st)) && foreign.length === 0 && notGet.length === 0 && guide.length === 0,
    `requests per phase: ${perPhase}; other origins: ${list(foreign)}; not GET: ${list(notGet)}; /guide: ${list(guide)}`);

  const channels = {
    'request URL and body': reqs.map((r) => `${r.url} ${r.body}`),
    'request headers': [...reqs.map((r) => r.headers), ...sentHeaders],
    'WebSocket frames': wsFrames,
    'console and log': logs,
    'page URL': [...pageUrls, final?.href ?? ''],
    'document.title': [...titles, final?.title ?? ''],
  };
  const leaked = Object.entries(channels).filter(([, texts]) => texts.some((t) => MARKER.test(t))).map(([k]) => k);
  check('Privacy: the name and city are in no request URL, header or body, console message, page URL or document.title',
    seen.bulletin && seen.storage && leaked.length === 0,
    `markers shown in the bulletin caption: ${seen.bulletin ? 'yes' : 'NO'}, stored in localStorage: ${seen.storage ? 'yes' : 'NO'}; `
    + `found in: ${leaked.join(', ') || 'none'}; looked at: ${Object.entries(channels).map(([k, t]) => `${k} ${t.length}`).join(', ')}`);

  const probes = reqs.filter((r) => r.url.includes(PROBE_FILE));
  const added = final?.added ?? null;
  check('Markup: Game_Text with markup creates no element, runs no script and fires no request',
    final !== null && added !== null && added.length === 0 && final.tags.length === 0 && final.handlers.length === 0 && dialogs.length === 0 && probes.length === 0,
    final === null ? 'page state not read'
      : `elements added under #app other than #options buttons, list items and SVG inside the page's own svg: ${added === null ? 'watcher missing' : added.slice(0, 5).join(', ') || 'none'}; `
      + `the page's own img and svg, read before any Game_Text and not counted: ${final.own === null ? 'not read' : final.own.join(', ') || 'none'}; `
      + `other img, b, iframe, object, embed, svg, style or inline script in the page: ${final.tags.join(', ') || 'none'}; on* attributes: ${final.handlers.join(', ') || 'none'}; `
      + `dialogs: ${dialogs.length}; requests for ${PROBE_FILE}: ${probes.length}`);
}

try {
  await setup();
  await play();
} catch (e) {
  check(`stopped at "${stepName}"`, false, e instanceof Error ? e.message : String(e));
} finally {
  if (page) {
    const final = await readFinal();
    networkChecks();
    browserChecks(final);
    phaseChecks(final);
  }
  clearTimeout(hardTimer);
  cleanup();
}
process.exit(summary() ? 0 : 1);
