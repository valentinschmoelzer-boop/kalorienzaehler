"use strict";
// Ernährungs-Chat: beantwortet Fragen zu deinen Daten, zu Lebensmitteln (Datenbank + Internet)
// und häufige Ernährungsfragen. Läuft komplett auf dem Gerät – ohne KI-Dienst, ohne Kosten.
// Außerdem: schwebender "+"-Knopf zum schnellen Eintragen.

// =====================================================================
// Schwebender Knopf "Essen eintragen"
// =====================================================================

// Passende Mahlzeit nach Uhrzeit
function mealByTime(d = new Date()) {
  const h = d.getHours() + d.getMinutes() / 60;
  if (h < 10.5) return "Frühstück";
  if (h < 14.5) return "Mittagessen";
  if (h < 17) return "Snacks";
  if (h < 21.5) return "Abendessen";
  return "Snacks";
}

function setPickedMeal(meal) {
  addMeal = meal;
  $("addMealName").textContent = meal;
  $("addMealPick").querySelectorAll("[data-pick]").forEach((b) => b.classList.toggle("active", b.dataset.pick === meal));
}

// Essen-Dialog mit wählbarer Mahlzeit (passend zur Uhrzeit vorausgewählt) – vom Plus-Menü aus (actions.js)
function openFoodAdd() {
  openAddDialog(mealByTime());
  $("addMealPick").hidden = false; // hier darf man die Mahlzeit noch wechseln
  setPickedMeal(addMeal);
}
$("addMealPick").addEventListener("click", (e) => {
  const b = e.target.closest("[data-pick]");
  if (b) setPickedMeal(b.dataset.pick);
});

document.body.dataset.tab ||= "today";

// =====================================================================
// Chat: Speicher & Darstellung
// =====================================================================

const CHAT_KEY = "kalorienzaehler-chat";
let chatMessages = [];
try { chatMessages = JSON.parse(localStorage.getItem(CHAT_KEY)) || []; } catch { chatMessages = []; }

const CHAT_CHIPS = [
  "Was kann ich heute noch essen?",
  "Wie viel Eiweiß hat Skyr?",
  "Ich hatte 2 Eier und einen Toast",
  "Wie war meine Woche?",
  "Wann erreiche ich mein Ziel?",
  "Wie viel Eiweiß brauche ich?",
  "Ist Intervallfasten sinnvoll?",
  "Was ist gesünder, Reis oder Nudeln?",
];

function saveChat() {
  chatMessages = chatMessages.slice(-60);
  // Fotos brauchen viel Platz: nur die Vorschauen der letzten 5 Fotos behalten
  let pics = 0;
  for (let i = chatMessages.length - 1; i >= 0; i--) {
    const m = chatMessages[i];
    if (m.photo) delete m.photo; // ältere Versionen speicherten das Bild doppelt
    if (m.img && ++pics > 5) { delete m.img; m.text = "📷 Foto"; }
  }
  try { localStorage.setItem(CHAT_KEY, JSON.stringify(chatMessages)); } catch { /* Speicher voll – egal */ }
}

function bubble(m) {
  if (m.from === "user" && !m.img && m.ref) return `<div class="msg user">📷 Foto</div>`;
  if (m.img) return `<div class="msg user photo"><img src="${m.img}" alt="Foto vom Essen" /></div>`;
  return `<div class="msg ${m.from}${m.ai ? " ai" : ""}">${m.from === "user" ? escapeHtml(m.text) : m.html}</div>`;
}

function renderChat() {
  const aiOn = window.aiChat?.isOn();
  const intro = aiOn
    ? `<div class="msg bot ai">Hallo! Ich bin dein Ernährungs-Assistent mit <strong>echter KI (${escapeHtml(window.aiChat.label())})</strong>. Frag mich alles rund um Essen,
      Kalorien, Eiweiß, Abnehmen oder Muskelaufbau – ich kenne deine Ziele und Einträge. Schreib „Ich hatte …“, dann trage ich es ein.</div>`
    : `<div class="msg bot">Hallo! Ich bin dein Ernährungs-Assistent. Frag mich zum Beispiel, <strong>wie viele Kalorien</strong> etwas hat,
    <strong>was du heute noch essen kannst</strong> oder wie viel Eiweiß du brauchst. Du kannst mir auch schreiben, was du gegessen hast –
    dann trage ich es ein.<div class="ai-note">Für echte KI-Antworten – auch kostenlos: unter <strong>Ziele → Erweitert</strong> bei Puter anmelden.</div></div>`;
  $("chatLog").innerHTML = intro + chatMessages.map(bubble).join("");
  if (chatBusy && busyEl) $("chatLog").appendChild(busyEl); // laufende Anfrage nach dem Neuzeichnen weiter anzeigen
  renderChips();
  scrollChat();
}

// Vorschläge: am Anfang alle, später nur noch die nützlichsten
function renderChips() {
  $("chatChips").innerHTML = (chatMessages.length < 2 ? CHAT_CHIPS : CHAT_CHIPS.slice(0, 3))
    .map((c) => `<button type="button" class="chip" data-chip="${escapeHtml(c)}">${escapeHtml(c)}</button>`)
    .join("");
}

