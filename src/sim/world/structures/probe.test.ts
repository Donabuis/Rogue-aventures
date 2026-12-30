import { describe, it } from 'vitest';
import { createWorldGenerator } from '../generator';

describe('probe', () => {
  it('runs', () => {
    for (const seed of [1337, 77, 20240611]) {
      const gen = createWorldGenerator(seed);
      let t0 = performance.now();
      const pois = gen.poisInArea(-900, -900, 900, 900);
      console.log(seed, 'pois', pois.length, (performance.now() - t0).toFixed(1), 'ms');
      const byZone = new Map<string, string[]>();
      for (const p of pois) byZone.set(p.zoneId, [...(byZone.get(p.zoneId) ?? []), `${p.type}/${p.variant}`]);
      for (const [z, list] of byZone) console.log(z, gen.zoneById(z)?.biome, list.join(' '));
      t0 = performance.now();
      let n = 0;
      for (let cz = -3; cz <= 3; cz++) for (let cx = -3; cx <= 3; cx++, n++) gen.generateChunk(cx, cz);
      console.log('chunks', ((performance.now() - t0) / n).toFixed(2), 'ms avg');
      t0 = performance.now();
      let markers = 0;
      for (const p of pois) markers += gen.poiDetail(p.id)?.markers.length ?? 0;
      console.log('details', (performance.now() - t0).toFixed(1), 'ms', markers, 'markers');
      console.log(pois.slice(0, 14).map((p) => p.name).join(' | '));
    }
  });
});
