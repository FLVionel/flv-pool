/* ================= FLV Pool Score – camera.js (Faza 2, beta) =================
   Camera telefonului deasupra mesei → calibrare 4 colțuri → vedere de sus (omografie)
   → detecția bilelor (diferență față de postav + componente conexe + culoare)
   → poziții salvate (cu verificare „la locul lor”) → traseul albului după lovitură.
   Totul rulează în telefon, fără server. Date: localStorage "flvpool.cam.v1".
============================================================================== */
(() => {
"use strict";
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const KEY = "flvpool.cam.v1";
const TABLES = { "9ft": [254, 127], "8pro": [234, 117], "8ft": [224, 112], "7ft": [198, 99] };
const BALL_D = 5.715;                       // cm
const WARP_W = 600;                         // px pe lungimea mesei în vederea de sus
const BALL = {                              // culori standard pentru desen
  0: "#f5f3ea", 1: "#f6c90e", 2: "#1f4fd1", 3: "#d62828", 4: "#6a2c91", 5: "#f77f00", 6: "#138a36", 7: "#7a1f1f", 8: "#111111"
};
const NAME = { 0: "alb", 1: "galben", 2: "albastru", 3: "roșu", 4: "mov", 5: "portocaliu", 6: "verde", 7: "vișiniu", 8: "negru" };

/* ---------------- state ---------------- */
let C;
function load() {
  try { C = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { C = {}; }
  C = Object.assign({ corners: null, table: "9ft", sens: 55, topMode: "img", src: "video", deviceId: "", zoom: null, track: true, positions: [], shots: [] }, C);
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(C)); } catch {} }
load();

const toast = msg => { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), 2200); };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function beep(f = 1046, d = .15) { try { const a = beep.a || (beep.a = new AudioContext()), o = a.createOscillator(), g = a.createGain(); o.frequency.value = f; g.gain.setValueAtTime(.3, a.currentTime); g.gain.exponentialRampToValueAtTime(.001, a.currentTime + d); o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + d); } catch {} }

/* ---------------- source ---------------- */
const video = document.createElement("video"); video.playsInline = true; video.muted = true;
const srcCv = document.createElement("canvas"), sctx = srcCv.getContext("2d", { willReadFrequently: true });
let srcW = 0, srcH = 0, stream = null, track = null, active = false, photoLoaded = false;
const camCv = $("#camCv"), cctx = camCv.getContext("2d");
const topCv = $("#topCv"), tctx = topCv.getContext("2d");

function setSourceSize(w, h) {
  const k = Math.min(1, 1280 / Math.max(w, h));
  const nw = Math.round(w * k), nh = Math.round(h * k);
  if (nw !== srcW || nh !== srcH) { srcW = srcCv.width = camCv.width = nw; srcH = srcCv.height = camCv.height = nh; buildMap(); }
}

