/**
 * Chunk mesher. Pure TypeScript with no three.js or DOM, so it runs in the chunk workers, on the
 * main thread (fallback) and in Node tests.
 *
 * Input: the block data of a chunk and of its eight neighbours. Output: typed arrays for an opaque
 * mesh, a blended mesh and a detail mesh (vegetation, see plants.ts). Per vertex it bakes ambient
 * occlusion, sky exposure and block light, the surface class the shader draws (see surface.ts) and,
 * for water, its depth and the distance to the shore. Functional blocks with a model (see props.ts)
 * are drawn as small voxel shapes in the opaque mesh and do not hide their neighbours' faces.
 *
 * The indices of the opaque and blended meshes are ordered: faces that receive any sky light come
 * first, faces that only show underground come last, so that distant chunks can draw the first
 * range alone.
 *
 * The mesher is not re-entrant: it works in module-level scratch buffers so that meshing a chunk
 * allocates nothing except the returned arrays.
 */
import { CHUNK_SIZE, WORLD_HEIGHT } from '../../../core/constants';
import { hash3 } from '../../../core/rng';
import { B, BLOCK_BY_ID, type BlockDef } from '../../../content/blocks';
import {
  AROUND_ABOVE, AROUND_BELOW, AROUND_LIQUID_BELOW, AROUND_NX, AROUND_NZ, AROUND_PX, AROUND_PZ, AROUND_SAME_ABOVE,
  AROUND_SAME_BELOW, AROUND_SAME_NX, AROUND_SAME_NZ, AROUND_SAME_PX, AROUND_SAME_PZ, emitPlant, emitSprig, plantPulses, plantShape,
} from './plants';
import { emitProp, isBulky, propShape } from './props';
import { FACE_BOTTOM, FACE_SIDE, FACE_TOP, SC, surfaceOf } from './surface';

/** Blocks of neighbour data used on each side: the reach of the brightest light plus one sample cell. */
export const LIGHT_PAD = 15;
/** Solid faces are drawn this much larger on every side, in blocks: too little to see, enough to close hairline cracks. */
export const SEAM_OVERLAP = 0.002;
/** How far a liquid surface sits below the top of its block. */
export const LIQUID_DROP = 0.125;
/** Light levels are stored per vertex as 0..LIGHT_SCALE (four times the 0..15 cell level). */
export const LIGHT_SCALE = 60;

/** Bits of the third light byte. The low two bits are the ambient occlusion level 0..3. */
export const PACK_LIQUID = 4;
export const PACK_PULSE = 8;
export const PACK_ALPHA_SHIFT = 4;

/** Water top quads never cross this grid (in blocks), so the shader can move them with waves without opening cracks. */
export const WAVE_GRID = 4;
/** Deepest water column that is told apart, in blocks; `surface[1]` of a water vertex is the depth times DEPTH_SCALE. */
export const WATER_MAX_DEPTH = 8;
export const DEPTH_SCALE = 28;
/** Furthest shore that is told apart, in blocks; `surface[2]` of a water vertex is the distance times SHORE_SCALE. */
export const SHORE_REACH = 4;
export const SHORE_SCALE = 56;

export interface MeshPart {
  vertexCount: number;
  indexCount: number;
  /** xyz per vertex, chunk-local blocks. */
  positions: Float32Array;
  /** xyz per vertex, signed normalized bytes. */
  normals: Int8Array;
  /** r, g, b (sRGB) and block variance per vertex, unsigned normalized bytes. */
  colors: Uint8Array;
  /** sky 0..60, block light 0..60, packed (ao | liquid | pulse | alpha), glow 0..255 per vertex. */
  light: Uint8Array;
  /**
   * Surface class (see surface.ts) and three class-dependent bytes per vertex: the secondary sRGB colour for
   * solid faces; depth, shore distance and a wave flag for water; the animation amount and a part number for
   * flames and floating cores. Null for the detail mesh.
   */
  surface: Uint8Array | null;
  indices: Uint16Array | Uint32Array;
  /** Indices [0, surfaceIndexCount) are faces that receive sky light; the rest only show underground. */
  surfaceIndexCount: number;
  /**
   * Indices [0, distantIndexCount) are what still shows from afar; the sky-lit rest is ground scatter, leaf sprigs
   * and water plants, drawn close to the camera only. Equal to surfaceIndexCount but for the detail mesh.
   */
  distantIndexCount: number;
  minY: number;
  maxY: number;
}

export interface ChunkMesh {
  opaque: MeshPart | null;
  blended: MeshPart | null;
  /**
   * Vegetation (see plants.ts). Per vertex, the colour's fourth byte is the height above the plant's
   * root in 1/HEIGHT_SCALE blocks and the alpha nibble of the packed light byte is the sway stiffness.
   */
  detail: MeshPart | null;
  /** Cube and liquid faces emitted, before triangulation (plants and fixtures are not counted). */
  quads: number;
}

/** The typed array buffers of a mesh, for transferring it between threads. */
export function meshTransferables(mesh: ChunkMesh): ArrayBuffer[] {
  const out: ArrayBuffer[] = [];
  for (const part of [mesh.opaque, mesh.blended, mesh.detail]) {
    if (!part) continue;
    out.push(
      part.positions.buffer as ArrayBuffer, part.normals.buffer as ArrayBuffer, part.colors.buffer as ArrayBuffer,
      part.light.buffer as ArrayBuffer, part.indices.buffer as ArrayBuffer,
    );
    if (part.surface) out.push(part.surface.buffer as ArrayBuffer);
  }
  return out;
}

/** Number of layers up to and including the highest one that holds a non-air block. */
export function topLayer(blocks: Uint8Array): number {
  const n = blocks.length;
  let i: number;
  if ((blocks.byteOffset & 3) === 0 && (n & 3) === 0) {
    const words = new Uint32Array(blocks.buffer, blocks.byteOffset, n >> 2);
    let w = words.length - 1;
    while (w >= 0 && words[w] === 0) w--;
    if (w < 0) return 0;
    i = (w << 2) + 3;
  } else {
    i = n - 1;
  }
  while (i >= 0 && blocks[i] === 0) i--;
  return i < 0 ? 0 : Math.floor(i / LAYER) + 1;
}

/** Local copy: hot loops should not read an imported binding. */
const CS = CHUNK_SIZE;
const LAYER = CS * CS;
const OFF = LIGHT_PAD + 1;
/** Padded footprint: the chunk, LIGHT_PAD neighbour blocks and a sentinel ring that stops light floods. */
const PW = CS + OFF * 2;
if (PW !== 64) throw new Error('the chunk mesher assumes 32-block chunks');
const SZ = PW;
const SY = PW * PW;
/** Layer 0 is y = -1 (bedrock); there is room for an air layer and a sentinel above the world top. */
const PLAYERS = WORLD_HEIGHT + 3;
const PN = SY * PLAYERS;

