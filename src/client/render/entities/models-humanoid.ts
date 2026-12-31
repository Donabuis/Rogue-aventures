/**
 * The humanoid model: one rig for players, villagers and humanoid enemies, authored on a grid of
 * 1/16 block. The look is assembled from an outfit (class or NPC role), a hair style, a build and
 * the armour being worn (see equipment.ts and models-armor.ts); colours come from slots.
 *
 * An outfit is split along the equipment slots (head, chest, legs, feet), so a worn piece replaces
 * exactly the part of the outfit it covers. What a character carries on its back (cloak, quiver,
 * pack) stays whatever it wears.
 */
import { type BodyDims, CHIN, ELBOW, HIP, KNEE, SHOULDER, SIDES, skirt } from './body';
import { NO_GEAR, type WornLook, wornSignature } from './equipment';
import { addWornArms, addWornChest, addWornFeet, addWornHead, addWornLegs, addTrinkets, declareWornColors, wornHeadCoversHair } from './models-armor';
import { ModelBuilder, type ModelDef } from './voxel';

export interface HumanoidLook {
  /** Class key, NPC role or any other outfit name. Unknown names get the plain villager outfit. */
  outfit: string;
  hairStyle: number;
  build: number;
  /** Armour and trinkets worn over the outfit. */
  worn?: WornLook;
}

export const HAIR_STYLE_COUNT = 8;
export const BUILD_COUNT = 3;
export const HUMANOID_VOXEL = 0.0625;

export const HUMANOID_SLOTS: Record<string, number> = {
  skin: 0xe8b88a, hair: 0x4a3222, primary: 0x6f7f96, secondary: 0x5a4a3a, accent: 0xd9a441, metal: 0xaab2bd,
  leather: 0x6b4a2e, cloth: 0xe9e4d6, boots: 0x3f2f24, eyes: 0x1c1a22, white: 0xf7f3ec, lip: 0xb5705c,
};

const TORSO_WIDTH = [9, 10.4, 8];
const ARM_WIDTH = [2.9, 3.5, 2.5];

type Headgear = 'none' | 'hood' | 'helmet' | 'brim' | 'toque' | 'band' | 'circlet' | 'goggles' | 'cap' | 'bandana';
type Pack = 'none' | 'quiver' | 'backpack' | 'satchel' | 'bedroll';
type Shirt = 'tunic' | 'plate' | 'robe' | 'wraps' | 'jerkin' | 'vest';
type Belt = 'plain' | 'pouches' | 'tools' | 'vials' | 'keys' | 'ladle' | 'purse' | 'sash';
type Shoes = 'boots' | 'tall' | 'greaves' | 'wrapped' | 'sandals' | 'shoes';

interface Outfit {
  headgear: Headgear;
  /** Colour slot of the headgear. */
  headSlot: string;
  shirt: Shirt;
  pauldrons: string | null;
  tabard: string | null;
  apron: string | null;
  mask: string | null;
  scarf: string | null;
  collar: string | null;
  gloves: string | null;
  bracers: string | null;
  kneepads: string | null;
  cape: string | null;
  gem: boolean;
  pack: Pack;
  belt: Belt;
  shoes: Shoes;
  /** Bare arms instead of sleeves. */
  sleeveless: boolean;
  /** Facial hair: a beard for smiths, a moustache for cooks. */
  beard: 'none' | 'full' | 'moustache';
}

const PLAIN: Outfit = {
  headgear: 'none', headSlot: 'primary', shirt: 'tunic', pauldrons: null, tabard: null, apron: null, mask: null, scarf: null, collar: null,
  gloves: null, bracers: null, kneepads: null, cape: null, gem: false, pack: 'none', belt: 'plain', shoes: 'boots', sleeveless: false, beard: 'none',
};

const OUTFITS: Record<string, Outfit> = {
  vanguard: { ...PLAIN, shirt: 'plate', pauldrons: 'metal', tabard: 'secondary', kneepads: 'metal', gloves: 'metal', headgear: 'band', headSlot: 'accent', shoes: 'greaves', belt: 'pouches' },
  wayfarer: { ...PLAIN, shirt: 'jerkin', headgear: 'hood', headSlot: 'primary', pack: 'quiver', bracers: 'leather', scarf: 'secondary', cape: 'primary', shoes: 'tall', belt: 'pouches' },
  runeweaver: { ...PLAIN, shirt: 'robe', collar: 'accent', gem: true, headgear: 'circlet', headSlot: 'accent', pauldrons: 'secondary', belt: 'sash', shoes: 'shoes' },
  shade: { ...PLAIN, shirt: 'wraps', headgear: 'hood', headSlot: 'primary', mask: 'secondary', scarf: 'accent', bracers: 'leather', gloves: 'leather', belt: 'pouches', shoes: 'wrapped' },
  vendor: { ...PLAIN, headgear: 'brim', headSlot: 'accent', shirt: 'vest', apron: 'cloth', pack: 'satchel', belt: 'purse', beard: 'moustache', shoes: 'shoes' },
  smith: { ...PLAIN, headgear: 'bandana', headSlot: 'accent', apron: 'leather', gloves: 'leather', sleeveless: true, belt: 'tools', beard: 'full' },
  alchemist: { ...PLAIN, headgear: 'goggles', headSlot: 'accent', shirt: 'robe', pack: 'satchel', collar: 'cloth', gem: true, belt: 'vials', shoes: 'shoes' },
  cook: { ...PLAIN, headgear: 'toque', headSlot: 'cloth', apron: 'cloth', scarf: 'accent', belt: 'ladle', beard: 'moustache', shoes: 'shoes' },
  trainer: { ...PLAIN, headgear: 'band', headSlot: 'accent', shirt: 'jerkin', bracers: 'leather', pauldrons: 'leather', sleeveless: true, belt: 'sash', shoes: 'wrapped' },
  questgiver: { ...PLAIN, headgear: 'cap', headSlot: 'accent', shirt: 'vest', cape: 'secondary', collar: 'accent', tabard: 'secondary', belt: 'purse', shoes: 'tall' },
  villager: { ...PLAIN, shirt: 'vest' },
  guard: { ...PLAIN, headgear: 'helmet', headSlot: 'metal', shirt: 'plate', pauldrons: 'metal', tabard: 'accent', gloves: 'leather', kneepads: 'metal', belt: 'keys', shoes: 'greaves' },
  stablemaster: { ...PLAIN, headgear: 'brim', headSlot: 'leather', shirt: 'jerkin', scarf: 'accent', gloves: 'leather', kneepads: 'leather', belt: 'keys', shoes: 'tall' },
  wanderer: { ...PLAIN, headgear: 'hood', headSlot: 'secondary', cape: 'secondary', pack: 'bedroll', scarf: 'accent', belt: 'pouches', shoes: 'wrapped' },
};

