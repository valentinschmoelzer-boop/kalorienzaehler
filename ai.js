// Echte KI für den Ernährungs-Chat: Puter.js – kostenlos, ohne Key.
// Man meldet sich einmal mit einem Gratis-Puter-Konto an (Ziele → Erweitert).

const PUTER_FLAG = "kalorienzaehler-puter"; // "1", sobald man bei Puter angemeldet ist
const PUTER_MODEL = "gpt-6-luna"; // kann Text und Fotos

// Fester Teil – bleibt gleich, damit er zwischengespeichert (gecacht) werden kann
const SYSTEM_PROMPT = `Du bist der Ernährungs-Assistent in einer Kalorienzähler-App. Du sprichst mit genau einer Person: der Nutzerin oder dem Nutzer dieser App.

So antwortest du:
- In der Sprache der Person (meist Deutsch, gern mit österreichischen Begriffen wie Topfen, Paradeiser, Erdäpfel, Semmel), freundlich, per Du.
- Kurz und konkret: meist 2–6 Sätze oder eine kurze Liste. Länger nur, wenn ausdrücklich danach gefragt wird.
- Mit Zahlen, wo es hilft (kcal, g Eiweiß/Kohlenhydrate/Fett), als realistische Schätzung für übliche Portionen. Sag dazu, wenn ein Wert stark schwankt.
- Nutze die Daten aus "App-Daten" (Ziele, heutige Einträge, Verlauf, Gewicht), um persönlich zu antworten – z. B. wie viele Kalorien heute noch übrig sind oder wie viel Eiweiß fehlt. Erfinde keine Einträge, die dort nicht stehen.
- Einfaches Markdown ist erlaubt: **fett**, Listen mit "- " oder "1. ". Keine Tabellen, keine Überschriften.
- Einträge in der App machst du nicht selbst. Wenn jemand etwas eintragen will, sag: einfach "Ich hatte …" in den Chat schreiben oder den +-Knopf benutzen.

Fachlich:
- Halte dich an anerkannte Empfehlungen (z. B. DGE/ÖGE, WHO, EFSA) und an den Stand der Ernährungsforschung. Keine Mythen, keine Wundermittel.
- Keine medizinischen Diagnosen. Bei Krankheiten, Schwangerschaft, Medikamenten oder Beschwerden: allgemeine Hinweise geben und zu Ärztin/Arzt oder Ernährungsberatung raten.
- Rate nie zu weniger als 1200 kcal (Frauen) bzw. 1500 kcal (Männer) pro Tag oder zu mehr als etwa 1 % Körpergewicht Verlust pro Woche.
- Wenn jemand Anzeichen einer Essstörung zeigt (Hungern, Erbrechen, Abführmittel, große Angst vor dem Essen): einfühlsam reagieren, keine Diät-Tipps geben und auf Hilfe hinweisen – in Österreich die Hotline für Essstörungen 0800 20 11 20 (kostenlos, anonym) und die Telefonseelsorge 142.
- Bleib beim Thema Ernährung, Essen, Trinken, Gewicht, Bewegung und Gesundheit. Bei völlig anderen Themen höflich zurück zum Thema lenken.`;

const isOn = () => localStorage.getItem(PUTER_FLAG) === "1";

// ---------------------------------------------------------------------
// Puter.js (kostenlos, mit Gratis-Puter-Konto). Das Skript wird erst geladen, wenn man Puter benutzt.
// ---------------------------------------------------------------------

let puterPromise = null;
function loadPuter() {
  if (window.puter) return Promise.resolve(window.puter);
  puterPromise ||= new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = "https://js.puter.com/v2/";
    s.onload = () => (window.puter ? ok(window.puter) : fail(new Error("Puter nicht verfügbar")));
    s.onerror = () => { puterPromise = null; fail(new Error("Puter konnte nicht geladen werden")); };
    document.head.appendChild(s);
  });
  return puterPromise;
}

// Art des Fehlers: Statuscode bzw. Fehlercode vor Freitext auswerten
function puterErrorKind(err, signIn = false) {
  const code = Number(err?.status || err?.error?.status || err?.code || err?.error?.code) || 0;
  const m = String(err?.error?.message || err?.message || err?.error?.code || err?.code || err?.error || err || "");
  if (err?.timeout) return "timeout";
  if (code === 429 || /429|rate.?limit|too many|overloaded/i.test(m)) return "busy";
  if (code === 402 || /insufficient|funds|credit|quota|usage.?limit/i.test(m)) return "credit";
  if (signIn && /popup/i.test(m)) return "popup";
  if (signIn && /auth_window_closed|closed/i.test(m)) return "closed";
  if (code === 401 || code === 403 || /\b(401|403)\b|unauthori[sz]ed|forbidden|token.*(invalid|expired)|not signed in|session/i.test(m)) return "auth";
  if (code >= 500 || /\b5\d\d\b/.test(m)) return "server";
  if (/fetch|network|load|offline/i.test(m)) return "offline";
  return "other";
}

function puterErrorText(err, signIn = false) {
  return {
    popup: "Das Anmeldefenster wurde blockiert. Erlaube Pop-ups für diese Seite und tippe nochmal auf „Anmelden“.",
    closed: "Anmeldung abgebrochen.",
    credit: "Dein Gratis-Guthaben bei Puter ist für diesen Monat aufgebraucht.",
    busy: "Puter hat gerade zu viele Anfragen – versuch es in ein paar Sekunden nochmal.",
    auth: "Deine Puter-Anmeldung ist abgelaufen. Melde dich unter Ziele → Erweitert neu an.",
    timeout: "Puter hat zu lange nicht geantwortet. Versuch es nochmal.",
    offline: "Keine Verbindung zu Puter – bist du offline?",
  }[puterErrorKind(err, signIn)] || "Puter hat gerade nicht geantwortet. Versuch es gleich nochmal.";
}

// Muss direkt durch einen Tipp ausgelöst werden (öffnet ein Fenster)
async function puterSignIn() {
  try {
    // Ist Puter schon geladen (siehe preload), öffnet sich das Fenster noch direkt im Tipp – sonst blockiert der Browser es
    const puter = window.puter || (await loadPuter());
    if (!puter.auth.isSignedIn()) await puter.auth.signIn();
    const user = await puter.auth.getUser().catch(() => null);
    localStorage.setItem(PUTER_FLAG, "1");
    return { ok: true, name: user?.username || "" };
  } catch (err) {
    console.warn("Puter-Anmeldung:", err);
    return { ok: false, message: puterErrorText(err, true) };
  }
}

async function puterSignOut() {
  localStorage.removeItem(PUTER_FLAG);
  try { (await loadPuter()).auth.signOut(); } catch {}
}

async function puterUser() {
  try {
    const puter = await loadPuter();
    if (!puter.auth.isSignedIn()) return null;
    return (await puter.auth.getUser())?.username || "";
  } catch { return undefined; } // offline o. Ä. – Anmeldung nicht verwerfen
}

const dataUrlToFile = (dataUrl, mime) => {
  const bin = atob(dataUrl.split(",")[1] || dataUrl);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], "essen.jpg", { type: mime || "image/jpeg" });
};

