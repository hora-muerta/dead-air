import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyrightLine, creditLine, voiceRows } from '../src/player/credits.ts';
import { CREDITS } from '../src/player/credits.generated.ts';
import { renderCredits } from '../tools/gen-credits.ts';
import { clearInert, setInertExcept } from '../src/player/inert.ts';
import { UI } from '../src/player/i18n.ts';
import { joinLive } from '../src/player/routing.ts';
import { WebAudioSpatialMixer } from '../src/adapters/web-audio-mixer.ts';
import { installFakeAudio, type FakeContext, type FakeSource } from './contract/fake-audio.ts';

describe('credits parsers (examples)', () => {
  const notice = [
    'Dead Air (La Hora Muerta). Copyright (C) 2026 The Dead Air team.',
    '',
    "any copy of the work's code must show, in its credits, the line",
    "'Based on Dead Air (La Hora Muerta) by the Dead Air team' with a link.",
  ].join('\r\n');

  it('creditLine returns the quoted span and ignores apostrophes inside words', () => {
    expect(creditLine(notice)).toBe('Based on Dead Air (La Hora Muerta) by the Dead Air team');
  });

  it('creditLine throws when NOTICE has no quoted line', () => {
    expect(() => creditLine('Dead Air. Copyright (C) 2026.\nNo quote here.\n')).toThrow();
  });

  it('copyrightLine returns the first line without BOM or CR', () => {
    expect(copyrightLine('\uFEFF' + notice)).toBe('Dead Air (La Hora Muerta). Copyright (C) 2026 The Dead Air team.');
  });

  it('voiceRows keeps only `<role>-<lang> =` rows of the voice table, in order', () => {
    const md = [
      '| Asset | License | Voice or model id |',
      '|---|---|---|',
      '| Host EN | Apache-2.0 | host-en = ZONOS3-Mini |',
      '| Runtime | MIT | zonos3-server ggml CUDA |',
      '| Narrator ES | Unlicense | narrator-es = es_MX-ald-medium |',
      '',
      '| Advisory | License | Decision |',
      '|---|---|---|',
      '| x-en = y | MIT | not a voice table |',
    ].join('\n');
    expect(voiceRows(md)).toEqual([
      { asset: 'Host EN', voiceId: 'host-en = ZONOS3-Mini', license: 'Apache-2.0' },
      { asset: 'Narrator ES', voiceId: 'narrator-es = es_MX-ald-medium', license: 'Unlicense' },
    ]);
  });
});

describe('credits freshness (haunted-radio-ui task 11.2; R13.3, R13.5, R13.6)', () => {
  // Paths are relative to the repository root, where Vitest runs. A Windows checkout may turn LF into CRLF.
  const read = (path: string): string => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
  const notice = read('NOTICE');
  const thirdParty = read('THIRD_PARTY.md');

  it('the committed credits.generated.ts matches renderCredits of the real NOTICE and THIRD_PARTY.md', () => {
    expect(read('src/player/credits.generated.ts'), 'credits.generated.ts is stale: run `npm run gen:credits`').toBe(
      renderCredits(notice, thirdParty),
    );
  });

  it('CREDITS.repositoryUrl is the Repository_Link', () => {
    expect(CREDITS.repositoryUrl).toBe('https://github.com/hora-muerta/dead-air');
  });

  it('CREDITS.voices equals voiceRows of THIRD_PARTY.md (R13.6)', () => {
    expect(CREDITS.voices).toEqual(voiceRows(thirdParty));
  });

  it('CREDITS.creditLine is the NOTICE credit line (R13.3)', () => {
    expect(CREDITS.creditLine).toBe('Based on Dead Air (La Hora Muerta) by the Dead Air team');
  });
});

