/**
 * World map: a pannable, zoomable canvas of the lands. Zones are sampled from the world generator into small
 * cached tiles, a few milliseconds per frame, so opening the map never stalls. Lands the character has not
 * entered are covered in parchment with only their outline showing.
 */
import type { Entity } from '../../../core/entity';
import type { Game } from '../../../core/game';
import { biomes } from '../../../content';
import type { PlayerComponent } from '../../../sim/progression/types';
import { ZONE_SIZE } from '../../../sim/world/generator';
import type { Poi, WorldGenerator, ZoneInfo } from '../../../sim/world/types';
import type { UiContext } from '../context';
import { button, h, icon, setChildren } from '../dom';
import { levelTone, titleCase } from '../format';
import { iconDataUrl } from '../icons';
import { POI_ICONS } from '../minimap';
import { hideTooltip, showTooltipAt, tooltipBody } from '../tooltip';
import type { MapActionLabel, MapMarker, PanelContext, PanelDef } from '../types';
import { emptyNote, smallButton } from './common';
import {
  DEFAULT_SCALE, LODS, type MapView, TILE_CELLS, TILE_SAMPLES, nearestPoint, packColor, paintTile, panBy, sampleRow, screenToWorld, setViewUnit,
  tileKey, tileSpan, tilesInView, viewBounds, viewLod, worldToScreen, zoomAbout,
} from './map-math';

/** The action other modules attach to points of interest (see UiApi.setMapAction). */
export interface MapActionState {
  label: MapActionLabel | null;
  run: ((poi: Poi) => void) | null;
  /** Bumped whenever the action changes, so an open map notices. */
  version: number;
}

const SAMPLE_BUDGET_MS = 3;
const MAX_TILES = 700;
const POI_REFRESH_SECONDS = 0.3;
const POI_HIT_PX = 16;
const CLICK_SLOP_PX = 6;
const FOG = 0xb9a67e;
const FOG_EDGE = 0x74623f;
const BACKDROP = '#8f7f5e';
const TONE_COLORS: Record<string, string> = { trivial: '#8d93a1', easy: '#74d268', even: '#f0e4c8', hard: '#ff9d4d', deadly: '#ef5a47' };
const BEACON: [icon: string, color: string] = ['torch', '#ffd24a'];

const LEGEND: Array<[icon: string, color: string, label: string]> = [
  ['home', '#ffc27a', 'Town'], ['waystone', '#7fd6ff', 'Waystone'], ['lock', '#c59bff', 'Dungeon'], ['skull', '#ef5a47', 'Warden lair'],
  ['tent', '#ef5a47', 'Camp'], ['radiant', '#7fd6ff', 'Shrine'], ['pillar', '#b8ac92', 'Ruin'], [BEACON[0], BEACON[1], 'Freed land'],
];

interface Tile {
  cell: number;
  tx: number;
  tz: number;
  zones: Uint16Array;
  /** Rows sampled so far; the tile is complete at TILE_SAMPLES. */
  rows: number;
  canvas: HTMLCanvasElement;
  /** Discovery stamp the pixels were painted for, or -1 when never painted. */
  painted: number;
  used: number;
}

/** Everything sampled from one world, kept between openings of the map. */
interface MapCache {
  generator: WorldGenerator;
  tiles: Map<string, Tile>;
  zones: ZoneInfo[];
  indexOf: Map<ZoneInfo, number>;
  fill: number[];
  alt: number[];
  edge: number[];
}

