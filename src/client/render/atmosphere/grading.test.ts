import { describe, expect, it } from 'vitest';
import {
  COVER_SAMPLES, EXPOSURE_BRIGHT_LAND, EXPOSURE_COVERED_DAY, EXPOSURE_COVERED_NIGHT, applyWeatherToGrading, easeExposure, exposureFor, goldenHour,
  gradingAt, skyCover,
} from './grading';

describe('grading through the day', () => {
  it('is continuous around the clock and stays within sane bounds', () => {
    let before = gradingAt(0);
    for (let i = 1; i <= 1440; i++) {
      const now = gradingAt((i / 1440) % 1);
      for (const key of ['exposure', 'contrast', 'saturation', 'vignette', 'bloom'] as const) {
        expect(Math.abs(now[key] - before[key]), `${key} at minute ${i}`).toBeLessThan(0.03);
        expect(now[key]).toBeGreaterThan(0);
        expect(now[key]).toBeLessThan(2);
      }
      before = now;
    }
  });

  it('opens the eye at night and warms highlights against cool shade in the golden hour', () => {
    const noon = gradingAt(0.5);
    const evening = gradingAt(0.74);
    const night = gradingAt(0);
    expect(night.exposure).toBeGreaterThan(noon.exposure * 1.5);
    expect(evening.highlightTint.r).toBeGreaterThan(evening.highlightTint.b + 0.1);
    expect(evening.shadowTint.b).toBeGreaterThan(evening.shadowTint.r + 0.1);
    expect(night.shadowTint.b).toBeGreaterThan(night.shadowTint.r + 0.2);
    expect(noon.vignette).toBeLessThan(night.vignette);
  });

  it('peaks the golden hour near the horizon, morning and evening alike', () => {
    expect(goldenHour(0.5)).toBe(0);
    expect(goldenHour(0)).toBe(0);
    expect(goldenHour(0.263)).toBeGreaterThan(0.95);
    expect(goldenHour(0.737)).toBeCloseTo(goldenHour(0.263), 6);
  });

  it('drains colour under heavy weather and leaves fair weather alone', () => {
    const fair = gradingAt(0.5);
    expect(applyWeatherToGrading(gradingAt(0.5), 0)).toEqual(fair);
    const storm = applyWeatherToGrading(gradingAt(0.5), 0.8);
    expect(storm.saturation).toBeLessThan(fair.saturation);
    expect(storm.vignette).toBeGreaterThan(fair.vignette);
  });
});

describe('automatic exposure', () => {
  it('closes in bright lands by day only and opens under cover, more by day than at night', () => {
    expect(exposureFor(1, 0, 0, 1)).toBe(1);
    expect(exposureFor(1, 1, 0, 1)).toBeCloseTo(EXPOSURE_BRIGHT_LAND, 6);
    expect(exposureFor(1, 1, 0, 0)).toBe(1);
    expect(exposureFor(1, 0, 1, 1)).toBeCloseTo(EXPOSURE_COVERED_DAY, 6);
    expect(exposureFor(1, 0, 1, 0)).toBeCloseTo(EXPOSURE_COVERED_NIGHT, 6);
    expect(exposureFor(1, 0, 0.5, 1)).toBeCloseTo((1 + EXPOSURE_COVERED_DAY) / 2, 6);
  });

  it('eases over about a second, at any frame rate, without overshooting', () => {
    let fine = 1;
    for (let i = 0; i < 100; i++) fine = easeExposure(fine, 2, 0.01);
    let coarse = 1;
    for (let i = 0; i < 4; i++) coarse = easeExposure(coarse, 2, 0.25);
    expect(fine).toBeGreaterThan(1.9);
    expect(fine).toBeLessThan(2);
    expect(coarse).toBeCloseTo(fine, 6);
    expect(easeExposure(1, 2, 60)).toBeLessThanOrEqual(2);
    expect(easeExposure(1, 2, 0)).toBe(1);
  });

  it('reads the cover from the columns around the camera', () => {
    expect(skyCover(0, 80, 0, () => 70)).toBe(0);
    expect(skyCover(0, 80, 0, () => 90)).toBe(1);
    expect(skyCover(0, 80, 0, () => -1)).toBe(0);
    // A single column overhead, like a lamp post, barely counts.
    expect(skyCover(0.5, 80, 0.5, (x, z) => (x === 0 && z === 0 ? 90 : 70))).toBeCloseTo(1 / COVER_SAMPLES.length, 6);
  });
});
