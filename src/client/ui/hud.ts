/** In-game heads-up display. Everything here reads simulation state and only writes the DOM when a shown value changed. */
import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import { abilities, biomes, classes, items, statuses } from '../../content';
import { GOLD_KEY, type ItemStack, RARITY_COLORS } from '../../sim/items/types';
import { isNight } from '../../sim/core-systems';
import { getStat } from '../../sim/stats/stats';
import type { ZoneInfo } from '../../sim/world/types';
import type { UiContext } from './context';
import { classBinding, h, icon, numberBinding, retrigger, setIcon, styleBinding, textBinding } from './dom';
import {
  abilityFallbackName, bearingFromYaw, compassPoint, cssColor, formatClock, formatCooldown, formatDuration, formatNumber, keyLabel, levelTone,
  quantize, titleCase,
} from './format';
import { type FeedLine, PickupFeed } from './feed';
import { createMinimap } from './minimap';
import { abilityInfoNode } from './panels/ability-info';
import { itemInfoNode, playerItemInfo } from './panels/item-view';
import { attachTooltip, tooltipBody } from './tooltip';

export interface Hud {
  start(game: Game): void;
  stop(): void;
  update(dt: number): void;
  setVisible(visible: boolean): void;
}

interface Bar {
  el: HTMLElement;
  set(current: number, max: number): void;
}

/** A resource bar. `label` picks the number shown on it: "current / max", the current value, or nothing. */
function createBar(kind: string, ghost: boolean, label: 'pair' | 'single' | 'none'): Bar {
  const fill = h('div', 'ra-bar-fill');
  const ghostEl = ghost ? h('div', 'ra-bar-ghost') : null;
  const labelEl = h('span', 'ra-bar-label');
  const el = h('div', `ra-bar ra-bar-${kind}`, ghostEl, fill, labelEl);
  let lastScale = -1;
  let lastShown = -1;
  let lastMax = -1;
  return {
    el,
    set(current: number, max: number): void {
      const scale = quantize(max > 0 ? current / max : 0, 400);
      if (scale !== lastScale) {
        lastScale = scale;
        const transform = `scaleX(${scale})`;
        fill.style.transform = transform;
        if (ghostEl) ghostEl.style.transform = transform;
      }
      if (label === 'none') return;
      const shown = label === 'pair' ? Math.ceil(current) : Math.floor(current);
      if (shown === lastShown && max === lastMax) return;
      lastShown = shown;
      lastMax = max;
      labelEl.textContent = label === 'pair' ? `${formatNumber(shown)} / ${formatNumber(max)}` : formatNumber(shown);
    },
  };
}

type SlotKind = 'basic' | 'special' | 'ability' | 'ultimate' | 'item';

interface SlotSpec {
  action: string;
  kind: SlotKind;
  /** Loadout index for abilities, quick-slot index for items. */
  index: number;
  fallbackIcon: string;
}

const SLOTS: SlotSpec[] = [
  { action: 'attack', kind: 'basic', index: 0, fallbackIcon: 'slash' },
  { action: 'special', kind: 'special', index: 0, fallbackIcon: 'guard' },
  { action: 'ability1', kind: 'ability', index: 0, fallbackIcon: 'star' },
  { action: 'ability2', kind: 'ability', index: 1, fallbackIcon: 'star' },
  { action: 'ability3', kind: 'ability', index: 2, fallbackIcon: 'star' },
  { action: 'ultimate', kind: 'ultimate', index: 3, fallbackIcon: 'radiant' },
  { action: 'quick1', kind: 'item', index: 0, fallbackIcon: 'potion' },
  { action: 'quick2', kind: 'item', index: 1, fallbackIcon: 'potion' },
  { action: 'quick3', kind: 'item', index: 2, fallbackIcon: 'potion' },
  { action: 'quick4', kind: 'item', index: 3, fallbackIcon: 'potion' },
];

interface Slot {
  spec: SlotSpec;
  el: HTMLElement;
  iconEl: HTMLElement;
  /** Content currently drawn: ability or item key, '' when empty. */
  shown: string | null;
  /** Quick items only: where the item's cooldown lives in CombatComponent.cooldowns (`item:<key>`). */
  cdKey: string;
  /** Largest cooldown seen for the shown content, used when the registry has no duration for it. */
  cdTotal: number;
  /** Name shown when the registry has no entry for the content. */
  tipTitle: string;
  setKey(v: string): void;
  setName(v: string): void;
  setCount(count: number): void;
  setCd(v: number): void;
  setCdText(tenths: number): void;
  setEmpty(on: boolean): void;
  setCooling(on: boolean): void;
  setStarved(on: boolean): void;
  setActive(on: boolean): void;
}

