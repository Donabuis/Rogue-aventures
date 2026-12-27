import test from "node:test";
import assert from "node:assert/strict";
import { ALIKE, TWINS, inkDistance, separateColors } from "../app/heraldry.mjs";
import { landInk } from "../app/inks.mjs";
import { frontierPairs } from "../app/engine.mjs";
import { newWorld, play, living } from "./world.mjs";

const gap = (a, b) => inkDistance(landInk(a.color), landInk(b.color));
const realm = (id, color, land = 10) => ({ id, color, land, flag: { colors: [color, "#ffffff", "#000000"] } });

test("neighbours with the same colour are told apart, and the smaller one changes", () => {
  const world = { player: 0, nations: [realm(1, "#aabe76", 90), realm(2, "#aabe76", 20)] };
  assert.deepEqual(separateColors(world, [[1, 2]]).map((n) => n.id), [2]);
  assert.ok(gap(...world.nations) >= ALIKE);
  assert.equal(world.nations[1].flag.colors[0], world.nations[1].color, "its flag follows");
  assert.equal(separateColors(world, [[1, 2]]).length, 0, "and it settles");
});

test("the realm being played keeps its colour", () => {
  const world = { player: 2, nations: [realm(1, "#aabe76", 90), realm(2, "#aabe76", 20)] };
  separateColors(world, [[1, 2]]);
  assert.equal(world.nations[1].color, "#aabe76");
});

test("distant twins are separated too", () => {
  const world = { player: 0, nations: [realm(1, "#4dabcb"), realm(2, "#e6b045"), realm(3, "#4dabcb", 5)] };
  separateColors(world, [[1, 2], [2, 3]]);
  assert.ok(gap(world.nations[0], world.nations[2]) >= TWINS);
});

test("borders stay readable through two centuries of formations and conquest", () => {
  for (const [map, seed] of [["europe", "ink-1"], ["wild-mainland", "ink-2"]]) {
    const world = newWorld(seed, map, { fortunes: true });
    for (let decade = 0; decade < 20; decade++) {
      play(world, 40, { colors: true });
      const by = new Map(living(world).map((n) => [n.id, n]));
      for (const [a, b] of frontierPairs(world))
        assert.ok(gap(by.get(a), by.get(b)) >= 28, `${by.get(a).name} and ${by.get(b).name} look alike in Year ${decade * 10 + 10}`);
    }
  }
});
