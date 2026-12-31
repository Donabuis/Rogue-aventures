/**
 * Voxel models of functional and decorative blocks: lanterns, stations, chests, the waystone, doors,
 * cacti, crystals and so on. Pure TypeScript, used by the chunk mesher.
 *
 * Models are built from small boxes measured in sixteenths of a block and go into the chunk's opaque
 * mesh, so they are lit and shadowed like terrain. Parts can carry a surface class (planks, bricks, cloth,
 * runes, ...; see surface.ts), glow, or be animated in the vertex shader (flames and floating cores).
 *
 * Everything is a pure function of the block, its position hash and its neighbours. A model stays inside
 * its cell, except that a few landmarks grow above it when there is no block on top of them.
 */
import { B, BLOCK_BY_ID, type BlockDef } from '../../../content/blocks';
import type { Builder } from './mesher';
import {
  AROUND_ABOVE, AROUND_BELOW, AROUND_NX, AROUND_NZ, AROUND_PX, AROUND_PZ, AROUND_SAME_ABOVE, AROUND_SAME_BELOW, AROUND_SAME_NX,
  AROUND_SAME_NZ, AROUND_SAME_PX, AROUND_SAME_PZ,
} from './plants';
import { SC, shade } from './surface';

/** Models that fill most of their cell darken the corners of the blocks around them. */
const BULKY = new Set<number>([
  B.WORKBENCH, B.FORGE, B.ALCHEMY_TABLE, B.CHEST, B.TREASURE_CHEST, B.TREASURE_CHEST_OPEN, B.BED, B.WAYSTONE, B.HEARTHSTONE,
  B.SHRINE, B.BOSS_ALTAR, B.BEACON, B.BEACON_UNLIT, B.STABLE, B.CRATE, B.HAY_BALE, B.PUMPKIN,
]);

// --- pen state: the model being drawn ---

let out: Builder;
let ox = 0;
let oy = 0;
let oz = 0;
/** Quarter turn about the cell centre. */
let rc = 1;
let rs = 0;
/** Sideways shift in sixteenths per sixteenth of height, for leaning parts. */
let skx = 0;
let skz = 0;
let cr = 0;
let cg = 0;
let cb = 0;
let glow = 0;
let cls = 0;
let s1 = 0;
let s2 = 0;
let s3 = 0;
let lSky = 0;
let lBlk = 0;
let around = 0;
let under = false;
let rng = 1;
let nx = 0;
let ny = 0;
let nz = 0;
/** Height range over which a flame's movement grows from nothing to full. */
let flame0 = 0;
let flame1 = 0;

function rnd(): number {
  rng ^= rng << 13;
  rng ^= rng >>> 17;
  rng ^= rng << 5;
  return (rng >>> 0) / 4294967296;
}
const span = (lo: number, hi: number): number => lo + (hi - lo) * rnd();

/** Colour of the boxes that follow, lit normally, with an optional surface class and its secondary colour. */
function paint(hex: number, surface: number = SC.PLAIN, sec = 0): void {
  cr = (hex >> 16) & 255;
  cg = (hex >> 8) & 255;
  cb = hex & 255;
  glow = 0;
  cls = surface;
  s1 = (sec >> 16) & 255;
  s2 = (sec >> 8) & 255;
  s3 = sec & 255;
}

/** Self-lit colour for the boxes that follow. */
function light(hex: number, amount = 255): void {
  paint(hex);
  glow = amount;
}

/** Self-lit parts that bob slowly in the air. */
function floating(hex: number): void {
  light(hex);
  cls = SC.FLOAT;
  s1 = 255;
  s2 = Math.floor(lSky + ox * 7 + oz * 13) & 255;
}

/** A runic surface: dark stone with glowing glyphs. */
function runes(hex: number, glyph: number): void {
  paint(hex, SC.RUNE, glyph);
}

const EDGE = 5;

function vert(x: number, y: number, z: number, f: number): void {
  const px = x - 8 + skx * y;
  const pz = z - 8 + skz * y;
  const wx = (8 + px * rc + pz * rs) / 16;
  const wz = (8 - px * rs + pz * rc) / 16;
  // Self-lit parts get no light from the scene, so their faces are told apart by a stronger step in brightness.
  const m = glow === 0 ? f * (y < EDGE ? 0.8 + (0.2 * y) / EDGE : 1) : f * f * f;
  if (cls === SC.FLAME) s1 = Math.round(255 * Math.min(1, Math.max(0, (y - flame0) / (flame1 - flame0))));
  out.surface(cls, s1, s2, s3);
  out.vertex(ox + wx, oy + y / 16, oz + wz, nx, ny, nz, Math.min(255, cr * m), Math.min(255, cg * m), Math.min(255, cb * m), 0, lSky, lBlk, 0xf3, glow);
}

function normal(x: number, y: number, z: number): void {
  nx = (x * rc + z * rs) * 127;
  ny = y * 127;
  nz = (-x * rs + z * rc) * 127;
}

function quad(
  ax: number, ay: number, az: number, bx: number, by: number, bz: number, x2: number, y2: number, z2: number, dx: number, dy: number, dz: number, f: number,
): void {
  out.reserve(4, 6);
  const base = out.nv;
  vert(ax, ay, az, f);
  vert(bx, by, bz, f);
  vert(x2, y2, z2, f);
  vert(dx, dy, dz, f);
  out.quad(base, under);
}

function tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, x2: number, y2: number, z2: number, f: number): void {
  out.reserve(3, 3);
  const base = out.nv;
  vert(ax, ay, az, f);
  vert(bx, by, bz, f);
  vert(x2, y2, z2, f);
  out.tri(base, under);
}

/** Faces that a box leaves out because they cannot be seen. */
const NO_TOP = 1;
const NO_BOTTOM = 2;
const NO_NX = 4;
const NO_PX = 8;
const NO_NZ = 16;
const NO_PZ = 32;
const NO_ENDS_X = NO_NX | NO_PX;
const NO_ENDS_Y = NO_TOP | NO_BOTTOM;

/** A box whose top is drawn in by `inset` on every side. */
function taper(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, inset: number, skip = 0): void {
  const a0 = x0 + inset;
  const a1 = x1 - inset;
  const c0 = z0 + inset;
  const c1 = z1 - inset;
  if (y0 <= 0 && around & AROUND_BELOW) skip |= NO_BOTTOM;
  if (y1 >= 16 && around & AROUND_ABOVE) skip |= NO_TOP;
  if (!(skip & NO_TOP)) {
    normal(0, 1, 0);
    quad(a0, y1, c0, a0, y1, c1, a1, y1, c1, a1, y1, c0, 1.04);
  }
  if (!(skip & NO_BOTTOM)) {
    normal(0, -1, 0);
    quad(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0.8);
  }
  if (!(skip & NO_PX)) {
    normal(1, 0, 0);
    quad(x1, y0, z0, a1, y1, c0, a1, y1, c1, x1, y0, z1, 0.97);
  }
  if (!(skip & NO_NX)) {
    normal(-1, 0, 0);
    quad(x0, y0, z0, x0, y0, z1, a0, y1, c1, a0, y1, c0, 0.97);
  }
  if (!(skip & NO_PZ)) {
    normal(0, 0, 1);
    quad(x0, y0, z1, x1, y0, z1, a1, y1, c1, a0, y1, c1, 1);
  }
  if (!(skip & NO_NZ)) {
    normal(0, 0, -1);
    quad(x0, y0, z0, a0, y1, c0, a1, y1, c0, x1, y0, z0, 0.93);
  }
}

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, skip = 0): void {
  taper(x0, y0, z0, x1, y1, z1, 0, skip);
}