function scrollChat() {
  requestAnimationFrame(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" }));
}

function openChat() {
  renderChat();
}

function addMsg(from, content) {
  const m = from === "user" ? { from, text: content } : { from, html: content };
  chatMessages.push(m);
  saveChat();
  $("chatLog").insertAdjacentHTML("beforeend", bubble(m));
  scrollChat();
}

let chatBusy = false;
let busyEl = null; // Lade-/Antwort-Blase der laufenden Anfrage
const chatQueue = []; // während eine Antwort läuft, Gesendetes merken statt verwerfen

function chatNext() {
  chatBusy = false;
  busyEl = null;
  renderChips();
  const next = chatQueue.shift();
  if (next) next();
}

async function sendChat(text) {
  text = text.trim();
  if (!text) return;
  if (chatBusy) return void chatQueue.push(() => sendChat(text));
  chatBusy = true;
  addMsg("user", text);
  try {
    if (useAi(text)) await sendAi(text);
    else await sendLocal(text);
  } finally {
    chatNext();
  }
}

function typingBubble() {
  busyEl = Object.assign(document.createElement("div"), { className: "msg bot typing", id: "chatTyping", innerHTML: "<span></span><span></span><span></span>" });
  $("chatLog").appendChild(busyEl);
  return busyEl;
}

// Eingebaute Antworten (ohne KI)
async function sendLocal(text, note = "") {
  const typing = typingBubble();
  scrollChat();
  let html;
  try {
    [html] = await Promise.all([chatAnswer(text), new Promise((r) => setTimeout(r, 450))]);
  } catch (err) {
    console.warn(err);
    html = "Da ist leider etwas schiefgelaufen. Versuch es bitte nochmal.";
  }
  typing.remove();
  addMsg("bot", (note ? `<div class="ai-note">${note}</div>` : "") + html);
}

// ---------- Echte KI (Puter) ----------

// KI nur, wenn ein Key da ist. Eintragen und Notfall-Themen bleiben lokal (schnell, kostenlos, verlässlich).
function useAi(text) {
  if (!window.aiChat?.isOn()) return false;
  const t = " " + normalize(text) + " ";
  if (has(t, ...SAFETY)) return false;
  if (isLogText(text)) return false;
  return true;
}

// Kleines, sicheres Markdown: erst alles escapen, dann **fett**, *kursiv*, Listen, Absätze
function renderMarkdown(md) {
  const lines = escapeHtml(md).split("\n");
  let html = "", list = null;
  const inline = (l) => l
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>")
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>");
  const close = () => { if (list) { html += `</${list}>`; list = null; } };
  for (const raw of lines) {
    const l = raw.trim();
    const ul = l.match(/^[-•*]\s+(.*)/), ol = l.match(/^\d+[.)]\s+(.*)/);
    if (ul || ol) {
      const type = ul ? "ul" : "ol";
      if (list !== type) { close(); html += `<${type} class="chat-list">`; list = type; }
      html += `<li>${inline((ul || ol)[1])}</li>`;
    } else if (!l) {
      close();
      html += "<br>";
    } else {
      close();
      html += inline(l.replace(/^#{1,6}\s+/, "")) + "<br>";
    }
  }
  close();
  return html.replace(/(<br>)+$/, "").replace(/(<br>){3,}/g, "<br><br>");
}

// Alles, was die KI über dich wissen soll – kompakt als Text
function buildAppData() {
  const g = state.goals;
  const today = todayKey();
  const lines = [];
  const now = new Date();
  lines.push(`Datum/Uhrzeit: ${now.toLocaleDateString("de-AT", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}, ${now.toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" })}`);
  lines.push(`Tagesziele: ${fmt(g.kcal)} kcal, Eiweiß ${fmt(g.protein)} g, Kohlenhydrate ${fmt(g.carbs)} g, Fett ${fmt(g.fat)} g, Wasser ${fmt(g.water)} ml` + (g.weight ? `, Zielgewicht ${n1(g.weight)} kg` : ""));
  const p = state.profile;
  if (p && p.age) {
    const sex = p.sex === "m" ? "männlich" : "weiblich";
    const goalType = { lose: "abnehmen", keep: "Gewicht halten", gain: "Muskeln aufbauen/zunehmen" }[p.goalType] || "";
    lines.push(`Profil: ${sex}, ${p.age} Jahre, ${p.height} cm` + (p.bodyFat ? `, Körperfett ${p.bodyFat} %` : "") +
      (p.sessions ? `, Sport ${p.sessions}× pro Woche à ${p.minutes} min` : ", kein regelmäßiger Sport") + (goalType ? `, Ziel: ${goalType}` : ""));
  }
  const w = latestWeight();
  if (w) {
    const tr = typeof weightTrend === "function" ? weightTrend() : null;
    lines.push(`Gewicht zuletzt: ${n1(w)} kg` + (tr ? `, Trend ${tr.perWeek > 0 ? "+" : "−"}${n1(Math.abs(tr.perWeek))} kg/Woche (4 Wochen)` : ""));
  }
  const learned = typeof learnTdee === "function" ? learnTdee() : null;
  if (learned && learned.reliable) lines.push(`Aus den Daten gelernter Verbrauch: ca. ${fmt(learned.tdee)} kcal/Tag`);

  const dayBlock = (key, label) => {
    const entries = state.days[key] || [];
    const t = totals(entries);
    const water = state.water[key] || 0;
    let s = `${label}: ${fmt(t.kcal)} kcal, Eiweiß ${fmt(t.protein)} g, KH ${fmt(t.carbs)} g, Fett ${fmt(t.fat)} g, Wasser ${fmt(water)} ml`;
    if (entries.length) {
      s += "\n" + MEALS.map((m) => {
        const es = entries.filter((e) => e.meal === m);
        return es.length ? `  ${m}: ` + es.map((e) => `${e.name} ${fmt(e.grams)} g (${fmt(e.kcal)} kcal)`).join(", ") : "";
      }).filter(Boolean).join("\n");
    } else s += " – noch nichts eingetragen";
    return s;
  };
  lines.push(dayBlock(today, "Heute"));
  if (currentDay !== today) lines.push(dayBlock(currentDay, `Gerade angezeigter Tag (${dayLabel(currentDay)})`));
  const week = [];
  for (let i = 1; i <= 7; i++) {
    const k = addDays(today, -i);
    const t = totals(state.days[k] || []);
    if (t.kcal) week.push(`${dayLabel(k)} ${fmt(t.kcal)} kcal / ${fmt(t.protein)} g Eiweiß`);
  }
  lines.push(week.length ? `Letzte 7 Tage: ${week.join("; ")}` : "Letzte 7 Tage: keine Einträge");
  return lines.join("\n");
}

// Bisheriger Verlauf als Nachrichten für die KI (abwechselnd, beginnt mit der Person)
function aiHistory() {
  const msgs = [];
  for (const m of chatMessages.slice(-16)) {
    if (m.err) continue;
    const role = m.from === "user" ? "user" : "assistant";
    let content = m.from === "user" ? m.text : m.text || htmlToText(m.html);
    content = (content || "").trim();
    if (!content) continue;
    const last = msgs[msgs.length - 1];
    if (last && last.role === role) last.content += "\n\n" + content;
    else msgs.push({ role, content });
  }
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  return msgs;
}

function htmlToText(html) {
  const d = document.createElement("div");
  d.innerHTML = (html || "").replace(/<br\s*\/?>|<\/li>|<\/div>|<\/tr>/gi, "$&\n");
  d.querySelectorAll("button").forEach((b) => b.remove());
  return (d.textContent || "").replace(/\n{3,}/g, "\n\n");
}

async function sendAi(text) {
  const el = document.createElement("div");
  el.className = "msg bot ai";
  el.innerHTML = `<span class="typing-dots"><span></span><span></span><span></span></span>`;
  $("chatLog").appendChild(el);
  busyEl = el;
  scrollChat();
  let pending = false;
  let started = false;
  const onStatus = (msg) => {
    if (!started) el.innerHTML = `<span class="ai-note" style="margin:0">${escapeHtml(msg)}</span>`;
  };
  const res = await window.aiChat.ask(aiHistory(), buildAppData(), (sofar) => {
    started = true;
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      el.innerHTML = renderMarkdown(sofar);
      const nearBottom = window.innerHeight + window.scrollY >= document.body.scrollHeight - 260;
      if (nearBottom) window.scrollTo(0, document.body.scrollHeight);
    });
  }, onStatus);
  el.remove();
  if (res.error && !res.text) {
    // KI nicht erreichbar → eingebaute Antwort mit kurzem Hinweis
    if (res.fallback) return sendLocal(text, escapeHtml(res.error.replace(/\*\*/g, "")) + " Hier die Offline-Antwort:");
    const m = { from: "bot", html: renderMarkdown(res.error), err: true }; // Fehler nicht an die KI zurückschicken
    chatMessages.push(m);
    saveChat();
    $("chatLog").insertAdjacentHTML("beforeend", bubble(m));
    return scrollChat();
  }
  const html = renderMarkdown(res.text) + (res.error ? `<div class="ai-note">${escapeHtml(res.error.replace(/\*\*/g, ""))}</div>` : "");
  const m = { from: "bot", html, text: res.text, ai: true };
  chatMessages.push(m);
  saveChat();
  $("chatLog").insertAdjacentHTML("beforeend", bubble(m));
  scrollChat();
}

$("chatForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const t = $("chatInput").value;
  $("chatInput").value = "";
  sendChat(t);
});
$("chatChips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-chip]");
  if (b) sendChat(b.dataset.chip);
});
$("chatClear").addEventListener("click", () => {
  chatMessages = [];
  saveChat();
  renderChat();
});
// Knöpfe in Antworten (z. B. "Rückgängig")
$("chatLog").addEventListener("click", (e) => {
  const undo = e.target.closest("[data-undo]");
  if (undo) {
    const [day, ids] = undo.dataset.undo.split("|");
    const list = ids.split(",");
    state.days[day] = (state.days[day] || []).filter((x) => !list.includes(x.id));
    if (!state.days[day].length) delete state.days[day];
    const water = Number(undo.dataset.water) || 0;
    if (water) state.water[day] = Math.max(0, (state.water[day] || 0) - water);
    save();
    renderAll();
    // auch in der gespeicherten Nachricht ändern – sonst taucht der Knopf nach dem Neuzeichnen wieder auf
    const done = `<span class="muted">Rückgängig gemacht.</span>`;
    const key = `data-undo="${undo.dataset.undo}"`;
    const pm = undo.dataset.pid && photoMsg(undo.dataset.pid);
    if (pm) {
      pm.done = null; // Foto-Ergebnis kann wieder eingetragen werden
      pm.html = photoBubbleHtml(pm);
      undo.closest(".msg").innerHTML = pm.html;
    } else {
      for (const m of chatMessages) {
        if (!m.html?.includes(key)) continue;
        m.html = m.html.replace(new RegExp(`<button[^>]*${key.replace(/[|.*+?^${}()[\]\\]/g, "\\$&")}[^>]*>[^<]*</button>`), done);
      }
      undo.replaceWith(Object.assign(document.createElement("span"), { className: "muted", textContent: "Rückgängig gemacht." }));
    }
    saveChat();
    return;
  }
  const ask = e.target.closest("[data-ask]");
  if (ask) sendChat(ask.dataset.ask);
  const photoAdd = e.target.closest("[data-photo-add]");
  if (photoAdd) addPhotoResult(photoAdd);
  const photoQ = e.target.closest("[data-photo-q]");
  if (photoQ) answerChatPhoto(photoQ);
  const photoEdit = e.target.closest("[data-photo-edit]");
  if (photoEdit) editPhotoResult(photoEdit.dataset.photoEdit);
});

// =====================================================================
// Chat: Foto vom Essen → KI erkennt es → eintragen oder anpassen
// =====================================================================

const photoMsg = (pid) => chatMessages.find((m) => m.pid === pid);

async function sendPhoto(file) {
  if (chatBusy) return void chatQueue.push(() => sendPhoto(file));
  chatBusy = true;
  try {
    let dataUrl, thumb;
    try {
      [dataUrl, thumb] = await Promise.all([shrinkImage(file), shrinkImage(file, 360)]);
    } catch {
      return addMsg("bot", "Das Foto konnte ich leider nicht öffnen. Versuch es mit einem anderen Bild.");
    }
    const pid = uid();
    const m = { from: "user", text: "📷 Foto", img: thumb, ref: pid };
    chatMessages.push(m);
    saveChat();
    $("chatLog").insertAdjacentHTML("beforeend", bubble(m));
    const typing = typingBubble();
    scrollChat();
    const res = window.aiChat
      ? await window.aiChat.estimatePhoto(dataUrl, (msg) => {
          // Fortschritt zeigen ("Essen wird erkannt …"), statt nur drei Punkte
          typing.className = "msg bot ai";
          typing.innerHTML = `<span class="ai-note" style="margin:0">${escapeHtml(msg)}</span>`;
        })
      : { items: [], error: "Die KI wird noch geladen – versuch es gleich nochmal." };
    typing.remove();
    const found = applyPhotoLearning(res.items.filter((x) => x.name && x.grams > 0));
    if (!found.length) {
      const msg = res.error ? escapeHtml(res.error.replace(/\*\*/g, "")) : "Auf dem Foto habe ich kein Essen erkannt. Versuch es mit mehr Licht oder von oben.";
      chatMessages.push({ from: "bot", html: msg, err: true });
      saveChat();
      return renderChat();
    }
    const bot = { from: "bot", ai: true, pid, meal: mealByTime(), items: found, questions: res.questions || [], answers: defaultPhotoAnswers(res.questions || []) };
    bot.html = photoBubbleHtml(bot);
    chatMessages.push(bot);
    saveChat();
    renderChat();
  } finally {
    chatNext();
  }
}

