import * as THREE from 'three';
import { CHUNK_SIZE } from '../../../core/constants';
import type { Game } from '../../../core/game';
import { BLOCK_SOLID } from '../../../content/blocks';
import { type Chunk, chunkKey } from '../../../sim/world/chunk';
import type { RenderContext } from '../core';
import { underRock } from './cover';
import { createTerrainMaterials } from './materials';
import { type ChunkMesh, type MeshPart, editReach, topLayer } from './mesher';
import { type ChunkJob, ChunkWorkPool, type PoolClient } from './pool';
import type { TerrainLayerApi } from './types';

const MIN_VIEW = 2;
const MAX_VIEW = 24;
/** Chunks stay loaded this many chunks beyond the view distance before they are unloaded. */
const KEEP_MARGIN = 2;
/** Main-thread time per frame for applying results (and for running jobs when there are no workers). */
const FRAME_BUDGET_MS = 3;
const LOADING_BUDGET_MS = 12;
/** New chunk geometries handed to the GPU per frame while playing. */
const MAX_UPLOADS_PER_FRAME = 6;
/** Chunks unloaded per frame, so a teleport does not free hundreds of meshes at once. */
const MAX_UNLOADS_PER_FRAME = 24;
const MAX_FAILURES = 3;
const LAYER = CHUNK_SIZE * CHUNK_SIZE;

/**
 * Level of detail per quality setting. Vegetation shrinks away towards `detailRange` blocks from the
 * camera and its meshes are hidden beyond; ground scatter, leaf sprigs and water plants already go at
 * `fineRange`. Faces without sky light are only drawn in chunks within
 * `caveRadius` chunks of the player, or `coveredRadius` while the player is under rock (in a cave).
 * `surfaceFade` above 1 lets the surface patterns fade out closer to the camera.
 */
interface DetailLevel {
  detailRange: number;
  fineRange: number;
  caveRadius: number;
  coveredRadius: number;
  surfaceFade: number;
}
const DETAIL_LEVELS: Record<'low' | 'medium' | 'high', DetailLevel> = {
  low: { detailRange: 56, fineRange: 32, caveRadius: 1, coveredRadius: 3, surfaceFade: 1.8 },
  medium: { detailRange: 88, fineRange: 48, caveRadius: 2, coveredRadius: 4, surfaceFade: 1.3 },
  high: { detailRange: 104, fineRange: 52, caveRadius: 2, coveredRadius: 5, surfaceFade: 1 },
};

interface Entry {
  readonly key: number;
  readonly cx: number;
  readonly cz: number;
  /** Identifies this entry in mesh jobs, so a result for a chunk that was unloaded in between is dropped. */
  readonly serial: number;
  chunk: Chunk | null;
  /** Chunk revision the mesh state accounts for. */
  revision: number;
  /** Upper bound of the chunk's highest non-air layer, plus one. */
  top: number;
  generating: boolean;
  meshing: boolean;
  meshed: boolean;
  /** The mesh is missing or out of date. */
  dirty: boolean;
  /** Waiting in the urgent remesh list. */
  queued: boolean;
  /** The running mesh job answers an edit; its result jumps the upload queue. */
  priority: boolean;
  failures: number;
  opaque: THREE.Mesh | null;
  blended: THREE.Mesh | null;
  detail: THREE.Mesh | null;
  /** Index counts of the sky-lit range and of everything, per part. */
  opaqueSurface: number;
  opaqueAll: number;
  blendedSurface: number;
  blendedAll: number;
  detailDistant: number;
  detailSurface: number;
  detailAll: number;
  /** Draws its underground faces too. */
  full: boolean;
}

function releaseArray(this: THREE.BufferAttribute): void {
  // The data lives on the GPU now; drop the CPU copy.
  (this as { array: unknown }).array = null;
}

function noRaycast(): void {}

