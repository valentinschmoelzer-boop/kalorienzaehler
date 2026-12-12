"use strict";
// Plus-Menü: alle Wege, etwas einzutragen – Essen (Text, Foto, Galerie, Barcode, Suche, Sprache), KI fragen, Gewicht, Wasser

const menu = $("actionMenu");

$("fabAdd").addEventListener("click", () => {
  if (menu.open) return menu.close();
  menu.showModal();
});

// Tippen neben das Menü schließt es
menu.addEventListener("click", (e) => {
  if (e.target === menu) menu.close();
});

const ACTIONS = {
  describe() {
    openFoodAdd();
    $("addSearch").focus(); // im Tipp-Ereignis, damit am Handy die Tastatur aufgeht
  },
  camera() {
    openFoodAdd();
    openCamera({ onDone: startPhoto, fallback: () => $("photoInput").click() }); // eigene Kamera mit Hilfskreis
  },
  import() {
    $("photoImport").click(); // Galerie (ohne capture = Fotos auswählen)
  },
  scan() {
    openFoodAdd();
    $("scanBtn").click();
  },
  ai() {
    switchTab("chat");
    $("chatInput").focus();
  },
  search() {
    openFoodAdd();
    $("addSearch").placeholder = "Lebensmittel suchen …";
    $("addSearch").focus();
  },
  weight: openWeightQuick,
  voice: openVoice,
  water: openWaterQuick,
};

menu.addEventListener("click", (e) => {
  const b = e.target.closest("[data-action]");
  if (!b) return;
  menu.close();
  ACTIONS[b.dataset.action]?.();
});

$("addDialog").addEventListener("close", () => {
  $("addSearch").placeholder = "z. B. 1 Zimtschnecke, 1 Spiegelei";
});

// Foto aus der Galerie
$("photoImport").addEventListener("change", () => {
  const file = $("photoImport").files[0];
  $("photoImport").value = "";
  if (!file) return;
  openFoodAdd();
  startPhoto(file);
});

// ---------- Gewicht ----------
let weightDay = null;
function quickDayText(prefix, d) {
  const dl = dayLabel(d);
  return /^(Heute|Gestern|Morgen)$/.test(dl) ? `${prefix} ${dl.toLowerCase()}` : `${prefix} am ${dl}`;
}
function openWeightQuick() {
  const day = (weightDay = currentDay);
  const last = Object.keys(state.weights || {}).sort().pop();
  $("weightQuickInput").value = state.weights?.[day] != null ? String(state.weights[day]).replace(".", ",") : "";
  $("weightQuickHint").textContent = state.weights?.[day] != null
    ? `${dayLabel(day)} schon eingetragen – zum Ändern einfach überschreiben.`
    : last ? `Zuletzt: ${String(state.weights[last]).replace(".", ",")} kg` : "";
  const h = $("weightQuick").querySelector("h2");
  if (h) h.textContent = quickDayText("Gewicht", day);
  $("weightQuick").returnValue = ""; // sonst speichert Esc mit dem „ok“ vom letzten Mal
  $("weightQuick").showModal();
  $("weightQuickInput").focus();
}

$("weightQuick").addEventListener("close", () => {
  if ($("weightQuick").returnValue !== "ok") return;
  const kg = Number($("weightQuickInput").value.trim().replace(",", "."));
  if (!(kg >= 20 && kg <= 400)) return showToast("Bitte ein Gewicht zwischen 20 und 400 kg eingeben.");
  state.weights[weightDay || currentDay] = round(kg, 1);
  save();
  renderWeight();
  renderHistory();
  if (typeof renderTips === "function") renderTips();
  showToast(`Gewicht gespeichert: ${String(round(kg, 1)).replace(".", ",")} kg`);
});
$("weightQuickForm").addEventListener("submit", (e) => {
  // Enter und „Speichern“: ungültige Eingabe → Dialog offen lassen, statt sie zu verwerfen
  const kg = Number($("weightQuickInput").value.trim().replace(",", "."));
  if (!(kg >= 20 && kg <= 400)) {
    e.preventDefault();
    $("weightQuickHint").textContent = "Bitte ein Gewicht zwischen 20 und 400 kg eingeben, z. B. 72,5.";
    $("weightQuickInput").focus();
  }
});

// ---------- Wasser ----------
function openWaterQuick() {
  renderWaterQuick();
  $("waterQuick").showModal();
}

function renderWaterQuick() {
  const now = state.water?.[currentDay] || 0;
  const goal = state.goals?.water || 0;
  $("waterQuickNow").textContent = `${dayLabel(currentDay)}: ${fmt(now)} ml${goal ? ` von ${fmt(goal)} ml` : ""}`;
  const glass = typeof glassSize === "function" ? glassSize() : 250;
  const sizes = [[glass, "1 Glas"], [330, "Dose / kleine Flasche"], [500, "Flasche"], [1000, "Große Flasche"]];
  $("waterQuickGrid").innerHTML = sizes
    .map(([ml, what]) => `<button type="button" data-ml="${ml}">+ ${ml >= 1000 ? `${ml / 1000} l` : `${ml} ml`}<small>${what}</small></button>`)
    .join("");
}

