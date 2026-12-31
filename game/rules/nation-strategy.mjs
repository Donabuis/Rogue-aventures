import { marketReview as G, extension as z } from "./market-review.mjs";
import { transferGold as H } from "./treasury.mjs";
import { lastRejection as L } from "./charter-consent.mjs";
import { policyOf as N, known as C, civOf as U, restrained as q } from "./court-policy.mjs";
import { cellDistance as B } from "./geography.mjs";
import { powerOf } from "./fortunes.mjs";
const O = (e, t, r) => (e.a === t && e.b === r) || (e.a === r && e.b === t);
const S = (e, t) => (e.a === t ? e.b : e.a);
const j = (e) => ((Math.sqrt(Math.max(1, e.land)) * e.ce) / 100) * powerOf(e);
const J = { expansionist: 1.4, hegemon: 1.55, defensive: 0.56, diplomat: 0.48 };
export function remember(e, t, r, l, s, i) {
  const a = e.nations.find((g) => g.id === t);
  if (!a || t === r || !r) return;
  const n = (a.grievances ??= []);
  let f = n.find((g) => g.rival === r);
  if (!f) {
    f = { rival: r, weight: 0, tick: e.tick };
    n.push(f);
  }
  f.weight = Math.min(90, grievance(e, a, r) + l);
  Object.assign(f, { tick: e.tick, cell: s, reason: i });
  if (n.length > 16) n.sort((g, o) => o.weight - g.weight || o.tick - g.tick).length = 16;
}
export function grievance(e, t, r) {
  const l = t.grievances?.find((s) => s.rival === r);
  return l ? Math.max(0, l.weight - (e.tick - l.tick) * 0.44) : 0;
}
function Y(e, t) {
  const r = new Map(e.nations.map((i) => [i.id, i])),
    l = new Map(),
    s = new Map();
  for (const i of e.nations) {
    l.set(i.id, new Set());
    s.set(i.id, []);
  }
  for (const [i, a] of t) {
    l.get(i)?.add(a);
    l.get(a)?.add(i);
  }
  for (const i of e.wars) {
    s.get(i.a)?.push(i);
    s.get(i.b)?.push(i);
  }
  return {
    nations: r,
    adjacent: l,
    wars: s,
    allied: (i, a) => e.alliances.some((n) => O(n, i, a)),
    truce: (i, a) => e.truces.some((n) => n.until > e.tick && O(n, i, a)),
  };
}
const F = (e, t) =>
  t.ambition?.ruleId &&
  e.enabledTiers?.includes(e.formations?.find((r) => r.id === t.ambition.ruleId)?.tier) &&
  !e.formed?.[t.ambition.ruleId]
    ? t.ambition
    : null;
function E(e, t, r) {
  const l = e.cities.find((a) => a.id === t.capital)?.cell;
  let s = null,
    i = Infinity;
  for (const a of e.cities) {
    if (e.title[a.cell] !== r || e.owner[a.cell] !== r) continue;
    const n = l === void 0 ? 0 : B(e, l, a.cell);
    if (n < i) {
      s = a;
      i = n;
    }
  }
  return s;
}
function R(e, t) {
  return e.cities.find((r) => r.id === t.capital)?.cell ?? -1;
}
export function canUnite(e, t, r, l) {
  if (!l.cooperative || !r) return false;
  const s = [r.culture, ...(r.heritage || [])].map((n) => n.toLowerCase());
  if (
    l.cultures.length &&
    !s.includes("any") &&
    !s.includes("sandbox") &&
    !l.cultures.some((n) => n.toLowerCase() === "any" || s.includes(n.toLowerCase()))
  )
    return false;
  const i = e.charterBindings?.[l.id]?.cities || [];
  const a = new Set(
    i
      .map((n) => e.cities.find((f) => f.id === n.id))
      .filter((n) => n && e.title[n.cell] === e.owner[n.cell])
      .map((n) => e.owner[n.cell]),
  );
  return a.has(t.id) && a.has(r.id);
}
function K(e, t, r, l) {
  if (!["expansionist", "hegemon"].includes(t.doctrine) || !l?.rival) return null;
  const s = U(e, t.id);
  if (s && C(s, l.rival, e.tick) !== "confirmed") return null;
  const i = new Map([[l.rival, 0]]),
    a = [l.rival];
  for (let f = 0; f < a.length; f++) {
    const g = a[f],
      o = i.get(g);
    if (o >= 3) continue;
    for (const h of r.adjacent.get(g) || []) {
      if (h === t.id || i.has(h) || r.allied(t.id, h)) continue;
      if (s && C(s, h, e.tick) !== "confirmed") continue;
      i.set(h, o + 1);
      a.push(h);
    }
  }
  let n = null;
  for (const f of r.adjacent.get(t.id)) {
    const g = i.get(f);
    if (g === void 0 || g === 0 || r.truce(t.id, f) || q(e, t.id, f)) continue;
    const o = r.nations.get(f);
    if (j(t) < j(o) * 0.8) continue;
    const h = E(e, t, f);
    if (!h) continue;
    const u = g * 1e3 + B(e, h.cell, l.target);
    if (!n || n.weight > u) n = { id: f, city: h, weight: u };
  }
  return n;
}
const D = (e, t) =>
  e.cities.find((r) => r.cell === t)?.name || e.regions.find((r) => r.id === e.region[t])?.name || "the frontier";
