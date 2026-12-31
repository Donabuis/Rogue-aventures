/**
 * Minimap: north-up terrain raster around the player with points of interest, entities and the player arrow.
 * Terrain colours are cached per map cell in a scrolling (toroidal) grid, so a refresh only computes the
 * cells that scrolled into view, changed, or whose chunk finished loading.
 */
import { SEA_LEVEL } from '../../core/constants';
import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import { B, BLOCK_BY_ID, BLOCK_LIQUID } from '../../content/blocks';
import { biomes } from '../../content';
import type { Poi, PoiType } from '../../sim/world/types';
import type { UiContext } from './context';
import { iconDataUrl } from './icons';

export interface Minimap {
  canvas: HTMLCanvasElement;
  start(game: Game): void;
  stop(): void;
  update(dt: number): void;
}

/** Cells shown across the map, and the size of the square cell cache (a power of two, larger than the view). */
const VIEW = 96;
const RASTER = VIEW + 2;
const CACHE = 128;
const CACHE_MASK = CACHE - 1;
const CACHE_SHIFT = 7;
/** Backing pixels per cell at overlay scale 1. */
const CELL_PX = 2;
const BASE_PX = VIEW * CELL_PX;
const REFRESH_SECONDS = 0.2;
const POI_EVERY = 5;
/** Generator samples allowed per refresh for cells whose chunk is not loaded. */
const FALLBACK_BUDGET = 64;
const COARSE = 4;

const UNKNOWN = 0;
const APPROX = 1;
const EXACT = 2;

export const POI_ICONS: Record<PoiType, [icon: string, color: string]> = {
  town: ['home', '#ffc27a'], village: ['home', '#e8d5a8'], outpost: ['flag', '#e8d5a8'], dungeon: ['lock', '#c59bff'],
  camp: ['tent', '#ef5a47'], ruin: ['pillar', '#b8ac92'], shrine: ['radiant', '#7fd6ff'], tower: ['tower', '#c5ccd8'],
  cave: ['cave', '#9aa3b5'], boss_lair: ['skull', '#ef5a47'], waystone: ['waystone', '#7fd6ff'], treasure: ['treasure', '#ecbb4c'],
  landmark: ['flag', '#74d268'], rift: ['portal', '#c59bff'], mine: ['pickaxe', '#c5ccd8'], grove: ['nature', '#74d268'],
};

const DOT_HOSTILE = '#ef5a47';
const DOT_NEUTRAL = '#e8d5a8';
const DOT_FRIEND = '#74d268';
const DOT_NPC = '#7fd6ff';
const DOT_PLAYER = '#ffffff';
const DOT_DROP = '#ecbb4c';
const DOT_EDGE = '#10131b';
const FOG = 0xff1c1610;

const clampByte = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v | 0);

/** Pack 0xRRGGBB scaled by a brightness factor into the little-endian ABGR that ImageData stores. */
function pack(rgb: number, brightness: number): number {
  const r = clampByte(((rgb >> 16) & 255) * brightness);
  const g = clampByte(((rgb >> 8) & 255) * brightness);
  const b = clampByte((rgb & 255) * brightness);
  return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
}

