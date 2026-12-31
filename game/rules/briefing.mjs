// World briefing: a read-only review of the world being watched.
//
// "Recent change" compares today's borders with an earlier recorded map (added
// in 2.10). "Through history" draws every realm's share of the land since the
// first recorded season, and shows the borders and the headline of any moment.
// Everything comes from the replay archive already kept in the campaign file.

import { landInk } from "./inks.mjs";
import { inkDistance } from "./heraldry.mjs";
import { risesAndFalls, standing } from "./fortunes.mjs";

const SEASONS = ["Spring", "Summer", "Autumn", "Winter"];
const QUIET = new Set(["intent", "fleet", "world"]);
const NAMED = 7; // realms drawn by name, the rest are gathered as "Other realms"
const OTHER = 0;
const OTHER_INK = [128, 141, 146];

const KINDS = {
  war: "Conflict", battle: "Conflict", capture: "Conflict", raid: "Conflict", revolt: "Conflict",
  landing: "Conflict", siege: "Conflict", strike: "Conflict", challenge: "Conflict",
  peace: "Diplomacy", alliance: "Diplomacy", coalition: "Diplomacy", trade: "Diplomacy", accord: "Diplomacy",
  truce: "Diplomacy", marriage: "Diplomacy", marketpact: "Diplomacy", renewal: "Diplomacy", dissolution: "Diplomacy",
};

const year = (tick) => 1 + Math.floor(tick / 4);
const season = (tick) => SEASONS[tick % 4] + " of Year " + year(tick);
const count = (n) => n.toLocaleString("en-US");
const signed = (n) => (n > 0 ? "+" + count(n) : n < 0 ? "−" + count(-n) : "0");
const css = (ink) => "rgb(" + ink.map(Math.round).join(",") + ")";
export const percent = (share) => (share > 0 && share < 0.01 ? "under 1%" : Math.round(share * 100) + "%");

// --- Data -----------------------------------------------------------------

export function briefingData(world, archive, span, decode) {
  const end = world.tick,
    target = Math.max(0, end - span),
    size = world.owner.length;
  const frames = archive?.width > 0 && archive?.height > 0 ? archive.frames || [] : [];
  let index = frames.findLastIndex((f) => f[0] <= target && f[0] < end);
  if (index < 0) index = frames.findIndex((f) => f[0] < end);
  let before = null,
    start = target,
    palette = [],
    error = false,
    oldTotals = null,
    mw = world.w,
    mh = world.h;
  if (index >= 0)
    try {
      const frame = frames[index];
      palette = frame[1].map((i) => archive.palette[i]);
      if (palette.some((p) => !p || !Number.isInteger(p[0]))) throw Error("Invalid palette");
      mw = archive.width;
      mh = archive.height;
      before = owners(frame, palette, mw * mh, decode);
      oldTotals = exactTotals(archive, index, palette);
      start = frame[0];
    } catch {
      before = null;
      error = true;
      mw = world.w;
      mh = world.h;
    }
  const rows = new Map();
  const row = (id) => {
    if (!rows.has(id)) rows.set(id, { id, now: 0, old: 0, gain: 0, loss: 0 });
    return rows.get(id);
  };
  let changed = 0,
    sampled = 0;
  for (let i = 0; i < size; i++) if (world.terrain[i] && world.owner[i] > 0) row(world.owner[i]).now++;
  const source = sampler(world, mw, mh);
  if (before)
    for (let i = 0; i < before.length; i++) {
      const j = source(i),
        a = before[i],
        b = world.terrain[j] && world.owner[j] > 0 ? world.owner[j] : 0;
      if (a || b) sampled++;
      if (a !== b) {
        changed++;
        if (a) row(a).loss++;
        if (b) row(b).gain++;
      }
    }
  if (oldTotals) for (const [id, total] of oldTotals) if (total) row(id).old = total;
  const events = world.events.filter(
    (e, i) =>
      e && e.id === i + 1 && e.tick <= end && (before ? e.tick > start : e.tick >= start) && e.text && !QUIET.has(e.kind),
  );
  const names = new Map(palette.map((p) => [p[0], { name: p[1], color: p[2] }]));
  for (const n of world.nations) names.set(n.id, n);
  return {
    before,
    start,
    end,
    changed,
    sampled,
    error,
    events,
    names,
    mw,
    mh,
    source,
    exact: !!oldTotals,
    rows: [...rows.values()]
      .map((x) => ({ ...x, net: oldTotals ? x.now - x.old : x.gain - x.loss }))
      .sort((a, b) =>
        before
          ? Math.abs(b.net) - Math.abs(a.net) || b.gain + b.loss - a.gain - a.loss || b.now - a.now
          : a.now === b.now
            ? a.id - b.id
            : b.now - a.now,
      ),
  };
}

