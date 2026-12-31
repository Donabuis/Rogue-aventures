/**
 * Static models: held weapons and tools, item drops, projectiles, attachments and fallbacks.
 * Held items are authored with the grip at the origin and the business end towards +Y; their -Z
 * side is the one that faces forward when the arm points at a target.
 */
import {
  type ArmorSlot, GLINT_RARITY, type HeldLook, type WornPiece, gearPalette, heldSignature, metalPalette, mixColor, pieceSignature, rarityColor,
} from './equipment';
import { ModelBuilder, type ModelDef } from './voxel';

const ITEM_VOXEL = 0.09;
const STEEL = 0xc8ced6;
const WOOD = 0x7a5434;
const GOLD = 0xd9a441;

/**
 * How a held item sits on the character: in the fist, in the fist but carried upright (polearms),
 * in the bow hand, or strapped to the forearm.
 */
export type ItemHold = 'grip' | 'pole' | 'bow' | 'shield';

const item = (name: string, colors: Record<string, number> = {}): ModelBuilder =>
  new ModelBuilder(`item:${name}`, 'static', ITEM_VOXEL).colors({ main: STEEL, hilt: WOOD, accent: GOLD, ...colors }).part('item');

// ------------------------------------------------------------------------- weapons, shields and tools

/** What a weapon builder draws from: the tier picks shapes, `glow` lights the 'spark' boxes. */
interface Forge {
  m: ModelBuilder;
  tier: number;
  glow: number;
  /** Unique items carry an extra ornament. */
  unique: boolean;
  /** Place the rarity glint, a small lit stud. Does nothing below rare. */
  stud: (x: number, y: number, z: number, size?: number) => void;
}

/** A straight blade from y0 upwards: body, lighter bevel down the middle, stepped tip, lit edges on the high tiers. */
function blade(f: Forge, y0: number, len: number, w: number, d: number): void {
  const { m, tier, glow } = f;
  const top = y0 + len;
  m.box('main', 0, y0, 0, w, len, d);
  m.box('light', 0, y0 + 0.4, 0, w * 0.34, len - 1, d + 0.14);
  m.box('main', 0, top, 0, w * 0.68, w * 0.5, d, 1.04).box('light', 0, top + w * 0.5, 0, w * 0.34, w * 0.4, d);
  if (tier === 0) m.box('dark', w * 0.42, y0 + len * 0.55, 0, w * 0.3, 0.6, d + 0.1);
  if (tier === 3) m.box('accent', 0, y0, 0, w + 0.24, 0.7, d + 0.2).box('accent', 0, y0 + 1.2, 0, w * 0.5, 0.5, d + 0.24);
  if (glow > 0) {
    m.pair('spark', w / 2 + 0.08, y0 + 0.8, 0, 0.26, len - 1.2, d * 0.7, 1, glow);
    if (tier === 4) m.box('spark', 0, y0 + 1, 0, w * 0.2, len * 0.5, d + 0.24, 1, glow);
    if (tier === 5) {
      // Flame-cut shoulders.
      m.pair('main', w / 2 + 0.3, y0 + len * 0.2, 0, 0.6, 1, d, 1.05).pair('main', w / 2 + 0.3, y0 + len * 0.55, 0, 0.5, 0.9, d, 1.05);
      m.box('spark', 0, y0 + 0.8, 0, w * 0.22, 1.2, d + 0.26, 1, glow);
    }
    if (tier === 6) {
      // Notched, with a splinter of void at the back.
      m.box('dark', w / 2 + 0.36, y0 + len * 0.3, 0, 0.7, len * 0.22, d * 0.9, 1.3);
      m.box('dark', -w / 2 - 0.36, y0 + len * 0.62, 0, 0.7, len * 0.2, d * 0.9, 1.3);
      for (let i = 0; i < 3; i++) m.box('spark', 0, y0 + 1.2 + i * len * 0.24, 0, w * 0.4, 0.5, d + 0.26, 1, glow);
    }
  }
}

function guard(f: Forge, y: number, w: number): void {
  const { m, tier } = f;
  m.box('accent', 0, y, 0, w, 0.7, 1.15);
  if (tier >= 1) m.pair('accent', w / 2, y + 0.1, 0, 0.7, 1, 1.35, 1.12);
  if (tier >= 3) m.pair('accent', w / 2 + 0.2, y + 0.9, 0, 0.55, 0.8, 0.9);
  if (tier === 6) m.pair('dark', w / 2 + 0.4, y - 0.8, 0, 0.6, 1, 0.8, 1.4);
}

/** Grip wrapped in bands, from y0 to y1, with a pommel below. */
function grip(f: Forge, y0: number, y1: number, r = 0.8): void {
  const { m, glow } = f;
  m.box('hilt', 0, y0, 0, r, y1 - y0, r);
  for (let y = y0 + 0.35; y < y1 - 0.2; y += 0.8) m.box('hilt', 0, y, 0, r + 0.12, 0.35, r + 0.12, 0.7);
  m.box('accent', 0, y0 - 0.8, 0, r + 0.45, 0.85, r + 0.45);
  if (glow > 0) m.box('spark', 0, y0 - 1.1, 0, r * 0.7, 0.45, r * 0.7, 1, glow);
}

const sword = (f: Forge): void => {
  grip(f, -0.9, 1.2);
  guard(f, 1.2, 3.2 + f.tier * 0.14);
  blade(f, 1.9, 7.8 + f.tier * 0.3, 1.4 + (f.tier % 3) * 0.12, 0.5);
  f.stud(0, 1.05, -0.62);
  if (f.unique) f.m.pair('accent', 1.2, 2, 0, 0.8, 1.6, 0.8, 1.1);
};

