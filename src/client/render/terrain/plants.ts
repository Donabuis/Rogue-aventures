/**
 * Procedural shapes for the small non-cube blocks (BlockDef.shape 'cross'): ground cover, flowers,
 * crops, mushrooms, bushes, vines and scatter such as pebbles, shells and fallen leaves. Cross-shaped
 * blocks that are objects rather than plants (torches, doors, crystals) are models in props.ts. Pure
 * TypeScript, used by the chunk mesher.
 *
 * Vegetation goes into the chunk's detail mesh: every vertex has an up-facing normal (so a plant is
 * lit like the ground it stands on), carries its height above the plant's root for the wind sway
 * and the distance fade of the detail material, and is drawn double-sided, so each quad is emitted
 * once. Vines and unknown fixtures go into the opaque mesh with real normals.
 *
 * Every shape is a pure function of the block and its position hash, stays inside its block cell
 * (lily pads lie just below it, on the water) and costs between 8 and 48 triangles.
 */
import { B, BLOCK_BY_ID, type BlockDef } from '../../../content/blocks';
import type { Builder } from './mesher';

/** Height above the root is stored per vertex in units of 1 / HEIGHT_SCALE blocks. */
export const HEIGHT_SCALE = 50;
/** The stiffness nibble of the packed light byte: 0 does not sway, 15 sways freely. */
export const FLEX_SHIFT = 4;
/** Bit of the packed light byte that marks plants hanging from the block above (the liquid bit of the other meshes). */
export const HANG_BIT = 4;

/** The occlusion bits of small things that vanish closer to the camera than other vegetation; the rest have 3. */
export const FINE_BITS = 2;

/** Cube neighbours of a small shape's cell, and where the same block or water continues. */
export const AROUND_NX = 1;
export const AROUND_PX = 2;
export const AROUND_NZ = 4;
export const AROUND_PZ = 8;
export const AROUND_BELOW = 16;
export const AROUND_SAME_ABOVE = 32;
export const AROUND_SAME_BELOW = 64;
export const AROUND_ABOVE = 128;
export const AROUND_LIQUID_BELOW = 256;
export const AROUND_SAME_NX = 512;
export const AROUND_SAME_PX = 1024;
export const AROUND_SAME_NZ = 2048;
export const AROUND_SAME_PZ = 4096;

const S_NONE = 0;
const S_TUFT = 1;
const S_DRY_TUFT = 2;
const S_SNOW_TUFT = 3;
const S_FERN = 4;
const S_BROADLEAF = 5;
const S_FLOWER = 6;
const S_HERB = 7;
const S_FLAX = 8;
const S_WHEAT = 9;
const S_REEDS = 10;
const S_SEAWEED = 11;
const S_MUSHROOM = 12;
const S_GLOWSHROOM = 13;
const S_FROSTCAP = 14;
const S_BUSH = 15;
const S_THORNBUSH = 16;
const S_DEAD_BUSH = 17;
const S_FIREBLOOM = 18;
const S_MOONPETAL = 19;
const S_SPORE_BLOOM = 20;
const S_PEBBLES = 21;
const S_CLOVER = 22;
const S_CATTAIL = 23;
const S_LAVENDER = 24;
const S_DAWNCUP = 25;
const S_HEATHER = 26;
const S_HANGING_MOSS = 27;
const S_LILY_PAD = 28;
const S_FALLEN_LEAVES = 29;
const S_TWIGS = 30;
const S_SMALL_ROCK = 31;
const S_SHELL = 32;
const S_BONES = 33;
const S_CORAL_FAN = 34;
const S_SUNSPIRE = 35;
const S_GLOW_MOSS = 36;
/** Shapes from here on are fixtures: they go into the opaque mesh. */
const S_VINES = 37;
const S_POST = 38;

/** Shapes that need the whole cell, so they are turned but not moved. */
const WIDE = new Set<number>([S_BUSH, S_THORNBUSH, S_FERN, S_BROADLEAF, S_HERB, S_HEATHER, S_LILY_PAD, S_FALLEN_LEAVES, S_PEBBLES, S_CORAL_FAN, S_GLOW_MOSS, S_CLOVER, S_TWIGS]);
/** Sway stiffness of the shapes that do not bend like grass, 0..15. */
const FLEX: Record<number, number> = {
  [S_BUSH]: 3, [S_THORNBUSH]: 3, [S_HEATHER]: 4, [S_MUSHROOM]: 2, [S_GLOWSHROOM]: 2, [S_FROSTCAP]: 2, [S_DEAD_BUSH]: 6, [S_SUNSPIRE]: 7,
  [S_CORAL_FAN]: 5, [S_CLOVER]: 6, [S_PEBBLES]: 0, [S_LILY_PAD]: 0, [S_FALLEN_LEAVES]: 0, [S_TWIGS]: 0, [S_SMALL_ROCK]: 0, [S_SHELL]: 0, [S_BONES]: 0,
  [S_GLOW_MOSS]: 0,
};

const SHAPE_BY_ID: Record<number, number> = {
  [B.TALL_GRASS]: S_TUFT, [B.DRY_TUFT]: S_DRY_TUFT, [B.SNOW_TUFT]: S_SNOW_TUFT, [B.FERN]: S_FERN, [B.BROADLEAF]: S_BROADLEAF,
  [B.FLOWER_RED]: S_FLOWER, [B.FLOWER_YELLOW]: S_FLOWER, [B.FLOWER_BLUE]: S_FLOWER, [B.FLOWER_WHITE]: S_FLOWER,
  [B.SUNLEAF]: S_HERB, [B.FLAX]: S_FLAX, [B.WHEAT]: S_WHEAT, [B.REEDS]: S_REEDS, [B.SEAWEED]: S_SEAWEED,
  [B.MUSHROOM_RED]: S_MUSHROOM, [B.GLOWSHROOM]: S_GLOWSHROOM, [B.FROSTCAP]: S_FROSTCAP, [B.BERRY_BUSH]: S_BUSH,
  [B.THORNBUSH]: S_THORNBUSH, [B.DEAD_BUSH]: S_DEAD_BUSH, [B.FIREBLOOM]: S_FIREBLOOM, [B.MOONPETAL]: S_MOONPETAL,
  [B.SPORE_BLOOM]: S_SPORE_BLOOM, [B.VINES]: S_VINES, [B.PEBBLES]: S_PEBBLES, [B.CLOVER]: S_CLOVER,
  [B.CATTAIL]: S_CATTAIL, [B.LAVENDER]: S_LAVENDER, [B.DAWNCUP]: S_DAWNCUP, [B.HEATHER]: S_HEATHER, [B.HANGING_MOSS]: S_HANGING_MOSS,
  [B.LILY_PAD]: S_LILY_PAD, [B.FALLEN_LEAVES]: S_FALLEN_LEAVES, [B.TWIGS]: S_TWIGS, [B.SMALL_ROCK]: S_SMALL_ROCK, [B.SHELL]: S_SHELL,
  [B.BONES]: S_BONES, [B.CORAL_FAN]: S_CORAL_FAN, [B.SUNSPIRE]: S_SUNSPIRE, [B.GLOW_MOSS]: S_GLOW_MOSS,
};

/** Flat scatter and plants under water: they only show from close by, so distant chunks leave them out. */
const FINE = new Set<number>([
  S_PEBBLES, S_CLOVER, S_FALLEN_LEAVES, S_TWIGS, S_SMALL_ROCK, S_SHELL, S_BONES, S_GLOW_MOSS, S_LILY_PAD, S_SEAWEED, S_CORAL_FAN,
]);

/** Shape code of a block, or 0 when it is not a cross-shaped block. Blocks this file does not know get a generic shape. */
export function plantShape(def: BlockDef): number {
  if (def.shape !== 'cross') return S_NONE;
  return SHAPE_BY_ID[def.id] ?? (def.tags.includes('plant') ? (def.climbable ? S_VINES : S_TUFT) : S_POST);
}

/** True for the shapes whose glow pulses. */
export const plantPulses = (shape: number): boolean => shape === S_GLOW_MOSS;

/** True for shapes that belong in the detail mesh (vegetation), false for fixtures. */
export const isDetailShape = (shape: number): boolean => shape !== S_NONE && shape < S_VINES;

