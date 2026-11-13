// The Line_Catalog on disk: every spoken line, which of them still lack audio, and the voice check.
// Shared by the build, the MCP server and the release gate. Erasable TypeScript, no dependencies.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clipFile, lineCatalog } from '../src/engine/assets.ts';
import { checkClip } from '../src/engine/clip-checks.ts';
import { parseWorld } from '../src/engine/serialize.ts';
import type { CastEntry, Lang, Line, ManifestEntry, SystemLinesFile } from '../src/engine/types.ts';
import { renderKey } from './audio-measure.ts';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const WORLD_FILES = ['story/tower.json', 'story/maze.json', 'story/booth.json'] as const;
export const ALLOWED_LICENSES = ['Apache-2.0', 'MIT', 'BSD-2-Clause', 'BSD-3-Clause', 'CC0-1.0', 'Unlicense'] as const;

export type PendingReason = 'missing_file' | 'missing_manifest_entry' | 'failed_gate' | 'stale';
export type IdCode = 'invalid_id' | 'unknown_id';
export type IdCheck = { ok: true; line: Line } | { ok: false; code: IdCode };

/** Load the worlds and system-lines.json under `root` and build the whole Line_Catalog. */
export function catalog(root: string = ROOT): Line[] {
  const worlds = WORLD_FILES.map((f) => parseWorld(readFileSync(join(root, f), 'utf8')));
  const system = JSON.parse(readFileSync(join(root, 'story/system-lines.json'), 'utf8')) as SystemLinesFile;
  return lineCatalog(worlds, system);
}

// Line_Id grammar (R4.4): 3 to 5 segments of [a-z0-9_]{1,32}, last one en or es, at most 128 characters.
// `$` without the m flag does not match before a trailing line feed.
const ID_GRAMMAR = /^[a-z0-9_]{1,32}(?:\/[a-z0-9_]{1,32}){1,3}\/(?:en|es)$/;

/** Grammar first, then exact Set.has. No trimming, case folding, normalization or decoding (R6.7). */
export function checkId(x: unknown, lines: Line[] = catalog()): IdCheck {
  if (typeof x !== 'string' || x.length > 128 || !ID_GRAMMAR.test(x)) return { ok: false, code: 'invalid_id' };
  const ids = new Set(lines.map((l) => l.id));
  if (!ids.has(x)) return { ok: false, code: 'unknown_id' };
  return { ok: true, line: lines.find((l) => l.id === x)! };
}

/** The Manifest as a list. A missing, unreadable or malformed file counts as empty (R5.7). */
export function readManifest(root: string = ROOT): ManifestEntry[] {
  try {
    const v: unknown = JSON.parse(readFileSync(join(root, 'public/audio/manifest.json'), 'utf8'));
    return Array.isArray(v) ? (v.filter((e) => typeof e === 'object' && e !== null) as ManifestEntry[]) : [];
  } catch {
    return [];
  }
}

export function readCast(root: string = ROOT): CastEntry[] {
  const v: unknown = JSON.parse(readFileSync(join(root, 'story/cast.json'), 'utf8'));
  return Array.isArray(v) ? (v as CastEntry[]) : [];
}

