// Player shell: runs the pure engine, turns its events into sound, captions and announcements.
import towerJson from '../../story/tower.json';
import mazeJson from '../../story/maze.json';
import boothJson from '../../story/booth.json';
import { lineCatalog } from '../engine/assets.ts';
import systemLinesJson from '../../story/system-lines.json';
import { parseWorld, loadSave, serializeState } from '../engine/serialize.ts';
import { formatErrors, validateWorld } from '../engine/validate.ts';
import { initialState, resolveUtterance, step } from '../engine/step.ts';
import { availableExits } from '../engine/graph.ts';
import type { EngineEvent, GameState, Intent, Lang, SystemLinesFile, World } from '../engine/types.ts';
import { matchUtterance, phraseTable, pickLang } from '../intent/matcher.ts';
import { feed, initialSupervisor } from '../intent/supervisor.ts';
import { ManifestNarration, WebAudioSpatialMixer } from '../adapters/web-audio-mixer.ts';
import { classifyStroke, keyToAction, LONG_PRESS_MS, tapsToAction, TAP_MAX_MOVE, type Action } from '../adapters/touch-keyboard.ts';
import { WebSpeechRecognizer } from '../adapters/web-speech.ts';
import type { RecognizeResult } from '../adapters/recognizer.ts';
import { LiveLlmMapper, liveGuideUrl } from '../adapters/live-llm-mapper.ts';
import { UI } from './i18n.ts';
import { segmentsFor, type Segment, type SegmentEvent } from './segments.ts';
import { createFailureNotice, playSentence } from './sentence.ts';
import { initialLoading, loadingStep, markSentenceStarts, type LoadingInput, type LoadingModel } from './loading.ts';
import { fmPosition, fmTicks, noticeText, startState, stationLabel, stationOrder, stepStation, tunePlan, type StationId } from './dial.ts';
import { clampLevel, intensityIntent, knobText } from './intensity.ts';
import { focusSurfaceAfter, joinLive, liveText, optionKeyIntent, routeEvents, sayText, shouldTick, type FocusHolder, type RouteCtx, type UiEffect } from './routing.ts';
import { bulletinName, parseProfile, PROFILE_KEY, profileField, serializeProfile, type Profile } from './profile.ts';
import { CREDITS } from './credits.generated.ts';
import { clearInert, CREDITS_BACKGROUND_IDS, setInertExcept } from './inert.ts';
import { soundRadar, type RadarBlip } from '../engine/radar.ts';
import {
  blipToListenerPoint, BURST_COOLDOWN_MS, cameraShake, doorways, fadeLights, fearDim, fearParams, FOV_DEG, grainFrame, idleSway, lightAlpha,
  movingIds, paintView, PAN_MS, panDoorFade, panStep, propAnchors, propPlacements, shadowFigure, SHAKE_PX, shortestDelta, staticBurst, stillTrail, STILL_TRAIL_SAMPLES,
  SWAY_PERIOD_MS, SWAY_PX, TRAIL_SPACING_MS, trailStep, walkStep, type Doorway, type Light, type Pan,
  type ShadowPlacement, type TrailPoint, type ViewScene, type Walk,
} from './visualizer.ts';
import { propFor, type PropKind } from './props.ts';
import { paintAtmosphere, paintPropUnderlay, paintScenery, type SceneryLamp, type SceneryStation } from './scenery.ts';
import { initialPhase, phaseOf, phaseStep, type PhaseInput, type PhaseModel } from './phase.ts';
import { exitButtons, knownExitsStep, noKnownExits, type KnownExits } from './exits.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const WORLDS: Record<string, World> = Object.fromEntries(
  [towerJson, mazeJson, boothJson].map((j) => { const w = parseWorld(JSON.stringify(j)); return [w.id, w]; }),
);
const worldErrors = Object.values(WORLDS).flatMap((w) => validateWorld(w));
/** The Stations in Dial order (ascending frequency, R2.1). */
const DIAL = stationOrder(Object.values(WORLDS));
let world: World = WORLDS.tower!;
const saveKey = (w: World = world) => `deadair.save.${w.id}`;
// Save-state storage. A missing or throwing localStorage never stops a start or a step: the game then runs without
// a save (R11.6, design error table). When storage works, these behave exactly like the plain calls.
function readSave(w: World): GameState | null {
  try { return loadSave(localStorage.getItem(saveKey(w)), w); } catch { return null; }
}
function writeSave(): void {
  try { localStorage.setItem(saveKey(), serializeState(s)); } catch { /* no save this session */ }
}
function dropSave(): void {
  try { localStorage.removeItem(saveKey()); } catch { /* nothing stored */ }
}
// Privacy: the Profile lives only in localStorage under PROFILE_KEY (R11.1). It is used only for the bulletin live line
// (local playback and the Caption_Area through textContent) and as initialState's playerName; it never goes into a
// URL, a request, the console, the document title or the live guide (R11.2, R11.3).
let profile: Profile = { name: null, city: null };
// A missing, throwing or unreadable localStorage, or bad stored data, leaves the field(s) not given (R11.5, R11.7-R11.10).
try { profile = parseProfile(localStorage.getItem(PROFILE_KEY)); } catch { profile = { name: null, city: null }; }

let lang: Lang = pickLang(navigator.language);
let s: GameState;
let supervisor = initialSupervisor;
/** True while a sentence plays, or while a new game's first sentence is queued (beginGame): the tick gate's
 *  `clipPlaying` (R1.9, R1.10). speak() sets it; stopSentence() clears it. */
let narrating = false;
let speechToken = 0;
/** The active speech recognition session, or null. At most one at a time (R9.1, R9.2). */
let listening: AbortController | null = null;
let voiceDisabled = false;
/** True while the Credits_Screen is open; it closes the tick gate (R13.9, R13.13). Set by openCredits, cleared by
 *  closeCredits. */
let creditsOpen = false;
/** The one tick interval of the session; 0 until the first start(). */
let tickTimer = 0;
/** The phase rule's model (phase.ts); body[data-phase] shows phaseOf(phaseModel) (dead-air-story-engine R22). */
let phaseModel: PhaseModel = initialPhase;

const mixer = new WebAudioSpatialMixer();
const narration = new ManifestNarration(() => mixer.audioContext);
mixer.setNarrationSource(narration);
const recognizer = new WebSpeechRecognizer();
const guideUrl = liveGuideUrl(); // null in Replay Mode (default): no network calls
const liveGuide = guideUrl ? new LiveLlmMapper(guideUrl) : null;

// ---------- text ----------
function ui() { return UI[lang]; }

/** Every locale-dependent text and state on the page (R8.8, R14.7). Synchronous: setLang calls it before the
 *  `set_lang` step, so the updates finish before the next Engine_Event (R14.8). Text only through textContent. */
function renderTexts(): void {
  document.documentElement.lang = lang;
  $('skip').textContent = ui().skip;
  $('notice-text').textContent = noticeText(world, lang);
  $('notice-headphones').textContent = ui().headphones;
  $('notice-voice').textContent = ui().voicePrivacy;
  $('start-binaural').textContent = ui().startBinaural;
  $('start-stereo').textContent = ui().startStereo;
  $('controls-title').textContent = ui().controlsTitle;
  $('controls-list').replaceChildren(...ui().controls.map((c) => Object.assign(document.createElement('li'), { textContent: c })));
  $('lang-en').setAttribute('aria-pressed', String(lang === 'en'));
  $('lang-es').setAttribute('aria-pressed', String(lang === 'es'));
  $('on-air-text').textContent = ui().onAir; // the Cabinet's ON AIR lamp, inside the aria-hidden top row
  $('dial-label').textContent = ui().dial;
  for (const st of DIAL) {
    $(`dial-${st.id}-text`).textContent = stationLabel(st, lang); // frequency and title (R2.1, R2.9)
    $<HTMLInputElement>(`dial-${st.id}`).checked = st.id === world.id;
  }
  showStation(); // Needle position (CSS) and body[data-station]
  $('profile-legend').textContent = ui().profileLegend;
  $('profile-help').textContent = ui().profileHelp;
  $('p-name-label').textContent = ui().nameLabel;
  $('p-city-label').textContent = ui().cityLabel;
  $('say-label').textContent = ui().sayLabel;
  $('say-send').textContent = ui().saySend;
  $('intensity-label').textContent = ui().intensity;
  const knob = $<HTMLInputElement>('intensity');
  knob.setAttribute('aria-valuetext', knobText(clampLevel(Number(knob.value)), lang)); // level kept (R4.6, R4.12)
  $('btn-lang').textContent = ui().lang;
  $('btn-talk').textContent = ui().talk;
  $('btn-help').textContent = ui().help;
  $('btn-repeat').textContent = ui().repeat;
  $('btn-credits-radio').textContent = ui().credits;
  // Control_Pad (R6.6): the group label and the six Navigation_Button labels.
  $('pad-label').textContent = ui().move;
  $('pad-forward').textContent = ui().navForward;
  $('pad-left').textContent = ui().navLeft;
  $('pad-act').textContent = ui().navAct;
  $('pad-right').textContent = ui().navRight;
  $('pad-back').textContent = ui().navBack;
  // Short visible word so the key fits one line at 390 px; the accessible name starts with it (WCAG 2.5.3).
  $('pad-listen').textContent = ui().navListenShort;
  $('pad-listen').setAttribute('aria-label', ui().navListen);
  // Exit_Buttons (R7.6): the group label, then the buttons again so their labels follow the locale.
  $('exits-label').textContent = ui().waysYouKnow;
  renderExits();
  $('btn-credits-notice').textContent = ui().credits;
  $('btn-retry').textContent = ui().retry;
  $('surface').setAttribute('aria-label', ui().surface);
  // Credits_Screen: the Credit_Line, copyright, license name and voice rows stay as written in NOTICE and
  // THIRD_PARTY.md (English, R13.10); the labels follow the locale.
  $('credits-title').textContent = ui().creditsTitle;
  $('credits-line').textContent = CREDITS.creditLine;
  const repo = $<HTMLAnchorElement>('credits-repo');
  repo.textContent = ui().creditsRepo;
  repo.href = CREDITS.repositoryUrl; // the only URL main.ts writes; a constant, never Game_Text (R12.1, R12.8)
  $('credits-copyright').textContent = CREDITS.copyright;
  $('credits-license-label').textContent = ui().creditsLicense;
  $('credits-license-name').textContent = CREDITS.license;
  $('credits-voices-title').textContent = ui().creditsVoices;
  $('credits-voices').replaceChildren(
    ...CREDITS.voices.map((v) => Object.assign(document.createElement('li'), { textContent: `${v.asset}: ${v.license}`, lang: 'en' })),
  );
  $('credits-close').textContent = ui().close;
}

