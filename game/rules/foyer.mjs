import { engraving as Ze, siteInfo as He } from "./landmarks.mjs";
import {
  viennaOpening as ue,
  politicalOpening as Ve,
  cultureOpening as Ce,
  exileOpening as pe,
  provinceOpening as Pe,
  knowledgeOpening as Oe,
  envoyOpening as We,
  pragueOpening as Be,
  marketOpening as Fe,
  feastOpening as Ne,
  journeyOpening as Ee,
  chapterOpening as me,
  dresdenOpening as Qe,
  stettinOpening as Ie,
  hanseOpening as je,
  turinOpening as fe,
  bordeauxOpening as ge,
  innsbruckOpening as be,
  cascadiaOpening as Re,
  seaOpening as qe,
  aragonOpening as De,
} from "./vienna.mjs";
import { openExhibition as Ye } from "./gallery.mjs";
import { soundDesk as Ge } from "./sound-desk.mjs";
import { paintings as ae } from "./paintings.mjs";
import { showGenesis as Ue } from "./genesis.mjs";
import { paintPreview as G } from "./preview.mjs";
import { startScenario as Je, scenarios as $, observerWorlds as W, startObserverWorld as Ke } from "./scenarios.mjs";
import { tierLabel as ze } from "./studio.mjs";
import { readOpening as Xe } from "./bookmarks.mjs";
import { unionOpening as we, chartOpening as _e } from "./vienna.mjs";
import { books as B } from "./old-worlds.mjs";
const U = [
  [
    "The Treaty of Florence",
    "Piedmont",
    "Florence is occupied. Its treaty still names another ruler. Can Piedmont turn its victories into a united Italy?",
    "crown",
    "Florence",
  ],
  [
    "Across the Channel",
    "England",
    "Two crowns could share a future. England needs France’s trust, the treasury to ratify a union, and two secure capitals.",
    "ship",
    "Across the Channel",
  ],
  [
    "The Baltic Crown",
    "Brandenburg",
    "Brandenburg holds Berlin and Stettin. Beyond the eastern frontier, the port of Gdańsk stands between it and a Prussian crown.",
    "tower",
    "Baltic Crown",
  ],
  [
    "The Vienna Letters",
    "Bavaria &amp; Austria",
    "Bavaria asked for eight years of peace. Austria wants twelve gold for ten. Read the reply, then press Play to follow both courts.",
    "letter",
    "Vienna Letters",
  ],
  [
    "The Danish Succession",
    "Denmark",
    "Sundis, the eldest of three, favors expansion. Her younger brother Thyrik wants peace.",
    "crown",
    "Rival heirs",
  ],
  [
    "The Austrian Ballot",
    "Austria",
    "Ranin wants a union. Brakrun wants a defensive pact. With one season left, they’re tied.",
    "ballot",
    "A close vote",
  ],
  [
    "The two houses",
    "England &amp; France",
    "Merald favors defense. Sevino wants to expand. Can the two royal families find common ground?",
    "rings",
    "Two houses",
    "wedding",
    "Meet the families",
  ],
  [
    "The royal seal",
    "Denmark",
    "Ranvard is nearly eighteen. After five years under council rule, the seal is about to change hands.",
    "letter",
    "Coming of age",
    "seal",
    "Watch the handover",
  ],
  [
    "The young king",
    "Denmark",
    "Thyrik has two sons and neither is old enough to rule. Who will govern if the crown passes tonight?",
    "crown",
    "The regency",
    "council",
    "Open the court",
  ],
  [
    "A family debt",
    "France &amp; England",
    "Marseille has fallen. France asks England for twelve gold. Will family ties be enough?",
    "letter",
    "A family debt",
    "appeal",
    "Read the letters",
  ],
  [
    "Two votes for a majority",
    "Austria",
    "Ulfedis and Gimar are tied. Eirik has just two votes, and a price for each one.",
    "ballot",
    "Two votes",
    "coalition",
    "See the vote",
  ],
  [
    "A broken oath",
    "Castile",
    "Sevel promised peace. Now a young king must inherit a war with France.",
    "crown",
    "A broken oath",
    "debut",
    "Meet the regent",
  ],
  [
    "Two names",
    "Marseille",
    "Twenty years apart from Paris have changed the way families in Marseille speak. Advance one season to see what name enters the register.",
    "book",
    "Two names",
    "culture",
    "Watch the name change",
  ],
  [
    "The long road home",
    "Swabia League",
    "Forty-three years after losing New Stuttgart, Swabia has returned from extinction. Advance one season to watch its founding seat change hands.",
    "tower",
    "The return home",
    "homecoming",
    "Watch the return",
  ],
  [
    "The fight for Tyrol",
    "Innsbruck",
    "Three nations divide the valley. Austria holds Innsbruck, but Bavaria is at the gates. Watch the city change hands and compare the peace terms.",
    "tower",
    "The fight for Tyrol",
    "province",
    "Watch Tyrol",
  ],
  [
    "Word from Innsbruck",
    "Italian League",
    "Austria sent an account of Innsbruck. Decades passed without proof. Advance one season to see whether renewed contact confirms the old report.",
    "book",
    "Word from Innsbruck",
    "knowledge",
    "Open the report",
  ],
  [
    "Six rulers at Zagreb",
    "Italian League &amp; Yugoslavia",
    "A war outlives three governments. During it, Hungary becomes the Kingdom of Yugoslavia and Ladin earns the name Unifier. Read both courts without turning coincidence into cause.",
    "book",
    "Six rulers at Zagreb",
    "chapter",
    "Read the chapter",
  ],
  [
    "A charter for Cascadia",
    "Salem &amp; Spokane",
    "Salem holds the Willamette Valley. Spokane holds the Columbia Plateau. Both want to lead Cascadia. Watch the councils decide whether to share their land under one charter.",
    "letter",
    "A charter for Cascadia",
    "cascadia",
    "Watch the councils",
  ],
  [
    "The third crossing",
    "England &amp; Denmark",
    "Twice the envoys returned without a treaty. Decades later, two courts reopen the same question. Read the refusals, then watch the new hearing.",
    "letter",
    "The third crossing",
    "returning",
    "Reopen the talks",
  ],
  [
    "Across the North Sea",
    "England &amp; Denmark",
    "England needs Copenhagen. Denmark needs York. Two ships have met between their shores. Read the letters, then advance to autumn for the verdict.",
    "ship",
    "Across the North Sea",
    "passage",
    "Watch the crossing",
  ],
  [
    "The Sicilian compact",
    "Castile &amp; Sicily",
    "Two courts spent decades funding a 52-cell sea road, rejecting terms and returning to the table. Their compact now joins the required shores. Advance one year to see whether their borders can support one charter.",
    "ship",
    "The Sicilian compact",
    "aragon",
    "Watch the proclamation",
  ],
  [
    "The price of peace",
    "Piedmont &amp; Italian League",
    "Piedmont paid for a decade of peace at Turin. That promise has run its course and a new demand is on the table. Read the agreement, then advance one season.",
    "letter",
    "The price of peace",
    "turin",
    "Watch the talks",
  ],
  [
    "A council says no",
    "Piedmont &amp; Austria",
    "Piedmont wants Innsbruck in the Helvetic League. Austria just lost ground in a war. Read the reply and follow both councils as the offer cools.",
    "letter",
    "A council says no",
    "innsbruck",
    "Read the refusal",
  ],
  [
    "After Bordeaux",
    "France &amp; Castile",
    "Castile took Bordeaux from France. A new queen now rules in Paris. Advance one season to see how the king who took the city answers her proposal.",
    "book",
    "After Bordeaux",
    "bordeaux",
    "Watch the reply",
  ],
  [
    "The fifth offer",
    "Zapadoslavia &amp; Low Countries",
    "Four times the Low Countries refused to join the Hanseatic League. Twenty-eight years have passed since the last letter. Two new leaders now face the same question.",
    "letter",
    "The fifth offer",
    "hanse",
    "Watch the decision",
  ],
  [
    "The empress’s legacy",
    "North Sea Empire &amp; Saxon–Polish Union",
    "Empress Sornerun secured Stettin in Year 95. She died in Year 113. The city is occupied again. Compare her treaty with the next settlement.",
    "book",
    "The empress’s legacy",
    "stettin",
    "Follow Stettin",
  ],
  [
    "Two accounts of Dresden",
    "Prussia &amp; Austria",
    "Austria regained Dresden once. Now the Prussian flag flies over the city again. Advance one season and compare how the two courts remember Queen Landemar.",
    "book",
    "Two accounts of Dresden",
    "dresden",
    "Watch the settlement",
  ],
  [
    "A letter to Paris",
    "Austria &amp; France",
    "Sicily claims to have taken Marseille. Chancellor Ranin wants word from France. The messenger has one season to reach the first spring hearing.",
    "letter",
    "A letter to Paris",
    "envoy",
    "Follow the envoy",
  ],
  [
    "The road to Prague",
    "Poland &amp; Austria",
    "Austria let a Polish envoy through to hear Bavaria’s account of Munich. Seven years later, new leaders face a dispute over Prague. Will they use the same road?",
    "letter",
    "The road to Prague",
    "prague",
    "Watch the decision at Prague",
  ],
  [
    "The Nuremberg road",
    "Bavaria &amp; Brandenburg",
    "A treaty has put Nuremberg under a new flag. Some families hope to settle among kin before the truce ends. Is there a safe road out?",
    "letter",
    "The Nuremberg road",
    "journey",
    "Follow the families",
  ],
  [
    "A place at the table",
    "Dijon &amp; Paris",
    "Families from Dijon brought the Bridge Feast to Paris. Ten years later, the market road may reopen. Will the feast travel home?",
    "letter",
    "A place at the table",
    "feast",
    "Follow the feast",
  ],
  [
    "The last market day",
    "Bavaria &amp; Italian League",
    "Venice and Milan have traded for three years. The pact that opened their road expires this spring. Will both courts still stand together?",
    "letter",
    "The last market day",
    "market",
    "Watch the pact review",
  ],
  [
    "Four disputed tiles",
    "Turin &amp; Milan",
    "Turin and Milan want a common treasury. In Swabia and Tyrol, the borders on their treaties disagree with the flags on the ground. Advance one season to see whether the vote can go ahead.",
    "ballot",
    "Four disputed tiles",
    "turin-vote",
    "Watch the Turin vote",
  ],
  [
    "The vote at Leilram",
    "Belrio &amp; Leilram",
    "After nine years of mutual defense, the two allies face a choice. Should Leilram hand its treasury to a government in Belrio? A change of leadership could decide the vote.",
    "ballot",
    "The vote at Leilram",
    "league",
    "Watch the federal vote",
  ],
  [
    "Two ports, one flag",
    "Adama &amp; Nivren",
    "A market road has paid both ports for eight years. Now Nivren proposes a single country. Read the two positions, then advance one season to watch the councils vote.",
    "ship",
    "Two ports, one flag",
    "ports",
    "Watch the union vote",
  ],
  [
    B.tidechain.title,
    "The Tidechain",
    B.tidechain.brief,
    "ship",
    B.tidechain.title,
    "tidechain",
    "Follow the floating capital",
  ],
  [
    B.riftlands.title,
    "The Rift Basin",
    B.riftlands.brief,
    "crown",
    B.riftlands.title,
    "riftlands",
    "Open the toll book",
  ],
];
const k = "#efc77f",
  p = "#fff1c6",
  F = "#10253a",
  R = "#318d94",
  q = "#84ddd1",
  N = "#cc6045";
