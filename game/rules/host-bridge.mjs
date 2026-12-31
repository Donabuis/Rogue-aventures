// Native host bridge.
//
// The Godot client does not load app.mjs (the web page's script). This module is the
// equivalent entry point for a native host: it starts worlds the same way the page
// does, advances seasons with the same post-season hooks, and hands the client compact
// JSON views of the state it needs to draw.
//
// Everything that decides what happens in the game still lives in the rule modules
// imported below; nothing here changes an outcome.
import { step, command, snapshot, restore, frontierPairs } from "./engine.mjs";
import { startObserverWorld, startScenario, scenarios, observerWorlds } from "./scenarios.mjs";
import { initStudio, installRegionalPacks, checkFormations, flagSVG } from "./studio.mjs";
import { openConcord } from "./concord.mjs";
import { startHistory } from "./living-history.mjs";
import { useFortunes } from "./fortunes.mjs";
import { separateColors } from "./heraldry.mjs";
import { landInk } from "./inks.mjs";
import { advanceCampaign, validateCampaignData, getCampaign } from "./campaign.mjs";
import { prepareSettlements } from "./settlements.mjs";
import { scaleEarth } from "./world-scale.mjs";
import { wildWorlds } from "./wild-worlds.mjs";
import { worldSizes } from "./world-sizes.mjs";
import { smartClock } from "./smart-clock.mjs";

let w = null; // the live world
let moves = []; // front moves reported by the engine during the last season
let clock = null; // Smart Mode's adaptive clock, when it is on
let cued = false; // the clock chose a new story during the last season() call

const json = (v) => JSON.stringify(v);

// ---------------------------------------------------------------- catalogue
export function catalogue() {
  return json({
    worlds: observerWorlds.map(({ id, name, style, seed, brief }) => ({ id, name, style, seed, brief })),
    wild: wildWorlds.map(({ id, name, style, seed, brief }) => ({ id, name, style, seed, brief })),
    sizes: worldSizes.map(({ id, name, w, h, nations }) => ({ id, name, w, h, nations })),
    scenarios: scenarios.map(({ id, name, nation, style, brief, opening }) => ({ id, name, nation, style, brief, opening })),
  });
}

// ---------------------------------------------------------------- starting a world
// Mirrors the page's start routine: scenario or observer world, optional Earth scaling,
// settlement modes, charter packs, concord, border evidence, living history, fortunes.
export function open(optionsJson) {
  const o = JSON.parse(optionsJson || "{}");
  const mapId = o.mapId || "europe";
  const scenario = o.scenario ? scenarios.find((s) => s.id === o.scenario) : null;
  if (o.scenario && !scenario) throw Error("Campaign not found.");
  let world = scenario ? startScenario(scenario.id) : startObserverWorld(mapId, o.seed || undefined, o.size || "standard", !o.cells);
  if (scenario && !o.play) {
    const r = command(world, "possess", { nation: 0 });
    if (!r.ok) throw Error(r.message);
  }
  if (o.large && mapId === "earth") world = scaleEarth(world);
  if (o.cells) prepareSettlements(world, { cells: o.cells, mode: o.blank ? "blank" : "towns" });
  if (!scenario) installRegionalPacks(world, { chronicles: true, alternate: !!o.alternate });
  if (o.tiers) world.enabledTiers = o.tiers;
  if (!scenario) openConcord(world);
  if (!scenario) world.borderEvidence = 1;
  startHistory(world);
  if (!scenario && o.rules !== "steady") useFortunes(world, true);
  w = world;
  moves = [];
  clock = null;
  return header();
}

// Loads a campaign save (the page's "common-atlas-save" JSON; the host unwraps the gzip container).
export function load(saveJson) {
  const e = JSON.parse(saveJson);
  if (!e || e.format !== "common-atlas-save" || e.version !== 1 || !e.world) throw Error("This file is not a Common Atlas campaign save.");
  const world = restore(e.world);
  world.borderEvidence = 1;
  initStudio(world);
  validateCampaignData(world);
  startHistory(world);
  w = world;
  moves = [];
  clock = null;
  return json({ ...JSON.parse(header()), view: e.view || {} });
}

