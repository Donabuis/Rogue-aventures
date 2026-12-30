import { SEA_LEVEL, WORLD_HEIGHT } from '../../../core/constants';
import { Rng, hash2, hash32 } from '../../../core/rng';
import { B } from '../../../content/blocks';
import { Bi } from '../biomes';
import type { Terrain } from '../gen/terrain';
import type { ZoneField, ZoneSite } from '../gen/zones';
import type { PoiType } from '../types';
import { poiName } from './names';
import { MINOR_TYPES, type MinorType, lairKind, minorWeights } from './styles';
import type { Pad, PlannedPoi, SettlementSize, ZonePlan } from './types';

const SL = SEA_LEVEL;
/** No point of interest lies further than this from its zone's anchor. */
export const PLAN_REACH = 200;
/** Nothing a point of interest changes (blocks, pad, roads) lies further than this from its centre. */
export const POI_REACH = 96;
/** Zone ownership is probed on this grid when chunk generation looks for the zones around a region. */
export const PROBE = 32;

export interface SettlementSpec {
  /** Pad and footprint radius. */
  r: number;
  plaza: number;
  /** Radius of the ring road between the inner and outer houses; 0 for a single ring of houses. */
  ring: number;
  minBuildings: number;
  maxBuildings: number;
  roads: number;
}

export const SETTLEMENTS: Record<SettlementSize, SettlementSpec> = {
  town: { r: 46, plaza: 7, ring: 25, minBuildings: 12, maxBuildings: 14, roads: 5 },
  village: { r: 42, plaza: 6, ring: 23, minBuildings: 8, maxBuildings: 10, roads: 4 },
  outpost: { r: 31, plaza: 5, ring: 0, minBuildings: 6, maxBuildings: 7, roads: 3 },
};

export const LAIR_RADIUS = 22;
/** Footprint radius of the two dungeon layouts: a 5x5 grid of rooms with the corners cut, or 3x3 on two levels. */
export const DUNGEON_RADIUS = { sprawl: 35, deep: 26 } as const;

interface MinorSpec {
  r: number;
  padR: number;
  blend: number;
  reach: number;
}

const MINOR: Record<MinorType, MinorSpec> = {
  camp: { r: 9, padR: 9, blend: 6, reach: 10 },
  ruin: { r: 9, padR: 9, blend: 6, reach: 10 },
  shrine: { r: 5, padR: 5, blend: 5, reach: 6 },
  tower: { r: 5, padR: 5, blend: 5, reach: 6 },
  landmark: { r: 9, padR: 9, blend: 6, reach: 10 },
  treasure: { r: 5, padR: 2, blend: 6, reach: 6 },
  mine: { r: 18, padR: 4, blend: 5, reach: 21 },
  grove: { r: 9, padR: 9, blend: 7, reach: 10 },
};

export function makePad(x: number, z: number, r: number, blend: number, y: number): Pad {
  return { x, z, r, blend, y, sinkR: 0, sink: 0, terraceX: 0, terraceZ: 0, terraceAt: 1e9 };
}

/** The y of the top solid block of a pad at a column inside its radius. */
export function padTop(p: Pad, x: number, z: number): number {
  const dx = x - p.x;
  const dz = z - p.z;
  let y = p.y;
  if (p.sink > 0) {
    const out = Math.ceil(Math.sqrt(dx * dx + dz * dz) - p.sinkR);
    y -= out <= 0 ? p.sink : out >= p.sink ? 0 : p.sink - out;
  }
  const t = dx * p.terraceX + dz * p.terraceZ - p.terraceAt;
  return t >= 1 ? y + 2 : t >= 0 ? y + 1 : y;
}

interface Candidate {
  x: number;
  z: number;
  /** Natural ground at the spot, sampled on first use (see `look`). */
  sampled: boolean;
  ground: number;
  wet: boolean;
  /** Distance from the zone anchor. */
  dist: number;
  roll: number;
  /** Natural ground on a ring of RING_R blocks around the spot, sampled on first use (min > max until then). */
  ringMin: number;
  ringMax: number;
  ringWet: boolean;
  /** Largest disc radius known to lie in the zone, and smallest known not to. */
  inside: number;
  outside: number;
}

/** Nothing is built on ground higher than this, so that towers and halls stay below the top of the world. */
const MAX_GROUND = WORLD_HEIGHT - 28;
/** Radius at which the ground around a candidate is judged for everything smaller than a lair. */
const RING_R = 8;