/** Upper bound of the vertices and indices one shape emits, for reserving buffer space. */
export const PLANT_MAX_VERTS = 128;
export const PLANT_MAX_INDICES = 192;

// --- pen state: the shape being drawn ---

let out: Builder;
let ox = 0;
let oy = 0;
let oz = 0;
/** Offset of the shape inside its cell and its rotation about the cell centre. */
let jx = 0;
let jz = 0;
let rc = 1;
let rs = 0;
let nx = 0;
let ny = 127;
let nz = 0;
/** Root and tip colour; `vert` blends between them. */
let ar = 0;
let ag = 0;
let ab = 0;
let br = 0;
let bg = 0;
let bb = 0;
let lSky = 0;
let lBlk = 0;
let lPack = 0;
let lGlow = 0;
/** Blocks of the same plant below this cell, and the height scale (0 for fixtures). */
let hBase = 0;
let hScale = 0;
let under = false;
/** The shape hangs from the block above: its height counts down from the ceiling. */
let hanging = false;
let rng = 1;

function rnd(): number {
  rng ^= rng << 13;
  rng ^= rng >>> 17;
  rng ^= rng << 5;
  return (rng >>> 0) / 4294967296;
}

const span = (lo: number, hi: number): number => lo + (hi - lo) * rnd();

/** One colour for the whole shape part, with separate brightness at the root and at the tip. */
function paint(hex: number, rootMul = 1, tipMul = rootMul): void {
  const r = (hex >> 16) & 255;
  const g = (hex >> 8) & 255;
  const b = hex & 255;
  ar = r * rootMul;
  ag = g * rootMul;
  ab = b * rootMul;
  br = r * tipMul;
  bg = g * tipMul;
  bb = b * tipMul;
}

/** Root colour `a` blending into tip colour `b`. */
function paint2(a: number, aMul: number, b: number, bMul: number): void {
  ar = ((a >> 16) & 255) * aMul;
  ag = ((a >> 8) & 255) * aMul;
  ab = (a & 255) * aMul;
  br = ((b >> 16) & 255) * bMul;
  bg = ((b >> 8) & 255) * bMul;
  bb = (b & 255) * bMul;
}

/** Shift the current colour's channels, for the two or three tones of one plant. */
function tone(r: number, g: number, b: number): void {
  ar *= r;
  ag *= g;
  ab *= b;
  br *= r;
  bg *= g;
  bb *= b;
}

function normal(x: number, y: number, z: number): void {
  nx = Math.round((x * rc + z * rs) * 127);
  ny = y * 127;
  nz = Math.round((-x * rs + z * rc) * 127);
}

/** Add a vertex at cell-local (x, y, z); `k` blends from the root colour (0) to the tip colour (1). */
function vert(x: number, y: number, z: number, k: number): void {
  const px = x - 0.5;
  const pz = z - 0.5;
  let wx = 0.5 + px * rc + pz * rs + jx;
  let wz = 0.5 - px * rs + pz * rc + jz;
  wx = wx < 0 ? 0 : wx > 1 ? 1 : wx;
  wz = wz < 0 ? 0 : wz > 1 ? 1 : wz;
  const wy = y > 1 ? 1 : y;
  const r = ar + (br - ar) * k;
  const g = ag + (bg - ag) * k;
  const b = ab + (bb - ab) * k;
  const h = Math.max(0, hanging ? 1 - wy : hBase + wy) * hScale + 0.5;
  out.vertex(
    ox + wx, oy + wy, oz + wz, nx, ny, nz, r > 255 ? 255 : r, g > 255 ? 255 : g, b > 255 ? 255 : b, h > 255 ? 255 : h,
    lSky, lBlk, lPack, lGlow,
  );
}

function quad(
  x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, x2: number, y2: number, z2: number,
  x3: number, y3: number, z3: number, k0: number, k1: number, k2: number, k3: number,
): void {
  const base = out.nv;
  vert(x0, y0, z0, k0);
  vert(x1, y1, z1, k1);
  vert(x2, y2, z2, k2);
  vert(x3, y3, z3, k3);
  out.quad(base, under);
}

function tri(
  x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, x2: number, y2: number, z2: number,
  k0: number, k1: number, k2: number,
): void {
  const base = out.nv;
  vert(x0, y0, z0, k0);
  vert(x1, y1, z1, k1);
  vert(x2, y2, z2, k2);
  out.tri(base, under);
}

const FACE_TOP = 1;
const FACE_BOTTOM = 2;
const FACE_SIDES = 4;
const FACE_ALL = FACE_TOP | FACE_BOTTOM | FACE_SIDES;

/**
 * Axis-aligned box with outward winding. Vegetation has no real normals, so its faces are told
 * apart by brightness instead: the top is the tip colour, the sides fall off towards the root colour.
 */
function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, faces: number): void {
  const veg = hScale !== 0;
  if (faces & FACE_TOP) {
    if (!veg) normal(0, 1, 0);
    quad(x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0, 1, 1, 1, 1);
  }
  if (faces & FACE_BOTTOM) {
    if (!veg) normal(0, -1, 0);
    quad(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, 0, 0, 0);
  }
  if (faces & FACE_SIDES) {
    if (!veg) normal(1, 0, 0);
    quad(x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1, 0.45, 0.75, 0.75, 0.45);
    if (!veg) normal(-1, 0, 0);
    quad(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, 0.3, 0.3, 0.6, 0.6);
    if (!veg) normal(0, 0, 1);
    quad(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0.4, 0.4, 0.7, 0.7);
    if (!veg) normal(0, 0, -1);
    quad(x0, y0, z0, x0, y1, z0, x1, y1, z0, x1, y0, z0, 0.2, 0.5, 0.5, 0.2);
  }
}

/** A tapered blade from (bx, y0, bz) to a tip `h` higher that leans by (lx, lz); `a` turns its flat side. */
function blade(bx: number, y0: number, bz: number, a: number, halfW: number, h: number, lx: number, lz: number, taper: number): void {
  const wx = Math.cos(a) * halfW;
  const wz = Math.sin(a) * halfW;
  const tx = bx + lx;
  const tz = bz + lz;
  quad(
    bx - wx, y0, bz - wz, bx + wx, y0, bz + wz, tx + wx * taper, y0 + h, tz + wz * taper, tx - wx * taper, y0 + h, tz - wz * taper,
    0, 0, 1, 1,
  );
}

/** Two crossed blades: a stem that reads from every side. */
function stem(bx: number, bz: number, halfW: number, h: number, lx: number, lz: number): void {
  blade(bx, 0, bz, 0.6, halfW, h, lx, lz, 1);
  blade(bx, 0, bz, 0.6 + Math.PI / 2, halfW, h, lx, lz, 1);
}

/** A four-sided pyramid standing on y0 with its apex `h` higher. */
function pyramid(cx: number, y0: number, cz: number, half: number, h: number): void {
  const x0 = cx - half;
  const x1 = cx + half;
  const z0 = cz - half;
  const z1 = cz + half;
  const veg = hScale !== 0;
  if (!veg) normal(1, 0, 0);
  tri(x1, y0, z0, cx, y0 + h, cz, x1, y0, z1, 0.3, 1, 0.3);
  if (!veg) normal(-1, 0, 0);
  tri(x0, y0, z0, x0, y0, z1, cx, y0 + h, cz, 0.1, 0.1, 1);
  if (!veg) normal(0, 0, 1);
  tri(x0, y0, z1, x1, y0, z1, cx, y0 + h, cz, 0.2, 0.2, 1);
  if (!veg) normal(0, 0, -1);
  tri(x0, y0, z0, cx, y0 + h, cz, x1, y0, z0, 0, 1, 0);
}

// --- vegetation ---

/** A tuft of blades: `tall` is the height of the tallest blade, `spread` how far the blades lean out. */
function tuft(root: number, tip: number, count: number, tall: number, spread: number, halfW: number): void {
  const shade = span(0.9, 1.08);
  for (let i = 0; i < count; i++) {
    const bx = span(0.36, 0.64);
    const bz = span(0.36, 0.64);
    paint2(root, 0.66 * shade, tip, 1.06 * shade);
    const t = rnd();
    if (t < 0.34) tone(1.14, 1.04, 0.74);
    else if (t < 0.6) tone(0.8, 0.9, 0.92);
    blade(
      bx, 0, bz, rnd() * Math.PI, halfW * span(0.8, 1.2), tall * span(0.55, 1),
      (bx - 0.5) * spread + span(-0.07, 0.07), (bz - 0.5) * spread + span(-0.07, 0.07), 0.15,
    );
  }
}

