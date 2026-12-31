import { CHUNK_SIZE, SEA_LEVEL } from '../../../core/constants';
import { type CellSource, KIND_LAND, KIND_LAVA, KIND_WATER } from './cells';
import type { Landmark } from './landmarks';
import { type CellBox, mixRgb } from './palette';

/**
 * Builds the geometry of one level of the distant landscape as a list of quads ("instances"), four
 * Int16 and eight Uint8 per quad:
 *   cells:  x, y, z in blocks (x and z relative to the level origin) and the height of a side face;
 *   tints:  sRGB colour and a code = face | glow or skirt | width;
 *   shades: how high the land rises towards the morning and the evening sun (see CellSource.horizon),
 *           ambient occlusion, and an unused byte that keeps the attribute aligned.
 * A top face is a square at height y with its minimum corner at (x, z). A side face stands on the
 * cell edge with its bottom at y. The quad is as wide as the level's cell unless the code carries a
 * width (boxes standing on a cell). The vertex shader expands each quad from this.
 */
export const FACE_TOP = 0;
export const FACE_EAST = 1;
export const FACE_WEST = 2;
export const FACE_SOUTH = 3;
export const FACE_NORTH = 4;
/** Like a top face, but the sea: shaded as open water. */
export const FACE_WATER = 5;
/** On a top face: self-lit (lava). */
export const CODE_GLOW = 8;
/** On a side face: a skirt, which is only drawn where it borders on a detailed chunk. */
export const CODE_SKIRT = 8;
export const CODE_WIDTH_SHIFT = 4;
export const INSTANCE_BYTES = 16;

/** A side face taller than this many cell sizes above its foot shows bare rock instead of an earthy slope. */
const ROCK_STEP = 0.9;
/** Side faces reach this far below the lower cell's top, so sinking a cell under the detailed terrain opens no gap. */
const FOOT_DEPTH = 2;
/** Chunk-border skirts: where a level can border on detailed chunks, every chunk line gets a face this tall. */
const SKIRT_HEIGHT = 4;
export const WATER_SKIRT_HEIGHT = 48;
const SKIRT_MAX_CELL = 8;
/**
 * A side face is only ever seen from the side it looks at, and the camera stays near the level's
 * origin: faces looking away from it are left out beyond this distance (plus two cells).
 */
const FACING_MARGIN = 48;
const BOX_FIELDS = 7;

export interface BuildRequest {
  /** Echoed in the result so stale results can be told apart. */
  id: number;
  level: number;
  cell: number;
  /** Half-extent and hole half-extent in cells (see LevelSpec). */
  half: number;
  hole: number;
  /** Level origin in blocks: a multiple of twice the cell size. */
  originX: number;
  originZ: number;
  /** Cells whose centre is further than this from the origin are left out. */
  range: number;
  /** Within this many blocks of the origin the detailed chunks soon take over: nothing small is built there. */
  plain: number;
  /** A coarser level surrounds this one: add the faces that close the step up to its cells along the outer edge. */
  outer: boolean;
}

export interface BuiltLevel {
  id: number;
  level: number;
  originX: number;
  originZ: number;
  /** Number of quads. */
  count: number;
  cells: Int16Array;
  tints: Uint8Array;
  shades: Uint8Array;
  /** Time spent building, and generator columns sampled for it (the rest came from the cache). */
  ms: number;
  samples: number;
}

const ABSENT = 255;

/**
 * Resumable level build: `start` a request, then call `step` until it returns the result. A worker
 * steps without a deadline; the main-thread fallback gives each frame a few milliseconds.
 */
export class LevelBuilder {
  private req: BuildRequest | null = null;
  private row = 0;
  private emitting = false;
  private elapsed = 0;
  private samples0 = 0;
  private n = 0;
  private count = 0;

  private kind = new Uint8Array(0);
  private y = new Int16Array(0);
  private ground = new Int16Array(0);
  private top = new Uint32Array(0);
  private side = new Uint32Array(0);
  private rock = new Uint32Array(0);
  private boxCount = new Uint8Array(0);
  private horizon = new Uint16Array(0);
  /** Boxes of all cells in row order, BOX_FIELDS numbers each. */
  private boxes = new Int32Array(BOX_FIELDS * 1024);
  private boxesKept = 0;
  private boxesEmitted = 0;
  private readonly landmarks: Landmark[] = [];

  private cells = new Int16Array(4 * 4096);
  private tints = new Uint8Array(4 * 4096);
  private shades = new Uint8Array(4 * 4096);
  /** Shade bytes of the quads being pushed. */
  private sunEast = 0;
  private sunWest = 0;

