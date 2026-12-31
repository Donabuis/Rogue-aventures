import { B } from '../../../../content/blocks';
import { Canvas, DIR_X, DIR_Z, Dice, TAU } from './canvas';

/** Tree species: each has its own set of templates in TreeArt. */
export const T_OAK = 1;
export const T_BIRCH = 2;
export const T_PINE = 3;
export const T_PALM = 4;
export const T_JUNGLE = 5;
export const T_SAVANNA = 6;
export const T_WILLOW = 7;
export const T_CYPRESS = 8;
export const T_SNAG = 9;
export const T_CHARRED = 10;
export const T_SHROOM = 11;
export const T_SPIRE = 12;
export const T_CACTUS = 13;

/** Size classes. Ancient trees only grow in elder cells, which are spaced out and scanned with a wider margin. */
export const YOUNG = 0;
export const MATURE = 1;
export const ANCIENT = 2;

/** How far a tree of the class can reach from its trunk; the planner skips trees that cannot touch the chunk. */
export const REACH = [8, 8, 12];

export interface TreePlan {
  species: number;
  size: number;
  x: number;
  /** The y of the ground block the tree stands on. */
  base: number;
  z: number;
  log: number;
  leaf: number;
  /** A second foliage block mixed into the crown (autumn colour among green), or the same as `leaf`. */
  leaf2: number;
  /** Share of crown lobes drawn with `leaf2`. */
  blend: number;
  /** Cold-land trees carry icicles under their boughs. */
  frosty: boolean;
  seed: number;
}

/**
 * The tree templates. Every tree is drawn from a per-tree random stream, so the same plan gives
 * the same tree in whichever chunk it is stamped; the canvas clips it to the chunk.
 */
export class TreeArt {
  private readonly d = new Dice();
  /** Top of the last stem drawn. */
  private tx = 0;
  private tz = 0;
  private leafA = 0;
  private leafB = 0;
  private blend = 0;

  constructor(private readonly c: Canvas) {}

  draw(p: TreePlan): void {
    const d = this.d;
    d.seed(p.seed);
    this.c.seed = p.seed;
    this.leafA = p.leaf;
    this.leafB = p.leaf2;
    this.blend = p.blend;
    const y = p.base + 1;
    switch (p.species) {
      case T_OAK:
        if (p.size === YOUNG) this.sapling(p.x, y, p.z, p.log);
        else if (p.size === ANCIENT) this.elderOak(p.x, y, p.z, p.log);
        else this.oak(p.x, y, p.z, p.log);
        break;
      case T_BIRCH:
        this.birch(p.x, y, p.z, p.size, p.log);
        break;
      case T_PINE:
        this.pine(p.x, y, p.z, p.size, p.log, p.frosty);
        break;
      case T_PALM:
        this.palm(p.x, y, p.z, p.size, p.log);
        break;
      case T_JUNGLE:
        if (p.size === YOUNG) this.understory(p.x, y, p.z, p.log);
        else if (p.size === ANCIENT) this.emergent(p.x, y, p.z, p.log);
        else this.canopyTree(p.x, y, p.z, p.log);
        break;
      case T_SAVANNA:
        this.acacia(p.x, y, p.z, p.size, p.log);
        break;
      case T_WILLOW:
        this.willow(p.x, y, p.z, p.size, p.log);
        break;
      case T_CYPRESS:
        this.cypress(p.x, y, p.z, p.size, p.log);
        break;
      case T_SNAG:
        this.snag(p.x, y, p.z, p.size, p.log);
        break;
      case T_CHARRED:
        this.charred(p.x, y, p.z, p.size, p.log);
        break;
      case T_SHROOM:
        this.shroom(p.x, y, p.z, p.size);
        break;
      case T_SPIRE:
        this.crystal(p.x, y, p.z, p.size, p.log, p.leaf);
        break;
      default:
        this.cactus(p.x, y, p.z, p.size);
        break;
    }
  }

  // ------------------------------------------------------------------ shared parts

  private foliage(): number {
    return this.blend > 0 && this.d.next() < this.blend ? this.leafB : this.leafA;
  }

  /**
   * A trunk of `h` blocks that leans `lean` blocks towards direction `dir` by its top, stepping
   * so the blocks stay face-connected. Leaves the top column in tx, tz.
   */
  private stem(x: number, y: number, z: number, h: number, lean: number, dir: number, log: number): void {
    const c = this.c;
    let px = x;
    let pz = z;
    for (let i = 0; i < h; i++) {
      const t = h > 1 ? i / (h - 1) : 0;
      const off = Math.round(lean * t * t);
      const nx = x + DIR_X[dir] * off;
      const nz = z + DIR_Z[dir] * off;
      if (nx !== px || nz !== pz) c.solid(px, y + i, pz, log);
      px = nx;
      pz = nz;
      c.solid(px, y + i, pz, log);
    }
    this.tx = px;
    this.tz = pz;
  }

  /** Up to four flared roots around a single trunk, each 1..maxH blocks high. */
  private roots(x: number, y: number, z: number, count: number, maxH: number, log: number): void {
    const d = this.d;
    const first = d.int(0, 3);
    for (let k = 0; k < count; k++) {
      const dir = (first + k) & 3;
      this.c.root(x + DIR_X[dir], y + d.int(1, maxH) - 1, z + DIR_Z[dir], log);
    }
  }