// ---------- body attributes for CSS (dead-air-story-engine R22) ----------
/** Writes one data-* attribute only when its value changes. */
function setData(el: HTMLElement, key: 'phase' | 'intensity' | 'station', value: string): void {
  if (el.dataset[key] !== value) el.dataset[key] = value;
}
/** body[data-phase]: the one phase the rule in phase.ts gives. The only writer of data-phase (R22.1, R22.12). */
function showPhase(): void {
  setData(document.body, 'phase', phaseOf(phaseModel));
}
/** One input to the phase rule, then its result on body. main.ts decides no phase itself (R22.12). */
function feedPhase(input: PhaseInput): void {
  phaseModel = phaseStep(phaseModel, input);
  showPhase();
}
/** body[data-intensity]: the game state's Intensity, or the knob's level before a game state exists (R22.11). */
function showIntensity(): void {
  setData(document.body, 'intensity', String(s ? s.intensity : clampLevel(Number($<HTMLInputElement>('intensity').value))));
}
/** The selected Station on the Dial (the Needle's CSS hook) and on body, written together so they match (R22.11). */
function showStation(): void {
  setData(document.querySelector<HTMLElement>('fieldset.dial')!, 'station', world.id);
  setData(document.body, 'station', world.id);
}

// ---------- FM_Scale (radio-visual-polish R4.1, R4.3; design D1) ----------
/** The only attributes buildFmScale sets: geometry, the class and the pip's Station. Never `style` (R2.3). */
type FmAttr = 'class' | 'x1' | 'x2' | 'y1' | 'y2' | 'x' | 'y' | 'text-anchor' | 'cx' | 'cy' | 'r' | 'data-station';
/** A track position as an SVG percentage: fmPosition × 100 to two decimals, the same values as the Needle rules in
 *  style.css, so a Station's pip sits exactly under the Needle. */
const fmPercent = (mhz: number): string => `${(fmPosition(mhz) * 100).toFixed(2)}%`;
/** Builds the FM_Scale once at boot: one <line> per fmTicks() entry (a major tick runs longer), one <text> numeral per
 *  labelled tick (anchored at its own end of the track at 88 and 108, centred otherwise) and one <circle> pip per Dial
 *  Station at its frequency. Children take the namespace of #fm-scale itself, which the HTML parser put in the SVG
 *  namespace, so no namespace URL appears in the source. Numerals are written with textContent (R2.4). The scale sits
 *  in the aria-hidden Dial_Window and only repeats what the checked radio reports (R4.8). A missing #fm-scale draws
 *  nothing; the game does not need it. */
function buildFmScale(): void {
  const svg = document.getElementById('fm-scale');
  const ns = svg?.namespaceURI ?? null;
  if (!svg || ns === null) return;
  const make = (tag: 'line' | 'text' | 'circle', attrs: Partial<Record<FmAttr, string>>): Element => {
    const el = document.createElementNS(ns, tag);
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    return el;
  };
  const parts: Element[] = [];
  for (const t of fmTicks()) {
    const x = fmPercent(t.mhz);
    parts.push(make('line', { class: t.major ? 'fm-tick major' : 'fm-tick', x1: x, x2: x, y1: '38%', y2: t.major ? '66%' : '58%' }));
    if (t.label === null) continue;
    const at = fmPosition(t.mhz);
    const num = make('text', { class: 'fm-num', x, y: '26%', 'text-anchor': at === 0 ? 'start' : at === 1 ? 'end' : 'middle' });
    num.textContent = t.label;
    parts.push(num);
  }
  for (const st of DIAL) parts.push(make('circle', { class: 'fm-pip', 'data-station': st.id, cx: fmPercent(st.dial), cy: '82%', r: '4' }));
  svg.replaceChildren(...parts);
}

// ---------- Live_Region ----------
/** Last text written to #status, so an identical text is still announced again (R8.12). */
let liveLast = '';
/** The only writer of #status, the single polite Live_Region (R8.2, R8.12). */
function announce(text: string): void {
  liveLast = liveText(liveLast, text);
  $('status').textContent = liveLast;
}
/** A system message that has no caption (radio-visual-polish R14.1, design D5): the Live_Region announces it through
 *  announce(), and #sysline (aria-hidden, not live) shows it to sighted players, since #status is hidden from sight.
 *  Used for micOn, micOff, micDenied, noVoice, the loading text, tuneFailed and audioFailed. Never used for
 *  narration, hint or bulletin text, which only #caption shows. */
function announceSystem(text: string): void {
  announce(text);
  $('sysline').textContent = text;
}

// ---------- speech queue ----------
// Line_Id -> text for every clip the game can speak: world clips, system lines and exit labels.
const TEXTS: ReadonlyMap<string, string> = new Map(
  lineCatalog(Object.values(WORLDS), systemLinesJson as unknown as SystemLinesFile).map((l) => [l.id, l.text] as [string, string]),
);

/** Segments of one engine event (or the touch-choices notice) in the current state. */
function segmentsOf(e: SegmentEvent): Segment[] {
  return segmentsFor(e, { world, node: world.nodes[s.nodeId]!, lang: s.lang, texts: TEXTS, liveName: bulletinName(profile, ui()) });
}

/** The segment groups of the last speak() call, one per Narration_Sentence; Retry replays them (R3.10). */
let lastSentence: readonly (readonly Segment[])[] = [];
// R13.7: announce once from the first missing clip until Retry.
const failure = createFailureNotice({
  announce: announceSystem, // audioFailed has no caption of its own (D5)
  message: () => ui().audioFailed,
  get retry() { return $('btn-retry'); },
});
/** True from a Retry click until the next clip starts; that clip's onStart hides the Retry button (R3.10). */
let retryPending = false;

// ---------- Loading_State ----------
let loading: LoadingModel = initialLoading;
/** The watched playNarration call that is still loading: its id and its sentence's speechToken. Cleared when the
 *  call starts or returns. A call that was stopped (a newer sentence, push-to-talk, a Station switch) is no longer
 *  waited on, so its timer plays no static (R3.1 (d)). */
let waiting: { id: number; token: number } | null = null;

/** Sends one input to loading.ts and runs its effects. This is the only path to the Static_Cue (R3.1, R3.13) and to
 *  the loading text (R3.3 to R3.6). `label` is the selected Station's label: on a Station switch it goes in front of
 *  the loading text, so the single Live_Region carries both (R2.9, R3.3). Returns the `watch_id`, or 0 when none. */
function feedLoading(input: LoadingInput, label: string | null = null): number {
  const r = loadingStep(loading, input);
  loading = r.model;
  let watchId = 0;
  for (const fx of r.effects) {
    switch (fx.kind) {
      case 'play_static': mixer.playCue('ui/static'); feedPhase({ kind: 'loading_started' }); break;
      case 'loading_text':
        announceSystem(label === null ? ui().tuning : `${label}. ${ui().tuning}`);
        feedPhase({ kind: 'loading_started' }); // R22.3
        break;
      case 'arm_timer': {
        const id = fx.id;
        window.setTimeout(() => {
          if (waiting !== null && waiting.id === id && waiting.token === speechToken) feedLoading({ kind: 'delay500', id });
        }, fx.ms);
        break;
      }
      case 'watch_id': watchId = fx.id; break;
    }
  }
  return watchId;
}
/** Waits `ms`, ending early when a newer sentence starts. Gives a caption without audio time to be read. */
function readPause(ms: number, token: number): Promise<void> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const tick = () => (token !== speechToken || performance.now() - t0 >= ms ? resolve() : void window.setTimeout(tick, 100));
    tick();
  });
}

/** onStart for every clip: the first clip that starts after Retry hides the Retry button (R3.10). A clip of the
 *  speech `token`, while it is the current one, is `clip_started` for the phase rule (R22.4). */
function clipStarted(onStart: () => void, token: number): () => void {
  return () => {
    if (retryPending) { retryPending = false; failure.reset(); }
    if (token === speechToken) feedPhase({ kind: 'clip_started' });
    onStart();
  };
}

