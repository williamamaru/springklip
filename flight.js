importScripts('spring.js?v=20261225110000');
// Finder springet i billederne og tæller saltoer. Regner i baggrunden, så siden ikke fryser imens.
const FL = { w: 480, h: 270, max: 210, near: 7, tries: 1500000 };
const median = (l) => { if (!l.length) return 0; const a = [...l].sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
function flPrep(G, T) { // baggrund og pletter, der bevæger sig
  const { w, h } = FL, N = w * h, n = G.length; if (n < 20) return null;
  const m = Math.min(25, n), S0 = Array.from({ length: m }, (_, i) => G[Math.floor((i * n) / m)]), bg = new Uint8Array(N * 3), a = new Uint8Array(m);
  for (let k = 0; k < N * 3; k++) { for (let i = 0; i < m; i++) { const q = S0[i][k]; let j = i; while (j > 0 && a[j - 1] > q) { a[j] = a[j - 1]; j--; } a[j] = q; } bg[k] = a[m >> 1]; }
  const by = T.map(() => []), B = [], st = [];
  for (let i = 0; i < n; i++) { // pletter, der ikke er baggrund
    const g = G[i], mk = new Uint8Array(N);
    for (let k = 0, j = 0; k < N; k++, j += 3) if (Math.abs(g[j] - bg[j]) + Math.abs(g[j + 1] - bg[j + 1]) + Math.abs(g[j + 2] - bg[j + 2]) > 70) mk[k] = 1;
    for (let k = 0; k < N; k++) {
      if (!mk[k]) continue;
      let c = 0, sx = 0, sy = 0; mk[k] = 0; st.push(k);
      while (st.length) { const q = st.pop(), x = q % w, y = (q / w) | 0; c++; sx += x; sy += y; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const u = x + dx, z = y + dy, o = z * w + u; if (u >= 0 && z >= 0 && u < w && z < h && mk[o]) { mk[o] = 0; st.push(o); } } }
      if (c >= 40 && c < 24000) { const b = { i, t: T[i], x: sx / c, y: sy / c, c }; B.push(b); by[i].push(b); }
    }
  }
  return { G, T, bg, by, B, n };
}
// Tyngdekraften er den samme overalt, så dens størrelse i billedet (A) fortæller, hvor stor gymnasten er: k = 1 som den 21/12 (A ca. 250).
// Først søges med grænserne fra den aften. Findes intet, søges der med andre afstande (wide), og så skal pletternes størrelse passe til A.
// all: en liste, der fyldes med de bedste baner på forskellige tidspunkter (spring.js prøver dem alle)
function flSearch(P, wide, tries = FL.tries, all = null) {
  if (!P) return null;
  const { T, bg, n } = P, { w } = FL, ok = wide ? () => true : (b) => b.c < 4000, by = P.by.map((l) => l.filter(ok)), B = P.B.filter(ok);
  if (B.length < 10) return null;
  // mulberry32: den gamle generator gentog sig selv hurtigt, så kun få baner blev prøvet
  let sd = 12345, best = null; const rnd = (z) => { sd = (sd + 0x6D2B79F5) | 0; let q = Math.imul(sd ^ (sd >>> 15), 1 | sd); q = (q + Math.imul(q ^ (q >>> 7), 61 | q)) ^ q; return Math.floor((((q ^ (q >>> 14)) >>> 0) / 4294967296) * z); };
  for (let it = 0; it < tries; it++) { // tre pletter giver en bane; tæl, hvor mange billeder der passer
    const p = B[rnd(B.length)], i2 = p.i + 5 + rnd(10), i3 = i2 + 5 + rnd(10);
    if (i3 >= n || !by[i2].length || !by[i3].length) continue;
    const q = by[i2][rnd(by[i2].length)], e = by[i3][rnd(by[i3].length)], v1 = (q.y - p.y) / (q.t - p.t), v2 = (e.y - q.y) / (e.t - q.t), A = (2 * (v2 - v1)) / (e.t - p.t);
    if (wide ? A < 90 || A > 1200 || (A >= 180 && A <= 450) : A < 180 || A > 450) continue;
    const k = wide ? A / 250 : 1, near = wide ? Math.max(5, FL.near * k * 0.7) : FL.near, fit = wide ? (b) => b.c > 85 * k * k && b.c < 1400 * k * k : () => true;
    if (!fit(p) || !fit(q) || !fit(e)) continue;
    const vx = (e.x - p.x) / (e.t - p.t); if (Math.abs(vx) < 12 * k || Math.abs(vx) > 320 * k || Math.abs(p.x + vx * (q.t - p.t) - q.x) > near) continue;
    const vy = v1 - (A / 2) * (q.t - p.t), fy = (t) => p.y + vy * (t - p.t) + (A / 2) * (t - p.t) ** 2;
    const hit = (i) => { const x = p.x + vx * (T[i] - p.t), y = fy(T[i]); return by[i].some((b) => Math.hypot(b.x - x, b.y - y) < near && fit(b)); };
    let lo = q.i, hi = q.i, ct = 0;
    for (let i = q.i, ms = 0; i >= 0 && ms < 3; i--) if (hit(i)) { lo = i; ct++; ms = 0; } else ms++;
    for (let i = q.i + 1, ms = 0; i < n && ms < 3; i++) if (hit(i)) { hi = i; ct++; ms = 0; } else ms++;
    const top = p.t - vy / A; if (top < T[lo] - 0.1 || top > T[hi] || ct < 15 || Math.max(fy(T[lo]), fy(T[hi])) - fy(top) < 40 * k) continue;
    const o = all && all.find((z) => Math.abs(z.top - top) < 0.3); if (best && ct <= best.ct && !(all && (!o || ct > o.ct))) continue;
    const c = { k, px: p.x, py: p.y, pt: p.t, vx, vy, A, lo, hi, bg, ct, top, a: T[lo], b: Math.max(T[hi], 2 * top - T[lo]), x: p.x + vx * (T[hi] - p.t) };
    if (!best || ct > best.ct) best = c;
    if (all && (!o || ct > o.ct)) { if (o) all.splice(all.indexOf(o), 1); all.push(c); }
  }
  // rettelserne er fundet på fem spring fra 21/12: banen passer lidt for tidligt ved afsættet og lidt for længe ved landingen
  return best && { a: best.a + 0.08, b: best.x < 27 || best.x > w - 27 ? null : best.b - 0.03, raw: best };
}
// den aftens grænser vinder, medmindre en anden afstand passer på klart flere billeder (ellers kan den nøjes med en bid af et stort spring)
function flBoth(P) { const a = flSearch(P, false), b = flSearch(P, true); return !a ? [b] : !b ? [a] : b.raw.ct >= a.raw.ct + 4 ? [b, a] : [a, b]; }
function flFind(G, T) { return flBoth(flPrep(G, T))[0]; }
// Tæl saltoer: kroppens længdeakse i hvert billede (kun en vinkel, ingen genkendelse af personen), og find den omdrejningsfart, der passer bedst.
// Prøvet 22/12 på fem trampetspring med facit: 2, 3, 2, 2, 2 (alle rigtige). Et sjette blev fundet, men ikke talt. Folk, der går, drejer ikke rundt.
function flSpin(G, T, b) {
  const { w, h } = FL, k2 = Math.max(0.4, b.k || 1), R = 32 * k2, out = [];
  for (let i = b.lo; i <= b.hi; i++) {
    const dt = T[i] - b.pt, cx = b.px + b.vx * dt, cy = b.py + b.vy * dt + (b.A / 2) * dt * dt, g = G[i], px = []; let sx = 0, sy = 0;
    for (let y = Math.max(0, Math.floor(cy - R)); y < Math.min(h, cy + R); y++) for (let x = Math.max(0, Math.floor(cx - R)); x < Math.min(w, cx + R); x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 > R * R) continue;
      const j = (y * w + x) * 3; if (Math.abs(g[j] - b.bg[j]) + Math.abs(g[j + 1] - b.bg[j + 1]) + Math.abs(g[j + 2] - b.bg[j + 2]) > 60) { px.push(x, y); sx += x; sy += y; }
    }
    const c = px.length / 2; if (c < 40 * Math.max(0.6, k2 * k2)) continue;
    sx /= c; sy /= c; let xx = 0, yy = 0, xy = 0;
    for (let k = 0; k < px.length; k += 2) { const dx = px[k] - sx, dy = px[k + 1] - sy; xx += dx * dx; yy += dy * dy; xy += dx * dy; }
    out.push({ t: T[i], th: 0.5 * Math.atan2(2 * xy, xx - yy), e: Math.hypot(xx - yy, 2 * xy) / (xx + yy || 1) });
  }
  if (out.length < 10) return null;
  // længde i forhold til bredde midt i springet: strakt 4,1-4,7 og samlet 2,1 på fem spring med facit (kun ét af dem samlet)
  const T0 = T[b.lo], D0 = T[b.hi] - T0, el = out.filter((o) => o.t > T0 + 0.2 * D0 && o.t < T0 + 0.75 * D0).map((o) => Math.sqrt((1 + o.e) / Math.max(0.01, 1 - o.e))), form = median(el);
  const fit = [];
  for (let v = -4; v <= 4; v += 0.02) { if (Math.abs(v) < 0.4) continue; let re = 0, im = 0, ww = 0; for (const o of out) { const q = 2 * (o.th - 2 * Math.PI * v * o.t); re += o.e * Math.cos(q); im += o.e * Math.sin(q); ww += o.e; } fit.push([v, Math.hypot(re, im) / (ww || 1)]); }
  fit.sort((x, y) => y[1] - x[1]);
  const [v, q] = fit[0], alt = fit.find((x) => Math.abs(x[0] - v) > 0.6)[1];
  return { v: Math.abs(v), q, alt, form };
}
// e: 1 = spring fundet, 2 = tjek klippet (intet spring fundet, eller banen drejer ikke). n: saltoer, 0 = ved det ikke
function flJudge(G, T) {
  let f, s;
  for (f of flBoth(flPrep(G, T))) { s = f && flSpin(G, T, f.raw); if (s && s.v >= 0.68 && s.q >= 0.58) break; s = null; }
  if (!s) return { e: 2, n: 0 };
  const n = Math.round(s.v * (f.raw.b - f.raw.a) + 0.2);
  const ok = f.b != null && s.q - s.alt >= 0.15 && n >= 1 && n <= 3; // fire er næsten altid en fejltælling
  return { e: 1, n: ok ? n : 0, h: ok ? (s.form >= 3.6 ? 1 : s.form <= 2.15 ? 2 : 3) : 0 };
}
// saltoer, stilling, landing og luftid (spring.js). e, n, h som før, så resten af siden er uændret. n = 0: ikke sikkert nok til at stå alene
// Efterprøvet på 6 rigtige spring med facit (25/12): flJudge talte saltoer rigtigt i 5 og sagde "ved ikke" i 1. spring.js var sikker i 3, hvoraf 1 var
// forkert, og dens bedste bud på landing passede kun i 2 af 5. Derfor afgør flJudge tallet, og landingen bliver målt (lf), men ikke foreslået.
function flSpring(G, T) {
  const j = flJudge(G, T) || { e: 2, n: 0, h: 0 }, m = spMeasure((spFind(flPrep(G, T)) || [])[0]);
  delete m.l; delete m.lp;
  if (j.n) { if (m.n !== j.n || !m.ok) { delete m.a; delete m.b; delete m.air; } Object.assign(m, { ok: 1, n: j.n, pn: 0.97, h: j.h }); delete m.why; return { e: 1, n: j.n, h: j.h, m }; }
  if (m.ok) m.pn = Math.min(m.pn, 0.6); // ikke bekræftet: giver højst bud, aldrig et tal
  return { e: j.e, n: 0, h: j.h || 0, m };
}
onmessage = (e) => { const { id, k, G, T } = e.data; let r = null; try { r = k === 'find' ? flFind(G, T) : k === 'spring' ? flSpring(G, T) : flJudge(G, T); if (r) r = JSON.parse(JSON.stringify(r)); } catch (x) { postMessage({ id, err: String(x) }); return; } postMessage({ id, r }); };
