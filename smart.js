"use strict";
// Intelligente Funktionen – laufen komplett offline, ohne echte KI:
// 1) Ziel-Rechner (Formeln + Lernen aus deinen echten Daten)
// 2) Mahlzeit per Text erkennen ("2 Spiegeleier mit Toast und ein Cappuccino")
// 3) Tages- und Wochen-Tipps nach festen Regeln

// =====================================================================
// 1) Ziel-Rechner
// =====================================================================
//
// Verbrauch = Grundumsatz × Alltagsfaktor (inkl. Verdauung) + Schritte + Sport
//   Grundumsatz: Katch-McArdle (mit Körperfett) oder Mifflin-St-Jeor (ohne)
//   Sport: MET-Werte (Netto-Verbrauch über dem Ruheumsatz)
// Liegen genug echte Daten vor (Essen + Gewicht), wird der Verbrauch daraus gelernt.

const JOB = {
  sit: { factor: 1.25, steps: 5000, label: "Sitzend" },
  stand: { factor: 1.4, steps: 8000, label: "Stehend" },
  phys: { factor: 1.6, steps: 11000, label: "Körperlich" },
};
const LOSE_PACES = [0.25, 0.5, 0.75, 1.0]; // % des Körpergewichts pro Woche
const GAIN_PACES = [150, 250, 400]; // kcal Überschuss pro Tag
const KCAL_PER_KG = 7700; // ≈ Energie in 1 kg Körperfett

// Ältere gespeicherte Profile (einfache Aktivitätsstufe) in das neue Format übersetzen
function upgradeProfile(p = {}) {
  if (p.job) return p;
  const a = p.activity || 1.375;
  const map = {
    1.2: ["sit", 0, 0], 1.375: ["sit", 2, 45], 1.55: ["sit", 4, 60], 1.725: ["stand", 5, 60], 1.9: ["phys", 5, 60],
  }[a] || ["sit", 2, 45];
  return {
    ...p, job: map[0], sessions: map[1], minutes: map[2], met: 7, steps: null, bodyFat: null,
    goalType: p.goal < 0 ? "lose" : p.goal > 0 ? "gain" : "keep",
    pace: p.goal < 0 ? (p.goal <= -500 ? 0.5 : 0.25) : p.goal > 0 ? 250 : 0.5,
  };
}

function calcGoals(p, learned = null) {
  p = upgradeProfile(p);
  const { sex, age, height, weight } = p;
  const bf = p.bodyFat >= 3 && p.bodyFat <= 60 ? p.bodyFat : null;
  const lbm = bf ? weight * (1 - bf / 100) : null;

  // Grundumsatz
  const bmr = lbm ? 370 + 21.6 * lbm : 10 * weight + 6.25 * height - 5 * age + (sex === "m" ? 5 : -161);
  const method = lbm ? "Katch-McArdle (mit Körperfett)" : "Mifflin-St-Jeor";

  // Alltag + Schritte
  const job = JOB[p.job] || JOB.sit;
  let daily = bmr * (job.factor - 1);
  if (p.steps > 0) daily += (p.steps - job.steps) * 0.0005 * weight; // ≈ 0,04 kcal pro Schritt bei 80 kg
  daily = Math.max(daily, bmr * 0.12);

  // Sport (Netto über Ruheumsatz, auf den Tag verteilt)
  const sportHoursWeek = ((p.sessions || 0) * (p.minutes || 0)) / 60;
  const sport = (sportHoursWeek * Math.max(0, (p.met || 7) - 1) * weight) / 7;

  const formulaTdee = bmr + daily + sport;

  // Gelernter Verbrauch aus echten Daten einmischen (je mehr Tage, desto stärker)
  let tdee = formulaTdee, learnedWeight = 0;
  if (learned && learned.reliable && p.useLearned !== false) {
    learnedWeight = Math.min(0.8, learned.days / 28);
    tdee = formulaTdee * (1 - learnedWeight) + learned.tdee * learnedWeight;
  }

  // Ziel: Defizit / Überschuss
  let goalType = p.goalType || "keep";
  const target = p.target > 30 ? p.target : null;
  if (target && goalType === "lose" && target >= weight) goalType = "keep";
  if (target && goalType === "gain" && target <= weight) goalType = "keep";
  let delta = 0;
  if (goalType === "lose") delta = -(((p.pace || 0.5) / 100) * weight * KCAL_PER_KG) / 7;
  if (goalType === "gain") delta = p.pace > 20 ? p.pace : 250;
  const maxDeficit = -0.25 * tdee;
  const capped = delta < maxDeficit;
  if (capped) delta = maxDeficit;

  const floor = sex === "m" ? 1500 : 1200; // absolute Untergrenze
  const rawKcal = tdee + delta;
  const kcal = Math.round(Math.max(rawKcal, floor) / 10) * 10;
  const floored = rawKcal < floor;
  const kgPerWeek = ((kcal - tdee) * 7) / KCAL_PER_KG;

  // Wann ist das Zielgewicht erreicht? (Verbrauch sinkt beim Abnehmen etwas → 10 % Puffer)
  let weeks = null;
  if (target && Math.abs(kgPerWeek) > 0.02 && Math.sign(target - weight) === Math.sign(kgPerWeek)) {
    weeks = (Math.abs(target - weight) / Math.abs(kgPerWeek)) * (goalType === "lose" ? 1.1 : 1);
  }

  // Makros
  const bmi = weight / (height / 100) ** 2;
  const refWeight = bmi > 27 ? 25 * (height / 100) ** 2 : weight;
  const trains = (p.sessions || 0) > 0;
  let proteinG;
  if (lbm) proteinG = lbm * ({ lose: 2.3, keep: 1.9, gain: 2.1 }[goalType] - (trains ? 0 : 0.3));
  else proteinG = refWeight * ({ lose: 2.0, keep: 1.6, gain: 1.8 }[goalType] - (trains ? 0 : 0.3));
  if (age >= 65) proteinG = Math.max(proteinG, 1.2 * refWeight); // im Alter mehr Eiweiß gegen Muskelabbau
  proteinG = Math.min(proteinG, (kcal * (goalType === "lose" ? 0.35 : 0.3)) / 4);
  const protein = Math.round(proteinG / 5) * 5;

  let fatG = Math.max(0.8 * refWeight, (kcal * 0.27) / 9);
  let carbsG = (kcal - protein * 4 - fatG * 9) / 4;
  if (carbsG < 100) { // genug Kohlenhydrate für Training und Gehirn: Fett bis 0,6 g/kg senken
    fatG = Math.max(0.6 * refWeight, fatG - ((100 - carbsG) * 4) / 9);
    carbsG = (kcal - protein * 4 - fatG * 9) / 4;
  }
  const fat = Math.round(fatG / 5) * 5;
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4 / 5) * 5);

  // Wasser: 35 ml/kg + Sport (≈ 0,6 l pro Stunde) + körperliche Arbeit
  const waterRaw = refWeight * 35 + (sportHoursWeek * 600) / 7 + (p.job === "phys" ? 500 : 0);
  const water = Math.min(4500, Math.max(1500, Math.round(waterRaw / 250) * 250));

  return {
    bmr: Math.round(bmr), daily: Math.round(daily), sport: Math.round(sport),
    formulaTdee: Math.round(formulaTdee), tdee: Math.round(tdee), learnedWeight,
    delta: Math.round(kcal - tdee), kcal, protein, fat, carbs, water,
    bmi, method, kgPerWeek, weeks, target, goalType, capped, floored, floor,
  };
}

// --- Verbrauch aus echten Daten lernen ---
// Durchschnittlich gegessen − (Gewichtsveränderung × 7700 kcal) = tatsächlicher Verbrauch
function learnTdee() {
  if (typeof weightEntries !== "function") return null;
  const today = toKey(new Date());
  const startKey = addDays(today, -35);
  const goal = state.goals.kcal || 2000;

  const intake = [];
  for (let i = 1; i <= 35; i++) { // heute ist noch nicht vollständig
    const k = addDays(today, -i);
    const t = totals(state.days[k] || []);
    if (t.kcal >= goal * 0.4) intake.push(t.kcal); // offensichtlich unvollständige Tage auslassen
  }
  const pts = weightEntries().filter((p) => p.k >= startKey);
  if (intake.length < 10 || pts.length < 4 || pts[pts.length - 1].t - pts[0].t < 14 * 86400000) {
    return { reliable: false, enough: false, days: intake.length, weighIns: pts.length };
  }
  const xs = pts.map((p) => p.t / 86400000), ys = pts.map((p) => p.kg);
  const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
  const slope = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0); // kg pro Tag
  const avgIntake = intake.reduce((a, b) => a + b) / intake.length;
  const tdee = avgIntake - slope * KCAL_PER_KG;
  return { reliable: true, enough: true, tdee: Math.round(tdee), avgIntake: Math.round(avgIntake), kgPerWeek: slope * 7, days: intake.length, weighIns: pts.length };
}

// --- Dialog ---
let calcSex = "f", calcJob = "sit", calcGoalType = "lose", calcLearned = null;

const numVal = (id) => {
  const v = String($(id).value).trim().replace(",", ".");
  return v === "" ? null : Number(v);
};

function readCalcForm() {
  return {
    sex: calcSex, job: calcJob, goalType: calcGoalType,
    age: numVal("calcAge"), height: numVal("calcHeight"), weight: numVal("calcWeight"),
    bodyFat: numVal("calcBodyFat"), steps: numVal("calcSteps"),
    sessions: numVal("calcSessions") || 0, minutes: numVal("calcMinutes") || 0, met: Number($("calcSport").value),
    target: numVal("calcTarget"), pace: Number($("calcPace").value),
    useLearned: $("calcAdaptive").checked,
  };
}

function fillPaceOptions(selected) {
  const w = numVal("calcWeight") || 75;
  const opts = calcGoalType === "gain"
    ? GAIN_PACES.map((v, i) => [v, `${["Langsam", "Empfohlen", "Zügig"][i]} · +${v} kcal/Tag`])
    : LOSE_PACES.map((v, i) => [v, `${["Gemütlich", "Empfohlen", "Zügig", "Sehr zügig"][i]} · −${round((v / 100) * w, 2).toLocaleString("de-AT")} kg/Wo`]);
  const cur = selected ?? Number($("calcPace").value);
  const def = calcGoalType === "gain" ? 250 : 0.5;
  $("calcPace").innerHTML = opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join("");
  $("calcPace").value = String(opts.some(([v]) => v === cur) ? cur : def);
}

function setSegment(id, attr, value) {
  $(id).querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset[attr] === value));
}

