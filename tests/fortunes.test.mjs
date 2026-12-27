import test from "node:test";
import assert from "node:assert/strict";
import { restore, snapshot } from "../app/engine.mjs";
import {
  campaignBalance, capitulation, isRump, pressOn, standing, takeStock, tuning, useFortunes, validFortunes, warUpkeep,
} from "../app/fortunes.mjs";
import { newWorld, play, reload, save, living } from "./world.mjs";

const maps = ["europe", "wild-continents", "wild-islands", "tidechain"];

for (const map of maps)
  test(`${map}: every decade of a rise-and-fall world saves, reloads and stays consistent`, () => {
    const world = newWorld("check-" + map, map, { fortunes: true });
    for (let decade = 1; decade <= 12; decade++) {
      play(world, 40, { colors: true });
      assert.doesNotThrow(() => reload(world), `Year ${decade * 10} must reload`);
      const held = new Map(),
        legal = new Map(),
        war = new Set(world.wars.flatMap((w) => [w.a + ">" + w.b, w.b + ">" + w.a]));
      for (let c = 0; c < world.owner.length; c++) {
        const a = world.owner[c],
          b = world.title[c];
        if (a) held.set(a, (held.get(a) || 0) + 1);
        if (b) legal.set(b, (legal.get(b) || 0) + 1);
        // The old engine could leave land occupied for ever by a country that was not at war.
        if (a && b && a !== b) assert.ok(war.has(a + ">" + b), `Year ${decade * 10}: stray occupation of cell ${c}`);
      }
      for (const n of world.nations) {
        assert.equal(held.get(n.id) || 0, n.land, n.name + " land count");
        assert.equal(legal.get(n.id) || 0, n.legalLand, n.name + " treaty land count");
        assert.ok(Number.isInteger(n.gold) && n.gold >= 0, n.name + " treasury " + n.gold);
        assert.ok(n.ce > 0 && Number.isFinite(n.ce), n.name + " efficiency " + n.ce);
        if (!n.land && n.legalLand) assert.ok(world.wars.some((w) => w.a === n.id || w.b === n.id), n.name + " is a ghost");
      }
    }
  });

test("first towns: settlements grow into realms that can rise and fall", () => {
  const world = newWorld("towns", "wild-continents", { fortunes: true, towns: 12 });
  assert.ok(world.nations.every((n) => n.isTown));
  const start = living(world).reduce((sum, n) => sum + n.land, 0);
  for (let decade = 1; decade <= 14; decade++) {
    play(world, 40, { colors: true });
    assert.doesNotThrow(() => reload(world), `Year ${decade * 10} must reload`);
  }
  assert.ok(living(world).reduce((sum, n) => sum + n.land, 0) > start * 5, "towns settled the wild");
  assert.ok(world.nations.some((n) => !n.isTown), "towns became nations");
  assert.ok(world.events.some((e) => e.kind === "peace"), "and fought over the borders");
});

test("a campaign reopened in the middle of a war continues identically", () => {
  const world = play(newWorld("reopen", "europe", { fortunes: true }), 150);
  assert.ok(world.wars.length, "the sample needs a war in progress");
  const copy = reload(world);
  play(world, 90);
  play(copy, 90);
  assert.equal(save(copy), save(world));
});

test("history moves, and no single realm takes the world", () => {
  let fallen = 0,
    peaks = [];
  const seeds = ["a", "b", "c", "d", "e", "f"];
  for (const seed of seeds) {
    const world = newWorld("moves-" + seed, "europe", { fortunes: true }),
      founders = new Set(living(world).map((n) => n.id)),
      total = world.nations.reduce((sum, n) => sum + n.land, 0),
      gone = new Set();
    let peak = 0;
    for (let y = 0; y < 150; y++) {
      play(world, 4);
      for (const n of world.nations) {
        if (!n.land && founders.has(n.id)) gone.add(n.id);
        peak = Math.max(peak, n.land / total);
      }
    }
    fallen += gone.size;
    peaks.push(peak);
    assert.ok(living(world).length >= 6, seed + " kept " + living(world).length + " realms");
  }
  assert.ok(fallen / seeds.length >= 2.5, "founders fallen per world: " + fallen / seeds.length);
  assert.ok(Math.max(...peaks) < 0.7, "largest share seen: " + Math.max(...peaks));
});

test("treasuries stay useful instead of piling up", () => {
  const world = play(newWorld("gold", "europe", { fortunes: true }), 600);
  const gold = living(world).map((n) => n.gold);
  assert.ok(gold.reduce((a, b) => a + b, 0) / gold.length < 300, "average treasury " + gold);
});

// A two-nation board for the single rules.
function board(over = {}) {
  const nation = (id, land, more) => ({ id, name: "N" + id, land, legalLand: land, ce: 100, gold: 40, capital: id, ...more });
  return {
    fortunes: 1, tick: 20, w: 10, h: 2, player: 0,
    nations: [nation(1, 10), nation(2, 10)],
    cities: [{ id: 1, cell: 0 }, { id: 2, cell: 19 }],
    owner: Uint16Array.from([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2]),
    title: Uint16Array.from([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2]),
    home: Uint16Array.from([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2]),
    wars: [{ a: 1, b: 2, since: 4, score: 0, objective: -1 }],
    alliances: [], events: [], ...over,
  };
}

