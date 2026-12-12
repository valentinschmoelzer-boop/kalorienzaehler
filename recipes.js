"use strict";
// Rezept-Rechner: Selbstgekochtes genau berechnen.
// Zutaten roh eintragen (mit Gramm) → fertiges Essen wiegen → die App rechnet die Werte pro 100 g und pro Portion aus.
// Das Rezept wird wie ein Lebensmittel gespeichert; beim Eintragen wiegt man nur noch seine Portion.

let recipeItems = [];
let recipeEditId = null;
let recipeSeq = 0;

const COOKED = /gekocht|gegart|gebraten|gedünstet|zubereitet/i;

function rId() { return Math.random().toString(36).slice(2, 9); }

// Zutat ist gefunden → Werte übernehmen
function recipeSetFood(it, food, src) {
  setItemFood(it, food, src);
  // "300 g Reis": beim ersten Treffer wird die Anzahl auf 1 gesetzt – bei erneuter Suche (roh statt gekocht) die Gramm behalten
  if (it.exactGrams) { it.grams = it.per1 = it.exactGrams; it.count = 1; }
  else if (EXACT_UNITS.has(it.unitName)) it.exactGrams = it.grams;
  it.name = src === "db" ? food.name : it.label;
}

// Gekochte Werte für rohe Zutaten vermeiden ("300 g Reis" ≠ "Reis gekocht")
function rawVariant(it) {
  if (!it.food || !COOKED.test(it.food.name) || COOKED.test(it.raw)) return true;
  for (const suffix of [" roh", " trocken", " ungekocht"]) {
    const hit = findFood(it.query + suffix);
    if (hit && hit.good && !COOKED.test(hit.food.name)) { recipeSetFood(it, hit.food, "db"); return true; }
  }
  it.status = "pending";
  it.food = null;
  it.raw = it.raw + " (roh, ungekocht)";
  return false;
}

function addRecipeText(text) {
  const parsed = parseMealText(text);
  if (!parsed.length) return;
  const seq = recipeSeq;
  const fresh = parsed.map((it) => {
    it.rid = rId();
    if (it.status === "ok" && EXACT_UNITS.has(it.unitName)) it.exactGrams = it.grams;
    if (it.status === "ok") { it.name = it.food.name; rawVariant(it); }
    return it;
  });
  recipeItems.push(...fresh);
  const open = fresh.filter((it) => it.status === "pending");
  renderRecipe();
  if (open.length) researchRecipe(open, seq);
}

async function researchRecipe(items, seq) {
  items.forEach((it) => { it.status = "loading"; });
  renderRecipe();
  if (window.aiChat?.isOn()) {
    const res = await window.aiChat.estimate(items.map((it) => it.raw));
    if (seq !== recipeSeq) return;
    items.forEach((it, i) => {
      const x = res.items[i];
      if (x && x.grams > 0) { setAiFood(it, x); it.name = x.name || it.label; }
    });
  }
  for (const it of items.filter((x) => x.status !== "ok")) {
    // Grundzutaten zuerst in der Nährwertdatenbank (BLS, offline) als rohe Variante suchen
    const bls = typeof blsSearch === "function" && typeof blsToFood === "function" ? blsSearch(it.label + " roh", 1)[0] : null;
    if (bls) { recipeSetFood(it, blsToFood(bls), "bls"); it.name = bls.name; continue; }
    try {
      const f = await lookupOnline(it.label);
      if (seq !== recipeSeq) return;
      if (f) recipeSetFood(it, f, "web");
      else if (it.fallback) recipeSetFood(it, it.fallback, "db");
      else it.status = "missing";
    } catch {
      if (it.fallback) recipeSetFood(it, it.fallback, "db");
      else it.status = "missing";
    }
  }
  if (seq === recipeSeq) renderRecipe();
}

function recipeTotals() {
  const ok = recipeItems.filter((it) => it.status === "ok");
  const sum = { kcal: 0, protein: 0, carbs: 0, fat: 0, grams: 0 };
  for (const it of ok) {
    const f = it.grams / 100;
    sum.kcal += it.food.kcal * f;
    sum.protein += (it.food.protein || 0) * f;
    sum.carbs += (it.food.carbs || 0) * f;
    sum.fat += (it.food.fat || 0) * f;
    sum.grams += it.grams;
  }
  const total = Number($("recipeTotal").value) || sum.grams;
  const portions = Math.max(1, Number($("recipePortions").value) || 1);
  const per100 = (v) => (total ? (v * 100) / total : 0);
  return { ok, sum, total, portions, portion: Math.round(total / portions),
    p100: { kcal: per100(sum.kcal), protein: per100(sum.protein), carbs: per100(sum.carbs), fat: per100(sum.fat) } };
}

