// Rise and fall: the rules that let realms grow, overreach and break apart.
//
// A world opts in with `world.fortunes = 1`. Worlds without the flag, which
// includes every campaign saved before 2.11, keep the steady rules and simulate
// exactly as they always have.
//
// Anything a rule must remember between seasons is stored on the nation or the
// war, so a campaign that is saved and reopened continues identically.

import { civOf, rulerOf } from "./court-policy.mjs";
import { cellDistance } from "./geography.mjs";

export const RULES = 1;
export const risesAndFalls = (world) => world?.fortunes === RULES;

// The whole balance in one place. Times are in seasons, four to a year.
export const tuning = {
  // Strength: ruler, war chest and strain multiply a realm's armies.
  commandSpread: 60, // skill points above average that would double an army
  chestYears: 8, // years of income that make a full war chest
  chestFloor: 0.75, // strength with an empty treasury...
  chestReach: 0.5, // ...and what a full one adds
  foreignStrain: 0.45, // strain of a realm made up entirely of conquered homelands
  freeSize: 0.85, // size a realm can govern without strain (see `bulk`)
  sizeStrain: 0.5,
  // Fronts: size and strength decide who holds the initiative.
  tempo: 1.5,
  massEdge: 0.8,
  initiative: 0.35,
  surprise: 0.08, // the side that declared war starts with a small edge
  frontShare: 0.5, // armies divide between simultaneous wars
  quarrels: 22, // nations per new dispute each time the councils meet
  // Money: war costs a share of income, hoards get spent, veterans retire.
  warCost: 0.55,
  mobilisation: 0.1,
  peaceHoard: 11, // years of income a court keeps before it starts spending
  peaceSpending: 0.08,
  desertion: 3,
  veterans: 0.03,
  // Victory: a stronger attacker presses on, and a lost capital loses the war.
  pressOn: 1.15,
  siege: 3,
  annexShare: 0.5,
  smallRealm: 0.22,
  rump: 0.012,
  // Collapse: conquered homelands leave an empire that can no longer hold them.
  breakaway: 0.015,
  restlessShare: 0.25,
  homelands: 3,
  respite: 40,
  recovery: 80,
  // A great power that is failing can lose its own outer provinces too.
  greatPower: 0.72,
  failing: 0.78,
  shatter: 0.14,
  provinces: 3,
  // Time heals: a province held this long becomes homeland for good.
  naturalise: 120,
};

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const round = (value) => Math.round(value * 1000) / 1000;
const between = (link, a, b) => (link.a === a && link.b === b) || (link.a === b && link.b === a);
const nationOf = (world, id) => world.nations.find((n) => n.id === id);
const seatOf = (world, nation) => world.cities.find((c) => c.id === nation.capital);

function landed(world) {
  let land = 0,
    count = 0;
  for (const n of world.nations)
    if (n.land > 0) {
      land += n.land;
      count++;
    }
  return { land, count, average: count ? land / count : 0 };
}

function cityCounts(world) {
  const counts = new Map();
  for (const c of world.cities) {
    const owner = world.owner[c.cell];
    if (owner) counts.set(owner, (counts.get(owner) || 0) + 1);
  }
  return counts;
}

// The engine credits this amount every spring.
export const yearlyIncome = (nation, cities) => Math.max(1, Math.floor(Math.sqrt(nation.land) / 7) + cities);

function command(world, nation) {
  const ruler = rulerOf(civOf(world, nation.id)),
    t = ruler?.traits;
  if (!t) return 1;
  const skill = 0.3 * t.courage + 0.25 * t.ambition + 0.25 * t.intelligence + 0.2 * t.charisma;
  const regency = ruler.regencyUntil != null && ruler.regencyEnd == null;
  return clamp(1 + (skill - 50) / tuning.commandSpread, 0.55, 1.5) * (regency ? 0.88 : 1);
}

