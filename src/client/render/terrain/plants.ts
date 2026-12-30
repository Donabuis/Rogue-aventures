/**
 * Procedural shapes for the small non-cube blocks (BlockDef.shape 'cross'): ground cover, flowers,
 * crops, mushrooms, bushes and fixtures such as torches, ladders and doors. Pure TypeScript, used by
 * the chunk mesher.
 *
 * Vegetation goes into the chunk's detail mesh: every vertex has an up-facing normal (so a plant is
 * lit like the ground it stands on), carries its height above the plant's root for the wind sway
 * and the distance fade of the detail material, and is drawn double-sided, so each quad is emitted
 * once. Fixtures go into the opaque mesh as tiny boxes and panels with real normals.
 *
 * Every shape is a pure function of the block and its position hash, stays inside its block cell
 * and costs between 8 and 24 triangles.
 */
import { B, BLOCK_BY_ID, type BlockDef } from '../../../content/blocks';
import type { Builder } from './mesher';

/** Height above the root is stored per vertex in units of 1 / HEIGHT_SCALE blocks. */
export const HEIGHT_SCALE = 50;
/** The stiffness nibble of the packed light byte: 0 does not sway, 15 sways freely. */
export const FLEX_SHIFT = 4;

/** Opaque neighbours of a plant cell, and what continues above it. */
export const AROUND_NX = 1;
export const AROUND_PX = 2;
export const AROUND_NZ = 4;
export const AROUND_PZ = 8;
export const AROUND_BELOW = 16;
export const AROUND_SAME_ABOVE = 32;
export const AROUND_SAME_BELOW = 64;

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
/** Shapes from here on are fixtures: they go into the opaque mesh. */
const S_VINES = 21;
const S_LADDER = 22;
const S_TORCH = 23;
const S_SIGN = 24;
const S_DOOR = 25;
const S_SPIKES = 26;
const S_RIFT = 27;
const S_POST = 28;

const SHAPE_BY_ID: Record<number, number> = {
  [B.TALL_GRASS]: S_TUFT, [B.DRY_TUFT]: S_DRY_TUFT, [B.SNOW_TUFT]: S_SNOW_TUFT, [B.FERN]: S_FERN, [B.BROADLEAF]: S_BROADLEAF,
  [B.FLOWER_RED]: S_FLOWER, [B.FLOWER_YELLOW]: S_FLOWER, [B.FLOWER_BLUE]: S_FLOWER, [B.FLOWER_WHITE]: S_FLOWER,
  [B.SUNLEAF]: S_HERB, [B.FLAX]: S_FLAX, [B.WHEAT]: S_WHEAT, [B.REEDS]: S_REEDS, [B.SEAWEED]: S_SEAWEED,
  [B.MUSHROOM_RED]: S_MUSHROOM, [B.GLOWSHROOM]: S_GLOWSHROOM, [B.FROSTCAP]: S_FROSTCAP, [B.BERRY_BUSH]: S_BUSH,
  [B.THORNBUSH]: S_THORNBUSH, [B.DEAD_BUSH]: S_DEAD_BUSH, [B.FIREBLOOM]: S_FIREBLOOM, [B.MOONPETAL]: S_MOONPETAL,
  [B.SPORE_BLOOM]: S_SPORE_BLOOM, [B.VINES]: S_VINES, [B.LADDER]: S_LADDER, [B.TORCH]: S_TORCH, [B.SIGN]: S_SIGN,
  [B.DOOR_OPEN]: S_DOOR, [B.SPIKES]: S_SPIKES, [B.RIFT_PORTAL]: S_RIFT,
};

/** Shape code of a block, or 0 when it is not a cross-shaped block. Blocks this file does not know get a generic shape. */
export function plantShape(def: BlockDef): number {
  if (def.shape !== 'cross') return S_NONE;
  return SHAPE_BY_ID[def.id] ?? (def.tags.includes('plant') ? (def.climbable ? S_VINES : S_TUFT) : S_POST);
}

