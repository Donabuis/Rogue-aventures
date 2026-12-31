import type { Vec3 } from './math';
import type { Entity } from './entity';
import type { Poi, ZoneInfo } from '../sim/world/types';
import type { MoveMode } from '../sim/physics/types';
import type { DamageType } from '../sim/combat/types';
import type { EquipSlot, ItemStack } from '../sim/items/types';

/**
 * Sound cue names. The simulation requests sounds by name through the 'sfx' event and never
 * touches audio directly. Unknown names play a soft default blip and log a warning once.
 */
export type SfxName =
  | 'ui_click' | 'ui_open' | 'ui_close' | 'ui_error' | 'ui_equip' | 'ui_tab'
  | 'pickup' | 'coin' | 'levelup' | 'quest_accept' | 'quest_complete' | 'discover' | 'unlock'
  | 'footstep' | 'jump' | 'land' | 'splash' | 'swim' | 'glide_open' | 'glide_close' | 'roll' | 'climb'
  | 'swing_light' | 'swing_heavy' | 'hit_flesh' | 'hit_armor' | 'hit_crit' | 'block' | 'parry'
  | 'bow_draw' | 'bow_release' | 'arrow_hit' | 'cast_fire' | 'cast_frost' | 'cast_shock' | 'cast_nature'
  | 'cast_shadow' | 'cast_radiant' | 'explosion' | 'heal' | 'buff' | 'debuff' | 'hurt' | 'death' | 'respawn'
  | 'creature_growl' | 'creature_hurt' | 'creature_death' | 'boss_roar' | 'boss_defeat'
  | 'block_hit' | 'block_break' | 'block_place' | 'chest_open' | 'door' | 'craft' | 'eat' | 'drink'
  | 'tame' | 'pet_call' | 'waystone' | 'shrine' | 'thunder' | 'error'
  // eslint-disable-next-line @typescript-eslint/ban-types
  | (string & {});

/** Visual effect cue names, requested through the 'vfx' event. Unknown names spawn a small puff. */
export type VfxName =
  | 'hit_spark' | 'hit_crit' | 'hit_puff' | 'dust' | 'footstep_dust' | 'splash' | 'block_break'
  | 'levelup' | 'heal' | 'pickup' | 'spawn_poof' | 'death_poof' | 'slash_arc' | 'sparkle' | 'ember' | 'smoke'
  | 'explosion_fire' | 'explosion_frost' | 'shock_burst' | 'nature_burst' | 'shadow_burst' | 'radiant_burst'
  | 'magic_ring' | 'telegraph_circle' | 'telegraph_cone' | 'telegraph_line' | 'trail' | 'float_text' | 'beam'
  // eslint-disable-next-line @typescript-eslint/ban-types
  | (string & {});

export interface VfxCue {
  name: VfxName;
  pos: Vec3;
  /** Direction for directional effects (slashes, cones, lines). */
  dir?: Vec3;
  /** 0xRRGGBB tint. */
  color?: number;
  scale?: number;
  /** Radius for area effects and telegraphs, blocks. */
  radius?: number;
  /** Cone angle in radians or line length in blocks, depending on the effect. */
  angle?: number;
  length?: number;
  /** Seconds the effect lasts (telegraphs fill up over this time). */
  duration?: number;
  /** Text for 'float_text'. */
  text?: string;
  /** Follow this entity instead of staying at `pos`. */
  entityId?: number;
  /** Block id for 'block_break' particles. */
  blockId?: number;
}

export type ToastKind = 'info' | 'good' | 'warn' | 'bad' | 'loot' | 'quest' | 'xp';

/** What the player is currently looking at and can interact with. */
export interface Focus {
  type: 'entity' | 'block';
  /** Interaction id (InteractComponent.kind or BlockDef.interact). */
  kind: string;
  prompt: string;
  entityId?: number;
  block?: { x: number; y: number; z: number; id: number };
}

declare module './events' {
  interface GameEvents {
    'world:chunkLoaded': { cx: number; cz: number };
    'world:chunkUnloaded': { cx: number; cz: number };
    'world:blockChanged': { x: number; y: number; z: number; oldId: number; newId: number; by?: number };

    'entity:added': { entity: Entity };
    'entity:removed': { entity: Entity };

    'time:dayStart': { day: number };
    'time:nightStart': { day: number };

    'player:spawned': { player: Entity };
    'player:died': { player: Entity; killer: Entity | null };
    'player:respawned': { player: Entity };
    'player:levelUp': { player: Entity; level: number };
    'player:xp': { player: Entity; amount: number; source: string };
    'player:zoneEntered': { player: Entity; zone: ZoneInfo; previous: ZoneInfo | null };
    'player:discovered': { player: Entity; poi: Poi };
    'player:modeChanged': { player: Entity; mode: MoveMode; previous: MoveMode };
    'player:unlock': { player: Entity; key: string; tier: number };
    'player:boon': { player: Entity; boon: string };
    'player:landed': { player: Entity; fallDistance: number };

    'combat:damage': {
      source: Entity | null; target: Entity; amount: number; crit: boolean; dtype: DamageType;
      killed: boolean; blocked: boolean; dot: boolean; ability?: string;
    };
    'combat:heal': { source: Entity | null; target: Entity; amount: number };
    'combat:death': { entity: Entity; killer: Entity | null };
    'combat:abilityStarted': { entity: Entity; ability: string };
    'combat:abilityFired': { entity: Entity; ability: string };
    'combat:status': { target: Entity; key: string; applied: boolean };
    'combat:evade': { entity: Entity };

    'item:pickup': { entity: Entity; stack: ItemStack };
    'item:equipped': { entity: Entity; slot: EquipSlot; stack: ItemStack | null };
    'item:used': { entity: Entity; key: string };
    'item:crafted': { entity: Entity; recipe: string; stack: ItemStack };
    'inventory:changed': { entity: Entity };

    /** The player pressed interact while focusing something. The module that owns `kind` reacts. */
    'interact': { player: Entity; focus: Focus };

    'sfx': { name: SfxName; pos?: Vec3; volume?: number; pitch?: number };
    'vfx': VfxCue;
    'ui:toast': { text: string; kind?: ToastKind; icon?: string };
    /** Large centre-screen announcement: zone names, level ups, boss defeats. */
    'ui:banner': { title: string; subtitle?: string; kind?: 'zone' | 'level' | 'boss' | 'quest' | 'discover' | 'cleared' | 'death' };
    /** Ask the UI to open a panel: 'inventory', 'skills', 'map', 'crafting', 'dialog', 'shop', 'chest', ... */
    'ui:open': { panel: string; data?: Record<string, unknown> };

    'game:saved': { slot: string };
    'game:loaded': { slot: string };
  }
}

export {};
