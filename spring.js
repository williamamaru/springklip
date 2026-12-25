// Regner springet ud: saltoer, stilling, landing, luftid og et bud på springtypen. Kører i flight.js' baggrundstråd.
// Alt sker på enheden. Der gemmes kun få tal pr. klip (vinkler, tider, højder), aldrig billeder eller kropspunkter, og intet bruges til at kende en person.
// Tyngdekraften giver målestokken: A (billedpunkter pr. s²) / 9,82 = billedpunkter pr. meter.
// Alle grænser er valgt på TEGNEDE klip (sæt A) og målt på andre tegnede klip (sæt B). De er ikke prøvet på rigtige spring.
const SP = { r: 1.05, thr: 62, auto: 0.9, landAuto: 0.9 };
const spMed = (l) => { if (!l.length) return 0; const a = [...l].sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const spPct = (l, p) => { if (!l.length) return 0; const a = [...l].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.max(0, Math.round(p * (a.length - 1))))]; };
// kroppen i ét billede: punkter i en cirkel, der ikke ligner baggrunden (og heller ikke lb = stedet lige før landing, så modtageren trækkes fra)
function spBody(g, bg, cx, cy, R, lb) {
  const { w, h } = FL, px = [], x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(w - 1, Math.ceil(cx + R)), y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(h - 1, Math.ceil(cy + R));
  const W = x1 - x0 + 1, H = y1 - y0 + 1; if (W < 4 || H < 4) return null;
  const m = new Uint8Array(W * H);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if ((x - cx) ** 2 + (y - cy) ** 2 > R * R) continue;
    const j = (y * w + x) * 3; if (Math.abs(g[j] - bg[j]) + Math.abs(g[j + 1] - bg[j + 1]) + Math.abs(g[j + 2] - bg[j + 2]) <= SP.thr) continue;
    if (lb) { const q = ((y - lb.y0) * lb.W + x - lb.x0) * 3; if (x >= lb.x0 && y >= lb.y0 && x < lb.x0 + lb.W && y < lb.y0 + lb.H && Math.abs(g[j] - lb.d[q]) + Math.abs(g[j + 1] - lb.d[q + 1]) + Math.abs(g[j + 2] - lb.d[q + 2]) <= SP.thr) continue; }
    m[(y - y0) * W + x - x0] = 1;
  }
  let sx = 0, sy = 0; // støj: punkter uden mindst to naboer tæller ikke
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const k = y * W + x; if (m[k] && m[k - 1] + m[k + 1] + m[k - W] + m[k + W] >= 2) { px.push(x + x0, y + y0); sx += x + x0; sy += y + y0; } }
  const c = px.length / 2; if (c < 12) return null; sx /= c; sy /= c;
  let xx = 0, yy = 0, xy = 0; const xs = [], ys = [];
  for (let k = 0; k < px.length; k += 2) { const dx = px[k] - sx, dy = px[k + 1] - sy; xx += dx * dx; yy += dy * dy; xy += dx * dy; xs.push(px[k]); ys.push(px[k + 1]); }
  const D = Math.hypot(xx - yy, 2 * xy), a = Math.sqrt((xx + yy + D) / 2 / c), b = Math.sqrt(Math.max(0.05, (xx + yy - D) / 2 / c)); xs.sort((p, q) => p - q); ys.sort((p, q) => p - q);
  const P = (l, q) => l[Math.round(q * (l.length - 1))];
  return { x: sx, y: sy, c, th: 0.5 * Math.atan2(2 * xy, xx - yy), a, b, t: P(ys, 0.03), u: P(ys, 0.97), l: P(xs, 0.04), r: P(xs, 0.96) };
}
// Banen rettes ind efter kroppens midte, så målestok, afsæt og landing bliver bedre end i den grove søgning
function spTrack(P, f) {
  if (!f) return null;
  const { G, T, bg, n } = P, { w, h } = FL, r0 = f.raw; let q = { x: r0.px, y: r0.py, t: r0.pt, vx: r0.vx, vy: r0.vy, A: r0.A }, lo = r0.lo, hi = r0.hi;
  const at = (t) => { const d = t - q.t; return [q.x + q.vx * d, q.y + q.vy * d + (q.A / 2) * d * d]; };
  for (let it = 0; it < 3; it++) {
    const m = q.A / 9.82, pt = [];
    for (let i = Math.max(0, lo - 2); i <= Math.min(n - 1, hi + 2); i++) { const [x, y] = at(T[i]), b = spBody(G[i], bg, x, y, SP.r * m, null); if (b && Math.hypot(b.x - x, b.y - y) < 0.35 * m && b.c > 0.06 * m * m) pt.push([T[i], b.x, b.y, i]); }
    if (pt.length < 10) return null;
    const tm = spMed(pt.map((p) => p[0])); let W = pt.map(() => 1), c = null, vx = 0, x = 0;
    for (let z = 0; z < 4; z++) { // mindste kvadraters metode, hvor skæve punkter vejer mindre
      const S = [0, 0, 0, 0, 0], Y = [0, 0, 0]; let s = 0, sx = 0, st = 0, stt = 0, stx = 0;
      pt.forEach((p, i) => { const d = p[0] - tm, k = W[i]; let e = k; for (let j = 0; j < 5; j++) { S[j] += e; if (j < 3) Y[j] += e * p[2]; e *= d; } s += k; sx += k * p[1]; st += k * d; stt += k * d * d; stx += k * d * p[1]; });
      const M = [[S[0], S[1], S[2], Y[0]], [S[1], S[2], S[3], Y[1]], [S[2], S[3], S[4], Y[2]]];
      for (let i = 0; i < 3; i++) { const v = M[i][i]; if (Math.abs(v) < 1e-9) return null; for (let j = i; j < 4; j++) M[i][j] /= v; for (let k = 0; k < 3; k++) if (k !== i) { const e = M[k][i]; for (let j = i; j < 4; j++) M[k][j] -= e * M[i][j]; } }
      c = [M[0][3], M[1][3], M[2][3]]; const dt = s * stt - st * st; vx = (s * stx - st * sx) / dt; x = (sx - vx * st) / s;
      W = pt.map((p) => { const d = p[0] - tm, e = Math.hypot(p[1] - x - vx * d, p[2] - c[0] - c[1] * d - c[2] * d * d) / (0.06 * m); return 1 / (1 + e * e); });
    }
    const A = 2 * c[2]; if (!(A > 80 && A < 1300) || A < q.A * 0.6 || A > q.A * 1.7) break;
    q = { x, y: c[0], t: tm, vx, vy: c[1], A };
    const m2 = A / 9.82, near = (i) => { const [X, Y] = at(T[i]), b = spBody(G[i], bg, X, Y, SP.r * m2, null); return b && Math.hypot(b.x - X, b.y - Y) < 0.16 * m2; };
    const ap = q.t - q.vy / A; let c0 = 0; for (let i = 0; i < n; i++) if (T[i] < ap) c0 = i;
    // huller på op til 8 billeder (modtageren går foran, eller tøjet ligner væggen) springes over, når kroppen igen følger banen i to billeder
    const go = (d) => { let e = c0; for (let i = c0, z = 0; i >= 0 && i < n && z < 8; i += d) if (near(i) && (z < 3 || (T[i + d] != null && near(i + d)))) { e = i; z = 0; } else z++; return e; };
    lo = go(-1); hi = go(1);
    if (hi - lo < 10) return null;
  }
  const m = q.A / 9.82, top = q.t - q.vy / q.A, air = [];
  // slutter banen højt oppe, er kroppen tabt undervejs: så regnes afsæt eller landing ud fra, hvornår banen når ned igen
  const lvl = (y) => Math.sqrt(Math.max(0, (2 * (y - at(top)[1])) / q.A)), yl = at(T[lo])[1], yh = at(T[hi])[1]; let ta = T[lo], tb = T[hi], cut = 0;
  if (yh < yl - 0.45 * m) { tb = top + lvl(yl + 0.15 * m); cut = 1; } else if (yl < yh - 0.95 * m) { ta = top - lvl(yh - 0.3 * m); cut = 2; }
  for (let i = lo; i <= hi; i++) { const [x, y] = at(T[i]), b = spBody(G[i], bg, x, y, SP.r * m, null); if (b) air.push({ i, dt: T[i], ...b, ex: b.x - x, ey: b.y - y }); }
  // efter landing: følg kroppen 2,2 s. Stedet lige før (gymnasten er endnu oppe i luften) bruges som ekstra baggrund
  const [lx, ly] = at(tb), out = lx < 0.3 * m || lx > w - 0.3 * m, R = 1.25 * m, X0 = Math.max(0, Math.floor(lx - 2.2 * m)), X1 = Math.min(w, Math.ceil(lx + 2.2 * m)), Y0 = Math.max(0, Math.floor(ly - 1.6 * m)), Y1 = Math.min(h, Math.ceil(ly + 1.6 * m)), LW = X1 - X0, LH = Y1 - Y0; let lb = null;
  if (LW > 8 && LH > 8) { const id = []; for (let i = hi; i > lo && id.length < 7; i--) if (tb - T[i] > 0.28 && tb - T[i] < 0.75) id.push(i); const top1 = id.filter((i) => at(T[i])[1] < ly - 0.75 * m || Math.abs(at(T[i])[0] - lx) > 1.2 * m); if (top1.length >= 3) { const d = new Uint8Array(LW * LH * 3), a = []; for (let y = 0; y < LH; y++) for (let x = 0; x < LW; x++) for (let k = 0; k < 3; k++) { const j = ((y + Y0) * w + x + X0) * 3 + k; a.length = 0; for (const i of top1) a.push(G[i][j]); a.sort((p, s) => p - s); d[(y * LW + x) * 3 + k] = a[a.length >> 1]; } lb = { x0: X0, y0: Y0, W: LW, H: LH, d }; } }
  const post = []; let cx = lx, cy = ly, miss = 0, pvx = q.vx * 0.5;
  for (let i = hi + 1; i < n && T[i] - tb < 2.2; i++) { const d = T[i] - tb; if (d <= 0) continue; const b = spBody(G[i], bg, cx, cy, d < 0.2 ? R : 1.05 * m, lb); if (!b || b.c < 0.05 * m * m) { if (++miss > 6) break; continue; } miss = 0; post.push({ dt: T[i], ...b }); const nx = 0.55 * b.x + 0.45 * (cx + pvx / 30); pvx = 0.8 * pvx * 0.9 + 0.2 * (nx - cx) * 30; cx = nx; cy = 0.5 * b.y + 0.5 * cy; }
  const pre = []; { const [ax, ay] = at(T[lo]); let px = ax, py = ay; for (let i = lo - 1; i >= 0 && T[lo] - T[i] < 0.5; i--) { const b = spBody(G[i], bg, px, py, 1.05 * m, null); if (!b) break; pre.push({ dt: T[i], ...b }); px = 0.6 * b.x + 0.4 * px; py = 0.6 * b.y + 0.4 * py; } }
  const R3 = (o) => { for (const k in o) if (typeof o[k] === 'number') o[k] = Math.round(o[k] * 1000) / 1000; return o; };
  return { m, q: R3({ ...q }), top, lo: ta, hi: tb, cut, out, dy: (yh - yl) / m, up: (yl - at(top)[1]) / m, end: T[n - 1], fr: spMed(T.slice(1).map((t, i) => t - T[i])), air: air.map(R3), post: post.map(R3), pre: pre.map(R3), ct: r0.ct };
}
// Saltoer: kroppen er lodret ved afsæt og landing, og den drejer samme vej, som den flyver. Hele antal omdrejninger prøves mod de målte vinkler.
function spRot(tr) {
  const l = tr.air.filter((b) => b.c > 0.05 * tr.m * tr.m), a = tr.lo - 0.02, D = tr.hi + 0.04 - a; if (l.length < 10 || D < 0.4) return null;
  const sg = Math.sign(tr.q.vx) || 1, ob = l.map((b) => { const r = b.a / b.b, e = Math.max(0.05, (r * r - 1) / (r * r + 1)); return [(b.dt - a) / D, 2 * b.th, e]; }), W = ob.reduce((s, o) => s + o[2], 0), pi = Math.PI, res = [];
  for (let n = 0; n <= 4; n++) { let best = { q: -1 };
    for (const m of n ? [0, 0.3, 0.6] : [0]) for (const m2 of n ? [-0.35, 0, 0.35] : [0]) for (let s = -0.06; s <= 0.1; s += 0.04) for (let e = -0.22; e <= 0.13; e += 0.05) {
      const F = n + e - s; let q = 0;
      for (const [u, th, w] of ob) { const x = u - (m * Math.sin(2 * pi * u) - m2 * (Math.cos(2 * pi * u) - 1)) / (2 * pi); q += w * Math.cos(th - 2 * (-pi / 2 + sg * 2 * pi * (s + F * x))); }
      q /= W; if (q > best.q) best = { q, n, s, F, m, m2 };
    } res.push(best); }
  res.sort((x, y) => y.q - x.q); return { n: res[0].n, q: res[0].q, gap: res[0].q - res[1].q, n2: res[1].n, m: res[0].m, m2: res[0].m2, s: res[0].s, F: res[0].F, a, D, sg };
}
// Stilling: kroppens længde i meter og længde/bredde, midt i springet og i den sidste del
function spForm(tr) {
  const D = tr.hi - tr.lo, S = (a, b) => { const l = tr.air.filter((o) => { const u = (o.dt - tr.lo) / D; return u >= a && u < b; }); return { L: spPct(l.map((o) => (3.46 * o.a) / tr.m), 0.6), f: spMed(l.map((o) => o.a / o.b)) }; };
  return { mid: S(0.22, 0.62), late: S(0.72, 0.92) };
}
// Landing: hvor højt er kroppen over måtten de første 2 s? Gulvet er dér, hvor fødderne står lige efter første kontakt.
function spLand(tr) {
  const b0 = tr.hi, p = tr.post.filter((o) => o.dt - b0 < 1.9), w = p.filter((o) => o.dt - b0 > 0.12), span = p.length ? p[p.length - 1].dt - b0 : 0;
  if (w.length < 9 || span < 0.55) return null;
  const m = tr.m, near = p.filter((o) => o.dt - b0 < 0.75), fl = spPct(near.map((o) => o.u), 0.7), H = (o) => (fl - o.t) / m, up = (o) => Math.abs(Math.sin(o.th)) * (o.a / o.b > 1.25 ? 1 : 0.5);
  const e = w.filter((o) => o.dt - b0 < 1.25), h = e.map(H), x0 = spMed(p.filter((o) => o.dt - b0 > 0.03 && o.dt - b0 < 0.2).map((o) => o.x)), xf = w.filter((o) => o.dt - b0 < 1.0).map((o) => (o.x - x0) / m);
  const wide = e.map((o) => (o.r - o.l) / m), foot = p.filter((o) => o.dt - b0 > 0.1 && o.dt - b0 < 1.05).map((o) => (o.u < fl - 0.12 * m ? 1 : 0));
  return { hm: spMed(h), hl: spPct(h, 0.2), hh: spPct(h, 0.85), up: spMed(e.map(up)), w: spMed(wide), w8: spPct(wide, 0.85), c: spMed(e.map((o) => (fl - o.y) / m)), dx: spPct(xf.map(Math.abs), 0.85), dr: xf.length ? Math.abs(spMed(xf.slice(-6))) : 0, sd: Math.sqrt(xf.reduce((s, v) => s + (v - spMed(xf)) ** 2, 0) / Math.max(1, xf.length)), ft: foot.reduce((s, v) => s + v, 0) / Math.max(1, foot.length), span, ar: spMed(e.map((o) => o.c / m / m)) };
}