const greatsword = (f: Forge): void => {
  grip(f, -2.6, 1.6, 0.9);
  guard(f, 1.6, 4.8 + f.tier * 0.18);
  f.m.box('accent', 0, 2.4, 0, 2.1, 1.3, 0.95, 0.85);
  blade(f, 2.6, 11.8 + f.tier * 0.35, 2.2 + (f.tier % 3) * 0.16, 0.6);
  f.stud(0, 1.55, -0.72, 0.9);
  if (f.unique) {
    f.m.pair('spark', 2.1, 2.7, 0, 0.7, 2.6, 0.6, 1, f.glow);
    f.m.pair('accent', 2.9, 2.6, 0, 0.7, 1.6, 0.8, 1.1);
  }
};

const axe = (f: Forge): void => {
  const { m, tier, glow } = f;
  m.box('hilt', 0, -2.6, 0, 0.85, 11, 0.85).box('hilt', 0, -1.2, 0, 1, 2.4, 1, 0.7).box('accent', 0, -3, 0, 1.2, 0.7, 1.2);
  m.box('dark', 0, 5.4, -0.2, 1.1, 3.6, 1.5);
  m.box('main', 0, 5.7, -1.6, 0.7, 3, 2.4).box('main', 0, 5, -3, 0.6, 4.4, 1.1, 1.05).box('light', 0, 4.5, -3.75, 0.45, 5.4, 0.6);
  if (tier < 3) m.box('main', 0, 6.3, 1.2, 0.7, 1.9, 1.4, 0.88);
  else {
    // Twin-bitted from silver up.
    m.box('main', 0, 5.8, 1.7, 0.7, 2.8, 2, 0.95).box('light', 0, 5.1, 2.9, 0.45, 4.2, 0.6);
    m.box('accent', 0, 6.6, -0.2, 1.3, 1.2, 1.7);
  }
  m.box('accent', 0, 8.6, 0, 1.1, 0.9, 1.1);
  if (glow > 0) m.box('spark', 0, 4.8, -4.05, 0.3, 4.8, 0.25, 1, glow).box('spark', 0, 6.3, -2, 0.85, 1.6, 0.5, 1, glow);
  if (tier === 6 || f.unique) m.box('dark', 0, 9.4, -0.2, 0.7, 1.8, 0.7, 1.4).box('main', 0, 3.6, -3.4, 0.5, 1.2, 0.8, 0.9);
  f.stud(0.45, 6.7, -0.2);
};

const mace = (f: Forge): void => {
  const { m, tier, glow } = f;
  m.box('hilt', 0, -2.4, 0, 0.9, 9, 0.9).box('hilt', 0, -1.2, 0, 1.05, 2.4, 1.05, 0.7).box('accent', 0, -2.8, 0, 1.3, 0.7, 1.3);
  m.box('accent', 0, 5.8, 0, 1.6, 0.7, 1.6).box('main', 0, 6.4, 0, 2.2, 3.2, 2.2);
  const flange = 3.4 + tier * 0.14;
  m.box('light', 0, 6.7, 0, flange, 2.5, 0.7).box('light', 0, 6.7, 0, 0.7, 2.5, flange);
  m.box('main', 0, 7.2, 0, flange + 0.7, 1.4, 0.55).box('main', 0, 7.2, 0, 0.55, 1.4, flange + 0.7);
  m.box('accent', 0, 9.5, 0, 1.3, 0.8, 1.3);
  if (tier >= 3) m.box('main', 0, 10.2, 0, 0.8, 1.1, 0.8, 1.1);
  if (glow > 0) for (const s of [-1, 1]) m.box('spark', s * 0.95, 7.3, -s * 0.95, 0.8, 1.2, 0.8, 1, glow).box('spark', s * 0.95, 7.3, s * 0.95, 0.8, 1.2, 0.8, 1, glow);
  if (f.unique) m.box('spark', 0, 10.4, 0, 0.7, 1.4, 0.7, 1, f.glow);
  f.stud(0, 6, -0.9);
};

const dagger = (f: Forge): void => {
  grip(f, -0.9, 1, 0.7);
  guard(f, 1, 2 + f.tier * 0.1);
  blade(f, 1.6, 3.8 + f.tier * 0.22, 1.1, 0.42);
  f.stud(0, 0.95, -0.62, 0.6);
  if (f.unique) f.m.box('accent', 0.9, 2.2, 0, 0.6, 1.2, 0.5, 1.1);
};

const spear = (f: Forge): void => {
  const { m, tier, glow } = f;
  m.box('hilt', 0, -7, 0, 0.7, 19.2, 0.7).box('hilt', 0, -1.4, 0, 0.86, 3, 0.86, 0.65).box('accent', 0, -7.5, 0, 0.95, 1, 0.95);
  m.box('accent', 0, 11, 0, 1.2, 1.1, 1.2);
  m.box('main', 0, 12, 0, 1.5 + tier * 0.06, 2.6 + tier * 0.16, 0.5).box('light', 0, 12.1, 0, 0.5, 3, 0.62);
  m.box('main', 0, 14.5 + tier * 0.16, 0, 0.9, 1.3, 0.5, 1.06).box('light', 0, 15.7 + tier * 0.16, 0, 0.45, 0.8, 0.45);
  if (tier >= 2) m.pair('main', 1.1, 11.6, 0, 0.7, 1.4, 0.45, 0.9);
  if (tier >= 3) m.pair('accent', 1.5, 12.6, 0, 0.45, 1.3, 0.45);
  if (glow > 0) m.pair('spark', 0.95, 12.6, 0, 0.24, 2, 0.4, 1, glow).box('spark', 0, 10.4, 0, 0.9, 0.5, 0.9, 1, glow);
  // A streamer below the head.
  m.box('dark', 0, 9.2, 0.6, 0.35, 1.9, 0.9, 1.2).box('dark', 0, 8, 1, 0.3, 1.6, 0.7);
  if (f.unique) m.pair('spark', 1.9, 13.4, 0, 0.5, 2, 0.4, 1, f.glow);
  f.stud(0, 11.2, -0.65, 0.6);
};

