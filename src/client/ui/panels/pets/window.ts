/** The companions window and the journal's "Companions" tab. */
import type { Entity } from '../../../../core/entity';
import type { Game } from '../../../../core/game';
import { biomes, creatures, items } from '../../../../content';
import type { CreatureDef } from '../../../../sim/creatures/types';
import { MAX_PETS, PET_NAME_MAX, RIDE } from '../../../../sim/pets/tuning';
import type { PetRecord } from '../../../../sim/pets/types';
import type { Client } from '../../../app';
import type { UiContext } from '../../context';
import { h, icon, textBinding } from '../../dom';
import { cssColor, formatDuration, titleCase } from '../../format';
import type { JournalTabDef, PanelContext, PanelDef } from '../../types';
import { confirmDialog, emptyNote, smallButton } from '../common';
import { FAMILY_ICONS } from '../journal-data';
import { ORDER_INFO, type PetState, ROLE_INFO, buildCompanionBook, petState, sortPets } from './model';

const STATE_TEXT: Record<PetState, string> = { out: 'With you', stabled: 'At the roost', recovering: 'Recovering' };

/** The family glyph in the creature's own main colour. */
export function creatureIcon(def: CreatureDef | undefined, size: number): HTMLSpanElement {
  const [id, fallback] = FAMILY_ICONS[def?.family ?? 'beast'];
  const tint = def?.colors ? Object.values(def.colors)[0] : undefined;
  return icon(id, tint !== undefined ? cssColor(tint) : fallback, size);
}

const foodName = (key: string | undefined): string => items.find(key)?.name ?? titleCase(key ?? '');

function foodNote(key: string): HTMLElement {
  const def = items.find(key);
  return h('span', 'ra-pet-food', icon(def?.icon ?? 'food', def ? cssColor(def.color) : undefined, 16), foodName(key));
}

const local = (game: Game | null): Entity | null => (game?.player?.player ? game.player : null);

export function companionsPanel(client: Client): PanelDef {
  /** The confirm dialog only needs the interface's click sound from the shell. */
  const shell = { sfx: (name: string) => client.audio.play(name) } as UiContext;
  let renaming: string | null = null;
  let shown = '';
  let timers: Array<{ record: PetRecord; set(text: string): void }> = [];

  /** Changes whenever the window has to be drawn again. Recovery timers are updated in place. */
  function signature(game: Game | null): string {
    const p = local(game);
    if (!game || !p) return '';
    let s = `${game.pets.currentOrder(p)}|${game.pets.rideBlocker(p) === null}|${game.pets.isMounted(p)}`;
    for (const r of game.pets.pets(p)) s += `|${r.petId}:${r.name}:${r.level}:${r.xp}:${petState(r)}`;
    return s;
  }

  function card(game: Game, player: Entity, record: PetRecord, ctx: PanelContext): HTMLElement {
    const def = creatures.find(record.creatureKey);
    const state = petState(record);
    const role = ROLE_INFO[def?.tame?.role ?? 'fighter'];
    const need = game.progression.xpToNext(record.level);
    const capped = record.level >= (player.player?.level ?? 1);
    const fill = h('div', 'ra-bar-fill');
    fill.style.transform = `scaleX(${Number.isFinite(need) ? Math.min(1, record.xp / need) : 1})`;
    const stateEl = h('span', 'ra-pet-state', STATE_TEXT[state]);
    if (state === 'recovering') timers.push({ record, set: textBinding(stateEl) });
    else if (state === 'out') stateEl.textContent = game.pets.isMounted(player) ? 'Ridden' : ORDER_INFO[game.pets.currentOrder(player)].label;

    const actions = h('div', 'ra-pet-actions');
    const act = (run: () => void) => (): void => {
      client.audio.play('ui_click');
      run();
      ctx.rerender();
    };
    if (state === 'out') actions.append(smallButton('Send to roost', act(() => game.pets.dismiss(player)), { icon: 'home' }));
    else {
      const call = smallButton('Call', act(() => {
        if (game.pets.call(player, record.petId)) ctx.close();
      }), { icon: 'paw', variant: 'primary' });
      call.disabled = state === 'recovering';
      actions.append(call);
    }
    if (state === 'out' && def?.tame?.mountable) {
      const blocker = game.pets.isMounted(player) ? null : game.pets.rideBlocker(player);
      const ride = smallButton(game.pets.isMounted(player) ? 'Dismount' : 'Ride', () => {
        game.pets.toggleMount(player);
        ctx.close();
      }, { icon: 'boots', title: blocker ?? undefined });
      ride.disabled = blocker !== null;
      actions.append(ride);
    }
    actions.append(
      smallButton('Rename', act(() => (renaming = record.petId)), { icon: 'book' }),
      smallButton('Release', () => confirmDialog(shell, el, {
        title: `Release ${record.name}?`,
        text: `${record.name} will return to the wild for good. Another ${def?.name ?? 'animal'} will have to be won over from the beginning.`,
        confirm: 'Release',
        cancel: 'Keep',
        danger: true,
        onConfirm: act(() => void game.pets.release(player, record.petId)),
      }), { icon: 'cross', variant: 'danger' }),
    );

    let title: HTMLElement = h('div', 'ra-pet-name', record.name);
    if (renaming === record.petId) {
      const input = h('input', 'ra-input');
      input.type = 'text';
      input.maxLength = PET_NAME_MAX;
      input.value = record.name;
      input.setAttribute('aria-label', 'New name');
      const commit = act(() => {
        game.pets.rename(player, record.petId, input.value);
        renaming = null;
      });
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') commit();
      });
      title = h('div', 'ra-pet-rename', input, smallButton('Save', commit, { variant: 'primary' }));
      queueMicrotask(() => {
        input.focus({ preventScroll: true });
        input.select();
      });
    }

    const el = h('div', `ra-pet-card ra-pet-${state}`,
      h('div', 'ra-pet-top',
        h('div', 'ra-pet-portrait', creatureIcon(def, 40)),
        h('div', 'ra-pet-id', title, h('div', 'ra-pet-meta', `${def?.name ?? titleCase(record.creatureKey)} · level ${record.level}`),
          h('div', 'ra-pet-role', icon(role.icon, role.color, 15), role.label, def?.tame?.mountable && def.tame.role !== 'mount' ? ' · can be ridden' : null)),
        stateEl),
      h('div', 'ra-pet-xprow', h('div', 'ra-bar ra-bar-xp', fill), capped ? 'At your level' : `${Math.floor(record.xp)} / ${need} XP`),
      h('div', 'ra-pet-text', role.text),
      actions);
    el.dataset.pet = record.petId;
    return el;
  }

  return {
    id: 'companions',
    title: 'Companions',
    icon: 'paw',
    blocking: true,
    width: 'wide',
    render(container: HTMLElement, ctx: PanelContext): void {
      const game = ctx.game;
      const player = local(game);
      timers = [];
      shown = signature(game);
      if (!game || !player) {
        container.append(emptyNote('No character is in the world.'));
        return;
      }
      const pets = game.pets.pets(player);
      if (!pets.length) {
        container.append(h('div', 'ra-pet-empty', icon('paw', '#ffc27a', 54),
          h('div', 'ra-pet-name', 'The roost is empty'),
          h('p', 'ra-note', 'Every animal has one food it cannot resist. Carry it, walk up without hurry, and offer it bite by bite until the creature trusts you. Predators listen only once they are worn down.')));
        return;
      }
      container.append(h('p', 'ra-note', `${pets.length} of ${MAX_PETS} places taken. One companion can be out with you; the others rest at the roost.`));
      const list = h('div', 'ra-pet-list');
      for (const record of sortPets(pets)) list.append(card(game, player, record, ctx));
      container.append(list);
    },
    update(_dt: number, ctx: PanelContext): void {
      for (const t of timers) t.set(`Recovering ${formatDuration(t.record.recover)}`);
      // Do not pull the text field away while a name is being typed.
      if (renaming === null && signature(ctx.game) !== shown) ctx.rerender();
    },
    onClose(): void {
      renaming = null;
      timers = [];
    },
  };
}

