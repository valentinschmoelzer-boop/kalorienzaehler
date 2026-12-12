"use strict";

// ---------- Speicher ----------
const STORAGE_KEY = "kalorienzaehler-v1";
const MEALS = ["Frühstück", "Mittagessen", "Abendessen", "Snacks"];

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function defaultState() {
  return {
    goals: { kcal: 2000, protein: 120, carbs: 230, fat: 65, water: 2500, glass: 250 },
    foods: DEFAULT_FOODS.map((f) => ({ id: uid(), ...f })),
    foodsVersion: DEFAULT_FOODS_VERSION,
    days: {},
    weights: {}, // { "YYYY-MM-DD": kg }
    water: {}, // { "YYYY-MM-DD": ml }
    favorites: [], // gespeicherte Portionen für den Schnellzugriff (favorites.js)
  };
}

// Alte Standardnamen, die in neueren Versionen umbenannt wurden
const RENAMED_FOODS = {
  "Tomate": "Tomate (Paradeiser)",
  "Karotte": "Karotte (Möhre)",
  "Kartoffeln (gekocht)": "Kartoffeln / Erdäpfel (gekocht)",
  "Magerquark": "Magerquark / Topfen mager",
  "Rinderhack": "Rinderhack / Faschiertes (Rind)",
  "Wiener Schnitzel": "Wiener Schnitzel (paniert)",
};

// Ergänzt neue Standard-Lebensmittel, ohne eigene Einträge oder Änderungen zu überschreiben
function upgradeFoods(s) {
  if ((s.foodsVersion || 1) >= DEFAULT_FOODS_VERSION) return s;
  for (const f of s.foods) if (RENAMED_FOODS[f.name]) f.name = RENAMED_FOODS[f.name];
  const have = new Set(s.foods.map((f) => f.name.toLowerCase()));
  for (const f of DEFAULT_FOODS) {
    if (!have.has(f.name.toLowerCase())) s.foods.push({ id: uid(), ...f });
  }
  s.foodsVersion = DEFAULT_FOODS_VERSION;
  return s;
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const s = JSON.parse(raw);
    return upgradeFoods({ ...defaultState(), foodsVersion: 1, ...s });
  } catch {
    return defaultState();
  }
}

let state = loadState();
// Speichern darf nicht still scheitern (Speicher voll): erst Platz schaffen, sonst Bescheid geben
function save() {
  const json = JSON.stringify(state);
  try {
    localStorage.setItem(STORAGE_KEY, json);
    return true;
  } catch {
    try {
      // größter Platzfresser sind Fotos im Chat-Verlauf → die zuerst entfernen
      const chat = JSON.parse(localStorage.getItem("kalorienzaehler-chat") || "[]");
      chat.forEach((m) => { delete m.img; delete m.photo; });
      localStorage.setItem("kalorienzaehler-chat", JSON.stringify(chat.slice(-20)));
      localStorage.removeItem("kalorienzaehler-usda-cache");
      localStorage.setItem(STORAGE_KEY, json);
      return true;
    } catch {
      setTimeout(() => {
        if (typeof showToast === "function") showToast("Speicher voll – bitte unter Ziele → Erweitert exportieren!");
        else alert("Speicher voll – bitte unter Ziele → Erweitert exportieren!");
      });
      return false;
    }
  }
}
save();

// ---------- Hilfsfunktionen ----------
const $ = (id) => document.getElementById(id);
const round = (n, d = 0) => Math.round(n * 10 ** d) / 10 ** d;
const fmt = (n) => round(n).toLocaleString("de-AT");
const fmtLiter = (ml) => round(ml / 1000, 2).toLocaleString("de-AT") + " l";
const fmtKg = (n) => round(n, 1).toLocaleString("de-AT", { minimumFractionDigits: 1 }) + " kg";

function toKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function fromKey(k) {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function addDays(k, n) {
  const d = fromKey(k);
  d.setDate(d.getDate() + n);
  return toKey(d);
}
function dayLabel(k) {
  const today = toKey(new Date());
  if (k === today) return "Heute";
  if (k === addDays(today, -1)) return "Gestern";
  if (k === addDays(today, 1)) return "Morgen";
  return fromKey(k).toLocaleDateString("de-AT", { weekday: "short", day: "numeric", month: "short" });
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function totals(entries = []) {
  return entries.reduce(
    (t, e) => ({
      kcal: t.kcal + e.kcal,
      protein: t.protein + e.protein,
      carbs: t.carbs + e.carbs,
      fat: t.fat + e.fat,
    }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0 }
  );
}

let currentDay = toKey(new Date());

// Tageswechsel: Wer die App über Nacht offen lässt, soll morgens wieder „Heute“ sehen
let lastToday = currentDay;
function checkNewDay() {
  const t = toKey(new Date());
  if (t === lastToday) return;
  if (currentDay === lastToday) currentDay = t;
  lastToday = t;
  if (typeof renderAll === "function") renderAll();
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkNewDay(); });
addEventListener("pageshow", checkNewDay);
addEventListener("focus", checkNewDay);
setInterval(checkNewDay, 60000);

// ---------- Tab "Heute" ----------
function renderToday() {
  const entries = state.days[currentDay] || [];
  const t = totals(entries);
  const g = state.goals;

  $("dateLabel").textContent = dayLabel(currentDay);
  $("datePicker").value = currentDay;

  const left = g.kcal - t.kcal;
  $("kcalLeft").textContent = fmt(Math.abs(left));
  $("kcalLeftLabel").textContent = left >= 0 ? "kcal übrig" : "kcal zu viel";
  $("goalKcal").textContent = fmt(g.kcal);
  $("eatenKcal").textContent = fmt(t.kcal);

  const ring = $("ringFg");
  const circ = 2 * Math.PI * 56;
  const pct = Math.min(t.kcal / g.kcal, 1);
  ring.style.strokeDasharray = circ;
  ring.style.strokeDashoffset = circ * (1 - pct);
  ring.classList.toggle("over", left < 0);

  for (const m of ["protein", "carbs", "fat"]) {
    $(m + "Text").innerHTML = `${fmt(t[m])} <span>/ ${fmt(g[m])} g</span>`;
    $(m + "Bar").style.width = Math.min((t[m] / (g[m] || 1)) * 100, 100) + "%";
  }

  if (typeof renderMicros === "function") renderMicros();

  $("mealList").innerHTML = MEALS.map((meal) => {
    const items = entries.filter((e) => e.meal === meal);
    const mt = totals(items);
    const rows = items
      .map(
        (e) => `
        <li>
          <div class="item-main" data-edit="${e.id}" role="button" tabindex="0" title="Bearbeiten">
            <div class="item-name">${escapeHtml(e.name)}</div>
            <div class="item-sub">${fmt(e.grams)} g${e.time ? " · " + e.time : ""}</div>
          </div>
          <span class="item-kcal">${fmt(e.kcal)} kcal</span>
          ${typeof favButton === "function" ? favButton(e) : ""}
          <button class="del-btn" data-del="${e.id}" aria-label="Löschen">✕</button>
        </li>`
      )
      .join("");
    return `
      <div class="meal">
        <div class="meal-head">
          <h2>${meal}</h2>
          ${mt.kcal ? `<span class="meal-kcal">${fmt(mt.kcal)}</span>` : ""}
          <button class="add-btn" data-add="${meal}" aria-label="${meal} hinzufügen">+</button>
        </div>
        ${rows ? `<ul class="list">${rows}</ul>` : ""}
      </div>`;
  }).join("");
}

$("mealList").addEventListener("click", (ev) => {
  const add = ev.target.closest("[data-add]");
  const del = ev.target.closest("[data-del]");
  if (add) openAddDialog(add.dataset.add);
  const edit = !del && ev.target.closest("[data-edit]");
  if (edit) openEditEntry(edit.dataset.edit);
  if (del) {
    const day = currentDay;
    const list = state.days[day] || [];
    const pos = list.findIndex((e) => e.id === del.dataset.del);
    if (pos < 0) return;
    const [gone] = list.splice(pos, 1);
    if (!list.length) delete state.days[day];
    save();
    renderAll(); // auch Tipps, Verlauf und Wochenschnitt
    if (typeof showToast === "function") {
      showToast(`„${gone.name}“ gelöscht`, () => {
        (state.days[day] ||= []).splice(pos, 0, gone);
        save();
        renderAll();
      });
    }
  }
});

$("prevDay").onclick = () => { currentDay = addDays(currentDay, -1); renderAll(); };
$("nextDay").onclick = () => { currentDay = addDays(currentDay, 1); renderAll(); };
$("datePicker").onchange = (e) => { if (e.target.value) { currentDay = e.target.value; renderAll(); } };

// ---------- Dialog: Eintrag hinzufügen ----------
let addMeal = null;
let per100 = null; // Nährwerte pro 100 g des gewählten Lebensmittels
let editingEntry = null; // { day, id } beim Bearbeiten eines vorhandenen Eintrags

// Eintrag antippen → im Hinzufügen-Dialog Menge, Mahlzeit, Tag und Uhrzeit ändern
function openEditEntry(id) {
  const day = currentDay;
  const e = (state.days[day] || []).find((x) => x.id === id);
  if (!e) return;
  openAddDialog(e.meal);
  editingEntry = { day, id };
  $("addConfirm").textContent = "Speichern";
  if (e.grams > 0) {
    const k = 100 / e.grams;
    selectFood({ name: e.name, kcal: e.kcal * k, protein: e.protein * k, carbs: e.carbs * k, fat: e.fat * k, portion: e.grams, ...(e.bls ? { bls: e.bls } : {}) });
  } else {
    $("addName").value = e.name;
    $("addGrams").value = 0;
    $("addKcal").value = e.kcal; $("addProtein").value = e.protein; $("addCarbs").value = e.carbs; $("addFat").value = e.fat;
  }
  $("addSearch").value = e.name;
  $("addSuggestions").innerHTML = "";
  $("addDate").value = day;
  if (e.time) $("addTime").value = e.time;
  updateWhenText();
}
$("mealList").addEventListener("keydown", (ev) => {
  const edit = ev.target.closest?.("[data-edit]");
  if (edit && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); openEditEntry(edit.dataset.edit); }
});

function openAddDialog(meal) {
  addMeal = meal;
  editingEntry = null;
  $("addConfirm").textContent = "Hinzufügen";
  per100 = null;
  $("addMealName").textContent = meal;
  $("addForm").reset();
  setAddWhen(meal);
  $("addMealPick").hidden = false;
  $("addMealPick").querySelectorAll("[data-pick]").forEach((b) => b.classList.toggle("active", b.dataset.pick === meal));
  document.querySelector("details.more").open = false;
  $("addGrams").value = 100;
  ["addProtein", "addCarbs", "addFat"].forEach((id) => ($(id).value = 0));
  if (typeof setMealMode === "function") setMealMode(false);
  renderSuggestions("");
  if (typeof renderAddQuick === "function") renderAddQuick();
  $("scanInfo").hidden = true;
  pendingBarcode = null;
  $("addDialog").returnValue = "";
  $("addDialog").showModal();
  // Am Handy keine Tastatur beim Öffnen, sonst schiebt sie das Blatt nach oben.
  // Am Computer kann man gleich lostippen.
  if (matchMedia("(pointer: fine)").matches) $("addSearch").focus();
  else document.activeElement?.blur();
}