async function startCamera() {
  stopCamera();
  if (!navigator.mediaDevices?.getUserMedia) { toast("Camera nu e disponibilă în acest browser"); return; }
  const base = { width: { ideal: 1920 }, height: { ideal: 1080 } };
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
  setupZoom();
  try { if ("wakeLock" in navigator) wake = await navigator.wakeLock.request("screen"); } catch {}
  $("#btnCamStart").textContent = "Oprește camera";
  $("#camEmpty").hidden = true;
  active = true; loop();
}
let wake = null;
function stopCamera() {
  active = false; cancelAnimationFrame(raf);
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null; track = null;
  try { wake && wake.release(); } catch {} wake = null;
  $("#btnCamStart").textContent = "Pornește camera";
  $("#zoomWrap").hidden = true;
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

function loadPhoto(file) {
  const img = new Image();
  img.onload = () => {
    setSourceSize(img.naturalWidth, img.naturalHeight);
    sctx.drawImage(img, 0, 0, srcW, srcH);
    photoLoaded = true; $("#camEmpty").hidden = true;
    URL.revokeObjectURL(img.src); processFrame(!!window.FLVCam?._test.live);
  };
  img.src = URL.createObjectURL(file);
}

/* ---------------- homography ---------------- */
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

let map = null, W = 0, H = 0, ppc = 1, Ld = 254, Sd = 127, Hd2s = null, warped = null, warpImg = null;
function orderCorners(c) {
  const P = c.map(([x, y]) => [x * srcW, y * srcH]);
  let idx = [0, 1, 2, 3];
  // sens orar pe ecran (altfel vederea de sus ar ieși în oglindă)
  let area = 0; for (let i = 0; i < 4; i++) { const [x1, y1] = P[i], [x2, y2] = P[(i + 1) % 4]; area += x1 * y2 - x2 * y1; }
  if (area < 0) idx = [0, 3, 2, 1];
  const len = (i, j) => Math.hypot(P[idx[j]][0] - P[idx[i]][0], P[idx[j]][1] - P[idx[i]][1]);
  if (len(0, 1) + len(2, 3) < len(1, 2) + len(3, 0)) idx = [idx[1], idx[2], idx[3], idx[0]];   // prima latură = latura lungă
  if (P[idx[0]][1] + P[idx[1]][1] > P[idx[2]][1] + P[idx[3]][1]) idx = [idx[2], idx[3], idx[0], idx[1]]; // latura lungă de sus
  return idx.map(i => c[i]);
}
function buildMap() {
  map = null;
  if (!C.corners || !srcW) return;
  [Ld, Sd] = TABLES[C.table] || TABLES["9ft"];
  W = WARP_W; ppc = W / Ld; H = Math.round(Sd * ppc);
  const src = orderCorners(C.corners).map(([x, y]) => [x * srcW, y * srcH]);
  Hd2s = solveH([[0, 0], [W, 0], [W, H], [0, H]], src);
  map = new Int32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let [sx, sy] = hApply(Hd2s, x + .5, y + .5);
    sx = Math.floor(sx); sy = Math.floor(sy);
    map[y * W + x] = (sx < 0 || sy < 0 || sx >= srcW || sy >= srcH) ? -1 : (sy * srcW + sx) * 4;
  }
  warped = new Uint8ClampedArray(W * H * 4);
  warpImg = new ImageData(W, H);
  sizeTop();
}