  /** A 2x2 trunk from y - 2 (so it stays rooted on slopes) with buttress roots of uneven height all around. */
  private bole(x: number, y: number, z: number, h: number, flare: number, log: number): void {
    const c = this.c;
    const d = this.d;
    for (let i = -2; i < h; i++) {
      c.solid(x, y + i, z, log);
      c.solid(x + 1, y + i, z, log);
      c.solid(x, y + i, z + 1, log);
      c.solid(x + 1, y + i, z + 1, log);
    }
    for (let k = 0; k < 8; k++) {
      const side = k >> 1;
      const along = k & 1;
      const rx = side === 0 ? x - 1 : side === 1 ? x + 2 : x + along;
      const rz = side === 2 ? z - 1 : side === 3 ? z + 2 : z + along;
      const rh = d.int(0, flare);
      if (rh === 0) continue;
      c.root(rx, y + rh - 1, rz, log);
      if (rh >= 3 && d.chance(0.6)) {
        const ox = side === 0 ? -1 : side === 1 ? 1 : 0;
        const oz = side === 2 ? -1 : side === 3 ? 1 : 0;
        c.root(rx + ox, y + rh - 3, rz + oz, log);
      }
    }
  }

  /** A limb from a trunk outwards and upwards, ending in a cluster of leaves. Returns nothing; reach is len + r. */
  private limb(x: number, y: number, z: number, ang: number, len: number, rise: number, r: number, ry: number, log: number): void {
    const ex = Math.round(x + Math.cos(ang) * len);
    const ez = Math.round(z + Math.sin(ang) * len);
    this.c.line(x, y, z, ex, y + rise, ez, log);
    this.c.blob(ex, y + rise + 1, ez, r, ry, -1, this.foliage());
  }

  // ------------------------------------------------------------------ broadleaf trees

  private sapling(x: number, y: number, z: number, log: number): void {
    const d = this.d;
    const h = d.int(2, 4);
    this.c.column(x, y, z, h, log);
    this.c.blob(x, y + h, z, d.range(1.5, 2.2), d.range(1.4, 1.9), -1, this.foliage());
  }

  /** Mature oak: a lobed round crown, a short trunk forking into limbs, or a split trunk with two crowns. */
  private oak(x: number, y: number, z: number, log: number): void {
    const d = this.d;
    const c = this.c;
    const form = d.next();
    if (form < 0.18) {
      const s = d.int(1, 2);
      c.column(x, y, z, s, log);
      const dir = d.int(0, 7);
      for (let k = 0; k < 2; k++) {
        const sign = k === 0 ? 1 : -1;
        const spread = d.int(1, 2);
        const ex = x + DIR_X[dir] * spread * sign;
        const ez = z + DIR_Z[dir] * spread * sign;
        const ey = y + s + d.int(3, 5);
        c.line(x, y + s, z, ex, ey, ez, log);
        c.blob(ex, ey + 1, ez, d.range(2.3, 2.9), d.range(2.1, 2.7), -1.4, this.foliage());
      }
      this.roots(x, y, z, d.int(1, 2), 1, log);
      return;
    }
    if (form < 0.52) {
      const h = d.int(4, 5);
      c.column(x, y, z, h, log);
      const limbs = d.int(3, 4);
      const a0 = d.next() * TAU;
      for (let k = 0; k < limbs; k++) {
        this.limb(x, y + h - 1, z, a0 + (k * TAU) / limbs + d.range(-0.4, 0.4), d.range(2.2, 3.3), d.int(1, 3), d.range(2.2, 2.9), d.range(1.6, 2.1), log);
      }
      c.blob(x, y + h + 2, z, d.range(2.3, 2.9), d.range(2.2, 2.8), -1, this.foliage());
      this.roots(x, y, z, d.int(2, 3), 2, log);
      return;
    }
    const h = d.int(5, 7);
    this.stem(x, y, z, h, d.chance(0.3) ? d.int(1, 2) : 0, d.int(0, 7), log);
    const tx = this.tx;
    const tz = this.tz;
    c.blob(tx, y + h, tz, d.range(2.4, 3), d.range(2.6, 3.3), -1, this.foliage());
    const lobes = d.int(2, 3);
    const a0 = d.next() * TAU;
    for (let k = 0; k < lobes; k++) {
      const a = a0 + (k * TAU) / lobes + d.range(-0.5, 0.5);
      const dist = d.range(1.5, 2.3);
      const ly = y + h + d.int(-2, 0);
      c.solid(Math.round(tx + Math.cos(a)), ly, Math.round(tz + Math.sin(a)), log);
      c.blob(tx + Math.cos(a) * dist, ly + 1, tz + Math.sin(a) * dist, d.range(1.8, 2.4), d.range(1.4, 1.8), -1, this.foliage());
    }
    if (d.chance(0.45)) this.roots(x, y, z, d.int(1, 2), 1, log);
  }

  /** Ancient oak: a thick buttressed bole and long limbs carrying a broad, layered crown. */
  private elderOak(x: number, y: number, z: number, log: number): void {
    const d = this.d;
    const h = d.int(7, 10);
    this.bole(x, y, z, h, 3, log);
    const limbs = d.int(4, 6);
    const a0 = d.next() * TAU;
    for (let k = 0; k < limbs; k++) {
      const a = a0 + (k * TAU) / limbs + d.range(-0.35, 0.35);
      const ox = Math.cos(a) > 0 ? 1 : 0;
      const oz = Math.sin(a) > 0 ? 1 : 0;
      this.limb(x + ox, y + h - d.int(1, 4), z + oz, a, d.range(3.4, 5.2), d.int(1, 3), d.range(2.8, 3.5), d.range(2, 2.5), log);
    }
    this.c.blob(x + 0.5, y + h + 1, z + 0.5, d.range(3.6, 4.2), d.range(3.3, 4), -1, this.foliage());
  }