function renderCalcResult() {
  const p = readCalcForm();
  $("calcGoalFields").hidden = calcGoalType === "keep";
  const valid = p.age >= 14 && p.age <= 100 && p.height >= 120 && p.height <= 230 && p.weight >= 30 && p.weight <= 300;
  $("calcApply").disabled = !valid;

  // Hinweis zu gelernten Daten
  const L = calcLearned;
  if (L && L.enough && valid) {
    const formula = calcGoals({ ...p, useLearned: false }).formulaTdee;
    const plausible = L.tdee > formula * 0.7 && L.tdee < formula * 1.4;
    L.reliable = plausible;
    $("calcAdaptiveRow").hidden = false;
    $("calcAdaptive").disabled = !plausible;
    $("calcAdaptiveText").innerHTML = plausible
      ? `<strong>Aus deinen Daten gelernt:</strong> Du hast in ${L.days} Tagen Ø ${fmt(L.avgIntake)} kcal gegessen und ${L.kgPerWeek <= 0 ? "" : "+"}${round(L.kgPerWeek, 2).toLocaleString("de-AT")} kg/Woche verändert – dein echter Verbrauch liegt bei etwa <strong>${fmt(L.tdee)} kcal</strong> (Formel: ${fmt(formula)}). Einbeziehen`
      : `Deine Einträge passen nicht zum Gewichtsverlauf (gemessen ${fmt(L.tdee)} kcal statt ca. ${fmt(formula)}) – vermutlich fehlen Mahlzeiten. Sie werden darum nicht verwendet.`;
    if (!plausible) $("calcAdaptive").checked = false;
  } else {
    $("calcAdaptiveRow").hidden = true;
  }

  if (!valid) {
    $("calcResult").innerHTML = `<div class="calc-note" style="margin:0">Alter, Größe und Gewicht eingeben – die Werte erscheinen hier sofort.</div>`;
    return;
  }
  const r = calcGoals(p, L);
  const sign = (n) => (n > 0 ? "+" : n < 0 ? "−" : "±") + fmt(Math.abs(n));
  let eta = "";
  if (r.goalType !== "keep") {
    eta = `≈ ${r.kgPerWeek > 0 ? "+" : "−"}${round(Math.abs(r.kgPerWeek), 2).toLocaleString("de-AT")} kg pro Woche`;
    if (r.weeks) {
      const date = new Date(Date.now() + r.weeks * 7 * 86400000).toLocaleDateString("de-AT", { day: "numeric", month: "long", year: "numeric" });
      eta += ` · ${fmtKg(r.target)} ca. am <strong>${date}</strong> (${Math.round(r.weeks)} Wochen)`;
    }
  } else {
    eta = "Gewicht halten";
  }

  $("calcResult").innerHTML = `
    <div class="calc-kcal">${fmt(r.kcal)} <span>kcal pro Tag</span></div>
    <div class="calc-row">
      <div>${r.protein} g<small>Eiweiß</small></div>
      <div>${r.carbs} g<small>Kohlenh.</small></div>
      <div>${r.fat} g<small>Fett</small></div>
      <div>${fmtLiter(r.water)}<small>Wasser</small></div>
    </div>
    <div class="calc-eta">${eta}</div>
    <div class="calc-breakdown">
      <span>Grundumsatz</span><span>${fmt(r.bmr)}</span>
      <span>Alltag & Schritte</span><span>+${fmt(r.daily)}</span>
      <span>Sport</span><span>+${fmt(r.sport)}</span>
      ${r.learnedWeight ? `<span>Korrektur aus deinen Daten (${Math.round(r.learnedWeight * 100)} %)</span><span>${sign(r.tdee - r.formulaTdee)}</span>` : ""}
      <span class="total">Verbrauch</span><span class="total">${fmt(r.tdee)}</span>
      <span>${r.delta < 0 ? "Defizit" : r.delta > 0 ? "Überschuss" : "Ausgleich"}</span><span>${sign(r.delta)}</span>
    </div>
    <div class="calc-note">
      ${r.capped ? "Das Tempo wurde auf höchstens 25 % Defizit begrenzt. " : ""}${r.floored ? `Weniger als ${r.floor} kcal werden nicht empfohlen. ` : ""}
      Grundumsatz nach ${r.method} · BMI ${round(r.bmi, 1).toLocaleString("de-AT")}.
      Richtwerte – bei Krankheit, Schwangerschaft oder Essstörung bitte ärztlich abklären.
    </div>`;
}

function openCalc() {
  const p = upgradeProfile(state.profile || {});
  const latest = typeof weightEntries === "function" ? weightEntries().pop() : null;
  const kg = (v) => (v == null ? "" : String(v).replace(".", ","));
  calcSex = p.sex || "f";
  calcJob = p.job || "sit";
  calcGoalType = p.goalType || "lose";
  $("calcAge").value = p.age ?? "";
  $("calcHeight").value = p.height ?? "";
  $("calcWeight").value = kg(latest ? latest.kg : p.weight);
  $("calcBodyFat").value = kg(p.bodyFat);
  $("calcSteps").value = p.steps ?? "";
  $("calcSessions").value = p.sessions ?? 0;
  $("calcMinutes").value = p.minutes || 60;
  $("calcSport").value = String(p.met || 7);
  $("calcTarget").value = kg(state.goals.weight ?? p.target);
  $("calcAdaptive").checked = p.useLearned !== false;
  setSegment("calcSex", "sex", calcSex);
  setSegment("calcJob", "job", calcJob);
  setSegment("calcGoalType", "goal", calcGoalType);
  fillPaceOptions(p.pace);
  calcLearned = learnTdee();
  renderCalcResult();
  $("calcDialog").returnValue = "";
  $("calcDialog").showModal();
}

$("openCalc").addEventListener("click", openCalc);
$("calcSex").addEventListener("click", (e) => {
  const b = e.target.closest("[data-sex]");
  if (!b) return;
  calcSex = b.dataset.sex; setSegment("calcSex", "sex", calcSex); renderCalcResult();
});
$("calcJob").addEventListener("click", (e) => {
  const b = e.target.closest("[data-job]");
  if (!b) return;
  calcJob = b.dataset.job; setSegment("calcJob", "job", calcJob); renderCalcResult();
});
$("calcGoalType").addEventListener("click", (e) => {
  const b = e.target.closest("[data-goal]");
  if (!b) return;
  calcGoalType = b.dataset.goal; setSegment("calcGoalType", "goal", calcGoalType);
  fillPaceOptions(null); renderCalcResult();
});
$("calcForm").addEventListener("input", (e) => {
  if (e.target.id === "calcWeight") fillPaceOptions(null);
  renderCalcResult();
});
$("calcForm").addEventListener("change", renderCalcResult);

$("calcDialog").addEventListener("close", () => {
  if ($("calcDialog").returnValue !== "ok") return;
  const p = readCalcForm();
  const r = calcGoals(p, calcLearned);
  state.profile = p;
  state.goals = {
    ...state.goals, kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat, water: r.water,
    weight: r.goalType !== "keep" && r.target ? round(r.target, 1) : state.goals.weight ?? null,
  };
  save();
  renderAll();
  $("goalSaved").textContent = "Neue Ziele übernommen";
  $("goalSaved").hidden = false;
  setTimeout(() => {
    $("goalSaved").hidden = true;
    $("goalSaved").textContent = "Gespeichert";
  }, 2500);
});

// =====================================================================
// 2) Mahlzeit per Text
// =====================================================================

const NUM_WORDS = {
  ein: 1, eine: 1, einen: 1, einem: 1, einer: 1, eins: 1,
  zwei: 2, drei: 3, vier: 4, funf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10,
  halb: 0.5, halbe: 0.5, halben: 0.5, halber: 0.5, halbes: 0.5,
  paar: 2, anderthalb: 1.5, eineinhalb: 1.5,
};

// Hohlmaße (Tasse, Glas, Schüssel) passen nur zu Getränken und leichten Speisen –
// bei dichten Lebensmitteln wie Haferflocken oder Nüssen gilt stattdessen die übliche Portion
const byVolume = (ml) => (n, f) => n * (f.kcal > 250 ? f.portion : ml);

// Einheit → Gramm (f = Lebensmittel aus der Datenbank, n = Anzahl)
const UNITS = [
  [["g", "gr", "gramm"], (n) => n],
  [["dag", "dkg"], (n) => n * 10], // österreichisch: 10 dag = 100 g
  [["kg", "kilo"], (n) => n * 1000],
  [["ml"], (n) => n],
  [["cl"], (n) => n * 10],
  [["l", "liter"], (n) => n * 1000],
  [["stuck", "stk", "stueck"], (n, f) => n * pieceGrams(f)],
  [["seidl", "seiterl"], (n) => n * 300],
  [["krugerl"], (n) => n * 500],
  [["pfiff"], (n) => n * 200],
  // "ein Viertel Wein" = 250 ml, aber "drei viertel Pizza" = ¾ Portion
  [["viertel", "vierterl"], (n, f) => (isDrinkName(f.name) ? n * 250 : n * f.portion * 0.25)],
  [["achtel", "achterl"], (n, f) => (isDrinkName(f.name) ? n * 125 : n * f.portion * 0.125)],
  [["scheibe", "scheiben", "scheibchen"], (n, f) => n * (f.portion <= 60 ? f.portion : 40)],
  [["portion", "portionen", "teller"], (n, f) => n * f.portion],
  [["tasse", "tassen"], byVolume(200)],
  [["glas", "glaser", "glasl"], byVolume(250)],
  [["becher"], (n, f) => n * (f.portion >= 100 && f.portion <= 250 ? f.portion : 150)],
  [["el", "essloffel"], (n) => n * 15],
  [["tl", "teeloffel"], (n) => n * 5],
  [["handvoll"], (n) => n * 30],
  [["schussel", "schale", "bowl"], byVolume(250)],
  [["dose", "dosen"], (n, f) => n * (f.portion >= 200 ? f.portion : 150)],
  [["flasche", "flaschen"], (n, f) => n * (f.portion >= 330 ? f.portion : 500)],
  [["packung", "packchen", "pkg", "pck", "riegel", "kugel", "kugeln"], (n, f) => n * f.portion],
];
const UNIT_MAP = new Map(UNITS.flatMap(([names, fn]) => names.map((n) => [n, fn])));

// Größenangaben verändern die Portion (nur wenn keine genaue Menge wie "200 g" dasteht)
const SIZE_WORDS = {
  gross: 1.3, grosse: 1.3, grosser: 1.3, grosses: 1.3, grossen: 1.3,
  klein: 0.7, kleine: 0.7, kleiner: 0.7, kleines: 0.7, kleinen: 0.7,
  riesig: 1.6, riesige: 1.6, riesiger: 1.6, riesiges: 1.6, xxl: 1.8, xl: 1.5,
  mini: 0.5, doppelt: 2, doppelte: 2, doppelter: 2, doppeltes: 2,
  ordentlich: 1.2, ordentliche: 1.2, ordentlichen: 1.2,
};
const EXACT_UNITS = new Set(["g", "gr", "gramm", "dag", "dkg", "kg", "kilo", "ml", "cl", "l", "liter"]);

// Stückgewicht für Lebensmittel, deren Standardportion aus mehreren Stück besteht
// ("6 Chicken Nuggets" = 6 × 18 g, nicht 6 Portionen)
const PIECE_G = [
  [/nugget/, 18], [/fischstabchen/, 28], [/cevapcici/, 35], [/sushi|maki|nigiri/, 30], [/gummibar/, 2.5],
  [/^mandel/, 1.2], [/^haselnu/, 1], [/^walnu/, 5], [/^erdnuss(e|kerne)?$/, 0.8], [/^erdbeer/, 15], [/weintraub/, 5],
  [/^kirsch/, 8], [/^himbeer/, 4], [/^heidelbeer/, 1], [/cherrytomat|cocktailtomat/, 15], [/^oliven/, 4],
  [/dattel/, 8], [/^chips/, 2], [/schokokeks/, 12], [/^kekse|butterkeks/, 8], [/praline/, 12],
  [/frankfurter|wiener wurst|wurstchen|cocktailw/, 50], [/^radieschen/, 10], [/^champignon/, 15],
];
function pieceGrams(f) {
  const n = normalize(f.name || "");
  const hit = PIECE_G.find(([re]) => re.test(n));
  return hit && hit[1] < f.portion ? hit[1] : f.portion;
}
const HOT_DRINK = /kaffee|tee\b|espresso|kakao|cappuccino|melange|latte|verlangerter|mokka/;

const STOP_WORDS = new Set(
  "frisch frische frischer x etwas bisschen wenig viel viele normal normale mittel mittlere mittlerer mittleres der die das dem den des vom von zum zur noch so ca circa etwa ungefahr selbstgemacht selbstgemachte lecker leckere leckeren heute morgens mittags abends gegessen getrunken hatte habe ich und mit".split(" ")
);