export function createMinimap(ui: UiContext): Minimap {
  const canvas = document.createElement('canvas');
  canvas.className = 'ra-minimap-canvas';
  canvas.width = BASE_PX;
  canvas.height = BASE_PX;
  const ctx = canvas.getContext('2d');
  const raster = document.createElement('canvas');
  raster.width = RASTER;
  raster.height = RASTER;
  const rctx = raster.getContext('2d');
  const image = rctx ? rctx.createImageData(RASTER, RASTER) : null;
  const pixels = image ? new Uint32Array(image.data.buffer) : new Uint32Array(0);

  const colors = new Uint32Array(CACHE * CACHE);
  const state = new Uint8Array(CACHE * CACHE);
  /** Cache window origin in cell coordinates, and the zoom it was filled at. */
  let originX = 0;
  let originZ = 0;
  let cachedZoom = 0;

  let game: Game | null = null;
  let unsubs: Array<() => void> = [];
  let timer = 0;
  let tick = 0;
  let overlayScale = 1;
  let pois: Poi[] = [];
  const nearby: Entity[] = [];
  const iconImages = new Map<string, HTMLImageElement>();
  const waterColor = BLOCK_BY_ID[B.WATER]?.color ?? 0x3d7fd9;

  function iconImage(id: string, color: string): HTMLImageElement {
    const key = `${id}|${color}`;
    let img = iconImages.get(key);
    if (!img) {
      img = new Image();
      img.src = iconDataUrl(id, color, 48);
      iconImages.set(key, img);
    }
    return img;
  }

  /** Scroll the cache window so it is centred on the player's cell, forgetting cells that left it. */
  function recenter(cellX: number, cellZ: number, zoom: number): void {
    const nx = cellX - CACHE / 2;
    const nz = cellZ - CACHE / 2;
    const dx = nx - originX;
    const dz = nz - originZ;
    if (zoom !== cachedZoom || Math.abs(dx) >= CACHE || Math.abs(dz) >= CACHE) {
      state.fill(UNKNOWN);
    } else {
      if (dx !== 0) {
        const from = dx > 0 ? originX : nx;
        const count = Math.abs(dx);
        for (let i = 0; i < count; i++) {
          const col = (from + i) & CACHE_MASK;
          for (let row = 0; row < CACHE; row++) state[col | (row << CACHE_SHIFT)] = UNKNOWN;
        }
      }
      if (dz !== 0) {
        const from = dz > 0 ? originZ : nz;
        const count = Math.abs(dz);
        for (let i = 0; i < count; i++) state.fill(UNKNOWN, ((from + i) & CACHE_MASK) << CACHE_SHIFT, (((from + i) & CACHE_MASK) << CACHE_SHIFT) + CACHE);
      }
    }
    originX = nx;
    originZ = nz;
    cachedZoom = zoom;
  }

  /** Colour of a loaded column from its top block, with water depth and a north-west relief shade. */
  function exactColor(g: Game, wx: number, wz: number, top: number, zoom: number): number {
    const world = g.world;
    const above = world.getBlock(wx, top + 1, wz);
    if (BLOCK_LIQUID[above] === 1) {
      let depth = 1;
      while (depth < 8 && BLOCK_LIQUID[world.getBlock(wx, top + 1 + depth, wz)] === 1) depth++;
      return pack(BLOCK_BY_ID[above].color, 1.05 - depth * 0.06);
    }
    const def = BLOCK_BY_ID[world.getBlock(wx, top, wz)];
    const neighbour = world.topSolidY(wx - zoom, wz - zoom);
    const slope = neighbour >= 0 ? Math.max(-3, Math.min(3, top - neighbour)) : 0;
    return pack(def.colorTop ?? def.color, 0.92 + slope * 0.07 + (top - SEA_LEVEL) * 0.003);
  }

  /** Colour for columns that are not loaded: the biome's map colour shaded by generated height. */
  function approxColor(g: Game, wx: number, wz: number): number {
    const gen = g.world.generator;
    const height = gen.surfaceHeight(wx, wz);
    if (height < SEA_LEVEL - 1) return pack(waterColor, 0.9 - Math.min(0.4, (SEA_LEVEL - 1 - height) * 0.04));
    const biome = biomes.find(gen.biomeAt(wx, wz));
    return pack(biome?.mapColor ?? 0x6d7f5a, 0.8 + (height - SEA_LEVEL) * 0.004);
  }

  function scanTerrain(g: Game, cellX: number, cellZ: number, zoom: number): void {
    const world = g.world;
    const half = RASTER / 2;
    const mid = zoom >> 1;
    let budget = FALLBACK_BUDGET;
    for (let rz = 0; rz < RASTER; rz++) {
      const cz = cellZ - half + rz;
      const rowBase = (cz & CACHE_MASK) << CACHE_SHIFT;
      for (let rx = 0; rx < RASTER; rx++) {
        const cx = cellX - half + rx;
        const idx = (cx & CACHE_MASK) | rowBase;
        let st = state[idx];
        if (st !== EXACT) {
          const wx = cx * zoom + mid;
          const wz = cz * zoom + mid;
          const top = world.topSolidY(wx, wz);
          if (top >= 0) {
            colors[idx] = exactColor(g, wx, wz, top, zoom);
            state[idx] = st = EXACT;
          } else if (st === UNKNOWN && budget > 0) {
            // One generator sample colours a whole block of unloaded cells.
            budget--;
            const bx = Math.floor(cx / COARSE) * COARSE;
            const bz = Math.floor(cz / COARSE) * COARSE;
            const color = approxColor(g, (bx + COARSE / 2) * zoom, (bz + COARSE / 2) * zoom);
            for (let j = 0; j < COARSE; j++) {
              for (let i = 0; i < COARSE; i++) {
                const k = ((bx + i) & CACHE_MASK) | (((bz + j) & CACHE_MASK) << CACHE_SHIFT);
                if (state[k] === UNKNOWN) {
                  colors[k] = color;
                  state[k] = APPROX;
                }
              }
            }
            st = APPROX;
          }
        }
        pixels[rx + rz * RASTER] = st === UNKNOWN ? FOG : colors[idx];
      }
    }
  }

  function dot(c: CanvasRenderingContext2D, x: number, y: number, size: number, color: string): void {
    const half = size / 2;
    c.fillStyle = DOT_EDGE;
    c.fillRect(Math.round(x - half - 1), Math.round(y - half - 1), size + 2, size + 2);
    c.fillStyle = color;
    c.fillRect(Math.round(x - half), Math.round(y - half), size, size);
  }

  function drawOverlay(c: CanvasRenderingContext2D, g: Game, p: Entity, zoom: number): void {
    const toMap = CELL_PX / zoom;
    const centre = BASE_PX / 2;
    const discovered = p.player?.discovered;

    for (const poi of pois) {
      const x = centre + (poi.x - p.pos.x) * toMap;
      const y = centre + (poi.z - p.pos.z) * toMap;
      if (x < 8 || y < 8 || x > BASE_PX - 8 || y > BASE_PX - 8) continue;
      const [id, color] = POI_ICONS[poi.type] ?? ['flag', '#e8d5a8'];
      const img = iconImage(id, color);
      c.globalAlpha = discovered && discovered[poi.id] ? 1 : 0.6;
      c.fillStyle = 'rgba(16, 19, 27, 0.78)';
      c.fillRect(Math.round(x) - 9, Math.round(y) - 9, 18, 18);
      if (img.complete && img.naturalWidth > 0) c.drawImage(img, Math.round(x) - 8, Math.round(y) - 8, 16, 16);
      c.globalAlpha = 1;
    }

    nearby.length = 0;
    g.entities.queryRadius(p.pos, VIEW * zoom * 0.75, undefined, nearby);
    for (let i = 0; i < nearby.length; i++) {
      const e = nearby[i];
      if (e === p || e.visual?.hidden) continue;
      const x = centre + (e.pos.x - p.pos.x) * toMap;
      const y = centre + (e.pos.z - p.pos.z) * toMap;
      if (x < 3 || y < 3 || x > BASE_PX - 3 || y > BASE_PX - 3) continue;
      if (e.kind === 'creature') {
        if (e.vitals && e.vitals.hp <= 0) continue;
        if (e.creature?.ownerId === p.id) dot(c, x, y, 4, DOT_FRIEND);
        else if (g.combat.isHostile(p, e)) dot(c, x, y, e.creature?.rank === 'boss' ? 7 : e.creature?.rank === 'normal' ? 4 : 5, DOT_HOSTILE);
        else dot(c, x, y, 4, DOT_NEUTRAL);
      } else if (e.kind === 'npc') dot(c, x, y, 4, DOT_NPC);
      else if (e.kind === 'player') dot(c, x, y, 4, DOT_PLAYER);
      else if (e.kind === 'drop') dot(c, x, y, 2, DOT_DROP);
    }

    for (const m of ui.mapMarkers()) {
      const edge = BASE_PX / 2 - 11;
      let dx = (m.x - p.pos.x) * toMap;
      let dz = (m.z - p.pos.z) * toMap;
      const over = Math.max(Math.abs(dx), Math.abs(dz)) / edge;
      if (over > 1) {
        dx /= over;
        dz /= over;
      }
      const x = Math.round(centre + dx);
      const y = Math.round(centre + dz);
      c.beginPath();
      c.arc(x, y, 9, 0, Math.PI * 2);
      c.fillStyle = 'rgba(16, 19, 27, 0.85)';
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = m.color;
      c.stroke();
      const img = iconImage(m.icon, m.color);
      if (img.complete && img.naturalWidth > 0) c.drawImage(img, x - 6, y - 6, 12, 12);
    }

    // Player arrow: the model faces -Z at yaw 0, which is up on a north-up map; yaw grows counter-clockwise.
    c.save();
    c.translate(centre, centre);
    c.rotate(-p.yaw);
    c.beginPath();
    c.moveTo(0, -8);
    c.lineTo(6, 7);
    c.lineTo(0, 3.5);
    c.lineTo(-6, 7);
    c.closePath();
    c.lineJoin = 'miter';
    c.lineWidth = 2.5;
    c.strokeStyle = DOT_EDGE;
    c.stroke();
    c.fillStyle = '#ff8b3d';
    c.fill();
    c.beginPath();
    c.moveTo(0, -8);
    c.lineTo(0, 3.5);
    c.lineTo(-6, 7);
    c.closePath();
    c.fillStyle = '#ffc27a';
    c.fill();
    c.restore();
  }

  function fitBackingStore(): void {
    const css = canvas.getBoundingClientRect().width;
    if (css <= 0) return;
    const next = Math.max(1, Math.min(4, Math.round((css * (globalThis.devicePixelRatio || 1)) / BASE_PX)));
    if (next === overlayScale) return;
    overlayScale = next;
    canvas.width = BASE_PX * next;
    canvas.height = BASE_PX * next;
  }

  function refresh(g: Game, p: Entity): void {
    if (!ctx || !rctx || !image) return;
    const zoom = ui.prefs.minimapZoom;
    const cellX = Math.floor(p.pos.x / zoom);
    const cellZ = Math.floor(p.pos.z / zoom);
    if (tick % POI_EVERY === 0) {
      fitBackingStore();
      const reach = (VIEW / 2) * zoom;
      pois = g.world.generator.poisInArea(p.pos.x - reach, p.pos.z - reach, p.pos.x + reach, p.pos.z + reach);
    }
    tick++;
    recenter(cellX, cellZ, zoom);
    scanTerrain(g, cellX, cellZ, zoom);
    rctx.putImageData(image, 0, 0);

    ctx.setTransform(overlayScale, 0, 0, overlayScale, 0, 0);
    ctx.imageSmoothingEnabled = false;
    const fx = p.pos.x / zoom - cellX;
    const fz = p.pos.z / zoom - cellZ;
    ctx.drawImage(raster, -CELL_PX - fx * CELL_PX, -CELL_PX - fz * CELL_PX, RASTER * CELL_PX, RASTER * CELL_PX);
    ctx.imageSmoothingEnabled = true;
    drawOverlay(ctx, g, p, zoom);
  }

  return {
    canvas,
    start(g: Game): void {
      game = g;
      state.fill(UNKNOWN);
      cachedZoom = 0;
      pois = [];
      timer = 0;
      tick = 0;
      unsubs = [
        g.events.on('world:blockChanged', (ev) => {
          if (!cachedZoom) return;
          const cx = Math.floor(ev.x / cachedZoom);
          const cz = Math.floor(ev.z / cachedZoom);
          if (cx < originX || cz < originZ || cx >= originX + CACHE || cz >= originZ + CACHE) return;
          state[(cx & CACHE_MASK) | ((cz & CACHE_MASK) << CACHE_SHIFT)] = UNKNOWN;
        }),
      ];
    },
    stop(): void {
      for (const off of unsubs) off();
      unsubs = [];
      game = null;
      pois = [];
      nearby.length = 0;
    },
    update(dt: number): void {
      timer -= dt;
      if (timer > 0) return;
      timer = REFRESH_SECONDS;
      const g = game;
      const p = g?.player;
      if (g && p) refresh(g, p);
    },
  };
}
