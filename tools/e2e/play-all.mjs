// E2E: headless Chrome plays the three Stations of the built bundle over the DevTools protocol and checks the result.
// Usage: npm run build && npm run e2e   (runs: node tools/e2e/play-all.mjs dist)
// Optional: CHROME=<path to Chrome>, E2E_PROFILE=<Chrome profile folder>. Node built-ins only, no dependencies.
// Every step is an assertion. All failures are collected, a PASS/FAIL summary is printed, and the exit code is 1 when any
// check fails, a step is not reached in time, or the whole run passes the hard deadline.
/* global process, setTimeout, clearTimeout, fetch, WebSocket, URL, console */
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
/** Longest wait for one step, polled every POLL_MS. */
const STEP_MS = 15_000;
/** The Tower bulletin: the intro clip alone is about 8 s before the name line starts. */
const BULLETIN_MS = 25_000;
/** The whole run, setup included. Past it the run stops with exit code 1. */
const HARD_MS = 180_000;
const POLL_MS = 100;
/** Longest wait for one DevTools protocol answer. */
const CDP_MS = 10_000;
const NAME = 'Valentina';
const CITY = 'Tijuana';
const MARKER = /valentina|tijuana/i;
const EN = UI.en;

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
const reqs = [];
const resps = [];
const served404 = [];

function summary() {
  const failed = results.filter((r) => !r.ok);
  console.log('');
  console.log(`LOGS (errors): ${errors.length ? `\n  ${errors.join('\n  ')}` : 'none'}`);
  console.log(`LOGS (warnings, not failing): ${warnings.length ? `\n  ${warnings.join('\n  ')}` : 'none'}`);
  if (served404.length) console.log(`404 from the test server: ${served404.join(', ')}`);
  console.log('');
  console.log('--- e2e summary ---');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${!r.ok && r.detail ? `: ${r.detail}` : ''}`);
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
    const urlPath = decodeURIComponent(new URL(req.url ?? '/', ORIGIN).pathname);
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

function record(d) {
  const p = d.params;
  switch (d.method) {
    case 'Network.requestWillBeSent':
      reqs.push({ url: p.request.url, method: p.request.method, body: p.request.postData ?? '' });
      break;
    case 'Network.responseReceived':
      resps.push({ url: p.response.url, status: p.response.status, headers: p.response.headers ?? {} });
      break;
    case 'Runtime.exceptionThrown':
      errors.push(`EXCEPTION ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`);
      break;
    case 'Runtime.consoleAPICalled': {
      const text = p.args.map((a) => a.value ?? a.description ?? '').join(' ');
      if (p.type === 'error' || p.type === 'assert') errors.push(`console.${p.type} ${text}`);
      else if (p.type === 'warning') warnings.push(`console.warning ${text}`);
      break;
    }
    case 'Log.entryAdded': {
      const e = p.entry;
      const line = `log(${e.source}) ${e.text}${e.url ? ` ${e.url}` : ''}`;
      if (e.level === 'error') errors.push(line);
      else if (e.level === 'warning') warnings.push(line);
      break;
    }
  }
}

// ---------- page helpers ----------
async function ev(expression) {
  const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`page script failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
  return r.result?.value;
}

/** What the page shows now: the caption and every caption written since the observer was installed, the Dial's
 *  Station and checked radio, the buttons of #options while it is shown, and the node of the Station's save. */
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
  };
})()`;
const probe = () => ev(PROBE);
const describe = (p) => `station=${p.station} checked=${p.checked} node=${p.node} options=${JSON.stringify(p.options)} caption="${p.caption.slice(0, 80)}"`;
/** The end screen of R2.11 in #options: "Tune to <next Station>" and "Play again". */
const ended = (p) => p.options.length === 2 && p.options[0].startsWith(EN.nextStation) && p.options[1] === EN.again;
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

async function key(k, vk) {
  const base = { key: k, code: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}

/** Types into the Say_Form and submits it, as a player without a microphone does. */
async function say(text) {
  stepName = `say "${text}"`;
  await ev(`(() => { const i = document.getElementById('say-input'); i.value = ${JSON.stringify(text)}; document.getElementById('say-form').requestSubmit(); })()`);
}

/** Selects a Station the way a player does: a click on its Dial radio, which checks it and fires a bubbling `change`.
 *  Returns the caption count before the click, so later checks look only at captions written after it. */
async function tuneTo(id) {
  stepName = `select the ${id} radio`;
  const mark = (await probe()).captions.length;
  const checked = await ev(`(() => {
    const r = document.querySelector('fieldset.dial input[type="radio"][name="station"]#dial-${id}');
    if (!r) return null;
    r.click();
    return r.checked;
  })()`);
  check(`Dial: a click on #dial-${id} checks that radio`, checked === true, checked === null ? `#dial-${id} not found` : '');
  return mark;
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
const headerOf = (headers, name) => Object.entries(headers).find(([k]) => k.toLowerCase() === name)?.[1];
const parseJson = (text) => { try { return JSON.parse(text); } catch { return null; } };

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
}

