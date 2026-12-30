import type { RenderCore } from './core';
import { createCameraLayer } from './camera';
import { createAtmosphereLayer } from './atmosphere';
import { createTerrainLayer } from './terrain';
import { createEntityLayer } from './entities';
import { createFxLayer } from './fx';
import type { TerrainLayerApi } from './terrain/types';

/** Creates the render layers in update order. The single place where the renderer is assembled. */
export function installLayers(core: RenderCore): { terrain: TerrainLayerApi } {
  core.addLayer(createCameraLayer(core.ctx));
  core.addLayer(createAtmosphereLayer(core.ctx));
  const terrain = core.addLayer(createTerrainLayer(core.ctx));
  core.addLayer(createEntityLayer(core.ctx));
  core.addLayer(createFxLayer(core.ctx));
  return { terrain };
}
