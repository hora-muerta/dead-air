// Engine_Events to an ordered list of UI effects (haunted-radio-ui design, "src/player/routing.ts").
// Pure and browser-safe: no DOM, no I/O. main.ts interprets the effects. Game_Text is passed through unchanged;
// safety comes from writing it with textContent (R12.6).
import type { Cue, EngineEvent, Intent, Lang } from '../engine/types.ts';
import type { StationId } from './dial.ts';
import type { UiStrings } from './i18n.ts';
import type { SegmentEvent } from './segments.ts';

export type UiEffect =
  | { kind: 'sync_scene' } // setListener + setSources for s.nodeId
  | { kind: 'speak'; event: SegmentEvent } // segmentsFor(event) appended to the sentence
  | { kind: 'live'; text: string } // Live_Region
  | { kind: 'cue'; cue: Cue }
  | { kind: 'options'; items: { n: number; exitId: string; label: string }[] }
  | { kind: 'flourish' } // lock_open
  | { kind: 'show_menu' } // show Dial, focus checked radio
  | { kind: 'end'; endingId: string; escaped: boolean; next: StationId };

export interface RouteCtx {
  lang: Lang;
  exitLabel(exitId: string): string; // phrases[lang][0], as main.ts does today
  ui: UiStrings;
  nextStation: StationId; // stepStation(order, world.id, 1)
}

const isStr = (v: unknown): v is string => typeof v === 'string';
const isStrArray = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);

/** A value the routing table knows, with the fields it reads. Anything else is skipped (R1.13). */
function asKnownEvent(v: unknown): EngineEvent | null {
  if (typeof v !== 'object' || v === null) return null;
  const e = v as Record<string, unknown>;
  switch (e.kind) {
    case 'set_scene': case 'set_listener': case 'reask': case 'show_menu': case 'bulletin': case 'lock_open':
      return v as EngineEvent;
    case 'play_narration': case 'play_hint':
      return isStr(e.ref) ? (v as EngineEvent) : null;
    case 'announce':
      return isStr(e.text) ? (v as EngineEvent) : null;
    case 'play_cue':
      return isStr(e.cue) ? (v as EngineEvent) : null;
    case 'offer_options':
      return isStrArray(e.exitIds) ? (v as EngineEvent) : null;
    case 'clarify':
      return isStrArray(e.candidates) ? (v as EngineEvent) : null;
    case 'ending':
      return isStr(e.endingId) && typeof e.escaped === 'boolean' ? (v as EngineEvent) : null;
    default:
      return null;
  }
}

/** Text name of one clarify candidate: an exit's label for `go:<exitId>`, the phrase for `global:<phrase>`,
 *  otherwise the candidate as given. */
function candidateLabel(c: string, ctx: RouteCtx): string {
  if (c.startsWith('go:')) return ctx.exitLabel(c.slice(3));
  if (c.startsWith('global:')) return c.slice(7);
  return c;
}

function effectsOf(e: EngineEvent, ctx: RouteCtx): UiEffect[] {
  switch (e.kind) {
    case 'set_scene':
    case 'set_listener':
      return [{ kind: 'sync_scene' }];
    case 'play_narration':
    case 'play_hint':
    case 'bulletin':
      return [{ kind: 'speak', event: e }];
    case 'announce':
      return [{ kind: 'live', text: e.text }, { kind: 'speak', event: e }];
    case 'reask':
      return [{ kind: 'live', text: ctx.ui.reask }, { kind: 'speak', event: e }];
    case 'clarify': {
      const labels: string[] = [];
      for (const c of e.candidates) {
        const l = candidateLabel(c, ctx);
        if (!labels.includes(l)) labels.push(l);
      }
      const text = labels.length ? `${ctx.ui.clarify} ${labels.join(` ${ctx.ui.or} `)}` : ctx.ui.clarify;
      return [{ kind: 'live', text }, { kind: 'speak', event: e }];
    }
    case 'offer_options': {
      const items = e.exitIds.map((exitId, i) => ({ n: i + 1, exitId, label: `${i + 1}. ${ctx.exitLabel(exitId)}` }));
      const text = items.length ? `${ctx.ui.optionsLive} ${items.map((it) => it.label).join(', ')}` : ctx.ui.optionsLive;
      return [{ kind: 'options', items }, { kind: 'live', text }];
    }
    case 'play_cue':
      return [{ kind: 'cue', cue: e.cue }];
    case 'lock_open':
      return [{ kind: 'flourish' }];
    case 'show_menu':
      return [{ kind: 'live', text: ctx.ui.menu }, { kind: 'show_menu' }];
    case 'ending':
      return [{ kind: 'end', endingId: e.endingId, escaped: e.escaped, next: ctx.nextStation }];
    default:
      return [];
  }
}

