import type { RenderLayer } from '../core';
import type { Grading } from './grading';

/** Every kind of weather. A biome only has the kinds listed in its `BiomeDef.weather` weights. */
export type WeatherKind = 'clear' | 'rain' | 'storm' | 'snow' | 'fog' | 'sandstorm' | 'ashfall';

export interface WeatherState {
  kind: WeatherKind;
  /** 0..1 strength of `kind`. Always 0 for 'clear'. */
  intensity: number;
}

/**
 * The look of the finished frame right now, for the post-processing layer. The object is reused.
 * `exposure` is the eased exposure for the camera's situation (bright land, tree cover, caves). It is
 * already part of every light and sky colour in `RenderContext.env` and in the scene, so nothing that
 * draws may apply it again; it is here for tuning and tests.
 */
export interface FrameLook extends Grading {
  /** Tint of the liquid the camera is in (linear), and 0..1 how far it is in. */
  liquid: { r: number; g: number; b: number };
  submerged: number;
}

/** What the shadows cost and cover right now. */
export interface ShadowInfo {
  active: boolean;
  /** Side of the shadow map in texels and half the side of the world it covers in blocks; 0 when off. */
  mapSize: number;
  radius: number;
}

/**
 * The atmosphere layer: sky dome, sun, moon, stars, clouds, aerial perspective, the global lights,
 * their shadows and the weather. It owns `scene.background`, `scene.fog`, the scene's hemisphere and
 * directional light and `renderer.shadowMap`, sets the terrain's lighting knobs, and fills every
 * field of `RenderContext.env` each frame.
 *
 * Reach it with `client.render.getLayer<AtmosphereApi>('atmosphere')`.
 */
export interface AtmosphereApi extends RenderLayer {
  /** Exposure, grading and the underwater tint of this frame. */
  look(): Readonly<FrameLook>;
  /** State of the sun and moon shadows (they follow `settings.shadows` and `settings.quality`). */
  shadows(): Readonly<ShadowInfo>;
  /**
   * The weather where the player is: the forced weather if one is set, otherwise the state of the
   * land's weather machine (deterministic from the world seed, the land and the game clock). The
   * visuals follow it over several seconds. The returned object is reused: copy it to keep it.
   */
  weather(): WeatherState;
  /**
   * Force a kind of weather at full intensity everywhere, or pass null to return to the natural
   * weather. `instant` skips the transition (for tests and screenshots).
   */
  setWeather(kind: WeatherKind | null, instant?: boolean): void;
}
