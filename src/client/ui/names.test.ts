import { describe, expect, it } from 'vitest';
import { Rng } from '../../core/rng';
import { sanitizeName } from './format';
import { generateName } from './names';

describe('name generator', () => {
  it('is deterministic for a given random source', () => {
    const a = new Rng(7);
    const b = new Rng(7);
    for (let i = 0; i < 50; i++) expect(generateName(() => a.next())).toBe(generateName(() => b.next()));
  });

  it('produces capitalized, pronounceable names that survive sanitizing', () => {
    const rng = new Rng(1234);
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const name = generateName(() => rng.next());
      seen.add(name);
      expect(name).toMatch(/^[A-Z][a-z]{2,11}$/);
      expect(name).not.toMatch(/[aeiouy]{3}/i);
      expect(name).not.toMatch(/[^aeiouy]{4}/i);
      expect(sanitizeName(name)).toBe(name);
    }
    expect(seen.size).toBeGreaterThan(600);
  });

  it('copes with degenerate random sources', () => {
    expect(generateName(() => 0)).toMatch(/^[A-Z][a-z]+$/);
    expect(generateName(() => 0.999999)).toMatch(/^[A-Z][a-z]+$/);
    expect(generateName(() => 1)).toMatch(/^[A-Z][a-z]+$/);
  });
});
