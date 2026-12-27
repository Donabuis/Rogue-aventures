// Worlds saved before 2.11 must keep simulating exactly as they always have.
// These fingerprints were recorded from the unmodified 2.09.0 APK.
import test from "node:test";
import assert from "node:assert/strict";
import { newWorld, play, fingerprint, reload } from "./world.mjs";

const recorded = [
  ["europe", "reg-1", 400, "33cb013ee3bbabeb"],
  ["wild-continents", "reg-2", 300, "3d2ea6253b6c1a0d"],
  ["wild-islands", "reg-3", 300, "f99406333e389763"],
  ["riftlands", "reg-4", 300, "3be05f7ad3b6b33a"],
];

for (const [map, seed, seasons, expected] of recorded)
  test(`${map} under steady borders matches 2.09.0 after ${seasons} seasons`, () => {
    assert.equal(fingerprint(play(newWorld(seed, map), seasons)), expected);
  });

test("steady worlds never pick up rise-and-fall state", () => {
  const world = reload(play(newWorld("steady"), 80));
  assert.equal(world.fortunes, undefined);
  assert.ok(world.nations.every((n) => n.fortune === undefined && n.unrestAfter === undefined));
  assert.ok(world.wars.every((w) => w.fallen === undefined));
});