test("equal realms fight evenly, and strength tips the balance both ways", () => {
  const even = campaignBalance(board())(board().wars[0]);
  assert.equal(even.edge, 1);
  assert.equal(even.turn, Math.round(28 * (0.5 + tuning.surprise)));
  const strong = board();
  strong.nations[0].land = 40;
  assert.ok(campaignBalance(strong)(strong.wars[0]).edge > 1.5);
  const weak = board();
  weak.nations[0].land = 2;
  const attack = campaignBalance(weak)(weak.wars[0]);
  assert.ok(attack.edge < 0.7 && attack.turn < 14, "a tiny aggressor should not roll over a larger realm");
});

test("a second front divides an army", () => {
  const world = board();
  world.nations.push({ id: 3, name: "N3", land: 10, legalLand: 10, ce: 100, gold: 40, capital: 3 });
  const alone = campaignBalance(world)(world.wars[0]).ratio;
  world.wars.push({ a: 3, b: 1, since: 4, score: 0 });
  assert.ok(campaignBalance(world)(world.wars[0]).ratio < alone);
});

test("a capital must be held for three seasons, by the side that is winning", () => {
  const world = board(),
    war = world.wars[0];
  world.owner[19] = 1;
  war.score = 5;
  assert.equal(capitulation(world, war), null);
  assert.deepEqual(war.fallen, { nation: 2, since: 20 });
  world.tick = 22;
  assert.equal(capitulation(world, war), null);
  world.tick = 23;
  assert.equal(capitulation(world, war).winner, 1);
  war.score = -5;
  assert.equal(capitulation(world, war), null, "a losing side cannot dictate terms");
  world.owner[19] = 2;
  assert.equal(capitulation(world, war), null);
  assert.equal(war.fallen, undefined, "retaking the capital ends the siege");
});

test("a realm that has already lost most of its land is annexed", () => {
  const world = board();
  world.owner[19] = 1;
  world.wars[0].score = 9;
  world.wars[0].fallen = { nation: 2, since: 10 };
  assert.equal(capitulation(world, world.wars[0]).annexed, false);
  world.nations[1].land = 4;
  assert.equal(capitulation(world, world.wars[0]).annexed, true);
});

test("a stronger attacker turns on the capital, a weaker one settles", () => {
  const world = board();
  world.nations[0].land = 30;
  assert.equal(pressOn(world, world.wars[0]), 19);
  world.nations[0].land = 5;
  assert.equal(pressOn(world, world.wars[0]), -1);
});

test("war is paid for from income and treasury", () => {
  const nation = { land: 1000, gold: 100 };
  assert.equal(warUpkeep(nation, 6, 0), 0);
  assert.ok(warUpkeep(nation, 6, 2) > warUpkeep(nation, 6, 1));
});

test("only a sliver counts as a rump", () => {
  const world = board();
  world.nations[1].land = 3;
  assert.equal(isRump(world, world.nations[1]), true);
  assert.equal(isRump(world, world.nations[0]), false);
  assert.equal(isRump(world, { ...world.nations[1], isTown: true }), false);
});

test("standing explains itself in words", () => {
  assert.equal(standing({}), null);
  const mood = standing({ fortune: { power: 1.4, command: 1.3, chest: 1, strain: 0, conquered: 0 } });
  assert.equal(mood.label, "Ascendant");
  assert.deepEqual(mood.reasons, ["gifted ruler", "full war chest"]);
  assert.equal(standing({ fortune: { power: 0.5, command: 0.7, chest: 0, strain: 0.3, conquered: 0.4 } }).label, "Faltering");
});

test("rules can be switched on and off for a world in progress", () => {
  const world = play(newWorld("switch"), 60);
  useFortunes(world, true);
  assert.ok(living(world).every((n) => n.fortune));
  play(world, 60);
  reload(world);
  useFortunes(world, false);
  assert.ok(!save(world).includes('"fortune'), "no trace is left behind");
  play(world, 40);
  reload(world);
});

test("damaged rise-and-fall data is refused like any other damaged save", () => {
  const good = snapshot(play(newWorld("damage", "europe", { fortunes: true }), 40));
  assert.doesNotThrow(() => restore(JSON.stringify(good)));
  for (const spoil of [
    (w) => (w.fortunes = 2),
    (w) => (w.nations[0].fortune.power = 99),
    (w) => (w.nations[0].fortune.chest = "full"),
    (w) => (w.nations[0].unrestAfter = -4),
    (w) => (w.wars = [{ a: 1, b: 2, since: 1, score: 0, duration: 20, fallen: { nation: 9, since: 1 } }]),
  ]) {
    const bad = structuredClone(good);
    spoil(bad);
    assert.throws(() => restore(JSON.stringify(bad)), /not a valid Common Atlas world/);
  }
  assert.equal(validFortunes({ nations: [], wars: [], tick: 0 }), true);
});

test("taking stock ignores realms without land", () => {
  const world = board();
  world.nations.push({ id: 3, name: "Gone", land: 0, legalLand: 0, ce: 100, gold: 0, fortune: { power: 1 } });
  takeStock(world);
  assert.equal(world.nations[2].fortune, undefined);
  assert.ok(world.nations[0].fortune.power > 0);
});
