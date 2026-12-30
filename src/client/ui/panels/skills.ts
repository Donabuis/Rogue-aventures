/**
 * Skills window: class header (level, XP, mastery, world tier), unspent points, the loadout editor and the
 * active class's skill tree. A click spends a point at once; a respec takes every point back.
 */
import type { Entity } from '../../../core/entity';
import type { Game } from '../../../core/game';
import { abilities, classes } from '../../../content';
import { MAX_WORLD_TIER, WORLD_TIER_LEVELS } from '../../../sim/balance';
import { MASTERY_BONUS_PER_STEP, ULTIMATE_BRANCH, ULTIMATE_LEVEL, ULTIMATE_SLOT } from '../../../sim/progression';
import type { ClassDef, PlayerComponent, SkillNodeDef } from '../../../sim/progression/types';
import type { UiContext } from '../context';
import { classBinding, h, icon, setIcon, textBinding } from '../dom';
import { abilityFallbackName, cssColor, formatNumber, keyLabel, quantize, titleCase } from '../format';
import { attachTooltip, hideTooltip } from '../tooltip';
import type { PanelContext, PanelDef } from '../types';
import { abilityCostLine, abilityInfoNode } from './ability-info';
import { confirmDialog, emptyNote, smallButton } from './common';
import {
  type BranchLayout, type NodeState, canSpend, layoutTree, nodeState, rankEffect, requirementLines, taughtAbility, unavailableReason,
} from './skill-tree';

const SVG_NS = 'http://www.w3.org/2000/svg';
const LOADOUT_ACTIONS = ['ability1', 'ability2', 'ability3', 'ultimate'];
const STATE_LABELS: Record<NodeState, string> = { locked: 'Locked', available: 'Available', owned: 'Learned', maxed: 'Mastered' };
const LOCKED_COLOR = '#5a6683';

interface NodeView {
  node: SkillNodeDef;
  el: HTMLButtonElement;
  iconEl: HTMLElement;
  setRank(v: string): void;
  state: NodeState | null;
  setCan(on: boolean): void;
  setSelected(on: boolean): void;
}

