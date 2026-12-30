import { describe, expect, it, vi } from 'vitest';
import type { Entity } from '../../core/entity';
import { Game } from '../../core/game';
import { items } from '../../content';
import { B } from '../../content/blocks';
import { LEVEL_CAP, MAX_WORLD_TIER, WORLD_TIER_LEVELS, discoveryXp, killXp, xpToNext } from '../balance';
import type { CreatureRank } from '../creatures/types';
import type { EquipSlot, ItemDef, ItemStack } from '../items/types';
import { FLOOR, createArena } from '../physics/test-world';
import { getStat, setStatMods } from '../stats/stats';
import type { Poi, ZoneInfo } from '../world/types';
import { CLASSES } from './content/classes';
import { COUNTERS, classStatsAt, totalSkillPointsAt } from './index';
import type { PlayerComponent, ProgressionApi } from './types';

const AT = { x: 0.5, y: 150, z: 0.5 };
const TICK = 1 / 60;

interface Rig {
  game: Game;
  p: Entity;
  pc: PlayerComponent;
  prog: ProgressionApi;
}

function setup(classKey = 'vanguard', seed = 11): Rig {
  const game = new Game({ seed });
  const p = game.spawnPlayer({ name: 'Tester', classKey }, AT);
  // Measure the class alone: the starting kit's weapon and shield add stats of their own.
  for (const slot of ['mainhand', 'offhand'] as const) game.items.unequip(p, slot);
  return { game, p, pc: p.player!, prog: game.progression };
}

function levelTo({ prog, p, pc }: Rig, level: number): void {
  while (pc.level < level) prog.addXp(p, xpToNext(pc.level) - pc.xp);
}

function unlockAll(rig: Rig, ...nodes: string[]): void {
  for (const node of nodes) expect(rig.prog.unlockSkill(rig.p, node), node).toBe(true);
}

function spawnCreature(game: Game, level: number, rank: CreatureRank = 'normal', ownerId: number | null = null, def = 'test_beast'): Entity {
  return game.entities.create('creature', def, { x: 3, y: 150, z: 3 }, {
    creature: { level, rank, spawnId: null, ownerId, petXp: 0, petName: null, idleTime: 0 },
  });
}

const kill = (game: Game, victim: Entity, killer: Entity | null): void => game.events.emit('combat:death', { entity: victim, killer });

const poi = (id: string): Poi => ({ id, type: 'ruin', name: 'Old Stones', x: 10, y: 70, z: 10, radius: 8, zoneId: 'z:0:0', level: 1 });
const zone = (id: string): ZoneInfo => ({ id, name: 'Testmere', biome: 'meadow', level: 1, center: { x: 0, z: 0 }, radius: 200, safe: false });

const spentPoints = (pc: PlayerComponent): number => Object.values(pc.skills).reduce((a, b) => a + b, 0);

describe('xp and levels', () => {
  it('uses the balance curve and carries the remainder into the next level', () => {
    const rig = setup();
    const { game, p, pc, prog } = rig;
    expect(prog.xpToNext(7)).toBe(xpToNext(7));
    const xpEvents: Array<{ amount: number; source: string }> = [];
    game.events.on('player:xp', (e) => xpEvents.push({ amount: e.amount, source: e.source }));

    prog.addXp(p, 40, 'quest');
    expect(pc.level).toBe(1);
    expect(pc.xp).toBe(40);
    expect(xpEvents).toEqual([{ amount: 40, source: 'quest' }]);
    prog.addXp(p, 0);
    prog.addXp(p, -5);
    expect(pc.xp).toBe(40);

    prog.addXp(p, 70);
    expect(pc.level).toBe(2);
    expect(pc.xp).toBe(10);
    expect(pc.skillPoints).toBe(1);
  });

  it('gains several levels at once, with stats, vitals, points, events and cues', () => {
    const rig = setup();
    const { game, p, pc, prog } = rig;
    const levels: number[] = [];
    const banners: string[] = [];
    const sounds: string[] = [];
    const effects: string[] = [];
    game.events.on('player:levelUp', (e) => levels.push(e.level));
    game.events.on('ui:banner', (e) => banners.push(`${e.kind}:${e.title}:${e.subtitle}`));
    game.events.on('sfx', (e) => sounds.push(e.name));
    game.events.on('vfx', (e) => effects.push(e.name));
    p.vitals!.hp = 10;
    p.vitals!.mp = 1;
    p.vitals!.stamina = 2;

    prog.addXp(p, xpToNext(1) + xpToNext(2) + xpToNext(3) + xpToNext(4) + 7);
    expect(pc.level).toBe(5);
    expect(pc.xp).toBe(7);
    expect(levels).toEqual([2, 3, 4, 5]);
    expect(pc.skillPoints).toBe(5);
    expect(banners).toEqual(['level:Level 5:+5 skill points']);
    expect(sounds).toContain('levelup');
    expect(effects).toContain('levelup');

    const cls = CLASSES.find((c) => c.key === 'vanguard')!;
    const base = classStatsAt(cls, 5);
    expect(p.stats!.base.power).toBeCloseTo(base.power as number, 9);
    expect(getStat(p, 'power')).toBeCloseTo(8 + 1.75 * 4, 9);
    expect(getStat(p, 'maxHp')).toBe(Math.round(122 + 18.5 * 4));
    expect(getStat(p, 'armor')).toBeCloseTo(8 + 1.2 * 4, 9);
    expect(p.vitals!.hp).toBe(getStat(p, 'maxHp'));
    expect(p.vitals!.mp).toBe(getStat(p, 'maxMp'));
    expect(p.vitals!.stamina).toBe(getStat(p, 'maxStamina'));

    // The mirror fields and the class record always agree.
    expect(pc.classes.vanguard).toEqual({ level: 5, xp: 7, skillPoints: 5, skills: pc.skills, loadout: pc.loadout });
  });

  it('applies the xpGain stat', () => {
    const { p, pc, prog } = setup();
    setStatMods(p, 'test', [{ stat: 'xpGain', add: 0.5 }]);
    prog.addXp(p, 20);
    expect(pc.xp).toBe(30);
  });

  it('stops at the level cap and keeps the overflow', () => {
    const rig = setup('shade');
    const { p, pc, prog } = rig;
    let total = 0;
    for (let level = 1; level < LEVEL_CAP; level++) total += xpToNext(level);
    prog.addXp(p, total + 1234);
    expect(pc.level).toBe(LEVEL_CAP);
    expect(pc.xp).toBe(1234);
    expect(pc.skillPoints).toBe(totalSkillPointsAt(LEVEL_CAP));
    prog.addXp(p, 1000);
    expect(pc.level).toBe(LEVEL_CAP);
    expect(pc.xp).toBe(2234);
    expect(prog.xpToNext(LEVEL_CAP)).toBe(Infinity);
  });

  it('does not revive a dead character on level up', () => {
    const { p, pc, prog } = setup();
    p.vitals!.hp = 0;
    prog.addXp(p, xpToNext(1));
    expect(pc.level).toBe(2);
    expect(p.vitals!.hp).toBe(0);
  });
});

