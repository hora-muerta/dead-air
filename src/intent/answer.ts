// Lock answers: the engine compares normalized tokens. Number words become digits so "seven three", "73",
// "siete tres" and "7-3" are the same answer.
import { normalize } from './matcher.ts';

const DIGITS: Record<string, string> = {
  zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
  cero: '0', uno: '1', una: '1', un: '1', dos: '2', tres: '3', cuatro: '4', cinco: '5', seis: '6', siete: '7', ocho: '8', nueve: '9',
};

/** Tokens after normalize, number words -> digits, digit runs split ("73" -> "7 3"). */
export function answerTokens(text: string): string[] {
  return normalize(text)
    .split(' ')
    .filter(Boolean)
    .flatMap((t) => (/^\d+$/.test(t) ? t.split('') : [DIGITS[t] ?? t]));
}

/** True if the answer's tokens appear contiguously in the utterance's tokens. Empty answers never match. */
export function containsAnswer(utterance: string, answer: string): boolean {
  const u = answerTokens(utterance);
  const a = answerTokens(answer);
  if (a.length === 0 || u.length < a.length) return false;
  for (let i = 0; i + a.length <= u.length; i++) {
    let ok = true;
    for (let j = 0; j < a.length; j++) if (u[i + j] !== a[j]) { ok = false; break; }
    if (ok) return true;
  }
  return false;
}

/**
 * Player names are short free text: strip anything that is not a letter, digit, space, hyphen or apostrophe.
 * Idempotent: sanitizeName(sanitizeName(x)) === sanitizeName(x).
 */
export function sanitizeName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  // NFC first so a decomposed "José" keeps its accent. Stripping can leave jamo that compose ("가<ᆨ" -> "각"),
  // so normalize again. Composition only shortens text, so the 40-unit cut comes after it.
  let clean = raw.normalize('NFC').replace(/[^\p{L}\p{N} '-]/gu, '').replace(/\s+/g, ' ').trim().normalize('NFC').slice(0, 40);
  if (/[\uD800-\uDBFF]$/.test(clean)) clean = clean.slice(0, -1); // the cut split a surrogate pair
  clean = clean.trim(); // the cut can end on a space
  return clean.length >= 1 ? clean : null;
}
