import type { Entity } from '../../core/entity';

/**
 * Wardens are the bosses that hold each land. Beating a land's Warden liberates the land: its
 * beacon is relit, the player earns a permanent boon, and the world remembers it forever.
 */
export interface WardenApi {
  isLiberated(zoneId: string): boolean;
  /** Number of lands liberated in this world. */
  liberatedCount(): number;
  /** Creature key of the Warden that holds a land. */
  wardenOf(zoneId: string): string;
  /** The living Warden entity of a land while its fight is in progress. */
  activeWarden(zoneId: string): Entity | undefined;
}

declare module '../../core/events' {
  interface GameEvents {
    'warden:summoned': { zoneId: string; warden: Entity; player: Entity };
    'warden:defeated': { zoneId: string; wardenKey: string; player: Entity };
    /** A land was freed. Fired once per land, after 'warden:defeated'. */
    'land:liberated': { zoneId: string; player: Entity };
  }
}