async function askPuter(history, appData, onText, onStatus, sys, opts = {}) {
  let puter;
  try {
    puter = await loadPuter();
  } catch (err) {
    return { text: "", error: puterErrorText(err), fallback: true };
  }
  if (!puter.auth.isSignedIn()) {
    localStorage.removeItem(PUTER_FLAG);
    return { text: "", error: "Du bist bei Puter nicht angemeldet. Melde dich unter Ziele → Erweitert an.", fallback: true };
  }
  const system = sys || SYSTEM_PROMPT + "\n\nApp-Daten (Stand jetzt):\n" + appData;
  const options = { model: PUTER_MODEL, stream: true, ...(sys ? { temperature: opts.temperature ?? 0.2 } : {}) };
  const last = history[history.length - 1];
  let text = "";
  let gen = 0; // abgebrochene Läufe (Zeitüberschreitung) dürfen nichts mehr schreiben
  let lastProgress = Date.now();
  const runOnce = async (extra, my) => {
    text = "";
    // Mit Foto: Anweisung + Frage als ein Text, Bild als Datei
    const resp = last?.image
      ? await puter.ai.chat(system + "\n\n" + last.content, dataUrlToFile(last.image.data, last.image.mime), false, { ...options, ...extra })
      : await puter.ai.chat(
          [{ role: "system", content: system }, ...history.map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content }))],
          false,
          { ...options, ...extra }
        );
    if (resp && typeof resp[Symbol.asyncIterator] === "function") {
      for await (const part of resp) {
        if (my !== gen) return;
        if (part?.type === "error") throw new Error(part.message || "Fehler");
        if (part?.text) { text += part.text; lastProgress = Date.now(); onText(text); }
      }
    } else {
      if (my !== gen) return;
      const c = resp?.message?.content;
      text = Array.isArray(c) ? c.map((b) => b.text || "").join("") : String(c || resp || "");
      onText(text);
    }
  };
  // Hängt die Verbindung (z. B. App kurz im Hintergrund), nicht ewig warten:
  // 45 s ohne neuen Text bzw. 150 s insgesamt → abbrechen; bei Zeitüberschreitung/Überlastung einmal wiederholen
  const attempt = (extra = {}) => {
    const my = ++gen;
    lastProgress = Date.now();
    const start = Date.now();
    let timer;
    const watchdog = new Promise((_, fail) => {
      timer = setInterval(() => {
        if (Date.now() - lastProgress > 45000 || Date.now() - start > 150000) fail(Object.assign(new Error("Zeitüberschreitung"), { timeout: true }));
      }, 1000);
    });
    return Promise.race([runOnce(extra, my), watchdog]).finally(() => clearInterval(timer));
  };
  const run = async (extra = {}) => {
    try {
      await attempt(extra);
    } catch (err) {
      const kind = puterErrorKind(err);
      if (text.trim() || !["timeout", "busy", "server"].includes(kind)) throw err;
      onStatus?.("Puter antwortet nicht – neuer Versuch …");
      await new Promise((r) => setTimeout(r, kind === "busy" ? 4000 : 2000));
      await attempt(extra);
    }
  };
  try {
    if (opts.web) {
      // Rezept-Recherche mit Websuche; klappt die nicht, ohne Websuche
      try { await run({ tools: [{ type: "web_search" }] }); }
      catch (err) { console.warn("Puter-Websuche:", err); onStatus?.("Rechnet die Nährwerte aus …"); await run(); }
    } else {
      await run();
    }
    if (!text.trim()) return { text: "", error: "Puter hat keine Antwort geschickt.", fallback: true };
    return { text, error: null };
  } catch (err) {
    console.warn("Puter-Fehler:", err);
    gen++;
    if (puterErrorKind(err) === "auth") {
      // abgelaufene Sitzung: Anmeldung zurücksetzen, damit unter „Erweitert“ wieder „Anmelden“ erscheint
      localStorage.removeItem(PUTER_FLAG);
      try { puter.auth.signOut(); } catch {}
    }
    return { text, error: puterErrorText(err), fallback: true };
  }
}

/**
 * Antwort streamen.
 * history: [{ role: "user" | "assistant", content: string }, ...] – endet mit der neuen Frage
 * appData: Text mit den aktuellen App-Daten
 * onText: wird mit dem bisherigen Gesamttext aufgerufen; onStatus: kurzer Statustext (z. B. Ladefortschritt)
 * Rückgabe: { text, error?, fallback? }
 */
function ask(history, appData, onText, onStatus, sys, opts) {
  if (isOn()) return askPuter(history, appData, onText, onStatus, sys, opts);
  return Promise.resolve({ text: "", error: "Keine KI eingestellt", fallback: true });
}

// ---------------------------------------------------------------------
// Nährwerte recherchieren: "1 Zimtschnecke, 1 Spiegelei" → Liste mit Mengen und Werten pro 100 g
// ---------------------------------------------------------------------

const ESTIMATE_PROMPT = `Du bist eine Nährwert-Datenbank für eine Kalorienzähler-App (Österreich/Deutschland).
Du bekommst eine nummerierte Liste mit Essen oder Getränken – oft mit Menge, Tippfehlern, Marken, Restaurant- oder Hausmannskost-Gerichten.
Bestimme für jeden Punkt, was gemeint ist, und gib realistische Durchschnittswerte an, wie sie in Nährwerttabellen (z. B. BLS, USDA) oder auf typischen Produkten stehen.

Antworte NUR mit JSON, ohne Text davor oder danach, genau in diesem Format:
{"items":[{"name":"Zimtschnecke","anzahl":1,"einheit":"Stück","gramm":90,"kcal100":360,"eiweiss100":6.5,"kh100":50,"fett100":15,"usda":null},{"name":"Spiegelei","anzahl":1,"einheit":"Stück","gramm":55,"kcal100":196,"eiweiss100":13.6,"kh100":0.8,"fett100":15,"usda":"egg whole fried"}]}

Regeln:
- Genau ein Eintrag pro Listenpunkt, in derselben Reihenfolge.
- "name": kurzer, verständlicher deutscher Name (ohne Mengenangabe).
- "anzahl" und "einheit": die Menge aus der Eingabe (ohne Angabe: 1 und eine passende Einheit wie Stück, Portion, Teller, Glas, Scheibe).
- "gramm": Gesamtgewicht in g (bzw. ml) für diese Anzahl, bei Grammangaben genau diese Zahl.
- "kcal100", "eiweiss100", "kh100", "fett100": Werte pro 100 g als Zahlen.
- Getränke ohne Kalorien (Wasser, Tee, Kaffee schwarz) mit 0 kcal angeben.
- "usda": englischer Suchbegriff für die USDA-Nährwertdatenbank – NUR bei einfachen Grundlebensmitteln
  (Obst, Gemüse, Fleisch, Fisch, Eier, Reis, Nudeln, Milchprodukte, Öl, Nüsse), z. B. "onions raw", "rice white long-grain raw",
  "chicken breast roasted", "egg whole fried", "cheese parmesan", "oil olive". Bei Gerichten, Rezepten, Backwaren, Marken- oder Fertigprodukten: null.`;

