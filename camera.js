/* ================= FLV Pool Score – camera.js (v1.2, beta) =================
   Camera telefonului deasupra mesei → calibrare (4 colțuri + 2 buzunare de mijloc
   pentru distorsiunea ultra-wide) → vedere de sus (omografie) → detecția bilelor
   (față de masa goală sau de postav, separare prin transformata distanței,
   stabilizare în timp) → poziții / drill-uri cu scor → traseul albului → reluare
   → shot clock automat. Totul rulează în telefon. Date: localStorage "flvpool.cam.v1".
============================================================================== */
(() => {
"use strict";
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const KEY = "flvpool.cam.v1", REFKEY = "flvpool.cam.ref";
const TABLES = { "9ft": [254, 127], "8pro": [234, 117], "8ft": [224, 112], "7ft": [198, 99] };
const BALL_D = 5.715;                       // cm
const BALL = {                              // culori standard pentru desen
  0: "#f5f3ea", 1: "#f6c90e", 2: "#1f4fd1", 3: "#d62828", 4: "#6a2c91", 5: "#f77f00", 6: "#138a36", 7: "#7a1f1f", 8: "#111111"
};
const RES = { "720": [1280, 720], "1080": [1920, 1080], "1440": [2560, 1440], "2160": [3840, 2160] };

/* ---------------- state ---------------- */
let C;
function load() {
  try { C = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { C = {}; }
  C = Object.assign({
    corners: null, mids: null, k1: 0, table: "9ft", sens: 55, ballK: 1, topMode: "img", src: "video", deviceId: "", zoom: null,
    res: "1080", lock: false, ev: null, proc: 600, saver: true, stab: true,
    track: true, autoShot: false, replay: true,
    positions: [], shots: [], drills: {}, profiles: [], profileId: ""
  }, C);
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(C)); } catch {} }
load();

const toast = msg => { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), 2400); };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const now = () => performance.now();
function beep(f = 1046, d = .15) { try { const a = beep.a || (beep.a = new AudioContext()), o = a.createOscillator(), g = a.createGain(); o.frequency.value = f; g.gain.setValueAtTime(.3, a.currentTime); g.gain.exponentialRampToValueAtTime(.001, a.currentTime + d); o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + d); } catch {} }
const emit = name => { try { window.dispatchEvent(new CustomEvent(name)); } catch {} };

/* ---------------- source ---------------- */
const video = document.createElement("video"); video.playsInline = true; video.muted = true;
const srcCv = document.createElement("canvas"), sctx = srcCv.getContext("2d", { willReadFrequently: true });
let srcW = 0, srcH = 0, cx0 = 0, cy0 = 0, Rn = 1, stream = null, track = null, active = false, photoLoaded = false, inView = false;
const camCv = $("#camCv"), cctx = camCv.getContext("2d");
const topCv = $("#topCv"), tctx = topCv.getContext("2d");

function setSourceSize(w, h) {
  const k = Math.min(1, 1600 / Math.max(w, h));
  const nw = Math.round(w * k), nh = Math.round(h * k);
  if (nw !== srcW || nh !== srcH) {
    srcW = srcCv.width = camCv.width = nw; srcH = srcCv.height = camCv.height = nh;
    cx0 = nw / 2; cy0 = nh / 2; Rn = Math.hypot(nw, nh) / 2;
    buildMap();
  }
}

/* ---- 1. setările camerei ---- */
let wake = null;
async function requestWake() { try { if (active && "wakeLock" in navigator && !wake) { wake = await navigator.wakeLock.request("screen"); wake.addEventListener("release", () => wake = null); } } catch {} }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") requestWake(); });

async function startCamera() {
  stopCamera();
  if (!navigator.mediaDevices?.getUserMedia) { toast("Camera nu e disponibilă în acest browser"); return; }
  const [rw, rh] = RES[C.res] || RES["1080"];
  const base = { width: { ideal: rw }, height: { ideal: rh }, frameRate: { ideal: 30 } };
  const video_c = C.deviceId ? { ...base, deviceId: { exact: C.deviceId } } : { ...base, facingMode: { ideal: "environment" } };
  try { stream = await navigator.mediaDevices.getUserMedia({ video: video_c, audio: false }); }
  catch (e) {
    if (C.deviceId) { C.deviceId = ""; save(); return startCamera(); }
    toast(location.protocol === "https:" ? "Nu am acces la cameră – verifică permisiunea" : "Camera cere HTTPS");
    return;
  }
  video.srcObject = stream; await video.play().catch(() => {});
  track = stream.getVideoTracks()[0];
  const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput");
  const cur = track.getSettings?.().deviceId || "";
  const sel = $("#camSel");
  sel.innerHTML = devs.map((d, i) => `<option value="${esc(d.deviceId)}" ${d.deviceId === cur ? "selected" : ""}>${esc(d.label || "Cameră " + (i + 1))}</option>`).join("");
  sel.hidden = devs.length < 2;
  setupZoom(); setupEv();
  const st = track.getSettings?.() || {};
  $("#camResInfo").textContent = st.width ? `${st.width}×${st.height}` : "";
  await requestWake();
  $("#btnCamStart").textContent = "Oprește camera";
  $("#camEmpty").hidden = true;
  $("#lockWrap").hidden = false;
  active = true; lastMotion = now(); loop();
  if (C.lock) setTimeout(() => lockImage(true, true), 1500);   // lasă auto-expunerea să se stabilizeze
  else updateLockBtn();
}
function stopCamera() {
  active = false; cancelAnimationFrame(raf);
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null; track = null; locked = false;
  try { wake && wake.release(); } catch {} wake = null;
  $("#btnCamStart").textContent = "Pornește camera";
  $("#zoomWrap").hidden = true; $("#evWrap").hidden = true; $("#lockWrap").hidden = true;
  $("#camResInfo").textContent = "";
  $("#bgBadge").hidden = true;
}
function setupZoom() {
  const caps = track?.getCapabilities?.() || {};
  const w = $("#zoomWrap");
  if (!caps.zoom) { w.hidden = true; return; }
  const z = $("#camZoom"); z.min = caps.zoom.min; z.max = caps.zoom.max; z.step = caps.zoom.step || 0.1;
  const val = C.zoom != null ? Math.min(caps.zoom.max, Math.max(caps.zoom.min, C.zoom)) : caps.zoom.min;
  z.value = val; applyZoom(val); w.hidden = false;
}
function applyZoom(v) { $("#zoomVal").textContent = (+v).toFixed(1) + "×"; track?.applyConstraints({ advanced: [{ zoom: +v }] }).catch(() => {}); }
function setupEv() {
  const caps = track?.getCapabilities?.() || {}, e = caps.exposureCompensation;
  if (!e) { $("#evWrap").hidden = true; return; }
  const r = $("#camEv"); r.min = e.min; r.max = e.max; r.step = e.step || .1;
  const v = C.ev != null ? Math.min(e.max, Math.max(e.min, C.ev)) : (track.getSettings().exposureCompensation || 0);
  r.value = v; $("#evVal").textContent = (+v > 0 ? "+" : "") + (+v).toFixed(1);
  if (C.ev != null) track.applyConstraints({ advanced: [{ exposureCompensation: +v }] }).catch(() => {});
  $("#evWrap").hidden = false;
}
let locked = false;
async function tryApply(c) { try { await track.applyConstraints({ advanced: [c] }); return true; } catch { return false; } }
async function lockImage(on, silent = false) {
  if (!track) { toast("Pornește camera"); return; }
  const caps = track.getCapabilities?.() || {}, st = track.getSettings?.() || {};
  const has = (k, m) => Array.isArray(caps[k]) && caps[k].includes(m);
  const done = [];
  if (on) {
    if (has("exposureMode", "manual") && st.exposureTime) {
      if (await tryApply({ exposureMode: "manual", exposureTime: st.exposureTime }) || await tryApply({ exposureMode: "manual" })) done.push("expunerea");
    }
    if (has("whiteBalanceMode", "manual")) {
      const c = st.colorTemperature ? { whiteBalanceMode: "manual", colorTemperature: st.colorTemperature } : { whiteBalanceMode: "manual" };
      if (await tryApply(c) || await tryApply({ whiteBalanceMode: "manual" })) done.push("culorile");
    }
    if (has("focusMode", "manual")) {
      const c = st.focusDistance != null ? { focusMode: "manual", focusDistance: st.focusDistance } : { focusMode: "manual" };
      if (await tryApply(c) || await tryApply({ focusMode: "manual" })) done.push("focusul");
    }
    locked = done.length > 0;
    if (!silent || !locked) toast(locked ? "🔒 Blocat: " + done.join(", ") : "Telefonul/browserul nu permite blocarea (merge pe Chrome Android)");
  } else {
    for (const [k, m] of [["exposureMode", "continuous"], ["whiteBalanceMode", "continuous"], ["focusMode", "continuous"]]) if (has(k, m)) await tryApply({ [k]: m });
    locked = false; if (!silent) toast("🔓 Imaginea se reglează din nou automat");
  }
  C.lock = on && locked; save(); updateLockBtn();
}
function updateLockBtn() { const b = $("#btnLock"); b.textContent = locked ? "🔒 Imagine blocată" : "🔓 Blochează imaginea"; b.classList.toggle("primary", locked); }

