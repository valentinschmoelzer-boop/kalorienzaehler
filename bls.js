"use strict";
// Bundeslebensmittelschlüssel (BLS 4.0) – die offizielle deutsche Nährwertdatenbank mit 7.140 Lebensmitteln und Gerichten,
// je nach Zubereitung (roh, gekocht, gebraten …), großteils im Labor gemessen.
// Quelle: Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0 – Deutsche Nährstoffdatenbank.
// Karlsruhe. DOI: 10.25826/Data20251217-134202-0 · Lizenz: CC BY 4.0
// Die Daten liegen in data/bls.json: [Code, Name, kcal, Eiweiß, Kohlenhydrate, Fett, Ballaststoffe, Zucker] je 100 g.

let blsData = null;
let blsPromise = null;

// Österreichische und umgangssprachliche Wörter → Begriffe, wie sie im BLS stehen.
// "a|b" = eines von beiden muss passen, Leerzeichen = mehrere Wörter, "" = Wort ignorieren.
const BLS_SYNONYMS = {
  topfen: "speisequark", magertopfen: "speisequark magerstufe", haferflocken: "hafer flocken",
  leberkas: "leberkase|fleischkase", leberkase: "leberkase|fleischkase", leberkassemmel: "fleischkase brotchen", paradeiser: "tomate", paradeisern: "tomate", erdapfel: "kartoffel", erdaepfel: "kartoffel", erdapfeln: "kartoffel",
  semmel: "semmel|brotchen", semmeln: "semmel|brotchen", weckerl: "brotchen", kipferl: "hornchen|kipferl",
  faschiertes: "hackfleisch", faschierte: "hackfleisch", faschierter: "hackfleisch",
  obers: "schlagsahne", schlagobers: "schlagsahne", rahm: "schlagsahne|sauerrahm|rahm", karfiol: "blumenkohl", marille: "aprikose", marillen: "aprikose",
  kren: "meerrettich", fisolen: "bohne", germ: "hefe", powidl: "pflaumenmus", ribisel: "johannisbeere", ribiseln: "johannisbeere",
  kohlsprossen: "rosenkohl", melanzani: "aubergine", eierschwammerl: "pfifferling", hauptelsalat: "kopfsalat",
  vogerlsalat: "feldsalat", palatschinke: "pfannkuchen", palatschinken: "pfannkuchen", knodel: "knodel|kloss",
  huhn: "hahnchen|huhn", huhner: "hahnchen|huhn", huhnerbrust: "hahnchen brust", hendl: "hahnchen", backhendl: "hahnchen paniert",
  hendlbrust: "hahnchen brust", hahnchenbrust: "hahnchen brust", chicken: "hahnchen", putenbrust: "pute brust", truthahn: "pute",
  rindfleisch: "rind", schweinefleisch: "schwein", kalbfleisch: "kalb",
  nudeln: "nudel|teigwaren", nudel: "nudel|teigwaren", pasta: "teigwaren", spaghetti: "spaghetti|teigwaren", penne: "teigwaren",
  eierspeis: "ruhrei", ei: "huhnerei|ei", eier: "huhnerei|ei", jogurt: "joghurt",
  pommes: "pommes", fritten: "pommes", zuckerl: "bonbon", kas: "kase",
  bolognese: "bologneser|bolognese",
  kartoffelknodel: "kartoffelkloss", kartoffelknodeln: "kartoffelkloss", erdapfelknodel: "kartoffelkloss", schweinsbraten: "schweinebraten", rindsbraten: "rinderbraten|rind braten", rindsuppe: "rinderbruhe|rindfleischsuppe", kalbsbraten: "kalbsbraten|kalb braten",
  knodl: "knodel|kloss", nockerl: "spatzle|nockerl", kasnocken: "kase spatzle", kasspatzle: "kase spatzle", kaspressknodel: "kase knodel|kloss", sackerl: "", stuck: "", portion: "", teller: "", glas: "", schussel: "",
  // Würstel, Pilze, Brot – österreichisch und umgangssprachlich
  wurstel: "wurstchen|wurst", wurschtl: "wurstchen|wurst", mini: "", miniwurstchen: "cocktailwurstchen", schwammerl: "pilz|champignon", pilze: "pilz|champignon",
  marmelade: "konfiture|marmelade", tomatensauce: "tomatensosse|tomatensauce", tomatensosse: "tomatensosse|tomatensauce",
  // Englische Namen (Frühstück, Fast Food)
  baked: "", beans: "bohne", bean: "bohne", bacon: "fruhstucksspeck", sausage: "wurstchen|wurst", sausages: "wurstchen|wurst",
  ham: "schinken", scrambled: "ruhrei", fried: "gebraten", egg: "huhnerei|ei", eggs: "huhnerei|ei", toast: "toast", mushroom: "champignon",
  mushrooms: "champignon", hash: "kartoffelpuffer|rosti", browns: "", brown: "", pancake: "pfannkuchen", pancakes: "pfannkuchen",
  jam: "konfiture", honey: "honig", cheese: "kase", bread: "brot", beef: "rind", pork: "schwein", fries: "pommes", in: "", with: "", and: "",
  // Häufige Foto-Namen, die im BLS anders heißen
  brokkoli: "broccoli", basmatireis: "reis", jasminreis: "reis", langkornreis: "reis", naturreis: "reis unpoliert", vollkornreis: "reis unpoliert",
  rotkraut: "rotkohl", blaukraut: "rotkohl", weisskraut: "weisskohl", milch: "vollmilch|milch",
  rahmsauce: "sahne sauce|sosse", obersauce: "sahne sauce|sosse", oberssauce: "sahne sauce|sosse", sahnesosse: "sahne sauce|sosse",
  huhnerkeule: "hahnchen keule|schenkel|unterschenkel", hahnchenkeule: "hahnchen keule|schenkel|unterschenkel", hendlhaxe: "hahnchen keule|schenkel|unterschenkel",
  hendlhaxen: "hahnchen keule|schenkel|unterschenkel", hendlkeule: "hahnchen keule|schenkel|unterschenkel", hahnchenschenkel: "hahnchen keule|schenkel|unterschenkel",
  chickenwings: "hahnchen flugel", hahnchenflugel: "hahnchen flugel", speckstreifen: "fruhstucksspeck", baconstreifen: "fruhstucksspeck",
  fischfilet: "seelachs|kabeljau|dorsch|fisch", laibchen: "frikadelle", fleischlaibchen: "frikadelle", fleischpflanzerl: "frikadelle",
  frikadellen: "frikadelle", kartoffelbrei: "kartoffelpuree|kartoffelbrei", puree: "kartoffelpuree|puree", erdapfelpuree: "kartoffelpuree",
  ungekocht: "roh", trocken: "trocken|roh",
};

