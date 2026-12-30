/**
 * Static models: held weapons and tools, item drops, projectiles, attachments and fallbacks.
 * Held items are authored with the grip at the origin and the business end towards +Y; their -Z
 * side is the one that faces forward when the arm points at a target.
 */
import { ModelBuilder, type ModelDef } from './voxel';

const ITEM_VOXEL = 0.09;
const STEEL = 0xc8ced6;
const WOOD = 0x6b4a2e;
const GOLD = 0xd9a441;

/**
 * How a held item sits on the character: in the fist, in the fist but carried upright (polearms),
 * in the bow hand, or strapped to the forearm.
 */
export type ItemHold = 'grip' | 'pole' | 'bow' | 'shield';

const item = (name: string, colors: Record<string, number> = {}): ModelBuilder =>
  new ModelBuilder(`item:${name}`, 'static', ITEM_VOXEL).colors({ main: STEEL, hilt: WOOD, accent: GOLD, ...colors }).part('item');

const sword = (): ModelDef => item('sword')
  .box('accent', 0, -1.7, 0, 1.2, 0.8, 1.2).box('hilt', 0, -0.9, 0, 0.8, 2.1, 0.8).box('accent', 0, 1.2, 0, 3.8, 0.8, 1.1)
  .box('main', 0, 2, 0, 1.5, 8, 0.5).box('main', 0, 10, 0, 0.9, 1.1, 0.5, 1.08).build();

const greatsword = (): ModelDef => item('greatsword')
  .box('accent', 0, -3.6, 0, 1.4, 1, 1.4).box('hilt', 0, -2.6, 0, 0.9, 4.2, 0.9).box('accent', 0, 1.6, 0, 5.4, 1, 1.3)
  .box('accent', 0, 2.6, 0, 2.2, 1.2, 0.9, 0.85).box('main', 0, 2.6, 0, 2.4, 12.4, 0.6).box('hilt', 0, 3.4, 0, 0.6, 8, 0.75, 1.4)
  .box('main', 0, 15, 0, 1.5, 1.2, 0.6, 1.08).box('main', 0, 16.2, 0, 0.7, 0.9, 0.6, 1.12).build();

const axe = (): ModelDef => item('axe')
  .box('hilt', 0, -2.6, 0, 0.9, 11.4, 0.9).box('accent', 0, -3, 0, 1.2, 0.6, 1.2).box('main', 0, 5.6, -1.6, 0.7, 3.4, 2.6)
  .box('main', 0, 5, -3.2, 0.5, 4.6, 1.1, 1.1).box('main', 0, 6.2, 1.1, 0.7, 2, 1.4, 0.85).build();

const mace = (): ModelDef => item('mace')
  .box('hilt', 0, -2.4, 0, 0.9, 9, 0.9).box('accent', 0, -2.8, 0, 1.3, 0.6, 1.3).box('main', 0, 6.4, 0, 2.8, 3, 2.8)
  .box('accent', 0, 7.3, 0, 3.8, 1.1, 1.1).box('accent', 0, 7.3, 0, 1.1, 1.1, 3.8).box('main', 0, 9.4, 0, 1.2, 1, 1.2, 1.1).build();

const dagger = (): ModelDef => item('dagger')
  .box('accent', 0, -1.5, 0, 1, 0.6, 1).box('hilt', 0, -0.9, 0, 0.75, 1.9, 0.75).box('accent', 0, 1, 0, 2.4, 0.6, 1)
  .box('main', 0, 1.6, 0, 1.2, 3.6, 0.45).box('main', 0, 5.2, 0, 0.7, 0.9, 0.45, 1.08).build();

const spear = (): ModelDef => item('spear')
  .box('hilt', 0, -7, 0, 0.8, 19.4, 0.8).box('accent', 0, 11.4, 0, 1.3, 1, 1.3).box('main', 0, 12.4, 0, 1.6, 2.4, 0.5)
  .box('main', 0, 14.8, 0, 0.9, 1.4, 0.5, 1.08).box('accent', 0, 9.8, -0.6, 0.5, 1.6, 0.6).build();

