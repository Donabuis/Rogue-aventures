import { hash2, hash3 } from '../../../core/rng';
import { B } from '../../../content/blocks';
import { Bi } from '../biomes';
import { Blueprint, Frame } from './blueprint';
import { type Masonry, campCreature, deepCreature, masonryOf } from './styles';
import type { PlannedPoi } from './types';

/**
 * The small places of a land: camps, ruins, shrines, watchtowers, standing stones, treasure
 * caches, mines, groves and wayside waystones. Each is built in a frame centred on the place,
 * whose v axis points away from the land's settlement (so entrances at negative v face it).
 */
export function buildMinor(poi: PlannedPoi): Blueprint {
  const base = poi.pad.y;
  const reach = poi.reach;
  const bp = new Blueprint(poi.x - reach, base - 13, poi.z - reach, reach * 2 + 1, 30, reach * 2 + 1);
  const f = new Frame(bp, poi.x, base, poi.z, -poi.faceX, -poi.faceZ);
  const m = masonryOf(poi.biome);
  const roll = (u: number, v: number): number => hash2(poi.seed, u, v) % 100;
  const clear = (r: number, height: number): void => {
    for (let v = -r; v <= r; v++) {
      for (let u = -r; u <= r; u++) if (u * u + v * v <= r * r + 1) f.fill(u, 1, v, u, height, v, B.AIR);
    }
  };
  switch (poi.type) {
    case 'camp':
      clear(8, 5);
      camp(f, poi, roll);
      break;
    case 'ruin':
      clear(8, 6);
      ruin(f, poi, m, roll);
      break;
    case 'shrine':
      clear(4, 6);
      shrine(f, m);
      break;
    case 'tower':
      clear(4, 14);
      tower(f, poi, m, roll);
      break;
    case 'landmark':
      clear(8, 7);
      stones(f, m, roll);
      break;
    case 'treasure':
      if (poi.variant === 'wreck') {
        clear(5, 7);
        wreck(f);
      } else {
        cache(f, poi, m);
      }
      break;
    case 'mine':
      mine(f, poi, roll);
      break;
    case 'grove':
      clear(8, 9);
      grove(f, poi, m, roll);
      break;
    default:
      clear(3, 5);
      f.fill(-1, 0, -1, 1, 0, 1, m.floor);
      f.feature('waystone', 0, 1, 0, B.WAYSTONE);
      for (const u of [-2, 2]) {
        f.fill(u, 1, 0, u, 2, 0, m.wall);
        f.set(u, 3, 0, B.LANTERN);
      }
      break;
  }
  return bp;
}

const CLOTHS = [B.CLOTH_WHITE, B.CLOTH_RED, B.CLOTH_YELLOW, B.CLOTH_BLUE];

/** Tents around a campfire, with supplies, a chest and the creatures that hold the camp. */
function camp(f: Frame, poi: PlannedPoi, roll: (u: number, v: number) => number): void {
  f.set(0, 0, 0, B.COBBLESTONE);
  f.set(0, 1, 0, B.CAMPFIRE);
  const cloth = CLOTHS[poi.seed % CLOTHS.length] as number;
  // Three tents open towards the fire; the side facing the settlement is the way in.
  for (const [du, dv] of [[1, 0], [-1, 0], [0, 1]] as const) {
    const ix = f.x(du, dv) - f.ox;
    const iz = f.z(du, dv) - f.oz;
    const t = new Frame(f.bp, f.ox + ix * 3, f.oy, f.oz + iz * 3, ix, iz);
    for (let v = 0; v <= 3; v++) {
      t.set(-1, 1, v, cloth);
      t.set(1, 1, v, cloth);
      t.set(0, 2, v, cloth);
    }
    t.set(0, 1, 3, cloth);
    t.set(0, 1, 2, B.HAY_BALE);
  }
  f.set(3, 1, 3, B.CRATE);
  f.fill(4, 1, 3, 4, 2, 3, B.CRATE);
  f.set(3, 1, 4, B.CRATE);
  f.feature('chest', -3, 1, 3, B.TREASURE_CHEST, 'chest:common');
  f.set(4, 1, -4, B.TORCH);
  f.set(-4, 1, -4, B.TORCH);
  f.mark('spawner', 2, 1, -2, campCreature(poi.biome, poi.seed >>> 4), 3 + (roll(1, 1) % 2));
  f.mark('spawner', -2, 1, -3, campCreature(poi.biome, poi.seed >>> 9), 2);
}

