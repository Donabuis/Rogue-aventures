import type { Game } from '../../core/game';
import type { ToastKind } from '../../core/event-types';
import type { Poi } from '../../sim/world/types';
import type { Client } from '../app';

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

  // --- window manager (see PanelDef) ---
  /** Register a window. Registering an id again replaces the earlier definition. */
  registerPanel(def: PanelDef): void;
  /** Open a registered panel (or bring it to the front and re-render it with new data). False for unknown ids. */
  openPanel(id: string, data?: Record<string, unknown>): boolean;
  /** Close a panel, or the topmost one when no id is given. */
  closePanel(id?: string): void;
  togglePanel(id: string): void;
  isOpen(id: string): boolean;
  /** Show a large centre-screen announcement (same as emitting 'ui:banner'). */
  banner(title: string, subtitle?: string, kind?: BannerKind): void;
  /** Tell the title screen where saved journeys come from. Enables Continue when the list is not empty. */
  setSaveSource(source: SaveSource | null): void;

  // --- game windows (inventory, skills, crafting, map, journal) ---
  /**
   * World map: offer an action on points of interest (fast travel between waystones, for example). `label(poi)`
   * returns the button text for a place, or null when it has no action; `run(poi)` is called when the player
   * presses that button. Pass null to remove the action.
   */
  setMapAction(label: MapActionLabel | null, run?: (poi: Poi) => void): void;
  /**
   * Mark spots on the world map and the minimap (the goal of the followed quest, the player's home). The provider is
   * asked a few times a second. Returns a function that removes it.
   */
  addMapMarkers(provider: MapMarkerProvider): () => void;
  /** Journal: add a tab, or replace the one with the same id. This is how the quests module adds "Quests". */
  registerJournalTab(tab: JournalTabDef): void;
}

export type MapActionLabel = (poi: Poi) => string | null;

/** A spot marked on the maps. On the minimap, one that lies outside is shown at the edge in its direction. */
export interface MapMarker {
  /** World position. */
  x: number;
  z: number;
  /** Icon id (see iconSvg in ./icons) and CSS colour. */
  icon: string;
  color: string;
  label: string;
}

export type MapMarkerProvider = () => MapMarker[];

/** A tab of the journal window. Built-in tabs use order 10 (Bestiary), 20 (Boons), 30 (Statistics) and 40 (Discoveries). */
export interface JournalTabDef {
  id: string;
  title: string;
  /** Sort position among the tabs; lower comes first. Default 100. */
  order?: number;
  /** Fill the (empty) tab body. Called when the tab is shown and whenever the journal re-renders. */
  render(container: HTMLElement, ctx: PanelContext): void;
}

export type BannerKind = 'zone' | 'level' | 'boss' | 'quest' | 'discover' | 'cleared' | 'death';

/** Handed to a panel's callbacks while it is open. */
export interface PanelContext {
  readonly client: Client;
  /** The running game, or null on the title screen. */
  readonly game: Game | null;
  /** Data passed to openPanel() or carried by the 'ui:open' event. */
  readonly data: Record<string, unknown> | undefined;
  /** Close this panel. */
  close(): void;
  /** Clear the body and call render() again, e.g. after the state it shows changed. */
  rerender(): void;
  /** Change the window title while open (dialogue speaker, shop name). */
  setTitle(title: string): void;
}

/**
 * A window managed by the UI shell. The shell draws the frame, title bar and close button, handles the
 * hotkey, Escape, stacking, input blocking and pointer lock; the panel only fills its body.
 */
export interface PanelDef {
  id: string;
  title: string;
  /** Icon id for the title bar (see iconSvg in ./icons). */
  icon: string;
  /**
   * Default KeyboardEvent.code that toggles the panel during play. Rebindable as `panel:<id>` in settings.keybinds.
   * When two panels share a key, the one registered last takes it.
   */
  hotkey?: string;
  /** Further default key codes that toggle the panel (the inventory also answers to Tab). */
  hotkeys?: string[];
  /** Modal: gameplay input is suppressed and the pointer is released while it is open. */
  blocking: boolean;
  /** Fill the (empty) body element. Called on open and on ctx.rerender(). */
  render(container: HTMLElement, ctx: PanelContext): void;
  onOpen?(ctx: PanelContext): void;
  onClose?(): void;
  /** Called every frame while the panel is open. Keep it cheap and touch the DOM only on change. */
  update?(dt: number, ctx: PanelContext): void;
  /** Freeze the simulation while open (menus). Default false. */
  pauses?: boolean;
  /** May be opened on the title screen, without a running game. Default false. */
  menu?: boolean;
  /** Body width: narrow 380, normal 560, wide 860 design pixels. Default 'normal'. */
  width?: 'narrow' | 'normal' | 'wide';
}

/** One saved journey, as listed on the title screen. */
export interface SaveSummary {
  slot: string;
  name: string;
  classKey: string;
  level: number;
  /** Name of the zone the character was last in. */
  zone?: string;
  /** Seconds played. */
  playtime?: number;
  /** Milliseconds since the epoch of the last save. */
  savedAt?: number;
  hardcore?: boolean;
}

/** Supplied by the persistence module through UiApi.setSaveSource. */
export interface SaveSource {
  list(): SaveSummary[];
  /** Load the slot and start playing (normally ends in client.startGame({ save, slot })). */
  load(slot: string): void;
  remove?(slot: string): void;
}
