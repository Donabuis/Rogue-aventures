import { describe, expect, it } from 'vitest';
import { createWorldGenerator } from '../../generator';
import { biomeChunks, countGrowth, emptyCount } from './sample';

describe('flora statistics', () => {
  it('reports growth per chunk by biome and the generation time', () => {
    const gen = createWorldGenerator(1337);
    const chunks = biomeChunks(gen, 16);
    for (const [key, list] of chunks) {
      const n = emptyCount();
      for (const c of list) countGrowth(gen, c, n);
      const k = Math.max(1, list.length);
      const t0 = performance.now();
      for (const c of list) gen.generateChunk(c.cx, c.cz);
      const ms = (performance.now() - t0) / k;
      console.log(
        `${key.padEnd(10)} chunks ${String(list.length).padStart(2)}  blocks/chunk ${(n.total / k).toFixed(0).padStart(5)}  leaves ${(n.leaves / k).toFixed(0).padStart(5)}  wood ${(n.wood / k).toFixed(0).padStart(4)}  small ${(n.small / k).toFixed(0).padStart(4)}  other ${(n.other / k).toFixed(0).padStart(4)}  gen ${ms.toFixed(1)} ms`,
      );
      expect(list.length).toBeGreaterThan(0);
    }
  }, 120_000);
});
