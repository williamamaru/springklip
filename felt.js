// Springklip: siden foreslår selv felterne og holder andre folk ude af dem.
// Alt regnes på iPad'en på de samme små gråtonebilleder (192x108), som springgenkendelsen bruger. Ingen billeder gemmes eller sendes,
// og der ses kun på, hvor noget bevæger sig, ikke på hvem det er.
// 1) Sporer: følger bevægelse og finder svæv (en bane, der falder som en kastebane). Det giver forslaget.
// 2) Filter: husker banen fra prøvespringet og tæller kun bevægelse, der følger den i samme takt.
// 3) forstaa(): læser en kort dansk besked ("vi springer på den midterste trampet").
{
'use strict';
const W = 192, H = 108, N = W * H;
const med = (l) => { if (!l.length) return 0; const a = [...l].sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const kl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

// ---------- 1) Sporer ----------
class Sporer {
  constructor() { this.nulstil(); }
  nulstil() { this.bg = null; this.f = 0; this.g1 = null; this.g2 = null; this.spor = []; this.svaev = []; this.nr = 0; }
  trin(g, t) {
    if (!this.bg) { this.bg = Uint8Array.from(g); this.g1 = this.g2 = g; return []; }
    const bg = this.bg, g2 = this.g2, mv = new Uint8Array(N), mk = new Uint8Array(N); this.f++;
    if (this.f & 1) for (let k = 0; k < N; k++) bg[k] += g[k] > bg[k] ? 1 : g[k] < bg[k] ? -1 : 0;
    for (let y = 2; y < H - 2; y++) for (let k = y * W + 2, e = k + W - 4; k < e; k++) if (Math.abs(g[k] - g2[k]) > 16) { for (let d = -2; d <= 2; d++) { mv[k + d] = 1; mv[k + d * W] = 1; } mv[k - W - 1] = mv[k - W + 1] = mv[k + W - 1] = mv[k + W + 1] = 1; }
    for (let k = 0; k < N; k++) if (mv[k] && Math.abs(g[k] - bg[k]) > 18) mk[k] = 1;
    this.g2 = this.g1; this.g1 = g;
    const B = this.pletter(mk); this.saml(B, t); return B;
  }
  pletter(mk) {
    const st = [], B = [];
    for (let k = 0; k < N; k++) {
      if (mk[k] !== 1) continue;
      let n = 0, sx = 0, sy = 0, x0 = W, x1 = 0, y0 = H, y1 = 0; mk[k] = 2; st.push(k);
      while (st.length) {
        const q = st.pop(), x = q % W, y = (q / W) | 0; n++; sx += x; sy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const u = x + dx, v = y + dy; if (u >= 0 && v >= 0 && u < W && v < H && mk[v * W + u] === 1) { mk[v * W + u] = 2; st.push(v * W + u); } } // 2: små huller i kroppen lukkes
      }
      if (n >= 10) B.push({ n, x: sx / n, y: sy / n, x0, x1, y0, y1, h: y1 - y0 + 1, w: x1 - x0 + 1 });
    }
    return B;
  }
  saml(B, t) {
    const par = [];
    this.spor.forEach((s, i) => {
      const p = s.p[s.p.length - 1], dt = t - p.t, px = p.x + s.vx * dt, py = p.y + s.vy * dt, r = Math.max(5, 0.45 * s.h + 14 * dt);
      B.forEach((b, j) => { const d = Math.hypot(b.x - px, b.y - py) + 0.25 * Math.abs(b.h - p.h); if (d < r) par.push([d, i, j]); });
    });
    par.sort((a, b) => a[0] - b[0]); const ui = new Set(), uj = new Set();
    for (const [, i, j] of par) {
      if (ui.has(i) || uj.has(j)) continue; ui.add(i); uj.add(j); const s = this.spor[i], b = B[j]; s.p.push({ t, ...b }); s.h += (Math.max(b.h, 6) - s.h) * 0.15;
      const l = s.p.length, a = s.p[Math.max(0, l - 5)], q = s.p[l - 1], d = q.t - a.t; if (d > 0) { s.vx = (q.x - a.x) / d; s.vy = (q.y - a.y) / d; }
    }
    B.forEach((b, j) => { if (!uj.has(j)) this.spor.push({ id: ++this.nr, p: [{ t, ...b }], vx: 0, vy: 0, h: Math.max(b.h, 6), set: 0 }); });
    const vaek = []; this.spor = this.spor.filter((s) => { const p = s.p[s.p.length - 1]; if (s.p[0].t < t - 9) s.p.shift(); if (t - p.t > 0.25) { vaek.push(s); return false; } return true; });
    for (const s of this.spor) if (t - s.set > 0.3 && s.p.length > 18) { s.set = t; const v = this.findSvaev(s, t); if (v) this.nyt(v, t); }
    for (const s of vaek) { this.doede = (this.doede || []).filter((d) => t - d.p[d.p.length - 1].t < 8); if (s.p.length > 5) this.doede.push(s); if (s.p.length > 14) { const v = this.findSvaev(s, t); if (v) this.nyt(v, t); } }
  }
  nyt(v, t) { // samme svæv set igen med flere billeder: behold det længste
    const i = this.svaev.findIndex((q) => Math.min(q.b, v.b) - Math.max(q.a, v.a) > 0.2 && Math.hypot(q.top.x - v.top.x, q.top.y - v.top.y) < v.h);
    if (i >= 0) { if (v.b - v.a > this.svaev[i].b - this.svaev[i].a) this.svaev[i] = v; } else this.svaev.push(v);
    while (this.svaev.length && t - this.svaev[0].b > 900) this.svaev.shift();
  }
  // En kropshøjde er ca. 1,6 m, så et frit fald er ca. 6 kropshøjder pr. sekund i anden, uanset afstanden til kameraet.
  findSvaev(s, t) {
    const P = s.p, n = P.length; let best = null;
    for (let i = 0; i < n - 12; i += 2) for (let j = i + 12; j < n; j += 2) {
      const d = P[j].t - P[i].t; if (d < 0.45) continue; if (d > 1.7) break;
      const m = P[i].t, k = j - i + 1; let s1 = 0, s2 = 0, s3 = 0, s4 = 0, y0 = 0, y1 = 0, y2 = 0, x0 = 0, x1 = 0;
      for (let q = i; q <= j; q++) { const u = P[q].t - m, uu = u * u; s1 += u; s2 += uu; s3 += uu * u; s4 += uu * uu; y0 += P[q].y; y1 += P[q].y * u; y2 += P[q].y * uu; x0 += P[q].x; x1 += P[q].x * u; }
      const D = k * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s3 * s2) + s2 * (s1 * s3 - s2 * s2); if (Math.abs(D) < 1e-9) continue;
      const c = (y0 * (s2 * s4 - s3 * s3) - s1 * (y1 * s4 - s3 * y2) + s2 * (y1 * s3 - s2 * y2)) / D, b = (k * (y1 * s4 - y2 * s3) - y0 * (s1 * s4 - s3 * s2) + s2 * (s1 * y2 - s2 * y1)) / D, a = (k * (s2 * y2 - s3 * y1) - s1 * (s1 * y2 - s2 * y1) + y0 * (s1 * s3 - s2 * s2)) / D;
      const hh = this.krop(P, i, j), g = (2 * a) / hh; if (g < 3.4 || g > 9.5) continue;
      const vx = (k * x1 - s1 * x0) / (k * s2 - s1 * s1), cx = (x0 - vx * s1) / k, tt = -b / (2 * a); if (tt < 0.12 || tt > d) continue;
      const top = c + b * tt + a * tt * tt, rise = (c - top) / hh, fald = (P[j].y - top) / hh; if (rise < 0.3 || fald < 0.12) continue;
      let e = 0; for (let q = i; q <= j; q++) { const u = P[q].t - m; e += (P[q].y - (c + b * u + a * u * u)) ** 2 + 0.5 * (P[q].x - (cx + vx * u)) ** 2; } e = Math.sqrt(e / k); if (e > 0.09 * hh + 0.6) continue;
      const v = d - (2 * e) / hh; if (!best || v > best.v) best = { v, i, j, a: P[i].t, b: P[j].t, h: hh, e: e / hh, g, rise, top: { t: m + tt, x: cx + vx * tt, y: top }, f: { m, a, b, c, cx, vx } };
    }
    if (!best) return null;
    // tilløbet: samme spor før svævet, og eventuelt et tidligere spor, der sluttede lige dér (kort skjult af en anden)
    let R = P.slice(0, best.i + 1).map((p) => ({ t: p.t, x: p.x, y: p.y, h: p.h }));
    for (let n2 = 0; n2 < 3; n2++) { const f = R[0], d = (this.doede || []).filter((q) => q !== s).map((q) => [q.p[q.p.length - 1], q]).filter(([p]) => f.t - p.t > 0 && f.t - p.t < 0.6 && Math.hypot(p.x - f.x, p.y - f.y) < best.h * (0.5 + 3.5 * (f.t - p.t))).sort((a, b) => b[0].t - a[0].t)[0]; if (!d) break; R = d[1].p.map((p) => ({ t: p.t, x: p.x, y: p.y, h: p.h })).concat(R); }
    best.til = R.filter((p) => p.t > best.a - 6); const last = P[best.j]; best.slut = { x: last.x, y: last.y, h: last.h }; best.kant = this.kant(P, best); best.id = s.id; return best;
  }
  krop(P, i, j) { const f = P.slice(Math.max(0, i - 20), i + 1).map((p) => p.h).sort((a, b) => a - b), g = P.slice(i, j + 1).map((p) => Math.max(p.h, p.w * 0.9)).sort((a, b) => a - b), q = (l, z) => l[Math.floor((l.length - 1) * z)]; return f.length > 8 ? Math.max(q(f, 0.6), 0.8 * q(g, 0.7)) : Math.max(5, q(g, 0.7)); }
  kant(P, b) { const q = P.slice(b.i), s = q.slice(Math.floor(q.length * 0.65)); // siderne og bunden kun i den sidste del: det er landingen, der skal være med
    return { v: s.some((p) => p.x0 <= 1), h: s.some((p) => p.x1 >= W - 2), o: q.some((p) => p.y0 <= 1), n: s.some((p) => p.y1 >= H - 2) }; }
}