/** A box centred on (x, z) with half width w. */
function block(x: number, z: number, w: number, y0: number, y1: number, skip = 0): void {
  box(x - w, y0, z - w, x + w, y1, z + w, skip);
}

/** A four-sided point standing on y0, or hanging from it when y1 is lower. */
function point(x: number, z: number, w: number, y0: number, y1: number): void {
  const x0 = x - w;
  const x1 = x + w;
  const z0 = z - w;
  const z1 = z + w;
  const up = y1 > y0;
  // Hanging points swap the base corners to keep the winding outward.
  normal(1, 0, 0);
  if (up) tri(x1, y0, z0, x, y1, z, x1, y0, z1, 0.97);
  else tri(x1, y0, z1, x, y1, z, x1, y0, z0, 0.97);
  normal(-1, 0, 0);
  if (up) tri(x0, y0, z1, x, y1, z, x0, y0, z0, 0.97);
  else tri(x0, y0, z0, x, y1, z, x0, y0, z1, 0.97);
  normal(0, 0, 1);
  if (up) tri(x1, y0, z1, x, y1, z, x0, y0, z1, 1);
  else tri(x0, y0, z1, x, y1, z, x1, y0, z1, 1);
  normal(0, 0, -1);
  if (up) tri(x0, y0, z0, x, y1, z, x1, y0, z0, 0.93);
  else tri(x1, y0, z0, x, y1, z, x0, y0, z0, 0.93);
}

/** The same box in all four corners, `d` in from the edge and `w` wide. */
function corners(d: number, w: number, y0: number, y1: number, skip = 0): void {
  const e = 16 - d - w;
  box(d, y0, d, d + w, y1, d + w, skip);
  box(e, y0, d, e + w, y1, d + w, skip);
  box(d, y0, e, d + w, y1, e + w, skip);
  box(e, y0, e, e + w, y1, e + w, skip);
}

/** Flame voxels: a broad base, a body and a bright tip that flicker more the higher they are. */
function flame(x: number, z: number, w: number, y: number, h: number, outer = 0xff6a16, inner = 0xffa82a, tip = 0xffe38a): void {
  flame0 = y;
  flame1 = y + h;
  const seed = Math.floor(rnd() * 256);
  const lx = x + span(-0.25, 0.25) * w;
  const lz = z + span(-0.25, 0.25) * w;
  const part = (hex: number, px: number, pz: number, hw: number, a: number, b: number, inset: number): void => {
    light(hex);
    cls = SC.FLAME;
    s2 = seed;
    taper(px - hw, y + h * a, pz - hw, px + hw, y + h * b, pz + hw, inset, NO_BOTTOM);
  };
  part(outer, x, z, w * 0.8, 0, 0.2, -w * 0.2);
  part(outer, x, z, w, 0.2, 0.5, w * 0.28);
  part(inner, lx, lz, w * 0.66, 0.5, 0.76, w * 0.24);
  part(tip, lx, lz, w * 0.36, 0.76, 1, w * 0.24);
}

/** Turn the model so that its back (-Z) meets the first solid neighbour. Returns false when there is none. */
function backToWall(): boolean {
  if (around & AROUND_NZ) turn(0);
  else if (around & AROUND_PZ) turn(2);
  else if (around & AROUND_NX) turn(1);
  else if (around & AROUND_PX) turn(3);
  else return false;
  return true;
}

function turn(q: number): void {
  rc = q === 0 ? 1 : q === 2 ? -1 : 0;
  rs = q === 1 ? 1 : q === 3 ? -1 : 0;
}

/** Back to a wall if there is one, otherwise any quarter turn. */
function settle(): void {
  if (!backToWall()) turn(Math.floor(rnd() * 4));
}

/** Nothing on top: landmarks may rise above their cell. */
const open = (): boolean => (around & AROUND_ABOVE) === 0;

const IRON = 0x4a4c58;
const IRON_LIGHT = 0x7c8090;
const OAK = 0x9a6f40;
const OAK_DARK = 0x6a4728;
const STONE = 0x8a8f98;
const STONE_DARK = 0x5c606c;
const GOLD = 0xe8b43a;
const AMBER = 0xffab3c;

// --- lights ---

function torch(): void {
  let y = 0;
  if (!(around & AROUND_BELOW) && backToWall()) {
    // Mounted on a wall: an iron bracket, and the stick leans away from the wall.
    paint(IRON);
    box(6.5, 2, 0, 9.5, 8, 1);
    box(7, 4, 1, 9, 5.2, 5.4, NO_NZ);
    skz = 0.34;
    ozShift(-5.6);
    y = 2;
  }
  paint(0x7a5230, SC.PLANKS);
  block(8, 8, 1, y, 9, NO_TOP);
  paint(0x3a2c24);
  block(8, 8, 1.5, 8.4, 10.6);
  flame(8, 8, 1.5, 10.6, 5.2);
  ozShift(0);
  skz = 0;
}

/** Shift of the model along its own Z axis, in sixteenths, applied in `vert` through the skew at height 0. */
function ozShift(d: number): void {
  oz = baseZ + (d * rc) / 16;
  ox = baseX + (d * rs) / 16;
}
let baseX = 0;
let baseZ = 0;

/** The glowing body shared by lanterns: amber panes with a bright flame shape behind them, in an iron frame. */
function lanternBody(y: number, pane: number, hot: number): void {
  light(pane, 215);
  box(4.6, y + 1, 4.6, 11.4, y + 8, 11.4, NO_ENDS_Y);
  light(hot);
  box(7, y + 1.6, 4.3, 9, y + 5.6, 11.7, NO_ENDS_Y | NO_ENDS_X);
  box(4.3, y + 1.6, 7, 11.7, y + 5.6, 9, NO_ENDS_Y | NO_NZ | NO_PZ);
  paint(IRON);
  box(3.6, y, 3.6, 12.4, y + 1.2, 12.4);
  corners(3.9, 1.4, y + 1.2, y + 8, NO_ENDS_Y);
  taper(3, y + 8, 3, 13, y + 10.4, 13, 2.6);
}

function lantern(pane: number, hot: number): void {
  const along = (around & AROUND_NX && around & AROUND_PX) || (around & AROUND_NZ && around & AROUND_PZ);
  if (along) {
    // Built into a wall or a beam: a frame that fills the opening.
    light(pane, 215);
    box(1.4, 1.4, 1.4, 14.6, 14.6, 14.6, NO_ENDS_Y);
    light(hot);
    box(5.4, 4, 1.1, 10.6, 11.4, 14.9, NO_ENDS_Y | NO_ENDS_X);
    box(1.1, 4, 5.4, 14.9, 11.4, 10.6, NO_ENDS_Y | NO_NZ | NO_PZ);
    paint(IRON);
    box(0, 0, 0, 16, 2, 16);
    box(0, 14, 0, 16, 16, 16);
    corners(0, 2, 2, 14, NO_ENDS_Y);
    return;
  }
  if (around & AROUND_ABOVE && !(around & AROUND_BELOW)) {
    paint(IRON_LIGHT);
    block(8, 8, 0.6, 12.4, 16, NO_ENDS_Y);
    lanternBody(2, pane, hot);
    return;
  }
  if (!(around & AROUND_BELOW) && backToWall()) {
    paint(IRON);
    box(6.5, 8, 0, 9.5, 15, 1);
    box(7.3, 13.2, 1, 8.7, 14.4, 9, NO_NZ);
    block(8, 8, 0.5, 11, 13.2, NO_ENDS_Y);
    lanternBody(1, pane, hot);
    return;
  }
  paint(IRON);
  box(5, 0, 5, 11, 1.4, 11);
  lanternBody(1.4, pane, hot);
  paint(IRON_LIGHT);
  block(8, 8, 1.1, 11.8, 13.4, NO_BOTTOM);
}

