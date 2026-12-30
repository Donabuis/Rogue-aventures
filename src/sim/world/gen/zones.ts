import { clamp01 } from '../../../core/math';
import { Noise } from '../../../core/noise';
import { hash2, hash32, hashToFloat } from '../../../core/rng';
import { BIOMES, Bi } from '../biomes';
import type { ZoneInfo } from '../types';
import { zoneName } from './names';

/** Average width of a zone ("land") in blocks: the pitch of the jittered Voronoi grid. */
export const ZONE_SIZE = 420;
/** Terrain of neighbouring zones is blended within this distance on each side of their border. */
export const BLEND_HALF = 24;
/** Border and coast distances are reported up to this many blocks. */
export const EDGE_CAP = 110;
/** Most zones that can contribute to one column (only reached at rare Voronoi corners). */
export const MAX_SITES = 6;

/**
 * Site jitter as a fraction of ZONE_SIZE. Odd rows of the grid are shifted half a cell, so cells
 * come out roughly hexagonal instead of square. With this jitter a 5x5 cell window always holds
 * every site that matters, and sites stay at least 0.4 cells (168 blocks) apart, so the levelled
 * town sites around them can never overlap.
 */
const JITTER = 0.3;
const HOOD_COUNT = 25;
const CELL_LIMIT = 1 << 20;
const WARP_BIG = 44;
const WARP_BIG_F = 1 / 330;
const WARP_FINE = 5;
const WARP_FINE_F = 1 / 64;

/** One Voronoi site. Coordinates are in warped space (see ZoneField.sample). */
export interface ZoneSite {
  cx: number;
  cz: number;
  x: number;
  z: number;
  biome: number;
  ocean: boolean;
  temperature: number;
  humidity: number;
  level: number;
  /** Per-zone random in [0, 1) for variation that should be constant across a land. */
  roll: number;
  /** World position of the zone centre (the point the warp maps onto the site). */
  ax: number;
  az: number;
  info: ZoneInfo | null;
}

interface Hood {
  site: ZoneSite[];
  x: Float64Array;
  z: Float64Array;
  biome: Uint8Array;
  ocean: Uint8Array;
  /** Zone centres in world space; oceans are parked far away because they have no town site. */
  ax: Float64Array;
  az: Float64Array;
}

/** Map a two-octave fbm sample to a roughly uniform value in 0..1, so climate thresholds read as quantiles. */
const spread = (v: number): number => 1 / (1 + Math.exp(-5.2 * v));

/**
 * Distance of a cell from the origin cell in zone units (the grid's odd rows sit half a cell east).
 * Zone levels grow with it.
 */
export const cellDistance = (cx: number, cz: number): number => Math.hypot(cx + (cz & 1) * 0.5, cz);
/** Cells closer than this to the origin are the starting land's neighbours and get gentle biomes. */
const GENTLE_REACH = 1.9;

const cellKey = (cx: number, cz: number): number => (cx + CELL_LIMIT) * (CELL_LIMIT * 2) + (cz + CELL_LIMIT);

/**
 * The zone layout: a jittered-grid Voronoi diagram evaluated in noise-warped space, so borders
 * wind naturally. `sample` reports, for one world column, the zones that shape it with blend
 * weights and distances to the nearest border and coast; terrain, zoneAt and biomeAt all go
 * through it, which is what keeps them exactly consistent.
 */
export class ZoneField {
  /** Warped coordinates of the last sampled column. Terrain noise is evaluated here too. */
  px = 0;
  pz = 0;
  /** Number of contributing zones; index 0 is always the zone that contains the column. */
  n = 0;
  readonly site: ZoneSite[] = [];
  /** Normalized blend weights. */
  readonly w = new Float64Array(MAX_SITES);
  /** Distance from the column to each contributing site. */
  readonly dist = new Float64Array(MAX_SITES);
  /** Distance inside each contributing zone to the nearest zone of another biome (0 when outside it). */
  readonly border = new Float64Array(MAX_SITES);
  /** Same, to the nearest border between land and ocean. */
  readonly coast = new Float64Array(MAX_SITES);
  /** The nearest land zone centre to the column, measured in world blocks, and that zone. */
  townDist = 0;
  townSite!: ZoneSite;