function parseJson(text) {
  // Bei der Websuche schreibt die KI manchmal erst etwas Text – dann zählt das letzte {"items": …}
  const starts = [...text.matchAll(/\{\s*"items"/g)];
  const a = starts.length ? starts[starts.length - 1].index : text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("Keine JSON-Antwort");
  return JSON.parse(text.slice(a, b + 1));
}

/**
 * lines: ["1 Zimtschnecke", "2 Spiegeleier"] → { items: [...], error? }
 * Ein Eintrag: { name, count, unit, grams, kcal, protein, carbs, fat } (Nährwerte pro 100 g)
 */
async function estimate(lines, onStatus) {
  const list = lines.map((l, i) => `${i + 1}. ${l}`).join("\n");
  const res = await ask([{ role: "user", content: list }], "", () => {}, onStatus, ESTIMATE_PROMPT);
  return refineItems(readItems(res), onStatus, lines);
}

const RESEARCH_PROMPT = `Du recherchierst Nährwerte für eine Kalorienzähler-App (Österreich/Deutschland).
Du bekommst eine nummerierte Liste mit Gerichten, Rezepten oder Produkten, die in keiner Datenbank gefunden wurden.
Suche für jeden Punkt im Internet nach verlässlichen Angaben: Rezepte mit Nährwertangaben (z. B. Chefkoch, Ichkoche, Gutekueche),
Nährwerttabellen, Herstellerseiten oder Restaurant-Angaben. Vergleiche mehrere Quellen und nimm typische Werte für eine normale Portion.
Bei einem Rezept ohne Nährwertangabe: Zutaten und Mengen eines typischen Rezepts zusammenrechnen und durch die Portionen teilen.

Antworte am Ende NUR mit JSON, ohne Text davor oder danach, genau in diesem Format:
{"items":[{"name":"Kürbisrisotto","anzahl":1,"einheit":"Portion","gramm":350,"kcal100":130,"eiweiss100":3.2,"kh100":18,"fett100":4.8,"usda":null}]}

Regeln:
- Genau ein Eintrag pro Listenpunkt, in derselben Reihenfolge.
- "name": kurzer, verständlicher deutscher Name (ohne Mengenangabe).
- "anzahl" und "einheit": die Menge aus der Eingabe (ohne Angabe: 1 Portion bzw. 1 Stück).
- "gramm": Gesamtgewicht in g (bzw. ml) für diese Anzahl.
- "kcal100", "eiweiss100", "kh100", "fett100": Werte pro 100 g als Zahlen.
- Wenn du wirklich gar nichts findest, gib für diesen Punkt "gramm": 0 an.
- "usda": englischer Suchbegriff für die USDA-Nährwertdatenbank – NUR bei einfachen Grundlebensmitteln
  (Obst, Gemüse, Fleisch, Fisch, Eier, Reis, Nudeln, Milchprodukte, Öl, Nüsse), z. B. "onions raw", "rice white long-grain raw",
  "chicken breast roasted", "egg whole fried", "cheese parmesan", "oil olive". Bei Gerichten, Rezepten, Backwaren, Marken- oder Fertigprodukten: null.`;

/** Genaue Recherche im Internet (mit Websuche, sonst geschätzt). Nicht angemeldet: { setup: true }. */
async function research(lines, onStatus) {
  if (!isOn()) {
    return { items: [], setup: true, error: "Für die Recherche brauchst du die Puter-KI. Melde dich unter Ziele → Erweitert kostenlos an." };
  }
  const list = lines.map((l, i) => `${i + 1}. ${l}`).join("\n");
  const res = await ask([{ role: "user", content: list }], "", () => onStatus?.("Werte werden zusammengerechnet …"), onStatus, RESEARCH_PROMPT, { web: true });
  const out = await refineItems(readItems(res), onStatus, lines);
  if (out.items.some((x) => x.grams > 0)) return { ...out, web: true };
  // Websuche nicht möglich (z. B. Tageslimit) → wenigstens schätzen lassen
  return { ...(await estimate(lines, onStatus)), web: false };
}

const PHOTO_PROMPT = `Du bist eine Nährwert-Datenbank für eine Kalorienzähler-App (Österreich/Deutschland).
Du bekommst ein Foto von Essen oder Getränken. Erkenne jedes einzelne Lebensmittel, Gericht oder Getränk darauf und schätze die Menge,
die auf dem Foto zu sehen ist – anhand von Tellergröße, Besteck, Gläsern, Verpackungen und Händen. Bei Verpackungen mit lesbarem Etikett nutze dessen Angaben.
Gib realistische Durchschnittswerte an, wie sie in Nährwerttabellen (z. B. BLS, USDA) stehen.

Antworte NUR mit JSON, ohne Text davor oder danach, genau in diesem Format:
{"teller_cm":26,
 "items":[{"name":"Spiegelei","anzahl":2,"einheit":"Stück","stueck_g":55,"flaeche":14,"gramm":110,"kcal100":150,"eiweiss100":13,"kh100":0.7,"fett100":10,"usda":null},
  {"name":"Bratkartoffeln","anzahl":1,"einheit":"Portion","flaeche":30,"hoehe":2,"dichte":0.7,"gramm":220,"kcal100":160,"eiweiss100":2.6,"kh100":20,"fett100":7.5,"usda":null},
  {"name":"Rahmsauce","anzahl":1,"einheit":"Portion","flaeche":8,"hoehe":0.6,"dichte":1,"auf":2,"gramm":25,"kcal100":120,"eiweiss100":2,"kh100":5,"fett100":10,"usda":null},
  {"name":"Apfelsaft gespritzt","anzahl":1,"einheit":"Glas","gramm":300,"kcal100":24,"eiweiss100":0.1,"kh100":5.5,"fett100":0,"usda":null}],
 "fragen":[
  {"frage":"Hast du die Spiegeleier mit Fett gebraten?","optionen":[
    {"text":"Ja, mit Butter/Öl","zusatz":{"nr":1,"name":"Bratfett (Butter)","gramm":8,"kcal100":741,"eiweiss100":0.7,"kh100":0.6,"fett100":82}},
    {"text":"Nein, ohne Fett","zusatz":null}]},
  {"frage":"Hast du alles aufgegessen?","optionen":[
    {"text":"Ja, alles","faktor":1},{"text":"Etwa drei Viertel","faktor":0.75},{"text":"Etwa die Hälfte","faktor":0.5}]}
 ]}

Regeln:
- Ein Eintrag pro erkennbarem Lebensmittel (z. B. Schnitzel, Pommes und Salat einzeln); Saucen und Dressings mit nennenswerten Kalorien extra.
- "name": kurzer, verständlicher deutscher Name – auch bei englischen Gerichten ("Bohnen in Tomatensauce" statt "Baked Beans", "Frühstücksspeck" statt "Bacon").
- Genau hinschauen, WAS es ist – diese werden oft verwechselt: Kartoffeln ↔ Kürbis, Zucchini, Süßkartoffel, Karotten, Pastinaken
  (gelbes Gemüse mit Schale, Kernen oder glasig-weichem Fleisch ist eher Kürbis/Zucchini, kräftig orange eher Süßkartoffel oder Karotte);
  Panade ↔ Kräuter-, Gewürz- oder Quinoa-Kruste; Reis mit Gemüse ↔ gebratener Reis; Kartoffelsalat ↔ Hühner- oder Nudelsalat; Erdbeeren ↔ Tomaten.
- Zubereitung nach dem, was man sieht: frittiert, paniert oder in viel Fett gebraten nur bei sichtbaren Hinweisen (Panade, goldbraun-knusprige Kruste,
  glänzendes Fett). Sonst gekocht, gedünstet, gegrillt oder aus dem Ofen – Fett, das man nicht sieht, fragst du extra ab (siehe unten).
- "anzahl"/"einheit": z. B. 1 Portion, 2 Scheiben, 1 Glas.
- "teller_cm": Durchmesser des Haupttellers in cm – angegebener Maßstab, sonst aus Besteck (Gabel ca. 19 cm, Messer ca. 22 cm, Esslöffel ca. 18 cm,
  Teelöffel ca. 13 cm), Hand (Handfläche ca. 9 × 10 cm), Smartphone (ca. 15 × 7 cm), Getränkedose (12 cm hoch). Speiseteller 26–28 cm,
  Frühstücks-/Dessertteller 19–22 cm. Ohne Teller: null.
- Menge – rechne so, nicht raten:
  A) Stückware (Würstchen, Brot-/Toastscheiben, Semmeln, Eier, Schinken-/Käse-/Wurstscheiben, Knödel, Laibchen, Schnitzel, Obst, Kekse, Sushi …):
     Stücke genau zählen → "anzahl" = Stückzahl, "stueck_g" = Gewicht EINES Stücks (essbarer Teil) nach dieser Tabelle:
     Brotscheibe 40–50 g (große Scheibe vom Laib 60–75 g), Toastscheibe 25 g (getoastet 22 g), Semmel/Brötchen 50–60 g, Kornspitz/Laugenstange 70 g,
     Croissant/Kipferl 45–60 g, Brezel 80 g; Wiener/Frankfurter 45–55 g, Mini-/Cocktailwürstchen 15–25 g, Nürnberger 20–25 g,
     Bratwurst/Käsekrainer 100–130 g, Weißwurst 75 g, Cevapcici 35 g; Kochschinken-/Käsescheibe 20–30 g, Salamischeibe 5–8 g,
     Speckstreifen gebraten 8–15 g; Ei gekocht 50 g, Spiegelei 45 g; Knödel 80–130 g, Fleischlaibchen 80–120 g, Schnitzel paniert 150–200 g,
     Chicken Nugget 18 g, Fischstäbchen 28 g; Apfel/Orange 150–180 g, Banane geschält 110 g, Mandarine 70 g, Kiwi 75 g, Erdbeere 15 g,
     Cocktailtomate 15 g, Tomate 100 g; Keks 8–15 g, Muffin 80 g, Krapfen 70 g, Kuchenstück 100–130 g, Tortenstück 120–150 g;
     Pizzastück: Achtel einer großen Pizza 90–110 g, kleines oder schmales Stück 50–70 g (Größe mit dem Teller vergleichen);
     Nigiri 35 g, Maki 20 g; Portionspackung Butter/Margarine 10–20 g (Aufdruck beachten), Marmelade/Honig 20–25 g.
     Nimm den Tabellenwert; nur wenn ein Stück im Vergleich zum Teller deutlich größer/kleiner ist, über die Größe rechnen –
     Würstchen: Länge (cm) × Dicke (cm)² × 0,8 g (z. B. 7 cm lang, 2 cm dick → 22 g). "gramm" = anzahl × stueck_g.
  B) Alles andere auf dem Haupt-Teller (Rührei, Reis, Nudeln, Püree, Gemüse, Salat, Saucen, Bohnen, Gulasch …):
     "flaeche" = wie viel Prozent der GANZEN Tellerfläche (von oben, mit Rand) es bedeckt, "hoehe" = mittlere Höhe in cm,
     "dichte" in g/cm³ – die App rechnet daraus mit dem Teller die Gramm.
     Fläche nicht überschätzen: Der Rand allein ist schon 35–45 % der ganzen Tellerfläche. Anhaltspunkte bei einem 26-cm-Teller:
     Handfläche (9 × 10 cm) ≈ 17 %, ein Häufchen von ca. 10 × 8 cm ≈ 12 %, ein Viertel des Tellers (Tortenstück) = 25 %.
     "hoehe" ist die MITTLERE Höhe über die ganze bedeckte Fläche, nicht die höchste Stelle: Ein Häufchen läuft zum Rand flach aus –
     ist es in der Mitte 4 cm hoch, ist es im Mittel nur ca. 2 cm.
     Höhe realistisch: Saucen, Bohnen in Sauce, Ragout, Dips = flache Schicht 0,5–1,5 cm; Rührei 1,5–2,5 cm; Reis/Püree/Nudeln 1,5–3 cm; Blattsalat 3–6 cm;
     Aufstrich auf Brot oder Gebäck (Butter, Frischkäse, Marmelade, Nougatcreme) nur 0,1–0,4 cm.
     Dressing, Mayonnaise oder Sauce über Salat/Gemüse: meist 10–25 g pro Portion (1–2 EL) – mehr nur, wenn der Salat sichtbar darin schwimmt.
     Dichte: Fleisch/Fisch 1,0–1,05; paniertes Schnitzel 0,8; Reis gekocht 0,8; Nudeln gekocht 0,6 (lose); Kartoffeln/Knödel 1,0; Püree 1,0;
     Bratkartoffeln 0,7; Rührei 0,5–0,6 (locker); Pommes 0,35; Blattsalat 0,1–0,15; rohes Gemüse in Stücken/Scheiben 0,5–0,7;
     Gemüse gegart 0,6–0,9; Bohnen in Sauce 1,05; Brot 0,25–0,45; Kuchen 0,4–0,6; Sauce/Suppe 1,0.
     Gib "flaeche" auch bei Stückware auf dem Teller an. Alle "flaeche" zusammen sind höchstens 100 (meist 50–80, der Teller ist nie ganz voll).
     Liegt etwas AUF einem anderen Lebensmittel (Sauce auf Nudeln, Ei auf Brot), gib bei ihm "auf": Nummer des Eintrags darunter (ab 1) an.
  C) Getränke, Schüsseln, Becher, Packungen, Essen ohne Teller: "gramm" direkt aus dem Volumen (Glas meist 0,25 l) bzw. dem Etikett.
     Suppen, Eintöpfe, Müsli, Joghurt und Bowls in Schüssel oder tiefem Teller: KEINE flaeche/hoehe, sondern "gramm" direkt
     (tiefer Teller Suppe 250–350 g, Müslischüssel 200–300 g, Schüsserl Salat/Dessert 100–150 g).
  Gib auch bei A und B "gramm" an (deine Rechnung) und prüfe gegen übliche Portionsgewichte.
- Besteht das Bild aus zwei beschrifteten Fotos ("1 · VON OBEN" und "2 · SCHRÄG"), ist es DASSELBE Essen: jedes Lebensmittel nur einmal aufnehmen,
  Fläche aus dem Foto von oben, Höhe aus dem schrägen Foto.
- "kcal100", "eiweiss100", "kh100", "fett100": Werte pro 100 g als Zahlen.
- Bratfett: Fragst du nach Fett für einen Eintrag (siehe unten), sind seine Werte OHNE dieses Fett (z. B. Rührei/Spiegelei ohne Fett ca. 150 kcal/100 g,
  Fleisch „gebraten ohne Fett“) – das Fett kommt nur über die Antwort dazu, sonst zählt es doppelt. Fragst du nicht, nimm die übliche Zubereitung mit Fett.
  Dasselbe gilt für jeden anderen Zusatz, nach dem du fragst (Schwarte/Fettrand, Sahne, Käse, Butter): Werte des Eintrags OHNE ihn.
  Ist etwas schon ein eigener Eintrag (z. B. eine Butterportion), frag nicht nochmal als Zusatz danach.
  Paniertes und Frittiertes (Schnitzel, Pommes, Backhendl) immer mit dem üblichen Fett angeben und dazu nicht nach Fett fragen.
- "usda": englischer Suchbegriff für die USDA-Nährwertdatenbank – NUR bei einfachen Grundlebensmitteln
  (Obst, Gemüse, Fleisch, Fisch, Eier, Reis, Nudeln, Milchprodukte, Öl, Nüsse), mit der Zubereitung auf dem Foto, z. B. "rice white long-grain cooked",
  "chicken breast roasted", "pasta cooked", "broccoli boiled", "tomatoes raw", "cheese parmesan". Bei Gerichten, Rezepten, Backwaren, Marken- oder Fertigprodukten: null.
- "eigen": nur wenn in der Nachricht "Meine eigenen Gerichte" stehen – die ID des eigenen Gerichts, wenn es eindeutig dieses ist, sonst null.
- "vielleicht": die ID eines eigenen Gerichts, das es sein KÖNNTE (gleiche Art Gericht), aber auf dem Foto nicht sicher erkennbar ist, sonst null.
- Ist auf dem Foto kein Essen oder Getränk zu erkennen, antworte {"items":[],"fragen":[]}.

Rückfragen ("fragen"): höchstens 4 kurze Fragen (per Du) zu Dingen, die man auf dem Foto NICHT sicher sieht,
die die Kalorien aber deutlich verändern (mehr als ca. 50 kcal), z. B.:
- Zubereitung mit Fett: gebraten, in Butter geschwenkt, Öl im Salat → Option mit "zusatz" (Fett als eigener Posten mit realistischer Menge,
  "nr" = Nummer des Eintrags, zu dem das Fett gehört).
- Versteckte Zutaten: Zucker oder Sirup im Getränk, Sahne/Butter in Sauce, Käse darunter → "zusatz" (mit "nr").
- Ob alles aufgegessen wurde → Optionen mit "faktor" (1, 0.75, 0.5) für alle erkannten Lebensmittel.
- Ob das Getränk zuckerfrei/light ist → "zusatz" (z. B. Zucker) oder "zusatz": null.
- Ähnlich aussehende Gerichte, die man auf dem Foto nicht sicher unterscheiden kann (Schwein oder Rind, Kartoffel- oder Krautsalat,
  Hähnchen oder Pute, Vollmilch oder Hafermilch …) → eine Option ist dein Eintrag ("statt": null), die andere(n) mit "statt":
  {"nr":Nummer des Eintrags in items (ab 1),"name":"Schweinsbraten","kcal100":264,"eiweiss100":24,"kh100":0,"fett100":18,"usda":null}.
- Getränke und Beilagen im Hintergrund, am Rand oder auf einem eigenen Teller/Schüsserl, Portionspackungen (Butter, Marmelade …):
  Nimm sie trotzdem in "items" auf, frag aber, ob sie dazugehören und wie viel → Optionen mit "menge": {"nr":Nummer,"gramm":…}
  (erste Ja-Option = die Menge, die du siehst, z. B. "Ja, ca. 0,3 l") und {"nr":Nummer,"gramm":0} für "Nein, nicht meins". Die App zählt sie erst nach einem „Ja“.
  Deutet nichts darauf hin, dass es gegessen wird (Packung zu, kein Aufstrich zu sehen), ist „Nein“ die erste Option.
- Braten mit Kruste/Schwarte, Fleisch mit Fettrand: ob das Fett mitgegessen wurde → "zusatz" (Schwarte/Fett als eigener Posten) oder null.
Jede Frage hat 2–3 Optionen; jede Option hat genau eines: "zusatz" (Objekt oder null), "faktor", "statt" oder "menge".
Die erste Option ist die wahrscheinlichste. Keine Fragen zu Dingen, die klar zu sehen sind. Sind keine Fragen nötig: "fragen":[].`;

/** Foto (data:image/jpeg;base64,…) → { items, error? } */
async function estimatePhoto(dataUrl, onStatus) {
  if (!isOn()) {
    return { items: [], setup: true, error: "Für die Foto-Erkennung brauchst du die Puter-KI. Melde dich unter Ziele → Erweitert kostenlos an." };
  }
  const [head, data] = dataUrl.split(",");
  const mime = (head.match(/data:([^;]+)/) || [])[1] || "image/jpeg";
  // Bekannter Teller-Durchmesser = Maßstab für die Mengen
  const plate = Number(localStorage.getItem("kalorienzaehler-plate")) || 0;
  const scale = plate
    ? ` Maßstab: Mein großer Teller hat ${plate} cm Durchmesser (Fläche ca. ${Math.round(Math.PI * (plate / 2) ** 2)} cm²).` +
      " Ist das Essen auf so einem Teller, nimm das als teller_cm; ist es ein anderer (kleinerer) Teller, schätze teller_cm selbst."
    : "";
  // Eigene Rezepte und oft gegessene Gerichte: erkennt die KI eines davon, gelten deine genauen Werte
  const own = typeof window.photoOwnFoods === "function" ? window.photoOwnFoods() : [];
  const ownText = own.length
    ? "\n\nMeine eigenen Gerichte (mit genauen Werten). Ist ein Lebensmittel auf dem Foto eindeutig eines davon, setze bei ihm \"eigen\" auf die ID, sonst \"eigen\": null:\n" +
      own.map((f) => `${f.id}: ${f.name}${f.recipe ? " (mein Rezept)" : ""} – ${f.kcal} kcal/100 g${f.usual ? `, ich esse meist ca. ${f.usual} g` : ""}`).join("\n")
    : "";
  const content = "Was ist auf diesem Foto, und wie viel davon?" + scale + ownText;

  // Mehrfach schätzen: 3 unabhängige Durchläufe gleichzeitig, dann pro Lebensmittel den Median der Grammzahl
  onStatus?.("Schätzt die Mengen dreimal unabhängig …");
  const runs = await Promise.all([0, 1, 2].map(() =>
    ask([{ role: "user", content, image: { mime, data } }], "", () => {}, null, PHOTO_PROMPT, { temperature: 0.5 }).catch((err) => ({ text: "", error: String(err) }))));
  const outs = runs.map(readItems).filter((o) => o.items.length);
  if (!outs.length) return readItems(runs.find((r) => r.text) || runs[0]);
  outs.forEach((o) => applyPhotoGeometry(o, plate)); // Gramm selbst ausrechnen (Stückzahl bzw. Fläche × Höhe × Dichte)
  const out = mergePhotoRuns(outs);
  out.runs = outs.length;
  // Eigenes Gericht sicher erkannt → deine Werte statt Tabellenwerten; nur ähnlich → nachfragen
  const ownQ = [];
  out.items.forEach((x, i) => {
    x.pi = i; // feste Nummer, auch wenn später Einträge wegfallen
    const f = x.eigen && own.find((o) => o.id === x.eigen);
    if (f) {
      Object.assign(x, { name: f.name, kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat, source: "own", srcName: f.name, usda: null });
      return;
    }
    let maybe = x.vielleicht && own.find((o) => o.id === x.vielleicht);
    if (!maybe) {
      let bestSim = 0;
      for (const o of own) { const s = nameSim(x.name, o.name); if (s > bestSim) { bestSim = s; maybe = o; } }
      if (bestSim < 0.3) maybe = null;
    }
    if (maybe && ownQ.length < 2) {
      ownQ.push({
        text: `Ist „${x.name}“ dein Gericht „${maybe.name}“?`,
        options: [
          { text: "Ja, genau das", swap: { pi: i, src: "own", food: { name: maybe.name, kcal: maybe.kcal, protein: maybe.protein, carbs: maybe.carbs, fat: maybe.fat } } },
          { text: "Nein, was anderes" },
        ],
      });
    }
  });
  // Getränke mit Kalorien: immer fragen, ob sie dazugehören und wie groß (die KI vergisst das manchmal).
  // Erkannt am Namen ("Weißwein", "Apfelsaft gespritzt") – nicht "Bratensaft", "Müsli mit Milch", "Schwein" oder "Rotweinsauce".
  const drink = (name) => (typeof window.isDrinkName === "function" ? window.isDrinkName(name) : false);
  const asked = (i) => (out.questions || []).some((q) => q.options.some((o) => o.set?.pi === i));
  out.items.forEach((x, i) => {
    if (!drink(x.name) || x.kcal < 15 || asked(i)) return;
    x.drink = true;
    const big = /bier|radler|most/i.test(x.name) ? [500, 300] : /wein|sekt|spritzer|aperol|prosecco/i.test(x.name) ? [125, 250] : [250, 500];
    const ml = (g) => (g >= 1000 ? `${String(g / 1000).replace(".", ",")} l` : g % 100 === 0 && g >= 300 ? `${String(g / 1000).replace(".", ",")} l` : `${g} ml`);
    // Erste Antwort = die Menge, die die KI auf dem Foto sieht (die erste Antwort gilt automatisch, solange keine Fragen gezeigt werden)
    const seen = Math.max(20, Math.round(x.grams / 5) * 5); // auf 5 ml – ein Achterl bleibt 125 ml
    const sizes = [seen, ...big.filter((g) => Math.abs(g - seen) > seen * 0.2)].slice(0, 2);
    ownQ.push({
      text: `Gehört das Getränk „${x.name}“ zu dir? Wie viel?`,
      options: [
        ...sizes.map((g, k) => ({ text: k === 0 ? `Ja, ca. ${ml(g)}` : `Ja, ${ml(g)}`, set: { pi: i, grams: g } })),
        { text: "Nein, nicht meins", set: { pi: i, grams: 0 } },
      ],
    });
  });
  for (const x of out.items) if (!x.drink && drink(x.name)) x.drink = true;
  // Zusatz, der schon als eigener Posten auf dem Foto ist (Butterportion + „Butter aufs Brot?“) – nicht doppelt zählen
  for (const q of out.questions || []) {
    for (const o of q.options) {
      const z = o.extra;
      if (z && !/brat/i.test(z.name) && out.items.some((x, i) => i !== z.linkPi && nameSim(x.name, z.name) >= 0.5)) o.extra = null;
    }
  }
  markPhotoQuestions(out);
  // Bratfett wird automatisch bejaht (die Fragen sind versteckt) – oft war es aber weniger oder gar keins, und ein Teil bleibt in der Pfanne.
  // Deshalb nur anteilig: das größte mit 60 %, jedes weitere (z. B. zweimal „Öl zum Braten“ für Lachs und Reis) mit 40 %.
  const fry = (out.questions || []).flatMap((q) => q.options.map((o) => o.extra).filter((z) => z?.frying))
    .sort((a, b) => b.grams - a.grams);
  fry.forEach((z, n) => { z.grams = Math.max(1, Math.round(z.grams * (n === 0 ? 0.6 : 0.4))); });
  // Alle Fragen behalten: Sie werden nicht angezeigt, wirken aber (Bratfett, Zusätze, Posten am Rand) – gekürzt fehlten sonst Fett oder Beilagen
  out.questions = [...ownQ, ...(out.questions || [])];
  await refineItems(out, onStatus);
  // Auch die Alternativen ("Schweinsbraten statt Rinderbraten") mit BLS-Laborwerten versehen
  const alts = out.questions.flatMap((q) => q.options.map((o) => o.swap).filter((s) => s && s.src === "ai"));
  if (alts.length) {
    const pseudo = alts.map((s) => {
      const orig = out.items.find((x) => x.pi === s.pi);
      return { ...s.food, grams: orig?.grams || 0, fatAsked: orig?.fatAsked, extrasAsked: orig?.extrasAsked };
    });
    try { await matchBls(pseudo, null, null); } catch {}
    pseudo.forEach((p, n) => {
      if (p.source !== "bls") return;
      Object.assign(alts[n].food, { kcal: p.kcal, protein: p.protein, carbs: p.carbs, fat: p.fat, bls: p.blsCode });
      alts[n].src = "bls";
    });
  }
  return out;
}

const LEFTOVER_PROMPT = `Du bekommst ein Foto von einem Teller NACH dem Essen und die Liste, was VORHER darauf war (mit Gramm).
Schätze für jeden Punkt, wie viele Gramm davon auf dem Foto noch übrig sind – 0, wenn nichts mehr da ist.
Nutze die vorherigen Mengen als Maßstab (z. B. "etwa ein Drittel vom Knödel übrig" → ein Drittel der Gramm).
Antworte NUR mit JSON: {"rest":[Gramm, ...]} – genau ein Wert pro Punkt, in derselben Reihenfolge.`;

/** Reste-Foto → { rest: [Gramm je Eintrag] } (Median aus 3 Durchläufen) */
async function estimateLeftovers(dataUrl, items) {
  if (!isOn()) return { error: "Dafür brauchst du die Puter-KI (Ziele → Erweitert)." };
  const [head, data] = dataUrl.split(",");
  const mime = (head.match(/data:([^;]+)/) || [])[1] || "image/jpeg";
  const content = "Vorher auf dem Teller:\n" + items.map((x, i) => `${i + 1}. ${x.name}: ${Math.round(x.grams)} g`).join("\n") + "\nWie viel ist auf dem Foto noch übrig?";
  const runs = await Promise.all([0, 1, 2].map(() =>
    ask([{ role: "user", content, image: { mime, data } }], "", () => {}, null, LEFTOVER_PROMPT).catch(() => ({ text: "" }))));
  const lists = runs.map((r) => {
    try {
      const j = JSON.parse(r.text.slice(r.text.indexOf("{"), r.text.lastIndexOf("}") + 1));
      return Array.isArray(j.rest) ? j.rest.map((v) => Math.max(0, Number(v) || 0)) : null;
    } catch { return null; }
  }).filter(Boolean);
  if (!lists.length) return { error: runs.find((r) => r.error)?.error || "Die Reste konnten nicht erkannt werden." };
  return { rest: items.map((_, i) => median(lists.map((l) => l[i] ?? 0))) };
}

// Ähnlichkeit zweier Namen (gemeinsame Wortanfänge), 0–1
function nameSim(a, b) {
  const t = (s) => new Set(normalize(s).split(" ").filter((w) => w.length > 2).map((w) => w.slice(0, 5)));
  const A = t(a), B = t(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const w of A) if (B.has(w)) n++;
  return n / (A.size + B.size - n);
}
// Gleiches Hauptwort im (zusammengesetzten) Namen: "Cocktailwürstchen" ↔ "Mini-Würstchen", "Mischbrot" ↔ "Vollkornbrot"
const FOOD_HEADS = ["brot", "semmel", "brotchen", "toast", "wurst", "wurstchen", "wurstel", "wurstl", "schinken", "speck", "ei", "eier", "bohne", "bohnen", "gurke", "tomate", "kase",
  "salat", "kartoffel", "pommes", "reis", "nudel", "nudeln", "spaghetti", "sauce", "sosse", "knodel", "braten", "schnitzel", "hahnchen", "huhn",
  "fisch", "lachs", "kuchen", "torte", "muffin", "joghurt", "apfel", "banane", "margarine", "butter", "marmelade", "konfiture", "honig", "saft",
  "kaffee", "tee", "bier", "wein", "milch", "kraut", "pilz", "champignon", "gemuse", "obst", "suppe", "pizza", "burger", "steak", "laibchen"];
const EGG_WORD = /(spiegel|ruhr|setz|huhner|fruhstucks|wachtel|bio|oster|land)ei$/;
function headSim(a, b) {
  // Hauptwort steht am Wortende ("Kochschinken"); am Anfang nur als Mehrzahl ("Bohnen", "Eier").
  // Kurze Hauptwörter ("ei") nur genau oder bei echten Eiern – sonst passt "Spiegelei" zu "Kartoffelbrei" und "Eis".
  const heads = (s) => new Set(normalize(s).split(" ").flatMap((w) =>
    FOOD_HEADS.filter((h) => h.length <= 2
      ? w === h || EGG_WORD.test(w)
      : w === h || w.endsWith(h) || (w.startsWith(h) && w.length - h.length <= 2))));
  const A = heads(a);
  for (const h of heads(b)) if (A.has(h)) return true;
  return false;
}
const median = (arr) => { const s = [...arr].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Aufstrich = das erste Wort ist einer ("Frischkäse mit Kräutern", "Erdbeermarmelade") – nicht "Nudeln mit Butter" oder "Buttergemüse"
const isSpread = (name) =>
  /(frischkase|butter|margarine|marmelade|konfiture|nutella|nougatcreme|nusscreme|schokocreme|aufstrich|streichkase|honig|schmalz|liptauer)$/
    .test(normalize(name).split(" ")[0] || "");

// In Schüssel, tiefem Teller oder Becher passt die Teller-Rechnung (Fläche × Höhe) nicht – dort gilt die Gramm-Schätzung der KI
const BOWL_FOOD = /suppe|eintopf|musli|muesli|porridge|haferbrei|griessbrei|milchreis|joghurt|bowl|chili con|ramen|cornflakes|smoothie/;
const BOWL_UNIT = /schussel|schale|becher|tasse|glas|tiefer teller|suppenteller/;
const onPlate = (x) => !BOWL_FOOD.test(normalize(x.name)) && !BOWL_UNIT.test(normalize(x.unit || ""));

/**
 * Gramm selbst ausrechnen, statt nur die geratene Zahl der KI zu übernehmen:
 * Stückware = Anzahl × Stückgewicht, alles andere auf dem Teller = Tellerfläche × Anteil × Höhe × Dichte.
 * Plausibilität: Zusammen kann das Essen nicht mehr als den ganzen Teller bedecken (Gestapeltes zählt nicht doppelt).
 */
function applyPhotoGeometry(run, userPlate) {
  const items = run.items;
  const areas = items.map((x) => x.area).filter((a) => a > 0);
  if (areas.length >= 2 && areas.every((a) => a <= 1)) items.forEach((x) => { x.area *= 100; }); // 0,15 statt 15 %
  // Teller laut KI; liegt das nahe an deinem gemessenen Teller, gilt dein Maß. Ohne Teller (Schüssel, Brett, Box): keine Flächen-Rechnung.
  let D = run.plate || 0;
  if (D && userPlate && Math.abs(D - userPlate) <= userPlate * 0.15) D = userPlate;
  const plateArea = D ? Math.PI * (D / 2) ** 2 : 0;
  const total = items.reduce((s, x) => s + (x.on == null && onPlate(x) ? Math.min(100, x.area) : 0), 0);
  const k = total > 85 ? 85 / total : 1; // ein Teller ist nie bis zum Rand voll
  for (const x of items) {
    let g = 0, how = null;
    if (x.pieceG > 0) {
      g = x.count * Math.min(x.pieceG, 1500);
      how = "stueck";
    } else if (plateArea && onPlate(x) && x.area > 0 && x.height > 0 && x.density > 0) {
      let h = x.height > 15 ? x.height / 10 : x.height; // in mm statt cm angegeben
      // Aufstriche sind nur eine dünne Schicht (Frischkäse am Bagel: 2–4 mm) – sonst wird aus der Fläche schnell das Dreifache
      h = isSpread(x.name) ? Math.min(h, 0.4) : Math.min(h, 10);
      g = plateArea * ((Math.min(100, x.area) * k) / 100) * h * Math.min(Math.max(x.density, 0.05), 1.5);
      how = "flaeche";
    }
    if (!(g > 0)) continue;
    if (x.grams > 0) {
      if (how === "flaeche") {
        // Zwei Schätzungen verbinden (im Log-Raum, ohne Sprung): die eigene Rechnung zählt mehr, die Zahl der KI dämpft Ausreißer
        g = Math.exp(0.65 * Math.log(g) + 0.35 * Math.log(x.grams));
        g = Math.min(Math.max(g, x.grams / 3), x.grams * 3);
      } else if (g > 3 * x.grams || x.grams > 3 * g) {
        g = Math.sqrt(g * x.grams); // Stückzahl oder Stückgewicht wohl falsch → Mittelweg
      }
    }
    x.aiRaw = x.grams;
    x.grams = Math.max(1, Math.round(g));
    x.how = how;
  }
  run.areaTotal = Math.round(total);
  run.areaScale = k;
}

// Was die Rückfragen über einzelne Einträge verraten:
// • Bratfett wird extra abgefragt → der Eintrag selbst muss OHNE Fett sein (sonst zählt das Fett doppelt)
// • andere Zusätze (Schwarte, Sahne, Käse …) → der Eintrag OHNE diesen Zusatz
// • "Gehört das zu dir?" mit „Nein“ als Antwort → zählt erst nach einem „Ja“
const FAT_EXTRA = /fett|öl|oel|butter|schmalz|margarine|\boil\b/i;
const FRY_HINT = /brat|pfanne|geschwenkt|frittier|zubereit|gedünstet|gedunstet|angeschwitzt|geröstet|mit fett|mit öl|mit oel|mit butter|in butter|in öl|in oel|in fett/i;
const NOT_FRY = /mayo|remoulade|aioli|dressing|kräuterbutter|krauterbutter|aufstrich|\bdip|aufs brot|auf dem brot|auf das brot|aufs toast|auf den toast|auf dem toast|aufs gebäck|gestrichen|bestrichen|drauf/i;
function markPhotoQuestions(out) {
  const n = out.items.length;
  // ohne Nummer: der Eintrag, der in der Frage vorkommt ("Hast du das Rührei mit Fett gebraten?")
  const inQuestion = (q) => {
    const qt = normalize(q.text);
    return out.items.findIndex((x) => normalize(x.name).split(" ").some((w) => w.length > 3 && qt.includes(w.slice(0, Math.max(4, w.length - 2)))));
  };
  for (const q of out.questions || []) {
    for (const o of q.options) {
      const z = o.extra;
      if (z) {
        const pi = z.linkPi != null && z.linkPi < n ? z.linkPi : inQuestion(q);
        const text = `${z.name} ${q.text} ${o.text}`;
        const frying = (z.fat >= 60 || FAT_EXTRA.test(z.name)) && FRY_HINT.test(text) && !NOT_FRY.test(text);
        if (frying) z.frying = true;
        if (pi >= 0 && frying) out.items[pi].fatAsked = true;
        else if (pi >= 0) (out.items[pi].extrasAsked ||= []).includes(z.name) || out.items[pi].extrasAsked.push(z.name);
      }
      const s = o.set;
      if (s && s.pi < n && q.options.some((p) => p.set?.pi === s.pi && p.set.grams <= 0)) out.items[s.pi].askFirst = true;
    }
  }
}

/**
 * Mehrere KI-Durchläufe zusammenführen: Aufteilung vom "mittleren" Durchlauf, Grammzahl und Nährwerte = Median aller passenden Schätzungen.
 * Paare werden nach bester Ähnlichkeit zugeordnet (nicht der Reihe nach); was die Basis übersieht, aber die anderen beiden sehen, kommt dazu.
 */
function mergePhotoRuns(outs) {
  if (outs.length === 1) return outs[0];
  const byCount = [...outs].sort((a, b) => a.items.length - b.items.length);
  const base = byCount[(byCount.length - 1) >> 1];
  const others = outs.filter((o) => o !== base);
  const sim = (x, y) => (x.eigen && x.eigen === y.eigen ? 1 : Math.max(nameSim(x.name, y.name), headSim(x.name, y.name) ? 0.35 : 0));
  // Index in A → Index in B, beste Paare zuerst ("Kartoffelsalat" ↔ "Kartoffelsalat" vor "Kartoffelsalat" ↔ "Grüner Salat")
  const match = (A, B) => {
    const pairs = [];
    A.forEach((x, i) => B.forEach((y, j) => { const v = sim(x, y); if (v >= 0.3) pairs.push([v, i, j]); }));
    pairs.sort((p, q) => q[0] - p[0]);
    const m = new Map(), usedB = new Set();
    for (const [, i, j] of pairs) if (!m.has(i) && !usedB.has(j)) { m.set(i, j); usedB.add(j); }
    return m;
  };
  const groups = base.items.map((x) => [x]);
  const rest = [];
  for (const o of others) {
    const m = match(base.items, o.items);
    m.forEach((j, i) => groups[i].push(o.items[j]));
    const used = new Set(m.values());
    rest.push(o.items.filter((_, j) => !used.has(j)));
  }
  // Mehrheit: zwei von drei Läufen sehen etwas, das die Basis übersehen hat (z. B. die Butterportion) → aufnehmen
  if (rest.length === 2) match(rest[0], rest[1]).forEach((j, i) => groups.push([rest[0][i], rest[1][j]]));
  const items = groups.map((g) => {
    const x = g[0];
    const med = (key) => median(g.map((y) => y[key]));
    return {
      ...x,
      eigen: g.find((y) => y.eigen)?.eigen || null,
      vielleicht: g.find((y) => y.vielleicht)?.vielleicht || null,
      grams: Math.max(1, Math.round(med("grams"))),
      // Nährwerte pro 100 g ebenfalls als Median – zählt, wenn kein BLS-/USDA-Treffer kommt
      kcal: med("kcal"), protein: med("protein"), carbs: med("carbs"), fat: med("fat"),
      estimates: g.length,
    };
  });
  return { ...base, items };
}

const BLS_MATCH_PROMPT = `Du ordnest Lebensmittel Einträgen der deutschen Nährwertdatenbank BLS zu.
Für jedes nummerierte Lebensmittel bekommst du Kandidaten (Code: Name, kcal/100 g).
Wähle den Kandidaten, der GENAU dieses Lebensmittel in DIESER Zubereitung ist (roh/gekocht/gebraten/paniert usw. beachten,
bei Fertiggerichten das passende Gericht). Passt keiner wirklich, nimm null – lieber null als ein falscher Treffer.
Gemeint ist immer das Essen so, wie es gegessen wird: Fleisch, Fisch, Reis, Nudeln, Kartoffeln, Hülsenfrüchte und Knödel gegart –
roh nur bei Obst, Rohkost, Salat, Aufschnitt, Käse, Brot und wenn „roh“ dasteht. Kein Mehl, Pulver oder Getrocknetes, wenn das nicht gemeint ist.
Hinter jedem Lebensmittel steht die Schätzung (kcal/100 g). Passen mehrere Kandidaten zum Namen, nimm den, der in Zubereitung UND Kalorien
am besten dazu passt – nicht automatisch den fettreichsten. „roh gebraten“ heißt in der Pfanne mit viel Fett; aus dem Ofen ist „gebacken“.
Steht „OHNE …“ dabei, wird das extra gezählt: nimm eine Variante ohne diesen Zusatz.
Antworte NUR mit JSON: {"wahl":["CODE oder null", ...]} in derselben Reihenfolge.`;

const FRIED_WITH_FAT = /gebraten|frittiert|in butter|in fett|in ol\b|geschwenkt/;

// Passt der gewählte BLS-Eintrag zur Schätzung? Sonst lieber die KI-Werte behalten als einen falschen Treffer.
function blsPlausible(f, x) {
  const fn = f.n || normalize(f.name);
  // nichts Rohes (Fleisch, Reis, Nudeln …), kein Mehl, Pulver oder Getrocknetes – außer es ist so gemeint
  if (typeof window.blsServedOk === "function" && !window.blsServedOk(f, x.name)) return false;
  // Kalorien grob wie geschätzt (bei wenig Kalorien zählt der Abstand, z. B. Gemüse 25 statt 40)
  if (x.kcal > 0) {
    const ratio = f.kcal / x.kcal;
    if (Math.abs(f.kcal - x.kcal) > 15 && (ratio < 0.62 || ratio > 1.6)) return false;
  } else if (f.kcal > 10) return false; // Wasser, Tee, Kaffee schwarz
  // Eiweiß und Fett nicht völlig anders (z. B. Hollandaise statt Rahmsauce)
  const off = (a, b, lo, hi) => a > 3 && b > 3 && (a / b < lo || a / b > hi);
  if (off(f.protein, x.protein, 0.4, 2.5) || off(f.fat, x.fat, 0.3, 3.3)) return false;
  // Bratfett wird extra gezählt → kein Eintrag, in dem das Fett schon steckt ("Rührei gebraten", "Bratkartoffeln mit Zwiebeln")
  if (x.fatAsked) {
    if (FRIED_WITH_FAT.test(fn) && !/ohne fett/.test(fn)) return false;
    if (f.fat > (x.fat || 0) * 1.5 + 4) return false;
  }
  return true;
}

// Offizielle Laborwerte aus dem BLS übernehmen – die KI wählt aus passenden Kandidaten (bls.js)
async function matchBls(items, lines, onStatus) {
  if (typeof window.blsSearch !== "function" || !items?.length) return;
  try { await window.loadBls(); } catch { return; }
  const jobs = [];
  items.forEach((x, i) => {
    if (x.source) return; // schon genaue Werte (z. B. eigenes Gericht)
    const seen = new Set();
    const cands = [];
    const add = (list) => { for (const f of list) if (!seen.has(f.code)) { seen.add(f.code); cands.push(f); } };
    if (x.fatAsked && typeof window.blsFatFree === "function") add(window.blsFatFree(x.name)); // Bratfett kommt extra dazu
    // "served": zubereitete Varianten zuerst (gekochter Reis statt Reis roh, Mehl oder Grieß)
    for (const q of [x.name, lines?.[i]]) if (q) add(window.blsSearch(q, 12, { loose: true, served: true }));
    if (cands.length) jobs.push({ x, cands: cands.slice(0, 16) });
  });
  if (!jobs.length) return;
  onStatus?.("Gleiche mit der deutschen Nährwertdatenbank (BLS) ab …");
  const text = jobs.map((j, n) => `${n + 1}. ${j.x.name}${j.x.grams ? ` (${j.x.grams} g)` : ""}` +
    (j.x.kcal > 0 ? `, Schätzung ca. ${Math.round(j.x.kcal)} kcal/100 g` : "") +
    (j.x.fatAsked ? " – OHNE Bratfett (das Fett wird extra gezählt): nimm eine Variante „ohne Fett“, sonst null" : "") +
    (j.x.extrasAsked?.length ? ` – OHNE ${j.x.extrasAsked.join(", ")} (wird extra gezählt)` : "") + "\n" +
    j.cands.map((f) => `   ${f.code}: ${f.name} (${Math.round(f.kcal)} kcal)`).join("\n")).join("\n");
  // Leere oder kaputte Antwort (z. B. kurz überlastet) → einmal wiederholen, sonst blieben alle Posten bei den KI-Werten
  let wahl = null;
  for (let attempt = 0; attempt < 2 && !Array.isArray(wahl); attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1500));
    const res = await ask([{ role: "user", content: text }], "", () => {}, null, BLS_MATCH_PROMPT);
    try { wahl = JSON.parse(res.text.slice(res.text.indexOf("{"), res.text.lastIndexOf("}") + 1)).wahl; } catch { wahl = null; }
  }
  if (!Array.isArray(wahl)) return;
  jobs.forEach((j, n) => {
    const f = j.cands.find((c) => c.code === wahl[n]);
    if (!f || !blsPlausible(f, j.x)) return;
    Object.assign(j.x, { kcal: Math.round(f.kcal), protein: f.protein, carbs: f.carbs, fat: f.fat, source: "bls", srcName: f.name, blsCode: f.code });
  });
}