/** Engine_Events to effects, preserving array order; unknown kinds are skipped (R1.4, R1.12, R1.13, R8.3, R8.4). */
export function routeEvents(events: readonly unknown[], ctx: RouteCtx): UiEffect[] {
  const out: UiEffect[] = [];
  for (const v of events) {
    const e = asKnownEvent(v);
    if (e) out.push(...effectsOf(e, ctx));
  }
  return out;
}

const NBSP = '\u00A0';

/** Text to write so a screen reader announces even an identical text again (R8.12).
 *  A different text is returned as is; an identical one gets a trailing U+00A0 added, or removed if it has one. */
export function liveText(previous: string, next: string): string {
  if (next !== previous) return next;
  return next.endsWith(NBSP) ? next.slice(0, -1) : next + NBSP;
}

/** Sentence punctuation at the end of a text, with any closing quotes or brackets after it. */
const SENTENCE_END = /[.!?…:;]["'”’»)\]]*$/u;

/** The `live` texts of one routed batch as the one text main.ts writes to the Live_Region, or null when there is none
 *  (R8.3, R8.6). The texts keep their order and are joined with a single space; each is trimmed and blank ones are
 *  skipped. A text that is followed by another and does not end with sentence punctuation gets a period, so the two
 *  are read as two sentences. A single text comes back unchanged apart from the trim. */
export function joinLive(texts: readonly string[]): string | null {
  const parts = texts.map((t) => t.trim()).filter((t) => t !== '');
  if (parts.length === 0) return null;
  return parts.map((t, i) => (i < parts.length - 1 && !SENTENCE_END.test(t) ? `${t}.` : t)).join(' ');
}

export interface TickGate {
  radioShown: boolean; clipPlaying: boolean; noticeOpen: boolean; creditsOpen: boolean;
  listening: boolean; hasState: boolean; ended: boolean;
}

/** True when one tick Intent is due this second (R1.9, R1.10, R13.9, R13.13). */
export function shouldTick(g: TickGate): boolean {
  return g.radioShown && !g.clipPlaying && !g.noticeOpen && !g.creditsOpen && !g.listening && g.hasState && !g.ended;
}

export type FocusHolder = 'surface' | 'options' | 'say' | 'end' | 'credits' | 'other';

/** Whether to move focus to the Game_Surface after a step (R8.5): never after `tick`, and not while the
 *  Option_List, Say_Form, end screen or Credits_Screen holds focus by the player's own action. */
export function focusSurfaceAfter(intent: Intent['type'], holder: FocusHolder, byPlayer: boolean): boolean {
  if (intent === 'tick') return false;
  const kept = holder === 'options' || holder === 'say' || holder === 'end' || holder === 'credits';
  return !(kept && byPlayer);
}

/** The Intent for number key n while the Option_List is shown, or null (R8.10, R8.11). Only keys 1 to 9 map. */
export function optionKeyIntent(shown: readonly string[], n: number): Intent | null {
  if (!Number.isInteger(n) || n < 1 || n > 9) return null;
  const exitId = shown[n - 1];
  return exitId === undefined ? null : { type: 'go', exitId };
}

export const SAY_MAX = 120;

/** Say_Form text to send, or null when it is empty or whitespace only (R1.3). Trims and caps at 120 characters
 *  (UTF-16 units, as main.ts does today). */
export function sayText(raw: string): string | null {
  const text = raw.trim().slice(0, SAY_MAX);
  return text.length ? text : null;
}
