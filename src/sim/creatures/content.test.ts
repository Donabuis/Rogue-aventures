import { describe, expect, it } from 'vitest';
import { BIOMES } from '../world/biomes';
import { AI_ARCHETYPES } from './ai';
import { CREATURE_ABILITIES } from './content/abilities';
import { CREATURES, CREATURE_MODEL_SIZE, creatureBodySize } from './content/creatures';
import type { CreatureFamily } from './types';

/** Creature model keys of the render catalogue (src/client/render/entities/catalog.ts), with their colour slots. */
const MODEL_SLOTS: Record<string, string[]> = {
  hound: ['body', 'belly', 'accent', 'eyes'], fox: ['body', 'belly', 'accent', 'legs', 'eyes'],
  boar: ['body', 'belly', 'accent', 'tusk', 'eyes'], stag: ['body', 'belly', 'accent', 'antler', 'eyes'],
  bear: ['body', 'belly', 'accent', 'eyes'], hare: ['body', 'belly', 'accent', 'eyes'],
  ram: ['body', 'belly', 'wool', 'horn', 'accent', 'eyes'], lizard: ['body', 'belly', 'accent', 'eyes'],
  toad: ['body', 'belly', 'accent', 'eyes'], tortoise: ['body', 'belly', 'shell', 'accent', 'eyes'],
  crystalback: ['body', 'belly', 'accent', 'crystal', 'eyes'], golem: ['body', 'belly', 'accent', 'core', 'eyes'],
  yeti: ['body', 'belly', 'accent', 'horn', 'eyes'], bonewalker: ['body', 'belly', 'accent', 'fist', 'eyes'],
  imp: ['body', 'belly', 'accent', 'horn', 'wing', 'eyes'], treant: ['body', 'belly', 'accent', 'leaf', 'eyes'],
  hawk: ['body', 'belly', 'wing', 'accent', 'beak', 'eyes'], vulture: ['body', 'belly', 'wing', 'accent', 'head', 'beak', 'eyes'],
  owl: ['body', 'belly', 'wing', 'accent', 'beak', 'eyes'], bat: ['body', 'belly', 'wing', 'accent', 'beak', 'eyes'],
  slime: ['body', 'belly', 'accent', 'core', 'eyes'], beetle: ['body', 'belly', 'accent', 'legs', 'horn', 'eyes'],
  spider: ['body', 'belly', 'accent', 'legs', 'eyes'], scorpion: ['body', 'belly', 'accent', 'legs', 'sting', 'eyes'],
  mantis: ['body', 'belly', 'accent', 'legs', 'eyes'], crab: ['body', 'belly', 'accent', 'legs', 'eyes'],
  serpent: ['body', 'belly', 'accent', 'tongue', 'eyes'], fish: ['body', 'belly', 'accent', 'eyes'],
  eel: ['body', 'belly', 'accent', 'eyes'], razorfin: ['body', 'belly', 'accent', 'eyes'],
  wisp: ['body', 'core', 'accent', 'eyes'], emberling: ['body', 'core', 'accent', 'eyes'],
  frostling: ['body', 'core', 'accent', 'eyes'], stormmote: ['body', 'core', 'accent', 'eyes'],
  shroomling: ['body', 'belly', 'cap', 'accent', 'eyes'], vinecreeper: ['body', 'belly', 'accent', 'bloom', 'thorn', 'eyes'],
  snapbloom: ['body', 'belly', 'accent', 'mouth', 'thorn', 'eyes'], thornbulb: ['body', 'belly', 'accent', 'thorn', 'eyes'],
  drake: ['body', 'belly', 'accent', 'wing', 'eyes'], wyrmling: ['body', 'belly', 'accent', 'wing', 'eyes'],
};

const FAMILIES: CreatureFamily[] = ['beast', 'bird', 'insect', 'reptile', 'aquatic', 'plant', 'undead', 'elemental', 'construct', 'humanoid', 'spirit', 'aberration', 'drake'];
const TAME_FOODS = ['berries', 'raw_meat', 'raw_fish', 'honeycomb', 'sweetroot', 'grain', 'seed_mix', 'glowcap', 'bone', 'sunleaf', 'firebloom', 'frostcap', 'moonpetal', 'spore_bloom'];
const STATUS_KEYS = ['bleed', 'burn', 'poison', 'chill', 'frozen', 'shock', 'stun', 'root', 'slow', 'weakened', 'marked', 'fortified', 'haste', 'regen', 'stealth', 'wellfed', 'enraged', 'shielded'];
const ANIMS = ['bite', 'slam', 'roar', 'slash1', 'thrust', 'spin', 'shoot', 'cast'];
const PROJECTILES = ['proj:arrow', 'proj:bolt', 'proj:fire', 'proj:frost', 'proj:shock', 'proj:nature', 'proj:shadow', 'proj:radiant', 'proj:orb'];
const ICONS = ('sword greatsword axe mace dagger spear bow crossbow staff wand shield tome fists head chest legs feet ring amulet potion food scroll herb ore ingot '
  + 'wood stone gem cloth leather bone essence pickaxe hatchet shovel sickle torch hammer slash thrust spin guard arrow trap fire frost shock nature shadow radiant '
  + 'heal speed poison bleed stun stealth roar leap blink heart star skull coin map bag book gear paw key home flag lock check cross compass quest sun moon alert '
  + 'info dice cube drop treasure tent tower cave pillar portal waystone crown feather').split(' ');

