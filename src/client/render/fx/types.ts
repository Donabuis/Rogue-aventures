import type { VfxCue } from '../../../core/event-types';
import type { RenderLayer } from '../core';

/** Counters of the effects layer, for the debug overlay and for tests. The object is reused: copy it to keep it. */
export interface FxStats {
  /** Live pooled particles, and cubes drawn last frame (particles plus single-frame aura cubes). */
  particles: number;
  drawn: number;
  /** Ground decals (telegraphs, rings, zones), running streams and floating labels. */
  decals: number;
  streams: number;
  texts: number;
  /** Milliseconds the layer's update took last frame, and a running average of it. */
  lastMs: number;
  averageMs: number;
}

/**
 * The effects layer: particles, attack telegraphs, combat text, status auras, ambient motes and
 * projectile trails. It reacts to the game's 'vfx', combat, experience and pickup events by itself.
 *
 * Reach it with `client.render.getLayer<FxApi>('fx')`.
 */
export interface FxApi extends RenderLayer {
  /**
   * Play a cue right away, exactly as if it had been emitted on the game's event bus. For client
   * code that wants an effect without going through the simulation (UI feedback, previews).
   * Does nothing while no game is running.
   */
  play(cue: VfxCue): void;
  stats(): FxStats;
}