describe('WebAudioSpatialMixer static cue and resume (haunted-radio-ui task 10.3)', () => {
  // The shared fake records only a stopped flag; here each buffer source also counts its start() and stop() calls.
  type CountedSource = FakeSource & { starts: number; stops: number };
  const g = globalThis as Record<string, unknown>;
  const saved = { AudioContext: g.AudioContext, PannerNode: g.PannerNode };
  let ctx: FakeContext;

  beforeEach(() => {
    ctx = installFakeAudio();
    const make = ctx.createBufferSource.bind(ctx);
    ctx.createBufferSource = () => {
      const s = make() as CountedSource;
      const start = s.start.bind(s);
      const stop = s.stop.bind(s);
      s.starts = 0; s.stops = 0;
      s.start = () => { s.starts++; start(); };
      s.stop = () => { s.stops++; stop(); };
      return s;
    };
  });
  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete g[k]; else g[k] = v; }
  });

  const ready = async () => {
    const m = new WebAudioSpatialMixer();
    await m.init({ reverbRef: 'ir/stairwell', wetGain: 0.4 });
    return m;
  };
  /** Plays one cue and returns the buffer source it created. */
  const cue = (m: WebAudioSpatialMixer, name: string): CountedSource => {
    const n = ctx.created.length;
    m.playCue(name);
    const made = ctx.created.slice(n);
    expect(made).toHaveLength(1);
    return made[0] as CountedSource;
  };
  const playing = (s: CountedSource) => s.starts === 1 && s.stops === 0;

  it('two ui/static cues leave one static playing: the first was stopped (R3.13)', async () => {
    const m = await ready();
    const first = cue(m, 'ui/static');
    const second = cue(m, 'ui/static');
    expect(first.starts).toBe(1);
    expect(first.stops).toBe(1);
    expect(playing(second)).toBe(true);
  });

  it('another cue does not stop the static (R3.13)', async () => {
    const m = await ready();
    const stat = cue(m, 'ui/static');
    const bump = cue(m, 'bump');
    expect(playing(stat)).toBe(true);
    expect(playing(bump)).toBe(true);
  });

  it('a static that has ended is not stopped again by the next static (R3.13)', async () => {
    const m = await ready();
    const first = cue(m, 'ui/static');
    first.onended?.();
    const second = cue(m, 'ui/static');
    expect(first.stops).toBe(0);
    expect(playing(second)).toBe(true);
  });

  it('dispose() stops the current static (R3.13)', async () => {
    const m = await ready();
    const stat = cue(m, 'ui/static');
    m.dispose();
    expect(stat.stops).toBe(1);
  });

  it('suspend() then resume() call the context suspend and resume, in that order (R13.9, R13.11)', async () => {
    const m = await ready();
    const suspend = vi.spyOn(ctx, 'suspend');
    const resume = vi.spyOn(ctx, 'resume');
    m.suspend();
    m.resume();
    expect(suspend).toHaveBeenCalledTimes(1);
    expect(resume).toHaveBeenCalledTimes(1);
    expect(suspend.mock.invocationCallOrder[0]!).toBeLessThan(resume.mock.invocationCallOrder[0]!);
  });
});

describe('WebAudioSpatialMixer pauseVoice and resumeVoice (haunted-radio-ui task 14.7, R13.9, R13.11)', () => {
  const g = globalThis as Record<string, unknown>;
  const had = 'speechSynthesis' in g;
  const saved = g.speechSynthesis;
  /** A fake Browser_Voice with the given state; pause() sets paused, as the real one does. */
  const fakeVoice = (state: { speaking?: boolean; pending?: boolean; paused?: boolean }) => {
    const v = { speaking: false, pending: false, paused: false, ...state, pause: vi.fn(() => { v.paused = true; }), resume: vi.fn(() => { v.paused = false; }) };
    g.speechSynthesis = v;
    return v;
  };
  afterEach(() => {
    if (had) g.speechSynthesis = saved; else delete g.speechSynthesis;
  });

  it('pauses a speaking voice and returns true', () => {
    const v = fakeVoice({ speaking: true });
    expect(new WebAudioSpatialMixer().pauseVoice()).toBe(true);
    expect(v.pause).toHaveBeenCalledTimes(1);
  });

  it('pauses a pending voice and returns true', () => {
    const v = fakeVoice({ pending: true });
    expect(new WebAudioSpatialMixer().pauseVoice()).toBe(true);
    expect(v.pause).toHaveBeenCalledTimes(1);
  });

  it('returns false and does not pause an idle voice', () => {
    const v = fakeVoice({});
    expect(new WebAudioSpatialMixer().pauseVoice()).toBe(false);
    expect(v.pause).not.toHaveBeenCalled();
  });

  it('returns false and does not pause again a voice that is already paused', () => {
    const v = fakeVoice({ speaking: true, paused: true });
    expect(new WebAudioSpatialMixer().pauseVoice()).toBe(false);
    expect(v.pause).not.toHaveBeenCalled();
  });

  it('resumeVoice() calls resume', () => {
    const v = fakeVoice({ speaking: true, paused: true });
    new WebAudioSpatialMixer().resumeVoice();
    expect(v.resume).toHaveBeenCalledTimes(1);
  });

  it('with no speechSynthesis both are no-ops and pauseVoice returns false', () => {
    delete g.speechSynthesis;
    const m = new WebAudioSpatialMixer();
    expect(m.pauseVoice()).toBe(false);
    expect(() => m.resumeVoice()).not.toThrow();
  });
});

