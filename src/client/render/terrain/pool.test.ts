import { describe, expect, it } from 'vitest';
import { CHUNK_VOLUME } from '../../../core/constants';
import { loadContent } from '../../../content/load';
import { createWorldGenerator } from '../../../sim/world/generator';
import type { ChunkMesh } from './mesher';
import { type ChunkJob, ChunkWorkPool } from './pool';

describe('chunk work pool', () => {
  it('runs jobs on the calling thread when there are no workers', () => {
    loadContent();
    const generator = createWorldGenerator(42);
    const chunks = new Map<string, Uint8Array>();
    const queue: ChunkJob[] = [];
    for (let cz = -1; cz <= 1; cz++) for (let cx = -1; cx <= 1; cx++) queue.push({ kind: 'generate', cx, cz });
    let mesh: ChunkMesh | null = null;
    const aborted: string[] = [];
    const pool = new ChunkWorkPool(42, generator, {
      nextJob: () => queue.shift() ?? null,
      onGenerated: (job, blocks) => void chunks.set(`${job.cx},${job.cz}`, blocks),
      onMeshed: (_job, result) => void (mesh = result),
      onAborted: (_job, message) => void aborted.push(message),
    });
    expect(pool.mode).toBe('main');
    expect(pool.busy).toBe(0);

    pool.pump(0);
    expect(chunks.size).toBe(1); // a zero budget still makes progress, one job at a time
    pool.pump(10_000);
    expect(chunks.size).toBe(9);
    expect([...chunks.values()].every((b) => b.length === CHUNK_VOLUME)).toBe(true);

    const blocks: Uint8Array[] = [];
    for (let cz = -1; cz <= 1; cz++) for (let cx = -1; cx <= 1; cx++) blocks.push(chunks.get(`${cx},${cz}`) as Uint8Array);
    queue.push({ kind: 'mesh', cx: 0, cz: 0, tag: 7, blocks });
    queue.push({ kind: 'mesh', cx: 5, cz: 5, tag: 8, blocks: [] });
    pool.pump(10_000);
    expect((mesh as ChunkMesh | null)?.opaque?.indexCount).toBeGreaterThan(0);
    expect(aborted).toHaveLength(1); // the job without a centre chunk fails without stopping the pool

    pool.dispose();
    queue.push({ kind: 'generate', cx: 9, cz: 9 });
    pool.pump(10_000);
    expect(chunks.size).toBe(9);
  });
});