const bow = (): ModelDef => {
  const m = item('bow', { main: 0x8a5a36, string: 0xe8e4d6 });
  m.box('hilt', 0, -1.3, -0.7, 0.9, 2.6, 0.9);
  for (const s of [-1, 1]) {
    const y = (lo: number, hi: number): number => (s > 0 ? lo : -hi);
    m.box('main', 0, y(1.3, 4), -0.4, 0.7, 2.7, 0.7);
    m.box('main', 0, y(4, 6.4), 0.2, 0.7, 2.4, 0.7, 0.94);
    m.box('main', 0, y(6.4, 8), 0.8, 0.6, 1.6, 0.6, 0.88);
    m.box('accent', 0, y(7.6, 8.2), 1, 0.8, 0.6, 0.8);
  }
  m.box('string', 0, -7.8, 1.3, 0.25, 15.6, 0.25);
  return m.build();
};

const crossbow = (): ModelDef => item('crossbow', { main: 0x8a5a36, string: 0xe8e4d6 })
  .box('hilt', 0, -0.5, -1.4, 1.1, 1.2, 7.4).box('hilt', 0, -2, 1.2, 0.9, 1.6, 1.2, 0.85).box('main', 0, 0, -4.6, 7.4, 0.7, 0.9)
  .box('main', -3.9, 0, -4, 0.7, 0.7, 1.4, 0.9).box('main', 3.9, 0, -4, 0.7, 0.7, 1.4, 0.9).box('string', 0, 0.2, -3, 7.6, 0.25, 0.25)
  .box('accent', 0, 0.7, -2.6, 0.4, 0.4, 5).box('accent', 0, 0.6, -5.4, 0.7, 0.7, 0.8).build();

const staff = (): ModelDef => item('staff', { main: 0x7fd0ff })
  .box('hilt', 0, -7.5, 0, 0.9, 16.4, 0.9).box('accent', 0, 1.2, 0, 1.2, 0.6, 1.2).box('accent', 0, 8.6, 0, 1.6, 0.8, 1.6)
  .box('accent', -1.3, 9.4, 0, 0.7, 2.6, 0.7).box('accent', 1.3, 9.4, 0, 0.7, 2.6, 0.7).box('main', 0, 9.8, 0, 1.6, 2, 1.6, 1.1)
  .box('main', 0, 11.8, 0, 0.8, 0.9, 0.8, 1.2).build();

const wand = (): ModelDef => item('wand', { main: 0xc79aff })
  .box('hilt', 0, -1.4, 0, 0.7, 6, 0.7).box('accent', 0, -1.8, 0, 1, 0.5, 1).box('accent', 0, 4.4, 0, 1.2, 0.6, 1.2)
  .box('main', 0, 5, 0, 1.2, 1.5, 1.2, 1.1).box('main', 0, 6.5, 0, 0.6, 0.7, 0.6, 1.2).build();

const shield = (): ModelDef => item('shield', { main: 0x7a8496 })
  .box('main', 0, -3, -0.4, 6.4, 7.2, 0.8).box('main', 0, -4.6, -0.4, 4.4, 1.6, 0.8, 0.92).box('main', 0, -5.6, -0.4, 2, 1, 0.8, 0.86)
  .box('accent', 0, 3.6, -0.5, 6.8, 0.8, 1).box('accent', 0, -3, -0.9, 1.2, 6.6, 0.4).box('accent', 0, 0, -0.9, 6, 1.2, 0.4)
  .box('accent', 0, -0.4, -1.2, 2, 2, 0.5, 1.15).box('hilt', 0, -0.6, 0.3, 1, 1.6, 0.8).build();

const tome = (): ModelDef => item('tome', { main: 0x4a3f8a, pages: 0xf0ead6 })
  .box('main', 0, -1, 0, 3.8, 4.8, 1.3).box('pages', 0.25, -0.75, 0, 3.6, 4.3, 0.9).box('accent', -1.75, -1.05, 0, 0.5, 4.9, 1.4)
  .box('accent', 0.4, 0.8, -0.7, 1.4, 1.4, 0.3).box('accent', 1.9, 0.9, 0, 0.3, 1, 1.5).build();

const pickaxe = (): ModelDef => item('pickaxe')
  .box('hilt', 0, -2.6, 0, 0.9, 11, 0.9).box('main', 0, 7.2, 0, 0.9, 1.4, 6).box('main', 0, 6.4, -3.4, 0.8, 1.3, 1.4, 0.92)
  .box('main', 0, 6.4, 3.4, 0.8, 1.3, 1.4, 0.92).box('main', 0, 5.6, -4.3, 0.6, 1.1, 0.8, 0.86).box('main', 0, 5.6, 4.3, 0.6, 1.1, 0.8, 0.86).build();