/* ---------------- detection ---------------- */
let clothRGB = [40, 120, 200], maskImg = null;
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
function classify(px, idxs) {
  let white = 0, colored = 0, dark = 0, tot = 0;
  const bins = {};
  for (const i of idxs) {
    const [h, s, v] = rgb2hsv(px[i], px[i + 1], px[i + 2]);
    if (v > .68 && s < .28) { white++; continue; }
    colored++;
    if (v < .25 || s < .2) { dark++; continue; }
    const k = hueBin(h, v); bins[k] = (bins[k] || 0) + 1; tot++;
  }
  const n = idxs.length, wf = white / n;
  if (wf > .62 || !colored) return { n: 0, stripe: false, wf };
  const stripe = wf > .2;
  if (dark > colored * .5 || tot < colored * .2) return { n: 8, stripe: false, wf };
  let base = 0, best = 0;
  for (const k in bins) if (bins[k] > best) { best = bins[k]; base = +k; }
  return { n: base + (stripe ? 8 : 0), stripe, wf };
}
function detect(px) {
  const R = BALL_D / 2 * ppc, D = 2 * R, A = Math.PI * R * R;
  // 1) postavul: mediana pe blocuri (rezistă la bile, umbre ușoare și lumină neuniformă)
  const BS = Math.max(16, Math.round(D * 2.6)), bx = Math.ceil(W / BS), by = Math.ceil(H / BS);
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
  // 2) masca: pixeli diferiți de postav
  const T = 110 - C.sens, T2 = T * T, mask = new Uint8Array(W * H), edge = 2;
  for (let y = edge; y < H - edge; y++) {
    const fy = Math.min(by - 1, Math.max(0, (y + .5) / BS - .5)), j0 = Math.floor(fy), j1 = Math.min(by - 1, j0 + 1), wy = fy - j0;
    for (let x = edge; x < W - edge; x++) {
      const fx = Math.min(bx - 1, Math.max(0, (x + .5) / BS - .5)), i0 = Math.floor(fx), i1 = Math.min(bx - 1, i0 + 1), wx = fx - i0;
      const k = (y * W + x) * 4; let d2 = 0;
      for (let c = 0; c < 3; c++) {
        const b0 = bg[(j0 * bx + i0) * 3 + c] * (1 - wx) + bg[(j0 * bx + i1) * 3 + c] * wx;
        const b1 = bg[(j1 * bx + i0) * 3 + c] * (1 - wx) + bg[(j1 * bx + i1) * 3 + c] * wx;
        const dv = px[k + c] - (b0 * (1 - wy) + b1 * wy); d2 += dv * dv;
      }
      if (d2 > T2) mask[y * W + x] = 1;
    }
  }
  if (C.mask) { maskImg = new ImageData(W, H); for (let i = 0; i < W * H; i++) { const v = mask[i] ? 255 : 0; maskImg.data[i * 4] = v; maskImg.data[i * 4 + 1] = v; maskImg.data[i * 4 + 2] = v; maskImg.data[i * 4 + 3] = 255; } }
  // 3) componente conexe
  const seen = new Uint8Array(W * H), stack = new Int32Array(W * H), comps = [];
  let obstruction = false;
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
    if (cnt > A * 9) { obstruction = true; continue; }
    const mx = sx / cnt, my = sy / cnt, vxx = sxx / cnt - mx * mx, vyy = syy / cnt - my * my, vxy = sxy / cnt - mx * my;
    const tr = vxx + vyy, det = vxx * vyy - vxy * vxy, disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
    const elong = Math.sqrt((tr / 2 + disc) / Math.max(1e-6, tr / 2 - disc));
    comps.push({ pts, cnt, bw: x1 - x0 + 1, bh: y1 - y0 + 1, elong });
  }
  // aria reală a unei bile în imagine (umbră, blur, perspectivă) = mediana componentelor rotunde
  const round1 = comps.filter(c => c.elong < 1.5 && c.cnt > A * .5 && c.cnt < A * 3.5).map(c => c.cnt).sort((a, b) => a - b);
  const Aref = round1.length >= 2 ? round1[round1.length >> 1] : A * 1.3, Dref = 2 * Math.sqrt(Aref / Math.PI);
  const balls = [];
  for (const c of comps) {
    const k = Math.max(1, Math.round(c.cnt / Aref));
    if (k > 4) { obstruction = true; continue; }
    if (k === 1) {
      if (c.elong > 1.7 || c.bw > Dref * 1.8 || c.bh > Dref * 1.8 || c.bw < Dref * .45 || c.bh < Dref * .45) continue;
      balls.push(makeBall(px, c.pts, mask));
    } else {
      if (c.elong > [0, 0, 3.0, 4.0, 4.0][k]) { obstruction = true; continue; }   // tac / formă alungită
      for (const g of kmeans(c.pts, k)) if (g.length > Aref * .35) balls.push(makeBall(px, g, mask));
    }
  }
  // gurile buzunarelor (negre) nu sunt bile
  const pockets = [[0, 0, 4.6], [Ld, 0, 4.6], [0, Sd, 4.6], [Ld, Sd, 4.6], [Ld / 2, -1, 4.2], [Ld / 2, Sd + 1, 4.2]];
  const real = balls.filter(b => !pockets.some(([x, y, r]) => Math.hypot(b.x - x, b.y - y) < r));
  return { balls: real, obstruction };
}
function kmeans(pts, k) {
  const xs = pts.map(p => p % W), ys = pts.map(p => (p / W) | 0);
  let cx = [], cy = [];
  const n = pts.length;
  for (let i = 0; i < k; i++) { const j = Math.floor((i + .5) * n / k); cx.push(xs[j]); cy.push(ys[j]); }
  let lab = new Uint8Array(n);
  for (let it = 0; it < 8; it++) {
    for (let i = 0; i < n; i++) { let b = 0, bd = 1e9; for (let c = 0; c < k; c++) { const d = (xs[i] - cx[c]) ** 2 + (ys[i] - cy[c]) ** 2; if (d < bd) { bd = d; b = c; } } lab[i] = b; }
    const sx = new Float64Array(k), sy = new Float64Array(k), sn = new Float64Array(k);
    for (let i = 0; i < n; i++) { sx[lab[i]] += xs[i]; sy[lab[i]] += ys[i]; sn[lab[i]]++; }
    for (let c = 0; c < k; c++) if (sn[c]) { cx[c] = sx[c] / sn[c]; cy[c] = sy[c] / sn[c]; }
  }
  const groups = Array.from({ length: k }, () => []);
  for (let i = 0; i < n; i++) groups[lab[i]].push(pts[i]);
  return groups;
}
function makeBall(px, pts, mask) {
  let sx = 0, sy = 0;
  for (const p of pts) { sx += p % W; sy += (p / W) | 0; }
  // culoarea doar din interiorul bilei (marginea e amestecată cu postavul / umbra)
  const cx = sx / pts.length, cy = sy / pts.length, r2 = pts.length / Math.PI * .55;
  let inner = pts.filter(p => { const dx = p % W - cx, dy = ((p / W) | 0) - cy; return dx * dx + dy * dy < r2; });
  if (inner.length < 12) inner = pts;
  const cl = classify(px, inner.map(p => p * 4));
  return { x: +(((sx / pts.length) + .5) / ppc).toFixed(1), y: +(((sy / pts.length) + .5) / ppc).toFixed(1), n: cl.n, stripe: cl.stripe, wf: cl.wf };
}