  /** Birch: slender and tall, a narrow crown in two or three tufts with drooping tips; the oldest fork near the top. */
  private birch(x: number, y: number, z: number, size: number, log: number): void {
    const d = this.d;
    const c = this.c;
    if (size === YOUNG) {
      const h = d.int(4, 6);
      c.column(x, y, z, h, log);
      c.blob(x, y + h - 1, z, d.range(1.4, 1.8), d.range(2, 2.5), -2, this.foliage());
      return;
    }
    const h = size === ANCIENT ? d.int(11, 14) : d.int(7, 11);
    this.stem(x, y, z, h, d.chance(0.35) ? 1 : 0, d.int(0, 7), log);
    let tx = this.tx;
    let tz = this.tz;
    const tops = size === ANCIENT ? 2 : 1;
    const fork = d.int(0, 3);
    for (let k = 0; k < tops; k++) {
      let ty = y + h - 1;
      if (tops === 2) {
        const sign = k === 0 ? 1 : -1;
        const ex = this.tx + DIR_X[fork] * 2 * sign;
        const ez = this.tz + DIR_Z[fork] * 2 * sign;
        ty = y + h - 2 + k * 2;
        c.line(this.tx, y + h - 4, this.tz, ex, ty, ez, log);
        tx = ex;
        tz = ez;
      }
      const r = d.range(1.8, 2.3);
      c.blob(tx, ty, tz, r, d.range(2.6, 3.3), -2.5, this.foliage());
      const dir = d.int(0, 7);
      c.solid(tx + DIR_X[dir], ty - 4, tz + DIR_Z[dir], log);
      c.blob(tx + DIR_X[dir] * 1.4, ty - 3, tz + DIR_Z[dir] * 1.4, d.range(1.4, 1.8), 1.4, -1, this.foliage());
      const droops = d.int(3, 5);
      for (let i = 0; i < droops; i++) {
        const a = d.next() * TAU;
        const dx = Math.round(tx + Math.cos(a) * (r - 0.3));
        const dz = Math.round(tz + Math.sin(a) * (r - 0.3));
        const len = d.int(1, 2);
        for (let s = 0; s < len; s++) c.leaf(dx, ty - 3 - s, dz, this.leafA);
      }
    }
  }

  // ------------------------------------------------------------------ conifers and dead wood

  /**
   * Pine: skirts of needles stacked up the trunk. Layered pines leave bare trunk between the
   * skirts, dense ones do not, slim ones are narrow columns; the ancient have a long bare bole.
   */
  private pine(x: number, y: number, z: number, size: number, log: number, frosty: boolean): void {
    const d = this.d;
    const c = this.c;
    const leaf = this.leafA;
    let h: number;
    let from: number;
    let widest: number;
    let pitch: number;
    if (size === YOUNG) {
      h = d.int(4, 6);
      from = 1;
      widest = d.range(1.5, 2);
      pitch = 2;
    } else if (size === ANCIENT) {
      h = d.int(15, 20);
      from = d.int(4, 6);
      widest = d.range(3.6, 4.3);
      pitch = 3;
    } else {
      const form = d.next();
      if (form < 0.4) {
        h = d.int(9, 13);
        from = d.int(2, 3);
        widest = d.range(2.9, 3.5);
        pitch = 3;
      } else if (form < 0.78) {
        h = d.int(8, 12);
        from = d.int(1, 2);
        widest = d.range(2.4, 3.1);
        pitch = 2;
      } else {
        h = d.int(10, 14);
        from = d.int(2, 4);
        widest = d.range(1.5, 1.9);
        pitch = 2;
      }
    }
    this.stem(x, y, z, h, size !== YOUNG && d.chance(0.12) ? 1 : 0, d.int(0, 7), log);
    if (size === ANCIENT) this.roots(x, y, z, d.int(2, 4), 2, log);
    const tx = this.tx;
    const tz = this.tz;
    const span = h - from;
    // Windswept trees carry their skirts off-centre.
    const skew = size === MATURE && d.chance(0.2) ? d.int(0, 3) : -1;
    for (let i = from; i < h; i += pitch) {
      const t = (i - from) / span;
      const r = Math.max(1, widest * (1 - t) + 0.9 * t);
      // The lower skirts sit on the leaning part of the trunk; follow it roughly.
      const k = h > 1 ? i / (h - 1) : 0;
      let cx = x + (tx - x) * k * k;
      let cz = z + (tz - z) * k * k;
      if (skew >= 0) {
        cx += DIR_X[skew] * 0.6 * (1 - t);
        cz += DIR_Z[skew] * 0.6 * (1 - t);
      }
      c.ring(cx, y + i, cz, 0, r, leaf, false, r >= 2.4 ? 0.45 : 0);
      if (r - 0.9 >= 0.8) c.ring(cx, y + i + 1, cz, 0, r - 0.9, leaf, false);
      else c.leaf(Math.round(cx), y + i + 1, Math.round(cz), leaf);
      if (frosty && i === from) {
        const n = d.int(2, 4);
        for (let j = 0; j < n; j++) {
          const a = d.next() * TAU;
          c.hang(Math.round(cx + Math.cos(a) * (r - 0.4)), y + i - 1, Math.round(cz + Math.sin(a) * (r - 0.4)), B.ICICLE);
        }
      }
    }
    c.leaf(tx, y + h, tz, leaf);
    c.leaf(tx, y + h + 1, tz, leaf);
    if (size !== YOUNG) for (let k = 0; k < 4; k++) c.leaf(tx + DIR_X[k], y + h - 1, tz + DIR_Z[k], leaf);
  }