// Once a year every court takes stock. The result stands until the next spring.
export function takeStock(world) {
  const foreign = new Map(),
    cities = cityCounts(world),
    { land, count } = landed(world);
  for (let cell = 0; cell < world.owner.length; cell++) {
    const owner = world.owner[cell];
    if (owner && world.home[cell] !== owner) foreign.set(owner, (foreign.get(owner) || 0) + 1);
  }
  for (const n of world.nations) {
    if (!n.land) {
      delete n.fortune;
      continue;
    }
    const share = n.land / land,
      // A fifth of Europe and a twentieth of Earth are both a great power.
      bulk = share * Math.sqrt(count),
      conquered = (foreign.get(n.id) || 0) / n.land;
    const lead = command(world, n);
    const chest = clamp(n.gold / (tuning.chestYears * yearlyIncome(n, cities.get(n.id) || 0)), 0, 1);
    const strain = clamp(
      tuning.foreignStrain * conquered * Math.min(1, bulk) + tuning.sizeStrain * Math.max(0, bulk - tuning.freeSize),
      0,
      0.65,
    );
    const power = clamp(lead * (tuning.chestFloor + tuning.chestReach * chest) * (1 - strain), 0.35, 1.9);
    n.fortune = {
      power: round(power),
      command: round(lead),
      chest: round(chest),
      strain: round(strain),
      conquered: round(conquered),
      bulk: round(bulk),
      since: world.tick,
    };
  }
}

export const powerOf = (nation) => nation?.fortune?.power ?? 1;

// Same yardstick the councils use to size up a rival, divided between fronts.
const force = (nation, fronts) =>
  ((Math.sqrt(Math.max(1, nation.land)) * nation.ce) / 100) * powerOf(nation) * (fronts || 1) ** -tuning.frontShare;

function fronts(world) {
  const count = new Map();
  for (const w of world.wars) for (const id of [w.a, w.b]) count.set(id, (count.get(id) || 0) + 1);
  return count;
}

// Called once per season. Returns a lookup giving each war its balance:
// `edge` scales side a's advance (and divides side b's); `turn` is the season
// of each 28-season cycle at which the initiative passes from a to b.
export function campaignBalance(world) {
  const engaged = fronts(world),
    cache = new Map(),
    pace = tuning.tempo * clamp(Math.sqrt(landed(world).average / 1000), 1, 2.4);
  return (war) => {
    let found = cache.get(war);
    if (!found) {
      const ratio = clamp(
        force(nationOf(world, war.a), engaged.get(war.a)) / force(nationOf(world, war.b), engaged.get(war.b)),
        0.125,
        8,
      );
      found = {
        ratio,
        pace,
        edge: clamp(ratio ** tuning.massEdge, 0.4, 2.5),
        turn: Math.round(28 * clamp(0.5 + tuning.surprise + tuning.initiative * Math.log2(ratio), 0.2, 0.86)),
      };
      cache.set(war, found);
    }
    return found;
  };
}

export function warUpkeep(nation, cities, wars) {
  if (!wars) return 0;
  return Math.ceil(yearlyIncome(nation, cities) * tuning.warCost * wars + nation.gold * tuning.mobilisation);
}

// Yearly accounts, after income has been credited.
export function settleAccounts(world) {
  const engaged = fronts(world),
    cities = cityCounts(world);
  for (const n of world.nations) {
    if (!n.land || n.isTown) continue;
    const held = cities.get(n.id) || 0,
      cost = warUpkeep(n, held, engaged.get(n.id) || 0);
    if (cost > n.gold) {
      n.gold = 0;
      n.ce = Math.max(Math.min(n.ce, 70), n.ce - tuning.desertion);
    } else if (cost) n.gold -= cost;
    else {
      const reserve = Math.max(60, tuning.peaceHoard * yearlyIncome(n, held));
      if (n.gold > reserve) n.gold -= Math.floor((n.gold - reserve) * tuning.peaceSpending);
    }
    if (n.ce > 100) n.ce = Math.max(100, n.ce - Math.round((n.ce - 100) * tuning.veterans));
  }
}

// A stronger attacker that takes its objective marches on the capital instead
// of settling. Returns the new objective, or -1 to let the councils talk.
export function pressOn(world, war) {
  const rival = nationOf(world, war.b),
    seat = rival && seatOf(world, rival);
  if (!seat || war.objective === seat.cell || world.owner[seat.cell] !== war.b) return -1;
  return campaignBalance(world)(war).ratio >= tuning.pressOn ? seat.cell : -1;
}