function crystalLamp(hex: number): void {
  const pale = 0xeefbff;
  const hang = around & AROUND_ABOVE && !(around & AROUND_BELOW);
  const y = hang ? 2 : 0;
  paint(STONE_DARK);
  if (hang) block(8, 8, 0.7, 13, 16, NO_ENDS_Y);
  else box(3, 0, 3, 13, 2, 13);
  paint(GOLD);
  box(4.5, y + 2, 4.5, 11.5, y + 3, 11.5);
  corners(3.6, 1.2, y + 2, y + 9.4);
  floating(hex);
  s1 = 90;
  taper(5.2, y + 7, 5.2, 10.8, y + 12, 10.8, 1.6);
  cls = SC.FLOAT;
  box(6, y + 4.4, 6, 10, y + 7, 10, NO_TOP);
  floating(pale);
  s1 = 90;
  box(6.6, y + 5.4, 5, 9.4, y + 9.6, 11, NO_ENDS_Y | NO_ENDS_X);
  if (hang) {
    paint(GOLD);
    box(4.5, 14, 4.5, 11.5, 15, 11.5);
  }
}

function campfire(): void {
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + span(-0.12, 0.12);
    paint(shade(STONE, span(0.72, 1.08)));
    const x = 8 + Math.cos(a) * 5.9;
    const z = 8 + Math.sin(a) * 5.9;
    const w = span(1.3, 1.8);
    box(x - w, 0, z - w, x + w, span(2, 3.2), z + w, NO_BOTTOM);
  }
  paint(0x2a1512, SC.EMBER, 0xff8a2a);
  box(3.6, 0, 3.6, 12.4, 1.2, 12.4, NO_BOTTOM);
  paint(0x5a3a22, SC.LOG);
  box(3, 1.2, 7, 13, 3.4, 9.2);
  paint(0x4d3322, SC.LOG);
  box(7, 2.6, 3, 9.2, 4.8, 13);
  flame(8, 8, 2.9, 3, 10.4);
  flame(5.6, 9.4, 1.5, 2, 6);
  flame(10.4, 6.8, 1.6, 2, 7);
}

function brazier(): void {
  paint(IRON);
  taper(4, 0, 4, 12, 2, 12, 1.4);
  block(8, 8, 1.4, 2, 6, NO_ENDS_Y);
  paint(shade(IRON, 1.15), SC.METAL);
  taper(4.5, 6, 4.5, 11.5, 7.5, 11.5, -1.5, NO_TOP);
  paint(IRON_LIGHT);
  box(2.4, 7.5, 2.4, 13.6, 9.6, 3.8);
  box(2.4, 7.5, 12.2, 13.6, 9.6, 13.6);
  box(2.4, 7.5, 3.8, 3.8, 9.6, 12.2, NO_NZ | NO_PZ);
  box(12.2, 7.5, 3.8, 13.6, 9.6, 12.2, NO_NZ | NO_PZ);
  paint(0x2a1512, SC.EMBER, 0xff8a2a);
  box(3.8, 7.5, 3.8, 12.2, 9, 12.2, NO_BOTTOM);
  flame(8, 8, 2.4, 9, 6.8);
  flame(5.8, 9.8, 1.2, 9, 3.8);
  flame(10.3, 6.4, 1.2, 9, 4.4);
}

// --- stations ---

function workbench(): void {
  settle();
  paint(OAK_DARK);
  corners(1, 2.4, 0, 10.6, NO_ENDS_Y);
  paint(shade(OAK, 0.9), SC.PLANKS);
  box(1.4, 3, 1.4, 14.6, 4, 14.6);
  paint(0xc29a62, SC.PLANKS);
  box(0, 10.6, 0, 16, 13, 16);
  paint(OAK_DARK);
  box(3.4, 7.6, 12.6, 12.6, 10.6, 14.4, NO_TOP | NO_NZ);
  paint(IRON_LIGHT);
  box(7.2, 8.6, 14.4, 8.8, 9.6, 15);
  // A vise, a hammer, a half-cut plank and a box of nails.
  box(1.6, 13, 11.4, 4.4, 15, 14.6, NO_BOTTOM);
  box(9.6, 13.3, 3.2, 11.4, 14.8, 6.2);
  paint(0x7a4a26);
  box(5, 13.2, 4.2, 9.6, 14.1, 5.2, NO_PX);
  paint(0xd9b480, SC.PLANKS);
  box(7.4, 13, 8.6, 15, 13.9, 11.4, NO_BOTTOM);
  paint(0xa8502e);
  box(1.4, 13, 1.6, 4, 15.2, 4.6, NO_BOTTOM);
  paint(OAK_DARK);
  box(1.8, 4, 3, 6.6, 7.4, 8);
}

function forge(): void {
  settle();
  const wall = 0x6e6872;
  paint(wall, SC.BRICK_SMALL, 0x3c3840);
  box(0, 0, 0, 16, 5, 16, NO_TOP);
  box(0, 5, 0, 3, 11, 16, NO_ENDS_Y);
  box(13, 5, 0, 16, 11, 16, NO_ENDS_Y);
  box(3, 5, 0, 13, 11, 3, NO_ENDS_Y | NO_ENDS_X);
  paint(STONE);
  box(0, 5, 14, 3, 6, 16.0, NO_ENDS_Y);
  paint(0x8c8f96, SC.BRICK_SMALL, 0x4a4650);
  if (open()) {
    taper(0, 11, 0, 16, 15, 16, 3);
    box(4.5, 15, 3.5, 11.5, 24, 10.5, NO_BOTTOM);
    paint(IRON);
    box(4, 24, 3, 12, 25.4, 11);
  } else {
    box(0, 11, 0, 16, 16, 16);
  }
  light(0xff7a22, 235);
  box(3, 5.02, 3, 13, 5.1, 16, NO_BOTTOM | NO_ENDS_X | NO_NZ | NO_PZ);
  paint(0x2a1512, SC.EMBER, 0xffa03a);
  for (let i = 0; i < 4; i++) {
    const x = 4.4 + i * 2.4;
    const z = 6 + ((i * 5) % 4) * 1.6;
    block(x, z, 1.4, 5, 6.4 + (i & 1), NO_BOTTOM);
  }
  flame(8, 6.4, 1.7, 6, 4.6);
  paint(IRON_LIGHT);
  box(2, 4, 16, 14, 5, 16, NO_ENDS_X);
  // Tongs leaning on the front.
  paint(IRON);
  box(14, 0, 14.8, 15, 9, 15.8);
}

function anvil(): void {
  settle();
  paint(0x6e4a2b, SC.LOG);
  box(3, 0, 4, 13, 5.4, 12, NO_TOP);
  paint(0xa8834f, SC.LOG_END, 0x6e4a2b);
  box(3, 5.3, 4, 13, 5.4, 12, NO_BOTTOM | NO_ENDS_X | NO_NZ | NO_PZ);
  paint(IRON);
  box(3.6, 5.4, 5, 12.4, 7, 11, NO_BOTTOM);
  box(5.6, 7, 6, 10.4, 9.4, 10, NO_ENDS_Y);
  box(3, 9.4, 5, 14, 12.4, 11, NO_TOP);
  box(0.6, 10.2, 6.2, 3, 12.2, 9.8, NO_PX);
  paint(0x9a9eac);
  box(3, 12.4, 5, 14, 13.2, 11, NO_BOTTOM);
  // A glowing blade blank waiting for the hammer.
  light(0xff9a3c, 200);
  box(5, 13.2, 7.4, 12, 13.8, 8.6, NO_BOTTOM);
}