  /** A dead tree: a bare trunk with broken stubs for arms. */
  private snag(x: number, y: number, z: number, size: number, log: number): void {
    const d = this.d;
    const c = this.c;
    const h = size === YOUNG ? d.int(2, 4) : size === ANCIENT ? d.int(8, 11) : d.int(4, 7);
    this.stem(x, y, z, h, size !== YOUNG && d.chance(0.3) ? 1 : 0, d.int(0, 7), log);
    const arms = size === YOUNG ? d.int(0, 1) : d.int(1, 3);
    for (let k = 0; k < arms; k++) {
      const dir = d.int(0, 3);
      const by = y + d.int(h >> 1, h - 1);
      c.solid(x + DIR_X[dir], by, z + DIR_Z[dir], log);
      if (d.chance(0.6)) c.solid(x + DIR_X[dir] * 2, by + 1, z + DIR_Z[dir] * 2, log);
    }
    if (size === ANCIENT) this.roots(x, y, z, d.int(2, 3), 2, log);
  }

  /**
   * Charred ashland trees: clawed skeletons reaching up, plain burnt snags, and broken hollow
   * stumps with embers still glowing inside.
   */
  private charred(x: number, y: number, z: number, size: number, log: number): void {
    const d = this.d;
    const c = this.c;
    const form = d.next();
    if (size === YOUNG || form < 0.3) {
      this.snag(x, y, z, size, log);
      return;
    }
    if (form < 0.55) {
      // Hollow stump: an ember core seen through the open side of a ring of burnt wood.
      const open = d.int(0, 3);
      c.solid(x, y, z, B.EMBER_ROCK);
      const h = d.int(2, 4);
      for (let i = 1; i < h; i++) c.solid(x, y + i, z, log);
      for (let k = 0; k < 4; k++) {
        if (k === open) continue;
        c.root(x + DIR_X[k], y + d.int(0, 2), z + DIR_Z[k], log);
      }
      if (d.chance(0.5)) c.solid(x + DIR_X[open ^ 1], y + h, z + DIR_Z[open ^ 1], log);
      return;
    }
    const h = size === ANCIENT ? d.int(6, 9) : d.int(4, 6);
    c.column(x, y, z, h, log);
    const claws = d.int(3, 4);
    const a0 = d.next() * TAU;
    for (let k = 0; k < claws; k++) {
      const a = a0 + (k * TAU) / claws + d.range(-0.4, 0.4);
      const len = d.range(1.6, size === ANCIENT ? 3.6 : 2.6);
      const from = y + h - d.int(1, 3);
      const ex = Math.round(x + Math.cos(a) * len);
      const ez = Math.round(z + Math.sin(a) * len);
      const ey = from + d.int(2, 4);
      c.line(x, from, z, ex, ey, ez, log);
      if (d.chance(0.5)) c.solid(ex, ey + 1, ez, log);
    }
    this.roots(x, y, z, d.int(1, 3), 1, log);
  }

  // ------------------------------------------------------------------ wetland and dry land

  /** Weeping bog tree: a low wide crown whose rim trails curtains of vines, with moss under the boughs. */
  private willow(x: number, y: number, z: number, size: number, log: number): void {
    const d = this.d;
    const c = this.c;
    const leaf = this.leafA;
    let h: number;
    let r: number;
    let cx = x;
    let cz = z;
    if (size === ANCIENT) {
      h = d.int(6, 8);
      r = d.range(4.8, 5.5);
      this.bole(x, y, z, h, 3, log);
      cx = x + 0.5;
      cz = z + 0.5;
      for (let k = 0; k < 3; k++) this.limb(x, y + h - 2, z, d.next() * TAU, d.range(3, 4), d.int(0, 1), d.range(2.6, 3.2), 1.8, log);
    } else {
      h = size === YOUNG ? d.int(3, 4) : d.int(4, 6);
      r = size === YOUNG ? d.range(2.1, 2.6) : d.range(3.2, 4);
      this.stem(x, y, z, h, size === MATURE && d.chance(0.4) ? 1 : 0, d.int(0, 7), log);
      cx = this.tx;
      cz = this.tz;
      if (size === MATURE) this.roots(x, y, z, d.int(1, 3), 1, log);
    }
    c.blob(cx, y + h, cz, r, size === ANCIENT ? 2.6 : 2.1, -1, leaf);
    const curtains = Math.round(r * d.range(3, 4.4));
    for (let k = 0; k < curtains; k++) {
      const a = d.next() * TAU;
      const rad = r - d.range(0.1, 1.1);
      const vx = Math.round(cx + Math.cos(a) * rad);
      const vz = Math.round(cz + Math.sin(a) * rad);
      c.leaf(vx, y + h - 2, vz, leaf);
      c.drape(vx, y + h - 3, vz, d.int(1, Math.max(1, h - 2)), B.VINES);
    }
    const moss = Math.round(r * 2);
    for (let k = 0; k < moss; k++) {
      const a = d.next() * TAU;
      const rad = d.range(1, r - 1);
      c.hang(Math.round(cx + Math.cos(a) * rad), y + h - 2, Math.round(cz + Math.sin(a) * rad), B.HANGING_MOSS);
    }
  }

