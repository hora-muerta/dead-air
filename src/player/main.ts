// Player shell: runs the pure engine, turns its events into sound, captions and announcements.
import towerJson from '../../story/tower.json';
import mazeJson from '../../story/maze.json';
import boothJson from '../../story/booth.json';
import { lineCatalog } from '../engine/assets.ts';
import systemLinesJson from '../../story/system-lines.json';
import { sanitizeName } from '../intent/answer.ts';
import { parseWorld, loadSave, serializeState } from '../engine/serialize.ts';
import { formatErrors, validateWorld } from '../engine/validate.ts';
import { initialState, resolveUtterance, step } from '../engine/step.ts';
import { availableExits } from '../engine/graph.ts';
import type { EngineEvent, GameState, Intent, Lang, Level, SystemLinesFile, World } from '../engine/types.ts';
import { matchUtterance, phraseTable, pickLang } from '../intent/matcher.ts';
import { feed, initialSupervisor } from '../intent/supervisor.ts';
import { ManifestNarration, WebAudioSpatialMixer } from '../adapters/web-audio-mixer.ts';
import { classifyStroke, keyToAction, LONG_PRESS_MS, tapsToAction, TAP_MAX_MOVE, type Action } from '../adapters/touch-keyboard.ts';
import { WebSpeechRecognizer } from '../adapters/web-speech.ts';
import { LiveLlmMapper, liveGuideUrl } from '../adapters/live-llm-mapper.ts';
import { UI } from './i18n.ts';
import { segmentsFor, type Segment, type SegmentEvent } from './segments.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const WORLDS: Record<string, World> = Object.fromEntries(
  [towerJson, mazeJson, boothJson].map((j) => { const w = parseWorld(JSON.stringify(j)); return [w.id, w]; }),
);
const worldErrors = Object.values(WORLDS).flatMap((w) => validateWorld(w));
let world: World = WORLDS.tower!;
const saveKey = () => `deadair.save.${world.id}`;
const PROFILE_KEY = 'deadair.profile';
interface Profile { name: string | null; city: string | null }
// Privacy: the profile lives only in localStorage. It is never put in a request (test/lock.properties.test.ts, Property 21).
function loadProfile(): Profile {
  try { const p = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? '{}') as Partial<Profile>; return { name: sanitizeName(p.name), city: sanitizeName(p.city) }; } catch { return { name: null, city: null }; }
}
let profile: Profile = loadProfile();

let lang: Lang = pickLang(navigator.language);
let s: GameState;
let supervisor = initialSupervisor;
let narrating = false;
let speechToken = 0;
let listening: AbortController | null = null;
let voiceDisabled = false;

const mixer = new WebAudioSpatialMixer();
const narration = new ManifestNarration(() => mixer.audioContext);
mixer.setNarrationSource(narration);
const recognizer = new WebSpeechRecognizer();
const guideUrl = liveGuideUrl(); // null in Replay Mode (default): no network calls
const liveGuide = guideUrl ? new LiveLlmMapper(guideUrl) : null;

// ---------- text ----------
function ui() { return UI[lang]; }

