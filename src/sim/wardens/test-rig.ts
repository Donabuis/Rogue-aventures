import type { Entity } from '../../core/entity';
import type { GameEvents } from '../../core/events';
import { Game } from '../../core/game';
import type { Vec3 } from '../../core/math';
import { getStat, setStatMods } from '../stats/stats';
import { landPlaces } from '../world/structures';

/** Test support: a game with the player standing a few steps in front of a land's altar. */
export interface LairRig {
  game: Game;
  player: Entity;
  zoneId: string;
  altar: Vec3;
  dungeonIds: string[];
  /** Mark the land's first dungeon as cleared. */
  wake(): void;
  /** Summon and run until the Warden stands and fights. */
  fight(): Entity;
  seconds(n: number, each?: () => void): void;
}

export function createLairRig(zoneId = 'z:0:0', seed = 1337, classKey = 'vanguard'): LairRig {
  const game = new Game({ seed });
  game.flags.ambientSpawnsOff = 1;
  const zone = game.world.generator.zoneById(zoneId);
  if (!zone) throw new Error(`no zone "${zoneId}"`);
  const land = landPlaces(game.world.generator, zone);
  const marker = land.lair && game.world.generator.poiDetail(land.lair.id)?.markers.find((m) => m.type === 'boss');
  if (!marker) throw new Error(`"${zoneId}" has no lair`);
  game.world.ensureArea(marker.x, marker.z, 56);
  const altar = { x: marker.x, y: marker.y, z: marker.z };
  const at = game.physics.findStandable(altar.x + 6, altar.z, altar.y + 3) ?? altar;
  const player = game.spawnPlayer({ name: 'Tester', classKey }, at);
  game.run(5);
  const rig: LairRig = {
    game, player, zoneId, altar, dungeonIds: land.dungeons.map((d) => d.id),
    wake(): void {
      game.flags[`cleared:${land.dungeons[0]?.id}`] = 1;
    },
    fight(): Entity {
      rig.wake();
      // Tests watch the Warden, not the player: a level 1 character must outlast any of them.
      setStatMods(player, 'test', [{ stat: 'maxHp', add: 1e6 }]);
      if (!game.wardens.summon(zoneId)) throw new Error('the altar refused');
      const w = game.wardens.activeWarden(zoneId) as Entity;
      rig.seconds(2.5, () => refill(player));
      return w;
    },
    seconds(n, each): void {
      for (let i = 0; i < Math.round(n * 60); i++) {
        each?.();
        game.tick();
      }
    },
  };
  return rig;
}

export function refill(e: Entity): void {
  const v = e.vitals;
  if (!v) return;
  v.hp = getStat(e, 'maxHp');
  v.stamina = getStat(e, 'maxStamina');
}

/** Set health to a fraction of the maximum. */
export function setHealth(e: Entity, fraction: number): void {
  if (e.vitals) e.vitals.hp = Math.max(1, Math.round(getStat(e, 'maxHp') * fraction));
}

export function record<K extends keyof GameEvents>(game: Game, type: K): Array<GameEvents[K]> {
  const out: Array<GameEvents[K]> = [];
  game.events.on(type, (payload) => out.push(payload));
  return out;
}

/** The first zone near the origin with a biome, in this seed. */
export function zoneOfBiome(biome: string, seed = 1337): string | null {
  const gen = new Game({ seed }).world.generator;
  for (let r = 0; r <= 14; r++) {
    for (let i = -r; i <= r; i++) {
      for (let j = -r; j <= r; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const id = `z:${i}:${j}`;
        const zone = gen.zoneById(id);
        if (zone?.biome === biome && landPlaces(gen, zone).lair) return id;
      }
    }
  }
  return null;
}
