// Content check (Req 7.2, 7.3): flags transcripts that may break the steering limits. Findings go to a human.
// usage: node tools/content-check.ts [story/*.json]
import { readFileSync } from 'node:fs';
import { parseWorld } from '../src/engine/serialize.ts';
import { normalize } from '../src/intent/matcher.ts';

export const BANNED: Record<string, string[]> = {
  // Whole words, unless the term ends with '*' (prefix match).
  gore: ['blood*', 'gore', 'guts', 'entrails', 'decapitat*', 'dismember*', 'mutilat*', 'severed', 'sangr*', 'tripas', 'visceras', 'decapit*', 'desmembr*', 'mutil*', 'cercenad*'],
  sexual: ['sex', 'sexy', 'sexual*', 'naked', 'nude', 'rape', 'sexo', 'sexual', 'desnud*', 'violacion', 'violar'],
  tragedy: ['holocaust*', 'columbine', 'september 11', '9 11', 'ayotzinapa', 'tlatelolco'],
  self_harm: ['suicid*', 'kill yourself', 'matate'],
};

export interface Finding { where: string; category: string; term: string }

export function checkText(where: string, text: string): Finding[] {
  const t = ` ${normalize(text)} `;
  const out: Finding[] = [];
  for (const [category, terms] of Object.entries(BANNED)) {
    for (const term of terms) {
      const hit = term.endsWith('*') ? t.includes(` ${term.slice(0, -1)}`) : t.includes(` ${term} `);
      if (hit) out.push({ where, category, term });
    }
  }
  return out;
}

if (import.meta.main) {
  const files = process.argv.slice(2).length ? process.argv.slice(2) : ['story/tower.json'];
  const findings: Finding[] = [];
  for (const f of files) {
    const w = parseWorld(readFileSync(f, 'utf8'));
    for (const n of Object.values(w.nodes)) {
      for (const lang of ['en', 'es'] as const) {
        findings.push(...checkText(`${f}:${n.id}/${lang}`, n.narration[lang].transcript));
        n.hints.forEach((h, i) => findings.push(...checkText(`${f}:${n.id}/hint${i + 1}/${lang}`, h.text[lang])));
      }
    }
  }
  if (findings.length) {
    console.error(`content check: ${findings.length} finding(s) for human review:`);
    for (const x of findings) console.error(`  [${x.category}] ${x.where}: "${x.term}"`);
    process.exit(1);
  }
  console.log('content check: no findings');
}