// ---------- 2) Fra svæv til steder og felter ----------
const god = (v) => { const r = v.til, l = r[r.length - 1] || v.slut, a = r.find((p) => p.t > l.t - 1) || l, frem = Math.hypot(l.x - a.x, l.y - a.y) / v.h; v.frem = frem; v.voks = l.h / (a.h || l.h); return v.b - v.a >= 0.75 && v.rise >= 0.55 && v.h >= 8 && v.e < 0.13 && (frem >= 0.4 || Math.abs(v.f.vx) / v.h >= 0.5 || v.voks > 1.25); };
const paa = (v, t) => { const u = t - v.f.m; return { x: v.f.cx + v.f.vx * u, y: v.f.c + v.f.b * u + v.f.a * u * u }; };
// Samme redskab: samme afsæt, samme landing og samme størrelse i billedet (afstanden til kameraet)
function ens(a, b) { const h = (a.h + b.h) / 2, r = a.h / b.h, p = paa(a, a.a), q = paa(b, b.a); return r > 0.68 && r < 1.47 && Math.hypot(p.x - q.x, (p.y - q.y) * 0.8) < 0.95 * h && Math.abs(a.top.x - b.top.x) < 0.95 * h && Math.abs(a.gulv - b.gulv) < 0.45 * h; }
function steder(l) {
  const G = []; for (const v of l) { if (!god(v)) continue; const p = paa(v, v.a); v.gulv = Math.max(p.y, paa(v, v.b).y) + 0.5 * v.h; const g = G.map((q) => [q.v.filter((w) => ens(v, w)).length / q.v.length, q]).filter((q) => q[0] >= 0.5).sort((a, b) => b[0] - a[0])[0]; if (g) g[1].v.push(v); else G.push({ v: [v] }); }
  return G.map((g) => { const m = (f) => med(g.v.map(f)); return { v: g.v, n: g.v.length, x: m((v) => paa(v, v.a).x) / W, y: m((v) => paa(v, v.a).y) / H, h: m((v) => v.h) / H, tx: m((v) => v.top.x) / W, ty: m((v) => v.top.y) / H, lx: m((v) => paa(v, v.b).x) / W, gulv: m((v) => v.gulv) / H }; });
}
// Luftfeltet: dér, hvor kroppen er tydeligt højere end i løbet
function luft(st) {
  let x0 = W, x1 = 0, y0 = H, y1 = 0; for (const v of st.v) { const g = v.top.y + 0.65 * (Math.min(paa(v, v.a).y, paa(v, v.b).y) - v.top.y); for (let t = v.a; t <= v.b; t += 0.03) { const p = paa(v, t); if (p.y > g) continue; x0 = Math.min(x0, p.x - 0.28 * v.h); x1 = Math.max(x1, p.x + 0.28 * v.h); y0 = Math.min(y0, p.y - 0.55 * v.h); y1 = Math.max(y1, p.y + 0.2 * v.h); } }
  return { x0: kl(x0 / W), y0: kl(y0 / H), x1: kl(x1 / W), y1: kl(y1 / H) };
}
// Banen: fra tilløbet til landingen, med lidt luft over
function bane(st) {
  const S = [], E = []; for (const v of st.v) { const r = v.til.filter((p) => p.t > v.a - 3.4), a = r[0]; if (a && r.length > 10) S.push({ x: a.x, y: a.y, h: med(r.slice(0, 12).map((p) => p.h)) }); const e = paa(v, v.b); E.push({ x: e.x, y: Math.max(e.y, paa(v, v.a).y), h: v.h }); }
  if (!S.length) return null; const mi = (l) => ({ x: med(l.map((p) => p.x)), y: med(l.map((p) => p.y)), h: med(l.map((p) => p.h)) }), a = mi(S), b = mi(E); let l = Math.hypot(b.x - a.x, b.y - a.y); if (l < 1.5 * b.h) return null; b.x += ((b.x - a.x) / l) * 0.8 * b.h; b.y += ((b.y - a.y) / l) * 0.8 * b.h; l += 0.8 * b.h; // lidt ekstra i landingen: nogle når længere end prøvespringet
  let nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l; if (ny < 0 || (Math.abs(ny) < 0.05 && nx < 0)) { nx = -nx; ny = -ny; } // n peger ned i billedet
  const c = (p, k) => ({ x: kl((p.x + nx * k * p.h) / W), y: kl((p.y + ny * k * p.h) / H) }); return { type: 'lane', pts: [c(a, 0.55), c(a, -0.75), c(b, 0.6), c(b, -1.3)] };
}

