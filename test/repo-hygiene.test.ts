import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('repo hygiene (hackathon rule)', () => {
  it('.kiro exists at the repo root', () => {
    expect(existsSync('.kiro')).toBe(true);
  });
  it('.gitignore never ignores .kiro', () => {
    const lines = readFileSync('.gitignore', 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    const bad = lines.filter((l) => /^\/?\.kiro(\/|\*)?$/.test(l) || l === '.*');
    expect(bad).toEqual([]);
  });
});
