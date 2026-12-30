import { Rng } from '../../../core/rng';
import { B } from '../../../content/blocks';
import { Blueprint, Frame } from './blueprint';
import { SETTLEMENTS, padTop } from './plan';
import { type Style, styleOf } from './styles';
import type { PlannedPoi, SettlementSize } from './types';

export type BuildingRole = 'home' | 'smithy' | 'workshop' | 'apothecary' | 'inn' | 'store' | 'hall' | 'stable' | 'farm';

/** NPC roles a settlement can hold. The starting town has all of them. */
export const NPC_ROLES = ['vendor', 'smith', 'alchemist', 'cook', 'trainer', 'questgiver', 'stablemaster', 'guard', 'villager'] as const;

/** Interact ids of the crafting stations found in settlements; the starting town has all six. */
export const STATION_KINDS = ['forge', 'anvil', 'workbench', 'loom', 'alchemy', 'cooking'] as const;

interface Lot {
  role: BuildingRole;
  /** Door cell (the origin of the building's frame) and the direction from it into the building. */
  x: number;
  z: number;
  ix: number;
  iz: number;
  hw: number;
  depth: number;
  round: boolean;
  /** Ground level under the building. */
  baseY: number;
  inner: boolean;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Rectangular footprints by role: half-width and depth of the outer walls. */
const RECT: Record<BuildingRole, [hw: number, depth: number]> = {
  home: [3, 7], smithy: [4, 7], workshop: [4, 7], apothecary: [4, 7], inn: [4, 9], store: [4, 7], hall: [5, 9], stable: [4, 8], farm: [3, 7],
};
/** Wall radius of round buildings by role. */
const ROUND: Partial<Record<BuildingRole, number>> = { home: 3, smithy: 4, workshop: 4, apothecary: 4, inn: 5, store: 4, hall: 5 };

const NPC_OF: Partial<Record<BuildingRole, string>> = {
  smithy: 'smith', workshop: 'villager', apothecary: 'alchemist', inn: 'cook', store: 'vendor', hall: 'trainer', stable: 'stablemaster',
};

interface Item {
  id: number;
  tall?: number;
  /** Station interact id, or 'bed'. */
  mark?: string;
}

const TABLE: Item = { id: B.PLANKS_PINE };
const BED: Item = { id: B.BED, mark: 'bed' };
const SHELF: Item = { id: B.BOOKSHELF, tall: 2 };
const CRATE: Item = { id: B.CRATE };
const CHEST: Item = { id: B.CHEST };

const FURNITURE: Record<Exclude<BuildingRole, 'stable' | 'farm'>, Item[]> = {
  home: [BED, CHEST, TABLE, SHELF, BED, CRATE],
  smithy: [{ id: B.FORGE, mark: 'forge' }, { id: B.ANVIL, mark: 'anvil' }, CRATE, { id: B.IRON_BLOCK }, CHEST, BED],
  workshop: [{ id: B.WORKBENCH, mark: 'workbench' }, { id: B.LOOM, mark: 'loom' }, CRATE, TABLE, CHEST, BED, { id: B.CRATE, tall: 2 }],
  apothecary: [{ id: B.ALCHEMY_TABLE, mark: 'alchemy' }, SHELF, SHELF, TABLE, SHELF, CRATE, BED],
  inn: [{ id: B.COOKING_POT, mark: 'cooking' }, TABLE, BED, BED, TABLE, BED, CRATE, BED, TABLE],
  store: [{ id: B.CRATE, tall: 2 }, CRATE, SHELF, CHEST, CRATE, { id: B.HAY_BALE }, BED],
  hall: [SHELF, { id: B.HAY_BALE, tall: 2 }, { id: B.HAY_BALE, tall: 2 }, CHEST, { id: B.IRON_BLOCK }, BED, { id: B.HAY_BALE, tall: 2 }],
};

const AWNINGS = [B.CLOTH_RED, B.CLOTH_BLUE, B.CLOTH_YELLOW, B.CLOTH_WHITE];

function roles(size: SettlementSize, rng: Rng): BuildingRole[] {
  if (size === 'town') {
    const homes = rng.int(5, 7);
    return ['store', 'hall', 'inn', 'stable', 'smithy', 'workshop', 'apothecary', ...new Array<BuildingRole>(homes).fill('home')];
  }
  const extras = rng.shuffle<BuildingRole>(['workshop', 'apothecary', 'stable', 'hall', 'smithy']);
  if (size === 'village') {
    return ['store', 'inn', extras[0] as BuildingRole, 'smithy', extras[1] === 'smithy' ? 'workshop' : (extras[1] as BuildingRole),
      ...new Array<BuildingRole>(rng.int(3, 5)).fill('home')];
  }
  return ['store', 'inn', extras[0] === 'hall' ? 'smithy' : (extras[0] as BuildingRole), ...new Array<BuildingRole>(rng.int(3, 4)).fill('home')];
}

/**
 * A settlement: a paved plaza with the waystone, notice board and well, roads leaving it towards
 * the land's other places, a ring of houses facing the plaza and (in villages and towns) a second
 * ring facing a ring road, each built in the biome's style and furnished for its purpose.
 */
export function buildSettlement(poi: PlannedPoi): Blueprint {
  const size = poi.variant as SettlementSize;
  const spec = SETTLEMENTS[size];
  const st = styleOf(poi.biome);
  const pad = poi.pad;
  const rng = new Rng(poi.seed);
  const R = spec.r;
  const cx = poi.x;
  const cz = poi.z;
  const bp = new Blueprint(cx - R - 1, pad.y - 2, cz - R - 1, R * 2 + 3, 28, R * 2 + 3);
  const top = (x: number, z: number): number => padTop(pad, x, z);

  /** Repaint the ground of a column inside the settlement and clear what grows on it. */
  const pave = (x: number, z: number, id: number): void => {
    const y = top(x, z);
    bp.set(x, y, z, id);
    bp.set(x, y + 1, z, B.AIR);
    bp.set(x, y + 2, z, B.AIR);
  };
  const strip = (x1: number, z1: number, x2: number, z2: number, hw: number, id: number): void => {
    const ex = x2 - x1;
    const ez = z2 - z1;
    const len2 = ex * ex + ez * ez || 1;
    for (let z = Math.floor(Math.min(z1, z2) - hw); z <= Math.ceil(Math.max(z1, z2) + hw); z++) {
      for (let x = Math.floor(Math.min(x1, x2) - hw); x <= Math.ceil(Math.max(x1, x2) + hw); x++) {
        if (Math.hypot(x - cx, z - cz) > R) continue;
        const t = Math.max(0, Math.min(1, ((x - x1) * ex + (z - z1) * ez) / len2));
        if (Math.hypot(x - x1 - ex * t, z - z1 - ez * t) <= hw) pave(x, z, id);
      }
    }
  };

  // ---------------------------------------------------------------- plaza and roads
  for (let dz = -spec.plaza; dz <= spec.plaza; dz++) {
    for (let dx = -spec.plaza; dx <= spec.plaza; dx++) {
      if (dx * dx + dz * dz <= spec.plaza * spec.plaza + 1) pave(cx + dx, cz + dz, st.plaza);
    }
  }
  if (spec.ring > 0) {
    for (let dz = -spec.ring - 2; dz <= spec.ring + 2; dz++) {
      for (let dx = -spec.ring - 2; dx <= spec.ring + 2; dx++) {
        if (Math.abs(Math.hypot(dx, dz) - spec.ring) <= 1) pave(cx + dx, cz + dz, B.PATH);
      }
    }
  }
  for (const a of poi.roadAngles) strip(cx + Math.cos(a) * spec.plaza, cz + Math.sin(a) * spec.plaza, cx + Math.cos(a) * R, cz + Math.sin(a) * R, 1.3, B.PATH);

  // ---------------------------------------------------------------- lots
  const lots: Lot[] = [];
  const nearSpoke = (lot: Lot): boolean => {
    for (const a of poi.roadAngles) {
      for (let d = 0; d <= R; d++) {
        const x = cx + Math.cos(a) * d;
        const z = cz + Math.sin(a) * d;
        if (x >= lot.minX - 2.5 && x <= lot.maxX + 2.5 && z >= lot.minZ - 2.5 && z <= lot.maxZ + 2.5) return true;
      }
    }
    return false;
  };
  const tryLot = (role: BuildingRole, angle: number, inner: boolean): Lot | null => {
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const alongX = Math.abs(ca) >= Math.abs(sa);
    const ix = alongX ? (ca > 0 ? -1 : 1) : 0;
    const iz = alongX ? 0 : sa > 0 ? -1 : 1;
    const round = st.shape === 'round' && ROUND[role] !== undefined;
    const hw = round ? (ROUND[role] as number) : RECT[role][0];
    const depth = round ? hw * 2 + 1 : RECT[role][1];
    const stilt = role === 'stable' || role === 'farm' ? 0 : st.stilt;
    const ext = hw + 1;
    const front = Math.min(-(stilt + 2), round ? hw - ext : 0);
    const back = round ? hw + ext : depth;
    const lo = inner ? spec.plaza + 2 : spec.ring + 2;
    const hi = inner && spec.ring > 0 ? spec.ring - 2 : R - 1;
    for (let rho = lo + 2; rho <= hi; rho++) {
      const x = Math.round(cx + ca * rho - (ix * (depth - 1)) / 2);
      const z = Math.round(cz + sa * rho - (iz * (depth - 1)) / 2);
      const xa = x - -ext * iz + front * ix;
      const xb = x - ext * iz + back * ix;
      const za = z + -ext * ix + front * iz;
      const zb = z + ext * ix + back * iz;
      const lot: Lot = {
        role, x, z, ix, iz, hw, depth, round, baseY: 0, inner,
        minX: Math.min(xa, xb), maxX: Math.max(xa, xb), minZ: Math.min(za, zb), maxZ: Math.max(za, zb),
      };
      const nearX = Math.max(lot.minX, Math.min(cx, lot.maxX)) - cx;
      const nearZ = Math.max(lot.minZ, Math.min(cz, lot.maxZ)) - cz;
      if (Math.hypot(nearX, nearZ) < lo) continue;
      const farX = Math.max(Math.abs(lot.minX - cx), Math.abs(lot.maxX - cx));
      const farZ = Math.max(Math.abs(lot.minZ - cz), Math.abs(lot.maxZ - cz));
      if (Math.hypot(farX, farZ) > hi) return null;
      if (lots.some((o) => lot.minX <= o.maxX + 1 && lot.maxX >= o.minX - 1 && lot.minZ <= o.maxZ + 1 && lot.maxZ >= o.minZ - 1)) continue;
      if (nearSpoke(lot)) continue;
      // Terraced settlements keep buildings off the step between the levels.
      const ta = (lot.minX - pad.x) * pad.terraceX + (lot.minZ - pad.z) * pad.terraceZ - pad.terraceAt;
      const tb = (lot.maxX - pad.x) * pad.terraceX + (lot.maxZ - pad.z) * pad.terraceZ - pad.terraceAt;
      if (Math.max(ta, tb) >= -1 && Math.min(ta, tb) <= 2) continue;
      lot.baseY = top(Math.round((lot.minX + lot.maxX) / 2), Math.round((lot.minZ + lot.maxZ) / 2));
      return lot;
    }
    return null;
  };
  // Lots go around each ring in turn: the search for the next one starts a little past the last, and wraps into the gaps.
  const cursor = [rng.next() * Math.PI * 2, rng.next() * Math.PI * 2];
  const placeLot = (role: BuildingRole, preferInner: boolean): Lot | null => {
    const rings = spec.ring > 0 ? [preferInner, !preferInner] : [true];
    for (const inner of rings) {
      const from = cursor[inner ? 0 : 1] as number;
      for (let k = 0; k < 72; k++) {
        const angle = from + (k / 72) * Math.PI * 2;
        const lot = tryLot(role, angle, inner);
        if (lot) {
          lots.push(lot);
          cursor[inner ? 0 : 1] = angle + rng.range(0.2, 0.7);
          return lot;
        }
      }
    }
    return null;
  };

  const wanted = roles(size, rng);
  let innerShops = 0;
  for (const role of wanted) {
    // Shops face the plaza while there is room; the big buildings and most homes stand on the ring road.
    const shop = role === 'store' || role === 'smithy' || role === 'apothecary' || role === 'workshop';
    const preferInner = spec.ring === 0 || (shop && innerShops < 4) || (role === 'home' && rng.next() < 0.3);
    const lot = placeLot(role, preferInner);
    if (lot && lot.inner && shop) innerShops++;
  }
  const farms = size === 'town' ? 3 : size === 'village' ? 2 : 1;
  for (let i = 0; i < farms; i++) placeLot('farm', false);

  // ---------------------------------------------------------------- door paths, then the buildings over them
  for (const lot of lots) {
    const stilt = lot.role === 'stable' || lot.role === 'farm' ? 0 : st.stilt;
    const fx = lot.x - lot.ix * (stilt + 1);
    const fz = lot.z - lot.iz * (stilt + 1);
    const d = Math.hypot(fx - cx, fz - cz);
    const to = lot.inner ? spec.plaza : spec.ring;
    if (d > to) strip(fx, fz, cx + ((fx - cx) / d) * to, cz + ((fz - cz) / d) * to, 0.8, B.PATH);
  }
  lots.forEach((lot, index) => {
    if (lot.role === 'farm') farm(bp, lot, rng);
    else if (lot.role === 'stable') stable(bp, st, lot);
    else house(bp, st, lot, index, rng);
  });

  // ---------------------------------------------------------------- plaza furniture
  const y = pad.y;
  bp.fill(cx - 1, y, cz - 1, cx + 1, y, cz + 1, st.stone);
  bp.feature('waystone', cx, y + 1, cz, B.WAYSTONE);
  // Furniture stands on the rim of the plaza at the angles furthest from the roads.
  const spots: Array<{ a: number; clear: number }> = [];
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2 + 0.26;
    let clear = Math.PI;
    for (const b of poi.roadAngles) clear = Math.min(clear, Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))));
    spots.push({ a, clear });
  }
  spots.sort((p, q) => q.clear - p.clear || p.a - q.a);
  const spot = (i: number, r: number): [number, number] => {
    const s = spots[i] as { a: number };
    return [Math.round(cx + Math.cos(s.a) * r), Math.round(cz + Math.sin(s.a) * r)];
  };
  /** Whether nothing has been built on a ground column, so a post or a person can stand there. */
  const free = (x: number, z: number): boolean => {
    const g = top(x, z);
    return bp.at(x, g + 1, z) <= 0 && bp.at(x, g + 2, z) <= 0 && bp.at(x, g + 3, z) <= 0 && bp.at(x, g, z) !== B.FARMLAND;
  };
  const stand = (x: number, z: number, key: string, yaw: number): void => {
    const g = top(x, z);
    bp.fill(x, g + 1, z, x, g + 2, z, B.AIR);
    bp.mark('npc', x, g + 1, z, key, undefined, yaw);
  };
  const [bx, bz] = spot(0, spec.plaza - 2);
  bp.feature('questboard', bx, y + 1, bz, B.QUEST_BOARD);
  const [wx, wz] = spot(1, spec.plaza - 1);
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      bp.set(wx + dx, y, wz + dz, st.stone);
      bp.set(wx + dx, y + 1, wz + dz, dx === 0 && dz === 0 ? B.WATER : st.stone);
    }
  }
  bp.fill(wx - 1, y + 2, wz - 1, wx - 1, y + 3, wz - 1, st.post);
  bp.fill(wx + 1, y + 2, wz + 1, wx + 1, y + 3, wz + 1, st.post);
  bp.fill(wx - 1, y + 4, wz - 1, wx + 1, y + 4, wz + 1, st.roof);
  // The questgiver waits beside the board, on its plaza side.
  const beside: Array<[number, number]> = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (dx !== 0 || dz !== 0) beside.push([bx + dx, bz + dz]);
  beside.sort((p, q) => Math.hypot(p[0] - cx, p[1] - cz) - Math.hypot(q[0] - cx, q[1] - cz) || p[0] - q[0] || p[1] - q[1]);
  const giver = beside.find((p) => free(p[0], p[1]) && (p[0] !== cx || p[1] !== cz)) ?? [cx - 1, cz + 1];
  stand(giver[0], giver[1], 'questgiver', Math.atan2(giver[0] - cx, giver[1] - cz));
  // The plaza is kept empty within two blocks of the waystone (new characters appear there), so these spots are always free.
  stand(cx - 2, cz, 'villager', -Math.PI / 2);
  for (let i = 2; i < 6; i++) {
    const [lx, lz] = spot(i, spec.plaza + 1);
    if (free(lx, lz)) lampPost(bp, st, lx, top(lx, lz), lz);
  }
  // Guards stand where the first two roads leave the plaza, or failing that by the waystone.
  let guards = 0;
  poi.roadAngles.slice(0, 2).forEach((a) => {
    const gx = Math.round(cx + Math.cos(a) * (spec.plaza + 2) - Math.sin(a) * 2.6);
    const gz = Math.round(cz + Math.sin(a) * (spec.plaza + 2) + Math.cos(a) * 2.6);
    if (!free(gx, gz)) return;
    stand(gx, gz, 'guard', Math.atan2(-Math.cos(a), -Math.sin(a)));
    guards++;
  });
  if (guards === 0) stand(cx + 2, cz + 1, 'guard', Math.PI);
  if (spec.ring > 0) {
    poi.roadAngles.forEach((a) => {
      const lx = Math.round(cx + Math.cos(a) * spec.ring - Math.sin(a) * 3);
      const lz = Math.round(cz + Math.sin(a) * spec.ring + Math.cos(a) * 3);
      if (free(lx, lz)) lampPost(bp, st, lx, top(lx, lz), lz);
    });
  }
  return bp;
}

