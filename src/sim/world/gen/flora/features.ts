import { B } from '../../../../content/blocks';
import { Canvas, DIR_X, DIR_Z, Dice, TAU } from './canvas';

/** Ground features: the middle layer between trees and small plants. */
export const F_BOULDER = 1;
export const F_LOG = 2;
export const F_STUMP = 3;
export const F_BUSH = 4;
export const F_THICKET = 5;
export const F_BONES = 6;
export const F_ICE = 7;
export const F_PILLARS = 8;
export const F_HOODOO = 9;
export const F_CRYSTAL_ROCK = 10;
export const F_EMBERS = 11;
export const F_GLOW_PATCH = 12;

/** No feature reaches further than this from its centre column. */
export const FEATURE_REACH = 6;

export interface FeaturePlan {
  kind: number;
  /** 0 small, 1 medium, 2 large. */
  size: number;
  x: number;
  /** The y of the ground block under the centre. */
  base: number;
  z: number;
  /** Main material: the rock of a boulder, the wood of a log or stump, the foliage of a bush. */
  main: number;
  /** Second material: a boulder's other lobe, the caps of rock columns, the small lights of a glowing patch. */
  alt: number;
  /** The small plant that grows on and around the feature (0 for none). */
  growth: number;
  seed: number;
}

/**
 * Boulders, fallen logs, stumps, bushes and the other chunky ground features. Like the trees,
 * each is drawn from its own random stream and rests on the ground of every column it covers.
 * The stream must advance the same way in every chunk the feature touches, so no draw from it may
 * depend on what the canvas answers: that is only known for columns inside the chunk.
 */
export class FeatureArt {
  private readonly d = new Dice();

  /** `groundAt` is the height of the natural ground of any column, inside the chunk or not. */
  constructor(
    private readonly c: Canvas,
    private readonly groundAt: (x: number, z: number) => number,
  ) {}

  draw(p: FeaturePlan): void {
    this.d.seed(p.seed);
    this.c.seed = p.seed;
    switch (p.kind) {
      case F_BOULDER:
        this.boulder(p.x, p.base, p.z, p.size, p.main, p.alt, 0.6);
        // Moss and ferns settle on the rock and around its foot.
        if (p.growth !== 0) this.scatter(p.x, p.base + 1, p.z, p.size === 0 ? 1.8 : 3, this.d.int(1, 3) + p.size, p.growth);
        break;
      case F_LOG:
        this.log(p.x, p.base, p.z, p.size, p.main, p.growth);
        break;
      case F_STUMP:
        this.stump(p.x, p.base, p.z, p.main, p.growth);
        break;
      case F_BUSH:
        this.bush(p.x, p.base, p.z, p.size, p.main, p.growth);
        break;
      case F_THICKET:
        this.thicket(p.x, p.base, p.z, p.main, p.growth);
        break;
      case F_BONES:
        this.bones(p.x, p.base, p.z, p.size);
        break;
      case F_ICE:
        this.ice(p.x, p.base, p.z, p.size);
        break;
      case F_PILLARS:
        this.pillars(p.x, p.base, p.z, p.size, p.main, p.alt);
        break;
      case F_HOODOO:
        this.hoodoo(p.x, p.base, p.z, p.size, p.main, p.alt);
        break;
      case F_CRYSTAL_ROCK:
        this.boulder(p.x, p.base, p.z, p.size, p.main, p.main, 0.6);
        this.scatter(p.x, p.base, p.z, 2.6, this.d.int(3, 6), B.CRYSTAL_CLUSTER);
        if (p.size > 0) this.c.root(p.x, p.base + this.d.int(2, 3), p.z, p.alt);
        break;
      case F_EMBERS:
        this.boulder(p.x, p.base, p.z, 0, B.EMBER_ROCK, B.BASALT, 0.5);
        this.scatter(p.x, p.base, p.z, 2.2, this.d.int(1, 3), B.EMBER_VENT);
        break;
      default:
        this.scatter(p.x, p.base, p.z, 3, this.d.int(5, 9), p.main);
        this.scatter(p.x, p.base, p.z, 2, this.d.int(2, 4), p.alt);
        break;
    }
  }

  /** Small plants on whatever is the top of the columns around a point (ground or the feature itself). */
  private scatter(x: number, base: number, z: number, radius: number, count: number, id: number): void {
    const d = this.d;
    for (let k = 0; k < count; k++) {
      const a = d.next() * TAU;
      const rad = d.range(0, radius);
      const px = Math.round(x + Math.cos(a) * rad);
      const pz = Math.round(z + Math.sin(a) * rad);
      const f = this.c.floor(px, base + 1, pz);
      if (f >= 0) this.c.plant(px, f + 1, pz, id);
    }
  }

