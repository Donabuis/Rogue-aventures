import { siteInfo as pt, placeArt as Ta, engraving as ht, artReady as aa, frontage as uo } from "./landmarks.mjs";
import { paintPreview as xi } from "./preview.mjs";
import { wildWorlds as Qn } from "./wild-worlds.mjs";
import { worldSizes as mo, sizeFor as Si, sizeLabel as Ti } from "./world-sizes.mjs";
import { smartClock as Li } from "./smart-clock.mjs";
import { seatPainting as oa } from "./gallery.mjs";
import { createFeedback as Ai } from "./dominion-feedback.mjs";
import { interfaceSounds as Pi, soundDesk as Ii } from "./sound-desk.mjs";
import { mountFoyer as Ni } from "./foyer.mjs";
import { prepareSettlements as Ri } from "./settlements.mjs";
import { scaleEarth as La } from "./world-scale.mjs";
import { mountStrategy as Wi } from "./strategy-panel.mjs";
import { mountChamber as Ei } from "./chamber.mjs";
import { mountArchive as qi } from "./archive.mjs";
import {
  openSaveBook as Fi,
  AUTO as nt,
  MANUAL as on,
  PREVIOUS as ia,
  FILE_LIMIT as go,
  exportCampaign as Bi,
  importCampaign as bo,
} from "./save-book.mjs";
import { startHistory as ra } from "./living-history.mjs";
import { openConcord as Aa } from "./concord.mjs";
import { installRegionalPacks as wo } from "./studio.mjs";
import { createHud as _i } from "./atlas-hud.mjs";
import { step as Oi, command as la, snapshot as Zi, restore as Hi, treatyPosition as Di } from "./engine.mjs";
import {
  initStudio as zi,
  checkFormations as Qi,
  flagSVG as Ln,
  openStudio as ji,
  formNation as Gi,
  exportJsonFile as Yi,
  tierLabel as vo,
} from "./studio.mjs";
import {
  getCampaign as yo,
  setGoal as ko,
  abandonGoal as Ui,
  advanceCampaign as Pa,
  campaignDetail as Mo,
  invitePartner as Ji,
  validateCampaignData as Xi,
  goalBlocker as $i,
} from "./campaign.mjs";
import { openPlanner as Ki } from "./planner.mjs";
import { scenarios as Co, startScenario as xo, observerWorlds as Vi, startObserverWorld as Ia } from "./scenarios.mjs";
import { mountChronicle as er } from "./watch-chronicle.mjs";
import { createReplay as tr } from "./watch-replay.mjs";
import { mountFilm as nr } from "./film.mjs";
import { mountMap as ar } from "./map.mjs";
import { mountFormationWatch as or } from "./formation-watch.mjs";
import { mountProvinces as ir } from "./province-panel.mjs";
import { provinceAtlas as So } from "./provinces.mjs";
import { createGeography as rr } from "./geography.mjs";
const h = (e) => document.getElementById(e),
  rn = Ai();
Pi(rn);
let Et = !0,
  Na,
  ln = 85,
  Je = null;
h("smoothBorders").checked = !0;
try {
  h("smoothBorders").checked = localStorage.getItem("common-atlas.smooth-borders") !== "off";
} catch {}
h("smoothBorders").onchange = () => {
  be = !0;
  try {
    localStorage.setItem("common-atlas.smooth-borders", h("smoothBorders").checked ? "on" : "off");
  } catch {}
};
try {
  const e = localStorage.getItem("common-atlas.paint-detail");
  e != null && /^([0-9]{1,2}|100)$/.test(e) && (ln = Number(e));
} catch {}
const jn = ["Spring", "Summer", "Autumn", "Winter"],
  Yt = ["Sea", "Lowland", "Woodland", "Mountain", "River", "Desert"],
  ct = (e) => jn[e % 4] + " · Year " + (Math.floor(e / 4) + 1),
  To = (e) => Math.round(e || 0).toLocaleString(),
  Ae = (e) => r.nations.find((t) => t.id === Number(e)),
  ut = (e) => r.cities.find((t) => !t.dormant && t.cell === e),
  lr = () => r.nations.filter((e) => e.land > 0 || e.legalLand > 0),
  v = (e, t, a) => {
    const n = document.createElement(e);
    return (t !== void 0 && (n.textContent = t), a && (n.className = a), n);
  },
  Oe = (e, t) => {
    const a = v("button", e);
    return ((a.type = "button"), a.addEventListener("click", t), a);
  };
let Gn,
  Ut,
  Lo,
  re = null,
  An,
  r,
  Ze = 3,
  Ye = -1,
  Ve = "inspect",
  sa = 0,
  ca = null,
  qt = 0,
  Pn = !1,
  ve = null,
  at = null,
  De = { style: "story", query: "", lock: null };
function sr(e) {
  const t = e?.style === "world" ? "world" : "story",
    a = typeof e?.query == "string" ? e.query.slice(0, 96) : "";
  let n = null;
  if (t === "story" && e?.lock) {
    const { kind: l, id: o } = e.lock;
    (l === "pair" &&
      typeof o == "string" &&
      /^\d{1,5}-\d{1,5}$/.test(o) &&
      o.split("-").every((d) => Ae(+d)) &&
      (n = { kind: l, id: o }),
      l === "nation" && Number.isSafeInteger(o) && Ae(o) && (n = { kind: l, id: o }),
      l === "site" && Number.isSafeInteger(o) && ut(o) && (n = { kind: l, id: o }));
  }
  return { style: t, query: a, lock: n };
}
const In = () => Li(r, { guided: !0, plan: De });
let je = !0,
  Jt = 1,
  Ft = "political",
  Nn = !0,
  Xe = 0,
  Ao = 0,
  be = !0,
  Xt = !1,
  Rn = -1,
  Ra = -1,
  Dt = 0,
  Wa = 0,
  Po = null,
  Io = 0,
  da = "",
  Ea = "",
  Yn = null,
  Bt = null,
  sn = !0,
  $t = null;
const No = {
  inspect: "Tap a country to inspect it. Drag to pan.",
  target: "Tap a land cell to prioritize that front.",
  paint: "Tap land to paint ownership. Tap Done to finish.",
  revolt: "Tap land to start an uprising.",
  nuke: "Tap a land cell for a sandbox strike.",
  city: "Tap owned land to establish a core city.",
  fort: "Tap a border cell you control to fortify it.",
  core: "Tap a city you hold to establish a core.",
  terrain: "Tap the map to paint terrain. Cities keep their land.",
  pick: "Choose a land cell on the map.",
};
function mn(e) {
  if (!e || e.format !== "common-atlas-save" || e.version !== 1 || !e.world)
    throw Error("This file is not a Common Atlas campaign save.");
  const t = Hi(e.world);
  ((t.borderEvidence = 1), zi(t), Xi(t), ra(t));
  const a = e.view || {};
  return {
    w: t,
    replay: e.replay,
    watch: a.watch,
    selected: t.nations.some((n) => n.id === a.selected) ? a.selected : t.player || t.nations[0].id,
    cell: Number.isInteger(a.cell) && a.cell >= 0 && a.cell < t.w * t.h ? a.cell : -1,
    speed: a.smart === !0 ? "smart" : [1, 2, 5, 10, 25, 50].includes(a.speed) ? a.speed : 1,
    layer: ["political", "terrain", "supply", "regions", "title"].includes(a.layer) ? a.layer : "political",
    labels: a.labels !== !1,
    showGoals: a.showGoals !== !1,
    playing: a.playing !== !1,
  };
}
function cr(e, t = "europe", a = !1, n = !1, l = "standard") {
  let o = Ia(t, e, l, !0);
  (n && t === "earth" && (o = La(o)),
    wo(o, { chronicles: !0, alternate: a }),
    Aa(o),
    (o.borderEvidence = 1),
    ra(o),
    cn({
      w: o,
      selected: o.nations[0].id,
      cell: -1,
      speed: ve ? "smart" : 2,
      layer: "political",
      labels: !0,
      playing: !0,
      watch: ve ? { director: !0 } : {},
    }));
}
function Ro(e) {
  ((Ut = tr(e)), (Lo = r), Ut.sample(r));
}
function qa() {
  return {
    format: "common-atlas-save",
    version: 1,
    updated: new Date().toISOString(),
    view: {
      selected: Ze,
      cell: Ye,
      speed: Jt,
      ...(ve ? { smart: !0 } : {}),
      layer: Ft,
      labels: Nn,
      playing: je,
      showGoals: sn,
      watch: { ...(An ?? re?.preferences()), guide: De },
    },
    world: Zi(r),
    replay: Ut.serialize(),
  };
}
function cn(e) {
  ((qt = 0),
    h("closeup").hasChildNodes() && mt(!1),
    Gn?.reset(),
    (Bt = null),
    ($t = null),
    (sn = e.showGoals !== !1),
    (r = e.w),
    (Ze = e.selected),
    (Ye = e.cell),
    (De = sr(e.watch?.guide)),
    (ve = e.speed === "smart" ? In() : null),
    (Jt = ve ? 2 : e.speed),
    (Ft = e.layer),
    (Nn = e.labels),
    (je = e.playing),
    Ro(e.replay),
    (An = e.watch || {}));
}
const gn = Oe("", () => wt("Campaign files", mi));
((gn.className = "save-warning"),
  (gn.hidden = !0),
  gn.setAttribute("aria-live", "polite"),
  gn.append(v("span"), v("b", "Recovery")),
  document.body.insertBefore(gn, h("playfield")));
const St = Fi({
  onChange: (e) => {
    const t = e.has(nt) ? "World unsaved" : e.has(on) ? "Quick save unavailable" : "Backup unavailable",
      a = {
        conflict: "newer save",
        unavailable: "storage unavailable",
        quota: "storage full",
        invalid: "unreadable data",
      }[e.get(nt) || e.get(on) || e.get(ia)];
    (document.body.classList.toggle("has-save-warning", e.size > 0),
      (gn.hidden = !e.size),
      e.size && (gn.firstChild.textContent = t + " · " + a),
      (be = !0));
  },
});
let Fa = performance.now();
try {
  const e = await St.read(nt, mn);
  e && (cn(e), (Rn = r.tick));
} catch {}
function Ba(e = !1) {
  if (!ve || !je || !re.autoCamera || _) return;
  let t = r.events.length;
  for (; t > 0 && r.events[t - 1].tick === r.tick;) t--;
  if (t < r.events.length && ve.observe(t, re.followed || r.player, re.tracked, !!re.followed)) {
    Lt();
    return;
  }
  e || (be = !0);
}
function _a(e) {
  (de.show(), Ve !== "inspect" && Ke("inspect"), e && (je = !0), (ve = In()), re.setAutoCamera(!0), an(), Lt(), Ba());
}
((h("smartQuick").onclick = () => {
  if (!ve) return _a(!1);
  ba();
}),
  (h("activateSmart").onclick = () => _a(!1)));
const dn = h("motions"),
  Wo = dn.getContext("2d"),
  Me = h("closeup"),
  fa = h("showMotion"),
  Eo = matchMedia("(prefers-reduced-motion: reduce)"),
  ze = () => fa.checked && !Eo.matches;
let _ = null,
  zt = null,
  Oa = 0,
  et = null,
  pa,
  fn = "",
  Kt,
  bn = [],
  Vt = null;
try {
  fa.checked = localStorage.getItem("atlas.motion") !== "off";
} catch {}
((fa.onchange = () => {
  try {
    localStorage.setItem("atlas.motion", fa.checked ? "on" : "off");
  } catch {}
  be = !0;
}),
  Eo.addEventListener("change", () => {
    be = !0;
  }));
const dr = {
  war: ["War declared", "fire"],
  capture: ["City taken", "flag"],
  landing: ["Landing", "ship"],
  revolt: ["Uprising", "fire"],
  strike: ["Devastation", "fire"],
  peace: ["Peace treaty", "link"],
  coalition: ["Defensive pact", "link"],
  alliance: ["Alliance", "link"],
  accord: ["Truce", "link"],
  marriage: ["Marriage", "link"],
  trade: ["Trade pact", "trade"],
  exchange: ["Exchange", "trade"],
  marketpact: ["Pact extended", "trade"],
  embassy: ["Envoys", "ship"],
  mooring: ["Floating capital", "ship"],
  founding: ["Founded", "rise"],
  formation: ["Nation formed", "rise"],
  reform: ["Reform", "crown"],
  succession: ["New ruler", "crown"],
  heir: ["Royal family", "crown"],
  victory: ["Charter secured", "crown"],
  liberation: ["Liberation", "flag"],
  return: ["Return", "flag"],
  independence: ["Independence", "flag"],
  world: ["Opening", "rise"],
};
function It(e) {
  return [e.cell, e.location].find((t) => Number.isSafeInteger(t) && t >= 0 && t < r.owner.length) ?? -1;
}
function Nt(e) {
  const [t, a] = dr[e.kind] || [e.label || e.kind?.replace(/^./, (y) => y.toUpperCase()) || "Record", "seal"],
    n = It(e),
    l = e.actors || e.pair || [],
    o = Ae(l[0]),
    d = Ae(l[1]);
  return {
    e,
    at: n,
    kind: a,
    label: t,
    a: o,
    b: d,
    origin: o && Ot(o),
    alternate: d && Ot(d),
    place: n < 0 ? null : ut(n),
    color:
      {
        fire: "#ff9555",
        flag: "#ffb461",
        link: "#78ecd3",
        trade: "#ffda7b",
        ship: "#87e6ff",
        rise: "#c4ff9a",
        crown: "#ffe382",
      }[a] || "#ece0bb",
    start: performance.now(),
  };
}
let Za = -1,
  Qt = "",
  ha = "",
  en = 0,
  qo = null,
  Un = "";
function Ha(e) {
  if (!e) return null;
  const t = r.events[e.record - 1];
  if (!t || t.id !== e.record || t.text !== e.text || t.kind !== e.kind || t.tick !== e.tick || t.tick > r.tick)
    return null;
  const a = It(t),
    n = a < 0 ? null : a;
  return n === e.cell ? e : { ...e, cell: n };
}
function fr() {
  const e = [De.style, De.query, De.lock?.kind, De.lock?.id, re.followed, re.tracked].join("/"),
    t = pa === r && e === qo && at,
    a = je ? performance.now() < en : Za === r.tick;
  return ((Za = r.tick), (qo = e), t && a && ve.accepts(t) && Ha(t) ? t : Ha(ve.headline(re.headline())));
}
{
  let e = function (o) {
    const d = t.getBoundingClientRect();
    if (
      (document.body.classList.toggle("headline-only", n),
      l.setAttribute("aria-expanded", String(!n)),
      (l.title = n ? "Show guide and recent history" : "Expand map and keep headline"),
      l.setAttribute("aria-label", l.title),
      (l.lastChild.textContent = n ? "Stories" : "Map +"),
      !o)
    )
      return;
    be = !0;
    const y = d.top - t.getBoundingClientRect().top;
    y &&
      ze() &&
      t.animate &&
      (t.animate([{ transform: "translateY(" + y + "px)" }, { transform: "translateY(0)" }], {
        duration: 195,
        easing: "ease-out",
      }).onfinish = () => {
        be = !0;
      });
  };
  const t = h("wire"),
    a = "atlas.headlineOnly.1";
  let n = !1;
  try {
    n = localStorage.getItem(a) === "1";
  } catch {}
  const l = Oe("", () => {
    n = !n;
    try {
      localStorage.setItem(a, n ? "1" : "0");
    } catch {}
    e(!0);
  });
  ((l.id = "panelSize"),
    l.setAttribute("aria-controls", "guideLine eventTrail"),
    (l.innerHTML =
      '<svg width="26" height="22" viewBox="0 0 26 22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h20M3 8h20M7 13l6 5 6-5"/></svg><span></span>'),
    t.append(l),
    e(!1));
}
function ua(e) {
  const t = h("wire"),
    a = h("readDispatch");
  if ((t.dataset.state !== e && (t.dataset.state = e), e === "moving" || e === "explore")) {
    const n = e === "moving";
    a.dataset.heading = n ? h("dispatchTime").textContent.split(" · ").slice(-2).join(" · ") : Un || r.mapName;
    const l = n
      ? "Moving to " + (ha || "the event")
      : re.cameraHeld
        ? "Map held · Tap to return"
        : "Free camera · Tap to follow";
    (a.dataset.notice !== l && (a.dataset.notice = l),
      a.setAttribute("aria-label", l + (n ? " · " + h("dispatchText").textContent : "")),
      (a.title = l));
  } else
    a.dataset.notice &&
      (delete a.dataset.notice,
      (a.title = "Watch on map"),
      a.dataset.report && a.setAttribute("aria-label", a.dataset.report));
}
function pr(e) {
  if (!r) return;
  if ((pa !== r && ((pa = r), (Un = ""), (et = null), (fn = ""), (bn = []), (Kt = null)), !e)) {
    ((et = null), (fn = ""));
    return;
  }
  if (_) return;
  const t = r.events[e.record - 1] || e,
    a = [t.id, t.kind, t.tick, t.cell, t.text].join("|");
  if (fn === a) return;
  ((fn = a), (et = Nt(t)));
  const n = h("readDispatch");
  ((n.dataset.scene = et.kind), (n.title = "Watch on map"));
  const l = h("locateDispatch");
  ((l.title = "Watch event on map"),
    l.setAttribute("aria-label", l.title),
    l.querySelector("small") || l.append(v("small", "Watch")));
  const o = et.place?.localName || et.place?.name || t.place || "";
  l.dataset.where = o;
}
function mt(e = !0) {
  _ &&
    ((_ = null),
    (Me.hidden = !0),
    Me.replaceChildren(),
    (Vt = null),
    document.body.classList.remove("scene-open"),
    (Xe = 0),
    (be = !0),
    e && ((Ye = -1), un(), ve && re.autoCamera && re.setAutoCamera(!0)));
}
function ge(e, t, a) {
  const n = Oe(e, t);
  return ((n.className = a || ""), n);
}
function At(e) {
  const t = v("i", void 0, "scene-flag");
  return ((t.innerHTML = Ln(e.flag)), t);
}
function Da(e, t, a, n) {
  (delete Me.dataset.digest, delete Me.dataset.flying);
  const l = v("div", void 0, "scene-head"),
    o = v("div", void 0, "scene-copy"),
    d = v("div", void 0, "scene-plate");
  if (
    e.place &&
    (h("artTowns").checked ? d.append(ht(pt(r, e.place).index, !0)) : e.a || d.append(v("b", "◎")), !_.city)
  ) {
    const g = e.place;
    (d.setAttribute("role", "button"),
      (d.tabIndex = 0),
      (d.title = "Visit " + (g.localName || g.name)),
      d.setAttribute("aria-label", d.title),
      (d.onclick = () => dt(g)),
      (d.onkeydown = (f) => {
        (f.key === "Enter" || f.key === " ") && (f.preventDefault(), dt(g));
      }));
  }
  (!e.place && e.a && d.append(At(e.a)), !e.place && !e.a && d.append(ht(32)), e.place && e.a && d.append(At(e.a)));
  const y = v(
    "small",
    _.city
      ? n
      : ((e.place?.localName || e.place?.name || (e.at < 0 ? "World news" : "")) + " · " + n).replace(/^ · /, ""),
  );
  o.append(y, v("strong", a));
  const k = ge("×", () => mt(), "scene-exit");
  k.setAttribute("aria-label", "Return to map");
  const u = v("div", void 0, "scene-actions");
  (u.append(...t),
    (Vt = v("i", void 0, "scene-progress")),
    (Vt.hidden = !ze()),
    l.append(d, o, k),
    Me.replaceChildren(l, u, Vt),
    Me.style.setProperty("--signal", e.color),
    (Me.dataset.mode = e.kind),
    document.body.classList.add("scene-open"),
    (Me.hidden = !1),
    e.at >= 0 && ((Ye = e.at), (Ze = r.owner[Ye] || 0)),
    (Qt = ""),
    (be = !0),
    (Xe = 0),
    un());
}
function wn() {
  return !ve || !re ? !1 : ve.syncScope(re.followed || r.player, re.tracked, !!re.followed);
}
function ma(e) {
  if (!e) return null;
  const t = [...new Set((e.actors || e.pair || []).filter((a) => Ae(a)))];
  return t.length >= 2
    ? {
        kind: "pair",
        id: t
          .slice(0, 2)
          .sort((a, n) => a - n)
          .join("-"),
      }
    : t.length
      ? { kind: "nation", id: t[0] }
      : ut(It(e))
        ? { kind: "site", id: It(e) }
        : null;
}
function za(e) {
  if (!e) return "";
  if (e.kind === "site") {
    const t = ut(e.id);
    return t?.localName || t?.name || "Local events";
  }
  return e.kind === "nation"
    ? Ae(e.id)?.name || "Court"
    : String(e.id)
        .split("-")
        .map((t) => Ae(+t)?.name)
        .filter(Boolean)
        .join(" · ");
}
function ga(e) {
  e &&
    ((re.followed || re.tracked) && re.follow(0),
    (De.lock = e),
    (De.style = "story"),
    _ && mt(!1),
    ve || (ve = In()),
    re.preferences().cameraOff || re.setAutoCamera(!0),
    wn(),
    (Ye = -1),
    (be = !0),
    Lt());
}
function Fo() {
  ((De.lock = null), wn(), (be = !0));
}
function hr(e) {
  const t = h("atlasInterest");
  ((t.value = e.slice(0, 96)), t.oninput());
}
h("atlasInterest").addEventListener("guide-query", () => {
  ((De.query = h("atlasInterest").value.slice(0, 96)), wn(), (be = !0));
});
function ur(e, t, a, n, l, o) {
  const d = t.war === Tt.war && ve && at,
    y = "#221e29",
    k = "#ffce7a",
    u = "#fff1c2",
    g = vn(t.war),
    f =
      g?.sector &&
      Math.abs((t.a % r.w) - (g.sector.at % r.w)) < 14 &&
      Math.abs(Math.floor(t.a / r.w) - Math.floor(g.sector.at / r.w)) < 10,
    i = (a * (f ? 1.03 : 0.71) + (t.war.since % 9) / 9 + t.left * 0.17) % 1,
    b = Math.sin(Math.PI * i) ** 6,
    A = Math.sin(a * 7);
  function M(s, E, T = y, L = 1.5) {
    const p = new Path2D(s);
    (E && ((e.fillStyle = E), e.fill(p)), T && ((e.strokeStyle = T), (e.lineWidth = L), e.stroke(p)));
  }
  function P(s, E, T, L, p) {
    ((e.fillStyle = p), e.beginPath(), e.ellipse(s, E, T, L, 0, 0, Math.PI * 2), e.fill());
  }
  if ((e.save(), t.dx != null)) {
    const s = -t.dx,
      E = -t.dy;
    (e.beginPath(),
      e.moveTo(0, 3),
      e.lineTo(s, E),
      (e.lineWidth = 3.3),
      (e.strokeStyle = y),
      e.stroke(),
      (e.lineWidth = 1.4),
      (e.strokeStyle = k),
      e.stroke(),
      P(s, E, 3.5, 3.5, y),
      P(s, E, 2.2, 2.2, u),
      (n = 0.64));
  }
  (e.scale(n, n), P(0, 10, 26, 5, "#11213355"), (d || f) && (P(0, 9, 24, 4, d ? k : "#f38c46"), P(0, 9, 22, 3, y)));
  for (const s of [-1, 1]) {
    const E = s < 0 ? t.left : t.right,
      T = l.get(E),
      L = o.get(E) || "#736459";
    (e.save(),
      e.translate(s * (15 - 2 * b), 0),
      e.rotate(s * 0.07),
      M("M0 9V-21", null, y, 2.5),
      M("M0 9V-21", null, k, 0.95),
      e.save(),
      e.translate(s < 0 ? -14 : 0, -20),
      M("M0 0H14V10H0Z", L, y, 2.7),
      T && e.drawImage(T, 0, 0, 14, 10),
      M("M0 0H14V10H0Z", null, u, 0.65),
      e.restore(),
      P(0, -21, 1.6, 1.6, k),
      e.restore());
  }
  for (const s of [-1, 1]) {
    const E = s < 0 ? t.left : t.right,
      T = o.get(E) || "#88623b";
    (e.save(), e.scale(-s, 1), e.translate(-12 + 3 * b, 0), P(0, 10, 10, 2, "#1a1927a8"));
    for (const L of [-1, 1])
      (e.save(),
        e.translate(2 * L, 3),
        e.rotate(L * (-0.48 + A * 0.17)),
        M("M-1 0V6H1.8L2 0Z", "#c6cfc9"),
        e.restore());
    (e.translate(0, 0.6 * Math.sin(a * 5 + s)),
      M("M-4 -4L-11 6L-4 5L3 3L3 -4Z", T),
      M("M-4 -4Q-2 -7 4 -4L3 5H-4Z", "#9eaaae"),
      M("M0 -8Q-4 -18 -11 -9Q-5 -12 -2 -6Z", d ? k : T, y, 1),
      M("M-5 -6Q-5 -12 0 -12Q5 -12 5 -6L4 -3H-3Z", "#a8bac3"),
      M("M-3 -10L1 -11L3 -10M-4 -7H5", null, u, 1.4),
      M("M0 -6H5", null, y, 1.6),
      e.save(),
      e.translate(5, -1),
      e.rotate(0.08 + b * 0.7 + 0.08 * s * A),
      M("M-1 3V-14L0 -18L1 -14V3Z", "#f3faff"),
      M("M-3 0H3M0 1V4", null, y, 3.2),
      M("M-3 0H3M0 1V4", null, k, 1.55),
      e.restore(),
      M("M-7 -3Q-2 -6 2 -3L1 3L-2 7L-6 4Z", T, y, 2),
      M("M-6 -2L-2 -3L1 -2L0 3L-2 5L-5 3Z", null, k, 1.2),
      P(-2, 1, 1.45, 1.5, u),
      e.restore());
  }
  if (b > 0.52) {
    ((e.globalAlpha = Math.min(1, (b - 0.52) * 2.4)),
      e.translate(0, -6),
      e.scale(b, b),
      M("M-8 0L-2 -1L0 -9L2 -2L7 -4L3 0L8 2L1 2L0 7L-2 1Z", "#fffacf", "#ef8a25", 1.25));
    for (let s = 0; s < 5; s++) P(Math.sin(s * 4) * 9, -4 - Math.cos(s) * 7, 1, 1.2, k);
  }
  return (e.restore(), !0);
}
function Bo(e) {
  const t = Wn.get(e);
  if (t) {
    for (let a = t.length - 1; a >= 0 && t[a].tick >= r.tick - 3; a--) if (t[a].sector) return t[a].sector.at;
  }
  return Number.isInteger(e.objective) && e.objective >= 0 ? e.objective : Ot(Ae(e.b));
}
function mr(e, t, a) {
  const n = Bo(e);
  if (n == null || n < 0) return a;
  const l = r.w;
  return Math.hypot((n % l) - (t % l), Math.floor(n / l) - Math.floor(t / l)) + a * 5e-4;
}
function gr(e) {
  const t = e.war,
    a = Tt.war === t && !!ve && at,
    n = vn(t);
  return (a ? 1e5 : 0) + (n ? n.a + n.b : 0);
}
let Jn;
function _o(e) {
  const { tick: t, owner: a, w: n, wars: l } = r;
  if (Jn?.world === r && Jn.tick === t && Jn.count === l.length) return Jn.pairs.get(e);
  const o = new Map(),
    d = new Map(),
    y = new Set();
  Jn = { world: r, tick: t, count: l.length, pairs: o };
  for (const u of l)
    (d.set(u.a * 65536 + u.b, u),
      d.set(u.b * 65536 + u.a, u),
      y.add(u.a),
      y.add(u.b),
      o.set(u, { aim: Bo(u), a: -1, b: -1, d: 1 / 0 }));
  function k(u, g) {
    if (!a[g] || a[g] === a[u]) return;
    const f = d.get(a[u] * 65536 + a[g]);
    if (!f) return;
    const i = o.get(f),
      b = i.aim,
      A = ((b % n) - (u % n)) ** 2 + (Math.floor(b / n) - Math.floor(u / n)) ** 2;
    A < i.d && ((i.a = u), (i.b = g), (i.d = A));
  }
  for (let u = 0; u < a.length; u++) y.has(a[u]) && (u % n < n - 1 && k(u, u + 1), u + n < a.length && k(u, u + n));
  return o.get(e);
}
function Qa(e, t = !1) {
  if (!r.wars.includes(e)) return;
  const a = _o(e);
  (a && a.a >= 0 && ((r.owner[a.a] === e.a && r.owner[a.b] === e.b) || (r.owner[a.a] === e.b && r.owner[a.b] === e.a))
    ? pn(e, a.a, !1, a.b)
    : pn(e),
    t && _?.war === e && Me.querySelector(".front-change:not(:disabled)")?.click());
} // Tactical relief. Participant order is identical to the score and seasonal gain rows.
function br(canvas, war, contact, at, report) {
  const { w, h, terrain, owner, fort } = r;
  const g = canvas.getContext("2d"),
    W = (canvas.width = 432),
    H = (canvas.height = 194);
  const x0 = Math.max(0, Math.min(w - 54, (at % w) - 27)),
    y0 = Math.max(0, Math.min(h - 25, Math.floor(at / w) - 12));
  const loc = (k) => [((k % w) - x0) * 8 + 4, (Math.floor(k / w) - y0) * 8 + 4];
  const target = loc(at);
  if (contact.a >= 0) target[contact.b - contact.a === 1 ? 0 : 1] += 4;
  const ink = "#1e2431",
    cream = "#fff0bc",
    gold = "#ffcd75",
    mint = "#8dffe8";
  const color = (k) => (!terrain[k] ? 0 : owner[k] === war.a ? 1 : owner[k] === war.b ? 2 : 3);
  function wash(a, b) {
    const p = g.createLinearGradient(0, 0, 35, H);
    p.addColorStop(0, a);
    p.addColorStop(1, b);
    return p;
  }
  function stroke(p, c, n) {
    g.lineWidth = n;
    g.strokeStyle = c;
    g.stroke(p);
  }
  function shape(d, c, s = ink, n = 1.7) {
    const p = new Path2D(d);
    if (s) stroke(p, s, n);
    g.fillStyle = c;
    g.fill(p);
  }
  function circle(x, y, radius, c, s, n) {
    const p = new Path2D();
    p.arc(x, y, radius, 0, Math.PI * 2);
    if (s) stroke(p, s, n);
    g.fillStyle = c;
    g.fill(p);
  }
  const fill = [
    wash("#18537a", "#299899"),
    wash("#ebad51", "#b96c37"),
    wash("#52ba9d", "#19716e"),
    wash("#91856b", "#665963"),
  ];
  const coast = new Path2D(),
    border = new Path2D(),
    front = new Path2D(),
    river = new Path2D(),
    foam = new Path2D(),
    places = [],
    woods = [];
  g.lineJoin = g.lineCap = "round";
  g.fillStyle = fill[0];
  g.fillRect(0, 0, W, H);
  for (let j = 0; j < 25 && y0 + j < h; j++) {
    for (let i = 0; i < 54 && x0 + i < w; i++) {
      const k = x0 + i + (y0 + j) * w,
        c = color(k),
        x = i * 8,
        y = j * 8,
        z = Math.imul(k ^ (k >>> 8), 2654435761) >>> 0;
      if (c) {
        g.fillStyle = fill[c];
        g.fillRect(x, y, 8, 8);
        g.fillStyle = "rgba(255,248,190," + (0.043 + 0.042 * Math.sin(x * 0.046 + y * 0.06) + 0.012 * (z % 4)) + ")";
        g.fillRect(x, y, 8, 8);
        if (fort?.[k]) places.push([x + 4, y + 4, 0]);
        else if ((terrain[k] === 3 || terrain[k] === 2) && z % 6 === 2) woods.push([x + 4, y + 4, terrain[k]]);
      } else if (z % 7 === 2) {
        foam.moveTo(x, y + 4);
        foam.lineTo(x + 9, y + 4);
      }
      for (const dx of [1, w]) {
        if ((dx === 1 && x0 + i === w - 1) || k + dx >= owner.length) continue;
        const b = color(k + dx);
        if (terrain[k] === 4 && terrain[k + dx] === 4) {
          river.moveTo(x + 4, y + 4);
          river.lineTo(x + (dx === 1 ? 12 : 4), y + (dx === 1 ? 4 : 12));
        }
        if (c === b) continue;
        const p = !c || !b ? coast : c + b === 3 ? front : border;
        p.moveTo(x + 8, y + 8);
        p.lineTo(dx === 1 ? x + 8 : x, dx === 1 ? y : y + 8);
      }
    }
  }
  stroke(foam, "#95ffeb99", 1.7);
  stroke(coast, "#8de4d777", 10);
  stroke(coast, ink, 5);
  stroke(coast, "#ffecc0", 2);
  stroke(river, "#23485c", 5);
  stroke(river, "#7ee7ef", 2.5);
  const winter = document.getElementById("artSeasons")?.checked && r.tick % 4 === 3;
  let last = [];
  for (const [x, y, t] of woods) {
    if (last.some(([a, b]) => (x - a) ** 2 + (y - b) ** 2 < 340)) continue;
    last.push([x, y]);
    g.save();
    g.translate(x, y);
    g.globalAlpha = 0.87;
    if (t === 3) {
      shape("M-14 6L-5 -5 -1 -13 4 -9 12 5Z", "#63485a");
      shape("M-13 6L-1 -12 -2 -1 -5 0 -4 3Z", "#e0b27c", null);
      shape("M-9 -2L-1 -13 4 -9 8 -3 2 -6 0 -2 -3 -5Z", "#fff7de", null);
    } else
      for (const a of [-5, 4]) {
        g.translate(a, 0);
        shape("M0 -11L6 0 3 -1 8 6 1 5 1 9 -1 9 -1 5 -8 6 -4 -1 -6 0Z", "#13473f");
        shape("M0 -10L-5 0 -2 -1 -5 4 0 2Z", winter ? "#fcffff" : "#b0cb63", null);
        g.translate(-a, 0);
      }
    g.restore();
  }
  stroke(border, "#242434af", 4);
  stroke(border, "#f3d9a3", 1.6);
  stroke(front, "#4b1426", 10);
  stroke(front, "#ff552b", 6);
  stroke(front, "#fff2ba", 2.5);
  for (const town of r.cities) if (!town.dormant) places.unshift([...loc(town.cell), 1]);
  last = [];
  for (const [x, y, t] of places) {
    if (x < 0 || x >= W || y < 0 || y >= H || last.some(([a, b]) => (x - a) ** 2 + (y - b) ** 2 < 510)) continue;
    last.push([x, y]);
    g.save();
    g.translate(x, y);
    if (!t) g.scale(0.7, 0.7);
    shape("M-10 8V-4H-5V-10H5V-4H10V8Z", "#ffdf96", ink, 4);
    shape("M-5 -8L0 -16 6 -8Z M-13 -3L-8 -10 -3 -3Z M3 -3L8 -10 13 -3Z", t ? "#d64527" : "#5d769a", ink, 2.5);
    shape("M-3 8V3Q0 -2 3 3V8Z M-1 -5H1V-2H-1Z", ink, null);
    g.restore();
  }
  const arrows = document.getElementById("showArmies")?.checked;
  last = [];
  for (const move of report?.moves || []) {
    const [x, y] = loc(move.to),
      [a, b] = loc(move.from);
    if (x < 0 || y < 0 || x > W || y > H || last.some(([p, q]) => (p - x) ** 2 + (q - y) ** 2 < 320)) continue;
    last.push([x, y]);
    g.save();
    g.translate(x, y);
    const tone = move.actor === war.a ? gold : mint;
    if (arrows && Math.abs(x - a) + Math.abs(y - b) === 8) {
      g.rotate(Math.atan2(y - b, x - a));
      shape("M-12 -3H-3V-8L9 0 -3 8V3H-12Z", tone, ink, 4);
    } else circle(0, 0, 5, tone, ink, 4);
    g.restore();
  }
  g.save();
  g.translate(...target);
  const ring = new Path2D();
  ring.arc(0, 0, 17, 0, 7);
  stroke(ring, ink, 7);
  stroke(ring, cream, 3);
  for (let i = 0; i < 4; i++) {
    g.rotate(Math.PI / 2);
    shape("M-4 -27L0 -15 4 -27Z", cream, ink, 3);
  }
  g.restore();
  const shade = g.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, "#11152e61");
  shade.addColorStop(0.33, "#11152e00");
  shade.addColorStop(0.75, "#11152e00");
  shade.addColorStop(1, "#11152e70");
  g.fillStyle = shade;
  g.fillRect(0, 0, W, H);
}
function Oo(e) {
  if (!e._render) return;
  const t = e._render;
  ((e._render = null), t());
}
function wr(e, t) {
  if (!t) return Qa(e);
  const a = vn(e),
    n = _o(e);
  if (!n) return;
  const l = n.a >= 0,
    o = e.objective >= 0 ? e.objective : Ot(Ae(e.b)),
    d = l ? n.a : o,
    y = h("artTowns").checked,
    k = h("showArmies").checked,
    u = [r.tick, e.a, e.b, e.since, d, o, k, y, !!r.player].join("/");
  if (t._frontKey === u && t._war === e) return;
  ((t._frontKey = u), (t._war = e));
  const g = ut(d),
    f = ut(o),
    i = g?.localName || g?.name || r.regions.find((R) => R.id === r.region[d])?.name || Yt[r.terrain[d]] || "",
    b = f?.localName || f?.name,
    A = (l ? "Front" : e.objective >= 0 ? "Objective" : "Seat") + (i ? " · " + i : ""),
    M = !1,
    P = Ae(M ? e.b : e.a),
    s = Ae(M ? e.a : e.b),
    E = a?.[M ? "b" : "a"],
    T = a?.[M ? "a" : "b"];
  t.parentElement.dataset.flipped = String(M);
  const L = v("canvas", void 0, "war-chart"),
    p = v("div", void 0, "war-inset");
  (t.replaceChildren(),
    t.classList.add("illustrated-war"),
    (t.disabled = !(d >= 0 && d < r.owner.length)),
    t.disabled || p.append(L),
    l && b && p.append(v("span", (e.objective >= 0 ? "Goal" : "Seat") + " · " + b, "war-goal")),
    t._eye ||
      ((t._eye = new IntersectionObserver(
        (R) => {
          for (const H of R) ((t._inview = H.isIntersecting), t._inview && Oo(t));
        },
        { root: h("drawerBody"), rootMargin: "40px" },
      )),
      t._eye.observe(t)),
    (t._animate = null),
    (t._render = () => {
      if (!r.wars.includes(e) || t._war !== e) return;
      t.disabled || br(L, e, n, d, a);
      let R;
      if (l && k) {
        R = nn(
          {
            a: P,
            b: s,
            e: { kind: "war" },
            field: {
              site101: d,
              terrain: r.terrain[d],
              fort: r.fort[d] || r.fort[n.b],
              season: document.getElementById("artSeasons").checked ? r.tick % 4 : 1,
              light: d % 2,
            },
          },
          !0,
        );
        const H = v("canvas", void 0, "war-art");
        ((H.width = 244), (H.height = 150));
        const G = H.getContext("2d");
        ((t._animate = (X) => {
          (R.paint(X), G.drawImage(R.canvas, 76, 0, 244, 150, 0, 0, 244, 150));
        }),
          t._animate(0.4),
          p.append(H));
      } else ((t._animate = null), y && f && p.append(ht(pt(r, f).index, !0)));
    }),
    t._inview && Oo(t));
  const q = v("div", void 0, "war-location");
  (q.append(v("b", A), v("span", l ? "Watch ›" : "Visit ›")),
    t.append(p, q),
    (t.title = A + (l && b ? " · " + (e.objective >= 0 ? "Objective" : "Seat") + " · " + b : "")),
    t.setAttribute("aria-label", "Watch " + P.name + " and " + s.name + " · " + t.title));
  const S = t.parentElement;
  if (!S) return;
  let B = S.querySelector(".war-gains");
  (B || ((B = ge("", () => Qa(t._war, !0), "war-gains")), t.after(B)),
    (B.disabled = !!r.player || !Wn.get(e)?.length),
    B.replaceChildren(
      v("span", a ? "+" + E : "—"),
      v("b", a ? "Cells this season" : b ? (e.objective >= 0 ? "Goal · " : "Seat · ") + b : "No moves recorded"),
      v("span", a ? "+" + T : "—"),
    ));
  const ae = (R, H) => R.name + " gained " + H + (H === 1 ? " cell" : " cells");
  ((B.title = a ? ae(P, E) + " · " + ae(s, T) : "No observations this season"),
    B.disabled || ((B.title += " · Open history"), B.querySelector("b").append("  ›")),
    B.setAttribute("aria-label", B.title),
    S.style.setProperty("--sideA", "#ffca74"),
    S.style.setProperty("--sideB", "#7ee8d7"));
}
let Zo = 0;
function vr(e) {
  if (!(de.page !== "live" || document.hidden || !ze() || e - Zo < 90 || document.querySelector("dialog[open]"))) {
    Zo = e;
    for (const t of h("watchChronicle").querySelectorAll(".illustrated-war")) {
      if (!t._inview || !t._animate || !t.offsetWidth) continue;
      const a = t.getBoundingClientRect();
      a.top < innerHeight && a.bottom > 0 && t._animate(e / 1e3);
    }
  }
}
function yr(e, t, a) {
  const n = _;
  if (!n || n.war !== t.war || n.lines || !h("showArmies").checked) return !1;
  if (!n.fieldArt) {
    const y = t.a;
    n.fieldArt = nn({
      a: Ae(t.war.a),
      b: Ae(t.war.b),
      e: { kind: "war" },
      field: {
        site101: y,
        terrain: r.terrain[y],
        fort: r.fort[y] || r.fort[t.b],
        season: document.getElementById("artSeasons").checked ? r.tick % 4 : 1,
        light: y % 2,
      },
    });
  }
  const l = n.fieldArt;
  (n.paintTime == null || Math.abs(a - n.paintTime) > 0.045) && (l.paint(ze() ? a : 0), (n.paintTime = a));
  const o = t.radius || 74,
    d = o * 0.66;
  return (
    e.save(),
    e.beginPath(),
    e.ellipse(0, 0, o, d, 0, 0, Math.PI * 2),
    (e.strokeStyle = "#0b1925"),
    (e.lineWidth = 8),
    e.stroke(),
    (e.strokeStyle = "#ffd68b"),
    (e.lineWidth = 4),
    e.stroke(),
    e.clip(),
    e.drawImage(l.canvas, 300, 0, 456, 300, -o, -d, 2 * o, 2 * d),
    e.restore(),
    !0
  );
}
function kr(e, t) {
  if (!t.moves.length) return;
  const { w: a, h: n, owner: l, terrain: o } = r;
  let d = t.moves[0].to;
  if (t.moves.length > 1) {
    let b = 0;
    for (let A = 0; A < t.moves.length; A += Math.ceil(t.moves.length / 12)) {
      const M = t.moves[A].to;
      let P = 0;
      for (const { to: s } of t.moves)
        Math.abs((M % a) - (s % a)) <= 24 && Math.abs(Math.floor(M / a) - Math.floor(s / a)) <= 12 && P++;
      P > b && ((b = P), (d = M));
    }
  }
  const y = Math.max(0, Math.min(a - 49, (d % a) - 24)),
    k = Math.max(0, Math.min(n - 25, Math.floor(d / a) - 12)),
    u = new Uint8Array(1225),
    g = new Uint8Array(1225);
  for (let b = 0; b < 25 && k + b < n; b++)
    for (let A = 0; A < 49 && y + A < a; A++) {
      const M = (b + k) * a + y + A;
      ((g[b * 49 + A] = o[M]), (u[b * 49 + A] = o[M] ? (l[M] === e.a ? 1 : l[M] === e.b ? 2 : 3) : 0));
    }
  const f = [];
  for (const b of t.moves) {
    const A = (b.to % a) - y,
      M = Math.floor(b.to / a) - k;
    A >= 0 && M >= 0 && A < 49 && M < 25 && f.push({ a: A, b: M, ...b });
  }
  f.sort((b, A) => +(A.to === d) - +(b.to === d));
  const i = r.regions.find((b) => b.id === r.region[d]);
  t.sector = { data: u, relief: g, changes: f, name: ut(d)?.name || i?.name || Yt[o[d]], at: d };
}
function Mr(e, t, a, n) {
  if (!n.length || e !== _) return;
  Xn(!1);
  const l = n.slice(),
    o = a.id === t.a ? "a" : "b",
    d = o === "a" ? "b" : "a",
    y = [a, Ae(t[d])],
    k = ["#ffd084", "#79e5d2"],
    u = v("section", void 0, "war-book");
  u.setAttribute("aria-label", "Observed front history");
  const g = v("div"),
    f = v("b"),
    i = v("small"),
    b = v("canvas"),
    A = v("div"),
    M = v("input"),
    P = v("div"),
    s = ge(
      "Back",
      () => {
        ((e.review = null), (be = !0), u.remove(), Me.querySelector(".front-change")?.focus());
      },
      "book-back",
    ),
    E = ge("‹", () => S(q - 1), "book-prev"),
    T = ge("›", () => S(q + 1), "book-next");
  (E.setAttribute("aria-label", "Earlier season"), T.setAttribute("aria-label", "Later season"));
  const L = ge(
    "Front ›",
    () => {
      const B = l[q].sector;
      !B || e !== _ || pn(t, -1, !1, -1, !1, B.at, !0);
    },
    "book-locate",
  );
  ((L.title = "See the current front nearest this recorded change"),
    (M.type = "range"),
    (M.min = 0),
    (M.max = l.length - 1),
    (M.step = 1),
    M.setAttribute("aria-label", "Observed season"),
    (M.oninput = () => S(+M.value)),
    (b.width = 392),
    (b.height = 200),
    b.setAttribute("role", "img"));
  const p = b.getContext("2d");
  (g.append(s, f, L), A.append(b, i), P.append(E, M, T), u.append(g, A, P), Me.append(u));
  let q;
  function S(B) {
    q = Math.max(0, Math.min(l.length - 1, B));
    const ae = l[q],
      R = ae.sector;
    ((M.value = q),
      (E.disabled = q === 0),
      (T.disabled = q === l.length - 1),
      (e.review = { row: ae, first: a.id }),
      (e.manual = !1),
      (be = !0),
      Me.querySelector(".return-focus")?.remove(),
      (f.textContent = ct(ae.tick)),
      M.setAttribute("aria-valuetext", f.textContent),
      (L.disabled = !R),
      (b.hidden = !R),
      i.replaceChildren());
    const H = v("strong", R ? R.name : "No cells changed hands");
    i.append(H);
    for (let Y = 0; Y < 2; Y++) {
      const x = v("span"),
        w = y[Y];
      ((x.style.color = k[Y]), x.append(At(w), v("b", w.name), v("em", "+" + ae[Y ? d : o])), i.append(x));
    }
    if (
      (i.append(
        v(
          "span",
          R
            ? ae.a + ae.b === 1
              ? "1 cell changed hands"
              : R.changes.length + " of " + (ae.a + ae.b) + " gains shown"
            : "Front held this season",
        ),
      ),
      !R)
    )
      return;
    (sector91(p, R, a.id, o !== "a", ae.tick % 4),
      b.setAttribute("aria-label", R.name + " · " + R.changes.length + " marked gains in this sector"));
  }
  (run91(u, M, l, S, () => q), S(l.length - 1), M.focus({ preventScroll: !0 }));
}
const Tt = h("frontQuick");
Tt.onclick = () => {
  h("wire").dataset.state === "live" && Qa(Tt.war);
};
function Cr(e) {
  const t = e && r.events[e.record - 1],
    a = t?.pair || t?.actors,
    n =
      a &&
      ["war", "capture", "landing", "strike", "liberation", "revolt"].includes(t.kind) &&
      r.wars.find((u) => u.since <= t.tick && a.includes(u.a) && a.includes(u.b));
  if (((Tt.war = n), (Tt.hidden = !n), !n)) return;
  const l = Ae(n.a),
    o = Ae(n.b);
  if (!l || !o) {
    Tt.hidden = !0;
    return;
  }
  const d = vn(n),
    y = d ? d.a - d.b : 0;
  (d ? (Tt.dataset.report = String(y)) : delete Tt.dataset.report,
    Tt.style.setProperty("--adv", 50 + Math.max(-43, Math.min(43, Math.round(n.score * 2.6))) + "%"));
  const k = JSON.stringify([l.name, o.name, l.flag, o.flag, y, n.score, d?.a, d?.b]);
  if (Tt.dataset.sides !== k || Tt._row101 !== d || Tt._arrows101 !== document.getElementById("showArmies").checked) {
    Tt.dataset.sides = k;
    const u = d && d.a + d.b;
    gains91(Tt, l, o, d);
  }
}
const Wn = new WeakMap();
let tn = [];
function xr(e, t) {
  if (!t.moves.length || !je || !ze() || !h("showArmies").checked || Je?.active) return;
  const a = performance.now(),
    n = r;
  tn = tn.filter((l) => l.world === n && l.tick >= n.tick - 1 && a - l.start < 1900);
  for (const l of [e.a, e.b]) {
    const o = t.moves.filter(
      (y) =>
        y.actor === l &&
        n.owner[y.to] === l &&
        (Math.abs(y.from - y.to) === n.w ||
          (Math.abs(y.from - y.to) === 1 && Math.floor(y.from / n.w) === Math.floor(y.to / n.w))),
    );
    if (!o.length) continue;
    const d = Ae(l);
    d && (Xa(d), tn.push({ moves: o, war: e, world: n, id: l, n: d, start: a, tick: n.tick }));
  }
  tn.length > 36 && tn.splice(0, tn.length - 36);
}
function Sr(e, t, a, n, l, o, d, y, k, u) {
  if (
    !a.armies ||
    !a.animated ||
    a.layer !== "political" ||
    a.provinceMode ||
    a.tool !== "inspect" ||
    !je ||
    k < 2.1 ||
    !tn.length
  )
    return;
  const g = [],
    f = d < 480 ? 3 : 6,
    i = (A, M, P) => A > P.l - 18 && A < P.r + 18 && M > P.t - 16 && M < P.b + 24,
    b = new Set();
  for (let A = tn.length - 1; A >= 0 && g.length < f; A--) {
    const M = tn[A],
      P = u - M.start;
    if (!(P < 0 || P >= 1900 || M.world !== t || t.tick - M.tick > 1 || b.has(M.id) || !t.wars.includes(M.war)))
      for (const s of M.moves) {
        if (t.owner[s.to] !== M.id) continue;
        const [E, T] = o(s.to);
        if (
          E < 24 ||
          T < 29 ||
          E > d - 24 ||
          T > y - 19 ||
          l.some((X) => i(E, T, X)) ||
          a.nameBoxes?.some((X) => i(E, T, X.box)) ||
          a.clashes?.some((X) => X.box && i(E, T, X.box)) ||
          (a.glass && i(E, T, a.glass.box)) ||
          n.some((X) => Math.hypot(X.x - E, X.y - T) < X.r + 18) ||
          g.some((X) => Math.hypot(E - X.x, T - X.y) < 87)
        )
          continue;
        const [L, p] = o(s.from),
          q = Math.atan2(T - p, E - L),
          S = Math.min(1, P / 510),
          B = 1 - (1 - S) ** 3,
          ae = L + (E - L) * B,
          R = p + (T - p) * B,
          H = Math.max(0, Math.min(1, P / 120, (1900 - P) / 600));
        (g.push({ x: E, y: T }),
          b.add(M.id),
          e.save(),
          e.translate(ae, R),
          (e.globalAlpha = H),
          (e.lineJoin = "round"),
          P < 950 &&
            (e.beginPath(),
            e.arc(0, 0, 4 + P * 0.016, 0, Math.PI * 2),
            (e.lineWidth = 1.9),
            (e.strokeStyle = "#ffe7a4"),
            (e.globalAlpha = H * (1 - P / 950)),
            e.stroke(),
            (e.globalAlpha = H)),
          e.save(),
          e.rotate(q),
          e.scale(Math.min(1.15, 0.79 + k * 0.024), 1),
          e.beginPath(),
          e.moveTo(-13, -3),
          e.lineTo(0, -3),
          e.lineTo(-1, -7),
          e.lineTo(11, 0),
          e.lineTo(-1, 7),
          e.lineTo(0, 3),
          e.lineTo(-13, 3),
          e.lineTo(-10, 0),
          e.closePath(),
          (e.lineWidth = 4),
          (e.strokeStyle = "#172130"),
          e.stroke(),
          (e.fillStyle = M.n.color || "#e1a943"),
          e.fill(),
          (e.lineWidth = 1.5),
          (e.strokeStyle = "#ffe7ab"),
          e.stroke(),
          e.restore());
        const G = Xa(M.n);
        (G &&
          ((e.fillStyle = "#162332"),
          e.fillRect(-10, -23, 20, 15),
          (e.fillStyle = "#ffeabf"),
          e.fillRect(-9, -22, 18, 13),
          e.drawImage(G, -8, -21, 16, 11)),
          e.restore());
        break;
      }
  }
}
function Tr() {
  const e = new Map(),
    t = r.tick + 1;
  for (const a of r.wars) e.set(a, { tick: t, a: 0, b: 0, moves: [] });
  Oi(r, 1, void 0, (a, n, l, o) => {
    const d = e.get(a);
    d && (o === a.a ? d.a++ : d.b++, d.moves.length < 128 && d.moves.push({ from: n, to: l, actor: o }));
  });
  for (const [a, n] of e) {
    if (!r.wars.includes(a)) continue;
    const l = Wn.get(a) || [];
    ((n.score = a.score), kr(a, n), l.push(n), l.length > 16 && l.shift(), Wn.set(a, l), xr(a, n));
  }
}
function vn(e) {
  const t = Wn.get(e)?.at(-1);
  return t?.tick === r.tick ? t : null;
}
function Xn(e) {
  const t = _;
  if (
    (e && t?.review && ((t.review = null), Me.querySelector(".war-book")?.remove()),
    !t?.war || !r.wars.includes(t.war) || Xt)
  )
    return;
  ((t.broadcast = e),
    (je = e),
    (Xe = 0),
    (Dt = 0),
    (be = !0),
    e && ((t.manual = !1), Me.querySelector(".return-focus")?.remove()));
  const a = Me.querySelector(".front-run");
  (a.setAttribute("aria-pressed", String(e)), (a.textContent = e ? "Pause" : "Go live"), un());
}
function Ho(e, t) {
  if (_ !== e) return;
  if (!r.wars.includes(e.war)) {
    const { a: o, b: d, since: y } = e.war,
      k = r.events.findLast(
        (u) =>
          u.tick === r.tick &&
          u.kind === "peace" &&
          u.tick >= y &&
          [o, d].every((g) => (u.pair || u.actors || []).includes(g)),
      );
    (mt(!1), k ? gt(k.id) : rt("The front has closed."), un(), (be = !0));
    return;
  }
  const a = e.duel,
    n = r.owner,
    l = a && ((n[a.a] === e.war.a && n[a.b] === e.war.b) || (n[a.b] === e.war.a && n[a.a] === e.war.b));
  pn(e.war, l ? a.a : -1, e.atGoal, l ? a.b : -1, t && je, e.m.at, e.lines);
}
function Do() {
  if (!_?.war || Xt || document.querySelector("dialog[open]")) return;
  const e = _;
  (Xn(!1), ao(), Ho(e, !1), Lt(), _t(nt, !0));
}
function Lr(e, t, a) {
  const n = _,
    l = Wn.get(e) || [],
    o = vn(e),
    d = v("div", void 0, "front-watch"),
    y = ge(n.broadcast ? "Pause" : "Go live", () => Xn(!n.broadcast), "front-run");
  (y.setAttribute("aria-pressed", String(!!n.broadcast)), (y.title = "Watch this front at one season per 1.3 seconds"));
  const k = ge("+ Season", Do, "front-step");
  k.title = "Advance the world one season and stay here";
  const u = ge("", () => Mr(n, e, t, l), "front-change");
  u.disabled = !l.length;
  const g = v("canvas");
  ((g.width = 256), (g.height = 46));
  const f = g.getContext("2d"),
    i = t.id === e.a ? "a" : "b",
    b = i === "a" ? "b" : "a",
    A = [t, Ae(t.id === e.a ? e.b : e.a)],
    M = o
      ? A[0].name +
        " gained " +
        o[i] +
        (o[i] === 1 ? " cell" : " cells") +
        " · " +
        A[1].name +
        " gained " +
        o[b] +
        (o[b] === 1 ? " cell" : " cells")
      : "No seasons observed yet",
    P = v("small", o ? "+" + o[i] + "   History ›   +" + o[b] : "Seasonal gains");
  ((u.title = M),
    u.setAttribute("aria-label", "Front history · " + M),
    g.setAttribute("role", "img"),
    g.setAttribute("aria-label", M));
  const s = Math.max(1, ...l.map((T) => Math.max(T.a, T.b))),
    E = ["#ffce81", "#84e3da"];
  ((f.fillStyle = "#5b787c"), f.fillRect(0, 22, 256, 2));
  for (let T = 0; T < 16; T++) {
    const L = l[l.length - 16 + T],
      p = T * 16 + 1;
    if (((f.fillStyle = "#efdfac33"), f.fillRect(p, 2, 1, 42), !!L)) {
      for (const [q, S] of [i, b].entries()) {
        const B = L[S] ? Math.max(4, Math.round((L[S] * 20) / s)) : 0;
        ((f.fillStyle = E[q]), f.fillRect(p + 2, q ? 24 : 22 - B, 12, B));
      }
      !L.a && !L.b && ((f.fillStyle = "#e5dcc7"), f.fillRect(p + 5, 21, 6, 4));
    }
  }
  for (const [T, L] of Array.from(Me.querySelectorAll(".front-side")).entries())
    (L.style.setProperty("--team", E[T]),
      (L.title += " · " + (o ? "+" + o[T ? b : i] + " cells this season" : "No report yet")),
      L.setAttribute("aria-label", L.title));
  (chart101(g, l, t.id, i === "b"), u.append(P, g), d.append(y, u, k), Me.querySelector(".front-sides").after(d));
}
function Ar(e, t, a) {
  const n = _,
    l = v("canvas"),
    o = l.getContext("2d");
  ((l.width = 184), (l.height = 128));
  const { w: d, h: y, terrain: k, owner: u } = r,
    g = 7.75,
    f = t % d,
    i = Math.floor(t / d),
    b = new Map(r.nations.map((L) => [L.id, L.color]));
  ((o.fillStyle = "#0b2635"),
    o.fillRect(0, 0, 184, 128),
    o.save(),
    o.translate(92 - 3.875, 46 - 3.875),
    o.scale(g, g),
    (o.lineJoin = "round"));
  const A = new Path2D(),
    M = new Path2D();
  for (let L = -6; L < 12; L++)
    for (let p = -12; p < 13; p++) {
      if (f + p < 0 || f + p >= d || i + L < 0 || i + L >= y) continue;
      const q = t + p + L * d,
        S = u[q];
      ((o.fillStyle = k[q] ? b.get(S) || "#baa475" : "#186489"),
        o.fillRect(p, L, 1.08, 1.08),
        k[q] === 4 && ((o.fillStyle = "#9fe3e9"), o.fillRect(p, L + 0.4, 1, 0.19)),
        k[q] === 3 &&
          ((o.fillStyle = "#fcf2c17a"),
          o.beginPath(),
          o.moveTo(p, L + 1),
          o.lineTo(p + 0.5, L + 0.1),
          o.lineTo(p + 1, L + 1),
          o.fill()));
      for (const B of [1, d]) {
        if ((B === 1 && f + p === d - 1) || q + B >= u.length || u[q + B] === S) continue;
        const ae = u[q + B],
          R = (S === e.a && ae === e.b) || (S === e.b && ae === e.a) ? A : M;
        (R.moveTo(p + 1, L + 1), R.lineTo(p + (B === 1 ? 1 : 0), L + (B === 1 ? 0 : 1)));
      }
    }
  function P(L, p, q) {
    ((o.strokeStyle = p), (o.lineWidth = q), o.stroke(L));
  }
  (P(M, "#253036a0", 0.16), P(A, "#59192f", 0.69), P(A, "#ff6b39", 0.41), P(A, "#fff4b1", 0.19));
  for (const L of vn(e)?.moves || []) {
    const p = (L.to % d) - f,
      q = Math.floor(L.to / d) - i;
    ((o.fillStyle = "#fffbda"), o.fillRect(p + 0.14, q + 0.14, 0.72, 0.72));
  }
  (o.restore(),
    o.beginPath(),
    o.arc(92, 46, 14, 0, Math.PI * 2),
    (o.strokeStyle = "#1e263a"),
    (o.lineWidth = 8),
    o.stroke(),
    (o.strokeStyle = "#fff2bd"),
    (o.lineWidth = 4),
    o.stroke());
  const s = ge(
      "",
      () => {
        n === _ && ((n.lines = !n.lines), T(), (be = !0));
      },
      "front-lens",
    ),
    E = v("b");
  function T() {
    const L = n.lines || !h("showArmies").checked;
    (s.setAttribute("aria-pressed", String(L)),
      (E.textContent = L ? "Soldiers" : "See line"),
      (s.title = L ? "Show the battle illustration" : "Reveal the border beneath the battle"));
  }
  (s.append(l, E),
    T(),
    (!h("showArmies").checked || Ft !== "political") &&
      ((E.textContent = "Front"), (s.disabled = !0), (s.title = "Local border")),
    a.replaceChildren(s),
    a.removeAttribute("role"),
    a.removeAttribute("tabindex"),
    a.removeAttribute("aria-label"),
    (a.onclick = a.onkeydown = null),
    (a.title = ""));
}
function Pr(e) {
  const { w: t, h: a, owner: n } = r,
    l = e.cell,
    o = n[l],
    d = l % t,
    y = Math.floor(l / t),
    k = new Map();
  for (const i of r.wars) (i.a === o || i.b === o) && k.set(i.a === o ? i.b : i.a, i);
  if (!k.size) return;
  let u,
    g = 1 / 0;
  const f = Math.min(20, Math.max(7, Math.ceil(t * 0.055)));
  for (let i = Math.max(0, y - f); i <= Math.min(a - 1, y + f); i++)
    for (let b = Math.max(0, d - f); b <= Math.min(t - 1, d + f); b++) {
      const A = i * t + b,
        M = (d - b) ** 2 + (y - i) ** 2;
      if (!(M >= g || M > f * f || n[A] !== o)) {
        for (const P of [A - 1, A + 1, A - t, A + t])
          if (!(Math.abs((P % t) - b) > 1 || !k.has(n[P]))) {
            ((u = [k.get(n[P]), Math.min(P, A), !1, Math.max(P, A)]), (g = M));
            break;
          }
      }
    }
  return u;
}
function Ir(e, t, a, n, l, o, d, y, k) {
  if (!a.armies || a.layer !== "political" || a.provinceMode || !ze() || a.film || (_ && !_.war)) return;
  const u = [],
    g = _?.war,
    f = Math.max(0, k - zo);
  if (!g && f > 1750) return;
  const i = Math.min(1, f / 540),
    b = 1 - (1 - i) ** 3,
    A = g ? [g] : t.wars;
  for (const M of A) {
    const P = vn(M);
    if (P)
      for (const { from: s, to: E, actor: T } of P.moves) {
        if (u.length >= (d < 500 ? 5 : 10)) break;
        if (t.owner[E] !== T) continue;
        const [L, p] = o(E),
          [q, S] = o(s),
          B = Math.hypot(L - q, p - S);
        if (
          B < 3 ||
          B > 95 ||
          L < 21 ||
          p < 21 ||
          L > d - 21 ||
          p > y - 21 ||
          l.some((Y) => L > Y.l - 22 && L < Y.r + 22 && p > Y.t - 22 && p < Y.b + 22) ||
          n.some((Y) => Math.hypot(L - Y.x, p - Y.y) < Y.r + 13) ||
          u.some((Y) => Math.hypot(Y.x - L, Y.y - p) < 37)
        )
          continue;
        const ae = Math.min(1, 22 / B),
          R = L + (q - L) * ae,
          H = p + (S - p) * ae;
        if (
          a.marchObstacles?.some(
            (Y) =>
              Y.l < Math.max(R, L) + 8 &&
              Y.r > Math.min(R, L) - 8 &&
              Y.t < Math.max(H, p) + 8 &&
              Y.b > Math.min(H, p) - 8,
          )
        )
          continue;
        if (a.duel) {
          const [Y, x] = o(a.duel.a);
          if (Math.hypot(Y - L, x - p) < 70) continue;
        }
        u.push({ x: L, y: p });
        const G = Ae(T)?.color || "#eeb55b";
        (e.save(),
          e.translate(L, p),
          e.rotate(Math.atan2(p - S, L - q)),
          (e.globalAlpha = g ? 0.88 : Math.min(0.96, Math.max(0, (1750 - f) / 640))));
        const X = Math.min(22, B + 5);
        (e.translate(-X * (1 - b), 0),
          e.beginPath(),
          e.moveTo(-X, -2.6),
          e.lineTo(-4, -2.6),
          e.lineTo(-5, -6),
          e.lineTo(4, 0),
          e.lineTo(-5, 6),
          e.lineTo(-4, 2.6),
          e.lineTo(-X, 2.6),
          e.closePath(),
          (e.strokeStyle = "#172334"),
          (e.lineWidth = 4),
          e.stroke(),
          (e.strokeStyle = "#fff0bb"),
          (e.lineWidth = 1.85),
          e.stroke(),
          (e.fillStyle = G),
          e.fill(),
          e.restore());
      }
  }
}
let zo = -1e4;
function pn(e, t = -1, a = !1, n = -1, l = !1, o = -1, d = !1) {
  if (!e || !r.wars.includes(e) || Je?.active || document.body.classList.contains("clean")) return;
  const y = Ae(e.a),
    k = Ae(e.b);
  if (!y || !k) return;
  const { owner: u, w: g } = r,
    f = Number.isInteger(e.objective) && e.objective >= 0 && e.objective < u.length ? e.objective : Ot(k);
  let i = 1 / 0;
  const b = (m, I) => (u[m] === e.a && u[I] === e.b) || (u[m] === e.b && u[I] === e.a),
    A = new Set(r.cities.map((m) => m.cell)),
    M = o >= 0 && !a ? o : f;
  if (t < 0)
    for (let m = 0; m < u.length; m++) {
      if ((u[m] !== e.a && u[m] !== e.b) || !((m % g < g - 1 && b(m, m + 1)) || (m + g < u.length && b(m, m + g))))
        continue;
      const I = m % g < g - 1 && b(m, m + 1) ? m + 1 : m + g,
        W = Math.hypot((m % g) - (M % g), Math.floor(m / g) - Math.floor(M / g)) + (A.has(m) || A.has(I) ? 8 : 0);
      W < i && ((t = m), (i = W), (n = I));
    }
  const P = a || t < 0 ? f : t;
  if (P < 0) return;
  de.page && de.show();
  const s = Nt({ kind: "war", cell: P, actors: [y.id, k.id] });
  s.origin = s.alternate = -1;
  const E = t >= 0 && n >= 0 && b(t, n);
  _ = { m: s, war: e, lines: d, atGoal: a, broadcast: l, duel: E && !a ? { war: e, a: t, b: n } : null };
  const T = [],
    L = Math.round(e.score),
    p = Math.max(0, Math.min(100, Math.round(e.exhaustion || 0))),
    q = [];
  for (let m = r.events.length - 1; m >= 0 && q.length < 40; m--) {
    const I = r.events[m];
    if (I.tick < e.since) break;
    const W = I.pair || I.actors;
    I.tick <= r.tick &&
      I.id === m + 1 &&
      W?.includes(y.id) &&
      W.includes(k.id) &&
      ["war", "capture", "landing", "revolt", "liberation", "strike", "petition", "counter"].includes(I.kind) &&
      q.push(I.id);
  }
  const S = ut(f),
    B = S?.localName || S?.name || r.regions.find((m) => m.id === r.region[f])?.name;
  (t >= 0 &&
    f >= 0 &&
    t !== f &&
    T.push(
      ge(a ? "Front line" : e.objective >= 0 ? "Objective" : "Seat", () => pn(e, t, !a, n), "primary shift-front"),
    ),
    q.length && T.push(ge("Replay", () => gt(q[0], q), "front-replay")),
    T.push(ge("Follow", () => ga(ma(s.e)), "lock-site")),
    r.wars.length > 1 && T.push(ge("Next war", () => pn(r.wars[(r.wars.indexOf(e) + 1) % r.wars.length]), "next-war")),
    Da(
      s,
      T,
      (a || t < 0 ? (e.objective >= 0 ? "Objective" : "Seat") : "Front line") +
        " · " +
        (a || t < 0
          ? B || Yt[r.terrain[P]]
          : ut(P)?.name || r.regions.find((m) => m.id === r.region[P])?.name || Yt[r.terrain[P]]),
      "Since " + ct(e.since),
    ),
    (Me.dataset.mode = "front"),
    (Vt.hidden = !0),
    (Me.querySelector(".scene-copy small").textContent = "Since " + ct(e.since)));
  const ae = Me.querySelector(".scene-head"),
    R = ae.querySelector(".scene-plate");
  if (E && !a) Ar(e, P, R);
  else if (S) {
    (R.replaceChildren(ht(pt(r, S).index, !0)),
      (R.title = "Visit " + B),
      R.setAttribute("role", "button"),
      (R.tabIndex = 0),
      R.setAttribute("aria-label", R.title),
      (R.onclick = () => dt(S)),
      (R.onkeydown = (I) => {
        (I.key === "Enter" || I.key === " ") && (I.preventDefault(), dt(S));
      }));
    const m = oa(r, f);
    m && ae.style.setProperty("--battle-image", 'url("' + m.image + '")');
  }
  const H = v("div", void 0, "scene-meter"),
    G = v("span"),
    X = v("i");
  ((X.style.width = p + "%"),
    G.append(X),
    H.append(G, v("b", p + "% exhaustion")),
    ae.querySelector(".scene-copy").append(H));
  const Y = v("div", void 0, "front-sides"),
    x = !1,
    w = x ? k : y,
    c = x ? -L : L;
  for (const m of x ? [k, y] : [y, k]) {
    const I = ge(
        "",
        () => {
          (mt(!1), (Ze = m.id), (Ye = Ot(m)), de.show("nation"));
        },
        "front-side",
      ),
      W = v("div");
    if ((W.append(v("b", m.name)), E)) {
      const $ = Math.round((r.supply[u[t] === m.id ? t : n] * 100) / 255),
        F = v("small", $ + "% supply");
      ((F.style.color = $ < 40 ? "#ffb084" : "#88e4c9"), W.append(F));
    }
    if (
      (I.append(At(m), W),
      (I.title = "Open " + m.name),
      I.setAttribute("aria-label", I.title + " " + (W.querySelector("small")?.textContent || "")),
      Y.append(I),
      m === w)
    ) {
      const $ = v("span", c ? (c > 0 ? "◂ " : "") + "+" + Math.abs(c) + (c < 0 ? " ▸" : "") : "Even");
      (($.title = L ? (L > 0 ? y : k).name + " leads by " + Math.abs(L) : "Even war score"),
        $.setAttribute("aria-label", $.title),
        Y.append($));
    }
  }
  (ae.after(Y), r.player || Lr(e, w, E));
}
function Nr(e) {
  Cr(e);
  const t = h("guideLine"),
    a = ve && De.style === "story";
  if (((t.hidden = !a), !a)) return;
  const n = De.lock,
    l = re.tracked,
    o = re.followed,
    d = n || (l ? { kind: "pair", id: l } : o ? { kind: "nation", id: o } : ma(e));
  let y = za(d);
  const k = ve.cue,
    u = k?.item === e,
    g = u ? k.step : 0,
    f = n
      ? "Pinned"
      : l || o
        ? "Following"
        : g > 1
          ? (k.source ? "Linked · " : "Story · ") + g
          : u && k.why === "Your focus"
            ? "Priority"
            : "Guided";
  y || (y = De.query || r.mapName);
  if (!Tt.hidden && y === Tt._reverse101) y = Tt._label101;
  const i = h("guideCurrent"),
    b = h("guidePin"),
    A = (P, s) => {
      P.textContent !== s && (P.textContent = s);
    },
    M = (!re.autoCamera || re.cameraHeld || Mt) && !n && !l && !o;
  (A(i.firstChild, M ? "Exploring" : f),
    A(i.lastChild, M ? r.mapName : y),
    (i.title = y + " · " + (u ? k.why : "Guide")),
    (b._visit = null),
    (b.title = ""),
    (b._target = d),
    A(b, n ? "Release" : l || o ? "Settings" : d ? "Stay here" : "Choose"),
    b.setAttribute("aria-pressed", String(!!n)),
    !e &&
      n &&
      (A(h("dispatchTime"), "Watching " + y),
      A(h("dispatchText"), "Waiting for the next event"),
      (h("locateDispatch").hidden = !0)));
}
((h("guidePin").onclick = () => {
  const e = h("guidePin")._visit;
  if (h("wire").dataset.state === "explore" && e && r.cities.includes(e) && !e.dormant) return dt(e);
  if (De.lock) return Fo();
  if (re.followed || re.tracked || !h("guidePin")._target) return ba();
  ga(h("guidePin")._target);
}),
  (h("guideCurrent").onclick = () => ba()));
function ba() {
  wt("Smart director", (e, t) => {
    t.classList.add("director-panel");
    const a = v("div", void 0, "guide-options"),
      n = v("input");
    ((n.value = De.query),
      (n.type = "search"),
      (n.maxLength = 96),
      (n.placeholder = "Wars near Vienna, treaties, France…"),
      n.setAttribute("aria-label", "Prioritize places, nations or events"));
    let l = De.style;
    function o(i) {
      l = i;
      for (const b of a.children) b.setAttribute("aria-pressed", String(i === b.dataset.choice));
    }
    for (const [i, b, A, M] of [
      ["story", "Guided", "Stay for the next development", 41],
      ["world", "World", "Jump to major events", 38],
    ]) {
      const P = Oe("", () => o(i));
      ((P.dataset.choice = i), P.append(ht(M), v("b", b), v("small", A)), a.append(P));
    }
    o(l);
    const d = v("div", void 0, "guide-picks");
    for (const i of ["Wars", "Treaties", "Towns", "Rulers", "Clear"])
      d.append(
        Oe(i, () => {
          n.value = i === "Clear" ? "" : i;
        }),
      );
    const y = Oe("Apply guide", () => {
      ((De.style = l),
        (l === "world" || De.query !== n.value.trim()) && (De.lock = null),
        hr(n.value.trim()),
        wn(),
        t.close(),
        ve || (ve = In()),
        (be = !0));
    });
    ((y.className = "guide-apply"), e.append(a));
    const k = ve?.cue;
    if (k && k.item.record === at?.record && De.style === "story") {
      const i = k.source
          ? "Linked to an earlier record"
          : k.why === "Same nations"
            ? "The same two nations are in the news"
            : k.why === "Same place"
              ? "Another event at this location"
              : k.why === "Your focus"
                ? "Matches your focus"
                : k.why === "Following"
                  ? "Matches who you follow"
                  : "Selected for its impact",
        b = v("div", void 0, "guide-reason");
      (b.append(v("small", k.item.label + " · Y" + (1 + Math.floor(k.item.tick / 4))), v("b", i)), e.append(b));
    }
    const u = v("label", "Prioritize");
    ((u.htmlFor = "guideSearch"), (n.id = "guideSearch"));
    const g = v("p", void 0, "guide-preview"),
      f = () => {
        const i = n.value,
          b = (P) =>
            " " +
            P.normalize("NFKD")
              .replace(/[\u0300-\u036f]/g, "")
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, " ")
              .trim() +
            " ",
          A = b(i),
          M = new Set();
        for (const P of [...r.nations, ...r.cities]) {
          const s = P.localName || P.name;
          s && b(s).length > 3 && A.includes(b(s)) && M.add(s);
        }
        g.textContent = M.size
          ? "In view · " + [...M].slice(0, 3).join(" · ")
          : "Priorities guide the camera. Stay here locks a story.";
      };
    (d.addEventListener("click", f),
      (n.oninput = f),
      f(),
      e.append(u, n, d, g),
      De.lock &&
        e.append(
          Oe("Release · " + za(De.lock), () => {
            (Fo(), t.close());
          }),
        ),
      (re.followed || re.tracked) &&
        e.append(
          Oe(
            "Stop following " + za(re.tracked ? { kind: "pair", id: re.tracked } : { kind: "nation", id: re.followed }),
            () => {
              (re.follow(0), t.close());
            },
          ),
        ),
      re.preferences().cameraOff &&
        e.append(
          Oe("Enable automatic camera", () => {
            (re.setAutoCamera(!0), t.close());
          }),
        ),
      e.append(y),
      (n.onkeydown = (i) => {
        i.key === "Enter" && (i.preventDefault(), y.click());
      }));
  });
}
const hydroCache86 = new WeakMap();
function waters86(a, s) {
  let t = hydroCache86.get(a);
  if (!t || t.land !== a.terrain || t.count !== a.cities.length) {
    const o = new Map();
    if (a.mapId === "earth" || a.mapId === "europe") {
      const e = a.mapId === "earth",
        n = (i) => new Set(i.split("|")),
        g = n(
          e
            ? "Victoria|Monterey|Moose Factory|Veracruz|Rio de Janeiro|Recife|Buenos Aires|Cayenne|Lisbon|Venice|Gdańsk|Athens|Kilwa|Istanbul|Edo|Hakodate|Malacca|Manila|Ternate|Sydney|Melbourne|Perth|Cairns|Wellington"
            : "Copenhagen|Edinburgh|Dublin|Venice|Amsterdam|Stettin|Aarhus|Malmö|Barcelona|Lisbon|Gdańsk|Stockholm|Oslo|Naples|Palermo|Cagliari|Ajaccio|Riga|Marseille",
        ),
        k = n(
          e
            ? "Salem|Spokane|Dawson|Bawating|Québec|Chillicothe|Cahokia|Santiago|Manaus|Toledo|Bordeaux|London|Cologne|Belgrade|Kangaba|Kaolack|Tete|Cairo|Baghdad|Delhi|Dhaka|Nanjing|Chengdu|Guangzhou|Seoul|Moscow|Kazan|Tobolsk|Irkutsk|Aigun"
            : "London|Paris|Turin|Milan|Florence|Munich|Vienna|Brussels|Berlin|Warsaw|Buda|York|Rouen|Rennes|Bordeaux|Toulouse|Grenoble|Bern|Rome|Innsbruck|Prague|Stuttgart|Cologne|Dresden|Kraków|Poznań|Seville|Zaragoza|Zagreb|Belgrade|Hanover|Orléans",
        ),
        M = n("Angkor|Nara|Trowulan|Thanjavur|Bidar|Dhaka|Nanjing|Chengdu|Guangzhou|Seoul"),
        f = n(
          "Paris|London|Buda|Rome|Prague|Dresden|Cologne|Orléans|Belgrade|Florence|Turin|Zaragoza|Québec|Cairo|Baghdad|Moscow|Delhi|Toledo",
        ),
        m = n(
          "Vienna|Milan|Bern|York|Kraków|Stuttgart|Rouen|Innsbruck|Bordeaux|Munich|Hanover|Salem|Spokane|Kazan|Dawson|Irkutsk",
        );
      for (const i of a.cities) {
        const r = i.atlasName;
        r && o.set(i.cell, [g.has(r), k.has(r), e && M.has(r), f.has(r) ? 8 : m.has(r) ? 6 : 0]);
      }
    }
    hydroCache86.set(a, (t = { land: a.terrain, count: a.cities.length, fixed: o }));
  }
  let u = t.fixed.get(s);
  if (u) return u;
  let l = 0,
    c = !1;
  const d = s % a.w,
    h = Math.floor(s / a.w);
  for (let o = Math.max(0, h - 1); o <= Math.min(a.h - 1, h + 1); o++)
    for (let e = d - 1; e <= d + 1; e++) {
      if (!a.wrapX && (e < 0 || e >= a.w)) continue;
      const n = a.terrain[o * a.w + ((e + a.w) % a.w)];
      (n === 0 && l++, n === 4 && (c = !0));
    }
  return [l >= 2, l < 2 && c, !1];
}
function ja(e, t) {
  const a = t % e.w,
    n = Math.floor(t / e.w),
    l = [0, 0, 0, 0, 0, 0],
    o = Math.max(2, Math.min(9, Math.round(e.w / 74)));
  for (let i = Math.max(0, n - o); i <= Math.min(e.h - 1, n + o); i++)
    for (let b = a - o; b <= a + o; b++)
      (e.wrapX || (b >= 0 && b < e.w)) && l[e.terrain[i * e.w + ((b + e.w) % e.w)]]++;
  const [d, y] = waters86(e, t),
    k = y || d,
    u = l[5] > o,
    g = l[3] > o,
    f = l[2] > o * 2;
  return {
    coast: d,
    river: y,
    wet: k,
    dry: u,
    high: g,
    woods: f,
    label: d ? "Coast" : y ? "River" : u ? "Desert" : g ? "Highlands" : f ? "Woodland" : "Lowlands",
  };
}
function $n(e) {
  return [94, 103, 104, 105, 106, 107, 140, 145, 147, 148, 149, 150, 152, 154, 80, 137, 81].includes(e)
    ? "dunes"
    : [97, 98, 112, 133, 136, 139, 141, 142, 146, 153, 155, 160, 163].includes(e)
      ? "jungle"
      : [52, 53, 54, 90, 102, 113, 114, 119, 122, 130, 84, 131, 151, 159, 128].includes(e)
        ? "peaks"
        : [
              55, 57, 58, 59, 72, 75, 83, 86, 87, 88, 89, 91, 96, 110, 111, 76, 19, 120, 121, 124, 127, 134, 135, 138,
              143, 144, 157, 161, 162, 164, 165, 167, 170, 132, 166, 64, 78, 79, 92,
            ].includes(e)
          ? "bay"
          : [95, 99, 100, 101, 116, 156, 158].includes(e)
            ? "east"
            : [108, 109, 115, 66, 118, 123, 125, 126, 129, 168, 169, 67, 65, 69].includes(e)
              ? "pine"
              : "hills";
}
function style90(e, h, u) {
  const i = e?.atlasName || e?.name || "";
  return /Edo|Hakodate|Nara|Seoul|Nanjing|Guangzhou|Chengdu|Angkor|Trowulan|Aigun/.test(i)
    ? 5
    : /Cairo|Baghdad|Delhi|Istanbul|Kazan|Isfahan|Tunis|Marrakesh|Samarkand|Dhaka|Bidar|Agra|Damascus/.test(i) ||
        u === 5
      ? 4
      : /Moscow|Kiev|Kyiv|Novgorod|Tobolsk|Irkutsk|Minsk/.test(i)
        ? 6
        : /Prague|Vienna|Buda|Munich|Innsbruck|Bern|Zagreb|Kraków|Stuttgart|Salem/.test(i)
          ? 1
          : /Florence|Milan|Rome|Venice|Turin|Barcelona|Madrid|Lisbon|Naples|Genoa|Seville|Ajaccio/.test(i)
            ? 2
            : /Amsterdam|Copenhagen|Dublin|Oslo|Stockholm|Gdańsk|Brussels|Riga|Hamburg|Bremen|York|Hanover|London|Dresden/.test(
                  i,
                )
              ? 3
              : /Paris|Edinburgh|Bordeaux|Orléans|Lyon|Rouen|Berlin/.test(i)
                ? 0
                : u === 3
                  ? 1
                  : u === 4
                    ? 3
                    : (Math.imul(h, 2654435761) >>> 9) % 7;
}
function stone90(e, h, u, i) {
  const Z = "#251c2d",
    L = u ? "#ffcb58" : "#ffe9aa",
    g = u ? "#726184" : ["#ceb291", "#e9c683", "#e69b61", "#c67550", "#efd397", "#cf6041", "#eee2bc"][h],
    p = u
      ? ["#385583", "#a43d31", "#773d3b", "#326269", "#299198", "#2c4558", "#336355"][h]
      : ["#34547a", "#b74525", "#8a3629", "#21595b", "#1f9994", "#233f54", "#208273"][h],
    s = (M, S, b, a, o) => {
      ((e.fillStyle = M), e.fillRect(S, b, a, o));
    };
  function l(M, S, b = 1.35) {
    const a = new Path2D(S);
    ((e.fillStyle = M), e.fill(a), b && ((e.strokeStyle = Z), (e.lineWidth = b), e.stroke(a)));
  }
  function d(M, S, b, a, o) {
    if ((e.save(), e.translate(M, S), e.scale(b / 10, a / 10), o === 2))
      (l(g, "M-10 0V-7L-7-5L-4-7V-3H-3V-7L0-5L3-7V-3H4V-7L7-5L10-7V0Z"), s(L, -9, -2, 18, 1));
    else {
      const V =
        o === 0
          ? "M-11 0Q-3-5 0-13Q3-5 11 0Z"
          : o === 4
            ? "M-10 0Q-10-6 0-11Q10-6 10 0Z"
            : o === 6
              ? "M-8 0C-14-7-2-7 0-13C2-7 14-7 8 0Z"
              : o === 5
                ? "M-12-3Q-4-2 0-10Q4-2 12-3L9 0H-9Z"
                : o === 3
                  ? "M-10 0L-5-8H4L10 0Z"
                  : "M-10 0L0-11L10 0Z";
      (l(p, V), e.save(), e.clip(new Path2D(V)), s("#12173569", 1, -12, 12, 13));
      for (let m = -8; m < 2; m += 3) s("#ffe89b60", m, -9, 1, 10);
      (i && (e.translate(0, 2), (e.strokeStyle = "#fff3de"), (e.lineWidth = 3), e.stroke(new Path2D(V))),
        e.restore(),
        s(L, -9, -1, 18, 1.25),
        o !== 3 && (s(Z, -1.5, -14, 3, 4), s("#ffc74e", -0.9, -14, 1.8, 2.7)));
    }
    e.restore();
  }
  return { ink: Z, lit: L, tone: g, roof: p, fill: s, shape: l, crown: d };
}
function open102(o, n, t) {
  const e = document.createElement("button");
  ((e.type = "button"),
    (e.className = "visit102"),
    (e.textContent = n.monumentName),
    e.setAttribute("aria-label", "Visit " + n.monumentName + " in " + n.name),
    (e.onclick = t),
    o.append(e));
}
function journey102(o, n, t, e, c) {
  const a = o.filter((i) => i.monumentName).map((i) => i.c),
    r = a.indexOf(n.c);
  r < 0 || ((t.stops102 = !0), e(), c(n.c, [], { route: a, index: r, elapsed: 0, enlarged: !1, atlas: t, paused: !0 }));
}
function dock102(o, n, t) {
  const e = matchMedia("(max-width:599px) and (min-height:510px)"),
    c = o.querySelector("header"),
    a = () => {
      e.matches ? c.append(t) : n.prepend(t);
    };
  (e.addEventListener("change", a),
    o.addEventListener("close", () => e.removeEventListener("change", a), { once: !0 }),
    a());
}
function houses102(e, k, S, g, B, h, M, H, W, d, R, C, T) {
  const b = k.atlasName || k.name || "",
    Z = k.cell;
  let f = [
      "Berlin Potsdam Hanover Dresden Munich Stuttgart Nuremberg Cologne",
      "Brussels Amsterdam Antwerp Gdańsk Riga Aarhus Bremen Hamburg Copenhagen Stockholm Malmö Oslo Stettin",
      "London York Dublin Rouen Rennes Zagreb Bern Innsbruck Edinburgh",
      "Paris Orléans Bordeaux Lyon Dijon Toulouse Grenoble",
      "Venice Florence Milan Genoa Rome Palermo Lisbon Ajaccio Madrid Barcelona Naples Seville Zaragoza Marseille Cagliari Turin",
      "Prague Buda Vienna Kraków Belgrade Cluj Poznań Chambéry",
    ].findIndex((l) => l.split(" ").includes(b)),
    x = 19;
  for (const l of b) x = (Math.imul(x, 31) + l.charCodeAt(0)) >>> 0;
  if (f < 0) {
    const l = style90(k, Z, S.terrain[Z]);
    if (l > 3 || h !== (x & 1)) return arcade95(e, k, S, g, B, h, M, H, W, d, R);
    f = [3, 2, 4, 1][l];
  }
  const A = W || S.fort?.[Z],
    I = d && S.supply[Z],
    t = "#271f32",
    i = M ? "#edf6ff" : "#ffe1a0",
    u = "#ffc964",
    L = "#61352b",
    D = "#351d3670",
    O = ["#35857b", "#27586b", "#475578", "#354469", "#b44828", "#32716c"][f],
    G = x & 1;
  let z = x + h * 38213;
  const m = (l) => ((z = (Math.imul(z, 1664525) + 1013904223) >>> 0), Math.floor((z / 4294967296) * l));
  function a(l, n, o, s, v) {
    ((e.fillStyle = v), e.fillRect(l, n, o, s));
  }
  function y(l, n, ...o) {
    (e.beginPath(), e.moveTo(o[0], o[1]));
    for (let s = 2; s < o.length; s += 2) e.lineTo(o[s], o[s + 1]);
    ((e.strokeStyle = l), (e.lineWidth = n), e.stroke());
  }
  function p(l, n, o = 1.35) {
    let s = new Path2D(n);
    ((e.fillStyle = l), e.fill(s), o && ((e.strokeStyle = t), (e.lineWidth = o), e.stroke(s)));
  }
  function V(l, n, o, s) {
    (e.beginPath(), e.arc(l, n, o, 0, 7), (e.fillStyle = s), e.fill());
  }
  function J(l, n, o) {
    (e.save(),
      e.translate(l, n),
      p(o, "M-13 0 Q-13 -12 0 -20 Q13 -12 13 0Z"),
      p("#161b3569", "M0 -19Q5 -11 4 0H12Q12 -10 0 -19", 0),
      y(i, 1.2, -8, -2, -6, -10, -1, -18),
      a(-3, -24, 6, 6, t),
      a(-2, -23, 2, 4, u),
      y(t, 1.4, 0, -22, 0, -32),
      V(0, -31, 1.8, u),
      a(-14, -1, 28, 3, t),
      a(-14, -1, 28, 1.2, i),
      e.restore());
  }
  function N(l, n, o, s, v) {
    (a(l - o / 2, n, o, s, t),
      v && V(l, n, o / 2, t),
      a(l - o / 2 + 0.8, n + 0.8, o * 0.52, s - 1.6, m(5) && I ? "#ffb440" : "#716478"),
      a(l - o / 2 - 1, n + s, o + 2, 1.15, i));
  }
  (e.save(), e.translate(g, 121), e.scale(h ? 1 : -1, 1), (e.lineJoin = "round"));
  for (let l = 0; l < 11; l++) {
    let n = 40 + l * 13,
      o = -26 - m(27) - (A ? 6 : 0);
    (a(n - 8, o, 18, -o, "#795045"),
      a(n - 7, o, 11, -o, "#bf8961"),
      y(t, 3, n - 8, o, n, o - 8, n + 10, o),
      y(M ? i : "#a4472d", 1.5, n - 8, o, n, o - 8, n + 10, o));
    for (let s = 0; s < 3; s++) a(n + s * 4 - 5, o + 4, 2, 4, t);
  }
  let K = h === G ? 72 + m(26) : 112 + m(18);
  if (h !== G) bank102(e, f, x, h, g, C, b, M, d);
  else {
    (e.save(), e.translate(K, -39 - m(14)));
    const l = A ? -32 : -24;
    (a(-11, l, 22, 54, t),
      a(-10, l + 1, 19, 52, "#e3af71"),
      a(3, l + 1, 6, 52, D),
      a(-9, l, 2, 48, i),
      a(-13, l + 11, 26, 3, t),
      a(-13, l + 11, 26, 1.3, i));
    for (let n of [-6, 0, 6]) N(n, l + 4, 3.8, 6, !0);
    if (f === 0 || f === 5 || (f === 3 && G === h)) J(0, l, f === 3 ? "#63769a" : O);
    else if (f === 2 || (f === 4 && h !== G)) {
      for (let n = -12; n <= 9; n += 7) (a(n, l - 7, 5, 8, t), a(n + 1, l - 6, 3, 7, i));
      (a(-13, l, 26, 2, t),
        a(-13, l + 1, 26, 1, i),
        y(t, 1.6, -3, l, -3, l - 23),
        p("#c23b21", "M-3 " + (l - 23) + "l19 4 -19 4Z", 1));
    } else
      (p(O, "M-14 " + l + "l10 -13 4 -18 4 18 10 13Z"), y(i, 1.4, -12, l, -3, l - 13, 0, l - 28), V(0, l - 31, 2, u));
    (V(0, l + 21, 7, t), V(0, l + 21, 5.7, i), y(t, 1.5, 0, l + 17, 0, l + 21, 3, l + 22), e.restore());
  }
  const F = ["#b95332", "#e6bc87", "#c1754b", "#e6ad66", "#793e34"];
  let E = 39,
    j = 0;
  for (; E < (R ? 162 : 189);) {
    const l = f === 1 ? 18 + m(9) : f === 2 ? 24 + m(8) : 29 + m(14),
      n = E + l / 2;
    E += l - 1;
    const o = 24 + m(13) + (A ? 4 : 0) + (f === 1 ? 7 : 0) + (j % 2) * 5,
      s =
        f === 1
          ? F[(j + x + h) % 5]
          : f === 2
            ? "#edcf98"
            : f === 3
              ? ["#edcf9e", "#e7b586", "#dca378"][m(3)]
              : F[m(4)],
      v = (j + h) % 3 === 1 && f !== 3 ? "#a73621" : O;
    if (
      (e.save(),
      e.translate(n, 0),
      e.scale(l / 30, 1),
      a(-15, -o, 31, o + 2, t),
      a(-14, -o, 28, o, s),
      a(8, -o, 6, o, D),
      a(-14, -o, 1.6, o, i),
      e.save(),
      e.translate(0, -o),
      j === 0 &&
        f !== 4 &&
        h === G &&
        (a(7, -22, 5, 19, t),
        a(8, -21, 2.5, 15, "#bc6545"),
        a(6, -23, 7, 3, t),
        C.push([g + (h ? 1 : -1) * (n + (9 * l) / 30), 98 - o])),
      f === 1)
    ) {
      (j + h) % 2
        ? p(s, "M-15 0V-5H-11V-10H-7V-16H-3V-22H3V-16H7V-10H11V-5H15V0Z")
        : p(s, "M-15 0V-5Q-4 -4 -6 -16L0 -22L6 -16Q4 -4 15 -5V0Z");
      for (let r = 0; r < 3; r++) a(-12 + 4 * r, -5 - 5 * r, 24 - 8 * r, 1.5, i);
      N(0, -12, 4, 7, !1);
    } else if (f === 2 || (f === 5 && j % 2)) {
      p(s, "M-16 1L0 -21L16 1Z");
      for (let r of [-6, 0, 6]) a(r - 1, -18 + Math.abs(r) * 1.35, 2, 19 - Math.abs(r) * 1.35, L);
      (a(-10, -8, 20, 2, L),
        y(t, 4, -17, 1, 0, -22, 17, 1),
        y(M ? i : v, 2, -17, 0, 0, -22, 17, 0),
        N(0, -10, 4, 7, !1));
    } else if (f === 3 || (f === 0 && j % 2)) {
      (p(v, "M-17 1L-11 -16L-7 -19H10L17 1Z"), y(M ? i : "#97a5b6", 1.7, -11, -15, -7, -18, 10, -18));
      for (let r of [-8, 1, 9])
        (e.save(), e.translate(r, 0), p(i, "M-3 0V-7L0 -11L3 -7V0Z", 1), a(-1.7, -7, 3.4, 6, t), e.restore());
    } else {
      p(v, "M-17 1L-10 -10H8L17 1Z");
      for (let r = -13; r < 15; r += 3) y("#ffcb8a90", 1, r, 0, r * 0.65, -9);
      (f === 0 || f === 5) && (p(s, "M-14 0L0 -10L14 0Z"), V(0, -4, 2.5, t), V(0, -4, 1.4, u));
    }
    (a(-16, -1, 32, 3, t), a(-16, -1, 32, 1.3, i), e.restore());
    for (let r = -o + 6; r <= -17; r += 11) {
      a(-14, r + 7, 29, 1.6, f === 2 ? L : D);
      for (let Q of [-9, 0, 9])
        (f === 2 && (a(Q - 4, r - 4, 1.8, 12, L), y(L, 1.4, Q - 4, r + 6, Q + 4, r - 3)),
          N(Q, r, f === 4 ? 5.6 : 4.4, 6, f === 4 || f === 5),
          (f === 3 || f === 0) && a(Q - 3, r + 2, 6, 1, i));
    }
    for (let r of [-9, 0, 9]) N(r, -8, 7, 8, !0);
    if ((j + h) % 2 === 0)
      for (let r = -14; r < 14; r += 4) {
        const Q = (r + 14) % 8 ? i : v;
        (a(r, -14, 4, 4, Q), V(r + 2, -10, 2, Q));
      }
    else {
      a(-13, -16, 26, 2, t);
      for (let r = -11; r < 13; r += 4) (V(r, -17, 2.3, "#334933"), V(r - 1, -18, 1.4, M ? i : "#ff8760"));
    }
    (e.restore(), j++);
  }
  for (let l of [44, 134 + m(19), 163 + m(14)]) {
    let n = 17 + m(19);
    a(l - 1, -n, 3, n, L);
    for (let o = 0; o < 14; o++) {
      let s = m(n - 8),
        v = l + (m(12) - 6) * (f === 4 ? 0.38 : 0.85);
      (V(v, -n + s, 5, t),
        V(v, -n + s, 4.25, "#354237"),
        V(v - 1, -n + s - 2, 3.2, M ? "#e2ebed" : T === 2 ? "#d17427" : "#879348"));
    }
  }
  (a(36, -1, 142, H ? 7 : 4, t), a(36, -2, 142, 2, i));
  for (let l = 38; l < 175; l += 10) (a(l, 0, 9, H ? 5 : 2, "#ad7753"), a(l, 0, 8, 1, "#e8b876"));
  e.restore();
}
function smoke102(e, k, S, g) {
  (k.mill != null && sails102(e, k.mill, S), e.save());
  for (const [B, h] of k)
    for (let M = 0; M < 6; M++) {
      const H = (S * 0.29 + M / 6 + (g % 111) / 111) % 1;
      (e.beginPath(),
        e.ellipse(B + Math.sin(S * 1.3 + M + g) * H * 4 + H * H * 13, h - 30 * H, 1.4 + H * 5, 2 + H * 3, 0, 0, 7),
        (e.fillStyle = "rgba(255,244,213," + 0.59 * (1 - H) + ")"),
        e.fill());
    }
  e.restore();
}
function bank102(e, k, S, g, B, h, M, H, W) {
  const d = "#251e2b",
    R = H ? "#f0f7ff" : "#ffe2a7",
    C = "#7b4225",
    T = "#e6a258",
    b = (t, i, u, L, D) => {
      ((e.fillStyle = D), e.fillRect(t, i, u, L));
    };
  function Z(t, i, u = 1.6) {
    let L = new Path2D(t);
    ((e.fillStyle = i), e.fill(L), (e.lineWidth = u), (e.strokeStyle = d), e.stroke(L));
  }
  function P(t, i, ...u) {
    (e.beginPath(), e.moveTo(u[0], u[1]));
    for (let L = 2; L < u.length; L += 2) e.lineTo(u[L], u[L + 1]);
    ((e.strokeStyle = t), (e.lineWidth = i), e.stroke());
  }
  function f(t, i, u, L) {
    (e.beginPath(), e.arc(t, i, u, 0, 7), (e.fillStyle = L), e.fill());
  }
  const x = /Amsterdam|Brussels|Malmö|Bremen|Riga|Hanover|Berlin/.test(M),
    A =
      !x &&
      /Copenhagen|London|Venice|Gdańsk|Genoa|Stockholm|Oslo|Dublin|Marseille|Bordeaux|Lisbon|Naples|Barcelona/.test(M);
  let I = 90 + ((S >>> 4) % 17);
  if ((e.save(), e.translate(I, 0), x)) {
    (Z("M-21 -28L-10 -75H10L21 -28Z", R),
      Z("M4 -73L10 -74L20 -28H6Z", "#af6744", 0.8),
      Z("M-15 -75Q0 -100 15 -75Z", "#813526"),
      b(-17, -76, 34, 3, d),
      b(-21, -54, 42, 4, d),
      b(-21, -54, 42, 1.5, R));
    for (let t = -20; t <= 20; t += 5) b(t, -60, 1.5, 7, C);
    (b(-21, -61, 42, 2, d), b(-3, -69, 6, 8, d), b(-2, -68, 2, 5, W ? T : "#737792"), (h.mill = B + I * (g ? 1 : -1)));
  } else if (A) {
    Z("M-18 -27L-13 -60L-3 -72L12 -68L17 -28Z", C);
    for (let t = -11; t < 13; t += 4) b(t, -62, 1.3, 30, T);
    (Z("M-19 -62L-1 -81L15 -65L12 -62Z", "#385365"),
      P(d, 6, -11, -67, 31, -92),
      P(T, 2.7, -11, -68, 31, -93),
      P(d, 4, 0, -52, 26, -88),
      P(T, 1.4, 0, -53, 26, -89),
      P(d, 1.7, 28, -90, 28, -69, 22, -65, 34, -65, 28, -69),
      Z("M21 -65H35V-55H21Z", "#dc9443"),
      P(C, 1.5, 21, -65, 35, -55, 35, -65, 21, -55),
      f(28, -91, 3.8, d),
      f(28, -91, 2, R),
      P(d, 1, -1, -80, 28, -93));
  } else if (k === 4 || k === 5) {
    (Z("M-42 -35L-39 -57L-17 -68L19 -68L40 -57V-35Z", "#c96836"),
      b(-39, -57, 78, 22, "#edb96f"),
      b(-40, -58, 80, 2, d));
    for (let t = -34; t <= 35; t += 9) (f(t, -50, 3.5, d), b(t - 3.5, -50, 7, 15, d));
    for (let t of [-29, -17, 23]) {
      let i = -77 + ((S + t) % 16);
      (e.save(),
        e.translate(t, i),
        Z("M0 -7Q11 33 0 40Q-11 33 0 -7Z", "#264437"),
        P("#859348", 2, -1, 2, -3, 24),
        e.restore());
    }
  } else {
    const t = k === 3;
    for (let i = -1; i <= 1; i++) {
      if (
        (e.save(),
        e.translate(i * 24, -(i === 0 ? 67 : 53)),
        Z("M-13 39V0H13V39Z", i ? "#cb8e5e" : R),
        b(5, 0, 8, 35, "#643a38aa"),
        t)
      )
        (Z("M-15 0L0 -30L15 0Z", "#304961"), P(R, 1.5, -12, -2, 0, -28));
      else for (let u = -14; u <= 10; u += 8) (b(u, -6, 6, 8, d), b(u + 1, -5, 4, 6, R));
      b(-14, 0, 28, 2, d);
      for (let u of [-8, -2, 5]) (b(u, 5, 4, 10, d), b(u + 1, 6, 1.5, 6, W ? T : "#6e7383"));
      e.restore();
    }
  }
  e.restore();
}
function sails102(e, k, S) {
  (e.save(), e.translate(k, 47), e.rotate(S * 0.51 + 0.54));
  for (let g = 0; g < 4; g++) {
    (e.rotate(Math.PI / 2),
      (e.strokeStyle = "#291c29"),
      (e.lineWidth = 3),
      e.beginPath(),
      e.moveTo(0, 1),
      e.lineTo(0, -29),
      e.stroke(),
      (e.lineWidth = 1.2),
      (e.fillStyle = "#fff0bd"),
      e.fillRect(0, -28, 6, 19),
      e.strokeRect(0, -28, 6, 19));
    for (let B = -24; B <= -10; B += 4) ((e.fillStyle = "#995d37"), e.fillRect(0, B, 6, 1));
  }
  (e.beginPath(),
    e.arc(0, 0, 3.8, 0, 7),
    (e.fillStyle = "#ed9d42"),
    e.fill(),
    (e.lineWidth = 1.5),
    e.stroke(),
    e.restore());
}
function arcade95(e, R, n, x, v, S, r, u, d, h, a) {
  const s = R.cell,
    y = style90(R, s, n.terrain[s]),
    t = d || !!n.fort?.[s],
    o = h && n.supply[s],
    f = "#2b2030",
    p = "#ffcf72",
    H = r ? "#f6fbff" : "#ffeab7",
    c = "#39243b70",
    j = "#673729",
    Q = ["#405479", "#ac4326", "#c8653d", "#485571", "#298289", "#244556", "#268176"][y],
    W = ["#e7cda2", "#f2d59a", "#f8b975", "#ba6344", "#e4b06e", "#c64d32", "#f6e2b5"][y];
  let I = (v + S * 7481) >>> 0;
  const m = (b) => ((I = (Math.imul(I, 1664525) + 1013904223) >>> 0), Math.floor((b * I) / 4294967296)),
    i = (b, L, M, g, P) => {
      ((e.fillStyle = P), e.fillRect(b, L, M, g));
    };
  function Z(b, L, M = 1.25) {
    let g = new Path2D(b);
    ((e.fillStyle = L), e.fill(g), M && ((e.strokeStyle = f), (e.lineWidth = M), e.stroke(g)));
  }
  function C(b, L, ...M) {
    (e.beginPath(), e.moveTo(M[0], M[1]));
    for (let g = 2; g < M.length; g += 2) e.lineTo(M[g], M[g + 1]);
    ((e.strokeStyle = b), (e.lineWidth = L), e.stroke());
  }
  function k(b, L, M, g) {
    (e.beginPath(), e.arc(b, L, M, 0, Math.PI * 2), (e.fillStyle = g), e.fill());
  }
  if ((e.save(), e.translate(x, 121), e.scale(S ? 1 : -1, 1), (e.lineJoin = "round"), u)) {
    Z("M30 5L33 -9L134 -9L156 -14L169 -8L185 3L182 9L157 10L119 6Z", "#655044");
    for (let b = 0; b < 14; b++) {
      let L = 155 + b * 2.1,
        M = 6 + Math.sin(b * 13 + v) * 4;
      (k(L, M - 6, 5, "#354332"),
        k(L - 1, M - 8, 3.7, r ? "#e1eafa" : "#81833d"),
        C("#e4cf985c", 1, L, 10 + (b % 4), L + 5, 10 + (b % 4)));
    }
  }
  const G = a ? 4 : 5,
    J = S ? 1 + m(2) : m(3),
    T = m(3);
  for (let b = G - 1; b >= 0; b--) {
    const L = b === J,
      M = 28 + m(17) + (t ? 7 : 0) + (L ? 17 : 0),
      g = L ? W : [W, "#dea069", "#d6bc95", "#c98354"][m(4)],
      P = (b + T) % 3 === 0 && y < 4 ? "#87352a" : Q;
    if (
      (e.save(),
      e.translate(52 + b * 24, 0),
      e.scale((23 + m(6)) / 24, 1),
      i(-13, -M, 28, M + 1, f),
      i(-12, -M + 1, 25, M - 1, g),
      i(6, -M + 1, 7, M - 1, c),
      i(-12, -M + 1, 1.7, M - 1, H),
      i(12, -M, 1.4, M, f),
      e.save(),
      e.translate(0, -M),
      y === 0)
    ) {
      (Z("M-15 1L-10 -14L-6 -18H9L15 1Z", P), Z("M-10 -14L-6 -18H9L7 -14Z", "#7990a5", 0));
      for (let l of [-8, 1, 9])
        (e.save(), e.translate(l, 0), Z("M-3 -1V-7L0 -11L3 -7V-1Z", H, 1), i(-1, -7, 2, 5, f), e.restore());
      L &&
        (Z("M-6 -17V-25H6V-17Z", g), Z("M-8 -25Q-3 -30 0 -44Q4 -28 8 -25Z", Q), i(-2, -24, 4, 6, f), k(0, -43, 1.8, p));
    } else if (y === 1) {
      Z("M-13 1L-2 -21L13 1Z", g);
      for (let l of [-7, 0, 7]) i(l, -17 + Math.abs(l) * 1.4, 1.5, 18 - Math.abs(l) * 1.4, j);
      (C(f, 4, -15, 1, -2, -22, 15, 1),
        C(r ? H : P, 2.4, -15, 0, -2, -22, 15, 0),
        i(-8, -8, 17, 2, j),
        L && S && (k(0, -7, 6, f), k(0, -7, 4.8, H), C(f, 1.25, 0, -11, 0, -7, S ? 3 : -3, -6)));
    } else if (y === 2)
      if (L) {
        (Z("M-11 0V-18H11V0Z", W), i(5, -17, 6, 17, c), Z("M-14 -18L0 -30L14 -18Z", P));
        for (let l of [-6, 0, 6]) (i(l - 1.6, -13, 3.2, 10, f), k(l, -13, 1.6, f));
      } else {
        Z("M-15 0L-8 -9H7L16 0Z", P);
        for (let l = -11; l < 12; l += 3) C("#ffcb8080", 1, l, 0, l * 0.63, -8);
      }
    else if (y === 3) {
      Z("M-13 0V-6H-9V-11H-5V-16H-2V-21H3V-16H6V-11H10V-6H13V0Z", g);
      for (let l = 3; l <= 12; l += 3) i(-l - 1, -21 + (l - 3) * 1.7, l * 2 + 2, 1.8, H);
      i(-2, -10, 4, 7, f);
    } else if (y === 5)
      for (let l = 0; l < (L ? 3 : 1); l++)
        (e.save(),
          e.translate(0, -l * 11),
          e.scale(1 - 0.1 * l, 1),
          i(-10, -10, 20, 10, W),
          i(-7, -11, 14, 8, f),
          i(-1, -11, 2, 8, p),
          Z("M-19 -5Q-8 -2 -4 -12H5Q8 -3 19 -5L14 0H-14Z", P),
          C(p, 1.1, -16, -3, 0, -1, 16, -3),
          e.restore());
    else
      (Z(y === 4 ? "M-13 0Q-14 -14 0 -20Q14 -14 13 0Z" : "M-10 0C-23 -12 -3 -13 0 -24C4 -13 23 -12 10 0Z", P),
        Z("M0 -18Q-8 -7 -4 0H-7Q-11 -9 0 -18", "#a9f5cd85", 0),
        i(-0.7, -27, 1.4, 9, f),
        k(0, -26, 1.7, p));
    (y === 1 && !S && L && (Z("M-5 -2L-3 -10H1L4 -2Z", f, 1), i(-2, -7, 2.4, 4, p)),
      i(-14, 0, 29, 3, f),
      i(-14, -1, 29, 1.5, H),
      e.restore());
    for (let l = -M + 5; l <= -19; l += 11) {
      i(-12, l + 8, 25, 1.6, y === 1 ? j : c);
      for (let V of [-8, -1, 7])
        (y === 1 && (i(V - 3.8, l - 3, 1.5, 12, j), C(j, 1, V - 3, l + 6, V + 3, l + 1)),
          i(V - 2, l, 4.5, 7, f),
          i(V - 1.4, l + 0.5, 2.4, 4.8, o && m(4) ? "#ffc660" : "#5d5350"),
          i(V - 2.6, l + 6, 5.4, 1.1, H),
          (y === 2 || y === 0) && i(V - 3, l + 3, 6, 1, f));
    }
    for (let l of [-7, 2, 10])
      (k(l, -9, 3.3, f),
        i(l - 3.3, -9, 6.6, 9, f),
        i(l - 2, -8, 4, 8, o ? "#ffa438" : "#804332"),
        i(l - 4.3, -9, 1.2, 9, H));
    if ((b + T) % 3 === 1)
      for (let l = -M + 12; l < -14; l += 11) {
        i(-11, l, 19, 2, f);
        for (let V = -9; V < 8; V += 4)
          (i(V, l - 3, 3, 2, "#35462e"), k(V, l - 3, 1.35, r ? "#f7ffff" : y === 0 ? "#f08a64" : "#a7aa40"));
      }
    if (!L && b % 2 === S)
      for (let l = -12; l < 12; l += 4)
        (i(l, -15, 4, 5, ((l + 12) / 4) % 2 ? H : Q), k(l + 2, -10, 2, ((l + 12) / 4) % 2 ? H : Q));
    e.restore();
  }
  (i(35, -1, 127, u ? 7 : 4, f), i(35, -2, 127, 2, H));
  for (let b = 39; b < 160; b += 10) (i(b, 0, 9, u ? 5 : 2, "#ad7753"), i(b, 0, 8, 1, "#e8b876"));
  e.restore();
}
function river95(e, R, n, x, v, S, r, u, d) {
  (e.save(), e.translate(R, 122), (e.lineJoin = "round"));
  const h = (t, o, ...f) => {
      (e.beginPath(), e.moveTo(f[0], f[1]));
      for (let p = 2; p < f.length; p += 2) e.lineTo(f[p], f[p + 1]);
      ((e.strokeStyle = t), (e.lineWidth = o), e.stroke());
    },
    a = (t, o, f, p, H) => {
      ((e.fillStyle = H), e.fillRect(t, o, f, p));
    },
    s = "#2a2332",
    y = u ? "#ecf5fb" : "#ffe1a0";
  if (v) {
    (a(-86, -1, 172, 9, s), a(-86, 0, 172, 7, "#906049"), a(-86, -1, 172, 2.4, y));
    for (let t = -80; t < 84; t += 9) (a(t, 2, 8, 1, "#cca47b"), a(t, 3, 1, 3, "#553b34"));
    for (let t = 0; t < 6; t++)
      (a(-15 - t * 1.5, t * 2, 30 + 3 * t, 2.2, s), a(-15 - t * 1.5, t * 2, 30 + 3 * t, 1.1, y));
    for (let t of [-37, 37]) (a(t - 2, -6, 4, 16, s), a(t - 1, -5, 1.5, 14, "#ce8950"), a(t - 3, -6, 6, 2, y));
    if (S) {
      quay95(e, R, d, n, x, u);
      for (let t = 0; t < 3; t++) {
        let o = 76 + 32 * t;
        (a(o, -9, 32, 4, s),
          a(o, -9, 32, 1.6, y),
          e.beginPath(),
          e.arc(o + 16, 12, 15, Math.PI, 2 * Math.PI),
          (e.strokeStyle = s),
          (e.lineWidth = 6),
          e.stroke(),
          (e.strokeStyle = "#dfb277"),
          (e.lineWidth = 3),
          e.stroke(),
          a(o - 3, -6, 6, 20, "#604032"),
          a(o - 2, -5, 2, 16, y));
        for (let f = 0; f < 4; f++) a(o + f * 8, -15, 1.3, 6, s);
        a(o, -15, 32, 1.3, y);
      }
      (a(169, -8, 9, 22, s), a(170, -8, 6, 20, "#bf8861"));
    } else
      (h(s, 5, -91, 0, -91, -46, -53, -23, -91, -20),
        h("#bd824b", 2.5, -91, 0, -91, -46, -53, -23, -91, -20),
        h(s, 1, -54, -24, -54, -9),
        a(-60, -10, 12, 10, s),
        a(-59, -9, 10, 8, "#c88a44"),
        h(y, 1, -58, -8, -50, -2));
  }
  for (let t of [-47, 47]) {
    const o = v ? -1 : 8;
    (a(t - 1, o - 21, 2, 21, s),
      a(t - 2.5, o - 5, 5, 5, s),
      a(t - 4, o - 25, 8, 10, s),
      a(t - 2.5, o - 23, 5, 6, x ? "#fff388" : "#ffca68"),
      h(s, 2, t - 5, o - 25, t, o - 29, t + 5, o - 25),
      a(t - 4, o - 26, 8, 1.2, y));
  }
  e.restore();
}
function mill95(e, R, n, x, v, S, r, u) {
  if ((e.save(), e.translate(R, 122), v && S && (u === 1 || u === 6))) {
    (e.save(), e.translate(-69, -1), e.rotate(r ? n * 0.67 : 0));
    const d = (h, a, s) => {
      (e.beginPath(), e.arc(0, 0, h, 0, Math.PI * 2), (e.strokeStyle = s), (e.lineWidth = a), e.stroke());
    };
    (d(14, 5, "#2d1d25"), d(14, 2.2, "#b87943"));
    for (let h = 0; h < 12; h++)
      (e.rotate(Math.PI / 6),
        (e.fillStyle = "#352235"),
        e.fillRect(-1.6, 0, 3.2, 16),
        (e.fillStyle = "#d79a4b"),
        e.fillRect(-1, 0, 1.3, 15),
        (e.fillStyle = "#412632"),
        e.fillRect(-3.2, 14, 6.4, 4),
        (e.fillStyle = "#fac576"),
        e.fillRect(-3, 15, 6, 1.5));
    (d(3, 4, "#321f27"), d(2, 2, "#fdc66c"), e.restore());
    for (let h = 0; h < 8; h++) {
      let a = (n * 0.95 + h / 8) % 1;
      ((e.fillStyle = "#dffaffb9"), e.fillRect(-88 + 3 * h + 3 * Math.sin(6 * a), 16 + 3 * a, 3 + a * 2, 1.1));
    }
  }
  if (x)
    for (let d of [-47, 47]) {
      let h = v ? -21 : -12,
        a = e.createRadialGradient(d, h, 1, d, h, 13 + Math.sin(n * 4 + d));
      if (
        (a.addColorStop(0, "#fff893"),
        a.addColorStop(0.35, "#ff9b3a77"),
        a.addColorStop(1, "#ff921c00"),
        (e.fillStyle = a),
        e.fillRect(d - 15, h - 15, 30, 30),
        v)
      )
        for (let s = 0; s < 7; s++)
          ((e.fillStyle = "#ffca5b9b"), e.fillRect(d - 5 + Math.sin(n * 2 + s) * 3, 10 + 3 * s, 10 - s, 1.2));
    }
  e.restore();
}
function evening95(e, R) {
  if (!R) return e;
  const n = e.canvas.getContext("2d");
  return {
    canvas: e.canvas,
    paint(x) {
      (e.paint(x), n.save(), n.setTransform(1, 0, 0, 1, 0, 0));
      let v = n.createRadialGradient(180, 150, 30, 180, 150, 221);
      (v.addColorStop(0, "#1d326854"), v.addColorStop(1, "#03133bd6"), (n.fillStyle = v), n.fillRect(0, 0, 360, 360));
      for (let S = 0; S < 15; S++) {
        let r = S * 2.4,
          u = S % 3 === 1 ? 59 : 104,
          d = 180 + u * Math.cos(r),
          h = 188 + 0.77 * u * Math.sin(r),
          a = n.createRadialGradient(d, h, 0, d, h, 12 + Math.sin(x * 2 + S));
        (a.addColorStop(0, "#ffe593"),
          a.addColorStop(0.26, "#f99422ad"),
          a.addColorStop(1, "#f7952200"),
          (n.fillStyle = a),
          n.fillRect(d - 14, h - 14, 28, 28),
          (n.fillStyle = "#fff0b7"),
          n.fillRect(d - 1, h - 2, 2, 4));
      }
      n.restore();
    },
  };
}
function gallery95(e, R) {
  const n = [];
  for (let x = 0; x < e.children.length; x++) {
    let v = e.children[x],
      S = R(x),
      r = document.createElement("canvas");
    (n.push(S),
      S.paint(0),
      (r.width = 160),
      (r.height = 84),
      r.setAttribute("aria-hidden", "true"),
      (r.className = "plate95"));
    let { width: u, height: d } = S.canvas,
      h = Math.min(u, (d * 160) / 84),
      a = Math.min(d, (u * 84) / 160);
    (r.getContext("2d").drawImage(S.canvas, (u - h) / 2, (d - a) * 0.48, h, a, 0, 0, 160, 84),
      v.querySelector(".plate95")?.remove(),
      v.prepend(r));
  }
  return n;
}
function quay95(e, R, n, x, v, S) {
  if (n === 1 || n === 6) return;
  (e.save(), e.translate(-78, -1), (e.lineJoin = "round"));
  const r = (t, o, f, p, H) => {
      ((e.fillStyle = H), e.fillRect(t, o, f, p));
    },
    u = "#352036",
    d = S ? "#f8faff" : "#ffe4aa",
    h = v ? "#ffaf38" : "#fcd67a",
    a = S ? "#aec2c6" : v ? "#375048" : "#49653c";
  function s(t, o) {
    e.beginPath();
    let f = new Path2D(t);
    ((e.strokeStyle = u), (e.lineWidth = 2), e.stroke(f), (e.fillStyle = o), e.fill(f));
  }
  function y(t, o, f, p) {
    (e.beginPath(), e.arc(t, o, f, 0, 6.29), (e.fillStyle = p), e.fill());
  }
  if (n === 3) {
    for (let t = -26; t <= 18; t += 11)
      (r(t, 0, 5, 15, u), r(t + 1, 1, 2, 11, "#a67041"), r(t - 1, 0, 7, 2, d), r(t - 1, 13, 9, 1, "#d0f9fc92"));
    (r(-27, -2, 55, 5, u), r(-27, -2, 55, 2, "#d79856"));
    for (let t = 0; t < 4; t++) {
      let o = -15 + t * 8;
      (r(o, -12, 8, 10, u), r(o + 1, -11, 6, 8, "#bd6a35"), r(o, -9, 8, 1, d), r(o, -5, 8, 1, u));
    }
    (s("M-20 -2V-37H-16L8 -24H-17V-2Z", "#a36b42"), s("M-15 -33L0 -26H-15Z", d), r(5, -24, 1.4, 11, u));
  } else {
    for (let t of [-34, 24])
      if ((r(t - 1, -18, 3, 18, u), n === 2))
        (e.save(),
          e.translate(t, 0),
          s("M-1 -7Q-9 -12 0 -42Q9 -10 -1 -7Z", a),
          r(-2, -25, 1.4, 15, "#95a75b"),
          e.restore());
      else
        for (let o = 0; o < 7; o++) {
          let f = t + Math.sin(o * 5) * 6,
            p = -17 + Math.cos(o * 5) * 6;
          (y(f, p, 5, "#263934"), y(f - 1, p - 2, 4.7, a), y(f - 2, p - 4, 2.5, S ? "white" : "#9ba65a"));
        }
    for (let t = 0; t < 2; t++) {
      (e.save(), e.translate(-16 + 20 * t, 0), r(-9, -18, 18, 18, u), r(-8, -7, 16, 6, "#ad6633"), r(-8, -7, 16, 1, d));
      const o = n === 0 ? ["#2c7668", "#376358"][t] : n === 5 ? "#b02d23" : t ? "#c54828" : "#ab632c";
      s("M-11 -12L-8 -18H8L11 -12Z", o);
      for (let f = 0; f < 5; f++)
        (r(f * 4 - 10, -12, 4, 2, f % 2 ? o : d),
          r(f * 3 - 7, -9, 2, 2, (f + t) % 2 ? h : "#cc4c27"),
          r(f * 3 - 7, -5, 1.4, 4, "#754428"));
      e.restore();
    }
  }
  e.restore();
}
function quarter90(e, h, u, i, Z, L, g, p) {
  const s = h.cell,
    l = style90(h, s, u.terrain[s]),
    { ink: d, lit: M, tone: S, roof: b, fill: a, shape: o, crown: V } = stone90(e, l, !1, g);
  let m = (Z + L * 9631) >>> 0;
  function f(r) {
    return ((m = (Math.imul(m, 1664525) + 1013904223) >>> 0), Math.floor((m / 4294967296) * r));
  }
  if (
    (e.save(),
    e.translate(i + (L ? 152 : -154), 122),
    (e.lineJoin = "round"),
    o("#74503a", "M-39-4H40L33 1H-33Z"),
    a("#e0ad65", -34, -3, 68, 2),
    p)
  )
    for (let r = -32; r <= 32; r += 8) (a("#4d362e", r, -5, 3, 9), a("#e9c084", r, -5, 1, 7));
  for (let r = 0; r < 4; r++) {
    let D = -26 + r * 17 + f(4),
      t = 17 + f(17) + (r === 1 ? 8 : 0),
      C = r === 1 && L === Z % 2;
    (e.save(), e.translate(D, -3), C && (t += 10));
    const P = l === 1 || l === 3,
      H = r % 2 ? S : ["#edc783", "#dbb896", "#f2d9a1"][f(3)],
      v = e.createLinearGradient(-9, 0, 9, 0);
    (v.addColorStop(0, "#ede4b6"),
      v.addColorStop(0.15, H),
      v.addColorStop(0.64, H),
      v.addColorStop(0.69, "#996448"),
      v.addColorStop(1, "#60383a"),
      a("#4c302a", -9, -t, 19, t),
      a(v, -8.5, -t + 1, 18, t - 1));
    for (let n = 0; n < 32; n++) a(n % 2 ? "#fff5b04b" : "#782e2647", -8 + f(16), -t + f(t), 1 + f(3), 0.7);
    for (let n = 9; n < t - 3; n += 8) {
      (a("#683d31", -8, -n, 17, 1.25), a("#ffe9a467", -8, -n - 1, 13, 0.7));
      for (let k = -6; k < 6; k += 5)
        (e.save(),
          e.translate(k, -n + 2),
          o("#4a2d25", "M0 4V1Q1-1 2 1V4Z", 0.65),
          a(f(3) ? "#84a098" : "#ffda76", 0.3, 0.75, 0.95, 2.4),
          a("#ebbe76", -1, 4, 4, 0.7),
          a("#50322e", -1, 4.7, 4, 0.65),
          e.restore());
    }
    if (P) for (let n = -8; n <= 7; n += 5) a("#563027", n, -t, 1, t);
    if (
      (o("#673821", "M-6 0V-5Q-3-10 0-5V0Z", 0.9),
      a("#986038", -5, -4, 1, 4),
      a("#44262a", -3, -5, 0.7, 5),
      a("#3d2834a1", -8.5, -t, 18, 2.6),
      C || l === 6 || l === 4 || l === 5 || l === 2)
    )
      (V(0, -t, 11, C ? 15 : 7 + f(4), l), C && l === 5 && V(0, -t - 9, 8, 10, 5));
    else {
      (e.save(), e.translate(0, -t), a(d, 4, -14, 3.5, 10), a("#c69266", 4, -13, 1.5, 8), a(d, 3, -14, 5, 1.7));
      const n = "M-11 0L-4 -12L7 -13L12 -2L3 0Z",
        k = e.createLinearGradient(0, -12, 1, 0);
      (k.addColorStop(0, g ? "#fff3d6" : "#d58951"),
        k.addColorStop(0.42, g ? "#c9d6db" : b),
        k.addColorStop(1, "#492637"),
        o(k, n, 0.85),
        e.save(),
        e.clip(new Path2D(n)));
      for (let B = 0; B < 28; B++) a(B % 2 ? "#301a3255" : "#fff89557", -6 + f(18), -f(12), 2.5, 0.65);
      (e.restore(),
        o(H, "M-10 0L-4-12L3 0Z", 0.85),
        a("#572f27", -4.5, -10, 1, 10),
        a("#5b2f2a", -7, -5, 6, 1),
        a("#422734", -6, -4, 4, 4),
        a(M, -5, -3, 1, 2),
        o("#e9c289", "M2-4V-8L4-10L6-8V-4Z", 0.8),
        a(d, 3, -8, 1.8, 4),
        e.restore());
    }
    (C &&
      l < 4 &&
      ((e.fillStyle = d),
      e.beginPath(),
      e.arc(0, 6 - t, 5, 0, 7),
      e.fill(),
      (e.fillStyle = M),
      e.beginPath(),
      e.arc(0, 6 - t, 4, 0, 7),
      e.fill(),
      a(d, -0.5, 3 - t, 1, 4),
      a(d, 0, 6 - t, 3, 1)),
      e.restore());
  }
  if (L === 1 && u.supply[s]) {
    o(d, "M-26-16H5L12-8H-32Z");
    for (let r = 0; r < 6; r++)
      (e.save(),
        e.translate(-25 + 5 * r, -15),
        e.transform(1, 0, (r - 2.5) * 0.32, 1, 0, 0),
        a(r % 2 ? "#f4e2b1" : b, 0, 0, 5, 8),
        e.restore());
    (a(d, -30, -7, 2, 7), a(d, 8, -7, 2, 7));
    for (let r = 0; r < 14; r++) a(["#ffa038", "#8aa543", "#d54b2d"][f(3)], -27 + f(33), -3 - f(3), 3, 2);
  }
  e.restore();
}
function yn(e, t = !1, a = !1, n = r.tick, l = !1, o = !1) {
  let d = !1;
  const y = r,
    k = e.cell,
    u = pt(y, e),
    g = v("canvas", void 0, "town-picture"),
    f = Math.imul(2654435761, k + 1) >>> 0,
    i = k % y.w,
    b = Math.floor(k / y.w);
  const vents102 = [],
    streetStyle95 = style90(e, k, y.terrain[k]);
  let A = f;
  const M = () => (A = (Math.imul(A, 1664525) + 1013904223) >>> 0) / 4294967296,
    { coast: P, river: s, wet: E, dry: T, high: L, woods: p } = ja(y, k),
    q = n % 4,
    S =
      !T &&
      q === 3 &&
      !["dunes", "jungle"].includes($n(u.index)) &&
      ![111, 127, 134, 143, 144, 157, 161, 162, 165, 132, 166, 130, 131].includes(u.index),
    B = q === 2,
    ae = u.n?.capital === e.id,
    R = P ? "Coast" : s ? "River" : T ? "Desert" : L ? "Highlands" : p ? "Woodland" : "Lowlands";
  (g.setAttribute("role", "img"), g.setAttribute("aria-label", u.name + " · " + R + " · " + jn[q]));
  const H = t ? 332 : 480,
    G = 160,
    X = o ? 3 : t && !l ? 1 : 2,
    Y = h("showArmies").checked && !!u.n && y.wars.some((C) => C.a === u.n.id || C.b === u.n.id),
    x = P ? "port" : s ? "river" : L ? "alpine" : "gate",
    w = v("canvas"),
    c = w.getContext("2d");
  w.width = g.width = H * X;
  const m = o ? 55 : 0;
  w.height = g.height = (G + (o ? 100 : 0)) * X;
  const I = g.getContext("2d"),
    W = t ? 166 : 236 + (f % 29) - 14,
    $ = ["#42383a", "#344250", "#303d48", "#4b3c38"],
    F = $[q],
    ue = ["#69aec5", "#3789b6", "#736689", "#506987"][q],
    fe = ["#fff1c0", "#ffe2a5", "#ffac61", "#f6e3d4"][q],
    ie = T ? "#d9a660" : ["#9aba57", "#b19d48", "#c78a38", "#dee9ee"][q],
    O = (C, V, U, ...j) => {
      ((C.strokeStyle = V), (C.lineWidth = U), C.beginPath(), C.moveTo(j[0], j[1]));
      for (let Q = 2; Q < j.length; Q += 2) C.lineTo(j[Q], j[Q + 1]);
      C.stroke();
    },
    N = (C, V, ...U) => {
      (C.beginPath(), C.moveTo(U[0], U[1]));
      for (let j = 2; j < U.length; j += 2) C.lineTo(U[j], U[j + 1]);
      (C.closePath(), (C.fillStyle = V), C.fill());
    },
    D = (C, V, U, j, Q, Z = Q) => {
      ((C.fillStyle = V), C.beginPath(), C.ellipse(U, j, Q, Z, 0, 0, 6.29), C.fill());
    };
  function K(C, V, U, j) {
    const Q = c.createLinearGradient(0, C, 0, C + V);
    (Q.addColorStop(0, U), Q.addColorStop(1, j), (c.fillStyle = Q), c.fillRect(0, C, H, V));
  }
  const pe = ht(u.index, !0),
    we =
      {
        "Edo Castle": [30, 7],
        "Kōfuku-ji pagoda": [7, 30],
        "Gwanghwamun Gate": [7, 7],
        Nyatapola: [44, 7],
        "Red Fort": [31, 6],
        Registan: [6, 31],
        "Shah Mosque": [31, 6],
        "Bab Bou Jeloud": [25, 43],
        "Djinguereber Mosque": [34, 25],
        "Saint Basil’s Cathedral": [42, 4],
        "Söyembikä Tower": [42, 31],
        Parthenon: [24, 5],
        "Opera House": [1, 22],
        "Temple of the Great Jaguar": [35, 35],
        "Gateway of the Sun": [44, 25],
        Sacsayhuamán: [44, 28],
        "Château Frontenac": [36, 40],
        "Porcelain Tower": [7, 7],
        "Saint-Sernin": [37, 5],
        "St Michael’s Church": [28, 41],
        "Ducal Palace": [26, 37],
        "Pomeranian Dukes’ Castle": [40, 22],
        "New Town Hall": [27, 26],
        "Sainte-Croix Cathedral": [26, 37],
      }[u.monumentName] || { 94: [25, 34], 95: [7, 30], 96: [6, 24], 97: [35, 35], 98: [35, 25] }[u.index],
    Pe = (we || [T ? 25 : P ? 1 : s ? 33 : L ? 8 : p ? 23 : 21, T ? 34 : P ? 38 : s ? 1 : L ? 23 : ae ? 26 : 0]).map(
      (C) => ht(C, !0),
    );
  function Re(C, V, U, j) {
    let Q = (f ^ Math.floor(C * 415 + V * 131 + U * 7)) >>> 0;
    const Z = () => (Q = (Math.imul(Q, 1664525) + 1013904223) >>> 0) / 4294967296,
      te = S
        ? ["#234653", "#53707a", "#a6c4bd", "#fcffe6"]
        : j
          ? ["#132e30", "#23483c", "#38725a", "#8fae6c"]
          : B
            ? ["#4b2d2a", "#903421", "#d66422", "#ffbf4c"]
            : T
              ? ["#42382a", "#756132", "#ae9541", "#ebc658"]
              : ["#1d3426", "#46562e", "#7b8d37", "#c4ce58"];
    if (
      (c.save(),
      c.translate(C, V),
      c.scale(U / 60, U / 60),
      D(c, "#24243962", 6, 0, 18, 2.5),
      N(c, "#3c2925", -4, 0, -1, -11, -3, -44, 2, -37, 2, -9, 5, 0),
      O(c, "#b7844e", 1.2, -2, -1, 0, -11, -1, -25),
      j)
    )
      for (let ce = 0; ce < 6; ce++) {
        const he = 17 - ce * 2,
          Ce = -8 - ce * 7.2;
        for (const st of [-1, 1]) {
          const Ct = he * (0.86 + Z() * 0.22);
          N(c, te[0], 0, Ce - 18, st * Ct, Ce - 2, st * (Ct - 3), Ce - 3, st * (Ct - 2), Ce + 2, 0, Ce - 4);
          for (let vt = 0; vt < 11; vt++) {
            const ee = Ct * Z(),
              ye = Ce - 15 + (ee / Ct) * 12 - Z() * 4;
            O(c, te[1 + (vt % 2) + (st < 0 && vt % 3 === 0 ? 1 : 0)], 2.3, st * (ee - 3), ye - 2, st * ee, ye);
          }
        }
      }
    else {
      for (const ce of [-1, 1]) O(c, "#432d24", 2.4, 0, -12, 8 * ce, -20, 14 * ce, -35);
      for (let ce = 0; ce < 9; ce++) {
        const he = Math.sin(ce * 2.42) * (19 - ce * 1.9),
          Ce = -25 - ce * 3.5 + 4 * Z(),
          st = 8 + Z() * 5;
        for (let Ct = 0; Ct < 16; Ct++) {
          const vt = Ct * 2.4,
            ee = Math.sqrt(Z()) * st,
            ye = Math.cos(vt) * ee,
            Le = Math.sin(vt) * ee * 0.8,
            me = he + ye,
            Ee = Ce + Le,
            Ne = 3 + Z() * 3.7;
          (D(c, te[0], me, Ee, Ne, Ne * 0.88),
            D(c, te[Le > 2 ? 1 : 2], me - 0.6, Ee - 0.9, Ne * 0.84, Ne * 0.69),
            (ye + Le < 1 || S) && D(c, te[3], me - 1, Ee - 2, Ne * 0.63, Ne * 0.36),
            Ct % 2 && O(c, te[0], 0.7, me + 1, Ee + 1, me + 3, Ee - 0.7));
        }
      }
    }
    c.restore();
  }
  function We(C, V, U) {
    ((c.fillStyle = "#493a32"), c.fillRect(C - 1, V - U * 0.6, 2, U * 0.6));
    for (let j = 0; j < 3; j++) {
      const Q = V - U * (1 - j * 0.23),
        Z = U * (0.13 + j * 0.04),
        te = Q + U * 0.43;
      (N(c, "#223e3d", C, Q, C + Z, te, C, te - 2, C - Z, te),
        N(c, S ? "#e1eef0" : "#628354", C, Q, C - Z * 0.94, te - 1, C - Z * 0.25, te - 4, C, te - 2),
        S && O(c, "#abc5d0", 1, C, Q, C + Z * 0.78, te - 3));
    }
  }
  function qe(C, V, U) {
    O(c, "#513720", 2, C, V, C + 1, V - U * 0.7);
    for (let j = 0; j < 6; j++) {
      const Q = C + Math.cos(j * 2.4) * U * 0.23,
        Z = V - U * (0.56 + j * 0.062),
        te = U * (0.16 + M() * 0.09);
      (D(c, B ? "#963f28" : "#364b32", Q, Z, te),
        D(c, S ? "#a8c6cb" : B ? (j % 2 ? "#ed9031" : "#c35027") : T ? "#89904e" : "#729041", Q - 1, Z - 1, te * 0.91),
        D(c, S ? "#fff3df" : B ? "#ffce55" : "#c5cb67", Q - te * 0.4, Z - te * 0.57, te * 0.47, te * 0.32));
    }
  }
  const Ie = !!(f & 128),
    Ue = o ? W + (Ie ? -39 : 39) : l ? W + (Ie ? -34 : 34) : (Ie ? 0.22 : 0.78) * H + (f % 23) - 11,
    J = o ? -19 : l ? 32 : 22 + ((f >>> 10) % 27);
  function oe() {
    if ((c.save(), Ie || (c.translate(H, 0), c.scale(-1, 1)), s)) {
      const C = S ? "#c2cbd0" : "#d4ad80",
        V = "#665448";
      for (let U = 0; U < (l ? 2 : t ? 3 : 4); U++) {
        const j = l ? W + 91 - U * 34 : H - U * 34 - 4;
        (D(c, "#18373599", j, 137, 14, 2.4),
          N(c, V, j - 6, 135, j - 5, 112, j + 4, 112, j + 7, 135),
          N(c, C, j - 4, 132, j - 4, 113, j + 1, 113, j + 2, 132),
          c.beginPath(),
          c.moveTo(j, 111),
          c.lineTo(j - 34, 111),
          c.lineTo(j - 34, 132),
          c.bezierCurveTo(j - 29, 111, j - 5, 111, j, 132),
          c.closePath(),
          (c.fillStyle = V),
          c.fill(),
          c.beginPath(),
          c.arc(j - 17, 131, 16, Math.PI, Math.PI * 2),
          (c.lineWidth = 3),
          (c.strokeStyle = C),
          c.stroke(),
          O(c, F, 4, j + 1, 111, j - 34, 111),
          O(c, "#ffe4a9", 2, j + 1, 110, j - 34, 110));
        for (let Q = 0; Q < 4; Q++) O(c, V, 2, j - Q * 8.5, 110, j - Q * 8.5, 105);
        (O(c, C, 1.8, j, 105, j - 34, 105), O(c, "#ffdf9d9a", 1.4, j - 7, 137, j + 4, 137));
      }
    } else if (P) {
      const C = l ? W + 54 : H - (t ? 27 : 44),
        V = 128,
        U = 46 + ((f >>> 5) % 22);
      c.translate(C, V);
      for (let Q = 0; Q < 9; Q++)
        D(c, Q % 2 ? "#52483f" : "#786657", Q * 6 - 22, 1 - (Math.abs(Q - 3) % 3), 8, 4 + (Q % 6));
      (N(c, F, -13, 0, -7, -U, 7, -U, 13, 0), N(c, "#f4dbac", -11, -2, -6, -U, 5, -U, 10, -2));
      for (let Q = 1; Q < 4; Q += 2) {
        const Z = (-Q * U) / 5,
          te = 11 - Q;
        N(c, f & 64 ? "#ab4929" : "#465c6d", -te, Z, te, Z, te - 1, Z - U / 5, -te + 1, Z - U / 5);
      }
      N(c, "#53312770", 2, -U, 6, -U, 11, -1, 4, -2);
      for (let Q = 1; Q < 4; Q++) O(c, F, 2, -2, (-Q * U) / 4, -2, 4 - (Q * U) / 4);
      (c.translate(0, -U),
        O(c, F, 5, -10, 1, 10, 1),
        O(c, "#dbab63", 2, -10, -1, 10, -1),
        N(c, F, -7, -2, -7, -13, 7, -13, 7, -2),
        N(c, "#ffcb61", -5, -3, -5, -12, 5, -12, 5, -3));
      for (const Q of [-3, 3]) O(c, F, 1, Q, -3, Q, -12);
      (N(c, F, -10, -12, 0, -23, 10, -12),
        N(c, "#b34828", -7, -13, 0, -21, 3, -13),
        O(c, F, 1, 0, -21, 0, -28),
        D(c, "#ffd36c", 0, -28, 1.7));
      const j = c.createRadialGradient(0, -7, 1, 0, -7, 16);
      (j.addColorStop(0, "#fffedf"), j.addColorStop(1, "#ffb54000"), D(c, j, 0, -7, 16));
    } else
      !L &&
        !T &&
        !p &&
        (c.translate(l ? W + 54 : H - (t ? 28 : 46), 133),
        N(c, F, -15, 0, -10, -45, 8, -45, 15, 0),
        N(c, "#ffe1a1", -13, -2, -9, -44, 8, -44, 13, -2),
        N(c, "#9d6747", 2, -44, 8, -44, 13, -2, 7, -2),
        N(c, F, -14, -43, 0, -60, 13, -43),
        N(c, "#a94e38", -10, -45, 0, -56, 3, -45),
        O(c, F, 6, -2, -2, -2, -13),
        O(c, F, 3, 1, -20, 1, -25));
    c.restore();
  }
  function ne(C, V) {
    (C.save(),
      C.translate(l ? W + (Ie ? 54 : -54) : Ie ? H - (t ? 28 : 46) : t ? 28 : 46, 94),
      C.rotate((f % 7) + V * 0.64));
    for (let U = 0; U < 4; U++) {
      (C.rotate(Math.PI / 2),
        O(C, F, 2.8, 0, 0, 0, -32),
        N(C, "#653827", 0, -32, 8, -32, 5, -7, 0, -8),
        N(C, "#ffedbe", 1, -31, 7, -31, 4, -9, 1, -9));
      for (let j = 0; j < 4; j++) O(C, "#9c6737", 0.85, 0, -29 + 5 * j, 7 - j, -29 + 5 * j);
    }
    (D(C, F, 0, 0, 4), D(C, "#f0aa5c", 0, 0, 2), C.restore());
  }
  function z() {
    let C = f;
    const V = () => (C = (Math.imul(C, 1664525) + 1013904223) >>> 0) / 4294967296;
    if (!E) {
      (N(c, "#8c563f", W - 123, 160, W + 52, 160, W + 94, 205, W - 209, 205),
        N(c, S ? "#b6c5c4" : "#e4bc75", W - 99, 160, W + 41, 160, W + 85, 205, W - 187, 205));
      for (let U = 0; U < 230; U++) {
        const j = W - 153 + V() * 214,
          Q = 160 + 45 * V();
        D(c, U % 4 ? "#38231632" : "#ffffc745", j, Q, V() * 4 + 0.3, V() * 1.4);
      }
    }
    if (E)
      for (let U = 0; U < 295; U++) {
        const j = V() * H,
          Q = 156 + V() * 49;
        O(c, U % 3 ? "#d1ffef42" : "#151c3854", 0.3 + V(), j, Q, j + V() * 23, Q);
      }
    for (let U of [-1, 1]) {
      for (let j = 0; j < 15; j++) {
        const Q = W + U * (94 + V() * 150),
          Z = 182 + V() * 25;
        if (!E) {
          Re(Q, Z, 26 + V() * 49, L || p);
          continue;
        }
        if ((D(c, "#0e282ad1", Q, Z, 10, 2.8), D(c, "#568159", Q, Z - 1, 9, 2), j % 3 === 0)) {
          for (let te = -2; te <= 2; te++)
            N(c, S ? "#dcf3fa" : "#ffc2a0", Q, Z, Q + 3 * te, Z - 6 + Math.abs(te), Q + 2 * te, Z);
          D(c, "#ffdc63", Q, Z, 2, 1);
        }
      }
      for (let j = 0; j < 55; j++) {
        const Q = W + U * (35 + V() * 210),
          Z = 205,
          te = V() * 25 + 4,
          ce = Q + V() * 19 - 10;
        (N(c, j % 3 ? "#173034" : "#366456", Q - 3, Z, ce, Z - te, Q + 1, Z),
          O(c, "#abb260", 0.7, Q - 2, Z, ce, Z - te),
          j % 4 === 0 &&
            (O(c, "#3e2722", 2.4, ce, Z - te, ce + 1, Z - te - 6),
            O(c, "#db9e4a", 1, ce - 0.6, Z - te - 1, ce + 0.4, Z - te - 6)));
      }
    }
    if (E)
      for (const U of [-1, 1])
        for (let j = 0; j < 4; j++) {
          const Q = W + U * (58 + 55 * j),
            Z = 185 + (j % 2) * 9;
          ((c.fillStyle = "#302128"),
            c.fillRect(Q - 5, Z - 13, 10, 28),
            (c.fillStyle = "#a36a41"),
            c.fillRect(Q - 4, Z - 12, 5, 25),
            D(c, F, Q, Z - 13, 5.5, 2.4),
            D(c, "#f6c674", Q, Z - 13, 4, 1.5));
          for (let te = 0; te < 3; te++) O(c, "#d7a963", 1.3, Q - 5, Z - 10 + te * 1.7, Q + 5, Z - 10 + te * 1.7);
          if (j !== 3)
            for (let te = 0; te < 12; te++) {
              const ce = (Ce) => Z - 9 + ((j % 2 ? -9 : 9) * Ce) / 12 + Math.sin((Ce * Math.PI) / 12) * 9,
                he = Q + (U * te * 55) / 12;
              (O(c, F, 2.7, he, ce(te), he + (U * 55) / 12, ce(te + 1)),
                O(c, "#e5b371", 0.9, he, ce(te) - 0.6, he + (U * 55) / 12, ce(te + 1) - 0.6));
            }
        }
  }
  function le(C, V) {
    const U = "#192332",
      j = "#904328",
      Q = "#eeb854",
      Z = "#ffeac1";
    (D(C, "#1921347a", -1, 4, 29, 3),
      N(C, U, -29, -6, 29, -6, 22, 3, 16, 6, -17, 6, -24, 2),
      N(C, j, -26, -4, 25, -4, 17, 4, -17, 4),
      O(C, Q, 1.4, -26, -3, -17, -1, 15, -1, 26, -4),
      O(C, "#602920", 1, -19, 1, 19, 1));
    for (let he = -4; he <= 4; he++) D(C, Q, he * 4.25, 1.8, 0.65);
    for (let he = 0; he < se; he++) {
      let Ce = -7 + 7 * he;
      ((C.fillStyle = "#633020"),
        C.fillRect(Ce, -12, 7, 6),
        (C.fillStyle = "#d08944"),
        C.fillRect(Ce + 0.6, -11.5, 5.6, 5.2),
        O(C, Q, 1, Ce + 1, -11, Ce + 6, -7),
        O(C, "#894323", 1, Ce + 1, -7, Ce + 6, -11));
    }
    for (let he of [-10, 15]) O(C, U, 1.6, he, -6, he, -17);
    N(C, U, -14, -14, -10, -22, 15, -22, 19, -14);
    for (let he = 0; he < 6; he++) {
      const Ce = -13 + he * 5,
        st = -9 + he * 4;
      (N(C, he % 2 ? Z : "#b9332b", Ce, -15, st, -21, st + 4, -21, Ce + 5, -15),
        D(C, he % 2 ? "#e1b276" : "#842525", Ce + 2.5, -15, 2.6, 1.5));
    }
    (C.save(),
      C.translate(-19, -6),
      C.rotate(0.14 * Math.sin(V * 2.6)),
      N(C, U, -4, 0, -3, -8, 2, -9, 5, 0),
      O(C, "#468686", 3, -2, -6, -1, -1),
      D(C, U, 0, -10, 3),
      D(C, "#ecb577", 1, -10, 2),
      N(C, "#bc4a2c", -4, -11, -2, -15, 2, -14, 4, -11),
      O(C, Q, 0.9, -3, -11, 3, -11));
    const te = -6 + 6 * Math.sin(V * 2.6),
      ce = 11 + 3 * Math.cos(V * 2.6);
    if (
      (O(C, U, 2.2, 6, -9, te, ce),
      O(C, Q, 1, 6, -9, te, ce),
      O(C, U, 3, 0, -6, 4, -4, 3, -2),
      O(C, Z, 1.3, 0, -6, 4, -4, 3, -2),
      D(C, "#ffffd9af", te, ce, 4, 1),
      C.restore(),
      d)
    ) {
      const he = C.createRadialGradient(14, -10, 0, 14, -10, 11);
      (he.addColorStop(0, "#fffdb6"),
        he.addColorStop(0.32, "#ffa821ba"),
        he.addColorStop(1, "#ff7b1700"),
        D(C, he, 14, -10, 11));
    }
  }
  function ke(C, V, U, j) {
    (C.save(), C.translate(V, U), C.rotate(0.038 * Math.sin(1.5 * j)));
    const Q = "#251e27",
      Z = "#a44729",
      te = "#f7b755";
    (D(C, "#1026348a", 0, 4, 25, 2.6),
      O(C, Q, 1, -20, -4, 0, -33, 19, -2, 26, -9),
      O(C, Q, 2, 0, -33, 0, 0),
      O(C, te, 0.7, 0.3, -33, 0.3, -2),
      N(C, "#ad3425", 0, -33, -8, -34 + Math.sin(4 * j), -14, -30, -4, -29, 0, -30));
    for (let ce = 0; ce < 2; ce++) {
      (C.save(), C.scale(ce ? -1 : 1, 1));
      const he = ce ? 23 : 29,
        Ce = 17 + (ce ? -2 : 1);
      (C.beginPath(),
        C.moveTo(1, -he),
        C.quadraticCurveTo(Ce - 1, -17, Ce, -6),
        C.lineTo(1, -4),
        C.quadraticCurveTo(6, -16, 1, -he),
        (C.fillStyle = ce ? "#edac54" : "#fff1c5"),
        C.fill(),
        (C.strokeStyle = Q),
        (C.lineWidth = 1),
        C.stroke(),
        O(C, ce ? "#a95627" : "#c5a569", 0.6, 3, -he + 5, 8, -14, 9, -6),
        ce || (O(C, "#b8392a", 1.7, 7, -17, 8, -10), O(C, "#b8392a", 1.6, 5, -14, 10, -14)),
        C.restore());
    }
    (N(C, Q, -24, -9, -15, -8, -12, -4, 14, -4, 24, -8, 17, 3, 10, 6, -15, 6, -21, 0),
      N(C, Z, -21, -5, -7, -2, 20, -4, 12, 4, -14, 4),
      O(C, te, 1.2, -21, -5, -13, -2, 9, -2, 21, -5));
    for (let ce = -3; ce <= 3; ce++) D(C, Q, 4 * ce, 1.2, 1.17);
    (O(C, Q, 1.3, -20, -5, -20, -13),
      D(C, d ? "#fff8a5" : "#ffcc5f", -20, -12, 1.6),
      d && D(C, "#ffad305e", -20, -12, 5),
      C.restore());
  }
  function Se() {
    K(-m, 101 + m, "#091638", "#ba7471");
    let C = f;
    const V = () => (C = (Math.imul(C, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (let Q = 0; Q < 188; Q++) {
      const Z = V() * H,
        te = V() * 103 - 54,
        ce = Q % 19 ? 0.25 + V() * 0.38 : 0.91;
      (D(c, Q % 3 ? "#fff2c4bc" : "#c8efff", Z, te, ce),
        ce === 1 && (O(c, "#e4f8ff99", 0.45, Z - 2.5, te, Z + 2.5, te), O(c, "#fff2eabb", 0.45, Z, te - 3, Z, te + 3)));
    }
    const U = Ue,
      j = -19;
    for (let Q = 8; Q; Q--) D(c, "#cbeaff12", U, j, 12 + Q * 4);
    D(c, "#fff6d8", U, j, 12);
    for (let Q = 0; Q < 12; Q++) D(c, "#e9cf995e", U + 7 * Math.cos(Q * 9), j + 9 * Math.sin(Q * 7), (Q % 3) + 0.7);
    for (let Q = 0; Q < 8; Q++) D(c, "#dacedd2e", ((f % H) + 59 * Q) % H, 34 + Q * 4, 25 + Q * 2, 0.84);
  }
  function Fe() {
    const C = c.createLinearGradient(0, 0, 0, G);
    (C.addColorStop(0, "#16357810"),
      C.addColorStop(0.36, "#091e526e"),
      C.addColorStop(0.69, "#141738a6"),
      C.addColorStop(1, "#091632a8"),
      (c.fillStyle = C),
      c.fillRect(0, 0, H, G + 45),
      c.save(),
      (c.globalCompositeOperation = "lighter"));
    for (let V = 0; V < 64; V++) {
      const U = W + ((V * 173 + (f % 305)) % 309) - 154,
        j = 115 - ((V * 7) % 19) - (Math.abs(U - W) < 40 ? 8 : 0);
      if (Math.abs(U - W) < 14 && E) continue;
      const Q = U % 2 ? "#ffb236" : "#ffd787",
        Z = 2 + (V % 4),
        te = c.createRadialGradient(U, j, 0, U, j, Z);
      if (
        (te.addColorStop(0, "#ff9b2178"),
        te.addColorStop(1, "#f2601200"),
        D(c, te, U, j, Z),
        (c.fillStyle = Q),
        c.fillRect(U - 0.55, j - 0.7, 1.1, 1.8),
        E)
      )
        for (let ce = 0; ce < 6; ce++) O(c, "#fca7254d", 0.68, U - 1 + Math.sin(ce), 127 + ce * 3, U + 2, 127 + ce * 3);
    }
    c.restore();
  }
  function xe(C) {
    (I.save(), (I.globalCompositeOperation = "lighter"));
    for (let V = 0; V < 32; V++) {
      const U = ((f % H) + V * 73 + Math.sin(C * 0.9 + V) * 6) % H,
        j = 185 - ((V * 11) % 54) + 4 * Math.cos(C * 1.3 + V);
      ((I.globalAlpha = 0.38 + 0.37 * Math.sin(2 * C + V)), D(I, "#ffc02b55", U, j, 2.2), D(I, "#ffe17a", U, j, 0.82));
    }
    if (E)
      for (let V = 0; V < 65; V++) {
        const U = Ue + Math.sin(V * 7 + C * 0.7) * (6 + V * 0.34),
          j = 126 + V;
        O(I, "#ffd59187", 0.86, U - 4, j, U + 4 + Math.cos(V + C) * 3, j);
      }
    I.restore();
  }
  function He() {
    ((A = f), (vents102.length = 0), (vents102.mill = null), c.setTransform(X, 0, 0, X, 0, m * X));
    const C = $n(u.index),
      V = (f >>> 11) % 5;
    K(
      -m,
      100 + m,
      V === 1 ? "#625783" : V === 2 ? "#387678" : V === 3 ? "#657591" : ue,
      V === 1 ? "#ffa16c" : V === 2 ? "#ffedb1" : fe,
    );
    const U = {
      dunes: ["#84435e", "#ffc154"],
      east: ["#714476", "#ffbd91"],
      bay: ["#185493", "#8ee2da"],
      peaks: ["#275683", "#d9ebf3"],
      jungle: ["#16675e", "#ffdf97"],
      pine: ["#18445b", "#d2dbbf"],
    }[C];
    U && K(-m, 100 + m, ...U);
    for (let Z = 6; Z > 0; Z--) D(c, "#ffec9e16", Ue, J, 12 + Z * 5);
    D(c, "#fff5c9", Ue, J, 13);
    for (let Z = 0; Z < 13; Z++) {
      const te = M() * H,
        ce = 8 + M() * 52;
      for (let he = 0; he < 6; he++) D(c, "#fff5da57", te + M() * 49 - 24, ce + M() * 3, M() * 18 + 2, M() * 4 + 1);
    }
    d && Se();
    for (let Z = 0; Z < 3; Z++) {
      const te = [-1, 119],
        ce = L ? 11 : 7;
      for (let he = -2; he < H + ce; he += ce)
        te.push(he, 67 + Z * 16 + Math.sin(he * 0.031 + f + Z) * 10 - M() * (L ? 25 : 8));
      N(c, [S ? "#909db0" : "#998b89", "#646f77", T ? "#af7046" : "#476854"][Z], ...te, H + 1, 126);
    }
    if (L)
      for (let Z = 3; Z < H + 50; Z += 63) {
        const te = 29 + M() * 24;
        (N(c, "#51627a", Z - 55, 93, Z, te, Z + 48, 94),
          N(c, "#cbb797", Z - 51, 91, Z, te, Z - 8, 68, Z - 22, 77),
          N(c, "#fff2dc", Z - 20, te + 23, Z, te, Z + 18, te + 24, Z + 5, te + 15, Z + 3, te + 21, Z - 4, te + 13));
      }
    K(93, o ? 112 : 67, ie, S ? "#8daaba" : T ? "#a65a36" : "#58653a");
    for (let Z = 0; Z < 90; Z++) {
      const te = M() * H,
        ce = 93 + M() * 67;
      O(c, Z % 2 ? "#fffab652" : "#593d2244", M() * 1.6 + 0.3, te, ce, te + M() * 15, ce);
    }
    for (let Z = 0; Z < (p ? 89 : 44); Z++) {
      const te = M() * H,
        ce = 96 + M() * 9,
        he = 9 + M() * 19;
      L || p || S ? We(te, ce, he) : qe(te, ce, he * 0.63);
    }
    const j = L ? "#435c70" : f % 2 ? "#934331" : "#a35c39";
    for (let Z = 0; Z < (ae ? 50 : 25); Z++) {
      const te = W + (M() - 0.5) * 372,
        ce = 102 + M() * 18,
        he = 6 + M() * 14,
        Ce = 6 + M() * 10;
      ((c.fillStyle = F),
        c.fillRect(te - 1, ce - he, Ce + 2, he + 1),
        (c.fillStyle = "#e5c997"),
        c.fillRect(te, ce - he, Ce, he),
        (c.fillStyle = "#a27858"),
        c.fillRect(te + Ce * 0.63, ce - he, Ce * 0.37, he),
        N(c, F, te - 3, ce - he + 1, te + Ce * 0.5, ce - he - Ce * 0.62, te + Ce + 2, ce - he + 1),
        N(c, S ? "#f6f0df" : j, te - 1, ce - he, te + Ce * 0.5, ce - he - Ce * 0.55, te + Ce + 1, ce - he),
        (c.fillStyle = F),
        c.fillRect(te + Ce * 0.35, ce - 5, 3, 5),
        he > 10 && c.fillRect(te + 2, ce - he + 2, 2, 3));
    }
    if (E) {
      K(113, o ? 92 : 47, S ? "#82abb8" : s ? "#77b9a3" : "#55afb8", s ? "#254754" : "#1a4969");
      for (let Z = 0; Z < 110; Z++) {
        const te = M() * H,
          ce = 113 + M() * 47;
        O(c, Z % 2 ? "#fbdf9777" : "#13345577", M() + 0.4, te, ce, te + M() * 22, ce);
      }
      (N(c, "#8f6746", W - 168, 109, W + 153, 109, W + 121, 124, W - 110, 124),
        O(c, "#f8cd87", 2, W - 109, 124, W + 118, 124));
    } else {
      (N(c, "#ba844d", W - 6, 111, W + 11, 111, W + 52, 160, W - 123, 160),
        N(c, S ? "#b6c5c4" : "#e4bc75", W, 114, W + 8, 114, W + 41, 160, W - 99, 160));
      for (let Z = 0; Z < 14; Z++) O(c, "#47341b36", 1, W - 15 + Z * 3, 132, W - 52 + Z * 7, 160);
    }
    for (let Z = 0; Z < 2; Z++) {
      const te = Pe[Z],
        ce = 83 + ((f >> Z) & 7);
      we
        ? (t || quarter90(c, e, y, W, f, Z, S, E), c.drawImage(te, W + (Z ? 49 : -52 - ce), 125 - ce, ce, ce))
        : houses102(c, e, y, W, f, Z, S, E, ae, d, t, vents102, q);
    }
    D(c, "#2c202355", W, 121, 83, 7);
    const Q = l ? (ae ? 119 : 112) : t ? 132 : ae ? 129 : 124;
    if (E && [99, 111, 76].includes(u.index)) {
      const Z = u.index === 99 ? 0.84 : u.index === 111 ? 0.815 : 0.87;
      c.drawImage(pe, 0, 0, pe.width, pe.height * Z, W - Q / 2, 124 - Q * Z, Q, Q * Z);
    } else c.drawImage(pe, W - Q / 2, 130 - Q, Q, Q);
    if (E) {
      (c.save(), (c.globalAlpha = S ? 0.14 : 0.32));
      for (let Z = 0; Z < 34; Z++) {
        const te = Math.sin(Z * 0.75 + f) * (0.7 + 0.09 * Z) + Math.cos(Z * 2.5) * 1.4;
        c.drawImage(w, 0, (m + 121 - Z * 1.82) * X, H * X, 1.8 * X, te, 125 + Z, H, 1);
      }
      c.restore();
    }
    if ((we || E || uo(c, W, E ? 136 : 133, 1.34, x, f, ae || !!y.fort?.[k], S), !t)) {
      for (let Z = 0; Z < 15; Z++) {
        const te = Z % 2 ? M() * 64 : H - M() * 65;
        (!E || te < 40 || te > H - 35) && Re(te, 134 + M() * 24, 22 + M() * 59, L || p);
      }
      if (!E)
        for (let Z = 0; Z < se; Z++) {
          const te = W + 86 + 26 * Z;
          (N(c, "#5b4437", te, 123, te + 22, 123, te + 22, 142, te, 142),
            (c.fillStyle = "#f9ce73"),
            c.fillRect(te, 135, 22, 6));
          for (let ce = 0; ce < 6; ce++) {
            const he = te - 2 + ce * 4.5;
            N(
              c,
              ce % 2 ? "#fff1c1" : ["#ad3a2c", "#27756b", "#b6622e"][Z],
              he + 2,
              120,
              he + 6,
              120,
              he + 5,
              130,
              he,
              130,
            );
          }
          for (let ce = 0; ce < 5; ce++) D(c, ce % 2 ? "#ec6434" : "#94a732", te + ce * 4 + 2, 134, 2);
        }
    }
    we || (E || oe(), river95(c, W, f, d, E, s, ae, S, streetStyle95));
    for (let Z = 0; Z < 2400; Z++)
      ((c.fillStyle = Z % 2 ? "#fcf0b419" : "#241d2820"), c.fillRect(M() * H, M() * G, M() * 2 + 0.4, 0.7));
    (o && z(), d && Fe(), Gt(0));
  }
  const _e = y.supply[k] / 255,
    se = _e > 0.75 ? 3 : _e > 0.3 ? 2 : _e > 0 ? 1 : 0;
  function Ge(C, V) {
    if (!se || E) return;
    const U = l ? W + 49 * Math.sin(V * 0.6 + (f % 7)) : ((V * (17 + se * 2) + W + 40 + (f % 63)) % (H + 112)) - 56,
      j = (V * (17 + se * 2)) / 3.7;
    (C.save(),
      C.translate(U, l ? 141 : 153),
      C.scale(l ? (Math.cos(V * 0.6 + (f % 7)) < 0 ? -0.76 : 0.76) : t ? 0.95 : 1.04, l ? 0.76 : t ? 0.95 : 1.04),
      D(C, "#2d1d2470", -3, 0, 29, 2.3),
      O(C, F, 2, -18, -6, 14, -8));
    for (let Q = 0; Q < 4; Q++) {
      const Z = j + Q * Math.PI + (Q >= 2 ? 1.5 : 0),
        te = Q >= 2 ? 16 : 6,
        ce = Math.sin(Z) * 3.3,
        he = Math.max(0, Math.cos(Z)) * 2.6;
      O(
        C,
        Q % 2 ? F : "#552c22",
        1.65,
        te,
        -9,
        te + ce * 0.6 + 0.7,
        -5 - he,
        te + ce,
        -0.5 - he,
        te + ce + 1,
        -0.3 - he,
      );
    }
    (C.save(),
      C.translate(0, Math.sin(j * 2) * 0.48),
      O(C, F, 2.1, 5, -13, 1, -11, -2, -5 + Math.cos(j)),
      D(C, F, 11, -11, 9, 5),
      D(C, "#984524", 11, -11, 8, 4),
      N(C, F, 13, -12, 17, -22, 20, -19, 25, -14, 24, -12, 19, -14, 18, -9),
      N(C, "#ba632e", 14, -11, 18, -19, 23, -14, 18, -15, 17, -10),
      O(C, "#f6d386", 1.1, 14, -15, 16, -8),
      D(C, "#ffdb78", 19, -17, 0.7),
      C.restore());
    for (let Q = 0; Q < se; Q++) {
      const Z = -25 + Q * 6;
      (D(C, F, Z, -13, 4, 5),
        D(C, Q === 2 ? "#8da854" : "#dfac58", Z, -13, 3.3, 4),
        O(C, "#fff3b5", 1, Z - 2, -14, Z, -16));
    }
    (N(C, F, -32, -13, -2, -13, -5, -6, -29, -6),
      O(C, "#c7773c", 3, -29, -10, -5, -10),
      O(C, "#ffcf78", 1, -30, -12, -4, -12));
    for (const Q of [-25, -9]) {
      (C.save(), C.translate(Q, -4.7), C.rotate(U / 4.6), D(C, F, 0, 0, 4.7));
      for (let Z = 0; Z < 3; Z++) (C.rotate(Math.PI / 3), O(C, "#cf9e65", 0.9, 0, -3.5, 0, 3.5));
      (D(C, "#fce1a1", 0, 0, 1.45), C.restore());
    }
    C.restore();
  }
  function lt(C, V) {
    (C.save(), (C.lineCap = "round"), (C.lineJoin = "round"));
    const U = u.n?.color && typeof u.n.color == "string" ? u.n.color : "#af4828",
      j = S ? "#d2ecf6" : "#ffd775";
    for (let he = 0; he < 3; he++) {
      const Ce = (V * 0.32 + he / 3 + (f % 14)) % 1;
      ((C.globalAlpha = 0.54 * (1 - Ce)),
        D(C, "#fff7da", W + 33 + Ce * 13 + Math.sin(Ce * 6 + V) * 2, 62 - Ce * 39, 2 + Ce * 5));
    }
    if (((C.globalAlpha = 1), P)) {
      const he = W - 30,
        Ce = 103,
        st = C.createRadialGradient(he, Ce, 1, he, Ce, 11);
      (st.addColorStop(0, "#fffbd2"),
        st.addColorStop(1, "#ffbb3900"),
        (C.globalAlpha = 0.45 + 0.5 * Math.pow(Math.cos(V * 1.4), 4)),
        D(C, st, he, Ce, 11),
        (C.globalAlpha = 1));
    }
    const Q = E ? 117 : 143,
      Z = t ? H + 69 : H + 90,
      te = ((f % 47) + V * (Y ? 20 : 14)) % Z,
      ce = t ? W - 8 : W + 73;
    for (let he = 0; he < (Y ? 4 : 2); he++) {
      let Ce = ((te + ce + 42 - 14 * he + Z) % Z) - 42;
      E && (Ce = W + ((V * 15 + 72 - 14 * he + (f % 30)) % 125) - 62);
      const st = E ? Math.max(0, Math.abs(Ce - W) - 9) * 0.18 : 0;
      if ((E && Math.abs(Ce - W) > 32) || (!Y && !se)) continue;
      (C.save(),
        E && (C.globalAlpha = Math.min(1, (32 - Math.abs(Ce - W)) / 5)),
        C.translate(Ce, Q + st + Math.sin(V * 6 + he) * 0.5),
        E && C.scale(0.65, 0.65));
      const Ct = Math.sin(V * 6 + he) * 3;
      for (const vt of [-1, 1]) O(C, F, 2, 0, -6, vt * Ct, 0);
      if (
        (N(C, F, -4, -4, -3, -13, 3, -13, 4, -4),
        N(C, Y ? U : "#c78338", -3, -5, -2, -12, 2, -12, 3, -5),
        O(C, j, 1.2, -2, -11, 2, -7),
        D(C, F, 0, -15, 3),
        D(C, "#edb376", 1, -14, 1.8),
        Y)
      )
        if (
          (O(C, "#262d38", 2, -3, -15, 3, -15),
          D(C, "#acc1c3", 0, -16, 2.6, 1.6),
          O(C, F, 1.6, 3, -3, 5, -25),
          he === 0)
        ) {
          const vt = Math.sin(V * 5) * 2;
          (N(C, F, 5, -25, -10, -25 + vt, -7, -20, -11, -14 + vt, 5, -15),
            N(C, U, 4, -24, -8, -24 + vt, -5, -20, -8, -16 + vt, 4, -16),
            O(C, j, 1.2, 4, -24, -7, -24 + vt),
            D(C, "#ffe7a5", 0, -20, 1.6));
        } else N(C, F, 3, -23, 5, -29, 7, -23);
      C.restore();
    }
    C.restore();
  }
  function Gt(C) {
    if (
      (I.setTransform(X, 0, 0, X, 0, m * X),
      I.drawImage(w, 0, -m, H, G + (o ? 100 : 0)),
      !we && mill95(I, W, C, d, E, s, se, streetStyle95),
      (vents102.length || vents102.mill != null) && smoke102(I, vents102, C, f),
      !we && !E && !L && !T && !p && ne(I, C),
      !a)
    ) {
      if (E)
        for (let V = 0; V < 28; V++) {
          const U = C * 1.8 + V * 1.76,
            j = (f + V * 57) % H,
            Q = 126 + ((V * 7) % 33);
          O(
            I,
            V % 3 ? "#ecffed7d" : "#ffc77d98",
            0.7 + Math.cos(U) * 0.32,
            j + Math.sin(U) * 4,
            Q,
            j + 10 + Math.sin(U * 0.82) * 7,
            Q,
          );
        }
      if ((lt(I, C), d && xe(C), t && !E && !l)) {
        Ge(I, C);
        return;
      }
      for (let V = 0; V < 4; V++) {
        const U = ((C * 9 + (f % H) + 18 * V) % (H + 50)) - 25,
          j = 26 + Math.sin(C + V) * 3 + V * 3,
          Q = Math.sin(C * 4.4 + V) * 3;
        O(I, "#373238", 1.2, U - 5, j - Q, U, j + 1, U + 5, j - Q);
      }
      if (E) {
        const V = l
            ? W + ((C * 17 + 56 + (f % 40)) % 176) - 88
            : ((C * (s ? 14 : 18) + W + ((f >>> 12) % Math.floor(H * 0.76)) - H * 0.38 + 34) % (H + 68)) - 34,
          U = (o ? 158 : l ? 139 : 148) + Math.sin(C * 2) * 1.1;
        (O(I, "#dbfaff", 1, V - 34, U + 5, V + 11, U + 5, V + 18, U + 2),
          s ? (I.save(), I.translate(V, U), le(I, C), I.restore()) : ke(I, V, U, C));
        for (let j = 0; j < 16; j++) {
          const Q = (f + j * 97) % H,
            Z = 129 + (j % 6) * 5;
          O(I, "#e8fad988", 1, Q, Z, Q + 6 + Math.sin(C * 2 + j) * 5, Z);
        }
      } else
        for (let V = 0; V < se * 2; V++) {
          const U = W + 55 + Math.sin(C * 0.27 + V * 7.3) * 89,
            j = 138 + Math.cos(C * 0.53 + V * 12) * 6 + V,
            Q = Math.sin(C * 6 + V * 1.4) * 2;
          for (const Z of [-1, 1]) O(I, F, 1.8, U, j - 5, U + Z * Q, j);
          (N(I, F, U - 4, j - 3, U - 2, j - 11, U + 2, j - 11, U + 4, j - 3),
            N(I, ["#c95a35", "#548e84", "#f0bd58"][V % 3], U - 3, j - 4, U - 1, j - 10, U + 2, j - 10, U + 3, j - 4),
            D(I, F, U, j - 12, 2.8),
            D(I, "#efb788", U + 0.6, j - 11.6, 1.8));
        }
      if ((Ge(I, C), S || B || q === 0))
        for (let V = 0; V < (S ? 49 : 18); V++) {
          const U = (((f % H) + V * 163 + Math.sin(C * 1.4 + V) * 9 + C * 6) % (H + 22)) - 11,
            j = ((V * 29 + C * (S ? 16 : 10)) % (o ? 267 : 167)) - 5 - m;
          D(I, S ? "#ffffffcc" : B ? "#f79c37df" : "#ffd3c9c9", U, j, 1.6, S ? 1.6 : 0.95);
        }
    }
  }
  return (
    He(),
    (!pe.dataset.plate || pe.width !== 222) && aa.then(He),
    {
      canvas: g,
      paint: Gt,
      label: R,
      levy: Y,
      lighting(C) {
        ((d = C), He());
      },
    }
  );
}
function Qo(e) {
  const t = r,
    a = e.cell,
    { index: n, kind: l } = pt(t, e),
    o = ja(t, a),
    d = Math.imul(a + 37, 2654435761) >>> 0,
    { high: y, dry: k, coast: u, river: g, woods: f } = o,
    i = u || g,
    b = l === "Capital",
    A = b || !!t.fort[a],
    M = t.tick % 4,
    P = M === 3 && !k && !["dunes", "jungle"].includes($n(n)) && n !== 111,
    s = Math.ceil(t.supply[a] / 85),
    E = (d >>> 11) % 4,
    T = v("canvas"),
    L = v("canvas"),
    p = L.getContext("2d"),
    q = T.getContext("2d");
  T.width = T.height = L.width = L.height = 360;
  const S = ht(n, !0),
    B = "#382632",
    ae = "#ffdfa1",
    R = k ? "#f5c381" : y ? "#c5c3bc" : ["#dfb886", "#f1d19a", "#d2b29e", "#eadbc2"][E],
    H = P ? "#eff6ea" : k ? "#2c8c90" : y ? "#395678" : ["#ad492c", "#4f677e", "#873a37", "#b45a2f"][E],
    { sin: G, cos: X, PI: Y } = Math;
  function x(fe, ie, O, ...N) {
    (fe.beginPath(), fe.moveTo(N[0], N[1]));
    for (let D = 2; D < N.length; D += 2) fe.lineTo(N[D], N[D + 1]);
    ((fe.lineWidth = O), (fe.strokeStyle = ie), fe.stroke());
  }
  function w(fe, ...ie) {
    (x(p, B, 1.7, ...ie, ie[0], ie[1]), (p.fillStyle = fe), p.fill());
  }
  function c(fe, ie, O, N, D, K = D) {
    ((fe.fillStyle = ie), fe.beginPath(), fe.ellipse(O, N, D, K, 0, 0, Y * 2), fe.fill());
  }
  function m(fe, ie, O, N) {
    (p.save(),
      p.translate(fe, ie),
      p.scale(O, O),
      c(p, "#2c182b6b", 4, 1, 15, 5),
      w(R, -9, -11, 9, -11, 9, 0, 2, 3, -9, 0),
      w("#a37350", 2, -12, 9, -12, 9, 0, 2, 3));
    const D = $n(n);
    (D === "east" || n === 102
      ? (w("#235056", -15, -14, -9, -14, -4, -20, 5, -20, 10, -14, 15, -14, 11, -10, -11, -10),
        x(p, "#f1a856", 1.6, -12, -12, 0, -11, 12, -12),
        x(p, "#a9342b", 1.8, -8, -9, -8, -2))
      : D === "dunes"
        ? (w("#efb978", -10, -10, -10, -15, 10, -15, 10, -10),
          N % 2 === 0 &&
            n !== 107 &&
            (c(p, B, 0, -15, 8, 6), c(p, "#26848c", 0, -15, 7, 5), x(p, ae, 1, 0, -20, 0, -22)))
        : w(H, -12, -12, -3, -20, 6, -19, 12, -10, 1, -8),
      D !== "dunes" && x(p, ae, 1.6, -10, -12, -3, -19, 4, -18),
      x(p, B, 3, -5, -6, -5, 0),
      x(p, "#44353b", 2.5, 5, -6, 5, -3),
      N % 3 === 1 && !["east", "dunes"].includes(D) && x(p, "#43343a", 3, 4, -18, 4, -23),
      p.restore());
  }
  function I(fe, ie, O) {
    (p.save(), p.translate(fe, ie), p.scale(O, O));
    const N = k ? "#81883e" : ["#729946", "#45754b", "#b8612c", "#506b64"][M];
    (c(p, "#2939267d", 3, 1, 7, 3),
      x(p, B, 2, 0, 0, 0, -11),
      y || f
        ? (w(N, -7, -4, 0, -23, 7, -4), w(P ? "#f9fcfa" : "#83ae6a", -5, -9, 0, -23, 3, -12, 0, -13))
        : (c(p, B, 0, -9, 8, 9),
          c(p, N, 0, -10, 7, 8),
          c(p, P ? "#fffef1" : M === 2 ? "#e8a038" : "#abc062", -2, -13, 5, 4),
          !k && M === 0 && c(p, "#ffc9be", 1, -12, 3)),
      p.restore());
  }
  function W(fe, ie, O) {
    const N = A ? 26 : 19;
    (p.save(), p.translate(fe, ie), w(R, -8, 0, -8, -N, 8, -N, 8, 0, 0, 3), w("#9f785e", 1, 2, 1, -N, 8, -N, 8, 0));
    for (let D = 1; D < 6; D++) {
      const K = -4 * D;
      x(p, "#5a393247", 0.9, -7, K, 7, K);
      const pe = D % 2 ? -5 : 3;
      x(p, "#643b314d", 1, pe, K - 3, pe, K);
    }
    if ((x(p, ae, 1.2, -7, -N, -7, -3), x(p, B, 3, -9, -N + 2, 9, -N + 2), E === 0 || y)) {
      (w(H, -11, -N, 0, -N - 17, 11, -N), x(p, ae, 1.6, -9, -N, 0, -N - 16));
      for (let D = 1; D <= 3; D++) x(p, "#53343d80", 1, -2.4 * D, -N - 16 + 4 * D, 2.4 * D, -N - 16 + 4 * D);
    } else if (E === 1 || k)
      (c(p, B, 0, -N, 10, 11), c(p, H, 0, -N, 8.7, 9.5), c(p, ae, -2, -N - 4, 3), x(p, B, 2, 0, -N - 10, 0, -N - 15));
    else {
      (x(p, B, 7, -8, -N, 8, -N), x(p, R, 4, -8, -N, 8, -N));
      for (let D = -1; D < 2; D++) (x(p, B, 6, D * 7, -N, D * 7, -N - 5), x(p, ae, 3, D * 7, -N, D * 7, -N - 5));
    }
    (x(p, B, 3, -3, -N + 6, -3, -N + 12),
      b && O % 2 === 0 && (x(p, B, 2, 0, -N - 14, 0, -N - 27), w("#bb4736", 0, -N - 27, 14, -N - 24, 0, -N - 19)),
      p.restore());
  }
  function $() {
    let fe = d;
    const ie = () => (fe = (Math.imul(fe, 1664525) + 1013904223) >>> 0) / 4294967296;
    (p.setTransform(1.5, 0, 0, 1.5, 180, 180), (p.lineJoin = p.lineCap = "round"));
    const O = k ? "#c1996b" : ["#8eaf69", "#a19f54", "#bd8648", "#c2d8de"][M];
    ((p.fillStyle = O), p.fillRect(-120, -120, 240, 240));
    for (let K = 0; K < 49; K++) {
      (p.save(),
        p.translate(ie() * 240 - 120, ie() * 240 - 120),
        p.rotate((ie() - 0.5) * 0.85),
        (p.fillStyle = K % 3 ? "#fece693d" : "#28452535"),
        p.fillRect(-20, -12, 40, 24));
      for (let pe = -11; pe < 13; pe += 5) x(p, "#613e252e", 1.5, -20, pe, 20, pe);
      p.restore();
    }
    for (let K = 0; K < 6; K++) {
      const pe = (K * Y) / 3 + E * 0.13,
        we = [0, 0, 63 * X(pe), 40 * G(pe), 140 * X(pe + 0.12), 130 * G(pe + 0.12)];
      (x(p, "#67463699", 11, ...we), x(p, "#edd19b", 7, ...we), x(p, "#b48c5f", 1, ...we));
    }
    for (let K = 0; K < 58; K++) {
      const pe = ie() * 238 - 119,
        we = ie() * 212 - 110;
      Math.hypot(pe, we * 1.5) > 93 && (!i || we < 44) && I(pe, we, 0.64 + ie() * 0.6);
    }
    if (!i) {
      const K = [0, 35, -6, 54, -54, 122];
      (x(p, "#66422c", 16, ...K), x(p, "#e4bf88", 13, ...K), x(p, "#b38958", 1.5, ...K));
    }
    if (i) {
      const K = [-135, 42, -77, 58, -21, 70, 45, 63, 121, 35];
      (x(p, "#fae3ad", u ? 58 : 37, ...K),
        x(p, "#49878b", u ? 53 : 32, ...K),
        x(p, "#2e6681", u ? 43 : 21, ...K),
        u && ((p.fillStyle = "#2e6681"), p.fillRect(-125, 68, 250, 65)));
      for (const pe of [-1, 1]) {
        const we = pe * 36;
        if (u) {
          (x(p, B, 12, we, 38, we, 71), x(p, "#b97b4d", 9, we, 38, we, 71));
          for (let Pe = 42; Pe < 70; Pe += 5) x(p, ae, 1.6, we - 4, Pe, we + 4, Pe);
        }
      }
      if (!u) {
        (x(p, B, 20, -4, 41, -4, 94), x(p, R, 16, -4, 41, -4, 94));
        for (let pe = 48; pe < 95; pe += 6) x(p, "#65423299", 1, -11, pe, 3, pe);
        x(p, ae, 2, -10, 42, -10, 94);
      }
    }
    const N = [
        [-76, -5],
        [-52, -42],
        [0, -55],
        [52, -42],
        [76, -5],
        [58, 26],
        [20, 45],
        [-20, 45],
        [-58, 26],
      ],
      D = (K) => {
        for (let pe = K ? 4 : 0; pe < (K ? 9 : 4); pe++) {
          const [we, Pe] = N[pe],
            [Re, We] = N[(pe + 1) % 9];
          if (pe === 6) continue;
          const qe = A ? 13 : 8;
          (w("#a57b58", we, Pe, Re, We, Re, We - qe, we, Pe - qe),
            x(p, R, 4, we, Pe - qe, Re, We - qe),
            x(p, "#55362b89", 1, we, Pe - qe * 0.6, Re, We - qe * 0.6));
          for (let Ie = 0; Ie < 5; Ie++)
            x(
              p,
              "#6a3b3270",
              1,
              we + ((Re - we) * Ie) / 5,
              Pe + ((We - Pe) * Ie) / 5 - qe * 0.6,
              we + ((Re - we) * Ie) / 5,
              Pe + ((We - Pe) * Ie) / 5,
            );
          for (let Ie = 0; Ie < 6; Ie++) {
            const Ue = we + ((Re - we) * Ie) / 6,
              J = Pe + ((We - Pe) * Ie) / 6 - qe;
            x(p, ae, 3, Ue, J, Ue, J - 3);
          }
        }
        for (let pe = K ? 4 : 0; pe < (K ? 9 : 4); pe++) W(...N[pe], pe);
      };
    (c(p, "#c69c65", 0, 0, 74, 45), A && D(!1));
    for (let K = 0; K < 12; K++) {
      const pe = (K * Y) / 6;
      m(62 * X(pe), 31 * G(pe) - 8, 0.87 + ie() * 0.25, K);
    }
    (c(p, "#39263955", 0, 13, 53, 13), p.drawImage(S, -59, -91, 118, 118));
    for (const K of [-1, 1]) (m(K * 49, 23, 1, 1), m(K * 28, 29, 0.85, 2), A || (I(K * 74, 18, 1.3), I(K * 64, 34, 1)));
    if ((A && D(!0), uo(p, 0, 48, 1.1, g ? "river" : y ? "alpine" : "gate", d, A, P), !i))
      for (let K = 0; K < s; K++) {
        const pe = 31 + K * 18,
          we = 61 - K * 6;
        ((p.fillStyle = B), p.fillRect(pe - 9, we - 12, 18, 12));
        for (let Pe = 0; Pe < 5; Pe++)
          x(p, Pe % 2 ? F : "#be4432", 3.5, pe - 8 + 4 * Pe, we - 15, pe - 8 + 4 * Pe, we - 8);
        x(p, "#ffa64e", 3, pe - 6, we - 3, pe + 6, we - 3);
      }
    ue(0);
  }
  const F = "#fff0bf";
  function ue(fe) {
    if ((q.setTransform(1, 0, 0, 1, 0, 0), q.drawImage(L, 0, 0), q.setTransform(1.5, 0, 0, 1.5, 180, 180), i)) {
      for (let N = 0; N < 34; N++) {
        const D = -103 + ((N * 17) % 206),
          K = 67 - Math.abs(D) * 0.218 + (N % 5) * 4;
        (!g || Math.abs(D + 4) > 14) && x(q, "#ccfdf8a1", 1.65, D, K, D + 5 + 2 * G(fe * 2 + N), K);
      }
      const ie = u ? 58 * G(fe * 0.46) : 41 + 16 * G(fe * 0.61),
        O = (u ? 85 : 67) - Math.abs(ie) * 0.21;
      (q.save(),
        q.translate(ie, O),
        q.rotate(0.08 * G(fe * 2)),
        x(q, B, 8, -14, 0, 13, 0),
        x(q, "#ad562b", 5, -13, 0, 12, 0),
        x(q, B, 2, 0, -2, 0, -25),
        q.beginPath(),
        q.moveTo(1, -24),
        q.lineTo(13, -5),
        q.lineTo(1, -5),
        (q.fillStyle = F),
        q.fill(),
        (q.lineWidth = 1.5),
        (q.strokeStyle = B),
        q.stroke(),
        x(q, "#ab3527", 3, 0, -25, -9, -23),
        x(q, "#ffe39c", 1.5, -12, -1, 12, -1),
        x(q, "#d9fff794", 1.6, -21, 5, -12, 6, 15, 5),
        q.restore());
    } else if (s)
      for (let ie = 0; ie < s; ie++) {
        const O = (fe * 0.16 + ie * 0.19) % 1,
          N = -6 - O * 37,
          D = 54 + O * 52;
        (q.save(),
          q.translate(N, D),
          q.rotate(0.5),
          c(q, "#34242bb0", 2, 3, 8, 4),
          x(q, B, 3, -6, -3, -6, 4),
          x(q, B, 3, 6, -3, 6, 4),
          (q.fillStyle = "#885031"),
          q.fillRect(-5, -5, 10, 10),
          (q.fillStyle = F),
          q.fillRect(-4, -5, 8, 7),
          x(q, "#be8d57", 1, -4, -2, 4, -2),
          x(q, B, 2, 0, 3, 0, 8),
          q.restore());
      }
    for (let ie = 0; ie < 3; ie++) {
      const O = (fe * 0.24 + ie / 3) % 1;
      c(q, "rgba(255,251,225," + 0.57 * (1 - O) + ")", 22 + O * 15, -42 - 46 * O, 2 + 6 * O, 3 + 6 * O);
    }
  }
  return ($(), S.width !== 222 && aa.then($), { canvas: T, paint: ue });
}
const jo = new WeakSet(),
  Te = h("focusGlass"),
  En = h("focusPortrait");
try {
  En.checked = localStorage.getItem("atlas.focusPortrait") !== "off";
} catch {}
((En.onchange = () => {
  try {
    localStorage.setItem("atlas.focusPortrait", En.checked ? "on" : "off");
  } catch {}
  be = !0;
}),
  (En.disabled = !h("artTowns").checked),
  (Te.onclick = () => {
    !Te.hidden && Te._place && r.cities.includes(Te._place) && ii(Te._place.cell);
  }));
function Rr(e, t, a, n, night95) {
  if (!(night95 ?? document.getElementById("nightAtlas")?.checked)) return !1;
  e.save();
  const l = e.createLinearGradient(0, 0, 0, 230);
  (l.addColorStop(0, "#091331"),
    l.addColorStop(0.63, "#253565"),
    l.addColorStop(1, "#874860"),
    (e.fillStyle = l),
    e.fillRect(0, 0, 360, 360));
  for (let o = 0; o < 63; o++) {
    const d = (o * 173 + o * o * 11 + n * 53) % 360,
      y = (o * 47 + o * o * 13 + n * 9) % 181;
    Math.hypot(d - a, y - 86) < 37 ||
      ((e.globalAlpha = 0.6 + 0.32 * Math.sin(o * 3 + t * 1.9)),
      (e.fillStyle = o % 3 ? "#ffffff" : "#ffdc8c"),
      e.fillRect(d, y, 2, 2),
      o % 8 === 0 && (e.fillRect(d - 3, y, 8, 2), e.fillRect(d, y - 3, 2, 8)));
  }
  return (
    (e.globalAlpha = 1),
    (e.shadowBlur = 34),
    (e.shadowColor = "#f3dcac"),
    (e.fillStyle = "#fff1c9"),
    e.beginPath(),
    e.arc(a, 86, 29, 0, 7),
    e.fill(),
    (e.shadowBlur = 0),
    (e.fillStyle = "#243362"),
    e.beginPath(),
    e.arc(a + 12, 77, 25, 0, 7),
    e.fill(),
    e.restore(),
    !0
  );
}
function Wr(e, t, a, n, l) {
  if ((e.save(), a === "Falls bridge"))
    for (let o = 0; o < 19; o++) {
      let d = (t * 1.6 + o * 0.37) % 1;
      ((e.fillStyle = "#c4ffff"),
        e.fillRect(76 + o * 2.6 + Math.sin(o) * d * 6, 135 + d * 26, 1.7, 5),
        (e.fillStyle = "#ffffffaa"),
        e.beginPath(),
        e.arc(69 + o * 3.5, 166 + Math.cos(o + t * 4) * 2, 2 + d * 2, 0, 7),
        e.fill());
    }
  if (a === "Orchard capitol")
    for (let o = 0; o < 12; o++) {
      let d = (o % 2 ? 155 : 32) + Math.cos(o * 7 + t) * 10,
        y = 116 + ((o * 21 + t * 11) % 52);
      ((e.fillStyle = o % 3 ? "#ffe0bc" : "#eb7733"),
        e.beginPath(),
        e.ellipse(d, y, 2.3, 1.1, t * 2 + o, 0, 7),
        e.fill());
    }
  if (l)
    for (let o = 0; o < 13; o++) {
      const d = Math.sin(o + t * 2);
      ((e.fillStyle = n ? "#ffdc91bb" : "#fffcc4b0"),
        e.fillRect(42 + o * 9 + d * 3, 178 + ((o * 7) % 10), 6 + d * 3, 1.2));
    }
  (n && ((e.fillStyle = "#151d4c38"), e.fillRect(-100, -100, 400, 400)), e.restore());
}
function Ga(e, t = !1, shade95) {
  const a = v("canvas"),
    n = a.getContext("2d"),
    l = ht(e.index, !0),
    o = r.tick % 4;
  a.width = a.height = 360;
  const d = $n(e.index),
    y = ["dunes", "jungle"].includes(d),
    k = o === 3 && !y && ![111, 127, 134, 143, 144, 157, 161, 162, 165, 132, 166, 130, 131].includes(e.index),
    u = d === "bay",
    g = d === "peaks",
    f = {
      dunes: ["#334978", "#f69359", "#fff1b8", "#a65b42", "#7a3c31"],
      jungle: ["#064055", "#73bdb1", "#f4fbc9", "#295f53", "#133f3a"],
      peaks: ["#104380", "#8fcdeb", "#ffe4bc", "#70789c", "#414666"],
      bay: ["#214278", "#6ec2d3", "#ffeeae", "#487488", "#24576b"],
      east: ["#673d66", "#ef9a8b", "#ffdeb2", "#73526b", "#433950"],
      pine: ["#14325a", "#7ebabb", "#fff3cb", "#4b6371", "#1a3d48"],
    }[d],
    i = n.createLinearGradient(0, 0, 0, 300);
  (i.addColorStop(0, f?.[0] || ["#19395d", "#124967", "#492f58", "#284862"][o]),
    i.addColorStop(0.62, f?.[1] || ["#8ebdaf", "#88c8c4", "#e69466", "#b2c8d1"][o]),
    i.addColorStop(1, f?.[2] || "#ffe5ae"));
  const b = v("canvas");
  b.width = b.height = 360;
  const A = b.getContext("2d"),
    M = e.index * 13;
  function P(T, ...L) {
    (A.beginPath(), A.moveTo(L[0], L[1]));
    for (let p = 2; p < L.length; p += 2) A.lineTo(L[p], L[p + 1]);
    (A.closePath(), (A.fillStyle = T), A.fill());
  }
  for (let T = 0; T < 2; T++) {
    const L = f?.[T + 3] || (T ? "#375258" : "#59777c"),
      p = [0, 360];
    for (let q = 0; q <= 360; q += 4) {
      const S = 180 + T * 45 + 21 * Math.sin(q * 0.024 + T * 5 + M) + (d === "dunes" ? 0 : 4 * Math.cos(q * 0.22 + M));
      if ((p.push(q, S), d === "jungle" || d === "pine")) {
        const B = 18 + 16 * Math.cos(q * 7 + M);
        d === "pine"
          ? P(L, q - 8, S + 12, q, S - B, q + 8, S + 12)
          : ((A.fillStyle = L), A.beginPath(), A.arc(q, S - B * 0.45, 13, 0, 7), A.fill());
      }
    }
    if ((P(L, ...p, 360, 360), !T && g))
      for (let q = 0; q < 6; q++) {
        const S = 21 + q * 64,
          B = 112 + 28 * Math.sin(M + q * 7);
        (P("#51618a", S - 83, 233, S, B, S + 85, 233),
          P("#c4c8da", S - 83, 233, S, B, S - 6, 176, S - 22, 194),
          P("#fff5df", S - 30, B + 44, S, B, S + 26, B + 37, S + 6, B + 24, S + 2, B + 35, S - 7, B + 23));
      }
  }
  if ((u && ((A.fillStyle = "#18677e"), A.fillRect(0, 247, 360, 113)), d === "east" || d === "jungle"))
    for (let T = 0; T < 2; T++) {
      const L = T ? 342 : 21;
      P("#312c3b", L - 8, 319, L, 185, L + (T ? -42 : 42), 134, L + 4, 201, L + 10, 319);
      for (let p = 0; p < 67; p++) {
        const q = L + Math.sin(p * 17) * 37 + (T ? -15 : 15),
          S = 148 + Math.sin(p * 41 + M) * 32;
        (A.beginPath(),
          (A.fillStyle = d === "east" ? (p % 2 ? "#ffccc0" : "#e88780") : p % 2 ? "#84a649" : "#557737"),
          A.arc(q, S, 3 + (p % 8), 0, 7),
          A.fill());
      }
    }
  let s = 0;
  function E(T) {
    ((s = T), (n.fillStyle = i), n.fillRect(0, 0, 360, 360));
    const L = e.index % 2 ? 107 : 252,
      p = n.createRadialGradient(L, 100, 22, L, 100, 108),
      q = Rr(n, T, L, e.index, shade95);
    if (!q) {
      (p.addColorStop(0, "#fffacc9d"),
        p.addColorStop(1, "#ffcc6500"),
        (n.fillStyle = p),
        n.fillRect(0, 0, 360, 250),
        n.beginPath(),
        n.arc(L, 100, 34, 0, Math.PI * 2),
        (n.fillStyle = "#fff7d2"),
        n.fill());
      for (let R = 0; R < 17; R++) {
        const H = ((R * 37 + T * (2 + (R % 4))) % 480) - 60,
          G = 46 + ((R * 59) % 111);
        ((n.fillStyle = "#fff6dd57"),
          n.beginPath(),
          n.ellipse(H, G, 24 + (R % 6) * 5, 2 + (R % 4), 0, 0, Math.PI * 2),
          n.fill());
      }
    }
    if ((n.drawImage(b, 0, 0), u))
      for (let R = 0; R < 68; R++) {
        const H = 248 + ((R * 13) % 89),
          G = ((M + R * 37) % 360) + 6 * Math.sin(T + R);
        ((n.fillStyle = R % 3 ? "#b9faff76" : "#ffce827a"), n.fillRect(G, H, 6 + 4 * Math.sin(T * 2 + R), 2));
      }
    if (!k && d === "east")
      for (let R = 0; R < 32; R++) {
        const H = ((R * 157 + T * 14 + Math.sin(T + R) * 9) % 372) - 6,
          G = (R * 29 + T * 21) % 289;
        ((n.fillStyle = "#ffecd4"), n.beginPath(), n.ellipse(H, G, 4, 1.8, T * 2 + R, 0, 7), n.fill());
      }
    for (let R = 0; R < 4; R++) {
      const H = ((42 + T * 12 + R * 17) % 420) - 30,
        G = 88 + 13 * Math.sin(T * 0.64) + Math.abs(R - 2) * 6,
        X = 4 * Math.cos(T * 5 + R * 0.9);
      ((n.strokeStyle = "#292836"),
        (n.lineWidth = 2.8),
        n.beginPath(),
        n.moveTo(H - 8, G + X),
        n.quadraticCurveTo(H - 4, G - 3, H, G + 2),
        n.quadraticCurveTo(H + 4, G - 3, H + 8, G + X),
        n.stroke());
    }
    const S = t ? 220 : 288;
    ((n.fillStyle = "#101f25aa"),
      n.beginPath(),
      n.ellipse(180, t ? 254 : 278, t ? 92 : 113, 14, 0, 0, 7),
      n.fill(),
      q && ((n.fillStyle = "#0d144854"), n.fillRect(0, 0, 360, 360)),
      n.drawImage(l, (360 - S) / 2, t ? 64 : 29, S, S),
      n.save(),
      n.translate((360 - S) / 2, t ? 64 : 29),
      n.scale(S / 200, S / 200));
    function quay100(e, h, f, b) {
      const k = [
          "Old Port",
          "Harbor Crane",
          "Ponte Vecchio",
          "St Mark’s Campanile",
          "Charles Bridge",
          "Canal houses",
          "Riverside belfry",
          "City Hall",
          "House of the Blackheads",
          "Harbor cathedral",
          "Malmöhus Castle",
          "Pomeranian Dukes’ Castle",
          "Akershus Fortress",
          "San Giovanni degli Eremiti",
          "Belém Tower",
          "Castel Nuovo",
          "Lake citadel",
          "Citadel",
          "Domes of the Ebro",
          "Lanterna",
        ].includes(f),
        M = [
          "Dublin Castle",
          "Belgrade Fortress",
          "Old Castle",
          "Castle of the Dukes of Savoy",
          "Wawel Castle",
        ].includes(f);
      if (
        !k &&
        !M &&
        ![
          "York Minster",
          "Rouen Cathedral",
          "Saint-Sernin",
          "Pilgrim cathedral",
          "New Town Hall",
          "Renaissance Town Hall",
          "Frauenkirche",
          "Colosseum",
          "Sainte-Croix Cathedral",
          "Giralda",
          "Imperial Castle",
          "Zagreb Cathedral",
          "Edinburgh Castle",
          "Cologne Cathedral",
        ].includes(f)
      )
        return;
      e.save();
      const d = "#241d2c";
      function r(a, l, t, o, n = 1, C = d) {
        (e.beginPath(), e.moveTo(a, l), e.lineTo(t, o), (e.strokeStyle = C), (e.lineWidth = n), e.stroke());
      }
      function i(a, l, t, o, n) {
        (e.beginPath(), e.ellipse(a, l, t, o, 0, 0, 7), (e.fillStyle = n), e.fill());
      }
      function g(a, l) {
        if (b) {
          const t = 8 + Math.sin(3 * h + a) * 1.4,
            o = e.createRadialGradient(a, l, 0, a, l, t);
          (o.addColorStop(0, "#ffcf5dcc"), o.addColorStop(1, "#ff914000"), i(a, l, t, t, o));
        }
        i(a, l, 1.25, 1.8, b ? "#ffec9a" : "#de902e");
      }
      if (((e.lineCap = e.lineJoin = "round"), k)) {
        const a = h * 0.33 + f.length,
          l = 100 + 40 * Math.sin(a),
          t = Math.cos(a),
          o = 184 + Math.sin(h * 2.7) * 0.66;
        (e.translate(l, o), e.scale(t < 0 ? -1 : 1, 1));
        for (let u = 0; u < 6; u++) {
          let S = (h * 9 + u * 2) % 12;
          r(-11 - S, u % 3, -9 - S, u % 3, 1, "#a7ece599");
        }
        (i(0, 1, 13, 1.3, "#09253299"), (e.fillStyle = "#612c23"));
        const n = new Path2D("M-14-5 Q-2-2 15-6L9 0H-9Z");
        (e.fill(n), (e.lineWidth = 1), (e.strokeStyle = d), e.stroke(n), r(-10, -3, 10, -4, 1.2, "#e99c48"));
        let C = h * 4.2,
          s = Math.sin(C) * 1.7;
        (r(-2, -4, -2 + s, -9, 3.4, "#a13121"),
          i(-2 + s, -11, 1.9, 1.9, d),
          r(-4 + s, -12, 1 + s, -12, 1.4, "#f1bc61"),
          r(-2 + s, -8, 2 + s, -6, 1.6, d),
          r(2 + s, -6, -2 + 3 * s, 2 + Math.cos(C), 2, d),
          r(2 + s, -6, -2 + 3 * s, 2 + Math.cos(C), 0.85, "#ffe79b"),
          g(9, -6));
      } else {
        for (let a = 0; a < 2; a++) {
          const l = (h * 0.105 + a * 0.47 + f.length * 0.136) % 1,
            t = 100 + (a ? 1 : -1) * (3 + l * 5),
            o = 162 + l * 29;
          (e.save(),
            (e.globalAlpha = Math.min(1, l * 10, (1 - l) * 10)),
            e.translate(t, o),
            e.scale(0.66 + 0.43 * l, 0.66 + 0.43 * l),
            i(0, 0, 3.5, 0.9, "#261b2885"));
          for (let n of [-1, 1]) r(0, -3, n * 1.3, -0.5 + n * 0.7 * Math.sin(h * 7), 1.4);
          (i(0, -5, 2.4, 3.5, d),
            i(-0.4, -5, 1.65, 2.7, a ? "#a73321" : "#286479"),
            i(0, -9, 1.9, 2, d),
            i(-0.2, -8.7, 1.15, 1.2, "#e6b478"),
            r(-1.6, -10, 1.6, -10, 1.7, "#674125"),
            e.restore());
        }
        if (M) for (let a of [78, 122]) g(a, 181);
      }
      e.restore();
    }
    n.save();
    if (
      ["Imperial Castle", "Belgrade Fortress", "Wawel Castle", "Old Castle", "Zytglogge", "Golden Roof"].includes(
        e.monumentName,
      )
    ) {
      n.translate(13, 7);
      n.scale(0.87, 0.87);
    } else if (e.monumentName === "Ducal Palace") {
      n.translate(12, 7);
      n.scale(0.88, 0.88);
    }
    const B = e.monumentName,
      ae = {
        "Red Fort": [100, 74],
        "Ducal Palace": [100, 30],
        "Imperial Castle": [130, 6],
        "Belgrade Fortress": [97, 11],
        "Wawel Castle": [140, 9],
        "Old Castle": [49, 11],
      }[B];
    if (ae) {
      (n.save(),
        n.translate(...ae),
        (n.strokeStyle = "#302427"),
        (n.lineWidth = 2),
        n.beginPath(),
        n.moveTo(0, 0),
        n.lineTo(0, -18),
        n.stroke());
      for (let R = 0; R < 27; R++) {
        const H = -17 + Math.sin(0.29 * R - 4 * T) * R * 0.11;
        ((n.fillStyle = "#482125"),
          n.fillRect(R, H, 1.25, 10 - R * 0.24),
          (n.fillStyle = "#da4825"),
          n.fillRect(R, H + 1, 1.25, 8 - R * 0.24),
          (n.fillStyle = "#ffedac"),
          n.fillRect(R, H + 3 - R * 0.08, 1.25, 2 - R * 0.05));
      }
      n.restore();
    }
    if (B === "Zytglogge") {
      (n.save(),
        n.translate(100, 109),
        (n.strokeStyle = "#142938"),
        (n.lineWidth = 5),
        n.beginPath(),
        n.moveTo(-9, -7.5),
        n.lineTo(0, 0),
        n.lineTo(4, -14),
        n.stroke());
      for (const [R, H] of [
        [1, 14],
        [1 / 12, 10],
      ])
        (n.save(),
          n.rotate(T * R + R * 2 - 0.9),
          (n.strokeStyle = "#ffe08a"),
          (n.lineWidth = R === 1 ? 1.8 : 2.8),
          n.beginPath(),
          n.moveTo(0, 3),
          n.lineTo(0, -H),
          n.stroke(),
          n.restore());
      n.restore();
    }
    if (B === "Golden Roof") {
      (n.beginPath(),
        n.moveTo(52, 124),
        n.lineTo(68, 99),
        n.lineTo(134, 99),
        n.lineTo(152, 124),
        n.closePath(),
        n.clip());
      const R = ((T * 48) % 260) + 15,
        H = n.createLinearGradient(R, 117, R + 24, 121);
      (H.addColorStop(0, "#ffefb100"),
        H.addColorStop(0.55, "#fff7bcdd"),
        H.addColorStop(1, "#fffddd00"),
        (n.fillStyle = H),
        n.fillRect(50, 98, 104, 30));
    }
    n.restore();
    quay100(n, T, B, q);
    if (
      [
        "Edo Castle",
        "Opera House",
        "Pomeranian Dukes’ Castle",
        "Harbor Crane",
        "City Hall",
        "House of the Blackheads",
        "Citadel",
        "Old Port",
        "St Mark’s Campanile",
        "Ponte Vecchio",
        "Canal houses",
        "Belém Tower",
        "Castel Nuovo",
        "Charles Bridge",
      ].includes(B)
    )
      for (let R = 0; R < 23; R++) {
        const H = T * 2 + R * 17;
        ((n.fillStyle = "rgba(255,240,187," + (0.32 + 0.29 * Math.sin(H)) + ")"),
          n.fillRect(41 + ((R * 41) % 113) + Math.sin(H) * 4, 176 + ((R * 7) % 10), 4 + 3 * Math.cos(H), 1.45));
      }
    if ((Wr(n, T, B, q, u), n.restore(), k))
      for (let R = 0; R < 38; R++)
        ((n.fillStyle = "#fffdeeaf"),
          n.beginPath(),
          n.arc(((R * 83) % 360) + Math.cos(T + R) * 7, (R * 47 + T * (11 + (R % 8))) % 360, 2, 0, 7),
          n.fill());
    ((n.strokeStyle = "#ffe096ac"), (n.lineWidth = 2), n.beginPath(), n.arc(180, 180, 165, 0, 7), n.stroke());
    for (let R = 0; R < 60; R++) {
      const H = (R * Math.PI) / 30;
      (n.beginPath(), n.moveTo(180 + 166 * Math.cos(H), 180 + 166 * Math.sin(H)));
      const G = R % 5 ? 169 : 174;
      (n.lineTo(180 + G * Math.cos(H), 180 + G * Math.sin(H)), n.stroke());
    }
  }
  return (l.width !== 222 && aa.then(() => E(s)), { canvas: a, paint: E });
}
const ot = v("button", void 0, "landmark-badge");
((ot.type = "button"), (ot.hidden = !0), Te.after(ot));
let Ya;
((ot.onpointerdown = () => {
  Ya = ot._place;
}),
  (ot.onpointercancel = () => {
    Ya = null;
  }),
  (ot.onclick = (e) => {
    const t = e.detail ? Ya : ot._place;
    if (
      !(
        !t ||
        t !== Te._place ||
        ot.hidden ||
        Te.hidden ||
        _ ||
        de.page ||
        t.dormant ||
        !r.cities.includes(t) ||
        Yn?.open ||
        !ve ||
        !h("focusPortrait").checked
      ) &&
      (dt(t), _?.city === t)
    ) {
      const a = Me.querySelector(".monument-open");
      a && (a.click(), (_.planZoom = !0), (be = !0));
    }
  }));
function Er(e, t, a) {
  const n = e.glass;
  if (!ve || !n || !e.locked || _ || de.page || !e.portrait || !h("artTowns").checked || !n.caption) {
    ot.hidden = !0;
    return;
  }
  if (ot._place !== t || ot._index !== a) {
    const d = pt(r, t);
    ((ot._place = t),
      (ot._index = a),
      (ot._name = d.monumentName),
      d.monumentName &&
        (ot.replaceChildren(ht(a, !0)),
        (ot.title = "Visit " + d.monumentName + " · " + d.name),
        ot.setAttribute("aria-label", ot.title)));
  }
  if (!ot._name) {
    ot.hidden = !0;
    return;
  }
  plaque99(ot, n, t, r);
}
function plaque99(e, n, a, d) {
  const t = n.span;
  if (!e.querySelector(".legend99")) {
    const o = document.createElement("span");
    ((o.className = "legend99"),
      (o.textContent = e._name),
      e.append(o),
      e.classList.add("plaque99"),
      (e.dataset.length = e._name.length > 27 ? "long" : e._name.length > 14 ? "mid" : "short"));
  }
  ((e.dataset.site = a.localName || a.name),
    (e.dataset.biome = d.terrain[a.cell]),
    (e.style.width = t + "px"),
    (e.style.transform = "translate3d(" + (n.x - t / 2).toFixed(2) + "px," + (n.y - n.r - 37).toFixed(2) + "px,0)"),
    (e.hidden = !1));
}
function switch99(e, n, a) {
  const d = document.getElementById("wire");
  ((d.dataset.record = e?.record || ""),
    !n.hidden && n.dataset.focus99 !== d.dataset.record && (n.hidden = !0),
    n.hidden && (a.hidden = !0));
  const t = document.getElementById("storyChain");
  if (t) {
    const o = t.querySelector(".chain-head")?.dataset.record !== d.dataset.record;
    (t.classList.toggle("depart99", o), (t.inert = o));
  }
}
function clearNames99(e, n, a, d) {
  if ((e.save(), !!n.nameBoxes?.length)) {
    (e.beginPath(), e.rect(0, 0, a, d));
    for (const { box: t } of n.nameBoxes) t && e.rect(t.l - 2, t.t - 2, t.r - t.l + 4, t.b - t.t + 4);
    e.clip("evenodd");
  }
}
function qr(e) {
  const t = e?.glass;
  if (!t || (!_ && ve && e.locked && (e.locked.record !== at?.record || t.c.cell !== at?.cell))) {
    Te.hidden = ot.hidden = true;
    return;
  }
  Te.dataset.focus99 = String(e.locked?.record || "");
  const a = t.c,
    n = a.cell,
    { n: l, name: o, index: d, kind: y } = pt(r, a);
  Er(e, a, d);
  const k = _?.city === a,
    u = !k && !_ && e.locked?.record && et?.e?.id === e.locked.record && et.at === n ? et : null,
    g = k && _.landmark,
    rural84 = k && !g && _.rural,
    f = [
      rural84?.name,
      !!r.supply[n],
      document.getElementById("nightAtlas").checked,
      k,
      g,
      u?.e.id,
      d,
      o,
      y,
      l?.name,
      l?.id,
      JSON.stringify(l?.flag),
      r.fort[n],
      r.tick % 4,
      Math.floor(r.supply[n] / 64),
      h("showArmies").checked,
      r.wars.some((s) => s.a === l?.id || s.b === l?.id),
    ].join("|"),
    i = Te._place !== a;
  if (i || Te._key !== f) {
    let s = g ? Ga(pt(r, a)) : k ? (rural84 ? Qe.district85(r, n) : Qo(a)) : yn(a, !0, !1, r.tick, !0);
    if ((!k && document.getElementById("nightAtlas").checked && s.lighting(!0), u)) {
      const p = s,
        q = nn({ ...u, portrait: p, place: null });
      s = {
        canvas: q.canvas,
        paint(S) {
          (p.paint(S), q.paint(S));
        },
      };
    }
    const E = v("span", void 0, "glass-frame"),
      T = v("span", void 0, "glass-name");
    (E.append(s.canvas), l?.flag && T.append(At(l)));
    const L = v("span");
    (L.append(v("strong", o), v("small", rural84?.name || l?.name || "Unclaimed")),
      T.append(L),
      (Te._view = s),
      (Te._place = a),
      (Te._key = f),
      Te.replaceChildren(E, T),
      (Te.dataset.rank = y),
      (Te.dataset.monument = String(!!g)),
      (Te.dataset.view = k ? "district" : "panorama"),
      Te.setAttribute(
        "aria-label",
        (k ? "Toggle larger view of " : "Visit ") + o + " · " + y + " · " + (l?.name || "Unclaimed"),
      ),
      s.paint(Te._clock || 0));
  }
  const b = k && !!_.planZoom,
    A = !i && !Te.hidden && Te._expanded !== b,
    M = Te._radius;
  ((Te.dataset.expanded = String(b)),
    (Te._expanded = b),
    (Te._radius = t.r),
    k && Te.setAttribute("aria-label", (b ? "Shrink" : "Enlarge") + (g ? " landmark of " : " district plan of ") + o));
  const P = i || Te.hidden;
  if (
    ((Te.lastChild.hidden = !t.caption),
    Te.style.setProperty("--radius", t.r + "px"),
    Te.style.setProperty("--nameWidth", t.span + "px"),
    (Te.style.transform = "translate3d(" + t.x.toFixed(2) + "px," + t.y.toFixed(2) + "px,0)"),
    (Te.hidden = !1),
    t.caption && (P || Te._span !== t.span || Te._words !== f))
  ) {
    const s = Te.querySelector("strong"),
      E = Te.querySelector("small");
    for (const [T, L] of [
      [s, 14],
      [E, 10],
    ]) {
      T.style.fontSize = "";
      const p = parseFloat(getComputedStyle(T).fontSize);
      T.scrollWidth > T.clientWidth &&
        (T.style.fontSize = Math.max(L, Math.floor((p * T.clientWidth) / T.scrollWidth)) + "px");
    }
    ((Te._span = t.span), (Te._words = f));
  }
  (A &&
    M &&
    ze() &&
    Te.firstChild.animate &&
    (Te.firstChild.animate([{ transform: "scale(" + M / t.r + ")" }, { transform: "scale(1)" }], {
      duration: 260,
      easing: "ease-out",
    }),
    Te.lastChild.animate([{ transform: "translate(-50%," + (M - t.r) + "px)" }, { transform: "translate(-50%,0px)" }], {
      duration: 260,
      easing: "ease-out",
    })),
    P &&
      ze() &&
      Te.firstChild.animate &&
      Te.firstChild.animate(
        [
          { transform: "scale(.74)", opacity: 0.25 },
          { transform: "scale(1)", opacity: 1 },
        ],
        { duration: 280, easing: "cubic-bezier(.18,.77,.2,1)" },
      ));
}
function Fr(e, t) {
  Te.hidden ||
    !t.glass ||
    !t.animated ||
    e - (Te._last || 0) < 48 ||
    _?.stopped ||
    document.querySelector("dialog[open]") ||
    ((Te._clock = (Te._clock || 0) + Math.min(0.13, (e - (Te._last || e)) / 1e3)),
    (Te._last = e),
    Te._view.paint(Te._clock));
}
const it = ge("", () => {
  const e = it._city;
  e &&
    r.cities.includes(e) &&
    !e.dormant &&
    e === et?.place &&
    ["moving", "live"].includes(h("wire").dataset.state) &&
    at?.record === it._id &&
    dt(e);
});
((it.id = "streetVisit"), (it.hidden = !0), h("wire").append(it));
function Br(e) {
  const t = ve && e && et?.at === e.cell && et?.e.id === e.record ? et.place : null,
    a = !!t && h("artTowns").checked;
  if (((it.hidden = !a), !a)) return;
  it._id = e.record;
  const n = [
    e.record,
    r.tick % 4,
    r.supply[t.cell],
    r.fort[t.cell],
    h("showArmies").checked,
    r.wars.some((o) => o.a === r.owner[t.cell] || o.b === r.owner[t.cell]),
    r.owner[t.cell],
    h("nightAtlas").checked,
    t.localName || t.name,
    t.cell,
  ].join("/");
  if (it._city === t && it._stamp === n) return;
  ((it._city = t), (it._stamp = n));
  const l = sky87(t);
  ((it._art = l),
    it.replaceChildren(l.canvas, v("span", "Visit ›")),
    (it.title = "Visit " + (t.localName || t.name)),
    it.setAttribute("aria-label", it.title));
}
const strip87 = document.createElement("div");
((strip87.id = "visits87"), (strip87.hidden = !0), h("wire").append(strip87));
const storyViews88 = new Map();
function herald98(e, h, o, Z) {
  const v = /^(alliance|coalition|protectorate)$/.test(h);
  if (!v && h !== "peace" && h !== "standdown") return !1;
  const u = herald98.paths || (herald98.paths = new Map()),
    f = "#241b2d",
    Q = "#f8be52",
    M = "#fff5ce";
  function r(a, t, l = f, n = 2) {
    u.has(a) || u.set(a, new Path2D(a));
    const s = u.get(a);
    return (t && ((e.fillStyle = t), e.fill(s)), l && ((e.lineWidth = n), (e.strokeStyle = l), e.stroke(s)), s);
  }
  function L(a, t, l, n) {
    (e.beginPath(), e.arc(a, t, l, 0, 7), (e.fillStyle = n), e.fill());
  }
  function d(a, t, ...l) {
    let n = e.createLinearGradient(0, a, 0, a + t);
    return (l.forEach((s, b) => n.addColorStop(b / (l.length - 1), s)), n);
  }
  const i = Math.sin;
  (e.save(),
    e.translate(198, 81),
    (e.lineJoin = e.lineCap = "round"),
    e.save(),
    e.scale(1, 0.14),
    L(0, 355, 93, "#18142888"),
    e.restore());
  let p = e.createRadialGradient(0, 0, 3, 0, 0, 93);
  (p.addColorStop(0, "#fff8a6c4"), p.addColorStop(1, "#ffa53500"), L(0, 0, 93, p));
  for (let a of [-1, 1]) {
    (e.save(), e.scale(a, 1), r("M0 50Q64 56 78 -13", null, f, 5), r("M0 50Q64 56 78 -13", null, Q, 2));
    for (let t = 0; t < 7; t++) {
      let l = 0.23 + t * 0.115;
      (e.save(),
        e.translate(128 * l - 50 * l * l, 50 + 12 * l - 75 * l * l),
        e.rotate(Math.atan2(12 - 150 * l, 128 - 100 * l)),
        r("M0 0Q5 14 21 9Q12 0 0 0", t % 2 ? Q : M, f, 1.6),
        r("M5 3L15 7", null, "#b26038", 1.3),
        e.restore());
    }
    e.restore();
  }
  if (v) {
    for (let t = 0; t < 2; t++) {
      const l = t ? 1 : -1,
        n = o % 5,
        s = Math.max(0, 1 - n * 1.9) ** 3 + Math.max(0, (n - 4.3) / 0.7) ** 3;
      (e.save(),
        e.translate(l * (31 + 24 * s), 2 + i(o * 2.3 + t) * 1.6),
        e.rotate(l * (0.16 + 0.25 * s)),
        r(
          "M-38 -37Q-16 -38 0 -47Q18 -38 38 -37L35 3Q32 31 0 49Q-34 30 -36 4Z",
          d(-45, 95, M, "#cb7428", "#ffe287", "#985426"),
          f,
          3,
        ),
        e.save());
      const b = r(
        "M-31 -31Q-10 -32 0 -39Q11 -32 31 -31L29 2Q27 24 0 41Q-26 25 -29 2Z",
        t ? "#1c827e" : "#ad4233",
        f,
        3,
      );
      (e.clip(b),
        Z[t]?.naturalWidth && e.drawImage(Z[t], -59, -39, 118, 80),
        (e.fillStyle = d(-38, 80, "#fffece42", "#582e2400", "#15133394")),
        e.fillRect(-36, -40, 72, 88),
        r("M-28 -31L0 -40V40Q-25 23 -28 0Z", "#fff4c828", null),
        e.restore());
      for (let [g, S] of [
        [-34, -34],
        [34, -34],
        [0, 44],
        [0, -43],
        [-30, 12],
        [30, 12],
      ])
        (L(g, S, 2.2, f), L(g - 0.3, S - 0.4, 1.2, M));
      e.restore();
    }
    (e.save(), e.translate(0, 11));
    let a = Math.min(1, Math.max(0.01, ((o % 5) - 0.33) * 5), Math.max(0.01, (4.72 - (o % 5)) * 5));
    (e.scale(a, a),
      r("M0 -18L6 -8L18 0L7 8L0 18L-7 8L-18 0L-6 -8Z", Q),
      r("M0 -11L9 0L0 11L-9 0Z", "#126768"),
      r("M-6 0L0 -8L0 0Z", "#a6ffdf", null),
      e.restore());
  } else {
    e.translate(0, -4 + i(o * 2) * 3);
    const a = "M-13 8Q-36 -4 -59 -50Q-51 -50 -38 -42L-42 -54Q-32 -51 -20 -39L-21 -47Q6 -33 7 -6L13 8Z";
    for (let t of [!0, !1])
      (t ||
        (r(
          "M-12 2Q11 4 24 -12Q35 -27 48 -14L58 -10L46 -5Q39 21 12 24Q-5 28 -24 19L-54 33L-52 22L-68 21L-55 12L-65 6L-39 5Z",
          d(-16, 46, "#fffef3", "#ffeec5", "#a8bace"),
          f,
          2.5,
        ),
        L(39, -11, 2.5, f),
        r("M48 -14L59 -10L47 -7Z", Q, f, 1.4),
        r("M50 -10Q54 9 68 18", null, f, 3),
        r("M54 2Q48 1 46 13Q55 11 54 2M58 8Q57 -3 68 -4Q67 6 58 8M64 16Q54 15 53 24Q62 24 64 16", "#92c558", f, 1.6)),
        e.save(),
        e.translate(t ? 11 : -4, t ? -5 : 6),
        e.rotate((t ? 0.47 : 0) + 0.24 * i(o * 3)),
        e.scale(t ? 0.8 : 1, 0.82 + 0.17 * i(o * 3 + 0.4)),
        r(a, t ? "#b6ccda" : d(-50, 60, "#fffef2", "#fff3d8", "#b8cad5"), f, 2.6),
        r("M-40 -41Q-36 -28 -17 -13M-20 -38Q-17 -23 -6 -16M-33 -19L-19 -8", null, "#7b8396", 1.7),
        e.restore());
  }
  for (let a = 0; a < 3; a++) {
    (e.save(), e.translate(a === 1 ? 65 : a === 2 ? 17 : -56, a === 1 ? -30 : a === 2 ? -53 : -42));
    let t = 0.56 + 0.45 * i(3 * o + a * 2.3);
    (e.scale(t, t), r("M0 -10L2 -2L8 0L2 2L0 10L-2 2L-8 0L-2 -2Z", M, "#924d2e", 1), e.restore());
  }
  return (e.restore(), !0);
}
function cityArt88(t, a, s, c) {
  if (!h("artTowns").checked) return;
  if (!s) {
    const basis98 = Nt(a),
      key98 = [
        "scene",
        a.id,
        a.tick,
        a.kind,
        basis98.place?.localName || basis98.place?.name,
        h("nightAtlas").checked,
        h("showArmies").checked,
        h("artSeasons").checked,
      ].join("/");
    let view98 = storyViews88.get(key98);
    if (view98?.record !== a || view98?.world !== r) {
      view98 = nn(basis98, true);
      view98.record = a;
      view98.world = r;
      view98.canvas.className = "view88 frame98";
      view98.canvas.dataset.city = basis98.place?.localName || basis98.place?.name || a.place || basis98.label;
      view98.canvas.dataset.scene = String(a.id);
      storyViews88.set(key98, view98);
      if (storyViews88.size > 10) storyViews88.delete(storyViews88.keys().next().value);
    }
    return view98.canvas;
  }
  const o = c && r.cities.find((n) => n.id === c.capital && r.owner[n.cell] === c.id && !n.dormant);
  o && (t = o.cell);
  const e = r.cities.find((n) => n.cell === t && !n.dormant);
  if (!e) return;
  const d = h("nightAtlas").checked,
    f = [
      s ? 0 : a.id,
      t,
      e.localName || e.name,
      d,
      h("showArmies").checked,
      s ? r.tick % 4 : a.tick % 4,
      r.owner[t],
      r.fort[t],
      !!r.supply[t],
    ].join("|");
  let i = storyViews88.get(f);
  return (
    i?.city === e ||
      ((i = yn(e, !0, !1, s ? r.tick : a.tick)),
      (i.city = e),
      (i.canvas.dataset.city = e.localName || e.name),
      (i.canvas.className = "view88"),
      i.canvas.setAttribute("aria-hidden", "true"),
      d && i.lighting(!0),
      i.paint(0),
      storyViews88.set(f, i),
      storyViews88.size > 9 && storyViews88.delete(storyViews88.keys().next().value)),
    i.canvas
  );
}
function breathe88(t) {
  paint89(t);
  if (!(
    t - (breathe88.last || 0) < 75 ||
    document.hidden ||
    !ze() ||
    h("storyChain")?.hidden ||
    !h("storyChain")?.offsetWidth ||
    document.querySelector("dialog[open]")
  )) {
    ((breathe88.time = (breathe88.time || 0) + Math.min(0.14, (t - (breathe88.last || t)) * 0.001)),
      (breathe88.last = t));
    for (const a of storyViews88.values()) a.canvas.isConnected && a.canvas.offsetWidth && a.paint(breathe88.time);
  }
}
function visit89(t, u, a) {
  const m = (l) => {
      let n = document.createElement("div");
      return ((n.className = l), t.append(n), n);
    },
    i = m("city89"),
    e = m("crop89"),
    c = m("links89");
  function s(l, n) {
    const d = t.querySelector("." + n);
    d && l.append(d);
  }
  (s(i, "town-caption"),
    s(i, "town-tour"),
    s(e, "town-pan"),
    s(c, "town-ribbon"),
    s(c, "outskirts"),
    s(c, "town-lens"));
  const o = document.createElement("canvas");
  ((o.width = o.height = 360), (o.className = "inset89"), (o.hidden = !0), e.append(o));
  for (let l of ["monument-open", "outskirts"]) {
    let n = c.querySelector("." + l);
    if (!n) continue;
    let d = document.createElement("div"),
      f = document.createElement("i");
    ((d.className = "tile89"),
      f.setAttribute("aria-hidden", "true"),
      n.replaceWith(d),
      d.append(n, f),
      prints89.set(f, {
        world: r,
        button: n,
        inset: o,
        create: () => (l === "outskirts" ? Qe.district85(r, u.cell) : Ga(a, !0)),
      }));
  }
  (c.querySelector(".town-lens").setAttribute("aria-label", "Full view"),
    c.addEventListener("click", (l) => {
      if (ze() && l.target.closest(".outskirts,.monument-open")) {
        const n = document.querySelector("#focusGlass");
        n && n.querySelector("canvas")?.animate([{ opacity: 0.38 }, { opacity: 1 }], { duration: 320 });
      }
    }));
}
const prints89 = new Map();
function plate89(t, u) {
  if (!h("artTowns").checked) return;
  let a = document.createElement("i");
  ((a.className = "print89"),
    a.setAttribute("aria-hidden", "true"),
    t.prepend(a),
    prints89.set(a, { story: u, world: r }));
}
function paint89(t) {
  if (!prints89.size || t - (paint89.last || 0) < 105 || document.hidden) return;
  ((paint89.time = (paint89.time || 0) + Math.min(0.16, (t - (paint89.last || t)) * 0.001)), (paint89.last = t));
  let u = document.querySelector("dialog[open]"),
    a = ze(),
    m = 0;
  for (let [i, e] of prints89) {
    if (!i.isConnected || e.world !== r) {
      prints89.delete(i);
      continue;
    }
    if ((u && !u.contains(i)) || !i.offsetWidth) continue;
    let c = e.inset && h("focusGlass").hidden && e.button.getAttribute("aria-pressed") === "true";
    if (
      (e.inset && e.inset.owner89 === i && !c && ((e.inset.hidden = !0), (e.inset.owner89 = null)), e.view && !a && !c)
    )
      continue;
    let s = i.getBoundingClientRect();
    if (!(s.right < 0 || s.left > innerWidth || s.bottom < 0 || s.top > innerHeight)) {
      if (!e.view) {
        if (m++) continue;
        ((e.view = e.create ? e.create() : nn(e.story, !0)), i.append(e.view.canvas));
      }
      if (
        ((a || !e.painted) && (e.view.paint(a ? paint89.time : 0), (e.painted = !0)), c && (a || e.inset.owner89 !== i))
      ) {
        let o = e.inset;
        (o.getContext("2d").drawImage(e.view.canvas, 0, 0, o.width, o.height), (o.hidden = !1), (o.owner89 = i));
      }
    }
  }
}
function animate89(t) {
  return (prints89.set(t.canvas, { world: r, view: t }), t.canvas);
}
function note91(e, n, L, m, p, s, u) {
  const i = r.events[n.record - 1],
    b = h("artTowns").checked && i && i.id === n.record;
  let o = e.note91;
  if (!b) {
    (o?.wrap.remove(), (e.note91 = null));
    return;
  }
  if (
    o &&
    o.rec === i &&
    o.w === p &&
    o.d === s &&
    o.kind === L &&
    o.paired === u &&
    o.armies === h("showArmies").checked &&
    o.night === h("nightAtlas").checked &&
    o.anchor === m
  )
    return;
  o?.wrap.remove();
  const c = Nt(i),
    g = L === "Off screen",
    w = g ? "#91f5db" : "#ffe09b",
    t = p < 108,
    a = p >= 143 || (p >= 109 && s < 70),
    d = (k, v, x) => {
      const V = document.createElement(k);
      return (v && (V.textContent = v), x && (V.className = x), V);
    },
    l = d("span", null, "dispatch91 " + (a ? "wide91" : t ? "tiny91" : "tall91"));
  (l.setAttribute("aria-hidden", "true"), l.style.setProperty("--ink91", w));
  const f = {
      war: "War",
      alliance: "Pact",
      accord: "Truce",
      coalition: "Pact",
      landing: "Landing",
      capture: "Capture",
      trade: "Trade",
      founding: "Founded",
      liberation: "Freed",
      marketpact: "Pact",
      petition: "Offer",
      peace: "Peace",
      succession: "Ruler",
      formation: "Union",
      supplies: "Supply",
      independence: "Free",
      counter: "Terms",
      separatists: "Revolt",
    },
    M = c.place?.localName || c.place?.name || i.place || c.a?.name || c.label,
    Z = f[i.kind] || c.label,
    y = u ? "Linked" : g ? "Away" : L === "In view" ? "Local" : "Past",
    P = d("i", null, "art91"),
    Q = d("span", null, "words91"),
    C = d("small", (t ? "" : y + " · ") + "Y" + (1 + Math.floor(i.tick / 4))),
    T = d("strong", M),
    S = d("b", Z),
    H = d("span", u ? "»" : "›", "jump91");
  if (g && Number.isInteger(m) && m >= 0 && Number.isInteger(n.cell) && n.cell >= 0 && n.cell !== m) {
    let k = (n.cell % r.w) - (m % r.w),
      v = Math.floor(n.cell / r.w) - Math.floor(m / r.w);
    (r.wrapX && Math.abs(k) > r.w / 2 && (k -= Math.sign(k) * r.w),
      (H.innerHTML =
        '<svg viewBox="0 0 20 20" width="16" height="16"><path d="M18 10 2 2 5 10 2 18Z" fill="#b1ffdf"/><path d="M18 10H5L2 18Z" fill="#459d9c"/></svg>'),
      (H.firstChild.style.transform = "rotate(" + Math.atan2(v, k) + "rad)"));
  }
  (p >= 215 && c.a && c.b && s >= 84 ? Q.append(C, T, S, d("em", c.a.name + " · " + c.b.name)) : Q.append(C, T, S),
    l.append(P, Q, H),
    u && (S.textContent = Z + " »"));
  if (s >= 107 && p >= 110) {
    l.classList.add("folio94");
    const text94 = (i.text || "").split(/(?<=[.!?]) /)[0];
    if (text94 && text94.length <= (p >= 260 ? 71 : p >= 194 ? 53 : 38)) {
      const sub94 = d("em", text94, "sub94");
      Q.querySelector("em")?.remove();
      Q.append(sub94);
    }
  }
  if (p < 85) l.classList.add("pin94");
  e.append(l);
  ((m, e) => {
    const s = m.querySelector(".words91");
    if (!s || e >= 143) return;
    const a = s.querySelector("strong"),
      c = s.querySelector("b");
    if (!a || !c) return;
    const f = document.createElement("canvas").getContext("2d"),
      i = (t, o, n, u) => {
        const y = e - (e < 85 ? 7 : 12);
        f.font = "700 " + o + "px " + u;
        const r = Math.floor((o * y) / Math.max(1, f.measureText(t.textContent).width));
        (r < o && (t.style.fontSize = Math.max(n, r) + "px"),
          r < n &&
            ((t.style.width = Math.min(142, Math.ceil((100 * n) / Math.max(r, 1))) + "%"),
            (t.style.transformOrigin = "left center"),
            (t.style.transform = "scaleX(" + 100 / parseFloat(t.style.width) + ")")));
      };
    (i(a, e < 108 ? 14 : 16, 12, "Cormorant,Georgia,serif"), i(c, 10, 10, "DM,sans-serif"));
  })(l, p);
  const A = nn(c, !0);
  A.paint(0);
  P.append(A.canvas);
  if ((a ? s >= 49 : s >= 59) && c.a?.flag && c.b?.flag && c.a !== c.b) {
    const arms = d("div", null, "arms106");
    arms.innerHTML = Ln(c.a.flag) + Ln(c.b.flag);
    P.append(arms);
  }
  (prints89.set(P, { world: r, view: A, painted: !0 }),
    (e.note91 = {
      rec: i,
      w: p,
      d: s,
      kind: L,
      anchor: m,
      paired: u,
      armies: h("showArmies").checked,
      night: h("nightAtlas").checked,
      wrap: l,
    }),
    ze() &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches &&
      l.animate([{ filter: "brightness(.83)" }, { filter: "brightness(1)" }], { duration: 220, easing: "ease-out" }));
}
function front101(l, t, u, s, r) {
  if (
    (l.classList.remove("atlas101"),
    (l._row101 = s),
    (l._arrows101 = document.getElementById("showArmies").checked),
    (l._label101 = t.name + " · " + u.name),
    (l._reverse101 = u.name + " · " + t.name),
    !s?.sector?.changes?.length)
  )
    return;
  const i = s.sector,
    e = i.changes[0],
    h = document.createElement("span");
  h.className = "sector101";
  const n = document.createElement("canvas");
  ((n.width = 196), (n.height = 100));
  const y = n.getContext("2d");
  (y.scale(0.5, 0.5), sector91(y, i, t.id, !1, s.tick % 4));
  const c = document.createElement("i");
  ((c.className = "pulse101"),
    (c.style.left = ((e.a + 0.5) / 49) * 100 + "%"),
    (c.style.top = ((e.b + 0.5) / 25) * 100 + "%"),
    (c.style.color = e.actor === t.id ? "#ffe6a1" : "#8cfff1"),
    r && !matchMedia("(prefers-reduced-motion: reduce)").matches && c.classList.add("moving101"),
    h.append(n, c));
  const f = document.createElement("span");
  f.className = "key101";
  const a = document.createElement("b"),
    g = document.createElement("small");
  ((a.textContent = i.name), (g.textContent = "Cell gains ›"), f.append(a, g));
  const m = [...l.children],
    o = m[1].querySelectorAll("b");
  function p(k) {
    const x = document.createElement("span");
    return ((x.className = "side101"), x.append(m[k * 2], o[k]), x);
  }
  const d = p(0),
    S = p(1);
  (l.replaceChildren(d, h, S, f),
    l.classList.add("atlas101"),
    (l.title += " · " + i.name + " · " + i.changes.length + " of " + (s.a + s.b) + " gains mapped"),
    l.setAttribute("aria-label", l.title));
}
function chart101(l, t, u, s) {
  if (!t.length) return;
  const r = t.at(-1),
    i = r.sector;
  ((l.width = 304), (l.height = 52));
  const e = l.getContext("2d"),
    h = ["#ffce81", "#84e3da"],
    n = i ? 103 : 0;
  i &&
    (e.save(),
    e.scale(96 / 392, 52 / 200),
    sector91(e, i, u, s, r.tick % 4),
    e.restore(),
    (e.strokeStyle = "#efc788"),
    e.strokeRect(0.5, 0.5, 95, 51));
  const y = Math.max(1, ...t.map((a) => Math.max(a.a, a.b))),
    c = (304 - n) / Math.max(4, t.length),
    f = Math.min(29, c * 0.73);
  if (
    ((e.fillStyle = "#779191"),
    e.fillRect(n, 25, 304 - n, 2),
    t.forEach((a, g) => {
      let m = 304 - (t.length - g - 0.5) * c;
      ((e.fillStyle = g === t.length - 1 ? "#ffdb892b" : "#d6e7ee0c"), e.fillRect(m - c * 0.5 + 1, 0, c - 2, 52));
      for (let o = 0; o < 2; o++) {
        let p = !!o !== s ? a.b : a.a;
        if (!p) continue;
        let d = Math.max(4, Math.round((23 * p) / y));
        ((e.fillStyle = h[o]),
          e.fillRect(m - f / 2, o ? 27 : 25 - d, f, d),
          (e.fillStyle = "#fff3d7"),
          e.fillRect(m - f / 2, o ? 25 + d : 25 - d, f, 2));
      }
      !a.a && !a.b && ((e.fillStyle = "#efe7cc"), e.fillRect(m - 4, 24, 8, 4));
    }),
    t.length <= 3)
  ) {
    const a = c * (4 - t.length);
    ((e.font = "600 21px DM,sans-serif"),
      (e.textAlign = "center"),
      (e.fillStyle = "#14313b"),
      e.fillRect(n + 2, 12, a - 5, 28),
      (e.fillStyle = "#fff1c3"),
      e.fillText(
        t.length === 3
          ? "Y" + (1 + Math.floor(r.tick / 4))
          : ["Spring", "Summer", "Autumn", "Winter"][r.tick % 4] +
              (t.length === 1 ? " Y" + (1 + Math.floor(r.tick / 4)) : ""),
        n + a * 0.5,
        32,
        a - 9,
      ));
  }
}
function field101(l, a, p) {
  const M = a.season === 3 && a.terrain !== 5,
    T = a.terrain === 5,
    h = a.terrain === 4,
    r = a.terrain === 2,
    s = a.terrain === 3,
    f = (o) => document.getElementById(o)?.checked,
    c = !!f("nightAtlas"),
    y = !!f("artTowns"),
    v = !!f("artLand"),
    u = Math.imul(2654435761, a.site101 + 11) >>> 0,
    R = a.light ? 1 : -1;
  let j = [c, y, v].join("/");
  const E = a.fort
    ? [27, 32, 41, 29][u % 4]
    : M
      ? 36
      : T
        ? 25
        : h
          ? [1, 23][u % 2]
          : s
            ? [2, 8][u % 2]
            : r
              ? [23, 40][u % 2]
              : [0, 21, 26, 33, 37][u % 5];
  if (!a.layer101 || a.key101 !== j) {
    let C = function (e, i, n, S = 1) {
        const g = new Path2D(e);
        (i && ((t.fillStyle = i), t.fill(g)), n && ((t.strokeStyle = n), (t.lineWidth = S), t.stroke(g)));
      },
      m = function (e, i, ...n) {
        let S = t.createLinearGradient(0, e, 0, e + i);
        return (n.forEach((g, k) => S.addColorStop(k / (n.length - 1), g)), S);
      },
      w = function (e, i, n, S, g, k = 1) {
        (t.beginPath(), t.moveTo(e, i), t.lineTo(n, S), (t.strokeStyle = g), (t.lineWidth = k), t.stroke());
      };
    var Q = C,
      W = m,
      q = w;
    const o = y ? ht(E, !0) : null;
    let d = document.createElement("canvas");
    ((d.width = 600), (d.height = 300));
    const t = d.getContext("2d");
    (t.scale(2, 2), t.translate(150, 0));
    let L = u,
      b = () => (L = (Math.imul(L, 1664525) + 1013904223) >>> 0) / 4294967296;
    const I = M ? "#d3e3e5" : T ? "#f5ba6a" : ["#97ae62", "#c1a451", "#ce7c3a"][a.season],
      H = M ? "#5e809f" : T ? "#86503f" : a.season === 2 ? "#813f32" : "#385346";
    for (let e = 0; e < 2; e++) {
      (t.beginPath(), t.moveTo(-150, 150));
      for (let i = -150; i <= 150; i += 3) t.lineTo(i, (e ? 62 : 49) + Math.sin(i * 0.035 + u + e) * 11 + b() * 3);
      (t.lineTo(150, 150), t.closePath(), (t.fillStyle = e ? H : M ? "#72859b" : "#735458"), t.fill());
    }
    if ((C("M-150 73Q-77 41 -6 78T150 48V150H-150Z", m(62, 86, I, H, "#252739")), v && !T))
      for (let e = 0; e < (r ? 60 : 29); e++) {
        let i = (b() - 0.5) * 260,
          n = 7 + b() * (r ? 29 : 19),
          S = 77 + b() * 12;
        w(i, S, i, S - n, "#302B32", 1.5);
        for (let g = 0; g < 6; g++) {
          let k = S - n + 2 + g * n * 0.12,
            Z = (0.09 + 0.018 * g) * n;
          for (let P of [-1, 1])
            (w(i, k, i + P * Z, k + n * 0.18, "#183339", 2.1),
              w(
                i,
                k - 0.4,
                i + P * Z,
                k + n * 0.16,
                M ? "#d9eef4" : P === 1 ? "#3b5539" : a.season === 2 ? "#e57d2b" : "#929943",
                0.93,
              ));
        }
      }
    if (y && o.width === 222) {
      const e = a.fort || s ? 89 : 83;
      t.drawImage(o, -R * 10 - e / 2, 84 - e, e, e);
    }
    if (h) {
      C("M-8 78H10L-5 92L36 106L-21 150H-81L9 108L-27 94Z", m(78, 72, "#7bbcaf", "#226282"), "#efd9a4", 1.4);
      for (let e = 0; e < 27; e++) {
        let i = -6 + b() * 13,
          n = 81 + b() * 7;
        w(i, n, i + b() * 4, n, "#fff2cb", 0.65);
      }
      C("M-66 112Q0 90 66 112V130Q0 107 -66 130Z", "#945d36", "#301e28", 2);
      for (let e = -64; e <= 64; e += 6) {
        let i = 101 + (e * e) / 396;
        (w(e, i, e, i + 16, "#60322d", 1), w(e + 1, i, e + 1, i + 15, "#e4ac65", 1));
      }
    } else {
      C("M-7 81L6 81 12 97 -3 105 67 150H-35L-19 109 -3 95Z", m(82, 68, "#fbd597", "#835747"));
      for (let e = 0; e < 130; e++) {
        let i = (b() - 0.5) * 236,
          n = 88 + b() * 58;
        w(i, n, i + b() * 5, n - 1, b() > 0.6 ? "#fff4c176" : "#39262e55", 0.9);
      }
    }
    (c && ((t.globalCompositeOperation = "source-atop"), (t.fillStyle = "#14205a80"), t.fillRect(-150, 0, 300, 150)),
      (a.layer101 = d),
      (a.key101 = !o || o.width === 222 ? j : null));
  }
  if (c) {
    ((l.fillStyle = "#0a174e98"), l.fillRect(-150, 0, 300, 151));
    for (let o = 0; o < 17; o++)
      ((l.fillStyle = "#fffac4"), l.fillRect(((u + o * 37) % 202) - 101, 7 + ((u + o * 17) % 33), 1.1, 1));
  }
  if ((l.drawImage(a.layer101, -150, 0, 300, 150), y && c))
    for (let o = 0; o < 6; o++) {
      const d = -R * 10 + o * 6 - 16,
        t = 62 - 6 * (o % 2);
      ((l.fillStyle = "#ffcd5663"),
        l.beginPath(),
        l.arc(d, t, 2 + Math.sin(p * 3 + o) * 0.5, 0, 7),
        l.fill(),
        (l.fillStyle = "#fffab2"),
        l.fillRect(d - 1, t - 1, 1.7, 2.3));
    }
  if (v && !M)
    for (let o = 0; o < 3; o++) {
      const d = ((p * 10 + (u % 210)) % 260) - 130 - o * 7,
        t = 18 + Math.sin(p * 0.7 + o) * 3 + o * 3,
        L = Math.sin(p * 5 + o) * 2;
      ((l.strokeStyle = c ? "#dfc590" : "#332333"),
        (l.lineWidth = 1.25),
        l.beginPath(),
        l.moveTo(d - 4, t + L),
        l.quadraticCurveTo(d - 2, t - 1, d, t + 2),
        l.quadraticCurveTo(d + 2, t - 1, d + 4, t + L),
        l.stroke());
    }
}
function muster101(l, a, p, M) {
  const T = (1 + Math.sin(2.82 * a)) / 2,
    h = T ** 3;
  for (let r = 0; r < 2; r++) {
    const s = r ? 1 : -1;
    for (let f = 0; f < 4; f++) {
      const c = (43 + 14 * f + Math.sin(2 * a + f) * 2) * s,
        y = 99 + (f % 2) * 6;
      p(r, c, y, 0.32 + 0.028 * f, a, f);
    }
    (M(r, s * 79, 34, 0.81, a), p(r, s * 67, 126, 0.68, a, 2));
  }
  for (let r = 0; r < 2; r++) {
    const s = r ? 1 : -1,
      f = s * (42 - 14 * h);
    for (let c = 0; c < 5; c++) {
      let y = (c * 0.2 + a * 0.61) % 1;
      ((l.fillStyle = "rgba(255,226,167," + 0.32 * (1 - y) * T + ")"),
        l.beginPath(),
        l.ellipse(f + s * (12 + 18 * y), 137 - 7 * y, 3 + 6 * y, 1 + y * 3, 0, 0, 6.29),
        l.fill());
    }
    p(r, f, 138 - 1.5 * h, 0.88, a, r, h);
  }
  if (h > 0.45) {
    const r = 138 - 1.5 * h - 33.44 - (42 - 14 * h - 14.96) / Math.tan(0.21 + 0.42 * h);
    (l.save(), l.translate(0, r), (l.globalAlpha = Math.min(1, (h - 0.45) * 2)));
    let s = l.createRadialGradient(0, 0, 0, 0, 0, 17);
    (s.addColorStop(0, "#fff6ca"),
      s.addColorStop(0.3, "#ffcb5ed9"),
      s.addColorStop(1, "#ff911700"),
      (l.fillStyle = s),
      l.fillRect(-17, -17, 34, 34));
    for (let f = 0; f < 8; f++)
      (l.rotate(0.786),
        (l.fillStyle = f % 2 ? "#fffbd8" : "#ffb545"),
        l.fillRect(-0.85, 2, 1.7, h * (6 + (f % 3) * 4)));
    l.restore();
  }
}
function gains91(e, n, L, m) {
  const p = m?.a || 0,
    s = m?.b || 0,
    u = document.createElement("span"),
    i = p + s;
  ((u.className = "read91"),
    (u.innerHTML = i ? "<b>+" + p + "</b><small>cells</small><b>+" + s + "</b>" : m ? "Held ›" : "Front ›"));
  const b = e.style.getPropertyValue("--ratio91");
  (e.style.setProperty("--ratio91", (i ? (100 * p) / i : 50) + "%"),
    e.classList.toggle("gained91", !!i),
    e.replaceChildren(At(n), u, At(L)));
  const o = (c, g) => c.name + " gained " + g + (g === 1 ? " cell" : " cells");
  ((e.title = "See front · " + (m ? o(n, p) + " · " + o(L, s) + " this season" : n.name + " and " + L.name)),
    e.setAttribute("aria-label", e.title),
    front101(e, n, L, m, ze()),
    i &&
      !m?.sector &&
      ze() &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches &&
      b !== e.style.getPropertyValue("--ratio91") &&
      u.animate(
        [
          { opacity: 0.44, transform: "translateY(3px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 230, easing: "ease-out" },
      ));
}
function run91(e, n, L, m, p) {
  const s = document.createElement("button");
  ((s.className = "run91"), (s.type = "button"), (s.disabled = L.length < 2), n.before(s));
  let u = 0;
  function i() {
    (clearTimeout(u),
      (u = 0),
      (s.textContent = "Play"),
      s.setAttribute("aria-pressed", "false"),
      s.setAttribute("aria-label", "Play observed seasons"));
  }
  function b() {
    if (!e.isConnected || !e.offsetWidth || document.hidden || p() >= L.length - 1) return i();
    ((s.textContent = "Pause"),
      s.setAttribute("aria-pressed", "true"),
      s.setAttribute("aria-label", "Pause front history"),
      (u = setTimeout(() => {
        if (!e.isConnected || !e.offsetWidth || document.hidden || document.querySelector("dialog[open]")) return i();
        (m(p() + 1), b());
      }, 1550)));
  }
  (i(),
    (s.onclick = () => {
      if (u) return i();
      (p() === L.length - 1 && m(0), b());
    }),
    e.addEventListener(
      "click",
      (o) => {
        o.target !== s && i();
      },
      !0,
    ),
    n.addEventListener("input", i),
    e.addEventListener(
      "pointerdown",
      (o) => {
        o.target !== s && i();
      },
      !0,
    ));
}
const kits91 = new WeakMap(),
  paths91 = new Map();
function kit91(e) {
  if (!e) return 0;
  if (kits91.has(e)) return kits91.get(e);
  let n = e.id | 0;
  for (let L of (e.color || "") + String(e.flag?.emblem || "")) n = (Math.imul(n, 16777619) ^ L.charCodeAt(0)) >>> 0;
  return (kits91.set(e, n), n);
}
function arms91(e, n, L, m, p, s) {
  const u = "#241d2b",
    i = "#f5be63",
    b = "#fff3cf",
    o = "#453140";
  let c = n % 4,
    g = (n >>> 5) % 4,
    w = (n >>> 10) % 5;
  function t(l) {
    let f = paths91.get(l);
    return (f || ((f = new Path2D(l)), paths91.set(l, f)), f);
  }
  function a(l, f, M = u, Z = 1.9) {
    let y = t(l);
    (f && ((e.fillStyle = f), e.fill(y)), M && ((e.strokeStyle = M), (e.lineWidth = Z), e.stroke(y)));
  }
  function d(l) {
    const f = e.createLinearGradient(-l, 0, l, 0);
    for (let [M, Z] of [
      [0, "#3d3647"],
      [0.23, "#778999"],
      [0.5, "#d9e5da"],
      [0.62, "#ffedbb"],
      [0.85, "#959aa0"],
      [1, "#5c6274"],
    ])
      f.addColorStop(M, Z);
    return f;
  }
  if ((e.save(), (e.lineCap = "round"), (e.lineJoin = "round"), m === 0))
    (e.translate(-2, -58),
      (c === 0 || c === 2) &&
        (e.save(),
        e.translate(0, -11),
        e.rotate(Math.sin(p * 3.4 + s) * 0.09),
        a(
          c
            ? "M2 0Q-5 -23 -32 -8L-24 -8 -38 4Q-22 -3 -20 1L-28 6 Q-14 3 -7 -2Z"
            : "M2 2Q-8 -20 -27 -14L-19 -10 -29 -8Q-16 -9 -7 3Z",
          L,
        ),
        a("M-2 -3 Q-8 -11 -19 -9", null, i, 1.2),
        e.restore()),
      a(
        [
          "M-12 4Q-15 -15 -1 -15Q11 -14 13 1L9 3 6 12 -9 11Z",
          "M-14 7L-11 -8 -1 -19 5 -13 12 -4 13 2 7 3 4 13 -11 11Z",
          "M-12 -11Q-3 -16 11 -11L13 10 5 15 -11 11Z",
          "M-13 8L-11 -8Q0 -19 10 -6L12 1 6 11 -7 12Z",
        ][c],
        d(13),
      ),
      a("M-5 -2L12 -2 12 1 0 2 -5 1Z", u, null),
      a("M-7 -3L10 -3", null, b, 1.5),
      c === 3
        ? a("M-18 1L-10 -5 9 -6 18 0 9 -1Z", i)
        : a(c === 1 ? "M0 -16L4 -8 6 7" : "M-2 -13L1 -5 2 10", null, i, 2.7),
      a("M-7 4L-7 7M-4 4L-4 8M-1 4L-1 8", null, o, 1.1));
  else if (m === 1)
    (e.translate(0, -68),
      a(
        [
          "M0 -21L5 -4 0 4 -5 -4Z",
          "M0 -23L3 -7Q7 -2 4 3L0 5 -4 3 -3 -6Z",
          "M0 -21L4 -8Q9 -8 12 -12Q16 -4 12 4L3 0 0 4 -10 -3 -3 -7Z",
          "M0 -22L5 -7 2 1 9 -4 6 3 0 6 -6 3 -9 -4 -2 1 -5 -7Z",
        ][g],
        d(6),
      ),
      a("M0 -15V-1", null, b, 1.3),
      a("M-2 5H2M-2 8H2", null, i, 2));
  else {
    (e.translate(-1, -28), e.rotate(0.045 * Math.sin(p * 3 + s)));
    let l = [
      "M-15 -12Q0 -20 15 -12L13 5Q9 15 0 20Q-11 14 -14 4Z",
      "M-15 0A15 15 0 1 1 15 0A15 15 0 1 1 -15 0Z",
      "M-14 -14H14V9L9 15H-9L-14 9Z",
      "M-13 -9Q0 -22 13 -9L11 3 0 23 -11 3Z",
      "M-16 -13L-9 -10 0 -16 9 -10 16 -13 13 6 0 16 -13 6Z",
    ][w];
    (a(l, i, u, 2.6),
      e.scale(0.83, 0.83),
      a(l, L, u, 1.2),
      e.clip(t(l)),
      a("M-22 14L20 -16V-9L-21 22Z", "#ffdf9852", null),
      a("M0 -21L18 -19V24H0Z", "#13122d66", null),
      a(
        [
          "M-3 -12H3V-4H10V2H3V12H-3V2H-10V-4H-3Z",
          "M0 -11L3 -4 11 -4 5 1 7 10 0 5 -7 10 -5 1 -11 -4 -3 -4Z",
          "M0 -12L9 1 0 13 -9 1Z",
          "M-10 5L-13 -7 -5 -2 0 -11 5 -2 13 -7 10 5ZM-9 7H9V10H-9Z",
          "M0 -11Q-9 -4 -4 1Q-14 -5 -12 5L-6 4 -9 9 -2 5 0 13 2 5 9 9 6 4 12 5Q14 -5 4 1Q9 -4 0 -11Z",
          "M-10 -8L0 -2 10 -8V-2L0 4 -10 -2ZM-10 1L0 7 10 1V6L0 13 -10 6Z",
        ][(n >>> 15) % 6],
        b,
        u,
        1.25,
      ),
      a("M-13 -9L-10 -12", null, b, 2));
  }
  e.restore();
}
function sector91(e, n, L, m, p) {
  const i = ["#285971", ...(m ? ["#308c81", "#bb7645"] : ["#bb7645", "#308c81"]), "#756459"],
    b = new Path2D(),
    o = new Path2D();
  (e.save(), (e.lineJoin = "round"), (e.lineCap = "round"));
  for (let t = 0; t < 1225; t++) {
    const a = t % 49,
      d = (t / 49) | 0,
      l = a * 8,
      f = d * 8,
      M = n.data[t],
      Z = Math.imul(t + 7, 2654435761) >>> 24;
    if (
      ((e.fillStyle = i[M]),
      e.fillRect(l, f, 8, 8),
      (e.fillStyle = "rgba(252,230,158," + (0.025 + 0.035 * Math.sin(a * 0.74 + d * 0.28) + Z * 27e-5) + ")"),
      e.fillRect(l, f, 8, 8),
      !M && Z % 8 === 0 && ((e.fillStyle = "#8ad9d5aa"), e.fillRect(l, f + 2, 5, 1.8)),
      a && n.data[t - 1] !== M)
    ) {
      let y = !M || !n.data[t - 1] ? o : b;
      (y.moveTo(l, f), y.lineTo(l, f + 8));
    }
    if (d && n.data[t - 49] !== M) {
      let y = !M || !n.data[t - 49] ? o : b;
      (y.moveTo(l, f), y.lineTo(l + 8, f));
    }
  }
  for (let t = 0; t < 1225; t++) {
    let M = function (Z, y) {
      ((e.fillStyle = Z), e.fill(new Path2D(y)));
    };
    var w = M;
    if (!n.data[t]) continue;
    const a = n.relief[t] & 7,
      d = (t % 49) * 8 + 4,
      l = Math.floor(t / 49) * 8 + 4,
      f = (Math.imul(t + 17, 16807) >>> 2) % 13;
    (a === 4 &&
      ((e.fillStyle = "#6fceda"),
      e.fillRect(d - 4, l - 4, 8, 8),
      (e.fillStyle = "#b1e8ee"),
      e.fillRect(d - 2, l - 1, 5, 1.5)),
      !(f > 2 || (a !== 2 && a !== 3)) &&
        (e.save(),
        e.translate(d, l),
        e.scale(0.85 + f * 0.16, 0.85 + f * 0.16),
        a === 3
          ? (M("#362d3adb", "M-15 7L-5 -5 0 -12 6 -6 14 7Z"),
            M("#efcb8e", "M-11 5L0 -9 0 -2 -4 2Z"),
            M("#fff6e3", "M-8 0L0 -10 7 -2 2 -4 0 0 -3 -3Z"))
          : (M("#183a37", "M-9 5L-5 -2 -7 -2 0 -13 7 -2 5 -2 9 5 2 6 1 10 -2 10 -2 6Z"),
            M(p === 3 ? "#dbede8" : "#97b972", "M-5 -3L0 -10 0 -4 -5 2 -1 -3Z")),
        e.restore()));
  }
  for (let t of [o, b])
    for (let [a, d] of [
      ["#112530", 6],
      [t === o ? "#9dedde" : "#f9e5bb", 2.6],
    ])
      ((e.strokeStyle = a), (e.lineWidth = d), e.stroke(t));
  let c = n.changes.slice().reverse();
  for (let t of c) {
    const a = t.a * 8 + 4,
      d = t.b * 8 + 4;
    (e.save(),
      e.translate(a, d),
      e.beginPath(),
      e.arc(0, 0, 8, 0, Math.PI * 2),
      (e.fillStyle = t.actor === L ? "#ffcc65" : "#7df3e2"),
      (e.strokeStyle = "#0c202f"),
      (e.lineWidth = 5),
      e.stroke(),
      e.fill(),
      h("showArmies").checked &&
        [1, r.w].includes(Math.abs(t.to - t.from)) &&
        (e.rotate(Math.atan2(Math.floor(t.to / r.w) - Math.floor(t.from / r.w), (t.to % r.w) - (t.from % r.w))),
        (e.fillStyle = "#0c202f"),
        e.fill(new Path2D("M-3 -5L5 0 -3 5Z"))),
      e.restore());
  }
  const g = n.changes[0];
  (e.beginPath(),
    e.arc(8 * g.a + 4, 8 * g.b + 4, 16, 0, Math.PI * 2),
    (e.lineWidth = 5),
    (e.strokeStyle = "#11202d"),
    e.stroke(),
    (e.lineWidth = 2.6),
    (e.strokeStyle = "#fffbd9"),
    e.stroke(),
    e.restore());
}
function sky87(n) {
  const e = yn(n, !0);
  return (h("nightAtlas").checked && e.lighting(!0), e.paint(0), e);
}
function refresh87() {
  const n = h("atlasNearby"),
    e = strip87,
    t = n._first,
    s = h("wire"),
    i =
      t &&
      !n.hidden &&
      !t.dormant &&
      h("focusPortrait").checked &&
      innerHeight >= 541 &&
      innerWidth >= 310 &&
      !document.body.classList.contains("headline-only"),
    l = i
      ? [
          t.cell,
          t.localName || t.name,
          r.tick % 4,
          r.owner[t.cell],
          r.fort[t.cell],
          !!r.supply[t.cell],
          h("nightAtlas").checked,
          h("showArmies").checked,
        ].join("|")
      : "";
  (e.key === l && e.place === t) ||
    (clearTimeout(e.timer),
    (e.key = l),
    (!i || e.place !== t) && ((e.hidden = !0), (e.views = null), e.replaceChildren()),
    (e.place = t),
    i &&
      (e.timer = setTimeout(() => {
        if (t.dormant || n._first !== t || !r.cities.includes(t)) {
          e.key = null;
          return;
        }
        const c = pt(r, t),
          y = h("nightAtlas").checked,
          p = Qe.district85(r, t.cell, !1, y);
        (e.replaceChildren(), (e.views = []));
        function d(m, o, u) {
          const a = document.createElement("button"),
            f = document.createElement("span");
          ((a.type = "button"),
            (a.title = "Visit " + c.name + (u ? " · " + o : "")),
            a.setAttribute("aria-label", a.title),
            (f.textContent = o),
            (o.length >= 14 || o.split(" ").some((k) => k.length > 9)) && (a.dataset.long = "1"),
            a.append(m.canvas, f),
            (a.onclick = () => {
              s.dataset.state !== "explore" ||
                t !== n._first ||
                n.hidden ||
                t.dormant ||
                !r.cities.includes(t) ||
                (dt(t), u && h("closeup").querySelector(u)?.click());
            }),
            e.append(a),
            e.views.push(m),
            m.paint(0));
        }
        (d(sky87(t), c.name),
          c.monumentName && d(Ga(c, !0), c.monumentName, ".monument-open"),
          d(p, p.name, ".outskirts"),
          e.hidden &&
            ze() &&
            e.animate &&
            e.animate(
              [
                { opacity: 0.25, transform: "translateY(4px)" },
                { opacity: 1, transform: "none" },
              ],
              { duration: 195, easing: "ease-out" },
            ),
          (e.hidden = !1));
      }, 110)));
}
function paint87(n) {
  breathe88(n);
  const e = strip87;
  if (
    e.views &&
    !e.hidden &&
    h("wire").dataset.state === "explore" &&
    n - (e.prev || 0) > 100 &&
    ze() &&
    !document.hidden &&
    e.offsetWidth &&
    !document.querySelector("dialog[open]")
  ) {
    ((e.time = (e.time || 0) + Math.min(140, n - (e.prev || n)) * 0.001), (e.prev = n));
    for (const t of e.views) t.paint(e.time);
  }
}
const compass87 = document.createElement("div");
((compass87.id = "nearPoint87"), h("motions").after(compass87));
function point87(n) {
  const e = h("atlasNearby"),
    t = e._first,
    s = t && !e.hidden && n.find((l) => l.at === t.cell);
  if (((compass87.hidden = !s), !s)) return;
  let i = Math.max(14, Math.min(42, s.r + 2));
  compass87.style.cssText =
    "width:" + i * 2 + "px;height:" + i * 2 + "px;transform:translate3d(" + (s.x - i) + "px," + (s.y - i) + "px,0)";
}
const kn = new Set();
Me.addEventListener("pointerdown", (e) => kn.add(e.pointerId), !0);
for (const e of ["pointerup", "pointercancel"]) window.addEventListener(e, (t) => kn.delete(t.pointerId), !0);
(window.addEventListener("blur", () => kn.clear()), document.addEventListener("visibilitychange", () => kn.clear()));
function _r(e, t, a, n) {
  const l = yn(e),
    o = Me.querySelector(".scene-head"),
    d = o.querySelector(".scene-plate"),
    y = v("div", void 0, "town-land"),
    k = v("div", void 0, "town-caption");
  (t.n && k.append(At(t.n)), k.append(v("strong", t.name), v("small", t.kind + " · " + (t.n?.name || "Unclaimed"))));
  const u = v("div", void 0, "town-pan");
  if (document.getElementById("nightAtlas").checked) l.lighting(true);
  (u.append(l.canvas), y.append(u, k), o.prepend(y));
  let g = !1,
    f = 0.5,
    i = null;
  function b() {
    const E = Math.max(0, u.clientWidth - u.parentElement.clientWidth);
    u.style.left = -E * f + "px";
  }
  const A = ge("Full view", () => Or(e), "town-lens");
  A.title = "Open full panorama";
  function M(E) {
    ((g = E),
      (f = 0.5),
      y.classList.toggle("magnified", g),
      (A.textContent = "Full view"),
      (A.title = "Open full panorama"),
      _?.view === l && _.tour && (_.tour.enlarged = g),
      b(),
      (be = !0));
  }
  (y.append(A),
    u.addEventListener("pointerdown", (E) => {
      !E.isPrimary ||
        E.button !== 0 ||
        ((i = { id: E.pointerId, x: E.clientX, f, moved: !1 }), u.setPointerCapture(E.pointerId));
    }),
    u.addEventListener("pointermove", (E) => {
      if (i?.id !== E.pointerId) return;
      const T = E.clientX - i.x;
      (Math.abs(T) > 5 && (i.moved = !0),
        g && i.moved && ((f = Math.max(0, Math.min(1, i.f - T / Math.max(1, u.clientWidth - y.clientWidth)))), b()));
    }),
    (u.onlostpointercapture = u.onpointercancel =
      () => {
        i = null;
      }),
    (u.onpointerup = (E) => {
      i?.id === E.pointerId && (i.moved || M(!g), (i = null));
    }),
    (A.onkeydown = (E) => {
      !g ||
        !["ArrowLeft", "ArrowRight"].includes(E.key) ||
        (E.preventDefault(),
        E.stopPropagation(),
        (f = Math.max(0, Math.min(1, f + (E.key === "ArrowLeft" ? -0.18 : 0.18)))),
        b());
    }),
    (l.align = b),
    n?.enlarged && M(!0),
    (_.view = l),
    (_.tour = n),
    (_.trail = a),
    (_.placeTime = 0),
    (_.viewTime = 0));
  const P = n?.atlas ? [] : qn(e);
  if (P.length) {
    let E = function () {
      const L = _.tour;
      ((T.textContent = L ? "Stop · " + (L.index + 1) + "/" + L.route.length : "Tour ›"),
        T.setAttribute("aria-pressed", String(!!L)),
        (T.title = L ? "Stop visiting towns" : "Visit up to seven nearby towns"));
    };
    const T = ge(
      "",
      () => {
        if (_?.city === e) {
          if (_.tour) _.tour = null;
          else {
            ((_.manual = !1), Me.querySelector(".return-focus")?.remove(), (be = !0));
            const L = [e],
              p = new Set(L);
            let q = P[0];
            for (; q && L.length < 7;) (L.push(q), p.add(q), (q = qn(q).find((S) => !p.has(S))));
            _.tour = { route: L, index: 0, elapsed: 0, enlarged: g };
          }
          E();
        }
      },
      "town-tour",
    );
    (E(), y.append(T));
  }
  const s = v("div", void 0, "town-ribbon");
  if ((s.append(v("small", l.label + "  ·  " + jn[r.tick % 4])), t.monumentName && h("focusPortrait").checked)) {
    let E = function () {
      ((L.textContent = t.monumentName + (T.landmark ? "  ‹" : "  ›")),
        L.setAttribute("aria-pressed", String(T.landmark)),
        (L.title = T.landmark ? "Show district plan" : "See " + t.monumentName),
        L.setAttribute("aria-label", L.title));
    };
    const T = _;
    T.landmark = !!n?.atlas && (n.atlas.mode === "Landmarks" || !!n.atlas.stops102);
    const L = ge(
      "",
      () => {
        _ === T &&
          ((T.landmark = !T.landmark),
          (T.manual = !1),
          n?.atlas ? ((n.paused = !0), n.sync()) : T.tour && y.querySelector(".town-tour")?.click(),
          Me.querySelector(".return-focus")?.remove(),
          E(),
          (be = !0));
      },
      "town-ribbon monument-open",
    );
    (E(), y.append(L));
  } else y.append(s);
  if (h("focusPortrait").checked) {
    let o = function (u, i) {
      a === _ &&
        (a.landmark && y.querySelector(".monument-open")?.click(),
        (a.rural = u ? (i ? i() : Qe.district85(r, d.cell)) : null),
        (a.planZoom = u),
        (a.manual = !1),
        (i || !l?.atlas || l.atlas.mode !== "Districts") &&
          (l?.atlas ? ((l.paused = !0), l.sync?.()) : a.tour && y.querySelector(".town-tour")?.click()),
        Me.querySelector(".return-focus")?.remove(),
        s(),
        (be = !0));
    };
    var open = o;
    const a = _,
      d = e,
      l = n,
      m = Qe.district85(r, d.cell, !0),
      c = document.createElement("button");
    ((c.className = "outskirts"), (c.type = "button"));
    const s = () => {
      const u = !!a.rural && !a.landmark;
      ((c.textContent = u ? "Town plan" : m + " ›"),
        c.setAttribute("aria-pressed", String(u)),
        c.setAttribute("aria-label", (u ? "Return to town plan" : "Visit " + m) + " · " + t.name));
    };
    ((c.onclick = () => {
      (l?.atlas && ((l.paused = !0), l.sync?.()), o(!a.rural || a.landmark));
    }),
      (a.district = o),
      y.querySelector(".monument-open")?.addEventListener("click", () => {
        ((a.rural = null), (a.planZoom = !1), s());
      }),
      y.append(c),
      s(),
      l?.atlas?.mode === "Districts" && o(!0));
  }
  visit89(y, e, t);
}
document.addEventListener("visibilitychange", () => {
  _?.view && (_.viewTime = 0);
});
function Or(e) {
  if (_?.city !== e || !h("artTowns").checked) return;
  const t = r,
    a = _;
  let n = e,
    l = a.trail.slice(),
    o = document.getElementById("nightAtlas").checked,
    d = 0,
    y,
    k,
    u = [],
    g = a.placeTime * 0.001,
    f = 0,
    i = !0,
    b = 0.5,
    A = -1;
  wt("Town panorama", (M, P) => {
    (P.classList.add("vista"), (M.className = "vista-body"), P.querySelector("header").remove());
    const s = ge("Back", () => P.close(), "vista-back"),
      E = v("div", void 0, "vista-title"),
      T = v("div", void 0, "vista-head"),
      L = v("div", void 0, "vista-strip"),
      p = v("div", void 0, "vista-panel"),
      q = v("div", void 0, "vista-row"),
      S = ge(
        "",
        () => {
          ((o = !o), y.lighting(o), G(), (cache95 = null), w(d));
        },
        "vista-shade",
      );
    (T.append(s, E, S), M.append(T, p, q, L));
    const B = v("div", void 0, "vista-tools"),
      ae = ge(
        "",
        () => {
          i ? Y() : ((i = !0), (A = g - 2), (b = 0.5), X(), H());
        },
        "vista-glide",
      ),
      R = ge(
        "",
        () => {
          !u.length || a !== _ || t !== r || (P.close(), gt(u[0], u));
        },
        "vista-history",
      );
    (B.append(ae, R), p.after(B));
    function H() {
      ((ae.hidden = !!d || !ze() || p.scrollWidth <= p.clientWidth + 1),
        (ae.textContent = i ? "Hold view" : "Pan slowly"),
        (R.hidden = !u.length),
        (R.textContent = "Watch " + u.length + (u.length === 1 ? " event" : " events") + " ›"));
    }
    function G() {
      ((S.textContent = o ? "Daylight" : "Nightfall"),
        S.setAttribute("aria-label", o ? "Show daylight" : "Show nightfall"),
        (P.dataset.night = String(o)));
    }
    function X() {
      const F = Math.max(0, p.scrollWidth - p.clientWidth);
      (H(), d || (p.scrollLeft = Math.round(F * b)));
    }
    function Y() {
      ((i = !1), H());
    }
    (p.addEventListener("pointerdown", Y),
      p.addEventListener("wheel", Y, { passive: !0 }),
      (p.onscroll = () => {
        !i && !d && p.scrollWidth > p.clientWidth && (b = p.scrollLeft / (p.scrollWidth - p.clientWidth));
      }));
    let x;
    ((p.onpointerdown = (F) => {
      F.pointerType !== "mouse" || F.button || (p.setPointerCapture(F.pointerId), (x = [F.clientX, p.scrollLeft]));
    }),
      (p.onpointermove = (F) => {
        x && (p.scrollLeft = x[1] + x[0] - F.clientX);
      }),
      (p.onlostpointercapture = p.onpointercancel =
        () => {
          x = null;
        }),
      P.addEventListener("keydown", (F) => {
        !d &&
          ["ArrowLeft", "ArrowRight"].includes(F.key) &&
          (F.preventDefault(), Y(), (p.scrollLeft += F.key === "ArrowLeft" ? -78 : 78));
      }));
    let cache95 = null;
    function w(F) {
      d = F;
      const ue = pt(t, n);
      ((k = (cache95 ??= gallery95(q, (j) =>
        j === 1
          ? evening95(Qo(n), o)
          : j === 0
            ? y
            : j === 2 && ue.monumentName
              ? Ga(ue, false, o)
              : Qe.district85(t, n.cell, false, o),
      ))[d]),
        (p.dataset.view = String(F)),
        p.replaceChildren(k.canvas),
        k.paint(g),
        y.canvas.classList.toggle("vista-under", !!d),
        d && p.prepend(y.canvas));
      for (let fe = 0; fe < q.children.length; fe++) q.children[fe].setAttribute("aria-pressed", String(F === fe));
      (p.setAttribute("aria-label", q.children[F].textContent + " · " + ue.name),
        ze() && p.animate([{ opacity: 0.55 }, { opacity: 1 }], { duration: 300 }),
        X());
    }
    function c(F) {
      if (t !== r || !t.cities.includes(F) || F.dormant) return;
      n !== F && ((l = F === l.at(-1) ? l.slice(0, -1) : [...l.slice(-15), n]), (n = F));
      const ue = pt(t, F);
      ((y = yn(F, !1, !1, t.tick, !1, !0)),
        o && y.lighting(!0),
        E.replaceChildren(),
        ue.n?.flag && E.append(At(ue.n)),
        E.append(v("strong", ue.name), v("small", ue.kind + " · " + (ue.n?.name || "Unclaimed"))),
        s.setAttribute("aria-label", "Return to " + ue.name + " on map"),
        G(),
        (b = 0.5),
        (i = !0),
        (A = g),
        q.replaceChildren(ge("Panorama", () => w(0))),
        h("focusPortrait").checked &&
          (q.append(ge("Town plan", () => w(1))),
          ue.monumentName && q.append(ge(ue.monumentName, () => w(2))),
          q.append(ge(Qe.district85(t, n.cell, true), () => w(ue.monumentName ? 3 : 2)))),
        (u = []));
      for (let O = t.events.length - 1; O >= 0 && u.length < 32; O--) {
        const N = t.events[O];
        N.id === O + 1 && N.tick <= t.tick && It(N) === F.cell && N.kind !== "intent" && u.push(N.id);
      }
      ((cache95 = null), w(0), L.replaceChildren(), (L.scrollLeft = 0));
      const fe = l.at(-1),
        ie = qn(F).filter((O) => O !== fe);
      fe && ie.unshift(fe);
      for (const O of ie.slice(0, 10)) {
        const N = pt(t, O),
          D = ge("", () => c(O));
        (D.append(ht(N.index), v("small", O === fe ? "Return" : N.kind), v("b", N.name)), L.append(D));
      }
    }
    L.onwheel = (F) => {
      Math.abs(F.deltaY) > Math.abs(F.deltaX) && (F.preventDefault(), (L.scrollLeft += F.deltaY));
    };
    const m = new ResizeObserver(X),
      I = (F) => {
        P.open && (F.stopImmediatePropagation(), F.preventDefault(), P.close());
      };
    (window.addEventListener("atlas-android-back", I, !0),
      P.addEventListener("close", () => {
        (m.disconnect(),
          window.removeEventListener("atlas-android-back", I, !0),
          t === r && a === _ && n !== e && t.cities.includes(n) && !n.dormant && dt(n, l));
      }));
    let W = ze();
    function $(F) {
      if (P.open) {
        if (r !== t || a !== _) {
          P.close();
          return;
        }
        if (
          (W !== ze() && ((W = ze()), H()),
          !document.hidden && W && F - f > 40 && ((g += Math.min(0.12, (F - f) * 0.001)), (f = F), k.paint(g), !d && i))
        ) {
          const ue = Math.max(0, g - A - 1.3);
          ((b = 0.5 + 0.409 * Math.sin(ue * 0.145) * Math.min(1, ue / 2)), X());
        }
        requestAnimationFrame($);
      }
    }
    (c(e),
      m.observe(p),
      requestAnimationFrame(() => {
        (X(), $(performance.now()));
      }));
  });
}
function Zr(e) {
  (Qr(e),
    !_ &&
      je &&
      it._art &&
      !it.hidden &&
      ze() &&
      e - (it._last || 0) > 80 &&
      !document.hidden &&
      !de.page &&
      ["moving", "live"].includes(h("wire").dataset.state) &&
      et?.e.id === it._id &&
      it.offsetWidth &&
      ((it._last = e), it._art.paint(hn)));
  paint87(e);
  const t = _;
  if (!t?.view || (t.viewTime && e <= t.viewTime)) return;
  const a = t.viewTime ? Math.max(0, e - t.viewTime) : 0,
    n = Math.min(140, a);
  if (
    ((t.viewTime = e),
    document.hidden || de.page || document.body.classList.contains("clean") || document.querySelector("dialog[open]"))
  )
    return;
  ze() && ((t.placeTime += n), e - (t.lastPaint || 0) > 44 && (t.view.paint(t.placeTime / 1e3), (t.lastPaint = e)));
  const l = t.tour;
  if (l) {
    if (l.atlas) {
      if ((t.manual && !l.paused && ((l.paused = !0), l.sync()), l.paused || kn.size)) return;
      ((l.elapsed += a),
        l.elapsed >= 6200 &&
          ((l.elapsed = 0),
          l.index + 1 === l.route.length ? ((l.paused = !0), l.sync()) : dt(l.route[++l.index], [], l)));
      return;
    }
    if (t.manual) {
      t.tour = null;
      const o = Me.querySelector(".town-tour");
      o && ((o.textContent = "Tour ›"), (o.title = "Visit nearby towns"), o.setAttribute("aria-pressed", "false"));
      return;
    }
    if (!kn.size && ((l.elapsed += n), l.elapsed >= 5100)) {
      const o = l.route[++l.index];
      ((l.elapsed = 0),
        o &&
          r.cities.includes(o) &&
          !o.dormant &&
          dt(o, [...t.trail.slice(-15), t.city], l.index + 1 < l.route.length ? l : null));
    }
  }
}
new ResizeObserver(() => {
  if (!Me.hidden) {
    _?.view?.align?.();
    const e = Me.offsetHeight + 12 + "px";
    Me.parentElement.style.getPropertyValue("--townLift") !== e &&
      (Me.parentElement.style.setProperty("--townLift", e), (be = !0));
  }
}).observe(Me);
function dt(e, t = [], a = null) {
  if (!e || e.dormant) return;
  const n = e.cell,
    l = pt(r, e),
    o = l.n,
    d = Nt({ cell: n, kind: "founding", actors: o ? [o.id] : [] });
  d.route = r.historyBook?.journeys?.findLast((R) => R.origin === e.id || R.host === e.id)?.path;
  const y = r.events,
    k = [];
  for (let R = y.length - 1; R >= 0 && k.length < 32; R--) {
    const H = y[R];
    H.id === R + 1 && H.tick <= r.tick && It(H) === n && H.kind !== "intent" && k.push(H.id);
  }
  _ = { m: d, city: e };
  const u = [];
  (k.length
    ? u.push(ge("Watch " + k.length + (k.length === 1 ? " event" : " events"), () => gt(k[0], k), "primary"))
    : a?.atlas
      ? u.push(ge("Stay here", () => dt(e), "primary"))
      : u.push(ge("Next town", () => Hr(e, t), "primary")),
    u.push(
      ge("City details", () => {
        (mt(), Cn(e.id));
      }),
    ),
    o &&
      u.push(
        ge("Nation", () => {
          (mt(!1), (Ze = o.id), (Ye = n), de.show("nation"));
        }),
      ),
    u.splice(
      1,
      0,
      ge("Follow", () => ga({ kind: "site", id: n }), "lock-site"),
    ),
    Da(d, u, l.name, l.kind + " · " + (o?.name || "Unclaimed")));
  const g = oa(r, n);
  (g && Me.style.setProperty("--city-view", 'url("' + g.image + '")'),
    (Me.dataset.mode = "city"),
    h("artTowns").checked && _r(e, l, t, a));
  const f = r.historyBook?.journeys?.filter((R) => R.origin === e.id || R.host === e.id) || [],
    i = v("div", void 0, "locality"),
    b = Pr(e);
  if (b && !f.length) {
    const R = ge("Front ›", () => pn(...b), "near-clash");
    ((R.title = "Nearest battle line · " + Ae(b[0].a).name + " and " + Ae(b[0].b).name), i.append(R));
  }
  if (
    (i.append(v("small", l.province && l.province !== l.n?.name ? l.province : Yt[r.terrain[n]] || "Land")), f.length)
  ) {
    const R = f.at(-1),
      H = ge("Journey ›", () => gt(R.source));
    i.append(H);
  }
  Me.querySelector(".scene-copy").append(i);
  const A = v("div", void 0, "scene-meter"),
    M = v("i"),
    P = v("span"),
    s = Math.round((r.supply[n] * 100) / 255);
  if (
    ((M.style.width = s + "%"),
    P.append(M),
    A.append(P, v("b", s + "% supply")),
    Me.querySelector(".scene-copy").append(A),
    (Vt.hidden = !0),
    a?.atlas)
  ) {
    let R = function (c) {
        ((a.index = (a.index + c + a.route.length) % a.route.length), (a.elapsed = 0), dt(a.route[a.index], [], a));
      },
      H = function () {
        x.textContent = (a.paused ? "Play" : "Pause") + " · " + (a.index + 1) + "/" + a.route.length;
      };
    const G = v("div", void 0, "folio-route"),
      X = Oe("‹", () => R(-1)),
      Y = Oe("›", () => R(1));
    (X.setAttribute("aria-label", "Previous stop"), Y.setAttribute("aria-label", "Next stop"));
    const x = ge(
      "",
      () => {
        (_.manual && ((_.manual = !1), Me.querySelector(".return-focus")?.remove(), (be = !0)),
          (a.paused = !a.paused),
          (a.elapsed = 0),
          (_.viewTime = 0),
          H());
      },
      "route-toggle",
    );
    ((a.sync = H), H());
    const w = ge(
      "Places",
      () => {
        (mt(!1), Cn(null, a.atlas));
      },
      "route-back",
    );
    (a.route.length === 1 ? G.append(w) : G.append(X, x, Y, w), Me.append(G));
    return;
  }
  if (k.length) {
    const R = v("div", void 0, "town-years");
    (R.setAttribute("role", "group"), R.setAttribute("aria-label", "Events in " + l.name));
    for (const H of k.slice(0, 12)) {
      const G = r.events[H - 1],
        X = Nt(G),
        Y = ge("", () => gt(H, k), "town-moment");
      plate89(Y, X);
      Y.style.setProperty("--tint", X.color);
      const x = X.a && X.b ? [X.a.name, X.b.name].join(" · ") : X.a?.name || l.name;
      (Y.append(v("small", "Y" + (1 + Math.floor(G.tick / 4)) + " · " + X.label), v("b", x)),
        (Y.title = G.text),
        Y.setAttribute("aria-label", ct(G.tick) + " · " + G.text),
        R.append(Y));
    }
    Me.append(R);
  }
  const E = Me.querySelector(".town-years"),
    T = qn(e),
    L = t.at(-1);
  if (!T.length) return;
  const p = v("div", void 0, "town-years town-road");
  (p.setAttribute("role", "group"), p.setAttribute("aria-label", "Visit nearby towns"));
  const q = L && T.includes(L) ? [L, ...T.filter((R) => R !== L)] : T;
  for (const R of q.slice(0, 9)) {
    const H = pt(r, R),
      G = R === L,
      X = Go(R, n),
      Y = Math.floor(R.cell / r.w) - Math.floor(n / r.w),
      x = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"][(Math.round((Math.atan2(Y, X) * 4) / Math.PI) + 8) % 8],
      w = G ? "Back" : x + " · " + H.kind,
      c = ge("", () => dt(R, G ? t.slice(0, -1) : [...t.slice(-15), e]), "town-stop");
    (c.style.setProperty("--tile", G ? "#f0c275" : "#7bdcc6"),
      (c.title = w + " · " + H.name + (H.n ? " · " + H.n.name : "")),
      c.setAttribute("aria-label", c.title),
      c.append(ht(H.index), v("small", w), v("b", H.name)),
      p.append(c));
  }
  p.onwheel = (R) => {
    Math.abs(R.deltaY) > Math.abs(R.deltaX) &&
      p.scrollWidth > p.clientWidth &&
      (R.preventDefault(), (p.scrollLeft += R.deltaY * (R.deltaMode ? 32 : 1)));
  };
  const S = ge("", () => ae(!B), "town-switch");
  let B = !1;
  function ae(R) {
    ((B = R), E && (E.hidden = R), (p.hidden = !R), (S.textContent = R ? "History ›" : "Nearby ›"), (be = !0));
  }
  (E && i.append(S), Me.append(p), ae(!E || t.length > 0));
}
function Go(e, t) {
  let a = (e.cell % r.w) - (t % r.w);
  return (r.wrapX && Math.abs(a) > r.w / 2 && (a -= Math.sign(a) * r.w), a);
}
function qn(e) {
  const t = Math.floor(e.cell / r.w),
    a = (n) => Math.hypot(Go(n, e.cell), Math.floor(n.cell / r.w) - t);
  return r.cities.filter((n) => n !== e && !n.dormant).sort((n, l) => a(n) - a(l));
}
function Hr(e, t) {
  const a = qn(e),
    n = a.find((l) => !t.includes(l)) || a[0];
  n ? dt(n, [...t.slice(-15), e]) : (mt(), Cn(e.id));
}
const wa = new Map(),
  Ua = new WeakMap(); // The event and the clear skyline share one painting and one animation clock.
function vista109(g, view, canvas, left, width, small, night, war, year, t) {
  const clear = canvas.dataset.view109 === "town";
  if (!small && view.stamp109 !== t) {
    view.paint(t);
    view.stamp109 = t;
  }
  const phase = (1 - Math.cos(t * 0.46)) * 0.5,
    zoom = clear ? 1.104 + 0.027 * phase : 1.004 + 0.024 * phase;
  g.save();
  const w = width * zoom,
    h = 150 * zoom;
  const shift = (clear ? 14 : 0.6) * Math.sin(t * 0.49);
  g.drawImage(view.canvas, 198 - w / 2 + shift, 0, w, h);
  const edge = g.createLinearGradient(left, 0, left + width, 0);
  edge.addColorStop(0, "#08112b7d");
  edge.addColorStop(0.22, "#1a244100");
  edge.addColorStop(0.78, "#1a244100");
  edge.addColorStop(1, "#08112b7d");
  g.fillStyle = edge;
  g.fillRect(left, 0, width, 150);
  if (!clear) {
    const shade = g.createLinearGradient(0, 0, 0, 150);
    shade.addColorStop(0, war && !night ? "#85243960" : "#13203a18");
    shade.addColorStop(0.45, "#25182200");
    shade.addColorStop(0.82, "#12102659");
    shade.addColorStop(1, "#100c20c2");
    g.fillStyle = shade;
    g.fillRect(left, 0, width, 150);
  }
  if (!small) {
    if (year % 4 === 3 && view.label !== "Desert" && document.getElementById("artSeasons")?.checked) {
      g.fillStyle = "#fffef2c7";
      for (let i = 0; i < 40; i++) {
        let x = left + ((i * 47) % width) + 6 * Math.cos(i + t * 1.6),
          y = (i * 71 + t * (10 + (i % 7))) % 153;
        g.beginPath();
        g.arc(x, y, 0.55 + (i % 4) * 0.26, 0, 7);
        g.fill();
      }
    } else if (!night) {
      g.lineWidth = 1.2;
      g.strokeStyle = "#202234";
      for (let i = 0; i < 4; i++) {
        let x = left - 30 + ((year * 13 + 74 + t * 12) % (width + 60)) - 8 * i,
          y = 21 + 4 * Math.sin(t * 0.7) + (i % 2) * 4 - i * 2,
          a = 2.5 * Math.sin(5 * t + i);
        g.beginPath();
        g.moveTo(x - 4, y + a);
        g.lineTo(x, y + 1);
        g.lineTo(x + 4, y + a);
        g.stroke();
      }
    }
  }
  g.restore();
  return clear;
}
function action109(g, t, mini, mounted, fort, armies, flag, guard, knight, keep) {
  const span = mini ? 78 : 127;
  g.save();
  if (armies) {
    for (let side = 0; side < 2; side++) {
      let sign = side ? 1 : -1;
      for (let i = 0; i < (mini ? 5 : 8); i++) {
        let x = 198 + sign * (span + 13 + i * 19 + Math.sin(t * 1.3 + i) * 2);
        guard(side, x, 120 + i * 2, 0.39 + i * 0.032, t, i);
      }
    }
  }
  flag(0, 198 - span, 38, 1, t);
  flag(1, 198 + span, 38, 1, t);
  if (armies) {
    if (fort) {
      g.save();
      g.translate(198, 146);
      g.scale(0.53, 0.53);
      g.translate(-198, -146);
      keep(t);
      g.restore();
    }
    const p = Math.pow((1 + Math.cos(2.2 * t)) * 0.5, 3);
    if (mounted) knight(149 + p * 12, 145, 0.72, t);
    for (let side = mounted ? 1 : 0; side < 2; side++) {
      guard(
        side,
        198 + (side ? 1 : -1) * (fort ? 64 : 50 - 13 * p),
        145,
        mini ? 0.66 : 0.77,
        t,
        side,
        fort || mounted ? -1 : p,
      );
    }
    for (let i = 0; i < 19; i++) {
      const u = (i / 19 + t * 0.24) % 1;
      g.fillStyle = "rgba(255,194,78," + Math.sin(Math.PI * u) * 0.89 + ")";
      g.beginPath();
      g.arc(10 + ((i * 139) % 370) + Math.sin(t + i) * 5, 150 - u * 58, 0.9 + (i % 3) * 0.5, 0, 7);
      g.fill();
    }
  }
  g.restore();
}
function toggle109(box, scene, city) {
  const c = scene.canvas;
  if (!c.switch109) return;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "lens109";
  const words = document.createElement("span");
  b.innerHTML =
    '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M2 20h20M4 19V9l3-5 3 5v10m0-6h4m0 6V8l3-5 3 5v11M4 10h6m4-1h6M7 13v3m10-4v3"/></svg>';
  b.append(words);
  function label() {
    const clear = c.dataset.view109 === "town";
    b.setAttribute("aria-pressed", String(clear));
    b.setAttribute("aria-label", clear ? "Show event at " + city : "View skyline of " + city);
    words.textContent = clear ? "Event" : "Skyline";
  }
  b.onclick = () => {
    const motion =
      document.getElementById("showMotion")?.checked && !matchMedia("(prefers-reduced-motion:reduce)").matches;
    if (motion && c.animate) {
      const old = c.cloneNode(false);
      old.getContext("2d").drawImage(c, 0, 0);
      old.className = "fade109";
      old.setAttribute("aria-hidden", "true");
      box.querySelector(".fade109")?.remove();
      box.append(old);
      const fade = old.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 320,
        easing: "ease-out",
        fill: "forwards",
      });
      fade.onfinish = fade.oncancel = () => old.remove();
    }
    c.switch109();
    label();
  };
  label();
  box.append(b);
}
function nn(e, t = !1) {
  const { e: a, place: n, a: l, b: o } = e,
    d = a.kind,
    y = a.tick || 0,
    k = ["war", "revolt", "capture", "liberation", "separatists", "siege", "challenge", "independence"].includes(d),
    u = [
      "peace",
      "coalition",
      "alliance",
      "accord",
      "marriage",
      "petition",
      "renewal",
      "standdown",
      "ballot",
      "counter",
      "marketpact",
      "protectorate",
    ].includes(d),
    g = ["core", "aid", "provisions", "supply"].includes(d),
    f = ["restoration", "return", "founding", "city"].includes(d),
    i = ["refusal", "lapse", "veto", "kinrefusal", "dissolution", "charterno", "tradeend"].includes(d),
    b = ["subsidy", "trade", "exchange", "kinaid", "indemnity"].includes(d),
    A = ["succession", "heir", "formation", "reform", "royal", "victory", "legacy", "coronation"].includes(d),
    M = ["landing", "fleet", "mooring", "embassy"].includes(d),
    P = v("canvas", void 0, "report-print"),
    s = P.getContext("2d"),
    E = t ? 396 : 528,
    T = 150,
    L = t ? 1 : 2,
    p = (396 - E) / 2;
  ((P.width = E * L), (P.height = T * L), P.setAttribute("aria-hidden", "true"));
  const back109 = n && !e.field && !e.portrait ? yn(n, t, !0, y) : null,
    night109 = !!document.getElementById("nightAtlas")?.checked;
  if (back109) {
    if (night109) back109.lighting(true);
    P.dataset.view109 = "event";
    if (!t)
      P.switch109 = () => {
        P.dataset.view109 = P.dataset.view109 === "town" ? "event" : "town";
        Ue(K);
      };
  }
  const q = back109?.canvas || null,
    S = "#271f29",
    B = "#ffc66b",
    ae = "#fff1c1",
    R = (J, oe) => (typeof J?.color == "string" ? J.color : oe),
    H = [R(l, "#b83625"), R(o, "#30768c")],
    { sin: G, cos: X, PI: Y } = Math;
  function x(J, oe, ...ne) {
    (s.beginPath(), s.moveTo(ne[0], ne[1]));
    for (let z = 2; z < ne.length; z += 2) s.lineTo(ne[z], ne[z + 1]);
    ((s.strokeStyle = J), (s.lineWidth = oe), s.stroke());
  }
  function w(J, oe, ne = S, z = 1.6) {
    const le = new Path2D(oe);
    ((s.fillStyle = J), s.fill(le), ne && ((s.strokeStyle = ne), (s.lineWidth = z), s.stroke(le)));
  }
  function c(J, oe, ne, z, le = z, ke = null) {
    (s.beginPath(),
      s.ellipse(oe, ne, z, le, 0, 0, 2 * Y),
      (s.fillStyle = J),
      s.fill(),
      ke && ((s.lineWidth = 1.6), (s.strokeStyle = ke), s.stroke()));
  }
  function m(J, oe, ...ne) {
    const z = s.createLinearGradient(0, J, 0, J + oe);
    return (ne.forEach((le, ke) => z.addColorStop(ke / (ne.length - 1), le)), z);
  }
  function I(J, ...oe) {
    const ne = s.createLinearGradient(-J, 0, J, 0);
    return (oe.forEach((z, le) => ne.addColorStop(le / (oe.length - 1), z)), ne);
  }
  const W = [l, o].map((J) => {
    if (!J?.flag) return;
    const oe = Ln(J.flag);
    let ne = wa.get(oe);
    return (
      ne ||
        (wa.size > 80 && wa.clear(),
        (ne = new Image()),
        wa.set(oe, ne),
        (ne.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(oe))),
      ne
        .decode()
        .then(() => {
          P.isConnected && Ue(K);
        })
        .catch(() => {}),
      ne
    );
  });
  function $(J, oe, ne, z, le) {
    const ke = W[J];
    if (!ke) return;
    const Se = J ? -1 : 1;
    (s.save(),
      s.translate(oe, ne),
      s.scale(z, z),
      x(S, 5, 0, -3, 0, 108),
      x("#e5a74d", 2, -0.4, -3, -0.4, 108),
      c(B, 0, -4, 3.5, 3.5, S));
    const Fe = (xe) => xe * (1 + 4 * G(le * 3 - xe * 5 + J));
    for (let xe = 0; xe < 18; xe++) {
      const He = xe / 18,
        _e = Fe(He),
        se = (xe - (J ? 18 : 0)) * 2.5;
      (ke.naturalWidth
        ? s.drawImage(ke, He * ke.naturalWidth, 0, ke.naturalWidth / 18, ke.naturalHeight, se, _e, 3, 30)
        : ((s.fillStyle = H[J]), s.fillRect(se, _e, 3, 30)),
        (s.fillStyle = "rgba(27,14,29," + (0.14 + 0.13 * G(le * 3 - He * 5 + J)) + ")"),
        s.fillRect(se, _e, 3, 30),
        x(ae, 1, se, _e, se + 2.5, _e),
        x(S, 1.5, se, _e + 30, se + 2.5, _e + 30));
    }
    (x(S, 1.4, 45 * Se, Fe(J ? 0 : 1), 45 * Se, 30 + Fe(J ? 0 : 1)), s.restore());
  }
  const F = d === "war" && y >= 4 && !!o;
  function ue(J, oe, ne, z) {
    const le = G(3.2 * z),
      ke = 0.5 + 0.5 * X(z * 3.2),
      Se = H[0],
      Fe = (a.id + y) % 3,
      xe = ["#b56037", "#c8bbb0", "#674e51"][Fe],
      He = ["#fcae59", "#fff2cd", "#b28a79"][Fe],
      _e = I(16, "#536476", "#f3efcc", "#b3c7cb", "#51495b");
    (s.save(), s.translate(J, oe), s.scale(ne, ne), c("#151420a8", 1, 0, 53, 4));
    function se(lt, Gt, C, V, U, j, Q) {
      (x(S, 10, lt, Gt, C, V, U, j),
        x(Q ? xe : "#54393a", 6, lt, Gt, C, V, U, j),
        Q && x(He, 2, lt + 2, Gt + 1, C + 2, V + 1, U + 2, j),
        x(S, 6, U - 1, j, U + 5, j + 1),
        x(B, 1.5, U - 3, j - 2, U + 2, j - 2));
    }
    (se(-20, -36, -24, -20, -14, -4, !1), se(22, -43, 33, -22, 33, -4, !1), se(-29, -37, -37, -21, -41, -4, !0));
    const Ge = ke * 9;
    (se(22, -40, 43, -27 - Ge, 36 - 8 * ke, -12 - Ge, !0),
      s.translate(0, -ke * 1.8),
      s.save(),
      s.translate(-34, -47),
      s.rotate(le * 0.15),
      w("#382732", "M1 1 Q-23 -9 -24 10 Q-28 25 -37 24 Q-19 30 -15 14 Q-11 6 3 10Z"),
      x("#9c6344", 2, -2, 2, -17, 4, -24, 20),
      s.restore(),
      w(
        xe,
        "M-36 -30 Q-51 -56 -23 -55 L11 -54 Q23 -68 30 -77 L40 -65 Q31 -58 39 -45 Q38 -25 21 -24 L-13 -22 Q-22 -9 -36 -30Z",
      ),
      w("#41263790", "M-37 -38 Q-11 -26 35 -38 L27 -26 -15 -22 -26 -20Z", null),
      w(Se, "M-34 -49 L22 -50 L18 -24 11 -16 3 -23 -5 -15 -13 -23 -21 -17 -28 -26Z"),
      x(B, 2, -31, -46, -26, -27, -21, -21, -13, -27, -5, -19, 3, -27, 11, -20, 16, -26, 18, -44),
      w("#1b192c66", "M-19 -46 L-6 -20 4 -46Z", null),
      s.save(),
      s.translate(0, 1.3 * le),
      s.save(),
      s.translate(-7, -85),
      s.rotate(0.12 * le),
      w(Se, "M0 0 Q-20 -1 -34 12 L-55 17 Q-46 22 -26 21 L-39 27 Q-15 27 2 12Z"),
      x(B, 1.7, -39, 18, -27, 15, -7, 6),
      s.restore(),
      w(_e, "M-12 -79 L-6 -90 7 -89 14 -68 9 -56 -14 -53Z"),
      x(S, 6, -12, -59, 9, -62),
      w("#a88b6c", "M-9 -88 L-7 -104 9 -102 8 -85Z"),
      w(Se, "M3 -104 Q-5 -126 -29 -104 L-19 -106 -26 -99 Q-14 -107 0 -98Z"),
      w(_e, "M-10 -93 Q-14 -109 1 -109 Q11 -109 12 -99 L15 -94 10 -92 8 -84 1 -87 -8 -85Z"),
      x(B, 2, 0, -108, 1, -98, 12, -98),
      x(S, 3, 1, -95, 11, -95),
      x(S, 14, -6, -56, 11, -47, 4, -27),
      x("#c7cdd2", 9, -6, -56, 11, -47, 4, -27),
      x(S, 6, 4, -28, 11, -26),
      c(B, 11, -47, 5, 5, S),
      x(S, 9, 7, -82, 13, -70, 24, -73),
      x("#ccc7b3", 5, 7, -82, 13, -70, 24, -73),
      s.restore(),
      s.save(),
      s.translate(29, -66),
      s.rotate(0.07 * le),
      w("#372330", "M13 -12 Q-6 -22 -15 -8 L-23 2 -13 0 -18 10 -7 5Z"),
      w(xe, "M-11 9 L1 -12 1 -24 8 -16 15 -20 14 -11 31 5 Q33 16 22 14 L8 6 1 11 -2 22"),
      w(He, "M3 -11 L12 -10 28 5 22 6 10 -3Z", null),
      x(S, 4, 2, -12, 13, 8, 23, 0),
      x(B, 1.8, 2, -12, 13, 8, 23, 0),
      c(S, 11, -5, 2.6),
      c(ae, 11.5, -6, 1),
      c(S, 27, 8, 1.6),
      s.restore(),
      s.beginPath(),
      s.moveTo(46, -56),
      s.quadraticCurveTo(29, -46 + le, 19, -73),
      (s.strokeStyle = S),
      (s.lineWidth = 2),
      s.stroke(),
      w(Se, "M-23 -79 Q-13 -86 1 -80 L1 -64 -9 -51 Q-25 -58 -23 -79Z"),
      x(B, 2, -19, -76, -12, -79, -2, -77, -2, -66, -10, -55, -18, -64, -19, -76),
      w(ae, "M-11 -75 L-8 -70 -4 -68 -9 -66 -11 -60 -13 -66 -17 -68 -13 -70Z", null),
      s.restore());
  }
  function fe(J, oe, ne, z, le, ke, Se = -1) {
    const Fe = G(le * 3 + ke),
      xe = H[J];
    const crest91 = kit91(J ? o : l);
    (s.save(),
      s.translate(oe, ne),
      s.scale(J ? -z : z, z),
      c("#21182396", -1, 1, 23, 4),
      x(S, 8, -5, -23, -11, -3, -16, -2),
      x(S, 8, 3, -24, 10, -3, 15, -2),
      x("#ad8967", 3, -7, -17, -11, -6),
      x("#c4ccc6", 3, 6, -17, 9, -6),
      s.translate(0, Fe * 1.4),
      w(xe, "M-10 -49 Q-17 -40 -24 -13 L-11 -16 -3 -31Z"),
      w(I(12, "#453f47", "#bbcbcf", "#fff6c9", "#71757a"), "M-12 -49 L8 -49 14 -27 7 -19 -12 -21Z"),
      x(S, 3, -12, -26, 10, -26),
      w("#5f4339", "M-9 -44 L-10 -61 6 -61 8 -44Z"),
      arms91(s, crest91, xe, 0, le, ke),
      s.save(),
      s.translate(17, -38),
      s.rotate(Se < 0 ? 0.54 + 0.09 * G(le * 2 + ke) : 0.21 + 0.42 * Se),
      x(S, 4, 0, 31, 0, -72),
      x("#daa35a", 1.5, 0, 28, 0, -72),
      arms91(s, crest91, xe, 1, le, ke),
      s.restore(),
      x(S, 9, 6, -44, 14, -35, 19, -39),
      x("#ced7d2", 5, 6, -44, 14, -35, 19, -39),
      arms91(s, crest91, xe, 2, le, ke),
      s.restore());
  }
  function ie(J) {
    const oe = (J / 5) % 1;
    (s.save(),
      s.translate(196, 112),
      s.rotate(-0.06),
      c("#15132388", 0, 24, 84, 11),
      w(m(-39, 74, "#cf9756", "#fff3cd", "#f8cb7e"), "M-53 -36 L55 -36 66 28 -65 28Z"));
    for (const z of [-35, 27]) {
      const le = z < 0 ? 57 : 69;
      (x(S, 12, -le, z, le, z),
        x("#cc8e4a", 9, -le, z, le, z),
        x(ae, 4, -le, z - 2, le, z - 2),
        c("#825431", le, z, 4, 5, S),
        c(B, le, z, 1.7));
    }
    for (let z = 0; z < 4; z++) x("#906236", 1.6, -38, -20 + 6 * z, z === 0 ? 27 : 39, -20 + 6 * z);
    const ne = 61 * Math.min(1, oe * 1.65);
    for (let z = 0; z < ne; z++) x(S, 1.5, z - 37, 11 + G(z * 0.62) * 3, z - 36, 11 + G((z + 1) * 0.62) * 3);
    (s.save(),
      s.translate(ne - 37, 10 + G(ne * 0.62) * 3 - Math.max(0, oe - 0.61) * 94),
      s.rotate(0.06 * G(J * 6)),
      w("#fff5d8", "M0 0 Q15 -13 18 -41 L28 -55 27 -47 Q34 -73 62 -77 Q63 -51 40 -36 L48 -38 Q39 -23 16 -21Z"),
      x("#9a683d", 2, 0, 0, 25, -32, 57, -72),
      x(S, 2.4, 0, 0, 7, -10));
    for (let z = 1; z < 7; z++) x("#c9a771", 1, 18 + z * 5, -23 - z * 6, 28 + z * 5, -26 - z * 7);
    if ((s.restore(), i))
      for (let z of [-1, 1]) (x("#71241b", 7, -29, -15 * z, 26, 19 * z), x("#d65c3f", 3, -29, -15 * z, 26, 19 * z));
    else if (oe > 0.5) {
      const z = Math.min(1, (oe - 0.5) * 9);
      (s.translate(43, 15),
        s.scale(z, z),
        w("#b62824", "M-9 4 L-14 29 -5 23 0 29 3 14 9 28 12 21 19 25 10 2Z"),
        c("#ab2823", 0, 0, 14, 14, S),
        c("#d64429", 0, 0, 10, 10, "#761e19"),
        w(B, "M0 -7 L2 -2 7 0 2 2 0 7 -2 2 -7 0 -2 -2Z", null));
    }
    s.restore();
  }
  function O(J) {
    if ((s.save(), s.translate(198, 122 + 2 * G(J * 2)), c("#190f1b99", 0, 17, 64, 9), b)) {
      for (let z = -1; z <= 1; z++) {
        const le = z === 0 ? 8 : z === 1 ? 5 : 3;
        for (let ke = 0; ke < le; ke++) {
          const Se = 34 * z,
            Fe = 9 - ke * 6;
          (c("#ae6726", Se, Fe, 18, 7, S),
            c("#ffce58", Se, Fe - 3, 17, 5, "#855125"),
            x(ae, 2, Se - 12, Fe - 6, Se - 4, Fe - 7));
        }
      }
      const oe = 30 * G(J * 2),
        ne = -54 - Math.abs(X(J * 2)) * 19;
      (c(B, oe, ne, 4 + 10 * Math.abs(X(J * 5)), 15, S), c("#a55723", oe, ne, 2 + 6 * Math.abs(X(J * 5)), 10));
    } else {
      (c("#762426", 0, -13, 40, 20, S),
        w(
          I(48, "#9f5125", ae, B, "#a55827", ae),
          "M-43 5 L-53 -46 -29 -22 -23 -54 -12 -31 0 -65 14 -31 24 -54 30 -22 53 -46 42 5Z",
        ));
      for (let oe = -2; oe <= 2; oe++) c(oe % 2 ? "#bf2724" : "#137e80", oe * 18, -8, 5, 7, S);
      (x(S, 8, -43, 6, 43, 6), x(B, 5, -43, 6, 43, 6));
      for (let oe = -4; oe <= 4; oe++) c(ae, 10 * oe, 6, 1.5);
      c(ae, 0, -64, 5, 5, S);
    }
    s.restore();
  }
  function N(J) {
    const oe = (1 - X(J * 1.4)) * 0.5;
    if ((s.save(), s.translate(198, 129), !f))
      for (let le = 0; le < 5; le++) {
        const ke = (J * 0.26 + le * 0.2) % 1;
        c("rgba(60,39,43," + 0.44 * (1 - ke) + ")", -18 + ke * 22, -45 - 52 * ke, 7 + 14 * ke, 9 + 10 * ke);
      }
    const ne = m(-58, 64, "#f9dfb7", "#b68259", "#6c493c");
    w(ne, "M-45 6V-40H-36V-34H-28V-40H-16V-34H-6V-40H6V-34H16V-40H28V-34H36V-40H45V6Z");
    for (let le = 0; le < 5; le++) x("#57342295", 1, -39, -27 + 7 * le, 39, -27 + 7 * le);
    for (const le of [-36, 36]) {
      (s.save(),
        s.translate(le, 0),
        w(
          I(13, "#684438", "#ffdda0", "#ba8353", "#553b35"),
          "M-14 11 L-10 -43 -14 -47 -14 -63 -8 -63 -8 -57 -3 -57 -3 -63 3 -63 3 -57 8 -57 8 -63 14 -63 14 -47 10 -43 14 11Z",
        ));
      for (let ke = -41; ke < 9; ke += 8) x("#5c403360", 1, -10, ke, 10, ke);
      (x(S, 3, 1, -34, 1, -23), x(S, 2.5, -3, -30, 5, -30), x(B, 2, -12, -48, 12, -48), s.restore());
    }
    const z = "M-17 9V-9 Q-17 -26 0 -29 Q17 -26 17 -9V9Z";
    (w(S, z, "#f4c885", 3), s.save(), s.clip(new Path2D(z)), s.translate(0, -35 * oe));
    for (let le = -15; le < 16; le += 6) x("#ac9370", 2, le, -30, le, 7);
    for (let le = -25; le < 7; le += 8) x("#967154", 2, -18, le, 18, le);
    (s.restore(), s.restore());
  }
  const D = ["capture", "liberation", "revolt", "siege"].includes(d);
  let K = 0;
  function pe() {
    const J = r;
    if (Ua.has(J.terrain)) return Ua.get(J.terrain);
    const oe = v("canvas");
    ((oe.width = 420), (oe.height = 192));
    const ne = oe.getContext("2d"),
      z = ne.createImageData(420, 192),
      le = z.data,
      ke = [
        [35, 87, 103],
        [176, 163, 110],
        [94, 125, 91],
        [140, 111, 84],
        [70, 131, 145],
        [220, 183, 118],
      ];
    for (let Se = 0; Se < 192; Se++)
      for (let Fe = 0; Fe < 420; Fe++) {
        const xe = Math.floor((Se * J.h) / 192) * J.w + Math.floor((Fe * J.w) / 420),
          He = (Se * 420 + Fe) * 4,
          _e = J.terrain[xe],
          se = ke[_e] || ke[1],
          Ge =
            (_e && (!J.terrain[xe - 1] || !J.terrain[xe - J.w])
              ? 50
              : !_e && (J.terrain[xe + 1] || J.terrain[xe + J.w])
                ? 22
                : 0) +
            Math.sin(xe * 259) * 6;
        for (let lt = 0; lt < 3; lt++) le[He + lt] = se[lt] + Ge;
        le[He + 3] = 255;
      }
    (ne.putImageData(z, 0, 0), (ne.fillStyle = "#f2d29229"));
    for (let Se = 0; Se < 420; Se += 26) (ne.fillRect(Se, 0, 1, 192), ne.fillRect(0, Se, 420, 1));
    return (Ua.set(J.terrain, oe), oe);
  }
  const we = !e.field && !e.portrait && !q ? pe() : null;
  function Pe(J) {
    (s.save(), s.translate(198, 75), c("#0c2436bc", 0, 0, 62, 62, "#ebc373"), c("#1e4752", 0, 0, 50, 50, "#e1a85e"));
    for (let oe = 0; oe < 48; oe++)
      (x(oe % 3 ? "#ceaa68" : "#f9e1a3", 1.6, 0, -59, 0, oe % 3 ? -55 : -52), s.rotate(Y / 24));
    s.rotate(0.13 * G(J * 1.5));
    for (let oe = 0; oe < 8; oe++) {
      const ne = oe % 2 ? 35 : 54;
      (w(oe === 0 ? "#c4422b" : "#fff1be", "M0 0L-10 -10 0 -" + ne + " 10 -10Z"),
        w(oe === 0 ? "#8f2920" : "#b48041", "M0 -" + ne + "L10 -10 0 0Z", null),
        s.rotate(Y / 4));
    }
    (c("#bd7c40", 0, 0, 12, 12, S), c("#f8cf83", 0, 0, 7), c(ae, -2, -2, 3), s.restore());
  }
  function Re(J) {
    const oe = J * 1.65,
      ne = 198 + 35 * G(J * 0.6);
    (s.save(), s.translate(ne, 123 + G(oe * 4)), c("#1f1725af", 0, 18, 79, 7));
    for (let z = -1; z <= 1; z++) {
      (s.save(),
        s.translate(z * 29, -24),
        s.rotate(z * 0.12),
        w(I(16, "#7b4123", "#d8a360", "#f7d18a", "#864222"), "M-13 -24Q-19 0 -13 21H13 Q18 -3 13 -24Z"),
        c("#c18445", 0, -24, 13, 4, S));
      for (let le = -1; le <= 1; le++) x("#433637", 4, -15, 14 * le, 15, 14 * le);
      (x("#f7db99", 1, -6, -20, -6, 13), s.restore());
    }
    (x(S, 6, -51, -2, 84, -23), x("#c3844c", 3, -51, -2, 84, -23), w("#95623c", "M-58 -26 L55 -26 47 0 -49 0Z"));
    for (let z = 0; z < 3; z++) x("#e8b476", 2, -54 + 2 * z, -23 + 8 * z, 52 - z * 2, -23 + z * 8);
    for (let z = -40; z <= 40; z += 20) x(S, 3, z, -27, z, -1);
    for (let z of [-34, 34]) {
      (s.save(), s.translate(z, 1), s.rotate(oe), c("#794323", 0, 0, 19, 19, S), c("#36272a", 0, 0, 15, 15, B));
      for (let le = 0; le < 5; le++) (x("#dfae70", 2, 0, -15, 0, 15), s.rotate(Y / 5));
      (c("#ffc56e", 0, 0, 5, 5, S), s.restore());
    }
    s.restore();
  }
  function We(J) {
    const oe = 198 + 46 * G(J * 0.36);
    ((s.fillStyle = m(105, 45, "#458b9a", "#102e49")), s.fillRect(p, 105, E, 45));
    for (let ne = 0; ne < 68; ne++) {
      const z = p + ((ne * 83 + E * 2 - ((J * 6) % E)) % E),
        le = 109 + ((ne * 11) % 40);
      x(ne % 2 ? "#96e3d699" : "#12223480", 1.3, z, le, z + 11 + 4 * X(J + ne), le);
    }
    (s.save(),
      s.translate(oe, 124 + 2 * G(3 * J)),
      s.rotate(0.03 * X(J * 3)),
      x(S, 3, 24, -2, 84, -20),
      x("#bd915a", 1.5, 24, -2, 84, -20));
    for (let ne of [-29, 5, 39]) {
      (s.save(),
        s.translate(ne, 0),
        s.scale(ne === 5 ? 1 : 0.68, ne === 5 ? 1 : 0.72),
        x(S, 4, 0, -4, 0, -102),
        x(B, 1, 0, -5, 0, -102),
        x("#3b302e", 1, -42, -2, 0, -93, 39, -3));
      for (let z = 0; z < 2; z++) {
        (s.save(),
          s.translate(0, -80 + 31 * z),
          z || s.scale(0.75, 0.8),
          w(m(0, 33, "#ecd59e", "#fff5cd", "#c49a68"), "M-25 0H26 Q36 17 22 33 Q-2 28 -22 34 Q-15 17 -25 0Z"));
        for (let le = 0; le < 3; le++) x("#b5855260", 1, -18 + 16 * le, 0, -14 + 16 * le, 16, -16 + 16 * le, 30);
        (x(S, 2, -29, 0, 29, 0), x("#a1442a", 3, -19, 26, 25, 24), s.restore());
      }
      (c("#774d32", 0, -85, 6, 3, S), w(H[0], "M1 -102 L-29 -95 0 -89Z"), s.restore());
    }
    (w(m(-19, 32, "#bf874a", "#864228", "#402935"), "M-67 -24 L-35 -24 -30 -13 43 -13 65 -19 Q58 3 36 12 H-48Z"),
      x(B, 2, -64, -20, -38, -20, -33, -10, 44, -10, 61, -15),
      x("#d58f4f", 2, -53, 5, 42, 5, 55, -3));
    for (let ne = -48; ne < 43; ne += 13) c(S, ne, -3, 3.6, 3.6, B);
    s.restore();
    for (let ne = 0; ne < 18; ne++) c("#b7eee288", oe - 75 + ne * 7, 136 + 2 * G(ne + J * 3), 7, 1.4);
  }
  function qe(J) {
    s.drawImage(e.portrait.canvas, 32, 0, 600, 320, 48, 0, 300, 150);
    const oe = m(84, 66, "#10192c00", "#21192abd");
    if (((s.fillStyle = oe), s.fillRect(110, 84, 176, 66), k)) {
      const ne = d === "war" && o,
        z = J * 2.25,
        le = Math.pow((1 + X(z)) / 2, 3),
        ke = h("showArmies").checked;
      if ((ne && $(1, 258, 59, 0.76, J), $(0, 138, 59, 0.76, J), ke)) {
        F && ue(169 + le * 6, 138, 0.59, J);
        for (let Se = F ? 1 : 0; Se < (ne ? 2 : 1); Se++)
          fe(Se, 198 + (Se ? 1 : -1) * (40 - le * 10), 137, 0.68, J, Se, ne && !F ? le : -1);
        if (ne && !F) {
          const Se = ((z + 0.5) % (2 * Y)) / 0.95;
          if (Se < 1) {
            const Fe = s.createRadialGradient(198, 86, 0, 198, 86, 18);
            (Fe.addColorStop(0, "#fffcd4"),
              Fe.addColorStop(0.29, "#ffcc68ba"),
              Fe.addColorStop(1, "#ff7d2b00"),
              s.save(),
              (s.globalAlpha = G(Y * Se)),
              c(Fe, 198, 86, 18));
            for (let xe = 0; xe < 9; xe++) {
              const He = 2.4 * xe,
                _e = 3 + (12 + xe) * Se;
              x(
                xe % 2 ? B : ae,
                1.7,
                198 + X(He) * _e,
                86 + G(He) * _e + 4 * Se * Se,
                198 + X(He) * (_e + 5),
                86 + G(He) * (_e + 5) + 4 * Se * Se,
              );
            }
            s.restore();
          }
        }
      }
    } else if (
      ((u || b || i || A || f) && ($(0, 138, 68, 0.65, J), $(1, 258, 68, 0.65, J)),
      s.save(),
      s.translate(198, 130),
      s.scale(0.6, 0.6),
      s.translate(-198, -120),
      u || i ? herald98(s, d, J, W) || ie(J) : g ? Re(J) : b || A ? O(J) : M && We(J),
      s.restore(),
      u && !i)
    )
      for (let ne = 0; ne < 2; ne++) {
        let z = (J * 0.115 + 0.26 * ne + 0.24) % 1;
        (s.save(), s.translate(102 + 196 * z, 61 - 28 * G(z * Y) + 8 * ne), s.scale(0.85, 0.85));
        const le = G(9 * J + ne);
        (w("#dbe2e4", "M0 1 Q-4 -11 9 -14 L5 1Z", S, 0.9),
          w("#fff7dc", "M-11 5 L-5 0 Q-2 2 4 -4 Q9 -6 9 -2 L13 -1 L8 0 Q5 6 -6 4 L-10 8Z", S, 1),
          s.scale(1, le),
          w("#fffced", "M3 2 Q-6 -10 -16 -13 Q-10 4 3 3Z", S, 1),
          s.restore());
      }
  }
  function Ie(J) {
    const { terrain: oe, fort: ne, season: z, light: le } = e.field,
      ke = z === 3 && oe !== 5,
      Se = oe === 5;
    (s.save(), s.translate(198, 0));
    const Fe = le ? 1 : -1,
      xe = ke ? "#c5dae1" : Se ? "#edb362" : ["#96ac69", "#a99752", "#c97b3c"][z],
      He = ke ? "#567186" : Se ? "#8d4c37" : z === 2 ? "#793d32" : "#46583e";
    ((s.fillStyle = m(0, 94, ke ? "#396682" : "#364264", ke ? "#a5cce4" : "#e08352", ae)), s.fillRect(-150, 0, 300, T));
    for (let se = 0; se < 3; se++) c(["#ffb65240", "#ffec9960", "#fff2be"][se], Fe * 13, 35, 28 - se * 7);
    for (let se = 0; se < 11; se++)
      c("#fff9dc36", -117 + se * 24 + G(J * 0.27 + se) * 8, 20 + ((se * 13) % 36), 11 + (se % 4) * 4, 1.6 + (se % 3));
    for (let se = 0; se < 8; se++) {
      const Ge = -144 + 39 * se,
        lt = oe === 3 ? 15 + ((se * 13) % 32) : 49 + 17 * G(2 * se);
      (s.save(),
        s.translate(Ge, lt),
        w("#5e5360", "M-51 56 L-15 20 -11 18 0 0 8 12 13 13 46 56Z", null),
        w(ke ? "#9dbcc9" : "#bf8061", "M0 0 L-15 25 -37 47 -1 23 -6 21Z", null),
        (ke || oe === 3) && w("#fff6df", "M-13 21 L0 0 9 13 4 12 5 18 -2 10 -10 22 -8 16Z", null),
        s.restore());
    }
    field101(s, e.field, J);
    muster101(s, J, fe, $);
    s.globalAlpha = 1;
    for (let se = 0; se < 20; se++) {
      const Ge = (se * 0.37 + J * 0.27) % 1;
      c(ke ? "#ffffffbc" : "#ffda86a1", -92 + ((se * 13) % 178) + G(J + se) * 5, ke ? 140 * Ge : 140 - 56 * Ge, 1.25);
    }
    s.restore();
  }
  function Ue(J) {
    if (((K = J), s.setTransform(L, 0, 0, L, -p * L, 0), (s.lineCap = "round"), (s.lineJoin = "round"), e.field)) {
      Ie(J);
      return;
    }
    if (e.portrait) {
      qe(J);
      return;
    }
    if (back109) {
      if (vista109(s, back109, P, p, E, t, night109, k, y, J)) return;
      if (k) {
        action109(s, J, t, F, D, h("showArmies").checked, $, fe, ue, N);
        return;
      }
    }
    if (
      ((s.fillStyle = m(0, 136, k ? "#67405a" : "#356b8b", "#f6bb84", ae)),
      back109 || s.fillRect(p, 0, E, T),
      back109
        ? void 0
        : (s.drawImage(we, p, 0, E, T), (d === "world" || (!k && !u && !f && !b && !A && !M && !i && !g)) && Pe(J)),
      k && ((s.fillStyle = m(0, T, "#422336a1", "#f37b332a", "#ba5424aa")), s.fillRect(p, 0, E, T)),
      k || u || b || A || i || f || g)
    ) {
      if (
        ((s.fillStyle = m(74, 76, "#251b2b00", "#281c30b0", "#161824")),
        s.fillRect(p, 74, E, 76),
        k && h("showArmies").checked)
      )
        for (const ne of [0, 1])
          for (let z = 0; z < (t ? 6 : 9); z++)
            fe(ne, 198 + (ne ? 1 : -1) * (79 + z * 21), 120 + 3 * z, 0.63 + z * 0.044, J, z);
      const oe = D ? 109 : k ? 73 : 111;
      if ((f || $(0, 198 - oe, 26, 1.14, J), $(1, 198 + oe, 26, 1.14, J), k && h("showArmies").checked)) {
        (D && N(J), F && ue(144 + 4 * G(J * 1.6), 146, 1, J));
        for (let ne = F ? 1 : 0; ne < 2; ne++)
          fe(ne, 198 + (ne ? 1 : -1) * ((D ? 79 : 47) + 6 * X(2 * J)), 145, D ? 0.96 : 1.18, J, ne);
      } else
        u || i
          ? herald98(s, d, J, W) || ie(J)
          : g
            ? Re(J)
            : f
              ? (N(J), $(0, 190, 32 + 22 * (1 + X(J * 1.4)), 0.93, J))
              : (b || A) && O(J);
      for (let ne = 0; ne < 18; ne++) {
        const z = (ne / 18 + 0.24 * J) % 1;
        c(
          "rgba(255,219,119," + 0.86 * G(z * Y) + ")",
          10 + ((ne * 139) % 370) + G(J + ne) * 4,
          150 - 98 * z,
          1 + (ne % 2) * 0.6,
        );
      }
    } else ($(0, 92, 34, 1.3, J), $(1, 304, 34, 1.3, J), M && We(J));
  }
  return (Ue(u ? 3.34 : 0.91), { canvas: P, paint: Ue });
}
function Dr(e, t) {
  const a = e.events[t.record - 1];
  if (r !== e || !a || a.id !== t.record || t.text !== a.text || a.tick > e.tick) return;
  const n = Nt(a),
    l = n.place?.localName || n.place?.name || a.place || n.a?.name || e.mapName,
    o = ge(
      "",
      () => {
        r !== e || e.events[a.id - 1] !== a || gt(a.id);
      },
      "news-watch",
    );
  return (
    o.setAttribute("aria-label", "Watch " + l + " · " + t.label + " · " + ct(a.tick)),
    h("artTowns").checked && o.append(nn(n, !0).canvas),
    o.append(v("b", l), v("span", "Watch ›")),
    o
  );
}
function zr(e) {
  if (!h("artTowns").checked) return;
  const t = Me.querySelector(".scene-head"),
    a = nn(e),
    n = _;
  n.report = a;
  const l = v("div", void 0, "replay-art");
  if ((l.append(a.canvas), e.place)) {
    const o = e.place,
      d = ge(
        o.localName || o.name,
        () => {
          _ === n && dt(o);
        },
        "replay-town",
      );
    ((d.title = "Visit " + d.textContent), l.append(d), toggle109(l, a, d.textContent));
  }
  t.prepend(l);
}
function Qr(e) {
  const t = _;
  !t?.report ||
    t.stopped ||
    (t.digest && !t.ready) ||
    document.hidden ||
    de.page ||
    !ze() ||
    !t.report.canvas.offsetWidth ||
    document.querySelector("dialog[open]") ||
    e - (t.printTime || 0) < 54 ||
    ((t.printTime = e), t.report.paint(Math.max(0, e - t.m.start) / 1e3));
}
function Yo(e) {
  const t = e.pair?.length >= 2 ? e.pair : e.actors;
  if (!t || t.length < 2 || t[0] === t[1]) return null;
  const a = Ae(t[0]),
    n = Ae(t[1]);
  if (!a?.flag || !n?.flag) return null;
  const l = v("span", void 0, "party-device");
  return (l.setAttribute("aria-hidden", "true"), l.append(At(a), At(n)), l);
}
const Uo = new WeakSet(),
  Jo = new WeakSet();
function Ja(e, t = !1) {
  if (!Array.isArray(e) || e.length < 2) return;
  const a = e.slice();
  (Uo.add(a), t && Jo.add(a), gt(a.at(-1), a, a));
}
window.addEventListener("resize", () => {
  _?.digest &&
    requestAnimationFrame(() => {
      const e = Me.querySelector(".digest-track"),
        t = e?.querySelector("[aria-current=true]");
      t && (e.scrollLeft = Math.max(0, t.offsetLeft - (e.clientWidth - t.offsetWidth) / 2));
    });
});
function jr(e, t) {
  const { sequence: a, index: n } = e,
    l = a.length,
    o = v("div", void 0, "digest-track");
  (o.setAttribute("role", "group"), o.setAttribute("aria-label", "Recent events, oldest first"));
  const d = [...a].reverse();
  function y(u) {
    const g = e.stopped;
    (gt(u, a, a), g && _?.digest && _.index > 0 && _.switchPlay());
  }
  for (const u of d) {
    const g = Nt(r.events[u - 1]),
      f = ge("", () => y(u), "digest-stop");
    ((f.dataset.record = u),
      f.style.setProperty("--thread", g.color),
      f.setAttribute("aria-current", String(u === e.id)),
      (f.title = ct(g.e.tick) + " · " + g.e.text),
      f.setAttribute("aria-label", f.title));
    const i = Yo(g.e);
    if (h("artTowns").checked && g.place) {
      const A = nn(g, !0).canvas,
        M = v("canvas", void 0, "report-mini");
      ((M.width = 104),
        (M.height = 116),
        M.getContext("2d").drawImage(A, (A.width - 148) / 2, 0, 148, 150, 0, 0, 104, 116),
        f.append(M));
    } else
      i
        ? f.append(i)
        : g.place && h("artTowns").checked
          ? f.append(ht(pt(r, g.place).index))
          : g.a && f.append(At(g.a));
    const b =
      {
        war: "War",
        coalition: "Pact",
        peace: "Peace",
        landing: "Landing",
        capture: "Capture",
        trade: "Trade",
        liberation: "Freed",
        formation: "Union",
        alliance: "Alliance",
        marriage: "Marriage",
        accord: "Truce",
        mooring: "Capital",
      }[g.e.kind] || g.label;
    (f.append(
      v("small", "Y" + (Math.floor(g.e.tick / 4) + 1) + " · " + b),
      v("b", g.place?.localName || g.place?.name || g.a?.name || g.label),
    ),
      g.place && g.a && f.append(v("em", g.a.name, "digest-nation")),
      o.append(f));
  }
  Me.dataset.digest = "yes";
  const k = ge(
    n ? "Pause" : "Start over",
    () => {
      if (!n) return gt(a.at(-1), a, a);
      ((e.stopped = !e.stopped),
        (k.textContent = e.stopped ? "Resume" : "Pause"),
        e.stopped && (e.held ??= performance.now()));
    },
    "digest-play",
  );
  ((e.switchPlay = () => k.click()),
    t.append(
      v("b", (Jo.has(a) ? "Story " : "Recap ") + (l - n) + " / " + l),
      k,
      ge("Return", () => mt(), "digest-return"),
    ),
    Me.append(o),
    requestAnimationFrame(() => {
      if (!o.isConnected) return;
      const u = o.querySelector("[aria-current=true]");
      o.scrollLeft = Math.max(0, u.offsetLeft - (o.clientWidth - u.offsetWidth) / 2);
    }));
}
function Gr(e, t, a, n, l, o, d, y, k, u) {
  const g = _;
  if (!g?.digest || g.manual || (g.ready && a && ((g.ready = !1), (Me.dataset.flying = "yes")), g.ready)) return;
  const f = g.m.at,
    i = o + ((f % e.w) + 0.5) * y,
    b = d + (Math.floor(f / e.w) + 0.5) * y;
  a ||
    n !== f ||
    t.preview?.record !== g.id ||
    i < 0 ||
    i >= k ||
    b < 0 ||
    b >= u ||
    l.some((A) => i >= A.l && i <= A.r && b >= A.t && b <= A.b) ||
    ((g.ready = !0),
    (g.m.start = performance.now()),
    g.stopped && (g.held = g.m.start),
    Me.removeAttribute("data-flying"));
}
function gt(e, t, a = null) {
  const n = r.events[e - 1];
  if (!n || e !== n.id || n.tick > r.tick) return;
  if ((de.page && de.show(), !t)) {
    t = [];
    for (let i = r.events.length - 1; i >= 0 && t.length < 40; i--) {
      const b = r.events[i];
      b.id === i + 1 &&
        b.tick <= r.tick &&
        b.text &&
        !["fleet", "intent"].includes(b.kind) &&
        (!ve || !De.lock || ve.accepts({ record: b.id, actors: b.actors || b.pair || [], cell: It(b) })) &&
        t.push(b.id);
    }
    t.includes(e) || t.push(e);
  }
  const l = Nt(n),
    o = t.indexOf(e);
  ((l.route = r.historyBook?.journeys?.find((i) => i.source === e || i.exchange === e)?.path),
    (_ = { m: l, id: e, ids: t, index: o, sequence: a, digest: Uo.has(a) }));
  const d = ma(n),
    y = [];
  if (!a)
    for (let i = e - 1; i >= 0 && i >= e - 360 && y.length < 7; i--) {
      const b = r.events[i];
      if (!b?.id || b.id !== i + 1 || b.tick > n.tick || !b.text || ["intent", "fleet"].includes(b.kind)) continue;
      const A = ma(b);
      (De.lock && ve && !ve.accepts({ record: b.id, actors: b.actors || b.pair || [], cell: It(b) })) ||
        ((b.id === e ||
          b.id === n.link ||
          b.id === n.conflict ||
          (d?.kind === "pair" && A?.kind === "pair" && A.id === d.id) ||
          (l.at >= 0 && It(b) === l.at)) &&
          y.push(b.id));
    }
  const k = (i) => {
      const b = _.stopped;
      (gt(t[(o + i + t.length) % t.length], t, a), b && _?.digest && _.index > 0 && _.switchPlay());
    },
    u = [];
  (t.length > 1 && u.push(ge("‹", () => k(1), "step prev")),
    u.push(
      ge(
        "Replay",
        () => {
          ((_.manual = !1),
            Me.querySelector(".return-focus")?.remove(),
            (be = !0),
            (l.start = performance.now()),
            _.digest && ((_.ready = !1), (Me.dataset.flying = "yes"), _.stopped && (_.held = l.start)),
            l.at >= 0 &&
              Qe.focusCell(l.at, {
                lead: { ...l.e, cell: l.at, record: l.e.id },
                peer: l.origin === l.at ? l.alternate : l.origin,
              }));
        },
        "primary",
      ),
    ),
    l.place && u.push(ge("Town", () => dt(l.place))),
    r.historyBook && u.push(ge("Record", () => kt.openRecord(e))),
    t.length > 1 && u.push(ge("›", () => k(-1), "step next")));
  const g = n.text?.split(/(?<=[.!?])\s/)[0] || l.label;
  (Da(
    l,
    u,
    g,
    "Y" +
      (Math.floor(n.tick / 4) + 1) +
      " · " +
      l.label +
      (t.length > 1 ? " · " + (t.length - o) + " / " + t.length : ""),
  ),
    zr(l));
  const f = v("div", void 0, "story-tools");
  if (_.digest) {
    jr(_, f);
    const i = n.text?.slice(g.length).trim();
    if (i) {
      const b = v("div", i, "story-note");
      Me.querySelector(".scene-copy").append(b);
    }
    ((Me.dataset.flying = "yes"),
      (Me.querySelector(".scene-head").dataset.journey =
        "Moving to " + (l.place?.localName || l.place?.name || "event site") + "…"),
      (Vt.style.transform = "scaleX(0)"));
  } else if (a) {
    const i = v("b", "Story " + (a.length - o) + " / " + a.length),
      b = ge("Pause story", () => {
        if (o === 0) return gt(a.at(-1), a, a);
        ((_.stopped = !_.stopped),
          (b.textContent = _.stopped ? "Play story" : "Pause story"),
          _.stopped && (_.held ??= performance.now()));
      });
    if ((o === 0 && (b.textContent = "Start over"), a.length === 2)) {
      const A = (P) => "Y" + (1 + Math.floor(r.events[P - 1].tick / 4));
      i.textContent = (o ? "1 / 2 · " : "2 / 2 · ") + A(e);
      const M = ge(o ? "Next ›" : "‹ Earlier", () => k(o ? -1 : 1), "jump-pair");
      ((M.title = r.events[a[1 - o] - 1].text), f.append(i, M, b));
    } else f.append(i, b);
  } else y.length > 1 && f.append(ge("Play story · " + y.length, () => gt(y.at(-1), y, y), "play-thread"));
  (d && f.append(ge(a?.length === 2 ? "Follow" : "Follow story", () => ga(d), "stay-thread")),
    f.children.length && Me.append(f),
    Me.querySelector(".prev")?.setAttribute("aria-label", "Previous event"),
    Me.querySelector(".next")?.setAttribute("aria-label", "Next event"));
}
(window.addEventListener(
  "keydown",
  (e) => {
    if (!(!_ || document.querySelector("dialog[open]"))) {
      if (e.key === "Escape") (e.preventDefault(), mt());
      else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const t = Me.querySelector(e.key === "ArrowLeft" ? ".prev" : ".next");
        t && (e.preventDefault(), e.stopPropagation(), t.click());
      }
    }
  },
  !0,
),
  window.addEventListener(
    "atlas-android-back",
    (e) => {
      _ && !document.querySelector("dialog[open]") && (e.preventDefault(), e.stopImmediatePropagation(), mt());
    },
    !0,
  ));
const Xo = new WeakMap();
function Xa(e) {
  if (!e?.flag) return null;
  const t = JSON.stringify(e.flag),
    a = Xo.get(e);
  if (a?.key === t) return a.art;
  const n = { key: t, art: null },
    l = new Image();
  return (
    Xo.set(e, n),
    (l.onload = () => {
      const o = v("canvas");
      ((o.width = 54), (o.height = 36), o.getContext("2d").drawImage(l, 0, 0, 54, 36), (n.art = o), (be = !0));
    }),
    (l.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(Ln(e.flag))),
    null
  );
}
function $o(e, t, a) {
  if (t?.length) {
    (e.save(), (e.imageSmoothingEnabled = !0), (e.lineJoin = "round"));
    for (const { x: n, y: l, p: o, art: d, at: y } of t) {
      (e.save(), e.translate(n, l), e.scale(o, o));
      const k = a * 3.9 + (y % 37),
        u = (g) => -15.2 + g * (0.32 + 1.65 * Math.sin(k - g * 4.8));
      e.beginPath();
      for (let g = 0; g <= 9; g++) e.lineTo(g * 1.76, u(g / 9));
      for (let g = 9; g >= 0; g--) e.lineTo(g * 1.76, u(g / 9) + 10.5);
      (e.closePath(),
        (e.strokeStyle = "#152334"),
        (e.lineWidth = 2.65),
        e.stroke(),
        (e.fillStyle = "#cfbd8d"),
        e.fill(),
        e.save(),
        e.clip());
      for (let g = 0; g < 9; g++) {
        const f = (g + 0.5) / 9,
          i = u(f) - 0.25;
        e.drawImage(d, g * 6, 0, 6, 36, 1.76 * g - 0.14, i, 2.05, 11.05);
        const b = Math.cos(k - f * 4.8);
        ((e.fillStyle = b < 0 ? "#10283b" : "#fff6bd"),
          (e.globalAlpha = Math.abs(b) * 0.15),
          e.fillRect(1.76 * g, i, 1.82, 11.05),
          (e.globalAlpha = 1));
      }
      (e.restore(),
        (e.lineWidth = 0.65),
        (e.strokeStyle = "#ffefba"),
        e.stroke(),
        e.beginPath(),
        e.arc(0, -16.1, 1.65, 0, Math.PI * 2),
        (e.fillStyle = "#ffdc78"),
        e.fill(),
        (e.strokeStyle = "#442922"),
        (e.lineWidth = 0.85),
        e.stroke(),
        e.restore());
    }
    e.restore();
  }
}
function Yr(e, t, a, n, l, o, d, y, k, u, g) {
  if ((qr(e === r && !t.film ? t : null), e !== r || t.film)) {
    ((zt = null), (dn.hidden = !0));
    return;
  }
  if (
    (Gr(e, t, u, g, k, n, l, o, d, y),
    t.locked && ve && !_ && !de.page && t.locked.record === at?.record && re.autoCamera && !re.cameraHeld)
  ) {
    const b = t.locked.cell,
      A = n + ((b % e.w) + 0.5) * o,
      M = l + (Math.floor(b / e.w) + 0.5) * o;
    !u &&
    g === b &&
    et?.at === b &&
    et?.e.id === t.locked.record &&
    A >= 0 &&
    A < d &&
    M >= 0 &&
    M < y &&
    !k.some((P) => A >= P.l && A <= P.r && M >= P.t && M <= P.b)
      ? (Qt !== fn && ((et.start = performance.now()), (en = et.start + 2150)), (Qt = fn), ua("live"))
      : ((Qt = ""), ua("moving"));
  }
  if (!de.page && !_ && ve && h("wire").dataset.state === "explore") {
    {
      const q = h("atlasNearby"),
        S = h("wire"),
        B = h("guideLine"),
        ae = h("guidePin"),
        R = d,
        H = y;
      if (!B.hidden && h("artTowns").checked && !De.lock && !re.followed && !re.tracked && R > 270 && H > 320) {
        const G = a.filter(
            (w) =>
              w.x > 5 &&
              w.y > 5 &&
              w.x < R - 5 &&
              w.y < H - 5 &&
              !k.some((c) => w.x > c.l && w.x < c.r && w.y > c.t && w.y < c.b),
          ),
          X = (w) => (w.x - R * 0.5) ** 2 + (w.y - H * 0.38) ** 2,
          Y = G.sort((w, c) => X(w) - X(c))
            .slice(0, B.clientWidth > 475 ? 4 : B.clientWidth > 378 ? 3 : 2)
            .map((w) => ut(w.at))
            .filter((w) => w && !w.dormant),
          x = Y.map((w) => [w.cell, w.localName || w.name, e.owner[w.cell], e.fort[w.cell]]).join("|");
        if (q._first !== Y[0] || x !== q._key) {
          ((q._first = Y[0]), (q._key = x), q.replaceChildren());
          for (const w of Y) {
            const c = pt(e, w),
              m = document.createElement("button");
            ((m.type = "button"), (m.title = "Visit " + c.name), m.setAttribute("aria-label", m.title));
            const I = document.createElement("span");
            ((I.textContent = c.name),
              m.append(ht(c.index, !0), I),
              (m.onclick = () => {
                !w.dormant && e.cities.includes(w) && S.dataset.state === "explore" && dt(w);
              }),
              q.append(m));
          }
          x &&
            h("showMotion").checked &&
            !matchMedia("(prefers-reduced-motion: reduce)").matches &&
            q.animate &&
            q.animate([{ opacity: 0.72 }, { opacity: 1 }], { duration: 170 });
        }
        q.hidden = !x;
      } else q.hidden = !0;
    }
    refresh87();
    point87(a);
    const b = d * 0.5,
      A = y * 0.38,
      M = Math.floor((b - n) / o),
      P = Math.floor((A - l) / o),
      s = M >= 0 && M < e.w && P >= 0 && P < e.h ? P * e.w + M : -1;
    let E = 1 / 0,
      T;
    for (const q of a) {
      if (k.some((B) => q.x > B.l && q.x < B.r && q.y > B.t && q.y < B.b)) continue;
      const S = Math.hypot(q.x - b, q.y - A);
      S < E && S < Math.min(d, y) * 0.34 && ((T = q), (E = S));
    }
    const L = T && ut(T.at),
      p = h("guidePin");
    if (!De.lock && !re.followed && !re.tracked && p && !h("guideLine").hidden) {
      p._visit = L || null;
      const q = L ? "Visit" : "Choose";
      (p.textContent !== q && (p.textContent = q),
        (p.title = L ? "Visit " + (L.localName || L.name) : "Choose subject"));
    }
    ((Un = L
      ? "Near " + (L.localName || L.name)
      : s < 0
        ? e.mapName
        : e.terrain[s] === 0
          ? "Open water"
          : e.regions.find((q) => q.id === e.region[s])?.name || Ae(e.owner[s])?.name || e.mapName),
      h("readDispatch").dataset.heading !== Un && (h("readDispatch").dataset.heading = Un));
  }
  const f = Math.min(1.65, window.devicePixelRatio || 1);
  (dn.width !== Math.round(d * f) || dn.height !== Math.round(y * f)) &&
    ((dn.width = Math.round(d * f)), (dn.height = Math.round(y * f)), Wo.setTransform(f, 0, 0, f, 0, 0));
  const i = [];
  if (ze() && d > 250 && y > 235 && o * e.w > 500) {
    const b = Math.max(1, Math.ceil(84 / o)),
      A = Math.max(0, Math.ceil(-n / o / b) * b),
      M = Math.max(0, Math.ceil(-l / o / b) * b);
    for (let P = M; P < e.h && P * o + l < y - 46 && i.length < 2; P += b)
      for (let s = A; s < e.w && s * o + n < d - 60; s += b) {
        const E = s * o + n,
          T = P * o + l,
          L = P * e.w + s;
        if (
          E < 61 ||
          T < 67 ||
          e.terrain[L] !== 0 ||
          L % 7 > 2 ||
          k.some((S) => E >= S.l - 57 && E <= S.r + 57 && T >= S.t - 25 && T <= S.b + 25)
        )
          continue;
        const p = Math.ceil(51 / o),
          q = Math.ceil(15 / o);
        if (
          !(
            s < p ||
            s + p >= e.w ||
            P < q ||
            P + q >= e.h ||
            [-q, 0, q].some((S) => [-p, 0, p].some((B) => e.terrain[L + S * e.w + B]))
          ) &&
          !i.some((S) => Math.hypot(S[0] - E, S[1] - T) < 200)
        ) {
          i.push([E, T, L % 29]);
          break;
        }
      }
  }
  if (
    ((zt = { w: e, v: t, sites: a.slice(), x0: n, y0: l, scale: o, width: d, height: y, reserved: k, birds: i }),
    ze() && je && e.owner.length < 9e5)
  ) {
    if (!Kt || Kt.w !== e || Kt.owner.length !== e.owner.length) Kt = { w: e, owner: e.owner.slice(), tick: e.tick };
    else if (e.tick !== Kt.tick) {
      const b = Kt.owner,
        A = e.owner,
        M = [];
      for (let P = 0; P < b.length; P++) b[P] !== A[P] && A[P] && M.length < 440 && M.push(P);
      (b.set(A),
        (Kt.tick = e.tick),
        M.length && bn.push({ time: performance.now(), cells: M }),
        bn.length > 4 && bn.shift());
    }
  } else (!je || !ze()) && (Kt = null);
  ((Oa = -100), Vo(performance.now(), !1));
}
let hn = 0,
  Ko = 0;
function Vo(e, t) {
  if ((vr(e), Zr(e), _?.sequence)) {
    if (document.hidden || document.querySelector("dialog[open]") || _.stopped || _.manual) {
      _.held ??= e;
      return;
    }
    _.held != null && ((_.m.start += Math.max(0, e - _.held)), delete _.held);
  }
  if (_?.sequence && _.index > 0 && (!_.digest || _.ready) && e - _.m.start > (_.digest ? 4900 : 4300)) {
    const { sequence: m, index: I } = _;
    gt(m[I - 1], m, m);
    return;
  }
  if (!zt || e - Oa < 32) return;
  Oa = e;
  const { w: a, v: n, sites: l, x0: o, y0: d, scale: y, width: k, height: u, reserved: g } = zt,
    f = _?.m || (ve && (h("wire").dataset.state !== "live" || n.locked?.record !== et?.e?.id) ? null : et);
  if (
    a !== r ||
    n.film ||
    Et ||
    document.hidden ||
    Ve !== "inspect" ||
    de.page ||
    document.body.classList.contains("clean") ||
    (!je && !_) ||
    (!ze() && !_)
  ) {
    dn.hidden = !0;
    return;
  }
  if (t && !_) return;
  (Fr(e, n), (dn.hidden = !1));
  const i = Wo,
    b = Math.PI,
    A = 2 * b,
    M = (m) => [o + ((m % a.w) + 0.5) * y, d + (Math.floor(m / a.w) + 0.5) * y],
    P = (m, I, W, $, F = 1) => {
      (i.beginPath(), i.arc(m, I, W, 0, A), (i.lineWidth = F), (i.strokeStyle = $), i.stroke());
    },
    s = (m, I, W, $) => {
      ((i.fillStyle = $), i.beginPath(), i.arc(m, I, W, 0, A), i.fill());
    };
  (i.clearRect(0, 0, k, u), i.save(), (i.lineJoin = "round"), (i.lineCap = "round"));
  const E = ze(),
    T = E ? e / 1e3 : 0;
  if (n.animated && E && (n.accents || n.paintBattles || n.wagons || n.townLights?.length || n.standards?.length)) {
    if (
      ((hn += Math.max(0, Math.min(100, e - Ko)) / 1e3),
      (Ko = e),
      n.accents?.paint(i, hn),
      n.paintBattles?.(i, hn),
      n.wagons?.paint(i, hn),
      n.townLights)
    )
      for (const m of n.townLights) m(i, hn);
    $o(i, n.standards, hn);
  }
  if (_?.review) {
    const { row: m, first: I } = _.review,
      W = [];
    if (m.sector) {
      const [$, F] = M(m.sector.at);
      for (const { to: ue, from: fe, actor: ie } of m.sector.changes) {
        const [O, N] = M(ue),
          [D, K] = M(fe);
        if (
          O < 12 ||
          O > k - 12 ||
          N < 12 ||
          N > u - 12 ||
          W.some((Re) => Math.hypot(O - Re.x, N - Re.y) < 21) ||
          g.some((Re) => O >= Re.l - 10 && O <= Re.r + 10 && N >= Re.t - 10 && N <= Re.b + 10)
        )
          continue;
        W.push({ x: O, y: N });
        const pe = ie === I ? "#ffd084" : "#79e5d2",
          we = E ? 0.5 - 0.5 * Math.cos(T * 3.2) : 1;
        (i.save(), i.translate(O, N), i.rotate(Math.atan2(N - K, O - D)));
        const Pe = Math.min(35, Math.hypot(O - D, N - K));
        if (
          (n.armies
            ? (i.translate(-Pe * 0.32 * (1 - we), 0),
              i.beginPath(),
              i.moveTo(-Pe, -3.3),
              i.lineTo(-4, -3.3),
              i.lineTo(-5, -8),
              i.lineTo(6, 0),
              i.lineTo(-5, 8),
              i.lineTo(-4, 3.3),
              i.lineTo(-Pe, 3.3),
              i.closePath(),
              (i.strokeStyle = "#092130"),
              (i.lineWidth = 4),
              i.stroke(),
              (i.fillStyle = pe),
              i.fill())
            : (s(0, 0, 7, "#122532"), s(0, 0, 5, pe)),
          i.restore(),
          W.length >= 16)
        )
          break;
      }
      if ($ > 16 && $ < k - 16 && F > 16 && F < u - 16) {
        const ue = 18 + 2 * Math.sin(T * 3);
        (P($, F, ue, "#092333", 4), P($, F, ue, "#fff1bc", 2));
        const fe = jn[m.tick % 4] + " · Y" + (1 + Math.floor(m.tick / 4)) + " moves · live borders";
        ((i.font = "700 12px DM,sans-serif"), (i.textAlign = "center"));
        const ie = Math.ceil(i.measureText(fe).width / 2) + 9,
          O = Math.max(ie + 4, Math.min(k - ie - 4, $)),
          N = [F - 43, F + 43].find(
            (D) => D > 15 && D < u - 15 && !g.some((K) => K.l < O + ie && K.r > O - ie && K.t < D + 13 && K.b > D - 13),
          );
        N !== void 0 &&
          (i.beginPath(),
          i.roundRect(O - ie, N - 12, ie * 2, 24, 7),
          (i.fillStyle = "#0c222ff5"),
          i.fill(),
          (i.strokeStyle = "#fac67d"),
          (i.lineWidth = 1.2),
          i.stroke(),
          (i.fillStyle = "#fff1bd"),
          i.fillText(fe, O, N + 4));
      }
    }
    i.restore();
    return;
  }
  if ((Ir(i, a, n, l, g, M, k, u, e), E && zt.birds)) {
    for (const [m, I, W] of zt.birds) {
      const $ = ((T * 8 + W * 59) % 72) - 36;
      i.globalAlpha = Math.min(0.85, (36 - Math.abs($)) * 0.065);
      for (let F = 0; F < 3; F++) {
        const ue = m + $ - F * 9,
          fe = I + Math.sin(W + T * 0.9) * 5 + (F === 1 ? 5 : -F * 2),
          ie = Math.sin(T * 5.6 + W + F * 0.37) * 2.1;
        (i.beginPath(),
          i.moveTo(ue - 4, fe + ie),
          i.quadraticCurveTo(ue - 2, fe - 1, ue, fe + 1.1),
          i.quadraticCurveTo(ue + 2, fe - 1, ue + 4, fe + ie),
          (i.strokeStyle = "#164055"),
          (i.lineWidth = 2.2),
          i.stroke(),
          (i.strokeStyle = "#fff7d3"),
          (i.lineWidth = 1),
          i.stroke());
      }
    }
    i.globalAlpha = 1;
  }
  if (!_ && E) {
    (Sr(i, a, n, l, g, M, k, u, y, e), (bn = bn.filter((m) => e - m.time < 1100)));
    for (const m of bn) {
      ((i.globalAlpha = 0.66 * (1 - (e - m.time) / 1100)), (i.fillStyle = "#ffea96"));
      for (const I of m.cells) {
        const [W, $] = M(I);
        W >= 0 && W < k && $ >= 0 && $ < u && i.fillRect(W - y * 0.5, $ - y * 0.5, y + 0.35, y + 0.35);
      }
    }
    i.globalAlpha = 1;
  }
  if (E) {
    let m = 10;
    for (const I of l) {
      if (
        I.glass ||
        I.pin ||
        I.r >= 16.4 ||
        !a.supply[I.at] ||
        a.ruins?.[I.at] > a.tick ||
        I.r < 10 ||
        (I.at % 3 && !I.major) ||
        m-- <= 0
      )
        continue;
      const W = I.at * 1.731;
      for (let $ = 0; $ < 3; $++) {
        const F = (T * 0.36 + W + $ / 3) % 1;
        ((i.globalAlpha = 0.52 * (1 - F)),
          s(
            I.x + I.r * 0.25 + F * 7 + Math.sin(W + T * 3 + F * 4) * 1.4,
            I.y - I.r * 0.64 - F * (I.r + 6),
            0.9 + F * 2.1,
            "#fff3db",
          ));
      }
      i.globalAlpha = 1;
    }
  }
  if (!_ && n.guideLock?.kind === "site") {
    const [m, I] = M(n.guideLock.id),
      W = (l.find(($) => $.at === n.guideLock.id)?.r || 12) + 8;
    (i.save(), i.setLineDash([4, 5]), (i.lineDashOffset = -T * 6), P(m, I, W, "#fff4af", 1.6), i.restore());
  }
  if ((_?.digest && !_.ready) || n.hasDuel || (_?.duel && _.lines) || !f || (!_ && !h("showWire").checked)) {
    i.restore();
    return;
  }
  if (_?.city && n.glass) {
    i.restore();
    return;
  }
  if (_?.city && E) {
    const [m, I] = M(f.at);
    for (let W = 0; W < 13; W++) {
      const $ = W * 2.4 + T * 0.32,
        F = 44 + Math.sin(W * 2.3 + T * 0.7) * 21;
      ((i.globalAlpha = 0.12 + 0.72 * (0.5 + 0.5 * Math.sin(T * 2.1 + W))),
        s(m + Math.cos($) * F, I + Math.sin($) * F * 0.5, 1.5, "#fff3b7"));
    }
    i.globalAlpha = 1;
  }
  const L = f.route;
  if (E && L?.length > 1) {
    const m = (T / 6) % 1,
      I = L.length - 1;
    for (let W = 0; W < 4; W++) {
      const $ = (m + W / 4) % 1,
        F = Math.floor($ * I),
        ue = $ * I - F,
        [fe, ie] = M(L[F]),
        [O, N] = M(L[F + 1]);
      if (Math.hypot(O - fe, N - ie) > y * 2) continue;
      const D = fe + (O - fe) * ue,
        K = ie + (N - ie) * ue;
      (s(D, K, 4.3, "#0d2432"), s(D, K, 2.8, "#ffe284"));
    }
  }
  const p = E ? Math.max(0, (e - f.start) / 1e3) : 2.4;
  if (Vt && E) {
    const m = Math.min(1, p / (_?.digest ? 4.9 : 3.4));
    ((Vt.style.transform = "scaleX(" + m + ")"),
      _?.digest && Me.querySelector(".digest-stop[aria-current=true]")?.style.setProperty("--read", String(m)));
  }
  if (f.at < 0 || (p > 5.6 && !_)) {
    i.restore();
    return;
  }
  const [q, S] = M(f.at),
    B = l.find((m) => m.at === f.at),
    ae = B?.glass ? B.r + 3 : Math.max(19, (B?.r || 15) * 1.4 + 4),
    R = f.color;
  if (q < -100 || q > k + 100 || S < -100 || S > u + 100) {
    i.restore();
    return;
  }
  const H = f.a && f.origin,
    G = f.b && f.alternate,
    X = H >= 0 && H !== f.at ? H : G,
    Y = Math.max(0, Math.min(1, p * 4, _ ? 1 : (5.6 - p) * 1.8));
  if (
    ((i.globalAlpha = Y),
    Number.isInteger(X) && X >= 0 && X !== f.at && !_?.city && !["rise", "crown", "seal"].includes(f.kind))
  ) {
    const [m, I] = M(X),
      W = q - m,
      $ = S - I,
      F = Math.hypot(W, $);
    if (F > ae + 29 && F < Math.max(k, u) * 1.85 && (!a.wrapX || Math.abs(W) < a.w * y * 0.5)) {
      clearNames99(i, n, k, u);
      const ue = Math.min(65, F * 0.23),
        fe = (q + m) * 0.5 + ($ / F) * ue,
        ie = (S + I) * 0.5 - (W / F) * ue,
        O = (K) => [
          (1 - K) * (1 - K) * m + 2 * K * (1 - K) * fe + K * K * q,
          (1 - K) * (1 - K) * I + 2 * K * (1 - K) * ie + K * K * S,
        ],
        N = Math.min(0.34, 32 / F),
        D = 1 - Math.min(0.59, (ae + 9) / F);
      i.beginPath();
      for (let K = 0; K <= 40; K++) {
        const [pe, we] = O(N + ((D - N) * K) / 40);
        K ? i.lineTo(pe, we) : i.moveTo(pe, we);
      }
      ((i.lineWidth = 4),
        (i.strokeStyle = "#09192aa6"),
        i.stroke(),
        i.setLineDash([7, 6]),
        (i.lineDashOffset = -T * 14),
        (i.lineWidth = 2.4),
        (i.strokeStyle = R),
        i.stroke(),
        i.setLineDash([]));
      for (let K = 0; K < 3; K++) {
        let pe = function (oe, ...ne) {
          ((i.fillStyle = oe), i.beginPath(), i.moveTo(ne[0], ne[1]));
          for (let z = 2; z < ne.length; z += 2) i.lineTo(ne[z], ne[z + 1]);
          (i.closePath(), i.fill(), i.stroke());
        };
        const we = E ? (p * 0.46 - K * 0.055 + 1) % 1 : 0.64 - K * 0.06,
          [Pe, Re] = O(N + we * (D - N));
        if (K) {
          (s(Pe, Re, 4 - K, "#132531"), s(Pe, Re, 3 - K, R));
          continue;
        }
        (i.save(), i.translate(Pe, Re), (i.lineWidth = 1.55), (i.strokeStyle = "#152433"));
        const We = h("artTowns").checked,
          qe = zt.v.armies && (f.kind === "fire" || f.kind === "flag"),
          Ie = qe || f.kind === "link",
          Ue = (oe) => {
            const [ne, z] = O(N + Math.max(0, Math.min(1, we + oe)) * (D - N)),
              le = Math.floor((ne - o) / y),
              ke = Math.floor((z - d) / y);
            return le >= 0 && le < a.w && ke >= 0 && ke < a.h && a.terrain[ke * a.w + le] === 0;
          },
          J =
            f.kind === "ship" || ((qe || f.kind === "link" || f.kind === "trade") && Ue(0) && Ue(-0.045) && Ue(0.045));
        if (We && F > ae + 57 && (J || Ie || f.kind === "trade")) {
          let oe = function (xe, He, ..._e) {
            (i.beginPath(), i.moveTo(_e[0], _e[1]));
            for (let se = 2; se < _e.length; se += 2) i.lineTo(_e[se], _e[se + 1]);
            ((i.strokeStyle = xe), (i.lineWidth = He), i.stroke());
          };
          const ne = T * 10.8,
            z = Math.sin(ne),
            le = "#291d29",
            ke = "#ffcc67",
            Se = "#fff3c7";
          (i.scale(W >= 0 ? 1 : -1, 1), (i.globalAlpha *= Math.min(1, 0.35 + we * 6, 0.4 + (1 - we) * 6)));
          const Fe = (xe, ...He) => {
            ((i.strokeStyle = le), (i.lineWidth = 1.45), pe(xe, ...He));
          };
          if (J)
            (oe("#e0fff0", 1.7, -22 + 3 * z, 7, -9, 7, 9, 6),
              i.rotate(0.1 * Math.sin(4 * T)),
              Fe("#8b4028", -15, -2, 0, 0, 16, -3, 9, 6, -10, 6),
              oe(ke, 1.3, -10, 2, 10, 2),
              oe(le, 2, 0, -19, 0, -1),
              Fe(Se, 1, -17, 10, -11, 13, -4, 2, -2),
              Fe(ke, -2, -14, -11, -4, -2, -3),
              Fe(R, 0, -20, -10, -20 + z, -9, -16, 0, -16));
          else if (Ie) {
            (i.beginPath(), i.ellipse(0, 10, 14, 3, 0, 0, A), (i.fillStyle = "#151b287a"), i.fill());
            for (let xe = 0; xe < 4; xe++) {
              const He = xe < 2 ? -7 : 7,
                _e = Math.sin(ne + xe * 2.3),
                se = He + 4 * _e,
                Ge = 8 - Math.max(0, _e) * 4;
              (oe(le, 3.5, He, 2, se, 6, He + _e * 7, Ge + 1), oe("#bc784f", 1.3, He, 2, se, 6, He + _e * 7, Ge));
            }
            (i.translate(0, Math.abs(z) * -1.9),
              Fe("#753527", -7, -4, -14, -6, -20, -1 + z, -15, -1, -17, 4, -10, -1),
              Fe(
                "#c5793d",
                -10,
                -5,
                3,
                -4,
                9,
                -12,
                12,
                -14,
                12,
                -11,
                17,
                -7,
                16,
                -4,
                11,
                -5,
                8,
                3,
                2,
                5,
                -8,
                4,
                -11,
                1,
              ),
              oe(Se, 1.2, 10, -10, 12, -9),
              s(14, -7, 0.9, le),
              Fe(f.a?.color || R, -6, -14, -18, -10 + z, -9, -6, 1, -6, 3, -13),
              Fe("#597889", -5, -6, -4, -14, 2, -14, 4, -6, 0, 1, -3, 1),
              s(0, -16, 4, le),
              s(0, -16, 3, Se),
              oe(le, 1.4, 0, -16, 4, -16),
              oe(le, 2.4, 2, -11, 6, -9, 10, -10),
              oe(ke, 1, 2, -11, 6, -9, 10, -10),
              qe
                ? (oe(le, 2, -6, -2, -6, -24),
                  Fe(f.a?.color || R, -6, -24, -20, -22 + z, -16, -19, -20, -16, -6, -17),
                  s(-11, -20, 1.8, ke))
                : (Fe(Se, -11, -6, 1, -6, 1, 2, -11, 2),
                  oe("#885128", 1, -11, -6, -5, -2, 1, -6),
                  s(-5, -2, 1.7, "#c63425")));
          } else {
            (Fe("#b06437", -14, -6, 14, -6, 11, 5, -11, 5),
              Fe(Se, -13, -6, -11, -14, -6, -16, 6, -16, 11, -14, 13, -6));
            for (const xe of [-7, 0, 7]) oe("#a4754a", 1.6, xe, -14, xe, -6);
            for (const xe of [-8, 8])
              (s(xe, 6, 5, le),
                s(xe, 6, 3.3, ke),
                oe(le, 1.4, xe - 3 * Math.cos(ne), 6 - 3 * z, xe + 3 * Math.cos(ne), 6 + 3 * z));
          }
        } else if (f.kind === "link")
          (i.rotate(Math.sin(T * 4) * 0.14),
            pe("#e6b765", -10, -6, 10, -6, 10, 6, -10, 6),
            pe("#fff1c9", -10, -6, 10, -6, 0, 2),
            s(0, 1, 3, "#a42f31"),
            s(-0.5, 0, 1, "#ffe4a1"));
        else if (f.kind === "ship")
          (i.rotate(Math.sin(T * 4) * 0.14),
            pe("#955e33", -12, 2, 12, 2, 7, 8, -7, 8),
            pe("#fff3c7", 0, -13, 0, 2, -9, 2),
            pe("#96d9d7", 2, -9, 10, 0, 2, 0));
        else if (f.kind === "trade") {
          (pe("#ecbb76", -10, -4, 10, -4, 7, 4, -7, 4), pe("#fff0ce", -10, -4, -7, -11, 6, -11, 10, -4));
          for (const oe of [-6, 6]) (s(oe, 5, 4, "#172936"), s(oe, 5, 1.7, "#ffd586"));
        } else {
          i.scale(W > 0 ? 1 : -1, 1);
          const oe = Math.sin(T * 7) * 2;
          (s(0, 5, 5, "#0b2635"),
            s(0, 5, 3, R),
            pe("#ffdd93", -1, -14, 1, -14, 1, 4, -1, 4),
            pe(f.a?.color || R, 0, -14, -7, -13 + oe, -16, -14 + oe, -12, -9, -16, -4 + oe, -7, -3 + oe, 0, -4),
            s(-5, -9 + oe * 0.4, 2, "#fff6d7"),
            s(0, -15, 2.3, "#ffdb85"));
        }
        i.restore();
      }
    }
    i.restore();
  }
  for (let m = 0; m < 2; m++) {
    const I = (p * 0.72 + m * 0.5) % 1;
    ((i.globalAlpha = (1 - I) * 0.8 * Y), P(q, S, ae + 22 * I, R, 2.6 - I));
  }
  i.globalAlpha = Y;
  const x = q - (B?.glass && !ot.hidden ? B.r * 0.79 : 0),
    w = S - (B?.glass && !ot.hidden ? B.r * 0.62 : ae + 17),
    c = 15;
  if (w > c && x > c && x < k - c && !g.some((m) => m.l < x + c && m.r > x - c && m.t < w + c && m.b > w - c)) {
    (i.save(),
      i.translate(x, w),
      i.scale(1, 1),
      s(0, 0, 15, "#0a202af5"),
      P(0, 0, 14, R, 1.5),
      (i.strokeStyle = R),
      (i.fillStyle = R),
      (i.lineWidth = 2));
    const m = Math.sin(T * 4);
    if (f.kind === "fire") {
      (i.beginPath(),
        i.moveTo(-3, -8),
        i.bezierCurveTo(1, -2, -10, -1, -6, 5),
        i.bezierCurveTo(-2, 12, 11, 7, 6, -4),
        i.lineTo(3, 0),
        i.quadraticCurveTo(4, -6, -3 + m * 2, -8),
        i.fill(),
        s(0.3, 4, 3, "#ffefaf"));
      for (let I = 0; I < 9; I++) {
        const W = (T * 0.9 + I * 0.17) % 1;
        ((i.globalAlpha = Y * (1 - W)), s(Math.sin(I * 2.22 + W) * (12 + 12 * W), -5 - 30 * W, 1.8 - W, R));
      }
    } else
      f.kind === "link" || f.kind === "trade"
        ? (P(-3 + m, 0, 5, R, 2.5), P(3 - m, 0, 5, "#fff4b7", 2))
        : f.kind === "ship"
          ? (i.rotate(0.09 * m),
            i.beginPath(),
            i.moveTo(-9, 3),
            i.lineTo(8, 3),
            i.lineTo(5, 7),
            i.lineTo(-4, 7),
            i.fill(),
            i.beginPath(),
            i.moveTo(-1, -9),
            i.lineTo(6, 1),
            i.lineTo(-1, 1),
            i.fill())
          : f.kind === "flag" || f.kind === "rise"
            ? (i.beginPath(),
              i.moveTo(-5, 8),
              i.lineTo(-5, -7),
              i.stroke(),
              i.lineTo(8, -7 + m * 1.6),
              i.lineTo(5, -3),
              i.lineTo(8, m),
              i.lineTo(-5, 0),
              i.fill())
            : f.kind === "crown"
              ? (i.translate(0, m),
                i.beginPath(),
                i.moveTo(-8, -5),
                i.lineTo(-4, 0),
                i.lineTo(0, -7),
                i.lineTo(4, 0),
                i.lineTo(8, -5),
                i.lineTo(6, 5),
                i.lineTo(-6, 5),
                i.fill())
              : (i.rotate(T * 0.44), i.fillRect(-4, -4, 8, 8), P(0, 0, 8, R));
    i.restore();
  }
  i.restore();
}
const Qe = ar(h("atlasMap"), {
    minimap: h("minimap"),
    paintDuel: yr,
    paintClash: ur,
    rankFront: gr,
    contactWeight: mr,
    onPortraitEvent: (e) => jo.add(e),
    parties: Yo,
    printTown: (e, t) => (t && r.events[t.id - 1] === t ? nn(Nt(t), !0).canvas : yn(e, !0, !0).canvas),
    standardOf: Xa,
    paintStandards: $o,
    tapWild: $r,
    frameOverlay: Yr,
    onBattle: (e, t, a) => pn(e, t, !1, a),
    onContext: (e, t, a) => {
      if (a) return Ja(a, !!t);
      if (!t) return gt(e);
      const n = r.events[e - 1],
        l = r.events[t - 1];
      n?.id !== e || l?.id !== t || n.tick > l.tick || l.tick > r.tick || e >= t || Ja([t, e], !0);
    },
    onNavigate: Va,
    onCell: ii,
  }),
  de = _i({
    cycleDispatch: () => {
      ((Za = -1), (en = 0), re.headline(!0), (be = !0), Lt());
    },
    world: () => r,
    date: ct,
    followed: () => re?.followed,
    editing: () => Ve !== "inspect",
    cancel: () => Ke("inspect"),
    plan: jt,
    select: On,
    redraw: () => {
      be = !0;
    },
    changed: (e, t) => {
      (e && _ && mt(!1),
        t === "formations" && e !== "formations" && Fn.reset(),
        e === "formations" && Fn.update(!0),
        t === "nation" && e !== "nation" && !r.player && !Bt && (Ye = -1),
        e !== "province" && ((qt = 0), (Pn = !1)),
        e === "god" && (da = ""),
        t !== e && (h("feedback").hidden = !0),
        e === "live" && re && re.openPage("news"),
        (be = !0),
        re && xn(),
        (e === "province" || e === "provinces") && va.update(qt, !0));
    },
  });
re = er(h("watchChronicle"), {
  newsBlock: Dr,
  onFront: wr,
  getWorld: () => r,
  onRecord: (e) => kt.openRecord(e),
  onStory: (e) => kt.openStory(e),
  advance: () => Ca(!0),
  onGovernment: (e) => {
    (de.show("government"),
      Gn.open(e, () => {
        (de.show("live"), re.openPage("stories", !1));
      }),
      window.innerWidth < 660 && de.enlarge(!0));
  },
  onFollow: () => {
    ((De.lock = null), wn(), (be = !0));
  },
  onLocate: (e) => {
    if (qt) return;
    const t = ve?.cue?.item,
      a = t?.cell === e ? Nt(r.events[t.record - 1] || t) : null;
    Qe.focusCell(e, a ? { lead: t, peer: a.origin === e ? a.alternate : a.origin } : void 0);
  },
  onJump: (e) => {
    const t = !!qt;
    (de.show(), t && Qe.focusCell(e));
  },
  onPause: () => {
    ((je = !1), (Xe = 0), (be = !0));
  },
});
const Ur = Wi({
  getWorld: () => r,
  doCommand: Zt,
  dialog: wt,
  pick: (e, t) => {
    (Ke("pick", t), (ca = e));
  },
});
let Mt,
  $a = !1;
const kt = qi({
    advance: () => Ca(!0),
    historicalMap: (e, t, a) => Ut.open(r, e, { tick: t, id: a }),
    getWorld: () => r,
    dialog: wt,
    selected: () => Ze,
    openProvinceStory: (e) => {
      (va.openStory(e.provinceId, e.peaceId), Kn(e.provinceId, e.cell, !0));
    },
    watchPair: (e, t) => {
      if (!re.trackStory(e, t)) {
        rt("These courts have no recorded exchange.");
        return;
      }
      (de.show(),
        (ve = In()),
        re.setAutoCamera(!0),
        (je = !0),
        (Dt = 0),
        (Xe = 0),
        (be = !0),
        rt("Smart camera is following both courts."));
    },
    locate: (e, t, a = !1) => {
      if (t) {
        (de.show(), re.holdCamera(), (Ye = e), (Mt = t), ($a = a), (be = !0));
        const n = t.path.map((g) => g % r.w),
          l = t.path.map((g) => Math.floor(g / r.w)),
          o = Math.min(...n),
          d = Math.max(...n) + 1,
          y = Math.min(...l),
          k = Math.max(...l) + 1,
          u = Math.floor((o + d) / 2) + Math.floor((y + k) / 2) * r.w;
        Qe.focusCell(r.wrapX && d - o > r.w / 2 ? e : u, {
          inspect: !0,
          quiet: !0,
          provinceBounds: { left: o, right: d, top: y, bottom: k },
        });
        return;
      }
      (de.show(), re.holdCamera(), Qe.focusCell(e));
    },
  }),
  Fn = or(h("formationWatch"), {
    world: () => r,
    redraw: () => {
      be = !0;
    },
    plan: jt,
    story: (e) => kt.openStory(e),
    enablePacts: () => {
      r.concord ||
        r.scenario ||
        !r.historyBook ||
        (Aa(r),
        (r.revision = (r.revision || 0) + 1),
        (be = !0),
        _t(nt, !0),
        rt("The councils can negotiate new pacts from next spring."));
    },
    locate: (e, t) => {
      if ((re.holdCamera(), !t?.length)) return Qe.focusCell(e, { inspect: !0, zoom: 5.4, quiet: !0 });
      const a = t.map((u) => u % r.w),
        n = t.map((u) => Math.floor(u / r.w)),
        l = Math.min(...a),
        o = Math.max(...a) + 1,
        d = Math.min(...n),
        y = Math.max(...n) + 1,
        k = Math.floor((l + o) / 2) + Math.floor((d + y) / 2) * r.w;
      Qe.focusCell(k, { inspect: !0, quiet: !0, provinceBounds: { left: l, right: o, top: d, bottom: y } });
    },
    advance: () => Ca(!0),
    record: (e) => kt.openRecord(e),
  });
function ei(e, t = !1) {
  (re.holdCamera(), Qe.focusCell(e, { inspect: !0, animate: !t, quiet: !0, provinceBounds: So(r).get(qt)?.bounds }));
}
function Kn(e, t, a = !1) {
  const n = So(r).get(e);
  n && ((qt = e), de.show("province"), ei(t ?? n.cell, a));
}
const va = ir({
  world: () => r,
  page: () => de.page,
  treaty: () => Pn,
  choose: Kn,
  locate: ei,
  inspect: On,
  date: ct,
  record: (e) => {
    kt.openRecord(e) || rt(r.events[e - 1]?.text || "No surviving record.");
  },
  conflict: (e) => {
    kt.openStory(e) || rt("No exact conflict file survives for this settlement.");
  },
});
h("localProvince").onclick = () => Kn(r.region[Ye], Ye);
for (const e of h("provinceLayers").querySelectorAll("button"))
  e.onclick = () => {
    ((Pn = e.id === "pvTreaty"), (be = !0), va.update(qt, !0));
  };
Gn = Ei(h("governmentDesk"), {
  getWorld: () => r,
  onNation: On,
  onRecord: (e) => kt.openRecord(e),
  onArchive: (e) => kt.openGovernment(e),
  onMap: (e) => {
    (de.show(), re.holdCamera(), Qe.focusCell(e, { inspect: !0 }));
  },
});
function Ka(e) {
  (de.show("government"), Gn.open(e));
}
function Va(e) {
  if (!(e && jo.has(e))) {
    if (
      (re?.holdCamera(),
      (Qt = ""),
      (en = 0),
      (be = !0),
      _ &&
        e?.type !== "pointerup" &&
        e?.type !== "pointercancel" &&
        (_.broadcast && Xn(!1), (_.manual = !0), _.m.at >= 0 && !Me.querySelector(".return-focus")))
    ) {
      const t = ge(
        "Recenter",
        () => {
          (_ &&
            ((_.manual = !1),
            (_.m.start = performance.now()),
            _.digest && ((_.ready = !1), (Me.dataset.flying = "yes")),
            (be = !0)),
            t.remove());
        },
        "return-focus",
      );
      Me.querySelector(".scene-head").append(t);
    }
    ve && !_ && !de.page && ua("explore");
  }
}
for (const e of ["pointerdown", "pointerup", "pointercancel", "wheel", "keydown"])
  h("atlasMap").addEventListener(e, Va, { passive: !0 });
for (const e of ["zoomIn", "zoomOut", "fit"]) h(e).addEventListener("click", Va);
function rt(e) {
  e &&
    ((h("feedback").textContent = e),
    (h("feedback").hidden = !1),
    clearTimeout(Io),
    (Io = setTimeout(() => {
      h("feedback").hidden = !0;
    }, 2200)));
}
function an() {
  ((be = !0), (da = ""), (Ea = ""), (Xe = 0));
}
async function _t(e, t = !1, a) {
  const n = r;
  Wa++;
  try {
    const l = qa(),
      o = await St.write(e, l, a);
    return (
      o &&
        n === r &&
        (e === nt && ((Rn = l.world.tick), (Fa = performance.now())),
        t || rt(e === nt ? "Autosave updated." : "Quick save updated.")),
      o
    );
  } catch {
    return (St.flag(e, "unavailable"), !1);
  } finally {
    Wa--;
  }
}
async function Bn(e, t, a = "", n = "") {
  const l = r ? qa() : void 0;
  (e(), Et && bi(), Ke("inspect"), an(), (Rn = -1), de.show(n), !Et && t && (Na = r));
  const o = r,
    d = _t(nt, !0, l);
  (t?.close(), Lt());
  const y = await d;
  o === r && (y ? a && rt(a) : rt("Running in memory. Open Recovery before closing the game."));
}
function _n() {
  return St.issues.has(nt)
    ? window.confirm(
        "This world is unsaved. Export it from Recovery before switching if you want to keep a copy. Switch anyway?",
      )
    : !0;
}
let ti = "",
  ni = -1;
function eo() {
  const e = re.autoCamera,
    t = re.cameraHeld ? "Held" : e ? "Auto" : "Free";
  if (ti !== t) {
    ((ti = t), (be = !0));
    const n = h("cameraQuick");
    (n.setAttribute("aria-pressed", String(e)),
      (n.dataset.mode = t),
      (n.title =
        t === "Held"
          ? "Camera held after moving the map. Tap to resume."
          : e
            ? "Turn off auto camera"
            : "Turn on auto camera"),
      n.setAttribute("aria-label", t === "Held" ? "Resume auto camera" : "Auto camera"),
      (h("cameraLabel").textContent = t));
  }
  const a =
    ve?.cue && ve.cue.item.record === at?.record && Qt && Qt === fn ? Math.round(100 * ve.fractionRemaining) : -1;
  if (ni !== a) {
    ni = a;
    const n = h("smartRead");
    ((n.hidden = a < 0), (n.style.transform = "scaleX(" + Math.max(0, a / 100) + ")"));
  }
}
function un() {
  if ((eo(), de.page === "nations")) {
    const t = r.concord?.votes.length || 0,
      a = r.alliances.length;
    h("pactSummary").textContent =
      (r.concord?.markets.length || 0) +
      " merchant · " +
      a +
      (a === 1 ? " alliance" : " alliances") +
      (t ? " · " + t + (t === 1 ? " vote" : " votes") : "");
  }
  const e = je && !Xt && (!_ || _.broadcast);
  ((h("broadcastStatus").textContent = e ? "On air" : "Paused"),
    h("watchState").classList.toggle("stopped", !e),
    (h("speed").value = ve ? "smart" : String(Jt)),
    h("smartQuick").setAttribute("aria-pressed", String(!!ve)),
    (h("smartQuick").title = ve ? "Smart Mode priorities" : "Enable Smart Mode"),
    (h("activateSmart").hidden = !!ve),
    (h("currentSpeed").textContent = (_?.broadcast ? 1 : (ve?.rate ?? Jt)) + "×"),
    (h("currentSpeed").dataset.smart = ve ? "yes" : "no"),
    (h("speed").title = ve ? "Smart · " + ve.reason + " · " + ve.rate + "×" : "Simulation speed"),
    (h("labels").checked = Nn),
    (h("layer").value = Ft),
    h("pause").setAttribute("aria-pressed", String(!e)),
    (h("pause").querySelector("[data-pause-label]").textContent = e ? "Pause" : "Play"),
    h("pause").setAttribute("aria-label", e ? "Pause simulation" : "Resume simulation"),
    (h("pause").disabled = Xt));
}
(Ta(h("legend0"), 4),
  Ta(h("legend1"), 0),
  h("cityIndex").prepend(ht(3, !0)),
  (h("navPlaces").onclick = () => Cn()),
  h("allSettlements").prepend(ht(1)),
  h("navNations").querySelector("svg").replaceWith(ht(4)),
  h("navProvinces").querySelector("svg").replaceWith(ht(1)));
try {
  h("artTowns").checked = localStorage.getItem("atlas.artPlaces") !== "off";
} catch {}
try {
  h("showArmies").checked = localStorage.getItem("atlas.armies") !== "off";
} catch {}
h("showArmies").onchange = () => {
  try {
    localStorage.setItem("atlas.armies", h("showArmies").checked ? "on" : "off");
  } catch {}
  be = !0;
};
try {
  h("artLand").checked = localStorage.getItem("atlas.landscapes") !== "off";
} catch {}
{
  let e = function (n) {
    if (
      (t.setAttribute("aria-pressed", String(a.checked)),
      (t.title = a.checked ? "Return to daylight" : "Night atlas"),
      n)
    ) {
      be = !0;
      try {
        localStorage.setItem("atlas.night.1", a.checked ? "yes" : "no");
      } catch {}
    }
  };
  const t = document.getElementById("lightSwitch"),
    a = document.getElementById("nightAtlas");
  try {
    a.checked = localStorage.getItem("atlas.night.1") === "yes";
  } catch {}
  ((t.onclick = () => {
    ((a.checked = !a.checked), e(!0));
  }),
    (a.onchange = () => e(!0)),
    e(!1));
}
const Mn = h("artSeasons");
try {
  Mn.checked = localStorage.getItem("atlas.seasons") !== "off";
} catch {}
function to() {
  ((Mn.disabled = !h("artLand").checked), document.body.classList.toggle("season-art", Mn.checked && !Mn.disabled));
}
((Mn.onchange = () => {
  try {
    localStorage.setItem("atlas.seasons", Mn.checked ? "on" : "off");
  } catch {}
  (to(), (be = !0));
}),
  to(),
  (h("artLand").onchange = () => {
    to();
    try {
      localStorage.setItem("atlas.landscapes", h("artLand").checked ? "on" : "off");
    } catch {}
    be = !0;
  }),
  (h("artTowns").onchange = () => {
    En.disabled = !h("artTowns").checked;
    try {
      localStorage.setItem("atlas.artPlaces", h("artTowns").checked ? "on" : "off");
    } catch {}
    be = !0;
  }),
  aa.then(() => {
    be = !0;
  }),
  (h("allSettlements").onclick = h("cityIndex").onclick = () => Cn()),
  (h("inspectPlace").onclick = () => Cn(Number(h("inspectPlace").dataset.place))));
function Jr(e, t) {
  const { kind: a, seed: n } = t,
    l = r.tick % 4,
    o = l === 3,
    d = a === 0,
    y = a === 3 || a === 7,
    k = a === 2 || a === 8,
    u = "#2b2433",
    g = "#ffd476",
    f = "#fff2cb",
    i = o ? "#dce9ec" : n % 2 ? "#b2442f" : "#376279",
    b = ["#91ae53", "#c3a649", "#b6652d", "#b5cdda"][l],
    A = o ? "#607792" : k ? "#264f46" : "#526844",
    M = ["#b6d765", "#8aa947", "#e48437", "#f7f5e2"][l],
    P = v("canvas");
  ((e.width = P.width = 1080), (e.height = P.height = 600));
  let s = P.getContext("2d");
  (s.scale(3, 3), (s.lineJoin = s.lineCap = "round"));
  const { sin: E, cos: T, PI: L } = Math;
  let p = n;
  function q() {
    return ((p = (Math.imul(1664525, p) + 1013904223) >>> 0), p / 4294967296);
  }
  function S(w, c, ...m) {
    (s.beginPath(), s.moveTo(m[0], m[1]));
    for (let I = 2; I < m.length; I += 2) s.lineTo(m[I], m[I + 1]);
    if (c <= 0) {
      if ((s.closePath(), (s.fillStyle = w), s.fill(), !c)) return;
      ((w = u), (c = -c));
    }
    ((s.strokeStyle = w), (s.lineWidth = c), s.stroke());
  }
  function B(w, c, m, I, W = I) {
    ((s.fillStyle = w), s.beginPath(), s.ellipse(c, m, I, W, 0, 0, 2 * L), s.fill());
  }
  function ae(w, c, m, I, W) {
    ((s.fillStyle = w), s.fillRect(c, m, I, W));
  }
  function R(w, c, m) {
    let I = s.createLinearGradient(0, 0, 0, 128);
    return (I.addColorStop(0, w), I.addColorStop(0.62, c), I.addColorStop(1, m), I);
  }
  function H(w, c, m, I) {
    const W = m * 0.21;
    if (m > 29) return spruce92(s, w, c, m, I, o);
    S(u, m * 0.055, w, c, w, c - m * 0.8);
    for (let $ = 0; $ < 3; $++) {
      const F = c - m * (0.08 + 0.23 * $),
        ue = W * (1 - 0.24 * $);
      (S(I, 0, w - ue, F, w, F - m * 0.46, w + ue, F, w + ue * 0.48, F - 2, w, F + 1),
        S(o ? f : "#f5dc854e", 0, w - ue, F, w, F - m * 0.46, w - ue * 0.18, F - 3, w - ue * 0.54, F - 5));
    }
  }
  const G = n % 2,
    X = G ? 76 : 281;
  ae(
    R(
      ...[
        ["#486d89", "#eba59d", "#ffe1ab"],
        ["#267899", "#8dccce", "#ffdda6"],
        ["#6b465e", "#f49869", "#ffe29a"],
        ["#37507a", "#97b3cd", "#ffdaaa"],
      ][l],
    ),
    0,
    0,
    360,
    200,
  );
  for (let w = 6; w > 0; w--) B("#fff1b614", X, 52, 17 + w * 6);
  B("#fff8cd", X, 52, 18);
  for (let w = 0; w < 24; w++) {
    const c = q() * 380 - 15,
      m = 12 + q() * 72,
      I = q() * 21;
    (B("#fff8db78", c, m, I, 1.4), B("#fff7e382", c + 4, m - 1, I * 0.5, 2.3));
  }
  for (let w = 0; w < 15; w++) {
    const c = w * 32 - 36,
      m = y ? 30 + q() * 52 : 58 + q() * 39;
    (S("#71728b", 0, c - 62, 128, c - 21, m + 21, c - 16, m + 19, c, m, c + 46, 121),
      S(o ? "#aebdd1" : "#596380", 0, c, m, c + 61, 125, c + 13, 117, c + 5, m + 31, c - 4, m + 10),
      (y || o) &&
        S(
          "#fff4db",
          0,
          c - 23,
          m + 24,
          c,
          m,
          c + 17,
          m + 17,
          c + 5,
          m + 12,
          c + 6,
          m + 21,
          c - 5,
          m + 11,
          c - 8,
          m + 17,
          c - 9,
          m + 14,
        ));
  }
  for (let w = 0; w < 3; w++) {
    const c = ["#566677", "#405569", A][w];
    for (let m = 0; m < 365; m += 3) {
      let I = 101 + w * 13 + E(m * 0.023 + w * 4 + n) * 9;
      (ae(c, m, I, 4, 96), H(m, I + 4, q() * (k ? 29 : 15) + 5, c));
    }
  }
  if (d) {
    ae("#206984", 0, 112, 360, 88);
    for (let w = 0; w < 390; w++) {
      const c = q() * 360,
        m = 112 + q() * 88;
      ae(Math.abs(c - X) < q() * 41 ? "#ffe5b377" : w % 2 ? "#65d2ca7a" : "#0b3d6380", c, m, q() * 24 + 1, q() * 1.9);
    }
  } else {
    S(b, 0, 0, 133, 84, 124, 200, 137, 301, 119, 360, 140, 360, 200, 0, 200);
    for (let w = 0; w < 26; w++) S(o ? "#f3ffff88" : "#ffe28f66", 2, 114 + w * 6, 134, -300 + w * 40, 201);
    S(o ? "#fff8ed" : "#f8d994", 0, 175, 141, 192, 141, 223, 158, 213, 163, 273, 200, 190, 200, 204, 159);
  }
  function Y(w, c, m, I) {
    (ae(u, w - 1, c - 1, m + 2, I + 2), ae("#f1cc92", w, c, m, I), ae("#a5745d", w + m * 0.62, c, m * 0.38, I));
    for (let W = 0; W < I - 2; W += 4)
      (ae("#83483f6b", w + (W % 3) * 2, c + W, m * 0.21, 1), ae("#ffe5b756", w + m * 0.7, c + W + 1, m * 0.2, 1));
    for (let W = 6; W < I - 4; W += 12)
      for (let $ = 4; $ < m - 3; $ += 8) (ae(u, w + $, c + W, 3, 6), ae(g, w + $ + 0.7, c + W + 2, 1.4, 3));
  }
  function x(w, c, m, I, W) {
    Y(w - m / 2, c - I, m, I);
    const $ = c - I;
    if (W) {
      Y(w - m / 2 - 2, $ - 4, m + 4, 7);
      for (let F = -1; F <= 1; F++) Y(w + F * m * 0.43 - 2, $ - 9, 4, 5);
    } else {
      (S(i, -1.4, w - m * 0.68, $ + 2, w, $ - m * 1.31, w + m * 0.68, $ + 2),
        S("#33273966", 0, w, $ - m * 1.27, w + 2, $, w + m * 0.57, $),
        S(f, 1.2, w - m * 0.57, $, w, $ - m * 1.26));
      for (let F = 4; F < m; F += 4) S("#29213663", 0.9, w - F * 0.5, $ - m * 1.26 + F, w + F * 0.5, $ - m * 1.26 + F);
    }
  }
  if ((d || B("#34233266", 181, 145, 62, 7), a === 3)) {
    S("#4b475d", -1, 103, 161, 139, 125, 208, 113, 253, 152, 214, 148, 201, 155, 157, 148);
    for (let c = 0; c < 9; c++) S("#b49c89", 1.5, 141 + c * 10, 134, 121 + c * 11, 147);
    const w = (n >>> 15) & 3;
    (w !== 0 && x(153, 133, 21, 46, w === 2),
      w === 3 && x(205, 133, 21, 49, !0),
      x(180, 127, 28, w === 0 ? 60 : 52, w === 0),
      Y(138, 111, 85, 28),
      x(139, 142, 16, 32, w % 2 === 0),
      x(220, 142, 16, 32, w % 2 === 0));
    for (let c = 149; c < 215; c += 8) Y(c, 106, 5, 5);
    (B(u, 180, 129, 9), ae(u, 171, 129, 18, 12));
    for (let c = 174; c < 189; c += 3) ae("#d69049", c, 125, 1, 5);
    (S(u, 1.6, 180, 65, 180, 26), B(g, 180, 26, 2));
  } else if (a === 6) {
    mill92(s, o);
  } else if (a === 2) {
    Y(131, 100, 97, 45);
    for (let w = 104; w < 144; w += 5) S("#5a332d", 1, 132, w, 227, w);
    (Y(196, 61, 9, 31), S(i, -2, 121, 105, 151, 72, 207, 72, 239, 105));
    for (let w = 0; w < 5; w++) S("#fff2bc73", 1, 153 + w * 13, 74, 182 + w * 13, 104);
    (S("#ca8050", -1.5, 127, 145, 127, 105, 151, 73, 177, 105, 177, 145),
      S(f, 3, 120, 108, 151, 72, 180, 105, 237, 105));
    for (let w of [133, 165, 187, 210])
      (ae(u, w, 114, 10, 14), ae(g, w + 1, 115, 8, 12), ae(u, w + 4, 115, 1, 13), ae(u, w, 120, 10, 1));
    (ae(u, 146, 119, 13, 26), B(u, 151, 99, 6), B(f, 151, 99, 4));
    for (let w = 0; w < 8; w++) {
      let c = 222 + (w % 4) * 9,
        m = 145 - Math.floor(w / 4) * 8;
      (B(u, c, m, 5), B("#ddb37a", c, m, 4), B("#754637", c, m, 2));
    }
  } else if (a === 1)
    for (let w = -1; w <= 1; w++) {
      const c = 179 + w * 43,
        m = 137 + Math.abs(w) * 8;
      ae(u, c - 22, m, 44, 5);
      for (let I = -1; I <= 1; I += 2) ae("#593b32", c + I * 15, m + 4, 3, 9);
      for (let I = 0; I < 9; I++) {
        const W = 19 - I * I * 0.18;
        (B("#643933", c, m - I * 5 - 3, W, 6),
          B("#eb9e35", c, m - I * 5 - 4, W - 1, 4.4),
          B("#ffe58d", c - W * 0.3, m - I * 5 - 6, W * 0.52, 1.5));
      }
      B(u, c, m - 7, 4.5, 6);
    }
  for (let w = 0; w < 22; w++) {
    const c = q() * 83;
    H(w % 2 ? c : 360 - c, 155 + q() * 50, q() * 88 + 23, w % 3 ? "#193d40" : "#285151");
  }
  if (!d)
    for (let w = 0; w < 370; w++) {
      const c = q() * 360,
        m = 158 + q() * 52;
      if (Math.abs(c - 202) < (m - 154) * 0.86) continue;
      const I = q() * 14;
      (S(w % 2 ? A : M, 1.4, c, m, c + 2, m - I),
        w % 3 === 1 &&
          B(o ? f : a === 1 ? "#c2a4f3" : w % 2 ? "#ffb34c" : "#ffe6cb", c + 2, m - I, 1.5, a === 1 ? 3.6 : 1.5));
    }
  return (
    (s = e.getContext("2d")),
    s.scale(3, 3),
    (s.lineCap = s.lineJoin = "round"),
    (w) => {
      if ((s.drawImage(P, 0, 0, 360, 200), a === 6)) {
        (s.save(), s.translate(177, 82), s.rotate((n % 11) + w * 0.62));
        for (let c = 0; c < 4; c++) {
          (s.rotate(L / 2), S(u, 3, 0, 0, 0, -67), S(f, -1.5, 0, -21, 14, -28, 12, -66, 0, -66));
          for (let m = -29; m > -66; m -= 6) S("#835139", 1, 0, m, 12, m);
        }
        (B(u, 0, 0, 7), B(g, 0, 0, 4), s.restore());
      } else if (a === 3)
        for (let c = 0; c < 29; c++) {
          let m = 28 + E(c * 0.22 - w * 3) * c * 0.12;
          (ae((n >>> 15) & 3 ? "#b7372e" : "#137d86", 181 + c, m, 1.2, 14 - Math.max(0, c - 21)),
            ae(g, 181 + c, m + 2, 1.3, 1.3));
        }
      else if (a === 2) {
        for (let c = 0; c < 8; c++) {
          let m = (w * 0.22 + c / 8) % 1;
          ((s.globalAlpha = 0.69 * (1 - m)), B(f, 201 + m * 18 + E(7 * m + w) * 4, 60 - 44 * m, 3 + m * 8, 3 + m * 4));
        }
        s.globalAlpha = 1;
      } else if (a === 1) {
        if (!o)
          for (let c = 0; c < 7; c++) {
            const m = 183 + E(w * 1.16 + c * 4) * 79,
              I = 94 + T(w * 2.1 + c * 5) * 28;
            (B(f, m, I - 3, 2 + E(w * 15), 2), B(u, m, I, 3.6, 2.4), ae(g, m - 1, I - 2, 1.8, 4));
          }
      } else {
        if (d)
          for (let c = 0; c < 43; c++)
            ae("#fff0b899", 101 + ((n + c * 47) % 166), 119 + ((c * 13) % 78), 6 + E(c + w * 2) * 5, 1);
        (s.save(),
          s.translate(180, a === 7 ? 76 : a >= 9 ? 135 : 147),
          s.scale(d ? 5.3 : a === 7 ? 4 : 6, d ? 5.3 : a === 7 ? 4 : 6),
          t.render(s, w),
          s.restore());
      }
      if (o)
        for (let c = 0; c < 76; c++) B("#fffaffba", (n + c * 59 + E(c + w) * 6) % 360, (n + c * 53 + w * 17) % 200, 1);
    }
  );
}
function ai() {
  const e = zt;
  if (!e || e.w !== r || !h("artTowns").checked || !h("artLand").checked) return [];
  const t = new Set(),
    a = [],
    n = [];
  for (const l of e.v.accents?.moving || [])
    e.reserved.some((o) => l.x >= o.l && l.x <= o.r && l.y >= o.t && l.y <= o.b) ||
      ((t.has(l.kind) ? n : a).push(l), t.add(l.kind));
  return a.concat(n, e.v.accents?.nearby?.(a.concat(n)) || []);
}
function Xr(e, t) {
  const a = ai();
  if (!a.length) return;
  const n = ge(
    "Scenery",
    () => {
      (t.close(), oi(a[0], a, !0));
    },
    "wildLink",
  );
  ((n.dataset.count = " " + a.length), (n.title = "Browse the illustrated countryside in view"), e.append(n));
}
function $r(e, t) {
  if (!e || _ || de.page || Et || Je?.active || Ve !== "inspect" || ut(t) || document.body.classList.contains("clean"))
    return !1;
  const a = ai();
  let n,
    l = 1 / 0;
  for (const o of a) {
    if (o.near) continue;
    const d = Math.hypot(e.x - o.x, e.y - o.y);
    d < l && (d <= 19 || (e.x >= o.r.l && e.x <= o.r.r && e.y >= o.r.t && e.y <= o.r.b)) && ((n = o), (l = d));
  }
  return n ? (oi(n, a), !0) : !1;
}
function mill92(t, h) {
  (t.save(), (t.lineCap = t.lineJoin = "round"));
  const a = "#342634",
    u = "#733b28",
    s = "#ffe7ae",
    d = "#fff6d3",
    b = "#ea982f";
  function n(e, l, ...i) {
    (t.beginPath(), t.moveTo(i[0], i[1]));
    for (let r = 2; r < i.length; r += 2) t.lineTo(i[r], i[r + 1]);
    (l <= 0 && (t.closePath(), (t.fillStyle = e), t.fill()),
      l !== 0 && ((t.lineWidth = Math.abs(l)), (t.strokeStyle = l < 0 ? a : e), t.stroke()));
  }
  function o(e, ...l) {
    ((t.fillStyle = e), t.fillRect(...l));
  }
  function f(e, l, i, r, g = r) {
    (t.beginPath(), t.ellipse(l, i, r, g, 0, 0, 7), (t.fillStyle = e), t.fill());
  }
  function m(e, l, i, r) {
    (o(a, e - 2, l - 2, i + 4, r + 4),
      o(b, e, l, i, r),
      o(d, e, l, i * 0.68, r * 0.5),
      o(u, e + i * 0.5, l, 1, r),
      o(u, e, l + r * 0.5, i, 1),
      o(a, e - 4, l + r + 2, i + 8, 2));
  }
  for (let e of [78, 235]) {
    let l = e,
      i = 151;
    for (let r = 0; r < 5; r++)
      (n(u, 3, l, i, l, i - 13),
        n(a, 2, l, i - 3, l + 10, i - 6),
        n(s, 1, l, i - 4, l + 10, i - 7),
        (l += 10),
        (i -= 2));
  }
  (o(a, 201, 114, 41, 31), o("#af6143", 202, 114, 38, 28));
  for (let e = 202; e <= 239; e += 6) o(u, e, 115, 2, 28);
  n(h ? d : "#bd4527", -2, 196, 119, 216, 95, 232, 96, 248, 119);
  for (let e = 0; e < 4; e++) n("#67313177", 1, 216 - e * 4, 99 + e * 5, 232 + e * 3, 100 + e * 5);
  (n(d, 2, 200, 117, 246, 117), m(222, 124, 8, 10));
  const c = t.createLinearGradient(143, 0, 213, 0);
  for (const [e, l] of [
    [0, "#eeb179"],
    [0.32, "#fff1c7"],
    [0.55, "#f8d495"],
    [0.56, "#d39462"],
    [0.8, "#b56f45"],
    [1, "#874535"],
  ])
    c.addColorStop(e, l);
  n(c, -2.4, 141, 144, 157, 75, 197, 75, 213, 144, 189, 148, 158, 147);
  for (let e = 0; e < 14; e++) {
    let l = 79 + e * 4.8;
    for (let i = 0; i < 5; i++) {
      let r = 159 - e + ((e * 7 + i * 9) % 41);
      o((e + i) % 3 ? "#ffd89788" : "#77352a52", r, l, 4 + (i % 4), 1.35);
    }
  }
  (n(a, 2.4, 177, 48, 177, 33, 186, 33),
    f(b, 177, 33, 2.4),
    n("#b32c26", -1, 178, 35, 198, 35, 194, 38, 199, 42, 178, 41),
    n(h ? d : "#315b72", -2.5, 146, 77, 156, 69, 162, 55, 177, 42, 193, 56, 197, 68, 208, 77),
    n("#19253980", 0, 177, 43, 192, 56, 197, 69, 206, 76, 186, 76));
  for (let e = 0; e < 4; e++) n("#20193288", 1.5, 162 - e * 3, 56 + e * 5, 192 + e * 3, 56 + e * 5);
  (n(d, 1.6, 151, 74, 158, 69, 164, 55, 175, 46),
    n(u, 3, 157, 80, 197, 80),
    m(184, 87, 7, 9),
    m(162, 87, 6, 9),
    n(u, -1.6, 134, 110, 159, 114, 196, 114, 220, 110, 216, 115, 196, 119, 155, 119, 137, 115));
  for (let e = 0; e <= 12; e++) {
    let l = 135 + e * 7,
      i = 114 - Math.max(0, Math.abs(177 - l) - 20) * 0.19;
    (n(a, 1.8, l, i, l, i - 10), n(s, 0.75, l + 1, i - 3, l + 1, i - 9));
  }
  (n(a, 2.5, 134, 100, 156, 104, 197, 104, 220, 100), n(s, 1.1, 134, 99, 156, 103, 197, 103, 220, 99));
  for (let e of [0, 1]) n(a, 3, e ? 215 : 140, 114, e ? 207 : 147, 128);
  (f(a, 170, 130, 9), o(a, 161, 130, 18, 17), o(u, 163, 129, 14, 17));
  for (let e = 165; e <= 175; e += 3) o("#db9058", e, 129, 1, 16);
  (o(a, 163, 132, 14, 2), o(a, 163, 141, 14, 2), m(191, 125, 7, 10));
  for (let [e, l] of [
    [145, 138],
    [134, 142],
    [154, 145],
    [209, 143],
  ])
    (f(a, e, l, 7, 8), f(b, e, l, 6, 7), f(u, e, l, 4, 5), f("#efb567", e, l, 2.6, 3));
  t.restore();
}
function spruce92(t, h, a, u, s, d) {
  (t.save(), t.translate(h, a), t.scale(u / 90, u / 90));
  const b = d ? "#edf7fe" : "#c8cf85",
    n = d ? "#62809b" : "#28524f";
  function o(f, m, ...c) {
    (t.beginPath(), t.moveTo(c[0], c[1]));
    for (let e = 2; e < c.length; e += 2) t.lineTo(c[e], c[e + 1]);
    m ? ((t.strokeStyle = f), (t.lineWidth = m), t.stroke()) : (t.closePath(), (t.fillStyle = f), t.fill());
  }
  (o("#382e31", 3.7, 0, 0, 0.5, -78), o("#bf8353", 1, -1, -1, -1, -38));
  for (let f = 0; f < 6; f++) {
    let m = 1 - f * 0.12,
      c = Math.cos(h * 7 + f * 4);
    (t.save(),
      t.translate(c * 0.79, -5 - 12 * f),
      t.scale(m, 1),
      o(
        "#122f35",
        0,
        0,
        -27,
        -6,
        -16,
        -10,
        -12,
        -7,
        -13,
        -14,
        -8,
        -11,
        -9,
        -20,
        0,
        -13,
        -2,
        -16,
        2,
        -7,
        -1,
        -9,
        3,
        -1,
        0,
        6,
        3,
        4,
        -1,
        15,
        2,
        12,
        -1,
        20,
        0,
        12,
        -8,
        15,
        -7,
        7,
        -13,
        10,
        -12,
        4,
        -18,
      ),
      o(s, 0, 0, -26, -7, -13, -4, -15, -13, -6, -9, -8, -15, -2, -6, -5, -7, -2, 1, -5, 10, -2, 7, -7, 15, -3, 2, -17),
      o(n, 0, 0.5, -22, 5, -14, 3, -16, 10, -7, 3, -11, 8, -5, 0, -8),
      o(d ? "#c6ddeb" : "#739565", 0, -0.2, -25, -6, -13, -4, -15, -11, -7, -8, -9, -15, -3, -3, -8, -5, -4, -1, -7),
      o(b, 1.15, -10, -7, -5, -12, -6, -11, -1, -20),
      o(b, 0.7, 2, -12, 5, -10, 4, -11, 10, -7),
      t.restore());
  }
  t.restore();
}
function gallery92(t, h, a, u) {
  if (h.length < 2) return () => {};
  const s = document.createElement("div");
  ((s.className = "wildStrip" + (h.length <= 5 ? " few92" : "")), s.setAttribute("aria-label", "Local scenery"));
  for (const [d, b] of h.entries()) {
    const n = document.createElement("button"),
      o = document.createElement("canvas");
    ((n.type = "button"),
      (n.title = a[b.kind]),
      n.setAttribute("aria-label", n.title + " · " + (d + 1)),
      (o.width = 156),
      (o.height = 104));
    const f = o.getContext("2d");
    (f.translate(78, 65),
      f.scale(b.kind === 0 ? 2.8 : 3.36, 3.36),
      (f.lineCap = f.lineJoin = "round"),
      b.render(f, 0),
      n.append(o),
      (n.onclick = () => u(d)),
      s.append(n));
  }
  return (
    t.insertBefore(s, t.children[1]),
    (d) => {
      const b = s.children[d];
      for (const n of s.children) n.setAttribute("aria-pressed", String(n === b));
      requestAnimationFrame(() => {
        s.isConnected && (s.scrollLeft = b.offsetLeft - (s.clientWidth - b.offsetWidth) * 0.5);
      });
    }
  );
}
function oi(e, t, a = !1) {
  const n = r;
  wt("Countryside", (l, o) => {
    o.classList.add("wildView");
    let d = t.indexOf(e),
      y,
      k,
      u = 0,
      g = 0,
      f = !1;
    const i = [
        "Under sail",
        "Hillside apiary",
        "Timber lodge",
        "Mountain keep",
        "",
        "",
        "Windmill",
        "Eagle flight",
        "Woodland deer",
        "Hillside vineyard",
        "Apple orchard",
        "Dovecote",
      ],
      b = v("div"),
      A = v("canvas"),
      M = v("div"),
      P = v("strong"),
      s = v("span"),
      E = v("div"),
      T = v("div");
    ((A.className = "wildArt"),
      (M.className = "wildPanel"),
      (b.className = "wildTop"),
      (E.className = "wildActions"),
      (T.className = "wildControls"));
    const L = Oe("‹", () => H(-1)),
      p = Oe("›", () => H(1)),
      q = v("span"),
      S = Oe("Pause", () => {
        ((f = !f), (S.textContent = f ? "Play" : "Pause"), (u = 0), ae());
      });
    (L.setAttribute("aria-label", "Previous landscape"),
      p.setAttribute("aria-label", "Next landscape"),
      b.append(P, s),
      T.append(L, q, p, S),
      M.append(b, E, T),
      l.append(A, M),
      (o.querySelector("header button").onclick = () => {
        (o.close(), a && Cn());
      }));
    function B(G) {
      ((y = 0),
        !(!o.open || document.hidden || f || !ze() || n !== r) &&
          (G - u >= 42 && ((g += u ? Math.min(0.1, (G - u) / 1e3) : 0), (u = G), k(g)), ae()));
    }
    function ae() {
      !y && ze() && !f && (y = requestAnimationFrame(B));
    }
    (document.addEventListener("visibilitychange", ae),
      o.addEventListener(
        "close",
        () => {
          (cancelAnimationFrame(y), document.removeEventListener("visibilitychange", ae));
        },
        { once: !0 },
      ));
    let R;
    ((A.onpointerdown = (G) => {
      (A.setPointerCapture(G.pointerId), (R = G.clientX));
    }),
      (A.onpointerup = (G) => {
        Math.abs(G.clientX - R) > 34 && H(G.clientX < R ? 1 : -1);
      }),
      (o.onkeydown = (G) => {
        (G.key === "ArrowLeft" || G.key === "ArrowRight") && (G.preventDefault(), H(G.key === "ArrowLeft" ? -1 : 1));
      }));
    const choose92 = gallery92(M, t, i, (idx) => H(idx - d));
    function H(G) {
      d = (d + G + t.length) % t.length;
      choose92(d);
      const X = t[d],
        Y = X.at,
        x = Ae(n.owner[Y]),
        w = n.regions.find((F) => F.id === n.region[Y])?.name,
        c = (F) => {
          let ue = Math.abs((Y % n.w) - (F % n.w));
          return Math.hypot(n.wrapX ? Math.min(ue, n.w - ue) : ue, Math.floor(Y / n.w) - Math.floor(F / n.w));
        },
        m = n.cities
          .filter((F) => !F.dormant)
          .sort((F, ue) => c(F.cell) - c(ue.cell))
          .slice(0, 3),
        I = [];
      for (let F = n.events.length - 1; F >= 0 && I.length < 24; F--) {
        const ue = n.events[F];
        ue.id === F + 1 &&
          ue.tick <= n.tick &&
          !["intent", "world", "fleet"].includes(ue.kind) &&
          m.some((fe) => It(ue) === fe.cell) &&
          I.push(ue.id);
      }
      ((P.textContent = i[X.kind]),
        s.replaceChildren(),
        X.near && s.append("Nearby · "),
        x?.flag && s.append(At(x)),
        s.append([w || x?.name || n.mapName, ct(n.tick)].join(" · ")),
        A.setAttribute("aria-label", P.textContent + " · " + s.textContent),
        (q.textContent = d + 1 + " / " + t.length),
        (L.disabled = p.disabled = t.length < 2),
        (S.hidden = !ze()),
        E.replaceChildren());
      const W = (F) => {
          n !== r || !o.open || (o.close(), mt(!1), de.show(), F());
        },
        $ = v("div");
      (($.className = "wildCities"), m.length && E.append(v("small", "Nearest towns"), $));
      for (const F of m) {
        const ue = pt(n, F),
          fe = Oe("", () => W(() => dt(F)));
        (fe.append(ht(ue.index, !0), v("span", ue.name)), $.append(fe));
      }
      if (I.length) {
        const F = n.events[I[0] - 1],
          ue = m.find((ie) => It(F) === ie.cell),
          fe = ge("", () => W(() => gt(F.id, I)), "wildNews");
        (fe.append(v("small", "▷  " + pt(n, ue).name + " · " + ct(F.tick)), v("span", F.text)), E.append(fe));
      }
      ((g = u = 0),
        (k = Jr(A, X)),
        k(0),
        ae(),
        G && ze() && A.animate && A.animate([{ opacity: 0.48 }, { opacity: 1 }], { duration: 215 }));
    }
    H(0);
  });
}
function Cn(e, t = {}) {
  const a = r,
    n = h("artTowns").checked,
    l = zt?.w === a ? zt : null,
    o =
      t.here ??
      (l
        ? l.sites
            .filter(
              (f) =>
                f.glass ||
                (f.x >= 0 &&
                  f.x < l.width &&
                  f.y >= 0 &&
                  f.y < l.height &&
                  !l.reserved.some((i) => f.x > i.l && f.x < i.r && f.y > i.t && f.y < i.b)),
            )
            .sort((f, i) => {
              const b = (A) => (A.glass ? -1 : Math.hypot(A.x - l.width * 0.5, A.y - l.height * 0.42));
              return b(f) - b(i);
            })
            .map((f) => f.at)
        : []),
    d = new Map(o.map((f, i) => [f, i])),
    y = (f) => f.n?.name || "Unclaimed",
    k = (f) => String(f).normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase(),
    u = a.cities.filter((f) => !f.dormant).map((f) => ({ ...pt(a, f), c: f, zone: ja(a, f.cell).label, log: [] })),
    g = new Map(u.map((f) => [f.c.cell, f]));
  for (let f = a.events.length - 1; f >= 0; f--) {
    const i = a.events[f];
    if (i.id !== f + 1 || i.tick > a.tick || i.kind === "intent") continue;
    const b = g.get(It(i));
    b && b.log.length < 32 && b.log.push(i);
  }
  for (const f of u)
    ((f.outside = n && h("focusPortrait").checked ? Qe.district85(a, f.c.cell, true) : ""),
      (f.key = k([f.name, f.outside, f.c.atlasName, f.province, y(f), f.zone, f.kind, f.monumentName].join(" "))),
      (f.recent = f.log[0]?.tick >= a.tick - 11));
  (u.sort((f, i) => +(i.kind === "Capital") - +(f.kind === "Capital") || f.name.localeCompare(i.name)),
    wt("Places", (f, i) => {
      i.classList.add("gazetteer");
      const b = v("div", void 0, "folio-tools"),
        A = v("div", void 0, "folio-grid"),
        M = v("input");
      ((M.type = "search"),
        (M.autocomplete = "off"),
        (M.value = t.query || ""),
        (M.placeholder = "Find a place"),
        M.setAttribute("aria-label", M.placeholder));
      const P = v("div", void 0, "folio-tabs"),
        s = v("span"),
        E = v("div", void 0, "folio-status"),
        T = {
          All: () => !0,
          "In view": (ie) => d.has(ie.c.cell),
          ...(u.some((ie) => ie.monumentName) ? { Landmarks: (ie) => !!ie.monumentName } : {}),
          ...(n && h("focusPortrait").checked ? { Districts: (x) => !!x.outside } : {}),
          Recent: (ie) => ie.recent,
          Capitals: (ie) => ie.kind === "Capital",
          Coast: (ie) => ie.zone === "Coast",
          River: (ie) => ie.zone === "River",
          Occupied: (ie) => a.owner[ie.c.cell] && a.title[ie.c.cell] && a.owner[ie.c.cell] !== a.title[ie.c.cell],
        };
      let L = Object.hasOwn(T, t.mode) ? t.mode : "All",
        p = [],
        q = t.scroll || 0,
        S,
        B;
      function ae() {
        return { mode: L, area: W.read(), here: o, query: M.value, scroll: A.scrollTop };
      }
      function R() {
        (i.close(), mt(!1), de.show());
      }
      function H(ie) {
        (R(),
          dt(ie.c),
          L === "Districts" && _?.district?.(true),
          L === "Landmarks" &&
            _?.city === ie.c &&
            h("focusPortrait").checked &&
            Me.querySelector(".monument-open")?.click());
      }
      const G = ge(
        "",
        () => {
          const ie = ae(),
            O = new Set(p.map((K) => K.c)),
            N = [];
          let D = p[0]?.c;
          for (; D && N.length < (L === "Landmarks" ? p.length : 8);)
            (N.push(D), O.delete(D), (D = O.size ? qn(D).find((K) => O.has(K)) : null));
          N.length < 2 ||
            (R(), dt(N[0], [], { route: N, index: 0, elapsed: 0, enlarged: !1, atlas: ie, paused: !ze() }));
        },
        "folio-tour",
      );
      for (const ie of Object.keys(T)) {
        const O = Oe(ie, () => {
          ((L = ie), $());
        });
        (ie === "In view" && ((O.className = "in-view"), (O.disabled = !o.length)), P.append(O));
      }
      const X = v("div", void 0, "folio-search"),
        Y = ge(
          "Clear",
          () => {
            ((M.value = ""), (L = "All"), W.reset(), $());
          },
          "folio-clear",
        );
      (X.append(M, Y),
        E.append(s, G),
        Xr(E, i),
        b.append(X, P, E),
        dock102(i, b, X),
        A.setAttribute("aria-label", "Matching places"),
        (A.tabIndex = 0));
      const x = new Map();
      function w() {
        (S?.disconnect(), cancelAnimationFrame(B), (B = 0), x.clear());
      }
      i.addEventListener("close", w, { once: !0 });
      function c() {
        if (((B = 0), !i.open || !x.size || !ze() || document.hidden)) return;
        const ie = performance.now();
        for (const O of x.values()) ie - (O.last || 0) >= 100 && (O.paint(ie / 1e3), (O.last = ie));
        B = requestAnimationFrame(c);
      }
      function m() {
        !B && x.size && ze() && (B = requestAnimationFrame(c));
      }
      (document.addEventListener("visibilitychange", m),
        i.addEventListener("close", () => document.removeEventListener("visibilitychange", m), { once: !0 }));
      function I(ie, O, N, D, K, pe) {
        const we = document.createElement("select");
        ((we.className = "travelArea"), we.setAttribute("aria-label", "Region for landmark tour"));
        const Pe = new Map();
        for (const [qe, Ie] of Object.entries(
          {
            earth: {
              "North America":
                "Salem|Spokane|Victoria|Monterey|Dawson|Onondaga|Bawating|Québec|Chillicothe|Moose Factory|Cahokia",
              Mesoamerica: "Tenochtitlan|Veracruz|Tikal|Zacatecas",
              "South America":
                "Cusco|Quito|Tiwanaku|Santiago|Santa Fe de Bogotá|Rio de Janeiro|Manaus|Recife|Buenos Aires|Cayenne",
              Europe:
                "Toledo|Lisbon|Bordeaux|London|Bruges|Venice|Cologne|Belgrade|Gdańsk|Athens|Istanbul|Moscow|Kazan",
              Africa: "Kangaba|Timbuktu|Kaolack|Benin City|Fez|Mbanza Kongo|Kilwa|Tete|Mapungubwe|Antananarivo|Cairo",
              "Western Asia": "Damascus|Medina|Baghdad|Isfahan|Mashhad|Samarkand|Tbilisi",
              "South Asia": "Multan|Delhi|Dhaka|Bidar|Thanjavur|Kathmandu",
              "East Asia": "Beijing|Nanjing|Chengdu|Guangzhou|Shenyang|Nara|Edo|Hakodate|Seoul|Aigun",
              "SE Asia": "Trowulan|Malacca|Manila|Ternate|Angkor",
              Oceania: "Sydney|Melbourne|Perth|Cairns|Wellington",
              Siberia: "Tobolsk|Irkutsk",
            },
            europe: {
              "British Isles": "London|York|Edinburgh|Dublin",
              "Western Europe": "Paris|Brussels|Rouen|Rennes|Bordeaux|Dijon|Toulouse|Amsterdam|Orléans|Marseille",
              "Nordic & Baltic": "Stockholm|Oslo|Malmö|Aarhus|Copenhagen|Riga",
              Alps: "Bern|Innsbruck|Grenoble|Chambéry|Munich|Turin",
              "Central Europe":
                "Prague|Nuremberg|Stuttgart|Cologne|Dresden|Hanover|Berlin|Stettin|Poznań|Kraków|Gdańsk|Warsaw",
              "Danube & south": "Vienna|Buda|Zagreb|Cluj|Belgrade|Ioannina",
              "Italy & islands": "Milan|Venice|Rome|Florence|Naples|Palermo|Cagliari|Ajaccio",
              Iberia: "Seville|Zaragoza|Barcelona|Lisbon|Santiago|Madrid",
            },
          }[ie] || {},
        ))
          for (const Ue of Ie.split("|")) Pe.set(Ue, qe);
        const Re = (qe) => Pe.get(qe.c.atlasName || qe.c.name) || "Other",
          We = new Set(O.filter((qe) => qe.monumentName).map(Re));
        we.add(new Option("All regions", ""));
        for (const qe of We) we.add(new Option(qe, qe));
        return (
          We.has(D.area) && (we.value = D.area),
          (we.onchange = () => pe()),
          K.after(we),
          {
            allow(qe) {
              return N() !== "Landmarks" || !we.value || we.value === Re(qe);
            },
            read() {
              return we.value;
            },
            reset() {
              we.value = "";
            },
            show(qe) {
              ((K.hidden = We.size > 1 && N() === "Landmarks"), (we.hidden = !K.hidden));
              for (const Ie of we.options)
                Ie.textContent = (Ie.value || "All regions") + (Ie.selected && qe < 2 ? " · " + qe : "");
            },
          }
        );
      }
      const W = I(a.mapId, u, () => L, t, s, $);
      function $(ie = 0) {
        w();
        for (const N of P.children) N.setAttribute("aria-pressed", String(N.textContent === L));
        const O = k(M.value.trim()).split(/\s+/);
        if (
          ((p = u.filter((N) => T[L](N) && W.allow(N) && O.every((D) => N.key.includes(D)))),
          L === "In view" && p.sort((N, D) => d.get(N.c.cell) - d.get(D.c.cell)),
          L === "Landmarks" && p.sort((N, D) => (D.index >= 45) - (N.index >= 45) || N.name.localeCompare(D.name)),
          L === "Recent" && p.sort((N, D) => D.log[0].id - N.log[0].id),
          (s.textContent =
            p.length +
            (p.length === 1 ? " place" : " places") +
            " · " +
            (L === "Recent" ? "Last 12 seasons" : L === "In view" ? "Map view" : ct(a.tick))),
          W.show(p.length),
          (G.hidden = !n || p.length < 2),
          (G.textContent = "Tour " + (L === "Landmarks" ? p.length : Math.min(8, p.length)) + " ›"),
          (Y.disabled = !M.value && L === "All"),
          A.replaceChildren(),
          !p.length)
        ) {
          A.append(
            v(
              "p",
              u.length ? "No matches. Clear the filters or try another name." : "No settlements have been founded.",
            ),
          );
          return;
        }
        n &&
          (S = new IntersectionObserver(
            (N) => {
              if (!(!i.open || !A.isConnected)) {
                for (const D of N) {
                  const K = D.target;
                  if (A.contains(K))
                    if (D.isIntersecting) {
                      if (!x.has(K)) {
                        const pe = K._outside
                          ? Qe.district85(a, K._place.cell)
                          : K._landmark
                            ? Ga(K._landmark, !0)
                            : yn(K._place, !0);
                        (K._landmark || K._outside
                          ? pe.paint(0)
                          : h("nightAtlas").checked && (pe.lighting(true), pe.paint(0)),
                          x.set(K, pe),
                          K.replaceChildren(pe.canvas));
                      }
                    } else x.delete(K) && K.replaceChildren();
                }
                m();
              }
            },
            { root: A, rootMargin: "48px 0px" },
          ));
        for (const N of p) {
          const D = v("article", void 0, "folio-card"),
            K = ge("", () => H(N), "folio-visit");
          if (
            ((K.dataset.place = N.c.id),
            K.setAttribute(
              "aria-label",
              "Visit " + (L === "Districts" ? N.outside + " in " : "") + N.name + ", " + N.kind + " · " + y(N),
            ),
            n)
          ) {
            const We = v("div", void 0, "folio-art");
            ((We._place = N.c),
              L === "Districts" && ((We._outside = true), We.classList.add("is-icon", "rural-card")),
              L === "Landmarks" && ((We._landmark = N), We.classList.add("is-icon")),
              K.append(We),
              S.observe(We));
          }
          const pe = v("span", void 0, "folio-line");
          (N.n?.flag && pe.append(At(N.n)), pe.append(v("span", y(N))));
          const we = v("strong", N.name),
            Pe = v(
              "small",
              L === "Districts"
                ? N.outside + " · " + (a.supply[N.c.cell] ? "Active" : "Cut off")
                : L === "Landmarks" || (L === "In view" && N.monumentName)
                  ? N.monumentName
                  : N.kind + " · " + N.zone,
            );
          if (
            ((L === "Landmarks" || (L === "In view" && N.monumentName)) && (Pe.className = "monument-name"),
            K.append(Pe, we, pe),
            L === "Recent")
          ) {
            const We = N.log[0],
              qe = Nt(We),
              Ie = v("span", "Y" + (1 + Math.floor(We.tick / 4)) + " · " + qe.label, "folio-lead");
            ((Ie.style.color = qe.color), K.append(Ie));
          }
          const Re = v("div", void 0, "folio-foot");
          if (
            (Re.append(
              ge(
                "Details",
                () => {
                  ((q = A.scrollTop), ue(N));
                },
                "folio-detail",
              ),
            ),
            N.log.length)
          ) {
            const We = ge(
              "▷ " + N.log.length + (N.log.length === 32 ? "+" : ""),
              () => {
                (R(),
                  gt(
                    N.log[0].id,
                    N.log.map((qe) => qe.id),
                  ));
              },
              "folio-replay",
            );
            ((We.title = "Replay local events in " + N.name + " · " + ct(N.log[0].tick)),
              We.setAttribute("aria-label", We.title),
              We.classList.toggle("fresh", N.recent),
              Re.append(We));
          }
          D.append(K);
          if (n && L !== "Landmarks" && L !== "Districts" && N.monumentName && h("focusPortrait").checked)
            open102(D, N, () => journey102(p, N, ae(), R, dt));
          D.append(Re);
          A.append(D);
        }
        A.scrollTop = ie;
      }
      function F() {
        (f.classList.add("browsing"),
          f.replaceChildren(b, A),
          $(q),
          requestAnimationFrame(() => {
            if (!A.isConnected) return;
            A.scrollTop = q;
            const ie = P.querySelector("[aria-pressed=true]");
            ie && (P.scrollLeft = ie.offsetLeft - (P.clientWidth - ie.offsetWidth) / 2);
          }));
      }
      M.oninput = () => $();
      function ue(ie) {
        (w(), f.classList.remove("browsing"));
        const O = p.indexOf(ie),
          { n: N, c: D } = ie,
          K = D.cell,
          pe = v("div", void 0, "gz-turn"),
          we = Oe("‹  All places", F);
        if (((we.className = "gz-back"), pe.append(we), p.length > 1)) {
          const oe = (le) => ue(p[(O + le + p.length) % p.length]),
            ne = Oe("‹", () => oe(-1)),
            z = Oe("›", () => oe(1));
          (ne.setAttribute("aria-label", "Previous place"),
            z.setAttribute("aria-label", "Next place"),
            pe.append(ne, v("span", O + 1 + " / " + p.length), z));
        }
        const Pe = v("div", void 0, "gz-scene"),
          Re = oa(a, K);
        Re &&
          (Pe.style.setProperty("--landview", 'url("' + Re.image + '")'),
          (Pe.title = Re.title + " · " + Re.artist + " · " + Re.year));
        const We = v("div");
        (We.append(
          v("small", ie.monumentName || ie.kind),
          v("h3", ie.name),
          v("p", [...new Set([ie.province, y(ie)].filter(Boolean))].join(" · ")),
        ),
          n
            ? (Pe.classList.add("folio-hero"),
              Pe.append(
                ((p) => {
                  if (h("nightAtlas").checked) {
                    p.lighting(true);
                    p.paint(0);
                  }
                  return animate89(p);
                })(yn(D)),
                We,
              ))
            : Pe.append(We));
        const qe = v("div", void 0, "gz-facts"),
          Ie = Ae(a.title[K]);
        for (const [oe, ne] of [
          ["Terrain", Yt[a.terrain[K]] || "Land"],
          ["Supply", Math.round((100 * (a.supply[K] || 0)) / 255) + "%"],
          ["Claimed by", Ie?.name || "Unclaimed"],
        ]) {
          const z = v("div");
          (z.append(v("small", oe), v("b", ne)), qe.append(z));
        }
        const Ue = v("div", void 0, "gz-actions");
        (Ue.append(Oe("Visit", () => H(ie))),
          Ue.append(
            Oe("Show on map", () => {
              (i.close(),
                mt(!1),
                de.show(),
                re.holdCamera(),
                (Ye = K),
                (Ze = N?.id || 0),
                Qe.focusCell(K, { zoom: 6.6, inspect: !0 }),
                (be = !0));
            }),
          ),
          N &&
            Ue.append(
              Oe("Nation profile", () => {
                (i.close(),
                  re.holdCamera(),
                  (Ye = K),
                  (Ze = N.id),
                  de.show("nation"),
                  Qe.focusCell(K, { inspect: !0 }),
                  (be = !0));
              }),
            ));
        const J = v("div", void 0, "gz-log");
        J.append(v("h4", "Local records"));
        for (let oe = a.events.length - 1, ne = 0; oe >= 0 && ne < 8; oe--) {
          const z = a.events[oe];
          if ((z.cell ?? z.location) !== K || !z.text || z.tick > a.tick) continue;
          const le = Oe("", () => {
            r === a && a.events[oe] === z && (a.historyBook ? (i.close(), kt.openRecord(z.id)) : (R(), gt(z.id)));
          });
          ((le.disabled = !z.id || a.events[z.id - 1] !== z),
            le.append(v("time", ct(z.tick)), v("span", z.text)),
            plate89(le, Nt(z)),
            J.append(le),
            ne++);
        }
        (J.children.length === 1 && J.append(v("p", "No events recorded at this site yet.")),
          f.replaceChildren(pe, Pe, qe, Ue, J),
          (f.scrollTop = 0));
      }
      F();
      const fe = e != null && u.find((ie) => ie.c.id === e);
      fe && ue(fe);
    }));
}
function Ot(e) {
  return e
    ? ((
        r.cities.find((t) => t.id === e.capital && r.owner[t.cell] === e.id) ||
        r.cities.find((t) => r.owner[t.cell] === e.id)
      )?.cell ?? r.owner.indexOf(e.id))
    : -1;
}
function On(e) {
  const t = Ae(e);
  t &&
    ((Ye = Ot(t)),
    (Ze = e),
    Ke("inspect"),
    de.show("nation"),
    re.holdCamera(),
    Ye >= 0 && Qe.focusCell(Ye, { inspect: !0 }));
}
function Vn(e) {
  (de.show("live"), re.openPage(e));
}
function Ke(e, t) {
  (e !== "pick" && (ca = null),
    (Ve = e),
    (Xt = !["inspect", "target", "fort", "core"].includes(e)),
    (h("mapHint").textContent = (Xt ? "Clock paused. " : "") + (e === "inspect" ? "" : t || No[e])),
    (h("mapToolCancel").hidden = e === "inspect"),
    h("atlasMap").classList.toggle("is-tool", e !== "inspect"),
    (be = !0),
    (Xe = 0),
    (h("toolBanner").hidden = e === "inspect"),
    document.body.classList.toggle("editing", e !== "inspect"),
    e !== "inspect" && de.show(),
    un());
}
function Zt(e, t = {}, a = !1) {
  const n = la(r, e, t);
  return (n?.ok && (Pa(r), ($t = null), an(), (Rn = -1)), (!a || !n?.ok) && rt(n?.message), xn(), !!n?.ok);
}
function ii(e, farm84) {
  if (
    !Number.isInteger(e, farm84) ||
    e < 0 ||
    e >= r.w * r.h ||
    Je?.active ||
    document.body.classList.contains("clean")
  )
    return;
  ((Ye = e), (be = !0));
  const t = r.terrain[e] === 0 || r.terrain[e] === 4;
  if (
    (rn.setScene(t ? "water" : "land"),
    rn.play(Ve !== "inspect" ? "brush" : t ? "water" : ut(e) ? "bell" : "flag"),
    Ve === "pick")
  ) {
    if (!r.terrain[e]) {
      rt("Choose a land cell.");
      return;
    }
    const a = ca;
    (Ke("inspect"), a?.(e), an(), xn());
    return;
  }
  if (Ve === "inspect") {
    const a = r.owner[e];
    if (!de.page && Ft !== "regions" && ut(e)) {
      if (!Te.hidden && _?.city?.cell === e) {
        _.planZoom = !_.planZoom;
        const n = _.tour;
        (n?.atlas && _.planZoom && ((n.paused = !0), n.sync()), (be = !0));
      } else dt(ut(e));
      if (typeof farm84 === "function" && _?.city?.cell === e) {
        _.district?.(true, farm84);
      }
      return;
    }
    if ((_ && mt(!1), r.terrain[e] && (de.page === "province" || de.page === "provinces" || Ft === "regions" || !a))) {
      Kn(r.region[e], e);
      return;
    }
    a
      ? ((Ze = a), de.show("nation"), Qe.focusCell(e, { inspect: !0 }))
      : (de.show(),
        (Ye = -1),
        r.terrain[e] &&
          rt(
            (r.regions.find((n) => n.id === r.region[e])?.name || "Territory") +
              " · Unclaimed " +
              Yt[r.terrain[e]].toLowerCase(),
          ));
    return;
  }
  if (!r.terrain[e] && Ve !== "terrain") {
    rt("Choose a land cell.");
    return;
  }
  if (Ve === "target") {
    const a = Ae(r.player);
    a && Zt("order", { stance: a.order.stance, target: e, effort: a.order.effort ?? 65 }) && Ke("inspect");
  } else
    Ve === "core" || Ve === "fort"
      ? Zt(Ve, { cell: e }) && Ke("inspect")
      : ["paint", "city", "nuke", "revolt", "terrain"].includes(Ve) &&
        Zt(Ve, { cell: e, nation: sa, terrain: Number(h("terrainType").value), radius: Number(h("brush").value) || 1 });
  xn();
}
function Kr(e) {
  const t = h("localSurvey"),
    a = t.getContext("2d");
  if (!a) return;
  const n = e % r.w,
    l = Math.floor(e / r.w),
    o = new Map(r.nations.map((y) => [y.id, y.color])),
    d = ["#496c7b", "#a3a376", "#688469", "#95968c", "#709ea6"];
  ((a.fillStyle = "#142432"), a.fillRect(0, 0, 90, 42));
  for (let y = 0; y < 7; y++)
    for (let k = 0; k < 15; k++) {
      const u = n + k - 7,
        g = l + y - 3;
      if (u < 0 || u >= r.w || g < 0 || g >= r.h) continue;
      const f = g * r.w + u,
        i = r.terrain[f];
      ((a.fillStyle = d[i] || d[1]),
        a.fillRect(k * 6, y * 6, 6, 6),
        r.owner[f] &&
          i &&
          ((a.globalAlpha = 0.5),
          (a.fillStyle = o.get(r.owner[f]) || "#c1bfa6"),
          a.fillRect(k * 6, y * 6, 6, 6),
          (a.globalAlpha = 1)));
    }
  ((a.strokeStyle = "#203342"),
    (a.lineWidth = 2),
    a.strokeRect(41, 17, 8, 8),
    (a.strokeStyle = "#fff0ac"),
    (a.lineWidth = 1),
    a.strokeRect(41.5, 17.5, 7, 7));
}
function Vr(e) {
  const t = h("cellName"),
    a = h("cellInfo"),
    n = h("localSurvey"),
    l = h("journeyCard");
  if (((l.hidden = !0), (h("survey").hidden = e < 0 || e >= r.w * r.h), h("survey").hidden)) return;
  if (((n.hidden = !1), Kr(e), !r.terrain[e])) {
    ((t.textContent = "Open water"), (a.textContent = "Sea"));
    return;
  }
  const o = ut(e),
    d = Ae(r.owner[e]),
    y = Ae(r.title[e]),
    k = r.regions.find((f) => f.id === r.region[e]);
  t.textContent = o?.name || k?.name || "Land";
  const u = [Yt[r.terrain[e]], d?.name || "Unclaimed"];
  (y?.id !== d?.id && y && u.push("Claimed by " + y.name),
    u.push(r.supply[e] ? "Supply " + Math.round((r.supply[e] * 100) / 255) + "%" : "Isolated"),
    o?.core && u.push("Core of " + (Ae(o.core)?.name || "local council")));
  const g = o && r.historyBook?.journeys?.findLast((f) => f.host === o.id || f.origin === o.id);
  (g &&
    ((l.hidden = !1),
    (l.textContent = g.from + " → " + g.to + " · Read the journey"),
    (l.onclick = () => kt.openRecord(g.source)),
    g.origin === o.id && g.exchange && u.push(g.festival + " · returned from " + g.to),
    g.host === o.id && u.push(g.adopted ? g.festival : g.ward)),
    r.fort[e] && u.push("Fortified"),
    (a.textContent = u.join(" · ")));
}
function ya(e, t, a, n = !1) {
  const l = document.createDocumentFragment();
  for (const o of t) {
    const d = v("option", o.name);
    ((d.value = String(o.id)), l.append(d));
  }
  (e.replaceChildren(l),
    a !== void 0 && (e.value = String(a)),
    e.selectedIndex === -1 && t.length && (e.selectedIndex = 0),
    (e.disabled = n || !t.length));
}
function ka(e, t) {
  const a = v("div");
  return (a.append(v("dt", e), v("dd", t)), a);
}
function xn() {
  if (!r) return;
  (Ur.refresh(), kt.refresh(de.page), de.page === "government" && Gn.update());
  const e = lr();
  ((h("season").textContent = jn[r.tick % 4]),
    (h("season").dataset.quarter = String(r.tick % 4)),
    (h("year").textContent = "Year " + (1 + Math.floor(r.tick / 4))),
    (h("mapTitle").textContent = r.mapName || "Europe"),
    h("mapTitle").classList.toggle("long-world", h("mapTitle").textContent.length > 9));
  const t = Ae(r.player || re.followed),
    a =
      !t && re.tracked
        ? re.tracked
            .split("-")
            .map((b) => Ae(Number(b))?.name)
            .filter(Boolean)
        : [];
  ((h("tracking").hidden = !t && a.length !== 2),
    (h("session").textContent = t
      ? (r.player ? "Playing · " : "Following · ") + t.name
      : a.length === 2
        ? a.join(" & ")
        : "Observer"),
    (h("tracking").title = h("session").textContent));
  const n = e.filter((b) => b.isTown).length,
    l = e.length - n;
  if (
    ((h("nationCount").textContent =
      (n ? n + (n === 1 ? " town" : " towns") + (l ? " · " : "") : "") +
      (l || !n ? l + (l === 1 ? " nation" : " nations") : "")),
    (h("warCount").textContent = r.wars.length + (r.wars.length === 1 ? " war" : " wars")),
    (h("worldCounts").textContent = [
      r.mapName,
      r.w + " × " + r.h + " · " + (r.w * r.h).toLocaleString("en-US") + " tiles",
      h("nationCount").textContent,
      h("warCount").textContent,
    ].join(" · ")),
    de.page === "menu")
  ) {
    const b = Qn.find((A) => A.id === r.mapId);
    ((h("seedSource").textContent = b ? b.name + " · World seed" : "World seed"),
      h("playedSeed").value !== String(r.seed) && (h("playedSeed").value = String(r.seed)));
  }
  if (!de.page && Ve === "inspect") {
    wn();
    const b = ve && re.autoCamera && !re.cameraHeld && !Mt,
      A = ve ? (b && !_ ? fr() : null) : re.headline(),
      M = r !== pa || A?.record !== at?.record || A?.cell !== at?.cell;
    M && b && !_ && switch99(A, Te, ot);
    ((at = A), de.dispatch(r, at), pr(at), Nr(at), Br(at));
    const P = at;
    (!b || _ ? (en = 0) : M && P && (en = performance.now() + (P.cell == null ? 2400 : 1600)),
      (ha =
        P?.cell != null
          ? et?.place?.localName ||
            et?.place?.name ||
            r.regions.find((s) => s.id === r.region[P.cell])?.name ||
            Ae(r.owner[P.cell])?.name ||
            "Map site"
          : ""),
      ve &&
        P &&
        ((h("dispatchTime").textContent =
          (ha || "World news") + " · " + P.label + " · Y" + (1 + Math.floor(P.tick / 4))),
        (h("locateDispatch").title = "Watch in " + ha),
        h("locateDispatch").setAttribute("aria-label", h("locateDispatch").title)),
      (h("readDispatch").dataset.report = h("readDispatch").getAttribute("aria-label")),
      (M || _ || !b) && (Qt = ""),
      ua(
        !ve || _
          ? "normal"
          : b
            ? P
              ? P.cell == null
                ? "world"
                : Qt === fn
                  ? "live"
                  : "moving"
              : "waiting"
            : "explore",
      ));
  }
  if ((de.page === "history" && (de.history(r), refresh93()), de.page === "nations")) {
    de.ranks(r);
    const b = r.cities.filter((A) => !A.dormant).length;
    h("cityIndex").querySelector("em").textContent =
      b +
      " settlements  ·  " +
      (Math.floor(r.tick / 4) + 1).toLocaleString("en-US", { useGrouping: !1 }).replace(/^/, "Year ");
  }
  if (
    (de.page === "tools" &&
      ((h("commanding").hidden = !r.player),
      (h("commanding").querySelector("b").textContent = Ae(r.player)?.name || "Your nation")),
    de.page !== "nation" && de.page !== "god")
  )
    return;
  const o = Ae(Ze) || e[0] || r.nations[0],
    d = r.player === o.id;
  if (de.page === "nation") {
    (Vr(Ye), de.profile(r, o));
    const b = r.regions.find((E) => E.id === r.region[Ye]);
    ((h("localProvince").hidden = !b), (h("provinceName").textContent = b?.name || ""));
    const A = ut(Ye),
      M = A && r.owner[A.cell] === o.id ? A : ut(Ot(o)),
      P = h("inspectPlace");
    if (((P.hidden = !M), M)) {
      const E = pt(r, M);
      Ta(h("seatDrawing"), E.index, !0);
      const T = P.querySelector("span");
      (T.textContent !== E.name && (T.textContent = E.name),
        (P.dataset.place = String(M.id)),
        P.setAttribute("aria-label", "Explore " + E.name + " · " + E.kind));
    }
    const s = oa(r, M?.cell ?? (Ye >= 0 ? Ye : Ot(o)));
    if (s !== Po) {
      const E = h("seatView");
      (E.style.setProperty("--seat-art", s ? 'url("' + s.image + '")' : "var(--gallery-art)"),
        (E.title = s ? s.title + " · " + s.artist + " · " + s.year : ""),
        (Po = s));
    }
  }
  const y = r.cities.filter((b) => !b.dormant && r.owner[b.cell] === o.id),
    k = r.wars.filter((b) => b.a === o.id || b.b === o.id),
    u = r.cities.find((b) => b.id === o.capital && r.owner[b.cell] === o.id),
    g = k.map((b) => Ae(b.a === o.id ? b.b : b.a)?.name).filter(Boolean);
  ((h("situation").textContent = o.land
    ? (u ? "Seat at " + (u.localName || u.name) + ". " : "") +
      (g.length ? "At war with " + g.join(", ") + "." : "The council is at peace.")
    : "This nation holds no territory."),
    o.isTown &&
      (h("situation").textContent =
        "Independent town · " +
        o.land +
        " / " +
        r.settlements.threshold +
        " land cells. A town hemmed in by natural borders can become a city-state after 12 years."),
    (h("orders").hidden = !d),
    (h("nationName").textContent = o.name),
    (h("nationMeta").textContent = [o.culture, o.doctrine].filter(Boolean).join(" · ")));
  const f = JSON.stringify([o.flag, o.name]);
  (f !== Ea && ((h("flagMark").innerHTML = Ln(o.flag)), (Ea = f)),
    (h("possess").textContent = d ? "Return to observer" : "Play as " + o.name),
    (h("possess").disabled = !d && !(o.land > 0)));
  const i = e.map((b) => b.id + "/" + b.name).join("|") + "@" + o.id + "@" + r.player + "@" + r.nations.length;
  if (da !== i) {
    const b = h("foreignNation").value,
      A = h("godOwner").value;
    (ya(h("nationSelect"), e, o.id),
      ya(
        h("foreignNation"),
        e.filter((M) => M.id !== o.id),
        b,
      ),
      ya(h("godOwner"), r.nations, A || o.id),
      (da = i));
  }
  if (
    ((h("nationSelect").value = String(o.id)),
    h("nationStats").replaceChildren(
      ka("Treasury", To(o.gold) + " g"),
      ka("Efficiency", To(o.ce) + "%"),
      ka("Cities", String(y.length)),
      ka("At war", String(k.length)),
    ),
    h("warReadout"))
  ) {
    const b = k.find((s) => s.a === Number(h("foreignNation").value) || s.b === Number(h("foreignNation").value)),
      A = r.alliances?.some(
        (s) =>
          (s.a === o.id && s.b === Number(h("foreignNation").value)) ||
          (s.b === o.id && s.a === Number(h("foreignNation").value)),
      ),
      M = r.alliances.some(
        (s) => s.protectorate && [s.a, s.b].includes(o.id) && [s.a, s.b].includes(Number(h("foreignNation").value)),
      ),
      P = h("nationAction").querySelector('option[value="ally"]');
    (P && (P.textContent = M ? "End protection…" : A ? "Dissolve alliance" : "Propose alliance"),
      (h("warReadout").textContent = b
        ? "War score " +
          (b.a === o.id ? Math.round(b.score) : -Math.round(b.score)) +
          " · Exhaustion " +
          Math.round(b.exhaustion || 0) +
          "%"
        : A
          ? "Allied"
          : "At peace"));
  }
  for (const b of [
    "stance",
    "target",
    "foreignNation",
    "applyForeign",
    "upgrade",
    "core",
    "fort",
    "nationAction",
    "effort",
  ])
    h(b) && (h(b).disabled = !d);
  if (
    ((h("stance").value = o.order?.stance || "balanced"),
    h("effort") &&
      document.activeElement !== h("effort") &&
      ((h("effort").value = o.order?.effort ?? 65), (h("effortNumber").textContent = h("effort").value + "%")),
    h("currentTarget"))
  ) {
    const b = o.order?.target ?? -1;
    h("clearTarget").hidden = b < 0;
    const A = b >= 0 ? ut(b) : null,
      M = b >= 0 ? r.regions.find((P) => P.id === r.region[b]) : null;
    h("currentTarget").textContent = b < 0 ? "Entire front" : A?.name || M?.name || "Selected sector";
  }
}
const Zn = () => yo(r, r.player || Ze);
function ri() {
  const e = r.player || Ze,
    t = Zn(),
    a = Bt,
    n = a?.id || t?.ruleId;
  if (!n) return null;
  const l = a?.nation || e,
    o = [r.tick, r.revision, l, n, t?.phase, t?.hold].join(":");
  if ($t?.world === r && $t.key === o) return $t.detail;
  const d = Mo(r, l, n);
  return (($t = { world: r, key: o, detail: d }), d);
}
function Hn() {
  (($t = null), an(), (Rn = -1), Pa(r), Lt(), _t(nt, !0));
}
function no(e) {
  if (r.player === e) return { ok: !0 };
  const t = la(r, "possess", { nation: e });
  return (t.ok && (Ze = e), t);
}
function el(e, t) {
  const a = r.formations.find((k) => k.id === t);
  if (!a) return { ok: !1, message: "Choose an available charter." };
  const n = $i(r, Ae(e), a);
  if (n) return { ok: !1, message: n };
  const l = r.player,
    o = Ze,
    d = no(e);
  if (!d.ok) return d;
  const y = ko(r, e, t);
  return y.ok
    ? ((Bt = null), (sn = !0), (je = !1), Ke("inspect"), de.show("nation"), Hn(), y)
    : (l !== e && la(r, "possess", { nation: l }), (Ze = o), y);
}
function li(e, t) {
  const a = no(e);
  if (!a.ok) return a;
  const n = yo(r, e);
  if (!n || (n.ruleId !== t && ["won", "lost"].includes(n.phase))) {
    const o = ko(r, e, t);
    if (!o.ok) return o;
  }
  const l = Gi(r, e, t);
  return (l.ok && ((Bt = null), (je = !1), Hn()), l);
}
function si(e, t, a) {
  ((Bt = { nation: e, id: t }), (sn = !0), (Ze = e), ($t = null));
  const n = a?.regionId || 0;
  let l = a?.cell;
  ((!Number.isInteger(l) || l < 0) &&
    n &&
    (l = r.cities.find((o) => o.region === n)?.cell ?? r.region.findIndex((o) => o === n)),
    Ke("inspect"),
    de.show(),
    (Ye = Number.isInteger(l) ? l : -1),
    Lt(),
    Ye >= 0 && Qe.focusCell(Ye));
}
function ci(e, t, a = "ally") {
  const n = no(e);
  if (!n.ok) {
    rt(n.message);
    return;
  }
  ((Ze = e),
    Ke("inspect"),
    de.show("nation"),
    (h("foreignNation").value = String(t)),
    (h("nationAction").value = a),
    xn(),
    a === "peace"
      ? ui(t)
      : (h("applyForeign").focus({ preventScroll: !0 }),
        h("applyForeign").scrollIntoView({ block: "center", behavior: "smooth" })));
}
function jt(e, t = r.player || Ze, a = !1) {
  (Ki(
    r,
    {
      nationId: t,
      browse: a,
      onSelect: (n) => {
        ((Ze = n), an());
      },
      onChange: Hn,
      onTrack: el,
      onProclaim: li,
      onAbandon: (n) => {
        const l = Ui(r, n);
        return (l.ok && ((Bt = null), Hn()), l);
      },
      onCompact: (n, l, o) => {
        const d = Ji(r, n, l, o);
        return (d.ok && Hn(), d);
      },
      onMap: si,
      onAction: (n) => {
        const l = r.wars.some(
          (o) => (o.a === n.nationId && o.b === n.partnerId) || (o.b === n.nationId && o.a === n.partnerId),
        );
        ci(n.nationId, n.partnerId, l ? "peace" : "ally");
      },
      onStudio: (n, l = "builder") => {
        ((Ze = n), Ma(l));
      },
    },
    e || void 0,
  ),
    (Xe = 0));
}
function di() {
  wt("Choose a formation campaign", (e, t) => {
    t.classList.add("campaign-start");
    let a = Co[0];
    const n = [],
      l = v("div", void 0, "scenario-copy"),
      o = v("p"),
      d = v("p");
    l.append(d, o);
    const y = v("div", void 0, "scenario-foot"),
      k = v("p", void 0, "form-error");
    function u(i) {
      ((a = i),
        n.forEach(([b, A]) => A.setAttribute("aria-pressed", String(b === i))),
        (d.textContent = i.brief),
        (o.textContent = "Opening move · " + i.opening));
    }
    for (const i of Co) {
      const b = Oe("", () => u(i));
      b.className = "scenario-pick";
      const A = v("span"),
        M = r.formations.find((s) => s.id === i.ruleId);
      A.innerHTML = Ln(M?.flag || Ae(i.nation)?.flag);
      const P = v("span");
      (P.append(
        v("b", i.name),
        v("small", i.style + " · " + { 3: "Piedmont", 1: "England", 9: "Brandenburg" }[i.nation]),
      ),
        b.append(A, P),
        n.push([i, b]),
        e.append(b));
    }
    const g = Oe("Use current world", () => {
        (t.close(), jt());
      }),
      f = Oe("Start campaign", async () => {
        try {
          if (!_n()) return;
          const i = xo(a.id);
          (ra(i),
            await Bn(
              () => cn({ w: i, selected: a.nation, cell: -1, speed: 1, layer: "political", labels: !0, playing: !1 }),
              t,
              a.opening,
              "campaign",
            ));
        } catch (i) {
          k.textContent = i.message;
        }
      });
    ((f.className = "brass"),
      y.append(g, f),
      e.append(
        l,
        v(
          "small",
          "Each campaign has an authored starting position. Your previous world is backed up under Files when device storage is available.",
          "dialog-note",
        ),
        k,
        y,
      ),
      u(a));
  });
}
function tl() {
  const e = r.player || Ze,
    t = Zn(),
    a = t && r.formations.find((f) => f.id === t.ruleId),
    n = a ? nl(e, t) : null,
    l =
      r.formations.find((f) => f.id === "kingdom-of-italy") ||
      r.formations.find((f) => r.enabledTiers.includes(f.tier)),
    o = a?.flag || l?.flag || Ae(e)?.flag,
    d = JSON.stringify(o);
  h("campaignFlag").dataset.art !== d && ((h("campaignFlag").innerHTML = Ln(o)), (h("campaignFlag").dataset.art = d));
  const y = n?.phase;
  ((h("scenarioMenu").hidden = !n),
    (h("campaignLabel").textContent =
      { pursuit: "Formation objective", consolidation: "Consolidation", won: "Campaign won", lost: "Campaign ended" }[
        y
      ] || "Formation campaigns"),
    (h("campaignTitle").textContent = a?.name || "Choose a nation to form"),
    (h("campaignText").textContent = n
      ? y === "won"
        ? "Your charter held for two years. Explore a successor or keep playing."
        : n.next?.text || "Open the charter to review your requirements."
      : r.formations.length + " charters · Conquest, personal unions, and federations"),
    (h("campaignProgress").hidden = !n),
    (h("campaignProgress").value =
      y === "won" ? 1 : y === "consolidation" ? n.hold / n.holdRequired : n?.progress || 0));
  const k = h("campaignAct"),
    u = n?.next?.action === "diplomacy" && Number.isInteger(n.next.cell) ? r.title[n.next.cell] : 0,
    g = u && r.wars.some((f) => (f.a === e && f.b === u) || (f.b === e && f.a === u)) ? u : 0;
  if (((k.onclick = di), !n)) k.textContent = "Choose campaign";
  else if (y === "pursuit" && e === r.player && n.eligible)
    ((k.textContent = "Proclaim nation"),
      (k.onclick = () => {
        const f = li(e, a.id);
        rt(f.message);
      }));
  else if (y === "pursuit" && n.next?.action === "track" && n.next.ruleId)
    ((k.textContent = "Review prerequisite"), (k.onclick = () => jt(n.next.ruleId, e)));
  else if (y === "pursuit" && g) ((k.textContent = "Negotiate peace"), (k.onclick = () => ci(e, g, "peace")));
  else if (y === "pursuit" && a.cooperative) ((k.textContent = "Open negotiations"), (k.onclick = () => jt(a.id, e)));
  else if (y === "pursuit" && (n.next?.cell >= 0 || n.next?.regionId))
    ((k.textContent = "Locate objective"), (k.onclick = () => si(e, a.id, n.next)));
  else if (y === "won" || y === "lost") {
    const f =
      y === "won" &&
      r.formations.find((i) => i.requires === a.id && !r.formed[i.id] && r.enabledTiers.includes(i.tier));
    ((k.textContent = "Choose next charter"), (k.onclick = () => jt(f?.id, e, !f)));
  } else ((k.textContent = "Review charter"), (k.onclick = () => jt(a.id, e)));
  ((h("campaignPlan").textContent = a ? "Campaign planner" : "Browse charters"),
    (h("goalToggle").hidden = !(t || Bt)),
    (h("goalDisplay").checked = sn));
}
function nl(e, t) {
  return !Bt || (Bt.id === t.ruleId && Bt.nation === e) ? ri() : Mo(r, e, t.ruleId);
}
function ao() {
  const e = Zn()?.phase,
    t = r.events.length;
  (Tr(),
    (zo = performance.now()),
    Qi(r),
    Pa(r),
    Ut.sample(r),
    ($t = null),
    rn.season(r, t, re?.followed || r.player || Ze),
    re.shouldPause(Je?.active) && ((je = !1), (Xe = 0)));
  const a = Zn()?.phase;
  e !== a &&
    a === "won" &&
    r.player &&
    ((je = !1), (Xe = 0), rt("Campaign won. Your new nation has held its charter for two years."), _t(nt, !0));
}
function fi() {
  const e = h("smoothBorders").checked;
  if (Je?.active) {
    Qe.draw(r, {
      film: Je.view,
      layer: Ft,
      labels: Nn,
      detail: ln,
      smoothBorders: e,
      showProvinces: h("showProvinces").checked,
    });
    return;
  }
  const t = {
      political: "Fine lines separate provinces. Stripes show occupation.",
      terrain: "Lowlands · forests · mountains · rivers · desert",
      supply: "Green · supplied       Clay · isolated",
      regions: "Colors separate charter provinces. Tap one for control, treaty borders and local history.",
      title: "Colors show legal ownership under the latest treaties.",
    },
    a = de.page === "formations";
  Mt &&
    (Ye !== Mt.path.at($a ? 0 : -1) ||
      !(Mt.kind === "marketpact" ? r.events[Mt.id - 1] === Mt : r.historyBook?.journeys?.includes(Mt))) &&
    (Mt = null);
  const n = $a && Mt && r.events[Mt.exchange - 1],
    l = !de.page && (n ? { from: Mt.to, to: n.place, path: Mt.path.slice().reverse(), tick: n.tick, back: !0 } : Mt),
    o = l ? null : a ? Fn.goal : (Zn() || Bt) && sn ? ri() : null,
    d = r.player ? null : Ae(re.followed || 0),
    y = d?.intent?.cell,
    k = d ? r.cities.find((S) => S.id === d.capital && r.owner[S.cell] === d.id) : null,
    u =
      !l && !a && k && Number.isInteger(y) && y >= 0 && y < r.owner.length && y !== k.cell
        ? { from: k.cell, to: y }
        : null;
  ((h("inkOptions").hidden = Ft !== "political"),
    (h("mapKey").textContent = l
      ? (l.back ? "Turquoise return · " : l.kind === "marketpact" ? "Market road · " : "Gold trail · ") +
        l.from +
        " → " +
        l.to +
        " · Year " +
        (1 + Math.floor(l.tick / 4))
      : t[Ft] +
        (o ? " · Amber diamond: needed · Teal check: secured" : "") +
        (u ? " · Dotted line: " + d.name + "’s council objective" : "")));
  const g = de.page === "province" || de.page === "provinces",
    f = g ? (Pn ? "title" : Ft === "regions" && !qt ? "regions" : "political") : Ft;
  qt &&
    (h("pvTreaty").setAttribute("aria-pressed", String(Pn)), h("pvControl").setAttribute("aria-pressed", String(!Pn)));
  const i = ve && !_ && !de.page && Ve === "inspect" && !l,
    b = i && re.autoCamera && !re.cameraHeld,
    A = b && at?.cell != null ? at : null,
    M = _?.m,
    P = _?.review,
    s = P?.row.sector ? { ...M, at: P.row.sector.at } : M,
    E = b && !at && De.style === "story" && De.lock?.kind === "site" && ut(De.lock.id),
    T =
      s && s.at >= 0 && !_.manual
        ? { ...s.e, cell: s.at, record: s.e.id || 0, front: !!_.duel, town: !!_.city }
        : E
          ? { cell: E.cell, record: 0, town: !0 }
          : null,
    L = s || (A && et),
    p = L ? (L.at === L.origin ? L.alternate : L.origin) : null,
    q = ze() && (je || !!_) && !de.page && !document.body.classList.contains("clean");
  Qe.draw(r, {
    locked: A,
    preview: T,
    peer: p,
    note91,
    peerArt83: Xa,
    land88: cityArt88,
    review: !!P?.row.sector,
    planZoom: !!_?.planZoom,
    portrait: En.checked && !de.page && Ve === "inspect" && !_?.war && !document.body.classList.contains("clean"),
    duel: P || _?.lines ? null : _?.duel,
    plainWar: P || _?.lines ? _.war : null,
    armies: h("showArmies").checked && !de.page && !document.body.classList.contains("clean"),
    landscape: h("artLand").checked,
    vignettes: h("artTowns").checked,
    scenery: Mn.checked,
    rush: je && (ve?.rate ?? Jt) > 5,
    animated: q,
    sceneTime: hn,
    withoutSite: !!((s && s.at < 0) || (b && !A && !E)),
    adaptive: ve,
    canRead: !!i && !_ && !de.page && Ve === "inspect" && !l,
    guideQuery: De.query,
    guideLock: ve && De.style === "story" ? De.lock : null,
    following: re.followed,
    tracking: re.tracked,
    lead: b ? at : null,
    smoothBorders: e,
    trace: l,
    layer: f,
    provinceMode: g,
    province: qt,
    showProvinces: h("showProvinces").checked,
    detail: ln,
    selected: g ? 0 : de.page === "nation" ? Ze : d?.id || r.player || (Ye >= 0 ? Ze : 0),
    cell: g ? -1 : i ? (A?.cell ?? T?.cell ?? -1) : _ ? _.m.at : Ye,
    labels: Nn,
    tool: Ve,
    goal: o,
    goalDisplay: a || sn,
    route: g ? null : u,
    brush: Number(h("brush").value),
    target: r.player ? (Ae(r.player)?.order?.target ?? -1) : -1,
  });
  badge97(ea, al);
}
function Lt() {
  if ((Lo !== r && (Ro(), (An = {})), An !== void 0 && (re.restorePreferences(An), (An = void 0)), Je?.active)) {
    (fi(), (be = !1), (Ra = r.tick));
    return;
  }
  (un(),
    xn(),
    (de.page === "campaign" || de.page === "layers") && tl(),
    fi(),
    re.update({
      smart: ve,
      speed: Jt,
      running: !ve && je && !_ && !document.hidden && !document.querySelector("dialog[open]") && !Xt,
    }),
    (be = !1),
    (Ra = r.tick));
}
function wt(e, t) {
  Yn?.close();
  const a = v("dialog", void 0, "campaign-dialog"),
    n = v("header"),
    l = v("h2", e),
    o = Oe("Close", () => a.close());
  n.append(l, o);
  const d = v("div", void 0, "dialog-body");
  (a.append(n, d),
    a.setAttribute("aria-label", e),
    a.addEventListener("close", () => {
      (a.remove(), Yn === a && (Yn = null), (Xe = 0), (be = !0));
    }),
    t(d, a),
    document.body.append(a),
    a.showModal(),
    (Yn = a),
    (Xe = 0));
} /* Atlas 2.10: read-only observer briefing. No simulation writes. */
function briefingData110(world, archive, span, decode) {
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
      const cells = decode(frame[2], mw * mh, palette.length);
      before = new Int32Array(mw * mh);
      for (let i = 0; i < before.length; i++) before[i] = cells[i] ? palette[cells[i] - 1][0] : 0;
      const totals = archive.details?.[index]?.[0];
      if (
        Array.isArray(totals) &&
        totals.length === palette.length &&
        totals.every((n) => Number.isInteger(n) && n >= 0)
      )
        oldTotals = new Map(palette.map((p, i) => [p[0], totals[i]]));
      start = frame[0];
    } catch {
      before = null;
      error = true;
      mw = world.w;
      mh = world.h;
    }
  const rows = new Map();
  function row(id) {
    if (!rows.has(id)) rows.set(id, { id, now: 0, old: 0, gain: 0, loss: 0 });
    return rows.get(id);
  }
  let changed = 0;
  for (let i = 0; i < size; i++) if (world.terrain[i] && world.owner[i] > 0) row(world.owner[i]).now++;
  const source = (i) =>
    Math.min(world.h - 1, Math.floor(((Math.floor(i / mw) + 0.5) * world.h) / mh)) * world.w +
    Math.min(world.w - 1, Math.floor((((i % mw) + 0.5) * world.w) / mw));
  if (before)
    for (let i = 0; i < before.length; i++) {
      const j = source(i),
        a = before[i],
        b = world.terrain[j] && world.owner[j] > 0 ? world.owner[j] : 0;
      if (a !== b) {
        changed++;
        if (a) row(a).loss++;
        if (b) row(b).gain++;
      }
    }
  if (oldTotals) for (const [id, total] of oldTotals) if (total) row(id).old = total;
  const events = world.events.filter(
    (e, i) =>
      e &&
      e.id === i + 1 &&
      e.tick <= end &&
      (before ? e.tick > start : e.tick >= start) &&
      e.text &&
      !["intent", "fleet", "world"].includes(e.kind),
  );
  const names = new Map(palette.map((p) => [p[0], { name: p[1], color: p[2] }]));
  for (const n of world.nations) names.set(n.id, n);
  return {
    before,
    start,
    end,
    changed,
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
function installBriefing110(api) {
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const button = (text, fn, cls = "brief110-button") => {
    const n = el("button", cls, text);
    n.type = "button";
    n.onclick = fn;
    return n;
  };
  const date = (t) => ["Spring", "Summer", "Autumn", "Winter"][t % 4] + " · Year " + (1 + Math.floor(t / 4));
  const number = (n) => n.toLocaleString("en-US");
  const signed = (n) => (n > 0 ? "+" + number(n) : n < 0 ? "−" + number(-n) : "0");
  function open() {
    const world = api.world();
    if (!world) return;
    const archive = api.archive();
    api.dialog("World briefing", (root, dialog) => {
      dialog.classList.add("brief110");
      let span = 4,
        selected = 0,
        filter = "all",
        report;
      const top = el("div", "brief110-top"),
        period = el("div", "brief110-period"),
        caption = el("p", "brief110-caption"),
        stats = el("div", "brief110-stats"),
        grid = el("div", "brief110-grid"),
        chart = el("section", "brief110-chart"),
        list = el("section", "brief110-list"),
        canvas = el("canvas", "brief110-map"),
        legend = el("p", "brief110-legend"),
        rows = el("div", "brief110-rows"),
        events = el("section", "brief110-events"),
        eventHead = el("div", "brief110-eventhead"),
        eventRows = el("div", "brief110-eventrows");
      canvas.setAttribute("role", "img");
      canvas.title = "Tap a nation on the map to filter its records";
      canvas.addEventListener("click", (e) => {
        if (!report) return;
        const box = canvas.getBoundingClientRect(),
          scale = Math.min(box.width / report.mw, box.height / report.mh),
          x = Math.floor((e.clientX - box.left - (box.width - report.mw * scale) / 2) / scale),
          y = Math.floor((e.clientY - box.top - (box.height - report.mh * scale) / 2) / scale);
        if (x < 0 || y < 0 || x >= report.mw || y >= report.mh) return;
        const j = report.source(y * report.mw + x),
          id = world.terrain[j] && world.owner[j] > 0 ? world.owner[j] : 0;
        selected = selected === id ? 0 : id;
        draw();
        renderRows();
        renderEvents();
      });
      chart.append(el("h3", null, "Territorial change"), canvas, legend);
      list.append(el("h3", null, "Nations"), rows);
      grid.append(chart, list);
      events.append(eventHead, eventRows);
      top.append(
        el("small", null, "THE WORLD IN REVIEW"),
        el("h3", null, world.mapName || "Current world"),
        period,
        caption,
      );
      root.append(top, stats, grid, events);
      const ranges = [
        [4, "1 year"],
        [16, "4 years"],
        [40, "10 years"],
      ];
      for (const [n, label] of ranges) {
        const b = button(label, () => {
          span = n;
          selected = 0;
          render();
        });
        b.dataset.span = n;
        period.append(b);
      }
      const kinds = {
        war: "Conflict",
        battle: "Conflict",
        capture: "Conflict",
        raid: "Conflict",
        revolt: "Conflict",
        landing: "Conflict",
        siege: "Conflict",
        strike: "Conflict",
        peace: "Diplomacy",
        alliance: "Diplomacy",
        coalition: "Diplomacy",
        trade: "Diplomacy",
        accord: "Diplomacy",
        truce: "Diplomacy",
        marriage: "Diplomacy",
        marketpact: "Diplomacy",
      };
      const name = (id) => report.names.get(id)?.name || "Nation " + id;
      function draw() {
        const w = report.mw,
          h = report.mh;
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d"),
          img = ctx.createImageData(w, h),
          d = img.data;
        const colors = new Map();
        for (const [id, n] of report.names) {
          ctx.fillStyle = "#b6aa83";
          try {
            ctx.fillStyle = n.color || "#b6aa83";
          } catch {}
          const c = ctx.fillStyle;
          colors.set(
            id,
            /^#[0-9a-f]{6}$/i.test(c)
              ? [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]
              : [182, 170, 131],
          );
        }
        for (let i = 0; i < w * h; i++) {
          const j = report.source(i),
            land = world.terrain[j] !== 0,
            id = land && world.owner[j] > 0 ? world.owner[j] : 0,
            old = report.before?.[i] || 0,
            change = !!report.before && id !== old,
            focus = !selected || id === selected || old === selected;
          let c = land ? colors.get(id) || [119, 130, 109] : [21, 51, 67];
          if (change && focus) c = selected && old === selected && id !== selected ? [231, 117, 91] : [255, 215, 113];
          else if (selected && !focus && land) c = c.map((v) => Math.round(v * 0.4 + 20));
          else if (report.before && land) c = c.map((v) => Math.round(v * 0.67 + 14));
          d.set([...c, 255], i * 4);
        }
        ctx.putImageData(img, 0, 0);
        canvas.setAttribute(
          "aria-label",
          report.before
            ? "Current map with " +
                number(report.changed) +
                " sampled map cells whose national controller differs from the recorded baseline"
            : "Current political map; no earlier map available",
        );
        legend.textContent = report.before
          ? selected
            ? "Gold: sample gains · Coral: sample losses · Tap map to filter"
            : "Gold: changed sampled controller · Tap map to filter"
          : "Current political map · No comparable earlier snapshot";
      }
      function renderEvents() {
        eventHead.replaceChildren(el("h3", null, selected ? "Records · " + name(selected) : "Recorded events"));
        const choices = el("div", "brief110-filters");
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
        eventHead.append(choices);
        const found = report.events
          .filter(
            (e) =>
              (!selected || [...(e.actors || []), ...(e.pair || [])].includes(selected)) &&
              (filter === "all" || (kinds[e.kind] || "Other") === filter),
          )
          .reverse();
        eventRows.replaceChildren();
        eventHead.append(el("small", null, number(found.length) + " matching records · newest first"));
        if (!found.length) eventRows.append(el("p", "brief110-caption", "No matching records in this interval."));
        let count = 0;
        function more() {
          for (const e of found.slice(count, count + 12)) {
            const card = el("article", "brief110-record"),
              info = el("div");
            info.append(el("small", null, date(e.tick) + " · " + (kinds[e.kind] || "Other")), el("p", null, e.text));
            const watch = button("Watch ›", () => {
              if (api.world() !== world || world.events[e.id - 1] !== e) return;
              dialog.close();
              api.replay(
                e.id,
                found.map((x) => x.id),
              );
            });
            card.append(info, watch);
            eventRows.append(card);
          }
          count += 12;
          if (count < found.length) {
            const b = button("More records", () => {
              b.remove();
              more();
            });
            eventRows.append(b);
          }
        }
        more();
      }
      function renderRows() {
        rows.replaceChildren();
        const all = button("All nations", () => {
          selected = 0;
          draw();
          renderRows();
          renderEvents();
        });
        all.setAttribute("aria-pressed", String(!selected));
        rows.append(all);
        const max = Math.max(1, ...report.rows.map((x) => (report.before ? Math.max(x.gain, x.loss) : x.now)));
        for (const x of report.rows) {
          const b = button(
            "",
            () => {
              selected = selected === x.id ? 0 : x.id;
              draw();
              renderRows();
              renderEvents();
            },
            "brief110-nation",
          );
          b.setAttribute("aria-pressed", String(selected === x.id));
          const label = el("span", "brief110-name", name(x.id)),
            dot = el("i");
          dot.style.background = report.names.get(x.id)?.color || "#b6aa83";
          label.prepend(dot);
          const val = el(
            "b",
            x.net < 0 ? "brief110-loss" : "brief110-gain",
            report.before ? signed(x.net) : number(x.now),
          );
          const bar = el("span", "brief110-bar"),
            g = el("i", "brief110-gainbar"),
            l = el("i", "brief110-lossbar");
          g.style.width = (100 * (report.before ? x.gain : x.now)) / max + "%";
          l.style.width = (100 * x.loss) / max + "%";
          bar.append(g, l);
          const sub = el(
            "small",
            null,
            report.before
              ? number(x.gain) + " sample gains · " + number(x.loss) + " sample losses · " + number(x.now) + " held"
              : number(x.now) + " cells held",
          );
          b.append(label, val, bar, sub);
          rows.append(b);
        }
      }
      function render() {
        report = briefingData110(world, archive, span, api.decode);
        for (const b of period.children) b.setAttribute("aria-pressed", String(+b.dataset.span === span));
        caption.textContent = report.before
          ? date(report.start) +
            " → " +
            date(report.end) +
            " · " +
            (report.end - report.start) +
            " seasons. " +
            (report.exact
              ? "Exact net holdings; sampled map changes."
              : "Sampled changes; historical totals unavailable.") +
            " Endpoints only, not intervening reversals."
          : date(report.end) +
            " · " +
            (report.error ? "Earlier map could not be decoded." : "No earlier recorded map yet.") +
            " Showing current holdings and recent records.";
        stats.replaceChildren();
        const metrics = [
          [report.before ? number(report.changed) : "—", "Changed samples"],
          [number(report.events.length), "Records"],
          [number(world.wars.length), "Active wars now"],
          [number(report.rows.filter((x) => x.now > 0).length), "Nations holding land"],
        ];
        for (const [value, label] of metrics) {
          const card = el("div");
          card.append(el("b", null, value), el("small", null, label));
          stats.append(card);
        }
        draw();
        renderRows();
        renderEvents();
      }
      render();
    });
  }
  const live = document.querySelector('[data-pane="live"]');
  if (live && !live.querySelector("#briefing110")) {
    const b = button("World briefing  ›", open, "brief110-entry");
    b.id = "briefing110";
    live.prepend(b);
  }
  return open;
}

const openBrief110 = installBriefing110({
  world: () => r,
  archive: () => Ut.serialize(),
  dialog: wt,
  decode: pi,
  replay: gt,
});
const ea = ge("", al, "");
((ea.id = "atlasEvents"),
  ea.setAttribute("aria-label", "Open event map"),
  (ea.title = "See events across the map"),
  (ea.innerHTML =
    '<svg viewBox="0 0 40 26" width="36" height="23" aria-hidden="true"><path d="M3 7l11-4 12 4 10-4v17l-10 4-12-4-11 4Z" fill="#f6d18c" stroke="#442315" stroke-width="1.6"/><path d="M4 12l10-5v7l12-4 9 5v4l-10 4-11-5-10 4Z" fill="#42928b"/><path d="M14 4v16M26 7v16" stroke="#422718" opacity=".6"/><path d="M21 20Q7 1 21 1Q35 1 21 20Z" fill="#c3442b" stroke="#431e17" stroke-width="1.5"/><circle cx="21" cy="7" r="3" fill="#fff1c4"/></svg><b>Events</b>'),
  h("zoomRail").append(ea));
function pi(e, t, a) {
  if (
    typeof e != "string" ||
    e.length > 1 + 4 * Math.ceil(t / 3) ||
    !/^[rb](?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(e)
  )
    throw Error("Invalid replay map");
  const n = atob(e.slice(1)),
    l = new Uint8Array(t);
  if (e[0] === "b") {
    if (n.length !== t) throw Error("Invalid replay dimensions");
    for (let o = 0; o < t; o++) {
      const d = n.charCodeAt(o);
      if (d > a) throw Error("Unknown replay color");
      l[o] = d;
    }
  } else {
    if (n.length % 2) throw Error("Invalid replay run");
    let o = 0;
    for (let d = 0; d < n.length; d += 2) {
      const y = n.charCodeAt(d),
        k = n.charCodeAt(d + 1);
      if (!y || k > a || o + y > t) throw Error("Invalid replay run");
      (l.fill(k, o, o + y), (o += y));
    }
    if (o !== t) throw Error("Incomplete replay map");
  }
  return l;
}
function ticket97(t, r, a, h) {
  t.textContent = "";
  let c = document.createElement("i"),
    M = document.createElement("b"),
    m = document.createElement("span"),
    x = document.createElement("span");
  ((c.textContent = a),
    (M.textContent = r.name),
    (m.className = "caption97"),
    (x.className = "type97"),
    x.append(M, m),
    h && t.append(h),
    t.append(c, x),
    t.classList.add("placard97"),
    (t.dataset.here = String(r.here)));
}
function describe97(t, r, a, h) {
  const c = 1 + Math.floor(a.tick / 4),
    M = {
      war: "War",
      alliance: "Pact",
      coalition: "Pact",
      peace: "Peace",
      revolt: "Revolt",
      capture: "Capture",
      trade: "Trade",
      founding: "Founded",
      formation: "Union",
      succession: "Ruler",
      liberation: "Freed",
      marketpact: "Trade",
      raid: "Raid",
      landing: "Landing",
    },
    m = (M[a.kind] || h) + " · Y" + c,
    x = M[a.kind] || h;
  ((t.querySelector(".caption97").textContent = m.length > 13 ? x : m),
    (t.dataset.tone = /^(war|revolt|battle|strike|raid|capture|landing|siege|challenge)$/.test(a.kind)
      ? "fire"
      : "mint"),
    (t.title = r.name + " · " + m + " · " + a.text),
    t.setAttribute("aria-label", "Show " + t.title));
}
function pins97(t, r, a, h, c, M, m, x = !1) {
  let j = c.map((i) => m(i.at)),
    C = [],
    A = [],
    T = 4;
  const F = (i, f, n, o) => Math.hypot(i - n, f - o),
    W = (i, f, n, o) => Math.abs(i - n.x) < n.w / 2 + o && Math.abs(f - n.y) < n.h / 2 + o,
    q = (i, f, n, o, P) => {
      for (let S = 0.08; S < 1; S += 0.105) if (W(i + (n - i) * S, f + (o - f) * S, P, 1)) return !0;
      return !1;
    };
  (t.save(), (t.font = "bold 12px DM,sans-serif"));
  for (let [i, f] of c.entries()) {
    const [n, o] = j[i],
      P = h.children[i],
      S = Math.min(142, Math.max(119, Math.ceil(t.measureText(f.name).width) + 52));
    let l,
      g = 1 / 0;
    const U = c.length * 5700 > r * a * 0.49;
    for (const [u, y, s] of [
      [S, 42, U && i > 1 ? 65 : 0],
      [42, 40, 58],
      [34, 33, 102],
    ])
      if (!(x && u > 34) && !(u + 2 * T > r || y + 2 * T > a)) {
        for (let d = 0; d < 7; d++)
          for (let p = 0; p < 16; p++) {
            const b = ((p - 4) * Math.PI) / 8,
              L = Math.cos(b),
              I = Math.sin(b),
              N = 17 + d * 22 + Math.min(u / 2 / Math.max(0.001, Math.abs(L)), y / 2 / Math.max(0.001, Math.abs(I))),
              k = Math.round(Math.max(T + u / 2, Math.min(r - T - u / 2, n + N * L))),
              w = Math.round(Math.max(T + y / 2, Math.min(a - T - y / 2, o + N * I))),
              R = { x: k, y: w, w: u, h: y };
            if (
              W(n, o, R, 10) ||
              C.some((e) => Math.abs(k - e.x) < (e.w + u) / 2 + 4 && Math.abs(w - e.y) < (e.h + y) / 2 + 4)
            )
              continue;
            let v = F(k, w, n, o) + s + p * 0.02;
            if (!(v >= g)) {
              for (let [e, E] of j) W(e, E, R, 6) && (v += 160);
              if (!(v >= g)) {
                for (let e of C) {
                  (q(n, o, k, w, e) || q(e.ax, e.ay, e.x, e.y, R)) && (v += 112);
                  const E = (O, D, Y, $, z, B) => (Y - O) * (B - D) - ($ - D) * (z - O);
                  E(n, o, k, w, e.ax, e.ay) * E(n, o, k, w, e.x, e.y) < 0 &&
                    E(e.ax, e.ay, e.x, e.y, n, o) * E(e.ax, e.ay, e.x, e.y, k, w) < 0 &&
                    (v += 50);
                }
                v < g && ((g = v), (l = { ...R, ax: n, ay: o }));
              }
            }
          }
        if (g < 76) break;
      }
    if (!l) {
      const u = [21, r - 21],
        y = [21, a - 21];
      for (const s of C)
        (u.push(s.x - s.w / 2 - 21, s.x + s.w / 2 + 21), y.push(s.y - s.h / 2 - 21, s.y + s.h / 2 + 21));
      for (let s of u)
        for (let d of y) {
          if (s < 21 || s > r - 21 || d < 21 || d > a - 21 || C.some((b) => W(s, d, b, 20.9))) continue;
          let p = F(s, d, n, o);
          for (const [b, L] of j) Math.abs(b - s) < 23 && Math.abs(L - d) < 23 && (p += 155);
          for (const b of C) q(n, o, s, d, b) && (p += 96);
          p < g && ((g = p), (l = { x: s, y: d, w: 34, h: 34, ax: n, ay: o }));
        }
    }
    if (!l && !x) return (t.restore(), pins97(t, r, a, h, c, M, m, !0));
    ((P.hidden = !l),
      l &&
        (C.push(l),
        P.classList.toggle("compact97", l.w < 70),
        Object.assign(P.style, { left: l.x + "px", top: l.y + "px", width: l.w + "px", height: l.h + "px" }),
        A.push([l, f === M])));
  }
  for (const [i, f] of A)
    (t.beginPath(),
      t.moveTo(i.ax, i.ay),
      t.lineTo(i.x, i.y),
      (t.lineCap = "round"),
      (t.strokeStyle = "#0b192b"),
      (t.lineWidth = f ? 4.5 : 3.5),
      t.stroke(),
      (t.strokeStyle = f ? "#ffda79" : "#acffed"),
      (t.lineWidth = f ? 2.25 : 1.45),
      t.stroke());
  t.restore();
}
let timer97 = 0;
function badge97(t, r) {
  timer97 ||
    (timer97 = setTimeout(() => {
      if (((timer97 = 0), document.hidden || !t.isConnected || !t.offsetWidth)) return;
      const a = r(!0) || 0,
        h = a > 99 ? "99+" : String(a);
      a ? (t.dataset.away97 = h) : delete t.dataset.away97;
      const c = a ? "Event map · " + a + " off-screen " + (a === 1 ? "place" : "places") : "Open event map";
      t.title !== c && ((t.title = c), t.setAttribute("aria-label", c));
    }, 300));
}
function al(quick97) {
  if (!r || Et || _ || Je?.active || de.page || !ve) return;
  const e = Qe.eventSheet(quick97 === true);
  if (!e) return;
  const t = r,
    a = t.tick,
    n = Ha(at)?.record,
    l = new Map(),
    o = new Map(t.cities.filter((k) => !k.dormant).map((k) => [k.cell, k]));
  function d(k) {
    if (!k || !k.text || k.tick > a || t.events[k.id - 1] !== k || ["intent", "fleet", "world"].includes(k.kind))
      return;
    const u = It(k),
      g = k.actors || k.pair || [];
    if (
      u < 0 ||
      !ve.accepts({ record: k.id, actors: g, cell: u }) ||
      (re.followed && !g.includes(re.followed)) ||
      (re.tracked && !re.tracked.split("-").every((i) => g.includes(Number(i))))
    )
      return;
    let f = l.get(u);
    if (!f) {
      const i = o.get(u);
      ((f = {
        name:
          i?.localName ||
          i?.name ||
          t.regions.find((b) => b.id === t.region[u])?.name ||
          k.place ||
          Yt[t.terrain[u]] ||
          "Event",
        at: u,
        town: i,
        here: e.seen(u),
        events: [],
      }),
        l.set(u, f));
    }
    f.events.includes(k) || f.events.push(k);
  }
  n && d(t.events[n - 1]);
  for (let k = t.events.length - 1; k >= Math.max(0, t.events.length - 180); k--) d(t.events[k]);
  const y = Array.from(l.values());
  if (quick97 === true) return y.filter((item) => !item.here).length;
  for (const k of y) k.events.sort((u, g) => g.tick - u.tick || g.id - u.id);
  wt("Event map", (k, u) => {
    if ((u.classList.add("event-atlas"), !y.length)) {
      (k.append(v("p", "No recent events with a map location match this view.")),
        k.append(
          ge(
            "Open live news",
            () => {
              (u.close(), Vn("news"));
            },
            "event-news",
          ),
        ));
      return;
    }
    const g = v("div", void 0, "atlas-filters"),
      f = v("section", void 0, "atlas-spread"),
      i = v("div", void 0, "atlas-chart"),
      b = v("canvas"),
      A = v("div", void 0, "atlas-pins"),
      M = v("div", void 0, "atlas-cities"),
      P = v("section", void 0, "atlas-feature"),
      s = v("div", void 0, "atlas-illustration"),
      E = v("div", void 0, "atlas-heading"),
      T = v("strong"),
      L = v("small"),
      p = v("p"),
      q = v("div", void 0, "atlas-acts"),
      S = v("div", void 0, "atlas-entries"),
      B = v("div", void 0, "atlas-key"),
      ae = v("span"),
      R = v("span");
    (B.append(ae, R), b.setAttribute("aria-hidden", "true"), i.append(b, A), f.append(i, B, M));
    let H = 0,
      G = [],
      X,
      Y,
      x = 0,
      w = 0,
      c,
      m = [],
      I = 0,
      W = null,
      $ = -1,
      F = -1,
      ue = 0,
      fe = null,
      ie = new Map();
    const O = ge("Border film", _e, "border-film");
    O.setAttribute("aria-pressed", "false");
    const N = v("section", void 0, "border-reel"),
      D = v("div", void 0, "border-controls"),
      K = v("b"),
      pe = ge("Play", Fe, "border-play"),
      we = ge("›", () => xe($ + 1), "border-next"),
      Pe = ge("‹", () => xe($ - 1), "border-prev"),
      Re = v("input"),
      We = v("div", void 0, "border-changes"),
      qe = ge("Event date", () => xe(F), "border-reset");
    ((Re.type = "range"),
      (Re.min = "0"),
      (Re.step = "1"),
      Re.setAttribute("aria-label", "Saved border date"),
      (Re.oninput = () => xe(+Re.value)),
      Pe.setAttribute("aria-label", "Earlier map"),
      we.setAttribute("aria-label", "Later map"),
      D.append(Pe, pe, K, we),
      N.append(D, Re, We),
      (N.hidden = !0),
      f.append(N),
      B.insertBefore(O, R));
    let Ie = 0,
      Ue = null;
    const J = v("canvas", void 0, "border-trend");
    ((J.width = 190), (J.height = 46));
    const oe = ge("Tap land to track", z, "border-track");
    (B.insertBefore(oe, O), (oe.hidden = !0));
    function ne(ee) {
      ((Ie = ee > 0 && ee !== Ie ? ee : 0), ke(), (fe = null), Ge($));
    }
    function z() {
      if (Ie) return ne(0);
      const ee = [...se($).totals.values()].sort((ye, Le) => Le.land - ye.land)[0];
      ee && ne(ee.id);
    }
    i.addEventListener("click", (ee) => {
      if ($ < 0 || !Ue || !u.open) return;
      const ye = b.getBoundingClientRect(),
        Le = Math.floor(((ee.clientX - ye.left - Ue.dx) * W.width) / Ue.w),
        me = Math.floor(((ee.clientY - ye.top - Ue.dy) * W.height) / Ue.h);
      Le < 0 || me < 0 || Le >= W.width || me >= W.height || ne(se($).ids[Le + me * W.width]);
    });
    function le(ee, ye) {
      const Le = ee.totals.get(Ie),
        me = ye?.totals.get(Ie),
        Ee = Le?.name || ee.pal.find((xt) => xt[0] === Ie)?.[1],
        Ne = Le && me ? Le.land - me.land : null,
        tt = Le ? Le.land.toLocaleString("en-US") + " cells" : Ee ? "No count" : "Outside record",
        bt = v("span"),
        yt = v("b", tt);
      if ((bt.append(v("em", Ee || "Not listed"), yt), Ne !== null)) {
        const xt = v("b", (Ne > 0 ? "+" : "") + Ne);
        ((xt.style.color = Ne > 0 ? "#93f9cf" : Ne < 0 ? "#ffb98d" : "#eee0b2"), bt.append(xt));
      }
      bt.title = (Ee || "Not listed") + " · " + tt;
      const Rt = W.frames.map((xt, Ht) => se(Ht).totals.get(Ie)?.land),
        Wt = Rt.filter(Number.isFinite);
      if ((We.replaceChildren(bt), (We.dataset.tracked = Ie), Wt.length < 2)) return;
      const ft = J.getContext("2d"),
        $e = Math.min(...Wt),
        Be = Math.max(...Wt),
        Pt = (xt, Ht) => [
          6 + (178 * (W.frames[xt][0] - W.frames[0][0])) / Math.max(1, W.frames.at(-1)[0] - W.frames[0][0]),
          Be === $e ? 22 : 39 - (32 * (Ht - $e)) / (Be - $e),
        ];
      (ft.clearRect(0, 0, 190, 46),
        ft.beginPath(),
        (ft.lineJoin = "round"),
        Rt.forEach((xt, Ht) => {
          xt != null && ft[Rt[Ht - 1] != null ? "lineTo" : "moveTo"](...Pt(Ht, xt));
        }),
        (ft.strokeStyle = "#99e5d2"),
        (ft.lineWidth = 3),
        ft.stroke(),
        Le && (ft.beginPath(), ft.arc(...Pt($, Le.land), 5, 0, Math.PI * 2), (ft.fillStyle = "#ffda69"), ft.fill()),
        (J.title = "Recorded land area · " + $e + " to " + Be + " cells"),
        J.setAttribute("aria-label", J.title),
        We.append(J));
    }
    function ke() {
      (clearTimeout(ue), (ue = 0), (pe.textContent = "Play"), pe.setAttribute("aria-pressed", "false"));
    }
    function Se() {
      if (!u.open || $ < 0 || document.hidden) {
        ke();
        return;
      }
      (Ge($ + 1), $ === W.frames.length - 1 ? ke() : (ue = setTimeout(Se, 980)));
    }
    function Fe() {
      if (ue) {
        ke();
        return;
      }
      ($ >= W.frames.length - 1 && Ge(0),
        (pe.textContent = "Pause"),
        pe.setAttribute("aria-pressed", "true"),
        (ue = setTimeout(Se, 980)));
    }
    function xe(ee) {
      (ke(), Ge(ee));
    }
    function He() {
      ((F = W.frames.findLastIndex((ee) => ee[0] <= Y.tick)), xe(Math.max(0, F)));
    }
    function _e() {
      if ((ke(), W || (W = Ut.serialize()), !W?.frames?.length)) {
        ((O.textContent = "No maps"), (O.disabled = !0));
        return;
      }
      const ee = $ < 0;
      ((A.hidden = M.hidden = ae.hidden = R.hidden = Gt.hidden = ee),
        (Ie = 0),
        (fe = null),
        (oe.hidden = N.hidden = qe.hidden = !ee),
        f.classList.toggle("past", ee),
        (O.textContent = ee ? "‹ Event pins" : "Border film"),
        O.setAttribute("aria-pressed", String(ee)),
        ee
          ? (B.append(qe),
            (Re.max = String(W.frames.length - 1)),
            (pe.disabled = Re.disabled = W.frames.length < 2),
            He())
          : (($ = -1), st()));
    }
    function se(ee) {
      if (ee < 0) return null;
      if (ie.has(ee)) return ie.get(ee);
      const [ye, Le, me] = W.frames[ee],
        Ee = Le.map(($e) => W.palette[$e]),
        Ne = W.width * W.height,
        tt = pi(me, Ne, Ee.length),
        bt = W.neutral?.[ee] ? pi(W.neutral[ee], Math.ceil(Ne / 8), 255) : null,
        yt = W.details?.[ee]?.[0],
        Rt = new Map();
      yt && Ee.forEach(([$e, Be, Pt], xt) => Rt.set($e, { id: $e, name: Be, color: Pt, land: yt[xt] }));
      const Wt = new Float64Array(Ne);
      for (let $e = 0; $e < Ne; $e++)
        Wt[$e] = tt[$e] ? Ee[tt[$e] - 1][0] : bt && bt[$e >>> 3] & (1 << ($e & 7)) ? -1 : 0;
      const ft = { tick: ye, pal: Ee, cells: tt, ids: Wt, totals: Rt };
      return (ie.set(ee, ft), ft);
    }
    function Ge(ee) {
      $ = Math.min(Math.max(0, ee), W.frames.length - 1);
      const ye = se($),
        Le = se($ - 1);
      ((Re.value = String($)),
        Re.setAttribute("aria-valuetext", ct(ye.tick)),
        (Pe.disabled = !$),
        (we.disabled = $ === W.frames.length - 1),
        (K.textContent = ct(ye.tick)),
        (qe.disabled = F < 0),
        (qe.textContent =
          F < 0 ? "No prior map" : $ !== F ? "To event" : ye.tick === Y.tick ? "Event date" : "Prior map"),
        (oe.textContent = Ie ? "Clear focus ×" : "Largest realm"),
        (oe.title = Ie ? "Clear country focus" : "Track the largest realm or tap land on the chart"),
        oe.setAttribute("aria-label", Ie ? "Clear country focus" : "Track largest country or tap any on map"),
        (qe.title = F < 0 ? "No saved map before this event" : "Nearest recorded borders at or before " + ct(Y.tick)),
        We.replaceChildren());
      const me = [];
      if (Le?.totals.size && ye.totals.size)
        for (const Ne of new Set([...ye.totals.keys(), ...Le.totals.keys()])) {
          const tt = Le.totals.get(Ne),
            bt = ye.totals.get(Ne),
            yt = (bt?.land || 0) - (tt?.land || 0);
          yt && me.push({ n: yt, ...(bt || tt) });
        }
      me.sort((Ne, tt) => tt.n - Ne.n);
      for (const Ne of [me[0], me.at(-1)]) {
        if (!Ne || (Ne === me[0] && We.childElementCount)) continue;
        const tt = v("span"),
          bt = v("i"),
          yt = v("b", (Ne.n > 0 ? "+" : "−") + Math.abs(Ne.n));
        ((bt.style.background = Ne.color),
          (yt.style.color = Ne.n > 0 ? "#9df7d0" : "#ffba95"),
          tt.append(bt, v("em", Ne.name), yt),
          (tt.title = Ne.name + " · " + yt.textContent + " land cells since " + ct(Le.tick)),
          We.append(tt));
      }
      (We.childElementCount ||
        (We.textContent = Le
          ? !ye.totals.size || !Le.totals.size
            ? "Land totals unavailable"
            : "No net change in land"
          : "Tap land to follow a country"),
        Ie ? le(ye, Le) : delete We.dataset.tracked);
      const Ee = Le
        ? (Ie ? "Land cells" : "Top changes") + " since " + ct(Le.tick)
        : "First map · ring marks the event site";
      ((N.dataset.tick = ye.tick),
        (N.dataset.relative = ye.tick < Y.tick ? "before" : ye.tick === Y.tick ? "at" : "after"),
        st(),
        (lt.textContent =
          Ee + (fe?.changed ? " · gold marks shifts" : "") + (!Ie && Le ? " · Tap land to track" : "")));
    }
    const lt = v("small", void 0, "film-legend");
    N.append(lt);
    const Gt = v("span", "Current borders", "border-present");
    B.insertBefore(Gt, O);
    function C(ee, ye, Le, me, Ee, Ne) {
      const tt = se($),
        bt = se($ - 1),
        yt = W.width,
        Rt = W.height;
      if (!fe || fe.frame !== $) {
        const $e = v("canvas"),
          Be = 6;
        (($e.width = yt * Be), ($e.height = Rt * Be));
        const Pt = e.borderSheet($e.getContext("2d"), tt, bt, yt, Rt, Be, Ie);
        fe = { frame: $, ink: $e, changed: Pt };
      }
      ((Ue = { dx: me, dy: Ee, w: t.w * Ne, h: t.h * Ne }),
        (ee.fillStyle = "#102e3d"),
        ee.fillRect(0, 0, ye, Le),
        ee.drawImage(fe.ink, me, Ee, t.w * Ne, t.h * Ne),
        (b.dataset.changed = fe.changed));
      const Wt = me + ((X.at % t.w) + 0.5) * Ne,
        ft = Ee + (Math.floor(X.at / t.w) + 0.5) * Ne;
      (ee.beginPath(),
        ee.arc(Wt, ft, 7, 0, Math.PI * 2),
        (ee.lineWidth = 4),
        (ee.strokeStyle = "#0c2133"),
        ee.stroke(),
        (ee.lineWidth = 2),
        (ee.strokeStyle = "#ffe698"),
        ee.stroke(),
        ee.beginPath(),
        ee.arc(Wt, ft, 2, 0, 7),
        (ee.fillStyle = "#fff5cd"),
        ee.fill());
    }
    u.addEventListener("close", ke, { once: !0 });
    const V = (ee, ye) => ye.tick - ee.tick || ye.id - ee.id,
      U = () =>
        G.map((ee) => ee.events[0])
          .sort(V)
          .map((ee) => ee.id),
      j = ge(
        "Watch event",
        () => {
          if (t !== r || r.events[Y.id - 1] !== Y) return;
          const ee = X.events.map((ye) => ye.id);
          (u.close(), gt(Y.id, ee));
        },
        "atlas-watch",
      ),
      Q = ge(
        "",
        () => {
          const ee = U();
          t !== r || ee.length < 2 || ee.some((ye) => t.events[ye - 1]?.id !== ye) || (u.close(), Ja(ee));
        },
        "atlas-tour",
      );
    const visit97 = ge(
      "Visit",
      () => {
        const spot = X?.town;
        if (spot && r === t && !spot.dormant && t.cities.includes(spot)) {
          u.close();
          dt(spot);
        }
      },
      "visit97",
    );
    (q.append(j, visit97, Q), E.append(T, L), P.append(s, E, p, q, S), k.append(g, f, P));
    for (const ee of [M, S])
      ee.addEventListener(
        "wheel",
        (ye) => {
          if (ye.ctrlKey || Math.abs(ye.deltaX) > Math.abs(ye.deltaY)) return;
          const Le = ee.scrollLeft;
          ((ee.scrollLeft += ye.deltaY * (ye.deltaMode === 1 ? 24 : 1)), ee.scrollLeft !== Le && ye.preventDefault());
        },
        { passive: !1 },
      );
    const Z = ["All", "In view", "Off screen"],
      te = [y, y.filter((ee) => ee.here), y.filter((ee) => !ee.here)];
    te.forEach((ee, ye) => {
      const Le = ge(
        Z[ye] + " · " + ee.length,
        () => {
          ((H = ye), (I = 0), Ct());
        },
        "",
      );
      ((Le.disabled = !ee.length), g.append(Le));
    });
    function ce(ee) {
      u.open &&
        (c && ze() && !document.hidden && ee - w > 66 && (c.paint(ee / 1e3), (w = ee)),
        c && ze() && (x = requestAnimationFrame(ce)));
    }
    function he(ee) {
      ((Y = ee), $ >= 0 && He());
      const ye = Nt(ee);
      (cancelAnimationFrame(x),
        (c = null),
        s.replaceChildren(),
        (s.hidden = !h("artTowns").checked),
        s.hidden || ((c = nn(ye)), s.append(c.canvas), ze() && (x = requestAnimationFrame(ce))),
        (T.textContent = X.name),
        (L.textContent = ct(ee.tick) + " · " + ye.label),
        (p.textContent = ee.text),
        (P.dataset.record = ee.id));
      visit97.hidden = !X.town;
      visit97.setAttribute("aria-label", "Visit " + X.name);
      G.forEach((loc97, num97) => {
        const ev97 = loc97 === X ? ee : loc97.events[0];
        describe97(A.children[num97], loc97, ev97, Nt(ev97).label);
      });
      for (const Le of S.children) Le.setAttribute("aria-pressed", String(Number(Le.dataset.record) === ee.id));
    }
    function Ce(ee, ye = ee.events[0]) {
      X = ee;
      for (const me of [M, A])
        for (const Ee of me.children) Ee.setAttribute("aria-pressed", String(Number(Ee.dataset.cell) === ee.at));
      const Le = M.querySelector("[aria-pressed=true]");
      if (
        (Le &&
          M.scrollTo({
            left: Le.offsetLeft - (M.clientWidth - Le.offsetWidth) / 2,
            behavior: ze() ? "smooth" : "auto",
          }),
        S.replaceChildren(),
        ee.events.length > 1)
      )
        for (const me of ee.events) {
          const Ee = Nt(me),
            Ne = ge("", () => he(me), "atlas-entry");
          ((Ne.dataset.record = me.id),
            (Ne.title = me.text),
            Ne.setAttribute("aria-label", ct(me.tick) + " · " + me.text),
            Ne.append(v("small", ct(me.tick)), v("b", Ee.label)),
            Ee.a?.flag && Ne.append(At(Ee.a)),
            S.append(Ne));
        }
      ((S.hidden = !S.childElementCount),
        he(ye),
        (S.scrollLeft = 0),
        (ae.textContent =
          (ee.here ? "In view" : "Off screen") +
          " · " +
          ee.events.length +
          (ee.events.length === 1 ? " event" : " events")),
        st());
    }
    function st() {
      if (!u.open || !X) return;
      const ee = i.clientWidth,
        ye = i.clientHeight;
      if (ee < 1 || ye < 1) return;
      const Le = Math.min(window.devicePixelRatio || 1, 2);
      ((b.width = Math.round(ee * Le)), (b.height = Math.round(ye * Le)));
      const me = b.getContext("2d");
      me.scale(b.width / ee, b.height / ye);
      const Ee = Math.min(ee / t.w, ye / t.h),
        Ne = (ee - t.w * Ee) / 2,
        tt = (ye - t.h * Ee) / 2;
      if ($ >= 0) {
        C(me, ee, ye, Ne, tt, Ee);
        return;
      }
      ((me.fillStyle = "#122e39"),
        me.fillRect(0, 0, ee, ye),
        me.drawImage(e.image, Ne, tt, t.w * Ee, t.h * Ee),
        (me.strokeStyle = "#ffe8a922"),
        (me.lineWidth = 0.7),
        me.beginPath());
      for (let Be = 0; Be < ee; Be += 34) (me.moveTo(Be, 0), me.lineTo(Be, ye));
      for (let Be = 0; Be < ye; Be += 34) (me.moveTo(0, Be), me.lineTo(ee, Be));
      me.stroke();
      const bt = Ne + e.left * Ee,
        yt = tt + e.top * Ee;
      ((me.fillStyle = "#06192545"),
        me.beginPath(),
        me.rect(0, 0, ee, ye),
        me.rect(bt, yt, e.width * Ee, e.height * Ee),
        me.fill("evenodd"),
        me.save(),
        me.beginPath(),
        me.rect(Ne, tt, t.w * Ee, t.h * Ee),
        me.clip(),
        (me.fillStyle = "#04162866"));
      for (const Be of e.blocked) me.fillRect(bt + Be.l * Ee, yt + Be.t * Ee, (Be.r - Be.l) * Ee, (Be.b - Be.t) * Ee);
      (me.restore(),
        (me.strokeStyle = "#fcebcf"),
        (me.lineWidth = 1.5),
        me.setLineDash([5, 3]),
        me.strokeRect(bt, yt, e.width * Ee, e.height * Ee),
        me.setLineDash([]));
      const Rt = (Be) => [Ne + ((Be % t.w) + 0.5) * Ee, tt + (Math.floor(Be / t.w) + 0.5) * Ee];
      pins97(me, ee, ye, A, G, X, Rt);
      for (const Be of [...G.filter((Pt) => Pt !== X), X]) {
        const [Pt, xt] = Rt(Be.at);
        (me.beginPath(),
          me.arc(Pt, xt, Be === X ? 5 : 3, 0, 7),
          (me.lineWidth = 2.2),
          (me.strokeStyle = "#101e2a"),
          me.stroke(),
          (me.fillStyle = Be === X ? "#ffcf76" : "#8ffddd"),
          me.fill());
      }
    }
    function Ct() {
      if (
        ((m = te[H]),
        (G = m.slice(I * 8, I * 8 + 8)),
        Array.from(g.children).forEach((ee, ye) => ee.setAttribute("aria-pressed", String(H === ye))),
        M.replaceChildren(),
        A.replaceChildren(),
        R.replaceChildren(),
        m.length > 8)
      ) {
        const ee = ge(
          I + 1 + " / " + Math.ceil(m.length / 8) + "  ›",
          () => {
            ((I = (I + 1) % Math.ceil(m.length / 8)), Ct());
          },
          "atlas-more",
        );
        (ee.setAttribute("aria-label", "Next group of places"), R.append(ee));
      } else R.textContent = "";
      (G.forEach((ee, ye) => {
        const Le = ge(String(ye + 1), () => Ce(ee), "atlas-pin");
        ((Le.dataset.cell = ee.at),
          Le.setAttribute("aria-label", "Show " + ee.name),
          ticket97(Le, ee, ye + 1, ee.town && h("artTowns").checked ? ht(pt(t, ee.town).index, true) : null),
          describe97(Le, ee, ee.events[0], Nt(ee.events[0]).label),
          A.append(Le));
        const me = ge("", () => Ce(ee), "atlas-site");
        ((me.dataset.cell = ee.at),
          ee.town && h("artTowns").checked && me.append(ht(pt(t, ee.town).index, !0)),
          me.append(v("b", ye + 1 + " · " + ee.name), v("small", Nt(ee.events[0]).label)),
          M.append(me));
      }),
        (Q.hidden = G.length < 2),
        (Q.textContent = "Play " + G.length + " places"),
        (Q.title = "Latest event at each displayed place, oldest first"),
        Ce(G[0], G[0].events.find((ee) => ee.id === n) || G[0].events[0]));
    }
    const vt = new ResizeObserver(st);
    (u.addEventListener(
      "close",
      () => {
        (vt.disconnect(), cancelAnimationFrame(x));
      },
      { once: !0 },
    ),
      requestAnimationFrame(() => {
        u.open && (Ct(), vt.observe(i));
      }));
  });
}
let hi = null,
  oo = 0;
function ol(e) {
  const t = ve?.cue;
  if (
    (t !== hi && ((oo = 0), (hi = t)),
    !t ||
      !re.autoCamera ||
      re.cameraHeld ||
      _ ||
      de.page ||
      !h("showWire").checked ||
      !ze() ||
      t.item.cell == null ||
      t.item.record !== at?.record ||
      h("wire").dataset.state !== "moving")
  )
    return e;
  const a = Math.min(e, Math.max(0, 1100 - oo));
  return ((oo += a), e - a);
}
function ui(e) {
  const t = r.player,
    a = Ae(e),
    n = r.cities.filter((d) => r.owner[d.cell] === t && r.title[d.cell] === e);
  let l = 0,
    o = 0;
  for (let d = 0; d < r.owner.length; d++)
    r.owner[d] === t && r.title[d] === e ? l++ : r.owner[d] === e && r.title[d] === t && o++;
  wt("Treaty with " + a.name, (d, y) => {
    d.append(
      v(
        "p",
        "Your forces occupy " +
          l +
          " of their cells. They occupy " +
          o +
          " of yours. Choose which borders the treaty will recognize.",
        "dialog-note",
      ),
    );
    const k = [
        ["occupation", "Recognize the current front", "Keep your " + l + " occupied cells and cede their " + o + "."],
        ["statusQuo", "Restore the prewar border", "Both nations return the land they occupy."],
        [
          "city",
          "Claim an anchor city",
          n.length
            ? "Keep one city and its connected occupied land up to four steps away."
            : "You must occupy one of their treaty-owned cities first.",
        ],
      ],
      u = document.createElement("select");
    (ya(u, n), u.setAttribute("aria-label", "Occupied city to claim"), (u.hidden = !0));
    let g = "occupation";
    const f = v("p", void 0, "dialog-note");
    f.setAttribute("role", "status");
    const i = Oe("Sign treaty", () => {
      Zt("peace", { nation: e, terms: g, city: Number(u.value) }) && y.close();
    });
    function b() {
      const A = Di(r, t, e, g, Number(u.value));
      ((f.textContent = A.reason), (i.disabled = !A.accepted));
    }
    for (const [A, M, P] of k) {
      const s = v("label", void 0, "treaty-option"),
        E = v("input");
      ((E.type = "radio"), (E.name = "peace-terms"), (E.checked = A === g), (E.disabled = A === "city" && !n.length));
      const T = v("span");
      (T.append(v("strong", M), v("small", P)),
        s.append(E, T),
        d.append(s),
        (E.onchange = () => {
          ((g = A), (u.hidden = A !== "city"), b());
        }));
    }
    ((u.onchange = b), d.append(u, f, i), b());
  });
}
function mi(e, t) {
  const a = St.issues,
    n = a.get(nt),
    l = v("p", void 0, "save-feedback");
  l.setAttribute("role", "status");
  const o = v("div", void 0, "save-buttons");
  function d(g) {
    l.textContent = g;
  }
  if (a.size) {
    const g = {
      conflict:
        "Another session changed the saved world. Its copy has been protected. Export this world before loading the saved one.",
      invalid:
        "The autosave is unreadable. Its original contents have been protected. Export this world for safekeeping.",
      quota: "Storage is full. Export this world, free up space and retry the autosave.",
      unavailable: "Storage is unavailable. You can still export the running world. Retry when storage is available.",
    };
    if ((n && e.append(v("p", "This world is running in memory. " + g[n], "save-problem")), a.has(on))) {
      const f = a.get(on) === "conflict";
      (e.append(
        v(
          "p",
          f
            ? "Another session changed the quick save. Load it first to avoid replacing its changes."
            : "The quick save could not be read or updated. The autosave is separate.",
          "save-problem",
        ),
      ),
        f ||
          o.append(
            Oe("Retry quick save", async () => {
              d((await _t(on, !0)) ? "Quick save updated." : "Quick save is still unavailable.");
            }),
          ));
    }
  }
  e.append(
    v(
      "p",
      "Keep a separate JSON copy for another device or to recover after reinstalling. Only the file picker can confirm a completed download.",
      "dialog-note",
    ),
  );
  const y = Oe("Export campaign file", async () => {
      const g =
        "Common-Atlas-" +
        (String(r.seed)
          .replace(/[^a-zA-Z0-9_-]+/g, "-")
          .slice(0, 50) || "world") +
        "-Y" +
        (Math.floor(r.tick / 4) + 1) +
        ".json";
      ((y.disabled = !0), d("Preparing the complete campaign…"));
      try {
        const f = await Bi(qa());
        t.open && d(Yi(g, f));
      } catch (f) {
        d(f.message || "Could not prepare the export.");
      } finally {
        y.disabled = !1;
      }
    }),
    k = (g) => {
      const f = {
        saved: "Campaign file saved.",
        canceled: "Export canceled.",
        busy: "Another file is still being saved.",
        error: "Could not save this file. Try exporting again.",
      }[g.detail?.status];
      f && d(f);
    };
  (window.addEventListener("atlas-export", k),
    t.addEventListener("close", () => window.removeEventListener("atlas-export", k), { once: !0 }));
  const u = document.createElement("input");
  if (
    ((u.type = "file"),
    (u.accept = ".json,application/json"),
    (u.hidden = !0),
    u.addEventListener("change", async () => {
      const g = u.files[0];
      if (g)
        try {
          if (g.size > go) throw Error("Choose a campaign up to 32 MiB.");
          const f = mn(await bo(await g.text()));
          t.open && _n() && (await Bn(() => cn(f), t, "Campaign imported."));
        } catch (f) {
          d(f.message || "Campaign could not be imported.");
        } finally {
          u.value = "";
        }
    }),
    o.append(
      y,
      Oe("Import campaign file", () => u.click()),
    ),
    n)
  ) {
    const g = Oe("Retry autosave", async () => {
        ((g.disabled = !0),
          (await _t(nt, !0)) && t.open
            ? (t.close(), rt("Autosave updated."))
            : d("The autosave is still unavailable or has changed. Export this world to keep a copy."),
          (g.disabled = !1));
      }),
      f = Oe("Open stored autosave", async () => {
        if (window.confirm("Discard this running session and open the stored autosave?"))
          try {
            const i = await St.read(nt, mn, () => t.open);
            if (!t.open) return;
            if (!i) {
              d("There is no saved world yet. Retry the autosave.");
              return;
            }
            (cn(i), Ke("inspect"), an(), de.show(), t.close(), Lt(), rt("Saved world reopened."));
          } catch {
            d("The stored world could not be opened. This session is still running.");
          }
      });
    o.append(g, f);
  }
  (e.append(o, u, l),
    St.read(ia, (g) => ({ seed: g.world?.seed }))
      .then((g) => {
        !t.open ||
          !g ||
          o.append(
            Oe("Resume previous world", async () => {
              try {
                const f = await St.read(ia, mn);
                if (!f) {
                  d("There is no previous world.");
                  return;
                }
                t.open && _n() && (await Bn(() => cn(f), t, "Previous world resumed."));
              } catch {
                d("The previous world could not be loaded.");
              }
            }),
          );
      })
      .catch(() => {
        t.open &&
          e.append(v("p", "The previous world is unavailable. Import and export are still available.", "dialog-note"));
      }));
}
function story93(C, h, B, W, N, X) {
  const S = document.getElementById("liveStories"),
    E = S.parentElement,
    l = (e, a, w) => {
      const c = document.createElement(e);
      return ((c.className = a), (c.textContent = w || ""), c);
    },
    k = (e, a, w, c) => {
      const r = l("button", e, a);
      return ((r.type = "button"), (r.title = w), r.setAttribute("aria-label", w), (r.onclick = c), r);
    },
    m = l("div", "story93"),
    L = l("div", "top93"),
    f = l("div", "tabs93"),
    M = k("prev93", "‹", "Earlier event", () => j(1)),
    I = k("next93", "›", "Later event", () => j(-1)),
    y = l("small", "count93"),
    F = k("find93", "Search all", "Search the world chronicle", W),
    s = k("play93", "", "Watch on map", () => Q()),
    t = l("span", "words93"),
    i = l("span", "image93"),
    n = l("strong", "title93"),
    o = l("span", "when93"),
    x = l("span", "badge93", "▷  Watch");
  (L.append(l("strong", "", "Replays"), F, M, y, I),
    t.append(o, n),
    s.append(i, t),
    m.append(L, s, f),
    (m.hidden = !0),
    S.before(m));
  const u = ["Recent", "Conflict", "Diplomacy", "Other"];
  let O,
    g = [],
    d = 0,
    v = 0,
    b,
    D,
    z = 0,
    R = 0,
    H = 0,
    T = null,
    A = !1;
  const Y = (e) =>
    [
      "war",
      "revolt",
      "capture",
      "liberation",
      "separatists",
      "siege",
      "challenge",
      "independence",
      "landing",
      "strike",
      "raid",
      "battle",
    ].includes(e.kind)
      ? 1
      : [
            "peace",
            "coalition",
            "alliance",
            "embassy",
            "marriage",
            "trade",
            "marketpact",
            "exchange",
            "accord",
            "renewal",
            "truce",
            "standdown",
            "protectorate",
            "kinship",
            "indemnity",
            "kinaid",
            "subsidy",
          ].includes(e.kind)
        ? 2
        : 3;
  function Q() {
    let e = g[d];
    O === C() &&
      O.events[e.id - 1] === e &&
      B(
        e.id,
        g.map((a) => a.id),
      );
  }
  function j(e) {
    ((d = Math.max(0, Math.min(g.length - 1, d + e))), (A = !0), K());
  }
  function J() {
    if (((R = 0), E.hidden || document.hidden || m.hidden || !b || !N() || document.querySelector("dialog[open]")))
      return;
    const e = performance.now();
    (s.getBoundingClientRect().bottom > E.getBoundingClientRect().top &&
      s.getBoundingClientRect().top < innerHeight &&
      ((z += Math.min(0.125, (e - H) * 0.001)), b.paint(z)),
      (H = e),
      (R = setTimeout(J, 65)));
  }
  function q() {
    (clearTimeout(R), (H = performance.now()), (R = setTimeout(J, 70)));
  }
  function K() {
    const e = g[d];
    if (!e) return;
    const a = h(e),
      c = [a.place?.localName || a.place?.name || e.place || "", a.label, X(e.tick)].filter(Boolean).join(" · "),
      r = String(e.text).split(/(?<=[.!?])\s/)[0];
    ((n.textContent = r),
      (o.textContent = c),
      (s.dataset.id = e.id),
      (s.title = c + " — " + e.text),
      s.setAttribute("aria-label", "Replay " + s.title),
      (y.textContent = d + 1 + " / " + g.length),
      (M.disabled = d === g.length - 1),
      (I.disabled = d === 0),
      i.replaceChildren(),
      (b = null),
      (z = a.kind === "link" ? 3.34 : 0.91),
      document.getElementById("artTowns").checked &&
        ((b = nn(a, !0)), (b.canvas.className = "picture93"), i.append(b.canvas)),
      i.append(x),
      s.classList.toggle("plain93", !b),
      N() &&
        s.animate &&
        s.animate(
          [
            { opacity: 0.6, transform: "translateY(3px)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: 200 },
        ),
      q());
  }
  function G(e = !1) {
    if (E.hidden) {
      ((A = !1), (D = null), clearTimeout(R), (b = null));
      return;
    }
    const a = C();
    if (!a) return;
    O !== a && ((O = a), (v = 0), (d = 0), (A = !1), (D = null));
    const w = [
      a.events.length,
      a.events.at(-1)?.tick,
      a.events.at(-1)?.id,
      v,
      document.getElementById("artTowns").checked,
    ].join("/");
    if ((!e && D === w) || (!e && A && a.events[g[d]?.id - 1] === g[d])) return;
    D = w;
    const c = [];
    for (let r = a.events.length - 1; r >= 0 && c.length < 40; r--) {
      const p = a.events[r];
      p?.id === r + 1 && p.tick <= a.tick && p.text && !["intent", "fleet", "world"].includes(p.kind) && c.push(p);
    }
    if (((m.hidden = !c.length), !c.length)) {
      b = null;
      return;
    }
    (v && !c.some((r) => Y(r) === v) && (v = 0),
      (g = c.filter((r) => !v || Y(r) === v)),
      (d = 0),
      f.replaceChildren(),
      u.forEach((r, p) => {
        if (p && !c.some((U) => Y(U) === p)) return;
        const P = k("tab93", r, "Show " + r.toLowerCase() + " events", () => {
          ((v = p), (A = !0), G(!0));
        });
        (P.setAttribute("aria-pressed", String(p === v)), f.append(P));
      }),
      (f.hidden = f.children.length < 3),
      K());
  }
  return (
    s.addEventListener(
      "touchstart",
      (e) => {
        T = e.touches.length === 1 ? e.touches[0].clientX : null;
      },
      { passive: !0 },
    ),
    s.addEventListener(
      "touchend",
      (e) => {
        (T != null &&
          Math.abs(e.changedTouches[0].clientX - T) > 48 &&
          (e.cancelable && e.preventDefault(), j(e.changedTouches[0].clientX > T ? -1 : 1)),
          (T = null));
      },
      { passive: !1 },
    ),
    (s.onkeydown = (e) => {
      ["ArrowRight", "ArrowLeft"].includes(e.key) && (e.preventDefault(), j(e.key === "ArrowRight" ? -1 : 1));
    }),
    new MutationObserver(() => G()).observe(E, { attributes: !0, attributeFilter: ["hidden"] }),
    document.addEventListener("visibilitychange", q),
    document.addEventListener("close", q, !0),
    matchMedia("(prefers-reduced-motion: reduce)").addEventListener?.("change", q),
    G
  );
}
function archive93(C, h, B, W, N, X, S) {
  const E = new Map(h.cities.filter((t) => !t.dormant).map((t) => [t.cell, t])),
    l = new Map(h.nations.map((t) => [t.id, t.name])),
    k = (t) =>
      String(t ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase(),
    m = new WeakMap();
  let L = [];
  const f = (t) => E.get(W(t)),
    M = (t) => f(t)?.localName || f(t)?.name || (typeof t.place == "string" ? t.place : "");
  B.placeholder = "City, nation, event or year";
  const I = (t) => {
      const i = t.event93;
      if (!i || !t.isConnected || !C.open) return;
      let n = nn(N(i), !0);
      const o = document.createElement("canvas");
      ((o.width = 172),
        (o.height = 118),
        o.setAttribute("aria-hidden", "true"),
        o.getContext("2d").drawImage(n.canvas, 89, 0, 218, 150, 0, 0, 172, 118),
        t.append(o));
    },
    y =
      typeof IntersectionObserver == "function"
        ? new IntersectionObserver((t) => {
            for (const i of t) i.isIntersecting && (y.unobserve(i.target), I(i.target));
          })
        : null;
  C.addEventListener("close", () => y?.disconnect(), { once: !0 });
  function F() {
    y?.disconnect();
    const t = k(B.value).trim().split(/\s+/).filter(Boolean),
      i = h.events
        .filter((n) => {
          if (!t.length) return !0;
          if (!m.has(n)) {
            let o = n.actors || n.pair || [];
            m.set(
              n,
              k([M(n), f(n)?.atlasName, n.text, n.kind, n.label, X(n.tick), ...o.map((x) => l.get(x))].join(" ")),
            );
          }
          return t.every((o) => m.get(n).includes(o));
        })
        .reverse();
    return (
      (L = i
        .filter((n) => h.events[n.id - 1] === n && n.tick <= h.tick && !["intent", "fleet"].includes(n.kind))
        .map((n) => n.id)),
      i
    );
  }
  function s(t, i) {
    if (!i?.id || ["intent", "fleet"].includes(i.kind) || i.tick > h.tick || h.events[i.id - 1] !== i) return;
    const n = document.createElement("button");
    ((n.type = "button"), (n.className = "link93"));
    const o = M(i),
      x = t.querySelector("time");
    if (
      (o && (x.textContent = o + " · " + x.textContent),
      n.setAttribute("aria-label", "Replay " + x.textContent + " · " + i.text),
      (n.title = "Replay this event"),
      n.append(...t.childNodes),
      t.append(n),
      y && document.getElementById("artTowns").checked)
    ) {
      const u = document.createElement("i");
      ((u.className = "mini93"), (u.event93 = i), u.setAttribute("aria-hidden", "true"), n.prepend(u), y.observe(u));
    }
    n.onclick = () => {
      let u = Math.max(0, L.indexOf(i.id) - 20);
      (C.close(), S(i.id, L.slice(u, u + 41)));
    };
  }
  return { results: F, row: s };
}
const refresh93 = story93(() => r, Nt, gt, il, ze, ct);
function il() {
  wt("World chronicle", (e, dialog93) => {
    const t = v("p", r.events.length + " recorded events · World seed " + r.seed, "dialog-note"),
      a = v("input");
    ((a.type = "search"), (a.placeholder = "Filter by nation or event"), a.setAttribute("aria-label", "Filter events"));
    const n = v("ol", void 0, "history-list"),
      l = Oe("Show earlier events", () => {
        ((o += 100), d());
      });
    const archiveUI93 = archive93(dialog93, r, a, It, Nt, ct, gt);
    let o = 100;
    function d() {
      const k = archiveUI93.results();
      (n.replaceChildren(
        ...k.slice(0, o).map((u) => {
          const g = v("li");
          return (g.append(v("time", ct(u.tick)), v("span", u.text)), archiveUI93.row(g, u), g);
        }),
      ),
        (l.hidden = o >= k.length),
        k.length || n.append(v("li", "No matching events.")));
    }
    (a.addEventListener("input", () => {
      ((o = 100), d());
    }),
      e.append(t, a, n, l),
      d());
  });
}
function gi() {
  wt("Choose a world", (e, t) => {
    const a = [...Vi, ...Qn];
    let n = a.find((m) => m.id === r.mapId) || a[0];
    const l = v("div", void 0, "world-gallery"),
      o = v("div", void 0, "chart-size"),
      d = v("select"),
      y = v("small"),
      k = v("label", "Map size");
    ((d.id = "chartSize"), (k.htmlFor = d.id));
    for (const m of mo) {
      const I = v("option", Ti(m));
      ((I.value = m.id), d.append(I));
    }
    ((d.value = mo.find((m) => m.w === r.w && m.h === r.h)?.id || "standard"), o.append(k, d, y));
    function u() {
      o.hidden = !Qn.includes(n);
      const m = Si(d.value),
        I = X.reduce((W, $) => W + ($.box.checked ? ($.id === 1 ? 2 : 1) : 0), 0);
      y.textContent =
        m.w +
        " × " +
        m.h +
        " · " +
        m.nations +
        " nations · " +
        m.nations * I +
        " formable nations" +
        (m.id === "planet" ? " · Slower on phones" : "");
    }
    d.onchange = () => {
      (u(), R());
    };
    const g = v("div", void 0, "world-seed-row"),
      f = v("label", "World seed", "world-seed"),
      i = v("input");
    ((i.type = "text"), (i.maxLength = 64), (i.spellcheck = !1), (i.autocomplete = "off"));
    const b = () => String(crypto.getRandomValues(new Uint32Array(1))[0]);
    i.value = b();
    const A = Oe("Reroll", () => {
      ((i.value = b()), R());
    });
    (f.append(i), g.append(f, A));
    const M = v("label", void 0, "pack-choice"),
      P = v("input"),
      s = v("span"),
      E = v("label", void 0, "pack-choice"),
      T = v("input");
    ((T.type = "checkbox"),
      E.append(T, v("span", "Large Earth · 1,200 × 600 · experimental, slower on phones")),
      (P.type = "checkbox"),
      M.append(P, s));
    const L = new Map(),
      p = new Map(),
      q = v("p", n.brief, "world-brief");
    let S = 0,
      B;
    const ae = new Map();
    function R(m = 0) {
      (clearTimeout(B), (w.textContent = ""));
      const I = ++S,
        W = i.value.trim(),
        $ = [];
      for (const ue of [n, ...a.filter((fe) => fe !== n)]) {
        const fe = ue.id === "earth" && T.checked,
          ie = Qn.includes(ue) ? d.value : "standard",
          O = ae.get(ue.id),
          N = ie + "/" + Number(fe) + "/" + W,
          D = O.dataset.preview !== N;
        (O.setAttribute("aria-busy", String(D)),
          D && W && W.length <= 64 && $.push({ spec: ue, art: O, key: N, large: fe, size: ie }));
      }
      function F() {
        if (!t.open || I !== S || W !== i.value.trim()) return;
        const { spec: ue, art: fe, key: ie, large: O, size: N } = $.shift();
        try {
          const D = O ? La(Ia(ue.id, W)) : rr(W, ue.id, N, !0);
          (xi(fe, D, { width: 144, labels: !1 }), (fe.dataset.preview = ie));
        } catch {
          (delete fe.dataset.preview,
            (fe.width = fe.width),
            n === ue && (w.textContent = "Preview unavailable. Try another seed."));
        }
        (fe.setAttribute("aria-busy", "false"), $.length && requestAnimationFrame(F));
      }
      $.length && (m ? (B = setTimeout(() => requestAnimationFrame(F), m)) : requestAnimationFrame(F));
    }
    ((i.oninput = () => R(320)),
      (i.onchange = T.onchange = () => R()),
      t.addEventListener("close", () => {
        (S++, clearTimeout(B));
      }));
    function H(m) {
      ((E.hidden = m.id !== "earth"),
        E.hidden && (T.checked = !1),
        (M.hidden = !["earth", "europe"].includes(m.id)),
        M.hidden && (P.checked = !1),
        (s.textContent = "Add " + (m.id === "earth" ? "1,000" : "500") + " fictional regional unions"),
        (n = m),
        u(),
        (q.textContent =
          m.brief + (m.id === "earth" ? " Starting borders are fictional. Coastlines from Natural Earth." : "")));
      for (const [I, W] of p) W.textContent = vo(I, m.id);
      for (const [I, W] of L) W.setAttribute("aria-pressed", String(I === n.id));
      R();
    }
    for (const m of a) {
      const I = Oe("", () => H(m));
      I.className = "world-card";
      const W = v("canvas");
      ((W.width = 144),
        (W.height = 86),
        W.setAttribute("aria-hidden", "true"),
        ae.set(m.id, W),
        I.append(W, v("strong", m.name), v("small", Qn.includes(m) ? "Generated world" : m.style)),
        L.set(m.id, I),
        l.append(I));
    }
    e.append(g, l, o, q);
    const G = v("fieldset", void 0, "world-tiers");
    G.append(v("legend", "Allow nation formations"));
    const X = [1, 2, 3].map((m) => {
        const I = v("label"),
          W = v("input");
        ((W.type = "checkbox"), (W.checked = !0));
        const $ = v("span", vo(m, n.id));
        return (p.set(m, $), (W.onchange = u), I.append(W, $), G.append(I), { id: m, box: W });
      }),
      Y = v("label", void 0, "pack-choice"),
      x = v("input");
    ((x.type = "checkbox"), Y.append(x, v("span", "Start paused in Nation studio")));
    const w = v("p", void 0, "form-error"),
      c = Oe("Watch new world", async () => {
        const m = i.value.trim();
        if (!m || m.length > 64) {
          w.textContent = "Enter a seed of 1–64 characters.";
          return;
        }
        if (_n())
          try {
            let I;
            const W = x.checked,
              $ = Bn(() => {
                (cr(m, n.id, P.checked, T.checked, d.value),
                  (r.enabledTiers = X.filter((F) => F.box.checked).map((F) => F.id)),
                  W && (je = !1),
                  (I = r));
              }, t);
            (W && I === r && Ma("nation"), await $);
          } catch (I) {
            w.textContent = I.message || "Could not prepare this world.";
          }
      });
    ((c.className = "brass"),
      e.append(G, M, E, Y, v("small", "A successful save keeps your previous world in Files.", "dialog-note"), w, c),
      H(n));
  });
}
function Ma(e) {
  (ji(
    r,
    {
      selectedNation: Ze,
      onChange: () => {
        Hn();
      },
      onPaint: (t) => {
        ((Ze = t),
          (sa = t),
          de.show("god"),
          (h("godTool").value = "paint"),
          (h("godOwner").value = String(t)),
          Ke("paint", "Tap land to paint " + (Ae(t)?.name || "the new nation") + "."));
      },
      onPick: (t, a) => {
        (Ke("pick", a || No.pick), (ca = t));
      },
    },
    e,
  ),
    (Xe = 0));
}
function rl() {
  wt("Field guide", (e) => {
    [
      [
        "Watch the world",
        "The clock advances one season per tick. Choose Smart adaptive to slow for founding towns, battles and later generations. Follow a nation to favor its news.",
      ],
      [
        "Formation campaigns",
        "Open Tools → Formation campaigns for an authored start, or Browse charters to track a goal in your current world. Missing cities and regions appear on the map. Proclaim your nation, then defend its charter for eight consecutive seasons.",
      ],
      [
        "Camera and map",
        "Drag to pan, pinch to zoom or move the frame in the overview. Fit shows the entire world. Open Layers to fill the screen again or hide controls.",
      ],
      [
        "Plan by season",
        "Game menu → Next season advances everyone once and pauses again. Play runs the same simulation continuously.",
      ],
      [
        "Play a country",
        "Tap a country to see its goals. Follow keeps the AI in charge. Play as gives you control. Pick a stance and tap a land cell to focus that front. The AI runs the other nations.",
      ],
      [
        "Read the map",
        "Political colors show who occupies each cell. Stripes mark disputed land. The title layer shows treaty ownership. Supply traces back to a held core city.",
      ],
      [
        "Shape the peace",
        "Spend gold on a fort, a core, or efficiency. Settle a war to transfer occupied territory. Lost homelands can revolt.",
      ],
      [
        "Follow a rivalry",
        "Open Live → Stories to follow a pair of courts. Their envoys take two seasons to deliver each reply. A refusal can lead to war or a withdrawal. Tap a record for the letters and the original terms.",
      ],
      [
        "Meet a ruler",
        "Open a nation’s court card for its current ambition and private reflection. History → Courts & correspondence connects letters, settlements, dynasties and the events behind them.",
      ],
      [
        "Changes of power",
        "Nations → Governments shows elections, families and reform pressure. Choose a nation to see the contenders. Tap the final result under the leader to read the tally, letters and claims.",
      ],
      [
        "Build a country",
        "Open Tools, then Nation studio to choose a government, design a flag and place a capital. In Formations, inspect historical rules or write a charter of your own.",
      ],
      [
        "Save or move devices",
        "Open the top-right menu to make a quick save. Campaign files exports a JSON file you can import on another phone or computer.",
      ],
    ].forEach(([t, a]) => {
      e.append(v("h3", t), v("p", a));
    });
  });
}
((h("chooseWorld").onclick = () => {
  (Ke("inspect"), gi());
}),
  (h("androidDownload").hidden = location.hostname === "appassets.androidplatform.net"),
  (h("timeGate").onclick = h("replay").onclick =
    () =>
      wt("Border timeline", (e, t) => {
        (t.classList.add("time-room"), Ut.open(r, e));
      })),
  h("nextDispatch").addEventListener("click", () => {
    be = !0;
  }));
for (const e of ["locateDispatch", "readDispatch"]) {
  const t = h(e);
  (t.addEventListener("pointerdown", () => {
    t._press = { world: r, row: at, state: h("wire").dataset.state, time: performance.now() };
  }),
    t.addEventListener("pointercancel", () => (t._press = null)));
}
function ll(e) {
  const t = e.currentTarget,
    a = e.detail && t._press;
  if (((t._press = null), a && a.world !== r)) return;
  const n = a && performance.now() - a.time < 5e3;
  if ((n ? a.state : h("wire").dataset.state) === "explore") {
    ((Mt = null), re.setAutoCamera(!0), (Qt = ""), (be = !0), Lt());
    return;
  }
  const l = (n ? a.row : at)?.record;
  if (!l && ve) return ba();
  if (l && r.events[l - 1]?.id === l) return gt(l);
  re.openDispatchRecord() || (de.show("live"), re.openDispatch());
}
((h("locateDispatch").onclick = h("readDispatch").onclick = ll),
  (h("governments").onclick = () => Ka(0)),
  (h("seatGovernment").onclick = () => Ka(Ze)),
  (h("historyGovernment").onclick = () => kt.openGovernment(Ze)),
  (h("liveStories").onclick = () => Vn("stories")),
  (h("openWars").onclick = () => Vn("wars")),
  (h("cameraSettings").onclick = () => Vn("settings")),
  (h("tracking").onclick = () => (r.player || re.followed ? On(r.player || re.followed) : Vn("stories"))),
  (h("cameraQuick").onclick = () => {
    const e = re.cameraHeld || !re.autoCamera;
    (re.setAutoCamera(e),
      e && (Mt = null),
      eo(),
      (be = !0),
      rt(
        e
          ? ve
            ? "Auto camera follows Smart headlines."
            : "Auto camera follows major events."
          : "Free camera. Drag the map to explore.",
      ));
  }),
  (h("commanding").onclick = () => On(r.player)),
  (h("locateNation").onclick = () => {
    const e = Ot(Ae(Ze));
    (de.show(), re.holdCamera(), e >= 0 && Qe.focusCell(e));
  }),
  (h("followHere").onclick = () => {
    const e = re.followed === Ze ? 0 : Ze;
    (de.show(), re.follow(e), (be = !0));
  }),
  (h("resetCamera").onclick = () => {
    (de.show(), re.holdCamera(), Qe.home());
  }),
  (h("campaignPlan").onclick = () => jt(Zn()?.ruleId)),
  (h("goalDisplay").onchange = () => {
    ((sn = h("goalDisplay").checked), (be = !0));
  }));
function Ca(e = !1) {
  if (_?.war && !r.player) return Do();
  if ((_ && mt(), Xt)) {
    rt("Finish editing the map before advancing a season.");
    return;
  }
  (e || de.show(), (je = !1), (Xe = 0), ao(), Lt(), _t(nt, !0));
}
((h("nextSeason").onclick = () => Ca()),
  (h("scenarioMenu").onclick = di),
  (h("pause").onclick = () => {
    if (_?.war && !r.player) return Xn(!_.broadcast);
    (_ ? (mt(), (je = !0)) : (je = !je), (Xe = 0), un(), (be = !0));
  }),
  (h("speed").onchange = () => {
    _ && mt();
    const e = h("speed").value;
    ((ve = e === "smart" ? In() : null),
      ve && !re.preferences().cameraOff && re.setAutoCamera(!0),
      ve || (Jt = Number(e) || 1),
      (Xe = 0),
      un(),
      (be = !0),
      ve && !de.page && Ve === "inspect" && Ba());
  }),
  (h("labels").onchange = () => {
    ((Nn = h("labels").checked), (be = !0));
  }),
  (h("layer").onchange = () => {
    ((Ft = h("layer").value), (be = !0));
  }),
  (h("playedSeed").onclick = () => {
    h("playedSeed").select();
  }),
  (h("oilDetail").value = String(ln)),
  (h("detailLevel").textContent = ln + "%"),
  (h("oilDetail").oninput = () => {
    ((ln = Number(h("oilDetail").value)), (h("detailLevel").textContent = ln + "%"), (be = !0));
  }),
  (h("oilDetail").onchange = () => {
    try {
      localStorage.setItem("common-atlas.paint-detail", String(ln));
    } catch {}
  }),
  (h("zoomIn").onclick = () => Qe.zoomBy(1.35)),
  (h("zoomOut").onclick = () => Qe.zoomBy(1 / 1.35)),
  (h("fit").onclick = () => {
    (de.show(), Qe.fit());
  }));
{
  const e = h("fit");
  let t = null,
    a = !1;
  (e.addEventListener("pointerdown", (n) => {
    ((a = !1), (t = n.isPrimary && n.pointerType === "touch" ? { x: n.clientX, y: n.clientY, id: n.pointerId } : null));
  }),
    e.addEventListener("pointercancel", () => (t = null)),
    e.addEventListener("pointerup", (n) => {
      const l = t;
      if (((t = null), !l || l.id !== n.pointerId || Math.hypot(l.x - n.clientX, l.y - n.clientY) > 12)) return;
      const o = e.getBoundingClientRect();
      n.clientX < o.left || n.clientX > o.right || n.clientY < o.top || n.clientY > o.bottom || ((a = !0), e.click());
    }),
    e.addEventListener(
      "click",
      (n) => {
        n.isTrusted && n.detail > 0 && a && n.stopImmediatePropagation();
      },
      !0,
    ));
}
((h("nationSelect").onchange = () => On(Number(h("nationSelect").value))),
  (h("possess").onclick = () => {
    const e = r.player === Ze ? 0 : Ze;
    (Zt("possess", { nation: e }, !0), Ke("inspect"));
  }),
  (h("stance").onchange = () => {
    const e = Ae(r.player);
    e && Zt("order", { ...e.order, stance: h("stance").value });
  }),
  h("effort") &&
    ((h("effort").oninput = () => {
      h("effortNumber").textContent = h("effort").value + "%";
    }),
    (h("effort").onchange = () => {
      const e = Ae(r.player);
      e && Zt("order", { ...e.order, effort: Number(h("effort").value) });
    })),
  (h("clearTarget").onclick = () => {
    const e = Ae(r.player);
    e && Zt("order", { ...e.order, target: -1 });
  }),
  (h("target").onclick = () => Ke("target")),
  (h("mapToolCancel").onclick = () => Ke("inspect")),
  (h("foreignNation").onchange = () => xn()),
  (h("applyForeign").onclick = () => {
    const e = Number(h("foreignNation").value),
      t = h("nationAction").value;
    t === "peace" && r.wars.some((a) => (a.a === r.player && a.b === e) || (a.a === e && a.b === r.player))
      ? ui(e)
      : t === "ally" &&
          r.alliances.some((a) => a.protectorate && [a.a, a.b].includes(r.player) && [a.a, a.b].includes(e))
        ? wt("End protection?", (a, n) => {
            const l = r.wars.some((o) => [r.player, e].some((d) => o.a === d || o.b === d));
            (a.append(
              v(
                "p",
                l
                  ? "Both countries must be at peace before ending a protection charter."
                  : "Tribute and mutual defense end. The subject becomes independent, with a truce of at least four years between both nations.",
                "dialog-note",
              ),
            ),
              l ||
                a.append(
                  Oe("End protection", () => {
                    (n.close(), Zt("endProtection", { nation: e }));
                  }),
                ),
              a.append(Oe("Keep charter", () => n.close())));
          })
        : Zt(t, { nation: e });
  }),
  (h("upgrade").onclick = () => Zt("upgrade")),
  (h("core").onclick = () => Ke("core")),
  (h("fort").onclick = () => Ke("fort")),
  (h("pactMenu").onclick = () => {
    (de.show("formations"), Fn.pacts());
  }),
  (h("formMenu").onclick = () => jt(void 0, Ze)),
  (h("formations").onclick = () => jt()),
  (h("studio").onclick = () => Ma("nation")),
  (h("newWorld").onclick = gi),
  (h("godActivate").onclick = () => {
    ((sa = Number(h("godOwner").value)), Ke(h("godTool").value));
  }),
  (h("brush").oninput = () => {
    ((h("brushValue").textContent = h("brush").value), (be = !0));
  }),
  (h("godOwner").onchange = () => {
    (Ve === "paint" || Ve === "city" || Ve === "terrain") && (sa = Number(h("godOwner").value));
  }),
  (h("godTool").onchange = () => {
    (Ke("inspect"), (h("terrainField").hidden = h("godTool").value !== "terrain"));
  }),
  (h("history").onclick = il),
  (h("help").onclick = rl),
  (h("fileMenu").onclick = () => wt("Campaign files", mi)),
  (h("save").onclick = async () => {
    (await _t(on)) && de.show();
  }),
  (h("load").onclick = async () => {
    try {
      const e = await St.read(on, mn, () => !0);
      if (!e) {
        rt("No quick save yet. Use Quick save to create one.");
        return;
      }
      _n() && (await Bn(() => cn(e), null, "Quick save loaded."));
    } catch {
      rt("The quick save could not be loaded.");
    }
  }),
  (h("audioSettings").onclick = () => wt("Sound & music", (e) => Ii(e, rn))));
function bi() {
  (rn.setScene("land"),
    (Et = !1),
    (Dt = 0),
    (Xe = 0),
    document.body.classList.remove("at-title"),
    (h("foyer").hidden = !0),
    xa.release(),
    (Fa = performance.now()),
    ki());
}
function wi() {
  Et ||
    (de.show(),
    Ke("inspect"),
    St.issues.has(nt) || _t(nt, !0),
    rn.setScene("menu"),
    (Et = !0),
    (Dt = 0),
    (Xe = 0),
    (h("feedback").hidden = !0),
    document.body.classList.add("at-title"),
    (h("foyer").hidden = !1),
    xa.home());
}
async function sl({
  data: e,
  prefs: t,
  scenario: a,
  play: n,
  mapId: l,
  seed: o,
  tiers: d,
  alternate: y,
  large: k,
  edit: u,
  cells: g,
  blank: f,
  opening: i,
  size: b,
  takeDraft: A,
  smartLaunch: M = !1,
}) {
  if (!Et || (r && !_n())) return !1;
  let P = e;
  if (i) {
    const {
      w: T,
      replay: L,
      meeting: p,
      cultural: q,
      homecoming: S,
      knowledge: B,
      chapter: ae,
      bid: R,
      market: H,
      journey: G = H || i.union,
    } = i;
    P = {
      w: T,
      replay: L,
      selected:
        i.chart?.owner ||
        G?.owner ||
        R?.owner ||
        i.political ||
        q?.owner ||
        S?.owner ||
        B?.recipient ||
        ae?.owner ||
        p?.a ||
        T.owner[i.province?.cell] ||
        T.nations[0].id,
      cell: i.chart?.cell ?? G?.cell ?? q?.cell ?? S?.cell ?? B?.cell ?? ae?.cell ?? i.province?.cell ?? -1,
      watch: G
        ? { followed: G.owner }
        : R
          ? { followed: R.owner, ...(p ? { tracked: [p.a, p.b].sort((X, Y) => X - Y).join("-") } : {}) }
          : i.political
            ? { followed: i.political }
            : q
              ? { followed: q.owner }
              : S
                ? { followed: S.owner }
                : B
                  ? { followed: B.recipient }
                  : ae
                    ? { followed: ae.owner }
                    : p
                      ? { tracked: [p.a, p.b].sort((X, Y) => X - Y).join("-") }
                      : {},
      speed: t.speed === "smart" ? "smart" : 1,
      labels: t.labels,
      layer: t.layer,
      playing: !1,
    };
  }
  if (!P) {
    let T = a ? xo(a.id) : (A?.(l, o, b) ?? Ia(l, o, b, !g));
    if (a && !n) {
      const L = la(T, "possess", { nation: 0 });
      if (!L.ok) throw Error(L.message);
    }
    (k && l === "earth" && (T = La(T)),
      g && Ri(T, { cells: g, mode: f ? "blank" : "towns" }),
      a || wo(T, { chronicles: !0, alternate: !!y }),
      d && (T.enabledTiers = d),
      a || Aa(T),
      a || (T.borderEvidence = 1),
      ra(T),
      (P = {
        w: T,
        selected: a?.nation || T.events[0]?.homeCourt || T.nations[0].id,
        cell: -1,
        speed: (n || u) && t.speed === "smart" ? 2 : t.speed,
        labels: t.labels,
        layer: t.layer,
        playing: !t.paused && !n && !u,
        watch: a && !n ? { followed: a.nation } : {},
      }));
  }
  !e && P.speed === "smart" && !n && !u && (P.watch = { ...P.watch, director: !0 });
  const s = Bn(() => cn(P), null, n ? a.opening : "", n ? "campaign" : "");
  if (
    (vi(),
    !e &&
      !i &&
      P.speed === "smart" &&
      P.playing &&
      !u &&
      !n &&
      (P.w.mapId === "europe" && !a && !P.w.player ? Lt() : Ba(!0)),
    !e &&
      !u &&
      P.w.settled &&
      P.w.events[0]?.homeCourt &&
      (P.speed !== "smart" || i) &&
      (de.show("live"), re.openPage("stories", !1)),
    u && Ma("nation"),
    i?.political &&
      (Ka(i.political),
      window.innerWidth < 660 && de.enlarge(!0),
      Qe.focusCell(Ot(Ae(Ze)), { animate: !1, homeScale: !0, quiet: !0 })),
    i?.province && Kn(i.province.id, i.province.cell, !0),
    i?.meeting && !i.bid)
  ) {
    (de.show("live"), window.innerWidth < 660 && de.enlarge(!0), re.trackStory(i.meeting.a, i.meeting.b));
    const T = r.events[i.meeting.last - 1].cell;
    Qe.focusCell(T, { animate: !1, homeScale: !0, quiet: !0 });
  }
  (i?.cultural &&
    (de.show("live"),
    window.innerWidth < 660 && de.enlarge(!0),
    re.openPage("nations", !1),
    Qe.focusCell(i.cultural.cell, { animate: !1, homeScale: !0, quiet: !0 })),
    i?.homecoming &&
      (de.show("live"),
      window.innerWidth < 660 && de.enlarge(!0),
      re.openPage("stories", !1),
      Qe.focusCell(i.homecoming.cell, { animate: !1, homeScale: !0, quiet: !0 })));
  const E = i?.union || i?.market || i?.journey;
  return (
    E && (Qe.focusCell(E.cell, { animate: !1, homeScale: !0, quiet: !0 }), kt.openRecord(E.source)),
    i?.knowledge &&
      (Qe.focusCell(i.knowledge.cell, { animate: !1, homeScale: !0, quiet: !0 }), kt.openReport(i.knowledge.report)),
    i?.bid && (de.show("formations"), Fn.open(i.bid.rule, i.bid.owner)),
    i?.chapter &&
      (Qe.focusCell(i.chapter.cell, { animate: !1, homeScale: !0, quiet: !0 }), kt.openStory(i.chapter.key)),
    await s,
    !0
  );
}
function vi() {
  if (r === Na) return;
  Na = r;
  const e = r.player || re.followed,
    t = !e && re.preferences().tracked,
    a = e ? Ot(Ae(e)) : t ? re.headline()?.cell : r.settlements?.cells[0];
  if (!e && !t && r.settlements?.cells.length > 2) {
    const n = (o) => Math.hypot((o % r.w) - r.w / 2, Math.floor(o / r.w) - r.h / 2),
      l = r.settlements.cells.reduce((o, d) => (n(o) < n(d) ? o : d));
    Qe.focusCell(l, { animate: !1, homeScale: !0, quiet: !0 });
  } else Number.isInteger(a) && a >= 0 && Qe.focusCell(a, { animate: !1 });
}
const xa = Ni({
  audio: rn,
  getWorld: () => r,
  begin: sl,
  warning: () =>
    St.issues.has(nt)
      ? r
        ? "Current session in memory. Export from Recovery before closing."
        : St.issues.get(nt) === "invalid"
          ? "Unreadable autosave protected. Try Saved worlds."
          : "Storage unavailable. Export your world before closing."
      : "",
  resume: (e = !1) => {
    (bi(), Ke("inspect"), an(), Lt(), vi(), e && _a(!0));
  },
  loadSlots: () =>
    Promise.all(
      [
        [on, "Quick save"],
        [ia, "Previous world"],
      ].map(async ([e, t]) => {
        try {
          return { name: t, data: await St.read(e, mn) };
        } catch {
          return { name: t, error: !0 };
        }
      }),
    ),
  openFile: async (e) => {
    if (e.size > go) throw Error("Choose a campaign up to 32 MiB.");
    return mn(await bo(await e.text()));
  },
});
((h("returnTitle").onclick = wi),
  (Je = nr({
    getWorld: () => r,
    getSpeed: () => (ve ? "smart" : Jt),
    getFocus: () => re.followed,
    map: Qe,
    dialog: wt,
    notify: rt,
    playing: () => je,
    setPlaying: (e) => {
      ((je = e), (Dt = 0), (Xe = 0), (be = !0));
    },
    start: () => {
      (de.show(), Ke("inspect"), re.holdCamera(), (h("feedback").hidden = !0), Lt());
    },
    stop: () => {
      (re.holdCamera(), an(), Lt(), Qe.fit());
    },
    locate: (e) => {
      (re.holdCamera(), Qe.focusCell(e, { inspect: !0 }));
    },
    historicalMap: (e) => wt("Borders through time", (t) => Ut.open(r, t, { tick: e })),
    report: (e) => kt.openReport(e),
    replayTick: (e) => Ut.tickAtOrBefore(e),
    record: (e) => kt.openRecord(e),
  })));
function yi(e) {
  if (!(e.defaultPrevented || document.querySelector("dialog[open]"))) {
    if (Et) {
      xa.back() && e.preventDefault();
      return;
    }
    (e.preventDefault(), wi());
  }
}
(window.addEventListener("atlas-android-back", yi),
  window.addEventListener("keydown", (e) => {
    e.key === "Escape" && !e.repeat && yi(e);
  }));
let io = !1;
function ki() {
  io ||
    ((io = !0),
    requestAnimationFrame((e) => {
      ((io = !1), ro(e));
    }));
}
function ro(e) {
  if (Et) return;
  !je &&
    ve &&
    !_ &&
    !de.page &&
    !Je?.active &&
    re.cameraHeld &&
    e > (ro.lastExplore || 0) + 1400 &&
    document.getElementById("wire").dataset.state === "explore" &&
    ((ro.lastExplore = e), re.holdCamera());
  const t = Dt ? Math.min(Je?.active ? 520 : 180, e - Dt) : 0;
  Dt = e;
  const a = _?.broadcast && _?.war ? _ : null,
    n = document.hidden || document.querySelector("dialog[open]") || Xt || (!!_ && (!a || kn.size || _.manual));
  if (je && !n) {
    const l = Je?.active ? Je.view.smart : ve;
    (!Je?.active && ve && wn() && (be = !0),
      l?.advance(Je?.active ? t : ol(t)) && (be = !0),
      (Xe += t * (a ? 1 : (l?.rate ?? (Je?.active ? Je.view.speed : Jt)))));
    let o = 0;
    const d = Je?.active ? 10 : 5;
    for (Je?.active && (Xe = Math.min(Xe, 1300 * (d + 1))); je && Xe >= 1300 && o < d;) {
      const y = r.events.length;
      ((Xe -= 1300), ao(), o++);
      const k = l?.observe(
        y,
        Je?.active ? Je.view.focus : re.followed || r.player,
        Je?.active ? "" : re.tracked,
        !Je?.active && !!re.followed,
      );
      if (a) {
        (Ho(a, !0), (Xe = 0));
        break;
      }
      if (k) {
        Xe = 0;
        break;
      }
    }
    o &&
      ((be = !0),
      ++Ao >= 12 &&
        ((Ao = 0), (Math.abs(r.tick - Rn) >= St.interval || e - Fa >= 9e4) && !Wa && !St.issues.has(nt) && _t(nt, !0)));
  } else ((Xe = 0), (Dt = 0));
  (de.page === "formations" && Fn.update(),
    Je?.active && Je.update(e, n) && (be = !0),
    en && e >= en && !n && !Je?.active && ((en = 0), (be = !0)),
    Je?.active || eo(),
    Vo(e, n),
    (be || Ra !== r.tick) && Lt(),
    (de.page === "province" || de.page === "provinces") && va.update(qt),
    ki());
}
function Mi() {
  !Et && r && !St.issues.has(nt) && _t(nt, !0);
}
(document.addEventListener("visibilitychange", () => {
  ((Dt = 0), (Xe = 0), document.hidden && Mi());
}),
  window.addEventListener("pagehide", Mi),
  xa.home());