function lampPost(bp: Blueprint, st: Style, x: number, ground: number, z: number): void {
  bp.fill(x, ground + 1, z, x, ground + 2, z, st.post);
  bp.set(x, ground + 3, z, st.lamp);
}

/** Interior cells of a building in frame coordinates, as "u,v" keys, and the wall slots among them ordered from the back. */
function interior(lot: Lot): { cells: Set<string>; slots: Array<[number, number]> } {
  const cells = new Set<string>();
  const hw = lot.hw;
  for (let v = 1; v <= lot.depth - 2; v++) {
    for (let u = -hw + 1; u <= hw - 1; u++) {
      if (!lot.round || Math.hypot(u, v - hw) <= hw - 0.5) cells.add(`${u},${v}`);
    }
  }
  const mid = (lot.depth - 1) / 2;
  const slots: Array<[number, number]> = [];
  for (const key of cells) {
    const [u, v] = key.split(',').map(Number) as [number, number];
    // The entry stays clear: the cell behind the door, its neighbours and the next cell in.
    if (v <= 2 && Math.abs(u) <= 1) continue;
    if (!cells.has(`${u + 1},${v}`) || !cells.has(`${u - 1},${v}`) || !cells.has(`${u},${v + 1}`) || !cells.has(`${u},${v - 1}`)) slots.push([u, v]);
  }
  const angle = (s: [number, number]): number => Math.atan2(Math.abs(s[0]), s[1] - mid);
  slots.sort((p, q) => angle(p) - angle(q) || p[0] - q[0]);
  return { cells, slots };
}