describe('skills', () => {
  it('enforces points, levels and prerequisites', () => {
    const rig = setup();
    const { p, pc, prog } = rig;
    expect(prog.canUnlockSkill(p, 'van_whetted_edge')).toBe(false);
    levelTo(rig, 2);
    expect(prog.canUnlockSkill(p, 'van_whetted_edge')).toBe(true);
    expect(prog.canUnlockSkill(p, 'van_cleave')).toBe(true);
    expect(prog.canUnlockSkill(p, 'van_bloodletter')).toBe(false);
    expect(prog.canUnlockSkill(p, 'van_warcry')).toBe(false);
    expect(prog.canUnlockSkill(p, 'way_snare')).toBe(false);
    expect(prog.canUnlockSkill(p, 'nope')).toBe(false);
    expect(prog.unlockSkill(p, 'van_bloodletter')).toBe(false);

    expect(prog.unlockSkill(p, 'van_cleave')).toBe(true);
    expect(pc.skillPoints).toBe(0);
    expect(pc.skills.van_cleave).toBe(1);
    expect(prog.knownAbilities(p)).toContain('vanguard_cleave');
    expect(pc.loadout).toEqual(['vanguard_bash', 'vanguard_cleave', null, null]);
    expect(prog.unlockSkill(p, 'van_bloodletter')).toBe(false);

    levelTo(rig, 3);
    expect(prog.canUnlockSkill(p, 'van_cleave')).toBe(false);
    expect(prog.canUnlockSkill(p, 'van_bloodletter')).toBe(true);
    levelTo(rig, 9);
    expect(prog.canUnlockSkill(p, 'van_earthsplitter')).toBe(false);
    levelTo(rig, 10);
    expect(prog.canUnlockSkill(p, 'van_earthsplitter')).toBe(true);
  });

  it('scales stat modifiers with rank and stops at the maximum', () => {
    const rig = setup();
    const { game, p, pc, prog } = rig;
    levelTo(rig, 9);
    const ranks: number[] = [];
    game.events.on('player:skill', (e) => ranks.push(e.rank));
    const armor = getStat(p, 'armor');
    const hp = getStat(p, 'maxHp');
    for (let rank = 1; rank <= 5; rank++) {
      expect(prog.unlockSkill(p, 'van_ironhide')).toBe(true);
      expect(getStat(p, 'armor')).toBeCloseTo(armor * (1 + 0.04 * rank), 9);
      expect(getStat(p, 'maxHp')).toBe(Math.round(hp * (1 + 0.02 * rank)));
    }
    expect(ranks).toEqual([1, 2, 3, 4, 5]);
    expect(prog.canUnlockSkill(p, 'van_ironhide')).toBe(false);
    expect(prog.unlockSkill(p, 'van_ironhide')).toBe(false);
    expect(p.stats!.mods['skill:van_ironhide']).toEqual([{ stat: 'armor', pct: 0.2 }, { stat: 'maxHp', pct: 0.1 }]);

    unlockAll(rig, 'van_shield_drill', 'van_shield_drill');
    expect(getStat(p, 'blockPower')).toBeCloseTo(0.76, 9);
    expect(pc.skillPoints + spentPoints(pc)).toBe(totalSkillPointsAt(9));
  });

  it('gates capstones behind level 20 and the branch, and grants their perk', () => {
    const rig = setup();
    const { game, p, pc, prog } = rig;
    levelTo(rig, 19);
    unlockAll(rig, 'van_cleave', 'van_whetted_edge', 'van_bloodletter', 'van_heavy_hands', 'van_leap');
    expect(prog.canUnlockSkill(p, 'van_red_harvest')).toBe(false);
    levelTo(rig, 20);
    expect(prog.perk(p, 'kill_heal')).toBe(0);
    expect(prog.unlockSkill(p, 'van_red_harvest')).toBe(true);
    expect(prog.perk(p, 'kill_heal')).toBeCloseTo(0.06, 9);
    expect(prog.perk(p, 'kill_mana')).toBe(0);
    expect(getStat(p, 'lifesteal')).toBeCloseTo(0.04, 9);
    expect(pc.skillPoints + spentPoints(pc)).toBe(totalSkillPointsAt(20));

    const heal = vi.spyOn(game.combat, 'heal');
    kill(game, spawnCreature(game, 20), p);
    expect(heal).toHaveBeenCalledTimes(1);
    expect(heal.mock.calls[0]![2]).toBeCloseTo(getStat(p, 'maxHp') * 0.06, 6);
  });

  it('restores mana and stamina on kills through the other kill perks', () => {
    const mage = setup('runeweaver');
    levelTo(mage, 20);
    unlockAll(mage, 'run_chain', 'run_gathering_static', 'run_quick_weave', 'run_conduit', 'run_surge', 'run_eye_of_the_gale');
    mage.p.vitals!.mp = 10;
    kill(mage.game, spawnCreature(mage.game, 20), mage.p);
    expect(mage.p.vitals!.mp).toBeCloseTo(10 + getStat(mage.p, 'maxMp') * 0.08, 6);

    const rogue = setup('shade');
    levelTo(rogue, 20);
    unlockAll(rogue, 'sha_find_the_gap', 'sha_honed_edge', 'sha_flurry', 'sha_deep_cuts', 'sha_relentless', 'sha_last_word');
    rogue.p.vitals!.stamina = 5;
    kill(rogue.game, spawnCreature(rogue.game, 20), rogue.p);
    expect(rogue.p.vitals!.stamina).toBe(35);
    expect(getStat(rogue.p, 'backstab')).toBeCloseTo(0.35 + 0.05 + 0.2, 9);
  });

  it('refunds everything on respec', () => {
    const rig = setup();
    const { game, p, pc, prog } = rig;
    levelTo(rig, 12);
    const before = { armor: getStat(p, 'armor'), hp: getStat(p, 'maxHp'), points: pc.skillPoints };
    unlockAll(rig, 'van_ironhide', 'van_ironhide', 'van_bastion', 'van_cleave', 'van_earthsplitter');
    expect(pc.loadout).toEqual(['vanguard_bash', 'vanguard_bastion', 'vanguard_cleave', 'vanguard_earthsplitter']);
    expect(getStat(p, 'armor')).toBeGreaterThan(before.armor);
    let respecs = 0;
    game.events.on('player:respec', () => respecs++);

    prog.respec(p);
    expect(respecs).toBe(1);
    expect(pc.skills).toEqual({});
    expect(pc.skillPoints).toBe(before.points);
    expect(pc.skillPoints).toBe(totalSkillPointsAt(12));
    expect(Object.keys(p.stats!.mods).filter((k) => k.startsWith('skill:'))).toEqual([]);
    expect(getStat(p, 'armor')).toBeCloseTo(before.armor, 9);
    expect(getStat(p, 'maxHp')).toBe(before.hp);
    expect(pc.loadout).toEqual(['vanguard_bash', null, null, null]);
    expect(prog.knownAbilities(p)).toEqual(['vanguard_slash1', 'vanguard_guard', 'vanguard_bash']);
    expect(pc.classes.vanguard!.skills).toBe(pc.skills);
  });
});