export const HUMANOID_OUTFITS: readonly string[] = Object.keys(OUTFITS);

// -------------------------------------------------------------------------------------------- head

function addFace(m: ModelBuilder, o: Outfit): void {
  m.part('head', 'torso', 0, 18, 0.2);
  m.box('skin', 0, CHIN, 0, 8.4, 7.9, 7.6);
  m.box('skin', 0, CHIN - 0.5, -0.5, 6.6, 0.8, 6, 0.95);
  m.pair('skin', 4.5, 20.6, 0.5, 0.9, 2.2, 1.8, 0.93);
  m.box('skin', 0, 20.7, -4.1, 1.3, 1.2, 0.8, 1.06);
  m.pair('lip', 2.9, 20.1, -3.83, 1.4, 0.7, 0.2, 1.5);
  m.pair('hair', 2.15, 24.1, -3.95, 2.5, 0.65, 0.5, 0.72);
  if (o.mask) {
    m.box(o.mask, 0, CHIN - 0.7, -0.15, 8.9, 3.2, 8, 0.92);
    m.box(o.mask, 0, 21, -4.2, 3, 0.8, 0.8, 1.05);
    m.box(o.mask, 0, 19, -4.2, 8.4, 0.5, 0.3, 0.75);
  } else if (o.beard === 'full') {
    m.box('hair', 0, 17.2, -2.7, 7.4, 2.9, 3.4, 0.9);
    m.box('hair', 0, 16, -3, 5, 1.6, 2.4, 0.8);
    m.pair('hair', 3.9, 18.4, -0.9, 1, 4.6, 3, 0.85);
    m.box('hair', 0, 19.9, -4, 4.4, 0.9, 0.6, 1.05);
  } else {
    m.box('lip', 0, 19.45, -3.87, 2.3, 0.45, 0.2, 0.85);
    if (o.beard === 'moustache') {
      m.box('hair', 0, 19.95, -4, 3.6, 0.8, 0.7);
      m.pair('hair', 2.2, 19.5, -3.95, 1, 0.9, 0.6, 0.9);
    }
  }
  m.part('eyes', 'head', 0, 22.2, -3.8);
  m.pair('white', 2.15, 21.1, -3.84, 2.2, 2.4, 0.3, 0.94);
  m.pair('eyes', 1.85, 21, -3.96, 1.6, 2.5, 0.3);
  m.pair('eyes', 1.85, 21.05, -4.03, 1.2, 0.8, 0.3, 3);
  m.pair('white', 2.3, 22.65, -4.08, 0.55, 0.6, 0.3);
  m.pair('eyes', 2.1, 23.45, -4, 2.5, 0.4, 0.4, 0.8);
}