  /** Mire cypress: a tall bare trunk on a flared foot with a small flat crown, bearded with moss. */
  private cypress(x: number, y: number, z: number, size: number, log: number): void {
    const d = this.d;
    const c = this.c;
    const leaf = this.leafA;
    const h = size === YOUNG ? d.int(4, 6) : size === ANCIENT ? d.int(12, 15) : d.int(7, 11);
    this.stem(x, y, z, h, 0, 0, log);
    this.roots(x, y, z, size === YOUNG ? 2 : 4, size === YOUNG ? 1 : 3, log);
    const tiers = size === YOUNG ? 1 : 2;
    for (let k = 0; k < tiers; k++) {
      const ty = y + h - 1 - k * 3;
      const r = (size === ANCIENT ? 3.3 : 2.4) - k * 0.2 + d.range(0, 0.5);
      const ox = k === 0 ? 0 : d.int(-1, 1);
      const oz = k === 0 ? 0 : d.int(-1, 1);
      c.ring(x + ox, ty, z + oz, 0, r, leaf, false, 0.4);
      c.ring(x + ox, ty + 1, z + oz, 0, r - 1.1, leaf, false);
      const beards = d.int(2, 5);
      for (let i = 0; i < beards; i++) {
        const a = d.next() * TAU;
        c.hang(Math.round(x + ox + Math.cos(a) * (r - 0.5)), ty - 1, Math.round(z + oz + Math.sin(a) * (r - 0.5)), B.HANGING_MOSS);
      }
    }
  }

  /** Flat pad of leaves, two layers thick: the building block of savanna crowns. */
  private pad(cx: number, y: number, cz: number, r: number, leaf: number): void {
    this.c.ring(cx, y, cz, 0, r, leaf, false, 0.4);
    if (r > 1.6) this.c.ring(cx, y + 1, cz, 0, r - 1.4, leaf, false);
  }

  /** Savanna tree: a bent trunk forking under a wide flat crown; the giants have thick boles and crowns a dozen blocks across. */
  private acacia(x: number, y: number, z: number, size: number, log: number): void {
    const d = this.d;
    const leaf = this.leafA;
    if (size === YOUNG) {
      const h = d.int(2, 3);
      this.c.column(x, y, z, h, log);
      this.pad(x, y + h, z, d.range(1.7, 2.3), leaf);
      return;
    }
    if (size === ANCIENT) {
      const h = d.int(6, 9);
      this.bole(x, y, z, h, 2, log);
      const limbs = d.int(4, 5);
      const a0 = d.next() * TAU;
      for (let k = 0; k < limbs; k++) {
        const a = a0 + (k * TAU) / limbs + d.range(-0.3, 0.3);
        const len = d.range(3.8, 5.4);
        const rise = d.int(1, 3);
        const sx = x + (Math.cos(a) > 0 ? 1 : 0);
        const sz = z + (Math.sin(a) > 0 ? 1 : 0);
        const ex = Math.round(sx + Math.cos(a) * len);
        const ez = Math.round(sz + Math.sin(a) * len);
        this.c.line(sx, y + h - 1, sz, ex, y + h - 1 + rise, ez, log);
        this.pad(ex, y + h + rise, ez, d.range(3.1, 4.1), leaf);
      }
      this.pad(x + 0.5, y + h + 2, z + 0.5, d.range(3.4, 4.2), leaf);
      return;
    }
    const h = d.int(4, 6);
    this.stem(x, y, z, h, d.chance(0.65) ? d.int(1, 2) : 0, d.int(0, 7), log);
    const tx = this.tx;
    const tz = this.tz;
    const limbs = d.int(2, 3);
    const a0 = d.next() * TAU;
    for (let k = 0; k < limbs; k++) {
      const a = a0 + (k * TAU) / limbs + d.range(-0.4, 0.4);
      const len = d.range(1.8, 3);
      const rise = d.int(1, 2);
      const ex = Math.round(tx + Math.cos(a) * len);
      const ez = Math.round(tz + Math.sin(a) * len);
      this.c.line(tx, y + h - 1, tz, ex, y + h - 1 + rise, ez, log);
      this.pad(ex, y + h + rise, ez, d.range(2.3, 3.1), leaf);
    }
    this.pad(tx, y + h + 1, tz, d.range(2.2, 2.9), leaf);
  }

  /** Palm: a curved trunk under a star of drooping fronds; young ones are short, old ones tall or twinned. */
  private palm(x: number, y: number, z: number, size: number, log: number): void {
    const d = this.d;
    const twin = size !== YOUNG && d.chance(size === ANCIENT ? 0.5 : 0.15);
    const dir = d.int(0, 7);
    const trunks = twin ? 2 : 1;
    for (let k = 0; k < trunks; k++) {
      const h = size === YOUNG ? d.int(3, 4) : size === ANCIENT ? d.int(8, 11) : d.int(5, 8);
      const lean = size === YOUNG ? d.int(0, 1) : twin ? d.int(2, 3) : d.int(0, 3);
      this.stem(x, y, z, h, lean, k === 0 ? dir : dir ^ 1, log);
      this.fronds(this.tx, y + h - 1, this.tz, size === YOUNG ? 2 : 3);
    }
  }

