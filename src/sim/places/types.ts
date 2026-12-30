import type { Entity } from '../../core/entity';
import type { Poi } from '../world/types';

/**
 * Brings points of interest to life: populates camps and dungeons from their markers, tracks which
 * places have been cleared, and runs the world's fixtures (waystones and fast travel, shrines,
 * rune stones, sealed doors and their keys).
 */
export interface PlacesApi {
  /** True while a camp or dungeon counts as cleared (its creatures were defeated recently). */
  isCleared(poiId: string): boolean;
  /** True once the player has touched this waystone. */
  isAttuned(player: Entity, poiId: string): boolean;
  /** Waystones the player may travel to right now. */
  travelTargets(player: Entity): Poi[];
  /** Why the player cannot travel now (in combat, not attuned, ...), or null when allowed. */
  travelBlocker(player: Entity, poiId: string): string | null;
  /** Move the player to an attuned waystone. Returns false when not allowed. */
  travel(player: Entity, poiId: string): boolean;
}

declare module '../../core/events' {
  interface GameEvents {
    /** Every creature of a camp or dungeon has been defeated. */
    'place:cleared': { poiId: string; player: Entity | null };
    'place:attuned': { poiId: string; player: Entity };
    'place:travelled': { from: string | null; to: string; player: Entity };
    'place:shrine': { poiId: string; player: Entity };
  }
}