  private readonly warpA: Noise;
  private readonly warpB: Noise;
  private readonly tempNoise: Noise;
  private readonly humidNoise: Noise;
  private readonly landNoise: Noise;
  private readonly exoticNoise: Noise;
  private readonly sites = new Map<number, ZoneSite>();
  private readonly hoods = new Map<number, Hood>();
  private hood: Hood | null = null;
  private hoodCx = 0;
  private hoodCz = 0;
  private readonly d = new Float64Array(HOOD_COUNT);
  private lastX = NaN;
  private lastZ = NaN;
  private lastSite: ZoneSite | null = null;
  /** The warp is shifted so the world origin maps onto the origin zone's site: that land is centred on (0, 0). */
  private originX = 0;
  private originZ = 0;

  constructor(readonly seed: number) {
    this.warpA = new Noise(hash32(seed ^ 0x1a2b3c01));
    this.warpB = new Noise(hash32(seed ^ 0x1a2b3c02));
    this.tempNoise = new Noise(hash32(seed ^ 0x1a2b3c03));
    this.humidNoise = new Noise(hash32(seed ^ 0x1a2b3c04));
    this.landNoise = new Noise(hash32(seed ^ 0x1a2b3c05));
    this.exoticNoise = new Noise(hash32(seed ^ 0x1a2b3c06));
    this.warp(0, 0);
    this.originX = this.px;
    this.originZ = this.pz;
  }

  private warp(x: number, z: number): void {
    const a = this.warpA;
    const b = this.warpB;
    this.px = x - this.originX + WARP_BIG * a.noise2(x * WARP_BIG_F, z * WARP_BIG_F) + WARP_FINE * b.noise2(x * WARP_FINE_F, z * WARP_FINE_F);
    this.pz =
      z -
      this.originZ +
      WARP_BIG * a.noise2(x * WARP_BIG_F + 37.7, z * WARP_BIG_F - 21.3) +
      WARP_FINE * b.noise2(x * WARP_FINE_F - 11.1, z * WARP_FINE_F + 47.9);
  }

  /** Climate at a point: fills biome inputs from large-scale noise. Returns the biome index. */
  private pickBiome(cx: number, cz: number, x: number, z: number, site: ZoneSite): number {
    const seed = this.seed;
    const far = cellDistance(cx, cz);
    const t = clamp01(spread(this.tempNoise.fbm2(x / 2500, z / 2500, 2)) + (hashToFloat(hash2(seed ^ 0x51, cx, cz)) - 0.5) * 0.1);
    const h = clamp01(spread(this.humidNoise.fbm2(x / 1900, z / 1900, 2)) + (hashToFloat(hash2(seed ^ 0x52, cx, cz)) - 0.5) * 0.1);
    site.temperature = t;
    site.humidity = h;
    if (far === 0) return Bi.MEADOW;

    const originLift = Math.max(0, 1 - Math.hypot(x, z) / (ZONE_SIZE * 2.6));
    const land = this.landNoise.fbm2(x / 2300, z / 2300, 3) + 0.22 * this.landNoise.noise2(x / 640 + 90.5, z / 640 - 33.1) + originLift;
    if (far < GENTLE_REACH) {
      if (t < 0.3) return Bi.PINEWOOD;
      if (t > 0.7) return Bi.SAVANNA;
      return h > 0.5 ? Bi.FOREST : Bi.MEADOW;
    }
    if (land < -0.26) return Bi.OCEAN;

    const ex = this.exoticNoise;
    if (far >= 3) {
      if (ex.noise2(x / 1250 + 11.3, z / 1250 + 5.9) > 0.6) return Bi.ASHLANDS;
      if (ex.noise2(x / 1250 - 71.7, z / 1250 + 44.1) > 0.63) return Bi.SHARDLANDS;
    }
    if (far >= 2 && h > 0.3 && ex.noise2(x / 1150 + 151.9, z / 1150 - 98.3) > 0.6) return Bi.SPOREWOOD;
    if (t < 0.74 && ex.noise2(x / 1500 - 203.3, z / 1500 - 17.7) > 0.45) return Bi.ALPINE;

    if (t < 0.14) return Bi.TUNDRA;
    if (t < 0.32) return h > 0.8 ? Bi.BOG : Bi.PINEWOOD;
    if (t < 0.6) return h < 0.4 ? Bi.MEADOW : h < 0.76 ? Bi.FOREST : Bi.BOG;
    if (t < 0.78) return h < 0.4 ? Bi.SAVANNA : h < 0.62 ? Bi.FOREST : Bi.JUNGLE;
    return h < 0.45 ? Bi.DESERT : h < 0.6 ? Bi.SAVANNA : Bi.JUNGLE;
  }