function addHair(m: ModelBuilder, style: number, covered: boolean, masked: boolean): void {
  m.part('head');
  if (covered) {
    // Headgear hides the hair: a fringe and locks beside the face still show.
    if (style === 7) return;
    m.box('hair', -0.8, 24.5, -3.65, 6, 1.7, 0.8);
    m.box('hair', 2.9, 23.7, -3.7, 2, 2.4, 0.8, 1.1);
    if ((style === 2 || style === 6) && !masked) m.pair('hair', 3.7, 18.6, -3.4, 1.1, 5.6, 1.4, 0.94);
    return;
  }
  if (style === 7) {
    m.box('hair', 0, 25.9, 0.3, 8.6, 0.8, 7.9, 0.82);
    m.box('hair', 0, 21.4, 3.7, 8.5, 4.8, 0.5, 0.75);
    m.pair('hair', 4.15, 22.8, 1.2, 0.4, 3.4, 5.4, 0.78);
    return;
  }
  // The crown: stepped so every style has volume, with a lighter layer catching the sun.
  m.box('hair', 0, 25.2, 0.35, 9.3, 2.1, 8.6);
  m.box('hair', 0.2, 27.1, 0.5, 7.4, 1, 6.8, 1.12);
  switch (style) {
    case 1:
      // Swept to one side.
      m.box('hair', 0, 20.6, 3.9, 9, 5.4, 1.3, 0.92);
      m.pair('hair', 4.4, 22.2, 1.6, 0.9, 3.8, 4.8, 0.95);
      m.box('hair', -1.4, 24, -4, 6, 2.4, 1.1, 1.05);
      m.box('hair', 3.1, 23, -4, 2.6, 3.2, 1.1);
      m.box('hair', 4.4, 21.6, -2.6, 0.9, 3.6, 2.2, 0.96);
      m.box('hair', -1.6, 27.7, -0.6, 4.4, 0.9, 4.6, 1.2);
      m.box('hair', -4.6, 24.6, -1.4, 0.8, 1.8, 3.4, 1.08);
      break;
    case 2:
      // Long and loose, over the shoulders.
      m.box('hair', 0, 18.6, 3.9, 9.4, 7.2, 1.7, 0.95);
      m.pair('hair', 4.55, 18.4, 0.8, 1.1, 7.6, 5.4, 0.95);
      m.pair('hair', 3.6, 23.6, -3.95, 2, 2.6, 1, 1.05);
      m.box('hair', 0, 24.9, -4, 5.6, 1.4, 1);
      m.pair('hair', 4.1, 15.4, -1.8, 1.4, 4.4, 2, 0.9);
      m.part('hair', 'head', 0, 19.4, 3.8);
      m.box('hair', 0, 13.4, 4.1, 8.6, 6.4, 1.6, 0.92);
      m.box('hair', -1.6, 11.8, 4.1, 3.6, 2, 1.4, 0.85);
      m.box('hair', 2.2, 12.4, 4.2, 2.6, 1.4, 1.3, 0.88);
      m.pair('hair', 2.4, 13.6, 5, 1.6, 5.8, 0.5, 1.06);
      break;
    case 3:
      // A tied tail.
      m.box('hair', 0, 21, 3.9, 9, 5, 1.2, 0.92);
      m.pair('hair', 4.4, 22.4, 1.2, 0.8, 3.4, 5, 0.95);
      m.pair('hair', 3.4, 24, -3.95, 2.2, 2, 1, 1.05);
      m.box('hair', -0.4, 24.9, -4, 4, 1.3, 1);
      m.box('accent', 0, 23.4, 4.9, 2.6, 2, 1.2);
      m.part('hair', 'head', 0, 24.4, 5.2);
      m.box('hair', 0, 22, 6, 3, 3, 2.2, 1.06);
      m.box('hair', 0, 17.4, 6.3, 2.6, 4.8, 2);
      m.box('hair', 0, 15.4, 6.1, 1.6, 2.2, 1.4, 0.88);
      break;
    case 4:
      // A crest between shaved sides.
      m.box('hair', 0, 21.4, 3.7, 8.4, 4.2, 0.7, 0.72);
      m.pair('hair', 4.2, 22.8, 1, 0.4, 2.8, 5.6, 0.72);
      m.box('hair', 0, 27.7, -0.2, 3, 2, 7.8, 1.05);
      m.box('hair', 0, 29.5, -0.9, 2.2, 1.4, 5, 1.15);
      m.box('hair', 0, 30.7, -1.6, 1.4, 0.9, 2.6, 1.25);
      m.box('hair', 0, 24.6, 4.4, 2.6, 4.4, 1.3, 0.95);
      m.box('hair', 0, 26.2, -4, 2.6, 1.8, 1.1, 1.1);
      break;
    case 5:
      // A knot on top.
      m.box('hair', 0, 21, 3.9, 9, 5, 1.2, 0.9);
      m.pair('hair', 4.4, 22.4, 1, 0.8, 3.6, 5.2, 0.92);
      m.box('hair', 0, 24.9, -3.95, 7.6, 1.2, 0.9, 1.05);
      m.box('accent', 0, 28, 1.6, 3, 0.8, 3);
      m.box('hair', 0, 28.7, 1.6, 4, 2.6, 4, 1.05);
      m.box('hair', 0, 31.1, 1.6, 2.6, 0.8, 2.6, 1.18);
      m.box('hair', 1.6, 29.4, 3.4, 1.2, 1.8, 1.2, 0.85);
      break;
    case 6:
      // A bob cut to the jaw.
      m.box('hair', 0, 19, 3.9, 9.6, 6.8, 1.6, 0.94);
      m.pair('hair', 4.65, 19, 0.5, 1.2, 7, 7, 0.96);
      m.pair('hair', 4.7, 18.4, -1.4, 1, 1.2, 3, 0.86);
      m.box('hair', 0, 24, -4, 8.8, 2, 1.1, 1.04);
      m.pair('hair', 2.3, 23.5, -4.15, 1.4, 0.8, 0.8, 0.95);
      break;
    default:
      // Short and tousled.
      m.box('hair', 0, 20.8, 3.9, 9, 5.2, 1.2, 0.92);
      m.pair('hair', 4.4, 22.4, 1.2, 0.9, 3.6, 5.2, 0.95);
      m.box('hair', -2.8, 23.9, -3.95, 2.4, 2.2, 1, 1.05);
      m.box('hair', 0, 24.6, -4.05, 3, 1.6, 1.1);
      m.box('hair', 2.8, 24.1, -3.95, 2.2, 2, 1, 1.08);
      m.box('hair', -2.4, 27.8, 1.2, 2.2, 1, 2.4, 1.2);
      m.box('hair', 1.4, 27.9, -1, 2.4, 1, 2.2, 1.16);
      m.box('hair', 2.6, 27.6, 2.6, 2, 1, 2, 1.05);
      break;
  }
}