const SHAPE_NONE = 0;
const SHAPE_CUBE = 1;
const SHAPE_CROSS = 2;
const SHAPE_LIQUID = 3;
/** A cube-shaped block that is drawn as a model. */
const SHAPE_PROP = 4;

/** Light transmission: 0 blocks light, otherwise the cost of entering the cell. */
const TRANS_CLEAR = 1;
const TRANS_LIQUID = 2;
const TRANS_LEAVES = 3;
/** Sunlight sinking through deep water never drops below this level. */
const WATER_FLOOR = 5;
/** Emissive level at which a block renders fully self-lit. */
const FULL_GLOW = 7;

const T_SHAPE = new Uint8Array(256);
const T_OPAQUE = new Uint8Array(256);
/** Occludes the corners of faces next to it: opaque cubes, and models that fill most of their cell. */
const T_AO = new Uint8Array(256);
/** Blocks that grow in water: their cells count as water when there is water beside or above them. */
const T_AQUATIC = new Uint8Array(256);
/** Leaf cubes, whose open faces grow sprigs: 1 for broad leaves, 2 for needles. */
const T_LEAVES = new Uint8Array(256);
/** Panes that glow at night when there is a room behind them. */
const T_WINDOW = new Uint8Array(256);
const T_LIQUID = new Uint8Array(256);
const T_TRANS = new Uint8Array(256);
const T_EMIT = new Uint8Array(256);
/** bit 0: emits light, bit 1: drawn as a small shape (plants.ts or props.ts). */
const T_INFO = new Uint8Array(256);
const T_BLEND = new Uint8Array(256);
const T_VARIANCE = new Uint8Array(256);
const T_GLOW = new Uint8Array(256);
const T_PACK = new Uint8Array(256);
/** Shape code of plants.ts for cross-shaped blocks. */
const T_PLANT = new Uint8Array(256);
/** Model code of props.ts, or 0. */
const T_PROP = new Uint8Array(256);
/** Surface class of the side, top and bottom faces. */
const T_CLASS = new Uint8Array(256 * 3);
const C_SIDE = new Uint8Array(256 * 3);
const C_TOP = new Uint8Array(256 * 3);
const C_BOTTOM = new Uint8Array(256 * 3);
/** Secondary colours. */
const S_SIDE = new Uint8Array(256 * 3);
const S_TOP = new Uint8Array(256 * 3);
const S_BOTTOM = new Uint8Array(256 * 3);

function setColor(table: Uint8Array, id: number, hex: number): void {
  table[id * 3] = (hex >> 16) & 255;
  table[id * 3 + 1] = (hex >> 8) & 255;
  table[id * 3 + 2] = hex & 255;
}

/** Derive the mesher's lookup tables from the block table. Call again after registering blocks at runtime. */
export function rebuildMeshTables(): void {
  for (let id = 0; id < 256; id++) {
    const d = BLOCK_BY_ID[id] as BlockDef;
    const prop = propShape(d);
    const shape = d.shape === 'cube' ? (prop ? SHAPE_PROP : SHAPE_CUBE) : d.shape === 'cross' ? SHAPE_CROSS : d.shape === 'liquid' ? SHAPE_LIQUID : SHAPE_NONE;
    const opaque = shape === SHAPE_CUBE && d.opaque;
    const leaves = d.tags.includes('leaves');
    T_SHAPE[id] = shape;
    T_OPAQUE[id] = opaque ? 1 : 0;
    T_AO[id] = opaque || (prop && isBulky(prop)) ? 1 : 0;
    T_AQUATIC[id] = shape === SHAPE_CROSS && (id === B.SEAWEED || id === B.CORAL_FAN) ? 1 : 0;
    T_WINDOW[id] = shape === SHAPE_CUBE && d.translucent && d.emissive === 0 ? 1 : 0;
    T_LIQUID[id] = shape === SHAPE_LIQUID ? 1 : 0;
    T_TRANS[id] = opaque ? (leaves ? TRANS_LEAVES : 0) : shape === SHAPE_LIQUID || T_AQUATIC[id] ? TRANS_LIQUID : TRANS_CLEAR;
    const emit = shape === SHAPE_NONE ? 0 : Math.max(0, Math.min(15, d.emissive | 0));
    T_EMIT[id] = emit;
    T_INFO[id] = (emit > 0 ? 1 : 0) | (shape === SHAPE_CROSS || shape === SHAPE_PROP ? 2 : 0);
    T_BLEND[id] = d.translucent ? 1 : 0;
    T_VARIANCE[id] = Math.round(Math.max(0, Math.min(1, d.variance)) * 255);
    T_GLOW[id] = Math.round(Math.min(1, emit / FULL_GLOW) * 255);
    const alpha = !d.translucent ? 15 : shape === SHAPE_LIQUID ? 11 : 6;
    const plant = prop ? 0 : plantShape(d);
    const pulse = (shape === SHAPE_LIQUID && emit > 0) || plantPulses(plant);
    T_PACK[id] = (alpha << PACK_ALPHA_SHIFT) | (shape === SHAPE_LIQUID ? PACK_LIQUID : 0) | (pulse ? PACK_PULSE : 0);
    T_PLANT[id] = plant;
    T_PROP[id] = prop;
    const surface = surfaceOf(d);
    T_CLASS[id * 3 + FACE_SIDE] = surface.cls[FACE_SIDE];
    T_CLASS[id * 3 + FACE_TOP] = surface.cls[FACE_TOP];
    T_CLASS[id * 3 + FACE_BOTTOM] = surface.cls[FACE_BOTTOM];
    T_LEAVES[id] = shape !== SHAPE_CUBE || !leaves ? 0 : surface.cls[FACE_BOTTOM] === SC.LEAVES_NEEDLE ? 2 : 1;
    setColor(C_SIDE, id, surface.color[FACE_SIDE]);
    setColor(C_TOP, id, surface.color[FACE_TOP]);
    setColor(C_BOTTOM, id, surface.color[FACE_BOTTOM]);
    setColor(S_SIDE, id, surface.sec[FACE_SIDE]);
    setColor(S_TOP, id, surface.sec[FACE_TOP]);
    setColor(S_BOTTOM, id, surface.sec[FACE_BOTTOM]);
  }
}
rebuildMeshTables();

/**
 * How far, in blocks, replacing one block id with another can change a chunk mesh. Faces and
 * ambient occlusion reach the adjacent block; a change in emitted or transmitted light reaches further.
 */
export function editReach(oldId: number, newId: number): number {
  if (T_TRANS[oldId & 255] !== T_TRANS[newId & 255]) return LIGHT_PAD;
  const before = T_EMIT[oldId & 255] as number;
  const after = T_EMIT[newId & 255] as number;
  return before === after ? 1 : Math.max(1, before, after);
}

