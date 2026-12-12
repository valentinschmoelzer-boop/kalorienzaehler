"use strict";
// Barcode-Scanner: Kamera → Barcode erkennen → Produkt bei Open Food Facts nachschlagen.
// Nutzt die eingebaute BarcodeDetector-API (Android/Chrome) und sonst die ZXing-Bibliothek (iPhone/Safari).

const scan = {
  stream: null,
  running: false,
  run: 0, // Start-Token: alte Starts nach Schließen/Neustart ignorieren
  detect: null, // async (video) => Barcode-Text oder null
  canvas: document.createElement("canvas"),
};

function setScanStatus(text) {
  $("scanStatus").textContent = text;
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = src;
    el.onload = resolve;
    el.onerror = () => reject(new Error("Konnte " + src + " nicht laden"));
    document.head.appendChild(el);
  });
}

async function createDetector() {
  const formats = ["ean_13", "ean_8", "upc_a", "upc_e"];
  if ("BarcodeDetector" in window) {
    try {
      const supported = await BarcodeDetector.getSupportedFormats();
      if (formats.some((f) => supported.includes(f))) {
        const det = new BarcodeDetector({ formats: formats.filter((f) => supported.includes(f)) });
        return async (video) => (await det.detect(video))[0]?.rawValue || null;
      }
    } catch {
      /* weiter mit ZXing */
    }
  }

  if (!window.ZXing) await loadScript("vendor/zxing.min.js");
  const Z = window.ZXing;
  const hints = new Map();
  hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [
    Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E,
  ]);
  hints.set(Z.DecodeHintType.TRY_HARDER, true);
  const reader = new Z.MultiFormatReader();
  reader.setHints(hints);

  return async (video) => {
    // Nur den Bereich im Scan-Rahmen auswerten (schneller und genauer)
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) return null;
    const cw = Math.round(vw * 0.8), ch = Math.round(vh * 0.4);
    const scale = Math.min(1, 800 / cw);
    scan.canvas.width = Math.round(cw * scale);
    scan.canvas.height = Math.round(ch * scale);
    const ctx = scan.canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(video, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, scan.canvas.width, scan.canvas.height);
    try {
      const src = new Z.HTMLCanvasElementLuminanceSource(scan.canvas);
      return reader.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(src))).getText();
    } catch {
      return null; // kein Barcode in diesem Bild
    } finally {
      reader.reset();
    }
  };
}

async function startScanner() {
  const run = ++scan.run;
  const stale = () => run !== scan.run || !$("scanDialog").open;
  $("manualBarcode").value = "";
  setScanStatus("Kamera wird gestartet…");
  $("scanDialog").showModal();

  if (!navigator.mediaDevices?.getUserMedia) {
    setScanStatus("Kamera nicht verfügbar (nur über https möglich). Nummer unten eintippen.");
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
  } catch (err) {
    if (stale()) return;
    setScanStatus(
      err.name === "NotAllowedError"
        ? "Kein Kamerazugriff erlaubt. Bitte in den Einstellungen erlauben oder Nummer eintippen."
        : "Kamera konnte nicht gestartet werden. Nummer unten eintippen."
    );
    return;
  }
  if (stale()) { stream.getTracks().forEach((t) => t.stop()); return; } // inzwischen abgebrochen
  scan.stream = stream;

  const video = $("scanVideo");
  video.srcObject = scan.stream;
  await video.play().catch(() => {});

  try {
    scan.detect ||= await createDetector();
  } catch {
    if (!stale()) setScanStatus("Scanner konnte nicht geladen werden. Nummer unten eintippen.");
    return;
  }
  if (stale()) return;

  setScanStatus("Barcode in den Rahmen halten…");
  scan.running = true;
  const loop = async () => {
    if (!scan.running || run !== scan.run) return;
    let code = null;
    try {
      code = await scan.detect(video);
    } catch {
      /* einzelnes Bild fehlgeschlagen – weiter */
    }
    if (code && scan.running && run === scan.run) {
      navigator.vibrate?.(80);
      stopScanner();
      return handleBarcode(code);
    }
    setTimeout(loop, 120);
  };
  loop();
}

function stopScanner() {
  scan.running = false;
  scan.run++;
  scan.stream?.getTracks().forEach((t) => t.stop());
  scan.stream = null;
  $("scanVideo").srcObject = null;
}

