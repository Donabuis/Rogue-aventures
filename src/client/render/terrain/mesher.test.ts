import { describe, expect, it } from 'vitest';
import { CHUNK_SIZE, CHUNK_VOLUME } from '../../../core/constants';
import { B, BLOCK_DEFS } from '../../../content/blocks';
import { blockIndex } from '../../../sim/world/chunk';
import { createWorldGenerator } from '../../../sim/world/generator';
import { loadContent } from '../../../content/load';
import {
  type ChunkMesh, DEPTH_SCALE, LIGHT_SCALE, LIQUID_DROP, type MeshPart, PACK_ALPHA_SHIFT, PACK_LIQUID, SEAM_OVERLAP, SHORE_SCALE, WAVE_GRID, meshChunk, topLayer,
} from './mesher';
import { FINE_BITS, HEIGHT_SCALE, plantShape } from './plants';
import { PROP_BLOCKS, propShape } from './props';
import { SC, surfaceOf } from './surface';
import { SURFACE_PARS } from './surface-glsl';

/** CPU time used by this test process, in milliseconds. Budgets use it so a busy machine does not fail them. */
const cpuMs = (): number => {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
};

const empty = (): Uint8Array => new Uint8Array(CHUNK_VOLUME);
const put = (c: Uint8Array, x: number, y: number, z: number, id: number): void => {
  c[blockIndex(x, y, z)] = id;
};
const fillLayer = (c: Uint8Array, y: number, id: number): void => {
  for (let z = 0; z < CHUNK_SIZE; z++) for (let x = 0; x < CHUNK_SIZE; x++) put(c, x, y, z, id);
};
/** Mesh a centre chunk with optional neighbours given as [dx, dz, blocks]. */
function mesh(centre: Uint8Array, neighbours: Array<[number, number, Uint8Array]> = []): ChunkMesh {
  const chunks: Array<Uint8Array | null> = [null, null, null, null, centre, null, null, null, null];
  for (const [dx, dz, blocks] of neighbours) chunks[dx + 1 + (dz + 1) * 3] = blocks;
  return meshChunk(0, 0, chunks);
}
const tris = (p: MeshPart | null): number => (p ? p.indexCount / 3 : 0);

interface Vert {
  x: number; y: number; z: number; nx: number; ny: number; nz: number;
  sky: number; block: number; ao: number; liquid: boolean; alpha: number; glow: number;
}
/** Undo the overlap that closes cracks between faces, so the tests can speak in whole blocks. */
const snap = (v: number): number => (Math.abs(v - Math.round(v)) < SEAM_OVERLAP * 1.05 ? Math.round(v) : v);
function verts(p: MeshPart | null): Vert[] {
  const out: Vert[] = [];
  if (!p) return out;
  for (let i = 0; i < p.vertexCount; i++) {
    const packed = p.light[i * 4 + 2] as number;
    out.push({
      x: snap(p.positions[i * 3] as number), y: snap(p.positions[i * 3 + 1] as number), z: snap(p.positions[i * 3 + 2] as number),
      nx: Math.sign(p.normals[i * 3] as number), ny: Math.sign(p.normals[i * 3 + 1] as number), nz: Math.sign(p.normals[i * 3 + 2] as number),
      sky: p.light[i * 4] as number, block: p.light[i * 4 + 1] as number, ao: packed & 3, liquid: (packed & PACK_LIQUID) !== 0,
      alpha: packed >> PACK_ALPHA_SHIFT, glow: p.light[i * 4 + 3] as number,
    });
  }
  return out;
}
/** Every triangle must wind counter-clockwise when seen from the side its normal points to. */
function windingMatchesNormals(p: MeshPart): boolean {
  for (let t = 0; t < p.indexCount; t += 3) {
    const [a, b, c] = [p.indices[t] as number, p.indices[t + 1] as number, p.indices[t + 2] as number];
    const ax = p.positions[a * 3] as number, ay = p.positions[a * 3 + 1] as number, az = p.positions[a * 3 + 2] as number;
    const ux = (p.positions[b * 3] as number) - ax, uy = (p.positions[b * 3 + 1] as number) - ay, uz = (p.positions[b * 3 + 2] as number) - az;
    const vx = (p.positions[c * 3] as number) - ax, vy = (p.positions[c * 3 + 1] as number) - ay, vz = (p.positions[c * 3 + 2] as number) - az;
    const dot = (uy * vz - uz * vy) * (p.normals[a * 3] as number) + (uz * vx - ux * vz) * (p.normals[a * 3 + 1] as number) + (ux * vy - uy * vx) * (p.normals[a * 3 + 2] as number);
    if (dot <= 0) return false;
  }
  return true;
}