function loadPhoto(file) {
  const img = new Image();
  img.onload = () => {
    setSourceSize(img.naturalWidth, img.naturalHeight);
    sctx.drawImage(img, 0, 0, srcW, srcH);
    photoLoaded = true; $("#camEmpty").hidden = true;
    URL.revokeObjectURL(img.src); if (!window.FLVCam?._test.live) resetTracks(); processFrame(!!window.FLVCam?._test.live);
  };
  img.src = URL.createObjectURL(file);
}

/* ---------------- 2. geometrie: distorsiune + omografie ---------------- */
// model radial cu un parametru: p_brut = c + (p - c)·(1 + k1·r²), r normalizat la semidiagonală
function distort(x, y, k = C.k1) { if (!k) return [x, y]; const u = (x - cx0) / Rn, v = (y - cy0) / Rn, f = 1 + k * (u * u + v * v); return [cx0 + u * f * Rn, cy0 + v * f * Rn]; }
function undistort(x, y, k = C.k1) {
  if (!k) return [x, y];
  const du = (x - cx0) / Rn, dv = (y - cy0) / Rn; let u = du, v = dv;
  for (let i = 0; i < 15; i++) { const f = 1 + k * (u * u + v * v); u = du / f; v = dv / f; }
  return [cx0 + u * Rn, cy0 + v * Rn];
}
function solveH(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = 0; r < 8; r++) { if (r === c) continue; const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
  }
  return [...b.map((v, i) => v / A[i][i]), 1];
}
const hApply = (H, x, y) => { const w = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]; };

let map = null, W = 0, H = 0, ppc = 1, Ld = 254, Sd = 127, Hd2s = null, Hs2d = null, warped = null, warpImg = null, prevLum = null;
function orderIdx(c) {
  const P = c.map(([x, y]) => [x * srcW, y * srcH]);
  let idx = [0, 1, 2, 3];
  let area = 0; for (let i = 0; i < 4; i++) { const [x1, y1] = P[i], [x2, y2] = P[(i + 1) % 4]; area += x1 * y2 - x2 * y1; }
  if (area < 0) idx = [0, 3, 2, 1];
  const len = (i, j) => Math.hypot(P[idx[j]][0] - P[idx[i]][0], P[idx[j]][1] - P[idx[i]][1]);
  if (len(0, 1) + len(2, 3) < len(1, 2) + len(3, 0)) idx = [idx[1], idx[2], idx[3], idx[0]];   // prima latură = latura lungă
  if (P[idx[0]][1] + P[idx[1]][1] > P[idx[2]][1] + P[idx[3]][1]) idx = [idx[2], idx[3], idx[0], idx[1]]; // latura lungă de sus
  return idx;
}
// omografii pentru un k dat (colțurile sunt în coordonate brute, normalizate 0..1)
function homFor(k, w, h) {
  const src = orderIdx(C.corners).map(i => C.corners[i]).map(([x, y]) => undistort(x * srcW, y * srcH, k));
  const dst = [[0, 0], [w, 0], [w, h], [0, h]];
  return { d2s: solveH(dst, src), s2d: solveH(src, dst) };
}
// k1 din cele 2 buzunare de mijloc: trebuie să cadă exact la jumătatea laturilor lungi
function midError(k) {
  const [L, S] = TABLES[C.table] || TABLES["9ft"];
  const { s2d } = homFor(k, L, S);
  const m = C.mids.map(([x, y]) => { const [ux, uy] = undistort(x * srcW, y * srcH, k); return hApply(s2d, ux, uy); });
  const e = (p, t) => Math.hypot(p[0] - t[0], p[1] - t[1]);
  const T = [[L / 2, 0], [L / 2, S]];
  return Math.min(e(m[0], T[0]) + e(m[1], T[1]), e(m[0], T[1]) + e(m[1], T[0]));
}
function fitK1() {
  if (!C.corners || !C.mids || C.mids.length < 2 || !srcW) return null;
  let best = 0, be = midError(0);
  for (let k = -.6; k <= .4; k += .01) { const e = midError(k); if (e < be) { be = e; best = k; } }
  for (let k = best - .01; k <= best + .01; k += .0005) { const e = midError(k); if (e < be) { be = e; best = k; } }
  C.k1 = +best.toFixed(4); save();
  return { k: C.k1, err: be / 2 };
}
function buildMap() {
  map = null; prevLum = null;
  if (!C.corners || !srcW) return;
  [Ld, Sd] = TABLES[C.table] || TABLES["9ft"];
  W = +C.proc || 600; ppc = W / Ld; H = Math.round(Sd * ppc);
  const hm = homFor(C.k1, W, H); Hd2s = hm.d2s; Hs2d = hm.s2d;
  map = new Int32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let [ux, uy] = hApply(Hd2s, x + .5, y + .5);
    let [sx, sy] = distort(ux, uy);
    sx = Math.floor(sx); sy = Math.floor(sy);
    map[y * W + x] = (sx < 0 || sy < 0 || sx >= srcW || sy >= srcH) ? -1 : (sy * srcW + sx) * 4;
  }
  warped = new Uint8ClampedArray(W * H * 4);
  warpImg = new ImageData(W, H);
  sizeTop(); loadRef();
}
const cmToRaw = (x, y) => { const [ux, uy] = hApply(Hd2s, x * ppc, y * ppc); return distort(ux, uy); };
const calibSig = () => C.corners ? JSON.stringify([C.corners.map(p => p.map(v => +v.toFixed(3))), +(+C.k1).toFixed(3), C.table, W, srcW, srcH]) : "";

/* ---- colțuri automate: cea mai mare zonă de culoarea postavului ---- */
function autoCorners() {
  if (!srcW) return false;
  const s = Math.min(1, 320 / srcW), w = Math.round(srcW * s), h = Math.round(srcH * s);
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const g = cv.getContext("2d", { willReadFrequently: true }); g.drawImage(srcCv, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  // culoarea postavului = mediana zonei centrale
  const rs = [], gs = [], bs = [];
  for (let y = Math.round(h * .3); y < h * .7; y += 2) for (let x = Math.round(w * .3); x < w * .7; x += 2) { const k = (y * w + x) * 4; rs.push(d[k]); gs.push(d[k + 1]); bs.push(d[k + 2]); }
  const med = a => a.sort((p, q) => p - q)[a.length >> 1];
  const cr = med(rs), cg = med(gs), cb = med(bs), cs = cr + cg + cb + 1;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2], sum = r + gg + b + 1, br = sum / cs;
    const dc = Math.abs(r / sum - cr / cs) + Math.abs(gg / sum - cg / cs) + Math.abs(b / sum - cb / cs);
    if (dc < .09 && br > .45 && br < 2.2) mask[i] = 1;
  }
  // închidere: umple găurile mici (bile, cretă) ca să nu rupă zona
  const dil = new Uint8Array(w * h);
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { let n = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) n += mask[(y + j) * w + x + i]; if (n >= 8) dil[y * w + x] = 1; }
  // cea mai mare componentă
  const seen = new Uint8Array(w * h), st = new Int32Array(w * h); let best = null;
  for (let s0 = 0; s0 < w * h; s0++) {
    if (!dil[s0] || seen[s0]) continue;
    let sp = 0; st[sp++] = s0; seen[s0] = 1; const pts = [];
    while (sp) { const p = st[--sp]; pts.push(p); const x = p % w;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < w * h && dil[q] && !seen[q]) { seen[q] = 1; st[sp++] = q; } }
    if (!best || pts.length > best.length) best = pts;
  }
  if (!best || best.length < w * h * .08) return false;
  // orientarea (PCA), apoi punctele extreme pe cele 4 diagonale
  let mx = 0, my = 0; for (const p of best) { mx += p % w; my += (p / w) | 0; } mx /= best.length; my /= best.length;
  let sxx = 0, syy = 0, sxy = 0; for (const p of best) { const dx = p % w - mx, dy = ((p / w) | 0) - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  const th = .5 * Math.atan2(2 * sxy, sxx - syy), ca = Math.cos(th), sa = Math.sin(th);
  let sa2 = 0, sb2 = 0; for (const p of best) { const dx = p % w - mx, dy = ((p / w) | 0) - my, a = dx * ca + dy * sa, b = -dx * sa + dy * ca; sa2 += a * a; sb2 += b * b; }
  const na = Math.sqrt(sa2 / best.length), nb = Math.sqrt(sb2 / best.length);
  const cs4 = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([pa, pb]) => {
    let bv = -1e9, bp = null;
    for (const p of best) { const dx = p % w - mx, dy = ((p / w) | 0) - my, a = dx * ca + dy * sa, b = -dx * sa + dy * ca, v = pa * a / na + pb * b / nb; if (v > bv) { bv = v; bp = p; } }
    return [((bp % w) + .5) / w, (((bp / w) | 0) + .5) / h];
  });
  C.corners = cs4; C.mids = null; save(); buildMap();
  return true;
}

