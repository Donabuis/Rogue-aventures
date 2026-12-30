/**
 * The humanoid model: one rig for players, villagers and humanoid enemies. The look is assembled
 * from an outfit (class or NPC role), a hair style and a build; colours come from slots.
 */
import { ModelBuilder, type ModelDef } from './voxel';

export interface HumanoidLook {
  /** Class key, NPC role or any other outfit name. Unknown names get the plain villager outfit. */
  outfit: string;
  hairStyle: number;
  build: number;
}

export const HAIR_STYLE_COUNT = 8;
export const BUILD_COUNT = 3;
export const HUMANOID_VOXEL = 0.107;

export const HUMANOID_SLOTS: Record<string, number> = {
  skin: 0xe8b88a, hair: 0x4a3222, primary: 0x6f7f96, secondary: 0x5a4a3a, accent: 0xd9a441, metal: 0xaab2bd,
  leather: 0x6b4a2e, cloth: 0xe9e4d6, boots: 0x3f2f24, eyes: 0x1c1a22,
};

type Headgear = 'none' | 'hood' | 'helmet' | 'brim' | 'toque' | 'band' | 'circlet' | 'goggles' | 'cap' | 'bandana';
type Pack = 'none' | 'quiver' | 'backpack' | 'satchel' | 'bedroll';

interface Outfit {
  headgear: Headgear;
  /** Colour slot of the headgear. */
  headSlot: string;
  pauldrons: string | null;
  chest: string | null;
  tabard: string | null;
  apron: string | null;
  robe: string | null;
  mask: string | null;
  scarf: string | null;
  collar: string | null;
  sash: string | null;
  gloves: string | null;
  bracers: string | null;
  kneepads: string | null;
  cape: string | null;
  gem: boolean;
  pack: Pack;
  /** Bare arms instead of sleeves. */
  sleeveless: boolean;
}

const PLAIN: Outfit = {
  headgear: 'none', headSlot: 'primary', pauldrons: null, chest: null, tabard: null, apron: null, robe: null, mask: null,
  scarf: null, collar: null, sash: null, gloves: null, bracers: null, kneepads: null, cape: null, gem: false, pack: 'none',
  sleeveless: false,
};

const OUTFITS: Record<string, Outfit> = {
  vanguard: { ...PLAIN, pauldrons: 'metal', chest: 'metal', kneepads: 'metal', gloves: 'metal', sash: 'accent', headgear: 'band', headSlot: 'accent' },
  wayfarer: { ...PLAIN, headgear: 'hood', headSlot: 'primary', pack: 'quiver', bracers: 'leather', scarf: 'secondary', cape: 'primary' },
  runeweaver: { ...PLAIN, robe: 'primary', collar: 'accent', gem: true, headgear: 'circlet', headSlot: 'accent', sash: 'secondary', pauldrons: 'secondary' },
  shade: { ...PLAIN, headgear: 'hood', headSlot: 'primary', mask: 'secondary', scarf: 'accent', bracers: 'leather', sash: 'leather', gloves: 'leather' },
  vendor: { ...PLAIN, headgear: 'brim', headSlot: 'accent', apron: 'cloth', pack: 'satchel' },
  smith: { ...PLAIN, headgear: 'bandana', headSlot: 'accent', apron: 'leather', gloves: 'leather', sleeveless: true },
  alchemist: { ...PLAIN, headgear: 'goggles', headSlot: 'accent', robe: 'primary', pack: 'satchel', collar: 'cloth', gem: true },
  cook: { ...PLAIN, headgear: 'toque', headSlot: 'cloth', apron: 'cloth', scarf: 'accent' },
  trainer: { ...PLAIN, headgear: 'band', headSlot: 'accent', sash: 'accent', bracers: 'leather', pauldrons: 'leather', sleeveless: true },
  questgiver: { ...PLAIN, headgear: 'cap', headSlot: 'accent', cape: 'secondary', collar: 'accent', tabard: 'secondary' },
  villager: { ...PLAIN, sash: 'leather' },
  guard: { ...PLAIN, headgear: 'helmet', headSlot: 'metal', pauldrons: 'metal', tabard: 'accent', gloves: 'leather', kneepads: 'metal' },
  stablemaster: { ...PLAIN, headgear: 'brim', headSlot: 'leather', scarf: 'accent', gloves: 'leather', kneepads: 'leather' },
  wanderer: { ...PLAIN, headgear: 'hood', headSlot: 'secondary', cape: 'secondary', pack: 'bedroll', scarf: 'accent' },
};

