import { describe, expect, it } from 'vitest';
import { barWindow } from './bar';

describe('barWindow', () => {
  it('shows everything when it fits and follows the selection when it does not', () => {
    expect(barWindow(4, 3, 0, 9)).toBe(0);
    expect(barWindow(12, 8, 0, 9)).toBe(0);
    expect(barWindow(12, 9, 0, 9)).toBe(1);
    expect(barWindow(12, 11, 1, 9)).toBe(3);
    expect(barWindow(12, 0, 3, 9)).toBe(0);
  });

  it('comes back into range when blocks run out', () => {
    expect(barWindow(10, 9, 3, 9)).toBe(1);
    expect(barWindow(0, -1, 3, 9)).toBe(0);
  });
});
