import { describe, expect, it } from 'vitest';
import type { World } from '../../../sim/world/world';
import { B } from '../../../content/blocks';
import {
  SHAPE_CIRCLE, SHAPE_CONE, SHAPE_LINE, TELEGRAPH_FLASH_OUT, shapeDistance, shapeFill, shapeOutline, shapeReach, telegraphFlash, telegraphOpacity,
  telegraphProgress,
} from './telegraph-shape';
import { decalSurface } from './telegraphs';

const N = 48;
const out = new Float32Array(N * 2);
const points = (): Array<[number, number]> => Array.from({ length: N }, (_, i) => [out[i * 2] as number, out[i * 2 + 1] as number]);

describe('telegraph shapes', () => {
  it('samples a circle on its radius', () => {
    expect(shapeOutline(SHAPE_CIRCLE, 0, -1, 3, Math.PI, 0, N, out)).toBe(N);
    for (const [x, z] of points()) {
      expect(Math.hypot(x, z)).toBeCloseTo(3, 5);
      expect(shapeDistance(SHAPE_CIRCLE, x, z, 0, -1, 3, Math.PI, 0)).toBeCloseTo(0, 5);
    }
    // Evenly spread: the points average out at the centre.
    const sum = points().reduce((a, [x, z]) => [a[0] + x, a[1] + z], [0, 0]);
    expect(Math.hypot(sum[0] as number, sum[1] as number)).toBeLessThan(1e-4);
  });

  it('samples a cone on its two edges and its arc, facing forward', () => {
    const half = Math.PI / 4;
    const dir: [number, number] = [Math.SQRT1_2, -Math.SQRT1_2];
    shapeOutline(SHAPE_CONE, dir[0], dir[1], 4, half, 0, N, out);
    let onArc = 0;
    for (const [x, z] of points()) {
      const dist = Math.hypot(x, z);
      expect(dist).toBeLessThanOrEqual(4 + 1e-5);
      if (dist > 1e-6) {
        const angle = Math.acos(Math.min(1, (x * dir[0] + z * dir[1]) / dist));
        expect(angle).toBeLessThanOrEqual(half + 1e-5);
        if (dist > 4 - 1e-5) onArc++;
        else expect(angle).toBeCloseTo(half, 4);
      }
      expect(Math.abs(shapeDistance(SHAPE_CONE, x, z, dir[0], dir[1], 4, half, 0))).toBeLessThan(1e-4);
    }
    // The arc is (pi/2 * 4) of a perimeter of (8 + pi/2 * 4): about 44% of the points.
    expect(onArc).toBeGreaterThan(N * 0.38);
    expect(onArc).toBeLessThan(N * 0.5);
  });

  it('treats a cone of a full turn as a circle', () => {
    shapeOutline(SHAPE_CONE, 1, 0, 2, Math.PI, 0, N, out);
    for (const [x, z] of points()) expect(Math.hypot(x, z)).toBeCloseTo(2, 5);
  });

  it('samples a line as a rectangle running forward from its origin', () => {
    shapeOutline(SHAPE_LINE, 1, 0, 0.5, 0, 6, N, out);
    for (const [x, z] of points()) {
      expect(x).toBeGreaterThanOrEqual(-1e-5);
      expect(x).toBeLessThanOrEqual(6 + 1e-5);
      expect(Math.abs(z)).toBeLessThanOrEqual(0.5 + 1e-5);
      expect(Math.abs(shapeDistance(SHAPE_LINE, x, z, 1, 0, 0.5, 0, 6))).toBeLessThan(1e-5);
    }
    expect(points().some(([x]) => x > 5.9)).toBe(true);
    expect(points().some(([x]) => x < 0.1)).toBe(true);
  });

  it('measures inside as negative and outside as positive', () => {
    expect(shapeDistance(SHAPE_CIRCLE, 1, 1, 0, -1, 3, 0, 0)).toBeLessThan(0);
    expect(shapeDistance(SHAPE_CIRCLE, 3, 3, 0, -1, 3, 0, 0)).toBeGreaterThan(0);
    // A quarter cone facing -Z: in front is inside, behind and beside are outside.
    expect(shapeDistance(SHAPE_CONE, 0, -2, 0, -1, 3, Math.PI / 4, 0)).toBeLessThan(0);
    expect(shapeDistance(SHAPE_CONE, 0, 2, 0, -1, 3, Math.PI / 4, 0)).toBeGreaterThan(0);
    expect(shapeDistance(SHAPE_CONE, 2, 0, 0, -1, 3, Math.PI / 4, 0)).toBeGreaterThan(0);
    expect(shapeDistance(SHAPE_CONE, 0, -3.5, 0, -1, 3, Math.PI / 4, 0)).toBeCloseTo(0.5, 5);
    // A line along +X with half-width 1.
    expect(shapeDistance(SHAPE_LINE, 3, 0.5, 1, 0, 1, 0, 8)).toBeCloseTo(-0.5, 5);
    expect(shapeDistance(SHAPE_LINE, -1, 0, 1, 0, 1, 0, 8)).toBeCloseTo(1, 5);
    expect(shapeDistance(SHAPE_LINE, 9, 0, 1, 0, 1, 0, 8)).toBeCloseTo(1, 5);
    expect(shapeDistance(SHAPE_LINE, 4, 2.5, 1, 0, 1, 0, 8)).toBeCloseTo(1.5, 5);
  });

  it('fills from the origin to the far edge', () => {
    expect(shapeFill(SHAPE_CIRCLE, 0, 0, 0, -1, 4, 0)).toBe(0);
    expect(shapeFill(SHAPE_CIRCLE, 0, -4, 0, -1, 4, 0)).toBeCloseTo(1);
    expect(shapeFill(SHAPE_CONE, 2, 0, 1, 0, 4, 0)).toBeCloseTo(0.5);
    expect(shapeFill(SHAPE_LINE, 3, 0.4, 1, 0, 0.5, 6)).toBeCloseTo(0.5);
    expect(shapeFill(SHAPE_LINE, 6, 0, 1, 0, 0.5, 6)).toBeCloseTo(1);
  });

  it('reaches far enough to contain every outline point', () => {
    for (const [shape, radius, length] of [[SHAPE_CIRCLE, 3, 0], [SHAPE_CONE, 5, 0], [SHAPE_LINE, 1.5, 9]] as const) {
      shapeOutline(shape, 0.6, 0.8, radius, 1, length, N, out);
      const reach = shapeReach(shape, radius, length);
      for (const [x, z] of points()) expect(Math.max(Math.abs(x), Math.abs(z))).toBeLessThanOrEqual(reach + 1e-5);
    }
  });
});