function recipeRow(it) {
  const del = `<button type="button" class="del-btn" data-rdel="${it.rid}" aria-label="Entfernen">✕</button>`;
  if (it.status === "loading" || it.status === "pending") {
    return `<li class="loading"><div class="item-main"><div class="item-name">${escapeHtml(it.label)}</div><div class="item-sub">Wird gesucht …</div></div>${del}</li>`;
  }
  if (it.status !== "ok") {
    return `<li class="miss"><div class="item-main"><div class="item-name">„${escapeHtml(it.label)}“</div>
      <div class="item-sub">Nicht gefunden – genauer schreiben (z. B. „200 g Kürbis Hokkaido“)</div></div>${del}</li>`;
  }
  const badge = it.src === "ai" ? ` <span class="src ai">KI</span>` : it.src === "usda" ? ` <span class="src usda">USDA</span>` : it.src === "bls" ? ` <span class="src bls">BLS</span>`
    : it.src === "web" ? ` <span class="src web">Internet</span>` : "";
  return `<li class="meal-item">
    <div class="item-main"><div class="item-name">${escapeHtml(it.name || it.label)}${badge}</div>
    <div class="item-sub" data-rsub="${it.rid}">${fmt((it.food.kcal * it.grams) / 100)} kcal · ${fmt(it.food.kcal)} kcal / 100 g</div></div>
    <label class="grams-label"><input class="input grams" data-rg="${it.rid}" type="number" inputmode="numeric" min="1" value="${it.grams}" aria-label="Menge in g" /> g</label>
    ${del}
  </li>`;
}

function renderRecipeSum() {
  const t = recipeTotals();
  const loading = recipeItems.some((it) => it.status === "loading" || it.status === "pending");
  const missing = recipeItems.filter((it) => it.status === "missing" || it.status === "offline").length;
  $("recipeTotal").placeholder = t.sum.grams ? `${fmt(t.sum.grams)} (Summe)` : "Summe der Zutaten";
  $("recipeSave").disabled = loading || !t.ok.length;
  if (!t.ok.length) { $("recipeSum").innerHTML = loading ? "Zutaten werden gesucht …" : ""; return; }
  const n = (v) => fmtCount(round(v, 1));
  $("recipeSum").innerHTML =
    `Ganzes Rezept: <strong>${fmt(t.sum.kcal)} kcal</strong> · ${fmt(t.total)} g<br>` +
    `Pro 100 g: <strong>${fmt(t.p100.kcal)} kcal</strong> · E ${n(t.p100.protein)} · K ${n(t.p100.carbs)} · F ${n(t.p100.fat)} g<br>` +
    (t.portions > 1 ? `Pro Portion (${fmt(t.portion)} g): <strong>${fmt(t.sum.kcal / t.portions)} kcal</strong>` : "") +
    (loading ? `<br><span class="muted">Einige Zutaten werden noch gesucht …</span>` : "") +
    (missing ? `<br><span class="muted">⚠️ ${missing} ${missing === 1 ? "Zutat fehlt" : "Zutaten fehlen"} in der Rechnung (nicht gefunden)</span>` : "");
}

function renderRecipe() {
  $("recipeList").innerHTML = recipeItems.map(recipeRow).join("");
  renderRecipeSum();
}

function openRecipeDialog(food) {
  recipeSeq++;
  recipeEditId = food ? food.id : null;
  $("recipeTitle").textContent = food ? "Rezept bearbeiten" : "Rezept berechnen";
  $("recipeDelete").hidden = !food;
  $("recipeName").value = food?.name || "";
  $("recipeAdd").value = "";
  $("recipeTotal").value = food?.recipe?.total || "";
  $("recipePortions").value = food?.recipe?.portions || 1;
  recipeItems = (food?.recipe?.ingredients || []).map((x) => ({
    rid: rId(), raw: x.raw || x.name, label: x.name, name: x.name, status: "ok", src: x.src || "db",
    grams: x.grams, count: 1, per1: x.grams, unit: "Portion",
    food: { name: x.name, kcal: x.kcal, protein: x.protein, carbs: x.carbs, fat: x.fat, portion: x.grams },
  }));
  renderRecipe();
  $("recipeDialog").returnValue = "";
  $("recipeDialog").showModal();
}

$("newRecipeBtn").addEventListener("click", () => openRecipeDialog(null));

// Rezepte in der Lebensmittel-Liste öffnen den Rezept-Rechner statt des normalen Dialogs
const openFoodDialogBeforeRecipe = openFoodDialog;
openFoodDialog = function (food) {
  if (food?.recipe) return openRecipeDialog(food);
  openFoodDialogBeforeRecipe(food);
};

