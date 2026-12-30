import { hash2 } from '../../../core/rng';
import { B } from '../../../content/blocks';
import { Blueprint, Frame } from './blueprint';
import { LAIR_RADIUS, padTop } from './plan';
import { type Masonry, masonryOf } from './styles';
import type { PlannedPoi } from './types';

/** Radius of the fighting floor of the round arenas. */
const ARENA = 14;
/** Half-size of the ruined hall's interior. */
const HALL = 13;

/**
 * A Warden's lair: an arena at least 24 blocks across with the summoning altar at its centre, the
 * land's beacon on a raised dais at the far end and braziers around it. The frame's v axis runs
 * from the entrance (which faces the settlement) to the dais.
 */
export function buildLair(poi: PlannedPoi): Blueprint {
  const pad = poi.pad;
  const base = pad.y;
  const reach = poi.reach;
  const bp = new Blueprint(poi.x - reach, base - 5, poi.z - reach, reach * 2 + 1, 22, reach * 2 + 1);
  const f = new Frame(bp, poi.x, base, poi.z, -poi.faceX, -poi.faceZ);
  const m = masonryOf(poi.biome);
  const roll = (u: number, v: number): number => hash2(poi.seed, u, v) % 100;
  const brick = (u: number, v: number, id: number): number => (roll(u, v) < 22 ? m.worn : id);

  // Nothing overhangs the arena.
  for (let v = -LAIR_RADIUS; v <= LAIR_RADIUS; v++) {
    for (let u = -LAIR_RADIUS; u <= LAIR_RADIUS; u++) {
      if (u * u + v * v > LAIR_RADIUS * LAIR_RADIUS) continue;
      const g = padTop(pad, f.x(u, v), f.z(u, v)) - base;
      f.fill(u, g + 1, v, u, 14, v, B.AIR);
    }
  }

  const floor = padTop(pad, poi.x, poi.z) - base;
  if (poi.variant === 'hall') hall(f, m, roll, brick);
  else if (poi.variant === 'pit') pit(f, poi, m, brick);
  else ring(f, m, roll, brick);

  f.fill(-1, floor, -1, 1, floor, 1, m.floor);
  f.feature('boss', 0, floor + 1, 0, B.BOSS_ALTAR, '');
  f.mark('entrance', 0, 1, -(poi.variant === 'hall' ? HALL + 3 : ARENA + 4));
  return bp;
}

/** The beacon's dais: a platform two blocks high with a step in front, its near edge at `v`. */
function dais(f: Frame, m: Masonry, v: number, hw: number): void {
  f.fill(-hw, 0, v - 1, hw, 0, v + 4, m.floor);
  f.fill(-hw, 1, v - 1, hw, 1, v - 1, m.wall);
  f.fill(-hw, 1, v, hw, 2, v + 4, m.wall);
  f.fill(-hw, 3, v + 4, -hw, 4, v + 4, m.wall);
  f.fill(hw, 3, v + 4, hw, 4, v + 4, m.wall);
  f.set(0, 3, v + 2, B.BEACON_UNLIT);
}

function brazier(f: Frame, m: Masonry, u: number, dy: number, v: number): void {
  f.set(u, dy, v, m.wall);
  f.set(u, dy + 1, v, B.BRAZIER);
}

