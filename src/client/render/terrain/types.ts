import type { RenderLayer } from '../core';

/**
 * The terrain layer owns chunk streaming on the client: it decides which chunks to load around the
 * player, generates them (in workers), inserts them into `game.world`, builds and updates their
 * meshes, and unloads distant ones. The simulation only ever sees chunks this layer has loaded.
 */
export interface TerrainLayerApi extends RenderLayer {
  /** True once the chunks around the player are loaded and meshed, so it is safe to start simulating. */
  isReady(): boolean;
  /** 0..1 loading progress towards `isReady`. */
  progress(): number;
  stats(): { loaded: number; meshed: number; pending: number; triangles: number };
}