// Datum und Uhrzeit im Hinzufügen-Dialog: heute = jetzt, sonst eine typische Uhrzeit der Mahlzeit
const MEAL_TIMES = { "Frühstück": "08:00", "Mittagessen": "12:30", "Abendessen": "19:00", "Snacks": "16:00" };
const nowTime = () => new Date().toTimeString().slice(0, 5);

function setAddWhen(meal) {
  $("addDate").value = currentDay;
  $("addTime").value = currentDay === toKey(new Date()) ? nowTime() : MEAL_TIMES[meal] || "12:00";
  buildDayWheel();
  showWheels(false);
  updateWhenText();
}

// ---------- Datum & Uhrzeit: Drehräder zum Wischen (wie beim iPhone-Wecker) ----------
const WHEEL_ROW = 36; // Höhe einer Zeile in px (muss zu style.css passen)
const pad2 = (n) => String(n).padStart(2, "0");
const range = (n) => Array.from({ length: n }, (_, i) => i);

function wheelDayName(k) {
  const today = toKey(new Date());
  if (k === addDays(today, -2)) return "Vorgestern";
  return dayLabel(k);
}

// loop = endloses Rad (Stunden, Minuten): die Werte stehen mehrfach hintereinander,
// und nach dem Einrasten springt das Rad unsichtbar zurück in den mittleren Block.
const LOOP_COPIES = 9;
function fillWheel(el, values, labels, loop = false) {
  el._values = values;
  el._loop = loop;
  const copies = loop ? LOOP_COPIES : 1;
  let html = "";
  for (let c = 0; c < copies; c++) {
    html += labels.map((l, i) => `<div class="wheel-item" data-i="${c * values.length + i}">${l}</div>`).join("");
  }
  el.innerHTML = `<div class="wheel-pad"></div>${html}<div class="wheel-pad"></div>`;
}

function buildDayWheel() {
  const today = toKey(new Date());
  let start = addDays(today, -60);
  let end = today;
  if ($("addDate").value < start) start = $("addDate").value;
  if ($("addDate").value > end) end = $("addDate").value;
  const days = [];
  for (let k = start; k <= end; k = addDays(k, 1)) days.push(k);
  fillWheel($("wheelDay"), days, days.map(wheelDayName));
}
fillWheel($("wheelHour"), range(24).map(pad2), range(24).map(pad2), true);
fillWheel($("wheelMin"), range(60).map(pad2), range(60).map(pad2), true);

const wheelCount = (el) => el._values.length * (el._loop ? LOOP_COPIES : 1);
// Position (Zeile) unter der Markierung und der Wert dazu
const wheelPos = (el) => Math.max(0, Math.min(wheelCount(el) - 1, Math.round(el.scrollTop / WHEEL_ROW)));
const wheelValue = (el) => el._values[wheelPos(el) % el._values.length];
function markWheel(el, pos) {
  el.querySelectorAll(".wheel-item").forEach((x, j) => x.classList.toggle("on", j === pos));
}
// Zu einem Wert scrollen; bei endlosen Rädern im mittleren Block
function scrollWheel(el, value, smooth = false) {
  const i = Math.max(0, el._values.indexOf(value));
  const pos = el._loop ? Math.floor(LOOP_COPIES / 2) * el._values.length + i : i;
  el.scrollTo({ top: pos * WHEEL_ROW, behavior: smooth ? "smooth" : "auto" });
  markWheel(el, pos);
}
// Endloses Rad nach dem Einrasten zurück in die Mitte setzen (sieht gleich aus)
function recenterWheel(el) {
  if (!el._loop) return;
  const n = el._values.length;
  const pos = wheelPos(el);
  const mid = Math.floor(LOOP_COPIES / 2) * n + (pos % n);
  if (Math.abs(pos - mid) >= n) {
    el.scrollTop = mid * WHEEL_ROW;
    markWheel(el, mid);
  }
}

function syncWheels() {
  const [h, m] = ($("addTime").value || "12:00").split(":");
  scrollWheel($("wheelDay"), $("addDate").value);
  scrollWheel($("wheelHour"), h);
  scrollWheel($("wheelMin"), m);
}

function updateWhenText() {
  $("whenText").textContent = `${wheelDayName($("addDate").value || currentDay)}, ${$("addTime").value}`;
}

function showWheels(on) {
  $("wheels").hidden = !on;
  $("whenBtn").setAttribute("aria-expanded", String(on));
  if (on) requestAnimationFrame(syncWheels); // erst sichtbar, dann an die richtige Stelle scrollen
}

// Nach dem Wischen: eingerastete Werte übernehmen
function commitWheels() {
  const day = wheelValue($("wheelDay"));
  const time = wheelValue($("wheelHour")) + ":" + wheelValue($("wheelMin"));
  recenterWheel($("wheelHour"));
  recenterWheel($("wheelMin"));
  const timeChanged = time !== $("addTime").value;
  $("addDate").value = day;
  $("addTime").value = time;
  updateWhenText();
  if (timeChanged) $("addTime").dispatchEvent(new Event("change"));
}

for (const id of ["wheelDay", "wheelHour", "wheelMin"]) {
  const el = $(id);
  let t = null;
  el.addEventListener("scroll", () => {
    if ($("wheels").hidden) return;
    markWheel(el, wheelPos(el));
    clearTimeout(t);
    t = setTimeout(commitWheels, 150);
  }, { passive: true });
  // Antippen einer Zeile springt dorthin
  el.addEventListener("click", (e) => {
    const item = e.target.closest(".wheel-item");
    if (item) el.scrollTo({ top: Number(item.dataset.i) * WHEEL_ROW, behavior: "smooth" });
  });
}