const bow = (f: Forge): void => {
  const { m, tier, glow } = f;
  m.box('hilt', 0, -1.4, -0.8, 0.95, 2.8, 0.95).box('accent', 0, 1.3, -0.75, 1.05, 0.5, 1.05).box('accent', 0, -1.8, -0.75, 1.05, 0.5, 1.05);
  const metal = tier >= 3 ? 'main' : 'wood';
  for (const s of [-1, 1]) {
    const y = (lo: number, hi: number): number => (s > 0 ? lo : -hi);
    m.box('wood', 0, y(1.6, 4.2), -0.5, 0.75, 2.6, 0.8).box(metal, 0, y(4, 6.4), 0.1, 0.7, 2.4, 0.7, 0.95).box(metal, 0, y(6.2, 7.8), 0.8, 0.6, 1.6, 0.6, 0.9);
    m.box('main', 0, y(3.7, 4.4), -0.25, 0.95, 0.7, 1).box('accent', 0, y(7.4, 8.4), 1.1, 0.7, 1, 0.7);
    if (tier >= 2) m.box('main', 0, y(5, 6.4), -0.35, 0.4, 1.4, 0.5, 1.05);
    if (tier >= 4) m.box('spark', 0, y(4.6, 6.4), 0.5, 0.35, 1.8, 0.3, 1, glow).box('main', 0, y(8.2, 9.2), 0.8, 0.5, 1, 0.5, 1.05);
    if (tier === 6 || f.unique) m.box('dark', 0, y(5.6, 6.8), -0.7, 0.45, 1.2, 0.6, 1.4);
  }
  m.box('string', 0, -7.9, 1.35, 0.18, 15.8, 0.18, 1, glow > 0 ? 0.7 : 0);
  f.stud(0, 0, -1.4, 0.6);
};

const crossbow = (f: Forge): void => {
  const { m, tier, glow } = f;
  m.box('hilt', 0, -0.5, -1.4, 1.1, 1.2, 7.4).box('hilt', 0, -2.1, 1.1, 0.9, 1.7, 1.2, 0.85).box('hilt', 0, -0.9, 2.6, 1.2, 1.8, 1.6, 0.92);
  m.box('dark', 0, 0.65, -1.6, 0.6, 0.3, 6.4).box('accent', 0, -0.6, -4.9, 1.6, 1.5, 0.9);
  m.box(tier >= 3 ? 'main' : 'wood', 0, 0, -4.7, 7.2, 0.7, 0.9).pair('main', 3.9, 0, -4.2, 0.9, 0.75, 1.3).pair('accent', 4.5, 0, -3.5, 0.6, 0.9, 0.8);
  m.pair('string', 2.2, 0.35, -2.6, 4.2, 0.18, 0.18).box('hilt', 0, 0.8, -2.8, 0.3, 0.3, 4.6, 1.3).box('light', 0, 0.75, -5.4, 0.55, 0.45, 0.9);
  m.box('accent', 0, -1.4, -0.4, 0.35, 0.9, 0.9);
  if (glow > 0) m.pair('spark', 2.4, 0.7, -4.75, 2.6, 0.25, 0.35, 1, glow).box('spark', 0, 0.9, -4.8, 0.6, 0.5, 0.6, 1, glow);
  if (f.unique) m.box('accent', 0, 0.9, 0.4, 0.8, 0.9, 1.6, 1.1);
  f.stud(0.62, -0.1, 0.4, 0.6);
};

/** The focus of a staff or wand floats between prongs; its cut depends on the tier. */
function focus(f: Forge, y: number, size: number): void {
  const { m, tier } = f;
  const g = f.glow > 0 ? f.glow : 0.45;
  m.box('spark', 0, y, 0, size, size * 1.15, size, 1, g).box('spark', 0, y + size * 1.15, 0, size * 0.5, size * 0.5, size * 0.5, 1, g + 0.3);
  m.box('spark', 0, y - size * 0.35, 0, size * 0.5, size * 0.4, size * 0.5, 1, g * 0.8);
  if (tier >= 5) m.pair('spark', size * 0.85, y + size * 0.35, 0, size * 0.32, size * 0.55, size * 0.32, 1, g);
  if (tier === 6) m.box('dark', 0, y + size * 0.4, 0, size * 1.2, size * 0.3, size * 1.2, 1.5);
}

const staff = (f: Forge): void => {
  const { m, tier } = f;
  m.box('hilt', 0, -7.5, 0, 0.85, 16.2, 0.85).box('hilt', 0, -1.2, 0, 1, 2.8, 1, 0.65).box('accent', 0, -7.9, 0, 1.1, 0.9, 1.1);
  m.box('accent', 0, 5.6, 0, 1.1, 0.5, 1.1).box('main', 0, 8.2, 0, 1.6, 0.9, 1.6);
  const reach = 1.3 + tier * 0.1;
  m.pair('main', reach, 8.7, 0, 0.6, 2.2 + tier * 0.2, 0.7).pair('light', reach - 0.25, 10.8 + tier * 0.2, 0, 0.5, 0.9, 0.55);
  if (tier >= 2) m.box('main', 0, 8.7, reach, 0.7, 2, 0.6, 0.9).box('main', 0, 8.7, -reach, 0.7, 1.4, 0.6, 0.9);
  if (tier >= 3) m.pair('accent', reach + 0.5, 10.2, 0, 0.6, 1.4, 0.6);
  focus(f, 9.8, 1.45 + tier * 0.06);
  if (f.unique) m.pair('spark', reach + 1.2, 12, 0, 0.6, 0.9, 0.6, 1, f.glow);
  f.stud(0, 8.4, -0.95, 0.6);
};