function house(bp: Blueprint, st: Style, lot: Lot, index: number, rng: Rng): void {
  const stilt = st.stilt;
  const f = new Frame(bp, lot.x, lot.baseY + stilt, lot.z, lot.ix, lot.iz);
  const hw = lot.hw;
  const d = lot.depth;
  const wallH = st.wallH;
  const roof = st.roofAlt !== 0 && index % 2 === 1 ? st.roofAlt : st.roof;
  const role = lot.role as Exclude<BuildingRole, 'stable' | 'farm'>;
  const mid = Math.floor((d - 1) / 2);

  if (lot.round) {
    const r = hw;
    const reach = r + 1;
    const disc = (dy: number, radius: number, id: number, ringOnly: boolean): void => {
      for (let b = -reach; b <= reach; b++) {
        for (let a = -reach; a <= reach; a++) {
          const dist = Math.hypot(a, b);
          if (dist <= radius + 0.5 && (!ringOnly || dist > radius - 0.5)) f.set(a, dy, r + b, id);
        }
      }
    };
    for (let dy = 1 - stilt; dy <= wallH + r + 3; dy++) disc(dy, reach, B.AIR, false);
    disc(0, r, st.floor, false);
    for (let dy = 1; dy <= wallH; dy++) disc(dy, r, dy === 1 ? st.base : st.wall, true);
    f.set(r, 2, r, st.glass);
    f.set(-r, 2, r, st.glass);
    f.set(0, 2, r * 2, st.glass);
    if (st.roofKind === 'cap') {
      // A mushroom cap: a drooping rim, a full disc as the ceiling and a dome above it.
      disc(wallH, r + 1, roof, true);
      disc(wallH + 1, r + 1, roof, false);
      disc(wallH + 2, r, roof, false);
      disc(wallH + 3, r - 2, roof, false);
      f.set(0, wallH + 1, r, st.lamp);
    } else {
      for (let k = 0; k <= r + 1; k++) disc(wallH + k, r + 1 - k, roof, true);
      f.set(0, wallH + r, r, st.lamp);
    }
  } else {
    f.fill(-hw - 1, 1, -1, hw + 1, wallH + 2 * (Math.max(hw, mid) + 2), d, B.AIR);
    if (stilt > 1) f.fill(-hw, 1 - stilt, 0, hw, -1, d - 1, B.AIR);
    f.fill(-hw, 0, 0, hw, 0, d - 1, st.floor);
    for (const u of [-hw, hw]) {
      for (const v of [0, d - 1]) {
        if (stilt > 1) f.fill(u, 1 - stilt, v, u, -1, v, st.post);
      }
    }
    for (let dy = 1; dy <= wallH; dy++) {
      const id = dy === 1 ? st.base : st.wall;
      f.fill(-hw, dy, 0, hw, dy, 0, id);
      f.fill(-hw, dy, d - 1, hw, dy, d - 1, id);
      f.fill(-hw, dy, 0, -hw, dy, d - 1, id);
      f.fill(hw, dy, 0, hw, dy, d - 1, id);
    }
    for (const u of [-hw, hw]) {
      for (const v of [0, d - 1]) f.fill(u, 1, v, u, wallH, v, st.post);
    }
    f.fill(-hw + 1, 1, 1, hw - 1, wallH, d - 2, B.AIR);
    for (let v = 2; v <= d - 3; v += 2) {
      f.set(-hw, 2, v, st.glass);
      f.set(hw, 2, v, st.glass);
    }
    for (const u of [-2, 2]) {
      f.set(u, 2, d - 1, st.glass);
      if (hw >= 4) f.set(u, 2, 0, st.glass);
    }

    if (st.roofKind === 'flat') {
      f.fill(-hw, wallH + 1, 0, hw, wallH + 1, d - 1, roof);
      for (let v = 0; v < d; v++) {
        for (let u = -hw; u <= hw; u++) {
          const edge = Math.abs(u) === hw || v === 0 || v === d - 1;
          const corner = Math.abs(u) === hw && (v === 0 || v === d - 1);
          if (corner) f.set(u, wallH + 2, v, st.trim || st.wall);
          else if (edge && (u + v) % 2 === 0) f.set(u, wallH + 2, v, st.wall);
        }
      }
      f.set(0, wallH + 1, mid, st.lamp);
    } else {
      // The ridge runs along the longer side. `a` is the distance from the ridge line, `b` runs along it.
      const alongV = hw * 2 + 1 <= d;
      const span = alongV ? hw : mid;
      const from = alongV ? 0 : -hw;
      const to = alongV ? d - 1 : hw;
      const put = (a: number, b: number, dy: number, id: number): void => (alongV ? f.set(a, dy, b, id) : f.set(b, dy, mid + a, id));
      const rise = st.roofKind === 'steep' ? 2 : 1;
      for (let k = 0; k <= span + 1; k++) {
        const off = span + 1 - k;
        const topDy = wallH + k * rise;
        for (let b = from - 1; b <= to + 1; b++) {
          for (let dy = topDy - rise + 1; dy <= topDy; dy++) {
            put(off, b, dy, roof);
            put(-off, b, dy, roof);
          }
        }
        // Close the gable ends under the roof line.
        for (let a = -off + 1; a <= off - 1; a++) {
          for (let dy = Math.max(wallH + 1, topDy + 1); dy <= topDy + rise; dy++) {
            put(a, from, dy, st.wall);
            put(a, to, dy, st.wall);
          }
        }
      }
      if (st.trim !== 0) {
        put(0, from - 1, wallH + (span + 1) * rise, st.trim);
        put(0, to + 1, wallH + (span + 1) * rise, st.trim);
      }
      // A tie beam across the middle carries the lamp.
      const beam = Math.floor((from + to) / 2);
      for (let a = -span + 1; a <= span - 1; a++) put(a, beam, wallH + 1, a === 0 ? st.lamp : st.post);
    }
    if (st.bank !== 0) {
      for (let v = 0; v < d; v++) {
        if ((v * 7 + index) % 5 !== 0) f.set(-hw - 1, 1, v, st.bank);
        if ((v * 5 + index) % 4 !== 0) f.set(hw + 1, 1, v, st.bank);
      }
      for (let u = -hw; u <= hw; u++) if ((u + hw + index) % 6 !== 0) f.set(u, 1, d, st.bank);
    }
  }

  // Doorway, steps up to raised floors and the awning.
  f.fill(-1, 1 - stilt, -stilt - 1, 1, 2, -1, B.AIR);
  f.fill(0, 1, 0, 0, 2, 0, B.AIR);
  for (let i = 1; i <= stilt; i++) f.fill(-1, 1 - stilt, -i, 1, 1 - i, -i, st.floor);
  bp.doors.push({ x: f.x(0, 0), y: f.oy + 1, z: f.z(0, 0), outX: -lot.ix, outZ: -lot.iz });
  if (st.awning !== 0) {
    const cloth = AWNINGS[index % AWNINGS.length] as number;
    f.fill(-2, 3, -2, 2, 3, -1, cloth);
    f.fill(-2, 1, -2, -2, 2, -2, st.post);
    f.fill(2, 1, -2, 2, 2, -2, st.post);
  }
  if (role !== 'home') f.set(lot.round ? 1 : 2, 1 - stilt, -1 - stilt, B.SIGN);

  // Furniture along the walls, working forwards from the back.
  const { cells, slots } = interior(lot);
  const taken = new Set<string>();
  if (role === 'store' && !lot.round) {
    for (let u = -hw + 1; u <= hw - 3; u++) {
      f.set(u, 1, 3, B.PLANKS_PINE);
      taken.add(`${u},3`);
    }
    taken.add(`${hw - 1},3`).add(`${hw - 2},3`).add(`${hw - 1},2`).add(`${hw - 1},4`);
  }
  const items = FURNITURE[role];
  const count = role === 'home' ? rng.int(3, items.length) : items.length;
  let s = 0;
  for (let i = 0; i < count; i++) {
    while (s < slots.length && taken.has(`${(slots[s] as [number, number])[0]},${(slots[s] as [number, number])[1]}`)) s++;
    if (s >= slots.length) break;
    const item = items[i] as Item;
    const [u, v] = slots[s++] as [number, number];
    taken.add(`${u},${v}`);
    for (let k = 0; k < (item.tall ?? 1); k++) f.set(u, 1 + k, v, item.id);
    if (item.mark === 'bed') f.mark('bed', u, 2, v);
    else if (item.mark) f.mark('station', u, 2, v, item.mark);
  }
  const npc = NPC_OF[role] ?? (index % 2 === 0 ? 'villager' : undefined);
  if (npc) {
    const stand: [number, number] = role === 'store' && !lot.round ? [0, 4] : [0, lot.round ? hw : Math.min(3, d - 3)];
    if (cells.has(`${stand[0]},${stand[1]}`) && !taken.has(`${stand[0]},${stand[1]}`)) f.mark('npc', stand[0], 1, stand[1], npc);
  }
  if (role === 'store' || role === 'smithy') f.set(-hw - 1, 1 - stilt, 2, B.CRATE);
}

