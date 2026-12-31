/**
 * Worn armour on the humanoid body. Three families with their own silhouettes (plate: bulky layered
 * metal, leather: fitted, strapped and studded, cloth: flowing robes and embroidery); each grows
 * more ornate with its tier, and the top tiers carry glowing accents. Colours come from the piece's
 * own slots ('<slot>Main', 'Dark', 'Light', 'Trim', 'Spark' and 'Rare'), so differently tiered
 * pieces mix freely on one character.
 */
import { type BodyDims, CHIN, ELBOW, SIDES, skirt } from './body';
import { type ArmorSlot, GLINT_RARITY, GLOW_TIER, type WornLook, type WornPiece, gearPalette, rarityColor } from './equipment';
import type { ModelBuilder } from './voxel';

const WORN_SLOTS = ['head', 'chest', 'legs', 'feet', 'ring', 'amulet'] as const;
type Tone = 'Main' | 'Dark' | 'Light' | 'Trim' | 'Spark' | 'Rare';

/** Declare the colour slots of everything worn. */
export function declareWornColors(m: ModelBuilder, worn: WornLook): void {
  for (const slot of WORN_SLOTS) {
    const piece = worn[slot];
    if (!piece) continue;
    const p = gearPalette(slot === 'ring' || slot === 'amulet' ? 'plate' : piece.family, piece.tier, piece.tint);
    m.colors({
      [`${slot}Main`]: p.main, [`${slot}Dark`]: p.dark, [`${slot}Light`]: p.light, [`${slot}Trim`]: p.trim, [`${slot}Spark`]: p.spark,
      [`${slot}Rare`]: piece.rarity >= GLINT_RARITY ? rarityColor(piece.rarity) : p.trim,
    });
  }
}

type Paint = (tone: Tone, cx: number, y: number, cz: number, w: number, h: number, d: number, shade?: number) => void;

/** Box painters for one piece: plain and mirrored. Sparks glow on the tiers that do, rare studs always. */
function painter(m: ModelBuilder, slot: ArmorSlot, piece: WornPiece): { box: Paint; pair: Paint; glows: boolean } {
  const glow = gearPalette(piece.family, piece.tier, piece.tint).glow;
  const lit = (tone: Tone): number => (tone === 'Spark' ? glow : tone === 'Rare' && piece.rarity >= GLINT_RARITY ? 1 : 0);
  return {
    box: (tone, cx, y, cz, w, h, d, shade = 1) => {
      // Rarity shows as a small set stone, not as decoration of its own.
      const k = tone === 'Rare' ? 0.7 : 1;
      m.box(`${slot}${tone}`, cx, y, cz, w * k, h * k, d, shade, lit(tone));
    },
    pair: (tone, cx, y, cz, w, h, d, shade = 1) => void m.pair(`${slot}${tone}`, cx, y, cz, w, h, d, shade, lit(tone)),
    glows: glow > 0,
  };
}

/** Full helms and hoods hide the hairstyle; circlets and caps leave it out. */
export const wornHeadCoversHair = (piece: WornPiece): boolean => !(piece.family === 'cloth' && piece.tier >= GLOW_TIER);

// -------------------------------------------------------------------------------------------- head