  siteAt(cx: number, cz: number): ZoneSite {
    const key = cellKey(cx, cz);
    let site = this.sites.get(key);
    if (site) return site;
    const seed = this.seed;
    const origin = cx === 0 && cz === 0;
    const jx = origin ? 0 : (hashToFloat(hash2(seed ^ 0x2f01, cx, cz)) - 0.5) * 2 * JITTER;
    const jz = origin ? 0 : (hashToFloat(hash2(seed ^ 0x2f02, cx, cz)) - 0.5) * 2 * JITTER;
    site = {
      cx, cz, x: (cx + (cz & 1) * 0.5 + jx) * ZONE_SIZE, z: (cz + jz) * ZONE_SIZE, biome: 0, ocean: false, temperature: 0.5,
      humidity: 0.5, level: 1, roll: hashToFloat(hash2(seed ^ 0x2f03, cx, cz)), ax: 0, az: 0, info: null,
    };
    site.biome = this.pickBiome(cx, cz, site.x, site.z, site);
    site.ocean = site.biome === Bi.OCEAN;
    this.locateAnchor(site);
    site.level = Math.max(1, 1 + Math.round(2.5 * cellDistance(cx, cz)) + (BIOMES[site.biome] as (typeof BIOMES)[number]).levelBonus);
    this.sites.set(key, site);
    return site;
  }

