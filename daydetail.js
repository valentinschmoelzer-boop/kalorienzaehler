"use strict";
// Details zum Tag: öffnet sich beim Tippen auf die obere Karte (Kalorien-Ring + Makros).

function openDayDetail(refresh = false) {
  const entries = (state.days[currentDay] || []).filter((e) => e.grams > 0 || e.kcal > 0);
  const t = totals(entries);
  const g = state.goals;
  const pct = (v, ref) => (ref ? Math.round((v / ref) * 100) : 0);
  const bar = (v, ref, cls = "") => `<div class="bar dd-bar"><div class="bar-fill ${cls}" style="width:${Math.min(pct(v, ref), 100)}%"></div></div>`;

  const dl = dayLabel(currentDay);
  $("dayDetail").querySelector("h2").textContent = "Details " + (/^(Heute|Gestern|Morgen)$/.test(dl) ? dl.toLowerCase() : "vom " + dl);

  if (!entries.length) {
    $("dayDetailBody").innerHTML = `<p class="muted dd-empty">Für diesen Tag ist noch nichts eingetragen.</p>`;
    if (!refresh) $("dayDetail").showModal();
    return;
  }

  // Kalorien
  const left = g.kcal - t.kcal;
  const prev = [];
  for (let i = 1; i <= 7; i++) {
    const k = totals(state.days[addDays(currentDay, -i)] || []).kcal;
    if (k > 0) prev.push(k);
  }
  const avg = prev.length ? prev.reduce((a, b) => a + b, 0) / prev.length : 0;
  let html = `<section class="dd-sec">
    <div class="dd-kcal">
      <div><b>${fmt(t.kcal)}</b><span>gegessen</span></div>
      <div><b>${fmt(g.kcal)}</b><span>Ziel</span></div>
      <div><b class="${left < 0 ? "dd-over" : ""}">${fmt(Math.abs(left))}</b><span>${left >= 0 ? "übrig" : "zu viel"}</span></div>
    </div>
    ${bar(t.kcal, g.kcal, left < 0 ? "over" : "")}
    <p class="muted small-text">${pct(t.kcal, g.kcal)} % vom Tagesziel${avg ? ` · Ø der letzten ${prev.length} Tage: ${fmt(avg)} kcal` : ""}</p>
  </section>`;

  // Woher die Kalorien kommen (Eiweiß/Kohlenhydrate 4 kcal, Fett 9 kcal je g)
  const ek = { protein: t.protein * 4, carbs: t.carbs * 4, fat: t.fat * 9 };
  const ekSum = ek.protein + ek.carbs + ek.fat || 1;
  const share = (m) => Math.round((ek[m] / ekSum) * 100);
  const MAC = [["protein", "Eiweiß"], ["carbs", "Kohlenhydrate"], ["fat", "Fett"]];
  html += `<section class="dd-sec"><h3>Energieverteilung</h3>
    <div class="dd-stack">${MAC.map(([m]) => `<div class="dd-${m}" style="width:${(ek[m] / ekSum) * 100}%"></div>`).join("")}</div>
    <div class="dd-legend">${MAC.map(([m, n]) => `<span><i class="dd-${m}"></i>${n} ${share(m)} %</span>`).join("")}</div>
  </section>`;

  // Nährstoffe: Makros + Ballaststoffe, Zucker, Salz (letztere aus dem BLS)
  let fiber = 0, sugar = 0, bk = 0;
  const known = typeof microCodeFor === "function" && typeof blsByCode === "function";
  for (const e of entries) {
    const f = known && e.grams > 0 ? blsByCode(microCodeFor(e)) : null;
    if (!f) continue;
    bk++;
    fiber += ((f.fiber || 0) * e.grams) / 100;
    sugar += ((f.sugar || 0) * e.grams) / 100;
  }
  const salt = typeof microTotals === "function" && microData ? microTotals(entries).sums.salt : null;
  const nut = (name, v, ref, { max = false, upper = false, unit = "g", color = "" } = {}) => {
    const rest = ref - v;
    const tooMuch = upper && v > ref * 1.1;
    const hint = max
      ? (rest < 0 ? `${fmtNum(-rest)} ${unit} über dem Maximum` : `max. ${fmtNum(ref)} ${unit}`)
      : tooMuch ? `${fmtNum(-rest)} ${unit} über dem Ziel`
      : (rest > 0 ? `noch ${fmtNum(rest)} ${unit}` : "Ziel erreicht");
    const cls = max ? (rest < 0 ? "over" : "") : color || (rest <= 0 ? "full" : "");
    return `<div class="dd-nut">
      <div class="dd-nut-name">${name}</div>
      <div class="dd-nut-val">${fmtNum(v)} <span>/ ${fmtNum(ref)} ${unit}</span></div>
      ${bar(v, ref, cls)}
      <div class="dd-nut-hint muted">${hint}</div>
    </div>`;
  };
  // Die 50-g-Grenze gilt für zugesetzten Zucker; gezählt wird hier aller Zucker (auch aus Obst und Milch) → nur informativ
  const sugarRow = (v) => `<div class="dd-nut">
      <div class="dd-nut-name">Zucker (gesamt)</div>
      <div class="dd-nut-val">${fmtNum(v)} <span>g</span></div>
      <div class="dd-nut-hint muted">inkl. Zucker aus Obst und Milch – die Empfehlung „max. 50 g“ gilt nur für zugesetzten Zucker</div>
    </div>`;
  html += `<section class="dd-sec"><h3>Nährstoffe</h3>
    ${MAC.map(([m, n]) => nut(n, t[m], g[m] || 1, { color: "dd-" + m, upper: m === "carbs" || m === "fat" })).join("")}
    ${bk ? nut("Ballaststoffe", fiber, 30) + sugarRow(sugar) : ""}
    ${salt != null && bk ? nut("Salz", salt, 6, { max: true }) : ""}
    ${bk && bk < entries.length ? `<p class="muted small-text">Ballaststoffe, Zucker und Salz aus ${bk} von ${entries.length} Einträgen.</p>` : ""}
  </section>`;

  // Mahlzeiten
  html += `<section class="dd-sec"><h3>Mahlzeiten</h3>${MEALS.map((meal) => {
    const k = totals(entries.filter((e) => e.meal === meal)).kcal;
    return `<div class="dd-meal"><span>${meal}</span><span class="dd-meal-val">${fmt(k)} kcal <span class="muted">${t.kcal ? Math.round((k / t.kcal) * 100) : 0} %</span></span>${bar(k, t.kcal)}</div>`;
  }).join("")}</section>`;

  // Größte Kalorienquellen
  const top = [...entries].sort((a, b) => b.kcal - a.kcal).slice(0, 5);
  html += `<section class="dd-sec"><h3>Größte Kalorienquellen</h3><ol class="dd-top">${top.map((e) =>
    `<li><span class="dd-top-name">${escapeHtml(e.name)}<small class="muted">${fmt(e.grams)} g · ${e.meal}</small></span><b>${fmt(e.kcal)} kcal</b></li>`).join("")}</ol></section>`;

  // Vitamine & Mineralstoffe als Liste mit Ring-Anzeige (antippen = woher sie kommen)
  const micro = typeof microGaugeHtml === "function" && microData ? microGaugeHtml(entries.filter((e) => e.grams > 0)) : null;
  if (micro) {
    html += `<div class="mg-head"><h2>Vitamine</h2><p class="muted">Erreiche oder überschreite</p></div>${micro.vitamins}`;
    html += `<div class="mg-head"><h2>Mineralstoffe</h2><p class="muted">Salz: bleib unter dem Maximum</p></div>${micro.minerals}${micro.note}`;
  } else if (typeof loadMicro === "function") {
    // Daten kommen noch (z. B. gleich nach dem Start) → kurz anzeigen und danach neu aufbauen
    html += `<p class="muted small-text">Vitamine & Mineralstoffe werden geladen …</p>`;
    loadMicro().then(() => { if ($("dayDetail").open) openDayDetail(true); }).catch(() => {});
  }

  const y = $("dayDetail").scrollTop;
  $("dayDetailBody").innerHTML = html;
  if (!refresh) $("dayDetail").showModal();
  else $("dayDetail").scrollTop = y;
}

