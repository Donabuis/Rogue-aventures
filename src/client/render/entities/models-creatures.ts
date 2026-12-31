/**
 * Creature models. Each rig archetype has a parametric builder; a creature is a set of proportions,
 * colour slots and a few hand-placed features (horns, shells, crystals, fins). All designs are
 * original to this game. Sizes are chosen so that visual.scale = 1 looks right next to a 1.8 block
 * tall character.
 */
import { type AnimParams, ModelBuilder, type ModelDef } from './voxel';

type Colors = Record<string, number>;
type Triple = [number, number, number];
const HALF_PI = Math.PI / 2;

// ------------------------------------------------------------------------------------ quadrupeds

interface QuadDims {
  bw: number; bh: number; bl: number;
  /** Body bottom and top. */
  by: number; bt: number;
  hw: number; hh: number; hl: number;
  /** Head base y, head centre z and the z of the face. */
  hy: number; hz: number; front: number;
}

interface QuadSpec {
  key: string;
  voxel: number;
  archetype?: 'quadruped' | 'drake';
  body: Triple;
  legH: number;
  legW: number;
  head: Triple;
  /** How far the top of the head sits above the back. */
  headUp?: number;
  /** How far the head overlaps the body. */
  headIn?: number;
  /** Thickness of a separate, animated neck. */
  neck?: number;
  snout?: Triple;
  snoutSlot?: string;
  jaw?: boolean;
  eyes?: 'front' | 'side' | 'top';
  ears?: 'point' | 'round' | 'long' | 'none';
  tail?: 'long' | 'bushy' | 'stub' | 'thin' | 'thick' | 'none';
  tailLen?: number;
  /** Legs stick out sideways like a lizard's. */
  sprawl?: boolean;
  feet?: 'paw' | 'hoof';
  colors: Colors;
  anim?: Partial<AnimParams>;
  detail?: (m: ModelBuilder, d: QuadDims) => void;
}

/** Colours every creature shares: the light in the eye and teeth. */
const SHARED: Colors = { white: 0xf8f4ea, tooth: 0xf0e8d0 };

/**
 * A pair of eyes in a part of their own, so they can blink, each with a catch-light. `face` is the
 * direction they look: straight ahead or to the sides.
 */
function eyes(m: ModelBuilder, parent: string, x: number, y: number, z: number, w: number, h: number, face: 'front' | 'side' = 'front', slot = 'eyes'): void {
  m.addColors(SHARED);
  if (m.has('eyes')) m.part('eyes');
  else m.part('eyes', parent, 0, y + h / 2, z);
  if (face === 'front') {
    m.pair(slot, x, y, z, w, h, 0.3);
    m.pair('white', x + w * 0.2, y + h * 0.56, z - 0.13, w * 0.36, h * 0.32, 0.16, 1, 0.12);
  } else {
    m.pair(slot, x, y, z, 0.4, h, w);
    m.pair('white', x + 0.14, y + h * 0.56, z - w * 0.18, 0.2, h * 0.34, w * 0.34, 1, 0.12);
  }
  m.part(parent);
}

function quad(s: QuadSpec): ModelDef {
  const m = new ModelBuilder(s.key, s.archetype ?? 'quadruped', s.voxel).colors(s.colors).addColors(SHARED);
  const [bw, bh, bl] = s.body;
  const [hw, hh, hl] = s.head;
  const by = s.legH;
  const bt = by + bh;
  const legSlot = 'legs' in s.colors ? 'legs' : 'body';
  const headSlot = 'head' in s.colors ? 'head' : 'body';
  const soft = !s.sprawl;
  // Trunk: a barrel with a raised chest and haunches, a pale underside and a lighter line along the back.
  m.part('body', null, 0, by + bh / 2, 0);
  m.box('body', 0, by + 0.5, 0, bw, bh - 0.5, bl);
  m.box('body', 0, by, 0, bw - 0.9, 0.7, bl - 1, 0.9);
  m.box('belly', 0, by - 0.3, 0, bw - 1.5, 0.8, bl - 1.6);
  m.pair('belly', bw / 2 - 0.35, by + 0.3, 0, 0.8, bh * 0.22, bl - 3, 0.94);
  if (soft) {
    m.box('body', 0, by + 0.4, -bl / 2 + 1.3, bw + 0.5, bh - 0.8, 2.5, 1.05);
    m.pair('body', bw / 2 - 0.35, by + 0.1, bl / 2 - 1.8, 1.3, bh * 0.78, 3.2, 1.04);
    m.pair('body', bw / 2 - 0.35, by + 0.2, -bl / 2 + 1.7, 1.2, bh * 0.66, 2.4, 0.95);
    m.box('body', 0, by + 0.9, bl / 2 + 0.05, bw - 1, bh - 1.6, 0.7, 0.95);
  }
  m.box('body', 0, bt - 0.15, 0.3, bw - 1.5, 0.45, bl - 2.4, 1.1);

  const hy = bt - hh + (s.headUp ?? 1);
  const hz = -bl / 2 - hl / 2 + (s.headIn ?? 1);
  const front = hz - hl / 2;
  let headParent = 'body';
  if (s.neck) {
    const ny = bt - 2;
    const nh = Math.max(1.5, hy - ny + 1);
    m.part('neck', 'body', 0, ny + 0.5, -bl / 2 + 1);
    m.box('body', 0, ny, -bl / 2 + 0.4, s.neck, nh, s.neck + 0.6);
    m.box('body', 0, ny - 0.4, -bl / 2 + 0.7, s.neck + 0.7, nh * 0.45, s.neck + 1, 0.96);
    m.box('belly', 0, ny + 0.2, -bl / 2 + 0.4 - s.neck / 2 - 0.35, s.neck - 0.8, nh * 0.8, 0.4);
    headParent = 'neck';
  } else if (soft) {
    m.part('body').box('body', 0, by + bh * 0.3, -bl / 2 - 0.2, bw * 0.72, bh * 0.62, 1.4, 0.98);
  }
  m.part('head', headParent, 0, hy + hh * 0.4, hz + hl / 2 - 0.6);
  m.box(headSlot, 0, hy, hz, hw, hh, hl);
  m.box(headSlot, 0, hy + hh - 0.1, hz + 0.3, hw - 1, 0.45, hl - 1, 1.08);
  m.pair(headSlot, hw / 2, hy + 0.3, hz + 0.4, 0.55, hh * 0.5, hl * 0.55, 0.95);
  m.box('belly', 0, hy - 0.2, hz - 0.2, hw - 1, 0.5, hl - 0.8, 0.96);
  let muzzle = front;
  if (s.snout) {
    const [sw, sh, sl] = s.snout;
    const slot = s.snoutSlot ?? headSlot;
    const cz = front - sl / 2 + 0.4;
    m.box(slot, 0, hy + 0.1, cz, sw, sh, sl + 0.8);
    m.box(slot, 0, hy + sh - 0.1, cz + 0.3, sw - 0.7, 0.45, sl * 0.8 + 0.6, 1.08);
    m.box('accent', 0, hy + sh - 0.95, front - sl - 0.12, Math.min(sw - 0.3, 1.5), 0.9, 0.5);
    m.pair('accent', Math.min(sw - 0.3, 1.5) * 0.28, hy + sh - 0.75, front - sl - 0.3, 0.32, 0.35, 0.25, 0.4);
    muzzle = front - sl;
    if (s.jaw) {
      m.part('jaw', 'head', 0, hy + 0.3, front + 0.4);
      m.box(slot, 0, hy - 0.65, front - sl / 2 + 0.5, sw - 0.45, 0.75, sl, 0.85);
      m.pair('tooth', sw / 2 - 0.5, hy, front - sl + 0.35, 0.35, 0.65, 0.35);
      m.part('head');
      m.pair('tooth', sw / 2 - 0.35, hy - 0.45, front - sl + 0.6, 0.38, 0.75, 0.38);
      m.pair('tooth', sw / 2 - 0.3, hy - 0.2, front - sl * 0.45, 0.3, 0.45, 0.3, 0.92);
    } else {
      m.box('accent', 0, hy + 0.35, front - sl - 0.06, sw * 0.6, 0.25, 0.3, 0.7);
      m.pair('accent', sw / 2 - 0.05, hy + 0.35, cz - 0.2, 0.25, 0.25, sl * 0.7, 0.7);
    }
  }
  const eyeY = hy + hh - 1.75;
  if (s.eyes === 'side') {
    m.pair(headSlot, hw / 2, eyeY + 1.05, hz - hl / 4, 0.5, 0.4, 1.7, 0.85);
    eyes(m, 'head', hw / 2, eyeY, hz - hl / 4, 1.15, 1.1, 'side');
  } else if (s.eyes === 'top') {
    m.pair(headSlot, hw / 2 - 1.1, hy + hh - 0.3, hz - 0.2, 1.9, 1.3, 1.9);
    m.pair(headSlot, hw / 2 - 1.1, hy + hh + 0.95, hz, 1.6, 0.35, 1.6, 1.12);
    eyes(m, 'head', hw / 2 - 1.1, hy + hh - 0.05, hz - 1.2, 1.3, 1, 'front');
  } else {
    m.pair(headSlot, hw / 2 - 0.95, eyeY + 1.05, front - 0.12, 1.5, 0.45, 0.6, 0.84);
    eyes(m, 'head', hw / 2 - 0.95, eyeY, front - 0.05, 1, 1.05);
  }
  const ears = s.ears ?? 'none';
  if (ears !== 'none') {
    const ex = hw / 2 - (ears === 'round' ? 0.6 : 0.85);
    const ez = hz + 0.7;
    for (const side of [-1, 1]) {
      m.part(side < 0 ? 'earL' : 'earR', 'head', side * ex, hy + hh - 0.1, ez);
      if (ears === 'point') {
        m.box(headSlot, side * ex, hy + hh - 0.2, ez, 1.5, 1.2, 0.9);
        m.box(headSlot, side * (ex + 0.1), hy + hh + 0.9, ez + 0.05, 1, 0.9, 0.75, 1.04);
        m.box('accent', side * (ex + 0.15), hy + hh + 1.7, ez + 0.1, 0.55, 0.7, 0.6);
        m.box('accent', side * ex, hy + hh + 0.1, ez - 0.42, 0.7, 1.1, 0.2, 1.3);
      } else if (ears === 'round') {
        m.box(headSlot, side * ex, hy + hh - 0.3, ez, 1.8, 1.3, 0.9);
        m.box(headSlot, side * (ex + 0.05), hy + hh + 0.9, ez, 1.2, 0.5, 0.8, 1.06);
        m.box('belly', side * ex, hy + hh, ez - 0.42, 0.95, 0.8, 0.2, 0.8);
      } else {
        m.box(headSlot, side * ex, hy + hh - 0.2, ez, 1.1, 2.6, 0.8);
        m.box(headSlot, side * (ex + 0.15), hy + hh + 2.3, ez + 0.1, 1.25, 1.7, 0.75, 1.03);
        m.box(headSlot, side * (ex + 0.1), hy + hh + 3.9, ez + 0.15, 0.7, 0.5, 0.6, 0.85);
        m.box('accent', side * (ex + 0.1), hy + hh + 0.4, ez - 0.36, 0.6, 3.2, 0.2);
      }
    }
  }

  const lz = bl / 2 - s.legW / 2 - 0.3;
  const legs: Array<[string, number, number]> = [['FL', -1, -lz], ['FR', 1, -lz], ['BL', -1, lz], ['BR', 1, lz]];
  const w = s.legW;
  for (const [id, side, z] of legs) {
    const hind = z > 0;
    if (s.sprawl) {
      m.part(`leg${id}`, 'body', side * (bw / 2 - 0.2), by + 1, z);
      m.box(legSlot, side * (bw / 2 + 0.7), by + 0.2, z, 2.4, 1.5, w + 0.2);
      m.box(legSlot, side * (bw / 2 + 2), 0.4, z - 0.2, w, by + 1.2, w, 0.92);
      m.box(legSlot, side * (bw / 2 + 2.1), 0, z - 0.6, w + 0.3, 0.55, w + 1, 0.8);
      for (const t of [-1, 0, 1]) m.box('accent', side * (bw / 2 + 2.1) + t * w * 0.42, 0, z - 0.6 - (w + 1) / 2 - 0.25, 0.4, 0.4, 0.7, 0.8);
      continue;
    }
    const x = side * (bw / 2 - w / 2);
    const knee = by * 0.52;
    m.part(`leg${id}`, 'body', x, by + 0.6, z);
    m.box(legSlot, x, knee - 0.2, z, w + 0.35, by + 0.6 - knee, w + (hind ? 0.9 : 0.4), 0.97);
    m.part(`shin${id}`, `leg${id}`, x, knee, z);
    m.box(legSlot, x, 0.6, z + (hind ? 0.2 : 0), w, knee, w, 0.93);
    if (s.feet === 'hoof') {
      m.box('accent', x, 0, z - 0.1, w + 0.35, 1, w + 0.4, 0.8);
      m.box('accent', x, 0, z - w / 2 - 0.32, 0.25, 0.8, 0.1, 0.35);
      m.box(legSlot, x, 0.9, z, w + 0.3, 0.6, w + 0.3, 1.1);
    } else {
      m.box(legSlot, x, 0, z - 0.3, w + 0.4, 0.95, w + 0.8, 0.86);
      for (const t of [-1, 0, 1]) m.box(legSlot, x + t * (w + 0.1) * 0.34, 0, z - 0.3 - w / 2 - 0.55, (w + 0.4) * 0.28, 0.65, 0.5, 1.02);
      for (const t of [-1, 0, 1]) m.box('accent', x + t * (w + 0.1) * 0.34, 0, z - 0.3 - w / 2 - 0.95, 0.28, 0.35, 0.4, 0.7);
    }
  }

  const L = s.tailLen ?? 4;
  const tz = bl / 2 - 0.4;
  switch (s.tail ?? 'none') {
    case 'long':
      m.part('tail', 'body', 0, bt - 1.2, tz).box('body', 0, bt - 1.9, tz + L * 0.25, 1.5, 1.4, L * 0.55);
      m.part('tail2', 'tail', 0, bt - 1.2, tz + L * 0.48).box('body', 0, bt - 1.75, tz + L * 0.7, 1.15, 1.1, L * 0.5, 1.05);
      m.box('accent', 0, bt - 1.65, tz + L - 0.3, 0.85, 0.9, 1);
      break;
    case 'bushy':
      m.part('tail', 'body', 0, bt - 1.4, tz);
      m.box('body', 0, bt - 2, tz + 0.6, 1.4, 1.4, 1.6);
      m.box('body', 0, bt - 2.7, tz + L * 0.4, 2.6, 2.6, L * 0.42);
      m.part('tail2', 'tail', 0, bt - 1.4, tz + L * 0.55);
      m.box('body', 0, bt - 2.55, tz + L * 0.66, 2.3, 2.3, L * 0.24, 0.94);
      m.box('belly', 0, bt - 2.4, tz + L * 0.84, 2, 2, L * 0.18);
      m.box('belly', 0, bt - 1.9, tz + L - 0.2, 1.1, 1.1, 0.9, 1.05);
      break;
    case 'stub':
      m.part('tail', 'body', 0, bt - 1.2, tz).box('body', 0, bt - 1.6, tz + 0.5, 1.7, 1.5, 1.1).box('belly', 0, bt - 2.1, tz + 0.8, 1.5, 1.5, 1.3);
      break;
    case 'thin':
      m.part('tail', 'body', 0, bt - 1.2, tz);
      m.box('body', 0, bt - 1.5, tz + L / 2, 0.7, 0.7, L);
      m.box('accent', 0, bt - 1.8, tz + L, 1.2, 1.2, 1.1).box('accent', 0, bt - 2.2, tz + L + 0.4, 0.8, 0.6, 0.8, 0.8);
      break;
    case 'thick':
      m.part('tail', 'body', 0, by + bh / 2, tz).box('body', 0, by + 0.3, tz + L * 0.13, bw * 0.68, bh * 0.76, L * 0.3).box('body', 0, by + 0.35, tz + L * 0.4, bw * 0.54, bh * 0.62, L * 0.28, 0.97);
      m.box('belly', 0, by + 0.05, tz + L * 0.25, bw * 0.4, 0.5, L * 0.5);
      m.part('tail2', 'tail', 0, by + bh / 2 - 0.3, tz + L / 2).box('body', 0, by + 0.4, tz + L * 0.64, bw * 0.38, bh * 0.48, L * 0.34).box('body', 0, by + 0.5, tz + L * 0.88, bw * 0.24, bh * 0.3, L * 0.26, 0.95);
      break;
    default:
      break;
  }
  s.detail?.(m, { bw, bh, bl, by, bt, hw, hh, hl, hy, hz, front: muzzle });
  m.anim({ legH: by, centerY: by + bh / 2, halfW: bw / 2, stride: (by + bl * 0.6) * s.voxel * 2.2, ...s.anim });
  return m.build();
}