function owners(frame, palette, size, decode) {
  const cells = decode(frame[2], size, palette.length),
    ids = new Int32Array(size);
  for (let i = 0; i < size; i++) ids[i] = cells[i] ? palette[cells[i] - 1][0] : 0;
  return ids;
}

function exactTotals(archive, index, palette) {
  const totals = archive.details?.[index]?.[0];
  return Array.isArray(totals) &&
    totals.length === palette.length &&
    totals.every((n) => Number.isInteger(n) && n >= 0)
    ? new Map(palette.map((p, i) => [p[0], totals[i]]))
    : null;
}

// The archive thins out as a world ages, so "the last year" may not exist. These
// are the comparisons it can really make, each labelled with its true length.
export function comparablePeriods(world, archive) {
  const frames = (archive?.frames || []).filter((f) => f[0] < world.tick),
    found = new Map();
  for (const seasons of [4, 16, 40, 100, 240]) {
    const frame = frames.findLast((f) => f[0] <= world.tick - seasons) || frames[0];
    if (!frame || found.has(frame[0])) continue;
    const years = Math.max(1, Math.round((world.tick - frame[0]) / 4));
    found.set(frame[0], { span: world.tick - frame[0], label: years === 1 ? "1 year" : years + " years" });
  }
  return [...found.values()].slice(0, 4);
}

// Maps a cell of the small archived map to the same place in the world.
const sampler = (world, mw, mh) => (i) =>
  Math.min(world.h - 1, Math.floor(((Math.floor(i / mw) + 0.5) * world.h) / mh)) * world.w +
  Math.min(world.w - 1, Math.floor((((i % mw) + 0.5) * world.w) / mw));