const biomeKeys = BIOMES.map((b) => b.key);
const abilityByKey = new Map(CREATURE_ABILITIES.map((a) => [a.key, a]));
const creatureByKey = new Map(CREATURES.map((c) => [c.key, c]));

describe('creature abilities', () => {
  it('defines at least 28 uniquely keyed creature abilities', () => {
    expect(CREATURE_ABILITIES.length).toBeGreaterThanOrEqual(28);
    expect(abilityByKey.size).toBe(CREATURE_ABILITIES.length);
    for (const a of CREATURE_ABILITIES) {
      expect(a.key.startsWith('c_'), a.key).toBe(true);
      expect(a.kind, a.key).toBe('creature');
      expect(ANIMS, `${a.key} anim`).toContain(a.anim);
      expect(ICONS, `${a.key} icon`).toContain(a.icon);
      expect(a.name.length && a.description.length, a.key).toBeGreaterThan(0);
      expect(a.effects.length, a.key).toBeGreaterThan(0);
      expect(a.cooldown, a.key).toBeGreaterThan(0);
      expect(a.range, a.key).toBeGreaterThan(0);
    }
  });

  it('keeps windups readable: light attacks 0.35 to 0.6 s, heavy attacks 0.8 s or more', () => {
    for (const a of CREATURE_ABILITIES) {
      if (a.tags?.includes('heavy')) expect(a.windup, a.key).toBeGreaterThanOrEqual(0.8);
      else expect(a.windup, a.key).toBeGreaterThanOrEqual(0.35);
      if (a.tags?.includes('melee') && !a.tags.includes('heavy')) expect(a.windup, a.key).toBeLessThanOrEqual(0.6);
      expect(a.windup, a.key).toBeLessThanOrEqual(1.2);
    }
  });

  it('only references statuses, projectile visuals and creatures that exist', () => {
    for (const a of CREATURE_ABILITIES) {
      for (const fx of a.effects) {
        const statuses = 'statuses' in fx && fx.statuses ? fx.statuses.map((s) => s.key) : [];
        if (fx.type === 'status') statuses.push(fx.status);
        for (const s of statuses) expect(STATUS_KEYS, `${a.key} status`).toContain(s);
        if (fx.type === 'projectile') expect(PROJECTILES, `${a.key} visual`).toContain(fx.visual);
        if (fx.type === 'summon') expect(creatureByKey.has(fx.creature), `${a.key} summons ${fx.creature}`).toBe(true);
      }
    }
  });

  it('covers the required kinds of attack', () => {
    const has = (pred: (a: (typeof CREATURE_ABILITIES)[number]) => boolean): boolean => CREATURE_ABILITIES.some(pred);
    expect(has((a) => a.effects.some((e) => e.type === 'dash' && e.damage !== undefined))).toBe(true);
    expect(has((a) => a.effects.some((e) => e.type === 'leap'))).toBe(true);
    expect(has((a) => a.effects.some((e) => e.type === 'projectile' && (e.count ?? 1) > 1))).toBe(true);
    expect(has((a) => a.effects.some((e) => e.type === 'aoe' && e.at === 'target'))).toBe(true);
    expect(has((a) => a.effects.some((e) => e.type === 'summon'))).toBe(true);
    expect(has((a) => a.effects.some((e) => e.type === 'status' && e.target === 'self' && e.status === 'enraged'))).toBe(true);
    for (const status of ['poison', 'burn', 'chill', 'shock']) {
      expect(has((a) => a.effects.some((e) => 'statuses' in e && e.statuses?.some((s) => s.key === status))), status).toBe(true);
    }
  });
});