/** Tufts of coarse hair standing along a line on the back, front to back. */
function ridge(m: ModelBuilder, slot: string, y: number, z0: number, z1: number, count: number, w: number, h: number): void {
  for (let i = 0; i < count; i++) {
    const t = i / Math.max(1, count - 1);
    const tall = h * (0.7 + 0.45 * Math.sin(Math.PI * (0.15 + 0.7 * t)) - (i % 2) * 0.18);
    m.box(slot, 0, y - 0.2, z0 + (z1 - z0) * t, w - (i % 2) * 0.25, tall + 0.2, ((z1 - z0) / count) * 0.86, 1 + (i % 2) * 0.14);
  }
}

const hound = (): ModelDef => quad({
  key: 'hound', voxel: 0.09, body: [5, 4.5, 10], legH: 5, legW: 1.6, head: [4.4, 4, 4], headUp: 2.2, snout: [2.4, 2, 2.6], jaw: true,
  ears: 'point', tail: 'long', tailLen: 5,
  colors: { body: 0x8a6a4a, belly: 0xc9b08a, accent: 0x33261c, eyes: 0x16120f },
  anim: { swing: 0.7, bob: 0.4, runSpeed: 9 },
  detail: (m, d) => {
    m.part('body').box('accent', 0, d.bt - 0.6, 0.6, d.bw - 1.6, 1, d.bl - 3.4);
    ridge(m, 'accent', d.bt + 0.3, -d.bl / 2 + 2.4, d.bl / 2 - 2.6, 4, 1.4, 0.6);
    // A ruff around the neck, longer at the throat.
    m.box('body', 0, d.bt - 1.2, -d.bl / 2 + 1, d.bw + 0.4, 2.2, 2.6, 1.1);
    m.box('body', 0, d.bt - 0.4, -d.bl / 2 + 0.1, d.bw - 0.8, 2, 1.8, 1.02);
    m.box('belly', 0, d.by + 0.6, -d.bl / 2 - 0.4, d.bw - 1.6, 2.8, 1.2);
    m.pair('accent', d.bw / 2 + 0.05, d.bt - 1.9, 0.4, 0.3, 1.2, 4, 1.4);
    m.part('head').box('accent', 0, d.hy + d.hh - 0.2, d.hz - 0.2, 1.4, 0.6, d.hl - 0.6, 1.3);
    m.pair('belly', 1.2, d.hy + d.hh - 0.7, d.hz - d.hl / 2 - 0.15, 0.7, 0.35, 0.3);
  },
});

const fox = (): ModelDef => quad({
  key: 'fox', voxel: 0.075, body: [4.4, 4, 9], legH: 4, legW: 1.3, head: [4.8, 3.8, 3.8], headUp: 1.8, snout: [2, 1.6, 2.8], snoutSlot: 'belly',
  ears: 'point', tail: 'bushy', tailLen: 7,
  colors: { body: 0xd9722e, belly: 0xf2e6d0, accent: 0x2e2420, legs: 0x3a2a22, eyes: 0x16120f },
  anim: { swing: 0.75, bob: 0.4, runSpeed: 9 },
  detail: (m, d) => {
    m.part('head').pair('belly', d.hw / 2 - 0.3, d.hy - 0.1, d.hz - 0.5, 1.2, 1.9, 2.7);
    m.pair('belly', d.hw / 2 + 0.4, d.hy + 0.2, d.hz + 0.9, 0.9, 1.3, 1.1, 0.96);
    m.box('body', 0, d.hy + 1.5, d.front + 1.6, 1.1, 0.5, 2.2, 1.05);
    m.part('body').box('belly', 0, d.by + 0.2, -d.bl / 2 - 0.1, d.bw - 0.8, 3, 1.4);
    m.box('belly', 0, d.by + 1.2, -d.bl / 2 - 0.7, d.bw - 2, 1.6, 0.8, 1.04);
    for (const [id, z] of [['FL', -1], ['FR', -1], ['BL', 1], ['BR', 1]] as const) {
      const side = id.endsWith('L') ? -1 : 1;
      m.part(`leg${id}`).box('body', side * (d.bw / 2 - 0.65), d.by * 0.7, z * (d.bl / 2 - 0.95), 1.9, 1.9, z > 0 ? 2.5 : 2);
    }
  },
});

const boar = (): ModelDef => quad({
  key: 'boar', voxel: 0.11, body: [6.5, 6, 10], legH: 3.5, legW: 2, head: [5.6, 5, 4.6], headUp: 0, headIn: 1.4, snout: [3, 2.6, 2.6],
  ears: 'point', tail: 'thin', tailLen: 3, feet: 'hoof',
  colors: { body: 0x5a4636, belly: 0x7a6450, accent: 0x2a2018, tusk: 0xe8e0c8, eyes: 0x140c0c },
  anim: { swing: 0.55, bob: 0.5, runSpeed: 8 },
  detail: (m, d) => {
    // A hump of muscle under a bristling mane that runs from the brow to the rump.
    m.part('body').box('body', 0, d.bt - 0.4, -d.bl / 2 + 2.6, d.bw - 1, 1.5, 4.4, 1.04);
    ridge(m, 'accent', d.bt + 0.9, -d.bl / 2 + 0.8, -0.4, 4, 1.8, 1.1);
    ridge(m, 'accent', d.bt + 0.2, 0.4, d.bl / 2 - 1, 4, 1.4, 0.8);
    m.pair('accent', d.bw / 2 + 0.1, d.by + 1.6, 1.4, 0.35, 2.2, 1.1, 1.5).pair('accent', d.bw / 2 + 0.1, d.by + 2.2, -0.6, 0.35, 2, 0.9, 1.5);
    m.part('head').pair('tusk', 1.75, d.hy + 0.1, d.front + 0.9, 0.8, 1.1, 0.9);
    m.pair('tusk', 2.1, d.hy + 0.9, d.front + 0.5, 0.7, 1.5, 0.7).pair('tusk', 2.2, d.hy + 2.3, d.front + 0.7, 0.5, 0.9, 0.5, 1.06);
    m.box('accent', 0, d.hy + 0.5, d.front - 0.35, 3.3, 2, 0.5, 1.6).pair('accent', 0.75, d.hy + 1, d.front - 0.6, 0.7, 0.8, 0.2, 0.6);
    m.box('accent', 0, d.hy + d.hh, d.hz + 0.6, 1.8, 1.1, d.hl - 1.4).box('accent', 0, d.hy + d.hh + 0.9, d.hz + 1.1, 1.1, 0.7, 1.8, 1.2);
    m.pair('belly', d.hw / 2 + 0.1, d.hy + 0.2, d.hz - 0.6, 0.8, 1.9, 2.4);
  },
});

const stag = (): ModelDef => quad({
  key: 'stag', voxel: 0.105, body: [4.6, 5, 10], legH: 8, legW: 1.3, head: [3.4, 3.6, 4.2], headUp: 5.5, headIn: 2.2, neck: 2.4,
  snout: [2.2, 2, 2.4], eyes: 'side', ears: 'none', tail: 'stub', feet: 'hoof',
  colors: { body: 0x9a6e45, belly: 0xe6d8c0, accent: 0x4a3220, antler: 0xd8c9a8, eyes: 0x16120f },
  anim: { swing: 0.6, bob: 0.5, runSpeed: 10 },
  detail: (m, d) => {
    const top = d.hy + d.hh;
    const z = d.hz + 1;
    for (const side of [-1, 1]) {
      m.part(side < 0 ? 'earL' : 'earR', 'head', side * (d.hw / 2), top - 1.2, z + 0.5);
      m.box('body', side * (d.hw / 2 + 0.9), top - 1.7, z + 0.6, 2, 1.1, 0.7).box('belly', side * (d.hw / 2 + 0.9), top - 1.5, z + 0.25, 1.4, 0.6, 0.2);
    }
    m.part('head');
    // Antlers: a burr, a sweeping beam and four tines a side, thinner towards the tips.
    m.pair('antler', 1.2, top - 0.3, z, 1.2, 0.7, 1.2, 0.85).pair('antler', 1.3, top + 0.2, z + 0.1, 0.8, 2, 0.8);
    m.pair('antler', 1.9, top + 1.9, z + 0.4, 1.4, 0.75, 0.8).pair('antler', 2.9, top + 2.3, z + 0.5, 0.75, 2.4, 0.75).pair('antler', 3.7, top + 4.2, z + 0.4, 1.4, 0.7, 0.7);
    m.pair('antler', 4.5, top + 4.5, z + 0.3, 0.6, 1.8, 0.6).pair('antler', 1.3, top + 0.9, z - 1.1, 0.6, 0.6, 1.8).pair('antler', 1.3, top + 1.2, z - 2, 0.5, 1.4, 0.5, 1.08);
    m.pair('antler', 3, top + 4.5, z + 0.5, 0.5, 1.4, 0.5, 1.08).pair('antler', 3.8, top + 2.6, z - 0.2, 0.5, 0.5, 1.4, 1.05).pair('antler', 3.8, top + 2.8, z - 1, 0.45, 1, 0.45, 1.1);
    m.box('belly', 0, d.hy + 0.1, d.front + 0.5, 2.3, 0.9, 1.2);
    m.part('neck').box('belly', 0, d.bt - 1.2, -d.bl / 2 - 1.1, 2.6, 3.6, 1).box('accent', 0, d.bt + 0.4, -d.bl / 2 + 2, 1, 3, 0.7);
    m.part('body').box('belly', 0, d.by + 0.5, -d.bl / 2, d.bw - 1.2, 3.2, 1.2);
    m.box('accent', 0, d.bt - 0.2, 0.4, 1.4, 0.7, d.bl - 2);
    for (const [y, zz] of [[1, 3], [2.4, 1.8], [1.2, 0.8], [2.6, -0.2], [1.5, -1.2]] as const) m.pair('belly', d.bw / 2 + 0.05, d.by + 1.4 + y * 0.8, zz, 0.25, 0.6, 0.6);
    m.box('belly', 0, d.by + 1.2, d.bl / 2 + 0.3, d.bw - 1.4, 2.6, 0.5);
  },
});

