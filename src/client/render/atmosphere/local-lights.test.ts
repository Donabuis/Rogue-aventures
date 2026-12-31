import { describe, expect, it } from 'vitest';
import { B } from '../../../content/blocks';
import { LightScan, MAX_LOCAL_LIGHTS } from './local-lights';

function scan(blocks: ReadonlyArray<readonly [number, number, number, number]>): LightScan {
  const s = new LightScan();
  const map = new Map(blocks.map(([x, y, z, id]) => [`${x},${y},${z}`, id]));
  for (let i = 0; i < 100; i++) if (s.step(0.5, 70, 0.5, (x, y, z) => map.get(`${x},${y},${z}`) ?? B.AIR)) break;
  return s;
}

describe('local light scan', () => {
  it('finds nothing in the dark', () => {
    const s = scan([]);
    expect(s.count).toBe(0);
    expect(s.tint.weight).toBe(0);
  });

  it('keeps the nearest lights, strongest first, and leaves out what is out of reach', () => {
    const s = scan([[9, 70, 0, B.LANTERN], [2, 70, 0, B.LANTERN], [-6, 70, 0, B.LANTERN], [0, 70, 10, B.LANTERN], [40, 70, 0, B.LANTERN]]);
    expect(s.count).toBe(MAX_LOCAL_LIGHTS);
    expect(s.found.map((f) => f.x)).toEqual([2, -6, 9]);
  });

  it('counts a cluster of lamps as one light', () => {
    const s = scan([[3, 70, 0, B.LANTERN], [3, 71, 0, B.LANTERN], [4, 70, 0, B.LANTERN], [-5, 70, 0, B.TORCH]]);
    expect(s.count).toBe(2);
    expect(s.found[1]?.x).toBe(-5);
  });

  it('reports the colour of the light around: amber among lanterns, blue among crystals', () => {
    const amber = scan([[3, 70, 0, B.LANTERN]]).tint;
    const blue = scan([[3, 70, 0, B.CRYSTAL_LAMP], [-3, 70, 2, B.CRYSTAL_CLUSTER]]).tint;
    expect(amber.r).toBeGreaterThan(amber.b + 0.2);
    expect(blue.b).toBeGreaterThan(blue.r + 0.2);
  });
});