function y(e, t, r, l, s, i, a, n = null) {
  return { kind: t, rival: r, cell: l, label: s, reason: i, ruleId: n, since: e.tick, until: e.tick + a };
}
function Q(e, t, r) {
  const l = r.wars.get(t.id),
    s = t.intent,
    i = r.adjacent.get(t.id);
  const a = e.cities.find((c) => c.id === t.capital && e.owner[c.cell] !== t.id && e.title[c.cell] === t.id);
  if (a)
    return y(
      e,
      "defend",
      e.owner[a.cell],
      a.cell,
      "Recover " + a.name,
      "The national capital is under occupation.",
      12,
    );
  if (l.length) {
    const c = l.find((p) => s?.rival === S(p, t.id)) || l.find((p) => p.b === t.id) || l[0];
    const d = S(c, t.id),
      m = r.nations.get(d);
    const k = F(e, t);
    if (c.a === t.id) {
      const p = c.objective ?? (k?.rival === d ? k.target : -1);
      return y(
        e,
        "offensive",
        d,
        p,
        p >= 0 ? "Press toward " + D(e, p) : "Press the frontier",
        c.reason || "At war with " + m.name + ".",
        12,
        c.ruleId,
      );
    }
    const b = e.cities.find((p) => e.title[p.cell] === t.id && e.owner[p.cell] === d);
    const I = R(e, t),
      M = b?.cell ?? (c.objective >= 0 ? c.objective : I);
    return y(e, "defend", d, M, b ? "Retake " + b.name : "Defend " + D(e, M), m.name + " is attacking.", 12);
  }
  if (t.recoverUntil > e.tick)
    return y(
      e,
      "recover",
      0,
      R(e, t),
      "Rebuild after the war",
      "War losses have delayed the next offensive.",
      t.recoverUntil - e.tick,
    );
  const n = e.parleys?.find((c) => c.a === t.id || c.b === t.id);
  if (n) {
    const c = S(n, t.id),
      d = e.events[n.last - 1];
    return y(
      e,
      "negotiate",
      c,
      d.cell,
      d.actors[0] === t.id
        ? "Await a reply from " + r.nations.get(c).name
        : "Review terms from " + r.nations.get(c).name,
      d.text,
      2,
    );
  }
  const f = F(e, t),
    g = U(e, t.id);
  const o = f && g && f.rival && C(g, f.rival, e.tick) !== "confirmed" ? null : f;
  const h = e.alliances.find((c) => c.against && (c.a === t.id || c.b === t.id) && r.wars.get(c.against)?.length);
  if (h && i.has(h.against)) {
    const c = r.nations.get(h.against);
    return y(e, "contain", c.id, R(e, t), "Deter " + c.name, "A defensive pact guards against this neighbor.", 16);
  }
  const u = (c) => !g || (!r.truce(t.id, c) && !q(e, t.id, c));
  if (
    s?.until > e.tick &&
    i.has(s.rival) &&
    u(s.rival) &&
    !r.allied(t.id, s.rival) &&
    ["frontier", "reclaim", "charter", "union"].includes(s.kind) &&
    (!s.ruleId || (o?.ruleId === s.ruleId && o.rival === s.rival && o.target === s.cell))
  )
    return s;
  if (o?.rival && o.rival !== t.id && u(o.rival) && i.has(o.rival) && !r.allied(t.id, o.rival)) {
    const c = e.formations.find((b) => b.id === o.ruleId),
      d = r.nations.get(o.rival);
    const m = canUnite(e, t, d, c);
    const k = m ? "Seek a union with " + d.name : "Secure " + D(e, o.target);
    return y(e, m ? "union" : "charter", d.id, o.target, k, c.name + " requires this territory.", 28, o.ruleId);
  }
  if (o?.target >= 0 && !i.has(o.rival)) {
    const c = K(e, t, r, o);
    if (c) {
      const d = e.formations.find((m) => m.id === o.ruleId).name;
      return y(
        e,
        "corridor",
        c.id,
        c.city.cell,
        "Open a route through " + c.city.name,
        "This neighboring territory connects the frontier to the homeland required for " + d + ".",
        24,
        o.ruleId,
      );
    }
  }
  let v = null;
  for (const c of i) {
    if (r.allied(t.id, c) || r.truce(t.id, c) || !u(c)) continue;
    const d = r.nations.get(c),
      m = grievance(e, t, c);
    const k = E(e, t, c),
      b = e.cities.find((A) => e.home[A.cell] === t.id && e.title[A.cell] === c);
    const I = j(t) / j(d);
    const { bias: M, hesitate: p, claim: T } = N(e, t.id, c);
    if (p && !b && !T) continue;
    const P = Math.min(2.4, I) + (b ? 2 : 0) + m / 22 + M;
    if (!v || P > v.score) v = { other: d, former: b, score: P, city: k, resentment: m };
  }
  if (v) {
    const { other: c, former: d, city: m, resentment: k } = v,
      b = d?.cell ?? -1;
    const I = N(e, t.id, c.id).claim;
    if (I && d && e.events[I.event - 1]?.cell === b)
      return y(
        e,
        "reclaim",
        c.id,
        b,
        "Recover " + d.name,
        "Our court remembers the loss of " +
          d.name +
          " in Year " +
          (1 + Math.floor(e.events[I.event - 1].tick / 4)) +
          ".",
        24,
      );
    if (d) return y(e, "reclaim", c.id, b, "Reclaim " + d.name, "The city lies in the national homeland.", 24);
    if (k >= 13) {
      const M = t.grievances.find((T) => T.rival === c.id);
      const p = m?.cell ?? -1;
      return y(e, "reclaim", c.id, p, "Challenge " + c.name, M.reason, 20);
    }
    if (t.doctrine === "expansionist" || t.doctrine === "hegemon") {
      const M = m?.cell ?? -1;
      return y(
        e,
        "frontier",
        c.id,
        M,
        m ? "Take " + m.name : "Extend the frontier",
        "The neighboring frontier is within reach.",
        24,
      );
    }
  }
  if (o && o.target >= 0 && !r.allied(t.id, o.rival) && u(o.rival)) {
    return y(
      e,
      "prepare",
      o.rival,
      o.target,
      "Prepare for " + e.formations.find((c) => c.id === o.ruleId).name,
      "The next charter territory lies beyond the immediate frontier.",
      16,
      o.ruleId,
    );
  }
  return y(
    e,
    "secure",
    0,
    R(e, t),
    t.doctrine === "diplomat" ? "Preserve the peace" : "Secure the homeland",
    "The council has no immediate territorial claim.",
    16,
  );
}
export function councilYear(e, t, r) {
  const l = Y(e, t);
  for (const i of [...e.alliances]) {
    if (!i.against || i.protectorate) continue;
    const a = l.nations.get(i.against);
    const n = a?.land && l.wars.get(a.id).some((f) => f.a === a.id && [i.a, i.b].includes(f.b));
    if (n) i.until = Math.max(i.until, e.tick + 12);
    if (r.edition >= 26 && a?.land && !n && i.until === e.tick) {
      const f = G(e, i, l);
      if (f) {
        i.until = e.tick + z;
        i.marketReview = e.events.length + 1;
        const g = l.nations.get(i.a),
          o = l.nations.get(i.b);
        r.logEvent(
          e,
          "marketpact",
          g.name +
            " and " +
            o.name +
            " extend their defensive pact against " +
            a.name +
            " for three years to keep the road between " +
            f.from +
            " and " +
            f.to +
            " open.",
          {
            ...f,
            actors: [i.a, i.b],
            pair: [i.a, i.b],
            cell: f.path[0],
            since: i.since,
            against: i.against,
            until: i.until,
            cause: "market",
          },
        );
        continue;
      }
    }
    if (!a?.land || i.until <= e.tick) {
      e.alliances = e.alliances.filter((f) => f !== i);
      r.logEvent(
        e,
        "dissolution",
        l.nations.get(i.a).name + " and " + l.nations.get(i.b).name + " end their defensive pact.",
        {
          actors: [i.a, i.b, i.against],
          pair: [i.a, i.b],
          cell: R(e, l.nations.get(i.b)),
          cause: "pact-expired",
          since: i.since,
        },
      );
    }
  }
  for (const i of [...e.wars]) {
    const a = l.nations.get(i.a),
      n = l.nations.get(i.b);
    if (
      !a?.land ||
      !n?.land ||
      i.cause === "intervention" ||
      i.cause === "independence" ||
      i.cause === "protection" ||
      i.cause === "revolt" ||
      i.cause === "secession"
    )
      continue;
    if (e.player === n.id || e.tick - i.since < 4) continue;
    const f = l.adjacent.get(a.id);
    const g =
      e.alliances.find((u) => u.against === a.id && (u.a === n.id || u.b === n.id)) ||
      e.alliances.find((u) => !u.protectorate && !u.against && (u.a === n.id || u.b === n.id) && f.has(S(u, n.id)));
    let o = g && l.nations.get(S(g, n.id));
    if (!o) {
      const u = l.wars.get(a.id).filter((d) => d.a === a.id).length;
      const v = j(a) / j(n);
      if (u < 2 && v < 1.22 && (a.expansionPressure || 0) < 17) continue;
      const c = [...f]
        .map((d) => l.nations.get(d))
        .filter(
          (d) =>
            d.id !== n.id &&
            d.id !== e.player &&
            d.land &&
            !l.allied(d.id, a.id) &&
            !l.truce(d.id, a.id) &&
            !l.truce(d.id, n.id) &&
            !e.wars.some((m) => O(m, d.id, n.id)) &&
            grievance(e, d, n.id) < 26 &&
            !e.alliances.some((m) => O(m, d.id, n.id)) &&
            e.alliances.filter((m) => m.against && (m.a === d.id || m.b === d.id)).length < 2,
        );
      c.sort(
        (d, m) =>
          grievance(e, m, a.id) - grievance(e, d, a.id) ||
          Number(m.doctrine === "diplomat") - Number(d.doctrine === "diplomat") ||
          d.id - m.id,
      );
      o = c[0];
      if (!o) continue;
      e.alliances.push({ a: n.id, b: o.id, against: a.id, since: e.tick, until: e.tick + 28 });
      r.logEvent(e, "coalition", n.name + " and " + o.name + " sign a defensive pact against " + a.name + ".", {
        actors: [n.id, o.id, a.id],
        pair: [n.id, o.id],
        cell: R(e, n),
        cause: "balance",
        since: e.tick,
      });
    }
    if (
      !o.land ||
      o.id === e.player ||
      !f.has(o.id) ||
      l.truce(o.id, a.id) ||
      l.allied(o.id, a.id) ||
      e.wars.some((u) => O(u, o.id, a.id))
    )
      continue;
    const h = e.wars.filter((u) => u.a === o.id || u.b === o.id);
    if (!h.length && !(o.recoverUntil > e.tick)) {
      const u = E(e, o, a.id);
      r.beginWar(e, o.id, a.id, {
        cause: "intervention",
        objective: u?.cell ?? -1,
        reason: o.name + " brings its alliance with " + n.name + " into the war.",
        beneficiary: n.id,
      });
    } else if (o.gold >= 40 && n.gold < 65 && e.tick - (o.lastAid ?? -100) >= 12) {
      H(o, n, 12);
      o.lastAid = e.tick;
      r.logEvent(e, "aid", o.name + " sends 12 gold to " + n.name + " for its defense against " + a.name + ".", {
        actors: [o.id, n.id, a.id],
        pair: [o.id, n.id],
        cell: R(e, n),
        cause: "defensive-aid",
        since: i.since,
      });
    }
  }
  const s = Y(e, t);
  for (const i of e.nations) {
    if (i.expansionPressure) i.expansionPressure = Math.max(0, i.expansionPressure - 1.8);
    if (!i.land || i.id === e.player || i.isTown) continue;
    const a = Q(e, i, s),
      n = i.intent;
    if (n && n.until > e.tick && n.kind === a.kind && n.rival === a.rival && n.cell === a.cell && n.ruleId === a.ruleId)
      i.intent = n;
    else i.intent = a;
    const f = i.intent;
    i.order = {
      stance:
        f.kind === "offensive"
          ? "push"
          : f.kind === "defend" && !s.wars.get(i.id).some((g) => g.a === i.id)
            ? "hold"
            : "balanced",
      target: f.cell,
      effort: f.kind === "defend" ? 55 : 72,
    };
  }
}
export function diplomaticInitiative(e, t, r, l = 21, s = () => true) {
  let i = 0,
    a = null;
  const n = [];
  const f = new Map(e.nations.map((g) => [g.id, g]));
  for (const [g, o] of t)
    for (const [h, u] of [
      [g, o],
      [o, g],
    ]) {
      const v = f.get(h),
        c = f.get(u),
        d = v.intent;
      if (q(e, h, u) || e.parleys?.some((x) => [h, u].includes(x.a) || [h, u].includes(x.b))) continue;
      if (
        h === e.player ||
        v.recoverUntil > e.tick ||
        e.wars.some((x) => x.a === h || x.b === h) ||
        d?.kind === "contain"
      )
        continue;
      const m = d?.rival === u;
      const k = m && d.kind === "union";
      if (k && (u === e.player || e.wars.some((x) => x.a === u || x.b === u))) continue;
      const b = m ? d.kind : "frontier";
      const I = m && ["charter", "union", "reclaim", "corridor"].includes(b);
      if (!I && ["defensive", "diplomat"].includes(v.doctrine) && grievance(e, v, u) < 16) continue;
      if (!m && d?.rival) continue;
      if (!I && j(v) < j(c) * 0.76) continue;
      const M = U(e, h),
        p = N(e, h, u);
      if (M && C(M, u, e.tick) !== "confirmed") continue;
      if (p.hesitate && !I) continue;
      const T =
        (k ? 1 : p.pressure) * J[v.doctrine] * (I ? 5 : 1) * (1 + grievance(e, v, u) / 45) * Math.min(2, j(v) / j(c));
      i += T;
      const P = r(e),
        A = P * i < T;
      if (!A && !k) continue;
      const W = {
        a: h,
        b: u,
        cooperative: k,
        cause: b,
        objective: m ? d.cell : (E(e, v, u)?.cell ?? -1),
        reason: m ? d.reason : "The council seeks to extend its frontier.",
        ruleId: m ? d.ruleId : null,
      };
      if (A) a = W;
      if (k && l >= 21 && e.historyBook) n.push({ candidate: W, draw: P, score: T });
    }
  if (n.length && a?.cooperative && L(e, a.a, a.b, a.ruleId)) {
    a = null;
    i = 0;
    for (const { candidate: g, draw: o, score: h } of n) {
      if (L(e, g.a, g.b, g.ruleId) || !s(g)) continue;
      i += h;
      if (o * i < h) a = g;
    }
  }
  return a;
}
export function validCouncilData(e) {
  const t = new Set(e.nations.map((s) => s.id));
  const r = (s) => Number.isSafeInteger(s) && s >= 0;
  const l = (s) => Number.isInteger(s) && s >= -1 && s < e.owner.length;
  for (const s of e.nations) {
    const i = s.grievances;
    if (
      i !== void 0 &&
      (!Array.isArray(i) ||
        i.length > 16 ||
        i.some(
          (n) =>
            !n ||
            !t.has(n.rival) ||
            n.rival === s.id ||
            !Number.isFinite(n.weight) ||
            n.weight < 0 ||
            n.weight > 90 ||
            !r(n.tick) ||
            n.tick > e.tick ||
            !l(n.cell) ||
            typeof n.reason !== "string",
        ))
    )
      return false;
    const a = s.intent;
    if (
      a &&
      (!l(a.cell) ||
        (!t.has(a.rival) && a.rival !== 0) ||
        typeof a.kind !== "string" ||
        typeof a.label !== "string" ||
        typeof a.reason !== "string" ||
        !r(a.since) ||
        a.since > e.tick ||
        !r(a.until) ||
        a.since > a.until)
    )
      return false;
    if (
      s.origin?.kind === "secession" &&
      (!t.has(s.origin.parent) || !r(s.origin.since) || s.origin.since > e.tick || !l(s.origin.cell))
    )
      return false;
  }
  return e.alliances.every(
    (s) =>
      s.against === void 0 || (t.has(s.against) && s.against !== s.a && s.against !== s.b && r(s.since) && r(s.until)),
  );
}