function renderTexts(): void {
  document.documentElement.lang = lang;
  $('notice-text').textContent = world.contentNotice[lang];
  $('notice-headphones').textContent = ui().headphones;
  $('notice-voice').textContent = ui().voicePrivacy;
  $('start-binaural').textContent = ui().startBinaural;
  $('start-stereo').textContent = ui().startStereo;
  $('controls-title').textContent = ui().controlsTitle;
  $('controls-list').replaceChildren(...ui().controls.map((c) => Object.assign(document.createElement('li'), { textContent: c })));
  $('lang-en').setAttribute('aria-pressed', String(lang === 'en'));
  $('lang-es').setAttribute('aria-pressed', String(lang === 'es'));
  $('dial-label').textContent = ui().dial;
  $('st-tower').textContent = ui().tower;
  $('st-maze').textContent = ui().maze;
  $('st-booth').textContent = ui().booth;
  for (const id of ['tower', 'maze', 'booth']) $(`st-${id}`).setAttribute('aria-checked', String(world.id === id));
  $('profile-legend').textContent = ui().profileLegend;
  $('profile-help').textContent = ui().profileHelp;
  $('p-name-label').textContent = ui().nameLabel;
  $('p-city-label').textContent = ui().cityLabel;
  $('say-label').textContent = ui().sayLabel;
  $('say-send').textContent = ui().saySend;
  $('intensity-label').textContent = ui().intensity;
  const knob = $<HTMLInputElement>('intensity');
  knob.setAttribute('aria-valuetext', ui().intensityText[Number(knob.value) - 1] ?? '');
  $('btn-lang').textContent = ui().lang;
  $('btn-talk').textContent = ui().talk;
  $('btn-help').textContent = ui().help;
  $('btn-repeat').textContent = ui().repeat;
  $('btn-retry').textContent = ui().retry;
  $('surface').setAttribute('aria-label', ui().surface);
}

function status(text: string): void { $('status').textContent = text; }

// ---------- speech queue ----------
// Line_Id -> text for every clip the game can speak: world clips, system lines and exit labels.
const TEXTS: ReadonlyMap<string, string> = new Map(
  lineCatalog(Object.values(WORLDS), systemLinesJson as unknown as SystemLinesFile).map((l) => [l.id, l.text] as [string, string]),
);

/** Segments of one engine event (or the touch-choices notice) in the current state. */
function segmentsOf(e: SegmentEvent): Segment[] {
  const who = profile.name ? (profile.city ? `${profile.name}, ${ui().from} ${profile.city}.` : `${profile.name}.`) : null;
  return segmentsFor(e, { world, node: world.nodes[s.nodeId]!, lang: s.lang, texts: TEXTS, liveName: who });
}

let lastSentence: Segment[] = [];
let audioFailureShown = false; // true from the first missing clip until Retry (R13.7: announce once)

function onAudioMissing(): void {
  if (audioFailureShown) return;
  audioFailureShown = true;
  status(ui().audioFailed);
  $('btn-retry').hidden = false;
}

/** Waits `ms`, ending early when a newer sentence starts. Gives a caption without audio time to be read. */
function readPause(ms: number, token: number): Promise<void> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const tick = () => (token !== speechToken || performance.now() - t0 >= ms ? resolve() : void window.setTimeout(tick, 100));
    tick();
  });
}

/** Plays the Segments one after another. Each caption is set when its clip starts. Returns false when cut short. */
async function speak(segments: Segment[]): Promise<boolean> {
  const token = ++speechToken;
  mixer.stopNarration();
  lastSentence = segments;
  narrating = segments.length > 0;
  const caption = $('caption');
  for (const seg of segments) {
    if (token !== speechToken) return false;
    const result = await mixer.playNarration(seg.ref, s.lang, seg.text, () => {
      if (token === speechToken) caption.textContent = seg.text;
    });
    if (token !== speechToken) return false;
    if (result === 'missing') {
      caption.textContent = seg.text;
      onAudioMissing();
      await readPause(Math.min(4000, 600 + seg.text.length * 45), token);
    }
  }
  narrating = false;
  return true;
}

async function retryAudio(): Promise<void> {
  await narration.reload();
  audioFailureShown = false;
  $('btn-retry').hidden = true;
  $('surface').focus({ preventScroll: true });
  void speak(lastSentence);
}

// ---------- effects ----------
function exitLabel(exitId: string): string {
  const e = world.nodes[s.nodeId]!.exits.find((x) => x.id === exitId);
  return e?.phrases[s.lang][0] ?? exitId;
}

function showOptions(exitIds: string[]): void {
  const box = $('options');
  box.replaceChildren(
    ...exitIds.map((id, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `${i + 1}. ${exitLabel(id)}`;
      b.addEventListener('click', () => apply({ type: 'go', exitId: id }));
      return b;
    }),
  );
  box.hidden = exitIds.length === 0;
}

