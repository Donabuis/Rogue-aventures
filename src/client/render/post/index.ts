import type { RenderContext, RenderLayer } from '../core';

/**
 * PLACEHOLDER post-processing: the frame is drawn directly. The lighting-and-post module owns and
 * replaces this file. Contract: build the effect pipeline and set ctx.present to draw frames through it.
 */
export function createPostLayer(_ctx: RenderContext): RenderLayer {
  return { name: 'post', update(): void {} };
}