const wand = (f: Forge): void => {
  const { m, tier } = f;
  grip(f, -1.4, 0.8, 0.65);
  m.box('hilt', 0, 0.8, 0, 0.6, 3.6, 0.6, 1.08).box('accent', 0, 0.7, 0, 0.95, 0.5, 0.95).box('main', 0, 4.2, 0, 1.1, 0.6, 1.1);
  if (tier >= 2) m.pair('main', 0.75, 4.6, 0, 0.4, 1.4, 0.5);
  focus(f, 4.9, 1.05);
  if (f.unique) m.box('accent', 0.7, 3, 0, 0.9, 0.9, 0.3).box('accent', 1.1, 3.7, 0, 0.7, 1.1, 0.3, 1.1);
  f.stud(0, 0.7, -0.6, 0.5);
};

const shield = (f: Forge): void => {
  const { m, tier, glow } = f;
  const wooden = tier <= 1;
  const face = wooden ? 'wood' : 'main';
  const h = tier >= 5 ? 1 : 0;
  // A heater shield: broad at the top, stepping to a point.
  m.box(face, 0, -2.4, -0.4, 6.2, 6.4 + h, 0.7).box(face, 0, -3.8, -0.4, 4.6, 1.5, 0.7, 0.94).box(face, 0, -5, -0.4, 2.8, 1.3, 0.7, 0.88).box(face, 0, -5.8, -0.4, 1.2, 0.9, 0.7, 0.84);
  if (wooden) for (const x of [-1.6, 0, 1.6]) m.box('wood', x, -2.4, -0.42, 0.25, 6.4, 0.74, 0.6);
  m.box('main', 0, 3.7 + h, -0.45, 6.8, 0.8, 1).pair('main', 3.2, -2.6, -0.45, 0.7, 6.6 + h, 0.95, 0.94).pair('main', 2.4, -4, -0.45, 0.8, 1.5, 0.95, 0.88).pair('main', 1.4, -5.2, -0.45, 1, 1.3, 0.95, 0.84);
  m.box('accent', 0, -0.9, -0.95, 2.4, 2.4, 0.5).box('light', 0, -0.4, -1.3, 1.4, 1.4, 0.5);
  if (tier >= 2) m.box('accent', 0, -4.6, -0.85, 0.8, 8, 0.3).box('accent', 0, 0, -0.85, 5.6, 0.7, 0.3);
  if (tier >= 3) m.pair('accent', 2.1, 2.4, -0.9, 1, 1, 0.35).pair('light', 2.9, 4.3 + h, -0.45, 0.8, 0.8, 0.9);
  if (glow > 0) m.box('spark', 0, -0.1, -1.55, 0.9, 0.9, 0.4, 1, glow).pair('spark', 2.55, -2.2, -0.88, 0.3, 5.4, 0.25, 1, glow);
  if (tier >= 5) m.box('light', 0, 4.4 + h, -0.45, 1.6, 1.4, 0.9).pair('spark', 1.5, 0.95, -0.95, 1, 0.3, 0.2, 1, glow);
  if (f.unique) m.pair('accent', 1.5, -2.6, -0.92, 0.5, 5, 0.35).box('spark', 0, 2, -0.95, 2.4, 0.35, 0.3, 1, f.glow);
  m.box('hilt', 0, -0.8, 0.3, 1, 2, 0.8);
  f.stud(0, 2.9, -1, 0.8);
};

const tome = (f: Forge): void => {
  const { m, tier, glow } = f;
  m.box('main', 0, -1, -0.55, 3.8, 4.8, 0.3).box('main', 0, -1, 0.55, 3.8, 4.8, 0.3, 0.92).box('dark', -1.75, -1, 0, 0.4, 4.8, 1.4);
  m.box('pages', 0.15, -0.75, 0, 3.4, 4.3, 0.85).box('pages', 0.25, -0.8, 0, 3.4, 0.4, 0.6, 0.8);
  for (const y of [-1.05, 3.1]) m.box('accent', 1.6, y, 0, 0.7, 0.75, 1.55);
  m.box('accent', 0.2, 0.6, -0.75, 1.7, 1.7, 0.2).box('spark', 0.2, 1, -0.88, 0.9, 0.9, 0.2, 1, glow > 0 ? glow : 0.3);
  if (tier >= 2) m.box('accent', -1.8, 0, 0, 0.5, 0.4, 1.5).box('accent', -1.8, 2.3, 0, 0.5, 0.4, 1.5);
  if (tier >= 3) m.box('accent', 1.9, 1.1, 0, 0.35, 0.8, 1.6);
  if (glow > 0) m.pair('spark', 1.2, 4.2, 0, 0.5, 0.5, 0.5, 1, glow).box('spark', 0.2, 4.7, 0, 0.6, 0.6, 0.6, 1, glow);
  m.box('dark', 0.8, -2, 0, 0.4, 1.2, 0.2, 1.4);
  if (f.unique) m.box('spark', 0.2, 2.7, -0.76, 2.2, 0.25, 0.2, 1, f.glow).box('spark', 0.2, 0.05, -0.76, 2.2, 0.25, 0.2, 1, f.glow);
  f.stud(-1.2, 3.2, -0.75, 0.5);
};

const haft = (f: Forge, y0: number, y1: number): void => {
  f.m.box('hilt', 0, y0, 0, 0.85, y1 - y0, 0.85).box('hilt', 0, y0 + 0.8, 0, 1, 2.2, 1, 0.68).box('dark', 0, y0 - 0.3, 0, 1.05, 0.6, 1.05);
};