// Österreichische Vorsilben in zusammengesetzten Wörtern ("Erdäpfelsalat" → "Kartoffelsalat", "Topfenstrudel" → "Quarkstrudel")
const BLS_PREFIX = [["erdapfel", "kartoffel"], ["erdaepfel", "kartoffel"], ["paradeiser", "tomaten"], ["topfen", "quark"],
  ["schwammerl", "pilz"], ["karfiol", "blumenkohl"], ["marillen", "aprikosen"], ["marille", "aprikose"], ["ribisel", "johannisbeer"], ["kren", "meerrettich"],
  ["fisolen", "bohnen"], ["melanzani", "auberginen"], ["kohlsprossen", "rosenkohl"]];

// Mehrwort-Begriffe zuerst ersetzen ("Baked Beans" = Bohnen in Tomatensoße, "Mini-Wiener" = Cocktailwürstchen)
const BLS_PHRASES = [
  [/\bbaked beans?\b/g, "bohne tomatensosse"],
  [/\bscrambled eggs?\b/g, "ruhrei"],
  [/\bfried eggs?\b/g, "spiegelei"],
  [/\bhash browns?\b/g, "kartoffelpuffer"],
  [/\b(\w*wein|sekt|prosecco|sherry|riesling|veltliner)\b(.*?)\s*\btrocken\w*/g, "$1$2"], // "Wein trocken" ≠ roh
  [/\btrocken\w*\s+(\w*wein|sekt)\b/g, "$1"],
  [/\b(schlag)?obers( sahne)?\b|\bschlagsahne\b/g, "schlagsahne"], // nicht "Sahne-Käsesauce"
  [/\b(mini|party|cocktail) (wiener|frankfurter|wurstchen|wurstel|wurstl|wurschtl|sausages?)( wurstchen| wurstel)?\b/g, "cocktailwurstchen"],
];

const blsStem = (w) => (w.length > 4 ? w.replace(/(en|er|n|e|s)$/, "") : w);