/** Broken walls around a rune stone; the cellar variant hides a chest under the floor. */
function ruin(f: Frame, poi: PlannedPoi, m: Masonry, roll: (u: number, v: number) => number): void {
  const old = (u: number, v: number): number => {
    const r = roll(u + 40, v + 40);
    return r < 30 ? B.MOSSY_BRICKS : r < 55 ? B.CRACKED_BRICKS : m.wall;
  };
  for (let v = -4; v <= 4; v++) {
    for (let u = -5; u <= 5; u++) {
      if (roll(u, v) < 45) f.set(u, 0, v, old(u, v));
      const edge = Math.abs(u) === 5 || Math.abs(v) === 4;
      if (!edge || (v === -4 && Math.abs(u) <= 1)) continue;
      const corner = Math.abs(u) === 5 && Math.abs(v) === 4;
      const r = roll(u * 3, v * 7);
      const height = corner ? 4 + (r % 2) : r < 25 ? 0 : 1 + (r % 4);
      for (let dy = 1; dy <= height; dy++) f.set(u, dy, v, old(u + dy, v - dy));
    }
  }
  // A toppled column lies across the floor.
  for (let u = -3; u <= -1; u++) f.set(u, 1, 2, B.CRACKED_BRICKS);
  f.fill(3, 1, -2, 3, 3, -2, m.wall);
  f.set(2, 0, 1, m.floor);
  f.feature('lore', 2, 1, 1, B.RUNE_STONE, 'rune');
  f.mark('spawner', -2, 1, -1, roll(9, 9) < 50 ? '' : campCreature(poi.biome, poi.seed >>> 5), 2);
  if (poi.variant !== 'cellar') return;
  for (let dy = -6; dy <= -1; dy++) {
    for (let v = -1; v <= 4; v++) {
      for (let u = -3; u <= 3; u++) f.set(u, dy, v, old(u + dy, v));
    }
  }
  f.fill(-2, -5, 0, 2, -2, 3, B.AIR);
  f.fill(-2, -5, 0, -2, 1, 0, B.LADDER);
  f.set(-2, 2, 0, B.AIR);
  f.feature('chest', 2, -5, 3, B.TREASURE_CHEST, 'chest:rare');
  f.set(2, -5, 0, m.light);
  f.set(0, -5, 3, B.CRATE);
}

/** A shrine block on a paved plinth under a four-post canopy. */
function shrine(f: Frame, m: Masonry): void {
  f.fill(-2, 0, -2, 2, 0, 2, m.floor);
  for (const u of [-2, 2]) for (const v of [-2, 2]) f.fill(u, 1, v, u, 3, v, m.wall);
  f.fill(-2, 4, -2, 2, 4, 2, B.ROOF_BLUE);
  f.fill(-1, 5, -1, 1, 5, 1, B.ROOF_BLUE);
  f.feature('station', 0, 1, 0, B.SHRINE, 'shrine');
}

/** A watchtower: a ladder inside climbs to a walled platform with a chest. */
function tower(f: Frame, poi: PlannedPoi, m: Masonry, roll: (u: number, v: number) => number): void {
  const top = 11;
  f.fill(-2, 0, -2, 2, 0, 2, m.floor);
  for (let dy = 1; dy < top; dy++) {
    for (let v = -2; v <= 2; v++) {
      for (let u = -2; u <= 2; u++) {
        if (Math.abs(u) === 2 || Math.abs(v) === 2) f.set(u, dy, v, roll(u * 5 + dy, v * 3 - dy) < 18 ? m.worn : m.wall);
      }
    }
  }
  f.fill(0, 1, -2, 0, 2, -2, B.AIR);
  f.bp.doors.push({ x: f.x(0, -2), y: f.oy + 1, z: f.z(0, -2), outX: poi.faceX, outZ: poi.faceZ });
  for (const dy of [5, 8]) {
    f.set(-2, dy, 0, B.AIR);
    f.set(2, dy, 0, B.AIR);
  }
  f.fill(-3, top, -3, 3, top, 3, m.floor);
  for (let v = -3; v <= 3; v++) {
    for (let u = -3; u <= 3; u++) {
      const edge = Math.abs(u) === 3 || Math.abs(v) === 3;
      if (edge && (Math.abs(u) === 3 && Math.abs(v) === 3 ? true : (u + v) % 2 === 0)) f.set(u, top + 1, v, m.wall);
    }
  }
  f.fill(0, 1, 1, 0, top + 1, 1, B.LADDER);
  f.set(-1, 1, -1, B.TORCH);
  f.set(2, top + 1, 2, B.LANTERN);
  f.feature('chest', -2, top + 1, -2, B.TREASURE_CHEST, roll(3, 3) < 40 ? 'chest:rare' : 'chest:common');
}