// Every recorded moment with each realm's share of the world's land.
export function powerHistory(world, archive, decode) {
  const size = (archive?.width || 0) * (archive?.height || 0);
  let land = 0;
  for (let i = 0; i < world.terrain.length; i++) if (world.terrain[i]) land++;
  if (!size || !land || !Array.isArray(archive.frames)) return null;
  const moments = [];
  for (const [index, frame] of archive.frames.entries())
    try {
      const palette = frame[1].map((i) => archive.palette[i]);
      if (frame[0] > world.tick || palette.some((p) => !p || !Number.isInteger(p[0]))) continue;
      const cells = owners(frame, palette, size, decode);
      let totals = exactTotals(archive, index, palette),
        whole = land;
      if (!totals) {
        // Older campaigns kept only the small map, so count that instead.
        totals = new Map(palette.map((p) => [p[0], 0]));
        for (const id of cells) if (id) totals.set(id, totals.get(id) + 1);
        whole = (land * size) / world.terrain.length;
      }
      const shares = new Map();
      for (const [id, total] of totals) if (total) shares.set(id, Math.min(1, total / whole));
      const event = Array.isArray(frame[3]) ? frame[3] : null,
        link = archive.details?.[index]?.[2]?.[2];
      moments.push({
        tick: frame[0],
        shares,
        cells,
        names: new Map(palette.map((p) => [p[0], p[1]])),
        headline: event ? { tick: event[0], text: event[1], id: world.events[link - 1]?.id === link ? link : 0 } : null,
      });
    } catch {
      // A damaged frame is skipped. The rest of the history still reads.
    }
  if (!moments.length) return null;

  const peak = new Map(),
    total = new Map(),
    last = new Map();
  for (const m of moments)
    for (const [id, share] of m.shares) {
      peak.set(id, Math.max(peak.get(id) || 0, share));
      total.set(id, (total.get(id) || 0) + share);
      last.set(id, m.names.get(id));
    }
  const colors = new Map(archive.palette.map((p) => [p[0], p[2]])),
    living = new Map(world.nations.map((n) => [n.id, n]));
  const describe = (id) => ({
    id,
    name: living.get(id)?.land ? living.get(id).name : last.get(id) || living.get(id)?.name || "Realm " + id,
    ink: landInk(living.get(id)?.color || colors.get(id)),
  });
  const ranked = [...peak].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([id]) => id);
  const named = ranked.slice(0, ranked.length === NAMED + 1 ? NAMED + 1 : NAMED);
  const bands = stackOrder(named.sort((a, b) => total.get(b) - total.get(a) || a - b).map(describe));
  if (ranked.length > bands.length) bands.push({ id: OTHER, name: "Other realms", ink: OTHER_INK });
  return { moments, bands, realms: new Map(ranked.map((id) => [id, describe(id)])), width: archive.width, height: archive.height };
}

// Realms that held the most land for longest form the base, but two that look
// alike are never stacked together. Colours stay those of the map.
export function stackOrder(realms) {
  const waiting = realms.slice(),
    stack = [];
  while (waiting.length) {
    const below = stack.at(-1),
      apart = (realm) => (below ? inkDistance(realm.ink, below.ink) : Infinity);
    let next = waiting.findIndex((realm) => apart(realm) >= 70);
    if (next < 0) next = waiting.indexOf(waiting.reduce((a, b) => (apart(b) > apart(a) ? b : a)));
    stack.push(...waiting.splice(next, 1));
  }
  return stack;
}

export function bandShare(history, moment, band) {
  if (band.id !== OTHER) return moment.shares.get(band.id) || 0;
  let rest = 0;
  for (const [id, share] of moment.shares) if (!history.bands.some((b) => b.id === id)) rest += share;
  return rest;
}

// Realms that stood earlier in the record but hold no land at this moment.
export function fallenBy(history, index) {
  const now = history.moments[index].shares,
    gone = new Map();
  for (let i = 0; i < index; i++)
    for (const [id, share] of history.moments[i].shares)
      if (!now.has(id) && share >= 0.015) gone.set(id, { name: history.moments[i].names.get(id), last: i });
  return [...gone.values()].sort((a, b) => a.last - b.last);
}

// --- Screen ----------------------------------------------------------------

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const svg = (tag, attributes) => {
  const n = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, value] of Object.entries(attributes)) n.setAttribute(k, value);
  return n;
};
const button = (text, act, cls = "brief-button") => {
  const n = el("button", cls, text);
  n.type = "button";
  n.onclick = act;
  return n;
};
const swatch = (ink) => {
  const n = el("i", "brief-swatch");
  n.style.background = css(ink);
  return n;
};
const luminous = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b > 138;