describe('loadout', () => {
  it('takes known actives in slots 0 to 2 and only the ultimate in slot 3, without duplicates', () => {
    const rig = setup('wayfarer');
    const { p, pc, prog } = rig;
    expect(pc.loadout).toEqual(['wayfarer_volley', null, null, null]);
    expect(prog.knownAbilities(p)).toEqual(['wayfarer_shot1', 'wayfarer_aimed', 'wayfarer_volley']);
    levelTo(rig, 10);
    unlockAll(rig, 'way_snare', 'way_mark', 'way_stormfall');
    expect(pc.loadout).toEqual(['wayfarer_volley', 'wayfarer_snare', 'wayfarer_mark', 'wayfarer_stormfall']);
    expect(prog.loadoutChoices(p, 0)).toEqual(['wayfarer_volley', 'wayfarer_snare', 'wayfarer_mark']);
    expect(prog.loadoutChoices(p, 3)).toEqual(['wayfarer_stormfall']);

    expect(prog.setLoadout(p, 3, 'wayfarer_snare')).toBe(false);
    expect(prog.setLoadout(p, 0, 'wayfarer_stormfall')).toBe(false);
    expect(prog.setLoadout(p, 1, 'wayfarer_piercer')).toBe(false);
    expect(prog.setLoadout(p, 1, 'wayfarer_aimed')).toBe(false);
    expect(prog.setLoadout(p, 1, 'wayfarer_shot1')).toBe(false);
    expect(prog.setLoadout(p, 1, 'vanguard_bash')).toBe(false);
    expect(prog.setLoadout(p, 4, 'wayfarer_snare')).toBe(false);
    expect(prog.setLoadout(p, -1, 'wayfarer_snare')).toBe(false);
    expect(prog.setLoadout(p, 1.5, 'wayfarer_snare')).toBe(false);
    expect(pc.loadout).toEqual(['wayfarer_volley', 'wayfarer_snare', 'wayfarer_mark', 'wayfarer_stormfall']);

    // Slotting an ability that is already on the bar swaps the two slots.
    expect(prog.setLoadout(p, 0, 'wayfarer_snare')).toBe(true);
    expect(pc.loadout).toEqual(['wayfarer_snare', 'wayfarer_volley', 'wayfarer_mark', 'wayfarer_stormfall']);
    expect(prog.setLoadout(p, 2, null)).toBe(true);
    expect(prog.setLoadout(p, 2, 'wayfarer_volley')).toBe(true);
    expect(pc.loadout).toEqual(['wayfarer_snare', null, 'wayfarer_volley', 'wayfarer_stormfall']);
    expect(prog.setLoadout(p, 3, null)).toBe(true);
    expect(prog.setLoadout(p, 3, 'wayfarer_stormfall')).toBe(true);
    expect(new Set(pc.loadout.filter(Boolean)).size).toBe(pc.loadout.filter(Boolean).length);
    expect(pc.classes.wayfarer!.loadout).toBe(pc.loadout);
  });
});

