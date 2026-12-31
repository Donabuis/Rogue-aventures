/**
 * Test support: a game whose townsfolk and places are small fakes, so quests are tested against the module
 * contracts and not against whatever those modules currently do. Only the quest system is ticked.
 */
import type { Entity } from '../../core/entity';
import { Game } from '../../core/game';
import type { System } from '../../core/system';
import { createCombat } from '../player/factory';
import type { DialogOption, DialogProvider, NpcApi } from '../npcs/types';
import { landPlaces } from '../world/structures';
import type { QuestApi, QuestInstance } from './types';

export interface QuestRig {
  game: Game;
  player: Entity;
  quests: System & QuestApi;
  reputation: Map<string, number>;
  cleared: Set<string>;
  /** Let `seconds` pass for the quest system alone. */
  tick(seconds?: number): void;
  npc(role: string, poiId: string): Entity;
  dialog(npc: Entity): DialogOption[];
  talk(npc: Entity): void;
  kill(creatureKey: string, at: { x: number; z: number }, killer?: Entity): void;
  clear(poiId: string): void;
  liberate(zoneId: string): void;
  main(): QuestInstance;
  count(event: 'quest:accepted' | 'quest:progress' | 'quest:ready' | 'quest:completed' | 'quest:abandoned'): number;
}

export function questRig(opts: { seed?: number; classKey?: string; game?: Game; spawn?: boolean } = {}): QuestRig {
  const game = opts.game ?? new Game({ seed: opts.seed ?? 1 });
  const quests = game.getSystem<System & QuestApi>('quests') as System & QuestApi;
  const providers: DialogProvider[] = [];
  const reputation = new Map<string, number>();
  const cleared = new Set<string>();
  const counts = new Map<string, number>();

  quests.dispose?.();
  const npcs: NpcApi = {
    ...game.npcs,
    addDialogProvider(p) {
      providers.push(p);
      return () => void providers.splice(providers.indexOf(p), 1);
    },
    find: () => undefined,
    nameOf: (npcId) => `Name-${npcId.split('/')[1]}`,
    idsAt: (poiId, role) =>
      (game.world.generator.poiDetail(poiId)?.markers ?? [])
        .filter((m) => m.type === 'npc' && (!role || m.key === role))
        .map((m, i) => `${poiId}/${m.key}${i}`),
    reputation: (_p, poiId) => reputation.get(poiId) ?? 0,
    addReputation: (_p, poiId, n) => void reputation.set(poiId, (reputation.get(poiId) ?? 0) + n),
  };
  game.npcs = npcs;
  game.places = { ...game.places, isCleared: (id) => cleared.has(id), isAttuned: () => false };
  quests.init?.();
  for (const e of ['quest:accepted', 'quest:progress', 'quest:ready', 'quest:completed', 'quest:abandoned'] as const) {
    game.events.on(e, () => void counts.set(e, (counts.get(e) ?? 0) + 1));
  }
  if (opts.spawn !== false) game.spawnPlayer({ name: 'Test', classKey: opts.classKey ?? 'vanguard' });

  const rig: QuestRig = {
    game, quests, reputation, cleared,
    get player(): Entity {
      return game.player as Entity;
    },
    tick(seconds = 0.6): void {
      quests.update(seconds);
    },
    npc(role, poiId): Entity {
      const m = game.world.generator.poiDetail(poiId)?.markers.find((k) => k.type === 'npc' && k.key === role);
      return game.entities.create('npc', role, { x: m?.x ?? 0, y: m?.y ?? 0, z: m?.z ?? 0 }, {
        npc: { role, poiId, npcId: npcs.idsAt(poiId, role)[0] ?? 'nobody', dialog: role, shop: null },
      });
    },
    dialog: (npc) => providers.flatMap((p) => p(npc, rig.player)),
    talk: (npc) => game.events.emit('npc:talk', { player: rig.player, npc }),
    kill(creatureKey, at, killer = rig.player): void {
      const entity = game.entities.create('creature', creatureKey, { x: at.x, y: 80, z: at.z }, {
        combat: createCombat('hostile'),
        creature: { level: 1, rank: 'normal', spawnId: null, ownerId: null, petXp: 0, petName: null, idleTime: 0 },
      });
      game.events.emit('combat:death', { entity, killer });
    },
    clear(poiId): void {
      game.flags[`cleared:${poiId}`] = 1;
      game.events.emit('place:cleared', { poiId, player: rig.player });
    },
    liberate(zoneId): void {
      const pc = rig.player.player;
      if (pc) pc.liberated[zoneId] = 1;
      game.events.emit('land:liberated', { zoneId, player: rig.player });
    },
    main(): QuestInstance {
      const q = quests.active(rig.player).find((a) => a.kind === 'main');
      if (!q) throw new Error('no main quest is active');
      return q;
    },
    count: (event) => counts.get(event) ?? 0,
  };
  return rig;
}

export const homeOf = (game: Game) => {
  const gen = game.world.generator;
  const spawn = gen.findSpawn();
  const zone = gen.zoneAt(spawn.x, spawn.z);
  const places = landPlaces(gen, zone);
  if (!places.settlement) throw new Error('the starting land has no settlement');
  return { zone, places, settlement: places.settlement };
};
