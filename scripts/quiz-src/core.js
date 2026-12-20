/* ============================================================
   Квиз-пульт — ядро (общее для пульта и экрана проектора)
   ============================================================ */
'use strict';

const IS_DISPLAY = location.hash.indexOf('display') !== -1 ||
  new URLSearchParams(location.search).has('display');

/* ---------- мелкие утилиты ---------- */
const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function fmtTime(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function natName(a, b) {
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

/* ---------- IndexedDB (слайды и музыка как blob-ы) ---------- */
const DB_NAME = 'quiz-pult-db';
const DB_VER = 2;
const STORES = ['slides', 'music', 'media'];
let _dbp = null;

function idbOpen() {
  if (_dbp) return _dbp;
  if (typeof indexedDB === 'undefined') {
    _dbp = Promise.reject(new Error('IndexedDB недоступен'));
    _dbp.catch(() => {}); // не ругаемся в консоль
    return _dbp;
  }
  _dbp = new Promise((res, rej) => {
    const rq = indexedDB.open(DB_NAME, DB_VER);
    rq.onupgradeneeded = () => {
      STORES.forEach(s => {
        if (!rq.result.objectStoreNames.contains(s)) rq.result.createObjectStore(s);
      });
    };
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
  return _dbp;
}

async function idbPut(store, key, val) {
  const d = await idbOpen();
  return new Promise((res, rej) => {
    const tx = d.transaction(store, 'readwrite');
    tx.objectStore(store).put(val, key);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

async function idbGet(store, key) {
  const d = await idbOpen();
  return new Promise((res, rej) => {
    const tx = d.transaction(store, 'readonly');
    const rq = tx.objectStore(store).get(key);
    rq.onsuccess = () => res(rq.result || null);
    rq.onerror = () => rej(rq.error);
  });
}

async function idbDel(store, key) {
  const d = await idbOpen();
  return new Promise((res, rej) => {
    const tx = d.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

async function idbClear(store) {
  const d = await idbOpen();
  return new Promise((res, rej) => {
    const tx = d.transaction(store, 'readwrite');
    tx.objectStore(store).clear();
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

/* ---------- шина сообщений между окнами ----------
   BroadcastChannel + window.opener/postMessage + storage-event:
   любой из каналов доставит, дубликаты отсекаются по nonce. */
const BUS_KEY = 'quiz-pult-bus-v1';
const _seen = new Set();
const _seenQ = [];
const _handlers = [];
let _busChan = null;
let _linkedWin = null; // пульт держит ссылку на окно экрана, экран — на window.opener

function onBus(fn) { _handlers.push(fn); }

function _recv(msg) {
  if (!msg || typeof msg !== 'object' || !msg._n) return;
  if (_seen.has(msg._n)) return;
  _seen.add(msg._n);
  _seenQ.push(msg._n);
  if (_seenQ.length > 100) _seen.delete(_seenQ.shift());
  for (let i = 0; i < _handlers.length; i++) {
    try { _handlers[i](msg); } catch (e) { console.error('[bus]', e); }
  }
}

function sendBus(msg) {
  msg._n = uid();
  try { if (_busChan) _busChan.postMessage(msg); } catch (e) {}
  try {
    let w = null;
    if (IS_DISPLAY) w = window.opener;
    else w = _linkedWin;
    if (w && !w.closed) w.postMessage({ __quizBus: msg }, '*');
  } catch (e) {}
  try { localStorage.setItem(BUS_KEY, JSON.stringify(msg)); } catch (e) {}
}

try {
  _busChan = new BroadcastChannel('quiz-pult-v1');
  _busChan.onmessage = e => _recv(e.data);
} catch (e) { /* старые браузеры — обойдёмся остальными каналами */ }

window.addEventListener('message', e => {
  const d = e.data;
  if (d && typeof d === 'object' && d.__quizBus) _recv(d.__quizBus);
});

window.addEventListener('storage', e => {
  if (e.key === BUS_KEY && e.newValue) {
    try { _recv(JSON.parse(e.newValue)); } catch (err) {}
  }
});

/* ---------- зумер «время вышло» (Web Audio, без файлов) ----------
   Четыре звука на выбор:
   • alarm — надоедливый механический будильник: молоточек дрожит
     между двумя звонками, каждый удар — звон + щелчок механизма;
   • buzz  — электронный зумер: три решительных сигнала,
     последний длиннее и «падает» тоном;
   • siren — сирена: три «взмаха» вверх-вниз;
   • bell  — громкий звонкий колокольчик: пять размашистых ударов,
     каждый — полный набор негармонических партиалов колокола
     (гум, прима, терция, квинта, номинал) с долгим звоном.
   Громкость — отдельным ползунком (зумер и тики отсчёта). */
let _actx = null;
function audioCtx() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!_actx) _actx = new AC();
  if (_actx.state === 'suspended') _actx.resume().catch(() => {});
  return _actx;
}

const BUZZ_KINDS = ['alarm', 'buzz', 'siren', 'bell', 'custom'];
const BUZZ_DUR_MS = { alarm: 2400, buzz: 900, siren: 1900, bell: 3200 };
let _buzzKind = 'alarm';
let _buzzVol = 0.8;

/* ---------- свой mp3 как звук зумера ----------
   Файл лежит в хранилище «media» под ключом buzz-custom, поэтому доступен
   и пульту, и окну проектора (хранилище общее). Окно без файла может
   запросить его по шине: needMedia → media. */
let _cbEl = null, _cbUrl = null, _cbDurMs = 0;

async function ensureCustomBuzz() {
  if (_cbEl) return _cbEl;
  let b = null;
  try { b = await idbGet('media', 'buzz-custom'); } catch (e) {}
  if (!b) {
    try { sendBus({ type: 'needMedia', id: 'buzz-custom' }); } catch (e) {}
    return null;
  }
  return applyCustomBuzzBlob(b);
}

function applyCustomBuzzBlob(b) {
  forgetCustomBuzz();
  _cbUrl = URL.createObjectURL(b);
  _cbEl = new Audio(_cbUrl);
  _cbEl.preload = 'auto';
  _cbEl.addEventListener('loadedmetadata', () => {
    _cbDurMs = Math.round((_cbEl.duration || 0) * 1000);
  });
  return _cbEl;
}

function forgetCustomBuzz() {
  if (_cbEl) { try { _cbEl.pause(); } catch (e) {} _cbEl = null; }
  if (_cbUrl) { try { URL.revokeObjectURL(_cbUrl); } catch (e) {} _cbUrl = null; }
  _cbDurMs = 0;
}

/* длительность выбранного звука — для паузы автоперехода после зумера */
function buzzDurMs(kind) {
  if (kind === 'custom') return _cbDurMs > 400 ? _cbDurMs : 1500;
  return BUZZ_DUR_MS[kind] || 1300;
}

function _playCustomBuzz(v) {
  if (_cbEl) {
    try {
      _cbEl.volume = v;
      _cbEl.currentTime = 0;
      const p = _cbEl.play();
      if (p && p.catch) p.catch(() => {});
    } catch (e) {}
    return;
  }
  /* файла ещё нет под рукой — грузим и на этот раз звучит запасной синтез */
  ensureCustomBuzz().catch(() => {});
  const ctx = audioCtx();
  if (!ctx) return;
  try { _buzzAlarm(ctx, ctx.currentTime + 0.02, v); } catch (e) {}
}

function _buzzVolOf(vol) {
  const v = vol != null && isFinite(vol) ? Number(vol) : _buzzVol;
  return clamp(v, 0, 1);
}

function playBuzzer(kind, vol) {
  const k = BUZZ_KINDS.indexOf(kind) !== -1 ? kind : _buzzKind;
  const v = _buzzVolOf(vol);
  if (v <= 0.001) return; /* громкость в ноль — молчим */
  if (k === 'custom') { _playCustomBuzz(v); return; }
  const ctx = audioCtx();
  if (!ctx) return;
  try {
    const t0 = ctx.currentTime + 0.02;
    if (k === 'buzz') _buzzElec(ctx, t0, v);
    else if (k === 'siren') _buzzSiren(ctx, t0, v);
    else if (k === 'bell') _buzzBell(ctx, t0, v);
    else _buzzAlarm(ctx, t0, v);
  } catch (e) { console.error(e); }
}

/* общий буфер шума (щёлчки механизма будильника) */
function _noiseBuf(ctx, sec) {
  const b = ctx.createBuffer(1, Math.max(1, Math.ceil(ctx.sampleRate * sec)), ctx.sampleRate);
  const ch = b.getChannelData(0);
  for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
  return b;
}

/* один удар колокольчика: синусоидальные партиалы с быстрым затуханием */
function _bellHit(ctx, dest, t, parts, vol) {
  parts.forEach(p => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = p.f;
    const peak = Math.max(0.0001, p.a * vol);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + p.d);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + p.d + 0.02);
  });
}

/* короткий «щелчок механизма» — полосовой фильтр по шуму; freq — центр
   полосы (по умолчанию 1700 Гц, для удара колокола ярче — 3000 Гц) */
function _clack(ctx, dest, t, vol, buf, freq) {
  const n = ctx.createBufferSource();
  n.buffer = buf;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq || 1700;
  bp.Q.value = 0.8;
  const g = ctx.createGain();
  g.gain.setValueAtTime(Math.max(0.0001, 0.28 * vol), t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
  n.connect(bp);
  bp.connect(g);
  g.connect(dest);
  n.start(t);
  n.stop(t + 0.05);
}

/* механический будильник: ~12 Гц дрожь молоточка между двумя звонками,
   попеременные удары с лёгкой случайной расстройкой + раскачка первых
   ударов; в конце — акцентный двойной удар */
function _buzzAlarm(ctx, t0, vol) {
  const master = ctx.createGain();
  master.gain.value = 1.0;
  master.connect(ctx.destination);
  const noise = _noiseBuf(ctx, 0.05);

  const N = 26;          /* ~2.2 с */
  const STEP = 0.085;   /* период удара молоточка */
  for (let i = 0; i < N; i++) {
    const t = t0 + i * STEP;
    const up = i % 2 === 0; /* молоточек бьёт попеременно в два звонка */
    const j = 1 + (Math.random() - 0.5) * 0.014;
    const ramp = i < 2 ? 0.55 + 0.225 * i : 1;
    _bellHit(ctx, master, t, [
      { f: (up ? 2360 : 2500) * j, a: 0.55, d: 0.13 },
      { f: (up ? 3240 : 3400) * j, a: 0.36, d: 0.09 }
    ], vol * ramp);
    _clack(ctx, master, t, vol * ramp * 0.5, noise);
    if (i === N - 1) {   /* финальный акцент — двойной удар */
      _bellHit(ctx, master, t + STEP * 0.55, [
        { f: 2430, a: 0.62, d: 0.22 },
        { f: 3320, a: 0.36, d: 0.16 }
      ], vol);
      _clack(ctx, master, t + STEP * 0.55, vol * 0.6, noise);
    }
  }
}

/* громкий звонкий колокольчик: пять размашистых ударов (~2,2 Гц — как
   яростно трясут ручной колокольчик), каждый удар — полный профиль
   негармонических партиалов настоящего колокола с долгим звоном;
   удары перекрываются — звук мощный и нарастающий */
function _buzzBell(ctx, t0, vol) {
  const master = ctx.createGain();
  master.gain.value = 0.58; /* суммарный уровень партиалов ~1×0,6 — выровнен с музыкой */
  master.connect(ctx.destination);
  const noise = _noiseBuf(ctx, 0.05);

  const BASE = 587; /* D5 — яркий ручной колокольчик */
  const PARTS = [
    { r: 0.50, a: 0.30, d: 1.35 }, /* гум — низкий гул */
    { r: 1.00, a: 0.55, d: 1.10 }, /* прима — основной тон */
    { r: 1.19, a: 0.28, d: 0.85 }, /* терция — фирменная негармоничность */
    { r: 1.48, a: 0.30, d: 0.75 }, /* квинта */
    { r: 2.00, a: 0.26, d: 0.55 }, /* номинал — блеск */
    { r: 2.67, a: 0.16, d: 0.38 },
    { r: 3.36, a: 0.12, d: 0.28 }
  ];

  const N = 5, STEP = 0.45;
  for (let i = 0; i < N; i++) {
    const t = t0 + i * STEP;
    const j = 1 + (Math.random() - 0.5) * 0.008; /* живая расстройка ударов */
    const ramp = i === 0 ? 0.85 : 1; /* первый замах чуть мягче */
    _bellHit(ctx, master, t, PARTS.map(p => ({ f: BASE * p.r * j, a: p.a, d: p.d })), vol * ramp);
    _clack(ctx, master, t, vol * ramp * 0.8, noise, 3000); /* яркий стук язычка */
  }
}

/* электронный зумер: три решительных сигнала 784 Гц, последний длиннее
   и с падением тона — «время закончилось» */
function _buzzElec(ctx, t0, vol) {
  [[0, 0.16, 784, 740], [0.22, 0.16, 784, 740], [0.44, 0.38, 784, 622]].forEach(b => {
    const t = t0 + b[0], d = b[1];
    const o = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const g = ctx.createGain();
    const g2 = ctx.createGain();
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 2400;
    flt.Q.value = 1;
    o.type = 'square';
    o.frequency.setValueAtTime(b[2], t);
    o.frequency.exponentialRampToValueAtTime(b[3], t + d);
    o2.type = 'square';
    o2.frequency.value = b[2] * 2; /* верхний частичный тон — плотнее тембр */
    const peak = Math.max(0.0001, 0.7 * vol);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.012);
    g.gain.setValueAtTime(peak, t + Math.max(0.02, d - 0.03));
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    g2.gain.value = 0.18;
    o.connect(g);
    g.connect(flt);
    o2.connect(g2);
    g2.connect(flt);
    flt.connect(ctx.destination);
    o.start(t); o.stop(t + d + 0.02);
    o2.start(t); o2.stop(t + d + 0.02);
  });
}

/* сирена: три «взмаха» 480→1060→480 Гц, пила через lowpass */
function _buzzSiren(ctx, t0, vol) {
  const o = ctx.createOscillator();
  const flt = ctx.createBiquadFilter();
  const g = ctx.createGain();
  o.type = 'sawtooth';
  flt.type = 'lowpass';
  flt.frequency.value = 2000;
  flt.Q.value = 1.4;
  const peak = Math.max(0.0001, 0.68 * vol);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + 0.03);
  g.gain.setValueAtTime(peak, t0 + 1.8);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.9);
  o.frequency.setValueAtTime(480, t0);
  for (let k = 0; k < 3; k++) {
    const t = t0 + k * 0.62;
    o.frequency.linearRampToValueAtTime(1060, t + 0.31);
    o.frequency.linearRampToValueAtTime(480, t + 0.62);
  }
  o.connect(flt);
  flt.connect(g);
  g.connect(ctx.destination);
  o.start(t0);
  o.stop(t0 + 1.95);
}

/* короткий «тик» обратного отсчёта (последние секунды таймера).
   secLeft — сколько целых секунд осталось; на последних трёх звук выше.
   vol — громкость сигналов (общая с зумером). */
function playTick(secLeft, vol) {
  const ctx = audioCtx();
  if (!ctx) return;
  const v = _buzzVolOf(vol);
  if (v <= 0.001) return;
  try {
    const t0 = ctx.currentTime + 0.01;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = secLeft <= 3 ? 1318.5 : 880;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.9 * v, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.13);
    o.connect(g);
    g.connect(ctx.destination);
    o.start(t0);
    o.stop(t0 + 0.15);
  } catch (e) { /* звук не критичен */ }
}

/* ---------- импорт PDF через встроенный pdf.js ---------- */
function pdfjsReady() {
  if (!window.pdfjsLib) return false;
  try {
    const srcEl = document.getElementById('pdfWorkerSrc');
    if (srcEl && !window.__pdfWorkerUrl) {
      const code = srcEl.textContent;
      window.__pdfWorkerUrl = URL.createObjectURL(
        new Blob([code], { type: 'application/javascript' })
      );
    }
    if (window.__pdfWorkerUrl) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = window.__pdfWorkerUrl;
    }
  } catch (e) { console.error('worker', e); }
  return true;
}

async function importPdf(file, onProgress) {
  if (!pdfjsReady()) throw new Error('Встроенный pdf.js не загрузился');
  const buf = await file.arrayBuffer();
  const task = window.pdfjsLib.getDocument({ data: buf });
  const pdf = await task.promise;
  const out = [];
  const base = String(file.name || 'PDF').replace(/\.pdf$/i, '');
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const vp0 = page.getViewport({ scale: 1 });
    const scale = Math.min(2.5, 1600 / vp0.width);
    const vp = page.getViewport({ scale });
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(vp.width));
    c.height = Math.max(1, Math.round(vp.height));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
    out.push({ id: uid(), name: base + ' · слайд ' + i, blob: blob });
    if (onProgress) onProgress(i, pdf.numPages);
    await new Promise(r => setTimeout(r, 0));
  }
  try { await pdf.destroy(); } catch (e) {}
  return out;
}

/* ---------- демо-слайды (рисуются на canvas) ---------- */
function _wrapText(ctx, text, maxW) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  words.forEach(w => {
    const t = line ? line + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; }
    else line = t;
  });
  if (line) lines.push(line);
  return lines;
}