describe('kill xp', () => {
  it('scales with the level difference and feeds the bestiary and counters', () => {
    const rig = setup();
    const { game, p, pc } = rig;
    const sources: string[] = [];
    game.events.on('player:xp', (e) => sources.push(e.source));

    kill(game, spawnCreature(game, 1), p);
    expect(pc.xp).toBe(killXp(1, 1, 'normal'));
    expect(sources).toEqual(['kill']);
    expect(pc.bestiary.test_beast).toBe(1);
    expect(pc.counters[COUNTERS.kills]).toBe(1);

    // Five or more levels above: 30% more.
    const before = pc.xp;
    kill(game, spawnCreature(game, 6), p);
    expect(pc.xp - before).toBe(Math.round(killXp(6, 1, 'normal') * 1.3));
    expect(pc.bestiary.test_beast).toBe(2);

    // Far below the player's level: a tenth, but never nothing.
    levelTo(rig, 12);
    const high = pc.xp;
    kill(game, spawnCreature(game, 1), p);
    expect(pc.xp - high).toBe(Math.max(1, Math.round(killXp(1, 1, 'normal') * 0.1)));
    kill(game, spawnCreature(game, 7), p);
    expect(pc.xp - high - 1).toBe(Math.round(killXp(7, 1, 'normal') * 0.5));

    const elite = pc.xp;
    kill(game, spawnCreature(game, 12, 'elite', null, 'test_brute'), p);
    expect(pc.xp - elite).toBe(killXp(12, 1, 'elite'));
    expect(killXp(12, 1, 'elite')).toBeGreaterThan(killXp(12, 1, 'normal') * 2.9);
    expect(pc.counters[COUNTERS.killsElite]).toBe(1);
    expect(pc.counters[COUNTERS.kills]).toBe(5);
    expect(pc.bestiary).toEqual({ test_beast: 4, test_brute: 1 });
  });

  it('credits the owner of a pet, and nobody for unowned kills', () => {
    const { game, p, pc } = setup();
    const pet = spawnCreature(game, 1, 'normal', p.id, 'test_pet');
    const wild = spawnCreature(game, 1, 'normal', null, 'test_wolf');

    kill(game, spawnCreature(game, 1), pet);
    expect(pc.xp).toBe(killXp(1, 1, 'normal'));
    expect(pc.counters[COUNTERS.kills]).toBe(1);

    kill(game, spawnCreature(game, 1), wild);
    kill(game, spawnCreature(game, 1), null);
    // Losing or killing your own pet is not a kill.
    kill(game, pet, wild);
    kill(game, pet, p);
    expect(pc.xp).toBe(killXp(1, 1, 'normal'));
    expect(pc.counters[COUNTERS.kills]).toBe(1);
    expect(pc.bestiary).toEqual({ test_beast: 1 });
  });
});

describe('discovery xp', () => {
  it('pays once per point of interest and once per newly entered zone', () => {
    const { game, p, pc } = setup();
    const reward = discoveryXp(1);
    expect(reward).toBeGreaterThan(0);

    game.events.emit('player:discovered', { player: p, poi: poi('poi:ruin:1:1') });
    expect(pc.xp).toBe(reward);
    game.events.emit('player:discovered', { player: p, poi: poi('poi:ruin:1:1') });
    expect(pc.xp).toBe(reward);
    game.events.emit('player:discovered', { player: p, poi: poi('poi:ruin:2:1') });
    expect(pc.xp).toBe(reward * 2);

    // The zone a session starts in pays nothing; each later first entry does.
    game.events.emit('player:zoneEntered', { player: p, zone: zone('z:0:0'), previous: null });
    expect(pc.xp).toBe(reward * 2);
    game.events.emit('player:zoneEntered', { player: p, zone: zone('z:1:0'), previous: zone('z:0:0') });
    expect(pc.xp).toBe(reward * 3);
    game.events.emit('player:zoneEntered', { player: p, zone: zone('z:0:0'), previous: zone('z:1:0') });
    game.events.emit('player:zoneEntered', { player: p, zone: zone('z:1:0'), previous: zone('z:0:0') });
    expect(pc.xp).toBe(reward * 3);
    expect(Object.keys(pc.explored!).sort()).toEqual(['poi:ruin:1:1', 'poi:ruin:2:1', 'z:0:0', 'z:1:0']);
  });
});

describe('unlocks', () => {
  it('announces new tiers and keeps the body flags in step', () => {
    const { game, p, pc, prog } = setup();
    const unlocked: string[] = [];
    const banners: string[] = [];
    game.events.on('player:unlock', (e) => unlocked.push(`${e.key}:${e.tier}`));
    game.events.on('ui:banner', (e) => banners.push(e.title));
    expect(p.body!.canClimb).toBe(true);
    expect(p.body!.canGlide).toBe(false);
    expect(prog.unlockTier(p, 'glider')).toBe(0);

    prog.grantUnlock(p, 'glider', 1);
    expect(p.body!.canGlide).toBe(true);
    expect(prog.unlockTier(p, 'glider')).toBe(1);
    prog.grantUnlock(p, 'glider', 3);
    prog.grantUnlock(p, 'glider', 2);
    prog.grantUnlock(p, 'glider', 3);
    expect(prog.unlockTier(p, 'glider')).toBe(3);
    prog.grantUnlock(p, 'doubleJump', 1);
    expect(unlocked).toEqual(['glider:1', 'glider:3', 'doubleJump:1']);
    expect(banners).toEqual(['Glider unlocked', 'Glider upgraded', 'Double Jump unlocked']);

    pc.unlocks.climbing = 0;
    prog.refresh(p);
    expect(p.body!.canClimb).toBe(false);
    expect(p.body!.canGlide).toBe(true);
  });

  it('picks up unlocks written straight to the component', () => {
    const { game, p, pc } = setup();
    pc.unlocks.glider = 1;
    game.getSystem('progression')!.update(TICK);
    expect(p.body!.canGlide).toBe(true);
  });
});

describe('boons', () => {
  it('applies permanent modifiers that stack up to the limit', () => {
    const { game, p, pc, prog } = setup();
    const granted: string[] = [];
    game.events.on('player:boon', (e) => granted.push(e.boon));
    const hp = getStat(p, 'maxHp');
    const power = getStat(p, 'power');

    expect(prog.grantBoon(p, 'ember_hearthglow')).toBe(true);
    expect(getStat(p, 'maxHp')).toBe(hp + 25);
    expect(prog.grantBoon(p, 'ember_hearthglow')).toBe(true);
    expect(getStat(p, 'maxHp')).toBe(hp + 50);
    expect(prog.boonStacks(p, 'ember_hearthglow')).toBe(2);
    expect(p.stats!.mods['boon:ember_hearthglow']).toEqual([{ stat: 'maxHp', add: 50 }]);

    expect(prog.grantBoon(p, 'ember_forgeheart')).toBe(true);
    expect(prog.grantBoon(p, 'beacon_wardenfall')).toBe(true);
    expect(getStat(p, 'power')).toBeCloseTo(power * (1 + 0.02 + 0.015), 9);
    expect(getStat(p, 'maxHp')).toBe(Math.round((hp + 50) * 1.015));

    expect(prog.grantBoon(p, 'ember_first_flame')).toBe(true);
    expect(prog.grantBoon(p, 'ember_first_flame')).toBe(false);
    expect(prog.grantBoon(p, 'no_such_boon')).toBe(false);
    expect(granted).toEqual(['ember_hearthglow', 'ember_hearthglow', 'ember_forgeheart', 'beacon_wardenfall', 'ember_first_flame']);
    expect(pc.boons).toEqual(granted);

    // Boons survive anything that rebuilds the character.
    const final = { ...p.stats!.final };
    prog.refresh(p);
    for (const k in final) expect(p.stats!.final[k], k).toBeCloseTo(final[k]!, 9);
    expect(prog.boonStacks(p, 'ember_hearthglow')).toBe(2);
  });

  it('reaches traversal stats', () => {
    const { p, prog } = setup();
    for (const key of ['ember_cragfinger', 'ember_updraft', 'ember_tidewarm', 'ember_springheel', 'beacon_wayfinder']) prog.grantBoon(p, key);
    expect(getStat(p, 'climbSpeed')).toBeCloseTo(1.08, 9);
    expect(getStat(p, 'glideSpeed')).toBeCloseTo(1.06, 9);
    expect(getStat(p, 'swimSpeed')).toBeCloseTo(1.1, 9);
    expect(getStat(p, 'jumpPower')).toBeCloseTo(1.04, 9);
    expect(getStat(p, 'moveSpeed')).toBeCloseTo(1.015, 9);
  });
});

