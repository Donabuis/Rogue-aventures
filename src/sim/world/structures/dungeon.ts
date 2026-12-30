import { Rng, hash3 } from '../../../core/rng';
import { B } from '../../../content/blocks';
import { Blueprint, Frame } from './blueprint';
import type { BuildContext } from './field';
import { campCreature, deepCreature, masonryOf } from './styles';
import type { DungeonRoom, PlannedPoi } from './types';

/** Distance between the centres of neighbouring rooms. */
const PITCH = 12;
/** Floor of the lower level sits this far below the upper one. */
const LEVEL_DROP = 9;
const CORRIDOR_HEIGHT = 3;
const DIRS: ReadonlyArray<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];

interface Node {
  i: number;
  j: number;
  level: number;
  hx: number;
  hz: number;
  height: number;
  parent: number;
  depth: number;
  children: number;
  kind: DungeonRoom['kind'];
  lit: boolean;
}

/**
 * A dungeon: a brick-lined complex of 6 to 12 rooms on a grid, grown as a tree from the entry room
 * so every room is reachable, on one or two levels. A ladder shaft under a small surface building
 * leads down; the deepest room is the final chamber behind a sealed door whose key lies in a side
 * room. Every room, corridor and shaft is wrapped in a shell of bricks, which seals the complex
 * from caves, water and the surface.
 */
