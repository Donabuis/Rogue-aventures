import { beforeAll, describe, expect, it } from 'vitest';
import { items } from '../../../content';
import { loadContent } from '../../../content/load';
import type { Entity } from '../../../core/entity';
import { RARITIES, type EquipSlot, type ItemStack, type Rarity } from '../../../sim/items/types';
import {
  ARMOR_FAMILIES, ARMOR_SLOTS, GEAR_TIER_KEYS, GLOW_TIER, NO_GEAR, WEAPON_TYPES, equipmentStamp, gearPalette, heldLook, heldSignature, wornLook, wornPiece, wornSignature,
} from './equipment';
import { HUMANOID_OUTFITS, humanoidModel } from './models-humanoid';
import { forgedItemModel, itemHold } from './models-items';
import { resolveEntityModel, resolveItemModel, resolveStackModel } from './resolve';
import { type ModelDef, buildModelGeometry, paletteKey } from './voxel';

beforeAll(loadContent);

const stack = (key: string, rarity: Rarity = 'common'): ItemStack => ({ key, count: 1, gear: { level: 5, rarity, affixes: [], seed: 1, upgrade: 0 } });
type Equipment = Partial<Record<EquipSlot, ItemStack | null>>;
const set = (tier: string, family: string, rarity: Rarity = 'common'): Equipment =>
  Object.fromEntries(ARMOR_SLOTS.map((slot) => [slot, stack(`${tier}_${family}_${slot}`, rarity)])) as Equipment;

const character = (equipment: Equipment, held: Partial<{ heldMain: string; heldOff: string }> = {}): Entity => ({
  id: 7, kind: 'player', def: 'vanguard', name: 'Test', pos: { x: 0, y: 0, z: 0 }, prevPos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
  yaw: 0, prevYaw: 0, pitch: 0, age: 0, removed: false, persistent: false,
  visual: { model: 'player', scale: 1, locomotion: 'idle', action: null, flash: 0, hidden: false, opacity: 1, heldMain: null, heldOff: null, attachment: null, ...held },
  player: { classKey: 'vanguard', appearance: { skin: 0xe8b88a, hair: 0x4a3222, hairStyle: 1, primary: 0x8a8f98, secondary: 0x3a4a6a, build: 0 } } as Entity['player'],
  inventory: { slots: [], equipment, gold: 0, quick: [] },
});

const validGeometry = (def: ModelDef): void => {
  const g = buildModelGeometry(def, def.slots);
  expect(g.faces, def.key).toBeGreaterThan(10);
  let bad = 0;
  for (const list of [g.positions, g.colors, g.glow, g.cells]) for (const v of list) if (!Number.isFinite(v)) bad++;
  expect(bad, def.key).toBe(0);
};
const glows = (def: ModelDef, slot = /Spark$/): boolean => def.parts.some((p) => p.boxes.some((b) => slot.test(b.slot) && b.glow > 0));