const hatchet = (): ModelDef => item('hatchet')
  .box('hilt', 0, -2, 0, 0.85, 8, 0.85).box('main', 0, 4.2, -1.3, 0.65, 2.4, 2).box('main', 0, 3.8, -2.6, 0.5, 3.2, 0.9, 1.1).build();

const shovel = (): ModelDef => item('shovel')
  .box('hilt', 0, -3, 0, 0.85, 9.6, 0.85).box('accent', 0, -3.6, 0, 2.2, 0.7, 0.85).box('main', 0, 6.6, 0, 2.8, 3.2, 0.5)
  .box('main', 0, 9.8, 0, 1.8, 0.9, 0.5, 1.08).build();

const sickle = (): ModelDef => item('sickle')
  .box('hilt', 0, -1.6, 0, 0.85, 4.6, 0.85).box('main', 0, 3, -1, 0.5, 1, 2.8).box('main', 0, 4, -2.7, 0.5, 3.2, 1)
  .box('main', 0, 7.2, -1.9, 0.5, 0.9, 1.8, 1.08).box('main', 0, 7.6, -0.6, 0.5, 0.7, 1, 1.12).build();

const torch = (): ModelDef => item('torch', { main: 0xff9a2a, core: 0xffe58a, accent: 0x2e2620 })
  .box('hilt', 0, -2, 0, 0.9, 7, 0.9).box('accent', 0, 4.6, 0, 1.4, 1.6, 1.4).box('main', 0, 6.2, 0, 1.8, 1.8, 1.8)
  .box('core', 0, 6.6, 0, 1.1, 2.4, 1.1).box('main', 0.2, 8, 0.1, 0.9, 1.3, 0.9).build();

const generic = (): ModelDef => item('generic', { main: 0xb08a5a })
  .box('main', 0, -1.6, 0, 3.4, 3, 3.2).box('main', 0, 1.4, 0, 2.2, 0.8, 2.2, 0.9).box('accent', 0, 2, 0, 1.4, 0.5, 1.4)
  .box('hilt', 0, 2.5, 0, 2.4, 0.5, 0.6).build();

const potion = (): ModelDef => item('potion', { main: 0xd0425a, glass: 0xd8eef2 })
  .box('main', 0, -1.6, 0, 3, 2.4, 3).box('glass', 0, 0.8, 0, 2.4, 0.8, 2.4).box('glass', 0, 1.6, 0, 1.2, 1.4, 1.2)
  .box('hilt', 0, 3, 0, 1.5, 0.8, 1.5).box('glass', -0.9, -0.8, -1.55, 0.6, 1.2, 0.3, 1.1).build();

const food = (): ModelDef => item('food', { main: 0xc2703a, bone: 0xf0e8d8 })
  .box('main', 0, -1.4, 0, 3.4, 2.8, 3).box('main', 0, 1.4, 0, 2.4, 1, 2.2, 0.9).box('bone', 0, 2.4, 0, 0.8, 2, 0.8)
  .box('bone', 0, 4.2, 0, 1.5, 0.8, 0.9).box('accent', -0.8, -0.6, -1.55, 1, 0.8, 0.3).build();

const material = (): ModelDef => item('material', { main: 0x9aa2ac })
  .box('main', 0, -1.4, 0, 3.6, 1.6, 2.6).box('main', 0.4, 0.2, 0.2, 2.4, 1.3, 1.9, 1.08).box('accent', -1, 0.2, -0.8, 0.9, 0.5, 0.9).build();

const block = (): ModelDef => item('block', { main: 0x8a8f98 })
  .box('main', 0, -2, 0, 4, 4, 4).box('accent', 0, 1.7, 0, 4.2, 0.5, 4.2).build();

const coin = (): ModelDef => item('coin', { main: 0xf0c040 })
  .box('main', 0, -1.6, 0, 3.2, 3.2, 0.6).box('main', 0, -2, 0, 2, 4, 0.6, 0.94).box('accent', 0, -0.7, 0, 1.2, 1.4, 0.8).build();

