import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';

/** What a relit beacon grants once per game day: health back over time, and a steadier stance. */
const REGEN_SECONDS = 90;
const FORTIFIED_SECONDS = 60;
export const STATUS_BLESSING = `mending for ${REGEN_SECONDS} seconds, fortified for ${FORTIFIED_SECONDS}`;

export function blessPlayer(game: Game, player: Entity, at: { x: number; y: number; z: number }): void {
  game.combat.applyStatus(player, player, 'regen', { duration: REGEN_SECONDS });
  game.combat.applyStatus(player, player, 'fortified', { duration: FORTIFIED_SECONDS });
  game.events.emit('sfx', { name: 'shrine', pos: { ...player.pos } });
  game.events.emit('vfx', { name: 'radiant_burst', pos: { x: at.x + 0.5, y: at.y + 1, z: at.z + 0.5 }, radius: 3, color: 0xffd24a });
  game.events.emit('vfx', { name: 'heal', pos: { ...player.pos }, entityId: player.id });
}