// Scratch volumes over the padded footprint.
const P = new Uint8Array(PN);
const T = new Uint8Array(PN);
const SKY = new Uint8Array(PN);
const BLK = new Uint8Array(PN);
P.fill(B.BEDROCK, 0, SY);

const colBottom = new Int16Array(SY);
const colFull = new Int16Array(SY);
const tops = new Int32Array(9);

// Light flood queues, one per light level.
const bucketData: Int32Array[] = [];
const bucketSize = new Int32Array(16);
for (let i = 0; i < 16; i++) bucketData.push(new Int32Array(1024));

function pushBucket(level: number, cell: number): void {
  let q = bucketData[level] as Int32Array;
  const n = bucketSize[level] as number;
  if (n === q.length) {
    const bigger = new Int32Array(n * 2);
    bigger.set(q);
    bucketData[level] = q = bigger;
  }
  q[n] = cell;
  bucketSize[level] = n + 1;
}

/** Spread light from the queued cells. Entering a cell costs its transmission value. */
function flood(light: Uint8Array): void {
  for (let level = 15; level >= 2; level--) {
    const q = bucketData[level] as Int32Array;
    const n = bucketSize[level] as number;
    for (let j = 0; j < n; j++) {
      const c = q[j] as number;
      if (light[c] !== level) continue;
      let m = c + 1;
      let t = T[m] as number;
      if (t !== 0 && level - t > (light[m] as number)) { light[m] = level - t; pushBucket(level - t, m); }
      m = c - 1;
      t = T[m] as number;
      if (t !== 0 && level - t > (light[m] as number)) { light[m] = level - t; pushBucket(level - t, m); }
      m = c + SZ;
      t = T[m] as number;
      if (t !== 0 && level - t > (light[m] as number)) { light[m] = level - t; pushBucket(level - t, m); }
      m = c - SZ;
      t = T[m] as number;
      if (t !== 0 && level - t > (light[m] as number)) { light[m] = level - t; pushBucket(level - t, m); }
      m = c + SY;
      t = T[m] as number;
      if (t !== 0 && level - t > (light[m] as number)) { light[m] = level - t; pushBucket(level - t, m); }
      m = c - SY;
      t = T[m] as number;
      if (t !== 0 && level - t > (light[m] as number)) { light[m] = level - t; pushBucket(level - t, m); }
    }
  }
  bucketSize.fill(0);
}

let crossCells = new Int32Array(1024);
let crossCount = 0;
/** Small shapes of the neighbour chunks; their cells may hold water too. */
let outerCells = new Int32Array(1024);
let outerCount = 0;

function grown(list: Int32Array<ArrayBuffer>): Int32Array<ArrayBuffer> {
  const bigger = new Int32Array(list.length * 2);
  bigger.set(list);
  return bigger;
}

/** Copy the 3x3 chunk neighbourhood into the padded volume and queue block light sources. */
function loadVolume(chunks: ArrayLike<Uint8Array | null | undefined>, yTop: number): void {
  crossCount = 0;
  outerCount = 0;
  for (let n = 0; n < 9; n++) {
    const dx = (n % 3) - 1;
    const dz = Math.floor(n / 3) - 1;
    const src = chunks[n];
    const layers = tops[n] as number;
    const x0 = dx < 0 ? CS - LIGHT_PAD : 0;
    const x1 = dx > 0 ? LIGHT_PAD : CS;
    const z0 = dz < 0 ? CS - LIGHT_PAD : 0;
    const z1 = dz > 0 ? LIGHT_PAD : CS;
    const dstX = dx * CS + OFF;
    const dstZ = dz * CS + OFF;
    const centre = n === 4;
    for (let y = 0; y < yTop; y++) {
      const dl = (y + 1) * SY + dstX;
      if (!src || y >= layers) {
        for (let lz = z0; lz < z1; lz++) {
          const d = dl + (lz + dstZ) * SZ;
          P.fill(0, d + x0, d + x1);
          T.fill(TRANS_CLEAR, d + x0, d + x1);
        }
        continue;
      }
      const sl = y * LAYER;
      for (let lz = z0; lz < z1; lz++) {
        const s = sl + lz * CS;
        const d = dl + (lz + dstZ) * SZ;
        for (let lx = x0; lx < x1; lx++) {
          const id = src[s + lx] as number;
          P[d + lx] = id;
          T[d + lx] = T_TRANS[id] as number;
          const info = T_INFO[id] as number;
          if (info === 0) continue;
          if (info & 1) {
            BLK[d + lx] = T_EMIT[id] as number;
            pushBucket(T_EMIT[id] as number, d + lx);
          }
          if (info & 2) {
            if (centre) {
              if (crossCount === crossCells.length) crossCells = grown(crossCells);
              crossCells[crossCount++] = d + lx;
            } else {
              if (outerCount === outerCells.length) outerCells = grown(outerCells);
              outerCells[outerCount++] = d + lx;
            }
          }
        }
      }
    }
  }
  // One clear layer above the data, then a ceiling that light floods cannot pass.
  const air = (yTop + 1) * SY;
  P.fill(0, air, air + SY);
  T.fill(0, air + SY, air + SY * 2);
  for (let z = 1; z < PW - 1; z++) T.fill(TRANS_CLEAR, air + z * SZ + 1, air + z * SZ + PW - 1);
}

/**
 * Sky exposure: full light falls straight down each column until something blocks or dims it,
 * then spreads sideways with a falloff of one level per block. Caves and interiors end up dark,
 * with a soft gradient around every opening.
 */
function computeSky(yTop: number): void {
  const airLayer = yTop + 1;
  for (let z = 1; z < PW - 1; z++) {
    for (let x = 1; x < PW - 1; x++) {
      const col = x + z * SZ;
      let i = airLayer * SY + col;
      SKY[i] = 15;
      let level = 15;
      let layer = yTop;
      let full = airLayer;
      let dimmed = false;
      for (i -= SY; layer >= 1; i -= SY, layer--) {
        const t = T[i] as number;
        if (t === 0) break;
        if (t !== TRANS_CLEAR) {
          if (!dimmed) {
            dimmed = true;
            full = layer + 1;
          }
          if (t === TRANS_LIQUID) {
            if (level > WATER_FLOOR) level--;
          } else {
            level = level > 2 ? level - 2 : 0;
          }
        }
        SKY[i] = level;
      }
      colBottom[col] = layer + 1;
      colFull[col] = dimmed ? full : layer + 1;
    }
  }
  // Only lit cells beside a column that is not fully lit at that height can spread anything.
  for (let z = 1; z < PW - 1; z++) {
    for (let x = 1; x < PW - 1; x++) {
      const col = x + z * SZ;
      let hi = colFull[col - 1] as number;
      if ((colFull[col + 1] as number) > hi) hi = colFull[col + 1] as number;
      if ((colFull[col - SZ] as number) > hi) hi = colFull[col - SZ] as number;
      if ((colFull[col + SZ] as number) > hi) hi = colFull[col + SZ] as number;
      for (let layer = colBottom[col] as number; layer < hi; layer++) {
        const i = col + layer * SY;
        const v = SKY[i] as number;
        if (v > 1) pushBucket(v, i);
      }
    }
  }
  flood(SKY);
}

