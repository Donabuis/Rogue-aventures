import type { Game } from '../../core/game';
import type { ToastKind } from '../../core/event-types';

/**
 * The DOM user interface: title screen, HUD and windows. It is built inside the #ui element that
 * overlays the canvas. The UI reads game state directly and reacts to game events; it changes the
 * game only through the module APIs (game.items, game.progression, ...) and `client` methods.
 */
export interface UiApi {
  /** Show the title screen. The UI calls `client.startGame(...)` when the player begins. */
  showMainMenu(): void;
  onGameStart(game: Game): void;
  onGameEnd(): void;
  /** Called every frame. */
  update(dt: number): void;
  /** True while a menu, dialog or text field should receive input instead of the game. */
  isBlocking(): boolean;
  /** Show or hide the loading screen with a 0..1 progress bar. */
  setLoading(visible: boolean, progress?: number, text?: string): void;
  toast(text: string, kind?: ToastKind): void;
  dispose(): void;
}
