import { Rng } from '../../../core/rng';

/** Crack patterns for a block that is being broken: a strip of square stages, each holding the cracks of the one before. */
export const CRACK_STAGES = 6;
export const CRACK_SIZE = 16;

/** Stage 0..CRACK_STAGES-1 for a break progress of 0..1. */
export const crackStage = (progress: number): number => Math.min(CRACK_STAGES - 1, Math.max(0, Math.floor(progress * CRACK_STAGES)));

/**
 * Which pixels are cracked: one byte per pixel of a (CRACK_SIZE x CRACK_STAGES) by CRACK_SIZE strip, row by row.
 * Cracks are random walks that start near the middle and spread outwards, a few more in every stage.
 */
export function crackMask(seed = 0x51ab): Uint8Array {
  const rng = new Rng(seed);
  const width = CRACK_SIZE * CRACK_STAGES;
  const mask = new Uint8Array(width * CRACK_SIZE);
  const face = new Uint8Array(CRACK_SIZE * CRACK_SIZE);
  for (let stage = 0; stage < CRACK_STAGES; stage++) {
    for (let walk = 0; walk < 2; walk++) {
      let x = CRACK_SIZE / 2 + rng.int(-2, 1);
      let y = CRACK_SIZE / 2 + rng.int(-2, 1);
      const angle = rng.next() * Math.PI * 2;
      const steps = 5 + stage * 2;
      for (let i = 0; i < steps; i++) {
        const px = Math.floor(x);
        const py = Math.floor(y);
        if (px < 0 || py < 0 || px >= CRACK_SIZE || py >= CRACK_SIZE) break;
        face[px + py * CRACK_SIZE] = 1;
        const turn = angle + (rng.next() - 0.5) * 2.2;
        if (rng.next() < 0.5) x += Math.sign(Math.cos(turn));
        else y += Math.sign(Math.sin(turn));
      }
    }
    for (let y = 0; y < CRACK_SIZE; y++) for (let x = 0; x < CRACK_SIZE; x++) mask[stage * CRACK_SIZE + x + y * width] = face[x + y * CRACK_SIZE] as number;
  }
  return mask;
}
