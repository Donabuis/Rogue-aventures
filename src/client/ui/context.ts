import type { SfxName } from '../../core/event-types';
import type { Client } from '../app';
import type { UiPrefs } from './prefs';
import type { MapMarker, UiApi } from './types';

/** Shared handles passed to every part of the interface. */
export interface UiContext {
  readonly client: Client;
  /** Root element of the interface, inside #ui. */
  readonly root: HTMLElement;
  readonly prefs: UiPrefs;
  /** Persist `prefs` and re-apply the interface scale. */
  applyPrefs(): void;
  readonly api: UiApi;
  /** Play an interface sound. */
  sfx(name: SfxName): void;
  /** Label of the first key that toggles a panel ("K"), or '' when it has none. */
  panelKeyLabel(id: string): string;
  /** Everything marked on the maps right now (see UiApi.addMapMarkers). */
  mapMarkers(): MapMarker[];
  /** How many gameplay windows the player has opened in this session of play. */
  gameplayOpens(): number;
}
