import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import type { System } from '../../core/system';
import { isAlive } from '../../core/entity';
import type { CombatApi, DamageResult, DamageSpec } from './types';

/**
 * PLACEHOLDER combat: plain damage and healing with no abilities, statuses or death handling.
 * The combat module owns and replaces this file.
 */
export function createCombatSystem(game: Game): System & CombatApi {
  const api: System & CombatApi = {
    name: 'combat',
    update(): void {},
    dealDamage(source: Entity | null, target: Entity, spec: DamageSpec): DamageResult {
      const v = target.vitals;
      if (!v || v.hp <= 0) return { dealt: 0, crit: false, killed: false, blocked: false, evaded: true };
      const dealt = Math.min(v.hp, Math.max(0, spec.amount));
      v.hp -= dealt;
      v.hpDelay = 5;
      const killed = v.hp <= 0;
      game.events.emit('combat:damage', { source, target, amount: dealt, crit: false, dtype: spec.type, killed, blocked: false, dot: !!spec.dot, ability: spec.ability });
      if (killed) api.kill(target, source);
      return { dealt, crit: false, killed, blocked: false, evaded: false };
    },
    heal(source: Entity | null, target: Entity, amount: number): number {
      const v = target.vitals;
      if (!v || v.hp <= 0) return 0;
      const max = target.stats?.final.maxHp ?? v.hp;
      const healed = Math.min(max - v.hp, amount);
      v.hp += healed;
      if (healed > 0) game.events.emit('combat:heal', { source, target, amount: healed });
      return healed;
    },
    kill(target: Entity, killer: Entity | null = null): void {
      if (target.vitals) target.vitals.hp = 0;
      game.events.emit('combat:death', { entity: target, killer });
      if (target.kind === 'player') game.events.emit('player:died', { player: target, killer });
      else game.entities.remove(target);
    },
    applyStatus: () => false,
    removeStatus: () => {},
    hasStatus: () => false,
    useAbility: () => false,
    canUseAbility: () => false,
    isHostile(a: Entity, b: Entity): boolean {
      const ta = a.combat?.team;
      const tb = b.combat?.team;
      if (!ta || !tb || a === b) return false;
      if (ta === 'neutral' || tb === 'neutral') return false;
      const good = (t: string): boolean => t === 'player' || t === 'friendly';
      return good(ta) !== good(tb);
    },
    findTargets(e: Entity, radius: number): Entity[] {
      return game.entities
        .queryRadius(e.pos, radius, (o) => isAlive(o) && api.isHostile(e, o))
        .sort((a, b) => Math.hypot(a.pos.x - e.pos.x, a.pos.z - e.pos.z) - Math.hypot(b.pos.x - e.pos.x, b.pos.z - e.pos.z));
    },
    inCombat: (e: Entity): boolean => (e.combat ? e.combat.combatTimer < 6 : false),
    respawnPlayer(player: Entity): void {
      const v = player.vitals;
      if (v && player.stats) {
        v.hp = player.stats.final.maxHp ?? 1;
        v.mp = player.stats.final.maxMp ?? 0;
        v.stamina = player.stats.final.maxStamina ?? 0;
      }
      const at = player.player?.respawn ?? game.world.generator.findSpawn();
      game.physics.teleport(player, at);
      game.events.emit('player:respawned', { player });
    },
  };
  return api;
}
