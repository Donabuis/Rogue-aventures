// Map colours that can be told apart.
//
// Charters, revolts and secessions each bring their own colour, so two
// neighbours could end up painted alike and their border vanished. Once a year
// this gives one of the two a clearly different ink, as near to its old one as
// the neighbourhood allows.

import { landInk } from "./inks.mjs";

// The founding inks: strong on the map and far apart from each other.
const INKS = [
  "#f68832", "#25bbb9", "#a064df", "#84c34c", "#ffbf36", "#e94b58", "#27be82", "#667fe2",
  "#159886", "#da67ac", "#318ce5", "#f16c96", "#bbce45", "#de6037", "#ba4ed1", "#d83d70",
  "#418d4e", "#c35f42", "#61b7ed", "#e48fcf", "#dcbd6a", "#7270cd", "#8d5a3b", "#4a6fa5",
];

export const ALIKE = 34; // bordering realms closer than this are repainted
export const TWINS = 14; // so are distant ones that are practically identical
const CLEAR = 66; // a new colour should stand at least this far from its neighbours
const UNIQUE = 26; // ...and should not duplicate anyone else's

export function inkDistance(a, b) {
  return Math.hypot(0.9 * (a[0] - b[0]), 1.24 * (a[1] - b[1]), 0.8 * (a[2] - b[2]));
}

function chooseInk(current, neighbours, others) {
  const nearest = (ink, list) => list.reduce((least, other) => Math.min(least, inkDistance(ink, other)), Infinity);
  let best = null;
  for (const color of INKS) {
    const ink = landInk(color),
      apart = nearest(ink, neighbours),
      unique = nearest(ink, others);
    const good = apart >= CLEAR && unique >= UNIQUE;
    // Among good choices keep the old hue. Otherwise take the clearest one.
    const score = good ? 1000 - inkDistance(ink, current) : Math.min(apart, 145) + 0.35 * Math.min(unique, 80);
    if (!best || score > best.score) best = { color, score, apart };
  }
  return best;
}

// `borders` lists the pairs of nation ids that share a frontier. Returns the
// nations that were repainted. The realm being played keeps its colour.
export function separateColors(world, borders) {
  const nations = new Map(world.nations.map((n) => [n.id, n])),
    inks = new Map(world.nations.filter((n) => n.land > 0).map((n) => [n.id, landInk(n.color)])),
    beside = new Map();
  for (const [a, b] of borders) {
    if (!inks.has(a) || !inks.has(b)) continue;
    if (!beside.has(a)) beside.set(a, new Set());
    if (!beside.has(b)) beside.set(b, new Set());
    beside.get(a).add(b);
    beside.get(b).add(a);
  }
  const living = [...inks.keys()],
    pairs = borders.map(([a, b]) => [a, b, ALIKE]);
  // On a crowded Earth there are more nations than inks, so only borders count.
  if (living.length <= INKS.length)
    for (let i = 0; i < living.length; i++)
      for (let j = i + 1; j < living.length; j++) pairs.push([living[i], living[j], TWINS]);
  const repainted = [];
  for (const [a, b, limit] of pairs) {
    if (!inks.has(a) || !inks.has(b) || inkDistance(inks.get(a), inks.get(b)) >= limit) continue;
    const [large, small] = [nations.get(a), nations.get(b)].sort((x, y) => y.land - x.land || x.id - y.id);
    const nation = small.id === world.player ? large : small,
      next = beside.get(nation.id) || new Set();
    const choice = chooseInk(
      inks.get(nation.id),
      [...next].map((id) => inks.get(id)),
      [...inks].filter(([id]) => id !== nation.id && !next.has(id)).map(([, ink]) => ink),
    );
    if (!choice || (limit === ALIKE && choice.apart <= inkDistance(inks.get(a), inks.get(b)))) continue;
    const old = nation.color;
    nation.color = choice.color;
    if (nation.flag?.colors?.includes(old)) {
      nation.flag = { ...nation.flag, colors: nation.flag.colors.map((c) => (c === old ? choice.color : c)) };
    }
    inks.set(nation.id, landInk(choice.color));
    repainted.push(nation);
  }
  return repainted;
}
