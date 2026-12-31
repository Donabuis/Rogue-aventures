import { describe, expect, it } from 'vitest';
import { POST_TIERS, levelSize, postTier, shaftStrength } from './tiers';
import { SHOULDER, toneCurve } from './tonemap';

describe('tone curve', () => {
  it('leaves the palette alone below the shoulder and rolls off highlights without clipping', () => {
    for (const x of [0, 0.1, 0.3, SHOULDER]) expect(toneCurve(x)).toBeCloseTo(x, 6);
    expect(toneCurve(-1)).toBe(0);
    let before = 0;
    for (let x = 0; x <= 12; x += 0.05) {
      const y = toneCurve(x);
      expect(y).toBeGreaterThanOrEqual(before);
      expect(y).toBeLessThanOrEqual(1);
      before = y;
    }
    // A sunlit white wall keeps some headroom under a lamp, and the sun is white.
    expect(toneCurve(1)).toBeLessThan(0.9);
    expect(toneCurve(1.5) - toneCurve(1)).toBeGreaterThan(0.05);
    expect(toneCurve(12)).toBeGreaterThan(0.99);
  });

  it('has no kink where the shoulder begins', () => {
    const e = 1e-3;
    const below = (toneCurve(SHOULDER) - toneCurve(SHOULDER - e)) / e;
    const above = (toneCurve(SHOULDER + e) - toneCurve(SHOULDER)) / e;
    expect(above).toBeCloseTo(below, 2);
  });
});

describe('quality tiers', () => {
  it('bypasses the pipeline on low, smooths edges cheaply on medium and multisamples on high', () => {
    expect(postTier('low')).toBeNull();
    expect(postTier('medium')).toMatchObject({ samples: 0, fxaa: true, bloomScale: 4 });
    expect(postTier('high')).toMatchObject({ samples: 4, fxaa: false, bloomScale: 2 });
    expect(postTier('unheard-of')).toBe(POST_TIERS.high);
  });

  it('halves bloom levels and never reaches an empty size', () => {
    expect(levelSize(1280, 2, 0)).toBe(640);
    expect(levelSize(1280, 2, 3)).toBe(80);
    expect(levelSize(3, 4, 5)).toBe(1);
  });

  it('shows light shafts only towards a low sun in a clear sky', () => {
    expect(shaftStrength(0.12, 0.95, 1)).toBeGreaterThan(0.9);
    expect(shaftStrength(0.9, 0.95, 1)).toBe(0);
    expect(shaftStrength(-0.2, 0.95, 1)).toBe(0);
    expect(shaftStrength(0.12, -0.5, 1)).toBe(0);
    expect(shaftStrength(0.12, 0.95, 0)).toBe(0);
  });
});