function syncScene(): void {
  const node = world.nodes[s.nodeId]!;
  mixer.setListener(node.position, s.facingDeg);
  const bed = node.ambienceRef
    ? [{ id: 'bed', soundRef: node.ambienceRef, position: { x: node.position.x, y: node.position.y + 2, z: node.position.z }, loop: true, gain: 0.25, refDistance: 4, rolloff: 0.5 }]
    : [];
  mixer.setSources([...bed, ...node.sources]);
}

function run(events: EngineEvent[]): void {
  const segments: Segment[] = [];
  let endCaption: string | null = null;
  $('options').hidden = true;
  for (const e of events) {
    switch (e.kind) {
      case 'set_scene':
      case 'set_listener':
        syncScene();
        break;
      case 'play_narration':
      case 'play_hint':
      case 'announce':
      case 'reask':
      case 'clarify':
      case 'bulletin':
        segments.push(...segmentsOf(e));
        break;
      case 'play_cue':
        mixer.playCue(e.cue);
        break;
      case 'offer_options':
        showOptions(e.exitIds);
        break;
      case 'lock_open':
        break;
      case 'show_menu':
        status(ui().menu);
        $('st-tower').focus();
        break;
      case 'ending': {
        localStorage.removeItem(saveKey());
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = ui().again;
        b.addEventListener('click', restart);
        $('options').replaceChildren(b);
        $('options').hidden = false;
        endCaption = ui().ending;
        break;
      }
    }
  }
  void speak(segments).then((done) => {
    if (done && endCaption) $('caption').textContent = endCaption;
  });
}

function apply(intent: Intent): void {
  if (intent.type !== 'tick') mixer.stopNarration();
  s = step(world, s, intent);
  if (!s.ended) localStorage.setItem(saveKey(), serializeState(s));
  run(s.events);
  if (intent.type !== 'tick') $('surface').focus({ preventScroll: true });
}

function restart(): void {
  localStorage.removeItem(saveKey());
  const level = Number($<HTMLInputElement>('intensity').value) as Level;
  s = { ...initialState(world, lang, profile.name), intensity: level };
  run(s.events);
  $('surface').focus();
}

// ---------- actions ----------
function doAction(a: Action): void {
  const node = world.nodes[s.nodeId]!;
  switch (a.kind) {
    case 'turn_left': return apply({ type: 'turn', deltaDeg: -90 });
    case 'turn_right': return apply({ type: 'turn', deltaDeg: 90 });
    case 'forward': return apply({ type: 'advance' });
    case 'back': {
      const behind = node.exits.find((e) => e.headingDeg === (s.facingDeg + 180) % 360);
      if (behind) return apply({ type: 'go', exitId: behind.id });
      mixer.playCue('bump');
      return;
    }
    case 'act': return apply({ type: 'act' });
    case 'help': return apply({ type: 'help' });
    case 'repeat': return apply({ type: 'repeat' });
    case 'listen': return apply({ type: 'listen' });
    case 'menu': return apply({ type: 'menu' });
    case 'toggle_lang': return setLang(s.lang === 'en' ? 'es' : 'en', true);
    case 'option': {
      const ex = availableExits(world, node, s.intensity)[a.n - 1];
      if (ex) apply({ type: 'go', exitId: ex.id });
      else mixer.playCue('gesture_fail');
      return;
    }
    case 'talk_start': return startTalking();
    case 'talk_end': return stopTalking();
  }
}

function setLang(l: Lang, inGame: boolean): void {
  lang = l;
  renderTexts();
  if (inGame) apply({ type: 'set_lang', lang: l });
}