  /**
   * A boulder of one to three lobes sunk into the ground, so it stays rooted on a slope.
   * `lift` raises the lobes' centres: near 2, on a `tall` boulder, the waist clears the ground and overhangs.
   */
  private boulder(x: number, base: number, z: number, size: number, main: number, alt: number, lift: number, tall = false): void {
    const d = this.d;
    if (size === 0 && !tall) {
      this.rubble(x, base, z, main, alt);
      return;
    }
    const lobes = size === 0 ? 1 : size === 1 ? d.int(1, 2) : d.int(2, 3);
    const a0 = d.next() * TAU;
    for (let k = 0; k < lobes; k++) {
      const r = size === 0 ? d.range(0.9, 1.35) : size === 1 ? d.range(1.4, 2) : d.range(2, 2.9);
      const ry = r * (tall ? d.range(0.9, 1.15) : d.range(0.65, 0.95));
      const a = a0 + k * d.range(1.6, 2.6);
      const off = k === 0 ? 0 : r * 0.85;
      const shrink = k === 0 ? 1 : 0.8;
      this.c.blob(x + Math.cos(a) * off, base + lift + (k === 0 ? 0 : -0.4), z + Math.sin(a) * off, r * shrink, ry * shrink, -ry, k === 1 ? alt : main, true);
    }
  }

  /** The smallest rocks: a stub with two or three lower stones leaning on it, never a lone cube. */
  private rubble(x: number, base: number, z: number, main: number, alt: number): void {
    const d = this.d;
    const c = this.c;
    c.root(x, base + d.int(1, 2), z, main);
    const first = d.int(0, 7);
    const stones = d.int(2, 3);
    for (let k = 0; k < stones; k++) {
      const dir = (first + k * 3) & 7;
      c.root(x + DIR_X[dir], base + 1, z + DIR_Z[dir], d.chance(0.35) ? alt : main);
    }
  }

  /** A fallen trunk lying along the ground, sometimes overgrown, sometimes beside the stump it broke from. */
  private log(x: number, base: number, z: number, size: number, wood: number, growth: number): void {
    const d = this.d;
    const c = this.c;
    const len = size === 0 ? d.int(2, 3) : size === 1 ? d.int(3, 5) : d.int(5, 7);
    const dir = d.int(0, 3);
    const dx = DIR_X[dir];
    const dz = DIR_Z[dir];
    const start = -(len >> 1);
    for (let i = 0; i < len; i++) {
      const px = x + dx * (start + i);
      const pz = z + dz * (start + i);
      const grown = d.chance(0.4);
      const f = c.floor(px, base, pz);
      if (f < 0) continue;
      c.solid(px, f + 1, pz, wood);
      if (growth !== 0 && grown) c.plant(px, f + 2, pz, growth);
    }
    if (size > 0 && d.chance(0.45)) {
      const sx = x + dx * (start - 2);
      const sz = z + dz * (start - 2);
      const f = c.floor(sx, base, sz);
      if (f >= 0) c.solid(sx, f + 1, sz, wood);
    }
  }

  /** The stump of a felled or fallen tree, with a root or two and something growing on it. */
  private stump(x: number, base: number, z: number, wood: number, growth: number): void {
    const d = this.d;
    const c = this.c;
    const h = d.chance(0.25) ? 2 : 1;
    c.column(x, base + 1, z, h, wood);
    const roots = d.int(0, 2);
    const first = d.int(0, 3);
    for (let k = 0; k < roots; k++) c.root(x + DIR_X[(first + k) & 3], base + 1, z + DIR_Z[(first + k) & 3], wood);
    if (growth !== 0 && d.chance(0.5)) c.plant(x, base + 1 + h, z, growth);
  }

  /** A shrub: one or two low mounds of foliage, with berries, thorns or blossom on and around it. */
  private bush(x: number, base: number, z: number, size: number, leaf: number, growth: number): void {
    const d = this.d;
    const c = this.c;
    const lobes = size === 0 ? 1 : d.int(1, 2) + (size === 2 ? 1 : 0);
    const a0 = d.next() * TAU;
    for (let k = 0; k < lobes; k++) {
      const a = a0 + k * d.range(1.8, 2.8);
      const off = k === 0 ? 0 : d.range(1.2, 1.9);
      const r = size === 0 ? d.range(1, 1.4) : d.range(1.3, 1.9);
      const bx = Math.round(x + Math.cos(a) * off);
      const bz = Math.round(z + Math.sin(a) * off);
      const ry = size === 0 ? 1 : d.range(1.1, 1.7);
      const g = this.groundAt(bx, bz);
      if (Math.abs(g - base) <= 2) c.blob(bx, g + 1, bz, r, ry, 0, leaf);
    }
    if (growth !== 0) this.scatter(x, base + 1, z, 2.2, d.int(2, 4), growth);
  }