// Opens one of the shipped story bookmarks (the unwrapped record: world, replay and the
// story's own pointers). Mirrors the page: restore, charters, living history, then point
// the client at the story's place and people.
export function openStory(recordJson) {
  const { world: saved, replay, ...meta } = JSON.parse(recordJson);
  const world = initStudio(restore(saved));
  startHistory(world);
  w = world;
  moves = [];
  clock = null;
  const journey = meta.market || meta.union || meta.journey;
  const nation =
    meta.chart?.owner ||
    journey?.owner ||
    meta.bid?.owner ||
    meta.political ||
    meta.cultural?.owner ||
    meta.homecoming?.owner ||
    meta.knowledge?.recipient ||
    meta.chapter?.owner ||
    meta.meeting?.a ||
    world.owner[meta.province?.cell] ||
    world.nations[0].id;
  let cell =
    meta.chart?.cell ??
    journey?.cell ??
    meta.cultural?.cell ??
    meta.homecoming?.cell ??
    meta.knowledge?.cell ??
    meta.chapter?.cell ??
    meta.province?.cell ??
    -1;
  if (meta.meeting && !meta.bid) cell = world.events[meta.meeting.last - 1]?.cell ?? cell;
  return json({ ...JSON.parse(header()), focus: { nation: nation || 0, cell: cell ?? -1 } });
}

export function save(viewJson) {
  return json({
    format: "common-atlas-save",
    version: 1,
    updated: new Date().toISOString(),
    view: viewJson ? JSON.parse(viewJson) : {},
    world: snapshot(w),
  });
}

// ---------------------------------------------------------------- advancing time
// One call = the page's per-season routine: engine step, charter checks, colour
// separation every year (or right after a formation), campaign progress.
export function season(count) {
  const n = count || 1;
  moves = [];
  cued = false;
  for (let k = 0; k < n; k++) {
    const before = w.events.length;
    step(w, 1, undefined, (war, from, to, actor) => {
      if (moves.length < 512) moves.push(from, to, actor);
    });
    checkFormations(w);
    if (w.tick % 4 === 0 || w.events.at(-1)?.kind === "formation") separateColors(w, frontierPairs(w));
    advanceCampaign(w);
    // Smart Mode looks at what the season produced and may pick a story to dwell on.
    if (clock && clock.observe(before, w.player || 0, "", false)) {
      cued = true;
      break;
    }
  }
  return w.tick;
}

// ---------------------------------------------------------------- Smart Mode
// The same adaptive clock the web client uses: it sets the pace (slow for a story, fast
// through quiet years) and names the event worth watching.
export function smart(on) {
  clock = on ? smartClock(w, { guided: true, plan: {} }) : null;
  cued = false;
  return clockState();
}

export function smartAdvance(ms) {
  if (clock && ms > 0) clock.advance(ms);
  return clockState();
}

function clockState() {
  if (!clock) return "null";
  const c = clock.cue;
  return json({
    rate: clock.rate || 1,
    reason: clock.reason || "",
    fraction: clock.fractionRemaining || 0,
    cued,
    cue: c
      ? {
          cell: c.item.cell ?? -1,
          text: c.item.text || "",
          label: c.item.label || "",
          kind: c.item.kind || "",
          why: c.why || "",
          tick: c.item.tick ?? w.tick,
        }
      : null,
  });
}

export function act(type, argsJson) {
  const r = command(w, type, argsJson ? JSON.parse(argsJson) : {});
  return json(r);
}

// ---------------------------------------------------------------- views for the client
export function world() {
  return w;
}

function header() {
  return json({
    mapId: w.mapId,
    mapName: w.mapName,
    w: w.w,
    h: w.h,
    wrapX: !!w.wrapX,
    seed: w.seed,
    tick: w.tick,
    player: w.player,
    settled: !!w.settled,
    settlements: !!w.settlements,
    scenario: w.scenario || "",
    regions: w.regions.map((r) => ({ id: r.id, name: r.name })),
    seaLabels: w.seaLabels || [],
    credit: w.geographyCredit || "",
  });
}

const seasons = ["Spring", "Summer", "Autumn", "Winter"];