// ---------- Seite für einen einzelnen Nährstoff ----------
function openMicroDetail(key) {
  const m = MICROS.find((x) => x[0] === key);
  if (!m) return;
  const [, name, unit, , , , max] = m;
  const entries = (state.days[currentDay] || []).filter((e) => e.grams > 0);
  const ref = microRef(m);
  const isToday = currentDay === toKey(new Date());
  const list = microByEntry(entries, key);
  const v = list.reduce((a, x) => a + x.v, 0);
  const pct = (v / ref) * 100;
  const color = microColor(pct, max);
  const diff = ref - v;

  // Halbkreis: links 0, rechts Ziel; der Punkt markiert den Stand (über 100 % bleibt er rechts)
  const R = 100, L = Math.PI * R;
  const fr = Math.max(0, Math.min(pct, 100)) / 100;
  const ang = Math.PI * (1 - fr);
  const kx = 120 + R * Math.cos(ang), ky = 120 - R * Math.sin(ang);
  const arc = "M20 120 A100 100 0 0 1 220 120";

  const label = diff >= 0 ? (max ? "bis zum Maximum" : "übrig") : "über";
  let html = `<div class="md-card" style="--gc:${color}">
    <div class="md-top"><span>${fmtMicro(v)}/${fmtMicro(ref)} ${unit}</span><span>${Math.round(pct)} %</span></div>
    <svg viewBox="0 0 240 140" class="md-gauge" aria-hidden="true">
      <path d="${arc}" class="md-track" />
      ${fr > 0.003 ? `<path d="${arc}" class="md-fill" stroke-dasharray="${fr * L} ${L}" />` : ""}
      <circle cx="${kx}" cy="${ky}" r="9" class="md-knob" />
      <text x="20" y="138" class="md-axis" text-anchor="middle">0</text>
      <text x="220" y="138" class="md-axis" text-anchor="middle">${fmtMicro(ref)}</text>
    </svg>
    <div class="md-center"><b>${fmtMicro(Math.abs(diff))} ${unit}</b><span>${label}</span></div>
  </div>`;

  html += `<div class="mg-head"><h2>${isToday ? "Heutige Einträge" : `Einträge am ${escapeHtml(dayLabel(currentDay))}`}</h2><p class="muted">Einträge, die zu deinem Ziel für <b class="md-strong">${name}</b> beigetragen haben.</p></div>`;
  if (!list.length) {
    html += `<p class="muted md-empty">${isToday ? "Heute ist" : "An diesem Tag ist"} noch nichts mit ${name} eingetragen.</p>`;
  } else {
    html += `<div class="md-list">${list.map(({ e, v: x }) => `<div class="md-entry">
      <span class="md-ico">${escapeHtml((e.name || "?").trim()[0].toUpperCase())}</span>
      <span class="md-info"><small>${e.time ? e.time + " · " : ""}${escapeHtml(e.meal || "")}</small><b>${escapeHtml(e.name)}</b><small>${fmt(e.kcal)} kcal · ${fmt(e.grams)} g</small></span>
      <span class="md-amt">+${fmtMicro(x)} ${unit}<small>${v ? Math.round((x / v) * 100) : 0} %</small></span>
    </div>`).join("")}</div>`;
  }
  const missing = entries.length - entries.filter((e) => microData.byCode.get(microCodeFor(e))).length;
  if (key === "vitd") html += `<p class="muted small-text mg-note">Vitamin D bildet der Körper vor allem selbst mit Sonnenlicht auf der Haut – übers Essen kommen meist nur 2–4 µg. Ein niedriger Wert hier ist darum normal.</p>`;
  html += `<p class="muted small-text mg-note">Ziel: ${max ? "höchstens " : ""}${fmtMicro(ref)} ${unit} am Tag (DGE, ${microGroupText()}).${missing ? ` ${missing} ${missing === 1 ? "Eintrag hat" : "Einträge haben"} keine Werte in der Datenbank.` : ""}</p>`;

  $("microDetailTitle").textContent = name;
  $("microDetailBody").innerHTML = html;
  $("microDetail").showModal();
  $("microDetail").scrollTop = 0;
  history.pushState({ microDetail: true }, "");
}

