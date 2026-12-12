"use strict";
// Eigene Kamera für Essensfotos – genauer als die normale Kamera-App:
// • Hilfskreis: ganzer Teller im Bild, genau von oben (Maßstab für die Mengen)
// • Licht-Check: warnt, wenn es zu dunkel ist (dunkle Fotos = schlechtere Schätzung)
// • Optional ein 2. Foto schräg von der Seite – zeigt die Höhe (Reis, Auflauf, Kuchen …)
// Beide Fotos werden beschriftet zu einem Bild zusammengesetzt, damit die KI sie gemeinsam auswertet.
// Geht die Kamera nicht (alter Browser, keine Erlaubnis), wird die normale Kamera-App geöffnet.

let cam = null; // { stream, mode, shots: [canvas], onDone, fallback, lightTimer }

const CAM_TEXT = {
  meal: [
    { step: "1/2 · Von oben", hint: "Ganzen Teller in den Kreis – genau von oben. Besteck oder Hand daneben hilft beim Maßstab." },
    { step: "2/2 · Schräg (optional)", hint: "Jetzt schräg von der Seite (ca. 45°) – so sieht die KI, wie hoch das Essen ist." },
  ],
  rest: [{ step: "Reste", hint: "Fotografiere, was übrig geblieben ist – genau von oben, ganzer Teller." }],
};

/**
 * Kamera öffnen. onDone(file) bekommt ein JPEG; fallback() öffnet die normale Kamera-App.
 * Muss aus einem Tipp heraus aufgerufen werden (wegen fallback und Kamera-Erlaubnis).
 */
function openCamera({ mode = "meal", onDone, fallback }) {
  if (!navigator.mediaDevices?.getUserMedia) return fallback?.();
  if (cam) closeCamera(); // alte Sitzung sauber beenden
  const session = (cam = { stream: null, mode, shots: [], onDone, fallback, lightTimer: null });
  $("camError").hidden = true;
  $("camWarn").hidden = true;
  $("camThumb").hidden = true;
  showCamStep();
  $("camDialog").showModal();
  navigator.mediaDevices
    .getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false })
    .then((stream) => {
      // inzwischen geschlossen oder neu geöffnet → diesen Stream sofort beenden (sonst bleibt die Kamera an)
      if (cam !== session || !$("camDialog").open) return stream.getTracks().forEach((t) => t.stop());
      cam.stream = stream;
      const v = $("camVideo");
      v.srcObject = stream;
      v.play().catch(() => {});
      clearInterval(cam.lightTimer);
      countFrames(session);
      cam.lightTimer = setInterval(checkLight, 700);
    })
    .catch(() => {
      if (cam !== session) return;
      $("camError").hidden = false; // Erlaubnis verweigert o. Ä. → Knopf für die normale Kamera-App
    });
}

function showCamStep() {
  const steps = CAM_TEXT[cam.mode];
  const s = steps[Math.min(cam.shots.length, steps.length - 1)];
  $("camStep").textContent = s.step;
  $("camHint").textContent = s.hint;
  $("camSkip").hidden = !(cam.mode === "meal" && cam.shots.length === 1);
  $("camGuide").classList.toggle("side", cam.mode === "meal" && cam.shots.length === 1);
}