// Antwort im Chat: erkannte Lebensmittel (angepasst an die Rückfragen), Fragen und Knöpfe
function photoBubbleHtml(m) {
  const items = applyPhotoAnswers(m.items, m.questions, m.answers);
  const per = (x, k) => (x[k] * x.grams) / 100;
  const kcal = items.reduce((s, x) => s + per(x, "kcal"), 0);
  const qs = m.questions || [];
  const open = qs.filter((_, qi) => m.answers?.[qi] == null).length;
  // Sachen am Rand, zu denen noch keine Antwort da ist
  const answered = new Set(qs.flatMap((q, qi) => { const o = m.answers?.[qi] != null ? q.options[m.answers[qi]] : null; return o?.set?.grams > 0 ? [o.set.pi] : []; }));
  const waiting = m.done ? [] : (m.items || []).filter((x) => x.askFirst && !answered.has(x.pi));
  let html =
    `Das sehe ich auf deinem Foto:<ul class="chat-list">` +
    items.map((x) => `<li>${escapeHtml(x.name)} – ${fmt(x.grams)} g, <strong>${fmt(per(x, "kcal"))} kcal</strong> · ${n1(per(x, "protein"))} g Eiweiß</li>`).join("") +
    waiting.map((x) => `<li class="muted">${escapeHtml(x.name)} – am Rand gesehen, zählt nicht mit (unter „Anpassen“ hinzufügen)</li>`).join("") +
    `</ul>Zusammen etwa <strong>${fmt(kcal)} kcal</strong>. <span class="muted">Schätzwerte der KI.</span>`;
  if (false && qs.length && !m.done) {
    html += `<div class="photo-q"><div class="pq-head">❓ Für genauere Werte${open ? ` <span class="muted">· noch ${open} offen</span>` : ""}</div>` +
      photoQuestionsHtml(qs, m.answers || [], `data-photo-q="${m.pid}" data-q`) + `</div>`;
  }
  html += m.done
    ? `<div class="chat-actions"><span class="muted">✓ Bei ${escapeHtml(m.done.meal)} eingetragen.</span></div>`
    : `<div class="chat-actions"><button type="button" class="chip primary" data-photo-add="${m.pid}" data-meal="${m.meal}">Bei ${m.meal} eintragen</button>` +
      `<button type="button" class="chip" data-photo-edit="${m.pid}">Anpassen</button></div>`;
  return html;
}

function answerChatPhoto(btn) {
  const m = photoMsg(btn.dataset.photoQ);
  if (!m || m.done) return;
  const [qi, oi] = btn.dataset.q.split("|").map(Number);
  m.answers ||= [];
  m.answers[qi] = m.answers[qi] === oi ? null : oi;
  m.html = photoBubbleHtml(m);
  saveChat();
  btn.closest(".msg").innerHTML = m.html;
}

// Direkt eintragen (heute, jetzt, Mahlzeit nach Uhrzeit)
function addPhotoResult(btn) {
  const m = photoMsg(btn.dataset.photoAdd);
  if (!m || m.done) return; // schon eingetragen (auch über „Anpassen“) → nicht doppelt
  m.meal ||= btn.dataset.meal;
  const day = todayKey();
  const time = nowTime();
  const meal = btn.dataset.meal || mealByTime();
  if (currentDay !== day) showDay(day);
  const ids = [];
  let water = 0;
  for (const x of applyPhotoAnswers(m.items, m.questions, m.answers)) {
    if (/wasser/i.test(x.name) && x.kcal < 5) { water += x.grams; continue; }
    const food = rememberOnlineFood({
      name: x.name, kcal: round(x.kcal), protein: round(x.protein, 1), carbs: round(x.carbs, 1), fat: round(x.fat, 1),
      portion: Math.max(1, Math.round(x.grams / (x.count || 1))),
    });
    const f = x.grams / 100;
    const id = uid();
    ids.push(id);
    // Werte der Foto-Schätzung speichern (wie angezeigt), nicht die eines älteren gleichnamigen Lebensmittels
    pushEntry(day, {
      id, meal, time, name: food.name, grams: Math.round(x.grams),
      kcal: round(x.kcal * f), protein: round(x.protein * f, 1), carbs: round(x.carbs * f, 1), fat: round(x.fat * f, 1),
      ...(x.blsCode ? { bls: x.blsCode } : {}),
    });
  }
  if (water) state.water[day] = (state.water[day] || 0) + water;
  save();
  renderAll();
  m.done = { meal };
  m.html = photoBubbleHtml(m);
  saveChat();
  const msgEl = btn.closest(".msg");
  msgEl.innerHTML = m.html;
  msgEl.querySelector(".chat-actions").insertAdjacentHTML("beforeend",
    ` <button type="button" class="chip" data-undo="${day}|${ids.join(",")}" data-water="${water}" data-pid="${m.pid}">Rückgängig</button>`);
}

// Im Hinzufügen-Dialog öffnen: Datum, Uhrzeit, Mahlzeit und Portionen anpassen
let editingPhotoPid = null;
function editPhotoResult(pid) {
  const m = photoMsg(pid);
  if (!m || m.done) return;
  openAddDialog(mealByTime());
  setPickedMeal(addMeal);
  const pic = m.photo || chatMessages.find((x) => x.ref === pid)?.img || "";
  loadPhotoItems(m.items, pic, m.questions || [], m.answers || []);
  editingPhotoPid = pid;
}
// Über „Anpassen“ eingetragen → im Chat als erledigt markieren (sonst trägt „Bei … eintragen“ ein zweites Mal ein)
$("addDialog").addEventListener("close", () => {
  const m = editingPhotoPid && photoMsg(editingPhotoPid);
  editingPhotoPid = null;
  if (!m || $("addDialog").returnValue !== "ok") return;
  m.done = { meal: addMeal || m.meal, edited: true };
  m.html = photoBubbleHtml(m);
  saveChat();
  renderChat();
});

$("chatPhotoBtn").addEventListener("click", () => openCamera({ onDone: sendPhoto, fallback: () => $("chatPhotoInput").click() }));
$("chatPhotoInput").addEventListener("change", () => {
  const file = $("chatPhotoInput").files[0];
  $("chatPhotoInput").value = "";
  if (file) sendPhoto(file);
});

// =====================================================================
// Chat: Hilfsfunktionen
// =====================================================================

const n1 = (v) => round(v, 1).toLocaleString("de-AT");
const has = (t, ...words) => words.some((w) => t.includes(w));
const todayKey = () => toKey(new Date());

function latestWeight() {
  const w = typeof weightEntries === "function" ? weightEntries() : [];
  return w.length ? w[w.length - 1].kg : state.profile?.weight || null;
}

function dayStatus(day = currentDay) {
  const t = totals(state.days[day] || []);
  const g = state.goals;
  return { t, g, left: g.kcal - t.kcal, water: state.water[day] || 0 };
}

// Lebensmittel finden: erst Datenbank, dann Internet. Gibt Eintrag mit Menge zurück.
async function resolveFood(raw) {
  const it = parseSegment(raw);
  if (!it) return null;
  if (it.status === "ok") return it;
  try {
    const f = await lookupOnline(it.label);
    if (f) { setItemFood(it, f, "web"); return it; }
  } catch {
    if (it.fallback) { setItemFood(it, it.fallback, "db"); return it; }
    return { ...it, status: "offline" };
  }
  if (it.fallback) { setItemFood(it, it.fallback, "db"); return it; }
  return { ...it, status: "missing" };
}

function nutritionCard(it, focus) {
  const f = it.food;
  const g = it.grams;
  const k = (v) => (v * g) / 100;
  const name = it.src === "web" ? it.label : f.name;
  const src = it.src === "web" ? ` <span class="src web">Internet</span>` : "";
  const per = it.count && it.count !== 1 || it.unitName ? `${fmt(g)} g` : `1 Portion (${fmt(g)} g)`;
  const order = [
    ["kcal", `<strong>${fmt(k(f.kcal))} kcal</strong>`],
    ["protein", `${n1(k(f.protein))} g Eiweiß`],
    ["carbs", `${n1(k(f.carbs))} g Kohlenhydrate`],
    ["fat", `${n1(k(f.fat))} g Fett`],
  ];
  if (focus) order.sort((a, b) => (a[0] === focus ? -1 : b[0] === focus ? 1 : 0));
  if (focus && focus !== "kcal") order[0][1] = `<strong>${order[0][1]}</strong>`.replace("<strong><strong>", "<strong>");
  return `<strong>${escapeHtml(name)}</strong>${src}<br>${per}: ${order.map((o) => o[1]).join(" · ")}
    <div class="muted small-text">pro 100 g: ${fmt(f.kcal)} kcal · ${n1(f.protein)} g Eiweiß · ${n1(f.carbs)} g KH · ${n1(f.fat)} g Fett</div>`;
}

// Fragewörter entfernen, damit nur das Lebensmittel übrig bleibt
const wordRe = (words) => new RegExp(`(?<![\\p{L}\\d])(?:${words})(?![\\p{L}\\d])`, "giu");
const QUESTION_WORDS = wordRe(
  "wie ?viele?|wieviel|was|wo|hat|haben|hätte|sind|ist|steckt|stecken|enthält|enthalten|drin|darin|in|im|einer|einem|eines|" +
  "kalorien|kalorie|kcal|energie|eiweiß|eiweiss|protein|proteine|kohlenhydrate|kh|carbs|fett|fette|nährwerte?|naehrwerte?|makros|zucker|" +
  "gesund|gesünder|gesunder|ungesund|besser|mehr|weniger|vergleich|vergleiche|eigentlich|denn|so|bitte|sag mir|zeig mir|mir|mal|da|überhaupt|pro|100 ?g"
);
function foodFromQuestion(text) {
  // Dezimalkomma/-punkt erhalten ("0,33 l Cola"), sonst wird daraus "0 33"
  return text.replace(/(\d),(\d)/g, "$1.$2").replace(/[?!,;:]|\.(?!\d)/g, " ").replace(QUESTION_WORDS, " ").replace(/\s+/g, " ").trim();
}

