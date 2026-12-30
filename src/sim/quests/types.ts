import type { Entity } from '../../core/entity';

export interface QuestObjective {
  /** Text shown in the tracker, e.g. "Hedge Prowlers slain". */
  label: string;
  progress: number;
  goal: number;
  /** Where to go, for map and compass markers. */
  target?: { x: number; z: number; poiId?: string };
}

/** A quest the player has accepted. Plain data, saved with the game. */
export interface QuestInstance {
  id: string;
  /** Template or chain key it was built from. */
  key: string;
  title: string;
  summary: string;
  /** 'main' quests form the guided story; the rest are side quests, bounties and errands. */
  kind: 'main' | 'side' | 'bounty' | 'errand';
  level: number;
  giverNpcId: string | null;
  /** Settlement it belongs to, for reputation. */
  poiId: string | null;
  objectives: QuestObjective[];
  /** All objectives done; waiting to be handed in. */
  ready: boolean;
  rewards: { xp: number; gold: number; items: Array<{ key: string; count: number }>; reputation: number };
}

export interface QuestApi {
  active(player: Entity): QuestInstance[];
  /** True once a quest with this key has been completed by the player. */
  isCompleted(player: Entity, key: string): boolean;
  /** The quest the HUD tracker follows, if any. */
  tracked(player: Entity): QuestInstance | null;
  track(player: Entity, questId: string | null): void;
  abandon(player: Entity, questId: string): boolean;
}

declare module '../../core/events' {
  interface GameEvents {
    'quest:accepted': { player: Entity; quest: QuestInstance };
    'quest:progress': { player: Entity; quest: QuestInstance };
    'quest:ready': { player: Entity; quest: QuestInstance };
    'quest:completed': { player: Entity; quest: QuestInstance };
    'quest:abandoned': { player: Entity; quest: QuestInstance };
  }
}
