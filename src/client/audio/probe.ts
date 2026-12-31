import { SEA_LEVEL } from '../../core/constants';
import { quarryOf } from '../../core/entity';
import type { Game } from '../../core/game';
import { distXZ } from '../../core/math';
import { biomes } from '../../content';
import { isNight } from '../../sim/core-systems';
import { SETTLEMENT_TYPES } from '../../sim/world/structures';
import type { Client } from '../app';
import type { AtmosphereApi } from '../render/atmosphere/types';
import { type Scene, type Threat, ThreatMeter, createScene, undergroundness, waterNearness } from './scene';

/** Enemies further away than this do not make fighting music. */
const THREAT_RANGE = 40;
const BOSS_RANGE = 60;
/** A settlement is heard this far beyond its edge. */
const SETTLEMENT_MARGIN = 6;
/** Places and water change slowly and cost a few terrain samples. */
const SLOW_PROBE_SECONDS = 0.8;
const WATER_RINGS = [12, 30];
const WATER_DIRECTIONS = 6;

/** Reads the scene around the player from the running game. The returned object is reused. */
export class SceneProbe {
  private readonly scene = createScene();
  private readonly threat = new ThreatMeter();
  private slowIn = 0;

  constructor(private readonly client: Client) {}

  reset(): void {
    this.slowIn = 0;
    this.threat.reset();
  }

  read(game: Game, dt: number): Scene {
    const { scene } = this;
    const { env, camera } = this.client.render.ctx;
    const gen = game.world.generator;
    const { x, y, z } = camera.position;
    const cx = Math.floor(x);
    const cz = Math.floor(z);

    this.slowIn -= dt;
    if (this.slowIn <= 0) {
      this.slowIn = SLOW_PROBE_SECONDS;
      scene.biomeMood = biomes.find(gen.biomeAt(cx, cz))?.mood ?? 'meadow';
      scene.water = waterNearness(this.waterShare(game, cx, cz), y);
      scene.settlement = this.inSettlement(game);
    }
    scene.night = isNight(game.time.dayTime);
    scene.altitude = y - SEA_LEVEL;
    scene.underground = undergroundness(gen.surfaceHeight(cx, cz), y);
    scene.underwater = env.underwater;
    scene.wind = env.wind.length();
    const weather = this.client.render.getLayer<AtmosphereApi>('atmosphere')?.weather();
    scene.weather = weather?.kind ?? 'clear';
    scene.weatherIntensity = weather?.intensity ?? 0;
    scene.threat = this.threat.update(this.rawThreat(game), dt);
    return scene;
  }

  private waterShare(game: Game, cx: number, cz: number): number {
    const gen = game.world.generator;
    let wet = 0;
    for (const radius of WATER_RINGS) {
      for (let i = 0; i < WATER_DIRECTIONS; i++) {
        const a = (i / WATER_DIRECTIONS) * Math.PI * 2 + radius;
        if (gen.surfaceHeight(Math.round(cx + Math.cos(a) * radius), Math.round(cz + Math.sin(a) * radius)) < SEA_LEVEL - 1) wet++;
      }
    }
    return wet / (WATER_RINGS.length * WATER_DIRECTIONS);
  }

  private inSettlement(game: Game): boolean {
    const p = game.player;
    if (!p) return false;
    const reach = 64;
    for (const poi of game.world.generator.poisInArea(p.pos.x - reach, p.pos.z - reach, p.pos.x + reach, p.pos.z + reach)) {
      if (SETTLEMENT_TYPES.includes(poi.type) && distXZ(p.pos, poi) < poi.radius + SETTLEMENT_MARGIN) return true;
    }
    return false;
  }

  /** Fighting: the player is in combat and a living enemy nearby is after someone. A boss that is after someone counts at once. */
  private rawThreat(game: Game): Threat {
    const p = game.player;
    if (!p || !p.vitals || p.vitals.hp <= 0) return 'none';
    const fighting = game.combat.inCombat(p);
    let threat: Threat = 'none';
    for (const e of game.entities.all()) {
      if (e.kind !== 'creature' || e.removed || !e.creature || e.combat?.team !== 'hostile' || quarryOf(e) === null || !e.vitals || e.vitals.hp <= 0) continue;
      const distance = distXZ(e.pos, p.pos);
      if (e.creature.rank === 'boss' && distance < BOSS_RANGE) return 'boss';
      if (fighting && distance < THREAT_RANGE) threat = 'combat';
    }
    return threat;
  }
}