function addHeadgear(m: ModelBuilder, o: Outfit): void {
  const s = o.headSlot;
  m.part('head');
  switch (o.headgear) {
    case 'hood':
      m.box(s, 0, 18, 3.9, 10, 8.8, 2, 0.94);
      m.box(s, 0, 26.2, 0.5, 10, 1.7, 8.8);
      m.pair(s, 4.75, 18.2, 0.9, 1.1, 8.2, 7.4, 0.97);
      // A lighter rim frames the face; the peak droops behind.
      m.pair(s, 4.6, 19.4, -3.6, 1.4, 6.6, 1.4, 1.2);
      m.box(s, 0, 25.6, -4, 9.4, 1.5, 1.5, 1.2);
      m.box(s, 0, 27.6, 1.6, 6, 1.1, 5.2, 1.06);
      m.box(s, 0, 25.6, 5.2, 5.4, 2.6, 1.8, 0.9);
      m.box(s, 0, 24, 6, 3, 2.4, 1.4, 0.8);
      m.box(s, 0, 17.2, 0.5, 10.6, 1.4, 8.6, 0.85);
      break;
    case 'helmet':
      m.box(s, 0, 24, 0.2, 9.8, 2.8, 9);
      m.box(s, 0, 26.6, 0.3, 8, 1.3, 7.2, 1.08);
      m.box(s, 0, 19.4, 4, 9.6, 4.8, 1.4, 0.92);
      m.pair(s, 4.7, 19, 0.6, 1, 5.2, 6, 0.95);
      m.pair(s, 4.2, 18.6, -3, 1.4, 4.4, 1.8, 0.9);
      m.box(s, 0, 24, -4.6, 10.2, 1.1, 0.9, 0.78);
      m.box(s, 0, 21.4, -4.5, 1.1, 3.2, 0.8, 0.86);
      m.box('accent', 0, 27.7, 0.6, 1.4, 1.8, 6.4);
      m.box('accent', 0, 24.6, 5, 1.4, 4, 1.2, 0.85);
      break;
    case 'brim':
      m.box(s, 0, 25.4, 0, 15, 0.9, 14.4);
      m.pair(s, 7.4, 25.9, 0, 1.2, 0.9, 10, 1.08);
      m.box(s, 0, 26.3, 0.2, 9, 1.4, 8.6, 0.92);
      m.box('leather', 0, 26.3, 0.2, 9.4, 1, 9, 0.8);
      m.box(s, 0, 27.6, 0.2, 7.8, 1.9, 7.4, 1.04);
      m.box('cloth', 4.9, 26.6, 1.4, 0.7, 3.8, 1.4);
      m.box('cloth', 5, 30, 1.9, 0.6, 1.2, 1, 0.85);
      break;
    case 'toque':
      m.box(s, 0, 25.2, 0.2, 9.4, 2, 8.8, 0.9);
      m.box(s, 0, 27.1, 0.2, 8.4, 3, 7.8);
      m.box(s, 0, 30, 0.2, 10.4, 2.2, 9.6, 1.02);
      m.box(s, -0.8, 32, 0.6, 7, 1.2, 6.4, 1.06);
      m.pair(s, 3, 30.1, -4.8, 2, 1.8, 0.6, 0.94);
      break;
    case 'band':
      m.box(s, 0, 24.4, 0.05, 10.5, 1.3, 9.9);
      m.box(s, 0, 24.1, -4.9, 2, 1.9, 0.7, 1.2);
      m.part('hair2', 'head', 1, 25, 5);
      m.box(s, 1.6, 20.6, 5.3, 1.2, 4.6, 0.6, 0.92);
      m.box(s, -0.2, 21.6, 5.3, 1.2, 3.6, 0.6, 0.8);
      break;
    case 'circlet':
      m.box(s, 0, 24.5, 0.05, 10.3, 0.9, 9.7);
      m.box(s, 0, 25.2, -4.55, 3.2, 1.1, 0.9, 1.1);
      m.box('spark', 0, 24.5, -5, 1.3, 1.6, 0.6, 1, 1.3);
      m.pair(s, 2.6, 25.3, -4.5, 0.8, 0.8, 0.8);
      break;
    case 'goggles':
      m.box('leather', 0, 24.5, 0.1, 9.7, 1.3, 9);
      m.pair('metal', 2.2, 24, -4.5, 3.2, 2.6, 0.9, 0.85);
      m.pair(s, 2.2, 24.5, -4.95, 2.1, 1.6, 0.5, 1.1, 0.35);
      m.box('metal', 0, 25, -4.6, 1.2, 0.7, 0.6);
      break;
    case 'cap':
      m.box(s, 0, 25.2, 0.4, 9.8, 2.2, 9);
      m.box(s, 0.6, 27.2, 0.8, 8, 1.2, 7.4, 1.1);
      m.box(s, 0, 25, -5, 7.4, 0.8, 2.6, 0.85);
      m.box('metal', -2.8, 26, -4.3, 1.6, 1.6, 0.5, 1.2);
      m.box('cloth', 4.6, 26.4, 1.6, 0.7, 5, 1.8);
      m.box('cloth', 4.6, 30.6, 2.6, 0.6, 1.6, 1.4, 0.9);
      break;
    case 'bandana':
      m.box(s, 0, 24.4, 0.2, 9.7, 2.6, 9);
      m.box(s, 0, 26.8, 0.4, 8, 0.8, 7.4, 1.1);
      m.box(s, 1.4, 22, 5, 1.8, 2.8, 0.8, 0.9);
      m.box(s, -0.6, 22.8, 5, 1.4, 2, 0.8, 0.78);
      break;
    default:
      break;
  }
}

// ------------------------------------------------------------------------------------------- torso

function addTorsoBase(m: ModelBuilder, o: Outfit, d: BodyDims): void {
  const { W } = d;
  m.part('torso', null, 0, HIP - 0.4, 0);
  m.box('secondary', 0, 8.6, 0, W - 0.3, 2.4, 4.6, 0.92);
  m.box('skin', 0, 17.4, 0.1, 3.4, 1.4, 3.2, 0.9);
  m.box('primary', 0, 11, 0, W - 0.8, 3.2, 4.6, 0.95);
  m.box('primary', 0, 13.9, 0, W, 4.1, 5.2);
}

function addBelt(m: ModelBuilder, o: Outfit, d: BodyDims): void {
  const { W } = d;
  m.part('torso');
  if (o.belt === 'sash') {
    const sash = o === OUTFITS.runeweaver ? 'secondary' : 'accent';
    m.box(sash, 0, 9.9, 0, W + 0.9, 2.4, 5.9);
    m.box(sash, 0, 10.8, 0, W + 1.1, 0.6, 6.1, 0.8);
    m.box(sash, -W / 2 + 1.6, 9.9, -3.1, 2.2, 2.2, 0.8, 1.12);
    skirt(m, 'F').box(sash, -W / 2 + 1.9, 4.4, -3.5, 1.4, 5.8, 0.5, 0.95).box(sash, -W / 2 + 3.3, 5.8, -3.5, 1.2, 4.4, 0.5, 0.82);
    return;
  }
  m.box('leather', 0, 10, 0, W + 0.6, 1.5, 5.6, 0.85);
  m.box('accent', 0, 9.8, -2.95, 2, 1.9, 0.5);
  m.box('leather', 0, 10.25, -3.05, 1, 1, 0.5, 0.6);
  switch (o.belt) {
    case 'pouches':
      m.box('leather', -W / 2 + 1, 8.2, -3, 2.2, 2.3, 1.3, 1.15);
      m.box('leather', -W / 2 + 1, 9.7, -3.2, 2.4, 0.9, 1.4, 0.8);
      m.box('leather', W / 2 + 0.6, 8, 0.6, 1.3, 2.6, 2.6, 1.1);
      m.box('accent', W / 2 + 1.3, 9, 0.6, 0.3, 0.7, 0.7);
      break;
    case 'tools':
      m.box('leather', W / 2 + 0.7, 7, 0.4, 1.2, 3, 3, 1.1);
      m.box('metal', W / 2 + 0.8, 10, -0.4, 0.7, 2.4, 0.8);
      m.box('metal', W / 2 + 0.8, 10, 1.2, 0.8, 1.6, 1.4, 0.8);
      m.box('hilt', -W / 2 - 0.6, 5.6, 0.4, 0.8, 5.2, 0.8);
      m.box('metal', -W / 2 - 0.6, 5, 0.4, 1.3, 1.6, 2.8, 0.85);
      break;
    case 'vials':
      for (const [i, slot] of (['spark', 'accent', 'lip'] as const).entries()) {
        m.box('white', -W / 2 + 1.1 + i * 1.7, 9.6, -3.3, 1, 1.1, 1);
        m.box(slot, -W / 2 + 1.1 + i * 1.7, 8, -3.3, 1.3, 1.8, 1.2, 1.1, slot === 'spark' ? 0.6 : 0);
      }
      break;
    case 'keys':
      m.box('accent', W / 2 - 1.4, 8.6, -3.1, 1.8, 0.5, 0.5);
      m.box('metal', W / 2 - 2, 6.6, -3.1, 0.5, 2.1, 0.4);
      m.box('accent', W / 2 - 1, 7, -3.1, 0.5, 1.7, 0.4, 0.9);
      m.box('leather', -W / 2 - 0.4, 7.4, 0.4, 1.2, 2.8, 2.4, 1.1);
      break;
    case 'ladle':
      m.box('metal', -W / 2 - 0.5, 6.4, -0.6, 0.6, 4.4, 0.6);
      m.box('metal', -W / 2 - 0.7, 5.2, -0.8, 1.4, 1.4, 1.8, 0.9);
      m.box('cloth', W / 2 + 0.3, 6.4, 0, 0.7, 4, 2.6, 1.02);
      break;
    case 'purse':
      m.box('leather', W / 2 + 0.6, 7.4, -0.4, 1.6, 2.6, 2.4, 1.2);
      m.box('accent', W / 2 + 0.7, 9.4, -0.4, 1.8, 0.6, 1.2);
      break;
    default:
      break;
  }
}