/* ---------------- tracking alb + lovituri ---------------- */
let balls = [], obstruction = false, cue = null, shot = null, lastShotShown = null;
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
function trackCue() {
  const c = pickCue(balls);
  if (!C.track) { cue = c || cue; return; }
  if (c) {
    if (!shot) {
      if (cue && dist(c, cue) > 1.5 && dist(c, cue) < 160) shot = { t: Date.now(), start: { x: cue.x, y: cue.y }, path: [{ x: cue.x, y: cue.y }, { x: c.x, y: c.y }], still: 0, lost: 0 };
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
      len: Math.round(len), rails: railHits(p), balls: balls.map(b => [b.x, b.y, b.n]) };
    C.shots.unshift(rec); C.shots = C.shots.slice(0, 40); save();
    lastShotShown = rec.id; renderShots();
    toast(`Lovitură salvată · albul: ${rec.len} cm, ${rec.rails} bande`);
  }
  shot = null;
}

/* ---------------- frame loop ---------------- */
let raf, lastT = 0, fps = 0, frames = 0, fpsT = 0;
function loop(t = 0) {
  if (!active) return;
  raf = requestAnimationFrame(loop);
  if (t - lastT < 90) return;                // ~10 fps e suficient și cruță bateria
  lastT = t;
  if (video.readyState < 2 || !video.videoWidth) return;
  setSourceSize(video.videoWidth, video.videoHeight);
  sctx.drawImage(video, 0, 0, srcW, srcH);
  processFrame(true);
  frames++; if (t - fpsT > 1000) { fps = frames; frames = 0; fpsT = t; $("#camFps").textContent = fps + " fps"; }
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
    const r = detect(warped); balls = r.balls; obstruction = r.obstruction;
    if (live) trackCue(); else cue = pickCue(balls);
  }
  drawCam(); drawTop(); status();
}

