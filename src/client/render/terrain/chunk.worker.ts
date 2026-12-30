import { loadContent } from '../../../content/load';
import { createWorldGenerator } from '../../../sim/world/generator';
import type { WorldGenerator } from '../../../sim/world/types';
import { meshChunk, meshTransferables, rebuildMeshTables } from './mesher';
import type { WorkerRequest, WorkerResponse } from './protocol';

/** Chunk worker: generates chunk block data and builds chunk meshes off the main thread. */
interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;
let generator: WorldGenerator | null = null;

scope.onmessage = (event) => {
  const msg = event.data;
  try {
    if (msg.type === 'init') {
      loadContent();
      // Content packs may have registered blocks after the mesher derived its tables.
      rebuildMeshTables();
      generator = createWorldGenerator(msg.seed);
      scope.postMessage({ type: 'ready' });
    } else if (msg.type === 'generate') {
      if (!generator) throw new Error('chunk worker used before init');
      let blocks = generator.generateChunk(msg.cx, msg.cz);
      // Only a buffer the array owns outright can be handed over.
      if (blocks.byteOffset !== 0 || blocks.byteLength !== blocks.buffer.byteLength) blocks = blocks.slice();
      scope.postMessage({ type: 'generated', blocks }, [blocks.buffer as ArrayBuffer]);
    } else {
      const t0 = performance.now();
      const mesh = meshChunk(msg.cx, msg.cz, msg.blocks);
      scope.postMessage({ type: 'meshed', mesh, ms: performance.now() - t0 }, meshTransferables(mesh));
    }
  } catch (err) {
    scope.postMessage({ type: 'failed', message: err instanceof Error ? (err.stack ?? err.message) : String(err) });
  }
};