describe('class switching', () => {
  it('keeps separate progress per class and shares everything else', () => {
    const rig = setup();
    const { game, p, pc, prog } = rig;
    levelTo(rig, 5);
    unlockAll(rig, 'van_cleave', 'van_ironhide');
    prog.grantUnlock(p, 'glider', 1);
    prog.grantBoon(p, 'ember_hearthglow');
    pc.discovered['poi:ruin:1:1'] = 1;
    p.inventory!.slots[0] = { key: 'worn_sword', count: 1 };
    p.inventory!.gold = 42;
    const vanguardHp = getStat(p, 'maxHp');
    const inventory = JSON.stringify(p.inventory);
    const changes: string[] = [];
    game.events.on('player:classChanged', (e) => changes.push(`${e.previous}>${e.classKey}`));

    expect(prog.switchClass(p, 'vanguard')).toBe(false);
    expect(prog.switchClass(p, 'bard')).toBe(false);
    expect(prog.switchClass(p, 'shade')).toBe(true);
    expect(changes).toEqual(['vanguard>shade']);
    expect(pc.classKey).toBe('shade');
    expect(p.def).toBe('shade');
    expect(pc.level).toBe(1);
    expect(pc.xp).toBe(0);
    expect(pc.skills).toEqual({});
    expect(pc.skillPoints).toBe(0);
    expect(pc.loadout).toEqual(['shade_rend', null, null, null]);
    expect(getStat(p, 'backstab')).toBeCloseTo(0.35, 9);
    expect(getStat(p, 'blockPower')).toBeCloseTo(0.5, 9);
    expect(getStat(p, 'poisePower')).toBe(0);
    expect(getStat(p, 'maxHp')).toBe(98 + 25);
    expect(p.vitals!.hp).toBeLessThanOrEqual(getStat(p, 'maxHp'));
    expect(Object.keys(p.stats!.mods).filter((k) => k.startsWith('skill:'))).toEqual([]);
    expect(prog.canUnlockSkill(p, 'van_whetted_edge')).toBe(false);

    // Never touched by a switch: unlocks, boons, inventory, discoveries.
    expect(pc.unlocks).toEqual({ climbing: 1, glider: 1 });
    expect(p.body!.canGlide).toBe(true);
    expect(pc.boons).toEqual(['ember_hearthglow']);
    expect(JSON.stringify(p.inventory)).toBe(inventory);
    expect(pc.discovered).toEqual({ 'poi:ruin:1:1': 1 });

    levelTo(rig, 3);
    unlockAll(rig, 'sha_vanish');
    expect(pc.classes.vanguard).toMatchObject({ level: 5, skills: { van_cleave: 1, van_ironhide: 1 } });
    expect(prog.mastery(p)).toBe(8);

    expect(prog.switchClass(p, 'vanguard')).toBe(true);
    expect(pc.level).toBe(5);
    expect(pc.skills).toEqual({ van_cleave: 1, van_ironhide: 1 });
    expect(pc.loadout).toEqual(['vanguard_bash', 'vanguard_cleave', null, null]);
    expect(getStat(p, 'maxHp')).toBe(vanguardHp);
    expect(getStat(p, 'backstab')).toBe(0);
    expect(getStat(p, 'blockPower')).toBeCloseTo(0.7, 9);
    expect(pc.classes.shade).toMatchObject({ level: 3, skills: { sha_vanish: 1 }, loadout: ['shade_rend', 'shade_vanish', null, null] });
  });

  it('refuses to switch while dead or in the middle of an action', () => {
    const { p, prog } = setup();
    p.combat!.action = { ability: 'vanguard_slash1', phase: 'windup', t: 0, aim: { x: 0, y: 0, z: -1 }, targetId: null, hitIds: [], charge: 0 };
    expect(prog.switchClass(p, 'shade')).toBe(false);
    p.combat!.action = null;
    p.vitals!.hp = 0;
    expect(prog.switchClass(p, 'shade')).toBe(false);
  });
});