export function skillsPanel(ui: UiContext): PanelDef {
  let subs: Array<() => void> = [];
  let dirty = false;
  let redraw: (() => void) | null = null;

  function cleanup(): void {
    for (const off of subs) off();
    subs = [];
    redraw = null;
  }

  function build(container: HTMLElement, game: Game, player: Entity, pc: PlayerComponent, cls: ClassDef): void {
    const progression = game.progression;
    const classColor = cssColor(cls.color);
    const nameOf = (key: string): string => cls.skillTree.find((n) => n.key === key)?.name ?? titleCase(key);
    const abilityName = (key: string): string => abilities.find(key)?.name ?? abilityFallbackName(key, cls.key);
    let selectedKey: string | null = null;
    let lastPointer = 'mouse';
    let editingSlot: number | null = null;

    // --- header ---------------------------------------------------------------------------------------
    const levelEl = h('span', 'ra-sk-level');
    const setLevel = textBinding(levelEl);
    const xpFill = h('div', 'ra-bar-fill');
    const xpLabel = h('span', 'ra-bar-label');
    const setXpLabel = textBinding(xpLabel);
    let xpScale = -1;
    const masteryEl = h('span', 'ra-sk-masteryvalue');
    const setMastery = textBinding(masteryEl);
    const mastery = h('div', 'ra-sk-mastery', icon('crown', '#ecbb4c', 18), h('span', 'ra-sk-masterylabel', 'Mastery'), masteryEl);
    mastery.tabIndex = 0;
    attachTooltip(mastery, () => {
      const m = progression.masteryBreakdown(player);
      const bonus = Math.round(m.bonusSteps * MASTERY_BONUS_PER_STEP * 100);
      return h('div', 'ra-tooltip-body',
        h('div', 'ra-tooltip-title', `Mastery ${m.total}`),
        h('div', 'ra-tooltip-text', 'Everything you have achieved with every class, counted together.'),
        h('div', 'ra-iteminfo-stats',
          h('div', 'ra-iteminfo-stat', h('span', null, 'Class levels'), h('span', null, String(m.classLevels))),
          h('div', 'ra-iteminfo-stat', h('span', null, `Bestiary (${m.bestiaryEntries} creatures)`), h('span', null, String(m.bestiary))),
          h('div', 'ra-iteminfo-stat', h('span', null, `Discoveries (${m.discoveredPois} places)`), h('span', null, String(m.discoveries))),
          h('div', 'ra-iteminfo-stat', h('span', null, 'Lands freed'), h('span', null, String(m.liberated)))),
        h('div', 'ra-tooltip-note', `Bonus: +${bonus}% power and max health. Next step at ${m.nextBonusAt} mastery.`));
    });

    const tierButtons: HTMLButtonElement[] = [];
    const tierRow = h('div', 'ra-segment ra-sk-tiers');
    const tierNote = h('p', 'ra-note ra-sk-tiernote');
    const setTierNote = textBinding(tierNote);
    for (let t = 0; t <= MAX_WORLD_TIER; t++) {
      const b = h('button', 'ra-segment-btn', String(t));
      b.type = 'button';
      b.dataset.tier = String(t);
      b.addEventListener('click', () => {
        if (progression.setWorldTier(player, t)) ui.sfx('ui_click');
        else ui.sfx('ui_error');
        draw();
      });
      attachTooltip(b, () => (t > pc.maxWorldTier
        ? `World tier ${t} is still sealed. Higher tiers open as your deeds grow.`
        : t === 0 ? 'The world as it is: every land at its own level.' : `Enemies are ${t * WORLD_TIER_LEVELS} levels stronger and their spoils are better.`));
      tierButtons.push(b);
      tierRow.append(b);
    }

    const head = h('div', 'ra-sk-head',
      h('div', 'ra-sk-class', icon(cls.icon, cls.color, 40),
        h('div', 'ra-sk-classtext', h('div', 'ra-sk-classname', cls.name), levelEl),
        h('div', 'ra-sk-xpwrap', h('div', 'ra-bar ra-sk-xp', xpFill, xpLabel), mastery)),
      h('div', 'ra-sk-world', h('div', 'ra-sk-worldrow', h('span', 'ra-heading', 'World tier'), tierRow), tierNote));
    head.style.setProperty('--ra-class', classColor);

    // --- points and respec ----------------------------------------------------------------------------
    const pointsNum = h('span', 'ra-sk-pointsnum');
    const setPoints = textBinding(pointsNum);
    const pointsLabel = h('span', 'ra-sk-pointslabel');
    const setPointsLabel = textBinding(pointsLabel);
    const points = h('div', 'ra-sk-points', pointsNum, pointsLabel);
    const setHasPoints = classBinding(points, 'ra-on');
    const respec = smallButton('Respec', () => {
      ui.sfx('ui_click');
      const spent = Object.values(pc.skills).reduce((a, b) => a + b, 0);
      confirmDialog(ui, container, {
        title: 'Take back every skill point?',
        text: `All ${spent} spent point${spent === 1 ? '' : 's'} of your ${cls.name} return to you, and abilities you no longer know leave your action bar. Nothing else is lost.`,
        confirm: 'Respec', danger: true,
        onConfirm: () => {
          progression.respec(player);
          ui.sfx('unlock');
          ui.api.toast('Skill points refunded', 'good');
          draw();
        },
      });
    }, { icon: 'dice', title: 'Refund all skill points of this class' });
    respec.dataset.act = 'respec';

    // --- loadout --------------------------------------------------------------------------------------
    const loadoutSlots: Array<{ el: HTMLButtonElement; iconEl: HTMLElement; setName(v: string): void; setKey(v: string): void; shown: string | null }> = [];
    const loadoutRow = h('div', 'ra-sk-loadout');
    const chooser = h('div', 'ra-sk-chooser');
    chooser.hidden = true;
    for (let slot = 0; slot < LOADOUT_ACTIONS.length; slot++) {
      const iconEl = h('span', 'ra-sk-slot-icon');
      const nameEl = h('span', 'ra-sk-slot-name');
      const keyEl = h('span', 'ra-key');
      const el = h('button', `ra-sk-slot${slot === ULTIMATE_SLOT ? ' ra-sk-slot-ult' : ''}`, h('span', 'ra-sk-slot-box', iconEl, keyEl), nameEl);
      el.type = 'button';
      el.dataset.loadout = String(slot);
      el.addEventListener('click', () => {
        ui.sfx('ui_click');
        editingSlot = editingSlot === slot ? null : slot;
        drawChooser();
      });
      attachTooltip(el, () => {
        const def = abilities.find(pc.loadout[slot]);
        return def ? abilityInfoNode(def, 'Click to change') : slot === ULTIMATE_SLOT ? 'Ultimate slot. Click to choose.' : `Ability slot ${slot + 1}. Click to choose.`;
      });
      loadoutSlots.push({ el, iconEl, setName: textBinding(nameEl), setKey: textBinding(keyEl), shown: null });
      loadoutRow.append(el);
    }

    function drawChooser(): void {
      for (let i = 0; i < loadoutSlots.length; i++) (loadoutSlots[i] as { el: HTMLElement }).el.classList.toggle('ra-selected', i === editingSlot);
      if (editingSlot === null) {
        chooser.hidden = true;
        chooser.replaceChildren();
        return;
      }
      const slot = editingSlot;
      const choices = progression.loadoutChoices(player, slot);
      const list = h('div', 'ra-sk-choices');
      const pick = (key: string | null): void => {
        if (progression.setLoadout(player, slot, key)) ui.sfx('ui_equip');
        else ui.sfx('ui_error');
        editingSlot = null;
        hideTooltip();
        draw();
      };
      for (const key of choices) {
        const def = abilities.find(key);
        const current = pc.loadout[slot] === key;
        const b = h('button', `ra-sk-choice${current ? ' ra-selected' : ''}`, icon(def?.icon ?? 'star', cls.color, 30),
          h('span', 'ra-sk-choicetext', h('span', 'ra-sk-choicename', def?.name ?? abilityName(key)), h('span', 'ra-sk-choicecost', def ? abilityCostLine(def) : '')));
        b.type = 'button';
        b.dataset.choice = key;
        b.addEventListener('click', () => pick(key));
        if (def) attachTooltip(b, () => abilityInfoNode(def, pc.loadout.includes(key) && !current ? 'Already on your bar: the two slots trade places.' : undefined));
        list.append(b);
      }
      const title = slot === ULTIMATE_SLOT ? 'Choose your ultimate' : `Choose ability ${slot + 1}`;
      const empty = slot === ULTIMATE_SLOT
        ? `No ultimate learned yet. It waits in the tree at level ${ULTIMATE_LEVEL}.`
        : 'No abilities learned for this slot yet. Ability nodes in the tree teach them.';
      const clear = pc.loadout[slot] ? smallButton('Leave empty', () => pick(null), { variant: 'ghost' }) : null;
      chooser.replaceChildren(h('div', 'ra-sk-chooserhead', h('span', 'ra-heading', title), clear), choices.length ? list : h('p', 'ra-note', empty));
      chooser.hidden = false;
    }

    // --- tree -----------------------------------------------------------------------------------------
    const layout = layoutTree(cls.skillTree, ULTIMATE_BRANCH);
    const views = new Map<string, NodeView>();
    const linkEls: Array<{ from: string; setOn(on: boolean): void }> = [];

    function nodeInfo(node: SkillNodeDef, withHint: boolean): HTMLElement {
      const rank = pc.skills[node.key] ?? 0;
      const state = nodeState(node, pc);
      const root = h('div', 'ra-tooltip-body ra-sk-info',
        h('div', 'ra-sk-infohead', h('span', 'ra-tooltip-title', node.name), h('span', `ra-sk-infostate ra-sk-is-${state}`, `${STATE_LABELS[state]} · ${rank}/${node.maxRank}`)),
        h('div', 'ra-tooltip-text', node.description));
      const now = rankEffect(node, rank, abilityName);
      const next = rank < node.maxRank ? rankEffect(node, rank + 1, abilityName) : '';
      if (now) root.append(h('div', 'ra-sk-effect', h('span', 'ra-sk-effectlabel', 'Now'), now));
      if (next) root.append(h('div', 'ra-sk-effect ra-sk-next', h('span', 'ra-sk-effectlabel', rank ? 'Next rank' : 'Rank 1'), next));
      const taught = abilities.find(taughtAbility(node));
      if (taught) root.append(h('div', 'ra-ability-cost', `${taught.name}: ${abilityCostLine(taught)}`));
      const reqs = requirementLines(node, pc, nameOf);
      if (reqs.length) {
        const row = h('div', 'ra-sk-reqs', h('span', 'ra-sk-effectlabel', 'Requires'));
        for (const r of reqs) row.append(h('span', r.met ? 'ra-sk-req ra-met' : 'ra-sk-req', r.text));
        root.append(row);
      }
      const reason = unavailableReason(node, pc, nameOf);
      if (reason && state !== 'maxed') root.append(h('div', 'ra-iteminfo-blocker', reason));
      else if (!reason && withHint) root.append(h('div', 'ra-tooltip-note', 'Click to spend 1 skill point.'));
      return root;
    }

    function spend(node: SkillNodeDef): void {
      if (progression.unlockSkill(player, node.key)) {
        ui.sfx('unlock');
      } else {
        ui.sfx('ui_error');
        const reason = unavailableReason(node, pc, nameOf);
        if (reason) ui.api.toast(reason, 'warn');
      }
      hideTooltip();
      draw();
    }

    function branchEl(branch: BranchLayout, className: string): HTMLElement {
      const field = h('div', 'ra-sk-field');
      field.style.setProperty('--cols', String(branch.cols));
      field.style.setProperty('--rows', String(branch.rows));
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'ra-sk-lines');
      svg.setAttribute('viewBox', `0 0 ${branch.cols} ${branch.rows}`);
      svg.setAttribute('preserveAspectRatio', 'none');
      for (const link of branch.links) {
        const line = document.createElementNS(SVG_NS, 'line');
        line.setAttribute('x1', String(link.x1));
        line.setAttribute('y1', String(link.y1));
        line.setAttribute('x2', String(link.x2));
        line.setAttribute('y2', String(link.y2));
        line.setAttribute('vector-effect', 'non-scaling-stroke');
        svg.append(line);
        linkEls.push({ from: link.from, setOn: classBinding(line, 'ra-on') });
      }
      field.append(svg);
      for (const placed of branch.nodes) {
        const node = placed.node;
        const iconEl = h('span', 'ra-sk-nodeicon');
        const rankEl = h('span', 'ra-sk-rank');
        const el = h('button', 'ra-sk-node', iconEl, rankEl);
        el.type = 'button';
        el.dataset.node = node.key;
        el.setAttribute('aria-label', node.name);
        el.style.left = `${(placed.x / branch.cols) * 100}%`;
        el.style.top = `${(placed.y / branch.rows) * 100}%`;
        el.addEventListener('pointerdown', (ev) => {
          lastPointer = ev.pointerType;
        });
        el.addEventListener('click', () => {
          // A finger cannot hover, so the first tap shows the node and the second one learns it.
          const preview = lastPointer !== 'mouse' && selectedKey !== node.key;
          selectedKey = node.key;
          if (preview) {
            ui.sfx('ui_click');
            draw();
          } else spend(node);
        });
        attachTooltip(el, () => nodeInfo(node, true));
        views.set(node.key, {
          node, el, iconEl, setRank: textBinding(rankEl), state: null, setCan: classBinding(el, 'ra-can'), setSelected: classBinding(el, 'ra-selected'),
        });
        field.append(el);
      }
      return h('div', `ra-sk-branch ${className}`, h('div', 'ra-sk-branchname', branch.name), field);
    }

    const tree = h('div', 'ra-sk-tree');
    for (const branch of layout.branches) tree.append(branchEl(branch, ''));
    if (layout.ultimate) tree.append(branchEl(layout.ultimate, 'ra-sk-ultimate'));

    const detail = h('div', 'ra-sk-detail');
    let detailShown = '';

    function drawDetail(): void {
      const view = selectedKey ? views.get(selectedKey) : undefined;
      const sig = view ? `${view.node.key}|${pc.skills[view.node.key] ?? 0}|${pc.skillPoints}|${pc.level}` : 'none';
      if (sig === detailShown) return;
      detailShown = sig;
      if (!view) {
        detail.replaceChildren(h('p', 'ra-note', 'Click a node to spend a skill point on it. Spent points can always be taken back with a respec.'));
        return;
      }
      const node = view.node;
      const rank = pc.skills[node.key] ?? 0;
      if (rank >= node.maxRank) {
        detail.replaceChildren(nodeInfo(node, false));
        return;
      }
      const learn = smallButton(rank > 0 ? 'Learn next rank' : 'Learn', () => spend(node), { variant: 'primary', icon: 'star' });
      learn.dataset.act = 'learn';
      learn.disabled = !canSpend(node, pc);
      detail.replaceChildren(nodeInfo(node, false), h('div', 'ra-inv-actions', learn));
    }

    function draw(): void {
      const need = progression.xpToNext(pc.level);
      const capped = !(need > 0) || !Number.isFinite(need);
      setLevel(`Level ${pc.level}`);
      const scale = capped ? 1 : quantize(pc.xp / need, 400);
      if (scale !== xpScale) {
        xpScale = scale;
        xpFill.style.transform = `scaleX(${scale})`;
      }
      setXpLabel(capped ? 'Highest level reached' : `${formatNumber(pc.xp)} / ${formatNumber(need)} XP`);
      setMastery(String(progression.mastery(player)));

      for (let t = 0; t < tierButtons.length; t++) {
        const b = tierButtons[t] as HTMLButtonElement;
        b.classList.toggle('ra-selected', t === pc.worldTier);
        b.classList.toggle('ra-sk-sealed', t > pc.maxWorldTier);
        b.setAttribute('aria-disabled', String(t > pc.maxWorldTier));
      }
      setTierNote(pc.worldTier === 0
        ? `Each tier makes every enemy ${WORLD_TIER_LEVELS} levels stronger and improves what they drop.${pc.maxWorldTier === 0 ? ' Higher tiers are still sealed.' : ''}`
        : `Tier ${pc.worldTier}: enemies are ${pc.worldTier * WORLD_TIER_LEVELS} levels stronger and their spoils are better. Your own progress never changes.`);

      setPoints(String(pc.skillPoints));
      setPointsLabel(pc.skillPoints === 1 ? 'skill point to spend' : 'skill points to spend');
      setHasPoints(pc.skillPoints > 0);
      let spent = 0;
      for (const key in pc.skills) spent += pc.skills[key] ?? 0;
      respec.disabled = spent === 0;

      for (let slot = 0; slot < loadoutSlots.length; slot++) {
        const view = loadoutSlots[slot] as (typeof loadoutSlots)[number];
        const key = pc.loadout[slot] ?? '';
        const code = ui.client.input.bindingsFor(LOADOUT_ACTIONS[slot] as string)[0];
        view.setKey(code ? keyLabel(code) : '');
        if (view.shown === key) continue;
        view.shown = key;
        const def = abilities.find(key);
        if (key) setIcon(view.iconEl, def?.icon ?? 'star', cls.color);
        else view.iconEl.replaceChildren();
        view.el.classList.toggle('ra-empty', !key);
        view.setName(key ? def?.name ?? abilityName(key) : slot === ULTIMATE_SLOT ? 'Ultimate' : 'Empty');
      }
      drawChooser();

      for (const view of views.values()) {
        const node = view.node;
        const state = nodeState(node, pc);
        if (state !== view.state) {
          if (view.state) view.el.classList.remove(`ra-sk-${view.state}`);
          view.el.classList.add(`ra-sk-${state}`);
          view.state = state;
          setIcon(view.iconEl, node.icon, state === 'locked' ? LOCKED_COLOR : cls.color);
        }
        view.setRank(`${pc.skills[node.key] ?? 0}/${node.maxRank}`);
        view.setCan(canSpend(node, pc));
        view.setSelected(node.key === selectedKey);
      }
      for (const link of linkEls) link.setOn((pc.skills[link.from] ?? 0) > 0);
      drawDetail();
    }

    container.append(h('div', 'ra-skills', head,
      h('div', 'ra-sk-mid', h('div', 'ra-sk-bar', points, respec), h('div', 'ra-sk-loadoutwrap', h('h3', 'ra-heading', 'Action bar'), loadoutRow)),
      chooser, tree, detail));
    container.style.setProperty('--ra-class', classColor);
    redraw = draw;
    draw();
  }

  return {
    id: 'skills',
    title: 'Skills',
    icon: 'star',
    hotkey: 'KeyK',
    blocking: true,
    width: 'wide',
    render(container: HTMLElement, ctx: PanelContext): void {
      cleanup();
      const game = ctx.game;
      const player = game?.player;
      const pc = player?.player;
      const cls = classes.find(pc?.classKey);
      if (!game || !player || !pc || !cls) {
        container.append(emptyNote('No character is in the world.'));
        return;
      }
      const mark = (ev: { player: Entity }): void => {
        if (ev.player === player) dirty = true;
      };
      subs = [
        game.events.on('player:skill', mark),
        game.events.on('player:respec', mark),
        game.events.on('player:levelUp', mark),
        game.events.on('player:xp', mark),
        game.events.on('player:worldTier', mark),
        // Another class has another tree: build the window again.
        game.events.on('player:classChanged', (ev) => {
          if (ev.player === player) ctx.rerender();
        }),
      ];
      dirty = false;
      ctx.setTitle(`Skills · ${cls.name}`);
      build(container, game, player, pc, cls);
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