/** Every tameable creature met, with its favourite food once that is known. */
export const companionsTab: JournalTabDef = {
  id: 'companions',
  title: 'Companions',
  order: 15,
  render(container: HTMLElement, ctx: PanelContext): void {
    const game = ctx.game;
    const player = local(game);
    if (!game || !player) return;
    const book = buildCompanionBook(creatures.all(), (k) => game.pets.hasMet(player, k), (k) => game.pets.foodKnown(player, k), game.pets.pets(player), RIDE.sprint);
    container.append(h('p', 'ra-note', 'Creatures that can be befriended. A favourite food is written down once you have tamed one of the kind, or defeated five.'));
    if (!book.met.length) {
      container.append(emptyNote('You have not come close to a creature that would travel with you yet.'));
      return;
    }
    const grid = h('div', 'ra-jr-grid');
    for (const entry of book.met) {
      const { def } = entry;
      const role = ROLE_INFO[entry.role];
      const lands = Object.keys(def.biomes).map((b) => biomes.find(b)?.name ?? titleCase(b)).join(', ');
      const card = h('div', 'ra-jr-card', creatureIcon(def, 38),
        h('div', 'ra-jr-cardtext',
          h('div', 'ra-jr-name', def.name, entry.owned ? h('span', 'ra-chip', entry.owned > 1 ? `${entry.owned} yours` : 'yours') : null),
          h('div', 'ra-jr-meta', `${role.label}${entry.ride ? ` · rides at ${entry.ride.toFixed(1)}x sprint` : ''}`),
          h('div', 'ra-jr-desc', `Lives in: ${lands}`),
          entry.food ? h('div', 'ra-jr-tame', 'Loves', foodNote(entry.food)) : h('div', 'ra-jr-hint', 'Favourite food not yet recorded.')));
      card.dataset.companion = def.key;
      grid.append(card);
    }
    container.append(grid);
    if (book.unmet) container.append(h('p', 'ra-note', `${book.unmet} more kinds are out there.`));
  },
};
