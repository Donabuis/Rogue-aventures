import type { Entity } from '../../core/entity';
import type { SfxName, ToastKind } from '../../core/event-types';
import type { Game } from '../../core/game';
import type { Vec3 } from '../../core/math';
import { discoveryXp, goldDrop, levelDiffXpMul } from '../balance';
import { GOLD_KEY } from '../items/types';
import type { Poi, PoiMarker, PoiMarkerType } from '../world/types';

/** XP is counted in units of a discovery: about a twenty-fifth of a level. */
export interface Reward {
  discoveries: number;
  /** Multiple of an average kill's gold at the place's level. */
  gold: number;
}

/** Helpers shared by the parts of the places module. */
export interface PlacesContext {
  readonly game: Game;
  /** Markers of a point of interest. Cached, so treat them as read-only. */
  markers(poiId: string): readonly PoiMarker[];
  /** The point of interest near (x, z) with a marker of this type standing on the given block. */
  poiOfBlock(x: number, y: number, z: number, type: PoiMarkerType, key?: string): Poi | null;
  toast(player: Entity, text: string, kind: ToastKind, icon?: string): void;
  sfx(name: SfxName, pos: Vec3): void;
  /** Pay XP and gold for something done at a level. Rewards from lands far below the player shrink. Returns the XP paid before bonuses. */
  reward(player: Entity, level: number, r: Reward): number;
}

/** Places are looked up this far around a block: no footprint is larger than a town's. */
const LOOKUP = 60;
const MAX_CACHED = 256;

export function createPlacesContext(game: Game): PlacesContext {
  const cache = new Map<string, readonly PoiMarker[]>();
  const gen = game.world.generator;

  function markers(poiId: string): readonly PoiMarker[] {
    let list = cache.get(poiId);
    if (!list) {
      list = gen.poiDetail(poiId)?.markers ?? [];
      if (cache.size >= MAX_CACHED) cache.clear();
      cache.set(poiId, list);
    }
    return list;
  }

  return {
    game,
    markers,
    poiOfBlock(x, y, z, type, key): Poi | null {
      for (const poi of gen.poisInArea(x - LOOKUP, z - LOOKUP, x + LOOKUP, z + LOOKUP)) {
        for (const m of markers(poi.id)) {
          // Markers of functional blocks stand on top of the block.
          if (m.type === type && (key === undefined || m.key === key) && Math.floor(m.x) === x && Math.floor(m.z) === z && m.y - 1 === y) return poi;
        }
      }
      return null;
    },
    toast(player, text, kind, icon): void {
      if (player === game.player) game.events.emit('ui:toast', icon ? { text, kind, icon } : { text, kind });
    },
    sfx(name, pos): void {
      game.events.emit('sfx', { name, pos: { x: pos.x, y: pos.y, z: pos.z } });
    },
    reward(player, level, r): number {
      const own = player.player?.level ?? 1;
      const xp = Math.max(1, Math.round(discoveryXp(own) * r.discoveries * levelDiffXpMul(own, level)));
      game.progression.addXp(player, xp, 'place');
      if (r.gold > 0) game.items.give(player, { key: GOLD_KEY, count: Math.round(goldDrop(level) * r.gold) });
      return xp;
    },
  };
}
