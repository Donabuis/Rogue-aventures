import type { WorldGenerator } from '../../../sim/world/types';
import { type BuildRequest, type BuiltLevel, LevelBuilder } from './builder';
import { CellSource } from './cells';
import type { FarRequest, FarResponse } from './protocol';

/**
 * Builds levels one at a time in a worker, or in small slices on the calling thread when workers
 * are unavailable or the worker is lost.
 */
export class FarBuildService {
  private worker: Worker | null = null;
  private running: BuildRequest | null = null;
  private local: LevelBuilder | null = null;

  constructor(
    seed: number,
    private readonly generator: WorldGenerator,
    private readonly onBuilt: (level: BuiltLevel) => void,
    mainThread = false,
  ) {
    if (mainThread || typeof Worker === 'undefined') return;
    try {
      const worker = new Worker(new URL('./far.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<FarResponse>) => this.receive(event.data);
      worker.onerror = (event) => {
        event.preventDefault();
        this.lose(event.message || 'worker failed to load');
      };
      const init: FarRequest = { type: 'init', seed };
      worker.postMessage(init);
      this.worker = worker;
    } catch (err) {
      console.warn('[far] could not start the distant terrain worker', err);
    }
  }

  get mode(): 'worker' | 'main' {
    return this.worker ? 'worker' : 'main';
  }

  get busy(): boolean {
    return this.running !== null;
  }

  /** Start a build. Only valid while not busy. */
  build(request: BuildRequest): void {
    this.running = request;
    if (this.worker) {
      const msg: FarRequest = { type: 'build', request };
      this.worker.postMessage(msg);
    } else {
      this.startLocal(request);
    }
  }

  /** Advance a main-thread build by up to `budgetMs`. Does nothing while a worker does the work. */
  pump(budgetMs: number): void {
    if (!this.local?.busy) return;
    const level = this.local.step(performance.now() + budgetMs);
    if (!level) return;
    this.running = null;
    this.onBuilt(level);
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.local = null;
    this.running = null;
  }

  private startLocal(request: BuildRequest): void {
    this.local ??= new LevelBuilder(new CellSource(this.generator));
    this.local.start(request);
  }

  private receive(msg: FarResponse): void {
    if (!this.worker) return;
    if (msg.type === 'failed') {
      this.lose(msg.message);
      return;
    }
    this.running = null;
    this.onBuilt(msg.level);
  }

  private lose(message: string): void {
    if (!this.worker) return;
    this.worker.terminate();
    this.worker = null;
    console.warn(`[far] distant terrain worker lost (${message}); building on the main thread`);
    if (this.running) this.startLocal(this.running);
  }
}
