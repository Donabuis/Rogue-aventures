import { describe, expect, it } from 'vitest';
import {
  LODS, MAX_SCALE, MIN_SCALE, type MapView, TILE_CELLS, TILE_SAMPLES, nearestPoint, packColor, paintTile, panBy, pickLod, sampleCoord, sampleRow,
  screenToWorld, setViewUnit, tileSpan, tilesInView, viewBounds, viewLod, worldToScreen, zoomAbout,
} from './map-math';

const view = (over: Partial<MapView> = {}): MapView => ({ cx: 100, cz: -50, scale: 0.5, width: 800, height: 400, unit: 1, ...over });

describe('view transform', () => {
  it('maps the view centre to the canvas centre, north up and east right', () => {
    const v = view();
    expect(worldToScreen(v, 100, -50)).toEqual({ x: 400, y: 200 });
    expect(worldToScreen(v, 300, -50)).toEqual({ x: 500, y: 200 });
    expect(worldToScreen(v, 100, -250)).toEqual({ x: 400, y: 100 });
    expect(screenToWorld(v, 500, 100)).toEqual({ x: 300, z: -250 });
    expect(viewBounds(v)).toEqual({ minX: -700, minZ: -450, maxX: 900, maxZ: 350 });
  });

  it('pans with the drag and zooms about the pointer', () => {
    const v = view();
    panBy(v, 50, -20);
    expect([v.cx, v.cz]).toEqual([0, -10]);
    const before = screenToWorld(v, 650, 80);
    zoomAbout(v, 2, 650, 80);
    expect(v.scale).toBe(1);
    const after = screenToWorld(v, 650, 80);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.z).toBeCloseTo(before.z);
    zoomAbout(v, 1000, 0, 0);
    expect(v.scale).toBe(MAX_SCALE);
    zoomAbout(v, 1e-6, 0, 0);
    expect(v.scale).toBe(MIN_SCALE);
  });
});

describe('levels of detail and tiles', () => {
  it('uses coarser cells as the map zooms out', () => {
    expect(pickLod(MAX_SCALE)).toBe(LODS[0]);
    expect(pickLod(0.42)).toBe(LODS[0]);
    expect(pickLod(0.2)).toBe(LODS[1]);
    expect(pickLod(0.1)).toBe(LODS[2]);
    expect(pickLod(MIN_SCALE)).toBe(LODS[LODS.length - 1]);
    // However far the map is zoomed and whatever the screen, a full-size map never needs more than a few hundred tiles.
    for (const unit of [0.85, 1, 2.8]) {
      for (let s = MIN_SCALE; s <= MAX_SCALE; s *= 1.07) {
        const v = view({ scale: s * unit, width: 830 * unit, height: 500 * unit, unit });
        expect(LODS).toContain(viewLod(v));
        expect(viewLod(v)).toBe(pickLod(s));
        expect(tilesInView(v, viewLod(v)).length).toBeLessThan(260);
      }
    }
  });

  it('keeps the same world in view when the interface scale changes, and scales the zoom limits with it', () => {
    const v = view({ scale: 0.4 });
    const before = viewBounds(v);
    setViewUnit(v, 2);
    v.width *= 2;
    v.height *= 2;
    expect(v.scale).toBe(0.8);
    expect(viewBounds(v)).toEqual(before);
    zoomAbout(v, 1e-6, 0, 0);
    expect(v.scale).toBe(MIN_SCALE * 2);
  });

  it('lists the tiles a view touches, nearest the centre first', () => {
    const cell = 6;
    const span = tileSpan(cell);
    expect(span).toBe(TILE_CELLS * cell);
    const v = view({ cx: span * 2.5, cz: span * 0.5, scale: 1, width: span * 3, height: span });
    const tiles = tilesInView(v, cell);
    expect(tiles[0]).toEqual({ tx: 2, tz: 0 });
    expect(new Set(tiles.map((t) => `${t.tx},${t.tz}`))).toEqual(new Set(['1,0', '2,0', '3,0', '4,0', '1,1', '2,1', '3,1', '4,1']));
    const negative = tilesInView(view({ cx: -10, cz: -10, scale: 1, width: 10, height: 10 }), cell);
    expect(negative).toEqual([{ tx: -1, tz: -1 }]);
  });

  it('samples cell centres, with one extra row and column shared with the next tile', () => {
    expect(sampleCoord(0, 0, 6)).toBe(3);
    expect(sampleCoord(0, TILE_CELLS, 6)).toBe(sampleCoord(1, 0, 6));
    expect(sampleCoord(-1, 0, 18)).toBe(-TILE_CELLS * 18 + 9);
    const seen: Array<[number, number]> = [];
    const out = new Uint16Array(TILE_SAMPLES * TILE_SAMPLES);
    sampleRow((x, z) => {
      seen.push([x, z]);
      return x > 100 ? 2 : 1;
    }, 0, 1, 3, 6, out);
    expect(seen).toHaveLength(TILE_SAMPLES);
    expect(seen[0]).toEqual([3, (TILE_CELLS + 3 + 0.5) * 6]);
    expect(seen[TILE_SAMPLES - 1]).toEqual([(TILE_CELLS + 0.5) * 6, (TILE_CELLS + 3 + 0.5) * 6]);
    expect(out[3 * TILE_SAMPLES]).toBe(1);
    expect(out[3 * TILE_SAMPLES + TILE_SAMPLES - 1]).toBe(2);
    expect(out[0]).toBe(0);
  });
});