async function playTower() {
  stepName = 'open the page';
  await page.send('Page.navigate', { url: `${ORIGIN}/` });
  if (!(await waitBoot())) throw new Error('the page did not load');
  stepName = 'fill the Notice_Screen';
  await ev(`document.getElementById('lang-en').click()`);
  await ev(`(() => { document.getElementById('p-name').value = ${JSON.stringify(NAME)}; document.getElementById('p-city').value = ${JSON.stringify(CITY)}; })()`);
  // Every caption the page writes, so a short-lived caption (the bulletin name line) is not missed between polls.
  await ev(`(() => {
    const c = document.getElementById('caption');
    window.__e2eCaptions = [];
    new MutationObserver(() => window.__e2eCaptions.push(c.textContent ?? '')).observe(c, { childList: true, characterData: true, subtree: true });
  })()`);
  await ev(`document.getElementById('start-binaural').click()`);
  const nameLine = `${NAME}, ${EN.from} ${CITY}`;
  await waitFor(`Tower: the bulletin caption has "${nameLine}"`, (p) => p.captions.some((c) => c.includes(nameLine)), BULLETIN_MS);

  // Keyboard play on the Game_Surface: ArrowUp walks forward, down the stairs to the lobby.
  await ev(`document.getElementById('surface').focus()`);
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
  await say('seven three');
  await waitFor(`Tower: the run ends (end screen with "${EN.again}")`, (p) => p.station === 'tower' && ended(p));
}

async function playStation(world, label, path, last) {
  const mark = await tuneTo(world.id);
  await waitFor(`${label}: the Dial is on the ${label} and its first scene plays`, (p) =>
    p.station === world.id && p.checked === world.id && captionsSince(p, mark).includes(narrationText(world, world.startNodeId)));
  for (const [text, node] of path) {
    await say(text);
    await waitFor(`${label}: "${text}" leads to ${node}`, (p) => p.station === world.id && p.node === node);
  }
  await say(last);
  await waitFor(`${label}: "${last}" ends the run (end screen with "${EN.again}")`, (p) => p.station === world.id && ended(p));
}

async function play() {
  await playTower();
  await playStation(MAZE, 'Maze', [['go in', 'm_hall'], ['the right path', 'm_right'], ['follow the music', 'm_carousel'], ['the gate', 'm_gate']], 'four');
  await playStation(BOOTH, 'Booth', [['the hallway', 'b_hall'], ['the booth', 'b_booth']], NAME);
  stepName = 'Profile storage';
  const stored = await ev(`({ profile: localStorage.getItem('deadair.profile'), session: JSON.stringify(Object.entries(sessionStorage)), cookie: document.cookie })`);
  const profile = parseJson(stored.profile);
  check('Profile: name and city stay in localStorage only', profile?.name === NAME && profile?.city === CITY && !MARKER.test(`${stored.session} ${stored.cookie}`),
    `localStorage deadair.profile=${stored.profile}`);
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

try {
  await setup();
  await play();
} catch (e) {
  check(`stopped at "${stepName}"`, false, e instanceof Error ? e.message : String(e));
} finally {
  if (page) networkChecks();
  clearTimeout(hardTimer);
  cleanup();
}
process.exit(summary() ? 0 : 1);
