/** The travel window: every waystone the player is attuned to, grouped by land. */
import type { Entity } from '../../../../core/entity';
import type { Game } from '../../../../core/game';
import type { Poi, ZoneInfo } from '../../../../sim/world/types';
import { biomes } from '../../../../content';
import { h, icon } from '../../dom';
import { cssColor, formatNumber, levelTone, titleCase } from '../../format';
import { POI_ICONS } from '../../minimap';
import type { PanelContext, PanelDef } from '../../types';
import { emptyNote, smallButton } from '../common';
import { type WaystoneRow, groupWaystones } from './data';

/** Head line of a land in the places windows: name, biome and level. */
export function landHead(game: Game, player: Entity, zone: ZoneInfo, extra?: string): HTMLElement {
  const level = game.progression.effectiveZoneLevel(zone.level, player);
  const tone = h('span', 'ra-tone', `Level ${level}`);
  tone.style.setProperty('--tone', `var(--ra-tone-${levelTone(level, player.player?.level ?? 1)})`);
  const biome = biomes.find(zone.biome);
  const freed = player.player?.liberated[zone.id] === 1;
  return h('div', 'ra-jr-landhead', icon(freed ? 'torch' : 'flag', freed ? '#ffd24a' : cssColor(biome?.mapColor ?? 0xf0e4c8), 22),
    h('span', 'ra-jr-name', zone.name), h('span', 'ra-jr-meta', `${biome?.name ?? titleCase(zone.biome)} · `, tone, extra ? ` · ${extra}` : ''));
}

export function travelPanel(): PanelDef {
  let shownBlocker: string | null = null;

  /** What stops every journey right now, whatever its destination. */
  function commonBlocker(game: Game, player: Entity, rows: readonly Poi[]): string | null {
    const any = rows[0];
    return any ? game.places.travelBlocker(player, any.id) : null;
  }

  function row(ctx: PanelContext, game: Game, player: Entity, r: WaystoneRow, blocked: boolean): HTMLElement {
    const { poi } = r;
    const [iconId, color] = POI_ICONS[poi.type];
    const where = r.here ? 'You are here' : `${formatNumber(r.distance)} m ${r.direction}`;
    let act: HTMLElement;
    if (r.here) act = h('span', 'ra-pl-here', icon('check', '#74d268', 14), 'Here');
    else {
      const b = smallButton('Travel', () => {
        ctx.close();
        game.places.beginTravel(player, poi.id);
      }, { variant: 'primary', icon: 'waystone' });
      b.disabled = blocked;
      act = b;
    }
    const el = h('div', `ra-pl-row${r.here ? ' ra-pl-current' : ''}`, icon(iconId, color, 26),
      h('div', 'ra-pl-rowtext', h('div', 'ra-pl-rowname', poi.name), h('div', 'ra-note', `${titleCase(poi.type)} · ${where}`)), act);
    el.dataset.poi = poi.id;
    return el;
  }

  return {
    id: 'travel',
    title: 'Waystones',
    icon: 'waystone',
    blocking: true,
    render(container: HTMLElement, ctx: PanelContext): void {
      const { game } = ctx;
      const player = game?.player;
      if (!game || !player) {
        container.append(emptyNote('No character is in the world.'));
        return;
      }
      const targets = game.places.travelTargets(player);
      const at = game.places.waystoneAt(player);
      const here = at && game.places.isAttuned(player, at.id) ? at : null;
      const gen = game.world.generator;
      shownBlocker = commonBlocker(game, player, targets);
      const list = h('div', 'ra-pl-lands');
      for (const land of groupWaystones(here ? [here, ...targets] : targets, player.pos, here?.id ?? null, (id) => gen.zoneById(id))) {
        const box = h('div', 'ra-jr-land', landHead(game, player, land.zone));
        for (const r of land.rows) box.append(row(ctx, game, player, r, shownBlocker !== null));
        list.append(box);
      }
      container.append(h('p', 'ra-note', 'A waystone remembers every hand that has touched it, and opens the way to all the others.'));
      if (shownBlocker) container.append(h('p', 'ra-pl-blocked', icon('alert', '#f2bd3e', 16), shownBlocker));
      container.append(list);
      if (!targets.length) container.append(emptyNote('This is the only waystone you know. Touch others in your travels and you can return to them from here.'));
    },
    update(_dt, ctx): void {
      const { game } = ctx;
      const player = game?.player;
      if (!game || !player) return;
      // The window stays open while the world moves on: a fight that starts or ends changes what the buttons can do.
      if (commonBlocker(game, player, game.places.travelTargets(player)) !== shownBlocker) ctx.rerender();
    },
  };
}
