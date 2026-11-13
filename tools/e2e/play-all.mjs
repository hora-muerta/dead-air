// E2E: headless Chrome plays the three stations on the built bundle and captures network. usage: npm run build && CHROME=/path/to/chrome node tools/e2e/play-all.mjs "$PWD/dist"
/* global process, setTimeout, fetch, WebSocket, URL, console */
// E2E smoke: drives headless Chrome via CDP. Clicks start, plays the Tower with the keyboard to the escape ending.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
const ROOT = process.argv[2];
const TYPES = { '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  const path = join(ROOT, req.url === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
  try { const b = await readFile(path); res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }); res.end(b); }
  catch { res.writeHead(404); res.end('not found'); }
}).listen(4317, '127.0.0.1');
const chrome = spawn(process.env.CHROME ?? 'google-chrome', ['--headless=new', '--remote-debugging-port=9333', '--user-data-dir=' + (process.env.E2E_PROFILE ?? '/tmp/deadair-e2e-profile'), '--autoplay-policy=no-user-gesture-required', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 40; i++) {
  try { const t = await (await fetch('http://127.0.0.1:9333/json')).json(); const p = t.find((x) => x.type === 'page'); if (p) { ws = new WebSocket(p.webSocketDebuggerUrl); break; } } catch { /* Chrome not ready yet */ }
  await sleep(250);
}
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map(); const logs = [];
ws.addEventListener('message', (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  if (d.method === 'Runtime.exceptionThrown') logs.push('EXCEPTION ' + JSON.stringify(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text));
  if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type)) logs.push(d.params.type + ' ' + d.params.args.map((a) => a.value ?? a.description).join(' '));
  if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') logs.push('log ' + d.params.entry.text);
});
const reqs = [];
ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.method === 'Network.requestWillBeSent') reqs.push({ url: d.params.request.url, method: d.params.request.method, body: d.params.request.postData ?? '' }); });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const key = async (k, code) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: { ArrowUp: 38, ArrowLeft: 37, Enter: 13 }[k] ?? 0 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code }); };
await send('Network.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
await send('Page.navigate', { url: 'http://127.0.0.1:4317/' });
await sleep(1500);
console.log('title:', await ev('document.title'));
await ev("document.getElementById('lang-en').click()");
await ev("(()=>{const n=document.getElementById('p-name');n.value='Valentina';const c=document.getElementById('p-city');c.value='Tijuana';})()");
await ev("document.getElementById('start-binaural').click()");
await sleep(2500);
const cap = () => ev("document.getElementById('caption').textContent");
console.log('bulletin caption has name:', (await cap()).includes('Valentina, from Tijuana'));
for (let i = 0; i < 6; i++) { await key('ArrowUp', 'ArrowUp'); await sleep(350); }
console.log('at lobby, locked:', (await cap()).slice(0, 60));
const type = async (t) => { await ev(`(()=>{const i=document.getElementById('say-input');i.value=${JSON.stringify(t)};document.getElementById('say-form').requestSubmit();})()`); await sleep(500); };
await type('one two');
console.log('wrong code:', (await cap()).slice(0, 50));
await type('seven three');
console.log('tower ended:', (await cap()).slice(0, 70));
await ev("document.getElementById('st-maze').click()"); await sleep(1500);
console.log('maze start:', (await cap()).slice(0, 40));
for (const t of ['go in', 'the right path', 'follow the music', 'the gate', 'four']) await type(t);
console.log('maze ended:', (await cap()).slice(0, 60));
await ev("document.getElementById('st-booth').click()"); await sleep(1500);
for (const t of ['the hallway', 'the booth', 'Valentina']) await type(t);
console.log('booth ended:', (await cap()).slice(0, 70));
console.log('profile stored locally only:', await ev("localStorage.getItem('deadair.profile')"));
const hosts = [...new Set(reqs.map((r) => new URL(r.url).host))];
console.log('requests:', reqs.length, 'hosts:', hosts.join(','), 'non-GET:', reqs.filter((r) => r.method !== 'GET').length, 'name in any url/body:', reqs.some((r) => /valentina|tijuana/i.test(r.url + r.body)));
console.log('LOGS:', logs.length ? logs.join('\n') : 'none');
ws.close(); chrome.kill(); server.close();