const pickaxe = (f: Forge): void => {
  const { m, glow } = f;
  haft(f, -2.6, 8.2);
  m.box('dark', 0, 6.9, 0, 1.3, 1.9, 1.5).box('main', 0, 7.2, 0, 0.9, 1.3, 6.2).box('light', 0, 8.3, 0, 0.6, 0.35, 5.4);
  for (const s of [-1, 1]) m.box('main', 0, 6.5, s * 3.5, 0.8, 1.3, 1.2, 0.95).box('light', 0, 5.6, s * 4.3, 0.55, 1.3, 0.8);
  if (glow > 0) for (const s of [-1, 1]) m.box('spark', 0, 5.4, s * 4.75, 0.35, 1, 0.3, 1, glow);
};

const hatchet = (f: Forge): void => {
  const { m, glow } = f;
  haft(f, -2, 6.4);
  m.box('dark', 0, 4, -0.1, 1.1, 2.6, 1.3).box('main', 0, 4.2, -1.4, 0.65, 2.3, 1.9).box('light', 0, 3.6, -2.6, 0.5, 3.5, 0.8).box('main', 0, 4.5, 0.9, 0.7, 1.4, 0.8, 0.85);
  if (glow > 0) m.box('spark', 0, 3.8, -3.1, 0.3, 3, 0.25, 1, glow);
};

const shovel = (f: Forge): void => {
  const { m, glow } = f;
  haft(f, -3, 6.8);
  m.box('hilt', 0, -3.8, 0, 2.2, 0.7, 0.85).box('dark', 0, 6, 0, 1.2, 1.2, 1.1).box('main', 0, 6.8, 0, 2.8, 3, 0.5).box('light', 0, 6.9, 0, 0.8, 2.6, 0.66);
  m.box('main', 0, 9.8, 0, 1.9, 0.9, 0.5, 1.06).box('light', 0, 10.6, 0, 1, 0.6, 0.45);
  if (glow > 0) m.pair('spark', 1.45, 7, 0, 0.25, 2.6, 0.4, 1, glow);
};

const sickle = (f: Forge): void => {
  const { m, glow } = f;
  haft(f, -1.6, 3);
  m.box('dark', 0, 2.8, 0, 1.1, 0.9, 1.1).box('main', 0, 3.4, -1, 0.5, 1, 2.8).box('main', 0, 4.2, -2.7, 0.5, 3, 1);
  m.box('main', 0, 7, -1.9, 0.5, 0.9, 1.8, 1.05).box('light', 0, 7.5, -0.6, 0.5, 0.7, 1.1).box('light', 0, 4.4, -2.1, 0.3, 2.6, 0.3);
  if (glow > 0) m.box('spark', 0, 4.4, -1.9, 0.25, 2.6, 0.2, 1, glow);
};

const FORGED: Record<string, (f: Forge) => void> = {
  sword, greatsword, axe, mace, dagger, spear, bow, crossbow, staff, wand, shield, tome, pickaxe, hatchet, shovel, sickle,
};
/** Woods of the hafts by tier, from raw ash to void-stained. */
const HAFT = [0x7d6142, 0x7a5434, 0x5f4530, 0x4f3a30, 0x2c4a58, 0x6e3a20, 0x2a2140];

function forge(key: string, look: HeldLook): ModelDef {
  const p = metalPalette(look.tier, look.tint);
  const rare = look.rarity >= GLINT_RARITY;
  const m = new ModelBuilder(key, 'static', ITEM_VOXEL).colors({
    main: p.main, hilt: HAFT[look.tier] as number, accent: look.tier < 2 && look.tint < 0 ? mixColor(p.main, 0x8a6a3a, 0.5) : p.trim, light: p.light, dark: p.dark, spark: p.spark,
  });
  if (look.type === 'bow' || look.type === 'crossbow') m.colors({ wood: mixColor(HAFT[look.tier] as number, 0xffffff, 0.08), string: p.glow > 0 ? p.spark : 0xe8e4d6 });
  if (look.type === 'shield') m.colors({ wood: 0x8a6238 });
  if (look.type === 'tome') m.colors({ pages: 0xf0ead6 });
  if (rare) m.colors({ rare: rarityColor(look.rarity) });
  m.part('item');
  (FORGED[look.type] as (f: Forge) => void)({
    m, tier: look.tier, glow: p.glow, unique: look.tint >= 0,
    stud: (x, y, z, size = 0.75) => {
      if (rare) m.box('rare', x, y, z, size, size, 0.35, 1, 1.5);
    },
  });
  return m.build();
}

/** The look the untiered 'item:<type>' models are drawn with. */
const BASE_TIER = 2;
const forgedModels = new Map<string, ModelDef>();

/** Model of a tiered weapon, shield, tome or tool: 'item:<type>/<tier>' plus its rarity glint and unique tint. */
export function forgedItemModel(look: HeldLook): ModelDef | null {
  if (!FORGED[look.type]) return null;
  const key = `item:${heldSignature(look)}`;
  let def = forgedModels.get(key);
  if (!def) forgedModels.set(key, (def = forge(key, look)));
  return def;
}

/** The plain model of a weapon type: iron, with the colour slots every item has. */
const plain = (type: string): (() => ModelDef) => () => forge(`item:${type}`, { type, tier: BASE_TIER, rarity: 0, tint: -1 });

// ------------------------------------------------------------------------------- armour lying around

