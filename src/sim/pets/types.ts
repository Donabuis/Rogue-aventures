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
  /** Health it was stabled with, as a fraction of its maximum. Missing means full. */
  health?: number;
}

export type PetOrder = 'follow' | 'stay' | 'attack';

/** What the taming HUD needs to know about the wild creature the player is winning over. */
export interface TamingView {
  creatureId: number;
  name: string;
  progress: number;
  /** Still chewing on the last offering: the next one is refused until this is false. */
  eating: boolean;
}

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

  /** The standing order of the active pet. */
  currentOrder(player: Entity): PetOrder;
  /** Why the active pet cannot be ridden right now (a sentence for the player), or null when it can. */
  rideBlocker(player: Entity): string | null;
  /** The creature being tamed nearby, or null. */
  taming(player: Entity): TamingView | null;
  /** The player has stood close to this kind of tameable creature, owned one, or defeated one. */
  hasMet(player: Entity, creatureKey: string): boolean;
  /** The favourite food is written down: the kind was tamed once, or defeated TAME_HINT_KILLS times. */
  foodKnown(player: Entity, creatureKey: string): boolean;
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
