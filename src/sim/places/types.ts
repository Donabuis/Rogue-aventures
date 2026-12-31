import type { Entity } from '../../core/entity';
import type { Poi, PoiType } from '../world/types';

/** How far the player has got with a populated place. */
export interface PlaceStatus {
  poiId: string;
  name: string;
  type: PoiType;
  defeated: number;
  total: number;
  cleared: boolean;
}

/** A journey between waystones that is being channelled. */
export interface TravelChannel {
  to: string;
  /** Seconds left, and how many there were at the start. */
  t: number;
  total: number;
}

/** What is carved on a rune stone. */
export interface Inscription {
  title: string;
  lines: string[];
}

/** A rune stone the player has read. The text is regenerated from the position (see PlacesApi.inscriptionAt). */
export interface LoreEntry {
  zoneId: string;
  x: number;
  y: number;
  z: number;
  /** Game day on which it was first read. */
  day: number;
}

/** What a shrine does for whoever prays at it. */
export interface Blessing {
  name: string;
  /** Status effect it applies. */
  status: string;
  description: string;
}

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

  // --- additions by the places module
  /** Start the short channel that ends in `travel`. Damage and movement interrupt it. False when not allowed. */
  beginTravel(player: Entity, poiId: string): boolean;
  /** The journey being channelled, if any. */
  channel(): Readonly<TravelChannel> | null;
  /** The waystone the player is standing at (within a few blocks), or null. */
  waystoneAt(player: Entity): Poi | null;
  /** The populated place the player is currently inside, or null. */
  tracked(): PlaceStatus | null;
  /** Progress of a place whose creatures are awake (the player is near), or null. */
  status(poiId: string): PlaceStatus | null;
  /** True once the player has found the key to a dungeon's sealed door. */
  hasKey(player: Entity, poiId: string): boolean;
  /** The blessing of the shrine block at a position. */
  blessingAt(x: number, y: number, z: number): Blessing;
  /** The text on the rune stone at a position. Deterministic. */
  inscriptionAt(x: number, y: number, z: number): Inscription;
  /** Every rune stone read so far, in the order they were found. */
  lore(): readonly LoreEntry[];
  /** Number of rune stones that stand in a land. */
  loreTotal(zoneId: string): number;
}

declare module '../../core/events' {
  interface GameEvents {
    /** Every creature of a camp or dungeon has been defeated. */
    'place:cleared': { poiId: string; player: Entity | null };
    'place:attuned': { poiId: string; player: Entity };
    'place:travelled': { from: string | null; to: string; player: Entity };
    'place:shrine': { poiId: string; player: Entity };
    /** The populated place the player is in, its progress, or null after leaving it. Emitted only on change. */
    'place:tracked': { status: PlaceStatus | null };
    /** A travel channel began, finished or was interrupted. `seconds` is its full length. */
    'place:channel': { player: Entity; to: string; seconds: number; state: 'started' | 'finished' | 'interrupted' };
    'place:keyFound': { poiId: string; player: Entity };
    'place:doorOpened': { poiId: string; player: Entity };
    /** A rune stone was read. `first` is false when it had been read before. */
    'place:lore': { player: Entity; entry: LoreEntry; first: boolean };
    /** Every rune stone of a land has been read. */
    'place:loreComplete': { player: Entity; zoneId: string };
  }
}