/** A loose armour piece in the colours of its tier, as dropped loot. */
export function armorDropModel(slot: ArmorSlot, piece: WornPiece): ModelDef {
  const key = `item:${slot}/${pieceSignature(piece)}`;
  let def = forgedModels.get(key);
  if (def) return def;
  const p = gearPalette(piece.family, piece.tier, piece.tint);
  const m = new ModelBuilder(key, 'static', ITEM_VOXEL).colors({ main: p.main, dark: p.dark, light: p.light, accent: p.trim, spark: p.spark }).part('item');
  const soft = piece.family !== 'plate';
  switch (slot) {
    case 'head':
      m.box('main', 0, 0.6, 0, 4.8, 2.2, 4.8).box('light', 0, 2.7, 0, 3.6, 0.8, 3.6).box('main', 0, -2, 1.6, 4.8, 2.7, 1.6, 0.92).pair('main', 2, -2, -0.2, 0.8, 2.7, 3.6, 0.95);
      m.box('accent', 0, 0.4, -2.5, 5, 0.8, 0.5).box(soft ? 'main' : 'accent', 0, 3.3, 0.4, 0.8, 1.2, 3.4).box('dark', 0, -2.3, 0.6, 5, 0.6, 4);
      break;
    case 'chest':
      m.box('main', 0, -2.4, 0, 4.6, 5, 2.6).pair('main', 3, 0.4, 0, 1.8, 2.2, 3, 0.94).pair('light', 3, 2.4, 0, 1.4, 0.5, 2.4).box('light', 0, 0.2, -1.45, 3, 2, 0.4);
      m.box('accent', 0, -2.6, 0, 4.8, 0.8, 2.8).box('dark', 0, 2.4, 0, 2.2, 0.6, 2.2).box('accent', 0, -0.4, -1.55, 0.7, 2.8, 0.4);
      break;
    case 'legs':
      m.box('accent', 0, 1.6, 0, 4.6, 0.9, 2.4).box('main', 0, 0.2, 0, 4.4, 1.6, 2.2).pair('main', 1.25, -3, 0, 1.9, 3.4, 2.1).pair('light', 1.25, -1.4, -1.1, 1.4, 1.1, 0.4).pair('dark', 1.25, -3.3, 0, 2, 0.6, 2.2);
      break;
    default:
      m.pair('main', 1.4, -1.2, 0.6, 2, 3, 2).pair('main', 1.4, -1.8, -0.2, 2, 1.5, 3.8).pair('dark', 1.4, -2.2, -0.2, 2.2, 0.5, 4).pair('accent', 1.4, 1.4, 0.6, 2.3, 0.7, 2.3).pair('light', 1.4, -1.4, -1.8, 1.5, 0.9, 0.9);
      break;
  }
  if (p.glow > 0) m.box('spark', 0, slot === 'legs' ? 1.8 : 0.3, slot === 'head' ? -2.7 : -1.8, 1, 0.8, 0.4, 1, p.glow);
  forgedModels.set(key, (def = m.build()));
  return def;
}

const torch = (): ModelDef => item('torch', { main: 0xff9a2a, core: 0xffe58a, accent: 0x2e2620 })
  .box('hilt', 0, -2, 0, 0.9, 7, 0.9).box('hilt', 0, -0.8, 0, 1.05, 2, 1.05, 0.7).box('accent', 0, 4.6, 0, 1.5, 1.7, 1.5).box('main', 0, 6.2, 0, 1.8, 1.8, 1.8, 1, 1.3)
  .box('core', 0, 6.5, 0, 1.95, 0.9, 1.95, 1, 1.6).box('core', 0.1, 7.9, 0, 1, 1.3, 1, 1, 1.6).box('main', -0.3, 9, 0.2, 0.7, 1, 0.7, 1, 1.2).build();

const generic = (): ModelDef => item('generic', { main: 0xb08a5a })
  .box('main', 0, -1.6, 0, 3.4, 3, 3.2).box('main', 0, -1.9, 0, 2.8, 0.5, 2.6, 0.8).box('main', 0, 1.4, 0, 2.2, 0.8, 2.2, 0.9).box('accent', 0, 2, 0, 1.5, 0.5, 1.5)
  .box('hilt', 0, 2.5, 0, 2.4, 0.6, 0.7).box('main', 0, 2.5, 0, 1.2, 0.9, 1.4, 1.1).box('accent', 0.6, -0.4, -1.7, 1, 1, 0.3).build();

const potion = (): ModelDef => item('potion', { main: 0xd0425a, glass: 0xd8eef2 })
  .box('main', 0, -1.5, 0, 3.1, 2, 3.1, 1, 0.35).box('main', 0, -2, 0, 2.3, 0.6, 2.3, 0.85, 0.2).box('glass', 0, 0.5, 0, 3.1, 0.6, 3.1).box('glass', 0, 1.1, 0, 2.2, 0.6, 2.2)
  .box('glass', 0, 1.6, 0, 1.1, 1.3, 1.1, 0.95).box('hilt', 0, 2.8, 0, 1.4, 0.9, 1.4).box('accent', 0, 1.7, 0, 1.4, 0.4, 1.4).box('glass', -0.95, -0.9, -1.6, 0.5, 1.3, 0.2, 1.1)
  .box('main', 0.5, -0.4, -1.65, 0.6, 0.6, 0.2, 1.3, 0.8).build();

const food = (): ModelDef => item('food', { main: 0xc2703a, bone: 0xf0e8d8 })
  .box('main', 0, -1.4, 0, 3.2, 2.6, 2.8).box('main', 0, -1.8, 0, 2.2, 0.6, 2, 0.8).box('main', 0, 1.1, 0, 2.4, 1, 2.2, 0.92).box('main', -0.7, 0.2, -1.1, 1.2, 0.8, 0.9, 1.25)
  .box('bone', 0, 2, 0, 0.8, 1.9, 0.8).box('bone', 0.45, 3.6, 0, 0.8, 0.9, 0.9).box('bone', -0.45, 3.4, 0, 0.8, 0.9, 0.9, 0.95).box('accent', -0.8, -0.7, -1.5, 1, 0.5, 0.3)
  .box('accent', 0.7, -0.1, -1.5, 0.8, 0.5, 0.3).build();