// Light per-season state: everything the HUD, labels and panels read.
export function frame() {
  const cityCount = new Map();
  for (const c of w.cities) {
    const o = w.owner[c.cell];
    cityCount.set(o, (cityCount.get(o) || 0) + 1);
  }
  return json({
    tick: w.tick,
    year: Math.floor(w.tick / 4) + 1,
    season: seasons[w.tick % 4],
    player: w.player,
    events: w.events.length,
    nations: w.nations.map((n) => ({
      id: n.id,
      name: n.name,
      color: n.color,
      ink: landInk(n.color),
      culture: n.culture || "",
      doctrine: n.doctrine || "",
      capital: n.capital || 0,
      flag: n.flag || null,
      gold: n.gold || 0,
      ce: n.ce || 0,
      land: n.land || 0,
      legalLand: n.legalLand || 0,
      alive: !!n.alive,
      isTown: !!n.isTown,
      government: typeof n.government === "string" ? n.government : "",
      cities: cityCount.get(n.id) || 0,
      stance: n.order?.stance || "",
    })),
    cities: w.cities.map((c) => ({
      id: c.id,
      name: c.localName || c.name,
      cell: c.cell,
      region: c.region || 0,
      core: c.core || 0,
      owner: w.owner[c.cell],
      dormant: !!c.dormant,
    })),
    wars: w.wars.map((x) => ({ a: x.a, b: x.b, since: x.since || 0, score: x.score || 0, cause: x.cause || "", objective: x.objective ?? -1 })),
    alliances: w.alliances.map((x) => ({ a: x.a, b: x.b })),
    truces: w.truces.map((x) => ({ a: x.a, b: x.b, until: x.until || 0 })),
    moves,
  });
}

function safe(f) {
  try {
    return f();
  } catch {
    return null;
  }
}

// The nation's flag as SVG markup, drawn by the same routine the web client uses.
export function flag(id) {
  const n = w.nations.find((x) => x.id === id);
  return n?.flag ? flagSVG(n.flag) : "";
}

export function eventsSince(index) {
  const out = [];
  for (let i = Math.max(0, index | 0); i < w.events.length; i++) {
    const e = w.events[i];
    out.push({
      i,
      tick: e.tick || 0,
      kind: e.kind || "",
      text: e.text || "",
      actors: e.actors || [],
      cell: e.cell ?? -1,
      cause: e.cause || "",
    });
  }
  return json(out);
}

export function nationDetail(id) {
  const n = w.nations.find((x) => x.id === id);
  if (!n) return "null";
  const wars = w.wars.filter((x) => x.a === id || x.b === id).map((x) => ({ with: x.a === id ? x.b : x.a, since: x.since, score: x.a === id ? x.score : -x.score }));
  const allies = w.alliances.filter((x) => x.a === id || x.b === id).map((x) => (x.a === id ? x.b : x.a));
  const cities = w.cities.filter((c) => w.owner[c.cell] === id).map((c) => ({ id: c.id, name: c.localName || c.name, cell: c.cell, core: c.core === id, capital: n.capital === c.id }));
  return json({
    id: n.id,
    name: n.name,
    color: n.color,
    culture: n.culture,
    doctrine: n.doctrine,
    flag: n.flag,
    gold: n.gold,
    ce: n.ce,
    land: n.land,
    legalLand: n.legalLand,
    alive: n.alive,
    lore: n.lore || "",
    order: n.order || null,
    government: n.government || "",
    wars,
    allies,
    cities,
    campaign: safe(() => getCampaign(w, id)) || null,
  });
}

// ---------------------------------------------------------------- verification
// A hash of the complete world state (every field of every object, every cell array).
// Two hosts that ran the same seasons must report the same value; the native build's
// test harness compares it with the reference engine.
export function digest() {
  let h1 = 0x811c9dc5,
    h2 = 0x2545f491;
  const add = (c) => {
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul((h2 + c) | 0, 2246822519) ^ (h2 >>> 13);
  };
  const str = (s) => {
    for (let i = 0; i < s.length; i++) add(s.charCodeAt(i));
    add(255);
  };
  const f64 = new Float64Array(1),
    u32 = new Uint32Array(f64.buffer);
  const visit = (v) => {
    if (v === null || v === undefined || typeof v === "function") return add(1);
    const t = typeof v;
    if (t === "boolean") return add(v ? 3 : 2);
    if (t === "number") {
      if (Number.isInteger(v) && Math.abs(v) < 2147483648) {
        add(4);
        add(v | 0);
      } else {
        f64[0] = v;
        add(5);
        add(u32[0]);
        add(u32[1]);
      }
      return;
    }
    if (t === "string") {
      add(6);
      return str(v);
    }
    if (ArrayBuffer.isView(v)) {
      add(7);
      const b = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      for (let i = 0; i < b.length; i++) add(b[i]);
      return;
    }
    if (Array.isArray(v)) {
      add(8);
      add(v.length);
      for (const x of v) visit(x);
      return;
    }
    if (v instanceof Set) return visit([...v]);
    if (v instanceof Map) return visit(Object.fromEntries([...v].map(([k, x]) => [String(k), x])));
    add(9);
    for (const k of Object.keys(v).sort()) {
      const x = v[k];
      if (x === undefined || x === null || typeof x === "function") continue;
      str(k);
      visit(x);
    }
  };
  visit(w);
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}
