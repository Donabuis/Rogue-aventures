import type { RenderLayer } from '../core';

export interface FarStats {
  /** Every level is shown and centred on the player. */
  ready: boolean;
  /** Range in blocks written to `env.farRange`, 0 when off. */
  range: number;
  triangles: number;
  drawCalls: number;
  /** Where levels are built, or 'idle' while the layer is off or no game is running. */
  mode: 'worker' | 'main' | 'idle';
  /** Totals since the game started. */
  builds: number;
  buildMs: number;
  /** Largest number of bytes sent to the GPU in one frame. */
  peakUpload: number;
}

/** The distant landscape beyond the detailed chunks. */
export interface FarLayerApi extends RenderLayer {
  stats(): FarStats;
}