// ---------- 3) Filter: bevægelsen skal følge prøvespringets bane i samme takt ----------
// For hvert billede spørges: var der bevægelse dér, hvor en springer skulle være, på hvert tidspunkt af tilløb og svæv, og ikke bagefter eller før?
// Folk, der går forbi, står i feltet eller springer på naboredskabet, rammer nogle af stederne, men ikke i den rækkefølge.
const DT = 1 / 15, F = { diff: 16, ring: 130, far: [0.8, 0.9, 1, 1.12, 1.25], svaev: [0.8, 0.9, 1, 1.1], skub: [-0.6, -0.33, 0.33, 0.6], fyld: 0.2, top: 0.6, side: [[-0.7, 0], [0.7, 0], [-1.3, 0], [1.3, 0], [0, 0.8], [0, -0.8]], bane: [0.6, 0.7, 0.8, 0.9, 1, 1.12, 1.25, 1.4, 1.6] };
function skabelon(v, slags) { // bruges også efter genstart: kun tal, ingen billeder
  const r = v.til, P = [], til = slags === 'lane' ? 3.0 : 1.0, D = v.b - v.a, a = paa(v, v.a), b = paa(v, v.b), n = Math.max(4, Math.round(D / DT));
  for (let u = -til; u < -0.02; u += DT) { const l = r.filter((p) => Math.abs(p.t - (v.a + u)) < 0.09); if (l.length) P.push([+u.toFixed(3), +(l.reduce((s, p) => s + p.x, 0) / l.length).toFixed(1), +(l.reduce((s, p) => s + p.y, 0) / l.length).toFixed(1), +med(l.map((p) => p.h)).toFixed(1)]); }
  const S = []; for (let i = 0; i <= n; i++) { const k = i / n, p = paa(v, v.a + k * D); S.push([+k.toFixed(3), +p.x.toFixed(1), +(p.y - (a.y + (b.y - a.y) * k)).toFixed(1), +(a.y + (b.y - a.y) * k).toFixed(1)]); }
  return { P, S, D: +D.toFixed(3), h: +v.h.toFixed(1), slags };
}
class Filter {
  constructor() { this.nulstil(); }
  nulstil() { this.R = []; this.g0 = null; this.lige = false; this.st = new Map(); }
  billede(g, t) { // integralbillede af det, der har flyttet sig siden sidst
    if (this.R.length && t < this.R[this.R.length - 1].t) this.nulstil();
    this.lige = !this.lige; if (!this.lige) return false; const g0 = this.g0; this.g0 = g; if (!g0) return false;
    const I = this.R.length >= F.ring ? this.R.shift().I : new Uint16Array((W + 1) * (H + 1)); let q = W + 2;
    for (let y = 0; y < H; y++, q++) { let r = 0; for (let x = 0, k = y * W; x < W; x++, k++, q++) { if (Math.abs(g[k] - g0[k]) > F.diff) r++; I[q] = I[q - W - 1] + r; } }
    this.R.push({ t, I }); return true;
  }
  idx(t) { const R = this.R, n = R.length; let i = Math.round(n - 1 - (R[n - 1].t - t) / DT); i = Math.max(0, Math.min(n - 1, i)); while (i > 0 && R[i].t > t + DT / 2) i--; while (i < n - 1 && R[i].t < t - DT / 2) i++; return Math.abs(R[i].t - t) <= DT ? i : -1; }
  tael(i, x, y, h) { const I = this.R[i].I, x0 = Math.max(0, Math.round(x - 0.32 * h)), x1 = Math.min(W, Math.round(x + 0.32 * h)), y0 = Math.max(0, Math.round(y - 0.48 * h)), y1 = Math.min(H, Math.round(y + 0.48 * h)); if (x1 - x0 < 2 || y1 - y0 < 2) return -1; const w = W + 1; return (I[y1 * w + x1] - I[y0 * w + x1] - I[y1 * w + x0] + I[y0 * w + x0]) / ((x1 - x0) * (y1 - y0)); }
  // hvor godt passer billederne på skabelonen, hvis svævet sluttede til tiden te. dx, dy: samme bane forskudt (i kropshøjder)
  maal(S, te, fr, fs, d = 0, dx = 0, dy = 0) {
    const ta = te - S.D * fs + d; let r = 0, rn = 0, s = 0, sn = 0, o = 0, on = 0;
    for (const [u, x, y, h] of S.P) { const i = this.idx(ta + u * fr); if (i < 0) continue; const c = this.tael(i, x + dx * h, y + dy * h, h); if (c < 0) continue; r += Math.min(1, c / F.fyld); rn++; }
    for (const [k, x, up, y0] of S.S) { const i = this.idx(ta + k * S.D * fs); if (i < 0) continue; const c = this.tael(i, x + dx * S.h, y0 + up * fs * fs + dy * S.h, S.h * 0.9); if (c < 0) continue; s += Math.min(1, c / F.fyld); sn++; if (k > 0.25 && k < 0.8) { o += Math.min(1, c / F.fyld); on++; } }
    return [rn > 2 ? r / rn : -1, sn ? s / sn : 0, on ? o / on : 1];
  }
  bedst(S, te) {
    const tom = { c: 0, a: [0, 0], off: [0, 0], sk: 0 }; if (this.maal(S, te, 1, 1)[1] < 0.25) return tom; let b = null; // langt fra: spar regnearbejdet
    for (const fs of F.svaev) for (const fr of S.P.length ? F.far : [1]) { const a = this.maal(S, te, fr, fs), s = a[1] + (a[0] < 0 ? a[1] : a[0]); if (a[2] >= F.top && (!b || s > b.s)) b = { s, a, fr, fs }; } if (!b) return tom; // toppen af svævet skal være ramt: dér er der ingen, der bare løber forbi
    const sam = (a) => (a[0] < 0 ? 2 * a[1] : a[0] + a[1]), o = F.skub.map((d) => this.maal(S, te, b.fr, b.fs, d)); b.off = [o.reduce((s, x) => s + Math.max(0, x[0]), 0) / o.length, o.reduce((s, x) => s + x[1], 0) / o.length];
    b.c = b.a[0] < 0 ? 2 * (b.a[1] - b.off[1]) : b.a[0] - b.off[0] + b.a[1] - b.off[1]; if (b.c < 0.3) return b;
    b.sk = Math.max(...F.side.map(([x, y]) => sam(this.maal(S, te, b.fr, b.fs, 0, x, y)))); b.sam = sam(b.a); return b; // sk: passer en forskudt bane bedre, er det naboen
  }
  // Bane: samme vej, men farten og antallet af håndspring varierer, så her følges kun vejen (to stykker med hver sin fart)
  vej(S) { if (S.vej) return S.vej; const L = S.P.map(([, x, y, h]) => [x, y, h]).concat(S.S.map(([, x, up, y0]) => [x, y0 + 0.5 * up, S.h])), D = [0]; for (let i = 1; i < L.length; i++) D.push(D[i - 1] + Math.hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1])); const tot = D[D.length - 1] || 1, V = []; for (let k = 0; k < 24; k++) { const d = (tot * k) / 23; let i = D.findIndex((q) => q >= d); if (i < 1) i = 1; const f = (d - D[i - 1]) / (D[i] - D[i - 1] || 1); V.push([0, 1, 2].map((q) => L[i - 1][q] + (L[i][q] - L[i - 1][q]) * f)); } Object.defineProperty(S, 'vej', { value: V, enumerable: false }); Object.defineProperty(S, 'tid', { value: S.D - (S.P[0] ? S.P[0][0] : 0), enumerable: false }); return V; }
  bedstBane(S, te) {
    const V = this.vej(S), T = S.tid, seg = (a, b, tb, f, d, dx) => { let s = 0, n = 0; for (let k = b; k >= a; k--) { const i = this.idx(tb - ((b - k) / 23) * T * f + d); if (i < 0) continue; const [x, y, h] = V[k], c = this.tael(i, x + dx * h, y, h * 1.15); if (c < 0) continue; s += Math.min(1, c / F.fyld); n++; } return n > 5 ? s / n : -1; };
    let b2 = null; for (const f of F.bane) { const s = seg(12, 23, te, f, 0, 0); if (!b2 || s > b2.s) b2 = { s, f }; } if (b2.s < 0.35) return { c: 0, a: [0, 0], off: [0, 0], sk: 0 };
    const tm = te - (12 / 23) * T * b2.f; let b1 = null; for (const f of F.bane) { if (f / b2.f > 1.7 || b2.f / f > 1.7) continue; const s = seg(0, 11, tm, f, 0, 0); if (!b1 || s > b1.s) b1 = { s, f }; }
    const o = F.skub.map((d) => [seg(0, 11, tm, b1.f, d, 0), seg(12, 23, te, b2.f, d, 0)]), m = (k) => o.reduce((s, x) => s + Math.max(0, x[k]), 0) / o.length, r = { a: [b1.s, b2.s], off: [m(0), m(1)], fr: b1.f, fs: b2.f }; r.c = b1.s < 0 ? 2 * (b2.s - r.off[1]) : b1.s - r.off[0] + b2.s - r.off[1]; r.sam = Math.max(0, b1.s) + b2.s; r.sk = Math.max(...[-0.9, 0.9].map((x) => Math.max(0, seg(0, 11, tm, b1.f, 0, x)) + seg(12, 23, te, b2.f, 0, x))); r.varer = (12 / 23) * T * (b1.f + b2.f); return r;
  }
}

// Vagten afgør, om en top i filteret er et spring på det valgte redskab. Den venter et øjeblik, så sporeren også når at se svævet færdigt.
const V = { air: { c: 0.8, m: 0.1, ven: 1.3, mel: 1.8 }, lane: { c: 0.75, m: 0.1, ven: 1.6, mel: 2.6 }, forsinket: { air: 0.1, lane: 0.65 } };
class Vagt {
  constructor(sp, fi) { this.sp = sp; this.fi = fi; this.nulstil(); }
  nulstil() { this.Q = new Map(); this.sidst = new Map(); this.H = new Map(); this.fra = []; }
  // z.f = { slags, S: [skabeloner] }. Giver { a, b } når et spring er sikkert.
  trin(z, t) {
    const f = z.f, R = V[f.slags], te = t - V.forsinket[f.slags]; let q = this.Q.get(z); if (!q) this.Q.set(z, (q = [])); let b = null;
    for (const S of f.S) { const r = f.slags === 'lane' ? this.fi.bedstBane(S, te) : this.fi.bedst(S, te); if (!b || r.c > b.c) b = { ...r, S }; }
    let h = this.H.get(z); if (!h) this.H.set(z, (h = [])); h.push([te, b.c]); if (h.length > 150) h.shift();
    if (b.c > R.c * 0.6) q.push({ te, ...b }); if (!q.length) return null;
    let top = q[0]; for (const x of q) if (x.c > top.c) top = x; if (t < top.te + R.ven) return null;
    const uge = q.filter((x) => Math.abs(x.te - top.te) < R.mel), foer = uge.find((x) => x.c > 0.92 * top.c) || top; this.Q.set(z, q.filter((x) => x.te > top.te + R.mel * 0.5)); // tidligste næsten lige så gode top
    const x = foer.sam ? foer : top; if (x.te - (this.sidst.get(z) ?? -99) < R.mel) return null;
    const dom = this.doem(f, x, R); if (dom !== 'ja') { if (x.c > R.c) this.fra.push({ t: x.te, dom }); return null; }
    this.sidst.set(z, x.te); const D = f.slags === 'lane' ? x.varer : x.S.D * x.fs; return { a: x.te - D, b: x.ende, c: x.c, m: x.sam - x.sk, x };
  }
  doem(f, x, R) {
    const S = x.S, D = S.D * (f.slags === 'lane' ? 1 : x.fs), a = x.te - D; let egen = false, nabo = false; x.ende = x.te + (f.slags === 'lane' ? 1 : 0.1);
    for (const v of this.sp.svaev) {
      if (Math.min(v.b, x.te) - Math.max(v.a, a) < 0.3) continue;
      if (f.S.some((s) => this.ens(s, v))) { egen = true; x.ende = Math.max(x.ende, v.b + 0.1); continue; }
      if (!god(v)) continue; let n = 0, i = 0; for (const [k, sx, up, y0] of S.S) { const u = a + k * D; if (u < v.a || u > v.b) continue; n++; const p = paa(v, u); if (Math.abs(p.x - sx) < 0.6 * S.h && Math.abs(p.y - (y0 + up)) < 0.75 * S.h) i++; } if (n > 3 && i / n >= 0.4) nabo = true;
    }
    if (egen && x.c > R.c * 0.6) return 'ja'; if (nabo) return 'nabo'; return x.c > R.c && x.sam - x.sk > R.m ? 'ja' : 'svag';
  }
  ens(s, v) { const a = s.S[0], b = s.S[s.S.length - 1], p = paa(v, v.a), r = v.h / s.h, h = (v.h + s.h) / 2, m = s.S[s.S.length >> 1], bane = s.slags === 'lane'; return r > 0.68 && r < 1.47 && Math.hypot(p.x - a[1], (p.y - a[2] - a[3]) * 0.8) < (bane ? 2.6 : 0.95) * h && Math.abs(v.top.x - m[1]) < (bane ? 2.6 : 0.95) * h && Math.abs(Math.max(p.y, paa(v, v.b).y) + 0.5 * v.h - Math.max(a[3], b[3]) - 0.5 * s.h) < 0.45 * h; }
}