/* ---------------- 3. detecție ---------------- */
let clothRGB = [40, 120, 200], maskImg = null;
let refPx = null, refAvg = null, refSigLoaded = "";
function loadRef() {
  const sig = calibSig(); if (sig === refSigLoaded && refPx) return;
  refPx = null; refAvg = null; refSigLoaded = "";
  let r; try { r = JSON.parse(localStorage.getItem(REFKEY) || "null"); } catch {}
  updateRefUI(r && r.sig === sig);
  if (!r || r.sig !== sig) return;
  const img = new Image();
  img.onload = () => {
    if (calibSig() !== sig) return;
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const g = cv.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, W, H);
    refPx = g.getImageData(0, 0, W, H).data; refAvg = r.avg; refSigLoaded = sig; updateRefUI(true);
    if (!active) processFrame();
  };
  img.src = r.img;
}
let refCapture = null;
function captureRef() {
  if (!map) { toast("Calibrează întâi colțurile"); return; }
  const n = active ? 8 : 1;
  refCapture = { acc: new Float32Array(W * H * 3), n: 0, need: n };
  toast(active ? "📸 Țin masa goală nemișcată…" : "📸 Salvez poza ca masă goală");
  if (!active) addRefFrame();
}
function addRefFrame() {
  const R = refCapture;
  for (let i = 0, n = W * H; i < n; i++) { R.acc[i * 3] += warped[i * 4]; R.acc[i * 3 + 1] += warped[i * 4 + 1]; R.acc[i * 3 + 2] += warped[i * 4 + 2]; }
  if (++R.n < R.need) return;
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const g = cv.getContext("2d"), im = g.createImageData(W, H);
  const avg = [0, 0, 0];
  for (let i = 0, n = W * H; i < n; i++) for (let c = 0; c < 3; c++) { const v = R.acc[i * 3 + c] / R.n; im.data[i * 4 + c] = v; avg[c] += v / n; }
  for (let i = 0, n = W * H; i < n; i++) im.data[i * 4 + 3] = 255;
  g.putImageData(im, 0, 0);
  const sig = calibSig();
  try { localStorage.setItem(REFKEY, JSON.stringify({ sig, avg, img: cv.toDataURL("image/jpeg", .9) })); } catch { toast("Nu am putut salva (memorie plină)"); }
  refPx = im.data; refAvg = avg; refSigLoaded = sig; refCapture = null; updateRefUI(true);
  toast("✓ Masa goală salvată – detecția compară acum cu ea"); resetTracks();
}
function clearRef() { localStorage.removeItem(REFKEY); refPx = null; refAvg = null; refSigLoaded = ""; updateRefUI(false); toast("Referința ștearsă"); if (!active) processFrame(); }
function updateRefUI(ok) {
  const el = $("#refState"); if (!el) return;
  el.innerHTML = ok ? `<span class="ok">✓ referință salvată pentru calibrarea actuală</span>` : (C.corners ? "nicio referință (sau calibrarea s-a schimbat)" : "calibrează întâi colțurile");
  $("#btnRefClear").hidden = !ok;
}

function rgb2hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return [h, mx ? d / mx : 0, mx / 255];
}
function hueBin(h, v) {
  if (h < 15 || h >= 340) return v < .68 ? 7 : 3;   // roșu vs vișiniu (după luminozitate)
  if (h < 38) return v < .5 ? 7 : 5;
  if (h < 72) return 1;
  if (h < 195) return 6;                              // verde (sub lumină rece trage spre turcoaz)
  if (h < 240) return 2;
  return 4;
}
// culoarea + dungă: albul unei bile cu dungă stă în două „capace” opuse (centroid aproape de centru, împrăștiere mare);
// cercul alb cu numărul de pe o bilă plină e o singură pată compactă.
function classify(px, pts, cx, cy, Rp) {
  let white = 0, colored = 0, dark = 0, wsx = 0, wsy = 0, wr2 = 0, n = 0;
  const bins = {}, r2 = (Rp * .85) ** 2, [cr, cg, cb] = clothRGB;
  for (const p of pts) {
    const x = p % W, y = (p / W) | 0, dx = x - cx, dy = y - cy;
    if (dx * dx + dy * dy > r2) continue;
    const k = p * 4, R = px[k], G = px[k + 1], B = px[k + 2];
    if ((R - cr) ** 2 + (G - cg) ** 2 + (B - cb) ** 2 < 1600) continue;   // amestec cu postavul (marginea bilei)
    n++;
    const [h, s, v] = rgb2hsv(R, G, B);
    if (v < .25) { dark++; continue; }
    if (v > .55 && s < .28) { white++; wsx += dx; wsy += dy; wr2 += dx * dx + dy * dy; continue; }
    if (s < .2) continue;                                                  // gri din umbră
    colored++; const b = hueBin(h, v); bins[b] = (bins[b] || 0) + 1;
  }
  if (!n) return { n: 0, stripe: false, wf: 1 };
  const wf = white / n;
  if (dark / n > .35) return { n: 8, stripe: false, wf };
  if (colored / n < .12) return { n: 0, stripe: false, wf };
  let stripe = false;
  if (wf > .5) stripe = true;
  else if (wf > .22 && white > 6) {
    const off = Math.hypot(wsx / white, wsy / white), rms = Math.sqrt(wr2 / white);
    stripe = rms > .5 * Rp && off < .55 * rms;
  }
  let base = 0, best = 0;
  for (const k in bins) if (bins[k] > best) { best = bins[k]; base = +k; }
  return { n: base + (stripe ? 8 : 0), stripe, wf };
}
function detect(px) {
  const Rp = BALL_D / 2 * ppc * (+C.ballK || 1), A = Math.PI * Rp * Rp;
  // a) fundalul: mediana pe blocuri (postav) – mereu, pentru culoarea medie și corecția de lumină
  const BS = Math.max(16, Math.round(Rp * 5.2)), bx = Math.ceil(W / BS), by = Math.ceil(H / BS);
  const bg = new Float32Array(bx * by * 3), tmp = [[], [], []];
  let tr = 0, tg = 0, tb = 0;
  for (let j = 0; j < by; j++) for (let i = 0; i < bx; i++) {
    tmp[0].length = tmp[1].length = tmp[2].length = 0;
    for (let y = j * BS; y < Math.min(H, (j + 1) * BS); y += 2) for (let x = i * BS; x < Math.min(W, (i + 1) * BS); x += 2) {
      const k = (y * W + x) * 4; tmp[0].push(px[k]); tmp[1].push(px[k + 1]); tmp[2].push(px[k + 2]);
    }
    for (let c = 0; c < 3; c++) { const a = tmp[c].sort((p, q) => p - q); bg[(j * bx + i) * 3 + c] = a[a.length >> 1] || 0; }
    tr += bg[(j * bx + i) * 3]; tg += bg[(j * bx + i) * 3 + 1]; tb += bg[(j * bx + i) * 3 + 2];
  }
  clothRGB = [tr / (bx * by), tg / (bx * by), tb / (bx * by)];
  // b) masca: diferența față de masa goală (dacă există) sau față de postav
  const useRef = !!refPx && refSigLoaded === calibSig();
  const gain = useRef ? clothRGB.map((v, c) => Math.min(1.6, Math.max(.6, v / Math.max(1, refAvg[c])))) : null;
  const T = (110 - C.sens) * (useRef ? .8 : 1), T2 = T * T, edge = 2;
  let mask = new Uint8Array(W * H);
  for (let y = edge; y < H - edge; y++) {
    const fy = Math.min(by - 1, Math.max(0, (y + .5) / BS - .5)), j0 = Math.floor(fy), j1 = Math.min(by - 1, j0 + 1), wy = fy - j0;
    for (let x = edge; x < W - edge; x++) {
      const k = (y * W + x) * 4; let d2 = 0;
      if (useRef) { for (let c = 0; c < 3; c++) { const dv = px[k + c] - refPx[k + c] * gain[c]; d2 += dv * dv; } }
      else {
        const fx = Math.min(bx - 1, Math.max(0, (x + .5) / BS - .5)), i0 = Math.floor(fx), i1 = Math.min(bx - 1, i0 + 1), wx = fx - i0;
        for (let c = 0; c < 3; c++) {
          const b0 = bg[(j0 * bx + i0) * 3 + c] * (1 - wx) + bg[(j0 * bx + i1) * 3 + c] * wx;
          const b1 = bg[(j1 * bx + i0) * 3 + c] * (1 - wx) + bg[(j1 * bx + i1) * 3 + c] * wx;
          const dv = px[k + c] - (b0 * (1 - wy) + b1 * wy); d2 += dv * dv;
        }
      }
      if (d2 > T2) mask[y * W + x] = 1;
    }
  }
  // curățare: scoate pixelii izolați (zgomot, fire de cretă)
  const clean = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const p = y * W + x; if (!mask[p]) continue;
    const n = mask[p - 1] + mask[p + 1] + mask[p - W] + mask[p + W] + mask[p - W - 1] + mask[p - W + 1] + mask[p + W - 1] + mask[p + W + 1];
    if (n >= 3) clean[p] = 1;
  }
  mask = clean;
  // umple golurile închise (ex. bilă albastră pe postav albastru → apare ca inel)
  { const out = new Uint8Array(W * H), st = new Int32Array(W * H); let sp = 0;
    const push = p => { if (!mask[p] && !out[p]) { out[p] = 1; st[sp++] = p; } };
    for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
    for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
    while (sp) { const p = st[--sp], x = p % W; if (x > 0) push(p - 1); if (x < W - 1) push(p + 1); if (p >= W) push(p - W); if (p < W * (H - 1)) push(p + W); }
    for (let i = 0; i < W * H; i++) if (!out[i]) mask[i] = 1; }
  if (C.mask) { maskImg = new ImageData(W, H); for (let i = 0; i < W * H; i++) { const v = mask[i] ? 255 : 0; maskImg.data[i * 4] = v; maskImg.data[i * 4 + 1] = v; maskImg.data[i * 4 + 2] = v; maskImg.data[i * 4 + 3] = 255; } }
  // c) componente conexe
  const seen = new Uint8Array(W * H), stack = new Int32Array(W * H);
  let obstruction = false;
  const balls = [];
  for (let s0 = 0; s0 < W * H; s0++) {
    if (!mask[s0] || seen[s0]) continue;
    let sp = 0; stack[sp++] = s0; seen[s0] = 1;
    const pts = [];
    let x0 = W, x1 = 0, y0 = H, y1 = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
    while (sp) {
      const p = stack[--sp], x = p % W, y = (p / W) | 0; pts.push(p);
      sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
      if (x < W - 1 && mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
      if (y > 0 && mask[p - W] && !seen[p - W]) { seen[p - W] = 1; stack[sp++] = p - W; }
      if (y < H - 1 && mask[p + W] && !seen[p + W]) { seen[p + W] = 1; stack[sp++] = p + W; }
    }
    const cnt = pts.length;
    if (cnt < A * .3) continue;
    if (cnt > A * 12) { obstruction = true; continue; }
    const mx = sx / cnt, my = sy / cnt, vxx = sxx / cnt - mx * mx, vyy = syy / cnt - my * my, vxy = sxy / cnt - mx * my;
    const trc = vxx + vyy, det = vxx * vyy - vxy * vxy, disc = Math.sqrt(Math.max(0, trc * trc / 4 - det));
    const elong = Math.sqrt((trc / 2 + disc) / Math.max(1e-6, trc / 2 - disc));
    const r = splitComp(px, pts, x0, y0, x1 - x0 + 1, y1 - y0 + 1, Rp, A);
    if (r === null) { obstruction = true; continue; }
    if (!r.length && elong > 3 && cnt > A * .8) obstruction = true;   // tac
    balls.push(...r);
  }
  // gurile buzunarelor (negre) nu sunt bile
  const pockets = [[0, 0, 4.6], [Ld, 0, 4.6], [0, Sd, 4.6], [Ld, Sd, 4.6], [Ld / 2, -1, 4.2], [Ld / 2, Sd + 1, 4.2]];
  const real = balls.filter(b => !pockets.some(([x, y, r]) => Math.hypot(b.x - x, b.y - y) < r));
  return { balls: real, obstruction };
}
// bilele lipite: transformata distanței → câte un vârf pe centrul fiecărei bile → fiecare pixel la cel mai apropiat vârf
function splitComp(px, pts, x0, y0, bw, bh, Rp, A) {
  const N = bw * bh, dt = new Float32Array(N), inC = new Uint8Array(N), INF = 1e9;
  for (const p of pts) inC[((p / W | 0) - y0) * bw + (p % W - x0)] = 1;
  for (let i = 0; i < N; i++) dt[i] = inC[i] ? INF : 0;
  const g = (x, y) => (x < 0 || y < 0 || x >= bw || y >= bh) ? 0 : dt[y * bw + x];
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const i = y * bw + x; if (!inC[i]) continue;
    dt[i] = Math.min(dt[i], g(x - 1, y) + 1, g(x, y - 1) + 1, g(x - 1, y - 1) + 1.414, g(x + 1, y - 1) + 1.414); }
  for (let y = bh - 1; y >= 0; y--) for (let x = bw - 1; x >= 0; x--) { const i = y * bw + x; if (!inC[i]) continue;
    dt[i] = Math.min(dt[i], g(x + 1, y) + 1, g(x, y + 1) + 1, g(x + 1, y + 1) + 1.414, g(x - 1, y + 1) + 1.414); }
  let maxd = 0;
  for (let i = 0; i < N; i++) if (dt[i] > maxd) maxd = dt[i];
  if (maxd > Rp * 1.75) return null;                       // mână / obiect mare
  // acoperire lacomă cu discuri de mărimea bilei (merge și la grupuri lipite / triunghi)
  const cand = [];
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (dt[y * bw + x] >= Rp * .5) cand.push([x, y]);
  if (!cand.length) return [];
  const ri = Math.ceil(Rp), offs = [];
  for (let dy = -ri; dy <= ri; dy++) for (let dx = -ri; dx <= ri; dx++) if (dx * dx + dy * dy <= Rp * Rp) offs.push([dx, dy]);
  const cov = new Uint8Array(N), centers = [], minD2 = (Rp * 1.7) ** 2;
  for (let it = 0; it < 8; it++) {
    let best = null, bc = 0;
    for (const [cx, cy] of cand) {
      if (centers.some(([x, y]) => (x - cx) ** 2 + (y - cy) ** 2 < minD2)) continue;
      let c = 0;
      for (const [dx, dy] of offs) { const x = cx + dx, y = cy + dy; if (x >= 0 && y >= 0 && x < bw && y < bh) { const i = y * bw + x; if (inC[i] && !cov[i]) c++; } }
      if (c > bc) { bc = c; best = [cx, cy]; }
    }
    if (!best || bc < A * .45) break;
    centers.push(best);
    for (const [dx, dy] of offs) { const x = best[0] + dx, y = best[1] + dy; if (x >= 0 && y >= 0 && x < bw && y < bh) cov[y * bw + x] = 1; }
  }
  const out = [];
  for (const [kx, ky] of centers) {
    const gp = []; let sx = 0, sy = 0;
    for (const [dx, dy] of offs) { const x = kx + dx, y = ky + dy; if (x >= 0 && y >= 0 && x < bw && y < bh && inC[y * bw + x]) { gp.push((y + y0) * W + x + x0); sx += x; sy += y; } }
    if (!gp.length) continue;
    const cx = sx / gp.length * .5 + kx * .5 + x0, cy = sy / gp.length * .5 + ky * .5 + y0;
    const cl = classify(px, gp, cx, cy, Rp);
    out.push({ x: +((cx + .5) / ppc).toFixed(1), y: +((cy + .5) / ppc).toFixed(1), n: cl.n, stripe: cl.stripe, wf: cl.wf });
  }
  return out;
}