/** A ring of standing stones around a grassy circle with a paved rim. */
function ring(f: Frame, m: Masonry, roll: (u: number, v: number) => number, brick: (u: number, v: number, id: number) => number): void {
  for (let v = -ARENA - 1; v <= ARENA + 1; v++) {
    for (let u = -ARENA - 1; u <= ARENA + 1; u++) {
      const d = Math.hypot(u, v);
      if (d > ARENA + 0.5) continue;
      if (d > ARENA - 2.5 || roll(u, v) < 14) f.set(u, 0, v, brick(u, v, m.floor));
    }
  }
  const tops: Array<[number, number, number]> = [];
  for (let k = 0; k < 16; k++) {
    const a = ((k + 0.5) / 16) * Math.PI * 2;
    const su = Math.cos(a) * (ARENA + 1.2);
    const sv = Math.sin(a) * (ARENA + 1.2);
    // Every other pair of stones carries a lintel, so both stand five blocks tall.
    const paired = (k >> 1) % 2 === 0;
    const height = paired ? 5 : 3 + (roll(k, 77) % 4);
    for (let v = Math.floor(sv - 1); v <= Math.ceil(sv + 1); v++) {
      for (let u = Math.floor(su - 1); u <= Math.ceil(su + 1); u++) {
        if (Math.hypot(u - su, v - sv) <= 0.95) f.fill(u, 1, v, u, height, v, m.rock);
      }
    }
    tops.push([Math.round(su), Math.round(sv), paired ? 1 : 0]);
  }
  for (let k = 0; k < 16; k += 2) {
    const p = tops[k] as [number, number, number];
    const q = tops[k + 1] as [number, number, number];
    if (p[2] === 0) continue;
    for (let i = 0; i <= 8; i++) f.set(Math.round(p[0] + ((q[0] - p[0]) * i) / 8), 6, Math.round(p[1] + ((q[1] - p[1]) * i) / 8), m.rock);
  }
  for (const u of [-8, 8]) for (const v of [-9, 8]) brazier(f, m, u, 1, v);
  dais(f, m, 11, 2);
}

/** A sunken amphitheatre: three tiers step down to the floor, pillars with fires stand on the rim. */
function pit(f: Frame, poi: PlannedPoi, m: Masonry, brick: (u: number, v: number, id: number) => number): void {
  const pad = poi.pad;
  for (let v = -ARENA - 3; v <= ARENA + 3; v++) {
    for (let u = -ARENA - 3; u <= ARENA + 3; u++) {
      if (Math.hypot(u, v) > ARENA + 2.5) continue;
      f.set(u, padTop(pad, f.x(u, v), f.z(u, v)) - pad.y, v, brick(u, v, m.floor));
    }
  }
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2;
    const u = Math.round(Math.cos(a) * (ARENA + 3.5));
    const v = Math.round(Math.sin(a) * (ARENA + 3.5));
    f.fill(u, 1, v, u, 3, v, m.wall);
    f.set(u, 4, v, k % 2 === 0 ? B.BRAZIER : m.rock);
  }
  for (const u of [-6, 6]) for (const v of [-6, 6]) brazier(f, m, u, 1 - pad.sink, v);
  dais(f, m, ARENA + 3, 2);
}

/** A ruined hall open to the sky: broken walls around a paved floor, the dais in an apse behind it. */
function hall(f: Frame, m: Masonry, roll: (u: number, v: number) => number, brick: (u: number, v: number, id: number) => number): void {
  const w = HALL + 1;
  for (let v = -w; v <= w; v++) {
    for (let u = -w; u <= w; u++) {
      f.set(u, 0, v, brick(u, v, m.floor));
      const edge = Math.abs(u) === w || Math.abs(v) === w;
      if (!edge) continue;
      const corner = Math.abs(u) === w && Math.abs(v) === w;
      const gate = v === -w && Math.abs(u) <= 2;
      const apse = v === w && Math.abs(u) <= 3;
      if (gate || apse) continue;
      const post = (v === -w && Math.abs(u) === 3) || (v === w && Math.abs(u) === 4);
      const r = roll(u * 3 + 1, v * 5 + 2);
      const height = corner ? 7 : post ? 6 : r < 12 ? 0 : 1 + (r % 6);
      for (let dy = 1; dy <= height; dy++) f.set(u, dy, v, dy === height && r % 3 === 0 ? m.worn : m.wall);
    }
  }
  // Wall piers break up the long sides without narrowing the floor below 24 blocks.
  for (const u of [-HALL, HALL]) {
    for (const v of [-9, -3, 3, 9]) f.fill(u, 1, v, u, 3 + (roll(u, v) % 4), v, m.wall);
  }
  for (const u of [-HALL + 1, HALL - 1]) for (const v of [-HALL + 1, HALL - 1]) brazier(f, m, u, 1, v);
  dais(f, m, w + 1, 3);
  for (let v = w + 1; v <= w + 5; v++) {
    for (const u of [-4, 4]) f.fill(u, 1, v, u, 3 + (roll(u, v) % 4), v, m.wall);
  }
  for (let u = -4; u <= 4; u++) f.fill(u, 1, w + 6, u, 3 + (roll(u, w) % 4), w + 6, m.wall);
}