function addChest(m: ModelBuilder, o: Outfit, d: BodyDims): void {
  const { W } = d;
  m.part('torso');
  switch (o.shirt) {
    case 'plate':
      // Layered plates: breastplate with a keel, belly lames and a gorget.
      m.box('metal', 0, 13.7, -0.1, W + 0.5, 3.8, 5.8);
      m.box('metal', 0, 14.3, -3.1, W - 2.2, 2.8, 0.6, 1.1);
      m.box('metal', 0, 13.9, -3.3, 1, 3.4, 0.6, 1.2);
      m.box('metal', 0, 12.4, -0.1, W, 1.4, 5.4, 0.86);
      m.box('metal', 0, 11.3, -0.1, W - 0.4, 1.2, 5.2, 0.74);
      m.box('metal', 0, 17.2, 0, 6, 1.4, 5.2, 0.92);
      m.box('accent', 0, 17, -2.75, 6.4, 0.5, 0.4);
      m.pair('accent', W / 2 - 1, 16.4, -3.05, 0.8, 0.8, 0.4, 1.1);
      break;
    case 'jerkin':
      m.box('leather', 0, 11.4, 0, W + 0.4, 6.2, 5.6, 1.12);
      m.box('primary', 0, 11.4, -2.72, 2.4, 6.4, 0.5, 1.08);
      for (let i = 0; i < 3; i++) m.box('cloth', 0, 12.3 + i * 1.6, -3, 2, 0.4, 0.3, 0.85);
      m.box('leather', 0, 13.2, -2.85, W + 0.5, 0.5, 0.3, 0.7);
      m.pair('leather', W / 2 - 0.9, 16.6, 0, 1.8, 1.2, 5.8, 0.85);
      m.box('primary', 0, 8.2, 0, W + 0.7, 2.2, 5.5, 0.9);
      break;
    case 'robe':
      m.box('primary', 0, 11, 0, W + 0.5, 6.8, 5.6);
      m.box('secondary', 0, 11.2, -2.9, 2.6, 6.6, 0.4, 1.05);
      m.pair('accent', 1.6, 11.2, -3, 0.5, 6.6, 0.4);
      m.box('primary', 0, 8.4, 0, W + 1, 2.8, 5.8, 0.94);
      m.pair('primary', W / 2 + 0.3, 3.4, 0, 1, 6.2, 4.6, 0.88);
      skirt(m, 'F').box('primary', 0, 2.2, -2.9, W + 1.4, 8.6, 0.9, 0.96).box('secondary', 0, 2.6, -3.4, 2.6, 8, 0.4)
        .box('accent', 0, 2.2, -3.05, W + 1.6, 0.8, 1.1).pair('accent', 1.6, 3, -3.5, 0.5, 7.6, 0.4);
      skirt(m, 'B').box('primary', 0, 2.2, 2.9, W + 1.4, 8.6, 0.9, 0.9).box('accent', 0, 2.2, 3.05, W + 1.6, 0.8, 1.1, 0.9);
      m.part('torso');
      break;
    case 'wraps':
      // Bands wound across the chest at two angles.
      for (let i = 0; i < 5; i++) m.box(i % 2 ? 'secondary' : 'primary', i % 2 ? 0.2 : -0.2, 11.3 + i * 1.3, 0, W + (i % 2 ? 0.7 : 0.4), 1.35, i % 2 ? 5.9 : 5.6, i % 2 ? 0.9 : 1.15);
      m.box('leather', -1.6, 11.4, -3.1, 1.3, 2.6, 0.5);
      m.box('leather', -0.2, 13.6, -3.15, 1.3, 2.4, 0.5);
      m.box('leather', 1.2, 15.6, -3.2, 1.3, 2.2, 0.5);
      m.box('metal', -0.2, 14.2, -3.5, 0.9, 1.1, 0.4);
      m.box('primary', 0, 8, 0, W + 0.6, 2.4, 5.4, 0.85);
      skirt(m, 'F').box('primary', -1.4, 4.6, -2.9, 4, 6, 0.6, 0.9).box('accent', -1.4, 4.6, -3, 4.2, 0.6, 0.7);
      skirt(m, 'B').box('primary', 0.6, 3.6, 2.9, 5.6, 7, 0.6, 0.82).box('accent', 0.6, 3.6, 3, 5.8, 0.6, 0.7, 0.9);
      m.part('torso');
      break;
    case 'vest':
      m.box('cloth', 0, 11.4, -2.6, 3, 6.6, 0.5);
      m.box('cloth', 0, 17, 0, 4.8, 0.9, 4.6);
      m.pair('primary', W / 4 + 1, 11.2, -2.75, W / 2 - 1.4, 6.6, 0.5, 1.1);
      m.pair('primary', W / 2 - 1.3, 12.2, -3.05, 1.8, 1.5, 0.4, 0.85);
      m.box('primary', 0, 8.4, 0, W + 0.5, 2.2, 5.5, 0.9);
      for (let i = 0; i < 3; i++) m.box('accent', 0.7, 12.2 + i * 1.7, -2.95, 0.6, 0.6, 0.3);
      break;
    default:
      m.box('primary', 0, 8, 0, W + 0.5, 2.6, 5.4, 0.92);
      m.box('primary', 0, 8, 0, W + 0.7, 0.6, 5.6, 0.72);
      m.box('cloth', 0, 15.8, -2.65, 2.4, 2, 0.3);
      m.box('leather', 0, 16, -2.85, 1.2, 0.35, 0.2);
      break;
  }
  if (o.tabard) {
    m.box(o.tabard, 0, 11.4, -3.5, W - 4.2, 5.4, 0.4);
    m.box('accent', 0, 13.2, -3.75, 2, 2, 0.3);
    m.box('accent', 0, 12.6, -3.7, 1, 3.2, 0.3, 0.9);
    skirt(m, 'F').box(o.tabard, 0, 3.6, -3.3, W - 3.4, 6.8, 0.5).box('accent', 0, 3.6, -3.4, W - 3.2, 0.7, 0.6);
    skirt(m, 'B').box(o.tabard, 0, 3.6, 3.1, W - 2.6, 6.8, 0.5, 0.85).box('accent', 0, 3.6, 3.2, W - 2.4, 0.7, 0.6, 0.85);
    m.part('torso');
  }
  if (o.apron) {
    m.box(o.apron, 0, 11, -3, W - 1.6, 5.2, 0.5, 1.04);
    m.pair(o.apron, W / 2 - 1.7, 16, -2.8, 0.9, 1.9, 0.5, 0.85);
    m.box(o.apron, 0, 11.2, 0, W + 1, 0.8, 5.9, 0.75);
    skirt(m, 'F').box(o.apron, 0, 4, -3.2, W + 0.2, 6.8, 0.6).box(o.apron, 0, 4, -3.3, W + 0.4, 0.8, 0.7, 0.8)
      .box(o.apron, 1.2, 6.4, -3.6, 3.6, 2.4, 0.4, 0.86).box(o.apron, 1.2, 8.4, -3.7, 3.8, 0.5, 0.4, 1.1);
    m.part('torso');
  }
  if (o.collar) {
    m.box(o.collar, 0, 17.1, 0.1, W - 1.4, 1, 6);
    m.box(o.collar, 0, 17.4, 2.7, W - 2.4, 1.7, 0.7, 0.9);
  }
  if (o.gem) {
    m.box('accent', 0, 14.4, -3.4, 2.6, 2.6, 0.5);
    m.box('spark', 0, 14.9, -3.75, 1.6, 1.6, 0.5, 1, 1.4);
  }
}