/* ---- stabilizare în timp: o bilă apare doar după 3 cadre la rând, numărul = votul majoritar ---- */
let tracks = [];
function resetTracks() { tracks = []; }
function stabilize(dets) {
  for (const t of tracks) t.m = false;
  for (const d of dets) {
    let best = null, bd = 3;
    for (const t of tracks) { if (t.m) continue; const dd = Math.hypot(t.x - d.x, t.y - d.y); if (dd < bd) { bd = dd; best = t; } }
    if (!best) { best = { x: d.x, y: d.y, hits: 0, miss: 0, votes: {} }; tracks.push(best); }
    else { best.x = best.x * .5 + d.x * .5; best.y = best.y * .5 + d.y * .5; }
    best.m = true; best.hits++; best.miss = 0;
    for (const k in best.votes) best.votes[k] *= .9;
    best.votes[d.n] = (best.votes[d.n] || 0) + 1;
  }
  for (const t of tracks) if (!t.m) t.miss++;
  tracks = tracks.filter(t => t.miss <= 4);
  return tracks.filter(t => t.hits >= 3 && t.miss <= 2).map(t => {
    let n = 0, b = -1; for (const k in t.votes) if (t.votes[k] > b) { b = t.votes[k]; n = +k; }
    return { x: +t.x.toFixed(1), y: +t.y.toFixed(1), n, stripe: n > 8 };
  });
}

/* ---------------- tracking alb + lovituri ---------------- */
let raw = [], balls = [], obstruction = false, cue = null, shot = null, lastShotShown = null;
function pickCue(list) {
  const whites = list.filter(b => b.n === 0);
  if (!whites.length) return null;
  if (cue) return whites.reduce((a, b) => dist(a, cue) < dist(b, cue) ? a : b);
  return whites.reduce((a, b) => a.wf > b.wf ? a : b);
}
function railHits(path) {
  const R = BALL_D / 2 + 1.2; let hits = 0, inZone = false;
  for (const p of path) {
    const z = p.x < R || p.x > Ld - R || p.y < R || p.y > Sd - R;
    if (z && !inZone) hits++; inZone = z;
  }
  return hits;
}
const wantShots = () => C.track || C.autoShot || (target && drill.armed);
function trackCue() {
  const c = pickCue(raw);
  if (!wantShots()) { cue = c || cue; return; }
  if (c) {
    if (!shot) {
      if (cue && dist(c, cue) > 1.5 && dist(c, cue) < 160) {
        shot = { t: Date.now(), pt: now(), start: { x: cue.x, y: cue.y }, path: [{ x: cue.x, y: cue.y }, { x: c.x, y: c.y }], still: 0, lost: 0 };
        lastMotion = now();
        if (C.autoShot) emit("flvcam:shot");
      }
    } else {
      const last = shot.path[shot.path.length - 1];
      const d = dist(c, last);
      if (d < 160) {
        if (d > .5) { shot.path.push({ x: c.x, y: c.y }); shot.still = 0; } else shot.still++;
        shot.lost = 0;
      }
    }
    cue = c;
  } else if (shot) shot.lost++;
  if (shot && ((shot.still >= 8 && !obstruction) || shot.lost > 60)) finishShot();
}
function finishShot() {
  const p = shot.path;
  let len = 0; for (let i = 1; i < p.length; i++) len += dist(p[i], p[i - 1]);
  if (len > 4) {
    const rec = { id: Date.now().toString(36), t: shot.t, path: p.map(q => [Math.round(q.x * 10) / 10, Math.round(q.y * 10) / 10]),
      len: Math.round(len), rails: railHits(p), balls: raw.map(b => [b.x, b.y, b.n]) };
    if (C.track) { C.shots.unshift(rec); C.shots = C.shots.slice(0, 40); save(); lastShotShown = rec.id; }
    if (C.replay) keepReplay(rec.id, shot.pt - 1500);
    if (target && drill.armed) drillResult(rec);
    else if (C.track) toast(`Lovitură salvată · albul: ${rec.len} cm, ${rec.rails} bande`);
    if (inView) renderShots();
    if (C.autoShot) emit("flvcam:still");
  }
  shot = null;
}

