import { describe, expect, it } from 'vitest';
import type { Poi, ZoneInfo } from '../../../../sim/world/types';
import { groupLore, groupWaystones } from './data';

const zone = (id: string): ZoneInfo => ({ id, name: id, biome: 'meadow', level: 1, center: { x: 0, z: 0 }, radius: 1, safe: false });
const poi = (id: string, zoneId: string, x: number, z: number): Poi => ({ id, type: 'waystone', name: id, x, y: 0, z, radius: 4, zoneId, level: 1 });
const zoneById = (id: string): ZoneInfo | undefined => (id === 'gone' ? undefined : zone(id));

describe('places data', () => {
  it('lists the waystone at hand first, then lands and stones by distance', () => {
    const groups = groupWaystones([poi('far', 'b', 0, -900), poi('near', 'a', 100, 0), poi('here', 'a', 0, 2), poi('mid', 'b', 0, 300)], { x: 0, z: 0 }, 'here', zoneById);
    expect(groups.map((g) => [g.zone.id, ...g.rows.map((r) => r.poi.id)])).toEqual([['a', 'here', 'near'], ['b', 'mid', 'far']]);
    expect(groups[0]?.rows.map((r) => [r.here, r.distance, r.direction])).toEqual([[true, 2, ''], [false, 100, 'E']]);
    expect(groups[1]?.rows.map((r) => r.direction)).toEqual(['S', 'N']);
  });

  it('groups lore by land and skips lands that no longer resolve', () => {
    const entry = (zoneId: string, x: number) => ({ zoneId, x, y: 0, z: 0, day: 1 });
    const groups = groupLore([entry('b', 1), entry('gone', 2), entry('a', 3), entry('b', 4)], zoneById);
    expect(groups.map((g) => [g.zone.id, g.rows.map((r) => r.x)])).toEqual([['b', [1, 4]], ['a', [3]]]);
  });
});