/** A bottle: body, neck and cork. */
function bottle(x: number, z: number, w: number, y: number, h: number, hex: number, shine: number): void {
  light(hex, shine);
  block(x, z, w, y, y + h, NO_BOTTOM);
  paint(0xcfe6e6);
  block(x, z, w * 0.5, y + h, y + h + 1.2, NO_ENDS_Y);
  paint(0x8a5f38);
  block(x, z, w * 0.6, y + h + 1.2, y + h + 2, NO_BOTTOM);
}

function alchemyTable(): void {
  settle();
  paint(OAK_DARK);
  corners(1.2, 2, 0, 9, NO_ENDS_Y);
  paint(0x5a3f7a, SC.PLANKS);
  box(0.6, 9, 0.6, 15.4, 10.6, 15.4);
  paint(0x7a5aa8, SC.CLOTH);
  box(4, 7, 0.3, 12, 10.8, 15.7);
  bottle(3.4, 4, 1.5, 10.6, 2.8, 0x5fe08a, 150);
  bottle(7.4, 3, 1.1, 10.6, 3.6, 0xff6a8a, 150);
  bottle(12.4, 3.8, 1.8, 10.6, 2.4, 0x5ab8ff, 150);
  // An open book and a small mortar.
  paint(0x7a2f2a);
  box(4.2, 10.8, 8, 10, 11.2, 13.4, NO_BOTTOM);
  paint(0xf2e8cc);
  box(4.6, 11.2, 8.4, 9.6, 11.7, 13, NO_BOTTOM);
  paint(0x9a8f7a);
  box(7, 11.72, 8.4, 7.3, 11.78, 13, NO_BOTTOM);
  paint(STONE);
  taper(12.2, 10.6, 9.6, 14.2, 12.6, 11.6, -0.6);
}

function cookingPot(): void {
  paint(0x5a3a22, SC.LOG);
  box(2, 0, 7, 14, 1.8, 9);
  box(7, 1, 2, 9, 2.6, 14);
  paint(IRON);
  corners(3, 1.4, 0, 4.4, NO_ENDS_Y);
  paint(0x3c3e48);
  taper(4, 3, 4, 12, 5, 12, -1.4, NO_TOP);
  box(2.6, 5, 2.6, 13.4, 9.6, 13.4, NO_ENDS_Y);
  paint(IRON_LIGHT);
  box(2, 9.6, 2, 14, 11, 3.6);
  box(2, 9.6, 12.4, 14, 11, 14);
  box(2, 9.6, 3.6, 3.6, 11, 12.4, NO_NZ | NO_PZ);
  box(12.4, 9.6, 3.6, 14, 11, 12.4, NO_NZ | NO_PZ);
  paint(0xc9762e);
  box(3.6, 9.6, 3.6, 12.4, 10.1, 12.4, NO_BOTTOM | NO_ENDS_X | NO_NZ | NO_PZ);
  paint(0xe8c060);
  block(5.6, 9.6, 0.9, 10.1, 10.8, NO_BOTTOM);
  block(10, 5.6, 0.8, 10.1, 10.7, NO_BOTTOM);
  paint(0x6fae3e);
  block(6.8, 5.4, 0.8, 10.1, 10.6, NO_BOTTOM);
  paint(OAK);
  skz = 0.12;
  box(9, 9.8, 7.4, 10, 16, 8.4);
  skz = 0;
}

function loom(): void {
  settle();
  paint(OAK_DARK);
  box(0.6, 0, 3, 2.6, 1.6, 13);
  box(13.4, 0, 3, 15.4, 1.6, 13);
  paint(OAK, SC.PLANKS);
  box(0.8, 1.6, 7, 2.4, 15.4, 9, NO_BOTTOM);
  box(13.6, 1.6, 7, 15.2, 15.4, 9, NO_BOTTOM);
  paint(shade(OAK, 1.15));
  box(2.4, 13.4, 6.6, 13.6, 15, 9.4, NO_ENDS_X);
  box(2.4, 2.4, 6.6, 13.6, 4, 9.4, NO_ENDS_X);
  paint(0xf0ece0, SC.THATCH);
  box(3.4, 8, 7.8, 12.6, 13.4, 8.2, NO_ENDS_Y);
  const dye = [0xc23b3b, 0x3b5fc2, 0x3f8f5a, 0xd9a23a][Math.floor(rnd() * 4)] as number;
  paint(dye, SC.CLOTH);
  box(3.4, 4, 7.6, 12.6, 8, 8.4, NO_ENDS_Y);
  paint(0xf0ece0);
  box(3.4, 6, 7.5, 12.6, 6.8, 8.5, NO_ENDS_Y);
  paint(OAK_DARK);
  box(3, 8, 9.2, 13, 8.8, 10.2);
  // Balls of yarn.
  paint(dye);
  block(5, 12, 1.4, 0, 2.6, NO_BOTTOM);
  paint(0xf0ece0);
  block(8.4, 12.6, 1.2, 0, 2.2, NO_BOTTOM);
}

function chest(treasure: boolean, opened: boolean): void {
  settle();
  const wood = treasure ? 0x7a3a2a : 0x8a5a2b;
  const lid = treasure ? 0x8f4632 : 0xa8723a;
  const trim = treasure ? GOLD : IRON_LIGHT;
  // Iron or gold straps on the corners leave the planks of the sides free.
  const straps = (y0: number, y1: number): void => {
    for (let i = 0; i < 4; i++) {
      const x = i & 1 ? 12.8 : 1;
      const z = i & 2 ? 12.2 : 2;
      box(x, y0, z, x + 2.2, y1, z + 2.2, NO_TOP);
    }
  };
  paint(wood, SC.PLANKS);
  box(1.4, 0, 2.4, 14.6, 8, 14, NO_TOP);
  paint(trim);
  straps(0, 8);
  box(1.1, 6.9, 2.1, 14.9, 8.2, 14.3);
  if (opened) {
    // The lid stands open against the back.
    paint(0x241810);
    box(2.8, 8.21, 4, 13.2, 8.26, 12.8, NO_BOTTOM | NO_ENDS_X | NO_NZ | NO_PZ);
    paint(GOLD);
    block(5, 9, 0.8, 8.2, 9, NO_BOTTOM);
    block(10.6, 6.6, 0.7, 8.2, 8.8, NO_BOTTOM);
    paint(lid, SC.PLANKS);
    box(1.4, 8.2, 1.2, 14.6, 15.2, 3.6);
    paint(trim);
    box(1, 8.2, 1, 2.6, 15.6, 3.9);
    box(13.4, 8.2, 1, 15, 15.6, 3.9);
    box(6.8, 13.2, 1, 9.2, 15.6, 3.9);
    return;
  }
  paint(lid, SC.PLANKS);
  box(1.4, 8.2, 2.4, 14.6, 10.8, 14, NO_ENDS_Y);
  taper(1.4, 10.8, 2.4, 14.6, 13, 14, 1.7, NO_BOTTOM);
  paint(trim);
  box(3.2, 8.2, 2.1, 4.8, 11, 14.3, NO_BOTTOM);
  box(11.2, 8.2, 2.1, 12.8, 11, 14.3, NO_BOTTOM);
  box(3.2, 11, 3.6, 4.8, 13.3, 12.8, NO_BOTTOM);
  box(11.2, 11, 3.6, 12.8, 13.3, 12.8, NO_BOTTOM);
  if (treasure) light(0xffd86a, 200);
  else paint(GOLD);
  box(6.8, 6.2, 14.2, 9.2, 9.8, 15.2, NO_NZ);
  paint(0x2a2018);
  box(7.6, 7.2, 15.2, 8.4, 8.6, 15.3, NO_NZ);
}