$("whenBtn").addEventListener("click", () => showWheels($("wheels").hidden));

// Uhrzeit geändert → passende Mahlzeit vorschlagen (kann man danach noch umstellen)
$("addTime").addEventListener("change", () => {
  const [h, m] = $("addTime").value.split(":").map(Number);
  if (Number.isNaN(h) || typeof setPickedMeal !== "function") return;
  const d = new Date();
  d.setHours(h, m || 0);
  setPickedMeal(mealByTime(d));
});

// Wohin ein neuer Eintrag aus dem Dialog kommt
function addTarget() {
  if (!$("wheels").hidden) commitWheels(); // Rad gerade erst gedreht → markierte Zeile übernehmen
  return { day: $("addDate").value || currentDay, time: $("addTime").value || nowTime() };
}

// Eintrag speichern und den Tag anzeigen, auf dem er gelandet ist
function pushEntry(day, entry) {
  (state.days[day] ||= []).push(entry);
  state.days[day].sort((a, b) => (a.time || "").localeCompare(b.time || ""));
}

function showDay(day) {
  if (day !== currentDay) currentDay = day;
}

// ---------- Suche (tolerant gegenüber Tippfehlern, Umlauten, Groß/Klein) ----------
const normalize = (s) =>
  s.toLowerCase().replace(/ß/g, "ss").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// Tippfehler-Abstand (Levenshtein inkl. vertauschter Buchstaben)
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// Kleinere Zahl = besserer Treffer; Infinity = kein Treffer
function matchScore(query, name) {
  const n = normalize(name);
  const words = n.split(" ");
  let score = n.startsWith(query) ? 0 : 1;
  for (const qw of query.split(" ")) {
    if (n.includes(qw)) continue;
    const allowed = qw.length <= 3 ? 0 : qw.length <= 5 ? 1 : 2;
    let best = Infinity;
    for (const w of words) {
      best = Math.min(best, editDistance(qw, w), editDistance(qw, w.slice(0, qw.length)));
      // auch mitten in zusammengesetzten Wörtern suchen (z. B. "schnitzl" in "schweinsschnitzel")
      for (let i = 1; i + qw.length - 1 <= w.length && best > 0; i++) {
        const inner = Math.min(editDistance(qw, w.slice(i, i + qw.length)), editDistance(qw, w.slice(i, i + qw.length + 1)));
        best = Math.min(best, inner + 1); // Treffer mitten im Wort etwas strenger bewerten
      }
    }
    if (best > allowed) return Infinity;
    score += best * 2;
  }
  return score;
}

function searchFoods(q, limit = 30) {
  const query = normalize(q);
  const byName = (a, b) => a.name.localeCompare(b.name, "de");
  if (!query) return [...state.foods].sort(byName).slice(0, limit);
  return state.foods
    .map((f) => ({ f, s: matchScore(query, f.name) }))
    .filter((x) => x.s < Infinity)
    .sort((a, b) => a.s - b.s || a.f.name.length - b.f.name.length || byName(a.f, b.f))
    .map((x) => x.f)
    .slice(0, limit);
}

let webFood = null; // im Internet gefundenes Lebensmittel (noch nicht in der Datenbank)
let webSeq = 0;
let webTimer = null;

function renderSuggestions(q) {
  const res = searchFoods(q);
  const term = q.trim();
  const seq = ++webSeq;
  clearTimeout(webTimer);
  let html = res
    .map(
      (f) => `<li data-food="${f.id}">
        <div class="item-main"><div class="item-name">${escapeHtml(f.name)}</div>
        <div class="item-sub">${fmt(f.kcal)} kcal / 100 g</div></div>
      </li>`
    )
    .join("");
  // Offizielle Laborwerte aus dem Bundeslebensmittelschlüssel (bls.js) – mit Zubereitung (roh, gekocht, gebraten …)
  if (term.length >= 2 && typeof blsSearch === "function") {
    const own = new Set(res.map((f) => normalize(f.name)));
    html += blsSearch(term, 6)
      .filter((f) => !own.has(f.n))
      .map((f) => `<li data-bls="${f.code}">
        <div class="item-main"><div class="item-name">${escapeHtml(f.name)} <span class="src bls" title="Bundeslebensmittelschlüssel – deutsche Nährwertdatenbank">BLS</span></div>
        <div class="item-sub">${fmt(f.kcal)} kcal / 100 g · E ${fmtCount(round(f.protein, 1))} · K ${fmtCount(round(f.carbs, 1))} · F ${fmtCount(round(f.fat, 1))} g</div></div>
      </li>`)
      .join("");
  }
  if (term.length >= 2) {
    // Ganz oben: Begriff mit KI bzw. im Internet recherchieren (Kalorien, Nährwerte, übliche Portion)
    const who = window.aiChat?.isOn() ? window.aiChat.label() : "Internet";
    html = `<li class="research" data-research>
        <span class="research-icon"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg></span>
        <div class="item-main"><div class="item-name">„${escapeHtml(term)}“ recherchieren</div>
        <div class="item-sub">Kalorien & Portion über ${escapeHtml(who)}</div></div></li>` + html;
  }
  $("addSuggestions").innerHTML = html || `<li class="empty">Nichts gefunden – unten manuell eintragen.</li>`;
}

