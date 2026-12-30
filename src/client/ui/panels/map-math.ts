/**
 * World map geometry and rasterising without DOM: the view transform, which level of detail and which tiles a
 * view needs, where a tile's samples lie in the world, and how sampled zone indices become pixels.
 *
 * The map is a pyramid of square tiles. A tile holds TILE_CELLS x TILE_CELLS cells; one cell covers `cell` blocks
 * (one of LODS) and takes the zone found at its centre. Tiles are sampled one row at a time so the work can be
 * spread over frames.
 */

export const TILE_CELLS = 32;
/** Samples per tile side: one extra row and column, so borders can be found without the neighbouring tile. */
export const TILE_SAMPLES = TILE_CELLS + 1;
/** Blocks per cell at each level of detail, finest first. Each level doubles the last, which bounds the tiles a view needs. */
export const LODS: readonly number[] = [6, 12, 24, 48];
/** Zoom limits and the opening zoom, in design pixels per block (see MapView.unit). */
export const MIN_SCALE = 0.05;
export const MAX_SCALE = 1.5;
export const DEFAULT_SCALE = 0.42;
/** A cell should not be drawn larger than this many design pixels when a coarser level would do. */
const MAX_CELL_PX = 3.2;

export interface MapView {
  /** World position shown at the centre of the canvas. */
  cx: number;
  cz: number;
  /** Screen pixels per block. */
  scale: number;
  /** Canvas size in screen pixels. */
  width: number;
  height: number;
  /**
   * Screen pixels per design pixel (the interface scale). Zoom limits and the level of detail follow it, so a
   * larger screen shows the same stretch of world in more pixels instead of more world in ever more tiles.
   */
  unit: number;
}

export const clampScale = (scale: number, unit = 1): number => Math.min(MAX_SCALE * unit, Math.max(MIN_SCALE * unit, scale));

/** The coarsest level whose cells still look fine at a zoom of `scale` design pixels per block. */
export function pickLod(scale: number): number {
  let cell = LODS[0] as number;
  for (const c of LODS) if (c * scale <= MAX_CELL_PX) cell = c;
  return cell;
}

/** Level of detail a view should be drawn at. */
export const viewLod = (view: MapView): number => pickLod(view.scale / view.unit);

/** Adopt a new interface scale, keeping the same stretch of world in view. */
export function setViewUnit(view: MapView, unit: number): void {
  view.scale *= unit / view.unit;
  view.unit = unit;
}

/** World (x, z) to canvas pixels. North (-Z) is up, east (+X) is right. */
export function worldToScreen(view: MapView, x: number, z: number, out: { x: number; y: number } = { x: 0, y: 0 }): { x: number; y: number } {
  out.x = view.width / 2 + (x - view.cx) * view.scale;
  out.y = view.height / 2 + (z - view.cz) * view.scale;
  return out;
}

export function screenToWorld(view: MapView, sx: number, sy: number, out: { x: number; z: number } = { x: 0, z: 0 }): { x: number; z: number } {
  out.x = view.cx + (sx - view.width / 2) / view.scale;
  out.z = view.cz + (sy - view.height / 2) / view.scale;
  return out;
}

/** Move the view by a drag of (dx, dy) screen pixels. */
export function panBy(view: MapView, dx: number, dy: number): void {
  view.cx -= dx / view.scale;
  view.cz -= dy / view.scale;
}

/** Zoom by `factor`, keeping the world point under the screen point (sx, sy) where it is. */
export function zoomAbout(view: MapView, factor: number, sx: number, sy: number): void {
  const before = screenToWorld(view, sx, sy);
  view.scale = clampScale(view.scale * factor, view.unit);
  view.cx = before.x - (sx - view.width / 2) / view.scale;
  view.cz = before.z - (sy - view.height / 2) / view.scale;
}

/** World rectangle the view shows. */
export function viewBounds(view: MapView): { minX: number; minZ: number; maxX: number; maxZ: number } {
  const hw = view.width / 2 / view.scale;
  const hh = view.height / 2 / view.scale;
  return { minX: view.cx - hw, minZ: view.cz - hh, maxX: view.cx + hw, maxZ: view.cz + hh };
}

/** Blocks along one side of a tile. */
export const tileSpan = (cell: number): number => TILE_CELLS * cell;