function focusOf(t) {
  if (has(t, "eiweiss", "protein")) return "protein";
  if (has(t, "kohlenhydrat", " kh", "carbs")) return "carbs";
  if (has(t, "fett")) return "fat";
  return "kcal";
}

// Ideen, die zu den restlichen Kalorien passen
const MEAL_IDEAS = [
  ["Skyr mit Beeren", [["Skyr", 200], ["Heidelbeeren", 80]]],
  ["Magerquark mit Banane", [["Magerquark / Topfen mager", 250], ["Banane", 120]]],
  ["Hühnerbrust mit Reis und Brokkoli", [["Hühnerbrust", 150], ["Reis (gekocht)", 180], ["Brokkoli", 150]]],
  ["Rührei auf Vollkornbrot", [["Rührei", 120], ["Vollkornbrot", 50]]],
  ["Lachs mit Kartoffeln und Spinat", [["Lachs", 125], ["Kartoffeln / Erdäpfel (gekocht)", 200], ["Spinat", 150]]],
  ["Thunfisch-Salat", [["Thunfisch (Dose, Wasser)", 130], ["Blattsalat / Eisbergsalat", 100], ["Tomate (Paradeiser)", 100], ["Olivenöl", 8]]],
  ["Hüttenkäse mit Gurke und Knäckebrot", [["Hüttenkäse / Cottage Cheese", 200], ["Gurke", 100], ["Knäckebrot", 20]]],
  ["Linsen mit Gemüse", [["Linsen (gekocht)", 200], ["Karotte (Möhre)", 80], ["Zwiebel", 40]]],
  ["Tofu-Pfanne mit Reis", [["Tofu", 150], ["Paprika rot", 100], ["Reis (gekocht)", 150], ["Rapsöl / Sonnenblumenöl", 8]]],
  ["Haferflocken mit Milch und Apfel", [["Haferflocken", 50], ["Milch 1,5 % (fettarm)", 200], ["Apfel", 150]]],
  ["Griechisches Joghurt mit Nüssen", [["Griechisches Joghurt 2 % (fettarm)", 200], ["Walnüsse", 15]]],
  ["Putenschinken-Wrap", [["Wrap / Tortilla", 60], ["Putenschinken", 60], ["Frischkäse light", 30], ["Gurke", 50]]],
  ["Gemüsesuppe mit Brot", [["Gemüsesuppe", 400], ["Vollkornbrot", 50]]],
  ["Proteinpudding", [["Proteinpudding", 200]]],
  ["Edamame", [["Edamame", 150]]],
  ["Apfel und Mandeln", [["Apfel", 150], ["Mandeln", 20]]],
];
function ideaStats(parts) {
  let kcal = 0, protein = 0;
  for (const [name, g] of parts) {
    const f = state.foods.find((x) => x.name === name);
    if (!f) return null;
    kcal += (f.kcal * g) / 100;
    protein += (f.protein * g) / 100;
  }
  return { kcal, protein };
}
function suggestMeals(maxKcal, wantProtein, n = 3) {
  return MEAL_IDEAS
    .map(([name, parts]) => ({ name, ...(ideaStats(parts) || {}) }))
    .filter((x) => x.kcal && x.kcal <= maxKcal + 30)
    .sort((a, b) => (wantProtein ? b.protein / b.kcal - a.protein / a.kcal : b.kcal - a.kcal))
    .slice(0, n);
}

// =====================================================================
// Chat: Wissen (häufige Fragen)
// =====================================================================

function proteinNeedText() {
  const kg = latestWeight();
  const goal = state.goals.protein;
  const range = kg ? ` Bei deinen ${n1(kg)} kg sind das etwa <strong>${fmt(kg * 1.6)}–${fmt(kg * 2.2)} g</strong> am Tag.` : "";
  return `Als Minimum gelten etwa <strong>0,8 g pro kg</strong> Körpergewicht. Wer trainiert oder abnimmt, profitiert von
    <strong>1,6–2,2 g pro kg</strong> – das schützt die Muskeln und macht satt.${range} Dein aktuelles Ziel ist <strong>${fmt(goal)} g</strong>.
    Am besten verteilt auf 3–4 Mahlzeiten mit je 25–40 g.`;
}

