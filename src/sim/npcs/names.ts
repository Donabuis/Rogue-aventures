import { hash32, hashString } from '../../core/rng';

/** Who a person is, derived from nothing but the world seed and their stable id. */

const SEPARATOR = '#';

/** "<settlement poi id>#<marker index>". Marker order is part of the generated settlement, so it never changes. */
export const makeNpcId = (poiId: string, index: number): string => `${poiId}${SEPARATOR}${index}`;

export function parseNpcId(npcId: string): { poiId: string; index: number } | null {
  const at = npcId.lastIndexOf(SEPARATOR);
  if (at <= 0) return null;
  const index = Number(npcId.slice(at + 1));
  return Number.isInteger(index) && index >= 0 ? { poiId: npcId.slice(0, at), index } : null;
}

/** 61 openings: a prime count, so stepping through them gives everyone in one settlement a different one. */
const HEADS = [
  'Mir', 'Tav', 'Oren', 'Bes', 'Jor', 'Cal', 'Wil', 'Edd', 'Sab', 'Nel', 'Hob', 'Ysa', 'Fen', 'Dor', 'Rosk', 'Pim', 'Ald', 'Kez', 'Lun', 'Bram',
  'Tess', 'Gar', 'Ily', 'Mott', 'Var', 'Quen', 'Sorr', 'Eb', 'Hest', 'Jun', 'Cor', 'Ned', 'Osk', 'Pell', 'Rin', 'Thad', 'Ull', 'Vesk', 'Wren', 'Zan',
  'Ansel', 'Birk', 'Dell', 'Elk', 'Far', 'Gwin', 'Hal', 'Imm', 'Jass', 'Kip', 'Lor', 'Mags', 'Nim', 'Odd', 'Per', 'Runa', 'Sten', 'Tolm', 'Una', 'Vim', 'Yor',
] as const;
const TAILS = ['a', 'el', 'en', 'ick', 'ina', 'is', 'o', 'wen', 'by', 'eth', 'ra', 'old', 'ille', 'er', 'an', 'ley', 'us', 'ette', 'mund', 'i'] as const;
const VOWEL_END = /[aeiouy]$/i;

export function personName(seed: number, npcId: string): string {
  const id = parseNpcId(npcId);
  const place = hash32(seed ^ hashString(id ? id.poiId : npcId));
  const n = id ? id.index : 0;
  const head = HEADS[(place + n * (1 + (place % 59))) % HEADS.length] as string;
  const roll = hash32(place ^ Math.imul(n + 1, 0x9e3779b1));
  if (head.length >= 4 && roll % 3 === 0) return head;
  let tail = TAILS[(roll >>> 4) % TAILS.length] as string;
  if (VOWEL_END.test(head) && VOWEL_END.test(tail.charAt(0))) tail = 'n' + tail;
  return head + tail;
}

const TITLES: Record<string, string> = {
  vendor: 'Trader', smith: 'Smith', alchemist: 'Alchemist', cook: 'Innkeeper', trainer: 'Mentor', questgiver: 'Elder', stablemaster: 'Stablekeeper',
  guard: 'Guard', wanderer: 'Wanderer',
};
const TRADES = ['Miller', 'Weaver', 'Carpenter', 'Potter', 'Farmer', 'Beekeeper', 'Thatcher', 'Cooper', 'Mason', 'Candlemaker'] as const;

export function personTitle(seed: number, npcId: string, role: string): string {
  return TITLES[role] ?? (TRADES[hash32(seed ^ hashString(npcId)) % TRADES.length] as string);
}