  /** Dry scrub: a crooked dead shrub with a broken arm, and brambles packed around it. */
  private thicket(x: number, base: number, z: number, wood: number, growth: number): void {
    const d = this.d;
    const c = this.c;
    const h = d.int(2, 3);
    const dir = d.int(0, 3);
    c.column(x, base + 1, z, h, wood);
    c.solid(x + DIR_X[dir], base + h, z + DIR_Z[dir], wood);
    if (d.chance(0.5)) c.solid(x + DIR_X[dir], base + h + 1, z + DIR_Z[dir], wood);
    if (d.chance(0.5)) c.root(x + DIR_X[dir ^ 1], base + 1, z + DIR_Z[dir ^ 1], wood);
    this.scatter(x, base, z, 2.4, d.int(4, 7), growth);
  }

  /** The half-buried skeleton of a great beast: a spine on the ground, ribs arching over it, a skull at one end. */
  private bones(x: number, base: number, z: number, size: number): void {
    const d = this.d;
    const c = this.c;
    const ribs = size === 0 ? 2 : d.int(2, 3);
    const dir = d.int(0, 1) * 2;
    const dx = DIR_X[dir];
    const dz = DIR_Z[dir];
    const len = ribs * 2 + 1;
    const start = -(len >> 1);
    for (let i = 0; i < len; i++) {
      const px = x + dx * (start + i);
      const pz = z + dz * (start + i);
      if (size > 0) {
        const whole = d.chance(0.8);
        const f = c.floor(px, base, pz);
        if (f >= 0 && whole) c.solid(px, f + 1, pz, B.BONE_BLOCK);
      }
      if ((i & 1) === 0) continue;
      // Ribs stand to both sides of the spine and lean in over it; some have broken off.
      for (let s = -1; s <= 1; s += 2) {
        const broken = d.chance(0.2);
        const arched = d.chance(0.75);
        if (broken) continue;
        const rx = px + dz * s * 2;
        const rz = pz + dx * s * 2;
        const g = this.groundAt(rx, rz);
        if (Math.abs(g - base) > 2) continue;
        const h = size === 0 ? 1 : 2;
        for (let k = 0; k < h; k++) c.root(rx, g + 1 + k, rz, B.BONE_BLOCK);
        if (arched) c.solid(px + dz * s, g + 1 + h, pz + dx * s, B.BONE_BLOCK);
      }
    }
    if (size > 0) {
      const sx = x + dx * (start - 2);
      const sz = z + dz * (start - 2);
      const g = this.groundAt(sx, sz);
      if (Math.abs(g - base) <= 2) c.blob(sx, g + 1.4, sz, 1.3, 1.2, -1, B.BONE_BLOCK, true);
    }
    this.scatter(x, base, z, 4, d.int(2, 5), B.BONES);
  }

  /** A hummock of ice and packed snow whose bulging waist overhangs, hung with icicles. */
  private ice(x: number, base: number, z: number, size: number): void {
    const d = this.d;
    this.boulder(x, base, z, size, B.ICE, B.PACKED_SNOW, size === 0 ? 1.4 : 1.9, true);
    const n = d.int(4, 9);
    for (let k = 0; k < n; k++) {
      const a = d.next() * TAU;
      const rad = d.range(0.8, size === 0 ? 1.6 : 3.2);
      const px = Math.round(x + Math.cos(a) * rad);
      const pz = Math.round(z + Math.sin(a) * rad);
      for (let y = base + 1; y <= base + 2; y++) this.c.hang(px, y, pz, B.ICICLE);
    }
  }

  /** A cluster of rock columns of uneven height, like cooled lava or weathered stone, with darker caps. */
  private pillars(x: number, base: number, z: number, size: number, main: number, alt: number): void {
    const d = this.d;
    const c = this.c;
    const n = size === 0 ? d.int(2, 3) : size === 1 ? d.int(4, 6) : d.int(6, 9);
    const tallest = size === 0 ? 2 : size === 1 ? 4 : 6;
    for (let k = 0; k < n; k++) {
      const a = d.next() * TAU;
      const rad = k === 0 ? 0 : d.range(0.8, size === 2 ? 2.6 : 1.9);
      const px = Math.round(x + Math.cos(a) * rad);
      const pz = Math.round(z + Math.sin(a) * rad);
      // Columns near the middle of the cluster stand tallest.
      const h = Math.max(1, Math.round(tallest * (1 - rad / 3.4) * d.range(0.6, 1)));
      c.root(px, base + h - 1, pz, main);
      c.root(px, base + h, pz, d.chance(0.35) ? alt : main);
    }
  }

  /** A weathered rock spire with a wider cap balanced on a thin neck. */
  private hoodoo(x: number, base: number, z: number, size: number, main: number, alt: number): void {
    const d = this.d;
    const c = this.c;
    const h = size === 0 ? d.int(2, 3) : size === 1 ? d.int(3, 5) : d.int(5, 7);
    this.boulder(x, base, z, size === 0 ? 0 : 1, main, main, 0.3);
    for (let i = 1; i <= h; i++) c.solid(x, base + i, z, i % 3 === 2 ? alt : main);
    if (size > 0) {
      c.ring(x, base + h, z, 0, 1.5, main, true, 0.3);
      c.solid(x, base + h + 1, z, main);
    }
  }
}