  private loadHood(ccx: number, ccz: number): Hood {
    const key = cellKey(ccx, ccz);
    let hood = this.hoods.get(key);
    if (!hood) {
      if (this.hoods.size >= 64) this.hoods.clear();
      hood = {
        site: [], x: new Float64Array(HOOD_COUNT), z: new Float64Array(HOOD_COUNT), biome: new Uint8Array(HOOD_COUNT),
        ocean: new Uint8Array(HOOD_COUNT), ax: new Float64Array(HOOD_COUNT), az: new Float64Array(HOOD_COUNT),
      };
      let k = 0;
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++, k++) {
          const s = this.siteAt(ccx + dx, ccz + dz);
          hood.site.push(s);
          hood.x[k] = s.x;
          hood.z[k] = s.z;
          hood.biome[k] = s.biome;
          hood.ocean[k] = s.ocean ? 1 : 0;
          hood.ax[k] = s.ocean ? 1e9 : s.ax;
          hood.az[k] = s.ocean ? 1e9 : s.az;
        }
      }
      this.hoods.set(key, hood);
    }
    this.hood = hood;
    this.hoodCx = ccx;
    this.hoodCz = ccz;
    return hood;
  }

  /** Fill the distance table for the warped point and return the index of the nearest site in the hood. */
  private nearest(hood: Hood): number {
    const px = this.px;
    const pz = this.pz;
    const sx = hood.x;
    const sz = hood.z;
    const d = this.d;
    let best = 0;
    let bestD = Infinity;
    for (let k = 0; k < HOOD_COUNT; k++) {
      const dx = px - sx[k];
      const dz = pz - sz[k];
      const dd = Math.sqrt(dx * dx + dz * dz);
      d[k] = dd;
      if (dd < bestD) {
        bestD = dd;
        best = k;
      }
    }
    return best;
  }

  private hoodFor(): Hood {
    const ccz = Math.round(this.pz / ZONE_SIZE);
    const ccx = Math.round(this.px / ZONE_SIZE - (ccz & 1) * 0.5);
    return this.hood !== null && ccx === this.hoodCx && ccz === this.hoodCz ? this.hood : this.loadHood(ccx, ccz);
  }

  /** The zone site that owns an integer world column. Repeated queries for the same column are free. */
  siteOf(x: number, z: number): ZoneSite {
    if (x === this.lastX && z === this.lastZ && this.lastSite !== null) return this.lastSite;
    this.warp(x, z);
    const hood = this.hoodFor();
    const site = hood.site[this.nearest(hood)] as ZoneSite;
    this.lastX = x;
    this.lastZ = z;
    this.lastSite = site;
    return site;
  }

  /** Record hood site `k` as contributor `n`, with its raw blend weight and edge distances. Returns the raw weight. */
  private emit(hood: Hood, k: number, n: number, bestD: number): number {
    const d = this.d;
    const biome = hood.biome;
    const ocean = hood.ocean;
    const dk = d[k];
    const bk = biome[k];
    const ok = ocean[k];
    let border = EDGE_CAP;
    let coast = EDGE_CAP;
    for (let j = 0; j < HOOD_COUNT; j++) {
      if (biome[j] === bk) continue;
      const e = (d[j] - dk) * 0.5;
      if (e < border) border = e;
      if (ocean[j] !== ok && e < coast) coast = e;
    }
    const t = 1 - (dk - bestD) / (2 * BLEND_HALF);
    const wk = t * t * (3 - 2 * t);
    this.site[n] = hood.site[k] as ZoneSite;
    this.w[n] = wk;
    this.dist[n] = dk;
    this.border[n] = border < 0 ? 0 : border;
    this.coast[n] = coast < 0 ? 0 : coast;
    return wk;
  }

  /** Full blend information for an integer world column (see the public fields). */
  sample(x: number, z: number): void {
    this.warp(x, z);
    const hood = this.hoodFor();
    const best = this.nearest(hood);
    const d = this.d;
    const bestD = d[best];
    const lim = bestD + 2 * BLEND_HALF;
    let total = this.emit(hood, best, 0, bestD);
    let n = 1;
    for (let k = 0; k < HOOD_COUNT && n < MAX_SITES; k++) {
      if (k !== best && d[k] < lim) total += this.emit(hood, k, n++, bestD);
    }
    const w = this.w;
    const inv = 1 / total;
    for (let i = 0; i < n; i++) w[i] *= inv;
    this.n = n;

    const ax = hood.ax;
    const az = hood.az;
    let town = 0;
    let townD2 = Infinity;
    for (let k = 0; k < HOOD_COUNT; k++) {
      const dx = x - ax[k];
      const dz = z - az[k];
      const d2 = dx * dx + dz * dz;
      if (d2 < townD2) {
        townD2 = d2;
        town = k;
      }
    }
    this.townDist = Math.sqrt(townD2);
    this.townSite = hood.site[town] as ZoneSite;
  }

  /**
   * Find the world position whose warped image is the zone's site: the natural centre of the land.
   * Damped fixed-point iteration, keeping the best estimate in case the warp is locally too steep to converge.
   */
  private locateAnchor(site: ZoneSite): void {
    // Sites are created lazily in the middle of a column query, which must keep its warped position.
    const keepX = this.px;
    const keepZ = this.pz;
    let ax = site.x + this.originX;
    let az = site.z + this.originZ;
    let bestX = ax;
    let bestZ = az;
    let bestErr = Infinity;
    for (let i = 0; i < 16; i++) {
      this.warp(ax, az);
      const ex = site.x - this.px;
      const ez = site.z - this.pz;
      const err = ex * ex + ez * ez;
      if (err < bestErr) {
        bestErr = err;
        bestX = ax;
        bestZ = az;
      }
      ax += ex * 0.75;
      az += ez * 0.75;
    }
    site.ax = Math.round(bestX);
    site.az = Math.round(bestZ);
    this.px = keepX;
    this.pz = keepZ;
  }

  infoOf(site: ZoneSite): ZoneInfo {
    if (site.info) return site.info;
    const origin = site.cx === 0 && site.cz === 0;
    site.info = {
      id: `z:${site.cx}:${site.cz}`,
      name: zoneName(this.seed, site.cx, site.cz, site.biome),
      biome: (BIOMES[site.biome] as (typeof BIOMES)[number]).key,
      level: site.level,
      center: { x: site.ax, z: site.az },
      radius: Math.round(ZONE_SIZE * 0.55),
      safe: origin,
    };
    return site.info;
  }

  zoneById(id: string): ZoneInfo | undefined {
    const m = /^z:(-?\d{1,7}):(-?\d{1,7})$/.exec(id);
    if (!m) return undefined;
    const cx = Number(m[1]) + 0;
    const cz = Number(m[2]) + 0;
    if (Math.abs(cx) >= CELL_LIMIT || Math.abs(cz) >= CELL_LIMIT) return undefined;
    return this.infoOf(this.siteAt(cx, cz));
  }
}