describe('chunk mesher', () => {
  it('meshes a single block as 12 outward-facing triangles', () => {
    const c = empty();
    put(c, 5, 10, 7, B.STONE);
    const m = mesh(c);
    expect(m.blended).toBeNull();
    const p = m.opaque as MeshPart;
    expect(tris(p)).toBe(12);
    expect(p.vertexCount).toBe(24);
    expect(windingMatchesNormals(p)).toBe(true);
    // Each face reaches a hair over its edges, so faces that meet leave no crack.
    expect(p.minY).toBeCloseTo(10 - SEAM_OVERLAP, 5);
    expect(p.maxY).toBeCloseTo(11 + SEAM_OVERLAP, 5);
    for (const v of verts(p)) {
      expect(v.ao).toBe(3);
      expect(v.x === 5 || v.x === 6).toBe(true);
    }
    // The top sees open sky; the underside is shaded by the block itself.
    expect(verts(p).filter((v) => v.ny === 1).every((v) => v.sky === LIGHT_SCALE)).toBe(true);
    expect(verts(p).filter((v) => v.ny === -1).every((v) => v.sky < LIGHT_SCALE)).toBe(true);
  });

  it('greedy-merges a flat 32x32 slab into a handful of quads', () => {
    const c = empty();
    fillLayer(c, 0, B.STONE);
    const m = mesh(c);
    // One top quad and four side strips; the bottom rests on the world floor.
    expect(m.quads).toBe(5);
    expect(tris(m.opaque)).toBe(10);
    const top = verts(m.opaque).filter((v) => v.ny === 1);
    expect(top).toHaveLength(4);
    expect(Math.max(...top.map((v) => v.x)) - Math.min(...top.map((v) => v.x))).toBe(32);
    expect(windingMatchesNormals(m.opaque as MeshPart)).toBe(true);
  });

  it('uses the top and bottom colours of a block', () => {
    const c = empty();
    put(c, 3, 20, 3, B.GRASS);
    const p = mesh(c).opaque as MeshPart;
    const colorOf = (ny: number): number[] => {
      for (let i = 0; i < p.vertexCount; i++) if (Math.sign(p.normals[i * 3 + 1] as number) === ny) return [...p.colors.subarray(i * 4, i * 4 + 3)];
      return [];
    };
    expect(colorOf(1)).toEqual([0x6f, 0xb0, 0x4a]);
    expect(colorOf(0)).toEqual([0x7a, 0x55, 0x36]);
    expect(colorOf(-1)).toEqual([0x7a, 0x55, 0x36]);
  });

  it('emits no faces between solid neighbours', () => {
    const c = empty();
    put(c, 10, 10, 10, B.STONE);
    put(c, 11, 10, 10, B.DIRT);
    const m = mesh(c);
    expect(tris(m.opaque)).toBe(20);
    expect(verts(m.opaque).some((v) => v.nx !== 0 && v.x === 11)).toBe(false);
  });

  it('culls faces across a chunk border', () => {
    const c = empty();
    put(c, 31, 10, 5, B.STONE);
    put(c, 4, 10, 0, B.STONE);
    const alone = mesh(c);
    expect(tris(alone.opaque)).toBe(24);
    expect(verts(alone.opaque).some((v) => v.nx === 1 && v.x === 32)).toBe(true);

    const east = empty();
    put(east, 0, 10, 5, B.STONE);
    const north = empty();
    put(north, 4, 10, 31, B.STONE);
    const joined = mesh(c, [[1, 0, east], [0, -1, north]]);
    expect(tris(joined.opaque)).toBe(20);
    expect(verts(joined.opaque).some((v) => v.nx === 1 && v.x === 32)).toBe(false);
    expect(verts(joined.opaque).some((v) => v.nz === -1 && v.z === 0)).toBe(false);
  });

  it('bakes ambient occlusion with the 0-3 neighbour rule', () => {
    const c = empty();
    fillLayer(c, 0, B.STONE);
    put(c, 5, 1, 5, B.STONE);
    put(c, 20, 1, 20, B.STONE);
    put(c, 19, 1, 21, B.STONE);
    const v = verts(mesh(c).opaque);
    // Floor vertex touching one raised block: one occluder for each of the three open cells around it.
    const single = v.filter((p) => p.ny === 1 && p.y === 1 && p.x === 5 && p.z === 5);
    expect(single.length).toBeGreaterThan(0);
    expect(single.every((p) => p.ao === 2)).toBe(true);
    // Floor vertex wedged between two diagonal blocks: both sides occluded.
    const wedged = v.filter((p) => p.ny === 1 && p.y === 1 && p.x === 20 && p.z === 21);
    expect(wedged.length).toBeGreaterThan(0);
    expect(wedged.every((p) => p.ao === 0)).toBe(true);
    // Side of the pillar: the floor occludes the bottom edge, the top edge is open.
    const side = v.filter((p) => p.nx === -1 && p.x === 5 && p.z >= 5 && p.z <= 6);
    expect(side.filter((p) => p.y === 1).every((p) => p.ao === 1)).toBe(true);
    expect(side.filter((p) => p.y === 2).every((p) => p.ao === 3)).toBe(true);
    // Open floor far from anything is unoccluded.
    expect(v.filter((p) => p.ny === 1 && p.x === 0 && p.z === 0).every((p) => p.ao === 3)).toBe(true);
  });

  it('builds each plant block as a small shape inside its cell, within the triangle budget', () => {
    const plants = BLOCK_DEFS.filter((d) => plantShape(d) !== 0 && propShape(d) === 0);
    expect(plants.length).toBeGreaterThan(35);
    for (const d of plants) {
      const c = empty();
      fillLayer(c, 0, B.GRASS);
      put(c, 8, 1, 8, d.id);
      const m = mesh(c);
      const vegetation = m.detail !== null;
      expect(vegetation, d.key).toBe(!d.climbable);
      // Fixtures share the opaque mesh with the floor, whose faces `quads` counts.
      const part = (m.detail ?? m.opaque) as MeshPart;
      const count = vegetation ? tris(part) : tris(part) - m.quads * 2;
      expect(count, `${d.key} triangles`).toBeGreaterThanOrEqual(8);
      expect(count, `${d.key} triangles`).toBeLessThanOrEqual(64);
      if (vegetation) expect(tris(m.opaque), d.key).toBe(m.quads * 2);
      // Glowing and aquatic plants light the floor unevenly.
      const aquatic = d.id === B.SEAWEED || d.id === B.CORAL_FAN;
      if (d.emissive === 0 && !aquatic) expect(m.quads, d.key).toBe(5);
      const shape = vegetation ? verts(part) : verts(part).filter((v) => v.x > 7.9 && v.x < 9.1 && v.y > 1);
      for (const v of shape) {
        expect(v.x, d.key).toBeGreaterThanOrEqual(8);
        expect(v.x, d.key).toBeLessThanOrEqual(9);
        expect(v.z, d.key).toBeGreaterThanOrEqual(8);
        expect(v.z, d.key).toBeLessThanOrEqual(9);
        expect(v.y, d.key).toBeGreaterThanOrEqual(1);
        expect(v.y, d.key).toBeLessThanOrEqual(2);
        // No baked occlusion: 3 is fully open, FINE_BITS marks the shapes that vanish close by.
        expect([FINE_BITS, 3], d.key).toContain(v.ao);
        expect(v.sky, d.key).toBe(aquatic ? LIGHT_SCALE - 4 : LIGHT_SCALE);
      }
      // Vegetation is lit like the ground under it; fixtures have real normals and outward winding.
      if (vegetation) expect(shape.every((v) => v.nx === 0 && v.ny === 1 && v.nz === 0), d.key).toBe(true);
      else expect(windingMatchesNormals(part), d.key).toBe(true);
      expect(part.surface === null, d.key).toBe(vegetation);
    }
  });

  it('draws functional blocks as models with outward faces that keep to their cell', () => {
    expect(PROP_BLOCKS.length).toBeGreaterThan(35);
    // Ground below, a wall behind, a ceiling, and nothing at all: every way a model can be placed.
    const settings: Array<Array<[number, number, number]>> = [[[8, 9, 8]], [[8, 10, 7]], [[8, 11, 8]], [[7, 10, 8], [9, 10, 8]], []];
    let total = 0;
    for (const id of PROP_BLOCKS) {
      const key = BLOCK_DEFS.find((d) => d.id === id)?.key ?? '';
      for (const solid of settings) {
        const c = empty();
        for (const [x, y, z] of solid) put(c, x, y, z, B.STONE);
        const before = mesh(c).opaque;
        put(c, 8, 10, 8, id);
        const m = mesh(c);
        const part = m.opaque as MeshPart;
        const count = tris(part) - tris(before);
        expect(count, `${key} triangles`).toBeGreaterThanOrEqual(12);
        expect(count, `${key} triangles`).toBeLessThanOrEqual(300);
        if (solid === settings[0]) total += count;
        expect(windingMatchesNormals(part), key).toBe(true);
        for (const v of verts(part).slice(0, part.vertexCount - (before?.vertexCount ?? 0))) {
          expect(v.x, key).toBeGreaterThanOrEqual(8 - 0.03);
          expect(v.x, key).toBeLessThanOrEqual(9 + 0.03);
          expect(v.z, key).toBeGreaterThanOrEqual(8 - 0.03);
          expect(v.z, key).toBeLessThanOrEqual(9 + 0.03);
          expect(v.y, key).toBeGreaterThanOrEqual(10);
          expect(v.y, key).toBeLessThanOrEqual(12.2);
        }
        // Block light is baked for the surroundings, and a light block shows a part that glows by itself.
        if ((BLOCK_DEFS.find((d) => d.id === id)?.emissive ?? 0) >= 6) expect(verts(part).some((v) => v.glow > 200), key).toBe(true);
      }
    }
    expect(total / PROP_BLOCKS.length).toBeLessThanOrEqual(150);
  });

  it('gives every block a surface class that the shader draws', () => {
    for (const d of BLOCK_DEFS) {
      for (const cls of surfaceOf(d).cls) {
        expect(Object.values(SC), d.key).toContain(cls);
        if (cls !== SC.WATER) expect(SURFACE_PARS, `${d.key} class ${cls}`).toContain(`case ${cls}:`);
      }
    }
    const c = empty();
    put(c, 3, 20, 3, B.GRASS);
    const p = mesh(c).opaque as MeshPart;
    const classOf = (ny: number): number[] => {
      for (let i = 0; i < p.vertexCount; i++) if (Math.sign(p.normals[i * 3 + 1] as number) === ny) return [...(p.surface as Uint8Array).subarray(i * 4, i * 4 + 4)];
      return [];
    };
    expect(classOf(1)[0]).toBe(SC.GRASS_TOP);
    expect(classOf(-1)[0]).toBe(SC.DIRT);
    // The sides carry the turf colour for the fringe that hangs over them.
    expect(classOf(0)).toEqual([SC.GRASS_SIDE, 0x6f, 0xb0, 0x4a]);
  });

  it('keeps ground cover low and gives plants a root height for sway', () => {
    const tallest = (id: number): number => {
      let top = 0;
      for (let i = 0; i < 40; i++) {
        const c = empty();
        put(c, i % 30, 1, 3 + ((i * 7) % 20), id);
        const d = mesh(c).detail as MeshPart;
        top = Math.max(top, d.maxY - 1);
        // The fourth colour byte is the height above the root, in 1/HEIGHT_SCALE blocks.
        for (let v = 0; v < d.vertexCount; v++) {
          expect(d.colors[v * 4 + 3]).toBeCloseTo(((d.positions[v * 3 + 1] as number) - 1) * HEIGHT_SCALE, 0);
        }
      }
      return top;
    };
    expect(tallest(B.TALL_GRASS)).toBeLessThanOrEqual(0.6);
    expect(tallest(B.TALL_GRASS)).toBeGreaterThan(0.3);
    expect(tallest(B.FERN)).toBeLessThanOrEqual(0.6);
    expect(tallest(B.FLOWER_RED)).toBeLessThanOrEqual(0.82);
    expect(tallest(B.FLOWER_RED)).toBeGreaterThan(0.45);
    expect(tallest(B.WHEAT)).toBeGreaterThan(0.75);
    expect(tallest(B.BERRY_BUSH)).toBeLessThanOrEqual(0.7);
  });

  it('varies a plant by position and is deterministic for a position', () => {
    const shape = (id: number, x: number, z: number): string => {
      const d = empty();
      put(d, x, 1, z, id);
      const m = mesh(d);
      const part = (m.detail ?? m.opaque) as MeshPart;
      return [...part.positions].map((v, i) => (v - (i % 3 === 0 ? x : i % 3 === 1 ? 1 : z)).toFixed(3)).join(' ') + [...part.colors].join(',');
    };
    for (const id of [B.TALL_GRASS, B.FLOWER_BLUE, B.FERN, B.MUSHROOM_RED, B.DEAD_BUSH, B.TORCH]) {
      expect(shape(id, 8, 8)).toBe(shape(id, 8, 8));
    }
    for (const id of [B.TALL_GRASS, B.FLOWER_BLUE, B.FERN, B.MUSHROOM_RED, B.DEAD_BUSH]) {
      expect(shape(id, 8, 8)).not.toBe(shape(id, 9, 8));
    }
  });

  it('lines up the stalks of stacked reeds and continues their root height', () => {
    const c = empty();
    put(c, 4, 1, 4, B.REEDS);
    put(c, 4, 2, 4, B.REEDS);
    const d = mesh(c).detail as MeshPart;
    const v = verts(d);
    // Every stalk of the lower block ends on the plane between the blocks, where one of the upper block starts.
    const lowerTops = v.filter((_, i) => (d.positions[i * 3 + 1] as number) === 2 && (d.colors[i * 4 + 3] as number) === HEIGHT_SCALE);
    expect(lowerTops.length).toBeGreaterThanOrEqual(16);
    const key = (p: Vert): string => `${p.x.toFixed(4)},${p.z.toFixed(4)}`;
    const joints = new Map<string, number>();
    for (const p of lowerTops) joints.set(key(p), (joints.get(key(p)) ?? 0) + 1);
    expect([...joints.values()].every((n) => n >= 2)).toBe(true);
    expect(Math.max(...[...d.colors].filter((_, i) => i % 4 === 3))).toBeGreaterThan(HEIGHT_SCALE * 1.5);
  });

  it('mounts ladders and torches on the wall behind them', () => {
    const c = empty();
    for (let y = 1; y <= 3; y++) put(c, 10, y, 9, B.STONE);
    put(c, 10, 2, 10, B.LADDER);
    put(c, 12, 2, 10, B.LADDER);
    const all = verts(mesh(c).opaque);
    const mounted = all.filter((p) => p.x > 10 && p.x < 11 && p.z > 10);
    expect(mounted.length).toBeGreaterThan(0);
    // Against the wall at -Z.
    expect(mounted.every((p) => p.z < 10.2)).toBe(true);
    // A free-standing ladder keeps to the middle of its cell.
    expect(all.filter((p) => p.x > 12 && p.x < 13).every((p) => p.z > 10.3 && p.z < 10.6)).toBe(true);

    const t = empty();
    for (let y = 1; y <= 3; y++) put(t, 9, y, 10, B.STONE);
    put(t, 10, 2, 10, B.TORCH);
    const flame = verts(mesh(t).opaque).filter((p) => p.glow > 0);
    expect(flame.length).toBeGreaterThan(0);
    expect(flame.every((p) => p.x > 10 && p.x < 10.75 && p.y > 2.5)).toBe(true);
    const stick = verts(mesh(t).opaque).filter((p) => p.x > 10 && p.x < 11 && p.glow === 0);
    // The bracket of a wall torch sits against the wall at -X.
    expect(Math.min(...stick.map((p) => p.x))).toBeLessThan(10.1);
  });

  it('orders indices so that faces without sky light come last', () => {
    const c = empty();
    for (let y = 0; y <= 40; y++) fillLayer(c, y, B.STONE);
    // A sealed room deep inside, and a pit open to the sky.
    for (let y = 5; y <= 7; y++) for (let z = 5; z <= 7; z++) for (let x = 5; x <= 7; x++) put(c, x, y, z, B.AIR);
    put(c, 6, 5, 6, B.TORCH);
    for (let y = 38; y <= 40; y++) put(c, 20, y, 20, B.AIR);
    const p = mesh(c).opaque as MeshPart;
    expect(p.surfaceIndexCount).toBeGreaterThan(0);
    expect(p.surfaceIndexCount).toBeLessThan(p.indexCount);
    const v = verts(p);
    const range = (from: number, to: number): Vert[] => [...p.indices.subarray(from, to)].map((i) => v[i] as Vert);
    const room = (q: Vert): boolean => q.y >= 5 && q.y <= 8 && q.x >= 5 && q.x <= 8 && q.z >= 5 && q.z <= 8;
    expect(range(p.surfaceIndexCount, p.indexCount).every((q) => q.sky === 0 && room(q))).toBe(true);
    // The room's six walls and the torch itself.
    expect(p.indexCount - p.surfaceIndexCount).toBeGreaterThanOrEqual(6 * 6 + 60);
    expect(range(0, p.surfaceIndexCount).some(room)).toBe(false);
    // Each surface quad has sky light on at least one corner.
    for (let i = 0; i < p.surfaceIndexCount; i += 6) expect(range(i, i + 6).some((q) => q.sky > 0)).toBe(true);
  });

  it('keeps ground scatter, leaf sprigs and buried plants out of the range distant chunks draw', () => {
    const c = empty();
    for (let y = 0; y <= 10; y++) fillLayer(c, y, B.STONE);
    put(c, 4, 11, 4, B.TALL_GRASS);
    put(c, 10, 11, 10, B.PEBBLES);
    for (let y = 14; y <= 16; y++) for (let z = 18; z <= 22; z++) for (let x = 18; x <= 22; x++) put(c, x, y, z, B.OAK_LEAVES);
    // A sealed room underground with moss in it.
    put(c, 6, 4, 6, B.AIR);
    put(c, 6, 5, 6, B.TALL_GRASS);
    const p = mesh(c).detail as MeshPart;
    const v = verts(p);
    const range = (from: number, to: number): Vert[] => [...p.indices.subarray(from, to)].map((i) => v[i] as Vert);
    const distant = range(0, p.distantIndexCount);
    const near = range(p.distantIndexCount, p.surfaceIndexCount);
    const buried = range(p.surfaceIndexCount, p.indexCount);
    expect(distant.length).toBeGreaterThan(0);
    expect(distant.every((q) => q.x >= 4 && q.x <= 5 && q.y >= 11 && q.ao === 3)).toBe(true);
    // The pebbles and the sprigs, marked for the shader so that they shrink away before they are cut.
    expect(near.some((q) => q.y < 12)).toBe(true);
    expect(near.some((q) => q.y >= 13)).toBe(true);
    expect(near.every((q) => q.ao === FINE_BITS)).toBe(true);
    expect(buried.length).toBeGreaterThan(0);
    expect(buried.every((q) => q.y < 7 && q.sky === 0)).toBe(true);
  });

  it('gives a water pool one lowered surface and no internal faces', () => {
    const c = empty();
    for (let y = 0; y <= 4; y++) fillLayer(c, y, B.STONE);
    for (let z = 10; z < 14; z++) for (let x = 10; x < 14; x++) for (let y = 3; y <= 4; y++) put(c, x, y, z, B.WATER);
    const m = mesh(c);
    const w = m.blended as MeshPart;
    // One surface, cut where depth and shore distance change; nothing below it.
    expect(tris(w)).toBeLessThanOrEqual(2 * 16);
    for (const v of verts(w)) {
      expect(v.y).toBeCloseTo(5 - LIQUID_DROP, 5);
      expect(v.ny).toBe(1);
      expect(v.liquid).toBe(true);
      expect(v.alpha).toBeLessThan(15);
      expect(v.sky).toBe(LIGHT_SCALE);
    }
    // The pool floor and walls stay in the opaque mesh, visible through the water.
    expect(verts(m.opaque).some((v) => v.ny === 1 && v.y === 3 && v.x >= 10 && v.x <= 14)).toBe(true);
  });

  it('gives liquids side faces only where they meet air', () => {
    const c = empty();
    fillLayer(c, 0, B.STONE);
    put(c, 10, 1, 10, B.WATER);
    put(c, 11, 1, 10, B.WATER);
    const w = mesh(c).blended as MeshPart;
    // A top per block and sides around the pair; nothing between the two blocks or below.
    expect(tris(w)).toBe(2 * 6);
    const v = verts(w);
    expect(v.some((p) => p.nx !== 0 && p.x === 11)).toBe(false);
    expect(v.some((p) => p.ny === -1)).toBe(false);
    expect(Math.max(...v.map((p) => p.y))).toBeCloseTo(2 - LIQUID_DROP, 5);
  });

  it('bakes depth and shore distance into the water surface and keeps its quads on the wave grid', () => {
    const c = empty();
    for (let y = 0; y <= 20; y++) fillLayer(c, y, B.STONE);
    // A basin that is one block deep at its western edge and drops to ten further out.
    for (let z = 0; z < 32; z++) for (let x = 6; x < 32; x++) for (let y = x < 14 ? 20 : 11; y <= 20; y++) put(c, x, y, z, B.WATER);
    const side = c.slice();
    const p = mesh(c, [[1, 0, new Uint8Array(CHUNK_VOLUME).fill(B.WATER, 0, 21 * 1024)], [0, 1, side], [0, -1, side]]).blended as MeshPart;
    const srf = p.surface as Uint8Array;
    const at = (x: number): { depth: number; shore: number } => {
      for (let i = 0; i < p.vertexCount; i++) {
        if (p.positions[i * 3] === x && p.positions[i * 3 + 2] === 16) return { depth: (srf[i * 4 + 1] as number) / DEPTH_SCALE, shore: (srf[i * 4 + 2] as number) / SHORE_SCALE };
      }
      throw new Error(`no surface vertex at x ${x}`);
    };
    expect(at(6).shore).toBeCloseTo(0.5, 1);
    expect(at(8).shore).toBeCloseTo(2.5, 1);
    expect(at(8).depth).toBeCloseTo(1, 1);
    expect(at(24).depth).toBeCloseTo(8, 1);
    expect(at(24).shore).toBeCloseTo(4, 1);
    for (let i = 0; i < p.vertexCount; i += 4) {
      for (const axis of [0, 2]) {
        const v = [0, 1, 2, 3].map((k) => p.positions[(i + k) * 3 + axis] as number);
        expect(Math.floor(Math.min(...v) / WAVE_GRID)).toBe(Math.ceil(Math.max(...v) / WAVE_GRID) - 1);
      }
    }
  });

  it('fills the cells of submerged plants with water', () => {
    const pool = (plant: number): ChunkMesh => {
      const c = empty();
      for (let y = 0; y <= 4; y++) fillLayer(c, y, B.STONE);
      for (let z = 10; z < 16; z++) for (let x = 10; x < 16; x++) for (let y = 2; y <= 4; y++) put(c, x, y, z, B.WATER);
      for (let y = 2; y <= 4; y++) if (plant) put(c, 12, y, 12, plant);
      return mesh(c);
    };
    const plain = pool(0);
    const grown = pool(B.SEAWEED);
    expect(grown.detail).not.toBeNull();
    // The same surface, and no walls of water around the plant.
    expect(verts(grown.blended).every((v) => v.ny === 1)).toBe(true);
    expect(tris(grown.blended)).toBe(tris(plain.blended));
  });

  it('marks the outside of panes that have a room behind them', () => {
    const c = empty();
    fillLayer(c, 0, B.STONE);
    for (let z = 8; z <= 14; z++) {
      for (let x = 8; x <= 14; x++) {
        put(c, x, 4, z, B.PLANKS_OAK);
        if (x === 8 || x === 14 || z === 8 || z === 14) for (let y = 1; y <= 3; y++) put(c, x, y, z, B.PLANKS_OAK);
      }
    }
    put(c, 8, 2, 11, B.GLASS);
    put(c, 25, 2, 25, B.GLASS);
    const panes = verts(mesh(c).blended);
    const lit = panes.filter((v) => v.glow > 0);
    expect(lit).toHaveLength(4);
    expect(lit.every((v) => v.nx === -1 && v.x === 8)).toBe(true);
  });

  it('puts glass in the blended mesh and keeps faces behind it', () => {
    const c = empty();
    put(c, 10, 10, 10, B.GLASS);
    put(c, 11, 10, 10, B.GLASS);
    put(c, 12, 10, 10, B.STONE);
    const m = mesh(c);
    // Glass: two blocks, no face between them and none against the stone.
    expect(verts(m.blended).some((v) => v.nx !== 0 && (v.x === 11 || v.x === 12))).toBe(false);
    expect(verts(m.blended).every((v) => !v.liquid && v.alpha < 15)).toBe(true);
    // The stone face behind the glass is still drawn.
    expect(tris(m.opaque)).toBe(12);
  });

  it('lights surfaces next to emissive blocks and makes emissive blocks glow', () => {
    const c = empty();
    fillLayer(c, 0, B.STONE);
    const dark = verts(mesh(c).opaque);
    expect(dark.every((v) => v.block === 0 && v.glow === 0)).toBe(true);

    put(c, 10, 1, 10, B.LANTERN);
    const lit = verts(mesh(c).opaque);
    const floor = lit.filter((v) => v.ny === 1 && v.y === 1);
    const near = floor.filter((v) => Math.abs(v.x - 10.5) < 2 && Math.abs(v.z - 10.5) < 2);
    const far = floor.filter((v) => Math.abs(v.x - 10.5) > 8 && Math.abs(v.x - 10.5) < 12 && Math.abs(v.z - 10.5) < 2);
    expect(near.length).toBeGreaterThan(0);
    expect(far.length).toBeGreaterThan(0);
    const nearMin = Math.min(...near.map((v) => v.block));
    const farMax = Math.max(...far.map((v) => v.block));
    expect(nearMin).toBeGreaterThan(40);
    expect(farMax).toBeGreaterThan(0);
    expect(farMax).toBeLessThan(nearMin);
    expect(floor.filter((v) => v.x === 32 && v.z === 32).every((v) => v.block === 0)).toBe(true);
    // The lantern itself is self-lit.
    const lantern = lit.filter((v) => v.y >= 1 && v.x >= 10 && v.x <= 11 && v.z >= 10 && v.z <= 11 && !(v.ny === 1 && v.y === 1));
    expect(lantern.length).toBeGreaterThan(0);
    // Its panes are self-lit, its iron frame is not.
    expect(lantern.some((v) => v.glow === 255)).toBe(true);
    expect(lantern.some((v) => v.glow === 0)).toBe(true);
  });

  it('carries block light across a chunk border', () => {
    const c = empty();
    fillLayer(c, 0, B.STONE);
    const west = empty();
    fillLayer(west, 0, B.STONE);
    put(west, 29, 1, 16, B.LANTERN);
    const v = verts(mesh(c, [[-1, 0, west]]).opaque).filter((p) => p.ny === 1);
    const atBorder = Math.max(...v.filter((p) => p.x === 0).map((p) => p.block));
    expect(atBorder).toBeGreaterThan(30);
    expect(Math.max(...v.filter((p) => p.x >= 20).map((p) => p.block))).toBe(0);
  });

  it('darkens surfaces under cover with a soft falloff from the opening', () => {
    const c = empty();
    fillLayer(c, 0, B.STONE);
    // A long roofed corridor along x, open only at its west end.
    for (let x = 4; x < 30; x++) {
      for (let z = 9; z <= 13; z++) put(c, x, 4, z, B.STONE);
      for (let y = 1; y <= 3; y++) {
        put(c, x, y, 9, B.STONE);
        put(c, x, y, 13, B.STONE);
      }
    }
    for (let z = 9; z <= 13; z++) for (let y = 1; y <= 3; y++) put(c, 29, y, z, B.STONE);
    const floor = verts(mesh(c).opaque).filter((p) => p.ny === 1 && p.y === 1 && p.z > 10 && p.z < 12);
    const skyAt = (x: number): number => Math.max(...floor.filter((p) => p.x === x).map((p) => p.sky));
    expect(skyAt(6)).toBeLessThan(LIGHT_SCALE);
    expect(skyAt(10)).toBeLessThan(skyAt(6));
    expect(skyAt(14)).toBeLessThan(skyAt(10));
    expect(skyAt(14)).toBeGreaterThan(0);
    expect(floor.filter((p) => p.x >= 20 && p.x <= 28).every((p) => p.sky === 0)).toBe(true);
    // Open ground outside stays fully lit.
    expect(verts(mesh(c).opaque).filter((p) => p.ny === 1 && p.y === 1 && p.x <= 2).every((p) => p.sky === LIGHT_SCALE)).toBe(true);
  });

  it('dims the sea floor with depth', () => {
    const c = empty();
    fillLayer(c, 0, B.STONE);
    for (let y = 1; y <= 12; y++) fillLayer(c, y, B.WATER);
    for (let y = 1; y <= 9; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) put(c, x, y, z, B.STONE);
    const v = verts(mesh(c).opaque).filter((p) => p.ny === 1);
    // Light also comes in sideways from the open neighbours, so compare the darkest (innermost) vertices.
    const shallow = Math.min(...v.filter((p) => p.y === 10).map((p) => p.sky));
    const deep = Math.min(...v.filter((p) => p.y === 1).map((p) => p.sky));
    expect(shallow).toBeLessThan(LIGHT_SCALE);
    expect(shallow).toBe(12 * 4);
    expect(deep).toBeLessThan(shallow);
    expect(deep).toBeGreaterThan(0);
  });

  it('accepts block arrays cut off above their highest layer', () => {
    const c = empty();
    fillLayer(c, 0, B.STONE);
    put(c, 5, 6, 5, B.OAK_LOG);
    expect(topLayer(c)).toBe(7);
    expect(topLayer(empty())).toBe(0);
    const full = mesh(c);
    const cut = meshChunk(0, 0, [null, null, null, null, c.slice(0, 7 * CHUNK_SIZE * CHUNK_SIZE), null, null, null, null]);
    expect(cut.quads).toBe(full.quads);
    expect([...(cut.opaque as MeshPart).positions]).toEqual([...(full.opaque as MeshPart).positions]);
    expect(mesh(empty())).toEqual({ opaque: null, blended: null, detail: null, quads: 0 });
  });

  it('meshes generated chunks within the time budget', () => {
    loadContent();
    const gen = createWorldGenerator(1337);
    const R = 2;
    const blocks = new Map<string, Uint8Array>();
    for (let cz = -R - 1; cz <= R + 1; cz++) for (let cx = -R - 1; cx <= R + 1; cx++) blocks.set(`${cx},${cz}`, gen.generateChunk(cx, cz));
    const hood = (cx: number, cz: number): Uint8Array[] => {
      const out: Uint8Array[] = [];
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) out.push(blocks.get(`${cx + dx},${cz + dz}`) as Uint8Array);
      return out;
    };
    meshChunk(0, 0, hood(0, 0)); // warm up the JIT
    meshChunk(1, 0, hood(1, 0));
    const times: number[] = [];
    const counts: number[] = [];
    for (let cz = -R; cz <= R; cz++) {
      for (let cx = -R; cx <= R; cx++) {
        const input = hood(cx, cz);
        // Best of three: the machine may be busy with other work.
        let best = Infinity;
        let m: ChunkMesh = { opaque: null, blended: null, detail: null, quads: 0 };
        for (let pass = 0; pass < 3; pass++) {
          const t0 = cpuMs();
          m = meshChunk(cx, cz, input);
          best = Math.min(best, cpuMs() - t0);
        }
        times.push(best);
        counts.push(tris(m.opaque) + tris(m.blended) + tris(m.detail));
      }
    }
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    const sorted = [...counts].sort((a, b) => a - b);
    console.log(
      `[mesher] ${times.length} chunks: avg ${avg.toFixed(2)} ms, max ${Math.max(...times).toFixed(2)} ms; ` +
        `triangles min ${sorted[0]}, median ${sorted[sorted.length >> 1]}, max ${sorted[sorted.length - 1]}`,
    );
    expect(avg).toBeLessThanOrEqual(25);
    expect(sorted[sorted.length >> 1]).toBeGreaterThan(0);
  });
});