$("waterQuickGrid").addEventListener("click", (e) => {
  const b = e.target.closest("[data-ml]");
  if (!b) return;
  const today = currentDay; // der gerade offene Tag
  const before = state.water[today] || 0;
  state.water[today] = before + Number(b.dataset.ml);
  save();
  renderWater();
  renderHistory();
  if (typeof renderTips === "function") renderTips();
  renderWaterQuick();
  showToast(`+${b.dataset.ml} ml Wasser`, () => {
    state.water[today] = before;
    if (!before) delete state.water[today];
    save(); renderWater(); renderHistory();
    if (typeof renderTips === "function") renderTips();
    if ($("waterQuick").open) renderWaterQuick();
  });
});

// ---------- Essen per Sprache ----------
// Spracherkennung des Browsers (Safari/Chrome). Der Text landet danach im Essen-Dialog, der ihn wie getippten Text auswertet.
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
let voiceFinal = "";
let voiceInterim = "";
let voiceOn = false;

function openVoice() {
  if (!Recognition) {
    // Kein Spracherkenner (z. B. ältere Browser): Diktier-Taste der Tastatur nutzen
    openFoodAdd();
    $("addSearch").focus();
    return showToast("Tipp: Tipp auf das 🎤 an der Tastatur und sprich, was du gegessen hast.");
  }
  voiceFinal = voiceInterim = "";
  showVoiceText();
  $("voiceStatus").textContent = "Sprich einfach los – z. B. „Zwei Semmeln mit Butter und ein Kakao“.";
  $("voiceDialog").showModal();
  startVoice();
}

function showVoiceText() {
  const t = (voiceFinal + " " + voiceInterim).trim();
  $("voiceText").textContent = t;
  $("voiceDone").disabled = !t;
}

function startVoice() {
  try {
    rec = new Recognition();
    rec.lang = "de-AT";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      voiceInterim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) voiceFinal = (voiceFinal + " " + r[0].transcript).trim();
        else voiceInterim += r[0].transcript;
      }
      showVoiceText();
    };
    rec.onerror = (e) => {
      $("voiceStatus").textContent =
        e.error === "not-allowed" || e.error === "service-not-allowed"
          ? "Kein Zugriff aufs Mikrofon. Erlaube es in den Einstellungen (Safari → Mikrofon) oder nutze das 🎤 an der Tastatur."
          : e.error === "no-speech" ? "Nichts gehört – tipp aufs Mikrofon und versuch's nochmal."
          : "Spracherkennung gerade nicht verfügbar – nutze das 🎤 an der Tastatur.";
    };
    rec.onend = () => {
      voiceOn = false;
      $("voiceMic").classList.remove("on");
      if (voiceInterim) { voiceFinal = (voiceFinal + " " + voiceInterim).trim(); voiceInterim = ""; showVoiceText(); }
      if (voiceFinal && $("voiceStatus").textContent.startsWith("Ich höre")) $("voiceStatus").textContent = "Passt das? Dann tipp auf „Übernehmen“ – oder aufs Mikrofon für mehr.";
    };
    rec.start();
    voiceOn = true;
    $("voiceMic").classList.add("on");
    $("voiceStatus").textContent = "Ich höre zu … tipp aufs Mikrofon, wenn du fertig bist.";
  } catch {
    $("voiceStatus").textContent = "Spracherkennung konnte nicht starten – nutze das 🎤 an der Tastatur.";
  }
}

function stopVoice() {
  if (rec && voiceOn) { try { rec.stop(); } catch {} }
}

$("voiceMic").addEventListener("click", () => (voiceOn ? stopVoice() : startVoice()));
$("voiceCancel").addEventListener("click", () => { voiceFinal = ""; $("voiceDialog").close(); });
$("voiceDialog").addEventListener("close", () => {
  if (rec) { try { rec.abort(); } catch {} rec = null; }
  voiceOn = false;
  $("voiceMic").classList.remove("on");
});

$("voiceDone").addEventListener("click", () => {
  const text = (voiceFinal + " " + voiceInterim).trim();
  voiceFinal = voiceInterim = "";
  $("voiceDialog").close();
  if (!text) return;
  openFoodAdd();
  const inp = $("addSearch");
  inp.value = text;
  mealForced = true; // gesprochener Text = immer als Mahlzeit auswerten (auch bei nur einem Lebensmittel)
  inp.dispatchEvent(new Event("input", { bubbles: true }));
});