function buildGeometry(part: MeshPart): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(part.positions, 3).onUpload(releaseArray));
  geometry.setAttribute('normal', new THREE.BufferAttribute(part.normals, 3, true).onUpload(releaseArray));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(part.colors, 4, true).onUpload(releaseArray));
  geometry.setAttribute('aLight', new THREE.BufferAttribute(part.light, 4, false).onUpload(releaseArray));
  if (part.surface) geometry.setAttribute('aSurface', new THREE.BufferAttribute(part.surface, 4, false).onUpload(releaseArray));
  geometry.setIndex(new THREE.BufferAttribute(part.indices, 1).onUpload(releaseArray));
  // Exact bounds, so frustum culling works without three.js reading the positions back.
  const box = new THREE.Box3(new THREE.Vector3(0, part.minY, 0), new THREE.Vector3(CHUNK_SIZE, part.maxY, CHUNK_SIZE));
  geometry.boundingBox = box;
  geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  return geometry;
}

/**
 * Terrain layer: streams chunks around the player through a worker pool, inserts them into the
 * world, keeps an opaque, a blended and a detail (vegetation) mesh per chunk up to date, and unloads
 * distant chunks. Distant chunks draw less: see DETAIL_LEVELS.
 */
export function createTerrainLayer(ctx: RenderContext): TerrainLayerApi {
  const group = new THREE.Group();
  group.name = 'terrain';
  ctx.scene.add(group);
  const materials = createTerrainMaterials();

  let game: Game | null = null;
  let pool: ChunkWorkPool | null = null;
  let unsubscribe: Array<() => void> = [];
  const entries = new Map<number, Entry>();
  /** Keys of edited chunks waiting for a remesh, most urgent first. */
  const urgent: number[] = [];
  const generated: Array<{ cx: number; cz: number; blocks: Uint8Array }> = [];
  const meshes: Array<{ entry: Entry; mesh: ChunkMesh }> = [];
  /** Chunk offsets from the player's chunk, nearest first, as (dx, dz, distance squared) triples. */
  let offsets = new Int32Array(0);
  let meshRadiusSq = 0;
  let radius = 0;
  let pcx = 0;
  let pcz = 0;
  let located = false;
  /** Chunks beyond the keep range are still waiting to be unloaded. */
  let unloading = false;
  /** Nothing can be scheduled until something changes. */
  let settled = false;
  let serial = 0;
  let loadedCount = 0;
  let meshedCount = 0;
  /** Triangles submitted for drawing, before frustum culling. */
  let triangles = 0;
  let detailRange = DETAIL_LEVELS.high.detailRange;

  function buildOffsets(r: number): void {
    const list: Array<[number, number, number]> = [];
    const genRadiusSq = (r + 2) * (r + 2);
    for (let dz = -r - 1; dz <= r + 1; dz++) {
      for (let dx = -r - 1; dx <= r + 1; dx++) {
        const d = dx * dx + dz * dz;
        if (d <= genRadiusSq) list.push([dx, dz, d]);
      }
    }
    list.sort((a, b) => a[2] - b[2]);
    offsets = new Int32Array(list.length * 3);
    list.forEach((o, i) => offsets.set(o, i * 3));
    meshRadiusSq = (r + 0.5) * (r + 0.5);
  }

  function createEntry(cx: number, cz: number): Entry {
    const entry: Entry = {
      key: chunkKey(cx, cz), cx, cz, serial: ++serial, chunk: null, revision: 0, top: 0, generating: false, meshing: false,
      meshed: false, dirty: true, queued: false, priority: false, failures: 0, opaque: null, blended: null, detail: null,
      opaqueSurface: 0, opaqueAll: 0, blendedSurface: 0, blendedAll: 0, detailDistant: 0, detailSurface: 0, detailAll: 0, full: true,
    };
    entries.set(entry.key, entry);
    return entry;
  }

  function disposeMesh(mesh: THREE.Mesh | null): void {
    if (!mesh) return;
    group.remove(mesh);
    mesh.geometry.dispose();
  }

  function removeEntry(entry: Entry): void {
    if (entries.get(entry.key) !== entry) return;
    entries.delete(entry.key);
    disposeMesh(entry.opaque);
    disposeMesh(entry.blended);
    disposeMesh(entry.detail);
    if (entry.meshed) meshedCount--;
    if (entry.chunk) loadedCount--;
    settled = false;
  }

  function neighboursLoaded(entry: Entry): boolean {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!entries.get(chunkKey(entry.cx + dx, entry.cz + dz))?.chunk) return false;
      }
    }
    return true;
  }

  function markDirty(entry: Entry, first: boolean): void {
    entry.dirty = true;
    settled = false;
    if (!entry.meshed || entry.queued) return;
    entry.queued = true;
    if (first) urgent.unshift(entry.key);
    else urgent.push(entry.key);
  }

  /** Mark the chunks around `entry` whose meshes can see a change `reach` blocks from local position (lx, lz). */
  function markAround(entry: Entry, lx: number, lz: number, reach: number): void {
    for (let dz = -1; dz <= 1; dz++) {
      if (dz !== 0 && (dz < 0 ? lz >= reach : lz < CHUNK_SIZE - reach)) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        if (dx !== 0 && (dx < 0 ? lx >= reach : lx < CHUNK_SIZE - reach)) continue;
        const other = entries.get(chunkKey(entry.cx + dx, entry.cz + dz));
        if (other) markDirty(other, false);
      }
    }
  }

  function meshJob(entry: Entry): ChunkJob {
    const copy = pool?.mode === 'workers';
    const blocks: Array<Uint8Array | null> = [];
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const other = entries.get(chunkKey(entry.cx + dx, entry.cz + dz));
        if (!other?.chunk) {
          blocks.push(null);
          continue;
        }
        // Only the layers that hold blocks travel to the worker.
        const length = other.top * LAYER;
        blocks.push(copy ? other.chunk.blocks.slice(0, length) : other.chunk.blocks.subarray(0, length));
      }
    }
    entry.meshing = true;
    entry.dirty = false;
    return { kind: 'mesh', cx: entry.cx, cz: entry.cz, tag: entry.serial, blocks };
  }

  const client: PoolClient = {
    nextJob(): ChunkJob | null {
      if (!game || !located) return null;
      for (let i = 0; i < urgent.length; i++) {
        const entry = entries.get(urgent[i] as number);
        if (entry?.meshing && entry.dirty) continue;
        urgent.splice(i--, 1);
        if (!entry) continue;
        entry.queued = false;
        if (!entry.dirty || !entry.chunk || entry.failures >= MAX_FAILURES || !neighboursLoaded(entry)) continue;
        entry.priority = true;
        return meshJob(entry);
      }
      if (settled) return null;
      let waiting = generated.length > 0;
      for (let i = 0; i < offsets.length; i += 3) {
        const cx = pcx + (offsets[i] as number);
        const cz = pcz + (offsets[i + 1] as number);
        const entry = entries.get(chunkKey(cx, cz)) ?? createEntry(cx, cz);
        if (entry.generating || entry.meshing) {
          waiting = true;
        } else if (entry.failures >= MAX_FAILURES) {
          continue;
        } else if (!entry.chunk) {
          entry.generating = true;
          return { kind: 'generate', cx, cz };
        } else if (entry.dirty && (offsets[i + 2] as number) <= meshRadiusSq) {
          if (neighboursLoaded(entry)) return meshJob(entry);
          waiting = true;
        }
      }
      settled = !waiting;
      return null;
    },
    onGenerated(job, blocks): void {
      generated.push({ cx: job.cx, cz: job.cz, blocks });
    },
    onMeshed(job, mesh): void {
      const entry = entries.get(chunkKey(job.cx, job.cz));
      if (!entry || job.kind !== 'mesh' || entry.serial !== job.tag) return;
      entry.meshing = false;
      entry.failures = 0;
      if (entry.priority) meshes.unshift({ entry, mesh });
      else meshes.push({ entry, mesh });
      entry.priority = false;
    },
    onAborted(job, message, retry): void {
      const entry = entries.get(chunkKey(job.cx, job.cz));
      if (!entry) return;
      if (job.kind === 'generate') {
        entry.generating = false;
      } else if (entry.serial === job.tag) {
        entry.meshing = false;
        entry.priority = false;
        entry.dirty = true;
      }
      settled = false;
      if (retry) return;
      entry.failures++;
      console.error(`[terrain] ${job.kind} job for chunk ${job.cx},${job.cz} failed${entry.failures >= MAX_FAILURES ? ' (giving up)' : ''}: ${message}`);
    },
  };

  function onChunkLoaded(cx: number, cz: number): void {
    const chunk = game?.world.getChunk(cx, cz);
    if (!chunk) return;
    const entry = entries.get(chunkKey(cx, cz)) ?? createEntry(cx, cz);
    const replaced = entry.chunk !== null;
    if (!replaced) loadedCount++;
    entry.chunk = chunk;
    entry.revision = chunk.revision;
    entry.top = topLayer(chunk.blocks);
    entry.generating = false;
    markDirty(entry, false);
    // New data for a chunk that neighbours were already meshed against.
    if (replaced) markAround(entry, 0, 0, CHUNK_SIZE);
    settled = false;
  }

  function onBlockChanged(x: number, y: number, z: number, oldId: number, newId: number): void {
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const entry = entries.get(chunkKey(cx, cz));
    if (!entry?.chunk) return;
    entry.revision = entry.chunk.revision;
    if (newId !== 0 && y + 1 > entry.top) entry.top = y + 1;
    markDirty(entry, true);
    markAround(entry, x - cx * CHUNK_SIZE, z - cz * CHUNK_SIZE, editReach(oldId, newId));
  }

  /** Blocks changed without an event (direct chunk writes): where is unknown, so refresh the chunk and all neighbours. */
  function pollRevisions(): void {
    for (const entry of entries.values()) {
      const chunk = entry.chunk;
      if (!chunk || chunk.revision === entry.revision) continue;
      entry.revision = chunk.revision;
      entry.top = topLayer(chunk.blocks);
      markDirty(entry, true);
      markAround(entry, 0, 0, CHUNK_SIZE);
    }
  }

  /** Unload chunks beyond the keep range, a limited number per call. Returns true when some are left. */
  function unloadFar(): boolean {
    const world = (game as Game).world;
    const limit = radius + KEEP_MARGIN;
    const doomed: Entry[] = [];
    for (const entry of entries.values()) {
      if (Math.max(Math.abs(entry.cx - pcx), Math.abs(entry.cz - pcz)) <= limit) continue;
      if (doomed.length === MAX_UNLOADS_PER_FRAME) return finishUnload(world, doomed, true);
      doomed.push(entry);
    }
    return finishUnload(world, doomed, false);
  }

  function finishUnload(world: Game['world'], doomed: Entry[], more: boolean): boolean {
    for (const entry of doomed) {
      // Removing a loaded chunk comes back through 'world:chunkUnloaded', which drops the entry.
      if (entry.chunk) world.removeChunk(entry.cx, entry.cz);
      removeEntry(entry);
    }
    return more;
  }

  function applyGenerated(deadline: number): void {
    const world = (game as Game).world;
    let done = 0;
    while (done < generated.length && (done === 0 || performance.now() < deadline)) {
      const { cx, cz, blocks } = generated[done++] as (typeof generated)[number];
      const entry = entries.get(chunkKey(cx, cz));
      // Dropped while it was being generated, or loaded by someone else in the meantime.
      if (!entry || entry.chunk || world.getChunk(cx, cz)) {
        if (entry) entry.generating = false;
        continue;
      }
      try {
        world.addChunk(cx, cz, blocks);
      } catch (err) {
        client.onAborted({ kind: 'generate', cx, cz }, err instanceof Error ? err.message : String(err), false);
      }
    }
    generated.splice(0, done);
  }

  function setPart(entry: Entry, current: THREE.Mesh | null, part: MeshPart | null, material: THREE.Material): THREE.Mesh | null {
    if (!part) {
      disposeMesh(current);
      return null;
    }
    const geometry = buildGeometry(part);
    if (current) {
      current.geometry.dispose();
      current.geometry = geometry;
      return current;
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(entry.cx * CHUNK_SIZE, 0, entry.cz * CHUNK_SIZE);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.receiveShadow = true;
    mesh.castShadow = material === materials.opaque;
    // Chunk geometry keeps no CPU copy; block picking goes through World.raycast.
    mesh.raycast = noRaycast;
    // Water and glass go before other transparent objects, which then draw over them where they are in front.
    if (material === materials.blended) mesh.renderOrder = -1;
    group.add(mesh);
    return mesh;
  }

  /** Draw all of a part, or only its sky-lit faces. */
  function setRange(mesh: THREE.Mesh | null, surface: number, all: number, full: boolean): void {
    if (!mesh) return;
    const count = full ? all : surface;
    mesh.geometry.setDrawRange(0, count);
    mesh.visible = count > 0;
  }

  const solidAt = (x: number, y: number, z: number): number => {
    const id = game?.world.getBlock(x, y, z) ?? 0;
    return BLOCK_SOLID[id] === 1 ? id : 0;
  };

  /**
   * Choose what every chunk draws this frame: underground faces only near the player, vegetation
   * only within the detail range of the camera. Also totals the triangles submitted.
   */
  function updateDetail(c: RenderContext, world: Game['world']): void {
    const level = DETAIL_LEVELS[c.client.settings.quality] ?? DETAIL_LEVELS.high;
    detailRange = Math.min(level.detailRange, Math.max(32, c.env.viewRange));
    const covered = underRock(c.playerPos.x, c.playerPos.y, c.playerPos.z, world.topSolidY(c.playerPos.x, c.playerPos.z), solidAt);
    const caveRadius = covered ? level.coveredRadius : level.caveRadius;
    const camX = c.camera.position.x;
    const camZ = c.camera.position.z;
    const rangeSq = detailRange * detailRange;
    const fineSq = level.fineRange * level.fineRange;
    let total = 0;
    for (const entry of entries.values()) {
      if (!entry.meshed) continue;
      const full = Math.max(Math.abs(entry.cx - pcx), Math.abs(entry.cz - pcz)) <= caveRadius;
      if (full !== entry.full) {
        entry.full = full;
        setRange(entry.opaque, entry.opaqueSurface, entry.opaqueAll, full);
        setRange(entry.blended, entry.blendedSurface, entry.blendedAll, full);
      }
      total += full ? entry.opaqueAll + entry.blendedAll : entry.opaqueSurface + entry.blendedSurface;
      if (entry.detail) {
        // Distance from the camera to the nearest point of the chunk's footprint.
        const x0 = entry.cx * CHUNK_SIZE;
        const z0 = entry.cz * CHUNK_SIZE;
        const dx = camX < x0 ? x0 - camX : camX > x0 + CHUNK_SIZE ? camX - x0 - CHUNK_SIZE : 0;
        const dz = camZ < z0 ? z0 - camZ : camZ > z0 + CHUNK_SIZE ? camZ - z0 - CHUNK_SIZE : 0;
        const distSq = dx * dx + dz * dz;
        const count = distSq >= rangeSq ? 0 : full ? entry.detailAll : distSq < fineSq ? entry.detailSurface : entry.detailDistant;
        entry.detail.visible = count > 0;
        entry.detail.geometry.setDrawRange(0, count);
        total += count;
      }
    }
    triangles = total / 3;
  }

  function applyMeshes(deadline: number, limit: number): void {
    let done = 0;
    while (done < meshes.length && done < limit && (done === 0 || performance.now() < deadline)) {
      const { entry, mesh } = meshes[done++] as (typeof meshes)[number];
      if (entries.get(entry.key) !== entry) continue;
      entry.opaque = setPart(entry, entry.opaque, mesh.opaque, materials.opaque);
      entry.blended = setPart(entry, entry.blended, mesh.blended, materials.blended);
      entry.detail = setPart(entry, entry.detail, mesh.detail, materials.detail);
      entry.opaqueSurface = mesh.opaque?.surfaceIndexCount ?? 0;
      entry.opaqueAll = mesh.opaque?.indexCount ?? 0;
      entry.blendedSurface = mesh.blended?.surfaceIndexCount ?? 0;
      entry.blendedAll = mesh.blended?.indexCount ?? 0;
      entry.detailDistant = mesh.detail?.distantIndexCount ?? 0;
      entry.detailSurface = mesh.detail?.surfaceIndexCount ?? 0;
      entry.detailAll = mesh.detail?.indexCount ?? 0;
      setRange(entry.opaque, entry.opaqueSurface, entry.opaqueAll, entry.full);
      setRange(entry.blended, entry.blendedSurface, entry.blendedAll, entry.full);
      if (!entry.meshed) {
        entry.meshed = true;
        meshedCount++;
      }
    }
    meshes.splice(0, done);
  }

  function isReady(): boolean {
    if (!game || !located) return false;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) if (!entries.get(chunkKey(pcx + dx, pcz + dz))?.meshed) return false;
    }
    return true;
  }

  function endGame(): void {
    for (const off of unsubscribe) off();
    unsubscribe = [];
    pool?.dispose();
    pool = null;
    game = null;
    for (const entry of entries.values()) {
      disposeMesh(entry.opaque);
      disposeMesh(entry.blended);
      disposeMesh(entry.detail);
    }
    entries.clear();
    urgent.length = 0;
    generated.length = 0;
    meshes.length = 0;
    located = false;
    unloading = false;
    loadedCount = 0;
    meshedCount = 0;
    triangles = 0;
  }

  return {
    name: 'terrain',
    lighting: materials.lighting,

    onGameStart(g: Game): void {
      endGame();
      game = g;
      radius = 0;
      settled = false;
      pool = new ChunkWorkPool(g.seed, g.world.generator, client);
      unsubscribe = [
        g.events.on('world:chunkLoaded', (e) => onChunkLoaded(e.cx, e.cz)),
        g.events.on('world:chunkUnloaded', (e) => {
          const entry = entries.get(chunkKey(e.cx, e.cz));
          if (entry) removeEntry(entry);
        }),
        g.events.on('world:blockChanged', (e) => onBlockChanged(e.x, e.y, e.z, e.oldId, e.newId)),
      ];
      for (const chunk of g.world.chunks.values()) onChunkLoaded(chunk.cx, chunk.cz);
    },

    onGameEnd(): void {
      endGame();
    },

    update(_dt: number, c: RenderContext): void {
      const level = DETAIL_LEVELS[c.client.settings.quality] ?? DETAIL_LEVELS.high;
      materials.update(c.time, c.env, detailRange, level.fineRange, level.surfaceFade);
      if (!game || !pool || !c.hasPlayer) return;
      const cx = Math.floor(c.playerPos.x / CHUNK_SIZE);
      const cz = Math.floor(c.playerPos.z / CHUNK_SIZE);
      const view = Math.max(MIN_VIEW, Math.min(MAX_VIEW, Math.round(c.client.settings.viewDistance) || MIN_VIEW));
      let moved = !located || cx !== pcx || cz !== pcz;
      if (view !== radius) {
        radius = view;
        buildOffsets(view);
        moved = true;
      }
      if (moved) {
        pcx = cx;
        pcz = cz;
        located = true;
        settled = false;
        unloading = true;
      }
      if (unloading) unloading = unloadFar();
      pollRevisions();

      const loading = !isReady();
      const deadline = performance.now() + (loading ? LOADING_BUDGET_MS : FRAME_BUDGET_MS);
      applyGenerated(deadline);
      applyMeshes(deadline, loading ? Infinity : MAX_UPLOADS_PER_FRAME);
      updateDetail(c, game.world);
      pool.pump(loading ? LOADING_BUDGET_MS : FRAME_BUDGET_MS);
    },

    isReady,

    progress(): number {
      if (!game || !located) return 0;
      let loaded = 0;
      let meshed = 0;
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          const entry = entries.get(chunkKey(pcx + dx, pcz + dz));
          if (entry?.chunk) loaded++;
          if (entry?.meshed && Math.abs(dx) <= 1 && Math.abs(dz) <= 1) meshed++;
        }
      }
      // 25 chunks have to be generated before the inner 9 can be meshed; meshing counts double.
      return (loaded + meshed * 2) / (25 + 9 * 2);
    },

    stats() {
      let pending = generated.length + meshes.length + (unloading ? 1 : 0);
      if (located) {
        for (let i = 0; i < offsets.length; i += 3) {
          const entry = entries.get(chunkKey(pcx + (offsets[i] as number), pcz + (offsets[i + 1] as number)));
          if (!entry?.chunk) pending++;
          else if ((offsets[i + 2] as number) <= meshRadiusSq && (entry.dirty || entry.meshing || !entry.meshed)) pending++;
        }
      }
      return { loaded: loadedCount, meshed: meshedCount, pending, triangles };
    },

    isChunkMeshed(cx: number, cz: number): boolean {
      return entries.get(chunkKey(cx, cz))?.meshed === true;
    },

    workMode() {
      return pool ? pool.mode : 'idle';
    },

    dispose(): void {
      endGame();
      materials.dispose();
      ctx.scene.remove(group);
    },
  };
}