const FAQ = [
  { k: ["eiweiss brauch", "protein brauch", "wie viel eiweiss", "wieviel eiweiss", "wie viel protein", "wieviel protein", "eiweissbedarf", "proteinbedarf"], a: proteinNeedText },
  { k: ["abnehmen", "defizit", "fett verlieren", "fettabbau", "gewicht verlieren", "schneller abnehmen"], a: () =>
    `Abnehmen klappt über ein <strong>Kaloriendefizit</strong>: rund 7 700 kcal entsprechen etwa 1 kg Körperfett.
    Ein Defizit von 300–500 kcal pro Tag bringt etwa 0,3–0,5 kg pro Woche – nachhaltig und ohne großen Muskelverlust.
    Dazu viel Eiweiß, Krafttraining und genug Schlaf. Dein Tagesziel liegt bei <strong>${fmt(state.goals.kcal)} kcal</strong>.` },
  { k: ["abends", "spat essen", "nach 18", "kohlenhydrate am abend", "abend essen", "nachts essen"], a: () =>
    `Für das Gewicht zählt die <strong>Gesamtbilanz des Tages</strong>, nicht die Uhrzeit. Kohlenhydrate am Abend machen nicht dicker als mittags.
    Ein sehr schweres Essen kurz vor dem Schlafen kann aber den Schlaf stören – dann lieber 2–3 Stunden vorher essen.` },
  { k: ["intervallfasten", "16 8", "16:8", "fasten", "intermittierend"], a: () =>
    `Intervallfasten (z. B. 16:8) ist <strong>kein Zaubertrick</strong>, aber für viele ein praktischer Weg, weniger zu essen.
    Studien zeigen ähnliche Ergebnisse wie normales Kalorienreduzieren. Wenn es dir leichtfällt: gerne. Wenn du dadurch Heißhunger bekommst: lass es.
    Achte im Essensfenster auf genug Eiweiß.` },
  { k: ["zucker"], a: () =>
    `Die WHO empfiehlt höchstens <strong>10 % der Energie</strong> aus zugesetztem Zucker, ideal unter 5 % – bei dir also etwa
    <strong>${fmt((state.goals.kcal * 0.05) / 4)}–${fmt((state.goals.kcal * 0.1) / 4)} g</strong> am Tag. Zucker aus ganzem Obst zählt nicht dazu.
    Die größten Quellen sind meist Getränke, Süßigkeiten und Gebäck.` },
  { k: ["obst", "fruchtzucker", "fructose", "banane dick"], a: () =>
    `Obst ist <strong>empfehlenswert</strong>: Ballaststoffe, Vitamine, sättigt gut bei wenig Kalorien. 2 Portionen am Tag sind ein guter Richtwert.
    Säfte und Smoothies sind dagegen flüssige Kalorien – die sättigen kaum.` },
  { k: ["alkohol", "bier", "wein", "betrunken", "saufen", "cocktail"], a: () =>
    `Alkohol hat <strong>7 kcal pro Gramm</strong> – fast so viel wie Fett. Ein großes Bier (0,5 l) hat rund 215 kcal, ein Glas Wein etwa 105 kcal.
    Dazu bremst Alkohol die Fettverbrennung, steigert den Appetit und verschlechtert den Schlaf. Gelegentlich ist okay – einfach mit eintragen.` },
  { k: ["ballaststoff", "verdauung", "verstopfung", "darm"], a: () =>
    `Empfohlen sind etwa <strong>30 g Ballaststoffe</strong> am Tag. Gute Quellen: Vollkornprodukte, Haferflocken, Hülsenfrüchte, Gemüse, Obst, Leinsamen und Chiasamen.
    Ballaststoffe sättigen lange und sind gut für die Verdauung – dazu genug trinken.` },
  { k: ["wasser", "trinken", "flussigkeit"], a: () =>
    `Als Richtwert gelten etwa <strong>30–40 ml pro kg</strong> Körpergewicht, an heißen Tagen oder mit Sport mehr.
    Dein Ziel sind <strong>${fmtLiter(state.goals.water)}</strong>, heute hast du ${fmtLiter(state.water[todayKey()] || 0)} getrunken.
    Wasser, Tee und Kaffee zählen dazu.` },
  { k: ["kreatin", "creatin"], a: () =>
    `Kreatin ist eines der <strong>am besten erforschten</strong> Nahrungsergänzungsmittel: 3–5 g täglich (Monohydrat), keine Ladephase nötig.
    Es verbessert Kraft und Leistung bei kurzen, intensiven Belastungen. Anfangs lagert der Körper 1–2 kg Wasser ein – das ist kein Fett.` },
  { k: ["muskelaufbau", "muskeln aufbauen", "zunehmen", "masse", "bulk", "aufbauen"], a: () =>
    `Für Muskelaufbau brauchst du: <strong>Krafttraining mit steigender Belastung</strong>, 1,6–2,2 g Eiweiß pro kg,
    einen kleinen Überschuss von 200–300 kcal und 7–9 Stunden Schlaf. Mehr Überschuss bringt vor allem mehr Fett, nicht mehr Muskeln.` },
  { k: ["plateau", "nehme nicht ab", "stagniert", "stillstand", "nimmt nicht ab", "keine fortschritte", "bleibt gleich"], a: () =>
    `Ein Stillstand hat meist einen dieser Gründe:<br>• <strong>Wasserschwankungen</strong> überdecken den Fettverlust – schau auf den Trend über 2–3 Wochen.<br>
    • Mit weniger Gewicht sinkt auch der Verbrauch – berechne dein Ziel unter „Ziele“ neu.<br>
    • Öl, Soßen, Getränke und Snacks werden gern vergessen – lieber abwiegen.<br>• Weniger Bewegung im Alltag ohne es zu merken (Schritte!).` },
  { k: ["cheat", "schummeltag", "schummel", "refeed", "fressattacke", "ausrutscher", "zu viel gegessen", "ubergessen"], a: () =>
    `Ein Tag über dem Ziel ist <strong>kein Problem</strong> – entscheidend ist der Wochendurchschnitt. Einfach am nächsten Tag normal weitermachen,
    nicht hungern. Ein kompletter „Cheat Day“ mit 3 000+ kcal kann aber das Defizit einer halben Woche aufheben.` },
  { k: ["fett gesund", "gesunde fette", "omega", "fette sind", "fett macht"], a: () =>
    `Fett ist wichtig für Hormone und die Aufnahme der Vitamine A, D, E und K. Plane mindestens <strong>0,8 g pro kg</strong> ein.
    Bevorzuge ungesättigte Fette: Olivenöl, Rapsöl, Nüsse, Avocado und fetten Fisch (Omega-3). Fett hat 9 kcal pro Gramm – also gut dosieren.` },
  { k: ["low carb", "keto", "ketogen", "kohlenhydrate weglassen", "ohne kohlenhydrate", "kohlenhydrate schlecht"], a: () =>
    `Low Carb und Keto sind <strong>nicht besser zum Abnehmen</strong>, wenn Kalorien und Eiweiß gleich sind. Am Anfang verliert man schnell
    1–3 kg – das ist vor allem Wasser. Wer sich damit wohlfühlt, kann es machen; für Sport sind Kohlenhydrate aber ein guter Treibstoff.` },
  { k: ["kohlenhydrate brauch", "wie viel kohlenhydrate", "wieviel kohlenhydrate", "kohlenhydrate"], a: () =>
    `Kohlenhydrate sind der wichtigste Treibstoff für Gehirn und Training. Dein Ziel liegt bei <strong>${fmt(state.goals.carbs)} g</strong>.
    Am besten aus Vollkorn, Kartoffeln, Haferflocken, Hülsenfrüchten, Obst und Gemüse – die liefern auch Ballaststoffe.` },
  { k: ["fruhstuck", "fruhstucken"], a: () =>
    `Frühstück ist <strong>keine Pflicht</strong>. Wer morgens Hunger hat, sollte frühstücken – am besten mit Eiweiß (Skyr, Eier, Topfen),
    das hält länger satt. Wer lieber später isst, verliert dadurch nichts.` },
  { k: ["schlaf", "mude"], a: () =>
    `Zu wenig Schlaf (unter 6–7 Stunden) erhöht das Hungerhormon Ghrelin und senkt das Sättigungshormon Leptin – man isst
    im Schnitt <strong>200–300 kcal mehr</strong>. Guter Schlaf ist also echte Abnehm-Hilfe.` },
  { k: ["heisshunger", "hunger", "sattmacher", "satt", "susshunger", "naschen"], a: () =>
    `Gegen Heißhunger helfen: <strong>Eiweiß und Ballaststoffe</strong> in jeder Mahlzeit, regelmäßig essen, genug trinken und schlafen,
    und Snacks einplanen statt verbieten. Gute Sattmacher mit wenig Kalorien: Skyr, Magerquark, Eier, Gemüse, Kartoffeln, Haferflocken, Suppen.` },
  { k: ["training", "workout", "vor dem sport", "nach dem sport", "vor dem training", "nach dem training", "pre workout"], a: () =>
    `Vor dem Training (1–3 h): eine Mahlzeit mit Kohlenhydraten und etwas Eiweiß, z. B. Haferflocken mit Joghurt.
    Danach: 20–40 g Eiweiß in den nächsten Stunden. Das genaue Timing ist aber <strong>weniger wichtig als die Tagesmenge</strong>.` },
  { k: ["proteinshake", "shake", "proteinpulver", "whey"], a: () =>
    `Ein Proteinshake ist <strong>praktisch, aber nicht nötig</strong>. Er hilft, wenn du dein Eiweißziel mit normalem Essen schwer erreichst.
    Eine Portion (30 g Pulver) hat etwa 110–120 kcal und 24 g Eiweiß.` },
  { k: ["sussstoff", "zero", "light getrank", "aspartam", "cola zero"], a: () =>
    `Süßstoffe gelten in normalen Mengen als <strong>sicher</strong> (unterhalb der zulässigen Tagesmengen). Zero-Getränke können helfen,
    Zucker und Kalorien zu sparen. Wasser bleibt natürlich die beste Wahl.` },
  { k: ["kaffee", "koffein"], a: () =>
    `Schwarzer Kaffee hat praktisch keine Kalorien. Milch, Zucker und Sirup machen den Unterschied – ein Latte Macchiato hat rund 130 kcal.
    Bis zu <strong>400 mg Koffein</strong> am Tag (etwa 4 Tassen) gelten für Erwachsene als unbedenklich.` },
  { k: ["salz", "natrium"], a: () =>
    `Empfohlen sind höchstens <strong>6 g Salz</strong> am Tag. Viel Salz lässt den Körper kurzfristig Wasser speichern – die Waage zeigt dann
    0,5–1 kg mehr, das ist aber kein Fett.` },
  { k: ["schwankung", "waage", "wiegen", "zugenommen uber nacht", "mehr auf der waage"], a: () =>
    `Das Gewicht schwankt von Tag zu Tag um <strong>1–2 kg</strong> – durch Wasser, Salz, Kohlenhydrate und Darminhalt.
    Am besten morgens nach dem Klo wiegen und nur auf den <strong>Trend über mehrere Wochen</strong> schauen. Die Gewichtskurve im Verlauf hilft dabei.` },
  { k: ["bmi"], a: () => {
    const kg = latestWeight(), cm = state.profile?.height;
    const mine = kg && cm ? ` Dein BMI liegt bei <strong>${n1(kg / (cm / 100) ** 2)}</strong>.` : " Trag unter „Ziele → Berechnen“ deine Größe ein, dann rechne ich ihn dir aus.";
    return `Der BMI ist Gewicht ÷ Größe² (in Metern). 18,5–25 gilt als Normalbereich.${mine} Er berücksichtigt aber keine Muskeln –
      bei sportlichen Menschen ist der Körperfettanteil aussagekräftiger.`;
  } },
  { k: ["vegan", "vegetarisch", "pflanzlich", "ohne fleisch"], a: () =>
    `Pflanzliche Eiweißquellen: <strong>Tofu, Tempeh, Seitan, Linsen, Kichererbsen, Bohnen, Edamame, Sojadrink</strong> und Haferflocken.
    Verschiedene Quellen kombinieren ergänzt die Aminosäuren. Bei veganer Ernährung unbedingt <strong>Vitamin B12</strong> ergänzen.` },
  { k: ["vitamin", "nahrungserganzung", "supplement", "magnesium", "zink", "eisen"], a: () =>
    `Bei abwechslungsreicher Ernährung brauchst du die meisten Nährstoffe nicht extra. Sinnvoll sind oft: <strong>Vitamin D</strong> im Winter
    (in Österreich kaum Sonne von Oktober bis März), <strong>B12</strong> bei veganer Ernährung, eventuell Omega-3, wenn du keinen Fisch isst.
    Bei Verdacht auf Mangel lieber beim Arzt Blut testen lassen.` },
  { k: ["genau", "ungenau", "kalorien zahlen", "tracken", "abwiegen", "schatzen"], a: () =>
    `Nährwertangaben dürfen bis zu 20 % abweichen, und Schätzen ist oft ungenau. Für bessere Ergebnisse: Essen <strong>abwiegen</strong>,
    Öl und Getränke mitzählen und möglichst jeden Tag eintragen. Die App lernt aus deinen Einträgen und dem Gewicht deinen echten Verbrauch.` },
  { k: ["grundumsatz", "verbrauch", "tdee", "kalorienbedarf", "wie viel kalorien brauch", "wieviel kalorien brauch", "wie viele kalorien brauch"], a: () => goalAnswer(true) },
  { k: ["schwanger", "stillen", "diabetes", "krankheit", "medikament", "niere", "schilddruse", "allergie", "unvertraglichkeit"], a: () =>
    `Dazu kann ich dir nur allgemeine Hinweise geben. Bei Schwangerschaft, Stillzeit, Krankheiten oder Medikamenten solltest du deine Ernährung
    bitte mit deiner Ärztin, deinem Arzt oder einer Ernährungsberatung abstimmen – das ist wichtiger als jeder Kalorienwert.` },
  { k: ["nusse", "nuss"], a: () =>
    `Nüsse sind <strong>gesund, aber kalorienreich</strong>: Eine Handvoll (30 g) hat etwa 180–200 kcal. Sie liefern gute Fette, Eiweiß und
    Ballaststoffe – einfach portionieren statt aus der Packung essen.` },
  { k: [" ei ", " eier ", "cholesterin"], a: () =>
    `Eier sind ein sehr gutes Lebensmittel: ein Ei hat etwa 90 kcal und 7–8 g hochwertiges Eiweiß. Das Cholesterin aus Eiern beeinflusst
    den Blutwert bei den meisten Menschen nur wenig – 1–2 Eier am Tag sind für Gesunde kein Problem.` },
  { k: ["gemuese", "salat"], a: () =>
    `Gemüse ist der beste Trick für große Portionen mit wenig Kalorien: viel Volumen, Ballaststoffe, Vitamine. Ziel: <strong>3 Portionen am Tag</strong>
    (etwa 400 g). Achtung nur beim Dressing – ein Esslöffel Öl hat schon 120 kcal.` },
];