// ---------- Er iPad'en blevet skubbet? ----------
// Rummets kanter (kun retning, 9 værdier i et 96x54-net, ingen billeder) huskes, når feltet godkendes, og sammenlignes hvert 3. sekund.
const KW = 96, KH = 54;
function kanter(bg) {
  const q = new Float32Array(KW * KH), gx = new Float32Array(KW * KH), gy = new Float32Array(KW * KH), m = []; for (let y = 0; y < KH; y++) for (let x = 0; x < KW; x++) { const k = y * 2 * W + x * 2; q[y * KW + x] = (bg[k] + bg[k + 1] + bg[k + W] + bg[k + W + 1]) / 4; }
  for (let y = 1; y < KH - 1; y++) for (let x = 1; x < KW - 1; x++) { const k = y * KW + x; gx[k] = q[k + 1] - q[k - 1]; gy[k] = q[k + KW] - q[k - KW]; m.push(Math.hypot(gx[k], gy[k])); }
  const th = Math.max(5, m.sort((a, b) => a - b)[Math.floor(m.length * 0.72)]); let s = ''; for (let k = 0; k < KW * KH; k++) s += Math.hypot(gx[k], gy[k]) < th ? '0' : 1 + ((Math.round((Math.atan2(gy[k], gx[k]) / Math.PI) * 4) + 8) % 8); return s;
}
function skub(a, b) { // hvor langt b er flyttet i forhold til a (andel af billedet), og hvor sikkert
  const A = [], B = Uint8Array.from(b, (c) => +c); for (let k = 0; k < a.length; k++) if (a[k] !== '0') A.push([k % KW, (k / KW) | 0, +a[k]]); if (A.length < 80) return { dx: 0, dy: 0, s: 0, s0: 0 };
  const m = (dx, dy) => { let r = 0, n = 0; for (const [x, y, c] of A) { const u = x + dx, v = y + dy; if (u < 1 || v < 1 || u >= KW - 1 || v >= KH - 1) continue; n++; const q = B[v * KW + u]; if (q === c) r++; else if (q && (q - c === 1 || c - q === 1 || Math.abs(q - c) === 7)) r += 0.5; } return n > A.length * 0.35 ? r / n : 0; };
  let best = { s: -1 }; for (let dy = -16; dy <= 16; dy++) for (let dx = -30; dx <= 30; dx++) { const s = m(dx, dy); if (s > best.s) best = { s, dx, dy }; } return { dx: best.dx / KW, dy: best.dy / KH, s: best.s, s0: m(0, 0) };
}
const flytSkab = (S, dx, dy) => ({ ...S, P: S.P.map(([u, x, y, h]) => [u, +(x + dx * W).toFixed(1), +(y + dy * H).toFixed(1), h]), S: S.S.map(([k, x, up, y0]) => [k, +(x + dx * W).toFixed(1), up, +(y0 + dy * H).toFixed(1)]) });
const flyt = (z, dx, dy) => { const o = z.type === 'lane' ? { ...z, pts: z.pts.map((p) => ({ x: kl(p.x + dx), y: kl(p.y + dy) })) } : { ...z, x0: kl(z.x0 + dx), x1: kl(z.x1 + dx), y0: kl(z.y0 + dy), y1: kl(z.y1 + dy) }; if (z.f) o.f = { ...z.f, S: z.f.S.map((s) => flytSkab(s, dx, dy)) }; return o; };

// ---------- Er landingen og toppen med i billedet? ----------
// Et svæv, der løber ud over kanten, regnes færdigt som kastebane. Svaret er, hvilken vej iPad'en skal drejes (set fra den, der kigger på skærmen).
function kantvarsel(L, spejl) {
  const l = L.filter((v) => v.rise > 0.4 && v.h >= 8).slice(-6); if (!l.length) return null; const R = { h: 0, v: 0, o: 0, n: 0 }, ud = { h: [], v: [], o: [], n: [] };
  for (const v of l) { const te = Math.max(v.b, 2 * v.top.t - v.a), p = paa(v, te), k = (s, d) => { if (d > 0) { R[s]++; ud[s].push(d); } }; k('h', Math.max(p.x + 0.35 * v.h - W, v.kant.h ? 1 : 0)); k('v', Math.max(0.35 * v.h - p.x, v.kant.v ? 1 : 0)); k('n', Math.min(p.y, paa(v, v.a).y + 0.4 * v.h) + 0.45 * v.h - H); k('o', 0.5 * v.h - v.top.y); }
  const nok = (s) => R[s] >= Math.max(1, l.length * 0.5), gr = (s) => Math.max(5, Math.round(((med(ud[s]) / W) * 62 + 4) / 5) * 5), O = []; const hv = { h: spejl ? 'venstre' : 'højre', v: spejl ? 'højre' : 'venstre' };
  if (nok('o') && nok('n')) O.push({ s: 'on', hvad: 'Hverken toppen af springet eller landingen er med', gør: 'Flyt iPad\'en længere væk' }); else if (nok('o')) O.push({ s: 'o', hvad: 'Toppen af springet er ikke med', gør: `Vip iPad'en ca. ${gr('o')}° opad` }); else if (nok('n')) O.push({ s: 'n', hvad: 'Landingen er ikke med', gør: `Vip iPad'en ca. ${gr('n')}° nedad` });
  for (const s of ['h', 'v']) if (nok(s)) O.push({ s, hvad: 'Landingen er ikke med', gør: `Drej iPad'en ca. ${gr(s)}° mod ${hv[s]}` }); return O.length ? O : null;
}

// ---------- Motoren, som app.js kalder for hvert billede ----------
class Motor {
  constructor() { this.sp = new Sporer(); this.fi = new Filter(); this.va = new Vagt(this.sp, this.fi); this.R = new Map(); this.ny = false; this.sprunget = 0; this.ref = ''; this.sk = null; this.skN = 0; this.skT = 0; this.ryk = -1e9; }
  egen(z) { return !!(z && z.f && z.f.til !== false); }
  billede(t, g, uro) { // uro: hele billedet ændrede sig (iPad'en flyttes)
    if (this.t != null && (t < this.t || t - this.t > 2)) this.forfra(); this.t = t;
    if (uro) { this.forfra(); this.sp.svaev = []; this.ryk = t; } // set fra et nyt sted passer de gamle spring ikke
    this.sp.trin(g, t); this.ny = this.fi.billede(g, t); if (t - this.skT > 3 && t - this.ryk > 1.5) { this.skT = t; this.tjek(); }
  }
  forfra() { const sv = this.sp.svaev; this.sp.nulstil(); this.sp.svaev = sv; this.fi.nulstil(); this.va.nulstil(); this.R.clear(); }
  hvil() { this.va.nulstil(); this.R.clear(); }
  tjek() { if (!this.ref || !this.sp.bg) { this.sk = null; return; } const r = skub(this.ref, kanter(this.sp.bg)), flyttet = (Math.abs(r.dx) >= 0.02 || Math.abs(r.dy) >= 0.035) && r.s > r.s0 * 1.25 && r.s > 0.3, andet = r.s < 0.22; const k = flyttet ? 'skub' : andet ? 'andet' : ''; this.skN = k && k === this.skK ? this.skN + 1 : k ? 1 : 0; this.skK = k; this.sk = k && this.skN >= 2 ? { k, dx: r.dx, dy: r.dy } : null; }
  trin(z, t, diff, sens, passing) {
    const r = this.ny ? this.va.trin(z, t) : null, q = this.R.get(z) || { n: 0, ko: [], sidst: [] }; this.R.set(z, q); if (r) { q.sidst.push(r); while (q.sidst.length > 4) q.sidst.shift(); return r; }
    if (z.type === 'lane') return null; // tæl bevægelse i luftfeltet, der ville have givet et klip før (vises som "sprunget over")
    let c = 0, n = 0; const x0 = Math.floor(z.x0 * W), x1 = Math.ceil(z.x1 * W), y0 = Math.floor(z.y0 * H), y1 = Math.ceil(z.y1 * H); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { n++; c += diff[y * W + x]; } const over = !passing && n && (c / n) * 100 > sens;
    q.frac = n ? ((c / n) * 100) / sens : 0; q.n = over ? q.n + 1 : 0; if (!q.a) { if (q.n >= 2) q.a = { a: t - 0.1, b: t }; } else { if (over) q.a.b = t; if (passing || t - q.a.a > 8) q.a = null; else if (t - q.a.b > 0.7) { if (q.a.b - q.a.a >= 0.25 && q.a.b - q.a.a <= 6) q.ko.push(q.a); q.a = null; } }
    while (q.ko.length && t - q.ko[0].b > 1.9) { const k = q.ko.shift(); if (!q.sidst.some((r) => Math.min(r.b, k.b) - Math.max(r.a, k.a) > -0.8)) this.sprunget++; }
    while (this.va.fra.length > 200) this.va.fra.shift(); return null;
  }
}