/** A circle of menhirs around a rune stone. */
function stones(f: Frame, m: Masonry, roll: (u: number, v: number) => number): void {
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + 0.3;
    const u = Math.round(Math.cos(a) * 6);
    const v = Math.round(Math.sin(a) * 6);
    const height = 2 + (roll(k, 5) % 4);
    f.fill(u, 1, v, u, height, v, m.rock);
    if (roll(k, 6) < 40) f.set(u + Math.sign(-u), 1, v, m.rock);
  }
  f.fill(-1, 0, -1, 1, 0, 1, m.floor);
  f.feature('lore', 0, 1, 0, B.RUNE_STONE, 'rune');
}

/** A chest hidden in a dell among boulders, or on an islet beside a drowned tree. */
function cache(f: Frame, poi: PlannedPoi, m: Masonry): void {
  f.fill(0, 1, 0, 0, 3, 0, B.AIR);
  f.feature('chest', 0, 1, 0, B.TREASURE_CHEST, 'chest:rare');
  if (poi.variant === 'islet') {
    f.fill(2, 1, -1, 2, 4, -1, B.DEAD_LOG);
    f.set(1, 4, -1, B.DEAD_LOG);
    f.set(-2, 1, 1, m.rock);
    return;
  }
  f.set(1, 1, 1, m.rock);
  f.fill(-1, 1, 1, -1, 2, 1, m.rock);
  f.set(-1, 1, 0, m.rock);
  f.set(1, 1, -1, B.MOSSY_BRICKS);
}

/** The ribs and mast of a ship broken on an islet, its strongbox still aboard. */
function wreck(f: Frame): void {
  f.fill(-4, 1, 0, 4, 1, 0, B.PLANKS_DARK);
  for (const u of [-3, -1, 1, 3]) {
    for (const v of [-1, 1]) {
      f.set(u, 1, v, B.PLANKS_DARK);
      if (u !== 3) f.fill(u, 2, v * 2, u, 3, v * 2, B.PLANKS_DARK);
    }
  }
  f.fill(0, 2, 0, 0, 6, 0, B.OAK_LOG);
  f.fill(-1, 5, 0, 1, 5, 0, B.CLOTH_WHITE);
  f.set(0, 5, 0, B.OAK_LOG);
  f.set(-2, 1, 1, B.CRATE);
  f.feature('chest', 2, 1, -1, B.TREASURE_CHEST, 'chest:rare');
}