function faqAnswer(t) {
  let best = null;
  for (const item of FAQ) {
    let score = 0;
    for (const k of item.k) if (t.includes(k)) score += k.length;
    if (score && (!best || score > best.score)) best = { item, score };
  }
  return best ? best.item.a() : null;
}

// =====================================================================
// Chat: Antworten zu deinen Daten
// =====================================================================

function todayAnswer(t) {
  const isToday = currentDay === todayKey();
  const { t: tot, g, left, water } = dayStatus();
  const label = isToday ? "heute" : `am ${dayLabel(currentDay)}`;
  if (has(t, "wasser", "getrunken", "trinken")) {
    return `Du hast ${label} <strong>${fmtLiter(water)}</strong> von ${fmtLiter(g.water)} getrunken.` +
      (water < g.water ? ` Noch ${fmtLiter(g.water - water)} – das sind etwa ${fmt(Math.ceil((g.water - water) / (g.glass || 250)))} Gläser.` : " Ziel erreicht! 💧");
  }
  const f = focusOf(t);
  if (f !== "kcal") {
    const name = { protein: "Eiweiß", carbs: "Kohlenhydrate", fat: "Fett" }[f];
    const rest = g[f] - tot[f];
    return `${name} ${label}: <strong>${fmt(tot[f])} g</strong> von ${fmt(g[f])} g.` +
      (rest > 0 ? ` Es fehlen noch <strong>${fmt(rest)} g</strong>.` + (f === "protein" ? ` Ideen: ${snackIdeas(Math.max(left, 200), 3).join(", ")}.` : "") : " Ziel erreicht.");
  }
  const entries = (state.days[currentDay] || []).length;
  if (!entries) return `Für ${label} ist noch nichts eingetragen. Dein Ziel sind <strong>${fmt(g.kcal)} kcal</strong>. Schreib mir einfach, was du gegessen hast.`;
  return `${capitalize(label)} hast du <strong>${fmt(tot.kcal)} kcal</strong> gegessen (Ziel ${fmt(g.kcal)}). ` +
    (left >= 0 ? `Es sind noch <strong>${fmt(left)} kcal</strong> übrig.` : `Das sind <strong>${fmt(-left)} kcal</strong> über dem Ziel.`) +
    `<div class="chat-macros"><span>Eiweiß ${fmt(tot.protein)}/${fmt(g.protein)} g</span><span>KH ${fmt(tot.carbs)}/${fmt(g.carbs)} g</span><span>Fett ${fmt(tot.fat)}/${fmt(g.fat)} g</span></div>`;
}

function ideasAnswer() {
  const { t: tot, g, left } = dayStatus();
  if (left < 80) {
    return `Für heute bist du ${left < 0 ? "schon über" : "fast genau bei"} deinem Ziel. Wenn du noch Hunger hast: Gemüse, eine klare Suppe,
      eine Gurke oder ein Tee haben kaum Kalorien. ${left < 0 ? "Morgen einfach normal weitermachen – ein Tag zählt wenig." : ""}`;
  }
  const wantProtein = g.protein - tot.protein > 25;
  const ideas = suggestMeals(left, wantProtein);
  const head = `Du hast noch <strong>${fmt(left)} kcal</strong>${wantProtein ? ` und es fehlen ${fmt(g.protein - tot.protein)} g Eiweiß` : ""}. Passende Ideen:`;
  return head + `<ul class="chat-list">` +
    ideas.map((i) => `<li><strong>${i.name}</strong> – ${fmt(i.kcal)} kcal, ${fmt(i.protein)} g Eiweiß</li>`).join("") + "</ul>";
}

function weekAnswer() {
  const w = typeof weekTips === "function" ? weekTips() : [];
  if (!w.length) return "Für ein Wochenfazit brauche ich ein paar Tage mit Einträgen. Trag einfach weiter ein – nach 2–3 Tagen sage ich dir mehr.";
  return `So lief deine Woche:<div class="chat-tips">${w.join("")}</div>`;
}

function goalAnswer(onlyTdee = false) {
  const p = state.profile;
  const learned = typeof learnTdee === "function" ? learnTdee() : null;
  const parts = [];
  if (p && p.weight && p.height && p.age) {
    const r = calcGoals({ ...p, weight: latestWeight() || p.weight }, learned);
    parts.push(`Dein <strong>Grundumsatz</strong> liegt bei etwa ${fmt(r.bmr)} kcal, dein <strong>Gesamtverbrauch</strong> bei rund ${fmt(r.tdee)} kcal am Tag` +
      (r.learnedWeight > 0 ? " (teilweise aus deinen echten Daten gelernt)." : " (berechnet nach Formel)."));
  } else {
    parts.push(`Ich kenne deine Körperdaten noch nicht. Geh auf <strong>Ziele → Berechnen</strong>, dann kann ich dir deinen Verbrauch genau sagen.`);
  }
  if (learned && learned.reliable) parts.push(`Aus deinen Einträgen der letzten ${learned.days} Tage ergibt sich ein echter Verbrauch von etwa <strong>${fmt(learned.tdee)} kcal</strong>.`);
  if (onlyTdee) return parts.join(" ");

  const goalKg = state.goals.weight;
  const trend = typeof weightTrend === "function" ? weightTrend() : null;
  const now = latestWeight();
  if (goalKg && now) {
    const diff = now - goalKg;
    if (Math.abs(diff) < 0.3) parts.unshift(`Du bist praktisch an deinem Zielgewicht von ${n1(goalKg)} kg. 🎉`);
    else if (trend && Math.sign(trend.perWeek) === -Math.sign(diff) && Math.abs(trend.perWeek) > 0.05) {
      const weeks = Math.abs(diff / trend.perWeek);
      const date = new Date(Date.now() + weeks * 7 * 86400000).toLocaleDateString("de-AT", { day: "numeric", month: "long", year: "numeric" });
      parts.unshift(`Bei deinem aktuellen Trend (${trend.perWeek > 0 ? "+" : "−"}${n1(Math.abs(trend.perWeek))} kg pro Woche) erreichst du
        <strong>${n1(goalKg)} kg</strong> voraussichtlich um den <strong>${date}</strong> – in etwa ${fmt(weeks)} Wochen.`);
    } else if (trend) {
      parts.unshift(`Noch ${n1(Math.abs(diff))} kg bis zu deinem Ziel von ${n1(goalKg)} kg. Dein Gewicht bewegt sich gerade aber kaum in diese Richtung –
        schau dir dazu gern die Tipps im Wochenfazit an.`);
    } else {
      parts.unshift(`Noch <strong>${n1(Math.abs(diff))} kg</strong> bis zu deinem Ziel von ${n1(goalKg)} kg. Für eine Prognose brauche ich
        mindestens 3 Wiegungen über eine Woche.`);
    }
  } else if (!goalKg) {
    parts.unshift(`Du hast noch kein Zielgewicht eingetragen – das geht unter <strong>Ziele</strong>.`);
  }
  return parts.join("<br><br>");
}

function weightAnswer() {
  const now = latestWeight();
  const trend = typeof weightTrend === "function" ? weightTrend() : null;
  if (!now) return "Du hast noch kein Gewicht eingetragen. Das geht im Tab <strong>Verlauf</strong> – am besten morgens nach dem Aufstehen.";
  let s = `Zuletzt hast du <strong>${n1(now)} kg</strong> gewogen.`;
  if (trend) s += ` Trend der letzten 4 Wochen: <strong>${trend.perWeek > 0 ? "+" : "−"}${n1(Math.abs(trend.perWeek))} kg pro Woche</strong>.`;
  return s;
}

// =====================================================================
// Chat: Essen eintragen
// =====================================================================

const LOG_TRIGGER = /^(ich )?(hab|habe|hatte|hab gerade|habe gerade|hab eben|habe eben|ass|aß|esse|trinke|trank)\b|^(trag|trage|füg|füge|notier|notiere|eintragen|buch)\b|\b(gegessen|getrunken|eintragen|notieren)\b/i;
// eindeutig eintragen ("trag … ein", "… gegessen") vs. nur "ich habe …" (kann auch "ich habe Durst" sein)
const LOG_EXPLICIT = /^(trag|trage|füg|füge|notier|notiere|eintragen|buch)\b|\b(gegessen|getrunken|eintragen|notieren)\b/i;
const NOT_FOOD_TALK = /\b(hunger|durst|lust|appetit|frage|problem|idee|zeit|angst|keine?n?|kein|nie|selten|oft|immer|gerne?|viel|wenig|vegan|vegetarisch|allergi\w*|intoleran\w*|schmerz\w*|bauchweh)\b/i;
const logClean = (text) => text
  .replace(wordRe("ich|hab|habe|hatte|gerade|eben|grad|heute|gestern|vorgestern|zum|zu|als|beim|bitte|trag|trage|füg|füge|notier|notiere|hinzu|eintragen|notieren|gegessen|getrunken|ass|aß|esse|trinke|trank|buch|frühstück|fruhstuck|mittag|mittagessen|abendessen|abend|snack|jause"), " ")
  .replace(/\s+/g, " ")
  .trim();