/** The Host_Voice of a language, or undefined. Does not check clearance. */
export function hostVoice(cast: CastEntry[], lang: Lang): CastEntry | undefined {
  return cast.find((c) => c.voiceId === `host-${lang}` && c.engine === 'zonos3' && c.lang === lang);
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/**
 * Why a Line still needs audio, or null. Order: missing_file, missing_manifest_entry, failed_gate, stale (R5.7, R5.8, R5.13).
 * `host` is the Host_Voice of the Line's language; without it the render key cannot match, so the Line is stale.
 * Only the Manifest decides: the Cache_Index is never read.
 */
export function pendingReason(line: Line, manifest: ManifestEntry[], host: CastEntry | undefined, root: string = ROOT): PendingReason | null {
  if (!existsSync(join(root, 'public', clipFile(line.id)))) return 'missing_file';
  const entry = manifest.find((e) => e.ref === line.id);
  if (!entry) return 'missing_manifest_entry';
  if (!finite(entry.durationSec) || !finite(entry.integratedLufs) || !checkClip({ durationSec: entry.durationSec, lufs: entry.integratedLufs }).ok) return 'failed_gate';
  if (!host || typeof entry.renderKey !== 'string' || entry.renderKey !== renderKey('zonos3', host, line.text)) return 'stale';
  return null;
}

export type VoiceCheck =
  | { ok: true; voice: CastEntry }
  | { ok: false; condition: 'a' | 'b' | 'c' | 'd' | 'missing' | 'unreadable'; message: string };

/** R12.1: the Host_Voice of `lang` is not a clone (a), is a documented synthetic clip (b), has a THIRD_PARTY.md row (c) with an allowed license (d). */
export function voiceCleared(lang: Lang, root: string = ROOT): VoiceCheck {
  let cast: CastEntry[];
  let thirdParty: string;
  try {
    cast = readCast(root);
    thirdParty = readFileSync(join(root, 'THIRD_PARTY.md'), 'utf8');
  } catch {
    return { ok: false, condition: 'unreadable', message: 'cast or THIRD_PARTY.md cannot be read' };
  }
  const voice = hostVoice(cast, lang);
  if (!voice) return { ok: false, condition: 'missing', message: `no host voice for ${lang}` };
  if (voice.clonesRealPerson !== false) return { ok: false, condition: 'a', message: 'clonesRealPerson is not false' };
  const refPath = typeof voice.reference === 'string' && voice.reference ? resolve(root, voice.reference) : '';
  const inside = refPath !== '' && !relative(root, refPath).startsWith('..') && refPath.startsWith(root + sep);
  if (typeof voice.referenceOrigin !== 'string' || !voice.referenceOrigin.startsWith('Synthetic:') || !inside || !existsSync(refPath)) {
    return { ok: false, condition: 'b', message: 'reference is not a documented synthetic clip' };
  }
  const license = voice.license;
  const row = thirdParty.split('\n').some((l) => l.trimStart().startsWith('|') && hasToken(l, voice.voiceId) && typeof license === 'string' && license !== '' && l.includes(license));
  if (!row) return { ok: false, condition: 'c', message: 'no THIRD_PARTY.md row with the voice id and its license' };
  if (!(ALLOWED_LICENSES as readonly string[]).includes(license)) return { ok: false, condition: 'd', message: 'license is not on the allowed list' };
  return { ok: true, voice };
}

function hasToken(text: string, token: string): boolean {
  let i = text.indexOf(token);
  const word = /[A-Za-z0-9_-]/;
  while (i !== -1) {
    if (!word.test(text[i - 1] ?? ' ') && !word.test(text[i + token.length] ?? ' ')) return true;
    i = text.indexOf(token, i + 1);
  }
  return false;
}

export interface CatalogIssue { id: string; criterion: 2 | 3 | 4 | 5; message: string }

/** R4.2 to R4.5: shape, unique ids, id grammar, injective clip paths inside public/audio. Empty list means valid. */
export function validateCatalog(lines: Line[] = catalog()): CatalogIssue[] {
  const issues: CatalogIssue[] = [];
  const idsSeen = new Set<string>();
  const pathOwner = new Map<string, string>();
  const audioDir = resolve('/r/public/audio') + sep;
  for (const l of lines) {
    const id = String(l.id);
    if (!['en', 'es'].includes(l.lang) || !['world_clip', 'system_phrase', 'bulletin_stinger'].includes(l.kind) || typeof l.text !== 'string' || l.text.length < 1 || l.text.length > 700 || !id.endsWith(`/${l.lang}`)) {
      issues.push({ id, criterion: 2, message: 'lang, kind or text (1..700 characters) is invalid, or the id does not end in its language' });
    }
    if (idsSeen.has(id)) issues.push({ id, criterion: 3, message: 'duplicate Line_Id' });
    idsSeen.add(id);
    if (typeof l.id !== 'string' || l.id.length > 128 || !ID_GRAMMAR.test(l.id)) {
      issues.push({ id, criterion: 4, message: 'Line_Id breaks the grammar' });
      continue;
    }
    const abs = resolve('/r/public', clipFile(l.id));
    if (!abs.startsWith(audioDir) || l.id.split('/').includes('..')) issues.push({ id, criterion: 5, message: 'clip path leaves public/audio' });
    const other = pathOwner.get(abs);
    if (other !== undefined && other !== id) issues.push({ id, criterion: 5, message: `clip path collides with ${other}` });
    else pathOwner.set(abs, id);
  }
  return issues;
}