/** The first playNarration call of a Narration_Sentence, watched by loading.ts: `sentence_start` arms the 500 ms
 *  timer, then `started` on onStart or `missing` on a missing result ends the Loading_State (R3.1 (d), R3.4, R3.7).
 *  A missing result goes to loading.ts and the failure notice only; it never calls step (R3.9). */
async function playWatched(ref: string, l: Lang, text: string, onStart: () => void, token: number): Promise<'played' | 'missing'> {
  const id = feedLoading({ kind: 'sentence_start' });
  waiting = { id, token };
  const settle = (): void => { if (waiting?.id === id) waiting = null; };
  const result = await mixer.playNarration(ref, l, text, clipStarted(() => {
    settle();
    feedLoading({ kind: 'started', id });
    onStart();
  }, token));
  settle();
  if (result === 'missing') feedLoading({ kind: 'missing', id });
  return result;
}

/** Plays one segment group per Narration_Sentence (one per `speak` effect), in order (see sentence.ts). Only the
 *  first segment of each group is watched by loading.ts; later segments go straight to the Mixer, so nothing starts
 *  a Loading_State or a Static_Cue between segments of one sentence (R3.14). Returns false when cut short. */
async function speak(groups: readonly (readonly Segment[])[]): Promise<boolean> {
  const token = ++speechToken;
  mixer.stopNarration();
  lastSentence = groups;
  const marked = markSentenceStarts(groups);
  narrating = marked.length > 0;
  // A new sentence starts: an old system message must not sit under its caption (D5). A call with nothing to say
  // starts no sentence and leaves the message, as it leaves the caption.
  if (narrating) $('sysline').textContent = '';
  let call = 0; // playSentence calls playNarration once per segment, in order, so call k is segment k
  const done = await playSentence(marked.map((m) => m.item), s.lang, {
    playNarration: (ref, l, text, onStart) =>
      marked[call++]?.first === true
        ? playWatched(ref, l, text, onStart, token)
        : mixer.playNarration(ref, l, text, clipStarted(onStart, token)),
    caption: $('caption'),
    isCurrent: () => token === speechToken,
    onMissing: () => {
      if (token === speechToken) feedPhase({ kind: 'clip_missing' }); // no sound for this segment (R22.4)
      failure.onMissing();
    },
    pause: (ms) => readPause(ms, token),
  });
  if (done) narrating = false;
  // The speech played to its end. A speech that a newer one replaced sends nothing, so the phase holds (R22.5).
  if (done && token === speechToken) feedPhase({ kind: 'audio_idle' });
  return done;
}

/** Stops the playing clip and its sentence when no new sentence follows at once (push-to-talk, a Station switch).
 *  No clip plays afterwards, so the tick gate opens again instead of waiting for a sentence that was cut short
 *  (R1.9, R1.10, R9.11). */
function stopSentence(): void {
  mixer.stopNarration();
  speechToken++;
  narrating = false;
  feedPhase({ kind: 'audio_idle' }); // nothing plays and nothing is requested (R22.3, R22.4)
}

/** Retry (R3.1 (c), R3.10): reload the Manifest, start the Retry Loading_State with its static, then replay the
 *  last sentence in the current locale. The Retry button stays shown until a clip starts (clipStarted). */
async function retryAudio(): Promise<void> {
  const reloaded = narration.reload();
  feedLoading({ kind: 'trigger', reason: 'retry' });
  retryPending = true;
  await reloaded;
  $('surface').focus({ preventScroll: true });
  void speak(lastSentence);
}

// ---------- effects ----------
function exitLabel(exitId: string): string {
  const e = world.nodes[s.nodeId]!.exits.find((x) => x.id === exitId);
  return e?.phrases[s.lang][0] ?? exitId;
}

/** The Known_Exit set of the current node (D6). Reset by beginGame and restart; folded in run() from s.events only,
 *  so the touch-choices offer that talk() builds after repeated misses is not counted. */
let known: KnownExits = noKnownExits(world.id, world.startNodeId);

/** Rebuilds the Exit_Buttons from exitButtons(): one native button per model in its direction cell, the label with
 *  textContent, and for a locked exit a decorative .lock-mark padlock and the visible word in .lock-word. A locked
 *  button gets aria-label "<label>, <locked>", so the name is exact (no stray space from the block-level parts) and
 *  starts with the visible label; the button stays operable (R7.8). A click sends one { type: 'go', exitId } through
 *  apply (R7.7). No announce (R7.9). */
function renderExits(): void {
  const cells = new Map<string, HTMLElement>();
  for (const cell of document.querySelectorAll<HTMLElement>('#exits .exit-cell[data-dir]')) {
    cell.replaceChildren();
    cells.set(cell.dataset.dir ?? '', cell);
  }
  if (!s) return;
  const node = world.nodes[s.nodeId];
  if (!node) return;
  for (const m of exitButtons(node, known, s)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'key exit';
    const label = document.createElement('span');
    label.className = 'exit-label';
    label.textContent = m.label;
    b.append(label);
    if (m.locked) {
      const mark = document.createElement('span');
      mark.className = 'lock-mark';
      mark.setAttribute('aria-hidden', 'true');
      const word = document.createElement('span');
      word.className = 'lock-word';
      word.textContent = ui().lockedWord;
      b.append(mark, word);
      b.setAttribute('aria-label', `${m.label}${ui().lockedSuffix}`);
    }
    b.addEventListener('click', () => apply({ type: 'go', exitId: m.exitId }));
    cells.get(m.direction)?.append(b);
  }
}

/** exitIds of the visible Option_List, in button order (number keys, R8.10). Empty when no Option_List is shown. */
let shownOptions: string[] = [];
/** True while #options holds the end screen instead of an Option_List. */
let endShown = false;

function hideOptions(): void {
  $('options').hidden = true;
  shownOptions = [];
  endShown = false;
}

/** One native numbered button per item, in order; labels come from routing.ts and are written with textContent
 *  (R8.4, R8.11, R12.6). */
function showOptions(items: Extract<UiEffect, { kind: 'options' }>['items']): void {
  const box = $('options');
  box.replaceChildren(
    ...items.map((it) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = it.label;
      b.addEventListener('click', () => apply({ type: 'go', exitId: it.exitId }));
      return b;
    }),
  );
  shownOptions = items.map((it) => it.exitId);
  endShown = false;
  box.hidden = items.length === 0;
}

/** End screen in #options (R2.11): "Tune to <next Station>" and "Play again", both native buttons. Removes the save.
 *  Focus stays where it is (provisional, Open Question 13). */
function showEnd(next: StationId): void {
  dropSave();
  const st = DIAL.find((x) => x.id === next);
  const tuneBtn = document.createElement('button');
  tuneBtn.type = 'button';
  tuneBtn.textContent = `${ui().nextStation} ${st ? stationLabel(st, lang) : next}`;
  tuneBtn.addEventListener('click', () => void tune(next));
  const again = document.createElement('button');
  again.type = 'button';
  again.textContent = ui().again;
  again.addEventListener('click', restart);
  const box = $('options');
  box.replaceChildren(tuneBtn, again);
  shownOptions = [];
  endShown = true;
  box.hidden = false;
}

/** Cleanup of the running lock_open flourish, or null when none runs. */
let endFlourish: (() => void) | null = null;
/** lock_open (R7.5): the CSS `.flourish` keyframe on the tube glow, one rise and one return in 800 ms. The class is
 *  removed on animationend, or after 1 s when no animation runs (Reduced_Motion). A flourish that is still running
 *  is not restarted, so two lock_open events never give a second rise. */
function flourish(): void {
  const glow = document.querySelector<HTMLElement>('#surface .glow');
  if (!glow || endFlourish) return;
  let timer = 0;
  const done = (): void => {
    window.clearTimeout(timer);
    glow.removeEventListener('animationend', done);
    glow.classList.remove('flourish');
    endFlourish = null;
  };
  glow.addEventListener('animationend', done);
  timer = window.setTimeout(done, 1000);
  endFlourish = done;
  glow.classList.add('flourish');
}

/** show_menu (R2.10): show the Dial and focus the checked Station radio. Returns true when focus moved there. */
function showMenu(): boolean {
  const dial = document.querySelector<HTMLFieldSetElement>('fieldset.dial');
  if (!dial) return false;
  dial.hidden = false;
  const radio = dial.querySelector<HTMLInputElement>('input[name="station"]:checked') ?? document.getElementById(`dial-${world.id}`);
  radio?.focus();
  return radio !== null && document.activeElement === radio;
}

function syncScene(): void {
  const node = world.nodes[s.nodeId]!;
  mixer.setListener(node.position, s.facingDeg);
  const bed = node.ambienceRef
    ? [{ id: 'bed', soundRef: node.ambienceRef, position: { x: node.position.x, y: node.position.y + 2, z: node.position.z }, loop: true, gain: 0.25, refDistance: 4, rolloff: 0.5 }]
    : [];
  mixer.setSources([...bed, ...node.sources]);
}

/** Context for routeEvents: texts in the state's locale, the next Station on the Dial for the end screen (R2.11). */
function routeCtx(): RouteCtx {
  return { lang: s.lang, ui: UI[s.lang], exitLabel, nextStation: stepStation(DIAL, world.id, 1) };
}

/** Interprets the effects in order (R1.4, R1.12), with every `live` text of the batch in one Live_Region write.
 *  Returns one segment group per `speak` effect and whether a `show_menu` effect put focus on the Dial. Decides
 *  nothing about the game. */
