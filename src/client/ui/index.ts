import type { Game } from '../../core/game';
import type { Client } from '../app';
import type { UiApi } from './types';

/**
 * PLACEHOLDER UI: a debug read-out and a loading label; the "main menu" starts a game immediately.
 * The UI module owns and replaces this file and everything under src/client/ui/.
 */
export function createUi(client: Client): UiApi {
  const root = client.uiRoot;
  const debug = document.createElement('div');
  debug.style.cssText = 'position:absolute;left:8px;top:8px;font:12px monospace;color:#fff;text-shadow:0 1px 2px #000;white-space:pre;pointer-events:none';
  const loading = document.createElement('div');
  loading.style.cssText = 'position:absolute;inset:0;display:none;align-items:center;justify-content:center;font:20px sans-serif;color:#fff;background:#10131c';
  root.append(debug, loading);
  let game: Game | null = null;
  let acc = 0;

  return {
    showMainMenu(): void {
      const seed = Number(client.params.get('seed')) || Math.floor(Math.random() * 2 ** 31);
      client.startGame({ seed, character: { name: 'Kindler', classKey: client.params.get('class') ?? 'vanguard' } });
    },
    onGameStart(g: Game): void {
      game = g;
    },
    onGameEnd(): void {
      game = null;
    },
    update(dt: number): void {
      acc += dt;
      if (acc < 0.25) return;
      acc = 0;
      const p = game?.player;
      if (!game || !p) {
        debug.textContent = '';
        return;
      }
      const zone = game.world.generator.zoneAt(p.pos.x, p.pos.z);
      debug.textContent =
        `${client.fps.toFixed(0)} fps  seed ${game.seed}\n` +
        `pos ${p.pos.x.toFixed(1)} ${p.pos.y.toFixed(1)} ${p.pos.z.toFixed(1)}\n` +
        `${zone.name} (lv ${zone.level})  ${game.world.generator.biomeAt(p.pos.x, p.pos.z)}`;
    },
    isBlocking: () => false,
    setLoading(visible: boolean, progress = 0, text = 'Loading'): void {
      loading.style.display = visible ? 'flex' : 'none';
      loading.textContent = `${text} ${Math.round(progress * 100)}%`;
    },
    toast(text: string): void {
      console.info('[toast]', text);
    },
    dispose(): void {
      debug.remove();
      loading.remove();
    },
  };
}
