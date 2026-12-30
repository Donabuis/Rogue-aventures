import type { RenderContext, RenderLayer } from '../core';

/**
 * PLACEHOLDER effects layer: draws nothing. The effects module owns and replaces this file
 * (particles, damage numbers, attack telegraphs, projectile trails), driven by the 'vfx' event.
 */
export function createFxLayer(_ctx: RenderContext): RenderLayer {
  return { name: 'fx', update(): void {} };
}