// A realm capitulates once a leading enemy has held its capital for three
// seasons. Keeps the siege on `war.fallen` and returns a verdict when it ends.
export function capitulation(world, war) {
  const average = landed(world).average;
  for (const [winner, loser] of [
    [war.a, war.b],
    [war.b, war.a],
  ]) {
    const lost = nationOf(world, loser),
      seat = lost && seatOf(world, lost);
    if (!lost?.land || !seat || world.owner[seat.cell] !== winner || world.title[seat.cell] !== loser) {
      if (war.fallen?.nation === loser) delete war.fallen;
      continue;
    }
    if (war.fallen?.nation !== loser) war.fallen = { nation: loser, since: world.tick };
    const lead = winner === war.a ? war.score : -war.score;
    if (lead <= 0 || world.tick - war.fallen.since < tuning.siege) continue;
    const annexed = lost.land < lost.legalLand * tuning.annexShare || lost.land < average * tuning.smallRealm;
    return { winner, loser, seat, annexed };
  }
  return null;
}

// Too small to stand alone after a peace: a handful of cells and no future.
export const isRump = (world, nation) =>
  nation?.land > 0 && !nation.isTown && nation.land < Math.max(6, landed(world).average * tuning.rump);

// Conquered provinces that have lived under one flag long enough come to call it
// home. Returns the cities whose provinces changed allegiance, by nation.
export function naturaliseProvinces(world) {
  const settled = new Map(),
    places = world.historyBook?.communities?.entries;
  for (const city of world.cities) {
    const owner = world.owner[city.cell];
    if (!owner || city.dormant || world.title[city.cell] !== owner || world.home[city.cell] === owner) continue;
    const place = places?.["place-" + city.id],
      since = Math.max(place?.owner === owner ? place.ownerSince : world.tick, city.lastCapture ?? 0);
    if (world.tick - since < tuning.naturalise) continue;
    if (!settled.has(owner)) settled.set(owner, new Map());
    settled.get(owner).set(world.region[city.cell], city);
  }
  if (!settled.size) return [];
  for (let cell = 0; cell < world.owner.length; cell++) {
    const owner = world.owner[cell];
    if (owner && world.home[cell] !== owner && world.title[cell] === owner && settled.get(owner)?.has(world.region[cell]))
      world.home[cell] = owner;
  }
  return [...settled].map(([id, provinces]) => {
    const cities = [...provinces.values()];
    for (const city of cities) city.core = id;
    return { nation: nationOf(world, id), cities };
  });
}

// Which conquered homelands, if any, leave this realm this year.
export function restlessHomelands(world, nation, random) {
  const f = nation.fortune;
  if (!f || !nation.land || nation.isTown || nation.id === world.player) return [];
  if (f.conquered < tuning.restlessShare || (nation.unrestAfter || 0) > world.tick) return [];
  const weakness = f.power < 0.8 ? 2.2 : f.power < 1 ? 1.2 : 0.5,
    atWar = world.wars.some((w) => w.a === nation.id || w.b === nation.id);
  const chance = tuning.breakaway * (f.conquered / tuning.restlessShare) * (1 + f.bulk) * weakness * (atWar ? 1.4 : 1);
  if (random() >= chance) return [];

  const homelands = new Map();
  for (let cell = 0; cell < world.owner.length; cell++) {
    if (world.owner[cell] !== nation.id || world.title[cell] !== nation.id) continue;
    const home = world.home[cell];
    if (home === nation.id) continue;
    if (!homelands.has(home)) homelands.set(home, []);
    homelands.get(home).push(cell);
  }
  const least = Math.max(24, nation.land * 0.03),
    leaving = [];
  for (const [id, cells] of [...homelands].sort((x, y) => y[1].length - x[1].length || x[0] - y[0])) {
    if (leaving.length === tuning.homelands || cells.length < least) break;
    const people = nationOf(world, id);
    if (!people || people.isTown || id === world.player) continue;
    if (world.wars.some((w) => between(w, id, nation.id))) continue;
    if (world.alliances.some((l) => l.protectorate && between(l, id, nation.id))) continue;
    const held = new Set(cells),
      towns = world.cities.filter((c) => !c.dormant && held.has(c.cell) && c.id !== nation.capital);
    const seat = towns.find((c) => c.id === people.capital) || towns[0];
    if (seat) leaving.push({ people, cells, seat });
  }
  return leaving;
}