function interpret(effects: readonly UiEffect[]): { groups: Segment[][]; menuFocused: boolean } {
  const groups: Segment[][] = [];
  const live: string[] = [];
  let menuFocused = false;
  for (const fx of effects) {
    switch (fx.kind) {
      case 'sync_scene': syncScene(); break; // before the next effect (R1.12)
      case 'speak': groups.push(segmentsOf(fx.event)); break;
      case 'live': live.push(fx.text); break; // written once, below
      case 'cue': mixer.playCue(fx.cue); break;
      case 'options': showOptions(fx.items); break;
      case 'flourish': flourish(); break;
      case 'show_menu': menuFocused = showMenu(); break;
      case 'end': showEnd(fx.next); feedPhase({ kind: 'ending' }); break; // R22.8
    }
  }
  // One write, the texts joined in s.events order (R8.3, R8.6). A write per text replaced each one with the next in
  // the same task, and a screen reader reads only what the region holds afterwards (the lock's solved line was lost
  // under the ending's text). A delayed second write was not used: no delay is known to be long enough, because when
  // a polite region is read depends on the screen reader and on what it is saying, and the next step could still
  // overwrite a text that waits. announce() keeps the re-announce of an identical text (R8.12).
  const text = joinLive(live);
  if (text !== null) announce(text);
  return { groups, menuFocused };
}

/** Engine_Events through routeEvents (unknown kinds skipped, R1.13), then the sentence. Returns true when a
 *  show_menu effect moved focus to the Dial, so apply() leaves it there (R2.10). */
function run(events: readonly EngineEvent[]): boolean {
  hideOptions();
  const knownBefore = known; // the doorway set shown before a turn is drawn from it during the Pan (design D14)
  known = knownExitsStep(known, world.id, s.nodeId, events); // Engine_Events only (D6, R7.1, R7.3)
  renderExits();
  scareStep(events); // before viewStep, which moves viewNodeId to the new node (20.13, 20.14)
  viewStep(knownBefore); // a turn starts a Pan, a walk a Walk_Motion (19.12, 19.13)
  const effects = routeEvents(events, routeCtx());
  const { groups, menuFocused } = interpret(effects);
  const endCaption = effects.some((fx) => fx.kind === 'end') ? ui().ending : null;
  void speak(groups).then((done) => {
    if (done && endCaption) $('caption').textContent = endCaption;
  });
  return menuFocused;
}

/** Where keyboard focus is now, for the focus rule (R8.5). An element that is hidden or no longer in the document
 *  holds no focus (for example an Option_List button that the step just replaced). */
function focusHolder(): FocusHolder {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement) || !el.isConnected || el.closest('[hidden]')) return 'other';
  if (el.closest('#surface')) return 'surface';
  if (el.closest('#credits')) return 'credits';
  if (el.closest('#say-form')) return 'say';
  if (el.closest('#options')) return endShown ? 'end' : 'options';
  return 'other';
}

/** How apply() treats focus. `byPlayer` is false only for the timer's tick. `moveFocus` is false for a step the
 *  Radio_UI sends itself after a Station switch, so focus stays where it is (on the Dial, R2.3, R2.4), and for an
 *  Intensity_Knob change, so focus stays on the knob and the next arrow key steps it again (R4.7, R8.5). */
interface ApplyOptions { byPlayer?: boolean; moveFocus?: boolean }

/** One Intent, one step (R1.1, R1.4). Player actions move focus by the focus rule (R8.5). */
function apply(intent: Intent, { byPlayer = true, moveFocus = true }: ApplyOptions = {}): void {
  if (intent.type !== 'tick') mixer.stopNarration();
  s = step(world, s, intent);
  showIntensity(); // set_intensity, or a restored level (R22.11)
  // A step that changed the locale (for example the player said "español") updates every locale text before its
  // events are interpreted (R14.7, R14.8). setLang already did this for its own set_lang step.
  if (s.lang !== lang) { lang = s.lang; renderTexts(); }
  if (!s.ended) writeSave();
  // A tick with no Engine_Events leaves the page as it is: the Option_List stays shown for its number keys, and
  // the last sentence stays the one Retry replays. Ticks never move focus (R8.5).
  if (intent.type === 'tick' && s.events.length === 0) return;
  const menuFocused = run(s.events);
  // Reduced_Motion on: one still First_Person_View snapshot for the new state, after run() has folded the Known_Exit
  // set and the view state. Off: the frame loop reads `s` by itself (19.16, R7.2).
  if (intent.type !== 'tick') syncRadar();
  if (moveFocus && !menuFocused && focusSurfaceAfter(intent.type, focusHolder(), byPlayer)) $('surface').focus({ preventScroll: true });
}

/** Bumped by every game start, Station selection and restart. A delayed first step or a tune that a newer
 *  selection replaced checks it and does nothing. */
let gameToken = 0;

/** Starts a Station's game (R1.5, R1.7, R2.7): `s` from startState, then the knob from `s.intensity` before any
 *  narration (R4.2, R4.5, R4.10). Used by start() and tune(); the knob level is never copied into this state (R4.11). */
function beginGame(w: World, saved: GameState | null): void {
  world = w;
  s = startState(w, saved, lang, profile.name);
  known = noKnownExits(w.id, s.nodeId); // a new game names no exit yet (R7.3)
  renderExits();
  $<HTMLInputElement>('intensity').value = String(s.intensity);
  // start() and tune() play the first sentence after a short delay. Until speak() takes over, the tick gate treats
  // it as playing: a tick now would replace s.events before the player hears them (R1.9, R1.10).
  narrating = true;
  feedPhase({ kind: 'game_started' }); // a new game has not ended (R22.8)
  showIntensity();
}

/** The tick gate inputs right now (R1.9, R1.10, R13.9, R13.13). */
function tickDue(): boolean {
  const hasState = Boolean(s);
  return shouldTick({
    radioShown: !$('radio').hidden,
    clipPlaying: narrating,
    noticeOpen: !$('notice').hidden,
    creditsOpen,
    listening: listening !== null,
    hasState,
    ended: hasState && s.ended !== null,
  });
}

/** The only path that copies the knob level into a starting state (R1.6, R4.11). */
function restart(): void {
  dropSave();
  gameToken++;
  const level = clampLevel(Number($<HTMLInputElement>('intensity').value));
  s = { ...initialState(world, lang, profile.name), intensity: level };
  known = noKnownExits(world.id, s.nodeId); // run() below folds the first scene's events into it (R7.3)
  arrivalFacingDeg = s.facingDeg; // a restart takes in the start node, also when the view already held it (20.31)
  feedPhase({ kind: 'game_started' }); // Play again (R22.8)
  showIntensity();
  run(s.events);
  syncRadar(); // Reduced_Motion: the still frame shows the new game's first scene, with its Known_Exits (19.16)
  $('surface').focus();
}

// ---------- Visualizer: the First_Person_View (Requirement 19, D11) ----------
/** Largest frame interval given to fadeLights and trailStep. After a long gap (a background tab, a slow frame) a
 *  light's brightness still changes by at most MAX_FRAME_MS / FADE_MS in one frame, so nothing jumps (R5.7, R7.4). */
const MAX_FRAME_MS = 100;
/** Reduced_Motion as the browser reports it. Off where matchMedia is missing (the CSS media query still applies). */
let reducedMotion = false;

/** View state (design "Frame loop"). Times are performance.now() milliseconds, the clock of requestAnimationFrame.
 *  A start time of -Infinity means "at rest": panStep then gives toDeg and walkStep the end state. */
let pan: Pan & { startMs: number } = { fromDeg: 0, toDeg: 0, startMs: -Infinity };
let walk: Walk & { startMs: number } = { startT: 0, startMs: -Infinity };
/** The doorway set shown before the current Pan, at the true facing it was built for, and its node (design D14). The
 *  painter draws it rotated with the view for the first half of the Pan, then cross-fades to the new set. */
let panOld: { nodeId: string | null; facingDeg: number; doors: Doorway[] } = { nodeId: null, facingDeg: 0, doors: [] };
/** The drawn Sound_Lights, fadeLights' `prev`, and the Trail in Listener_Space. Emptied on a walk, on a Station change
 *  and when the canvas is cleared; the Trail also on a turn (19.11, requirements "Resolved during analysis" item 18). */
let lights: Light[] = [];
let trail: TrailPoint[] = [];
/** The `nodeId` and `facingDeg` the view last took in; run() compares the new state with them. */
let viewNodeId: string | null = null;
let viewFacingDeg = 0;
/** The Arrival_Facing (20.31): s.facingDeg when the view took in the current node. Set by resetView (boot, Station
 *  change, canvas cleared), by restart and by viewStep on a nodeId change, Reduced_Motion too; a turn does not change
 *  it, so the room carousel turns with the room on a Pan (20.30). */
let arrivalFacingDeg = 0;
/** Static_Burst and Camera_Shake starts, and the last burst for the cooldown (20.13 to 20.15, design "Frame loop
 *  changes"). -Infinity means none: staticBurst and cameraShake give their rest value for a non-finite elapsed time. */
let burstStartMs = -Infinity;
let burstLastMs = -Infinity;
let shakeStartMs = -Infinity;
/** The Idle_Sway clock in ms, in [0, SWAY_PERIOD_MS): advanced each motion frame at the Fear_Level's rate. */
let swayClockMs = 0;