// ---------- voice ----------
function startTalking(): void {
  if (listening) return;
  if (voiceDisabled || !recognizer.available) {
    status(recognizer.available ? ui().micDenied : ui().noVoice);
    mixer.playCue('gesture_fail');
    return;
  }
  mixer.stopNarration();
  speechToken++;
  listening = new AbortController();
  document.body.classList.add('listening');
  $('btn-talk').setAttribute('aria-pressed', 'true');
  mixer.playCue('mic_on');
  status(ui().micOn);
  const node = world.nodes[s.nodeId]!;
  const phrases = phraseTable(node, s.lang).map((p) => p.phrase);
  void recognizer.listen({ lang: s.lang, phrases }, listening.signal).then(async (res) => {
    listening = null;
    document.body.classList.remove('listening');
    $('btn-talk').setAttribute('aria-pressed', 'false');
    mixer.playCue('mic_off');
    status(ui().micOff);
    if (!res.ok) {
      if (res.reason === 'not-allowed' || res.reason === 'unsupported') {
        voiceDisabled = true;
        status(ui().micDenied);
        return;
      }
      if (res.reason === 'aborted') return;
      supervisor = feed(supervisor, 'failure');
    } else {
      const here = world.nodes[s.nodeId]!;
      const intents = res.alternatives.map((t) => resolveUtterance(world, s, t, matchUtterance));
      let intent = intents.find((i) => i.type !== 'none' && i.type !== 'ambiguous') ?? intents.find((i) => i.type !== 'none') ?? ({ type: 'none' } as Intent);
      if ((intent.type === 'none' || intent.type === 'answer') && liveGuide && !here.lock) intent = await liveGuide.map(res.transcript, here, s.lang, new AbortController().signal);
      supervisor = feed(supervisor, intent.type === 'none' ? 'nomatch' : 'match');
      $('caption').textContent = `“${res.transcript}”`;
      if (intent.type !== 'none' || !supervisor.offerTouchChoices) apply(intent);
    }
    if (supervisor.offerTouchChoices) {
      showOptions(availableExits(world, world.nodes[s.nodeId]!, s.intensity).map((e) => e.id));
      void speak(segmentsOf({ kind: 'touch_choices' }));
    }
  });
}

function stopTalking(): void {
  listening?.abort();
}

// ---------- gestures ----------
function wireSurface(): void {
  const el = $('surface');
  const pts = new Map<number, { x: number; y: number }>();
  let first: { id: number; x: number; y: number; t: number } | null = null;
  let maxPointers = 0;
  let moved = false;
  let pressTimer = 0;
  let talking = false;
  let taps = 0;
  let tapTimer = 0;

  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture?.(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    maxPointers = Math.max(maxPointers, pts.size);
    if (!first) {
      first = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
      moved = false;
      pressTimer = window.setTimeout(() => {
        if (!moved && maxPointers === 1) { talking = true; startTalking(); }
      }, LONG_PRESS_MS);
    }
  });
  el.addEventListener('pointermove', (e) => {
    if (first && e.pointerId === first.id && Math.hypot(e.clientX - first.x, e.clientY - first.y) > TAP_MAX_MOVE) moved = true;
  });
  const end = (e: PointerEvent) => {
    const p = pts.get(e.pointerId);
    pts.delete(e.pointerId);
    if (!first || pts.size > 0) return;
    window.clearTimeout(pressTimer);
    const dx = (e.pointerId === first.id ? e.clientX : (p?.x ?? first.x)) - first.x;
    const dy = (e.pointerId === first.id ? e.clientY : (p?.y ?? first.y)) - first.y;
    const stroke = { pointers: maxPointers, dx, dy, durationMs: performance.now() - first.t };
    first = null;
    maxPointers = 0;
    if (talking) { talking = false; stopTalking(); return; }
    const g = classifyStroke(stroke);
    if (!g || g.kind === 'talk_end') return;
    if (g.kind === 'tap') {
      taps += 1;
      window.clearTimeout(tapTimer);
      tapTimer = window.setTimeout(() => {
        const a = tapsToAction(taps);
        taps = 0;
        if (a) doAction(a);
      }, 320);
      return;
    }
    mixer.playCue('gesture_ok');
    doAction(g);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('contextmenu', (e) => e.preventDefault());

  el.addEventListener('keydown', (e) => {
    const a = keyToAction(e.key, e.repeat);
    if (!a) return;
    e.preventDefault();
    doAction(a);
  });
  el.addEventListener('keyup', (e) => {
    if (e.key === ' ') { e.preventDefault(); stopTalking(); }
  });
}