const bear = (): ModelDef => quad({
  key: 'bear', voxel: 0.15, body: [7, 6.5, 11], legH: 4, legW: 2.5, head: [5.6, 5, 4.6], headUp: 0.6, headIn: 1.4, snout: [3, 2.4, 2.2],
  snoutSlot: 'belly', jaw: true, ears: 'round', tail: 'stub',
  colors: { body: 0x5b4030, belly: 0x9a7a58, accent: 0x231812, eyes: 0x120c08 },
  anim: { swing: 0.5, bob: 0.6, runSpeed: 7.5 },
  detail: (m, d) => {
    // Shoulder hump and shaggy fringes.
    m.part('body').box('body', 0, d.bt - 0.3, -2.6, d.bw - 1.4, 1.2, 5).box('body', 0, d.bt + 0.8, -2.8, d.bw - 3, 0.7, 3.4, 1.08);
    m.box('belly', 0, d.by + 1.4, -d.bl / 2 - 0.1, 3.4, 1.4, 0.9, 1.08);
    for (let i = 0; i < 5; i++) m.pair('body', d.bw / 2 + 0.1, d.by - 0.5 + (i % 2) * 0.3, -3.4 + i * 1.7, 0.7, 1.6, 1.2, i % 2 ? 0.86 : 0.94);
    m.part('head').pair('body', d.hw / 2 + 0.3, d.hy - 0.3, d.hz + 1, 0.9, 2.6, 2.6, 0.9).box('body', 0, d.hy + d.hh, d.hz - 0.4, 2.4, 0.5, 2.6, 1.12);
    for (const leg of ['FL', 'FR', 'BL', 'BR']) {
      const front = leg.startsWith('F') ? -1 : 1;
      const side = leg.endsWith('L') ? -1 : 1;
      const x = side * (d.bw / 2 - 1.25);
      const z = front * (d.bl / 2 - 1.55);
      m.part(`leg${leg}`).box('body', x, d.by * 0.45, z, 3.1, 0.8, 3.2, 0.88);
      m.part(`shin${leg}`);
      for (const t of [-0.8, 0, 0.8]) m.box('tooth', x + t, 0, z - 2.5, 0.36, 0.5, 0.8, 0.9);
    }
  },
});

const hare = (): ModelDef => quad({
  key: 'hare', voxel: 0.07, body: [4, 4, 6.5], legH: 2.4, legW: 1.2, head: [3.8, 3.6, 3.6], headUp: 2.2, snout: [1.8, 1.4, 0.8],
  eyes: 'side', ears: 'long', tail: 'none',
  colors: { body: 0xb59a7a, belly: 0xf0e8dc, accent: 0xe8a0a0, eyes: 0x1e1210 },
  anim: { gait: 1, swing: 0.9, bob: 0.9, runSpeed: 9, stride: 1.5 },
  detail: (m, d) => {
    for (const side of [-1, 1]) {
      m.part(side < 0 ? 'legBL' : 'legBR').box('body', side * (d.bw / 2 - 0.2), d.by - 0.6, d.bl / 2 - 1.6, 1.7, 3, 3, 1.05);
      m.part(side < 0 ? 'shinBL' : 'shinBR').box('belly', side * (d.bw / 2 - 0.5), 0, d.bl / 2 - 2, 1.4, 0.7, 2.6);
    }
    m.part('tail', 'body', 0, d.bt - 1.6, d.bl / 2).box('belly', 0, d.bt - 2.4, d.bl / 2 + 0.6, 1.9, 1.9, 1.5).box('belly', 0, d.bt - 2, d.bl / 2 + 1.4, 1.2, 1.2, 0.6, 1.05);
    m.part('head').pair('belly', 0.6, d.hy, d.front + 0.1, 1, 1, 0.6).pair('tooth', 0.22, d.hy - 0.45, d.front + 0.15, 0.4, 0.6, 0.25);
    m.pair('white', 1.5, d.hy + 0.6, d.front + 0.5, 1.2, 0.12, 0.12).pair('white', 1.4, d.hy + 0.25, d.front + 0.5, 1, 0.12, 0.12, 0.9);
    m.pair('belly', d.hw / 2 + 0.1, d.hy + 1.6, d.hz - 0.8, 0.2, 1.7, 1.8);
    m.part('body').box('belly', 0, d.by + 0.4, -d.bl / 2 - 0.1, 2.6, 2.4, 1);
    for (const [x, z] of [[-1, 0.4], [0.9, 1.4], [-0.4, 2.2], [1.1, -0.6]] as const) m.box('belly', x, d.bt + 0.15, z, 0.6, 0.25, 0.6, 0.95);
  },
});

const lizard = (): ModelDef => quad({
  key: 'lizard', voxel: 0.09, body: [4.6, 2.8, 10], legH: 1.7, legW: 1.4, head: [4.2, 2.8, 4.4], headUp: 0.7, snout: [3.2, 1.9, 2.4], jaw: true,
  eyes: 'top', tail: 'thick', tailLen: 10, sprawl: true,
  colors: { body: 0x5f8f4a, belly: 0xd8d49a, accent: 0x2f5f3a, eyes: 0x1a1408 },
  anim: { gait: 2, swing: 0.55, wave: 0.22, runSpeed: 7, stride: 1.4 },
  detail: (m, d) => {
    m.part('body');
    for (let i = 0; i < 4; i++) m.box('accent', 0, d.bt - 0.5, -d.bl / 2 + 1.6 + i * 2.4, d.bw - 0.8 - (i % 2), 0.85, 1.1).pair('accent', d.bw / 2 + 0.02, d.bt - 1.5, -d.bl / 2 + 1.6 + i * 2.4, 0.25, 1.2, 0.7, 1.15);
    for (let i = 0; i < 7; i++) m.box('accent', 0, d.bt + 0.2, -d.bl / 2 + 0.7 + i * 1.45, 0.55, 0.8 + (i % 2) * 0.55, 0.8, 1.2);
    m.part('head').box('accent', 0, d.hy + d.hh - 0.2, d.hz + 1, 3.2, 0.9, 0.7).box('accent', 0, d.hy + d.hh + 0.6, d.hz + 1.4, 1.8, 0.7, 0.6, 1.2);
    m.pair('accent', d.hw / 2 + 0.3, d.hy + 0.4, d.hz + 1.7, 0.8, 1.7, 0.8).pair('belly', d.hw / 2 + 0.05, d.hy + 0.1, d.hz - 0.6, 0.35, 0.8, 3);
    m.part('tail');
    for (let i = 0; i < 2; i++) m.box('accent', 0, d.by + 2.3 - i * 0.2, d.bl / 2 + 1 + i * 2.2, 2.6 - i * 0.5, 0.5, 0.9).box('accent', 0, d.by + 2.6 - i * 0.2, d.bl / 2 + 1 + i * 2.2, 0.5, 0.8, 0.8, 1.2);
    m.part('tail2');
    for (let i = 0; i < 2; i++) m.box('accent', 0, d.by + 1.7 - i * 0.5, d.bl / 2 + 5.6 + i * 2, 1.7 - i * 0.6, 0.45, 0.8);
  },
});

const toad = (): ModelDef => quad({
  key: 'toad', voxel: 0.085, body: [7, 4.6, 7], legH: 1.5, legW: 2, head: [6.4, 3.6, 3.4], headUp: 0.2, headIn: 1.6, eyes: 'top', tail: 'none',
  colors: { body: 0x6f7f3a, belly: 0xd9d3a0, accent: 0x49591f, eyes: 0x1a1408 },
  anim: { gait: 1, swing: 0.8, bob: 1.0, runSpeed: 6, stride: 1.6 },
  detail: (m, d) => {
    m.part('body');
    // Warts of several sizes, ringed darker.
    for (const [x, z, r] of [[-1.8, 0.4, 1.4], [1.5, 1.8, 1.2], [0.4, -1.2, 1], [-0.8, 2.4, 0.9], [2.3, -0.4, 0.9], [-2.5, 2, 0.8]] as const) {
      m.box('accent', x, d.bt + 0.05, z, r + 0.5, 0.4, r + 0.5).box('body', x, d.bt + 0.3, z, r, 0.45, r, 1.25);
    }
    m.pair('accent', d.bw / 2 + 0.6, d.by + 2.4, 0.4, 0.4, 1, 1.4).pair('accent', d.bw / 2 + 0.4, d.by + 1.2, -1.2, 0.4, 0.8, 0.9);
    m.box('belly', 0, d.by + 0.2, -d.bl / 2 - 0.2, d.bw - 1.6, 2.2, 1.2).box('belly', 0, d.by - 0.3, -d.bl / 2 - 0.2, d.bw - 3, 0.7, 1, 0.9);
    m.part('head').box('accent', 0, d.hy + 0.75, d.front - 0.05, d.hw - 0.4, 0.35, 0.4, 0.7).pair('accent', d.hw / 2 + 0.02, d.hy + 0.75, d.hz - 0.2, 0.4, 0.35, 2.4, 0.7);
    m.box('belly', 0, d.hy - 0.2, d.front - 0.02, d.hw - 0.8, 0.9, 0.4).pair('accent', 0.6, d.hy + 1.9, d.front - 0.05, 0.4, 0.4, 0.3, 0.6);
    for (const side of [-1, 1]) {
      m.part(side < 0 ? 'legBL' : 'legBR').box('body', side * (d.bw / 2 + 0.2), 0.8, d.bl / 2 - 1.8, 2.1, 2.6, 3.8, 1.05).box('accent', side * (d.bw / 2 + 0.3), 2.6, d.bl / 2 - 1.8, 2.2, 0.6, 1, 0.95);
      m.part(side < 0 ? 'shinBL' : 'shinBR').box('body', side * (d.bw / 2 + 0.3), 0, d.bl / 2 - 3, 2.6, 0.6, 3, 0.85);
    }
  },
});

const tortoise = (): ModelDef => quad({
  key: 'tortoise', voxel: 0.11, body: [7, 3, 9], legH: 2.4, legW: 2.2, head: [3, 3, 3.4], headUp: 0.4, headIn: -1.4, neck: 2,
  eyes: 'side', tail: 'stub',
  colors: { body: 0x7a8a4a, belly: 0xcfc890, shell: 0x6a4e32, accent: 0xa5834e, eyes: 0x14100a },
  anim: { gait: 3, swing: 0.35, bob: 0.2, runSpeed: 3, stride: 1.2 },
  detail: (m, d) => {
    m.part('head').box('accent', 0, d.hy + 0.5, d.front - 0.25, 1.6, 1.2, 0.7).box('accent', 0, d.hy + 0.2, d.front - 0.35, 0.9, 0.6, 0.5, 0.8);
    m.part('body');
    // A stepped dome of plates: rim scutes, then rows of raised shields with pale edges.
    m.box('accent', 0, d.bt - 1.1, 0, 9.2, 0.8, 11);
    for (let i = 0; i < 5; i++) m.pair('shell', 4.75, d.bt - 1.2, -4.2 + i * 2.1, 0.6, 1.1, 1.6, 1.15);
    for (const x of [-3, 0, 3]) m.box('shell', x, d.bt - 1.2, -5.6, 2.2, 1.1, 0.6, 1.15).box('shell', x, d.bt - 1.2, 5.6, 2.2, 1.1, 0.6, 1.15);
    m.box('shell', 0, d.bt - 0.3, 0, 8.6, 2.2, 10.4, 0.9).box('shell', 0, d.bt + 1.9, 0, 7, 1.6, 8.6).box('shell', 0, d.bt + 3.5, 0, 4.6, 1, 5.8, 1.06);
    for (const z of [-3.2, 0, 3.2]) m.pair('accent', 4.32, d.bt + 0.2, z, 0.35, 1.5, 2.4).pair('shell', 4.45, d.bt + 0.5, z, 0.35, 0.9, 1.6, 1.2);
    for (const z of [-2.8, 0, 2.8]) m.pair('accent', 3.3, d.bt + 2.2, z, 0.8, 1.25, 2.1).pair('shell', 3.45, d.bt + 2.5, z, 0.8, 0.75, 1.4, 1.2);
    for (const z of [-2, 0.1, 2.2]) m.box('accent', 0, d.bt + 4.4, z, 2.6, 0.3, 1.7).box('shell', 0, d.bt + 4.6, z, 1.7, 0.35, 1, 1.25);
    m.pair('accent', 1.8, d.bt + 4.4, 0.1, 0.4, 0.3, 5.4, 0.8);
  },
});

const crystalback = (): ModelDef => quad({
  key: 'crystalback', voxel: 0.13, body: [6.6, 4.6, 10], legH: 3, legW: 2.3, head: [5, 4, 4.4], headUp: 0, snout: [3.4, 2.4, 2.4], jaw: true,
  tail: 'thick', tailLen: 8,
  colors: { body: 0x4a4e5e, belly: 0x6e7386, accent: 0x2f3244, crystal: 0x7fe0ff, eyes: 0xa8f4ff },
  anim: { gait: 3, swing: 0.4, bob: 0.4, runSpeed: 5 },
  detail: (m, d) => {
    m.part('body');
    // Slate plates over the flanks, crystals breaking through between them.
    m.box('accent', 0, d.bt - 0.3, 0, d.bw + 0.6, 0.9, d.bl - 1);
    for (const z of [-3, 0, 3]) m.pair('accent', d.bw / 2 + 0.3, d.bt - 2.2, z, 0.8, 2.2, 2.4, 1.15).pair('belly', d.bw / 2 + 0.45, d.bt - 0.7, z, 0.7, 0.6, 2, 1.1);
    const spike = (x: number, z: number, w: number, h: number): void => {
      m.box('crystal', x, d.bt + 0.4, z, w, h * 0.65, w, 0.9, 0.35).box('crystal', x, d.bt + 0.4 + h * 0.65, z, w * 0.66, h * 0.25, w * 0.66, 1.05, 0.55).box('crystal', x, d.bt + 0.4 + h * 0.9, z, w * 0.32, h * 0.14, w * 0.32, 1.2, 0.8);
    };
    spike(0, -2.2, 1.8, 4.2);
    spike(-1.8, 0.4, 1.4, 2.9);
    spike(1.7, 1.2, 1.6, 3.6);
    spike(-0.4, 3.3, 1.3, 2.3);
    spike(2.2, -1.6, 1, 1.7);
    spike(-2.4, -2.4, 0.9, 1.4);
    m.part('head').box('accent', 0, d.hy + d.hh, d.hz + 0.4, 3.6, 0.6, 2.8).box('crystal', 0, d.hy + d.hh + 0.4, d.hz - 0.6, 1.1, 1.1, 1.1, 1, 0.5).box('crystal', 0, d.hy + d.hh + 1.5, d.hz - 0.6, 0.6, 0.5, 0.6, 1.1, 0.7);
    m.pair('accent', d.hw / 2 + 0.2, d.hy + 0.8, d.hz + 0.6, 0.6, 2.2, 2.2, 1.15);
    m.part('tail2').box('crystal', 0, d.by + 1.6, d.bl / 2 + 7.2, 2.4, 2, 2, 0.95, 0.4).pair('crystal', 1.5, d.by + 2, d.bl / 2 + 7.2, 0.8, 1.1, 1.1, 1.1, 0.6).box('crystal', 0, d.by + 3.5, d.bl / 2 + 7.2, 1, 1, 1, 1.1, 0.6);
  },
});

