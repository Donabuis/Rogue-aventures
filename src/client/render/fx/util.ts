/** Small allocation-free helpers shared by the effects layer: colour conversion and a fast random source. */

const SRGB_TO_LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** Linear-light channels of a 0xRRGGBB (sRGB) colour. Effects keep colours linear; the shaders encode on output. */
export const linR = (hex: number): number => SRGB_TO_LINEAR[(hex >>> 16) & 255] as number;
export const linG = (hex: number): number => SRGB_TO_LINEAR[(hex >>> 8) & 255] as number;
export const linB = (hex: number): number => SRGB_TO_LINEAR[hex & 255] as number;

/** Blend two 0xRRGGBB colours channel by channel (t = 0 gives a, 1 gives b). */
export function mixHex(a: number, b: number, t: number): number {
  const r = ((a >>> 16) & 255) + (((b >>> 16) & 255) - ((a >>> 16) & 255)) * t;
  const g = ((a >>> 8) & 255) + (((b >>> 8) & 255) - ((a >>> 8) & 255)) * t;
  const bl = (a & 255) + ((b & 255) - (a & 255)) * t;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
}

/** xorshift32. Effects are cosmetic, so they use their own stream and never touch the game's saved rng. */
export class FxRandom {
  private s: number;

  constructor(seed = 0x9e3779b9) {
    this.s = seed >>> 0 || 1;
  }

  /** Uniform in [0, 1). */
  next(): number {
    let s = this.s;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.s = s >>> 0;
    return this.s / 4294967296;
  }

  range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.next();
  }

  /** Uniform in [-1, 1). */
  signed(): number {
    return this.next() * 2 - 1;
  }

  /** How many events happen this frame for an expected (fractional) count: the fraction becomes a chance. */
  count(expected: number): number {
    const whole = Math.floor(expected);
    return whole + (this.next() < expected - whole ? 1 : 0);
  }
}