// Häufige Kurzformen auf eindeutige Datenbank-Einträge abbilden
const SYNONYMS = {
  ei: "ei gekocht", eier: "ei gekocht", "gekochtes ei": "ei gekocht", "gekochte eier": "ei gekocht",
  toast: "toastbrot", brot: "mischbrot", "scheibe brot": "mischbrot", brotchen: "semmel",
  kaffee: "kaffee schwarz", milch: "milch 3 5", joghurt: "joghurt natur 3 5", jogurt: "joghurt natur 3 5",
  reis: "reis gekocht", nudeln: "nudeln gekocht", pasta: "nudeln gekocht", spaghetti: "nudeln gekocht",
  kartoffeln: "kartoffeln erdapfel gekocht", erdapfel: "kartoffeln erdapfel gekocht",
  huhn: "huhnerbrust", hahnchen: "huhnerbrust", hendl: "huhnerbrust", hahnchenbrust: "huhnerbrust",
  pizza: "pizza margherita", schnitzel: "wiener schnitzel", kase: "gouda", wurst: "extrawurst",
  apfelschorle: "apfelsaft gespritzt", saft: "orangensaft", wein: "rotwein", tee: "tee ungesusst",
  quark: "magerquark", topfen: "topfen 20", lachs: "lachs", thunfisch: "thunfisch wasser",
  burger: "burger fast food", pommes: "pommes frites", eis: "speiseeis", schoko: "vollmilchschokolade",
  schokolade: "vollmilchschokolade", nusse: "studentenfutter", banane: "banane", apfel: "apfel",
  // allgemeine Oberbegriffe → das übliche Gericht (sonst gewinnt z. B. "Germknödel" bei "Knödel")
  knodel: "semmelknodel", knodl: "semmelknodel", kuchen: "marmorkuchen", torte: "sachertorte",
  strudel: "apfelstrudel", salat: "gemischter salat", beilagensalat: "gemischter salat",
  wurstel: "frankfurter", wurstl: "frankfurter", wurstchen: "frankfurter", seidl: "bier", krugerl: "bier",
};

// Umlaute/ß vereinfachen, Zahlen und Dezimalpunkt behalten
function prep(s) {
  return s
    .toLowerCase()
    .replace(/½/g, " 0.5 ").replace(/¼/g, " 0.25 ").replace(/¾/g, " 0.75 ")
    .replace(/ß/g, "ss")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/(\d)\s*\/\s*(\d)/g, (_, a, b) => " " + Number(a) / Number(b) + " ")
    .replace(/(\d),(\d)/g, "$1.$2")
    // Bereiche als Mittelwert: "2-3 Eier", "2 bis 3 Semmeln"
    .replace(/(\d+(?:\.\d+)?)\s*(?:-|–|bis)\s*(\d+(?:\.\d+)?)/g, (_, a, b) => " " + (Number(a) + Number(b)) / 2 + " ")
    .replace(/(\d)\s*[x×*](?=\s|$)/g, "$1") // "2x Toast"
    .replace(/(\d)([a-z])/g, "$1 $2")
    // "Milch 3,5%" / "Topfen 20%": die Zahl gehört zum Namen, ist keine Anzahl
    .replace(/(\d+)(?:\.(\d+))?\s*%/g, (_, a, b) => " pct" + a + (b ? "d" + b : "") + " ")
    .replace(/\d+(?:\.\d+)?\s*(?:cm|zentimeter)\b/g, " ") // "Pizza 30cm"
    .replace(/(?<!\d)\.|\.(?!\d)/g, " ") // Punkt nur als Dezimalpunkt behalten ("Stk.", "ca.", Satzende)
    .replace(/[^a-z0-9.\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Bester Treffer in der Datenbank → { food, good } oder null.
// good = sicherer Treffer (höchstens ein Tippfehler); sonst wird zusätzlich im Internet gesucht.
function findFood(query) {
  query = query.trim();
  if (!query) return null;
  const q = SYNONYMS[query] || query;
  const variants = [q];
  // einfache Mehrzahl-Formen abschneiden: "spiegeleier" → "spiegelei", "tomaten" → "tomate"
  for (const end of ["eier", "en", "er", "n", "e", "s"]) {
    if (q.length > end.length + 2 && q.endsWith(end)) variants.push(end === "eier" ? q.slice(0, -2) : q.slice(0, -end.length));
  }
  let best = null;
  for (const [vi, v] of variants.entries()) {
    const words = v.split(" ");
    for (const f of state.foods) {
      const s = matchScore(v, f.name);
      if (s === Infinity) continue;
      const nameWords = normalize(f.name).split(" ");
      // ganzes Wort (0) vor Wortanfang (1) vor Treffer mitten in einem zusammengesetzten Wort (3)
      const wordFit = (w) => (nameWords.includes(w) ? 0 : nameWords.some((nw) => nw.startsWith(w) && w.length >= nw.length * 0.6) ? 1 : 3);
      const exact = Math.max(...words.map(wordFit));
      const score = s * 3 + exact * 4 + vi * 2 + f.name.length / 100;
      if (!best || score < best.score) best = { food: f, score, s, exact };
    }
    if (best && best.score < 5) break; // guter Treffer gefunden
  }
  // nur Teil eines längeren Worts ("Gemüse" in "Gemüsesuppe") → unsicher, lieber recherchieren
  return best ? { food: best.food, good: best.s <= 3 && best.exact <= 1 } : null;
}

// Nur die Wörter behalten, die das Lebensmittel beschreiben ("2 große Spiegeleier" → "Spiegeleier")
function cleanLabel(raw) {
  const ignore = (t) => /^\d+(\.\d+)?$/.test(t) || NUM_WORDS[t] !== undefined || UNIT_MAP.has(t) || SIZE_WORDS[t] || STOP_WORDS.has(t);
  const words = raw.trim().split(/\s+/).filter((w) => prep(w).split(" ").filter(Boolean).some((t) => !ignore(t)));
  return capitalize(words.join(" ").replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ""));
}

// Menge in Gramm aus Anzahl, Einheit und Größe.
// per1 = Gramm für eine Portion/ein Stück, damit man die Anzahl später mit − / + ändern kann.
function setItemFood(it, food, src) {
  it.food = food;
  it.src = src;
  it.status = "ok";
  if (EXACT_UNITS.has(it.unitName)) {
    // "200 g Nudeln", "0,5 l Bier": genau diese Menge = 1 Portion
    it.grams = Math.max(1, Math.round(it.unitFn(it.count, food)));
    it.per1 = it.grams;
    it.count = 1;
    it.unit = "Portion";
    return;
  }
  let size = it.size;
  let base = it.unitFn ? it.unitFn(1, food) : it.given ? pieceGrams(food) : food.portion; // "6 Nuggets" = 6 Stück
  // Bier: "großes" = Krügerl (0,5 l), "kleines" = Seidl (0,3 l) – nicht Faktor 1,3 bzw. 0,7
  if (!it.unitFn && size !== 1 && /^bier\b/.test(normalize(food.name))) { base = size > 1 ? 500 : 300; size = 1; }
  const per1 = base * size; // "großer Döner", "kleines Bier"
  it.per1 = Math.max(1, per1);
  it.grams = Math.max(1, Math.round(it.count * it.per1));
  it.unit = it.unitName ? capitalize(it.unitName) : "Portion";
}

// Ergebnis der KI-Recherche übernehmen
function setAiFood(it, x) {
  const count = x.count || 1;
  it.food = {
    name: x.name || it.label, kcal: round(x.kcal), protein: round(x.protein, 1), carbs: round(x.carbs, 1), fat: round(x.fat, 1),
    portion: Math.max(1, Math.round(x.grams / count)),
    ...(x.blsCode ? { bls: x.blsCode } : {}),
  };
  it.src = ["usda", "bls", "own"].includes(x.source) ? x.source : "ai";
  it.status = "ok";
  // "200 g Kaiserschmarrn": 200 g = 1 Portion, damit − / + sinnvoll in halben Portionen ändern
  const exact = /^(g|gr|gramm|ml|l|liter|kg|cl|dag)$/i.test(String(x.unit || "").trim());
  it.count = exact ? 1 : count;
  it.unit = exact ? "Portion" : x.unit || "Portion";
  it.per1 = Math.max(1, x.grams / it.count);
  it.grams = Math.max(1, Math.round(x.grams));
}

// Ein Stück Text → Eintrag { label, count, unitFn, size, food?, grams, status }
function parseSegment(raw) {
  const tokens = prep(raw).split(" ").filter(Boolean);
  let count = null, unitFn = null, unitName = null, size = 1;
  const rest = [];
  for (const t of tokens) {
    const pct = /^pct(\d+)(?:d(\d+))?$/.exec(t);
    if (pct) { rest.push(...pct.slice(1).filter(Boolean)); continue; } // "3,5 %" → "3 5" wie im Datenbank-Namen
    if (count === null && /^\d+(\.\d+)?$/.test(t)) { count = Number(t); continue; }
    if (count === null && NUM_WORDS[t] !== undefined) { count = NUM_WORDS[t]; continue; }
    if (!unitFn && UNIT_MAP.has(t) && (count !== null || rest.length === 0)) { unitFn = UNIT_MAP.get(t); unitName = t; continue; }
    if (NUM_WORDS[t] !== undefined && count !== null) { count *= NUM_WORDS[t]; continue; } // "ein halbes"
    if (SIZE_WORDS[t]) { size *= SIZE_WORDS[t]; continue; }
    if (STOP_WORDS.has(t)) continue;
    rest.push(t);
  }
  if (!rest.length && /^(seidl|seiterl|krugerl|pfiff)$/.test(unitName)) rest.push("bier"); // "ein Krügerl"
  const query = rest.join(" ");
  if (!query) return null;
  const it = { raw: raw.trim(), label: cleanLabel(raw) || capitalize(query), query, count: count ?? 1, unitFn, unitName, size, given: count !== null && !unitFn, grams: 0, status: "pending" };
  const hit = findFood(query);
  if (hit && hit.good) setItemFood(it, hit.food, "db");
  else it.fallback = hit ? hit.food : null; // unsicherer Treffer – nur falls das Internet nichts findet
  return it;
}

function parseMealText(text) {
  const items = [];
  // erst grob an Kommas, "und", "dazu", "+" usw. trennen
  text = text.replace(/(\d),(\d)/g, "$1.$2"); // Dezimalkomma ("1,5 l") nicht als Trenner behandeln
  // Punkt am Satzende trennt wie ein Komma ("2 Eier. 1 Toast"), Abkürzungen ("Stk.", "ca.", "gr.") nicht
  text = text.replace(/(\S+)\.(?=\s|$)/g, (m, w) => (/^(stk|gr|ca|pkg|pck|el|tl|bzw|zb|z\.b|u|evtl|ggf|kl)$/i.test(w) ? m : w + ","));
  const parts = text.split(/[,;\n+]|\s(?:und|dazu|sowie|plus|&)\s/i).map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    // "Brot mit Butter" → zwei Lebensmittel, außer "Kaffee mit Milch" steht so in der Datenbank
    const whole = parseSegment(part);
    if (/\smit\s/i.test(part) && !(whole && whole.food && /\bmit\b/i.test(whole.food.name))) {
      const subs = part.split(/\smit\s/i).map(parseSegment).filter(Boolean);
      // "Tee mit Milch", "Kaffee mit Hafermilch": nur ein Schuss Milch bzw. ein Löffel Zucker, keine ganze Portion
      const hot = subs[0] && HOT_DRINK.test(normalize(subs[0].food?.name || subs[0].query));
      for (const [i, r] of subs.entries()) {
        if (hot && i > 0 && !r.given && !r.unitFn) {
          const q = normalize(r.query);
          const g = /milch|obers|sahne|drink|schlag/.test(q) ? 40 : /zucker|honig|sirup|sussstoff/.test(q) ? 5 : 0;
          if (g) {
            r.count = g; r.unitFn = UNIT_MAP.get("g"); r.unitName = "g"; r.raw = g + " g " + r.raw;
            if (r.food) setItemFood(r, r.food, r.src);
          }
        }
        items.push(r);
      }
    } else if (whole) {
      items.push(whole);
    }
  }
  return items;
}