const ram = (): ModelDef => quad({
  key: 'ram', voxel: 0.1, body: [5.4, 5.4, 9], legH: 4.6, legW: 1.3, head: [3.8, 4, 4], headUp: 2.2, snout: [2.4, 2, 1.8], eyes: 'side', tail: 'stub', feet: 'hoof',
  colors: { body: 0x4a3e36, belly: 0x5a4c42, wool: 0xe6e0d2, horn: 0xc9b68a, accent: 0x2a221e, eyes: 0xd8b040 },
  anim: { swing: 0.6, bob: 0.5, runSpeed: 8 },
  detail: (m, d) => {
    m.part('body');
    // The fleece: a core with curls of uneven size all over it.
    m.box('wool', 0, d.by + 0.6, 0.3, d.bw + 1.2, d.bh + 0.4, d.bl - 1.4, 0.94);
    m.box('wool', 0, d.bt + 0.9, 0.3, d.bw - 0.8, 0.8, d.bl - 3, 1.05);
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 3; j++) {
        const z = -2.9 + i * 2.1 + (j % 2) * 0.6;
        m.pair('wool', d.bw / 2 + 0.75, d.by + 0.7 + j * 1.8, z, 0.7, 1.5, 1.6, 0.96 + ((i + j) % 3) * 0.05);
      }
      m.pair('wool', 1.5, d.bt + 1.5, -2.4 + i * 1.8, 1.7, 0.5, 1.4, 1.02 + (i % 2) * 0.07);
    }
    m.box('wool', 0, d.by + 1.2, -d.bl / 2 + 0.2, d.bw - 0.2, d.bh - 0.6, 1.4, 1.02).box('wool', 0, d.by + 1, d.bl / 2 - 0.2, d.bw + 0.2, d.bh - 0.8, 1.2, 0.97);
    m.part('head');
    // Horns that coil back, down and forward again, ringed.
    const x = d.hw / 2 + 0.4;
    m.pair('horn', x - 0.4, d.hy + d.hh - 1.2, d.hz + 0.1, 1.5, 1.6, 1.6).pair('horn', x + 0.1, d.hy + d.hh - 1.3, d.hz + 1.6, 1.4, 1.6, 1.8, 0.94);
    m.pair('horn', x + 0.4, d.hy + d.hh - 3.2, d.hz + 2.3, 1.3, 2.2, 1.4, 0.88).pair('horn', x + 0.6, d.hy - 0.3, d.hz + 1.5, 1.2, 1.3, 1.7, 0.94).pair('horn', x + 0.8, d.hy - 0.2, d.hz + 0.1, 1, 1, 1.4).pair('horn', x + 1, d.hy + 0.5, d.hz - 0.8, 0.7, 0.8, 0.8, 1.1);
    for (const z of [0.9, 1.9]) m.pair('horn', x + 0.1, d.hy + d.hh - 1.4, d.hz + z, 1.55, 1.75, 0.3, 0.7);
    m.box('wool', 0, d.hy + d.hh - 0.3, d.hz + 0.6, d.hw - 0.4, 0.9, 2.6).box('wool', 0, d.hy + d.hh + 0.4, d.hz + 0.2, 1.8, 0.6, 1.6, 1.08);
    m.box('wool', 0, d.hy - 1.4, d.hz - 0.4, 1.4, 1.5, 1.1, 0.95);
  },
});

const drakeWings = (m: ModelBuilder, d: QuadDims, span: number, chord: number): void => {
  for (const side of [-1, 1]) {
    const x0 = side * (d.bw / 2 - 0.6);
    const y = d.bt - 0.4;
    const z0 = -d.bl / 4;
    const at = (f: number): number => side * (d.bw / 2 + span * f - 0.6);
    m.part(side < 0 ? 'wingL' : 'wingR', 'body', x0, y + 0.4, z0).order('YXZ');
    // Arm and finger bones over three panels of skin with a scalloped trailing edge.
    m.box('body', at(0.2), y - 0.1, z0 - chord * 0.15, span * 0.42, 1.1, 1.2).box('accent', at(0.7), y, z0 - chord * 0.15, span * 0.6, 0.8, 0.9);
    m.box('wing', at(0.2), y + 0.2, z0 + chord * 0.34, span * 0.4, 0.35, chord * 0.92);
    m.box('wing', at(0.52), y + 0.16, z0 + chord * 0.3, span * 0.28, 0.35, chord * 0.84, 0.94).box('wing', at(0.82), y + 0.12, z0 + chord * 0.18, span * 0.32, 0.35, chord * 0.6, 0.88);
    m.box('accent', at(0.4), y + 0.1, z0 + chord * 0.36, 0.45, 0.55, chord * 1.02).box('accent', at(0.67), y + 0.06, z0 + chord * 0.3, 0.4, 0.5, chord * 0.92);
    m.box('wing', at(0.12), y + 0.2, z0 + chord * 0.88, span * 0.14, 0.3, chord * 0.22, 0.9).box('wing', at(0.54), y + 0.16, z0 + chord * 0.78, span * 0.13, 0.3, chord * 0.2, 0.84);
    m.box('accent', at(0.98), y - 0.1, z0 - chord * 0.15 - 0.7, 0.7, 0.7, 1.6).box('tooth', at(0.42), y + 0.5, z0 - chord * 0.15 - 0.6, 0.5, 0.6, 1.1);
  }
};

const drake = (): ModelDef => quad({
  key: 'drake', voxel: 0.14, archetype: 'drake', body: [6, 5.5, 11], legH: 4.5, legW: 2.2, head: [4, 3.6, 5], headUp: 5, headIn: 2.6, neck: 2.8,
  snout: [3, 2.2, 3], jaw: true, tail: 'thick', tailLen: 11,
  colors: { body: 0xa83a2e, belly: 0xe0b070, accent: 0x4a1a1a, wing: 0x7a2a26, eyes: 0xffd040 },
  anim: { swing: 0.5, bob: 0.5, runSpeed: 9, flap: 7 },
  detail: (m, d) => {
    m.part('body');
    ridge(m, 'accent', d.bt + 0.2, -d.bl / 2 + 1.4, d.bl / 2 - 1, 6, 0.9, 1.7);
    // Banded belly plates up the chest, and rows of flank scales.
    for (let i = 0; i < 4; i++) m.box('belly', 0, d.by + 0.1 + i * 1.05, -d.bl / 2 - 0.1 - (i === 1 || i === 2 ? 0.25 : 0), d.bw - 1.4, 0.85, 1.2, 1 - (i % 2) * 0.08);
    for (let i = 0; i < 4; i++) m.pair('accent', d.bw / 2 + 0.35, d.by + 2.6 + (i % 2) * 0.9, -2.4 + i * 1.6, 0.4, 0.7, 1, 1.3);
    m.part('neck');
    for (let i = 0; i < 3; i++) m.box('accent', 0, d.bt - 0.4 + i * 1.7, -d.bl / 2 + 2.3, 0.7, 1.2, 1.1, 1.1).box('belly', 0, d.bt - 1 + i * 1.6, -d.bl / 2 - 1.5, 1.9, 1.2, 0.4, 1 - (i % 2) * 0.08);
    m.part('head');
    m.pair('accent', d.hw / 2 - 0.5, d.hy + d.hh - 0.5, d.hz + 1.8, 1.1, 1.1, 2.2).pair('accent', d.hw / 2 - 0.4, d.hy + d.hh, d.hz + 3.4, 0.9, 0.9, 1.6, 1.15).pair('tooth', d.hw / 2 - 0.35, d.hy + d.hh + 0.5, d.hz + 4.5, 0.6, 0.6, 1.1, 0.9);
    m.pair('accent', d.hw / 2 + 0.3, d.hy + 0.4, d.hz + 2.1, 0.7, 0.7, 1.6, 1.2).pair('accent', d.hw / 2 - 0.9, d.hy + d.hh + 0.2, d.hz - 1.4, 0.8, 0.5, 1.8);
    m.pair('accent', 0.8, d.hy + 2.2, d.front + 0.5, 0.7, 0.5, 0.8, 1.2).box('accent', 0, d.hy + 2.1, d.front + 1.9, 0.6, 0.6, 1.6);
    m.part('tail');
    for (let i = 0; i < 2; i++) m.box('accent', 0, d.by + 4.2 - i * 0.6, d.bl / 2 + 0.8 + i * 2.6, 0.7, 1.2 - i * 0.2, 1.2);
    m.part('tail2').box('accent', 0, d.by + 3, d.bl / 2 + 6.4, 0.6, 0.9, 1.1);
    m.box('accent', 0, d.by + 0.9, d.bl / 2 + 10.6, 1, 1, 2.4).pair('accent', 1.2, d.by + 1, d.bl / 2 + 10.4, 1.4, 0.7, 1.4, 1.1).pair('accent', 0.7, d.by + 1.1, d.bl / 2 + 11.6, 0.8, 0.6, 1.2, 1.2);
    drakeWings(m, d, 12, 8);
  },
});

const wyrmling = (): ModelDef => quad({
  key: 'wyrmling', voxel: 0.085, archetype: 'drake', body: [5, 4.6, 7.5], legH: 3, legW: 1.8, head: [5, 4.4, 4.6], headUp: 3, headIn: 2.4, neck: 2.6,
  snout: [3, 2.2, 2], jaw: true, tail: 'thick', tailLen: 7,
  colors: { body: 0x3f8f8a, belly: 0xe6e0a8, accent: 0x1f4f55, wing: 0x7fd0c0, eyes: 0xffe060 },
  anim: { swing: 0.6, bob: 0.5, runSpeed: 7, flap: 12 },
  detail: (m, d) => {
    for (const side of [-1, 1]) {
      // Frilled ears, one rib each.
      m.part(side < 0 ? 'earL' : 'earR', 'head', side * d.hw * 0.45, d.hy + 2.2, d.hz + 1.2);
      m.box('wing', side * (d.hw / 2 + 0.7), d.hy + 1.4, d.hz + 1.8, 0.5, 2.8, 1.8).box('wing', side * (d.hw / 2 + 0.9), d.hy + 2.2, d.hz + 3, 0.45, 2.4, 1, 0.9);
      m.box('accent', side * (d.hw / 2 + 0.75), d.hy + 2.6, d.hz + 2.1, 0.6, 0.4, 2.8);
    }
    m.part('head').box('accent', 0, d.hy + d.hh, d.hz + 0.2, 1, 0.9, 2).box('accent', 0, d.hy + d.hh + 0.3, d.hz + 1.8, 0.8, 1.1, 1.4, 1.2);
    m.pair('accent', d.hw / 2 - 1.2, d.hy + d.hh, d.hz + 1.6, 0.6, 0.9, 0.7, 1.3).pair('belly', d.hw / 2 + 0.1, d.hy + 0.6, d.hz - 0.8, 0.5, 1, 1.4);
    m.part('body');
    ridge(m, 'accent', d.bt + 0.1, -d.bl / 2 + 1.4, d.bl / 2 - 0.8, 4, 0.8, 1.1);
    for (let i = 0; i < 3; i++) m.box('belly', 0, d.by + 0.2 + i * 1.1, -d.bl / 2 - 0.15, d.bw - 1.4, 0.9, 1, 1 - (i % 2) * 0.07);
    m.part('tail2').pair('wing', 0.9, d.by + 1.1, d.bl / 2 + 6.4, 1.5, 0.4, 1.5).box('accent', 0, d.by + 1, d.bl / 2 + 6.4, 0.5, 0.6, 2);
    drakeWings(m, d, 6.5, 5);
  },
});

// ---------------------------------------------------------------------------------------- brutes

interface BruteDims {
  tw: number; th: number; td: number; legH: number;
  hw: number; hh: number; hd: number;
  /** Head base y, centre z and face z. */
  hy: number; hz: number; front: number;
  /** Arm centre x, shoulder y and fist y. */
  ax: number; sy: number; fy: number;
}

interface BruteSpec {
  key: string;
  voxel: number;
  torso: Triple;
  legH: number;
  legW: number;
  armW: number;
  armL: number;
  head: Triple;
  headUp?: number;
  colors: Colors;
  anim?: Partial<AnimParams>;
  detail?: (m: ModelBuilder, d: BruteDims) => void;
}

function bruteModel(s: BruteSpec): ModelDef {
  const m = new ModelBuilder(s.key, 'brute', s.voxel).colors(s.colors);
  const [tw, th, td] = s.torso;
  const [hw, hh, hd] = s.head;
  const legSlot = 'legs' in s.colors ? 'legs' : 'body';
  const fistSlot = 'fist' in s.colors ? 'fist' : 'accent';
  const lx = tw / 4 + 0.4;
  for (const side of [-1, 1]) {
    m.part(side < 0 ? 'legL' : 'legR', null, side * lx, s.legH, 0);
    m.box(legSlot, side * lx, 1, 0, s.legW, s.legH, s.legW + 0.4);
    m.box(legSlot, side * lx, 0, -0.6, s.legW + 0.5, 1.2, s.legW + 1.8, 0.82);
  }
  m.part('torso', null, 0, s.legH, 0);
  m.box('body', 0, s.legH, 0, tw, th, td);
  m.box('belly', 0, s.legH + 0.6, -td / 2 + 0.1, tw - 2.4, th * 0.5, 0.7);
  const hy = s.legH + th - 1.2 + (s.headUp ?? 0);
  const hz = -td / 4 - 0.4;
  const front = hz - hd / 2;
  m.part('head', 'torso', 0, hy + 0.4, hz + hd / 4);
  m.box('head' in s.colors ? 'head' : 'body', 0, hy, hz, hw, hh, hd);
  m.pair('eyes', hw / 4 + 0.3, hy + hh * 0.5, front - 0.05, 1.1, 1, 0.3);
  const ax = tw / 2 + s.armW / 2 - 0.2;
  const sy = s.legH + th - 1.4;
  const fy = sy + 1 - s.armL;
  for (const side of [-1, 1]) {
    m.part(side < 0 ? 'armL' : 'armR', 'torso', side * ax, sy, 0);
    m.box('body', side * ax, fy + 1.6, 0, s.armW, s.armL - 1.6, s.armW + 0.4);
    m.box(fistSlot, side * ax, fy, 0, s.armW + 0.9, 2.3, s.armW + 1.3, 0.92);
  }
  m.anchor('handR', 'armR', ax, fy + 1, -0.4, -HALF_PI, 0, 0);
  m.anchor('handL', 'armL', -ax, fy + 1, -0.4, -HALF_PI, 0, 0);
  s.detail?.(m, { tw, th, td, legH: s.legH, hw, hh, hd, hy, hz, front, ax, sy, fy });
  m.anim({ legH: s.legH, centerY: s.legH + th / 2, halfW: tw / 2, stride: s.legH * s.voxel * 4.4, hunch: 0.25, swing: 0.5, bob: 0.6, runSpeed: 7, ...s.anim });
  return m.build();
}