export function addWornHead(m: ModelBuilder, piece: WornPiece): void {
  m.part('head');
  const { box, pair } = painter(m, 'head', piece);
  const t = piece.tier;
  if (piece.family === 'plate') {
    // Skull, neck guard and cheeks leave the face open; the brow carries the ornament.
    box('Main', 0, 23.9, 0.2, 10, 3, 9.2);
    box('Main', 0, 26.7, 0.4, 8.2, 1.4, 7.4, 1.06);
    box('Main', 0, 18.8, 4.1, 9.8, 5.4, 1.5, 0.94);
    pair('Main', 4.8, 18.8, 0.8, 1.1, 5.4, 6.4, 0.97);
    box('Dark', 0, 18, 0.6, 10.4, 1.1, 8.6);
    if (t >= 1) {
      pair('Main', 4.3, 18.4, -3, 1.6, 5, 1.8, 0.92);
      pair('Dark', 3.6, 18.2, -4, 1.2, 2.2, 1, 1.1);
    }
    box(t >= 3 ? 'Trim' : 'Dark', 0, 23.8, -4.6, 10.4, 1.1, 1);
    if (t === 0) box('Dark', 0, 21.3, -4.5, 1.1, 3, 0.8);
    if (t === 1 || t === 2) {
      box('Light', 0, 27.8, 0.4, 1.5, 1.3, 7);
      box('Light', 0, 21.4, -4.6, 1.1, 3.2, 0.8);
    }
    if (t === 3) {
      box('Trim', 0, 27.8, 0.8, 1.3, 2.4, 7.4);
      pair('Light', 5.5, 24.6, 0.6, 0.9, 3, 3.4);
      pair('Light', 5.7, 27.4, 1.6, 0.8, 1.8, 2.2, 1.05);
    }
    if (t === 4) {
      // A swept star-fin.
      box('Light', 0, 27.8, 0.6, 1.6, 2, 7.6);
      box('Spark', 0, 29.6, 1.8, 1, 1.8, 5.4);
      box('Spark', 0, 31.2, 3.2, 0.9, 1.4, 2.8);
      pair('Spark', 5.3, 25, -1.2, 0.5, 0.9, 4);
    }
    if (t === 5) {
      // A crown of sun rays.
      box('Spark', 0, 27.4, -4, 1.4, 4.4, 1.2);
      pair('Trim', 2.4, 27.2, -3.6, 1.3, 3.2, 1.2);
      pair('Spark', 4.4, 26.6, -2, 1.1, 2.6, 1.2);
      pair('Light', 5.4, 24.4, 0.4, 0.8, 2, 3);
    }
    if (t === 6) {
      // Horns that sweep out and up, tipped with void light.
      pair('Dark', 5.9, 24.6, 0.2, 2.4, 2, 2, 1.3);
      pair('Dark', 7.4, 26, 0.2, 1.6, 3, 1.7, 1.15);
      pair('Spark', 7.7, 28.8, 0, 1, 2, 1.1);
      box('Light', 0, 27.8, 0.6, 1.2, 1.8, 7);
      pair('Spark', 2.4, 25, -5, 2.6, 0.5, 0.5);
    }
    if (piece.rarity) box('Rare', 0, 24.8, -5, 1.3, 1.3, 0.6);
    return;
  }
  if (piece.family === 'leather') {
    // A stitched hood with a hard brow.
    box('Main', 0, 18, 4, 10.2, 8.8, 1.9, 0.94);
    box('Main', 0, 26.2, 0.5, 10.2, 1.7, 9);
    pair('Main', 4.85, 18.2, 0.9, 1.1, 8.2, 7.6, 0.97);
    box('Main', 0, 27.6, 1.4, 6.4, 1, 5.8, 1.08);
    box('Dark', 0, 17.2, 0.4, 10.8, 1.4, 9);
    pair('Light', 4.7, 19, -3.7, 1.3, 6.8, 1.3);
    box('Light', 0, 25.6, -4.1, 9.6, 1.5, 1.4);
    box('Dark', 0, 28.4, 1.4, 0.9, 0.5, 6.4);
    if (t >= 1) {
      box('Trim', 0, 24.6, -4.7, 7.6, 1, 0.6);
      pair('Trim', 5.45, 20, 0.8, 0.3, 0.9, 0.9);
      pair('Trim', 5.45, 23.4, 0.8, 0.3, 0.9, 0.9);
    }
    if (t >= 2) box('Dark', 0, CHIN - 0.7, -0.4, 8.9, 2.4, 8.2);
    if (t === 3) {
      box('Trim', 5.5, 25, 1.6, 0.6, 3, 1.6);
      box('Light', 5.7, 27.6, 2.4, 0.5, 3.6, 1.4, 1.1);
    }
    if (t >= GLOW_TIER) {
      // Stiff ear-like points and lit seams.
      pair('Main', 4, 27.4, 0.6, 1.8, 2.2, 2.4, 1.1);
      pair('Dark', 4.4, 29.4, 1, 1.1, t === 6 ? 2.4 : 1.4, 1.6, 1.2);
      pair('Spark', 5.5, 19.4, -1.2, 0.35, 5.8, 0.6);
      box('Spark', 0, 25.2, -5, 4.4, 0.5, 0.4);
    }
    if (piece.rarity) box('Rare', 0, 26.2, -5, 1.2, 1.2, 0.6);
    return;
  }
  // Cloth.
  if (t >= GLOW_TIER) {
    // The great tiers float a halo over a fine circlet.
    box('Trim', 0, 24.6, 0.1, 9.8, 1.1, 9.1);
    box('Main', 0, 25.4, -4.4, 3.6, 1.6, 0.9);
    box('Spark', 0, 25.7, -4.9, 1.4, 1.6, 0.6);
    pair('Spark', 4.9, 24.8, -1, 0.6, 0.7, 2.4);
    box('Spark', 0, 31.2, -3.4, 4.4, 0.7, 0.9);
    box('Spark', 0, 31.2, 4.2, 4.4, 0.7, 0.9);
    pair('Spark', 3.8, 31.2, 0.4, 0.9, 0.7, 4.4);
    pair('Trim', 2.9, 31.1, -2.5, 1.4, 0.9, 1.4);
    pair('Trim', 2.9, 31.1, 3.3, 1.4, 0.9, 1.4);
    if (t === 5) box('Trim', 0, 32, -3.4, 1, 1.8, 0.8);
    if (t === 6) pair('Spark', 4.6, 32.4, 0.4, 0.8, 1.6, 0.8);
  } else {
    // A soft cowl, pointed from copper up.
    box('Main', 0, 18, 4, 10, 8.6, 1.9, 0.92);
    box('Main', 0, 26, 0.5, 10, 2, 8.8);
    pair('Main', 4.75, 18, 1.1, 1.1, 8.2, 7);
    pair('Trim', 4.6, 18.6, -3.3, 1.3, 7.4, 1.2);
    box('Trim', 0, 25.5, -4, 9.4, 1.4, 1.3);
    box('Dark', 0, 17, 0.4, 11, 1.6, 9);
    if (t >= 1) {
      box('Main', 0, 27.9, 1, 7.4, 1.8, 6.6, 1.05);
      box('Main', 0, 29.6, 2.2, 5, 1.8, 4.4, 1.1);
      box('Main', 0, 30.8, 4, 3, 1.6, 3.2, 0.94);
      box('Trim', 0, 30, 5.8, 1.6, 1.6, 1.4);
    }
    if (t >= 2) box('Light', 0, 27.6, -4, 5, 0.6, 0.6);
    if (t === 3) box('Trim', 0, 26.6, -4.7, 2, 2, 0.6);
  }
  if (piece.rarity) box('Rare', 0, t >= GLOW_TIER ? 27 : 25.7, -4.9, 1.2, 1.2, 0.5);
}

