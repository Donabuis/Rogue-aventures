// Builds worlds the way the app does when a player starts one.
import { createHash } from "node:crypto";
import { step, snapshot, restore, frontierPairs } from "../app/engine.mjs";
import { startObserverWorld } from "../app/scenarios.mjs";
import { installRegionalPacks, checkFormations } from "../app/studio.mjs";
import { openConcord } from "../app/concord.mjs";
import { startHistory } from "../app/living-history.mjs";
import { prepareSettlements } from "../app/settlements.mjs";
import { useFortunes } from "../app/fortunes.mjs";
import { separateColors } from "../app/heraldry.mjs";

export function newWorld(seed, map = "europe", { fortunes = false, size = "standard", towns = 0 } = {}) {
  const world = startObserverWorld(map, seed, size, !towns);
  if (towns) {
    const every = Math.ceil(world.cities.length / towns);
    prepareSettlements(world, { cells: world.cities.filter((_, i) => i % every === 0).map((c) => c.cell), mode: "towns" });
  }
  installRegionalPacks(world, { chronicles: true, alternate: false });
  openConcord(world);
  world.borderEvidence = 1;
  startHistory(world);
  if (fortunes) useFortunes(world, true);
  return world;
}

export function play(world, seasons, { colors = false } = {}) {
  for (let i = 0; i < seasons; i++) {
    step(world, 1);
    checkFormations(world);
    if (colors && world.tick % 4 === 0) separateColors(world, frontierPairs(world));
  }
  return world;
}

export const save = (world) => JSON.stringify(snapshot(world));
export const reload = (world) => restore(save(world));
export const fingerprint = (world) => createHash("sha256").update(save(world)).digest("hex").slice(0, 16);
export const living = (world) => world.nations.filter((n) => n.land > 0);
