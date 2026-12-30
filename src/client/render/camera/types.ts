import type { RenderLayer } from '../core';

/** The camera layer. Get it with `client.render.getLayer<CameraApi>('camera')`. */
export interface CameraApi extends RenderLayer {
  /**
   * Add camera shake. `amount` is trauma, 0..1: 0.2 is a knock, 0.5 a heavy blow, 1 the hardest shake there is.
   * Trauma adds up, drains by itself and is ignored while the camera shake setting is off.
   */
  shake(amount: number): void;
  /** Jump to the player instead of easing there on the next frame (after moving the player a long way). */
  snap(): void;
}