// Sieht die Eingabe wie eine Mahlzeit aus ("1 Zimtschnecke, 1 Spiegelei") statt wie ein Suchbegriff?
function looksLikeMeal(text) {
  const s = text.replace(/(\d),(\d)/g, "$1.$2").trim();
  if (!s) return false;
  return (
    /[,;+\n]/.test(s) ||
    /\s(und|mit|dazu|sowie|plus)\s/i.test(s) ||
    /^(\d|½|¼|¾|(ein|eine|einen|eins|zwei|drei|vier|fünf|sechs|halbe?[rsn]?|paar|doppelte?[rsn]?)\s)/i.test(s)
  );
}

// ---------- Mahlzeit direkt im Hinzufügen-Dialog ----------
// Eingabe → Datenbank, sonst KI (wenn eingerichtet) bzw. Internet → Liste mit Portionen, die man noch anpassen kann.
let mealItems = [];
let mealSeq = 0;
let mealTimer = null;
let mealForced = false; // "Recherchieren" wurde angetippt → auch einzelne Begriffe recherchieren

const isMealMode = () => !$("parseBox").hidden;

function setMealMode(on) {
  $("parseBox").hidden = !on;
  $("addSuggestions").hidden = on;
  $("addDetails").hidden = on;
  $("addDetails").disabled = on; // Pflichtfelder (Name, kcal) im Mahlzeit-Modus nicht prüfen
  if (!on) {
    mealItems = []; mealSeq++; mealForced = false; clearTimeout(mealTimer); $("addConfirm").disabled = false;
    $("photoPreview").hidden = true;
    $("photoPreview").removeAttribute("src");
    clearPhotoQuestions();
  }
}

const isWaterFood = (f) => /wasser/i.test(f.name) && f.kcal < 5;
const fmtCount = (n) => round(n, 2).toLocaleString("de-AT");
const unitText = (it) => {
  const u = it.unit || "Portion";
  return `${fmtCount(it.count)} ${u === "Portion" && it.count !== 1 ? "Portionen" : u}`;
};
const SRC_BADGE = {
  web: (f) => `<span class="src web" title="Durchschnitt aus ${f.sources || "mehreren"} Produkten (Open Food Facts)">Internet</span>`,
  ai: () => `<span class="src ai" title="Von der KI recherchiert – Schätzwert">KI</span>`,
  own: () => `<span class="src own" title="Dein eigenes Gericht – deine genauen Werte, Menge von der KI">Deins</span>`,
  bls: () => `<span class="src bls" title="Nährwerte aus dem Bundeslebensmittelschlüssel (deutsche Nährwertdatenbank, Max Rubner-Institut), Menge von der KI">BLS</span>`,
  usda: () => `<span class="src usda" title="Nährwerte aus der USDA-Datenbank (Labormessung), Menge von der KI">USDA</span>`,
};

function itemSub(it) {
  if (isWaterFood(it.food)) return "→ Wasser-Tracker";
  const f = it.grams / 100;
  return `${fmt(it.food.kcal * f)} kcal · E ${fmtCount(round(it.food.protein * f, 1))} · K ${fmtCount(round(it.food.carbs * f, 1))} · F ${fmtCount(round(it.food.fat * f, 1))} g`;
}

function mealRow(it, idx) {
  if (it.removed && it.waiting && it.status === "ok") {
    return `<li class="meal-item waiting" data-row="${idx}"><div class="item-main">
      <div class="item-name">${escapeHtml(it.food.name)}</div>
      <div class="item-sub">Am Rand gesehen – zählt nicht mit (${fmt((it.food.kcal * it.grams) / 100)} kcal)</div></div>
      <button type="button" class="chip" data-unwait="${idx}">Zählt doch</button>
      <button type="button" class="del-btn" data-remove="${idx}" aria-label="Entfernen">✕</button></li>`;
  }
  if (it.removed) return "";
  const del = `<button type="button" class="del-btn" data-remove="${idx}" aria-label="Entfernen">✕</button>`;
  if (it.status === "pending" || it.status === "loading") {
    return `<li class="loading" data-row="${idx}"><div class="item-main"><div class="item-name">${escapeHtml(it.label)}</div>
      <div class="item-sub">${escapeHtml(it.loadingText || "Wird recherchiert …")}</div></div>${del}</li>`;
  }
  if (it.status !== "ok") {
    const why = it.msg ? escapeHtml(it.msg)
      : it.researched ? "Auch im Internet nichts gefunden – genauer beschreiben oder einzeln eintragen"
      : "Nicht in der Datenbank – tippe auf „Hinzufügen“, dann recherchiert die KI die Nährwerte";
    return `<li class="miss" data-row="${idx}"><div class="item-main"><div class="item-name">„${escapeHtml(it.label)}“</div>
      <div class="item-sub">${why}</div></div>${del}</li>`;
  }
  const name = it.src === "db" ? escapeHtml(it.food.name) : escapeHtml(["ai", "usda", "bls", "own"].includes(it.src) ? it.food.name : it.label) + " " + SRC_BADGE[it.src](it.food);
  return `<li class="meal-item" data-row="${idx}">
    <div class="item-main"><div class="item-name">${name}</div><div class="item-sub" data-sub>${itemSub(it)}</div></div>
    ${del}
    <div class="portion-row">
      <div class="stepper">
        <button type="button" data-step="-1" data-idx="${idx}" aria-label="Weniger">−</button>
        <span data-count>${escapeHtml(unitText(it))}</span>
        <button type="button" data-step="1" data-idx="${idx}" aria-label="Mehr">+</button>
      </div>
      <label class="grams-label"><input class="input grams" data-idx="${idx}" type="number" inputmode="numeric" min="1" value="${it.grams}" aria-label="Menge in g" /> g</label>
    </div>
  </li>`;
}

function renderMealList() {
  $("parseList").innerHTML = mealItems.map(mealRow).join("") ||
    `<li class="empty">Beschreibe, was du gegessen hast – z. B. „1 Zimtschnecke, 1 Spiegelei“.</li>`;
  updateMealSum();
}

// Nur eine Zeile neu zeichnen, damit ein gerade bearbeitetes Mengenfeld den Fokus behält
function updateMealRow(idx) {
  const li = $("parseList").querySelector(`[data-row="${idx}"]`);
  if (li) li.outerHTML = mealRow(mealItems[idx], idx);
  updateMealSum();
}

function updateMealSum() {
  const active = mealItems.filter((i) => !i.removed);
  const ok = active.filter((i) => i.status === "ok");
  const foods = ok.filter((i) => !isWaterFood(i.food)).length;
  const loading = active.some((i) => i.status === "pending" || i.status === "loading");
  const kcal = ok.reduce((s, i) => s + (i.food.kcal * i.grams) / 100, 0);
  const anyAi = ok.some((i) => i.src === "ai" && !i.webResearched);
  const todo = active.filter(canResearch).length;
  $("parseSum").textContent = ok.length
    ? `${foods} Lebensmittel · ${fmt(kcal)} kcal${loading ? " · recherchiere noch …" : ""}${anyAi && !loading ? " · KI-Werte sind Schätzungen" : ""}${todo && !loading ? (window.aiChat?.isOn() ? ` · ${todo} weitere${todo === 1 ? "s" : ""} wird beim Hinzufügen recherchiert` : ` · ${todo} nicht gefunden`) : ""}`
    : loading ? "Recherchiere …" : "";
  // ohne KI kann beim Hinzufügen nichts recherchiert werden → Hinweis weglassen
  $("addConfirm").disabled = loading || (ok.length === 0 && todo === 0);
}

// Nicht gefunden → beim Tippen auf "Hinzufügen" genau im Internet recherchieren lassen
const canResearch = (it) => !it.removed && (it.status === "missing" || it.status === "offline") && !it.researched && !it.msg;

// Im Internet (Open Food Facts) nachschlagen
function researchWeb(items, seq) {
  for (const it of items) {
    const idx = mealItems.indexOf(it);
    it.status = "loading";
    it.loadingText = "Suche im Internet …";
    updateMealRow(idx);
    lookupOnline(it.label)
      .then((f) => {
        if (seq !== mealSeq) return;
        if (f) setItemFood(it, f, "web");
        else if (it.fallback) setItemFood(it, it.fallback, "db");
        else it.status = "missing";
      })
      .catch(() => {
        if (seq !== mealSeq) return;
        if (it.fallback) setItemFood(it, it.fallback, "db");
        else it.status = "offline";
      })
      .finally(() => { if (seq === mealSeq) updateMealRow(idx); });
  }
}

// Mit der eingestellten KI recherchieren (eine Anfrage für alle offenen Punkte); klappt das nicht → Internet
const aiCache = new Map(); // gleiche Zeile nicht nochmal recherchieren (z. B. beim Weitertippen)
const cacheKey = (it) => prep(it.raw);

async function researchAi(items, seq) {
  items = items.filter((it) => {
    const x = aiCache.get(cacheKey(it));
    if (x) setAiFood(it, x);
    return !x;
  });
  if (!items.length) return renderMealList();
  const label = window.aiChat.label();
  items.forEach((it) => { it.status = "loading"; it.loadingText = `${label} recherchiert …`; });
  renderMealList();
  const res = await window.aiChat.estimate(items.map((it) => it.raw), (msg) => {
    if (seq !== mealSeq) return;
    items.forEach((it) => { it.loadingText = msg; });
    renderMealList();
  });
  if (seq !== mealSeq) return;
  const rest = [];
  items.forEach((it, i) => {
    const x = res.items[i];
    if (x && x.grams > 0 && (x.kcal > 0 || /wasser|tee|kaffee/i.test(x.name + it.raw))) { setAiFood(it, x); aiCache.set(cacheKey(it), x); }
    else rest.push(it);
  });
  renderMealList();
  if (rest.length) researchWeb(rest, seq);
}

const isPhotoItem = (it) => it.photoBase || it.qExtra != null;
const hasPhotoItems = () => mealItems.some(isPhotoItem);

function updateMeal(text) {
  const seq = ++mealSeq;
  // Foto-Ergebnis bleibt stehen – Getipptes kommt dazu ("… und 1 Cola")
  const keep = mealItems.filter(isPhotoItem);
  // schon fertige Text-Posten wiederverwenden: Anpassungen bleiben, nichts wird doppelt recherchiert
  const prev = new Map(mealItems.filter((it) => !isPhotoItem(it) && it.status === "ok" && it.raw).map((it) => [cacheKey(it), it]));
  // einzelne angefangene Buchstaben ("u" für "und …") nicht gleich recherchieren
  const parsed = parseMealText(text).filter((it) => it.status === "ok" || it.query.length >= 3).map((it) => prev.get(cacheKey(it)) || it);
  if (parsed.length === 1 && parsed[0].status === "pending" && mealForced && !keep.length) parsed[0].raw = text.trim();
  mealItems = [...keep, ...parsed];
  const open = parsed.filter((it) => it.status === "pending");
  renderMealList();
  if (!open.length) return;
  if (window.aiChat?.isOn()) researchAi(open, seq);
  else researchWeb(open, seq);
}

// Recherche ausdrücklich starten (z. B. "„Kaiserschmarrn“ recherchieren" angetippt)
function startResearch(text) {
  mealForced = true;
  handleMealInput(text, true);
}