// Licht-Check. iPhones hellen dunkle Szenen automatisch auf (Belichtung/Verstärkung) – der Mittelwert allein
// bleibt dann „normal“. Deshalb zusätzlich: kein einziger heller Bereich (flaues, aufgehelltes Bild)
// und eine stark gesunkene Bildrate (die Kamera belichtet bei wenig Licht länger).
function checkLight() {
  const v = $("camVideo");
  if (!v.videoWidth || !cam) return;
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d", { willReadFrequently: true });
  // nur die Bildmitte (dort liegt der Teller)
  const s = Math.min(v.videoWidth, v.videoHeight) * 0.7;
  g.drawImage(v, (v.videoWidth - s) / 2, (v.videoHeight - s) / 2, s, s, 0, 0, 32, 32);
  const d = g.getImageData(0, 0, 32, 32).data;
  const ys = [];
  for (let i = 0; i < d.length; i += 4) ys.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
  ys.sort((a, b) => a - b);
  const mean = ys.reduce((a, b) => a + b, 0) / ys.length;
  const p90 = ys[Math.floor(ys.length * 0.9)];
  // Bildrate seit dem letzten Check
  let slow = false;
  if (cam.frames != null) {
    const now = performance.now();
    const fps = cam.lastCheck ? (cam.frames * 1000) / (now - cam.lastCheck) : 30;
    cam.frames = 0;
    cam.lastCheck = now;
    cam.slowCount = fps < 18 ? (cam.slowCount || 0) + 1 : 0;
    slow = cam.slowCount >= 2;
  }
  const dark = mean < 55 || p90 < 90 || (slow && mean < 120);
  $("camWarn").hidden = !dark;
}

// Bildrate messen (Safari/Chrome: requestVideoFrameCallback)
function countFrames(session) {
  const v = $("camVideo");
  if (!v.requestVideoFrameCallback) return;
  session.frames = 0;
  const tick = () => {
    if (cam !== session) return;
    session.frames++;
    v.requestVideoFrameCallback(tick);
  };
  v.requestVideoFrameCallback(tick);
}

// Ausschnitt des Hilfskreises im Videobild (Anteile 0–1), mit etwas Rand.
// Das Video ist mit object-fit: cover skaliert → Bildschirm- in Videokoordinaten umrechnen.
function guideCrop() {
  const v = $("camVideo");
  const ring = document.querySelector("#camGuide .cam-ring");
  const vw = v.videoWidth, vh = v.videoHeight;
  if (!ring || !vw) return { x: 0, y: 0, w: 1, h: 1 };
  const vr = v.getBoundingClientRect();
  const rr = ring.getBoundingClientRect();
  const k = Math.max(vr.width / vw, vr.height / vh);
  const offX = (vr.width - vw * k) / 2, offY = (vr.height - vh * k) / 2;
  const pad = 0.12; // etwas Umgebung mitnehmen (Besteck, Hand als Maßstab)
  let x0 = (rr.left - vr.left - offX) / k - (rr.width / k) * pad;
  let y0 = (rr.top - vr.top - offY) / k - (rr.height / k) * pad;
  let x1 = (rr.right - vr.left - offX) / k + (rr.width / k) * pad;
  let y1 = (rr.bottom - vr.top - offY) / k + (rr.height / k) * pad;
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(vw, x1); y1 = Math.min(vh, y1);
  if (x1 - x0 < vw * 0.2 || y1 - y0 < vh * 0.2) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: x0 / vw, y: y0 / vh, w: (x1 - x0) / vw, h: (y1 - y0) / vh };
}

// Ausschnitt aus einer Bildquelle (Video oder Foto) als Canvas
function cropTo(src, sw, sh, r) {
  const c = document.createElement("canvas");
  c.width = Math.round(sw * r.w);
  c.height = Math.round(sh * r.h);
  c.getContext("2d").drawImage(src, sw * r.x, sh * r.y, sw * r.w, sh * r.h, 0, 0, c.width, c.height);
  return c;
}

function grabFrame(r) {
  const v = $("camVideo");
  return cropTo(v, v.videoWidth, v.videoHeight, r);
}

// Echtes Foto (volle Sensorauflösung, eigene Belichtung) – wo der Browser es kann (Android/Chrome).
// Sonst – z. B. iPhone/Safari – das aktuelle Videobild.
async function grabShot(r) {
  const v = $("camVideo");
  const track = cam?.stream?.getVideoTracks()[0];
  if (typeof ImageCapture === "function" && track) {
    try {
      const blob = await Promise.race([
        new ImageCapture(track).takePhoto(),
        new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 2500)),
      ]);
      const bmp = await createImageBitmap(blob);
      // Nur verwenden, wenn das Foto denselben Bildausschnitt hat wie das Video (gleiches Seitenverhältnis)
      if (Math.abs(bmp.width / bmp.height - v.videoWidth / v.videoHeight) < 0.03) {
        const c = cropTo(bmp, bmp.width, bmp.height, r);
        bmp.close?.();
        return c;
      }
      bmp.close?.();
    } catch {
      /* Foto nicht möglich → Videobild */
    }
  }
  return grabFrame(r);
}