/** True when the step's Engine_Events hold a Lock_Fail (a `play_cue` of `locked` or `gesture_fail`) or a Scare (a
 *  `bulletin`, or a `set_scene` to a node of intensity 3 or of higher intensity than the node the view held before
 *  the step). Reads `s.events`-derived events, `world` and `viewNodeId` only (20.13, 20.20). */
function isScareOrLockFail(events: readonly EngineEvent[]): boolean {
  const before = viewNodeId === null ? undefined : world.nodes[viewNodeId];
  return events.some((e) => {
    if (e.kind === 'play_cue') return e.cue === 'locked' || e.cue === 'gesture_fail';
    if (e.kind === 'bulletin') return true;
    if (e.kind !== 'set_scene') return false;
    const to = world.nodes[e.nodeId];
    if (!to) return false;
    return to.intensity === 3 || (before !== undefined && to.intensity > before.intensity);
  });
}

/** Called by run() before viewStep: on a Scare or Lock_Fail, with motion on and at least BURST_COOLDOWN_MS since the
 *  last burst, starts one Static_Burst and one Camera_Shake (20.13, 20.14). Under Reduced_Motion none starts (20.17). */
function scareStep(events: readonly EngineEvent[]): void {
  if (!s || reducedMotion || !isScareOrLockFail(events)) return;
  const now = performance.now();
  if (now - burstLastMs < BURST_COOLDOWN_MS) return;
  burstStartMs = now;
  burstLastMs = now;
  shakeStartMs = now;
}

/** Blip id → Prop_Kind from the Prop_Table, built from the frame's one soundRadar result (20.3, 20.20). */
function blipProps(blips: readonly RadarBlip[]): Map<string, PropKind> {
  const out = new Map<string, PropKind>();
  for (const b of blips) out.set(b.id, propFor(b.soundRef).kind);
  return out;
}

/** Puts the view at rest on the current state: no Pan, no Walk_Motion, no light and no Trail. */
function resetView(): void {
  lights = [];
  trail = [];
  viewNodeId = s ? s.nodeId : null;
  viewFacingDeg = s ? s.facingDeg : 0;
  arrivalFacingDeg = viewFacingDeg;
  pan = { fromDeg: viewFacingDeg, toDeg: viewFacingDeg, startMs: -Infinity };
  walk = { startT: 0, startMs: -Infinity };
  panOld = { nodeId: null, facingDeg: viewFacingDeg, doors: [] };
  burstStartMs = -Infinity; // burstLastMs is kept, so the cooldown still holds (20.14)
  shakeStartMs = -Infinity;
}

/** Called by run() after each step: a new `facingDeg` starts a Pan from the current Shown_Facing and empties the Trail
 *  (19.12); a new `nodeId` starts a Walk_Motion, continuing from the current `t` if one is running, and empties the
 *  Trail and the lights (19.13). Under Reduced_Motion the view goes straight to rest (19.16). Reads `s` and
 *  `knownBefore`, the Known_Exit set before this step, which gives the old doorway set of a Pan (design D14). */
function viewStep(knownBefore: KnownExits): void {
  if (!s) return;
  const now = performance.now();
  const sameNode = s.nodeId === viewNodeId;
  if (!sameNode) {
    const cur = walkStep(walk, now - walk.startMs);
    walk = reducedMotion ? { startT: 0, startMs: -Infinity } : { startT: cur.t < 1 ? cur.t : 0, startMs: now };
    lights = [];
    trail = [];
    viewNodeId = s.nodeId;
    arrivalFacingDeg = s.facingDeg; // also under Reduced_Motion (20.31)
  }
  if (s.facingDeg !== viewFacingDeg) {
    const elapsed = now - pan.startMs;
    const shown = panStep(pan, elapsed);
    // The old set is the one that dominated the last frame: during the first part of a running Pan that is still the
    // previous Pan's old set; otherwise the set at the previous true facing. A walk in the same step gives none.
    const prev = panDoorFade(elapsed);
    const node = world.nodes[s.nodeId];
    if (!sameNode || !node || reducedMotion) panOld = { nodeId: null, facingDeg: s.facingDeg, doors: [] };
    else if (!(prev.oldAlpha > prev.newAlpha && panOld.nodeId === s.nodeId)) {
      panOld = { nodeId: s.nodeId, facingDeg: viewFacingDeg, doors: doorways(node, knownBefore, viewFacingDeg) };
    }
    pan = reducedMotion ? { fromDeg: s.facingDeg, toDeg: s.facingDeg, startMs: -Infinity } : { fromDeg: shown, toDeg: s.facingDeg, startMs: now };
    trail = [];
    viewFacingDeg = s.facingDeg;
  }
}

/** The pending animation frame, or 0 while the loop is stopped. At most one is pending at a time, so soundRadar runs
 *  at most once per frame (19.17, R9.6). */
let radarFrameId = 0;
/** Timestamp of the previous animated frame, or null on the first frame after the loop starts. */
let radarLastMs: number | null = null;
interface RadarSurface { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D }
/** The radar canvas and its 2D context, looked up once; null when either is missing (then nothing is drawn). */
let radarGfx: RadarSurface | null | undefined;

function radarSurface(): RadarSurface | null {
  if (radarGfx === undefined) {
    const canvas = document.querySelector<HTMLCanvasElement>('#surface canvas.radar');
    let g: CanvasRenderingContext2D | null;
    try { g = canvas?.getContext('2d') ?? null; } catch { g = null; }
    radarGfx = canvas && g ? { canvas, g } : null;
  }
  return radarGfx;
}

/** True while the Visualizer may call soundRadar: a game state exists, the radio is shown, and the Notice_Screen and
 *  the Credits_Screen are closed (R5.1, R5.9). */
function radarLive(): boolean {
  return Boolean(s) && !$('radio').hidden && $('notice').hidden && !creditsOpen;
}

/** window.devicePixelRatio, or 1 when it is not a positive finite number. */
function pixelRatio(): number {
  const ratio = window.devicePixelRatio;
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
}

/** Sets the canvas backing store to its shown size in device pixels, through the `width` and `height` properties only:
 *  no style attribute, which the CSP forbids (R12.4). Setting them clears the canvas, so only a real change sets them. */
function sizeRadar(canvas: HTMLCanvasElement): void {
  const dpr = pixelRatio();
  const w = Math.round(canvas.clientWidth * dpr);
  const h = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
}

/** One target Sound_Light per Blip with a finite Listener_Space point, at its lightAlpha (19.8, 19.9). */
function blipLights(blips: readonly RadarBlip[]): Light[] {
  const out: Light[] = [];
  for (const b of blips) {
    const p = blipToListenerPoint(b);
    if (p) out.push({ id: b.id, p, distance: b.distance, alpha: lightAlpha(b.gain, b.distance), moving: b.moving });
  }
  return out;
}

// ---------- Lit_Scenery (radio-visual-polish Requirement 21; design D20) ----------
/** The one offscreen canvas: made in script, never attached to the DOM (19.1). */
let sceneryCanvas: HTMLCanvasElement | null = null;
let sceneryKey = '';
/** Prop kinds whose anchor lights the room (21.14), and the one that lights it red. */
const LAMP_KINDS: ReadonlySet<string> = new Set(['lampBuzz', 'onAir', 'tv', 'elevator', 'chime', 'phone']);

/** The lamps of this frame: the anchors of the current lights whose Prop_Kind lights the room, in the true-facing
 *  Listener_Space. A fixed-yaw anchor is turned back by the yaw offset, the inverse of what projectPoint applies. */
function sceneryLamps(props: ReadonlyMap<string, PropKind>, yawOffsetDeg: number): SceneryLamp[] {
  const d = (yawOffsetDeg * Math.PI) / 180;
  const out: SceneryLamp[] = [];
  for (const a of propAnchors(lights, props, s.facingDeg, arrivalFacingDeg)) {
    if (!LAMP_KINDS.has(a.kind)) continue;
    const p = a.fixedYaw
      ? { x: a.p.x * Math.cos(d) - a.p.z * Math.sin(d), y: a.p.y, z: a.p.x * Math.sin(d) + a.p.z * Math.cos(d) }
      : a.p;
    out.push({ p, danger: a.kind === 'onAir', gain: a.alpha });
  }
  return out;
}

/** The floor number a Tower node id gives ('f3_landing' is 3), or null. */
function floorOfNode(id: string): number | null {
  const m = /^f(\d+)_/.exec(id);
  return m ? Number(m[1]) : null;
}