/** Growable vertex and index buffers of one mesh part. */
export class Builder {
  pos = new Float32Array(3 * 4096);
  nrm = new Int8Array(3 * 4096);
  col = new Uint8Array(4 * 4096);
  lit = new Uint8Array(4 * 4096);
  srf = new Uint8Array(4 * 4096);
  /** Surface bytes written by `vertex` (see MeshPart.surface). */
  sClass = 0;
  sA = 0;
  sB = 0;
  sC = 0;
  /** The faces that follow are small things that only show from close by (see MeshPart.distantIndexCount). */
  fine = false;
  /** Indices of sky-lit faces, of the fine ones among them, and of faces that only show underground. */
  idx = new Uint32Array(6 * 2048);
  near = new Uint32Array(6 * 256);
  cave = new Uint32Array(6 * 2048);
  nv = 0;
  ni = 0;
  nf = 0;
  nc = 0;
  minY = Infinity;
  maxY = -Infinity;

  reset(): void {
    this.nv = 0;
    this.ni = 0;
    this.nf = 0;
    this.nc = 0;
    this.fine = false;
    this.minY = Infinity;
    this.maxY = -Infinity;
    this.surface(0, 0, 0, 0);
  }

  /** Set the surface bytes of the vertices that follow. */
  surface(cls: number, a: number, b: number, c: number): void {
    this.sClass = cls;
    this.sA = a;
    this.sB = b;
    this.sC = c;
  }

  /** Make room for `verts` more vertices and `indices` more indices (in either index list). */
  reserve(verts: number, indices: number): void {
    if ((this.nv + verts) * 3 > this.pos.length) {
      const cap = Math.max(this.nv + verts, (this.pos.length / 3) * 2);
      const pos = new Float32Array(cap * 3);
      pos.set(this.pos.subarray(0, this.nv * 3));
      this.pos = pos;
      const nrm = new Int8Array(cap * 3);
      nrm.set(this.nrm.subarray(0, this.nv * 3));
      this.nrm = nrm;
      const col = new Uint8Array(cap * 4);
      col.set(this.col.subarray(0, this.nv * 4));
      this.col = col;
      const lit = new Uint8Array(cap * 4);
      lit.set(this.lit.subarray(0, this.nv * 4));
      this.lit = lit;
      const srf = new Uint8Array(cap * 4);
      srf.set(this.srf.subarray(0, this.nv * 4));
      this.srf = srf;
    }
    if (this.ni + indices > this.idx.length) {
      const idx = new Uint32Array(Math.max(this.ni + indices, this.idx.length * 2));
      idx.set(this.idx.subarray(0, this.ni));
      this.idx = idx;
    }
    if (this.nf + indices > this.near.length) {
      const near = new Uint32Array(Math.max(this.nf + indices, this.near.length * 2));
      near.set(this.near.subarray(0, this.nf));
      this.near = near;
    }
    if (this.nc + indices > this.cave.length) {
      const cave = new Uint32Array(Math.max(this.nc + indices, this.cave.length * 2));
      cave.set(this.cave.subarray(0, this.nc));
      this.cave = cave;
    }
  }

  /** Two triangles over the four vertices starting at `base`. */
  quad(base: number, underground: boolean): void {
    this.tri(base, underground);
    this.triangle(base, base + 2, base + 3, underground);
  }

  /** One triangle over the three vertices starting at `base`. */
  tri(base: number, underground: boolean): void {
    this.triangle(base, base + 1, base + 2, underground);
  }

  private triangle(a: number, b: number, c: number, underground: boolean): void {
    const list = underground ? this.cave : this.fine ? this.near : this.idx;
    const i = underground ? this.nc : this.fine ? this.nf : this.ni;
    list[i] = a;
    list[i + 1] = b;
    list[i + 2] = c;
    if (underground) this.nc = i + 3;
    else if (this.fine) this.nf = i + 3;
    else this.ni = i + 3;
  }

  vertex(
    x: number, y: number, z: number, nx: number, ny: number, nz: number,
    r: number, g: number, b: number, variance: number, sky: number, blk: number, packed: number, glow: number,
  ): void {
    const v = this.nv++;
    const p = v * 3;
    const q = v * 4;
    this.pos[p] = x;
    this.pos[p + 1] = y;
    this.pos[p + 2] = z;
    this.nrm[p] = nx;
    this.nrm[p + 1] = ny;
    this.nrm[p + 2] = nz;
    this.col[q] = r;
    this.col[q + 1] = g;
    this.col[q + 2] = b;
    this.col[q + 3] = variance;
    this.lit[q] = sky;
    this.lit[q + 1] = blk;
    this.lit[q + 2] = packed;
    this.lit[q + 3] = glow;
    this.srf[q] = this.sClass;
    this.srf[q + 1] = this.sA;
    this.srf[q + 2] = this.sB;
    this.srf[q + 3] = this.sC;
    if (y < this.minY) this.minY = y;
    if (y > this.maxY) this.maxY = y;
  }

  finish(withSurface: boolean): MeshPart | null {
    if (this.nv === 0) return null;
    const nv = this.nv;
    const ni = this.ni;
    const lit = ni + this.nf;
    const total = lit + this.nc;
    const indices = nv <= 65535 ? new Uint16Array(total) : new Uint32Array(total);
    indices.set(this.idx.subarray(0, ni));
    indices.set(this.near.subarray(0, this.nf), ni);
    indices.set(this.cave.subarray(0, this.nc), lit);
    return {
      vertexCount: nv, indexCount: total, positions: this.pos.slice(0, nv * 3), normals: this.nrm.slice(0, nv * 3),
      colors: this.col.slice(0, nv * 4), light: this.lit.slice(0, nv * 4), surface: withSurface ? this.srf.slice(0, nv * 4) : null,
      indices, surfaceIndexCount: lit, distantIndexCount: ni,
      minY: this.minY, maxY: this.maxY,
    };
  }
}

const opaqueOut = new Builder();
const blendedOut = new Builder();
const detailOut = new Builder();
let quadCount = 0;

// Greedy meshing masks for one slice: block and occlusion key, sky light key, block light key.
const maskA = new Int32Array(CS * WORLD_HEIGHT);
const maskS = new Int32Array(CS * WORLD_HEIGHT);
const maskB = new Int32Array(CS * WORLD_HEIGHT);
// For up-facing faces only: water depth and shore distance of the four corners (zero for other blocks).
const maskD = new Int32Array(CS * CS);
const maskF = new Int32Array(CS * CS);
const KEY_SURFACE = 1 << 16;
/** The four corner values do not change along the mask's first / second axis, so merging that way is lossless. */
const KEY_UNIFORM_A = 1 << 17;
const KEY_UNIFORM_B = 1 << 18;
const KEY_VALID = 1 << 19;
/** The outside of a window pane with a room behind it. */
const KEY_WINDOW = 1 << 20;
/** Sky light at or below which a cell counts as indoors. */
const ROOM_SKY = 13;