// ------------------------------------------------------------------------------------------- chest

export function addWornChest(m: ModelBuilder, piece: WornPiece, d: BodyDims): void {
  m.part('torso');
  const { box, pair, glows } = painter(m, 'chest', piece);
  const t = piece.tier;
  const { W } = d;
  if (piece.family === 'plate') {
    box('Dark', 0, 9, 0, W + 0.4, 3, 5.4);
    box('Main', 0, 13.7, -0.1, W + 0.8, 3.9, 6);
    box('Light', 0, 14.5, -3.2, W - 2.4, 2.7, 0.7);
    box('Main', 0, 12.3, -0.1, W + 0.2, 1.5, 5.6, 0.88);
    box('Main', 0, 11, -0.1, W - 0.2, 1.4, 5.4, 0.76);
    box('Main', 0, 17.2, 0, 6.4, 1.5, 5.6, 0.94);
    box('Trim', 0, 9.9, 0, W + 0.9, 1.5, 6);
    box('Light', 0, 9.7, -3.1, 2.2, 1.9, 0.6);
    if (t >= 1) box('Light', 0, 13.9, -3.6, 1.1, 3.3, 0.6);
    if (t >= 2) {
      box('Trim', 0, 17, -2.9, 6.8, 0.6, 0.5);
      box('Dark', 0, 13.8, 3, W - 2, 3.4, 0.6);
      pair('Trim', W / 2 - 0.8, 16.6, -3.3, 1, 1, 0.5);
    }
    if (t >= 3) {
      pair('Trim', W / 2 + 0.1, 13.8, -3.2, 0.7, 3.4, 0.5);
      box('Trim', 0, 18.3, 2.4, 7, 1.6, 1.1);
    }
    if (glows) {
      // A lit core with veins running out over the plate.
      box('Dark', 0, 14.3, -3.8, 2.8, 2.8, 0.5);
      box('Spark', 0, 14.8, -4.1, 1.7, 1.7, 0.5);
      pair('Spark', 2.6, 15.4, -3.65, 2, 0.5, 0.4);
      box('Spark', 0, 12.2, -3, 0.5, 2, 0.4);
    }
    if (t >= 5) pair('Light', W / 2 - 0.4, 18.4, 2.2, 1.4, 1.8, 1.4);
    skirt(m, 'F');
    pair('Main', W / 4 + 0.2, 6.8, -3.1, W / 2 - 0.4, 3.6, 0.9, 0.95);
    pair('Dark', W / 4 + 0.2, 6.6, -3.2, W / 2 - 0.2, 0.7, 1.1);
    if (t >= 3) {
      box('Trim', 0, 3.6, -3, 3, 6.8, 0.5);
      box(glows ? 'Spark' : 'Light', 0, 4.6, -3.35, 1, 4, 0.3);
    }
    skirt(m, 'B');
    box('Main', 0, 6.8, 3, W, 3.6, 0.9, 0.85);
    if (piece.rarity) {
      m.part('torso');
      box('Rare', 0, 10, -3.6, 1.1, 1.2, 0.4);
    }
    return;
  }
  if (piece.family === 'leather') {
    box('Main', 0, 11.2, 0, W + 0.4, 6.4, 5.6);
    pair('Light', W / 4 + 0.4, 11.4, -2.9, W / 2 - 1.4, 5.8, 0.4);
    box('Dark', 0, 11.2, -2.85, 1.1, 6.4, 0.5);
    for (let i = 0; i < 3; i++) box('Trim', 0, 12.1 + i * 1.7, -3.1, 1.9, 0.5, 0.4);
    // Crossed straps, a belt with pouches and a hanging hem.
    box('Dark', -W / 2 + 1.6, 11.6, -3.15, 1.4, 2.2, 0.4);
    box('Dark', -W / 2 + 3, 13.4, -3.2, 1.4, 2.2, 0.4);
    box('Dark', -W / 2 + 4.5, 15.2, -3.2, 1.4, 2.2, 0.4);
    box('Dark', 0, 9.9, 0, W + 0.9, 1.6, 6);
    box('Trim', 0, 9.8, -3.1, 1.9, 1.8, 0.5);
    box('Main', 0, 8, 0, W + 0.7, 2.2, 5.7, 0.86);
    box('Main', -W / 2 + 0.8, 8, -3.2, 2.2, 2.3, 1.2, 1.15);
    box('Main', W / 2 + 0.7, 7.8, 0.4, 1.3, 2.6, 2.8, 1.12);
    if (t >= 1) pair('Trim', W / 2 - 1, 15.8, -3.05, 0.8, 0.8, 0.4);
    if (t >= 2) {
      // Fur at the collar.
      box('Light', 0, 16.9, 0.2, W - 0.6, 1.6, 6.4, 1.15);
      box('Light', 0, 18.1, 2.4, W - 2.4, 1, 1.8, 1.25);
    } else box('Dark', 0, 17.2, 0, 5.6, 1, 5);
    if (t >= 3) {
      pair('Trim', W / 2 - 0.7, 11.6, -2.95, 0.6, 5.4, 0.5);
      box('Light', 0, 12, 2.95, W - 2.6, 4.6, 0.5);
    }
    if (glows) {
      pair('Spark', W / 2 - 1.9, 11.8, -3.2, 0.5, 4.8, 0.3);
      box('Spark', 0, 16, -3.4, 1.2, 1.2, 0.4);
    }
    skirt(m, 'F');
    pair('Main', W / 4 + 0.3, 5.8, -3, W / 2 - 0.8, 4.6, 0.6, 0.94);
    pair('Trim', W / 4 + 0.3, 5.8, -3.05, W / 2 - 0.7, 0.6, 0.7, 0.9);
    skirt(m, 'B');
    box('Main', 0, 5.4, 3, W - 0.4, 5, 0.6, 0.82);
    box('Trim', 0, 5.4, 3.05, W - 0.3, 0.6, 0.7, 0.8);
    if (piece.rarity) {
      m.part('torso');
      box('Rare', -W / 2 + 3, 14, -3.55, 1.1, 1.1, 0.4);
    }
    return;
  }
  // Cloth: a layered robe with an embroidered front, wider and longer than anything else.
  box('Main', 0, 10.8, 0, W + 0.6, 7, 5.8);
  box('Light', 0, 11.2, -3, 3, 6.6, 0.4);
  pair('Trim', 1.8, 11.2, -3.1, 0.6, 6.8, 0.4);
  box('Dark', 0, 9.8, 0, W + 1, 1.9, 6.2);
  box('Trim', 0, 10.4, 0, W + 1.2, 0.6, 6.4);
  box('Main', 0, 8, 0, W + 1.2, 2.2, 6, 0.95);
  pair('Main', W / 2 + 0.4, 2.8, 0, 1.1, 6, 4.8, 0.88);
  box('Dark', 0, 17.1, 0, W - 1.6, 1.1, 6.2);
  if (t >= 1) box('Trim', 0, 17.4, 2.9, W - 2, 2, 0.8);
  if (t >= 2) {
    // A shoulder mantle.
    box('Light', 0, 16, 0, W + 1.6, 1.3, 6.8, 0.96);
    box('Trim', 0, 15.6, 0, W + 1.8, 0.6, 7);
  }
  if (t >= 3) {
    box('Trim', 0, 13, -3.5, 2, 2, 0.4);
    box('Spark', 0, 13.4, -3.75, 1.2, 1.2, 0.4);
  }
  if (glows) {
    pair('Spark', 2.9, 11.6, -3.15, 0.45, 4.6, 0.3);
    pair('Spark', W / 2 + 1, 15.1, 0, 0.6, 0.6, 3.4);
  }
  skirt(m, 'F');
  box('Main', 0, 1.6, -3, W + 1.8, 9.2, 0.9, 0.97);
  box('Light', 0, 2, -3.5, 3, 8.6, 0.4);
  pair('Trim', 1.8, 2, -3.6, 0.6, 8.6, 0.4);
  box('Trim', 0, 1.6, -3.1, W + 2, 0.9, 1.2);
  if (glows) for (let i = 0; i < 3; i++) box('Spark', 0, 3 + i * 2.4, -3.85, 1.1, 1.1, 0.3);
  skirt(m, 'B');
  box('Main', 0, 1.6, 3, W + 1.8, 9.2, 0.9, 0.9);
  box('Trim', 0, 1.6, 3.1, W + 2, 0.9, 1.2, 0.9);
  if (piece.rarity) {
    m.part('torso');
    box('Rare', 0, 10, -3.5, 1.2, 1.2, 0.4);
  }
}