/** Repaints the offscreen scenery only when its inputs change (21.13), then returns it. */
function scenerySurface(
  width: number, height: number, dpr: number, yawOffsetDeg: number, fearLevel: number, fogPow: number,
  doors: readonly Doorway[], lamps: readonly SceneryLamp[], coarse: boolean, carousel: boolean, shadow: ShadowPlacement | null,
): { canvas: HTMLCanvasElement; margin: number } | null {
  const margin = Math.ceil((SWAY_PX + SHAKE_PX) * dpr);
  if (!sceneryCanvas) sceneryCanvas = document.createElement('canvas');
  const sc = sceneryCanvas;
  const w = width + 2 * margin;
  const h = height + 2 * margin;
  const station = document.body.dataset.station ?? '';
  const q = (v: number): number => Math.round(v * 4) / 4;
  const key = [
    s.nodeId, s.facingDeg, yawOffsetDeg.toFixed(2), w, h, dpr, fearLevel, station, coarse ? 1 : 0, carousel ? 1 : 0, shadow ? `${shadow.side}${shadow.xFrac.toFixed(3)}` : '-',
    doors.map((d) => `${d.dir}${d.slot}/${d.of}`).join(','),
    lamps.map((l) => `${l.p.x.toFixed(2)},${l.p.y.toFixed(2)},${l.p.z.toFixed(2)},${l.danger ? 1 : 0},${q(l.gain)}`).join(';'),
  ].join('|');
  if (sc.width !== w) sc.width = w;
  if (sc.height !== h) sc.height = h;
  if (key !== sceneryKey) {
    const og = sc.getContext('2d');
    if (!og) return null;
    og.setTransform(1, 0, 0, 1, margin, margin);
    paintScenery(og, width, height, {
      view: { width, height, fovDeg: FOV_DEG, yawOffsetDeg, swayX: 0, swayY: 0 },
      doorways: doors, fogPow, lamps, coarse, dpr, carousel, shadow, floor: floorOfNode(s.nodeId),
      station: station === 'tower' || station === 'maze' || station === 'booth' ? (station as SceneryStation) : null,
    });
    sceneryKey = key;
  }
  return { canvas: sc, margin };
}

/** One First_Person_View frame. Motion on (`still` false): one soundRadar call with the selected Station's `world`,
 *  the latest `s` and the audio clock (19.17), then the Pan, Walk_Motion, light fade, Trail, Idle_Sway and Light_Flicker.
 *  Reduced_Motion (`still` true): one still snapshot at the true facing with no Pan, Walk_Motion, sway or flicker, the
 *  lights at their target alpha, and a still tail from STILL_TRAIL_SAMPLES extra soundRadar samples taken here only
 *  (19.16, D8). Doorway_Frames come from the Known_Exits of the current node (D12). Reads only soundRadar, the node's
 *  exits, `known`, `facingDeg` and `nodeId` (19.18). Draws nothing and returns false when the radar is not live or the
 *  canvas, its 2D context or the AudioContext is missing. */
function drawRadar(dtMs: number, nowMs: number, still: boolean): boolean {
  const gfx = radarSurface();
  const ctx = mixer.audioContext;
  if (!gfx || !ctx || !radarLive()) return false;
  sizeRadar(gfx.canvas);
  const { width, height } = gfx.canvas;
  const dpr = pixelRatio();
  const tSec = ctx.currentTime;
  const blips = soundRadar(world, s, tSec); // the one call of this frame (19.17)
  const moving = movingIds(blips);
  const node = world.nodes[s.nodeId];
  const doors = node ? doorways(node, known, s.facingDeg) : [];
  const fear = fearParams(s.intensity); // the Fear_Level, read each frame (20.8)
  const props = blipProps(blips); // the same Blips feed the Props and the Sound_Lights (20.3, 20.20)
  let yawOffsetDeg = 0, swayX = 0, swayY = 0, gridShiftM = 0, placeAlpha = 1, doorFade = 1;
  let oldDoorways: ViewScene['oldDoorways'];
  let flickerAt: number | null = null;
  // Reduced_Motion: the still grain frame 0, no burst and no figure (20.17). Motion on: set below.
  let grainFrameIndex = 0, staticBurstStrength = 0, dim = 1;
  let shadow: ShadowPlacement | null = null;
  if (still) {
    lights = blipLights(blips);
    const samples: Light[][] = [];
    for (let k = 1; k <= STILL_TRAIL_SAMPLES; k++) samples.push(blipLights(soundRadar(world, s, tSec - (k * TRAIL_SPACING_MS) / 1000)));
    trail = stillTrail(samples, moving);
  } else {
    const panElapsed = nowMs - pan.startMs;
    const shown = panStep(pan, panElapsed);
    yawOffsetDeg = shortestDelta(s.facingDeg, shown);
    // Doorway cross-fade (design D14): old set rotated with the view, then a one-way fade to the new set.
    const fade = panDoorFade(panElapsed);
    if (panOld.nodeId === s.nodeId && fade.oldAlpha > 0) {
      doorFade = fade.newAlpha;
      oldDoorways = { doorways: panOld.doors, yawOffsetDeg: shortestDelta(panOld.facingDeg, shown), fade: fade.oldAlpha };
    }
    ({ gridShiftM, placeAlpha } = walkStep(walk, nowMs - walk.startMs));
    lights = fadeLights(lights, blipLights(blips), dtMs, false);
    trail = trailStep(trail, lights, moving, dtMs);
    // Idle_Sway at the Fear_Level's period: idleSway's fixed SWAY_PERIOD_MS cycle on a clock that advances by
    // dtMs × SWAY_PERIOD_MS / swayPeriodMs, so a level change slows the breathing without a jump.
    swayClockMs = (swayClockMs + (dtMs * SWAY_PERIOD_MS) / fear.swayPeriodMs) % SWAY_PERIOD_MS;
    ({ dx: swayX, dy: swayY } = idleSway(swayClockMs, SWAY_PX * dpr));
    const shake = cameraShake(nowMs - shakeStartMs, SHAKE_PX * dpr); // a bounded one-shot on the sway (20.15)
    swayX += shake.dx;
    swayY += shake.dy;
    flickerAt = nowMs;
    dim = fearDim(fear, nowMs);
    grainFrameIndex = grainFrame(nowMs); // at most one new grain frame per GRAIN_FRAME_MS (20.16)
    staticBurstStrength = staticBurst(nowMs - burstStartMs);
    shadow = shadowFigure(s.nodeId, s.visited.length, s.facingDeg, s.intensity, true);
  }
  // The fear flicker dims the drawn copy only; `lights` keeps the faded alpha that fadeLights and trailStep read.
  const shownLights = dim === 1 ? lights : lights.map((l) => ({ ...l, alpha: l.alpha * dim }));
  paintView(gfx.g, width, height, {
    view: { width, height, fovDeg: FOV_DEG, yawOffsetDeg, swayX, swayY },
    gridShiftM, placeAlpha, doorways: doors, lights: shownLights, trail, flickerAt, lineScale: dpr, doorFade,
    ...(oldDoorways ? { oldDoorways } : {}),
    fear, props, grainFrameIndex, staticBurstStrength, shadow,
    // The same placement in the motion frames and the still snapshot (placeAlpha 1 there) (20.22 to 20.34).
    placement: { facingDeg: s.facingDeg, arrivalFacingDeg },
    shellScale: 0,
    frameScale: 0,
    propUnder: (pl) => paintPropUnderlay(gfx.g, pl, flickerAt, ui().onAir),
  });
  // The scenery goes behind everything paintView drew, shifted by the sway and shake (21.13, 21.14).
  const scenery = scenerySurface(
    width, height, dpr, yawOffsetDeg, s.intensity, fear.fogPow, doors, sceneryLamps(props, yawOffsetDeg),
    !still && nowMs - pan.startMs < PAN_MS,
    [...props.values()].includes('carousel'), shadow,
  );
  if (scenery) {
    const g = gfx.g;
    g.globalCompositeOperation = 'destination-over';
    g.drawImage(scenery.canvas, swayX - scenery.margin, swayY - scenery.margin);
    g.globalCompositeOperation = 'source-over';
  }
  // Atmosphere over the finished picture (21.15): bloom, fog bands, dust, lamp glows and a vignette.
  const atmView = { width, height, fovDeg: FOV_DEG, yawOffsetDeg, swayX, swayY };
  const atmLamps = propPlacements(propAnchors(lights, props, s.facingDeg, arrivalFacingDeg), atmView, fear.fogPow, placeAlpha)
    .filter((pl) => pl.mode === 'screen' && (pl.kind === 'lampBuzz' || pl.kind === 'onAir'))
    .map((pl) => ({ kind: pl.kind, x: pl.x, centreY: pl.centreY, k: pl.k, alpha: pl.alpha }));
  paintAtmosphere(gfx.g, width, height, { view: atmView, fogPow: fear.fogPow, lamps: atmLamps, dim, tMs: flickerAt });
  return true;
}

/** Draws nothing (R5.9) and puts the view state at rest. */
function clearRadar(): void {
  resetView();
  const gfx = radarSurface();
  if (gfx) gfx.g.clearRect(0, 0, gfx.canvas.width, gfx.canvas.height);
}

function stopRadarLoop(): void {
  if (radarFrameId !== 0) cancelAnimationFrame(radarFrameId);
  radarFrameId = 0;
  radarLastMs = null;
}

/** The animation-frame loop, Reduced_Motion off. It keeps running while the radar is live, also with no Sound_Light,
 *  for the Idle_Sway and Light_Flicker (19.14); the browser runs no frame in a hidden tab. When the radar is no longer
 *  live, or the canvas, context or AudioContext is missing, it clears the canvas and stops, so no soundRadar call is
 *  made while the radar is hidden (R5.9); syncRadar starts it again. */
function radarFrame(now: number): void {
  radarFrameId = 0;
  if (reducedMotion) { radarLastMs = null; return; } // the still snapshot stays as painted (19.16)
  const dtMs = radarLastMs === null ? 0 : Math.min(MAX_FRAME_MS, Math.max(0, now - radarLastMs));
  if (!drawRadar(dtMs, now, false)) { radarLastMs = null; clearRadar(); return; }
  radarLastMs = now;
  radarFrameId = requestAnimationFrame(radarFrame);
}