  constructor(private readonly source: CellSource) {}

  get busy(): boolean {
    return this.req !== null;
  }

  start(req: BuildRequest): void {
    const n = req.half * 2;
    if (this.kind.length < n * n) {
      this.kind = new Uint8Array(n * n);
      this.y = new Int16Array(n * n);
      this.ground = new Int16Array(n * n);
      this.top = new Uint32Array(n * n);
      this.side = new Uint32Array(n * n);
      this.rock = new Uint32Array(n * n);
      this.boxCount = new Uint8Array(n * n);
      this.horizon = new Uint16Array(n * n);
    }
    this.req = req;
    this.n = n;
    this.row = 0;
    this.emitting = false;
    this.elapsed = 0;
    this.count = 0;
    this.boxesKept = 0;
    this.boxesEmitted = 0;
    this.samples0 = this.source.samples;
    const reach = req.half * req.cell;
    this.source.landmarksIn(req.originX - reach, req.originZ - reach, req.originX + reach, req.originZ + reach, this.landmarks);
  }

  cancel(): void {
    this.req = null;
  }

  /** Work until the level is finished or `deadline` (a performance.now() time) has passed. */
  step(deadline: number): BuiltLevel | null {
    const req = this.req;
    if (!req) return null;
    const t0 = performance.now();
    const n = this.n;
    for (;;) {
      if (this.row === n) {
        if (this.emitting) break;
        this.emitting = true;
        this.row = 0;
      }
      if (this.emitting) this.emitRow(req, this.row);
      else this.deriveRow(req, this.row);
      this.row++;
      if (performance.now() >= deadline && !(this.emitting && this.row === n)) {
        this.elapsed += performance.now() - t0;
        return null;
      }
    }
    this.emitLandmarks(req);
    this.elapsed += performance.now() - t0;
    this.req = null;
    return {
      id: req.id, level: req.level, originX: req.originX, originZ: req.originZ, count: this.count,
      cells: this.cells.slice(0, this.count * 4), tints: this.tints.slice(0, this.count * 4),
      shades: this.shades.slice(0, this.count * 4),
      ms: this.elapsed, samples: this.source.samples - this.samples0,
    };
  }

  private deriveRow(req: BuildRequest, j: number): void {
    const { cell, half, hole } = req;
    const n = this.n;
    const src = this.source;
    const cx0 = req.originX / cell - half;
    const cz = req.originZ / cell - half + j;
    const dz = (j - half + 0.5) * cell;
    const inHoleRow = j >= half - hole && j < half + hole;
    const rangeSq = req.range * req.range;
    const plainSq = req.plain * req.plain;
    for (let i = 0, k = j * n; i < n; i++, k++) {
      const dx = (i - half + 0.5) * cell;
      if ((inHoleRow && i >= half - hole && i < half + hole) || dx * dx + dz * dz > rangeSq) {
        this.kind[k] = ABSENT;
        continue;
      }
      src.cell(cell, cx0 + i, cz, this.cleared(req.originX + dx, req.originZ + dz));
      this.kind[k] = src.kind;
      this.y[k] = src.y;
      this.ground[k] = src.ground;
      this.top[k] = src.top;
      this.side[k] = src.side;
      this.rock[k] = src.rock;
      const boxes = dx * dx + dz * dz < plainSq ? 0 : src.boxCount;
      this.boxCount[k] = boxes;
      for (let b = 0; b < boxes; b++) this.keepBox(src.boxes[b] as CellBox);
      this.horizon[k] = src.horizon(cell, cx0 + i, cz, src.y);
    }
  }