// Wert aus Open-Food-Facts-Nährwerten lesen (pro 100 g)
function offNumber(n, key) {
  const v = Number(n[key + "_100g"]);
  return Number.isFinite(v) ? v : null;
}

async function lookupBarcode(code) {
  const url =
    `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json` +
    `?fields=product_name,product_name_de,generic_name_de,generic_name,brands,serving_quantity,nutriments`;
  const res = await timeoutFetch(url, 8000);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("HTTP " + res.status);
  const data = await res.json();
  if (data.status !== 1 || !data.product) return null;

  const p = data.product;
  const n = p.nutriments || {};
  let kcal = offNumber(n, "energy-kcal");
  if (kcal == null && offNumber(n, "energy") != null) kcal = offNumber(n, "energy") / 4.184; // kJ → kcal
  const name = (p.product_name_de || p.product_name || p.generic_name_de || p.generic_name || "").trim();
  const brand = (p.brands || "").split(",")[0].trim();

  return {
    name: name ? (brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${name} (${brand})` : name) : brand || `Produkt ${code}`,
    kcal: kcal == null ? null : Math.round(kcal),
    protein: round(offNumber(n, "proteins") ?? 0, 1),
    carbs: round(offNumber(n, "carbohydrates") ?? 0, 1),
    fat: round(offNumber(n, "fat") ?? 0, 1),
    portion: Math.round(Number(p.serving_quantity) || 100) || 100,
  };
}

async function handleBarcode(code) {
  code = String(code).replace(/\D/g, "");
  $("manualBarcode").value = code;

  // Schon einmal gescannt? Dann ohne Internet aus der eigenen Datenbank.
  const known = state.foods.find((f) => f.barcode === code);
  if (known) return finishScan(known, `Aus deiner Datenbank: ${known.name}`);

  if (scan.busy === code) return; // doppelt abgeschickt
  scan.busy = code;
  const seq = ++scanSeq;
  setScanStatus(`Barcode ${code} – suche Produkt…`);
  let product;
  try {
    product = await lookupBarcode(code);
  } catch {
    if (seq === scanSeq && $("scanDialog").open) setScanStatus("Keine Verbindung zu Open Food Facts. Bitte später erneut versuchen.");
    return;
  } finally {
    if (scan.busy === code) scan.busy = null;
  }
  // Inzwischen geschlossen oder neu gescannt → Ergebnis verwerfen
  if (seq !== scanSeq || !$("scanDialog").open) return;

  if (!product || product.kcal == null) {
    $("scanDialog").close();
    $("addName").value = product?.name || "";
    $("addSaveToDb").checked = true;
    document.querySelector("details.more").open = true;
    pendingBarcode = code;
    showScanInfo(
      product
        ? `„${product.name}“ gefunden, aber ohne Nährwerte – bitte von der Packung abschreiben.`
        : `Barcode ${code} ist nicht in Open Food Facts. Werte von der Packung eintragen – sie werden gespeichert.`
    );
    $("addName").focus();
    return;
  }

  // Parallel (doppelt) abgeschickt? Dann gibt es das Produkt inzwischen schon.
  const dup = state.foods.find((f) => f.barcode === code);
  if (dup) return finishScan(dup, `Aus deiner Datenbank: ${dup.name}`);
  const food = { id: uid(), ...product, barcode: code };
  state.foods.push(food);
  save();
  renderFoodDb();
  finishScan(food, `Gefunden: ${food.name} – Werte pro 100 g von Open Food Facts`);
}

function finishScan(food, info) {
  if ($("scanDialog").open) $("scanDialog").close();
  $("addSearch").value = "";
  renderSuggestions("");
  selectFood(food);
  showScanInfo(info);
}

function showScanInfo(text) {
  $("scanInfo").textContent = text;
  $("scanInfo").hidden = false;
}

// Barcode für manuell eingetragene, unbekannte Produkte merken
let pendingBarcode = null;
let scanSeq = 0;

$("scanBtn").addEventListener("click", () => {
  pendingBarcode = null;
  scanSeq++;
  startScanner();
});
$("scanDialog").addEventListener("close", () => { stopScanner(); scanSeq++; });
$("manualBarcodeForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const code = $("manualBarcode").value.replace(/\D/g, "");
  if (code.length < 6) return setScanStatus("Bitte eine gültige Barcode-Nummer eingeben.");
  stopScanner();
  handleBarcode(code);
});