function addNeckAndBack(m: ModelBuilder, o: Outfit, d: BodyDims): void {
  const { W } = d;
  m.part('torso');
  if (o.scarf) {
    m.box(o.scarf, 0, 16.7, 0, 7.6, 1.9, 6.8);
    m.box(o.scarf, 0.4, 17.4, -0.2, 8, 0.7, 7, 0.82);
    m.part('scarf', 'torso', 1.8, 17.2, 3);
    m.box(o.scarf, 2, 12, 3.6, 2.2, 5.6, 0.8, 0.95);
    m.box(o.scarf, 2, 11, 3.6, 2.2, 1.1, 0.8, 0.7);
    m.box(o.scarf, 0.1, 13.6, 3.5, 1.7, 3.8, 0.7, 0.82);
    m.part('torso');
  }
  if (o.cape) {
    const c = o.cape;
    m.box(c, 0, 16.7, 0.6, W + 3, 1.5, 6.2, 1.08);
    m.pair(c, W / 2 + 1.2, 14.8, 0.6, 1.2, 2.2, 5.6, 0.92);
    m.box('accent', -2.6, 16.6, -3, 1.6, 1.6, 0.6);
    m.part('cape', 'torso', 0, 17.2, 3.2);
    m.box(c, 0, 10.4, 3.6, W + 2.4, 7, 0.8, 0.94);
    m.pair(c, 2.4, 10.4, 4.05, 1.2, 6.6, 0.4, 0.8);
    m.part('cape2', 'cape', 0, 10.6, 3.6);
    m.box(c, 0, 4, 3.7, W + 3, 6.8, 0.8, 0.86);
    m.pair(c, 2.8, 4.4, 4.15, 1.3, 6.2, 0.4, 0.74);
    m.box('accent', 0, 4, 3.75, W + 3.1, 0.7, 1, 0.85);
    m.part('torso');
  }
  switch (o.pack) {
    case 'quiver':
      m.box('leather', 2.2, 10.6, 5.1, 3, 8.4, 2.6);
      m.box('accent', 2.2, 17.6, 5.1, 3.4, 1, 3);
      m.box('accent', 2.2, 11.6, 5.1, 3.3, 0.8, 2.9, 0.85);
      m.box('hilt', 1.4, 18.6, 4.8, 0.5, 2, 0.5);
      m.box('cloth', 1.4, 20.2, 4.8, 1, 1.6, 0.4);
      m.box('hilt', 2.8, 18.6, 5.5, 0.5, 2.8, 0.5);
      m.box('accent', 2.8, 21, 5.5, 0.4, 1.7, 1);
      m.box('hilt', 2.6, 18.6, 4.4, 0.5, 1.4, 0.5);
      m.box('white', 2.6, 19.6, 4.4, 1, 1.5, 0.4);
      m.box('leather', -0.8, 12.6, -2.95, 1.2, 4.4, 0.4, 0.75);
      break;
    case 'backpack':
      m.box('leather', 0, 10.8, 4.6, 7.4, 6.4, 3.6);
      m.box('leather', 0, 15.6, 4.8, 7.8, 2, 4.2, 1.2);
      m.box('accent', 0, 14.6, 6.9, 1.2, 1.6, 0.4);
      break;
    case 'satchel':
      m.box('leather', -W / 2 - 1.2, 7.2, 1, 2, 4, 4.4);
      m.box('leather', -W / 2 - 1.4, 9.4, 1, 2.2, 2, 4.6, 1.18);
      m.box('accent', -W / 2 - 2.5, 8.8, 1, 0.3, 1, 1);
      m.box('leather', -W / 2 + 0.9, 11.2, -3.1, 1.2, 3, 0.4, 0.8);
      m.box('leather', -0.6, 13.4, -3.15, 1.3, 2.4, 0.4, 0.8);
      m.box('leather', 1.6, 15.4, -3.2, 1.4, 2.2, 0.4, 0.8);
      break;
    case 'bedroll':
      m.box('leather', 0, 11, 5.4, 7, 6, 3);
      m.box('leather', 0, 15.4, 5.6, 7.4, 1.8, 3.4, 1.18);
      m.box('cloth', 0, 17.2, 5.4, 11, 2.8, 2.8, 0.92);
      m.pair('leather', 3, 17, 5.4, 0.9, 3.2, 3.1, 0.8);
      m.pair('cloth', 5.6, 17.8, 5.4, 0.4, 1.6, 1.6, 0.7);
      break;
    default:
      break;
  }
}

