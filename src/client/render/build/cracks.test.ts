import { describe, expect, it } from 'vitest';
import { CRACK_SIZE, CRACK_STAGES, crackMask, crackStage } from './cracks';

describe('crack overlay', () => {
  it('maps progress to stages', () => {
    expect([0, 0.2, 0.5, 0.99, 1].map(crackStage)).toEqual([0, 1, 3, 5, 5]);
  });

  it('only ever adds cracks from one stage to the next, and never covers the block', () => {
    const mask = crackMask();
    const width = CRACK_SIZE * CRACK_STAGES;
    let last = 0;
    for (let s = 0; s < CRACK_STAGES; s++) {
      let n = 0;
      for (let y = 0; y < CRACK_SIZE; y++) {
        for (let x = 0; x < CRACK_SIZE; x++) {
          const on = mask[s * CRACK_SIZE + x + y * width];
          n += on;
          if (s > 0 && mask[(s - 1) * CRACK_SIZE + x + y * width]) expect(on).toBe(1);
        }
      }
      expect(n).toBeGreaterThan(last);
      last = n;
    }
    expect(last).toBeLessThan(CRACK_SIZE * CRACK_SIZE * 0.5);
  });
});
