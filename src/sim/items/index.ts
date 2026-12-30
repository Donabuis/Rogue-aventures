import { classes, creatures, items, recipes } from '../../content';
import { B, type ToolKind, blockDef } from '../../content/blocks';
import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import type { Action } from '../../core/input';
import { TAU, type Vec3, clamp } from '../../core/math';
import { hash32, hashToFloat, rand3 } from '../../core/rng';
import type { System } from '../../core/system';
import { RANK_MUL } from '../balance';
import type { CreatureRank } from '../creatures/types';
import { createBody } from '../player/factory';
import { getStat, recomputeStats, removeStatMods, setStatMods } from '../stats/stats';
import { displayName, gearMods, isGearDef, buyValue, rarityOf, rollGear, rollRarity, sellValue, upgradeCost, upgradeGear } from './gear';
import { addStack, canStackWith, countItem, firstFreeSlot, isEmpty, maxStack, overflow, removeItem } from './inventory';
import { rollLoot } from './loot';
import { TIER_MAX_LEVEL } from './tiers';
import {
  type ChestTier, EQUIP_SLOTS, type EquipSlot, FOOD_HEAL_SECONDS, GOLD_KEY, type InventoryComponent, type ItemDef,
  type ItemEffects, type ItemStack, type ItemsApi, type LootContext, RARITIES, type Rarity, type RecipeDef, type UseEffect,
} from './types';

/** A character may equip gear up to this many levels above their own. */
export const EQUIP_LEVEL_LEEWAY = 3;
/** Player flag set once the starting kit has been handled for a character. */
export const STARTER_KIT_FLAG = 'items:starterKit';

/** Starting kits used when a class definition lists no starting items. */
const DEFAULT_CLASS_KIT: Record<string, string[]> = {
  vanguard: ['worn_sword', 'worn_shield'], wayfarer: ['worn_bow'], runeweaver: ['worn_staff'], shade: ['worn_dagger'],
};
const DEFAULT_COMMON_KIT: ItemStack[] = [{ key: 'minor_health_potion', count: 3 }, { key: 'travel_ration', count: 2 }, { key: 'torch', count: 8 }];

const QUICK_ACTIONS: Action[] = ['quick1', 'quick2', 'quick3', 'quick4'];
const KIND_ORDER = ['weapon', 'armor', 'accessory', 'tool', 'consumable', 'food', 'material', 'block', 'key', 'quest'];

const DROP_RADIUS = 0.2;
const DROP_HEIGHT = 0.3;
const DROP_TTL = 300;
/** Rare and better gear lies around for longer before it is lost. */
const DROP_TTL_VALUABLE = 900;
const DROP_PICKUP_DELAY = 0.6;
/** Delay on items the holder threw away, so they are not vacuumed straight back up. */
const DROP_DISCARD_DELAY = 2.5;
const MAGNET_RADIUS = 2.2;
const COLLECT_RADIUS = 0.75;
const MAGNET_SPEED = 9;
const MERGE_RADIUS = 1;
const MERGE_INTERVAL_TICKS = 30;
/** Height above the feet that drops fly towards. */
const COLLECT_HEIGHT = 0.9;

const HOT_INTERVAL = 0.5;
const RECALL_CHANNEL = 3;
/** Moving further than this from where the channel began interrupts a recall. */
const RECALL_LEASH = 0.75;
const BERRY_REGROW_SECONDS = 180;

/** Extra rarity luck for the loot of stronger creatures and better chests. */
const RANK_LUCK: Record<CreatureRank, number> = { normal: 0, elite: 0.25, champion: 0.5, boss: 1 };
const CHEST_LUCK: Record<ChestTier, number> = { common: 0, rare: 0.3, epic: 0.7 };
/** Share of treasure chests that are epic, and that are rare or better. */
const CHEST_EPIC = 0.06;
const CHEST_RARE = 0.3;

interface Yield {
  item: string;
  min: number;
  max: number;
  chance?: number;
}
/** What interacting with a harvestable plant gives. Plants not listed give one of their block drop. */
const HARVEST: Record<number, Yield[]> = {
  [B.BERRY_BUSH]: [{ item: 'berries', min: 2, max: 3 }],
  [B.SUNLEAF]: [{ item: 'sunleaf', min: 1, max: 2 }],
  [B.FIREBLOOM]: [{ item: 'firebloom', min: 1, max: 2 }],
  [B.FROSTCAP]: [{ item: 'frostcap', min: 1, max: 2 }],
  [B.MOONPETAL]: [{ item: 'moonpetal', min: 1, max: 2 }],
  [B.SPORE_BLOOM]: [{ item: 'spore_bloom', min: 1, max: 2 }, { item: 'spore', min: 1, max: 1, chance: 0.35 }],
  [B.FLAX]: [{ item: 'flax', min: 1, max: 3 }, { item: 'seed_mix', min: 1, max: 1, chance: 0.25 }],
  [B.WHEAT]: [{ item: 'grain', min: 1, max: 3 }, { item: 'wheat', min: 1, max: 1 }, { item: 'seed_mix', min: 1, max: 1, chance: 0.2 }],
};

const cooldownKeys = new Map<string, string>();
/** Key of an item's use cooldown in combat.cooldowns. */
const cooldownKey = (itemKey: string): string => {
  let k = cooldownKeys.get(itemKey);
  if (!k) cooldownKeys.set(itemKey, (k = `item:${itemKey}`));
  return k;
};

/** 'item:<name>' model for a dropped stack, following the renderer's item conventions. */
function dropModel(def: ItemDef | undefined): string {
  if (!def) return 'item:generic';
  if (def.model) return def.model.startsWith('item:') ? def.model : `item:${def.model}`;
  if (def.weaponType && def.weaponType !== 'fists') return `item:${def.weaponType}`;
  if (def.tool) return def.tool.kind === 'pick' ? 'item:pickaxe' : def.tool.kind === 'axe' ? 'item:hatchet' : `item:${def.tool.kind}`;
  if (def.slot === 'offhand') return 'item:shield';
  switch (def.kind) {
    case 'consumable': return 'item:potion';
    case 'food': return 'item:food';
    case 'material': return 'item:material';
    case 'block': return 'item:block';
    case 'key': return 'item:key';
    case 'quest': return 'item:scroll';
    case 'accessory': return 'item:ring';
    case 'armor': return 'item:armor';
    default: return 'item:generic';
  }
}