export function addWornArms(m: ModelBuilder, piece: WornPiece, d: BodyDims): void {
  const { box, glows } = painter(m, 'chest', piece);
  const t = piece.tier;
  const { aw } = d;
  for (const [side, s] of SIDES) {
    const x = side * d.ax;
    m.part(`arm${s}`);
    if (piece.family === 'plate') {
      box('Dark', x, ELBOW, 0, aw + 0.2, 3, aw + 0.9);
      const g = 0.3 * Math.min(t, 4);
      box('Main', x + side * 0.5, 16.1, 0, aw + 1.9 + g, 2.4, aw + 2.9 + g);
      box('Light', x + side * 0.4, 18.3, 0, aw + 0.2 + g, 0.7, aw + 1.6 + g);
      box('Main', x + side * 0.8, 14.9, 0, aw + 1.4 + g, 1.4, aw + 2.4 + g, 0.88);
      if (t >= 1) box('Main', x + side * 0.9, 13.7, 0, aw + 1 + g, 1.3, aw + 1.9 + g, 0.76);
      if (t >= 2) box('Trim', x + side * (aw / 2 + 1.4 + g / 2), 16.1, 0, 0.5, 0.8, aw + 3 + g);
      if (t === 3) box('Trim', x + side * 1, 18.8, 0, 0.9, 1.4, aw + 1);
      if (t >= 5) box('Light', x + side * 1.6, 18.6, 0, 1.2, 2, 1.8);
      if (t === 6) box('Spark', x + side * 2, 20.4, 0, 0.8, 1.6, 1);
      if (glows) box('Spark', x + side * (aw / 2 + 1.5 + g / 2), 17.2, 0, 0.4, 0.6, aw + 1);
      m.part(`fore${s}`);
      box('Main', x, 9.2, 0, aw + 0.7, 3.2, aw + 1.3);
      box('Light', x + side * (aw / 2 + 0.2), 9.8, 0, 0.6, 2, aw);
      box('Trim', x, 11.9, 0, aw + 1, 0.7, aw + 1.6);
      box('Dark', x, 7.3, -0.1, aw + 0.2, 2.1, aw + 0.7, 1.2);
    } else if (piece.family === 'leather') {
      box('Dark', x, ELBOW, 0, aw + 0.2, 4.4, aw + 0.9, 1.15);
      // One shoulder is armoured more heavily than the other.
      const big = side < 0 && t >= 1 ? 0.8 : 0;
      box('Main', x + side * 0.3, 16, 0, aw + 1.2 + big, 1.9 + big * 0.4, aw + 2 + big);
      box('Main', x + side * 0.5, 14.8, 0, aw + 0.9 + big, 1.3, aw + 1.6 + big, 0.84);
      if (t >= 1) box('Trim', x + side * (aw / 2 + 0.9 + big / 2), 16.5, 0, 0.4, 0.8, 0.8);
      if (t >= 3 && big) box('Trim', x + side * 0.4, 18, 0, aw + 1, 0.5, aw + 1.8);
      if (glows) box('Spark', x + side * (aw / 2 + 1 + big / 2), 15.2, 0, 0.35, 0.6, aw + 0.8);
      m.part(`fore${s}`);
      box('Main', x, 9.1, 0, aw + 0.4, 3.2, aw + 1);
      box('Trim', x, 9.7, 0, aw + 0.6, 0.5, aw + 1.2);
      box('Trim', x, 11.2, 0, aw + 0.6, 0.5, aw + 1.2);
      box('Dark', x, 7.4, -0.1, aw + 0.1, 1.9, aw + 0.6, 1.1);
    } else {
      box('Main', x, ELBOW - 0.4, 0, aw + 0.5, 5.4, aw + 1.2);
      if (t >= 2) box('Light', x + side * 0.4, 16.2, 0, aw + 1.4, 1.6, aw + 2.4, 0.96);
      if (t >= 2) box('Trim', x + side * 0.4, 15.8, 0, aw + 1.6, 0.6, aw + 2.6);
      m.part(`fore${s}`);
      box('Main', x, 9.4, 0.2, aw + 1.8, 3.4, aw + 2.8, 0.97);
      box('Main', x, 8.2, 1, aw + 1.4, 1.6, aw + 1.6, 0.86);
      box('Trim', x, 9.1, 0.2, aw + 2.1, 0.8, aw + 3.1);
      if (glows) box('Spark', x + side * (aw / 2 + 1), 10.4, 0.2, 0.35, 0.7, aw + 1.4);
    }
  }
}

