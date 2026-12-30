import type { Client } from '../app';
import type { StorageApi } from './types';

/** PLACEHOLDER storage: nothing is saved. The persistence module owns and replaces this file. */
export function createStorage(_client: Client): StorageApi {
  return {
    init: async () => {},
    onGameStart(): void {},
    onGameEnd(): void {},
    update(): void {},
    saveNow: async () => false,
    list: async () => [],
    load: async () => null,
    remove: async () => {},
    dispose(): void {},
  };
}