$("dayDetailBody").addEventListener("click", (e) => {
  const it = e.target.closest(".mg-item");
  if (it) openMicroDetail(it.dataset.key);
});

const fmtNum = (v) => (v >= 10 ? fmt(v) : round(v, 1).toLocaleString("de-AT"));

$("summaryCard").addEventListener("click", () => openDayDetail());
$("summaryCard").addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDayDetail(); }
});

// Eigene Seiten: die Zurück-Geste bzw. -Taste des Handys schließt immer die oberste
const ddShow = $("dayDetail").showModal.bind($("dayDetail"));
$("dayDetail").showModal = () => {
  ddShow();
  $("dayDetail").scrollTop = 0;
  history.pushState({ dayDetail: true }, "");
};
addEventListener("popstate", () => {
  const st = history.state || {};
  if (!st.microDetail && $("microDetail").open) $("microDetail").close();
  if (!st.microDetail && !st.dayDetail && $("dayDetail").open) $("dayDetail").close();
});
$("microDetail").addEventListener("close", () => { if (history.state?.microDetail) history.back(); });
$("dayDetail").addEventListener("close", () => { if (history.state?.dayDetail) history.back(); });
// Nach einem Neuladen sind die Seiten zu – alten Verlaufseintrag nicht mehr als offene Seite werten
if (history.state?.dayDetail || history.state?.microDetail) history.replaceState(null, "");
