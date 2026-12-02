// Game phase for CSS on document.body (dead-air-story-engine Requirement 22).
// Pure and browser-safe: no DOM, no clock, no timers and no Reduced_Motion input, so the phase is the same with motion
// on or off (R22.12, R22.13). main.ts feeds one input per event and writes phaseOf() to body[data-phase].

/** The values of body[data-phase] (R22.1). */
export const PHASES = ['notice', 'loading', 'speaking', 'waiting', 'listening', 'ending', 'credits'] as const;
export type Phase = (typeof PHASES)[number];

/** What holds now. Inputs set and clear the flags; phaseOf picks the one phase they give (R22.10). */
export interface PhaseModel {
  /** The Notice_Screen is shown: from boot until a start button closes it (R22.2). */
  readonly notice: boolean;
  /** A Loading_State runs and still waits for a sentence (R22.3). */
  readonly loading: boolean;
  /** A clip of the current speech has started and the speech has not ended (R22.4, R22.5). */
  readonly speaking: boolean;
  /** A push-to-talk session is on (R22.7). */
  readonly listening: boolean;
  /** The ending Engine_Event arrived in the current game (R22.8). */
  readonly ended: boolean;
  /** The Credits_Screen is open (R22.9). */
  readonly credits: boolean;
}

/** One event that main.ts sees. A player action that replaces a speech with a new one sends no input, so the phase
 *  stays as it was until the new speech's first clip starts, a Loading_State starts or a clip is missing (R22.5). */
export type PhaseInput =
  | { kind: 'notice_closed' } // a start button closed the Notice_Screen
  | { kind: 'loading_started' } // a Loading_State played its Static_Cue or put its loading text in the Live_Region
  | { kind: 'loading_cancelled' } // the Loading_State waits for no sentence any more: a Station switch failed
  | { kind: 'clip_started' } // the Mixer called onStart for a clip of the current speech
  | { kind: 'clip_missing' } // the Mixer returned missing for a clip of the current speech
  | { kind: 'audio_idle' } // the current speech played to its end, or stopped with no new speech after it
  | { kind: 'listen_started' } // a push-to-talk session started
  | { kind: 'listen_ended' } // the push-to-talk session ended, for any reason
  | { kind: 'ending' } // the ending Engine_Event
  | { kind: 'game_started' } // a new game state: first start, Station switch or Play again
  | { kind: 'credits_opened' }
  | { kind: 'credits_closed' };

export const initialPhase: PhaseModel = Object.freeze({
  notice: true, loading: false, speaking: false, listening: false, ended: false, credits: false,
});

/** `m` with `patch` applied, or `m` itself when nothing changes. Never mutates `m`. */
function patched(m: PhaseModel, patch: Partial<PhaseModel>): PhaseModel {
  const keys = Object.keys(patch) as (keyof PhaseModel)[];
  if (keys.every((k) => m[k] === patch[k])) return m;
  return Object.freeze({ ...m, ...patch });
}

/** One input to the phase model. Pure: the same model and input always give the same model. */
export function phaseStep(m: PhaseModel, input: PhaseInput): PhaseModel {
  switch (input.kind) {
    case 'notice_closed': return patched(m, { notice: false });
    case 'loading_started': return patched(m, { loading: true });
    case 'loading_cancelled': return patched(m, { loading: false });
    // onStart ends the Loading_State (haunted-radio-ui R3.7) and starts or continues the speech (R22.4).
    case 'clip_started': return patched(m, { loading: false, speaking: true });
    // A missing clip ends the Loading_State (R3.7) and has no sound (R22.4).
    case 'clip_missing': return patched(m, { loading: false, speaking: false });
    // Nothing plays and nothing is requested: no Loading_State waits for a sentence (R22.3, R22.4).
    case 'audio_idle': return patched(m, { loading: false, speaking: false });
    case 'listen_started': return patched(m, { listening: true });
    case 'listen_ended': return patched(m, { listening: false });
    case 'ending': return patched(m, { ended: true });
    case 'game_started': return patched(m, { ended: false });
    // Only the credits flag changes, so closing gives back the phase the other flags give (R22.9).
    case 'credits_opened': return patched(m, { credits: true });
    case 'credits_closed': return patched(m, { credits: false });
    default: return m; // an unknown input changes nothing
  }
}

/** The one phase of a model: the first that applies of credits, notice, listening, loading, ending, speaking, and
 *  waiting when none of them applies (R22.1, R22.6, R22.10). */
export function phaseOf(m: PhaseModel): Phase {
  if (m.credits) return 'credits';
  if (m.notice) return 'notice';
  if (m.listening) return 'listening';
  if (m.loading) return 'loading';
  if (m.ended) return 'ending';
  if (m.speaking) return 'speaking';
  return 'waiting';
}
