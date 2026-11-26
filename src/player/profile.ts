// Profile logic for the Radio_UI (haunted-radio-ui R6.2, R10.5, R10.8, R11).
// Pure and browser-safe: no localStorage, no DOM, no network, no console. main.ts does the storage calls inside `try`.
import { sanitizeName } from '../intent/answer.ts';
import type { UiStrings } from './i18n.ts';

/** The optional name and city from the Notice_Screen. null means "not given". */
export interface Profile { name: string | null; city: string | null }

/** The only browser storage key for the Profile (R11.1). */
export const PROFILE_KEY = 'deadair.profile';
/** Longest name or city, in UTF-16 code units, the same unit as the fields' `maxlength` (R10.5, R11.1, R11.5). */
export const PROFILE_MAX = 40;

/** Field from the Notice_Screen: trim; empty -> null; otherwise sanitizeName (R11.1, R11.4). */
export function profileField(raw: string): string | null {
  const t = raw.trim();
  return t === '' ? null : sanitizeName(t);
}

/** One stored field: not a string or longer than PROFILE_MAX -> null, checked before sanitizeName (R11.5). */
function storedField(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > PROFILE_MAX) return null;
  return sanitizeName(v);
}

/** Stored text to a Profile. Any parse error -> both null; a field that is not a string or is longer than 40
 *  characters -> that field null; the other field is kept (R11.5, R11.7 to R11.10). Never throws. */
export function parseProfile(stored: string | null): Profile {
  if (stored === null) return { name: null, city: null };
  let data: unknown;
  try { data = JSON.parse(stored); } catch { return { name: null, city: null }; }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return { name: null, city: null };
  const d = data as Record<string, unknown>;
  return { name: storedField(d.name), city: storedField(d.city) };
}

/** The Profile as stored text, read back by parseProfile. */
export function serializeProfile(p: Profile): string {
  return JSON.stringify({ name: p.name, city: p.city });
}

/** The live bulletin line: "Name, from City." / "Name." / null when there is no name (R6.2, R11.4, R11.9).
 *  Text is passed through literally; main.ts writes it with textContent (R11.3, R12.1). */
export function bulletinName(p: Profile, ui: UiStrings): string | null {
  if (!p.name) return null;
  return p.city ? `${p.name}, ${ui.from} ${p.city}.` : `${p.name}.`;
}