function createSlot(spec: SlotSpec, tip: (slot: Slot) => Node | null): Slot {
  const keyEl = h('span', 'ra-slot-key');
  const iconEl = h('span', 'ra-slot-icon');
  const cdEl = h('span', 'ra-slot-cd');
  const cdText = h('span', 'ra-slot-cdtext');
  const countEl = h('span', 'ra-slot-count');
  const nameEl = h('span', 'ra-slot-name');
  const box = h('div', 'ra-slot-box', iconEl, cdEl, cdText, countEl, keyEl);
  const el = h('div', `ra-slot ra-slot-${spec.kind}`, box, nameEl);
  const slot: Slot = {
    spec, el, iconEl, shown: null, cdKey: '', cdTotal: 0, tipTitle: '',
    setKey: textBinding(keyEl),
    setName: textBinding(nameEl),
    setCount: numberBinding(countEl, (n) => (n > 1 ? formatNumber(n) : '')),
    setCd: numberCss(cdEl, '--cd'),
    setCdText: numberBinding(cdText, (tenths) => formatCooldown(tenths / 10)),
    setEmpty: classBinding(el, 'ra-slot-empty'),
    setCooling: classBinding(el, 'ra-slot-cooling'),
    setStarved: classBinding(el, 'ra-slot-starved'),
    setActive: classBinding(el, 'ra-slot-active'),
  };
  attachTooltip(box, () => (slot.shown ? tip(slot) : null));
  return slot;
}

/** Setter for a numeric CSS custom property that skips unchanged values. */
function numberCss(el: HTMLElement, prop: string): (value: number) => void {
  let last = Number.NaN;
  return (value) => {
    if (value === last) return;
    last = value;
    el.style.setProperty(prop, String(value));
  };
}

interface StatusChip {
  el: HTMLElement;
  iconEl: HTMLElement;
  key: string | null;
  setTime(seconds: number): void;
  setStacks(stacks: number): void;
  setVisible(on: boolean): void;
}

interface PickupLine extends FeedLine {
  el: HTMLElement;
  countEl: HTMLElement;
}

const COMPASS_PX_PER_DEG = 3;
const COMPASS_PAD_DEG = 90;
const BOSS_RANGE = 48;
/** Seconds an XP tick stays up; gains inside that window add up in the same tick. */
const XP_TICK_SECONDS = 1.8;
/** A new character who has opened no window after this long is shown the window keys once. */
const HINT_AFTER_SECONDS = 60;
const HINT_SHOW_SECONDS = 14;
/** PlayerComponent.flags key that records the window-keys hint as given (or not needed). */
const HINT_FLAG = 'uiWindowKeysHint';
const HINT_PANELS: Array<[id: string, label: string]> = [['inventory', 'Inventory'], ['skills', 'Skills'], ['map', 'Map']];

