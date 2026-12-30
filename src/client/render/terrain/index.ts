import * as THREE from 'three';
import { CHUNK_SIZE, SEA_LEVEL } from '../../../core/constants';
import type { Game } from '../../../core/game';
import { blockDef } from '../../../content/blocks';
import { chunkKey } from '../../../sim/world/chunk';
import type { RenderContext } from '../core';
import type { TerrainLayerApi } from './types';

/**
 * PLACEHOLDER terrain: synchronous generation and a surface-only mesh, one chunk per frame.
 * The terrain rendering module owns and replaces this file (worker pool, greedy meshing, AO, water).
 */
export function createTerrainLayer(ctx: RenderContext): TerrainLayerApi {
  const group = new THREE.Group();
  group.name = 'terrain';
  ctx.scene.add(group);
  const solidMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const waterMat = new THREE.MeshLambertMaterial({ color: 0x3d7fd9, transparent: true, opacity: 0.7 });
  const meshes = new Map<number, THREE.Object3D>();
  let game: Game | null = null;
  const RADIUS = 3;

  function build(cx: number, cz: number): THREE.Object3D {
    const g = game as Game;
    const chunk = g.world.ensureChunk(cx, cz);
    const pos: number[] = [];
    const col: number[] = [];
    const water: number[] = [];
    const c = new THREE.Color();
    const height = (lx: number, lz: number): number =>
      lx >= 0 && lz >= 0 && lx < CHUNK_SIZE && lz < CHUNK_SIZE
        ? chunk.heightmap[lx | (lz << 5)]
        : g.world.generator.surfaceHeight(cx * CHUNK_SIZE + lx, cz * CHUNK_SIZE + lz);
    const quad = (v: number[], shade: number, hex: number): void => {
      c.setHex(hex).multiplyScalar(shade);
      for (const i of [0, 1, 2, 0, 2, 3]) {
        pos.push(v[i * 3] as number, v[i * 3 + 1] as number, v[i * 3 + 2] as number);
        col.push(c.r, c.g, c.b);
      }
    };
    for (let z = 0; z < CHUNK_SIZE; z++) {
      for (let x = 0; x < CHUNK_SIZE; x++) {
        const h = height(x, z);
        const top = blockDef(chunk.get(x, h, z));
        quad([x, h + 1, z, x, h + 1, z + 1, x + 1, h + 1, z + 1, x + 1, h + 1, z], 1, top.colorTop ?? top.color);
        const sides: Array<[number, number, number[]]> = [
          [1, 0, [x + 1, 0, z + 1, x + 1, 0, z, x + 1, 1, z, x + 1, 1, z + 1]],
          [-1, 0, [x, 0, z, x, 0, z + 1, x, 1, z + 1, x, 1, z]],
          [0, 1, [x, 0, z + 1, x + 1, 0, z + 1, x + 1, 1, z + 1, x, 1, z + 1]],
          [0, -1, [x + 1, 0, z, x, 0, z, x, 1, z, x + 1, 1, z]],
        ];
        for (const [dx, dz, v] of sides) {
          const nh = height(x + dx, z + dz);
          for (let y = nh + 1; y <= h; y++) {
            const d = blockDef(chunk.get(x, y, z));
            quad(v.map((n, i) => (i % 3 === 1 ? n + y : n)), dx !== 0 ? 0.78 : 0.86, d.color);
          }
        }
        if (h < SEA_LEVEL - 1) {
          const y = SEA_LEVEL - 0.12;
          water.push(x, y, z, x, y, z + 1, x + 1, y, z + 1, x, y, z, x + 1, y, z + 1, x + 1, y, z);
        }
      }
    }
    const root = new THREE.Group();
    root.position.set(cx * CHUNK_SIZE, 0, cz * CHUNK_SIZE);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    root.add(new THREE.Mesh(geo, solidMat));
    if (water.length) {
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.Float32BufferAttribute(water, 3));
      wg.computeVertexNormals();
      root.add(new THREE.Mesh(wg, waterMat));
    }
    return root;
  }

  const playerChunk = (): [number, number] => [Math.floor(ctx.playerPos.x / CHUNK_SIZE), Math.floor(ctx.playerPos.z / CHUNK_SIZE)];

  function clear(): void {
    for (const m of meshes.values()) {
      group.remove(m);
      m.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    }
    meshes.clear();
  }

  return {
    name: 'terrain',
    onGameStart(g: Game): void {
      game = g;
    },
    onGameEnd(): void {
      game = null;
      clear();
    },
    update(): void {
      if (!game || !ctx.hasPlayer) return;
      const [pcx, pcz] = playerChunk();
      let best: [number, number] | null = null;
      let bestD = Infinity;
      for (let dz = -RADIUS; dz <= RADIUS; dz++) {
        for (let dx = -RADIUS; dx <= RADIUS; dx++) {
          const d = dx * dx + dz * dz;
          if (d < bestD && !meshes.has(chunkKey(pcx + dx, pcz + dz))) {
            bestD = d;
            best = [pcx + dx, pcz + dz];
          }
        }
      }
      if (best) {
        const m = build(best[0], best[1]);
        meshes.set(chunkKey(best[0], best[1]), m);
        group.add(m);
      }
    },
    isReady(): boolean {
      if (!game || !ctx.hasPlayer) return false;
      const [pcx, pcz] = playerChunk();
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (!meshes.has(chunkKey(pcx + dx, pcz + dz))) return false;
      return true;
    },
    progress(): number {
      return Math.min(1, meshes.size / 9);
    },
    stats() {
      return { loaded: game ? game.world.chunks.size : 0, meshed: meshes.size, pending: 0, triangles: ctx.renderer.info.render.triangles };
    },
    dispose(): void {
      clear();
      ctx.scene.remove(group);
    },
  };
}