const golem = (): ModelDef => bruteModel({
  key: 'golem', voxel: 0.16, torso: [9, 7, 6], legH: 4, legW: 3, armW: 3, armL: 9, head: [4.6, 3.6, 4.6],
  colors: { body: 0x7a7f86, belly: 0x5a5e66, accent: 0x4f7a5a, core: 0x6fe0ff, eyes: 0x6fe0ff },
  anim: { hunch: 0.22, runSpeed: 5.5 },
  detail: (m, d) => {
    m.part('torso');
    m.box('core', 0, d.legH + 3.2, -d.td / 2 - 0.15, 2.2, 2.2, 0.6, 1.2);
    m.box('body', -3.4, d.legH + d.th - 0.4, 0.3, 3.6, 1.8, 5, 1.08);
    m.box('body', 3.2, d.legH + d.th - 0.4, -0.2, 3, 1.2, 4.4, 0.92);
    m.box('accent', -3.6, d.legH + d.th + 1.3, 0.6, 2.6, 0.5, 3);
    m.box('accent', 2.2, d.legH + d.th - 0.2, 2.6, 3, 1.6, 1);
    m.box('belly', 2, d.legH + 1, -d.td / 2 - 0.05, 0.6, 3.6, 0.4);
    m.part('armL').box('accent', -d.ax - 0.9, d.sy - 2, 0, 1.6, 2.2, 2.6);
    m.part('armR').box('core', d.ax, d.fy + 3.4, -1.75, 1.2, 1.2, 0.5, 1.2);
  },
});

const yeti = (): ModelDef => bruteModel({
  key: 'yeti', voxel: 0.14, torso: [8, 7.5, 6], legH: 4.5, legW: 2.6, armW: 2.8, armL: 9.5, head: [5.6, 5, 5],
  colors: { body: 0xe8eef2, belly: 0xb4c4d2, accent: 0x6f8aa0, horn: 0x47525e, eyes: 0x1c2a3a },
  anim: { hunch: 0.3, runSpeed: 7.5 },
  detail: (m, d) => {
    m.part('head');
    m.box('accent', 0, d.hy + 0.5, d.front - 0.1, d.hw - 1.8, d.hh - 2, 0.5);
    m.pair('horn', d.hw / 2 + 0.3, d.hy + d.hh - 1.8, d.hz + 0.6, 1.4, 1.3, 1.3);
    m.pair('horn', d.hw / 2 + 0.8, d.hy + d.hh - 1.2, d.hz + 0.6, 1, 2.6, 1);
    m.box('body', 0, d.hy + d.hh - 0.2, d.hz + 0.4, d.hw - 1.4, 1, d.hd - 1.2);
    m.part('jaw', 'head', 0, d.hy + 0.6, d.hz + 0.5);
    m.box('accent', 0, d.hy - 0.5, d.front + 1.2, d.hw - 2, 1, 3);
    m.pair('horn', 1, d.hy + 0.4, d.front + 0.15, 0.6, 0.9, 0.6, 1.9);
    m.part('torso');
    m.box('body', 0, d.legH + d.th - 0.6, 0.6, d.tw + 1.4, 1.8, d.td - 0.6);
    m.box('body', 0, d.legH - 0.8, 0, d.tw - 1, 1.2, d.td + 0.6);
    for (const side of [-1, 1]) m.part(side < 0 ? 'armL' : 'armR').box('body', side * d.ax, d.fy + 2.4, 0, 3.6, 2, 4);
  },
});

const bonewalker = (): ModelDef => bruteModel({
  key: 'bonewalker', voxel: 0.105, torso: [5.4, 6, 2.8], legH: 6, legW: 1.2, armW: 1.2, armL: 6.5, head: [4.4, 4.4, 4.4], headUp: 1.4,
  colors: { body: 0xe2dcc8, belly: 0x26222c, accent: 0x8a2f2f, fist: 0xe2dcc8, eyes: 0x6fffb0 },
  anim: { hunch: 0.1, swing: 0.65, bob: 0.4, runSpeed: 7 },
  detail: (m, d) => {
    m.part('torso');
    for (let i = 0; i < 3; i++) m.box('body', 0, d.legH + 1 + i * 1.5, -d.td / 2 - 0.1, d.tw - 0.6, 0.6, 0.6);
    m.box('body', 0, d.legH + d.th - 0.2, 0, 1.2, 1.6, 1.2);
    m.box('accent', 0, d.legH - 2.2, -1.5, d.tw - 1, 2.6, 0.4);
    m.box('accent', 0.6, d.legH - 3, 1.5, d.tw - 2.4, 3.2, 0.4, 0.85);
    m.part('head');
    m.pair('belly', d.hw / 4 + 0.3, d.hy + d.hh * 0.5 - 0.3, d.front + 0.2, 1.5, 1.6, 0.6);
    m.box('belly', 0, d.hy + 1, d.front + 0.05, 0.7, 0.9, 0.4);
    m.part('jaw', 'head', 0, d.hy + 0.5, d.hz + 1);
    m.box('body', 0, d.hy - 0.8, d.hz - 0.4, d.hw - 0.8, 0.9, d.hd - 1, 0.9);
  },
});

const imp = (): ModelDef => bruteModel({
  key: 'imp', voxel: 0.08, torso: [5, 5, 4], legH: 3.5, legW: 1.6, armW: 1.4, armL: 5.2, head: [5.6, 5, 5], headUp: 0.8,
  colors: { body: 0xb0413a, belly: 0xd98a5a, accent: 0x5a1e24, horn: 0x241c22, wing: 0x6a2430, eyes: 0xffe14a },
  anim: { hunch: 0.2, swing: 0.7, bob: 0.5, runSpeed: 8, flap: 18 },
  detail: (m, d) => {
    m.part('head');
    m.pair('horn', d.hw / 2 - 1, d.hy + d.hh - 0.2, d.hz, 1.1, 1.8, 1.1);
    m.pair('horn', d.hw / 2 - 0.5, d.hy + d.hh + 1.4, d.hz - 0.3, 0.8, 1.2, 0.8);
    m.pair('body', d.hw / 2 + 1, d.hy + 2, d.hz + 0.8, 2.2, 1.6, 0.7);
    m.box('accent', 0, d.hy + 0.7, d.front - 0.05, 3, 0.6, 0.4);
    m.part('tail', 'torso', 0, d.legH + 0.8, d.td / 2 - 0.3);
    m.box('body', 0, d.legH + 0.4, d.td / 2 + 2, 0.8, 0.8, 4.4);
    m.box('accent', 0, d.legH + 0.1, d.td / 2 + 4.8, 1.8, 1.4, 1.6);
    for (const side of [-1, 1]) {
      m.part(side < 0 ? 'wingL' : 'wingR', 'torso', side * 1.2, d.legH + d.th - 1, d.td / 2).order('YXZ');
      m.box('accent', side * 3.4, d.legH + d.th - 1.2, d.td / 2 + 0.4, 5, 0.7, 0.8);
      m.box('wing', side * 3.6, d.legH + d.th - 1.05, d.td / 2 + 2, 4.6, 0.4, 3);
      m.box('wing', side * 5.2, d.legH + d.th - 1.05, d.td / 2 + 3.2, 2, 0.4, 1.6, 0.9);
    }
  },
});

const treant = (): ModelDef => bruteModel({
  key: 'treant', voxel: 0.15, torso: [7, 9, 6], legH: 4, legW: 3, armW: 2.4, armL: 9.5, head: [6.4, 4, 5.6], headUp: 0.6,
  colors: { body: 0x6a4a30, belly: 0x8f6f4a, accent: 0x3e2a1a, leaf: 0x4f8a3a, eyes: 0xffd24a },
  anim: { hunch: 0.12, swing: 0.4, bob: 0.5, runSpeed: 5 },
  detail: (m, d) => {
    const top = d.hy + d.hh;
    m.part('head');
    m.box('leaf', 0, top - 0.6, 0.4, 11, 3.6, 9.6);
    m.box('leaf', 0, top + 3, 0.2, 8, 2.6, 7, 1.1);
    m.box('leaf', -1, top + 5.6, 0.6, 4.4, 1.6, 4, 1.2);
    m.box('leaf', 4.6, top + 1.2, -2.6, 3.4, 2.6, 3.4, 0.9);
    m.box('accent', 0, d.hy + 0.6, d.front + 0.1, 2.4, 0.7, 0.4);
    m.part('torso');
    m.box('accent', -1.8, d.legH + 1, -d.td / 2 - 0.05, 0.6, 5, 0.4);
    m.box('accent', 1.4, d.legH + 3, -d.td / 2 - 0.05, 0.6, 4, 0.4);
    m.box('leaf', 3, d.legH + 4, 2.9, 2.6, 1.8, 0.6);
    m.box('body', 0, d.legH - 0.8, 0, d.tw + 1.6, 1.6, d.td + 1.4, 0.9);
    for (const side of [-1, 1]) {
      m.part(side < 0 ? 'armL' : 'armR');
      m.box('body', side * (d.ax + 1.6), d.sy - 2.6, 0, 2.2, 0.9, 0.9);
      m.box('leaf', side * (d.ax + 2.8), d.sy - 3, 0, 2, 1.8, 2.2);
      m.box('accent', side * d.ax, d.fy - 0.9, -0.9, 0.7, 1.2, 0.7);
      m.box('accent', side * d.ax, d.fy - 0.9, 0.9, 0.7, 1.2, 0.7);
    }
  },
});

// ----------------------------------------------------------------------------------------- birds

interface BirdSpec {
  key: string;
  voxel: number;
  body: Triple;
  legH: number;
  head: Triple;
  headUp?: number;
  beak: Triple;
  span: number;
  chord: number;
  tailLen: number;
  /** Skin wings with finger ribs instead of feathers. */
  membrane?: boolean;
  colors: Colors;
  anim?: Partial<AnimParams>;
  detail?: (m: ModelBuilder, d: { top: number; hy: number; hz: number; hw: number; hh: number; hl: number; front: number }) => void;
}

function birdModel(s: BirdSpec): ModelDef {
  const m = new ModelBuilder(s.key, 'bird', s.voxel).colors(s.colors);
  const [bw, bh, bl] = s.body;
  const [hw, hh, hl] = s.head;
  const by = s.legH;
  const top = by + bh;
  const headSlot = 'head' in s.colors ? 'head' : 'body';
  m.part('body', null, 0, by + bh / 2, 0);
  m.box('body', 0, by, 0, bw, bh, bl);
  m.box('belly', 0, by - 0.2, -0.6, bw - 1, bh * 0.6, bl - 1.2);
  const hy = top - 1 + (s.headUp ?? 0);
  const hz = -bl / 2 - hl / 2 + 1.4;
  const front = hz - hl / 2;
  m.part('head', 'body', 0, hy + 0.4, hz + hl / 4);
  m.box(headSlot, 0, hy, hz, hw, hh, hl);
  m.box('beak', 0, hy + hh * 0.25, front - s.beak[2] / 2 + 0.3, s.beak[0], s.beak[1], s.beak[2] + 0.6);
  m.pair('eyes', hw / 2 - 0.1, hy + hh * 0.55, hz - hl / 5, 0.4, 1, 1);
  const wy = top - 1.5;
  for (const side of [-1, 1]) {
    m.part(side < 0 ? 'wingL' : 'wingR', 'body', side * (bw / 2 - 0.2), wy + 0.4, -bl / 8).order('YXZ');
    const x0 = bw / 2 - 0.2;
    if (s.membrane) {
      m.box('accent', side * (x0 + s.span / 2), wy + 0.1, -bl / 8 - s.chord * 0.3, s.span, 0.7, 0.8);
      m.box('wing', side * (x0 + s.span * 0.3), wy + 0.2, -bl / 8 + s.chord * 0.15, s.span * 0.6, 0.4, s.chord);
      m.box('wing', side * (x0 + s.span * 0.78), wy + 0.2, -bl / 8, s.span * 0.44, 0.4, s.chord * 0.66, 0.9);
      m.box('accent', side * (x0 + s.span * 0.6), wy + 0.15, -bl / 8 + s.chord * 0.1, 0.5, 0.55, s.chord * 0.8);
    } else {
      m.box('wing', side * (x0 + s.span * 0.3), wy, -bl / 8 + 0.2, s.span * 0.6, 0.8, s.chord);
      m.box('wing', side * (x0 + s.span * 0.76), wy + 0.1, -bl / 8 + 0.5, s.span * 0.48, 0.6, s.chord * 0.75, 0.92);
      m.box('accent', side * (x0 + s.span * 0.5), wy - 0.1, -bl / 8 + s.chord / 2 + 0.5, s.span * 0.9, 0.5, 1.3);
      m.box('accent', side * (x0 + s.span - 0.4), wy, -bl / 8 + 0.2, 1.2, 0.5, s.chord * 0.6);
    }
  }
  if (s.tailLen > 0) {
    m.part('tail', 'body', 0, by + bh * 0.55, bl / 2 - 0.4);
    m.box('wing', 0, by + bh * 0.45, bl / 2 + s.tailLen / 2 - 0.4, bw * 0.7, 0.7, s.tailLen);
    m.box('accent', 0, by + bh * 0.45 - 0.1, bl / 2 + s.tailLen - 0.2, bw * 0.85, 0.5, 1.2);
  }
  for (const side of [-1, 1]) {
    m.part(side < 0 ? 'legL' : 'legR', 'body', side * bw * 0.22, by + 0.3, 0.3);
    m.box('beak', side * bw * 0.22, 0, 0.3, 0.7, by + 0.4, 0.7, 0.9);
    m.box('beak', side * bw * 0.22, 0, -0.4, 1.3, 0.45, 1.9, 0.8);
  }
  s.detail?.(m, { top, hy, hz, hw, hh, hl, front });
  m.anim({ legH: by, centerY: by + bh / 2, halfW: bw / 2, stride: 1, swing: 0.7, bob: 0.4, runSpeed: 8, flap: 11, ...s.anim });
  return m.build();
}