function bed(hex: number): void {
  settle();
  paint(OAK_DARK);
  box(0.6, 0, 0, 15.4, 11, 1.6);
  corners(0.8, 1.8, 0, 3, NO_ENDS_Y);
  paint(OAK, SC.PLANKS);
  box(0.6, 2.4, 1.6, 15.4, 4.4, 15.6, NO_NZ);
  paint(0xf2ece0, SC.CLOTH);
  box(1.4, 4.4, 1.6, 14.6, 6.6, 15, NO_BOTTOM | NO_NZ);
  box(3, 6.6, 2.2, 13, 8.4, 5.8, NO_BOTTOM);
  paint(hex, SC.CLOTH);
  box(0.9, 4, 7.4, 15.1, 7.4, 15.5, NO_BOTTOM);
  paint(shade(hex, 1.35), SC.CLOTH);
  box(0.8, 5, 7, 15.2, 7.7, 8.8, NO_BOTTOM);
  paint(0xf0cf6a);
  box(0.8, 4.4, 11, 15.2, 7.5, 11.9, NO_BOTTOM);
}

function stable(): void {
  settle();
  paint(OAK_DARK);
  const high = open() ? 22 : 15;
  corners(0.4, 1.8, 0, high, NO_BOTTOM);
  paint(OAK, SC.PLANKS);
  box(0.4, 1, 0.4, 15.6, 2.6, 15.6);
  // The nest.
  paint(0xd9b84a, SC.HAY, 0xb8923a);
  box(2, 2.6, 2, 14, 6, 4.6, NO_BOTTOM);
  box(2, 2.6, 11.4, 14, 5, 14, NO_BOTTOM);
  box(2, 2.6, 4.6, 4.6, 6, 11.4, NO_BOTTOM | NO_NZ | NO_PZ);
  box(11.4, 2.6, 4.6, 14, 6, 11.4, NO_BOTTOM | NO_NZ | NO_PZ);
  paint(0xc8a53e, SC.HAY, 0xc8a53e);
  box(4.6, 2.6, 4.6, 11.4, 3.6, 11.4, NO_BOTTOM | NO_ENDS_X | NO_NZ | NO_PZ);
  paint(0xf2e4cc);
  block(7, 8.4, 1.4, 3.6, 6.4, NO_BOTTOM);
  paint(0xbfe0d8);
  block(9.6, 7, 1.2, 3.6, 5.8, NO_BOTTOM);
  // Perch and awning.
  paint(OAK);
  box(2.2, high - 5, 1, 13.8, high - 4, 2, NO_ENDS_X);
  paint(0xc9574a, SC.CLOTH);
  taper(0, high, 0, 16, high + 1.6, 16, 2);
  paint(0xf2ece0, SC.CLOTH);
  box(0, high - 1.4, 15.7, 16, high, 16);
}

// --- landmarks ---

function waystone(): void {
  const rune = 0x6fe8ff;
  const rock = 0x7f8ea2;
  const top = open() ? 1.8 : 1;
  paint(shade(rock, 0.8), SC.BRICK_SMALL, 0x4a5262);
  box(0.6, 0, 0.6, 15.4, 2.4, 15.4);
  paint(rock);
  taper(2, 2.4, 2, 14, 4, 14, 0.8, NO_BOTTOM);
  runes(rock, rune);
  box(3.6, 4, 3.6, 12.4, 4 + 4 * top, 12.4, NO_ENDS_Y);
  paint(shade(rock, 1.12));
  const y = 4 + 4 * top;
  box(3, y, 3, 13, y + 1.2, 13);
  // Four prongs lean over the core.
  const h = y + 1.2 + 5.6 * top;
  corners(2.6, 2, y + 1.2, h, NO_BOTTOM);
  paint(shade(rock, 1.2));
  corners(3.4, 2, h, h + 1.6, NO_BOTTOM);
  light(rune);
  corners(3.4, 0.7, y + 3, y + 5);
  floating(0x9af2ff);
  const c = y + 1.2 + 3.4 * top;
  taper(5.4, c, 5.4, 10.6, c + 2.9 * top, 10.6, 2, NO_BOTTOM);
  taper(7, c - 1.6 * top, 7, 9, c, 9, -1.6, NO_TOP);
}

function hearthstone(): void {
  const rock = 0x9a6a58;
  paint(rock, SC.BRICK_SMALL, 0x5a4038);
  box(0.6, 0, 0.6, 15.4, 5, 15.4, NO_TOP);
  paint(0xb08a78);
  box(0, 5, 0, 16, 6.6, 3);
  box(0, 5, 13, 16, 6.6, 16);
  box(0, 5, 3, 3, 6.6, 13, NO_NZ | NO_PZ);
  box(13, 5, 3, 16, 6.6, 13, NO_NZ | NO_PZ);
  paint(0x2a1512, SC.EMBER, 0xffa03a);
  box(3, 4, 3, 13, 5.6, 13, NO_BOTTOM | NO_ENDS_X | NO_NZ | NO_PZ);
  light(0xffb84a);
  box(6.6, 1.6, 0.5, 9.4, 3.8, 15.5, NO_ENDS_Y | NO_ENDS_X);
  box(0.5, 1.6, 6.6, 15.5, 3.8, 9.4, NO_ENDS_Y | NO_NZ | NO_PZ);
  paint(0xb08a78);
  corners(0.4, 2.4, 6.6, 9, NO_BOTTOM);
  flame(8, 8, 2.8, 5.6, 9.6);
  flame(5.4, 9.6, 1.3, 5.6, 5);
  flame(10.6, 6.2, 1.3, 5.6, 5.6);
}

function questBoard(): void {
  // The wide side faces across the block, back to a wall when there is one.
  backToWall();
  const y = open() ? 9 : 5;
  const h = open() ? 13 : 9;
  paint(OAK_DARK, SC.LOG);
  box(0.6, 0, 6.6, 2.8, y + h + 1, 9.4);
  box(13.2, 0, 6.6, 15.4, y + h + 1, 9.4);
  paint(0xb08a58, SC.PLANKS);
  box(2.8, y, 7.2, 13.2, y + h, 8.8, NO_ENDS_X);
  paint(OAK_DARK);
  box(2.8, y - 0.8, 6.9, 13.2, y + 0.4, 9.1, NO_ENDS_X);
  paint(0xa8503c, SC.SHINGLES);
  taper(0, y + h + 0.6, 4.4, 16, y + h + 3.6, 11.6, 1.6);
  const paper = [0xf6ecd0, 0xe8d8ac, 0xf2f0e6, 0xf0d8a8];
  for (let i = 0; i < 5; i++) {
    const px = 3.6 + (i % 3) * 3.3 + span(-0.3, 0.3);
    const py = y + (i < 3 ? h * 0.56 : h * 0.14) + span(-0.4, 0.4);
    const w = span(2, 2.8);
    const t = span(2.6, 3.8) * (h / 13);
    paint(paper[i % 4] as number);
    box(px + (i > 2 ? 1.4 : 0), py, 7, px + (i > 2 ? 1.4 : 0) + w, py + t, 9, NO_ENDS_Y | NO_ENDS_X);
    paint(i & 1 ? 0xc23b3b : 0x3b5fc2);
    box(px + (i > 2 ? 1.4 : 0) + w * 0.4, py + t - 0.8, 6.8, px + (i > 2 ? 1.4 : 0) + w * 0.4 + 0.7, py + t - 0.1, 9.2, NO_ENDS_Y | NO_ENDS_X);
  }
}

