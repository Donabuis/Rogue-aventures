/**
 * Crafting window. Opened with a station (`openPanel('crafting', { station: 'forge' })`, which the UI does when
 * the player interacts with a station block) or with its hotkey for handcrafting. Forges and anvils also
 * upgrade gear.
 */
import type { Entity } from '../../../core/entity';
import type { Game } from '../../../core/game';
import { items as itemDefs } from '../../../content';
import { TIER_NAMES } from '../../../sim/balance';
import { TIER_MAX_LEVEL } from '../../../sim/items/tiers';
import { EQUIP_SLOTS, type EquipSlot, type InventoryComponent, type ItemStack, MAX_UPGRADE, RARITY_COLORS, type RecipeDef } from '../../../sim/items/types';
import type { PlayerComponent } from '../../../sim/progression/types';
import type { UiContext } from '../context';
import { type Child, h, icon, setChildren } from '../dom';
import { formatNumber, titleCase } from '../format';
import { attachTooltip } from '../tooltip';
import type { PanelContext, PanelDef } from '../types';
import { emptyNote, smallButton, tabRow } from './common';
import { buildItemInfo, compareMods } from './item-info';
import { itemIcon, itemInfoNode, playerItemInfo } from './item-view';
import { UPGRADE_STATIONS, filterRecipes, groupRecipes, groupTitle, knownRecipes, maxCrafts, stationName } from './recipes';

type Mode = 'craft' | 'upgrade';
type Where = number | EquipSlot;

const itemName = (key: string): string => itemDefs.find(key)?.name ?? titleCase(key);