/** Arching fronds around the centre: each rises to a crest and droops to its tip. */
function fronds(hex: number, count: number, reach: number, tall: number, halfW: number): void {
  const shade = span(0.88, 1.08);
  const turn = rnd() * Math.PI * 2;
  for (let i = 0; i < count; i++) {
    const a = turn + (i / count) * Math.PI * 2 + span(-0.25, 0.25);
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const wx = -dz * halfW;
    const wz = dx * halfW;
    const r1 = reach * span(0.42, 0.55);
    const r2 = reach * span(0.85, 1);
    const h1 = tall * span(0.8, 1);
    const h2 = h1 * span(0.35, 0.6);
    paint(hex, 0.6 * shade, 0.98 * shade);
    if (i & 1) tone(0.84, 0.94, 0.9);
    else if (i % 4 === 0) tone(1.16, 1.06, 0.8);
    const mx = 0.5 + dx * r1;
    const mz = 0.5 + dz * r1;
    quad(0.5 - wx * 0.3, 0, 0.5 - wz * 0.3, 0.5 + wx * 0.3, 0, 0.5 + wz * 0.3, mx + wx, h1, mz + wz, mx - wx, h1, mz - wz, 0, 0, 0.8, 0.8);
    const tx = 0.5 + dx * r2;
    const tz = 0.5 + dz * r2;
    quad(mx - wx, h1, mz - wz, mx + wx, h1, mz + wz, tx + wx * 0.2, h2, tz + wz * 0.2, tx - wx * 0.2, h2, tz - wz * 0.2, 0.8, 0.8, 1, 1);
  }
}

const STEM_GREEN = 0x4f8f3a;

/** A flower: thin stem, two leaves, and a small boxy head with a centre dot. */
function flower(id: number, hex: number): void {
  let headW = span(0.16, 0.22);
  let headH = headW * 0.55;
  let tall = span(0.42, 0.66);
  let centre = 0xf2c230;
  if (id === B.FLOWER_YELLOW) {
    headW = span(0.19, 0.25);
    headH = 0.07;
    centre = 0x9a5a1e;
  } else if (id === B.FLOWER_BLUE) {
    headW = span(0.15, 0.18);
    headH = headW * 1.05;
    tall = span(0.4, 0.58);
    centre = 0xdfeaff;
  } else if (id === B.FLOWER_WHITE) {
    headW = span(0.15, 0.19);
    tall = span(0.4, 0.54);
  }
  const lx = span(-0.06, 0.06);
  const lz = span(-0.06, 0.06);
  paint(STEM_GREEN, 0.7, 1);
  stem(0.5, 0.5, 0.018, tall, lx, lz);
  const a = rnd() * Math.PI;
  blade(0.5, 0, 0.5, a + 1.57, 0.05, span(0.14, 0.24), Math.cos(a) * 0.16, Math.sin(a) * 0.16, 0.2);
  blade(0.5, 0, 0.5, a + 1.57, 0.05, span(0.12, 0.2), -Math.cos(a) * 0.15, -Math.sin(a) * 0.15, 0.2);
  const shade = span(0.92, 1.08);
  const hx = 0.5 + lx;
  const hz = 0.5 + lz;
  const hw = headW / 2;
  paint(hex, 0.62 * shade, 1.04 * shade);
  box(hx - hw, tall, hz - hw, hx + hw, tall + headH, hz + hw, FACE_TOP | FACE_SIDES);
  paint(centre, 1);
  const c = hw * 0.42;
  quad(hx - c, tall + headH + 0.006, hz - c, hx - c, tall + headH + 0.006, hz + c, hx + c, tall + headH + 0.006, hz + c, hx + c, tall + headH + 0.006, hz - c, 1, 1, 1, 1);
}

/** Sunleaf: a low rosette of bright leaves around a golden spike. */
function herb(hex: number): void {
  const turn = rnd() * 6.28;
  const shade = span(0.92, 1.06);
  for (let i = 0; i < 5; i++) {
    const a = turn + i * 1.2566 + span(-0.2, 0.2);
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const reach = span(0.24, 0.34);
    const hw = 0.07;
    paint(hex, 0.62 * shade, 1.02 * shade);
    if (i & 1) tone(0.9, 0.96, 0.8);
    const tx = 0.5 + dx * reach;
    const tz = 0.5 + dz * reach;
    const h = span(0.1, 0.2);
    quad(0.5 + dz * hw * 0.4, 0.02, 0.5 - dx * hw * 0.4, 0.5 - dz * hw * 0.4, 0.02, 0.5 + dx * hw * 0.4, tx - dz * hw, h, tz + dx * hw, tx + dz * hw, h, tz - dx * hw, 0, 0, 1, 1);
  }
  paint2(hex, 0.8, 0xf2d24a, 1.05);
  stem(0.5, 0.5, 0.022, span(0.26, 0.36), 0, 0);
}

/** Thin stalks, each with a small head: flax. */
function flax(hex: number): void {
  for (let i = 0; i < 3; i++) {
    const bx = span(0.3, 0.7);
    const bz = span(0.3, 0.7);
    const h = span(0.5, 0.78);
    const lx = span(-0.07, 0.07);
    const lz = span(-0.07, 0.07);
    const a = rnd() * Math.PI;
    paint(0x7f9a52, 0.68, 1);
    blade(bx, 0, bz, a, 0.016, h, lx, lz, 1);
    paint(hex, 0.8, 1.05);
    blade(bx + lx, h - 0.05, bz + lz, a, 0.05, 0.1, 0, 0, 1);
    blade(bx + lx, h - 0.05, bz + lz, a + 1.57, 0.05, 0.1, 0, 0, 1);
  }
}

/** Tall straw-coloured stalks with a heavier ear at the top: wheat. */
function wheat(hex: number): void {
  const shade = span(0.92, 1.06);
  for (let i = 0; i < 5; i++) {
    const bx = span(0.26, 0.74);
    const bz = span(0.26, 0.74);
    const h = span(0.5, 0.72);
    const lx = span(-0.05, 0.05);
    const lz = span(-0.05, 0.05);
    const a = rnd() * Math.PI;
    paint2(0x9aa04a, 0.7 * shade, hex, 0.92 * shade);
    blade(bx, 0, bz, a, 0.016, h, lx, lz, 1);
    paint(hex, 0.9 * shade, 1.08 * shade);
    blade(bx + lx, h, bz + lz, a, 0.036, span(0.16, 0.22), lx * 0.6, lz * 0.6, 0.5);
  }
}

/** Reed stalks that line up with the reeds above and below; the top block gets cattail heads. */
function reeds(hex: number, around: number): void {
  const top = (around & AROUND_SAME_ABOVE) === 0;
  for (let i = 0; i < 4; i++) {
    // Every stalk draws the same random numbers whether or not it is the top block, so stacked blocks line up.
    const bx = span(0.22, 0.78);
    const bz = span(0.22, 0.78);
    const a = rnd() * Math.PI;
    const tall = span(0.62, 0.84);
    const h = top ? tall : 1;
    const head = rnd() < 0.55;
    const lx = span(-0.12, 0.12);
    const lz = span(-0.12, 0.12);
    paint(hex, hBase > 0 ? 0.92 : 0.66, 1);
    if (i & 1) tone(0.88, 0.95, 0.85);
    blade(bx, 0, bz, a, 0.02, h, 0, 0, top && !head ? 0.2 : 1);
    if (top && head) {
      paint(0x6a4a2a, 0.9, 1.05);
      blade(bx, h, bz, a, 0.034, 0.15, 0, 0, 0.8);
    } else {
      paint(hex, 0.8, 1.02);
      blade(bx, top ? h * 0.3 : 0.3, bz, a + 1.2, 0.03, 0.3, lx, lz, 0.15);
    }
  }
}

