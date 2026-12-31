import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import { distXZ } from '../../core/math';
import type { System } from '../../core/system';
import { B } from '../../content/blocks';
import { STATUS_BLESSING, blessPlayer } from './blessing';
import { type Fight, createDirector } from './director';
import { elderLine } from './elder';
import { applyGliderTier, drawBoons, grantGear, grantLadder, grantVictoryXp } from './rewards';
import { fullName, wardenForBiome, wardenInfo } from './roster';
import type { StatMod } from '../stats/types';
import { type LandPlaces, landPlaces } from '../world/structures';
import type { Poi } from '../world/types';
import type { AltarState, BoonOffer, UnlockNote, WardenApi, WardenKnowledge, WardenPreview } from './types';

/** How close to the altar the player must stand to call its Warden. */
const SUMMON_RANGE = 14;
/** The beacon stands on its dais within this distance of the altar, and at most this far below or above it. */
const BEACON_REACH = 22;
const BEACON_DEPTH = 8;

interface WardenSave {
  /** Zone id -> world tier at which its Warden last fell. */
  beaten: Record<string, number>;
  /** Zone id -> how many times its Warden has fallen. */
  victories: Record<string, number>;
  /** Zone id -> game day of the last beacon blessing. */
  blessed: Record<string, number>;
  /** Boon choices still to be made, oldest first. */
  offers: BoonOffer[];
  /** Zones whose altar has been announced as awake. */
  woken: Record<string, 1>;
}

const freshSave = (): WardenSave => ({ beaten: {}, victories: {}, blessed: {}, offers: [], woken: {} });
const seenFlag = (key: string): string => `warden:seen:${key}`;
const beatenFlag = (key: string): string => `warden:beaten:${key}`;

/** Extra strength of an echo per world tier, on top of the levels the tier adds. */
const echoMods = (tier: number): StatMod[] => [
  { stat: 'maxHp', pct: 0.1 + 0.05 * tier }, { stat: 'power', pct: 0.05 + 0.05 * tier }, { stat: 'haste', add: 0.04 * tier },
];

/**
 * Wardens: the boss of each land. This system owns the altars and beacons of the lairs, runs the one
 * fight that can be in progress (see director.ts), and pays out what freeing a land is worth.
 */