function shrine(): void {
  const rock = 0xe6e0d2;
  const h = open() ? 24 : 15;
  paint(shade(rock, 0.86), SC.BRICK_SMALL, 0x9a9284);
  box(0.4, 0, 0.4, 15.6, 2.4, 15.6);
  paint(rock);
  box(2, 2.4, 2, 14, 4.2, 14, NO_BOTTOM);
  box(1.6, 4.2, 6, 4, h - 2.4, 10, NO_ENDS_Y);
  box(12, 4.2, 6, 14.4, h - 2.4, 10, NO_ENDS_Y);
  paint(shade(rock, 1.05));
  box(0.8, h - 2.4, 5.2, 15.2, h, 10.8);
  paint(GOLD);
  box(0.6, h - 3, 5, 15.4, h - 2.4, 11);
  box(6, 4.2, 6, 10, 5.4, 10, NO_BOTTOM);
  floating(0xffe89a);
  const c = (h + 4) / 2;
  taper(5.6, c, 5.6, 10.4, c + h * 0.17, 10.4, 1.9, NO_BOTTOM);
  taper(7.4, c - h * 0.14, 7.4, 8.6, c, 8.6, -1.8, NO_TOP);
}

function runeStone(hex: number): void {
  turn(Math.floor(rnd() * 4));
  const tall = open() ? 24 : 15;
  paint(shade(hex, 0.8));
  box(1.4, 0, 2.4, 14.6, 1.8, 13.6);
  paint(shade(hex, 0.9));
  block(3, 13, 1.6, 0, 2.6, NO_BOTTOM);
  block(13.4, 3.4, 1.4, 0, 3, NO_BOTTOM);
  runes(hex, 0x9ad8ff);
  taper(3, 1.8, 5, 13, tall * 0.62, 11, 0.4, NO_ENDS_Y);
  taper(3.4, tall * 0.62, 5.4, 12.6, tall - 2, 10.6, 0.8, NO_ENDS_Y);
  paint(shade(hex, 1.1));
  taper(4.2, tall - 2, 6.2, 11.8, tall, 9.8, 1.4, NO_BOTTOM);
}

function bossAltar(): void {
  const rock = 0x4a3540;
  const blood = 0xff5a6a;
  paint(rock, SC.BRICK_SMALL, 0x241a22);
  box(0, 0, 0, 16, 3.4, 16);
  runes(shade(rock, 1.1), blood);
  taper(1.6, 3.4, 1.6, 14.4, 9.4, 14.4, 1.2, NO_ENDS_Y);
  paint(shade(rock, 1.3));
  box(1, 9.4, 1, 15, 11.4, 15);
  light(blood, 230);
  box(4, 11.42, 4, 12, 11.5, 12, NO_BOTTOM | NO_ENDS_X | NO_NZ | NO_PZ);
  paint(0xd8cdb8);
  // Curved horns on the corners.
  for (let i = 0; i < 4; i++) {
    const x = i & 1 ? 13 : 3;
    const z = i & 2 ? 13 : 3;
    block(x, z, 1.3, 11.4, 14.4, NO_BOTTOM);
    point(x, z, 1.1, 14.4, open() ? 19 : 16);
  }
  flame(8, 8, 2.4, 11.4, open() ? 9 : 4.4, 0xd92a48, 0xff5a6a, 0xffc0b0);
}

function beacon(lit: boolean): void {
  const rock = lit ? 0x9a8a6e : 0x6e675e;
  const up = open();
  const k = up ? 1.6 : 1;
  paint(shade(rock, 0.85), SC.BRICK_SMALL, 0x3c3630);
  box(1, 0, 1, 15, 2.6, 15);
  if (lit) runes(rock, 0xffc24a);
  else paint(rock, SC.STONE);
  taper(3, 2.6, 3, 13, 6 * k, 13, 1, NO_ENDS_Y);
  paint(lit ? GOLD : IRON_LIGHT);
  box(1.8, 6 * k, 1.8, 14.2, 7.4 * k, 14.2);
  paint(lit ? shade(GOLD, 0.85) : IRON);
  corners(1.8, 1.8, 7.4 * k, 13 * k, NO_BOTTOM);
  if (!lit) {
    paint(0x2a2622, SC.COBBLE, 0x15120f);
    taper(4, 7.4 * k, 4, 12, 9.4 * k, 12, 1.6, NO_BOTTOM);
    return;
  }
  flame(8, 8, 3.4, 7.4 * k, 5.4 * k, 0xff9a2a, 0xffc84a, 0xfff2b0);
  floating(0xfff0b8);
  box(6, 9 * k, 6, 10, 9 * k + 4, 10);
}

// --- doors, furniture and storage ---

/** A door leaf of planks with iron straps, spanning x at the middle of the cell. */
function doorLeaf(z0: number, z1: number): void {
  const upper = (around & AROUND_SAME_BELOW) !== 0;
  paint(0x8a6038, SC.PLANKS);
  box(0.6, 0, z0, 15.4, 16, z1);
  paint(OAK_DARK);
  box(0, 0, z0 - 0.4, 1.4, 16, z1 + 0.4);
  box(14.6, 0, z0 - 0.4, 16, 16, z1 + 0.4);
  paint(IRON);
  if (upper) {
    box(1.4, 11, z0 - 0.3, 10, 12.6, z1 + 0.3, NO_NX);
    light(0xffc46a, 120);
    box(6, 5, z0 - 0.15, 10, 9, z1 + 0.15, NO_ENDS_Y | NO_ENDS_X);
    paint(OAK_DARK);
    box(7.6, 5, z0 - 0.3, 8.4, 9, z1 + 0.3, NO_ENDS_Y);
  } else {
    box(1.4, 3.4, z0 - 0.3, 10, 5, z1 + 0.3, NO_NX);
    paint(GOLD);
    box(12, 11.4, z0 - 1, 13.4, 13, z1 + 1);
  }
}

function doorClosed(): void {
  const alongX = around & (AROUND_NX | AROUND_PX | AROUND_SAME_NX | AROUND_SAME_PX);
  const alongZ = around & (AROUND_NZ | AROUND_PZ | AROUND_SAME_NZ | AROUND_SAME_PZ);
  turn(alongZ && !alongX ? 1 : 0);
  doorLeaf(6.6, 9.4);
}

/** The leaf swung flat against one side of the doorway. */
function doorOpen(): void {
  if (around & AROUND_NX) turn(1);
  else if (around & AROUND_PX) turn(3);
  else if (around & AROUND_PZ) turn(2);
  else turn(0);
  doorLeaf(1.1, 3.4);
}

function ladder(hex: number): void {
  if (!backToWall()) ozShift(6);
  paint(shade(hex, 0.8));
  box(1.6, 0, 0.4, 3.4, 16, 2, NO_ENDS_Y);
  box(12.6, 0, 0.4, 14.4, 16, 2, NO_ENDS_Y);
  paint(shade(hex, 1.06));
  for (let i = 0; i < 4; i++) box(3.4, 1.4 + i * 4, 0.7, 12.6, 2.8 + i * 4, 1.8, NO_ENDS_X);
}