const DIR_PX = 0;
const DIR_PY = 2;
const DIR_NY = 3;
const DIR_NZ = 5;
/** Signed-byte normals per face direction: +X, -X, +Y, -Y, +Z, -Z. */
const NORMALS = new Int8Array([127, 0, 0, -127, 0, 0, 0, 127, 0, 0, -127, 0, 0, 0, 127, 0, 0, -127]);

const SPRIG_SEED = 0x71c3e5;
let chunkX = 0;
let chunkZ = 0;

/** Some of the open faces of a leaf cube grow a sprig into the free cell `f` in front of them. */
function growSprig(id: number, dir: number, s: number, a: number, b: number, y0: number, f: number): void {
  if (T_SHAPE[P[f] as number] !== SHAPE_NONE) return;
  const axis = dir >> 1;
  const x = axis === 0 ? s : a;
  const y = y0 + (axis === 1 ? s : b);
  const z = axis === 0 ? a : axis === 1 ? b : s;
  const hash = hash3(SPRIG_SEED + dir, chunkX + x, y, chunkZ + z);
  const needles = T_LEAVES[id] === 2;
  // Conifers have many small tiers with far more open faces, so they grow fewer sprigs per face.
  if ((hash & 7) > (dir === DIR_PY ? 4 : 3) - (needles ? 2 : 0)) return;
  emitSprig(detailOut, dir, x, y, z, hash, S_SIDE, C_SIDE, id * 3, needles, (SKY[f] as number) * 4, (BLK[f] as number) * 4);
}

const qx = new Float32Array(4);
const qy = new Float32Array(4);
const qz = new Float32Array(4);

/** Average light of the open cells around a vertex, scaled to 0..LIGHT_SCALE. */
function vertexLight(front: number, sideA: number, sideB: number, corner: number, oa: number, ob: number, oc: number): number {
  let sum = front;
  let n = 1;
  if (oa === 0) {
    sum += sideA;
    n++;
  }
  if (ob === 0) {
    sum += sideB;
    n++;
  }
  if (oc === 0 && (oa & ob) === 0) {
    sum += corner;
    n++;
  }
  return n === 4 ? sum : n === 2 ? sum * 2 : n === 1 ? sum * 4 : Math.round((sum * 4) / 3);
}

/** Depth and shore bytes of liquid faces other than the surface: mid-depth water, far from any shore. */
const SIDE_DEPTH = 3 * DEPTH_SCALE;
const SIDE_SHORE = SHORE_REACH * SHORE_SCALE;

/**
 * Write the quad whose corners are in qx/qy/qz (mask order: a-b-, a+b-, a+b+, a-b+). `kd` and `kf` are the
 * corner sums of water depth and shore distance of an up-facing liquid face.
 */
function emitQuad(id: number, dir: number, ka: number, ks: number, kb: number, kd: number, kf: number): void {
  const out = T_BLEND[id] ? blendedOut : opaqueOut;
  out.reserve(4, 6);
  const kind = dir === DIR_PY ? FACE_TOP : dir === DIR_NY ? FACE_BOTTOM : FACE_SIDE;
  const colors = kind === FACE_TOP ? C_TOP : kind === FACE_BOTTOM ? C_BOTTOM : C_SIDE;
  const seconds = kind === FACE_TOP ? S_TOP : kind === FACE_BOTTOM ? S_BOTTOM : S_SIDE;
  const r = colors[id * 3] as number;
  const g = colors[id * 3 + 1] as number;
  const b = colors[id * 3 + 2] as number;
  const cls = T_CLASS[id * 3 + kind] as number;
  const liquid = T_LIQUID[id] as number;
  const s0 = seconds[id * 3] as number;
  const s1 = seconds[id * 3 + 1] as number;
  const s2 = seconds[id * 3 + 2] as number;
  const srf = out.srf;
  const variance = T_VARIANCE[id] as number;
  const glow = ka & KEY_WINDOW ? 255 : (T_GLOW[id] as number);
  const pack = T_PACK[id] as number;
  const nx = NORMALS[dir * 3] as number;
  const ny = NORMALS[dir * 3 + 1] as number;
  const nz = NORMALS[dir * 3 + 2] as number;
  const base = out.nv;
  const pos = out.pos;
  const nrm = out.nrm;
  const col = out.col;
  const lit = out.lit;
  let m02 = 0;
  let m13 = 0;
  let minY = out.minY;
  let maxY = out.maxY;
  for (let c = 0; c < 4; c++) {
    const ao = (ka >> (8 + c * 2)) & 3;
    const sky = (ks >> (c * 6)) & 63;
    const blk = (kb >> (c * 6)) & 63;
    const p = (base + c) * 3;
    const q = (base + c) * 4;
    const y = qy[c] as number;
    pos[p] = qx[c] as number;
    pos[p + 1] = y;
    pos[p + 2] = qz[c] as number;
    nrm[p] = nx;
    nrm[p + 1] = ny;
    nrm[p + 2] = nz;
    col[q] = r;
    col[q + 1] = g;
    col[q + 2] = b;
    col[q + 3] = variance;
    lit[q] = sky;
    lit[q + 1] = blk;
    lit[q + 2] = pack | ao;
    lit[q + 3] = glow;
    srf[q] = cls;
    if (!liquid) {
      srf[q + 1] = s0;
      srf[q + 2] = s1;
      srf[q + 3] = s2;
    } else if (kind === FACE_TOP) {
      srf[q + 1] = ((kd >> (c * 6)) & 63) * 7;
      srf[q + 2] = ((kf >> (c * 6)) & 63) * 7;
      srf[q + 3] = 255;
    } else {
      srf[q + 1] = SIDE_DEPTH;
      srf[q + 2] = SIDE_SHORE;
      // The upper edge of a side face under the open surface rides the waves with it.
      srf[q + 3] = ka & KEY_SURFACE && c >= 2 ? 255 : 0;
    }
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    const brightness = ao * 20 + sky + blk;
    if (c & 1) m13 += brightness;
    else m02 += brightness;
  }
  out.nv = base + 4;
  out.minY = minY;
  out.maxY = maxY;
  // Split along the brighter diagonal so a single dark corner shades the same way whichever corner it is.
  const reversed = dir === DIR_PX || dir === DIR_PY || dir === DIR_NZ;
  // No sky light on any corner: the face can only be seen from underground.
  const underground = ks === 0;
  const idx = underground ? out.cave : out.idx;
  let i = underground ? out.nc : out.ni;
  if (m02 >= m13) {
    idx[i++] = base;
    idx[i++] = base + (reversed ? 2 : 1);
    idx[i++] = base + (reversed ? 1 : 2);
    idx[i++] = base;
    idx[i++] = base + (reversed ? 3 : 2);
    idx[i++] = base + (reversed ? 2 : 3);
  } else {
    idx[i++] = base + 1;
    idx[i++] = base + (reversed ? 3 : 2);
    idx[i++] = base + (reversed ? 2 : 3);
    idx[i++] = base + 1;
    idx[i++] = base + (reversed ? 0 : 3);
    idx[i++] = base + (reversed ? 3 : 0);
  }
  if (underground) out.nc = i;
  else out.ni = i;
  quadCount++;
}