export const HUMANOID_OUTFITS: readonly string[] = Object.keys(OUTFITS);

const TORSO_WIDTH = [6, 7, 5.2];
const ARM_WIDTH = [2, 2.5, 1.8];

function addHair(m: ModelBuilder, style: number, covered: boolean): void {
  m.part('head');
  if (covered) {
    // Headgear hides the hair: only a fringe shows.
    if (style !== 7) m.box('hair', 0, 14.9, -2.5, 4.6, 0.9, 0.6);
    return;
  }
  if (style === 7) {
    m.box('hair', 0, 15.75, 0.2, 5.9, 0.45, 5.5, 0.85);
    return;
  }
  m.box('hair', 0, 15.3, 0.2, 6.1, 1.2, 5.8);
  switch (style) {
    case 1:
      m.box('hair', 0, 13.2, 2.5, 6.1, 2.2, 0.7);
      m.box('hair', -0.9, 14.7, -2.65, 4.3, 1.2, 0.6);
      m.box('hair', 2.1, 13.9, -2.65, 1.5, 2, 0.6);
      break;
    case 2:
      m.box('hair', 0, 9.6, 2.6, 6.1, 5.8, 0.9);
      m.pair('hair', 2.85, 10.6, 1, 0.5, 4.8, 2.6);
      m.box('hair', 0, 14.9, -2.6, 5.4, 0.8, 0.5);
      break;
    case 3:
      m.box('hair', 0, 13.2, 2.5, 6.1, 2.2, 0.7);
      m.box('accent', 0, 13.9, 3.2, 1.4, 1, 1);
      m.box('hair', 0, 10.4, 3.5, 1.7, 3.8, 1.4);
      break;
    case 4:
      m.box('hair', 0, 13.6, 2.5, 6.1, 1.8, 0.7);
      m.box('hair', 0, 16.4, 0, 1.8, 1.3, 5.2);
      m.box('hair', 0, 17.6, -0.6, 1.2, 0.9, 2.6);
      break;
    case 5:
      m.box('hair', 0, 13.2, 2.5, 6.1, 2.2, 0.7);
      m.box('hair', 0, 16.4, 0.9, 2.4, 1.7, 2.4);
      break;
    case 6:
      m.box('hair', 0, 11.6, 2.5, 6.1, 3.8, 0.8);
      m.pair('hair', 2.85, 11.8, 0.6, 0.55, 3.6, 3.4);
      m.box('hair', 0, 14.6, -2.65, 5.7, 1, 0.5);
      break;
    default:
      m.box('hair', 0, 13.4, 2.5, 6.1, 2, 0.7);
      m.pair('hair', 2.85, 13.6, 0.8, 0.5, 1.8, 3);
      break;
  }
}

function addHeadgear(m: ModelBuilder, o: Outfit): void {
  const s = o.headSlot;
  m.part('head');
  switch (o.headgear) {
    case 'hood':
      m.box(s, 0, 15.2, 0.3, 6.6, 1.5, 6.2);
      m.box(s, 0, 11.4, 2.7, 6.6, 4, 1);
      m.pair(s, 3.05, 11.6, 0.4, 0.6, 3.8, 4.6);
      m.box(s, 0, 16.5, 1.2, 3.6, 0.7, 3.4, 0.9);
      break;
    case 'helmet':
      m.box(s, 0, 14.6, 0.1, 6.5, 2.2, 6);
      m.box(s, 0, 12.2, 2.6, 6.5, 2.6, 0.8);
      m.pair(s, 3.05, 12.4, 0.8, 0.5, 2.4, 3);
      m.box(s, 0, 12.6, -2.85, 0.9, 2.2, 0.5, 0.85);
      m.box('accent', 0, 16.8, 0.4, 0.9, 1.1, 4.2);
      break;
    case 'brim':
      m.box(s, 0, 15.6, 0, 9.6, 0.6, 9.2);
      m.box(s, 0, 16.2, 0, 5.4, 1.8, 5.2, 0.92);
      m.box('leather', 0, 16.2, 0, 5.6, 0.6, 5.4);
      break;
    case 'toque':
      m.box(s, 0, 15.6, 0, 6, 0.9, 5.6, 0.92);
      m.box(s, 0, 16.5, 0, 5.2, 2.6, 4.8);
      m.box(s, 0, 19.1, 0, 6.2, 1.3, 5.8);
      break;
    case 'band':
      m.box(s, 0, 14.6, 0, 6.3, 0.9, 6);
      m.box(s, 0.9, 12.6, 3.2, 0.8, 2.4, 0.5);
      break;
    case 'circlet':
      m.box(s, 0, 14.9, 0, 6.3, 0.7, 6);
      m.box('cloth', 0, 15, -3.05, 1, 1.2, 0.4);
      break;
    case 'goggles':
      m.box('leather', 0, 14.8, 0, 6.3, 0.8, 6);
      m.pair(s, 1.4, 14.5, -2.9, 1.7, 1.4, 0.6);
      break;
    case 'cap':
      m.box(s, 0, 15.4, 0.3, 6.4, 1.5, 6);
      m.box(s, 0, 15.4, -3.4, 4.4, 0.5, 1.6, 0.9);
      m.box('cloth', 2.6, 16.4, 0.8, 0.5, 3, 1.2);
      break;
    case 'bandana':
      m.box(s, 0, 14.7, 0.1, 6.3, 1.7, 6);
      m.box(s, 1.2, 13.2, 3.1, 1.2, 1.8, 0.6, 0.9);
      break;
    default:
      break;
  }
}

