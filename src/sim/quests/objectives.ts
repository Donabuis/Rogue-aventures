/** How objectives move: `measure` reads what is true right now, `advance` counts what just happened. */
import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import { creatures } from '../../content';
import type { EquipSlot } from '../items/types';
import { type LandBook, inArea } from './land';
import type { ObjectiveSpec, ObjectiveType, QuestObjective } from './types';

/** Something that happened to a player, as objectives see it. 'state' asks for a fresh look at the given kinds of objective. */
export type QuestSignal =
  | { type: 'state'; kinds: readonly ObjectiveType[] | null }
  | { type: 'kill'; victim: Entity; zoneId: string }
  | { type: 'craft'; item: string; count: number; station: string }
  | { type: 'clear'; poiId: string; zoneId: string; place: string }
  | { type: 'attune'; poiId: string }
  | { type: 'talk'; npcId: string; role: string; poiId: string | null }
  | { type: 'tame'; creature: string }
  | { type: 'use'; kind: string; x: number; z: number }
  | { type: 'equip'; slot: EquipSlot }
  | { type: 'consume'; item: string };

export const clearedFlag = (poiId: string): string => `cleared:${poiId}`;

/** Current value of objectives that follow from state, or null for those that only count events. */
export function measure(spec: ObjectiveSpec, player: Entity, game: Game, book: LandBook): number | null {
  const pc = player.player;
  if (!pc) return null;
  switch (spec.type) {
    case 'collect': {
      let n = 0;
      for (const key of spec.items) n += game.items.count(player, key);
      return n;
    }
    case 'discover':
      return pc.discovered[spec.id] ? 1 : 0;
    case 'clear': {
      if (spec.fresh) return null;
      if (spec.poiId) return game.flags[clearedFlag(spec.poiId)] ? 1 : 0;
      const places = spec.zoneId ? book.land(spec.zoneId)?.places : undefined;
      if (!places) return null;
      const list = spec.place === 'dungeon' ? places.dungeons : spec.place === 'camp' ? places.minor.filter((p) => p.type === 'camp') : [...places.dungeons, ...places.minor];
      return list.reduce((n, p) => n + (game.flags[clearedFlag(p.id)] ? 1 : 0), 0);
    }
    case 'attune':
      return game.places.isAttuned(player, spec.poiId) ? 1 : 0;
    case 'liberate':
      return spec.zoneId ? (pc.liberated[spec.zoneId] ? 1 : 0) : Object.keys(pc.liberated).length;
    case 'level':
      return pc.level;
    case 'position':
      return inArea(spec.area, player.pos.x, player.pos.z) ? 1 : 0;
    case 'enter': {
      const zone = game.world.generator.zoneAt(player.pos.x, player.pos.z);
      return (spec.zoneId ? zone.id === spec.zoneId : zone.id !== spec.not && zone.biome !== 'ocean') ? 1 : 0;
    }
    case 'talk':
      // A settlement without anyone in that role must not strand the quest: being there is enough.
      return game.npcs.idsAt(spec.poiId, spec.role).length === 0 && inArea(spec.area, player.pos.x, player.pos.z) ? 1 : 0;
    case 'skill':
      return spec.node ? pc.skills[spec.node] ?? 0 : Object.values(pc.skills).some((rank) => rank > 0) ? 1 : 0;
    case 'any': {
      let best: number | null = null;
      for (const s of spec.of) {
        const m = measure(s, player, game, book);
        if (m !== null) best = Math.max(best ?? 0, Math.min(1, m));
      }
      return best;
    }
    default:
      return null;
  }
}

/** How far a signal moves an objective that counts events. */
export function advance(spec: ObjectiveSpec, s: QuestSignal): number {
  if (spec.type === 'any') return Math.min(1, Math.max(0, ...spec.of.map((o) => advance(o, s))));
  switch (s.type) {
    case 'kill': {
      if (spec.type !== 'kill') return 0;
      const def = creatures.find(s.victim.def);
      const { x, z } = s.victim.pos;
      if (spec.creature && spec.creature !== s.victim.def) return 0;
      if (spec.family && spec.family !== def?.family) return 0;
      if (spec.hostile && def?.temperament !== 'aggressive') return 0;
      if (spec.zoneId && spec.zoneId !== s.zoneId) return 0;
      if (spec.near && !inArea(spec.near, x, z)) return 0;
      return spec.outside && inArea(spec.outside, x, z) ? 0 : 1;
    }
    case 'craft':
      if (spec.type !== 'craft' || (spec.stations && !spec.stations.includes(s.station))) return 0;
      return spec.item ? (spec.item === s.item ? s.count : 0) : 1;
    case 'clear':
      if (spec.type !== 'clear') return 0;
      if (spec.poiId) return spec.poiId === s.poiId ? 1 : 0;
      return (!spec.zoneId || spec.zoneId === s.zoneId) && (!spec.place || spec.place === s.place) ? 1 : 0;
    case 'attune':
      return spec.type === 'attune' && spec.poiId === s.poiId ? 1 : 0;
    case 'talk':
      return spec.type === 'talk' && (spec.npcId === s.npcId || (spec.role === s.role && spec.poiId === s.poiId)) ? 1 : 0;
    case 'tame':
      return spec.type === 'tame' && (!spec.creature || spec.creature === s.creature) ? 1 : 0;
    case 'use':
      if (spec.type === 'attune') return s.kind === 'waystone' && inArea(spec.area, s.x, s.z) ? 1 : 0;
      return spec.type === 'use' && spec.kind === s.kind && (!spec.area || inArea(spec.area, s.x, s.z)) ? 1 : 0;
    case 'equip':
      return spec.type === 'equip' && (!spec.slot || spec.slot === s.slot) ? 1 : 0;
    case 'consume':
      return spec.type === 'consume' && (!spec.item || spec.item === s.item) ? 1 : 0;
    default:
      return 0;
  }
}

/** Objectives whose progress is what the player holds right now, so it can also fall. */
const isHolding = (spec: ObjectiveSpec): boolean => spec.type === 'collect' && spec.consume === true;

const concerns = (spec: ObjectiveSpec, kinds: readonly ObjectiveType[]): boolean =>
  spec.type === 'any' ? spec.of.some((s) => concerns(s, kinds)) : kinds.includes(spec.type);

/** Apply a signal to one objective. Returns whether its progress changed. */
export function applySignal(o: QuestObjective, s: QuestSignal, player: Entity, game: Game, book: LandBook): boolean {
  const before = o.progress;
  if (s.type === 'state') {
    if ((s.kinds && !concerns(o.spec, s.kinds)) || (o.progress >= o.goal && !isHolding(o.spec))) return false;
    const value = measure(o.spec, player, game, book);
    if (value === null) return false;
    o.progress = Math.min(o.goal, isHolding(o.spec) ? value : Math.max(before, value));
  } else if (before < o.goal) {
    o.progress = Math.min(o.goal, before + advance(o.spec, s));
  }
  return o.progress !== before;
}

export const isDone = (o: QuestObjective): boolean => o.progress >= o.goal;