const gem = (): ModelDef => item('gem', { main: 0x6fe0ff })
  .box('main', 0, -1, 0, 2.6, 2, 2.6).box('main', 0, 1, 0, 1.6, 1, 1.6, 1.15).box('main', 0, -2, 0, 1.6, 1, 1.6, 0.85)
  .box('accent', 0, 2, 0, 0.7, 0.6, 0.7).build();

const key = (): ModelDef => item('key', { main: 0xe0b848 })
  .box('main', 0, 1.4, 0, 2.6, 2.6, 0.6).box('hilt', 0, 2.2, 0, 1, 1, 0.7, 0.4).box('main', 0, -3, 0, 0.8, 4.4, 0.6)
  .box('main', 0.8, -3, 0, 0.9, 0.7, 0.6).box('main', 0.8, -1.6, 0, 0.9, 0.7, 0.6).build();

const scroll = (): ModelDef => item('scroll', { main: 0xf0e6c8 })
  .box('main', 0, -0.9, 0, 4.4, 1.8, 1.8).box('hilt', -2.5, -1.1, 0, 0.7, 2.2, 2.2).box('hilt', 2.5, -1.1, 0, 0.7, 2.2, 2.2)
  .box('accent', 0, -1, 0, 0.9, 2, 2).build();

const ring = (): ModelDef => item('ring', { main: 0xe0b848, gem: 0xd0425a })
  .box('main', 0, -1.6, 0, 3, 0.7, 0.9).box('main', 0, 0.9, 0, 3, 0.7, 0.9).box('main', -1.15, -1.6, 0, 0.7, 3.2, 0.9)
  .box('main', 1.15, -1.6, 0, 0.7, 3.2, 0.9).box('gem', 0, 1.6, 0, 1.4, 1.2, 1.3).build();

const armor = (): ModelDef => item('armor', { main: 0x8a94a6 })
  .box('main', 0, -2.4, 0, 4.4, 4.6, 2.4).box('main', -2.9, 0.6, 0, 1.6, 1.8, 2.6, 0.92).box('main', 2.9, 0.6, 0, 1.6, 1.8, 2.6, 0.92)
  .box('accent', 0, -2.6, 0, 4.6, 0.8, 2.6).box('accent', 0, 0.4, -1.25, 1.4, 1.4, 0.3).box('hilt', 0, 2.2, 0, 2, 0.5, 1.8).build();

const proj = (name: string, colors: Record<string, number>): ModelBuilder =>
  new ModelBuilder(`proj:${name}`, 'static', 0.08).colors(colors).part('proj');

const arrow = (): ModelDef => proj('arrow', { main: STEEL, hilt: 0x8a6a46, accent: 0xe8e4d6 })
  .box('hilt', 0, -0.25, 0.4, 0.5, 0.5, 7.4).box('main', 0, -0.45, -3.8, 0.9, 0.9, 1.4).box('main', 0, -0.25, -4.8, 0.5, 0.5, 0.8, 1.1)
  .box('accent', 0, -0.9, 3.4, 0.25, 1.8, 1.6).box('accent', 0, -0.12, 3.4, 1.8, 0.25, 1.6).build();

const bolt = (): ModelDef => proj('bolt', { main: STEEL, hilt: 0x5a4632, accent: 0xb04a2a })
  .box('hilt', 0, -0.35, 0.2, 0.7, 0.7, 5).box('main', 0, -0.55, -2.6, 1.1, 1.1, 1.2).box('main', 0, -0.3, -3.5, 0.6, 0.6, 0.8, 1.1)
  .box('accent', 0, -0.8, 2.4, 0.3, 1.6, 1.1).box('accent', 0, -0.15, 2.4, 1.6, 0.3, 1.1).build();

const orb = (name: string, core: number, main: number, accent: number): (() => ModelDef) => () =>
  proj(name, { core, main, accent }).unlit()
    .box('main', 0, -1.6, 0, 3.2, 3.2, 3.2).box('core', 0, -1.1, -0.6, 2.2, 2.2, 3).box('main', 0, -2.1, 0, 1.6, 4.2, 1.6, 0.92)
    .box('main', 0, -0.8, 0, 4.2, 1.6, 1.6, 0.92).box('accent', 0.6, -0.4, 2.6, 1.4, 1.4, 1.6).box('accent', -0.7, 0.3, 4.2, 0.9, 0.9, 1.2)
    .box('accent', 0.2, -1.1, 5.6, 0.6, 0.6, 0.9).build();