const hawk = (): ModelDef => birdModel({
  key: 'hawk', voxel: 0.07, body: [4, 4.6, 7], legH: 2.5, head: [3.4, 3.4, 3.4], headUp: 0.4, beak: [1.2, 1.2, 1.6], span: 9.5, chord: 4.6, tailLen: 4,
  colors: { body: 0x7a5a3c, belly: 0xe8dcc0, wing: 0x5a4028, accent: 0x2a1e14, beak: 0xe8b030, eyes: 0x16120c },
  anim: { flap: 10 },
  detail: (m, d) => {
    m.part('head').box('beak', 0, d.hy + d.hh * 0.25 - 0.7, d.front - 1.4, 0.8, 0.9, 0.7, 0.85);
    m.box('accent', 0, d.hy + d.hh - 0.3, d.hz, d.hw - 0.8, 0.5, d.hl - 0.6);
  },
});

const vulture = (): ModelDef => birdModel({
  key: 'vulture', voxel: 0.1, body: [5, 5.6, 8], legH: 3.5, head: [2.8, 3, 3.2], headUp: 2.6, beak: [1.2, 1.4, 2.2], span: 11, chord: 5.6, tailLen: 4,
  colors: { body: 0x2e2a2e, belly: 0x3a363a, wing: 0x222024, accent: 0x6a6468, head: 0xd98a8a, beak: 0x4a4440, eyes: 0xf0d040 },
  anim: { flap: 7 },
  detail: (m, d) => {
    m.part('body').box('head', 0, d.top - 1.4, -3.4, 1.8, 3.4, 1.8, 0.9);
    m.box('accent', 0, d.top - 1, -3.2, 4.2, 1.5, 3.6, 2.1);
    m.part('head').box('beak', 0, d.hy + d.hh * 0.25 - 0.8, d.front - 1.9, 0.9, 1, 0.8, 0.8);
  },
});

const owl = (): ModelDef => birdModel({
  key: 'owl', voxel: 0.075, body: [5.6, 6.4, 5.4], legH: 1.4, head: [6.2, 5, 5], headUp: 0.6, beak: [1, 1.2, 0.5], span: 8, chord: 5, tailLen: 2.4,
  colors: { body: 0x8a6f52, belly: 0xe6d6b8, wing: 0x6a5038, accent: 0x3e2e20, beak: 0xe0b040, eyes: 0x16120c },
  anim: { flap: 9 },
  detail: (m, d) => {
    m.part('head');
    m.pair('belly', 1.5, d.hy + 1.4, d.front + 0.05, 2.4, 2.6, 0.4);
    m.pair('beak', 1.5, d.hy + 2, d.front - 0.1, 1.5, 1.5, 0.4, 1.1);
    m.pair('eyes', 1.5, d.hy + 2.3, d.front - 0.25, 0.8, 0.8, 0.3);
    m.pair('accent', d.hw / 2 - 0.8, d.hy + d.hh - 0.2, d.hz, 1.2, 1.5, 1.2);
  },
});

const bat = (): ModelDef => birdModel({
  key: 'bat', voxel: 0.065, body: [3.6, 4, 4.6], legH: 1.2, head: [4, 3.6, 3.4], headUp: 0.6, beak: [1.4, 1, 0.5], span: 9, chord: 5.4, tailLen: 0, membrane: true,
  colors: { body: 0x4a3e4e, belly: 0x7a6878, wing: 0x2e2636, accent: 0x6a587a, beak: 0xd98a9a, eyes: 0xff5a5a },
  anim: { flap: 16, alwaysAirborne: true, bob: 0.7 },
  detail: (m, d) => {
    m.part('head');
    m.pair('body', d.hw / 2 - 0.9, d.hy + d.hh - 0.3, d.hz + 0.4, 1.5, 2.8, 0.8);
    m.pair('beak', d.hw / 2 - 0.9, d.hy + d.hh + 0.1, d.hz + 0.05, 0.8, 1.8, 0.3);
    m.pair('belly', 0.8, d.hy + 0.2, d.front + 0.1, 0.5, 0.8, 0.4, 2);
  },
});

// ------------------------------------------------------------------------------------------ blob

const slime = (): ModelDef => {
  const m = new ModelBuilder('slime', 'blob', 0.1).colors({ body: 0x6fcf6a, belly: 0x4aa552, accent: 0xc8f5b8, core: 0xfff2a0, eyes: 0x16261a });
  m.part('body', null, 0, 0, 0);
  m.box('belly', 0, 0, 0, 9.6, 1.3, 9.6);
  m.box('body', 0, 0.6, 0, 9, 3.2, 9);
  m.box('body', 0, 3.8, 0, 7.4, 1.8, 7.4, 1.06);
  m.box('body', 0, 5.6, 0, 5, 1, 5, 1.12);
  m.box('accent', -2.2, 4.9, -2.2, 1.6, 0.9, 1.6);
  m.box('accent', -3.6, 3, -3.4, 1, 1.2, 1.4);
  m.pair('eyes', 1.8, 1.9, -4.55, 1.3, 1.9, 0.3);
  m.box('eyes', 0, 1.2, -4.55, 1.6, 0.5, 0.3);
  m.part('core', 'body', 0, 7.4, 0);
  m.box('core', 0, 6.4, 0, 1.8, 1.8, 1.8);
  m.box('core', 0, 8.2, 0, 1, 0.8, 1, 1.15);
  m.anim({ legH: 0, centerY: 3.3, halfW: 4.5, stride: 1.3, bob: 0.9, runSpeed: 5 });
  return m.build();
};

// --------------------------------------------------------------------------- arachnids and crabs

function sideLegs(m: ModelBuilder, count: number, x: number, y: number, z0: number, z1: number, reach: number, thick: number): void {
  for (const side of [-1, 1]) {
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const z = z0 + (z1 - z0) * t;
      const fan = (t - 0.5) * reach * 0.9;
      m.part(`leg${side < 0 ? 'L' : 'R'}${i + 1}`, 'body', side * x, y, z);
      m.box('legs', side * (x + reach / 2), y - thick / 2 + 0.8, z + fan * 0.6, reach + 0.4, thick, thick);
      m.box('legs', side * (x + reach), 0, z + fan, thick, y + 0.8 + thick / 2, thick, 0.85);
    }
  }
}

interface BugSpec {
  key: string;
  voxel: number;
  thorax: Triple;
  abdomen: Triple;
  clear: number;
  legs: number;
  reach: number;
  head: Triple;
  colors: Colors;
  anim?: Partial<AnimParams>;
  detail?: (m: ModelBuilder, d: { cy: number; tw: number; th: number; tl: number; aw: number; ah: number; al: number; back: number; hfront: number; hy: number }) => void;
}

function bug(s: BugSpec): ModelDef {
  const m = new ModelBuilder(s.key, 'arachnid', s.voxel).colors(s.colors);
  const [tw, th, tl] = s.thorax;
  const [aw, ah, al] = s.abdomen;
  const [hw, hh, hl] = s.head;
  const c = s.clear;
  m.part('body', null, 0, c + th / 2, 0);
  m.box('body', 0, c, -tl / 2, tw, th, tl);
  m.box('body', 0, c + 0.2, al / 2 - 0.6, aw, ah, al);
  m.box('belly', 0, c - 0.2, al / 2 - 0.6, aw - 1.2, 0.8, al - 1.2);
  const hy = c + 0.3;
  const hfront = -tl - hl + 0.6;
  m.part('head', 'body', 0, c + th / 2, -tl + 0.3);
  m.box('body', 0, hy, -tl - hl / 2 + 0.6, hw, hh, hl);
  m.pair('eyes', hw / 4 + 0.2, hy + hh - 1.1, hfront - 0.05, 0.8, 0.8, 0.3);
  sideLegs(m, s.legs, tw / 2 - 0.3, c + th * 0.5, -tl + 0.9, -0.4, s.reach, 0.8);
  s.detail?.(m, { cy: c, tw, th, tl, aw, ah, al, back: al - 0.6, hfront, hy });
  m.anim({ legH: c, centerY: c + th / 2, halfW: aw / 2, stride: 1.2, runSpeed: 7, ...s.anim });
  return m.build();
}

const beetle = (): ModelDef => bug({
  key: 'beetle', voxel: 0.09, thorax: [5, 3.6, 3.6], abdomen: [6.6, 4.6, 7], clear: 1.8, legs: 3, reach: 2.6, head: [3.6, 2.6, 2.4],
  colors: { body: 0x2e3a5a, belly: 0x1c2232, accent: 0x5f83c8, legs: 0x181c28, horn: 0x161a26, eyes: 0xffc040 },
  detail: (m, d) => {
    m.part('body');
    m.pair('accent', 1.75, d.cy + d.ah + 0.1, d.al / 2 - 0.6, 3.1, 0.5, d.al - 0.6);
    m.box('accent', 0, d.cy + d.th, -d.tl / 2, d.tw - 1, 0.5, d.tl - 0.6, 0.85);
    m.part('head');
    m.box('horn', 0, d.hy + 1, d.hfront - 1.5, 1, 1, 3.6);
    m.box('horn', 0, d.hy + 2, d.hfront - 3, 1, 1.6, 0.9);
    m.pair('horn', 0.8, d.hy + 3.2, d.hfront - 3, 0.8, 0.8, 0.8);
  },
});

const spider = (): ModelDef => bug({
  key: 'spider', voxel: 0.09, thorax: [4.6, 3, 4.4], abdomen: [6.6, 5, 7], clear: 2.6, legs: 4, reach: 4.6, head: [3.4, 2.4, 1.8],
  colors: { body: 0x3a3238, belly: 0x262026, accent: 0xc23b3b, legs: 0x2a2428, eyes: 0xff4040 },
  anim: { stride: 1.6, runSpeed: 8 },
  detail: (m, d) => {
    m.part('body');
    m.box('accent', 0, d.cy + d.ah + 0.05, d.al / 2 - 0.2, 1.4, 0.4, 3.6);
    m.box('accent', 0, d.cy + d.ah + 0.05, d.al / 2 - 0.2, 3.4, 0.4, 1.2);
    m.box('body', 0, d.cy + d.ah + 0.1, d.al / 2 + 0.6, d.aw - 2, 0.9, d.al - 3);
    m.part('head');
    m.pair('eyes', 0.5, d.hy + 0.5, d.hfront - 0.05, 0.5, 0.5, 0.3);
    m.pair('accent', 0.8, d.hy - 1.1, d.hfront + 0.3, 0.7, 1.5, 0.7);
  },
});

const scorpion = (): ModelDef => bug({
  key: 'scorpion', voxel: 0.1, thorax: [5.6, 2.6, 5], abdomen: [5, 2.4, 5], clear: 1.6, legs: 4, reach: 3, head: [4, 1.8, 1.6],
  colors: { body: 0x9a6a2e, belly: 0x6e4a20, accent: 0x5a2e1a, legs: 0x7a5226, sting: 0xe0c040, eyes: 0x140c0c },
  detail: (m, d) => {
    m.part('body');
    for (let i = 0; i < 3; i++) m.box('accent', 0, d.cy + 2.5, 0.4 + i * 1.5, 5.2, 0.35, 0.5);
    const z = d.back - 0.4;
    m.part('tail', 'body', 0, d.cy + 1.6, z);
    m.box('body', 0, d.cy + 0.8, z + 1.2, 2.2, 2, 2.8);
    m.box('body', 0, d.cy + 2.4, z + 2.4, 1.9, 4, 1.9, 0.92);
    m.part('tail2', 'tail', 0, d.cy + 6.2, z + 2.4);
    m.box('body', 0, d.cy + 5.6, z + 1.2, 1.7, 1.7, 3.4);
    m.box('sting', 0, d.cy + 4.2, z - 0.6, 1, 1.8, 1);
    for (const side of [-1, 1]) {
      const x = side * (d.tw / 2 + 0.8);
      m.part(side < 0 ? 'clawL' : 'clawR', 'body', side * (d.tw / 2 - 0.4), d.cy + 1.2, -d.tl + 0.6);
      m.box('body', x, d.cy + 0.6, -d.tl - 1.4, 1.4, 1.4, 4);
      m.box('accent', x + side * 0.3, d.cy + 0.2, -d.tl - 4.6, 2.6, 2.1, 3);
      m.box('accent', x + side * 1, d.cy + 0.5, -d.tl - 6.6, 0.9, 1.3, 1.6);
      m.box('accent', x - side * 0.7, d.cy + 0.5, -d.tl - 6.4, 0.8, 1.3, 1.2);
    }
  },
});

