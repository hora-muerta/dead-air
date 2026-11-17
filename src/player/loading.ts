// Loading_State logic for the Radio_UI (haunted-radio-ui R3.1, R3.3 to R3.7, R3.10 to R3.13).
// Pure and browser-safe: no timers, no DOM, no Mixer. main.ts runs the effects (static cue, Live_Region text, timer).

/** R3.1 (a) first start, (b) Station switch, (c) Retry, (d) a Narration_Sentence still silent after 500 ms. */
export type LoadingReason = 'first_start' | 'station' | 'retry' | 'sentence';

export interface LoadingModel {
  /** The active Loading_State, if any. */
  active: { id: number; reason: LoadingReason; textShown: boolean } | null;
  /** The watched playNarration call: the first call of the current Narration_Sentence, or of the Retry replay. */
  watch: { id: number } | null;
  nextId: number;
}

export type LoadingInput =
  | { kind: 'trigger'; reason: 'first_start' | 'station' | 'retry' } // R3.1 (a) to (c)
  | { kind: 'sentence_start' } // first playNarration call of a Narration_Sentence
  | { kind: 'delay500'; id: number } // the 500 ms timer of watched call `id` fired
  | { kind: 'started'; id: number } // Mixer called onStart for watched call `id`
  | { kind: 'missing'; id: number }; // Mixer returned 'missing' for watched call `id`

export type LoadingEffect =
  | { kind: 'play_static' }
  | { kind: 'loading_text' }
  | { kind: 'arm_timer'; id: number; ms: 500 }
  | { kind: 'watch_id'; id: number }; // id the wrapper uses for started / missing / delay500

export const initialLoading: LoadingModel = Object.freeze({ active: null, watch: null, nextId: 1 });

type Step = { model: LoadingModel; effects: LoadingEffect[] };

/** One input to the Loading_State machine. Never mutates `m`. Stale ids give the same model and no effects. */
export function loadingStep(m: LoadingModel, input: LoadingInput): Step {
  switch (input.kind) {
    case 'trigger': {
      // R3.11, R3.12: the prior Loading_State ends and its watch is dropped; exactly one new one opens (R3.1 (a) to (c)).
      const station = input.reason === 'station';
      const model: LoadingModel = {
        active: { id: m.nextId, reason: input.reason, textShown: station },
        watch: null,
        nextId: m.nextId + 1,
      };
      // R3.3: only a Station switch puts its text on the trigger; first start and Retry wait for delay500 (R3.4, R3.5).
      const effects: LoadingEffect[] = station ? [{ kind: 'play_static' }, { kind: 'loading_text' }] : [{ kind: 'play_static' }];
      return { model, effects };
    }
    case 'sentence_start': {
      // Arms a watch only: a sentence that starts within 500 ms gets no static (R3.1 (d)).
      const id = m.nextId;
      return {
        model: { active: m.active, watch: { id }, nextId: id + 1 },
        effects: [{ kind: 'watch_id', id }, { kind: 'arm_timer', id, ms: 500 }],
      };
    }
    case 'delay500': {
      if (!m.watch || m.watch.id !== input.id) return { model: m, effects: [] }; // R3.5: stale or settled
      if (!m.active) {
        // R3.1 (d), R3.4, R3.6: a silent sentence with no Loading_State opens one with its static and its one text.
        return {
          model: { active: { id: m.nextId, reason: 'sentence', textShown: true }, watch: m.watch, nextId: m.nextId + 1 },
          effects: [{ kind: 'play_static' }, { kind: 'loading_text' }],
        };
      }
      if (!m.active.textShown) {
        // R3.4, R3.6, R3.10: first start or Retry still silent after 500 ms gets its one text, no second static.
        return { model: { ...m, active: { ...m.active, textShown: true } }, effects: [{ kind: 'loading_text' }] };
      }
      return { model: m, effects: [] }; // R3.6: text already shown (Station switch)
    }
    case 'started':
    case 'missing': {
      if (!m.watch || m.watch.id !== input.id) return { model: m, effects: [] }; // stale id
      // R3.7: the requested audio started or is missing; the Loading_State ends with no second static.
      return { model: { active: null, watch: null, nextId: m.nextId }, effects: [] };
    }
  }
}

/** Flattens the segment groups of one speak() call (one group per Engine_Event, so one per Narration_Sentence) and
 *  marks the first segment of each non-empty group. Only marked segments are watched (R3.1 (d), R3.14). */
export function markSentenceStarts<T>(groups: readonly (readonly T[])[]): { item: T; first: boolean }[] {
  const out: { item: T; first: boolean }[] = [];
  for (const group of groups) {
    group.forEach((item, i) => out.push({ item, first: i === 0 }));
  }
  return out;
}