describe('Credits_Screen inert background (haunted-radio-ui task 14.7, Open Question 9; examples)', () => {
  it('opening sets inert on every other element, not on the kept one, and returns only the ones it changed', () => {
    const credits = { inert: false };
    const skip = { inert: false };
    const notice = { inert: false };
    const radio = { inert: true }; // already inert for another reason
    const changed = setInertExcept(credits, [skip, credits, notice, radio]);
    expect(changed).toHaveLength(2);
    expect(changed[0]).toBe(skip);
    expect(changed[1]).toBe(notice);
    expect([credits.inert, skip.inert, notice.inert, radio.inert]).toEqual([false, true, true, true]);
  });
  it('closing clears only what that opening changed; the element inert before stays inert', () => {
    const credits = { inert: false };
    const skip = { inert: false };
    const notice = { inert: false };
    const radio = { inert: true };
    clearInert(setInertExcept(credits, [skip, credits, notice, radio]));
    expect([credits.inert, skip.inert, notice.inert, radio.inert]).toEqual([false, false, false, true]);
  });
});

describe('menu UI_String names the arrow keys, not Tab (haunted-radio-ui task 1.1, task 18 review; R2.3, R2.4, R2.10)', () => {
  // The Dial is a radio group: the arrow keys pick the Station and Tab leaves the group.
  // One pattern per locale. A locale in UI with no pattern here fails, so a new locale must add one.
  const ARROW_WORD: Readonly<Record<string, RegExp>> = { en: /arrow/i, es: /flecha/i };

  it.each(Object.keys(UI))('%s: menu names the arrow keys and does not mention Tab', (lang) => {
    const arrows = ARROW_WORD[lang];
    if (!arrows) throw new Error(`locale "${lang}" in UI has no arrow-key pattern in this test`);
    const menu: string = UI[lang as keyof typeof UI].menu;
    expect(menu).toMatch(arrows);
    expect(menu).not.toMatch(/\btab\b/i);
  });
});

describe('joinLive: one Live_Region text per routed batch (haunted-radio-ui task 14.3 follow-up; R8.3, R8.6)', () => {
  it('keeps the texts in order, joined with a single space', () => {
    expect(joinLive(['Two beeps, and the lock gives.', 'You push the door.', '¿Me lo repites?'])).toBe(
      'Two beeps, and the lock gives. You push the door. ¿Me lo repites?',
    );
  });

  it('gives null for an empty list and for blank texts only', () => {
    expect(joinLive([])).toBeNull();
    expect(joinLive(['', '  '])).toBeNull();
  });

  it('adds ". " after a text without final punctuation; a single or last text stays as it is', () => {
    expect(joinLive(['Options. 1: the front door', 'Say that again?'])).toBe('Options. 1: the front door. Say that again?');
    expect(joinLive(['Say that again?', 'Your options: 1. the stairs'])).toBe('Say that again? Your options: 1. the stairs');
    expect(joinLive(['Your options: 1. the stairs'])).toBe('Your options: 1. the stairs');
    // A colon, or a closing quote after the punctuation, already ends the text.
    expect(joinLive(['Your options:', 'She said "Run."', 'There are no exits.'])).toBe('Your options: She said "Run." There are no exits.');
  });
});
