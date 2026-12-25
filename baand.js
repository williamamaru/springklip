// Læser et læg-bånd med farvede ringe mellem to hvide, fx hvid | a | b | c | hvid. Alle ringe er lige høje. 3 farver giver 12 numre, 4 farver giver 38.
// Kun farver på båndet måles; intet om ansigt, hår eller krop. Bruges af worker.js (selvstændigt modul, også i node).
// Hvid er målestok for lyset, så hallens farvetone og skygge går ud. To numre er altid forskellige i mindst to ringe,
// også når båndet vender på hovedet: én fejllæst farve giver derfor "ukendt" og ikke et forkert nummer.
(function (root) {
  'use strict';
  const COL = { R: [0.86, 0.22, 0.24], Y: [0.97, 0.86, 0.25], G: [0.2, 0.6, 0.35], B: [0.18, 0.35, 0.73], K: [0.2, 0.2, 0.21] };
  const NAME = { R: 'rød', Y: 'gul', G: 'grøn', B: 'blå', K: 'sort' }, LET = Object.keys(COL);
  const rev = (s) => [...s].reverse().join(''), diff = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) n += a[i] !== b[i]; return n; };
  const CODES = [], MAP = {}; // CODES[0] = nr. 1
  let NC = 3; const setCodes = (l) => { NC = l[0].length; CODES.length = 0; for (const k in MAP) delete MAP[k]; l.forEach((c, i) => { CODES.push(c); MAP[c] = MAP[rev(c)] = i + 1; }); };
  // farve i forhold til hvid → bogstav, eller '' hvis den ligger mellem to
  function cls(r, g, b) {
    let d1 = 9, d2 = 9, k = '';
    for (const l of LET) { const c = COL[l], d = Math.hypot(r - c[0], g - c[1], b - c[2]); if (d < d1) { d2 = d1; d1 = d; k = l; } else if (d < d2) d2 = d; }
    return d1 < 0.34 && d1 < d2 * 0.75 ? k : '';
  }
  // im: {width, height, data (rgba)}. o.hMin/hMax: ringens højde i billedpunkter. Giver [{id, code, h, x, y, n}]
  function read(im, o = {}) {
    const W = im.width, H = im.height, D = im.data, hMin = o.hMin || 3, hMax = o.hMax || 40, step = o.step || 1, S = new Float32Array((H + 1) * 3), wh = new Uint8Array(H + 1), hits = [], hs = [], T = NC + 2;
    for (let h = hMin; h <= hMax; h *= 1.12) hs.push(h);
    for (let x = 0; x < W; x += step) {
      if (o.cols && !o.cols[(x / 16) | 0]) continue; // kun søjler, hvor noget har bevæget sig
      const Y0 = o.lo ? o.lo[x] : o.y0 || 0, Y1 = o.hi ? o.hi[x] : o.y1 || H; if (Y1 - Y0 < T * hMin) continue; // kun den del af søjlen, der har indhold
      let mx = 0, nw = 0; S[Y0 * 3] = S[Y0 * 3 + 1] = S[Y0 * 3 + 2] = 0;
      for (let y = Y0, k = (Y0 * W + x) * 4, j = Y0 * 3 + 3; y < Y1; y++, k += W * 4, j += 3) { S[j] = S[j - 3] + D[k]; S[j + 1] = S[j - 2] + D[k + 1]; S[j + 2] = S[j - 1] + D[k + 2]; const r = D[k], g = D[k + 1], b = D[k + 2], hi = r > g ? (r > b ? r : b) : g > b ? g : b, lo = r < g ? (r < b ? r : b) : g < b ? g : b; nw += wh[y] = g > 50 && hi < 1.6 * lo ? 1 : 0; if (g > mx) mx = g; }
      if (mx < 60 || nw < 2 * hMin * 0.5) continue; // for lidt hvidt til to hvide ringe
      const m = (a, b, c) => { const i = Math.floor(a), q = Math.floor(b), fa = a - i, fb = b - q; // middel fra a til b med brøkdele
        const v = (z) => S[z * 3 + c], e = (z) => v(z + 1 > Y1 ? Y1 : z + 1) - v(z > Y1 ? Y1 : z); return (v(q) + fb * (q < Y1 ? e(q) : 0) - v(i) - fa * e(i)) / (b - a); };
      for (const h of hs) {
        const q = h * 0.25, dy = Math.max(1, h / 5);
        for (let y = Y0; y + T * h < Y1 - 1; y += dy) {
          // hurtigt nej: midten af de yderste ringe skal være hvidlig og næsten lige lys
          const c1 = (y + 0.5 * h) | 0, c5 = (y + (T - 0.5) * h) | 0; if (!wh[c1] || !wh[c5]) continue;
          const l1 = D[(c1 * W + x) * 4 + 1], l5 = D[(c5 * W + x) * 4 + 1], hiW = l1 > l5 ? l1 : l5, loW = l1 + l5 - hiW; if (loW < 0.5 * hiW) continue;
          let no = false; for (let k = 1; k <= NC && !no; k++) { const j = ((y + (k + 0.5) * h) | 0) * W + x, i4 = j * 4; if (wh[(y + (k + 0.5) * h) | 0] && D[i4 + 1] > 0.62 * hiW) no = true; }
          if (no) continue; // en af farverne ligner også hvid
          const g1 = m(y + q, y + h - q, 1); if (g1 < 55) continue;
          const y5 = y + (T - 1) * h, g5 = m(y5 + q, y5 + h - q, 1); if (g5 < 55 || Math.min(g1, g5) < 0.62 * Math.max(g1, g5)) continue;
          const r1 = m(y + q, y + h - q, 0), b1 = m(y + q, y + h - q, 2), r5 = m(y5 + q, y5 + h - q, 0), b5 = m(y5 + q, y5 + h - q, 2);
          // de to hvide skal være næsten ens i tone og ikke tydeligt kulørte
          if (Math.abs(r1 / g1 - r5 / g5) > 0.18 || Math.abs(b1 / g1 - b5 / g5) > 0.18) continue;
          const wr = (r1 + r5) / 2, wg = (g1 + g5) / 2, wb = (b1 + b5) / 2; if (Math.max(wr, wg, wb) > 1.45 * Math.min(wr, wg, wb)) continue;
          let s = '', sc = 0;
          for (let k = 1; k <= NC && s.length === k - 1; k++) {
            const a = y + k * h + q, b = y + (k + 1) * h - q, t = k / (T - 1), r = m(a, b, 0) / (r1 + (r5 - r1) * t), g = m(a, b, 1) / (g1 + (g5 - g1) * t), bb = m(a, b, 2) / (b1 + (b5 - b1) * t), l = cls(r, g, bb);
            if (l) { s += l; const c = COL[l]; sc += Math.hypot(r - c[0], g - c[1], bb - c[2]); }
          }
          if (s.length < NC) continue;
          hits.push({ x, y: y + (T / 2) * h, h, s: s < rev(s) ? s : rev(s), sc });
        }
      }
    }
    // saml nabokolonner: mange kolonner skal være enige, og modstridende koder på samme sted vejer imod
    hits.sort((a, b) => a.sc - b.sc);
    const out = [], used = new Uint8Array(hits.length);
    for (let i = 0; i < hits.length; i++) {
      if (used[i]) continue; const a = hits[i], cols = {}, c = {}; used[i] = 1; let sx = 0, sy = 0, sh = 0, n = 0;
      for (let j = i; j < hits.length; j++) {
        const b = hits[j]; if (Math.abs(b.x - a.x) > 2.6 * a.h || Math.abs(b.y - a.y) > 1.6 * a.h || b.h > a.h * 1.5 || b.h < a.h / 1.5) continue;
        used[j] = 1; if (!(b.x in cols)) { cols[b.x] = 1; c[b.s] = (c[b.s] || 0) + 1; if (b.s === a.s) { sx += b.x; sy += b.y; sh += b.h; n++; } } // bedste læsning pr. kolonne
      }
      const l = Object.entries(c).sort((x, y) => y[1] - x[1]), [code, k] = l[0], tot = l.reduce((x, y) => x + y[1], 0);
      if (k * step < Math.max(3, 1.1 * a.h) || k < 0.7 * tot || code !== a.s) continue;
      const id = MAP[code]; if (id) out.push({ id, code, h: sh / n, x: sx / n, y: sy / n, n: k * step });
    }
    return out;
  }
  // Som read, men for ringe i alle retninger (bånd på en arm, der løftes eller hænger skråt): billedet drejes trin for trin, 30° ad gangen.
  // read alene klarer ca. ±15-30° fra lodret. Koster ca. 6 gange så meget, så kun udsnittet med bevægelse drejes.
  function readAll(im, o = {}) {
    const W = im.width, H = im.height, n = o.dirs || 6, st = o.step || 1; // kun de søjler, read ser på, bliver drejet
    let x0 = 0, x1 = W;
    if (o.cols) { const a = o.cols.indexOf(1), b = o.cols.lastIndexOf(1); if (a < 0) return []; x0 = a * 16; x1 = Math.min(W, (b + 1) * 16); }
    const w = x1 - x0, y0 = o.y0 | 0, h = (o.y1 || H) - y0, all = read(im, o);
    const src = new Uint32Array(im.data.buffer, im.data.byteOffset, W * H);
    for (let k = 1; k < n; k++) {
      const t = (k * Math.PI) / n, c = Math.cos(t), s = Math.sin(t), RW = Math.ceil(Math.abs(w * c) + Math.abs(h * s)), RH = Math.ceil(Math.abs(w * s) + Math.abs(h * c)), d = new Uint32Array(RW * RH), cols = new Uint8Array(Math.ceil(RW / 16)), lo = new Int32Array(RW).fill(1e9), hi = new Int32Array(RW);
      for (let y = 0; y < RH; y++) { // nærmeste billedpunkt: farverne skal ikke blandes, og det er hurtigt
        let u = -RW / 2 * c - (y - RH / 2) * s + w / 2 + x0, v = -RW / 2 * s + (y - RH / 2) * c + h / 2 + y0;
        for (let x = 0; x < RW; x += st, u += c * st, v += s * st) { const a = Math.round(u), b = Math.round(v); if (a >= x0 && a < x1 && b >= y0 && b < y0 + h && (!o.cols || o.cols[a >> 4])) { d[y * RW + x] = src[b * W + a]; cols[x >> 4] = 1; if (y < lo[x]) lo[x] = y; hi[x] = y + 1; } }
      }
      for (const m of read({ width: RW, height: RH, data: new Uint8ClampedArray(d.buffer) }, { ...o, y0: 0, y1: 0, cols, lo, hi })) { const X = m.x - RW / 2, Y = m.y - RH / 2; all.push({ ...m, x: X * c - Y * s + w / 2 + x0, y: X * s + Y * c + h / 2 + y0 }); }
    }
    // samme sted læst i flere retninger: behold den bredeste. Er to retninger uenige om nummeret, kasseres begge
    all.sort((a, b) => b.n / b.h - a.n / a.h); const out = [];
    for (const m of all) { const q = out.find((r) => Math.hypot(r.x - m.x, r.y - m.y) < 4 * m.h); if (!q) out.push(m); else if (q.id !== m.id) q.bad = true; }
    return out.filter((m) => !m.bad);
  }
  // Hvem sprang? Bruges både i app.js og i simuleringen af en hel aften.
  // reads: [{t, id, x, y}] (x og y 0-1), s: {start, end, zone} i samme ur, recent: [{id, t}] = tidligere forslag i dag.
  // Giver {id, n, why}. Er der tvivl, er id 0 (ukendt).
  const RULE = { before: 0.3, after: 2.5, min: 4, ratio: 2.5, block: 45, dx: 0.3, pre: 7, near: 0.2, preMax: 0, noFly: 8 }; // valgt i aften-sim.js
  function pick(s, reads, recent, P = RULE) {
    const c = {}, xs = {}, rec = new Set(recent.filter((r) => Math.abs(s.end - r.t) < P.block).map((r) => r.id));
    for (const r of reads) {
      if (r.t < s.end - P.before || r.t > s.end + P.after) continue;
      if (s.zone && (r.x < s.zone.x0 - P.dx || r.x > s.zone.x1 + P.dx || r.y < s.zone.y0)) continue; // langt fra redskabet
      if (rec.has(r.id)) continue; // samme pige kan ikke nå to spring så hurtigt: hun er på vej væk
      c[r.id] = (c[r.id] || 0) + 1; (xs[r.id] = xs[r.id] || []).push(r.x);
    }
    // stod hun der allerede, før springet begyndte, er det ikke hende, der sprang (tilskuer eller en, der går forbi)
    for (const id in c) {
      const x = xs[id].sort((a, b) => a - b)[xs[id].length >> 1];
      if (reads.filter((r) => r.id === +id && r.t < s.start - 0.3 && r.t > s.start - P.pre && Math.abs(r.x - x) < P.near).length > P.preMax) delete c[id];
    }
    const l = Object.entries(c).sort((a, b) => b[1] - a[1]);
    if (!l.length) return { id: 0, n: 0, why: rec.size ? 'intet nyt bånd set' : 'intet sikkert bånd set' };
    const [id, n] = l[0], n2 = l[1] ? l[1][1] : 0;
    if (n < P.min) return { id: 0, n, why: 'båndet er set for få gange' };
    if (n < P.ratio * n2) return { id: 0, n, why: 'to bånd i billedet' };
    return { id: +id, n, why: '' };
  }
  // størst mulige sæt af koder: naboringe forskellige, mindst to ringe forskellige mellem alle par (også vendt om)
  function make(nc = 3, max = 40) {
    let all = ['']; for (let i = 0; i < nc; i++) all = all.flatMap((s) => LET.filter((l) => l !== s[s.length - 1]).map((l) => s + l));
    all = all.filter((s) => s <= rev(s));
    let best = [], sd = 7; const rnd = () => ((sd = Math.imul(sd ^ (sd >>> 15), 0x2c1b3c6d) + 0x6d2b79f5 | 0) >>> 0) / 4294967296;
    for (let t = 0; t < 3000 && best.length < max; t++) { const l = all.map((x) => [rnd(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]), g = []; for (const c of l) if (g.every((d) => diff(c, d) > 1 && diff(c, rev(d)) > 1)) g.push(c); if (g.length > best.length) best = g; }
    return best;
  }
  // faste lister (fra make): må ikke ændres, når båndene er syet
  const SETS = { 3: 'KBY RKY BRK GBG BKB KYR BYG GRY RBR BGR KGK YGY'.split(' ') };
  setCodes(SETS[3]);
  const api = { SETS, COL, NAME, CODES, MAP, setCodes, read, readAll, pick, RULE, make, cls, rev, diff };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Baand = api;
})(typeof self !== 'undefined' ? self : globalThis);
