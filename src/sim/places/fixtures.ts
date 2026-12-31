import type { Entity } from '../../core/entity';
import type { Focus } from '../../core/event-types';
import { hash3 } from '../../core/rng';
import { B } from '../../content/blocks';
import type { Poi } from '../world/types';
import type { PlacesContext } from './shared';
import type { Blessing, PlacesApi } from './types';

/** Seconds of play a blessing lasts. */
export const BLESSING_SECONDS = 10 * 60;

export const BLESSINGS: readonly Blessing[] = [
  { name: 'Blessing of the Quick Flame', status: 'haste', description: 'Your attacks, casts and steps come faster.' },
  { name: 'Blessing of the Mending Light', status: 'regen', description: 'Your wounds close of their own accord.' },
  { name: 'Blessing of the Standing Stone', status: 'fortified', description: 'You take less harm and are hard to move.' },
  { name: 'Blessing of the War Beacon', status: 'emboldened', description: 'Your blows land harder.' },
  { name: 'Blessing of the Deep Well', status: 'mana_surge', description: 'Your mana returns swiftly.' },
];

const keyFlag = (poiId: string): string => `key:${poiId}`;
/** How far outside a dungeon's radius its sealed doors may lie: the final chamber's corner of a square footprint. */
const DOOR_MARGIN = 14;

type Block = NonNullable<Focus['block']>;

export type Fixtures = Pick<PlacesApi, 'hasKey' | 'blessingAt'> & { dispose(): void };

/** SHRINES, DUNGEON KEYS and SEALED DOORS. */
export function createFixtures(ctx: PlacesContext): Fixtures {
  const { game } = ctx;
  const { events, world } = game;
  const gen = world.generator;

  const blessingAt = (x: number, y: number, z: number): Blessing => BLESSINGS[hash3(game.seed ^ 0x62e55ed, x, y, z) % BLESSINGS.length] as Blessing;

  function pray(player: Entity, b: Block): void {
    const pc = player.player;
    if (!pc) return;
    const poi = ctx.poiOfBlock(b.x, b.y, b.z, 'station', 'shrine');
    const id = poi?.id ?? `${b.x},${b.y},${b.z}`;
    const { day } = game.time;
    if ((pc.flags[`shrine:${id}`] ?? 0) >= day) {
      ctx.toast(player, 'The shrine has given what it can today. Come back tomorrow.', 'info', 'radiant');
      return;
    }
    const blessing = blessingAt(b.x, b.y, b.z);
    if (!game.combat.applyStatus(player, player, blessing.status, { duration: BLESSING_SECONDS })) return;
    pc.flags[`shrine:${id}`] = day;
    const at = { x: b.x + 0.5, y: b.y + 1, z: b.z + 0.5 };
    ctx.sfx('shrine', at);
    events.emit('vfx', { name: 'radiant_burst', pos: at, radius: 3 });
    events.emit('vfx', { name: 'magic_ring', pos: { ...player.pos }, color: 0xfff0b0, radius: 1.6, duration: 1.2, entityId: player.id });
    ctx.toast(player, `${blessing.name}. ${blessing.description}`, 'good', 'radiant');
    if (!pc.flags[`shrineFound:${id}`]) {
      pc.flags[`shrineFound:${id}`] = 1;
      const level = poi?.level ?? gen.zoneAt(b.x, b.z).level;
      ctx.reward(player, game.progression.effectiveZoneLevel(level, player), { discoveries: 1, gold: 0 });
    }
    events.emit('place:shrine', { poiId: id, player });
  }

  // ---------------------------------------------------------------- keys and sealed doors

  const hasKey = (player: Entity, poiId: string): boolean => player.player?.flags[keyFlag(poiId)] === 1;

  function dungeonAt(b: Block): Poi | null {
    const reach = 60;
    for (const poi of gen.poisInArea(b.x - reach, b.z - reach, b.x + reach, b.z + reach)) {
      if (poi.type === 'dungeon' && Math.max(Math.abs(poi.x - b.x), Math.abs(poi.z - b.z)) <= poi.radius + DOOR_MARGIN && b.y < poi.y) return poi;
    }
    return null;
  }

  function giveKey(player: Entity, poi: Poi): void {
    const pc = player.player;
    if (!pc || hasKey(player, poi.id)) return;
    pc.flags[keyFlag(poi.id)] = 1;
    ctx.toast(player, `Found the key to the sealed door of ${poi.name}.`, 'quest', 'key');
    ctx.sfx('unlock', player.pos);
    events.emit('place:keyFound', { poiId: poi.id, player });
  }

  /** The key cannot be found any more: its chest stands open already, or the dungeon has none. */
  function keyIsGone(poi: Poi): boolean {
    const chest = ctx.markers(poi.id).find((m) => m.type === 'chest' && m.key === 'key');
    if (!chest) return true;
    if (!world.isLoaded(chest.x, chest.z)) return false;
    return world.getBlock(Math.floor(chest.x), chest.y - 1, Math.floor(chest.z)) !== B.TREASURE_CHEST;
  }

  function tryDoor(player: Entity, b: Block): void {
    if (world.getBlock(b.x, b.y, b.z) !== B.SEALED_DOOR) return;
    const at = { x: b.x + 0.5, y: b.y + 0.5, z: b.z + 0.5 };
    const poi = dungeonAt(b);
    if (!poi) {
      ctx.toast(player, 'The door is sealed. Nothing here will open it.', 'info', 'lock');
      ctx.sfx('error', at);
      return;
    }
    if (!hasKey(player, poi.id)) {
      if (!keyIsGone(poi)) {
        ctx.toast(player, 'Sealed. This door needs its key, and the key never left this dungeon.', 'warn', 'lock');
        ctx.sfx('error', at);
        return;
      }
      giveKey(player, poi);
    }
    for (let y = b.y - 1; y <= b.y + 1; y++) {
      if (world.getBlock(b.x, y, b.z) !== B.SEALED_DOOR) continue;
      world.setBlock(b.x, y, b.z, B.AIR, { by: player.id });
      events.emit('vfx', { name: 'block_break', pos: { x: at.x, y: y + 0.5, z: at.z }, blockId: B.SEALED_DOOR });
    }
    ctx.sfx('door', at);
    ctx.toast(player, 'The seal breaks. Something stirs beyond it.', 'good', 'key');
    events.emit('place:doorOpened', { poiId: poi.id, player });
  }

  const offs = [
    events.on('interact', ({ player, focus }) => {
      if (!focus.block) return;
      if (focus.kind === 'shrine') pray(player, focus.block);
      else if (focus.kind === 'sealed_door') tryDoor(player, focus.block);
    }),
    events.on('item:chestOpened', ({ player, x, y, z }) => {
      const poi = ctx.poiOfBlock(x, y, z, 'chest', 'key');
      if (poi) giveKey(player, poi);
    }),
  ];

  return {
    hasKey,
    blessingAt,
    dispose(): void {
      for (const off of offs) off();
    },
  };
}
