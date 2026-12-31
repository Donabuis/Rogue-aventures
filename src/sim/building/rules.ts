import { B, BLOCK_CLIMBABLE, BLOCK_SHAPE, BLOCK_SOLID, type BlockDef, SHAPE_CROSS, blockDef } from '../../content/blocks';

/** Blocks between the character's eyes and the block they can work on. */
export const BUILD_REACH = 5.5;
/** A block that needs a better tool still gives way slowly (without a drop) up to this hardness; harder ones refuse. */
export const GATED_HARDNESS = 3;
const MIN_BREAK_SECONDS = 0.05;

export interface BreakPlan {
  /** Seconds of steady work; Infinity when the block cannot be broken like this. */
  seconds: number;
  /** The block leaves its drop. */
  drops: boolean;
  /** The block needs a better tool than the one at hand. */
  gated: boolean;
}

/**
 * How breaking a block goes with a tool: seconds = hardness / (tool speed x gatherSpeed). `tool` is the player's best
 * tool of the block's kind (speed 1 for bare hands or a block without a tool). A tool below the block's tier counts
 * as bare hands and earns no drop, and does nothing at all to blocks harder than GATED_HARDNESS.
 */
export function planBreak(def: BlockDef, tool: { tier: number; speed: number }, gatherSpeed: number): BreakPlan {
  if (def.liquid || !Number.isFinite(def.hardness)) return { seconds: Infinity, drops: false, gated: false };
  const gated = def.tool !== 'none' && def.toolTier > tool.tier;
  if (gated && def.hardness > GATED_HARDNESS) return { seconds: Infinity, drops: false, gated };
  const speed = (gated || def.tool === 'none' ? 1 : tool.speed) * Math.max(0.1, gatherSpeed);
  return { seconds: Math.max(MIN_BREAK_SECONDS, def.hardness / speed), drops: !gated, gated };
}

/** Item a broken block leaves, or null. */
export const dropOf = (def: BlockDef): string | null => (def.drop === undefined ? def.key : def.drop);

const HANGING: ReadonlySet<number> = new Set<number>([B.HANGING_MOSS, B.ICICLE]);

/** Small growth and litter that stands on the block below it and goes when that is taken away. */
export function needsGround(id: number): boolean {
  if (BLOCK_SHAPE[id] !== SHAPE_CROSS || BLOCK_CLIMBABLE[id] === 1 || HANGING.has(id)) return false;
  const tags = blockDef(id).tags;
  return id !== B.LILY_PAD && (tags.includes('plant') || tags.includes('decor'));
}

export const hangs = (id: number): boolean => HANGING.has(id);

/** True when `below` can carry something that needs ground: a solid block, or more of the same plant (reeds, seaweed). */
export const carries = (below: number, id: number): boolean => BLOCK_SOLID[below] === 1 || below === id;