// Fotos untereinander, gleich breit, mit Beschriftung "VON OBEN" / "SCHRÄG".
// Gleich in der Endgröße (längste Seite 1536 px), damit das Bild nicht noch einmal verkleinert und neu komprimiert wird.
function stitchShots(shots) {
  const MAX = 1536, GAP = 8;
  const labels = shots.length > 1 ? ["1 · VON OBEN", "2 · SCHRÄG (für die Höhe)"] : [null];
  const rel = shots.map((s) => s.height / s.width); // Höhe bei Breite 1
  const relH = rel.reduce((a, b) => a + b, 0);
  const W = Math.floor(Math.min(MAX, (MAX - GAP * (shots.length - 1)) / relH, Math.max(...shots.map((s) => s.width))));
  const heights = rel.map((q) => Math.round(q * W));
  const out = document.createElement("canvas");
  out.width = W;
  out.height = heights.reduce((a, b) => a + b, 0) + (shots.length - 1) * GAP;
  const g = out.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, out.width, out.height);
  let y = 0;
  shots.forEach((s, i) => {
    g.drawImage(s, 0, y, W, heights[i]);
    if (labels[i]) {
      const fs = Math.round(Math.max(22, W / 32));
      g.font = `bold ${fs}px -apple-system, system-ui, sans-serif`;
      const w = g.measureText(labels[i]).width + fs;
      g.fillStyle = "rgba(0,0,0,.65)";
      g.fillRect(fs * 0.4, y + fs * 0.4, w, fs * 1.5);
      g.fillStyle = "#fff";
      g.fillText(labels[i], fs * 0.9, y + fs * 1.5);
    }
    y += heights[i] + GAP;
  });
  return out;
}

function finishCamera() {
  const shots = cam.shots;
  const done = cam.onDone;
  closeCamera();
  if (!shots.length) return;
  stitchShots(shots).toBlob((blob) => {
    if (blob) done(new File([blob], "essen.jpg", { type: "image/jpeg" }));
  }, "image/jpeg", 0.92);
}

function closeCamera() {
  if (cam) {
    clearInterval(cam.lightTimer);
    cam.stream?.getTracks().forEach((t) => t.stop());
  }
  $("camVideo").srcObject = null;
  if ($("camDialog").open) $("camDialog").close();
  cam = null;
}

$("camShutter").addEventListener("click", async () => {
  if (!cam?.stream || !$("camVideo").videoWidth || cam.busy) return;
  // Doppeltipp: sonst landet dasselbe Bild von oben auch als „schräg“ bei der KI (falsche Höhe)
  const now = Date.now();
  if (now - (cam.lastShot || 0) < 800) return;
  cam.lastShot = now;
  const session = cam;
  session.busy = true;
  const shot = await grabShot(guideCrop()); // nur der Bereich im Hilfskreis (+ etwas Rand)
  session.busy = false;
  if (cam !== session) return; // inzwischen geschlossen
  cam.shots.push(shot);
  // kurzer Blitz als Rückmeldung
  $("camDialog").classList.add("flash");
  setTimeout(() => $("camDialog").classList.remove("flash"), 150);
  const t = $("camThumb");
  t.src = shot.toDataURL("image/jpeg", 0.5);
  t.hidden = false;
  if (cam.shots.length >= CAM_TEXT[cam.mode].length) return finishCamera();
  showCamStep();
});

$("camSkip").addEventListener("click", finishCamera);
$("camClose").addEventListener("click", closeCamera);
$("camDialog").addEventListener("cancel", (e) => { e.preventDefault(); closeCamera(); });
$("camFallback").addEventListener("click", () => {
  const fb = cam?.fallback;
  closeCamera();
  fb?.();
});
