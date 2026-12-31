/** Pure data shaping for the places windows. No DOM access, so it runs in Node tests. */
import type { Poi, ZoneInfo } from '../../../../sim/world/types';
import type { LoreEntry } from '../../../../sim/places/types';
import { bearingFromYaw, compassPoint } from '../../format';
import { yawFromDir } from '../../../../core/math';

export interface WaystoneRow {
  poi: Poi;
  /** Whole blocks from the player. */
  distance: number;
  /** Compass direction from the player ("NE"), or '' when standing at it. */
  direction: string;
  here: boolean;
}

export interface LandGroup<T> {
  zone: ZoneInfo;
  rows: T[];
}

/** Attuned waystones by land: the land the player is in first, then by distance; the same inside each land. */
export function groupWaystones(pois: readonly Poi[], at: { x: number; z: number }, hereId: string | null, zoneById: (id: string) => ZoneInfo | undefined): Array<LandGroup<WaystoneRow>> {
  const rows = pois.map((poi): WaystoneRow => {
    const dx = poi.x - at.x;
    const dz = poi.z - at.z;
    const here = poi.id === hereId;
    return { poi, distance: Math.round(Math.hypot(dx, dz)), direction: here ? '' : compassPoint(bearingFromYaw(yawFromDir(dx, dz))), here };
  });
  rows.sort((a, b) => Number(b.here) - Number(a.here) || a.distance - b.distance);
  return byLand(rows, (r) => r.poi.zoneId, zoneById);
}

/** Read rune stones by land, in the order the lands were first read about. */
export function groupLore(entries: readonly LoreEntry[], zoneById: (id: string) => ZoneInfo | undefined): Array<LandGroup<LoreEntry>> {
  return byLand(entries, (e) => e.zoneId, zoneById);
}

function byLand<T>(items: readonly T[], zoneOf: (item: T) => string, zoneById: (id: string) => ZoneInfo | undefined): Array<LandGroup<T>> {
  const groups = new Map<string, LandGroup<T>>();
  for (const item of items) {
    const id = zoneOf(item);
    let group = groups.get(id);
    if (!group) {
      const zone = zoneById(id);
      if (!zone) continue;
      group = { zone, rows: [] };
      groups.set(id, group);
    }
    group.rows.push(item);
  }
  return [...groups.values()];
}
