// Game phase on document.body for CSS (dead-air-story-engine Requirement 22, tasks 23.2 and 23.3).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { PHASES, initialPhase, phaseOf, phaseStep, type Phase, type PhaseInput, type PhaseModel } from '../src/player/phase.ts';

const RUNS = { numRuns: 300 };
const run = (inputs: readonly PhaseInput[], from: PhaseModel = initialPhase): PhaseModel => inputs.reduce(phaseStep, from);
/** The phase after each input, starting from `from`. */
const trace = (inputs: readonly PhaseInput[], from: PhaseModel = initialPhase): Phase[] => {
  const out: Phase[] = [];
  let m = from;
  for (const i of inputs) { m = phaseStep(m, i); out.push(phaseOf(m)); }
  return out;
};
const k = (kind: PhaseInput['kind']): PhaseInput => ({ kind }) as PhaseInput;
const ks = (...kinds: PhaseInput['kind'][]): PhaseInput[] => kinds.map(k);

/** The first start up to the first sentence's first clip: Notice_Screen closed, Loading_State (R3.1 (a)), onStart. */
const STARTED = ks('notice_closed', 'loading_started', 'game_started', 'clip_started');
/** A started game whose first speech has ended: the Engine waits for the player. */
const WAITING = [...STARTED, k('audio_idle')];

const ALL_KINDS: PhaseInput['kind'][] = [
  'notice_closed', 'loading_started', 'loading_cancelled', 'clip_started', 'clip_missing', 'audio_idle',
  'listen_started', 'listen_ended', 'ending', 'game_started', 'credits_opened', 'credits_closed',
];
const CREDITS_KINDS: PhaseInput['kind'][] = ['credits_opened', 'credits_closed'];
const arbInput = fc.constantFrom(...ALL_KINDS).map(k);
const arbNonCredits = fc.constantFrom(...ALL_KINDS.filter((x) => !CREDITS_KINDS.includes(x))).map(k);

