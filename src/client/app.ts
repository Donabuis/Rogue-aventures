import { MAX_TICKS_PER_FRAME, TICK_DT } from '../core/constants';
import { Game, type SaveData } from '../core/game';
import type { NewCharacter } from '../sim/player/factory';
import { type Settings, loadSettings, saveSettings } from './settings';
import { RenderCore } from './render/core';
import { installLayers } from './render/layers';
import type { TerrainLayerApi } from './render/terrain/types';
import { createInput } from './input';
import type { InputApi } from './input/types';
import { createUi } from './ui';
import type { UiApi } from './ui/types';
import { createAudio } from './audio';
import type { AudioApi } from './audio/types';
import { createStorage } from './storage';
import type { StorageApi } from './storage/types';

export interface ClientOptions {
  canvas: HTMLCanvasElement;
  uiRoot: HTMLElement;
  params: URLSearchParams;
}

export interface StartOptions {
  seed: number;
  /** Create a new character... */
  character?: NewCharacter;
  /** ...or resume from a save. */
  save?: SaveData;
  /** Storage slot this session saves to. */
  slot?: string;
}

export type ClientState = 'menu' | 'loading' | 'playing';

/**
 * The browser application: owns the Game, the renderer, input, UI and audio, and runs the frame loop.
 * Simulation advances in fixed ticks; rendering interpolates between the last two ticks.
 */
export class Client {
  readonly canvas: HTMLCanvasElement;
  readonly uiRoot: HTMLElement;
  readonly params: URLSearchParams;
  readonly settings: Settings;
  readonly render: RenderCore;
  readonly terrain: TerrainLayerApi;
  readonly input: InputApi;
  readonly ui: UiApi;
  readonly audio: AudioApi;
  readonly storage: StorageApi;
  game: Game | null = null;
  state: ClientState = 'menu';
  /** Storage slot of the running game, if any. */
  slot: string | null = null;
  /** Smoothed frames per second. */
  fps = 60;
  /** Milliseconds spent simulating during the last frame. */
  simMs = 0;
  private acc = 0;
  private last = 0;
  private running = false;

  constructor(opts: ClientOptions) {
    this.canvas = opts.canvas;
    this.uiRoot = opts.uiRoot;
    this.params = opts.params;
    this.settings = loadSettings();
    this.render = new RenderCore(this, opts.canvas);
    this.terrain = installLayers(this.render).terrain;
    this.input = createInput(this);
    this.ui = createUi(this);
    this.audio = createAudio(this);
    this.storage = createStorage(this);
    void this.storage.init().catch((err) => console.error('[storage] init failed', err));
  }

  /** Begin the frame loop and show the title screen (or jump straight in with ?autostart). */
  start(): void {
    if (this.running) return;
    this.running = true;
    if (this.params.has('autostart')) {
      this.startGame({
        seed: Number(this.params.get('seed')) || 1337,
        character: { name: this.params.get('name') ?? 'Kindler', classKey: this.params.get('class') ?? 'vanguard' },
      });
    } else {
      this.ui.showMainMenu();
    }
    this.last = performance.now();
    const loop = (now: number): void => {
      if (!this.running) return;
      this.frame(now);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /** Create a game (new character or loaded save) and enter the loading state until terrain is ready. */
  startGame(opts: StartOptions): Game {
    this.stopGame();
    const game = new Game({ seed: opts.save ? opts.save.seed : opts.seed });
    this.game = game;
    this.slot = opts.slot ?? null;
    try {
      if (opts.save) game.load(opts.save);
      else game.spawnPlayer(opts.character ?? { name: 'Kindler', classKey: 'vanguard' });
    } catch (err) {
      game.dispose();
      this.game = null;
      this.slot = null;
      this.state = 'menu';
      throw err;
    }
    this.acc = 0;
    this.state = 'loading';
    this.render.onGameStart(game);
    this.ui.onGameStart(game);
    this.audio.onGameStart(game);
    this.storage.onGameStart(game, this.slot);
    this.ui.setLoading(true, 0, 'Shaping the world');
    return game;
  }

  /** Leave the current game and return to the menu state. Storage takes its final snapshot first. */
  stopGame(): void {
    if (!this.game) return;
    this.storage.onGameEnd();
    this.ui.onGameEnd();
    this.audio.onGameEnd();
    this.render.onGameEnd();
    this.game.dispose();
    this.game = null;
    this.slot = null;
    this.state = 'menu';
  }

  saveSettings(): void {
    saveSettings(this.settings);
    this.audio.applySettings();
  }

  private frame(now: number): void {
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (dt > 0) this.fps += (1 / dt - this.fps) * 0.05;
    const game = this.game;

    this.input.update(dt);
    if (game && this.state === 'loading') {
      this.ui.setLoading(true, this.terrain.progress(), 'Shaping the world');
      if (this.terrain.isReady()) {
        this.state = 'playing';
        this.ui.setLoading(false);
      }
    }
    if (game && this.state === 'playing') {
      const t0 = performance.now();
      this.acc += dt;
      let ticks = 0;
      while (this.acc >= TICK_DT && ticks < MAX_TICKS_PER_FRAME) {
        game.tick();
        this.acc -= TICK_DT;
        ticks++;
      }
      if (this.acc > TICK_DT) this.acc = 0;
      this.simMs = performance.now() - t0;
    }
    this.render.render(dt, this.state === 'playing' ? this.acc / TICK_DT : 1);
    this.ui.update(dt);
    this.audio.update(dt);
    this.storage.update(dt);
  }

  dispose(): void {
    this.running = false;
    this.stopGame();
    this.input.dispose();
    this.ui.dispose();
    this.audio.dispose();
    this.storage.dispose();
    this.render.dispose();
  }
}
