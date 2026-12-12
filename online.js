"use strict";
// Nährwerte im Internet nachschlagen (Open Food Facts) – für alles, was nicht in der eigenen Datenbank steht.
// Es wird nur der Suchbegriff gesendet, keine persönlichen Daten.

const OFF_SEARCH = "https://search.openfoodfacts.org/search";
const OFF_PRODUCT = "https://world.openfoodfacts.org/api/v2/product/";
const onlineCache = new Map();

// Produkte, die nur nach dem Gericht "schmecken", aber etwas ganz anderes sind
// (z. B. "Proteinriegel Zimtschnecke" oder "Chips mit Spiegelei-Aroma")
const OFF_NOISE = new Set(
  ("aroma geschmack geschmacksrichtung typ style riegel bar bars shake drink protein proteinbar proteinriegel backmischung " +
   "mischung chips pulver sirup tee kerze duft eis eiscreme joghurt jogurt pudding creme aufstrich bonbon bonbons " +
   "kaugummi smoothie getrank milchgetrank kuchenmischung teig tortchen cupcakes cupcake muffins").split(" ")
);

function timeoutFetch(url, ms = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { signal: ctrl.signal }).finally(() => clearTimeout(t));
}

const median = (arr) => {
  const a = [...arr].sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

// Wortstamm ohne gängige Mehrzahl-Endungen ("zimtschnecken" → "zimtschneck")
const stem = (w) => (w.length > 4 ? w.replace(/(en|er|n|e|s)$/, "") : w);

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Liefert ein Lebensmittel { name, kcal, protein, carbs, fat, portion, online: true } oder null.
// Wirft einen Fehler, wenn das Internet nicht erreichbar ist.
function lookupOnline(query) {
  query = query.trim();
  const q = normalize(query);
  if (q.length < 3) return Promise.resolve(null);
  if (onlineCache.has(q)) return onlineCache.get(q);

  const p = (async () => {
    const params = new URLSearchParams({ q: query, langs: "de", page_size: "40", fields: "code,product_name,product_name_de" });
    const res = await timeoutFetch(`${OFF_SEARCH}?${params}`);
    if (!res.ok) throw new Error("Suche fehlgeschlagen: " + res.status);
    const hits = (await res.json()).hits || [];

    // Nur Produkte, deren Name wirklich zum Suchbegriff passt – möglichst ohne Zusatzwörter
    const qWords = q.split(" ").filter((w) => w.length > 1);
    const candidates = [];
    for (const h of hits) {
      const n = normalize(h.product_name_de || h.product_name || "");
      if (!n) continue;
      const words = n.split(" ");
      if (!qWords.every((w) => n.includes(stem(w)))) continue;
      if (words.some((w) => OFF_NOISE.has(w) && !q.includes(w))) continue;
      candidates.push({ code: h.code, extra: words.length - qWords.length });
    }
    candidates.sort((a, b) => a.extra - b.extra);
    const top = candidates.slice(0, 4);
    if (!top.length) return null;

    // Nährwerte der besten Treffer laden
    const answers = await Promise.all(
      top.map((c) =>
        timeoutFetch(`${OFF_PRODUCT}${encodeURIComponent(c.code)}?fields=nutriments,serving_quantity`)
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      )
    );
    // Keine einzige Antwort → Server überlastet oder offline: Fehler statt "nicht gefunden"
    if (answers.every((a) => !a)) throw new Error("Produkte nicht erreichbar");
    const all = answers
      .map((d) => d && d.product)
      .filter(Boolean)
      .map((pr) => {
        const n = pr.nutriments || {};
        const kcal = n["energy-kcal_100g"] != null ? Number(n["energy-kcal_100g"]) : Number(n.energy_100g) / 4.184;
        return {
          kcal,
          protein: Number(n.proteins_100g) || 0,
          carbs: Number(n.carbohydrates_100g) || 0,
          fat: Number(n.fat_100g) || 0,
          serving: Number(pr.serving_quantity) || 0,
        };
      })
      .filter((x) => Number.isFinite(x.kcal) && x.kcal >= 0 && x.kcal < 900);
    // Normal nur echte Energiewerte; 0 kcal (Zero-Getränke, Wasser) nur, wenn kein Produkt Energie hat und die Makros auch ~0 sind
    const positive = all.filter((x) => x.kcal > 0);
    const products = positive.length ? positive : all.filter((x) => x.protein + x.carbs + x.fat < 1);
    if (!products.length) return null;

    // Ausreißer weglassen, dann Durchschnitt der typischen Produkte
    const sorted = products.map((x) => x.kcal).sort((a, b) => a - b);
    const mid = sorted[(sorted.length - 1) >> 1]; // echter Wert in der Mitte, damit immer mind. ein Produkt bleibt
    const typical = products.filter((x) => Math.abs(x.kcal - mid) <= Math.max(40, mid * 0.25));
    const avg = (k) => typical.reduce((s, x) => s + x[k], 0) / typical.length;
    const servings = products.map((x) => x.serving).filter((s) => s >= 10 && s <= 700);

    return {
      id: "web:" + q,
      name: capitalize(query),
      kcal: round(avg("kcal")),
      protein: round(avg("protein"), 1),
      carbs: round(avg("carbs"), 1),
      fat: round(avg("fat"), 1),
      portion: servings.length ? Math.round(median(servings)) : 100,
      online: true,
      sources: typical.length,
    };
  })();

  onlineCache.set(q, p);
  p.catch(() => onlineCache.delete(q)); // Fehler (z. B. offline) nicht merken
  return p;
}

// Online gefundenes Lebensmittel dauerhaft in die eigene Datenbank übernehmen
function rememberOnlineFood(f) {
  const existing = state.foods.find((x) => normalize(x.name) === normalize(f.name));
  if (existing) return existing;
  const food = {
    id: uid(), name: f.name, kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat, portion: f.portion, online: true,
    ...(f.bls ? { bls: f.bls } : {}),
  };
  state.foods.push(food);
  return food;
}

// =====================================================================
// USDA FoodData Central: sehr genaue, im Labor gemessene Werte für Grundlebensmittel (Gemüse, Obst, Fleisch, Reis …).
// Die Datenbank ist englisch – die KI liefert dafür einen englischen Suchbegriff ("usda").
// Ohne eigenen Key gilt der Demo-Key (nur ca. 10 Abfragen pro Stunde); mit Gratis-Key (api.data.gov) 1000 pro Stunde.
// Gesendet wird nur der Suchbegriff.
// =====================================================================

const USDA_SEARCH = "https://api.nal.usda.gov/fdc/v1/foods/search";
const USDA_KEY_STORAGE = "kalorienzaehler-usda-key";
const USDA_CACHE_STORAGE = "kalorienzaehler-usda-cache";
const usdaKey = () => localStorage.getItem(USDA_KEY_STORAGE) || "DEMO_KEY";
let usdaBlockedUntil = 0; // nach "zu viele Anfragen" eine Weile nicht mehr fragen

let usdaMem = null;
function usdaCache() {
  if (!usdaMem) { try { usdaMem = JSON.parse(localStorage.getItem(USDA_CACHE_STORAGE)) || {}; } catch { usdaMem = {}; } }
  return usdaMem;
}

// Übliche Zusätze in USDA-Namen, die nichts an der Sorte ändern ("boiled, drained, without salt")
const USDA_FILLER = new Set("boiled drained without with salt added raw cooked meat only all varieties commercial regular fresh whole".split(" "));

// Verarbeitete Produkte (Aufschnitt, Panier, Babynahrung …) nur, wenn ausdrücklich gesucht
const USDA_PROCESSED = /\b(roll|deli|luncheon|nuggets?|patt(y|ies)|breaded|batter|frozen|canned|baby|infant|fast food|restaurant|formulated|imitation|sliced, prepackaged|with added|sauce|seasoned|smoked)\b/;

// Ohne Zubereitung im Suchbegriff ist bei Fleisch, Fisch, Getreide, Nudeln und Kartoffeln die gegarte Form gemeint (so liegt es am Teller)
const USDA_STATE = /\b(raw|cooked|roasted|grilled|boiled|fried|baked|broiled|braised|steamed|stewed|scrambled|poached|toasted|dried|dry|canned|smoked)\b/;
const USDA_COOKED_DEFAULT = /\b(chicken|beef|pork|turkey|lamb|veal|duck|fish|salmon|tuna|cod|trout|pollock|shrimp|rice|pasta|spaghetti|noodles|macaroni|quinoa|couscous|bulgur|potato(es)?|lentils|chickpeas|beans|bacon|sausage|egg|eggs)\b/;
const usdaWantsCooked = (term) => !USDA_STATE.test(term) && USDA_COOKED_DEFAULT.test(term);

// Englischer Suchbegriff → { name, kcal, protein, carbs, fat } pro 100 g, oder null
async function lookupUsda(term) {
  term = String(term || "").trim().toLowerCase();
  if (term.length < 3) return null;
  const cache = usdaCache();
  // Ältere Treffer "roh" für gegarte Sachen (von vor dieser Regel, ohne Merker c) einmal neu suchen
  const stale = (v) => v && !v.c && usdaWantsCooked(term) && /\braw\b/.test(String(v.name).toLowerCase());
  if (term in cache && !stale(cache[term])) return cache[term];
  if (Date.now() < usdaBlockedUntil) return null;
  const url = `${USDA_SEARCH}?api_key=${encodeURIComponent(usdaKey())}&query=${encodeURIComponent(term)}` +
    `&dataType=${encodeURIComponent("Foundation,SR Legacy")}&pageSize=25`;
  let res;
  try {
    res = await timeoutFetch(url, 8000);
  } catch {
    return null; // offline – dann eben ohne USDA
  }
  if (res.status === 429) { usdaBlockedUntil = Date.now() + 15 * 60 * 1000; return null; }
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  const words = term.split(/[\s,]+/).filter((w) => w.length > 2);
  let found = null;
  // Bester Treffer: Hauptwort am Anfang, möglichst alle Suchwörter, möglichst wenig Zusätzliches, nichts Verarbeitetes
  const base = (w) => w.replace(/(es|s)$/, "");
  const hits = (desc) => words.filter((w) => desc.includes(base(w))).length;
  const cooked = usdaWantsCooked(term);
  const score = (d) => {
    const first = d.split(",")[0].trim();
    const extra = d.split(/[\s,()/-]+/)
      .filter((t) => t.length > 2 && !USDA_FILLER.has(t) && !words.some((w) => t.startsWith(base(w)))).length;
    return hits(d) * 10 - extra + (base(first) === base(words[0]) ? 6 : 0) - (USDA_PROCESSED.test(d) && !USDA_PROCESSED.test(term) ? 40 : 0)
      - (cooked && /\braw\b/.test(d) ? 8 : 0);
  };
  const ranked = (data?.foods || [])
    .map((f) => ({ f, d: f.description.toLowerCase() }))
    .filter((x) => words.length && x.d.includes(base(words[0])) && hits(x.d) >= Math.max(1, words.length - 1))
    .sort((a, b) => score(b.d) - score(a.d));
  for (const { f } of ranked) {
    const n = (...ids) => {
      for (const id of ids) {
        const x = f.foodNutrients.find((v) => v.nutrientId === id || v.nutrientNumber === String(id));
        if (x && x.value != null) return x.value;
      }
      return null;
    };
    const protein = n(1003, 203) ?? 0, fat = n(1004, 204) ?? 0, carbs = n(1005, 205) ?? 0;
    const kcal = n(1008, 208) ?? n(2048, 958) ?? n(2047, 957) ?? Math.round(protein * 4 + carbs * 4 + fat * 9);
    found = { name: f.description, kcal: Math.round(kcal), protein: round(protein, 1), carbs: round(carbs, 1), fat: round(fat, 1), fdcId: f.fdcId, c: 1 };
    break;
  }
  cache[term] = found;
  const keys = Object.keys(cache);
  if (keys.length > 400) delete cache[keys[0]];
  localStorage.setItem(USDA_CACHE_STORAGE, JSON.stringify(cache));
  return found;
}

/**
 * KI-Ergebnisse (pro 100 g) mit USDA-Werten verbessern, wo die KI einen Suchbegriff geliefert hat.
 * Die Menge (Gramm) bleibt von der KI; nur die Nährwerte pro 100 g kommen aus der USDA-Datenbank.
 * Zur Sicherheit nur, wenn die Kalorien grob zusammenpassen (sonst war der Suchbegriff wohl daneben).
 */
async function refineWithUsda(items) {
  await Promise.all((items || []).map(async (x) => {
    if (!x || !x.usda) return;
    const u = await lookupUsda(x.usda);
    if (!u) return;
    // Plausibel? Kalorien und Eiweiß/Fett dürfen nicht völlig anders sein als die KI-Schätzung
    const near = (a, b, lo, hi) => (b < 3 && a < 6) || (b > 0 && a / b > lo && a / b < hi);
    const ok = (x.kcal > 0 ? near(u.kcal, x.kcal, 0.6, 1.7) : u.kcal < 40) &&
      near(u.protein, x.protein, 0.55, 1.8) && near(u.fat, x.fat, 0.3, 3);
    if (!ok) return;
    Object.assign(x, { kcal: u.kcal, protein: u.protein, carbs: u.carbs, fat: u.fat, source: "usda", usdaName: u.name });
  }));
  return items;
}
