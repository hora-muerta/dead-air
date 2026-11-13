// CLI: node --experimental-strip-types tools/validate-world.ts story/tower.json
import { readFileSync } from 'node:fs';
import { parseWorld } from '../src/engine/serialize.ts';
import { formatErrors, validateWorld } from '../src/engine/validate.ts';

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('usage: validate-world <world.json>...');
  process.exit(2);
}
let failed = false;
for (const f of files) {
  const errors = validateWorld(parseWorld(readFileSync(f, 'utf8')));
  if (errors.length) {
    failed = true;
    console.error(`${f}: ${errors.length} error(s)\n${formatErrors(errors)}`);
  } else {
    console.log(`${f}: ok`);
  }
}
process.exit(failed ? 1 : 0);
