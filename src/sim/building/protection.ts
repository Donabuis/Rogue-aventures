import { B, blockDef } from '../../content/blocks';
import type { Poi, WorldGenerator } from '../world/types';
import { SETTLEMENT_TYPES, structuresOf } from '../world/structures';
import type { PlannedPoi } from '../world/structures/types';

/** Blocks added around the footprint of settlements and lairs. */
export const PROTECTION_MARGIN = 3;
/** Places are looked up this far around the last query; no footprint is larger. */
const LOOKUP = 80;
/** The list of places is kept while queries stay this close to where it was made. */
const LOOKUP_SLACK = 24;

/** World fixtures that work for everyone and can never be taken or covered. */
export const FIXTURES: ReadonlySet<number> = new Set<number>([
  B.WAYSTONE, B.QUEST_BOARD, B.SHRINE, B.BOSS_ALTAR, B.BEACON, B.BEACON_UNLIT, B.RUNE_STONE, B.SEALED_DOOR, B.TREASURE_CHEST,
]);

interface Guarded {
  poi: Poi;
  kind: 'settlement' | 'lair' | 'dungeon';
  /** The dungeon as planned by the structure layer, which knows every block it wrote. */
  plan: PlannedPoi | null;
}

export interface Protection {
  /** The guarded place a block position belongs to, or null in the open world. */
  placeAt(x: number, y: number, z: number): Poi | null;
  /** Why nobody may change the block with this id at this position, or null. */
  reason(x: number, y: number, z: number, id: number): string | null;
}

/**
 * Which parts of the world cannot be edited. Settlements and Warden lairs are guarded as full columns inside their
 * radius plus a margin. A dungeon is guarded by its real volume: every block its blueprint writes (walls, rooms,
 * corridors, shaft and entrance house) and the blocks touching them, so mining next to one stays possible.
 */
export function createProtection(gen: WorldGenerator): Protection {
  const structures = 'structures' in gen ? structuresOf(gen) : null;
  let near: Guarded[] = [];
  let nearX = Infinity;
  let nearZ = Infinity;

  function lookup(x: number, z: number): void {
    if (Math.abs(x - nearX) <= LOOKUP_SLACK && Math.abs(z - nearZ) <= LOOKUP_SLACK) return;
    nearX = x;
    nearZ = z;
    const r = LOOKUP + LOOKUP_SLACK;
    near = [];
    for (const poi of gen.poisInArea(x - r, z - r, x + r, z + r)) {
      if (SETTLEMENT_TYPES.includes(poi.type)) near.push({ poi, kind: 'settlement', plan: null });
      else if (poi.type === 'boss_lair') near.push({ poi, kind: 'lair', plan: null });
      else if (poi.type === 'dungeon') near.push({ poi, kind: 'dungeon', plan: structures?.find(poi.id) ?? null });
    }
  }

  function inDungeon(g: Guarded, x: number, y: number, z: number): boolean {
    if (Math.max(Math.abs(x - g.poi.x), Math.abs(z - g.poi.z)) > g.poi.radius + PROTECTION_MARGIN + 6) return false;
    if (!g.plan || !structures) {
      // A generator without a structure layer: guard the ground under the entrance by radius.
      return y <= g.poi.y + 8 && Math.hypot(x - g.poi.x, z - g.poi.z) <= g.poi.radius + PROTECTION_MARGIN;
    }
    const bp = structures.blueprint(g.plan);
    return bp.at(x, y, z) >= 0 || bp.at(x + 1, y, z) >= 0 || bp.at(x - 1, y, z) >= 0 || bp.at(x, y + 1, z) >= 0
      || bp.at(x, y - 1, z) >= 0 || bp.at(x, y, z + 1) >= 0 || bp.at(x, y, z - 1) >= 0;
  }

  function guarded(x: number, y: number, z: number): Guarded | null {
    lookup(x, z);
    for (let i = 0; i < near.length; i++) {
      const g = near[i] as Guarded;
      if (g.kind === 'dungeon') {
        if (inDungeon(g, x, y, z)) return g;
      } else if (Math.hypot(x + 0.5 - g.poi.x, z + 0.5 - g.poi.z) <= g.poi.radius + PROTECTION_MARGIN) return g;
    }
    return null;
  }

  return {
    placeAt: (x, y, z) => guarded(x, y, z)?.poi ?? null,
    reason(x, y, z, id) {
      if (id === B.BARRIER) return 'The land there has not taken shape yet.';
      const def = blockDef(id);
      if (FIXTURES.has(id)) return `The ${def.name} is bound to this place.`;
      if (!def.liquid && !Number.isFinite(def.hardness)) return `Nothing can move the ${def.name}.`;
      const g = guarded(x, y, z);
      if (!g) return null;
      if (g.kind === 'settlement') return `${g.poi.name} is under the watch's protection. Dig and build beyond its edge.`;
      if (g.kind === 'lair') return 'Warden ground closes over every scratch. Nothing can be changed here.';
      return `Old wards hold ${g.poi.name} together. Its walls cannot be changed.`;
    },
  };
}
