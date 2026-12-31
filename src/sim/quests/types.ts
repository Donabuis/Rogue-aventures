import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import type { Rng } from '../../core/rng';
import type { CreatureFamily } from '../creatures/types';
import type { EquipSlot, Rarity } from '../items/types';
import type { Poi, ZoneInfo } from '../world/types';
import type { LandPlaces } from '../world/structures';

/** A disc on the map, in blocks. */
export interface QuestArea {
  x: number;
  z: number;
  r: number;
}

/**
 * What an objective asks for. The engine moves `progress` from events and from saved state; nothing here
 * is ever polled over the whole world.
 */
export type ObjectiveSpec =
  /**
   * Defeat creatures. Every given field must match. `lair` marks a quest-placed creature: when the player
   * comes near that spot and the creature is not there, the engine brings it.
   */
  | { type: 'kill'; creature?: string; family?: CreatureFamily; hostile?: boolean; zoneId?: string; near?: QuestArea; outside?: QuestArea; lair?: { x: number; z: number } }
  /** Have `goal` of any of the items. With `consume` they are handed over on completion, so progress can also fall. */
  | { type: 'collect'; items: string[]; consume?: boolean }
  /** Craft an item (counted in pieces), or anything at one of the stations (counted in crafts). */
  | { type: 'craft'; item?: string; stations?: string[] }
  /** Find a point of interest or a zone, by id. */
  | { type: 'discover'; id: string }
  /** Clear a given place, or any camp or dungeon of a land. `fresh` ignores places cleared before the quest was taken. */
  | { type: 'clear'; poiId?: string; place?: 'camp' | 'dungeon'; zoneId?: string; fresh?: boolean }
  /** Attune a waystone. `area` recognises the stone by position when it is touched. */
  | { type: 'attune'; poiId: string; area: QuestArea }
  /** Free a given land, or `goal` lands in total. */
  | { type: 'liberate'; zoneId?: string }
  /** Reach a character level (the goal). */
  | { type: 'level' }
  /** Stand inside an area. */
  | { type: 'position'; area: QuestArea }
  /** Walk into a given land, or into any dry land other than `not`. */
  | { type: 'enter'; zoneId?: string; not?: string }
  /** Speak with an NPC, by id or by role in a settlement. Where nobody holds the role, reading the notice board counts. */
  | { type: 'talk'; npcId?: string; role: string; poiId: string }
  | { type: 'tame'; creature?: string }
  /** Interact with a station or block, by interaction id ('workbench', 'shrine', 'boss_altar', ...). */
  | { type: 'use'; kind: string; area?: QuestArea }
  | { type: 'equip'; slot?: EquipSlot }
  /** Eat, drink or otherwise use an item. */
  | { type: 'consume'; item?: string }
  | { type: 'skill'; node?: string }
  /** Any one of these is enough (goal 1). */
  | { type: 'any'; of: ObjectiveSpec[] };

export type ObjectiveType = ObjectiveSpec['type'];

export interface QuestObjective {
  /** Text shown in the tracker, e.g. "Hedge Prowlers slain". */
  label: string;
  progress: number;
  goal: number;
  /** Where to go, for map and compass markers. */
  target?: { x: number; z: number; poiId?: string };
  /** What moves the progress. */
  spec: ObjectiveSpec;
}

/** Where a finished quest is handed in. */
export type QuestTurnIn =
  /** Completes by itself the moment the last objective is done. */
  | { mode: 'auto' }
  /** At the notice board of a settlement. */
  | { mode: 'board'; poiId: string; x: number; z: number }
  /** To an NPC, by role in a settlement. `label` names them: "the elder of Lorlow Crossing". */
  | { mode: 'npc'; poiId: string; role: string; label: string; x: number; z: number };

export interface QuestRewardItem {
  key: string;
  count: number;
  /** Set for gear: the piece is rolled from these, so the preview and the reward are the same item. */
  gear?: { level: number; rarity: Rarity; seed: number };
}

export interface QuestRewards {
  xp: number;
  gold: number;
  items: QuestRewardItem[];
  reputation: number;
  /** Permanent unlocks granted on hand-in. */
  unlocks?: Array<{ key: string; tier: number; label: string }>;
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
  rewards: QuestRewards;