const W_DEPTH = new Uint8Array(SY);
const W_SHORE = new Uint8Array(SY);
/** Cells around the chunk that the water maps cover: the shore reach plus the cells a border vertex averages. */
const WATER_MARGIN = SHORE_REACH + 2;
const SHORE_FAR = SHORE_REACH * 2;

/**
 * Water maps of one padded layer: per column the depth of the liquid from that layer down, and the
 * distance in half blocks from the nearest solid block at that level (a chamfer distance, so foam
 * follows the shore in rounded bands).
 */
function waterMaps(layer: number): void {
  const base = layer * SY;
  const lo = OFF - WATER_MARGIN;
  const hi = OFF + CS + WATER_MARGIN;
  for (let z = lo; z < hi; z++) {
    for (let x = lo; x < hi; x++) {
      const i = x + z * SZ;
      const id = P[base + i] as number;
      W_SHORE[i] = T_SHAPE[id] === SHAPE_CUBE ? 0 : SHORE_FAR;
      let depth = 0;
      if (T_LIQUID[id]) {
        depth = 1;
        for (let c = base + i - SY; depth < WATER_MAX_DEPTH && T_LIQUID[P[c] as number]; c -= SY) depth++;
      }
      W_DEPTH[i] = depth;
    }
  }
  for (let z = lo + 1; z < hi - 1; z++) {
    for (let x = lo + 1; x < hi - 1; x++) {
      const i = x + z * SZ;
      let v = W_SHORE[i] as number;
      if (v === 0) continue;
      let n = (W_SHORE[i - 1] as number) + 2;
      if (n < v) v = n;
      n = (W_SHORE[i - SZ] as number) + 2;
      if (n < v) v = n;
      n = (W_SHORE[i - SZ - 1] as number) + 3;
      if (n < v) v = n;
      n = (W_SHORE[i - SZ + 1] as number) + 3;
      if (n < v) v = n;
      W_SHORE[i] = v;
    }
  }
  for (let z = hi - 2; z > lo; z--) {
    for (let x = hi - 2; x > lo; x--) {
      const i = x + z * SZ;
      let v = W_SHORE[i] as number;
      if (v === 0) continue;
      let n = (W_SHORE[i + 1] as number) + 2;
      if (n < v) v = n;
      n = (W_SHORE[i + SZ] as number) + 2;
      if (n < v) v = n;
      n = (W_SHORE[i + SZ + 1] as number) + 3;
      if (n < v) v = n;
      n = (W_SHORE[i + SZ - 1] as number) + 3;
      if (n < v) v = n;
      W_SHORE[i] = v;
    }
  }
}

/** The sum of a water map over the four columns around each corner of a cell, packed like the light keys. */
function cornerSums(map: Uint8Array, i: number): number {
  const c = map[i] as number;
  const x0 = map[i - 1] as number;
  const x1 = map[i + 1] as number;
  const z0 = map[i - SZ] as number;
  const z1 = map[i + SZ] as number;
  return (c + x0 + z0 + (map[i - SZ - 1] as number)) | ((c + x1 + z0 + (map[i - SZ + 1] as number)) << 6) |
    ((c + x1 + z1 + (map[i + SZ + 1] as number)) << 12) | ((c + x0 + z1 + (map[i + SZ - 1] as number)) << 18);
}

/** True when the four packed corner values do not change along the mask's first / second axis. */
const uniformA = (k: number): boolean => (k & 63) === ((k >> 6) & 63) && ((k >> 18) & 63) === ((k >> 12) & 63);
const uniformB = (k: number): boolean => (k & 63) === ((k >> 18) & 63) && ((k >> 6) & 63) === ((k >> 12) & 63);

/**
 * Mesh all cube and liquid faces that point in one direction: build a mask of visible faces per
 * slice, then merge equal neighbours into rectangles. `y0..y1` is the layer range that can hold faces.
 */