export function createWardenSystem(game: Game): System & WardenApi {
  const { events, world } = game;
  const gen = world.generator;
  const places = new Map<string, LandPlaces | null>();
  const unsubscribe: Array<() => void> = [];
  let saved = freshSave();
  /** World tier at which the running fight was called: that is the tier it counts for, whatever the player selects meanwhile. */
  let calledAt = 0;

  const toast = (text: string, kind: 'info' | 'good' | 'warn' | 'bad' = 'info', icon = 'skull'): void => events.emit('ui:toast', { text, kind, icon });

  const director = createDirector(game, (fight, reason) => {
    toast(reason === 'died' ? `${fight.info.name} returns to its altar. It will be there when you are ready.` : `${fight.info.name} settles. The altar waits.`, 'warn');
    events.emit('warden:reset', { zoneId: fight.zoneId, wardenKey: fight.info.key, reason });
  });

  // ---------------------------------------------------------------- lands

  function placesOf(zoneId: string): LandPlaces | null {
    let found = places.get(zoneId);
    if (found === undefined) {
      const zone = gen.zoneById(zoneId);
      found = zone ? landPlaces(gen, zone) : null;
      places.set(zoneId, found);
    }
    return found;
  }

  /** The lair a block belongs to. Its land is the one the place was planned for, wherever the zone border runs. */
  function lairAt(x: number, z: number): Poi | undefined {
    return gen.poisInArea(x - BEACON_REACH, z - BEACON_REACH, x + BEACON_REACH, z + BEACON_REACH).find((p) => p.type === 'boss_lair');
  }

  const infoFor = (zoneId: string) => {
    const zone = gen.zoneById(zoneId);
    return zone && wardenForBiome(zone.biome);
  };
  const tierOf = (): number => game.player?.player?.worldTier ?? 0;
  const isLiberated = (zoneId: string): boolean => !!game.player?.player?.liberated[zoneId] || !!game.flags[`liberated:${zoneId}`];

  function altarState(zoneId: string): AltarState {
    const land = placesOf(zoneId);
    if (!land?.lair || !infoFor(zoneId)) return 'none';
    if (director.fight) return 'active';
    if (isLiberated(zoneId)) return tierOf() > (saved.beaten[zoneId] ?? 0) ? 'echo' : 'liberated';
    return land.dungeons.some((d) => game.flags[`cleared:${d.id}`]) ? 'awake' : 'dormant';
  }

  function preview(zoneId: string): WardenPreview | null {
    const info = infoFor(zoneId);
    const lair = placesOf(zoneId)?.lair;
    if (!info || !lair) return null;
    return {
      zoneId, wardenKey: info.key, name: info.name, title: info.title, description: info.description,
      level: game.progression.effectiveZoneLevel(lair.level, game.player), echo: isLiberated(zoneId),
    };
  }

  /** Tell the player why the altar stays quiet. */
  function refuse(zoneId: string, state: AltarState): void {
    const name = infoFor(zoneId)?.name ?? 'The Warden';
    if (state === 'active') toast('A Warden already walks. Finish what you started.', 'warn');
    else if (state === 'liberated') toast(`${name} has fallen and this land is free. Only a higher world tier could stir its echo.`, 'info', 'torch');
    else if (state === 'dormant') {
      const land = placesOf(zoneId);
      const names = (land?.dungeons ?? []).map((d) => d.name).join(' or ');
      toast(`The altar is cold. Clear a dungeon of this land to wake it${names ? `: ${names}` : ''}.`, 'warn');
    }
    events.emit('sfx', { name: 'error' });
  }

  function summon(zoneId: string): boolean {
    const player = game.player;
    const pc = player?.player;
    if (!player || !pc || !player.vitals || player.vitals.hp <= 0) return false;
    const state = altarState(zoneId);
    if (state !== 'awake' && state !== 'echo') {
      if (state !== 'none') refuse(zoneId, state);
      return false;
    }
    const info = infoFor(zoneId);
    const view = preview(zoneId);
    const lair = placesOf(zoneId)?.lair;
    const marker = lair && gen.poiDetail(lair.id)?.markers.find((m) => m.type === 'boss');
    if (!info || !view || !marker) return false;
    const altar = { x: marker.x, y: marker.y, z: marker.z };
    if (distXZ(player.pos, altar) > SUMMON_RANGE || !world.isLoaded(altar.x, altar.z)) {
      toast('Stand at the altar to call its Warden.', 'warn');
      return false;
    }
    const fight = director.begin(info, { zoneId, altar }, player, view.level, state === 'echo' ? echoMods(tierOf()) : null);
    if (!fight) return false;
    calledAt = tierOf();
    pc.flags[seenFlag(info.key)] = 1;
    events.emit('warden:summoned', { zoneId, warden: fight.warden, player });
    return true;
  }

  // ---------------------------------------------------------------- victory

  /** Light the cold beacon next to a point. False when there is none to light. */
  function relight(x: number, y: number, z: number, by: Entity): boolean {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const z0 = Math.floor(z);
    for (let dy = -BEACON_DEPTH; dy <= BEACON_DEPTH; dy++) {
      for (let dz = -BEACON_REACH; dz <= BEACON_REACH; dz++) {
        for (let dx = -BEACON_REACH; dx <= BEACON_REACH; dx++) {
          if (world.getBlock(x0 + dx, y0 + dy, z0 + dz) !== B.BEACON_UNLIT) continue;
          world.setBlock(x0 + dx, y0 + dy, z0 + dz, B.BEACON, { by: by.id });
          const pos = { x: x0 + dx + 0.5, y: y0 + dy + 1, z: z0 + dz + 0.5 };
          events.emit('vfx', { name: 'levelup', pos, scale: 2.5, radius: 4 });
          events.emit('vfx', { name: 'radiant_burst', pos, radius: 6, scale: 2, color: 0xffd24a });
          events.emit('vfx', { name: 'beam', pos, dir: { x: 0, y: 1, z: 0 }, length: 40, duration: 2.5, color: 0xffd24a, scale: 3 });
          return true;
        }
      }
    }
    return false;
  }

  function win(fight: Fight, player: Entity): void {
    const pc = player.player;
    if (!pc) return;
    const { info, zoneId, altar } = fight;
    const level = fight.warden.creature?.level ?? 1;
    const first = !isLiberated(zoneId);
    saved.beaten[zoneId] = Math.max(saved.beaten[zoneId] ?? 0, calledAt);
    saved.victories[zoneId] = (saved.victories[zoneId] ?? 0) + 1;
    pc.flags[beatenFlag(info.key)] = (pc.flags[beatenFlag(info.key)] ?? 0) + 1;

    events.emit('sfx', { name: 'boss_defeat', pos: { ...fight.warden.pos } });
    events.emit('vfx', { name: 'radiant_burst', pos: { ...fight.warden.pos }, radius: 7, scale: 2, color: info.color });
    events.emit('warden:defeated', { zoneId, wardenKey: info.key, player });
    grantGear(game, player, level);

    if (first) {
      pc.liberated[zoneId] = 1;
      game.flags[`liberated:${zoneId}`] = 1;
      relight(altar.x, altar.y, altar.z, player);
      const land = gen.zoneById(zoneId)?.name ?? 'The land';
      events.emit('ui:banner', { title: `${land} is free`, subtitle: `${fullName(info)} has fallen. The beacon burns again.`, kind: 'boss' });
      events.emit('land:liberated', { zoneId, player });
    } else {
      events.emit('ui:banner', { title: `The echo of ${info.name} fades`, subtitle: 'It will take a higher world tier to call it again.', kind: 'boss' });
    }
    grantVictoryXp(game, player, !first);
    const count = liberatedCount();
    const unlock = first ? grantLadder(game, player, count) : null;
    const options = drawBoons(game, player, zoneId, saved.victories[zoneId] ?? 1, first && count === 1);
    if (options.length > 0) saved.offers.push({ zoneId, wardenKey: info.key, options, ...(unlock ? { unlock } : {}) });
    else if (unlock) announce(unlock);
  }

  const announce = (note: UnlockNote): void => events.emit('ui:banner', { title: note.title, subtitle: note.text, kind: 'discover' });

  function onDeath(entity: Entity): void {
    if (director.fight?.warden !== entity) return;
    const fight = director.finish();
    // A blow landed after the attempt had already ended frees nothing.
    if (fight && fight.state !== 'retiring' && game.player) win(fight, game.player);
  }

  function chooseBoon(boonKey: string): boolean {
    const offer = saved.offers[0];
    const player = game.player;
    if (!offer || !player || !offer.options.includes(boonKey) || !game.progression.grantBoon(player, boonKey)) return false;
    saved.offers.shift();
    events.emit('sfx', { name: 'unlock' });
    events.emit('vfx', { name: 'levelup', pos: { ...player.pos }, entityId: player.id });
    if (offer.unlock) announce(offer.unlock);
    return true;
  }

  function liberatedCount(): number {
    let n = 0;
    for (const _ in game.player?.player?.liberated ?? {}) n++;
    return n;
  }

  // ---------------------------------------------------------------- altars, beacons and townsfolk

  function useAltar(x: number, z: number): void {
    const zoneId = lairAt(x, z)?.zoneId;
    if (!zoneId) return;
    const state = altarState(zoneId);
    if (state === 'awake' || state === 'echo') events.emit('ui:open', { panel: 'warden-summon', data: { zoneId } });
    else if (state !== 'none') refuse(zoneId, state);
  }

  function useBeacon(block: { x: number; y: number; z: number }, player: Entity): void {
    const zoneId = lairAt(block.x, block.z)?.zoneId;
    if (!zoneId) return;
    if (!isLiberated(zoneId)) {
      toast(`The beacon is cold. It cannot be lit while ${infoFor(zoneId)?.name ?? 'the Warden'} holds this land.`, 'info', 'torch');
      return;
    }
    // A free land with a cold beacon can only come from lost edits: set it right.
    relight(block.x, block.y, block.z, player);
    if (saved.blessed[zoneId] === game.time.day) {
      toast('The beacon has already blessed you today.', 'info', 'torch');
      return;
    }
    saved.blessed[zoneId] = game.time.day;
    blessPlayer(game, player, block);
    toast(`The beacon's warmth settles on you: ${STATUS_BLESSING}.`, 'good', 'torch');
  }

  return {
    name: 'wardens',

    init(): void {
      unsubscribe.push(
        events.on('interact', ({ player, focus }) => {
          if (player !== game.player || !focus.block) return;
          if (focus.kind === 'boss_altar') useAltar(focus.block.x, focus.block.z);
          else if (focus.kind === 'beacon') useBeacon(focus.block, player);
        }),
        events.on('combat:death', ({ entity }) => onDeath(entity)),
        events.on('combat:abilityFired', ({ entity, ability }) => director.onAbilityFired(entity, ability)),
        events.on('entity:added', ({ entity }) => director.onEntityAdded(entity)),
        events.on('player:spawned', ({ player }) => applyGliderTier(player)),
        events.on('player:unlock', ({ player, key }) => {
          if (key === 'glider') applyGliderTier(player);
        }),
        events.on('place:cleared', ({ poiId }) => {
          const zoneId = gen.poiDetail(poiId)?.poi.zoneId;
          const land = zoneId ? placesOf(zoneId) : null;
          const lair = land?.lair;
          // The first dungeon of an occupied land wakes the altar.
          if (!zoneId || !lair || isLiberated(zoneId) || !land.dungeons.some((d) => d.id === poiId) || saved.woken[zoneId]) return;
          saved.woken[zoneId] = 1;
          events.emit('ui:banner', { title: 'An altar stirs', subtitle: `The Warden of this land can now be called at ${lair.name}.`, kind: 'boss' });
          events.emit('sfx', { name: 'boss_roar', volume: 0.35, pitch: 0.7 });
        }),
        game.npcs.addDialogProvider((npc) => {
          if (npc.npc?.role !== 'questgiver' || !npc.npc.poiId) return [];
          const zoneId = gen.poiDetail(npc.npc.poiId)?.poi.zoneId;
          const info = zoneId ? infoFor(zoneId) : undefined;
          const lair = zoneId ? placesOf(zoneId)?.lair : null;
          if (!zoneId || !info || !lair) return [];
          const line = elderLine(info, lair, isLiberated(zoneId) ? 'liberated' : altarState(zoneId) === 'dormant' ? 'occupied' : 'awake');
          return [{
            id: 'warden:land', label: line.label, icon: info.icon, order: 60,
            run: () => events.emit('ui:open', { panel: 'warden-word', data: { speaker: npc.name, text: line.text, icon: info.icon, color: info.color } }),
          }];
        }),
      );
    },

    update(dt: number): void {
      director.update(dt);
    },

    save(): WardenSave {
      return saved;
    },

    load(data: unknown): void {
      director.reset();
      saved = { ...freshSave(), ...(data as Partial<WardenSave> | null) };
    },

    dispose(): void {
      for (const off of unsubscribe) off();
      unsubscribe.length = 0;
      director.reset();
    },

    isLiberated,
    liberatedCount,
    wardenOf: (zoneId: string) => infoFor(zoneId)?.key ?? '',
    activeWarden: (zoneId: string) => {
      const f = director.fight;
      return f && f.zoneId === zoneId && f.state !== 'retiring' ? f.warden : undefined;
    },
    altarState,
    preview,
    summon,
    pendingBoon: () => saved.offers[0] ?? null,
    chooseBoon,
    knowledge(wardenKey: string): WardenKnowledge {
      const flags = game.player?.player?.flags;
      if (!flags || !wardenInfo(wardenKey)) return 'unknown';
      return flags[beatenFlag(wardenKey)] ? 'defeated' : flags[seenFlag(wardenKey)] ? 'seen' : 'unknown';
    },
  };
}