describe('telegraph timing', () => {
  it('grows steadily and is full exactly when the attack lands', () => {
    expect(telegraphProgress(0, 0.8)).toBe(0);
    expect(telegraphProgress(0.4, 0.8)).toBeCloseTo(0.5);
    expect(telegraphProgress(0.8, 0.8)).toBe(1);
    expect(telegraphProgress(5, 0.8)).toBe(1);
    expect(telegraphProgress(-1, 0.8)).toBe(0);
    let last = -1;
    for (let t = 0; t <= 0.8; t += 0.05) {
      const p = telegraphProgress(t, 0.8);
      expect(p).toBeGreaterThan(last);
      last = p;
    }
  });

  it('flashes as it lands and then fades away', () => {
    expect(telegraphFlash(0.2, 0.8)).toBe(0);
    expect(telegraphFlash(0.75, 0.8)).toBeGreaterThan(0);
    expect(telegraphFlash(0.75, 0.8)).toBeLessThan(telegraphFlash(0.8, 0.8));
    expect(telegraphFlash(0.8, 0.8)).toBe(1);
    expect(telegraphFlash(0.8 + TELEGRAPH_FLASH_OUT, 0.8)).toBeCloseTo(0, 6);
    expect(telegraphOpacity(0, 0.8)).toBe(0);
    expect(telegraphOpacity(0.4, 0.8)).toBe(1);
    expect(telegraphOpacity(0.8 + TELEGRAPH_FLASH_OUT / 2, 0.8)).toBeCloseTo(0.5);
    expect(telegraphOpacity(2, 0.8)).toBe(0);
  });
});

describe('decal ground sampling', () => {
  /** A world of stone columns: `height(x, z)` solid blocks from y = 0, with optional water above. */
  const world = (height: (x: number, z: number) => number, waterTo = 0): World =>
    ({ getBlock: (x: number, y: number, z: number) => (y < height(x, z) ? B.STONE : y < waterTo ? B.WATER : B.AIR) }) as unknown as World;

  it('finds the top of each column around the reference height, so a decal drapes over steps', () => {
    const steps = world((x) => 10 + Math.max(0, Math.min(3, x)));
    // Standing at y = 10 (on the lowest step): columns one, two and three blocks higher are followed up.
    expect(decalSurface(steps, 0, 10.05, 0)).toBe(10);
    expect(decalSurface(steps, 1, 10.05, 0)).toBe(11);
    expect(decalSurface(steps, 2, 10.05, 0)).toBe(12);
    expect(decalSurface(steps, 3, 10.05, 0)).toBe(13);
    // And from the top step, the lower ones are followed down.
    expect(decalSurface(steps, 0, 13.05, 0)).toBe(10);
  });

  it('gives up on walls and drops that are out of reach', () => {
    const cliff = world((x) => (x < 0 ? 2 : x > 5 ? 40 : 20));
    expect(decalSurface(cliff, 2, 20.05, 0)).toBe(20);
    expect(Number.isNaN(decalSurface(cliff, -1, 20.05, 0))).toBe(true);
    expect(Number.isNaN(decalSurface(cliff, 6, 20.05, 0))).toBe(true);
  });

  it('lies on the water surface rather than the bed', () => {
    const pond = world(() => 8, 12);
    expect(decalSurface(pond, 0, 11.4, 0)).toBe(12);
  });
});
