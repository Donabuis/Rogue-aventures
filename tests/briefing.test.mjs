import test from "node:test";
import assert from "node:assert/strict";
import { bandShare, briefingData, comparablePeriods, fallenBy, percent, powerHistory, stackOrder } from "../app/briefing.mjs";

// The fixture and the first test come from the 2.10 patch's own unit test.
const world = {
  tick: 8, w: 4, h: 2, owner: [1, 1, 2, 2, 1, 2, 2, 2], terrain: [1, 1, 1, 1, 1, 1, 1, 0],
  nations: [{ id: 1, name: "A", color: "#123456", land: 3 }, { id: 2, name: "B", color: "#abcdef", land: 4 }],
  events: [
    { id: 1, tick: 0, kind: "world", text: "start" }, { id: 2, tick: 4, kind: "war", text: "war" },
    { id: 3, tick: 5, kind: "peace", text: "peace" }, { id: 4, tick: 8, kind: "intent", text: "intent" },
    { id: 5, tick: 9, kind: "war", text: "future" },
  ],
};
const archive = {
  width: 2, height: 1, frames: [[0, [0, 1], "old"], [4, [0, 1], "mid"], [8, [0, 1], "new"]],
  palette: [[1, "A", "#123456"], [2, "B", "#abcdef"]], details: [[[5, 2]], [[4, 3]], [[3, 4]]],
};
const decode = (data) => (data === "mid" ? [1, 2] : [1, 1]);

test("recent change keeps every behaviour of 2.10", () => {
  const frozen = JSON.stringify(world);
  let a = briefingData(world, archive, 4, decode);
  assert.equal(a.start, 4);
  assert.equal(a.changed, 2);
  assert.equal(a.exact, true);
  assert.equal(a.rows.find((x) => x.id === 1).net, -1);
  assert.equal(a.rows.find((x) => x.id === 2).net, 1);
  assert.deepEqual(a.events.map((e) => e.id), [3]);
  assert.equal(a.source(0), 5);
  assert.equal(a.source(1), 7);
  a = briefingData(world, archive, 40, decode);
  assert.equal(a.start, 0);
  assert.equal(a.events.length, 2);
  assert.equal(a.rows.find((x) => x.id === 1).net, -2);
  a = briefingData(world, { ...archive, details: null }, 4, decode);
  assert.equal(a.exact, false);
  a = briefingData(world, archive, 4, () => { throw Error("bad"); });
  assert.equal(a.before, null);
  assert.equal(a.error, true);
  assert.equal(a.mw, 4);
  a = briefingData(world, null, 4, decode);
  assert.equal(a.before, null);
  assert.equal(a.rows.find((x) => x.id === 2).now, 4);
  a = briefingData({ ...world, tick: 0 }, archive, 4, decode);
  assert.equal(a.before, null);
  assert.equal(JSON.stringify(world), frozen, "the briefing never writes to the world");
});

test("periods are labelled with the time they really cover", () => {
  const thin = { frames: [[0], [128], [256], [384], [400]].map(([t]) => [t, [], ""]) };
  const labels = comparablePeriods({ tick: 400 }, thin).map((p) => p.label);
  assert.equal(new Set(labels).size, labels.length, "no two buttons show the same comparison");
  assert.equal(labels[0], "4 years", "the nearest map is four years old, so it does not claim one");
  assert.deepEqual(comparablePeriods({ tick: 0 }, { frames: [[0, [], ""]] }), []);
  assert.deepEqual(comparablePeriods({ tick: 9 }, null), []);
});

test("power history adds up and names who fell", () => {
  const h = powerHistory(world, archive, decode);
  assert.equal(h.moments.length, 3);
  assert.equal(h.moments[0].shares.get(1), 5 / 7);
  for (const m of h.moments) {
    const sum = h.bands.reduce((total, band) => total + bandShare(h, m, band), 0);
    assert.ok(Math.abs(sum - 1) < 1e-9, "bands cover the land once: " + sum);
  }
  const later = { ...archive, details: [[[5, 2]], [[4, 3]], [[0, 7]]] };
  assert.deepEqual(fallenBy(powerHistory(world, later, decode), 2).map((x) => x.name), ["A"]);
});

test("a crowded history gathers small realms and still adds up", () => {
  const palette = Array.from({ length: 20 }, (_, i) => [i + 1, "R" + (i + 1), "#123456"]);
  const totals = palette.map((_, i) => 40 - i);
  const sum = totals.reduce((a, b) => a + b, 0);
  const big = { tick: 4, w: sum, h: 1, terrain: new Uint8Array(sum).fill(1), owner: [], nations: [], events: [] };
  const h = powerHistory(big, { width: 1, height: 1, palette, frames: [[0, palette.map((_, i) => i), ""]], details: [[totals]] }, () => [1]);
  assert.equal(h.bands.length, 8);
  assert.equal(h.bands.at(-1).name, "Other realms");
  assert.ok(Math.abs(h.bands.reduce((t, b) => t + bandShare(h, h.moments[0], b), 0) - 1) < 1e-9);
});

test("damaged and missing archives are survivable", () => {
  assert.equal(powerHistory(world, null, decode), null);
  assert.equal(powerHistory(world, { ...archive, frames: [] }, decode), null);
  let calls = 0;
  const h = powerHistory(world, archive, (data) => { if (++calls === 2) throw Error("bad frame"); return decode(data); });
  assert.equal(h.moments.length, 2);
  const counted = powerHistory(world, { ...archive, details: undefined }, decode);
  assert.ok(counted.moments[1].shares.get(1) > 0, "older campaigns fall back to the small map");
});

test("percentages read naturally", () => {
  assert.equal(percent(0.004), "under 1%");
  assert.equal(percent(0), "0%");
  assert.equal(percent(0.267), "27%");
});

test("look-alike realms are not stacked together when it can be avoided", () => {
  const orange = [210, 127, 67], coral = [214, 106, 86], teal = [66, 210, 187], blue = [56, 107, 176];
  const order = stackOrder([{ id: 1, ink: orange }, { id: 2, ink: coral }, { id: 3, ink: teal }, { id: 4, ink: blue }]).map((b) => b.id);
  assert.equal(order[0], 1, "the most established realm still forms the base");
  assert.ok(Math.abs(order.indexOf(1) - order.indexOf(2)) > 1, String(order));
  assert.deepEqual(stackOrder([]), []);
});