function _drawSlide(kind, main, sub) {
  const W = 1600, H = 900;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');

  const g = x.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#0c1226');
  g.addColorStop(1, '#182136');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  x.fillStyle = 'rgba(251,191,36,0.10)';
  x.beginPath();
  x.arc(W * 0.86, H * 0.14, 300, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = 'rgba(52,211,153,0.07)';
  x.beginPath();
  x.arc(W * 0.12, H * 0.9, 260, 0, Math.PI * 2);
  x.fill();

  x.fillStyle = '#fbbf24';
  x.fillRect(80, 92, 130, 12);

  x.textBaseline = 'alphabetic';
  x.textAlign = 'center';

  if (kind === 'q' || kind === 'a') {
    const isQ = kind === 'q';
    x.font = '600 44px system-ui, "Segoe UI", Arial, sans-serif';
    x.fillStyle = isQ ? '#fbbf24' : '#34d399';
    x.fillText(isQ ? 'ВОПРОС' : 'ОТВЕТ', W / 2, 210);
    x.font = '700 76px system-ui, "Segoe UI", Arial, sans-serif';
    x.fillStyle = '#eef2ff';
    const lines = _wrapText(x, main, W - 340);
    const fs = lines.length > 3 ? 60 : 76;
    x.font = '700 ' + fs + 'px system-ui, "Segoe UI", Arial, sans-serif';
    const ls = lines.length > 3 ? lines.slice(0, 4) : lines;
    const startY = H / 2 - (ls.length - 1) * fs * 0.62 + fs * 0.3;
    ls.forEach((ln, i) => x.fillText(ln, W / 2, startY + i * fs * 1.24));
    if (sub) {
      x.font = '400 40px system-ui, "Segoe UI", Arial, sans-serif';
      x.fillStyle = 'rgba(238,242,255,0.55)';
      x.fillText(sub, W / 2, H - 110);
    }
  } else {
    x.font = '800 128px system-ui, "Segoe UI", Arial, sans-serif';
    x.fillStyle = '#eef2ff';
    x.fillText(main, W / 2, H / 2 + 40);
    if (sub) {
      x.font = '400 44px system-ui, "Segoe UI", Arial, sans-serif';
      x.fillStyle = 'rgba(238,242,255,0.6)';
      x.fillText(sub, W / 2, H / 2 + 150);
    }
  }
  return new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
}

async function makeDemoSlides() {
  const defs = [
    { k: 't', m: 'КВИЗ', s: 'демо-презентация · загрузите свой PDF', sec: 0 },
    { k: 'r', m: 'Раунд 1', s: 'Разминка', sec: 0 },
    { k: 'q', m: 'Сколько цветов у радуги?', sec: 20 },
    { k: 'a', m: 'Семь', sec: 0 },
    { k: 'q', m: 'Столица Австралии — Сидней?', s: 'не всё так очевидно', sec: 20 },
    { k: 'a', m: 'Канберра', sec: 0 },
    { k: 'q', m: 'Какая гора самая высокая в мире?', sec: 20 },
    { k: 'a', m: 'Эверест — 8849 м', sec: 0 },
    { k: 'r', m: 'Раунд 2', s: 'Общий круг', sec: 0 },
    { k: 'q', m: 'Сколько струн у классической гитары?', sec: 20 },
    { k: 'a', m: 'Шесть', sec: 0 },
    { k: 't', m: 'Спасибо за игру!', s: 'подводим итоги', sec: 0 },
  ];
  const out = [];
  for (const d of defs) {
    const blob = await _drawSlide(d.k, d.m, d.s);
    out.push({ id: uid(), name: (d.k === 'q' ? 'Вопрос: ' : d.k === 'a' ? 'Ответ: ' : '') + d.m, blob: blob, timerSec: d.sec });
  }
  return out;
}