/** Seaweed ribbons that zigzag once per block, so stacked blocks join up (same random numbers in every block). */
function seaweed(hex: number, around: number): void {
  const top = (around & AROUND_SAME_ABOVE) === 0;
  for (let i = 0; i < 3; i++) {
    const bx = span(0.24, 0.76);
    const bz = span(0.24, 0.76);
    const a = rnd() * Math.PI;
    const wx = Math.cos(a) * 0.06;
    const wz = Math.sin(a) * 0.06;
    const sx = -Math.sin(a) * 0.09;
    const sz = Math.cos(a) * 0.09;
    const tall = span(0.55, 0.95);
    const h = top ? tall : 1;
    const taper = top ? 0.2 : 1;
    paint(hex, 0.74, 1);
    if (i === 1) tone(0.85, 1.05, 0.9);
    quad(bx - wx, 0, bz - wz, bx + wx, 0, bz + wz, bx + sx + wx, h * 0.5, bz + sz + wz, bx + sx - wx, h * 0.5, bz + sz - wz, 0, 0, 0.5, 0.5);
    quad(bx + sx - wx, h * 0.5, bz + sz - wz, bx + sx + wx, h * 0.5, bz + sz + wz, bx + wx * taper, h, bz + wz * taper, bx - wx * taper, h, bz - wz * taper, 0.5, 0.5, 1, 1);
  }
}

/** A stout mushroom: boxy stem, wide cap with a pale spot. */
function mushroom(hex: number): void {
  const sh = span(0.16, 0.26);
  const cw = span(0.15, 0.2);
  const ch = span(0.1, 0.14);
  paint(0xe8dcc8, 0.72, 1);
  box(0.45, 0, 0.45, 0.55, sh, 0.55, FACE_SIDES);
  const shade = span(0.92, 1.06);
  paint(hex, 0.6 * shade, 1.02 * shade);
  box(0.5 - cw, sh, 0.5 - cw, 0.5 + cw, sh + ch, 0.5 + cw, FACE_ALL);
  const dome = cw * 0.62;
  const y = sh + ch + 0.05;
  paint(hex, 0.86 * shade, 1.14 * shade);
  box(0.5 - dome, sh + ch, 0.5 - dome, 0.5 + dome, y, 0.5 + dome, FACE_TOP | FACE_SIDES);
  paint(0xf6efe2, 1);
  const dot = (x: number, h: number, z: number, d: number): void => quad(x, h, z, x, h, z + d, x + d, h, z + d, x + d, h, z, 1, 1, 1, 1);
  dot(0.5 + span(-0.07, 0.0), y + 0.006, 0.5 + span(-0.07, 0.0), 0.06);
  dot(0.5 + dome + 0.01, sh + ch + 0.006, 0.5 + span(-0.1, 0.05), 0.045);
  dot(0.5 + span(-0.1, 0.05), sh + ch + 0.006, 0.5 - dome - 0.05, 0.045);
}

/** A tall glowing mushroom with a small one beside it. Only the caps glow. */
function glowshroom(hex: number, glow: number): void {
  const sh = span(0.26, 0.42);
  const cw = span(0.09, 0.12);
  lGlow = 0;
  paint(0xbfe6dc, 0.6, 0.95);
  stem(0.46, 0.48, 0.022, sh, 0, 0);
  lGlow = glow;
  paint(hex, 0.7, 1.05);
  box(0.46 - cw, sh, 0.48 - cw, 0.46 + cw, sh + 0.1, 0.48 + cw, FACE_TOP | FACE_SIDES);
  const a = rnd() * 6.28;
  const bx = 0.5 + Math.cos(a) * 0.24;
  const bz = 0.5 + Math.sin(a) * 0.24;
  const h = span(0.08, 0.14);
  lGlow = 0;
  paint(0xbfe6dc, 0.6, 0.95);
  blade(bx, 0, bz, a, 0.02, h, 0, 0, 1);
  lGlow = glow;
  paint(hex, 0.7, 1.05);
  pyramid(bx, h, bz, 0.07, 0.08);
}

/** A cluster of small pointed caps: frostcap. */
function frostcap(hex: number, glow: number): void {
  const count = rnd() < 0.5 ? 2 : 3;
  const turn = rnd() * 6.28;
  for (let i = 0; i < count; i++) {
    const a = turn + i * 2.2;
    const r = i === 0 ? 0.04 : span(0.16, 0.24);
    const bx = 0.5 + Math.cos(a) * r;
    const bz = 0.5 + Math.sin(a) * r;
    const h = i === 0 ? span(0.2, 0.3) : span(0.09, 0.16);
    lGlow = 0;
    paint(0xdcecf2, 0.7, 1);
    stem(bx, bz, 0.02, h, 0, 0);
    lGlow = glow;
    paint2(hex, 0.75, 0xeefaff, 1.05);
    pyramid(bx, h - 0.01, bz, i === 0 ? 0.1 : 0.07, i === 0 ? 0.15 : 0.1);
  }
}

/** A rounded mound: a dark core wrapped in overlapping leaves, with a few berries. */
function bush(hex: number): void {
  const shade = span(0.9, 1.06);
  const w = span(0.25, 0.29);
  const h = span(0.3, 0.38);
  paint(hex, 0.44 * shade, 0.8 * shade);
  box(0.5 - w, 0, 0.5 - w, 0.5 + w, h, 0.5 + w, FACE_TOP | FACE_SIDES);
  const uw = w * 0.62;
  paint(hex, 0.6 * shade, 1.02 * shade);
  box(0.5 - uw, h * 0.6, 0.5 - uw, 0.5 + uw, h + 0.12, 0.5 + uw, FACE_TOP | FACE_SIDES);
  for (let i = 0; i < 17; i++) {
    // Two rings around the sides and one that closes over the top.
    const ring = i < 7 ? 0 : i < 13 ? 1 : 2;
    const a = i * 2.4 + span(-0.2, 0.2);
    const r = ring === 0 ? w * 1.02 : ring === 1 ? w * 0.92 : uw * 0.7;
    const y = ring === 0 ? span(0.02, 0.12) : ring === 1 ? h * span(0.5, 0.75) : h + 0.06;
    const push = ring === 2 ? 0.1 : 0.13;
    paint(hex, 0.68 * shade, span(0.98, 1.3) * shade);
    if (i % 3 === 0) tone(1.12, 1.04, 0.8);
    blade(0.5 + Math.cos(a) * r, y, 0.5 + Math.sin(a) * r, a + 1.57, 0.1, span(0.13, 0.2), Math.cos(a) * push, Math.sin(a) * push, 0.55);
  }
  for (let i = 0; i < 4; i++) {
    const side = w + 0.05;
    const at = span(-0.6, 0.6) * w + 0.5;
    const y = span(0.1, h - 0.1);
    const d = 0.075;
    paint(i & 1 ? 0xe0405a : 0xb8283f, 1.05);
    if (i === 0) quad(0.5 + side, y, at, 0.5 + side, y + d, at, 0.5 + side, y + d, at + d, 0.5 + side, y, at + d, 1, 1, 1, 1);
    else if (i === 1) quad(0.5 - side, y, at, 0.5 - side, y, at + d, 0.5 - side, y + d, at + d, 0.5 - side, y + d, at, 1, 1, 1, 1);
    else if (i === 2) quad(at, y, 0.5 + side, at + d, y, 0.5 + side, at + d, y + d, 0.5 + side, at, y + d, 0.5 + side, 1, 1, 1, 1);
    else quad(at, y, 0.5 - side, at, y + d, 0.5 - side, at + d, y + d, 0.5 - side, at + d, y, 0.5 - side, 1, 1, 1, 1);
  }
}

/** A dull tangle in two tiers with pale thorns sticking out of it. */
function thornbush(hex: number): void {
  const shade = span(0.9, 1.06);
  const w = span(0.26, 0.32);
  const h = span(0.28, 0.38);
  paint(hex, 0.6 * shade, 0.98 * shade);
  box(0.5 - w, 0, 0.5 - w, 0.5 + w, h, 0.5 + w, FACE_TOP | FACE_SIDES);
  const uw = w * 0.55;
  const ux = 0.5 + span(-0.07, 0.07);
  const uz = 0.5 + span(-0.07, 0.07);
  const uh = span(0.12, 0.2);
  paint(hex, 0.74 * shade, 1.08 * shade);
  box(ux - uw, h, uz - uw, ux + uw, h + uh, uz + uw, FACE_TOP | FACE_SIDES);
  paint2(hex, 0.8, 0xd9cfa8, 1.05);
  for (let i = 0; i < 4; i++) {
    const sx = i & 1 ? 0.5 + w * 0.7 : 0.5 - w * 0.7;
    const sz = i & 2 ? 0.5 + w * 0.7 : 0.5 - w * 0.7;
    const tx = sx + (sx - 0.5) * span(0.3, 0.6);
    const tz = sz + (sz - 0.5) * span(0.3, 0.6);
    tri(sx - 0.04, h * 0.8, sz, sx + 0.04, h * 0.8, sz, tx, h + span(0.12, 0.2), tz, 0, 0, 1);
  }
}