// Erst BLS (deutsche Laborwerte inkl. Zubereitung), dann USDA für den Rest (online.js)
async function refineItems(out, onStatus, lines) {
  if (!out.items?.length) return out;
  try { await matchBls(out.items, lines, onStatus); } catch {}
  // USDA "fried"/"scrambled" enthält schon Fett – nicht nehmen, wenn das Bratfett extra abgefragt wird
  const rest = out.items.filter((x) => x.usda && !x.source && !(x.fatAsked && /fried|scrambled|saute/i.test(x.usda)));
  if (rest.length && typeof window.refineWithUsda === "function") {
    onStatus?.("Gleiche mit der USDA-Datenbank ab …");
    try { await window.refineWithUsda(rest); } catch {}
  }
  return out;
}

function readItems(res) {
  if (res.error && !res.text) return { items: [], error: res.error };
  try {
    const num = (v) => Math.max(0, Number(String(v ?? 0).replace(",", ".")) || 0);
    const parsed = parseJson(res.text);
    const items = (parsed.items || []).map((x) => ({
      name: String(x.name || "").trim(),
      count: num(x.anzahl) || 1,
      unit: String(x.einheit || "Portion").trim(),
      grams: num(x.gramm),
      kcal: num(x.kcal100),
      protein: num(x.eiweiss100),
      carbs: num(x.kh100),
      fat: num(x.fett100),
      usda: typeof x.usda === "string" && x.usda.trim() ? x.usda.trim() : null,
      eigen: x.eigen ? String(x.eigen) : null,
      vielleicht: x.vielleicht ? String(x.vielleicht) : null,
      // Foto: Bausteine für die eigene Gramm-Rechnung (applyPhotoGeometry)
      pieceG: num(x.stueck_g),
      area: num(x.flaeche),
      height: num(x.hoehe),
      density: num(x.dichte),
      on: num(x.auf) >= 1 ? Math.round(num(x.auf)) - 1 : null,
    }));
    // Rückfragen zum Foto (optional)
    const questions = (parsed.fragen || [])
      .slice(0, 4)
      .map((q) => ({
        text: String(q.frage || "").trim(),
        options: (q.optionen || []).slice(0, 4).map((o) => {
          const z = o.zusatz;
          return {
            text: String(o.text || "").trim(),
            factor: o.faktor != null ? Math.min(2, Math.max(0, num(o.faktor))) : null,
            extra: z && num(z.gramm) > 0 ? {
              name: String(z.name || "").trim() || "Zusatz", count: 1, unit: "Portion", grams: num(z.gramm),
              kcal: num(z.kcal100), protein: num(z.eiweiss100), carbs: num(z.kh100), fat: num(z.fett100),
              linkPi: num(z.nr) >= 1 ? Math.round(num(z.nr)) - 1 : null, // gehört zu diesem Eintrag (z. B. Bratfett zum Rührei)
            } : null,
            // "Schwein oder Rind?" → anderer Eintrag mit eigenen Werten
            swap: o.statt && num(o.statt.nr) >= 1 && String(o.statt.name || "").trim() ? {
              pi: Math.round(num(o.statt.nr)) - 1, src: "ai",
              food: { name: String(o.statt.name).trim(), kcal: num(o.statt.kcal100), protein: num(o.statt.eiweiss100), carbs: num(o.statt.kh100), fat: num(o.statt.fett100) },
            } : null,
            // "Gehört das Bier zu dir?" → Menge dieses einen Eintrags (0 = weglassen)
            set: o.menge && num(o.menge.nr) >= 1 ? { pi: Math.round(num(o.menge.nr)) - 1, grams: num(o.menge.gramm) } : null,
          };
        }).filter((o) => o.text),
      }))
      .filter((q) => q.text && q.options.length >= 2);
    const plate = num(parsed.teller_cm);
    return { items, questions, plate: plate >= 12 && plate <= 40 ? plate : 0 };
  } catch (err) {
    console.warn("KI-Schätzung nicht lesbar:", res.text);
    return { items: [], error: "Die KI-Antwort war unvollständig." };
  }
}

window.aiChat = {
  provider: () => "puter",
  label: () => "Puter-KI",
  isOn,
  puter: { preload: () => loadPuter().catch(() => {}), signIn: puterSignIn, signOut: puterSignOut, user: puterUser },
  ask,
  estimate,
  research,
  estimatePhoto,
  estimateLeftovers,
};
window.dispatchEvent(new Event("ai-ready"));