function sign(hex: number): void {
  settle();
  paint(OAK_DARK);
  block(8, 8, 1, 0, 14.6);
  paint(hex, SC.PLANKS);
  box(1.6, 7.6, 9, 13, 13.6, 10.2);
  box(13, 8.8, 9, 14.6, 12.4, 10.2, NO_NX);
  paint(0x4a3524);
  box(3, 11.4, 10.2, 11, 12.2, 10.35, NO_NZ);
  box(3, 9.2, 10.2, 8.4, 10, 10.35, NO_NZ);
}

function spikes(hex: number): void {
  paint(IRON);
  box(0.6, 0, 0.6, 15.4, 0.9, 15.4);
  for (let i = 0; i < 5; i++) {
    const x = i === 4 ? 8 : i & 1 ? 12.2 : 3.8;
    const z = i === 4 ? 8 : i & 2 ? 12.2 : 3.8;
    paint(shade(hex, span(0.95, 1.2)));
    const h = span(8, 11) + (i === 4 ? 1.5 : 0);
    block(x, z, 1.5, 0.9, h * 0.35, NO_ENDS_Y);
    point(x, z, 1.5, h * 0.35, h);
  }
}

function crate(hex: number): void {
  paint(shade(hex, 0.86), SC.PLANKS);
  box(0.9, 0.9, 0.9, 15.1, 15.1, 15.1, NO_BOTTOM);
  paint(shade(hex, 1.18));
  corners(0, 2.2, 0, 16, NO_BOTTOM);
  const bar = (y0: number, y1: number, skip: number): void => {
    box(2.2, y0, 0, 13.8, y1, 2, NO_ENDS_X | skip);
    box(2.2, y0, 14, 13.8, y1, 16, NO_ENDS_X | skip);
    box(0, y0, 2.2, 2, y1, 13.8, NO_NZ | NO_PZ | skip);
    box(14, y0, 2.2, 16, y1, 13.8, NO_NZ | NO_PZ | skip);
  };
  bar(13.8, 16, 0);
  bar(0, 2.2, NO_BOTTOM);
}

function hayBale(hex: number): void {
  turn(Math.floor(rnd() * 2));
  paint(hex, SC.HAY, 0x8a6a2e);
  box(0.4, 0, 0.4, 15.6, 14.6, 15.6);
  paint(shade(hex, 0.92), SC.HAY, 0x8a6a2e);
  box(1.4, 14.6, 1.2, 14.6, 16, 14.8, NO_BOTTOM);
  paint(0x8a5f34);
  for (let i = 0; i < 2; i++) {
    const x = i ? 11 : 3.8;
    box(x, 0, 0.1, x + 1.2, 16.0, 15.9, NO_ENDS_X | NO_BOTTOM);
  }
}

function gourd(hex: number): void {
  turn(Math.floor(rnd() * 4));
  const h = span(9, 11.5);
  paint(hex);
  box(3.6, 0.6, 1.4, 12.4, h - 0.4, 14.6);
  box(1.4, 0.6, 3.6, 14.6, h - 0.4, 12.4);
  paint(shade(hex, 1.12));
  box(6.4, 0, 0.9, 9.6, h, 15.1, NO_BOTTOM);
  box(0.9, 0, 6.4, 15.1, h, 9.6, NO_BOTTOM);
  paint(shade(hex, 0.86));
  box(2.4, 0, 2.4, 13.6, h - 0.8, 13.6, NO_BOTTOM);
  paint(0x5f7a34);
  skx = 0.12;
  block(7.2, 8, 0.9, h, h + 3, NO_BOTTOM);
  skx = 0;
  paint(0x4f8f3a);
  box(8, h, 8.4, 12, h + 0.7, 11.4, NO_BOTTOM);
}

function cactus(hex: number, column: number): void {
  const same = AROUND_SAME_NX | AROUND_SAME_PX | AROUND_SAME_NZ | AROUND_SAME_PZ;
  const above = (around & AROUND_SAME_ABOVE) !== 0;
  const below = (around & (AROUND_SAME_BELOW | AROUND_BELOW)) !== 0;
  // An arm hangs on a neighbour rather than standing on something.
  const arm = !below || ((around & same) !== 0 && !(around & AROUND_SAME_BELOW) && !(around & AROUND_BELOW));
  const w = arm ? 3.4 : 5;
  const top = above ? 16 : arm ? 13 : 14;
  const y0 = below ? 0 : 4;
  paint(hex, SC.CACTUS);
  block(8, 8, w, y0, top, above ? NO_ENDS_Y : 0);
  if (!above) {
    paint(shade(hex, 1.12), SC.CACTUS);
    block(8, 8, w - 1.4, top, top + 1.6, NO_BOTTOM);
    if ((column & 7) < 4) {
      paint(0xf27aa8);
      block(8, 8, 1.4, top + 1.6, 16, NO_BOTTOM);
      paint(0xffd86a);
      block(8, 8, 0.6, 15.6, 16, NO_BOTTOM);
    }
  }
  paint(shade(hex, 0.94), SC.CACTUS);
  const reach = 8 - w;
  if (around & AROUND_SAME_NX) box(0, 4.6, 5, reach, 10.6, 11, NO_ENDS_X);
  if (around & AROUND_SAME_PX) box(16 - reach, 4.6, 5, 16, 10.6, 11, NO_ENDS_X);
  if (around & AROUND_SAME_NZ) box(5, 4.6, 0, 11, 10.6, reach, NO_NZ | NO_PZ);
  if (around & AROUND_SAME_PZ) box(5, 4.6, 16 - reach, 11, 10.6, 16, NO_NZ | NO_PZ);
  // Spines on alternating ribs.
  paint(0xf0ead0);
  for (let i = 0; i < 4; i++) {
    const y = y0 + 2 + ((i * 5 + (column & 3)) % 11);
    if (y > top - 1) continue;
    const s = i & 1 ? 1.9 : -1.9;
    if (i < 2) box(8 + s - 0.3, y, 8 - w - 1, 8 + s + 0.3, y + 0.6, 8 + w + 1, NO_ENDS_Y);
    else box(8 - w - 1, y, 8 + s - 0.3, 8 + w + 1, y + 0.6, 8 + s + 0.3, NO_ENDS_Y);
  }
}

// --- formations ---

function rift(hex: number): void {
  for (let i = 0; i < 2; i++) {
    turn(i);
    for (let layer = 0; layer < 3; layer++) {
      const w = layer === 0 ? 6.2 : layer === 1 ? 4.2 : 2;
      const h = layer === 0 ? 7.8 : layer === 1 ? 6 : 4;
      const hex2 = layer === 0 ? shade(hex, 0.72) : layer === 1 ? shade(hex, 1.25) : 0xfbeaff;
      const d = 0.1 + layer * 0.25;
      light(hex2);
      normal(0, 0, 1);
      quad(8, 8 - h, 8 + d, 8 + w, 8, 8 + d, 8, 8 + h, 8 + d, 8 - w, 8, 8 + d, 1);
      normal(0, 0, -1);
      quad(8, 8 - h, 8 - d, 8 - w, 8, 8 - d, 8, 8 + h, 8 - d, 8 + w, 8, 8 - d, 1);
    }
  }
  turn(0);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + span(-0.3, 0.3);
    floating(i & 1 ? 0xe0b0ff : hex);
    s2 = i * 50;
    const y = span(2, 13);
    block(8 + Math.cos(a) * 6.4, 8 + Math.sin(a) * 6.4, span(0.5, 1), y, y + span(1, 2));
  }
}

