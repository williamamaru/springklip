// Springklip: forsinket live-billede, automatisk springgenkendelse, nummerskilte og klip pr. gymnast.
// Opsætning gemmes i localStorage og klip i IndexedDB. Er en træner logget ind, sendes klippene også til skyen (Supabase).
{
'use strict';
const $ = (id) => document.getElementById(id);
const now = () => performance.now() / 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// data fra skyen/lageret i HTML: kun rigtige billed-data-URL'er som miniature, tal som tal
const safeThumb = (u) => (typeof u === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(u) ? u : '');
const thumbCss = (u) => { const t = safeThumb(u); return t ? ` style="background-image:url('${t}')"` : ''; };
const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
// To-tryk-bekræftelse: andet tryk tæller først efter 600 ms (et dobbeltklik er ikke en bekræftelse),
// og knappen falder tilbage efter 4 s eller når man skifter side.
const armedBtns = new Set();
function disarm(b) {
  if (!b.dataset.sure) return;
  delete b.dataset.sure; clearTimeout(b._armT); armedBtns.delete(b);
  if (b._armTxt != null) b.textContent = b._armTxt;
  if (b._armCls) b.classList.remove(b._armCls);
}
const disarmAll = () => [...armedBtns].forEach(disarm);
function confirm2(b, txt, cls) {
  const t0 = +b.dataset.sure || 0, dt = performance.now() - t0;
  if (t0 && dt >= 600) { disarm(b); return true; }
  if (t0) return false; // for hurtigt efter første tryk
  b._armTxt = b.textContent; b._armCls = cls || '';
  b.dataset.sure = String(performance.now() || 1); b.textContent = txt;
  if (cls) b.classList.add(cls);
  armedBtns.add(b); clearTimeout(b._armT); b._armT = setTimeout(() => disarm(b), 4000);
  return false;
}

// ---------- Opsætning ----------
const KEY = 'springklip.v1';
const DEF = { toj: false, baand: false, baandMap: {}, baandTest: false, baandArm: false, fps: 30, delay: 30, views: 1, delays: [30, 33, 36, 39], flip: false, facing: 'environment', zone: { x0: 0.3, y0: 0.04, x1: 0.78, y1: 0.37 }, sens: 1.5, keepDays: 10, trainerHash: '', trainerHashAt: 0, roster: [] };
let S;
try { const o = JSON.parse(localStorage.getItem(KEY) || '{}'); S = Object.assign({}, DEF, o && typeof o === 'object' && !Array.isArray(o) ? o : {}); } catch { S = { ...DEF }; }
// ødelagte/gamle data i localStorage må ikke give en hvid side: ret alt til gyldige værdier
function sanitizeS() {
  const fin = (v) => typeof v === 'number' && isFinite(v);
  const okRect = (z) => z && typeof z === 'object' && ['x0', 'y0', 'x1', 'y1'].every((k) => fin(z[k]));
  const okLane = (z) => z && z.type === 'lane' && Array.isArray(z.pts) && z.pts.length === 4 && z.pts.every((q) => q && fin(q.x) && fin(q.y));
  if (!okRect(S.zone)) S.zone = DEF.zone;
  if (Array.isArray(S.presets)) S.presets = S.presets.filter((p) => p && typeof p === 'object').map((p, i) => ({ ...p, name: typeof p.name === 'string' && p.name ? p.name : `Opstilling ${i + 1}`, zones: Array.isArray(p.zones) ? p.zones.filter((z) => okLane(z) || (z?.type !== 'lane' && okRect(z))).slice(0, 4).map((z) => { if (z.f && !(['air', 'lane'].includes(z.f.slags) && Array.isArray(z.f.S) && z.f.S.length && z.f.S.every((q) => q && typeof q === 'object'))) { const { f, ...o } = z; return o; } return z; }) : [] }));
  if (!(fin(S.delay) && S.delay >= 0 && S.delay <= 90)) delete S.delay;
  if (Array.isArray(S.delays)) S.delays = S.delays.slice(0, 4).map((d, i) => (fin(d) ? Math.max(0, Math.min(90, Math.round(d))) : DEF.delays[i]));
  if (![1, 2, 4].includes(S.views)) S.views = DEF.views;
  if (!(fin(S.sens) && S.sens > 0)) S.sens = DEF.sens;
  if (!(fin(S.keepDays) && S.keepDays >= 1)) S.keepDays = DEF.keepDays;
  if (S.facing !== 'user') S.facing = 'environment';
  if (typeof S.trainerHash !== 'string') S.trainerHash = '';
  S.fill = S.fill === true;
  S.toj = S.toj === true; S.baand = S.baand === true; S.baandTest = S.baandTest === true; S.baandArm = S.baandArm === true;
  if (!S.baandMap || typeof S.baandMap !== 'object' || Array.isArray(S.baandMap)) S.baandMap = {};
  if (S.types && !(Array.isArray(S.types) && S.types.every((x) => typeof x === 'string'))) delete S.types;
  S.fps = S.fps === 60 ? 60 : 30; // gemte indstillinger fra før valget fandtes mangler feltet: 30
  if (!(fin(S.trainerHashAt) && S.trainerHashAt >= 0)) S.trainerHashAt = 0;
  if (S.pinLock && !(fin(S.pinLock) && S.pinLock < Date.now() + 36e5)) S.pinLock = 0;
  S.roster = Array.isArray(S.roster) ? S.roster.filter((g) => g && typeof g === 'object' && isFinite(+g.n) && +g.n > 0).map((g) => ({ ...g, n: Math.round(+g.n), name: typeof g.name === 'string' ? g.name : '', code: typeof g.code === 'string' ? g.code : '' })) : [];
  if (S.checkin && (typeof S.checkin !== 'object' || !S.checkin.map || typeof S.checkin.map !== 'object')) S.checkin = null;
  if (!Array.isArray(S.presets) || !S.presets.length) S.presets = [{ name: 'Trampet', zones: [S.zone || DEF.zone] }, { name: 'Bane', zones: [] }];
  if (!(Number.isInteger(S.pi) && S.pi >= 0 && S.pi < S.presets.length)) S.pi = 0;
  if (!Array.isArray(S.delays) || S.delays.length < 4) S.delays = [S.delay ?? 30, 33, 36, 39];
}
sanitizeS();
// opstillinger: hver har sit navn (fx Trampet, Bane) og sine luftfelter
if (!Array.isArray(S.presets) || !S.presets.length) S.presets = [{ name: 'Trampet', zones: [S.zone || DEF.zone] }, { name: 'Bane', zones: [] }];
if (!(Number.isInteger(S.pi) && S.pi >= 0 && S.pi < S.presets.length)) S.pi = 0;
const preset = () => S.presets[S.pi];
if (!Array.isArray(S.delays) || S.delays.length < 4) S.delays = [S.delay ?? 30, 33, 36, 39];
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };
if (!S.roster.length) {
  for (let n = 1; n <= 30; n++) S.roster.push({ n, name: '', code: '' });
}
S.roster.forEach((g) => { if (!g.code || g.code.length !== 6) g.code = newCode(); });
save();
function newCode() {
  const used = new Set((S?.roster || []).map((g) => g.code));
  let c;
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  do { const r = crypto.getRandomValues(new Uint32Array(6)); c = [...r].map((x) => A[x % A.length]).join(''); } while (used.has(c));
  return c;
}
const TEAM = -1; // klip for hele holdet (holdomgang): alle gymnaster kan se dem
const gName = (n) => {
  if (!n) return 'Ukendt';
  if (n === TEAM) return 'Holdet';
  const g = S.roster.find((x) => x.n === n);
  return g && g.name ? `${n} ${g.name}` : `Nr. ${n}`;
};
async function sha(s) {
  try {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('springklip:' + s));
    return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  } catch { return 'p:' + s; }
}

// ---------- IndexedDB ----------
let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open('springklip', 1);
    r.onupgradeneeded = () => {
      const s = r.result.createObjectStore('clips', { keyPath: 'id' });
      s.createIndex('g', 'g');
      s.createIndex('at', 'at');
    };
    // iPad/iPhone kan lukke forbindelsen, mens appen er i baggrunden: åbn en ny næste gang i stedet for at fejle resten af træningen
    r.onsuccess = () => { r.result.onclose = () => { dbp = null; }; res(r.result); };
    r.onerror = () => { dbp = null; rej(r.error); };
  });
  return dbp;
}
async function tx(mode, fn) {
  let d = await db();
  try { d.transaction('clips', 'readonly'); } catch { dbp = null; try { d.close(); } catch {} d = await db(); } // forbindelsen er død: én ny
  return new Promise((res, rej) => {
    const t = d.transaction('clips', mode);
    const st = t.objectStore('clips');
    let out;
    Promise.resolve(fn(st)).then((v) => (out = v), (e) => { try { t.abort(); } catch {} rej(e); });
    t.oncomplete = () => res(out);
    t.onerror = (e) => rej(t.error || e?.target?.error || new DOMException('Skrivningen fejlede', 'AbortError'));
    // fuldt lager (QuotaExceededError) eller afbrudt skrivning: ellers hænger løftet for evigt
    t.onabort = () => rej(t.error || new DOMException('Skrivningen blev afbrudt', 'AbortError'));
  });
}
const STORE_FULL = 'Kunne ikke gemme klippet: lageret er fuldt';
const saveErrMsg = (e) => (!e || /quota|abort/i.test(`${e.name} ${e.message}`) ? STORE_FULL : 'Kunne ikke gemme klippet');
const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
let storeFull = false; // vises i mærket på Live, til der igen er gemt et klip
async function putClip(c) {
  const put = () => tx('readwrite', (s) => s.put(c));
  try { await put(); storeFull = false; }
  catch (e) {
    if (saveErrMsg(e) !== STORE_FULL) throw e;
    // fuldt: smid kopierne af skyklip ud (de kan hentes igen) og prøv én gang til. Optagelser på enheden røres ikke.
    await kcTx('v', 'readwrite', (st) => st.clear());
    try { await put(); storeFull = false; } catch (e2) { storeFull = true; setRec(); throw e2; }
  }
}
const delClip = (id) => tx('readwrite', (s) => s.delete(id));
const getClip = (id) => tx('readonly', (s) => reqP(s.get(id)));
async function listClips(filterG) {
  return tx('readonly', async (s) => {
    const all = await reqP(s.getAll());
    return all
      .filter((c) => filterG === undefined || c.g === filterG)
      .map(({ blob, frames, ...meta }) => meta)
      .sort((a, b) => b.at - a.at);
  });
}
async function pruneOld() {
  const lim = Date.now() - S.keepDays * 864e5;
  const old = (await listClips()).filter((c) => c.at < lim);
  for (const c of old) await delClip(c.id);
  await kcPrune();
}

// ---------- Kamera og ringbuffer ----------
const cam = $('cam');
// Billederne gemmes i kameraets egne proportioner (liggende 16:9 på iPad, stående på en iPhone holdt lodret),
// så intet bliver mast sammen. Længste side: 1280 px på iPad/computer, 960 px på telefon for at spare hukommelse.
let CAP_W = 1280, CAP_H = 720;
const CAP_LONG = Math.min(window.screen.width, window.screen.height) < 600 ? 960 : 1280;
const capC = document.createElement('canvas'); capC.width = CAP_W; capC.height = CAP_H;
function updCap() {
  const vw = cam.videoWidth, vh = cam.videoHeight;
  if (!vw || !vh) return;
  const sc = Math.min(1, CAP_LONG / Math.max(vw, vh));
  const w = Math.round((vw * sc) / 2) * 2, h = Math.round((vh * sc) / 2) * 2;
  if (w !== CAP_W || h !== CAP_H) { CAP_W = w; CAP_H = h; capC.width = w; capC.height = h; }
}
const capX = capC.getContext('2d');
const MOT_W = 192, MOT_H = 108;
const motC = document.createElement('canvas'); motC.width = MOT_W; motC.height = MOT_H;
const motX = motC.getContext('2d', { willReadFrequently: true });
const tagC = document.createElement('canvas');
const tagX = tagC.getContext('2d', { willReadFrequently: true });
let ring = []; // {t, blob}
let pending = 0, running = false, lastCap = 0, lastMot = 0, stream = null, wakeLock = null;
// Hvor langt tilbage der gemmes. H.264 fylder så lidt, at der er plads til H_KEEP sekunder ud over den største forsinkelse:
// gymnasterne kan stå på pause (eller køre ¼x) længe, og intet nulstiller af sig selv. JPEG fylder meget mere og beholder sin korte buffer.
const bufferSec = () => { const m = Math.max(...S.delays.slice(0, S.views)); return ENG === 'h264' ? m + H_KEEP : Math.max(m + 25, 70); };

let camStarting = false, camLost = false;
async function startCamera(file) {
  if (!file && camStarting) return; // dobbelttryk på "Start kamera" må ikke åbne to kameraer
  camStarting = true; $('startCam').disabled = true;
  try { await startCamera0(file); } finally { camStarting = false; $('startCam').disabled = false; }
}
// kameraet blev afbrudt (fx taget af en anden app eller frakoblet): vis startboksen igen, behold buffer og klip
// iPad/iPhone (Safari) slukker det gamle kamera, når et nyt åbnes (fx frontkameraet til indtjekningen).
// Det er ikke et tabt kamera: vent til skiftet er færdigt, og tjek så igen.
let camSwitching = 0;
const camSwap = async (fn) => { camSwitching++; try { return await fn(); } finally { camSwitching--; } };
function camGone(st) {
  if (camSwitching) { setTimeout(() => camGone(st), 300); return; }
  if (st !== stream || !running) return;
  if (st.getVideoTracks().some((t) => t.readyState === 'live')) return;
  running = false; camLost = true; setRec();
  if (hold.on) holdStop();
  if (active) { const s0 = active.start; active = null; if (lastAbove - s0 >= 0.25) newSpring(s0, lastAbove); }
  springs.filter((s) => s.state === 'reading').forEach(finishSpring);
  $('camErr').textContent = 'Kameraet blev afbrudt. Tryk for at starte igen.';
  $('startBox').hidden = false;
  fsOff();
  wake(); // knapperne frem nu, så første tryk rammer Start kamera
}
function watchStream(st) { st.getVideoTracks().forEach((t) => t.addEventListener('ended', () => camGone(st))); }
async function startCamera0(file) {
  $('camErr').textContent = '';
  try {
    if (file) {
      cam.srcObject = null;
      cam.src = URL.createObjectURL(file);
      cam.loop = false;
    } else {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      stream = await camGet(S.facing);
      watchStream(stream);
      // det valgte kamera (S.facing) er startet: blev frontkameraet fra indtjekningen afbrudt (camGone), må ci.front
      // ikke blive hængende, ellers kommer der aldrig billeder, spring eller klip igen
      ci.front = false;
      cam.src = '';
      cam.srcObject = stream;
    }
    await cam.play();
  } catch (e) {
    $('camErr').textContent = file ? 'Videoen kunne ikke afspilles.' : 'Kameraet kunne ikke startes. Tjek at siden må bruge kameraet (Indstillinger → Safari → Kamera).';
    return;
  }
  for (let i = 0; i < 4; i++) hpDrop(i);
  const eng0 = ENG;
  ENG = 'jpeg';
  if (S.engine === 'h264') {
    if (want60() && await h264Probe(60)) ENG = 'h264';
    else if (await h264Probe(30)) {
      ENG = 'h264';
      if (want60()) { FQ.fell = true; FQ.why = 'videochippen kan ikke komprimere 60'; toast('60 billeder i sekundet er ikke muligt på denne enhed. Kører med 30.'); }
    }
    else toast('Den nye motor understøttes ikke på denne enhed. Bruger standardmotoren.');
  }
  // genstart efter et afbrudt kamera: behold bufferen (og de spring, der venter på klip), start bare genkendelsen roligt
  if (camLost && !file && ENG === eng0) { prevMot = null; active = null; motAbove = 0; lastCap = -1e9; lastTag = -1e9; tagBusy = false; tagReq = null; }
  else { ring = []; H.kt = -1e9; prevMot = null; resetSpringState(); }
  camLost = false;
  running = true; frameAt = performance.now();
  try { navigator.storage?.persist?.().catch(() => {}); } catch {} // bed browseren om ikke selv at rydde klippene
  FQ.bad = 0;
  $('startBox').hidden = true;
  resetLags();
  setRec();
  setTimeout(() => { if (running && !cam.videoWidth) toast('Kameraet sender ingen billeder. Luk andre apps, der bruger kameraet, og genindlæs siden.'); }, 4000);
  keepAwake();
  capLoop();
}
async function keepAwake() {
  try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  encLast = performance.now(); // svar, der kom mens siden var skjult, er ikke en hængt baggrundstråd
  fpsCalm(); // og en pause i billederne er ikke en langsom enhed
  if (running) {
    keepAwake();
    // iPad/iPhone sætter videoen på pause, når siden skjules: uden play() kommer der ingen billeder, klip eller forsinket visning
    if (cam.paused && !cam.ended) cam.play().catch(() => {});
  }
});
cam.addEventListener('ended', () => {
  running = false; setRec(); toast('Videoen er slut');
  fsOff();
  if (hold.on) holdStop();
  if (active) { const st = active.start; active = null; if (lastAbove - st >= 0.25) newSpring(st, lastAbove); }
  springs.filter((s) => s.state === 'reading').forEach(finishSpring);
});

// ---------- Billeder i sekundet: 30 eller 60 ----------
// 60 vælges i Opsætning og kræver H.264-motoren. Springgenkendelse og skiltlæsning er indstillet til ca. 30 billeder/sek.
// og kører altid i den takt (GAP30), også når der gemmes 60.
// Kan enheden ikke følge med, skiftes der ned til 30 én gang (FQ.fell), og der prøves først 60 igen, når siden genindlæses.
// bad = dårlige målinger i træk, low = kameraet er sat ned i opløsning for at nå 60, tried = det er forsøgt
const FQ = { fell: false, why: '', low: false, tried: false, bad: 0, calm: 0, t0: 0, cbs: 0, raf: 0, dq: 0, enc: 0, out: 0, drop0: 0, p0: null, p1: null, cam: 0, cb: 0, scr: 0, win: 0 };
const want60 = () => S.fps === 60 && S.engine === 'h264' && !FQ.fell && h264Possible();
const capFps = () => (ENG === 'h264' && want60() ? 60 : 30);
// Mindste afstand mellem to billeder. Grænsen ligger et godt stykke under billedafstanden: ligger den tæt på (1/31),
// taber små udsving i kameraets tidsstempler hvert andet billede. Et 60-kamera giver stadig præcis hvert andet billede ved 30.
const GAP30 = 0.8 / 30, GAP60 = 0.6 / 60;
const fpsCalm = (ms = 5000) => { FQ.bad = 0; FQ.calm = performance.now() + ms; };
// Kameraets ønsker er altid "ideal", aldrig "exact": kan det ikke lade sig gøre, får vi det nærmeste i stedet for en fejl.
const camWish = (fps, low) => ({ width: { ideal: low ? 1440 : 1920 }, height: { ideal: low ? 810 : 1080 }, frameRate: { ideal: fps } });
const camRate = (st) => { try { return Math.round(st.getVideoTracks()[0].getSettings().frameRate) || 0; } catch { return 0; } };
async function camApply(st, fps, low) {
  const tr = st && st.getVideoTracks()[0];
  if (!tr || !tr.applyConstraints) return false;
  let to;
  try { await Promise.race([tr.applyConstraints(camWish(fps, low)), new Promise((_, rej) => { to = setTimeout(() => rej(new Error('kameraet svarer ikke')), 3000); })]); return true; }
  catch (e) { console.warn('kameraindstilling', e); return false; }
  finally { clearTimeout(to); }
}
// Safari kan nøjes med 30 ved 1920×1080, selv om kameraet kan 60 i en lidt lavere opløsning: prøv 1440×810 én gang.
// Det forsinkede billede er højst 1280 bredt og bliver ikke dårligere, men skilte skal være ca. 1/4 tættere på for at kunne læses.
// Lykkes det ikke, sættes 1920×1080 ved 30 tilbage.
async function camLow(st) {
  FQ.tried = true;
  if (await camApply(st, 60, true) && camRate(st) >= 50) { FQ.low = true; return; }
  FQ.low = false;
  await camApply(st, 30, false);
}
async function camGet(facing, exact, fps = want60() ? 60 : 30) {
  const st = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: exact ? { exact: facing } : facing, ...camWish(fps, false) } });
  if (fps === 60) { FQ.low = FQ.tried = false; const r = camRate(st); if (r && r < 50) await camLow(st); }
  return st;
}
function fpsFall(why) {
  FQ.fell = true; FQ.why = why; FQ.bad = 0;
  h264Rate();
  toast(`Skifter til 30 billeder i sekundet: ${why}.`);
  // blev opløsningen sat ned for at nå 60, gives den tilbage, så skilte igen kan læses på fuld afstand (ikke midt i en holdomgang)
  if (FQ.low && !hold.on && !ci.front) { const st = stream; FQ.low = false; camSwap(async () => { await camApply(st, 30, false); prevMot = null; }); }
}
// Måler hvert 2. sekund. Der skiftes først ned efter 4 dårlige målinger i træk (ca. 8 s), og der måles ikke, mens siden er skjult,
// under kameraskift/indtjekning eller i de første sekunder efter en start: dér er huller normale.
function fpsWatch() {
  const tn = performance.now(), dt = (tn - FQ.t0) / 1000 || 1;
  const { p0, p1 } = FQ, hasP = p0 && p1 && p1.n > p0.n && p1.t > p0.t;
  FQ.cb = FQ.cbs / dt; FQ.scr = FQ.raf / dt;
  FQ.cam = !running ? 0 : hasP ? (p1.n - p0.n) / (p1.t - p0.t) : FQ.cb;
  const out = FQ.out / dt, drop = H.dropped - FQ.drop0, enc = FQ.enc, slow = FQ.raf && FQ.dq / FQ.raf > 0.8;
  FQ.t0 = tn; FQ.cbs = FQ.raf = FQ.dq = FQ.enc = FQ.out = 0; FQ.drop0 = H.dropped; FQ.p0 = p1; FQ.win++;
  if (capFps() !== 60 || !running || !cam.srcObject || document.hidden || camSwitching || ci.open || ci.front || cam.paused || tn < FQ.calm) { FQ.bad = 0; return; }
  const n = (v) => Math.round(v);
  const why = FQ.cam < 48 ? `kameraet giver kun ${n(FQ.cam)}`
    : FQ.scr < 45 ? `skærmen opdaterer kun ${n(FQ.scr)} gange i sekundet (strømbesparelse eller varm enhed?)`
    : FQ.cb < 45 ? `siden når kun ${n(FQ.cb)}`
    : drop > 0.1 * (drop + enc) || out < 45 ? 'videochippen kan ikke følge med'
    : slow ? 'afspilningen kan ikke følge med' : '';
  if (!why) { FQ.bad = 0; return; }
  if (++FQ.bad < 4) return;
  // kameraet melder 60, men leverer mindre: prøv den lavere opløsning, før 60 opgives
  if (FQ.cam < 48 && !FQ.tried && !hold.on) { const st = stream; fpsCalm(); camSwap(async () => { await camLow(st); prevMot = null; fpsCalm(); }); return; }
  fpsFall(why);
}
setInterval(fpsWatch, 2000);
function fpsTick() {
  requestAnimationFrame(fpsTick);
  FQ.raf++;
  if (HP.some((p) => p.dec && p.dec.state === 'configured' && p.dec.decodeQueueSize >= 8)) FQ.dq++;
}
requestAnimationFrame(fpsTick);

let capToken = 0;
function capLoop() {
  if (!running) return;
  fpsCalm(6000); FQ.p0 = FQ.p1 = null; // nyt kamera: tæl forfra
  const my = ++capToken;
  const step = (_n, meta) => {
    if (!running || my !== capToken) return;
    // kameraets eget tidsstempel giver jævne afstande mellem billederne (glattere afspilning)
    const mt = meta && (meta.captureTime || meta.expectedDisplayTime);
    const t = mt ? mt / 1000 : now();
    if (_n !== undefined) { FQ.cbs++; if (meta && meta.presentedFrames) { FQ.p1 = { n: meta.presentedFrames, t }; if (!FQ.p0) FQ.p0 = FQ.p1; } }
    if ((t - lastCap >= (capFps() === 60 ? GAP60 : GAP30) || t < lastCap - 1) && cam.readyState >= 2) { // tid der går baglæns = nyt ur
      lastCap = t;
      onFrame(t);
    }
    if (cam.requestVideoFrameCallback) cam.requestVideoFrameCallback(step);
    else requestAnimationFrame(step);
  };
  step();
}
// JPEG-komprimeringen sker i en baggrundstråd (enc.js), så den ikke stjæler tid fra visningen.
let encW = null, encPending = 0;
try { if (typeof OffscreenCanvas !== 'undefined' && OffscreenCanvas.prototype.convertToBlob && window.createImageBitmap) encW = new Worker('enc.js'); } catch { encW = null; }
let encLast = 0; // sidste svar fra baggrundstråden
// baggrundstråden kan ikke starte (fx enc.js ikke hentet på hallens net) eller går i stå: ellers kommer der aldrig flere billeder i bufferen
const encGiveUp = () => { console.warn('baggrundstråden til billeder svarer ikke, bruger hovedtråden'); try { encW && encW.terminate(); } catch {} encW = null; encPending = 0; };
if (encW) encW.onerror = encGiveUp;
if (encW) encW.onmessage = (e) => {
  encPending--; encLast = performance.now();
  if (e.data.blob) addFrame(e.data.t, e.data.blob);
  else if (e.data.err) { encW = null; } // baggrundstråden kan ikke: brug den gamle metode
};
function addFrame(t, blob, extra) {
  const f = extra ? { t, blob, ...extra } : { t, blob };
  if (!ring.length || ring[ring.length - 1].t <= t) ring.push(f);
  else { let i = ring.length - 1; while (i > 0 && ring[i - 1].t > t) i--; ring.splice(i, 0, f); }
  const cut = now() - bufferSec();
  let i = 0;
  while (i < ring.length && ring[i].t < cut && !(lockFrom !== null && ring[i].t >= lockFrom)) i++;
  if (f.data && f.key) { // loft på hukommelsen (én gang i sekundet), hvis videochippen bruger flere byte end bestilt
    let b = 0;
    for (let k = i; k < ring.length; k++) b += ring[k].data ? ring[k].data.byteLength : 0;
    while (b > H_MAXB && i < ring.length - 1 && !(lockFrom !== null && ring[i].t >= lockFrom)) { b -= ring[i].data ? ring[i].data.byteLength : 0; i++; }
    H.bytes = b;
  }
  if (f.data) while (i > 0 && i < ring.length && !ring[i].key) i--; // H.264: bufferen skal altid starte med et nøglebillede
  if (i) { for (const old of ring.splice(0, i)) dropDecoded(old); }
}
// Kameraet kan gå i stå uden at melde fejl (fx taget af et opkald): så kommer der ingen billeder, og intet bliver gemt
let frameAt = 0;
const camStuck = () => running && !!cam.srcObject && !document.hidden && !camSwitching && performance.now() - frameAt > 6000;
document.addEventListener('visibilitychange', () => { frameAt = performance.now(); });
setInterval(() => { if (camStuck()) { cam.play().catch(() => {}); setRec(); } }, 3000);
function onFrame(t) {
  frameAt = performance.now();
  updCap();
  // frontkameraet (under indtjekning) bruges kun til at læse skilte: ingen billeder i bufferen, ingen spring, ingen klip
  if (ci.front) { maybeReadTags(t); return; }
  if (ENG !== 'h264' && encW && encPending >= 4 && performance.now() - encLast > 3000) encGiveUp();
  if (ENG === 'h264') h264Encode(t);
  else if (encW) {
    if (encPending < 4) {
      if (!encPending) encLast = performance.now();
      encPending++;
      const w = CAP_W, h = CAP_H, ww = encW;
      createImageBitmap(cam).then((bmp) => ww.postMessage({ bmp, t, w, h, q: 0.75 }, [bmp])).catch(() => { encPending--; });
    }
  } else if (pending < 3) {
    capX.drawImage(cam, 0, 0, CAP_W, CAP_H);
    pending++;
    capC.toBlob((b) => { pending--; if (b) addFrame(t, b); }, 'image/jpeg', 0.75);
  }
  // genkendelsen er indstillet til ca. 30 billeder/sek.: ved 60 får den hvert andet billede, så spring findes som hidtil
  if (t - lastMot >= GAP30 || t < lastMot - 1) { lastMot = t; motion(t); maybeReadTags(t); }
}

// ---------- Forsinket visning (1, 2 eller 4 billeder, hver med sin forsinkelse) ----------
const screen = $('screen');
const sx = screen.getContext('2d');
const LET = ['A', 'B', 'C', 'D'];
let sel = 0, zoneEdit = null, zoneMode = false;
// Hvert billede har sin egen tid. home = følger bare den indstillede forsinkelse.
// Ellers: billedet stod på tiden a, da klokken var w, og løber derfra med farten rate (1, ½ eller ¼).
// Ny fart eller pause sætter blot et nyt anker på det sted, der vises, så billedet aldrig hopper.
// held = en finger (eller tidslinjen) holder billedet fast lige nu.
// pn = hvornår pausen begyndte: tallet i billedet står stille sammen med billedet
const pvNew = () => ({ home: true, a: 0, w: 0, rate: 1, paused: false, held: false });
const pv = [0, 1, 2, 3].map(pvNew);
const drags = new Map(), lastTap = [null, null, null, null]; // fingre på billederne lige nu, og sidste tryk pr. billede
const DBL_MS = 350;
let big = -1; // stort billede: nummeret på det billede, der fylder hele scenen (-1 = alle)
const vs = [0, 1, 2, 3].map(() => ({ cur: null, idx: -1 }));
// Billeder afkodes et par billeder før de skal vises, så der altid ligger et klar. Afkodede billeder deles mellem visningerne.
const decoded = new Set();
const perf = { shown: 0, lastShown: null, fpsShown: 0, fpsCap: 0 };
setInterval(() => {
  if (view === 'live') perf.fpsShown = perf.shown / 2; // tallet fra sidst, Live var åben
  perf.shown = 0;
  const r = ring.filter((f) => f.t > now() - 2);
  perf.fpsCap = r.length / 2;
  const el = document.getElementById('perfTxt');
  if (el) el.textContent = running ? perfText() : 'Start kameraet under Live for at se tallene.';
  fpsShow();
}, 2000);
// Kort svar ved siden af valget 30/60: virker det?
function fpsText() {
  if (S.fps === 60 && S.engine !== 'h264') return ['', '60 kræver den nye motor. Der køres med 30.'];
  if (FQ.fell) return ['warn', `60 virkede ikke her: ${FQ.why}. Der køres med 30.`];
  if (!running) return ['', 'Start kameraet under Live, vent 10 sekunder, og kig her igen.'];
  if (ENG !== 'h264' && S.fps === 60) return ['warn', 'Den nye motor virker ikke på denne enhed. Der køres med 30.'];
  if (!FQ.cam) return ['', 'Måler …'];
  const c = Math.round(FQ.cam), g = Math.round(perf.fpsCap), sz = `${cam.videoWidth}×${cam.videoHeight}`;
  const a = `Kameraet giver ${c} billeder/sek. (${sz}). Der gemmes ${g}.`;
  if (capFps() !== 60) return ['', a];
  return c >= 55 && g >= 52 ? ['ok', `60 virker. ${a}${FQ.low ? ' Opløsningen er sat ned for at nå 60, så skilte skal være ca. 1/4 tættere på.' : ''}`] : ['warn', `Ikke helt 60. ${a}`];
}
function fpsShow() { const el = document.getElementById('fpsTxt'); if (el) { const [k, txt] = fpsText(); el.textContent = txt; el.dataset.k = k; } }
function perfText() {
  return `Motor: ${ENG === 'h264' ? 'ny (H.264)' : 'standard (JPEG)'} · kameraet giver ${FQ.cam.toFixed(0)} billeder/sek. (indstillet til ${camRate(stream) || '?'}, ${cam.videoWidth}×${cam.videoHeight}) · skærm ${FQ.scr.toFixed(0)}/sek. · gemmer ${perf.fpsCap.toFixed(0)} billeder/sek. · viste ${perf.fpsShown.toFixed(0)} billeder/sek. under Live · komprimering: ${ENG === 'h264' ? 'videochippen' : encW ? 'i baggrunden' : 'på hovedtråden (langsommere)'} · tidsstempler: ${cam.requestVideoFrameCallback ? 'fra kameraet' : 'fra skærmen'} · gemt billede ${CAP_W}×${CAP_H} · buffer ${ring.length ? Math.round(now() - ring[0].t) : 0} af ${bufferSec()} s${ENG === 'h264' ? `, ${Math.round((H.bytes || 0) / 1e6)} MB · oversprunget ${H.dropped}` : ''}`;
}
let decBusy = 0;
function ensureDecoded(f, max = 12) {
  if (!f || f.bmp || f.dec || decBusy >= max) return;
  decBusy++;
  const p = createImageBitmap(f.blob);
  f.dec = p.then((b) => { decBusy--; f.dec = null; if (f.gone) { b.close && b.close(); return; } f.bmp = b; decoded.add(f); }, () => { decBusy--; f.dec = null; });
}
function setCur(v, f) {
  const o = v.cur; v.cur = f;
  if (o && o !== f && o.gone && o.bmp && !vs.some((x) => x.cur === o)) { o.bmp.close && o.bmp.close(); o.bmp = null; } // smidt ud af bufferen, mens det stod på pause
}
// Standardmotoren: sæt v.cur til billedet på tiden t, eller det nærmeste der er klar, så billedet følger fingeren under et hurtigt træk.
function jpegFrame(v, t, still) {
  const idx = findFrame(t);
  if (idx < 0) return; // ældre end bufferen: behold det sidste billede
  ensureDecoded(ring[idx]);
  if (still) { ensureDecoded(ring[idx - 1], 4); ensureDecoded(ring[idx + 1], 4); } // naboerne klar til ét billede frem/tilbage
  else for (let k = idx + 1; k < Math.min(ring.length, idx + 4); k++) ensureDecoded(ring[k], 10);
  if (ring[idx].bmp) { setCur(v, ring[idx]); return; }
  let best = null, d = v.cur ? Math.min(1.5, Math.abs(v.cur.t - t)) : 1.5;
  for (const f of decoded) { const e = Math.abs(f.t - t); if (f.bmp && e < d && (still || f.t <= t)) { best = f; d = e; } }
  if (best) setCur(v, best);
}
function dropDecoded(f) {
  f.gone = true;
  if (f.bmp) { if (!vs.some((v) => v.cur === f)) { f.bmp.close && f.bmp.close(); f.bmp = null; } decoded.delete(f); }
}
function pruneDecoded(ts) {
  for (const f of decoded) {
    if (vs.some((v) => v.cur === f)) continue;
    if (ts.some((t) => f.t > t - 0.25 && f.t < t + 0.4)) continue;
    f.bmp && f.bmp.close && f.bmp.close(); f.bmp = null; decoded.delete(f);
  }
}
const oldest = () => (ring.length ? ring[0].t : now());
// Så langt tilbage kan der spoles. Lidt luft, så billedet ikke smides ud, mens det vises. bufferSec tages med, fordi H.264
// smider et helt sekund ud ad gangen: med den glider kanten jævnt i stedet for at hoppe.
const edge = () => Math.min(now(), Math.max(oldest(), now() - bufferSec()) + 0.3);
const clampT = (t) => Math.max(edge(), Math.min(now(), t));
function resetLags() { for (let i = 0; i < 4; i++) pv[i] = pvNew(); big = -1; syncBar(); }
// mens forsinkelsen fyldes op, vises live-billedet
const filling = (i) => pv[i].home && (!ring.length || now() - S.delays[i] < ring[0].t);
function viewT(i) {
  const p = pv[i], n = now();
  if (p.home) return filling(i) ? n : n - S.delays[i];
  if (p.paused || p.held) return p.a;
  return Math.min(n, p.a + (n - p.w) * p.rate);
}
// Et billede, der afspiller, kan ikke være ældre end bufferen (slowmotion, der er gledet helt tilbage, eller en lang pause):
// fortsæt fra det ældste i normal fart. Kanten løber selv med normal fart, så herfra går det jævnt.
function settle(i) {
  const p = pv[i];
  if (p.home || p.paused || p.held || viewT(i) >= edge()) return;
  if (lastTap[i] && performance.now() - lastTap[i].t < DBL_MS) return; // måske et dobbelttryk: en gammel pause må ikke miste sit billede endnu
  p.slowEnd = p.rate !== 1 || (p.slowEnd && p.atEdge); p.atEdge = true;
  p.a = edge() + 0.05; p.w = now(); p.rate = 1;
}
// spolet, på pause eller i slowmotion (under et halvt sekund fra det indstillede tæller ikke)
const off = (i) => { const p = pv[i]; return !p.home && (p.paused || p.rate !== 1 || Math.abs(now() - viewT(i) - S.delays[i]) > 0.5); };
// sæt nyt anker på det sted, der vises nu (eller på t)
function anchor(i, t = viewT(i)) { const p = pv[i]; p.a = t; p.w = now(); p.home = false; }
function setPaused(i, on) { if (pv[i].paused === on) return; anchor(i); pv[i].paused = on; pv[i].pn = now(); settle(i); }
function setRate(i, r) { anchor(i); pv[i].rate = r; pv[i].slowEnd = false; settle(i); }
function moveView(i, sec) { anchor(i, clampT(viewT(i) + sec)); }
// ét billede frem/tilbage: til nabobilledet i bufferen (afstanden kan være 1/30 eller 1/60 s)
function stepView(i, dir) {
  let k = findFrame(viewT(i));
  if (k < 0) { if (dir < 0) return; k = findFrame(edge()); } // pausen er ældre end bufferen: frem = det ældste, der findes
  const f = ring[k + dir];
  setPaused(i, true);
  if (f && (dir > 0 || f.t >= oldest())) anchor(i, f.t);
}
// tiden på det billede, der faktisk er tegnet
const shownT = (i) => { const c = vs[i].cur; return c ? (c.t ?? c.timestamp / 1e6) : null; };
function findFrame(t) {
  let lo = 0, hi = ring.length - 1, ans = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (ring[m].t <= t) { ans = m; lo = m + 1; } else hi = m - 1; }
  return ans;
}
function fitRect(cw, ch, ox = 0, oy = 0, iw = CAP_W, ih = CAP_H) {
  const r = Math.min(cw / iw, ch / ih);
  const w = iw * r, h = ih * r;
  return { x: ox + (cw - w) / 2, y: oy + (ch - h) / 2, w, h };
}
function panes(cw, ch) {
  const n = S.views, g = 4 * (devicePixelRatio || 1);
  if (n === 1) return [{ x: 0, y: 0, w: cw, h: ch }];
  if (n === 2) {
    // ved siden af hinanden eller over hinanden: vælg den, hvor kamerabilledet fylder mest (mindst sort / mindst beskæring)
    const A = CAP_W / CAP_H, fitA = (w, h) => (w / h > A ? h * h * A : w * w / A);
    // målt på hele vinduet, ikke scenen: ellers byttede billederne plads, hver gang bjælken kom frem eller forsvandt
    const W = innerWidth, H0 = innerHeight;
    if (fitA(W / 2, H0) >= fitA(W, H0 / 2) * 0.98) return [{ x: 0, y: 0, w: cw / 2 - g / 2, h: ch }, { x: cw / 2 + g / 2, y: 0, w: cw / 2 - g / 2, h: ch }];
    return [{ x: 0, y: 0, w: cw, h: ch / 2 - g / 2 }, { x: 0, y: ch / 2 + g / 2, w: cw, h: ch / 2 - g / 2 }];
  }
  // stående skærm: fire over hinanden, når billederne så bliver større end i 2 × 2 (målt på hele vinduet som ovenfor)
  const A4 = CAP_W / CAP_H, wide = (w, h) => Math.min(w, h * A4);
  if (wide(innerWidth, innerHeight / 4) > wide(innerWidth / 2, innerHeight / 2) * 1.02) { const q = (ch - 3 * g) / 4; return [0, 1, 2, 3].map((i) => ({ x: 0, y: i * (q + g), w: cw, h: q })); }
  const w = cw / 2 - g / 2, h = ch / 2 - g / 2;
  return [{ x: 0, y: 0, w, h }, { x: cw / 2 + g / 2, y: 0, w, h }, { x: 0, y: ch / 2 + g / 2, w, h }, { x: cw / 2 + g / 2, y: ch / 2 + g / 2, w, h }];
}
// de billeder, der vises nu: alle, eller kun det store
const panesV = (cw, ch) => (big >= 0 ? [{ x: 0, y: 0, w: cw, h: ch, i: big }] : panes(cw, ch).map((p, i) => ({ ...p, i })));
// Udfyld skærm: billedet fylder hele feltet (kanterne beskæres) i stedet for sorte kanter
function coverCrop(iw, ih, R) {
  const s = Math.max(R.w / iw, R.h / ih), sw = R.w / s, sh = R.h / s;
  return [(iw - sw) / 2, (ih - sh) / 2, sw, sh];
}
function drawImg(img, R, c) {
  const d = (x, y) => (c ? sx.drawImage(img, c[0], c[1], c[2], c[3], x, y, R.w, R.h) : sx.drawImage(img, x, y, R.w, R.h));
  if (S.flip) { sx.save(); sx.translate(R.x + R.w, R.y); sx.scale(-1, 1); d(0, 0); sx.restore(); }
  else d(R.x, R.y);
}
function drawLoop() {
  requestAnimationFrame(drawLoop);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = Math.round(screen.clientWidth * dpr), ch = Math.round(screen.clientHeight * dpr);
  if (!cw || !ch) return;
  if (screen.width !== cw || screen.height !== ch) { screen.width = cw; screen.height = ch; }
  for (let i = 0; i < S.views; i++) settle(i);
  if (!running && !vs.some((v) => v.cur)) return;
  sx.fillStyle = '#000'; sx.fillRect(0, 0, cw, ch);
  if (zoneMode) {
    const R = fitRect(cw, ch);
    if (cam.readyState >= 2) sx.drawImage(cam, R.x, R.y, R.w, R.h);
    drawZone(R, true);
    pvLayout(null);
    return;
  }
  const P = panesV(cw, ch), viewTs = [], RS = [];
  P.forEach((p) => {
    const i = p.i, v = vs[i], t = viewT(i), fil = filling(i);
    viewTs.push(t);
    if (!fil) { if (ENG === 'h264') v.cur = h264Frame(i, t); else jpegFrame(v, t, pv[i].paused || pv[i].held); }
    const vb = ENG === 'h264' ? v.cur : v.cur && v.cur.bmp;
    const src = fil ? null : vb;
    const fill = S.fill && !S.showDet; // genkendelsen tegnes ovenpå hele billedet, så den kræver det ubeskårne billede
    const R = fill ? { ...p } : fitRect(p.w, p.h, p.x, p.y, src ? src.displayWidth || src.width : CAP_W, src ? src.displayHeight || src.height : CAP_H);
    RS.push(R);
    // mens forsinkelsen fyldes op, vises live-billedet, så man kan se at kameraet virker
    if (fil && cam.readyState >= 2) drawImg(cam, R, fill ? coverCrop(cam.videoWidth || CAP_W, cam.videoHeight || CAP_H, R) : null);
    else if (vb) drawImg(vb, R, fill ? coverCrop(vb.displayWidth || vb.width, vb.displayHeight || vb.height, R) : null);
    else { sx.fillStyle = '#9aa7b4'; sx.font = `${16 * dpr}px Arial`; sx.textAlign = 'center'; sx.fillText('Venter på kameraet …', p.x + p.w / 2, p.y + p.h / 2); sx.textAlign = 'start'; }
  });
  pvLayout(P, RS, dpr);
  // Billeder, der er skjult bag et stort billede, afkodes ikke, men beholder deres sidste billede (et billede på pause kan være ældre end bufferen)
  for (let i = S.views; i < 4; i++) { if (ENG === 'h264' && HP[i].dec) hpDrop(i); vs[i].cur = null; }
  const v0 = vs[P[0].i];
  if (v0.cur && v0.cur !== perf.lastShown) { perf.lastShown = v0.cur; perf.shown++; }
  if (ENG !== 'h264') pruneDecoded(viewTs);
  if (S.showDet && running && cam.readyState >= 2) drawDet(cw, ch, dpr);
  if (hold.on) { // tydeligt mærke, så man kan se at holdomgangen optages, også når knapperne er skjult
    const sec = Math.floor((Date.now() - hold.t0) / 1000), txt = `● Holdomgang ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    sx.save(); sx.font = `800 ${18 * dpr}px -apple-system,Arial,sans-serif`;
    const w = sx.measureText(txt).width + 20 * dpr, x = (cw - w) / 2, y = 12 * dpr;
    sx.fillStyle = '#c8281e'; sx.beginPath(); (sx.roundRect ? sx.roundRect(x, y, w, 34 * dpr, 8 * dpr) : sx.rect(x, y, w, 34 * dpr)); sx.fill();
    sx.fillStyle = '#fff'; sx.textBaseline = 'middle'; sx.fillText(txt, x + 10 * dpr, y + 17 * dpr); sx.restore();
  }
}
requestAnimationFrame(drawLoop);

// ---- Tekst og knapper i hvert billede (HTML oven på lærredet) ----
const pvBox = [null, null, null, null], pvUntil = [0, 0, 0, 0]; // billedets plads på skærmen, og hvor længe knaprækken vises
const secTxt = (b) => (b < 0.5 ? 'Live' : `−${Math.round(b)} s`);
// Knapper, der dukker op ved et tryk, kan først trykkes på lidt efter, så de ikke tager det andet tryk i et dobbelttryk
function showBtn(el, on) {
  if (el.classList.contains('show') === on) return;
  el.classList.toggle('show', on); el.classList.remove('armed');
  clearTimeout(el._arm); if (on) el._arm = setTimeout(() => el.classList.add('armed'), DBL_MS);
}
const pvShow = (i) => { pvUntil[i] = now() + 5; };
const ICO = {
  back: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-9 7 9 7z" fill="currentColor"/><path d="M19 5v14"/></svg>',
  fwd: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l9 7-9 7z" fill="currentColor"/><path d="M5 5v14"/></svg>',
  all: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z"/></svg>',
  pause: '<svg viewBox="0 0 12 14" aria-hidden="true"><path d="M1 1h3.4v12H1zM7.6 1H11v12H7.6z"/></svg>',
};
const pvE = [0, 1, 2, 3].map((i) => {
  const el = document.createElement('div');
  el.className = 'pv'; el.hidden = true;
  el.innerHTML = `<i class="pvF"></i><div class="pvT">${ICO.pause}<span></span></div>
    <button class="pvAll"></button>
    <div class="pvR" role="group" aria-label="Billede ${LET[i]}">
      <button data-r="0.5" aria-label="Halv fart" aria-pressed="false">½×</button><button data-r="0.25" aria-label="Kvart fart" aria-pressed="false">¼×</button>
      <button data-s="-1" aria-label="Ét billede tilbage">${ICO.back}</button><button data-s="1" aria-label="Ét billede frem">${ICO.fwd}</button>
      <button data-n aria-label="Nulstil: tilbage til den indstillede forsinkelse">Nulstil</button>
    </div>`;
  $('pvs').appendChild(el);
  const q = (c) => el.querySelector(c), row = q('.pvR');
  const o = { el, f: q('.pvF'), t: q('.pvT'), s: q('.pvT span'), all: q('.pvAll'), row, n: q('[data-n]'), rates: [...el.querySelectorAll('[data-r]')], key: '', txt: '' };
  row.addEventListener('pointerdown', () => { if (!row.classList.contains('mini')) pvShow(i); }); // står Nulstil alene, må rækken ikke folde sig ud midt i trykket
  for (const b of o.rates) b.onclick = () => {
    const r = +b.dataset.r, p = pv[i];
    pvShow(i);
    if (p.rate === r) setRate(i, 1); // tryk igen = normal fart
    else { setRate(i, r); setPaused(i, false); } // slowmotion fra en pause starter afspilningen
    syncBar();
  };
  o.n.onclick = () => { pv[i] = pvNew(); if (!row.classList.contains('mini')) pvShow(i); syncBar(); };
  o.all.onclick = () => setBig(-1);
  // ét billede ad gangen; hold nede = gentag (vent på, at billedet er tegnet, så det ikke løber fra øjet)
  for (const b of el.querySelectorAll('[data-s]')) {
    const dir = +b.dataset.s; let t0 = null, iv = null;
    const stop = () => { clearTimeout(t0); clearInterval(iv); };
    const go = () => { stepView(i, dir); pvShow(i); syncBar(); };
    b.addEventListener('pointerdown', (e) => {
      if (e.button > 0) return;
      try { b.setPointerCapture(e.pointerId); } catch {}
      stop(); go();
      let wait = 0;
      t0 = setTimeout(() => { iv = setInterval(() => { if (view !== 'live' || document.hidden) { stop(); return; } if (Math.abs((shownT(i) ?? 0) - pv[i].a) > 0.002 && ++wait < 5) return; wait = 0; go(); }, 110); }, 400);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => b.addEventListener(ev, stop));
    b.onclick = (e) => { if (!e.detail) go(); }; // tastatur og skærmlæser
  }
  return o;
});
// Kaldes for hver tegning; rører kun siden, når noget er ændret
function pvLayout(P, RS, dpr) {
  const live = running && P, bar = !document.body.classList.contains('calm') && !document.body.classList.contains('fs');
  for (let i = 0; i < 4; i++) {
    const o = pvE[i], k = live ? P.findIndex((p) => p.i === i) : -1;
    if (k < 0) { if (!o.el.hidden) { o.el.hidden = true; o.key = ''; showBtn(o.row, false); showBtn(o.all, false); } continue; }
    const p = P[k], R = RS[k], px = (v) => Math.round(v / dpr);
    const top = Math.max(px(R.y - p.y), hold.on && p.y === 0 ? 44 : 0); // under holdomgang står det røde mærke øverst
    const key = [p.x, p.y, p.w, p.h, R.x, R.y, R.w, R.h, top].join();
    if (o.key !== key) {
      o.key = key; o.el.hidden = false;
      const w = px(p.w), h = px(p.h), rb = px(R.y - p.y + R.h);
      pvBox[i] = { w, h };
      Object.assign(o.el.style, { left: px(p.x) + 'px', top: px(p.y) + 'px', width: w + 'px', height: h + 'px' });
      o.el.classList.toggle('slim', w < 330);
      Object.assign(o.f.style, { left: px(R.x - p.x) + 'px', top: px(R.y - p.y) + 'px', width: px(R.w) + 'px', height: px(R.h) + 'px' });
      Object.assign(o.t.style, { left: px(R.x - p.x) + 10 + 'px', top: top + 8 + 'px' });
      // knapperne står så langt nede som muligt: i det sorte under billedet, når der er plads, så de dækker mindst muligt
      // (og op over "Knapper" i nederste venstre hjørne, hvis de ellers ville ramme hinanden)
      const mini = o.row.classList.contains('mini'); o.row.classList.remove('mini'); // mål med alle knapper, så rækken ikke flytter sig senere
      const rh = o.row.offsetHeight, corner = !p.x && p.y + p.h >= screen.height - 2 && o.rates[0].offsetLeft < (innerWidth <= 700 || innerHeight <= 480 ? 56 : 128);
      o.row.style.top = Math.min(rb + 6, h - rh - (corner ? 58 : 6)) + 'px';
      o.row.classList.toggle('mini', mini);
    }
    const s = pv[i], drag = s.held && [...drags.values()].some((d) => d.i === i && d.moved), fil = filling(i), b = Math.max(0, (s.paused ? s.pn : now()) - viewT(i)), dev = off(i) || drag;
    const atEdge = !s.home && !s.paused && !s.held && s.rate === 1 && viewT(i) - edge() < 0.5;
    if (!atEdge) s.atEdge = s.slowEnd = false;
    let x = drag ? (b < 0.05 ? 'Live' : `−${b.toFixed(1).replace('.', ',')} s`) : secTxt(b);
    if (fil) x = `Live, forsinket om ${Math.max(1, Math.ceil(ring.length ? S.delays[i] - (now() - ring[0].t) : S.delays[i]))} s`;
    if (s.rate !== 1 && !s.home) x = (s.rate === 0.5 ? '½× ' : '¼× ') + x;
    if (atEdge) x += s.slowEnd ? ', længst tilbage, normal fart' : ', længst tilbage';
    if (bar && S.views > 1) x = LET[i] + '  ' + x; // bogstavet bruges kun sammen med "Forsinkelse A" i bjælken
    if (!bar && i === P[0].i && S.clipOn === false && !dev) x += ', klip fra';
    if (o.txt !== x) { o.txt = x; o.s.textContent = x; }
    const cls = 'pvT' + (dev ? ' dev' : '') + (s.paused && !drag ? ' pau' : '') + (drag ? ' drag' : '') + (big >= 0 || S.views === 1 ? ' lg' : '');
    if (o.t.className !== cls) o.t.className = cls;
    o.f.hidden = !(bar && S.views > 1 && big < 0 && i === sel);
    // afviger billedet, bliver Nulstil stående alene, så den næste gymnast kan rette det med ét tryk
    const full = s.paused || now() < pvUntil[i];
    if (o.row.classList.contains('mini') === full) { o.row.classList.toggle('mini', !full); if (full) showBtn(o.row, false); } // nye knapper skal låses op på ny (dobbelttryk)
    showBtn(o.row, !drag && (full || dev));
    if (o.n.classList.contains('no') === dev) o.n.classList.toggle('no', !dev);
    for (const r of o.rates) { const on = String(!s.home && s.rate === +r.dataset.r); if (r.getAttribute('aria-pressed') !== on) r.setAttribute('aria-pressed', on); }
    showBtn(o.all, big >= 0);
    if (big >= 0) { const a = S.views === 2 ? 'Begge' : `Alle ${S.views}`; if (o.all.dataset.a !== a) { o.all.dataset.a = a; o.all.innerHTML = ICO.all + a; o.all.setAttribute('aria-label', `Vis ${a.toLowerCase()} billeder`); } }
  }
}

function syncDelayUI() {
  $('delayIn').value = S.delays[sel];
  $('delayLbl').innerHTML = (S.views > 1 ? `Forsinkelse ${LET[sel]}` : 'Forsinkelse') + '<small>sek. efter springet</small>';
  for (const b of $('layoutSeg').children) b.classList.toggle('on', +b.dataset.n === S.views);
}
function setDelay(v) {
  S.delays[sel] = Math.max(0, Math.min(90, Math.round(v)));
  pv[sel] = pvNew(); // også fra pause: så ses den nye forsinkelse med det samme (man vælger billedet ved at trykke på det)
  save(); syncDelayUI(); syncBar();
}
$('dMinus').onclick = () => setDelay(S.delays[sel] - 1);
$('dPlus').onclick = () => setDelay(S.delays[sel] + 1);
$('delayIn').onchange = (e) => { const v = e.target.value.trim() === '' ? NaN : +e.target.value; if (isFinite(v)) setDelay(v); else syncDelayUI(); }; // tomt felt = behold forrige værdi
$('layoutSeg').onclick = (e) => {
  const b = e.target.closest('button'); if (!b) return;
  // billeder, der bliver stående, beholder deres tid: en gymnast kan være midt i at se sit spring
  const n0 = S.views; S.views = +b.dataset.n; if (sel >= S.views) sel = 0;
  for (let i = Math.min(n0, S.views); i < 4; i++) pv[i] = pvNew();
  big = -1; save(); syncDelayUI(); syncBar();
};
syncDelayUI();
const needCam = () => { if (running) return false; toast('Start kameraet først'); return true; };
// Bjælkens knapper gælder de billeder, man kan se: alle, eller kun det store
const shownPv = () => (big >= 0 ? [big] : [0, 1, 2, 3].slice(0, S.views));
function syncBar() {
  const L = shownPv(), all = L.length > 1 ? ' alle' : '', p = (L.every((i) => pv[i].paused) ? 'Afspil' : 'Pause') + all, n = 'Nulstil' + all;
  if ($('pause').textContent !== p) $('pause').textContent = p;
  if ($('toDelay').textContent !== n) $('toDelay').textContent = n;
}
$('back5').onclick = () => { if (!needCam()) shownPv().forEach((i) => moveView(i, -5)); };
$('fwd5').onclick = () => { if (!needCam()) shownPv().forEach((i) => moveView(i, 5)); };
$('pause').onclick = () => {
  if (needCam()) return;
  const L = shownPv(), on = !L.every((i) => pv[i].paused);
  L.forEach((i) => setPaused(i, on)); syncBar();
};
$('toDelay').onclick = () => { if (!needCam()) { shownPv().forEach((i) => { pv[i] = pvNew(); }); syncBar(); } };
syncBar();
$('flipBtn').onclick = () => { S.flip = !S.flip; save(); $('flipBtn').classList.toggle('on', S.flip); };
$('flipBtn').classList.toggle('on', S.flip);
$('fillBtn').onclick = () => { S.fill = !S.fill; save(); $('fillBtn').setAttribute('aria-pressed', S.fill); };
$('fillBtn').setAttribute('aria-pressed', S.fill);
async function camUse(ns) {
  stream.getTracks().forEach((t) => t.stop());
  stream = ns; watchStream(ns); cam.srcObject = ns; await cam.play(); prevMot = null;
  // nyt kamera kan have et andet ur i tidsstemplerne, og en læsning af det gamle billede kan hænge: start forfra
  lastCap = -1e9; lastTag = -1e9; tagBusy = false; tagReq = null; ci.multiN = 0;
  capLoop();
}
$('camSwitch').onclick = async () => {
  // sidder frontkameraet fast efter indtjekningen, prøves tilbageskiftet igen (S.facing er uændret)
  if (ci.front && !ci.open) { ciCamOp(ciToBack); return; }
  // holdomgangen optager fra det nuværende kamera: et skift ville stoppe optagelsen uden at knappen viser det
  if (hold.on) { toast('Stop holdomgang først'); return; }
  S.facing = S.facing === 'environment' ? 'user' : 'environment'; save();
  if (!running || !stream) return;
  let got = false;
  try {
    await camSwap(async () => { const ns = await camGet(S.facing); got = true; await camUse(ns); });
    toast(S.facing === 'user' ? 'Frontkamera' : 'Bagkamera');
  } catch {
    // det nye kamera kunne ikke åbnes: det gamle kører stadig, så valget skal også pege på det (ellers åbnes det forkerte ved næste start)
    if (!got) { S.facing = S.facing === 'environment' ? 'user' : 'environment'; save(); }
    toast('Kunne ikke skifte kamera');
  }
};
// ---- Fingre på billedet ----
// Billedet fryser, så snart fingeren rører det. Slippes det igen uden træk, er det et tryk: pause/afspil for kun det billede.
// Trækkes der vandret, følger billedet fingeren (venstre = tilbage, højre = frem mod live) og fortsætter derfra ved slip.
// Dobbelttryk = stort billede og tilbage igen; det første tryk fortrydes, så pausen er uændret.
// Hver finger har sit eget træk, så to personer kan bruge hver sit billede samtidig.
function paneAt(e) {
  const r = screen.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const d = (p) => Math.max(p.x - x, 0, x - p.x - p.w) + Math.max(p.y - y, 0, y - p.y - p.h); // rammes stregen mellem to billeder, tages det nærmeste
  // samme mål som tegningen (devicePixelRatio indgår kun i afstanden mellem billederne)
  return panesV(r.width, r.height).reduce((a, b) => (d(b) < d(a) ? b : a)).i;
}
// Træk: et kvart iPad-billede i bredden er ca. 7 s (84 px pr. sekund, ca. 1,5 cm), så man kan ramme et bestemt sted i en salto.
// Hurtige træk tæller op til 6 gange så meget: et hurtigt strøg spoler ca. 20 s.
const pxPerSec = (i) => Math.max(60, Math.min(110, (pvBox[i] ? pvBox[i].w : 590) / 7));
const dragGain = (v) => 1 + 5 * Math.max(0, Math.min(1, (v - 600) / 1600));
screen.addEventListener('pointerdown', (e) => {
  if (zoneMode || !running || e.button > 0) return;
  const i = paneAt(e);
  for (const d of drags.values()) if (d.i === i) return; // finger nr. to på samme billede tæller ikke
  if (sel !== i) { sel = i; syncDelayUI(); }
  const p = pv[i], snap = { ...p };
  anchor(i); p.held = true;
  drags.set(e.pointerId, { i, p, snap, x0: e.clientX, y0: e.clientY, x: e.clientX, ts: e.timeStamp, v: 0, moved: false, far: false });
  try { screen.setPointerCapture(e.pointerId); } catch {}
});
screen.addEventListener('pointermove', (e) => {
  const d = drags.get(e.pointerId);
  if (!d || zoneMode || pv[d.i] !== d.p) return;
  if (!d.moved) {
    const dx = Math.abs(e.clientX - d.x0), dy = Math.abs(e.clientY - d.y0);
    if (dx < 10 || dx < dy * 0.8) { if (dx + dy > 30) d.far = true; return; }
    // trækket regnes fra dette sted, så de første 10 px ikke giver et hop
    d.moved = true; d.x = e.clientX; d.ts = e.timeStamp; lastTap[d.i] = null; return;
  }
  const dx = e.clientX - d.x, dt = Math.max(8, e.timeStamp - d.ts);
  if (!dx) return;
  d.x = e.clientX; d.ts = e.timeStamp;
  d.v += (Math.abs(dx) / dt * 1000 - d.v) * Math.min(1, dt / 50); // farten udjævnes over ca. 50 ms
  d.p.a = clampT(d.p.a + (dx / pxPerSec(d.i)) * dragGain(d.v));
});
function dragEnd(e, cancel) {
  const d = drags.get(e.pointerId);
  if (!d) return;
  drags.delete(e.pointerId);
  const { i, p } = d;
  if (pv[i] !== p) return; // nulstillet imens
  if (d.moved) { p.held = false; p.w = now(); p.slowEnd = false; settle(i); pvShow(i); }
  else if (cancel || d.far) Object.assign(p, d.snap); // ikke et tryk (fx en strygning op ad): som om intet var sket
  else {
    const t = performance.now(), L = lastTap[i];
    if (L && t - L.t < DBL_MS && Math.hypot(e.clientX - L.x, e.clientY - L.y) < 90) { Object.assign(p, L.snap); lastTap[i] = null; dblTap(i); }
    else {
      lastTap[i] = { t, x: e.clientX, y: e.clientY, snap: d.snap };
      p.held = false; p.w = now(); p.paused = !d.snap.paused; p.pn = now(); settle(i); pvShow(i);
    }
  }
  syncBar();
}
screen.addEventListener('pointerup', (e) => dragEnd(e, false));
screen.addEventListener('pointercancel', (e) => dragEnd(e, true));
screen.addEventListener('lostpointercapture', (e) => dragEnd(e, true)); // hvis systemet tager fingeren uden at sige til
function dblTap(i) {
  if (S.views > 1) { setBig(big >= 0 ? -1 : i); return; }
  if (document.body.classList.contains('fs')) fsOff(true); else fsOn(); // med ét billede: fuld skærm til/fra
}
function setBig(i) {
  big = i; if (i >= 0) sel = i;
  pvUntil.fill(0);
  syncDelayUI(); syncBar();
}

// Tidslinje: viser hvor i optagelsen det valgte billede er, og kan trækkes
const scrub = $('scrub');
let scrubP = null; // det billede, tidslinjen holder fast i, mens den trækkes
scrub.addEventListener('pointerdown', () => { if (!running) return; scrubP = pv[sel]; anchor(sel); scrubP.held = true; });
const scrubEnd = () => {
  if (!scrubP) return;
  const i = pv.indexOf(scrubP); scrubP = null;
  if (i >= 0) { pv[i].held = false; pv[i].w = now(); settle(i); }
  scrub.blur(); // ellers følger den ikke med tiden bagefter
};
['pointerup', 'pointercancel', 'change'].forEach((ev) => scrub.addEventListener(ev, scrubEnd));
scrub.addEventListener('input', () => {
  const lo = oldest(), hi = now(), i = scrubP ? pv.indexOf(scrubP) : sel;
  if (i >= 0) anchor(i, clampT(lo + (scrub.value / 1000) * (hi - lo)));
});
setInterval(() => {
  syncBar();
  if (!running && !ring.length) { $('scrubTxt').textContent = '—'; return; }
  const lo = oldest(), hi = now(), t = viewT(sel);
  if (!scrubP && document.activeElement !== scrub) scrub.value = Math.round(((t - lo) / Math.max(1, hi - lo)) * 1000);
  $('scrubTxt').textContent = (S.views > 1 ? LET[sel] + ' ' : '') + secTxt(Math.max(0, hi - t));
}, 200);
$('moreBtn').onclick = () => { const o = $('bar').classList.toggle('open'); $('moreBtn').setAttribute('aria-expanded', o); };
// Bjælken og toppen skjules efter 8 s uden berøring. Et tryk på billedet henter dem IKKE frem: det ville flytte billedet under
// fingeren midt i et dobbelttryk, og gymnasterne skal kun bruge billedets egne knapper. Træneren trykker på "Knapper" nederst til venstre.
let calmT = null;
function wake() { document.body.classList.remove('calm'); calmArm(); }
function calmArm() {
  clearTimeout(calmT);
  calmT = setTimeout(() => {
    // skjul aldrig, mens en finger er på billedet, eller mens en dialog/et panel er åbent
    const open = drags.size || scrubP || !$('player').hidden || !$('cmp').hidden || !$('ci').hidden || !$('gate').hidden || $('bar').classList.contains('open') || document.activeElement?.matches?.('input,select');
    if (running && view === 'live' && !zoneMode && !open) document.body.classList.add('calm');
    else if (running && view === 'live') calmArm();
  }, 8000);
}
document.addEventListener('pointerdown', calmArm, true);
$('barBtn').onclick = wake;
wake();

// ---------- Fuld skærm ----------
// Skjuler alle knapper (og browserens bjælker, hvor det er muligt). Et tryk viser "Afslut" nederst til venstre i 3 s.
let fsT = null;
const fsCur = () => document.fullscreenElement || document.webkitFullscreenElement || null;
function fsShowExit() {
  showBtn($('fsExit'), true);
  clearTimeout(fsT); fsT = setTimeout(() => showBtn($('fsExit'), false), 3000);
}
function fsOn() {
  if (needCam() || view !== 'live' || zoneMode) return;
  document.body.classList.add('fs');
  $('bar').classList.remove('open'); $('moreBtn').setAttribute('aria-expanded', false);
  const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (req) { try { const p = req.call(el); if (p && p.catch) p.catch(() => {}); } catch {} }
  fsShowExit();
}
function fsOff(keep) { // keep: lad knapperne være skjult, hvis de var det (dobbelttryk på billedet)
  if (!document.body.classList.contains('fs')) return;
  document.body.classList.remove('fs');
  clearTimeout(fsT); showBtn($('fsExit'), false);
  if (fsCur()) { const ex = document.exitFullscreen || document.webkitExitFullscreen; try { const p = ex.call(document); if (p && p.catch) p.catch(() => {}); } catch {} }
  if (keep) calmArm(); else wake();
}
$('fsBtn').onclick = fsOn;
$('fsExit').onclick = (e) => { e.stopPropagation(); fsOff(); };
['fullscreenchange', 'webkitfullscreenchange'].forEach((ev) => document.addEventListener(ev, () => { if (!fsCur()) fsOff(); }));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fsOff(); });
$('stage').addEventListener('pointerup', (e) => { if (document.body.classList.contains('fs') && e.target.id !== 'fsExit') fsShowExit(); });

// ---------- Luftfelt og opstillinger ----------
// Et luftfelt er et område af billedet over redskabet, hvor gymnasterne er i luften.
// Bevægelse i et af den valgte opstillings felter = et spring. Andre baner i billedet tæller ikke.
function drawZone(R, editing) {
  const zs = (editing ? zoneEdit : preset().zones) || [];
  sx.save();
  sx.lineWidth = 3 * Math.min(2, devicePixelRatio || 1);
  const dpr = Math.min(2, devicePixelRatio || 1);
  const P = (q) => [R.x + q.x * R.w, R.y + q.y * R.h];
  let laneNo = 0;
  zs.concat(dragZone ? [dragZone] : []).forEach((z) => {
    if (z.type === 'lane') {
      laneNo++;
      const poly = lanePoly(z.pts).map(P);
      sx.beginPath(); poly.forEach(([x, y], i) => (i ? sx.lineTo(x, y) : sx.moveTo(x, y))); sx.closePath();
      sx.fillStyle = editing ? '#3fa9f533' : '#3fa9f518'; sx.fill();
      sx.strokeStyle = '#3fa9f5'; sx.stroke();
      // pil fra start mod slut, så man kan se løberetningen
      const [s1, s2, e1, e2] = z.pts.map(P);
      const a = [(s1[0] + s2[0]) / 2, (s1[1] + s2[1]) / 2], b = [(e1[0] + e2[0]) / 2, (e1[1] + e2[1]) / 2];
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), hl = 16 * dpr;
      sx.beginPath(); sx.moveTo(a[0], a[1]); sx.lineTo(b[0], b[1]);
      sx.lineTo(b[0] - hl * Math.cos(ang - 0.5), b[1] - hl * Math.sin(ang - 0.5)); sx.moveTo(b[0], b[1]);
      sx.lineTo(b[0] - hl * Math.cos(ang + 0.5), b[1] - hl * Math.sin(ang + 0.5)); sx.stroke();
      sx.fillStyle = '#3fa9f5'; sx.font = `800 ${16 * dpr}px -apple-system,Arial,sans-serif`; sx.fillText(`Bane ${laneNo}`, a[0] + 6 * dpr, a[1] - 6 * dpr);
      return;
    }
    const x = R.x + z.x0 * R.w, y = R.y + z.y0 * R.h, w = (z.x1 - z.x0) * R.w, h = (z.y1 - z.y0) * R.h;
    sx.fillStyle = editing ? '#ffe16933' : '#ffe16918'; sx.fillRect(x, y, w, h);
    sx.strokeStyle = '#ffe169'; sx.strokeRect(x, y, w, h);
  });
  // punkter til en bane, der er ved at blive tegnet
  if (editing && lanePts.length) {
    sx.fillStyle = '#3fa9f5';
    lanePts.forEach((q, i) => { const [x, y] = P(q); sx.beginPath(); sx.arc(x, y, 8 * dpr, 0, Math.PI * 2); sx.fill(); sx.fillText(String(i + 1), x + 10 * dpr, y - 10 * dpr); });
  }
  sx.restore();
}
// "Vis genkendelse": et lille live-billede i hjørnet, hvor felterne lyser op ved bevægelse og blinker grønt, når et spring gemmes.
// Live, fordi springgenkendelsen kører på live-billedet og ikke på det forsinkede.
const detS = new WeakMap();
function detSet(z, lvl) { const d = detS.get(z) || {}; d.lvl = lvl; detS.set(z, d); }
function detFlash(z) { const d = detS.get(z) || {}; d.flash = now(); detS.set(z, d); }
function drawDet(cw, ch, dpr) {
  const w = Math.round(cw * (cw > ch ? 0.3 : 0.45)), h = Math.round((w * CAP_H) / CAP_W);
  const R = { x: cw - w - 10 * dpr, y: ch - h - 10 * dpr, w, h };
  sx.save();
  sx.drawImage(cam, R.x, R.y, R.w, R.h);
  sx.strokeStyle = '#fff'; sx.lineWidth = 2 * dpr; sx.strokeRect(R.x, R.y, R.w, R.h);
  const P = (q) => [R.x + q.x * R.w, R.y + q.y * R.h];
  let lane = 0;
  for (const z of preset().zones) {
    const st = detS.get(z) || {}, on = Math.min(1, st.lvl || 0), hit = st.flash && now() - st.flash < 1.5;
    const col = hit ? '46,204,113' : z.type === 'lane' ? '63,169,245' : '255,225,105';
    sx.beginPath();
    if (z.type === 'lane') { lanePoly(z.pts).map(P).forEach(([x, y], i) => (i ? sx.lineTo(x, y) : sx.moveTo(x, y))); sx.closePath(); }
    else sx.rect(R.x + z.x0 * R.w, R.y + z.y0 * R.h, (z.x1 - z.x0) * R.w, (z.y1 - z.y0) * R.h);
    sx.fillStyle = `rgba(${col},${hit ? 0.55 : 0.08 + on * 0.5})`; sx.fill();
    sx.strokeStyle = `rgb(${col})`; sx.lineWidth = (on >= 1 || hit ? 3 : 1.5) * dpr; sx.stroke();
    if (z.type === 'lane') { lane++; const [x, y] = P(z.pts[0]); sx.fillStyle = `rgb(${col})`; sx.font = `800 ${12 * dpr}px -apple-system,Arial,sans-serif`; sx.fillText(String(lane), x + 4 * dpr, y - 4 * dpr); }
  }
  sx.fillStyle = '#000c'; sx.fillRect(R.x, R.y, 118 * dpr, 22 * dpr);
  sx.fillStyle = '#fff'; sx.font = `700 ${12 * dpr}px -apple-system,Arial,sans-serif`; sx.textBaseline = 'middle';
  sx.fillText(S.clipOn === false ? 'Genkendelse, klip fra' : 'Genkendelse, live', R.x + 6 * dpr, R.y + 11 * dpr);
  sx.restore();
}
function syncDetUI() { const b = $('detBtn'); b.classList.toggle('on', !!S.showDet); b.setAttribute('aria-pressed', !!S.showDet); }
$('detBtn').onclick = () => { S.showDet = !S.showDet; save(); syncDetUI(); };
syncDetUI();
function syncPresetUI() {
  const sel = $('presetSel');
  sel.innerHTML = S.presets.map((p, i) => `<option value="${i}"${i === S.pi ? ' selected' : ''}>${esc(p.name)}${p.zones.length ? '' : ' (intet felt)'}</option>`).join('') + '<option value="new">＋ Ny opstilling</option>';
}
let zoneBack = -1; // en ny opstilling, der ikke er gemt endnu: her vendes tilbage til ved Annullér
function zoneDrop() { if (zoneBack < 0) return; S.presets.pop(); S.pi = Math.min(zoneBack, S.presets.length - 1); zoneBack = -1; save(); }
$('zoneNo').onclick = () => { zoneMode = false; zoneEdit = null; lanePts = []; $('zoneHelp').hidden = true; zoneDrop(); syncPresetUI(); prevMot = null; active = null; setRec(); toast('Felterne er ikke ændret'); };
function openZoneEdit() {
  if (!running) { toast('Start kameraet først'); zoneDrop(); syncPresetUI(); return; }
  disarm($('zoneDel'));
  zoneMode = true; zoneEdit = preset().zones.map((z) => ({ ...z })); lanePts = []; setZoneKind('air');
  $('zoneName').value = preset().name;
  $('zoneDel').hidden = S.presets.length < 2;
  $('zoneHelp').hidden = false; zonePlace();
}
$('presetSel').onchange = (e) => {
  const v = e.target.value;
  // en opstilling uden felt gemmer ingen spring: samme kode som "Klip fra" og "Indstil felter"
  if (v === 'new' || !S.presets[+v]?.zones.length) { syncPresetUI(); trainerGate(() => presetPick(v)); } else presetPick(v);
};
function presetPick(v) {
  if (v === 'new') {
    zoneBack = S.pi; S.presets.push({ name: `Opstilling ${S.presets.length + 1}`, zones: [] });
    S.pi = S.presets.length - 1;
  } else S.pi = Math.min(+v, S.presets.length - 1);
  save(); syncPresetUI(); prevMot = null; active = null; setRec();
  if (!preset().zones.length) openZoneEdit(); else toast(`Springgenkendelse: ${preset().name}`);
}
syncPresetUI();
// Klip til/fra: under teknik eller opvarmning kan klip slås fra, så der ikke bruges plads.
// Den forsinkede visning kører videre som normalt.
function syncClipUI() {
  const on = S.clipOn !== false, b = $('clipBtn');
  b.textContent = on ? 'Klip: til' : 'Klip: fra';
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', on);
  setRec();
}
function clipToggle() { S.clipOn = S.clipOn === false; save(); syncClipUI(); toast(S.clipOn ? 'Klip slået til: spring gemmes' : 'Klip slået fra: intet bliver gemt'); }
$('clipBtn').onclick = () => (S.clipOn === false ? clipToggle() : trainerGate(clipToggle)); // at slå klip fra kræver trænerkoden
$('zoneBtn').onclick = () => (running ? trainerGate(openZoneEdit) : openZoneEdit());
$('zoneClear').onclick = () => { zoneEdit = []; lanePts = []; };
// To slags felter: luftfelt (bevægelse i luften = spring) og bane (bevægelse der flytter sig hurtigt langs banen = spring).
let zoneKind = 'air', lanePts = [];
const ZONE_TXT = {
  air: 'Luftfelt: bevægelse i feltet tæller som et spring. Træk et felt hen over luften, hvor gymnasterne er i luften på det redskab, der skal tælle. Op til 4 felter.',
  lane: 'Bane: hurtigt løb hen ad banen tæller som et spring. Tryk på banens to hjørner, hvor gymnasterne starter, og derefter de to hjørner i den ende, hvor de lander. Tag gerne lidt luft over banen med. Op til 4 felter.',
};
function setZoneKind(k) {
  zoneKind = k; lanePts = [];
  for (const b of $('zoneKind').children) b.classList.toggle('on', b.dataset.k === k);
  $('zoneTxt').textContent = ZONE_TXT[k];
  // baner ligger typisk nederst i billedet: flyt hjælpeboksen op, så den ikke dækker
  // (har træneren selv flyttet boksen, bliver den, hvor den er)
  const h = $('zoneHelp'); if (!zonePos) { h.style.top = k === 'lane' ? '12px' : ''; h.style.bottom = k === 'lane' ? 'auto' : ''; }
}
// Hjælpeboksen kan trækkes væk (håndtaget øverst) og gøres lille, så den ikke dækker, mens felterne stilles ind.
// Placeringen huskes, til siden genindlæses.
let zonePos = null;
function zonePlace() {
  const h = $('zoneHelp');
  if (!zonePos || h.hidden) return;
  const st = $('stage').getBoundingClientRect(), r = h.getBoundingClientRect();
  const x = Math.max(4, Math.min(st.width - r.width - 4, zonePos.x)), y = Math.max(4, Math.min(st.height - r.height - 4, zonePos.y));
  Object.assign(h.style, { left: x + 'px', top: y + 'px', bottom: 'auto', transform: 'none' });
}
{
  const g = $('zoneGrip'); let d = null;
  g.addEventListener('pointerdown', (e) => {
    const h = $('zoneHelp'), r = h.getBoundingClientRect(), st = $('stage').getBoundingClientRect();
    d = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top, st };
    try { g.setPointerCapture(e.pointerId); } catch {}
    g.classList.add('on'); e.preventDefault();
  });
  g.addEventListener('pointermove', (e) => {
    if (!d || e.pointerId !== d.id) return;
    zonePos = { x: e.clientX - d.st.left - d.dx, y: e.clientY - d.st.top - d.dy }; zonePlace();
  });
  const end = (e) => { if (d && e.pointerId === d.id) { d = null; g.classList.remove('on'); } };
  g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
  window.addEventListener('resize', () => zonePlace());
}
$('zoneMin').onclick = () => {
  const h = $('zoneHelp'), m = h.classList.toggle('min');
  $('zoneMin').textContent = m ? 'Vis' : 'Gør lille'; $('zoneMin').setAttribute('aria-pressed', m);
  zonePlace();
};
$('zoneKind').onclick = (e) => { const b = e.target.closest('button'); if (b) setZoneKind(b.dataset.k); };
$('zoneDel').onclick = (e) => trainerGate(() => zoneDelTap(e));
function zoneDelTap(e) {
  if (!confirm2(e.target, 'Tryk igen for at slette')) return;
  S.presets.splice(S.pi, 1); S.pi = 0; save();
  zoneMode = false; zoneEdit = null; $('zoneHelp').hidden = true; syncPresetUI();
}
$('zoneDone').onclick = (e) => {
  if (zoneEdit && !zoneEdit.length && !confirm2(e.currentTarget, 'Uden felt gemmes ingen spring. Tryk igen')) return;
  zoneBack = -1;
  zoneMode = false; $('zoneHelp').hidden = true;
  const p = preset();
  if (zoneEdit) p.zones = zoneEdit;
  p.name = $('zoneName').value.trim() || p.name;
  save(); syncPresetUI();
  zoneEdit = null; prevMot = null; active = null; setRec();
  toast(p.zones.length ? `${p.name}: ${p.zones.length} felt${p.zones.length > 1 ? 'er' : ''} gemt` : `${p.name} har intet felt, så der findes ingen spring`);
};
let dragFrom = null, dragZone = null;
screen.addEventListener('pointerdown', (e) => {
  if (!zoneMode) return;
  if (zoneKind === 'lane') {
    if (zoneEdit.length >= 4) { toast('Der kan højst være 4 felter. Tryk på "Ryd felter" for at starte forfra.'); return; }
    lanePts.push(toNorm(e));
    if (lanePts.length === 2) toast('Godt. Tryk nu på de to hjørner i den ende, hvor de lander.');
    if (lanePts.length === 4) { zoneEdit.push({ type: 'lane', pts: lanePts }); lanePts = []; toast('Banen er tegnet. Pilen viser løberetningen.'); }
    return;
  }
  const p = toNorm(e); dragFrom = p; dragZone = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
  screen.setPointerCapture(e.pointerId);
});
screen.addEventListener('pointermove', (e) => {
  if (!zoneMode || !dragFrom || zoneKind === 'lane') return;
  const p = toNorm(e);
  dragZone = { x0: Math.min(dragFrom.x, p.x), y0: Math.min(dragFrom.y, p.y), x1: Math.max(dragFrom.x, p.x), y1: Math.max(dragFrom.y, p.y) };
});
screen.addEventListener('pointerup', () => {
  if (!zoneMode) return;
  if (dragZone && dragZone.x1 - dragZone.x0 >= 0.04 && dragZone.y1 - dragZone.y0 >= 0.04 && zoneEdit.length < 4) zoneEdit.push(dragZone);
  dragFrom = null; dragZone = null;
});
function toNorm(e) {
  const r = screen.getBoundingClientRect();
  const R = fitRect(r.width, r.height);
  const cl = (v) => Math.max(0, Math.min(1, v));
  return { x: cl((e.clientX - r.left - R.x) / R.w), y: cl((e.clientY - r.top - R.y) / R.h) };
}

// ---------- Springgenkendelse ----------
// En fejl i felt.js må aldrig stoppe optagelsen: feltet falder tilbage til den almindelige genkendelse, og træneren får besked
function feltFejl(e) { console.warn('felt', e); preset().zones.forEach((z) => { if (z.f) z.f.til = false; }); toast('Feltet virker ikke som det skal. Sæt det op igen med Opsæt felt.'); }
let feltLuk = null; // lukker panelet Opsæt felt; sættes, når det er bygget
const felt = window.Felt ? new window.Felt.Motor() : null; // felt.js: felter lært af prøvespring
let prevMot = null, motAbove = 0, active = null, lastAbove = 0, camCalmUntil = 0;
// Person tæt på kameraet (går forbi iPad'en, bærer noget): én stor klat bevægelse, der rører billedets kant
// (siden eller bunden) og er høj, eller en stor del af billedet, der har ændret sig på et halvt sekund.
// En gymnast i luftfeltet er lille-til-mellemstor og rører ikke kanten. Mens det står på (og NEAR.hold s efter)
// tæller bevægelse i felterne ikke. Et spring, der var i gang, beholdes kun, hvis feltet var stille i NEAR.gap s
// før personen kom, eller personen endnu ikke har nået luftfeltet (kommer ind fra kanten); ellers var det personen selv.
const NEAR = { cell: 12, cellMin: 0.08, rows: 6, cells: 10, occ: 18, occBack: 0.5, frames: 2, hold: 1.0, gap: 0.4, laneBack: 0.5, clean: 0.6 };
let nearRun = 0, nearUntil = -1e9, nearB = null, sideB = null; // sideB: største klat, når den rører billedets side (uanset størrelse)
const motHist = []; // {t, g}: gråtonebilleder til sammenligning NEAR.occBack s tilbage
function nearBlob(cells, GW, GH) {
  // største sammenhængende klat af celler med bevægelse (8-naboer)
  const seen = new Uint8Array(GW * GH), st = [];
  let best = null;
  for (let k = 0; k < cells.length; k++) {
    if (!cells[k] || seen[k]) continue;
    let n = 0, x0 = GW, x1 = -1, y0 = GH, y1 = -1;
    seen[k] = 1; st.push(k);
    while (st.length) {
      const q = st.pop(), qx = q % GW, qy = (q / GW) | 0;
      n++; if (qx < x0) x0 = qx; if (qx > x1) x1 = qx; if (qy < y0) y0 = qy; if (qy > y1) y1 = qy;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = qx + dx, ny = qy + dy;
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
        const r = ny * GW + nx;
        if (cells[r] && !seen[r]) { seen[r] = 1; st.push(r); }
      }
    }
    if (!best || n > best.n) best = { n, x0, x1, y0, y1 };
  }
  return best;
}
let springs = []; // {id,start,end,votes,state}
let lockFrom = null; // ringbuffer må ikke slette billeder efter dette tidspunkt, før klip er lavet
let springNo = 0;
function resetSpringState() { active = null; springs = []; lockFrom = null; motAbove = 0; nearRun = 0; nearUntil = -1e9; motHist.length = 0; }
function motion(t) {
  motX.drawImage(cam, 0, 0, MOT_W, MOT_H);
  const d = motX.getImageData(0, 0, MOT_W, MOT_H).data;
  const g = new Uint8Array(MOT_W * MOT_H);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
  if (!prevMot) { prevMot = g; motHist.length = 0; return; }
  const diff = new Uint8Array(g.length);
  let allCh = 0;
  for (let k = 0; k < g.length; k++) if (Math.abs(g[k] - prevMot[k]) > 26) { diff[k] = 1; allCh++; }
  prevMot = g;
  const near = nearCheck(t, g, diff);
  if (felt) try { felt.billede(t, g, allCh / g.length > 0.45); } catch (e) { feltFejl(e); }
  // højeste andel bevægelse i et af felterne (hvert felt måles for sig, så et lille felt ikke drukner)
  let frac = 0, inCh = 0, inN = 0;
  for (const z of preset().zones) {
    if (z.type === 'lane') continue;
    const x0 = Math.floor(z.x0 * MOT_W), x1 = Math.ceil(z.x1 * MOT_W), y0 = Math.floor(z.y0 * MOT_H), y1 = Math.ceil(z.y1 * MOT_H);
    let ch = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { n++; ch += diff[y * MOT_W + x]; }
    if (n && !(felt && felt.egen(z))) frac = Math.max(frac, (ch / n) * 100);
    if (n) detSet(z, ch / n * 100 / S.sens);
    inCh += ch; inN += n;
  }
  // baner tæller som "inde", så en der løber på banen ikke får et spring på trampetten smidt væk
  for (const z of preset().zones) {
    if (z.type !== 'lane') continue;
    const L = laneMask(z);
    for (let j = 0; j < L.idx.length; j++) inCh += diff[L.idx[j]];
    inN += L.idx.length;
  }
  const global = (allCh / g.length) * 100, feltHvil = global > 45 || t < camCalmUntil || S.clipOn === false || ci.open;
  if (felt && feltHvil) felt.hvil();
  // bevægelse uden for luftfelterne: en person tæt på kameraet (går forbi, bærer en måtte) fylder meget af billedet
  const outside = g.length - inN > 0 ? (Math.max(0, allCh - inCh) / (g.length - inN)) * 100 : 0;
  const th = S.sens;
  const m = $('meter');
  m.style.width = Math.min(100, (frac / (th * 3)) * 100) + '%';
  m.classList.toggle('hot', frac > th);
  // hele billedet ændrer sig: iPad'en bliver flyttet, eller kameraet justerer lys/fokus. Hold pause i 3 s bagefter,
  // så folk der står i felterne på det nye sted ikke bliver til spring
  if (global > 45) camCalmUntil = t + 3;
  if (t < camCalmUntil) { active = null; motAbove = 0; laneT = new WeakMap(); return; }
  if (S.clipOn === false) { active = null; motAbove = 0; laneT = new WeakMap(); return; } // klip slået fra, fx under teknik
  if (ci.open) { active = null; motAbove = 0; laneT = new WeakMap(); return; } // indtjekning: ingen spring imens
  if (near) {
    if (t > nearUntil) nearStart(t);
    nearUntil = t + NEAR.hold;
  }
  const passing = t < nearUntil; // nogen går tæt forbi kameraet: bevægelsen i felterne er dem
  laneStep(t, diff, passing);
  if (felt) preset().zones.forEach((z, k, l) => { // felter lært af prøvespring: kun bevægelse, der følger prøvespringets bane, tæller
    if (!felt.egen(z)) return;
    let r = null; try { r = felt.trin(z, t, diff, S.sens, passing); } catch (e) { feltFejl(e); }
    if (r) { lastMove = now(); newSpring(r.a, r.b, { key: 'felt' + k, d: l.length > 1 ? `${preset().name} · ${z.navn || k + 1}` : preset().name, near: z.type === 'lane' ? { x: (z.pts[2].x + z.pts[3].x) / 2, y: (z.pts[2].y + z.pts[3].y) / 2 } : null }); detFlash(z); }
  });
  if (passing) { active = null; motAbove = 0; return; }
  const above = frac > th;
  if (above) lastMove = now();
  if (!active) {
    motAbove = above ? motAbove + 1 : 0;
    if (motAbove >= 2) { active = { start: t - 0.1, fg: 0, cut: null }; lastAbove = t; }
  } else {
    if (above) {
      // pause i feltet: husk hvor springet kunne slutte, hvis en forbipasserende overtager bagefter
      if (t - lastAbove >= NEAR.gap) active.cut = { end: lastAbove, fg: active.fg };
      lastAbove = t;
      // så længe ingen fra siden er nået ind over feltet, er bevægelsen gymnastens egen
      if (sideB && !awayFrom(sideB)) active.dirty = true;
      else if (!active.dirty) { active.clean = t; active.cleanFg = active.fg; }
    }
    if (outside > FG_LIMIT) active.fg++;
    if (t - active.start > 8) { active = null; motAbove = 0; return; } // nogen står i feltet
    if (t - lastAbove > 0.7) { airDone(lastAbove, active.fg); active = null; motAbove = 0; }
  }
}
function airDone(end, fg) {
  const dur = end - active.start;
  if (dur >= 0.25 && dur <= 6 && fg < 3) { newSpring(active.start, end); preset().zones.forEach((z) => z.type !== 'lane' && detFlash(z)); }
}
function nearCheck(t, g, diff) {
  // 1) største klat på et groft gitter (16×9 celler): rører siden/bunden og er høj nok
  const C = NEAR.cell, GW = Math.floor(MOT_W / C), GH = Math.floor(MOT_H / C), cnt = new Uint16Array(GW * GH);
  for (let y = 0; y < GH * C; y++) { const r = ((y / C) | 0) * GW; for (let x = 0; x < GW * C; x++) if (diff[y * MOT_W + x]) cnt[r + ((x / C) | 0)]++; }
  const min = C * C * NEAR.cellMin, cells = new Uint8Array(GW * GH);
  for (let k = 0; k < cnt.length; k++) cells[k] = cnt[k] >= min ? 1 : 0;
  const b = nearBlob(cells, GW, GH);
  // bunden tæller kun, når der ikke er et spring i gang: en gymnast der lander tæt på kameraet rører også bunden,
  // men en forbipasserende kommer ind fra siden (ellers blev store gymnaster tæt på kameraet taget for forbipasserende)
  sideB = b && (b.x0 === 0 || b.x1 === GW - 1) ? { x0: b.x0 / GW, x1: (b.x1 + 1) / GW, y0: b.y0 / GH, y1: (b.y1 + 1) / GH } : null;
  const edge = b && (b.x0 === 0 || b.x1 === GW - 1 || (!active && b.y1 === GH - 1));
  const big = edge && b.y1 - b.y0 + 1 >= NEAR.rows && b.n >= NEAR.cells;
  // 2) stor del af billedet ændret i forhold til for et halvt sekund siden (også ensfarvet tøj, der dækker feltet)
  const lh = motHist[motHist.length - 1];
  if (lh && (t < lh.t || t - lh.t > 1)) motHist.length = 0; // kameraskift/pause: start forfra
  motHist.push({ t, g });
  if (motHist.length > 90) motHist.shift();
  while (motHist.length > 2 && motHist[1].t <= t - NEAR.occBack) motHist.shift();
  let occ = 0;
  if (motHist.length > 1 && t - motHist[0].t >= NEAR.occBack * 0.8) {
    const o = motHist[0].g;
    for (let k = 0; k < g.length; k += 2) if (Math.abs(g[k] - o[k]) > 26) occ++;
    occ = (occ * 2 / g.length) * 100;
  }
  nearB = big ? { x0: b.x0 / GW, x1: (b.x1 + 1) / GW, y0: b.y0 / GH, y1: (b.y1 + 1) / GH } : null;
  nearRun = big || occ >= NEAR.occ ? nearRun + 1 : 0;
  return nearRun >= NEAR.frames;
}
const awayFrom = (b) => preset().zones.every((z) => z.type === 'lane' || b.x1 < z.x0 || b.x0 > z.x1 || b.y1 < z.y0 || b.y0 > z.y1); // rører klatten intet luftfelt?
function nearStart(t) {
  // et spring i gang: behold kun den del, der sluttede med en pause i feltet, før personen kom
  if (active) {
    // personen er kommet ind fra kanten og har endnu ikke nået luftfeltet: bevægelsen i feltet var en anden (springet)
    const away = nearB && awayFrom(nearB);
    const c = away || t - lastAbove >= NEAR.gap ? { end: lastAbove, fg: active.fg } : active.cut
      // personen nåede feltet lige efter (eller under) landingen: springet er det stykke, der var gymnastens eget, hvis det er langt nok
      || (active.clean - active.start >= NEAR.clean ? { end: active.clean, fg: active.cleanFg } : null);
    if (c) airDone(c.end, c.fg);
    active = null; motAbove = 0;
  }
  // baner: glem det sidste stykke bevægelse (personen på vej ind)
  for (const z of preset().zones) {
    if (z.type !== 'lane') continue;
    const T = laneT.get(z);
    if (T) T.path = T.path.filter((p) => p.t < t - NEAR.laneBack);
  }
}
const FG_LIMIT = 12; // % af billedet uden for felterne, der bevæger sig samtidig

// ---------- Baner ----------
// En bane er en firkant på gulvet (to hjørner ved start, to ved landing). Et spring på banen er bevægelse,
// der flytter sig hurtigt fra start mod landing. At gå tilbage (modsat retning) eller stå og vente tæller ikke.
// Hver bane følges for sig, så flere baner kan køre samtidig.
const LANE = { minDist: 0.35, minSpeed: 0.12, maxDur: 10, sens: 0.4, settle: 1.0, keep: 15 };
let laneT = new WeakMap(); // bane -> { path: [{t,u,x,y}], lastPush }
const laneM = new WeakMap(); // bane -> forudberegnet maske på bevægelsesgitteret
function lanePoly(pts) {
  // to hjørner ved start og to ved slut, i den rækkefølge der ikke krydser sig selv
  const [s1, s2, e1, e2] = pts;
  if (!e1) return pts;
  const d = (a, b) => Math.hypot((a.x - b.x) * 16, (a.y - b.y) * 9);
  return d(s2, e2) + d(e1, s1) <= d(s2, e1) + d(e2, s1) ? [s1, s2, e2, e1] : [s1, s2, e1, e2];
}
function laneMask(z) {
  let m = laneM.get(z);
  if (m) return m;
  const poly = lanePoly(z.pts).map((q) => [q.x * 16, q.y * 9]);
  const [s1, s2, e1, e2] = z.pts.map((q) => [q.x * 16, q.y * 9]);
  const lineDist = (p, a, b) => Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
  const inside = (p) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const idx = [], u = [], xs = [], ys = [];
  for (let y = 0; y < MOT_H; y++) for (let x = 0; x < MOT_W; x++) {
    const nx = (x + 0.5) / MOT_W, ny = (y + 0.5) / MOT_H, p = [nx * 16, ny * 9];
    if (!inside(p)) continue;
    const ds = lineDist(p, s1, s2), de = lineDist(p, e1, e2);
    idx.push(y * MOT_W + x); u.push(ds / (ds + de || 1)); xs.push(nx); ys.push(ny);
  }
  m = { idx, u, xs, ys };
  laneM.set(z, m);
  return m;
}
function laneStep(t, diff, passing) {
  const zs = preset().zones, lanes = zs.filter((z) => z.type === 'lane');
  lanes.forEach((z, k) => {
    const L = laneMask(z);
    if (!L.idx.length || (felt && felt.egen(z))) return;
    let n = 0, su = 0, sx2 = 0, sy2 = 0;
    for (let j = 0; j < L.idx.length; j++) if (diff[L.idx[j]]) { n++; su += L.u[j]; sx2 += L.xs[j]; sy2 += L.ys[j]; }
    detSet(z, (n / L.idx.length) * 100 / LANE.sens);
    let T = laneT.get(z);
    if (!T) { T = { path: [], lastPush: 0, lastCheck: 0 }; laneT.set(z, T); }
    if (!passing && (n / L.idx.length) * 100 > LANE.sens && n >= 4 && t - T.lastPush >= 0.1) {
      T.path.push({ t, u: su / n, x: sx2 / n, y: sy2 / n }); T.lastPush = t; lastMove = now();
    }
    while (T.path.length && t - T.path[0].t > LANE.keep) T.path.shift();
    if (T.path.length && t - T.lastCheck >= 0.25) { T.lastCheck = t; if (laneCheck(T, t, lanes.length > 1 ? `${preset().name} · bane ${k + 1}` : preset().name, k)) detFlash(z); }
  });
}
function laneCheck(T, t, d, k) {
  const P = T.path, n = P.length;
  if (n < 5) return;
  // udglat positionen lidt, så enkelte urolige billeder ikke tæller
  const us = P.map((_, i) => { let a = 0, c = 0; for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) { a += P[j].u; c++; } return a / c; });
  let best = null;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const dt = P[j].t - P[i].t, du = us[j] - us[i];
    if (dt < 0.8 || dt > LANE.maxDur || du < LANE.minDist || du / dt < LANE.minSpeed) continue;
    if (!best || du > best.du || (du === best.du && j > best.j)) best = { i, j, du };
  }
  if (!best) return;
  // springet er færdigt, når bevægelsen ikke er kommet længere frem i et sekund
  const endT = P[best.j].t;
  const further = us.slice(best.j + 1).some((v) => v > us[best.j] + 0.03);
  if (t - endT < LANE.settle || further) return;
  const end = P[best.j];
  newSpring(P[best.i].t - 0.3, end.t + 0.3, { key: 'lane' + k, d, near: { x: end.x, y: end.y } });
  T.path = P.slice(best.j + 1);
  return true;
}
function newSpring(start, end, opt = {}) {
  const key = opt.key || 'air';
  // Starter der ny bevægelse kort efter den forrige (samme felt), er det samme spring (fx træneren før afsættet): forlæng det i stedet for at lave et klip mere
  const last = [...springs].reverse().find((x) => x.key === key);
  if (last && last.state === 'reading' && start - last.end < 2 && end - last.start <= 10) {
    last.end = Math.max(last.end, end);
    return;
  }
  springNo++;
  const s = { id: `${Date.now()}-${springNo}`, key, near: opt.near || null, d: opt.d || preset().name, start, end, vt: Math.round((cam.currentTime - (now() - start)) * 10) / 10, votes: {}, state: 'reading', wall: Date.now() - (now() - start) * 1000 };
  springs.push(s);
  for (const h of tagHist) tagVote(s, h.t, h.found);
  if (lockFrom === null || start - 1.5 < lockFrom) lockFrom = start - 1.5;
  if (view === 'live') toast('Spring fundet');
}

// ---------- Nummerskilte ----------
let worker = null, tagBusy = false, lastTag = 0, tagKind = 'spring', tagReq = null, tagSent = 0;
try { worker = new Worker('worker.js?v=20261225110000'); } catch { worker = null; }
const TAG_WINDOW = 4.0;
// Skiltet vises ofte lige efter landingen, mens gymnasten stadig bevæger sig, dvs. før springet er registreret som slut.
// Derfor læses der løbende, så længe der er bevægelse i felterne, og læsningerne huskes et stykke tid,
// så et nyt spring også får de læsninger, der kom før det blev fundet.
const TAG_BEFORE = 2.5; // sekunder før springets slut, hvor et skilt også tæller
const tagHist = []; // {t, found}
let lastMove = -1e9; // sidens ur: seneste bevægelse i et felt
const tagWin = (s, t) => t >= Math.max(s.start, s.end - TAG_BEFORE) && t <= s.end + TAG_WINDOW;
function tagVote(s, t, found) {
  if (s.state !== 'reading' || !tagWin(s, t)) return;
  for (const f of found) {
    if (s.near && (Math.abs(f.x - s.near.x) > 0.15 || f.y > s.near.y + 0.08 || f.y < s.near.y - 0.45)) continue; // andre baner
    const v = s.votes[f.id] || (s.votes[f.id] = { w: 0, n: 0, xs: [], ys: [] });
    v.w += f.size; v.n++; v.xs.push(f.x); v.ys.push(f.y);
  }
}
if (worker) worker.onerror = () => { tagBusy = false; tagReq = null; };
if (worker) worker.onmessage = (e) => {
  const { t, found, dim } = e.data;
  if (tagKind === 'ci' && CI_DIAG) ci.dim = `Kamera ${cam.videoWidth}x${cam.videoHeight}, læst ${dim || '?'}, fundet: ${found.map((f) => f.id + ':' + Math.round(f.size)).join(' ') || 'intet'}`;
  if (e.data.bands) { if (t === tagReq) { tagBusy = false; tagReq = null; } bdOnRead(t, e.data.bands); return; } // et sent svar tæller stadig: det har sit eget tidspunkt
  if (t !== tagReq) return; // svar på en opgivet læsning (fx fra før kameraskiftet)
  tagBusy = false; tagReq = null;
  if (tagKind === 'ci') { ciOnRead(found); return; }
  tagHist.push({ t, found });
  // nyt ur efter kameraskift (tiden går baglæns): gamle læsninger ville ellers aldrig blive ryddet
  while (tagHist.length && (t - tagHist[0].t > 20 || tagHist[0].t > t + 1)) tagHist.shift();
  for (const s of springs) tagVote(s, t, found);
};
function maybeReadTags(t) {
  const reading = springs.filter((s) => s.state === 'reading');
  for (const s of reading) if (t > s.end + TAG_WINDOW) finishSpring(s);
  if (tagBusy && now() - tagSent > (S.baand && !ci.open ? 6 : 1.5)) { tagBusy = false; tagReq = null; } // hængt billede/baggrundstråd: opgiv
  if (!worker || tagBusy) return;
  // afstand mellem læsninger måles med sidens eget ur (kameraets tidsstempler kan skifte ur ved kameraskift)
  const tn = now();
  const forSpring = !ci.front && !ci.open && (springs.some((s) => s.state === 'reading') || (S.clipOn !== false && tn - lastMove < 3));
  const bdOn = S.baand && !ci.front && !ci.open && S.clipOn !== false; // bånd læses hele tiden: så ved vi, hvem der stod der FØR springet
  if (bdOn) { if (tn - lastTag < 0.15) return; }
  else if (forSpring) { if (tn - lastTag < 0.22) return; }
  else if (!ciWantsRead() || tn - lastTag < CI_READ_GAP) return; // indtjekning: ca. 4 læsninger/s
  const vw = cam.videoWidth, vh = cam.videoHeight;
  if (!vw) return;
  lastTag = tn; tagKind = forSpring || bdOn ? 'spring' : 'ci';
  // til indtjekning holdes skiltet tæt på, så et mindre billede er nok (sparer kræfter)
  const near = tagKind === 'ci', sc = Math.min(1, (near ? 960 : 1920) / vw);
  const w = Math.round(vw * sc), h = Math.round(vh * sc);
  tagBusy = true; tagReq = t; tagSent = tn;
  if (typeof OffscreenCanvas !== 'undefined' && window.createImageBitmap) {
    createImageBitmap(cam).then((bmp) => { if (tagReq !== t) { bmp.close(); return; } worker.postMessage({ w, h, mw: near ? 960 : 1920, bmp, t, maxId: tagMax(), ci: near, bd: S.baand, arm: S.baandArm }, [bmp]); }).catch(() => { if (tagReq === t) { tagBusy = false; tagReq = null; } });
    return;
  }
  if (tagC.width !== w) { tagC.width = w; tagC.height = h; }
  tagX.drawImage(cam, 0, 0, w, h);
  const img = tagX.getImageData(0, 0, w, h);
  worker.postMessage({ w, h, buf: img.data.buffer, t, maxId: tagMax(), ci: near, bd: S.baand, arm: S.baandArm }, [img.data.buffer]);
}
const recentTags = []; // {g, t}
const bgTags = []; // stillestående skilt-lignende mønstre i baggrunden
const log = [];
function finishSpring(s) {
  log.push({ ci: ciActive(), vt: s.vt, dur: Math.round((s.end - s.start) * 10) / 10, votes: Object.fromEntries(Object.entries(s.votes).map(([k, v]) => [k, v.n])) });
    // Regler for at et nummer tæller:
  // 1) set mindst 3 gange i vinduet efter landingen og ikke spredt over hele billedet
  // 2) ikke en stillestående "skilt-lignende" ting i baggrunden: står den helt stille og er set samme sted
  //    ved et tidligere spring, er det baggrunden (en gymnast bevæger sig altid lidt)
  // 3) vinderen skal være tydeligt mere set end nummer to, ellers hellere "ukendt" end forkert
  const spread = (a) => Math.max(...a) - Math.min(...a);
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const cand = [];
  for (const [id, v] of Object.entries(s.votes)) {
    const sx = spread(v.xs), sy = spread(v.ys), mx = mean(v.xs), my = mean(v.ys);
    const still = sx < 0.012 && sy < 0.012;
    let artifact = false;
    if (still) {
      const a = bgTags.find((b) => b.id === +id && Math.abs(b.x - mx) < 0.02 && Math.abs(b.y - my) < 0.02);
      if (a) { a.n++; artifact = true; } else bgTags.push({ id: +id, x: mx, y: my, n: 1 });
    }
    if (!artifact && sx < 0.5 && sy < 0.5) cand.push({ id: +id, w: v.w, n: v.n });
  }
  cand.sort((x, y) => y.w - x.w);
  const taken = new Set(recentTags.filter((r) => s.end - r.t < 8 && r.t !== s.end).map((r) => r.g));
  let ok = cand.filter((c) => c.n >= 3);
  if (ok.length && taken.has(ok[0].id)) { const alt = ok.find((c) => !taken.has(c.id) && c.w >= ok[0].w * 0.4); if (alt) ok = [alt, ...ok.filter((c) => c !== alt)]; }
  let pick = ok[0];
  const runner = cand.find((c) => pick && c.id !== pick.id);
  if (pick && runner && pick.w < runner.w * 1.5) pick = null;
  // skilt-id gemmes altid på klippet. Med indtjekning i dag er skiltet generisk: slå gymnasten op i koblingerne.
  s.tag = pick ? pick.id : null;
  s.g = tagToG(s.tag);
  if (s.tag) recentTags.push({ g: s.tag, t: s.end });
  while (recentTags.length > 20) recentTags.shift();
  bdJudge(s);
  s.state = 'clipping';
  // "gemt" vises først, når klippet faktisk er skrevet (runClips)
  s.msg = s.g ? `Spring gemt: ${gName(s.g)}` : s.tag ? `Spring gemt: skilt ${s.tag} er ikke tjekket ind` : s.sg && !S.baandTest ? `Spring gemt. Foreslået: ${ciName(s.sg)}` : 'Spring gemt, uden navn';
  queueClip(s);
}

// ---------- Bånd på læggen (prøve, slået fra som standard) ----------
// Båndet læses af det samme kamera lige efter landingen. Siden sætter ALDRIG navnet selv: kun et forslag (sg), som træneren godkender.
const bdTimes = []; // hvornår de seneste billeder blev læst (til læsetakten i Opsætning)
const bdHist = [], bdRecent = []; // {t, id, x, y} og {t, id}
function bdOnRead(t, bands) {
  if (ci.front) return; // et sent svar må ikke blandes med frontkameraet
  bdTimes.push(now()); if (bdTimes.length > 30) bdTimes.shift();
  while (bdHist.length && (t - bdHist[0].t > 25 || bdHist[0].t > t + 1)) bdHist.shift();
  const seen = new Set(); // bånd på begge ben tæller som én læsning pr. billede
  for (const b of bands) if (!seen.has(b.id)) { seen.add(b.id); bdHist.push({ t, id: b.id, x: b.x, y: b.y }); }
}
const bdDay = () => Object.keys(ciData().map).some((k) => +k > 100); // er der tjekket bånd ind i dag, gælder kun dagens
const bdG = (id) => +(bdDay() ? ciData().map[100 + id] : S.baandMap[id]) || 0;
function bdZone(s) { // alle felter i opstillingen samlet; springet på banen har sit eget sted
  if (s.near) return { x0: s.near.x, x1: s.near.x, y0: 0 };
  const z = preset().zones.filter((q) => q.type !== 'lane');
  return z.length ? { x0: Math.min(...z.map((q) => q.x0)), x1: Math.max(...z.map((q) => q.x1)), y0: Math.min(...z.map((q) => q.y0)) } : null;
}
function bdJudge(s) {
  if (!S.baand || !window.Baand) return;
  while (bdRecent.length && (s.end - bdRecent[0].t > 120 || bdRecent[0].t > s.end + 1)) bdRecent.shift();
  const r = Baand.pick({ start: s.start, end: s.end, zone: bdZone(s) }, bdHist, bdRecent);
  s.bd = { id: r.id, n: r.n, why: r.why };
  if (!r.id) return;
  bdRecent.push({ t: s.end, id: r.id });
  s.sg = bdG(r.id); s.sgn = r.n; // et bånd, der ikke er koblet til nogen, giver intet forslag
}
const bdMeta = (s) => (s.sg ? { sg: s.sg, sgn: s.sgn } : {});
// vises kun, når appen også har fundet et spring i klippet, eller båndet er set mange gange (falske klip er ellers den største fejlkilde)
const sugG = (c) => (S.baand && c.sg > 0 && !c.g && (c.sgn >= Baand.RULE.noFly || jumps[c.id]?.e === 1) && S.roster.some((r) => r.n === c.sg) ? c.sg : 0);
const sugShow = (c) => (S.baandTest ? 0 : sugG(c));
async function sugAccept(l) { // træneren har trykket: først nu bliver forslaget til et navn
  let n = 0; const was = [];
  for (const c of l) { const g = sugShow(c); if (g && await setClipG(c.id, g)) { was.push(c.id); cardUpd(c.id, g); n++; } }
  if (n) pushUndo({ label: `${n} ${n === 1 ? 'navn' : 'navne'} godkendt`, undo: async () => { for (const id of was) if (await setClipG(id, 0)) cardUpd(id, 0); refreshLists(); } });
  return n;
}
// Prøve: forslag holdt op mod de navne, træneren har sat uden at se forslagene. Nedre grænse = Clopper-Pearson, 95 % sikkerhed (ensidet 97,5 %)
function binLow(k, n) {
  if (!k) return 0; const lf = [0]; for (let i = 1; i <= n; i++) lf[i] = lf[i - 1] + Math.log(i);
  const tail = (p) => { let s = 0; for (let i = k; i <= n; i++) s += Math.exp(lf[n] - lf[i] - lf[n - i] + i * Math.log(p) + (n - i) * Math.log(1 - p || 1e-300)); return s; };
  let a = 0, b = k / n; for (let i = 0; i < 50; i++) { const m = (a + b) / 2; if (tail(m) > 0.025) b = m; else a = m; } return a;
}
function bdScore(clips) {
  const o = { ok: 0, bad: 0, none: 0, wait: 0 };
  for (const c of clips) { const g = sugG({ ...c, g: 0 }); if (!(c.g > 0)) { if (g) o.wait++; } else if (!g) o.none++; else if (g === c.g) o.ok++; else o.bad++; }
  return o;
}

// ---------- Indtjekning ----------
// Valgfrit: skiltene er generiske. Ved træningens start holder gymnasten sit skilt op foran iPad'en og vælger sit navn.
// Koblingerne (skilt -> gymnast) gælder resten af dagen. Er der ingen indtjekning i dag, er skilt N = gymnast nr. N som før.
const CI_READ_GAP = 0.25, CI_NEED = 3;
const CI_DIAG = /[?&]diag\b/.test(location.search); // diagnoselinje i indtjekningen kun med ?diag i adressen
const ci = { front: false, note: '', camOp: Promise.resolve(), open: false, state: 'scan', tag: 0, g: 0, msg: '', sub: '', streak: { id: 0, n: 0 }, ign: null, timer: 0, raf: 0, sure: false };
function dayKey(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function ciData() {
  const d = dayKey();
  if (!S.checkin || S.checkin.day !== d || typeof S.checkin.map !== 'object' || !S.checkin.map) { S.checkin = { day: d, map: {}, locked: false }; save(); }
  return S.checkin;
}
const ciActive = () => Object.keys(ciData().map).some((k) => +k <= 100); // 101 og op er bånd
const tagNm = (t) => (t > 100 ? `Bånd ${t - 100}` : `Skilt ${t}`);
function tagToG(tag) {
  if (!tag) return 0;
  if (!ciActive()) return tag; // som hidtil: skilt N = nr. N
  return +ciData().map[tag] || 0;
}
const tagMax = () => (ciActive() || ci.open ? Math.max(30, S.roster.length) : S.roster.length);
const ciName = (g) => { const r = S.roster.find((x) => x.n === g); return r && r.name ? r.name : `Nr. ${g}`; };
const ciTagOf = (g) => { const m = ciData().map; const k = Object.keys(m).find((t) => +m[t] === g); return k ? +k : 0; };
// læs først, når kameraskiftet er afgjort (ellers læses et øjeblik fra bagkameraet, der kan se noget helt andet)
const ciWantsRead = () => ci.open && ci.camReady && (ci.state === 'scan' || ci.state === 'done' || ci.state === 'locked');
function ciOnRead(found) {
  if (!ci.open) return;
  const t = now();
  ci.lastRead = t;
  const dimEl = document.querySelector('#ciMsg .ciDim');
  if (dimEl) dimEl.textContent = ci.dim || ''; else if (ci.state === 'scan' && ci.dim) ciRender();
  const srt = found.slice().sort((a, b) => b.size - a.size);
  let f = srt[0] || null; // det største skilt i billedet
  // to skilte af næsten samme størrelse (fx en hel PDF-side med to skilte): tæl ikke, bed om kun ét.
  // Kræver 2 læsninger i træk, så et enkelt fejlfund ikke stopper indtjekningen.
  const two = !!(srt[1] && srt[1].size >= srt[0].size * 0.75);
  ci.multiN = two ? (ci.multiN || 0) + 1 : 0;
  const multi = ci.multiN >= 2;
  const ids = two ? srt.map((x) => x.id).join(', ') : '';
  if (multi !== ci.multi || (multi && ids !== ci.multiIds)) { ci.multi = multi; ci.multiIds = ids; if (ci.state === 'scan') ciRender(); }
  if (two) { ci.streak = { id: 0, n: 0 }; return; }
  if (ci.ign) {
    if (found.some((x) => x.id === ci.ign.id)) { ci.ign.last = t; if (f && f.id === ci.ign.id) f = null; }
    else if (t - ci.ign.last > 1.5) ci.ign = null;
  }
  if (!f) { ci.streak = { id: 0, n: 0 }; return; }
  ci.streak = ci.streak.id === f.id ? { id: f.id, n: ci.streak.n + 1 } : { id: f.id, n: 1 };
  if (ci.streak.n < CI_NEED || ci.state !== 'scan') return;
  ci.streak = { id: 0, n: 0 };
  ciSeen(f.id);
}
function ciSeen(tag) {
  ci.tag = tag; ci.ign = { id: tag, last: now() };
  if (ciData().locked) {
    const g = +ciData().map[tag] || 0;
    ciFlash('locked', 'Indtjekningen er låst', g ? `${tagNm(tag)} = ${ciName(g)}` : `${tagNm(tag)} er ikke tjekket ind`, 2500);
    return;
  }
  ci.state = 'pick'; ciRender();
}
function ciFlash(state, msg, sub, ms) {
  clearTimeout(ci.timer);
  ci.state = state; ci.msg = msg; ci.sub = sub; ciRender();
  ci.timer = setTimeout(() => { if (ci.state === state) { ci.state = 'scan'; ciRender(); } }, ms);
}
function ciPick(g, b) {
  if (ciData().locked) return;
  const m = ciData().map, tag = ci.tag, cur = +m[tag] || 0, had = ciTagOf(g);
  if (had && had !== tag && b && !confirm2(b, `Har ${tagNm(had).toLowerCase()}. Er du ${ciName(g)}? Tryk igen`)) return;
  if (cur && cur !== g && ci.state !== 'ask') { ci.g = g; ci.state = 'ask'; ciRender(); return; }
  ciAssign(tag, g);
}
function ciAssign(tag, g) {
  const d = ciData();
  if (d.locked || !tag || !g) return false;
  const old = ciTagOf(g);
  if (old && old !== tag) delete d.map[old]; // én gymnast = ét skilt
  d.map[tag] = g; save();
  ci.ign = { id: tag, last: now() };
  ciFlash('done', `${tagNm(tag)} = ${ciName(g)} ✓`, old && old !== tag ? `Flyttet fra ${tagNm(old).toLowerCase()}` : '', 1500);
  return true;
}
function ciRemove(tag) { const d = ciData(); if (d.locked) return; delete d.map[tag]; save(); ciRender(); }
function ciOpen() {
  if (!running) { toast('Start kameraet først'); return; }
  if (!worker) { toast('Skilte kan ikke læses i denne browser'); return; }
  ciData();
  ci.open = true; ci.state = 'scan'; ci.streak = { id: 0, n: 0 }; ci.ign = null; disarm($('ciNew')); ci.note = ''; ci.multi = false; ci.multiN = 0; ci.multiIds = ''; ci.camReady = false; ci.lastRead = now();
  active = null; motAbove = 0;
  // et spring, der stadig læser nummer, afgøres nu, så det ikke optager læsningerne under indtjekningen
  springs.filter((x) => x.state === 'reading').forEach(finishSpring);
  $('ci').hidden = false; ciRender(); ciDraw();
  ciCamOp(ciToFront).then(() => { ci.camReady = true; });
}
function ciClose() {
  ci.open = false; clearTimeout(ci.timer); cancelAnimationFrame(ci.raf);
  $('ci').hidden = true; $('ciPin').innerHTML = '';
  prevMot = null; active = null; motAbove = 0; // start springgenkendelsen roligt igen
  syncCiBtn();
  ciCamOp(ciToBack);
}
// Under indtjekningen bruges frontkameraet, så gymnasten kan se navneknapperne, mens hun holder skiltet op.
// S.facing ændres ikke: ved Luk skiftes tilbage til det kamera, der var valgt.
const ciCamOp = (fn) => (ci.camOp = ci.camOp.then(() => camSwap(fn)).catch((e) => console.warn('kameraskift', e)));
async function ciToFront() {
  if (!ci.open || ci.front || !running || !stream || S.facing === 'user') return;
  if (hold.on) { ci.note = 'Holdomgang optager, så kameraet skiftes ikke. Stop holdomgang for at bruge frontkameraet.'; ciRender(); return; }
  let ns;
  try { ns = await camGet('user', true, 30); } catch { toast('Frontkameraet kunne ikke startes. Bruger det nuværende kamera.'); return; }
  if (!ci.open || hold.on) { ns.getTracks().forEach((t) => t.stop()); return; } // lukket imens
  // et spring, der stadig læser nummer, afgøres nu, så frontkameraet ikke stemmer med
  springs.filter((x) => x.state === 'reading').forEach(finishSpring);
  ci.front = true;
  try { await camUse(ns); } catch { if (stream !== ns) ci.front = false; toast('Kunne ikke skifte kamera'); return; }
  ciRender();
}
async function ciToBack() {
  if (!ci.front) return;
  let ns = null;
  try { ns = await camGet(S.facing, true); } catch { try { ns = await camGet(S.facing); } catch {} }
  // uden "exact" kan browseren give frontkameraet igen: det tæller som fejl
  if (ns && S.facing === 'environment' && ns.getVideoTracks()[0]?.getSettings?.().facingMode === 'user') { ns.getTracks().forEach((t) => t.stop()); ns = null; }
  if (ns) { try { await camUse(ns); } catch { ns = null; } }
  if (!ns || !stream?.active) {
    // ci.front forbliver sand: intet fra frontkameraet kommer i bufferen, ingen spring og ingen klip
    toast('Kunne ikke skifte tilbage til kameraet. Tryk "Skift kamera" for at prøve igen.');
    return;
  }
  ci.front = false;
  // bufferen får et hul (ingen frontbilleder). Springgenkendelsen venter, til kameraet kører stabilt igen.
  prevMot = null; active = null; motAbove = 0; laneT = new WeakMap();
  camCalmUntil = now() + 3;
}
function ciDraw() {
  if (!ci.open) return;
  ci.raf = requestAnimationFrame(ciDraw);
  // står læsningerne stille (fx lige efter kameraskiftet), må en gammel "flere skilte"-besked ikke blive hængende
  if (ci.multi && now() - (ci.lastRead || 0) > 1) { ci.multi = false; ci.multiN = 0; if (ci.state === 'scan') ciRender(); }
  const c = $('ciCam');
  if (cam.readyState < 2 || !cam.videoWidth) return;
  const w = 480, h = Math.round((w * cam.videoHeight) / cam.videoWidth);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const x = c.getContext('2d');
  // frontkameraet vises som et spejl; skiltet læses stadig fra det ikke-spejlede billede
  if (ci.front) { x.save(); x.translate(w, 0); x.scale(-1, 1); x.drawImage(cam, 0, 0, w, h); x.restore(); }
  else x.drawImage(cam, 0, 0, w, h);
}
function syncCiBtn() {
  const n = Object.keys(ciData().map).length;
  $('ciBtn').textContent = n ? `Indtjekning (${n})` : 'Indtjekning';
  $('ciBtn').classList.toggle('on', n > 0);
}
function ciRender() {
  if (!ci.open) return;
  const d = ciData(), locked = d.locked;
  $('ciLock').textContent = locked ? 'Lås op' : 'Lås indtjekning';
  $('ciLockTxt').textContent = locked ? '🔒 Låst' : '';
  $('ciNew').hidden = locked;
  const msg = $('ciMsg'), names = $('ciNames'), pin = $('ciPin');
  names.innerHTML = ''; pin.hidden = ci.state !== 'pin'; $('ciCam').hidden = ci.state === 'pin';
  if (ci.state !== 'pin') pin.innerHTML = '';
  if (ci.state === 'scan') {
    msg.innerHTML = locked ? 'Indtjekningen er låst<small>Tryk "Lås op" og skriv trænerkoden for at ændre</small>' : (ci.multi ? `Hold kun ét skilt op<small>Der er flere skilte i billedet (skilt ${esc(ci.multiIds)}). Hold ét skilt tæt på kameraet</small>` : (S.baand ? 'Vis dit bånd eller skilt foran kameraet<small>Hold ét bånd lodret, glat og tæt på kameraet</small>' : 'Hold dit skilt op foran kameraet<small>Hold ét skilt tæt på kameraet og stille</small>'));
  } else if (ci.state === 'pick') {
    msg.innerHTML = `${tagNm(ci.tag)} – hvem er du?`;
    const named = S.roster.filter((g) => g.name), list = named.length ? named : S.roster, m = d.map;
    names.innerHTML = list.map((g) => { const t = ciTagOf(g.n), mine = +m[ci.tag] === g.n; return `<button data-cig="${g.n}" class="${mine ? 'on' : ''}">${esc(ciName(g.n))}${t ? `<small>${tagNm(t).toLowerCase()}</small>` : ''}</button>`; }).join('')
      + '<button id="ciCancel" class="ghost">Annullér</button>';
  } else if (ci.state === 'ask') {
    msg.innerHTML = `${tagNm(ci.tag)} er allerede ${esc(ciName(+d.map[ci.tag]))}<small>Skal skiltet være ${esc(ciName(ci.g))} i stedet?</small>`;
    names.innerHTML = `<button id="ciYes" class="acc">Ja, skift til ${esc(ciName(ci.g))}</button><button id="ciNo">Nej</button>`;
  } else if (ci.state === 'done' || ci.state === 'locked') {
    msg.innerHTML = `${esc(ci.msg)}${ci.sub ? `<small>${esc(ci.sub)}</small>` : ''}`;
  } else if (ci.state === 'pin') {
    msg.innerHTML = '';
  }
  if (ci.note && ci.state === 'scan') msg.innerHTML += `<small>${esc(ci.note)}</small>`;
  if (ci.state === 'scan' && ci.dim) msg.innerHTML += `<small class="ciDim">${esc(ci.dim)}</small>`;
  msg.className = 'ciMsg' + (ci.state === 'done' ? ' ok' : ci.state === 'locked' ? ' bad' : '');
  names.querySelectorAll('[data-cig]').forEach((b) => (b.onclick = () => ciPick(+b.dataset.cig, b)));
  if ($('ciCancel')) $('ciCancel').onclick = () => { ci.state = 'scan'; ciRender(); };
  if ($('ciYes')) $('ciYes').onclick = () => ciAssign(ci.tag, ci.g);
  if ($('ciNo')) $('ciNo').onclick = () => { ci.state = 'pick'; ciRender(); };
  const tags = Object.keys(d.map).map(Number).sort((a, b) => a - b);
  $('ciList').innerHTML = tags.length
    ? tags.map((t) => `<div class="ciRow"><b>${tagNm(t)}</b><span>${esc(ciName(+d.map[t]))}</span>${locked ? '' : `<button class="ghost bad" data-cirm="${t}">Fjern</button>`}</div>`).join('')
    : '<p class="muted">Ingen er tjekket ind i dag. Uden indtjekning gælder skiltets nummer (skilt 7 = nr. 7).</p>';
  $('ciList').querySelectorAll('[data-cirm]').forEach((b) => (b.onclick = () => { if (confirm2(b, 'Tryk igen')) ciRemove(+b.dataset.cirm); }));
  syncCiBtn();
}
$('ciBtn').onclick = ciOpen;
$('ciClose').onclick = ciClose;
$('ciLock').onclick = () => {
  const d = ciData();
  if (!d.locked) { d.locked = true; save(); ci.state = 'scan'; ciRender(); toast('Indtjekningen er låst'); return; }
  // lås op kræver trænerkoden: brug den samme kodeskærm som Klip og Opsætning
  if (!trainerOk) { $('clipsWrap').innerHTML = ''; $('setupWrap').innerHTML = ''; } // undgå to kodefelter med samme id
  clearTimeout(ci.timer); ci.state = 'pin'; ciRender();
  const wasOk = trainerOk;
  pinScreen($('ciPin'), 'Lås indtjekningen op', () => { if (!wasOk) { trainerOk = false; trainerPin = null; } ciData().locked = false; save(); ci.state = 'scan'; ciRender(); toast('Indtjekningen er låst op'); });
};
$('ciNew').onclick = () => {
  if (ciData().locked) return;
  if (!confirm2($('ciNew'), 'Tryk igen: slet dagens indtjekning')) return;
  S.checkin = { day: dayKey(), map: {}, locked: false }; save(); ci.state = 'scan'; ciRender(); toast('Ny træning: indtjekningen er nulstillet');
};
syncCiBtn();

// ---------- Klip ----------
const clipQ = [];
let clipBusy = false;
function queueClip(s) {
  clipQ.push(s);
  runClips();
}
async function runClips() {
  if (clipBusy) return;
  clipBusy = true;
  try {
    while (clipQ.length) {
      const s = clipQ.shift();
      try {
        const wait = s.end + 2.0 - now();
        if (wait > 0) await sleep(wait * 1000);
        const a = s.start - 1.5, b = s.end + 2.0;
        let ok = false, job = null;
        if (ring.length && ring[0].data) job = makeClip264(s, a, b);
        else {
          const frames = ring.filter((f) => f.t >= a && f.t <= b && f.blob);
          if (frames.length > 5) job = makeClip(s, frames);
        }
        // hænger et klip (fx en afkoder eller optager i Safari, der aldrig svarer), må køen ikke stå stille resten af træningen:
        // så bliver bufferen låst (lockFrom) og vokser, til siden løber tør for hukommelse og genindlæses
        if (job) {
          let to;
          try { ok = await Promise.race([job, new Promise((_, rej) => { to = setTimeout(() => rej(new Error('klippet tog for lang tid')), 90000); })]); }
          finally { clearTimeout(to); }
        }
        if (ok && s.msg && view === 'live') toast(s.msg); else if (!ok) toast('Springet blev ikke gemt: billederne mangler'); // på de andre sider dækkede den knapperne ved hvert spring
      } catch (e) { console.warn('klip fejlede', e); toast(saveErrMsg(e)); }
      finally {
        // springet må aldrig blive hængende i 'clipping' (så låser det bufferen)
        s.state = 'done';
        const open = springs.filter((x) => x.state !== 'done');
        lockFrom = open.length ? Math.min(...open.map((x) => x.start - 1.5)) : null;
        springs = springs.filter((x) => x.state !== 'done');
      }
    }
  } finally { clipBusy = false; }
}
function pickMime() {
  if (!window.MediaRecorder) return '';
  for (const m of ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']) {
    try { if (MediaRecorder.isTypeSupported(m)) return m; } catch {}
  }
  return '';
}
const recC = document.createElement('canvas'); recC.width = CAP_W; recC.height = CAP_H;
const recX = recC.getContext('2d');
async function makeClip(s, frames) {
  const mid = frames[Math.floor(frames.length / 2)];
  const thumb = await thumbOf(mid.blob);
  const dur = frames[frames.length - 1].t - frames[0].t;
  const base = { id: s.id, d: s.d, at: s.wall, g: s.g || 0, tag: s.tag ?? null, ...bdMeta(s), dur: Math.round(dur * 10) / 10, thumb };
  const mime = pickMime();
  if (mime && recC.captureStream) try {
    const first = await createImageBitmap(frames[0].blob);
    recC.width = first.width; recC.height = first.height;
    recX.drawImage(first, 0, 0, recC.width, recC.height); first.close && first.close();
    const st = recC.captureStream(30);
    const rec = new MediaRecorder(st, { mimeType: mime, videoBitsPerSecond: 1_500_000 });
    const parts = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) parts.push(e.data); };
    const stopped = new Promise((r) => (rec.onstop = r));
    rec.start();
    const t0 = performance.now();
    for (let i = 0; i < frames.length; i++) {
      const bmp = await createImageBitmap(frames[i].blob);
      const due = (frames[i].t - frames[0].t) * 1000 - (performance.now() - t0);
      if (due > 0) await sleep(due);
      recX.drawImage(bmp, 0, 0, recC.width, recC.height);
      bmp.close && bmp.close();
    }
    await sleep(120);
    rec.stop();
    // kommer onstop aldrig (set i Safari), må køen ikke hænge for evigt: så låses bufferen og hukommelsen løber fuld
    await Promise.race([stopped, sleep(5000)]);
    st.getTracks().forEach((tr) => tr.stop());
    const blob = new Blob(parts, { type: mime.split(';')[0] });
    if (blob.size > 1000) { const c = { ...base, blob, mime: blob.type }; await putClip(c); refreshLists(); setRec(); cloudUpload(c); return true; }
  } catch (e) {
    if (/quota|abort/i.test(`${e?.name} ${e?.message}`)) throw e; // fuldt lager: reserven kan heller ikke gemmes
    console.warn('optagelse af klip fejlede, gemmer billederne i stedet', e);
  }
  // reserve: gem billederne og afspil dem i et canvas
  await putClip({ ...base, frames: frames.map((f) => ({ t: f.t - frames[0].t, blob: f.blob })) });
  refreshLists(); setRec();
  return true;
}
async function thumbOf(blob) {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas'); c.width = 320; c.height = 180;
  const r = Math.max(320 / bmp.width, 180 / bmp.height), w = bmp.width * r, h = bmp.height * r;
  c.getContext('2d').drawImage(bmp, (320 - w) / 2, (180 - h) / 2, w, h);
  bmp.close && bmp.close();
  return c.toDataURL('image/jpeg', 0.7);
}

// ---------- Cache af klip (links og filer i hukommelsen) ----------
// Links: klip-id → { url, exp }. Et link genbruges, så længe der er mere end 5 min tilbage (så browserens egen cache rammer).
const urlCache = new Map(), URL_MARGIN = 5 * 60 * 1000;
function urlExp(u) {
  try { const p = JSON.parse(atob(new URL(u).searchParams.get('token').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); if (p.exp) return p.exp * 1000; } catch {}
  return Date.now() + 30 * 60 * 1000;
}
function urlGet(id) { const e = urlCache.get(id); return e && e.exp - Date.now() > URL_MARGIN ? e.url : null; }
function urlPut(id, url, exp) {
  if (!id || !url) return url;
  const old = urlGet(id); if (old) return old; // behold det gamle link, så browserens cache rammer
  urlCache.set(id, { url, exp: exp || urlExp(url) });
  return url;
}
// Filer: fjern-klip hentes én gang som Blob → objectURL, så spoling sker lokalt. Loft ca. 60 MB, ældste ud først.
const blobC = new Map(), blobPend = new Map(), BLOB_MAX = 60 * 1024 * 1024;
function blobInUse(id) { return (cmp.a?.id === id || cmp.b?.id === id) || (!$('player').hidden && plClip?.id === id) || (assigning && asQ?.q[asQ.i]?.id === id); }
// glem et klip i begge caches (fx når filen ikke kan afspilles), så det hentes på ny
function blobDrop(id) { const m = blobC.get(id); if (m) { URL.revokeObjectURL(m.obj); blobC.delete(id); } return kcTx('v', 'readwrite', (st) => st.delete(id)); }
function blobEvict(keep) {
  let tot = 0; blobC.forEach((e) => (tot += e.size));
  for (const [id, e] of blobC) {
    if (tot <= BLOB_MAX) break;
    if (id === keep || blobInUse(id)) continue;
    URL.revokeObjectURL(e.obj); blobC.delete(id); tot -= e.size;
  }
}
// Vedvarende cache (IndexedDB 'springklip-cache'): klip fra skyen hentes kun én gang pr. enhed, også efter genindlæsning.
// v: videoer {id, blob, size, used}, højst KC_MAX (ældst brugte ud først). t: miniaturer {id, thumb}.
// Baggrund 30/11: samme klip blev hentet 10-20 gange (afspilning direkte fra linket) → 1,5 GB på én aften.
const KC_MAX = 400 * 1024 * 1024;
let kcp = null;
function kcDb() {
  if (kcp) return kcp;
  kcp = new Promise((res, rej) => {
    const r = indexedDB.open('springklip-cache', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('v', { keyPath: 'id' }); r.result.createObjectStore('t', { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }).catch(() => null);
  return kcp;
}
async function kcTx(store, mode, fn) {
  const d = await kcDb();
  if (!d) return undefined;
  return new Promise((res) => {
    let out;
    try {
      const t = d.transaction(store, mode);
      out = fn(t.objectStore(store));
      t.oncomplete = () => res(out && 'result' in out ? out.result : out);
      t.onerror = t.onabort = () => res(undefined);
    } catch { res(undefined); }
  });
}
// videoer og miniaturer ældre end keepDays slettes også fra cachen på enheden (klip-id begynder med tidspunktet)
async function kcPrune() {
  const lim = Date.now() - S.keepDays * 864e5;
  for (const id of [...thumbMem.keys()]) if (parseInt(id, 10) < lim) thumbMem.delete(id);
  for (const st0 of ['v', 't']) { const k = await kcTx(st0, 'readonly', (st) => st.getAllKeys()); if (!Array.isArray(k)) continue; const old = k.filter((id) => { const m = /^(\d{13})-/.exec(id); return m && +m[1] < lim; }); if (old.length) await kcTx(st0, 'readwrite', (st) => old.forEach((id) => st.delete(id))); }
}
const kcClear = async () => { for (const m of blobC.values()) URL.revokeObjectURL(m.obj); blobC.clear(); thumbMem.clear(); await kcTx('v', 'readwrite', (st) => st.clear()); await kcTx('t', 'readwrite', (st) => st.clear()); };
const kcGet = (id) => kcTx('v', 'readonly', (st) => st.get(id));
async function kcPut(id, blob) {
  await kcTx('v', 'readwrite', (st) => st.put({ id, blob, size: blob.size, used: Date.now() }));
  // ryd op: ældst brugte ud, til der er under loftet
  const all = await kcTx('v', 'readonly', (st) => st.getAll());
  if (!Array.isArray(all)) return;
  let tot = all.reduce((a, e) => a + (e.size || 0), 0);
  const old = all.filter((e) => e.id !== id).sort((a, b) => a.used - b.used), del = [];
  for (const e of old) { if (tot <= KC_MAX) break; del.push(e.id); tot -= e.size || 0; }
  if (del.length) await kcTx('v', 'readwrite', (st) => del.forEach((k) => st.delete(k)));
}
const kcDel = (id) => Promise.all([kcTx('v', 'readwrite', (st) => st.delete(id)), kcTx('t', 'readwrite', (st) => st.delete(id))]);
async function remoteBlobUrl(c) {
  if (!c.url && !c.path) return null;
  const hit = blobC.get(c.id);
  if (hit) { blobC.delete(c.id); blobC.set(c.id, hit); return hit.obj; }
  const k0 = mineN; // gymnasten er logget ud imens: så må videoen ikke lægges på enheden bagefter
  if (!blobPend.has(c.id)) {
    blobPend.set(c.id, (async () => {
      try {
        let blob = null;
        const k = await kcGet(c.id);
        if (k && k.blob && k.blob.size >= 1000) {
          try { blob = new Blob([await k.blob.arrayBuffer()], { type: k.blob.type || 'video/mp4' }); kcTx('v', 'readwrite', (st) => st.put({ ...k, used: Date.now() })); }
          catch { blob = null; await kcTx('v', 'readwrite', (st) => st.delete(c.id)); }
        }
        if (!blob) {
          const url = c.url || (await getAny(c.id))?.url;
          if (!url) throw 0;
          const r = await fetch(url);
          if (!r.ok) throw 0;
          blob = await r.blob();
          if (blob.size < 1000) throw 0;
          if (k0 !== mineN) throw 0;
          kcPut(c.id, blob);
        }
        if (k0 !== mineN) throw 0;
        const e = { blob, obj: URL.createObjectURL(blob), size: blob.size };
        blobC.set(c.id, e); blobEvict(c.id);
        return e.obj;
      } catch { return null; }
      finally { blobPend.delete(c.id); }
    })());
  }
  return (await blobPend.get(c.id)) || c.url; // fejler hentning, brug linket direkte
}
let clipPool = []; // klippene i den liste, afspilleren er åbnet fra (til "Sammenlign med forrige")

// ---------- Afspiller ----------
const plV = $('plVideo'), plC = $('plCanvas');
let plMarkUpd = () => {};
let plUrl = null, plTimer = null, plRate = 1, plClip = null, plLoop = true, plCoach = false;
let plList = []; // klippene i den viste/filtrerede liste: til Næste/Forrige i afspilleren
const plName = (c) => (view === 'mine' && mineData?.name && c.g === mineG ? mineData.name : gName(c.g));
function plSetRate(r) {
  plRate = r;
  $('plSlow').textContent = plRate === 1 ? 'Slowmotion' : 'Normal fart';
  $('plSpeed').querySelectorAll('[data-r]').forEach((b) => { const on = +b.dataset.r === r; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  if (r !== 1) plSwap();
  if (plClip?.blob || plClip?.url) plV.playbackRate = r; else if (plClip?.frames) playFrames(plClip.frames);
}
const plVis = () => plList.filter((x) => !delPend.has(x.id) && !delDone.has(x.id)); // uden slettede (også dem, der kan fortrydes)
function plNavUpd() {
  const l = plVis(), i = l.findIndex((x) => x.id === plClip?.id);
  $('plPrevClip').disabled = !(i > 0); $('plNextClip').disabled = !(i >= 0 && i < l.length - 1);
  $('plNav').hidden = l.length < 2 || i < 0;
  $('plPos').textContent = i >= 0 ? `${i + 1} / ${l.length}` : '';
}
let mineN = 0; // stiger, når en gymnast logger ud
let lockN = 0; // stiger ved lås og log ud: video, der stadig hentes, må så ikke åbne bagefter
async function plOpen(t) {
  const k = lockN;
  const full = t.url || t.blob || t.frames ? t : await getAny(t.id);
  if (k !== lockN) return;
  if (!full) { toast('Klippet kan ikke åbnes'); return; }
  openClip(full, { coach: plCoach, keep: true });
}
async function plGo(d) {
  const l = plVis(), i = l.findIndex((x) => x.id === plClip?.id), t = l[i + d];
  if (i < 0 || !t) return;
  plOpen(t);
}
function plClose() { $('player').hidden = true; maEnd(); plV.pause(); clearTimeout(plTimer); drawReset(false); undoBar(); }
// Træner: slet med ét tryk (Fortryd i bjælken) og gå straks til næste klip i listen
$('plDel').onclick = () => {
  const c = plClip; if (!c || !c.id) return;
  const l = plVis(), i = l.findIndex((x) => x.id === c.id), nx = i >= 0 ? l[i + 1] || l[i - 1] : null;
  if (!softDel([c], () => { if (!$('player').hidden) openClip(c, { coach: plCoach, keep: true }); })) return;
  if (nx) plOpen(nx); else plClose();
};
$('plG').onchange = async (e) => {
  const c = plClip, g = +e.target.value; if (!c || !c.id) return;
  if (!(await setClipG(c.id, g))) { e.target.value = String(c.g || 0); return; }
  c.g = g; juBar(); const m = plList.find((x) => x.id === c.id); if (m) m.g = g;
  cardUpd(c.id, g);
  $('plTitle').textContent = `${plName(c)}, ${fmtTime(c.at)}`;
  $('plPrev').hidden = !(c.g > 0 && (c.blob || c.url) && prevClip(c));
};
async function openClip(id, o = {}) {
  const k = lockN;
  const c = typeof id === 'object' ? id : await getClip(id);
  if (!c || k !== lockN) return;
  drawReset(!!o.coach && trainerOk && !document.body.classList.contains('gymnast'));
  plCoach = !!o.coach;
  plClip = c; plRate = o.keep ? plRate : 1; $('plSlow').textContent = plRate === 1 ? 'Slowmotion' : 'Normal fart';
  $('plSpeed').querySelectorAll('[data-r]').forEach((b) => { const on = +b.dataset.r === plRate; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  $('plTitle').textContent = `${plName(c)}, ${fmtTime(c.at)}`;
  const coachUI = plCoach && trainerOk && !document.body.classList.contains('gymnast') && !!c.id;
  $('plG').hidden = $('plDel').hidden = !coachUI;
  if (coachUI) $('plG').innerHTML = gOpts(c.g || 0);
  $('player').hidden = false; undoBar(); plV.dataset.blob = ''; plV.loop = plLoop; plNavUpd(); maReset(); juBar(); $('plErr').hidden = true; delete plV.dataset.retry; setTimeout(undoPos, 0);
  $('plPrev').hidden = !(c.g > 0 && (c.blob || c.url) && prevClip(c));
  if (plUrl) { URL.revokeObjectURL(plUrl); plUrl = null; }
  if (c.url) {
    plC.hidden = true; plV.hidden = false; plUrl = null;
    const a = $('plSave'); a.hidden = false; a.removeAttribute('href'); a.removeAttribute('download');
    // hent hele filen én gang (eller tag den fra cachen) og afspil lokalt. Direkte fra linket henter Safari igen ved hver gentagelse.
    plV.removeAttribute('src'); plV.load();
    const slow = setTimeout(() => { if (plClip === c && !$('player').hidden) toast('Henter klip …'); }, 600);
    remoteBlobUrl(c).then((u) => {
      clearTimeout(slow); toastOff('Henter klip …');
      if (plClip !== c || $('player').hidden) return;
      if (u && u !== c.url) plV.dataset.blob = c.id;
      plV.src = u || c.url; plV.playbackRate = plRate; plV.play().catch(() => {});
    });
  } else if (c.blob) {
    plC.hidden = true; plV.hidden = false;
    plUrl = URL.createObjectURL(c.blob);
    plV.src = plUrl; plV.playbackRate = plRate; plV.play().catch(() => {});
    const a = $('plSave'); a.hidden = false; a.href = plUrl;
    a.download = `spring-${c.g || 'ukendt'}-${dayKey(new Date(c.at))}-${clockOf(c.at).replace(/\D/g, '-')}.${c.blob.type.includes('mp4') ? 'mp4' : 'webm'}`;
  } else {
    plV.hidden = true; plC.hidden = false; $('plSave').hidden = true;
    playFrames(c.frames);
  }
}
async function playFrames(fr) {
  clearTimeout(plTimer);
  if (!fr || !fr.length || !fr[0].blob) { toast('Klippet kunne ikke hentes. Prøv igen om lidt.'); return; }
  const x = plC.getContext('2d');
  const f0 = await createImageBitmap(fr[0].blob); plC.width = f0.width; plC.height = f0.height; f0.close && f0.close();
  let i = 0;
  const t0 = performance.now();
  const tick = async () => {
    if ($('player').hidden || i >= fr.length) return;
    const bmp = await createImageBitmap(fr[i].blob);
    x.drawImage(bmp, 0, 0, plC.width, plC.height); bmp.close && bmp.close();
    i++;
    if (i < fr.length) {
      const due = (fr[i].t * 1000) / plRate - (performance.now() - t0);
      plTimer = setTimeout(tick, Math.max(0, due));
    } else if (plLoop && plClip && plClip.frames === fr) plTimer = setTimeout(() => { if (!$('player').hidden && plClip.frames === fr) playFrames(fr); }, 600);
  };
  tick();
}
$('plMoreBtn').onclick = () => { const o = $('plMore').hidden; $('plMore').hidden = !o; $('plMoreBtn').setAttribute('aria-expanded', o); $('player').classList.toggle('mere', o); undoPos(); };
$('plClose').onclick = () => plClose();
plV.addEventListener('error', async () => {
  const c = plClip; if (!c || !plV.getAttribute('src') || $('player').hidden) return;
  if (c.url && plV.dataset.retry !== c.id) { // én gang til med en frisk kopi (cachen kan være ødelagt)
    plV.dataset.retry = c.id; await blobDrop(c.id); if (plClip !== c) return;
    if (view !== 'mine' && remoteCache.has(c.id)) { urlCache.delete(c.id); const n = await getAny(c.id).catch(() => null); if (plClip !== c) return; if (n?.url) c.url = n.url; } // linket kan være udløbet
    const u = await remoteBlobUrl(c); if (plClip !== c || $('player').hidden) return;
    if (u && u !== c.url) { plV.dataset.blob = c.id; plV.src = u; plV.playbackRate = plRate; plV.play().catch(() => {}); return; }
  }
  $('plErr').textContent = view === 'mine' ? 'Klippet kunne ikke hentes. Tjek nettet, eller log ud og ind igen.' : 'Klippet kunne ikke afspilles. Tjek nettet, og prøv igen.'; $('plErr').hidden = false; $('plMark').hidden = true;
});
plV.addEventListener('loadeddata', () => { $('plErr').hidden = true; });
async function plSwap() { // skift fra link til lokal fil, så spoling er glat
  const c = plClip;
  if (!c?.url || plV.dataset.blob === c.id) return;
  const u = await remoteBlobUrl(c);
  if (!u || u === c.url || plClip !== c || plV.dataset.blob === c.id) return;
  const t = plV.currentTime, pa = plV.paused;
  plV.dataset.blob = c.id; plV.src = u;
  plV.addEventListener('loadedmetadata', () => { plV.currentTime = t; plV.playbackRate = plRate; if (!pa) plV.play().catch(() => {}); }, { once: true });
}
function prevClip(c) {
  const same = clipPool.filter((x) => x.id !== c.id && x.g === c.g && x.at < c.at).sort((a, b) => b.at - a.at);
  return same.find((x) => (x.d || '') === (c.d || '')) || same[0] || null;
}
$('plPrev').onclick = async () => {
  const c = plClip, p = c && c.g > 0 ? prevClip(c) : null;
  if (!p) { toast('Ingen tidligere spring fra samme gymnast'); return; }
  const k = lockN, full = p.url || p.blob ? p : await getAny(p.id);
  if (k !== lockN) return;
  if (!full || !(full.url || full.blob)) { toast('Det forrige klip kan ikke sammenlignes'); return; }
  $('player').hidden = true; plV.pause(); clearTimeout(plTimer); drawReset(false); maEnd();
  openCompare(full, c);
};
$('plSlow').onclick = () => plSetRate(plRate === 1 ? 0.4 : 1); // skjult, men beholdt (gammel 0,4-knap)
$('plSpeed').onclick = (e) => { const b = e.target.closest('[data-r]'); if (b) plSetRate(+b.dataset.r); };
$('plLoopBtn').onclick = () => {
  plLoop = !plLoop; plV.loop = plLoop;
  $('plLoopBtn').setAttribute('aria-pressed', plLoop); $('plLoopBtn').classList.toggle('on', plLoop);
  if (plLoop && plV.ended) plV.play().catch(() => {});
};
$('plPrevClip').onclick = () => plGo(-1);
$('plNextClip').onclick = () => plGo(1);
// tryk på billedet = pause/afspil, vandret stryg = forrige/næste klip. Ligger over billedet, men over betjeningslinjen i bunden.
(() => {
  const t = $('plTap'); let d = null;
  const mark = $('plMark');
  const syncMark = plMarkUpd = () => { mark.hidden = !plV.paused || dw.on || ma.on || plV.hidden; };
  ['play', 'pause', 'ended', 'loadeddata', 'emptied'].forEach((e) => plV.addEventListener(e, syncMark));
  t.onpointerdown = (e) => { d = { x: e.clientX, y: e.clientY, t: Date.now() }; };
  t.onpointercancel = () => { d = null; };
  t.onpointerup = (e) => {
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y, dt = Date.now() - d.t; d = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) { plGo(dx < 0 ? 1 : -1); return; }
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12 && dt < 600 && !dw.on) {
      if (plV.hidden) { if (plTimer) { clearTimeout(plTimer); plTimer = 0; } else if (plClip?.frames) playFrames(plClip.frames); return; }
      if (plV.paused || plV.ended) plV.play().catch(() => {}); else plV.pause();
    }
  };
})();
// Egen betjeningslinje: afspil/pause, spolebjælke og tid. Den indbyggede videobetjening er slået fra.
(() => {
  const btn = $('plPlay'), seek = $('plSeek'), tm = $('plTime');
  const ICON_PLAY = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>';
  const ICON_PAUSE = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>';
  const sec = (x) => (isFinite(x) ? x : 0).toFixed(1).replace('.', ',');
  let dragging = false, wasPlaying = false;
  const dur = () => (isFinite(plV.duration) && plV.duration > 0 ? plV.duration : 0);
  const upd = () => {
    const d = dur();
    if (!dragging) seek.value = d ? Math.round((plV.currentTime / d) * 1000) : 0;
    tm.textContent = `${sec(plV.currentTime)} / ${sec(d)} s`;
  };
  const updBtn = () => {
    const p = plV.paused || plV.ended;
    btn.innerHTML = p ? ICON_PLAY : ICON_PAUSE;
    btn.setAttribute('aria-label', p ? 'Afspil' : 'Pause');
  };
  const vis = () => { $('plBar').hidden = plV.hidden; };
  ['timeupdate', 'loadedmetadata', 'durationchange', 'seeked', 'emptied'].forEach((e) => plV.addEventListener(e, upd));
  ['play', 'pause', 'ended', 'emptied', 'loadeddata'].forEach((e) => plV.addEventListener(e, () => { updBtn(); vis(); }));
  btn.onclick = () => {
    if (dw.on) dwSet(false);
    if (plV.paused || plV.ended) plV.play().catch(() => {}); else plV.pause();
  };
  seek.addEventListener('pointerdown', () => { if (!dragging) { dragging = true; wasPlaying = !plV.paused && !plV.ended; plV.pause(); } });
  seek.addEventListener('input', () => {
    const d = dur(); if (!d) return;
    if (!dragging) { dragging = true; wasPlaying = !plV.paused && !plV.ended; plV.pause(); }
    plV.currentTime = (seek.value / 1000) * d;
    tm.textContent = `${sec(plV.currentTime)} / ${sec(d)} s`;
  });
  const end = () => { if (!dragging) return; dragging = false; if (wasPlaying && !dw.on) plV.play().catch(() => {}); upd(); };
  seek.addEventListener('change', end);
  seek.addEventListener('pointerup', end);
  seek.addEventListener('pointercancel', end);
  new MutationObserver(vis).observe(plV, { attributes: true, attributeFilter: ['hidden'] });
  vis(); updBtn();
})();
// Gem/del video. Skyklip hentes som fil (fra cachen, hvis den allerede er hentet). iPhone/iPad: del-arket med fil; ellers download; ellers åbn i ny fane.
async function plBlobFor(c) {
  if (c.blob) return c.blob;
  if (!c.url) return null;
  if (!blobC.get(c.id)) await remoteBlobUrl(c);
  return blobC.get(c.id)?.blob || null;
}
$('plSave').onclick = async (e) => {
  e.preventDefault();
  const c = plClip; if (!c) return;
  const name = `spring-${c.g > 0 ? c.g : 'ukendt'}-${dayKey(new Date(c.at))}-${clockOf(c.at).replace(/\D/g, '-')}`;
  let blob = null;
  try { blob = await plBlobFor(c); } catch {}
  if (!blob) { if (c.url) { window.open(c.url, '_blank', 'noopener'); } else toast('Videoen kunne ikke gemmes'); return; }
  const f = new File([blob], `${name}.${blob.type.includes('mp4') || !blob.type ? 'mp4' : 'webm'}`, { type: blob.type || 'video/mp4' });
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && navigator.canShare && navigator.canShare({ files: [f] })) {
    try { await navigator.share({ files: [f] }); return; } catch (err) { if (err && err.name === 'AbortError') return; }
  }
  const u = URL.createObjectURL(f), a = document.createElement('a');
  a.href = u; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
};
$('plReplay').onclick = () => {
  if (plClip?.blob || plClip?.url) { plV.currentTime = 0; plV.playbackRate = plRate; plV.play().catch(() => {}); } else playFrames(plClip.frames);
};

// ---------- Tegn i afspilleren (kun træner) ----------
// Linjer, pile, vinkler og frihånd oven på det viste billede. Punkter gemmes normaliseret (0..1) til videobilledet,
// så tegningen bliver siddende ved rotation og ændret størrelse. Midlertidig: slettes, når klippet lukkes eller et andet åbnes.
const dw = { cv: $('plDraw'), on: false, coach: false, tool: 'line', col: '#ffd60a', shapes: [], hist: [], cur: null, drag: null, pid: null, raf: 0, r: { x: 0, y: 0, w: 0, h: 0, sw: 1, sh: 1 } };
const DW_HIT = 26; // radius i px for at gribe et punkt (≥ 44 px berøringsfelt)
function dwSrc() { // det viste billede: video eller (gamle klip) billedrækken
  return plV.hidden ? { el: plC, w: plC.width, h: plC.height } : { el: plV, w: plV.videoWidth, h: plV.videoHeight };
}
function dwLayout() {
  const box = dw.cv.parentElement, s = dwSrc();
  const bw = box.clientWidth, bh = box.clientHeight;
  if (!bw || !bh) return;
  const sw = s.w || 16, sh = s.h || 9, k = Math.min(bw / sw, bh / sh); // object-fit: contain
  const w = sw * k, h = sh * k, x = (bw - w) / 2, y = (bh - h) / 2;
  dw.r = { x, y, w, h, sw, sh };
  const st = dw.cv.style;
  st.left = x + 'px'; st.top = y + 'px'; st.width = w + 'px'; st.height = h + 'px';
  const dpr = Math.min(2, devicePixelRatio || 1);
  const W = Math.round(w * dpr), H = Math.round(h * dpr);
  if (dw.cv.width !== W || dw.cv.height !== H) { dw.cv.width = W; dw.cv.height = H; }
  dwDraw();
}
new ResizeObserver(() => { if (!dw.cv.hidden) dwLayout(); }).observe(dw.cv.parentElement);
['loadedmetadata', 'resize'].forEach((e) => plV.addEventListener(e, () => { if (!dw.cv.hidden) dwLayout(); }));
function dwVis() { dw.cv.hidden = !(dw.on || dw.shapes.length); if (!dw.cv.hidden) dwLayout(); }
function drawReset(coach) {
  dw.coach = coach; dw.shapes = []; dw.hist = []; dw.cur = null; dw.drag = null; dw.pid = null;
  $('plDrawBtn').hidden = !coach;
  dwSet(false);
}
function dwSet(on) {
  dw.on = on && dw.coach;
  const b = $('plDrawBtn'); b.setAttribute('aria-pressed', dw.on); b.classList.toggle('on', dw.on);
  $('plTools').hidden = !dw.on;
  dw.cv.classList.toggle('on', dw.on);
  $('plTap').hidden = dw.on; $('plMark').hidden = dw.on || !plV.paused || plV.hidden;
  if (dw.on && ma.on) { maStop(); ma.on = false; maShow(); }
  if (dw.on) { plV.pause(); clearTimeout(plTimer); $('plStep').hidden = plV.hidden; }
  else { if (dw.cur && dw.cur.t === 'angle' && dw.cur.p.length < 3) dwDropCur(); }
  dwVis();
}
$('plDrawBtn').onclick = () => dwSet(!dw.on);
$('plTools').querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => {
  if (dw.cur) dwDropCur();
  dw.tool = b.dataset.tool;
  $('plTools').querySelectorAll('[data-tool]').forEach((x) => x.classList.toggle('on', x === b));
}));
$('plColors').querySelectorAll('[data-col]').forEach((b) => (b.onclick = () => {
  dw.col = b.dataset.col;
  $('plColors').querySelectorAll('[data-col]').forEach((x) => x.classList.toggle('on', x === b));
}));
function plStepBy(d) { // ét billede frem/tilbage (ca. 30 billeder/s)
  if (plV.hidden) return;
  plV.pause(); plSwap();
  plV.currentTime = Math.max(0, Math.min((plV.duration || 1e9) - 0.001, plV.currentTime + d / 30));
}
$('plBack').onclick = () => plStepBy(-1);
$('plFwd').onclick = () => plStepBy(1);
function dwSnap() { dw.hist.push(JSON.stringify(dw.shapes)); if (dw.hist.length > 60) dw.hist.shift(); }
function dwDropCur() { // en halvfærdig vinkel smides væk (den blev aldrig gemt i historikken)
  const i = dw.shapes.indexOf(dw.cur); if (i >= 0) dw.shapes.splice(i, 1);
  dw.hist.pop(); dw.cur = null; dwVis();
}
$('plUndo').onclick = () => {
  dw.cur = null; dw.drag = null;
  if (dw.hist.length) dw.shapes = JSON.parse(dw.hist.pop());
  dwVis(); dwDraw();
};
$('plClear').onclick = () => { if (!dw.shapes.length) return; dwSnap(); dw.shapes = []; dw.cur = null; dw.drag = null; dwVis(); };
// koordinater: normaliseret (0..1) <-> css-px i canvas <-> billedpixels (til vinkler, så formatet ikke forvrænger)
const dwPt = (e) => { const b = dw.cv.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)), Math.max(0, Math.min(1, (e.clientY - b.top) / b.height))]; };
const dwPx = (p) => [p[0] * dw.r.w, p[1] * dw.r.h];
const dwIm = (p) => [p[0] * dw.r.sw, p[1] * dw.r.sh];
function dwAngle(a, b, c) { // vinkel ved b i hele grader
  const A = dwIm(a), B = dwIm(b), C = dwIm(c);
  const u = [A[0] - B[0], A[1] - B[1]], v = [C[0] - B[0], C[1] - B[1]];
  const d = Math.hypot(...u) * Math.hypot(...v);
  return d ? Math.round((Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / d))) * 180) / Math.PI) : 0;
}
function dwTilt(a, b) { // linjens hældning i forhold til vandret, 0..90°
  const A = dwIm(a), B = dwIm(b);
  let g = Math.abs((Math.atan2(B[1] - A[1], B[0] - A[0]) * 180) / Math.PI);
  if (g > 90) g = 180 - g;
  return Math.round(g);
}
function dwHit(p) { // nærmeste flytbare punkt inden for DW_HIT
  const q = dwPx(p); let best = null, bd = DW_HIT;
  dw.shapes.forEach((s) => {
    if (s.t === 'free') return;
    s.p.forEach((pt, i) => { const r = dwPx(pt), d = Math.hypot(r[0] - q[0], r[1] - q[1]); if (d <= bd) { bd = d; best = { s, i }; } });
  });
  return best;
}
dw.cv.addEventListener('pointerdown', (e) => {
  if (!dw.on || dw.pid !== null) return;
  e.preventDefault();
  dw.pid = e.pointerId; try { dw.cv.setPointerCapture(e.pointerId); } catch {}
  const p = dwPt(e);
  if (dw.cur && dw.cur.t === 'angle') { dw.cur.p.push(p); dw.drag = { s: dw.cur, i: dw.cur.p.length - 1, add: true }; return dwDraw(); }
  const h = dwHit(p);
  if (h) { dwSnap(); dw.drag = h; return dwDraw(); }
  dwSnap();
  const s = { t: dw.tool, col: dw.col, p: dw.tool === 'free' || dw.tool === 'angle' ? [p] : [p, p.slice()] };
  dw.shapes.push(s);
  if (s.t === 'angle') { dw.cur = s; dw.drag = { s, i: 0, add: true }; }
  else if (s.t === 'free') dw.drag = { s, free: true };
  else dw.drag = { s, i: 1, fresh: true };
  dwDraw();
});
dw.cv.addEventListener('pointermove', (e) => {
  if (e.pointerId !== dw.pid || !dw.drag) return;
  e.preventDefault();
  const p = dwPt(e), d = dw.drag;
  if (d.free) {
    const l = d.s.p[d.s.p.length - 1], a = dwPx(l), b = dwPx(p);
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 3) return;
    d.s.p.push([l[0] * 0.35 + p[0] * 0.65, l[1] * 0.35 + p[1] * 0.65]); // let udglatning af hånden
  } else d.s.p[d.i] = p;
  dwDraw();
});
function dwUp(e) {
  if (e.pointerId !== dw.pid) return;
  dw.pid = null;
  const d = dw.drag; dw.drag = null;
  if (!d) return;
  if (d.fresh) { const a = dwPx(d.s.p[0]), b = dwPx(d.s.p[1]); if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 8) { dw.shapes.pop(); dw.hist.pop(); } }
  if (d.free && d.s.p.length < 2) { dw.shapes.pop(); dw.hist.pop(); }
  if (dw.cur && dw.cur.p.length >= 3) dw.cur = null; // vinklen er færdig
  dwDraw();
}
dw.cv.addEventListener('pointerup', dwUp);
dw.cv.addEventListener('pointercancel', dwUp);
function dwDraw() { // samles til ét billede pr. skærmopdatering; tegner kun ved ændringer
  if (dw.raf) return;
  dw.raf = requestAnimationFrame(() => { dw.raf = 0; dwPaint(); });
}
function dwPaint() {
  const cv = dw.cv, x = cv.getContext('2d');
  x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cv.width, cv.height);
  if (cv.hidden || !dw.r.w) return;
  const k = cv.width / dw.r.w; x.setTransform(k, 0, 0, k, 0, 0);
  const lw = Math.max(3, Math.min(5, dw.r.w / 260)), fs = Math.round(Math.max(22, Math.min(40, dw.r.w / 22)));
  x.lineCap = 'round'; x.lineJoin = 'round';
  const stroke = (path, col, w = lw) => { // mørk kant under farven, så stregen ses på både lyst og mørkt
    x.strokeStyle = 'rgba(0,0,0,.75)'; x.lineWidth = w + 3; path(); x.stroke();
    x.strokeStyle = col; x.lineWidth = w; path(); x.stroke();
  };
  const label = (t, px, py, col, size) => {
    x.font = `800 ${size}px ${getComputedStyle(document.body).fontFamily}`;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    const m = x.measureText(t).width / 2 + 4, hh = size / 2 + 2;
    px = Math.max(m, Math.min(dw.r.w - m, px)); py = Math.max(hh, Math.min(dw.r.h - hh, py));
    x.lineWidth = Math.max(4, size / 6); x.strokeStyle = 'rgba(0,0,0,.85)'; x.strokeText(t, px, py);
    x.fillStyle = col; x.fillText(t, px, py);
  };
  const seg = (a, b) => () => { x.beginPath(); x.moveTo(...a); x.lineTo(...b); };
  dw.shapes.forEach((s) => {
    const P = s.p.map(dwPx);
    if (s.t === 'free') {
      stroke(() => {
        x.beginPath(); x.moveTo(...P[0]);
        for (let i = 1; i < P.length - 1; i++) x.quadraticCurveTo(P[i][0], P[i][1], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2);
        x.lineTo(...P[P.length - 1]);
      }, s.col);
      return;
    }
    if (s.t === 'line' || s.t === 'arrow') {
      const [a, b] = P, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      stroke(seg(a, b), s.col);
      if (s.t === 'arrow' && L > 1) {
        const g = Math.atan2(b[1] - a[1], b[0] - a[0]), hl = Math.min(L * 0.45, lw * 6);
        stroke(() => { x.beginPath(); x.moveTo(b[0] - hl * Math.cos(g - 0.45), b[1] - hl * Math.sin(g - 0.45)); x.lineTo(...b); x.lineTo(b[0] - hl * Math.cos(g + 0.45), b[1] - hl * Math.sin(g + 0.45)); }, s.col);
      }
      if (L > 30) { // hældning i forhold til vandret: lille tal ved midten, lidt ved siden af stregen
        const nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L, o = fs * 0.7;
        label(dwTilt(s.p[0], s.p[1]) + '°', (a[0] + b[0]) / 2 + nx * o, (a[1] + b[1]) / 2 + ny * o, s.col, Math.round(fs * 0.62));
      }
    }
    if (s.t === 'angle') {
      if (P.length >= 2) stroke(seg(P[0], P[1]), s.col);
      if (P.length >= 3) {
        const [a, b, c] = P;
        stroke(seg(b, c), s.col);
        const g1 = Math.atan2(a[1] - b[1], a[0] - b[0]), g2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
        let d = g2 - g1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
        const r = Math.max(14, Math.min(fs * 1.4, Math.hypot(a[0] - b[0], a[1] - b[1]) * 0.45, Math.hypot(c[0] - b[0], c[1] - b[1]) * 0.45));
        stroke(() => { x.beginPath(); x.arc(b[0], b[1], r, g1, g1 + d, d < 0); }, s.col, lw * 0.8);
        const gm = g1 + d / 2, lr = r + fs * 0.9; // tallet på vinkelhalveringslinjen, uden for buen
        label(dwAngle(...s.p) + '°', b[0] + Math.cos(gm) * lr, b[1] + Math.sin(gm) * lr, s.col, fs);
      }
    }
    if (dw.on) P.forEach((p) => { // håndtag: kun mens der tegnes
      x.beginPath(); x.arc(p[0], p[1], 9, 0, 2 * Math.PI);
      x.fillStyle = 'rgba(0,0,0,.35)'; x.fill(); x.lineWidth = 3; x.strokeStyle = 'rgba(0,0,0,.8)'; x.stroke();
      x.lineWidth = 2; x.strokeStyle = s.col; x.stroke();
    });
  });
}

// ---------- Holdomgang ----------
// Et langt klip fra man trykker, til man trykker igen (spring i strøm). Det gives til hele holdet, så alle gymnaster kan se det.
// Optages med enhedens videochip i højst 720p og ca. 1,2 Mbit/s. Deles i stykker á 90 s, så hver fil kan sendes op (grænse 25 MB).
const HOLD_PART = 90, HOLD_BPS = 1_200_000, HOLD_LONG = 1280, HOLD_SHORT = 720; // 90 s × 1,2 Mbit/s ≈ 14 MB pr. fil
const hold = { out: null, cv: null, raf: 0, vfc: 0, iv: 0, on: false, rec: null, id0: 0, t0: 0, no: 0, cut: 0, timer: 0, mime: '', thumb: '' };
function camThumb() {
  const c = document.createElement('canvas'); c.width = 320; c.height = 180;
  const vw = cam.videoWidth || 16, vh = cam.videoHeight || 9, r = Math.max(320 / vw, 180 / vh);
  try { c.getContext('2d').drawImage(cam, (320 - vw * r) / 2, (180 - vh * r) / 2, vw * r, vh * r); } catch {}
  return c.toDataURL('image/jpeg', 0.7);
}
function holdStream() {
  let st = null;
  if (stream && stream.active) st = stream;
  else { try { st = cam.captureStream ? cam.captureStream() : cam.mozCaptureStream ? cam.mozCaptureStream() : null; } catch { st = null; } }
  if (!st) return null;
  // Er billedet allerede højst ca. 720p, optages kameraet direkte (billigst). Ellers skaleres via et lærred.
  const vw = cam.videoWidth, vh = cam.videoHeight;
  if (!vw || !vh || (capFps() !== 60 && Math.max(vw, vh) <= HOLD_LONG && Math.min(vw, vh) <= HOLD_SHORT)) return st; // ved 60 altid via lærredet, der holder 30
  const k = Math.min(1, HOLD_LONG / Math.max(vw, vh), HOLD_SHORT / Math.min(vw, vh));
  const cv = document.createElement('canvas');
  cv.width = Math.round((vw * k) / 2) * 2; cv.height = Math.round((vh * k) / 2) * 2;
  let x, out;
  try { x = cv.getContext('2d', { alpha: false }); out = cv.captureStream(30); } catch { return st; }
  if (!out || !out.getVideoTracks().length) return st;
  const draw = () => { try { x.drawImage(cam, 0, 0, cv.width, cv.height); } catch {} };
  draw();
  hold.cv = cv;
  if (cam.requestVideoFrameCallback) { let l = -1e9; const loop = (t) => { if (hold.cv !== cv) return; if (t - l >= GAP30 * 1000) { l = t; draw(); } hold.vfc = cam.requestVideoFrameCallback(loop); }; hold.vfc = cam.requestVideoFrameCallback(loop); }
  else hold.iv = setInterval(draw, 33);
  return out;
}
function holdFree() {
  if (hold.vfc && cam.cancelVideoFrameCallback) try { cam.cancelVideoFrameCallback(hold.vfc); } catch {}
  clearInterval(hold.iv); hold.vfc = 0; hold.iv = 0;
  if (hold.cv) { hold.cv = null; if (hold.out) hold.out.getTracks().forEach((t) => t.stop()); }
  hold.out = null;
}
function holdStart() {
  const mime = pickMime();
  if (!running || !(stream?.active || cam.videoWidth)) { toast('Start kameraet først'); return; }
  if (!mime) { toast('Holdomgang kan ikke optages i denne browser'); return; }
  if (ci.front) { toast('Frontkameraet er tændt. Tryk "Skift kamera" først.'); return; }
  holdFree(); // evt. rester fra forrige holdomgang
  const st = holdStream();
  if (!st) { toast('Start kameraet først'); return; }
  hold.out = hold.cv ? st : null;
  hold.on = true; hold.id0 = Date.now(); hold.t0 = Date.now(); hold.no = 0; hold.mime = mime; hold.thumb = camThumb();
  holdPart(st);
  clearInterval(hold.timer); hold.tick = 0;
  // mp4 afleverer først data ved stop/requestData: hent hvert 2. sekund, så en lukket side kun mister få sekunder
  hold.timer = setInterval(() => { holdUI(); if (++hold.tick % 2 === 0) try { if (hold.rec && hold.rec.state === 'recording') hold.rec.requestData(); } catch {} }, 1000); holdUI();
  toast('Holdomgang optages. Tryk igen for at stoppe.');
}
function holdPart(st) {
  const no = ++hold.no, at = Date.now(), parts = [];
  let rec;
  try { rec = new MediaRecorder(st, { mimeType: hold.mime, videoBitsPerSecond: HOLD_BPS }); }
  catch (e) { hold.on = false; holdFree(); holdUI(); toast('Holdomgang kunne ikke startes'); return; }
  const id0 = hold.id0, mime = hold.mime, th1 = hold.thumb; // låses her: onstop kommer først, efter en evt. ny holdomgang er startet
  const th = no === 1 ? th1 : camThumb();
  let seq = 0;
  rec.ondataavailable = (e) => { if (e.data && e.data.size) { parts.push(e.data); holdChPut({ k: `${id0}|${no}|${String(seq++).padStart(5, '0')}`, id0, no, at, mime, th: seq === 1 ? th : undefined, t: Date.now(), b: e.data }); } };
  rec.onstop = () => holdSave(no, at, Date.now(), parts, th, id0, mime);
  rec.start(1000);
  hold.rec = rec;
  clearTimeout(hold.cut);
  hold.cut = setTimeout(() => { if (hold.on && hold.rec === rec) { rec.stop(); holdPart(st); } }, HOLD_PART * 1000);
}
// siden lukkes/genindlæses/skjules midt i en holdomgang: afslut og gem den aktuelle del nu, så højst et par sekunder går tabt
// Ved genindlæsning/lukning når en IndexedDB-skrivning af hele klippet ikke at blive færdig. Derfor gemmes hvert modtaget stykke (hvert 2. sekund)
// løbende i en lille egen database, og ved næste start samles de til et klip (holdRecover). Højst et par sekunder går tabt.
let holdDbP;
function holdChDb() {
  return holdDbP || (holdDbP = new Promise((res, rej) => {
    const r = indexedDB.open('springklip-hold', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('ch', { keyPath: 'k' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
}
async function holdChPut(rec) { try { const d = await holdChDb(); d.transaction('ch', 'readwrite').objectStore('ch').put(rec); } catch {} }
async function holdChDel(id0, no) {
  try { const d = await holdChDb(), pre = `${id0}|${no}|`; d.transaction('ch', 'readwrite').objectStore('ch').delete(IDBKeyRange.bound(pre, pre + '\uffff')); } catch {}
}
async function holdRecover(rec) {
  if (location.hash === '#mine') return; // gymnastvisning: træneren gendanner ved næste normale start
  try {
    const d = await holdChDb();
    const all = await new Promise((res, rej) => { const q = d.transaction('ch').objectStore('ch').getAll(); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    const g = new Map();
    for (const r of all) { const k = `${r.id0}|${r.no}`; (g.get(k) || g.set(k, []).get(k)).push(r); }
    for (const rs of g.values()) {
      rs.sort((a, b) => (a.k < b.k ? -1 : 1));
      const last = Math.max(...rs.map((r) => r.t));
      if (Date.now() - last < 4000) continue; // en optagelse i en anden fane skriver stadig
      const f = rs[0];
      if (await getClip(`${f.id0}-hold${f.no}`).catch(() => 0)) { holdChDel(f.id0, f.no); continue; } // allerede gemt fuldt
      await holdSave(f.no, f.at, last, rs.map((r) => r.b), (rs.find((r) => r.th) || {}).th || '', f.id0, f.mime, true);
    }
  } catch (e) { console.warn('holdRecover', e); }
}
setTimeout(holdRecover, 3000);
setTimeout(holdRecover, 12000);
function holdFlush() {
  if (hold.on) { try { if (hold.rec && hold.rec.state === 'recording') hold.rec.requestData(); } catch {} holdStop(); hold.flushed = true; }
}
addEventListener('pagehide', holdFlush);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') holdFlush();
  else if (hold.flushed) { hold.flushed = false; toast('Holdomgangen blev afsluttet og gemt, da siden blev skjult'); }
});
function holdStop() {
  if (!hold.on) return;
  hold.on = false; clearTimeout(hold.cut); clearInterval(hold.timer);
  try { if (hold.rec && hold.rec.state !== 'inactive') hold.rec.stop(); } catch {}
  hold.rec = null; holdUI();
  setTimeout(() => { if (!hold.on) holdFree(); }, 500); // lad sidste stykke blive afsluttet
}
async function holdSave(no, at, end, parts, thumb, id0 = hold.id0, mime = hold.mime, recovered = false) {
  const blob = new Blob(parts, { type: mime.split(';')[0] });
  if (blob.size < 1000) { holdChDel(id0, no); return; }
  const c = { id: `${id0}-hold${no}`, d: no === 1 ? 'Holdomgang' : `Holdomgang · del ${no}`, at, g: TEAM, dur: Math.round((end - at) / 100) / 10, thumb, blob, mime: blob.type };
  try { await putClip(c); } catch (e) { console.warn('holdomgang kunne ikke gemmes', e); toast(saveErrMsg(e)); return; }
  holdChDel(id0, no);
  refreshLists(); setRec();
  toast(recovered ? 'Holdomgang gendannet efter genindlæsning' : no === 1 && !hold.on ? 'Holdomgang gemt' : `Holdomgang del ${no} gemt`);
  cloudUpload(c);
}
function holdUI() {
  const b = $('holdBtn');
  const sec = Math.floor((Date.now() - hold.t0) / 1000);
  if (hold.on) b.textContent = `■ Stop holdomgang ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  else b.innerHTML = 'Holdomgang<small>hele holdet i ét klip</small>';
  b.classList.toggle('rec', hold.on);
  b.setAttribute('aria-pressed', hold.on);
}
$('holdBtn').onclick = () => (hold.on ? holdStop() : holdStart());

// ---------- Sammenlign to klip ----------
// To klip afspilles samtidig med fælles knapper. Det andet klip kan rykkes, så afsættet sker samtidig.
let cmpPick = null; // null = ikke i gang, ellers de valgte klip
const cmp = { a: null, b: null, off: 0, rate: 1, urls: [], raf: 0, t0: 0, t1: 0 };
const cA = $('cmpA'), cB = $('cmpB');
function pickForCompare(c, btn, rerender) {
  if (!c.blob && !c.url) { toast('Det klip kan ikke sammenlignes (det er gemt som enkeltbilleder).'); return; }
  const i = cmpPick.findIndex((x) => x.id === c.id);
  if (i >= 0) { cmpPick.splice(i, 1); btn.closest('.clip').classList.remove('sel'); return; }
  cmpPick.push(c); btn.closest('.clip').classList.add('sel');
  if (cmpPick.length === 2) { const [a, b] = cmpPick; cmpPick = null; rerender(); openCompare(a, b); }
  else toast('Vælg ét klip mere');
}
async function cmpSrc(c) { if (c.url) return remoteBlobUrl(c); const u = URL.createObjectURL(c.blob); cmp.urls.push(u); return u; }
function cmpLabel(c) { return `${plName(c)}, ${fmtTime(c.at)}`; }
async function openCompare(a, b) {
  const k = lockN;
  $('toast').hidden = true; cmp.a = a; cmp.b = b; cmp.off = 0; cmp.rate = 1;
  $('cmpAt').textContent = cmpLabel(a); $('cmpBt').textContent = cmpLabel(b);
  $('cmpSlow').textContent = 'Slowmotion';
  $('cmpBox').classList.toggle('stack', innerHeight > innerWidth);
  if (a.url || b.url) toast('Henter klip …');
  const [sa, sb2] = await Promise.all([cmpSrc(a), cmpSrc(b)]);
  if (k !== lockN || cmp.a !== a || cmp.b !== b) return;
  cA.src = sa; cB.src = sb2;
  $('cmp').hidden = false;
  await Promise.all([cA, cB].map((v) => (v.readyState >= 1 ? 0 : new Promise((r) => { v.onloadedmetadata = r; v.onerror = () => { toast('Det ene klip kunne ikke hentes'); r(); }; }))));
  if ($('cmp').hidden) return;
  toastOff('Henter klip …'); cmpRange(); cmpSeek(cmp.t0); cmpPlay(true);
}
function cmpDur(v, c) { return isFinite(v.duration) && v.duration > 0 ? v.duration : c.dur || 5; }
// fælles tid t: A viser t, B viser t + off. Tidslinjen dækker kun det stykke, hvor begge har billeder.
function cmpRange() {
  const dA = cmpDur(cA, cmp.a), dB = cmpDur(cB, cmp.b);
  cmp.t0 = Math.max(0, -cmp.off); cmp.t1 = Math.max(cmp.t0 + 0.1, Math.min(dA, dB - cmp.off));
  $('cmpOff').textContent = `${cmp.off > 0 ? '+' : ''}${cmp.off.toFixed(1).replace('.', ',')} s`;
}
function cmpSeek(t) {
  t = Math.max(cmp.t0, Math.min(cmp.t1, t));
  cA.currentTime = t; cB.currentTime = t + cmp.off;
  $('cmpScrub').value = Math.round(((t - cmp.t0) / (cmp.t1 - cmp.t0)) * 1000);
}
function cmpPlay(on) {
  cancelAnimationFrame(cmp.raf);
  if (!on) { cA.pause(); cB.pause(); $('cmpPlay').textContent = 'Afspil'; return; }
  cA.playbackRate = cB.playbackRate = cmp.rate;
  cA.play().catch(() => {}); cB.play().catch(() => {});
  $('cmpPlay').textContent = 'Pause';
  const tick = () => {
    if ($('cmp').hidden) return;
    const t = cA.currentTime;
    if (t >= cmp.t1 - 0.02 || cA.ended) { cmpSeek(cmp.t0); } // forfra igen, så man kan se det mange gange
    else {
      if (Math.abs(cB.currentTime - (t + cmp.off)) > 0.06) cB.currentTime = t + cmp.off; // hold dem i takt
      $('cmpScrub').value = Math.round(((t - cmp.t0) / (cmp.t1 - cmp.t0)) * 1000);
    }
    cmp.raf = requestAnimationFrame(tick);
  };
  cmp.raf = requestAnimationFrame(tick);
}
$('cmpPlay').onclick = () => cmpPlay(cA.paused);
$('cmpSlow').onclick = () => {
  cmp.rate = cmp.rate === 1 ? 0.4 : 1;
  $('cmpSlow').textContent = cmp.rate === 1 ? 'Slowmotion' : 'Normal fart';
  cA.playbackRate = cB.playbackRate = cmp.rate;
};
const cmpStep = (d) => { cmpPlay(false); cmpSeek(cA.currentTime + d); };
$('cmpBack').onclick = () => cmpStep(-1 / 30);
$('cmpFwd').onclick = () => cmpStep(1 / 30);
$('cmpScrub').oninput = (e) => { cmpPlay(false); cmpSeek(cmp.t0 + (+e.target.value / 1000) * (cmp.t1 - cmp.t0)); };
const cmpShift = (d) => { const t = cA.currentTime; cmp.off = Math.round((cmp.off + d) * 10) / 10; cmpRange(); cmpSeek(t); };
$('cmpOffM').onclick = () => cmpShift(-0.1);
$('cmpOffP').onclick = () => cmpShift(0.1);
$('cmpLayout').onclick = () => $('cmpBox').classList.toggle('stack');
$('cmpClose').onclick = () => {
  cmpPlay(false); $('cmp').hidden = true; cmp.a = cmp.b = null;
  cA.removeAttribute('src'); cB.removeAttribute('src'); cA.load(); cB.load();
  cmp.urls.forEach((u) => URL.revokeObjectURL(u)); cmp.urls = [];
};

// ---------- Visninger ----------
let view = 'live', trainerOk = false, mineG = null, idleT = null;
$('tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.v); };
let keepTrainer = false; // Analyse åbner selv Tildel bagefter
function show(v) {
  disarmAll();
  if (document.body.classList.contains('gymnast')) v = 'mine';
  view = v;
  if (v !== 'clips' && v !== 'setup' && v !== 'data' && trainerOk) lockTrainer(); // forlader trænerpanelet: lås det
  for (const b of $('tabs').children) { b.classList.toggle('on', b.dataset.v === v); if (b.dataset.v === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  for (const id of ['live', 'clips', 'data', 'mine', 'setup']) $(id).hidden = id !== v;
  if (v !== 'live' && feltLuk) feltLuk(); // ellers kunne panelet bruges bagefter uden trænerkode
  if (v !== 'clips') { selMode = false; selIds.clear(); }
  if (v === 'clips' && !keepTrainer) renderClips();
  keepTrainer = false;
  if (v === 'data') renderData();
  if (v === 'mine') renderMine();
  if (v === 'setup') renderSetup();
  if (v !== 'mine' && mineG) mineLogout();
  if (v !== 'setup') setupPulled = false;
}
function dayNum(ms) { const d = new Date(ms); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }
const ydayNum = () => { const d = new Date(); return dayNum(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 12).getTime()); }; // ikke 24 timer: døgnet er 23 eller 25 timer ved sommertid
function fmtDay(ms) {
  const k = dayNum(ms), n = Date.now();
  if (k === dayNum(n)) return 'I dag';
  if (k === ydayNum()) return 'I går';
  const d = new Date(ms);
  return d.toLocaleDateString('da-DK', d.getFullYear() === new Date().getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}
function fmtTime(ms) { return fmtDay(ms) + ' ' + new Date(ms).toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' }); }
const PLAY_SVG = '<svg class="play" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11"/><path d="M10 8l6 4-6 4z"/></svg>';
// Listen genopbygges ikke, mens brugeren rører, ruller eller har noget åbent: i stedet vises en pille med antal nye klip.
let lastTouch = 0, clipsIds = new Set();
['pointerdown', 'pointermove', 'touchstart', 'touchmove', 'wheel', 'scroll', 'keydown', 'input'].forEach((e) => document.addEventListener(e, () => { lastTouch = Date.now(); }, { capture: true, passive: true }));
function listBusy() {
  const v = $('clips');
  return Date.now() - lastTouch < 3000 || v.scrollTop > 8 || selMode || undoStack.length > 0 || !$('player').hidden || !$('cmp').hidden || !!cmpPick
    || document.activeElement?.tagName === 'SELECT' || !!v.querySelector('[data-sure]');
}
async function clipsNote() {
  const nw = (await listClips()).filter((c) => !clipsIds.has(c.id) && !awayIds.includes(c.id)), n = nw.length;
  if (!n || view !== 'clips' || assigning || !trainerOk) return;
  // nye klip fra en anden træning end den viste: pillen siger hvilken og skifter til den
  const other = clipsSel !== 'all' && clipsF.day != null && !nw.some((c) => dayNum(c.at) === clipsSel) ? dayNum(Math.max(...nw.map((c) => c.at))) : null;
  let p = $('newPill');
  if (!p) {
    p = document.createElement('button'); p.id = 'newPill'; p.className = 'acc';
    $('clipsWrap').prepend(p);
  }
  p.onclick = () => { if (other != null) clipsF.day = other; $('clips').scrollTop = 0; renderClips(); };
  p.textContent = `${n} ${n === 1 ? 'nyt klip' : 'nye klip'}${other != null ? ' fra ' + trainName(dayAt(other)) : ''}. Tryk for at vise`;
}
function refreshLists() {
  if (view === 'clips' && !assigning && trainerOk) { if (listBusy()) clipsNote(); else renderClips(); }
  if (view === 'mine' && mineG && Date.now() - lastTouch > 3000 && $('player').hidden) renderMine();
}
setInterval(() => { if (view === 'clips' && !assigning && trainerOk && $('newPill') && !listBusy()) renderClips(); }, 1500);

// Trænerkode
// Kodeskærmen kan stå flere steder (Klip, Opsætning, indtjekningen, over Live). Dens elementer findes derfor
// altid via dens egen beholder (wrap) og har ingen id'er, så to kodeskærme aldrig forveksles.
const TRAINER_GRACE = 5 * 60 * 1000; // låst op inden for 5 min: knapperne på Live kræver ikke koden igen
let trainerT = 0; // sidste tryk i Klip/Opsætning eller seneste rigtige kode
const PIN_RE = /^\d{6}$/;
const pinNewErr = (a, b) => (!PIN_RE.test(a) ? 'Koden skal være 6 cifre.' : a !== b ? 'De to koder er ikke ens. Skriv dem igen.' : '');
const pinLockMsg = () => `For mange forkerte forsøg. Vent ${Math.ceil(((S.pinLock || 0) - Date.now()) / 60000)} min.`;
function pinFail() { // forkert kode: efter 5 forsøg låses kodeskærmen i 5-60 min
  S.pinFails = (S.pinFails || 0) + 1;
  if (S.pinFails >= 5) S.pinLock = Date.now() + Math.min(60, 5 * 2 ** (S.pinFails - 5)) * 60000;
  save();
  return S.pinFails >= 5 ? 'Forkert kode. Koden er låst i et stykke tid.' : 'Forkert kode.';
}
const pinInput = (cls, label, isNew) => `<input class="${cls}" type="password" inputmode="numeric" pattern="[0-9]*"${isNew ? ' maxlength="6"' : ''} autocomplete="off" aria-label="${label}">`;
function pinEye(root) { // "Vis" viser/skjuler alle kodefelterne i formularen
  const b = root.querySelector('.pinEye'); if (!b) return;
  b.onclick = () => {
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', on); b.textContent = on ? 'Skjul' : 'Vis';
    root.querySelectorAll('input[inputmode=numeric]').forEach((i) => (i.type = on ? 'text' : 'password'));
  };
}
function pinScreen(wrap, title, onOk, opt = {}) {
  const first = !S.trainerHash || opt.reset;
  const q = (sel) => wrap.querySelector(sel);
  // første gang på en enhed: kun en godkendt træner (logget ind i skyen) kan oprette trænerpanelet
  if (first && !opt.reset && sb && !cloudTrainer) {
    wrap.innerHTML = `<div class="pin" style="max-width:560px"><h2>${esc(title)}</h2>
      <p class="muted">Kun for trænere. Log ind med trænerlogin for at sætte denne enhed op.</p>
      <div class="sec cloudSec" style="text-align:left"></div></div>`;
    renderCloud(q('.cloudSec'));
    return;
  }
  const locked = !first && (S.pinLock || 0) > Date.now();
  // låst efter for mange forsøg (måske en spøg): en træner kan i stedet logge ind med sit trænerlogin
  const viaLogin = locked && cloudUser;
  const alt = !first && sb ? (viaLogin
    ? '<button type="button" class="pinAlt">Log ind med trænerlogin i stedet</button>'
    : '<button type="button" class="ghost pinAlt">Glemt koden? Log ind med trænerlogin</button>') : '';
  wrap.innerHTML = `<form class="pin" novalidate${opt.reset ? ' data-keep' : ''}>
    <h2>${esc(title)}</h2>
    <p class="muted">${opt.reset ? 'Vælg en ny trænerkode på 6 cifre.' : first ? (cloudTrainer ? 'Vælg en trænerkode på 6 cifre. Den gemmes under dit trænerlogin, så den virker på alle dine enheder. Den beskytter klip, opsætning og pigernes koder.' : 'Vælg en trænerkode på 6 cifre. Den beskytter klip, opsætning og pigernes koder på denne enhed.') : 'Skriv trænerkoden (6 cifre).'}</p>
    <div class="pinRow">${pinInput('pinIn', first ? 'Ny trænerkode' : 'Trænerkode', first)}<button type="button" class="ghost pinEye" aria-pressed="false">Vis</button></div>
    ${first ? `<label>Skriv den samme kode igen</label>${pinInput('pinRep', 'Gentag trænerkoden', true)}` : ''}
    <button class="acc">${first ? 'Gem kode' : 'Åbn'}</button>
    <p class="err pinErr">${locked ? pinLockMsg() : ''}</p>
    ${alt}</form>`;
  const err = q('.pinErr');
  pinEye(wrap);
  if (q('.pinAlt')) q('.pinAlt').onclick = () => pinCloud(wrap, title, onOk, viaLogin ? 'unlock' : 'forgot');
  q('form').onsubmit = async (e) => {
    e.preventDefault();
    if (!first && (S.pinLock || 0) > Date.now()) { pinScreen(wrap, title, onOk); return; } // viser låsen og trænerlogin
    const v = q('.pinIn').value.trim();
    if (first) {
      const m = pinNewErr(v, q('.pinRep').value.trim());
      if (m) { err.textContent = m; return; }
      S.trainerHash = await sha(v); S.trainerHashAt = Date.now(); save(); pinPush();
    } else if ((await sha(v)) !== S.trainerHash) {
      err.textContent = pinFail();
      q('.pinIn').value = '';
      if (S.pinFails >= 5) pinScreen(wrap, title, onOk);
      return;
    }
    codeLock = false;
    pinOk(v, onOk);
  };
  q('.pinIn').focus();
}
async function pinOk(v, onOk) {
  S.pinFails = 0; S.pinLock = 0; save();
  trainerOk = true; trainerPin = v; trainerT = Date.now();
  await Promise.race([rosterPull().catch(() => {}), sleep(2500)]); // dårligt net må ikke holde panelet lukket
  onOk();
}
// Trænerlogin (skyen) i stedet for koden: når koden er glemt, eller når den er låst efter for mange forsøg
function pinCloud(wrap, title, onOk, mode) {
  const q = (sel) => wrap.querySelector(sel);
  wrap.innerHTML = `<form class="pin" novalidate data-keep><h2>${esc(title)}</h2>
    <p class="muted">${mode === 'forgot' ? 'Log ind med dit trænerlogin. Bagefter vælger du en ny trænerkode.' : 'Log ind med dit trænerlogin for at låse op.'}</p>
    <div class="alt">
      <input class="cEm" type="text" inputmode="email" autocomplete="username" placeholder="E-mail" aria-label="E-mail" value="${esc(cloudUser?.email || '')}">
      <input class="cPw" type="password" autocomplete="current-password" placeholder="Adgangskode" aria-label="Adgangskode">
    </div>
    <button class="acc">Log ind</button>
    <button type="button" class="ghost cBack">Tilbage til trænerkoden</button>
    <p class="err cErr"></p></form>`;
  const err = q('.cErr');
  q('.cBack').onclick = () => pinScreen(wrap, title, onOk);
  q('form').onsubmit = async (e) => {
    e.preventDefault();
    const email = q('.cEm').value.trim(), password = q('.cPw').value;
    if (!email || !password) { err.textContent = 'Skriv e-mail og adgangskode.'; return; }
    err.textContent = 'Et øjeblik …';
    let ok = false;
    try {
      const r = await sb.auth.signInWithPassword({ email, password });
      if (r.error) { err.textContent = netMsg(r.error) || 'Forkert e-mail eller adgangskode.'; return; }
      const { data: t, error: te } = await sb.from('trainers').select('user_id, pin_hash, pin_at').eq('user_id', r.data.user.id).maybeSingle();
      if (te) { err.textContent = netMsg(te) || 'Kunne ikke tjekke trænerkontoen. Prøv igen.'; return; }
      ok = !!t;
      if (ok) { cloudUser = r.data.user; cloudTrainer = true; if (mode !== 'forgot') pinFromCloud(t); }
    } catch { err.textContent = 'Ingen forbindelse til skyen. Tjek internettet, og prøv igen.'; return; }
    if (!ok) { err.textContent = 'Kontoen er ikke godkendt som træner.'; return; }
    S.pinFails = 0; S.pinLock = 0; save();
    if (mode === 'forgot') pinScreen(wrap, title, onOk, { reset: true }); // den gamle kode virker, indtil den nye er gemt
    else pinOk(null, onOk);
  };
  q('.cEm').value ? q('.cPw').focus() : q('.cEm').focus();
}
// Lås trænerpanelet. hard (knappen "Lås"): også knapperne på Live kræver koden igen med det samme.
function lockTrainer(hard) {
  const was = trainerOk;
  trainerOk = false; trainerPin = null; tjClear(); asTok++; lockN++; assigning = false;
  cmpPick = null; selMode = false; selIds.clear(); // et halvt valg må ikke følge med ind i Mine spring
  if (hard) trainerT = 0;
  $('clipsWrap').innerHTML = ''; $('setupWrap').innerHTML = ''; $('dataWrap').innerHTML = ''; // intet fra panelet ligger tilbage i siden
  if (was && plCoach && !$('player').hidden) $('plClose').click(); // trænerens afspiller (Tegn, bladre i alle klip) lukkes også
  if (was && !$('cmp').hidden && view !== 'mine') $('cmpClose').click();
  if (was && (view === 'clips' || view === 'setup' || view === 'data')) show(view);
}
// Klip fra, Indstil felter og Slet opstilling på Live kræver trænerkoden (hvis der er sat en).
function trainerGate(fn) {
  if (!S.trainerHash || trainerOk || Date.now() - trainerT < TRAINER_GRACE) { fn(); return; }
  $('gate').hidden = false; document.body.classList.remove('calm');
  pinScreen($('gateWrap'), 'Kun for trænere', () => { trainerOk = false; trainerPin = null; if ($('gate').hidden) return; gateClose(); fn(); }); // kun Live-knapperne (trainerT), ikke Klip/Opsætning
}
function gateClose() { $('gate').hidden = true; $('gateWrap').innerHTML = ''; wake(); }
$('gateNo').onclick = () => { trainerOk = false; trainerPin = null; trainerT = 0; gateClose(); }; // også hvis koden er godkendt, men svaret fra skyen mangler

// Trænerens liste: klip på denne enhed + klip i skyen (fx optaget på en anden enhed).
let remoteCache = new Map();
const thumbMem = new Map(); // klip-id → miniature (fra cachen eller hentet én gang)
let thumbsLoaded = false;
// Et kald til skyen må højst tage ms: på hallens net kan det ellers hænge i minutter uden at fejle
async function lim(q, ms = 8000) {
  const ac = new AbortController(); let to;
  try { return await Promise.race([q.abortSignal ? q.abortSignal(ac.signal) : q, new Promise((res) => { to = setTimeout(() => { ac.abort(); res({ data: null, error: { name: 'TimeoutError', message: 'intet svar' } }); }, ms); })]); }
  catch (e) { return { data: null, error: e }; }
  finally { clearTimeout(to); }
}
async function thumbsFor(ids) {
  if (!thumbsLoaded) { thumbsLoaded = true; const all = await kcTx('t', 'readonly', (st) => st.getAll()); if (Array.isArray(all)) all.forEach((e) => thumbMem.set(e.id, e.thumb)); }
  const miss = ids.filter((id) => !thumbMem.has(id));
  for (let i = 0; i < miss.length; i += 40) {
    const part = miss.slice(i, i + 40);
    const { data, error } = await lim(sb.from('clips').select('id, thumb').in('id', part));
    if (error || !data) return;
    data.forEach((r) => thumbMem.set(r.id, r.thumb || ''));
    kcTx('t', 'readwrite', (st) => data.forEach((r) => st.put({ id: r.id, thumb: r.thumb || '' })));
  }
}
async function allClips() {
  const local = await listClips();
  if (!cloudTrainer) return local;
  // uden miniaturer (ca. 32 kB pr. klip): listen hentes mange gange i løbet af en træning. Miniaturer hentes kun for klip, vi ikke har set.
  let { data, error } = await lim(sb.from('clips').select('id, g, at, dur, path, d, tag').order('at', { ascending: false }).limit(500)); // forslag fra bånd bliver på enheden, til de er godkendt
  // mangler kolonnen tag i skyen (ikke migreret endnu), hentes som før uden
  if (error && !netMsg(error)) ({ data, error } = await lim(sb.from('clips').select('id, g, at, dur, path, d').order('at', { ascending: false }).limit(500)));
  if (error) return local;
  const localIds = new Set(local.map((c) => c.id));
  await thumbsFor((data || []).filter((r) => !localIds.has(r.id)).map((r) => r.id));
  remoteCache = new Map(); const nq = lsGet(NQ);
  const byId = new Map(local.map((c) => [c.id, c]));
  const out = local.slice();
  for (const r of data || []) {
    if (nq[r.id] && isFinite(nq[r.id].g) && nqOwn(nq[r.id]).includes(r.g)) r.g = nq[r.id].g;
    const m = { id: r.id, g: r.g, at: Date.parse(r.at), dur: r.dur, path: r.path, thumb: thumbMem.get(r.id) || '', d: r.d, tag: r.tag ?? null, ...(r.sg ? { sg: r.sg, sgn: r.sgn } : {}), cloud: true, remote: true };
    remoteCache.set(r.id, m);
    const l = byId.get(r.id);
    if (!l) out.push(m);
    else { l.cloud = true; if (l.g !== r.g) l.g = r.g; if (l.tag == null && r.tag != null) l.tag = r.tag; } // skyen vinder, hvis det er rettet på en anden enhed
  }
  // Sendt til skyen, men væk derfra igen: slettet på en anden enhed. Slettes ikke af sig selv her, men holdes for sig (away).
  // Et tomt svar tror vi ikke på, ældre klip end listen kender vi ikke, og skyen rydder selv op efter CLOUD_KEEP dage.
  if (data?.length) {
    const since = Math.max(Date.now() - (CLOUD_KEEP - 0.5) * 864e5, data.length >= 500 ? Date.parse(data[data.length - 1].at) : 0);
    for (const l of local) if (l.cloud && !remoteCache.has(l.id) && l.at > since) l.away = true;
  }
  return out.sort((a, b) => b.at - a.at);
}
async function getAny(id) {
  const c = await getClip(id);
  if (c) { const r = remoteCache.get(id); if (r) c.g = r.g; return c; } // navnet kan være rettet på en anden enhed
  const m = remoteCache.get(id);
  if (!m || !sb) return null;
  const mem = blobC.get(id);
  if (mem) return { ...m, url: mem.obj };
  const hit = urlGet(id);
  if (hit) return { ...m, url: hit };
  const { data } = await sb.storage.from('clips').createSignedUrl(m.path, 3600);
  return { ...m, url: data?.signedUrl ? urlPut(id, data.signedUrl, Date.now() + 3600 * 1000) : null };
}
// Slettes først i skyen, så på enheden: "Slettet" må kun stå der, når det passer. Kaster en fejl, hvis skyen ikke kan nås.
async function cloudDel(id, path) {
  if (path) { const r = await sb.storage.from('clips').remove([path]); if (r?.error) throw r.error; }
  const d = await sb.from('clips').delete().eq('id', id); if (d?.error) throw d.error;
}
async function delAny(id) {
  const c = await getClip(id), m = remoteCache.get(id), q = delQ()[id];
  if (c?.cloud || m || q?.path) {
    if (!cloudTrainer) throw new Error('ikke logget ind i skyen');
    await cloudDel(id, c?.path || m?.path || q?.path);
    remoteCache.delete(id);
  }
  if (c) await delClip(id);
  kcDel(id); const mem = blobC.get(id); if (mem) { URL.revokeObjectURL(mem.obj); blobC.delete(id); }
}
// Sletninger, der venter (Fortryd-tiden, eller siden blev lukket midt i det), huskes og gøres færdige ved næste start.
const lsGet = (k) => { try { const o = JSON.parse(localStorage.getItem(k) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } };
const lsPut = (k, o) => { try { if (Object.keys(o).length) localStorage.setItem(k, JSON.stringify(o)); else localStorage.removeItem(k); } catch {} };
const DQ = 'springklip.slettes', NQ = 'springklip.navne';
const delQ = () => lsGet(DQ);
function delQAdd(ids, path) { const q = delQ(); ids.forEach((id) => { q[id] = { t: Date.now(), path: path || remoteCache.get(id)?.path || '' }; }); lsPut(DQ, q); }
function delQRm(ids) { const q = delQ(); ids.forEach((id) => delete q[id]); lsPut(DQ, q); }
const delRes = new Set(); let delResBusy = false;
async function delResume() {
  if (delResBusy) return; delResBusy = true;
  try {
    const q = delQ();
    for (const id of [...delRes]) if (!q[id]) { delRes.delete(id); delPend.delete(id); } // fortrudt i en anden fane
    for (const [id, e] of Object.entries(q)) {
      if (!e || delDone.has(id) || undoStack.some((o) => o.ids?.includes(id))) continue;
      if (!delPend.has(id)) { delPend.add(id); delRes.add(id); }
      if (!delRes.has(id) || !(Date.now() - e.t > UNDO_MS + 4000)) continue;
      try { await delAny(id); delDone.add(id); juDel(id); delQRm([id]); delRes.delete(id); delPend.delete(id); } catch { /* prøves igen */ }
    }
  } finally { delResBusy = false; }
}

// Slet med Fortryd: et tryk skjuler klippet med det samme overalt, og en bjælke med "Fortryd" står i UNDO_MS.
// Først når tiden er gået, slettes klippet for alvor (lokalt og i skyen via delAny). Forlades appen (skjult),
// slettes det, der venter. Bjælken viser den seneste handling; Fortryd igen fortryder den før.
const UNDO_MS = 8000;
let awayIds = []; // klip på denne enhed, der er slettet i skyen fra en anden enhed
const liveClips = async () => { const l = (await allClips()).filter((c) => !delPend.has(c.id) && !delDone.has(c.id)); awayIds = l.filter((c) => c.away).map((c) => c.id); return l.filter((c) => !c.away); }; // uden slettede (også dem, der kan fortrydes)
const delPend = new Set(), delDone = new Set(); // venter på sletning / slettet i denne session
let undoStack = []; // [{label, t0, timer, commit(), undo()}]
function pushUndo(o) {
  o.t0 = Date.now(); o.timer = setTimeout(() => undoCommit(o), UNDO_MS);
  undoStack.push(o); undoBar(); return o;
}
async function undoCommit(o) {
  if (!undoStack.includes(o)) return;
  clearTimeout(o.timer); undoStack = undoStack.filter((x) => x !== o); undoBar();
  try { await o.commit?.(); } catch (e) { console.warn('kunne ikke gennemføre', e); }
}
function undoEntry(o) { // false: allerede gennemført (for sent at fortryde)
  if (!o || !undoStack.includes(o)) return false;
  clearTimeout(o.timer); undoStack = undoStack.filter((x) => x !== o); undoBar();
  o.undo?.(); return true;
}
function undoBar() {
  const b = $('undoBar'), o = undoStack[undoStack.length - 1];
  b.hidden = !o;
  if (assigning) asUndoLbl();
  if (!o) return;
  $('undoTxt').textContent = o.label;
  const i = $('undoT'), left = Math.max(0, UNDO_MS - (Date.now() - o.t0));
  i.style.animation = 'none'; void i.offsetWidth; i.style.animation = `undoT ${left}ms linear forwards`;
  undoPos();
}
// bjælken må ikke dække det, man trykker på: i afspilleren over betjeningen, i Tildel nederst i videoen, ved massevalg over valgbjælken
function undoPos() {
  const b = $('undoBar'); if (b.hidden) return;
  let el = null;
  if (!$('player').hidden) el = [...$('player').querySelectorAll('.ctl')].find((x) => x.offsetParent);
  else if (!$('cmp').hidden) el = $('cmp').querySelector('.ctl');
  else if (view === 'clips' && $('asV')) el = document.querySelector('.asVid');
  else if (view === 'clips' && $('selBar')) el = $('selBar');
  if (!el) { b.style.bottom = b.style.left = b.style.maxWidth = ''; return; }
  const r = el.getBoundingClientRect(), inVid = el.classList.contains('asVid');
  b.style.bottom = `${Math.max(8, Math.round(innerHeight - (inVid ? r.bottom - 4 : r.top) + 8))}px`;
  // i Tildel: hold bjælken inden for videoen (i landskab ligger navneknapperne lige ved siden af)
  b.style.left = inVid ? `${Math.round(r.left + r.width / 2)}px` : '';
  b.style.maxWidth = inVid ? `${Math.round(r.width - 16)}px` : '';
}
$('clips').addEventListener('scroll', undoPos, { passive: true });
addEventListener('resize', undoPos);
$('undoBtn').onclick = () => undoEntry(undoStack[undoStack.length - 1]);
document.addEventListener('visibilitychange', () => { if (document.hidden) [...undoStack].forEach(undoCommit); });
// clips: klip-objekter (mindst id). onUndo kaldes, hvis sletningen fortrydes.
function softDel(clips, onUndo) {
  const ids = clips.map((c) => c.id).filter((id) => id && !delPend.has(id) && !delDone.has(id));
  if (!ids.length) return null;
  ids.forEach((id) => delPend.add(id)); delQAdd(ids);
  const n = ids.length;
  const o = pushUndo({
    ids, label: n === 1 ? 'Klippet er slettet' : `${n} klip er slettet`,
    commit: async () => {
      let bad = 0;
      for (const id of ids) {
        try { await delAny(id); delDone.add(id); juDel(id); } catch (e) { bad++; console.warn('kunne ikke slette', e); }
        delQRm([id]);
        delPend.delete(id);
      }
      if (bad) toast(`${bad === 1 ? 'Et klip er ikke slettet' : `${bad} klip er ikke slettet`}: skyen kan ikke nås. Prøv igen, når der er net.`);
      clipMarks(); setRec();
    },
    undo: () => { ids.forEach((id) => delPend.delete(id)); delQRm(ids); clipMarks(); if (!$('player').hidden) plNavUpd(); onUndo?.(ids); },
  });
  clipMarks();
  return o;
}
// kort i Klip-listen: slettede bliver stående som "Slettet" (med Fortryd), så listen ikke hopper
function clipMarks() {
  ovUpd();
  document.querySelectorAll('#clipsWrap .clip[data-id]').forEach((el) => {
    const id = el.dataset.id, pend = delPend.has(id), gone = pend || delDone.has(id);
    el.classList.toggle('gone', gone);
    let ov = el.querySelector('.goneOv');
    if (gone && !ov) { ov = document.createElement('div'); ov.className = 'goneOv'; el.append(ov); }
    if (!gone && ov) ov.remove();
    if (gone && ov.dataset.p !== String(pend)) {
      ov.dataset.p = String(pend);
      ov.innerHTML = `<b>Slettet</b>${pend ? '<button class="acc">Fortryd</button>' : ''}`;
      if (pend) ov.querySelector('button').onclick = () => undoEntry(undoStack.find((o) => o.ids && o.ids.includes(id)));
    }
  });
}
// kort i Klip-listen opdateres på stedet, når navnet ændres (ingen genopbygning, ingen hop)
// springtype i rækken: trænerens valg, ellers appens forslag
const typCell = (c) => {
  const x = jumps[c.id] && !jumps[c.id].x ? jumps[c.id] : {}, tag = !c.g && c.tag ? `<span class="tag">Skilt ${esc(String(c.tag))}</span> ` : '';
  if (c.g === TEAM) return 'Hele holdet';
  return tag + (x.t ? esc(x.t) : x.n ? `<i>Forslag: ${bidTxt(x)}</i>` : !c.g && x.e === 2 ? '<mark>Skal tjekkes</mark>' : '<i>Ingen springtype</i>');
};
function cardJump(c) { // type eller landing er ændret i afspilleren
  const el = document.querySelector(`#clipsWrap .clip[data-id="${CSS.escape(c.id)}"]`); if (!el) return;
  el.querySelector('.typ').innerHTML = typCell(c); el.querySelector('.lan').textContent = LAND[jumps[c.id]?.l] || '';
}
function cardUpd(id, g) {
  const el = document.querySelector(`#clipsWrap .clip[data-id="${CSS.escape(id)}"]`);
  if (!el) return;
  el.classList.toggle('unk', !g); if (g) el.querySelector('.sugOk')?.remove();
  const who = el.querySelector('.who'); if (who) { who.classList.toggle('unk', !g); who.textContent = g ? gName(g) : 'Ukendt'; }
  const s = el.querySelector('select[data-g]'); if (s) s.value = String(g || 0);
  const c = clipPool.find((x) => x.id === id); if (c) c.g = g;
  const ab = $('assignBtn'); if (ab) { const l = clipPool.filter((x) => !x.g && !delPend.has(x.id) && !delDone.has(x.id) && (clipsSel === 'all' || dayNum(x.at) === clipsSel)).length; ab.disabled = !l; ab.textContent = ab.textContent.replace(/\(\d+\)$/, `(${l})`); }
  ovUpd();
}
const gOpts = (sel) => `<option value="0"${!sel ? ' selected' : ''}>Ukendt</option><option value="${TEAM}"${sel === TEAM ? ' selected' : ''}>Holdet (alle kan se)</option>` + S.roster.map((g) => `<option value="${g.n}"${g.n === sel ? ' selected' : ''}>${esc(gName(g.n))}</option>`).join('');

// Træninger = de lokale datoer (dayNum), der har klip. day: null = seneste træning, 'all' = alle, ellers et dayNum.
const clipsF = { g: 'all', day: null }; // filter huskes, mens appen er åben
let clipsSel = 'all'; // den træning, Klip-listen sidst viste (til pillen med nye klip)
const TR_WD = ['søn', 'man', 'tir', 'ons', 'tor', 'fre', 'lør'], TR_MO = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
function dayAt(k) { return new Date(Math.floor(k / 10000), Math.floor(k / 100) % 100 - 1, k % 100, 12).getTime(); }
// "I dag", "I går", "tor 20. nov" (cap: stort begyndelsesbogstav; abs: altid ugedag og dato)
function trainName(ms, cap, abs) {
  const k = dayNum(ms), n = Date.now();
  if (!abs && k === dayNum(n)) return 'I dag';
  if (!abs && k === ydayNum()) return 'I går';
  const d = new Date(ms), t = `${TR_WD[d.getDay()]} ${d.getDate()}. ${TR_MO[d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''}`;
  return cap ? t[0].toUpperCase() + t.slice(1) : t;
}
function trainHead(ms) { const r = trainName(ms, true); return /^I (dag|går)$/.test(r) ? `${r}, ${trainName(ms, false, true)}` : r; }
function trainList(list) { // [{k, at, n, u}] nyeste først
  const m = new Map();
  for (const c of list) { const k = dayNum(c.at); const t = m.get(k) || { k, at: dayAt(k), n: 0, u: 0 }; t.n++; if (!c.g) t.u++; m.set(k, t); }
  return [...m.values()].sort((a, b) => b.k - a.k);
}
function trainSel(trains) {
  if (clipsF.day === 'all') return 'all';
  if (trains.some((t) => t.k === clipsF.day)) return clipsF.day;
  return trains.length ? trains[0].k : 'all';
}
const clockOf = (ms) => new Date(ms).toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' });
// "Skal tjekkes" viser alle træninger; bagefter vendes tilbage til den træning og gymnast, der var valgt
function susOn() { clipsF.f = null; clipsF.back = { day: clipsF.day, g: clipsF.g }; clipsF.sus = true; clipsF.day = 'all'; clipsF.g = 'all'; $('clipsWrap').dataset.unk = '0'; selMode = true; selIds.clear(); }
function susOff() { clipsF.sus = false; clipsF.flow = false; if (clipsF.back) { clipsF.day = clipsF.back.day; clipsF.g = clipsF.back.g; clipsF.back = null; } }
// Ryd op: først "er det spring?", så navn, springtype og landing. Kan forlades når som helst; intet slettes af sig selv
function tidyGo(day) {
  cmpPick = null; clipsF.f = null; clipsF.day = day;
  if (clipPool.some((c) => !c.g && jumps[c.id] && !jumps[c.id].x && daSus(jumps[c.id]) && !delPend.has(c.id) && !delDone.has(c.id))) { susOn(); clipsF.flow = true; renderClips(); } else { selMode = false; selIds.clear(); renderAssign(0); }
}
let selMode = false; const selIds = new Set(); // massevalg i Klip-listen
async function renderClips() {
  assigning = false; asQ = null;
  if (asUrl) { const u = asUrl; asUrl = null; setTimeout(() => URL.revokeObjectURL(u), 1000); } // først når Tildel-videoen er væk (ellers konsolfejl)
  const w = $('clipsWrap');
  if (!trainerOk) return pinScreen(w, 'Klip', renderClips);
  if (!w.firstChild) w.innerHTML = '<p class="muted">Henter klip …</p>'; // sæt ikke indholdet igen: så mister knapperne (også Lås) deres funktion, mens der hentes
  const list = await liveClips();
  if (!trainerOk || view !== 'clips' || assigning) return; // låst eller forladt, mens listen blev hentet
  clipPool = list; clipsIds = new Set(list.map((c) => c.id));
  const onlyUnk = w.dataset.unk === '1';
  const trains = trainList(list), sel = trainSel(trains), selT = trains.find((t) => t.k === sel);
  clipsSel = sel;
  const unkAll = list.filter((c) => !c.g).length, unkN = selT ? selT.u : unkAll;
  const susOf = (c) => { const x = jumps[c.id]; return !!x && !x.x && !c.g && daSus(x); }, susN = list.filter(susOf).length;
  if (clipsF.sus && !susN) clipsF.sus = false;
  const F = clipsF.f, fOf = (c) => { const x = jumps[c.id] && !jumps[c.id].x ? jumps[c.id] : {}; return (F.d === 'all' || (c.d || '') === F.d) && c.at >= F.from && c.g !== TEAM && (F.k === 'n' ? (x.n || 0) === F.v && !susOf(c) : x[F.k] === F.v); };
  const shown = list.filter((c) => (!F || fOf(c)) && (!clipsF.sus || susOf(c)) && (!onlyUnk || !c.g) && (clipsF.g === 'all' || c.g === +clipsF.g)
    && (sel === 'all' || dayNum(c.at) === sel));
  plList = shown;
  for (const id of [...selIds]) if (!shown.some((c) => c.id === id)) selIds.delete(id);
  const fopts = `<option value="all"${clipsF.g === 'all' ? ' selected' : ''}>Alle gymnaster</option><option value="0"${clipsF.g === '0' ? ' selected' : ''}>Ukendt</option><option value="${TEAM}"${clipsF.g === String(TEAM) ? ' selected' : ''}>Holdet</option>`
    + S.roster.map((g) => `<option value="${g.n}"${clipsF.g === String(g.n) ? ' selected' : ''}>${esc(gName(g.n))}</option>`).join('');
  const groups = [];
  for (const c of shown) { const k = dayNum(c.at); const last = groups[groups.length - 1]; if (last && last.k === k) last.l.push(c); else groups.push({ k, at: c.at, l: [c] }); }
  const chip = (k, name, n, u) => `<button data-day="${k}" aria-pressed="${sel === k}"><b>${esc(name)}</b><span>${n} klip${u ? `, <em>${u} ${u === 1 ? 'ukendt' : 'ukendte'}</em>` : ''}</span></button>`;
  const card = (c) => `
      <div class="clip${c.g ? '' : ' unk'}${selMode && selIds.has(c.id) ? ' sel' : ''}" data-id="${esc(c.id)}">
        <button class="thumb" data-play="${esc(c.id)}"${thumbCss(c.thumb)} aria-label="${selMode && !clipsF.sus ? 'Vælg' : 'Afspil'} ${esc(c.g ? gName(c.g) : 'ukendt')}, kl. ${esc(clockOf(c.at))}">${selMode && !clipsF.sus ? '<i class="chk" aria-hidden="true"></i>' : PLAY_SVG}<span>${num(c.dur)} s</span></button>${selMode && clipsF.sus ? `<button class="pick" data-pick="${esc(c.id)}" aria-label="Vælg klippet"><i class="chk" aria-hidden="true"></i></button>` : ''}
        <div class="meta"><div class="who${c.g ? '' : ' unk'}">${esc(c.g ? gName(c.g) : 'Ukendt')}${!c.g && c.tag ? ` <small>Skilt ${esc(String(c.tag))}</small>` : ''}</div>
          ${sugShow(c) ? `<button class="sugOk" data-sugok="${esc(c.id)}"><span>Foreslået: ${esc(ciName(sugShow(c)))}</span><b>Godkend</b></button>` : ''}
          <select data-g="${esc(c.id)}" aria-label="Gymnast, kl. ${esc(clockOf(c.at))}">${gOpts(c.g)}</select>
          <span class="kl"><b>${esc(clockOf(c.at))}</b>${c.d ? ` ${esc(c.d)}` : ''}</span><span class="typ">${typCell(c)}</span><span class="lan">${LAND[jumps[c.id]?.l] || ''}</span>
          ${clipsF.sus ? `<button class="bad ghost" data-del="${esc(c.id)}">Slet</button>` : ''}</div></div>`;
  const unsent = list.filter((c) => !c.cloud).length;
  const sl = $('trains') ? $('trains').scrollLeft : null; // bevar den vandrette rulning ved genopbygning
  const todoN = selT ? selT.u : unkAll, sugL = shown.filter((c) => sugShow(c) && !delPend.has(c.id) && !delDone.has(c.id));
  w.innerHTML = `<div class="row rowT"><h2>Klip</h2><button id="lockBtn" class="ghost">Lås</button><i class="br"></i>
      <button id="tidyBtn" class="acc"${list.length ? '' : ' hidden'}${todoN || susN ? '' : ' disabled'}>Ryd op${todoN || susN ? ` (${Math.max(todoN, susN)})` : ''}</button>
      ${sugL.length ? `<button id="sugAll">Godkend ${sugL.length} forslag</button>` : ''}
      <button id="selBtn" class="${selMode && !clipsF.sus ? 'on' : ''}"${list.length ? '' : ' hidden'}${shown.length ? '' : ' disabled'}>Vælg flere</button>
      <button id="clMore" class="ghost"${list.length ? '' : ' hidden'} aria-expanded="${!!clipsF.more}">Mere</button></div>
    <div class="row" id="clMoreRow"${list.length && (clipsF.more || cmpPick || clipsF.ov) ? '' : ' hidden'}>
      <button id="assignBtn"${unkN ? '' : ' disabled'}>Sæt navne${selT ? ' fra ' + esc(trainName(selT.at)) : ''} (${unkN})</button>
      <button id="unkBtn" class="${onlyUnk ? 'on' : ''}">Kun ukendte</button>
      ${susN ? `<button id="susBtn" class="${clipsF.sus ? 'on' : ''}" aria-pressed="${!!clipsF.sus}">Skal tjekkes (${susN})</button>` : ''}
      <button id="cmpBtn" class="${cmpPick ? 'on' : ''}">${cmpPick ? 'Vælg 2 klip …' : 'Sammenlign'}</button>
      <button id="ovBtn" class="${clipsF.ov ? 'on' : ''}" aria-pressed="${!!clipsF.ov}"${selT ? '' : ' disabled'}>Overblik</button></div>
    ${list.length ? `<div class="trains" id="trains" role="group" aria-label="Træning">${chip('all', 'Alle', list.length, unkAll)}${trains.map((t) => chip(t.k, trainName(t.at, true), t.n, t.u)).join('')}</div>` : ''}
    ${awayIds.length ? `<div class="row"><p class="muted" style="flex:1 1 260px">${awayIds.length} klip er slettet på en anden enhed, men ligger stadig på denne.</p><button id="awayDel" class="bad">Slet dem også her</button></div>` : ''}
    ${F ? `<div class="row fRow"><button id="fClr" class="on">Viser kun: ${esc(F.l)} ✕</button><button id="fBack">Tilbage til Analyse</button></div>` : ''}
    <div id="ovBox"></div>
    <div class="row filt"${list.length ? '' : ' hidden'}><select id="fG" aria-label="Vis gymnast">${fopts}</select><select id="fN" aria-label="Vis antal saltoer"><option value="">Alle spring</option>${[1, 2, 3].map((k) => `<option value="${k}"${F?.k === 'n' && F.v === k ? ' selected' : ''}>${nTxt(k)}</option>`).join('')}<option value="0"${F?.k === 'n' && F.v === 0 ? ' selected' : ''}>Ikke talt</option></select>
      ${clipsF.g !== 'all' || onlyUnk || F ? `<span class="muted">${shown.length} af ${selT ? selT.n : list.length} klip</span>` : ''}</div>
    <p class="muted"><span class="arTxt" role="status"></span> ${clipsF.sus ? `<b style="color:var(--ink)">${clipsF.flow ? 'Trin 1 af 2: Er det spring? ' : ''}Appen fandt ikke et spring i disse klip. Se dem, før du sletter: der kan være rigtige spring imellem.</b> ` : ''}${cloudTrainer ? (unsent ? `${unsent} klip er ikke sendt til skyen endnu.` : '') : 'Viser kun klip fra denne enhed. Log ind i skyen under Opsætning for at se resten.'}${selMode ? ` <b style="color:var(--ink)">${clipsF.sus ? 'Tryk på billedet for at se klippet, og på cirklen for at vælge det.' : 'Tryk på klippene for at vælge dem.'}</b>` : ''}</p>
    ${shown.length ? groups.map((g) => `<h3 class="dayh">${esc(trainHead(g.at))}</h3><div class="grid${selMode && !clipsF.sus ? ' picking' : ''}"><div class="colh" aria-hidden="true"><span></span><span>Gymnast</span><span>Tid</span><span>Springtype</span><span>Landing</span></div>${g.l.map(card).join('')}</div>`).join('')
      : `<div class="empty">${onlyUnk ? `Ingen ukendte klip${selT ? ' fra ' + esc(trainName(selT.at)) : ''}.` : F ? 'Ingen videoer at vise. De slettes efter ' + S.keepDays + ' dage, men tallene bliver i Analyse.' : list.length ? 'Ingen klip passer til filteret.' : 'Ingen klip endnu. Start kameraet under Live, så kommer springene her af sig selv.'}${list.length ? '' : '<br><button id="goLive" class="acc">Åbn Live</button>'}</div>`}
    ${selMode ? `<div class="selBar" id="selBar"><b id="selN"></b><button id="selAll">Vælg alle ${shown.length}</button>
      <select id="selG" aria-label="Sæt navn på de valgte"><option value="">Sæt navn …</option>${gOpts(-99).replace(' selected', '')}</select>
      <button id="selDel" class="bad">Slet</button><button id="selEnd" class="acc">${clipsF.sus && clipsF.flow ? 'Videre til navne' : 'Færdig'}</button></div>` : ''}`;
  const tr = $('trains');
  if (tr) {
    if (sl != null) tr.scrollLeft = sl;
    else { const b = tr.querySelector('[aria-pressed=true]'); if (b && b.offsetLeft + b.offsetWidth > tr.clientWidth) tr.scrollLeft = b.offsetLeft - 16; }
    tr.onclick = (e) => { const b = e.target.closest('[data-day]'); if (!b) return; clipsF.day = b.dataset.day === 'all' ? 'all' : +b.dataset.day; $('clips').scrollTop = 0; renderClips(); };
  }
  $('unkBtn').onclick = () => { w.dataset.unk = onlyUnk ? '0' : '1'; renderClips(); };
  $('fN').onchange = (e) => { const v = e.target.value; clipsF.f = v === '' ? null : { k: 'n', v: +v, l: +v ? nTxt(+v) : 'Ikke talt', d: 'all', from: 0 }; clipsF.sus = false; if (selMode) { selMode = false; selIds.clear(); } renderClips(); };
  $('clMore').onclick = () => { clipsF.more = $('clMoreRow').hidden; $('clMoreRow').hidden = !clipsF.more; $('clMore').setAttribute('aria-expanded', clipsF.more); };
  $('tidyBtn').onclick = () => tidyGo(sel);
  $('fG').onchange = (e) => { clipsF.g = e.target.value; renderClips(); };
  if ($('assignBtn')) $('assignBtn').onclick = () => { selMode = false; selIds.clear(); clipsF.day = sel; renderAssign(0); };
  if ($('fClr')) { $('fClr').onclick = () => { clipsF.f = null; renderClips(); }; $('fBack').onclick = () => { clipsF.f = null; show('data'); }; }
  if ($('susBtn')) $('susBtn').onclick = () => { clipsF.f = null; if (clipsF.sus) { susOff(); selMode = false; selIds.clear(); } else susOn(); renderClips(); };
  arRun(); arShow();
  $('ovBtn').onclick = () => { clipsF.ov = !clipsF.ov; renderClips(); };
  $('ovBox').onclick = (e) => { const b = e.target.closest('[data-ovg]'); if (b) { clipsF.g = b.dataset.ovg; renderClips().then(() => $('fG')?.scrollIntoView({ block: 'start' })); } };
  $('lockBtn').onclick = () => lockTrainer(true);
  if ($('goLive')) $('goLive').onclick = () => show('live');
  if ($('awayDel')) $('awayDel').onclick = (e) => { if (!confirm2(e.target, `Tryk igen: slet ${awayIds.length} klip`)) return; const l = awayIds.map((id) => ({ id })); if (softDel(l, () => renderClips())) e.target.closest('.row').remove(); };
  if ($('sugAll')) $('sugAll').onclick = async (e) => { if (confirm2(e.currentTarget, `Tryk igen: godkend ${sugL.length}`)) { await sugAccept(sugL); renderClips(); } };
  w.querySelectorAll('[data-sugok]').forEach((b) => (b.onclick = async () => { const c = clipPool.find((x) => x.id === b.dataset.sugok); if (c && await sugAccept([c])) b.remove(); }));
  $('cmpBtn').onclick = () => { cmpPick = cmpPick ? null : []; selMode = false; selIds.clear(); renderClips(); };
  $('selBtn').onclick = () => { if (clipsF.sus) { susOff(); selMode = false; } selMode = !selMode; selIds.clear(); cmpPick = null; renderClips(); };
  w.querySelectorAll('[data-play]').forEach((b) => {
    if (cmpPick && cmpPick.some((x) => x.id === b.dataset.play)) b.closest('.clip').classList.add('sel');
    b.onclick = async () => {
      const id = b.dataset.play;
      if (delPend.has(id) || delDone.has(id)) return;
      if (selMode && !clipsF.sus) { if (selIds.has(id)) selIds.delete(id); else selIds.add(id); b.closest('.clip').classList.toggle('sel', selIds.has(id)); selUpd(); return; }
      const c = await getAny(id);
      if (!c || !trainerOk || view !== 'clips') return;
      if (cmpPick) return pickForCompare(c, b, renderClips);
      plList = shown;
      openClip(c, { coach: true });
    };
  });
  w.querySelectorAll('[data-pick]').forEach((b) => (b.onclick = () => { const id = b.dataset.pick; if (delPend.has(id) || delDone.has(id)) return; if (selIds.has(id)) selIds.delete(id); else selIds.add(id); b.closest('.clip').classList.toggle('sel', selIds.has(id)); selUpd(); }));
  w.querySelectorAll('[data-g]').forEach((s) => (s.onchange = async () => {
    const g = +s.value;
    if (await setClipG(s.dataset.g, g)) cardUpd(s.dataset.g, g);
  }));
  // ét tryk sletter: kortet bliver stående som "Slettet" med Fortryd, og bjælken nederst kan fortryde i 8 sekunder
  w.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => softDel([{ id: b.dataset.del }])));
  clipMarks();
  if (!selMode) return;
  const selShown = () => shown.filter((c) => selIds.has(c.id) && !delPend.has(c.id) && !delDone.has(c.id));
  function selUpd() {
    const n = selShown().length;
    $('selN').textContent = n ? `${n} valgt` : 'Ingen valgt';
    $('selDel').textContent = n ? `Slet ${n}` : 'Slet'; $('selDel').disabled = !n; $('selG').disabled = !n;
    const all = shown.filter((c) => !delPend.has(c.id) && !delDone.has(c.id));
    $('selAll').textContent = n && n === all.length ? 'Fravælg alle' : `Vælg alle ${all.length}`;
  }
  selUpd();
  $('selAll').onclick = () => {
    const all = shown.filter((c) => !delPend.has(c.id) && !delDone.has(c.id));
    const on = selShown().length !== all.length;
    selIds.clear(); if (on) all.forEach((c) => selIds.add(c.id));
    w.querySelectorAll('.clip[data-id]').forEach((el) => el.classList.toggle('sel', selIds.has(el.dataset.id)));
    selUpd();
  };
  $('selEnd').onclick = () => { const flow = clipsF.sus && clipsF.flow; susOff(); if (flow) { selMode = false; selIds.clear(); renderAssign(0); return; } selMode = false; selIds.clear(); renderClips(); };
  const unsel = () => { selIds.clear(); w.querySelectorAll('.clip.sel').forEach((el) => el.classList.remove('sel')); selUpd(); };
  $('selDel').onclick = () => { const l = selShown(); if (!l.length) return; softDel(l); unsel(); };
  $('selG').onchange = async (e) => {
    const s = e.target, raw = s.value, g = +raw, l = selShown(); s.value = '';
    if (raw === '' || !l.length || !Number.isFinite(g)) return;
    s.disabled = true; $('selDel').disabled = true;
    const was = l.map((c) => ({ id: c.id, g: c.g || 0 }));
    let ok = 0;
    for (const c of l) { if (await setClipG(c.id, g)) { cardUpd(c.id, g); ok++; } }
    unsel();
    pushUndo({ label: `${ok} klip: ${gName(g)}`, undo: async () => { for (const x of was) if (await setClipG(x.id, x.g)) cardUpd(x.id, x.g); } });
  };
}

let mineData = null; // { n, name, clips:[{id,at,dur,thumb,url}] } fra skyen
// Hurtig tildeling: ét ukendt klip ad gangen. Klippet looper, et tryk på et navn (eller Slet) går straks videre.
let asUrl = null, assigning = false;
let asQ = null; // { all, trains, sel, q: klip i rækkefølge (ældste først), i, hist: [{t:'g', c, g0, to} | {t:'del', c, o}] }
let asTouch = null; // klippet, hvor træneren selv har valgt springtype eller landing
const asTouched = (k) => { const id = asQ?.q[asQ.i]?.id ?? null; if (asTouch !== id) asTK = {}; asTouch = id; asTK[k] = 1; }; // k: 't' eller 'l'
let asTK = {};
const asNo = new Map(); // klip-id → { t, l }: forslag, træneren har rettet eller slået fra. De kommer ikke igen, når klippet vises på ny
function asForget() { // kaldes, før et andet klip vises
  const id = asShow.id; if (id && asTouch === id && asF) { const n = asNo.get(id) || {}; if (asTK.t && asT !== asF.t) n.t = 1; if (asTK.l && asLandV !== asF.l) n.l = 1; asNo.set(id, n); }
  asTouch = null; asTK = {};
}
function asFoOf(c) { const f = foOf(c), n = asNo.get(c.id); return f && n ? { ...f, t: n.t ? '' : f.t, l: n.l ? 0 : f.l } : f; }
let asF = null; // appens forslag til det viste klip
let asT = '', asLast = null; // asT: typen for det viste klip, asLast: det klip, der sidst fik navn (kvittering)
let asType = '', asLandV = 0; // springtypen bliver stående (holdet springer ofte det samme), landingen gælder ét klip
const asLandUpd = () => $('asLand')?.querySelectorAll('[data-l]').forEach((b) => { const o = +b.dataset.l === asLandV; b.classList.toggle('on', o); b.setAttribute('aria-pressed', o); });
let asRate = 1, asTok = 0, asChain = Promise.resolve();
// Navne rettet uden net ligger i kø og vinder over skyens gamle navn, til de er sendt.
// Skrives i køen, før der sendes, så en side, der går ned imens, ikke mister navnet. o: navne herfra, der måske nåede frem uden svar.
const nqOwn = (e) => [e.g0 || 0, ...(Array.isArray(e.o) ? e.o : [])];
function nameQ(id, g, g0) { const q = lsGet(NQ), w = q[id]; q[id] = { g, g0: w ? w.g0 : g0, o: w ? [...new Set([...(w.o || []), w.g])].slice(-8) : [], t: Math.max(Date.now(), (w?.t || 0) + 1) }; lsPut(NQ, q); return q[id].t; }
let netBad = 0; // sidste navn uden svar: de næste 20 s lægges navne direkte i køen, så hurtig tildeling ikke venter på nettet
const nameToast = () => toast('Navnet er gemt her og sendes, når der er net');
function nameDone(id) { const q = lsGet(NQ); if (id in q) { delete q[id]; lsPut(NQ, q); } }
async function nameFlush() {
  if (!cloudTrainer) return;
  for (const [id, e] of Object.entries(lsGet(NQ))) {
    if (!e || !isFinite(e.g) || !(Date.now() - e.t < 31 * 864e5)) { nameDone(id); continue; }
    const { error } = await lim(sb.from('clips').update({ g: e.g }).eq('id', id).in('g', nqOwn(e))); // har en anden rettet navnet imens, vinder skyen
    if (error) return;
    if (lsGet(NQ)[id]?.t === e.t) nameDone(id);
  }
}
async function setClipG(id, g) {
  let c = null, g0 = remoteCache.get(id)?.g;
  // læs og skriv i samme transaktion: ellers kan et klip, der slettes eller sendes op samtidig, genopstå eller miste sit mærke
  try { c = await tx('readwrite', async (s) => { const x = await reqP(s.get(id)); if (x) { g0 = g0 ?? x.g ?? 0; x.g = g; s.put(x); } return x || null; }); }
  catch (e) { console.warn('kunne ikke gemme', e); toast(saveErrMsg(e)); return false; }
  if (c?.cloud || remoteCache.has(id)) {
    const t = nameQ(id, g, g0);
    if (remoteCache.has(id)) remoteCache.get(id).g = g;
    if (cloudTrainer && Date.now() - netBad > 20_000) {
      const { error } = await lim(sb.from('clips').update({ g }).eq('id', id));
      if (error) { netBad = Date.now(); nameToast(); } else { netBad = 0; if (lsGet(NQ)[id]?.t === t) nameDone(id); }
    } else nameToast();
  }
  const m = c || remoteCache.get(id); if (m) juName(m, g);
  return true;
}
const asGone = (c) => delPend.has(c.id) || delDone.has(c.id);
const asSave = (id, g) => (asChain = asChain.then(() => setClipG(id, g)).catch(() => false)); // i rækkefølge, også ved hurtige tryk
async function renderAssign(skip, focusId) {
  assigning = true;
  const w = $('clipsWrap');
  if (!trainerOk) return pinScreen(w, 'Klip', renderClips);
  const all = await liveClips();
  if (!trainerOk || view !== 'clips') return;
  const trains = trainList(all);
  if (clipsF.day == null) clipsF.day = trainSel(trains);
  const sel = clipsF.day;
  const q = all.filter((c) => !c.g && (sel === 'all' || dayNum(c.at) === sel)).reverse(); // ældste først
  asQ = { all, trains, sel, q, i: 0, hist: [] }; asLast = null; asForget(); asShow.id = null;
  let i = Math.max(0, skip || 0);
  if (focusId) { const k = q.findIndex((x) => x.id === focusId); if (k >= 0) i = k; }
  w.innerHTML = '';
  asShow(i < q.length ? i : -1);
}
// næste ukendte efter i (eller -1)
function asNextUnk(i) { const q = asQ.q; for (let j = i + 1; j < q.length; j++) if (!q[j].g && !asGone(q[j])) return j; return -1; }
function asNextAny(i) { const q = asQ.q; for (let j = i + 1; j < q.length; j++) if (!asGone(q[j])) return j; return -1; }
function asPrevAny(i) { const q = asQ.q; for (let j = Math.min(i, q.length) - 1; j >= 0; j--) if (!asGone(q[j])) return j; return -1; }
// samme træning, i tidsrækkefølge, uden slettede
const asDay = (c) => asQ.all.filter((x) => dayNum(x.at) === dayNum(c.at) && !asGone(x)).sort((a, b) => a.at - b.at);
function asPrevG(c) { // gymnasten på det nærmeste tidligere klip med navn
  let best = null;
  for (const x of asQ.all) if (x.g > 0 && x.at < c.at && dayNum(x.at) === dayNum(c.at) && !asGone(x) && (!best || x.at > best.at)) best = x;
  return best ? best.g : 0;
}
// Forslag: gymnasterne springer ofte i fast rækkefølge. Hvem kom efter den forrige gymnast sidst (i dag vægter mest),
// hvem kom før den næste, og hvem har ventet længst i dag. Ingen billedgenkendelse – kun rækkefølgen.
const asSuggest = (c) => asScores(c).slice(0, 4).map(([g]) => g);
function asScores(c) {
  const day = dayNum(c.at), sc = new Map(), add = (g, v) => { if (g > 0) sc.set(g, (sc.get(g) || 0) + v); };
  const seq = asQ.all.filter((x) => !asGone(x) && x.id !== c.id).sort((a, b) => a.at - b.at);
  const d = seq.filter((x) => dayNum(x.at) === day);
  const prev = [...d].reverse().find((x) => x.at < c.at && x.g > 0), next = d.find((x) => x.at > c.at && x.g > 0);
  // par af klip direkte efter hinanden (begge med navn, forskellige gymnaster)
  for (let k = 1; k < seq.length; k++) {
    const a = seq[k - 1], b = seq[k];
    if (!(a.g > 0 && b.g > 0) || a.g === b.g || (a.at < c.at && b.at > c.at)) continue;
    const w = dayNum(a.at) === day ? 3 : 1;
    if (prev && a.g === prev.g) add(b.g, w);
    if (next && b.g === next.g) add(a.g, w * 0.7);
  }
  // i dag: den der har ventet længst siden sit sidste spring (før dette klip) får lidt ekstra
  const lastAt = new Map();
  for (const x of d) if (x.g > 0 && x.at < c.at) lastAt.set(x.g, x.at);
  const wait = [...lastAt.entries()].sort((a, b) => a[1] - b[1]);
  wait.forEach(([g], k) => add(g, 0.5 * (1 - k / Math.max(1, wait.length))));
  if (prev) sc.delete(prev.g); // "Samme som forrige" har sin egen knap
  return [...sc.entries()].filter(([g]) => S.roster.some((r) => r.n === g)).sort((a, b) => b[1] - a[1]);
}
function asSugShow(sug, c, src) {
  $('asSugS').textContent = src;
  $('asSug').innerHTML = sug.length ? sug.slice(0, 3).map((g) => asNameBtn(g, c.g === g, ' sugB')).join('') : '<p class="muted asNone">Forslag kommer, når et par klip har fået navn.</p>';
}
function asTodaySet(c) {
  const s = new Set();
  for (const x of asQ.all) if (x.g > 0 && dayNum(x.at) === dayNum(c.at) && !asGone(x)) s.add(x.g);
  if (dayNum(c.at) === dayNum(Date.now())) for (const g of Object.values(ciData().map)) if (+g > 0) s.add(+g); // tjekket ind i dag
  return s;
}
const asNameBtn = (n, on, cls = '') => {
  const r = S.roster.find((x) => x.n === n), nm = n === TEAM ? 'Holdet' : r && r.name ? r.name : `Nr. ${n}`;
  return `<button class="asN${cls}${on ? ' on' : ''}" data-as="${n}"><b>${esc(nm)}</b>${n > 0 && r && r.name ? `<span>${n}</span>` : ''}</button>`;
};
function asUndoLbl() {
  const b = $('asUndo'); if (!b || !asQ) return;
  asQ.hist = asQ.hist.filter((h) => h.t !== 'del' || undoStack.includes(h.o)); // for sent at fortryde: så skal knappen heller ikke love det
  const h = asQ.hist[asQ.hist.length - 1];
  b.disabled = !h;
  b.title = !h ? 'Fortryd' : h.t === 'g' ? `Fortryd: ${h.to === TEAM ? 'Holdet' : ciName(h.to)}` : 'Fortryd sletning';
  b.setAttribute('aria-label', b.title);
}
function asSkeleton() {
  const w = $('clipsWrap'), Q = asQ;
  const dopts = Q.trains.filter((t) => t.u || t.k === Q.sel);
  const nU = Q.all.filter((x) => !x.g).length;
  const daySel = `<select id="asDayS" aria-label="Træning"><option value="all"${Q.sel === 'all' ? ' selected' : ''}>Alle træninger (${nU})</option>${dopts.map((t) => `<option value="${t.k}"${t.k === Q.sel ? ' selected' : ''}>${esc(trainName(t.at, true))} (${t.u})</option>`).join('')}</select>`;
  const ic = (d) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  w.innerHTML = `<div class="asWrap">
    <div class="row asHead"><h2>Hvem springer?</h2><span class="asDay">${daySel}</span><button id="asDone">Færdig</button></div>
    <p id="asInfo" class="muted"></p>
    <div class="asProg" aria-hidden="true"><i id="asProgI"></i></div>
    <div class="asMain">
      <div class="asStick">
        <div class="asVid"><video id="asV" playsinline webkit-playsinline muted loop autoplay disablepictureinpicture disableremoteplayback></video><img id="asImg" alt="" hidden><div id="asLoad" class="asLoad">Henter klip …</div><div id="asTap" aria-hidden="true"></div></div>
        <div class="row asNav">
          <button id="asPrev" aria-label="Forrige klip">${ic('<path d="M15 5l-7 7 7 7"/>')}<span class="long">Forrige</span></button>
          <button id="asSkip">Spring over${ic('<path d="M9 5l7 7-7 7"/>')}</button>
          <button id="asUndo" disabled>${ic('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>')}<span>Fortryd</span></button>
          <div class="seg" id="asSpeed" role="group" aria-label="Hastighed"><button data-r="1">1×</button><button data-r="0.5">0,5×</button><button data-r="0.25">0,25×</button></div>
        </div>
        <div id="asFo" class="asFo" role="status" hidden></div><div id="asRec" class="asRec" role="status" hidden></div>
      </div>
      <div class="asSide">
        <div class="asAct"><button id="asSame"></button><button id="asDel" class="bad" aria-label="Slet klippet, det er ikke et spring">${ic('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>')}Slet klip</button></div>
        <div class="asType"><select id="asType" aria-label="Springtype, bliver stående til de næste klip">${typeOpts(asType, 'Springtype …')}</select><div class="seg" id="asLand" role="group" aria-label="Landing">${[1, 2, 3].map((l) => `<button data-l="${l}">${LAND[l]}</button>`).join('')}</div></div><div id="asChips" class="asChips" role="group" aria-label="Springtyper, der passer med antal saltoer"></div><p id="asWarn" class="asWarn" role="status" hidden></p>
        <h3 class="asH">Forslag <small class="muted" id="asSugS">ud fra rækkefølgen</small></h3><div id="asSug" class="asGrid sug"></div>
        <h3 class="asH" id="asRestH">Gymnaster <small class="muted">tryk på navnet til sidst</small></h3><div id="asRest" class="asGrid"></div>
      </div>
    </div></div>`;
  const v = $('asV');
  ['loadeddata', 'playing'].forEach((e) => v.addEventListener(e, () => { const l = $('asLoad'); if (l) l.hidden = true; }));
  v.addEventListener('error', () => {
    if (!v.getAttribute('src')) return;
    const c = asQ?.q[asQ.i];
    if (c && v.dataset.retry !== c.id) { v.dataset.retry = c.id; asRetry(c); return; }
    const l = $('asLoad'); if (l) { l.textContent = 'Klippet kan ikke afspilles'; l.hidden = false; }
  });
  $('asDone').onclick = () => { renderClips(); };
  $('asType').onchange = (e) => { asTouched('t'); asType = asT = e.target.value; asWarn(); asChips(); asFoUpd(); };
  $('asChips').onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; asTouched('t'); asType = asT = asT === b.dataset.t ? '' : b.dataset.t; $('asType').value = asT; asWarn(); asChips(); asFoUpd(); };
  $('asLand').onclick = (e) => { const b = e.target.closest('[data-l]'); if (b) { asTouched('l'); asLandV = asLandV === +b.dataset.l ? 0 : +b.dataset.l; asLandUpd(); asFoUpd(); } };
  $('asDayS').onchange = (e) => { clipsF.day = e.target.value === 'all' ? 'all' : +e.target.value; renderAssign(0); };
  $('asPrev').onclick = () => { const j = asPrevAny(asQ.i); if (j >= 0) asShow(j); };
  $('asSkip').onclick = () => { const c = asQ.q[asQ.i]; if (c && !asGone(c)) { if (asTouch === c.id) asKeep(c, c.g || 0); } asShow(asNextUnk(asQ.i)); };
  $('asUndo').onclick = asUndo;
  $('asDel').onclick = asDelete;
  $('asSame').onclick = () => { const g = +$('asSame').dataset.g; if (g) asPick(g); };
  $('asSpeed').onclick = (e) => { const b = e.target.closest('[data-r]'); if (!b) return; asRate = +b.dataset.r; asSpeedUpd(); };
  w.querySelector('.asSide').onclick = (e) => { const b = e.target.closest('[data-as]'); if (b) asPick(+b.dataset.as); };
  // tryk på videoen = pause/afspil, stryg vandret = forrige/næste
  const t = $('asTap'); let d = null;
  t.onpointerdown = (e) => { d = { x: e.clientX, y: e.clientY, t: Date.now() }; };
  t.onpointercancel = () => { d = null; };
  t.onpointerup = (e) => {
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y, dt = Date.now() - d.t; d = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) { if (dx < 0) $('asSkip').click(); else $('asPrev').click(); return; }
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12 && dt < 600 && !v.hidden) { if (v.paused) v.play().catch(() => {}); else v.pause(); }
  };
}
function asSpeedUpd() {
  const v = $('asV'); if (!v) return;
  v.defaultPlaybackRate = asRate; v.playbackRate = asRate;
  $('asSpeed').querySelectorAll('[data-r]').forEach((b) => { const on = +b.dataset.r === asRate; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
}
// afspilningsfejl i Tildel: smid cachen for klippet væk og hent det igen (én gang)
async function asRetry(c) {
  const tok = asTok, v = $('asV'), ld = $('asLoad');
  ld.textContent = 'Henter klip igen …'; ld.hidden = false;
  try {
    await blobDrop(c.id);
    const full = await getAny(c.id);
    if (tok !== asTok) return;
    let u = null;
    if (full?.blob) { if (asUrl) URL.revokeObjectURL(asUrl); u = asUrl = URL.createObjectURL(new Blob([await full.blob.arrayBuffer()], { type: full.blob.type || 'video/mp4' })); }
    else if (full?.url) u = await remoteBlobUrl(full);
    if (tok !== asTok) return;
    if (!u) throw 0;
    v.src = u; asSpeedUpd(); v.play().catch(() => {});
  } catch { if (tok === asTok) { ld.textContent = 'Klippet kan ikke afspilles'; ld.hidden = false; } }
}
async function asShow(i) {
  const Q = asQ, w = $('clipsWrap');
  if (!assigning || !Q) return;
  const tok = ++asTok;
  if (i < 0 || i >= Q.q.length || asGone(Q.q[i])) {
    // færdig (eller resten sprunget over)
    if (asUrl) { URL.revokeObjectURL(asUrl); asUrl = null; }
    Q.i = Q.q.length;
    const left = Q.q.filter((c) => !c.g && !asGone(c)), selName = Q.sel === 'all' ? '' : trainName(dayAt(Q.sel));
    const next = Q.sel === 'all' ? null : Q.trains.find((t) => t.k !== Q.sel && Q.all.some((c) => !c.g && !asGone(c) && dayNum(c.at) === t.k));
    const msg = left.length ? `Du har sprunget ${left.length} ${left.length === 1 ? 'klip' : 'klip'} over.` : Q.sel === 'all' ? 'Alle spring har fået et navn.' : `Alle klip fra ${selName} har fået et navn.`;
    w.innerHTML = `<div class="empty" style="margin-top:20px">${esc(msg)}</div><div class="row" style="justify-content:center;margin-top:12px">
      ${Q.hist.length ? '<button id="asUndo0">Fortryd sidste</button>' : ''}${left.length ? `<button id="asLeft">Vis de oversprungne (${left.length})</button>` : ''}
      ${left.length ? '' : '<button id="asData">Se analysen</button>'}<button id="asBack"${next || left.length ? '' : ' class="acc"'}>Tilbage til klip</button>${next ? `<button class="acc" id="asNext">Fortsæt med ${esc(trainName(next.at))}</button>` : ''}</div>`;
    $('asBack').onclick = renderClips; if ($('asData')) $('asData').onclick = () => show('data');
    if ($('asUndo0')) $('asUndo0').onclick = asUndo;
    if ($('asLeft')) $('asLeft').onclick = () => asShow(Q.q.indexOf(left[0]));
    if (next) $('asNext').onclick = () => { clipsF.day = next.k; renderAssign(0); };
    return;
  }
  if (!$('asV')) asSkeleton();
  if (Q.i !== i || !Q.t0) Q.t0 = performance.now(); // spærrer kort for navn/slet, så et dobbelttryk ikke rammer det næste klip
  if (Q.i !== i) $('clips').scrollTop = 0; // nyt klip: forslagene står altid samme sted
  Q.i = i;
  const c = Q.q[i];
  if (asShow.id !== c.id) asForget();
  if (w.querySelector('.asWrap').dataset.id !== c.id) { asLandV = jumps[c.id]?.l || 0; asLandUpd(); }
  w.querySelector('.asWrap').dataset.id = c.id; // hvilket klip der vises (til test og fejlsøgning)
  const vis = Q.q.filter((x) => !asGone(x)), pos = vis.indexOf(c) + 1, left = vis.filter((x) => !x.g).length;
  $('asInfo').textContent = `${Q.sel === 'all' ? fmtTime(c.at) : 'kl. ' + clockOf(c.at)}, ${pos} af ${vis.length}, ${left} uden navn${c.tag ? ', Skilt ' + c.tag : ''}${c.d ? ', ' + c.d : ''}${jumps[c.id]?.n ? `, Appens bud: ${bidTxt(jumps[c.id])}` : jumps[c.id]?.e === 2 ? ', Måske ikke et spring' : ''}`;
  // den faste springtype følger kun med, når den passer med appens tal, og aldrig til klip uden fundet spring
  const J = jumps[c.id] && !jumps[c.id].x ? jumps[c.id] : {};
  if (asShow.id !== c.id) { asShow.id = c.id; asF = asFoOf(c); if (asF?.l && !J.l) { asLandV = asF.l; asLandUpd(); } asT = J.t || asF?.t || (J.e === 2 || (J.n && typeN(asType) && typeN(asType) !== J.n) ? '' : asType); }
  $('asType').innerHTML = typeOpts(asT, 'Springtype …', J.n); asWarn(); asChips(); asFoUpd(); asReceipt();
  $('asProgI').style.width = `${vis.length ? Math.round(((vis.length - left) / vis.length) * 100) : 100}%`;
  $('asPrev').disabled = asPrevAny(i) < 0;
  $('asSkip').disabled = asNextUnk(i) < 0 && !!c.g;
  // navneknapper
  const pg = asPrevG(c), today = asTodaySet(c);
  const sm = $('asSame'); sm.dataset.g = pg || ''; sm.disabled = !pg;
  sm.innerHTML = `<span>Samme som forrige${pg ? `: <b>${esc(pg === TEAM ? 'Holdet' : ciName(pg))}</b>` : ''}</span>`;
  const bs = sugShow(c);
  if (bs) asSugShow([bs, ...asSuggest(c).filter((g) => g !== bs)], c, `båndet siger ${ciName(bs)}`);
  else if (S.toj) { $('asSugS').textContent = 'ser på tøjet …'; $('asSug').innerHTML = ''; } else asSugShow(asSuggest(c), c, 'ud fra rækkefølgen');
  // hvert navn har én fast plads; dem, der er med i dag, har lys kant
  $('asRest').innerHTML = S.roster.filter((r) => r.name || today.has(r.n) || c.g === r.n || !S.roster.some((x) => x.name)).map((r) => asNameBtn(r.n, c.g === r.n, today.has(r.n) ? ' her' : '')).join('') + asNameBtn(TEAM, c.g === TEAM, ' team');
  asUndoLbl(); asSpeedUpd(); undoPos();
  // video: lokalt klip direkte, skyklip via remoteBlobUrl (hentes én gang; aldrig direkte fra linket)
  const v = $('asV'), img = $('asImg'), ld = $('asLoad');
  ld.textContent = 'Henter klip …'; ld.hidden = false;
  v.poster = safeThumb(c.thumb); img.hidden = true; v.hidden = false; delete v.dataset.retry;
  v.removeAttribute('src'); v.load();
  if (asUrl) { URL.revokeObjectURL(asUrl); asUrl = null; }
  const full = await getAny(c.id).catch(() => null);
  if (tok !== asTok) return;
  let u = null;
  if (full?.blob) u = asUrl = URL.createObjectURL(full.blob);
  else if (full?.url) { u = await remoteBlobUrl(full); if (tok !== asTok) return; }
  if (S.toj && !bs) { if (u) tjShow(c, tok); else asSugShow(asSuggest(c), c, 'ud fra rækkefølgen'); }
  if (!u) { v.hidden = true; img.src = safeThumb(c.thumb); img.hidden = !img.getAttribute('src'); ld.hidden = !!img.getAttribute('src'); ld.textContent = 'Kun et stillbillede'; return; }
  v.src = u; asSpeedUpd(); v.play().catch(() => {});
  // hent kun det næste skyklip i forvejen, så bladring føles øjeblikkelig
  const n = asNextUnk(i), nc = n >= 0 ? Q.q[n] : null;
  if (nc && nc.remote) getAny(nc.id).then((f) => { if (f && f.url && !f.blob && asTok === tok) remoteBlobUrl(f); }).catch(() => {});
}
const asWait = () => asQ && performance.now() - (asQ.t0 || 0) < 400;
// springtyper, der passer med det talte antal saltoer: de tre mest brugte kan vælges med ét tryk
function asChips() {
  const c = asQ?.q[asQ.i], n = c && jumps[c.id]?.n, el = $('asChips'); if (!el) return;
  const cnt = {}; Object.values(jumps).forEach((x) => { if (!x.x && x.t) cnt[x.t] = (cnt[x.t] || 0) + (c && x.g > 0 && x.g === c.g ? 3 : 1); });
  const l = asF?.top.length && !jumps[c.id]?.t ? asF.top.map((x) => x.t) : n ? juTypes().filter((x) => typeN(x) === n).sort((a, b) => (cnt[b] || 0) - (cnt[a] || 0)).slice(0, 3) : [];
  el.innerHTML = l.map((x) => `<button data-t="${esc(x)}" class="${x === asT ? 'on' : ''}" aria-pressed="${x === asT}">${esc(x)}</button>`).join('');
}
function asWarn() {
  const c = asQ?.q[asQ.i], n = c && jumps[c.id]?.n, bad = !!(asT && n && typeN(asT) && typeN(asT) !== n);
  $('asWarn').hidden = !bad; if (bad) $('asWarn').textContent = `Appen talte ${nTxt(n)} i dette klip. Er det den rigtige springtype?`;
}
function asReceipt() {
  const el = $('asRec'), L = asLast; el.hidden = !L; if (!L) return;
  el.innerHTML = `<span>Sidste: kl. ${esc(clockOf(L.c.at))}, <b>${esc(L.g === TEAM ? 'Holdet' : ciName(L.g))}</b>${L.t ? ', ' + esc(L.t) : ''}${L.l ? ', ' + LAND[L.l] : ''}</span><button class="ghost">Ret</button>`;
  el.querySelector('button').onclick = () => { const k = asQ ? asQ.q.indexOf(L.c) : -1; if (k >= 0) { asLast = null; asShow(k); } };
}
// type og landing gemmes også, når klippet springes over uden navn
const asKeep = (c, g) => { if (c && g !== TEAM && (asKeepT(c) !== (jumps[c.id]?.t || '') || asKeepL(c) !== (jumps[c.id]?.l || 0))) juSet({ ...c, g }, { ...(g > 0 ? { g } : {}), t: asKeepT(c), l: asKeepL(c) }); };
// et forslag, som ingen har rørt, gemmes ikke som trænerens valg: det bliver stående som "foreslået"
const asOwn = (c, k) => !asF || (asTouch === c.id && asTK[k]);
const asKeepT = (c) => (!asOwn(c, 't') && asF.t && asT === asF.t ? jumps[c.id]?.t || '' : asT), asKeepL = (c) => (!asOwn(c, 'l') && asF.l && asLandV === asF.l ? jumps[c.id]?.l || 0 : asLandV);
function asFoUpd() {
  const c = asQ?.q[asQ.i], el = $('asFo'); if (!el) return; const on = !!(c && asF && ((asF.t && !asOwn(c, 't')) || (asF.l && !asOwn(c, 'l'))));
  el.hidden = !on; if (on) el.innerHTML = `<span>Foreslået af appen: <b>${esc(foTxt({ t: asOwn(c, 't') ? '' : asF.t, l: asOwn(c, 'l') ? 0 : asF.l }))}</b></span><button>Godkend</button>`;
  if (on) el.querySelector('button').onclick = () => { asTouched('t'); asTouched('l'); asFoUpd(); };
}
function asPick(g) {
  const Q = asQ, c = Q && Q.q[Q.i];
  if (!c || asGone(c) || asWait()) return;
  const g0 = c.g || 0, i = Q.i, j0 = jumps[c.id] && !jumps[c.id].x ? { t: jumps[c.id].t, l: jumps[c.id].l } : { t: '', l: 0 };
  asLast = { c, g, t: g > 0 ? asKeepT(c) : '', l: g > 0 ? asKeepL(c) : 0 }; asKeep(c, g);
  if (g0 !== g) {
    c.g = g; Q.hist.push({ t: 'g', c, g0, to: g, j0 });
    asSave(c.id, g).then((ok) => { if (ok === false) { c.g = g0; Q.hist = Q.hist.filter((h) => h.c !== c || h.t !== 'g'); if (asQ === Q && Q.i === i) asShow(i); } });
  }
  asShow(asNextUnk(i));
}
function asDelete() {
  const Q = asQ, c = Q && Q.q[Q.i];
  if (!c || asGone(c) || asWait()) return;
  const i = Q.i, h = { t: 'del', c };
  h.o = softDel([c], () => { Q.hist = Q.hist.filter((x) => x !== h); if (assigning && asQ === Q) asShow(Q.q.indexOf(c)); });
  if (!h.o) return;
  Q.hist.push(h);
  asShow(asNextUnk(i));
}
function asUndo() {
  const Q = asQ; if (!Q) return;
  // sletninger, der allerede er gennemført, kan ikke fortrydes: spring dem over
  while (Q.hist.length && Q.hist[Q.hist.length - 1].t === 'del' && !undoStack.includes(Q.hist[Q.hist.length - 1].o)) Q.hist.pop();
  const h = Q.hist[Q.hist.length - 1];
  if (!h) { asUndoLbl(); return; }
  asLast = null; asForget(); asShow.id = null;
  if (h.t === 'del') { undoEntry(h.o); return; } // onUndo viser klippet igen
  Q.hist.pop();
  h.c.g = h.g0; if (jumps[h.c.id] && !jumps[h.c.id].x) juSet(h.c, h.j0); asSave(h.c.id, h.g0);
  asShow(Q.q.indexOf(h.c));
}

function mineDays(list) { // nyeste træning først; left = dage, til klippene slettes
  const m = new Map(); list.forEach((c, i) => { const k = dayNum(c.at), g = m.get(k) || { k, at: c.at, l: [] }; g.l.push({ c, i }); m.set(k, g); });
  return [...m.values()].sort((a, b) => b.k - a.k).map((g) => ({ ...g, left: Math.ceil((Math.min(...g.l.map((x) => +x.c.at)) + S.keepDays * 864e5 - Date.now()) / 864e5) }));
}
// "Husk mig": kun på gymnastens egen telefon. Tilbydes aldrig på en enhed med trænerkode eller trænerlogin (hallens iPad).
const MIG = 'springklip.mig', MIG_KEEP = 60 * 864e5, MINE_IDLE = 3 * 60 * 1000;
let mineCode = null, mineAt = 0, mineT = 0, migTried = false, mineBusy = false;
const migOk = () => document.body.classList.contains('gymnast') && !S.trainerHash && !cloudUser;
const migGet = () => { const o = lsGet(MIG); return typeof o.code === 'string' && /^[A-Z0-9]{6}$/.test(o.code) && Date.now() - o.t < MIG_KEEP ? o.code : null; };
const migPut = (code) => lsPut(MIG, { code, t: Date.now() }), migDel = () => lsPut(MIG, {});
async function mineFetch(code) { // res: hendes spring. net: prøv igen senere. bad: serveren kender ikke koden
  let res = null, net = null;
  if (sb) {
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 15000);
    try {
      const r = await fetch(`${SUPA_URL}/functions/v1/mine`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPA_KEY }, body: JSON.stringify({ code }), signal: ac.signal });
      if (r.status === 429) return { err: 'For mange forkerte forsøg. Prøv igen om et kvarter.' };
      if (r.ok) res = await r.json();
      else if (r.status >= 500 || r.status === 408) net = NET_DOWN; // serverfejl, ikke en forkert kode
    } catch (e) { net = netMsg(e) || NET_DOWN; }
    finally { clearTimeout(to); }
  }
  // enhedens egen liste bruges kun, når skyen ikke kan svare, eller enheden aldrig har hentet koderne derfra
  if (!res && (net || !sb || !S.rosterLinked)) { const g = S.roster.find((x) => x.code === code); if (g) res = { n: g.n, name: g.name, local: true }; }
  return res ? { res } : net ? { err: net, net: true } : { err: 'Koden passer ikke. Spørg din træner.', bad: true };
}
function mineIn(res, code) { cmpPick = null; mineData = res; mineG = res.n; mineCode = code; mineAt = Date.now(); renderMine(); }
async function mineRefresh(quiet) {
  if (mineBusy || !mineG || !mineCode || mineData?.local) return;
  mineBusy = true; const g = mineG, b = $('mineRef'); if (b) { b.disabled = true; b.textContent = 'Henter …'; }
  try {
    const { res, err, bad } = await mineFetch(mineCode);
    if (mineG !== g) return;
    if (bad) { migDel(); mineLogout(); toast('Din kode er skiftet. Spørg din træner om den nye.'); return; }
    if (!res || res.local) { if (!quiet) toast(err || NET_DOWN); } else {
      const had = new Set(mineData.clips.map((c) => c.id)), n = res.clips.filter((c) => !had.has(c.id)).length;
      mineData = res; mineAt = Date.now(); if (!quiet) toast(n ? `${n} ${n === 1 ? 'nyt klip' : 'nye klip'}` : 'Ingen nye klip endnu');
    }
    if (view === 'mine' && $('player').hidden && $('cmp').hidden && !cmpPick) renderMine();
  } finally { mineBusy = false; const x = $('mineRef'); if (x) { x.disabled = false; x.textContent = 'Opdater'; } }
}
// på hendes egen telefon (linket #mine) er der længere tid, mens et klip er åbent. Hallens iPad har altid 3 min.
const mineMax = () => (migOk() && (!$('player').hidden || !$('cmp').hidden) ? 10 * 60 * 1000 : MINE_IDLE);
const mineOld = () => mineG && !(migOk() && migGet() === mineCode) && Date.now() - mineT > mineMax(); // også når telefonen har sovet imens
function mineCheck() {
  if (mineOld()) { mineLogout(); return; }
  if (mineG && mineData && !mineData.local && Date.now() - mineAt > 50 * 60 * 1000) mineRefresh(true); // links gælder i 1 time
}
async function renderMine() {
  const w = $('mineWrap');
  clearTimeout(idleT);
  if (!mineG) {
    w.innerHTML = `<form class="pin" id="mineF"><h2>Mine spring</h2>
      <p class="muted">Skriv din personlige kode (6 tegn). Du kan kun se dine egne spring.</p>
      <input id="mineIn" type="text" autocapitalize="characters" autocomplete="off" spellcheck="false" aria-label="Personlig kode">
      ${migOk() ? '<label class="keep"><input type="checkbox" id="mineKeep"><span><b>Husk mig på denne telefon</b><br>Kun på din egen telefon. Ikke på en, du deler med andre.</span></label>' : ''}
      <button class="acc" id="mineGo">Vis mine spring</button><p class="err" id="mineErr"></p><button type="submit" id="mineRetry" hidden>Prøv igen</button>
      ${document.body.classList.contains('gymnast') ? '<p class="muted" style="font-size:14px;margin-top:18px">Træner? <a href="./" id="toTrainer" style="color:var(--acc)">Gå til trænersiden</a></p>' : ''}</form>`;
    if ($('toTrainer')) $('toTrainer').onclick = (e) => { e.preventDefault(); location.hash = ''; document.body.classList.remove('gymnast'); history.replaceState(null, '', location.pathname); show('live'); };
    $('mineF').onsubmit = async (e) => {
      e.preventDefault();
      // mellemrum og bindestreger (fx "ab 100" eller kopieret med mellemrum) fjernes i stedet for at afkorte koden
      const code = $('mineIn').value.replace(/[\s-]+/g, '').toUpperCase();
      $('mineIn').value = code;
      $('mineErr').textContent = ''; $('mineRetry').hidden = true;
      if (code.length !== 6) { $('mineErr').textContent = 'Koden har 6 tegn.'; return; }
      const keep = !!$('mineKeep')?.checked;
      $('mineGo').disabled = true; $('mineGo').textContent = 'Henter …';
      const f = e.target, { res, err, net } = await mineFetch(code);
      if (view !== 'mine' || $('mineF') !== f) return; // siden har været forladt imens: den, der står her nu, kan være en anden
      $('mineGo').disabled = false; $('mineGo').textContent = 'Vis mine spring';
      if (!res) { $('mineErr').textContent = err; $('mineRetry').hidden = !net; return; }
      if (keep && !res.local) migPut(code); // gemmes først, når serveren har godkendt koden
      mineIn(res, code);
    };
    const mig = migOk() && migGet();
    if (mig && !migTried) {
      migTried = true; $('mineGo').disabled = true; $('mineGo').textContent = 'Henter …'; $('mineIn').disabled = true;
      const { res, err, net, bad } = await mineFetch(mig);
      if (view !== 'mine' || mineG || !$('mineGo')) return;
      if (res && !res.local) { migPut(mig); mineIn(res, mig); return; }
      if (bad) migDel(); // koden er skiftet: glem den
      $('mineGo').disabled = false; $('mineGo').textContent = 'Vis mine spring'; $('mineIn').disabled = false;
      $('mineErr').textContent = bad ? 'Din kode er skiftet. Spørg din træner om den nye.' : err || NET_DOWN;
      if (net) { $('mineRetry').hidden = false; $('mineRetry').type = 'button'; $('mineRetry').onclick = () => { migTried = false; renderMine(); }; }
    }
    return;
  }
  const list = mineData && !mineData.local ? mineData.clips.map((c) => ({ ...c, at: Date.parse(c.at), url: urlPut(c.id, c.url) })) : (await listClips()).filter((c) => c.g === mineG || c.g === TEAM);
  clipPool = list.map((c) => ({ ...c, g: c.g ?? mineG })); plList = clipPool;
  const title = mineData?.name || S.roster.find((x) => x.n === mineG)?.name || 'Nr. ' + mineG;
  w.innerHTML = `<div class="row rowT"><h2>${esc(title)}: ${list.filter((c) => c.g !== TEAM && !c.team).length} spring</h2><button id="mineOut">${migGet() ? 'Ikke dig? Log ud' : 'Log ud'}</button><i class="br"></i>${list.length > 1 ? `<button id="cmpBtn" class="${cmpPick ? 'on' : ''}">${cmpPick ? 'Vælg 2 klip …' : 'Sammenlign'}</button>` : ''}${mineData && !mineData.local ? '<button id="mineRef">Opdater</button>' : ''}</div>
    <p class="muted">Tryk på et klip for at se det. Klippene slettes efter ${S.keepDays} dage.</p>
    ${list.length ? mineDays(list).map((G) => `<h3 class="dayh">${esc(trainHead(G.at))}, ${G.l.length} klip${G.left <= 3 ? ` <span class="warn">${G.left <= 0 ? 'Slettes i nat' : `Slettes om ${G.left} ${G.left === 1 ? 'dag' : 'dage'}`}</span>` : ''}</h3><div class="grid">${G.l.map(({ c, i }) => `<div class="clip"><button class="thumb" data-i="${i}" ${thumbCss(c.thumb)} aria-label="Afspil spring, ${esc(fmtTime(c.at))}">${PLAY_SVG}<span>${num(c.dur)} s</span></button>
      <div class="meta"><b>${esc(clockOf(c.at))}</b>${c.d ? `<span>${esc(c.d)}</span>` : ''}${c.g === TEAM || c.team ? '<span class="tag">Holdets klip</span>' : ''}${maBadge(c.id)}</div></div>`).join('')}</div>`).join('') : '<div class="empty">Ingen spring endnu. Dine spring kommer her, når træneren har sat dit navn på dem.</div>'}
    ${mineOverview(list)}`;
  $('mineOut').onclick = () => { migDel(); mineLogout(); };
  if ($('mineRef')) $('mineRef').onclick = () => mineRefresh();
  if ($('cmpBtn')) $('cmpBtn').onclick = () => { cmpPick = cmpPick ? null : []; clearTimeout(idleT); renderMine(); };
  w.querySelectorAll('[data-i]').forEach((b) => {
    const c0 = list[+b.dataset.i];
    if (cmpPick && cmpPick.some((x) => x.id === c0.id)) b.closest('.clip').classList.add('sel');
    b.onclick = async () => {
      const c = c0.url ? { ...c0, g: c0.g ?? mineG } : await getClip(c0.id);
      if (!c) return;
      if (cmpPick) { clearTimeout(idleT); return pickForCompare(c, b, renderMine); }
      openClip(c.url ? c : c.id);
    };
  });
  mineIdle();
}
// Log ud (knap eller 3 min uden tryk): alt, der viser hendes klip, lukkes, og videoerne fjernes fra enhedens cache
function mineLogout() {
  lockN++; mineN++;
  clearTimeout(idleT);
  const ids = mineData && !mineData.local ? mineData.clips.map((c) => c.id) : [];
  if (!$('cmp').hidden) $('cmpClose').click();
  ma.dirty = false; if (!$('player').hidden) plClose();
  plV.removeAttribute('src'); plV.load(); plClip = null; cA.removeAttribute('src'); cB.removeAttribute('src');
  mineG = null; mineData = null; mineCode = null; cmpPick = null; plList = []; clipPool = [];
  ids.forEach((id) => { kcDel(id); const m = blobC.get(id); if (m) { URL.revokeObjectURL(m.obj); blobC.delete(id); } });
  if (view === 'mine') renderMine();
}
function mineIdle() { mineT = Date.now(); clearTimeout(idleT); idleT = setTimeout(mineCheck, MINE_IDLE + 500); }
document.addEventListener('pointerdown', (e) => {
  if (!mineG || view !== 'mine') return;
  if (mineOld()) { e.preventDefault(); e.stopImmediatePropagation(); mineLogout(); } else mineIdle();
}, true);
// blev fanen lukket uden Log ud, ligger hendes videoer stadig i cachen: ryd dem, medmindre telefonen er hendes egen
setTimeout(() => { if (document.body.classList.contains('gymnast') && !(migOk() && migGet()) && !mineG) kcClear(); if (S.trainerHash) migDel(); }, 0);

let advOpen = false;
const dk1 = (x) => (+x).toLocaleString('da-DK', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
function renderSetup() {
  const w = $('setupWrap');
  if (!trainerOk) return pinScreen(w, 'Opsætning', renderSetup);
  w.innerHTML = `<div class="row rowT"><h2>Opsætning</h2>
      <button id="setLock"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>Lås</button></div>
    <p class="muted">Opsætningen låser sig selv, når du går tilbage til Live, og efter 5 minutter uden tryk.</p>
    <div class="sec cloudSec"></div>
    <div class="sec"><h3>Udseende</h3><p class="muted">Gælder kun denne enhed.</p>
      <div class="seg" id="temaSeg" role="group" aria-label="Udseende">${[['lys', 'Lys'], ['moerk', 'Mørk'], ['auto', 'Følg enheden']].map(([v, t]) => `<button data-tm="${v}" class="${springklipTema.get() === v ? 'on' : ''}" aria-pressed="${springklipTema.get() === v}">${t}</button>`).join('')}</div></div>
    <div class="sec"><h3>Gymnaster</h3>
      <p class="muted">Nummeret passer til skiltet. Tryk på "Vis" for at se en gymnasts kode, og giv hende den personligt. Koden skjules igen efter 15 sekunder. Med koden kan hun se sine egne spring på williamamaru.github.io/springklip/#mine.</p>
      <table><thead><tr><th>Nr.</th><th>Navn</th><th>Kode</th><th></th></tr></thead><tbody>
      ${S.roster.map((g) => `<tr><td class="num">${g.n}</td><td><input type="text" data-name="${g.n}" value="${esc(g.name)}" placeholder="Navn" aria-label="Navn til nr. ${g.n}"></td>
        <td class="code"><span class="cv" data-cv="${g.n}">••••••</span><button class="ghost" data-show="${g.n}" aria-pressed="false" aria-label="Vis kode for nr. ${g.n}">Vis</button></td><td><button class="ghost" data-new="${g.n}">Ny kode</button></td></tr>`).join('')}
      </tbody></table>
      <div class="row"><button id="addG">Tilføj nummer</button>
      <a href="skilte/Nummerskilte_1-30.pdf" target="_blank" rel="noopener"><button>Nummerskilte 1–30 (PDF)</button></a></div>
    </div>
    <div class="sec"><h3>Springgenkendelse</h3>
      <label>Følsomhed: kræver at <b id="sensV">${dk1(S.sens)}</b> % af luftfeltet bevæger sig
        <input id="sens" type="range" min="0.3" max="6" step="0.1" value="${S.sens}" style="width:100%" aria-valuetext="${dk1(S.sens)} procent"></label>
      <div class="ends" aria-hidden="true"><span>Mere følsom</span><span>Mindre følsom</span></div>
      <p class="muted">Kommer der spring med, som ikke er spring: træk mod "Mindre følsom". Bliver rigtige spring overset: træk mod "Mere følsom". Luftfeltet (området i luften over redskabet, hvor et spring tælles) indstilles under Live med "Indstil felter".</p>
    </div>
    <div class="sec"><h3>Navneforslag ud fra tøj (prøve)</h3>
      <div class="row"><button id="tojBtn" class="${S.toj ? 'on' : ''}" aria-pressed="${S.toj}">${S.toj ? 'Til' : 'Fra'}</button></div>
      <p class="muted">I "Hvem springer?" vises tre forslag ud fra dagens tøj og rækkefølgen. Appen måler kun tøjets farver, ikke ansigt eller krop. Farverne gemmes ikke og forlader ikke enheden. Du vælger altid selv navnet. Fortæl forældrene om det, før du slår det til.</p>
    </div>
    <div class="sec" id="bdSec"></div>
    <div class="sec"><h3>Opbevaring</h3>
      <label>Slet klip på denne enhed automatisk efter <input id="keep" type="number" min="1" max="365" value="${S.keepDays}" style="width:90px;display:inline-block"> dage</label>
      <p class="muted">I skyen slettes klip altid efter ${CLOUD_KEEP} dage.</p>
      <button class="bad" id="wipe">Slet alle klip på denne enhed</button>
    </div>
    <div class="sec"><h3>Test med en video</h3>
      <p class="muted">Afspil en optaget video i stedet for kameraet. Den bliver behandlet som live-billede, så du kan prøve springgenkendelse og klip.</p>
      <input id="testFile" type="file" accept="video/*">
    </div>
    <div class="sec"><h3>Trænerkode</h3>
      <p class="muted">Koden beskytter Klip, Opsætning og knapperne Klip fra, Indstil felter og Slet opstilling på Live.</p>
      <div id="pinChg"><button id="newPin">Skift trænerkode</button></div></div>
    <div class="sec"><details id="adv"${advOpen ? ' open' : ''}><summary>Avanceret: ydelse og motor</summary>
      <p class="muted" id="perfTxt">${running ? perfText() : 'Start kameraet under Live for at se tallene.'}</p>
      <p class="muted help">Står der "på hovedtråden", mangler browseren en funktion, og det kan hakke mere.</p>
      <label>Motor</label>
      <div class="seg" id="engSeg" role="group" aria-label="Motor"><button data-e="jpeg">Standard</button><button data-e="h264">Ny (H.264, prøve)</button></div>
      <p class="muted help">Den nye motor lader iPad'ens videochip komprimere og afspille billederne. Det burde hakke mindre og bruge mindre hukommelse. Siden genindlæses, når du skifter, og kameraet skal startes igen.</p>
      <div class="row" id="engAsk" hidden><span id="engAskTxt"></span><button class="acc" id="engYes">Skift og genindlæs</button><button id="engNo">Annullér</button></div>
      <label>Billeder i sekundet</label>
      <div class="seg" id="fpsSeg" role="group" aria-label="Billeder i sekundet"><button data-f="30">30</button><button data-f="60">60 (prøve)</button></div>
      <p class="fpsTxt" id="fpsTxt" role="status"></p>
      <p class="muted help">60 gør slowmotion mere flydende, men bruger mere strøm, og hvert klip fylder ca. 1/3 mere. Kræver den nye motor. Kan enheden ikke følge med, skifter den selv til 30.</p>
      <div class="row" id="fpsAsk" hidden><span id="fpsAskTxt"></span><button class="acc" id="fpsYes">Skift og genindlæs</button><button id="fpsNo">Annullér</button></div>
    </details></div>
    <p class="muted" style="margin-top:var(--s5);font-size:var(--fs-xs)">Version ${esc(APP_VERSION)}</p>`;
  $('setLock').onclick = () => lockTrainer(true);
  $('adv').ontoggle = () => { advOpen = $('adv').open; };
  w.querySelectorAll('[data-name]').forEach((i) => (i.onchange = () => { const g = S.roster.find((x) => x.n === +i.dataset.name); g.name = i.value.trim(); save(); cloudName(g); }));
  // Ny kode kræver to tryk, fordi den gamle kode holder op med at virke
  w.querySelectorAll('[data-new]').forEach((b) => (b.onclick = async () => {
    if (!confirm2(b, 'Sikker? Tryk igen', 'bad')) return;
    const g = S.roster.find((x) => x.n === +b.dataset.new);
    if (cloudTrainer) { const c = await cloudNewCode(g.n); if (!c) return; g.code = c; } else g.code = newCode();
    save(); renderSetup(); toast(`Ny kode til ${gName(g.n)}. Den gamle virker ikke længere.`);
  }));
  $('addG').onclick = async () => {
    const n = Math.max(0, ...S.roster.map((g) => g.n)) + 1; if (n > 50) return; // ikke antallet: mangler et nummer i rækken, ville en andens kode blive skiftet
    let code = newCode();
    if (cloudTrainer) { const c = await cloudNewCode(n); if (!c) return; code = c; }
    S.roster.push({ n, name: '', code }); save(); renderSetup();
  };
  renderCloud(w.querySelector('.cloudSec'));
  if (cloudTrainer && !setupPulled) { setupPulled = true; rosterPull(); }
  w.querySelectorAll('[data-show]').forEach((b) => (b.onclick = () => {
    const g = S.roster.find((x) => x.n === +b.dataset.show), cv = w.querySelector(`[data-cv="${b.dataset.show}"]`);
    const on = b.getAttribute('aria-pressed') !== 'true';
    cv.textContent = on ? g.code : '••••••'; b.textContent = on ? 'Skjul' : 'Vis'; b.setAttribute('aria-pressed', on);
    clearTimeout(b._t);
    if (on) b._t = setTimeout(() => { if (b.isConnected && b.getAttribute('aria-pressed') === 'true') b.click(); }, 15000);
  }));
  for (const b of $('engSeg').children) b.classList.toggle('on', b.dataset.e === (S.engine || 'jpeg'));
  // motorskift genindlæser siden (og stopper kameraet): spørg først
  let engWant = null;
  $('engSeg').onclick = (e) => {
    const b = e.target.closest('button'); if (!b || b.dataset.e === (S.engine || 'jpeg')) return;
    engWant = b.dataset.e;
    $('engAskTxt').textContent = `Skift til ${engWant === 'h264' ? 'den nye motor' : 'standardmotoren'}? Siden genindlæses${running ? ', og kameraet skal startes igen' : ''}.`;
    $('fpsAsk').hidden = true; $('engAsk').hidden = false;
  };
  $('engNo').onclick = () => { engWant = null; $('engAsk').hidden = true; };
  $('engYes').onclick = () => {
    if (!engWant) return;
    S.engine = engWant; if (engWant !== 'h264') S.fps = 30; save(); // 60 findes kun med den nye motor
    toast(S.engine === 'h264' ? 'Skifter til den nye motor …' : 'Skifter til standardmotoren …');
    setTimeout(() => location.reload(), 600);
  };
  const fpsOn = S.engine === 'h264' ? S.fps : 30;
  for (const b of $('fpsSeg').children) { b.classList.toggle('on', +b.dataset.f === fpsOn); b.setAttribute('aria-pressed', +b.dataset.f === fpsOn); }
  fpsShow();
  let fpsWant = 0;
  $('fpsSeg').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const f = +b.dataset.f, again = f === 60 && fpsOn === 60 && FQ.fell;
    if (f === fpsOn && !again) { $('fpsAsk').hidden = true; return; }
    if (f === 60 && !h264Possible()) { toast('60 kræver den nye motor, og den virker ikke i denne browser.'); return; }
    fpsWant = f;
    $('fpsAskTxt').textContent = `${again ? 'Prøv 60 igen?' : f === 60 && S.engine !== 'h264' ? '60 kræver den nye motor (H.264). Skift til den nye motor og 60?' : `Skift til ${f} billeder i sekundet?`} Siden genindlæses${running ? ', og kameraet skal startes igen' : ''}.`;
    $('engAsk').hidden = true; $('fpsAsk').hidden = false;
  };
  $('fpsNo').onclick = () => { fpsWant = 0; $('fpsAsk').hidden = true; };
  $('fpsYes').onclick = () => {
    if (!fpsWant) return;
    S.fps = fpsWant; if (fpsWant === 60) S.engine = 'h264';
    save(); toast(`Skifter til ${fpsWant} billeder i sekundet …`);
    setTimeout(() => location.reload(), 600);
  };
  $('temaSeg').onclick = (e) => { const b = e.target.closest('[data-tm]'); if (!b) return; springklipTema.set(b.dataset.tm); $('temaSeg').querySelectorAll('[data-tm]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); };
  $('tojBtn').onclick = () => { S.toj = !S.toj; if (!S.toj) tjClear(); save(); const b = $('tojBtn'); b.textContent = S.toj ? 'Til' : 'Fra'; b.classList.toggle('on', S.toj); b.setAttribute('aria-pressed', S.toj); };
  bdSetup();
  $('sens').oninput = (e) => { S.sens = +e.target.value; $('sensV').textContent = dk1(S.sens); e.target.setAttribute('aria-valuetext', dk1(S.sens) + ' procent'); save(); };
  $('keep').onchange = (e) => { S.keepDays = Math.max(1, +e.target.value || 10); save(); $('keepNote').textContent = S.keepDays; };
  $('wipe').onclick = async (e) => {
    const b = e.target;
    const un = (await listClips()).filter((c) => !c.cloud).length;
    if (!confirm2(b, un ? `Tryk igen: ${un} klip er ikke sendt til skyen og går tabt` : 'Tryk igen for at slette alle klip')) return;
    for (const c of await listClips()) await delClip(c.id);
    await kcClear();
    b.textContent = 'Klippene er slettet på denne enhed'; toast('Klip, der er sendt til skyen, ligger der stadig'); setRec();
  };
  $('testFile').onchange = (e) => { const f = e.target.files[0]; if (f) { show('live'); startCamera(f); } };
  $('newPin').onclick = pinChange;
}
// Opsætning af bånd: til/fra, hvem der har hvilket bånd, og resultatet af en prøve
function bdSetup() {
  const el = $('bdSec'); if (!el || !window.Baand) return;
  const opt = (g) => '<option value="0">Ingen</option>' + S.roster.filter((r) => r.name || r.n === g).map((r) => `<option value="${r.n}"${r.n === g ? ' selected' : ''}>${esc(ciName(r.n))}</option>`).join('');
  const sw = (c) => `<i class="bd" aria-hidden="true">${['W', ...c, 'W'].map((l) => `<u class="bd${l}"></u>`).join('')}</i>`;
  el.innerHTML = `<h3>Farvebånd (prøve)</h3>
    <div class="row"><button id="bdBtn" class="${S.baand ? 'on' : ''}" aria-pressed="${S.baand}">${S.baand ? 'Til' : 'Fra'}</button></div>
    <p class="muted">Kameraet læser farverne på båndet lige efter landingen og foreslår et navn. Du godkender selv. Er det i tvivl, står klippet som ukendt. Skilte læses ikke under spring, mens bånd er slået til.</p>
    ${S.baand ? `<label>Båndet sidder på</label>
    <div class="seg" id="bdSeg" role="group" aria-label="Båndet sidder på"><button data-a="0" class="${S.baandArm ? '' : 'on'}" aria-pressed="${!S.baandArm}">Læggen</button><button data-a="1" class="${S.baandArm ? 'on' : ''}" aria-pressed="${S.baandArm}">Overarmen</button></div>
    <p class="muted">${bdDay() ? 'I dag gælder kun de bånd, der er tjekket ind. Listen her bruges de dage, ingen tjekker ind.' : 'Vælg, hvem der har hvilket bånd. Bytter pigerne bånd, så brug Indtjekning ved træningens start.'}</p>
    <div class="bdList">${Baand.CODES.map((c, i) => `<label>${sw(c)}<span>Bånd ${i + 1}<small>${[...c].map((l) => Baand.NAME[l]).join(', ')}</small></span><select data-bd="${i + 1}" aria-label="Bånd ${i + 1}">${opt(+S.baandMap[i + 1] || 0)}</select></label>`).join('')}</div>
    <div class="row"><button id="bdTest" class="${S.baandTest ? 'on' : ''}" aria-pressed="${S.baandTest}">Skjul forslag (prøve)</button></div>
    ${bdTimes.length > 9 ? `<p class="muted">Læsetakt: ${dk1((bdTimes.length - 1) / (bdTimes[bdTimes.length - 1] - bdTimes[0]))} billeder i sekundet. Under 4 giver flere ukendte.</p>` : ''}
    <p class="muted" id="bdRes" role="status">Under en prøve navngiver du alle klip uden at se forslagene. Her står så, hvor mange der var rigtige.</p>` : ''}`;
  $('bdBtn').onclick = () => { S.baand = !S.baand; bdHist.length = 0; bdRecent.length = 0; save(); bdSetup(); };
  if (!S.baand) return;
  $('bdSeg').onclick = (e) => { const b = e.target.closest('button'); if (b) { S.baandArm = b.dataset.a === '1'; bdTimes.length = 0; save(); bdSetup(); } };
  $('bdTest').onclick = () => { S.baandTest = !S.baandTest; save(); bdSetup(); };
  el.querySelectorAll('[data-bd]').forEach((x) => (x.onchange = () => {
    const g = +x.value; for (const k of Object.keys(S.baandMap)) if (g && +S.baandMap[k] === g) delete S.baandMap[k]; // én gymnast = ét bånd
    if (g) S.baandMap[x.dataset.bd] = g; else delete S.baandMap[x.dataset.bd];
    save(); bdSetup();
  }));
  liveClips().then((l) => {
    const p = $('bdRes'), o = bdScore(l), n = o.ok + o.bad; if (!p || !n) return;
    p.textContent = `Forslag holdt op mod dine navne: ${o.ok} rigtige, ${o.bad} forkerte, ${o.none} uden forslag${o.wait ? `, ${o.wait} forslag på klip uden navn` : ''}. Mindst ${Math.floor(binLow(o.ok, n) * 100)} % rigtige (95 % sikkerhed).`;
  }).catch(() => {});
}
// Skift trænerkode: kræver den nuværende kode, og den nye gælder først, når der trykkes Gem.
function pinChange() {
  const box = $('pinChg'), q = (sel) => box.querySelector(sel);
  box.innerHTML = `<form novalidate style="display:grid;gap:var(--s3);max-width:380px">
    <label>Nuværende kode ${pinInput('pcOld', 'Nuværende trænerkode')}</label>
    <label>Ny kode (6 cifre) ${pinInput('pcNew', 'Ny trænerkode', true)}</label>
    <label>Skriv den nye kode igen ${pinInput('pcRep', 'Gentag ny trænerkode', true)}</label>
    <div class="row"><button class="acc">Gem ny kode</button><button type="button" class="ghost pinEye" aria-pressed="false">Vis</button><button type="button" class="pcNo">Annullér</button></div>
    <p class="err pcErr"></p></form>`;
  pinEye(box);
  const err = q('.pcErr');
  q('.pcNo').onclick = () => renderSetup();
  q('form').onsubmit = async (e) => {
    e.preventDefault();
    if ((S.pinLock || 0) > Date.now()) { err.textContent = pinLockMsg(); return; }
    if ((await sha(q('.pcOld').value.trim())) !== S.trainerHash) { err.textContent = pinFail(); q('.pcOld').value = ''; return; }
    S.pinFails = 0; S.pinLock = 0;
    const v = q('.pcNew').value.trim(), m = pinNewErr(v, q('.pcRep').value.trim());
    if (m) { save(); err.textContent = m; return; }
    S.trainerHash = await sha(v); S.trainerHashAt = Date.now(); save(); pinPush();
    renderSetup(); toast(cloudTrainer ? 'Trænerkoden er skiftet på alle dine enheder' : 'Trænerkoden er skiftet');
  };
  q('.pcOld').focus();
}

// ---------- Skyen (Supabase) ----------
// Klip sendes op, så gymnasterne kan se deres egne spring hjemme. Kun godkendte trænere kan uploade og se alt.
const SUPA_URL = 'https://njunnxxyidmycxgspybd.supabase.co';
const SUPA_KEY = 'sb_publishable_z_WF_jwdJPo0_G_gaenMvg_YcBs8GEx';
let sb = null, cloudUser = null, cloudTrainer = false, cloudBusy = false;
// Netværks- og serverfejl må ikke ligne et afslag ("forkert kode", "ikke godkendt").
const NET_OFF = 'Ingen forbindelse til internettet. Tjek wifi og prøv igen.';
const NET_DOWN = 'Serveren svarer ikke lige nu. Prøv igen om lidt.';
function netMsg(e, status) {
  const st = num(status ?? e?.status);
  if (!navigator.onLine) return NET_OFF;
  if (st >= 500 || st === 408) return NET_DOWN;
  if (e?.name === 'AbortError' || e?.name === 'TimeoutError' || e?.name === 'AuthUnknownError') return NET_DOWN;
  if (e && (e.name === 'AuthRetryableFetchError' || e.name === 'TypeError' || /failed to fetch|fetch failed|networkerror|network request|load failed|internet/i.test(String(e.message || '')))) return st ? NET_DOWN : NET_OFF;
  return null;
}
let cloudNet = null, cloudTry = 0, cloudRetryT = null; // netværksfejl ved tjek af trænerkontoen: prøv igen af sig selv
try { sb = window.supabase.createClient(SUPA_URL, SUPA_KEY, { auth: { persistSession: true, autoRefreshToken: true } }); } catch { sb = null; }
async function cloudCheck() {
  if (!sb) return;
  clearTimeout(cloudRetryT);
  let nm = null;
  try {
    const { data, error: se } = await sb.auth.getSession();
    nm = se ? netMsg(se) : null;
    if (!nm) {
      cloudUser = data?.session?.user || null;
      if (!cloudUser) cloudTrainer = false;
      else {
        const r = await sb.from('trainers').select('user_id, pin_hash, pin_at').eq('user_id', cloudUser.id).maybeSingle();
        nm = r.error ? netMsg(r.error, r.status) || (r.status ? null : NET_OFF) : null;
        if (!nm) { cloudTrainer = !!r.data; if (r.data) pinFromCloud(r.data); } // ved netværksfejl beholdes det, vi vidste i forvejen
      }
    }
  } catch (e) { nm = netMsg(e) || NET_DOWN; }
  if (cloudUser || S.trainerHash) migDel(); // en trænerenhed husker aldrig en gymnast
  const changed = cloudNet !== nm;
  cloudNet = nm;
  if (changed && !(view === 'setup' && trainerOk)) renderCloud(); // fx login-boksen på kodeskærmen
  if (nm) cloudRetryT = setTimeout(cloudCheck, Math.min(60000, 2000 * 2 ** cloudTry++)); // 2, 4, 8 … 60 s
  else cloudTry = 0;
  if (view === 'setup' && trainerOk) renderCloud();
  if ((view === 'setup' || view === 'clips' || view === 'data') && !trainerOk && cloudTrainer && !$(view).querySelector('[data-keep]') && !$(view).querySelector('.pinIn')?.value) show(view); // ikke midt i trænerlogin/ny kode
  if (cloudTrainer) { juLater(); cloudRetry(); rosterPull(); }
}
// Trænerkoden følger trænerloginet: kun koden som hash gemmes i skyen (trainers.pin_hash). Nyeste ændring vinder.
const HASH_OK = /^[0-9a-f]{64}$/;
async function pinPush() {
  if (!sb || !cloudTrainer || !HASH_OK.test(S.trainerHash || '')) return;
  if (!S.trainerHashAt) { S.trainerHashAt = Date.now(); save(); }
  try { await sb.rpc('set_trainer_pin', { p_hash: S.trainerHash, p_at: new Date(S.trainerHashAt).toISOString() }); } catch {}
}
function pinFromCloud(row) {
  if (!row) return;
  const at = row.pin_at ? Date.parse(row.pin_at) || 0 : 0;
  if (HASH_OK.test(row.pin_hash || '') && row.pin_hash !== S.trainerHash && (!S.trainerHash || at > (S.trainerHashAt || 0))) {
    const had = !!S.trainerHash;
    S.trainerHash = row.pin_hash; S.trainerHashAt = at; save();
    toast(had ? 'Trænerkoden er opdateret fra dit trænerlogin' : 'Trænerkoden er hentet fra dit trænerlogin');
  } else if (S.trainerHash && row.pin_hash !== S.trainerHash) pinPush(); // denne enhed har den nyeste kode
}
const codeHash = async (n, code) => {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`springklip:${n}:${code}`));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
};
// Pigernes koder bor i skyen og er låst: kun et bevidst tryk på "Ny kode" (funktionen new_gymnast_code i Supabase)
// kan ændre en kode. Enhederne henter bare listen. Trænere må kun rette navne direkte.
let trainerPin = null; // bruges ikke længere til koder, men nulstilles ved lås
let codeLock = false, setupPulled = false;
async function rosterPull() {
  if (!cloudTrainer) return false;
  const { data, error } = await sb.from('gymnasts').select('n, name, code').order('n');
  if (error || !data) return false;
  if (!data.length) {
    for (const g of S.roster) await sb.rpc('new_gymnast_code', { p_n: g.n });
    const again = await sb.from('gymnasts').select('n, name, code').order('n');
    if (again.error || !again.data) return false;
    data.push(...again.data);
  }
  const before = JSON.stringify(S.roster);
  // navne, der er skrevet her uden net: send dem nu, og lad dem ikke blive overskrevet af skyens gamle
  for (const [n, name] of Object.entries(S.nameQ && typeof S.nameQ === 'object' ? S.nameQ : {})) {
    const r = data.find((x) => x.n === +n); if (r) r.name = name;
    const { error: e } = await lim(sb.from('gymnasts').update({ name, updated_at: new Date().toISOString() }).eq('n', +n)); if (!e && S.nameQ[n] === name) delete S.nameQ[n];
  }
  S.roster = data.filter((r) => r && num(r.n) > 0).map((r) => ({ n: num(r.n), name: String(r.name || ''), code: String(r.code || '') }));
  S.rosterLinked = true; save();
  if (JSON.stringify(S.roster) !== before && view === 'setup' && trainerOk) renderSetup();
  return true;
}
const rosterLink = () => rosterPull();
async function cloudName(g) {
  const later = () => { S.nameQ = { ...(S.nameQ || {}), [g.n]: g.name }; save(); };
  if (!cloudTrainer) { if (S.rosterLinked) later(); return; }
  const { error } = await lim(sb.from('gymnasts').update({ name: g.name, updated_at: new Date().toISOString() }).eq('n', g.n));
  if (error) { later(); toast('Navnet er gemt her og sendes, når der er net'); } else if (S.nameQ && g.n in S.nameQ) { delete S.nameQ[g.n]; save(); }
}
async function cloudNewCode(n) {
  const { data, error } = await sb.rpc('new_gymnast_code', { p_n: n });
  if (error || !data) { toast('Kunne ikke lave ny kode i skyen'); return null; }
  return data;
}
const upNow = new Set(); // klip, der er ved at blive sendt op (nyt klip og cloudRetry må ikke sende det samme to gange)
async function cloudUpload(c) {
  if (!cloudTrainer || !c.blob || c.cloud || upNow.has(c.id)) return false;
  upNow.add(c.id);
  try {
    const ext = c.blob.type.includes('mp4') ? 'mp4' : 'webm';
    const path = `${c.id}.${ext}`;
    const up = await sb.storage.from('clips').upload(path, c.blob, { contentType: c.blob.type, upsert: true, cacheControl: '31536000' });
    if (up.error) return false;
    // klippet kan være slettet eller tildelt en gymnast, mens det blev sendt op (det tager tid på hallens net): brug det nyeste
    let cur = await getClip(c.id);
    if (!cur) { await cloudDel(c.id, path).catch(() => delQAdd([c.id], path)); return false; } // slettet imens: må ikke dukke op igen i skyen
    const row = { id: c.id, g: cur.g || 0, at: new Date(c.at).toISOString(), dur: c.dur, path, thumb: c.thumb, d: c.d || null };
    let ins = await sb.from('clips').upsert({ ...row, tag: cur.tag ?? null });
    if (ins.error) ins = await sb.from('clips').upsert(row); // skyen kender (endnu) ikke kolonnen tag
    if (ins.error) return false;
    cur = await getClip(c.id);
    if (!cur) { await cloudDel(c.id, path).catch(() => delQAdd([c.id], path)); return false; }
    let sent = row.g;
    if ((cur.g || 0) !== sent) { sent = cur.g || 0; await sb.from('clips').update({ g: sent }).eq('id', c.id); } // tildelt lige nu
    // læs og skriv i samme transaktion, så en samtidig tildeling (setClipG) ikke bliver overskrevet
    const fin = await tx('readwrite', async (s) => { const x = await reqP(s.get(c.id)); if (x) { x.cloud = true; x.path = path; s.put(x); } return x || null; });
    // slettet eller navngivet igen, mens skyen svarede (langsomt net): setClipG/delAny så ikke klippet som "i skyen" endnu
    if (!fin) { await cloudDel(c.id, path).catch(() => delQAdd([c.id], path)); return false; }
    if ((fin.g || 0) !== sent) await sb.from('clips').update({ g: fin.g || 0 }).eq('id', c.id);
    return true;
  } catch (e) { console.warn('upload', e); return false; }
  finally { upNow.delete(c.id); }
}
async function cloudRetry() {
  if (!cloudTrainer || cloudBusy) return;
  cloudBusy = true;
  try {
    await nameFlush(); await delResume();
    if (Object.values(jumps).some((x) => !x.s) && juCloud !== false) juLater();
    const waiting = (await listClips()).filter((c) => !c.cloud);
    for (const m of waiting) { const c = await getClip(m.id); if (c?.blob) { await Promise.race([cloudUpload(c), sleep(180_000)]); upNow.delete(m.id); } } // et opkald, der hænger, må ikke spærre for resten
  } catch {}
  cloudBusy = false;
}
setInterval(cloudRetry, 60_000);
// Skyen rydder selv op hver nat efter CLOUD_KEEP dage (funktionen cleanup). Enhederne gør det ikke: keepDays gælder kun enheden selv,
// ellers kunne én enhed med "1 dag" slette hele holdets klip.
const CLOUD_KEEP = 10;
function renderCloud(el) {
  el = el || document.querySelector('.view:not([hidden]) .cloudSec');
  if (!el) return;
  document.querySelectorAll('.cloudSec').forEach((o) => { if (o !== el) o.innerHTML = ''; }); // kun ét loginfelt i siden ad gangen
  if (!sb) { el.innerHTML = '<h3>Skyen</h3><p class="muted">Forbindelsen til skyen kunne ikke startes.</p>'; return; }
  if (cloudNet && !cloudTrainer) {
    el.innerHTML = `<h3>Skyen</h3><p class="muted">${esc(cloudNet)} Siden prøver igen af sig selv.</p>
       <div class="row"><button id="cAgain">Prøv igen</button></div>`;
    $('cAgain').onclick = () => { cloudTry = 0; cloudCheck(); };
    return;
  }
  if (!cloudUser) {
    el.innerHTML = `<h3>Skyen: så gymnasterne kan se deres spring hjemme</h3>
      <p class="muted">Log ind med trænerlogin. Så bliver hvert klip sendt op automatisk, og gymnasterne kan se deres egne på <b>williamamaru.github.io/springklip/#mine</b> med deres kode.</p>
      <form id="cloudF" class="row" style="align-items:stretch">
        <input id="cEmail" type="text" inputmode="email" autocomplete="username" placeholder="E-mail" aria-label="E-mail" style="flex:1 1 220px">
        <input id="cPass" type="password" autocomplete="current-password" placeholder="Adgangskode" aria-label="Adgangskode" style="flex:1 1 180px">
        <button class="acc" id="cIn">Log ind</button><button type="button" id="cUp">Opret trænerlogin</button>
      </form><p class="err" id="cErr"></p>`;
    const go = async (signup) => {
      const email = $('cEmail').value.trim(), password = $('cPass').value;
      if (!email || password.length < 8) { $('cErr').textContent = 'Skriv e-mail og en adgangskode på mindst 8 tegn.'; return; }
      $('cErr').textContent = 'Et øjeblik …';
      let r;
      try { r = signup ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } }) : await sb.auth.signInWithPassword({ email, password }); }
      catch (e) { r = { error: e }; }
      const nm = r.error && netMsg(r.error);
      if (nm) { $('cErr').textContent = nm; return; }
      if (r.error) { $('cErr').textContent = signup ? 'Kunne ikke oprette: ' + r.error.message : 'Forkert e-mail eller adgangskode (eller e-mailen er ikke bekræftet endnu).'; return; }
      if (signup && !r.data.session) { $('cErr').textContent = 'Tjek din e-mail og tryk på linket for at bekræfte. Log derefter ind her.'; return; }
      cloudCheck();
    };
    $('cloudF').onsubmit = (e) => { e.preventDefault(); go(false); };
    $('cUp').onclick = () => go(true);
    return;
  }
  const lockWarn = '';
  el.innerHTML = cloudTrainer
    ? `<h3>Skyen: forbundet</h3>${lockWarn}<p class="muted">Logget ind som ${esc(cloudUser.email)}. Nye klip bliver sendt op automatisk. Gymnasterne ser deres egne på <b>williamamaru.github.io/springklip/#mine</b>.</p>
       <div class="row"><button id="cSync">Hent navne, og send manglende klip</button><button class="ghost" id="cOut">Log ud af skyen</button></div><p class="muted" id="cMsg"></p>`
    : `<h3>Skyen: venter på godkendelse</h3><p class="muted">Logget ind som ${esc(cloudUser.email)}, men kontoen er ikke godkendt som træner endnu. Når den er godkendt, så tryk "Tjek igen".</p>
       <div class="row"><button id="cAgain">Tjek igen</button><button class="ghost" id="cOut">Log ud af skyen</button></div>`;
  $('cOut').onclick = async () => {
    const n = (await listClips()).filter((c) => !c.cloud).length;
    el.innerHTML = `<h3>Log ud af skyen</h3><p class="muted">Navne, koder, springdata og klip ligger også på denne enhed. Er det en enhed, andre bruger, så ryd den.${n ? ` <b class="warn">${n} klip er ikke sendt til skyen og går tabt, hvis du rydder.</b>` : ''}</p>
      <div class="row"><button class="acc" id="oKeep">Log ud</button><button class="bad" id="oWipe">Log ud og ryd enheden</button><button class="ghost" id="oNo">Annullér</button></div><p class="err" id="oErr"></p>`;
    const out = async () => { let e = null; try { e = (await sb.auth.signOut({ scope: 'local' }))?.error; if (e && !(await sb.auth.getSession()).data?.session) e = null; } catch (x) { e = x; } /* kun denne enhed: ellers logges hallens iPad også ud og holder op med at sende klip */ if (e) { $('oErr').textContent = 'Kunne ikke logge ud. Tjek internettet, og prøv igen.'; return false; } cloudUser = null; cloudTrainer = false; return true; };
    $('oNo').onclick = () => renderCloud();
    $('oKeep').onclick = async () => { if (await out()) renderCloud(); };
    $('oWipe').onclick = async (e) => {
      if (!confirm2(e.target, 'Tryk igen: log ud og ryd', 'bad') || !(await out())) return;
      for (const c of await listClips()) await delClip(c.id);
      await kcClear(); jumps = {}; S.nameQ = {}; S.roster = []; S.rosterLinked = false; S.checkin = null; save();
      try { const d = await holdChDb(), t = d.transaction('ch', 'readwrite'); t.objectStore('ch').clear(); await new Promise((r) => { t.oncomplete = t.onerror = t.onabort = r; }); } catch {} // deleteDatabase venter på vores egen forbindelse
      [JU_KEY, JU_NO, DQ, NQ, MIG, 'springklip.maal'].forEach((k) => { try { localStorage.removeItem(k); } catch {} });
      location.reload();
    };
  };
  if ($('cAgain')) $('cAgain').onclick = cloudCheck;
  if ($('cSync')) $('cSync').onclick = async () => { $('cMsg').textContent = 'Henter og sender …'; await rosterPull(); await cloudRetry(); $('cMsg').textContent = 'Færdig.'; };
}
addEventListener('online', () => { if (cloudNet) { cloudTry = 0; cloudCheck(); } });
if (sb) sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') setTimeout(cloudCheck, 0); });

// Trænerpanelet låses efter 5 min uden tryk i Klip/Opsætning. Tryk på Live (af alle, der går forbi) tæller ikke.
// Er tiden gået, mens enheden sov, låses der, før trykket får lov at gøre noget.
const trainerOld = () => trainerOk && Date.now() - trainerT > TRAINER_GRACE;
const trainerTouch = (e) => {
  if (trainerOld()) { e.preventDefault(); e.stopImmediatePropagation(); lockTrainer(); return; }
  if (trainerOk && (view === 'clips' || view === 'setup' || view === 'data')) trainerT = Date.now();
};
const wakeCheck = () => { if (document.hidden) return; if (trainerOld()) lockTrainer(); mineCheck(); };
document.addEventListener('visibilitychange', wakeCheck); addEventListener('pageshow', wakeCheck);
document.addEventListener('pointerdown', trainerTouch, true);
document.addEventListener('keydown', trainerTouch, true);
setInterval(() => { if (trainerOld()) lockTrainer(); mineCheck(); }, 10_000);

// ---------- Status ----------
let toastT = null;
function toast(msg) {
  const t = $('toast'); t.hidden = false; t.textContent = msg; // synlig før teksten skiftes, så skærmlæsere læser den op
  clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3500);
}
const toastOff = (msg) => { const t = $('toast'); if (t.textContent === msg) t.hidden = true; }; // ventebesked væk, så snart ventetiden er slut
let todayCount = 0;
async function setRec() {
  $('recDot').classList.toggle('on', running);
  const start = new Date(); start.setHours(0, 0, 0, 0);
  // tælles via indekset: at hente alle klip (med video og miniaturer) hvert 5. sekund belaster iPad'en over en lang træning
  try { todayCount = await tx('readonly', (s) => reqP(s.index('at').count(IDBKeyRange.lowerBound(start.getTime())))); } catch {}
  const off = camStuck() ? ', intet billede fra kameraet' : storeFull ? ', lageret er fuldt' : S.clipOn === false ? ', klip slået fra' : !preset().zones.length ? ', intet felt, gemmer ikke spring' : '';
  $('recTxt').innerHTML = running ? `${off ? 'Live' : 'Optager'}<b class="warn">${off.replace(/^, /, '')}</b> <span class="long">${todayCount} klip i dag</span>` : `Kamera slukket${off} <span class="long">${todayCount} klip i dag</span>`;
  $('recDot').classList.toggle('on', running && !off);
  // kan læses på afstand, også når bjælken er skjult eller i fuld skærm
  const bd = $('stBadge'); bd.hidden = !running; bd.classList.toggle('no', !!off); bd.textContent = off ? `GEMMER IKKE${off}`.replace(', gemmer ikke spring', '') : `Optager, ${todayCount} klip`;
}
setInterval(setRec, 5000);

$('startCam').onclick = () => startCamera();
$('keepNote').textContent = S.keepDays;
if (!navigator.mediaDevices?.getUserMedia) $('camErr').textContent = 'Denne browser kan ikke bruge kameraet. Brug Safari på iPad eller Chrome.';
pruneOld().catch(() => {}); setInterval(() => pruneOld().catch(() => {}), 6 * 36e5);
for (const id of Object.keys(delQ())) { delPend.add(id); delRes.add(id); }
setTimeout(delResume, 1500); setTimeout(delResume, UNDO_MS + 6000);
setRec();
cloudCheck();
syncClipUI();
// gymnaster får linket .../#mine og ser kun "Mine spring"
if (location.hash === '#mine') {
  document.body.classList.add('gymnast');
  show('mine');
}
// skift mellem #mine og trænersiden i samme fane (fx ved at rette adressen): indlæs siden forfra i den rigtige tilstand
addEventListener('hashchange', () => { if ((location.hash === '#mine') !== document.body.classList.contains('gymnast')) location.reload(); });

// Flere faner: skriver en anden fane opsætningen, læses de ændrede felter ind her, så denne fane ikke overskriver dem senere
addEventListener('storage', (e) => {
  if (e.key !== KEY || !e.newValue) return;
  let o; try { o = JSON.parse(e.newValue); } catch { return; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return;
  const own = new Set(['facing', 'engine', 'fps']); // hører til den enkelte fane/enhed
  const ch = [];
  for (const k of Object.keys(o)) {
    if (own.has(k) || JSON.stringify(o[k]) === JSON.stringify(S[k])) continue;
    if (k === 'roster' && !Array.isArray(o[k])) continue;
    if (k === 'presets' && !(Array.isArray(o[k]) && o[k].length)) continue;
    if (k === 'checkin' && o[k] && (typeof o[k] !== 'object' || !o[k].map || typeof o[k].map !== 'object')) continue;
    S[k] = o[k]; ch.push(k);
  }
  if (!ch.length) return;
  sanitizeS(); // samme kontrol som ved opstart (fx data fra en fane med en ældre version)
  try {
    if (ch.some((k) => k === 'delays' || k === 'delay' || k === 'views')) { if (sel >= S.views) sel = 0; if (ch.includes('views')) resetLags(); for (const b of $('layoutSeg').children) b.classList.toggle('on', +b.dataset.n === S.views); }
    if (ch.some((k) => k === 'presets' || k === 'pi')) syncPresetUI();
    if (ch.some((k) => k === 'delay' || k === 'delays')) syncDelayUI();
    if (ch.includes('checkin')) { syncCiBtn(); ciRender(); }
    if (ch.includes('fill')) $('fillBtn').setAttribute('aria-pressed', S.fill);
    const a = document.activeElement;
    if (ch.some((k) => k === 'roster' || k === 'keepDays' || k === 'sens') && trainerOk && $('setupWrap').querySelector('#sens') && !(a && a.closest && a.closest('#setupWrap') && /INPUT/.test(a.tagName))) renderSetup();
  } catch {}
  toast('Opdateret fra en anden fane');
});

// Ny version: GitHub gemmer siden i op til 10 minutter. Siden tjekker selv og tilbyder at opdatere.
const APP_VERSION = '20261225110000';
async function checkVersion() {
  try {
    const r = await fetch('version.txt?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const v = (await r.text()).trim();
    if (v && v !== APP_VERSION && !$('updBar')) {
      const b = document.createElement('button');
      b.id = 'updBar'; b.className = 'acc';
      b.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:30;box-shadow:0 4px 18px #0008';
      b.textContent = 'Ny version af Springklip. Tryk for at opdatere';
      b.onclick = async () => { b.textContent = 'Opdaterer …'; try { await fetch('index.html', { cache: 'reload' }); await fetch('app.js?v=' + v, { cache: 'reload' }); } catch {} location.reload(); };
      document.body.appendChild(b);
    }
  } catch {}
}
checkVersion(); setInterval(checkVersion, 5 * 60 * 1000);

// Ny motor (tilvalg under Opsætning): billederne gemmes som H.264-video i stedet for enkelte JPEG-billeder.
// Komprimering og afkodning klares af enhedens videochip (WebCodecs), så hovedtråden har mindre at lave,
// og bufferen fylder ca. 1/4. Klip laves direkte af de gemte videostykker uden at blive optaget igen.
let ENG = 'jpeg'; // den motor, der kører lige nu
const H = { codec: '', enc: null, cfg: null, w: 0, h: 0, kt: -1e9, seq: 0, dropped: 0, bytes: 0 };
// 60 får 4,5 Mbit/s mod 3,5 ved 30: nabobillederne ligner hinanden mere, så det dobbelte er ikke nødvendigt, og et klip vokser kun ca. 30 %.
const H_BITRATE = { 30: 3_500_000, 60: 4_500_000 };
const H_KEY = 0.985; // nøglebillede hvert sekund målt i tid (ikke antal), så spoling og klip kan starte tæt på det ønskede sted ved både 30 og 60
const H_KEEP = 120; // sekunder i bufferen ud over den største forsinkelse: ved 39 s bliver det 159 s = ca. 70 MB (30) eller 90 MB (60)
const H_MAXB = 200e6; // loft i byte
const h264Cfg = (codec, w, h, fps) => ({ codec, width: w, height: h, bitrate: H_BITRATE[fps], framerate: fps, latencyMode: 'realtime', avc: { format: 'avc' } });
const HP = [0, 1, 2, 3].map(() => ({ dec: null, next: -1, cfg: null, q: [], cur: null, seekTs: -1 }));

function h264Possible() { return 'VideoEncoder' in window && 'VideoDecoder' in window && 'VideoFrame' in window && 'EncodedVideoChunk' in window; }
async function h264Probe(fps) {
  if (!h264Possible()) return false;
  for (const codec of ['avc1.4d0028', 'avc1.42e028', 'avc1.640028', 'avc1.42001f']) {
    if (fps === 60 && codec.endsWith('1f')) continue; // niveau 3.1 rækker kun til 720p ved 30
    try {
      const e = await VideoEncoder.isConfigSupported(h264Cfg(codec, 1280, 720, fps));
      const d = await VideoDecoder.isConfigSupported({ codec, codedWidth: 1280, codedHeight: 720 });
      if (e.supported && d.supported) { H.codec = codec; return true; }
    } catch {}
  }
  return false;
}
function h264Config() {
  try { if (H.enc && H.enc.state !== 'closed') H.enc.close(); } catch {}
  H.cfg = null; H.kt = -1e9;
  H.enc = new VideoEncoder({
    output: (chunk, meta) => {
      FQ.out++;
      // samme opsætning som før (fx efter skift fra 60 til 30): behold objektet, så klip og afspilning går hen over skiftet
      if (meta && meta.decoderConfig && !sameCfg(H.cfg, meta.decoderConfig)) H.cfg = { ...meta.decoderConfig, codedWidth: meta.decoderConfig.codedWidth || H.w, codedHeight: meta.decoderConfig.codedHeight || H.h };
      if (!H.cfg) return;
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      addFrame(chunk.timestamp / 1e6, null, { key: chunk.type === 'key', data, cfg: H.cfg, seq: H.seq++ });
    },
    error: (e) => h264Fail('Videochippen gav en fejl: ' + (e && e.message ? e.message : e)),
  });
  H.w = CAP_W; H.h = CAP_H;
  H.enc.configure(h264Cfg(H.codec, H.w, H.h, capFps()));
}
function sameCfg(a, b) {
  if (!a || a.codec !== b.codec || (b.codedWidth && b.codedWidth !== a.codedWidth) || (b.codedHeight && b.codedHeight !== a.codedHeight)) return false;
  const u = (d) => (!d ? new Uint8Array(0) : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d));
  const x = u(a.description), y = u(b.description);
  return x.length === y.length && x.every((v, i) => v === y[i]);
}
// skift af takt i samme encoder: bufferen beholdes, og næste billede bliver et nøglebillede
function h264Rate() {
  if (ENG !== 'h264' || !H.enc || H.enc.state !== 'configured') return;
  try { H.enc.configure(h264Cfg(H.codec, H.w, H.h, capFps())); H.kt = -1e9; } catch (e) { console.warn('takt', e); }
}
function h264Encode(t) {
  if (!H.enc || H.enc.state === 'closed' || H.w !== CAP_W || H.h !== CAP_H) h264Config();
  if (H.enc.encodeQueueSize > 3) { H.dropped++; return; } // chippen er bagud: spring et billede over i stedet for at hobe op
  capX.drawImage(cam, 0, 0, CAP_W, CAP_H);
  let vf = null;
  try {
    vf = new VideoFrame(capC, { timestamp: Math.round(t * 1e6) });
    const key = t - H.kt >= H_KEY || t < H.kt;
    H.enc.encode(vf, { keyFrame: key });
    if (key) H.kt = t;
    FQ.enc++;
  } catch (e) { h264Fail('Kunne ikke komprimere: ' + e.message); }
  finally { if (vf) vf.close(); }
}
function h264Fail(msg) {
  if (ENG !== 'h264') return;
  console.warn(msg);
  ENG = 'jpeg';
  try { H.enc && H.enc.close(); } catch {}
  H.enc = null;
  for (let i = 0; i < 4; i++) hpDrop(i);
  ring = []; lockFrom = null;
  for (let i = 0; i < 4; i++) if (pv[i].paused) pv[i] = pvNew(); // pausens billede findes ikke længere
  toast('Den nye motor virker ikke på denne enhed. Skifter til standardmotoren.');
}

// ---------- Afspilning: én afkoder pr. billede (A-D) ----------
function hpDrop(i) {
  const p = HP[i];
  try { if (p.dec && p.dec.state !== 'closed') p.dec.close(); } catch {}
  p.dec = null; p.next = -1; p.cfg = null; p.seekTs = -1;
  for (const f of p.q) f.close();
  p.q = [];
  if (p.cur) { p.cur.close(); p.cur = null; }
  if (vs[i]) vs[i].cur = null;
}
function hpSeek(p, k) {
  const f = ring[k];
  try {
    if (!p.dec || p.dec.state === 'closed') {
      p.dec = new VideoDecoder({
        output: (fr) => { p.q.push(fr); while (p.q.length > 12) { const x = p.q.shift(); p.lo = x.timestamp + 1; x.close(); } },
        error: (e) => { console.warn('afkoder', e); p.dec = null; p.next = -1; },
      });
      p.cfg = null;
    } else p.dec.reset();
    if (p.cfg !== f.cfg) { p.dec.configure(f.cfg); p.cfg = f.cfg; } else p.dec.configure(f.cfg);
  } catch (e) { console.warn(e); p.dec = null; p.next = -1; return; }
  for (const fr of p.q) fr.close();
  p.q = [];
  p.next = f.seq;
  p.lo = Math.round(f.t * 1e6); // det ældste billede, afkoderen stadig kan nå uden at starte forfra
}
// Det billede, der skal vises i billede i ved tiden t (eller det seneste, hvis det rigtige ikke er klar endnu)
function h264Frame(i, t) {
  const p = HP[i];
  if (!ring.length || !ring[0].data) return p.cur;
  const idx = findFrame(t);
  if (idx < 0) return p.cur;
  const base = ring[0].seq, tgt = ring[idx].seq, tUs = Math.round(ring[idx].t * 1e6);
  const curTs = p.cur ? p.cur.timestamp : -1;
  const broken = !p.dec || p.dec.state === 'closed' || p.next < base || p.next - base > ring.length;
  const nf = broken ? null : ring[Math.min(p.next - base, ring.length - 1)];
  const ahead = !!nf && ring[idx].t - nf.t >= 1.5; // langt foran (målt i tid, så det passer ved både 30 og 60): hop i stedet for at afkode alt imellem
  const behind = p.next >= 0 && tUs < p.lo; // spolet tilbage (også kun ét billede)
  if (broken || ahead || behind) {
    // mens en tilbagespoling stadig afkodes, ventes der, så hurtig træk ikke starter forfra hele tiden
    if (!broken && p.seekTs >= 0 && p.dec.decodeQueueSize > 0) return p.cur;
    let k = idx;
    while (k > 0 && !ring[k].key) k--;
    if (!ring[k].key) return p.cur;
    hpSeek(p, k);
    p.seekTs = tUs;
    if (!p.dec) return p.cur;
  }
  if (p.seekTs > tUs) p.seekTs = tUs; // fingeren er trukket længere tilbage, mens der afkodes: det er nu dér, der skal landes
  const lead = p.lead || 4;
  // fød afkoderen et par billeder foran det, der skal vises
  while (p.next <= tgt + lead && p.next - base < ring.length && p.dec.decodeQueueSize < 10) {
    const f = ring[p.next - base];
    try { p.dec.decode(new EncodedVideoChunk({ type: f.key ? 'key' : 'delta', timestamp: Math.round(f.t * 1e6), data: f.data })); }
    catch (e) { console.warn(e); p.next = -1; return p.cur; }
    p.next++;
  }
  // vælg det nyeste afkodede billede, der ikke ligger efter t
  let pick = -1;
  for (let k = 0; k < p.q.length; k++) if (p.q[k].timestamp <= tUs + 2000) pick = k;
  if (pick >= 0) {
    const fr = p.q[pick];
    for (let k = 0; k < pick; k++) p.q[k].close();
    p.q.splice(0, pick + 1);
    // efter et hop vises mellembilleder kun, hvis de er langt nærmere målet end det, der står nu (så billedet følger et hurtigt træk)
    if (p.seekTs >= 0 && fr.timestamp < p.seekTs - 2000 && !(p.cur && Math.abs(fr.timestamp - tUs) < Math.abs(curTs - tUs) / 2)) { p.lo = fr.timestamp + 1; fr.close(); }
    else { if (p.cur) p.cur.close(); p.cur = fr; p.lo = fr.timestamp; if (fr.timestamp >= p.seekTs - 2000) p.seekTs = -1; }
  }
  // nogle videochips holder billeder tilbage, til de har fået flere: står vi stille uden at nå målet, så fød lidt længere frem
  if ((!p.cur || p.cur.timestamp !== tUs) && !p.q.length && !p.dec.decodeQueueSize && p.next > tgt + lead) { if ((p.stall = (p.stall || 0) + 1) > 8) { p.stall = 0; p.lead = Math.min(10, lead + 2); } } else p.stall = 0;
  return p.cur;
}

// ---------- Klip: videostykkerne lægges direkte i en mp4-fil ----------
async function makeClip264(s, a, b) {
  let i0 = ring.findIndex((f) => f.t >= a);
  if (i0 < 0) return false;
  while (i0 > 0 && !ring[i0].key) i0--;
  while (i0 < ring.length && !ring[i0].key) i0++;
  const i1 = findFrame(b);
  if (i0 >= ring.length || i1 - i0 < 5) return false;
  const ch = ring.slice(i0, i1 + 1).filter((f) => f.cfg === ring[i0].cfg); // samme opsætning hele vejen
  const cfg = ch[0].cfg, t0 = ch[0].t;
  const mux = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: 'avc', width: cfg.codedWidth, height: cfg.codedHeight }, fastStart: 'in-memory', firstTimestampBehavior: 'offset' });
  ch.forEach((f, k) => {
    const ts = Math.round((f.t - t0) * 1e6);
    // sidste billede varer lige så længe som det forrige (1/30 eller 1/60 s)
    const nx = ch[k + 1] ? Math.round((ch[k + 1].t - t0) * 1e6) : ts + (k ? Math.round((f.t - ch[k - 1].t) * 1e6) : 33333);
    mux.addVideoChunkRaw(f.data, f.key ? 'key' : 'delta', ts, Math.max(1, nx - ts), k === 0 ? { decoderConfig: cfg } : undefined);
  });
  mux.finalize();
  const blob = new Blob([mux.target.buffer], { type: 'video/mp4' });
  const mid = ch.findIndex((f) => f.t >= (s.start + s.end) / 2);
  const thumb = await thumb264(ch, mid < 0 ? ch.length >> 1 : mid);
  const dur = ch[ch.length - 1].t - t0;
  const c = { id: s.id, d: s.d, at: s.wall, g: s.g || 0, tag: s.tag ?? null, ...bdMeta(s), dur: Math.round(dur * 10) / 10, thumb, blob, mime: 'video/mp4' };
  await putClip(c); refreshLists(); setRec(); cloudUpload(c);
  return true;
}
async function thumb264(ch, upto) {
  let last = null;
  const dec = new VideoDecoder({ output: (fr) => { if (last) last.close(); last = fr; }, error: () => {} });
  try {
    dec.configure(ch[0].cfg);
    for (let k = 0; k <= upto; k++) dec.decode(new EncodedVideoChunk({ type: ch[k].key ? 'key' : 'delta', timestamp: Math.round(ch[k].t * 1e6), data: ch[k].data }));
    await Promise.race([dec.flush(), sleep(3000)]); // flush kan hænge, hvis afkoderen bliver taget af systemet
  } catch {}
  try { dec.close(); } catch {}
  const c = document.createElement('canvas'); c.width = 320; c.height = 180;
  if (last) {
    const iw = last.displayWidth, ih = last.displayHeight, r = Math.max(320 / iw, 180 / ih);
    c.getContext('2d').drawImage(last, (320 - iw * r) / 2, (180 - ih * r) / 2, iw * r, ih * r);
    last.close();
  }
  return c.toDataURL('image/jpeg', 0.7);
}

// ---------- Analyse: luftid ----------
// Afsæt og landing markeres i afspilleren billede for billede. Målingerne gemmes kun på denne enhed (id → sekunder), aldrig i skyen.
const MA_MAX = 2.5; // sekunder: længere er ikke ét spring
const MA_KEY = 'springklip.maal', MA_KEEP = 60 * 864e5;
let maal = {};
function maLoad() {
  try {
    const o = JSON.parse(localStorage.getItem(MA_KEY) || '{}'); maal = {};
    if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (v && isFinite(v.a) && isFinite(v.b) && v.a >= 0 && v.b > v.a && v.b - v.a <= MA_MAX && v.w > Date.now() - MA_KEEP) maal[k.includes(':') ? k : 't:' + k] = { a: +v.a, b: +v.b, w: +v.w };
  } catch { maal = {}; }
}
maLoad();
addEventListener('storage', (e) => { if (e.key === MA_KEY) maLoad(); });
const maSave = () => { ma.dirty = true; try { localStorage.setItem(MA_KEY, JSON.stringify(maal)); } catch { toast('Målingen kunne ikke gemmes'); } };
const maKey = (id) => `${view === 'mine' && mineG ? mineG : 't'}:${id}`; // målinger følger den, der er logget ind: søstre på samme telefon deler dem ikke
const maOf = (id) => { const m = maal[maKey(id)]; return m ? m.b - m.a : 0; }; // luftid i sekunder, 0 = ikke målt
const maTxt = (x) => `${x.toFixed(2).replace('.', ',')} s`;
// Højde over afsætspunktet ved lige lang tid op og ned. Lander man højere eller lavere end afsættet, passer den ikke.
const maHeight = (x) => (9.82 * x * x) / 8;
const maBadge = (id) => (maOf(id) ? `<span class="tag">Luftid ${maTxt(maOf(id))}</span>` : '');
// want: billedet, der er bedt om med ‹ ›, men måske ikke vist endnu. ok: t er tiden på det billede, der faktisk vises. fr: tid pr. billede.
const ma = { on: false, a: null, b: null, t: 0, ok: false, want: null, fr: 1 / 30, p: null, dirty: false, sg: null, busy: false, note: '', tok: 0 };
plV.addEventListener('seeking', () => { ma.ok = false; ma.p = null; });
plV.addEventListener('play', () => { ma.want = null; });
$('plSeek').addEventListener('input', () => { ma.want = null; });
if (plV.requestVideoFrameCallback) {
  const f = (_, m) => {
    if (!plV.seeking) { ma.t = m.mediaTime; ma.ok = true; }
    // 30 eller 60 billeder i sekundet: måles, mens klippet spiller
    if (ma.p && !plV.paused) { const n = m.presentedFrames - ma.p.n, d = (m.mediaTime - ma.p.t) / n; if (n > 0 && d > 0.012 && d < 0.024) ma.fr = 1 / 60; }
    ma.p = { t: m.mediaTime, n: m.presentedFrames };
    plV.requestVideoFrameCallback(f);
  };
  plV.requestVideoFrameCallback(f);
}
const maNow = () => (ma.want != null && Math.abs(plV.currentTime - ma.want - 0.002) < ma.fr * 0.9 ? ma.want : ma.ok && Math.abs(ma.t - plV.currentTime) < 0.1 ? ma.t : plV.currentTime);
function maShow() {
  $('maBtn').classList.toggle('on', ma.on); $('maBtn').setAttribute('aria-pressed', ma.on);
  $('maBar').hidden = !ma.on; $('player').classList.toggle('maOn', ma.on); plMarkUpd(); if (!ma.on) return;
  $('maA').classList.toggle('on', ma.a != null); $('maB').classList.toggle('on', ma.b != null);
  const x = ma.a != null && ma.b != null ? ma.b - ma.a : 0;
  $('maOut').textContent = x > MA_MAX ? 'Det er for langt til ét spring. Tjek afsæt og landing.' : x > 0 ? `Luftid ${maTxt(x)}${plCoach && trainerOk ? `, ca. ${maHeight(x).toFixed(1).replace('.', ',')} m op, hvis afsæt og landing er lige høje` : ''}`
    : ma.a != null && ma.b != null ? 'Landingen skal ligge efter afsættet.'
    : ma.a != null ? 'Find billedet, hvor fødderne rammer igen, og tryk Landing.' : 'Find det sidste billede med fødderne på redskabet, og tryk Afsæt.';
  if (ma.busy || ma.note) $('maOut').textContent = ma.busy ? 'Finder springet …' : ma.note;
  $('maFind').textContent = ma.busy ? 'Afbryd' : 'Find springet';
  $('maClr').disabled = ma.a == null && ma.b == null;
}
function maReset() { // nyt klip: hent en tidligere måling, og lad panelet stå åbent, hvis det var det
  ma.want = null; ma.ok = false; ma.p = null; ma.fr = 1 / 30; ma.tok++; ma.sg = null; ma.busy = false; ma.note = '';
  const m = plClip && maal[maKey(plClip.id)]; ma.a = m ? m.a : null; ma.b = m ? m.b : null;
  $('maBtn').hidden = !(plClip && (plClip.blob || plClip.url) && plClip.g !== TEAM && !plClip.team);
  if ($('maBtn').hidden) ma.on = false;
  maShow();
}
function maEnd() { // afspilleren lukkes: luk panelet, og vis nye målinger i listen bagved
  const d = ma.dirty; ma.dirty = false; ma.on = false; ma.tok++; ma.busy = false; maShow();
  if (d && view === 'mine' && mineG) renderMine(); else if (d) ovUpd();
}
function maStep(d) {
  plV.pause();
  const end = isFinite(plV.duration) ? plV.duration : 0;
  ma.want = Math.max(0, Math.min(end - ma.fr, maNow() + d * ma.fr)); // flere hurtige tryk lægges sammen, også før billedet er vist
  plV.currentTime = ma.want + 0.002;
}
function maSet(k) {
  if (!plClip) return;
  plV.pause(); ma[k] = Math.round(maNow() * 1000) / 1000;
  if (ma.busy) { ma.tok++; ma.busy = false; }
  ma.note = '';
  if (k === 'a' && ma.sg) { // forslaget følges trin for trin: først afsæt, så landing
    if (ma.sg.b == null) ma.b = null, ma.note = 'Landingen ser ud til at være uden for billedet. Så kan luftiden ikke måles.';
    else { ma.b = null; ma.note = 'Forslag til landing. Ret med ‹ ›, og tryk Landing.'; maGo(Math.min(ma.sg.b, plV.duration - 0.05)); }
  }
  ma.sg = null;
  const x = ma.a != null && ma.b != null ? ma.b - ma.a : 0; // en tidligere måling bliver, til den nye er færdig
  if (x > 0 && x <= MA_MAX) { maal[maKey(plClip.id)] = { a: ma.a, b: ma.b, w: Date.now() }; maSave(); if (plCoach && trainerOk) juSet(plClip, { a: Math.round(x * 1000) / 1000 }); }
  maShow();
}
$('maBtn').onclick = () => { ma.on = !ma.on; if (!ma.on) maStop(); if (ma.on) { if (dw.on) dwSet(false); plV.pause(); } maShow(); };
$('maBack').onclick = () => maStep(-1); $('maFwd').onclick = () => maStep(1);
$('maA').onclick = () => maSet('a'); $('maB').onclick = () => maSet('b');
$('maFind').onclick = () => (ma.busy ? maStop() : maFind());
$('maClr').onclick = () => { ma.tok++; ma.busy = false; ma.sg = null; ma.note = ''; ma.a = ma.b = null; if (plClip) { delete maal[maKey(plClip.id)]; if (plCoach && trainerOk && jumps[plClip.id]) juSet(plClip, { a: 0 }); } maSave(); maShow(); };

// Find springet: en krop i luften følger en kastebane (jævn fart vandret, tyngdekraft lodret). Det gør en, der går forbi, ikke.
// Prøvet på 24 klip fra 21/12: 10 af 16 rigtige spring fundet, 0 af 8 falske. Kun et forslag: man retter og godkender selv.
const FL = { w: 480, h: 270, max: 210, near: 7, tries: 1500000 };
async function flRead1(url, stop, mid) { // højst 7 s omkring det viste sted ved 30 billeder/sek. i lav opløsning
  let rv = 'requestVideoFrameCallback' in HTMLVideoElement.prototype, miss = 0;
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto';
  v.style.cssText = 'position:fixed;left:0;bottom:0;width:4px;height:4px;opacity:.01;pointer-events:none'; v.setAttribute('aria-hidden', 'true'); document.body.append(v); // uden for siden kan billedet gå i stå
  const ev = (n) => new Promise((res, rej) => { const to = setTimeout(() => rej(new Error('video')), 5000); v.addEventListener(n, () => { clearTimeout(to); res(); }, { once: true }); v.addEventListener('error', () => { clearTimeout(to); rej(new Error('video')); }, { once: true }); });
  try {
    const rdy = ev('loadeddata'); v.src = url; v.load(); await rdy;
    const { w, h } = FL, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const x = cv.getContext('2d', { willReadFrequently: true }), G = [], T = [];
    const t0 = v.duration > 7.2 ? Math.max(0, Math.min(v.duration - 7, mid - 3.5)) : 0;
    for (let t = t0 + 0.01; t < v.duration - 0.03 && G.length < FL.max; t += 1 / 30) {
      if (stop()) return null;
      // 'seeked' kan komme, før det nye billede er klar (set under belastning: samme billede hele vejen). Vent på selve billedet.
      const s = ev('seeked'), fr = rv ? new Promise((res) => v.requestVideoFrameCallback(() => res(true))) : null; v.currentTime = t; await s;
      if (fr) { if (await Promise.race([fr, sleep(250).then(() => false)])) miss = 0; else if (++miss >= 4) rv = false; }
      x.drawImage(v, 0, 0, w, h);
      const d = x.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h * 3);
      for (let i = 0, j = 0; i < d.length; i += 4) { g[j++] = d[i]; g[j++] = d[i + 1]; g[j++] = d[i + 2]; }
      G.push(g); T.push(t);
    }
    // stod billedet stille, er klippet ikke læst: så må det ikke dømmes som "intet spring"
    let moved = 0; for (let i = 1; i < G.length; i++) { let d = 0; for (let k = 0; k < G[i].length; k += 31) if (Math.abs(G[i][k] - G[i - 1][k]) > 12) d++; if (d) moved++; }
    if (moved < G.length * 0.2) throw new Error('billedet stod stille');
    return { G, T };
  } finally { v.removeAttribute('src'); v.load(); v.remove(); }
}
// prøver igen med en ny video, hvis billedet stod stille
async function flRead(url, stop, mid = 0) {
  for (let i = 0; ; i++) { try { return await flRead1(url, stop, mid); } catch (e) { if (i >= 3 || stop() || e.message !== 'billedet stod stille') throw e; await sleep(200 * (i + 1)); } }
}
// selve beregningen ligger i flight.js og kører i baggrunden. Hænger den i mere end 60 s, startes den forfra.
let flW = null, flN = 0; const flJobs = new Map();
function flRun(k, G, T) {
  return new Promise((res, rej) => {
    if (!flW) {
      const w = flW = new Worker('flight.js?v=20261225110000');
      w.onmessage = (e) => { const j = flJobs.get(e.data.id); if (!j) return; flJobs.delete(e.data.id); clearTimeout(j.t); if (e.data.err) j.rej(new Error(e.data.err)); else j.res(e.data.r); };
      w.onerror = () => { w.terminate(); if (flW === w) flW = null; [...flJobs.values()].forEach((j) => { clearTimeout(j.t); j.rej(new Error('beregningen gik i stå')); }); flJobs.clear(); };
    }
    const id = ++flN; flJobs.set(id, { res, rej, t: setTimeout(() => flW?.onerror(), 60_000) });
    flW.postMessage({ id, k, G, T }, G.map((g) => g.buffer)); // billederne flyttes, ikke kopieres (ca. 60 MB)
  });
}
const flFind = (G, T) => flRun('find', G, T), flJudge = (G, T) => flRun('judge', G, T), flSpring = (G, T) => flRun('spring', G, T);
// Automatisk gennemgang: ét klip ad gangen, når Klip eller Analyse er fremme, kameraet er slukket, og ingen rører skærmen.
// Den startes af en træner, men kører færdig bag låsen: kodeskærmen viser kun, hvor langt den er.
const AR_V = 4; // stiger, når metoden bliver bedre: klip i "Skal tjekkes" gennemgås så én gang til
const ar = { wl: null, busy: false, left: 0, tot: 0, skip: new Set() };
const arOk = () => !running && !document.hidden && (view === 'clips' || view === 'data') && $('player').hidden && $('cmp').hidden && Date.now() - lastTouch > 1500;
const arNeed = (c) => c.g !== TEAM && !juNo(c.id) && (!jumps[c.id]?.e || (jumps[c.id].n && !jumps[c.id].h) || (!fo[c.id] && !(jumps[c.id].t && jumps[c.id].l)));
async function arRun() {
  if (ar.busy || !trainerOk) return;
  ar.busy = true; let done = 0;
  try {
    if (cloudTrainer && juCloud === null) await juSync(); // hent først det, andre enheder allerede har gennemgået
    const todo = (await liveClips()).filter((c) => arNeed(c) && !jumps[c.id]?.x && !ar.skip.has(c.id) && c.at > Date.now() - JU_KEEP && !/^Holdomgang/.test(c.d || ''));
    ar.tot = todo.length; ar.left = todo.length;
    for (const c of todo) {
      arShow(); while (!arOk()) await sleep(700);
      if (!ar.wl || ar.wl.released) { try { ar.wl = await navigator.wakeLock?.request('screen'); } catch { ar.wl = null; } } // hold skærmen tændt imens
      if (delPend.has(c.id) || delDone.has(c.id) || !arNeed(c)) { ar.left--; continue; }
      let j = null, u = null; const stop = () => running || document.hidden || !(view === 'clips' || view === 'data');
      try { const full = await getAny(c.id), bl = full && (await plBlobFor(full)); if (bl) { u = URL.createObjectURL(bl); const d = await flRead(u, stop); if (d) { j = await flSpring(d.G, d.T); } } } catch (e) { console.warn('gennemgang', e); }
      if (u) URL.revokeObjectURL(u);
      if (j && !delPend.has(c.id) && !delDone.has(c.id) && !juNo(c.id) && !jumps[c.id]?.x) { const now1 = clipPool.find((x) => x.id === c.id) || c; foPut(c.id, j.m); juSet(now1, { e: j.e, n: j.n, h: j.h || 0 }); } else if (!j && !stop()) ar.skip.add(c.id);
      if (j) done++;
      ar.left--; await sleep(50);
    }
    if (S.arv !== AR_V) { S.arv = AR_V; save(); }
  } finally { ar.busy = false; arShow(); try { await ar.wl?.release(); } catch {} ar.wl = null; if (done && trainerOk) { if (view === 'data') daDraw(); else if (view === 'clips' && !assigning && !listBusy()) renderClips(); } }
}
function arShow() {
  const pin = !trainerOk && ar.busy && (view === 'clips' || view === 'data') && $(view + 'Wrap').querySelector('form.pin');
  if (pin && !pin.querySelector('.arTxt')) pin.insertAdjacentHTML('beforeend', '<p class="muted arTxt" role="status"></p>');
  document.querySelectorAll('.arTxt').forEach((el) => { el.textContent = ar.busy && ar.left ? `Gennemgår klip ${ar.tot - ar.left + 1} af ${ar.tot} …` : !ar.busy && ar.skip.size ? `${ar.skip.size} klip kunne ikke gennemgås. Genindlæs siden for at prøve igen.` : ''; }); }
const nTxt = (n) => `${n} ${n === 1 ? 'salto' : 'saltoer'}`;
const bidTxt = (r) => nTxt(r.n) + (r.h === 1 ? ', strakt' : r.h === 2 ? ', samlet' : '');
// Skruer kan ikke måles i videoen (prøvet 22/12: kroppens bredde gav intet signal). I stedet: den springtype, træneren oftest har valgt
// til spring med samme antal saltoer og samme form, først for gymnasten selv (mindst 2 gange), ellers for holdet (mindst 3).
function typeBid(id, g) {
  const r = jumps[id]; if (!r || !r.n || r.t) return null;
  const l = Object.entries(jumps).filter(([k, x]) => k !== id && !x.x && x.t && typeN(x.t) === r.n && !(r.h < 3 && x.h && x.h < 3 && x.h !== r.h)).map(([, x]) => x);
  const top = (m, min) => { const c = new Map(); m.forEach((x) => c.set(x.t, (c.get(x.t) || 0) + 1)); const [a, b] = [...c].sort((x, y) => y[1] - x[1]); return a && a[1] >= min && (!b || a[1] > b[1]) ? { t: a[0], k: a[1] } : null; };
  const own = g > 0 && top(l.filter((x) => x.g === g), 2); if (own) return { ...own, who: 'hende' };
  const team = top(l, 3); return team ? { ...team, who: 'holdet' } : null;
}
async function maFind() {
  const c = plClip, tok = ++ma.tok; if (!c) return;
  plV.pause(); ma.sg = null; ma.busy = true; ma.note = ''; maShow();
  let f = null, u = null; const stop = () => tok !== ma.tok || $('player').hidden;
  try { const bl = await plBlobFor(c); if (bl && !stop()) { u = URL.createObjectURL(bl); const d = await flRead(u, stop, plV.currentTime); if (d) { f = await flFind(d.G, d.T); } } } catch (e) { console.warn('kunne ikke finde springet', e); }
  if (u) URL.revokeObjectURL(u);
  if (stop()) return;
  ma.busy = false; ma.sg = f;
  if (f) { ma.note = 'Forslag til afsæt, ofte nogle billeder forkert. Ret med ‹ ›, og tryk Afsæt.'; maGo(f.a); } else ma.note = `Kunne ikke finde springet${plV.duration > 7.2 ? ' i de 7 sekunder omkring dette sted' : ''}. Find selv afsættet, og tryk Afsæt.`;
  maShow();
}
function maGo(t) { plV.pause(); ma.want = null; plV.currentTime = t; }
function maStop() { if (!ma.busy && !ma.sg) return; ma.tok++; ma.busy = false; ma.sg = null; ma.note = ''; maShow(); } // brugeren gør noget andet: forslaget gælder ikke mere
plV.addEventListener('play', maStop); $('plSeek').addEventListener('input', maStop);

// ---------- Overblik over en træning (træner) ----------
const median = (l) => { if (!l.length) return 0; const a = [...l].sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const ovTile = (v, l) => `<div class="ovT"><b>${esc(String(v))}</b><span>${esc(l)}</span></div>`;
const ovMin = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : s >= 3600 ? `${Math.floor(s / 3600)} t ${Math.floor(s / 60) % 60} min` : `${Math.floor(s / 60)}.${String(s % 60).padStart(2, '0')} min`; };
function overview(clips) {
  const l = clips.filter((c) => c.g !== TEAM).sort((a, b) => a.at - b.at);
  if (!l.length) return '<div class="sec ov"><p class="muted">Ingen spring at vise i denne træning.</p></div>';
  const by = new Map();
  for (const c of l) if (c.g > 0) { const m = by.get(c.g) || []; m.push(c); by.set(c.g, m); }
  // pauser over 20 min er fx et redskabsskift og tæller ikke med
  const rows = [...by].map(([g, m]) => ({ g, n: m.length, gap: median(m.slice(1).map((c, i) => c.at - m[i].at).filter((x) => x < 12e5)), air: m.map((c) => maOf(c.id)).filter(Boolean) })).sort((a, b) => b.n - a.n || a.g - b.g);
  const unk = l.filter((c) => !c.g).length, bm = [5, 15, 30, 60].find((m) => l[l.length - 1].at - l[0].at < m * 6e4 * 40) || 60, bw = bm * 6e4, t0 = Math.floor(l[0].at / bw) * bw, nb = Math.floor((l[l.length - 1].at - t0) / bw) + 1, bins = new Array(nb).fill(0);
  for (const c of l) bins[Math.min(nb - 1, Math.floor((c.at - t0) / bw))]++;
  const top = Math.max(...bins), mx = Math.max(1, ...rows.map((x) => x.n));
  return `<div class="sec ov"><div class="ovTs">${ovTile(l.length, 'spring')}${ovTile(rows.length, 'gymnaster med navn')}${ovTile(unk, 'uden navn')}${ovTile(ovMin(l[l.length - 1].at - l[0].at), 'fra første til sidste')}</div>
    <div><h3>Spring pr. ${bm} minutter</h3><div class="ovBars" role="img" aria-label="Spring pr. ${bm} minutter, flest ${top}">${bins.map((n, i) => `<i style="height:${Math.round((n / top) * 100)}%" title="kl. ${esc(clockOf(t0 + i * bw))}: ${n}"></i>`).join('')}</div>
    <div class="ends"><span>${esc(clockOf(t0))}</span><span>flest: ${top}</span><span>${esc(clockOf(t0 + nb * bw))}</span></div></div>
    ${rows.length ? `<table><thead><tr><th>Gymnast</th><th>Spring</th><th>Pause</th><th>Luftid</th></tr></thead><tbody>${rows.map((x) => `<tr><td><button class="ghost" data-ovg="${x.g}">${esc(gName(x.g))}</button></td><td><span class="ovN"><b>${x.n}</b><i style="width:${Math.round((x.n / mx) * 60)}px"></i></span></td><td>${x.gap ? ovMin(x.gap) : '–'}</td><td>${x.air.length ? `${maTxt(x.air.reduce((a, b) => a + b, 0) / x.air.length)} <small class="muted">(${x.air.length})</small>` : '–'}</td></tr>`).join('')}</tbody></table>` : ''}
    <p class="muted">Pause er den typiske tid mellem gymnastens spring. Luftid er gennemsnittet af de spring, der er målt på denne enhed med Mål i afspilleren.${unk ? ` ${unk} spring uden navn mangler i tabellen.` : ''}</p></div>`;
}
// skrives også om, når et klip får navn, slettes eller måles, uden at listen bygges om
function ovUpd() {
  const el = $('ovBox'); if (!el) return;
  el.innerHTML = clipsF.ov && clipsSel !== 'all' ? overview(clipPool.filter((c) => dayNum(c.at) === clipsSel && !delPend.has(c.id) && !delDone.has(c.id))) : '';
}
// Gymnastens eget overblik i Mine spring
function mineOverview(list) {
  const l = list.filter((c) => c.g !== TEAM && !c.team); if (!l.length) return '';
  const last = Math.max(...l.map((c) => dayNum(c.at))), m = l.filter((c) => maOf(c.id)).sort((a, b) => a.at - b.at), best = m.length ? Math.max(...m.map((c) => maOf(c.id))) : 0;
  return `<div class="sec ov"><div class="ovTs">${ovTile(l.filter((c) => dayNum(c.at) === last).length, 'spring sidste træning')}${ovTile(new Set(l.map((c) => dayNum(c.at))).size, 'træninger')}${m.length ? ovTile(m.length, 'målte spring') : ''}</div>
    ${m.length > 1 ? `<div><h3>Luftid pr. spring</h3><div class="ovBars" role="img" aria-label="Luftid pr. målt spring">${m.map((c) => `<i style="height:${Math.round((maOf(c.id) / best) * 100)}%" title="${esc(fmtTime(c.at))}: ${maTxt(maOf(c.id))}"></i>`).join('')}</div><div class="ends"><span>ældste</span><span>nyeste</span></div></div>` : ''}
    <p class="muted">${m.length ? 'Målingerne ligger kun på denne enhed. Længere luftid er ikke altid et bedre spring. Prøv kun nye spring sammen med din træner.' : 'Åbn et spring, og tryk Mål for at måle din luftid.'}</p></div>`;
}

// ---------- Navneforslag ud fra dagens tøj (prøve, S.toj) ----------
// Finder den, der løber til, og måler kun tøjets farver i fire vandrette bånd. Intet ansigt, hår eller kropsform.
// Farverne ligger kun i hukommelsen og slettes, når panelet låses. Træneren vælger altid selv navnet.
const TJ = { w: 320, h: 180, bins: 9 };
const tjMem = new Map(); // klip-id → { v, dir } eller null (ingen løber fundet)
const tjPend = new Map();
function tjBin(r, g, b) { // -1 = hudfarve; 0 mørk, 1 grå, 2 lys, 3-8 kulør
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (mx < 60) return 0;
  if (d < 28) return mx > 170 ? 2 : 1;
  let h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60;
  if (h > 8 && h < 40 && mx > 95 && d / mx > 0.15 && d / mx < 0.62) return -1;
  return 3 + (Math.floor((h + 30) / 60) % 6);
}
function tjBlobs(mask) {
  const { w, h } = TJ, seen = new Uint8Array(w * h), out = [], st = [];
  for (let k = 0; k < mask.length; k++) {
    if (!mask[k] || seen[k]) continue;
    const px = []; let x0 = w, x1 = 0, y0 = h, y1 = 0; seen[k] = 1; st.push(k);
    while (st.length) {
      const q = st.pop(), x = q % w, y = (q / w) | 0; px.push(q);
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const nx = x + dx, ny = y + dy, n = ny * w + nx; if (nx >= 0 && ny >= 0 && nx < w && ny < h && mask[n] && !seen[n]) { seen[n] = 1; st.push(n); } }
    }
    const bh = y1 - y0 + 1, bw = x1 - x0 + 1;
    if (px.length >= 40 && px.length < 7000 && bh >= 12 && bh >= bw * 0.7) out.push({ px, y0, bh, x: (x0 + x1) / 2, y: (y0 + y1) / 2 });
  }
  return out;
}
function tjFeature(fr, nRun) { // fr: billeder (rgba), de første nRun er tilløbet i rækkefølge
  const N = TJ.w * TJ.h, bg = new Uint8Array(N * 3), n = fr.length, lum = new Int32Array(n);
  for (let k = 0; k < N; k++) { // baggrund = det midterste billede (efter lysstyrke) i hvert punkt
    const p = k * 4;
    for (let i = 0; i < n; i++) { const f = fr[i], v = ((f[p] * 77 + f[p + 1] * 150 + f[p + 2] * 29) >> 8) * 64 + i; let j = i; while (j > 0 && lum[j - 1] > v) { lum[j] = lum[j - 1]; j--; } lum[j] = v; }
    const m = fr[lum[n >> 1] & 63]; bg[k * 3] = m[p]; bg[k * 3 + 1] = m[p + 1]; bg[k * 3 + 2] = m[p + 2];
  }
  let tracks = [];
  for (let i = 0; i < nRun; i++) {
    const f = fr[i], mask = new Uint8Array(N);
    for (let k = 0; k < N; k++) if (Math.abs(f[k * 4] - bg[k * 3]) + Math.abs(f[k * 4 + 1] - bg[k * 3 + 1]) + Math.abs(f[k * 4 + 2] - bg[k * 3 + 2]) > 60) mask[k] = 1;
    for (const b of tjBlobs(mask)) {
      b.i = i;
      let best = null;
      for (const T of tracks) { const l = T[T.length - 1]; if (l.i >= i || i - l.i > 2) continue; const d = Math.hypot(l.x - b.x, l.y - b.y); if (d < 45 && (!best || d < best.d)) best = { T, d }; }
      if (best) best.T.push(b); else tracks.push([b]);
    }
  }
  // løberen flytter sig jævnt i én retning
  const sc = (T) => { let s = 0, a = 0; for (let i = 1; i < T.length; i++) { const d = T[i].x - T[i - 1].x; s += d; a += Math.abs(d); } return { s, ok: T.length >= 4 && Math.abs(s) >= 25 && Math.abs(s) > a * 0.8 }; };
  let top = null;
  for (const T of tracks) { const q = sc(T); if (q.ok && (!top || Math.abs(q.s) > Math.abs(top.s))) top = { T, s: q.s }; }
  if (!top) return null;
  const v = [0, 1, 2, 3].map(() => new Float64Array(TJ.bins));
  for (const b of top.T) for (const q of b.px) { const f = fr[b.i], c = tjBin(f[q * 4], f[q * 4 + 1], f[q * 4 + 2]); if (c >= 0) v[Math.min(3, Math.floor(((((q / TJ.w) | 0) - b.y0) / b.bh) * 4))][c]++; }
  for (const a of v) { const m = a.reduce((x, y) => x + y, 0); if (m) for (let i = 0; i < a.length; i++) a[i] /= m; }
  return { v, dir: Math.sign(top.s) };
}
async function tjRead(url, stop) {
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto';
  const ev = (name) => new Promise((res, rej) => { const to = setTimeout(() => rej(new Error('video')), 4000); v.addEventListener(name, () => { clearTimeout(to); res(); }, { once: true }); v.addEventListener('error', () => { clearTimeout(to); rej(new Error('video')); }, { once: true }); });
  try {
    const rdy = ev('loadeddata'); v.src = url; v.load(); await rdy;
    const d = v.duration; if (!isFinite(d) || d < 2) return null;
    const run = Array.from({ length: 14 }, (_, i) => 0.05 + i * 0.13).filter((x) => x < d - 0.1), rest = Array.from({ length: 11 }, (_, i) => 1.95 + ((d - 2.05) * i) / 10).filter((x) => x > 1.9 && x < d);
    const cv = document.createElement('canvas'); cv.width = TJ.w; cv.height = TJ.h; const x = cv.getContext('2d', { willReadFrequently: true }), fr = [];
    for (const t of [...run, ...rest]) { if (stop && stop()) return null; const s = ev('seeked'); v.currentTime = t; await s; x.drawImage(v, 0, 0, TJ.w, TJ.h); fr.push(x.getImageData(0, 0, TJ.w, TJ.h).data); }
    return tjFeature(fr, run.length);
  } finally { v.removeAttribute('src'); v.load(); }
}
let tjEra = 0; // stiger, når farverne slettes: en måling, der stadig kører, stopper og gemmes ikke
let tjBusy = false, tjQ = []; // én måling ad gangen, nyeste først: iPad'en har kun få videoafkodere
function tjClear() { tjMem.clear(); tjPend.clear(); tjQ.splice(0).forEach((j) => j.res(null)); tjEra++; }
function tjGet(id) {
  if (tjMem.has(id)) return Promise.resolve(tjMem.get(id));
  if (!tjPend.has(id)) tjPend.set(id, new Promise((res) => { tjQ.push({ id, res }); if (tjQ.length > 12) { const j = tjQ.shift(); tjPend.delete(j.id); j.res(null); } tjRun(); }));
  else { const k = tjQ.findIndex((j) => j.id === id); if (k >= 0) tjQ.push(tjQ.splice(k, 1)[0]); }
  return tjPend.get(id);
}
async function tjRun() {
  if (tjBusy) return;
  tjBusy = true;
  while (tjQ.length) {
    const j = tjQ.pop(), era = tjEra; let f = null, u = null;
    try { const c = await getAny(j.id), bl = c && (await plBlobFor(c)); if (bl && era === tjEra) { u = URL.createObjectURL(bl); f = await tjRead(u, () => era !== tjEra); } } catch { f = null; }
    if (u) URL.revokeObjectURL(u);
    if (era === tjEra) { tjMem.set(j.id, f); tjPend.delete(j.id); } else f = null;
    j.res(f);
  }
  tjBusy = false;
}
const tjSim = (a, b) => { let s = 0; for (let k = 0; k < 4; k++) for (let i = 0; i < TJ.bins; i++) s += Math.min(a.v[k][i], b.v[k][i]); return s / 4; };
// tøj + rækkefølge. order: [[g, point]] fra asScores. Kun gymnaster, hvis tøj er målt i dag, kan få point for tøj.
function tjRank(c, f, order) {
  const by = new Map(), day = asQ.all.filter((x) => x.id !== c.id && x.g > 0 && !asGone(x) && dayNum(x.at) === dayNum(c.at) && tjMem.get(x.id));
  for (const x of day) { const p = tjMem.get(x.id); if (p.dir !== f.dir) continue; const s = tjSim(f, p), o = by.get(x.g); if (o == null || s > o) by.set(x.g, s); }
  if (!by.size) return null;
  const recent = new Set(day.filter((x) => Math.abs(x.at - c.at) < 45000).map((x) => x.g)), om = new Map(order), mo = Math.max(1e-6, ...om.values()), ms = Math.max(...by.values());
  const sc = [];
  for (const g of new Set([...by.keys(), ...om.keys()])) { if (recent.has(g)) continue; sc.push([g, (by.has(g) ? 1 - Math.min(1, (ms - by.get(g)) / 0.25) : 0.3) + 0.6 * ((om.get(g) || 0) / mo)]); }
  return sc.sort((a, b) => b[1] - a[1]).slice(0, 3).map(([g]) => g);
}
// Forslagene skrives én gang pr. klip, så navnene ikke flytter sig under fingeren. Ventes der for længe, vises rækkefølgen alene.
async function tjShow(c, tok) {
  const f = await Promise.race([tjGet(c.id), sleep(3500).then(() => null)]);
  if (tok !== asTok || !$('asSug')) return;
  const l = f && tjRank(c, f, asScores(c));
  asSugShow(l || asSuggest(c), c, l && l.length ? 'ud fra tøj og rækkefølge' : 'ud fra rækkefølgen');
}

// ---------- Springdata: hvad der er sprunget ----------
// Én lille række pr. spring (nr., tid, redskab, springtype, landing, luftid). Ingen video eller billeder.
// Rækken bliver, når klippet slettes automatisk efter keepDays, så udviklingen kan følges. Sletter træneren selv klippet, slettes rækken også.
// s: 1 = findes i skyen. x: 1 = slettet, men endnu ikke fjernet i skyen. u: sidst ændret (nyeste vinder).
const JU_KEY = 'springklip.jumps', JU_KEEP = 31 * 864e5;
const TYPES0 = ['Dobbelt strakt med ½ skrue', 'Dobbelt strakt med 1½ skrue', 'Trippel out', 'Salto strakt', 'Salto med ½ skrue', 'Salto med 1/1 skrue', 'Dobbeltsalto', 'Dobbeltsalto med ½ skrue', 'Overslag', 'Overslag salto', 'Rondat flikflak', 'Flikflak salto', 'Strakt med 1/1 skrue'];
const LAND = [null, 'Stået', 'Skridt', 'Fald'];
let jumps = {}, juCloud = null; // juCloud: true = delt i skyen, false = kun denne enhed, null = ikke prøvet
const juTypes = () => (Array.isArray(S.types) && S.types.length ? S.types : TYPES0);
function juLoad() {
  jumps = {};
  try {
    const o = JSON.parse(localStorage.getItem(JU_KEY) || '{}');
    if (o && typeof o === 'object') for (const [k, r] of Object.entries(o)) if (r && isFinite(r.at) && r.at > Date.now() - JU_KEEP && isFinite(r.g)) jumps[k] = juClean(r);
  } catch { jumps = {}; }
}
// p: felter rettet her, som ikke er sendt endnu. Kun de lægges oven på skyens række, så to enheder kan rette hver sit.
const JU_F = ['g', 'd', 't', 'l', 'a', 'e', 'n', 'h'];
const juClean = (r) => ({ g: +r.g || 0, at: +r.at, d: String(r.d || '').slice(0, 60), t: String(r.t || '').slice(0, 60), l: [1, 2, 3].includes(+r.l) ? +r.l : 0, a: +r.a > 0 && +r.a <= MA_MAX ? +r.a : 0, e: [1, 2].includes(+r.e) ? +r.e : 0, n: [1, 2, 3, 4].includes(+r.n) ? +r.n : 0, h: [1, 2, 3].includes(+r.h) ? +r.h : 0, u: +r.u || 0, s: r.s ? 1 : 0, x: r.x ? 1 : 0, p: r.s ? [] : Array.isArray(r.p) ? r.p.filter((k) => JU_F.includes(k)) : JU_F.filter((k) => r[k]) });
const juSave = () => { try { localStorage.setItem(JU_KEY, JSON.stringify(jumps)); } catch { toast('Springdata kunne ikke gemmes'); } };
let juT = 0;
const juLater = () => { clearTimeout(juT); juT = setTimeout(juSync, 1500); };
function juSet(c, patch) { // c: klip med id og tid
  if (!c || !c.id || !isFinite(c.at)) return;
  const r = jumps[c.id]; if (juNo(c.id)) juNoSet([c.id], false);
  jumps[c.id] = juClean({ g: c.g > 0 ? c.g : 0, at: c.at, d: c.d, ...(r || {}), ...patch, u: Math.max(Date.now(), (r?.u || 0) + 1), s: 0, x: 0, p: [...new Set([...(r?.p || []), ...Object.keys(patch)])] });
  juSave(); juLater(); cardJump(c);
}
function juDel(id) { foDel(id); const r = jumps[id]; if (!r) return; if (juCloud === false && !r.s) delete jumps[id]; else { r.x = 1; r.s = 0; r.u = Math.max(Date.now(), r.u + 1); } juSave(); juLater(); }
// navnet er ændret: Ukendt beholder rækken, hvis springtypen er sat; holdklip er ikke et spring
function juName(c, g) {
  if (g === TEAM) { juDel(c.id); return; }
  const r = jumps[c.id];
  if (!g && (!r || (!r.t && !r.l && !r.a && !r.e))) { juDel(c.id); return; }
  if (!r || r.x || r.g !== g) juSet({ ...c, g }, { g });
}
// Springdata, der er slettet, mens klippet stadig findes, må ikke laves igen ud fra klippet. Et nyt navn eller en ny springtype ophæver det.
const JU_NO = 'springklip.udendata';
const juNo = (id) => id in juNoL; let juNoL = {};
const juNoRead = () => { const o = lsGet(JU_NO); juNoL = Object.fromEntries(Object.entries(o).filter(([, t]) => t > Date.now() - JU_KEEP)); };
function juNoSet(ids, on) { ids.forEach((id) => { if (on) juNoL[id] = Date.now(); else delete juNoL[id]; }); lsPut(JU_NO, juNoL); }
function juFromClips(clips) { // navngivne klip, der endnu ikke har en række (fx navngivet på en anden enhed)
  let n = 0;
  for (const c of clips) if (c.g > 0 && !juNo(c.id)) { const r = jumps[c.id]; if (!r) { jumps[c.id] = juClean({ g: c.g, at: c.at, d: c.d, u: Date.now(), p: ['g'] }); n++; } else if (!r.x && r.g !== c.g) { r.g = c.g; r.u = Math.max(Date.now(), r.u + 1); r.s = 0; r.p = [...new Set([...(r.p || []), 'g'])]; n++; } }
  if (n) { juSave(); juLater(); }
}
let juP = null, juAgain = false;
const juSync = () => { if (juP) { juAgain = true; return juP; } return (juP = juSync1().finally(() => { juP = null; if (juAgain) { juAgain = false; juLater(); } })); };
async function juSync1() {
  if (!sb || !cloudTrainer) return;
  try {
    const rem = new Map();
    for (let from = 0; from < 40000; from += 1000) {
      const { data, error } = await sb.from('jumps').select('id, g, at, d, type, landing, air, seen, saltos, shape, updated_at').order('id', { ascending: true }).range(from, from + 999);
      if (error) { if (!netMsg(error)) juCloud = false; return; } // tabellen findes ikke, eller nettet er væk: behold det lokale
      (data || []).forEach((r) => rem.set(r.id, r));
      if (!data || data.length < 1000) break;
    }
    juCloud = true;
    for (const [id, r] of rem) {
      const l = jumps[id], u = Date.parse(r.updated_at) || 0, c = juClean({ g: r.g, at: Date.parse(r.at), d: r.d, t: r.type, l: r.landing, a: r.air, e: r.seen, n: r.saltos, h: r.shape, u, s: 1 });
      if (juNo(id) && !l) juNoSet([id], false); // sat igen på en anden enhed
      if (!l || l.s) { jumps[id] = c; continue; }
      if (l.x) continue;
      const own = l.p.filter((k) => l[k] !== c[k]);
      jumps[id] = own.length ? juClean({ ...c, ...Object.fromEntries(own.map((k) => [k, l[k]])), u: Math.max(l.u, u + 1), s: 0, p: own }) : c;
    }
    if (rem.size) for (const [id, l] of Object.entries(jumps)) if (l.s && !rem.has(id)) { delete jumps[id]; juNoSet([id], true); } // slettet på en anden enhed (et helt tomt svar tror vi ikke på)
    const gone = Object.keys(jumps).filter((id) => jumps[id].x), up = Object.entries(jumps).filter(([, r]) => !r.s && !r.x);
    for (let i = 0; i < gone.length; i += 100) { const ids = gone.slice(i, i + 100); const { error } = await sb.from('jumps').delete().in('id', ids); if (!error) ids.forEach((id) => delete jumps[id]); }
    for (let i = 0; i < up.length; i += 200) {
      const part = up.slice(i, i + 200), sent = part.map(([id, r]) => [id, r.u]);
      const { error } = await sb.from('jumps').upsert(part.map(([id, r]) => ({ id, g: r.g, at: new Date(r.at).toISOString(), d: r.d || null, type: r.t || null, landing: r.l || null, air: r.a || null, seen: r.e || null, saltos: r.n || null, shape: r.h || null, updated_at: new Date(r.u).toISOString() })));
      if (!error) sent.forEach(([id, u]) => { if (jumps[id] && jumps[id].u === u) { jumps[id].s = 1; jumps[id].p = []; } });
    }
    juSave();
  } catch (e) { console.warn('springdata', e); }
  finally { if (view === 'data' && trainerOk) daDraw(); else if (view === 'clips' && trainerOk) clipPool.forEach(cardJump); }
}
addEventListener('storage', (e) => { if (e.key === JU_KEY) { juLoad(); if (view === 'data' && trainerOk) daDraw(); } });

// Registrering i afspilleren (træner): springtype og landing for klippet
// passer navnet på springtypen med det antal saltoer, appen har talt? (Trippel = 3, Dobbelt = 2)
const typeN = (t) => (/tripp|tripel/i.test(t) ? 3 : /dobb/i.test(t) ? 2 : /salto|strakt/i.test(t) ? 1 : 0);
const typeOpts = (sel, none, n = 0) => {
  const l = [...new Set([...juTypes(), ...(sel ? [sel] : [])])], o = (t) => `<option${t === sel ? ' selected' : ''}>${esc(t)}</option>`, hit = n ? l.filter((t) => typeN(t) === n) : [];
  return `<option value="">${none}</option>${hit.length ? `<optgroup label="Passer med ${nTxt(n)}">${hit.map(o).join('')}</optgroup><optgroup label="Andre">${l.filter((t) => !hit.includes(t)).map(o).join('')}</optgroup>` : l.map(o).join('')}`;
};
function juBar() {
  const c = plClip, on = plCoach && trainerOk && !document.body.classList.contains('gymnast') && !!c?.id && c.g !== TEAM;
  $('juBar').hidden = !on; if (!on) return;
  const r = jumps[c.id] && !jumps[c.id].x ? jumps[c.id] : {};
  $('juType').innerHTML = typeOpts(r.t, 'Springtype …', r.n); const tb = typeBid(c.id, c.g); $('juBid').hidden = !tb; if (tb) { $('juBid').dataset.t = tb.t; $('juBid').textContent = `Vælg ${tb.t}`; $('juBid').title = `Valgt ${tb.k} gange før til ${tb.who}`; }
  $('juN').textContent = r.n ? `Appens bud: ${bidTxt(r)}${tb ? `. Oftest valgt før til ${tb.who}:` : ''}` : r.e === 2 ? 'Appen fandt intet sikkert spring' : '';
  $('juLand').querySelectorAll('[data-l]').forEach((b) => { const o = +b.dataset.l === r.l; b.classList.toggle('on', o); b.setAttribute('aria-pressed', o); });
  foBar(c, r);
}
// ---------- Forslag: springtype og landing, som appen selv har regnet ud (spring.js) ----------
// Kun få målte tal pr. klip gemmes, og kun på denne enhed. Et forslag bliver først til springdata, når en træner godkender eller retter det.
const FO_KEY = 'springklip.forslag4'; // nyt navn, når metoden ændres: så gennemgås klippene igen
try { localStorage.removeItem('springklip.forslag'); } catch {}
let fo = {};
try { const o = JSON.parse(localStorage.getItem(FO_KEY) || '{}'); if (o && typeof o === 'object') for (const [k, m] of Object.entries(o)) if (m && +m.w > Date.now() - JU_KEEP) fo[k] = m; } catch { fo = {}; }
function foPut(id, m) { if (!m) return; fo[id] = { ...m, w: Date.now() }; try { localStorage.setItem(FO_KEY, JSON.stringify(fo)); } catch { /* fuldt lager: forslaget gælder, til siden lukkes */ } }
function foDel(id) { if (!(id in fo)) return; delete fo[id]; try { localStorage.setItem(FO_KEY, JSON.stringify(fo)); } catch { /* prøves næste gang */ } }
// t, l: det, der er sikkert nok til at stå som "foreslået". top: de mest sandsynlige springtyper til ét tryk
function foOf(c) {
  const m = c && fo[c.id], r = c && jumps[c.id] && !jumps[c.id].x ? jumps[c.id] : {}; if (!m || !m.ok || typeof spBid !== 'function') return null;
  const hist = Object.entries(jumps).filter(([k, x]) => k !== c.id && !x.x && (x.t || x.l)).map(([k, x]) => ({ g: x.g, at: x.at, t: x.t, l: x.l, m: fo[k] })), b = spBid(m, { types: juTypes(), g: c.g || r.g, at: c.at, d: c.d, hist });
  return { t: r.t ? '' : b.auto.t || '', l: r.l ? 0 : b.auto.l || 0, top: r.t ? [] : b.types.filter((x) => x.p >= 0.08), n: m.pn >= 0.9 ? m.n : 0, m };
}
const foTxt = (f) => [f.t, f.l ? LAND[f.l] : ''].filter(Boolean).join(' · ');
function foBar(c, r) {
  const f = foOf(c), el = $('juFo'); el.hidden = !f || (!f.t && !f.l && !f.top.length); if (el.hidden) { el.innerHTML = ''; return; } $('juBid').hidden = true;
  el.innerHTML = `${f.t || f.l ? `<span>Foreslået: <b>${esc(foTxt(f))}</b></span><button data-ok>Godkend</button>` : ''}${f.top.filter((x) => x.t !== f.t).slice(0, f.t ? 2 : 3).map((x) => `<button data-t="${esc(x.t)}">${esc(x.t)}</button>`).join('')}${f.m.air ? `<span class="muted">Luftid ca. ${maTxt(f.m.air)}</span>` : ''}`;
  el.onclick = (e) => { const b = e.target.closest('button'); if (!b || plClip !== c && plClip?.id !== c.id) return; juSet(c, b.dataset.t ? { t: b.dataset.t } : { ...(f.t ? { t: f.t } : {}), ...(f.l ? { l: f.l } : {}) }); juBar(); };
}
$('juType').onchange = (e) => { if (plClip) { juSet(plClip, { t: e.target.value }); juBar(); } };
$('juBid').onclick = () => { if (plClip && $('juBid').dataset.t) { juSet(plClip, { t: $('juBid').dataset.t }); juBar(); } };
$('juLand').onclick = (e) => { const b = e.target.closest('[data-l]'); if (!b || !plClip) return; const l = +b.dataset.l; juSet(plClip, { l: jumps[plClip.id]?.l === l ? 0 : l }); juBar(); };

// ---------- Analyse (træner) ----------
const daF = { per: 'last', g: 'all', d: 'all', m: 'n' };
let daClips = [];
const daDay = (r) => dayNum(r.at), daPct = (a, b) => Math.round((a / b) * 100), da1 = (x) => (Math.round(x * 10) / 10).toLocaleString('da-DK');
const daMin = 3; // andelen af ståede vises først ved mindst 3 vurderede spring
const daStood = (l) => { const v = l.filter((r) => r.l); return { v: v.length, p: v.length >= daMin ? daPct(v.filter((r) => r.l === 1).length, v.length) : null }; };
const daTip = (t) => ` data-tip="${esc(t)}" tabindex="0"`;
async function renderData() {
  const w = $('dataWrap');
  if (!trainerOk) return pinScreen(w, 'Analyse', renderData);
  if (!w.querySelector('.daHead')) w.innerHTML = '<p class="muted">Henter springdata …</p>';
  daClips = (await liveClips()).filter((c) => c.g !== TEAM);
  if (view !== 'data' || !trainerOk) return;
  juFromClips(daClips); daDraw(); juSync().then(arRun);
}
function daRows() { // rækker + klip uden navn (de tæller som spring, der mangler navn)
  const l = Object.entries(jumps).filter(([id, r]) => !r.x && !delPend.has(id) && !delDone.has(id)).map(([id, r]) => ({ id, ...r })), has = new Set(l.map((r) => r.id));
  for (const c of daClips) if (!has.has(c.id) && !juNo(c.id) && !delPend.has(c.id) && !delDone.has(c.id)) l.push({ id: c.id, g: c.g || 0, at: c.at, d: c.d || '', t: '', l: 0, a: 0 });
  return l.sort((a, b) => a.at - b.at);
}
const daF1 = (k, v, l) => ` data-fk="${k}" data-fv="${esc(String(v))}" data-fl="${esc(l)}" role="button"`; // tryk på rækken viser klippene
const daSus = (r) => r.e === 2 && !r.g && !r.t && !r.l; // appen fandt intet spring, og ingen har sat navn eller springtype på
let daEmpty = [];
const daPanel = (cls, title, body, sub = '') => { if (body.startsWith('<p class="daNone')) { daEmpty.push(title); return ''; } return daPanel1(cls, title, body, sub); }; // tomme paneler samles i én linje
const daPanel1 = (cls, title, body, sub = '') => `<section class="gl ${cls}"><h3>${title}</h3>${sub ? `<p class="daSub">${sub}</p>` : ''}${body}</section>`;
const daNone = (t) => `<p class="daNone">${t}</p>`;
function daDraw() {
  const w = $('dataWrap'); if (!trainerOk || view !== 'data') return;
  if (document.activeElement?.closest?.('#dataWrap details')) return; // midt i at rette listen
  const raw = daRows(), sus = raw.filter((r) => daSus(r) && daClips.some((c) => c.id === r.id)), all = raw.filter((r) => !daSus(r)), ds = [...new Set(all.map((r) => r.d).filter(Boolean))].sort();
  if (daF.d !== 'all' && !ds.includes(daF.d)) daF.d = 'all';
  const base = all.filter((r) => (daF.g === 'all' || r.g === +daF.g) && (daF.d === 'all' || r.d === daF.d));
  const days = [...new Set(base.map(daDay))].sort((a, b) => a - b), last = days[days.length - 1], prev = days[days.length - 2];
  const lim = +daF.per || 0, rows = base.filter((r) => (daF.per === 'last' ? daDay(r) === last : r.at > Date.now() - lim * 864e5));
  const perName = daF.per === 'last' ? (last ? trainName(dayAt(last)) : 'seneste træning') : `de seneste ${daF.per} dage`;
  const seg = (k, v, t) => `<button data-${k}="${v}" class="${daF[k] === v ? 'on' : ''}" aria-pressed="${daF[k] === v}">${t}</button>`;
  const gs = [...new Set(rows.filter((r) => r.g > 0).map((r) => r.g))].sort((a, b) => a - b), pr = daF.per === 'last' && prev ? base.filter((r) => daDay(r) === prev) : null;
  const st = daStood(rows), air = rows.filter((r) => r.a), un = rows.filter((r) => !r.g).length;
  const dif = (a, b, u = '') => (b == null || a == null ? '' : `<small>${a === b ? 'som sidst' : `${a > b ? '+' : '−'}${da1(Math.abs(a - b))}${u} fra sidst`}</small>`);
  const kpi = (v, l, x = '') => `<div class="gl daK"><b>${v}</b><span>${l}</span>${x}</div>`, ng = (l) => new Set(l.filter((r) => r.g > 0).map((r) => r.g)).size, named = rows.length - un;
  // spring pr. træning
  const last12 = days.slice(-12).map((k) => { const l = base.filter((r) => daDay(r) === k); return { k, n: l.length, ...daStood(l) }; }), mx = Math.max(1, ...last12.map((x) => x.n));
  const short = (k) => `${k % 100}/${Math.floor(k / 100) % 100}`;
  const pDays = last12.length ? `<div class="daCols">${last12.map((x) => `<div class="daCol"${daTip(`${trainName(dayAt(x.k), true, true)}: ${x.n} spring${x.p != null ? `, ${x.p} % stået` : ''}`)}><em>${x.n}</em><i style="height:${Math.max(2, (x.n / mx) * 100)}px" class="${x.k === last ? 'now' : ''}"></i><span>${short(x.k)}</span></div>`).join('')}</div>` : daNone('Ingen træninger endnu.');
  // springtyper
  const tm = new Map(); rows.forEach((r) => { if (r.t) { const l = tm.get(r.t) || []; l.push(r); tm.set(r.t, l); } });
  const ty = [...tm].map(([t, l]) => ({ t, n: l.length, ...daStood(l) })).sort((a, b) => b.n - a.n || a.t.localeCompare(b.t, 'da')), tx1 = Math.max(1, ...ty.map((x) => x.n)), noT = rows.filter((r) => !r.t).length;
  const pTypes = ty.length ? `<div class="daH">${ty.slice(0, 10).map((x) => `<div${daF1('t', x.t, x.t)}${daTip(`${x.t}: ${x.n} spring, ${x.v} vurderet${x.p != null ? `, ${x.p} % stået` : ''}`)}><span>${esc(x.t)}</span><i><u style="width:${(x.n / tx1) * 100}%"></u></i><b>${x.n}</b><small>${x.p != null ? `${x.p} % stået` : ''}</small></div>`).join('')}</div>` : daNone('Sæt springtype på klippene, så kommer fordelingen her.');
  // saltoer
  const sn = [1, 2, 3, 4].map((k) => rows.filter((r) => r.n === k).length), s0 = rows.length - sn.reduce((x, y) => x + y, 0), sm = Math.max(1, ...sn, s0);
  const pSal = sn.some(Boolean) ? `<div class="daH">${[1, 2, 3, 4].filter((k) => sn[k - 1]).map((k) => `<div${daF1('n', k, nTxt(k))}${daTip(`${nTxt(k)}: ${sn[k - 1]} spring, talt af appen`)}><span>${nTxt(k)}</span><i><u style="width:${(sn[k - 1] / sm) * 100}%"></u></i><b>${sn[k - 1]}</b></div>`).join('')}${s0 ? `<div class="dim"${daF1('n', 0, 'Ikke talt')} tabindex="0"><span>Ikke talt</span><i><u style="width:${(s0 / sm) * 100}%"></u></i><b>${s0}</b></div>` : ''}</div>` : daNone('Appen tæller saltoer, når klippene er gennemgået.');
  // landinger
  const lc = [1, 2, 3].map((k) => rows.filter((r) => r.l === k).length), lt = lc[0] + lc[1] + lc[2];
  const pLand = lt ? `<div class="daStack">${lc.map((n, i) => (n ? `<i class="l${i + 1}" style="flex:${n}"${daTip(`${LAND[i + 1]}: ${n} af ${lt}`)}></i>` : '')).join('')}</div><div class="daLeg">${lc.map((n, i) => `<span${n ? daF1('l', i + 1, LAND[i + 1]) + ' tabindex="0"' : ''}><i class="l${i + 1}"></i>${LAND[i + 1]} <b>${n}</b> (${daPct(n, lt)} %)</span>`).join('')}</div>` : daNone('Ingen landinger er vurderet endnu.');
  // hvem springer hvad
  const cols = ty.slice(0, 8).map((x) => x.t), cell = (g, t) => rows.filter((r) => r.g === g && r.t === t), cm = Math.max(1, ...gs.flatMap((g) => cols.map((t) => cell(g, t).length)));
  const pMat = gs.length && cols.length ? `<div class="seg daSeg" role="group" aria-label="Vis i tabellen">${seg('m', 'n', 'Antal')}${seg('m', 'p', '% stået')}</div><div class="daScroll"><table class="daMat"><thead><tr><th>Gymnast</th>${cols.map((t) => `<th>${esc(t)}</th>`).join('')}</tr></thead><tbody>${gs.map((g) => `<tr><th><button class="ghost" data-dg="${g}">${esc(ciName(g))}</button></th>${cols.map((t) => { const l = cell(g, t), s = daStood(l), v = daF.m === 'n' ? l.length : s.p; return `<td style="--q:${!l.length || v == null ? 0 : daF.m === 'n' ? 0.15 + 0.6 * (v / cm) : 0.15 + 0.6 * (v / 100)}"${l.length ? daF1('t', t, `${ciName(g)}, ${t}`) + ` data-fg="${g}"` + daTip(`${ciName(g)}, ${t}: ${l.length} spring, ${s.v} vurderet${s.p != null ? `, ${s.p} % stået` : ''}`) : ''}>${!l.length ? '' : v == null ? '–' : daF.m === 'n' ? v : v + ' %'}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>${daF.m === 'p' ? `<p class="daSub">– betyder færre end ${daMin} vurderede spring.</p>` : ''}` : daNone('Kræver navn og springtype på klippene.');
  // antal pr. gymnast mod eget gennemsnit
  const lRows = base.filter((r) => daDay(r) === last && r.g > 0), lg = [...new Set(lRows.map((r) => r.g))].map((g) => { const n = lRows.filter((r) => r.g === g).length, own = base.filter((r) => r.g === g && daDay(r) !== last), od = [...new Set(own.map(daDay))].sort((a, b) => b - a).slice(0, 4); return { g, n, k: od.length, avg: od.length ? own.filter((r) => od.includes(daDay(r))).length / od.length : null }; }).sort((a, b) => b.n - a.n), lm = Math.max(1, ...lg.map((x) => Math.max(x.n, x.avg || 0)));
  const pLoad = lg.length ? `<div class="daH load">${lg.map((x) => `<div${daTip(`${ciName(x.g)}: ${x.n} spring${x.avg != null ? `, eget gennemsnit ${da1(x.avg)} over ${x.k} træning${x.k > 1 ? 'er' : ''}` : ', første træning med data'}`)}><span>${esc(ciName(x.g))}</span><i><u style="width:${(x.n / lm) * 100}%"></u>${x.avg != null ? `<s style="left:${(x.avg / lm) * 100}%"></s>` : ''}</i><b>${x.n}</b><small>${x.avg != null ? `snit ${da1(x.avg)}` : ''}</small></div>`).join('')}</div>` : daNone('Kræver navn på klippene.');
  // luftid
  const ad = days.map((k) => { const l = base.filter((r) => daDay(r) === k && r.a); return l.length ? { k, n: l.length, a: l.reduce((s, r) => s + r.a, 0) / l.length } : null; }).filter(Boolean).slice(-12);
  const pAir = ad.length > 1 ? daLine(ad, short) : ad.length ? `<p class="daBig">${maTxt(ad[0].a)}</p><p class="daSub">Gennemsnit af ${ad[0].n} målte spring ${esc(trainName(dayAt(ad[0].k)))}. Kurven kommer efter næste træning med målinger.</p>` : daNone('Mål luftid i afspilleren med Mål.');
  // første gang
  const seen = new Set(), news = [];
  for (const r of base) if (r.g > 0 && r.t) { const k = r.g + '|' + r.t; if (!seen.has(k)) { seen.add(k); news.push({ ...r, f: 0 }); } if (r.l === 1 && !seen.has(k + '!')) { seen.add(k + '!'); news.push({ ...r, f: 1 }); } }
  const nn = news.filter((r) => rows.some((x) => x.id === r.id)).reverse().slice(0, 8);
  const pNew = nn.length ? `<ul class="daNew">${nn.map((r) => `<li><b>${esc(ciName(r.g))}</b> ${r.f ? 'stod' : 'sprang'} ${esc(r.t)} <span>${esc(trainName(r.at, false))}</span></li>`).join('')}</ul>` : daNone('Her vises første gang en gymnast springer eller står en springtype.');
  // hvad mangler
  const nT = rows.filter((r) => r.t).length, bar = (l, n) => `<div><span>${l}</span><i><u style="width:${rows.length ? (n / rows.length) * 100 : 0}%"></u></i><b>${n}/${rows.length}</b></div>`;
  const todo = daClips.filter((c) => rows.some((r) => r.id === c.id && r.g && (!r.t || !r.l)));
  const pMiss = rows.length ? `<div class="daH mis">${bar('Navn', named)}${bar('Springtype', nT)}${bar('Landing', lt)}${bar('Luftid', air.length)}</div><div class="row">${todo.length ? `<button id="daReg">Sæt spring og landing (${todo.length})</button>` : ''}</div>` : daNone('Ingen spring i perioden.');
  daEmpty = [];
  const tr = w.querySelector('.daScroll')?.scrollLeft || 0, open = !!w.querySelector('details')?.open;
  w.classList.toggle('daTom', !raw.length); // intet at vise endnu: én besked i stedet for nuller
  w.innerHTML = `<div class="daHead"><h2>Analyse</h2><span class="muted">${esc(perName[0].toUpperCase() + perName.slice(1))}</span><span class="muted arTxt" role="status"></span></div>
    ${sus.length || (un && daClips.some((c) => !c.g)) ? `<div class="gl daSus"><p>${sus.length ? `<b>${sus.length} klip skal tjekkes.</b> Appen fandt ikke et spring i dem, og de tæller ikke med endnu. ` : ''}${un ? `<b>${un} spring mangler navn.</b>` : ''}</p><button class="acc" id="daTidy">Ryd op</button></div>` : ''}
    <div class="gl daFil"><div class="seg" role="group" aria-label="Periode">${seg('per', 'last', 'Seneste')}${seg('per', '14', '14 dage')}${seg('per', '31', '31 dage')}</div>
      <select id="daG" aria-label="Gymnast"><option value="all">Alle gymnaster</option>${S.roster.filter((r) => r.name || all.some((x) => x.g === r.n)).map((r) => `<option value="${r.n}"${daF.g === String(r.n) ? ' selected' : ''}>${esc(gName(r.n))}</option>`).join('')}</select>
      <select id="daD" aria-label="Redskab"><option value="all">Alle redskaber</option>${ds.map((d) => `<option${daF.d === d ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select></div>
    ${raw.length ? '' : '<div class="gl daStart"><b>Ingen spring endnu</b><p>Tallene kommer af sig selv, når der er klip fra en træning.</p></div>'}
    <div class="daKs">${kpi(rows.length, 'spring', pr ? dif(rows.length, pr.length) : '')}${daF.g === 'all' ? kpi(gs.length, 'gymnaster', pr ? dif(gs.length, ng(pr)) : '') : ''}${daF.g === 'all' ? '' : kpi(tm.size, 'springtyper')}${kpi(st.p != null ? st.p + ' %' : '–', `stået${st.v ? ` af ${st.v} vurderede` : ''}`, pr ? dif(st.p, daStood(pr).p, ' point') : '')}${kpi(air.length ? maTxt(median(air.map((r) => r.a))) : '–', `luftid, midterste${air.length ? ` af ${air.length}` : ''}`)}</div>
    <div class="daGrid">
      ${daPanel('w12', 'Hvem springer hvad', pMat, 'Tryk på et felt for at se klippene')}
      ${daPanel('w7', 'Springtyper', pTypes, noT && ty.length ? `${noT} spring uden springtype er ikke med. Tryk på en række for at se klippene.` : 'Tryk på en række for at se klippene.')}
      ${daPanel('w5', 'Landinger', pLand)}
      ${daPanel('w7', 'Saltoer', pSal, 'Talt af appen ud fra videoen. Kan tage fejl. Tryk på en række for at se klippene.')}
      ${daPanel('w5', 'Mangler data', pMiss, 'Analysen bliver kun så god som registreringen')}
      ${daPanel('w7', 'Spring pr. træning', pDays, 'De seneste 12 træninger')}
      ${daPanel('w5', 'Nyt i perioden', pNew, 'Første gang i de data, der er registreret')}
      ${daPanel('w7', 'Spring pr. gymnast', pLoad, `${last ? esc(trainName(dayAt(last), true)) : 'Seneste træning'}. Stregen er hendes eget gennemsnit af op til 4 træninger før. Tallet viser mængde, ikke skadesrisiko.`)}
      ${daPanel('w12', 'Luftid over tid', pAir, 'Gennemsnit pr. træning. Kun spring, der er målt.')}
      ${daEmpty.length ? `<section class="gl w12 daEm"><h3>Kommer, når der er data</h3><p class="daSub">${daEmpty.join(', ')}</p><p class="daNone">Sæt navn, springtype og landing på klippene med Ryd op.</p></section>` : ''}
      <section class="gl w12"><details${open ? ' open' : ''}><summary>Springtyper, eksport og sletning</summary>
        <label>Springtyper, én pr. linje<textarea id="daTy" rows="8">${esc(juTypes().join('\n'))}</textarea></label><div class="row"><button id="daTyS">Gem listen</button></div>
        <div class="row"><button id="daCsv">Hent data som regneark (CSV)</button></div><p class="daSub">Filen indeholder navne. Del den kun med holdets trænere.</p>
        <div class="row"><select id="daDelG" aria-label="Slet data for"><option value="">Slet springdata for …</option>${S.roster.filter((r) => all.some((x) => x.g === r.n && jumps[x.id])).map((r) => `<option value="${r.n}">${esc(gName(r.n))}</option>`).join('')}</select><button id="daDel" class="bad">Slet data</button></div>
      </details></section>
    </div>
    <p class="muted daFoot">${juCloud ? 'Springdata er delt mellem holdets trænere.' : 'Springdata ligger kun på denne enhed lige nu.'} De gemmes i højst 1 måned, også når videoen er slettet.</p><div id="dTip" class="gl" hidden></div>`;
  if (w.querySelector('.daScroll')) w.querySelector('.daScroll').scrollLeft = tr;
  ['per', 'm'].forEach((k) => w.querySelectorAll(`[data-${k}]`).forEach((b) => (b.onclick = () => { daF[k] = b.dataset[k]; daDraw(); })));
  $('daG').onchange = (e) => { daF.g = e.target.value; e.target.blur(); daDraw(); };
  $('daD').onchange = (e) => { daF.d = e.target.value; e.target.blur(); daDraw(); };
  w.querySelectorAll('[data-dg]').forEach((b) => (b.onclick = () => { daF.g = b.dataset.dg; $('data').scrollTop = 0; daDraw(); }));
  arShow();
  w.querySelectorAll('[data-fk]').forEach((b) => {
    b.onclick = () => { clipsF.f = { k: b.dataset.fk, v: b.dataset.fk === 't' ? b.dataset.fv : +b.dataset.fv, l: b.dataset.fl, d: daF.d, from: daF.per === 'last' ? 0 : Date.now() - lim * 864e5 }; clipsF.sus = false; selMode = false; clipsF.day = daF.per === 'last' && last ? last : 'all'; clipsF.g = b.dataset.fg || daF.g; $('clipsWrap').dataset.unk = '0'; $('clips').scrollTop = 0; show('clips'); };
    b.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b.click(); } };
  });
  if ($('daTidy')) $('daTidy').onclick = () => { const d = daF.per === 'last' && last ? last : 'all'; clipPool = daClips; keepTrainer = true; show('clips'); tidyGo(d); };
  if ($('daReg')) $('daReg').onclick = () => { plList = todo.slice().sort((a, b) => a.at - b.at); clipPool = daClips; plCoach = true; plOpen(plList[0]); };
  $('daTyS').onclick = () => { S.types = [...new Set($('daTy').value.split('\n').map((x) => x.trim().slice(0, 60)).filter(Boolean))].slice(0, 60); save(); $('daTyS').focus(); $('daTyS').blur(); toast('Listen er gemt på denne enhed'); daDraw(); };
  $('daCsv').onclick = () => daCsv(rows);
  $('daDel').onclick = (e) => {
    const g = +$('daDelG').value; if (!g) { toast('Vælg først en gymnast'); return; }
    if (!confirm2(e.target, 'Tryk igen: slet data', 'bad')) return;
    const ids = Object.keys(jumps).filter((id) => jumps[id].g === g); ids.forEach(juDel); juNoSet(ids, true); e.target.blur(); toast('Springdata er slettet. Klippene ligger der stadig.'); daDraw();
  };
}
function daLine(p, short) {
  const W = Math.max(300, Math.min(1180, innerWidth - 90)), H = 210, L = 44, R = 16, lo = Math.min(...p.map((x) => x.a)), hi = Math.max(...p.map((x) => x.a)), pad = Math.max(0.05, (hi - lo) * 0.25), y0 = Math.max(0, lo - pad), y1 = hi + pad;
  const X = (i) => L + (i * (W - L - R)) / (p.length - 1), Y = (a) => 14 + (1 - (a - y0) / (y1 - y0)) * (H - 44), tk = [y0, (y0 + y1) / 2, y1];
  return `<svg class="daLine" viewBox="0 0 ${W} ${H}" role="img" aria-label="Luftid pr. træning, fra ${maTxt(p[0].a)} til ${maTxt(p[p.length - 1].a)}">${tk.map((t) => `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}"/><text x="${L - 8}" y="${Y(t) + 5}" text-anchor="end">${t.toFixed(2).replace('.', ',')}</text>`).join('')}<polyline points="${p.map((x, i) => `${X(i)},${Y(x.a)}`).join(' ')}"/>${p.map((x, i) => `<g${daTip(`${trainName(dayAt(x.k), true, true)}: ${maTxt(x.a)} (${x.n} målt)`)}><circle class="hit" cx="${X(i)}" cy="${Y(x.a)}" r="20"/><circle cx="${X(i)}" cy="${Y(x.a)}" r="5"/></g><text x="${X(i)}" y="${H - 6}" text-anchor="middle">${short(x.k)}</text>`).join('')}</svg><p class="daSub">Aksen begynder ved ${maTxt(y0)}, ikke ved 0.</p>`;
}
function daCsv(rows) {
  const q = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  const t = '\ufeff' + ['Dato;Tid;Nr;Navn;Redskab;Springtype;Landing;Luftid (s);Saltoer (appens bud)', ...rows.map((r) => { const d = new Date(r.at); return [`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, clockOf(r.at), r.g || '', r.g ? ciName(r.g) : 'Ukendt', r.d, r.t, LAND[r.l] || '', r.a ? r.a.toFixed(2).replace('.', ',') : '', r.n || ''].map(q).join(';'); })].join('\r\n');
  const u = URL.createObjectURL(new Blob([t], { type: 'text/csv' })), a = document.createElement('a');
  a.href = u; a.download = `springdata-${dayKey()}.csv`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
}
(() => { // forklaring ved peg, tryk og tastatur
  const hide = () => { const t = $('dTip'); if (t) t.hidden = true; };
  const show1 = (e) => {
    const el = e.target.closest?.('[data-tip]'), t = $('dTip'); if (!t) return; if (!el) { hide(); return; }
    t.textContent = el.dataset.tip; t.hidden = false;
    const r = el.getBoundingClientRect(), b = t.getBoundingClientRect(); t.style.left = `${Math.max(8, Math.min(innerWidth - b.width - 8, r.left + r.width / 2 - b.width / 2))}px`; t.style.top = `${r.top - b.height - 8 < 8 ? r.bottom + 8 : r.top - b.height - 8}px`;
  };
  ['pointerover', 'click', 'focusin'].forEach((n) => $('data').addEventListener(n, show1)); $('data').addEventListener('pointerleave', hide); $('data').addEventListener('scroll', hide, { passive: true });
})();
juLoad(); juNoRead(); addEventListener('storage', (e) => { if (e.key === JU_NO) juNoRead(); });

// ---------- Dialoger: siden bagved kan ikke nås med tastatur, Esc lukker, og fokus går tilbage ----------
(() => {
  const D = [['gate', () => $('gateNo').click(), 'Kode'], ['cmp', () => $('cmpClose').click(), 'Sammenlign'], ['player', () => (dw.on ? dwSet(false) : $('plClose').click()), 'Afspiller'], ['ci', () => $('ciClose').click(), 'Indtjekning']];
  const open = () => D.filter(([id]) => !$(id).hidden); let back = null, was = '';
  const upd = () => {
    const o = open(), k = o.map((x) => x[0]).join(); if (k === was) return;
    if (!was) { const a = document.activeElement; back = a && a !== document.body ? { el: a, id: a.closest?.('[data-id]')?.dataset.id } : null; }
    const grew = o.length && !was.split(',').includes(o[0][0]); was = k;
    document.querySelectorAll('header, main').forEach((e) => { e.inert = !!o.length; });
    D.forEach(([id]) => { if (!$(id).hidden) $(id).inert = o[0][0] !== id; });
    if (grew) { const b = $(o[0][0]); if (!b.contains(document.activeElement)) (o[0][0] === 'player' ? $('plPlay') : b.querySelector('input, button:not([hidden]):not([disabled])'))?.focus({ preventScroll: true }); }
    else if (!o.length && back) { const el = back.el.isConnected ? back.el : back.id && document.querySelector(`[data-id="${CSS.escape(back.id)}"] .thumb`); el?.focus({ preventScroll: true }); back = null; }
  };
  D.forEach(([id, , l]) => { $(id).setAttribute('role', 'dialog'); $(id).setAttribute('aria-modal', 'true'); $(id).setAttribute('aria-label', l); new MutationObserver(upd).observe($(id), { attributes: true, attributeFilter: ['hidden'] }); });
  document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; const o = open(); if (o.length) { e.preventDefault(); o[0][1](); } });
})();

// ---------- Opsæt felt (felt.js) ----------
const feltUI = felt && window.Felt.start({ stage: $('stage'), knap: $('feltBtn'), cam, S, preset, motor: felt, toast, laas: trainerGate, plads: (w, h) => fitRect(w, h), spejl: () => S.facing === 'user', koerer: () => running && !ci.open && !ci.front, optaget: () => zoneMode,
  live: (on) => { zoneMode = on; zoneEdit = on ? [] : null; lanePts = []; if (on) { $('zoneHelp').hidden = true; wake(); } }, tegnSelv: openZoneEdit,
  gem: () => { save(); syncPresetUI(); active = null; setRec(); }, klar: (p) => toast(`${p.name}: feltet er i brug`) });
if (feltUI) feltLuk = () => { if (feltUI.tilstand().aaben) feltUI.luk(); };
if (feltUI) $('feltBtn').onclick = () => (running ? trainerGate(() => feltUI.aabn()) : feltUI.aabn()); else $('feltBtn').hidden = true;

// til test (findes ikke på den udgivne side)
// Glasset koster grafikkraft: hakker rulningen (under ca. 35 billeder/s to gange), slås det fra, til siden genindlæses
{
  let on = 0, bad = 0;
  document.addEventListener('scroll', (e) => {
    if (on || bad > 1 || !e.target.classList?.contains('view')) return;
    on = 1; const t = []; const step = (x) => { t.push(x); if (t.length < 30) requestAnimationFrame(step); else { const d = median(t.slice(1).map((v, i) => v - t[i])); on = 0; if (d > 28 && !running && ++bad > 1) document.documentElement.classList.add('noglas'); } };
    requestAnimationFrame(step);
  }, { capture: true, passive: true });
}
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.__springklip = { felt, feltUI, bd: { hist: bdHist, recent: bdRecent, judge: bdJudge, score: bdScore, low: binLow, g: bdG }, tj: { mem: tjMem, read: tjRead, get: tjGet, sim: tjSim }, jumps: () => jumps, juSync, maal: () => maal, fo: { all: () => fo, put: foPut, of: foOf }, fl: { spring: flSpring, read: flRead, find: flFind, judge: flJudge }, fps: FQ, capFps, bufferSec, motT: () => motHist.map((m) => m.t), tagHist: () => tagHist.length, clipQ: () => clipQ.length, cloud: { upload: cloudUpload, retry: cloudRetry, del: delAny, setG: setClipG, all: allClips }, todayCount: () => todayCount, fsOn, fsOff, draw: { state: () => ({ on: dw.on, coach: dw.coach, tool: dw.tool, shapes: dw.shapes, cur: dw.cur, r: dw.r, hidden: dw.cv.hidden }), angle: dwAngle, tilt: dwTilt }, ci: { cam: () => ci.camOp, calm: () => camCalmUntil - now(), open: ciOpen, close: ciClose, state: () => ci, data: ciData, assign: ciAssign, seen: ciSeen, pick: ciPick, read: ciOnRead, tagToG }, openClip, prevClip, setPool: (p) => { clipPool = p; }, springs: () => springs, getClip, openCompare, holdStart, holdStop, hold, startCamera, newSpring, now, perfText, resetLags, pv, viewT, shownT, edge, drags, big: () => big, setBig, st: () => ({ ENG, ring, vs, H, HP, lags: pv.map((_, i) => now() - viewT(i)), S, laneT, laneMask, preset: preset() }), listClips, S, log, shown: () => (vs[0].cur ? vs[0].cur.t : null), ringStats: () => { const d = ring.slice(-150).map((f, i, a) => (i ? f.t - a[i - 1].t : 0)).slice(1); const m = d.reduce((x, y) => x + y, 0) / d.length; return { fps: Math.round(10 / m) / 10, max_gap_ms: Math.round(Math.max(...d) * 1000) }; } };
}