const s = (n, i, d = k, v = 1.25) => `<path d="${i}" fill="${n}" stroke="${d}" stroke-width="${v}"/>`;
const c = (n, i = p, d = 1.4) => s("none", n, i, d);
const w = (n, i, d, v) => `<circle cx="${n}" cy="${i}" r="${d}" fill="${v}" stroke="none"/>`;
const et = {
  book:
    s("#874129", "M1 7Q8 5 16 9Q24 5 31 7V27Q23 25 16 29Q9 25 1 27Z") +
    s("#ffdfa3", "M16 8Q11 3 4 4V23Q11 22 16 27Z", p) +
    s("#f6edc8", "M16 8Q20 4 28 4V23Q21 22 16 27Z", p) +
    c(
      "M16 9V25M7 10Q10 10 13 12M7 14Q10 14 13 16M7 18Q10 18 13 20M19 13L25 11M19 17L25 15M19 21L24 19",
      "#946543",
      1.2,
    ) +
    s(N, "M21 5L25 4V13L23 11L21 14Z", N, 0.7),
  globe:
    c("M6 3A14 14 0 0 0 26 23M16 27V29M9 30H23", k, 2) +
    s("#206387", "M28 13A11 11 0 1 1 6 13A11 11 0 1 1 28 13Z") +
    c("M7 9L27 17M21 3L13 23M8 15Q15 15 23 21M11 5Q17 10 27 11", "#b1dae6", 0.8) +
    s(
      q,
      "M8 10L10 6L15 3L18 4L15 9L16 11L12 12L12 16L10 14ZM17 13L21 14L24 17L18 21L15 22L15 17L13 15ZM24 7L27 11L26 14L22 12Z",
      q,
      0.6,
    ) +
    c("M5 3L7 5M26 22L28 24"),
  towns:
    s("#75b9a4", "M1 26Q6 18 12 21Q25 16 31 24L29 27L13 30Z", R) +
    s(p, "M17 25V10H26V24ZM4 26V17L10 12L16 17V26Z") +
    s(N, "M15 11L21 2L28 11ZM2 18L10 10L18 18Z") +
    c("M21 2V1M22 2H26", k) +
    c("M21 14V17M22 21V24M10 22V26M6 21H7M13 21H14", F, 2) +
    c("M2 27L13 28M19 27L28 25", p),
  blank:
    s("#e8c489", "M2 26L6 8L14 11L23 7L30 10L26 28L18 25L10 29Z") +
    s(p, "M14 11L23 7L18 25L10 29Z", k) +
    c("M4 21Q15 22 17 17T28 16", R, 2.6) +
    c("M14 12L10 28M23 8L18 24", "#946543", 1) +
    s(k, "M9 1L10 5L14 6L10 7L9 11L8 7L4 6L8 5Z", p) +
    w(23, 21, 2.2, N),
  crown:
    s("#933d38", "M6 19Q4 8 16 7Q28 8 26 19Z") +
    s("#d09846", "M3 9L11 16L16 5L21 16L29 9L26 25H6Z") +
    c("M7 20H25M8 26H24", p, 1.6) +
    s(R, "M13 16L16 11L19 16L16 20Z", p, 1) +
    w(16, 4, 2, p) +
    w(3, 9, 1.7, p) +
    w(29, 9, 1.7, p) +
    w(10, 23, 1.3, N) +
    w(16, 23, 1.5, F) +
    w(22, 23, 1.3, N),
  ship:
    s("#ab5940", "M2 21Q15 23 30 19L25 26L10 27Z") +
    c("M16 2V21M16 3L23 4", k, 1.7) +
    s(p, "M13 6L4 19L13 17ZM19 6Q26 10 27 16L19 18Z") +
    c("M3 28Q7 26 12 28T21 28T29 28", q, 2),
  ballot:
    s(p, "M10 19L5 9L17 2L26 15L19 19Z") +
    c("M11 10L15 12L19 6", R, 2) +
    s(R, "M4 17H28L30 22V28H2V22Z") +
    c("M3 22H29M13 25H19"),
  letter:
    s("#eac888", "M3 7H29V26H3Z") +
    s(p, "M3 7L16 18L29 7Z") +
    c("M4 25L12 18M28 25L20 18", "#956345") +
    w(16, 17, 4.5, N) +
    w(16, 17, 1.8, p),
  rings:
    c("M19 18A8 8 0 1 1 3 18A8 8 0 1 1 19 18ZM29 18A8 8 0 1 1 13 18A8 8 0 1 1 29 18Z", k, 2.6) +
    s(q, "M7 5L11 2L15 5L11 10Z") +
    c("M20 5H26M23 2V9"),
  tower:
    s("#d1b27f", "M8 28L10 13L7 10V4H11V7H14V4H18V7H21V4H25V10L22 13L24 28Z") +
    c("M6 28H26M10 13H22") +
    s(F, "M13 28V22Q16 17 19 22V28Z") +
    c("M16 15V17", F, 2),
  play: s("#174854", "M29 16A13 13 0 1 1 3 16A13 13 0 1 1 29 16Z") + s(p, "M13 9L23 16L13 23Z", k),
  audio: s(q, "M4 12H9L16 6V26L9 20H4Z", p) + c("M21 11Q26 16 21 21M25 7Q33 16 25 25", k, 2.5),
  saves: c("M12 5H27V20M8 8H23V24", k, 2) + s(R, "M4 11H19V28H4Z") + c("M8 17H15M8 21H13", p, 2),
  gear: c("M3 9H28M3 23H28", k, 2.6) + w(19, 9, 5, k) + w(11, 23, 5, k) + w(19, 9, 2.7, F) + w(11, 23, 2.7, F),
  next: c("M11 6L21 16L11 26", "currentColor", 2.6),
  back: c("M21 6L11 16L21 26", "currentColor", 2.6),
};
const x = (n, i = 32) => `<svg width="${i}" height="${i}" viewBox="0 0 32 32" aria-hidden="true">${et[n]}</svg>`;
const tt = `<svg width="80" height="80" viewBox="0 0 80 80" aria-hidden="true"><g stroke-width="1"><circle cx="40" cy="40" r="26"/><circle cx="40" cy="40" r="30" stroke-dasharray="1 4.24"/><path d="M40 2L46 34L78 40L46 46L40 78L34 46L2 40L34 34Z"/><path d="M40 3V40L46 34ZM77 40H40L46 46ZM40 77V40L34 46ZM3 40H40L34 34Z" fill="currentColor"/><path d="M21 21L32 26L34 34L26 32ZM59 21L54 32L46 34L48 26ZM59 59L48 54L46 46L54 48ZM21 59L26 48L34 46L32 54Z"/><circle cx="40" cy="40" r="4.4" fill="#18292a"/></g></svg>`;
const V = (n, i, d, v, Q = "") =>
  `<button type="button" data-a="${n}" class="row ${Q}">${x(i)}<span><b>${d}</b><small>${v}</small></span>${x("next", 17)}</button>`;