/* ---------------- drawing: camera ---------------- */
let calibrating = null, drag = -1;
function drawCam() {
  if (!srcW) return;
  cctx.drawImage(srcCv, 0, 0);
  const pts = calibrating || (C.corners ? C.corners.map(([x, y]) => [x * srcW, y * srcH]) : null);
  const lw = Math.max(2, srcW / 400);
  if (pts && pts.length) {
    cctx.lineWidth = lw; cctx.strokeStyle = "#5ee1ff"; cctx.fillStyle = "rgba(94,225,255,.10)";
    cctx.beginPath(); pts.forEach(([x, y], i) => i ? cctx.lineTo(x, y) : cctx.moveTo(x, y));
    if (pts.length === 4) { cctx.closePath(); cctx.fill(); } cctx.stroke();
    pts.forEach(([x, y], i) => {
      cctx.beginPath(); cctx.arc(x, y, lw * 7, 0, 7); cctx.fillStyle = "#5ee1ff"; cctx.fill();
      cctx.fillStyle = "#04121a"; cctx.font = `800 ${lw * 8}px system-ui`; cctx.textAlign = "center"; cctx.textBaseline = "middle"; cctx.fillText(i + 1, x, y + 1);
    });
  }
  if (map && !calibrating) {
    for (const b of balls) {
      const [sx, sy] = hApply(Hd2s, b.x * ppc, b.y * ppc);
      cctx.beginPath(); cctx.arc(sx, sy, lw * 6, 0, 7); cctx.lineWidth = lw; cctx.strokeStyle = b.n === 0 ? "#fff" : "#ffb547"; cctx.stroke();
    }
  }
}

