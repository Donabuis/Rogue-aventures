import type { Color } from 'three';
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
  /** `triangles` counts what the chunk meshes submit for drawing this frame, before frustum culling. */
  stats(): { loaded: number; meshed: number; pending: number; triangles: number };
  /** True when the chunk has been meshed at least once (its terrain is visible, or it is empty). */
  isChunkMeshed(cx: number, cz: number): boolean;
  /** Where chunk jobs run: a worker pool, the main thread (fallback), or nothing while no game is running. */
  workMode(): 'workers' | 'main' | 'idle';
  /** Tunable lighting of the terrain materials, read every frame. */
  readonly lighting: TerrainLighting;
}

/** Terrain lighting parameters. Other layers (atmosphere, weather) may adjust them at any time. */
export interface TerrainLighting {
  /** Multiplier on sky-lit terrain at full night (1 at full day), blended by `RenderEnv.daylight`. */
  nightSky: number;
  /** Faint light that reaches everywhere, so sealed caves are not pure black. */
  minLight: number;
  /** Brightness of self-lit (emissive) blocks relative to their plain colour. */
  glow: number;
  /** Colour and strength of baked block light (torches, lava, crystals) at its source. */
  blockLight: Color;
}