// Wird vom Suchfeld aufgerufen; true = Eingabe wird hier (recherchiert) verarbeitet
function handleMealInput(text, now = false) {
  const term = text.trim();
  if (!term) mealForced = false;
  const meal = looksLikeMeal(text) || (mealForced && term.length >= 2) || (term.length >= 3 && !searchFoods(term).length && !(typeof blsSearch === "function" && blsSearch(term, 1).length));
  if (isMealMode() && hasPhotoItems()) {
    // Foto-Liste nicht wegwerfen: leeres Feld → nur die Foto-Posten, sonst Getipptes dazu
    clearTimeout(mealTimer);
    if (!term) { mealSeq++; mealItems = mealItems.filter(isPhotoItem); renderMealList(); return true; }
    $("addConfirm").disabled = true;
    if (now) updateMeal(text);
    else mealTimer = setTimeout(() => updateMeal(text), window.aiChat?.isOn() ? 900 : 500);
    return true;
  }
  if (!meal) {
    if (isMealMode()) setMealMode(false);
    return false;
  }
  if (!isMealMode()) { const f = mealForced; setMealMode(true); mealForced = f; mealItems = []; renderMealList(); }
  $("addConfirm").disabled = true;
  clearTimeout(mealTimer);
  if (now) updateMeal(text);
  else mealTimer = setTimeout(() => updateMeal(text), window.aiChat?.isOn() ? 900 : 500); // erst, wenn kurz nicht getippt wird
  return true;
}

function refreshItem(li, it) {
  li.querySelector("[data-sub]").textContent = isWaterFood(it.food) ? "→ Wasser-Tracker" : itemSub(it);
  li.querySelector("[data-count]").textContent = unitText(it);
  updateMealSum();
}

// Gramm direkt ändern → Anzahl rechnet mit
$("parseList").addEventListener("input", (e) => {
  const inp = e.target.closest("input[data-idx]");
  if (!inp) return;
  const it = mealItems[Number(inp.dataset.idx)];
  it.grams = Math.max(1, Number(inp.value) || 1);
  it.count = round(it.grams / it.per1, 2);
  it.touched = it.touched === "scale" ? "scale" : "hand";
  resetScale();
  refreshItem(inp.closest("li"), it);
});

$("parseList").addEventListener("click", (e) => {
  const step = e.target.closest("[data-step]");
  if (step) {
    // Portionen in halben Schritten: 0,5 · 1 · 1,5 · 2 …
    const it = mealItems[Number(step.dataset.idx)];
    const dir = Number(step.dataset.step);
    let next = dir > 0 ? Math.floor(it.count * 2 + 1e-9) / 2 + 0.5 : Math.ceil(it.count * 2 - 1e-9) / 2 - 0.5;
    if (dir < 0 && next < 0.5) next = Math.max(0.05, round(it.count / 2, 3)); // kleine Mengen halbieren statt erhöhen
    it.count = next;
    it.grams = Math.max(1, Math.round(it.count * it.per1));
    it.touched = it.touched || "count";
    resetScale();
    const li = step.closest("li");
    li.querySelector("input.grams").value = it.grams;
    refreshItem(li, it);
    return;
  }
  const un = e.target.closest("[data-unwait]");
  if (un) {
    // Posten am Rand gehört doch dazu (z. B. die Butterportion) → mit der Menge der KI zählen
    const it = mealItems[Number(un.dataset.unwait)];
    it.removed = it.waiting = false;
    return renderMealList();
  }
  const b = e.target.closest("[data-remove]");
  if (!b) return;
  const gone = mealItems[Number(b.dataset.remove)];
  gone.removed = true;
  gone.waiting = false;
  b.closest("li").remove();
  updateMealSum();
});

// ---------- Wartescreen: KI sucht Unbekanntes im Internet ----------
let researchSeq = 0;
let researchTicker = null;
let researchedNames = null; // für die Meldung nach dem Eintragen

function showResearch({ title, names, status, actions = "", done = false }) {
  const o = $("researchOverlay");
  $("addDialog").scrollTop = 0;
  $("addDialog").classList.add("researching");
  o.hidden = false;
  o.classList.toggle("done", done);
  if (title !== undefined) $("researchTitle").textContent = title;
  if (names !== undefined) $("researchNames").textContent = names;
  if (status !== undefined) $("researchStatus").textContent = status;
  $("researchActions").innerHTML = actions;
}

function hideResearch() {
  clearInterval(researchTicker);
  $("researchOverlay").hidden = true;
  $("addDialog").classList.remove("researching");
}

async function deepResearch(items) {
  const seq = ++researchSeq;
  const mseq = mealSeq;
  const label = window.aiChat?.label() || "Die KI";
  const names = items.map((it) => it.label).join(", ");
  showResearch({
    title: `${label} sucht im Internet …`,
    names,
    status: "Suche Rezepte und Nährwertangaben …",
    actions: `<button type="button" class="btn secondary" data-research-cancel>Abbrechen</button>`,
  });
  const steps = ["Suche Rezepte und Nährwertangaben …", "Vergleiche mehrere Quellen …", "Rechne die Zutaten zusammen …", "Bestimme eine typische Portion …", "Gleich fertig …"];
  let step = 0;
  clearInterval(researchTicker);
  researchTicker = setInterval(() => {
    step = Math.min(step + 1, steps.length - 1);
    $("researchStatus").textContent = steps[step];
  }, 2600);

  if (!window.aiChat) {
    clearInterval(researchTicker);
    return showResearch({ title: "Die KI wird noch geladen", status: "Versuch es gleich nochmal.", done: true,
      actions: `<button type="button" class="btn" data-research-back>Zurück</button>` });
  }
  const res = await window.aiChat.research(items.map((it) => it.raw), (msg) => {
    if (seq === researchSeq && /laden|lädt|%|warte|beschäftigt|denkt|noch \d+ s/i.test(msg)) {
      clearInterval(researchTicker); // Ladefortschritt bzw. Wartezeit der Gratis-KI zeigen
      $("researchStatus").textContent = msg;
    }
  });
  if (seq !== researchSeq || mseq !== mealSeq) return; // abgebrochen
  clearInterval(researchTicker);

  if (res.setup) {
    items.forEach((it) => { it.researched = true; }); // nächstes „Hinzufügen“ trägt den Rest ohne diese Posten ein
    return showResearch({
      title: "Dafür brauchst du eine KI", names: "",
      status: "Richte unter Ziele → Erweitert „Puter-KI“ ein – das ist kostenlos. Dann sucht sie Rezepte und Nährwerte im Internet.",
      done: true,
      actions: `<button type="button" class="btn secondary" data-research-back>Zurück</button>${mealItems.some((it) => !it.removed && it.status === "ok") ? `<button type="button" class="btn secondary" data-research-skip>Ohne diese eintragen</button>` : ""}<button type="button" class="btn" data-research-setup>KI einrichten</button>`,
    });
  }

  const found = [];
  items.forEach((it, i) => {
    const x = res.items[i];
    it.researched = true;
    if (x && x.grams > 0 && (x.kcal > 0 || /wasser|tee|kaffee/i.test(x.name + it.raw))) {
      setAiFood(it, x);
      it.webResearched = !!res.web;
      found.push(it);
    }
  });

  if (!found.length) {
    renderMealList();
    return showResearch({
      title: "Leider nichts gefunden", names,
      status: res.error ? res.error.replace(/\*\*/g, "") : "Beschreib es genauer (z. B. „Kürbisrisotto mit Parmesan“) oder trag die Werte selbst ein.",
      done: true,
      actions: `<button type="button" class="btn" data-research-back>Zurück</button>`,
    });
  }

  renderMealList();
  const missing = items.length - found.length;
  if (missing) {
    // Einiges gefunden, einiges nicht → zurück zur Liste, damit man es prüfen kann
    hideResearch();
    showToast(`${missing} ${missing === 1 ? "Eintrag" : "Einträge"} auch im Internet nicht gefunden`);
    return;
  }
  // Alles gefunden → gleich eintragen
  researchedNames = found.map((it) => it.food.name);
  hideResearch();
  $("addDialog").close("ok");
}

$("addConfirm").addEventListener("click", (e) => {
  if (!isMealMode()) return;
  const todo = mealItems.filter(canResearch);
  if (!todo.length) return;
  e.preventDefault();
  deepResearch(todo);
});

$("researchOverlay").addEventListener("click", (e) => {
  if (e.target.closest("[data-research-cancel]") || e.target.closest("[data-research-back]")) {
    researchSeq++;
    hideResearch();
  } else if (e.target.closest("[data-research-skip]")) {
    researchSeq++;
    hideResearch();
    $("addDialog").close("ok");
  } else if (e.target.closest("[data-research-setup]")) {
    researchSeq++;
    hideResearch();
    $("addDialog").close("cancel");
    switchTab("settings");
    $("advanced").open = true;
    setTimeout(() => $("aiSection").scrollIntoView({ behavior: "smooth", block: "start" }), 250);
  }
});

$("addDialog").addEventListener("close", () => {
  researchSeq++;
  hideResearch();
});

// ---------- Foto: Essen erkennen ----------
// Bild verkleinern (spart Datenvolumen und geht schneller), dann von der KI auswerten lassen
function shrinkImage(file, max = 1536) { // 1536 px: Details wie Sauce, Fettrand, Besteck bleiben erkennbar
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      // Schon klein genug und JPEG (z. B. aus der eigenen Kamera) → nicht noch einmal komprimieren
      if (k === 1 && file.name === "essen.jpg" && file.type === "image/jpeg" && file.size < 1.5e6) {
        URL.revokeObjectURL(url);
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result);
        fr.onerror = () => reject(new Error("Bild konnte nicht geladen werden"));
        fr.readAsDataURL(file);
        return;
      }
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Bild konnte nicht geladen werden")); };
    img.src = url;
  });
}

async function startPhoto(file) {
  if (!isMealMode()) setMealMode(true);
  clearTimeout(mealTimer);
  const seq = ++mealSeq;
  mealForced = true;
  $("addSearch").value = "";
  if (typeof renderAddQuick === "function") $("addQuick").hidden = true;
  const status = { raw: "Foto", label: "Dein Foto", count: 1, size: 1, status: "loading", loadingText: "Essen wird erkannt …" };
  mealItems = [status];
  renderMealList();
  let dataUrl;
  try {
    dataUrl = await shrinkImage(file);
  } catch {
    Object.assign(status, { status: "missing", msg: "Das Foto konnte nicht geöffnet werden." });
    return renderMealList();
  }
  if (seq !== mealSeq) return;
  $("photoPreview").src = dataUrl;
  $("photoPreview").hidden = false;
  if (!window.aiChat) {
    Object.assign(status, { status: "missing", msg: "Die KI wird noch geladen – versuch es gleich nochmal." });
    return renderMealList();
  }
  status.loadingText = `${window.aiChat.label() || "KI"} erkennt das Essen …`;
  renderMealList();
  const res = await window.aiChat.estimatePhoto(dataUrl, (msg) => {
    if (seq !== mealSeq) return;
    status.loadingText = msg;
    renderMealList();
  });
  if (seq !== mealSeq) return;
  const found = res.items.filter((x) => x.name && x.grams > 0);
  if (!found.length) {
    Object.assign(status, {
      status: "missing",
      msg: res.error ? res.error.replace(/\*\*/g, "") : "Auf dem Foto wurde kein Essen erkannt. Versuch es mit mehr Licht oder von oben.",
    });
    return renderMealList();
  }
  loadPhotoItems(applyPhotoLearning(found), null, res.questions, defaultPhotoAnswers(res.questions));
}