// Where a name fits entirely inside its band, or null when it does not.
let pen;
function labelSpot(text, moments, low, high, x, y, [left, right]) {
  pen ??= document.createElement("canvas").getContext("2d");
  pen.font = "600 11.5px DM, sans-serif";
  const half = pen.measureText(text).width / 2 + 6;
  const at = (values, px) => {
    let i = 1;
    while (i < moments.length - 1 && x(moments[i].tick) < px) i++;
    const a = x(moments[i - 1].tick),
      b = x(moments[i].tick),
      t = b > a ? Math.max(0, Math.min(1, (px - a) / (b - a))) : 0;
    return values[i - 1] + (values[i] - values[i - 1]) * t;
  };
  let best = null;
  for (const m of moments) {
    const centre = Math.max(left + half, Math.min(right - half, x(m.tick)));
    if (centre - half < left - 0.5) return null;
    let top = -Infinity,
      bottom = Infinity;
    for (let step = 0; step <= 12; step++) {
      const px = centre - half + (2 * half * step) / 12;
      top = Math.max(top, y(at(high, px)));
      bottom = Math.min(bottom, y(at(low, px)));
    }
    if (bottom - top >= 15 && (!best || bottom - top > best.room))
      best = { room: bottom - top, x: centre, y: (top + bottom) / 2 + 4 };
  }
  return best;
}

