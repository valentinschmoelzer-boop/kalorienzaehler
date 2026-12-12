"use strict";
// Favoriten: gespeicherte Portionen (z. B. "Müsli mit Milch, 350 g") für den Schnellzugriff.
// Speichern: Stern bei einem Eintrag oder Häkchen im Hinzufügen-Dialog. Ein Tipp im Schnellzugriff trägt sie ein.

state.favorites ||= [];

const STAR = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3.6l2.5 5.2 5.7.8-4.1 4 1 5.6L12 16.5l-5.1 2.7 1-5.6-4.1-4 5.7-.8z" fill="currentColor"/></svg>`;
const STAR_OUTLINE = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3.6l2.5 5.2 5.7.8-4.1 4 1 5.6L12 16.5l-5.1 2.7 1-5.6-4.1-4 5.7-.8z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`;

// Gleiches Lebensmittel in gleicher Menge = derselbe Favorit
const favKey = (e) => normalize(e.name) + "|" + Math.round(e.grams || 0);
const findFav = (e) => state.favorites.find((f) => favKey(f) === favKey(e));

function addFav(e) {
  const existing = findFav(e);
  if (existing) return existing;
  const fav = {
    id: uid(), name: e.name, grams: e.grams, kcal: e.kcal,
    protein: e.protein || 0, carbs: e.carbs || 0, fat: e.fat || 0,
    meal: e.meal, uses: 0, ...(e.bls ? { bls: e.bls } : {}),
  };
  state.favorites.push(fav);
  return fav;
}

function removeFav(id) {
  state.favorites = state.favorites.filter((f) => f.id !== id);
}

// Meistgenutzte zuerst, dann zuletzt gespeicherte
function sortedFavs() {
  return state.favorites
    .map((f, i) => ({ f, i }))
    .sort((a, b) => (b.f.uses || 0) - (a.f.uses || 0) || b.i - a.i)
    .map((x) => x.f);
}

// Stern-Knopf für einen Eintrag in "Heute" (wird von app.js aufgerufen)
function favButton(e) {
  const on = !!findFav(e);
  return `<button class="fav-btn${on ? " on" : ""}" data-fav="${e.id}" aria-label="${on ? "Aus Schnellzugriff entfernen" : "Im Schnellzugriff speichern"}"
    title="${on ? "Aus Schnellzugriff entfernen" : "Im Schnellzugriff speichern"}">${on ? STAR : STAR_OUTLINE}</button>`;
}

// Mahlzeit für einen Schnell-Eintrag: heute nach Uhrzeit, an anderen Tagen wie beim Speichern
function quickMeal(fav) {
  if (currentDay === toKey(new Date())) return mealByTime();
  return MEALS.includes(fav.meal) ? fav.meal : "Snacks";
}

function addFavToDay(fav, meal, day = currentDay, time = day === toKey(new Date()) ? nowTime() : MEAL_TIMES[meal]) {
  const entry = {
    id: uid(), meal, time, name: fav.name, grams: fav.grams, kcal: fav.kcal,
    protein: fav.protein, carbs: fav.carbs, fat: fav.fat, ...(fav.bls ? { bls: fav.bls } : {}),
  };
  pushEntry(day, entry);
  showDay(day);
  fav.uses = (fav.uses || 0) + 1;
  save();
  renderAll();
  return entry;
}

function chipHtml(f, editing) {
  return `<button type="button" class="quick-chip${editing ? " editing" : ""}" data-quick="${f.id}">
    <span class="quick-name">${escapeHtml(f.name)}</span>
    <span class="quick-sub">${fmt(f.grams)} g · ${fmt(f.kcal)} kcal</span>
    ${editing ? `<span class="quick-x" aria-label="Entfernen">✕</span>` : ""}
  </button>`;
}

// ---------- Schnellzugriff auf "Heute" ----------
let quickEditing = false;

function renderQuick() {
  const favs = sortedFavs();
  if (!favs.length) quickEditing = false;
  $("quickEdit").hidden = !favs.length;
  $("quickEdit").textContent = quickEditing ? "Fertig" : "Bearbeiten";
  $("quickBox").classList.toggle("editing", quickEditing);
  $("quickChips").innerHTML = favs.length
    ? favs.map((f) => chipHtml(f, quickEditing)).join("")
    : `<p class="muted small-text quick-empty">Tippe bei einem Eintrag auf ${STAR_OUTLINE}, dann kannst du ihn hier mit einem Tipp wieder eintragen.</p>`;
}

$("quickChips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-quick]");
  if (!b) return;
  const fav = state.favorites.find((f) => f.id === b.dataset.quick);
  if (!fav) return;
  if (quickEditing) {
    removeFav(fav.id);
    save();
    renderAll();
    return;
  }
  const entry = addFavToDay(fav, quickMeal(fav));
  showToast(`${fav.name} → ${entry.meal}`, () => undoEntry(entry, fav));
});

$("quickEdit").addEventListener("click", () => {
  quickEditing = !quickEditing;
  renderQuick();
});

function undoEntry(entry, fav) {
  for (const [day, list] of Object.entries(state.days)) {
    if (!list.some((x) => x.id === entry.id)) continue;
    state.days[day] = list.filter((x) => x.id !== entry.id);
    if (!state.days[day].length) delete state.days[day];
  }
  if (fav && fav.uses) fav.uses--;
  save();
  renderAll();
}

// Stern bei Einträgen
$("mealList").addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-fav]");
  if (!b) return;
  const e = (state.days[currentDay] || []).find((x) => x.id === b.dataset.fav);
  if (!e) return;
  const fav = findFav(e);
  if (fav) {
    removeFav(fav.id);
    showToast(`${e.name} aus Schnellzugriff entfernt`, () => { state.favorites.push(fav); save(); renderAll(); });
  } else {
    addFav(e);
    showToast(`★ ${e.name} gespeichert`);
  }
  save();
  renderAll();
});

// ---------- Schnellzugriff im Hinzufügen-Dialog ----------
function renderAddQuick() {
  const favs = sortedFavs();
  const box = $("addQuick");
  box.hidden = !favs.length || !!$("addSearch").value.trim();
  box.innerHTML = favs.length ? `<div class="quick-label">Schnellzugriff</div>` + favs.map((f) => chipHtml(f, false)).join("") : "";
  $("addFav").checked = false;
}

$("addSearch").addEventListener("input", () => {
  $("addQuick").hidden = !state.favorites.length || !!$("addSearch").value.trim();
});

$("addQuick").addEventListener("click", (e) => {
  const b = e.target.closest("[data-quick]");
  if (!b) return;
  const fav = state.favorites.find((f) => f.id === b.dataset.quick);
  if (!fav) return;
  const meal = addMeal;
  const { day, time } = addTarget();
  $("addDialog").close("quick");
  const entry = addFavToDay(fav, meal, day, time);
  showToast(`${fav.name} → ${meal}`, () => undoEntry(entry, fav));
});

// ---------- Kurze Meldung mit "Rückgängig" ----------
let toastTimer = null;
let toastUndo = null;

function showToast(text, undo) {
  $("toastText").textContent = text;
  toastUndo = undo || null;
  $("toastUndo").hidden = !undo;
  const t = $("toast");
  // in den obersten offenen Dialog hängen, sonst liegt die Meldung (mit „Rückgängig“) unsichtbar dahinter
  const top = [...document.querySelectorAll("dialog[open]")].pop();
  const host = top || document.body;
  if (t.parentNode !== host) host.appendChild(t);
  if (top) top.addEventListener("close", () => { if (t.parentNode === top) document.body.appendChild(t); }, { once: true });
  t.hidden = false;
  requestAnimationFrame(() => t.classList.add("show"));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, undo ? 4000 : Math.min(9000, Math.max(4000, String(text).length * 70)));
}

function hideToast() {
  const t = $("toast");
  t.classList.remove("show");
  toastUndo = null;
  setTimeout(() => { if (!t.classList.contains("show")) t.hidden = true; }, 250);
}

$("toastUndo").addEventListener("click", () => {
  const fn = toastUndo;
  hideToast();
  fn?.();
});

// ---------- Lebensmittel-Tab: Lebensmittel direkt in den Schnellzugriff ----------
// Eine Portion des Lebensmittels (Portionsgröße aus dem Dialog) wird als Favorit gespeichert.
function favFromFood(food) {
  const g = food.portion || 100;
  const k = g / 100;
  return {
    name: food.name, grams: g, kcal: round(food.kcal * k),
    protein: round((food.protein || 0) * k, 1), carbs: round((food.carbs || 0) * k, 1), fat: round((food.fat || 0) * k, 1),
  };
}

function favForFood(food) {
  return state.favorites.find((f) => f.foodId === food.id) || findFav({ name: food.name, grams: food.portion || 100 });
}

// Kleiner Stern in der Lebensmittel-Liste (wird von app.js aufgerufen)
function foodFavMark(food) {
  return favForFood(food) ? `<span class="food-star" title="Im Schnellzugriff">${STAR}</span>` : "";
}

function updateFoodFavInfo() {
  const g = Number($("foodPortion").value) || 100;
  const kcal = Math.round(((Number($("foodKcal").value) || 0) * g) / 100);
  $("foodFavInfo").textContent = `(${fmt(g)} g · ${fmt(kcal)} kcal)`;
}
["foodPortion", "foodKcal"].forEach((id) => $(id).addEventListener("input", updateFoodFavInfo));

const openFoodDialogBase = openFoodDialog;
openFoodDialog = function (food) {
  openFoodDialogBase(food);
  $("foodFav").checked = !!(food && favForFood(food));
  updateFoodFavInfo();
};

// Läuft nach dem Speichern in app.js (dort wird das Lebensmittel angelegt bzw. geändert)
$("foodDialog").addEventListener("close", () => {
  if ($("foodDialog").returnValue !== "ok") return;
  const name = $("foodName").value.trim();
  if (!name) return;
  const food = editingFoodId
    ? state.foods.find((f) => f.id === editingFoodId)
    : [...state.foods].reverse().find((f) => f.name === name);
  if (!food) return;
  const existing = favForFood(food);
  if ($("foodFav").checked) {
    if (existing) Object.assign(existing, favFromFood(food), { foodId: food.id });
    else state.favorites.push({ id: uid(), ...favFromFood(food), foodId: food.id, uses: 0 });
  } else if (existing) {
    removeFav(existing.id);
  }
  save();
  renderAll();
});

// In renderAll einklinken, damit der Schnellzugriff immer aktuell ist
const renderAllBase = renderAll;
renderAll = function () {
  renderAllBase();
  renderQuick();
};
renderAll();
