"use strict";
// Vitamine & Mineralstoffe aus dem BLS 4.0 (data/bls-micro.json, Werte je 100 g).
// Ein Eintrag bekommt seine Werte über den gespeicherten BLS-Code; ältere Einträge und Lebensmittel aus der
// eigenen Datenbank werden über den Namen einem BLS-Eintrag zugeordnet (nur wenn die Kalorien dazu passen).
// Referenzwerte: DGE (Erwachsene 25–51 Jahre), Salz = Obergrenze.

const MICROS = [
  // key, Name, Einheit, Frau, Mann, Gruppe, max = Obergrenze statt Ziel
  ["ca", "Calcium", "mg", 1000, 1000, "min"],
  ["mg", "Magnesium", "mg", 300, 350, "min"],
  ["fe", "Eisen", "mg", 14, 11, "min"],
  ["zn", "Zink", "mg", 8, 14, "min"],
  ["k", "Kalium", "mg", 4000, 4000, "min"],
  ["p", "Phosphor", "mg", 550, 550, "min"],
  ["salt", "Salz", "g", 6, 6, "min", true],
  ["vita", "Vitamin A", "µg", 700, 850, "vit"],
  ["b1", "Vitamin B1", "mg", 1.0, 1.2, "vit"],
  ["b2", "Vitamin B2", "mg", 1.1, 1.4, "vit"],
  ["nia", "Niacin", "mg", 12, 15, "vit"],
  ["b6", "Vitamin B6", "mg", 1.4, 1.6, "vit"],
  ["fol", "Folat", "µg", 300, 300, "vit"],
  ["b12", "Vitamin B12", "µg", 4, 4, "vit"],
  ["vitc", "Vitamin C", "mg", 95, 110, "vit"],
  ["vitd", "Vitamin D", "µg", 20, 20, "vit"],
  ["vite", "Vitamin E", "mg", 12, 14, "vit"],
  ["vitk", "Vitamin K", "µg", 60, 70, "vit"],
];

// Jugendliche brauchen mehr Calcium, Phosphor und Magnesium (DGE): [bis Alter, key, Frau, Mann]
const MICRO_AGE = [
  [19, "ca", 1200, 1200], [19, "p", 1250, 1250], [19, "mg", 350, 400], [19, "fe", 15, 11], [19, "zn", 11, 16],
  [25, "mg", 310, 400],
];
// Referenzwert für Geschlecht und Alter aus dem Profil
function microRef(m) {
  const male = state.profile?.sex === "m";
  const age = Number(state.profile?.age) || 30;
  const a = MICRO_AGE.find(([to, key]) => key === m[0] && age >= 15 && age < to);
  return a ? (male ? a[3] : a[2]) : male ? m[4] : m[3];
}
const microGroupText = () => {
  const age = Number(state.profile?.age) || 0;
  const who = state.profile?.sex === "m" ? "Männer" : "Frauen";
  return age >= 15 && age < 19 ? `${who === "Männer" ? "männliche" : "weibliche"} Jugendliche (15–18 Jahre)` : age >= 19 && age < 25 ? `${who} (19–24 Jahre)` : who;
};

let microData = null; // { keys, byCode: Map(code → [Werte]) }
let microPromise = null;
const microNameCache = new Map();

function loadMicro() {
  if (microData) return Promise.resolve(microData);
  microPromise ||= Promise.all([fetch("data/bls-micro.json").then((r) => r.json()), loadBls()])
    .then(([m, rows]) => {
      const byCode = new Map();
      rows.forEach((f, i) => byCode.set(f.code, m.rows[i] || []));
      microData = { keys: m.keys, byCode };
      return microData;
    })
    .catch((err) => { microPromise = null; throw err; });
  return microPromise;
}