function searchWeb(term, seq) {
  const row = () => $("webRow") || $("addSuggestions").querySelector("[data-websearch]");
  const r = row();
  if (r) { r.outerHTML = `<li class="loading" id="webRow">Suche im Internet …</li>`; }
  lookupOnline(term)
    .then((f) => {
      if (seq !== webSeq) return;
      webFood = f;
      $("webRow").outerHTML = f
        ? `<li class="web" data-web><div class="item-main"><div class="item-name">${escapeHtml(f.name)}</div>
            <div class="item-sub">${fmt(f.kcal)} kcal / 100 g · Portion ${fmt(f.portion)} g</div></div></li>`
        : `<li class="empty" id="webRow">Auch im Internet nichts gefunden – unten manuell eintragen.</li>`;
    })
    .catch(() => {
      if (seq === webSeq && $("webRow")) $("webRow").outerHTML = `<li class="empty">Internet-Suche gerade nicht erreichbar – unten manuell eintragen.</li>`;
    });
}

// Buttons, die einen Dialog ohne Absenden schließen
document.querySelectorAll("[data-close]").forEach((b) =>
  b.addEventListener("click", () => b.closest("dialog").close(b.dataset.close))
);

// Enter im Suchfeld wählt den ersten Treffer statt das Formular abzuschicken
$("addSearch").addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  if (typeof isMealMode === "function" && isMealMode()) {
    if (!$("addConfirm").disabled) $("addConfirm").click();
    return;
  }
  // Sicherer Treffer in der Datenbank → übernehmen, sonst recherchieren
  const term = $("addSearch").value.trim();
  const hit = term && typeof findFood === "function" ? findFood(normalize(term)) : null;
  if (hit && hit.good) {
    // genau das erkannte Lebensmittel nehmen (nicht einfach den ersten Listeneintrag, z. B. „Reis (roh)“ statt „Reis (gekocht)“)
    selectFood(hit.food);
    $("addSuggestions").querySelectorAll("li").forEach((x) => x.classList.toggle("sel", x.dataset.food === hit.food.id));
  } else if (term) startResearch(term);
});

$("addSearch").addEventListener("input", (e) => {
  if (typeof handleMealInput === "function" && handleMealInput(e.target.value)) return;
  renderSuggestions(e.target.value);
  if (!per100) $("addName").value = e.target.value;
});

$("addSuggestions").addEventListener("click", (e) => {
  if (e.target.closest("[data-research]")) return startResearch($("addSearch").value);
  const li = e.target.closest("[data-food], [data-web], [data-bls]");
  if (!li) return;
  if (li.dataset.bls) {
    selectFood(blsToFood(blsByCode(li.dataset.bls)));
    $("addSaveToDb").checked = true;
  } else if (li.hasAttribute("data-web")) {
    selectFood(webFood);
    $("addSaveToDb").checked = true; // beim Hinzufügen in die eigene Datenbank übernehmen
  } else {
    selectFood(state.foods.find((x) => x.id === li.dataset.food));
  }
  $("addSuggestions").querySelectorAll("li").forEach((x) => x.classList.toggle("sel", x === li));
});

// Lebensmittel in den Hinzufügen-Dialog übernehmen
function selectFood(f) {
  per100 = f;
  $("addName").value = f.name;
  $("addGrams").value = f.portion;
  $("addSaveToDb").checked = false;
  recalcFromGrams();
  $("addGrams").focus();
  $("addGrams").select();
}

function recalcFromGrams() {
  if (!per100) return;
  const g = Number($("addGrams").value) || 0;
  $("addKcal").value = round((per100.kcal * g) / 100);
  $("addProtein").value = round((per100.protein * g) / 100, 1);
  $("addCarbs").value = round((per100.carbs * g) / 100, 1);
  $("addFat").value = round((per100.fat * g) / 100, 1);
}
$("addGrams").addEventListener("input", recalcFromGrams);
// Manuelle Änderung der Nährwerte löst die Verknüpfung zum Lebensmittel
// (den Namen zu ändern löst sie nicht – die Werte stimmen ja weiterhin)
["addKcal", "addProtein", "addCarbs", "addFat"].forEach((id) =>
  $(id).addEventListener("input", () => { per100 = null; })
);

$("addDialog").addEventListener("close", () => {
  const edit = editingEntry;
  editingEntry = null;
  if (typeof isMealMode === "function" && isMealMode()) return; // Mahlzeit-Modus: siehe smart.js
  if ($("addDialog").returnValue !== "ok") return;
  const grams = Number($("addGrams").value) || 0;
  const { day, time } = addTarget();
  const entry = {
    id: uid(),
    meal: addMeal,
    time,
    name: $("addName").value.trim(),
    grams,
    kcal: Number($("addKcal").value) || 0,
    protein: Number($("addProtein").value) || 0,
    carbs: Number($("addCarbs").value) || 0,
    fat: Number($("addFat").value) || 0,
  };
  if (per100?.bls) entry.bls = per100.bls; // für Vitamine & Mineralstoffe
  if (!entry.name) return;
  if (edit) {
    // bearbeiteter Eintrag ersetzt den alten (gleiche id, BLS-Code bleibt)
    const old = (state.days[edit.day] || []).find((x) => x.id === edit.id);
    if (old) {
      entry.id = old.id;
      if (old.bls && !entry.bls && entry.name === old.name) entry.bls = old.bls;
      state.days[edit.day] = state.days[edit.day].filter((x) => x.id !== edit.id);
      if (!state.days[edit.day].length) delete state.days[edit.day];
    }
  }
  pushEntry(day, entry);
  showDay(day);
  if ($("addFav").checked && typeof addFav === "function") addFav(entry);

  if ($("addSaveToDb").checked && grams > 0) {
    const f = (v) => round((v / grams) * 100, 1);
    state.foods.push({
      id: uid(), name: entry.name, kcal: round((entry.kcal / grams) * 100),
      protein: f(entry.protein), carbs: f(entry.carbs), fat: f(entry.fat), portion: grams,
      ...(pendingBarcode ? { barcode: pendingBarcode } : {}),
    });
  }
  save();
  renderAll();
});

