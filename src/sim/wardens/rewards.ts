import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import { Rng, hash3, hashString } from '../../core/rng';
import { boons, items } from '../../content';
import { LEVEL_CAP, MAX_WORLD_TIER, tierForLevel, xpToNext } from '../balance';
import { isGearDef } from '../items/gear';
import type { ItemDef } from '../items/types';
import { setStatMods } from '../stats/stats';
import type { UnlockNote } from './types';

/** Boon kept for the first land a character frees. */
const FIRST_BOON = 'ember_first_flame';
const CHOICES = 3;
/** Share of a level paid for freeing a land, and for beating an echo, on top of the kill itself. */
const LIBERATION_XP = 0.35;
const ECHO_XP = 0.2;
/** Glide speed gained with the second glider tier. */
const GLIDER_BONUS = 0.25;
/** Every so many freed lands, the world tier cap rises. */
const WORLD_TIER_EVERY = 4;

/**
 * Three distinct boons for a victory. The draw depends only on the world, the land, how often its
 * Warden has fallen and what the character already holds, so reloading cannot reroll it. A boon is
 * less likely the more of it the character has; one that is full is never offered.
 */
export function drawBoons(game: Game, player: Entity, zoneId: string, victory: number, firstLand: boolean): string[] {
  const rng = new Rng(hash3(game.seed, hashString(zoneId), victory, 0x3a7d));
  const stacks = (key: string): number => game.progression.boonStacks(player, key);
  const out: string[] = [];
  if (firstLand && boons.has(FIRST_BOON) && stacks(FIRST_BOON) === 0) out.push(FIRST_BOON);
  const pool = boons.all().filter((b) => b.key !== FIRST_BOON && stacks(b.key) < (b.maxStacks ?? 1));
  while (out.length < CHOICES && pool.length > 0) {
    const pick = rng.weighted(pool, (b) => 1 / (1 + stacks(b.key)));
    pool.splice(pool.indexOf(pick), 1);
    out.push(pick.key);
  }
  return rng.shuffle(out);
}

/** Movement knows only whether there is a glider; what its second tier adds is applied here. */
export function applyGliderTier(player: Entity): void {
  const wanted = (player.player?.unlocks.glider ?? 0) >= 2;
  // The modifier is saved with the character, so most loads have nothing to do.
  if (!player.stats || wanted === (player.stats.mods['unlock:glider'] !== undefined)) return;
  setStatMods(player, 'unlock:glider', wanted ? [{ stat: 'glideSpeed', pct: GLIDER_BONUS }] : []);
}

/** The reward ladder: what the `count`-th freed land unlocks for good. Returns how to explain it to the player. */
export function grantLadder(game: Game, player: Entity, count: number): UnlockNote | null {
  const progression = game.progression;
  if (count === 1 && progression.unlockTier(player, 'doubleJump') < 1) {
    progression.grantUnlock(player, 'doubleJump', 1);
    return { title: 'A second leap', text: 'Jump again while in the air to rise once more.' };
  } else if (count === 2 && progression.unlockTier(player, 'mount') < 1) {
    progression.grantUnlock(player, 'mount', 1);
    return { title: 'The saddle', text: 'Large tamed companions will now carry you.' };
  } else if (count === 3 && progression.unlockTier(player, 'glider') < 2) {
    progression.grantUnlock(player, 'glider', 2);
    return { title: 'Wider wings', text: `Your glider flies ${Math.round(GLIDER_BONUS * 100)}% faster.` };
  }
  if (count % WORLD_TIER_EVERY === 0) {
    const next = (player.player?.maxWorldTier ?? 0) + 1;
    if (next <= MAX_WORLD_TIER && progression.unlockWorldTier(player, next)) {
      return { title: 'The echoes wake', text: 'At a higher world tier, fallen Wardens can be challenged again.' };
    }
  }
  return null;
}

export function grantVictoryXp(game: Game, player: Entity, echo: boolean): void {
  const level = Math.min(player.player?.level ?? 1, LEVEL_CAP - 1);
  game.progression.addXp(player, Math.round(xpToNext(level) * (echo ? ECHO_XP : LIBERATION_XP)), 'warden');
}

/** One piece of gear the character's class can use, rare or better, straight into the bag (or at their feet when it is full). */
export function grantGear(game: Game, player: Entity, level: number): void {
  // Never above what the character can wear soon: a boss trophy that has to wait ten levels is no trophy.
  const gearLevel = Math.max(1, Math.min(level, (player.player?.level ?? 1) + 2, LEVEL_CAP));
  const tier = tierForLevel(gearLevel);
  const usable = (def: ItemDef): boolean =>
    isGearDef(def) && !def.uniqueAffixes && def.tier === tier && game.items.equipBlocker(player, game.items.createGear(def.key, gearLevel, 'rare', 1)) === null;
  const pool = items.all().filter(usable);
  if (pool.length === 0) return;
  const def = game.rng.pick(pool);
  const stack = game.items.createGear(def.key, gearLevel, game.items.rollRarity(game.rng, 1, 'rare'));
  if (game.items.give(player, stack) > 0) game.items.spawnDrop(player.pos, stack, player.id);
}