// Erkannte Lebensmittel (z. B. aus dem Chat) zum Anpassen in den Dialog laden
function loadPhotoItems(found, dataUrl, questions = [], answers = []) {
  if (!isMealMode()) setMealMode(true);
  clearTimeout(mealTimer);
  mealSeq++;
  mealForced = true;
  $("addSearch").value = "";
  $("addQuick").hidden = true;
  if (dataUrl) {
    $("photoPreview").src = dataUrl;
    $("photoPreview").hidden = false;
  }
  mealItems = found.map((x) => {
    const it = { raw: x.name, label: x.name, count: 1, size: 1, photoBase: true };
    setAiFood(it, x);
    it.aiGrams = x.aiGrams ?? x.grams; // Schätzung der KI – zum Lernen aus deinen Korrekturen
    it.pi = x.pi;
    it.baseFood = { ...it.food }; // Werte vor einer "Ist das dein Gericht?"-Antwort
    it.baseSrc = it.src;
    it.learnF = x.learnF || 1;
    it.how = x.how || null; // "stueck" oder "flaeche" – fürs Lernen
    it.drink = !!x.drink;
    // Am Rand / im Hintergrund ("Gehört das zu dir?") → zählt erst nach einem „Ja“
    if (x.askFirst) it.removed = it.waiting = true;
    return it;
  });
  resetScale();
  restNote = "";
  photoQ = { questions: questions || [], answers: [] };
  (answers || []).forEach((oi, qi) => { if (oi != null) answerPhotoQuestion(qi, oi, false); });
  renderPhotoQuestions();
  renderPhotoTools();
  renderMealList();
}

// ---------- Rückfragen zum Foto ----------
// Was man auf dem Foto nicht sieht (Bratfett, Zucker, Rest am Teller), fragt die KI nach.
// Eine Antwort fügt einen Posten hinzu (z. B. "Bratfett, 15 g") oder ändert alle Mengen (z. B. "die Hälfte gegessen").
let photoQ = { questions: [], answers: [] };

const answerFactor = (questions, answers) =>
  questions.reduce((f, q, qi) => f * (answers[qi] != null ? q.options[answers[qi]]?.factor ?? 1 : 1), 1);

/** Erkannte Lebensmittel + Antworten → angepasste Liste (für den Chat) */
function applyPhotoAnswers(items, questions = [], answers = []) {
  const f = answerFactor(questions, answers);
  const out = items.map((x) => ({ ...x, grams: Math.max(1, Math.round(x.grams * f)) }));
  const drop = new Set();
  const yes = new Set();
  questions.forEach((q, qi) => {
    const o = answers[qi] != null ? q.options[answers[qi]] : null;
    const swap = o?.swap || o?.own;
    const x = swap && out.find((y) => y.pi === swap.pi);
    if (x) Object.assign(x, swap.food, { source: swap.src || "own", blsCode: swap.food.bls || null });
    const y = o?.set && out.find((z) => z.pi === o.set.pi);
    if (y) { if (o.set.grams > 0) { y.grams = Math.max(1, Math.round(o.set.grams * f)); yes.add(y); } else drop.add(y); }
  });
  for (const x of out) if (x.askFirst && !yes.has(x)) drop.add(x); // am Rand: zählt erst nach einem „Ja“
  for (let i = out.length - 1; i >= 0; i--) if (drop.has(out[i])) out.splice(i, 1);
  questions.forEach((q, qi) => {
    const o = answers[qi] != null ? q.options[answers[qi]] : null;
    if (o?.extra) out.push({ ...o.extra, grams: Math.max(1, Math.round(o.extra.grams * f)) }); // "halb gegessen" gilt auch fürs Bratfett
  });
  return out;
}

function clearPhotoQuestions() {
  photoQ = { questions: [], answers: [] };
  $("photoQuestions").hidden = true;
  $("photoQuestions").innerHTML = "";
  $("photoTools").hidden = true;
  resetScale();
}

function answerPhotoQuestion(qi, oi, render = true) {
  const q = photoQ.questions[qi];
  if (!q || !q.options[oi]) return;
  const before = answerFactor(photoQ.questions, photoQ.answers);
  photoQ.answers[qi] = photoQ.answers[qi] === oi && render ? null : oi; // nochmal tippen = Antwort zurücknehmen
  const ratio = answerFactor(photoQ.questions, photoQ.answers) / before;
  if (ratio !== 1) {
    for (const it of mealItems) {
      if (!(it.photoBase || it.qExtra != null) || it.removed || it.status !== "ok") continue;
      it.grams = Math.max(1, Math.round(it.grams * ratio));
      it.count = round(it.grams / it.per1, 2);
      if (it.aiGrams) it.aiGrams *= ratio; // "halb gegessen" ist keine Fehlschätzung der KI
    }
    resetScale();
  }
  // Zusatz-Posten dieser Frage ersetzen
  mealItems = mealItems.filter((it) => it.qExtra !== qi);
  const o = photoQ.answers[qi] != null ? q.options[photoQ.answers[qi]] : null;
  if (o?.extra) {
    const it = { raw: o.extra.name, label: o.extra.name, count: 1, size: 1, qExtra: qi };
    const f = answerFactor(photoQ.questions, photoQ.answers);
    setAiFood(it, { ...o.extra, grams: Math.max(1, Math.round(o.extra.grams * f)) });
    mealItems.push(it);
  }
  applyItemAnswers();
  if (render) { renderPhotoQuestions(); renderPhotoTools(); renderMealList(); }
}

// Antworten, die einen einzelnen Eintrag betreffen:
// "Ist das dein Gericht?" / "Schwein oder Rind?" → andere Werte; "Gehört das Bier zu dir?" → andere Menge oder weg
function applyItemAnswers() {
  const f = answerFactor(photoQ.questions, photoQ.answers);
  const chosen = photoQ.questions.map((q, qi) => (photoQ.answers[qi] != null ? q.options[photoQ.answers[qi]] : null));
  for (const it of mealItems) {
    if (it.pi == null) continue;
    const asked = (key) => photoQ.questions.some((q) => q.options.some((o) => (o[key] || (key === "swap" && o.own))?.pi === it.pi));
    // Werte: letzte gewählte Alternative gewinnt, sonst die ursprünglichen
    if (it.baseFood && asked("swap")) {
      let c = null;
      for (const o of chosen) { const sw = o?.swap || o?.own; if (sw && sw.pi === it.pi) c = sw; }
      if (c) { it.food = { ...it.food, bls: undefined, ...c.food }; it.src = c.src || "own"; }
      else { it.food = { ...it.baseFood }; it.src = it.baseSrc; }
    }
    // Menge: "Ja, 0,5 l" / "Nein, nicht meins"
    if (asked("set")) {
      let c = null;
      for (const o of chosen) if (o?.set && o.set.pi === it.pi) c = o.set;
      if (c) {
        it.preSet ??= { grams: it.grams, aiGrams: it.aiGrams, per1: it.per1, removed: !!it.removed, waiting: !!it.waiting };
        // „Nein“ (automatisch gewählt, weil die Fragen nicht angezeigt werden) → bleibt sichtbar mit „Zählt doch“
        it.waiting = c.grams <= 0;
        it.removed = c.grams <= 0;
        if (c.grams > 0) {
          it.grams = Math.max(1, Math.round(c.grams * f));
          it.aiGrams = it.grams; // deine Angabe, keine Fehlschätzung der KI
          it.per1 = Math.max(1, it.grams / (it.count || 1)); // "1 Glas" bleibt 1 Glas, nur größer
        }
      } else if (it.preSet) {
        it.removed = it.preSet.removed; // Antwort zurückgenommen → wieder wie vorher (am Rand: wartet wieder)
        it.waiting = it.preSet.waiting;
        it.grams = it.preSet.grams;
        it.aiGrams = it.preSet.aiGrams;
        it.per1 = it.preSet.per1;
        delete it.preSet;
      }
    }
  }
}

function photoQuestionsHtml(questions, answers, attr) {
  return questions.map((q, qi) => `<div class="pq">
      <div class="pq-text">${escapeHtml(q.text)}</div>
      <div class="pq-opts">${q.options.map((o, oi) =>
        `<button type="button" class="chip${answers[qi] === oi ? " primary" : ""}" ${attr}="${qi}|${oi}">${escapeHtml(o.text)}</button>`).join("")}</div>
    </div>`).join("");
}

// Keine Rückfragen mehr anzeigen: die wahrscheinlichste Antwort (erste Option) gilt automatisch.
// Ausnahme "Ist das dein Gericht?" – das wird nur übernommen, wenn die KI sicher war.
function defaultPhotoAnswers(questions = []) {
  return questions.map((q) => (q.options.some((o) => o.swap?.src === "own") ? null : 0));
}

function renderPhotoQuestions() {
  const box = $("photoQuestions");
  const qs = photoQ.questions;
  box.hidden = true;
  if (true) return (box.innerHTML = "");
  const open = qs.filter((_, qi) => photoQ.answers[qi] == null).length;
  box.innerHTML = `<div class="pq-head">❓ Für genauere Werte${open ? ` <span class="muted">· noch ${open} offen</span>` : ` <span class="muted">· ✓ beantwortet</span>`}</div>` +
    photoQuestionsHtml(qs, photoQ.answers, "data-pq");
}

$("photoQuestions").addEventListener("click", (e) => {
  const b = e.target.closest("[data-pq]");
  if (!b) return;
  const [qi, oi] = b.dataset.pq.split("|").map(Number);
  answerPhotoQuestion(qi, oi);
});

$("photoBtn").addEventListener("click", () => openCamera({ onDone: startPhoto, fallback: () => $("photoInput").click() }));
$("photoInput").addEventListener("change", () => {
  const file = $("photoInput").files[0];
  $("photoInput").value = ""; // dasselbe Foto nochmal wählen können
  if (file) startPhoto(file);
});

$("addDialog").addEventListener("close", () => {
  const wasMeal = isMealMode();
  const items = mealItems;
  setMealMode(false);
  const fromResearch = researchedNames;
  researchedNames = null;
  if (!wasMeal || $("addDialog").returnValue !== "ok") return;
  rememberPhotoCorrections(items);
  const { day, time } = addTarget();
  let water = 0;
  const added = [];
  for (const it of items) {
    if (it.status !== "ok" || it.removed) continue;
    if (isWaterFood(it.food)) { water += it.grams; continue; }
    const food =
      it.src === "web" ? rememberOnlineFood({ ...it.food, name: it.label })
      : ["ai", "usda", "bls", "own"].includes(it.src) ? rememberOnlineFood({ ...it.food })
      : it.food;
    // Gespeichert wird, was im Dialog stand (it.food) – nicht ältere Werte eines gleichnamigen gemerkten Lebensmittels
    const v = it.food;
    const f = it.grams / 100;
    const entry = {
      id: uid(), meal: addMeal, time, name: food.name, grams: it.grams,
      kcal: round(v.kcal * f), protein: round(v.protein * f, 1),
      carbs: round(v.carbs * f, 1), fat: round(v.fat * f, 1),
    };
    if (it.food.bls || food.bls) entry.bls = it.food.bls || food.bls;
    pushEntry(day, entry);
    added.push(entry);
  }
  if (water) state.water[day] = (state.water[day] || 0) + water;
  showDay(day);
  save();
  renderAll();
  if (fromResearch && added.length && typeof showToast === "function") {
    const kcal = added.reduce((s, x) => s + x.kcal, 0);
    showToast(`${fromResearch.join(", ")} recherchiert · ${fmt(kcal)} kcal eingetragen`, () => added.forEach((x) => undoEntry(x)));
  }
});

// =====================================================================
// 3) Tipps
// =====================================================================