function icicle(hex: number): void {
  const n = 4 + Math.floor(rnd() * 2);
  for (let i = 0; i < n; i++) {
    const w = span(0.9, 1.8);
    const x = span(2.4, 13.6);
    const z = span(2.4, 13.6);
    const len = span(3, 8) + (i === 0 ? 4 : 0);
    paint(shade(hex, span(0.92, 1.1)), SC.ICE);
    block(x, z, w, 16 - len * 0.3, 16, NO_ENDS_Y);
    point(x, z, w, 16 - len * 0.3, 16 - len);
  }
  paint(0xf2fafe);
  box(2, 15.4, 2, 14, 16, 14);
}

function stalagmite(hex: number): void {
  turn(Math.floor(rnd() * 4));
  const spire = (x: number, z: number, w: number, h: number): void => {
    let y = 0;
    let r = w;
    let cx = x;
    let cz = z;
    for (let i = 0; i < 3; i++) {
      const y1 = h * (0.24 + i * 0.25);
      const inset = r * 0.2;
      paint(shade(hex, 0.86 + 0.1 * i), SC.STONE);
      taper(cx - r, y, cz - r, cx + r, y1, cz + r, inset, i ? NO_BOTTOM : 0);
      y = y1;
      r = (r - inset) * 0.86;
      cx += span(-0.25, 0.25);
      cz += span(-0.25, 0.25);
    }
    paint(shade(hex, 1.2), SC.STONE);
    point(cx, cz, r, y, h);
  };
  spire(8, 8, span(2.6, 3.2), span(11.5, 15.6));
  if (rnd() < 0.8) spire(4, 11.4, span(1.5, 1.9), span(5, 8));
  if (rnd() < 0.7) spire(12, 5, span(1.3, 1.7), span(3.5, 6));
  paint(shade(hex, 0.8), SC.STONE);
  taper(3.4, 0, 4, 12.4, 1.3, 12.2, 1);
}

function emberVent(): void {
  const rock = 0x46302a;
  paint(rock, SC.EMBER, 0xff8a2a);
  taper(2, 0, 2, 14, 2.6, 14, 2);
  paint(shade(rock, 1.2));
  box(4, 2.6, 4, 12, 4.4, 5.8, NO_BOTTOM);
  box(4, 2.6, 10.2, 12, 4, 12, NO_BOTTOM);
  box(4, 2.6, 5.8, 5.8, 4.8, 10.2, NO_BOTTOM | NO_NZ | NO_PZ);
  box(10.2, 2.6, 5.8, 12, 4.2, 10.2, NO_BOTTOM | NO_NZ | NO_PZ);
  light(0xffa03a);
  box(5.8, 2.6, 5.8, 10.2, 3.3, 10.2, NO_BOTTOM | NO_ENDS_X | NO_NZ | NO_PZ);
  flame(8, 8, 1.4, 3.3, 4.6);
}

function crystalCluster(hex: number): void {
  turn(Math.floor(rnd() * 4));
  paint(0x6a6880, SC.STONE);
  taper(3, 0, 4, 11, 1.7, 12, 1);
  taper(7, 0, 3, 13, 1.2, 9, 0.8);
  const deep = shade(hex, 0.74);
  const n = 5 + Math.floor(rnd() * 2);
  for (let i = 0; i < n; i++) {
    const a = (i / (n - 1)) * Math.PI * 2 + span(-0.3, 0.3);
    const r = i === 0 ? 0 : span(1.8, 3);
    const lean = i === 0 ? 0.05 : span(0.24, 0.42);
    const x = 8 + Math.cos(a) * r;
    const z = 8 + Math.sin(a) * r;
    const w = i === 0 ? span(1.6, 2) : span(0.8, 1.3);
    const h = i === 0 ? span(11, 14.5) : span(5, 9);
    skx = Math.cos(a) * lean;
    skz = Math.sin(a) * lean;
    light(i & 1 ? deep : shade(hex, 0.88), 210);
    taper(x - w * 0.8, 0.6, z - w * 0.8, x + w * 0.8, h * 0.64, z + w * 0.8, -w * 0.2, NO_ENDS_Y);
    light(i & 1 ? hex : shade(hex, 1.16), 235);
    point(x, z, w, h * 0.64, h);
  }
  skx = 0;
  skz = 0;
}

// --- dispatch ---

type Model = (d: BlockDef, column: number) => void;

const MODELS = new Map<number, Model>([
  [B.TORCH, torch],
  [B.LANTERN, () => lantern(AMBER, 0xfff0b4)],
  [B.CRYSTAL_LAMP, (d) => crystalLamp(d.color)],
  [B.CAMPFIRE, campfire],
  [B.BRAZIER, brazier],
  [B.WORKBENCH, workbench],
  [B.FORGE, forge],
  [B.ANVIL, anvil],
  [B.ALCHEMY_TABLE, alchemyTable],
  [B.COOKING_POT, cookingPot],
  [B.LOOM, loom],
  [B.CHEST, () => chest(false, false)],
  [B.TREASURE_CHEST, () => chest(true, false)],
  [B.TREASURE_CHEST_OPEN, () => chest(true, true)],
  [B.BED, (d) => bed(d.color)],
  [B.STABLE, stable],
  [B.WAYSTONE, waystone],
  [B.HEARTHSTONE, hearthstone],
  [B.QUEST_BOARD, questBoard],
  [B.SHRINE, shrine],
  [B.RUNE_STONE, (d) => runeStone(d.color)],
  [B.BOSS_ALTAR, bossAltar],
  [B.BEACON, () => beacon(true)],
  [B.BEACON_UNLIT, () => beacon(false)],
  [B.DOOR_CLOSED, doorClosed],
  [B.DOOR_OPEN, doorOpen],
  [B.LADDER, (d) => ladder(d.color)],
  [B.SIGN, (d) => sign(d.color)],
  [B.SPIKES, (d) => spikes(d.color)],
  [B.CRATE, (d) => crate(d.color)],
  [B.HAY_BALE, (d) => hayBale(d.color)],
  [B.PUMPKIN, (d) => gourd(d.color)],
  [B.CACTUS, (d, column) => cactus(d.color, column)],
  [B.RIFT_PORTAL, (d) => rift(d.color)],
  [B.ICICLE, (d) => icicle(d.color)],
  [B.STALAGMITE, (d) => stalagmite(d.color)],
  [B.EMBER_VENT, emberVent],
  [B.CRYSTAL_CLUSTER, (d) => crystalCluster(d.color)],
]);

/** Blocks that are drawn as models, by id. */
export const PROP_BLOCKS: readonly number[] = [...MODELS.keys()];

/** Model code of a block (its id), or 0 when it is drawn as a cube or a plant. */
export const propShape = (d: BlockDef): number => (MODELS.has(d.id) && d.shape !== 'none' && d.shape !== 'liquid' ? d.id : 0);

export const isBulky = (prop: number): boolean => BULKY.has(prop);

/**
 * Emit the model of one block into the opaque mesh. (x, y, z) is its chunk-local cell, `hash` a hash of its world
 * position and `columnHash` one of its world column. `sky` and `blk` are the light of the cell, 0..LIGHT_SCALE;
 * `neighbours` is a set of AROUND_* bits.
 */
export function emitProp(
  target: Builder, prop: number, x: number, y: number, z: number, hash: number, columnHash: number,
  sky: number, blk: number, neighbours: number,
): void {
  out = target;
  baseX = ox = x;
  oy = y;
  baseZ = oz = z;
  skx = 0;
  skz = 0;
  turn(0);
  lSky = sky;
  lBlk = blk;
  around = neighbours;
  under = sky === 0;
  rng = hash | 1;
  (MODELS.get(prop) as Model)(BLOCK_BY_ID[prop] as BlockDef, columnHash);
  out.surface(0, 0, 0, 0);
}