  private fronds(px: number, py: number, pz: number, reach: number): void {
    const d = this.d;
    const c = this.c;
    const leaf = this.leafA;
    c.leaf(px, py + 1, pz, leaf);
    for (let k = 0; k < 8; k++) {
      const len = (k < 4 ? reach : reach - 1) + d.int(0, 1);
      for (let s = 1; s <= len; s++) {
        const rise = k < 4 ? (s <= 2 ? 1 : s === 3 ? 0 : -1) : 2 - s;
        c.leaf(px + DIR_X[k] * s, py + rise, pz + DIR_Z[k] * s, leaf);
      }
      if (k < 4 && len >= 4 && d.chance(0.5)) c.leaf(px + DIR_X[k] * len, py - 2, pz + DIR_Z[k] * len, leaf);
    }
  }

  /** Cacti: plain columns, armed saguaros, low barrel clusters and candelabras, some in bloom. */
  private cactus(x: number, y: number, z: number, size: number): void {
    const d = this.d;
    const c = this.c;
    const form = d.next();
    if (size === YOUNG || form < 0.22) {
      const n = d.int(1, 3);
      for (let k = 0; k < n; k++) {
        const dir = d.int(0, 7);
        const bx = k === 0 ? x : x + DIR_X[dir];
        const bz = k === 0 ? z : z + DIR_Z[dir];
        const bh = d.int(1, 2);
        for (let i = 0; i < bh; i++) c.root(bx, y + i, bz, B.CACTUS);
        if (d.chance(0.35)) c.plant(bx, y + bh, bz, B.DAWNCUP);
      }
      return;
    }
    if (form < 0.5) {
      const h = d.int(2, 5);
      c.column(x, y, z, h, B.CACTUS);
      if (d.chance(0.3)) c.plant(x, y + h, z, B.DAWNCUP);
      return;
    }
    const tall = size === ANCIENT;
    const h = tall ? d.int(6, 8) : d.int(4, 6);
    c.column(x, y, z, h, B.CACTUS);
    const candelabra = form > 0.84;
    const arms = candelabra ? 4 : d.int(1, 3);
    const first = d.int(0, 3);
    const level = y + d.int(1, h - 3);
    for (let k = 0; k < arms; k++) {
      const dir = (first + k) & 3;
      const ay = candelabra ? level : y + d.int(1, h - 3);
      const up = d.int(1, tall ? 4 : 3);
      c.solid(x + DIR_X[dir], ay, z + DIR_Z[dir], B.CACTUS);
      for (let i = 0; i < up; i++) c.solid(x + DIR_X[dir] * 2, ay + i, z + DIR_Z[dir] * 2, B.CACTUS);
    }
    if (d.chance(0.3)) c.plant(x, y + h, z, B.DAWNCUP);
  }

  // ------------------------------------------------------------------ jungle

  /** Jungle understory: stubby trunks under a fan of big leaves, or a small round crown. */
  private understory(x: number, y: number, z: number, log: number): void {
    const d = this.d;
    const c = this.c;
    const leaf = this.leafA;
    const h = d.int(2, 4);
    c.column(x, y, z, h, log);
    if (d.chance(0.55)) {
      c.leaf(x, y + h, z, leaf);
      for (let k = 0; k < 8; k++) {
        const len = k < 4 ? 2 : 1;
        for (let s = 1; s <= len; s++) c.leaf(x + DIR_X[k] * s, y + h - (s === 2 ? 1 : 0), z + DIR_Z[k] * s, leaf);
      }
    } else {
      c.blob(x, y + h, z, d.range(1.8, 2.5), d.range(1.4, 1.8), -1, this.foliage());
    }
  }

  private lianas(cx: number, y: number, cz: number, rMin: number, rMax: number, count: number, maxLen: number): void {
    const d = this.d;
    for (let k = 0; k < count; k++) {
      const a = d.next() * TAU;
      const rad = d.range(rMin, rMax);
      this.c.drape(Math.round(cx + Math.cos(a) * rad), y, Math.round(cz + Math.sin(a) * rad), d.int(2, maxLen), B.VINES);
    }
  }

  /** Jungle canopy tree: a tall trunk on flared roots, an umbrella crown with a lower bough, and trailing lianas. */
  private canopyTree(x: number, y: number, z: number, log: number): void {
    const d = this.d;
    const c = this.c;
    const leaf = this.leafA;
    const h = d.int(9, 14);
    this.stem(x, y, z, h, d.chance(0.35) ? d.int(1, 2) : 0, d.int(0, 7), log);
    const tx = this.tx;
    const tz = this.tz;
    this.roots(x, y, z, d.int(2, 4), 3, log);
    const r = d.range(3.3, 4.3);
    c.blob(tx, y + h, tz, r, d.range(2.1, 2.6), -1, leaf);
    if (d.chance(0.6)) c.blob(tx + d.range(-1.5, 1.5), y + h + 2, tz + d.range(-1.5, 1.5), r - 1.3, 1.6, -1, this.foliage());
    const boughs = d.int(0, 2);
    for (let k = 0; k < boughs; k++) {
      this.limb(x, y + Math.floor(h * d.range(0.5, 0.75)), z, d.next() * TAU, d.range(2, 3), 1, d.range(2, 2.6), 1.5, log);
    }
    this.lianas(tx, y + h - 2, tz, 1.5, r - 0.4, d.int(3, 6), 8);
  }