describe('mastery', () => {
  it('sums class levels, bestiary, discoveries and liberated lands, and pays a bonus every 10 points', () => {
    const rig = setup();
    const { game, p, pc, prog } = rig;
    expect(prog.mastery(p)).toBe(1);
    levelTo(rig, 5);
    prog.switchClass(p, 'shade');
    levelTo(rig, 2);
    expect(prog.mastery(p)).toBe(7);

    for (let i = 0; i < 29; i++) pc.bestiary[`beast_${i}`] = 1 + i;
    for (let i = 0; i < 11; i++) pc.discovered[`poi:camp:${i}:0`] = 1;
    for (let i = 0; i < 6; i++) pc.discovered[`z:${i}:0`] = 1;
    pc.liberated['z:0:0'] = 1;
    expect(prog.masteryBreakdown(p)).toEqual({
      classLevels: 7, bestiary: 2, bestiaryEntries: 29, discoveries: 2, discoveredPois: 11, liberated: 1,
      total: 12, bonusSteps: 1, nextBonusAt: 20,
    });
    expect(prog.mastery(p)).toBe(12);

    // The bonus reaches the stats on the next check, as a 'boon:mastery' source.
    const power = getStat(p, 'power');
    const hp = getStat(p, 'maxHp');
    game.getSystem('progression')!.update(TICK);
    expect(p.stats!.mods['boon:mastery']).toEqual([{ stat: 'power', pct: 0.01 }, { stat: 'maxHp', pct: 0.01 }]);
    expect(getStat(p, 'power')).toBeCloseTo(power * 1.01, 9);
    expect(getStat(p, 'maxHp')).toBe(Math.round(hp * 1.01));

    for (let i = 0; i < 8; i++) pc.liberated[`z:${i}:1`] = 1;
    prog.refresh(p);
    expect(prog.mastery(p)).toBe(20);
    expect(p.stats!.mods['boon:mastery']).toEqual([{ stat: 'power', pct: 0.02 }, { stat: 'maxHp', pct: 0.02 }]);
  });

  it('grows with levels as they are earned', () => {
    const rig = setup();
    levelTo(rig, 30);
    expect(rig.prog.mastery(rig.p)).toBe(30);
    const base = classStatsAt(CLASSES[0]!, 30);
    expect(getStat(rig.p, 'power')).toBeCloseTo((base.power as number) * 1.03, 9);
    expect(getStat(rig.p, 'maxHp')).toBe(Math.round((base.maxHp as number) * 1.03));
  });
});

describe('world tiers', () => {
  it('stays within what is unlocked and the global maximum', () => {
    const { game, p, pc, prog } = setup();
    const seen: string[] = [];
    game.events.on('player:worldTier', (e) => seen.push(`${e.tier}/${e.maxTier}`));
    expect(prog.setWorldTier(p, 1)).toBe(false);
    expect(prog.setWorldTier(p, 0)).toBe(true);
    expect(prog.unlockWorldTier(p, 2)).toBe(true);
    expect(prog.unlockWorldTier(p, 1)).toBe(false);
    expect(prog.setWorldTier(p, 2)).toBe(true);
    expect(prog.setWorldTier(p, 3)).toBe(false);
    expect(prog.setWorldTier(p, -1)).toBe(false);
    expect(prog.setWorldTier(p, 1.5)).toBe(false);
    expect(pc.worldTier).toBe(2);
    expect(prog.effectiveZoneLevel(7, p)).toBe(7 + 2 * WORLD_TIER_LEVELS);
    expect(prog.effectiveZoneLevel(7)).toBe(7);
    expect(prog.effectiveZoneLevel(7, null)).toBe(7);

    expect(prog.unlockWorldTier(p, 99)).toBe(true);
    expect(pc.maxWorldTier).toBe(MAX_WORLD_TIER);
    expect(prog.setWorldTier(p, MAX_WORLD_TIER)).toBe(true);
    expect(prog.setWorldTier(p, MAX_WORLD_TIER + 1)).toBe(false);
    expect(seen).toEqual(['0/2', '2/2', `2/${MAX_WORLD_TIER}`, `${MAX_WORLD_TIER}/${MAX_WORLD_TIER}`]);
  });
});

describe('counters', () => {
  it('tracks play time, travel per movement mode and jumps', () => {
    const { game, p, pc } = setup();
    const system = game.getSystem('progression')!;
    const body = p.body!;
    const move = (dx: number, dy: number, dz: number): void => {
      p.prevPos.x = p.pos.x;
      p.prevPos.y = p.pos.y;
      p.prevPos.z = p.pos.z;
      p.pos.x += dx;
      p.pos.y += dy;
      p.pos.z += dz;
      system.update(0.5);
    };
    move(0, 0, 0);
    move(0.3, 0, 0.4);
    // Falling or jumping in place is not walking.
    move(0, -1, 0);
    body.mode = 'swim';
    move(0, 0.3, 0.4);
    body.mode = 'glide';
    move(0.6, 0, 0.8);
    // A teleport is not travel.
    move(40, 0, 0);
    body.mode = 'dead';
    move(0.5, 0, 0);

    expect(pc.counters[COUNTERS.playtime]).toBeCloseTo(3.5, 9);
    expect(pc.counters.distanceWalked).toBeCloseTo(0.5, 9);
    expect(pc.counters.distanceSwum).toBeCloseTo(0.5, 9);
    expect(pc.counters.distanceGlided).toBeCloseTo(1, 9);
    expect(pc.counters[COUNTERS.distance]).toBeCloseTo(2, 9);

    body.mode = 'walk';
    body.jumpsUsed = 1;
    move(0, 0, 0);
    body.jumpsUsed = 2;
    move(0, 0, 0);
    body.jumpsUsed = 0;
    move(0, 0, 0);
    body.jumpsUsed = 1;
    move(0, 0, 0);
    move(0, 0, 0);
    expect(pc.counters[COUNTERS.jumps]).toBe(3);
  });

  it('counts real movement: walking, jumping and landing in the running game', () => {
    const game = createArena(21);
    const p = game.spawnPlayer({ name: 'Runner', classKey: 'vanguard' }, { x: 0.5, y: FLOOR, z: 0.5 });
    const counters = p.player!.counters;
    game.run(30);
    const start = { ...p.pos };
    game.input.moveZ = 1;
    game.run(120);
    game.input.moveZ = 0;
    const walked = Math.hypot(p.pos.x - start.x, p.pos.z - start.z);
    expect(walked).toBeGreaterThan(5);
    expect(counters.distanceWalked).toBeCloseTo(walked, 1);
    expect(counters[COUNTERS.distance]).toBeCloseTo(walked, 1);
    expect(counters[COUNTERS.playtime]).toBeCloseTo(150 * TICK, 6);

    for (let i = 0; i < 2; i++) {
      game.run(30);
      game.input.pressed.jump = true;
      game.run(90);
    }
    expect(p.body!.onGround).toBe(true);
    expect(counters[COUNTERS.jumps]).toBe(2);
    expect(counters[COUNTERS.highestFall]).toBeGreaterThan(0.5);
    expect(counters[COUNTERS.highestFall]).toBeLessThan(4);
  });

  it('tracks deaths, falls, damage, crafting and building', () => {
    const { game, p, pc } = setup();
    const foe = spawnCreature(game, 3);
    const pet = spawnCreature(game, 1, 'normal', p.id, 'test_pet');
    const hit = (source: Entity | null, target: Entity, amount: number): void =>
      game.events.emit('combat:damage', { source, target, amount, crit: false, dtype: 'physical', killed: false, blocked: false, dot: false });

    hit(p, foe, 12.5);
    hit(pet, foe, 4);
    hit(foe, p, 7);
    hit(null, p, 3);
    hit(foe, pet, 100);
    expect(pc.counters[COUNTERS.damageDealt]).toBeCloseTo(16.5, 9);
    expect(pc.counters[COUNTERS.damageTaken]).toBeCloseTo(10, 9);

    game.events.emit('player:landed', { player: p, fallDistance: 6 });
    game.events.emit('player:landed', { player: p, fallDistance: 3 });
    p.vitals!.hp = 0;
    game.events.emit('player:landed', { player: p, fallDistance: 80 });
    game.events.emit('player:died', { player: p, killer: null });
    expect(pc.counters[COUNTERS.highestFall]).toBe(6);
    expect(pc.counters[COUNTERS.deaths]).toBe(1);

    const stack: ItemStack = { key: 'stick', count: 4 };
    game.events.emit('item:crafted', { entity: p, recipe: 'sticks', stack });
    game.events.emit('item:crafted', { entity: p, recipe: 'sticks', stack });
    expect(pc.counters[COUNTERS.itemsCrafted]).toBe(2);

    const change = (oldId: number, newId: number, by?: number): void => game.events.emit('world:blockChanged', { x: 1, y: 70, z: 1, oldId, newId, by });
    change(B.AIR, B.STONE, p.id);
    change(B.AIR, B.DIRT, p.id);
    change(B.STONE, B.AIR, p.id);
    change(B.AIR, B.STONE);
    change(B.STONE, B.AIR, foe.id);
    expect(pc.counters[COUNTERS.blocksPlaced]).toBe(2);
    expect(pc.counters[COUNTERS.blocksRemoved]).toBe(1);
  });
});

