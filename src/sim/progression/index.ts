import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import { hashString } from '../../core/rng';
import type { System } from '../../core/system';
import { abilities, boons, classes, creatures, items } from '../../content';
import { B } from '../../content/blocks';
import { LEVEL_CAP, MAX_WORLD_TIER, WORLD_TIER_LEVELS, discoveryXp, killXp, levelDiffXpMul, xpToNext } from '../balance';
import type { InventoryComponent } from '../items/types';
import { getStat, recomputeStats, removeStatModsByPrefix, setBaseStats, setStatMods } from '../stats/stats';
import type { StatMod } from '../stats/types';
import { COUNTERS, DISTANCE_COUNTERS } from './counters';
import { describeMods, scaleMods } from './describe';
import { clampLevel, classStatsAt, skillPointsForLevel, totalSkillPointsAt } from './growth';
import { MASTERY_BONUS_PER_STEP, MASTERY_STEP, masteryBreakdown } from './mastery';
import { PERKS } from './content/skills';
import type { ClassDef, MasteryBreakdown, PlayerComponent, ProgressionApi, SkillEffect, SkillNodeDef } from './types';

export { COUNTERS, DISTANCE_COUNTERS } from './counters';
export { STAT_LABELS, describeMods } from './describe';
export { classStatsAt, skillPointsForLevel, totalSkillPointsAt } from './growth';
export { MASTERY_BONUS_PER_STEP, MASTERY_STEP } from './mastery';
export { CAPSTONE_LEVEL, PERKS, ULTIMATE_BRANCH, ULTIMATE_LEVEL } from './content/skills';

export const LOADOUT_SLOTS = 4;
export const ULTIMATE_SLOT = 3;

const SKILL_SOURCE = 'skill:';
const BOON_SOURCE = 'boon:';
const MASTERY_SOURCE = 'boon:mastery';
const KIT_FLAG = 'kitGiven';
/** A position change larger than this in one tick is a teleport, not travel. */
const MAX_TRAVEL_PER_TICK = 1.5;
const MASTERY_CHECK_SECONDS = 1;

const UNLOCK_NAMES: Record<string, string> = {
  glider: 'Glider', climbing: 'Climbing Gear', boat: 'Boat', mount: 'Mount', doubleJump: 'Double Jump', lantern: 'Lantern',
};

type SlotKind = 'active' | 'ultimate';

const bump = (counters: Record<string, number>, key: string, by = 1): void => {
  counters[key] = (counters[key] ?? 0) + by;
};

const abilityOf = (effect: SkillEffect): string | null => (effect.type === 'ability' ? effect.ability : null);

/** True when a node teaches `ability` through its main or an extra effect. */
function nodeTeaches(node: SkillNodeDef, ability: string): boolean {
  if (abilityOf(node.effect) === ability) return true;
  if (node.extraEffects) for (const e of node.extraEffects) if (abilityOf(e) === ability) return true;
  return false;
}

/** Stat modifiers of a node at a rank, or an empty list when it grants none. */
function nodeMods(node: SkillNodeDef, rank: number): StatMod[] {
  let mods = node.effect.type === 'stat' ? scaleMods(node.effect.mods, rank) : [];
  if (node.extraEffects) for (const e of node.extraEffects) if (e.type === 'stat') mods = mods.concat(scaleMods(e.mods, rank));
  return mods;
}

/** Which kind of loadout slot an ability fits, or null for basics, specials and anything that is not slotted. */
function slotKindOf(cls: ClassDef, ability: string): SlotKind | null {
  if (ability === cls.ultimateAbility) return 'ultimate';
  if (ability === cls.basicAbility || ability === cls.specialAbility) return null;
  const def = abilities.find(ability);
  if (!def) return 'active';
  return def.kind === 'ultimate' ? 'ultimate' : def.kind === 'active' ? 'active' : null;
}