/* ---------------- 4. bucla: rată adaptivă (rapid la mișcare, rar când masa stă) ---------------- */
let raf, lastT = 0, fps = 0, frames = 0, fpsT = 0, lastMotion = 0, idle = false;
function loop(t = 0) {
  if (!active) return;
  raf = requestAnimationFrame(loop);
  idle = C.saver && !shot && !refCapture && now() - lastMotion > 2500;
  if (t - lastT < (idle ? 600 : 90)) return;
  lastT = t;
  if (video.readyState < 2 || !video.videoWidth) return;
  setSourceSize(video.videoWidth, video.videoHeight);
  sctx.drawImage(video, 0, 0, srcW, srcH);
  processFrame(true);
  if (C.replay) recordFrame();
  frames++; if (t - fpsT > 1000) { fps = frames; frames = 0; fpsT = t; if (inView) $("#camFps").textContent = fps + " fps" + (idle ? " · economie" : ""); }
}
function motion() {
  // diferența medie de luminozitate față de cadrul anterior (eșantion rar)
  const n = Math.floor(W * H / 37), lum = new Uint8Array(n); let diff = 0;
  for (let i = 0; i < n; i++) { const k = i * 37 * 4; lum[i] = (warped[k] * 3 + warped[k + 1] * 4 + warped[k + 2]) >> 3; if (prevLum) diff += Math.abs(lum[i] - prevLum[i]); }
  const had = !!prevLum; prevLum = lum;
  return had ? diff / n : 99;
}
function processFrame(live = active) {
  if (!srcW) return;
  if (map) {
    const src = sctx.getImageData(0, 0, srcW, srcH).data;
    for (let i = 0, n = W * H; i < n; i++) {
      const m = map[i], k = i * 4;
      if (m < 0) { warped[k] = clothRGB[0]; warped[k + 1] = clothRGB[1]; warped[k + 2] = clothRGB[2]; }
      else { warped[k] = src[m]; warped[k + 1] = src[m + 1]; warped[k + 2] = src[m + 2]; }
      warped[k + 3] = 255;
    }
    if (refCapture) addRefFrame();
    if (live && motion() > 2.2) lastMotion = now();
    const r = detect(warped); raw = r.balls; obstruction = r.obstruction;
    if (obstruction && live) lastMotion = now();
    balls = live && C.stab ? stabilize(raw) : raw;
    if (live) trackCue(); else cue = pickCue(raw);
  }
  if (inView) { drawCam(); drawTop(); status(); }
  else if (target) matchTarget(), checkArm();
}

/* ---------------- drawing: camera ---------------- */
let calibrating = null, drag = -1;
function drawCam() {
  if (!srcW) return;
  cctx.drawImage(srcCv, 0, 0);
  const lw = Math.max(2, srcW / 400);
  // conturul mesei (curbat după corecția de distorsiune) + liniile de diamante
  if (map && !calibrating) {
    cctx.save(); cctx.lineWidth = lw * .6; cctx.strokeStyle = "rgba(94,225,255,.55)";
    const seg = (a, b) => { cctx.beginPath(); for (let i = 0; i <= 24; i++) { const t = i / 24, [x, y] = cmToRaw(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t); i ? cctx.lineTo(x, y) : cctx.moveTo(x, y); } cctx.stroke(); };
    seg([0, 0], [Ld, 0]); seg([Ld, 0], [Ld, Sd]); seg([Ld, Sd], [0, Sd]); seg([0, Sd], [0, 0]);
    cctx.setLineDash([lw * 2, lw * 3]); cctx.strokeStyle = "rgba(255,255,255,.3)";
    for (let i = 1; i < 8; i++) seg([Ld * i / 8, 0], [Ld * i / 8, Sd]);
    for (let i = 1; i < 4; i++) seg([0, Sd * i / 4], [Ld, Sd * i / 4]);
    cctx.restore();
  }
  const pts = calibrating || (C.corners ? [...C.corners, ...(C.mids || [])].map(([x, y]) => [x * srcW, y * srcH]) : null);
  if (pts && pts.length) {
    const cs = pts.slice(0, 4);
    cctx.lineWidth = lw; cctx.strokeStyle = "#5ee1ff"; cctx.fillStyle = "rgba(94,225,255,.10)";
    if (calibrating || !map) { cctx.beginPath(); cs.forEach(([x, y], i) => i ? cctx.lineTo(x, y) : cctx.moveTo(x, y)); if (cs.length === 4) { cctx.closePath(); cctx.fill(); } cctx.stroke(); }
    pts.forEach(([x, y], i) => {
      cctx.beginPath(); cctx.arc(x, y, lw * 7, 0, 7); cctx.fillStyle = i < 4 ? "#5ee1ff" : "#ffb547"; cctx.fill();
      cctx.fillStyle = "#04121a"; cctx.font = `800 ${lw * 8}px system-ui`; cctx.textAlign = "center"; cctx.textBaseline = "middle"; cctx.fillText(i + 1, x, y + 1);
    });
  }
  if (map && !calibrating) {
    for (const b of balls) {
      const [sx, sy] = cmToRaw(b.x, b.y);
      cctx.beginPath(); cctx.arc(sx, sy, lw * 6, 0, 7); cctx.lineWidth = lw; cctx.strokeStyle = b.n === 0 ? "#fff" : "#ffb547"; cctx.stroke();
    }
  }
}

