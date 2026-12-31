/**
 * User interface shell: title flow, HUD, window manager, settings and notifications, plus the game windows
 * (./panels: inventory, skills, crafting, map, journal).
 * Later modules add their windows with `client.ui.registerPanel(...)` (see PanelDef in ./types) and can
 * reuse `iconSvg` (./icons), `attachTooltip` (./tooltip), the DOM helpers (./dom) and the CSS custom
 * properties and component classes defined in ./ui.css.
 * Hooks into the game windows: `registerJournalTab` adds a journal tab, `setMapAction` puts an action on
 * points of interest of the world map, `addMapMarkers` marks spots on both maps, and `openPanel('crafting', { station })` opens crafting for a station.
 */
import './ui.css';
import './panels/panels.css';
import type { ToastKind } from '../../core/event-types';
import type { Game } from '../../core/game';
import { biomes } from '../../content';
import type { Poi } from '../../sim/world/types';
import type { Client } from '../app';
import type { UiContext } from './context';
import { createDeathScreen } from './death';
import { h, isTyping } from './dom';
import { keyLabel, levelTone, titleCase } from './format';
import { createHud } from './hud';
import { createLoadingScreen } from './loading';
import { createNotices } from './notices';
import { craftingPanel } from './panels/crafting';
import { helpPanel } from './panels/help';
import { inventoryPanel } from './panels/inventory';
import { createJournalTabs, journalPanel, registerBuiltInJournalTabs } from './panels/journal';
import { type MapActionState, mapPanel } from './panels/map';
import { pausePanel } from './panels/pause';
import { CRAFTING_STATIONS } from './panels/recipes';
import { settingsPanel } from './panels/settings';
import { skillsPanel } from './panels/skills';
import { installUiExtensions } from './ext';
import { COMPACT_WIDTH, computeUiScale, loadPrefs, savePrefs } from './prefs';
import { createTitleFlow } from './title';
import { hideTooltip, initTooltip } from './tooltip';
import type { BannerKind, JournalTabDef, MapActionLabel, MapMarkerProvider, PanelDef, SaveSource, UiApi } from './types';
import { createWindows } from './windows';

export { ICON_IDS, iconSvg } from './icons';
export { attachTooltip } from './tooltip';

/** Escape presses this soon after the browser released the pointer are the same key press. */
const AUTO_PAUSE_GUARD_MS = 300;