// Text → Liste von Suchwörtern; jedes Suchwort ist eine Liste von Alternativen
function blsTokens(text) {
  const out = [];
  let t = normalize(text);
  for (const [re, rep] of BLS_PHRASES) t = t.replace(re, rep);
  for (let w of t.split(" ").filter(Boolean)) {
    if (!(w in BLS_SYNONYMS)) {
      const pre = BLS_PREFIX.find(([p]) => w.startsWith(p) && w.length > p.length + 2);
      if (pre) w = pre[1] + w.slice(pre[0].length);
    }
    const syn = BLS_SYNONYMS[w];
    if (syn === "") continue;
    if (/^\d/.test(w)) continue; // Mengen ("200", "g") gehören nicht zum Namen
    // "Sauce" und "Soße" stehen beide im BLS ("Rahmsauce", "Tomatensoße")
    const sauce = !syn && /(sauce|sosse)$/.test(w) ? `${w.replace(/(sauce|sosse)$/, "sauce")}|${w.replace(/(sauce|sosse)$/, "sosse")}` : null;
    for (const part of (syn ?? sauce ?? w).split(" ")) if (part.length > 1 || syn) out.push(part.split("|"));
  }
  return out.filter((alts) => !(alts.length === 1 && /^(g|kg|ml|l|el|tl|mit|und|ohne)$/.test(alts[0])));
}

function loadBls() {
  if (blsData) return Promise.resolve(blsData);
  blsPromise ||= fetch("data/bls.json")
    .then((r) => r.json())
    .then((rows) => {
      blsData = rows.map(([code, name, kcal, protein, carbs, fat, fiber, sugar]) => {
        const n = normalize(name);
        return { code, name, kcal, protein, carbs, fat, fiber, sugar, n, words: n.split(" "), comp: /^[^\s,()\/]+-/.test(name) }; // comp: "Apfel-Möhren-Rohkost"
      });
      return blsData;
    })
    .catch((err) => { blsPromise = null; throw err; });
  return blsPromise;
}

// Zubereitungen – nur bevorzugen, wenn sie auch gesucht wurden
const BLS_PREP = /\b(roh|gekocht|gebraten|gegrillt|gedunstet|gedampft|frittiert|paniert|getrocknet|konserve|tiefgefroren|mariniert|gerauchert|geschmort|uberbacken|gebacken|pochiert)\b/;

// Essen auf dem Teller ist fast immer zubereitet: Bei Getreide, Teigwaren/Eiern, Hülsenfrüchten, Kartoffeln/Pilzen, Fisch, Fleisch und
// Geflügel gegarte Varianten vor rohen; Mehl, Pulver, Getrocknetes und Trockenprodukte nur, wenn danach gesucht wird.
const BLS_COOK_GROUP = /^[CEHKTUV]/;
const BLS_COOKED = /\b(gekocht|gegart|gedunstet|gedampft|gegrillt|gebraten|gebacken|geschmort|pochiert|frittiert|zubereitet)\b/;
const BLS_DRY = /\b(mehl|starke|griess|kleie|pulver|instantpulver|instant|trockenprodukt|getrocknet|konzentrat|reif|trockenmasse)\b/;
const BLS_DRY_WANTED = /mehl|starke|griess|kleie|pulver|instant|trocken|getrocknet|konzentrat|reif/;
const BLS_RAW_WANTED = /\b(roh|ungekocht|ungegart|raw|tatar|tartar|sushi|sashimi|carpaccio|ceviche|mett)\b/;

/** Passt der BLS-Eintrag zu etwas, das so gegessen wird? (kein rohes Fleisch, kein Mehl, keine getrockneten Bohnen …) */
function blsServedOk(f, name) {
  const q = normalize(name || "");
  if (BLS_DRY.test(f.n) && !BLS_DRY_WANTED.test(q)) return false;
  if (BLS_COOK_GROUP.test(f.code) && /\broh\b/.test(f.n) && !BLS_RAW_WANTED.test(q)) return false;
  return true;
}

// Wie gut passt ein Suchwort (mit Alternativen) zu einem Wort aus dem Namen? 0 = gar nicht
function blsWordScore(alts, w) {
  let best = 0;
  for (const a of alts) {
    const s = blsStem(a);
    if (w === a || blsStem(w) === s) best = Math.max(best, 6);
    else if (w.startsWith(s)) best = Math.max(best, 3.5 - Math.min(2, (w.length - s.length) * 0.15));
    else if (s.length >= 4 && w.includes(s)) best = Math.max(best, 2.5);
    // BLS-Wort steckt im Suchwort: nur als Hauptwort am Ende ("Kartoffelpüree" → "Püree") oder wenn es lang ist –
    // sonst findet "Erdäpfelpüree" Äpfel und "Speckstreifen" reife Bohnen
    else if (w.length >= 4 && (a.endsWith(w) || (w.length >= 6 && s.includes(blsStem(w))))) best = Math.max(best, 2);
  }
  return best;
}

