import type { RenderContext, RenderLayer } from '../core';

/**
 * PLACEHOLDER distant terrain: draws nothing. The far-terrain module owns and replaces this file.
 * Contract: draw a simplified landscape from the edge of the detailed chunks out to the horizon and
 * write its range to ctx.env.farRange (0 when disabled).
 */
export function createFarLayer(_ctx: RenderContext): RenderLayer {
  return { name: 'far', update(): void {} };
}