// alle fundne baner prøves; den, der drejer rundt et helt antal gange og følges i flest billeder, vinder
function spFind(P, tries = 5e5) {
  if (!P) return null;
  const all = []; flSearch(P, false, tries, all); flSearch(P, true, tries, all); all.sort((a, b) => b.ct - a.ct);
  const l = []; for (const raw of all.slice(0, 7)) { const tr = spTrack(P, { raw }); if (!tr || l.some((o) => Math.abs(o.tr.top - tr.top) < 0.08 && Math.abs(o.tr.m - tr.m) < 0.1 * tr.m)) continue; const r = spRot(tr); if (r) l.push({ tr, r }); }
  const s = (o) => (o.r.n ? 1 : 0) * 2 + o.r.q + 2 * Math.min(0.3, o.r.gap) + 0.012 * o.tr.air.length - (o.tr.cut ? 0.3 : 0);
  return l.sort((a, b) => s(b) - s(a)).slice(0, 3);
}
// vægte fra tegnede klip (sæt A, 219 landinger): stået, skridt, fald
const SPL = { f: ['hm', 'hl', 'up', 'w', 'w8', 'c', 'dx', 'dr', 'sd'], hi: [2.2, 2.2, 1, 1.8, 2, 1.4, 1.5, 1.5, 0.6], mu: [1.457, 1.373, 0.87, 0.696, 0.961, 0.769, 0.328, 0.327, 0.135], sd: [0.309, 0.346, 0.262, 0.334, 0.332, 0.185, 0.365, 0.376, 0.141],
  W: [[1.18, 0.19, -0.41, -0.29, 0, -0.07, -1.22, -0.9, -0.02, 0.58], [0.22, 0.45, 0.15, -0.51, 0.09, -0.39, 1.18, 0.75, 0.46, -0.01], [-1.4, -0.64, 0.25, 0.8, -0.09, 0.46, 0.04, 0.15, -0.44, -0.56]] };