describe('phase rule examples (dead-air-story-engine task 23.2; R22)', () => {
  it('starts on notice and keeps it until a start button closes the Notice_Screen (R22.2)', () => {
    expect(phaseOf(initialPhase)).toBe('notice');
    expect(Object.isFrozen(initialPhase)).toBe(true);
    // Nothing else moves the phase off notice; the Notice_Screen is the first thing shown.
    expect(phaseOf(run(ks('loading_started', 'clip_started', 'audio_idle', 'ending')))).toBe('notice');
    expect(phaseOf(run(ks('notice_closed')))).toBe('waiting');
  });

  it('the first start goes notice, loading, speaking, then waiting when the speech ends (R22.2 to R22.4, R22.6)', () => {
    expect(trace(WAITING)).toEqual(['waiting', 'loading', 'loading', 'speaking', 'waiting']);
  });

  it('loading holds while a Loading_State runs and ends on onStart, a missing clip, a stopped sentence or a failed switch (R22.3)', () => {
    const loading = run(ks('notice_closed', 'loading_started'));
    expect(phaseOf(loading)).toBe('loading');
    expect(phaseOf(phaseStep(loading, k('loading_started')))).toBe('loading'); // a newer Loading_State (R3.11)
    expect(phaseOf(phaseStep(loading, k('clip_started')))).toBe('speaking');
    expect(phaseOf(phaseStep(loading, k('clip_missing')))).toBe('waiting');
    expect(phaseOf(phaseStep(loading, k('audio_idle')))).toBe('waiting');
    expect(phaseOf(phaseStep(loading, k('loading_cancelled')))).toBe('waiting');
  });

  it('a failed Station switch during a speech leaves the speech speaking (R22.3, R22.4)', () => {
    expect(phaseOf(run(ks('loading_started', 'loading_cancelled'), run(STARTED)))).toBe('speaking');
  });

  it('a slow next sentence goes speaking, loading, speaking (R22.3, R22.4; haunted-radio-ui R3.1 (d))', () => {
    expect(trace(ks('loading_started', 'clip_started'), run(STARTED))).toEqual(['loading', 'speaking']);
  });

  it('speaking holds between the clips of one speech and ends at its end, a stop or a missing clip (R22.4)', () => {
    const speaking = run(STARTED);
    expect(phaseOf(phaseStep(speaking, k('clip_started')))).toBe('speaking'); // the next segment
    expect(phaseOf(phaseStep(speaking, k('audio_idle')))).toBe('waiting');
    expect(phaseOf(phaseStep(speaking, k('clip_missing')))).toBe('waiting');
    // A missing clip, then the next clip of the same speech plays.
    expect(trace(ks('clip_missing', 'clip_started'), speaking)).toEqual(['waiting', 'speaking']);
  });

  it('a speech replaced by a new one sends no input, so the phase holds until the new first clip (R22.5)', () => {
    // A key press while speaking: no input until the new speech's onStart. The phase never shows waiting.
    expect(trace(ks('clip_started'), run(STARTED))).toEqual(['speaking']);
    // A key press while waiting: waiting until the new speech's onStart.
    expect(trace(ks('clip_started'), run(WAITING))).toEqual(['speaking']);
  });

  it('listening wins while push-to-talk is on, and the phase underneath comes back after it (R22.7, R22.10)', () => {
    // startTalking stops the sentence first (audio_idle), then the session starts.
    expect(trace(ks('audio_idle', 'listen_started', 'listen_ended'), run(STARTED))).toEqual(['waiting', 'listening', 'waiting']);
    // A clip that starts during the session (the first sentence after a start) shows after the session.
    expect(trace(ks('listen_started', 'clip_started', 'listen_ended'), run(WAITING))).toEqual(['listening', 'listening', 'speaking']);
    // Listening wins over loading and ending too.
    expect(phaseOf(run(ks('loading_started', 'ending', 'listen_started'), run(WAITING)))).toBe('listening');
  });

  it('ending holds from the ending Engine_Event through its narration until a new game starts (R22.8)', () => {
    const ended = run(ks('ending'), run(STARTED));
    expect(phaseOf(ended)).toBe('ending');
    expect(trace(ks('clip_started', 'audio_idle', 'clip_missing'), ended)).toEqual(['ending', 'ending', 'ending']);
    // A slow ending clip shows loading, then ending again.
    expect(trace(ks('loading_started', 'clip_started'), ended)).toEqual(['loading', 'ending']);
    // Play again: the end narration is replaced; the new speech is speaking.
    expect(trace(ks('game_started', 'clip_started'), ended)).toEqual(['speaking', 'speaking']);
    // A Station switch from the end screen: stop, Loading_State, new game, first clip.
    expect(trace(ks('audio_idle', 'loading_started', 'game_started', 'clip_started'), ended))
      .toEqual(['ending', 'loading', 'loading', 'speaking']);
  });

  it('credits wins while the Credits_Screen is open and gives back the phase before it (R22.9, R22.10)', () => {
    const cases: [string, PhaseModel, Phase][] = [
      ['notice', initialPhase, 'notice'],
      ['loading', run(ks('notice_closed', 'loading_started')), 'loading'],
      ['speaking', run(STARTED), 'speaking'],
      ['waiting', run(WAITING), 'waiting'],
      ['ending', run(ks('ending'), run(WAITING)), 'ending'],
    ];
    for (const [, before, want] of cases) {
      expect(phaseOf(before)).toBe(want);
      expect(trace(ks('credits_opened', 'credits_closed'), before)).toEqual(['credits', want]);
    }
  });

  it('push-to-talk ended by the Credits_Screen does not come back after it closes (R22.9)', () => {
    const listening = run(ks('listen_started'), run(ks('audio_idle'), run(STARTED)));
    expect(phaseOf(listening)).toBe('listening');
    // openCredits stops the session; the session ends while the Credits_Screen is open.
    expect(trace(ks('credits_opened', 'listen_ended', 'credits_closed'), listening)).toEqual(['credits', 'credits', 'waiting']);
  });

  it('a second open or close changes nothing (R22.9)', () => {
    const open = run(ks('credits_opened'), run(WAITING));
    expect(phaseStep(open, k('credits_opened'))).toBe(open);
    const closed = run(WAITING);
    expect(phaseStep(closed, k('credits_closed'))).toBe(closed);
  });

  it('the order is credits, notice, listening, loading, ending, speaking, waiting (R22.10)', () => {
    const flags: (keyof PhaseModel)[] = ['credits', 'notice', 'listening', 'loading', 'ended', 'speaking'];
    const names: Phase[] = ['credits', 'notice', 'listening', 'loading', 'ending', 'speaking'];
    const none: PhaseModel = { notice: false, loading: false, speaking: false, listening: false, ended: false, credits: false };
    expect(phaseOf(none)).toBe('waiting');
    flags.forEach((flag, i) => {
      // This flag and every flag after it set: this flag's phase wins.
      const m = { ...none };
      for (const f of flags.slice(i)) m[f] = true;
      expect(phaseOf(m)).toBe(names[i]);
    });
  });

  it('never mutates its input, returns the same model when nothing changes, and ignores an unknown input', () => {
    const m = run(STARTED);
    const copy = { ...m };
    const next = phaseStep(m, k('audio_idle'));
    expect(m).toEqual(copy);
    expect(next).not.toBe(m);
    expect(Object.isFrozen(next)).toBe(true);
    expect(phaseStep(m, k('clip_started'))).toBe(m);
    expect(phaseStep(m, { kind: 'no_such_input' } as unknown as PhaseInput)).toBe(m);
  });
});