// A failing great power breaks apart: up to three outer provinces go their own
// way at once, furthest from the capital first.
export function failingProvinces(world, nation, random) {
  const f = nation.fortune,
    seat = seatOf(world, nation);
  if (!f || !seat || nation.isTown || nation.id === world.player || (nation.unrestAfter || 0) > world.tick) return [];
  if (f.bulk < tuning.greatPower || f.power >= tuning.failing || world.nations.length >= 170) return [];
  const atWar = world.wars.some((w) => w.a === nation.id || w.b === nation.id);
  const chance = tuning.shatter * clamp((f.bulk - 0.5) / 0.4, 0.4, 2) * (atWar ? 1.3 : 1);
  if (random() >= chance) return [];
  const home = world.region[seat.cell],
    outer = new Map();
  for (const city of world.cities) {
    const region = world.region[city.cell];
    if (city.dormant || region === home || outer.has(region)) continue;
    if (world.owner[city.cell] !== nation.id || world.title[city.cell] !== nation.id) continue;
    if (world.home[city.cell] === nation.id) outer.set(region, { city, region, cells: [] });
  }
  for (let cell = 0; cell < world.owner.length; cell++) {
    if (world.owner[cell] !== nation.id || world.title[cell] !== nation.id || world.home[cell] !== nation.id) continue;
    outer.get(world.region[cell])?.cells.push(cell);
  }
  const reach = (p) => cellDistance(world, seat.cell, p.city.cell);
  const ready = [...outer.values()]
    .filter((p) => p.cells.length >= Math.max(24, nation.land * 0.03))
    .sort((x, y) => reach(y) - reach(x) || x.region - y.region);
  // It always keeps its heartland and at least half of its provinces.
  return ready.slice(0, Math.min(tuning.provinces, Math.ceil(ready.length / 2)));
}

export function whyRestless(nation, ownProvinces = false) {
  const f = nation.fortune || {};
  const causes = [];
  if (f.command <= 0.88) causes.push("a weak ruler");
  if (f.chest <= 0.2) causes.push("an empty treasury");
  if (f.strain >= 0.2) causes.push("too much conquered land");
  const list = causes.length > 1 ? causes.slice(0, -1).join(", ") + " and " + causes.at(-1) : causes[0];
  return list
    ? nation.name + " could not hold its lands together, with " + list + "."
    : ownProvinces
      ? nation.name + " had grown too large to govern from one capital."
      : nation.name + " never won over the homelands it conquered.";
}

// Plain-language standing for the nation page and the world briefing.
export function standing(nation) {
  const f = nation?.fortune;
  if (!f) return null;
  const [label, tone] =
    f.power >= 1.25
      ? ["Ascendant", 2]
      : f.power >= 1.02
        ? ["Strong", 1]
        : f.power >= 0.8
          ? ["Steady", 0]
          : f.power >= 0.6
            ? ["Strained", -1]
            : ["Faltering", -2];
  const reasons = [];
  if (f.command >= 1.15) reasons.push("gifted ruler");
  else if (f.command <= 0.85) reasons.push("weak ruler");
  if (f.chest >= 0.75) reasons.push("full war chest");
  else if (f.chest <= 0.2) reasons.push("empty treasury");
  if (f.strain >= 0.12) reasons.push(f.conquered >= 0.2 ? Math.round(f.conquered * 100) + "% conquered land" : "hard to govern");
  return { label, tone, reasons };
}

export function useFortunes(world, on) {
  if (on) {
    world.fortunes = RULES;
    takeStock(world);
    return world;
  }
  delete world.fortunes;
  for (const n of world.nations) {
    delete n.fortune;
    delete n.unrestAfter;
  }
  for (const w of world.wars) delete w.fallen;
  return world;
}

// Guards campaign files, which players can edit and share.
export function validFortunes(world) {
  if (world.fortunes !== undefined && world.fortunes !== RULES) return false;
  const ids = new Set(world.nations.map((n) => n.id));
  const season = (value) => Number.isSafeInteger(value) && value >= 0;
  for (const n of world.nations) {
    if (n.unrestAfter !== undefined && !season(n.unrestAfter)) return false;
    const f = n.fortune;
    if (f === undefined) continue;
    if (!f || !season(f.since) || f.since > world.tick) return false;
    for (const [key, high] of [
      ["power", 1.9],
      ["command", 1.5],
      ["chest", 1],
      ["strain", 0.65],
      ["conquered", 1],
      ["bulk", 14],
    ])
      if (!Number.isFinite(f[key]) || f[key] < 0 || f[key] > high) return false;
    if (f.power < 0.35) return false;
  }
  return world.wars.every(
    (w) =>
      w.fallen === undefined ||
      (w.fallen &&
        ids.has(w.fallen.nation) &&
        [w.a, w.b].includes(w.fallen.nation) &&
        season(w.fallen.since) &&
        w.fallen.since <= world.tick),
  );
}
