import { clamp, clamp01 } from '../../core/math';

/** Cues closer than this play at full level, so the player's own sounds do not depend on the camera distance. */
export const NEAR_DISTANCE = 7;
/** Cues at this distance and beyond are inaudible. */
export const FAR_DISTANCE = 40;
/** Sounds never move fully into one ear. */
const MAX_PAN = 0.8;

/** Level of a cue at a distance in blocks: 1 up close, falling smoothly to 0 at FAR_DISTANCE. */
export function attenuation(distance: number): number {
  return Math.pow(clamp01((FAR_DISTANCE - distance) / (FAR_DISTANCE - NEAR_DISTANCE)), 1.8);
}

/**
 * Stereo position (-1 left .. 1 right) of a source at offset (dx, dy, dz) from the listener whose right
 * vector is (rx, ry, rz). Sources on top of the listener stay centred.
 */
export function panFor(dx: number, dy: number, dz: number, rx: number, ry: number, rz: number): number {
  const distance = Math.hypot(dx, dy, dz);
  if (distance < 1e-6) return 0;
  const side = (dx * rx + dy * ry + dz * rz) / distance;
  return clamp(side * clamp01(distance / NEAR_DISTANCE), -1, 1) * MAX_PAN;
}

/** Low-pass cutoff in Hz that dulls distant sounds. */
export function airCutoff(distance: number): number {
  return 18000 * Math.pow(0.12, clamp01((distance - NEAR_DISTANCE) / (FAR_DISTANCE - NEAR_DISTANCE)));
}

/** Gain for a 0..1 volume slider. Loudness is roughly logarithmic, so the slider is curved to feel even. */
export const volumeCurve = (v: number): number => Math.pow(clamp01(Number.isFinite(v) ? v : 0), 1.6);

export const midiToHz = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);

export const barSeconds = (tempo: number, beatsPerBar: number): number => (60 / tempo) * beatsPerBar;

/** Gains of the outgoing and incoming side of an equal-power cross-fade, x in 0..1. */
export function crossFade(x: number): { out: number; in: number } {
  const a = clamp01(x) * Math.PI * 0.5;
  return { out: Math.cos(a), in: Math.sin(a) };
}
