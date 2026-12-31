import type { Vec3 } from './math';
import type { BodyComponent, MoveIntent } from '../sim/physics/types';
import type { StatsComponent, Vitals } from '../sim/stats/types';
import type { CombatComponent, ProjectileComponent } from '../sim/combat/types';
import type { DropComponent, InventoryComponent } from '../sim/items/types';
import type { PlayerComponent } from '../sim/progression/types';
import type { AIComponent, CreatureComponent } from '../sim/creatures/types';

export type EntityKind = 'player' | 'creature' | 'npc' | 'projectile' | 'drop' | 'object';

/** Base movement animation, chosen by the movement system from the body state. */
export type LocomotionAnim = 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'swim' | 'climb' | 'glide' | 'roll' | 'mounted' | 'sail' | 'fly' | 'sit' | 'sleep' | 'dead';

/** A one-shot action animation layered over locomotion (attack swings, casts, hurt reactions). */
export interface ActionAnim {
  /** Clip name: 'slash1' | 'slash2' | 'slash3' | 'heavy' | 'thrust' | 'spin' | 'shoot' | 'cast' | 'cast_up' | 'block' | 'hurt' | 'eat' | 'interact' | 'bite' | 'slam' | 'roar' | ... Unknown names fall back to a generic swing. */
  name: string;
  /** Seconds elapsed and total length. The simulation advances `t`; the renderer only reads. */
  t: number;
  duration: number;
}

/** Everything the renderer needs to draw an entity. Written by the simulation, read by the client. */
export interface VisualComponent {
  /** Voxel model key in the model registry (e.g. 'player', 'creature:mossback', 'item:sword'). */
  model: string;
  scale: number;
  /** Named colour overrides for the model builder. */
  colors?: Record<string, number>;
  locomotion: LocomotionAnim;
  action: ActionAnim | null;
  /** Seconds remaining of the white hit flash. */
  flash: number;
  hidden: boolean;
  /** 0..1, below 1 for stealth and fading corpses. */
  opacity: number;
  /** Item keys shown in the hands. */
  heldMain: string | null;
  heldOff: string | null;
  /** Extra attachment shown on the back: 'glider' while gliding, etc. */
  attachment: string | null;
}

/** Makes an entity respond to the interact button. The owning module listens for the 'interact' event. */
export interface InteractComponent {
  /** Interaction id, e.g. 'talk', 'pet', 'mount', 'loot', 'revive'. */
  kind: string;
  /** Text shown in the prompt, e.g. "Talk to Mirelle". */
  prompt: string;
  range: number;
}

export interface NpcComponent {
  /** 'vendor' | 'smith' | 'alchemist' | 'cook' | 'trainer' | 'questgiver' | 'villager' | 'guard' | 'stablemaster' | 'wanderer' | ... */
  role: string;
  /** Point of interest (town) the NPC belongs to. */
  poiId: string | null;
  /** Stable id so the same NPC reappears with the same name, stock and quests. */
  npcId: string;
  /** Dialogue tree key. */
  dialog: string;
  /** Shop stock key, when the NPC trades. */
  shop: string | null;
}

/**
 * An entity is a plain JSON-serializable object: an id, a transform and optional components.
 * Systems act on entities that have the components they care about. Never store functions,
 * class instances or three.js objects on an entity.
 */
export interface Entity {
  id: number;
  kind: EntityKind;
  /** Content key: class key for players, creature key, NPC role, item key for drops, ability key for projectiles. */
  def: string;
  name: string;
  /** Feet-centre position in world space. */
  pos: Vec3;
  /** Position at the previous simulation tick, for render interpolation. */
  prevPos: Vec3;
  vel: Vec3;
  /** Facing. See math.ts for the yaw convention. */
  yaw: number;
  prevYaw: number;
  pitch: number;
  /** Seconds since creation. */
  age: number;
  /** Marked for removal at the end of the tick. */
  removed: boolean;
  /** Saved with the world (pets, placed objects). Everything else respawns from generation rules. */
  persistent: boolean;

  body?: BodyComponent;
  intent?: MoveIntent;
  stats?: StatsComponent;
  vitals?: Vitals;
  combat?: CombatComponent;
  player?: PlayerComponent;
  inventory?: InventoryComponent;
  creature?: CreatureComponent;
  ai?: AIComponent;
  npc?: NpcComponent;
  projectile?: ProjectileComponent;
  drop?: DropComponent;
  visual?: VisualComponent;
  interact?: InteractComponent;
}

export const isAlive = (e: Entity): boolean => !e.removed && (!e.vitals || e.vitals.hp > 0);

/** Id of what a creature is after, or null. A Warden has no `ai`: its director aims it through `combat` alone. */
export const quarryOf = (e: Entity): number | null => (e.ai ? e.ai.targetId : e.combat?.targetId) ?? null;
