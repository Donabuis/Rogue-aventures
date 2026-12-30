import { describe, expect, it } from 'vitest';
import { CHUNK_SIZE, SEA_LEVEL } from '../../../core/constants';
import { B, BLOCK_BY_ID, BLOCK_CLIMBABLE, BLOCK_SOLID } from '../../../content/blocks';
import { CREATURES } from '../../creatures/content/creatures';
import { createWorldGenerator, zoneAnchor } from '../generator';
import type { Poi, PoiMarker, WorldGenerator, ZoneInfo } from '../types';
import type { Blueprint } from './blueprint';
import { MINOR_PLACE_TYPES, NPC_ROLES, SETTLEMENTS, SETTLEMENT_TYPES, STATION_KINDS, landPlaces, structuresOf } from './index';

const SEEDS = [1337, 20240611, 77];

/** Lazily generated chunk data, for reading single blocks of the real world. */
class Probe {
  private readonly chunks = new Map<string, Uint8Array>();

  constructor(readonly gen: WorldGenerator) {}

  get(x: number, y: number, z: number): number {
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const key = `${cx},${cz}`;
    let blocks = this.chunks.get(key);
    if (!blocks) {
      if (this.chunks.size >= 48) this.chunks.clear();
      this.chunks.set(key, (blocks = this.gen.generateChunk(cx, cz)));
    }
    return blocks[(x - cx * CHUNK_SIZE) | ((z - cz * CHUNK_SIZE) << 5) | (y << 10)];
  }
}

/** The zones in the square of cells within `reach` of the origin cell. */
function zonesAround(gen: WorldGenerator, reach: number): ZoneInfo[] {
  const out: ZoneInfo[] = [];
  for (let cz = -reach; cz <= reach; cz++) {
    for (let cx = -reach; cx <= reach; cx++) out.push(gen.zoneById(`z:${cx}:${cz}`) as ZoneInfo);
  }
  return out;
}

/** One land of every biome (the first found going outwards from the origin), so every building style is exercised. */
function zonePerBiome(gen: WorldGenerator): ZoneInfo[] {
  const found = new Map<string, ZoneInfo>();
  for (let r = 2; r <= 9; r++) {
    for (const zone of zonesAround(gen, r)) {
      if (zone.biome !== 'ocean' && !found.has(zone.biome)) found.set(zone.biome, zone);
    }
  }
  return [...found.values()];
}

/** The lands whose blocks the detailed checks read: around the origin for every seed, plus one of each biome. */
function sampleLands(): Array<{ gen: WorldGenerator; probe: Probe; zones: ZoneInfo[] }> {
  return SEEDS.map((seed, i) => {
    const gen = createWorldGenerator(seed);
    return { gen, probe: new Probe(gen), zones: i === 0 ? [...zonesAround(gen, 1), ...zonePerBiome(gen)] : zonesAround(gen, 1) };
  });
}

const blueprintOf = (gen: WorldGenerator, poi: Poi): Blueprint => {
  const field = structuresOf(gen);
  const planned = field.find(poi.id);
  if (!planned) throw new Error(`no plan for ${poi.id}`);
  return field.blueprint(planned);
};

const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const passable = (id: number): boolean => BLOCK_SOLID[id] === 0 || id === B.SEALED_DOOR;
/** Trunks of trees, giant mushrooms and cacti: what must not grow on a structure's pad (canopies may overhang it). */
const isTrunk = (id: number): boolean => BLOCK_BY_ID[id].tags.includes('wood');