// Ohne „eintragen/gegessen“: nur wenn alles sicher in der Datenbank steht ("Ich hatte Müsli mit Milch")
function isLogText(text) {
  const t = text.trim();
  if (!LOG_TRIGGER.test(t) || t.includes("?") || has(" " + normalize(t) + " ", "wie viel", "wieviel", "wie viele", "soll ich", "kann ich", "darf ich")) return false;
  if (LOG_EXPLICIT.test(t)) return true;
  if (NOT_FOOD_TALK.test(t)) return false;
  const items = parseMealText(logClean(t));
  return items.length > 0 && items.every((it) => it.status === "ok");
}
const MEAL_WORDS = [["fruhstuck", "Frühstück"], ["mittag", "Mittagessen"], ["abendessen", "Abendessen"], ["abend", "Abendessen"], ["snack", "Snacks"], ["jause", "Snacks"]];

async function logAnswer(text) {
  const t = normalize(text);
  const meal = (MEAL_WORDS.find(([w]) => t.includes(w)) || [])[1] || mealByTime();
  // ohne "eintragen/gegessen" nur sichere Datenbank-Treffer eintragen, nichts Geratenes
  const strict = !LOG_EXPLICIT.test(text.trim());
  // immer auf den echten heutigen Tag (wie beim Foto), "gestern"/"vorgestern" erkennen
  const back = /\bvorgestern\b/i.test(text) ? 2 : /\bgestern\b/i.test(text) ? 1 : 0;
  const day = addDays(todayKey(), -back);
  const items = parseMealText(logClean(text));
  if (!items.length) return null;
  if (strict && items.some((it) => it.status !== "ok")) return null; // lieber normal antworten als falsch eintragen
  await Promise.all(items.map(async (it) => {
    if (it.status === "ok") return;
    try {
      const f = await lookupOnline(it.label);
      if (f) return setItemFood(it, f, "web");
    } catch { /* offline */ }
    if (it.fallback) setItemFood(it, it.fallback, "db");
    else it.status = "missing";
  }));
  const ok = items.filter((i) => i.status === "ok");
  const missing = items.filter((i) => i.status !== "ok");
  if (!ok.length) return `Ich habe ${missing.map((m) => `„${escapeHtml(m.label)}“`).join(", ")} leider nicht gefunden. Trag es bitte über den <strong>+</strong>-Knopf ein.`;

  const ids = [];
  const time = back ? MEAL_TIMES[meal] || "12:00" : nowTime();
  let water = 0;
  const lines = [];
  for (const it of ok) {
    if (isWaterFood(it.food)) { water += it.grams; lines.push(`${escapeHtml(it.food.name)} – ${fmt(it.grams)} ml → Wasser`); continue; }
    const food = it.src === "web" ? rememberOnlineFood({ ...it.food, name: it.label }) : it.food;
    const v = it.food; // Werte wie gefunden, nicht die eines älteren gleichnamigen Lebensmittels
    const f = it.grams / 100;
    const id = uid();
    ids.push(id);
    pushEntry(day, {
      id, meal, time, name: food.name, grams: it.grams,
      kcal: round(v.kcal * f), protein: round(v.protein * f, 1), carbs: round(v.carbs * f, 1), fat: round(v.fat * f, 1),
      ...(v.bls ? { bls: v.bls } : {}),
    });
    lines.push(`${escapeHtml(food.name)} – ${fmt(it.grams)} g, ${fmt(v.kcal * f)} kcal${it.src === "web" ? ` <span class="src web">Internet</span>` : ""}`);
  }
  if (water) state.water[day] = (state.water[day] || 0) + water;
  save();
  if (currentDay !== day) showDay(day);
  renderAll();
  const kcal = ok.filter((i) => !isWaterFood(i.food)).reduce((s, i) => s + (i.food.kcal * i.grams) / 100, 0);
  const { left } = dayStatus(day);
  return `Eingetragen bei <strong>${meal}</strong>${day !== todayKey() ? ` (${dayLabel(day)})` : ""}:<ul class="chat-list">${lines.map((l) => `<li>${l}</li>`).join("")}</ul>` +
    `Zusammen <strong>${fmt(kcal)} kcal</strong> · noch ${fmt(left)} kcal übrig.` +
    (missing.length ? `<br><span class="muted">Nicht gefunden: ${missing.map((m) => escapeHtml(m.label)).join(", ")}</span>` : "") +
    `<div class="chat-actions"><button type="button" class="chip" data-undo="${day}|${ids.join(",")}" data-water="${water}">Rückgängig</button></div>`;
}

// =====================================================================
// Chat: Antwort finden
// =====================================================================

const SAFETY = ["erbrechen", "kotzen", "ubergeben nach", "nichts mehr essen", "hungern", "essstorung", "magersucht", "anorexie", "bulimie",
  "abfuhrmittel", "hasse meinen korper", "unter 800", "unter 1000 kcal", "500 kcal am tag", "will verschwinden"];

async function chatAnswer(text) {
  const t = " " + normalize(text) + " ";

  // Sicherheit zuerst
  if (has(t, ...SAFETY)) {
    return `Danke, dass du das ansprichst. Sehr wenig essen, Erbrechen oder Abführmittel schaden dem Körper ernsthaft – und du musst
      damit nicht allein bleiben. Bitte sprich mit einer Ärztin, einem Arzt oder einer Beratungsstelle. In Österreich hilft die
      <strong>Hotline für Essstörungen: 0800 20 11 20</strong> (kostenlos, anonym), rund um die Uhr die <strong>Telefonseelsorge: 142</strong>.
      Ich helfe dir gern dabei, ausgewogen und ausreichend zu essen.`;
  }

  // Begrüßung, Dank, Hilfe
  if (/^\s*(hallo|hi|hey|servus|griass di|gruss gott|guten (morgen|tag|abend)|moin)\b/.test(t) && t.trim().split(" ").length <= 3) {
    return "Hallo! 👋 Was möchtest du wissen? Du kannst mich nach Kalorien von Lebensmitteln, deinem Tag, Essensideen oder Ernährungsthemen fragen.";
  }
  if (/^\s*(danke|dankeschon|merci|super danke|thx)\b/.test(t)) return "Gern geschehen! 😊";
  if (has(t, " hilfe ", "was kannst du", "wie funktionierst du", "was kann ich fragen")) {
    return `Ich kann dir helfen mit:<ul class="chat-list"><li><strong>Nährwerten</strong> – „Wie viele Kalorien hat eine Zimtschnecke?“</li>
      <li><strong>Deinem Tag</strong> – „Wie viel Eiweiß fehlt mir noch?“</li><li><strong>Essensideen</strong> – „Was kann ich heute Abend noch essen?“</li>
      <li><strong>Eintragen</strong> – „Ich hatte 2 Eier und einen Toast“</li><li><strong>Vergleichen</strong> – „Was hat mehr Eiweiß, Skyr oder Quark?“</li>
      <li><strong>Zielen & Gewicht</strong> – „Wann erreiche ich mein Ziel?“</li><li><strong>Ernährungsfragen</strong> – Abnehmen, Eiweiß, Zucker, Fasten, Alkohol …</li></ul>`;
  }

  // Essen eintragen
  if (isLogText(text)) {
    const r = await logAnswer(text);
    if (r) return r;
  }

  // Ideen / Vorschläge
  if (/was (kann|soll|darf|konnte|sollte) ich .*(essen|noch)|was esse ich|was koche/.test(t) || has(t, "idee", "vorschlag", "empfiehl", "snack", "rezept", "hab hunger", "habe hunger", "noch hunger")) {
    return ideasAnswer();
  }

  // Durst → Wasser statt Nährwert-Suche nach „Durst“
  if (has(t, " durst ")) {
    const d = todayKey(), now = state.water[d] || 0, goal = state.goals.water || 0;
    return `Dann trink am besten ein Glas Wasser 💧 Heute hast du ${fmt(now)} ml${goal ? ` von ${fmt(goal)} ml` : ""} getrunken. ` +
      `Schreib z. B. „Ich hatte 0,5 l Wasser“, dann trage ich es ein.`;
  }

  // Woche
  if (has(t, "woche", "wochenfazit", "durchschnitt", "schnitt ")) return weekAnswer();

  // Ziel / Prognose
  if (has(t, "wann erreiche", "ziel erreich", "zielgewicht", "wie lange noch", "wie lange dauert", "prognose")) return goalAnswer();

  // Gewicht
  if (has(t, "mein gewicht", "wie schwer", "gewichtstrend", "wie viel wiege", "wieviel wiege")) return weightAnswer();

  // Status heute
  const aboutMe = has(t, " ich ", " mir ", " mein", " heute ", "bisher", "ubrig", "noch offen", "fehlt");
  if (aboutMe && has(t, "ubrig", "gegessen", "getrunken", "fehlt", "noch", "bisher", "heute", "stand", "bilanz") && !has(t, "brauch")) {
    return todayAnswer(t);
  }

  // Vergleich "X oder Y"
  const sep = text.split(/\s+(?:oder|vs\.?|versus|und)\s+/i);
  if (sep.length === 2 && has(t, " oder ", " vs", "versus", "vergleich", "gesunder", "mehr ", "weniger ")) {
    const qa = foodFromQuestion(sep[0]), qb = foodFromQuestion(sep[1]);
    if (qa && qb) {
      const [a, b] = await Promise.all([resolveFood(qa), resolveFood(qb)]);
      if (a?.status === "ok" && b?.status === "ok") return compareAnswer(a, b, t);
    }
  }

  // Wissensfragen
  const faq = faqAnswer(t);
  const asksNutrition = has(t, "kalorien", "kcal", "eiweiss", "protein", "kohlenhydrat", "fett ", "naehrwert", "makros", "wie viel hat", "wieviel hat");

  // Nährwerte eines Lebensmittels (bei passender Wissensfrage nur sichere Treffer aus der Datenbank)
  if (asksNutrition || !faq) {
    const q = foodFromQuestion(text);
    const local = q && q.length >= 2 ? parseSegment(q) : null;
    if (q && q.length >= 2 && (!faq || local?.status === "ok")) {
      const it = local?.status === "ok" ? local : await resolveFood(q);
      if (it?.status === "ok") {
        let extra = "";
        if (has(t, "gesund")) extra = "<br>" + healthNote(it.food);
        return nutritionCard(it, focusOf(t)) + extra +
          `<div class="chat-actions"><button type="button" class="chip" data-ask="Ich hatte ${escapeHtml(text.match(/\d/) ? q : "1 " + q)}">Eintragen</button></div>`;
      }
      if (asksNutrition && it?.status === "offline") return `Zu „${escapeHtml(it.label)}“ steht nichts in der Datenbank, und die Internet-Suche ist gerade nicht erreichbar. Versuch es in einer Minute nochmal.`;
      if (asksNutrition && it) return `Zu „${escapeHtml(it.label)}“ habe ich weder in der Datenbank noch im Internet Nährwerte gefunden. Versuch es mit einem einfacheren Namen, z. B. „Kuchen“ statt „Omas Marmorkuchen“.`;
    }
  }
  if (faq) return faq;

  return `Da bin ich mir nicht sicher. Ich kenne mich gut aus mit Nährwerten von Lebensmitteln, deinem Tag und deinen Zielen,
    Essensideen und häufigen Ernährungsfragen. Frag zum Beispiel:
    <div class="chat-actions">${["Wie viele Kalorien hat ein Croissant?", "Was kann ich heute noch essen?", "Wie viel Eiweiß brauche ich?"]
      .map((q) => `<button type="button" class="chip" data-ask="${q}">${q}</button>`).join("")}</div>`;
}