// ---------- 4) Kort dansk besked -> redskab og placering ----------
const RED = { bane: 'Bane', airtrack: 'Airtrack', trampet: 'Trampet', maatte: 'Måtte' };
const ORD = { // skrevet uden æøå; stavefejl fanges af afstand()
  bane: 'bane banen baner banerne tumblingbane tumblingbanen tumbling tumling tumble springbane springbanen fiberbane fiberbanen fibertumbling gulvbane gulvbanen',
  airtrack: 'airtrack airtracken airtracket airtracks airtrak luftbane luftbanen luftmatte luftmatten airfloor',
  trampet: 'trampet trampetten trampetter trampetterne trampet trampolin trampolinen trampoline trampoliner trampolinerne minitramp minitrampen minitrampolin tramp trampen trampe tramper',
  maatte: 'matte matten matter matterne madras madrassen madrasser springmatte springmatten',
  v: 'venstre venstra', h: 'hojre hojra', m: 'midter midterste midterst midten midt mellemste mellemst centrale midtfor midte',
  f: 'forreste forrest naermeste naermest taetteste taettest foran', b: 'bagerste bagerst fjerneste fjernest bagved bagest bageste laengst',
  y: 'yderste yderst', alle: 'alle samtlige allesammen', begge: 'begge',
  n1: 'forste 1 1. en et etteren', n2: 'anden andet 2 2. to toer toeren', n3: 'tredje tredie 3 3. tre treer treeren', n4: 'fjerde 4 4. fire firer fireren',
  nr: 'nr nummer nr.', ikke: 'ikke undtagen ingen hverken uden', og: 'og samt plus baade bade', men: 'men kun blot nej', eller: 'eller', fra: 'fra', nu: 'forst', saa: 'sa derefter bagefter senere',
};
const LEX = new Map(); for (const k in ORD) for (const w of ORD[k].split(' ')) if (!LEX.has(w)) LEX.set(w, k);
const STOP = new Set('bare bade vane mand mande dame damer have haver mat mere maske mest mener hopper springer starter stort store trampede sidste side siden fast efter under over alene anderledes midlertidigt hos form'.split(' '));
const glat = (s) => String(s || '').toLowerCase().replace(/aa|å/g, 'a').replace(/ø|oe|ö/g, 'o').replace(/æ|ä/g, 'ae').replace(/[’'`´]/g, '').replace(/air[\s-]+(track|trak|floor)/g, 'air$1').replace(/luft[\s-]+(bane|matte)/g, 'luft$1').replace(/tumbl?ing[\s-]+(bane)/g, 'tumbling$1').replace(/mini[\s-]+tramp/g, 'minitramp').replace(/laengst (til|mod) /g, '$1 ').replace(/\b(midter|venstre|hojre)-?(ban|tramp|airt|matt)/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2').replace(/(\d)\./g, '$1 ');
function afstand(a, b) { // Damerau-Levenshtein: ét forkert, manglende, ekstra eller byttet bogstav = 1
  if (Math.abs(a.length - b.length) > 2) return 9; const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) { d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); }
  return d[a.length][b.length];
}
function ordtype(w) {
  if (LEX.has(w)) return [LEX.get(w), 0]; if (STOP.has(w) || w.length < 4 || /\d/.test(w)) return null;
  let best = null; for (const [l, k] of LEX) { if (l.length < 4 || (l.length === 4 && l !== 'bane') || (l[0] !== w[0] && l.length < 6)) continue; const d = afstand(w, l); if (d <= (l.length >= 8 && w.length >= 7 ? 2 : 1) && (!best || d < best[1])) best = [k, d]; }
  return best;
}
const STED = { v: 'venstre', h: 'højre', m: 'midterste', f: 'forreste', b: 'bagerste' }, NTE = ['', 'første', 'anden', 'tredje', 'fjerde'];
function navn(i) { const r = RED[i.red]; if (i.alle) return `${{ bane: 'Alle baner', airtrack: 'Alle airtracks', trampet: 'Alle trampetter', maatte: 'Alle måtter' }[i.red]}`; if (i.nr) return `${r} nr. ${i.nr}${i.fra ? ` fra ${STED[i.fra]}` : ''}`; return i.sted ? `${r}, ${STED[i.sted]}` : r; }
function forstaa(txt, sidst) {
  let tx = glat(txt).replace(/\b(i stedet for|faerdige? med|faerdig med|stopper med|slut med) (den |det |de )?([a-z]+)/g, ' , '), ved = null; tx = tx.replace(/\b(ved siden af|til (?:venstre|hojre) for|over for|ud for|foran|bag ved|bagved|bag|ved) (den |det |de )?([a-z]+)/g, (a, o, _, r) => { const q = ordtype(r); return q && q[0] in RED ? ((ved = RED[q[0]]), '') : a; }); // "ved siden af banen" siger ikke, hvad de springer på
  const T = (tx.match(/[a-z]+|\d+|,/g) || []).map((w) => ({ w, k: w === ',' ? ',' : (ordtype(w) || [null])[0], d: (ordtype(w) || [0, 0])[1] })), isR = (k) => k in RED, ud = { items: [], tvivl: '', valg: [], tekst: '' };
  let cur = {}, neg = false, stop = false, tal = 0; const L = [], push = () => { if (cur.red || cur.sted || cur.nr || cur.alle || cur.y || cur.begge) { L.push({ ...cur, neg }); } cur = {}; };
  for (let i = 0; i < T.length && !stop; i++) {
    const { k, w } = T[i], nx = T[i + 1] || {}, pv = T[i - 1] || {};
    if (!k) continue;
    if (k === 'ikke') { push(); neg = true; }
    else if (k === 'men') { push(); neg = false; }
    else if (k === ',' || k === 'og') { push(); if (k === ',' && nx.k !== 'og') neg = neg && isR((T[i + 2] || {}).k) && false; }
    else if (k === 'eller') { push(); ud.eller = !neg; }
    else if (k === 'saa' && w !== 'sa' && cur.red && L.some((x) => !x.neg)) { ud.senere = RED[cur.red]; cur = {}; stop = true; } // "trampet og tager bane bagefter"
    else if (k === 'saa') { if (w === 'sa' ? T.some((q, j) => j < i && q.k === 'nu') : L.length || cur.red) { push(); if (L.some((x) => !x.neg)) { const s = T.slice(i + 1).find((q) => isR(q.k)); if (s) ud.senere = RED[s.k]; stop = true; } } }
    else if (isR(k)) { if (cur.red && cur.red !== k) push(); else if (cur.red && (cur.sted || cur.nr)) push(); cur.red = k; cur.fler = cur.fler || /er(ne)?$/.test(w) || /tracks$/.test(w); }
    else if (k === 'v' || k === 'h' || k === 'm' || k === 'f' || k === 'b') { if (pv.k === 'fra' && cur.nr) { if (k === 'v' || k === 'h') cur.fra = k; } else { if (cur.sted && cur.sted !== k) push(); cur.sted = k; } }
    else if (k === 'alle' || k === 'begge' || k === 'y') { cur[k] = true; }
    else if (k[0] === 'n' && k !== 'nr' && k !== 'nu') { const v = +k[1], tekst = /^(en|et|to|tre|fire)$/.test(w); // "to trampetter" er et antal; "trampet to" og "den anden" er et nummer
      if (cur.alle || (tekst && (nx.k === 'trampet' || nx.k === 'bane' || nx.k === 'airtrack' || nx.k === 'maatte' || nx.k === 'y') && pv.k !== 'nr') || (/^\d$/.test(w) && isR(nx.k) && /er(ne)?$/.test(nx.w) && pv.k !== 'nr')) { if (v > 1) cur.antal = v; }
      else if (tekst && v === 1) { /* "en" er bare et ord */ }
      else if (pv.k === 'nr' || cur.red || nx.k === 'fra' || isR(nx.k) || !tekst) cur.nr = v; }
  }
  push();
  // redskab arves: "den venstre og den højre trampet", og ellers fra sidste besked
  const nej = L.filter((x) => x.neg); let l = L.filter((x) => !x.neg); for (let i = l.length - 1; i >= 0; i--) if (!l[i].red) l[i].red = (l[i + 1] || {}).red || (l.slice(0, i).reverse().find((x) => x.red) || {}).red || (nej.find((x) => x.red) || {}).red || sidst || null;
  // "trampet, den midterste": en placering uden redskab lige efter et redskab uden placering hører sammen
  for (let i = 1; i < l.length; i++) if (l[i].red === l[i - 1].red && !l[i - 1].sted && !l[i - 1].nr && !l[i - 1].alle && (l[i].sted || l[i].nr) && !/ og /.test(` ${glat(txt)} `)) { l[i - 1] = { ...l[i - 1], ...l[i] }; l.splice(i, 1); i--; }
  const it = []; for (const x of l) { const a = { red: x.red }; if (x.y) { it.push({ ...a, sted: 'v' }, { ...a, sted: 'h' }); continue; } if (x.alle || x.begge || (x.fler && !x.sted && !x.nr && !x.antal)) { a.alle = true; if (x.begge) a.antal = 2; if (x.antal) a.antal = x.antal; } else if (x.antal && !x.sted && !x.nr) { a.alle = true; a.antal = x.antal; } else { if (x.sted) a.sted = x.sted; if (x.nr) { a.nr = x.nr; if (x.fra) a.fra = x.fra; } } it.push(a); }
  ud.items = it.filter((a, i) => it.findIndex((b) => JSON.stringify(b) === JSON.stringify(a)) === i).slice(0, 4);
  if (!ud.items.length) { ud.tvivl = nej.length ? 'Hvad springer I så på?' : 'Hvilket redskab springer I på?'; ud.valg = ['Bane', 'Trampet', 'Airtrack', 'Måtte']; }
  else if (ud.items.some((x) => !x.red)) { ud.tvivl = `${ud.items.map((x) => (x.sted ? `Den ${STED[x.sted]}` : `Nr. ${x.nr || ''}`)).join(' og ')}: hvilket redskab?`; ud.valg = ['Bane', 'Trampet', 'Airtrack', 'Måtte']; ud.items = ud.items.filter((x) => x.red); }
  else if (ved) { ud.tvivl = `Står ${ud.items.map(navn).join(' og ')} ved siden af ${ved.toLowerCase()}? Vælg stedet i billedet.`; ud.valg = ud.items.map(navn); }
  else if (ud.eller) { ud.tvivl = 'Hvilken af dem?'; ud.valg = ud.items.map(navn); }
  ud.tekst = ud.items.map(navn).join(' og ') + (ud.senere ? ` (${ud.senere} tager vi bagefter)` : ''); return ud;
}
// Samme redskab kan være set som to steder (kort og langt spring). Til valget tæller det som ét; det med flest spring vises.
function samlet(St) { const ud = []; for (const g of [...St].sort((a, b) => b.n - a.n)) { const o = ud.find((q) => { const h = (q.h + g.h) / 2, r = q.h / g.h; return r > 0.7 && r < 1.43 && Math.abs(q.tx - g.tx) * 16 < 1.3 * h * 9 && Math.abs(q.gulv - g.gulv) < 0.5 * h; }); if (o) o.set += g.n; else ud.push({ ...g, set: g.n }); } const m = Math.max(0, ...ud.map((g) => g.set)); return ud.filter((g) => g.set > 1 || m < 3); }
// Hvilket af de steder, der er set spring på, passer til beskeden? Er der tvivl, vises de med numre, og træneren trykker på det rigtige.
function vaelg(it, St) {
  const n = St.length; if (!n) return { idx: [], spm: '' }; const x = St.map((s, i) => i).sort((a, b) => St[a].tx - St[b].tx), y = St.map((s, i) => i).sort((a, b) => St[b].gulv - St[a].gulv), set = `Jeg har set spring ${n} ${n === 1 ? 'sted' : 'steder'}.`;
  if (it.alle) return { idx: x.slice(0, 4), spm: it.antal && it.antal !== n ? `Jeg har set spring ${n} ${n === 1 ? 'sted' : 'steder'}, ikke ${it.antal}.` : '' };
  if (n === 1) return it.sted || it.nr ? { idx: [], spm: 'Jeg har kun set spring ét sted.' } : { idx: [0], spm: '' }; // det kan være naboens: træneren peger
  const klart = St.every((g) => g.set >= 2) && x.every((k, i) => !i || (St[k].tx - St[x[i - 1]].tx) * 16 > 0.8 * 9 * Math.max(St[k].h, St[x[i - 1]].h)); if (!klart || n < 3) return { idx: [], spm: set }; // med færre end tre set er "midterste" og "højre" gætteri
  const k = it.sted === 'v' ? x[0] : it.sted === 'h' ? x[n - 1] : it.sted === 'f' ? y[0] : it.sted === 'b' ? y[n - 1] : it.sted === 'm' && n === 3 ? x[1] : it.nr && it.nr <= n ? (it.fra === 'h' ? [...x].reverse() : x)[it.nr - 1] : null;
  return k == null ? { idx: [], spm: set } : { idx: [k], spm: '' };
}