const HARSH = new Set<number>([Bi.ASHLANDS, Bi.SHARDLANDS, Bi.TUNDRA, Bi.ALPINE]);
const RING_X = [1, 0.7071, 0, -0.7071, -1, -0.7071, 0, 0.7071];
const RING_Z = [0, 0.7071, 1, 0.7071, 0, -0.7071, -1, -0.7071];

/**
 * Decide where everything in one land stands. Runs on the natural terrain (the caller detaches
 * the terrain shaper) and is a pure function of the seed and the zone.
 */
export function planZone(seed: number, zones: ZoneField, terrain: Terrain, site: ZoneSite): ZonePlan {
  const info = zones.infoOf(site);
  const plan: ZonePlan = { zoneId: info.id, pois: [], roads: [] };
  const biome = site.biome;
  const zoneSeed = hash2(hash32(seed ^ 0x504f4953), site.cx, site.cz);
  const rng = new Rng(zoneSeed);
  const ax = site.ax;
  const az = site.az;

  /**
   * Whether a disc lies in this zone: the corners of its centre's PROBE grid cell (which is how
   * chunk generation finds the zones that matter to a region) and a ring of points around it.
   */
  const inZone = (x: number, z: number, r: number): boolean => {
    const gx = Math.floor(x / PROBE) * PROBE;
    const gz = Math.floor(z / PROBE) * PROBE;
    if (zones.siteOf(gx, gz) !== site || zones.siteOf(gx + PROBE, gz) !== site) return false;
    if (zones.siteOf(gx, gz + PROBE) !== site || zones.siteOf(gx + PROBE, gz + PROBE) !== site) return false;
    for (let k = r > 12 ? 0 : 1; k < 8; k += r > 12 ? 1 : 2) {
      if (zones.siteOf(Math.round(x + RING_X[k] * r), Math.round(z + RING_Z[k] * r)) !== site) return false;
    }
    return true;
  };
  /** inZone for a candidate, remembering the answer: a smaller disc than one known to fit also fits. */
  const fitsZone = (c: Candidate, r: number): boolean => {
    if (r <= c.inside) return true;
    if (r >= c.outside) return false;
    const ok = inZone(c.x, c.z, r);
    if (ok) c.inside = r;
    else c.outside = r;
    return ok;
  };

  /** Sample the natural ground at a candidate, once. Terrain sampling is what planning costs, so it is done on demand. */
  const look = (c: Candidate): Candidate => {
    if (!c.sampled) {
      terrain.sample(c.x, c.z);
      c.sampled = true;
      c.ground = terrain.ground;
      c.wet = c.ringWet = terrain.wet;
    }
    return c;
  };
  /** Sample the natural ground around a candidate (once) into its ring fields. */
  const ring = (c: Candidate): void => {
    if (c.ringMin <= c.ringMax) return;
    c.ringMin = c.ringMax = c.ground;
    for (let k = 0; k < 8; k += 2) {
      terrain.sample(Math.round(c.x + RING_X[k] * RING_R), Math.round(c.z + RING_Z[k] * RING_R));
      if (terrain.ground < c.ringMin) c.ringMin = terrain.ground;
      if (terrain.ground > c.ringMax) c.ringMax = terrain.ground;
      if (terrain.wet) c.ringWet = true;
    }
  };

  const add = (type: PoiType, x: number, z: number, r: number, pad: Pad, reach: number, variant: string, levelBonus: number): PlannedPoi => {
    const n = plan.pois.length;
    const dx = ax - x;
    const dz = az - z;
    const alongX = Math.abs(dx) >= Math.abs(dz);
    const poi: PlannedPoi = {
      id: `poi:${type}:${site.cx}:${site.cz}:${n}`,
      type,
      name: poiName(seed, site.cx, site.cz, n, biome, type, variant),
      x,
      y: padTop(pad, x, z) + 1,
      z,
      radius: r,
      zoneId: info.id,
      level: info.level + levelBonus,
      variant,
      seed: hash32(zoneSeed + Math.imul(n + 1, 0x9e3779b1)),
      biome,
      pad,
      reach,
      faceX: n === 0 ? 0 : alongX ? (dx >= 0 ? 1 : -1) : 0,
      faceZ: n === 0 ? -1 : alongX ? 0 : dz >= 0 ? 1 : -1,
      roadAngles: [],
      origin: false,
    };
    plan.pois.push(poi);
    return poi;
  };

  if (site.ocean) {
    if (rng.next() < 0.45) {
      // An islet raised from the highest sea floor among a handful of spots well inside the zone.
      let best: { x: number; z: number; ground: number } | null = null;
      for (let i = 0; i < 12; i++) {
        const a = rng.next() * Math.PI * 2;
        const d = rng.range(20, 150);
        const x = Math.round(ax + Math.cos(a) * d);
        const z = Math.round(az + Math.sin(a) * d);
        if (!inZone(x, z, 22)) continue;
        terrain.sample(x, z);
        if (!best || terrain.ground > best.ground) best = { x, z, ground: terrain.ground };
      }
      if (best) {
        const wreck = rng.next() < 0.5;
        const pad = makePad(best.x, best.z, 6, best.ground < SL - 8 ? 16 : 9, Math.max(SL + 1, best.ground));
        add(wreck ? 'treasure' : 'shrine', best.x, best.z, 6, pad, 7, wreck ? 'wreck' : 'island', 0);
      }
    }
    return plan;
  }

  // ---------------------------------------------------------------- settlement at the anchor
  const origin = site.cx === 0 && site.cz === 0;
  let size: SettlementSize = 'town';
  if (!origin) {
    const roll = rng.next();
    size = HARSH.has(biome) ? (roll < 0.5 ? 'outpost' : 'village') : roll < 0.2 ? 'town' : roll < 0.7 ? 'village' : 'outpost';
    if (size === 'town' && !inZone(ax, az, SETTLEMENTS.town.r)) size = 'village';
    if (size === 'village' && !inZone(ax, az, SETTLEMENTS.village.r)) size = 'outpost';
  }
  const spec = SETTLEMENTS[size];
  terrain.sample(ax, az);
  const townPad = makePad(ax, az, spec.r, 12, Math.max(terrain.ground, SL + 1));
  if (biome === Bi.ALPINE) {
    // Cliff terraces: the northern part of the settlement stands two blocks higher.
    townPad.terraceZ = -1;
    townPad.terraceAt = spec.ring > 0 ? spec.ring + 1 : 15;
  }
  const settlement = add(size, ax, az, spec.r, townPad, spec.r + 1, size, 0);
  settlement.origin = origin;

  // ---------------------------------------------------------------- candidate spots across the zone
  const cands: Candidate[] = [];
  for (let d = 70; d <= PLAN_REACH - 12; d += 26) {
    const count = Math.floor((Math.PI * 2 * d) / 36);
    const phase = rng.next() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const a = phase + (i / count) * Math.PI * 2;
      const x = Math.round(ax + Math.cos(a) * d + rng.range(-8, 8));
      const z = Math.round(az + Math.sin(a) * d + rng.range(-8, 8));
      const roll = rng.next();
      if (zones.siteOf(x, z) !== site) continue;
      cands.push({
        x, z, sampled: false, ground: 0, wet: false, dist: Math.hypot(x - ax, z - az), roll, ringMin: 1, ringMax: 0, ringWet: false,
        inside: 0, outside: Infinity,
      });
    }
  }

  const spread = (c: Candidate): number => {
    let nearest = 140;
    for (const p of plan.pois) nearest = Math.min(nearest, Math.hypot(c.x - p.x, c.z - p.z) - p.radius);
    return nearest + c.roll * 50;
  };

  /**
   * The best-scoring candidate that keeps clear of everything placed so far, lies in the zone and
   * passes `fits`. Three passes relax the rules so that cramped or rugged lands still get their places.
   */
  const place = (r: number, score: (c: Candidate) => number, fits: (c: Candidate, strict: boolean) => boolean): Candidate | null => {
    const scored: Array<{ c: Candidate; s: number }> = [];
    for (const c of cands) {
      const s = score(c);
      if (s > -1e8) scored.push({ c, s });
    }
    scored.sort((p, q) => q.s - p.s || p.c.x - q.c.x || p.c.z - q.c.z);
    for (let pass = 0; pass < 3; pass++) {
      const gap = pass === 0 ? 12 : pass === 1 ? 6 : 2;
      let tested = 0;
      next: for (const { c } of scored) {
        for (const p of plan.pois) {
          if (Math.hypot(c.x - p.x, c.z - p.z) < r + p.radius + gap) continue next;
        }
        if (++tested > 40) break;
        if (!fitsZone(c, pass === 2 ? r * 0.5 : r)) continue;
        if (pass === 2 ? look(c).ground < SL - 2 || c.ground > MAX_GROUND : !fits(c, pass === 0)) continue;
        return c;
      }
    }
    return null;
  };

  /** Dry ground above the waterline that is level to within `maxDelta` blocks (2.5 times that once the search relaxes). */
  const dry = (maxDelta: number) => (c: Candidate, strict: boolean): boolean => {
    if (look(c).wet || c.ground < SL + 1 || c.ground > MAX_GROUND) return false;
    ring(c);
    return !c.ringWet && c.ringMin >= SL && c.ringMax - c.ringMin <= (strict ? maxDelta : maxDelta * 2.5);
  };
  /** The same for the lair's wide footprint: a second ring of samples near its edge. */
  const commanding = (c: Candidate, strict: boolean): boolean => {
    if (!dry(8)(c, strict)) return false;
    let lo = c.ringMin;
    let hi = c.ringMax;
    for (let k = 0; k < 8; k++) {
      terrain.sample(Math.round(c.x + RING_X[k] * 17), Math.round(c.z + RING_Z[k] * 17));
      if (terrain.wet || terrain.ground < SL) return false;
      lo = Math.min(lo, terrain.ground);
      hi = Math.max(hi, terrain.ground);
    }
    return hi - lo <= (strict ? 12 : 30);
  };

  // ---------------------------------------------------------------- Warden lair: far and high
  // The highest of a dozen far spots; if none of them will do, any far spot.
  cands
    .filter((c) => c.dist >= 110)
    .sort((p, q) => q.roll - p.roll || p.x - q.x || p.z - q.z)
    .slice(0, 12)
    .forEach(look);
  const lairAt =
    place(LAIR_RADIUS, (c) => (c.sampled ? c.ground + c.dist * 0.06 + c.roll * 2 : -1e9), commanding) ??
    place(LAIR_RADIUS, (c) => c.dist + c.roll * 20, commanding);
  if (lairAt) {
    const kind = lairKind(biome);
    const pad = makePad(lairAt.x, lairAt.z, LAIR_RADIUS, 10, Math.max(lairAt.ground, kind === 'pit' ? SL + 5 : SL + 1));
    if (kind === 'pit') {
      pad.sinkR = 12.5;
      pad.sink = 3;
    }
    add('boss_lair', lairAt.x, lairAt.z, LAIR_RADIUS, pad, LAIR_RADIUS + 4, kind, 2);
  }

  // ---------------------------------------------------------------- dungeons
  const dungeons = 1 + (rng.next() < 0.55 ? 1 : 0);
  for (let i = 0; i < dungeons; i++) {
    let variant: keyof typeof DUNGEON_RADIUS = rng.next() < 0.55 ? 'sprawl' : 'deep';
    let at = place(DUNGEON_RADIUS[variant], spread, dry(5));
    if (!at && variant === 'sprawl') {
      variant = 'deep';
      at = place(DUNGEON_RADIUS.deep, spread, dry(5));
    }
    if (!at) continue;
    const r = DUNGEON_RADIUS[variant];
    add('dungeon', at.x, at.z, r, makePad(at.x, at.z, 5, 5, Math.max(at.ground, SL + 1)), r + 1, variant, 1);
  }

  // ---------------------------------------------------------------- minor places, chosen by biome
  const weights = minorWeights(biome);
  const used = new Array<number>(MINOR_TYPES.length).fill(0);
  const minors = rng.int(4, 7);
  for (let i = 0; i < minors; i++) {
    let total = 0;
    for (let k = 0; k < weights.length; k++) total += used[k] < 2 ? (weights[k] as number) / (1 + used[k] * 2) : 0;
    let pick = rng.next() * total;
    let k = 0;
    for (; k < weights.length - 1; k++) {
      pick -= used[k] < 2 ? (weights[k] as number) / (1 + used[k] * 2) : 0;
      if (pick < 0) break;
    }
    const type = MINOR_TYPES[k] as MinorType;
    used[k]++;
    const m = MINOR[type];
    // The starting land keeps its hostile camps well away from the first town.
    const score = type === 'camp' && origin ? (c: Candidate) => (c.dist < 120 ? -1e9 : spread(c)) : spread;
    if (type === 'treasure') {
      const islet = rng.next() < 0.5 ? place(m.r, (c) => (c.sampled && c.wet && c.ground >= SL - 6 ? spread(c) : -1e9), () => true) : null;
      if (islet && islet.wet) {
        add(type, islet.x, islet.z, m.r, makePad(islet.x, islet.z, 4, 9, SL + 1), m.reach, 'islet', 0);
        continue;
      }
      const dell = place(m.r, score, (c, strict) => look(c).ground >= SL + 5 && dry(4)(c, strict));
      // A hollow: the pad is a small dell sunk below the ground around it.
      if (dell) add(type, dell.x, dell.z, m.r, makePad(dell.x, dell.z, m.padR, m.blend, Math.max(dell.ground - 3, SL + 1)), m.reach, 'hollow', 0);
      continue;
    }
    const at = place(m.r, score, dry(4));
    if (!at) continue;
    const variant = type === 'ruin' ? (rng.next() < 0.5 ? 'cellar' : 'walls') : type;
    add(type, at.x, at.z, m.r, makePad(at.x, at.z, m.padR, m.blend, Math.max(at.ground, SL + 1)), m.reach, variant, 0);
  }

  // ---------------------------------------------------------------- waystones along the way
  const far = plan.pois.slice(1).sort((p, q) => Math.hypot(q.x - ax, q.z - az) - Math.hypot(p.x - ax, p.z - az) || p.x - q.x);
  const waystones = 1 + (rng.next() < 0.5 ? 1 : 0);
  for (let i = 0; i < waystones && i < far.length; i++) {
    const target = far[i === 0 ? 0 : Math.min(far.length - 1, 2)] as PlannedPoi;
    const mx = (ax + target.x) / 2;
    const mz = (az + target.z) / 2;
    const at = place(4, (c) => -Math.hypot(c.x - mx, c.z - mz), dry(3));
    if (at) add('waystone', at.x, at.z, 4, makePad(at.x, at.z, 4, 4, Math.max(at.ground, SL + 1)), 5, 'waystone', 0);
  }

  // ---------------------------------------------------------------- roads
  /** A road from `from` blocks out to at most `to` blocks along an angle, stopping short of water. */
  const road = (x: number, z: number, angle: number, from: number, to: number): void => {
    const cx = Math.cos(angle);
    const cz = Math.sin(angle);
    let end = from;
    for (let d = from + 6; d <= to; d += 6) {
      terrain.sample(Math.round(x + cx * d), Math.round(z + cz * d));
      if (terrain.wet || terrain.ground < SL) break;
      end = d;
    }
    if (end - from < 6) return;
    plan.roads.push({ x1: x + cx * from, z1: z + cz * from, x2: x + cx * end, z2: z + cz * end, hw: 1.3, block: B.PATH });
  };

  const order: Record<string, number> = { boss_lair: 0, dungeon: 1, waystone: 2 };
  const targets = plan.pois.slice(1).sort((p, q) => (order[p.type] ?? 3) - (order[q.type] ?? 3) || p.x - q.x || p.z - q.z);
  for (const t of targets) {
    if (settlement.roadAngles.length >= spec.roads) break;
    const a = Math.atan2(t.z - az, t.x - ax);
    if (settlement.roadAngles.some((b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 0.8)) continue;
    settlement.roadAngles.push(a);
    const dist = Math.hypot(t.x - ax, t.z - az);
    road(ax, az, a, spec.r - 2, Math.min(spec.r + 36, dist - t.radius - 2, POI_REACH - 8));
  }
  for (let k = 0; settlement.roadAngles.length < 2; k++) {
    const a = site.roll * Math.PI * 2 + k * 2.2;
    if (!settlement.roadAngles.some((b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 0.8)) settlement.roadAngles.push(a);
  }
  for (const p of plan.pois) {
    // An approach path leads from the lair's entrance towards the settlement.
    if (p.type !== 'boss_lair') continue;
    const ex = p.x + p.faceX * (LAIR_RADIUS - 5);
    const ez = p.z + p.faceZ * (LAIR_RADIUS - 5);
    road(ex, ez, Math.atan2(az - ez, ax - ex), 0, 30);
  }
  return plan;
}