export function mapPanel(ui: UiContext, action: MapActionState): PanelDef {
  let cache: MapCache | null = null;
  let subs: Array<() => void> = [];
  let frame: ((dt: number) => void) | null = null;
  let detach: (() => void) | null = null;
  const iconImages = new Map<string, HTMLImageElement>();
  let onIconLoad: (() => void) | null = null;
  /** View kept while the same game runs, so reopening the map shows the same place. */
  let saved: { generator: WorldGenerator; cx: number; cz: number; scale: number; follow: boolean } | null = null;

  function cleanup(): void {
    for (const off of subs) off();
    subs = [];
    detach?.();
    detach = null;
    frame = null;
    onIconLoad = null;
  }

  function iconImage(id: string, color: string): HTMLImageElement {
    const key = `${id}|${color}`;
    let img = iconImages.get(key);
    if (!img) {
      img = new Image();
      img.addEventListener('load', () => onIconLoad?.());
      img.src = iconDataUrl(id, color, 48);
      iconImages.set(key, img);
    }
    return img;
  }

  function build(container: HTMLElement, game: Game, player: Entity, pc: PlayerComponent): void {
    const generator = game.world.generator;
    if (!cache || cache.generator !== generator) cache = { generator, tiles: new Map(), zones: [], indexOf: new Map(), fill: [], alt: [], edge: [] };
    const store = cache;

    const canvas = h('canvas', 'ra-map-canvas');
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', 'World map. Drag to pan, scroll or pinch to zoom.');
    const ctx2d = canvas.getContext('2d');
    const scratch = document.createElement('canvas');
    scratch.width = TILE_CELLS;
    scratch.height = TILE_CELLS;
    const image = new ImageData(TILE_CELLS, TILE_CELLS);
    const pixels = new Uint32Array(image.data.buffer);

    const keep = saved && saved.generator === generator ? saved : null;
    const view: MapView = { cx: keep?.cx ?? player.pos.x, cz: keep?.cz ?? player.pos.z, scale: keep?.scale ?? DEFAULT_SCALE, width: 1, height: 1, unit: 1 };
    let follow = keep?.follow ?? true;
    let ratio = 1;
    let needsDraw = true;
    let stamp = -1;
    let tick = 0;
    let pois: Poi[] = [];
    let poiTimer = 0;
    let poisFor = '';
    let markers: MapMarker[] = [];
    let markersFor = '';
    let selectedPoi: Poi | null = null;
    let selectedZone: ZoneInfo | null = null;
    let hoverKey = '';
    let hoverNode: HTMLElement | null = null;
    let actionVersion = action.version;
    let shownX = Number.NaN;
    let shownZ = Number.NaN;
    let shownYaw = Number.NaN;
    /** False while tiles the view needs are still to be sampled or painted. */
    let settled = false;
    const point = { x: 0, y: 0 };
    const invalidate = (): void => {
      needsDraw = true;
      settled = false;
    };
    onIconLoad = invalidate;

    // --- zones and tiles ------------------------------------------------------------------------------
    function styleZone(index: number): void {
      const zone = store.zones[index] as ZoneInfo;
      if (pc.discovered[zone.id]) {
        const color = biomes.find(zone.biome)?.mapColor ?? 0x6fb04a;
        store.fill[index] = packColor(color, 1);
        store.alt[index] = packColor(color, 0.93);
        store.edge[index] = packColor(color, 0.5);
      } else {
        store.fill[index] = packColor(FOG, 1);
        store.alt[index] = packColor(FOG, 0.96);
        store.edge[index] = packColor(FOG_EDGE, 1);
      }
    }

    const zoneIndexAt = (x: number, z: number): number => {
      const zone = generator.zoneAt(x, z);
      let index = store.indexOf.get(zone);
      if (index === undefined) {
        index = store.zones.length;
        store.zones.push(zone);
        store.indexOf.set(zone, index);
        styleZone(index);
      }
      return index;
    };

    /** Discoveries change what is fogged: restyle every known zone and let the tiles repaint. */
    function syncDiscoveries(): void {
      let count = 0;
      for (const _ in pc.discovered) count++;
      for (const _ in pc.liberated) count += 100000;
      if (count === stamp) return;
      stamp = count;
      for (let i = 0; i < store.zones.length; i++) styleZone(i);
      poisFor = '';
      invalidate();
    }

    function tileAt(cell: number, tx: number, tz: number, create: boolean): Tile | undefined {
      const key = tileKey(cell, tx, tz);
      let tile = store.tiles.get(key);
      if (!tile && create) {
        if (store.tiles.size >= MAX_TILES) evict();
        const c = document.createElement('canvas');
        c.width = TILE_CELLS;
        c.height = TILE_CELLS;
        tile = { cell, tx, tz, zones: new Uint16Array(TILE_SAMPLES * TILE_SAMPLES), rows: 0, canvas: c, painted: -1, used: tick };
        store.tiles.set(key, tile);
      }
      return tile;
    }

    /** Forget the tiles that have gone longest without being drawn. */
    function evict(): void {
      const all = [...store.tiles.entries()].sort((a, b) => a[1].used - b[1].used);
      for (let i = 0; i < all.length / 4; i++) store.tiles.delete((all[i] as [string, Tile])[0]);
    }

    function paint(tile: Tile): void {
      paintTile(tile.zones, store, tile.tx, tile.tz, pixels);
      tile.canvas.getContext('2d')?.putImageData(image, 0, 0);
      tile.painted = stamp;
    }

    /** Sample and paint what the view needs, stopping when this frame's time is used up. */
    function work(): void {
      if (settled) return;
      const cell = viewLod(view);
      const wanted = tilesInView(view, cell);
      const start = performance.now();
      for (const { tx, tz } of wanted) {
        const tile = tileAt(cell, tx, tz, true) as Tile;
        tile.used = tick;
        while (tile.rows < TILE_SAMPLES) {
          sampleRow(zoneIndexAt, tx, tz, tile.rows, cell, tile.zones);
          tile.rows++;
          if (performance.now() - start > SAMPLE_BUDGET_MS) break;
        }
        if (tile.rows < TILE_SAMPLES) return;
        if (tile.painted !== stamp) {
          paint(tile);
          needsDraw = true;
        }
        if (performance.now() - start > SAMPLE_BUDGET_MS) return;
      }
      settled = true;
    }

    // --- drawing --------------------------------------------------------------------------------------
    function fit(): void {
      const w = canvas.clientWidth;
      const hgt = canvas.clientHeight;
      const r = Math.min(2, globalThis.devicePixelRatio || 1);
      if (w === view.width && hgt === view.height && r === ratio) return;
      if (w <= 0 || hgt <= 0) return;
      view.width = w;
      view.height = hgt;
      ratio = r;
      canvas.width = Math.round(w * r);
      canvas.height = Math.round(hgt * r);
      setViewUnit(view, parseFloat(getComputedStyle(canvas).getPropertyValue('--u')) || 1);
      invalidate();
    }

    function drawTiles(c: CanvasRenderingContext2D, cell: number): void {
      const span = tileSpan(cell);
      for (const { tx, tz } of tilesInView(view, cell)) {
        const tile = tileAt(cell, tx, tz, false);
        if (!tile || tile.painted < 0) continue;
        if (tile.painted !== stamp) paint(tile);
        tile.used = tick;
        worldToScreen(view, tx * span, tz * span, point);
        const x0 = Math.floor(point.x);
        const y0 = Math.floor(point.y);
        worldToScreen(view, (tx + 1) * span, (tz + 1) * span, point);
        c.drawImage(tile.canvas, x0, y0, Math.ceil(point.x) - x0, Math.ceil(point.y) - y0);
      }
    }

    function label(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string): void {
      c.font = `800 ${size}px 'Trebuchet MS', 'Segoe UI', system-ui, sans-serif`;
      c.lineWidth = Math.max(2.5, size * 0.28);
      c.strokeStyle = 'rgba(16, 19, 27, 0.92)';
      c.strokeText(text, x, y);
      c.fillStyle = color;
      c.fillText(text, x, y);
    }

    function drawZoneLabels(c: CanvasRenderingContext2D): void {
      // Width of a typical land in design pixels decides how much is written on it.
      const landSize = (ZONE_SIZE * view.scale) / view.unit;
      if (landSize < 34) return;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineJoin = 'round';
      const named = landSize >= 96;
      const nameSize = Math.min(17, Math.max(11, landSize / 13)) * view.unit;
      const levelSize = Math.max(10.5 * view.unit, nameSize * 0.82);
      for (const zone of store.zones) {
        worldToScreen(view, zone.center.x, zone.center.z, point);
        if (point.x < -80 || point.y < -30 || point.x > view.width + 80 || point.y > view.height + 30) continue;
        if (!pc.discovered[zone.id]) {
          if (named) {
            c.font = `800 ${nameSize * 1.5}px 'Trebuchet MS', 'Segoe UI', system-ui, sans-serif`;
            c.fillStyle = 'rgba(96, 78, 46, 0.6)';
            c.fillText('?', point.x, point.y);
          }
          continue;
        }
        const level = game.progression.effectiveZoneLevel(zone.level, player);
        const tone = TONE_COLORS[levelTone(level, pc.level)] as string;
        const freed = pc.liberated[zone.id] === 1;
        // Labels sit above the centre of a land, which is where its town (and often the character) is drawn.
        const nameY = point.y - 30 * view.unit - levelSize;
        const levelY = named ? nameY + nameSize * 0.62 + levelSize * 0.62 : point.y - 20 * view.unit;
        const levelText = !named ? `${level}` : zone.safe ? `Lv ${level} · Haven` : `Lv ${level}`;
        if (named) label(c, zone.name, point.x, nameY, nameSize, '#f6eeda');
        label(c, levelText, point.x, levelY, levelSize, tone);
        if (freed) {
          const s = (named ? 18 : 14) * view.unit;
          const img = iconImage(BEACON[0], BEACON[1]);
          const half = c.measureText(levelText).width / 2;
          if (img.complete && img.naturalWidth > 0) c.drawImage(img, point.x - half - s - 3 * view.unit, levelY - s / 2, s, s);
        }
      }
    }

    function drawPois(c: CanvasRenderingContext2D): void {
      const size = Math.max(14, Math.min(22, 26 * Math.sqrt(view.scale / view.unit))) * view.unit;
      for (const poi of pois) {
        worldToScreen(view, poi.x, poi.z, point);
        if (point.x < -size || point.y < -size || point.x > view.width + size || point.y > view.height + size) continue;
        const [id, color] = POI_ICONS[poi.type] ?? POI_ICONS.landmark;
        if (poi === selectedPoi) {
          c.beginPath();
          c.arc(point.x, point.y, size * 0.78, 0, Math.PI * 2);
          c.fillStyle = 'rgba(16, 19, 27, 0.55)';
          c.fill();
          c.lineWidth = 2 * view.unit;
          c.strokeStyle = '#ffc27a';
          c.stroke();
        }
        const img = iconImage(id, color);
        if (img.complete && img.naturalWidth > 0) c.drawImage(img, point.x - size / 2, point.y - size / 2, size, size);
      }
    }

    function drawMarkers(c: CanvasRenderingContext2D): void {
      const r = 12 * view.unit;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineJoin = 'round';
      for (const m of markers) {
        worldToScreen(view, m.x, m.z, point);
        if (point.x < -r || point.y < -r || point.x > view.width + r || point.y > view.height + r) continue;
        c.beginPath();
        c.arc(point.x, point.y, r, 0, Math.PI * 2);
        c.fillStyle = 'rgba(16, 19, 27, 0.85)';
        c.fill();
        c.lineWidth = 2.5 * view.unit;
        c.strokeStyle = m.color;
        c.stroke();
        const img = iconImage(m.icon, m.color);
        const s = r * 1.3;
        if (img.complete && img.naturalWidth > 0) c.drawImage(img, point.x - s / 2, point.y - s / 2, s, s);
        label(c, m.label, point.x, point.y + r + 9 * view.unit, 12 * view.unit, m.color);
      }
    }

    function refreshMarkers(): void {
      markers = ui.mapMarkers();
      const key = markers.map((m) => `${m.icon}|${m.color}|${m.label}|${Math.round(m.x)}|${Math.round(m.z)}`).join(';');
      if (key === markersFor) return;
      markersFor = key;
      canvas.dataset.markers = markers.map((m) => m.label).join('|');
      needsDraw = true;
    }

    function drawPlayer(c: CanvasRenderingContext2D): void {
      worldToScreen(view, player.pos.x, player.pos.z, point);
      const s = view.unit * 1.25;
      c.save();
      c.translate(Math.min(view.width - 8, Math.max(8, point.x)), Math.min(view.height - 8, Math.max(8, point.y)));
      // The character faces -Z at yaw 0, which is up on a north-up map; yaw grows counter-clockwise.
      c.rotate(-player.yaw);
      c.beginPath();
      c.moveTo(0, -9 * s);
      c.lineTo(7 * s, 8 * s);
      c.lineTo(0, 4 * s);
      c.lineTo(-7 * s, 8 * s);
      c.closePath();
      c.lineJoin = 'miter';
      c.lineWidth = 3 * s;
      c.strokeStyle = '#10131b';
      c.stroke();
      c.fillStyle = '#ff8b3d';
      c.fill();
      c.beginPath();
      c.moveTo(0, -9 * s);
      c.lineTo(0, 4 * s);
      c.lineTo(-7 * s, 8 * s);
      c.closePath();
      c.fillStyle = '#ffc27a';
      c.fill();
      c.restore();
    }

    function draw(): void {
      const c = ctx2d;
      if (!c) return;
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.fillStyle = BACKDROP;
      c.fillRect(0, 0, view.width, view.height);
      c.imageSmoothingEnabled = false;
      const current = viewLod(view);
      const level = LODS.indexOf(current);
      // Cached tiles of the coarser levels and of the next finer one stand in until the wanted level has been sampled.
      for (let i = LODS.length - 1; i > level; i--) drawTiles(c, LODS[i] as number);
      if (level > 0) drawTiles(c, LODS[level - 1] as number);
      drawTiles(c, current);
      c.imageSmoothingEnabled = true;
      drawZoneLabels(c);
      drawPois(c);
      drawMarkers(c);
      drawPlayer(c);
      // What the canvas shows, readable by tests and assistive tooling: "centreX,centreZ,scale,pending".
      canvas.dataset.view = `${Math.round(view.cx)},${Math.round(view.cz)},${view.scale.toFixed(3)},${settled ? 0 : 1}`;
    }

    function refreshPois(): void {
      const b = viewBounds(view);
      const key = `${Math.round(b.minX / 64)}|${Math.round(b.minZ / 64)}|${Math.round(b.maxX / 64)}|${Math.round(b.maxZ / 64)}`;
      if (key === poisFor) return;
      poisFor = key;
      const found = generator.poisInArea(b.minX, b.minZ, b.maxX, b.maxZ).filter((poi) => pc.discovered[poi.id] === 1);
      if (selectedPoi) {
        const id = selectedPoi.id;
        selectedPoi = found.find((p) => p.id === id) ?? selectedPoi;
        if (!found.includes(selectedPoi)) found.push(selectedPoi);
      }
      pois = found;
      invalidate();
    }

    // --- info strip -----------------------------------------------------------------------------------
    const info = h('div', 'ra-map-info');
    let infoShown = '';

    function zoneLine(zone: ZoneInfo): HTMLElement {
      const known = pc.discovered[zone.id] === 1;
      if (!known) return h('div', 'ra-map-infotext', h('div', 'ra-map-infoname', 'Uncharted land'), h('div', 'ra-note', 'Travel there to put it on your map.'));
      const level = game.progression.effectiveZoneLevel(zone.level, player);
      const tone = h('span', 'ra-tone', `Level ${level}`);
      tone.style.setProperty('--tone', `var(--ra-tone-${levelTone(level, pc.level)})`);
      const biome = biomes.find(zone.biome)?.name ?? titleCase(zone.biome);
      const state = pc.liberated[zone.id] ? ' · Freed' : zone.safe ? ' · Safe haven' : '';
      return h('div', 'ra-map-infotext', h('div', 'ra-map-infoname', zone.name), h('div', 'ra-note', `${biome} · `, tone, state));
    }

    function drawInfo(): void {
      const here = generator.zoneAt(player.pos.x, player.pos.z);
      const zone = selectedZone ?? here;
      const actionLabel = selectedPoi && action.label ? action.label(selectedPoi) : null;
      const sig = selectedPoi
        ? `poi|${selectedPoi.id}|${actionLabel ?? ''}|${pc.level}|${pc.worldTier}`
        : `zone|${zone.id}|${pc.discovered[zone.id] ?? 0}|${pc.liberated[zone.id] ?? 0}|${pc.level}|${pc.worldTier}|${selectedZone ? 1 : 0}`;
      if (sig === infoShown) return;
      infoShown = sig;
      if (selectedPoi) {
        const poi = selectedPoi;
        const [id, color] = POI_ICONS[poi.type] ?? POI_ICONS.landmark;
        const land = generator.zoneById(poi.zoneId);
        const tone = h('span', 'ra-tone', `Level ${game.progression.effectiveZoneLevel(poi.level, player)}`);
        tone.style.setProperty('--tone', `var(--ra-tone-${levelTone(game.progression.effectiveZoneLevel(poi.level, player), pc.level)})`);
        const act = actionLabel
          ? smallButton(actionLabel, () => {
            ui.sfx('ui_click');
            action.run?.(poi);
          }, { variant: 'primary', icon: 'waystone' })
          : null;
        if (act) act.dataset.act = 'mapaction';
        setChildren(info, icon(id, color, 30),
          h('div', 'ra-map-infotext', h('div', 'ra-map-infoname', poi.name), h('div', 'ra-note', `${titleCase(poi.type)} · `, tone, land ? ` · ${land.name}` : '')), act);
        return;
      }
      setChildren(info, icon(selectedZone ? 'flag' : 'compass', '#ffc27a', 30), zoneLine(zone),
        selectedZone ? null : h('span', 'ra-map-here', 'You are here'));
    }

    // --- pointer input --------------------------------------------------------------------------------
    const pointers = new Map<number, { x: number; y: number }>();
    let dragged = 0;
    let pinch = 0;

    const local = (ev: { clientX: number; clientY: number }): { x: number; y: number } => {
      const r = canvas.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    };

    function hover(ev: PointerEvent): void {
      const at = local(ev);
      const hit = nearestPoint(view, pois, at.x, at.y, POI_HIT_PX * view.unit);
      const poi = hit >= 0 ? (pois[hit] as Poi) : null;
      const world = screenToWorld(view, at.x, at.y);
      const zone = poi ? null : generator.zoneAt(world.x, world.z);
      const key = poi ? poi.id : zone ? zone.id : '';
      if (key !== hoverKey || !hoverNode) {
        hoverKey = key;
        if (poi) hoverNode = tooltipBody(poi.name, `${titleCase(poi.type)} · level ${game.progression.effectiveZoneLevel(poi.level, player)}`, action.label?.(poi) ?? undefined);
        else if (zone && pc.discovered[zone.id]) {
          hoverNode = tooltipBody(zone.name, `${biomes.find(zone.biome)?.name ?? titleCase(zone.biome)} · level ${game.progression.effectiveZoneLevel(zone.level, player)}`,
            pc.liberated[zone.id] ? 'Freed: its beacon burns again.' : undefined);
        } else hoverNode = tooltipBody('Uncharted land', 'Travel there to put it on your map.');
      }
      canvas.style.cursor = poi ? 'pointer' : 'grab';
      showTooltipAt(canvas, hoverNode, ev.clientX, ev.clientY);
    }

    function click(at: { x: number; y: number }): void {
      const hit = nearestPoint(view, pois, at.x, at.y, POI_HIT_PX * view.unit * 1.3);
      if (hit >= 0) {
        selectedPoi = pois[hit] as Poi;
        selectedZone = null;
        ui.sfx('ui_click');
      } else {
        const world = screenToWorld(view, at.x, at.y);
        const zone = generator.zoneAt(world.x, world.z);
        selectedPoi = null;
        selectedZone = selectedZone === zone ? null : zone;
      }
      invalidate();
    }

    canvas.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      canvas.setPointerCapture(ev.pointerId);
      pointers.set(ev.pointerId, local(ev));
      if (pointers.size === 1) dragged = 0;
      pinch = 0;
      hideTooltip(canvas);
    });
    canvas.addEventListener('pointermove', (ev) => {
      const prev = pointers.get(ev.pointerId);
      if (!prev) {
        if (ev.pointerType === 'mouse') hover(ev);
        return;
      }
      const at = local(ev);
      if (pointers.size === 1) {
        dragged += Math.abs(at.x - prev.x) + Math.abs(at.y - prev.y);
        if (dragged > CLICK_SLOP_PX) {
          panBy(view, at.x - prev.x, at.y - prev.y);
          follow = false;
          canvas.style.cursor = 'grabbing';
          invalidate();
        }
        pointers.set(ev.pointerId, at);
        return;
      }
      pointers.set(ev.pointerId, at);
      const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const spread = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch > 0 && spread > 0) {
        zoomAbout(view, spread / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2);
        follow = false;
        invalidate();
      }
      pinch = spread;
      dragged = CLICK_SLOP_PX + 1;
    });
    const release = (ev: PointerEvent): void => {
      const had = pointers.delete(ev.pointerId);
      pinch = 0;
      canvas.style.cursor = 'grab';
      if (had && ev.type === 'pointerup' && pointers.size === 0 && dragged <= CLICK_SLOP_PX) click(local(ev));
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', () => hideTooltip(canvas));
    canvas.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const at = local(ev);
      zoomAbout(view, Math.exp(-Math.sign(ev.deltaY) * 0.22), at.x, at.y);
      follow = false;
      hideTooltip(canvas);
      invalidate();
    }, { passive: false });
    canvas.addEventListener('keydown', (ev) => {
      const step = 60 * view.unit;
      if (ev.code === 'ArrowLeft') panBy(view, step, 0);
      else if (ev.code === 'ArrowRight') panBy(view, -step, 0);
      else if (ev.code === 'ArrowUp') panBy(view, 0, step);
      else if (ev.code === 'ArrowDown') panBy(view, 0, -step);
      else if (ev.code === 'Equal' || ev.code === 'NumpadAdd') zoomAbout(view, 1.3, view.width / 2, view.height / 2);
      else if (ev.code === 'Minus' || ev.code === 'NumpadSubtract') zoomAbout(view, 1 / 1.3, view.width / 2, view.height / 2);
      else return;
      ev.preventDefault();
      follow = false;
      invalidate();
    });

    const zoomButton = (text: string, title: string, factor: number): HTMLButtonElement => {
      const b = button(text, () => {
        ui.sfx('ui_click');
        zoomAbout(view, factor, view.width / 2, view.height / 2);
        invalidate();
      }, { className: 'ra-btn-square ra-map-btn', title });
      return b;
    };
    const recentre = button('', () => {
      ui.sfx('ui_click');
      follow = true;
      view.cx = player.pos.x;
      view.cz = player.pos.z;
      selectedPoi = null;
      selectedZone = null;
      invalidate();
    }, { icon: 'compass', className: 'ra-btn-square ra-map-btn', title: 'Centre on your character' });
    recentre.dataset.act = 'recentre';
    recentre.setAttribute('aria-label', 'Centre on your character');

    const legend = h('div', 'ra-map-legend');
    for (const [id, color, text] of LEGEND) legend.append(h('span', 'ra-map-legenditem', icon(id, color, 16), text));
    legend.append(h('span', 'ra-map-legenditem', h('span', 'ra-map-swatch ra-map-fog'), 'Uncharted'), h('span', 'ra-map-legenditem', h('span', 'ra-map-arrow'), 'You'));

    container.append(h('div', 'ra-map',
      h('div', 'ra-map-frame', canvas, h('div', 'ra-map-controls', zoomButton('+', 'Zoom in', 1.35), zoomButton('−', 'Zoom out', 1 / 1.35), recentre)),
      info, legend));

    detach = (): void => {
      saved = { generator, cx: view.cx, cz: view.cz, scale: view.scale / view.unit, follow };
      hideTooltip(canvas);
    };

    frame = (dt: number): void => {
      tick++;
      fit();
      syncDiscoveries();
      if (follow && (view.cx !== player.pos.x || view.cz !== player.pos.z)) {
        view.cx = player.pos.x;
        view.cz = player.pos.z;
        invalidate();
      }
      const px = Math.round(player.pos.x);
      const pz = Math.round(player.pos.z);
      const yaw = Math.round(player.yaw * 20);
      if (px !== shownX || pz !== shownZ || yaw !== shownYaw) {
        shownX = px;
        shownZ = pz;
        shownYaw = yaw;
        needsDraw = true;
      }
      if (action.version !== actionVersion) {
        actionVersion = action.version;
        infoShown = '';
        hoverKey = '';
        needsDraw = true;
      }
      poiTimer -= dt;
      if (poiTimer <= 0) {
        poiTimer = POI_REFRESH_SECONDS;
        refreshPois();
        refreshMarkers();
      }
      work();
      if (needsDraw) {
        needsDraw = false;
        draw();
        drawInfo();
      }
    };
  }

  return {
    id: 'map',
    title: 'World Map',
    icon: 'map',
    hotkey: 'KeyM',
    blocking: true,
    width: 'wide',
    render(container: HTMLElement, ctx: PanelContext): void {
      cleanup();
      const game = ctx.game;
      const player = game?.player;
      const pc = player?.player;
      if (!game || !player || !pc) {
        container.append(emptyNote('No character is in the world.'));
        return;
      }
      build(container, game, player, pc);
    },
    update(dt: number): void {
      frame?.(dt);
    },
    onClose(): void {
      cleanup();
    },
  };
}