const mantis = (): ModelDef => bug({
  key: 'mantis', voxel: 0.1, thorax: [2.6, 2.6, 4], abdomen: [3.4, 2.8, 8], clear: 4, legs: 2, reach: 3.6, head: [1.6, 1.6, 1.2],
  colors: { body: 0x6faf3a, belly: 0xb8d870, accent: 0x3f7a2a, legs: 0x5a8f30, eyes: 0xffe060 },
  anim: { stride: 1.8, runSpeed: 8 },
  detail: (m, d) => {
    const ny = d.cy + d.th;
    m.part('body');
    m.box('body', 0, ny - 0.6, -d.tl + 0.4, 2.2, 3, 2.2);
    m.box('body', 0, ny + 2, -d.tl - 0.5, 2, 3.2, 2, 1.05);
    m.pair('accent', 0.9, d.cy + d.ah + 0.1, d.al / 2 - 0.2, 1.7, 0.45, d.al - 1);
    m.part('head');
    const hy = ny + 5;
    m.box('body', 0, hy, -d.tl - 1, 3.8, 2.2, 2.4);
    m.box('body', 0, hy - 0.8, -d.tl - 1.4, 1.8, 1, 1.6, 0.9);
    m.pair('eyes', 1.8, hy + 0.9, -d.tl - 1.4, 0.9, 1.3, 1.5);
    m.pair('accent', 0.7, hy + 2.2, -d.tl - 1.6, 0.4, 2.4, 0.4);
    for (const side of [-1, 1]) {
      const x = side * 1.7;
      m.part(side < 0 ? 'clawL' : 'clawR', 'body', side * 1.1, ny + 3.4, -d.tl - 0.6);
      m.box('legs', x, ny + 3, -d.tl - 2.4, 1, 1, 4);
      m.box('accent', x, ny - 1.4, -d.tl - 4.6, 0.9, 5, 1.3);
      m.box('accent', x, ny - 2.2, -d.tl - 4, 0.7, 1, 0.8, 0.85);
      m.box('eyes', x, ny + 0.4, -d.tl - 5.35, 0.5, 2.6, 0.4);
    }
  },
});

const crab = (): ModelDef => {
  const m = new ModelBuilder('crab', 'crab', 0.1).colors({ body: 0xc9503a, belly: 0xe8c8a0, accent: 0x8a2e22, legs: 0xb04430, eyes: 0x16120f });
  const c = 2;
  m.part('body', null, 0, c + 1.8, 0);
  m.box('body', 0, c, 0, 9.4, 3.4, 6.2);
  m.box('body', 0, c + 3.4, 0.2, 7.4, 0.9, 4.6, 1.08);
  m.box('belly', 0, c - 0.3, 0, 8, 0.9, 5);
  m.box('accent', 0, c + 4.3, 0.4, 3, 0.3, 2);
  m.pair('accent', 4.4, c + 1.2, 0.6, 0.9, 1.4, 3);
  m.pair('body', 1.5, c + 3.4, -2.6, 0.6, 1.8, 0.6);
  m.pair('eyes', 1.5, c + 5.2, -2.6, 1, 1, 1);
  sideLegs(m, 3, 4.2, c + 1.6, -1, 2.4, 3, 0.9);
  for (const side of [-1, 1]) {
    const big = side > 0 ? 1.25 : 1;
    const x = side * 4.6;
    m.part(side < 0 ? 'clawL' : 'clawR', 'body', side * 3.8, c + 1.6, -2.6);
    m.box('legs', x, c + 0.9, -4.2, 1.4, 1.4, 3.4);
    m.box('body', x + side * 0.2, c + 0.3, -6.6 - big, 2.4 * big, 2.4 * big, 3 * big);
    m.box('accent', x + side * 0.9 * big, c + 0.6, -8.4 - big * 2.4, 0.9 * big, 1.2 * big, 1.8 * big);
    m.box('accent', x - side * 0.6 * big, c + 0.6, -8.2 - big * 2.4, 0.8 * big, 1.1 * big, 1.3 * big);
  }
  m.anim({ legH: c, centerY: c + 1.8, halfW: 4.7, stride: 1.1, runSpeed: 6 });
  return m.build();
};

// ------------------------------------------------------------------------------ serpents and fish

interface SerpentSpec {
  key: string;
  voxel: number;
  seg: Triple;
  segs: number;
  /** Size of the last segment relative to the first. */
  taper: number;
  head: Triple;
  /** Height of the belly above the ground. */
  y0?: number;
  fish?: boolean;
  /** Pectoral fin length and chord. */
  fins?: [number, number];
  /** Height and length of the tail fin on the last segment. */
  tailFin?: [number, number];
  /** Height of a ridge along the back. */
  dorsal?: number;
  bands?: boolean;
  colors: Colors;
  anim?: Partial<AnimParams>;
  detail?: (m: ModelBuilder, d: { y0: number; w: number; h: number; l: number; hfront: number; hy: number; hw: number; hh: number; hl: number }) => void;
}

function serpentModel(s: SerpentSpec): ModelDef {
  const m = new ModelBuilder(s.key, 'serpent', s.voxel).colors(s.colors);
  const [w, h, l] = s.seg;
  const [hw, hh, hl] = s.head;
  const y0 = s.y0 ?? 0;
  m.part('body', null, 0, y0 + h * 0.3, l / 2);
  m.box('body', 0, y0, 0, w, h, l);
  m.box('belly', 0, y0 - 0.15, 0, w - 0.8, 0.7, l - 0.4);
  if (s.dorsal) m.box('accent', 0, y0 + h, 0.3, 0.6, s.dorsal, l - 1.2);
  const hy = y0 + (h - hh) / 2 + 0.2;
  const hfront = -l / 2 - hl + 0.6;
  m.part('head', 'body', 0, y0 + h / 2, -l / 2 + 0.3);
  m.box('body', 0, hy, -l / 2 - hl / 2 + 0.6, hw, hh, hl);
  m.pair('eyes', hw / 2 - 0.1, hy + hh - 1.3, hfront + hl * 0.35, 0.4, 0.9, 0.9);
  m.part('jaw', 'head', 0, hy + 0.4, -l / 2);
  m.box('belly', 0, hy - 0.5, -l / 2 - hl / 2 + 0.7, hw - 0.6, 0.8, hl - 0.4);
  let parent = 'body';
  let z = l / 2;
  for (let i = 1; i <= s.segs; i++) {
    const k = 1 - (1 - s.taper) * (i / s.segs);
    const sw = w * k;
    const sh = h * k;
    const name = `seg${i}`;
    m.part(name, parent, 0, y0 + h * 0.3, z);
    m.box('body', 0, y0 + (s.fish ? (h - sh) / 2 : 0), z + l / 2 - 0.1, sw, sh, l + 0.2, i % 2 ? 0.94 : 1);
    if (!s.fish) m.box('belly', 0, y0 - 0.15, z + l / 2, sw - 0.8 * k, 0.7, l - 0.4);
    if (s.bands && i % 2 === 1) m.box('accent', 0, y0 + sh - 0.3, z + l / 2, sw + 0.3, 0.45, l * 0.45);
    if (s.dorsal) m.box('accent', 0, y0 + (s.fish ? (h + sh) / 2 : sh), z + l / 2, 0.6, s.dorsal * k, l - 0.6);
    if (i === s.segs && s.tailFin) {
      const [fh, fl] = s.tailFin;
      m.box('accent', 0, y0 + h / 2 - fh / 2, z + l + fl / 2 - 0.3, 0.6, fh, fl);
    }
    parent = name;
    z += l;
  }
  if (s.fins) {
    const [fl, fc] = s.fins;
    for (const side of [-1, 1]) {
      m.part(side < 0 ? 'finL' : 'finR', 'body', side * (w / 2 - 0.2), y0 + h * 0.3, -l / 4);
      m.box('accent', side * (w / 2 + fl / 2 - 0.2), y0 + h * 0.3 - 0.25, -l / 4 + fc / 4, fl, 0.5, fc);
    }
  }
  s.detail?.(m, { y0, w, h, l, hfront, hy, hw, hh, hl });
  m.anim({
    legH: 0, centerY: y0 + h / 2, halfW: w / 2, stride: l * (s.segs + 1) * s.voxel * 0.9, wave: 0.34, runSpeed: 6, gait: s.fish ? 1 : 0, bob: 0.3,
    ...s.anim,
  });
  return m.build();
}

const serpentCreature = (): ModelDef => serpentModel({
  key: 'serpent', voxel: 0.1, seg: [3.2, 2.8, 4.6], segs: 6, taper: 0.35, head: [3.8, 2.6, 4.4], bands: true,
  colors: { body: 0x4f8a4a, belly: 0xd8cf8a, accent: 0x2a5236, tongue: 0xd04060, eyes: 0xffc020 },
  detail: (m, d) => {
    m.part('head');
    m.pair('accent', d.hw / 2 + 0.4, d.hy + 0.2, -d.l / 2 - 0.4, 1.2, d.hh - 0.4, 2.2);
    m.box('tongue', 0, d.hy + 0.5, d.hfront - 0.7, 0.5, 0.3, 1.6);
  },
});

const fish = (): ModelDef => serpentModel({
  key: 'fish', voxel: 0.075, seg: [2.6, 4.6, 4], segs: 3, taper: 0.35, head: [2.4, 4, 3], y0: 1.5, fish: true, fins: [2.4, 2], tailFin: [5, 2.6], dorsal: 1.6,
  colors: { body: 0x4f9ad0, belly: 0xe8f0f0, accent: 0xf0a030, eyes: 0x0e0e1c },
  anim: { wave: 0.4, stride: 1 },
});

const eel = (): ModelDef => serpentModel({
  key: 'eel', voxel: 0.09, seg: [2, 3, 4.4], segs: 6, taper: 0.4, head: [2.3, 2.9, 3.8], y0: 1, fish: true, fins: [1.6, 1.4], dorsal: 0.9, tailFin: [2.4, 1.6],
  colors: { body: 0x3a4a6a, belly: 0xc8c890, accent: 0x6fe0ff, eyes: 0xf4f4f4 },
  anim: { wave: 0.42 },
  detail: (m, d) => {
    m.part('jaw').pair('eyes', 0.6, d.hy + 0.2, d.hfront + 0.5, 0.35, 0.7, 0.35);
  },
});

const razorfin = (): ModelDef => serpentModel({
  key: 'razorfin', voxel: 0.12, seg: [4.6, 5, 6.5], segs: 3, taper: 0.3, head: [4.2, 4.2, 4.6], y0: 1.5, fish: true, fins: [4, 3], tailFin: [8, 3],
  colors: { body: 0x5a6a7a, belly: 0xe0e4e8, accent: 0x38444f, eyes: 0x0c0c0c },
  anim: { wave: 0.3, runSpeed: 8 },
  detail: (m, d) => {
    m.part('body');
    m.box('accent', 0, d.y0 + d.h, 0.6, 0.7, 2.2, 3.6);
    m.box('accent', 0, d.y0 + d.h + 2.2, 1.4, 0.7, 1.8, 2);
    m.part('head');
    m.box('body', 0, d.hy + 0.8, d.hfront - 0.8, d.hw - 1.4, d.hh - 1.8, 2);
    m.part('jaw');
    for (const x of [-1.2, 0, 1.2]) m.box('belly', x, d.hy + 0.3, d.hfront + 0.7, 0.5, 0.7, 0.5, 1.2);
  },
});

// ----------------------------------------------------------------------------------------- wisps

function addBits(m: ModelBuilder, count: number, cy: number, make: (i: number) => void): void {
  for (let i = 0; i < count; i++) {
    m.part(`bit${i}`, null, 0, cy, 0);
    make(i);
  }
}

const wispCreature = (): ModelDef => {
  const cy = 3;
  const m = new ModelBuilder('wisp', 'wisp', 0.08).colors({ body: 0xbfe8ff, core: 0xffffff, accent: 0x7fb8ff, eyes: 0x24405a }).unlit();
  m.part('core', null, 0, cy, 0);
  m.box('body', 0, cy - 2, 0, 4, 4, 4);
  m.box('core', 0, cy - 2.6, 0, 2.6, 5.2, 2.6);
  m.box('core', 0, cy - 1.3, 0, 5.2, 2.6, 2.6);
  m.box('core', 0, cy - 1.3, 0, 2.6, 2.6, 5.2);
  m.pair('eyes', 0.9, cy - 0.3, -2.65, 0.8, 1.2, 0.3);
  m.box('accent', 0, cy - 4.4, 0.6, 1.8, 2, 1.8);
  m.box('accent', 0, cy - 5.6, 1.2, 1, 1.4, 1);
  addBits(m, 3, cy, (i) => m.box(i === 1 ? 'core' : 'accent', 0, cy - 0.6, 0, 1.2, 1.2, 1.2));
  m.anim({ hover: 6, orbit: 4.6, bob: 1, alwaysAirborne: true, centerY: cy, runSpeed: 6 });
  return m.build();
};

const emberling = (): ModelDef => {
  const cy = 3.5;
  const m = new ModelBuilder('emberling', 'wisp', 0.09).colors({ body: 0xff8a2a, core: 0xfff0a0, accent: 0xd8381c, eyes: 0x3a1208 }).unlit();
  m.part('core', null, 0, cy, 0);
  m.box('accent', 0, 0.6, 0, 5.4, 2.4, 5.4);
  m.box('body', 0, 1.4, 0, 4.4, 3.6, 4.4);
  m.box('core', 0, 2, -0.2, 3, 2.6, 4.2);
  m.box('body', 0.3, 5, 0, 3, 2, 3);
  m.box('body', -0.4, 7, 0.2, 1.8, 1.6, 1.8, 1.1);
  m.box('core', -0.6, 8.6, 0.3, 0.9, 1, 0.9);
  m.pair('eyes', 1, 3, -2.35, 0.9, 1.3, 0.3);
  m.part('shell', null, 0, cy, 0);
  m.pair('accent', 3.3, 2.4, 0, 1.2, 2.6, 1.2);
  m.box('accent', 0, 2.2, 3.2, 1.2, 3, 1.2);
  addBits(m, 4, cy, (i) => m.box(i % 2 ? 'core' : 'body', 0, cy - 0.5, 0, 1, 1, 1));
  m.anim({ hover: 3, orbit: 5, bob: 0.8, alwaysAirborne: true, centerY: cy, runSpeed: 6 });
  return m.build();
};

