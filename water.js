"use strict";
// Wasser-Tracker: Gläser pro Tag antippen. Gespeichert wird die Menge in ml.

const waterGoal = () => state.goals.water || 2500;
const glassSize = () => state.goals.glass || 250;
const MAX_GLASSES_SHOWN = 16;

const GLASS_SVG = `
  <svg viewBox="0 0 26 32" aria-hidden="true">
    <path class="fill" d="M6.2 12 L19.8 12 L18.4 28.5 Q18.3 29.5 17.3 29.5 L8.7 29.5 Q7.7 29.5 7.6 28.5 Z" />
    <path class="outline" d="M4.5 3 L21.5 3 L19 28.6 Q18.8 30.5 16.9 30.5 L9.1 30.5 Q7.2 30.5 7 28.6 Z" />
  </svg>`;

function changeWater(ml) {
  ml = Math.max(0, Math.round(ml));
  if (ml) state.water[currentDay] = ml;
  else delete state.water[currentDay];
  save();
  renderWater();
  renderHistory();
  if (typeof renderTips === "function") renderTips();
}

function renderWater() {
  const ml = state.water[currentDay] || 0;
  const goal = waterGoal();
  const size = glassSize();
  const full = Math.floor(ml / size + 1e-9);
  const total = Math.min(Math.max(Math.ceil(goal / size), full), MAX_GLASSES_SHOWN);

  $("waterText").textContent = `${fmtLiter(ml)} / ${fmtLiter(goal)}`;
  $("waterMinus").disabled = ml === 0;
  $("waterMinus").style.opacity = ml === 0 ? 0.35 : 1;

  let html = "";
  for (let i = 0; i < total; i++) {
    const cls = i < full ? (i >= Math.ceil(goal / size) ? "glass full extra" : "glass full") : "glass";
    html += `<button class="${cls}" data-glass="${i}" aria-label="${i + 1} ${i ? "Gläser" : "Glas"}">${GLASS_SVG}</button>`;
  }
  if (full > MAX_GLASSES_SHOWN) html += `<span class="muted small-text" style="align-self:center">+${full - MAX_GLASSES_SHOWN}</span>`;
  $("glasses").innerHTML = html;
}

// Auf ein Glas tippen: bis dorthin auffüllen – auf das letzte volle Glas tippen nimmt es wieder weg
$("glasses").addEventListener("click", (e) => {
  const b = e.target.closest("[data-glass]");
  if (!b) return;
  const i = Number(b.dataset.glass);
  const size = glassSize();
  const full = Math.floor((state.water[currentDay] || 0) / size + 1e-9);
  changeWater(full === i + 1 ? i * size : (i + 1) * size);
});
$("waterPlus").addEventListener("click", () => changeWater((state.water[currentDay] || 0) + glassSize()));
$("waterMinus").addEventListener("click", () => changeWater((state.water[currentDay] || 0) - glassSize()));

renderWater();