  private emitRow(req: BuildRequest, j: number): void {
    const { cell, half } = req;
    const n = this.n;
    const kind = this.kind;
    const y = this.y;
    const z0 = (j - half) * cell;
    for (let i = 0, k = j * n; i < n; i++, k++) {
      const kd = kind[k] as number;
      if (kd === ABSENT) continue;
      const x0 = (i - half) * cell;
      const e = y[k] as number;
      const horizon = this.horizon[k] as number;
      this.sunEast = horizon & 255;
      this.sunWest = horizon >> 8;
      const top = this.top[k] as number;
      if (kd === KIND_WATER) this.push(x0, SEA_LEVEL, z0, 0, top, FACE_WATER);
      else this.push(x0, e, z0, 0, top, kd === KIND_LAVA ? FACE_TOP | CODE_GLOW : FACE_TOP, this.openness(i, j, k, cell));

      // Side faces down to each lower neighbour; the higher cell of a pair owns the face between them.
      const margin = FACING_MARGIN + 2 * cell;
      const seeEast = x0 < margin;
      const seeWest = x0 + cell > -margin;
      const seeSouth = z0 < margin;
      const seeNorth = z0 + cell > -margin;
      if (seeEast && i + 1 < n) this.wall(k, k + 1, x0 + cell, z0, FACE_EAST, cell);
      if (seeWest && i > 0) this.wall(k, k - 1, x0, z0, FACE_WEST, cell);
      if (seeSouth && j + 1 < n) this.wall(k, k + n, x0, z0 + cell, FACE_SOUTH, cell);
      if (seeNorth && j > 0) this.wall(k, k - n, x0, z0, FACE_NORTH, cell);

      if (cell <= SKIRT_MAX_CELL && kd !== KIND_LAVA) {
        // Facing the player, whose side of a chunk line may be detailed terrain a few blocks lower than this cell.
        const x = req.originX + x0;
        const z = req.originZ + z0;
        if (i >= half && x % CHUNK_SIZE === 0) this.skirt(k, k - 1, x0, z0, FACE_WEST);
        if (i < half && (x + cell) % CHUNK_SIZE === 0) this.skirt(k, k + 1, x0 + cell, z0, FACE_EAST);
        if (j >= half && z % CHUNK_SIZE === 0) this.skirt(k, k - n, x0, z0, FACE_NORTH);
        if (j < half && (z + cell) % CHUNK_SIZE === 0) this.skirt(k, k + n, x0, z0 + cell, FACE_SOUTH);
      }

      if (req.outer) {
        // Along the outer edge the neighbour is a cell of the next coarser level. Where that cell stands
        // higher, the step is closed from here, because the coarser level is cut off exactly at this edge.
        const cx = req.originX / cell - half + i;
        const cz = req.originZ / cell - half + j;
        if (i === 0) this.outerWall(e, cell, cx - 1, cz, x0, z0, FACE_EAST);
        if (i === n - 1) this.outerWall(e, cell, cx + 1, cz, x0 + cell, z0, FACE_WEST);
        if (j === 0) this.outerWall(e, cell, cx, cz - 1, x0, z0, FACE_SOUTH);
        if (j === n - 1) this.outerWall(e, cell, cx, cz + 1, x0, z0 + cell, FACE_NORTH);
      }

      const ground = this.ground[k] as number;
      for (let b = this.boxCount[k] as number; b > 0; b--) {
        const boxes = this.boxes;
        let o = this.boxesEmitted++ * BOX_FIELDS;
        const w = boxes[o++] as number;
        const bx = x0 + (boxes[o++] as number);
        const bz = z0 + (boxes[o++] as number);
        const foot = ground + (boxes[o++] as number);
        const height = boxes[o++] as number;
        const color = boxes[o++] as number;
        const flank = boxes[o] as number;
        this.pushBox(bx, foot, bz, w, height, color, flank, margin);
      }
    }
  }

  private cleared(x: number, z: number): boolean {
    for (const m of this.landmarks) {
      const dx = x - m.x;
      const dz = z - m.z;
      if (dx * dx + dz * dz < m.clearing * m.clearing) return true;
    }
    return false;
  }

  private emitLandmarks(req: BuildRequest): void {
    const hole = req.hole * req.cell;
    this.sunEast = this.sunWest = 0;
    for (const m of this.landmarks) {
      const dx = m.x - req.originX;
      const dz = m.z - req.originZ;
      const away = Math.hypot(dx, dz);
      if (away < req.plain || away > req.range || (Math.abs(dx) < hole && Math.abs(dz) < hole)) continue;
      for (const b of m.boxes) this.pushBox(b.x - req.originX, b.y, b.z - req.originZ, b.width, b.height, b.top, b.side, FACING_MARGIN + 2 * req.cell);
    }
  }

  private pushBox(x: number, y: number, z: number, w: number, height: number, top: number, side: number, margin: number): void {
    const wide = w << CODE_WIDTH_SHIFT;
    this.push(x, y + height, z, 0, top, FACE_TOP | wide);
    if (x < margin) this.push(x + w, y, z, height, side, FACE_EAST | wide);
    if (x + w > -margin) this.push(x, y, z, height, side, FACE_WEST | wide);
    if (z < margin) this.push(x, y, z + w, height, side, FACE_SOUTH | wide);
    if (z + w > -margin) this.push(x, y, z, height, side, FACE_NORTH | wide);
  }

