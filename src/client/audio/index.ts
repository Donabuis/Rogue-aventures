import type { Client } from '../app';
import type { AudioApi } from './types';

/** PLACEHOLDER audio: silent. The audio module owns and replaces this file. */
export function createAudio(_client: Client): AudioApi {
  return {
    unlock(): void {},
    onGameStart(): void {},
    onGameEnd(): void {},
    update(): void {},
    play(): void {},
    applySettings(): void {},
    dispose(): void {},
  };
}