/**
 * Suche im BLS. Liefert die besten Einträge (sortiert) – leer, solange die Daten noch nicht geladen sind.
 * Jedes Suchwort muss vorkommen (auch als Teil eines Wortes, z. B. "brotchen" in "Weizenbrötchen", "risotto" in "Kürbisrisotto").
 * loose: findet die strenge Suche nichts, werden unbekannte Wörter bzw. je ein Wort weggelassen
 * ("Mini Wiener Würstchen" → "Cocktailwürstchen" und "Wiener Würstchen") – nur für den KI-Abgleich, der falsche Treffer verwerfen kann.
 */
function blsSearch(text, limit = 8, { loose = false, served = false } = {}) {
  if (!blsData) { loadBls().catch(() => {}); return []; }
  const q = blsTokens(text);
  if (!q.length) return [];
  const opt = { served, dryWanted: BLS_DRY_WANTED.test(normalize(text)) };
  let res = blsRank(q, opt);
  if (!res.length && loose && q.length > 1) {
    const known = q.filter((alts) => blsData.some((f) => f.words.some((w) => blsWordScore(alts, w) > 0)));
    if (known.length && known.length < q.length) res = blsRank(known, opt);
    if (!res.length && known.length > 1) {
      const best = new Map();
      known.forEach((_, i) => {
        for (const r of blsRank(known.filter((__, j) => j !== i), opt)) if (!(best.get(r.f)?.score >= r.score)) best.set(r.f, r);
      });
      res = [...best.values()].sort((a, b) => b.score - a.score);
    }
  }
  return res.slice(0, limit).map((x) => x.f);
}

// Variante "ohne Fett" (wenn das Bratfett extra gezählt wird); Eierspeisen → "Hühnerei gebraten ohne Fett"
function blsFatFree(text, limit = 4) {
  if (!blsData) return [];
  if (/\b(ruhrei|spiegelei|spiegeleier|eierspeis|eierspeise|omelett|omelette|ei|eier|egg|eggs)\b/.test(normalize(text))) {
    return blsData.filter((f) => f.code === "E111182");
  }
  return blsSearch(text, 40).filter((f) => /ohne fett/.test(f.n)).slice(0, limit);
}

// Strenge Suche: alle Suchwörter müssen vorkommen → [{ f, score }] sortiert
function blsRank(q, { served = false, dryWanted = false } = {}) {
  const wantsPrep = q.some((alts) => alts.some((w) => BLS_PREP.test(w)));
  const wordScore = blsWordScore;
  const res = [];
  for (const f of blsData) {
    let score = 0, ok = true;
    for (const alts of q) {
      let best = 0, first = false;
      f.words.forEach((w, i) => {
        const sc = wordScore(alts, w);
        if (sc > best) { best = sc; first = i === 0 && !f.comp; }
      });
      if (!best) { ok = false; break; }
      score += best + (first ? 3 : 0);
    }
    if (!ok) continue;
    if (!dryWanted && BLS_DRY.test(f.n) && (served || !/\breif\b/.test(f.n))) score -= 4;
    if (wantsPrep) {
      // gesuchte Zubereitung zählt schon über die Suchwörter
    } else if (served && BLS_COOK_GROUP.test(f.code)) {
      score += /\broh\b/.test(f.n) ? -2 : BLS_COOKED.test(f.n) ? 1.5 : 0;
    } else if (served && /^[GXYW]/.test(f.code)) {
      // Gemüse, Gerichte, Wurst: roh oder gegart – entscheidet die KI anhand der Kalorien
    } else {
      score += /\broh\b/.test(f.n) ? 1.5 : BLS_PREP.test(f.n) ? -1 : 0;
    }
    score -= f.words.length * 0.3;
    res.push({ f, score });
  }
  return res.sort((a, b) => b.score - a.score);
}

const blsByCode = (code) => blsData?.find((f) => f.code === code) || null;

// BLS-Eintrag → Lebensmittel für die App (Portion unbekannt → 100 g)
function blsToFood(f, portion = 100) {
  return { name: f.name, kcal: Math.round(f.kcal), protein: f.protein, carbs: f.carbs, fat: f.fat, portion, bls: f.code };
}

// Schon beim Start im Hintergrund laden (ca. 160 KB übertragen), damit die Suche sofort klappt
loadBls().then(() => {
  // Wurde schon getippt, bevor die Daten da waren → Vorschläge / Mahlzeit-Erkennung neu auswerten
  const inp = document.getElementById("addSearch");
  if (!inp || !document.getElementById("addDialog")?.open || inp.value.trim().length < 2) return;
  if (typeof mealForced !== "undefined" && mealForced) return;
  if (typeof isMealMode === "function" && isMealMode() && typeof hasPhotoItems === "function" && hasPhotoItems()) return;
  inp.dispatchEvent(new Event("input"));
}).catch(() => {});