  private keepBox(b: CellBox): void {
    let o = this.boxesKept++ * BOX_FIELDS;
    if (o === this.boxes.length) {
      const grown = new Int32Array(o * 2);
      grown.set(this.boxes);
      this.boxes = grown;
    }
    const boxes = this.boxes;
    boxes[o++] = b.width;
    boxes[o++] = b.dx;
    boxes[o++] = b.dz;
    boxes[o++] = b.base;
    boxes[o++] = b.height;
    boxes[o++] = b.top;
    boxes[o] = b.side;
  }

  /** The face of cell `a` towards its neighbour `b`, if `a` stands higher. (x, z) is the minimum corner of the shared edge. */
  private wall(a: number, b: number, x: number, z: number, face: number, cell: number): void {
    if (this.kind[b] === ABSENT) return;
    const foot = this.y[b] as number;
    const height = (this.y[a] as number) - foot;
    if (height <= 0) return;
    let color = (this.ground[a] as number) - foot > ROCK_STEP * cell ? (this.rock[a] as number) : (this.side[a] as number);
    // A low step across a wide cell is a gentle slope: a full-strength edge would draw a grid over the plains.
    if (cell > 4 && height <= 2) color = mixRgb(this.top[a] as number, color, 0.5);
    this.push(x, foot - FOOT_DEPTH, z, height + FOOT_DEPTH, color, face);
  }

  /** A face below the rim of cell `a` on a chunk line where its neighbour `b` is no lower. */
  private skirt(a: number, b: number, x: number, z: number, face: number): void {
    const y = this.y[a] as number;
    if (this.kind[b] === ABSENT || (this.y[b] as number) < y) return;
    // Under water the face stands in for all the sea behind it, seen through the near water.
    if (this.kind[a] === KIND_WATER) this.push(x, SEA_LEVEL - WATER_SKIRT_HEIGHT, z, WATER_SKIRT_HEIGHT, this.top[a] as number, face | CODE_SKIRT);
    else this.push(x, y - SKIRT_HEIGHT, z, SKIRT_HEIGHT, this.side[a] as number, face | CODE_SKIRT);
  }

  /** Ambient occlusion of a top face, 0..255: how much of the sky its higher neighbours leave open. */
  private openness(i: number, j: number, k: number, cell: number): number {
    const n = this.n;
    let hidden = 0;
    if (i > 0) hidden += this.rise(k, k - 1, cell);
    if (i + 1 < n) hidden += this.rise(k, k + 1, cell);
    if (j > 0) hidden += this.rise(k, k - n, cell);
    if (j + 1 < n) hidden += this.rise(k, k + n, cell);
    return Math.round(255 * (1 - 0.2 * hidden));
  }

  private rise(a: number, b: number, cell: number): number {
    if (this.kind[b] === ABSENT) return 0;
    const d = ((this.y[b] as number) - (this.y[a] as number)) / cell;
    return d <= 0 ? 0 : d >= 1 ? 1 : d;
  }

  /** The inward face of the coarser cell containing fine cell (cx, cz), from this cell's height `e` up to its own. */
  private outerWall(e: number, cell: number, cx: number, cz: number, x: number, z: number, face: number): void {
    const src = this.source;
    const ox = Math.floor(cx / 2);
    const oz = Math.floor(cz / 2);
    src.cell(cell * 2, ox, oz, this.cleared((ox + 0.5) * cell * 2, (oz + 0.5) * cell * 2));
    const height = src.y - e;
    if (height <= 0) return;
    this.push(x, e, z, height, src.ground - e > ROCK_STEP * cell * 2 ? src.rock : src.side, face);
  }

  private push(x: number, y: number, z: number, h: number, color: number, code: number, open = 255): void {
    let o = this.count * 4;
    if (o === this.cells.length) {
      const cells = new Int16Array(o * 2);
      cells.set(this.cells);
      this.cells = cells;
      const tints = new Uint8Array(o * 2);
      tints.set(this.tints);
      this.tints = tints;
      const shades = new Uint8Array(o * 2);
      shades.set(this.shades);
      this.shades = shades;
    }
    const cells = this.cells;
    const tints = this.tints;
    cells[o] = x;
    cells[o + 1] = y;
    cells[o + 2] = z;
    cells[o + 3] = h;
    const shades = this.shades;
    shades[o] = this.sunEast;
    shades[o + 1] = this.sunWest;
    shades[o + 2] = open;
    tints[o++] = (color >> 16) & 255;
    tints[o++] = (color >> 8) & 255;
    tints[o++] = color & 255;
    tints[o] = code;
    this.count++;
  }
}
