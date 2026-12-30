import type { ChunkMesh } from './mesher';

/**
 * Messages between the terrain layer and a chunk worker. A worker runs one job at a time, so a
 * response always belongs to the request that was sent last.
 */
export type WorkerRequest =
  | { type: 'init'; seed: number }
  | { type: 'generate'; cx: number; cz: number }
  | { type: 'mesh'; cx: number; cz: number; blocks: Array<Uint8Array | null> };

export type WorkerResponse =
  | { type: 'ready' }
  | { type: 'generated'; blocks: Uint8Array }
  | { type: 'meshed'; mesh: ChunkMesh; ms: number }
  | { type: 'failed'; message: string };