/** Brings the Visualizer in line with the screen and the Reduced_Motion mode. Called after the first start, a Station
 *  change (`fresh`: the view state is reset, so no light, Trail, Pan or Walk_Motion from the previous Station is drawn,
 *  R5.10), each non-tick step, a restart, the Credits_Screen opening or closing, and a Reduced_Motion change.
 *  Radar not live: the loop stops and the canvas is cleared (R5.9). Reduced_Motion off: the frame loop runs (19.17).
 *  On: the loop stops and one still snapshot is painted (19.16). It reads `world`, `s`, `known` and the audio clock
 *  only; it changes no game state, Station, knob, locale, Mixer setting, text or focus (R7.3). */
function syncRadar(fresh = false): void {
  if (fresh) resetView();
  if (!radarLive()) { stopRadarLoop(); clearRadar(); return; }
  if (reducedMotion) {
    stopRadarLoop();
    resetMotion();
    if (!drawRadar(0, performance.now(), true)) clearRadar();
    return;
  }
  if (radarFrameId === 0) { radarLastMs = null; radarFrameId = requestAnimationFrame(radarFrame); }
}

/** Under Reduced_Motion no Pan or Walk_Motion stays pending, so turning motion back on shows no stale move. */
function resetMotion(): void {
  if (s) viewFacingDeg = s.facingDeg;
  pan = { fromDeg: viewFacingDeg, toDeg: viewFacingDeg, startMs: -Infinity };
  walk = { startT: 0, startMs: -Infinity };
  panOld = { nodeId: null, facingDeg: viewFacingDeg, doors: [] };
  burstStartMs = -Infinity; // no burst or shake left pending for when motion comes back (20.17)
  shakeStartMs = -Infinity;
}

/** Reduced_Motion from the browser and its changes during play, applied at once with no reload (R7.2, R7.3). The
 *  listener only switches the Visualizer mode. Without matchMedia, Reduced_Motion counts as off. */
function wireReducedMotion(): void {
  if (typeof window.matchMedia !== 'function') return;
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  reducedMotion = query.matches;
  if (typeof query.addEventListener !== 'function') return;
  query.addEventListener('change', (e) => {
    reducedMotion = e.matches;
    syncRadar();
  });
}

// ---------- actions ----------
function doAction(a: Action): void {
  // The page behind the Credits_Screen is inert while it is open (Open Question 9); this guard stays as defence in
  // depth. Game keys, gestures and the radio buttons then do nothing: no Intent, and the paused clip stays paused (R13.9).
  if (creditsOpen) return;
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
      // While the Option_List is shown, key n sends what button n sends, and nothing without a button (R8.10, R8.11).
      if (!$('options').hidden && shownOptions.length > 0) {
        const intent = optionKeyIntent(shownOptions, a.n);
        if (intent) apply(intent);
        else mixer.playCue('gesture_fail');
        return;
      }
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
/** Starts one push-to-talk session. Called only from the player actions of R9.1 (Talk_Button pointer or Space/Enter,
 *  Space on the Game_Surface, the long press there); never from a timer, an Engine_Event or page load (R9.7). The
 *  recognizer asks for audio only, never the camera (R9.8). */
function startTalking(): void {
  if (listening) return; // one session at a time (R9.1, R9.2)
  if (creditsOpen) return; // no session while the Credits_Screen is open: it would stop the paused clip (R13.9)
  if (voiceDisabled || !recognizer.available) {
    // Voice-off path (R9.9, R9.10): no session and no mic_on; the Talk_Button stays not pressed; the text again
    // on every press (liveText re-announces an identical text, R8.12).
    $('btn-talk').setAttribute('aria-pressed', 'false');
    announceSystem(recognizer.available ? ui().micDenied : ui().noVoice);
    mixer.playCue('gesture_fail');
    return;
  }
  stopSentence(); // R9.11: the playing clip stops before listening
  const session = new AbortController();
  listening = session;
  document.body.classList.add('listening');
  feedPhase({ kind: 'listen_started' }); // R22.7
  $('btn-talk').setAttribute('aria-pressed', 'true'); // true only while this session is active (R9.6)
  mixer.playCue('mic_on'); // once per session (R9.4)
  announceSystem(ui().micOn);
  const node = world.nodes[s.nodeId]!;
  const phrases = phraseTable(node, s.lang).map((p) => p.phrase);
  // A recognizer that throws (for example its constructor) ends the session as an error, so the session always
  // ends: aria-pressed goes back to false and the tick gate opens again (R9.5, R9.6, R1.9).
  void recognizer.listen({ lang: s.lang, phrases }, session.signal).catch((): RecognizeResult => ({ ok: false, reason: 'error' })).then(async (res) => {
    listening = null;
    document.body.classList.remove('listening');
    feedPhase({ kind: 'listen_ended' }); // R22.7
    $('btn-talk').setAttribute('aria-pressed', 'false');
    mixer.playCue('mic_off'); // once per session (R9.5)
    // Speech counts only when an alternative holds more than white space (R9.12).
    const heard = res.ok ? res.alternatives.filter((t) => t.trim() !== '') : [];
    if (!res.ok && (res.reason === 'not-allowed' || res.reason === 'unsupported')) {
      voiceDisabled = true;
      // The stopped text and the voice-off text in one Live_Region write, each once (R9.5, R9.9).
      announceSystem(`${ui().micOff} ${ui().micDenied}`);
      return;
    }
    announceSystem(ui().micOff);
    // Opening the Credits_Screen stops the session; a result that arrives while it is open sends no Intent and
    // starts no sentence (R13.9).
    if (creditsOpen) return;
    if (heard.length === 0) {
      // R9.12: no recognized speech, an error, or a release before any result sends no Intent; s stays as it was.
      if (!res.ok && res.reason === 'aborted') return;
      supervisor = feed(supervisor, 'failure');
    } else {
      const here = world.nodes[s.nodeId]!;
      const transcript = heard[0]!;
      const intents = heard.map((t) => resolveUtterance(world, s, t, matchUtterance));
      let intent = intents.find((i) => i.type !== 'none' && i.type !== 'ambiguous') ?? intents.find((i) => i.type !== 'none') ?? ({ type: 'none' } as Intent);
      if ((intent.type === 'none' || intent.type === 'answer') && liveGuide && !here.lock) intent = await liveGuide.map(transcript, here, s.lang, new AbortController().signal);
      supervisor = feed(supervisor, intent.type === 'none' ? 'nomatch' : 'match');
      $('caption').textContent = `“${transcript}”`;
      if (intent.type !== 'none' || !supervisor.offerTouchChoices) apply(intent);
    }
    if (supervisor.offerTouchChoices) {
      // The same numbered buttons and Live_Region list as an offer_options Engine_Event (R8.3, R8.4, R8.6).
      const exitIds = availableExits(world, world.nodes[s.nodeId]!, s.intensity).map((e) => e.id);
      interpret(routeEvents([{ kind: 'offer_options', exitIds }], routeCtx()));
      void speak([segmentsOf({ kind: 'touch_choices' })]);
    }
  });
}

/** Stops the active session (R9.3). With no active session, or one already stopping, it does nothing and plays no
 *  cue: the session's own end plays mic_off and the stopped text once (R9.5). */
function stopTalking(): void {
  if (!listening || listening.signal.aborted) return;
  listening.abort();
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
/** R2.13: the previous Station stays selected and its game unchanged; the Dial stays operable. */
function tuneFailed(): void {
  const radio = document.getElementById(`dial-${world.id}`);
  if (radio instanceof HTMLInputElement) radio.checked = true;
  showStation();
  announceSystem(ui().tuneFailed);
}

/** A Dial selection, as tunePlan decides (R2.5 to R2.8). `world` and `s` change only after `init` resolves. */
async function tune(id: string): Promise<void> {
  if (!s) return; // the radio is shown only once a game state exists
  const next = WORLDS[id];
  if (!next) { tuneFailed(); return; }
  const saved = readSave(next);
  const plan = tunePlan(world.id, next.id, narrating, saved !== null);
  if (plan.kind === 'noop') { $('surface').focus(); return; } // no Mixer call (R2.5)
  const token = ++gameToken;
  if (plan.stopNarrationFirst) stopSentence(); // before init (R2.6)
  // R3.1 (b), R3.3, R2.9: one Static_Cue and one Live_Region text with the Station label and the loading text.
  feedLoading({ kind: 'trigger', reason: 'station' }, stationLabel(next, lang));
  try {
    await mixer.init(next.acoustics);
  } catch {
    if (token === gameToken) {
      tuneFailed();
      feedPhase({ kind: 'loading_cancelled' }); // this Loading_State waits for no sentence (R22.3)
    }
    return;
  }
  if (token !== gameToken) return; // a newer selection replaced this one
  mixer.setNarrationStyle(next.narrationStyle);
  beginGame(next, saved); // no Intent for the switch itself (R2.7)
  renderTexts();
  syncRadar(true); // an empty `prev`: no mark from the previous Station after the next frame (R5.10)
  window.setTimeout(() => {
    if (token !== gameToken) return;
    // Restored save: the current line again (R2.8). The Radio_UI sends this step itself, so it moves no focus and
    // a Dial selection keeps focus on the Dial (R2.3, R2.4). run() moves focus only for show_menu.
    if (plan.sendRepeat) apply({ type: 'repeat' }, { moveFocus: false });
    else { run(s.events); syncRadar(); } // Reduced_Motion: the snapshot gains the first scene's Known_Exits (19.16)
  }, 700);
  // A selection made on the Dial keeps focus there, so the arrow keys keep tuning (R2.3, R2.4); any other
  // selection (the end screen button) moves focus to the Game_Surface as before.
  if (!document.activeElement?.closest('fieldset.dial')) $('surface').focus();
}

// ---------- Credits_Screen ----------
/** The button that opened the Credits_Screen; focus goes back to it on close (R13.8). */
let creditsOpener: HTMLElement | null = null;
/** What this opening paused, so closing resumes only that and never a context suspended for another reason (R13.11). */
let creditsPaused = { audio: false, speech: false };
/** The page parts this opening made inert, so closing clears only these and never one inert for another reason. */
let creditsInert: HTMLElement[] = [];

/** Opens the Credits_Screen from one of its two buttons (R13.1). Pauses playback, closes the tick gate, makes the rest
 *  of the page inert (Open Question 9), shows the section and focuses its heading in the same task (R13.2, R13.9).
 *  Sends no Intent (Open Question 11). The texts and the Repository_Link href were already set by renderTexts with
 *  textContent (R13.3 to R13.6, R13.10, R12.8). */
function openCredits(opener: HTMLElement): void {
  if (creditsOpen) return;
  stopTalking(); // an active push-to-talk session ends first; its late result sends no Intent (startTalking)
  creditsOpener = opener;
  creditsOpen = true;
  const ctx = mixer.audioContext; // null before the first mixer.init: nothing plays, nothing to pause
  const audio = ctx !== null && ctx.state === 'running';
  if (audio) mixer.suspend(); // keeps the clip's position (R13.9, R13.11)
  const speech = mixer.pauseVoice(); // the live name line, if it is being spoken; true only when this call paused it
  creditsPaused = { audio, speech };
  syncRadar(); // no soundRadar call and no marks while the Credits_Screen is open (R5.9)
  // Tab and screen-reader browsing stay inside the dialog: the skip link, #notice and #radio go inert (Open Question 9).
  creditsInert = setInertExcept($('credits'), CREDITS_BACKGROUND_IDS.map((id) => $(id)));
  $('credits').hidden = false;
  feedPhase({ kind: 'credits_opened' }); // R22.9
  $('credits-title').focus();
}

/** Closes the Credits_Screen (close button or Escape inside it, R13.8): hides it, clears the inert state openCredits
 *  set, resumes what openCredits paused (R13.11), then opens the tick gate again (R13.13) and returns focus to the
 *  opener. */
function closeCredits(): void {
  if (!creditsOpen) return;
  $('credits').hidden = true;
  clearInert(creditsInert); // before any focus call below: an inert opener cannot take focus
  creditsInert = [];
  if (creditsPaused.audio) mixer.resume();
  if (creditsPaused.speech) mixer.resumeVoice();
  creditsPaused = { audio: false, speech: false };
  creditsOpen = false;
  feedPhase({ kind: 'credits_closed' }); // the phase before it, or what an event since then gave (R22.9)
  syncRadar(); // the frame loop again, or one still frame with Reduced_Motion (R5.1, R7.2)
  const opener = creditsOpener;
  creditsOpener = null;
  // The opener can be hidden by now (the game started while the screen was open): then the Game_Surface takes focus.
  if (opener && opener.isConnected && !opener.closest('[hidden]')) opener.focus();
  else if (!$('radio').hidden) $('surface').focus({ preventScroll: true });
}

function wireCredits(): void {
  for (const id of ['btn-credits-notice', 'btn-credits-radio']) {
    const btn = $(id);
    btn.addEventListener('click', () => openCredits(btn));
  }
  $('credits-close').addEventListener('click', closeCredits);
  $('credits').addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    closeCredits();
  });
}