// -------------------------------------------------------------------------------------------- limbs

function addLegs(m: ModelBuilder, o: Outfit, d: BodyDims, dressed: boolean): void {
  for (const [side, s] of SIDES) {
    const x = side * d.lx;
    m.part(`leg${s}`, null, x, HIP, 0);
    m.box('secondary', x, 4.9, 0, d.lw, 5.8, 4.4);
    m.box('secondary', x + side * (d.lw / 2 - 0.2), 5.2, 0, 0.5, 4.8, 1.2, 0.78);
    m.part(`shin${s}`, `leg${s}`, x, KNEE, 0.2);
    m.box('secondary', x, 2, 0.1, d.lw - 0.3, 3.7, 4, 0.94);
    if (!dressed) continue;
    if (o.kneepads) {
      m.box(o.kneepads, x, 4.6, -2, d.lw - 0.2, 2.2, 1.2);
      m.box(o.kneepads, x, 5.2, -2.7, d.lw - 1.8, 1, 0.5, 1.18);
    }
    if (o.shirt === 'jerkin' && side > 0) {
      m.part('legR').box('leather', x, 7.2, 0, d.lw + 0.3, 0.9, 4.8, 0.8);
      m.box('leather', x + d.lw / 2 + 0.4, 5.4, 0.2, 0.8, 3.4, 1.6, 1.1);
      m.box('metal', x + d.lw / 2 + 0.4, 8.7, 0.2, 0.6, 1.3, 0.7, 0.9);
    }
  }
}

function addFeet(m: ModelBuilder, o: Outfit, d: BodyDims): void {
  for (const [side, s] of SIDES) {
    const x = side * d.lx;
    m.part(`shin${s}`);
    const w = d.lw + 0.3;
    m.box('boots', x, 0.5, -0.8, w, 1.9, 6);
    m.box('boots', x, 0, -0.8, w + 0.3, 0.6, 6.3, 0.62);
    m.box('boots', x, 2.2, 0.1, w, 1.4, 4.5, 0.95);
    m.box('boots', x, 1.3, -3.4, w - 0.6, 1, 1.2, 1.25);
    switch (o.shoes) {
      case 'greaves':
        m.box('metal', x, 1.2, -3, w + 0.3, 1.4, 2.2, 0.92);
        m.box('metal', x, 2.3, -1.9, w - 0.4, 2.6, 0.9);
        m.box('metal', x, 2.5, 0.1, w + 0.2, 1, 4.7, 0.8);
        break;
      case 'tall':
        m.box('boots', x, 3.4, 0.1, w, 1.3, 4.5);
        m.box('leather', x, 4.4, 0.1, w + 0.5, 0.9, 5, 1.2);
        m.box('accent', x + side * (w / 2 + 0.1), 2.4, 0.1, 0.4, 0.8, 0.9);
        break;
      case 'wrapped':
        m.box('cloth', x, 2.6, 0.1, w + 0.1, 0.7, 4.6, 0.72);
        m.box('cloth', x, 3.7, 0.1, w - 0.1, 0.7, 4.4, 0.78);
        m.box('cloth', x, 4.7, 0.1, w, 0.6, 4.5, 0.7);
        break;
      case 'shoes':
        m.box('accent', x, 1.6, -2.9, 1.4, 1, 0.8, 0.9);
        break;
      default:
        m.box('leather', x, 3.3, 0.1, w + 0.4, 0.8, 4.9, 1.1);
        break;
    }
  }
}