/** A fenced yard with an open shed, the companion roost and hay. */
function stable(bp: Blueprint, st: Style, lot: Lot): void {
  const f = new Frame(bp, lot.x, lot.baseY, lot.z, lot.ix, lot.iz);
  const hw = lot.hw;
  const d = lot.depth;
  f.fill(-hw - 1, 1, -1, hw + 1, 6, d, B.AIR);
  for (let v = 0; v < d; v++) {
    for (let u = -hw; u <= hw; u++) {
      const edge = Math.abs(u) === hw || v === 0 || v === d - 1;
      if (edge && !(v === 0 && Math.abs(u) <= 1)) f.set(u, 1, v, st.post);
    }
  }
  bp.doors.push({ x: f.x(0, 0), y: f.oy + 1, z: f.z(0, 0), outX: -lot.ix, outZ: -lot.iz });
  for (const u of [-hw, hw]) {
    for (const v of [d - 4, d - 1]) f.fill(u, 1, v, u, 3, v, st.post);
  }
  f.fill(-hw - 1, 4, d - 5, hw + 1, 4, d, st.roof);
  f.feature('station', -2, 1, d - 2, B.STABLE, 'stable');
  f.set(2, 1, d - 2, B.HAY_BALE);
  f.fill(3, 1, d - 2, 3, 2, d - 2, B.HAY_BALE);
  f.set(3, 1, d - 3, B.HAY_BALE);
  f.set(-3, 1, 2, B.CRATE);
  f.mark('npc', 0, 1, d - 4, 'stablemaster');
}

/** A tilled plot with rows of wheat, flax and gourds and a scarecrow. */
function farm(bp: Blueprint, lot: Lot, rng: Rng): void {
  const f = new Frame(bp, lot.x, lot.baseY, lot.z, lot.ix, lot.iz);
  for (let v = 1; v <= 5; v++) {
    for (let u = -2; u <= 2; u++) {
      f.set(u, 0, v, B.FARMLAND);
      f.set(u, 2, v, B.AIR);
      const crop = u === 0 ? B.FLAX : Math.abs(u) === 1 ? B.WHEAT : rng.next() < 0.4 ? B.PUMPKIN : B.AIR;
      f.set(u, 1, v, crop);
    }
  }
  f.fill(-3, 1, 6, -3, 2, 6, B.OAK_LOG);
  f.set(-3, 3, 6, B.PUMPKIN);
  f.set(-4, 2, 6, B.HAY_BALE);
  f.set(-2, 2, 6, B.HAY_BALE);
  f.set(3, 1, 6, B.HAY_BALE);
}