function spLandP(o) { const z = SPL.f.map((k, i) => (Math.max(0, Math.min(SPL.hi[i], o[k])) - SPL.mu[i]) / SPL.sd[i]), s = SPL.W.map((w) => w.reduce((a, v, i) => a + v * (i < z.length ? z[i] : 1), 0)), m = Math.max(...s), e = s.map((v) => Math.exp(v - m)), t = e[0] + e[1] + e[2]; return e.map((v) => Math.round((v / t) * 1000) / 1000); }
// Alt det målte om ét spring, som få tal. ok: 0 = intet sikkert spring (why siger hvorfor)
function spMeasure(o) {
  if (!o) return { ok: 0, why: 'intet spring fundet' };
  const { tr, r } = o, D = tr.hi - tr.lo, R2 = (x) => Math.round(x * 100) / 100, bad = !r.n ? 'kroppen drejer ikke rundt' : r.n > 3 ? 'uklar rotation' : r.q < 0.6 || r.gap < 0.03 ? 'uklar rotation' : D < 0.6 || D > 2.1 || r.n / D > 2.4 || (r.n === 1 && D > 1.45) ? 'tiden passer ikke' : tr.up < 0.35 ? 'for lavt' : '';
  if (bad) return { ok: 0, why: bad };
  const f = spForm(tr), x = f.mid.f, m = { ok: 1, n: r.n, pn: r.q >= 0.75 && r.gap >= 0.16 ? 0.97 : r.q >= 0.7 && r.gap >= 0.08 ? 0.88 : 0.6, q: R2(r.q), gap: R2(r.gap), f: [R2(x), R2(f.late.f)], h: 0, l: 0, lp: null, tw: null };
  m.h = r.n === 3 && x < 2.95 && f.late.f > 2.6 ? 4 : x >= 3.3 ? 1 : x >= 1.9 && x <= 2.9 ? 2 : x > 1 && x < 1.65 ? 3 : 0;
  const ld = tr.out ? null : spLand(tr); if (ld) { m.lp = spLandP(ld); m.l = m.lp.indexOf(Math.max(...m.lp)) + 1; m.lf = SPL.f.map((k) => R2(ld[k])); } else m.lw = tr.out ? 'landingen er uden for billedet' : 'for lidt af landingen kan ses';
  if (!tr.cut && !tr.out) { m.a = R2(tr.lo + 0.04); m.b = R2(tr.hi - 0.04); m.air = R2(m.b - m.a); m.up = R2(4.91 * (tr.top - m.a) ** 2); } // rettet for det halve billede før og efter (sæt A)
  return m;
}
// ---------- Skruer: kun med to forskellige farver bånd, ét på venstre og ét på højre arm eller læg ----------
// Uden bånd kan venstre og højre side ikke skelnes, og så står skruen tom. Hovedets retning kendes fra optællingen af saltoer.
function spHead(r, t) { const u = (t - r.a) / r.D, x = u - (r.m * Math.sin(2 * Math.PI * u) - r.m2 * (Math.cos(2 * Math.PI * u) - 1)) / (2 * Math.PI), th = -Math.PI / 2 + r.sg * 2 * Math.PI * (r.s + r.F * x); return [Math.cos(th), Math.sin(th)]; }
const spHue = (r, g, b) => { const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b); if (mx < 45 || d < 0.38 * mx) return -1; const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return h * 60; };
// img: udsnit i fuld opløsning { d: rgb, w, h, x0, y0, z: billedpunkter pr. 480-punkt }, on(x, y): er punktet krop i den lave opløsning?
function spBands(img, on, hl, hr) { // største sammenhængende plet af hver farve
  const { w, h, d } = img, m = new Uint8Array(w * h), out = [], df = (a, b) => Math.abs(((a - b + 540) % 360) - 180), st = [];
  for (let k = 0, j = 0; k < w * h; k++, j += 3) { const u = spHue(d[j], d[j + 1], d[j + 2]); if (u < 0) continue; const i = df(u, hl) < 18 ? 1 : df(u, hr) < 18 ? 2 : 0; if (i && on(((k % w) + img.x0) / img.z, (((k / w) | 0) + img.y0) / img.z)) m[k] = i; }
  for (const i of [1, 2]) { let best = { c: 0, x: 0, y: 0 };
    for (let k = 0; k < m.length; k++) { if (m[k] !== i) continue; let c = 0, sx = 0, sy = 0; m[k] = 0; st.push(k);
      while (st.length) { const q = st.pop(), x = q % w, y = (q / w) | 0; c++; sx += x; sy += y; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const X = x + a, Y = y + b, o = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && m[o] === i) { m[o] = 0; st.push(o); } } }
      if (c > best.c) best = { c, x: (sx / c + img.x0) / img.z, y: (sy / c + img.y0) / img.z }; }
    out.push(best); }
  return out;
}
// Afstanden mellem båndene på tværs af kroppen svinger som en sinus, når hun skruer: én hel svingning pr. hel skrue.
// ob: [{ t, L, R, min }]. fwd: afsættet er forlæns (trampet); ellers siger fortegnet, om det er forlæns eller baglæns.
function spTwist(ob, tr, r, fwd) {
  // to spor: båndenes indbyrdes afstand i billedet (når begge ses), og hvilket bånd der er forrest (-1 til 1)
  const P = []; for (const o of ob) { const l = o.L.c >= o.min, q = o.R.c >= o.min; if (!l && !q) continue; const [hx, hy] = spHead(r, o.t), dx = (o.L.x - o.R.x) / tr.m, dy = (o.L.y - o.R.y) / tr.m, two = l && q && Math.hypot(dx, dy) < 0.65 && Math.min(o.L.c, o.R.c) > 0.12 * Math.max(o.L.c, o.R.c); P.push({ u: (o.t - r.a) / r.D, two, dx, dy, fx: r.sg * hy, fy: -r.sg * hx, a: l && q && !two && Math.min(o.L.c, o.R.c) > 0.3 * Math.max(o.L.c, o.R.c) ? 0 : (o.L.c - o.R.c) / (o.L.c + o.R.c) }); }
  if (P.length < Math.max(8, 0.5 * ob.length)) return null;
  const sm = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x)), best = {}, S2 = 1 / 0.05 ** 2, A2 = 1 / 0.45 ** 2, E0 = P.reduce((s, p) => s + (p.two ? (p.dx * p.dx + p.dy * p.dy) * S2 : 0) + p.a * p.a * A2, 0) + 0.6 * P.length;
  for (let k = 0; k <= 6; k++) for (const sg of k ? [1, -1] : [1]) for (const w0 of k ? [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7] : [0]) for (const w1 of k ? [0.7, 0.78, 0.86, 0.94, 1.02] : [1]) {
    if (w1 - w0 < 0.15 + 0.08 * k) continue;
    // afstand = A·sin(skrue)·(kroppens tværakse) + cos(skrue)·E, hvor E kommer af, at kameraet står skråt. Mindste kvadrater i A, Ex, Ey
    let ss = 0.2, sc1 = 0, sc2 = 0, cs = 0.6, yA = 0, y1 = 0, y2 = 0, cc = 0, cy = 0;
    for (const p of P) { const x = Math.PI * k * sg * sm((p.u - w0) / (w1 - w0)), s = Math.sin(x), c = Math.cos(x); if (p.two) { ss += s * s; sc1 += s * c * p.fx; sc2 += s * c * p.fy; cs += c * c; yA += s * (p.fx * p.dx + p.fy * p.dy); y1 += c * p.dx; y2 += c * p.dy; } cc += c * c; cy -= c * p.a; }
    let A = (yA - (sc1 * y1 + sc2 * y2) / cs) / (ss - (sc1 * sc1 + sc2 * sc2) / cs), B = cy / (cc + 0.3);
    for (const back of fwd ? [0] : [0, 1]) { const f = back ? -1 : 1, a = f * Math.max(0, Math.min(0.55, f * A)), b = f * Math.max(0, Math.min(1, f * B)); let e1 = (y1 - a * sc1) / cs, e2 = (y2 - a * sc2) / cs; const e = Math.hypot(e1, e2), z = e > 0.28 ? 0.28 / e : 1; e1 *= z; e2 *= z;
      const q = ((2 * (a * yA + e1 * y1 + e2 * y2) - (a * a * ss + 2 * a * (e1 * sc1 + e2 * sc2) + (e1 * e1 + e2 * e2) * cs)) * S2 + (2 * b * cy - b * b * cc) * A2) / E0 - 0.006 * k; // forklaret del
      if (!best[k] || q > best[k].q) best[k] = { q, tw: k / 2, back }; }
  }
  const l = Object.values(best).sort((a, b) => b.q - a.q); return { tw: l[0].tw, back: l[0].back, q: l[0].q, gap: l[0].q - l[1].q, tw2: l[1].tw, n: P.length };
}
// ---------- Bud: det målte sammen med, hvad gymnasten og holdet plejer at springe ----------
// Navnet på springtypen fortæller, hvad der skal ses: antal saltoer, stilling (1 strakt, 2 samlet, 3 hoftet, 4 trippel med strakt afslutning) og hele skruer
function spType(t) {
  const n = /tripp|tripel/i.test(t) ? 3 : /dobb/i.test(t) ? 2 : /salto|strakt/i.test(t) ? 1 : 0, s = t.replace(/,/g, '.');
  let tw = 0; const f = /(\d+)?\s*([½¼¾])|(\d+)\s*\/\s*(\d+)|(\d+(?:\.5)?)\s*(?=skrue)/i.exec(s);
  if (f && /skru/i.test(s)) tw = f[2] ? +(f[1] || 0) + { '½': 0.5, '¼': 0.25, '¾': 0.75 }[f[2]] : f[3] ? +f[3] / +f[4] : +f[5]; else if (/skru/i.test(s)) tw = 1; else if (/\bout\b/i.test(s)) tw = 0.5;
  const h = /strakt/i.test(s) ? 1 : /hoft/i.test(s) ? 3 : /saml/i.test(s) ? 2 : n === 3 ? 4 : /dobbeltsalto/i.test(s) ? 2 : 0; // 0 = navnet siger det ikke
  return { n, h, tw, bane: /overslag|rondat|flik/i.test(s) };
}
// Hvor tit det målte ses for hvert rigtigt svar: startværdier fra tegnede klip (sæt A), talt som 12 spring pr. række. Rettelser på enheden lægges oveni.
const SPT = {
  n: { 0: [6, 3, 2, 1], 1: [0.4, 10.6, 0.8, 0.2], 2: [0.3, 0.4, 10.6, 0.7], 3: [0.2, 0.3, 1, 10.5] },
  h: { 1: [10.4, 0.4, 0.8, 0.4], 2: [0.5, 8, 2.5, 1], 3: [1, 4, 6, 1], 4: [0.8, 3, 2, 6.2], 0: [3, 3, 3, 3] },
  l: { 1: [10.8, 0.9, 0.3], 2: [1.4, 10, 0.6], 3: [0.3, 0.5, 11.2] },
};
const spSig = (x) => 1 / (1 + Math.exp(-x));
// c: { types, g, at, d (redskab), hist: [{ g, at, t, l, m }] } hvor hist kun er spring, en træner selv har sat eller godkendt
function spBid(m, c) {
  if (!m || !m.ok) return { ok: 0, why: m?.why || 'intet spring', types: [], auto: {} };
  const H = (c.hist || []).filter((x) => x.t || x.l), tab = JSON.parse(JSON.stringify(SPT));
  for (const x of H) if (x.m?.ok) { const e = x.t && spType(x.t); if (e && x.m.n != null && tab.n[e.n]) tab.n[e.n][x.m.n]++; if (e && x.m.h) tab.h[e.h][x.m.h - 1]++; if (x.l && x.m.l) tab.l[x.l][x.m.l - 1]++; }
  const pr = (row, i) => row[i] / row.reduce((a, b) => a + b, 0), types = [...new Set([...(c.types || []), ...H.map((x) => x.t).filter(Boolean)])];
  // vaner: gymnastens egne spring tæller mest, og spring fra samme træning (inden for 4 timer) dobbelt
  const w = (x) => (Math.abs(x.at - c.at) < 144e5 ? 2 : 1) * Math.exp(-Math.abs(x.at - c.at) / (60 * 864e5)), T = {}, O = {}; let st = 0;
  for (const x of H) if (x.t) { T[x.t] = (T[x.t] || 0) + w(x); st += w(x); if (c.g > 0 && x.g === c.g) O[x.t] = (O[x.t] || 0) + w(x); }
  const tr = /tramp/i.test(c.d || ''), l = types.map((t) => {
    const e = spType(t), base = ((T[t] || 0) + 0.5 * (tr && e.bane ? 0.1 : 1)) / (st + 0.5 * types.length), own = (O[t] || 0) + 3 * base;
    let p = own * pr(tab.n[Math.min(3, e.n)], Math.min(3, m.n)); if (m.h) p *= pr(tab.h[e.h], m.h - 1); if (m.tw != null) p *= Math.abs(e.tw - m.tw) < 0.13 ? 0.9 : Math.abs(e.tw - m.tw) < 0.6 ? 0.06 : 0.02;
    return { t, p };
  });
  const s = l.reduce((a, x) => a + x.p, 0) || 1, k = 0.97 * Math.min(1, 0.4 + 0.6 * m.pn / 0.97); // resten: noget, der ikke står på listen, eller en forkert tælling
  l.forEach((x) => { x.p = (x.p / s) * k; }); l.sort((a, b) => b.p - a.p);
  const land = m.lp ? [1, 2, 3].map((i) => ({ l: i, p: [1, 2, 3].reduce((a, j) => a + m.lp[j - 1] * pr(tab.l[i], j - 1), 0) })) : []; const ls = land.reduce((a, x) => a + x.p, 0) || 1; land.forEach((x) => { x.p /= ls; });
  // en vane alene er ikke nok: springtypen sættes kun selv, når saltoerne er talt sikkert
  const auto = {}; if (m.pn >= SP.auto) { auto.n = m.n; if (m.h === 1 || m.h === 2) auto.h = m.h; } if (l[0] && l[0].p >= SP.auto && m.pn >= SP.auto) auto.t = l[0].t;
  const lt = m.lp && Math.max(...m.lp) >= SP.landAuto ? m.l : 0, lb = land.slice().sort((a, b) => b.p - a.p)[0]; if (lt && lb.l === lt && lb.p >= 0.75) auto.l = lt;
  return { ok: 1, types: l.slice(0, 3), auto, land };
}