/** Bare twigs forking out of one root. */
function deadBush(hex: number): void {
  const shade = span(0.88, 1.08);
  const turn = rnd() * 6.28;
  for (let i = 0; i < 4; i++) {
    const a = turn + i * 1.5708 + span(-0.4, 0.4);
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const h = span(0.22, 0.42);
    const r = span(0.14, 0.26);
    paint(hex, 0.62 * shade, 1.02 * shade);
    blade(0.5, 0, 0.5, a + 1.57, 0.022, h, dx * r, dz * r, 0.6);
    const fx = 0.5 + dx * r;
    const fz = 0.5 + dz * r;
    blade(fx, h, fz, a + 0.4, 0.014, span(0.12, 0.22), dx * 0.12 + span(-0.08, 0.08), dz * 0.12 + span(-0.08, 0.08), 0.3);
  }
}

/** A dark stem carrying a glowing core wrapped in flame-shaped petals. */
function firebloom(hex: number, glow: number): void {
  const tall = span(0.3, 0.46);
  lGlow = 0;
  paint(0x4a3a30, 0.8, 1.1);
  stem(0.5, 0.5, 0.022, tall, 0, 0);
  lGlow = glow;
  paint2(hex, 0.95, 0xffe27a, 1.05);
  box(0.44, tall, 0.44, 0.56, tall + 0.12, 0.56, FACE_TOP | FACE_SIDES);
  paint2(0xd9401a, 1, 0xffc23a, 1.05);
  for (let i = 0; i < 4; i++) {
    const dx = i === 0 ? 1 : i === 1 ? -1 : 0;
    const dz = i === 2 ? 1 : i === 3 ? -1 : 0;
    const px = 0.5 + dx * 0.065;
    const pz = 0.5 + dz * 0.065;
    tri(px - dz * 0.07, tall - 0.02, pz - dx * 0.07, px + dz * 0.07, tall - 0.02, pz + dx * 0.07, 0.5 + dx * 0.17, tall + span(0.2, 0.28), 0.5 + dz * 0.17, 0, 0, 1);
  }
}

/** A pale star of four petals around a bright centre: moonpetal. */
function moonpetal(hex: number, glow: number): void {
  const tall = span(0.34, 0.5);
  lGlow = 0;
  paint(0x4a7f6a, 0.7, 1);
  stem(0.5, 0.5, 0.018, tall, 0, 0);
  lGlow = glow;
  for (let i = 0; i < 4; i++) {
    const dx = i === 0 ? 1 : i === 1 ? -1 : 0;
    const dz = i === 2 ? 1 : i === 3 ? -1 : 0;
    const tx = 0.5 + dx * 0.19;
    const tz = 0.5 + dz * 0.19;
    paint(hex, 0.78, 1.05);
    quad(
      0.5 - dz * 0.05, tall, 0.5 - dx * 0.05, 0.5 + dz * 0.05, tall, 0.5 + dx * 0.05,
      tx + dz * 0.07, tall + 0.07, tz + dx * 0.07, tx - dz * 0.07, tall + 0.07, tz - dx * 0.07, 0, 0, 1, 1,
    );
  }
  paint(0xfff6d8, 1);
  box(0.46, tall, 0.46, 0.54, tall + 0.07, 0.54, FACE_TOP | FACE_SIDES);
}

/** A glowing bulb on a stalk with two dark leaves: spore bloom. */
function sporeBloom(hex: number, glow: number): void {
  const tall = span(0.28, 0.44);
  lGlow = 0;
  paint(0x6a4a7a, 0.7, 1);
  stem(0.5, 0.5, 0.02, tall, 0, 0);
  const a = rnd() * Math.PI;
  blade(0.5, 0, 0.5, a + 1.57, 0.055, span(0.12, 0.2), Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0.2);
  blade(0.5, 0, 0.5, a + 1.57, 0.055, span(0.12, 0.2), -Math.cos(a) * 0.17, -Math.sin(a) * 0.17, 0.2);
  lGlow = glow;
  const w = span(0.09, 0.12);
  paint(hex, 0.7, 1.08);
  box(0.5 - w, tall, 0.5 - w, 0.5 + w, tall + w * 1.7, 0.5 + w, FACE_ALL);
}

// --- scatter and accents ---

/** A little stone: a box in one of a few greys, sunk a bit into the ground. */
function stoneAt(hex: number, x: number, z: number, w: number, h: number, tint: number): void {
  paint(hex, 0.66 * tint, 1.08 * tint);
  box(x - w, 0, z - w * 0.8, x + w, h, z + w * 0.8, FACE_TOP | FACE_SIDES);
}

function pebbles(hex: number): void {
  const n = 3 + Math.floor(rnd() * 2);
  const turn = rnd() * 6.28;
  for (let i = 0; i < n; i++) {
    const a = turn + i * 2.4;
    const r = 0.1 + i * 0.08;
    stoneAt(rnd() < 0.3 ? 0xb3a692 : hex, 0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r, span(0.045, 0.095), span(0.035, 0.085), span(0.86, 1.14));
  }
}

/** One stone with a smaller step on top and a chip beside it. */
function smallRock(hex: number): void {
  const w = span(0.17, 0.24);
  const h = span(0.14, 0.22);
  const tint = span(0.88, 1.06);
  stoneAt(hex, 0.5, 0.5, w, h, tint);
  paint(hex, 0.86 * tint, 1.14 * tint);
  const u = w * 0.62;
  const cx = 0.5 + span(-0.03, 0.03);
  box(cx - u, h, 0.5 - u * 0.8, cx + u, h + span(0.07, 0.12), 0.5 + u * 0.7, FACE_TOP | FACE_SIDES);
  stoneAt(hex, 0.5 + w + 0.07, 0.5 + span(-0.12, 0.12), 0.06, 0.07, tint * 0.95);
}

/** A leaf or petal lying flat, slightly tilted. */
function flat(x: number, z: number, y: number, a: number, l: number, w: number, tilt: number, k: number): void {
  const dx = Math.cos(a) * l;
  const dz = Math.sin(a) * l;
  const ex = -Math.sin(a) * w;
  const ez = Math.cos(a) * w;
  quad(x - dx - ex, y, z - dz - ez, x - dx + ex, y, z - dz + ez, x + dx + ex, y + tilt, z + dz + ez, x + dx - ex, y + tilt, z + dz - ez, k, k, k, k);
}

function clover(hex: number): void {
  for (let i = 0; i < 5; i++) {
    const x = span(0.16, 0.84);
    const z = span(0.16, 0.84);
    const h = span(0.08, 0.2);
    const shade = span(0.86, 1.1);
    paint(hex, 0.6 * shade, 1.04 * shade);
    blade(x, 0, z, rnd() * 3, 0.012, h, 0, 0, 1);
    const a = rnd() * 6.28;
    const lucky = i === 0 && rnd() < 0.08 ? 4 : 3;
    for (let k = 0; k < lucky; k++) {
      const b = a + (k / lucky) * 6.2832;
      flat(x + Math.cos(b) * 0.07, z + Math.sin(b) * 0.07, h, b, 0.06, 0.055, 0.02, k === 0 ? 1 : 0.86);
    }
  }
  if (rnd() < 0.5) {
    const x = span(0.35, 0.65);
    paint(0xf2e2ee, 0.85, 1.05);
    box(x - 0.035, 0.17, 0.46, x + 0.035, 0.24, 0.53, FACE_TOP | FACE_SIDES);
  }
}