function addFromInput() {
  const text = $("recipeAdd").value.trim();
  if (!text) return;
  $("recipeAdd").value = "";
  addRecipeText(text);
  $("recipeAdd").focus();
}
$("recipeAddBtn").addEventListener("click", addFromInput);
$("recipeAdd").addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  addFromInput();
});

$("recipeList").addEventListener("click", (e) => {
  const b = e.target.closest("[data-rdel]");
  if (!b) return;
  recipeItems = recipeItems.filter((it) => it.rid !== b.dataset.rdel);
  renderRecipe();
});

$("recipeList").addEventListener("input", (e) => {
  const inp = e.target.closest("[data-rg]");
  if (!inp) return;
  const it = recipeItems.find((x) => x.rid === inp.dataset.rg);
  if (!it) return;
  it.grams = Math.max(1, Number(inp.value) || 1);
  const sub = $("recipeList").querySelector(`[data-rsub="${it.rid}"]`);
  if (sub) sub.textContent = `${fmt((it.food.kcal * it.grams) / 100)} kcal · ${fmt(it.food.kcal)} kcal / 100 g`;
  renderRecipeSum();
});

["recipeTotal", "recipePortions"].forEach((id) => $(id).addEventListener("input", renderRecipeSum));

$("recipeDialog").addEventListener("close", () => {
  const rv = $("recipeDialog").returnValue;
  recipeSeq++;
  if (rv === "delete" && recipeEditId) {
    if (!confirm("Dieses Rezept wirklich löschen?")) return;
    state.foods = state.foods.filter((f) => f.id !== recipeEditId);
  } else if (rv === "ok") {
    const name = $("recipeName").value.trim();
    const t = recipeTotals();
    if (!name || !t.ok.length) return;
    const food = {
      id: recipeEditId || uid(),
      name,
      kcal: Math.round(t.p100.kcal),
      protein: round(t.p100.protein, 1),
      carbs: round(t.p100.carbs, 1),
      fat: round(t.p100.fat, 1),
      portion: Math.max(1, t.portion),
      recipe: {
        ingredients: t.ok.map((it) => ({
          raw: it.raw, name: it.name || it.label, grams: it.grams, src: it.src,
          kcal: it.food.kcal, protein: it.food.protein || 0, carbs: it.food.carbs || 0, fat: it.food.fat || 0,
        })),
        total: Number($("recipeTotal").value) || null,
        portions: t.portions,
      },
    };
    const i = state.foods.findIndex((f) => f.id === food.id);
    if (i >= 0) state.foods[i] = food;
    else state.foods.push(food);
    if (typeof showToast === "function") showToast(`Rezept „${name}“ gespeichert · ${fmt(food.kcal)} kcal / 100 g`);
  } else return;
  save();
  renderFoodDb();
});

// ---------- Einstellungen: eigener Key für die USDA-Datenbank ----------
function renderUsda(msg) {
  const has = !!localStorage.getItem(USDA_KEY_STORAGE);
  $("usdaStatus").textContent = has ? "Eigener Key" : "Demo";
  $("usdaStatus").classList.toggle("on", has);
  $("usdaKey").value = "";
  $("usdaKey").placeholder = has ? "Key gespeichert ••••••••" : "Key einfügen";
  $("usdaRemoveRow").hidden = !has;
  $("usdaHint").innerHTML = msg || (has ? "✓ Eigener Key aktiv – 1000 Abfragen pro Stunde." : "");
}

$("usdaForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const key = $("usdaKey").value.trim();
  if (!key) return $("usdaKey").focus();
  const btn = $("usdaForm").querySelector("button");
  btn.disabled = true;
  btn.textContent = "Prüfe …";
  let ok = false;
  try {
    const r = await timeoutFetch(`${USDA_SEARCH}?api_key=${encodeURIComponent(key)}&query=apple&pageSize=1`, 8000);
    ok = r.ok;
  } catch {}
  btn.disabled = false;
  btn.textContent = "Speichern";
  if (!ok) {
    renderUsda(`<span style="color:var(--danger)">Der Key funktioniert nicht – bitte genau so einfügen, wie er in der Mail steht.</span>`);
    $("usdaKey").value = key;
    return;
  }
  localStorage.setItem(USDA_KEY_STORAGE, key);
  usdaBlockedUntil = 0;
  renderUsda("✓ Key gespeichert – jetzt sind 1000 Abfragen pro Stunde möglich.");
});

$("usdaRemove").addEventListener("click", () => {
  localStorage.removeItem(USDA_KEY_STORAGE);
  renderUsda("Key entfernt – es gilt wieder der Demo-Key.");
});

renderUsda();