const PROTEIN_SNACKS = [
  "Skyr", "Magerquark / Topfen mager", "Griechisches Joghurt 2 % (fettarm)", "Hüttenkäse / Cottage Cheese",
  "Proteinpudding", "Hühnerbrust", "Thunfisch (Dose, Wasser)", "Ei (gekocht)", "Edamame", "Putenschinken",
];

const ICONS = { ok: "✓", warn: "!", up: "↑", down: "↓", water: "💧", protein: "＋", info: "i", trend: "↘" };

function tip(icon, html) {
  return `<div class="tip"><span class="tip-icon">${ICONS[icon] || icon}</span><div>${html}</div></div>`;
}

function snackIdeas(maxKcal, n = 2) {
  return PROTEIN_SNACKS
    .map((name) => state.foods.find((f) => f.name === name))
    .filter((f) => f && (f.kcal * f.portion) / 100 <= maxKcal)
    .slice(0, n)
    .map((f) => `${f.name.split(" /")[0]} (${fmt((f.kcal * f.portion) / 100)} kcal, ${fmt((f.protein * f.portion) / 100)} g Eiweiß)`);
}

function dayTips() {
  const entries = state.days[currentDay] || [];
  const water = state.water[currentDay] || 0;
  if (!entries.length && !water) return [];

  const g = state.goals;
  const t = totals(entries);
  const today = toKey(new Date());
  const isPast = currentDay < today;
  if (currentDay > today) return [];
  const hour = new Date().getHours() + new Date().getMinutes() / 60;
  const progress = isPast ? 1 : Math.min(1, Math.max(0.15, (hour - 7) / 14)); // wie weit der Tag "gelaufen" ist
  const late = isPast || hour >= 19;
  const tips = [];

  // Kalorien
  const diff = t.kcal - g.kcal;
  if (diff > g.kcal * 0.1) {
    tips.push(tip("up", `<strong>${fmt(diff)} kcal über dem Ziel.</strong> Kein Drama – entscheidend ist der Wochenschnitt. Morgen einfach etwas leichter.`));
  } else if (late && Math.abs(diff) <= g.kcal * 0.07 && entries.length) {
    tips.push(tip("ok", `<strong>Punktlandung:</strong> nur ${fmt(Math.abs(diff))} kcal Abweichung vom Ziel.`));
  } else if (late && -diff > g.kcal * 0.15 && entries.length) {
    const ideas = snackIdeas(-diff);
    tips.push(tip("down", `<strong>Noch ${fmt(-diff)} kcal offen.</strong> ${isPast ? "Zu wenig zu essen bremst auf Dauer den Stoffwechsel." : "Wenn du noch Hunger hast: " + (ideas.join(" oder ") || "ein eiweißreicher Snack") + "."}`));
  } else if (!late && t.kcal > g.kcal * Math.min(1, progress + 0.3)) {
    tips.push(tip("info", `Schon ${Math.round((t.kcal / g.kcal) * 100)} % deiner Kalorien verbraucht – für den Rest des Tages lieber leichtere Mahlzeiten.`));
  }

  // Eiweiß
  const pGap = g.protein - t.protein;
  if (t.protein >= g.protein) {
    tips.push(tip("ok", `<strong>Eiweißziel erreicht</strong> (${fmt(t.protein)} g) – gut für Sättigung und Muskeln.`));
  } else if (entries.length && pGap > 15 && t.protein < g.protein * progress * 0.75) {
    const ideas = snackIdeas(Math.max(150, g.kcal - t.kcal), 3);
    tips.push(tip("protein", `<strong>Eiweiß hinkt hinterher:</strong> noch ${fmt(pGap)} g bis ${fmt(g.protein)} g.${ideas.length ? " Gut geeignet: " + ideas.join(", ") + "." : ""}`));
  }

  // Fett
  if (t.fat > g.fat * 1.25 && entries.length) {
    const top = [...entries].sort((a, b) => b.fat - a.fat)[0];
    tips.push(tip("warn", `Fett liegt bei ${fmt(t.fat)} g (Ziel ${fmt(g.fat)} g). Größter Anteil: <strong>${escapeHtml(top.name)}</strong> mit ${fmt(top.fat)} g.`));
  }

  // Wasser
  const wg = g.water || 2500;
  if (water >= wg) {
    tips.push(tip("ok", `<strong>Wasserziel geschafft</strong> – ${fmtLiter(water)}.`));
  } else if (progress >= 0.4 && water < wg * progress * 0.6) {
    tips.push(tip("water", `<strong>Trink etwas:</strong> noch ${fmtLiter(wg - water)} bis zu deinem Wasserziel.`));
  }

  // Wichtigstes zuerst, höchstens drei
  return tips.slice(0, 3);
}

// Gewichtstrend in kg pro Woche (lineare Regression über die letzten 28 Tage)
function weightTrend() {
  if (typeof weightEntries !== "function") return null;
  const since = Date.now() - 28 * 86400000;
  const pts = weightEntries().filter((p) => p.t >= since);
  if (pts.length < 3 || pts[pts.length - 1].t - pts[0].t < 7 * 86400000) return null;
  const xs = pts.map((p) => p.t / (7 * 86400000)), ys = pts.map((p) => p.kg);
  const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
  const num = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0);
  const den = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  return den ? { perWeek: num / den, last: pts[pts.length - 1].kg } : null;
}

function weekTips() {
  const today = toKey(new Date());
  const g = state.goals;
  const days = [];
  for (let i = 1; i <= 7; i++) {
    // heute ist noch nicht vollständig → letzte 7 abgeschlossene Tage
    const k = addDays(today, -i);
    if ((state.days[k] || []).length) days.push(totals(state.days[k]));
  }
  const tips = [];
  if (days.length) {
    const avg = days.reduce((s, d) => s + d.kcal, 0) / days.length;
    const avgP = days.reduce((s, d) => s + d.protein, 0) / days.length;
    const diff = avg - g.kcal;
    tips.push(tip(Math.abs(diff) <= g.kcal * 0.05 ? "ok" : diff > 0 ? "up" : "down",
      `<strong>Ø ${fmt(avg)} kcal</strong> an ${days.length} ${days.length === 1 ? "Tag" : "Tagen"} – ${Math.abs(diff) <= g.kcal * 0.05 ? "genau im Ziel." : fmt(Math.abs(diff)) + " kcal " + (diff > 0 ? "über" : "unter") + " deinem Ziel."}`));

    if (state.profile) {
      const learned = learnTdee();
      const prof = { ...state.profile, weight: weightTrend()?.last || state.profile.weight };
      const formula = calcGoals({ ...prof, useLearned: false }).formulaTdee;
      if (learned && learned.reliable && !(learned.tdee > formula * 0.7 && learned.tdee < formula * 1.4)) learned.reliable = false;
      const { tdee, learnedWeight } = calcGoals(prof, learned);
      const kgWeek = ((avg - tdee) * 7) / KCAL_PER_KG;
      tips.push(tip("info", `Rechnerisch entspricht das <strong>${kgWeek > 0 ? "+" : "−"}${round(Math.abs(kgWeek), 2).toLocaleString("de-AT")} kg pro Woche</strong> (Verbrauch ${fmt(tdee)} kcal${learnedWeight ? ", aus deinen Daten gelernt" : ", laut Formel"}).`));
      if (learned && learned.reliable && Math.abs(learned.tdee - formula) > 150) {
        tips.push(tip("info", `Dein echter Verbrauch (${fmt(learned.tdee)} kcal) weicht von der Formel (${fmt(formula)} kcal) ab. Unter Ziele → <strong>Berechnen</strong> kannst du deine Ziele daran anpassen.`));
      }
    }
    if (avgP < g.protein * 0.8) {
      tips.push(tip("protein", `Eiweiß im Schnitt nur <strong>${fmt(avgP)} g</strong> von ${fmt(g.protein)} g – plane pro Mahlzeit eine Eiweißquelle ein.`));
    }
    if (days.length < 5) {
      tips.push(tip("info", `Du hast an ${days.length} von 7 Tagen eingetragen. Je lückenloser, desto genauer werden Schnitt und Tipps.`));
    }
  }

  const trend = weightTrend();
  if (trend) {
    const pw = trend.perWeek;
    let text = `Deine Waage zeigt <strong>${pw > 0 ? "+" : "−"}${round(Math.abs(pw), 2).toLocaleString("de-AT")} kg pro Woche</strong>.`;
    const goal = g.weight;
    if (goal && Math.abs(trend.last - goal) > 0.3 && Math.sign(goal - trend.last) === Math.sign(pw) && Math.abs(pw) > 0.05) {
      const weeks = Math.abs(trend.last - goal) / Math.abs(pw);
      const when = new Date(Date.now() + weeks * 7 * 86400000).toLocaleDateString("de-AT", { month: "long", year: "numeric" });
      text += ` In diesem Tempo erreichst du ${fmtKg(goal)} in etwa <strong>${Math.round(weeks)} Wochen</strong> (${when}).`;
    } else if (goal && Math.abs(trend.last - goal) > 0.3 && Math.abs(pw) > 0.05) {
      text += ` Das geht gerade weg von deinem Zielgewicht (${fmtKg(goal)}).`;
    } else if (Math.abs(pw) > 1) {
      text += " Mehr als 1 kg pro Woche ist sehr schnell – achte auf genug Eiweiß und Energie.";
    }
    tips.push(tip("trend", text));
  }
  return tips.slice(0, 4);
}

const TIPS_TITLE = `<div class="tips-title"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg>`;

function renderTips() {
  const d = dayTips();
  $("dayTips").innerHTML = d.length ? TIPS_TITLE + "Tipps für heute</div>" + d.join("") : "";
  if (d.length && currentDay !== toKey(new Date())) {
    $("dayTips").querySelector(".tips-title").lastChild.textContent = "Tipps für diesen Tag";
  }
  const w = weekTips();
  $("weekTips").innerHTML = w.length ? TIPS_TITLE + "Wochenfazit</div>" + w.join("") : "";
}

renderTips();

// ---------- Foto-Mengen genauer: Teller als Maßstab, Küchenwaage, Lernen aus Korrekturen ----------
const PLATE_KEY = "kalorienzaehler-plate";
const PHOTO_LEARN_KEY = "kalorienzaehler-photo-learn";
const plateSize = () => Number(localStorage.getItem(PLATE_KEY)) || 0;

// v2: Seit v46 rechnet die App die Mengen aus Stückzahl bzw. Fläche – Korrekturen zur alten (zu hohen) Schätzung passen nicht mehr
const PHOTO_LEARN_V = 2;
function photoLearn() {
  try {
    const L = JSON.parse(localStorage.getItem(PHOTO_LEARN_KEY)) || {};
    return L.v === PHOTO_LEARN_V ? L : { v: PHOTO_LEARN_V };
  } catch { return { v: PHOTO_LEARN_V }; }
}
const learnKey = (name) => normalize(name).split(" ").filter(Boolean).slice(0, 3).join(" ");

// Wie stark weicht die KI bei dir ab? (z. B. 1,2 = schätzt 20 % zu wenig) – pro Lebensmittel, sonst allgemein
function learnedFactor(name) {
  const L = photoLearn();
  const f = L.foods?.[learnKey(name)];
  const all = L.all;
  let m = 0;
  if (f?.n >= 2) m = f.m;
  else if (f?.n > 0 && all?.n >= 3) m = (f.m + all.m) / 2;
  else if (f?.n > 0) m = f.m * 0.6;
  else if (all?.n >= 3) m = all.m * 0.8;
  return Math.min(2, Math.max(0.5, Math.exp(m)));
}

/** KI-Mengen mit dem Gelernten anpassen; die ursprüngliche Schätzung bleibt in aiGrams */
function applyPhotoLearning(items) {
  return items.map((x) => {
    const aiGrams = x.aiGrams ?? x.grams;
    const learnF = learnedFactor(x.name);
    return { ...x, aiGrams, learnF, grams: Math.max(1, Math.round(aiGrams * learnF)) };
  });
}