const glider = (): ModelDef => {
  const m = new ModelBuilder('attach:glider', 'static', 0.107).colors({ main: 0xe9e4d6, accent: 0xc2453a, hilt: WOOD }).part('glider');
  m.box('hilt', 0, 0, -3.6, 27, 0.7, 0.9);
  m.box('hilt', 0, -0.1, 0.2, 0.8, 0.7, 8.6);
  for (const s of [-1, 1]) {
    m.box('main', s * 3.6, 0.1, 0.2, 6.4, 0.45, 8.2);
    m.box('accent', s * 9, 0.1, -0.2, 4.4, 0.45, 7.4);
    m.box('main', s * 12.4, 0.1, -0.9, 2.4, 0.45, 5.8, 0.94);
    m.box('hilt', s * 2.6, -4.4, -0.4, 0.5, 4.4, 0.5);
  }
  m.box('hilt', 0, -4.6, -0.4, 6.2, 0.5, 0.5);
  return m.build();
};

const crate = (): ModelDef => new ModelBuilder('object:generic', 'static', 0.125).colors({ main: 0x9a7448, accent: 0x5e4428, hilt: 0x3a3a40 })
  .part('object').box('main', 0, 0, 0, 6, 6, 6).box('accent', 0, 0, 0, 6.4, 0.9, 6.4).box('accent', 0, 5.3, 0, 6.4, 0.9, 6.4)
  .box('accent', -2.9, 0.9, -2.9, 0.8, 4.4, 0.8).box('accent', 2.9, 0.9, -2.9, 0.8, 4.4, 0.8).box('accent', -2.9, 0.9, 2.9, 0.8, 4.4, 0.8)
  .box('accent', 2.9, 0.9, 2.9, 0.8, 4.4, 0.8).box('hilt', 0, 2.4, -3.1, 1.4, 1.2, 0.3).build();

const placeholder = (): ModelDef => {
  const m = new ModelBuilder('placeholder', 'static', 0.125).colors({ main: 0xff3fd0, accent: 0x18141c }).part('object');
  for (let i = 0; i < 4; i++) {
    m.box(i % 2 ? 'accent' : 'main', -1.25, i * 2.5, -1.25, 2.5, 2.5, 2.5);
    m.box(i % 2 ? 'main' : 'accent', 1.25, i * 2.5, -1.25, 2.5, 2.5, 2.5);
    m.box(i % 2 ? 'main' : 'accent', -1.25, i * 2.5, 1.25, 2.5, 2.5, 2.5);
    m.box(i % 2 ? 'accent' : 'main', 1.25, i * 2.5, 1.25, 2.5, 2.5, 2.5);
  }
  return m.build();
};

export const ITEM_BUILDERS: ReadonlyArray<() => ModelDef> = [
  sword, greatsword, axe, mace, dagger, spear, bow, crossbow, staff, wand, shield, tome, pickaxe, hatchet, shovel, sickle, torch, generic,
  potion, food, material, block, coin, gem, key, scroll, ring, armor,
];

export const PROJECTILE_BUILDERS: ReadonlyArray<() => ModelDef> = [
  arrow, bolt,
  orb('fire', 0xfff0a0, 0xff8a2a, 0xd8381c), orb('frost', 0xf4fcff, 0x8fd8ff, 0x4f9ae0), orb('shock', 0xffffff, 0xfff06a, 0x9ad0ff),
  orb('nature', 0xeaffb0, 0x7fd04a, 0x3f8a2e), orb('shadow', 0xd9a8ff, 0x7a3fc0, 0x2e1a4a), orb('radiant', 0xffffff, 0xffe9a0, 0xffc040),
  orb('orb', 0xffffff, 0xd8dce4, 0x9aa2b0),
];

export const MISC_BUILDERS: ReadonlyArray<() => ModelDef> = [glider, crate, placeholder];

const HOLDS: Record<string, ItemHold> = {
  'item:bow': 'bow', 'item:shield': 'shield', 'item:staff': 'pole', 'item:spear': 'pole', 'item:torch': 'pole',
};
export const itemHold = (modelKey: string): ItemHold => HOLDS[modelKey] ?? 'grip';

/** How far (radians) an item is tipped up from pointing straight ahead while it is merely carried. */
export const CARRY_ANGLE: Record<ItemHold, number> = { grip: 0.6, pole: 1.3, bow: 0.25, shield: 0 };