describe('starting kit', () => {
  const KIT_DEFS: ItemDef[] = [
    { key: 'worn_sword', name: 'Worn Sword', kind: 'weapon', icon: 'sword', color: 0x999999, stack: 1, value: 1, slot: 'mainhand', weaponType: 'sword' },
    { key: 'worn_shield', name: 'Worn Shield', kind: 'weapon', icon: 'shield', color: 0x999999, stack: 1, value: 1, slot: 'offhand', weaponType: 'shield' },
    { key: 'worn_bow', name: 'Worn Bow', kind: 'weapon', icon: 'bow', color: 0x999999, stack: 1, value: 1, slot: 'mainhand', weaponType: 'bow' },
    { key: 'worn_staff', name: 'Worn Staff', kind: 'weapon', icon: 'staff', color: 0x999999, stack: 1, value: 1, slot: 'mainhand', weaponType: 'staff' },
    { key: 'worn_dagger', name: 'Worn Dagger', kind: 'weapon', icon: 'dagger', color: 0x999999, stack: 1, value: 1, slot: 'mainhand', weaponType: 'dagger' },
    { key: 'minor_health_potion', name: 'Minor Health Potion', kind: 'consumable', icon: 'potion', color: 0xcc3333, stack: 20, value: 1, use: { type: 'heal', hp: 40 } },
    { key: 'travel_ration', name: 'Travel Ration', kind: 'food', icon: 'food', color: 0xaa8855, stack: 20, value: 1, use: { type: 'food', hp: 2, duration: 20 } },
    { key: 'torch', name: 'Torch', kind: 'block', icon: 'torch', color: 0xffaa33, stack: 64, value: 1 },
  ];

  /** A game whose items API is a minimal working stand-in: one stack per slot, equip by the definition's slot. */
  function gameWithItems(fits: boolean): { game: Game; equips: string[] } {
    const game = new Game({ seed: 3 });
    for (const def of KIT_DEFS) if (!items.has(def.key)) items.register(def);
    const equips: string[] = [];
    Object.assign(game.items, {
      createGear: (key: string, level: number): ItemStack => ({ key, count: 1, gear: { level, rarity: 'common', affixes: [], seed: 1, upgrade: 0 } }),
      give(e: Entity, stack: ItemStack): number {
        const free = fits ? e.inventory!.slots.indexOf(null) : -1;
        if (free < 0) return stack.count;
        e.inventory!.slots[free] = stack;
        return 0;
      },
      equip(e: Entity, index: number): boolean {
        const stack = e.inventory!.slots[index];
        const slot = stack ? (items.get(stack.key).slot as EquipSlot | undefined) : undefined;
        if (!stack || !slot) return false;
        e.inventory!.equipment[slot] = stack;
        e.inventory!.slots[index] = null;
        equips.push(stack.key);
        return true;
      },
    });
    return { game, equips };
  }

  it('gives, equips and binds the class kit exactly once', () => {
    const weapons: Record<string, string> = { vanguard: 'worn_sword', wayfarer: 'worn_bow', runeweaver: 'worn_staff', shade: 'worn_dagger' };
    for (const cls of CLASSES) {
      const { game, equips } = gameWithItems(true);
      const p = game.spawnPlayer({ name: 'Kit', classKey: cls.key }, AT);
      const inv = p.inventory!;
      expect(p.player!.flags.kitGiven).toBe(1);
      expect(inv.equipment.mainhand?.key).toBe(weapons[cls.key]);
      expect(inv.equipment.mainhand?.gear?.level).toBe(1);
      expect(inv.equipment.offhand?.key).toBe(cls.key === 'vanguard' ? 'worn_shield' : undefined);
      expect(equips).toEqual(cls.key === 'vanguard' ? ['worn_sword', 'worn_shield'] : [weapons[cls.key]]);

      const bag = inv.slots.filter((s): s is ItemStack => s !== null);
      expect(Object.fromEntries(bag.map((s) => [s.key, s.count]))).toEqual({ minor_health_potion: 3, travel_ration: 2, torch: 8 });
      expect(inv.slots[inv.quick[0]!]?.key).toBe('minor_health_potion');
      expect(inv.slots[inv.quick[1]!]?.key).toBe('travel_ration');
      expect(inv.quick.slice(2)).toEqual([null, null]);
      // The class definition is a template: giving the kit must not hand out its own stack objects.
      expect(bag.some((s) => cls.startingItems.includes(s))).toBe(false);

      // Spawning again (every load does) gives nothing more.
      game.events.emit('player:spawned', { player: p });
      expect(inv.slots.filter((s) => s !== null).length).toBe(3);
      expect(equips.length).toBe(cls.key === 'vanguard' ? 2 : 1);
    }
  });

  it('copes with an inventory that accepts nothing', () => {
    const { game, equips } = gameWithItems(false);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const p = game.spawnPlayer({ name: 'Kit', classKey: 'vanguard' }, AT);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
    expect(p.player!.flags.kitGiven).toBe(1);
    expect(equips).toEqual([]);
    expect(p.inventory!.equipment).toEqual({});
    expect(p.inventory!.quick).toEqual([null, null, null, null]);
  });

  it('runs against whichever items module is installed without errors', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const game = new Game({ seed: 4 });
    const p = game.spawnPlayer({ name: 'Kit', classKey: 'wayfarer' }, AT);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
    expect(p.player!.flags.kitGiven).toBe(1);
  });
});

