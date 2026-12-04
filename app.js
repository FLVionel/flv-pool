/* ================= FLV Pool Score – app.js =================
   Faza 1: scor, shot clock (bip la 10s, voce 5..1), extension,
   istoric pe zile, statistici, teme, clicker Bluetooth (tastatura).
   Datele: localStorage, cheia "flvpool.v1".
============================================================ */
(() => {
"use strict";
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const KEY = "flvpool.v1";

/* ---------------- storage ---------------- */
const DEFAULT_KEYS = {
  a: ["ArrowLeft", "PageUp", "ArrowUp", "KeyA"],
  b: ["ArrowRight", "PageDown", "ArrowDown", "KeyL"],
  t: ["Enter", "Space", "KeyB", "Period", "F5", "Escape", "MediaPlayPause"]
};
const defaults = () => ({
  settings: { theme: "midnight", sound: true, voice: true, lang: "ro-RO", wake: true, autoClock: false,
              me: "", keys: structuredClone(DEFAULT_KEYS), longMs: 600 },
  setup: { game: "9-ball", race: 7, brk: "0", clock: 30, ext: 30, extN: 1, extScope: "rack" },
  players: [], venues: [], current: null, history: []
});
let S;
function load() {
  try { S = Object.assign(defaults(), JSON.parse(localStorage.getItem(KEY) || "{}")); }
  catch { S = defaults(); }
  S.settings = Object.assign(defaults().settings, S.settings);
  S.setup = Object.assign(defaults().setup, S.setup);
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} }
load();

/* ---------------- utils ---------------- */
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const pad = n => String(n).padStart(2, "0");
const fmtDur = ms => { const m = Math.floor(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)}h ${pad(m % 60)}m` : `${m} min`; };
const fmtClock = ms => { const s = Math.floor(ms / 1000); return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };
const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MONTHS = ["ianuarie","februarie","martie","aprilie","mai","iunie","iulie","august","septembrie","octombrie","noiembrie","decembrie"];
const MSHORT = ["ian","feb","mar","apr","mai","iun","iul","aug","sep","oct","nov","dec"];
let toastT;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2200); }
function ask(title, text = "") {
  return new Promise(res => {
    $("#askTitle").textContent = title; $("#askText").textContent = text; $("#ask").hidden = false;
    const done = v => { $("#ask").hidden = true; $("#askYes").onclick = $("#askNo").onclick = null; res(v); };
    $("#askYes").onclick = () => done(true); $("#askNo").onclick = () => done(false);
  });
}
function vibrate(p) { try { navigator.vibrate && navigator.vibrate(p); } catch {} }

/* ---------------- audio & voice ---------------- */
let actx;
function audio() { if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch {} } if (actx && actx.state === "suspended") actx.resume(); return actx; }
function tone(freq = 880, dur = .15, type = "sine", vol = .35, when = 0) {
  const a = audio(); if (!a) return;
  const t0 = a.currentTime + when, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + .01); g.gain.exponentialRampToValueAtTime(.0001, t0 + dur);
  o.connect(g).connect(a.destination); o.start(t0); o.stop(t0 + dur + .05);
}
const beep10 = () => { tone(1046, .14); tone(1046, .14, "sine", .35, .2); };
const tick = () => tone(1318, .09, "triangle", .3);
const buzzer = () => { tone(180, .9, "sawtooth", .28); tone(240, .9, "square", .12); };
const clickSnd = () => tone(660, .05, "triangle", .15);
const WORDS = { "ro-RO": { 10: "zece", 5: "cinci", 4: "patru", 3: "trei", 2: "doi", 1: "unu", time: "Timpul!", ext: "Extension" },
                "en-US": { 10: "ten", 5: "five", 4: "four", 3: "three", 2: "two", 1: "one", time: "Time!", ext: "Extension" } };
function say(key) {
  if (!S.settings.voice || !("speechSynthesis" in window)) return false;
  const lang = S.settings.lang, txt = WORDS[lang][key] ?? key;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(txt); u.lang = lang; u.rate = 1.15; u.volume = 1;
    const v = speechSynthesis.getVoices().find(v => v.lang.replace("_", "-").startsWith(lang.slice(0, 2)));
    if (v) u.voice = v;
    speechSynthesis.speak(u); return true;
  } catch { return false; }
}

/* ---------------- wake lock ---------------- */
let wakeLock = null;
async function keepAwake() {
  if (!S.settings.wake || !("wakeLock" in navigator)) return;
  try { if (!wakeLock) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => wakeLock = null); } } catch {}
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") keepAwake(); });

/* ---------------- navigation ---------------- */
const TITLES = { score: "Pool Score", setup: "Meci nou", history: "Istoric", stats: "Statistici", camera: "Cameră masă", settings: "Setări" };
let view = "score";
function go(v) {
  view = v;
  $$(".view").forEach(s => s.hidden = s.id !== "view-" + v);
  $$(".nav-item").forEach(n => n.classList.toggle("on", n.dataset.view === v));
  $("#topTitle").textContent = TITLES[v];
  closeDrawer();
  if (v === "setup") renderSetup();
  if (v === "history") renderHistory();
  if (v === "stats") renderStats();
  if (v === "settings") renderSettings();
  if (v === "score") renderBoard();
  if (v === "camera") window.FLVCam?.enter(); else window.FLVCam?.leave();
  window.scrollTo({ top: 0 });
}
const openDrawer = () => { $("#drawer").classList.add("on"); $("#scrim").classList.add("on"); };
const closeDrawer = () => { $("#drawer").classList.remove("on"); $("#scrim").classList.remove("on"); };
$("#btnMenu").onclick = openDrawer; $("#scrim").onclick = closeDrawer;
$$(".nav-item").forEach(n => n.onclick = () => go(n.dataset.view));
document.addEventListener("click", e => { const g = e.target.closest("[data-goto]"); if (g) go(g.dataset.goto); });
$("#btnFull").onclick = () => {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  else document.exitFullscreen?.();
};
document.addEventListener("fullscreenchange", () => document.body.classList.toggle("fs", !!document.fullscreenElement));

/* ---------------- theme ---------------- */
const THEMES = [
  ["midnight", "Midnight", "#0b0f17", "#eef2fb", ["#5ee1ff", "#8b7bff", "#ff7ab6"]],
  ["cloth", "Postav", "#062a4a", "#f4f9ff", ["#ffd23f", "#2ec4ff", "#ff6b6b"]],
  ["felt", "Felt green", "#06140e", "#f1f6ee", ["#e8c66a", "#3ccf8e", "#7fd6ff"]],
  ["neon", "Neon", "#07060c", "#f7f3ff", ["#c6ff3d", "#ff3df2", "#ffd23d"]],
  ["carbon", "Carbon", "#111214", "#f2f2f2", ["#ff8a2a", "#ffd166", "#4fb3ff"]],
  ["light", "Light", "#f3f5f9", "#121826", ["#2f6bff", "#00b894", "#e8436f"]]
];
function applyTheme() {
  document.documentElement.dataset.theme = S.settings.theme;
  const t = THEMES.find(t => t[0] === S.settings.theme);
  document.querySelector('meta[name="theme-color"]').content = t ? t[2] : "#0b0f17";
}
applyTheme();

/* ================= MATCH ENGINE ================= */
let clockState = { running: false, paused: false, remain: 0, total: 0, endAt: 0, lastSec: null };
let practice = false;
const M = () => S.current;

function snapshot() {
  const m = M(); if (!m) return;
  m.undo.push(JSON.stringify({ p: m.p, racks: m.racks, turn: m.turn }));
  if (m.undo.length > 60) m.undo.shift();
}
function undo() {
  const m = M(); if (!m || !m.undo.length) { toast("Nimic de anulat"); return; }
  const s = JSON.parse(m.undo.pop()); m.p = s.p; m.racks = s.racks; m.turn = s.turn;
  save(); renderBoard(); toast("↶ Anulat"); vibrate(30);
}

function startMatch() {
  const A = $("#inA").value.trim() || "Jucător A", B = $("#inB").value.trim() || "Jucător B";
  const venue = $("#inVenue").value.trim();
  const st = S.setup;
  [A, B].forEach(n => { if (!/^Jucător [AB]$/.test(n) && !S.players.includes(n)) S.players.push(n); });
  if (venue && !S.venues.includes(venue)) S.venues.push(venue);
  if (!S.settings.me && !/^Jucător A$/.test(A)) S.settings.me = A;
  const first = st.brk === "1" ? 1 : 0;
  S.current = {
    id: uid(), start: Date.now(), end: null, venue, game: st.game, raceTo: st.race,
    clock: +st.clock, extSec: st.ext, extN: st.extN, extScope: st.extScope, brk: st.brk,
    p: [{ name: A, score: 0, ext: st.extN }, { name: B, score: 0, ext: st.extN }],
    racks: [], breaker: first, turn: first, undo: []
  };
  practice = false;
  save(); resetClock(false); go("score"); keepAwake();
  toast(`Start! ${A} sparge`);
}

function addRack(i) {
  const m = M(); if (!m) return;
  if (winnerOf(m) !== null) return;
  snapshot();
  m.p[i].score++;
  m.racks.push({ w: i, t: Date.now() });
  // break pentru rack-ul urmator
  if (m.brk === "alt") m.breaker = 1 - m.breaker;
  else if (m.brk === "win") m.breaker = i;
  m.turn = m.breaker;
  if (m.extScope === "rack") m.p.forEach(p => p.ext = m.extN);
  save();
  bump(i); clickSnd(); vibrate(40);
  stopClock(); resetClock(S.settings.autoClock);
  renderBoard();
  if (winnerOf(m) !== null) showWinner();
}
function minusRack(i) {
  const m = M(); if (!m || m.p[i].score <= 0) return;
  snapshot();
  m.p[i].score--;
  for (let k = m.racks.length - 1; k >= 0; k--) if (m.racks[k].w === i) { m.racks.splice(k, 1); break; }
  save(); renderBoard();
}
function useExt(i) {
  const m = M();
  if (m && m.p[i].ext <= 0) { toast(`${m.p[i].name}: fără extension`); vibrate([30, 40, 30]); return; }
  if (!clockState.total) { toast("Shot clock e oprit"); return; }
  if (m) { snapshot(); m.p[i].ext--; save(); }
  const add = (m ? m.extSec : 30) * 1000;
  if (clockState.running) clockState.endAt += add; else clockState.remain += add;
  clockState.lastSec = null;
  say("ext"); tone(740, .12); tone(988, .18, "sine", .3, .13); vibrate(60);
  toast(`⏱ +${add / 1000}s ${m ? m.p[i].name : ""}`);
  renderBoard(); drawClock();
}
function setTurn(i) { const m = M(); if (!m) return; m.turn = i; save(); renderBoard(); }
function winnerOf(m) { if (m.raceTo <= 0) return null; const i = m.p.findIndex(p => p.score >= m.raceTo); return i < 0 ? null : i; }

function finishMatch(saveIt = true) {
  const m = M(); if (!m) return;
  stopClock();
  if (saveIt && (m.p[0].score + m.p[1].score) > 0) {
    m.end = Date.now();
    const rec = { id: m.id, start: m.start, end: m.end, venue: m.venue, game: m.game, raceTo: m.raceTo,
      p: m.p.map(p => ({ name: p.name, score: p.score })), racks: m.racks.length };
    S.history.unshift(rec);
    toast("💾 Meci salvat");
  }
  S.current = null; save();
  $("#modal").hidden = true;
  renderBoard();
}
function showWinner() {
  const m = M(), w = winnerOf(m); if (w === null) return;
  stopClock();
  $("#modalTitle").textContent = `Câștigă ${m.p[w].name}!`;
  $("#modalText").textContent = `${m.p[0].name} ${m.p[0].score} – ${m.p[1].score} ${m.p[1].name} · ${fmtDur(Date.now() - m.start)}`;
  $("#modal").hidden = false;
  tone(523, .15); tone(659, .15, "sine", .35, .15); tone(784, .15, "sine", .35, .3); tone(1046, .4, "sine", .35, .45);
  vibrate([80, 60, 80, 60, 200]);
}
$("#mSave").onclick = () => finishMatch(true);
$("#mUndo").onclick = () => { $("#modal").hidden = true; undo(); };
$("#mRematch").onclick = () => {
  const m = M(); const names = m.p.map(p => p.name).reverse(), venue = m.venue;
  finishMatch(true);
  $("#inA").value = names[0]; $("#inB").value = names[1]; $("#inVenue").value = venue || "";
  startMatch();
};

/* ---------------- shot clock ---------------- */
function clockSecs() { return practice ? (+S.setup.clock || 0) : (M() ? M().clock : 0); }
function resetClock(autostart) {
  const s = clockSecs();
  clockState = { running: false, paused: false, remain: s * 1000, total: s * 1000, endAt: 0, lastSec: null };
  if (autostart && s) startClock();
  drawClock();
}
function startClock() {
  if (!clockState.total) return;
  clockState.running = true; clockState.paused = false;
  clockState.endAt = performance.now() + clockState.remain; clockState.lastSec = null;
  audio(); keepAwake(); loop();
}
function stopClock() { if (clockState.running) clockState.remain = Math.max(0, clockState.endAt - performance.now()); clockState.running = false; }
function pauseToggle() {
  if (!clockState.total) return;
  if (clockState.running) { stopClock(); clockState.paused = true; toast("⏸ Pauză"); }
  else if (clockState.paused) { startClock(); toast("▶ Continuă"); }
  drawClock();
}
/* butonul de timp: start dacă e oprit, altfel reset + start (lovitură nouă) */
function timeShort() {
  if (!M() && !practice) { practice = true; renderBoard(); }
  if (!clockState.total) { resetClock(false); if (!clockState.total) { toast("Shot clock e Off"); return; } }
  if (clockState.paused) { startClock(); drawClock(); return; }
  resetClock(true); tick();
}
let raf;
function loop() {
  cancelAnimationFrame(raf);
  if (!clockState.running) return;
  const rem = clockState.endAt - performance.now();
  const sec = Math.ceil(rem / 1000);
  if (sec !== clockState.lastSec) {
    clockState.lastSec = sec;
    if (sec === 10) { if (S.settings.sound) beep10(); say(10); vibrate(80); }
    else if (sec >= 1 && sec <= 5) { if (!say(sec) && S.settings.sound) tick(); else if (S.settings.sound) tone(1318, .05, "triangle", .12); }
  }
  if (rem <= 0) {
    clockState.running = false; clockState.remain = 0;
    buzzer(); setTimeout(() => say("time"), 350); vibrate([200, 100, 400]);
    const f = $("#flash"); f.classList.add("on"); setTimeout(() => f.classList.remove("on"), 700);
    drawClock(); return;
  }
  drawClock(rem);
  raf = requestAnimationFrame(loop);
}
function drawClock(rem) {
  const c = $("#clock"), num = $("#clockNum"), sub = $("#clockSub"), fg = $("#ringFg");
  if (!clockState.total) {
    c.className = "clock off"; num.textContent = "∞"; sub.textContent = "shot clock off"; fg.style.strokeDashoffset = 0; return;
  }
  if (rem === undefined) rem = clockState.running ? clockState.endAt - performance.now() : clockState.remain;
  rem = Math.max(0, rem);
  const s = Math.ceil(rem / 1000);
  num.textContent = s;
  const frac = Math.min(1, rem / clockState.total);
  fg.style.strokeDashoffset = 553 * (1 - frac);
  c.className = "clock" + (s <= 5 && clockState.total ? " crit" : s <= 10 ? " warn" : "");
  sub.textContent = clockState.running ? "shot clock" : clockState.paused ? "pauză" : rem <= 0 ? "TIME" : "atinge / clicker";
}

/* ---------------- match timer ---------------- */
setInterval(() => {
  const m = M();
  $("#matchTimer").textContent = m ? fmtClock(Date.now() - m.start) : new Date().toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit" });
}, 1000);

/* ---------------- render board ---------------- */
function bump(i) { const el = i ? $("#scoreB") : $("#scoreA"); el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); }
function pips(n, max) { let h = ""; for (let k = 0; k < max; k++) h += `<i class="${k < n ? "" : "used"}"></i>`; return h; }
function renderBoard() {
  const m = M(), show = !!m || practice;
  $("#noMatch").hidden = show; $("#board").hidden = !show;
  if (!show) return;
  if (m) {
    $("#nameA").textContent = m.p[0].name; $("#nameB").textContent = m.p[1].name;
    $("#scoreA").textContent = m.p[0].score; $("#scoreB").textContent = m.p[1].score;
    $("#metaGame").textContent = m.game;
    $("#metaRace").textContent = m.raceTo ? `Race to ${m.raceTo}` : "Fără limită";
    $("#metaRack").textContent = `Rack ${m.racks.length + 1} · sparge ${m.p[m.breaker].name}`;
    $("#metaVenue").textContent = m.venue ? "📍 " + m.venue : "";
    $("#extA").innerHTML = pips(m.p[0].ext, m.extN); $("#extB").innerHTML = pips(m.p[1].ext, m.extN);
    $("#pA").classList.toggle("turn", m.turn === 0); $("#pB").classList.toggle("turn", m.turn === 1);
    $("#rackStrip").innerHTML = m.racks.map((r, k) => `<i style="background:var(--${r.w ? "b" : "a"})">${k + 1}</i>`).join("");
    $$(".p-foot,.board-meta").forEach(e => e.hidden = false);
    $("#btnEnd").textContent = "Termină";
  } else {
    $("#nameA").textContent = "Antrenament"; $("#nameB").textContent = "";
    $("#scoreA").textContent = "–"; $("#scoreB").textContent = "–";
    $$(".p-foot,.board-meta").forEach(e => e.hidden = true);
    $("#rackStrip").innerHTML = ""; $("#btnEnd").textContent = "Închide";
    $("#pA").classList.remove("turn"); $("#pB").classList.remove("turn");
  }
  drawClock();
}

/* board events */
$("#scoreA").onclick = () => addRack(0);
$("#scoreB").onclick = () => addRack(1);
$("#board").addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const i = +b.dataset.p;
  if (b.dataset.act === "minus") minusRack(i);
  if (b.dataset.act === "ext") useExt(i);
  if (b.dataset.act === "turn") setTurn(i);
});
// clock: tap = start/reset, long press = pause
(() => {
  let t, long = false; const c = $("#clock");
  c.addEventListener("pointerdown", () => { long = false; t = setTimeout(() => { long = true; pauseToggle(); vibrate(50); }, S.settings.longMs); });
  c.addEventListener("pointerup", () => { clearTimeout(t); if (!long) timeShort(); });
  c.addEventListener("pointerleave", () => clearTimeout(t));
})();
$("#btnClockPause").onclick = pauseToggle;
$("#btnUndo").onclick = undo;
$("#btnEnd").onclick = async () => {
  if (practice && !M()) { practice = false; stopClock(); renderBoard(); return; }
  if (await ask("Termini meciul?", "Se salvează în istoric.")) finishMatch(true);
};
$("#btnPractice").onclick = () => { practice = true; resetClock(false); renderBoard(); };

/* ================= CLICKER (tastatură BT) ================= */
let learning = null;
const press = {}; // code -> {down, count, timer, longFired}
function roleOf(code) {
  const k = S.settings.keys;
  return k.a.includes(code) ? "a" : k.b.includes(code) ? "b" : k.t.includes(code) ? "t" : null;
}
function keyName(e) { return e.code && e.code !== "Unidentified" ? e.code : e.key; }
document.addEventListener("keydown", e => {
  audio();
  const code = keyName(e);
  if (learning) {
    e.preventDefault();
    const k = S.settings.keys;
    ["a", "b", "t"].forEach(r => k[r] = k[r].filter(c => c !== code));
    k[learning] = [code, ...k[learning]].slice(0, 6);
    save(); toast(`Tasta „${code}” setată`); learning = null; renderSettings(); return;
  }
  if (e.target.matches("input,select,textarea")) return;
  const role = roleOf(code); if (!role) return;
  e.preventDefault();
  if (e.repeat) return;
  const p = press[code] || (press[code] = { count: 0 });
  p.down = performance.now(); p.longFired = false;
  clearTimeout(p.timer);
  p.longTimer = setTimeout(() => { p.longFired = true; p.count = 0; action(role, "long"); }, S.settings.longMs);
});
document.addEventListener("keyup", e => {
  const code = keyName(e), role = roleOf(code), p = press[code];
  if (!role || !p) return;
  e.preventDefault();
  clearTimeout(p.longTimer);
  if (p.longFired) return;
  if (role === "t") { action("t", "short"); return; }       // timp: fără dublu → instant
  p.count++;
  if (p.count >= 2) { p.count = 0; action(role, "double"); return; }
  p.timer = setTimeout(() => { p.count = 0; action(role, "short"); }, 330);
});
function action(role, kind) {
  if (role === "t") return kind === "long" ? pauseToggle() : timeShort();
  const i = role === "a" ? 0 : 1;
  if (!M()) { if (kind === "double") useExt(i); else toast("Pornește un meci"); return; }
  if (view !== "score") go("score");
  if (kind === "short") addRack(i);
  else if (kind === "double") useExt(i);
  else if (kind === "long") undo();
}

/* ================= SETUP ================= */
function renderSetup() {
  const st = S.setup, m = M();
  const last = S.history[0];
  if (!$("#inA").value) $("#inA").value = m ? m.p[0].name : (S.settings.me || (last ? last.p[0].name : ""));
  if (!$("#inB").value && last) $("#inB").value = last.p[0].name === $("#inA").value ? last.p[1].name : last.p[0].name;
  if (!$("#inVenue").value && last) $("#inVenue").value = last.venue || "";
  $("#playersList").innerHTML = S.players.map(p => `<option value="${esc(p)}">`).join("");
  $("#venuesList").innerHTML = S.venues.map(p => `<option value="${esc(p)}">`).join("");
  segSet("#segGame", st.game); segSet("#segBreak", st.brk); segSet("#segExtScope", st.extScope);
  $("#outRace").textContent = st.race || "∞"; syncTimeInputs(); $("#outExtN").textContent = st.extN;
}
function segSet(sel, v) { $$(sel + " button").forEach(b => b.classList.toggle("on", b.dataset.v === String(v))); }
function segBind(sel, fn) { $(sel).addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; segSet(sel, b.dataset.v); fn(b.dataset.v); save(); }); }
segBind("#segGame", v => { S.setup.game = v; const def = { "8-ball": 5, "9-ball": 7, "10-ball": 7, "14.1": 0 }[v]; S.setup.race = def; $("#outRace").textContent = def || "∞"; });
segBind("#segBreak", v => S.setup.brk = v);
segBind("#segExtScope", v => S.setup.extScope = v);
segBind("#segLang", v => { S.settings.lang = v; say(10); });
document.addEventListener("click", e => {
  const b = e.target.closest("[data-step]"); if (!b) return;
  const d = +b.dataset.step, t = b.dataset.t;
  if (t === "race") { S.setup.race = Math.max(0, Math.min(50, S.setup.race + d)); $("#outRace").textContent = S.setup.race || "∞"; }
  if (t === "clock") setTime("clock", S.setup.clock + d);
  if (t === "ext") setTime("ext", S.setup.ext + d);
  if (t === "extN") { S.setup.extN = Math.max(0, Math.min(5, S.setup.extN + d)); $("#outExtN").textContent = S.setup.extN; }
  if (t === "long") { S.settings.longMs = Math.max(300, Math.min(1500, S.settings.longMs + d)); $("#outLong").textContent = S.settings.longMs; }
  save();
});
/* timp setabil in secunde (Meci nou + Setari, aplicat si meciului curent) */
function setTime(kind, v) {
  v = Math.round(+v); if (!isFinite(v)) return;
  if (kind === "clock") {
    S.setup.clock = Math.max(0, Math.min(600, v));
    const m = M();
    if (m) { m.clock = S.setup.clock; if (!clockState.running && !clockState.paused) resetClock(false); }
    else if (practice && !clockState.running) resetClock(false);
  } else {
    S.setup.ext = Math.max(1, Math.min(600, v));
    if (M()) M().extSec = S.setup.ext;
  }
  save(); syncTimeInputs();
}
function syncTimeInputs() {
  ["#inClock", "#setClock"].forEach(id => { const e = $(id); if (e && document.activeElement !== e) e.value = S.setup.clock; });
  ["#inExt", "#setExt"].forEach(id => { const e = $(id); if (e && document.activeElement !== e) e.value = S.setup.ext; });
  $$(".presets").forEach(p => { const v = p.dataset.for.includes("Clock") ? S.setup.clock : S.setup.ext; p.querySelectorAll("button").forEach(b => b.classList.toggle("on", +b.dataset.v === v)); });
}
["#inClock", "#setClock"].forEach(id => $(id).addEventListener("change", e => setTime("clock", e.target.value)));
["#inExt", "#setExt"].forEach(id => $(id).addEventListener("change", e => setTime("ext", e.target.value)));
$$(".presets").forEach(p => p.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; setTime(p.dataset.for.includes("Clock") ? "clock" : "ext", b.dataset.v); }));
$("#btnSwap").onclick = () => { const a = $("#inA").value; $("#inA").value = $("#inB").value; $("#inB").value = a; };
$("#btnStart").onclick = async () => {
  if (M() && !(await ask("Ai un meci în desfășurare", "Îl salvez în istoric și încep altul?"))) return;
  if (M()) finishMatch(true);
  startMatch();
};

/* ================= HISTORY ================= */
let calY = new Date().getFullYear(), calM = new Date().getMonth(), selDay = null;
function byDay() { const map = {}; S.history.forEach(h => (map[dayKey(h.start)] ||= []).push(h)); return map; }
function renderHistory() {
  const map = byDay();
  $("#calTitle").textContent = `${MONTHS[calM]} ${calY}`;
  const first = new Date(calY, calM, 1), offset = (first.getDay() + 6) % 7, days = new Date(calY, calM + 1, 0).getDate();
  const today = dayKey(Date.now());
  const maxN = Math.max(1, ...Object.values(map).map(a => a.length));
  let h = "";
  for (let k = 0; k < offset; k++) h += `<div class="cal-day dim"></div>`;
  let played = 0, mcount = 0, ms = 0;
  for (let d = 1; d <= days; d++) {
    const key = `${calY}-${pad(calM + 1)}-${pad(d)}`, list = map[key] || [];
    if (list.length) { played++; mcount += list.length; list.forEach(x => ms += x.end - x.start); }
    const lv = list.length ? 25 + Math.round(55 * list.length / maxN) : 0;
    h += `<div class="cal-day ${list.length ? "has" : ""} ${key === today ? "today" : ""} ${key === selDay ? "sel" : ""}" data-day="${key}" style="--lv:${lv}">${d}${list.length ? `<small>${list.length}</small>` : ""}</div>`;
  }
  $("#calGrid").innerHTML = h;
  $("#calSum").textContent = played ? `${played} zile jucate · ${mcount} meciuri · ${fmtDur(ms)} la masă` : "Nicio zi jucată în luna asta";
  const list = selDay ? (map[selDay] || []) : S.history;
  $("#dayTitle").textContent = selDay ? new Date(selDay + "T12:00").toLocaleDateString("ro-RO", { weekday: "long", day: "numeric", month: "long" }) : "Toate meciurile";
  $("#matchList").innerHTML = list.length ? list.map(matchCard).join("") : `<div class="empty-list">Niciun meci salvat încă.</div>`;
}
function matchCard(h) {
  const w = h.p[0].score > h.p[1].score ? 0 : h.p[1].score > h.p[0].score ? 1 : -1;
  const d = new Date(h.start);
  return `<div class="m-item">
    <div class="side ${w === 0 ? "win" : ""}"><span class="nm">${esc(h.p[0].name)}</span></div>
    <div class="sc">${h.p[0].score} : ${h.p[1].score}</div>
    <div class="side ${w === 1 ? "win" : ""}"><span class="nm">${esc(h.p[1].name)}</span></div>
    <div class="meta"><span>${d.toLocaleDateString("ro-RO", { day: "2-digit", month: "short" })} · ${d.toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit" })} · ${esc(h.game)}${h.raceTo ? " · race " + h.raceTo : ""}${h.venue ? " · 📍" + esc(h.venue) : ""} · ${fmtDur(h.end - h.start)}</span>
    <button class="del" data-del="${h.id}">șterge</button></div></div>`;
}
$("#calGrid").addEventListener("click", e => { const d = e.target.closest("[data-day]"); if (!d) return; selDay = selDay === d.dataset.day ? null : d.dataset.day; renderHistory(); });
$("#calPrev").onclick = () => { calM--; if (calM < 0) { calM = 11; calY--; } selDay = null; renderHistory(); };
$("#calNext").onclick = () => { calM++; if (calM > 11) { calM = 0; calY++; } selDay = null; renderHistory(); };
$("#matchList").addEventListener("click", async e => {
  const b = e.target.closest("[data-del]"); if (!b) return;
  if (!(await ask("Ștergi meciul din istoric?"))) return;
  S.history = S.history.filter(h => h.id !== b.dataset.del); save(); renderHistory();
});

/* ================= STATS ================= */
function renderStats() {
  const names = [...new Set(S.history.flatMap(h => h.p.map(p => p.name)))];
  const sel = $("#statPlayer"), cur = sel.value || S.settings.me || names[0] || "";
  sel.innerHTML = names.map(n => `<option ${n === cur ? "selected" : ""}>${esc(n)}</option>`).join("") || "<option>—</option>";
  const me = sel.value;
  const mine = S.history.filter(h => h.p.some(p => p.name === me));
  let W = 0, L = 0, rw = 0, rl = 0, ms = 0; const opp = {}; const days = new Set();
  mine.forEach(h => {
    const i = h.p[0].name === me ? 0 : 1, o = 1 - i, on = h.p[o].name;
    const won = h.p[i].score > h.p[o].score, lost = h.p[i].score < h.p[o].score;
    W += won; L += lost; rw += h.p[i].score; rl += h.p[o].score; ms += h.end - h.start; days.add(dayKey(h.start));
    const x = opp[on] ||= { w: 0, l: 0, n: 0 }; x.n++; x.w += won; x.l += lost;
  });
  const pct = W + L ? Math.round(100 * W / (W + L)) : 0;
  $("#kpis").innerHTML = [
    ["acc", pct + "%", "procent victorii"], ["", `${W}–${L}`, "meciuri V–Î"], ["", `${rw}–${rl}`, "rack-uri"],
    ["", days.size, "zile jucate"], ["", fmtDur(ms), "timp la masă"], ["", mine.length ? (rw / Math.max(1, mine.length)).toFixed(1) : "0", "rack-uri / meci"]
  ].map(([c, b, s]) => `<div class="kpi ${c}"><b>${b}</b><span>${s}</span></div>`).join("");
  // ultimele 6 luni
  const now = new Date(); const bars = [];
  for (let k = 5; k >= 0; k--) {
    const d = new Date(now.getFullYear(), now.getMonth() - k, 1);
    const n = mine.filter(h => { const x = new Date(h.start); return x.getFullYear() === d.getFullYear() && x.getMonth() === d.getMonth(); }).length;
    bars.push([MSHORT[d.getMonth()], n]);
  }
  const mx = Math.max(1, ...bars.map(b => b[1]));
  $("#barsMonth").innerHTML = bars.map(([l, n]) => `<div class="bar"><i style="height:${(n / mx) * 100}%"><em>${n || ""}</em></i><small>${l}</small></div>`).join("");
  const ol = Object.entries(opp).sort((a, b) => b[1].n - a[1].n);
  $("#oppList").innerHTML = ol.length ? ol.map(([n, x]) => `<div class="opp-row"><b>${esc(n)}</b><span class="muted small">${x.w}–${x.l} · ${x.n} meciuri</span><div class="meter"><i style="width:${x.w + x.l ? 100 * x.w / (x.w + x.l) : 50}%"></i></div></div>`).join("") : `<div class="empty-list">Joacă primul meci 🙂</div>`;
}
$("#statPlayer").onchange = renderStats;

/* ================= SETTINGS ================= */
function renderSettings() {
  const s = S.settings;
  $("#themes").innerHTML = THEMES.map(([id, name, bg, tx, dots]) =>
    `<div class="theme-sw ${s.theme === id ? "on" : ""}" data-theme-id="${id}" style="--sw-bg:${bg};--sw-txt:${tx}"><div class="dots">${dots.map(c => `<i style="background:${c}"></i>`).join("")}</div>${name}</div>`).join("");
  $("#setSound").checked = s.sound; $("#setVoice").checked = s.voice; $("#setWake").checked = s.wake; $("#setAutoClock").checked = s.autoClock;
  segSet("#segLang", s.lang);
  $("#keyA").textContent = s.keys.a.join(" · "); $("#keyB").textContent = s.keys.b.join(" · "); $("#keyT").textContent = s.keys.t.join(" · ");
  $$(".key-row").forEach(r => r.classList.toggle("learning", !!learning && r.querySelector(`[data-learn="${learning}"]`)));
  $("#outLong").textContent = s.longMs;
  syncTimeInputs();
  $("#setMe").value = s.me;
  $("#playersList").innerHTML = S.players.map(p => `<option value="${esc(p)}">`).join("");
}
$("#themes").addEventListener("click", e => { const t = e.target.closest("[data-theme-id]"); if (!t) return; S.settings.theme = t.dataset.themeId; applyTheme(); save(); renderSettings(); });
[["#setSound", "sound"], ["#setVoice", "voice"], ["#setWake", "wake"], ["#setAutoClock", "autoClock"]].forEach(([id, k]) =>
  $(id).onchange = e => { S.settings[k] = e.target.checked; save(); if (k === "wake") keepAwake(); });
$("#setMe").onchange = e => { S.settings.me = e.target.value.trim(); save(); };
$$("[data-learn]").forEach(b => b.onclick = () => { learning = b.dataset.learn; renderSettings(); toast("Apasă butonul de pe clicker…"); });
$("#btnResetKeys").onclick = () => { S.settings.keys = structuredClone(DEFAULT_KEYS); save(); renderSettings(); toast("Taste implicite"); };
$("#btnTestSound").onclick = () => { audio(); beep10(); say(10); let n = 5; const iv = setInterval(() => { if (n === 0) { clearInterval(iv); buzzer(); setTimeout(() => say("time"), 350); return; } say(n); n--; }, 1000); };
const backupText = () => JSON.stringify({ app: "flvpool", v: 1, exported: new Date().toISOString(), players: S.players, venues: S.venues, history: S.history, settings: S.settings });
$("#btnCopy").onclick = async () => { try { await navigator.clipboard.writeText(backupText()); toast("Backup copiat – lipește-l în Notes / Drive"); } catch { toast("Nu pot copia aici"); } };
$("#btnPaste").onclick = () => { $("#pasteBox").value = ""; $("#paste").hidden = false; };
$("#pasteNo").onclick = () => $("#paste").hidden = true;
$("#pasteYes").onclick = () => { importText($("#pasteBox").value); $("#paste").hidden = true; };
function importText(txt) {
  try {
    const d = JSON.parse(txt);
    if (d.app !== "flvpool") throw 0;
    const ids = new Set(S.history.map(h => h.id));
    S.history = [...S.history, ...(d.history || []).filter(h => !ids.has(h.id))].sort((a, b) => b.start - a.start);
    S.players = [...new Set([...S.players, ...(d.players || [])])];
    S.venues = [...new Set([...S.venues, ...(d.venues || [])])];
    save(); toast(`Importat: ${S.history.length} meciuri`);
  } catch { toast("Backup invalid"); }
}
$("#btnExport").onclick = () => {
  const data = backupText();
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
  a.download = `FLV_Pool_backup_${dayKey(Date.now())}.json`; a.click(); toast("Backup descărcat");
};
$("#fileImport").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  importText(await f.text());
  e.target.value = "";
};
$("#btnWipe").onclick = async () => { if (await ask("Ștergi TOT?", "Istoricul și setările se pierd. Nu se poate anula.")) { localStorage.removeItem(KEY); load(); applyTheme(); renderSettings(); toast("Șters"); } };

/* ================= CAMERA → SHOT CLOCK ================= */
// camera.js trimite "flvcam:shot" când pleacă albul și "flvcam:still" când bilele s-au oprit
window.addEventListener("flvcam:shot", () => {
  if (!M() && !practice) return;
  stopClock(); clockState.paused = false; drawClock();
});
window.addEventListener("flvcam:still", () => {
  if (!M() && !practice) return;
  if (clockSecs()) { resetClock(true); if (S.settings.sound) tone(1046, .06, "triangle", .15); }
});

/* ================= INIT ================= */
document.addEventListener("pointerdown", () => audio(), { once: true });
if ("speechSynthesis" in window) speechSynthesis.getVoices();
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
resetClock(false);
go("score");
if (M()) keepAwake();
})();