const isAliveEntity = (e: Entity): boolean => !e.removed && (!e.vitals || e.vitals.hp > 0);

/**
 * ITEMS. Inventories, equipment, gear instances, loot, drops lying in the world, consumables,
 * harvesting, containers and crafting.
 *
 * Everything an entity owns lives on its `inventory` component and every drop is an entity, so the
 * whole state is saved with the entities. The only state of the system itself is when harvested
 * berry bushes bear fruit again.
 */
export function createItemsSystem(game: Game): System & ItemsApi {
  const events = game.events;
  const unsubscribe: Array<() => void> = [];
  /** Harvested berry bushes: "x,y,z" -> game time at which they are ripe again. */
  const regrow = new Map<string, number>();
  const nearby: Entity[] = [];
  /** A just-spawned player whose starting kit is checked once the other systems have had a tick to act. */
  let kitCheck: { id: number; ticks: number } | null = null;
  let fullNoticeTimer = 0;
  let cooldownGroups: { size: number; members: Map<string, string[]> } | null = null;
  let stationIndex: { size: number; byStation: Map<string, RecipeDef[]> } | null = null;

  const isLocal = (e: Entity): boolean => e === game.player;
  const changed = (e: Entity): void => events.emit('inventory:changed', { entity: e });
  const toast = (e: Entity, text: string, kind: 'info' | 'good' | 'warn' | 'loot', icon?: string): void => {
    if (isLocal(e)) events.emit('ui:toast', { text, kind, ...(icon ? { icon } : {}) });
  };
  const fail = (e: Entity, reason: string): false => {
    if (isLocal(e)) {
      events.emit('sfx', { name: 'ui_error' });
      events.emit('ui:toast', { text: reason, kind: 'warn' });
    }
    return false;
  };
  const levelOf = (e: Entity): number => e.player?.level ?? e.creature?.level ?? 1;
  const effectsOf = (inv: InventoryComponent): ItemEffects => (inv.effects ??= { food: null, hots: [], recall: null, cooldowns: {} });
  const setAction = (e: Entity, name: string, duration: number): void => {
    if (e.visual && !e.visual.action && !e.combat?.action) e.visual.action = { name, t: 0, duration };
  };

  // ---------------------------------------------------------------- quick slots

  const isQuickUsable = (def: ItemDef): boolean => {
    const type = def.use?.type;
    return type === 'heal' || type === 'food' || type === 'status';
  };

  /** A newly gained consumable takes the first free quick slot, unless that item is already bound. */
  function autoBind(inv: InventoryComponent, index: number, def: ItemDef): void {
    let free = -1;
    for (let q = 0; q < inv.quick.length; q++) {
      const at = inv.quick[q];
      if (at == null) {
        if (free < 0) free = q;
      } else if (inv.slots[at]?.key === def.key) return;
    }
    if (free >= 0) inv.quick[free] = index;
  }

  /** Quick slots whose stack is gone move to another stack of the same item, or clear. */
  function rebindEmptied(inv: InventoryComponent, key: string): void {
    for (let q = 0; q < inv.quick.length; q++) {
      const at = inv.quick[q];
      if (at == null || inv.slots[at]) continue;
      let next: number | null = null;
      for (let i = 0; i < inv.slots.length; i++) {
        if (inv.slots[i]?.key === key && !inv.quick.includes(i)) {
          next = i;
          break;
        }
      }
      inv.quick[q] = next;
    }
  }

  function unbindSlot(inv: InventoryComponent, index: number): void {
    for (let q = 0; q < inv.quick.length; q++) if (inv.quick[q] === index) inv.quick[q] = null;
  }

  // ---------------------------------------------------------------- equipment

  function applySlot(e: Entity, slot: EquipSlot): void {
    const stack = e.inventory?.equipment[slot];
    setStatMods(e, `gear:${slot}`, stack ? gearMods(stack) : []);
  }

  function refreshHeld(e: Entity): void {
    const v = e.visual;
    const eq = e.inventory?.equipment;
    if (!v || !eq) return;
    v.heldMain = eq.mainhand?.key ?? null;
    v.heldOff = eq.offhand?.key ?? null;
  }

  /** Rebuild every 'gear:<slot>' modifier source and the held item visuals from the equipment. */
  function applyEquipment(e: Entity): void {
    if (!e.inventory) return;
    for (const slot of EQUIP_SLOTS) applySlot(e, slot);
    recomputeStats(e);
    refreshHeld(e);
  }

  function setEquipped(e: Entity, inv: InventoryComponent, slot: EquipSlot, stack: ItemStack | null): void {
    inv.equipment[slot] = stack;
    applySlot(e, slot);
    events.emit('item:equipped', { entity: e, slot, stack });
  }

  function equipFrom(e: Entity, invIndex: number, quiet: boolean): boolean {
    const inv = e.inventory;
    const stack = inv?.slots[invIndex];
    if (!inv || !stack) return false;
    const reason = api.equipBlocker(e, stack);
    if (reason) return quiet ? false : fail(e, reason);
    const def = items.get(stack.key);
    const slot = def.slot as EquipSlot;
    const eq = inv.equipment;

    // Whatever the new item pushes out goes back to the bag: the old item, and the other hand when a two-hander is involved.
    const displaced: EquipSlot[] = [];
    if (eq[slot]) displaced.push(slot);
    if (slot === 'mainhand' && def.twoHanded && eq.offhand) displaced.push('offhand');
    if (slot === 'offhand' && eq.mainhand && items.find(eq.mainhand.key)?.twoHanded) displaced.push('mainhand');
    let free = 1;
    for (const s of inv.slots) if (!s) free++;
    if (displaced.length > free) return quiet ? false : fail(e, 'Your pack is full.');

    inv.slots[invIndex] = null;
    unbindSlot(inv, invIndex);
    for (const other of displaced) {
      const old = eq[other] as ItemStack;
      inv.slots[inv.slots[invIndex] ? firstFreeSlot(inv) : invIndex] = old;
      if (other !== slot) setEquipped(e, inv, other, null);
    }
    setEquipped(e, inv, slot, stack);
    recomputeStats(e);
    refreshHeld(e);
    if (!quiet) events.emit('sfx', { name: 'ui_equip', pos: e.pos });
    changed(e);
    return true;
  }

  // ---------------------------------------------------------------- using items

  function groupMembers(def: ItemDef): string[] | null {
    if (!def.cooldownGroup) return null;
    if (!cooldownGroups || cooldownGroups.size !== items.size) {
      const members = new Map<string, string[]>();
      for (const d of items.all()) {
        if (!d.cooldownGroup) continue;
        const list = members.get(d.cooldownGroup);
        if (list) list.push(d.key);
        else members.set(d.cooldownGroup, [d.key]);
      }
      cooldownGroups = { size: items.size, members };
    }
    return cooldownGroups.members.get(def.cooldownGroup) ?? null;
  }

  function startCooldown(e: Entity, fx: ItemEffects, def: ItemDef): void {
    const seconds = def.useCooldown ?? 0;
    if (seconds <= 0) return;
    const group = groupMembers(def);
    const set = (key: string): void => {
      fx.cooldowns[key] = Math.max(fx.cooldowns[key] ?? 0, seconds);
      if (e.combat) e.combat.cooldowns[cooldownKey(key)] = fx.cooldowns[key] as number;
    };
    if (group) for (const key of group) set(key);
    else set(def.key);
  }

  function consume(e: Entity, inv: InventoryComponent, invIndex: number, key: string): void {
    const stack = inv.slots[invIndex];
    if (stack && stack.key === key && stack.count > 1) {
      stack.count--;
      return;
    }
    if (stack && stack.key === key) inv.slots[invIndex] = null;
    else removeItem(inv, key, 1);
    rebindEmptied(inv, key);
  }

  function addHot(fx: ItemEffects, source: string, hp: number, mp: number, stamina: number, seconds: number): void {
    const pulses = Math.max(1, Math.round(seconds / HOT_INTERVAL));
    const hot = { source, hp: hp / pulses, mp: mp / pulses, stamina: stamina / pulses, pulses, timer: HOT_INTERVAL };
    const at = fx.hots.findIndex((h) => h.source === source);
    if (at >= 0) fx.hots[at] = hot;
    else fx.hots.push(hot);
  }

  function restore(e: Entity, hp: number, mp: number, stamina: number): void {
    const v = e.vitals;
    if (!v) return;
    if (hp > 0) game.combat.heal(e, e, hp);
    if (mp > 0) v.mp = Math.min(getStat(e, 'maxMp'), v.mp + mp);
    if (stamina > 0) v.stamina = Math.min(getStat(e, 'maxStamina'), v.stamina + stamina);
  }

  /** Apply a use effect. False when using the item now would do nothing, in which case it is not consumed. */
  function applyUse(e: Entity, def: ItemDef, effect: UseEffect, fx: ItemEffects): boolean {
    const v = e.vitals;
    switch (effect.type) {
      case 'heal': {
        if (!v) return false;
        const maxHp = getStat(e, 'maxHp');
        const maxMp = getStat(e, 'maxMp');
        const maxStamina = getStat(e, 'maxStamina');
        const hp = (effect.hp ?? 0) * (effect.pct ? maxHp : 1);
        const mp = (effect.mp ?? 0) * (effect.pct ? maxMp : 1);
        const stamina = (effect.stamina ?? 0) * (effect.pct ? maxStamina : 1);
        let cures = false;
        if (effect.cure) for (const key of effect.cure) cures = game.combat.hasStatus(e, key) || cures;
        const helps = (hp > 0 && v.hp < maxHp) || (mp > 0 && v.mp < maxMp) || (stamina > 0 && v.stamina < maxStamina);
        if (!helps && !cures) return fail(e, 'You do not need that right now.');
        if (effect.cure) for (const key of effect.cure) game.combat.removeStatus(e, key);
        if (effect.over && effect.over > 0) addHot(fx, def.cooldownGroup ?? def.key, hp, mp, stamina, effect.over);
        else restore(e, hp, mp, stamina);
        events.emit('vfx', { name: 'heal', pos: e.pos, entityId: e.id });
        return true;
      }
      case 'status':
        game.combat.applyStatus(e, e, effect.status, effect.duration !== undefined ? { duration: effect.duration } : undefined);
        return true;
      case 'food': {
        const maxHp = getStat(e, 'maxHp');
        const meal = effect.duration > 0;
        if (!meal && (!v || v.hp >= maxHp)) return fail(e, 'You are not hungry.');
        if (meal) {
          fx.food = { key: def.key, t: effect.duration };
          setStatMods(e, 'food', effect.mods ?? []);
          recomputeStats(e);
          game.combat.applyStatus(e, e, 'wellfed', { duration: effect.duration });
        }
        addHot(fx, 'food', effect.hp <= 1 ? effect.hp * getStat(e, 'maxHp') : effect.hp, 0, 0, FOOD_HEAL_SECONDS);
        return true;
      }
      case 'recall': {
        if (!e.player?.respawn) return fail(e, 'You have nowhere to return to.');
        if (fx.recall) return false;
        fx.recall = { key: def.key, t: RECALL_CHANNEL, x: e.pos.x, y: e.pos.y, z: e.pos.z };
        events.emit('vfx', { name: 'magic_ring', pos: e.pos, entityId: e.id, radius: 1.2, duration: RECALL_CHANNEL, color: 0x6fe0ff });
        toast(e, 'Hold still to return home...', 'info', 'home');
        return true;
      }
      case 'unlock':
        if (!e.player) return false;
        if (game.progression.unlockTier(e, effect.key) >= effect.tier) return fail(e, 'You have already learned this.');
        game.progression.grantUnlock(e, effect.key, effect.tier);
        return true;
      case 'learnRecipe': {
        if (!e.player) return false;
        if (e.player.recipes[effect.recipe]) return fail(e, 'You already know this recipe.');
        e.player.recipes[effect.recipe] = 1;
        const made = recipes.find(effect.recipe)?.output.item;
        toast(e, `Recipe learned: ${items.find(made)?.name ?? effect.recipe}`, 'good', 'scroll');
        return true;
      }
      default:
        // Taming treats are offered to a creature by the creatures module, not eaten here.
        return false;
    }
  }

  function cancelRecall(e: Entity, fx: ItemEffects, notify: boolean): void {
    fx.recall = null;
    if (e.visual?.action?.name === 'cast_up') e.visual.action = null;
    if (notify) toast(e, 'Recall interrupted.', 'warn', 'home');
  }

  function finishRecall(e: Entity, inv: InventoryComponent, fx: ItemEffects, key: string): void {
    fx.recall = null;
    const home = e.player?.respawn;
    if (!home || countItem(inv, key) < 1) return;
    removeItem(inv, key, 1);
    rebindEmptied(inv, key);
    events.emit('vfx', { name: 'spawn_poof', pos: { x: e.pos.x, y: e.pos.y, z: e.pos.z } });
    game.physics.teleport(e, home);
    events.emit('vfx', { name: 'spawn_poof', pos: e.pos });
    events.emit('sfx', { name: 'waystone', pos: e.pos });
    events.emit('item:used', { entity: e, key });
    changed(e);
  }

  function tickEffects(e: Entity, inv: InventoryComponent, fx: ItemEffects, dt: number): void {
    for (const key in fx.cooldowns) {
      const left = (fx.cooldowns[key] as number) - dt;
      if (left > 0) {
        fx.cooldowns[key] = left;
        if (e.combat) e.combat.cooldowns[cooldownKey(key)] = left;
      } else {
        delete fx.cooldowns[key];
        if (e.combat) delete e.combat.cooldowns[cooldownKey(key)];
      }
    }
    const alive = isAliveEntity(e);
    const recall = fx.recall;
    if (recall) {
      const moved = Math.hypot(e.pos.x - recall.x, e.pos.y - recall.y, e.pos.z - recall.z) > RECALL_LEASH;
      if (!alive || moved || (e.combat !== undefined && e.combat.stagger > 0)) cancelRecall(e, fx, alive);
      else {
        recall.t -= dt;
        if (recall.t <= 0) finishRecall(e, inv, fx, recall.key);
        else setAction(e, 'cast_up', recall.t);
      }
    }
    if (alive) {
      for (let i = fx.hots.length - 1; i >= 0; i--) {
        const hot = fx.hots[i] as ItemEffects['hots'][number];
        hot.timer -= dt;
        if (hot.timer > 0) continue;
        restore(e, hot.hp, hot.mp, hot.stamina);
        hot.timer += HOT_INTERVAL;
        if (--hot.pulses <= 0) fx.hots.splice(i, 1);
      }
    } else if (fx.hots.length) fx.hots.length = 0;
    const meal = fx.food;
    if (meal) {
      meal.t -= dt;
      if (meal.t <= 0) {
        fx.food = null;
        removeStatMods(e, 'food');
        recomputeStats(e);
        game.combat.removeStatus(e, 'wellfed');
      }
    }
  }

  // ---------------------------------------------------------------- drops

  function restDrop(e: Entity): void {
    const body = e.body;
    if (!body || !body.noClip) return;
    body.noClip = false;
    e.vel.x = e.vel.y = e.vel.z = 0;
  }

  function collect(e: Entity, by: Entity): void {
    const stack = (e.drop as NonNullable<Entity['drop']>).stack;
    const gold = stack.key === GOLD_KEY;
    const left = api.give(by, stack);
    if (left >= stack.count) return;
    events.emit('sfx', { name: gold ? 'coin' : 'pickup', pos: by.pos });
    events.emit('vfx', { name: 'pickup', pos: e.pos });
    if (left > 0) {
      stack.count = left;
      restDrop(e);
    } else game.entities.remove(e);
  }

  /** Fold younger identical drops lying close by into this one. */
  function mergeNearby(e: Entity): void {
    const drop = e.drop as NonNullable<Entity['drop']>;
    const cap = drop.stack.key === GOLD_KEY ? Infinity : maxStack(drop.stack);
    nearby.length = 0;
    game.entities.queryRadius(e.pos, MERGE_RADIUS, undefined, nearby);
    for (const o of nearby) {
      const other = o.drop;
      if (!other || o.id <= e.id || other.ownerId !== drop.ownerId || !canStackWith(other.stack, drop.stack)) continue;
      const moved = Math.min(other.stack.count, cap - drop.stack.count);
      if (moved <= 0) break;
      drop.stack.count += moved;
      other.stack.count -= moved;
      drop.ttl = Math.max(drop.ttl, other.ttl);
      if (other.stack.count <= 0) game.entities.remove(o);
    }
  }

  function tickDrop(e: Entity, dt: number): void {
    const drop = e.drop as NonNullable<Entity['drop']>;
    drop.ttl -= dt;
    if (drop.ttl <= 0) {
      game.entities.remove(e);
      return;
    }
    if (drop.pickupDelay > 0) drop.pickupDelay -= dt;
    const p = game.player;
    const inv = p?.inventory;
    if (p && inv && drop.pickupDelay <= 0 && isAliveEntity(p) && (drop.ownerId === null || drop.ownerId === p.id)) {
      const dx = p.pos.x - e.pos.x;
      const dy = p.pos.y + COLLECT_HEIGHT - e.pos.y;
      const dz = p.pos.z - e.pos.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < MAGNET_RADIUS * MAGNET_RADIUS) {
        if (drop.stack.key === GOLD_KEY || overflow(inv, drop.stack) < drop.stack.count) {
          if (d2 < COLLECT_RADIUS * COLLECT_RADIUS) {
            collect(e, p);
            return;
          }
          // Fly to the player, through anything in the way.
          const speed = (MAGNET_SPEED + Math.hypot(p.vel.x, p.vel.z)) / Math.sqrt(d2);
          e.vel.x = dx * speed;
          e.vel.y = dy * speed;
          e.vel.z = dz * speed;
          if (e.body) e.body.noClip = true;
          return;
        }
        if (fullNoticeTimer <= 0) {
          fullNoticeTimer = 4;
          toast(p, 'Your pack is full.', 'warn', 'bag');
        }
      }
    }
    restDrop(e);
    if (!drop.stack.gear && (game.time.tick + e.id) % MERGE_INTERVAL_TICKS === 0) mergeNearby(e);
  }

  /** Hand rolled loot out: gold to `to` (or onto the ground when nobody is credited), everything else as drops at `pos`. */
  function releaseLoot(loot: ItemStack[], pos: Vec3, to: Entity | null, goldMul: number): void {
    for (const stack of loot) {
      if (stack.key !== GOLD_KEY) {
        api.spawnDrop(pos, stack);
        continue;
      }
      const inv = to?.inventory;
      if (!to || !inv) {
        api.spawnDrop(pos, { key: GOLD_KEY, count: Math.max(1, Math.round(stack.count * goldMul)) });
        continue;
      }
      const amount = Math.max(1, Math.round(stack.count * goldMul * (1 + getStat(to, 'goldFind'))));
      inv.gold += amount;
      events.emit('sfx', { name: 'coin', pos: to.pos });
      toast(to, `+${amount} gold`, 'loot', 'coin');
      changed(to);
    }
  }

  // ---------------------------------------------------------------- world interactions

  const blockCentre = (b: { x: number; y: number; z: number }, lift: number): Vec3 => ({ x: b.x + 0.5, y: b.y + lift, z: b.z + 0.5 });

  function harvest(player: Entity, b: { x: number; y: number; z: number; id: number }): void {
    const bush = b.id === B.BERRY_BUSH;
    const where = `${b.x},${b.y},${b.z}`;
    if (bush) {
      if ((regrow.get(where) ?? 0) > game.time.elapsed) {
        toast(player, 'This bush has been picked clean.', 'info', 'herb');
        return;
      }
      if (regrow.size > 512) for (const [k, t] of regrow) if (t <= game.time.elapsed) regrow.delete(k);
      regrow.set(where, game.time.elapsed + BERRY_REGROW_SECONDS);
    }
    const def = blockDef(b.id);
    const yields = HARVEST[b.id] ?? [{ item: def.drop ?? def.key, min: 1, max: 1 }];
    const luck = clamp(getStat(player, 'luck') * 0.5, 0, 0.5);
    const centre = blockCentre(b, 0.3);
    for (const y of yields) {
      if (y.chance !== undefined && !game.rng.chance(y.chance)) continue;
      const count = game.rng.int(y.min, y.max) + (y.chance === undefined && game.rng.chance(luck) ? 1 : 0);
      const left = api.giveKey(player, y.item, count);
      if (left > 0) api.spawnDrop(centre, { key: y.item, count: left });
    }
    if (!bush) game.world.setBlock(b.x, b.y, b.z, B.AIR, { by: player.id });
    setAction(player, 'interact', 0.4);
    events.emit('sfx', { name: 'pickup', pos: centre });
    events.emit('item:harvested', { player, block: b.id, x: b.x, y: b.y, z: b.z });
  }

  const lootContext = (player: Entity, x: number, z: number, bonusLuck: number): LootContext =>
    ({ level: game.spawner.levelAt(x, z), luck: getStat(player, 'luck') + bonusLuck, rng: game.rng });

  function breakCrate(player: Entity, b: { x: number; y: number; z: number; id: number }): void {
    const loot = rollLoot('crate', lootContext(player, b.x, b.z, 0));
    game.world.setBlock(b.x, b.y, b.z, B.AIR, { by: player.id });
    const centre = blockCentre(b, 0.3);
    setAction(player, 'interact', 0.4);
    events.emit('sfx', { name: 'block_break', pos: centre });
    events.emit('vfx', { name: 'block_break', pos: centre, blockId: b.id });
    releaseLoot(loot, centre, player, 1);
    events.emit('item:crateBroken', { player, x: b.x, y: b.y, z: b.z });
  }

  /** A chest's quality is fixed by where it stands, so it cannot be re-rolled by reloading. */
  function chestTier(x: number, y: number, z: number): ChestTier {
    const r = rand3(game.seed ^ 0x7ea5c4e5, x, y, z);
    return r < CHEST_EPIC ? 'epic' : r < CHEST_RARE ? 'rare' : 'common';
  }

  function openTreasure(player: Entity, b: { x: number; y: number; z: number; id: number }): void {
    const tier = chestTier(b.x, b.y, b.z);
    const loot = rollLoot(`chest:${tier}`, lootContext(player, b.x, b.z, CHEST_LUCK[tier]));
    // A recorded edit: the chest stays open when the chunk is reloaded and in the save file.
    game.world.setBlock(b.x, b.y, b.z, B.TREASURE_CHEST_OPEN, { by: player.id });
    const top = blockCentre(b, 1.1);
    setAction(player, 'interact', 0.5);
    events.emit('sfx', { name: 'chest_open', pos: top });
    events.emit('vfx', { name: 'sparkle', pos: top, color: tier === 'epic' ? 0xb76bff : tier === 'rare' ? 0x4f9dff : 0xf0c85a });
    releaseLoot(loot, top, player, 1);
    if (tier === 'epic' && isLocal(player)) {
      let best: ItemStack | null = null;
      for (const s of loot) if (s.gear && (!best || RARITIES.indexOf(rarityOf(s)) > RARITIES.indexOf(rarityOf(best)))) best = s;
      events.emit('ui:banner', { title: 'Epic Treasure', ...(best ? { subtitle: displayName(best) } : {}), kind: 'discover' });
    }
    events.emit('item:chestOpened', { player, x: b.x, y: b.y, z: b.z, tier });
  }

  unsubscribe.push(events.on('interact', ({ player, focus }) => {
    const b = focus.block;
    if (focus.type !== 'block' || !b || game.world.getBlock(b.x, b.y, b.z) !== b.id) return;
    if (focus.kind === 'harvest') harvest(player, b);
    else if (focus.kind === 'crate') breakCrate(player, b);
    else if (focus.kind === 'treasure') openTreasure(player, b);
  }));

  unsubscribe.push(events.on('combat:death', ({ entity, killer }) => {
    const c = entity.creature;
    const def = c ? creatures.find(entity.def) : undefined;
    // Tamed companions leave nothing behind.
    if (!c || !def || c.ownerId !== null) return;
    const owner = killer?.creature?.ownerId;
    const credit = (owner != null ? game.entities.get(owner) : undefined) ?? killer;
    const ctx: LootContext = { level: c.level, luck: (credit ? getStat(credit, 'luck') : 0) + RANK_LUCK[c.rank], rng: game.rng };
    const loot = rollLoot(def.loot, ctx);
    if (c.rank !== 'normal') for (const s of rollLoot(`creature:${c.rank}`, ctx)) loot.push(s);
    releaseLoot(loot, { x: entity.pos.x, y: entity.pos.y + 0.4, z: entity.pos.z }, credit, RANK_MUL[c.rank].loot);
  }));

  unsubscribe.push(events.on('combat:damage', ({ target, amount, dot }) => {
    const fx = target.inventory?.effects;
    if (fx?.recall && amount > 0 && !dot) cancelRecall(target, fx, true);
  }));

  unsubscribe.push(events.on('player:spawned', ({ player }) => {
    applyEquipment(player);
    if (player.player && !player.player.flags[STARTER_KIT_FLAG]) kitCheck = { id: player.id, ticks: 2 };
  }));

  // ---------------------------------------------------------------- system and API

  const api: System & ItemsApi = {
    name: 'items',

    update(dt: number): void {
      if (fullNoticeTimer > 0) fullNoticeTimer -= dt;
      if (kitCheck && --kitCheck.ticks <= 0) {
        const p = game.entities.get(kitCheck.id);
        kitCheck = null;
        // Only a character nobody has equipped yet gets the kit, so a module that hands out its own is not doubled.
        if (p?.player && p.inventory && !p.player.flags[STARTER_KIT_FLAG]) {
          if (isEmpty(p.inventory)) api.grantStarterKit(p);
          else p.player.flags[STARTER_KIT_FLAG] = 1;
        }
      }

      const p = game.player;
      const input = game.input;
      if (p && p.inventory && !input.blocked) {
        for (let q = 0; q < QUICK_ACTIONS.length; q++) {
          if (!input.pressed[QUICK_ACTIONS[q] as Action]) continue;
          const at = p.inventory.quick[q];
          if (at != null) api.use(p, at);
        }
      }

      const list = game.entities.all();
      for (let i = 0; i < list.length; i++) {
        const e = list[i] as Entity;
        if (e.removed) continue;
        if (e.drop) tickDrop(e, dt);
        else if (e.inventory?.effects) tickEffects(e, e.inventory, e.inventory.effects, dt);
      }
    },

    save(): unknown {
      const pending: Array<[string, number]> = [];
      for (const [where, ripeAt] of regrow) if (ripeAt > game.time.elapsed) pending.push([where, ripeAt]);
      return { regrow: pending };
    },

    load(data: unknown): void {
      regrow.clear();
      const saved = (data as { regrow?: Array<[string, number]> } | null)?.regrow;
      if (Array.isArray(saved)) for (const [where, ripeAt] of saved) regrow.set(where, ripeAt);
      // Modifiers and held items are derived from the equipment, so rebuild them rather than trust the snapshot.
      for (const e of game.entities.all()) if (e.inventory) applyEquipment(e);
    },

    dispose(): void {
      for (const off of unsubscribe) off();
      unsubscribe.length = 0;
    },

    give(e: Entity, stack: ItemStack): number {
      const inv = e.inventory;
      if (stack.count <= 0) return 0;
      if (!inv) return stack.count;
      if (stack.key === GOLD_KEY) {
        inv.gold += stack.count;
        events.emit('item:pickup', { entity: e, stack: { key: GOLD_KEY, count: stack.count } });
        changed(e);
        return 0;
      }
      const def = items.find(stack.key);
      if (!def) return stack.count;
      const onNewSlot = e.player && isQuickUsable(def) ? (index: number): void => autoBind(inv, index, def) : undefined;
      let left: number;
      let got: ItemStack;
      if (isGearDef(def)) {
        // Every piece of gear is its own instance; a bare key becomes common gear of the receiver's level.
        left = stack.count;
        got = stack;
        for (let i = 0; i < stack.count; i++) {
          const piece: ItemStack = stack.gear && i === 0
            ? { key: def.key, count: 1, gear: stack.gear }
            : api.createGear(def.key, stack.gear?.level ?? levelOf(e), stack.gear?.rarity ?? def.rarity ?? 'common');
          if (addStack(inv, piece) > 0) break;
          got = piece;
          left--;
        }
      } else {
        left = addStack(inv, stack, onNewSlot);
        got = stack;
      }
      const added = stack.count - left;
      if (added <= 0) return left;
      const gained: ItemStack = got.gear ? { key: def.key, count: added, gear: got.gear } : { key: def.key, count: added };
      events.emit('item:pickup', { entity: e, stack: gained });
      const rarity = rarityOf(gained);
      if (RARITIES.indexOf(rarity) >= RARITIES.indexOf('rare') || def.kind === 'key' || def.kind === 'quest') {
        toast(e, added > 1 ? `${displayName(gained)} x${added}` : displayName(gained), 'loot', def.icon);
      }
      changed(e);
      return left;
    },

    giveKey(e: Entity, key: string, count = 1): number {
      return api.give(e, { key, count });
    },

    take(e: Entity, key: string, count: number): boolean {
      const inv = e.inventory;
      if (!inv) return false;
      if (key === GOLD_KEY) {
        if (inv.gold < count) return false;
        inv.gold -= count;
      } else {
        if (!removeItem(inv, key, count)) return false;
        rebindEmptied(inv, key);
      }
      if (count > 0) changed(e);
      return true;
    },

    count(e: Entity, key: string): number {
      const inv = e.inventory;
      if (!inv) return 0;
      return key === GOLD_KEY ? inv.gold : countItem(inv, key);
    },

    equipBlocker(e: Entity, stack: ItemStack): string | null {
      const def = items.find(stack.key);
      if (!def || !def.slot || !stack.gear) return 'That cannot be equipped.';
      const p = e.player;
      if (!p) return null;
      const cls = classes.find(p.classKey);
      if (def.classes && !def.classes.includes(p.classKey)) return `${cls?.name ?? 'Your class'} cannot wear this.`;
      if (def.weaponType && cls && !cls.weaponTypes.includes(def.weaponType)) return `${cls.name} cannot wield this.`;
      if (stack.gear.level > p.level + EQUIP_LEVEL_LEEWAY) return `Requires level ${stack.gear.level - EQUIP_LEVEL_LEEWAY}.`;
      return null;
    },

    equip(e: Entity, invIndex: number): boolean {
      return equipFrom(e, invIndex, false);
    },

    unequip(e: Entity, slot: EquipSlot): boolean {
      const inv = e.inventory;
      const stack = inv?.equipment[slot];
      if (!inv || !stack) return false;
      const free = firstFreeSlot(inv);
      if (free < 0) return fail(e, 'Your pack is full.');
      inv.slots[free] = stack;
      setEquipped(e, inv, slot, null);
      recomputeStats(e);
      refreshHeld(e);
      events.emit('sfx', { name: 'ui_equip', pos: e.pos });
      changed(e);
      return true;
    },

    use(e: Entity, invIndex: number): boolean {
      const inv = e.inventory;
      const stack = inv?.slots[invIndex];
      const def = stack ? items.find(stack.key) : undefined;
      const effect = def?.use;
      if (!inv || !def || !effect || !isAliveEntity(e) || (e.combat !== undefined && e.combat.stagger > 0)) return false;
      const fx = effectsOf(inv);
      if ((fx.cooldowns[def.key] ?? 0) > 0) return false;
      if (!applyUse(e, def, effect, fx)) return false;
      startCooldown(e, fx, def);
      if (effect.type === 'recall') {
        // The scroll is spent when the channel completes.
        setAction(e, 'cast_up', RECALL_CHANNEL);
        events.emit('sfx', { name: 'cast_radiant', pos: e.pos });
        return true;
      }
      consume(e, inv, invIndex, def.key);
      if (effect.type === 'food') {
        setAction(e, 'eat', 0.8);
        events.emit('sfx', { name: 'eat', pos: e.pos });
      } else if (effect.type === 'heal' || effect.type === 'status') {
        setAction(e, 'eat', 0.6);
        events.emit('sfx', { name: 'drink', pos: e.pos });
      } else {
        setAction(e, 'interact', 0.6);
        events.emit('sfx', { name: 'unlock', pos: e.pos });
      }
      events.emit('item:used', { entity: e, key: def.key });
      changed(e);
      return true;
    },

    moveSlot(e: Entity, from: number, to: number): void {
      const inv = e.inventory;
      if (!inv || from === to || from < 0 || to < 0 || from >= inv.slots.length || to >= inv.slots.length) return;
      const a = inv.slots[from];
      const b = inv.slots[to];
      if (!a) return;
      const room = b && canStackWith(a, b) ? maxStack(b) - b.count : 0;
      if (b && room > 0) {
        const moved = Math.min(room, a.count);
        b.count += moved;
        a.count -= moved;
        if (a.count <= 0) {
          inv.slots[from] = null;
          // The quick slot follows the items into the merged stack.
          const bound = inv.quick.includes(to);
          for (let q = 0; q < inv.quick.length; q++) if (inv.quick[q] === from) inv.quick[q] = bound ? null : to;
        }
      } else {
        inv.slots[from] = b ?? null;
        inv.slots[to] = a;
        for (let q = 0; q < inv.quick.length; q++) {
          if (inv.quick[q] === from) inv.quick[q] = to;
          else if (inv.quick[q] === to) inv.quick[q] = from;
        }
      }
      changed(e);
    },

    dropFromSlot(e: Entity, invIndex: number, count?: number): void {
      const inv = e.inventory;
      const stack = inv?.slots[invIndex];
      if (!inv || !stack) return;
      const n = clamp(Math.floor(count ?? stack.count), 1, stack.count);
      const thrown: ItemStack = stack.gear ? stack : { key: stack.key, count: n };
      if (n >= stack.count) {
        inv.slots[invIndex] = null;
        rebindEmptied(inv, stack.key);
      } else stack.count -= n;
      const reach = (e.body?.radius ?? 0.3) + 0.6;
      const drop = api.spawnDrop({ x: e.pos.x - Math.sin(e.yaw) * reach, y: e.pos.y + 0.8, z: e.pos.z - Math.cos(e.yaw) * reach }, thrown);
      (drop.drop as NonNullable<Entity['drop']>).pickupDelay = DROP_DISCARD_DELAY;
      drop.vel.x = -Math.sin(e.yaw) * 2.5;
      drop.vel.z = -Math.cos(e.yaw) * 2.5;
      changed(e);
    },

    sortInventory(e: Entity): void {
      const inv = e.inventory;
      if (!inv) return;
      const boundKeys = inv.quick.map((at) => (at != null ? inv.slots[at]?.key ?? null : null));
      const stacks: ItemStack[] = [];
      for (const s of inv.slots) {
        if (!s) continue;
        const cap = maxStack(s);
        if (cap > 1) {
          for (const t of stacks) {
            if (s.count <= 0) break;
            if (!canStackWith(t, s) || t.count >= cap) continue;
            const moved = Math.min(cap - t.count, s.count);
            t.count += moved;
            s.count -= moved;
          }
        }
        if (s.count > 0) stacks.push(s);
      }
      const rank = (s: ItemStack): number => {
        const kind = KIND_ORDER.indexOf(items.find(s.key)?.kind ?? '');
        return kind < 0 ? KIND_ORDER.length : kind;
      };
      stacks.sort((a, b) =>
        rank(a) - rank(b)
        || RARITIES.indexOf(rarityOf(b)) - RARITIES.indexOf(rarityOf(a))
        || displayName(a).localeCompare(displayName(b))
        || (b.gear?.level ?? 0) - (a.gear?.level ?? 0)
        || b.count - a.count);
      for (let i = 0; i < inv.slots.length; i++) inv.slots[i] = stacks[i] ?? null;
      for (let q = 0; q < inv.quick.length; q++) {
        const key = boundKeys[q];
        let at: number | null = null;
        if (key) {
          for (let i = 0; i < stacks.length; i++) {
            if ((stacks[i] as ItemStack).key === key && !inv.quick.slice(0, q).includes(i)) {
              at = i;
              break;
            }
          }
        }
        inv.quick[q] = at;
      }
      changed(e);
    },

    setQuick(e: Entity, quickIndex: number, invIndex: number | null): void {
      const inv = e.inventory;
      if (!inv || quickIndex < 0 || quickIndex >= inv.quick.length) return;
      if (invIndex !== null) {
        if (invIndex < 0 || invIndex >= inv.slots.length) return;
        unbindSlot(inv, invIndex);
      }
      inv.quick[quickIndex] = invIndex;
      changed(e);
    },

    spawnDrop(pos: Vec3, stack: ItemStack, ownerId: number | null = null): Entity {
      const def = items.find(stack.key);
      const valuable = !!stack.gear && RARITIES.indexOf(stack.gear.rarity) >= RARITIES.indexOf('rare');
      const e = game.entities.create('drop', stack.key, pos, {
        name: displayName(stack),
        // Drops are part of the world a save restores.
        persistent: true,
        body: createBody(DROP_RADIUS, DROP_HEIGHT, 0, { pushable: false, stepHeight: 0 }),
        drop: {
          stack: stack.gear ? { key: stack.key, count: 1, gear: stack.gear } : { key: stack.key, count: stack.count },
          pickupDelay: DROP_PICKUP_DELAY, ownerId, ttl: valuable ? DROP_TTL_VALUABLE : DROP_TTL,
        },
        visual: {
          model: dropModel(def), scale: 1, ...(def ? { colors: { main: def.color } } : {}), locomotion: 'idle', action: null, flash: 0,
          hidden: false, opacity: 1, heldMain: null, heldOff: null, attachment: null,
        },
      });
      // A small hop in a direction that depends only on the entity id, so loot fans out without touching the game rng.
      const angle = hashToFloat(hash32(e.id)) * TAU;
      e.vel.x = Math.cos(angle) * 1.6;
      e.vel.y = 2.6;
      e.vel.z = Math.sin(angle) * 1.6;
      return e;
    },

    rollLoot(tableKey: string, ctx: LootContext): ItemStack[] {
      return rollLoot(tableKey, ctx);
    },

    rollRarity,

    createGear(key: string, level: number, rarity?: Rarity, seed?: number): ItemStack {
      const def = items.find(key);
      if (!isGearDef(def)) return { key, count: 1 };
      return { key, count: 1, gear: rollGear(def, level, rarity, seed ?? game.rng.int(1, 0x7fffffff)) };
    },

    gearMods,
    displayName,
    rarityOf,
    sellValue,
    buyValue,

    upgradeCost,
    upgrade: upgradeGear,

    upgradeItem(e: Entity, where: number | EquipSlot): boolean {
      const inv = e.inventory;
      if (!inv) return false;
      const stack = typeof where === 'number' ? inv.slots[where] : inv.equipment[where];
      const cost = stack ? upgradeCost(stack) : null;
      if (!stack || !cost) return fail(e, 'This cannot be improved any further.');
      if (inv.gold < cost.gold) return fail(e, 'Not enough gold.');
      for (const need of cost.items) if (countItem(inv, need.item) < need.count) return fail(e, `Requires ${need.count} ${items.find(need.item)?.name ?? need.item}.`);
      inv.gold -= cost.gold;
      for (const need of cost.items) {
        removeItem(inv, need.item, need.count);
        rebindEmptied(inv, need.item);
      }
      upgradeGear(stack);
      if (typeof where !== 'number') {
        applySlot(e, where);
        recomputeStats(e);
      }
      events.emit('sfx', { name: 'craft', pos: e.pos });
      events.emit('item:upgraded', { entity: e, stack });
      changed(e);
      return true;
    },

    recipesFor(station: string): RecipeDef[] {
      if (!stationIndex || stationIndex.size !== recipes.size) {
        const byStation = new Map<string, RecipeDef[]>();
        for (const r of recipes.all()) {
          const list = byStation.get(r.station);
          if (list) list.push(r);
          else byStation.set(r.station, [r]);
        }
        stationIndex = { size: recipes.size, byStation };
      }
      return stationIndex.byStation.get(station) ?? [];
    },

    canCraft(e: Entity, recipeKey: string): boolean {
      const inv = e.inventory;
      const r = recipes.find(recipeKey);
      if (!inv || !r || !items.has(r.output.item)) return false;
      if (r.locked && !e.player?.recipes[r.key]) return false;
      for (const input of r.inputs) if (countItem(inv, input.item) < input.count) return false;
      return true;
    },

    craft(e: Entity, recipeKey: string): boolean {
      const inv = e.inventory;
      if (!inv || !api.canCraft(e, recipeKey)) return false;
      const r = recipes.get(recipeKey);
      for (const input of r.inputs) {
        removeItem(inv, input.item, input.count);
        rebindEmptied(inv, input.item);
      }
      const def = items.get(r.output.item);
      let made: ItemStack = { key: def.key, count: r.output.count };
      if (isGearDef(def)) {
        const top = def.tier !== undefined ? TIER_MAX_LEVEL[def.tier] ?? Infinity : Infinity;
        const level = Math.min(r.gearLevel ?? levelOf(e), top);
        for (let i = 0; i < r.output.count; i++) {
          made = api.createGear(def.key, level, rollRarity(game.rng, getStat(e, 'luck'), def.rarity));
          if (api.give(e, made) > 0) api.spawnDrop(e.pos, made);
        }
      } else {
        const left = api.give(e, made);
        if (left > 0) api.spawnDrop(e.pos, { key: def.key, count: left });
      }
      events.emit('sfx', { name: 'craft', pos: e.pos });
      events.emit('item:crafted', { entity: e, recipe: r.key, stack: made });
      changed(e);
      return true;
    },

    toolPower(e: Entity, kind: ToolKind): { tier: number; speed: number } {
      let tier = 0;
      let speed = 1;
      const slots = e.inventory?.slots;
      if (slots) {
        for (const s of slots) {
          const tool = s ? items.find(s.key)?.tool : undefined;
          if (!tool || tool.kind !== kind) continue;
          if (tool.tier > tier || (tool.tier === tier && tool.speed > speed)) {
            tier = tool.tier;
            speed = tool.speed;
          }
        }
      }
      return { tier, speed };
    },

    grantStarterKit(player: Entity): void {
      const pc = player.player;
      const inv = player.inventory;
      if (!pc || !inv) return;
      pc.flags[STARTER_KIT_FLAG] = 1;
      const listed = classes.find(pc.classKey)?.startingItems ?? [];
      const kit: ItemStack[] = listed.length
        ? listed
        : [...(DEFAULT_CLASS_KIT[pc.classKey] ?? []).map((key) => ({ key, count: 1 })), ...DEFAULT_COMMON_KIT];
      for (const stack of kit) api.give(player, stack);
      for (let i = 0; i < inv.slots.length; i++) {
        const slot = items.find(inv.slots[i]?.key)?.slot;
        if (slot && !inv.equipment[slot]) equipFrom(player, i, true);
      }
    },
  };

  return api;
}