// BLS-Code eines Eintrags: gespeichert oder über den Namen (Kalorien müssen ungefähr passen)
function microCodeFor(e) {
  if (e.bls) return e.bls;
  // Standard-Lebensmittel: feste, geprüfte Zuordnung (auch für ältere Einträge ohne Code)
  if (typeof DEFAULT_FOOD_BLS !== "undefined" && Object.hasOwn(DEFAULT_FOOD_BLS, e.name)) return DEFAULT_FOOD_BLS[e.name];
  // BLS noch nicht geladen → nichts merken (sonst bleibt „kein Treffer“ für immer im Cache)
  if (!e.name || !(e.grams > 0) || typeof blsSearch !== "function" || typeof blsData === "undefined" || !blsData) return null;
  const k100 = (e.kcal / e.grams) * 100;
  const key = normalize(e.name) + "|" + Math.round(k100 / 10);
  if (microNameCache.has(key)) return microNameCache.get(key);
  let code = null;
  // Der Name muss wirklich passen (ein Wort gemeinsam), nicht nur die Kalorien ("Butterbrot" ≠ "Presskopf")
  const words = normalize(e.name).split(" ").filter((w) => w.length >= 4);
  const nameFits = (f) => {
    const bw = normalize(f.name).split(" ").filter((w) => w.length >= 4);
    return words.some((w) => bw.some((b) => b.startsWith(w.slice(0, Math.max(4, w.length - 2))) || (b.length >= 5 && w.startsWith(b)) || (b.length >= 5 && w.endsWith(b))));
  };
  for (const f of blsSearch(e.name, 5)) {
    const r = k100 ? f.kcal / k100 : 0;
    if (r > 0.75 && r < 1.33 && nameFits(f)) { code = f.code; break; }
  }
  microNameCache.set(key, code);
  return code;
}

/** Summe der Vitamine & Mineralstoffe einer Liste von Einträgen → { sums: {key: Wert}, known, total } */
function microTotals(entries) {
  const sums = Object.fromEntries(MICROS.map((m) => [m[0], 0]));
  let known = 0, total = 0;
  for (const e of entries) {
    if (!(e.grams > 0)) continue;
    total++;
    const vals = microData && microData.byCode.get(microCodeFor(e));
    if (!vals || !vals.length) continue;
    known++;
    microData.keys.forEach((k, i) => { if (k in sums) sums[k] += ((vals[i] || 0) * e.grams) / 100; });
  }
  return { sums, known, total };
}

const fmtMicro = (v) => (v >= 100 ? fmt(v) : v >= 10 ? round(v, 0).toLocaleString("de-AT") : round(v, v >= 1 ? 1 : 2).toLocaleString("de-AT"));

// HTML für die Liste (Mineralstoffe + Vitamine) und die Kurzfassung – für die Karte und die Detail-Seite
function microHtml(entries) {
  const { sums, known, total } = microTotals(entries);
  const row = (mi) => {
    const [key, name, unit, , , , max] = mi;
    const ref = microRef(mi);
    const v = sums[key];
    const pct = (v / ref) * 100;
    const cls = max ? (pct > 100 ? " over" : "") : pct >= 100 ? " full" : "";
    return `<div class="micro-row">
      <div class="micro-name">${name}</div>
      <div class="micro-val">${fmtMicro(v)} <span>/ ${fmtMicro(ref)} ${unit}${max ? " max." : ""}</span></div>
      <div class="bar micro-bar"><div class="bar-fill${cls}" style="width:${Math.min(pct, 100)}%"></div></div>
    </div>`;
  };
  const group = (g, title) => `<div class="micro-group"><h3>${title}</h3>${MICROS.filter((m) => m[5] === g).map(row).join("")}</div>`;
  // Kurzfassung: die 3 Werte, bei denen am meisten fehlt (ohne Vitamin D – das bildet der Körper v. a. mit Sonnenlicht,
  // übers Essen kommen fast immer nur wenige Prozent; es stünde sonst jeden Tag ganz vorne)
  const low = MICROS.filter((m) => !m[6] && m[0] !== "vitd").map((m) => [m[1], sums[m[0]] / microRef(m)]).sort((a, b) => a[1] - b[1]).slice(0, 3);
  const summary = known ? `Am wenigsten: ${low.map(([n, p]) => `${n} ${Math.round(p * 100)} %`).join(" · ")}` : "Keine Werte für diese Einträge";
  const note = `<p class="muted small-text micro-note">Aus ${known} von ${total} Einträgen (Bundeslebensmittelschlüssel). ` +
    `Ziel = Referenzwert der DGE für ${microGroupText()}${known < total ? "; Einträge ohne passenden BLS-Eintrag fehlen in der Summe" : ""}.</p>`;
  return { summary, minerals: group("min", "Mineralstoffe"), vitamins: group("vit", "Vitamine"), note };
}

