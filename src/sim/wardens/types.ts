import type { Entity } from '../../core/entity';

/**
 * What a land's altar will do right now:
 *   none       the land has no lair (oceans)
 *   dormant    no dungeon of the land has been cleared yet
 *   awake      the Warden can be challenged
 *   active     a Warden fight is in progress somewhere (only one at a time)
 *   liberated  the land is free and its Warden stays down at this world tier
 *   echo       the land is free, but the world tier is higher than when its Warden last fell
 */
export type AltarState = 'none' | 'dormant' | 'awake' | 'active' | 'liberated' | 'echo';

/** Everything the summoning window needs to show about a land's Warden. */
export interface WardenPreview {
  zoneId: string;
  wardenKey: string;
  name: string;
  title: string;
  description: string;
  /** Level it would be summoned at for the player's current world tier. */
  level: number;
  echo: boolean;
}

/** What a permanent unlock does, in the player's words. */
export interface UnlockNote {
  title: string;
  text: string;
}

/** A boon choice the player has earned and not made yet. */
export interface BoonOffer {
  zoneId: string;
  wardenKey: string;
  /** Up to three distinct boon keys. */
  options: string[];
  /** The ability this victory also unlocked. Announced once the choice is made and the screen is clear again. */
  unlock?: UnlockNote;
}

/** What a character knows about a Warden: never met, summoned at least once, or beaten. */
export type WardenKnowledge = 'unknown' | 'seen' | 'defeated';

/**
 * Wardens are the bosses that hold each land. Beating a land's Warden liberates the land: its
 * beacon is relit, the player earns a permanent boon, and the world remembers it forever.
 */
export interface WardenApi {
  isLiberated(zoneId: string): boolean;
  /** Number of lands liberated in this world. */
  liberatedCount(): number;
  /** Creature key of the Warden that holds a land. Empty for ocean lands, which have no lair. */
  wardenOf(zoneId: string): string;
  /** The living Warden entity of a land while its fight is in progress. */
  activeWarden(zoneId: string): Entity | undefined;

  altarState(zoneId: string): AltarState;
  preview(zoneId: string): WardenPreview | null;
  /** Start the fight at a land's altar. False (with a message to the player) when it cannot start. */
  summon(zoneId: string): boolean;
  /** The oldest boon choice still waiting for the player. */
  pendingBoon(): BoonOffer | null;
  /** Take one of the pending offer's boons. False when it is not on offer. */
  chooseBoon(boonKey: string): boolean;
  knowledge(wardenKey: string): WardenKnowledge;
}

declare module '../../core/events' {
  interface GameEvents {
    'warden:summoned': { zoneId: string; warden: Entity; player: Entity };
    'warden:defeated': { zoneId: string; wardenKey: string; player: Entity };
    /** A land was freed. Fired once per land, after 'warden:defeated'. */
    'land:liberated': { zoneId: string; player: Entity };
    /** The Warden entered a new phase (2 or 3) of its fight. */
    'warden:phase': { zoneId: string; warden: Entity; phase: number };
    /** An attempt ended without a victory: the player died or left the arena. */
    'warden:reset': { zoneId: string; wardenKey: string; reason: 'died' | 'left' };
  }
}
