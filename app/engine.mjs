import { sealPolicy as ge } from "./regency.mjs";
import { validConcord as pe, closeMarket as ye } from "./concord.mjs";
import { GOLD_LIMIT as re, validGold as be, roomForGold as ve, transferGold as ke } from "./treasury.mjs";
import {
  generatedSettlementName as Me,
  generatedSettlementMeaning as Ae,
  packDynasties as Ce,
  unpackDynasties as Ne,
} from "./dynasty.mjs";
import { observeEvent as Te, historyYear as xe, validateHistory as Ie } from "./living-history.mjs";
import { negotiate as Se, advanceTalks as Pe, recallEnvoys as Fe, validTalks as Ue } from "./parley.mjs";
import { expireClaims as Le } from "./inheritance.mjs";
import {
  assessConference as Oe,
  autonomousConference as Be,
  frontPriority as ze,
  reinforceLandings as Ee,
  removeFront as oe,
  strategicYear as Re,
  strategyOrder as qe,
  validStrategy as We,
} from "./strategy-plus.mjs";
import { createGeography as De, cellDistance as E } from "./geography.mjs";
import { topology as Ge } from "./topology.mjs";
import { openOldWorld as Ye, seasonOfStory as He } from "./old-worlds.mjs";
import { springPassages as Je, answerPassages as Qe, validPassages as Ve } from "./sea-councils.mjs";
import { collectCaptureOccupationEvidence as _e, collectPeaceResolutions as $e } from "./border-evidence.mjs";
import {
  remember as Z,
  councilYear as Ke,
  diplomaticInitiative as Xe,
  validCouncilData as Ze,
  canUnite as ae,
} from "./nation-strategy.mjs";
import { charterAnswer as je, answerText as we } from "./charter-consent.mjs";
import {
  considerProtectorate as et,
  advanceProtectorates as tt,
  protectorateDefence as nt,
  validProtectorates as it,
  protectionPosition as rt,
  enactProtection as ot,
} from "./watch-subjects.mjs";
import {
  risesAndFalls,
  campaignBalance,
  pressOn,
  capitulation,
  isRump,
  failingProvinces,
  naturaliseProvinces,
  restlessHomelands,
  whyRestless,
  settleAccounts,
  takeStock,
  tuning,
  validFortunes,
} from "./fortunes.mjs";
const M = new WeakMap();
const K = {
  terrain: Uint8Array,
  region: Uint16Array,
  owner: Uint16Array,
  title: Uint16Array,
  home: Uint16Array,
  fort: Uint8Array,
  ruins: Uint32Array,
};
const se = [1, 1, 1.24, 1.85, 1.48, 1.34];
const at = ["expansionist", "defensive", "diplomat", "hegemon"];
const ce = ["balanced", "push", "hold"];
const T = (e, t = {}) => ({ ok: true, message: e, ...t });
const y = (e) => ({ ok: false, message: e });
const G = (e, t, i) => Math.min(i, Math.max(t, e));
const x = (e, t, i, a) => (e === i && t === a) || (e === a && t === i);
const j = (e) => JSON.parse(JSON.stringify(e));
function st(e) {
  let t = 2166136261;
  for (const i of String(e)) t = Math.imul(t ^ i.codePointAt(0), 16777619);
  return t >>> 0 || 1;
}
function O(e) {
  let t = e.rng;
  t ^= t << 13;
  t ^= t >>> 17;
  t ^= t << 5;
  e.rng = t >>> 0;
  return e.rng / 4294967296;
}
const X = (e, t) => t[Math.floor(O(e) * t.length)];
const p = (e, t) => M.get(e)?.byId[t];
const B = (e, t) => e.cities.find((i) => i.id === t);
const ct = (e, t) => (e.a === t ? e.b : e.a);
const q = (e, t, i) => e.wars.find((a) => x(t, i, a.a, a.b));
const Q = (e, t, i) => e.alliances.some((a) => x(t, i, a.a, a.b));
function W(e, t) {
  return Number.isInteger(t) && t >= 0 && t < e.owner.length && e.terrain[t] > 0;
}
function w(e, t, i) {
  if (t.gold < i) return false;
  t.gold -= i;
  return true;
}
function le(e) {
  return {
    ...e,
    gold: 35,
    ce: 100,
    lore: "",
    order: { stance: "balanced", target: -1, effort: 65 },
    land: 0,
    legalLand: 0,
    alive: true,
  };
}
export function logEvent(e, t, i, a = {}) {
  const n = { ...a, tick: e.tick, kind: t, text: i };
  e.events.push(n);
  if (e.historyBook) Te(e, n);
  if (n.former && n.government && (t === "formation" || t === "founding")) {
    const r =
      t === "formation" ? "The new charter establishes a different office." : "Municipal rule ends with statehood.";
    logEvent(
      e,
      "reform",
      n.formedName ? n.formedName + " adopts a new government." : "The new state adopts a new government.",
      {
        actors: [n.actors[0]],
        cell: n.cell ?? -1,
        former: n.former,
        government: n.government,
        cause: t === "formation" ? "charter" : "statehood",
        reason: r,
        link: n.id,
      },
    );
  }
}
export function createWorld(e = "Atlas", t = {}, i = "standard") {
  const a = De(e, t.mapId || "europe", i, t.settled);
  const n = a.w * a.h;
  const r = {
    ...a,
    version: 1,
    seed: String(e),
    tick: 0,
    rng: st(e),
    player: 0,
    owner: Uint16Array.from(a.owner),
    title: Uint16Array.from(a.owner),
    home: Uint16Array.from(a.owner),
    fort: new Uint8Array(n),
    ruins: new Uint32Array(n),
    nations: a.nations.map(le),
    cities: a.cities.map((s) => ({ ...s, core: a.owner[s.cell], lastCapture: -100 })),
    events: [],
    wars: [],
    alliances: [],
    truces: [],
    enabledTiers: [1, 2, 3],
    formations: [],
    formed: {},
    ...t,
  };
  rebuild(r);
  if (r.settled) {
    Ye(r, frontierPairs(r), logEvent);
    return r;
  }
  logEvent(
    r,
    "world",
    a.mapId === "europe"
      ? "The atlas opens. Twelve councils take their seats."
      : a.mapName + " opens with " + a.nations.length + " independent councils.",
  );
  openFronts(r);
  return r;
}
function ee(e, t) {
  const i = M.get(e),
    a = i.edges,
    n = e.owner[t],
    r = t >>> 5,
    s = 1 << (t & 31);
  if (n)
    for (let o = t * 5; o < t * 5 + 5; o++) {
      const c = a[o];
      if (c >= 0 && e.owner[c] !== n) {
        i.front[r] |= s;
        return;
      }
    }
  i.front[r] &= ~s;
}
function V(e, t) {
  for (let i = 0; i < e.front.length; i++) {
    let a = e.front[i];
    while (a) {
      const n = a & -a;
      t((i << 5) + 31 - Math.clz32(n));
      a = (a ^ n) >>> 0;
    }
  }
}
function z(e) {
  const t = M.get(e),
    i = e.supply,
    a = t.edges,
    n = t.queue;
  i.fill(0);
  let r = 0;
  for (const c of e.cities) {
    const l = c.cell;
    if (c.core && e.owner[l] === c.core && e.ruins[l] <= e.tick && !i[l]) {
      i[l] = 255;
      n[r++] = l;
    }
  }
  const s = (c) => {
    for (let l = c; l < r; l++) {
      const d = n[l],
        f = e.owner[d],
        h = Math.max(24, i[d] - (e.w >= 1e3 ? 1 : 3));
      for (let g = d * 5; g < d * 5 + 5; g++) {
        const u = a[g];
        if (u >= 0 && !i[u] && e.owner[u] === f && e.ruins[u] <= e.tick) {
          i[u] = h;
          n[r++] = u;
        }
      }
    }
  };
  s(0);
  const o = r;
  r = Ee(e, i, n, r);
  if (r > o) s(o);
}
export function rebuild(e) {
  const t = e.w * e.h,
    i = [];
  for (const o of e.nations) {
    i[o.id] = o;
    o.land = 0;
    o.legalLand = 0;
  }
  const a = new Int32Array(t).fill(-1);
  e.cities.forEach((o, c) => {
    a[o.cell] = c;
  });
  const n = M.get(e),
    r = n?.edges || Ge(e);
  const s = { byId: i, edges: r, front: new Uint32Array(Math.ceil(t / 32)), queue: new Int32Array(t), cellCity: a };
  M.set(e, s);
  for (let o = 0; o < t; o++) {
    if (i[e.owner[o]]) i[e.owner[o]].land++;
    if (i[e.title[o]]) i[e.title[o]].legalLand++;
    if (e.terrain[o]) ee(e, o);
  }
  for (const o of e.nations) o.alive = o.land > 0 || o.legalLand > 0;
  e.supply = new Uint8Array(t);
  z(e);
  return e;
}
function R(e, t, i, a = true) {
  const n = e.owner[t];
  if (n === i) return;
  const r = M.get(e),
    s = r.byId[n],
    o = r.byId[i];
  if (s) s.land--;
  if (o) {
    o.land++;
    o.alive = true;
  }
  e.owner[t] = i;
  if (!n && i && e.settlements) {
    Y(e, t, i);
    e.home[t] = i;
    const c = e.cities[r.cellCity[t]];
    if (c?.dormant) {
      delete c.dormant;
      c.core = i;
    }
  }
  ee(e, t);
  for (let c = t * 5; c < t * 5 + 5; c++) {
    const l = r.edges[c];
    if (l >= 0) ee(e, l);
  }
  if (a && n && r.cellCity[t] >= 0) {
    const c = e.cities[r.cellCity[t]];
    if (e.tick - (c.lastCapture ?? -100) >= 4) {
      const l = q(e, i, n);
      const d = e.borderEvidence === 1 || (r.edition ?? 26) >= 27,
        f = d ? _e(e, [i, n], t) : null;
      logEvent(e, "capture", (o?.name || "A new council") + " occupies " + c.name + ".", {
        actors: [i, n],
        pair: [i, n],
        cell: t,
        since: l?.since ?? e.tick,
        cause: "occupation",
        ...(d ? { titleAtCapture: e.title[t] } : {}),
        ...(f ? { occupation: f } : {}),
      });
      if (l && c.core === n) Z(e, n, i, 7, t, o.name + " occupied " + c.name + ".");
      c.lastCapture = e.tick;
    }
  }
}
function Y(e, t, i) {
  const a = M.get(e),
    n = e.title[t];
  if (n === i) return;
  if (a.byId[n]) a.byId[n].legalLand--;
  if (a.byId[i]) a.byId[i].legalLand++;
  e.title[t] = i;
}
function _(e, t) {
  const i = B(e, t.capital);
  if (i && e.title[i.cell] === t.id && e.owner[i.cell] === t.id) return;
  const a = e.cities.filter((r) => e.title[r.cell] === t.id && e.owner[r.cell] === t.id);
  const n = a.find((r) => r.core === t.id) || a[0];
  if (n) {
    t.capital = n.id;
    n.core = t.id;
  }
}
function H(e) {
  for (const t of e.nations) {
    const i = t.land > 0 || t.legalLand > 0;
    if (t.alive && !i)
      logEvent(e, "collapse", t.name + " loses its last territory.", {
        actors: [t.id],
        cell: B(e, t.capital)?.cell ?? -1,
        cause: "territorial-loss",
      });
    t.alive = i;
    if (!i && e.player === t.id) {
      e.player = 0;
      logEvent(e, "control", "Your council has dissolved. Observer mode resumes.");
    }
  }
  e.alliances = e.alliances.filter((t) => p(e, t.a)?.alive && p(e, t.b)?.alive);
}
const de = { setOccupier: R, supply: z, sponsorRevolt: $, logEvent };
function lt(e, t) {
  if (!e.wars.length) return;
  Re(e, M.get(e), de);
  const i = M.get(e),
    a = new Map(),
    n = new Map(),
    r = i.edges;
  for (const c of e.wars) {
    a.set(c.a * 65536 + c.b, c);
    a.set(c.b * 65536 + c.a, c);
  }
  const balanceOf = risesAndFalls(e) ? campaignBalance(e) : null;
  const s = [];
  for (const c of e.nations) {
    const l = c.order?.stance || "balanced";
    s[c.id] = [
      (c.ce / 100) * (l === "push" ? 1.38 : l === "hold" ? 0.62 : 1) * (c.doctrine === "expansionist" ? 1.08 : 1),
      (c.ce / 100) * (l === "hold" ? 1.45 : l === "push" ? 0.87 : 1) * (c.doctrine === "defensive" ? 1.12 : 1),
    ];
  }
  function o(c, l, d, f, h, g, u) {
    const b = e.supply[c] ? 0.74 + e.supply[c] / 400 : 0.43;
    const k = e.supply[l] ? 0.82 + e.supply[l] / 500 : 0.55;
    let N = 0,
      I = 0;
    for (let C = l * 5; C < l * 5 + 4; C++) {
      const F = r[C];
      if (F < 0) continue;
      if (e.owner[F] === d) N++;
      if (e.owner[F] === f) I++;
    }
    const P = i.byId[d],
      U = P.order?.target;
    const m = (P.order?.effort ?? 65) / 100;
    const A = P.frontPlan?.length
      ? ze(e, P, f, l, 1)
      : U >= 0
        ? 1 - 0.64 * m + (2.8 * m) / (1 + E(e, l, U) * 0.095)
        : 1;
    const v = nt(u, f, e.tick);
    const S =
      v * se[e.terrain[l]] * (1 + 0.42 * e.fort[l]) * (i.cellCity[l] >= 0 ? 1.3 : 1) * (e.ruins[l] > e.tick ? 0.78 : 1);
    const L = G(
      ((((((0.085 * g * s[d][0]) / s[f][1]) * b) / k) * A * (1 + 0.75 * N)) / (1 + 0.62 * I) / S) * (h ? 0.62 : 1),
      0.003,
      0.48,
    );
    if (O(e) < L) {
      const C = O(e),
        F = n.get(l);
      if (!F || C > F.roll) n.set(l, { id: d, roll: C, from: c });
    }
  }
  V(i, (c) => {
    const l = e.owner[c];
    if (!l) return;
    for (let d = c * 5; d < c * 5 + 5; d++) {
      const f = r[d];
      if (f <= c) continue;
      const h = e.owner[f];
      if (!h || h === l || !a.has(l * 65536 + h)) continue;
      const g = a.get(l * 65536 + h),
        u = e.tick - g.since;
      const balance = balanceOf?.(g);
      const b = u % 28,
        k = b < (balance ? balance.turn : 19) ? g.a : g.b;
      const N = d === c * 5 + 4;
      const forward = balance ? balance.pace * (l === g.a ? balance.edge : 1 / balance.edge) : 1,
        reply = balance ? balance.pace * (h === g.a ? balance.edge : 1 / balance.edge) : 1;
      o(c, f, l, h, N, (k === l ? 2.05 : 0.74) * forward, g);
      o(f, c, h, l, N, (k === h ? 2.05 : 0.74) * reply, g);
    }
  });
  for (const [c, { id: l, from: d }] of n) {
    const f = e.owner[c],
      h = e.title[c],
      g = a.get(l * 65536 + f);
    // Armies do not seize a third country's land unless they are at war with it.
    if ((e.settled || balanceOf) && h !== l && h !== f && !a.has(l * 65536 + h)) continue;
    if (g && (h === g.a || h === g.b)) g.score += l === g.a ? 1 : -1;
    R(e, c, l);
    if (g && t) t(g, d, c, l);
  }
  for (const c of e.wars) c.exhaustion = Math.min(100, Math.floor(((e.tick - c.since) * 100) / c.duration));
}
function D(e, t, i, a = {}) {
  if (
    t === i ||
    !p(e, t)?.alive ||
    !p(e, i)?.alive ||
    q(e, t, i) ||
    Q(e, t, i) ||
    e.truces.some((d) => d.until > e.tick && x(d.a, d.b, t, i))
  )
    return false;
  const n = typeof a === "object" ? a : {};
  const r = n.cause || "frontier",
    s = n.reason || "The council seeks to advance its frontier.";
  const o = W(e, n.objective) ? n.objective : -1;
  const c = {
    a: t,
    b: i,
    since: e.tick,
    score: 0,
    exhaustion: 0,
    duration: 22 + Math.floor(O(e) * 42),
    cause: r,
    reason: s,
    objective: o,
  };
  if (n.ruleId) c.ruleId = n.ruleId;
  if (n.beneficiary) c.beneficiary = n.beneficiary;
  e.wars.push(c);
  if (e.concord) ye(e, t, i, logEvent, "War closed the border.");
  const l = [t, i];
  if (n.beneficiary) l.push(n.beneficiary);
  logEvent(e, "war", p(e, t).name + " declares war on " + p(e, i).name + ". " + s, {
    actors: l,
    ...(n.link ? { link: n.link } : {}),
    pair: [t, i],
    cell: o >= 0 ? o : (B(e, p(e, i).capital)?.cell ?? -1),
    since: e.tick,
    cause: r,
    reason: s,
  });
  return true;
}
export function treatyPosition(e, t, i, a = "occupation", n) {
  const r = (U, m) => ({ accepted: U, reason: m });
  const s = q(e, t, i);
  const o = p(e, t),
    c = p(e, i);
  if (!o || !c || !s) return r(false, "An active war is required.");
  const l = s.a === t ? s.score : -s.score;
  const d = s.exhaustion || 0;
  const f = G(Math.ceil(c.legalLand * 0.023), 8, 48);
  const h = B(e, o.capital),
    g = B(e, c.capital);
  const u = h && e.owner[h.cell] === i;
  const b = g && e.owner[g.cell] === t;
  if (a === "protectorate") return rt(e, t, i);
  if (a === "conference") return Oe(e, t, i, n);
  if (a === "occupation") return r(true, "Both councils accept a ceasefire along the current front.");
  if (a === "statusQuo") {
    if (!b && d < 75 && (l <= -f || (u && l < 0))) {
      return r(false, "Refused. The rival leads and wants to keep its gains. Recover ground or reach 75% exhaustion.");
    }
    return r(
      true,
      d >= 75
        ? "Accepted. Both councils want to end an exhausting war."
        : "Accepted. Both councils will restore the prewar border.",
    );
  }
  if (a !== "city") return r(false, "Choose a valid peace term.");
  const k = e.cities.find((U) => U.id === n);
  if (!k || e.owner[k.cell] !== t || e.title[k.cell] !== i)
    return r(false, "Choose an occupied city whose legal owner is the opposing nation.");
  const N = k.id === c.capital;
  const I = N ? f * 2 : f,
    P = N ? 80 : 65;
  if (l >= I) return r(true, "Accepted. Your warscore lead supports the demand.");
  if (!N && b) return r(true, "Accepted. Your occupation of the rival capital secures the concession.");
  if (d >= P && l >= 0) return r(true, "Accepted. The rival is exhausted and has no warscore lead.");
  return r(
    false,
    "Refused. Reach +" +
      I +
      " warscore or " +
      P +
      "% exhaustion with at least even warscore." +
      (!N ? " Holding the rival capital also suffices." : ""),
  );
}
function te(e, t, i = "occupation", a = t.a, n = null, r = null, note = "") {
  const s = t.a,
    o = t.b,
    reach = risesAndFalls(e) && e.player !== s && e.player !== o ? Infinity : 4,
    c = ct(t, a),
    l = new Set();
  const d = new Map(),
    f = [];
  if (r) {
    for (const m of r.claims) {
      for (const A of m.cells) l.add(A);
      f.push({ region: m.id, to: a, count: m.cells.length });
    }
    for (const m of r.returns) {
      for (const A of m.restore) d.set(A, m.home);
      f.push({ region: m.id, to: m.home, count: m.restore.length });
    }
  }
  if (i === "city" && n) {
    const m = M.get(e),
      A = [n.cell],
      v = [0];
    l.add(n.cell);
    for (let S = 0; S < A.length; S++) {
      const L = A[S];
      if (v[S] === reach) continue;
      for (let C = L * 5; C < L * 5 + 4; C++) {
        const F = m.edges[C];
        if (F >= 0 && !l.has(F) && e.owner[F] === a && e.title[F] === c) {
          l.add(F);
          A.push(F);
          v.push(v[S] + 1);
        }
      }
    }
  }
  let h = 0,
    g = 0,
    u = 0;
  for (let m = 0; m < e.owner.length; m++) {
    if (!((e.owner[m] === s && e.title[m] === o) || (e.owner[m] === o && e.title[m] === s))) continue;
    if (d.has(m)) {
      const A = d.get(m);
      R(e, m, A, false);
      Y(e, m, A);
      h++;
      continue;
    }
    if (i === "occupation" || l.has(m)) {
      if (e.owner[m] === s) g++;
      else u++;
      Y(e, m, e.owner[m]);
      h++;
    } else R(e, m, e.title[m], false);
  }
  oe(p(e, s), o);
  oe(p(e, o), s);
  for (const m of r?.returns || []) {
    const A = p(e, m.home);
    m.city.core = m.home;
    _(e, A);
    if (!q(e, m.home, c) && !e.truces.some((v) => x(v.a, v.b, m.home, c) && v.until > e.tick)) {
      e.truces.push({ a: c, b: m.home, until: e.tick + 16 });
    }
  }
  e.wars = e.wars.filter((m) => m !== t);
  const b = { a: s, b: o, until: e.tick + 12 + Math.floor(O(e) * 12) };
  e.truces.push(b);
  _(e, p(e, s));
  _(e, p(e, o));
  H(e);
  const k = r
    ? f
        .map(
          (m) =>
            p(e, m.to).name +
            " receives " +
            m.count +
            " occupied " +
            (m.count === 1 ? "cell" : "cells") +
            " in " +
            e.regions.find((A) => A.id === m.region)?.name +
            ".",
        )
        .join(" ")
    : i === "city"
      ? n.name + " and its occupied approaches pass to " + p(e, a).name + "."
      : h
        ? h + (h === 1 ? " occupied cell changes title." : " occupied cells change title.")
        : "The prewar border is restored.";
  const N =
    n?.cell ??
    r?.returns[0]?.city.cell ??
    r?.claims[0]?.cells[0] ??
    (t.objective >= 0 ? t.objective : (B(e, p(e, o).capital)?.cell ?? -1));
  const I = (m, A, v) => {
    if (v < 1) return;
    const S = p(e, m),
      L = p(e, A),
      C = Math.min(36, 6 + Math.round((70 * v) / Math.max(1, S.legalLand + v)));
    Z(e, m, A, C, N, "The previous treaty ceded " + v + " cells to " + L.name + ".");
    S.recoverUntil = Math.max(S.recoverUntil || 0, e.tick + Math.min(32, Math.ceil(C * 0.7 + t.exhaustion / 12)));
    L.expansionPressure = Math.min(90, (L.expansionPressure || 0) + C);
  };
  I(s, o, u);
  I(o, s, g);
  if (s !== e.player) delete p(e, s).intent;
  if (o !== e.player) delete p(e, o).intent;
  const P = e.borderEvidence === 1 || (M.get(e).edition ?? 26) >= 27 ? $e(e, [s, o], t.since) : [];
  logEvent(e, "peace", p(e, s).name + " and " + p(e, o).name + " sign peace. " + note + k, {
    actors: [s, o],
    pair: [s, o],
    cell: N,
    since: t.since,
    cause: i,
    terms: i,
    aGains: g,
    bGains: u,
    ruleId: t.ruleId,
    changed: h,
    until: b.until,
    ...(r ? { allocations: f, liberated: r.returns.map((m) => m.home) } : {}),
    ...(P.length ? { occupationResolutions: P } : {}),
  });
  const U = e.events.at(-1)?.id || 0;
  if (U && e.historyBook) b.source = U;
  for (const m of r?.returns || []) {
    const A =
      "The treaty restores " +
      m.city.name +
      (m.restore.length > 1 ? " and its surrounding homeland" : "") +
      " to " +
      p(e, m.home).name +
      ".";
    logEvent(e, "liberation", A, {
      actors: [m.home, c, a],
      pair: [m.home, c],
      reason: A,
      link: U,
      cell: m.city.cell,
      region: m.id,
      cause: "conference",
      since: t.since,
    });
  }
}
export function frontierPairs(e) {
  const t = M.get(e),
    i = new Set(),
    a = [];
  V(t, (n) => {
    const r = e.owner[n];
    for (let s = n * 5; s < n * 5 + 5; s++) {
      const o = t.edges[s];
      if (o < 0) continue;
      const c = e.owner[o];
      if (!c || r >= c) continue;
      const l = r * 65536 + c;
      if (i.has(l)) continue;
      i.add(l);
      a.push([r, c]);
    }
  });
  return a;
}
function fe(e) {
  const t = {};
  for (const i of e.wars) {
    t[i.a] = (t[i.a] || 0) + 1;
    t[i.b] = (t[i.b] || 0) + 1;
  }
  return frontierPairs(e).filter(
    ([i, a]) =>
      !p(e, i).isTown &&
      !p(e, a).isTown &&
      !q(e, i, a) &&
      !Q(e, i, a) &&
      !e.truces.some((n) => n.until > e.tick && x(i, a, n.a, n.b)) &&
      (t[i] || 0) < 2 &&
      (t[a] || 0) < 2,
  );
}
export function openFronts(e) {
  for (let t = 0; t < 2; t++) me(e, true);
}
function ue(e, t) {
  const i = e.formations.find((s) => s.id === t.ruleId);
  const a = p(e, t.a),
    n = p(e, t.b),
    r = a.ambition;
  if (
    !i ||
    e.formed[i.id] ||
    !e.enabledTiers.includes(i.tier) ||
    r?.ruleId !== i.id ||
    r.rival !== n.id ||
    r.target !== t.objective ||
    !ae(e, a, n, i) ||
    !ae(e, n, a, i) ||
    e.owner[r.target] !== n.id ||
    e.title[r.target] !== n.id
  )
    return;
  return je(e, a, n, i);
}
function me(e, t = false, i = 21) {
  const a = fe(e);
  if (!a.length) return;
  if (t) {
    const [r, s] = X(e, a);
    const o = (l) => ({ expansionist: 1.6, hegemon: 1.35, defensive: 0.8, diplomat: 0.55 })[p(e, l).doctrine] || 1;
    const c = r === e.player ? s : s === e.player ? r : O(e) < o(r) / (o(r) + o(s)) ? r : s;
    D(e, c, c === r ? s : r, { cause: "frontier", reason: "The opening frontier is disputed." });
    return;
  }
  const n = Xe(e, a, O, i, (r) => ue(e, r));
  if (!n) return;
  if (n.cooperative) {
    const r = e.formations.find((s) => s.id === n.ruleId);
    if (i >= 20 && e.historyBook) {
      const s = p(e, n.a),
        o = p(e, n.b),
        c = s.ambition;
      const l = ue(e, n);
      if (!l) return;
      const { signed: d, reply: f } = l;
      const h = {
        actors: [s.id, o.id],
        pair: [s.id, o.id],
        cell: c.target,
        since: e.tick,
        cause: "union",
        charterName: r.name,
        ruleId: r.id,
        ...f,
        reason: we(f),
      };
      if (d) e.alliances.push({ a: s.id, b: o.id, charter: r.id, since: e.tick, source: e.events.length + 1 });
      logEvent(
        e,
        d ? "alliance" : "charterno",
        d
          ? s.name + " and " + o.name + " sign an alliance to pursue " + r.name + "."
          : o.name + " declines " + s.name + "’s proposal for " + r.name + ".",
        h,
      );
      return;
    }
    e.alliances.push({ a: n.a, b: n.b, charter: n.ruleId, since: e.tick });
    logEvent(e, "alliance", p(e, n.a).name + " and " + p(e, n.b).name + " sign an alliance to pursue " + r.name + ".", {
      actors: [n.a, n.b],
      pair: [n.a, n.b],
      cell: n.objective,
      since: e.tick,
      cause: "union",
      ruleId: r.id,
      charterName: r.name,
    });
    return;
  }
  if (!Se(e, n, logEvent, i)) D(e, n.a, n.b, n);
}
// Hands every cell a fallen realm still holds to its conqueror. Land it was
// occupying elsewhere goes back to its owner, and districts nobody is fighting
// over pass to whoever already holds them.
function absorb(e, winner, loser) {
  const contested = new Set();
  for (const w of e.wars) if (w.a === loser || w.b === loser) contested.add(ct(w, loser));
  for (let c = 0; c < e.owner.length; c++) {
    const holder = e.owner[c],
      legal = e.title[c];
    if (holder === loser) {
      if (legal === loser) {
        R(e, c, winner, false);
        if (!contested.has(winner)) Y(e, c, winner);
      } else R(e, c, legal, false);
    } else if (legal === loser && holder && !contested.has(holder)) Y(e, c, holder);
  }
}
// Land held without a war or a treaty goes back to its owner, or to its holder
// if that owner is gone.
function settleStrays(e) {
  const fighting = new Set();
  for (const w of e.wars) fighting.add(w.a * 65536 + w.b).add(w.b * 65536 + w.a);
  let changed = false;
  for (let c = 0; c < e.owner.length; c++) {
    const holder = e.owner[c],
      legal = e.title[c];
    if (holder === legal || !holder || !legal || fighting.has(holder * 65536 + legal)) continue;
    if (p(e, legal)?.land) R(e, c, legal, false);
    else Y(e, c, holder);
    changed = true;
  }
  if (changed) H(e);
}
function capitulate(e, t, { winner, loser, seat, annexed }) {
  const victor = p(e, winner).name,
    fallen = p(e, loser).name;
  if (annexed) absorb(e, winner, loser);
  te(
    e,
    t,
    "occupation",
    winner,
    null,
    null,
    annexed
      ? fallen + " falls with " + seat.name + ", and " + victor + " annexes the rest of the realm. "
      : fallen + " capitulates after the loss of " + seat.name + ". ",
  );
}
// Conquered homelands leave an overstretched realm together.
function breakaway(e, n) {
  const leaving = restlessHomelands(e, n, () => O(e));
  if (!leaving.length) return;
  const reason = whyRestless(n);
  for (const part of leaving) release(e, n, part, reason);
  n.unrestAfter = e.tick + tuning.recovery;
  _(e, n);
  H(e);
  z(e);
}
function release(e, n, { people, cells, seat }, reason) {
  const returned = !people.land;
  for (const c of cells) {
    R(e, c, people.id, false);
    Y(e, c, people.id);
    e.home[c] = people.id;
  }
  seat.core = people.id;
  if (returned || !people.capital) people.capital = seat.id;
  people.gold = Math.max(people.gold, 40);
  people.ce = Math.max(people.ce, 100);
  e.alliances = e.alliances.filter((l) => !x(l.a, l.b, people.id, n.id));
  e.truces = e.truces.filter((l) => !x(l.a, l.b, people.id, n.id));
  logEvent(e, "revolt", people.name + " rises against " + n.name + " at " + seat.name + ".", {
    actors: [people.id, n.id],
    pair: [people.id, n.id],
    cell: seat.cell,
    since: e.tick,
    cause: "homeland",
    reason,
  });
  e.truces.push({ a: people.id, b: n.id, until: e.tick + tuning.respite });
}
// A failing great power loses outer provinces it has always held. A state that
// left before and was reconquered returns under its old name.
function shatter(e, n) {
  const leaving = failingProvinces(e, n, () => O(e));
  if (!leaving.length) return;
  const reason = whyRestless(n, true);
  for (const { city, region, cells } of leaving) {
    const former = e.nations.find((v) => !v.land && v.origin?.kind === "secession" && v.origin.region === region);
    if (former) release(e, n, { people: former, cells, seat: city }, reason);
    else {
      const f = e.regions.find((v) => v.id === region);
      $(e, city.cell, false, {
        region: f,
        reason,
        profile: seceder(e, n, f),
        capital: city.name,
        district: cells,
        uncontested: true,
      });
    }
  }
  n.unrestAfter = e.tick + tuning.recovery;
  _(e, n);
  H(e);
  z(e);
}
function dt(e, t) {
  const i = e.tick - t.since,
    a = t.objective;
  const n = i >= t.duration || !p(e, t.a)?.land || !p(e, t.b)?.land;
  const r = e.player !== t.a && e.player !== t.b;
  if (r && risesAndFalls(e)) {
    const verdict = capitulation(e, t);
    if (verdict) return capitulate(e, t, verdict);
    if (!n) {
      if (t.fallen) return;
      const next = a >= 0 && e.owner[a] === t.a ? pressOn(e, t) : -1;
      if (next >= 0) {
        t.objective = next;
        return;
      }
    }
  }
  let s = "occupation",
    o = null;
  if (r && i >= 8 && a >= 0 && e.owner[a] === t.a && e.title[a] === t.b) {
    const l = e.cities.find((d) => d.cell === a);
    if (l && treatyPosition(e, t.a, t.b, "city", l.id).accepted) {
      o = l;
      s = "city";
    }
  }
  if (!n && !o) return;
  const c = n && r && !o ? Be(e, t) : null;
  if (c) {
    te(e, t, "conference", c.winner, null, c.verdict);
    return;
  }
  te(e, t, s, t.a, o);
  if (r && risesAndFalls(e)) {
    for (const [small, large] of [
      [t.a, t.b],
      [t.b, t.a],
    ])
      if (isRump(e, p(e, small)) && p(e, large).land) {
        absorb(e, large, small);
        H(e);
        z(e);
        return;
      }
  }
  if (r) et(e, t, logEvent, s);
}
function ne(e, t, i, a) {
  const n = M.get(e),
    r = [t],
    s = new Set(r);
  for (let o = 0; o < r.length && r.length < a; o++) {
    for (let c = r[o] * 5; c < r[o] * 5 + 4 && r.length < a; c++) {
      const l = n.edges[c];
      if (l >= 0 && !s.has(l) && e.owner[l] === i) {
        s.add(l);
        r.push(l);
      }
    }
  }
  return r;
}
function ft(e, t, i, a) {
  const n = p(e, t),
    r = p(e, i),
    s = B(e, a);
  if (
    !n?.alive ||
    !r?.alive ||
    !s ||
    r.capital === s.id ||
    e.owner[s.cell] !== i ||
    e.title[s.cell] !== i ||
    q(e, t, i)
  )
    return null;
  const o = ne(e, s.cell, i, 48).filter((l) => e.home[l] === t && e.owner[l] === i && e.title[l] === i);
  if (!o.includes(s.cell)) o.unshift(s.cell);
  const c = Math.max(0, r.legalLand - 12);
  o.splice(c);
  if (!o.length) return null;
  for (const l of o) {
    R(e, l, t, false);
    Y(e, l, t);
  }
  s.core = t;
  n.capital = s.id;
  _(e, n);
  _(e, r);
  H(e);
  z(e);
  return { changed: o.length };
}
function he(e, t, i = {}) {
  if (e.nations.length >= 180) return null;
  const a = new Set(e.nations.map((l) => l.id));
  let n = Math.max(...a) + 1;
  if (n > 65535) {
    n = 1;
    while (a.has(n)) n++;
  }
  const r = p(e, e.owner[t]);
  const s = /^#[a-f0-9]{6}$/i.test(i.color)
    ? i.color
    : ["#946579", "#c38c50", "#629598", "#a19bc3", "#ac8152", "#759879"][n % 6];
  const o =
    String(i.name || "Free March")
      .trim()
      .slice(0, 48) || "Free March";
  const c = le({
    id: n,
    name: o,
    color: s,
    doctrine: at.includes(i.doctrine) ? i.doctrine : "defensive",
    culture: String(i.culture || r?.culture || "Sandbox").slice(0, 64),
    flag: i.flag ? j(i.flag) : { layout: "horizontal", colors: [s, "#f1deae", "#344b47"], emblem: "star" },
    capital: 0,
  });
  c.gold = G(Number(i.gold ?? 35) || 0, 0, re);
  c.ce = G(Number(i.ce ?? 100) || 100, 25, 500);
  c.lore = String(i.lore || "").slice(0, 800);
  e.nations.push(c);
  M.get(e).byId[n] = c;
  return c;
}
function ie(e, t, i, a) {
  const n = M.get(e),
    r = {
      id: Math.max(0, ...e.cities.map((o) => o.id)) + 1,
      name: String(a || p(e, i).name + " City").slice(0, 55),
      cell: t,
      region: e.region[t],
      core: i,
      lastCapture: -100,
    };
  const s = new Set(e.cities.map((o) => o.atlasName || o.name));
  r.atlasName = r.name;
  while (s.has(r.atlasName)) r.atlasName += " #" + r.id;
  n.cellCity[t] = e.cities.length;
  e.cities.push(r);
  return r;
}
function $(e, t, i = false, a = null) {
  const n = e.owner[t],
    r = p(e, n);
  if (!r) return null;
  const s = e.home[t];
  let o = s !== n ? p(e, s) : null;
  if (!o && !i && !a) return null;
  if (e.settled && e.title[t] !== n && e.title[t] !== o?.id) return null;
  if (o && e.truces.some((u) => u.until > e.tick && x(o.id, n, u.a, u.b))) {
    if (!i) return null;
    e.truces = e.truces.filter((u) => !x(o.id, n, u.a, u.b));
    logEvent(e, "intervention", "A world edit ends the truce between " + o.name + " and " + r.name + ".", {
      actors: [o.id, n],
      pair: [o.id, n],
      cell: t,
      cause: "manual-revolt",
    });
  }
  const c =
    e.cities.find((u) => u.cell === t) ||
    e.cities.filter((u) => e.owner[u.cell] === n).sort((u, b) => E(e, t, u.cell) - E(e, t, b.cell))[0];
  if (!o) o = he(e, t, a?.profile || { name: (c?.name || r.name) + " League" });
  if (!o) return null;
  const l = !o.land;
  const d =
    a?.district ||
    (risesAndFalls(e) && s !== n ? homeland(e, t, n, s) : null) ||
    ne(e, t, n, Math.min(Math.max(10, Math.floor(r.land * 0.08)), 85));
  for (const u of d) {
    if (e.settled && e.title[u] !== n && e.title[u] !== o.id) continue;
    R(e, u, o.id, false);
    if (e.title[u] === n || !e.title[u] || e.title[u] === o.id) Y(e, u, o.id);
  }
  const f = M.get(e),
    h = f.cellCity[t];
  let g = h < 0 ? null : e.cities[h];
  if (!g && !e.cities.some((u) => e.owner[u.cell] === o.id && u.core === o.id)) {
    const u = e.historyBook && !a;
    g = ie(e, t, o.id, u ? Me(e, o, t) : a ? a.capital : c ? c.name + " March" : o.name + " Seat");
    if (u) g.meaning = Ae(e, o, t);
  }
  if (g) {
    g.core = o.id;
    if (l || !o.capital) o.capital = g.id;
  }
  H(e);
  e.alliances = e.alliances.filter((u) => !x(o.id, n, u.a, u.b));
  if (a) {
    const { region: u, reason: b } = a;
    o.origin = { kind: "secession", parent: n, region: u.id, cell: t, since: e.tick, reason: b };
    r.gold -= o.gold;
    for (const k of d) e.home[k] = o.id;
    r.secessionAfter = e.tick + 128;
    e.secessionAfter = e.tick + 52;
    logEvent(e, "founding", o.name + " declares independence from " + r.name + " in " + u.name + ". " + b, {
      actors: [o.id, n],
      pair: [o.id, n],
      cell: t,
      region: u.id,
      since: e.tick,
      cause: "secession",
      reason: b,
    });
    if (a.uncontested) e.truces.push({ a: o.id, b: n, until: e.tick + tuning.respite });
    else
      D(e, n, o.id, { cause: "secession", objective: t, reason: r.name + " contests the secession of " + u.name + "." });
  } else {
    if (!q(e, o.id, n) && r.alive)
      D(e, o.id, n, { cause: "revolt", objective: t, reason: "The rebels seek recognition for their homeland." });
    logEvent(e, "revolt", o.name + " rises against " + r.name + (g ? " at " + g.name : "") + ".", {
      actors: [o.id, n],
      pair: [o.id, n],
      cell: t,
      since: e.tick,
      cause: "homeland",
    });
  }
  z(e);
  return o;
}
// The rebels' own people around a city, within its province.
function homeland(e, t, n, home) {
  const edges = M.get(e).edges,
    cells = [t],
    seen = new Set(cells);
  for (let v = 0; v < cells.length; v++)
    for (let L = cells[v] * 5; L < cells[v] * 5 + 4; L++) {
      const c = edges[L];
      if (c < 0 || seen.has(c) || e.region[c] !== e.region[t] || e.owner[c] !== n || e.home[c] !== home) continue;
      seen.add(c);
      cells.push(c);
    }
  return cells.length >= 10 ? cells : null;
}
function ut(e) {
  if (e.tick < (e.secessionAfter ?? 48) || e.nations.length >= 180) return false;
  const t = e.nations.filter((r) => r.origin?.kind === "secession");
  if (t.filter((r) => r.land).length >= 10 || t.length >= 32) return false;
  const i = new Set(t.map((r) => r.origin.region));
  const a = new Map();
  for (const r of e.nations) {
    if (r.land < 200 || r.id === e.player || r.secessionAfter > e.tick || r.origin?.since + 80 > e.tick) continue;
    const s = e.wars.filter((l) => (l.a === r.id || l.b === r.id) && l.cause !== "secession");
    const o = s.some((l) => l.exhaustion >= 40);
    let c;
    if (s.length >= 2 && o) c = r.name + " is fighting on several fronts.";
    else if (o && r.land < r.legalLand * 0.94) c = "Foreign occupation has weakened " + r.name + "’s authority.";
    else if (o && r.expansionPressure >= 17) c = r.name + " is defending recent conquests during a prolonged war.";
    if (c) a.set(r.id, { n: r, reason: c, seat: B(e, r.capital)?.cell });
  }
  if (!a.size) return false;
  const n = [];
  for (const r of e.cities) {
    const s = r.cell,
      o = e.owner[s],
      c = a.get(o),
      l = e.region[s];
    if (!c || c.seat === void 0 || l === e.region[c.seat] || i.has(l)) continue;
    const d = E(e, c.seat, s);
    if (d < Math.max(7, Math.round(e.w * 0.07)) || e.title[s] !== o || e.home[s] !== o) continue;
    n.push({ parent: c, range: d, city: r, rid: l });
  }
  n.sort((r, s) => s.range - r.range || r.city.id - s.city.id);
  for (const { parent: r, city: s, rid: o } of n) {
    const { n: c, reason: l } = r,
      d = M.get(e),
      f = e.regions.find((v) => v.id === o);
    const h = ne(e, s.cell, c.id, 360);
    const g = h.filter(
      (v) =>
        e.region[v] === o && e.home[v] === c.id && e.title[v] === c.id && d.cellCity[v] < 0 && E(e, v, s.cell) >= 4,
    );
    if (!g.length) continue;
    // Under rise and fall the whole province leaves, city and all.
    const whole = risesAndFalls(e);
    const u = whole || s.core !== c.id ? s.cell : X(e, g);
    const b = [u],
      k = new Set(b),
      N = whole ? Math.floor(c.land * 0.4) : Math.min(170, Math.floor(c.land * 0.15));
    for (let v = 0; v < b.length && b.length < N; v++) {
      const S = b[v];
      for (let L = S * 5; L < S * 5 + 4 && b.length < N; L++) {
        const C = d.edges[L];
        if (
          C < 0 ||
          k.has(C) ||
          e.region[C] !== o ||
          e.owner[C] !== c.id ||
          e.title[C] !== c.id ||
          e.home[C] !== c.id ||
          (!whole && d.cellCity[C] >= 0)
        )
          continue;
        b.push(C);
        k.add(C);
      }
    }
    if (b.length < 28) continue;
    const m = u === s.cell ? s.name : "New " + s.name;
    return !!$(e, u, false, { region: f, reason: l, profile: seceder(e, c, f), capital: m, district: b });
  }
  return false;
}
function seceder(e, c, f) {
  const I = 1 + Math.max(...e.nations.map((v) => v.id));
  const P = ["#527f95", "#b67d47", "#896697", "#548676", "#b46165", "#858452", "#6278a4"][I % 7];
  return {
    name: f.name + [" League", " Republic", " Free State"][I % 3],
    color: P,
    culture: c.culture,
    doctrine: I % 3 === 0 ? "diplomat" : "defensive",
    gold: Math.min(32, Math.floor(c.gold * 0.24)),
    ce: Math.max(95, Math.round(c.ce * 0.94)),
    lore: "Founded in " + f.name + " during the secession from " + c.name + ".",
    flag: {
      layout: ["chevron", "quarters", "saltire", "canton"][I % 4],
      emblem: ["tower", "sun", "star", "crown"][I % 4],
      colors: [P, "#f3e2ad", c.color],
    },
  };
}
function mt(e) {
  if (ut(e)) return;
  const t = e.cities.filter(
    (n) => e.home[n.cell] !== e.owner[n.cell] && e.title[n.cell] === e.owner[n.cell] && n.core !== e.owner[n.cell],
  );
  if (t.length) {
    $(e, X(e, t).cell);
    return;
  }
  const i = new Set(
    e.cities.filter((n) => n.core && e.owner[n.cell] === n.core).map((n) => n.core * 65536 + e.region[n.cell]),
  );
  const a = [];
  for (let n = 0; n < 120; n++) {
    const r = Math.floor(O(e) * e.owner.length),
      s = e.owner[r];
    if (s && e.home[r] !== s && e.title[r] === s && !i.has(s * 65536 + e.region[r])) a.push(r);
  }
  if (a.length) $(e, X(e, a));
}
function ht(e, t) {
  const i = e.historyBook?.civilizations[t.id],
    a = i?.rulers.at(-1);
  const n = ge(e, a);
  if (n?.priority === "prosperity" && t.gold < n.target + 20) return;
  const r =
    a?.mandate === "prosperity"
      ? Math.max(65, Math.min(120, a.goalValue || 80))
      : i?.government === "Maritime council"
        ? 54
        : 42;
  if (t.gold < r || e.tick < (t.nextInvestment || 0)) return;
  const s =
    t.doctrine === "defensive" ||
    n?.priority === "defense" ||
    a?.mandate === "defense" ||
    (a?.regencyUntil != null && a.regencyEnd == null);
  const o = e.cities.find((f) => e.owner[f.cell] === t.id && e.title[f.cell] === t.id && f.core !== t.id);
  if (o && (s || !e.supply[o.cell] || t.intent?.cell === o.cell || t.gold >= 65)) {
    t.gold -= 18;
    o.core = t.id;
    t.nextInvestment = e.tick + 12;
    logEvent(e, "core", o.name + " becomes a supply core of " + t.name + ".", {
      actors: [t.id],
      cell: o.cell,
      cause: "consolidation",
    });
    return;
  }
  const c = e.wars.find((f) => f.b === t.id);
  if (c && s) {
    const f = W(e, c.objective) ? c.objective : B(e, t.capital)?.cell;
    if (f !== void 0) {
      const h = M.get(e);
      let g = -1,
        u = Infinity;
      V(h, (b) => {
        if (e.owner[b] !== t.id || e.fort[b] >= 2) return;
        for (let k = b * 5; k < b * 5 + 5; k++)
          if (h.edges[k] >= 0 && e.owner[h.edges[k]] === c.a) {
            const N = E(e, b, f);
            if (N < u) {
              g = b;
              u = N;
            }
            break;
          }
      });
      if (g >= 0) {
        t.gold -= 10;
        t.nextInvestment = e.tick + 16;
        J(e, g, 2, (b) => {
          if (e.owner[b] === t.id) e.fort[b] = Math.min(3, e.fort[b] + 1);
        });
        return;
      }
    }
  }
  const l = !!c || e.wars.some((f) => f.a === t.id);
  const d = t.doctrine === "hegemon" || t.doctrine === "expansionist" ? 55 : 75;
  if (t.ce < 165 && t.gold >= d && (l || t.gold >= d + 35)) {
    t.gold -= 20;
    t.ce += 5;
    t.nextInvestment = e.tick + 16;
  }
}
function gt(e) {
  const t = M.get(e),
    i = new Map(),
    a = new Set();
  V(t, (n) => {
    const r = e.owner[n];
    if (!r || e.title[n] !== r || !e.supply[n]) return;
    for (let s = n * 5; s < n * 5 + 5; s++) {
      const o = t.edges[s];
      if (o < 0 || e.owner[o] || e.ruins[o] > e.tick) continue;
      a.add(r);
      const c = s === n * 5 + 4;
      if (c && e.tick < 12) continue;
      const l = t.byId[r];
      const d = e.w >= 1e3 ? 0.55 : l.isTown ? 0.26 : 0.145;
      const f = l.doctrine === "expansionist" ? 1.15 : l.doctrine === "defensive" ? 0.9 : 1;
      const h = (d * f * (0.5 + e.supply[n] / 510) * (c ? 0.22 : 1)) / se[e.terrain[o]];
      if (O(e) >= h) continue;
      const g = O(e),
        u = i.get(o);
      if (!u || g > u.score) i.set(o, { id: r, score: g });
    }
  });
  for (const [n, { id: r }] of i) {
    const s = e.cities[t.cellCity[n]];
    R(e, n, r, false);
    if (s)
      logEvent(e, "city", t.byId[r].name + " settles " + s.name + " and opens a new supply center.", {
        actors: [r],
        cell: n,
        cause: "settlement",
      });
  }
  for (const n of e.nations) {
    if (!n.isTown || !n.land) continue;
    const r = n.land < e.settlements.threshold;
    if (r && (e.tick < 48 || a.has(n.id))) {
      if (n.intent?.kind === "settle") {
        n.intent.label = "Grow into a nation · " + n.land + " of " + e.settlements.threshold + " cells";
        n.intent.reason = a.has(n.id)
          ? "Settlers spread along supply routes into unclaimed land."
          : "A town with no open frontier can become a city-state after twelve years.";
        n.intent.until = e.tick + 4;
      }
      continue;
    }
    n.isTown = false;
    n.recognized = e.tick;
    if (n.name === n.origin.name) {
      const o = r
        ? " Free State"
        : { expansionist: " League", defensive: " Republic", diplomat: " Commonwealth", hegemon: " Crown" }[n.doctrine];
      n.name += o;
    }
    if (n.intent?.kind === "settle") delete n.intent;
    const s = r
      ? "The town has endured for at least twelve years inside its natural borders."
      : "The settlement has grown to " + n.land + " cells of its own.";
    logEvent(e, "founding", n.origin.name + " declares itself a nation under the name " + n.name + ". " + s, {
      actors: [n.id],
      cell: n.origin.cell,
      cause: "statehood",
      reason: s,
    });
  }
}
function pt(e, t, i) {
  M.get(e).edition = t;
  e.tick++;
  e.revision = (e.revision || 0) + 1;
  Le(e);
  e.truces = e.truces.filter((a) => a.until > e.tick);
  if (e.settlements) gt(e);
  lt(e, i);
  for (const a of [...e.wars]) dt(e, a);
  if (e.settled && e.historyBook) He(e, logEvent);
  if (e.tick % 4 === 0) {
    for (const r of e.wars)
      if (!r.diplomaticIncident) {
        r.diplomaticIncident = true;
        if (!["intervention", "independence", "revolt", "protection", "secession"].includes(r.cause)) {
          const s = p(e, r.a),
            o = p(e, r.b);
          Z(e, r.b, r.a, 15, r.objective ?? -1, s.name + " invaded " + o.name + ".");
          s.expansionPressure = Math.min(90, (s.expansionPressure || 0) + 9);
        }
      }
    for (const r of e.nations)
      if (r.land) {
        const s = e.cities.filter((o) => e.owner[o.cell] === r.id).length;
        r.gold = Math.min(re, r.gold + Math.max(1, Math.floor(Math.sqrt(r.land) / 7) + s));
        if (r.id === e.player) continue;
        ht(e, r);
      }
    if (risesAndFalls(e)) {
      settleStrays(e);
      settleAccounts(e);
      for (const { nation, cities } of naturaliseProvinces(e)) {
        const names = cities.map((c) => c.localName || c.name);
        const places = names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names.at(-1) : names[0];
        const text = "After thirty years under one flag, " + places + (names.length > 1 ? " call " : " calls ");
        logEvent(e, "core", text + nation.name + " home.", {
          actors: [nation.id],
          cell: cities[0].cell,
          cause: "integration",
        });
      }
      takeStock(e);
      for (const r of [...e.nations]) {
        breakaway(e, r);
        shatter(e, r);
      }
    }
    const a = frontierPairs(e);
    xe(e, a, logEvent, { edition: t, grantSeat: (r, s, o) => ft(e, r, s, o) });
    const n = e.settlements ? a.filter(([r, s]) => !p(e, r).isTown && !p(e, s).isTown) : a;
    tt(e, D, logEvent, n);
    Ke(e, n, { beginWar: D, logEvent, edition: t });
    if (t >= 18 && e.historyBook && e.mapId === "europe") Je(e, n, logEvent, t);
  }
  if (e.tick % 4 === 2 && e.historyBook && e.mapId === "europe") Qe(e, logEvent);
  if (e.parleys?.length) {
    let a;
    Pe(e, { beginWar: D, logEvent, shared: (n, r) => (a ??= frontierPairs(e)).some(([s, o]) => x(n, r, s, o)) });
  }
  if (e.tick % 7 === 0) {
    const living = e.nations.filter((a) => a.land).length,
      most = Math.max(2, Math.ceil(living * 0.45));
    // A crowded world has more than one quarrel at a time.
    const quarrels = risesAndFalls(e) ? Math.max(1, Math.round(living / tuning.quarrels)) : 1;
    for (let a = 0; a < quarrels && e.wars.length < most; a++) me(e, false, t);
  }
  if (e.tick % 13 === 0 && O(e) < 0.43) mt(e);
  z(e);
}
export function step(e, t = 1, i = 26, a = null) {
  if (!Number.isInteger(t) || t < 0 || t > 1e5) throw new Error("Invalid tick count.");
  for (let n = 0; n < t; n++) pt(e, i, a);
  return e;
}
function J(e, t, i, a) {
  const n = t % e.w,
    r = Math.floor(t / e.w);
  for (let s = -i; s <= i; s++)
    for (let o = -i; o <= i; o++) {
      if (o * o + s * s > i * i) continue;
      const c = n + o,
        l = r + s;
      if (c >= 0 && c < e.w && l >= 0 && l < e.h) a(c + l * e.w);
    }
}
function yt(e, t) {
  if (t.gold !== void 0 && !be(Number(t.gold))) return y("Starting gold must be a whole number from 0 to 100,000.");
  if (!W(e, t.cell)) return y("Choose a land cell for the new nation.");
  const i = he(e, t.cell, t);
  if (!i) return y("This atlas has reached its nation limit.");
  const a = G(Math.floor(Number(t.radius) || 3), 1, 12);
  const n = [];
  J(e, t.cell, a, (o) => {
    if (e.terrain[o]) n.push(o);
  });
  for (const o of n) {
    R(e, o, i.id, false);
    Y(e, o, i.id);
    e.home[o] = i.id;
  }
  const r = e.cities
    .filter((o) => e.owner[o.cell] === i.id)
    .sort((o, c) => E(e, o.cell, t.cell) - E(e, c.cell, t.cell))[0];
  const s = r || ie(e, t.cell, i.id, t.cityName || i.name + " City");
  i.capital = s.id;
  s.core = i.id;
  H(e);
  z(e);
  logEvent(e, "founding", i.name + " is founded at " + s.name + ".", {
    actors: [i.id],
    cell: s.cell,
    cause: "foundation",
  });
  return T(i.name + " founded.", { nation: i.id });
}
function bt(e, t, i) {
  const a = i.cell,
    n = G(Number.isFinite(+i.radius) ? Math.floor(+i.radius) : 2, 0, 12);
  const r = p(e, i.nation);
  if (t === "terrain") {
    if (
      !Number.isInteger(a) ||
      a < 0 ||
      a >= e.owner.length ||
      !Number.isInteger(i.terrain) ||
      i.terrain < 0 ||
      i.terrain > 5
    )
      return y("Choose a valid terrain tile.");
    if (!r && e.terrain[a] === 0 && i.terrain !== 0) return y("Select a nation for new land.");
    let s = false;
    const o = M.get(e);
    J(e, a, n, (c) => {
      if (!i.terrain && o.cellCity[c] >= 0) return;
      if (!e.terrain[c] && i.terrain && !r) return;
      if (e.terrain[c] === i.terrain) return;
      s = true;
      if (!i.terrain) {
        e.owner[c] = 0;
        e.title[c] = 0;
        e.home[c] = 0;
        e.fort[c] = 0;
        e.region[c] = 0;
        e.ruins[c] = 0;
      } else if (!e.terrain[c]) {
        e.owner[c] = r.id;
        e.title[c] = r.id;
        e.home[c] = r.id;
        const l = e.cities.slice().sort((d, f) => E(e, c, d.cell) - E(e, c, f.cell))[0];
        e.region[c] = l?.region || 1;
      }
      e.terrain[c] = i.terrain;
    });
    if (!s) return y("No editable tiles changed. City sites must remain on land.");
    M.delete(e);
    rebuild(e);
    H(e);
    return T("Terrain updated.");
  }
  if (!W(e, a)) return y("Choose a land cell.");
  if (t === "found") return yt(e, i);
  if (t === "paint") {
    if (!r) return y("Choose a nation for the border brush.");
    let s = 0;
    J(e, a, n, (o) => {
      if (!e.terrain[o]) return;
      if (e.owner[o] !== r.id || e.title[o] !== r.id) s++;
      R(e, o, r.id, false);
      Y(e, o, r.id);
    });
    if (!s) return y("This land already belongs to " + r.name + ".");
    H(e);
    z(e);
    return T(s + " cells transferred to " + r.name + ".");
  }
  if (t === "revolt") {
    const s = $(e, a, true);
    return s ? T(s.name + " rises in revolt.", { nation: s.id }) : y("No revolt can form here.");
  }
  if (t === "nuke") {
    if (!e.owner[a]) return y("Choose an occupied district.");
    const s = 3;
    J(e, a, s, (o) => {
      if (e.terrain[o]) {
        e.fort[o] = 0;
        e.ruins[o] = e.tick + 12;
      }
    });
    z(e);
    logEvent(
      e,
      "strike",
      "A strike devastates a district of " + p(e, e.owner[a]).name + ". Its supply roads close for three years.",
      { actors: [e.owner[a]], cell: a, cause: "devastation" },
    );
    return T("District devastated. Supply interrupted for three years.");
  }
  if (t === "city") {
    const s = r || p(e, e.owner[a]);
    if (!s || e.owner[a] !== s.id) return y("Choose land held by the selected nation.");
    const o = M.get(e),
      c = o.cellCity[a],
      l = c >= 0 ? e.cities[c] : ie(e, a, s.id, i.name);
    if (i.name) l.name = String(i.name).slice(0, 55);
    if (i.core !== false) l.core = s.id;
    else if (s.capital !== l.id) l.core = 0;
    if (i.capital || !s.capital || !B(e, s.capital)) {
      s.capital = l.id;
      l.core = s.id;
    }
    z(e);
    logEvent(e, "city", s.name + " designates " + l.name + (i.capital ? " its capital." : " as a settlement."), {
      actors: [s.id],
      cell: a,
      cause: i.capital ? "capital" : "settlement",
    });
    return T(l.name + " updated.", { city: l.id });
  }
  return y("Unknown world tool.");
}
function vt(e, t, i) {
  if (t === "possess") {
    if (i.nation !== 0 && !p(e, i.nation)?.alive) return y("Choose a surviving nation.");
    Fe(e, i.nation, logEvent);
    e.player = i.nation;
    return T(i.nation ? "Commanding " + p(e, i.nation).name + "." : "Observer mode.");
  }
  if (["paint", "nuke", "revolt", "found", "city", "terrain"].includes(t)) return bt(e, t, i);
  const a = p(e, e.player);
  if (!a?.alive) return y("Take command of a nation first.");
  const n = p(e, i.nation);
  const r = qe(e, a, t, i, de);
  if (r) return r;
  if (t === "order") {
    if (!ce.includes(i.stance)) return y("Choose a valid stance.");
    const s = i.target ?? a.order.target ?? -1;
    if (s !== -1 && !W(e, s)) return y("Choose a target on land.");
    const o = Number(i.effort ?? a.order.effort ?? 65);
    if (!Number.isFinite(o)) return y("Choose an effort from 20 to 85 percent.");
    a.order = { stance: i.stance, target: s, effort: G(Math.round(o), 20, 85) };
    return T("Front orders updated.");
  }
  if (t === "endProtection") {
    const s = e.alliances.find((d) => d.protectorate && x(d.a, d.b, a.id, i.nation));
    if (!s) return y("There is no active charter of protection.");
    if (e.wars.some((d) => [s.a, s.b].some((f) => d.a === f || d.b === f)))
      return y("Both countries must be at peace before ending protection.");
    const o = p(e, s.a),
      c = p(e, s.b);
    e.alliances = e.alliances.filter((d) => d !== s);
    c.protectionCooldown = e.tick + 64;
    const l = Math.max(e.tick + 16, ...e.truces.filter((d) => x(d.a, d.b, s.a, s.b)).map((d) => d.until));
    e.truces = e.truces.filter((d) => !x(d.a, d.b, s.a, s.b));
    e.truces.push({ a: s.a, b: s.b, until: l });
    logEvent(
      e,
      "independence",
      c.name + " regains independence from " + o.name + ". Tribute ends and the truce lasts at least four years.",
      {
        actors: [c.id, o.id],
        pair: [c.id, o.id],
        cause: "withdrawal",
        since: s.since,
        cell: B(e, c.capital)?.cell ?? -1,
      },
    );
    return T("Protection ended. Both countries have a truce for at least four years.");
  }
  if (["war", "peace", "ally", "subsidy"].includes(t)) {
    if (!n?.alive || n.id === a.id) return y("Choose another surviving nation.");
    if ((a.isTown || n.isTown) && t !== "peace") return y("Both towns must become nations before opening diplomacy.");
    const s = a.id,
      o = n.id,
      c = q(e, s, o);
    if (t === "war") {
      if (c) return y("The nations are already at war.");
      if (Q(e, s, o)) return y("Allies cannot declare war on each other.");
      if (e.truces.some((l) => x(s, o, l.a, l.b) && l.until > e.tick)) return y("The peace truce is still in force.");
      if (!fe(e).some(([l, d]) => x(s, o, l, d))) {
        let l = false;
        const d = M.get(e);
        V(d, (f) => {
          if (l || e.owner[f] !== s) return;
          for (let h = f * 5; h < f * 5 + 5; h++) {
            const g = d.edges[h];
            if (g >= 0 && e.owner[g] === o) {
              l = true;
              break;
            }
          }
        });
        if (!l) return y("Choose a nation sharing a land border or a short sea crossing.");
      }
      D(e, s, o, { cause: "player", reason: "The ruling council ordered the declaration." });
      return T("War declared on " + n.name + ".");
    }
    if (t === "peace") {
      if (!c) return y("These nations are at peace.");
      const l = i.terms ?? "occupation";
      const d = treatyPosition(e, s, o, l, l === "conference" ? i.offer : i.city);
      if (!d.accepted) return y(d.reason);
      const f = l === "city" ? e.cities.find((h) => h.id === i.city) : null;
      te(e, c, l, s, f, l === "conference" ? d : null);
      z(e);
      if (l === "protectorate") {
        ot(e, s, o, logEvent);
        return T("Protection charter signed for twenty years.");
      }
      if (l === "conference") return T("Peace signed. The regional claims have been settled.");
      return T(
        l === "statusQuo"
          ? "Peace signed. The prewar border is restored."
          : l === "city"
            ? "Peace signed. " + f.name + " joins " + a.name + "."
            : "Peace signed. Occupied land changes title.",
      );
    }
    if (t === "ally") {
      if (c) return y("Make peace before proposing an alliance.");
      if (Q(e, s, o)) {
        if (e.alliances.some((l) => l.protectorate && x(s, o, l.a, l.b)))
          return y("End the protection charter separately while both nations are at peace.");
        e.alliances = e.alliances.filter((l) => !x(s, o, l.a, l.b));
        logEvent(e, "dissolution", a.name + " leaves its alliance with " + n.name + ".", {
          actors: [s, o],
          pair: [s, o],
          cause: "withdrawal",
        });
        return T("Alliance dissolved.");
      }
      e.alliances.push({ a: s, b: o });
      logEvent(e, "alliance", a.name + " and " + n.name + " sign an alliance.", {
        actors: [s, o],
        pair: [s, o],
        cause: "alliance",
      });
      return T("Alliance signed.");
    }
    if (!Q(e, s, o)) return y("Subsidies require an alliance.");
    if (a.gold < 12) return y("A subsidy costs 12 gold.");
    if (ve(n) < 12) return y("Their treasury cannot hold another 12 gold. No gold was sent.");
    ke(a, n, 12);
    logEvent(e, "subsidy", a.name + " sends 12 gold to " + n.name + ".", {
      actors: [a.id, n.id],
      pair: [a.id, n.id],
      cause: "subsidy",
    });
    return T("12 gold transferred.");
  }
  if (t === "upgrade") {
    if (a.ce >= 200) return y("Doctrine training is at its maximum.");
    if (!w(e, a, 20)) return y("Training costs 20 gold.");
    a.ce = Math.min(200, a.ce + 10);
    return T("Combat efficiency is now " + a.ce + "%.");
  }
  if (t === "core" || t === "fort") {
    const s = i.cell;
    if (!W(e, s) || e.owner[s] !== a.id) return y("Choose a cell held by your nation.");
    if (t === "fort") {
      if (e.fort[s] >= 3) return y("This fort is at its maximum level.");
      if (!w(e, a, 10)) return y("Fortification costs 10 gold.");
      J(e, s, 2, (c) => {
        if (e.owner[c] === a.id) e.fort[c] = Math.min(3, e.fort[c] + 1);
      });
      return T("The district was fortified.");
    }
    const o = M.get(e).cellCity[s];
    if (o < 0) return y("Choose a city to make it a core.");
    if (e.title[s] !== a.id) return y("A treaty must recognize your ownership first.");
    if (e.cities[o].core === a.id) return y("This city is already a national core.");
    if (!w(e, a, 18)) return y("Coring costs 18 gold.");
    e.cities[o].core = a.id;
    z(e);
    logEvent(e, "core", e.cities[o].name + " becomes a core of " + a.name + ".", {
      actors: [a.id],
      cell: s,
      cause: "consolidation",
    });
    return T("New supply core established.");
  }
  return y("Unknown command.");
}
export function command(e, t, i = {}) {
  const a = vt(e, t, i || {});
  if (a.ok) e.revision = (e.revision || 0) + 1;
  return a;
}
export function snapshot(e) {
  const t = {};
  for (const [a, n] of Object.entries(e)) {
    if (a === "supply") continue;
    t[a] = Object.hasOwn(K, a) ? null : n;
  }
  const i = j(t);
  for (const a of Object.keys(K)) {
    const n = e[a],
      r = new Array(n.length);
    for (let s = 0; s < n.length; s++) r[s] = n[s];
    i[a] = r;
  }
  return Ce(i);
}
export function restore(e) {
  let t, i;
  if (typeof e === "string") {
    i = t = JSON.parse(e);
  } else {
    i = { ...e };
    const d = { ...i };
    for (const f of Object.keys(K)) d[f] = null;
    t = j(d);
  }
  Ne(t);
  const a = () => {
    throw new Error("This file is not a valid Common Atlas world.");
  };
  if (
    !t ||
    t.version !== 1 ||
    !Number.isInteger(t.w) ||
    !Number.isInteger(t.h) ||
    t.w < 2 ||
    t.h < 2 ||
    t.w * t.h > 16e5 ||
    t.w > 4096 ||
    t.h > 4096
  )
    a();
  const n = t.w * t.h;
  for (const [d, f] of Object.entries(K)) {
    const h = d === "terrain" ? 5 : d === "fort" ? 3 : f === Uint32Array ? 4294967295 : 65535;
    const g = i[d];
    if (!Array.isArray(g) || g.length !== n) a();
    const u = new f(n);
    for (let b = 0; b < n; b++) {
      const k = g[b];
      if (!Number.isInteger(k) || k < 0 || k > h) a();
      u[b] = k;
    }
    t[d] = u;
  }
  if (
    !Number.isInteger(t.tick) ||
    t.tick < 0 ||
    !Number.isInteger(t.rng) ||
    t.rng < 1 ||
    t.rng > 4294967295 ||
    !Array.isArray(t.nations) ||
    t.nations.length < 1 ||
    t.nations.length > 180
  )
    a();
  const r = new Set();
  for (const d of t.nations) {
    if (
      !d ||
      !Number.isInteger(d.id) ||
      d.id <= 0 ||
      d.id > 65535 ||
      r.has(d.id) ||
      typeof d.name !== "string" ||
      !Number.isFinite(d.gold) ||
      !Number.isFinite(d.ce) ||
      d.ce <= 0 ||
      !d.order ||
      !ce.includes(d.order.stance) ||
      !Number.isInteger(d.order.target) ||
      d.order.target < -1 ||
      d.order.target >= n
    )
      a();
    r.add(d.id);
  }
  if (
    !Array.isArray(t.regions) ||
    !Array.isArray(t.cities) ||
    !Array.isArray(t.events) ||
    !Array.isArray(t.wars) ||
    !Array.isArray(t.alliances) ||
    !Array.isArray(t.truces)
  )
    a();
  const s = new Set(),
    o = new Set(),
    c = new Set(t.regions.map((d) => d.id));
  if (!Number.isInteger(t.player) || (t.player !== 0 && !r.has(t.player))) a();
  const l = t.settlements;
  if (l !== void 0) {
    if (
      !l ||
      l.version !== 1 ||
      !["towns", "blank"].includes(l.mode) ||
      l.threshold !== 45 ||
      !Array.isArray(l.cells) ||
      !l.cells.length ||
      l.cells.length > 80 ||
      new Set(l.cells).size !== l.cells.length ||
      l.cells.some((d) => !W(t, d))
    )
      a();
    for (const [d, f] of l.cells.entries()) {
      const h = t.nations.find((g) => g.id === d + 1);
      if (
        !h ||
        h.origin?.kind !== "town" ||
        h.origin.cell !== f ||
        typeof h.origin.name !== "string" ||
        typeof h.isTown !== "boolean" ||
        (h.isTown
          ? h.recognized !== void 0
          : !Number.isInteger(h.recognized) || h.recognized < 1 || h.recognized > t.tick)
      )
        a();
    }
  }
  if (t.nations.some((d) => d.isTown !== void 0 && (!l || d.id > l.cells.length))) a();
  for (let d = 0; d < n; d++) {
    if (t.terrain[d]) {
      if (!c.has(t.region[d])) a();
      if (l && !t.owner[d]) {
        if (t.title[d] || t.home[d] || t.fort[d]) a();
      } else if (!r.has(t.owner[d]) || !r.has(t.title[d]) || !r.has(t.home[d])) a();
    }
    if (!t.terrain[d] && (t.owner[d] || t.home[d] || t.title[d])) a();
  }
  for (const d of t.cities) {
    if (
      !d ||
      !Number.isInteger(d.id) ||
      d.id <= 0 ||
      s.has(d.id) ||
      o.has(d.cell) ||
      !W(t, d.cell) ||
      typeof d.name !== "string" ||
      (d.core !== 0 && !r.has(d.core))
    )
      a();
    if (d.dormant && (!l || d.dormant !== true || d.core !== 0 || t.owner[d.cell])) a();
    if (!t.owner[d.cell] && d.dormant !== true) a();
    s.add(d.id);
    o.add(d.cell);
  }
  if (l && l.cells.some((d) => !o.has(d) || !t.owner[d])) a();
  for (const d of [...t.wars, ...t.alliances, ...t.truces]) if (!d || !r.has(d.a) || !r.has(d.b) || d.a === d.b) a();
  for (const d of t.wars)
    if (!Number.isFinite(d.duration) || d.duration <= 0 || !Number.isFinite(d.score) || !Number.isFinite(d.since)) a();
  if (t.events.some((d) => !d || typeof d.text !== "string" || typeof d.kind !== "string" || !Number.isInteger(d.tick)))
    a();
  if (!validFortunes(t) || !Ze(t) || !it(t) || !pe(t)) a();
  if (!We(t) || !Ie(t) || !Ue(t) || !Ve(t)) a();
  return rebuild(t);
}