describe('creature roster', () => {
  it('has at least 44 valid, uniquely keyed creatures', () => {
    expect(CREATURES.length).toBeGreaterThanOrEqual(44);
    expect(creatureByKey.size).toBe(CREATURES.length);
    expect(new Set(CREATURES.map((c) => c.name)).size).toBe(CREATURES.length);
    for (const c of CREATURES) {
      expect(c.description?.length ?? 0, c.key).toBeGreaterThan(10);
      expect(FAMILIES, c.key).toContain(c.family);
      expect(c.loot, c.key).toBe(`creature:${c.family}`);
      expect(AI_ARCHETYPES as readonly string[], `${c.key} behaviour`).toContain(c.behavior);
      expect(c.abilities.length, c.key).toBeGreaterThan(0);
      for (const a of c.abilities) expect(abilityByKey.has(a), `${c.key} ability ${a}`).toBe(true);
      expect(Object.keys(c.biomes).length, c.key).toBeGreaterThan(0);
      for (const [biome, weight] of Object.entries(c.biomes)) {
        expect(biomeKeys, `${c.key} biome`).toContain(biome);
        expect(weight, `${c.key} ${biome}`).toBeGreaterThan(0);
      }
      expect(c.group[0], c.key).toBeGreaterThanOrEqual(1);
      expect(c.group[1], c.key).toBeGreaterThanOrEqual(c.group[0]);
      expect(c.stats.maxHp, c.key).toBeGreaterThan(0);
      expect(c.stats.power, c.key).toBeGreaterThan(0);
      expect(c.speed, c.key).toBeGreaterThan(0);
      expect(c.leashRange, c.key).toBeGreaterThan(c.aggroRange);
    }
  });

  it('uses catalogue models, valid colour slots and bodies that match the model at its scale', () => {
    expect(Object.keys(CREATURE_MODEL_SIZE).sort()).toEqual(Object.keys(MODEL_SLOTS).sort());
    for (const c of CREATURES) {
      const slots = MODEL_SLOTS[c.model];
      expect(slots, `${c.key} model ${c.model}`).toBeDefined();
      for (const slot of Object.keys(c.colors ?? {})) expect(slots, `${c.key} colour slot`).toContain(slot);
      const [w, h, l] = CREATURE_MODEL_SIZE[c.model] as readonly [number, number, number];
      expect(c.body).toEqual(creatureBodySize(c.model, c.scale));
      expect(c.body.height, c.key).toBeLessThanOrEqual(Math.max(0.4, h * c.scale) + 0.01);
      expect(c.body.height, c.key).toBeGreaterThanOrEqual(Math.min(0.4, h * c.scale) - 0.01);
      expect(c.body.radius * 2, c.key).toBeLessThanOrEqual(Math.max(w, l) * c.scale + 0.01);
      expect(c.body.radius * 2, c.key).toBeGreaterThanOrEqual(Math.min(w, l, 2.6 / c.scale) * c.scale * 0.5);
    }
  });

  it('gives relatives that share a model a different look', () => {
    const looks = new Set<string>();
    for (const c of CREATURES) {
      const look = `${c.model}|${c.scale}|${JSON.stringify(c.colors ?? {})}`;
      expect(looks.has(look), `${c.key} looks like another creature`).toBe(false);
      looks.add(look);
    }
  });

  it('follows the balance spine: a standard enemy has about 55 health and 10 power', () => {
    const fighters = CREATURES.filter((c) => c.temperament === 'aggressive' && !c.rank);
    const avg = (f: (c: (typeof CREATURES)[number]) => number): number => fighters.reduce((s, c) => s + f(c), 0) / fighters.length;
    expect(avg((c) => c.stats.maxHp ?? 0)).toBeGreaterThan(40);
    expect(avg((c) => c.stats.maxHp ?? 0)).toBeLessThan(75);
    expect(avg((c) => c.stats.power ?? 0)).toBeGreaterThan(8.5);
    expect(avg((c) => c.stats.power ?? 0)).toBeLessThan(13);
    // Swarms are individually weak; brutes are slow.
    for (const c of CREATURES.filter((d) => d.behavior === 'swarm')) {
      expect(c.stats.maxHp, c.key).toBeLessThan(50);
      expect(c.group[1], c.key).toBeGreaterThanOrEqual(3);
    }
    for (const c of fighters.filter((d) => (d.stats.maxHp ?? 0) >= 110)) expect(c.speed, c.key).toBeLessThan(6);
  });

  it('gives every biome at least five natives, a mix of temperaments, and both day and night life', () => {
    for (const biome of biomeKeys) {
      const natives = CREATURES.filter((c) => (c.biomes[biome] ?? 0) > 0);
      const open = natives.filter((c) => c.habitat !== 'cave');
      expect(open.length, biome).toBeGreaterThanOrEqual(5);
      expect(open.some((c) => c.temperament === 'aggressive'), `${biome} hostile`).toBe(true);
      expect(open.some((c) => c.temperament !== 'aggressive'), `${biome} peaceful`).toBe(true);
      const byDay = open.filter((c) => c.time !== 'night' && !c.rank);
      const byNight = open.filter((c) => c.time !== 'day' && !c.rank);
      expect(byDay.length, `${biome} by day`).toBeGreaterThanOrEqual(3);
      expect(byNight.length, `${biome} by night`).toBeGreaterThanOrEqual(3);
      // Nothing may be locked out of its only biomes by level: something spawns at the biome's first level.
      expect(open.some((c) => (c.minLevel ?? 1) <= 1 + (BIOMES.find((b) => b.key === biome)?.levelBonus ?? 0)), `${biome} entry level`).toBe(true);
    }
  });

  it('includes cave dwellers, water creatures, night-only spawns and all three temperament groups', () => {
    expect(CREATURES.filter((c) => c.habitat === 'cave').length).toBeGreaterThanOrEqual(4);
    expect(CREATURES.filter((c) => c.habitat === 'water').length).toBeGreaterThanOrEqual(4);
    expect(CREATURES.filter((c) => c.time === 'night').length).toBeGreaterThanOrEqual(5);
    expect(CREATURES.filter((c) => c.temperament === 'passive' || c.temperament === 'skittish').length).toBeGreaterThanOrEqual(8);
    expect(CREATURES.filter((c) => c.temperament === 'neutral').length).toBeGreaterThanOrEqual(8);
    expect(CREATURES.filter((c) => c.temperament === 'aggressive').length).toBeGreaterThanOrEqual(20);
    for (const c of CREATURES) {
      if (c.habitat === 'water') expect(c.locomotion, c.key).toBe('swimming');
      if (c.locomotion === 'swimming') expect(c.habitat, c.key).toBe('water');
    }
    for (const archetype of AI_ARCHETYPES) expect(CREATURES.some((c) => c.behavior === archetype), archetype).toBe(true);
  });

  it('defines at least eight champions with signature ability sets, covering most biomes', () => {
    const champions = CREATURES.filter((c) => c.rank === 'champion');
    expect(champions.length).toBeGreaterThanOrEqual(8);
    const covered = new Set(champions.flatMap((c) => Object.keys(c.biomes)));
    expect(covered.size).toBeGreaterThanOrEqual(10);
    const sets = new Set<string>();
    for (const c of champions) {
      expect(c.abilities.length, c.key).toBeGreaterThanOrEqual(4);
      expect(c.abilities.some((a) => abilityByKey.get(a)?.tags?.includes('heavy')), `${c.key} heavy attack`).toBe(true);
      expect(Math.max(...Object.values(c.biomes)), `${c.key} rarity`).toBeLessThan(1);
      sets.add([...c.abilities].sort().join());
    }
    expect(sets.size).toBe(champions.length);
    expect(CREATURES.some((c) => c.rank && c.rank !== 'champion')).toBe(false);
  });

  it('makes about a third of the roster tameable, with valid foods and mounts only among the large', () => {
    const tameable = CREATURES.filter((c) => c.tame);
    expect(tameable.length / CREATURES.length).toBeGreaterThan(0.28);
    expect(tameable.length / CREATURES.length).toBeLessThan(0.5);
    for (const c of tameable) {
      const tame = c.tame as NonNullable<typeof c.tame>;
      expect(TAME_FOODS, `${c.key} food`).toContain(tame.food);
      expect(tame.difficulty, c.key).toBeGreaterThanOrEqual(1);
      expect(tame.role, c.key).toBeDefined();
      expect(c.rank, c.key).toBeUndefined();
      if (tame.mountable) {
        const [, h, l] = CREATURE_MODEL_SIZE[c.model] as readonly [number, number, number];
        expect(Math.max(h, l) * c.scale, `${c.key} is too small to ride`).toBeGreaterThanOrEqual(2);
        expect(c.locomotion, c.key).toBe('ground');
      }
    }
    expect(tameable.filter((c) => c.tame?.mountable).length).toBeGreaterThanOrEqual(5);
  });

  it('puts harder kinds in higher lands', () => {
    expect(CREATURES.filter((c) => (c.minLevel ?? 1) >= 4).length).toBeGreaterThanOrEqual(8);
    for (const c of CREATURES) {
      const easiest = Math.min(...Object.keys(c.biomes).map((b) => BIOMES.find((d) => d.key === b)?.levelBonus ?? 0));
      // A creature tougher than a standard enemy by half again does not live in the gentlest lands without a level floor.
      if ((c.stats.maxHp ?? 0) >= 85 && c.temperament === 'aggressive' && easiest <= 1 && !c.rank) expect(c.minLevel ?? 1, c.key).toBeGreaterThanOrEqual(3);
    }
  });
});