const material = (): ModelDef => item('material', { main: 0x9aa2ac })
  .box('main', 0, -1.5, 0, 3.4, 1.4, 2.6).box('main', -0.3, -0.2, 0.1, 2.7, 0.9, 2, 1.1).box('main', 1, -0.3, 0.3, 1.5, 1.8, 1.5, 0.94).box('main', 1, 1.4, 0.3, 1, 0.6, 1, 1.18)
  .box('accent', -1, 0.6, -0.5, 0.8, 0.7, 0.8, 1.05).box('main', -1.5, -1.6, 0.9, 1.2, 1, 1.2, 0.85).build();

const block = (): ModelDef => item('block', { main: 0x8a8f98 })
  .box('main', 0, -2, 0, 4, 4, 4).box('main', 0, 1.5, 0, 4.2, 0.7, 4.2, 1.12).box('main', -1, -0.8, 0, 1.4, 1.2, 4.14, 0.86).box('main', 0, -1.6, 0.8, 4.14, 1, 1.4, 0.9)
  .box('accent', 0, 2, 0, 1.2, 0.3, 1.2).build();

const coin = (): ModelDef => item('coin', { main: 0xf0c040 })
  .box('main', 0, -1.6, 0, 3.4, 3.2, 0.5).box('main', 0, -2, 0, 2.2, 4, 0.5, 0.96).box('main', 0, -1.2, 0, 2.2, 2.4, 0.7, 0.8).box('accent', 0, -0.8, 0, 0.7, 1.6, 0.95, 1.3)
  .box('accent', 0, -0.35, 0, 1.6, 0.7, 0.95, 1.3).build();

const gem = (): ModelDef => item('gem', { main: 0x6fe0ff })
  .box('main', 0, -0.8, 0, 3, 1.5, 3, 1, 0.55).box('main', 0, 0.7, 0, 2, 0.8, 2, 1.2, 0.8).box('main', 0, -1.7, 0, 2, 0.9, 2, 0.85, 0.45).box('main', 0, -2.5, 0, 1, 0.9, 1, 0.75, 0.4)
  .box('accent', 0, 1.5, 0, 0.9, 0.3, 0.9, 1.4, 0.8).build();

const key = (): ModelDef => item('key', { main: 0xe0b848 })
  .box('main', 0, 3.2, 0, 2.8, 0.7, 0.7).box('main', 0, 1.2, 0, 2.8, 0.7, 0.7).pair('main', 1.1, 1.2, 0, 0.7, 2.7, 0.7).box('accent', 0, 1.9, 0, 1, 1.3, 0.5, 1.2)
  .box('main', 0, -3, 0, 0.8, 4.4, 0.6).box('accent', 0, 0.6, 0, 1.2, 0.5, 0.9).box('main', 0.9, -3, 0, 1, 0.7, 0.6).box('main', 0.8, -1.7, 0, 0.8, 0.7, 0.6).build();

const scroll = (): ModelDef => item('scroll', { main: 0xf0e6c8 })
  .box('main', 0, -0.9, 0, 4.4, 1.7, 1.7).box('main', 0, -1.3, -0.5, 4.2, 0.6, 1.4, 0.88).pair('hilt', 2.4, -1.1, 0, 0.6, 2.1, 2.1).pair('accent', 3, -0.5, 0, 0.7, 0.9, 0.9)
  .box('accent', 0, -1, 0, 0.8, 1.9, 1.9, 0.9).box('accent', 0, -0.5, -1, 1.2, 1, 0.3, 1.25).build();

const ring = (): ModelDef => item('ring', { main: 0xe0b848, gem: 0xd0425a })
  .box('main', 0, -1.9, 0, 2.2, 0.7, 0.9).box('main', 0, 0.9, 0, 2.2, 0.7, 0.9).pair('main', 1.35, -1.3, 0, 0.7, 2.4, 0.9).box('accent', 0, 1.4, 0, 1.7, 0.6, 1.4)
  .box('gem', 0, 1.9, 0, 1.2, 1, 1.1, 1, 0.9).box('gem', 0, 2.8, 0, 0.6, 0.4, 0.6, 1.3, 1).build();

const amulet = (): ModelDef => item('amulet', { main: 0xe0b848, gem: 0xd0425a })
  .pair('main', 1.7, 0.6, 0, 0.45, 2.6, 0.45).pair('main', 1, -0.3, 0, 1.2, 0.5, 0.45, 0.9).box('main', 0, 3, 0, 3, 0.45, 0.45).box('main', 0, -2.6, 0, 2.2, 2.4, 0.7)
  .box('gem', 0, -2.1, -0.3, 1.2, 1.4, 0.7, 1, 1).build();

const armor = (): ModelDef => item('armor', { main: 0x8a94a6 })
  .box('main', 0, -2.4, 0, 4.6, 5, 2.6).pair('main', 3, 0.4, 0, 1.8, 2.2, 3, 0.94).pair('main', 3, 2.4, 0, 1.4, 0.5, 2.4, 1.12).box('main', 0, 0.2, -1.45, 3, 2, 0.4, 1.12)
  .box('accent', 0, -2.6, 0, 4.8, 0.8, 2.8).box('hilt', 0, 2.4, 0, 2.2, 0.6, 2.2).box('accent', 0, -0.4, -1.55, 0.7, 2.8, 0.4).build();

// ------------------------------------------------------------------------------------- projectiles

const proj = (name: string, colors: Record<string, number>): ModelBuilder =>
  new ModelBuilder(`proj:${name}`, 'static', 0.08).colors(colors).part('proj');