function sweep(dir: number, y0: number, y1: number): void {
  const axis = dir >> 1;
  const positive = (dir & 1) === 0;
  const nY = y1 - y0;
  // Strides of the slice axis and the two mask axes: X faces use (z, y), Y faces (x, z), Z faces (x, y).
  const SS = axis === 0 ? 1 : axis === 1 ? SY : SZ;
  const SA = axis === 0 ? SZ : 1;
  const SB = axis === 1 ? SZ : SY;
  const nS = axis === 1 ? nY : CS;
  const nB = axis === 1 ? CS : nY;
  const N = positive ? SS : -SS;
  const base = OFF + OFF * SZ + (y0 + 1) * SY;
  const up = dir === DIR_PY;

  for (let s = 0; s < nS; s++) {
    let faces = 0;
    let mapped = false;
    for (let b = 0; b < nB; b++) {
      const row = base + s * SS + b * SB;
      const mrow = b * CS;
      for (let a = 0; a < CS; a++) {
        const k = mrow + a;
        const c = row + a * SA;
        const id = P[c] as number;
        if (id === 0) {
          maskA[k] = 0;
          continue;
        }
        const shape = T_SHAPE[id] as number;
        const nb = P[c + N] as number;
        let surface = 0;
        if (shape === SHAPE_CUBE) {
          if (T_OPAQUE[nb] || (nb === id && !T_OPAQUE[id])) {
            maskA[k] = 0;
            continue;
          }
        } else if (shape === SHAPE_LIQUID) {
          let visible: boolean;
          if (axis === 1) {
            if (T_LIQUID[nb]) {
              visible = false;
            } else if (!positive) {
              visible = (T_SHAPE[nb] as number) !== SHAPE_CUBE;
            } else if (!T_OPAQUE[nb]) {
              visible = true;
            } else {
              // Under a ceiling the surface only shows next to open water, through the gap its lowered surface leaves.
              visible = isOpenLiquid(c + 1) || isOpenLiquid(c - 1) || isOpenLiquid(c + SZ) || isOpenLiquid(c - SZ);
            }
          } else {
            const ns = T_SHAPE[nb] as number;
            visible = ns === SHAPE_NONE || ns === SHAPE_CROSS || ns === SHAPE_PROP;
            if (visible && !T_LIQUID[P[c + SY] as number]) surface = KEY_SURFACE;
          }
          if (!visible) {
            maskA[k] = 0;
            continue;
          }
        } else {
          maskA[k] = 0;
          continue;
        }

        // Occlusion and light come from the 3x3 cells in the layer in front of the face.
        const f = c + N;
        if (T_LEAVES[id] && dir !== DIR_NY) growSprig(id, dir, s, a, b, y0, f);
        // A model standing right on the face shades all of it.
        const under = T_AO[nb] as number;
        const oa0 = T_AO[P[f - SA] as number] as number;
        const oa1 = T_AO[P[f + SA] as number] as number;
        const ob0 = T_AO[P[f - SB] as number] as number;
        const ob1 = T_AO[P[f + SB] as number] as number;
        const o00 = T_AO[P[f - SA - SB] as number] as number;
        const o10 = T_AO[P[f + SA - SB] as number] as number;
        const o11 = T_AO[P[f + SA + SB] as number] as number;
        const o01 = T_AO[P[f - SA + SB] as number] as number;
        const ao0 = oa0 & ob0 ? 0 : Math.max(0, 3 - oa0 - ob0 - o00 - under);
        const ao1 = oa1 & ob0 ? 0 : Math.max(0, 3 - oa1 - ob0 - o10 - under);
        const ao2 = oa1 & ob1 ? 0 : Math.max(0, 3 - oa1 - ob1 - o11 - under);
        const ao3 = oa0 & ob1 ? 0 : Math.max(0, 3 - oa0 - ob1 - o01 - under);

        const lf0 = SKY[f] as number;
        let lf = lf0;
        const s0 = vertexLight(lf, SKY[f - SA] as number, SKY[f - SB] as number, SKY[f - SA - SB] as number, oa0, ob0, o00);
        const s1 = vertexLight(lf, SKY[f + SA] as number, SKY[f - SB] as number, SKY[f + SA - SB] as number, oa1, ob0, o10);
        const s2 = vertexLight(lf, SKY[f + SA] as number, SKY[f + SB] as number, SKY[f + SA + SB] as number, oa1, ob1, o11);
        const s3 = vertexLight(lf, SKY[f - SA] as number, SKY[f + SB] as number, SKY[f - SA + SB] as number, oa0, ob1, o01);
        lf = BLK[f] as number;
        const b0 = vertexLight(lf, BLK[f - SA] as number, BLK[f - SB] as number, BLK[f - SA - SB] as number, oa0, ob0, o00);
        const b1 = vertexLight(lf, BLK[f + SA] as number, BLK[f - SB] as number, BLK[f + SA - SB] as number, oa1, ob0, o10);
        const b2 = vertexLight(lf, BLK[f + SA] as number, BLK[f + SB] as number, BLK[f + SA + SB] as number, oa1, ob1, o11);
        const b3 = vertexLight(lf, BLK[f - SA] as number, BLK[f + SB] as number, BLK[f - SA + SB] as number, oa0, ob1, o01);

        let key = id | (ao0 << 8) | (ao1 << 10) | (ao2 << 12) | (ao3 << 14) | surface | KEY_VALID;
        let ua = ao0 === ao1 && ao3 === ao2 && s0 === s1 && s3 === s2 && b0 === b1 && b3 === b2;
        let ub = ao0 === ao3 && ao1 === ao2 && s0 === s3 && s1 === s2 && b0 === b3 && b1 === b2;
        if (up) {
          let kd = 0;
          let kf = 0;
          if (shape === SHAPE_LIQUID) {
            const layer = (y0 + 1 + s) * SY;
            if (!mapped) {
              waterMaps(y0 + 1 + s);
              mapped = true;
            }
            kd = cornerSums(W_DEPTH, c - layer);
            kf = cornerSums(W_SHORE, c - layer);
            ua = ua && uniformA(kd) && uniformA(kf);
            ub = ub && uniformB(kd) && uniformB(kf);
          }
          maskD[k] = kd;
          maskF[k] = kf;
        }
        if (T_WINDOW[id] && (SKY[c - N] as number) <= ROOM_SKY && lf0 > ROOM_SKY) key |= KEY_WINDOW;
        if (ua) key |= KEY_UNIFORM_A;
        if (ub) key |= KEY_UNIFORM_B;
        maskA[k] = key;
        maskS[k] = s0 | (s1 << 6) | (s2 << 12) | (s3 << 18);
        maskB[k] = b0 | (b1 << 6) | (b2 << 12) | (b3 << 18);
        faces++;
      }
    }
    if (faces === 0) continue;

    const plane = s + (positive ? 1 : 0);
    for (let b = 0; b < nB && faces > 0; b++) {
      for (let a = 0; a < CS; a++) {
        const k = b * CS + a;
        const ka = maskA[k] as number;
        if (ka === 0) continue;
        const ks = maskS[k] as number;
        const kb = maskB[k] as number;
        const kd = up ? (maskD[k] as number) : 0;
        const kf = up ? (maskF[k] as number) : 0;
        const id = ka & 255;
        // The surface of water is cut along the wave grid.
        const waves = up && T_LIQUID[id] === 1 && T_BLEND[id] === 1;
        const aEnd = waves ? a + WAVE_GRID - (a & (WAVE_GRID - 1)) : CS;
        const bEnd = waves ? b + WAVE_GRID - (b & (WAVE_GRID - 1)) : nB;
        let w = 1;
        if (ka & KEY_UNIFORM_A) {
          while (a + w < aEnd && maskA[k + w] === ka && maskS[k + w] === ks && maskB[k + w] === kb && (!up || (maskD[k + w] === kd && maskF[k + w] === kf))) w++;
        }
        let h = 1;
        if (ka & KEY_UNIFORM_B) {
          grow: while (b + h < bEnd) {
            const r = k + h * CS;
            for (let i = 0; i < w; i++) {
              if (maskA[r + i] !== ka || maskS[r + i] !== ks || maskB[r + i] !== kb) break grow;
              if (up && (maskD[r + i] !== kd || maskF[r + i] !== kf)) break grow;
            }
            h++;
          }
        }
        for (let j = 0; j < h; j++) {
          const r = k + j * CS;
          for (let i = 0; i < w; i++) maskA[r + i] = 0;
        }
        faces -= w * h;

        // Merged quads meet others halfway along their edges, where rounding would let the background show through.
        const o = T_LIQUID[id] || T_BLEND[id] ? 0 : SEAM_OVERLAP;
        const a0 = a - o;
        const a1 = a + w + o;
        if (axis === 1) {
          const y = y0 + plane - (positive && T_LIQUID[id] ? LIQUID_DROP : 0);
          qx[0] = a0; qy[0] = y; qz[0] = b - o;
          qx[1] = a1; qy[1] = y; qz[1] = b - o;
          qx[2] = a1; qy[2] = y; qz[2] = b + h + o;
          qx[3] = a0; qy[3] = y; qz[3] = b + h + o;
        } else {
          const yb0 = y0 + b - o;
          const yb1 = y0 + b + h + o - (ka & KEY_SURFACE ? LIQUID_DROP : 0);
          if (axis === 0) {
            qx[0] = plane; qy[0] = yb0; qz[0] = a0;
            qx[1] = plane; qy[1] = yb0; qz[1] = a1;
            qx[2] = plane; qy[2] = yb1; qz[2] = a1;
            qx[3] = plane; qy[3] = yb1; qz[3] = a0;
          } else {
            qx[0] = a0; qy[0] = yb0; qz[0] = plane;
            qx[1] = a1; qy[1] = yb0; qz[1] = plane;
            qx[2] = a1; qy[2] = yb1; qz[2] = plane;
            qx[3] = a0; qy[3] = yb1; qz[3] = plane;
          }
        }
        emitQuad(id, dir, ka, ks, kb, kd, kf);
        a += w - 1;
      }
    }
  }
}