function healthNote(f) {
  const pRatio = (f.protein * 4) / Math.max(f.kcal, 1);
  if (f.kcal < 60) return "Sehr wenige Kalorien – davon kannst du viel essen.";
  if (pRatio > 0.35) return "Viel Eiweiß im Verhältnis zu den Kalorien – ein guter Sattmacher.";
  if (f.kcal > 400 && f.fat > 20) return "Sehr energiedicht – passt gut in eine Ernährung, aber lieber bewusst portionieren.";
  if (f.carbs > 50 && f.kcal > 350) return "Viele Kohlenhydrate und Kalorien – eher als Ausnahme oder in kleinen Portionen.";
  return "Ein ganz normales Lebensmittel – in passenden Mengen kein Problem. „Gesund“ hängt vor allem von der ganzen Ernährung ab.";
}

function compareAnswer(a, b, t) {
  const f = focusOf(t);
  const key = has(t, "gesunder", "besser") ? null : f;
  const row = (it) => {
    const x = it.food;
    return `<tr><td>${escapeHtml(it.src === "web" ? it.label : x.name.split(" /")[0])}</td><td>${fmt(x.kcal)}</td><td>${n1(x.protein)}</td><td>${n1(x.carbs)}</td><td>${n1(x.fat)}</td></tr>`;
  };
  const table = `<table class="chat-table"><tr><th>pro 100 g</th><th>kcal</th><th>Eiweiß</th><th>KH</th><th>Fett</th></tr>${row(a)}${row(b)}</table>`;
  const nameA = a.src === "web" ? a.label : a.food.name.split(" /")[0];
  const nameB = b.src === "web" ? b.label : b.food.name.split(" /")[0];
  let verdict;
  if (key) {
    const label = { kcal: "Kalorien", protein: "Eiweiß", carbs: "Kohlenhydrate", fat: "Fett" }[key];
    const winner = a.food[key] >= b.food[key] ? nameA : nameB;
    verdict = `<strong>${escapeHtml(winner)}</strong> hat mehr ${label} pro 100 g.`;
  } else {
    const score = (x) => (x.protein * 4) / Math.max(x.kcal, 1) - x.kcal / 2000;
    const winner = score(a.food) >= score(b.food) ? nameA : nameB;
    verdict = `Fürs Abnehmen und Sattwerden liegt <strong>${escapeHtml(winner)}</strong> vorne (mehr Eiweiß pro Kalorie). Beides kann aber gut in deine Ernährung passen.`;
  }
  return verdict + table;
}

// =====================================================================
// Untere Leiste: beim Runterscrollen kompakt, beim Hochscrollen wieder groß
// =====================================================================

const dock = $("dock");
let lastScrollY = window.scrollY;
let scrollAcc = 0;

function setCompact(on) {
  if (document.body.dataset.tab === "chat") on = false; // im Chat bleibt das Eingabefeld groß
  dock.classList.toggle("compact", on);
}

// Linker Rundknopf zeigt das Symbol des aktuellen Tabs
function updateDock() {
  const active = document.querySelector(`.tab-btn[data-tab="${document.body.dataset.tab}"]`) || document.querySelector(".tab-btn.active");
  const svg = active?.querySelector("svg");
  $("dockHome").innerHTML = svg ? svg.outerHTML : "";
  $("dockHome").setAttribute("aria-label", `${active ? active.textContent.trim() : "Start"} – Leiste ausklappen`);
  lastScrollY = window.scrollY;
  scrollAcc = 0;
  setCompact(false);
}

window.addEventListener("scroll", () => {
  const y = window.scrollY;
  const dy = y - lastScrollY;
  lastScrollY = y;
  if (y < 40) { scrollAcc = 0; return setCompact(false); }
  // Gummiband-Effekt am Seitenende (iOS) nicht als "hoch" werten
  const atBottom = y >= document.documentElement.scrollHeight - window.innerHeight - 2;
  if (Math.sign(dy) !== Math.sign(scrollAcc)) scrollAcc = 0;
  scrollAcc += dy;
  if (scrollAcc > 24) setCompact(true);
  else if (scrollAcc < -24 && !atBottom) setCompact(false);
}, { passive: true });

$("dockChat").addEventListener("click", () => {
  switchTab("chat");
  setTimeout(() => $("chatInput").focus(), 50);
});
$("dockHome").addEventListener("click", () => {
  setCompact(false);
  window.scrollTo({ top: 0, behavior: "smooth" });
});

updateDock();

// =====================================================================
// Einstellungen: Anmeldung bei der Puter-KI
// =====================================================================

const aiErr = (t) => `<span style="color:var(--danger)">${escapeHtml(String(t).replace(/\*\*/g, ""))}</span>`;

function renderAiSettings(msgFor, msg) {
  const ai = window.aiChat;
  if (!ai) return;
  const on = ai.isOn();
  $("aiStatus").textContent = on ? ai.label() : "Nicht angemeldet";
  $("aiStatus").classList.toggle("on", on);
  // Zugeklappt zeigen, ob die KI fehlt
  $("advancedSub").textContent = on ? "KI-Anmeldung, Datenbanken, Export" : "⚠︎ KI nicht angemeldet – hier anmelden";
  $("advancedSub").classList.toggle("warn", !on);
  renderPuter(msg || "");
  if (document.body.dataset.tab === "chat") renderChat();
}

async function renderPuter(msg) {
  window.aiChat.puter.preload(); // schon laden, damit das Anmeldefenster beim Tippen sofort aufgeht
  const on = window.aiChat.isOn();
  $("puterSignIn").hidden = on;
  $("puterSignOut").hidden = !on;
  $("puterHint").innerHTML = msg || (on ? "✓ Angemeldet – die Puter-KI ist startklar." : "");
  if (on && !msg) {
    const name = await window.aiChat.puter.user();
    if (name === null) {
      // Anmeldung bei Puter ist abgelaufen
      await window.aiChat.puter.signOut();
      return renderAiSettings("puter", aiErr("Deine Anmeldung bei Puter ist abgelaufen – bitte melde dich neu an."));
    }
    if (name) $("puterHint").textContent = `✓ Angemeldet als ${name} – die Puter-KI ist startklar.`;
  }
}

$("puterSignIn").addEventListener("click", async () => {
  const btn = $("puterSignIn");
  btn.disabled = true;
  btn.textContent = "Anmeldefenster ist offen …";
  const res = await window.aiChat.puter.signIn();
  btn.disabled = false;
  btn.textContent = "Bei Puter anmelden";
  renderAiSettings("puter", res.ok
    ? `✓ Angemeldet${res.name ? " als " + escapeHtml(res.name) : ""}. Der Chat antwortet jetzt mit echter KI, und Fotos werden erkannt.`
    : aiErr(res.message));
});

$("puterSignOut").addEventListener("click", async () => {
  await window.aiChat.puter.signOut();
  renderAiSettings("puter", "Abgemeldet. Der Chat nutzt wieder die eingebauten Antworten.");
});

if (window.aiChat) renderAiSettings();
else window.addEventListener("ai-ready", () => renderAiSettings(), { once: true });

// Falls die App direkt im Chat-Tab startet (./#chat)
if (document.body.dataset.tab === "chat" || location.hash === "#chat") openChat();