export function craftingPanel(ui: UiContext): PanelDef {
  let subs: Array<() => void> = [];
  let dirty = false;
  let redraw: (() => void) | null = null;

  function cleanup(): void {
    for (const off of subs) off();
    subs = [];
    redraw = null;
  }

  function build(container: HTMLElement, game: Game, player: Entity, station: string): void {
    if (!player.inventory || !player.player) {
      container.append(emptyNote('You need your hands free to craft.'));
      return;
    }
    const inv: InventoryComponent = player.inventory;
    const pc: PlayerComponent = player.player;
    const itemsApi = game.items;
    const countOf = (key: string): number => itemsApi.count(player, key);
    const canUpgrade = UPGRADE_STATIONS.includes(station);
    let mode: Mode = 'craft';
    let text = '';
    let craftableOnly = false;
    let selectedRecipe: string | null = null;
    let selectedGear: Where | null = null;

    const body = h('div', 'ra-craft-body');

    // --- crafting -------------------------------------------------------------------------------------
    const search = h('input', 'ra-input ra-craft-search');
    search.type = 'search';
    search.placeholder = 'Filter recipes';
    search.setAttribute('aria-label', 'Filter recipes');
    search.addEventListener('input', () => {
      text = search.value;
      drawList();
    });
    const onlyBox = h('input', 'ra-check');
    onlyBox.type = 'checkbox';
    const onlyToggle = h('label', 'ra-toggle ra-craft-only', onlyBox, h('span', 'ra-toggle-box'), h('span', 'ra-setting-label', 'Can craft now'));
    onlyBox.addEventListener('change', () => {
      ui.sfx('ui_click');
      craftableOnly = onlyBox.checked;
      onlyToggle.classList.toggle('ra-on', craftableOnly);
      drawList();
    });
    const list = h('div', 'ra-craft-list');
    const detail = h('div', 'ra-craft-detail');
    const craftView = h('div', 'ra-craft-cols', h('div', 'ra-craft-left', h('div', 'ra-craft-tools', search, onlyToggle), list), detail);

    const available = (): RecipeDef[] => knownRecipes(itemsApi.recipesFor(station), pc.recipes);

    function inputChip(input: { item: string; count: number }, times = 1): HTMLElement {
      const owned = countOf(input.item);
      const need = input.count * times;
      const chip = h('span', `ra-craft-input ${owned >= need ? 'ra-have' : 'ra-lack'}`, itemIcon(input.item, 16), h('span', null, `${formatNumber(owned)}/${formatNumber(need)}`));
      chip.title = itemName(input.item);
      return chip;
    }

    function previewStack(recipe: RecipeDef): ItemStack {
      const def = itemDefs.find(recipe.output.item);
      if (!def?.slot) return { key: recipe.output.item, count: recipe.output.count };
      const top = def.tier !== undefined ? TIER_MAX_LEVEL[def.tier] ?? Infinity : Infinity;
      // A fixed seed keeps the preview stable and leaves the game's own random stream untouched.
      return itemsApi.createGear(def.key, Math.min(recipe.gearLevel ?? pc.level, top), def.rarity ?? 'common', 1);
    }

    function drawList(): void {
      const shown = filterRecipes(available(), { text, craftableOnly }, itemName, countOf);
      list.replaceChildren();
      if (!shown.length) {
        list.append(h('p', 'ra-note ra-empty', available().length
          ? craftableOnly ? 'Nothing can be made from what you carry right now.' : 'No recipe matches the filter.'
          : `You know no ${stationName(station).toLowerCase()} recipes yet.`));
      }
      if (selectedRecipe && !shown.some((r) => r.key === selectedRecipe)) selectedRecipe = null;
      if (!selectedRecipe && shown.length) selectedRecipe = (shown.find((r) => maxCrafts(r, countOf) > 0) ?? (shown[0] as RecipeDef)).key;
      for (const group of groupRecipes(shown)) {
        list.append(h('h3', 'ra-heading ra-craft-group', groupTitle(group, TIER_NAMES)));
        for (const recipe of group.recipes) {
          const times = maxCrafts(recipe, countOf);
          const inputs = h('span', 'ra-craft-inputs');
          for (const input of recipe.inputs) inputs.append(inputChip(input));
          const count = recipe.output.count > 1 ? ` x${recipe.output.count}` : '';
          const row = h('button', `ra-craft-row${times > 0 ? ' ra-can' : ''}${recipe.key === selectedRecipe ? ' ra-selected' : ''}`,
            h('span', 'ra-craft-icon', itemIcon(recipe.output.item, 30)),
            h('span', 'ra-craft-rowtext', h('span', 'ra-craft-name', `${itemName(recipe.output.item)}${count}`), inputs),
            times > 0 ? h('span', 'ra-craft-times', `x${formatNumber(times)}`) : null);
          row.type = 'button';
          row.dataset.recipe = recipe.key;
          row.addEventListener('click', () => {
            ui.sfx('ui_click');
            selectedRecipe = recipe.key;
            for (const el of list.querySelectorAll('.ra-craft-row')) el.classList.toggle('ra-selected', el === row);
            drawDetail();
          });
          list.append(row);
        }
      }
      drawDetail();
    }

    function craft(recipe: RecipeDef, times: number): void {
      let made = 0;
      for (let i = 0; i < times; i++) {
        if (!itemsApi.craft(player, recipe.key)) break;
        made++;
      }
      if (!made) {
        ui.sfx('ui_error');
        ui.api.toast('You are missing materials for that.', 'warn');
        return;
      }
      const def = itemDefs.find(recipe.output.item);
      const total = made * recipe.output.count;
      game.events.emit('ui:toast', { text: `Crafted ${itemName(recipe.output.item)}${total > 1 ? ` x${total}` : ''}`, kind: 'good', icon: def?.icon ?? 'hammer' });
      dirty = true;
    }

    function drawDetail(): void {
      const recipe = available().find((r) => r.key === selectedRecipe);
      if (!recipe) {
        detail.replaceChildren(h('p', 'ra-note', 'Pick a recipe to see what it makes and what it needs.'));
        return;
      }
      const stack = previewStack(recipe);
      const info = buildItemInfo(stack, itemsApi, { blocker: stack.gear ? itemsApi.equipBlocker(player, stack) : null });
      const times = maxCrafts(recipe, countOf);
      const needs = h('div', 'ra-craft-needs');
      for (const input of recipe.inputs) {
        const owned = countOf(input.item);
        needs.append(h('div', `ra-craft-need ${owned >= input.count ? 'ra-have' : 'ra-lack'}`, itemIcon(input.item, 20),
          h('span', 'ra-craft-needname', itemName(input.item)), h('span', 'ra-craft-needcount', `${formatNumber(owned)} / ${formatNumber(input.count)}`)));
      }
      const act = (label: string, id: string, n: number, primary: boolean): HTMLButtonElement => {
        const b = smallButton(label, () => craft(recipe, n), primary ? { variant: 'primary', icon: 'hammer' } : {});
        b.dataset.act = id;
        b.disabled = times < 1 || n < 1;
        return b;
      };
      setChildren(
        detail,
        itemInfoNode(info),
        stack.gear ? h('p', 'ra-note', 'Rarity and affixes are rolled when the piece is made.') : null,
        h('h3', 'ra-heading', 'Materials'),
        needs,
        h('div', 'ra-craft-actions', act('Craft', 'craft', 1, true), act('Craft 5', 'craft5', Math.min(5, times), false),
          act(times > 1 ? `Craft all (${formatNumber(times)})` : 'Craft all', 'craftall', times, false)),
      );
    }

    // --- upgrading ------------------------------------------------------------------------------------
    const gearList = h('div', 'ra-craft-list');
    const gearDetail = h('div', 'ra-craft-detail');
    const upgradeView = h('div', 'ra-craft-cols', h('div', 'ra-craft-left', h('p', 'ra-note', 'Each upgrade adds two item levels of base stats, up to +10. Upgrades stay with the item for good.'), gearList), gearDetail);

    const gearAt = (where: Where): ItemStack | null => {
      const stack = typeof where === 'number' ? inv.slots[where] : inv.equipment[where];
      return stack?.gear ? stack : null;
    };

    function drawUpgrade(): void {
      const entries: Array<{ where: Where; stack: ItemStack }> = [];
      for (const slot of EQUIP_SLOTS) {
        const stack = gearAt(slot);
        if (stack) entries.push({ where: slot, stack });
      }
      for (let i = 0; i < inv.slots.length; i++) {
        const stack = gearAt(i);
        if (stack) entries.push({ where: i, stack });
      }
      if (selectedGear !== null && !gearAt(selectedGear)) selectedGear = null;
      if (selectedGear === null && entries.length) selectedGear = (entries[0] as { where: Where }).where;
      gearList.replaceChildren();
      if (!entries.length) gearList.append(h('p', 'ra-note ra-empty', 'You carry no gear to improve.'));
      for (const { where, stack } of entries) {
        const name = h('span', 'ra-craft-name', itemsApi.displayName(stack));
        name.style.color = RARITY_COLORS[itemsApi.rarityOf(stack)];
        const gear = stack.gear;
        const row = h('button', `ra-craft-row${where === selectedGear ? ' ra-selected' : ''}`,
          h('span', 'ra-craft-icon', itemIcon(stack.key, 30)),
          h('span', 'ra-craft-rowtext', name, h('span', 'ra-craft-sub', `Item level ${gear?.level ?? 1}${typeof where === 'string' ? ' · equipped' : ''}`)),
          h('span', 'ra-craft-times', (gear?.upgrade ?? 0) >= MAX_UPGRADE ? 'MAX' : `+${gear?.upgrade ?? 0}`));
        row.type = 'button';
        row.dataset.gear = String(where);
        row.addEventListener('click', () => {
          ui.sfx('ui_click');
          selectedGear = where;
          drawUpgrade();
        });
        attachTooltip(row, () => itemInfoNode(playerItemInfo(game, player, stack, false)));
        gearList.append(row);
      }
      drawUpgradeDetail();
    }

    function drawUpgradeDetail(): void {
      const where = selectedGear;
      const stack = where !== null ? gearAt(where) : null;
      if (where === null || !stack?.gear) {
        gearDetail.replaceChildren(h('p', 'ra-note', 'Pick a piece of gear to see what the next upgrade costs and gives.'));
        return;
      }
      const cost = itemsApi.upgradeCost(stack);
      const parts: Child[] = [itemInfoNode(playerItemInfo(game, player, stack, false))];
      let affordable = false;
      if (!cost) {
        parts.push(h('p', 'ra-note ra-warn', 'This piece has been improved as far as it can go.'));
      } else {
        const next: ItemStack = { key: stack.key, count: 1, gear: { ...stack.gear, upgrade: stack.gear.upgrade + 1 } };
        const gains = compareMods(itemsApi.gearMods(next), itemsApi.gearMods(stack)).filter((l) => l.deltaText);
        const gainBox = h('div', 'ra-iteminfo-stats');
        for (const g of gains) gainBox.append(h('div', 'ra-iteminfo-stat', h('span', null, g.text), h('span', `ra-delta ra-delta-${g.tone}`, g.deltaText)));
        const needs = h('div', 'ra-craft-needs');
        const haveGold = inv.gold >= cost.gold;
        affordable = haveGold;
        needs.append(h('div', `ra-craft-need ${haveGold ? 'ra-have' : 'ra-lack'}`, icon('coin', '#ecbb4c', 20), h('span', 'ra-craft-needname', 'Gold'),
          h('span', 'ra-craft-needcount', `${formatNumber(inv.gold)} / ${formatNumber(cost.gold)}`)));
        for (const need of cost.items) {
          const owned = countOf(need.item);
          if (owned < need.count) affordable = false;
          needs.append(h('div', `ra-craft-need ${owned >= need.count ? 'ra-have' : 'ra-lack'}`, itemIcon(need.item, 20),
            h('span', 'ra-craft-needname', itemName(need.item)), h('span', 'ra-craft-needcount', `${formatNumber(owned)} / ${formatNumber(need.count)}`)));
        }
        parts.push(h('h3', 'ra-heading', `Upgrade to +${stack.gear.upgrade + 1}`), gains.length ? gainBox : null, h('h3', 'ra-heading', 'Cost'), needs);
      }
      const upgrade = smallButton('Upgrade', () => {
        if (!itemsApi.upgradeItem(player, where)) return;
        game.events.emit('ui:toast', { text: `${itemsApi.displayName(stack)} improved`, kind: 'good', icon: 'hammer' });
        dirty = true;
      }, { variant: 'primary', icon: 'hammer' });
      upgrade.dataset.act = 'upgrade';
      upgrade.disabled = !cost || !affordable;
      parts.push(h('div', 'ra-craft-actions', upgrade));
      setChildren(gearDetail, ...parts);
    }

    // --- assembly -------------------------------------------------------------------------------------
    function draw(): void {
      if (mode === 'craft') drawList();
      else drawUpgrade();
    }
    function show(next: Mode): void {
      mode = next;
      body.replaceChildren(mode === 'craft' ? craftView : upgradeView);
      draw();
    }
    if (canUpgrade) container.append(tabRow<Mode>(ui, [['craft', 'Craft'], ['upgrade', 'Upgrade']], mode, show).el);
    container.append(h('div', 'ra-craft', body));
    redraw = draw;
    show('craft');
  }

  return {
    id: 'crafting',
    title: 'Crafting',
    icon: 'hammer',
    hotkey: 'KeyC',
    blocking: true,
    width: 'wide',
    render(container: HTMLElement, ctx: PanelContext): void {
      cleanup();
      const game = ctx.game;
      const player = game?.player;
      if (!game || !player) {
        container.append(emptyNote('No character is in the world.'));
        return;
      }
      const station = typeof ctx.data?.station === 'string' ? ctx.data.station : 'hand';
      ctx.setTitle(stationName(station));
      const mark = (ev: { entity: Entity }): void => {
        if (ev.entity === player) dirty = true;
      };
      subs = [game.events.on('inventory:changed', mark), game.events.on('item:equipped', mark)];
      dirty = false;
      build(container, game, player, station);
    },
    update(): void {
      if (!dirty) return;
      dirty = false;
      redraw?.();
    },
    onClose(): void {
      cleanup();
    },
  };
}