function cattail(hex: number): void {
  for (let i = 0; i < 3; i++) {
    const x = span(0.32, 0.68);
    const z = span(0.32, 0.68);
    const h = span(0.6, 0.82);
    const shade = span(0.9, 1.08);
    paint(hex, 0.62 * shade, 0.96 * shade);
    blade(x, 0, z, rnd() * 3, 0.016, h, 0, 0, 1);
    if (i < 2) {
      paint(0x6e4527, 0.82, 1.12);
      box(x - 0.036, h - 0.16, z - 0.036, x + 0.036, h + 0.04, z + 0.036, FACE_TOP | FACE_SIDES);
      paint(0xc9b684, 1);
      blade(x, h + 0.04, z, 0.4, 0.01, 0.08, 0, 0, 0.4);
    }
    paint2(hex, 0.62 * shade, 0xb2c46a, 0.98 * shade);
    blade(x + 0.02, 0, z, rnd() * 3, 0.03, span(0.5, 0.86), span(-0.16, 0.16), span(-0.16, 0.16), 0.15);
  }
}

/** Spires of small blossoms: duskspike. */
function lavender(hex: number): void {
  for (let i = 0; i < 4; i++) {
    const x = span(0.26, 0.74);
    const z = span(0.26, 0.74);
    const h = span(0.24, 0.38);
    const lx = span(-0.05, 0.05);
    const lz = span(-0.05, 0.05);
    const shade = span(0.88, 1.1);
    paint(0x6f8f62, 0.64, 1);
    blade(x, 0, z, 0.6 + i, 0.014, h, lx, lz, 1);
    paint2(shadeHex(hex, 0.8), shade, 0xc4a8f4, 1.02 * shade);
    const a = rnd() * 3;
    const top = span(0.2, 0.28);
    blade(x + lx, h, z + lz, a, 0.05, top, lx * 0.5, lz * 0.5, 0.35);
    blade(x + lx, h, z + lz, a + 1.57, 0.05, top, lx * 0.5, lz * 0.5, 0.35);
  }
}

const shadeHex = (hex: number, f: number): number =>
  (Math.round(((hex >> 16) & 255) * f) << 16) | (Math.round(((hex >> 8) & 255) * f) << 8) | Math.round((hex & 255) * f);

/** An open cup of six petals on a short stem. */
function dawncup(hex: number): void {
  const n = rnd() < 0.5 ? 1 : 2;
  for (let f = 0; f < n; f++) {
    const x = f === 0 ? 0.5 : span(0.26, 0.4);
    const z = f === 0 ? 0.5 : span(0.6, 0.74);
    const h = f === 0 ? span(0.26, 0.4) : span(0.16, 0.24);
    const s = f === 0 ? 1 : 0.8;
    paint(STEM_GREEN, 0.7, 1);
    stem(x, z, 0.018, h, 0, 0);
    const turn = rnd() * 6.28;
    for (let i = 0; i < 5; i++) {
      const a = turn + i * 1.2566;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      paint2(0xffd27a, 0.95, hex, i & 1 ? 0.94 : 1.06);
      const w = 0.055 * s;
      quad(
        x + dx * 0.02 - dz * w * 0.5, h, z + dz * 0.02 + dx * w * 0.5, x + dx * 0.02 + dz * w * 0.5, h, z + dz * 0.02 - dx * w * 0.5,
        x + dx * 0.13 * s + dz * w, h + 0.12 * s, z + dz * 0.13 * s - dx * w, x + dx * 0.13 * s - dz * w, h + 0.12 * s, z + dz * 0.13 * s + dx * w, 0, 0, 1, 1,
      );
    }
    paint(0xffe49a, 1.05);
    box(x - 0.025, h, z - 0.025, x + 0.025, h + 0.09 * s, z + 0.025, FACE_TOP | FACE_SIDES);
  }
}

/** A low cushion of twigs covered in tiny blossoms. */
function heather(hex: number): void {
  const shade = span(0.9, 1.08);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4 + span(-0.3, 0.3);
    const r = 0.06 + i * 0.028;
    const x = 0.5 + Math.cos(a) * r;
    const z = 0.5 + Math.sin(a) * r;
    const h = span(0.18, 0.34) - r * 0.25;
    paint2(0x4f6a3f, 0.7 * shade, i % 3 === 0 ? 0xe6b4d2 : hex, span(0.9, 1.1));
    blade(x, 0, z, a + 1.2, 0.055, h, Math.cos(a) * 0.08, Math.sin(a) * 0.08, 0.6);
  }
  for (let i = 0; i < 4; i++) {
    paint(i & 1 ? 0xf0c4de : hex, 1.05);
    flat(span(0.28, 0.72), span(0.28, 0.72), span(0.2, 0.3), rnd() * 3, 0.03, 0.03, 0.01, 1);
  }
}

/** Curtains of moss under a branch or ledge, longer in the middle. */
function hangingMoss(hex: number, around: number): void {
  const full = (around & AROUND_SAME_BELOW) !== 0;
  for (let i = 0; i < 7; i++) {
    const x = span(0.16, 0.84);
    const z = span(0.16, 0.84);
    const a = rnd() * Math.PI;
    const w = span(0.04, 0.09);
    const len = full ? 1 : span(0.3, 0.92);
    const shade = span(0.82, 1.12);
    const wx = Math.cos(a) * w;
    const wz = Math.sin(a) * w;
    paint2(0x9fc46a, 0.96 * shade, hex, 0.72 * shade);
    const t = full ? 1 : 0.35;
    const y = 1 - len;
    const m = 1 - len * 0.55;
    quad(x - wx, m, z - wz, x + wx, m, z + wz, x + wx, 1, z + wz, x - wx, 1, z - wz, 0.5, 0.5, 1, 1);
    quad(x - wx * t, y, z - wz * t, x + wx * t, y, z + wz * t, x + wx * 0.8, m, z + wz * 0.8, x - wx * 0.8, m, z - wz * 0.8, 0, 0, 0.5, 0.5);
  }
}

/** Pads floating on the water below, with a notch cut out and sometimes a bloom. */
function lilyPad(hex: number, around: number): void {
  const y0 = around & AROUND_LIQUID_BELOW ? -0.03 : 0.015;
  const pad = (x: number, z: number, r: number, y: number, shade: number): void => {
    const a = rnd() * 6.28;
    const c = Math.cos(a) * r;
    const s = Math.sin(a) * r;
    // Three quarters of a chunky disc: the missing quarter is the notch.
    paint(hex, 0.8 * shade, 1.08 * shade);
    quad(x, y, z, x + c, y, z + s, x + (c - s) * 0.78, y, z + (s + c) * 0.78, x - s, y, z + c, 0.2, 1, 0.9, 1);
    quad(x, y, z, x - s, y, z + c, x + (-c - s) * 0.78, y, z + (c - s) * 0.78, x - c, y, z - s, 0.2, 0.9, 1, 0.8);
    quad(x, y, z, x - c, y, z - s, x + (s - c) * 0.78, y, z + (-s - c) * 0.78, x + s * 0.92, y, z - c * 0.92, 0.2, 0.8, 0.9, 0.7);
  };
  const shade = span(0.9, 1.06);
  pad(0.46, 0.46, span(0.3, 0.36), y0, shade);
  pad(0.78, 0.78, span(0.13, 0.18), y0 + 0.006, shade * 1.1);
  if (rnd() < 0.4) {
    const x = 0.4;
    const z = 0.42;
    for (let i = 0; i < 6; i++) {
      const a = i * 1.047;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      paint2(0xf29ac0, 0.95, 0xfff0f6, 1.05);
      quad(x - dz * 0.03, y0 + 0.01, z + dx * 0.03, x + dz * 0.03, y0 + 0.01, z - dx * 0.03, x + dx * 0.12 + dz * 0.03, y0 + 0.1, z + dz * 0.12 - dx * 0.03, x + dx * 0.12 - dz * 0.03, y0 + 0.1, z + dz * 0.12 + dx * 0.03, 0, 0, 1, 1);
    }
    paint(0xffd45a, 1.05);
    box(x - 0.03, y0 + 0.01, z - 0.03, x + 0.03, y0 + 0.08, z + 0.03, FACE_TOP | FACE_SIDES);
  }
}