describe('determinism', () => {
  it('builds byte-identical chunks whatever the order, also across structures that span chunks', () => {
    for (const seed of SEEDS) {
      const ref = createWorldGenerator(seed);
      const land = landPlaces(ref, ref.zoneAt(0, 0));
      const coords: Array<[number, number]> = [];
      for (const poi of [land.settlement, land.lair, land.dungeons[0], land.minor[0]]) {
        const p = poi as Poi;
        const cx = Math.floor(p.x / CHUNK_SIZE);
        const cz = Math.floor(p.z / CHUNK_SIZE);
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) coords.push([cx + dx, cz + dz]);
      }
      const forward = coords.map(([cx, cz]) => ref.generateChunk(cx, cz));
      const other = createWorldGenerator(seed);
      const backward = [...coords].reverse().map(([cx, cz]) => other.generateChunk(cx, cz)).reverse();
      coords.forEach(([cx, cz], i) => {
        expect(same(forward[i], backward[i]), `seed ${seed} chunk ${cx},${cz} in reverse order`).toBe(true);
        // A generator that has seen nothing else must agree too: no chunk depends on its neighbours having been built.
        if (i % 4 === 0) expect(same(forward[i], createWorldGenerator(seed).generateChunk(cx, cz)), `seed ${seed} chunk ${cx},${cz} alone`).toBe(true);
      });
    }
  });

  it('puts every block of a structure into the world exactly as built, on both sides of chunk seams', () => {
    for (const seed of SEEDS) {
      const gen = createWorldGenerator(seed);
      const probe = new Probe(gen);
      const land = landPlaces(gen, gen.zoneAt(0, 0));
      let cells = 0;
      let seams = 0;
      for (const poi of land.all) {
        const bp = blueprintOf(gen, poi);
        for (let y = bp.y0; y < bp.y0 + bp.sy; y++) {
          for (let z = bp.z0; z < bp.z0 + bp.sz; z++) {
            for (let x = bp.x0; x < bp.x0 + bp.sx; x++) {
              const want = bp.at(x, y, z);
              if (want < 0) continue;
              cells++;
              if ((x & 31) === 0 || (x & 31) === 31 || (z & 31) === 0 || (z & 31) === 31) seams++;
              if (probe.get(x, y, z) !== want) expect.fail(`${poi.id}: block at ${x},${y},${z} is ${probe.get(x, y, z)}, built as ${want}`);
            }
          }
        }
      }
      expect(cells).toBeGreaterThan(20000);
      expect(seams).toBeGreaterThan(500);
    }
  });
});