const J = (n, i = "", d = "", v = "home") =>
  `<section class="sheet ${d} shown"><header><button data-a="${v}" class="back">${x("back", 16)} ${v === "home" ? "Main menu" : "Back"}</button><span class="eyebrow">Common Atlas</span></header><h2>${n}</h2>${i ? "<p>" + i + "</p>" : ""}`;
const at = (n = "") =>
  `<div class="mapbox"><canvas id="chart" aria-label="World preview"></canvas>${n ? "<span>" + n + "</span>" : ""}</div>`;
const g = (n) => String(n).replace(/[&<>"']/g, (i) => "&#" + i.charCodeAt(0) + ";");
const nt = { amber: "Autumn light", emerald: "Verdant valley", dusk: "Twilight", mist: "Morning mist" };
const ve = ["smart", 1, 2, 5, 10, 25, 50];
const ye = "common-atlas.opening.v1";
function rt() {
  let n;
  try {
    n = JSON.parse(localStorage.getItem(ye));
  } catch {}
  return {
    speed: ve.includes(n?.speed) ? n.speed : "smart",
    labels: n?.labels !== false,
    paused: !!n?.paused,
    still: !!n?.still,
    layer: n?.layer === "terrain" ? "terrain" : "political",
    rules: n?.rules === "steady" ? "steady" : "fortunes",
  };
}
function ne(n) {
  const i =
    $.find((d) => d.id === n.scenario)?.name ||
    (n.settlements ? (n.settlements.mode === "towns" ? "First towns" : "Blank world") + " · " : "") +
      (n.mapName || "Europe");
  return g(i) + " · Year " + (1 + Math.floor(n.tick / 4));
}
function E(n, i, d = true) {
  return `<label class="control">${i}<input type="checkbox" id="${n}" ${d ? "checked" : ""}></label>`;
}
function Le(n, i, d, v) {
  return `<label class="control">${i}<select id="${n}">${d.map(([Q, re]) => '<option value="' + Q + '" ' + (Q === v ? "selected" : "") + ">" + re + "</option>").join("")}</select></label>`;
}
const Me = `<svg width="25" height="25" viewBox="0 0 32 32" aria-hidden="true">${s(F, "M2 5H30V27H2Z")}${s("#225368", "M5 8H27V24H5Z")}${s("#6cb199", "M5 23L13 14L18 20L22 16L27 22V24H5Z", q, 0.9)}${w(21, 12, 2, p)}</svg>`;
export function mountFoyer({ audio: n, getWorld: i, begin: d, resume: v, loadSlots: Q, openFile: re, warning: $e }) {
  const o = (e) => document.getElementById(e);
  const se = o("foyer"),
    T = o("foyerBody"),
    K = Ye(),
    y = rt();
  let A = "",
    C = 0,
    h = U.length - 1,
    I = 0,
    P = false,
    H = false,
    z = [],
    S = 0;
  const D = W.map((e) => e.seed);
  const l = new Map();
  const ie = () => se.classList.toggle("still", y.still);
  ie();
  for (let e = 0; e < 22; e++) {
    const t = document.createElement("i");
    t.style.cssText =
      "bottom:" +
      ((e * 13) % 55) +
      "%;left:" +
      ((e * 31) % 100) +
      "%;width:2px;height:2px;animation-delay:-" +
      ((e * 11) % 23) +
      "s;animation-duration:" +
      (10 + (e % 16)) +
      "s";
    o("dust").append(t);
  }
  function O(e, t) {
    A = t;
    S++;
    se.scrollTop = 0;
    se.classList.toggle("inner", A !== "home");
    T.innerHTML = e;
  }
  function X() {
    l.clear();
    z = [];
    P = false;
    const e = i(),
      t = K.current;
    O(
      `<div class="home shown"><div class="brand">${tt}<small>Common</small><h1>Atlas</h1></div>
      <nav class="menu" aria-label="Start a world">
      <button type="button" class="smartStart" data-a="smart">
        <svg viewBox="0 0 42 42" aria-hidden="true"><circle cx="21" cy="21" r="18"/><circle cx="21" cy="21" r="12" stroke-dasharray="11 8"/><path d="M17 13 30 21 17 29Z" fill="#99ffe4" stroke="none"/></svg>
        <span><b>Watch in Smart Mode</b><small>${e ? ne(e) : "Europe · New world"}</small></span><em>${g(o("gameInfo").querySelector("small").textContent.split("·").pop().trim())}</em>
      </button>
      ${e ? V("resume", "play", "Continue", ne(e), "resume") : ""}
      ${V("story", "book", "Choose a story", "Royal courts and floating cities")}
      ${V("world", "globe", "Prebuilt world", "Europe, Earth and island realms")}
      ${V("established", "crown", "Established nations", "Generate a map with 8–48 nations")}
      ${V("towns", "towns", "First towns", "Grow settlements from scratch")}
      ${V("blank", "blank", "Blank world", "Draw coasts and place towns")}</nav>
      <div class="actions"><button data-a="saves">${x("saves")} Saved worlds</button><i></i><button class="audio-open" aria-label="Sound &amp; music" title="Sound &amp; music" data-a="audio">${x("audio")}</button><i></i><button data-a="settings">${x("gear")} Settings</button></div>
      <button class="art-credit" data-a="art" aria-label="Gallery · ${g(t.title)}"><span><b>${g(t.short || t.title)}</b><span class="who">${g(t.artist)} · ${g(t.year)} &nbsp; / &nbsp; </span>Gallery</span>${Me}</button>
      <p class="notice" role="status">${g($e())}</p></div>`,
      "home",
    );
    const a = T.querySelector(".menu");
    const r = e?.cities.find(
      (b) => !b.dormant && e.owner[b.cell] && e.nations.some((m) => m.id === e.owner[b.cell] && m.capital === b.id),
    );
    const u = r ? He(e, r).index : 14;
    for (const [b, m] of Object.entries({
      smart: r ? u : 41,
      story: 38,
      world: 44,
      established: 39,
      towns: 33,
      blank: 36,
    })) {
      const f = a.querySelector('[data-a="' + b + '"]');
      if (!f) continue;
      f.querySelector("svg").replaceWith(Ze(m, true));
      f.classList.add("illustrated");
    }
    const L = document.createElement("div");
    L.className = "editionStamp";
    L.textContent = "Guided stories";
    T.querySelector(".brand").append(L);
  }
  function le() {
    const e = ae[C];
    O(
      `<section class="sheet art-view shown"><header><button data-a="home" class="back">${x("back", 16)} Main menu</button><span class="eyebrow">Gallery &nbsp; ${C + 1} / ${ae.length}</span></header>
    <div class="art-page"><button data-a="prev" aria-label="Previous painting">${x("back")}</button><span>${g(e.collection)} · ${nt[e.palette]}</span><button data-a="next" aria-label="Next painting">${x("next")}</button></div>
    <img id="fullPlate" alt="${g(e.title)}" decoding="async">
    <h2>${g(e.title)}</h2><p>${g(e.artist)} · ${g(e.year)} · ${g(e.medium)}</p>
    <p class="provenance">${g(e.credit)}<br>${g(e.rights)}</p>
    <button class="go" data-a="apply">${C === K.index ? "Return to menu" : "Use this painting"}</button>
    <p class="hint">The map takes its colors from the painting. Each launch rotates the collection.</p></section>`,
      "art",
    );
    o("fullPlate").src = e.image;
  }
  function ke() {
    O(
      J("Settings", "These defaults apply when you start a new world. Saved worlds keep their own settings.", "small") +
        `<article class="panel pad">
      ${Le(
        "firstSpeed",
        "Speed",
        ve.map((e) => [e, e === "smart" ? "Smart" : e + "×"]),
        y.speed,
      )}
      <p class="hint">Smart follows turning points. Open Map layers to prioritize a topic or place and show history over water.</p>
      ${Le(
        "firstLayer",
        "Map",
        [
          ["political", "Political"],
          ["terrain", "Terrain"],
        ],
        y.layer,
      )}
      ${Le(
        "firstRules",
        "World rules",
        [
          ["fortunes", "Rise and fall"],
          ["steady", "Steady borders"],
        ],
        y.rules,
      )}
      <p class="hint">Rise and fall lets realms conquer, collapse and return. Steady borders keeps nations close to where they began.</p>
      ${E("firstNames", "Place names", y.labels)}
      ${E("firstPause", "Start paused", y.paused)}
      ${E("stillMenu", "Reduce menu motion", y.still)}
      <button class="go" data-a="audio">Sound &amp; music</button>
      <button class="go" data-a="art">${Me} View paintings</button>
      <p class="notice" role="status"></p></article></section>`,
      "settings",
    );
    T.querySelectorAll("input,select").forEach(
      (e) =>
        (e.onchange = () => {
          const t = o("firstSpeed").value;
          Object.assign(y, {
            speed: t === "smart" ? t : Number(t),
            layer: o("firstLayer").value,
            rules: o("firstRules").value,
            labels: o("firstNames").checked,
            paused: o("firstPause").checked,
            still: o("stillMenu").checked,
          });
          ie();
          try {
            localStorage.setItem(ye, JSON.stringify(y));
          } catch {
            T.querySelector(".notice").textContent = "Changes apply for this session only.";
          }
        }),
    );
  }
  function _(e) {
    const t = A + "-" + e;
    if (A === "story" && e >= $.length) {
      if (!l.has(t)) {
        const a = U[e][5];
        if (Object.hasOwn(B, a)) {
          const u = _e(a);
          l.set(t, u);
          return u.w;
        }
        if (a === "ports" || a === "league") {
          const u = we(a);
          l.set(t, u);
          return u.w;
        }
        const r = {
          appeal: () => ue(true),
          culture: Ce,
          homecoming: pe,
          province: Pe,
          knowledge: Oe,
          envoy: We,
          journey: Ee,
          chapter: me,
          turin: fe,
          bordeaux: ge,
          innsbruck: be,
          cascadia: Re,
        }[a];
        l.set(t, r ? r() : e === $.length ? ue() : Ve(a ?? e === $.length + 1));
      }
      return l.get(t).w;
    }
    if (!l.has(t)) l.set(t, A === "story" ? Je($[e].id) : Ke(W[e].id, D[e], "standard", true));
    return l.get(t);
  }
  function ce(e) {
    const t = e ? "story" : "world",
      a = e ? h : I;
    const r = h >= $.length;
    const u = e
      ? `<div class="shelf"><button data-a="shelf" data-i="${U.length - 1}" aria-pressed="${r}">Living history</button><button data-a="shelf" data-i="0" aria-pressed="${!r}">Campaigns</button></div>`
      : "";
    const L = (e ? U : W).map((m, f) =>
      e && f >= $.length !== r
        ? ""
        : `<button class="option" data-a="pick" data-i="${f}" aria-pressed="${f === a}">${e ? x(m[3], 37) : '<canvas id="thumb' + f + '" aria-hidden="true"></canvas>'}<span><strong>${e ? m[4] : m.name}</strong><small>${e ? m[1] : m.style}</small></span></button>`,
    );
    const b = (e && r ? L.reverse() : L).join("");
    O(
      J(
        e ? "Choose a story" : "Prebuilt world",
        e
          ? "Follow a province, a royal family or two rival courts."
          : "Choose a map with borders, capitals and rival powers already in place.",
        e ? "story" : "",
      ) +
        `<div class="arrange"><div>${u}<div class="options ${t}">${b}</div></div><div class="panel" id="focus"></div></div></section>`,
      t,
    );
    ee();
    if (e) {
      const m = T.querySelector('.options.story [aria-pressed="true"]');
      if (m?.offsetTop) m.parentElement.scrollTop = m.offsetTop;
    }
    if (!e) {
      let f = function (j) {
        if (A !== "world" || !m || o("thumb0") !== m) return;
        const Y = o("thumb" + j);
        if (Y) G(Y, _(j), { labels: false, width: Math.max(56, Y.clientWidth || 96) });
        if (j + 1 < W.length) requestAnimationFrame(() => f(j + 1));
      };
      const m = o("thumb0");
      requestAnimationFrame(() => f(0));
    }
  }
  function ee() {
    const e = A === "story",
      t = e ? h : I,
      a = U[h],
      r = W[I];
    const u = ++S;
    if (
      e &&
      [
        "turin-vote",
        "passage",
        "aragon",
        "returning",
        "homecoming",
        "chapter",
        "turin",
        "bordeaux",
        "innsbruck",
        "hanse",
        "dresden",
        "stettin",
        "prague",
        "feast",
        "market",
      ].includes(a[5]) &&
      !l.has("story-" + t)
    ) {
      T.querySelectorAll("[data-a=pick]").forEach((Z) =>
        Z.setAttribute("aria-pressed", String(Number(Z.dataset.i) === t)),
      );
      const M = o("focus");
      M.innerHTML =
        '<div class="pad"><div class="eyebrow">' +
        a[1] +
        "</div><h3>" +
        a[0] +
        "</h3><p>" +
        a[2] +
        '</p><progress aria-label="Preparing the story" max="1"></progress><p class="notice" role="status">Opening the archive…</p></div>';
      const de = M.querySelector("progress"),
        Se = M.querySelector(".notice");
      const te = (Z, he) =>
        new Promise((xe) => {
          de.value = Z / he;
          Se.textContent = "Replaying Year " + (1 + Math.floor(Z / 4)) + " of " + (1 + Math.floor(he / 4));
          requestAnimationFrame(() => xe(u === S));
        });
      Xe(a[5])
        .catch(() => {
          if (u !== S) return null;
          if (a[5] === "turin-vote") return we(a[5], te);
          if (a[5] === "aragon") return De(te);
          if (a[5] === "homecoming") return pe();
          if (a[5] === "chapter") return me();
          if (a[5] === "hanse") return je(te);
          if (a[5] === "market") return Fe();
          if (a[5] === "feast") return Ne();
          if (a[5] === "prague") return Be();
          if (a[5] === "dresden") return Qe();
          if (a[5] === "stettin") return Ie();
          if (a[5] === "turin") return fe();
          if (a[5] === "bordeaux") return ge();
          if (a[5] === "innsbruck") return be();
          return qe(a[5] === "returning", te);
        })
        .then((Z) => {
          if (Z && u === S) {
            l.set("story-" + t, Z);
            ee();
          }
        })
        .catch((Z) => {
          if (u === S) oe(Z);
        });
      return;
    }
    const L = e && t === $.length;
    const b = e && t > $.length;
    const m = b && t === $.length + 1;
    const f = _(t),
      j = b
        ? a[1] +
          " · " +
          ["Spring", "Summer", "Autumn", "Winter"][f.tick % 4] +
          " of Year " +
          (Math.floor(f.tick / 4) + 1)
        : L
          ? "Vienna · Spring of Year 5"
          : e
            ? "Europe · Year " + (Math.floor(f.tick / 4) + 1)
            : f.nations.length + " nations · " + f.cities.length + " cities";
    T.querySelectorAll("[data-a=pick]").forEach((M, de) =>
      M.setAttribute("aria-pressed", String(Number(M.dataset.i) === t)),
    );
    const Y = () => `<details><summary>World settings</summary>
      <label>Seed<input type="text" maxlength="64" id="startSeed" spellcheck="false" autocomplete="off" value="${g(D[t])}"></label>
      <p class="hint">Allow nation formations</p>${[1, 2, 3].map((M) => E("firstTier" + M, ze(M, r.id))).join("")}
      ${["earth", "europe"].includes(r.id) ? E("firstAlt", "Add " + (r.id === "earth" ? "1,000" : "500") + " fictional unions", false) : ""}
      ${r.id === "earth" ? E("firstLarge", "Large Earth · 1,200 × 600 · slower on phones", false) : ""}
      ${E("firstStudio", "Start paused in Nation studio", false)}
    </details>`;
    o("focus").innerHTML =
      at(j) +
      `<div class="pad"><div class="eyebrow">${e ? a[1] : r.style}</div><h3>${e ? a[0] : r.name}</h3>
    <p>${e ? a[2] : r.brief + (r.id === "earth" ? " Borders are fictional. Coastlines from Natural Earth." : "")}</p>
    ${b ? '<div class="postmark">Paused &nbsp; · &nbsp; Press Play for the result</div>' : L ? '<div class="postmark">Two letters &nbsp; · &nbsp; A reply is due in autumn</div>' : e ? '<div class="opts"><button data-a="watch" aria-pressed="' + !P + '">Watch</button><button data-a="play" aria-pressed="' + P + '">Play as ' + a[1] + "</button></div>" : Y()}
    <button class="go" data-a="opening">${b ? a[6] || (m ? "Meet the heirs" : "See the ballot") : L ? "Open the letters" : e ? (P ? "Begin campaign" : "Watch story") : "Watch new world"} ${x("next", 15)}</button>
    <p class="notice" role="alert"></p></div>`;
    G(o("chart"), f, {
      labels: true,
      focus:
        a[5] === "province" && e
          ? f.owner[l.get("story-" + h).province.cell]
          : e && l.get("story-" + h)?.knowledge
            ? l.get("story-" + h).knowledge.recipient
            : a[5] === "chapter" && e
              ? l.get("story-" + h).chapter.owner
              : b
                ? l.get("story-" + h).chart?.owner ||
                  l.get("story-" + h).market?.owner ||
                  l.get("story-" + h).journey?.owner ||
                  l.get("story-" + h).bid?.owner ||
                  l.get("story-" + h).political ||
                  l.get("story-" + h).homecoming?.owner ||
                  l.get("story-" + h).cultural?.owner ||
                  l.get("story-" + h).meeting?.a
                : L
                  ? 6
                  : e
                    ? $[h].nation
                    : 0,
    });
    if (!e)
      o("startSeed").onchange = () => {
        const M = o("startSeed").value.trim();
        if (M && M !== D[t]) {
          D[t] = M;
          l.delete("world-" + t);
          G(o("chart"), _(t), { labels: true });
          if (o("thumb" + t).clientWidth) G(o("thumb" + t), _(t), { labels: false });
        }
      };
  }
  async function Te() {
    O(
      J(
        "Saved worlds",
        "Quick saves and backups live on this device. You can also open a campaign file.",
        "small saves",
      ) +
        `<div id="slots"><p class="hint">Reading saves…</p></div><button class="go" data-a="import">Import campaign file</button><input id="chooseFile" type="file" hidden accept=".json,application/json"><p class="notice" role="alert"></p></section>`,
      "saves",
    );
    const e = S;
    o("chooseFile").onchange = async (a) => {
      const r = a.target.files?.[0];
      if (!r || H) return;
      H = true;
      try {
        const u = await re(r);
        if (S === e) await d({ data: u });
      } catch (u) {
        if (S === e) oe(u);
      } finally {
        H = false;
        a.target.value = "";
      }
    };
    const t = await Q();
    if (e !== S) return;
    z = t;
    o("slots").innerHTML =
      (i() ? V("resume", "play", "Continue", ne(i())) : "") +
        t
          .map(({ name: a, data: r, error: u }, L) =>
            r ? V("slot" + L, "saves", a, ne(r.w)) : u ? '<p class="notice">' + a + " could not be read.</p>" : "",
          )
          .join("") || '<p class="hint">No saved worlds yet.</p>';
  }
  function oe(e) {
    const t = T.querySelector(".notice");
    if (t) t.textContent = e?.message || "Could not open this world.";
  }
  async function Ae(e, t) {
    if (H) return;
    if (e === "home") return X();
    if (e === "art") {
      C = K.index;
      return le();
    }
    if (e === "next" || e === "prev") {
      C = (C + (e === "next" ? 1 : -1) + ae.length) % ae.length;
      return le();
    }
    if (e === "apply") {
      K.display(C);
      return X();
    }
    if (e === "settings") return ke();
    if (e === "audio") {
      O(
        J("Sound &amp; music", "These levels apply to all worlds on this device.", "small") +
          '<div id="foyerAudio"></div></section>',
        "audio",
      );
      return Ge(o("foyerAudio"), n);
    }
    if (e === "saves") return Te();
    if (e === "import") return o("chooseFile").click();
    if (e === "world" || e === "story") return ce(e === "story");
    if (e === "shelf") {
      h = Number(t.dataset.i);
      P = false;
      return ce(true);
    }
    if (e === "pick") {
      if (A === "story") h = Number(t.dataset.i);
      else I = Number(t.dataset.i);
      return ee();
    }
    if (e === "watch" || e === "play") {
      P = e === "play";
      return ee();
    }
    if (e === "towns" || e === "blank" || e === "established") {
      O("", e);
      return Ue({
        root: T,
        blank: e === "blank",
        established: e === "established",
        head: J,
        paint: G,
        begin: (a) => d({ ...a, prefs: y }),
      });
    }
    if (e === "smart") {
      if (i()) return v(true);
      H = true;
      try {
        const a = W.find((r) => r.id === "europe");
        return await d({
          prefs: { ...y, speed: "smart", paused: false },
          mapId: a.id,
          seed: a.seed,
          smartLaunch: true,
        });
      } finally {
        H = false;
      }
    }
    if (e === "resume" && i()) return v();
    H = true;
    try {
      if (e.startsWith("slot")) return await d({ data: z[Number(e.slice(4))].data });
      if (e !== "opening") return;
      if (A === "story" && h >= $.length) return await d({ opening: l.get("story-" + h), prefs: y });
      if (A === "story") return await d({ scenario: $[h], play: P, prefs: y });
      const a = W[I],
        r = (o("startSeed")?.value ?? D[I]).trim();
      if (!r || r.length > 64) throw Error("Enter a seed of 1–64 characters.");
      await d({
        prefs: y,
        seed: r,
        mapId: a.id,
        alternate: !!o("firstAlt")?.checked,
        large: !!o("firstLarge")?.checked,
        edit: !!o("firstStudio")?.checked,
        tiers: [1, 2, 3].filter((u) => o("firstTier" + u)?.checked !== false),
      });
    } finally {
      H = false;
    }
  }
  T.onclick = (e) => {
    const t = e.target.closest("button[data-a]");
    if (t && !t.disabled) return Ae(t.dataset.a, t).catch(oe);
  };
  return {
    home: X,
    release() {
      l.clear();
      z = [];
      S++;
      T.innerHTML = "";
    },
    back() {
      if (A === "home") return false;
      if (!H) X();
      return true;
    },
  };
}