// ---------- stations ----------
async function tune(id: string): Promise<void> {
  const next = WORLDS[id];
  if (!next || !s) return;
  if (next.id === world.id) { $('surface').focus(); return; }
  mixer.stopNarration();
  speechToken++;
  mixer.playCue('ui/static'); // static between stations
  world = next;
  await mixer.init(world.acoustics);
  mixer.setNarrationStyle(world.narrationStyle);
  const saved = loadSave(localStorage.getItem(saveKey()), world);
  s = saved ? { ...saved, lang, playerName: profile.name, events: [] } : initialState(world, lang, profile.name);
  renderTexts();
  window.setTimeout(() => (saved ? apply({ type: 'repeat' }) : run(s.events)), 700);
  $('surface').focus();
}

// ---------- boot ----------
async function start(mode: 'binaural' | 'stereo'): Promise<void> {
  mixer.setMode(mode);
  await mixer.init(world.acoustics);
  $('notice').hidden = true;
  $('radio').hidden = false;
  mixer.playCue('ui/static'); // static is the loading state (Req 4.2)
  profile = { name: sanitizeName($<HTMLInputElement>('p-name').value), city: sanitizeName($<HTMLInputElement>('p-city').value) };
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  mixer.setNarrationStyle(world.narrationStyle);
  const saved = loadSave(localStorage.getItem(saveKey()), world);
  s = saved ? { ...saved, lang, playerName: profile.name, events: [] } : initialState(world, lang, profile.name);
  $<HTMLInputElement>('intensity').value = String(s.intensity);
  renderTexts();
  window.setTimeout(() => {
    if (saved) apply({ type: 'repeat' });
    else run(s.events);
  }, 900);
  $('surface').focus();
  window.setInterval(() => {
    if (!narrating && !listening && s && !s.ended) apply({ type: 'tick', dtSec: 1 });
  }, 1000);
}

function boot(): void {
  if (worldErrors.length) {
    document.body.textContent = `World failed validation:\n${formatErrors(worldErrors)}`;
    return;
  }
  renderTexts();
  $('lang-en').addEventListener('click', () => setLang('en', false));
  $('lang-es').addEventListener('click', () => setLang('es', false));
  $('start-binaural').addEventListener('click', () => void start('binaural'));
  $('start-stereo').addEventListener('click', () => void start('stereo'));
  $('btn-lang').addEventListener('click', () => doAction({ kind: 'toggle_lang' }));
  $('btn-help').addEventListener('click', () => doAction({ kind: 'help' }));
  $('btn-repeat').addEventListener('click', () => doAction({ kind: 'repeat' }));
  $('btn-retry').addEventListener('click', () => void retryAudio());
  const talk = $('btn-talk');
  talk.addEventListener('pointerdown', () => startTalking());
  talk.addEventListener('pointerup', () => stopTalking());
  talk.addEventListener('pointerleave', () => stopTalking());
  talk.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); startTalking(); } });
  talk.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); stopTalking(); } });
  const knob = $<HTMLInputElement>('intensity');
  knob.addEventListener('change', () => {
    renderTexts();
    if (s) apply({ type: 'set_intensity', level: Number(knob.value) as Level });
  });
  for (const id of ['tower', 'maze', 'booth']) $(`st-${id}`).addEventListener('click', () => void tune(id));
  $('p-name').setAttribute('value', profile.name ?? '');
  $('p-city').setAttribute('value', profile.city ?? '');
  $('say-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const box = $<HTMLInputElement>('say-input');
    const text = box.value.trim().slice(0, 120);
    box.value = '';
    if (!text || !s) return;
    apply(resolveUtterance(world, s, text, matchUtterance));
  });
  wireSurface();
}

boot();
