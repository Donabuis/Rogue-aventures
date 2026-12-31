import { beforeAll, describe, expect, it } from 'vitest';
import { CHUNK_SIZE, SEA_LEVEL } from '../../../core/constants';
import { B, blockDef } from '../../../content/blocks';
import { loadContent } from '../../../content/load';
import { BIOMES, Bi } from '../../../sim/world/biomes';
import { createWorldGenerator } from '../../../sim/world/generator';
import type { WorldGenerator } from '../../../sim/world/types';
import {
  type BuildRequest, type BuiltLevel, CODE_GLOW, FACE_EAST, FACE_NORTH, FACE_SOUTH, FACE_TOP, FACE_WATER, FACE_WEST, LevelBuilder,
} from './builder';
import { CellSource, HORIZON_SCALE, KIND_LAND, KIND_WATER } from './cells';
import { COVERAGE_REACH, COVERAGE_SIZE, coverageIndex, updateCoverage } from './coverage';
import {
  type FarLayout, type LevelSpec, LAYOUT_HIGH, LAYOUT_MEDIUM, RECENTRE_CELLS, holeFits, isStale, layoutFor, offCentre, snapOrigin,
} from './layout';
import { newShade, shadeCell } from './palette';
import { FarBuildService } from './service';

const SEED = 1337;
let gen: WorldGenerator;
beforeAll(() => {
  loadContent();
  gen = createWorldGenerator(SEED);
});

const layouts: Array<[string, FarLayout]> = [['high', LAYOUT_HIGH], ['medium', LAYOUT_MEDIUM]];

/** A generator with the given terrain and nothing standing on it. */
function flatWorld(height: (x: number, z: number) => number, biome: string): WorldGenerator {
  return Object.assign(Object.create(gen) as WorldGenerator, {
    seed: SEED, surfaceHeight: height, biomeAt: () => biome, poisInArea: () => [],
  });
}

function build(g: WorldGenerator, patch: Partial<BuildRequest> = {}): BuiltLevel {
  const builder = new LevelBuilder(new CellSource(g));
  builder.start({ id: 1, level: 0, cell: 4, half: 8, hole: 0, originX: 0, originZ: 0, range: 1e6, plain: 0, outer: false, ...patch });
  return builder.step(Infinity) as BuiltLevel;
}