// Beim Eintragen: Wo hast du die Grammzahl geändert oder gewogen? → merken (Waage zählt doppelt).
// Pro Lebensmittel einzeln, allgemein einmal pro Foto (sonst zählt ein Teller mit 5 Sachen 5-fach).
function rememberPhotoCorrections(items) {
  const L = photoLearn();
  L.foods ||= {};
  L.all ||= { n: 0, m: 0 };
  const upd = (o, lr, w) => { for (let i = 0; i < w; i++) { o.n = (o.n || 0) + 1; o.m = (o.m || 0) + (lr - (o.m || 0)) / Math.min(o.n, 8); } };
  let sum = 0, aiSum = 0, w = 1, learned = 0;
  for (const it of items) {
    if (!it.aiGrams || !it.touched || it.removed || it.status !== "ok") continue;
    // Menge kam aus einer Antwort ("Ja, ca. 0,3 l") → keine Fehlschätzung der KI
    if (it.preSet) continue;
    // Stückzahl geändert (3 statt 2 Würstchen) = verzählt, nicht zu schwer/leicht geschätzt
    if (it.touched === "count" && it.how === "stueck") continue;
    const r = it.grams / it.aiGrams;
    if (r < 0.25 || r > 4) continue; // eher ein anderes Essen als eine Fehlschätzung
    const wi = it.touched === "scale" ? 2 : 1;
    upd((L.foods[learnKey(it.label)] ||= {}), Math.log(r), wi);
    learned++;
    // Getränke nicht in den allgemeinen Faktor: ein kleineres Glas heißt nicht, dass das Essen kleiner ist
    if (it.drink || isDrinkName(it.food?.name)) continue;
    sum += it.grams; aiSum += it.aiGrams; w = Math.max(w, wi);
  }
  if (!learned) return;
  if (aiSum) upd(L.all, Math.log(sum / aiSum), w);
  L.photos = (L.photos || 0) + 1;
  localStorage.setItem(PHOTO_LEARN_KEY, JSON.stringify(L));
  renderPhotoSettings();
}

// Getränk am Namen erkennen ("Weißwein", "Apfelsaft gespritzt", "Kaffee mit Milch") –
// nicht "Bratensaft", "Müsli mit Milch", "Kokosmilch", "Schnitzel vom Schwein", "Rotweinsauce" oder "Cocktailwürstchen"
const DRINK_END = /(bier|radler|wein|spritzer|gespritzter|spritz|schorle|sekt|prosecco|aperol|saft|cola|limo|limonade|eistee|fanta|sprite|almdudler|cocktail|most|milch|kakao|shake|smoothie|kaffee|cappuccino|espresso|latte|macchiato|melange|tee|wasser)$/;
const DRINK_NOT = /^(braten|fleisch|kokos|schwein|krabben|krusten|zitronen)/;
const FOOD_WORD = /(sauce|sosse|suppe|curry|braten|bowl|musli|muesli|porridge|brei|flakes|wurst|wurstchen|wurstel|kuchen|creme|pudding|reis)$/;
function isDrinkName(name) {
  const words = normalize(name || "").split(" ").filter(Boolean);
  if (!words.length || words.some((w) => FOOD_WORD.test(w))) return false;
  return DRINK_END.test(words[0]) && !DRINK_NOT.test(words[0]);
}

// Küchenwaage: Gesamtgewicht → nach den erkannten Anteilen aufteilen (Getränke ausgenommen)
let scaleShares = null;
const scaleItems = () => mealItems.filter((it) => (it.photoBase || it.qExtra != null) && !it.removed && it.status === "ok"
  && !isWaterFood(it.food) && !it.drink && !isDrinkName(it.food?.name) && !/glas|flasche|becher|tasse|dose/i.test(it.unit || ""));

function resetScale() {
  scaleShares = null;
  if ($("photoWeight")) $("photoWeight").value = "";
}

$("photoWeight").addEventListener("input", () => {
  const W = Number($("photoWeight").value);
  const its = scaleItems();
  if (!its.length) return;
  if (!scaleShares) {
    const sum = its.reduce((s, it) => s + it.grams, 0) || 1;
    scaleShares = new Map(its.map((it) => [it, it.grams / sum]));
  }
  if (!(W > 0)) return;
  for (const it of its) {
    const share = scaleShares.get(it);
    if (share == null) continue;
    it.grams = Math.max(1, Math.round(share * W));
    it.per1 = Math.max(1, it.grams / it.count); // gewogen: "1 Stück" bleibt 1 Stück, nur schwerer/leichter
    it.touched = "scale";
  }
  renderMealList();
});

function renderPhotoTools() {
  const photo = mealItems.some((it) => it.photoBase);
  $("photoTools").hidden = !photo;
  if (!photo) return;
  const notes = [];
  const plate = plateSize();
  notes.push(plate ? `📏 Maßstab: dein Teller (${fmtCount(plate)} cm)` : `📏 Tipp: Trag unter Ziele → Foto-Mengen deinen Teller-Durchmesser ein`);
  const fs = mealItems.filter((it) => it.photoBase && it.learnF && Math.abs(it.learnF - 1) > 0.03);
  if (fs.length) {
    const avg = fs.reduce((s, it) => s + it.learnF, 0) / fs.length;
    notes.push(`🎯 An deine Korrekturen angepasst (${avg > 1 ? "+" : "−"}${Math.round(Math.abs(avg - 1) * 100)} %)`);
  }
  if (restNote) notes.push(restNote);
  $("photoInfo").innerHTML = notes.join("<br>");
}

// Einstellungen: Teller + was die App schon gelernt hat
function renderPhotoSettings() {
  if (!$("setPlate")) return;
  if (document.activeElement !== $("setPlate")) $("setPlate").value = plateSize() || "";
  const L = photoLearn();
  const n = Object.keys(L.foods || {}).length;
  $("photoLearnReset").hidden = !L.all?.n;
  if (!L.all?.n) {
    $("photoLearnInfo").textContent = "Wenn du nach einem Foto die Grammzahl änderst oder abwiegst, merkt sich die App, ob die KI bei dir zu viel oder zu wenig schätzt, und gleicht das beim nächsten Foto aus.";
    return;
  }
  const f = Math.exp(L.all.m);
  const dir = Math.abs(f - 1) < 0.03 ? "schätzt bei dir ziemlich genau" : f > 1 ? `schätzt bei dir im Schnitt ${Math.round((f - 1) * 100)} % zu wenig` : `schätzt bei dir im Schnitt ${Math.round((1 - f) * 100)} % zu viel`;
  $("photoLearnInfo").textContent = `Gelernt aus ${L.photos || 1} korrigierten Foto${(L.photos || 1) === 1 ? "" : "s"} (${n} Lebensmittel): Die KI ${dir}. Das wird bei jedem Foto ausgeglichen.`;
}

$("setPlate").addEventListener("change", () => {
  const v = Number(String($("setPlate").value).replace(",", "."));
  if (v >= 10 && v <= 45) localStorage.setItem(PLATE_KEY, String(v));
  else localStorage.removeItem(PLATE_KEY);
  renderPhotoSettings();
});

$("photoLearnReset").addEventListener("click", () => {
  if (!confirm("Alles Gelernte zu Foto-Mengen löschen?")) return;
  localStorage.removeItem(PHOTO_LEARN_KEY);
  renderPhotoSettings();
});

renderPhotoSettings();

// ---------- Eigene Gerichte auf Fotos wiedererkennen ----------
// Deine Rezepte + selbst angelegte Lebensmittel, die du in den letzten 90 Tagen mindestens zweimal gegessen hast
// (nicht die Standard-Liste und nicht automatisch gemerkte KI-/Foto-Werte – die sind geschätzt, nicht genau)
function photoOwnFoods(limit = 30) {
  const defaults = new Set(DEFAULT_FOODS.map((d) => normalize(d.name ?? d[0] ?? "")));
  const since = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  const eaten = new Map(); // Name → Grammzahlen
  for (const [day, list] of Object.entries(state.days || {})) {
    if (day < since || !Array.isArray(list)) continue;
    for (const e of list) {
      const k = normalize(e.name || "");
      if (!k) continue;
      if (!eaten.has(k)) eaten.set(k, []);
      if (e.grams > 0) eaten.get(k).push(e.grams);
    }
  }
  const out = [];
  for (const f of state.foods) {
    const k = normalize(f.name);
    const g = eaten.get(k) || [];
    if (!f.recipe && (defaults.has(k) || g.length < 2 || f.online)) continue;
    const sorted = [...g].sort((a, b) => a - b);
    out.push({
      id: f.id, name: f.name, recipe: !!f.recipe, n: g.length + (f.recipe ? 2 : 0),
      kcal: Math.round(f.kcal), protein: f.protein, carbs: f.carbs, fat: f.fat,
      usual: sorted.length ? Math.round(sorted[sorted.length >> 1]) : f.portion || null,
    });
  }
  return out.sort((a, b) => b.n - a.n).slice(0, limit);
}

// ---------- Reste-Foto: was übrig blieb, wird abgezogen ----------
$("restBtn").addEventListener("click", () => {
  openCamera({ mode: "rest", onDone: handleLeftovers, fallback: () => $("restInput").click() });
});
$("restInput").addEventListener("change", () => {
  const file = $("restInput").files[0];
  $("restInput").value = "";
  if (file) handleLeftovers(file);
});

async function handleLeftovers(file) {
  const its = mealItems.filter((it) => (it.photoBase || it.qExtra != null) && !it.removed && it.status === "ok");
  if (!its.length || !window.aiChat?.estimateLeftovers) return;
  const btn = $("restBtn");
  const seq = mealSeq;
  btn.disabled = true;
  btn.textContent = "Reste werden geschätzt …";
  $("addConfirm").disabled = true; // nicht mit voller Menge eintragen, während die Reste geschätzt werden
  let res;
  try {
    const dataUrl = await shrinkImage(file);
    res = await window.aiChat.estimateLeftovers(dataUrl, its.map((it) => ({ name: it.food.name, grams: it.grams })));
  } catch (err) {
    res = { error: String(err) };
  }
  btn.disabled = false;
  btn.textContent = "🍽️ Reste fotografieren und abziehen";
  // Dialog inzwischen zu oder neue Eingabe → Ergebnis verwerfen
  if (seq !== mealSeq || !$("addDialog").open || !isMealMode()) return;
  updateMealSum();
  if (!res?.rest) return showToast(res?.error || "Die Reste konnten nicht erkannt werden.");
  const before = its.map((it) => ({ it, grams: it.grams, aiGrams: it.aiGrams, removed: it.removed, count: it.count }));
  let total = 0;
  its.forEach((it, i) => {
    const rest = Math.min(it.grams, Math.max(0, Math.round(res.rest[i] || 0)));
    if (!rest) return;
    total += rest;
    const left = it.grams - rest;
    const k = left / it.grams;
    if (it.aiGrams) it.aiGrams *= k; // Reste sind keine Fehlschätzung der KI
    if (left < 3) it.removed = true;
    else { it.grams = left; it.count = round(it.grams / it.per1, 2); }
  });
  resetScale();
  renderMealList();
  if (!total) return showToast("Auf dem Foto sind keine Reste zu sehen – nichts abgezogen.");
  restNote = `🍽️ Reste abgezogen: ${fmt(total)} g`;
  renderPhotoTools();
  showToast(`${fmt(total)} g Reste abgezogen`, () => {
    for (const b of before) Object.assign(b.it, { grams: b.grams, aiGrams: b.aiGrams, removed: b.removed, count: b.count });
    restNote = "";
    renderPhotoTools();
    renderMealList();
  });
}
let restNote = "";