const arrow = (): ModelDef => proj('arrow', { main: STEEL, hilt: 0x9a7448, accent: 0xe8e4d6 })
  .box('hilt', 0, -0.25, 0.4, 0.45, 0.45, 7.6).box('main', 0, -0.2, -3.8, 1.2, 0.35, 1.2).box('main', 0, -0.4, -3.6, 0.4, 0.8, 1.4, 1.05).box('main', 0, -0.2, -4.7, 0.6, 0.35, 0.8, 1.15)
  .box('hilt', 0, -0.35, -2.8, 0.65, 0.65, 0.6, 0.6).box('accent', 0, -0.95, 3.2, 0.2, 1.9, 1.4).box('accent', 0, -0.12, 3.2, 1.9, 0.2, 1.4).box('accent', 0, -0.7, 4.1, 0.2, 1.4, 0.7, 0.85)
  .box('accent', 0, -0.12, 4.1, 1.4, 0.2, 0.7, 0.85).build();

const bolt = (): ModelDef => proj('bolt', { main: STEEL, hilt: 0x5a4632, accent: 0xb04a2a })
  .box('hilt', 0, -0.3, 0.2, 0.6, 0.6, 5).box('main', 0, -0.55, -2.4, 1.1, 1.1, 0.8, 0.85).box('main', 0, -0.4, -3.1, 0.8, 0.8, 0.8).box('main', 0, -0.2, -3.8, 0.4, 0.4, 0.8, 1.15)
  .box('accent', 0, -0.8, 2.2, 0.25, 1.6, 1.2).box('accent', 0, -0.12, 2.2, 1.6, 0.25, 1.2).box('hilt', 0, -0.4, 1.4, 0.8, 0.8, 0.4, 0.6).build();

/** A magic projectile: a white-hot core in a burning shell, trailing embers. */
const orb = (name: string, core: number, main: number, accent: number): (() => ModelDef) => () =>
  proj(name, { core, main, accent }).unlit()
    .box('core', 0, -1.2, -0.5, 2.4, 2.4, 2.8, 1, 2.2).box('main', 0, -1.5, 0.1, 3, 3, 2.4, 1, 1.3).box('main', 0, -2, 0.2, 1.5, 4, 1.5, 1, 1.2).box('main', 0, -0.75, 0.2, 4, 1.5, 1.5, 1, 1.2)
    .box('main', 0.2, -1.1, 1.8, 2.2, 2.2, 1.6, 0.85).box('accent', 0.7, -0.3, 2.9, 1.2, 1.2, 1.4).box('accent', -0.7, 0.2, 3.8, 0.9, 0.9, 1.2).box('accent', 0.2, -1.1, 4.6, 0.8, 0.8, 1)
    .box('accent', -0.4, 0, 5.8, 0.5, 0.5, 0.9).box('core', -0.2, -0.4, 3.2, 0.6, 0.6, 1.2, 0.9, 1.6).build();

const glider = (): ModelDef => {
  const m = new ModelBuilder('attach:glider', 'static', 0.107).colors({ main: 0xe9e4d6, accent: 0xc2453a, hilt: WOOD, dark: 0x4a3524 }).part('glider');
  // Leading spar, keel and the cloth in scalloped panels with stitched ribs between them.
  m.box('hilt', 0, 0, -3.7, 12, 0.7, 0.9);
  m.box('hilt', 0, -0.1, 0.4, 0.7, 0.7, 9);
  m.box('accent', 0, 0.5, -3.9, 1.6, 0.8, 1.6);
  m.box('accent', 0, 0.4, 4.6, 1.2, 0.5, 2.2, 0.9);
  for (const s of [-1, 1]) {
    m.box('hilt', s * 8.6, -0.25, -3.2, 6, 0.6, 0.8);
    m.box('hilt', s * 12.6, -0.6, -2.5, 3, 0.5, 0.7);
    m.box('main', s * 2.2, 0.1, 0.3, 3.8, 0.35, 8.4);
    m.box('accent', s * 5.6, -0.02, 0, 3.2, 0.35, 8);
    m.box('main', s * 8.6, -0.18, -0.2, 3, 0.35, 7.2, 0.97);
    m.box('accent', s * 11.4, -0.4, -0.4, 2.8, 0.35, 5.8, 0.95);
    m.box('main', s * 13.4, -0.62, -0.7, 1.4, 0.35, 4, 0.9);
    for (const [x, len] of [[4, 8.6], [7.1, 7.8], [10, 6.8]] as const) m.box('dark', s * x, -0.3, len / 2 - 3.9, 0.3, 0.9, len);
    m.box('main', s * 2.2, 0, 4.8, 2, 0.3, 1, 0.88);
    m.box('accent', s * 5.6, -0.1, 4.3, 1.8, 0.3, 1, 0.86);
    m.box('hilt', s * 2.6, -4.4, -0.4, 0.45, 4.6, 0.45);
    m.box('dark', s * 2.6, -4.6, -0.4, 1.2, 0.75, 0.75);
  }
  m.box('hilt', 0, -4.5, -0.4, 5.8, 0.5, 0.5);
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
  ...Object.keys(FORGED).map(plain), torch, generic,
  potion, food, material, block, coin, gem, key, scroll, ring, amulet, armor,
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
/** How an item model is held. Tiered keys ('item:bow/3') hold like their plain model. */
export function itemHold(modelKey: string): ItemHold {
  const cut = modelKey.indexOf('/');
  return HOLDS[cut < 0 ? modelKey : modelKey.slice(0, cut)] ?? 'grip';
}

/** How far (radians) an item is tipped up from pointing straight ahead while it is merely carried. */
export const CARRY_ANGLE: Record<ItemHold, number> = { grip: 0.6, pole: 1.3, bow: 0.25, shield: 0 };
