/** The companion frame under the player's bars and the trust meter under the crosshair. */
import type { Entity } from '../../../../core/entity';
import type { Game } from '../../../../core/game';
import { creatures } from '../../../../content';
import type { PetRecord } from '../../../../sim/pets/types';
import { getStat } from '../../../../sim/stats/stats';
import type { Client } from '../../../app';
import { classBinding, h, icon, numberBinding, setIcon, styleBinding, textBinding } from '../../dom';
import { formatDuration, keyLabel, quantize } from '../../format';
import { ORDER_INFO } from './model';
import { creatureIcon } from './window';

/** The frame is refreshed this often; bars glide between values through CSS. */
const REFRESH_MS = 100;
/** How often the frame looks where the player's own bars end. */
const LAYOUT_EVERY = 5;

export function installPetHud(client: Client): void {
  const face = h('span', 'ra-pet-face');
  const name = h('span', 'ra-pet-name');
  const level = h('span', 'ra-pet-level');
  const hpFill = h('div', 'ra-bar-fill');
  const orderIcon = h('span', 'ra-ico');
  const orderText = h('span');
  const orderKey = h('span', 'ra-key');
  const rideKey = h('span', 'ra-key');
  const rideText = h('span');
  const ride = h('span', 'ra-pet-ride', rideKey, rideText);
  const frame = h('div', 'ra-pet-frame ra-frame', face,
    h('div', 'ra-pet-body', h('div', 'ra-pet-line', name, level), h('div', 'ra-bar', hpFill), h('div', 'ra-pet-order', orderKey, orderIcon, orderText, ride)));
  const trustName = h('span');
  const trustNote = h('span', 'ra-pet-trust-note');
  const trustFill = h('div', 'ra-bar-fill');
  const trust = h('div', 'ra-pet-trust ra-frame', h('div', 'ra-pet-trust-head', icon('heart', '#ff8fae', 15), trustName, trustNote), h('div', 'ra-bar', trustFill));
  const layer = h('div', 'ra-pet-hud', frame, trust);
  // The interface styles are scoped to .ra-ui; a second root of that class picks them up without touching the shell's.
  const root = h('div', 'ra-ui ra-pet-root', layer);
  root.style.pointerEvents = 'none';
  layer.hidden = frame.hidden = trust.hidden = true;
  client.uiRoot.append(root);

  const setName = textBinding(name);
  const setLevel = numberBinding(level, (n) => `Lv ${n}`);
  const setHp = styleBinding(hpFill, 'transform');
  const setHurt = classBinding(frame, 'ra-pet-hurt');
  const setDown = classBinding(frame, 'ra-pet-down');
  const setTop = styleBinding(frame, 'top');
  const setOrder = textBinding(orderText);
  const setOrderKey = textBinding(orderKey);
  const setRideKey = textBinding(rideKey);
  const setRideText = textBinding(rideText);
  const setTrustName = textBinding(trustName);
  const setTrustNote = textBinding(trustNote);
  const setTrust = styleBinding(trustFill, 'transform');
  let shownCreature = '';
  let shownOrder = '';
  let ticks = 0;

  const show = (el: HTMLElement, on: boolean): void => {
    if (el.hidden === on) el.hidden = !on;
  };
  const key = (action: string): string => {
    const code = client.input.bindingsFor(action)[0];
    return code ? keyLabel(code) : '';
  };

  function layout(): void {
    const host = client.uiRoot;
    const above = host.querySelector('.ra-hud-tl')?.getBoundingClientRect();
    if (!above || above.height <= 0) return;
    // With touch controls the round buttons for the menu and for building hang below the vitals too.
    let below = above.bottom;
    for (const b of host.querySelectorAll('.ra-tb-menu, .ra-build-toggle')) below = Math.max(below, b.getBoundingClientRect().bottom);
    // On narrow screens the compass hangs below the vitals and shares this corner.
    const compass = host.querySelector('.ra-hud-tc')?.getBoundingClientRect();
    const shared = compass !== undefined && compass.height > 0 && compass.left < above.right && compass.bottom > below;
    setTop(`${Math.round((shared ? compass.bottom : below) - host.getBoundingClientRect().top + 10)}px`);
  }

  function orderIconOf(id: string): void {
    if (id === shownOrder) return;
    shownOrder = id;
    setIcon(orderIcon, id, '#b8ac92', 13);
  }

  function drawFrame(game: Game, player: Entity, record: PetRecord, pet: Entity | null): void {
    if (record.creatureKey !== shownCreature) {
      shownCreature = record.creatureKey;
      face.replaceChildren(creatureIcon(creatures.find(record.creatureKey), 34));
    }
    setName(record.name);
    setLevel(pet?.creature?.level ?? record.level);
    const hp = pet?.vitals ? pet.vitals.hp / Math.max(1, getStat(pet, 'maxHp')) : 0;
    setHp(`scaleX(${quantize(hp, 100)})`);
    setHurt(hp < 0.35);
    setDown(pet === null);
    const mounted = game.pets.isMounted(player);
    if (!pet) {
      orderIconOf('heal');
      setOrderKey('');
      setOrder(`Recovering ${formatDuration(record.recover)}`);
    } else {
      const order = ORDER_INFO[game.pets.currentOrder(player)];
      orderIconOf(mounted ? 'speed' : order.icon);
      setOrderKey(mounted ? '' : key('pet'));
      setOrder(mounted ? 'Riding' : order.label);
    }
    const canRide = !!pet && (mounted || game.pets.rideBlocker(player) === null);
    show(ride, canRide);
    if (canRide) {
      setRideKey(key('mount'));
      setRideText(mounted ? 'Dismount' : 'Ride');
    }
  }

  function refresh(): void {
    const game = client.game;
    const player = game?.player ?? null;
    const on = !!game && !!player && client.state === 'playing' && !client.ui.isBlocking();
    show(layer, on);
    if (!on || !game || !player) return;
    const pet = game.pets.active(player);
    const pets = game.pets.pets(player);
    const record = pet ? pets.find((r) => r.entityId === pet.id) : pets.find((r) => r.recover > 0);
    show(frame, !!record);
    if (record) {
      if (ticks++ % LAYOUT_EVERY === 0) layout();
      drawFrame(game, player, record, pet);
    }
    const bond = game.pets.taming(player);
    show(trust, bond !== null);
    if (bond) {
      setTrustName(bond.name);
      setTrustNote(bond.eating ? 'eating...' : `trust ${Math.floor(bond.progress * 100)}%`);
      setTrust(`scaleX(${quantize(bond.progress, 100)})`);
    }
  }

  const timer = setInterval(() => {
    if (root.isConnected) refresh();
    else clearInterval(timer);
  }, REFRESH_MS);
}
