import type { WorldGenerator } from '../../../sim/world/types';
import { type ChunkMesh, meshChunk, rebuildMeshTables } from './mesher';
import type { WorkerRequest, WorkerResponse } from './protocol';

export type ChunkJob =
  | { kind: 'generate'; cx: number; cz: number }
  | { kind: 'mesh'; cx: number; cz: number; tag: number; blocks: Array<Uint8Array | null> };

/** The pool pulls work from its client whenever a worker is free, so the client decides priorities late. */
export interface PoolClient {
  /** The most urgent job that can start now, or null. With workers, a mesh job's block arrays are transferred away. */
  nextJob(): ChunkJob | null;
  onGenerated(job: ChunkJob, blocks: Uint8Array): void;
  onMeshed(job: ChunkJob, mesh: ChunkMesh, ms: number): void;
  /** The job produced no result. `retry` is true when the job itself was not at fault (its worker was lost). */
  onAborted(job: ChunkJob, message: string, retry: boolean): void;
}

export interface PoolOptions {
  /** Number of workers; defaults to the core count minus one, within 2..4. */
  workers?: number;
  /** Skip workers and run every job on the calling thread. */
  mainThread?: boolean;
}

interface Slot {
  worker: Worker;
  job: ChunkJob | null;
}

function defaultWorkerCount(): number {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  return Math.max(2, Math.min(4, cores - 1));
}

/**
 * Runs chunk generation and meshing jobs on a pool of module workers. If workers cannot be
 * created (or all of them fail), jobs run on the calling thread instead, a few per `pump`.
 */
export class ChunkWorkPool {
  private slots: Slot[] = [];
  private disposed = false;

  constructor(
    private readonly seed: number,
    private readonly generator: WorldGenerator,
    private readonly client: PoolClient,
    options: PoolOptions = {},
  ) {
    // The block table may have grown since the mesher derived its lookup tables (workers do the same on start).
    rebuildMeshTables();
    if (options.mainThread || typeof Worker === 'undefined') return;
    const count = options.workers ?? defaultWorkerCount();
    for (let i = 0; i < count; i++) {
      try {
        this.slots.push(this.spawn());
      } catch (err) {
        console.warn('[terrain] could not start a chunk worker', err);
        break;
      }
    }
  }

  /** 'workers' while at least one worker is alive, otherwise 'main'. */
  get mode(): 'workers' | 'main' {
    return this.slots.length > 0 ? 'workers' : 'main';
  }

  /** Jobs currently running in workers. */
  get busy(): number {
    let n = 0;
    for (const slot of this.slots) if (slot.job) n++;
    return n;
  }

  /** Hand work to idle workers. Without workers, run jobs here for up to `budgetMs` (always at least one). */
  pump(budgetMs: number): void {
    if (this.disposed) return;
    if (this.slots.length > 0) {
      for (const slot of this.slots) this.feed(slot);
      return;
    }
    const start = performance.now();
    do {
      const job = this.client.nextJob();
      if (!job) return;
      this.runHere(job);
    } while (performance.now() - start < budgetMs);
  }

  dispose(): void {
    this.disposed = true;
    for (const slot of this.slots) slot.worker.terminate();
    this.slots = [];
  }

  private spawn(): Slot {
    const worker = new Worker(new URL('./chunk.worker.ts', import.meta.url), { type: 'module' });
    const slot: Slot = { worker, job: null };
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => this.receive(slot, event.data);
    worker.onerror = (event) => {
      event.preventDefault();
      this.lose(slot, event.message || 'worker failed to load');
    };
    const init: WorkerRequest = { type: 'init', seed: this.seed };
    worker.postMessage(init);
    return slot;
  }

  private feed(slot: Slot): void {
    if (slot.job) return;
    const job = this.client.nextJob();
    if (!job) return;
    slot.job = job;
    if (job.kind === 'generate') {
      const msg: WorkerRequest = { type: 'generate', cx: job.cx, cz: job.cz };
      slot.worker.postMessage(msg);
    } else {
      const msg: WorkerRequest = { type: 'mesh', cx: job.cx, cz: job.cz, blocks: job.blocks };
      const transfer: ArrayBuffer[] = [];
      for (const b of job.blocks) if (b && b.byteLength > 0) transfer.push(b.buffer as ArrayBuffer);
      slot.worker.postMessage(msg, transfer);
    }
  }

  private receive(slot: Slot, msg: WorkerResponse): void {
    if (this.disposed || !this.slots.includes(slot) || msg.type === 'ready') return;
    const job = slot.job;
    if (!job) {
      // Nothing was running, so initialisation failed: this worker is unusable.
      if (msg.type === 'failed') this.lose(slot, msg.message);
      return;
    }
    slot.job = null;
    if (msg.type === 'generated') this.client.onGenerated(job, msg.blocks);
    else if (msg.type === 'meshed') this.client.onMeshed(job, msg.mesh, msg.ms);
    else this.client.onAborted(job, msg.message, false);
    this.feed(slot);
  }

  private lose(slot: Slot, message: string): void {
    const index = this.slots.indexOf(slot);
    if (this.disposed || index < 0) return;
    this.slots.splice(index, 1);
    slot.worker.terminate();
    console.warn(`[terrain] chunk worker lost (${message}); ${this.slots.length ? `${this.slots.length} left` : 'falling back to the main thread'}`);
    if (slot.job) this.client.onAborted(slot.job, message, true);
  }

  private runHere(job: ChunkJob): void {
    try {
      if (job.kind === 'generate') {
        this.client.onGenerated(job, this.generator.generateChunk(job.cx, job.cz));
      } else {
        const t0 = performance.now();
        const mesh = meshChunk(job.cx, job.cz, job.blocks);
        this.client.onMeshed(job, mesh, performance.now() - t0);
      }
    } catch (err) {
      this.client.onAborted(job, err instanceof Error ? (err.stack ?? err.message) : String(err), false);
    }
  }
}