/** A liquid cell whose surface is exposed (nothing opaque and no liquid above it). */
function isOpenLiquid(cell: number): boolean {
  if (!T_LIQUID[P[cell] as number]) return false;
  const above = P[cell + SY] as number;
  return !T_LIQUID[above] && !T_OPAQUE[above];
}

const PLANT_SEED = 0x51ab37;
const COLUMN_SEED = 0x2c9d11;

const isCube = (cell: number): boolean => T_SHAPE[P[cell] as number] === SHAPE_CUBE;

/**
 * Turn the cells of submerged plants into water once the plants themselves are drawn, so that the water
 * around them has no holes and no inner walls.
 */
function floodCells(cells: Int32Array, count: number): void {
  // Lists run from the bottom layer up; going down lets a whole stack of plants see the water above it.
  for (let n = count - 1; n >= 0; n--) {
    const cell = cells[n] as number;
    const above = T_LIQUID[P[cell + SY] as number] as number;
    const id = P[cell] as number;
    if (T_SHAPE[id] !== SHAPE_CROSS) continue;
    if (
      above || (T_AQUATIC[id] && (T_LIQUID[P[cell - 1] as number] || T_LIQUID[P[cell + 1] as number] ||
        T_LIQUID[P[cell - SZ] as number] || T_LIQUID[P[cell + SZ] as number]))
    ) P[cell] = above ? (P[cell + SY] as number) : B.WATER;
  }
}

/** Small shapes: vegetation goes to the detail mesh (see plants.ts), fixtures and models to the opaque mesh (props.ts). */
function emitPlants(cx: number, cz: number): void {
  for (let n = 0; n < crossCount; n++) {
    const cell = crossCells[n] as number;
    const id = P[cell] as number;
    const x = (cell & (PW - 1)) - OFF;
    const z = ((cell >> 6) & (PW - 1)) - OFF;
    const y = Math.floor(cell / SY) - 1;
    const wx = cx * CS + x;
    const wz = cz * CS + z;
    let stack = 0;
    while (stack < 4 && P[cell - (stack + 1) * SY] === id) stack++;
    const around =
      (isCube(cell - 1) ? AROUND_NX : 0) | (isCube(cell + 1) ? AROUND_PX : 0) | (isCube(cell - SZ) ? AROUND_NZ : 0) |
      (isCube(cell + SZ) ? AROUND_PZ : 0) | (isCube(cell - SY) ? AROUND_BELOW : 0) | (isCube(cell + SY) ? AROUND_ABOVE : 0) |
      (P[cell + SY] === id ? AROUND_SAME_ABOVE : 0) | (stack > 0 ? AROUND_SAME_BELOW : 0) |
      (T_LIQUID[P[cell - SY] as number] ? AROUND_LIQUID_BELOW : 0) |
      (P[cell - 1] === id ? AROUND_SAME_NX : 0) | (P[cell + 1] === id ? AROUND_SAME_PX : 0) |
      (P[cell - SZ] === id ? AROUND_SAME_NZ : 0) | (P[cell + SZ] === id ? AROUND_SAME_PZ : 0);
    const prop = T_PROP[id] as number;
    if (prop) {
      emitProp(opaqueOut, prop, x, y, z, hash3(PLANT_SEED, wx, y, wz), hash3(COLUMN_SEED, wx, 0, wz), (SKY[cell] as number) * 4, (BLK[cell] as number) * 4, around);
      continue;
    }
    emitPlant(
      detailOut, opaqueOut, T_PLANT[id] as number, id, x, y, z, hash3(PLANT_SEED, wx, y, wz), hash3(COLUMN_SEED, wx, 0, wz),
      (SKY[cell] as number) * 4, (BLK[cell] as number) * 4, T_GLOW[id] as number, T_PACK[id] as number, stack, around,
    );
  }
}

/**
 * Build the mesh of chunk (cx, cz).
 *
 * `chunks` holds the block arrays of the 3x3 neighbourhood in row order, index (dx + 1) + (dz + 1) * 3,
 * so the chunk itself is at index 4. A missing neighbour counts as air. Arrays may be cut off above
 * their highest non-air layer (any whole number of layers); everything above is air.
 */
export function meshChunk(cx: number, cz: number, chunks: ArrayLike<Uint8Array | null | undefined>): ChunkMesh {
  const centre = chunks[4];
  if (!centre) throw new Error('meshChunk needs the centre chunk');
  let yTop = 0;
  for (let n = 0; n < 9; n++) {
    const c = chunks[n];
    const top = c ? Math.min(WORLD_HEIGHT, topLayer(c)) : 0;
    tops[n] = top;
    if (top > yTop) yTop = top;
  }
  const cTop = tops[4] as number;
  if (cTop === 0) return { opaque: null, blended: null, detail: null, quads: 0 };

  SKY.fill(0, SY, (yTop + 2) * SY);
  BLK.fill(0, SY, (yTop + 2) * SY);
  loadVolume(chunks, yTop);
  flood(BLK);
  computeSky(yTop);

  // Layers below the lowest one with a non-opaque block (in the chunk and its border ring) are buried.
  let yLo = 0;
  search: for (; yLo < cTop; yLo++) {
    const layer = (yLo + 1) * SY;
    for (let z = OFF - 1; z <= OFF + CS; z++) {
      const row = layer + z * SZ;
      for (let x = OFF - 1; x <= OFF + CS; x++) if (T[row + x] !== 0) break search;
    }
  }
  const y0 = yLo > 0 ? yLo - 1 : 0;

  opaqueOut.reset();
  blendedOut.reset();
  detailOut.reset();
  quadCount = 0;
  emitPlants(cx, cz);
  floodCells(outerCells, outerCount);
  floodCells(crossCells, crossCount);
  chunkX = cx * CS;
  chunkZ = cz * CS;
  if (y0 < cTop) for (let dir = 0; dir < 6; dir++) sweep(dir, y0, cTop);
  return { opaque: opaqueOut.finish(true), blended: blendedOut.finish(true), detail: detailOut.finish(false), quads: quadCount };
}