describe('save and load', () => {
  it('restores the same character and the same final stats', () => {
    const rig = setup('runeweaver', 77);
    const { game, p, pc, prog } = rig;
    levelTo(rig, 6);
    prog.switchClass(p, 'vanguard');
    levelTo(rig, 22);
    unlockAll(rig, 'van_ironhide', 'van_ironhide', 'van_ironhide', 'van_shield_drill', 'van_bastion', 'van_cleave', 'van_whetted_edge',
      'van_bloodletter', 'van_heavy_hands', 'van_leap', 'van_red_harvest', 'van_earthsplitter');
    prog.setLoadout(p, 0, 'vanguard_leap');
    prog.grantBoon(p, 'ember_hearthglow');
    prog.grantBoon(p, 'ember_hearthglow');
    prog.grantBoon(p, 'beacon_wardenfall');
    prog.grantBoon(p, 'ember_cragfinger');
    prog.grantUnlock(p, 'glider', 2);
    prog.unlockWorldTier(p, 2);
    prog.setWorldTier(p, 1);
    prog.addXp(p, 333);
    kill(game, spawnCreature(game, 22), p);
    game.events.emit('player:discovered', { player: p, poi: poi('poi:ruin:1:1') });
    pc.liberated['z:1:1'] = 1;
    pc.flags.kitGiven = 1;
    game.getSystem('progression')!.update(TICK);
    p.vitals!.hp = 77;
    expect(prog.mastery(p)).toBe(29);

    const save = JSON.parse(JSON.stringify(game.save()));
    const again = new Game({ seed: 77 });
    again.load(save);
    const q = again.player!;
    expect(q).not.toBe(p);
    expect(q.player).toEqual(JSON.parse(JSON.stringify(pc)));
    expect(q.def).toBe('vanguard');
    expect(Object.keys(q.stats!.final).sort()).toEqual(Object.keys(p.stats!.final).sort());
    for (const k in p.stats!.final) expect(q.stats!.final[k], k).toBeCloseTo(p.stats!.final[k]!, 9);
    for (const k in p.stats!.base) expect(q.stats!.base[k], k).toBeCloseTo(p.stats!.base[k]!, 9);
    expect(Object.keys(q.stats!.mods).sort()).toEqual(Object.keys(p.stats!.mods).sort());
    expect(q.vitals!.hp).toBe(77);
    expect(q.body!.canGlide).toBe(true);
    expect(q.body!.canClimb).toBe(true);

    const loaded = again.progression;
    expect(loaded.mastery(q)).toBe(29);
    expect(loaded.perk(q, 'kill_heal')).toBeCloseTo(0.06, 9);
    expect(loaded.knownAbilities(q)).toEqual(prog.knownAbilities(p));
    expect(q.player!.loadout).toEqual(['vanguard_leap', 'vanguard_bastion', 'vanguard_cleave', 'vanguard_earthsplitter']);
    // The mirror and the class record are one object again after loading.
    expect(q.player!.classes.vanguard!.skills).toBe(q.player!.skills);
    expect(q.player!.classes.vanguard!.loadout).toBe(q.player!.loadout);
    expect(q.player!.classes.runeweaver).toMatchObject({ level: 6 });

    // Progress continues identically on both sides.
    prog.addXp(p, 5000);
    loaded.addXp(q, 5000);
    expect(q.player!.level).toBe(pc.level);
    expect(getStat(q, 'maxHp')).toBe(getStat(p, 'maxHp'));
    expect(getStat(q, 'power')).toBeCloseTo(getStat(p, 'power'), 9);
  });

  it('rebuilds a character from the mirror fields alone', () => {
    const { p, pc, prog } = setup();
    pc.level = 30;
    pc.skillPoints = 0;
    pc.skills = { van_ironhide: 9, gone_node: 2 };
    pc.loadout = ['vanguard_bash', 'vanguard_bash', 'shade_rend'];
    p.stats!.base.backstab = 0.35;
    prog.refresh(p);
    expect(pc.skills).toEqual({ van_ironhide: 5 });
    expect(pc.skillPoints).toBe(totalSkillPointsAt(30) - 5);
    expect(pc.loadout).toEqual(['vanguard_bash', null, null, null]);
    expect(pc.classes.vanguard).toMatchObject({ level: 30, skillPoints: totalSkillPointsAt(30) - 5 });
    expect(getStat(p, 'backstab')).toBe(0);
    expect(getStat(p, 'power')).toBeCloseTo((8 + 1.75 * 29) * 1.03, 9);
  });
});
