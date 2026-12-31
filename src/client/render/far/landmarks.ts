import { hash32, hashString } from '../../../core/rng';
import { B, blockDef } from '../../../content/blocks';
import { masonryOf, styleOf } from '../../../sim/world/structures/styles';
import type { Poi, WorldGenerator } from '../../../sim/world/types';
import { biomeIndex, scaleRgb } from './palette';

/** A block shape in world coordinates: a house, a roof, a tower. */
export interface LandmarkBox {
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  top: number;
  side: number;
}

/** A place that can be recognised from afar, in the colours of its real buildings. */
export interface Landmark {
  x: number;
  z: number;
  /** Nothing grows within this many blocks of the centre. */
  clearing: number;
  boxes: LandmarkBox[];
}

const topOf = (id: number): number => blockDef(id).colorTop ?? blockDef(id).color;
const sideOf = (id: number): number => blockDef(id).color;

const box = (x: number, y: number, z: number, width: number, height: number, top: number, side: number): LandmarkBox =>
  ({ x: x - (width >> 1), y, z: z - (width >> 1), width, height, top, side });

/** Houses in rings around the plaza, like the settlement builder's, each as walls and a stepped roof. */
function settlement(gen: WorldGenerator, poi: Poi, biome: number): LandmarkBox[] {
  const style = styleOf(biome);
  const out: LandmarkBox[] = [];
  const seed = hashString(poi.id);
  const rings = poi.type === 'town' ? [[0.4, 6], [0.8, 9]] : [[0.62, poi.type === 'village' ? 8 : 5]];
  for (const [at, count] of rings as Array<[number, number]>) {
    for (let i = 0; i < count; i++) {
      const h = hash32(seed + i * 31 + Math.round(at * 100));
      const angle = ((i + ((h & 255) / 255 - 0.5) * 0.4) / count) * Math.PI * 2;
      const x = Math.round(poi.x + Math.cos(angle) * poi.radius * at);
      const z = Math.round(poi.z + Math.sin(angle) * poi.radius * at);
      const y = gen.surfaceHeight(x, z) + 1;
      const w = 7 + ((h >>> 8) & 1) * 2;
      const roof = style.roofAlt !== 0 && i % 2 === 1 ? style.roofAlt : style.roof;
      const walls = style.wallH + 1;
      const top = topOf(roof);
      const flank = scaleRgb(sideOf(roof), 0.85);
      if (style.roofKind === 'flat') {
        out.push(box(x, y, z, w, walls + 1, top, sideOf(style.wall)));
        continue;
      }
      const rise = style.roofKind === 'steep' ? 3 : 2;
      out.push(box(x, y, z, w - 2, walls, top, sideOf(style.wall)));
      out.push(box(x, y + walls, z, w, rise, top, flank));
      out.push(box(x, y + walls + rise, z, w - 4, rise, top, flank));
    }
  }
  return out;
}

/** The far view of a point of interest, or null for places too small or too low to see. */
export function landmarkOf(gen: WorldGenerator, poi: Poi): Landmark | null {
  const biome = biomeIndex(gen.biomeAt(poi.x, poi.z));
  const { x, y, z } = poi;
  switch (poi.type) {
    case 'town':
    case 'village':
    case 'outpost':
      return { x, z, clearing: poi.radius + 4, boxes: settlement(gen, poi, biome) };
    case 'tower': {
      const m = masonryOf(biome);
      const wall = sideOf(m.wall);
      return { x, z, clearing: 10, boxes: [box(x, y, z, 5, 12, wall, wall), box(x, y + 12, z, 7, 2, topOf(m.floor), scaleRgb(wall, 0.9))] };
    }
    case 'boss_lair': {
      const m = masonryOf(biome);
      const wall = sideOf(m.wall);
      const boxes: LandmarkBox[] = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.39;
        boxes.push(box(Math.round(x + Math.cos(a) * poi.radius * 0.8), y, Math.round(z + Math.sin(a) * poi.radius * 0.8), 4, 7 + (i % 3) * 2, topOf(m.wall), wall));
      }
      return { x, z, clearing: poi.radius, boxes };
    }
    case 'waystone':
      return { x, z, clearing: 6, boxes: [box(x, y, z, 3, 7, topOf(B.CRYSTAL_BLUE), sideOf(B.CRYSTAL_BLUE))] };
    default:
      return null;
  }
}