/* ---------------- drawing: top view ---------------- */
const M = 34, SC = 2;      // margine (mantinele) și scală pentru claritate
const off = document.createElement("canvas"), octx = off.getContext("2d");
function sizeTop() {
  const w = (W || WARP_W) + 2 * M, h = (H || WARP_W / 2) + 2 * M;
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
let target = null, targetOk = false;
function drawTop() {
  const w = W || WARP_W, h = H || WARP_W / 2, ctx = tctx;
  ctx.setTransform(SC, 0, 0, SC, 0, 0);
  ctx.clearRect(0, 0, w + 2 * M, h + 2 * M);
  // mantinele
  const rr = 18;
  ctx.fillStyle = "#4a2414"; roundRect(ctx, 0, 0, w + 2 * M, h + 2 * M, rr); ctx.fill();
  const wood = ctx.createLinearGradient(0, 0, 0, h + 2 * M); wood.addColorStop(0, "rgba(255,255,255,.08)"); wood.addColorStop(1, "rgba(0,0,0,.25)");
  ctx.fillStyle = wood; roundRect(ctx, 0, 0, w + 2 * M, h + 2 * M, rr); ctx.fill();
  // postav
  if (map && C.topMode === "img" && !C.mask) { warpImg.data.set(warped); octx.putImageData(warpImg, 0, 0); ctx.drawImage(off, M, M, w, h); }
  else if (map && C.mask && maskImg) { octx.putImageData(maskImg, 0, 0); ctx.drawImage(off, M, M, w, h); }
  else { ctx.fillStyle = `rgb(${clothRGB.map(Math.round).join(",")})`; ctx.fillRect(M, M, w, h); }
  ctx.strokeStyle = "rgba(0,0,0,.35)"; ctx.lineWidth = 3; ctx.strokeRect(M - 1.5, M - 1.5, w + 3, h + 3);
  // diamante
  ctx.fillStyle = "#e8e2cc";
  for (let i = 1; i < 8; i++) { if (i === 4) continue; const x = M + w * i / 8; dot(ctx, x, M / 2, 2.2); dot(ctx, x, h + M * 1.5, 2.2); }
  for (let i = 1; i < 4; i++) { const y = M + h * i / 4; dot(ctx, M / 2, y, 2.2); dot(ctx, w + M * 1.5, y, 2.2); }
  // buzunare
  ctx.fillStyle = "#050505";
  [[M, M], [M + w / 2, M - 4], [M + w, M], [M, M + h], [M + w / 2, M + h + 4], [M + w, M + h]].forEach(([x, y]) => dot(ctx, x, y, 12));
  // linia de head string + spot
  ctx.strokeStyle = "rgba(255,255,255,.18)"; ctx.setLineDash([4, 6]); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(M + w / 4, M); ctx.lineTo(M + w / 4, M + h); ctx.stroke(); ctx.setLineDash([]);
  if (!map) {
    ctx.fillStyle = "rgba(255,255,255,.75)"; ctx.font = "600 16px system-ui"; ctx.textAlign = "center";
    ctx.fillText("Calibrează cele 4 colțuri ca să apară masa", M + w / 2, M + h / 2); return;
  }
  const r = BALL_D / 2 * ppc, acc = cssVar("--acc");
  // ținta (poziție salvată)
  if (target) {
    for (const t of target.balls) {
      const x = M + t[0] * ppc, y = M + t[1] * ppc;
      drawBall(ctx, x, y, r, t[2], .35);
      ctx.beginPath(); ctx.arc(x, y, r + 3, 0, 7); ctx.setLineDash([4, 3]); ctx.lineWidth = 2;
      ctx.strokeStyle = t.ok ? "#3ddc84" : "rgba(255,255,255,.8)"; ctx.stroke(); ctx.setLineDash([]);
    }
  }
  // traseu ultima lovitură + traseu live
  const shown = C.shots.find(s => s.id === lastShotShown);
  if (shown) drawPath(ctx, shown.path, acc);
  if (shot) drawPath(ctx, shot.path.map(p => [p.x, p.y]), "#ffb547");
  // bile
  for (const b of balls) drawBall(ctx, M + b.x * ppc, M + b.y * ppc, r, b.n);
}
function dot(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

/* ---------------- status + poziții ---------------- */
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
function status() {
  const el = $("#camStatus");
  if (!map) { el.innerHTML = "Calibrează colțurile ca să apară masa."; return; }
  const parts = [`<span><b>${balls.length}</b> bile</span>`];
  if (cue) parts.push(`<span>alb: <b>${cue.x.toFixed(0)}, ${cue.y.toFixed(0)}</b> cm</span>`);
  if (shot) parts.push(`<span style="color:#ffb547">● lovitură în curs</span>`);
  if (obstruction) parts.push(`<span>mână / tac pe masă</span>`);
  if (target) {
    const ok = matchTarget(), all = ok === target.balls.length;
    parts.push(`<span class="${all ? "ok" : ""}">poziție: <b>${ok}/${target.balls.length}</b> la locul lor${all ? " ✓" : ""}</span>`);
    if (all && !targetOk) { beep(880); setTimeout(() => beep(1318, .2), 160); toast("✓ Poziția e așezată corect"); }
    targetOk = all;
  }
  el.innerHTML = parts.join("");
}
function ballDots(list) { return list.slice(0, 16).map(b => `<i style="background:${b[2] > 8 ? `linear-gradient(#f5f3ea 30%,${BALL[b[2] - 8]} 30% 70%,#f5f3ea 70%)` : BALL[b[2]] || "#999"}"></i>`).join(""); }
function renderPositions() {
  $("#posList").innerHTML = C.positions.length ? C.positions.map(p => `
    <div class="pos-item ${target && target.id === p.id ? "on" : ""}">
      <div class="dots">${ballDots(p.balls)}</div>
      <div><input value="${esc(p.name)}" data-rename="${p.id}"><small>${new Date(p.t).toLocaleDateString("ro-RO", { day: "2-digit", month: "short" })} · ${p.balls.length} bile</small></div>
      <button class="btn small go" data-target="${p.id}">${target && target.id === p.id ? "Activă" : "Așează"}</button>
      <button class="x" data-delpos="${p.id}" aria-label="Șterge">✕</button>
    </div>`).join("") : `<div class="muted small">Așază bilele, apoi apasă „Salvează poziția”. Ca s-o refaci, apeși „Așează” și mutați bilele până ajung toate pe verde.</div>`;
  $("#btnClearTarget").hidden = !target;
}
function renderShots() {
  $("#shotList").innerHTML = C.shots.length ? C.shots.slice(0, 15).map((s, i) => `
    <div class="pos-item ${lastShotShown === s.id ? "on" : ""}">
      <div class="dots"><i style="background:#f5f3ea"></i></div>
      <div><b style="padding-left:8px">Lovitura ${C.shots.length - i}</b><small>${new Date(s.t).toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit" })} · ${s.len} cm · ${s.rails} bande</small></div>
      <button class="btn small go" data-shot="${s.id}">Arată</button>
      <button class="x" data-delshot="${s.id}" aria-label="Șterge">✕</button>
    </div>`).join("") : `<div class="muted small">Cu camera pornită și calibrată, fiecare lovitură se salvează singură când albul se oprește.</div>`;
}

/* ---------------- events ---------------- */
function hint() {
  const h = $("#camHint");
  if (calibrating) h.innerHTML = `<b>Calibrare:</b> atinge colțul ${calibrating.length + 1} din 4 al suprafeței de joc, mergând pe contur (în sensul acelor sau invers).`;
  else if (!C.corners && (active || photoLoaded)) h.innerHTML = `Apasă <b>Calibrează colțurile</b> și atinge cele 4 colțuri ale postavului.`;
  else if (C.corners) h.textContent = "Poți trage de cercurile 1–4 ca să reglezi fin colțurile.";
  else h.textContent = "Pune telefonul deasupra mesei, cu ultra-wide (0.6×), ca să se vadă toată masa.";
}
function segSet(sel, v) { $$(sel + " button").forEach(b => b.classList.toggle("on", b.dataset.v === String(v))); }
function setSrc(v) {
  C.src = v; save(); segSet("#camSrc", v);
  $("#btnCamStart").hidden = v !== "video"; $("#lblPhoto").hidden = v !== "photo"; $("#camSel").hidden = v !== "video" || $("#camSel").options.length < 2;
  if (v === "photo") stopCamera();
}
$("#camSrc").addEventListener("click", e => { const b = e.target.closest("button"); if (b) setSrc(b.dataset.v); });
$("#btnCamStart").onclick = () => active ? stopCamera() : startCamera().then(hint);
$("#filePhoto").onchange = e => { const f = e.target.files[0]; if (f) loadPhoto(f); e.target.value = ""; setTimeout(hint, 300); };
$("#camSel").onchange = e => { C.deviceId = e.target.value; save(); startCamera(); };
$("#camZoom").oninput = e => { C.zoom = +e.target.value; save(); applyZoom(e.target.value); };
$("#btnCalib").onclick = () => {
  if (!srcW) { toast("Pornește camera sau alege o poză"); return; }
  calibrating = []; hint(); drawCam();
};
function cvPoint(e) { const r = camCv.getBoundingClientRect(); return [(e.clientX - r.left) * camCv.width / r.width, (e.clientY - r.top) * camCv.height / r.height]; }
camCv.addEventListener("pointerdown", e => {
  if (!srcW) return;
  const [x, y] = cvPoint(e);
  if (calibrating) {
    calibrating.push([x, y]);
    if (calibrating.length === 4) {
      C.corners = calibrating.map(([a, b]) => [a / srcW, b / srcH]); calibrating = null; save(); buildMap();
      cue = null; shot = null; toast("✓ Calibrat"); processFrame();
    } else drawCam();
    hint(); return;
  }
  if (!C.corners) return;
  const tol = srcW * .045;
  drag = C.corners.findIndex(([a, b]) => Math.hypot(a * srcW - x, b * srcH - y) < tol);
  if (drag >= 0) camCv.setPointerCapture(e.pointerId);
});
camCv.addEventListener("pointermove", e => {
  if (drag < 0) return;
  const [x, y] = cvPoint(e);
  C.corners[drag] = [Math.max(0, Math.min(1, x / srcW)), Math.max(0, Math.min(1, y / srcH))];
  buildMap(); if (!active) processFrame();
});
camCv.addEventListener("pointerup", () => { if (drag >= 0) { drag = -1; save(); if (!active) processFrame(); } });
$("#topMode").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; C.topMode = b.dataset.v; save(); segSet("#topMode", C.topMode); drawTop(); });
$("#camTable").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; C.table = b.dataset.v; save(); segSet("#camTable", C.table); buildMap(); processFrame(); });
$("#camSens").oninput = e => { C.sens = +e.target.value; $("#sensVal").textContent = C.sens; save(); if (!active) processFrame(); };
$("#camMask").onchange = e => { C.mask = e.target.checked; save(); if (!active) processFrame(); };
$("#camTrack").onchange = e => { C.track = e.target.checked; save(); shot = null; };
$("#btnSavePos").onclick = () => {
  if (!map || !balls.length) { toast("Nicio bilă detectată"); return; }
  const p = { id: Date.now().toString(36), t: Date.now(), name: `Poziția ${C.positions.length + 1}`, balls: balls.map(b => [b.x, b.y, b.n]) };
  C.positions.unshift(p); save(); renderPositions(); toast(`💾 Salvat: ${p.balls.length} bile`);
};
$("#btnClearTarget").onclick = () => { target = null; renderPositions(); drawTop(); status(); };
$("#btnClearShots").onclick = () => { C.shots = []; lastShotShown = null; save(); renderShots(); drawTop(); };
$("#posList").addEventListener("click", e => {
  const t = e.target.closest("[data-target]"), d = e.target.closest("[data-delpos]");
  if (t) { const p = C.positions.find(p => p.id === t.dataset.target); target = target && target.id === p.id ? null : { ...p, balls: p.balls.map(b => [...b]) }; targetOk = false; renderPositions(); drawTop(); status(); }
  if (d) { C.positions = C.positions.filter(p => p.id !== d.dataset.delpos); if (target && target.id === d.dataset.delpos) target = null; save(); renderPositions(); drawTop(); }
});
$("#posList").addEventListener("change", e => { const i = e.target.closest("[data-rename]"); if (!i) return; const p = C.positions.find(p => p.id === i.dataset.rename); if (p) { p.name = i.value.trim() || p.name; save(); } });
$("#shotList").addEventListener("click", e => {
  const s = e.target.closest("[data-shot]"), d = e.target.closest("[data-delshot]");
  if (s) { lastShotShown = lastShotShown === s.dataset.shot ? null : s.dataset.shot; renderShots(); drawTop(); }
  if (d) { C.shots = C.shots.filter(x => x.id !== d.dataset.delshot); save(); renderShots(); drawTop(); }
});

/* ---------------- hooks ---------------- */
window.FLVCam = {
  enter() {
    setSrc(C.src); segSet("#topMode", C.topMode); segSet("#camTable", C.table);
    $("#camSens").value = C.sens; $("#sensVal").textContent = C.sens; $("#camMask").checked = !!C.mask; $("#camTrack").checked = C.track;
    renderPositions(); renderShots(); hint(); drawTop(); status();
  },
  leave() { stopCamera(); calibrating = null; },
  _test: { load: loadPhoto, step() { processFrame(true); return { shot, shots: C.shots.length }; }, setCorners(c) { C.corners = c; save(); buildMap(); processFrame(); }, get balls() { return balls; }, get cloth() { return clothRGB; } }
};
})();