function paintMap(canvas, width, height, colorAt) {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d"),
    img = ctx.createImageData(width, height);
  for (let i = 0; i < width * height; i++) {
    const [r, g, b] = colorAt(i);
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

// The cell of the small map under a tap, or -1.
function cellAt(event, width, height) {
  const box = event.currentTarget.getBoundingClientRect(),
    scale = Math.min(box.width / width, box.height / height);
  const x = Math.floor((event.clientX - box.left - (box.width - width * scale) / 2) / scale),
    y = Math.floor((event.clientY - box.top - (box.height - height * scale) / 2) / scale);
  return x < 0 || y < 0 || x >= width || y >= height ? -1 : y * width + x;
}

const SEA = [21, 51, 67],
  WILD = [119, 130, 109];
const dim = (ink, keep) => ink.map((v, i) => Math.round(v * keep + [20, 44, 58][i] * (1 - keep)));

export function mountBriefing(api) {
  function open() {
    const world = api.world();
    if (!world) return;
    const archive = api.archive(),
      history = powerHistory(world, archive, api.decode);
    api.dialog("World briefing", (root, dialog) => {
      dialog.classList.add("briefing");
      const tabs = el("div", "pv-tabs brief-tabs"),
        page = el("div", "brief-page");
      tabs.setAttribute("role", "group");
      tabs.setAttribute("aria-label", "Briefing");
      const views = [
        ["history", "Through history", () => historyPage(page, world, history, dialog)],
        ["recent", "Recent change", () => recentPage(page, world, archive, dialog)],
      ];
      const show = (name) => {
        for (const [i, [id]] of views.entries()) tabs.children[i].setAttribute("aria-pressed", String(id === name));
        page.replaceChildren();
        root.scrollTop = dialog.scrollTop = 0;
        views.find(([id]) => id === name)[2]();
      };
      for (const [id, label] of views) tabs.append(button(label, () => show(id), ""));
      root.append(tabs, page);
      show(history?.moments.length > 2 ? "history" : "recent");
    });
  }

  function watch(world, dialog, id, list) {
    return button("Watch ›", () => {
      if (api.world() !== world || world.events[id - 1]?.id !== id) return;
      dialog.close();
      api.replay(id, list);
    });
  }

  // Through history ----------------------------------------------------------
  function historyPage(root, world, history, dialog) {
    if (!history || history.moments.length < 2) {
      root.append(el("p", "brief-note", "The first maps are still being drawn. Come back after a few seasons."));
      return;
    }
    const { moments, bands, realms, width, height } = history,
      first = moments[0].tick,
      final = moments.at(-1).tick;
    let index = moments.length - 1,
      selected = 0;

    const intro = el("div", "brief-lead"),
      leader = [...moments.at(-1).shares].sort((a, b) => b[1] - a[1])[0],
      lost = fallenBy(history, moments.length - 1);
    intro.append(
      el("strong", "", world.mapName || "This world"),
      el(
        "p",
        "",
        (leader ? realms.get(leader[0]).name + " leads with " + percent(leader[1]) + " of the land." : "") +
          (lost.length === 1 ? " One realm has fallen." : lost.length ? " " + lost.length + " realms have fallen." : ""),
      ),
    );

    const card = el("section", "brief-card"),
      plot = el("div", "brief-plot"),
      ruler = el("input", "brief-ruler"),
      moment = el("div", "brief-moment");
    ruler.type = "range";
    ruler.min = "0";
    ruler.max = String(moments.length - 1);
    ruler.step = "1";
    ruler.setAttribute("aria-label", "Moment in history");
    moment.setAttribute("aria-live", "polite");
    card.append(el("h3", "", "Balance of power"), el("p", "brief-sub", "Share of all land. Drag to travel through time."), plot, ruler, moment);

    const board = el("div", "brief-grid"),
      chart = el("section", "brief-card"),
      list = el("section", "brief-card"),
      heading = el("h3"),
      map = el("canvas", "brief-map"),
      caption = el("p", "brief-sub", "Tap a realm to follow it through time."),
      listing = el("h3"),
      rows = el("div", "brief-rows"),
      gone = el("p", "brief-sub");
    map.setAttribute("role", "img");
    chart.append(heading, map, caption);
    list.append(listing, rows, gone);
    board.append(chart, list);
    root.append(intro, card, board);

    const reports = moments.map((m) => m.headline?.id).filter(Boolean);
    let cursor, geometry;

    const pick = (id) => {
      selected = selected === id ? 0 : id;
      draw();
      update();
    };
    const travel = (next) => {
      next = Math.max(0, Math.min(moments.length - 1, next));
      if (next === index) return;
      index = next;
      update();
    };

    function draw() {
      const w = Math.max(240, Math.round(plot.clientWidth || 340)),
        h = 172,
        left = 32,
        right = 6,
        top = 8,
        bottom = 22;
      const x = (tick) => left + ((w - left - right) * (tick - first)) / Math.max(1, final - first),
        y = (share) => top + (h - top - bottom) * (1 - share);
      geometry = { x, w };
      const art = svg("svg", { viewBox: `0 0 ${w} ${h}`, width: "100%", height: h, "aria-hidden": "true" });
      for (const line of [0, 0.5, 1]) {
        art.append(svg("line", { x1: left, x2: w - right, y1: y(line), y2: y(line), class: "brief-grid-line" }));
        const label = svg("text", { x: left - 5, y: y(line) + 4, "text-anchor": "end", class: "brief-axis" });
        label.textContent = line * 100 + "%";
        art.append(label);
      }
      const base = moments.map(() => 0),
        labels = [];
      for (const band of bands) {
        const low = base.slice(),
          high = moments.map((m, i) => (base[i] += bandShare(history, m, band)));
        const up = moments.map((m, i) => x(m.tick).toFixed(1) + " " + y(high[i]).toFixed(1)),
          down = moments.map((m, i) => x(m.tick).toFixed(1) + " " + y(low[i]).toFixed(1)).reverse();
        const chosen = !selected || selected === band.id || (band.id === OTHER && !bands.some((b) => b.id === selected));
        const shape = svg("path", {
          d: "M" + up.join("L") + "L" + down.join("L") + "Z",
          fill: css(chosen ? band.ink : dim(band.ink, 0.28)),
          class: "brief-band",
        });
        art.append(shape);
        const spot = labelSpot(band.name, moments, low, high, x, y, [left, w - right]);
        if (spot) labels.push({ ...spot, text: band.name, dark: luminous(band.ink), faded: !chosen });
      }
      for (const item of labels.sort((a, b) => b.room - a.room).slice(0, 5)) {
        const label = svg("text", {
          x: item.x,
          y: item.y,
          "text-anchor": "middle",
          class: "brief-label" + (item.dark && !item.faded ? " dark" : ""),
          opacity: item.faded ? 0.55 : 1,
        });
        label.textContent = item.text;
        art.append(label);
      }
      const span = year(final) - year(first);
      for (const [tick, anchor] of span > 1 ? [[first, "start"], [(first + final) / 2, "middle"], [final, "end"]] : [[first, "start"], [final, "end"]]) {
        const label = svg("text", { x: x(tick), y: h - 6, "text-anchor": anchor, class: "brief-axis" });
        label.textContent = "Year " + year(Math.round(tick));
        art.append(label);
      }
      cursor = svg("g", { class: "brief-cursor" });
      cursor.append(svg("line", { x1: 0, x2: 0, y1: top - 4, y2: h - bottom }), svg("circle", { cx: 0, cy: top - 3, r: 4 }));
      art.append(cursor);
      plot.replaceChildren(art);
      place();
    }
    function place() {
      cursor?.setAttribute("transform", "translate(" + geometry.x(moments[index].tick).toFixed(1) + " 0)");
    }

    function update() {
      const now = moments[index],
        latest = index === moments.length - 1;
      place();
      ruler.value = String(index);
      ruler.setAttribute(
        "aria-valuetext",
        season(now.tick) +
          ". " +
          [...now.shares].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, share]) => now.names.get(id) + " " + percent(share)).join(", "),
      );
      const story = el("div");
      story.append(el("b", "", (latest ? "Today · " : "") + season(now.tick)));
      story.append(
        el(
          "p",
          "",
          now.headline
            ? (year(now.headline.tick) === year(now.tick) ? "" : "Year " + year(now.headline.tick) + ": ") + now.headline.text
            : "No major event was recorded around this time.",
        ),
      );
      moment.replaceChildren(story);
      if (now.headline?.id) moment.append(watch(world, dialog, now.headline.id, reports));

      heading.textContent = latest ? "Borders today" : "Borders in Year " + year(now.tick);
      const source = sampler(world, width, height);
      paintMap(map, width, height, (i) => {
        const id = now.cells[i];
        if (!id) return world.terrain[source(i)] ? WILD : SEA;
        const ink = realms.get(id)?.ink || OTHER_INK;
        return selected && selected !== id ? dim(ink, 0.3) : ink;
      });
      map.setAttribute("aria-label", heading.textContent + (selected ? ", showing " + realms.get(selected)?.name : ""));

      listing.textContent = latest ? "Realms today" : "Realms in Year " + year(now.tick);
      const nations = new Map(world.nations.map((n) => [n.id, n]));
      const ranked = [...now.shares].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
      rows.replaceChildren(
        ...ranked.map(([id, share]) => {
          const item = button("", () => pick(id), "brief-row"),
            name = el("span", "brief-name", now.names.get(id));
          item.setAttribute("aria-pressed", String(selected === id));
          name.prepend(swatch(realms.get(id).ink));
          const bar = el("span", "brief-share"),
            fill = el("i");
          fill.style.width = Math.max(1, (100 * share) / ranked[0][1]) + "%";
          fill.style.background = css(realms.get(id).ink);
          bar.append(fill);
          item.append(name, el("b", "", percent(share)), bar, el("small", "", rowNote(id, share, latest && nations.get(id))));
          return item;
        }),
      );
      const fallen = fallenBy(history, index);
      gone.textContent = fallen.length
        ? "Fallen by then: " + fallen.slice(-12).map((f) => f.name).join(", ") + "."
        : "";
      gone.hidden = !fallen.length;
      if (latest && fallen.length) gone.textContent = gone.textContent.replace("by then", "so far");
    }
    function rowNote(id, share, nation) {
      const opened = moments[0].shares.get(id),
        parts = [];
      if (opened == null) {
        const arrived = moments.find((m) => m.shares.has(id));
        parts.push("Since Year " + year(arrived.tick));
      } else {
        const points = Math.round((share - opened) * 100);
        parts.push(points ? (points > 0 ? "Up " : "Down ") + Math.abs(points) + (Math.abs(points) === 1 ? " point" : " points") + " since the start" : "Little changed since the start");
      }
      const mood = nation && risesAndFalls(world) ? standing(nation) : null;
      if (mood) parts.push(mood.label + (mood.reasons.length ? ": " + mood.reasons.join(", ") : ""));
      return parts.join(" · ");
    }

    const nearest = (event) => {
      const box = plot.getBoundingClientRect(),
        at = ((event.clientX - box.left) * geometry.w) / box.width;
      let best = 0;
      for (let i = 1; i < moments.length; i++)
        if (Math.abs(geometry.x(moments[i].tick) - at) < Math.abs(geometry.x(moments[best].tick) - at)) best = i;
      return best;
    };
    plot.addEventListener("pointerdown", (e) => {
      plot.setPointerCapture?.(e.pointerId);
      travel(nearest(e));
    });
    plot.addEventListener("pointermove", (e) => {
      if (e.pointerType === "mouse" || e.buttons) travel(nearest(e));
    });
    ruler.oninput = () => travel(Number(ruler.value));
    map.onclick = (e) => {
      const cell = cellAt(e, width, height),
        id = cell < 0 ? 0 : moments[index].cells[cell];
      if (id || selected) pick(id || selected);
    };
    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(() => plot.isConnected && draw()) : null;
    resize?.observe(plot);
    dialog.addEventListener("close", () => resize?.disconnect(), { once: true });
    draw();
    update();
  }

  // Recent change --------------------------------------------------------------
  function recentPage(root, world, archive, dialog) {
    const periods = comparablePeriods(world, archive);
    let span = periods[0]?.span ?? 4,
      selected = 0,
      filter = "all",
      report;
    const top = el("div", "brief-lead"),
      period = el("div", "brief-choices"),
      caption = el("p"),
      stats = el("div", "brief-stats"),
      grid = el("div", "brief-grid"),
      chart = el("section", "brief-card"),
      list = el("section", "brief-card"),
      canvas = el("canvas", "brief-map"),
      legend = el("p", "brief-sub"),
      rows = el("div", "brief-rows"),
      events = el("section", "brief-card brief-events"),
      eventHead = el("div", "brief-eventhead"),
      eventRows = el("div", "brief-eventrows");
    canvas.setAttribute("role", "img");
    canvas.onclick = (e) => {
      const cell = cellAt(e, report.mw, report.mh);
      if (cell < 0) return;
      const j = report.source(cell),
        id = world.terrain[j] && world.owner[j] > 0 ? world.owner[j] : 0;
      pick(id);
    };
    chart.append(el("h3", "", "Changing hands"), canvas, legend);
    list.append(el("h3", "", "Gains and losses"), rows);
    grid.append(chart, list);
    events.append(eventHead, eventRows);
    top.append(el("strong", "", world.mapName || "This world"), period, caption);
    root.append(top, stats, grid, events);
    for (const choice of periods) {
      const b = button(choice.label, () => {
        span = choice.span;
        selected = 0;
        render();
      });
      b.dataset.span = choice.span;
      period.append(b);
    }
    period.hidden = periods.length < 2;
    const name = (id) => report.names.get(id)?.name || "Realm " + id,
      ink = (id) => landInk(report.names.get(id)?.color);
    const pick = (id) => {
      selected = !id || selected === id ? 0 : id;
      draw();
      renderRows();
      renderEvents();
    };
    function draw() {
      const inks = new Map([...report.names.keys()].map((id) => [id, ink(id)]));
      paintMap(canvas, report.mw, report.mh, (i) => {
        const j = report.source(i);
        if (!world.terrain[j]) return SEA;
        const id = world.owner[j] > 0 ? world.owner[j] : 0,
          old = report.before?.[i] || 0,
          involved = !selected || id === selected || old === selected;
        if (report.before && id !== old && involved) return selected && old === selected ? [240, 101, 84] : [255, 222, 121];
        const base = inks.get(id) || WILD;
        return dim(base, !report.before ? 1 : selected && !involved ? 0.26 : 0.58);
      });
      canvas.setAttribute(
        "aria-label",
        report.before
          ? "Today's map. " + percent(report.changed / Math.max(1, report.sampled)) + " of the land has changed hands."
          : "Today's borders",
      );
      legend.textContent = !report.before
        ? "Today's borders. There is no earlier map to compare yet."
        : selected
          ? "Gold: gained by " + name(selected) + ". Red: lost."
          : "Gold marks land that changed hands. Tap a realm to see only its story.";
    }
    function renderRows() {
      const most = Math.max(1, ...report.rows.map((x) => (report.before ? Math.max(x.gain, x.loss) : x.now)));
      rows.replaceChildren(
        ...report.rows.map((x) => {
          const item = button("", () => pick(x.id), "brief-row"),
            label = el("span", "brief-name", name(x.id));
          item.setAttribute("aria-pressed", String(selected === x.id));
          label.prepend(swatch(ink(x.id)));
          const value = el("b", x.net < 0 ? "loss" : x.net > 0 ? "gain" : "", report.before ? signed(x.net) : count(x.now));
          const bar = el("span", "brief-balance"),
            gain = el("i", "gain"),
            loss = el("i", "loss");
          gain.style.width = (100 * (report.before ? x.gain : x.now)) / most + "%";
          loss.style.width = (100 * x.loss) / most + "%";
          bar.append(loss, gain);
          item.append(label, value, bar, el("small", "", x.now ? count(x.now) + " cells held" : "Holds no land today"));
          return item;
        }),
      );
    }
    function renderEvents() {
      const choices = el("div", "brief-choices");
      for (const [key, label] of [
        ["all", "All"],
        ["Conflict", "Conflict"],
        ["Diplomacy", "Diplomacy"],
        ["Other", "Other"],
      ]) {
        const b = button(label, () => {
          filter = key;
          renderEvents();
        });
        b.setAttribute("aria-pressed", String(key === filter));
        choices.append(b);
      }
      const found = report.events
        .filter(
          (e) =>
            (!selected || [...(e.actors || []), ...(e.pair || [])].includes(selected)) &&
            (filter === "all" || (KINDS[e.kind] || "Other") === filter),
        )
        .reverse();
      eventHead.replaceChildren(
        el("h3", "", selected ? "Events · " + name(selected) : "Events"),
        choices,
        el("small", "", found.length ? count(found.length) + (found.length === 1 ? " event" : " events, newest first") : "Nothing recorded in this period."),
      );
      eventRows.replaceChildren();
      let shown = 0;
      const more = () => {
        for (const e of found.slice(shown, shown + 12)) {
          const item = el("article", "brief-record"),
            info = el("div");
          info.append(el("small", "", season(e.tick) + " · " + (KINDS[e.kind] || "Other")), el("p", "", e.text));
          item.append(info, watch(world, dialog, e.id, found.map((x) => x.id)));
          eventRows.append(item);
        }
        shown += 12;
        if (shown < found.length) {
          const next = button("Show more", () => {
            next.remove();
            more();
          });
          eventRows.append(next);
        }
      };
      more();
    }
    function render() {
      report = briefingData(world, archive, span, api.decode);
      for (const b of period.children) b.setAttribute("aria-pressed", String(+b.dataset.span === span));
      caption.textContent = report.before
        ? season(report.start) + " to " + season(report.end) + "."
        : report.error
          ? "The earlier map could not be read. Showing today's borders."
          : "No earlier map has been recorded yet.";
      const living = report.rows.filter((x) => x.now > 0).length;
      stats.replaceChildren(
        ...[
          [report.before ? percent(report.changed / Math.max(1, report.sampled)) : "–", "Land changed hands"],
          [count(report.events.length), "Events"],
          [count(world.wars.length), world.wars.length === 1 ? "War now" : "Wars now"],
          [count(living), living === 1 ? "Realm" : "Realms"],
        ].map(([value, label]) => {
          const tile = el("div");
          tile.append(el("b", "", value), el("small", "", label));
          return tile;
        }),
      );
      draw();
      renderRows();
      renderEvents();
    }
    render();
  }

  return open;
}
