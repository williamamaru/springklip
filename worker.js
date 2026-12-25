// Læser nummerskilte (ArUco 4x4) i et billede. Kører i baggrunden, så live-billedet ikke hakker.
importScripts('lib/cv.js', 'lib/aruco.js?v=20261222080000', 'lib/aruco_4x4_1000.js', 'baand.js?v=20261222080000');

const detector = new AR.Detector({ dictionaryName: 'ARUCO_4X4_1000', maxHammingDistance: 0 });

let oc = null, ox = null;
// Bånd (prøve): læs kun i de lodrette striber af billedet, hvor noget har bevæget sig de seneste 2,5 s.
// Så koster det mindre, og stillestående måtter og linjer bliver ikke taget for et bånd.
let bdPrev = null, bdMov = null, bdRow = null, bdHs = [], bdNo = 0;
function bandCols(data, w, h, t) {
  const n = Math.ceil(w / 16), gw = w >> 3, gh = h >> 3, g = new Uint8Array(gw * gh), cnt = new Uint16Array(n), rn = Math.ceil(h / 16), rc = new Uint16Array(rn);
  for (let y = 0, k = 0; y < gh; y++) for (let x = 0; x < gw; x++, k++) { const i = (y * 8 * w + x * 8) * 4; g[k] = (data[i] + 2 * data[i + 1] + data[i + 2]) >> 2; if (bdPrev && bdPrev.length === g.length && Math.abs(g[k] - bdPrev[k]) > 22) { cnt[x >> 1]++; rc[y >> 1]++; } }
  if (!bdMov || bdMov.length !== n) bdMov = new Float64Array(n).fill(-1e9);
  bdPrev = g; if (!bdRow || bdRow.length !== rn) bdRow = new Float64Array(rn).fill(-1e9);
  for (let i = 0; i < rn; i++) { if (bdRow[i] > t + 1) bdRow[i] = -1e9; if (rc[i] >= 3) bdRow[i] = t; }
  for (let i = 0; i < n; i++) { if (bdMov[i] > t + 1) bdMov[i] = -1e9; if (cnt[i] >= 3) bdMov[i] = t; }
  const cols = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (t - bdMov[i] < 2.5) for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) cols[j] = 1;
  const rows = []; bdRow.forEach((v, i) => { if (t - v < 2.5) rows.push(i); });
  return { cols, y0: rows.length ? Math.max(0, (rows[0] - 2) * 16) : 0, y1: rows.length ? Math.min(h, (rows[rows.length - 1] + 3) * 16) : 0 };
}
onmessage = (e) => {
  let { w, h } = e.data;
  const { buf, bmp, mw, t, maxId, ci, bd, arm } = e.data;
  let found = [], bw = 0, bh = 0, bands = null;
  try {
    let data;
    if (bmp) {
      // brug billedets egne mål: iPhone i stående format kan melde videoens størrelse som liggende,
      // og så blev billedet mast sammen til en tredjedel af bredden
      if (mw && bmp.width && bmp.height) { const s = Math.min(1, mw / Math.max(bmp.width, bmp.height * 0.5625)); w = Math.round(bmp.width * s); h = Math.round(bmp.height * s); }
      // billedet kommer som ImageBitmap: pixel-udlæsningen sker her i baggrunden i stedet for på siden
      if (!oc || oc.width !== w || oc.height !== h) { oc = new OffscreenCanvas(w, h); ox = oc.getContext('2d', { willReadFrequently: true }); }
      ox.drawImage(bmp, 0, 0, w, h);
      bw = bmp.width; bh = bmp.height;
      bmp.close();
      data = ox.getImageData(0, 0, w, h).data;
    } else data = new Uint8ClampedArray(buf);
    if (bd && !ci) { // springlæsning med bånd: kun bånd, ikke skilte (de to tager for lang tid sammen)
      bands = [];
      const { cols, y0, y1 } = bandCols(data, w, h, t);
      // når båndenes størrelse i billedet er kendt, ledes der kun efter den; hvert fjerde billede ledes der efter alle
      let lo = Math.max(3.5, w / 480), hi = w / 90;
      if (bdHs.length > 4 && ++bdNo % 4) { const m = [...bdHs].sort((a, b) => a - b)[bdHs.length >> 1]; lo = Math.max(lo, m * 0.65); hi = Math.min(hi, m * 1.5); }
      if (y1 && cols.includes(1)) bands = (arm ? Baand.readAll : Baand.read)({ width: w, height: h, data }, { hMin: lo, hMax: hi, step: arm ? 3 : 2, cols, y0, y1 }).map((m) => ({ id: m.id, x: m.x / w, y: m.y / h, h: m.h }));
      for (const b of bands) bdHs.push(b.h); while (bdHs.length > 25) bdHs.shift();
      postMessage({ t, found, bands, dim: `${w}x${h}` }); return;
    }
    let markers;
    if (ci) {
      // kun indtjekning: ingen "for tæt på"-sortering (smal hvid kant kasserede ellers selve skiltet), og spejlet reserve
      detector.notTooNear = (c) => c;
      // pas 1: som altid. Pas 2 (kun hvis intet er fundet): større tærskel-vindue, som klarer slørede og mørke billeder
      let f = null;
      const mirror = () => {
        if (!f) { f = new Uint8ClampedArray(data.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = (y * w + x) * 4, b = (y * w + (w - 1 - x)) * 4; f[a] = data[b]; f[a + 1] = data[b + 1]; f[a + 2] = data[b + 2]; f[a + 3] = 255; } }
        const r = detector.detect({ width: w, height: h, data: f });
        r.forEach((m) => m.corners.forEach((c) => { c.x = w - 1 - c.x; }));
        return r;
      };
      markers = [];
      for (const [k, tt] of [[2, 7], [7, 5]]) {
        detector.atK = k; detector.atT = tt;
        markers = detector.detect({ width: w, height: h, data });
        if (!markers.length) markers = mirror();
        if (markers.some((m) => m.id >= 1 && m.id <= maxId)) break;
      }
      detector.atK = 2; detector.atT = 7;
    } else {
      detector.notTooNear = AR.Detector.prototype.notTooNear;
      detector.atK = 2; detector.atT = 7;
      markers = detector.detect({ width: w, height: h, data });
    }
    found = markers
      .filter((m) => m.id >= 1 && m.id <= maxId)
      .map((m) => {
        const c = m.corners;
        let per = 0;
        for (let i = 0; i < 4; i++) {
          const a = c[i], b = c[(i + 1) % 4];
          per += Math.hypot(a.x - b.x, a.y - b.y);
        }
        return { id: m.id, size: per / 4, x: (c[0].x + c[2].x) / 2 / w, y: (c[0].y + c[2].y) / 2 / h };
      });
    // indtjekning med bånd: båndet holdes tæt på kameraet. Bånd 7 meldes som 107, så det ikke forveksles med skilt 7.
    if (ci && bd) found.push(...Baand.read({ width: w, height: h, data }, { hMin: 9, hMax: 70, step: 3 }).map((m) => ({ id: 100 + m.id, size: m.h * 5, x: m.x / w, y: m.y / h })));
    if (ci) {
      const best = {}; for (const m of found) if (!best[m.id] || m.size > best[m.id].size) best[m.id] = m;
      found = Object.values(best).filter((m) => m.size >= 0.04 * w).sort((a, b) => b.size - a.size); // mindre end 4 % af bredden: fejlfund
      // et "skilt" der ligger oven i det største skilt (fejlfund i mønstret) er ikke et skilt nummer to
      const B = found[0];
      if (B) found = found.filter((m) => m === B || Math.hypot((m.x - B.x) * w, (m.y - B.y) * h) > B.size * 0.6);
    }
  } catch (err) {
    found = []; if (bd && !ci) bands = [];
  }
  postMessage({ t, found, bands, dim: `${w}x${h}` + (bw ? ` (billede ${bw}x${bh})` : '') });
};