// ---------- 5) Betjening: "Opsæt felt" ----------
// api kommer fra app.js: { stage, cam, S, preset, motor, gem, toast, laas, live, tegnSelv, plads, spejl, koerer, klar }
function start(api) {
  const { S, motor } = api, el = (t, x = {}, ...b) => { const e = document.createElement(t); for (const k in x) k === 'on' ? Object.entries(x.on).forEach(([a, f]) => e.addEventListener(a, f)) : k in e && k !== 'role' ? (e[k] = x[k]) : e.setAttribute(k, x[k]); e.append(...b.filter((q) => q != null)); return e; };
  document.head.append(el('style', { textContent: `
.feltP{position:absolute;left:50%;top:var(--s3);transform:translateX(-50%);z-index:4;width:min(720px,calc(100% - 24px));display:grid;gap:var(--s2);padding:var(--s3) var(--s4);background:var(--panel);color:var(--ink);border:1px solid var(--line-2);border-radius:var(--r-box);font-size:var(--fs-s)}
.feltP.ned{top:auto;bottom:var(--s3)}
.feltP .r{display:flex;flex-wrap:wrap;gap:var(--s2);align-items:center}.feltP .r>input{flex:1 1 240px;width:auto}.feltP .r.k>button{flex:1 1 0;min-width:92px;min-height:52px;font-size:var(--fs-m)}
.feltP p{margin:0;line-height:1.35}.feltP .f{font-size:var(--fs-l);font-weight:700}.feltP .adv{padding:var(--s2) var(--s3);border-left:4px solid var(--bad);background:var(--bg);color:var(--ink);font-weight:600}.feltP .hoejre{margin-left:auto}
.feltO{position:absolute;inset:0;width:100%;height:100%;z-index:3;touch-action:none;cursor:crosshair}
.feltB{display:flex;flex-wrap:wrap;gap:var(--s2);align-items:center;padding:var(--s2) var(--s4);background:var(--panel);color:var(--ink);border-top:1px solid var(--line);font-size:var(--fs-s);font-weight:600}.feltB span{flex:1 1 240px}
.feltD{display:flex;flex-wrap:wrap;gap:var(--s2)}` }));
  const o = el('canvas', { className: 'feltO', hidden: true }), cx = o.getContext('2d'), P = el('div', { className: 'feltP', hidden: true, role: 'dialog', 'aria-label': 'Opsæt felt' }), B = el('div', { className: 'feltB', hidden: true, role: 'status' }); api.stage.append(o, P); api.stage.after(B); // beskeden får sin egen række under videoen, så den aldrig dækker
  const D = el('div', { className: 'feltD', role: 'group', 'aria-label': 'Redskaber brugt i dag' }); api.knap.before(D);
  let aaben = false, trin = 1, forst = null, valgt = [], zoner = [], valgte = [], tryk = [], fraT = 0, sig = '', traek = null, bToken = '', skjult = new Set(), dommer = 0;
  // --- panelet ---
  const inp = el('input', { type: 'text', placeholder: 'fx: den midterste trampet', 'aria-label': 'Hvad springer I på?', autocomplete: 'off', enterKeyHint: 'done', maxLength: 120, on: { input: () => { clearTimeout(dommer); dommer = setTimeout(() => laes(inp.value), 350); }, keydown: (e) => { if (e.key === 'Enter') { clearTimeout(dommer); laes(inp.value); if (klar()) { inp.blur(); til2(); } } } } });
  const knap = (t, f, c = '', x = {}) => el('button', { type: 'button', className: c, textContent: t, on: { click: f }, ...x });
  const RK = [['bane', 'Bane'], ['trampet', 'Trampet'], ['airtrack', 'Airtrack'], ['maatte', 'Måtte']], SK = [['v', 'Venstre'], ['m', 'Midterste'], ['h', 'Højre'], ['alle', 'Alle'], ['', 'Kun ét redskab']];
  const rk = RK.map(([k, t]) => knap(t, () => { const i = forst && forst.items.length === 1 ? forst.items[0] : {}; skriv({ ...i, red: k }); })), sk = SK.map(([k, t]) => knap(t, () => { const i = (forst && forst.items[0]) || {}; if (!i.red) { api.toast('Vælg redskabet først'); return; } skriv({ red: i.red, ...(k === 'alle' ? { alle: true } : k ? { sted: k } : {}) }); }));
  const fTxt = el('p', { className: 'f', role: 'status' }), sp = el('p'), adv = el('p', { className: 'adv', hidden: true }), valgR = el('div', { className: 'r' }), videre = knap('Videre', () => til2(), 'acc hoejre'), brug = knap('Brug feltet', () => godkend(), 'acc hoejre'), igen = knap('Se efter igen', () => { fraT = motor.t || 0; valgte = []; zoner = []; tryk = []; sig = ''; }, 'ghost'), ret = knap('Ret beskeden', () => til1(), 'ghost');
  const selv = () => knap('Tegn selv', () => { luk(); api.tegnSelv(); }, 'ghost'), nej = () => knap('Luk', () => luk(), 'ghost'), filt = knap('', () => { const z = S.presets[S.pi].zones.filter((q) => q.f), til = z.some((q) => q.f.til !== false); z.forEach((q) => { q.f = { ...q.f, til: !til }; }); api.gem(); visFilt(); }, 'ghost');
  function visFilt() { const z = api.preset().zones.filter((q) => q.f), til = z.some((q) => q.f.til !== false); filt.hidden = !z.length; filt.setAttribute('aria-pressed', til); filt.textContent = `Hold andre ude: ${til ? 'til' : 'fra'}`; filt.title = `${motor.sprunget} bevægelser i feltet er sprunget over`; }
  const T1 = el('div', { style: 'display:contents' }, el('div', { className: 'r' }, inp, videre), el('div', { className: 'r k', role: 'group', 'aria-label': 'Redskab' }, ...rk), el('div', { className: 'r k', role: 'group', 'aria-label': 'Placering' }, ...sk), fTxt, valgR, el('div', { className: 'r' }, nej(), selv(), filt));
  const f2 = el('p', { className: 'f', role: 'status' }), T2 = el('div', { style: 'display:contents' }, f2, sp, adv, el('div', { className: 'r' }, nej(), ret, igen, selv(), brug)); P.append(T1, T2);
  const tekst = (i) => navn(i).replace(',', '').toLowerCase(); // "trampet midterste" læses igen af forstaa()
  function skriv(i) { inp.value = i.alle ? { bane: 'alle baner', trampet: 'alle trampetter', airtrack: 'alle airtracks', maatte: 'alle måtter' }[i.red] : tekst(i); laes(inp.value); }
  function laes(t) { forst = t.trim() ? forstaa(t) : null; vis1(); }
  const klar = () => !!(forst && forst.items.length && !forst.tvivl);
  function vis1() {
    const i = forst && forst.items.length === 1 ? forst.items[0] : null; rk.forEach((b, k) => b.setAttribute('aria-pressed', !!(forst && forst.items.some((q) => q.red === RK[k][0])))); sk.forEach((b, k) => b.setAttribute('aria-pressed', !!(i && (SK[k][0] === 'alle' ? i.alle : SK[k][0] ? i.sted === SK[k][0] : !i.sted && !i.alle && !i.nr))));
    fTxt.textContent = !forst ? 'Hvad springer I på? Skriv det, eller tryk.' : forst.tvivl || `Forstået: ${forst.tekst}`; videre.disabled = !klar();
    valgR.replaceChildren(...(forst && forst.tvivl && !/redskab|på\?/.test(forst.tvivl) ? forst.valg.map((v) => knap(v, () => { inp.value = v.replace(',', ''); laes(inp.value); })) : [])); visFilt();
  }
  function til1() { trin = 1; T1.hidden = false; T1.style.display = 'contents'; T2.style.display = 'none'; P.classList.remove('ned'); vis1(); }
  function til2() { if (!klar()) return; trin = 2; T1.style.display = 'none'; T2.style.display = 'contents'; P.classList.add('ned'); valgte = []; zoner = []; tryk = []; sig = ''; inp.blur(); }
  function aabn(besked) { if (!api.koerer()) { api.toast('Start kameraet først'); return; } aaben = true; fraT = 0; B.hidden = true; P.hidden = o.hidden = false; T2.style.display = 'none'; til1(); if (besked) { inp.value = besked; laes(besked); } api.live(true); tegn(); }
  function luk() { aaben = false; P.hidden = o.hidden = true; api.live(false); }
  // --- forslaget ---
  const slags = (i, st) => (i.red === 'trampet' ? 'air' : i.red === 'maatte' && !bane(st) ? 'air' : 'lane');
  const lav = (i, st) => { const k = slags(i, st), f = { slags: k, S: st.v.slice(-3).map((v) => skabelon(v, k)) }, z = k === 'lane' ? bane(st) : luft(st); return z && { ...z, f, navn: navn(i) }; };
  function regn() { // to gange i sekundet, mens panelet er åbent
    const nu = motor.sp.svaev.filter((v) => v.b > fraT), St = samlet(steder(nu)), ant = St.reduce((a, g) => a + g.n, 0), it = forst.items; let spm = '', mangler = -1, nyZ = [];
    it.forEach((i, k) => { if (mangler >= 0) return; let idx, q = null; const v = valgte[k];
      if (v && v.p) { idx = St.map((g, j) => [Math.hypot((g.tx - v.p.tx) * 16, (g.ty - v.p.ty) * 9), j]).sort((a, b) => a[0] - b[0]).slice(0, 1).map((x) => x[1]); } else if (v && v.z) { nyZ.push(v.z); return; } else { q = vaelg(i, St); idx = q.idx; }
      if (!idx.length) { mangler = k; spm = q ? q.spm : ''; return; } if (q && q.spm) spm = q.spm; idx.forEach((j) => { const z = lav(i, St[j]); if (z) nyZ.push(i.alle && idx.length > 1 ? { ...z, navn: `${RED[i.red]} ${idx.indexOf(j) + 1}` } : z); else { mangler = k; spm = 'Jeg så springet, men ikke hele tilløbet. Lad én mere springe.'; } }); });
    valgt = St; const ny = St.map((g) => g.n).join() + valgte.length + tryk.length; if (ny !== sig || mangler >= 0) { if (!traek) zoner = nyZ.slice(0, 4); sig = ny; } // rettelser med fingeren bliver stående, til der kommer et nyt spring
    const nav = navn(it[Math.max(0, mangler)]); f2.textContent = mangler < 0 ? `Forslag: ${forst.tekst}` : `${nav}: lad én springe som normalt`; brug.disabled = mangler >= 0 || !zoner.length;
    const gaet = valgte.some((v) => v && v.z), mindst = Math.min(...St.map((g) => g.n));
    sp.textContent = mangler < 0 ? (gaet ? 'Feltet er et gæt ud fra dit tryk. Uden et prøvespring kan det ikke holde andre ude.' : spm || (mindst < 2 ? 'Bygger på ét spring. Et eller to mere gør det sikrere. Træk i hjørnerne for at rette.' : `Bygger på ${ant} spring. Træk i hjørnerne for at rette.`)) : ant ? `${spm} Tryk på det rigtige nummer i billedet, eller lad én springe på ${nav.toLowerCase()}.` : tryk.length ? 'Tryk nu, hvor de lander.' : `Jeg har ikke set et spring endnu. Uden prøvespring: tryk på ${slags(it[Math.max(0, mangler)], { v: [] }) === 'lane' ? 'banens start og derefter landingen' : 'redskabet'} i billedet.`;
    const w = kantvarsel(motor.sp.svaev.filter((v) => v.b > fraT && loes(v)), api.spejl()); adv.hidden = !w; if (w) adv.textContent = w.map((x) => `${x.hvad}. ${x.gør}.`).join(' ');
  }
  function godkend() {
    if (!zoner.length) return; const nv = forst.items.map(navn).join(' + ').slice(0, 40), std = (p) => !p.zones.length || p.zones.every((z) => z.f) || (p.zones.length === 1 && !p.zones[0].type && p.zones[0].x0 === 0.3 && p.zones[0].y1 === 0.37);
    let i = S.presets.findIndex((p) => p.name === nv && std(p)), nr = 2; if (i < 0) { let n = nv; while (S.presets.some((p) => p.name === n)) n = `${nv} ${nr++}`; S.presets.push({ name: n, zones: [] }); i = S.presets.length - 1; } // et felt, træneren selv har tegnet, overskrives aldrig
    S.presets[i].zones = zoner.map((z) => ({ ...z })); S.presets[i].ref = motor.sp.bg ? kanter(motor.sp.bg) : ''; S.presets[i].brugt = dag(); S.pi = i; motor.sprunget = 0; motor.sk = null; motor.hvil(); skjult.clear(); luk(); api.gem(); api.klar(S.presets[i]);
  }
  const loes = (v) => { god(v); return v.rise > 0.4 && v.h >= 8 && v.b - v.a > 0.5 && (v.frem >= 0.6 || Math.abs(v.f.vx) / v.h >= 0.6 || v.voks > 1.3); };
  // --- tegning og fingre ---
  const R = () => api.plads(o.clientWidth, o.clientHeight), ud = (p, r = R()) => [r.x + p.x * r.w, r.y + p.y * r.h], hj = (z) => (z.type === 'lane' ? z.pts : [{ x: z.x0, y: z.y0 }, { x: z.x1, y: z.y0 }, { x: z.x1, y: z.y1 }, { x: z.x0, y: z.y1 }]);
  const form = (z) => { if (z.type !== 'lane') return hj(z); const [a, b, c, d] = z.pts; return [a, b, d, c]; };
  let sidstR = 0; function tegn(tid) {
    if (!aaben) return; requestAnimationFrame(tegn); if (trin === 2 && (!(tid - sidstR < 500))) { sidstR = tid || 0; regn(); }
    const q = Math.min(2, devicePixelRatio || 1), w = Math.round(o.clientWidth * q), h = Math.round(o.clientHeight * q); if (o.width !== w || o.height !== h) { o.width = w; o.height = h; } cx.setTransform(q, 0, 0, q, 0, 0); cx.clearRect(0, 0, w, h); if (trin !== 2) return;
    const r = R(), css = getComputedStyle(document.documentElement), acc = css.getPropertyValue('--acc').trim() || '#0b4f9e', path = (l, luk1) => { cx.beginPath(); l.forEach((p, i) => { const [x, y] = ud(p, r); i ? cx.lineTo(x, y) : cx.moveTo(x, y); }); if (luk1) cx.closePath(); }, dob = (b) => { cx.strokeStyle = '#fff'; cx.lineWidth = b + 3; cx.stroke(); cx.strokeStyle = acc; cx.lineWidth = b; cx.stroke(); };
    const skilt = (t, x, y) => { cx.font = `700 18px ${css.getPropertyValue('--font')}`; const b = cx.measureText(t).width + 16; x = kl(x, r.x, r.x + r.w - b); y = kl(y, r.y + 28, r.y + r.h); cx.fillStyle = acc; cx.fillRect(x, y - 28, b, 28); cx.fillStyle = css.getPropertyValue('--acc-ink').trim() || '#fff'; cx.textBaseline = 'middle'; cx.fillText(t, x + 8, y - 13); };
    if (!zoner.length) valgt.forEach((g, i) => { const l = luft(g); path(hj(l), true); dob(2); skilt(String(i + 1), r.x + l.x0 * r.w, r.y + l.y0 * r.h); });
    zoner.forEach((z) => { path(form(z), true); cx.fillStyle = 'rgb(255 255 255 / .14)'; cx.fill(); dob(3); (z.f ? z.f.S : []).forEach((s) => { cx.setLineDash([4, 6]); path(s.P.map(([, x, y]) => ({ x: x / W, y: y / H })).concat(s.S.map(([, x, up, y0]) => ({ x: x / W, y: (y0 + up) / H })))); cx.strokeStyle = '#fff'; cx.lineWidth = 2; cx.stroke(); cx.setLineDash([]); });
      hj(z).forEach((p) => { const [x, y] = ud(p, r); cx.beginPath(); cx.arc(x, y, 9, 0, 7); cx.fillStyle = '#fff'; cx.fill(); cx.strokeStyle = acc; cx.lineWidth = 3; cx.stroke(); }); const t = hj(z).reduce((a, b) => (b.y < a.y ? b : a)); skilt(z.navn || '', r.x + Math.min(...hj(z).map((p) => p.x)) * r.w, r.y + t.y * r.h - 4); });
    tryk.forEach((p) => { const [x, y] = ud(p, r); cx.beginPath(); cx.arc(x, y, 9, 0, 7); cx.fillStyle = acc; cx.fill(); cx.strokeStyle = '#fff'; cx.lineWidth = 3; cx.stroke(); });
  }
  const pt = (e) => { const b = o.getBoundingClientRect(), r = R(); return { x: kl((e.clientX - b.left - r.x) / r.w), y: kl((e.clientY - b.top - r.y) / r.h) }; };
  o.addEventListener('pointerdown', (e) => {
    if (trin !== 2 || traek) return; const b = o.getBoundingClientRect(), X = e.clientX - b.left, Y = e.clientY - b.top, r = R(), p = pt(e); let best = null;
    zoner.forEach((z, i) => hj(z).forEach((q, k) => { const [x, y] = ud(q, r), d = Math.hypot(x - X, y - Y); if (d < 34 && (!best || d < best.d)) best = { d, i, k }; }));
    if (!best) zoner.forEach((z, i) => { const l = hj(z), xs = l.map((q) => q.x), ys = l.map((q) => q.y); if (!best && p.x > Math.min(...xs) && p.x < Math.max(...xs) && p.y > Math.min(...ys) && p.y < Math.max(...ys)) best = { i, k: -1 }; });
    if (best) { traek = { ...best, id: e.pointerId, p }; try { o.setPointerCapture(e.pointerId); } catch {} return; }
    if (zoner.length) return; trykPaa(p);
  });
  o.addEventListener('pointermove', (e) => { if (!traek || e.pointerId !== traek.id) return; const p = pt(e), z = zoner[traek.i]; if (!z) return; const dx = p.x - traek.p.x, dy = p.y - traek.p.y; traek.p = p; traek.nu = true;
    if (z.type === 'lane') z.pts = z.pts.map((q, k) => (traek.k < 0 || k === traek.k ? { x: kl(q.x + dx), y: kl(q.y + dy) } : q)); else if (traek.k < 0) { const mx = kl(dx, -z.x0, 1 - z.x1), my = kl(dy, -z.y0, 1 - z.y1); z.x0 += mx; z.x1 += mx; z.y0 += my; z.y1 += my; } else { if (traek.k === 0 || traek.k === 3) z.x0 = Math.min(p.x, z.x1 - 0.04); else z.x1 = Math.max(p.x, z.x0 + 0.04); if (traek.k < 2) z.y0 = Math.min(p.y, z.y1 - 0.04); else z.y1 = Math.max(p.y, z.y0 + 0.04); } });
  const slip = (e) => { if (!traek || e.pointerId !== traek.id) return; const z = zoner[traek.i], flyttet = traek.nu; traek = null; if (!flyttet || !z || !z.f) return; // er feltet trukket væk fra prøvespringet, kan det ikke længere bruge dets bane
    const s = z.f.S[0], m = s.S[s.S.length >> 1], x = m[1] / W, y = (m[2] + m[3]) / H, l = hj(z), inde = x > Math.min(...l.map((q) => q.x)) && x < Math.max(...l.map((q) => q.x)) && y > Math.min(...l.map((q) => q.y)) - 0.02 && y < Math.max(...l.map((q) => q.y)); if (!inde) { delete z.f; api.toast('Feltet er flyttet væk fra prøvespringet og kan ikke holde andre ude. Lad én springe igen.'); } };
  o.addEventListener('pointerup', slip); o.addEventListener('pointercancel', slip);
  function trykPaa(p) {
    const k = forst.items.findIndex((i, j) => !valgte[j] && !vaelg(i, valgt).idx.length), i = forst.items[Math.max(0, k)]; if (valgt.length) { const g = valgt.map((s) => [Math.hypot((s.tx - p.x) * 16, (s.ty - p.y) * 9), Math.hypot((s.x - p.x) * 16, (s.y - p.y) * 9), s]).map(([a, b, s]) => [Math.min(a, b), s]).sort((a, b) => a[0] - b[0])[0]; if (g[0] < 3) { valgte[Math.max(0, k)] = { p: { tx: g[1].tx, ty: g[1].ty } }; sig = ''; return; } }
    const hs = motor.sp.spor.filter((s) => s.p.length > 8 && s.h > 7).map((s) => s.h / H), h = kl(hs.length > 1 ? med(hs) : 0.22, 0.12, 0.5), b = (h * 9) / 16; tryk.push(p); // uden prøvespring: et gæt ud fra, hvor store folk er i billedet
    if (i.red === 'trampet') { valgte[Math.max(0, k)] = { z: { x0: kl(p.x - 1.3 * b), x1: kl(p.x + 1.3 * b), y0: kl(p.y - 2.5 * h), y1: kl(p.y - 0.95 * h), navn: navn(i) } }; tryk = []; }
    else if (tryk.length === 2) { const [a, c] = tryk, l = Math.hypot((c.x - a.x) * 16, (c.y - a.y) * 9) || 1; let nx = -((c.y - a.y) * 9) / l, ny = ((c.x - a.x) * 16) / l; if (ny < 0) { nx = -nx; ny = -ny; } const q = (s, m) => ({ x: kl(s.x + (nx * m * h * 9) / 16), y: kl(s.y + ny * m * h) }); valgte[Math.max(0, k)] = { z: { type: 'lane', pts: [q(a, 0.15), q(a, -1), q(c, 0.2), q(c, -1.6)], navn: navn(i) } }; tryk = []; } sig = '';
  }
  // --- skift mellem de redskaber, der er brugt i dag ---
  const dag = () => new Date().toLocaleDateString('sv-SE'), idag = () => S.presets.map((p, i) => [p, i]).filter(([p]) => p.brugt === dag() && p.zones.some((z) => z.f || p.ref)).slice(-4);
  function visDag() { const l = idag(), sig2 = l.map(([p, i]) => p.name + i).join('|') + S.pi; if (D.dataset.s === sig2) return; D.dataset.s = sig2; D.replaceChildren(...l.map(([p, i]) => knap(p.name, () => skift(i), '', { 'aria-pressed': String(i === S.pi) }))); api.knap.textContent = l.length ? 'Nyt redskab' : 'Opsæt felt'; }
  function skift(i) { // et godkendt felt må kun bruges igen, hvis kameraet ser det samme
    const p = S.presets[i]; if (!p || i === S.pi) return; if (!api.koerer()) { api.toast('Start kameraet først'); return; } const igen = () => api.laas(() => { const m = p.zones.length === 1 && p.name; aabn(m ? p.name.replace(/[,+]/g, ' ') : ''); });
    if (p.ref && motor.sp.bg) { const r = skub(p.ref, kanter(motor.sp.bg)), fl = (Math.abs(r.dx) >= 0.02 || Math.abs(r.dy) >= 0.035) && r.s > r.s0 * 1.25; if (r.s < 0.3 || (motor.t || 0) - motor.ryk < 4) { besked('gammelt', `Billedet passer ikke til feltet for ${p.name}.`, ['Lav nyt forslag', igen, 'acc']); return; } if (fl) { besked('gammelt', `iPad'en er flyttet, siden ${p.name} blev sat op.`, ['Lav nyt forslag', igen, 'acc']); return; } }
    S.pi = i; p.brugt = dag(); motor.sprunget = 0; motor.sk = null; motor.skN = 0; motor.hvil(); B.hidden = true; skjult.clear(); api.gem(); api.klar(p); visDag();
  }
  // --- beskeder under træningen: skubbet iPad, landing uden for billedet, forslag om felt ---
  function besked(id, t, ...k) { if (bToken === id && !B.hidden) return; bToken = id; B.replaceChildren(el('span', { textContent: t }), ...k.map(([n, f, c]) => knap(n, () => { B.hidden = true; f(); }, c || 'ghost')), knap('Skjul', () => { skjult.add(id); B.hidden = true; }, 'ghost')); B.hidden = false; }
  setInterval(() => {
    const p = api.preset(); motor.ref = p.ref || ''; visDag(); if (aaben || !api.koerer() || api.optaget()) { if (aaben || !api.koerer()) B.hidden = true; return; }
    const sk = motor.sk; if (sk && !skjult.has(sk.k)) { if (sk.k === 'skub') besked('skub', 'iPad\'en er blevet skubbet, så feltet passer ikke længere.', ['Flyt feltet med', () => api.laas(() => { const q = motor.sk || sk; p.zones = p.zones.map((z) => flyt(z, q.dx, q.dy)); p.ref = kanter(motor.sp.bg); motor.sk = null; motor.skN = 0; motor.hvil(); api.gem(); api.toast('Feltet er flyttet med. Tjek det med Vis genkendelse.'); }), 'acc'], ['Opsæt igen', () => api.laas(() => aabn())]); else besked('andet', 'Billedet ligner ikke det sted, hvor feltet blev sat.', ['Opsæt felt', () => api.laas(() => aabn()), 'acc']); return; }
    if (bToken === 'skub' || bToken === 'andet') { B.hidden = true; bToken = ''; }
    const nu = motor.t || 0, S1 = motor.sp.svaev.filter((v) => loes(v) && nu - v.b < 240), mit = S1.filter((v) => p.zones.some((z) => (z.f ? z.f.S.some((s) => motor.va.ens(s, v)) : z.type !== 'lane' && v.top.x / W > z.x0 - 0.1 && v.top.x / W < z.x1 + 0.1 && v.top.y / H < z.y1 + 0.1))).slice(-4), w = mit.length >= 2 ? kantvarsel(mit, api.spejl()) : null;
    if (w && !skjult.has('kant' + w[0].s)) { besked('kant' + w[0].s, `${w[0].hvad} i de seneste spring. ${w[0].gør}.`, ['Opsæt igen', () => api.laas(() => aabn())]); return; } if (!w && bToken.startsWith('kant')) { B.hidden = true; bToken = ''; }
  }, 1000);
  visDag(); return { aabn, luk, til2, skift, tilstand: () => ({ aaben, trin, forst, zoner, valgt, f2: f2.textContent, sp: sp.textContent, adv: adv.hidden ? '' : adv.textContent, besked: B.hidden ? '' : B.textContent }) };
}

const Felt = { start, samlet, Motor, kanter, skub, flyt, kantvarsel, Sporer, Filter, Vagt, V, F, steder, luft, bane, skabelon, god, paa, forstaa, vaelg, navn, W, H };
if (typeof window !== 'undefined') window.Felt = Felt;
}
