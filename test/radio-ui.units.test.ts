import { describe, expect, it } from 'vitest';
import { copyrightLine, creditLine, voiceRows } from '../src/player/credits.ts';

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