export function buildDungeon(poi: PlannedPoi, ctx: BuildContext): Blueprint {
  const rng = new Rng(poi.seed);
  const m = masonryOf(poi.biome);
  const deep = poi.variant === 'deep';
  const span = deep ? 1 : 2;
  const reach = poi.reach;
  const surface = poi.pad.y;

  let lowest = surface;
  for (let dz = -reach; dz <= reach; dz += 6) {
    for (let dx = -reach; dx <= reach; dx += 6) lowest = Math.min(lowest, ctx.ground(poi.x + dx, poi.z + dz));
  }
  const upper = Math.max(24, Math.min(lowest, surface) - 12);

  // ---------------------------------------------------------------- layout
  const nodes: Node[] = [{ i: 0, j: 0, level: 0, hx: 3, hz: 3, height: 4, parent: -1, depth: 0, children: 0, kind: 'entry', lit: true }];
  const allowed = (i: number, j: number): boolean => Math.abs(i) <= span && Math.abs(j) <= span && (deep || Math.abs(i) + Math.abs(j) <= 3);
  const taken = (i: number, j: number, level: number): boolean => nodes.some((n) => n.i === i && n.j === j && n.level === level);
  const grow = (level: number, count: number): void => {
    for (let tries = 0; count > 0 && tries < 400; tries++) {
      const pool = nodes.filter((n) => n.level === level);
      const from = rng.next() < 0.6 ? (pool[pool.length - 1] as Node) : rng.pick(pool);
      const [di, dj] = rng.pick(DIRS);
      const i = from.i + di;
      const j = from.j + dj;
      if (!allowed(i, j) || taken(i, j, level)) continue;
      from.children++;
      nodes.push({
        i, j, level, hx: rng.int(2, 4), hz: rng.int(2, 4), height: rng.int(4, 5), parent: nodes.indexOf(from), depth: from.depth + 1,
        children: 0, kind: 'hall', lit: rng.next() < 0.5,
      });
      count--;
    }
  };
  const total = rng.int(6, 12);
  const twoLevels = deep || (total >= 8 && rng.next() < 0.4);
  const below = twoLevels ? Math.max(3, Math.min(deep ? 8 : 5, total - rng.int(3, 5))) : 0;
  grow(0, Math.max(2, total - below - 1));
  if (twoLevels) {
    // The deepest room of the upper level holds the ladder down.
    let stairs = nodes[1] as Node;
    for (const n of nodes) if (n.kind !== 'entry' && n.depth >= stairs.depth) stairs = n;
    stairs.kind = 'stairs';
    stairs.hx = stairs.hz = 3;
    stairs.lit = true;
    stairs.children++;
    nodes.push({
      i: stairs.i, j: stairs.j, level: 1, hx: 3, hz: 3, height: 4, parent: nodes.indexOf(stairs), depth: stairs.depth + 1, children: 0,
      kind: 'stairs', lit: false,
    });
    grow(1, below - 1);
  }
  const lastLevel = twoLevels ? 1 : 0;
  let final = nodes[nodes.length - 1] as Node;
  let deepest = -1;
  for (const n of nodes) {
    if (n.level !== lastLevel || n.kind !== 'hall' || n.depth < deepest) continue;
    final = n;
    deepest = n.depth;
  }
  final.kind = 'final';
  final.hx = final.hz = 5;
  final.height = 6;
  final.lit = true;
  let keyRoom: Node | null = null;
  for (const n of nodes) {
    if (n.kind !== 'hall' || n.children > 0) continue;
    n.kind = 'treasure';
    n.hx = Math.min(n.hx, 3);
    n.hz = Math.min(n.hz, 3);
    if (!keyRoom || n.depth > keyRoom.depth) keyRoom = n;
  }
  // A dungeon that grew as a single chain has no side room: the key then waits in a hall on the way.
  keyRoom ??= nodes.find((n) => n.kind === 'hall') ?? null;
  if (keyRoom) keyRoom.kind = 'key';

  const lower = upper - LEVEL_DROP;
  const floorOf = (n: Node): number => (n.level === 0 ? upper : lower);
  const bp = new Blueprint(poi.x - reach, (twoLevels ? lower : upper) - 1, poi.z - reach, reach * 2 + 1, surface + 7 - (twoLevels ? lower : upper), reach * 2 + 1);
  const wx = (n: Node): number => poi.x + n.i * PITCH;
  const wz = (n: Node): number => poi.z + n.j * PITCH;
  const shell = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void => {
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) bp.set(x, y, z, hash3(poi.seed, x, y, z) % 100 < 16 ? m.worn : y === y0 ? m.floor : m.wall);
      }
    }
  };

  /** The corridor between a room and its parent on the same level: [x0, z0, x1, z1] of its two-wide run, walls included. */
  const corridor = (n: Node): [number, number, number, number] => {
    const p = nodes[n.parent] as Node;
    if (n.i !== p.i) {
      const a = n.i < p.i ? n : p;
      const b = n.i < p.i ? p : n;
      return [wx(a) + a.hx + 1, wz(n), wx(b) - b.hx - 1, wz(n) + 1];
    }
    const a = n.j < p.j ? n : p;
    const b = n.j < p.j ? p : n;
    return [wx(n), wz(a) + a.hz + 1, wx(n) + 1, wz(b) - b.hz - 1];
  };
  const linked = (n: Node): boolean => n.parent >= 0 && (nodes[n.parent] as Node).level === n.level;

  // ---------------------------------------------------------------- shells first, then everything carved out of them
  for (const n of nodes) {
    const y = floorOf(n);
    shell(wx(n) - n.hx - 1, y, wz(n) - n.hz - 1, wx(n) + n.hx + 1, y + n.height + 1, wz(n) + n.hz + 1);
    if (linked(n)) {
      const [x0, z0, x1, z1] = corridor(n);
      if (n.i !== (nodes[n.parent] as Node).i) shell(x0, y, z0 - 1, x1, y + CORRIDOR_HEIGHT + 1, z1 + 1);
      else shell(x0 - 1, y, z0, x1 + 1, y + CORRIDOR_HEIGHT + 1, z1);
    } else if (n.parent >= 0) {
      shell(wx(n) + 1, lower + n.height + 1, wz(n) + 1, wx(n) + 3, upper - 1, wz(n) + 3);
    }
  }
  shell(poi.x - 1, upper + 5, poi.z - 1, poi.x + 1, surface - 1, poi.z + 1);

  for (const n of nodes) {
    const y = floorOf(n);
    bp.fill(wx(n) - n.hx, y + 1, wz(n) - n.hz, wx(n) + n.hx, y + n.height, wz(n) + n.hz, B.AIR);
  }
  let sealed = 0;
  for (const n of nodes) {
    const y = floorOf(n);
    if (!linked(n)) {
      if (n.parent >= 0) bp.fill(wx(n) + 2, lower + 1, wz(n) + 2, wx(n) + 2, upper + 1, wz(n) + 2, B.LADDER);
      continue;
    }
    const [x0, z0, x1, z1] = corridor(n);
    bp.fill(x0, y + 1, z0, x1, y + CORRIDOR_HEIGHT, z1, B.AIR);
    const p = nodes[n.parent] as Node;
    const alongX = n.i !== p.i;
    if (n.kind === 'final') {
      // The doorway into the final chamber is walled up around a sealed door one block wide and two high.
      const wallX = alongX ? (n.i > p.i ? x1 : x0) : x0;
      const wallZ = alongX ? z0 : n.j > p.j ? z1 : z0;
      for (let side = 0; side <= 1; side++) {
        for (let dy = 1; dy <= CORRIDOR_HEIGHT; dy++) {
          const door = side === 0 && dy <= 2;
          bp.set(wallX + (alongX ? 0 : side), y + dy, wallZ + (alongX ? side : 0), door ? B.SEALED_DOOR : m.wall);
          if (door) sealed++;
        }
      }
    } else if (p.kind !== 'entry' && rng.next() < 0.4) {
      const mx = alongX ? (x0 + x1) >> 1 : x0;
      const mz = alongX ? z0 : (z0 + z1) >> 1;
      bp.set(mx, y + 1, mz, B.SPIKES);
      bp.set(mx + (alongX ? 0 : 1), y + 1, mz + (alongX ? 1 : 0), B.SPIKES);
    }
  }

  // ---------------------------------------------------------------- entrance: a ladder shaft under a small gatehouse
  const f = new Frame(bp, poi.x, surface, poi.z, -poi.faceX, -poi.faceZ);
  f.fill(-3, 1, -3, 3, 6, 3, B.AIR);
  for (let v = -2; v <= 2; v++) {
    for (let u = -2; u <= 2; u++) {
      if (u !== 0 || v !== 0) f.set(u, 0, v, m.floor);
      f.set(u, 4, v, Math.abs(u) === 2 || Math.abs(v) === 2 ? m.wall : m.floor);
      if (Math.abs(u) === 2 || Math.abs(v) === 2) f.fill(u, 1, v, u, 3, v, (u + v) % 2 === 0 ? m.wall : m.worn);
    }
  }
  f.set(0, 4, 0, B.LANTERN);
  f.fill(0, 1, -2, 0, 2, -2, B.AIR);
  f.set(-2, 5, -2, m.wall);
  f.set(2, 5, -2, m.wall);
  f.set(-2, 5, 2, m.wall);
  f.set(2, 5, 2, m.wall);
  bp.doors.push({ x: f.x(0, -2), y: surface + 1, z: f.z(0, -2), outX: poi.faceX, outZ: poi.faceZ });
  f.mark('entrance', 0, 1, -1);
  bp.fill(poi.x, upper + 1, poi.z, poi.x, surface + 1, poi.z, B.LADDER);

  // ---------------------------------------------------------------- rooms
  const rooms: DungeonRoom[] = [];
  nodes.forEach((n, index) => {
    const x = wx(n);
    const z = wz(n);
    const y = floorOf(n);
    rooms.push({ x, z, floor: y, hx: n.hx, hz: n.hz, height: n.height, level: n.level, kind: n.kind, lit: n.lit, parent: n.parent });
    if (n.lit) {
      const light = n.kind === 'final' ? B.BRAZIER : m.light;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) bp.set(x + sx * n.hx, y + 1, z + sz * n.hz, light);
    }
    if (n.hx >= 4 && n.hz >= 4) {
      const off = n.kind === 'final' ? 3 : 2;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) bp.fill(x + sx * off, y + 1, z + sz * off, x + sx * off, y + n.height, z + sz * off, m.wall);
    }
    if (n.kind === 'entry') return;
    // The wall facing away from the way in is free on rooms without further exits.
    const p = nodes[n.parent] as Node;
    const farX = x + Math.sign(n.i - p.i) * n.hx;
    const farZ = z + Math.sign(n.j - p.j) * n.hz;
    if (n.kind === 'final') {
      bp.mark('boss', x, y + 1, z, '');
      bp.feature('chest', farX, y + 1, farZ, B.TREASURE_CHEST, 'chest:epic');
      return;
    }
    if (n.kind === 'key') {
      const kx = n.children > 0 ? x - n.hx : farX;
      const kz = n.children > 0 ? z - n.hz + 1 : farZ;
      bp.feature('chest', kx, y + 1, kz, B.TREASURE_CHEST, 'key');
    } else if (n.kind === 'treasure') {
      bp.feature('chest', farX, y + 1, farZ, B.TREASURE_CHEST, rng.next() < 0.35 ? 'chest:rare' : 'chest:common');
    }
    if (n.hx >= 3 && n.hz >= 3 && n.kind !== 'stairs') {
      const crates = rng.int(0, 3);
      for (let k = 0; k < crates; k++) {
        const sx = rng.next() < 0.5 ? -1 : 1;
        const sz = rng.next() < 0.5 ? -1 : 1;
        const along = rng.next() < 0.5;
        const cx = x + sx * (n.hx - (along ? 1 : 0));
        const cz = z + sz * (n.hz - (along ? 0 : 1));
        if (bp.at(cx, y + 1, cz) === B.AIR) bp.set(cx, y + 1, cz, B.CRATE);
      }
    }
    if (n.level === 1 && n.kind === 'stairs') return;
    const pick = rng.int(0, 999);
    const key = pick % 10 < 5 ? '' : pick % 10 < 8 ? deepCreature(pick + index) : campCreature(poi.biome, pick + index);
    bp.mark('spawner', x - 1, y + 1, z - 1, key, rng.int(2, 4));
  });

  bp.dungeon = { rooms, entry: { x: poi.x, y: upper + 1, z: poi.z }, sealed };
  return bp;
}
