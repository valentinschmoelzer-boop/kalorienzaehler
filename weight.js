"use strict";
// Gewichtskurve: Gewicht pro Tag speichern und als Linie über die Zeit zeichnen.

let weightRange = 90; // Tage, 0 = alles

function weightEntries() {
  return Object.entries(state.weights)
    .map(([k, kg]) => ({ k, kg, t: fromKey(k).getTime() }))
    .sort((a, b) => a.t - b.t);
}

function renderWeight() {
  const all = weightEntries();
  const goal = state.goals.weight || null;

  // Eingabe gilt für den oben gewählten Tag
  const dl = dayLabel(currentDay);
  $("weightInput").placeholder = `Gewicht ${/^(Heute|Gestern|Morgen)$/.test(dl) ? dl.toLowerCase() : "am " + dl} (kg)`;
  $("weightInput").value = state.weights[currentDay] != null ? String(state.weights[currentDay]).replace(".", ",") : "";

  // Zeitraum: bis zum letzten Eintrag bzw. heute
  const end = Math.max(fromKey(toKey(new Date())).getTime(), all.length ? all[all.length - 1].t : 0);
  const start = weightRange ? end - (weightRange - 1) * 86400000 : all.length ? all[0].t : end;
  const pts = all.filter((p) => p.t >= start && p.t <= end);

  // Zusammenfassung und Hinweis
  const last = all[all.length - 1];
  if (pts.length >= 2) {
    const diff = pts[pts.length - 1].kg - pts[0].kg;
    $("weightSummary").textContent = `${diff > 0 ? "+" : diff < 0 ? "−" : "±"}${fmtKg(Math.abs(diff))}`;
  } else {
    $("weightSummary").textContent = last ? fmtKg(last.kg) : "";
  }
  if (!last) {
    $("weightHint").textContent = "Am besten morgens nach dem Aufstehen wiegen.";
  } else if (goal) {
    const rest = last.kg - goal;
    $("weightHint").textContent =
      Math.abs(rest) < 0.05 ? `Ziel von ${fmtKg(goal)} erreicht.` : `Noch ${fmtKg(Math.abs(rest))} bis zum Ziel von ${fmtKg(goal)}.`;
  } else {
    $("weightHint").textContent = `Zuletzt ${fmtKg(last.kg)} · ${dayLabel(last.k)}`;
  }

  if (!pts.length) {
    $("weightChart").innerHTML = `<div class="chart-empty">${all.length ? "Keine Einträge in diesem Zeitraum." : "Noch keine Einträge."}</div>`;
    return;
  }

  // Diagramm
  const W = 340, H = 170, padL = 34, padR = 12, padT = 16, padB = 22;
  const values = pts.map((p) => p.kg);
  let lo = Math.min(...values), hi = Math.max(...values);
  const showGoal = goal && goal >= lo - 5 && goal <= hi + 5; // weit entferntes Ziel würde die Kurve platt drücken
  if (showGoal) { lo = Math.min(lo, goal); hi = Math.max(hi, goal); }
  const pad = Math.max(0.5, (hi - lo) * 0.15);
  lo -= pad; hi += pad;

  const t0 = pts.length > 1 || weightRange ? start : pts[0].t - 86400000;
  const t1 = end;
  const x = (t) => padL + ((W - padL - padR) * (t - t0)) / Math.max(t1 - t0, 1);
  const y = (kg) => padT + ((H - padT - padB) * (hi - kg)) / (hi - lo);

  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.kg).toFixed(1)}`).join(" ");
  const area = pts.length > 1
    ? `${line} L${x(pts[pts.length - 1].t).toFixed(1)},${H - padB} L${x(pts[0].t).toFixed(1)},${H - padB} Z`
    : "";
  const dots = pts.length <= 20
    ? pts.map((p, i) => `<circle class="w-dot${i === pts.length - 1 ? " last" : ""}" cx="${x(p.t)}" cy="${y(p.kg)}" r="${i === pts.length - 1 ? 3.2 : 2.2}" />`).join("")
    : `<circle class="w-dot last" cx="${x(pts[pts.length - 1].t)}" cy="${y(pts[pts.length - 1].kg)}" r="3.2" />`;
  const shortDate = (t) => new Date(t).toLocaleDateString("de-AT", { day: "numeric", month: "short" });
  const num = (v) => round(v, 1).toLocaleString("de-AT");

  $("weightChart").innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Gewichtsverlauf">
      <text x="${padL - 6}" y="${y(hi - pad) + 3}" text-anchor="end">${num(hi - pad)}</text>
      <text x="${padL - 6}" y="${y(lo + pad) + 3}" text-anchor="end">${num(lo + pad)}</text>
      ${showGoal ? `<line class="w-goal" x1="${padL}" x2="${W - padR}" y1="${y(goal)}" y2="${y(goal)}" />
        <text class="w-goal-label" x="${W - padR}" y="${y(goal) - 4}" text-anchor="end">Ziel ${num(goal)}</text>` : ""}
      ${area ? `<path class="w-area" d="${area}" />` : ""}
      <path class="w-line" d="${line}" />
      ${dots}
      <text x="${padL}" y="${H - 5}" text-anchor="start">${shortDate(t0)}</text>
      <text x="${W - padR}" y="${H - 5}" text-anchor="end">${shortDate(t1)}</text>
    </svg>`;
}

$("weightForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const raw = $("weightInput").value.trim().replace(",", ".");
  if (raw === "") {
    delete state.weights[currentDay]; // leeres Feld = Eintrag löschen
  } else {
    const kg = Number(raw);
    if (!(kg >= 20 && kg <= 400)) return $("weightInput").focus();
    state.weights[currentDay] = round(kg, 1);
  }
  save();
  $("weightInput").blur();
  renderWeight();
  renderHistory();
  if (typeof renderTips === "function") renderTips();
});

$("weightRange").addEventListener("click", (e) => {
  const b = e.target.closest("[data-range]");
  if (!b) return;
  weightRange = Number(b.dataset.range);
  $("weightRange").querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
  renderWeight();
});

renderWeight();