describe('phase rule source (dead-air-story-engine task 23.2; R22.12, R22.13)', () => {
  const PHASE_SRC = readFileSync('src/player/phase.ts', 'utf8');
  const MAIN_SRC = readFileSync('src/player/main.ts', 'utf8');
  /** The source without comments, so a word in a comment is not a use. */
  const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

  it('phase.ts imports nothing and names no DOM, clock, timer or media-query API', () => {
    const body = code(PHASE_SRC);
    expect(body).not.toMatch(/\bimport\b|\brequire\(/);
    expect(body).not.toMatch(/\b(document|window|globalThis|navigator|localStorage|Date|performance|setTimeout|setInterval|requestAnimationFrame|matchMedia)\b/);
  });

  it('main.ts writes data-phase in one place, from phaseOf', () => {
    const body = code(MAIN_SRC);
    const writes = body.match(/dataset\.phase\s*=|dataset\[\s*['"]phase['"]\s*\]\s*=|setAttribute\(\s*['"]data-phase['"]|setData\(\s*[\w.]+\s*,\s*['"]phase['"]/g) ?? [];
    expect(writes).toHaveLength(1);
    expect(body).toMatch(/setData\(document\.body, 'phase', phaseOf\(phaseModel\)\)/);
  });
});

describe('phase rule property (dead-air-story-engine task 23.3)', () => {
  // Feature: dead-air-story-engine, Property 23: exactly one phase, and the Credits_Screen gives back the phase before it.
  // Validates: Requirements 22.1, 22.9, 22.10.
  it('Property 23: always exactly one phase; closing the Credits_Screen gives back the phase before it', () => {
    const phaseSet = new Set<string>(PHASES);
    fc.assert(
      fc.property(fc.array(arbInput, { maxLength: 40 }), fc.array(arbNonCredits, { maxLength: 20 }), (head, during) => {
        // `head` may hold any inputs, Credits_Screen ones too; it ends with the Credits_Screen closed.
        const a = [...head, k('credits_closed')];
        const before = run(a);
        // Exactly one phase after every input, Credits_Screen inputs included.
        const all = trace([...a, k('credits_opened'), ...during, k('credits_closed')]);
        expect(all.every((p) => phaseSet.has(p))).toBe(true);
        expect(PHASES.filter((p) => p === phaseOf(before))).toHaveLength(1);
        // While open: credits after every input.
        expect(trace([k('credits_opened'), ...during], before).every((p) => p === 'credits')).toBe(true);
        // Closing gives back what the same inputs give without the Credits_Screen (R22.9).
        const closed = run([k('credits_opened'), ...during, k('credits_closed')], before);
        expect(phaseOf(closed)).toBe(phaseOf(run(during, before)));
        expect(closed).toEqual(run(during, before));
        // With nothing in between: the phase before it opened.
        expect(phaseOf(run(ks('credits_opened', 'credits_closed'), before))).toBe(phaseOf(before));
      }),
      RUNS,
    );
  });
});