describe('land planning', () => {
  it('gives every land a settlement, a Warden lair, dungeons and minor places that do not overlap', () => {
    let lands = 0;
    let oceanPlaces = 0;
    const sizes = new Set<string>();
    const lairKinds = new Set<string>();
    for (const seed of SEEDS) {
      const gen = createWorldGenerator(seed);
      const everything: Poi[] = [];
      for (const zone of zonesAround(gen, 2)) {
        const land = landPlaces(gen, zone);
        everything.push(...land.all);
        for (const p of land.all) {
          expect(gen.zoneAt(p.x, p.z).id, `${p.id} lies in its zone`).toBe(zone.id);
          expect(p.id).toMatch(new RegExp(`^poi:${p.type}:-?\\d+:-?\\d+:\\d+$`));
          expect(p.name.length).toBeGreaterThan(3);
          expect(p.y).toBe(gen.surfaceHeight(p.x, p.z) + 1);
          expect(p.y).toBeGreaterThan(SEA_LEVEL);
        }
        if (zone.biome === 'ocean') {
          expect(land.all.length).toBeLessThanOrEqual(1);
          oceanPlaces += land.all.length;
          continue;
        }
        lands++;
        const where = `seed ${seed} ${zone.id} (${zone.biome})`;
        expect(land.all.filter((p) => SETTLEMENT_TYPES.includes(p.type)).length, where).toBe(1);
        const town = land.settlement as Poi;
        const anchor = zoneAnchor(gen, zone);
        expect([town.x, town.y, town.z]).toEqual([anchor.x, anchor.y, anchor.z]);
        expect(town.level).toBe(zone.level);
        expect(town.radius).toBe(SETTLEMENTS[town.type as 'town'].r);
        sizes.add(town.type);
        expect(land.all.filter((p) => p.type === 'boss_lair').length, where).toBe(1);
        const lair = land.lair as Poi;
        expect(lair.level).toBe(zone.level + 2);
        expect(Math.hypot(lair.x - town.x, lair.z - town.z), `${where} lair distance`).toBeGreaterThan(100);
        lairKinds.add(lair.variant ?? '');
        expect(land.dungeons.length, where).toBeGreaterThanOrEqual(1);
        expect(land.dungeons.length).toBeLessThanOrEqual(2);
        for (const d of land.dungeons) expect(d.level).toBe(zone.level + 1);
        expect(land.minor.length, `${where} minor places`).toBeGreaterThanOrEqual(4);
        expect(land.minor.length).toBeLessThanOrEqual(7);
        expect(land.waystones.length, where).toBeGreaterThanOrEqual(1);
        expect(new Set(land.all.map((p) => p.name)).size, `${where} names`).toBeGreaterThanOrEqual(land.all.length - 1);
        for (const p of land.all) expect(MINOR_PLACE_TYPES.includes(p.type) || SETTLEMENT_TYPES.includes(p.type) || ['boss_lair', 'dungeon', 'waystone'].includes(p.type)).toBe(true);

        const detail = gen.poiDetail(town.id);
        const markers = detail?.markers ?? [];
        const npcs = markers.filter((m) => m.type === 'npc').map((m) => m.key);
        expect(markers.filter((m) => m.type === 'waystone').length, `${where} waystone`).toBe(1);
        expect(markers.filter((m) => m.type === 'questboard').length, `${where} quest board`).toBe(1);
        expect(npcs, where).toContain('vendor');
        expect(npcs, where).toContain('questgiver');
        expect(markers.filter((m) => m.type === 'bed').length, `${where} beds`).toBeGreaterThanOrEqual(1);
        const buildings = blueprintOf(gen, town).doors.length;
        expect(buildings, `${where} buildings of a ${town.type}`).toBeGreaterThanOrEqual(SETTLEMENTS[town.type as 'town'].minBuildings);
        expect(buildings).toBeLessThanOrEqual(SETTLEMENTS[town.type as 'town'].maxBuildings);
        const lairMarkers = gen.poiDetail(lair.id)?.markers ?? [];
        expect(lairMarkers.filter((m) => m.type === 'boss' && m.key === '').length, `${where} altar`).toBe(1);
      }
      for (let i = 0; i < everything.length; i++) {
        for (let j = i + 1; j < everything.length; j++) {
          const a = everything[i];
          const b = everything[j];
          expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.id} and ${b.id} overlap`).toBeGreaterThanOrEqual(a.radius + b.radius);
        }
      }
      expect(new Set(everything.map((p) => p.id)).size).toBe(everything.length);
    }
    expect(lands).toBeGreaterThan(55);
    expect(sizes.size).toBe(3);
    expect(lairKinds.size).toBeGreaterThanOrEqual(2);
    expect(oceanPlaces).toBeGreaterThanOrEqual(0);
  });

  it('answers poisInArea consistently with zoneAt, poiDetail and smaller rectangles', () => {
    const gen = createWorldGenerator(SEEDS[0]);
    const all = gen.poisInArea(-1300, -1300, 1300, 1300);
    expect(all.length).toBeGreaterThan(150);
    expect(gen.poisInArea(-1300, -1300, 1300, 1300)).toEqual(all);
    expect(createWorldGenerator(SEEDS[0]).poisInArea(-1300, -1300, 1300, 1300)).toEqual(all);
    for (const p of all) expect(gen.zoneAt(p.x, p.z).id).toBe(p.zoneId);
    for (const [x0, z0, x1, z1] of [[-48, -48, 48, 48], [100, -300, 420, 10], [-700, 200, -300, 900], [0, 0, 0, 0]]) {
      const part = gen.poisInArea(x0, z0, x1, z1);
      expect(part).toEqual(all.filter((p) => p.x >= x0 && p.x <= x1 && p.z >= z0 && p.z <= z1));
    }
    const origin = gen.zoneAt(0, 0);
    expect(gen.poisInArea(origin.center.x, origin.center.z, origin.center.x, origin.center.z).map((p) => p.type)).toEqual(['town']);
    for (const p of all.slice(0, 40)) expect(gen.poiDetail(p.id)?.poi).toEqual(p);
    expect(gen.poiDetail('poi:town:0:0:7')).toBeUndefined();
    expect(gen.poiDetail('poi:town:0:0:999')).toBeUndefined();
    expect(gen.poiDetail('nonsense')).toBeUndefined();
    // Callers may keep and change what they get without disturbing the generator.
    const detail = gen.poiDetail(all[0].id);
    detail?.markers.splice(0);
    expect(gen.poiDetail(all[0].id)?.markers.length).toBeGreaterThan(0);

    const t0 = performance.now();
    let found = 0;
    for (let i = 0; i < 2000; i++) found += gen.poisInArea(i - 1048, -48, i - 952, 48).length;
    const each = (performance.now() - t0) / 2000;
    console.log(`poisInArea (96 x 96, warm): ${(each * 1000).toFixed(1)} us per query`);
    expect(found).toBeGreaterThan(0);
    expect(each).toBeLessThan(0.5);
  });
});

describe('the starting town', () => {
  it('has every NPC role, all six stations, beds and a clear spawn on the plaza', () => {
    for (const seed of [...SEEDS, 1, 2, 3, 4, 5, 6, 7]) {
      const gen = createWorldGenerator(seed);
      const town = landPlaces(gen, gen.zoneAt(0, 0)).settlement as Poi;
      expect(town.type, `seed ${seed}`).toBe('town');
      const markers = gen.poiDetail(town.id)?.markers ?? [];
      const roles = new Set(markers.filter((m) => m.type === 'npc').map((m) => m.key));
      for (const role of NPC_ROLES) expect(roles.has(role), `seed ${seed} has a ${role}`).toBe(true);
      const stations = new Set(markers.filter((m) => m.type === 'station').map((m) => m.key));
      for (const kind of STATION_KINDS) expect(stations.has(kind), `seed ${seed} has a ${kind}`).toBe(true);
      expect(stations.has('stable')).toBe(true);
      expect(markers.filter((m) => m.type === 'bed').length).toBeGreaterThanOrEqual(6);
      expect(blueprintOf(gen, town).doors.length, `seed ${seed} buildings`).toBeGreaterThanOrEqual(12);
      const spawn = gen.findSpawn();
      const waystone = markers.find((m) => m.type === 'waystone') as PoiMarker;
      expect(Math.hypot(spawn.x - waystone.x, spawn.z - waystone.z)).toBeLessThan(3);
      expect(spawn.y).toBe(gen.surfaceHeight(spawn.x, spawn.z) + 1);
    }
  });
});

describe('markers and doors', () => {
  it('places every marker on a standable spot and on the block it stands for', () => {
    const creatures = new Set(CREATURES.map((c) => c.key));
    const seen = new Map<string, number>();
    const biomes = new Set<string>();
    for (const { gen, probe, zones } of sampleLands()) {
      for (const zone of zones) {
        biomes.add(zone.biome);
        for (const poi of landPlaces(gen, zone).all) {
          const detail = gen.poiDetail(poi.id);
          expect(detail).toBeDefined();
          for (const m of detail?.markers ?? []) {
            const x = Math.floor(m.x);
            const z = Math.floor(m.z);
            const where = `${poi.id} ${m.type}:${m.key ?? ''} at ${x},${m.y},${z}`;
            const below = probe.get(x, m.y - 1, z);
            expect(Number.isInteger(m.y), where).toBe(true);
            expect(BLOCK_SOLID[below], `${where} stands on ${BLOCK_BY_ID[below].key}`).toBe(1);
            expect(probe.get(x, m.y, z), `${where} feet`).toBe(B.AIR);
            expect(probe.get(x, m.y + 1, z), `${where} head`).toBe(B.AIR);
            expect(Math.hypot(m.x - poi.x, m.z - poi.z), `${where} inside the place`).toBeLessThanOrEqual(poi.radius + 2);
            seen.set(m.type, (seen.get(m.type) ?? 0) + 1);
            switch (m.type) {
              case 'waystone':
                expect(below, where).toBe(B.WAYSTONE);
                break;
              case 'questboard':
                expect(below, where).toBe(B.QUEST_BOARD);
                break;
              case 'bed':
                expect(below, where).toBe(B.BED);
                break;
              case 'chest':
                expect(below, where).toBe(B.TREASURE_CHEST);
                expect(['key', 'chest:common', 'chest:rare', 'chest:epic'].indexOf(m.key ?? ''), where).toBe(m.n);
                break;
              case 'lore':
                expect(below, where).toBe(B.RUNE_STONE);
                break;
              case 'station':
                expect(BLOCK_BY_ID[below].interact, where).toBe(m.key);
                break;
              case 'boss':
                if (poi.type === 'boss_lair') expect(below, where).toBe(B.BOSS_ALTAR);
                expect(m.key, where).toBe('');
                break;
              case 'spawner':
                expect(m.key === '' || creatures.has(m.key ?? '?'), `${where} names a creature`).toBe(true);
                expect(m.n, where).toBeGreaterThanOrEqual(1);
                break;
              case 'npc':
                expect(NPC_ROLES as readonly string[], where).toContain(m.key);
                break;
              default:
                break;
            }
          }
        }
      }
    }
    expect(biomes.size).toBe(12);
    for (const type of ['npc', 'chest', 'spawner', 'boss', 'entrance', 'waystone', 'questboard', 'station', 'bed', 'lore']) {
      expect(seen.get(type) ?? 0, `${type} markers`).toBeGreaterThan(5);
    }
  });

  it('keeps every doorway two blocks high with room to stand on both sides', () => {
    let doors = 0;
    for (const { gen, probe, zones } of sampleLands()) {
      for (const zone of zones) {
        for (const poi of landPlaces(gen, zone).all) {
          for (const d of blueprintOf(gen, poi).doors) {
            const where = `${poi.id} door at ${d.x},${d.y},${d.z}`;
            for (const step of [-1, 0, 1]) {
              const x = d.x + d.outX * step;
              const z = d.z + d.outZ * step;
              expect(BLOCK_SOLID[probe.get(x, d.y, z)], `${where} step ${step} feet`).toBe(0);
              expect(BLOCK_SOLID[probe.get(x, d.y + 1, z)], `${where} step ${step} head`).toBe(0);
              expect(BLOCK_SOLID[probe.get(x, d.y - 1, z)], `${where} step ${step} floor`).toBe(1);
            }
            doors++;
          }
        }
      }
    }
    expect(doors).toBeGreaterThan(150);
  });

  it('lets someone walk from the plaza through the doors to every NPC, bed and station of a settlement', () => {
    let reachedMarkers = 0;
    for (const { gen, probe, zones } of sampleLands()) {
      for (const zone of zones) {
        const town = landPlaces(gen, zone).settlement;
        if (!town) continue;
        const reach = town.radius + 2;
        const key = (x: number, y: number, z: number): number => (x - town.x + 64) + (z - town.z + 64) * 128 + (y - town.y + 32) * 16384;
        const stand = (x: number, y: number, z: number): boolean =>
          BLOCK_SOLID[probe.get(x, y - 1, z)] === 1 && BLOCK_SOLID[probe.get(x, y, z)] === 0 && BLOCK_SOLID[probe.get(x, y + 1, z)] === 0;
        const walked = new Set<number>([key(town.x, town.y, town.z + 2)]);
        const queue: Array<[number, number, number]> = [[town.x, town.y, town.z + 2]];
        while (queue.length > 0) {
          const [x, y, z] = queue.pop() as [number, number, number];
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            for (const dy of [-1, 0, 1]) {
              const nx = x + dx;
              const ny = y + dy;
              const nz = z + dz;
              if (Math.hypot(nx - town.x, nz - town.z) > reach || walked.has(key(nx, ny, nz)) || !stand(nx, ny, nz)) continue;
              // Stepping up or down needs head room over the lower of the two cells.
              if (dy === 1 && BLOCK_SOLID[probe.get(x, y + 2, z)] === 1) continue;
              if (dy === -1 && BLOCK_SOLID[probe.get(nx, y + 1, nz)] === 1) continue;
              walked.add(key(nx, ny, nz));
              queue.push([nx, ny, nz]);
            }
          }
        }
        for (const m of gen.poiDetail(town.id)?.markers ?? []) {
          const x = Math.floor(m.x);
          const z = Math.floor(m.z);
          const where = `${town.id} (${zone.biome}) ${m.type}:${m.key ?? ''} at ${x},${m.y},${z}`;
          if (m.type === 'npc') {
            expect(walked.has(key(x, m.y, z)), `${where} can be walked to`).toBe(true);
          } else {
            // Markers on blocks: someone can stand next to the block.
            let beside = false;
            for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (let dy = -2; dy <= 0; dy++) beside ||= walked.has(key(x + dx, m.y + dy, z + dz));
            expect(beside, `${where} can be reached`).toBe(true);
          }
          reachedMarkers++;
        }
      }
    }
    expect(reachedMarkers).toBeGreaterThan(600);
  });

  it('stands lairs on flat, open arenas with altar, beacon and braziers', () => {
    const kinds = new Set<string>();
    for (const { gen, probe, zones } of sampleLands()) {
      for (const zone of zones) {
        const lair = landPlaces(gen, zone).lair;
        if (!lair) continue;
        kinds.add(lair.variant ?? '');
        const count = new Map<number, number>();
        const floor = lair.y - 1;
        let open = 0;
        for (let dz = -26; dz <= 26; dz++) {
          for (let dx = -26; dx <= 26; dx++) {
            for (let y = floor - 1; y <= floor + 9; y++) {
              const id = probe.get(lair.x + dx, y, lair.z + dz);
              count.set(id, (count.get(id) ?? 0) + 1);
            }
            // The fighting floor: level ground with head room, apart from the altar and the fires.
            if (dx * dx + dz * dz > 144) continue;
            expect(gen.surfaceHeight(lair.x + dx, lair.z + dz), `${lair.id} floor at ${dx},${dz}`).toBe(floor);
            if (probe.get(lair.x + dx, floor + 1, lair.z + dz) === B.AIR && probe.get(lair.x + dx, floor + 2, lair.z + dz) === B.AIR) open++;
          }
        }
        expect(count.get(B.BOSS_ALTAR), `${lair.id} altar`).toBe(1);
        expect(count.get(B.BEACON_UNLIT), `${lair.id} beacon`).toBe(1);
        expect(count.get(B.BRAZIER) ?? 0, `${lair.id} braziers`).toBeGreaterThanOrEqual(4);
        expect(open, `${lair.id} open floor`).toBeGreaterThan(425);
        const boss = gen.poiDetail(lair.id)?.markers.find((m) => m.type === 'boss') as PoiMarker;
        expect([Math.floor(boss.x), boss.y, Math.floor(boss.z)]).toEqual([lair.x, lair.y + 1, lair.z]);
      }
    }
    expect([...kinds].sort()).toEqual(['hall', 'pit', 'ring']);
  });
});

describe('dungeons', () => {
  it('are connected from the entrance to the final chamber, enclosed, and furnished as designed', () => {
    let dungeons = 0;
    let twoLevel = 0;
    let dark = 0;
    let lit = 0;
    let spikes = 0;
    for (const { gen, probe, zones } of sampleLands()) {
      const seed = gen.seed;
      for (const zone of zones) {
        for (const poi of landPlaces(gen, zone).dungeons) {
          const bp = blueprintOf(gen, poi);
          const layout = bp.dungeon;
          if (!layout) throw new Error(`${poi.id} has no layout`);
          const where = `seed ${seed} ${poi.id} (${poi.variant})`;
          dungeons++;
          expect(layout.rooms.length, where).toBeGreaterThanOrEqual(6);
          expect(layout.rooms.length, where).toBeLessThanOrEqual(12);
          if (new Set(layout.rooms.map((r) => r.level)).size === 2) twoLevel++;
          expect(layout.rooms.filter((r) => r.kind === 'entry').length).toBe(1);
          expect(layout.rooms.filter((r) => r.kind === 'final').length).toBe(1);
          expect(layout.rooms.filter((r) => r.kind === 'key').length, `${where} key room`).toBe(1);
          expect(layout.sealed, `${where} sealed door`).toBe(2);
          dark += layout.rooms.filter((r) => !r.lit).length;
          lit += layout.rooms.filter((r) => r.lit).length;
          expect(new Set(layout.rooms.map((r) => `${r.hx}x${r.hz}x${r.height}`)).size, `${where} room sizes`).toBeGreaterThanOrEqual(3);

          const markers = gen.poiDetail(poi.id)?.markers ?? [];
          const boss = markers.filter((m) => m.type === 'boss');
          expect(boss.length, where).toBe(1);
          const chests = markers.filter((m) => m.type === 'chest').map((m) => m.key);
          expect(chests.filter((k) => k === 'key').length, where).toBe(1);
          expect(chests.filter((k) => k === 'chest:epic').length, where).toBe(1);
          expect(markers.filter((m) => m.type === 'spawner').length, `${where} spawners`).toBeGreaterThanOrEqual(Math.ceil(layout.rooms.length / 2));
          expect(markers.filter((m) => m.type === 'entrance').length).toBe(1);
          const final = layout.rooms.find((r) => r.kind === 'final') as (typeof layout.rooms)[number];
          expect([Math.floor(boss[0].x), boss[0].y, Math.floor(boss[0].z)]).toEqual([final.x, final.floor + 1, final.z]);

          // Flood the open space from the foot of the entrance shaft, staying below the surface building.
          const top = poi.y - 2;
          const key = (x: number, y: number, z: number): number => (x - bp.x0) + (z - bp.z0) * 256 + (y - bp.y0) * 65536;
          const reached = new Set<number>();
          const queue: Array<[number, number, number]> = [[layout.entry.x, layout.entry.y, layout.entry.z]];
          reached.add(key(layout.entry.x, layout.entry.y, layout.entry.z));
          let sealedSeen = 0;
          while (queue.length > 0) {
            const [x, y, z] = queue.pop() as [number, number, number];
            const id = probe.get(x, y, z);
            if (bp.at(x, y, z) !== id) expect.fail(`${where}: open space at ${x},${y},${z} (${BLOCK_BY_ID[id].key}) is not part of the dungeon`);
            if (id === B.SEALED_DOOR) sealedSeen++;
            if (id === B.SPIKES) spikes++;
            for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
              const nx = x + dx;
              const ny = y + dy;
              const nz = z + dz;
              if (ny > top || reached.has(key(nx, ny, nz)) || !passable(probe.get(nx, ny, nz))) continue;
              reached.add(key(nx, ny, nz));
              queue.push([nx, ny, nz]);
            }
          }
          expect(sealedSeen, `${where} sealed door blocks in the way`).toBe(2);
          for (const room of layout.rooms) {
            expect(reached.has(key(room.x, room.floor + 2, room.z)), `${where} ${room.kind} room is connected`).toBe(true);
            expect(room.height, where).toBeGreaterThanOrEqual(3);
            for (let dz = -room.hz; dz <= room.hz; dz++) {
              for (let dx = -room.hx; dx <= room.hx; dx++) {
                const under = probe.get(room.x + dx, room.floor, room.z + dz);
                expect(BLOCK_SOLID[under] === 1 || under === B.LADDER, `${where} floor`).toBe(true);
                const above = probe.get(room.x + dx, room.floor + room.height + 1, room.z + dz);
                expect(BLOCK_SOLID[above] === 1 || above === B.LADDER, `${where} ceiling`).toBe(true);
              }
            }
            // Head room: the middle of every room is clear for its full height.
            for (let dy = 1; dy <= room.height; dy++) expect(passable(probe.get(room.x, room.floor + dy, room.z))).toBe(true);
          }
          // The shaft is one unbroken ladder from the entry room to the surface building.
          for (let y = layout.entry.y; y <= poi.y; y++) expect(probe.get(layout.entry.x, y, layout.entry.z), `${where} ladder at y ${y}`).toBe(B.LADDER);

          // Walk it: someone two blocks tall, stepping up or down one block and climbing ladders, reaches the final chamber.
          const stand = (x: number, y: number, z: number): boolean =>
            passable(probe.get(x, y, z)) && passable(probe.get(x, y + 1, z)) &&
            (BLOCK_SOLID[probe.get(x, y - 1, z)] === 1 || BLOCK_CLIMBABLE[probe.get(x, y, z)] === 1 || BLOCK_CLIMBABLE[probe.get(x, y - 1, z)] === 1);
          const walked = new Set<number>([key(layout.entry.x, layout.entry.y, layout.entry.z)]);
          const steps: Array<[number, number, number]> = [[layout.entry.x, layout.entry.y, layout.entry.z]];
          while (steps.length > 0) {
            const [x, y, z] = steps.pop() as [number, number, number];
            const moves: Array<[number, number, number]> = [];
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const dy of [-1, 0, 1]) moves.push([x + dx, y + dy, z + dz]);
            if (BLOCK_CLIMBABLE[probe.get(x, y, z)] === 1 || BLOCK_CLIMBABLE[probe.get(x, y - 1, z)] === 1) moves.push([x, y + 1, z], [x, y - 1, z]);
            for (const [nx, ny, nz] of moves) {
              if (ny > top || walked.has(key(nx, ny, nz)) || !stand(nx, ny, nz)) continue;
              walked.add(key(nx, ny, nz));
              steps.push([nx, ny, nz]);
            }
          }
          expect(walked.has(key(final.x, final.floor + 1, final.z)), `${where} final chamber can be walked to`).toBe(true);
          for (const m of markers) {
            if (m.type !== 'entrance') expect(walked.has(key(Math.floor(m.x), m.y, Math.floor(m.z))), `${where} ${m.type} marker can be walked to`).toBe(true);
          }
        }
      }
    }
    expect(dungeons).toBeGreaterThan(20);
    expect(twoLevel).toBeGreaterThan(3);
    expect(twoLevel).toBeLessThan(dungeons);
    expect(dark).toBeGreaterThan(dungeons);
    expect(lit).toBeGreaterThan(dungeons * 2);
    expect(spikes).toBeGreaterThan(10);
  });
});

describe('terrain integration', () => {
  it('levels the ground under structures and keeps trees, caves and water out of them', () => {
    for (const { gen, probe, zones } of sampleLands()) {
      for (const zone of zones) {
        const land = landPlaces(gen, zone);
        // Small places stand on level pads as wide as their footprint, clear of anything that grew there.
        for (const p of [...land.minor, ...land.waystones]) {
          if (p.type === 'mine' || p.type === 'treasure') continue;
          const bp = blueprintOf(gen, p);
          for (let dz = -p.radius; dz <= p.radius; dz++) {
            for (let dx = -p.radius; dx <= p.radius; dx++) {
              if (dx * dx + dz * dz > p.radius * p.radius) continue;
              expect(gen.surfaceHeight(p.x + dx, p.z + dz), `${p.id} pad at ${dx},${dz}`).toBe(p.y - 1);
              const on = probe.get(p.x + dx, p.y, p.z + dz);
              if (bp.at(p.x + dx, p.y, p.z + dz) < 0) expect(isTrunk(on), `${p.id} has ${BLOCK_BY_ID[on].key} at ${dx},${dz}`).toBe(false);
            }
          }
        }
        const town = land.settlement;
        if (!town) continue;
        const r = town.radius;
        const bp = blueprintOf(gen, town);
        expect(town.y).toBeGreaterThan(SEA_LEVEL);
        for (let dz = -r; dz <= r; dz += 3) {
          for (let dx = -r; dx <= r; dx += 3) {
            if (dx * dx + dz * dz > r * r) continue;
            const x = town.x + dx;
            const z = town.z + dz;
            const h = gen.surfaceHeight(x, z);
            expect(Math.abs(h + 1 - town.y), `${town.id} pad at ${dx},${dz}`).toBeLessThanOrEqual(zone.biome === 'alpine' ? 2 : 0);
            // The reported surface is solid ground or floor, with no tree trunk, cave or water in it or under it.
            for (let y = h - 3; y <= h; y++) {
              const id = probe.get(x, y, z);
              expect(BLOCK_SOLID[id], `${town.id} ground at ${dx},${y - h},${dz} is ${BLOCK_BY_ID[id].key}`).toBe(1);
            }
            // Where nothing was built on the pad, no tree, giant mushroom or cactus stands on it either.
            const on = probe.get(x, h + 1, z);
            if (bp.at(x, h + 1, z) < 0) expect(isTrunk(on), `${town.id} has ${BLOCK_BY_ID[on].key} at ${dx},${dz}`).toBe(false);
          }
        }
      }
    }
  });

  it('generates chunks with structures within the time budget', () => {
    const gen = createWorldGenerator(SEEDS[0]);
    gen.generateChunk(40, 40);
    const t0 = performance.now();
    let n = 0;
    for (let cz = -7; cz <= 6; cz++) for (let cx = -7; cx <= 6; cx++, n++) gen.generateChunk(cx, cz);
    const avg = (performance.now() - t0) / n;
    console.log(`generateChunk with structures: ${avg.toFixed(2)} ms average over the ${n} chunks of the starting land (target 30 ms)`);
    expect(avg).toBeLessThan(30);

    const t1 = performance.now();
    let sum = 0;
    for (let i = 0; i < 20000; i++) sum += gen.surfaceHeight((i % 200) - 100, Math.floor(i / 200) - 50);
    const each = ((performance.now() - t1) / 20000) * 1000;
    console.log(`surfaceHeight over the starting town: ${each.toFixed(2)} us per column`);
    expect(sum).toBeGreaterThan(0);
    expect(each).toBeLessThan(100);
  });
});