describe('painting', () => {
  it('packs colours as ABGR', () => {
    expect(packColor(0x112233)).toBe(0xff332211);
    expect(packColor(0xff8040, 0.5)).toBe(0xff204080);
    expect(packColor(0xffffff, 2)).toBe(0xffffffff);
  });

  it('draws zone fills and marks cells whose right or lower neighbour is another zone', () => {
    const zones = new Uint16Array(TILE_SAMPLES * TILE_SAMPLES);
    // Zone 1 fills the columns from 10 on.
    for (let j = 0; j < TILE_SAMPLES; j++) for (let i = 10; i < TILE_SAMPLES; i++) zones[j * TILE_SAMPLES + i] = 1;
    const paint = { fill: [0xa0, 0xb0], alt: [0xa1, 0xb1], edge: [0xae, 0xbe] };
    const out = new Uint32Array(TILE_CELLS * TILE_CELLS);
    paintTile(zones, paint, 0, 0, out);
    const row = 5 * TILE_CELLS;
    expect(out[row + 9]).toBe(0xae);
    expect([0xa0, 0xa1]).toContain(out[row + 8]);
    expect([0xb0, 0xb1]).toContain(out[row + 10]);
    expect([0xb0, 0xb1]).toContain(out[row + TILE_CELLS - 1]);
    let edges = 0;
    let alts = 0;
    for (const c of out) {
      if (c === 0xae || c === 0xbe) edges++;
      if (c === 0xa1 || c === 0xb1) alts++;
    }
    expect(edges).toBe(TILE_CELLS);
    expect(alts).toBeGreaterThan(TILE_CELLS * TILE_CELLS * 0.1);
    expect(alts).toBeLessThan(TILE_CELLS * TILE_CELLS * 0.45);
  });
});

describe('nearestPoint', () => {
  it('finds the closest point within reach of the pointer', () => {
    const v = view();
    const points = [{ x: 100, z: -50 }, { x: 140, z: -50 }, { x: 900, z: 900 }];
    expect(nearestPoint(v, points, 402, 201, 10)).toBe(0);
    expect(nearestPoint(v, points, 417, 200, 10)).toBe(1);
    expect(nearestPoint(v, points, 410, 260, 10)).toBe(-1);
    expect(nearestPoint(v, [], 0, 0, 10)).toBe(-1);
  });
});