describe('worn equipment', () => {
  it('maps every armour family, tier and slot to its own look', () => {
    const seen = new Set<string>();
    for (const family of ARMOR_FAMILIES) {
      GEAR_TIER_KEYS.forEach((tier, t) => {
        for (const slot of ARMOR_SLOTS) {
          const piece = wornPiece(stack(`${tier}_${family}_${slot}`));
          expect(piece).toEqual({ family, tier: t, rarity: 0, tint: -1 });
        }
        const def = resolveEntityModel(character(set(tier, family))).def;
        validGeometry(def);
        expect(seen.has(def.key)).toBe(false);
        seen.add(def.key);
        expect(glows(def), `${tier} ${family} glows`).toBe(t >= GLOW_TIER);
        const p = gearPalette(family, t);
        for (const slot of ARMOR_SLOTS) expect(def.slots[`${slot}Main`]).toBe(p.main);
      });
    }
    expect(seen.size).toBe(21);
  });

  it('dresses only the slots that are filled and keeps the class outfit elsewhere', () => {
    const bare = resolveEntityModel(character({})).def;
    expect(bare.key).toBe('humanoid/vanguard/1/0');
    const helm = resolveEntityModel(character({ head: stack('iron_plate_head') })).def;
    const uses = (def: ModelDef, prefix: string): boolean => def.parts.some((p) => p.boxes.some((b) => b.slot.startsWith(prefix)));
    expect(uses(helm, 'head')).toBe(true);
    for (const slot of ['chest', 'legs', 'feet']) expect(uses(helm, slot)).toBe(false);
    expect(uses(helm, 'metal')).toBe(true);
    // Every outfit takes every family.
    for (const outfit of HUMANOID_OUTFITS) for (const family of ARMOR_FAMILIES) validGeometry(humanoidModel({ outfit, hairStyle: 2, build: 1, worn: wornLook(set('sunstone', family)) }));
  });

  it('changes the geometry signature when, and only when, the look changes', () => {
    const base = set('silver', 'plate');
    const key = (e: Equipment, held = {}): string => {
      const r = resolveEntityModel(character(e, held));
      return paletteKey(r.def, r.colors);
    };
    const k = key(base);
    // Same look: other levels, seeds and upgrades, commoner rarities, and what is held.
    const twin: Equipment = Object.fromEntries(ARMOR_SLOTS.map((s) => [s, { key: `silver_plate_${s}`, count: 1, gear: { level: 40, rarity: 'uncommon', affixes: [], seed: 99, upgrade: 3 } }]));
    expect(key(twin)).toBe(k);
    expect(resolveEntityModel(character(twin)).def).toBe(resolveEntityModel(character(base)).def);
    expect(key({ ...base, mainhand: stack('iron_sword') }, { heldMain: 'iron_sword' })).toBe(k);
    // Different looks.
    const others = [
      key({ ...base, head: null }), key({ ...base, head: stack('iron_plate_head') }), key({ ...base, head: stack('silver_leather_head') }),
      key({ ...base, chest: stack('silver_plate_chest', 'rare') }), key({ ...base, chest: stack('silver_plate_chest', 'epic') }), key({ ...base, ring: stack('iron_ring') }),
      key({ ...base, amulet: stack('iron_amulet') }), key({ ...base, chest: stack('unique_heart_of_the_mountain', 'legendary') }), key({}),
    ];
    expect(new Set([k, ...others]).size).toBe(others.length + 1);
    expect(wornLook({})).toBe(NO_GEAR);
    expect(wornLook({ mainhand: stack('iron_sword') })).toBe(NO_GEAR);
    expect(wornSignature(NO_GEAR)).toBe('');
  });

  it('stamps equipment records so that any visible change is noticed', () => {
    const e = set('iron', 'cloth');
    const before = equipmentStamp(e);
    expect(equipmentStamp({ ...e })).toBe(before);
    e.mainhand = stack('iron_sword');
    const armed = equipmentStamp(e);
    expect(armed).not.toBe(before);
    e.mainhand = stack('iron_sword', 'epic');
    expect(equipmentStamp(e)).not.toBe(armed);
    expect(equipmentStamp(undefined)).toBe(0);
  });
});

describe('held gear', () => {
  it('has a distinct model for every weapon type and tier', () => {
    const shapes = new Set<string>();
    for (const type of WEAPON_TYPES) {
      GEAR_TIER_KEYS.forEach((tier, t) => {
        const key = `${tier}_${type}`;
        const def = resolveItemModel(key).def;
        expect(def.key).toBe(`item:${type}/${t}`);
        expect(itemHold(def.key)).toBe(itemHold(`item:${type}`));
        validGeometry(def);
        expect(resolveItemModel(key).def).toBe(def);
        if (t >= GLOW_TIER) expect(glows(def, /^spark$/), `${key} glows`).toBe(true);
        shapes.add(JSON.stringify([def.parts, def.slots]));
      });
    }
    expect(shapes.size).toBe(WEAPON_TYPES.length * GEAR_TIER_KEYS.length);
  });

  it('marks rare and unique items', () => {
    const plain = resolveStackModel(stack('iron_sword')).def;
    expect(resolveStackModel(stack('iron_sword', 'uncommon')).def).toBe(plain);
    const keys = new Set<string>();
    for (const rarity of RARITIES.slice(2)) {
      const def = resolveStackModel(stack('iron_sword', rarity)).def;
      keys.add(def.key);
      expect(def.parts[0]?.boxes.some((b) => b.slot === 'rare' && b.glow > 0)).toBe(true);
    }
    expect(keys.size).toBe(4);
    for (const def of items.all()) {
      if (!def.key.startsWith('unique_') || !def.weaponType) continue;
      const held = heldLook(def.key);
      expect(held?.tint, def.key).toBe(def.color);
      const model = forgedItemModel(held!)!;
      validGeometry(model);
      expect(model.slots.main).toBe(def.color);
      expect(heldSignature(held!)).toContain('u');
    }
  });

  it('draws tools by tier and loose armour in the shape of its slot', () => {
    expect(resolveItemModel('sunstone_pickaxe').def.key).toBe('item:pickaxe/5');
    expect(resolveItemModel('flint_hatchet').def.key).toBe('item:hatchet/0');
    const keys = new Set(ARMOR_SLOTS.map((slot) => {
      const def = resolveItemModel(`copper_leather_${slot}`).def;
      validGeometry(def);
      return def.key;
    }));
    expect(keys.size).toBe(4);
    expect(resolveItemModel('silver_ring').def.key).toBe('item:ring');
    expect(resolveItemModel('silver_amulet').def.key).toBe('item:amulet');
    for (const def of items.all()) validGeometry(resolveItemModel(def.key).def);
  });
});
