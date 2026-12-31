import { describe, expect, it } from 'vitest';
import { abilities, creatures, lootTables, statuses } from '../../content';
import { loadContent } from '../../content/load';
import { BIOMES } from '../world/biomes';
import { creatureBodySize } from '../creatures/content/creatures';
import type { AbilityDef } from '../combat/types';
import { REBUKE } from './abilities';
import { WARDEN_ABILITIES, WARDEN_CREATURES } from './content';
import { WARDENS, wardenForBiome } from './roster';

loadContent();

/** Models used here with their colour slots, copied from the render catalogue. */
const MODELS: Record<string, string[]> = {
  ram: ['body', 'belly', 'wool', 'horn', 'accent', 'eyes'], treant: ['body', 'belly', 'accent', 'leaf', 'eyes'], stag: ['body', 'belly', 'accent', 'antler', 'eyes'],
  yeti: ['body', 'belly', 'accent', 'horn', 'eyes'], golem: ['body', 'belly', 'accent', 'core', 'eyes'], beetle: ['body', 'belly', 'accent', 'legs', 'horn', 'eyes'],
  hound: ['body', 'belly', 'accent', 'eyes'], vinecreeper: ['body', 'belly', 'accent', 'bloom', 'thorn', 'eyes'], tortoise: ['body', 'belly', 'shell', 'accent', 'eyes'],
  drake: ['body', 'belly', 'accent', 'wing', 'eyes'], shroomling: ['body', 'belly', 'cap', 'accent', 'eyes'], crystalback: ['body', 'belly', 'accent', 'crystal', 'eyes'],
};
const PROJECTILES = ['proj:arrow', 'proj:bolt', 'proj:fire', 'proj:frost', 'proj:shock', 'proj:nature', 'proj:shadow', 'proj:radiant', 'proj:orb'];
const ICONS = ('sword greatsword axe mace dagger spear bow crossbow staff wand shield tome fists scroll herb ore wood stone gem essence slash thrust spin guard arrow trap fire frost '
  + 'shock nature shadow radiant heal speed poison bleed stun stealth roar leap blink heart star skull moon sun drop crown').split(' ');

/** Seconds between the first warning and the hit. */
const readTime = (a: AbilityDef): number => a.windup + Math.max(0, ...a.effects.map((e) => ('delay' in e ? e.delay ?? 0 : 0)));

describe('Warden roster', () => {
  it('has one Warden for every biome with lairs and none for the ocean', () => {
    for (const b of BIOMES) {
      if (b.key === 'ocean') expect(wardenForBiome(b.key)).toBeUndefined();
      else expect(wardenForBiome(b.key), b.key).toBeDefined();
    }
    expect(WARDENS.length).toBe(BIOMES.length - 1);
    for (const field of ['key', 'name', 'title', 'description'] as const) expect(new Set(WARDENS.map((w) => w[field])).size, field).toBe(WARDENS.length);
    expect(new Set(WARDENS.map((w) => w.creature.model)).size).toBe(WARDENS.length);
  });

  it('defines valid, large, boss-ranked creatures with sane stats', () => {
    for (const c of WARDEN_CREATURES) {
      expect(creatures.find(c.key), c.key).toBe(c);
      expect(c.rank, c.key).toBe('boss');
      expect(Object.keys(c.biomes), `${c.key} must never spawn as wildlife`).toEqual([]);
      const slots = MODELS[c.model];
      expect(slots, `${c.key} model`).toBeDefined();
      for (const slot of Object.keys(c.colors ?? {})) expect(slots, `${c.key} colour`).toContain(slot);
      expect(c.body).toEqual(creatureBodySize(c.model, c.scale));
      expect(c.body.height, `${c.key} is too small`).toBeGreaterThan(1.9);
      expect(lootTables.has(c.loot), c.key).toBe(true);
      expect(c.stats.maxHp, c.key).toBeGreaterThanOrEqual(65);
      expect(c.stats.maxHp, c.key).toBeLessThanOrEqual(90);
      expect(c.stats.power, c.key).toBeGreaterThanOrEqual(9);
      expect(c.stats.power, c.key).toBeLessThanOrEqual(12);
      for (const a of c.abilities) expect(abilities.has(a), `${c.key} ability ${a}`).toBe(true);
    }
  });

  it('gives each a kit of five or six attacks: a quick one, something at range, a way to close in, and new ones later', () => {
    for (const w of WARDENS) {
      expect(w.creature.abilities.length, w.key).toBeGreaterThanOrEqual(5);
      expect(w.creature.abilities.length, w.key).toBeLessThanOrEqual(6);
      const defs = w.kit.map((k) => abilities.get(k.ability));
      expect(defs[0]?.tags, `${w.key} opens with a quick attack`).not.toContain('heavy');
      expect(defs.filter((d) => d.tags?.includes('heavy')).length, w.key).toBeGreaterThanOrEqual(3);
      expect(defs.some((d) => d.effects.some((e) => e.type === 'dash' || e.type === 'leap' || e.type === 'blink')), `${w.key} gap closer`).toBe(true);
      expect(Math.max(...w.kit.filter((k) => k.phase === 1).map((k) => k.max)), `${w.key} reach`).toBeGreaterThanOrEqual(16);
      expect(w.kit.some((k) => k.phase > 1), `${w.key} later phases`).toBe(true);
      expect(w.kit.some((k) => k.phase === 1 && k.min === 0), w.key).toBe(true);
      for (const k of w.kit) if (k.guard) expect(abilities.has(k.guard.release), k.ability).toBe(true);
      expect(ICONS, w.key).toContain(w.icon);
    }
  });
});

describe('Warden abilities', () => {
  it('are keyed "w_", used by exactly one Warden, and reference only what exists', () => {
    const used = WARDENS.flatMap((w) => w.creature.abilities);
    expect(new Set(used).size).toBe(used.length);
    expect([...used, REBUKE].sort()).toEqual(WARDEN_ABILITIES.map((a) => a.key).sort());
    for (const a of WARDEN_ABILITIES) {
      expect(a.key.startsWith('w_'), a.key).toBe(true);
      expect(ICONS, `${a.key} icon`).toContain(a.icon);
      for (const e of a.effects) {
        const list = 'statuses' in e && e.statuses ? e.statuses.map((s) => s.key) : [];
        if (e.type === 'leap' && e.landing?.statuses) list.push(...e.landing.statuses.map((s) => s.key));
        if (e.type === 'status') list.push(e.status);
        for (const s of list) expect(statuses.has(s), `${a.key} status ${s}`).toBe(true);
        if (e.type === 'projectile') expect(PROJECTILES, a.key).toContain(e.visual);
        if (e.type === 'summon') expect(creatures.has(e.creature), `${a.key} calls ${e.creature}`).toBe(true);
      }
    }
  });

  it('announces heavy attacks for 0.9 to 1.6 seconds and quick ones for at least half a second', () => {
    for (const a of WARDEN_ABILITIES) {
      if (a.tags?.includes('heavy')) {
        expect(readTime(a), a.key).toBeGreaterThanOrEqual(0.9);
        expect(readTime(a), a.key).toBeLessThanOrEqual(1.6);
      } else expect(readTime(a), a.key).toBeGreaterThanOrEqual(0.5);
    }
  });
});