  // --- additions by the quests module
  turnIn: QuestTurnIn;
  /** The one thing it is about (a creature, a place, an item): two quests about the same thing are never offered together. */
  subject: string;
  /** How to do it. `{action:dodge}` and `{panel:inventory}` stand for the player's key bindings. */
  hint?: string;
  /** Said when it is handed in. */
  outro?: string;
  /** Last quest day (see questDay) on which it can still be worked on. Finished quests may be handed in later. */
  expiresDay?: number;
}

/** What a template or another module supplies to make a quest; the engine fills in the rest. */
export interface QuestDraft extends Omit<QuestInstance, 'id' | 'ready' | 'objectives'> {
  objectives: Array<Omit<QuestObjective, 'progress'>>;
  /** Handed to the player the moment the quest is accepted. */
  gifts?: QuestRewardItem[];
}

/** One land as quest templates see it. */
export interface QuestLand {
  zone: ZoneInfo;
  places: LandPlaces;
  settlement: Poi;
}

/** Everything a quest template may look at. Templates must draw all randomness from `rng`. */
export interface OfferContext {
  game: Game;
  player: Entity;
  /** 'giver' for the settlement's questgivers, 'board' for its notice board. */
  source: OfferSource;
  day: number;
  rng: Rng;
  land: QuestLand;
  /** Effective level of the land for this player. */
  level: number;
  /** Neighbouring lands that have a settlement, nearest first. */
  neighbours(): QuestLand[];
}

export type OfferSource = 'giver' | 'board';

/** A kind of generated quest. Register your own with QuestApi.addTemplate. */
export interface QuestTemplate {
  /** Unique, e.g. "gen:hunt". Becomes QuestInstance.key. */
  key: string;
  /** How often each source offers it, relative to the other templates. Leave a source out to never offer it there. */
  weight: Partial<Record<OfferSource, number>>;
  /** Build one quest, or return null when this land has nothing for it. */
  build(ctx: OfferContext): QuestDraft | null;
}

/** A finished step of the main story, for the journal. */
export interface ChronicleEntry {
  key: string;
  title: string;
  text: string;
  day: number;
  skipped?: boolean;
}

export interface QuestApi {
  active(player: Entity): QuestInstance[];
  /** True once a quest with this key has been completed by the player. */
  isCompleted(player: Entity, key: string): boolean;
  /** The quest the HUD tracker follows, if any. */
  tracked(player: Entity): QuestInstance | null;
  track(player: Entity, questId: string | null): void;
  abandon(player: Entity, questId: string): boolean;

  // --- additions by the quests module
  /** Today's quests of a settlement that this player can still take. */
  offers(player: Entity, poiId: string, source: OfferSource): QuestInstance[];
  /** Take one of the current offers. False when it is gone or the log is full. */
  accept(player: Entity, offerId: string): boolean;
  /** Give the player a quest built by another module. Returns it, or null when the log is full or it is already active. */
  start(player: Entity, draft: QuestDraft): QuestInstance | null;
  /** Why no further quest can be taken, or null. */
  acceptBlocker(player: Entity): string | null;
  /** Finished quests that can be handed in to this NPC, errands arriving there included. */
  handInsFor(player: Entity, npc: Entity): QuestInstance[];
  /** Finished quests that can be handed in at a settlement's notice board. */
  handInsAtBoard(player: Entity, poiId: string): QuestInstance[];
  /** Hand in a finished quest: takes what was asked for and pays the rewards, once. */
  handIn(player: Entity, questId: string): boolean;
  addTemplate(template: QuestTemplate): void;
  /** True while the introductory steps can still be skipped. */
  canSkipIntro(player: Entity): boolean;
  /** Mark the introductory steps as done, keep what they unlock, and go on to the land's dungeon. */
  skipIntro(player: Entity): boolean;
  chronicle(player: Entity): readonly ChronicleEntry[];
  /** Days counted from dawn to dawn. Offers change with it. */
  questDay(): number;
}

declare module '../../core/events' {
  interface GameEvents {
    'quest:accepted': { player: Entity; quest: QuestInstance };
    'quest:progress': { player: Entity; quest: QuestInstance };
    'quest:ready': { player: Entity; quest: QuestInstance };
    'quest:completed': { player: Entity; quest: QuestInstance };
    /** Given up by the player, or expired at dawn. */
    'quest:abandoned': { player: Entity; quest: QuestInstance };
    /** The HUD tracker follows another quest, or none. */
    'quest:tracked': { player: Entity; quest: QuestInstance | null };
  }
}