  /** Jungle emergent: a buttressed giant towering over the canopy with a tiered crown, heavy boughs and long lianas. */
  private emergent(x: number, y: number, z: number, log: number): void {
    const d = this.d;
    const c = this.c;
    const leaf = this.leafA;
    const h = d.int(21, 30);
    this.bole(x, y, z, h, 5, log);
    const cx = x + 0.5;
    const cz = z + 0.5;
    const top = y + h;
    const r = d.range(5.6, 6.6);
    c.blob(cx, top, cz, r, 3.2, -2, leaf);
    c.blob(cx + d.range(-2, 2), top + 3, cz + d.range(-2, 2), r - 2.2, 2.2, -1, this.foliage());
    const boughs = d.int(3, 4);
    const a0 = d.next() * TAU;
    for (let k = 0; k < boughs; k++) {
      const a = a0 + (k * TAU) / boughs + d.range(-0.5, 0.5);
      const by = y + Math.floor(h * d.range(0.48, 0.8));
      const sx = x + (Math.cos(a) > 0 ? 1 : 0);
      const sz = z + (Math.sin(a) > 0 ? 1 : 0);
      this.limb(sx, by, sz, a, d.range(3, 4.6), d.int(1, 2), d.range(2.6, 3.3), 2, log);
    }
    this.lianas(cx, top - 3, cz, 2.5, r - 0.5, d.int(12, 20), 16);
    for (let k = 0; k < 6; k++) {
      const side = d.int(0, 3);
      const along = d.int(0, 1);
      const vx = side === 0 ? x - 1 : side === 1 ? x + 2 : x + along;
      const vz = side === 2 ? z - 1 : side === 3 ? z + 2 : z + along;
      c.drape(vx, y + d.int(8, h - 5), vz, d.int(3, 9), B.VINES);
    }
  }

  // ------------------------------------------------------------------ sporewood

  /** A domed toadstool cap: skirt, wide deck with pale spots, crown, and glowing gills underneath. */
  private dome(cx: number, y: number, cz: number, r: number, cap: number): void {
    const d = this.d;
    const c = this.c;
    if (cap === B.SHROOM_CAP_RED) {
      const spots = Math.round(r * r * 0.5);
      for (let k = 0; k < spots; k++) {
        const a = d.next() * TAU;
        const rad = d.range(0, r - 0.6);
        const inner = rad < r - 1.6;
        c.solid(Math.round(cx + Math.cos(a) * rad), y + (inner ? 2 : 1), Math.round(cz + Math.sin(a) * rad), B.SHROOM_STEM);
      }
      if (r >= 2.5) c.ring(cx, y, cz, 0, r - 1.2, B.SHROOM_CAP_BLUE, true);
    }
    c.ring(cx, y, cz, r - 1.2, r + 0.3, cap, true);
    c.ring(cx, y + 1, cz, 0, r + 0.3, cap, true);
    c.ring(cx, y + 2, cz, 0, r - 1.3, cap, true);
    if (r >= 4.5) c.ring(cx, y + 3, cz, 0, r - 3, cap, true);
  }

  /**
   * Giant mushrooms: spotted red toadstools with glowing gills, tall glowcap parasols on bent
   * stems, pointed bell caps, and clumps of small ones. The oldest are the size of houses.
   */
  private shroom(x: number, y: number, z: number, size: number): void {
    const d = this.d;
    const c = this.c;
    const stemB = B.SHROOM_STEM;
    if (size === YOUNG) {
      const n = d.int(1, 3);
      for (let k = 0; k < n; k++) {
        const dir = d.int(0, 7);
        const sx = k === 0 ? x : x + DIR_X[dir] * 2;
        const sz = k === 0 ? z : z + DIR_Z[dir] * 2;
        const h = d.int(1, 3);
        for (let i = 0; i < h; i++) c.root(sx, y + i, sz, stemB);
        c.ring(sx, y + h, sz, 0, h >= 2 ? 1.5 : 1, d.chance(0.5) ? B.SHROOM_CAP_RED : B.SHROOM_CAP_BLUE, true);
      }
      return;
    }
    if (size === ANCIENT) {
      const h = d.int(12, 16);
      this.bole(x, y, z, h, 2, stemB);
      const cap = d.chance(0.7) ? B.SHROOM_CAP_RED : B.SHROOM_CAP_BLUE;
      this.dome(x + 0.5, y + h - 1, z + 0.5, d.range(5.6, 6.8), cap);
      // Shelf fungi step up the side of the stem.
      const shelves = d.int(2, 4);
      for (let k = 0; k < shelves; k++) {
        const side = d.int(0, 3);
        const sx = side === 0 ? x - 1 : side === 1 ? x + 2 : x + d.int(0, 1);
        const sz = side === 2 ? z - 1 : side === 3 ? z + 2 : z + d.int(0, 1);
        c.ring(sx, y + d.int(3, h - 4), sz, 0, 1.5, B.SHROOM_CAP_BLUE, true);
      }
      return;
    }
    const form = d.next();
    if (form < 0.42) {
      const h = d.int(5, 9);
      this.stem(x, y, z, h, d.chance(0.3) ? 1 : 0, d.int(0, 7), stemB);
      this.dome(this.tx, y + h - 1, this.tz, d.int(3, 4), B.SHROOM_CAP_RED);
    } else if (form < 0.75) {
      // Parasol: a thin bent stem under a flat glowing disc with a drooping rim.
      const h = d.int(8, 14);
      this.stem(x, y, z, h, d.int(0, 2), d.int(0, 7), stemB);
      const r = d.range(2.6, 3.6);
      c.ring(this.tx, y + h, this.tz, 0, r, B.SHROOM_CAP_BLUE, true);
      c.ring(this.tx, y + h + 1, this.tz, 0, r - 1.5, B.SHROOM_CAP_BLUE, true);
      c.ring(this.tx, y + h - 1, this.tz, r - 0.9, r, B.SHROOM_CAP_BLUE, true, 0.5);
    } else {
      // Bell cap: a pointed cone pulled down over the top of the stem.
      const h = d.int(5, 8);
      this.stem(x, y, z, h, 0, 0, stemB);
      const cap = d.chance(0.5) ? B.SHROOM_CAP_RED : B.SHROOM_CAP_BLUE;
      const r = d.range(2, 2.6);
      c.ring(x, y + h - 3, z, r - 0.9, r, cap, true);
      c.ring(x, y + h - 2, z, r - 1.2, r, cap, true);
      c.ring(x, y + h - 1, z, 0, r - 0.4, cap, true);
      c.ring(x, y + h, z, 0, r - 0.9, cap, true);
      c.solid(x, y + h + 1, z, cap);
    }
  }