/** True for the shape whose glow pulses (the rift). */
export const plantPulses = (shape: number): boolean => shape === S_RIFT;

/** True for shapes that belong in the detail mesh (vegetation), false for fixtures. */
export const isDetailShape = (shape: number): boolean => shape !== S_NONE && shape < S_VINES;

/** Upper bound of the vertices and indices one shape emits, for reserving buffer space. */
export const PLANT_MAX_VERTS = 96;
export const PLANT_MAX_INDICES = 144;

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
/** Sideways shift per block of height (a leaning torch). */
let skx = 0;
let skz = 0;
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
  const px = x - 0.5 + skx * y;
  const pz = z - 0.5 + skz * y;
  let wx = 0.5 + px * rc + pz * rs + jx;
  let wz = 0.5 - px * rs + pz * rc + jz;
  wx = wx < 0 ? 0 : wx > 1 ? 1 : wx;
  wz = wz < 0 ? 0 : wz > 1 ? 1 : wz;
  const wy = y < 0 ? 0 : y > 1 ? 1 : y;
  const r = ar + (br - ar) * k;
  const g = ag + (bg - ag) * k;
  const b = ab + (bb - ab) * k;
  const h = (hBase + wy) * hScale + 0.5;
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

/** A flat panel in a vertical plane at depth `z`, facing +Z; `back` adds the face seen from -Z. */
function panel(x0: number, y0: number, x1: number, y1: number, z: number, back: boolean): void {
  normal(0, 0, 1);
  quad(x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z, 0, 0, 1, 1);
  if (!back) return;
  normal(0, 0, -1);
  quad(x0, y0, z, x0, y1, z, x1, y1, z, x1, y0, z, 0, 1, 1, 0);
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
    if (i & 1) tone(0.86, 0.94, 0.9);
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
  paint(0xf6efe2, 1);
  const y = sh + ch + 0.006;
  const sx = 0.5 + span(-0.07, 0.03);
  const sz = 0.5 + span(-0.07, 0.03);
  quad(sx, y, sz, sx, y, sz + 0.07, sx + 0.07, y, sz + 0.07, sx + 0.07, y, sz, 1, 1, 1, 1);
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

/** A compact leafy mound in two tiers, with a couple of berries. */
function bush(hex: number): void {
  const shade = span(0.9, 1.06);
  const w = span(0.3, 0.36);
  const h = span(0.34, 0.44);
  paint(hex, 0.62 * shade, 1.02 * shade);
  box(0.5 - w, 0, 0.5 - w, 0.5 + w, h, 0.5 + w, FACE_TOP | FACE_SIDES);
  const ux = 0.5 + span(-0.08, 0.08);
  const uz = 0.5 + span(-0.08, 0.08);
  const uw = w * 0.58;
  const uh = span(0.16, 0.24);
  paint(hex, 0.78 * shade, 1.12 * shade);
  tone(1.08, 1.04, 0.86);
  box(ux - uw, h, uz - uw, ux + uw, h + uh, uz + uw, FACE_TOP | FACE_SIDES);
  paint(0xc2304a, 1.05);
  const by = span(0.14, 0.26);
  const bz = 0.5 + span(-0.2, 0.12);
  quad(0.5 + w + 0.006, by, bz, 0.5 + w + 0.006, by + 0.08, bz, 0.5 + w + 0.006, by + 0.08, bz + 0.08, 0.5 + w + 0.006, by, bz + 0.08, 1, 1, 1, 1);
  const bx = 0.5 + span(-0.2, 0.12);
  quad(bx, by + 0.04, 0.5 + w + 0.006, bx + 0.08, by + 0.04, 0.5 + w + 0.006, bx + 0.08, by + 0.12, 0.5 + w + 0.006, bx, by + 0.12, 0.5 + w + 0.006, 1, 1, 1, 1);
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

/** Turn the pen so that the shape's own -Z side meets the first opaque neighbour. Returns false when there is none. */
function faceWall(around: number): boolean {
  if (around & AROUND_NZ) {
    rc = 1;
    rs = 0;
  } else if (around & AROUND_PZ) {
    rc = -1;
    rs = 0;
  } else if (around & AROUND_NX) {
    rc = 0;
    rs = 1;
  } else if (around & AROUND_PX) {
    rc = 0;
    rs = -1;
  } else {
    return false;
  }
  return true;
}

/** Quarter turn picked by the position hash. */
function quarterTurn(): void {
  const q = Math.floor(rnd() * 4);
  rc = q === 0 ? 1 : q === 2 ? -1 : 0;
  rs = q === 1 ? 1 : q === 3 ? -1 : 0;
}

function ladder(hex: number, around: number): void {
  const freeStanding = !faceWall(around);
  const z = 0.07;
  paint(hex, 0.82, 0.96);
  panel(0.14, 0, 0.25, 1, z, freeStanding);
  panel(0.75, 0, 0.86, 1, z, freeStanding);
  paint(hex, 1.04);
  for (let i = 0; i < 4; i++) panel(0.25, 0.085 + i * 0.25, 0.75, 0.165 + i * 0.25, z, freeStanding);
}

function torch(hex: number, around: number, glow: number): void {
  // A torch with nothing to stand on is mounted on a wall and leans away from it.
  let foot = 0;
  if ((around & AROUND_BELOW) === 0 && faceWall(around)) {
    skz = 0.34;
    jx = -rs * 0.36;
    jz = -rc * 0.36;
    foot = 0.14;
  }
  lGlow = 0;
  paint(0x6e4a2b, 0.9, 1.05);
  box(0.44, foot, 0.44, 0.56, 0.64, 0.56, FACE_SIDES | FACE_BOTTOM);
  lGlow = glow;
  paint(hex, 1);
  box(0.42, 0.64, 0.42, 0.58, 0.82, 0.58, FACE_TOP | FACE_SIDES);
}

function sign(hex: number, around: number): void {
  if (!faceWall(around)) quarterTurn();
  paint(hex, 0.72);
  box(0.45, 0, 0.45, 0.55, 0.52, 0.55, FACE_SIDES);
  paint(hex, 1.02);
  box(0.12, 0.5, 0.44, 0.88, 0.94, 0.56, FACE_ALL);
  paint(0x4a3524, 1);
  normal(0, 0, 1);
  quad(0.22, 0.76, 0.566, 0.78, 0.76, 0.566, 0.78, 0.82, 0.566, 0.22, 0.82, 0.566, 0, 0, 0, 0);
  quad(0.22, 0.62, 0.566, 0.66, 0.62, 0.566, 0.66, 0.68, 0.566, 0.22, 0.68, 0.566, 0, 0, 0, 0);
}

/** An open door: a slab swung flat against one jamb of its doorway. */
function door(hex: number, around: number): void {
  if (around & AROUND_NX) {
    rc = 1;
    rs = 0;
  } else if (around & AROUND_PX) {
    rc = -1;
    rs = 0;
  } else if (around & AROUND_NZ) {
    rc = 0;
    rs = -1;
  } else if (around & AROUND_PZ) {
    rc = 0;
    rs = 1;
  }
  paint(hex, 1);
  box(0.02, 0, 0.02, 0.14, 1, 0.98, FACE_ALL);
  paint(hex, 0.78);
  normal(1, 0, 0);
  quad(0.146, 0.12, 0.16, 0.146, 0.88, 0.16, 0.146, 0.88, 0.84, 0.146, 0.12, 0.84, 0, 0, 0, 0);
}

function spikes(hex: number): void {
  paint2(hex, 0.7, 0xe8e8f0, 1.05);
  pyramid(0.25, 0, 0.25, 0.13, span(0.42, 0.56));
  pyramid(0.75, 0, 0.25, 0.13, span(0.42, 0.56));
  pyramid(0.5, 0, 0.5, 0.14, span(0.5, 0.64));
  pyramid(0.25, 0, 0.75, 0.13, span(0.42, 0.56));
  pyramid(0.75, 0, 0.75, 0.13, span(0.42, 0.56));
}

/** A tear in the air: two crossed diamonds with a brighter core. */
function rift(hex: number): void {
  for (let i = 0; i < 2; i++) {
    rc = i === 0 ? 1 : 0;
    rs = i === 0 ? 0 : 1;
    for (let side = 0; side < 2; side++) {
      const f = side === 0 ? 1 : -1;
      normal(0, 0, f);
      paint(hex, 0.9, 1.1);
      const z = 0.5 + f * 0.004;
      if (side === 0) quad(0.5, 0.02, z, 0.82, 0.5, z, 0.5, 0.98, z, 0.18, 0.5, z, 0, 0.5, 1, 0.5);
      else quad(0.5, 0.02, z, 0.18, 0.5, z, 0.5, 0.98, z, 0.82, 0.5, z, 0, 0.5, 1, 0.5);
      paint(0xf3dcff, 1);
      const zi = 0.5 + f * 0.012;
      if (side === 0) quad(0.5, 0.2, zi, 0.64, 0.5, zi, 0.5, 0.8, zi, 0.36, 0.5, zi, 0, 0, 0, 0);
      else quad(0.5, 0.2, zi, 0.36, 0.5, zi, 0.5, 0.8, zi, 0.64, 0.5, zi, 0, 0, 0, 0);
    }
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
  skx = 0;
  skz = 0;
  nx = 0;
  ny = 127;
  nz = 0;
  lSky = sky;
  lBlk = blk;
  lGlow = glow;
  hBase = stack;
  hScale = veg ? HEIGHT_SCALE : 0;
  under = !veg && sky === 0;
  const hex = (BLOCK_BY_ID[id] as BlockDef).color;
  const stacked = shape === S_REEDS || shape === S_SEAWEED || shape === S_VINES;
  rng = (stacked ? columnHash : hash) | 1;
  let flex = 0;
  if (veg) {
    flex = shape === S_BUSH || shape === S_THORNBUSH ? 3 : shape === S_MUSHROOM || shape === S_GLOWSHROOM || shape === S_FROSTCAP ? 2 : shape === S_DEAD_BUSH ? 6 : 15;
    if (!stacked) {
      // Free placement: any rotation, and an offset that keeps the shape inside the cell.
      const a = rnd() * Math.PI * 2;
      rc = Math.cos(a);
      rs = Math.sin(a);
      const room = shape === S_BUSH || shape === S_THORNBUSH || shape === S_FERN || shape === S_BROADLEAF || shape === S_HERB ? 0.04 : 0.12;
      jx = span(-room, room);
      jz = span(-room, room);
    }
  }
  // Ambient occlusion bits fully open; the alpha nibble is free in the opaque pass and carries the sway stiffness.
  lPack = veg ? (pack & 15) | (flex << FLEX_SHIFT) | 3 : pack | 3;

  switch (shape) {
    case S_TUFT: tuft(hex, hex, 4 + Math.floor(rnd() * 3), span(0.32, 0.58), 0.9, 0.045); break;
    case S_DRY_TUFT: tuft(hex, 0xdcc873, 4 + Math.floor(rnd() * 2), span(0.26, 0.5), 1.25, 0.036); break;
    case S_SNOW_TUFT: tuft(0x8fae9a, hex, 4 + Math.floor(rnd() * 2), span(0.24, 0.42), 1, 0.045); break;
    case S_FERN: fronds(hex, 5, 0.44, span(0.3, 0.5), 0.075); break;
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
    case S_LADDER: ladder(hex, around); break;
    case S_TORCH: torch(hex, around, glow); break;
    case S_SIGN: sign(hex, around); break;
    case S_DOOR: door(hex, around); break;
    case S_SPIKES: spikes(hex); break;
    case S_RIFT: rift(hex); break;
    default: post(hex); break;
  }
}
