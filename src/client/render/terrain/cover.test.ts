import { describe, expect, it } from 'vitest';
import { B, BLOCK_SOLID } from '../../../content/blocks';
import { underRock } from './cover';

const column = (cells: Record<number, number>) => (_x: number, y: number): number => {
  const id = cells[y] ?? B.AIR;
  return BLOCK_SOLID[id] === 1 ? id : 0;
};

describe('cover above the player', () => {
  it('is rock overhead, with some room for the head', () => {
    expect(underRock(0.5, 10, 0.5, 20, column({ 20: B.STONE }))).toBe(true);
    expect(underRock(0.5, 10, 0.5, 13, column({ 13: B.STONE }))).toBe(false);
  });

  it('is not the crown of a tree, but a hill with a forest on it is', () => {
    expect(underRock(0.5, 10, 0.5, 20, column({ 20: B.OAK_LEAVES, 19: B.OAK_LOG }))).toBe(false);
    expect(underRock(0.5, 10, 0.5, 30, column({ 30: B.PINE_LEAVES, 24: B.GRASS, 23: B.STONE }))).toBe(true);
  });

  it('ignores open sky and plants', () => {
    expect(underRock(0.5, 10, 0.5, 9, column({ 9: B.GRASS }))).toBe(false);
    expect(underRock(0.5, 10, 0.5, 20, column({ 20: B.VINES }))).toBe(false);
  });
});
