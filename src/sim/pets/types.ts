import type { Entity } from '../../core/entity';

/** A companion the player owns. Stored on the pets system and saved with the game. */
export interface PetRecord {
  /** Stable id of the pet (not the entity id, which changes when it is stabled and called again). */
  petId: string;
  creatureKey: string;
  name: string;
  level: number;
  xp: number;
  /** Entity id while the pet is out in the world, otherwise null. */
  entityId: number | null;
  /** Seconds until a knocked-out pet can be called again. */
  recover: number;
}

export type PetOrder = 'follow' | 'stay' | 'attack';

/**
 * Companions: taming wild creatures with their favourite food, pets that follow, fight and level,
 * and riding the ones large enough to carry you.
 */
export interface PetsApi {
  pets(player: Entity): PetRecord[];
  /** The pet currently out with the player, if any. */
  active(player: Entity): Entity | null;
  /** Bring a pet out (dismissing the current one). False when it is recovering or does not exist. */
  call(player: Entity, petId: string): boolean;
  dismiss(player: Entity): void;
  order(player: Entity, order: PetOrder, targetId?: number): void;
  /** 0..1 taming progress of a wild creature for this player, 0 when untouched. */
  tameProgress(player: Entity, creature: Entity): number;
  isMounted(player: Entity): boolean;
  /** Mount the active pet, or dismount. Returns whether the player is mounted afterwards. */
  toggleMount(player: Entity): boolean;
  rename(player: Entity, petId: string, name: string): void;
  release(player: Entity, petId: string): boolean;
}

declare module '../../core/events' {
  interface GameEvents {
    'pet:tameProgress': { player: Entity; creature: Entity; progress: number };
    'pet:tamed': { player: Entity; pet: Entity; record: PetRecord };
    'pet:levelUp': { player: Entity; record: PetRecord };
    'pet:downed': { player: Entity; record: PetRecord };
    'pet:mounted': { player: Entity; pet: Entity; mounted: boolean };
  }
}