// -------------------------------------------------------------------------------------------- legs

export function addWornLegs(m: ModelBuilder, piece: WornPiece, d: BodyDims): void {
  const { box, glows } = painter(m, 'legs', piece);
  const t = piece.tier;
  for (const [side, s] of SIDES) {
    const x = side * d.lx;
    const w = d.lw;
    m.part(`leg${s}`);
    if (piece.family === 'plate') {
      box('Dark', x, 4.8, 0, w + 0.2, 5.6, 4.6);
      box('Main', x, 6, -0.3, w + 0.4, 3.4, 4.9);
      box('Light', x, 6.6, -2.7, w - 1.4, 2.2, 0.5);
      if (t >= 2) box('Trim', x, 5.8, -0.3, w + 0.5, 0.5, 5);
      if (glows) box('Spark', x + side * (w / 2 + 0.15), 6.4, -0.2, 0.3, 2.4, 0.7);
      m.part(`shin${s}`);
      box('Dark', x, 2.2, 0.1, w - 0.1, 3.4, 4.2);
      box('Main', x, 4.5, -1.9, w, 2.3, 1.6);
      box(t >= 3 ? 'Trim' : 'Light', x, 5.1, -2.8, w - 1.8, 1.1, 0.5);
      if (piece.rarity && side > 0) box('Rare', x, 5.2, -3.1, 0.9, 0.9, 0.4);
    } else if (piece.family === 'leather') {
      box('Main', x, 4.8, 0, w + 0.1, 5.8, 4.6);
      box('Dark', x, 7.4, 0, w + 0.4, 0.9, 4.9);
      box('Light', x, 5.2, -2.3, w - 1.4, 1.8, 0.4);
      if (t >= 1) box('Trim', x + side * (w / 2 + 0.2), 7.5, 0, 0.4, 0.7, 0.8);
      if (side > 0) {
        box('Dark', x + w / 2 + 0.5, 5.4, 0.2, 0.9, 3.2, 1.7, 1.2);
        box('Trim', x + w / 2 + 0.5, 8.5, 0.2, 0.7, 1.5, 0.8);
      }
      if (glows) box('Spark', x, 5.8, -2.55, 0.5, 1.2, 0.3);
      m.part(`shin${s}`);
      box('Main', x, 2, 0.1, w - 0.2, 3.7, 4.1, 0.92);
      if (t >= 2) box('Light', x, 4.4, -1.9, w - 0.3, 2, 1);
      if (piece.rarity && side < 0) box('Rare', x, 5, -2.5, 0.9, 0.9, 0.4);
    } else {
      box('Main', x, 4.6, 0, w + 0.4, 6, 4.9);
      box('Trim', x + side * (w / 2 + 0.2), 5, 0, 0.4, 5.2, 1.2);
      m.part(`shin${s}`);
      box('Main', x, 2.6, 0.1, w + 0.3, 3.2, 4.8, 0.94);
      box('Trim', x, 2.2, 0.1, w - 0.1, 0.8, 4.4);
      if (glows) box('Spark', x, 2.9, -2.4, 1, 0.7, 0.3);
      if (piece.rarity && side > 0) box('Rare', x + w / 2 + 0.3, 3.6, 0, 0.3, 0.9, 0.9);
    }
  }
}

