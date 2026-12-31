import { loadContent } from '../../../content/load';
import { createWorldGenerator } from '../../../sim/world/generator';
import { LevelBuilder } from './builder';
import { CellSource } from './cells';
import type { FarRequest, FarResponse } from './protocol';

/** Far-terrain worker: builds levels of the distant landscape from its own world generator. */
interface WorkerScope {
  onmessage: ((event: MessageEvent<FarRequest>) => void) | null;
  postMessage(message: FarResponse, transfer?: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;
let builder: LevelBuilder | null = null;

scope.onmessage = (event) => {
  const msg = event.data;
  try {
    if (msg.type === 'init') {
      loadContent();
      builder = new LevelBuilder(new CellSource(createWorldGenerator(msg.seed)));
      return;
    }
    if (!builder) throw new Error('far worker used before init');
    builder.start(msg.request);
    const level = builder.step(Infinity);
    if (!level) throw new Error('far level build did not finish');
    scope.postMessage({ type: 'built', level }, [level.cells.buffer as ArrayBuffer, level.tints.buffer as ArrayBuffer, level.shades.buffer as ArrayBuffer]);
  } catch (err) {
    scope.postMessage({ type: 'failed', message: err instanceof Error ? (err.stack ?? err.message) : String(err) });
  }
};