  // ------------------------------------------------------------------ shardlands

  /** Tapering, leaning crystal column. It starts below ground so it stays rooted on slopes. */
  private shard(x: number, y: number, z: number, height: number, radius: number, leanX: number, leanZ: number, id: number): void {
    const c = this.c;
    const total = height + 3;
    for (let i = 0; i < total; i++) {
      const t = i <= 3 ? 0 : (i - 3) / height;
      const r = radius * (1 - t * 0.92);
      const cx = x + leanX * i;
      const cz = z + leanZ * i;
      if (r < 0.75) c.solid(Math.round(cx), y + i, Math.round(cz), id);
      else c.ring(cx, y + i, cz, 0, r, id, true);
    }
  }

  /**
   * Crystal growths: single spires with splinters at the foot, sprays of shards leaning out of
   * one root, rings of short teeth, and towering twin-coloured monoliths.
   */
  private crystal(x: number, y: number, z: number, size: number, main: number, other: number): void {
    const d = this.d;
    const yb = y - 3;
    if (size === ANCIENT) {
      const h = d.int(15, 23);
      this.shard(x, yb, z, h, d.range(2.1, 2.9), d.range(-0.2, 0.2), d.range(-0.2, 0.2), main);
      const n = d.int(3, 5);
      for (let k = 0; k < n; k++) {
        const a = d.next() * TAU;
        const off = d.range(2, 3.4);
        this.shard(Math.round(x + Math.cos(a) * off), yb, Math.round(z + Math.sin(a) * off), d.int(4, 9), d.range(0.9, 1.4), Math.cos(a) * 0.3, Math.sin(a) * 0.3, k & 1 ? other : main);
      }
      return;
    }
    if (size === YOUNG) {
      const n = d.int(1, 3);
      for (let k = 0; k < n; k++) {
        const a = d.next() * TAU;
        this.shard(Math.round(x + Math.cos(a) * k), yb, Math.round(z + Math.sin(a) * k), d.int(2, 4), 0.8, Math.cos(a) * 0.25, Math.sin(a) * 0.25, k === 2 ? other : main);
      }
      return;
    }
    const form = d.next();
    if (form < 0.45) {
      const h = d.int(6, 12);
      this.shard(x, yb, z, h, d.range(1.1, 1.9), d.range(-0.28, 0.28), d.range(-0.28, 0.28), main);
      const splinters = d.int(1, 3);
      for (let k = 0; k < splinters; k++) {
        const a = d.next() * TAU;
        const off = d.range(1.8, 2.8);
        this.shard(Math.round(x + Math.cos(a) * off), yb, Math.round(z + Math.sin(a) * off), Math.max(3, Math.round(h * 0.35)), 0.9, Math.cos(a) * 0.35, Math.sin(a) * 0.35, main);
      }
    } else if (form < 0.8) {
      const n = d.int(4, 6);
      const a0 = d.next() * TAU;
      for (let k = 0; k < n; k++) {
        const a = a0 + (k * TAU) / n + d.range(-0.3, 0.3);
        const lean = d.range(0.25, 0.5);
        this.shard(x, yb, z, d.int(4, 9), d.range(0.9, 1.3), Math.cos(a) * lean, Math.sin(a) * lean, k === 0 ? other : main);
      }
    } else {
      const n = d.int(5, 7);
      const rad = d.range(2.6, 3.6);
      const a0 = d.next() * TAU;
      for (let k = 0; k < n; k++) {
        const a = a0 + (k * TAU) / n;
        this.shard(Math.round(x + Math.cos(a) * rad), yb, Math.round(z + Math.sin(a) * rad), d.int(3, 6), 0.9, Math.cos(a) * 0.18, Math.sin(a) * 0.18, k & 1 ? other : main);
      }
    }
  }
}
