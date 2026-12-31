import { describe, expect, it } from 'vitest';
import { B } from '../../../content/blocks';
import { liquidAt } from './liquid';

const world = (cells: Record<string, number>) => (x: number, y: number, z: number): number => cells[`${x},${y},${z}`] ?? B.AIR;

describe('the liquid around the camera', () => {
  it('is the block itself where that is a liquid', () => {
    expect(liquidAt(0, 5, 0, world({ '0,5,0': B.WATER }))).toBe(B.WATER);
    expect(liquidAt(0, 5, 0, world({ '0,5,0': B.LAVA }))).toBe(B.LAVA);
    expect(liquidAt(0, 5, 0, world({}))).toBe(0);
  });

  it('is water inside water plants that stand in it', () => {
    expect(liquidAt(0, 5, 0, world({ '0,5,0': B.SEAWEED, '0,6,0': B.SEAWEED, '0,7,0': B.WATER }))).toBe(B.WATER);
    expect(liquidAt(0, 5, 0, world({ '0,5,0': B.CORAL_FAN, '1,5,0': B.WATER }))).toBe(B.WATER);
  });

  it('is nothing in a plant on dry land', () => {
    expect(liquidAt(0, 5, 0, world({ '0,5,0': B.SEAWEED }))).toBe(0);
    expect(liquidAt(0, 5, 0, world({ '0,5,0': B.TALL_GRASS, '1,5,0': B.WATER }))).toBe(0);
  });
});