export interface TileCoord {
  tx: number;
  tz: number;
}

/** Tiles of a level that the view touches, nearest to the view centre first (so the middle of the map fills in first). */
export function tilesInView(view: MapView, cell: number): TileCoord[] {
  const span = tileSpan(cell);
  const b = viewBounds(view);
  const x0 = Math.floor(b.minX / span);
  const x1 = Math.floor(b.maxX / span);
  const z0 = Math.floor(b.minZ / span);
  const z1 = Math.floor(b.maxZ / span);
  const out: TileCoord[] = [];
  for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) out.push({ tx, tz });
  const mx = view.cx / span - 0.5;
  const mz = view.cz / span - 0.5;
  return out.sort((a, c) => (a.tx - mx) ** 2 + (a.tz - mz) ** 2 - ((c.tx - mx) ** 2 + (c.tz - mz) ** 2));
}

export const tileKey = (cell: number, tx: number, tz: number): string => `${cell}:${tx}:${tz}`;

/** World coordinate of sample `i` (0 .. TILE_CELLS) along one axis of tile `t`: the centre of that cell. */
export const sampleCoord = (t: number, i: number, cell: number): number => (t * TILE_CELLS + i + 0.5) * cell;

/** Sample one row of a tile: `zoneIndexAt(x, z)` for each of the TILE_SAMPLES columns, written into `out`. */
export function sampleRow(zoneIndexAt: (x: number, z: number) => number, tx: number, tz: number, row: number, cell: number, out: Uint16Array): void {
  const z = sampleCoord(tz, row, cell);
  const base = row * TILE_SAMPLES;
  for (let i = 0; i < TILE_SAMPLES; i++) out[base + i] = zoneIndexAt(sampleCoord(tx, i, cell), z);
}

/** Colours of one zone on the map, packed as the little-endian ABGR that ImageData stores. */
export interface ZonePaint {
  fill: ArrayLike<number>;
  /** Slightly different shade mixed in as a dither so large lands are not flat. */
  alt: ArrayLike<number>;
  /** Colour of the cells along the zone's border. */
  edge: ArrayLike<number>;
}

/** Pack 0xRRGGBB scaled by a brightness factor into ABGR. */
export function packColor(rgb: number, brightness = 1): number {
  const ch = (v: number): number => Math.max(0, Math.min(255, Math.round(v * brightness)));
  return (0xff000000 | (ch(rgb & 255) << 16) | (ch((rgb >> 8) & 255) << 8) | ch((rgb >> 16) & 255)) >>> 0;
}

/**
 * Turn the sampled zone indices of a tile into TILE_CELLS x TILE_CELLS pixels. A cell whose right or lower
 * neighbour belongs to another zone is a border cell.
 */
export function paintTile(zones: Uint16Array, paint: ZonePaint, tx: number, tz: number, out: Uint32Array): void {
  for (let j = 0; j < TILE_CELLS; j++) {
    const row = j * TILE_SAMPLES;
    const gz = tz * TILE_CELLS + j;
    for (let i = 0; i < TILE_CELLS; i++) {
      const zone = zones[row + i] as number;
      const border = zone !== zones[row + i + 1] || zone !== zones[row + TILE_SAMPLES + i];
      let color: number;
      if (border) color = paint.edge[zone] as number;
      else {
        const gx = tx * TILE_CELLS + i;
        color = ((Math.imul(gx, 73856093) ^ Math.imul(gz, 19349663)) & 3) === 0 ? (paint.alt[zone] as number) : (paint.fill[zone] as number);
      }
      out[j * TILE_CELLS + i] = color;
    }
  }
}

/** Index of the nearest point within `radius` screen pixels of (sx, sy), or -1. Points are given in world coordinates. */
export function nearestPoint(view: MapView, points: ReadonlyArray<{ x: number; z: number }>, sx: number, sy: number, radius: number): number {
  let best = -1;
  let bestD = radius * radius;
  for (let i = 0; i < points.length; i++) {
    const p = points[i] as { x: number; z: number };
    const dx = view.width / 2 + (p.x - view.cx) * view.scale - sx;
    const dy = view.height / 2 + (p.z - view.cz) * view.scale - sy;
    const d = dx * dx + dy * dy;
    if (d <= bestD) {
      best = i;
      bestD = d;
    }
  }
  return best;
}