function addArms(m: ModelBuilder, o: Outfit, d: BodyDims, dressed: boolean): void {
  const { aw } = d;
  const robe = o.shirt === 'robe';
  const sleeve = dressed && o.sleeveless ? 'skin' : 'primary';
  for (const [side, s] of SIDES) {
    const x = side * d.ax;
    m.part(`arm${s}`, 'torso', side * (d.ax - 0.4), SHOULDER, 0);
    m.box(sleeve, x, ELBOW - 0.2, 0, aw, 5.2, aw + 0.7, 0.98);
    if (sleeve === 'primary') {
      m.box('primary', x, 16.4, 0, aw + 0.3, 1.5, aw + 1.2, 1.08);
      m.box('primary', x, 14, 0, aw + 0.2, 0.5, aw + 0.9, 0.82);
    } else m.box('primary', x, 16.2, 0, aw + 0.4, 1.7, aw + 1.2, 1.05);
    m.part(`fore${s}`, `arm${s}`, x, ELBOW, 0.1);
    m.box(sleeve === 'primary' && !robe ? 'primary' : 'skin', x, 9, 0, aw - 0.2, 3.9, aw + 0.4, 0.94);
    // Hand: palm, a thumb towards the body and a row of fingers.
    const hand = dressed && o.gloves ? o.gloves : 'skin';
    m.box(hand, x, 7.4, -0.1, aw - 0.1, 1.9, aw + 0.4, 1.02);
    m.box(hand, x, 6.5, -0.2, aw - 0.3, 1.1, aw, 0.9);
    m.box(hand, x - side * (aw / 2 - 0.4), 7.3, -aw / 2 - 0.4, 0.9, 1.5, 0.9, 0.96);
    if (!dressed) continue;
    if (robe) {
      m.box('primary', x, 9.6, 0.1, aw + 1.4, 3.2, aw + 2.2, 0.96);
      m.box('accent', x, 9.3, 0.1, aw + 1.7, 0.8, aw + 2.5);
    } else if (sleeve === 'primary') m.box('cloth', x, 9, 0, aw + 0.2, 0.8, aw + 0.8, 0.95);
    if (o.gloves) m.box(o.gloves, x, 9, 0, aw + 0.5, 1.3, aw + 1.1, 0.85);
    if (o.bracers) {
      m.box(o.bracers, x, 9.3, 0, aw + 0.4, 2.9, aw + 0.9, 1.05);
      m.box('accent', x, 9.9, 0, aw + 0.6, 0.4, aw + 1.1, 0.85);
      m.box('accent', x, 11.2, 0, aw + 0.6, 0.4, aw + 1.1, 0.85);
    }
    if (o.pauldrons) {
      m.part(`arm${s}`);
      const p = o.pauldrons;
      m.box(p, x + side * 0.4, 16.2, 0, aw + 1.8, 2.2, aw + 2.8);
      m.box(p, x + side * 0.7, 15, 0, aw + 1.4, 1.3, aw + 2.3, 0.86);
      m.box(p, x + side * 0.9, 13.9, 0, aw + 0.9, 1.2, aw + 1.8, 0.74);
      m.box(p, x + side * 0.3, 18.2, 0, aw, 0.6, aw + 1.4, 1.12);
      if (p === 'metal') m.box('accent', x + side * (aw / 2 + 1.35), 16.2, 0, 0.4, 0.7, aw + 2.9);
    }
  }
}

function buildHumanoidDef(key: string, outfit: string, hair: number, build: number, worn: WornLook): ModelDef {
  const o = OUTFITS[outfit] as Outfit;
  const W = TORSO_WIDTH[build] as number;
  const aw = ARM_WIDTH[build] as number;
  const d: BodyDims = { W, aw, ax: W / 2 + aw / 2 + 0.1, lw: W / 2 - 0.4, lx: W / 4 };
  const m = new ModelBuilder(key, 'humanoid', HUMANOID_VOXEL).colors(HUMANOID_SLOTS).colors({ hilt: 0x7a5434, spark: 0x8fe8ff });
  declareWornColors(m, worn);

  addLegs(m, o, d, !worn.legs);
  if (worn.legs) addWornLegs(m, worn.legs, d);
  if (worn.feet) addWornFeet(m, worn.feet, d);
  else addFeet(m, o, d);

  addTorsoBase(m, o, d);
  if (worn.chest) addWornChest(m, worn.chest, d);
  else addChest(m, o, d);
  addNeckAndBack(m, worn.chest ? { ...o, scarf: worn.chest.family === 'cloth' ? null : o.scarf } : o, d);
  if (!worn.chest) addBelt(m, o, d);

  const face = worn.head && o.mask ? { ...o, mask: null } : o;
  addFace(m, face);
  const outfitCovers = o.headgear === 'hood' || o.headgear === 'helmet' || o.headgear === 'toque' || o.headgear === 'bandana' || o.headgear === 'cap' || o.headgear === 'brim';
  addHair(m, hair, worn.head ? wornHeadCoversHair(worn.head) : outfitCovers, !!face.mask);
  if (worn.head) addWornHead(m, worn.head);
  else addHeadgear(m, o);

  addArms(m, o, d, !worn.chest);
  if (worn.chest) addWornArms(m, worn.chest, d);
  addTrinkets(m, worn, d);

  const handY = 8;
  m.anchor('handR', 'foreR', d.ax, handY, -0.5, -Math.PI / 2, 0, 0);
  m.anchor('handL', 'foreL', -d.ax, handY, -0.5, -Math.PI / 2, 0, 0);
  m.anchor('shieldL', 'foreL', -d.ax - aw / 2 - 1, 10.4, 0, 0, Math.PI / 2, 0);
  m.anchor('above', null, 0, 33.4, 0.8, 0.42, 0, 0);
  m.anchor('under', null, 0, 0, 0);
  m.anim({ stride: 2.5, swing: 0.62, bob: 0.5, runSpeed: 8.6, legH: HIP, centerY: 14, halfW: W / 2 });
  return m.build();
}

/** Model definitions kept around. Beyond this the oldest are forgotten; they rebuild on demand. */
const CACHE_LIMIT = 512;
const cache = new Map<string, ModelDef>();

const wrap = (n: number, count: number): number => (((Math.floor(n) || 0) % count) + count) % count;

/**
 * The humanoid model for a look. Definitions are memoized by a key that spells out the look
 * ('humanoid/<outfit>/<hair>/<build>' plus '/<worn signature>' when armour is worn), so equal looks
 * share geometry and different looks never do.
 */
export function humanoidModel(look: HumanoidLook): ModelDef {
  const outfit = OUTFITS[look.outfit] ? look.outfit : 'villager';
  const hair = wrap(look.hairStyle, HAIR_STYLE_COUNT);
  const build = wrap(look.build, BUILD_COUNT);
  const worn = look.worn ?? NO_GEAR;
  const sig = wornSignature(worn);
  const key = `humanoid/${outfit}/${hair}/${build}${sig ? `/${sig}` : ''}`;
  let def = cache.get(key);
  if (!def) {
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
    cache.set(key, (def = buildHumanoidDef(key, outfit, hair, build, worn)));
  }
  return def;
}
