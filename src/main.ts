import './style.css';
import { Client } from './client/app';

/**
 * Browser entry point.
 * URL parameters (for testing and sharing): ?autostart=1 skips the title screen, &seed=<n> picks the
 * world, &class=<key> and &name=<text> pick the character.
 */
interface DebugApi {
  /** True once a game is running and the terrain around the player is loaded. */
  ready(): boolean;
  /** Advance the simulation by n ticks immediately, independent of frame rate. */
  step(n: number): void;
  teleport(x: number, y: number, z: number): void;
  setTime(dayTime: number): void;
  /** Grant every traversal unlock (glider, double jump, ...) to the local player. */
  unlockAll(): void;
  errors: string[];
}

declare global {
  interface Window {
    __client: Client;
    __dbg: DebugApi;
  }
}

const errors: string[] = [];
window.addEventListener('error', (e) => errors.push(String(e.error?.stack ?? e.message)));
window.addEventListener('unhandledrejection', (e) => errors.push(`unhandled rejection: ${String(e.reason?.stack ?? e.reason)}`));

const canvas = document.getElementById('game') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui') as HTMLElement;
const client = new Client({ canvas, uiRoot, params: new URLSearchParams(location.search) });

window.__client = client;
window.__dbg = {
  errors,
  ready: () => client.state === 'playing' && !!client.game?.player,
  step(n: number): void {
    client.game?.run(n);
  },
  teleport(x: number, y: number, z: number): void {
    const g = client.game;
    if (g?.player) g.physics.teleport(g.player, { x, y, z });
  },
  setTime(dayTime: number): void {
    if (client.game) client.game.time.dayTime = dayTime;
  },
  unlockAll(): void {
    const p = client.game?.player?.player;
    if (p) for (const k of ['glider', 'climbing', 'doubleJump', 'boat', 'mount', 'lantern']) p.unlocks[k] = Math.max(p.unlocks[k] ?? 0, 1);
  },
};

client.start();