// -------------------------------------------------------------------------------------------- feet

export function addWornFeet(m: ModelBuilder, piece: WornPiece, d: BodyDims): void {
  const { box, glows } = painter(m, 'feet', piece);
  const t = piece.tier;
  for (const [side, s] of SIDES) {
    const x = side * d.lx;
    const w = d.lw + 0.3;
    m.part(`shin${s}`);
    if (piece.family === 'plate') {
      box('Dark', x, 0, -0.7, w + 0.4, 0.7, 6.6, 0.8);
      box('Main', x, 0.6, -0.7, w + 0.1, 1.7, 6);
      box('Light', x, 1.2, -3.2, w - 0.3, 1.4, 1.9);
      box('Main', x, 0.7, -4.2, w - 1.4, 1, 1.2, 0.92);
      box('Main', x, 2.2, 0.1, w + 0.2, 2.4, 4.7, 0.94);
      box('Light', x, 2.3, -2.4, 1.2, 2.6, 0.5);
      box(t >= 2 ? 'Trim' : 'Dark', x, 4.3, 0.1, w + 0.5, 0.7, 5);
      if (glows) box('Spark', x + side * (w / 2 + 0.2), 1.4, -0.6, 0.3, 0.6, 3.6);
      if (t >= 5) box('Light', x + side * (w / 2 + 0.4), 3.2, 1.6, 0.6, 2, 1.6);
    } else if (piece.family === 'leather') {
      box('Dark', x, 0, -0.8, w + 0.3, 0.6, 6.4, 0.75);
      box('Main', x, 0.5, -0.8, w, 1.9, 6);
      box('Main', x, 2.3, 0.1, w, 2.2, 4.5, 0.95);
      box('Light', x, 4.1, 0.1, w + 0.6, 1.1, 5.1);
      box('Dark', x, 2.4, 0.1, w + 0.2, 0.6, 4.7);
      box('Trim', x + side * (w / 2 + 0.1), 2.3, 0.1, 0.4, 0.9, 0.9);
      if (t >= 2) box('Trim', x, 1.4, -3.4, w - 1.2, 1, 1);
      if (glows) {
        // Little wings of light at the heel.
        box('Spark', x + side * (w / 2 + 0.3), 3, 1.8, 0.4, 1.6, 1.6);
        box('Spark', x + side * (w / 2 + 0.3), 4.2, 2.8, 0.4, 1.4, 1);
      }
    } else {
      box('Dark', x, 0, -0.7, w + 0.1, 0.5, 6);
      box('Main', x, 0.4, -0.7, w - 0.1, 1.8, 5.6);
      box('Main', x, 1.2, -3.8, w - 1.4, 1.4, 1.2, 1.1);
      box('Trim', x, 2, 0.2, w + 0.1, 0.7, 4.6);
      if (t >= 1) box('Trim', x, 2.3, -4, 1, 1, 0.9);
      if (glows) box('Spark', x, 2.4, -4.05, 0.7, 0.7, 0.7);
    }
    if (piece.rarity && side < 0) box('Rare', x, 1.9, -2.9, 0.9, 0.9, 0.6);
  }
}

// ----------------------------------------------------------------------------------------- trinkets

/** A band on the right hand and a pendant at the throat. */
export function addTrinkets(m: ModelBuilder, worn: WornLook, d: BodyDims): void {
  const glowOf = (p: WornPiece): number => (p.rarity ? 1 : gearPalette('plate', p.tier, p.tint).glow);
  if (worn.ring) {
    m.part('foreR');
    m.box('ringMain', d.ax, 6.9, -0.2, d.aw + 0.1, 0.5, d.aw + 0.4, 1.15);
    m.box('ringRare', d.ax, 6.8, -d.aw / 2 - 0.5, 0.6, 0.6, 0.5, 1, glowOf(worn.ring));
  }
  if (worn.amulet) {
    m.part('torso');
    m.pair('amuletMain', 1.1, 16.4, -3.6, 0.5, 1.3, 0.4, 1.1);
    m.box('amuletMain', 0, 15.1, -4.15, 1.8, 1.8, 0.4);
    m.box('amuletRare', 0, 15.6, -4.45, 0.8, 0.8, 0.4, 1, glowOf(worn.amulet));
  }
}