function fallenLeaves(hex: number): void {
  const tones = [hex, 0xe0a13a, 0xa8482a, 0xd9792b, 0x8f6a34];
  for (let i = 0; i < 11; i++) {
    paint(tones[Math.floor(rnd() * tones.length)] as number, span(0.86, 1.1));
    flat(span(0.1, 0.9), span(0.1, 0.9), 0.012 + i * 0.004, rnd() * 6.28, span(0.06, 0.1), span(0.045, 0.07), rnd() < 0.3 ? 0.06 : 0.012, 1);
  }
}

function twigs(hex: number): void {
  for (let i = 0; i < 4; i++) {
    const x = span(0.3, 0.7);
    const z = span(0.3, 0.7);
    const a = rnd() * Math.PI;
    const l = i === 0 ? 0.34 : span(0.12, 0.24);
    const dx = Math.cos(a) * l;
    const dz = Math.sin(a) * l;
    const h = 0.045;
    paint(hex, 0.62, span(0.95, 1.25));
    // Two sides and a top make a stick that reads from above and from the side.
    quad(x - dx, 0, z - dz, x + dx, 0, z + dz, x + dx, h, z + dz, x - dx, h, z - dz, 0, 0, 0.6, 0.6);
    flat(x, z, h, a, l, 0.022, 0.01, 1);
    if (i < 2) {
      const b = a + (rnd() < 0.5 ? 0.8 : -0.8);
      flat(x + dx * 0.4 + Math.cos(b) * 0.09, z + dz * 0.4 + Math.sin(b) * 0.09, h * 0.8, b, 0.09, 0.016, 0.03, 0.8);
    }
  }
}

/** A ribbed fan shell and a small spiral one. */
function shell(hex: number): void {
  const x = 0.44;
  const z = 0.46;
  const r = span(0.13, 0.17);
  for (let i = 0; i < 5; i++) {
    const a = -1 + i * 0.5;
    const b = a + 0.5;
    paint2(0xe8a98c, 0.9, i & 1 ? 0xfaf0e4 : hex, i & 1 ? 1.02 : 0.96);
    quad(x, 0.02, z, x + Math.sin(a) * r, 0.05, z + Math.cos(a) * r, x + Math.sin((a + b) / 2) * r * 1.12, 0.07, z + Math.cos((a + b) / 2) * r * 1.12, x + Math.sin(b) * r, 0.05, z + Math.cos(b) * r, 0, 0.9, 1, 0.9);
  }
  paint(0xd9a484, 0.72, 1.05);
  box(0.68, 0, 0.66, 0.77, 0.07, 0.75, FACE_TOP | FACE_SIDES);
  paint(0xf2dcc8, 0.9, 1.06);
  box(0.7, 0.07, 0.68, 0.75, 0.11, 0.73, FACE_TOP | FACE_SIDES);
}

/** A half-buried rib cage beside a skull. */
function bones(hex: number): void {
  paint(hex, 0.7, 1.06);
  box(0.62, 0, 0.6, 0.82, 0.17, 0.8, FACE_TOP | FACE_SIDES);
  paint(0x2a2622, 1);
  const y = 0.07;
  quad(0.65, y, 0.806, 0.69, y, 0.806, 0.69, y + 0.05, 0.806, 0.65, y + 0.05, 0.806, 1, 1, 1, 1);
  quad(0.75, y, 0.806, 0.79, y, 0.806, 0.79, y + 0.05, 0.806, 0.75, y + 0.05, 0.806, 1, 1, 1, 1);
  for (let i = 0; i < 3; i++) {
    const z = 0.22 + i * 0.13;
    const h = 0.24 - i * 0.03;
    paint(hex, 0.7, 1.04);
    blade(0.24, 0, z, 1.57, 0.022, h * 0.7, -0.05, 0, 1);
    quad(0.19, h * 0.7, z - 0.022, 0.19, h * 0.7, z + 0.022, 0.32, h, z + 0.022, 0.32, h, z - 0.022, 0.8, 0.8, 1, 1);
    blade(0.46, 0, z, 1.57, 0.022, h * 0.6, 0.04, 0, 1);
  }
  paint(hex, 0.8, 1.08);
  flat(0.33, 0.35, 0.05, 1.57, 0.24, 0.03, 0.01, 1);
}

/** Branching fans in two crossed planes. */
function coralFan(hex: number): void {
  const shade = span(0.9, 1.1);
  for (let p = 0; p < 2; p++) {
    const a = p * 1.4 + 0.3;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    paint(hex, 0.6 * shade, 0.95 * shade);
    blade(0.5, 0, 0.5, a, 0.03, 0.18, 0, 0, 1.4);
    for (let i = 0; i < 5; i++) {
      const t = (i - 2) / 2;
      paint2(hex, 0.8 * shade, i & 1 ? 0xffc0b4 : hex, 1.14 * shade);
      const h = span(0.3, 0.42) * (1 - Math.abs(t) * 0.35);
      blade(0.5 + dx * t * 0.05, 0.16, 0.5 + dz * t * 0.05, a, 0.032, h, dx * t * 0.3, dz * t * 0.3, 1.5);
    }
  }
}

/** A tall golden candle of petals above a collar of leaves: sunspire. */
function sunspire(hex: number): void {
  const h = span(0.34, 0.46);
  paint(0x4f8a3a, 0.66, 1);
  stem(0.5, 0.5, 0.026, h, 0, 0);
  const turn = rnd() * 6;
  for (let i = 0; i < 4; i++) {
    const a = turn + i * 1.57;
    blade(0.5, 0.04 + i * 0.04, 0.5, a + 1.57, 0.045, 0.14, Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0.2);
  }
  let y = h;
  let w = 0.1;
  for (let i = 0; i < 3; i++) {
    paint2(0xe08a22, 0.95, hex, 1.02 + i * 0.05);
    box(0.5 - w, y, 0.5 - w, 0.5 + w, y + 0.13, 0.5 + w, FACE_TOP | FACE_SIDES);
    y += 0.13;
    w *= 0.68;
  }
}

/** A mat of soft light: flat lobes with a few raised glowing beads. */
function glowMoss(hex: number, glow: number): void {
  lGlow = Math.round(glow * 0.45);
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05 + span(-0.2, 0.2);
    const r = i === 0 ? 0 : span(0.14, 0.3);
    paint(hex, span(0.5, 0.72));
    flat(0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r, 0.015 + i * 0.005, rnd() * 3, span(0.09, 0.15), span(0.08, 0.12), 0.012, 1);
  }
  lGlow = 255;
  for (let i = 0; i < 3; i++) {
    const x = span(0.24, 0.76);
    const z = span(0.24, 0.76);
    paint(0xb8ffe0, 0.9, 1.1);
    box(x - 0.025, 0, z - 0.025, x + 0.025, span(0.06, 0.12), z + 0.025, FACE_TOP | FACE_SIDES);
  }
}

// --- fixtures ---

/** Hanging strands that line up from block to block; the lowest block ends in ragged tips. */
function vines(hex: number, around: number): void {
  const bottom = (around & AROUND_SAME_BELOW) === 0;
  for (let i = 0; i < 3; i++) {
    const bx = span(0.2, 0.8);
    const bz = span(0.2, 0.8);
    const a = rnd() * Math.PI;
    const wx = Math.cos(a) * 0.055;
    const wz = Math.sin(a) * 0.055;
    const gap = span(0.1, 0.55);
    const y0 = bottom ? gap : 0;
    paint(hex, i === 1 ? 0.82 : 1, i === 1 ? 0.95 : 1.1);
    nx = Math.round(-Math.sin(a) * 127);
    ny = 0;
    nz = Math.round(Math.cos(a) * 127);
    quad(bx - wx, y0, bz - wz, bx + wx, y0, bz + wz, bx + wx, 1, bz + wz, bx - wx, 1, bz - wz, 0, 0, 1, 1);
    nx = -nx;
    nz = -nz;
    quad(bx - wx, y0, bz - wz, bx - wx, 1, bz - wz, bx + wx, 1, bz + wz, bx + wx, y0, bz + wz, 0, 1, 1, 0);
  }
}

function post(hex: number): void {
  paint(hex, 1);
  box(0.4, 0, 0.4, 0.6, 0.7, 0.6, FACE_TOP | FACE_SIDES);
}