/* ---------------- drawing: top view ---------------- */
const M = 34, SC = 2;
const off = document.createElement("canvas"), octx = off.getContext("2d");
function sizeTop() {
  const w = (W || 600) + 2 * M, h = (H || 300) + 2 * M;
  topCv.width = w * SC; topCv.height = h * SC; off.width = W || 1; off.height = H || 1;
}
sizeTop();
function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim() || "#5ee1ff"; }
function drawBall(ctx, x, y, r, n, alpha = 1) {
  ctx.save(); ctx.globalAlpha = alpha;
  const base = n >= 9 && n <= 15 ? BALL[n - 8] : BALL[n] || "#999";
  const g = ctx.createRadialGradient(x - r * .35, y - r * .4, r * .1, x, y, r);
  if (n >= 9 && n <= 15) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = "#f5f3ea"; ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.clip(); ctx.fillStyle = base; ctx.fillRect(x - r, y - r * .55, 2 * r, r * 1.1); ctx.restore();
  } else { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = base; ctx.fill(); }
  g.addColorStop(0, "rgba(255,255,255,.55)"); g.addColorStop(.35, "rgba(255,255,255,0)"); g.addColorStop(1, "rgba(0,0,0,.35)");
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = g; ctx.fill();
  if (n > 0) {
    ctx.beginPath(); ctx.arc(x, y, r * .45, 0, 7); ctx.fillStyle = "#fff"; ctx.fill();
    ctx.fillStyle = "#000"; ctx.font = `800 ${r * .62}px system-ui`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(n, x, y + r * .04);
  }
  ctx.restore();
}
function drawPath(ctx, path, color, width = 3) {
  if (path.length < 2) return;
  ctx.save(); ctx.lineJoin = ctx.lineCap = "round";
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.shadowColor = color; ctx.shadowBlur = 8;
  ctx.beginPath(); path.forEach((p, i) => { const x = M + p[0] * ppc, y = M + p[1] * ppc; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
  ctx.shadowBlur = 0;
  const [a, b] = [path[path.length - 2], path[path.length - 1]];
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), ex = M + b[0] * ppc, ey = M + b[1] * ppc;
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(ex + Math.cos(ang) * 10, ey + Math.sin(ang) * 10);
  ctx.lineTo(ex + Math.cos(ang + 2.5) * 10, ey + Math.sin(ang + 2.5) * 10); ctx.lineTo(ex + Math.cos(ang - 2.5) * 10, ey + Math.sin(ang - 2.5) * 10); ctx.fill();
  const s = path[0]; ctx.beginPath(); ctx.arc(M + s[0] * ppc, M + s[1] * ppc, 5, 0, 7); ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
  ctx.restore();
}
let target = null, targetOk = false, placing = null;
function drawTop() {
  const w = W || 600, h = H || 300, ctx = tctx;
  ctx.setTransform(SC, 0, 0, SC, 0, 0);
  ctx.clearRect(0, 0, w + 2 * M, h + 2 * M);
  const rr = 18;
  ctx.fillStyle = "#4a2414"; roundRect(ctx, 0, 0, w + 2 * M, h + 2 * M, rr); ctx.fill();
  const wood = ctx.createLinearGradient(0, 0, 0, h + 2 * M); wood.addColorStop(0, "rgba(255,255,255,.08)"); wood.addColorStop(1, "rgba(0,0,0,.25)");
  ctx.fillStyle = wood; roundRect(ctx, 0, 0, w + 2 * M, h + 2 * M, rr); ctx.fill();
  if (map && C.topMode === "img" && !C.mask) { warpImg.data.set(warped); octx.putImageData(warpImg, 0, 0); ctx.drawImage(off, M, M, w, h); }
  else if (map && C.mask && maskImg) { octx.putImageData(maskImg, 0, 0); ctx.drawImage(off, M, M, w, h); }
  else { ctx.fillStyle = `rgb(${clothRGB.map(Math.round).join(",")})`; ctx.fillRect(M, M, w, h); }
  ctx.strokeStyle = "rgba(0,0,0,.35)"; ctx.lineWidth = 3; ctx.strokeRect(M - 1.5, M - 1.5, w + 3, h + 3);
  ctx.fillStyle = "#e8e2cc";
  for (let i = 1; i < 8; i++) { if (i === 4) continue; const x = M + w * i / 8; dot(ctx, x, M / 2, 2.2); dot(ctx, x, h + M * 1.5, 2.2); }
  for (let i = 1; i < 4; i++) { const y = M + h * i / 4; dot(ctx, M / 2, y, 2.2); dot(ctx, w + M * 1.5, y, 2.2); }
  ctx.fillStyle = "#050505";
  [[M, M], [M + w / 2, M - 4], [M + w, M], [M, M + h], [M + w / 2, M + h + 4], [M + w, M + h]].forEach(([x, y]) => dot(ctx, x, y, 12));
  ctx.strokeStyle = "rgba(255,255,255,.18)"; ctx.setLineDash([4, 6]); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(M + w / 4, M); ctx.lineTo(M + w / 4, M + h); ctx.stroke(); ctx.setLineDash([]);
  if (!map) {
    ctx.fillStyle = "rgba(255,255,255,.75)"; ctx.font = "600 16px system-ui"; ctx.textAlign = "center";
    ctx.fillText("Calibrează cele 4 colțuri ca să apară masa", M + w / 2, M + h / 2); return;
  }
  const r = BALL_D / 2 * ppc, acc = cssVar("--acc");
  if (target) {
    if (target.cueT) {                                   // zona-țintă pentru alb (drill)
      const [tx, ty] = target.cueT, tr = (target.tr || 15) * ppc;
      ctx.beginPath(); ctx.arc(M + tx * ppc, M + ty * ppc, tr, 0, 7); ctx.fillStyle = "rgba(61,220,132,.16)"; ctx.fill();
      ctx.setLineDash([6, 4]); ctx.lineWidth = 2; ctx.strokeStyle = "#3ddc84"; ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = "#3ddc84"; ctx.font = "700 11px system-ui"; ctx.textAlign = "center"; ctx.fillText("ALB", M + tx * ppc, M + ty * ppc + 4);
    }
    for (const t of target.balls) {
      const x = M + t[0] * ppc, y = M + t[1] * ppc;
      drawBall(ctx, x, y, r, t[2], .35);
      ctx.beginPath(); ctx.arc(x, y, r + 3, 0, 7); ctx.setLineDash([4, 3]); ctx.lineWidth = 2;
      ctx.strokeStyle = t.ok ? "#3ddc84" : "rgba(255,255,255,.8)"; ctx.stroke(); ctx.setLineDash([]);
    }
  }
  const shown = C.shots.find(s => s.id === lastShotShown);
  if (shown) drawPath(ctx, shown.path, acc);
  if (shot) drawPath(ctx, shot.path.map(p => [p.x, p.y]), "#ffb547");
  for (const b of balls) drawBall(ctx, M + b.x * ppc, M + b.y * ppc, r, b.n);
  if (placing) { ctx.fillStyle = "rgba(0,0,0,.55)"; ctx.fillRect(M, M + h / 2 - 16, w, 32); ctx.fillStyle = "#fff"; ctx.font = "700 14px system-ui"; ctx.textAlign = "center"; ctx.fillText("Atinge masa unde trebuie să se oprească albul", M + w / 2, M + h / 2 + 5); }
}
function dot(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

/* ---------------- poziții + drill-uri ---------------- */
const drill = { armed: false, count: 0 };
function matchTarget() {
  if (!target) return null;
  const used = new Set(); let ok = 0;
  for (const t of target.balls) {
    let best = null, bd = 1e9;
    balls.forEach((b, i) => { if (used.has(i)) return; const same = b.n === t[2] || (b.n % 8 === t[2] % 8 && t[2] !== 8 && t[2] !== 0); if (!same) return; const d = Math.hypot(b.x - t[0], b.y - t[1]); if (d < bd) { bd = d; best = i; } });
    t.ok = best !== null && bd <= 2.5; if (t.ok) { used.add(best); ok++; }
  }
  return ok;
}
function checkArm() {
  const all = target.balls.every(t => t.ok);
  if (all && !targetOk) {
    beep(880); setTimeout(() => beep(1318, .2), 160);
    drill.armed = true; drill.count = balls.filter(b => b.n !== 0).length;
    toast(target.cueT ? "✓ Poziția e gata – dă lovitura" : "✓ Poziția e așezată corect");
    if (inView) renderPositions();
  }
  targetOk = all;
}
function drillResult(rec) {
  const after = balls.filter(b => b.n !== 0).length, potted = Math.max(0, drill.count - after);
  const end = rec.path[rec.path.length - 1];
  const d = target.cueT ? Math.round(Math.hypot(end[0] - target.cueT[0], end[1] - target.cueT[1])) : null;
  const ok = potted > 0 && (d == null || d <= (target.tr || 15));
  (C.drills[target.id] ||= []).push({ t: Date.now(), p: potted, d, ok });
  C.drills[target.id] = C.drills[target.id].slice(-200); save();
  drill.armed = false;
  if (ok) { beep(1046); setTimeout(() => beep(1568, .25), 140); }
  toast(`${ok ? "✓ Reușit" : "✗ Ratat"} · ${potted ? potted + " bilă băgată" : "nicio bilă băgată"}${d != null ? ` · albul la ${d} cm de țintă` : ""}`);
  if (inView) renderPositions();
}
function drillStats(id) {
  const a = C.drills[id] || []; if (!a.length) return "";
  const ok = a.filter(x => x.ok).length, ds = a.filter(x => x.d != null).map(x => x.d), last = a.slice(-10), lok = last.filter(x => x.ok).length;
  return `🎯 ${ok}/${a.length} (${Math.round(ok * 100 / a.length)}%) · ultimele ${last.length}: ${lok}` + (ds.length ? ` · albul în medie la ${Math.round(ds.reduce((p, q) => p + q, 0) / ds.length)} cm` : "");
}
function status() {
  const el = $("#camStatus");
  if (!map) { el.innerHTML = "Calibrează colțurile ca să apară masa."; return; }
  const parts = [`<span><b>${balls.length}</b> bile</span>`];
  if (cue) parts.push(`<span>alb: <b>${cue.x.toFixed(0)}, ${cue.y.toFixed(0)}</b> cm</span>`);
  if (shot) parts.push(`<span style="color:#ffb547">● lovitură în curs</span>`);
  if (obstruction) parts.push(`<span>mână / tac pe masă</span>`);
  if (refSigLoaded) parts.push(`<span>față de masa goală</span>`);
  if (target) {
    const ok = matchTarget(), all = ok === target.balls.length;
    parts.push(`<span class="${all ? "ok" : ""}">poziție: <b>${ok}/${target.balls.length}</b> la locul lor${all ? " ✓" : ""}</span>`);
    if (drill.armed) parts.push(`<span class="ok">drill pregătit</span>`);
    checkArm();
  }
  el.innerHTML = parts.join("");
}
function ballDots(list) { return list.slice(0, 16).map(b => `<i style="background:${b[2] > 8 ? `linear-gradient(#f5f3ea 30%,${BALL[b[2] - 8]} 30% 70%,#f5f3ea 70%)` : BALL[b[2]] || "#999"}"></i>`).join(""); }
function renderPositions() {
  $("#posList").innerHTML = C.positions.length ? C.positions.map(p => `
    <div class="pos-item ${target && target.id === p.id ? "on" : ""}">
      <div class="dots">${ballDots(p.balls)}</div>
      <div><input value="${esc(p.name)}" data-rename="${p.id}"><small>${new Date(p.t).toLocaleDateString("ro-RO", { day: "2-digit", month: "short" })} · ${p.balls.length} bile${p.cueT ? ` · țintă alb ±${p.tr || 15} cm` : ""}</small>${drillStats(p.id) ? `<small class="drill-st">${drillStats(p.id)}</small>` : ""}</div>
      <button class="btn small go" data-target="${p.id}">${target && target.id === p.id ? "Activă" : "Așează"}</button>
      <button class="x" data-menu="${p.id}" aria-label="Opțiuni">⋯</button>
      <div class="pos-menu" ${openMenu === p.id ? "" : "hidden"}>
        <button class="btn small" data-cuet="${p.id}">🎯 ${p.cueT ? "Mută" : "Pune"} ținta albului</button>
        ${p.cueT ? `<span class="row gap">Toleranță <select data-tr="${p.id}">${[5, 10, 15, 20, 30].map(v => `<option ${v === (p.tr || 15) ? "selected" : ""}>${v}</option>`).join("")}</select> cm</span><button class="btn small" data-nocuet="${p.id}">Fără țintă</button>` : ""}
        ${(C.drills[p.id] || []).length ? `<button class="btn small" data-resetdrill="${p.id}">Resetează scorul</button>` : ""}
        <button class="btn small danger" data-delpos="${p.id}">Șterge poziția</button>
      </div>
    </div>`).join("") : `<div class="muted small">Așază bilele, apoi apasă „Salvează poziția”. Ca s-o refaci, apeși „Așează” și mutați bilele până ajung toate pe verde. Cu o țintă pentru alb (⋯) devine drill cu scor.</div>`;
  $("#btnClearTarget").hidden = !target;
}
let openMenu = null;
function renderShots() {
  $("#shotList").innerHTML = C.shots.length ? C.shots.slice(0, 15).map((s, i) => `
    <div class="pos-item ${lastShotShown === s.id ? "on" : ""}">
      <div class="dots"><i style="background:#f5f3ea"></i></div>
      <div><b style="padding-left:8px">Lovitura ${C.shots.length - i}</b><small>${new Date(s.t).toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit" })} · ${s.len} cm · ${s.rails} bande</small></div>
      ${replays.has(s.id) ? `<button class="btn small" data-replay="${s.id}" title="Reluare">🎬</button>` : ""}
      <button class="btn small go" data-shot="${s.id}">Arată</button>
      <button class="x" data-delshot="${s.id}" aria-label="Șterge">✕</button>
    </div>`).join("") : `<div class="muted small">Cu camera pornită și calibrată, fiecare lovitură se salvează singură când albul se oprește.</div>`;
}

/* ---------------- 5a. reluare: ultimele ~12 s în memorie (JPEG mici) ---------------- */
const rcv = document.createElement("canvas"), rctx = rcv.getContext("2d");
let rbuf = [], rBusy = false, rLast = 0;
const replays = new Map();          // id lovitură → cadre
function recordFrame() {
  const t = now();
  if (rBusy || t - rLast < 95 || !srcW) return;
  rLast = t; rBusy = true;
  const w = Math.min(640, srcW), h = Math.round(srcH * w / srcW);
  if (rcv.width !== w || rcv.height !== h) { rcv.width = w; rcv.height = h; }
  rctx.drawImage(srcCv, 0, 0, w, h);
  rcv.toBlob(b => { rBusy = false; if (!b) return; rbuf.push({ t, b }); while (rbuf.length && t - rbuf[0].t > 12000) rbuf.shift(); }, "image/jpeg", .6);
}
function keepReplay(id, from) {
  const fr = rbuf.filter(f => f.t >= from);
  if (fr.length < 3) return;
  replays.set(id, fr);
  while (replays.size > 6) replays.delete(replays.keys().next().value);
}
const player = { frames: null, i: 0, playing: false, speed: 1, timer: 0 };
function openReplay(frames, title) {
  if (!frames || frames.length < 2) { toast(C.replay ? "Nu am încă destule cadre" : "Pornește „Reluare” din Reglaje"); return; }
  player.frames = frames.slice(); player.i = 0;
  $("#replayCard").hidden = false; $("#replayTitle").textContent = title;
  const s = $("#replaySeek"); s.max = player.frames.length - 1; s.value = 0;
  $("#replayCard").scrollIntoView({ behavior: "smooth", block: "nearest" });
  playReplay(true);
}
async function showFrame(i) {
  const f = player.frames?.[i]; if (!f) return;
  const bmp = await createImageBitmap(f.b), cv = $("#replayCv");
  if (cv.width !== bmp.width) { cv.width = bmp.width; cv.height = bmp.height; }
  cv.getContext("2d").drawImage(bmp, 0, 0); bmp.close?.();
  $("#replaySeek").value = i;
  $("#replayTime").textContent = ((f.t - player.frames[0].t) / 1000).toFixed(1) + " s";
}
function playReplay(on) {
  clearTimeout(player.timer); player.playing = on;
  $("#btnReplayPlay").textContent = on ? "⏸" : "▶";
  if (!on) return;
  if (player.i >= player.frames.length - 1) player.i = 0;
  const step = async () => {
    if (!player.playing) return;
    await showFrame(player.i);
    const cur = player.frames[player.i], nxt = player.frames[player.i + 1];
    if (!nxt) { playReplay(false); return; }
    player.i++;
    player.timer = setTimeout(step, (nxt.t - cur.t) / player.speed);
  };
  step();
}

/* ---------------- profile de masă ---------------- */
const PROFILE_KEYS = ["corners", "mids", "k1", "table", "sens", "ballK", "deviceId", "zoom", "ev", "res"];
function renderProfiles() {
  const s = $("#camProfile");
  s.innerHTML = `<option value="">— fără profil —</option>` + C.profiles.map(p => `<option value="${p.id}" ${p.id === C.profileId ? "selected" : ""}>${esc(p.name)}</option>`).join("");
  $("#btnProfileDel").hidden = !C.profileId;
}
function saveProfile() {
  if (!C.corners) { toast("Calibrează întâi masa"); return; }
  const cur = C.profiles.find(p => p.id === C.profileId);
  const name = prompt("Numele profilului (ex. Acasă, Club X):", cur ? cur.name : "Acasă");
  if (!name) return;
  let p = C.profiles.find(x => x.name.toLowerCase() === name.trim().toLowerCase());
  if (!p) { p = { id: Date.now().toString(36), name: name.trim() }; C.profiles.push(p); }
  for (const k of PROFILE_KEYS) p[k] = structuredClone(C[k]);
  C.profileId = p.id; save(); renderProfiles(); toast("💾 Profil salvat: " + p.name);
}
function useProfile(id) {
  C.profileId = id; const p = C.profiles.find(x => x.id === id);
  if (p) {
    const devChanged = p.deviceId !== C.deviceId || p.res !== C.res;
    for (const k of PROFILE_KEYS) if (k in p) C[k] = structuredClone(p[k]);
    save(); syncControls(); buildMap(); resetTracks();
    if (active && devChanged) startCamera(); else { setupZoom(); setupEv(); if (!active) processFrame(); }
    toast("Profil: " + p.name);
  } else save();
  renderProfiles();
}

/* ---------------- events ---------------- */
function hint() {
  const h = $("#camHint");
  $("#btnCalibDone").hidden = !(calibrating && calibrating.length >= 4);
  if (calibrating) h.innerHTML = calibrating.length < 4
    ? `<b>Calibrare:</b> atinge colțul ${calibrating.length + 1} din 4 al suprafeței de joc, mergând pe contur (în sensul acelor sau invers).`
    : `<b>Corecția ultra-wide (opțional):</b> atinge mijlocul ${calibrating.length === 4 ? "unui buzunar de la mijloc" : "celuilalt buzunar de la mijloc"} – pe linia mantinelei. Sau apasă <b>Gata</b>.`;
  else if (!C.corners && (active || photoLoaded)) h.innerHTML = `Apasă <b>🪄 Auto</b> sau <b>Calibrează colțurile</b> și atinge cele 4 colțuri ale postavului.`;
  else if (C.corners) h.textContent = "Trage de cercurile 1–6 ca să reglezi fin. Liniile albastre trebuie să cadă exact pe mantinele.";
  else h.textContent = "Pune telefonul deasupra mesei, cu ultra-wide (0.6×), ca să se vadă toată masa.";
}
function segSet(sel, v) { $$(sel + " button").forEach(b => b.classList.toggle("on", b.dataset.v === String(v))); }
function setSrc(v) {
  C.src = v; save(); segSet("#camSrc", v);
  $("#btnCamStart").hidden = v !== "video"; $("#lblPhoto").hidden = v !== "photo"; $("#camSel").hidden = v !== "video" || $("#camSel").options.length < 2;
  if (v === "photo") stopCamera();
}
function finishCalib() {
  if (!calibrating || calibrating.length < 4) return;
  C.corners = calibrating.slice(0, 4).map(([a, b]) => [a / srcW, b / srcH]);
  C.mids = calibrating.length >= 6 ? calibrating.slice(4, 6).map(([a, b]) => [a / srcW, b / srcH]) : null;
  calibrating = null;
  let msg = "✓ Calibrat";
  if (C.mids) { const r = fitK1(); if (r) msg += ` · corecție ultra-wide ${r.k.toFixed(3)} (eroare ${r.err.toFixed(1)} cm)`; }
  save(); buildMap(); syncControls(); cue = null; shot = null; resetTracks(); toast(msg); processFrame(); hint();
}
function syncControls() {
  segSet("#topMode", C.topMode); segSet("#camTable", C.table);
  $("#camSens").value = C.sens; $("#sensVal").textContent = C.sens;
  $("#camBall").value = C.ballK; $("#ballVal").textContent = Math.round(C.ballK * 100) + "%";
  $("#camK1").value = C.k1; $("#k1Val").textContent = (+C.k1).toFixed(3);
  $("#camMask").checked = !!C.mask; $("#camTrack").checked = C.track; $("#camStab").checked = C.stab;
  $("#camSaver").checked = C.saver; $("#camAutoShot").checked = C.autoShot; $("#camReplay").checked = C.replay;
  $("#camRes").value = C.res; $("#camProc").value = String(C.proc);
}
$("#camSrc").addEventListener("click", e => { const b = e.target.closest("button"); if (b) setSrc(b.dataset.v); });
$("#btnCamStart").onclick = () => active ? stopCamera() : startCamera().then(hint);
$("#filePhoto").onchange = e => { const f = e.target.files[0]; if (f) loadPhoto(f); e.target.value = ""; setTimeout(hint, 300); };
$("#camSel").onchange = e => { C.deviceId = e.target.value; save(); startCamera(); };
$("#camZoom").oninput = e => { C.zoom = +e.target.value; save(); applyZoom(e.target.value); };
$("#camEv").oninput = e => { C.ev = +e.target.value; save(); $("#evVal").textContent = (C.ev > 0 ? "+" : "") + C.ev.toFixed(1); track?.applyConstraints({ advanced: [{ exposureCompensation: C.ev }] }).catch(() => {}); };
$("#btnLock").onclick = () => lockImage(!locked);
$("#camRes").onchange = e => { C.res = e.target.value; save(); if (active) startCamera(); };
$("#camProc").onchange = e => { C.proc = +e.target.value; save(); buildMap(); resetTracks(); if (!active) processFrame(); };
$("#btnCalib").onclick = () => {
  if (!srcW) { toast("Pornește camera sau alege o poză"); return; }
  calibrating = []; hint(); drawCam();
};
$("#btnCalibDone").onclick = finishCalib;
$("#btnAuto").onclick = () => {
  if (!srcW) { toast("Pornește camera sau alege o poză"); return; }
  calibrating = null;
  if (autoCorners()) { resetTracks(); processFrame(); toast("🪄 Colțuri găsite – verifică și trage de ele dacă e nevoie"); }
  else toast("Nu am găsit masa – calibrează manual");
  hint();
};
function cvPoint(e) { const r = camCv.getBoundingClientRect(); return [(e.clientX - r.left) * camCv.width / r.width, (e.clientY - r.top) * camCv.height / r.height]; }
camCv.addEventListener("pointerdown", e => {
  if (!srcW) return;
  const [x, y] = cvPoint(e);
  if (calibrating) {
    calibrating.push([x, y]);
    if (calibrating.length >= 6) finishCalib(); else { drawCam(); hint(); }
    return;
  }
  if (!C.corners) return;
  const tol = srcW * .045, all = [...C.corners, ...(C.mids || [])];
  drag = all.findIndex(([a, b]) => Math.hypot(a * srcW - x, b * srcH - y) < tol);
  if (drag >= 0) camCv.setPointerCapture(e.pointerId);
});
camCv.addEventListener("pointermove", e => {
  if (drag < 0) return;
  const [x, y] = cvPoint(e), p = [Math.max(0, Math.min(1, x / srcW)), Math.max(0, Math.min(1, y / srcH))];
  if (drag < 4) C.corners[drag] = p; else C.mids[drag - 4] = p;
  if (C.mids) fitK1();
  buildMap(); if (!active) processFrame();
});
camCv.addEventListener("pointerup", () => { if (drag >= 0) { drag = -1; save(); syncControls(); resetTracks(); if (!active) processFrame(); } });
topCv.addEventListener("pointerdown", e => {
  if (!placing || !map) return;
  const r = topCv.getBoundingClientRect();
  const x = ((e.clientX - r.left) * topCv.width / r.width / SC - M) / ppc, y = ((e.clientY - r.top) * topCv.height / r.height / SC - M) / ppc;
  const p = C.positions.find(q => q.id === placing); placing = null;
  if (!p) return;
  p.cueT = [Math.max(0, Math.min(Ld, +x.toFixed(1))), Math.max(0, Math.min(Sd, +y.toFixed(1)))]; p.tr ||= 15; save();
  if (target && target.id === p.id) { target.cueT = p.cueT; target.tr = p.tr; }
  toast("🎯 Ținta albului salvată"); renderPositions(); drawTop();
});
$("#topMode").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; C.topMode = b.dataset.v; save(); segSet("#topMode", C.topMode); drawTop(); });
$("#camTable").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; C.table = b.dataset.v; save(); segSet("#camTable", C.table); if (C.mids) fitK1(); syncControls(); buildMap(); resetTracks(); processFrame(); });
$("#camSens").oninput = e => { C.sens = +e.target.value; $("#sensVal").textContent = C.sens; save(); if (!active) processFrame(); };
$("#camBall").oninput = e => { C.ballK = +e.target.value; $("#ballVal").textContent = Math.round(C.ballK * 100) + "%"; save(); if (!active) processFrame(); };
$("#camK1").oninput = e => { C.k1 = +e.target.value; $("#k1Val").textContent = C.k1.toFixed(3); save(); buildMap(); resetTracks(); if (!active) processFrame(); };
$("#camMask").onchange = e => { C.mask = e.target.checked; save(); if (!active) processFrame(); };
$("#camTrack").onchange = e => { C.track = e.target.checked; save(); shot = null; };
$("#camStab").onchange = e => { C.stab = e.target.checked; save(); resetTracks(); };
$("#camSaver").onchange = e => { C.saver = e.target.checked; save(); };
$("#camAutoShot").onchange = e => { C.autoShot = e.target.checked; save(); if (C.autoShot) toast("Camera rămâne pornită și pe ecranul de scor"); };
$("#camReplay").onchange = e => { C.replay = e.target.checked; save(); if (!C.replay) rbuf = []; };
$("#btnRef").onclick = captureRef;
$("#btnRefClear").onclick = clearRef;
$("#camProfile").onchange = e => useProfile(e.target.value);
$("#btnProfileSave").onclick = saveProfile;
$("#btnProfileDel").onclick = () => {
  const p = C.profiles.find(x => x.id === C.profileId); if (!p || !confirm(`Ștergi profilul „${p.name}”?`)) return;
  C.profiles = C.profiles.filter(x => x.id !== p.id); C.profileId = ""; save(); renderProfiles();
};
$("#btnSavePos").onclick = () => {
  if (!map || !balls.length) { toast("Nicio bilă detectată"); return; }
  const p = { id: Date.now().toString(36), t: Date.now(), name: `Poziția ${C.positions.length + 1}`, balls: balls.map(b => [b.x, b.y, b.n]) };
  C.positions.unshift(p); save(); renderPositions(); toast(`💾 Salvat: ${p.balls.length} bile`);
};
$("#btnClearTarget").onclick = () => { target = null; drill.armed = false; renderPositions(); drawTop(); status(); };
$("#btnClearShots").onclick = () => { C.shots = []; lastShotShown = null; save(); renderShots(); drawTop(); };
$("#posList").addEventListener("click", e => {
  const g = k => e.target.closest(`[data-${k}]`)?.dataset[k];
  let id;
  if ((id = g("target"))) {
    const p = C.positions.find(p => p.id === id);
    target = target && target.id === p.id ? null : { ...p, balls: p.balls.map(b => [...b]) }; targetOk = false; drill.armed = false;
    renderPositions(); drawTop(); status();
  } else if ((id = g("menu"))) { openMenu = openMenu === id ? null : id; renderPositions(); }
  else if ((id = g("cuet"))) {
    placing = id; openMenu = null; renderPositions(); drawTop();
    topCv.scrollIntoView({ behavior: "smooth", block: "center" }); toast("Atinge pe masa de sus locul pentru alb");
  } else if ((id = g("nocuet"))) { const p = C.positions.find(p => p.id === id); delete p.cueT; if (target?.id === id) delete target.cueT; save(); renderPositions(); drawTop(); }
  else if ((id = g("resetdrill"))) { if (confirm("Ștergi scorul acestui drill?")) { delete C.drills[id]; save(); renderPositions(); } }
  else if ((id = g("delpos"))) { if (!confirm("Ștergi poziția?")) return; C.positions = C.positions.filter(p => p.id !== id); delete C.drills[id]; if (target && target.id === id) target = null; save(); renderPositions(); drawTop(); }
});
$("#posList").addEventListener("change", e => {
  const i = e.target.closest("[data-rename]"); if (i) { const p = C.positions.find(p => p.id === i.dataset.rename); if (p) { p.name = i.value.trim() || p.name; save(); } }
  const t = e.target.closest("[data-tr]"); if (t) { const p = C.positions.find(p => p.id === t.dataset.tr); p.tr = +t.value; if (target?.id === p.id) target.tr = p.tr; save(); renderPositions(); drawTop(); }
});
$("#shotList").addEventListener("click", e => {
  const s = e.target.closest("[data-shot]"), d = e.target.closest("[data-delshot]"), r = e.target.closest("[data-replay]");
  if (r) openReplay(replays.get(r.dataset.replay), "Reluare lovitură");
  if (s) { lastShotShown = lastShotShown === s.dataset.shot ? null : s.dataset.shot; renderShots(); drawTop(); }
  if (d) { C.shots = C.shots.filter(x => x.id !== d.dataset.delshot); save(); renderShots(); drawTop(); }
});
$("#btnReplayLast").onclick = () => openReplay(rbuf.slice(-100), "Ultimele 10 secunde");
$("#btnReplayPlay").onclick = () => player.frames && playReplay(!player.playing);
$("#btnReplayClose").onclick = () => { playReplay(false); $("#replayCard").hidden = true; player.frames = null; };
$("#replaySpeed").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; player.speed = +b.dataset.v; segSet("#replaySpeed", b.dataset.v); });
$("#replaySeek").oninput = e => { playReplay(false); player.i = +e.target.value; showFrame(player.i); };

/* ---------------- hooks ---------------- */
window.FLVCam = {
  enter() {
    inView = true;
    setSrc(C.src); syncControls(); renderProfiles();
    renderPositions(); renderShots(); hint(); drawTop(); status(); updateLockBtn(); updateRefUI(!!refSigLoaded);
    $("#bgBadge").hidden = true;
    if (active) drawCam();
  },
  leave() {
    inView = false; calibrating = null; placing = null; playReplay(false);
    if (active && C.autoShot && map) { $("#bgBadge").hidden = false; return; }   // rămâne pornită pentru shot clock automat
    stopCamera();
  },
  get running() { return active; },
  _test: {
    load: loadPhoto, live: false,
    step() { processFrame(true); return { shot, shots: C.shots.length }; },
    setCorners(c, mids) { C.corners = c; C.mids = mids || null; if (mids) fitK1(); save(); buildMap(); processFrame(); return C.k1; },
    setK1(k) { C.k1 = k; buildMap(); processFrame(); },
    auto: autoCorners, ref: captureRef, reset: resetTracks,
    get balls() { return balls; }, get raw() { return raw; }, get cloth() { return clothRGB; }, get C() { return C; }, get refOn() { return !!refSigLoaded; }
  }
};
})();
