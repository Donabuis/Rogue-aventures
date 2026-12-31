import * as THREE from 'three';
import { CHUNK_SIZE } from '../../../core/constants';
import type { Game } from '../../../core/game';
import type { RenderContext } from '../core';
import { type BuiltLevel, INSTANCE_BYTES } from './builder';
import { updateCoverage } from './coverage';
import { type FarLayout, type LevelSpec, LAYOUT_HIGH, RECENTRE_CELLS, isStale, layoutFor, offCentre, snapOrigin } from './layout';
import { LevelMesh } from './level-mesh';
import { createFarMaterials } from './material';
import { FarBuildService } from './service';
import type { FarLayerApi, FarStats } from './types';

/** Main-thread time per frame for building without a worker. */
const BUILD_BUDGET_MS = 2;
/** Quads copied to the GPU per frame: about 250 kB. */
const UPLOAD_QUADS = 16384;
/** Detailed chunks stay loaded this far beyond the view distance. */
const COVERAGE_MARGIN = 3;
/** Small shapes are built from this far inside the view range outwards. */
const PLAIN_MARGIN = 48;

/**
 * Far-terrain layer: a level-of-detail landscape from the world generator alone, from the edge of
 * the detailed chunks to the horizon. See layout.ts for how the levels nest, builder.ts for their
 * geometry and material.ts for the seams. Levels are rebuilt one at a time, finest first, each only
 * when the player has moved out of its centre.
 */
export function createFarLayer(ctx: RenderContext): FarLayerApi {
  const group = new THREE.Group();
  group.name = 'far';
  ctx.scene.add(group);
  const materials = createFarMaterials(LAYOUT_HIGH.levels.length);
  const coverage = materials.coverage.image.data as Uint8Array;

  let game: Game | null = null;
  let service: FarBuildService | null = null;
  let layout: FarLayout | null = null;
  let meshes: LevelMesh[] = [];
  let arrived: BuiltLevel | null = null;
  /** Builds carry an id; results of an earlier layout or place are dropped. */
  let nextId = 0;
  let wantedId = -1;
  let builds = 0;
  let buildMs = 0;
  let peakUpload = 0;

  const isMeshed = (cx: number, cz: number): boolean => ctx.client.terrain.isChunkMeshed(cx, cz);

  function clear(): void {
    for (const m of meshes) m.dispose();
    meshes = [];
    layout = null;
    arrived = null;
    wantedId = -1;
  }

  function stop(): void {
    clear();
    service?.dispose();
    service = null;
  }

  function begin(next: FarLayout): void {
    clear();
    layout = next;
    next.levels.forEach((spec, i) => {
      const m = materials.levels[i];
      if (!m) throw new Error('far layout has more levels than materials');
      m.cell.value = spec.cell;
      meshes.push(new LevelMesh(group, m.material));
    });
  }

  /** Start building the finest missing level, or else the one furthest off centre for its cell size. */
  function schedule(s: FarBuildService, l: FarLayout, x: number, z: number, plain: number): void {
    if (s.busy || arrived) return;
    let pick = -1;
    let worst = RECENTRE_CELLS;
    for (let i = 0; i < l.levels.length; i++) {
      const mesh = meshes[i] as LevelMesh;
      if (mesh.uploading) continue;
      if (!mesh.shown) {
        pick = i;
        break;
      }
      const off = offCentre(mesh.originX, mesh.originZ, x, z, (l.levels[i] as LevelSpec).cell);
      if (off <= worst) continue;
      worst = off;
      pick = i;
    }
    if (pick < 0) return;
    const spec = l.levels[pick] as LevelSpec;
    wantedId = nextId++;
    s.build({
      id: wantedId, level: pick, cell: spec.cell, half: spec.half, hole: spec.hole,
      originX: snapOrigin(x, spec.cell), originZ: snapOrigin(z, spec.cell), range: l.range,
      plain, outer: pick < l.levels.length - 1,
    });
  }

  /** Cut every level out where a finer one is shown. */
  function updateCuts(l: FarLayout): void {
    for (let i = 0; i < l.levels.length; i++) {
      const inner = (materials.levels[i] as (typeof materials.levels)[number]).inner.value;
      const fine = l.levels[i - 1];
      const mesh = meshes[i - 1];
      if (!fine || !mesh?.shown) {
        inner.set(1, 1, 0, 0);
        continue;
      }
      const reach = fine.half * fine.cell;
      inner.set(mesh.originX - reach, mesh.originZ - reach, mesh.originX + reach, mesh.originZ + reach);
    }
  }

  function isReady(): boolean {
    return layout !== null && service !== null && !service.busy && arrived === null && meshes.every((m) => m.shown && !m.uploading);
  }

  return {
    name: 'far',

    onGameStart(g: Game): void {
      stop();
      game = g;
      coverage.fill(0);
      materials.coverage.needsUpdate = true;
      builds = 0;
      buildMs = 0;
      peakUpload = 0;
    },

    onGameEnd(c: RenderContext): void {
      stop();
      game = null;
      c.env.farRange = 0;
    },

    update(dt: number, c: RenderContext): void {
      const wanted = game ? layoutFor(c.client.settings.quality, c.client.settings.farTerrain) : null;
      c.env.farRange = wanted?.range ?? 0;
      if (!game || !wanted) {
        if (service) stop();
        return;
      }
      if (!c.hasPlayer) return;
      const { x, z } = c.playerPos;
      service ??= new FarBuildService(game.seed, game.world.generator, (level) => {
        builds++;
        buildMs += level.ms;
        if (level.id === wantedId) arrived = level;
      });
      if (wanted !== layout) begin(wanted);

      for (let i = 0; i < meshes.length; i++) {
        const mesh = meshes[i] as LevelMesh;
        const spec = wanted.levels[i] as LevelSpec;
        if (mesh.shown && isStale(spec, mesh.originX, mesh.originZ, x, z)) mesh.hide();
      }

      service.pump(BUILD_BUDGET_MS);
      if (arrived) {
        const mesh = meshes[arrived.level] as LevelMesh;
        const spec = wanted.levels[arrived.level] as LevelSpec;
        if (!isStale(spec, arrived.originX, arrived.originZ, x, z)) mesh.begin(arrived);
        arrived = null;
      }
      let room = UPLOAD_QUADS;
      for (let i = 0; i < meshes.length && room > 0; i++) room -= (meshes[i] as LevelMesh).advance(room);
      peakUpload = Math.max(peakUpload, (UPLOAD_QUADS - room) * INSTANCE_BYTES);
      updateCuts(wanted);
      schedule(service, wanted, x, z, c.env.viewRange - PLAIN_MARGIN);

      const view = Math.round(c.client.settings.viewDistance) + COVERAGE_MARGIN;
      if (updateCoverage(coverage, Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE), view, dt, isMeshed)) materials.coverage.needsUpdate = true;
      materials.update(c.time, c.env, c.client.terrain.lighting, x, z);
    },

    stats(): FarStats {
      let quads = 0;
      let drawCalls = 0;
      for (const m of meshes) {
        if (!m.shown) continue;
        quads += m.count;
        drawCalls++;
      }
      return {
        ready: isReady(), range: layout?.range ?? 0, triangles: quads * 2, drawCalls, mode: service ? service.mode : 'idle', builds, buildMs, peakUpload,
      };
    },

    dispose(): void {
      stop();
      materials.dispose();
      ctx.scene.remove(group);
    },
  };
}