function buildHumanoidDef(outfit: string, hair: number, build: number): ModelDef {
  const o = OUTFITS[outfit] as Outfit;
  const W = TORSO_WIDTH[build] as number;
  const at = ARM_WIDTH[build] as number;
  const lx = W / 4 + 0.25;
  const lw = W / 2 - 0.5;
  const ax = W / 2 + at / 2;
  const m = new ModelBuilder(`humanoid/${outfit}/${hair}/${build}`, 'humanoid', HUMANOID_VOXEL).colors(HUMANOID_SLOTS);

  for (const side of [-1, 1]) {
    const name = side < 0 ? 'legL' : 'legR';
    m.part(name, null, side * lx, 5, 0);
    m.box('secondary', side * lx, 1.8, 0, lw, 3.4, 2.8);
    m.box('boots', side * lx, 0, -0.3, lw + 0.5, 2, 3.7);
    if (o.kneepads) m.box(o.kneepads, side * lx, 2.6, -1.35, lw - 0.4, 1.3, 0.5);
  }

  m.part('torso', null, 0, 5, 0);
  m.box('leather', 0, 4.8, 0, W + 0.3, 1.3, 3.5);
  m.box('primary', 0, 6, 0, W, 5, 3.2);
  if (o.chest) {
    m.box(o.chest, 0, 7.2, -0.2, W + 0.3, 3.6, 3.5);
    m.box(o.chest, 0, 6.1, -1.55, W - 1.6, 1.2, 0.5, 0.9);
  }
  if (o.sash) m.box(o.sash, 0, 5.5, 0, W + 0.5, 0.9, 3.7);
  if (o.tabard) {
    m.box(o.tabard, 0, 2.8, -1.85, W - 2, 7.6, 0.4);
    m.box(o.tabard, 0, 3.4, 1.85, W - 2, 7, 0.4, 0.9);
  }
  if (o.apron) {
    m.box(o.apron, 0, 2.6, -1.9, W - 1, 6.6, 0.45);
    m.box(o.apron, 0, 9.2, -1.8, W - 3, 1.4, 0.35);
  }
  if (o.robe) {
    m.box(o.robe, 0, 1.6, -1.75, W + 0.2, 3.4, 0.5);
    m.box(o.robe, 0, 1.6, 1.75, W + 0.2, 3.4, 0.5, 0.9);
    m.pair(o.robe, W / 2 + 0.05, 1.6, 0, 0.5, 3.4, 3.2, 0.95);
    m.box('accent', 0, 1.6, -1.8, 1.2, 9, 0.5);
  }
  if (o.collar) m.box(o.collar, 0, 10.4, 0.1, W - 1.2, 1, 3.8);
  if (o.scarf) {
    m.box(o.scarf, 0, 10.3, 0, 5, 1.1, 4.2);
    m.box(o.scarf, -1.4, 7.6, -1.9, 1.3, 2.9, 0.5);
  }
  if (o.gem) m.box('accent', 0, 8.6, -1.85, 1.4, 1.4, 0.5, 1.2);
  if (o.cape) {
    m.box(o.cape, 0, 3.2, 2.1, W + 0.6, 7.6, 0.6, 0.9);
    m.box(o.cape, 0, 10.2, 1.2, W + 1, 0.9, 2.4);
  }
  switch (o.pack) {
    case 'quiver':
      m.box('leather', 1, 6.4, 2.5, 1.8, 5.4, 1.6);
      m.box('cloth', 0.7, 11.8, 2.5, 0.5, 1.3, 0.5);
      m.box('accent', 1.4, 11.8, 2.7, 0.5, 1.6, 0.5);
      break;
    case 'backpack':
      m.box('leather', 0, 6.4, 2.9, 4.6, 4.4, 2.4);
      m.box('accent', 0, 9.6, 3, 4.8, 0.8, 2.6);
      break;
    case 'satchel':
      m.box('leather', -W / 2 - 0.4, 4.6, 0.6, 1.4, 2.6, 2.8);
      m.box('leather', 0, 10.6, 0, W + 0.4, 0.5, 3.6, 0.85);
      break;
    case 'bedroll':
      m.box('leather', 0, 6.2, 2.8, 4.4, 4, 2.2);
      m.box('cloth', 0, 10.2, 2.9, 6.4, 1.8, 1.8);
      break;
    default:
      break;
  }

  m.part('head', 'torso', 0, 11, 0);
  m.box('skin', 0, 11, 0, 5.6, 5, 5.2);
  m.pair('eyes', 1.35, 12.9, -2.65, 1, 1.4, 0.3);
  if (o.mask) m.box(o.mask, 0, 11, -0.15, 5.9, 1.9, 5.3);
  const covered = o.headgear === 'hood' || o.headgear === 'helmet' || o.headgear === 'toque' || o.headgear === 'bandana' || o.headgear === 'cap';
  addHair(m, hair, covered);
  addHeadgear(m, o);

  for (const side of [-1, 1]) {
    const name = side < 0 ? 'armL' : 'armR';
    m.part(name, 'torso', side * ax, 10.2, 0);
    m.box(o.sleeveless ? 'skin' : 'primary', side * ax, 8.2, 0, at, 2.7, at + 0.5);
    m.box('skin', side * ax, 6.2, 0, at - 0.2, 2, at + 0.1);
    m.box(o.gloves ?? 'skin', side * ax, 4.9, 0, at + 0.3, 1.4, at + 0.6);
    if (o.bracers) m.box(o.bracers, side * ax, 6.3, 0, at + 0.2, 1.5, at + 0.5);
    if (o.pauldrons) {
      m.box(o.pauldrons, side * (ax + 0.2), 10, 0, at + 1.2, 1.5, at + 1.5);
      m.box(o.pauldrons, side * (ax + 0.5), 9.3, 0, at + 0.4, 0.8, at + 1, 0.9);
    }
  }

  m.anchor('handR', 'armR', ax, 5.5, -0.2, -Math.PI / 2, 0, 0);
  m.anchor('handL', 'armL', -ax, 5.5, -0.2, -Math.PI / 2, 0, 0);
  m.anchor('shieldL', 'armL', -ax - at / 2 - 0.5, 6.6, 0, 0, Math.PI / 2, 0);
  m.anchor('above', null, 0, 19.5, 0.5, 0.42, 0, 0);
  m.anchor('under', null, 0, 0, 0);
  m.anim({ stride: 2.5, swing: 0.62, bob: 0.45, runSpeed: 8.6, legH: 5, centerY: 8, halfW: W / 2 });
  return m.build();
}

const cache = new Map<string, ModelDef>();

const wrap = (n: number, count: number): number => (((Math.floor(n) || 0) % count) + count) % count;

/** The humanoid model for a look. Definitions are memoized, so equal looks share geometry. */
export function humanoidModel(look: HumanoidLook): ModelDef {
  const outfit = OUTFITS[look.outfit] ? look.outfit : 'villager';
  const hair = wrap(look.hairStyle, HAIR_STYLE_COUNT);
  const build = wrap(look.build, BUILD_COUNT);
  const id = `${outfit}/${hair}/${build}`;
  let def = cache.get(id);
  if (!def) cache.set(id, (def = buildHumanoidDef(outfit, hair, build)));
  return def;
}