export function createUi(client: Client): UiApi {
  const host = client.uiRoot;
  host.classList.add('ra-host');
  const root = h('div', 'ra-ui');
  // The page gives every child of #ui pointer events; the shell only wants them on its interactive parts.
  root.style.pointerEvents = 'none';
  host.append(root);

  const prefs = loadPrefs();
  function applyScale(): void {
    const scale = computeUiScale(innerWidth, innerHeight, prefs.uiScale);
    host.style.setProperty('--u', `${Math.round(scale * 1000) / 1000}px`);
    root.classList.toggle('ra-compact', innerWidth / scale < COMPACT_WIDTH);
  }
  applyScale();

  const ui: UiContext = {
    client,
    root,
    prefs,
    applyPrefs(): void {
      savePrefs(prefs);
      applyScale();
    },
    get api(): UiApi {
      return api;
    },
    sfx(name): void {
      // The audio module is constructed after the UI; sounds only play once it exists.
      (client.audio as Client['audio'] | undefined)?.play(name);
    },
    panelKeyLabel(id: string): string {
      const def = windows.defs().find((d) => d.id === id);
      const code = def ? windows.hotkeyCodes(def)[0] : undefined;
      return code ? keyLabel(code) : '';
    },
    mapMarkers: () => markerProviders.flatMap((provider) => provider()),
    gameplayOpens: () => windows.gameplayOpens(),
  };
  const markerProviders: MapMarkerProvider[] = [];
  const mapAction: MapActionState = { label: null, run: null, version: 0 };
  const journalTabs = createJournalTabs();
  registerBuiltInJournalTabs(journalTabs);

  const hud = createHud(ui);
  const notices = createNotices(ui);
  const title = createTitleFlow(ui);
  const windows = createWindows(ui);
  const loading = createLoadingScreen(ui);
  const disposeTooltip = initTooltip(root);

  let unsubs: Array<() => void> = [];
  let wasBlocking = false;
  let relock = false;
  let pausedByUi = false;
  let hadPointerLock = false;
  let autoPauseAt = -Infinity;
  const warnedPanels = new Set<string>();

  const quitToTitle = (): void => {
    client.stopGame();
    api.showMainMenu();
  };
  const death = createDeathScreen(ui, quitToTitle);

  const playing = (): boolean => client.game !== null && client.state === 'playing';
  const modalUp = (): boolean => title.visible || death.visible || windows.isBlocking();

  /** Keep the simulation pause flag and the pointer lock in step with what is on screen. */
  function sync(): void {
    const game = client.game;
    const pause = windows.isPausing();
    if (game && pause !== pausedByUi) game.paused = pause;
    pausedByUi = pause;

    const blocking = modalUp();
    if (blocking && !wasBlocking) {
      relock = client.input.pointerLocked;
      client.input.exitPointerLock();
      hideTooltip();
    } else if (!blocking && wasBlocking) {
      if (relock && playing()) client.input.requestPointerLock();
      relock = false;
    }
    wasBlocking = blocking;
  }

  const offKey = client.input.onKey((code, ev) => {
    if (loading.visible) return;
    if (code === 'Escape') {
      if (isTyping(ev.target)) {
        (ev.target as HTMLElement).blur();
        return;
      }
      if (performance.now() - autoPauseAt < AUTO_PAUSE_GUARD_MS) return;
      if (!windows.escape(playing() && !death.visible && !title.visible)) title.back();
      sync();
      return;
    }
    if (isTyping(ev.target) || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (playing() && !death.visible && windows.hotkey(code)) sync();
  });

  // Browsers release the pointer on Escape without always delivering the key press: treat losing the lock as "pause".
  const onLockChange = (): void => {
    if (document.pointerLockElement) {
      hadPointerLock = true;
      hideTooltip();
      return;
    }
    if (!hadPointerLock) return;
    hadPointerLock = false;
    if (!playing() || modalUp()) return;
    if (windows.open('pause')) autoPauseAt = performance.now();
    sync();
  };
  document.addEventListener('pointerlockchange', onLockChange);
  globalThis.addEventListener('resize', applyScale);

  function bindGame(game: Game): void {
    const ev = game.events;
    unsubs = [
      ev.on('ui:toast', (e) => notices.toast(e.text, e.kind, e.icon)),
      ev.on('ui:banner', (e) => notices.banner(e.title, e.subtitle, e.kind)),
      ev.on('ui:open', (e) => {
        if (api.openPanel(e.panel, e.data) || windows.has(e.panel) || warnedPanels.has(e.panel)) return;
        warnedPanels.add(e.panel);
        console.warn(`[ui] 'ui:open' asked for panel "${e.panel}", which is not registered`);
      }),
      // Crafting stations open the crafting window for that station.
      ev.on('interact', (e) => {
        if (e.player === game.player && e.focus.type === 'block' && CRAFTING_STATIONS.includes(e.focus.kind)) api.openPanel('crafting', { station: e.focus.kind });
      }),
      ev.on('player:zoneEntered', (e) => {
        if (e.player !== game.player) return;
        const level = h('span', 'ra-tone', String(e.zone.level));
        level.style.setProperty('--tone', `var(--ra-tone-${levelTone(e.zone.level, e.player.player?.level ?? 1)})`);
        const biome = biomes.find(e.zone.biome)?.name ?? titleCase(e.zone.biome);
        notices.banner(e.zone.name, [biome, e.zone.safe ? '  ·  Safe haven  ·  Level ' : '  ·  Recommended level ', level], 'zone');
      }),
      ev.on('player:levelUp', (e) => {
        if (e.player === game.player) notices.banner(`Level ${e.level}`, 'Your strength grows, here and in every land.', 'level');
      }),
      ev.on('player:died', (e) => {
        if (e.player !== game.player) return;
        windows.closeAll();
        death.show(game, e.player, e.killer);
        sync();
      }),
      ev.on('player:respawned', (e) => {
        if (e.player !== game.player) return;
        death.hide();
        sync();
      }),
    ];
  }

  const api: UiApi = {
    showMainMenu(): void {
      windows.closeAll();
      death.hide();
      loading.set(false, 0, '');
      title.show();
      sync();
    },
    onGameStart(game: Game): void {
      title.hide();
      windows.closeAll();
      death.hide();
      notices.clear();
      pausedByUi = false;
      windows.resetGameplayOpens();
      hud.start(game);
      bindGame(game);
      sync();
    },
    onGameEnd(): void {
      for (const off of unsubs) off();
      unsubs = [];
      hud.stop();
      hud.setVisible(false);
      windows.closeAll();
      death.hide();
      notices.clear();
      loading.set(false, 0, '');
      sync();
    },
    update(dt: number): void {
      const inGame = playing();
      hud.setVisible(inGame);
      if (inGame) hud.update(dt);
      title.update(dt);
      loading.update(dt);
      notices.update(dt);
      windows.update(dt);
      sync();
    },
    isBlocking: () => modalUp() || isTyping(document.activeElement),
    setLoading(visible: boolean, progress = 0, text = 'Loading'): void {
      loading.set(visible, progress, text);
    },
    toast(text: string, kind?: ToastKind): void {
      notices.toast(text, kind);
    },
    banner(bannerTitle: string, subtitle?: string, kind?: BannerKind): void {
      notices.banner(bannerTitle, subtitle, kind);
    },
    registerPanel(def: PanelDef): void {
      windows.register(def);
    },
    openPanel(id: string, data?: Record<string, unknown>): boolean {
      if (death.visible || loading.visible) return false;
      const opened = windows.open(id, data);
      sync();
      return opened;
    },
    closePanel(id?: string): void {
      windows.close(id);
      sync();
    },
    togglePanel(id: string): void {
      if (windows.isOpen(id)) api.closePanel(id);
      else api.openPanel(id);
    },
    isOpen: (id: string) => windows.isOpen(id),
    setSaveSource(source: SaveSource | null): void {
      title.setSaveSource(source);
    },
    setMapAction(label: MapActionLabel | null, run?: (poi: Poi) => void): void {
      mapAction.label = label;
      mapAction.run = label ? run ?? null : null;
      mapAction.version++;
    },
    addMapMarkers(provider: MapMarkerProvider): () => void {
      markerProviders.push(provider);
      return () => {
        const at = markerProviders.indexOf(provider);
        if (at >= 0) markerProviders.splice(at, 1);
      };
    },
    registerJournalTab(tab: JournalTabDef): void {
      journalTabs.add(tab);
      if (windows.isOpen('journal')) windows.open('journal', {});
    },
    dispose(): void {
      offKey();
      document.removeEventListener('pointerlockchange', onLockChange);
      globalThis.removeEventListener('resize', applyScale);
      for (const off of unsubs) off();
      unsubs = [];
      hud.stop();
      windows.dispose();
      title.dispose();
      disposeTooltip();
      root.remove();
      host.classList.remove('ra-host');
      host.style.removeProperty('--u');
    },
  };

  windows.register(pausePanel(ui, quitToTitle));
  windows.register(settingsPanel(ui, windows));
  windows.register(helpPanel(ui, windows));
  windows.register(inventoryPanel(ui));
  windows.register(skillsPanel(ui));
  windows.register(craftingPanel(ui));
  windows.register(mapPanel(ui, mapAction));
  windows.register(journalPanel(ui, journalTabs));
  installUiExtensions(client, api);
  return api;
}