const frostling = (): ModelDef => {
  const cy = 4;
  const m = new ModelBuilder('frostling', 'wisp', 0.09).colors({ body: 0xbfe6f5, core: 0xf2fbff, accent: 0x6fb0e0, eyes: 0x1c3a5a });
  m.part('core', null, 0, cy, 0);
  m.box('body', 0, 1.4, 0, 4, 5, 4);
  m.box('core', 0, 6.4, 0, 2.4, 3, 2.4);
  m.box('core', 0, 9.4, 0, 1.2, 1.6, 1.2, 1.1);
  m.box('accent', 0, 0, 0, 2.4, 1.4, 2.4);
  m.pair('eyes', 1, 3.6, -2.05, 0.9, 1.2, 0.3);
  m.part('shell', null, 0, cy, 0);
  m.pair('accent', 3, 3, 0, 1.4, 4.4, 1.4);
  m.box('accent', 0, 2.4, 3, 1.4, 5, 1.4, 0.92);
  m.box('accent', 0, 2.2, -3, 1.2, 1.6, 1.2);
  m.pair('core', 3, 7.4, 0, 0.8, 1.2, 0.8);
  addBits(m, 3, cy, () => {
    m.box('core', 0, cy - 0.4, 0, 2.2, 0.8, 0.8);
    m.box('core', 0, cy - 0.4, 0, 0.8, 0.8, 2.2);
    m.box('accent', 0, cy - 1.1, 0, 0.8, 2.2, 0.8);
  });
  m.anim({ hover: 3, orbit: 5.4, bob: 0.7, alwaysAirborne: true, centerY: cy, runSpeed: 5 });
  return m.build();
};

const stormmote = (): ModelDef => {
  const cy = 3;
  const m = new ModelBuilder('stormmote', 'wisp', 0.1).colors({ body: 0x5a6274, core: 0x7a8498, accent: 0xffe45a, eyes: 0xfff7c0 });
  m.part('core', null, 0, cy, 0);
  m.box('body', 0, 1, 0, 7, 3.4, 5);
  m.box('core', -1.4, 3.6, 0.2, 3.6, 2, 3.6);
  m.box('core', 1.8, 3.4, -0.4, 2.8, 1.6, 3);
  m.box('body', -3.4, 1.6, 0.4, 2, 2.2, 3.4, 0.9);
  m.box('body', 3.6, 1.4, 0, 1.8, 2, 3, 0.9);
  m.pair('eyes', 1.3, 2.4, -2.65, 1.1, 0.8, 0.3);
  m.box('accent', 0, -0.6, 0, 1, 1.8, 1);
  m.box('accent', 0.7, -1.8, 0, 1, 1.4, 1);
  addBits(m, 4, cy, (i) => {
    m.box('accent', 0, cy - 0.9, 0, 0.7, 1.8, 0.7);
    if (i % 2) m.box('accent', 0.5, cy - 1.5, 0, 0.7, 0.9, 0.7);
  });
  m.anim({ hover: 9, orbit: 5.6, bob: 0.9, alwaysAirborne: true, centerY: cy, runSpeed: 6 });
  return m.build();
};

// ---------------------------------------------------------------------------------------- plants

const shroomling = (): ModelDef => {
  const m = new ModelBuilder('shroomling', 'plant', 0.085).colors({ body: 0xe8dcc0, belly: 0xcfc0a0, cap: 0xc2453a, accent: 0xf4ead8, eyes: 0x1e1612 });
  for (const side of [-1, 1]) {
    m.part(side < 0 ? 'footL' : 'footR', null, side * 1.4, 1.4, 0);
    m.box('belly', side * 1.4, 0, -0.3, 1.8, 1.6, 2.6);
  }
  m.part('base', null, 0, 1.4, 0);
  m.box('body', 0, 1.2, 0, 4.6, 1.6, 4);
  m.part('stem', 'base', 0, 2.6, 0);
  m.box('body', 0, 2.6, 0, 4, 3.4, 3.6);
  m.pair('eyes', 0.9, 3.9, -1.85, 0.8, 1.2, 0.3);
  m.box('belly', 0, 3.1, -1.85, 1.2, 0.4, 0.3);
  m.part('head', 'stem', 0, 6, 0);
  m.box('cap', 0, 5.8, 0, 9, 1.8, 8.6);
  m.box('cap', 0, 7.6, 0, 7, 1.6, 6.6, 1.08);
  m.box('cap', 0, 9.2, 0, 4, 1, 3.8, 1.15);
  m.box('belly', 0, 5.4, 0, 7.6, 0.5, 7.2);
  m.box('accent', -2.6, 7.7, -2.2, 1.6, 1.6, 1.6);
  m.box('accent', 2.4, 7.5, 1.4, 1.8, 1.8, 1.8);
  m.box('accent', 0.6, 9.3, -0.6, 1.4, 1, 1.4);
  m.box('accent', 3.6, 6.2, -3.4, 1.2, 1.5, 1.2);
  for (const side of [-1, 1]) {
    m.part(side < 0 ? 'leafL' : 'leafR', 'stem', side * 2, 4.4, 0);
    m.box('body', side * 2.9, 3.4, 0, 1.8, 1.2, 1.4);
  }
  m.anim({ legH: 1.4, centerY: 5, halfW: 4.5, stride: 0.9, swing: 0.7, bob: 0.5, wave: 0.16, runSpeed: 5 });
  return m.build();
};

const vinecreeper = (): ModelDef => {
  const m = new ModelBuilder('vinecreeper', 'plant', 0.11).colors({ body: 0x4f8a3a, belly: 0x7a5a36, accent: 0x2e5a2a, bloom: 0xd05a9a, thorn: 0xe8e0b8, eyes: 0xffe060 });
  m.part('base', null, 0, 0, 0);
  m.box('belly', 0, 0, 0, 6, 2.2, 6);
  m.box('belly', 0, 2.2, 0, 4.4, 1, 4.4, 0.9);
  for (const [x, z] of [[-3.6, -1.6], [3.4, 1.2], [-1, 3.6], [1.6, -3.6]]) m.box('belly', x as number, 0, z as number, 2.2, 1, 2.2, 0.85);
  m.part('stem', 'base', 0, 3, 0);
  m.box('body', 0, 3, 0, 2.6, 4, 2.6);
  m.box('body', 0, 7, -0.6, 2.2, 3.6, 2.2, 1.06);
  m.box('accent', 0, 5, 0, 3, 0.6, 3);
  m.box('thorn', 1.5, 4, 0, 0.9, 0.6, 0.6);
  m.box('thorn', -1.5, 8.4, -0.6, 0.9, 0.6, 0.6);
  m.part('head', 'stem', 0, 10.4, -0.8);
  m.box('accent', 0, 10, -1, 4.6, 1, 4.6);
  m.box('bloom', 0, 11, -1.4, 4, 2.6, 4.4);
  m.pair('bloom', 2.6, 11.6, -1, 1.4, 2.6, 2.8, 0.9);
  m.box('bloom', 0, 13.6, -0.6, 3, 1.2, 2.6, 1.1);
  m.pair('eyes', 1, 12.2, -3.65, 0.8, 0.9, 0.3);
  m.part('jaw', 'head', 0, 11, -1);
  m.box('bloom', 0, 9.9, -2.8, 3.6, 1, 3, 0.85);
  for (const x of [-1.2, 0, 1.2]) m.box('thorn', x, 10.9, -3.9, 0.5, 0.7, 0.5);
  for (const side of [-1, 1]) {
    m.part(side < 0 ? 'leafL' : 'leafR', 'stem', side * 1.2, 6, 0);
    m.box('body', side * 3.4, 5.6, 0, 4.6, 0.8, 1.2);
    m.box('body', side * 6.4, 3.4, -0.4, 1, 3, 1.2, 0.92);
    m.box('accent', side * 6.4, 2.6, -1.4, 2.2, 0.8, 2.6);
    m.box('thorn', side * 4, 6.4, 0, 0.6, 0.7, 0.6);
  }
  m.anim({ legH: 0, centerY: 6, halfW: 3, stride: 1, bob: 0.4, wave: 0.2, runSpeed: 4 });
  return m.build();
};

const snapbloom = (): ModelDef => {
  const m = new ModelBuilder('snapbloom', 'plant', 0.12).colors({ body: 0x5a9a3f, belly: 0x3f7a30, accent: 0xb03a4a, mouth: 0x5a1626, thorn: 0xf0ead0, eyes: 0xffe060 });
  m.part('base', null, 0, 0, 0);
  m.box('belly', 0, 0, 0, 4, 1.6, 4);
  for (const [x, z, w, d] of [[-4, 0, 4.6, 2.6], [4, 0, 4.6, 2.6], [0, 4, 2.6, 4.6], [0, -3.6, 2.4, 3.4]]) m.box('body', x as number, 0, z as number, w as number, 0.8, d as number);
  m.part('stem', 'base', 0, 1.4, 0);
  m.box('body', 0, 1.4, 0, 2.2, 4, 2.2);
  m.box('body', 0, 5.4, -0.8, 2, 3, 2, 1.06);
  m.part('head', 'stem', 0, 8.4, -0.6);
  m.box('accent', 0, 8.6, -1.6, 6.4, 3, 6.6);
  m.box('accent', 0, 11.6, -1.2, 5, 1.2, 5, 1.1);
  m.box('mouth', 0, 8.3, -2, 5.4, 0.5, 5.4);
  for (const x of [-2.2, -0.8, 0.8, 2.2]) m.box('thorn', x, 7.4, -4.6, 0.6, 1.3, 0.6);
  for (const z of [-3.2, -1.6]) m.pair('thorn', 2.9, 7.5, z, 0.6, 1.2, 0.6);
  m.pair('eyes', 1.6, 10.2, -4.95, 1, 0.9, 0.3);
  m.box('body', 0, 12.8, -1, 1.6, 0.6, 1.6);
  m.part('jaw', 'head', 0, 8, 1.4);
  m.box('accent', 0, 5.8, -1.6, 6, 1.8, 6.4, 0.88);
  m.box('mouth', 0, 7.5, -2, 5, 0.5, 5.2);
  for (const x of [-1.6, 0, 1.6]) m.box('thorn', x, 7.6, -4.5, 0.6, 1.1, 0.6);
  for (const side of [-1, 1]) {
    m.part(side < 0 ? 'leafL' : 'leafR', 'stem', side * 1, 3, 0);
    m.box('body', side * 3.2, 2.8, 0, 4.4, 0.7, 2.4);
    m.box('belly', side * 5.6, 3.1, 0, 1.6, 0.6, 1.6);
  }
  m.anim({ legH: 0, centerY: 6, halfW: 3.3, stride: 1, bob: 0.3, wave: 0.18, runSpeed: 3 });
  return m.build();
};

const thornbulb = (): ModelDef => {
  const m = new ModelBuilder('thornbulb', 'plant', 0.1).colors({ body: 0x6a9a5a, belly: 0x4a7a44, accent: 0xf0c040, thorn: 0xf2ecd2, eyes: 0x16261a });
  for (const side of [-1, 1]) {
    m.part(side < 0 ? 'footL' : 'footR', null, side * 2, 1.4, 0);
    m.box('belly', side * 2, 0, -0.2, 2.2, 1.6, 3);
  }
  m.part('base', null, 0, 1.4, 0);
  m.box('belly', 0, 1.2, 0, 6, 1.2, 5.6);
  m.part('stem', 'base', 0, 2.2, 0);
  m.box('body', 0, 2.2, 0, 7.4, 5.4, 7);
  m.box('body', 0, 7.6, 0, 5.6, 1.4, 5.2, 1.06);
  for (const x of [-2.2, 0, 2.2]) m.box('belly', x, 2.4, 0, 0.7, 5.3, 7.3);
  m.pair('eyes', 1.5, 4.6, -3.55, 1, 1.4, 0.3);
  m.box('eyes', 0, 3.4, -3.55, 1.8, 0.5, 0.3);
  for (const [x, y, z] of [[-3.9, 5, -1], [3.9, 4, 1.4], [-3.9, 3.4, 2], [3.9, 6, -1.6], [1.2, 6.4, 3.7], [-1.8, 4, 3.7]]) {
    const sideways = Math.abs(x as number) > 3;
    m.box('thorn', x as number, y as number, z as number, sideways ? 1.2 : 0.5, 0.5, sideways ? 0.5 : 1.2);
  }
  m.part('head', 'stem', 0, 9, 0);
  m.box('accent', 0, 9, 0, 3.4, 0.8, 3.4);
  m.box('accent', 0, 9.8, 0, 1.6, 1, 1.6, 1.15);
  m.pair('accent', 2, 9.2, 0, 1.4, 0.5, 1.4, 0.9);
  for (const side of [-1, 1]) {
    m.part(side < 0 ? 'leafL' : 'leafR', 'stem', side * 3.6, 5, 0);
    m.box('body', side * 5, 4.4, 0, 2.6, 2, 2.2);
    m.box('body', side * 5.6, 6.4, 0, 1.6, 2.2, 1.8, 1.06);
    m.box('thorn', side * 6.6, 7, 0, 0.9, 0.5, 0.5);
  }
  m.anim({ legH: 1.4, centerY: 5, halfW: 3.7, stride: 1, swing: 0.6, bob: 0.4, wave: 0.1, runSpeed: 4 });
  return m.build();
};

/** Every creature model, in catalogue order. */
export const CREATURE_BUILDERS: ReadonlyArray<() => ModelDef> = [
  hound, fox, boar, stag, bear, hare, ram, lizard, toad, tortoise, crystalback,
  golem, yeti, bonewalker, imp, treant,
  hawk, vulture, owl, bat,
  slime,
  beetle, spider, scorpion, mantis, crab,
  serpentCreature, fish, eel, razorfin,
  wispCreature, emberling, frostling, stormmote,
  shroomling, vinecreeper, snapbloom, thornbulb,
  drake, wyrmling,
];