function renderMicros() {
  const box = $("microBox");
  if (!box) return;
  const entries = (state.days[currentDay] || []).filter((e) => e.grams > 0);
  if (!entries.length) { box.hidden = true; return; }
  box.hidden = false;
  if (!microData) {
    $("microBody").innerHTML = `<p class="muted small-text">Wird geladen …</p>`;
    loadMicro().then(renderMicros).catch(() => { $("microBody").innerHTML = `<p class="muted small-text">Die Werte konnten nicht geladen werden.</p>`; });
    return;
  }
  const h = microHtml(entries);
  $("microSummary").textContent = h.summary;
  $("microBody").innerHTML = h.minerals + h.vitamins + h.note;
}

// ---------- Liste mit Ring-Anzeige (Detail-Seite) ----------
const MICRO_SYM = { ca: "Ca", mg: "Mg", fe: "Fe", zn: "Zn", k: "K", p: "P", salt: "NaCl", vita: "A", b1: "B1", b2: "B2", nia: "B3", b6: "B6", fol: "B9", b12: "B12", vitc: "C", vitd: "D", vite: "E", vitk: "K1" };

// Farbe nach Prozent vom Ziel: wenig = orange, fast = hellgrün, erreicht = grün; bei Obergrenzen umgekehrt
function microColor(pct, max) {
  if (max) return pct > 100 ? "var(--g-red)" : pct > 80 ? "var(--g-orange)" : "var(--g-green)";
  return pct >= 100 ? "var(--g-green)" : pct >= 75 ? "var(--g-lime)" : pct >= 50 ? "var(--g-yellow)" : pct >= 25 ? "var(--g-amber)" : "var(--g-orange)";
}

// Halbrund offener Ring (270°), Füllung = Prozent vom Ziel
function microGauge(pct, color, sym) {
  const len = 0.75 * 2 * Math.PI * 20; // Länge des Bogens
  const fill = Math.max(0, Math.min(pct, 100)) / 100 * len;
  return `<div class="mg-gauge" style="--gc:${color}">
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="20" class="mg-track" stroke-dasharray="${len} 999" transform="rotate(135 24 24)" />
      ${fill > 0.5 ? `<circle cx="24" cy="24" r="20" class="mg-fill" stroke-dasharray="${fill} 999" transform="rotate(135 24 24)" />` : ""}
    </svg>
    <span class="mg-sym${sym.length > 2 ? " small" : ""}">${sym}</span>
  </div>`;
}

// Wie viel jeder Eintrag zu einem Nährstoff beiträgt → [{ e, v }] absteigend
function microByEntry(entries, key) {
  const i = microData.keys.indexOf(key);
  const list = [];
  for (const e of entries) {
    const vals = e.grams > 0 && microData.byCode.get(microCodeFor(e));
    const v = vals ? ((vals[i] || 0) * e.grams) / 100 : 0;
    if (v > 0) list.push({ e, v });
  }
  return list.sort((a, b) => b.v - a.v);
}

function microGaugeHtml(entries) {
  const { sums, known, total } = microTotals(entries);
  const item = (mi) => {
    const [key, name, unit, , , , max] = mi;
    const ref = microRef(mi);
    const v = sums[key];
    const pct = (v / ref) * 100;
    const diff = ref - v;
    const status = diff >= 0 ? `${fmtMicro(diff)} ${unit} ${max ? "bis zum Maximum" : "übrig"}` : `${fmtMicro(-diff)} ${unit} darüber`;
    return `<button type="button" class="mg-item" data-key="${key}">
      ${microGauge(pct, microColor(pct, max), MICRO_SYM[key] || name[0])}
      <span class="mg-text"><b>${name}</b><span>${Math.round(pct)} % · ${status}</span></span>
      <svg class="mg-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>
    </button>`;
  };
  const list = (g) => `<div class="mg-list">${MICROS.filter((m) => m[5] === g).map(item).join("")}</div>`;
  const note = `<p class="muted small-text mg-note">Aus ${known} von ${total} Einträgen (Bundeslebensmittelschlüssel). ` +
    `Ziel = Referenzwert der DGE für ${microGroupText()}${known < total ? "; Einträge ohne passenden BLS-Eintrag fehlen in der Summe" : ""}.</p>`;
  return { minerals: list("min"), vitamins: list("vit"), note };
}

loadMicro().then(() => renderMicros()).catch(() => {});
