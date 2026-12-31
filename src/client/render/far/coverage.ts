/**
 * Which chunks the detailed terrain really shows, as a small texture the distant landscape is cut
 * out with. Texels are chunks, addressed toroidally: chunk (cx, cz) lives at (cx & 63, cz & 63), so
 * the texture never has to scroll. It is only meaningful within half its size of the player.
 */
export const COVERAGE_SIZE = 64;
const MASK = COVERAGE_SIZE - 1;
/** Chunks around the player that the shader may look up; further out the toroidal address would repeat. */
export const COVERAGE_REACH = COVERAGE_SIZE / 2 - 2;
/** Seconds for the distant landscape to dissolve once a chunk has appeared. */
const DISSOLVE_SECONDS = 0.45;

export const coverageIndex = (cx: number, cz: number): number => (cx & MASK) | ((cz & MASK) * COVERAGE_SIZE);

/**
 * Advance the texture data for a player in chunk (pcx, pcz) with detailed chunks out to `radius`.
 * A meshed chunk ramps up to 255, anything else is 0 at once. Returns true when a texel changed.
 */
export function updateCoverage(
  data: Uint8Array, pcx: number, pcz: number, radius: number, dt: number, isMeshed: (cx: number, cz: number) => boolean,
): boolean {
  const reach = Math.min(COVERAGE_REACH, radius);
  const ramp = Math.max(1, Math.round((dt / DISSOLVE_SECONDS) * 255));
  let changed = false;
  for (let dz = -COVERAGE_SIZE / 2; dz < COVERAGE_SIZE / 2; dz++) {
    for (let dx = -COVERAGE_SIZE / 2; dx < COVERAGE_SIZE / 2; dx++) {
      const i = coverageIndex(pcx + dx, pcz + dz);
      const old = data[i] as number;
      const near = dx >= -reach && dx <= reach && dz >= -reach && dz <= reach;
      const value = near && isMeshed(pcx + dx, pcz + dz) ? Math.min(255, old + ramp) : 0;
      if (value === old) continue;
      data[i] = value;
      changed = true;
    }
  }
  return changed;
}
