// Credits parsing for the Credits_Screen (haunted-radio-ui R13.3, R13.5, R13.6).
// Pure string functions over the text of NOTICE and THIRD_PARTY.md: no fs, no fetch, no DOM.
// tools/gen-credits.ts reads the files and writes src/player/credits.generated.ts from these results.

export interface VoiceRow {
  /** The "Asset" cell of the row. */
  asset: string;
  /** The whole "Voice or model id" cell, for example `host-en = ZONOS3-Mini, speaker = …`. */
  voiceId: string;
  /** The "License" cell of the row. */
  license: string;
}

/** Split into lines, dropping a leading BOM and any CR left by a Windows checkout. */
function lines(text: string): string[] {
  return text.replace(/^\uFEFF/, '').split(/\r?\n/);
}

// A quoted span on one line. The opening quote follows the line start, a space, `(` or `:`, and the closing quote is
// followed by the line end, a space or punctuation, so an apostrophe inside a word ("work's") never opens a quote.
const QUOTED = /(?:^|[\s(:])(?:'([^'\n]+)'|"([^"\n]+)"|\u201C([^\u201D\n]+)\u201D)(?=$|[\s.,;:)])/m;

/** The quoted line in NOTICE: "Based on Dead Air (La Hora Muerta) by the Dead Air team" (R13.3). Throws if absent. */
export function creditLine(notice: string): string {
  const m = QUOTED.exec(lines(notice).join('\n'));
  const text = (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim();
  if (text === '') throw new Error('NOTICE has no quoted credit line');
  return text;
}

/** The first line of NOTICE, the copyright line (R13.5). Leading blank lines are skipped; throws if NOTICE is blank. */
export function copyrightLine(notice: string): string {
  const first = lines(notice).map((l) => l.trim()).find((l) => l !== '');
  if (first === undefined) throw new Error('NOTICE is empty');
  return first;
}

/** Cells of a markdown table row, or null when the line is not a table row. `\|` is a literal pipe. */
function cells(line: string): string[] | null {
  const t = line.trim();
  if (!t.startsWith('|')) return null;
  const parts = t.slice(1).split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());
  if (t.endsWith('|') && !t.endsWith('\\|')) parts.pop();
  return parts;
}

const SEPARATOR_CELL = /^:?-+:?$/;
/** `<role>-<lang> =` at the start of the "Voice or model id" cell: host-en, host-es, narrator-en, narrator-es today. */
const VOICE_ID = /^[a-z][a-z0-9]*-[a-z]{2,3}\s*=/;

/** Voice rows of THIRD_PARTY.md: rows whose "Voice or model id" cell starts with `<role>-<lang> =`
 *  (host-en, host-es, narrator-en, narrator-es today), each with its Asset and License cells (R13.6).
 *  Rows keep table order. Tables without a "Voice or model id" column are ignored. */
export function voiceRows(thirdPartyMd: string): VoiceRow[] {
  const out: VoiceRow[] = [];
  let cols: { asset: number; voiceId: number; license: number } | null = null;
  for (const line of lines(thirdPartyMd)) {
    const row = cells(line);
    if (row === null) {
      cols = null; // a non-table line ends the current table
      continue;
    }
    if (cols === null) {
      const names = row.map((c) => c.toLowerCase());
      const voiceId = names.indexOf('voice or model id');
      if (voiceId === -1) {
        cols = { asset: -1, voiceId: -1, license: -1 }; // a table we do not read
        continue;
      }
      const asset = names.indexOf('asset');
      const license = names.indexOf('license');
      if (asset === -1 || license === -1) throw new Error('THIRD_PARTY.md voice table needs Asset and License columns');
      cols = { asset, voiceId, license };
      continue;
    }
    if (cols.voiceId === -1 || row.every((c) => SEPARATOR_CELL.test(c))) continue;
    const id = row[cols.voiceId] ?? '';
    if (!VOICE_ID.test(id)) continue;
    out.push({ asset: row[cols.asset] ?? '', voiceId: id, license: row[cols.license] ?? '' });
  }
  return out;
}