function findItemSlot(inv: InventoryComponent, key: string): number {
  for (let i = 0; i < inv.slots.length; i++) if (inv.slots[i]?.key === key) return i;
  return -1;
}

/**
 * PROGRESSION. Everything a character earns lives on its PlayerComponent and is permanent: class
 * levels and skills (kept separately per class), traversal unlocks, boons, mastery and lifetime
 * counters. This system turns kills, discoveries and quests into XP, keeps the derived state (base
 * stats, 'skill:*' and 'boon:*' modifier sources, body flags) in step with it, and can rebuild all
 * of that from the component alone, which is what makes saves and class switches safe.
 */
export function createProgressionSystem(game: Game): System & ProgressionApi {
  const { events } = game;
  const treeIndex = new WeakMap<ClassDef, Map<string, SkillNodeDef>>();
  const baseScratch: Record<string, number> = {};
  const subscriptions: Array<() => void> = [];

  // Observation state for the local player. Re-derived from the entity whenever the player changes.
  let trackedId = -1;
  let lastJumpsUsed = 0;
  let seenGlider = 0;
  let seenClimbing = 0;
  let masteryTimer = 0;

  // ------------------------------------------------------------------ lookups

  const classOf = (pc: PlayerComponent): ClassDef | undefined => classes.find(pc.classKey);

  function nodeOf(cls: ClassDef, key: string): SkillNodeDef | undefined {
    let index = treeIndex.get(cls);
    if (!index) {
      index = new Map();
      for (const node of cls.skillTree) index.set(node.key, node);
      treeIndex.set(cls, index);
    }
    return index.get(key);
  }

  /** The starter and anything a ranked node teaches. Basics and specials come with the class and are not "learned". */
  function hasLearned(pc: PlayerComponent, cls: ClassDef, ability: string): boolean {
    if (ability === cls.starterAbility || cls.startingLoadout.includes(ability)) return true;
    for (const node of cls.skillTree) if ((pc.skills[node.key] ?? 0) > 0 && nodeTeaches(node, ability)) return true;
    return false;
  }

  /** The player credited with something `actor` did: the actor itself, or the owner of a pet. */
  function creditedPlayer(actor: Entity | null): Entity | null {
    if (!actor) return null;
    if (actor.player) return actor;
    const owner = actor.creature ? game.entities.get(actor.creature.ownerId) : undefined;
    return owner?.player ? owner : null;
  }

  // ------------------------------------------------------------------ derived state

  /** Write the mirror fields through to the active class's record, creating it on first use. */
  function storeActive(pc: PlayerComponent): void {
    const cp = pc.classes[pc.classKey];
    if (!cp) {
      pc.classes[pc.classKey] = { level: pc.level, xp: pc.xp, skillPoints: pc.skillPoints, skills: pc.skills, loadout: pc.loadout };
      return;
    }
    cp.level = pc.level;
    cp.xp = pc.xp;
    cp.skillPoints = pc.skillPoints;
    cp.skills = pc.skills;
    cp.loadout = pc.loadout;
  }

  function applyBaseStats(player: Entity, cls: ClassDef, level: number, reset: boolean): void {
    const stats = player.stats;
    if (!stats) return;
    // A class switch must not leave the previous class's identity stats (backstab, blockPower) behind.
    if (reset) for (const k in stats.base) delete stats.base[k];
    for (const k in baseScratch) delete baseScratch[k];
    setBaseStats(player, classStatsAt(cls, level, baseScratch));
  }

  function syncBodyFlags(player: Entity, pc: PlayerComponent): void {
    seenGlider = pc.unlocks.glider ?? 0;
    seenClimbing = pc.unlocks.climbing ?? 0;
    const body = player.body;
    if (!body) return;
    body.canGlide = seenGlider >= 1;
    body.canClimb = seenClimbing >= 1;
  }

  function boonCount(pc: PlayerComponent, key: string): number {
    let n = 0;
    for (const k of pc.boons) if (k === key) n++;
    return n;
  }

  function applyBoon(player: Entity, pc: PlayerComponent, key: string): void {
    const def = boons.find(key);
    if (def) setStatMods(player, BOON_SOURCE + key, scaleMods(def.mods, boonCount(pc, key)));
  }

  /** Bring the mastery bonus up to date. True when it changed (the caller recomputes stats). */
  function applyMastery(player: Entity, pc: PlayerComponent, announce: boolean): boolean {
    const stats = player.stats;
    if (!stats) return false;
    const m = masteryBreakdown(pc);
    const want = m.bonusSteps * MASTERY_BONUS_PER_STEP;
    const have = stats.mods[MASTERY_SOURCE]?.[0]?.pct ?? 0;
    if (Math.abs(want - have) < 1e-9) return false;
    const mods: StatMod[] = want > 0 ? [{ stat: 'power', pct: want }, { stat: 'maxHp', pct: want }] : [];
    setStatMods(player, MASTERY_SOURCE, mods);
    if (announce && want > have) {
      events.emit('ui:toast', { text: `Mastery ${m.total}: ${describeMods(mods)}`, kind: 'good', icon: 'star' });
    }
    return true;
  }

  /** Drop loadout entries the class cannot use there, and duplicates. */
  function sanitizeLoadout(pc: PlayerComponent, cls: ClassDef): void {
    const loadout = pc.loadout;
    loadout.length = LOADOUT_SLOTS;
    for (let i = 0; i < LOADOUT_SLOTS; i++) {
      const key = loadout[i] ?? null;
      const wanted: SlotKind = i === ULTIMATE_SLOT ? 'ultimate' : 'active';
      const valid = key !== null && loadout.indexOf(key) === i && hasLearned(pc, cls, key) && slotKindOf(cls, key) === wanted;
      loadout[i] = valid ? key : null;
    }
  }

  /** Put a newly learned ability on the action bar if its kind of slot has room. */
  function autoSlot(pc: PlayerComponent, cls: ClassDef, ability: string): void {
    if (pc.loadout.includes(ability)) return;
    const kind = slotKindOf(cls, ability);
    if (kind === 'ultimate') {
      if (pc.loadout[ULTIMATE_SLOT] == null) pc.loadout[ULTIMATE_SLOT] = ability;
    } else if (kind === 'active') {
      for (let i = 0; i < ULTIMATE_SLOT; i++) {
        if (pc.loadout[i] == null) {
          pc.loadout[i] = ability;
          return;
        }
      }
    }
  }

  function refresh(player: Entity): void {
    const pc = player.player;
    if (!pc) return;
    const cls = classOf(pc);
    if (!cls) return;
    player.def = cls.key;
    pc.level = clampLevel(pc.level);
    pc.worldTier = Math.max(0, Math.min(pc.worldTier, pc.maxWorldTier, MAX_WORLD_TIER));

    // Skills: forget nodes the tree no longer has, cap ranks, and hand back any points that frees up.
    let spent = 0;
    for (const key of Object.keys(pc.skills)) {
      const node = nodeOf(cls, key);
      const rank = node ? Math.min(node.maxRank, Math.floor(pc.skills[key] ?? 0)) : 0;
      if (rank > 0) pc.skills[key] = rank;
      else delete pc.skills[key];
      spent += Math.max(0, rank);
    }
    pc.skillPoints = Math.max(pc.skillPoints, totalSkillPointsAt(pc.level) - spent, 0);
    sanitizeLoadout(pc, cls);
    storeActive(pc);

    applyBaseStats(player, cls, pc.level, true);
    removeStatModsByPrefix(player, SKILL_SOURCE);
    removeStatModsByPrefix(player, BOON_SOURCE);
    for (const node of cls.skillTree) {
      const rank = pc.skills[node.key] ?? 0;
      if (rank > 0) setStatMods(player, SKILL_SOURCE + node.key, nodeMods(node, rank));
    }
    for (const key of pc.boons) if (!player.stats?.mods[BOON_SOURCE + key]) applyBoon(player, pc, key);
    applyMastery(player, pc, false);
    syncBodyFlags(player, pc);
    recomputeStats(player);
  }

  // ------------------------------------------------------------------ xp and levels

  function addXp(player: Entity, amount: number, source = 'misc'): void {
    const pc = player.player;
    if (!pc || !(amount > 0)) return;
    const gained = Math.max(1, Math.round(amount * (1 + getStat(player, 'xpGain'))));
    pc.xp += gained;
    const from = pc.level;
    let points = 0;
    // At the cap the overflow simply accumulates.
    while (pc.level < LEVEL_CAP && pc.xp >= xpToNext(pc.level)) {
      pc.xp -= xpToNext(pc.level);
      pc.level++;
      points += skillPointsForLevel(pc.level);
    }
    pc.skillPoints += points;
    storeActive(pc);
    events.emit('player:xp', { player, amount: gained, source });
    if (pc.level === from) return;

    const cls = classOf(pc);
    if (cls) applyBaseStats(player, cls, pc.level, false);
    applyMastery(player, pc, true);
    recomputeStats(player);
    const v = player.vitals;
    if (v && v.hp > 0) {
      v.hp = getStat(player, 'maxHp');
      v.mp = getStat(player, 'maxMp');
      v.stamina = getStat(player, 'maxStamina');
    }
    for (let level = from + 1; level <= pc.level; level++) events.emit('player:levelUp', { player, level });
    events.emit('ui:banner', {
      title: `Level ${pc.level}`, subtitle: `+${points} skill point${points === 1 ? '' : 's'}`, kind: 'level',
    });
    events.emit('sfx', { name: 'levelup', pos: player.pos });
    events.emit('vfx', { name: 'levelup', pos: { x: player.pos.x, y: player.pos.y, z: player.pos.z }, entityId: player.id });
  }

  // ------------------------------------------------------------------ skills

  function canUnlockSkill(player: Entity, nodeKey: string): boolean {
    const pc = player.player;
    const cls = pc && classOf(pc);
    if (!pc || !cls) return false;
    const node = nodeOf(cls, nodeKey);
    if (!node || pc.skillPoints < 1 || (pc.skills[nodeKey] ?? 0) >= node.maxRank) return false;
    if (pc.level < (node.requiresLevel ?? 1)) return false;
    if (node.requires) for (const req of node.requires) if ((pc.skills[req] ?? 0) < 1) return false;
    return true;
  }

  function applyRankEffect(player: Entity, pc: PlayerComponent, cls: ClassDef, effect: SkillEffect): void {
    if (effect.type === 'ability') {
      autoSlot(pc, cls, effect.ability);
      const def = abilities.find(effect.ability);
      events.emit('ui:toast', { text: `Learned ${def?.name ?? effect.ability}`, kind: 'good', icon: def?.icon ?? 'book' });
    } else if (effect.type === 'unlock') {
      grantUnlock(player, effect.key, effect.tier);
    }
  }

  function unlockSkill(player: Entity, nodeKey: string): boolean {
    if (!canUnlockSkill(player, nodeKey)) return false;
    const pc = player.player as PlayerComponent;
    const cls = classOf(pc) as ClassDef;
    const node = nodeOf(cls, nodeKey) as SkillNodeDef;
    const rank = (pc.skills[nodeKey] ?? 0) + 1;
    pc.skills[nodeKey] = rank;
    pc.skillPoints--;
    const mods = nodeMods(node, rank);
    if (mods.length) {
      setStatMods(player, SKILL_SOURCE + nodeKey, mods);
      recomputeStats(player);
    }
    applyRankEffect(player, pc, cls, node.effect);
    if (node.extraEffects) for (const e of node.extraEffects) applyRankEffect(player, pc, cls, e);
    storeActive(pc);
    events.emit('player:skill', { player, node: nodeKey, rank });
    return true;
  }

  function respec(player: Entity): void {
    const pc = player.player;
    const cls = pc && classOf(pc);
    if (!pc || !cls) return;
    for (const key of Object.keys(pc.skills)) {
      pc.skillPoints += pc.skills[key] ?? 0;
      delete pc.skills[key];
    }
    removeStatModsByPrefix(player, SKILL_SOURCE);
    sanitizeLoadout(pc, cls);
    storeActive(pc);
    recomputeStats(player);
    events.emit('player:respec', { player });
  }

  function knownAbilities(player: Entity): string[] {
    const out: string[] = [];
    const pc = player.player;
    const cls = pc && classOf(pc);
    if (!pc || !cls) return out;
    const add = (key: string | null | undefined): void => {
      if (key && !out.includes(key)) out.push(key);
    };
    add(cls.basicAbility);
    add(cls.specialAbility);
    add(cls.starterAbility);
    for (const key of cls.startingLoadout) add(key);
    for (const node of cls.skillTree) {
      if ((pc.skills[node.key] ?? 0) < 1) continue;
      add(abilityOf(node.effect));
      if (node.extraEffects) for (const e of node.extraEffects) add(abilityOf(e));
    }
    return out;
  }

  function loadoutChoices(player: Entity, slot: number): string[] {
    const pc = player.player;
    const cls = pc && classOf(pc);
    if (!cls || !Number.isInteger(slot) || slot < 0 || slot >= LOADOUT_SLOTS) return [];
    const wanted: SlotKind = slot === ULTIMATE_SLOT ? 'ultimate' : 'active';
    return knownAbilities(player).filter((key) => slotKindOf(cls, key) === wanted);
  }

  function setLoadout(player: Entity, slot: number, abilityKey: string | null): boolean {
    const pc = player.player;
    const cls = pc && classOf(pc);
    if (!pc || !cls || !Number.isInteger(slot) || slot < 0 || slot >= LOADOUT_SLOTS) return false;
    const loadout = pc.loadout;
    while (loadout.length < LOADOUT_SLOTS) loadout.push(null);
    if (abilityKey === null) {
      loadout[slot] = null;
      return true;
    }
    if (!hasLearned(pc, cls, abilityKey)) return false;
    if (slotKindOf(cls, abilityKey) !== (slot === ULTIMATE_SLOT ? 'ultimate' : 'active')) return false;
    const from = loadout.indexOf(abilityKey);
    if (from === slot) return true;
    // Already slotted elsewhere: the two slots trade places, so the bar never holds a duplicate.
    if (from >= 0) loadout[from] = loadout[slot] ?? null;
    loadout[slot] = abilityKey;
    return true;
  }

  function perk(player: Entity, key: string): number {
    const pc = player.player;
    const cls = pc && classOf(pc);
    if (!pc || !cls) return 0;
    let total = 0;
    for (const node of cls.skillTree) {
      const rank = pc.skills[node.key] ?? 0;
      if (rank < 1) continue;
      if (node.effect.type === 'perk' && node.effect.perk === key) total += rank * (node.effect.value ?? 1);
      if (node.extraEffects) for (const e of node.extraEffects) if (e.type === 'perk' && e.perk === key) total += rank * (e.value ?? 1);
    }
    return total;
  }

  // ------------------------------------------------------------------ unlocks, boons, world tiers

  function unlockTier(player: Entity, key: string): number {
    return player.player?.unlocks[key] ?? 0;
  }

  function grantUnlock(player: Entity, key: string, tier: number): void {
    const pc = player.player;
    if (!pc || !(tier > (pc.unlocks[key] ?? 0))) return;
    pc.unlocks[key] = tier;
    syncBodyFlags(player, pc);
    events.emit('player:unlock', { player, key, tier });
    const name = UNLOCK_NAMES[key] ?? key;
    events.emit('ui:banner', {
      title: tier > 1 ? `${name} upgraded` : `${name} unlocked`, subtitle: tier > 1 ? `Tier ${tier}. Yours everywhere, for good.` : 'Yours everywhere, for good.',
      kind: 'discover',
    });
    events.emit('sfx', { name: 'unlock' });
  }

  function grantBoon(player: Entity, boonKey: string): boolean {
    const pc = player.player;
    const def = boons.find(boonKey);
    if (!pc || !def || boonCount(pc, boonKey) >= (def.maxStacks ?? 1)) return false;
    pc.boons.push(boonKey);
    applyBoon(player, pc, boonKey);
    recomputeStats(player);
    events.emit('player:boon', { player, boon: boonKey });
    events.emit('ui:toast', { text: `${def.name}: ${describeMods(def.mods)}`, kind: 'good', icon: def.icon });
    return true;
  }

  function setWorldTier(player: Entity, tier: number): boolean {
    const pc = player.player;
    if (!pc || !Number.isInteger(tier) || tier < 0 || tier > Math.min(pc.maxWorldTier, MAX_WORLD_TIER)) return false;
    if (pc.worldTier !== tier) {
      pc.worldTier = tier;
      events.emit('player:worldTier', { player, tier, maxTier: pc.maxWorldTier });
    }
    return true;
  }

  function unlockWorldTier(player: Entity, tier: number): boolean {
    const pc = player.player;
    if (!pc || !Number.isInteger(tier)) return false;
    const next = Math.min(tier, MAX_WORLD_TIER);
    if (next <= pc.maxWorldTier) return false;
    pc.maxWorldTier = next;
    events.emit('player:worldTier', { player, tier: pc.worldTier, maxTier: next });
    events.emit('ui:banner', {
      title: `World Tier ${next} unlocked`, subtitle: `Enemies up to ${WORLD_TIER_LEVELS * next} levels stronger, with better spoils.`, kind: 'boss',
    });
    return true;
  }

  function effectiveZoneLevel(zoneLevel: number, player?: Entity | null): number {
    return zoneLevel + WORLD_TIER_LEVELS * (player?.player?.worldTier ?? 0);
  }

  // ------------------------------------------------------------------ classes and mastery

  function switchClass(player: Entity, classKey: string): boolean {
    const pc = player.player;
    const next = classes.find(classKey);
    if (!pc || !next || next.key === pc.classKey) return false;
    if ((player.vitals && player.vitals.hp <= 0) || player.combat?.action) return false;
    const previous = pc.classKey;
    storeActive(pc);
    const cp = pc.classes[next.key] ?? { level: 1, xp: 0, skillPoints: 0, skills: {}, loadout: [...next.startingLoadout] };
    pc.classes[next.key] = cp;
    pc.classKey = next.key;
    pc.level = cp.level;
    pc.xp = cp.xp;
    pc.skillPoints = cp.skillPoints;
    pc.skills = cp.skills;
    pc.loadout = cp.loadout;
    refresh(player);
    events.emit('player:classChanged', { player, classKey: next.key, previous });
    events.emit('ui:banner', { title: next.name, subtitle: `Level ${pc.level}`, kind: 'level' });
    return true;
  }

  function breakdown(player: Entity): MasteryBreakdown {
    const pc = player.player;
    if (pc) return masteryBreakdown(pc);
    return { classLevels: 0, bestiary: 0, bestiaryEntries: 0, discoveries: 0, discoveredPois: 0, liberated: 0, total: 0, bonusSteps: 0, nextBonusAt: MASTERY_STEP };
  }

  // ------------------------------------------------------------------ event reactions

  function onKill(player: Entity, pc: PlayerComponent, victim: Entity): void {
    const c = victim.creature;
    if (!c || c.ownerId === player.id) return;
    const firstOfKind = !pc.bestiary[victim.def];
    pc.bestiary[victim.def] = (pc.bestiary[victim.def] ?? 0) + 1;
    bump(pc.counters, COUNTERS.kills);
    if (c.rank === 'elite') bump(pc.counters, COUNTERS.killsElite);
    else if (c.rank === 'champion') bump(pc.counters, COUNTERS.killsChampion);
    else if (c.rank === 'boss') bump(pc.counters, COUNTERS.killsBoss);

    const xp = killXp(c.level, creatures.find(victim.def)?.xp ?? 1, c.rank) * levelDiffXpMul(pc.level, c.level);
    addXp(player, xp, 'kill');
    if (firstOfKind && applyMastery(player, pc, true)) recomputeStats(player);

    const v = player.vitals;
    if (!v || v.hp <= 0) return;
    const heal = perk(player, PERKS.killHeal);
    if (heal > 0) game.combat.heal(player, player, getStat(player, 'maxHp') * heal);
    const mana = perk(player, PERKS.killMana);
    if (mana > 0) v.mp = Math.min(getStat(player, 'maxMp'), v.mp + getStat(player, 'maxMp') * mana);
    const stamina = perk(player, PERKS.killStamina);
    if (stamina > 0) v.stamina = Math.min(getStat(player, 'maxStamina'), v.stamina + stamina);
  }

  /** Pay discovery XP for a zone or point of interest, once per character. */
  function claimPlace(player: Entity, id: string, pay: boolean, source: string): void {
    const pc = player.player;
    if (!pc) return;
    const explored = (pc.explored ??= {});
    if (explored[id]) return;
    explored[id] = 1;
    if (pay) addXp(player, discoveryXp(pc.level), source);
  }

  function giveStartingKit(player: Entity): void {
    const pc = player.player;
    const inv = player.inventory;
    if (!pc || !inv || pc.flags[KIT_FLAG]) return;
    pc.flags[KIT_FLAG] = 1;
    const cls = classOf(pc);
    if (!cls) return;
    const isGear = (key: string): boolean => {
      const def = items.find(key);
      return !!def?.slot && (def.kind === 'weapon' || def.kind === 'armor' || def.kind === 'accessory');
    };
    // A new character's bag is empty, so the kit fits; anything a full bag refuses is simply not given.
    for (const stack of cls.startingItems) {
      const gear = !stack.gear && stack.count === 1 && isGear(stack.key);
      game.items.give(player, gear ? game.items.createGear(stack.key, 1, 'common', hashString(stack.key)) : { ...stack });
    }
    for (const stack of cls.startingItems) {
      if (!isGear(stack.key)) continue;
      const slot = findItemSlot(inv, stack.key);
      if (slot >= 0) game.items.equip(player, slot);
    }
    const bind = (quick: number, wantFood: boolean): void => {
      if (inv.quick[quick] != null) return;
      for (const stack of cls.startingItems) {
        const def = items.find(stack.key);
        if (!def || (def.kind !== 'consumable' && def.kind !== 'food')) continue;
        if ((def.kind === 'food' || def.use?.type === 'food') !== wantFood) continue;
        const slot = findItemSlot(inv, stack.key);
        if (slot >= 0) {
          inv.quick[quick] = slot;
          return;
        }
      }
    };
    bind(0, false);
    bind(1, true);
  }

  subscriptions.push(
    events.on('player:spawned', ({ player }) => giveStartingKit(player)),
    events.on('combat:death', ({ entity, killer }) => {
      const player = creditedPlayer(killer);
      if (player?.player && player !== entity) onKill(player, player.player, entity);
    }),
    events.on('combat:damage', ({ source, target, amount }) => {
      if (!(amount > 0)) return;
      if (target.player) bump(target.player.counters, COUNTERS.damageTaken, amount);
      const dealer = creditedPlayer(source);
      if (dealer?.player && dealer !== target) bump(dealer.player.counters, COUNTERS.damageDealt, amount);
    }),
    events.on('player:died', ({ player }) => {
      if (player.player) bump(player.player.counters, COUNTERS.deaths);
    }),
    events.on('player:landed', ({ player, fallDistance }) => {
      const pc = player.player;
      // Fall damage has been dealt by the time this fires, so a living player survived the fall.
      if (!pc || (player.vitals && player.vitals.hp <= 0)) return;
      if (fallDistance > (pc.counters[COUNTERS.highestFall] ?? 0)) pc.counters[COUNTERS.highestFall] = fallDistance;
    }),
    events.on('player:discovered', ({ player, poi }) => {
      claimPlace(player, poi.id, true, 'discovery');
      if (player.player && applyMastery(player, player.player, true)) recomputeStats(player);
    }),
    // The zone a session starts in is not a discovery; every other first entry is.
    events.on('player:zoneEntered', ({ player, zone, previous }) => claimPlace(player, zone.id, previous !== null, 'zone')),
    events.on('item:crafted', ({ entity }) => {
      if (entity.player) bump(entity.player.counters, COUNTERS.itemsCrafted);
    }),
    events.on('world:blockChanged', ({ oldId, newId, by }) => {
      if (by === undefined || oldId === newId) return;
      const pc = game.entities.get(by)?.player;
      if (pc) bump(pc.counters, newId === B.AIR ? COUNTERS.blocksRemoved : COUNTERS.blocksPlaced);
    }),
  );

  return {
    name: 'progression',

    update(dt: number): void {
      const p = game.player;
      const pc = p?.player;
      if (!p || !pc) return;
      const body = p.body;
      if (p.id !== trackedId) {
        trackedId = p.id;
        lastJumpsUsed = body?.jumpsUsed ?? 0;
        masteryTimer = 0;
      }
      const counters = pc.counters;
      bump(counters, COUNTERS.playtime, dt);

      if (body) {
        const distanceKey = DISTANCE_COUNTERS[body.mode];
        if (distanceKey) {
          const dx = p.pos.x - p.prevPos.x;
          const dz = p.pos.z - p.prevPos.z;
          // On foot only ground covered counts, so jumping on the spot is not travel.
          const d = body.mode === 'walk' ? Math.hypot(dx, dz) : Math.hypot(dx, p.pos.y - p.prevPos.y, dz);
          if (d > 1e-4 && d < MAX_TRAVEL_PER_TICK) {
            bump(counters, distanceKey, d);
            bump(counters, COUNTERS.distance, d);
          }
        }
        if (body.jumpsUsed > lastJumpsUsed) bump(counters, COUNTERS.jumps);
        lastJumpsUsed = body.jumpsUsed;
        // Unlocks written straight to the component (debug tools, items) still reach the body.
        if ((pc.unlocks.glider ?? 0) !== seenGlider || (pc.unlocks.climbing ?? 0) !== seenClimbing) syncBodyFlags(p, pc);
      }

      // Liberated lands and discoveries are recorded by other systems; pick their mastery up here.
      masteryTimer -= dt;
      if (masteryTimer <= 0) {
        masteryTimer = MASTERY_CHECK_SECONDS;
        if (applyMastery(p, pc, true)) recomputeStats(p);
      }
    },

    dispose(): void {
      for (const off of subscriptions) off();
      subscriptions.length = 0;
    },

    addXp,
    xpToNext,
    canUnlockSkill,
    unlockSkill,
    respec,
    setLoadout,
    knownAbilities,
    perk,
    grantUnlock,
    unlockTier,
    grantBoon,
    switchClass,
    refresh,
    mastery: (player: Entity) => breakdown(player).total,
    setWorldTier,
    masteryBreakdown: breakdown,
    effectiveZoneLevel,
    unlockWorldTier,
    boonStacks: (player: Entity, boonKey: string) => (player.player ? boonCount(player.player, boonKey) : 0),
    loadoutChoices,
  };
}