// ---------- boot ----------
async function start(mode: 'binaural' | 'stereo'): Promise<void> {
  mixer.setMode(mode);
  await mixer.init(world.acoustics);
  $('notice').hidden = true;
  $('radio').hidden = false;
  feedPhase({ kind: 'notice_closed' }); // R22.2
  // R3.1 (a), R10.6: the first-start Loading_State with its one Static_Cue. After init, so the cue can sound.
  feedLoading({ kind: 'trigger', reason: 'first_start' });
  // R10.8, R11.1, R11.4: trimmed fields, blank -> not given; stored only in localStorage. A failed write starts the
  // game with no Profile and writes it nowhere else (R11.6).
  const given: Profile = { name: profileField($<HTMLInputElement>('p-name').value), city: profileField($<HTMLInputElement>('p-city').value) };
  try { localStorage.setItem(PROFILE_KEY, serializeProfile(given)); profile = given; } catch { profile = { name: null, city: null }; }
  mixer.setNarrationStyle(world.narrationStyle);
  const saved = readSave(world);
  beginGame(world, saved);
  renderTexts();
  syncRadar(true); // the radio is shown now: the frame loop, or one still frame with Reduced_Motion
  const token = ++gameToken;
  window.setTimeout(() => {
    if (token !== gameToken) return; // a Station switch or restart came first
    if (saved) apply({ type: 'repeat' });
    else { run(s.events); syncRadar(); } // Reduced_Motion: the snapshot gains the first scene's Known_Exits (19.16)
  }, 900);
  $('surface').focus();
  // One interval for the session, even when start() runs twice. Each call sends at most one tick, so seconds that
  // were not ticked are never made up (R1.9). A function callback, never a string (R12.2). Ticks move no focus.
  if (tickTimer === 0) {
    tickTimer = window.setInterval(() => {
      if (tickDue()) apply({ type: 'tick', dtSec: 1 }, { byPlayer: false });
    }, 1000);
  }
}

/** Control_Pad (R6): a button's data-key goes through keyToAction, the one key map in touch-keyboard.ts, then doAction,
 *  exactly as the same key on the Game_Surface does (6.2 to 6.4). No announce here: the Live_Region text comes from
 *  the step's Engine_Events (6.7). apply() then moves focus to the Game_Surface (haunted-radio-ui R8.5). */
function wirePad(): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('#pad button[data-key]')) {
    b.addEventListener('click', () => {
      const a = keyToAction(b.dataset.key ?? '');
      if (a && s) doAction(a);
    });
  }
}

function boot(): void {
  if (worldErrors.length) {
    document.body.textContent = `World failed validation:\n${formatErrors(worldErrors)}`;
    return;
  }
  buildFmScale(); // once: the radio is hidden until a start button, so no paint shows the scale empty (R4.1)
  renderTexts(); // also body[data-station] (R22.11)
  showPhase(); // notice (R22.2)
  showIntensity();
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
  // R9.3: the session also stops when the page loses focus or becomes hidden.
  window.addEventListener('blur', () => stopTalking());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') stopTalking(); });
  const knob = $<HTMLInputElement>('intensity');
  knob.addEventListener('change', () => {
    const level = clampLevel(Number(knob.value));
    knob.value = String(level); // the clamped level is what the knob shows (R4.4)
    // One set_intensity Intent on a real change; none before a game state exists (R4.3, R4.10).
    const intent = intensityIntent(level, s ? s : null);
    if (intent) apply(intent, { moveFocus: false });
    if (s) knob.value = String(s.intensity); // the returned state's level (R4.9)
    renderTexts(); // aria-valuetext for the shown level
  });
  // The Dial: one handler for keyboard, pointer and touch, active in every play state (R2.12).
  const dial = document.querySelector<HTMLFieldSetElement>('fieldset.dial')!;
  dial.addEventListener('change', (e) => {
    const radio = e.target;
    if (radio instanceof HTMLInputElement && radio.name === 'station' && radio.checked) void tune(radio.value);
  });
  // Wrap fallback (R2.3, R2.4): inside the list the browser moves the selection and fires `change`; at the two ends
  // this handler wraps, so the result is the same in a browser that does not wrap natively.
  dial.addEventListener('keydown', (e) => {
    const radio = e.target;
    if (!(radio instanceof HTMLInputElement) || radio.name !== 'station' || e.altKey || e.ctrlKey || e.metaKey) return;
    const i = DIAL.findIndex((st) => st.id === radio.value);
    const here = DIAL[i];
    if (!here) return;
    const back = e.key === 'ArrowLeft' || e.key === 'ArrowUp';
    const fwd = e.key === 'ArrowRight' || e.key === 'ArrowDown';
    const dir = i === 0 && back ? -1 : i === DIAL.length - 1 && fwd ? 1 : 0;
    if (dir === 0) return;
    e.preventDefault();
    const id = stepStation(DIAL, here.id, dir);
    const target = document.getElementById(`dial-${id}`);
    if (target instanceof HTMLInputElement) { target.checked = true; target.focus(); }
    void tune(id);
  });
  $<HTMLInputElement>('p-name').value = profile.name ?? '';
  $<HTMLInputElement>('p-city').value = profile.city ?? '';
  $('say-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const box = $<HTMLInputElement>('say-input');
    const text = sayText(box.value);
    // R1.3: blank text sends no Intent, leaves s as it is and keeps focus in the field.
    if (text === null || !s) { box.focus(); return; }
    box.value = '';
    // R1.2: the Intent from resolveUtterance goes to step unchanged. Focus stays in the Say_Form (R8.5).
    apply(resolveUtterance(world, s, text, matchUtterance));
  });
  wireSurface();
  wirePad();
  wireCredits();
  wireReducedMotion();
}

boot();