// ---------- Tab "Verlauf" ----------
function renderHistory() {
  const g = state.goals.kcal;
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const k = addDays(currentDay, -i);
    days.push({ k, kcal: totals(state.days[k]).kcal });
  }
  const logged = days.filter((d) => d.kcal > 0);
  $("weekAvg").textContent = logged.length
    ? `Ø ${fmt(logged.reduce((s, d) => s + d.kcal, 0) / logged.length)} kcal`
    : "";

  // Balkendiagramm als SVG
  const W = 340, H = 190, padB = 24, padT = 18;
  const max = Math.max(g * 1.2, ...days.map((d) => d.kcal));
  const bw = W / days.length;
  const y = (v) => H - padB - ((H - padB - padT) * v) / max;
  const bars = days
    .map((d, i) => {
      const x = i * bw + bw * 0.3;
      const w = bw * 0.4;
      const h = d.kcal ? Math.max(H - padB - y(d.kcal), 2) : 3;
      const cls = !d.kcal ? "" : d.kcal > g ? "over" : "filled";
      const wd = fromKey(d.k).toLocaleDateString("de-AT", { weekday: "short" }).replace(".", "");
      return `
        <rect class="bar-rect ${cls}" x="${x}" y="${H - padB - h}" width="${w}" height="${h}" rx="2" />
        ${d.kcal ? `<text class="val" x="${x + w / 2}" y="${H - padB - h - 4}" text-anchor="middle">${fmt(d.kcal)}</text>` : ""}
        <text x="${x + w / 2}" y="${H - 6}" text-anchor="middle">${wd}</text>`;
    })
    .join("");
  $("chart").innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Kalorien der letzten 7 Tage">
      ${bars}
      <line class="goal-line" x1="0" x2="${W}" y1="${y(g)}" y2="${y(g)}" />
      <text x="2" y="${y(g) - 4}" text-anchor="start">Ziel ${fmt(g)}</text>
    </svg>`;

  const keys = [...new Set([...Object.keys(state.days), ...Object.keys(state.weights), ...Object.keys(state.water)])].sort().reverse();
  $("historyList").innerHTML = keys.length
    ? keys
        .map((k) => {
          const t = totals(state.days[k]);
          const diff = t.kcal - g;
          return `<li class="clickable" data-day="${k}">
            <div class="item-main">
              <div class="item-name">${dayLabel(k)}</div>
              <div class="item-sub">${[
                t.kcal ? `${diff > 0 ? "+" : "−"}${fmt(Math.abs(diff))} zum Ziel` : "",
                state.weights[k] ? fmtKg(state.weights[k]) : "",
                state.water[k] ? fmtLiter(state.water[k]) + " Wasser" : "",
              ].filter(Boolean).join(" · ")}</div>
            </div>
            <span class="item-kcal">${t.kcal ? fmt(t.kcal) + " kcal" : ""}</span>
          </li>`;
        })
        .join("")
    : `<li class="empty">Noch keine Einträge.</li>`;
}

$("historyList").addEventListener("click", (e) => {
  const li = e.target.closest("[data-day]");
  if (!li) return;
  currentDay = li.dataset.day;
  renderAll();
  switchTab("today");
});

// ---------- Tab "Lebensmittel" ----------
let editingFoodId = null;

function renderFoodDb() {
  const res = searchFoods($("foodSearch").value, Infinity);
  $("foodDbList").innerHTML = res
    .map(
      (f) => `<li class="clickable" data-edit="${f.id}">
        <div class="item-main"><div class="item-name">${escapeHtml(f.name)}${f.recipe ? `<span class="recipe-badge">Rezept</span>` : ""}</div>
        <div class="item-sub">E ${f.protein} · K ${f.carbs} · F ${f.fat} g${f.recipe ? ` · Portion ${fmt(f.portion)} g` : ""}</div></div>
        ${typeof foodFavMark === "function" ? foodFavMark(f) : ""}<span class="item-kcal">${fmt(f.kcal)} kcal</span>
      </li>`
    )
    .join("") || `<li class="empty">Nichts gefunden.</li>`;
}
$("foodSearch").addEventListener("input", renderFoodDb);

function openFoodDialog(food) {
  editingFoodId = food ? food.id : null;
  $("foodDialogTitle").textContent = food ? "Lebensmittel bearbeiten" : "Neues Lebensmittel";
  $("foodDelete").hidden = !food;
  $("foodName").value = food?.name ?? "";
  $("foodKcal").value = food?.kcal ?? "";
  $("foodProtein").value = food?.protein ?? "";
  $("foodCarbs").value = food?.carbs ?? "";
  $("foodFat").value = food?.fat ?? "";
  $("foodPortion").value = food?.portion ?? 100;
  $("foodDialog").returnValue = "";
  $("foodDialog").showModal();
}
$("newFoodBtn").onclick = () => openFoodDialog(null);
$("foodDbList").addEventListener("click", (e) => {
  const li = e.target.closest("[data-edit]");
  if (li) openFoodDialog(state.foods.find((f) => f.id === li.dataset.edit));
});

$("foodDialog").addEventListener("close", () => {
  const rv = $("foodDialog").returnValue;
  if (rv === "delete" && editingFoodId) {
    if (confirm("Dieses Lebensmittel wirklich löschen?")) {
      state.foods = state.foods.filter((f) => f.id !== editingFoodId);
    }
  } else if (rv === "ok") {
    const food = {
      id: editingFoodId || uid(),
      name: $("foodName").value.trim(),
      kcal: Number($("foodKcal").value) || 0,
      protein: Number($("foodProtein").value) || 0,
      carbs: Number($("foodCarbs").value) || 0,
      fat: Number($("foodFat").value) || 0,
      portion: Number($("foodPortion").value) || 100,
    };
    if (!food.name) return;
    const i = state.foods.findIndex((f) => f.id === food.id);
    // vorhandene Felder (Barcode, BLS-Code, Herkunft) behalten
    if (i >= 0) state.foods[i] = { ...state.foods[i], ...food };
    else state.foods.push(food);
  } else return;
  save();
  renderFoodDb();
});

// ---------- Tab "Ziele" ----------
function renderSettings() {
  $("setKcal").value = state.goals.kcal;
  $("setProtein").value = state.goals.protein;
  $("setCarbs").value = state.goals.carbs;
  $("setFat").value = state.goals.fat;
  $("setWeightGoal").value = state.goals.weight ?? "";
  $("setWater").value = state.goals.water ?? 2500;
  $("setGlass").value = state.goals.glass ?? 250;
  updateMacroHint();
}

// Passen Makroziele und kcal-Ziel noch zusammen? (Eiweiß/Kohlenhydrate 4 kcal/g, Fett 9 kcal/g)
function updateMacroHint() {
  const k = Number($("setKcal").value) || 0;
  const m = (Number($("setProtein").value) || 0) * 4 + (Number($("setCarbs").value) || 0) * 4 + (Number($("setFat").value) || 0) * 9;
  const off = k ? (m - k) / k : 0;
  $("macroKcalHint").textContent = k && Math.abs(off) > 0.1
    ? `Die Makroziele ergeben ${fmt(Math.round(m))} kcal – das sind ${fmt(Math.abs(Math.round(m - k)))} kcal ${off > 0 ? "mehr" : "weniger"} als dein Kalorienziel.`
    : "";
}
["setKcal", "setProtein", "setCarbs", "setFat"].forEach((id) => $(id).addEventListener("input", updateMacroHint));

$("goalForm").addEventListener("submit", (e) => {
  e.preventDefault();
  state.goals = {
    kcal: Number($("setKcal").value),
    protein: Number($("setProtein").value),
    carbs: Number($("setCarbs").value),
    fat: Number($("setFat").value),
    weight: $("setWeightGoal").value ? Number($("setWeightGoal").value) : null,
    water: Number($("setWater").value) || 2500,
    glass: Number($("setGlass").value) || 250,
  };
  save();
  renderAll();
  $("goalSaved").hidden = false;
  setTimeout(() => ($("goalSaved").hidden = true), 1500);
});

$("exportBtn").onclick = () => {
  const name = `kalorienzaehler-${toKey(new Date())}.json`;
  const json = JSON.stringify(state, null, 2);
  // iPhone (installierte App): Download klappt oft nicht → über das Teilen-Menü („In Dateien sichern“)
  try {
    const file = new File([json], name, { type: "application/json" });
    if (navigator.canShare?.({ files: [file] })) {
      navigator.share({ files: [file], title: "Kalorienzähler-Sicherung" }).catch(() => {});
      return;
    }
  } catch { /* weiter mit Download */ }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 10000);
};

$("importFile").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  e.target.value = "";
  let data;
  try {
    data = JSON.parse(await file.text());
    if (!data || typeof data !== "object" || !data.goals || !data.days) throw new Error();
  } catch {
    return alert("Ungültige Datei – nichts wurde geändert.");
  }
  if (!confirm("Alle aktuellen Daten durch diese Sicherung ersetzen?")) return;
  // wie beim Laden ergänzen, damit auch ältere Sicherungen (ohne Favoriten o. Ä.) funktionieren
  state = upgradeFoods({ ...defaultState(), foodsVersion: 1, ...data, foods: Array.isArray(data.foods) ? data.foods : defaultState().foods });
  save();
  try { renderAll(); } catch (err) { console.warn(err); }
  alert("Daten importiert.");
};

$("resetBtn").onclick = () => {
  if (!confirm("Wirklich ALLE Einträge, Ziele, eigenen Lebensmittel und den Chat-Verlauf löschen?")) return;
  state = defaultState();
  save();
  // Chat (mit Essensfotos) und Gelerntes zu Fotos gehören auch zu den Daten
  for (const k of ["kalorienzaehler-chat", "kalorienzaehler-photo-learn", "kalorienzaehler-plate"]) localStorage.removeItem(k);
  if (typeof chatMessages !== "undefined") { chatMessages = []; if (typeof renderChat === "function") renderChat(); }
  renderAll();
};

// ---------- Darstellung (Hell / Dunkel / Auto) ----------
const THEME_KEY = "kalorienzaehler-theme";
const darkQuery = matchMedia("(prefers-color-scheme: dark)");

function applyTheme(choice, animate = false) {
  const root = document.documentElement;
  if (animate) {
    root.classList.add("theme-anim");
    setTimeout(() => root.classList.remove("theme-anim"), 300);
  }
  if (choice === "light" || choice === "dark") root.dataset.theme = choice;
  else delete root.dataset.theme;
  const dark = choice === "dark" || (choice !== "light" && darkQuery.matches);
  $("themeColor").content = dark ? "#121214" : "#ffffff";
  document.querySelectorAll("[data-theme-choice]").forEach((b) =>
    b.classList.toggle("active", b.dataset.themeChoice === (choice || "auto"))
  );
}

$("themeSwitch").addEventListener("click", (e) => {
  const b = e.target.closest("[data-theme-choice]");
  if (!b) return;
  const choice = b.dataset.themeChoice;
  if (choice === "auto") localStorage.removeItem(THEME_KEY);
  else localStorage.setItem(THEME_KEY, choice);
  applyTheme(choice, true);
});
// Bei "Auto": mitwechseln, wenn das Handy zwischen hell und dunkel umschaltet
darkQuery.addEventListener("change", () => applyTheme(localStorage.getItem(THEME_KEY) || "auto"));
applyTheme(localStorage.getItem(THEME_KEY) || "auto");

// ---------- Navigation ----------
function switchTab(name, from = "") {
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === "tab-" + name));
  // beim Wischen: neue Seite von der Seite hereingleiten lassen
  const tab = $("tab-" + name);
  tab.classList.remove("slide-from-left", "slide-from-right");
  if (from) {
    void tab.offsetWidth; // Animation neu starten
    tab.classList.add("slide-from-" + from);
  }
  document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  document.body.dataset.tab = name;
  window.scrollTo(0, 0);
  if (name === "chat" && typeof openChat === "function") openChat();
  if (typeof updateDock === "function") updateDock();
}
document.querySelectorAll(".tab-btn").forEach((b) => (b.onclick = () => switchTab(b.dataset.tab)));

// ---------- Zwischen den Seiten wischen ----------
// Links/rechts wischen wechselt Heute ↔ Verlauf ↔ Lebensmittel ↔ Ziele. Die Seite folgt dabei dem Finger.
const SWIPE_TABS = ["today", "history", "foods", "settings"];
const NO_SWIPE = "input, textarea, select, .quick-chips, .wheels, .chart, .range-switch, .segmented, .ai-pick, [data-noswipe]";
let swipe = null;

$("tab-today").closest("main").addEventListener("touchstart", (e) => {
  swipe = null;
  if (e.touches.length !== 1 || !SWIPE_TABS.includes(document.body.dataset.tab)) return;
  const t = e.touches[0];
  if (t.clientX < 18 || t.clientX > innerWidth - 18) return; // Rand gehört dem System (Zurück-Geste)
  if (e.target.closest(NO_SWIPE)) return;
  swipe = { x: t.clientX, y: t.clientY, time: Date.now(), dir: "", tab: document.querySelector(".tab.active") };
}, { passive: true });

$("tab-today").closest("main").addEventListener("touchmove", (e) => {
  if (!swipe) return;
  const t = e.touches[0];
  const dx = t.clientX - swipe.x;
  const dy = t.clientY - swipe.y;
  if (!swipe.dir) {
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
    swipe.dir = Math.abs(dx) > Math.abs(dy) * 1.2 ? "h" : "v";
    if (swipe.dir === "h") swipe.tab.style.transition = "none";
  }
  if (swipe.dir !== "h") return;
  e.preventDefault(); // nicht gleichzeitig hoch/runter scrollen
  const i = SWIPE_TABS.indexOf(document.body.dataset.tab);
  const edge = (dx > 0 && i === 0) || (dx < 0 && i === SWIPE_TABS.length - 1);
  const move = dx * (edge ? 0.15 : 0.45); // am Ende gibt es nur leichten Widerstand
  swipe.tab.style.transform = `translateX(${move}px)`;
  swipe.tab.style.opacity = String(1 - Math.min(Math.abs(move) / 500, 0.35));
}, { passive: false });

function endSwipe(e) {
  if (!swipe) return;
  const s = swipe;
  swipe = null;
  if (s.dir !== "h") return;
  const t = e.changedTouches[0];
  const dx = t.clientX - s.x;
  const fast = Math.abs(dx) / Math.max(1, Date.now() - s.time) > 0.5;
  const i = SWIPE_TABS.indexOf(document.body.dataset.tab);
  const next = i + (dx < 0 ? 1 : -1);
  s.tab.style.transition = "transform .25s cubic-bezier(.32,.72,0,1), opacity .25s ease";
  s.tab.style.transform = "";
  s.tab.style.opacity = "";
  if ((Math.abs(dx) > 70 || (fast && Math.abs(dx) > 30)) && next >= 0 && next < SWIPE_TABS.length) {
    s.tab.style.transition = "";
    switchTab(SWIPE_TABS[next], dx < 0 ? "right" : "left");
  }
}
$("tab-today").closest("main").addEventListener("touchend", endSwipe);
$("tab-today").closest("main").addEventListener("touchcancel", endSwipe);

function renderAll() {
  renderToday();
  renderHistory();
  if (typeof renderWeight === "function") renderWeight(); // aus weight.js
  if (typeof renderWater === "function") renderWater(); // aus water.js
  if (typeof renderTips === "function") renderTips(); // aus smart.js
  renderFoodDb();
  renderSettings();
}

renderAll();

// Direkt einen Tab öffnen, z. B. über die Verknüpfung "Verlauf" (./#history)
const startTab = location.hash.slice(1);
if (["today", "history", "foods", "chat", "settings"].includes(startTab)) switchTab(startTab);

// ---------- PWA ----------
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js")
      .then((reg) => {
        // beim Zurückkehren in die App nach einer neuen Version schauen
        document.addEventListener("visibilitychange", () => { if (!document.hidden) reg.update().catch(() => {}); });
      })
      .catch((err) => console.warn("Service Worker:", err));
  });
  // Neue Version aktiv → einmal neu laden, damit nicht alte und neue Dateien gemischt laufen
  const hadCtrl = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadCtrl || reloaded) return;
    const reload = () => { if (!reloaded) { reloaded = true; location.reload(); } };
    if (!document.querySelector("dialog[open]")) return reload();
    // gerade etwas offen (z. B. Eintragen) → nicht dazwischenfunken, sondern beim nächsten Wechsel in den Hintergrund
    document.addEventListener("visibilitychange", () => { if (document.hidden) reload(); });
  });
}
// Browser bitten, die Daten nicht automatisch zu löschen
navigator.storage?.persist?.();