/** Timber-framed steps down to a gallery whose walls are studded with ore. */
function mine(f: Frame, poi: PlannedPoi, roll: (u: number, v: number) => number): void {
  const rich = poi.level >= 12;
  const rock = (x: number, y: number, z: number): number => {
    const r = hash3(poi.seed, x, y, z) % 100;
    if (r >= 26) return B.STONE;
    return r < 9 ? B.COAL_ORE : r < 17 ? B.COPPER_ORE : r < 23 ? B.IRON_ORE : rich ? B.GOLD_ORE : B.SILVER_ORE;
  };
  const lined = (u: number, dy: number, v: number, id: number): void => f.set(u, dy, v, id === 0 ? rock(f.x(u, v), f.oy + dy, f.z(u, v)) : id);
  f.fill(-2, 1, -2, 2, 4, 0, B.AIR);
  for (let k = 1; k <= 8; k++) {
    const frame = k % 2 === 0;
    for (let u = -2; u <= 2; u++) {
      for (let dy = -k; dy <= -k + 4; dy++) {
        const shell = Math.abs(u) === 2 || dy === -k || dy === -k + 4;
        if (!shell) f.set(u, dy, k, B.AIR);
        else if (frame && dy > -k) f.set(u, dy, k, B.OAK_LOG);
        else if (dy <= 0) lined(u, dy, k, dy === -k ? B.COBBLESTONE : 0);
        else f.set(u, dy, k, B.AIR);
      }
    }
  }
  // The gallery's shell also closes the rock beside the foot of the steps (v = 8), outside their own lining.
  for (let dy = -9; dy <= -4; dy++) {
    for (let v = 8; v <= 17; v++) {
      for (let u = -5; u <= 5; u++) {
        if (v === 8 && Math.abs(u) <= 2) continue;
        const inside = Math.abs(u) <= 4 && v >= 9 && v <= 16 && dy >= -8 && dy <= -5;
        if (inside) f.set(u, dy, v, B.AIR);
        else lined(u, dy, v, dy === -9 ? B.COBBLESTONE : 0);
      }
    }
  }
  for (const v of [11, 14]) {
    for (const u of [-2, 2]) f.fill(u, -8, v, u, -5, v, B.OAK_LOG);
  }
  f.set(-4, -8, 9, B.TORCH);
  f.set(4, -8, 16, B.TORCH);
  f.set(3, -8, 16, B.CRATE);
  f.fill(-4, -8, 16, -4, -7, 16, B.CRATE);
  f.feature('chest', 0, -8, 16, B.TREASURE_CHEST, 'chest:common');
  f.mark('spawner', 0, -8, 12, roll(2, 2) < 50 ? '' : deepCreature(poi.seed >>> 6), 2 + (roll(4, 4) % 2));
  f.mark('entrance', 0, 1, -1);
}

const GROVES: Record<number, [log: number, leaves: number, herb: number]> = {
  [Bi.MEADOW]: [B.BIRCH_LOG, B.BLOSSOM_LEAVES, B.SUNLEAF],
  [Bi.FOREST]: [B.BIRCH_LOG, B.BLOSSOM_LEAVES, B.MOONPETAL],
  [Bi.PINEWOOD]: [B.PINE_LOG, B.PINE_LEAVES, B.MOONPETAL],
  [Bi.SAVANNA]: [B.OAK_LOG, B.AUTUMN_LEAVES, B.SUNLEAF],
  [Bi.JUNGLE]: [B.JUNGLE_LOG, B.JUNGLE_LEAVES, B.MOONPETAL],
  [Bi.BOG]: [B.DEAD_LOG, B.OAK_LEAVES, B.MOONPETAL],
  [Bi.SPOREWOOD]: [B.SHROOM_STEM, B.SHROOM_CAP_BLUE, B.SPORE_BLOOM],
};

/** A ring of trees around a garden of the land's rare herb. */
function grove(f: Frame, poi: PlannedPoi, m: Masonry, roll: (u: number, v: number) => number): void {
  const [log, leaves, herb] = GROVES[poi.biome] ?? (GROVES[Bi.FOREST] as [number, number, number]);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.5;
    const tu = Math.round(Math.cos(a) * 6);
    const tv = Math.round(Math.sin(a) * 6);
    const height = 4 + (roll(k, 1) % 2);
    for (let dy = -2; dy <= 2; dy++) {
      for (let dv = -2; dv <= 2; dv++) {
        for (let du = -2; du <= 2; du++) {
          if (du * du + dv * dv + dy * dy * 1.6 <= 5.2 && roll(tu + du + dy * 9, tv + dv) < 88) f.set(tu + du, height + 1 + dy, tv + dv, leaves);
        }
      }
    }
    f.fill(tu, 1, tv, tu, height, tv, log);
  }
  for (let v = -3; v <= 3; v++) {
    for (let u = -3; u <= 3; u++) {
      if (u * u + v * v <= 10 && (u !== 0 || v !== 0) && roll(u, v) < 62) f.set(u, 1, v, herb);
    }
  }
  f.set(0, 1, 0, m.rock);
  f.set(0, 2, 0, B.CRYSTAL_LAMP);
}