/**
 * Emit the shape of one cross-shaped block.
 *
 * (x, y, z) is the block's chunk-local cell, `hash` a hash of its world position and `columnHash`
 * one of its world column (stacked plants use it so that their stalks line up). `sky` and `blk`
 * are the cell's light, 0..LIGHT_SCALE; `glow` is the block's 0..255 self-lighting; `stack` counts
 * the blocks of the same kind directly below; `around` is a set of AROUND_* bits.
 */
export function emitPlant(
  detail: Builder, opaque: Builder, shape: number, id: number, x: number, y: number, z: number, hash: number, columnHash: number,
  sky: number, blk: number, glow: number, pack: number, stack: number, around: number,
): void {
  const veg = shape < S_VINES;
  out = veg ? detail : opaque;
  out.reserve(PLANT_MAX_VERTS, PLANT_MAX_INDICES);
  ox = x;
  oy = y;
  oz = z;
  jx = 0;
  jz = 0;
  rc = 1;
  rs = 0;
  nx = 0;
  ny = 127;
  nz = 0;
  lSky = sky;
  lBlk = blk;
  lGlow = glow;
  hBase = stack;
  hScale = veg ? HEIGHT_SCALE : 0;
  under = sky === 0;
  const fine = FINE.has(shape);
  detail.fine = fine;
  hanging = shape === S_HANGING_MOSS;
  const hex = (BLOCK_BY_ID[id] as BlockDef).color;
  const stacked = shape === S_REEDS || shape === S_SEAWEED || shape === S_VINES || shape === S_HANGING_MOSS;
  rng = (stacked ? columnHash : hash) | 1;
  let flex = 0;
  if (veg) {
    flex = FLEX[shape] ?? 15;
    if (!stacked) {
      // Free placement: any rotation, and an offset that keeps the shape inside the cell.
      const a = rnd() * Math.PI * 2;
      rc = Math.cos(a);
      rs = Math.sin(a);
      const room = WIDE.has(shape) ? 0.04 : 0.12;
      jx = span(-room, room);
      jz = span(-room, room);
    }
  }
  // Vegetation has no ambient occlusion; its two bits tell the fine shapes (FINE_BITS) from the rest. The alpha nibble is free in the opaque pass and carries the sway stiffness.
  // Hanging plants reuse the liquid bit: their height counts down from the ceiling.
  lPack = veg ? (pack & 15) | (flex << FLEX_SHIFT) | (hanging ? HANG_BIT : 0) | (fine ? FINE_BITS : 3) : pack | 3;

  switch (shape) {
    case S_TUFT: tuft(hex, hex, 4 + Math.floor(rnd() * 3), span(0.32, 0.58), 0.9, 0.045); break;
    case S_DRY_TUFT: tuft(hex, 0xdcc873, 4 + Math.floor(rnd() * 2), span(0.26, 0.5), 1.25, 0.036); break;
    case S_SNOW_TUFT: tuft(0x8fae9a, hex, 4 + Math.floor(rnd() * 2), span(0.24, 0.42), 1, 0.045); break;
    case S_FERN: fronds(hex, 8, 0.44, span(0.3, 0.5), 0.05); break;
    case S_BROADLEAF: fronds(hex, 4, 0.46, span(0.42, 0.6), 0.13); break;
    case S_FLOWER: flower(id, hex); break;
    case S_HERB: herb(hex); break;
    case S_FLAX: flax(hex); break;
    case S_WHEAT: wheat(hex); break;
    case S_REEDS: reeds(hex, around); break;
    case S_SEAWEED: seaweed(hex, around); break;
    case S_MUSHROOM: mushroom(hex); break;
    case S_GLOWSHROOM: glowshroom(hex, glow); break;
    case S_FROSTCAP: frostcap(hex, glow); break;
    case S_BUSH: bush(hex); break;
    case S_THORNBUSH: thornbush(hex); break;
    case S_DEAD_BUSH: deadBush(hex); break;
    case S_FIREBLOOM: firebloom(hex, glow); break;
    case S_MOONPETAL: moonpetal(hex, glow); break;
    case S_SPORE_BLOOM: sporeBloom(hex, glow); break;
    case S_VINES: vines(hex, around); break;
    case S_PEBBLES: pebbles(hex); break;
    case S_CLOVER: clover(hex); break;
    case S_CATTAIL: cattail(hex); break;
    case S_LAVENDER: lavender(hex); break;
    case S_DAWNCUP: dawncup(hex); break;
    case S_HEATHER: heather(hex); break;
    case S_HANGING_MOSS: hangingMoss(hex, around); break;
    case S_LILY_PAD: lilyPad(hex, around); break;
    case S_FALLEN_LEAVES: fallenLeaves(hex); break;
    case S_TWIGS: twigs(hex); break;
    case S_SMALL_ROCK: smallRock(hex); break;
    case S_SHELL: shell(hex); break;
    case S_BONES: bones(hex); break;
    case S_CORAL_FAN: coralFan(hex); break;
    case S_SUNSPIRE: sunspire(hex); break;
    case S_GLOW_MOSS: glowMoss(hex, glow); break;
    default: post(hex); break;
  }
}

/**
 * A sprig on the open face `dir` (+X, -X, +Y, -Y, +Z, -Z) of the leaf cube at (x, y, z): a few leaves that
 * break up the straight outline of a tree crown. `base` and `tips` hold rgb triples; the sprig uses the one at `at`.
 * Conifers get `needles`: more and thinner leaves.
 */
export function emitSprig(
  detail: Builder, dir: number, x: number, y: number, z: number, hash: number, tips: Uint8Array, base: Uint8Array, at: number,
  needles: boolean, sky: number, blk: number,
): void {
  out = detail;
  out.fine = true;
  out.reserve(PLANT_MAX_VERTS, PLANT_MAX_INDICES);
  rng = hash | 1;
  const up = dir === 2;
  const dx = dir === 0 ? 1 : dir === 1 ? -1 : 0;
  const dz = dir === 4 ? 1 : dir === 5 ? -1 : 0;
  // Centre of the sprig on the face, sunk a little into the cube.
  const u = span(0.25, 0.75);
  const v = span(0.3, 0.8);
  const px = x + (dx === 0 ? u : dx > 0 ? 0.97 : 0.03);
  const pz = z + (dz === 0 ? (up ? v : u) : dz > 0 ? 0.97 : 0.03);
  const py = y + (up ? 0.97 : v);
  const count = (needles ? 4 : 3) + (hash & 8 ? 1 : 0);
  const turn = rnd() * 6.28;
  const pack = (9 << FLEX_SHIFT) | FINE_BITS;
  for (let i = 0; i < count; i++) {
    const a = turn + (i / count) * 6.28 + span(-0.4, 0.4);
    // Leaves fan out from the face: along it by `side`, away from it by `reach`.
    const side = Math.cos(a) * span(0.2, 0.36);
    const rise = Math.sin(a) * span(0.16, 0.32);
    const reach = span(0.16, 0.34);
    const tx = up ? side : dx !== 0 ? dx * reach : side;
    const tz = up ? rise : dz !== 0 ? dz * reach : side;
    const ty = up ? reach : rise;
    const l = Math.hypot(tx, tz) || 1;
    const w = needles ? 0.04 : span(0.1, 0.16);
    const wx = (-tz / l) * w;
    const wz = (tx / l) * w;
    const tone = span(0.86, 1.12) * (needles ? 0.86 : 1);
    const mix = rnd() < 0.3 ? 0.6 : 0.12;
    const at3 = (k: number, m: number): number => Math.min(255, ((base[at + k] as number) * (1 - mix) + (tips[at + k] as number) * mix) * m * tone);
    // One end of a leaf: two vertices, in the order given by `order` so that the four of a leaf run around it.
    const leaf = (qx: number, qy: number, qz: number, width: number, m: number, h: number, order: number): void => {
      const half = width * order;
      out.vertex(qx - wx * half, qy, qz - wz * half, 0, 127, 0, at3(0, m), at3(1, m), at3(2, m), h, sky, blk, pack, 0);
      out.vertex(qx + wx * half, qy, qz + wz * half, 0, 127, 0, at3(0, m), at3(1, m), at3(2, m), h, sky, blk, pack, 0);
    };
    const v0 = out.nv;
    leaf(px, py, pz, 1, 0.76, 0, 1);
    leaf(px + tx, py + ty, pz + tz, 0.55, 1.14, 14, -1);
    out.quad(v0, sky === 0);
  }
}
