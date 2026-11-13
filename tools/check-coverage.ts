// CLI: node tools/check-coverage.ts [root]
// Release gate: every Line of the Line_Catalog must have a clip that is in the Manifest, within the audio gate and not stale.
// Exits 1 and names each pending Line_Id with its Pending_Reason. The optional root is a repository copy (used by tests).
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CastEntry, Lang } from '../src/engine/types.ts';
import { catalog, hostVoice, pendingReason, readCast, readManifest, type PendingReason } from './line-catalog.ts';

const root = process.argv[2] ? resolve(process.argv[2]) : resolve(dirname(fileURLToPath(import.meta.url)), '..');

let pending: { id: string; reason: PendingReason }[];
let total: number;
try {
  const lines = catalog(root);
  const manifest = readManifest(root);
  let cast: CastEntry[] = [];
  try {
    cast = readCast(root);
  } catch {
    // No readable cast: no Host_Voice, so every Line with a clip counts as stale.
  }
  const hosts: Record<Lang, CastEntry | undefined> = { en: hostVoice(cast, 'en'), es: hostVoice(cast, 'es') };
  total = lines.length;
  pending = [];
  for (const line of lines) {
    const reason = pendingReason(line, manifest, hosts[line.lang], root);
    if (reason) pending.push({ id: line.id, reason });
  }
} catch (e) {
  console.error(`coverage FAILED: cannot load the Line_Catalog: ${(e as Error).message}`);
  process.exit(1);
}

if (pending.length) {
  console.error(`coverage FAILED: ${pending.length} of ${total} Lines pending`);
  for (const p of pending) console.error(`  ${p.id}: ${p.reason}`);
  process.exit(1);
}
console.log(`coverage OK: ${total} Lines`);