interface Quad { x: number; y: number; z: number; h: number; face: number; code: number; width: number; rgb: number }
function quads(level: BuiltLevel): Quad[] {
  const out: Quad[] = [];
  for (let i = 0; i < level.count; i++) {
    const [x, y, z, h] = level.cells.slice(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
    const [r, g, b, code] = level.tints.slice(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
    out.push({ x, y, z, h, face: code & 7, code, width: code >> 4, rgb: (r << 16) | (g << 8) | b });
  }
  return out;
}

describe('ring layout', () => {
  it('has a level edge on a grid line of the next level, wherever the levels are centred', () => {
    for (const [, layout] of layouts) {
      for (let i = 0; i + 1 < layout.levels.length; i++) {
        const fine = layout.levels[i] as LevelSpec;
        const coarse = layout.levels[i + 1] as LevelSpec;
        expect(coarse.cell).toBe(fine.cell * 2);
        for (const p of [0, 3.7, -3.7, 1023.9, -5120.1, 77777]) {
          const edge = snapOrigin(p, fine.cell) + fine.half * fine.cell;
          expect(Math.abs(edge % coarse.cell)).toBe(0);
          expect(Math.abs(p - snapOrigin(p, fine.cell))).toBeLessThanOrEqual(fine.cell);
        }
      }
    }
  });

  it('keeps the hole of each level covered by the finer level while both are within the recentre limit', () => {
    for (const [, layout] of layouts) {
      for (let i = 0; i + 1 < layout.levels.length; i++) {
        const fine = layout.levels[i] as LevelSpec;
        const coarse = layout.levels[i + 1] as LevelSpec;
        const a = RECENTRE_CELLS * fine.cell;
        const b = RECENTRE_CELLS * coarse.cell;
        expect(holeFits(coarse, b, -b, fine, -a, a)).toBe(true);
        expect(holeFits(coarse, 0, 0, fine, coarse.cell * 4, 0)).toBe(false);
      }
    }
  });

  it('reaches the promised ranges and follows the settings', () => {
    expect(LAYOUT_HIGH.range).toBe(1408);
    expect(LAYOUT_MEDIUM.range).toBe(832);
    expect(layoutFor('high', true)).toBe(LAYOUT_HIGH);
    expect(layoutFor('medium', true)).toBe(LAYOUT_MEDIUM);
    expect(layoutFor('low', true)).toBeNull();
    expect(layoutFor('high', false)).toBeNull();
  });
});

describe('incremental updates', () => {
  it('recentres a level only after the player has crossed a grid step, with hysteresis', () => {
    const cell = 16;
    let origin = snapOrigin(0, cell);
    let rebuilds = 0;
    for (let x = 0; x <= 320; x++) {
      if (offCentre(origin, 0, x, 0, cell) > RECENTRE_CELLS) {
        origin = snapOrigin(x, cell);
        rebuilds++;
      }
    }
    expect(rebuilds).toBe(10);
    // Pacing over the place where a new origin became the nearest changes nothing.
    origin = 0;
    for (let i = 0; i < 20; i++) expect(offCentre(origin, 0, cell + (i % 2 ? 3 : -3), 0, cell)).toBeLessThanOrEqual(RECENTRE_CELLS);
  });

  it('treats a teleport as leaving the level behind, but not a walk', () => {
    const spec = LAYOUT_HIGH.levels[0] as LevelSpec;
    expect(isStale(spec, 0, 0, 20, -20)).toBe(false);
    expect(isStale(spec, 0, 0, 500, 0)).toBe(true);
  });
});

describe('cells', () => {
  it('are the same for every level origin and match the generator', () => {
    const a = new CellSource(gen);
    const b = new CellSource(createWorldGenerator(SEED));
    for (let i = 0; i < 300; i++) {
      const cx = ((i * 37) % 200) - 100;
      const cz = ((i * 91) % 200) - 100;
      a.cell(8, cx, cz);
      if (i % 2) b.cell(8, cz, cx);
      b.cell(8, cx, cz);
      expect([b.kind, b.y, b.ground, b.top, b.side, b.boxCount]).toEqual([a.kind, a.y, a.ground, a.top, a.side, a.boxCount]);
      const h = gen.surfaceHeight(cx * 8 + 4, cz * 8 + 4);
      if (a.kind === KIND_LAND) expect(a.ground).toBe(h + 1);
      if (a.kind === KIND_WATER) expect(h).toBeLessThan(SEA_LEVEL - 1);
    }
  });

  it('find the horizon towards the low sun on both sides', () => {
    // A long ridge 100 blocks high, 100 to 160 blocks east of the origin.
    const src = new CellSource(flatWorld((x) => (x >= 100 && x < 160 ? 180 : 80), 'meadow'));
    const h = src.horizon(4, 0, 0, 81);
    expect((h & 255) / HORIZON_SCALE).toBeGreaterThan(0.6);
    expect((h & 255) / HORIZON_SCALE).toBeLessThan(1.1);
    expect(h >> 8).toBe(0);
    expect(src.horizon(4, 60, 0, 81) >> 8).toBeGreaterThan(60);
  });
});

describe('level geometry', () => {
  it('closes every step between cells with side faces, so there are no gaps', () => {
    const height = (x: number, z: number): number => 80 + (Math.floor(x / 4) * 3 + Math.floor(z / 4) * 5) % 7;
    const level = quads(build(flatWorld(height, 'desert')));
    const tops = new Map<string, number>();
    for (const q of level) if (q.face === FACE_TOP) tops.set(`${q.x},${q.z}`, q.y);
    expect(tops.size).toBe(256);
    let steps = 0;
    for (const [key, y] of tops) {
      const [x, z] = key.split(',').map(Number) as [number, number];
      const right = tops.get(`${x + 4},${z}`);
      const below = tops.get(`${x},${z + 4}`);
      for (const [other, high, low, fx, fz] of [[right, FACE_EAST, FACE_WEST, x + 4, z], [below, FACE_SOUTH, FACE_NORTH, x, z + 4]] as const) {
        if (other === undefined || other === y) continue;
        steps++;
        const face = level.find((q) => q.face === (y > other ? high : low) && q.x === fx && q.z === fz);
        expect(face).toBeDefined();
        expect(face!.y).toBeLessThanOrEqual(Math.min(y, other));
        expect(face!.y + face!.h).toBe(Math.max(y, other));
      }
    }
    expect(steps).toBeGreaterThan(200);
  });

  it('leaves out the hole and everything beyond the range', () => {
    const level = quads(build(flatWorld(() => 80, 'desert'), { half: 16, hole: 6, range: 60 }));
    const tops = level.filter((q) => q.face === FACE_TOP);
    for (const q of tops) {
      const x = q.x + 2;
      const z = q.z + 2;
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeGreaterThan(24);
      expect(Math.hypot(x, z)).toBeLessThanOrEqual(60);
    }
  });

  it('hangs a skirt on every chunk line that faces the player', () => {
    const level = quads(build(flatWorld(() => 80, 'desert'), { half: 32 }));
    const skirts = level.filter((q) => q.face !== FACE_TOP);
    expect(skirts.length).toBeGreaterThan(0);
    for (const q of skirts) {
      const line = q.face === FACE_EAST || q.face === FACE_WEST ? q.x : q.z;
      expect(Math.abs(line % CHUNK_SIZE)).toBe(0);
      if (q.face === FACE_WEST) expect(q.x).toBeGreaterThanOrEqual(0);
      if (q.face === FACE_EAST) expect(q.x).toBeLessThanOrEqual(0);
    }
  });

  it('closes the step up to the next coarser level along the outer edge', () => {
    // Low ground inside the fine level, a plateau outside.
    const g = flatWorld((x, z) => (Math.max(Math.abs(x), Math.abs(z)) > 32 ? 95 : 80), 'desert');
    const edge = quads(build(g, { outer: true })).filter((q) => q.face !== FACE_TOP && q.h === 15);
    expect(edge.length).toBe(4 * 16);
  });

  it('draws sea as water at sea level and lava as glowing', () => {
    const sea = quads(build(flatWorld(() => 40, 'ocean')));
    const surface = sea.filter((q) => q.face === FACE_WATER);
    expect(surface.length).toBe(256);
    expect(surface.every((q) => q.y === SEA_LEVEL)).toBe(true);
    // What is left are the faces that close the sea off below the surface along the chunk lines.
    for (const q of sea) if (q.face !== FACE_WATER) expect([(q.face === FACE_EAST || q.face === FACE_WEST ? q.x : q.z) % CHUNK_SIZE, q.y + q.h]).toEqual([0, SEA_LEVEL]);
    const lava = quads(build(flatWorld(() => 40, 'ashlands')));
    expect(lava.every((q) => (q.code & CODE_GLOW) !== 0)).toBe(true);
  });

  it('gives the same result in slices as in one go', async () => {
    const req: BuildRequest = { id: 3, level: 1, cell: 8, half: 16, hole: 4, originX: 64, originZ: -96, range: 1e6, plain: 0, outer: true };
    const whole = build(gen, req);
    const sliced = await new Promise<BuiltLevel>((resolve) => {
      let done = false;
      const service = new FarBuildService(SEED, createWorldGenerator(SEED), (level) => {
        done = true;
        resolve(level);
      }, true);
      expect(service.mode).toBe('main');
      service.build(req);
      expect(service.busy).toBe(true);
      while (!done) service.pump(0);
      expect(service.busy).toBe(false);
    });
    expect(sliced.count).toBe(whole.count);
    expect(sliced.cells).toEqual(whole.cells);
    expect(sliced.tints).toEqual(whole.tints);
    expect(sliced.shades).toEqual(whole.shades);
  });

  it('stays within the triangle budget', () => {
    for (const [name, layout] of layouts) {
      const builder = new LevelBuilder(new CellSource(gen));
      let count = 0;
      layout.levels.forEach((l, i) => {
        builder.start({
          id: i, level: i, cell: l.cell, half: l.half, hole: l.hole, originX: 0, originZ: 0, range: layout.range, plain: 176, outer: i < layout.levels.length - 1,
        });
        count += builder.step(Infinity)!.count;
      });
      expect(count * 2).toBeLessThan(name === 'high' ? 270000 : 70000);
    }
  });
});

describe('cell colours', () => {
  const shade = newShade();
  const look = (biome: number, ground: number, gradient = 0, cell = 4, r = 0xffff): typeof shade => {
    shadeCell(shade, biome, ground, gradient, cell, r, 0, 0);
    return shade;
  };
  const near = (rgb: number, id: number): number => {
    const c = blockDef(id).colorTop ?? blockDef(id).color;
    return Math.max(...[16, 8, 0].map((s) => Math.abs(((rgb >> s) & 255) - ((c >> s) & 255))));
  };

  it('follow the biome', () => {
    expect(near(look(Bi.MEADOW, 75).top, B.GRASS)).toBeLessThan(20);
    expect(near(look(Bi.SAVANNA, 75).top, B.DRY_GRASS)).toBeLessThan(20);
    expect(near(look(Bi.DESERT, 74).top, B.SAND)).toBeLessThan(20);
    expect(near(look(Bi.TUNDRA, 74).top, B.SNOW)).toBeLessThan(20);
    expect(near(look(Bi.SPOREWOOD, 74).top, B.SPORETURF)).toBeLessThan(20);
  });

  it('follow the height: beach, slope, snow cap', () => {
    expect(near(look(Bi.MEADOW, SEA_LEVEL).top, B.SAND)).toBeLessThan(20);
    expect(near(look(Bi.ALPINE, 108).top, B.FROST_GRASS)).toBeLessThan(20);
    expect(near(look(Bi.ALPINE, 160).top, B.SNOW)).toBeLessThan(20);
  });

  it('show bare rock on cliffs, with nothing growing there', () => {
    const cliff = look(Bi.FOREST, 90, 3, 4, 0);
    expect(near(cliff.top, B.STONE)).toBeLessThan(40);
    expect(cliff.raise).toBe(0);
    expect(cliff.boxCount).toBe(0);
  });

  it('vary from cell to cell, and stay inside the cell with everything that stands on it', () => {
    const colours = new Set<number>();
    for (let biome = 0; biome < BIOMES.length; biome++) {
      for (const cell of [4, 8, 16, 32]) {
        for (let i = 0; i < 200; i++) {
          const s = look(biome, 85, 0, cell, Math.imul(i + 1, 0x9e3779b1) >>> 0);
          if (biome === Bi.MEADOW) colours.add(s.top);
          for (let b = 0; b < s.boxCount; b++) {
            const box = s.boxes[b]!;
            expect(box.width).toBeLessThanOrEqual(15);
            expect(box.dx).toBeGreaterThanOrEqual(0);
            expect(box.dz).toBeGreaterThanOrEqual(0);
            expect(box.dx + box.width).toBeLessThanOrEqual(cell);
            expect(box.dz + box.width).toBeLessThanOrEqual(cell);
            expect(box.height).toBeGreaterThan(0);
          }
        }
      }
    }
    expect(colours.size).toBeGreaterThan(50);
  });

  it('raise a forest above the ground, unless the place is cleared', () => {
    let raised = 0;
    for (let i = 0; i < 200; i++) {
      const r = Math.imul(i + 1, 0x9e3779b1) >>> 0;
      if (look(Bi.FOREST, 85, 0, 8, r).raise > 0) raised++;
      shadeCell(shade, Bi.FOREST, 85, 0, 8, r, 0, 0, true);
      expect(shade.raise + shade.boxCount).toBe(0);
    }
    expect(raised).toBeGreaterThan(120);
  });
});

describe('coverage texture', () => {
  it('addresses chunks toroidally without collisions around the player', () => {
    expect(coverageIndex(0, 0)).toBe(0);
    expect(coverageIndex(-1, -1)).toBe(COVERAGE_SIZE * COVERAGE_SIZE - 1);
    expect(coverageIndex(COVERAGE_SIZE + 3, 2)).toBe(coverageIndex(3, 2));
    const seen = new Set<number>();
    for (let z = -COVERAGE_REACH; z <= COVERAGE_REACH; z++) for (let x = -COVERAGE_REACH; x <= COVERAGE_REACH; x++) seen.add(coverageIndex(500 + x, -700 + z));
    expect(seen.size).toBe((2 * COVERAGE_REACH + 1) ** 2);
  });

  it('ramps up as chunks appear and clears at once when they go', () => {
    const data = new Uint8Array(COVERAGE_SIZE * COVERAGE_SIZE);
    const meshed = new Set(['10,-4']);
    const is = (x: number, z: number): boolean => meshed.has(`${x},${z}`);
    const at = coverageIndex(10, -4);
    expect(updateCoverage(data, 8, -5, 10, 0.1, is)).toBe(true);
    expect(data[at]).toBeGreaterThan(0);
    expect(data[at]).toBeLessThan(255);
    for (let i = 0; i < 10; i++) updateCoverage(data, 8, -5, 10, 0.1, is);
    expect(data[at]).toBe(255);
    expect(updateCoverage(data, 8, -5, 10, 0.1, is)).toBe(false);
    expect(data.reduce((n, v) => n + (v > 0 ? 1 : 0), 0)).toBe(1);
    meshed.clear();
    expect(updateCoverage(data, 8, -5, 10, 0.1, is)).toBe(true);
    expect(data[at]).toBe(0);
  });

  it('never claims a chunk outside the detailed radius', () => {
    const data = new Uint8Array(COVERAGE_SIZE * COVERAGE_SIZE);
    updateCoverage(data, 0, 0, 2, 10, () => true);
    expect(data.reduce((n, v) => n + (v > 0 ? 1 : 0), 0)).toBe(25);
  });
});