export function createHud(ui: UiContext): Hud {
  const { client } = ui;
  let game: Game | null = null;
  let unsubs: Array<() => void> = [];
  let slowTimer = 0;
  let zone: ZoneInfo | null = null;
  let boss: Entity | null = null;

  // --- vitals -------------------------------------------------------------
  const levelNum = h('span', 'ra-level-num');
  const badge = h('div', 'ra-level ra-frame', h('span', 'ra-level-tag', 'LV'), levelNum);
  const nameEl = h('span', 'ra-vitals-name');
  const classEl = h('span', 'ra-vitals-class');
  const xpText = h('span', 'ra-vitals-xp');
  const hpBar = createBar('hp', true, 'pair');
  const mpBar = createBar('mp', false, 'single');
  const stBar = createBar('st', false, 'single');
  const xpBar = createBar('xp', false, 'none');
  const xpTick = h('span', 'ra-xp-tick');
  const vitals = h(
    'div',
    'ra-vitals',
    badge,
    h('div', 'ra-vitals-main', h('div', 'ra-vitals-head', nameEl, classEl, xpText), hpBar.el, h('div', 'ra-vitals-sub', mpBar.el, stBar.el),
      h('div', 'ra-xp-row', xpBar.el, xpTick)),
  );
  let xpTickTotal = 0;
  let xpTickLife = 0;

  // --- unspent skill points -----------------------------------------------
  const pointsText = h('span', 'ra-points-text');
  const pointsKey = h('span', 'ra-key');
  const pointsBadge = h('div', 'ra-points-badge', icon('star', '#ff8b3d', 16), pointsText, pointsKey);
  pointsBadge.hidden = true;
  const setPointsText = numberBinding(pointsText, (n) => `${n} skill point${n === 1 ? '' : 's'} to spend`);
  const setPointsKey = textBinding(pointsKey);
  let pointsShown = false;
  const setLevel = numberBinding(levelNum, String);
  const setName = textBinding(nameEl);
  const setClass = textBinding(classEl);
  let xpShown = -1;
  let xpNeedShown = -1;
  const setBadgeColor = styleBinding(badge, '--ra-class');

  // --- status effects -----------------------------------------------------
  const statusRow = h('div', 'ra-statuses');
  const chips: StatusChip[] = [];
  function chipAt(i: number): StatusChip {
    let chip = chips[i];
    if (chip) return chip;
    const iconEl = h('span', 'ra-status-icon');
    const time = h('span', 'ra-status-time');
    const stacks = h('span', 'ra-status-stacks');
    const el = h('div', 'ra-status', iconEl, stacks, time);
    el.hidden = true;
    const created: StatusChip = {
      el, iconEl, key: null, setTime: numberBinding(time, formatDuration),
      setStacks: numberBinding(stacks, (n) => (n > 1 ? String(n) : '')),
      setVisible: (() => {
        let shown = false;
        return (on: boolean): void => {
          if (on === shown) return;
          shown = on;
          el.hidden = !on;
        };
      })(),
    };
    attachTooltip(el, () => {
      const def = statuses.find(created.key);
      return created.key ? tooltipBody(def?.name ?? titleCase(created.key), def?.description) : null;
    });
    statusRow.append(el);
    chips[i] = created;
    chip = created;
    return chip;
  }

  // --- compass ------------------------------------------------------------
  const compassTrack = h('div', 'ra-compass-track');
  for (let deg = -COMPASS_PAD_DEG; deg <= 360 + COMPASS_PAD_DEG; deg += 15) {
    const norm = ((deg % 360) + 360) % 360;
    const label = norm % 45 === 0 ? compassPoint(norm) : '';
    const mark = h('span', `ra-compass-mark${label ? (label.length === 1 ? ' ra-compass-major' : ' ra-compass-minor') : ''}${norm === 0 ? ' ra-compass-north' : ''}`, label);
    mark.style.left = `calc(var(--u) * ${(deg + COMPASS_PAD_DEG) * COMPASS_PX_PER_DEG})`;
    compassTrack.append(mark);
  }
  const compass = h('div', 'ra-compass ra-frame', compassTrack, h('span', 'ra-compass-needle'));
  let compassShown = Number.NaN;

  // --- boss bar -----------------------------------------------------------
  const bossName = h('span', 'ra-boss-name');
  const bossLevel = h('span', 'ra-boss-level');
  const bossBar = createBar('boss', true, 'pair');
  const bossEl = h('div', 'ra-boss', h('div', 'ra-boss-head', icon('skull', '#ef5a47', 16), bossName, bossLevel), bossBar.el);
  bossEl.hidden = true;
  const setBossName = textBinding(bossName);
  const setBossLevel = textBinding(bossLevel);

  // --- minimap, zone caption and clock --------------------------------------
  const minimap = createMinimap(ui);
  const zoneName = h('div', 'ra-zone-name');
  const zoneLevel = h('span', 'ra-zone-level');
  const clockIcon = h('span', 'ra-clock-icon');
  const clockText = h('span', 'ra-clock-text');
  const caption = h('div', 'ra-zone', zoneName, h('div', 'ra-zone-row', h('span', 'ra-clock', clockIcon, clockText), zoneLevel));
  const mapWrap = h('div', 'ra-mapwrap', h('div', 'ra-minimap ra-frame', minimap.canvas, h('span', 'ra-minimap-north', 'N')), caption);
  const setZoneName = textBinding(zoneName);
  const setZoneLevel = textBinding(zoneLevel);
  const setZoneTone = styleBinding(zoneLevel, '--tone');
  const setClockText = textBinding(clockText);
  let clockNight: boolean | null = null;

  // --- action bar ---------------------------------------------------------
  function slotTip(slot: Slot): Node | null {
    const p = game?.player;
    if (slot.spec.kind === 'item') {
      const at = p?.inventory?.quick[slot.spec.index];
      const stack = at != null ? p?.inventory?.slots[at] : null;
      return game && p && stack ? itemInfoNode(playerItemInfo(game, p, stack)) : null;
    }
    const def = abilities.find(slot.shown);
    return def ? abilityInfoNode(def) : tooltipBody(slot.tipTitle);
  }
  const slots = SLOTS.map((spec) => createSlot(spec, slotTip));
  const group = (from: number, to: number): HTMLElement => h('div', 'ra-slot-group', ...slots.slice(from, to).map((s) => s.el));
  const actionBar = h('div', 'ra-actionbar', group(0, 2), group(2, 6), group(6, 10));

  // --- centre elements ----------------------------------------------------
  const crosshair = h('div', 'ra-crosshair');
  const promptKey = h('span', 'ra-key');
  const promptText = h('span', 'ra-prompt-text');
  const prompt = h('div', 'ra-prompt', promptKey, promptText);
  prompt.hidden = true;
  const setPromptKey = textBinding(promptKey);
  const setPromptText = textBinding(promptText);
  let promptShown = false;

  // --- pickup feed and first-steps hint ------------------------------------
  const feedBox = h('div', 'ra-feed');
  const feed = new PickupFeed<PickupLine>();
  const fadeLine = (line: PickupLine): void => line.el.classList.add('ra-out');
  const removeLine = (line: PickupLine): void => line.el.remove();

  function showPickup(g: Game, stack: ItemStack): void {
    const gold = stack.key === GOLD_KEY;
    const def = gold ? undefined : items.find(stack.key);
    const line = feed.push(stack.gear ? `${stack.key}#${stack.gear.seed}` : stack.key, stack.count, () => {
      const name = h('span', 'ra-feed-name', gold ? 'Gold' : g.items.displayName(stack));
      name.style.color = gold ? 'var(--ra-loot)' : RARITY_COLORS[g.items.rarityOf(stack)];
      const countEl = h('span', 'ra-feed-count');
      const lineEl = h('div', 'ra-feed-line', icon(gold ? 'coin' : def?.icon ?? 'cube', gold ? '#ecbb4c' : def?.color ?? 0xf0e4c8, 18), name, countEl);
      feedBox.append(lineEl);
      return { el: lineEl, countEl };
    });
    line.countEl.textContent = gold ? `+${formatNumber(line.count)}` : line.count > 1 ? `x${formatNumber(line.count)}` : '';
    if (line.count > stack.count) retrigger(line.el, 'ra-bump');
  }

  const hint = h('div', 'ra-hint');
  hint.hidden = true;
  let hintDone = false;
  let hintClock = 0;
  let hintShown = false;
  let opensAtStart = 0;

  function finishHint(p: Entity): void {
    hintDone = true;
    if (p.player) p.player.flags[HINT_FLAG] = 1;
    if (hintShown) {
      hintShown = false;
      hint.hidden = true;
    }
  }

  function updateHint(p: Entity, dt: number): void {
    if (p.player?.flags[HINT_FLAG]) {
      hintDone = true;
      return;
    }
    if (ui.gameplayOpens() > opensAtStart) return finishHint(p);
    hintClock += dt;
    if (!hintShown && hintClock >= HINT_AFTER_SECONDS) {
      hintShown = true;
      hint.replaceChildren();
      for (const [id, label] of HINT_PANELS) {
        const key = ui.panelKeyLabel(id);
        if (key) hint.append(h('span', 'ra-hint-item', h('span', 'ra-key', key), label));
      }
      hint.hidden = hint.childElementCount === 0;
    } else if (hintShown && hintClock >= HINT_AFTER_SECONDS + HINT_SHOW_SECONDS) finishHint(p);
  }

  // --- damage feedback and stats ------------------------------------------
  const vignette = h('div', 'ra-vignette');
  const lowHp = h('div', 'ra-lowhp');
  const setLowHp = classBinding(lowHp, 'ra-on');
  const fpsEl = h('pre', 'ra-fps');
  fpsEl.hidden = true;
  const setFps = textBinding(fpsEl);

  const el = h(
    'div',
    'ra-hud',
    vignette,
    lowHp,
    h('div', 'ra-hud-tl', vitals, pointsBadge, statusRow),
    h('div', 'ra-hud-tc', compass, bossEl),
    h('div', 'ra-hud-tr', mapWrap),
    crosshair,
    prompt,
    h('div', 'ra-hud-bc', hint, actionBar),
    feedBox,
    fpsEl,
  );
  el.hidden = true;
  ui.root.append(el);

  const firstBinding = (action: string): string => {
    const code = client.input.bindingsFor(action)[0];
    return code ? keyLabel(code) : '';
  };

  function renderAbilitySlot(slot: Slot, key: string, classKey: string, classColor: number): void {
    const def = abilities.find(key);
    slot.shown = key;
    slot.cdTotal = def?.cooldown ?? 0;
    const name = def?.name ?? abilityFallbackName(key, classKey);
    setIcon(slot.iconEl, def?.icon ?? slot.spec.fallbackIcon, classColor);
    slot.setName(name);
    slot.tipTitle = name;
  }

  function renderEmptySlot(slot: Slot): void {
    slot.shown = '';
    slot.cdTotal = 0;
    slot.iconEl.replaceChildren();
    slot.setName('');
    slot.setCount(0);
    slot.tipTitle = '';
  }

  function updateCooldown(slot: Slot, remaining: number): void {
    if (remaining > slot.cdTotal) slot.cdTotal = remaining;
    const cooling = remaining > 0.02 && slot.cdTotal > 0;
    slot.setCooling(cooling);
    slot.setCd(cooling ? quantize(remaining / slot.cdTotal, 60) : 0);
    slot.setCdText(cooling && slot.cdTotal >= 1.5 ? Math.ceil(remaining * 10) : 0);
  }

  function updateSlots(p: Entity): void {
    const pc = p.player;
    const combat = p.combat;
    const v = p.vitals;
    if (!pc || !combat) return;
    const cls = classes.find(pc.classKey);
    const classColor = cls?.color ?? 0xf0e4c8;
    const acting = combat.action?.ability ?? null;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const spec = slot.spec;
      if (spec.kind === 'item') {
        const inv = p.inventory;
        const at = inv ? inv.quick[spec.index] : null;
        const stack = inv && at != null ? inv.slots[at] : null;
        if (!stack) {
          if (slot.shown !== '') renderEmptySlot(slot);
          slot.setEmpty(true);
          updateCooldown(slot, 0);
          continue;
        }
        const def = items.find(stack.key);
        if (slot.shown !== stack.key) {
          slot.shown = stack.key;
          slot.cdKey = `item:${stack.key}`;
          slot.cdTotal = def?.useCooldown ?? 0;
          const name = def?.name ?? titleCase(stack.key);
          setIcon(slot.iconEl, def?.icon ?? spec.fallbackIcon, def?.color ?? 0xf0e4c8);
          slot.setName(name);
          slot.tipTitle = name;
        }
        slot.setEmpty(false);
        slot.setCount(stack.count);
        slot.setStarved(false);
        slot.setActive(false);
        updateCooldown(slot, combat.cooldowns[slot.cdKey] ?? 0);
        continue;
      }
      let key: string | null | undefined;
      if (spec.kind === 'basic') key = items.find(p.inventory?.equipment.mainhand?.key)?.basicAbility ?? cls?.basicAbility;
      else if (spec.kind === 'special') key = cls?.specialAbility;
      else key = pc.loadout[spec.index];
      if (!key) {
        if (slot.shown !== '') renderEmptySlot(slot);
        slot.setEmpty(true);
        slot.setStarved(false);
        slot.setActive(false);
        updateCooldown(slot, 0);
        continue;
      }
      if (slot.shown !== key) renderAbilitySlot(slot, key, pc.classKey, classColor);
      slot.setEmpty(false);
      const def = abilities.find(key);
      slot.setStarved(!!def && !!v && ((def.mpCost ?? 0) > v.mp || (def.staminaCost ?? 0) > v.stamina));
      slot.setActive(acting === key);
      updateCooldown(slot, combat.cooldowns[key] ?? 0);
    }
  }

  function updateStatuses(p: Entity): void {
    const list = p.combat?.statuses;
    const count = list ? list.length : 0;
    for (let i = 0; i < count; i++) {
      const inst = list![i];
      const chip = chipAt(i);
      if (chip.key !== inst.key) {
        chip.key = inst.key;
        const def = statuses.find(inst.key);
        const debuff = def?.kind === 'debuff';
        setIcon(chip.iconEl, def?.icon ?? 'star', debuff ? '#ef5a47' : '#74d268');
        chip.el.classList.toggle('ra-status-debuff', debuff);
      }
      chip.setTime(Number.isFinite(inst.t) ? Math.ceil(inst.t) : 0);
      chip.setStacks(inst.stacks);
      chip.setVisible(true);
    }
    for (let i = count; i < chips.length; i++) {
      const chip = chips[i];
      chip.setVisible(false);
      chip.key = null;
    }
  }

  function findBoss(g: Game, p: Entity): Entity | null {
    let best: Entity | null = null;
    let bestD = BOSS_RANGE * BOSS_RANGE;
    const all = g.entities.all();
    for (let i = 0; i < all.length; i++) {
      const e = all[i];
      if (e.removed || e.creature?.rank !== 'boss' || !e.vitals || e.vitals.hp <= 0) continue;
      const dx = e.pos.x - p.pos.x;
      const dy = e.pos.y - p.pos.y;
      const dz = e.pos.z - p.pos.z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d <= bestD && g.combat.isHostile(p, e)) {
        best = e;
        bestD = d;
      }
    }
    return best;
  }

  function updateSlow(g: Game, p: Entity): void {
    const pc = p.player;
    if (pc) {
      const cls = classes.find(pc.classKey);
      setName(pc.name);
      setClass(cls?.name ?? titleCase(pc.classKey));
      setBadgeColor(cssColor(cls?.color ?? 0xff8b3d));
      const hasPoints = pc.skillPoints > 0;
      if (hasPoints) {
        setPointsText(pc.skillPoints);
        setPointsKey(ui.panelKeyLabel('skills'));
      }
      if (hasPoints !== pointsShown) {
        pointsShown = hasPoints;
        pointsBadge.hidden = !hasPoints;
      }
    }
    for (const slot of slots) slot.setKey(firstBinding(slot.spec.action));
    setPromptKey(firstBinding('interact'));

    const found = findBoss(g, p);
    if (found !== boss) {
      boss = found;
      bossEl.hidden = !boss;
      if (boss) {
        setBossName(boss.name);
        setBossLevel(boss.creature ? `Lv ${boss.creature.level}` : '');
      }
    }

    if (!zone) zone = g.world.generator.zoneAt(p.pos.x, p.pos.z);
    setZoneName(zone.name);
    setZoneLevel(`Lv ${zone.level}`);
    setZoneTone(`var(--ra-tone-${levelTone(zone.level, pc?.level ?? 1)})`);

    const night = isNight(g.time.dayTime);
    if (night !== clockNight) {
      clockNight = night;
      setIcon(clockIcon, night ? 'moon' : 'sun', night ? '#a9c4ff' : '#ffc27a');
    }
    setClockText(formatClock(g.time.dayTime, 10));

    const showFps = client.settings.showFps;
    if (fpsEl.hidden === showFps) fpsEl.hidden = !showFps;
    if (showFps) {
      const t = client.terrain.stats();
      setFps(
        `${Math.round(client.fps)} fps   sim ${client.simMs.toFixed(1)} ms\n` +
          `chunks ${t.loaded} loaded  ${t.meshed} meshed  ${t.pending} pending\n` +
          `${formatNumber(t.triangles)} tris   ${g.entities.count} entities\n` +
          `x ${p.pos.x.toFixed(1)}  y ${p.pos.y.toFixed(1)}  z ${p.pos.z.toFixed(1)}   ${biomes.find(zone.biome)?.name ?? zone.biome}`,
      );
    }
  }

  return {
    start(g: Game): void {
      game = g;
      zone = null;
      boss = null;
      bossEl.hidden = true;
      clockNight = null;
      slowTimer = 0;
      for (const slot of slots) slot.shown = null;
      feed.clear(removeLine);
      xpTickTotal = 0;
      xpTickLife = 0;
      xpTick.classList.remove('ra-on');
      pointsShown = false;
      pointsBadge.hidden = true;
      hintDone = false;
      hintShown = false;
      hintClock = 0;
      hint.hidden = true;
      opensAtStart = ui.gameplayOpens();
      minimap.start(g);
      unsubs = [
        g.events.on('item:pickup', (ev) => {
          if (ev.entity === g.player) showPickup(g, ev.stack);
        }),
        g.events.on('player:xp', (ev) => {
          if (ev.player !== g.player || ev.amount <= 0) return;
          xpTickTotal = xpTickLife > 0 ? xpTickTotal + ev.amount : ev.amount;
          xpTickLife = XP_TICK_SECONDS;
          xpTick.textContent = `+${formatNumber(xpTickTotal)} XP`;
          retrigger(xpTick, 'ra-on');
        }),
        g.events.on('player:zoneEntered', (ev) => {
          if (ev.player === g.player) zone = ev.zone;
        }),
        g.events.on('combat:damage', (ev) => {
          if (ev.target !== g.player || ev.amount <= 0) return;
          const max = getStat(ev.target, 'maxHp') || 1;
          vignette.style.setProperty('--hit', String(Math.min(1, Math.max(0.35, (ev.amount / max) * 4))));
          retrigger(vignette, 'ra-hit');
        }),
      ];
    },
    stop(): void {
      for (const off of unsubs) off();
      unsubs = [];
      minimap.stop();
      game = null;
      boss = null;
      feed.clear(removeLine);
      hint.hidden = true;
      vignette.classList.remove('ra-hit');
      setLowHp(false);
    },
    setVisible(visible: boolean): void {
      if (el.hidden === visible) el.hidden = !visible;
    },
    update(dt: number): void {
      const g = game;
      const p = g?.player;
      if (!g || !p || el.hidden) return;
      const v = p.vitals;
      const pc = p.player;
      if (v) {
        const maxHp = getStat(p, 'maxHp');
        const maxMp = getStat(p, 'maxMp');
        const maxSt = getStat(p, 'maxStamina');
        const hp = Math.max(0, v.hp);
        hpBar.set(hp, maxHp);
        mpBar.set(v.mp, maxMp);
        stBar.set(v.stamina, maxSt);
        setLowHp(hp > 0 && hp < maxHp * 0.25);
      }
      if (pc) {
        const need = g.progression.xpToNext(pc.level);
        setLevel(pc.level);
        xpBar.set(pc.xp, need);
        if (pc.xp !== xpShown || need !== xpNeedShown) {
          xpShown = pc.xp;
          xpNeedShown = need;
          xpText.textContent = need > 0 && Number.isFinite(need) ? `${formatNumber(pc.xp)} / ${formatNumber(need)} XP` : 'MAX';
        }
      }
      updateSlots(p);
      updateStatuses(p);
      if (feed.lines.length) feed.update(dt, fadeLine, removeLine);
      if (xpTickLife > 0) {
        xpTickLife -= dt;
        if (xpTickLife <= 0) xpTick.classList.remove('ra-on');
      }
      if (!hintDone) updateHint(p, dt);

      const x = Math.round((bearingFromYaw(g.input.cameraYaw) + COMPASS_PAD_DEG) * COMPASS_PX_PER_DEG * 2) / 2;
      if (x !== compassShown) {
        compassShown = x;
        compassTrack.style.transform = `translateX(calc(var(--u) * ${-x}))`;
      }

      const focus = g.focus;
      if (focus) setPromptText(focus.prompt);
      if (!!focus !== promptShown) {
        promptShown = !!focus;
        prompt.hidden = !promptShown;
      }

      if (boss) {
        const bv = boss.vitals;
        if (boss.removed || !bv || bv.hp <= 0) {
          boss = null;
          bossEl.hidden = true;
        } else {
          const max = getStat(boss, 'maxHp');
          bossBar.set(bv.hp, max);
        }
      }

      slowTimer -= dt;
      if (slowTimer <= 0) {
        slowTimer = 0.25;
        updateSlow(g, p);
      }
      minimap.update(dt);
    },
  };
}
