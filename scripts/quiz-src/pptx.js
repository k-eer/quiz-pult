/* ============================================================
   Квиз-пульт — поддержка PPTX: разбор и показ слайдов
   с текстом, картинками, таблицами и встроенными анимациями.
   Без внешних библиотек: ZIP распаковывается штатным
   DecompressionStream браузера (Chrome 103+, Firefox 113+).
   ============================================================ */
'use strict';

/* ============================================================
   ЧАСТЬ 1. ZIP-распаковка
   ============================================================ */

async function _inflateRaw(raw) {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([raw]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzipPptx(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  const lim = Math.max(0, u8.length - 22 - 65557);
  for (let i = u8.length - 22; i >= lim; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP-подпись не найдена — файл повреждён или это не PPTX');
  const n = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  const out = Object.create(null);
  const td = new TextDecoder();
  for (let k = 0; k < n; k++) {
    if (off + 46 > u8.length || dv.getUint32(off, true) !== 0x02014b50) break;
    const method = dv.getUint16(off + 10, true);
    const csize = dv.getUint32(off + 20, true);
    const nl = dv.getUint16(off + 28, true);
    const el = dv.getUint16(off + 30, true);
    const cl = dv.getUint16(off + 32, true);
    const lho = dv.getUint32(off + 42, true);
    const name = td.decode(u8.subarray(off + 46, off + 46 + nl));
    off += 46 + nl + el + cl;
    if (!name || name.charAt(name.length - 1) === '/') continue;
    if (lho + 30 > u8.length) continue;
    const nl2 = dv.getUint16(lho + 26, true);
    const el2 = dv.getUint16(lho + 28, true);
    const start = lho + 30 + nl2 + el2;
    if (start + csize > u8.length) continue;
    const raw = u8.subarray(start, start + csize);
    try {
      out[name] = method === 0 ? raw.slice() : method === 8 ? await _inflateRaw(raw) : null;
    } catch (e) { out[name] = null; }
  }
  return out;
}

/* ============================================================
   ЧАСТЬ 2. XML-хелперы (поиск по localName — не зависит от префиксов)
   ============================================================ */

function _xml(t) {
  try {
    const d = new DOMParser().parseFromString(t, 'application/xml');
    if (d.getElementsByTagName('parsererror').length) return null;
    return d.documentElement;
  } catch (e) { return null; }
}

const _kids = (el, name) => el
  ? Array.prototype.filter.call(el.children || [], c => c.localName === name)
  : [];
const _kid = (el, name) => {
  if (!el) return null;
  const cs = el.children;
  for (let i = 0; i < cs.length; i++) if (cs[i].localName === name) return cs[i];
  return null;
};
const _all = (root, name) => root
  ? Array.prototype.slice.call(root.getElementsByTagNameNS('*', name))
  : [];
const _first = (root, name) => {
  if (!root) return null;
  const r = root.getElementsByTagNameNS('*', name);
  return r.length ? r[0] : null;
};
/* атрибут без учёта префикса (r:embed и т.п.) */
function _attr(el, name) {
  if (!el) return null;
  let v = el.getAttribute(name);
  if (v != null && v !== '') return v;
  for (let i = 0; i < el.attributes.length; i++) {
    const a = el.attributes[i];
    if (a.localName === name && a.prefix) return a.value;
  }
  return null;
}
function _i(el, name) {
  if (!el) return null;
  const v = parseInt(el.getAttribute(name), 10);
  return isNaN(v) ? null : v;
}

/* rels-файл: rId -> {path} | {ext: url} */
function _rels(files, xmlPath) {
  const i = xmlPath.lastIndexOf('/');
  const dir = xmlPath.slice(0, i);
  const base = xmlPath.slice(i + 1);
  const rp = dir + '/_rels/' + base + '.rels';
  const root = files[rp] ? _xml(new TextDecoder().decode(files[rp])) : null;
  const map = {};
  if (root) {
    _all(root, 'Relationship').forEach(r => {
      const id = r.getAttribute('Id');
      let t = r.getAttribute('Target') || '';
      if (!id) return;
      if (r.getAttribute('TargetMode') === 'External') { map[id] = { ext: t }; return; }
      const parts = (dir + '/' + t).split('/');
      const st = [];
      for (const p of parts) {
        if (p === '.' || p === '') continue;
        if (p === '..') st.pop(); else st.push(p);
      }
      map[id] = { path: st.join('/') };
    });
  }
  return map;
}

/* ============================================================
   ЧАСТЬ 3. Тема, цвета, заливки
   ============================================================ */

function _themeOf(files, masterPath) {
  const rels = _rels(files, masterPath);
  for (const k in rels) {
    const t = rels[k].path;
    if (!t || !/theme\d*\.xml$/.test(t) || !files[t]) continue;
    const root = _xml(new TextDecoder().decode(files[t]));
    if (!root) continue;
    const colors = {};
    const scheme = _first(root, 'clrScheme');
    if (scheme) {
      Array.prototype.forEach.call(scheme.children, c => {
        const srgb = _first(c, 'srgbClr');
        const sys = _first(c, 'sysClr');
        colors[c.localName] = srgb ? (srgb.getAttribute('val') || '000000')
          : (sys ? (sys.getAttribute('lastClr') || '000000') : '000000');
      });
    }
    const fonts = { major: 'Calibri', minor: 'Calibri' };
    const fs = _first(root, 'fontScheme');
    if (fs) {
      const mj = _first(fs, 'majorFont');
      const mn = _first(fs, 'minorFont');
      const l1 = mj && _first(mj, 'latin');
      const l2 = mn && _first(mn, 'latin');
      if (l1 && l1.getAttribute('typeface')) fonts.major = l1.getAttribute('typeface');
      if (l2 && l2.getAttribute('typeface')) fonts.minor = l2.getAttribute('typeface');
    }
    /* стили заливки темы: fillStyleLst / bgFillStyleLst (для bgRef и fillRef) */
    const fmt = { fill: [], bg: [] };
    const fmtEl = _first(root, 'fmtScheme');
    if (fmtEl) {
      const grab = name => {
        const lst = _kid(fmtEl, name);
        return lst ? Array.prototype.slice.call(lst.children) : [];
      };
      fmt.fill = grab('fillStyleLst');
      fmt.bg = grab('bgFillStyleLst');
    }
    return { colors: colors, fonts: fonts, fmt: fmt };
  }
  return {
    colors: { dk1: '000000', lt1: 'ffffff', dk2: '44546a', lt2: 'e7e6e6' },
    fonts: { major: 'Calibri', minor: 'Calibri' },
    fmt: { fill: [], bg: [] }
  };
}

function _clrMapOf(masterRoot) {
  const el = _first(masterRoot, 'clrMap');
  const map = {};
  ['bg1', 'tx1', 'bg2', 'tx2', 'accent1', 'accent2', 'accent3', 'accent4',
    'accent5', 'accent6', 'hlink', 'folHlink'].forEach(k => {
    map[k] = (el && el.getAttribute(k)) || k;
  });
  return map;
}

function _schemeColor(name, th, cm) {
  if (!name) return null;
  const slot = cm[name] || name;
  return th.colors[slot] || th.colors[name] || null;
}

/* названия предустановленных цветов prstClr -> hex (наиболее употребимые) */
const _PRST_COLORS = {
  black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF',
  yellow: 'FFFF00', cyan: '00FFFF', magenta: 'FF00FF', gray: '808080', grey: '808080',
  darkGray: '404040', lightGray: 'C0C0C0', orange: 'FFA500', pink: 'FFC0CB', purple: '800080',
  brown: 'A52A2A', gold: 'FFD700', lightBlue: 'ADD8E6', darkBlue: '00008B', navy: '000080',
  skyBlue: '87CEEB', teal: '008080', lime: '00FF00', olive: '808000', maroon: '800000',
  aqua: '00FFFF', fuchsia: 'FF00FF', silver: 'C0C0C0', ivory: 'FFFFF0', beige: 'F5F5DC'
};

/* разбор <a:srgbClr|schemeClr|sysClr> с модификаторами (lumMod/lumOff/shade/tint/alpha).
   phClr — цвет-заполнитель из bgRef/fillRef (для schemeClr val="phClr"). */
function _colorEl(c, th, cm, phClr) {
  if (!c) return null;
  let hex = null;
  const nm = c.localName;
  if (nm === 'srgbClr') hex = (c.getAttribute('val') || '').replace('#', '');
  else if (nm === 'prstClr') {
    const v = c.getAttribute('val') || '';
    hex = /^[0-9a-f]{6}$/i.test(v) ? v : (_PRST_COLORS[v] || '000000');
  }
  else if (nm === 'sysClr') hex = (c.getAttribute('lastClr') || '000000').replace('#', '');
  else if (nm === 'schemeClr') {
    const v = c.getAttribute('val');
    hex = (v === 'phClr' && phClr) ? phClr.replace('#', '') : _schemeColor(v, th, cm);
  }
  else if (nm === 'scrgbClr') {
    const r = parseFloat(c.getAttribute('r')) || 0;
    const g = parseFloat(c.getAttribute('g')) || 0;
    const b = parseFloat(c.getAttribute('b')) || 0;
    hex = Math.round(clamp(r, 0, 1) * 255).toString(16).padStart(2, '0') +
      Math.round(clamp(g, 0, 1) * 255).toString(16).padStart(2, '0') +
      Math.round(clamp(b, 0, 1) * 255).toString(16).padStart(2, '0');
  }
  if (!hex) return null;
  if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
  let r = parseInt(hex.slice(0, 2), 16) || 0;
  let g = parseInt(hex.slice(2, 4), 16) || 0;
  let b = parseInt(hex.slice(4, 6), 16) || 0;
  Array.prototype.forEach.call(c.children, m => {
    const v = (_i(m, 'val') || 0) / 100000;
    const t = m.localName;
    if (t === 'lumMod' || t === 'shade') { r *= v; g *= v; b *= v; }
    else if (t === 'lumOff' || t === 'tint') { r += 255 * v; g += 255 * v; b += 255 * v; }
  });
  const alphaEl = _kid(c, 'alpha');
  const alpha = alphaEl ? clamp((_i(alphaEl, 'val') || 100000) / 100000, 0, 1) : null;
  const hx = v => ('0' + Math.round(clamp(v, 0, 255)).toString(16)).slice(-2);
  return { c: '#' + hx(r) + hx(g) + hx(b), a: alpha };
}

/* первый цвет внутри контейнера (solidFill и т.п.) */
function _colorOf(container, th, cm, phClr) {
  if (!container) return null;
  const c = _first(container, 'srgbClr') || _first(container, 'sysClr') ||
    _first(container, 'schemeClr') || _first(container, 'prstClr') ||
    _first(container, 'scrgbClr');
  return _colorEl(c, th, cm, phClr);
}

/* прямой цвет-потомок rPr/defRPr (solidFill и т.п.) */
function _directColor(el, th, cm) {
  if (!el) return null;
  const sf = _kid(el, 'solidFill') || _kid(el, 'gradFill');
  return _colorOf(sf, th, cm);
}

/* разбор одного спецификатора заливки (a:solidFill / a:gradFill / a:blipFill / a:pattFill)
   mediaFor резолвит картинки, mediaFb — запасную (растровую копию SVG) */
function _fillFromSpec(spec, th, cm, mediaFor, phClr, mediaFb) {
  if (!spec) return null;
  const nm = spec.localName;
  if (nm === 'solidFill') {
    const c = _colorOf(spec, th, cm, phClr);
    return c ? { t: 'solid', c: c.c, a: c.a } : null;
  }
  if (nm === 'gradFill') {
    const stops = _all(spec, 'gs').map(gs => {
      const c = _colorOf(gs, th, cm, phClr);
      return {
        p: (_i(gs, 'pos') || 0) / 100000,
        c: c ? c.c : '#888888',
        a: c ? c.a : null
      };
    }).sort((a, b) => a.p - b.p);
    if (stops.length) {
      const lin = _first(spec, 'lin');
      const pathEl = _first(spec, 'path');
      if (pathEl) {
        /* радиальный градиент (pathCircle/pathRect/pathShape) */
        return { t: 'grad', stops: stops, radial: 1 };
      }
      return { t: 'grad', stops: stops, ang: lin ? (_i(lin, 'ang') || 0) / 60000 : 90 };
    }
    return null;
  }
  if (nm === 'pattFill') {
    /* узор приближаем сплошным цветом переднего плана */
    const fg = _first(spec, 'fgClr');
    const c = fg ? _colorOf(fg, th, cm, phClr) : null;
    if (c) return { t: 'solid', c: c.c, a: c.a };
    return null;
  }
  if (nm === 'blipFill' && mediaFor) {
    const blipEl = _first(spec, 'blip');
    const rid = _attr(blipEl, 'embed') || _attr(blipEl, 'link');
    const m = rid ? mediaFor(rid) : null;
    if (m) {
      const src = _first(spec, 'srcRect');
      const crop = src ? {
        l: (_i(src, 'l') || 0) / 100000, r: (_i(src, 'r') || 0) / 100000,
        t: (_i(src, 't') || 0) / 100000, b: (_i(src, 'b') || 0) / 100000
      } : null;
      const out = { t: 'img', m: m, crop: crop };
      const fb = mediaFb && rid ? mediaFb(rid) : null;
      if (fb) out.fb = fb;
      return out;
    }
  }
  return null;
}

/* заливка spPr/bgPr; mediaFor резолвит картинки, mediaFb — запасной вариант, phClr — цвет из bgRef/fillRef */
function _fillOf(container, th, cm, mediaFor, phClr, mediaFb) {
  if (!container) return null;
  if (_kid(container, 'noFill')) return null;
  const kids = container.children || [];
  for (let i = 0; i < kids.length; i++) {
    const k = kids[i];
    if (k.localName === 'solidFill' || k.localName === 'gradFill' ||
      k.localName === 'blipFill' || k.localName === 'pattFill') {
      const f = _fillFromSpec(k, th, cm, mediaFor, phClr, mediaFb);
      if (f) return f;
    }
  }
  return null;
}

function _lineOf(spPr, th, cm, styleRef) {
  const ln = _kid(spPr, 'ln');
  if (ln && _kid(ln, 'noFill')) return null;
  let c = null, w = null, dash = null;
  if (ln) {
    const col = _directColor(ln, th, cm);
    if (col) c = col.c;
    const wv = _i(ln, 'w');
    if (wv) w = wv;
    const pd = _kid(ln, 'prstDash');
    if (pd) {
      const v = pd.getAttribute('val') || '';
      /* solid — сплошная; dot и sysDot — точечный; семейство
         dash-штрихпунктиров — ближайший CSS-аналог dashed */
      if (v === 'solid') dash = '';
      else if (v.indexOf('dot') !== -1 && v.indexOf('dash') !== -1) dash = 'dashed';
      else if (v.indexOf('dot') !== -1) dash = 'dotted';
      else if (v.toLowerCase().indexOf('dash') !== -1) dash = 'dashed';
    }
  }
  if (!c && styleRef && styleRef.ln) c = styleRef.ln.c;
  if (!w && styleRef && styleRef.ln && styleRef.ln.w) w = styleRef.ln.w;
  if (!c) return null;
  return { c: c, w: w, dash: dash };
}

/* ссылки стиля темы (p:style) — цвета/толщина по умолчанию, заливка из fillStyleLst */
function _styleRef(spEl, th, cm, mediaFor, mediaFb) {
  const st = _kid(spEl, 'style');
  if (!st) return null;
  const out = {};
  const lnRef = _kid(st, 'lnRef');
  if (lnRef) {
    const col = _colorOf(lnRef, th, cm);
    const idx = clamp(_i(lnRef, 'idx') || 1, 1, 3);
    const ws = [6350, 12700, 19050];
    out.ln = { c: col ? col.c : null, w: ws[idx - 1] };
  }
  const fillRef = _kid(st, 'fillRef');
  if (fillRef) {
    const idx = clamp(_i(fillRef, 'idx') || 0, 0, 3);
    const col = _colorOf(fillRef, th, cm);
    out.fill = { idx: idx, c: col ? col.c : null, fill: null };
    if (idx > 0 && th.fmt && th.fmt.fill.length >= idx) {
      out.fill.fill = _fillFromSpec(th.fmt.fill[idx - 1], th, cm, mediaFor,
        col ? col.c : null, mediaFb);
    }
  }
  return out;
}

/* геометрия фигуры -> тип для CSS */
/* внутренний радиус луча звезды по числу лучей: дефолты OOXML
   (presetShapeDefinitions.xml: ir = 2·adj/100000; star4 12500, star5 19098,
   star6 28868, star7 34601, star8/12/16/24/32 37500, star10 42533).
   До фикса star4 рисовался «толстой» звездой (ir 0.5) вместо изящной
   PowerPoint-вёрстки с ir 0.25 — и потому читался как квадратик. */
const STAR_IR = { 3: 0.3, 4: 0.25, 5: 0.382, 6: 0.577, 7: 0.692, 8: 0.75,
  10: 0.851, 12: 0.75, 16: 0.75, 20: 0.8, 24: 0.75, 32: 0.75 };

/* N-конечная звезда как polygon: внешний радиус 50%, внутренний 50%·ir,
   первый луч — строго вверх; до фикса все звёзды кроме star5 были квадратами */
function _starClip(n, ir) {
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const ang = -Math.PI / 2 + (i * Math.PI) / n;
    const r = 50 * (i % 2 === 0 ? 1 : ir);
    pts.push((50 + r * Math.cos(ang)).toFixed(2) + '% ' + (50 + r * Math.sin(ang)).toFixed(2) + '%');
  }
  return pts.join(', ');
}

/* adj из avLst: gd имеет атрибут fmla="val 25000" (число после val) */
function _adjOf(avLst) {
  for (let i = 0; avLst && i < avLst.length; i++) {
    const f = avLst[i].getAttribute('fmla') || '';
    const m = /val\s+(-?\d+(?:\.\d+)?)/.exec(f);
    if (m) return parseFloat(m[1]);
    const a = avLst[i].getAttribute('adj');
    if (a != null && a !== '' && !isNaN(Number(a))) return Number(a);
  }
  return null;
}

function _geomOf(prst, avLst) {
  const adj = _adjOf(avLst);
  /* звёзды и печати: star4/5/6/7/8/10/12/16/24/32, seal, sealN */
  const st = /^(?:star|seal)(\d+)$/.exec(prst);
  if (st) {
    const n = clamp(parseInt(st[1], 10) || 5, 3, 40);
    const ir = adj != null ? clamp(2 * adj / 100000, 0.05, 0.95) : (STAR_IR[n] || 0.55);
    return { g: 'clip', clip: _starClip(n, ir) };
  }
  if (prst === 'seal' || prst === 'irregularSeal1' || prst === 'irregularSeal2') {
    return { g: 'clip', clip: _starClip(16, 0.8) };
  }
  switch (prst) {
    case 'rect': case 'flowChartProcess': case 'flowChartDecision': return { g: 'rect' };
    case 'roundRect': case 'round2SameRect': case 'flowChartAlternateProcess':
      return { g: 'round', rad: clamp(adj != null ? adj / 100000 : 0.16667, 0, 0.5) };
    case 'ellipse': case 'flowChartConnector': case 'flowChartStart': case 'flowChartEnd':
      return { g: 'ellipse' };
    case 'triangle': case 'flowChartExtract':
      return { g: 'clip', clip: '50% 0, 100% 100%, 0 100%' };
    case 'rtTriangle':
      return { g: 'clip', clip: '0 0, 0 100%, 100% 100%' };
    case 'diamond': case 'flowChartDecision2':
      return { g: 'clip', clip: '50% 0, 100% 50%, 50% 100%, 0 50%' };
    case 'pentagon': case 'homePlate':
      return { g: 'clip', clip: '0 0, 60% 0, 100% 50%, 60% 100%, 0 100%' };
    case 'hexagon':
      return { g: 'clip', clip: '25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%' };
    case 'chevron':
      return { g: 'clip', clip: '0 0, 72% 0, 100% 50%, 72% 100%, 0 100%, 28% 50%' };
    case 'rightArrow':
      return { g: 'clip', clip: '0 30%, 55% 30%, 55% 5%, 100% 50%, 55% 95%, 55% 70%, 0 70%' };
    case 'leftArrow':
      return { g: 'clip', clip: '100% 30%, 45% 30%, 45% 5%, 0 50%, 45% 95%, 45% 70%, 100% 70%' };
    case 'upArrow':
      return { g: 'clip', clip: '30% 100%, 30% 45%, 5% 45%, 50% 0, 95% 45%, 70% 45%, 70% 100%' };
    case 'downArrow':
      return { g: 'clip', clip: '30% 0, 30% 55%, 5% 55%, 50% 100%, 95% 55%, 70% 55%, 70% 0' };
    case 'plus': case 'mathPlus':
      return { g: 'clip', clip: '35% 0, 65% 0, 65% 35%, 100% 35%, 100% 65%, 65% 65%, 65% 100%, 35% 100%, 35% 65%, 0 65%, 0 35%, 35% 35%' };
    case 'parallelogram':
      return { g: 'clip', clip: '15% 0, 100% 0, 85% 100%, 0 100%' };
    case 'trapezoid':
      return { g: 'clip', clip: '15% 0, 85% 0, 100% 100%, 0 100%' };
    case 'donut': case 'blockArc': case 'pie': case 'arc':
      return { g: 'ellipse' };
    case 'line': case 'straightConnector1': case 'bentConnector2':
    case 'bentConnector3': case 'curvedConnector3':
      return { g: 'line' };
    default:
      return { g: 'rect' };
  }
}

/* ---------- custGeom: произвольный векторный контур → путь SVG ----------
   PowerPoint хранит «нарисованные от руки»/импортированные векторные
   контуры как pathLst в локальных координатах (path w/h растягивается
   на габарит фигуры). Переводим в атрибут d и рисуем как <svg><path>.
   До этого такие фигуры превращались в белый прямоугольник. */
function _vecOf(cust) {
  const lst = _first(cust, 'pathLst');
  if (!lst) return null;
  const ptOf = p => {
    const x = parseFloat(p.getAttribute('x')), y = parseFloat(p.getAttribute('y'));
    if (isNaN(x) || isNaN(y)) return null;
    return (Math.round(x * 10) / 10) + ' ' + (Math.round(y * 10) / 10);
  };
  let d = '';
  let nPts = 0;
  /* viewBox: локальная система координат первого пути */
  let w = 0, h = 0;
  Array.prototype.forEach.call(lst.children, pathEl => {
    if (pathEl.localName !== 'path') return;
    const pw = parseFloat(pathEl.getAttribute('w')), ph = parseFloat(pathEl.getAttribute('h'));
    if (!pw || !ph || isNaN(pw) || isNaN(ph)) return;
    if (!w) { w = pw; h = ph; }
    Array.prototype.forEach.call(pathEl.children, cmd => {
      const nm = cmd.localName;
      if (nm === 'close') { d += 'Z'; return; }
      const pts = _kids(cmd, 'pt').map(ptOf);
      if (pts.some(p => !p)) return;
      if (nm === 'moveTo' && pts[0]) { d += 'M' + pts[0]; nPts++; }
      else if (nm === 'lnTo' && pts[0]) { d += 'L' + pts[0]; nPts++; }
      else if (nm === 'cubicBezTo' && pts.length >= 3) {
        d += 'C' + pts[0] + ' ' + pts[1] + ' ' + pts[2]; nPts += 3;
      } else if (nm === 'quadBezTo' && pts.length >= 2) {
        d += 'Q' + pts[0] + ' ' + pts[1]; nPts += 2;
      }
    });
    d += 'Z';
  });
  if (!w || !h || nPts < 2) return null;
  return { d: d, w: w, h: h };
}

/* ============================================================
   ЧАСТЬ 4. Анимации (p:timing -> шаги)
   ============================================================ */

function _dirFromSub(sub) {
  const v = sub & 15;
  if (v & 4) return 'b';
  if (v & 1) return 't';
  if (v & 2) return 'r';
  if (v & 8) return 'l';
  return 'b';
}

function _classifyEffect(ct, presetClass) {
  const pid = _i(ct, 'presetID') || 0;
  const sub = _i(ct, 'presetSubtype') || 0;
  /* длительность эффекта: максимум из cTn поведений (мс) */
  let durMs = 0;
  _all(ct, 'cTn').forEach(b => {
    const dd = _i(b, 'dur');
    if (dd && dd > durMs && dd < 2147483647) durMs = dd;
  });
  const dur = durMs ? clamp(durMs, 120, 4000) : 0;
  if (presetClass === 'exit') return { op: 'hide', anim: 'fade', dir: '', dur: dur };
  if (presetClass === 'emph') return { op: 'pulse', anim: 'pulse', dir: '', dur: dur };
  if (presetClass === 'path' || presetClass === 'mediacall' ||
    presetClass === 'verb' || presetClass === 'media') return null;
  /* entrance: смотрим на реальные поведения */
  let filter = null;
  _all(ct, 'animEffect').forEach(ae => { if (!filter) filter = ae.getAttribute('filter'); });
  const hasSet = !!_first(ct, 'set');
  const hasAnim = !!_first(ct, 'anim');
  const hasScale = !!_first(ct, 'animScale');
  const hasRot = !!_first(ct, 'animRot');
  let anim = 'fade', dir = '';
  if (filter) {
    const m = filter.match(/^\s*([a-z]+)/i);
    const f = m ? m[1].toLowerCase() : '';
    const dm = filter.match(/\((\w+)\)/);
    const fdir = dm ? dm[1].toLowerCase() : '';
    if (f === 'fade') anim = 'fade';
    else if (f === 'wipe') { anim = 'wipe'; dir = ['up', 'down', 'left', 'right'].indexOf(fdir) >= 0 ? fdir : 'right'; }
    else if (f === 'circle' || f === 'box' || f === 'diamond' || f === 'plus') anim = 'zoom';
    else if (f === 'zoom' || f === 'stretch') anim = 'zoom';
    else anim = 'fade';
  } else if (hasScale) {
    anim = 'zoom';
  } else if (pid === 2 || (hasAnim && pid === 2)) {
    anim = 'fly'; dir = _dirFromSub(sub);
  } else if (hasRot) {
    anim = 'zoom';
  } else if (pid === 1 && !hasAnim && !hasScale) {
    anim = 'appear';
  }
  const out = { op: 'show', anim: anim, dir: dir };
  if (dur) out.dur = dur;
  return out;
}

function _parseTiming(slideRoot) {
  const timing = _kid(slideRoot, 'timing');
  const steps = [];
  if (!timing) return steps;
  let main = null;
  _all(timing, 'seq').forEach(s => {
    const ct = _kid(s, 'cTn');
    if (ct && ct.getAttribute('nodeType') === 'mainSeq') main = ct;
  });
  if (!main) return steps;
  const list = _kid(main, 'childTnLst');
  if (!list) return steps;
  _kids(list, 'par').forEach(g => {
    const gcTn = _kid(g, 'cTn');
    if (!gcTn) return;
    let auto = 0;
    let withPrev = 0; /* «с предыдущим» — отсчёт от старта, а не от конца эффекта */
    const stl = _kid(gcTn, 'stCondLst');
    const cond = stl && _kid(stl, 'cond');
    const d = cond && cond.getAttribute('delay');
    if (d && d !== 'indefinite') auto = parseInt(d, 10) || 0;
    /* группа без клика (после предыдущего/с предыдущим + onBegin) стартует сама */
    if (!auto) {
      const cts = _all(g, 'cTn');
      const hasClick = cts.some(ct => ct.getAttribute('nodeType') === 'clickEffect');
      const onBegin = !!(stl && Array.prototype.some.call(
        stl.getElementsByTagNameNS('*', 'cond'), c => c.getAttribute('evt') === 'onBegin'));
      if (!hasClick && onBegin) {
        let firstDelay = 0;
        cts.forEach(ct => {
          if (firstDelay || !ct.getAttribute('presetClass')) return;
          const c2 = _kid(_kid(ct, 'stCondLst'), 'cond');
          const dd = c2 && c2.getAttribute('delay');
          if (dd && dd !== 'indefinite') firstDelay = parseInt(dd, 10) || 0;
        });
        auto = firstDelay || 200;
        withPrev = 1;
      }
    }
    const acts = [];
    _all(g, 'cTn').forEach(ct => {
      const pc = ct.getAttribute('presetClass');
      if (!pc) return;
      const tgt = _first(ct, 'spTgt');
      const spid = tgt && tgt.getAttribute('spid');
      if (!spid) return;
      const cls = _classifyEffect(ct, pc);
      if (cls) acts.push(Object.assign({ id: spid }, cls));
    });
    if (acts.length) steps.push({ auto: auto, withPrev: withPrev, acts: acts });
  });
  return steps;
}

/* ============================================================
   ЧАСТЬ 4б. Полноформатный разбор p:timing (payload v3)
   Группы mainSeq → эффекты → поведения (set/animEffect/animMotion/
   animScale/animRot/anim). Авто-группы (onBegin/«после предыдущего»)
   стартуют сами, click-группы — по «Далее». Всё сводится к трекам
   вида/прозрачности/движения/масштаба/поворота на фигуру.
   ============================================================ */

/* путь animMotion: "M 0 0 C x1 y1 x2 y2 ex ey C … E" → цепочка сегментов */
function _parseMotionPath(str) {
  const pts = { m: [0, 0], c: [] };
  const re = /([A-Za-z]+)((?:[^A-Za-z]+)?)/g;
  let mch;
  while ((mch = re.exec(String(str || '')))) {
    const cmd = mch[1];
    const nums = (mch[2] || '').trim().split(/\s+/).filter(v => v !== '')
      .map(Number).filter(v => !isNaN(v));
    if (cmd === 'M' && nums.length >= 2) { pts.m = [nums[0], nums[1]]; }
    else if (cmd === 'C' && nums.length >= 6) {
      pts.c.push([nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]]);
    }
  }
  return pts;
}

/* прогресс с учётом autoRev: «туда и обратно» */
function _uAutoRev(u, ar) {
  return ar ? 1 - Math.abs(2 * u - 1) : u;
}

/* ускорение/замедление (cTn accel/decel, доли длительности) */
function _easeAccelDecel(u, ac, dc) {
  if (!ac && !dc) return u;
  let a = clamp(ac || 0, 0, 1), d = clamp(dc || 0, 0, 1);
  if (a + d > 1) { const k = a + d; a = a / k; d = d / k; }
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  if (u < a && a > 0) return u * u / a;
  if (u > 1 - d && d > 0) { const v = (u - (1 - d)) / d; return 1 - d * (2 * v - v * v); }
  return u;
}

/* поведение эффекта → трек; effT — старт эффекта в группе (мс) */
function _behaviorTrack(el, effT, effCls) {
  const nm = el.localName;
  if (nm === 'set') {
    const to = _first(el, 'to');
    const sv = to ? _first(to, 'strVal') : null;
    const v = sv ? String(sv.getAttribute('val') || '')
      : (to ? String(to.getAttribute('val') || '') : '');
    const cb = _kid(el, 'cBhvr');
    let inner = 0;
    if (cb) {
      const bct = _kid(cb, 'cTn');
      const bst = bct && _kid(bct, 'stCondLst');
      const bc = bst && _kid(bst, 'cond');
      const bd = bc ? bc.getAttribute('delay') : null;
      if (bd && bd !== 'indefinite') inner = parseInt(bd, 10) || 0;
    }
    return { k: 'vis', t0: effT + inner, dur: 1, v: v !== 'hidden' };
  }
  const cb = _kid(el, 'cBhvr');
  if (!cb) return null;
  const bct = _kid(cb, 'cTn');
  let dur = 500, inner = 0, ac = 0, dc = 0, ar = false;
  if (bct) {
    const dv = _i(bct, 'dur');
    if (dv && dv > 0 && dv < 2147483647) dur = dv;
    const bst = _kid(bct, 'stCondLst');
    const bc = bst && _kid(bst, 'cond');
    const bd = bc ? bc.getAttribute('delay') : null;
    if (bd && bd !== 'indefinite') inner = parseInt(bd, 10) || 0;
    ac = parseFloat(bct.getAttribute('accel') || '') || 0;
    dc = parseFloat(bct.getAttribute('decel') || '') || 0;
    ar = bct.getAttribute('autoRev') === '1';
  }
  const t0 = effT + inner;
  if (nm === 'animEffect') {
    const tr = el.getAttribute('transition') || 'in';
    return { k: 'fade', t0: t0, dur: dur, a: tr === 'in' ? 0 : 1, b: tr === 'in' ? 1 : 0, ac: ac, dc: dc, ar: ar };
  }
  if (nm === 'animMotion') {
    return { k: 'mo', t0: t0, dur: dur, pts: _parseMotionPath(el.getAttribute('path')), ac: ac, dc: dc, ar: ar };
  }
  if (nm === 'animScale') {
    const grab = name => {
      const e = _kid(el, name);
      return e ? { x: (parseFloat(e.getAttribute('x')) || 100000) / 100000, y: (parseFloat(e.getAttribute('y')) || 100000) / 100000 } : null;
    };
    const from = grab('from'), to = grab('to'), by = grab('by');
    let x0 = from ? from.x : 1, y0 = from ? from.y : 1;
    let x1 = to ? to.x : (by ? by.x : 1), y1 = to ? to.y : (by ? by.y : 1);
    if (!to && !by) { x1 = x0; y1 = y0; }
    return { k: 'sc', t0: t0, dur: dur, x0: x0, y0: y0, x1: x1, y1: y1, ac: ac, dc: dc, ar: ar };
  }
  if (nm === 'animRot') {
    const fromA = _i(el, 'from') / 60000, toA = _i(el, 'to') / 60000, byA = _i(el, 'by') / 60000;
    const r0 = isNaN(fromA) ? null : fromA;
    let r1 = isNaN(toA) ? null : toA;
    if (r1 == null) r1 = isNaN(byA) ? null : byA;
    if (r1 == null) return null;
    return { k: 'rot', t0: t0, dur: dur, r0: r0 != null ? r0 : 0, r1: r1, ac: ac, dc: dc, ar: ar };
  }
  if (nm === 'anim') {
    /* generic-анимация позиции: ppt_x/ppt_y с формулами вида #ppt_x-0.35 */
    const attrs = _all(cb, 'attrName').map(a => a.getAttribute('value') || a.textContent || '');
    const isX = attrs.some(v => v === 'ppt_x');
    const isY = attrs.some(v => v === 'ppt_y');
    if (!isX && !isY) return null;
    const tavLst = _kid(el, 'tavLst');
    if (!tavLst) return null;
    const kfs = [];
    _kids(tavLst, 'tav').forEach(tav => {
      const tm = clamp((_i(tav, 'tm') || 0) / 1000, 0, 1);
      const val = _first(tav, 'strVal');
      const sv = val ? String(val.getAttribute('val') || '') : '';
      const f = /^#(ppt_x|ppt_y)(?:([+-])([\d.]+))?$/.exec(sv.replace(/\s+/g, ''));
      let dx = 0, dy = 0;
      if (f) {
        const off = f[1] === 'ppt_x' ? { x: 1, y: 0 } : { x: 0, y: 1 };
        const d = f[2] ? (parseFloat(f[3]) || 0) * (f[2] === '-' ? -1 : 1) : 0;
        dx = off.x ? d : 0; dy = off.y ? d : 0;
      } else if (/^-?[\d.]+$/.test(sv)) {
        dx = dy = parseFloat(sv);
      } else return; /* формула не разобрана — трек не создаём */
      kfs.push({ p: tm, x: dx, y: dy });
    });
    if (kfs.length < 2) return null;
    kfs.sort((a, b) => a.p - b.p);
    return { k: 'mv', t0: t0, dur: dur, kfs: kfs, ac: ac, dc: dc, ar: ar };
  }
  return null;
}

/* эффект (cTn с presetClass) → {t, spid, cls, dur, tracks} */
function _parseEffect(ct) {
  const tgt = _first(ct, 'spTgt');
  const spid = tgt && tgt.getAttribute('spid');
  if (!spid) return null;
  const stl = _kid(ct, 'stCondLst');
  const cd = stl && _kid(stl, 'cond');
  const dRaw = cd ? cd.getAttribute('delay') : '0';
  const base = dRaw && dRaw !== 'indefinite' ? (parseInt(dRaw, 10) || 0) : 0;
  const out = {
    t: base,
    spid: String(spid),
    cls: ct.getAttribute('presetClass') || '',
    nt: ct.getAttribute('nodeType') || '',
    dur: 0,
    tracks: []
  };
  const walk = node => {
    Array.prototype.forEach.call(node.children, ch => {
      const nm = ch.localName;
      if (nm === 'par' || nm === 'childTnLst') { walk(ch); return; }
      if (nm === 'cTn') {
        if (ch.getAttribute('presetClass')) return; /* вложенный эффект — отдельно */
        walk(ch); return;
      }
      const tk = _behaviorTrack(ch, out.t, out.cls);
      if (tk) out.tracks.push(tk);
    });
  };
  const lst = _kid(ct, 'childTnLst');
  if (lst) walk(lst);
  if (!out.tracks.length) return null;
  out.tracks.forEach(tk => { out.dur = Math.max(out.dur, tk.t0 - out.t + tk.dur); });
  return out;
}

/* весь p:timing → { groups: [{auto, delay, chain, end, effs}], click: N } */
function _parseAnim(slideRoot) {
  const timing = _kid(slideRoot, 'timing');
  if (!timing) return null;
  let main = null;
  _all(timing, 'seq').forEach(s => {
    const ct = _kid(s, 'cTn');
    if (ct && ct.getAttribute('nodeType') === 'mainSeq') main = ct;
  });
  if (!main) return null;
  const list = _kid(main, 'childTnLst');
  if (!list) return null;
  const groups = [];
  let click = 0;
  _kids(list, 'par').forEach(parEl => {
    const gcTn = _kid(parEl, 'cTn');
    if (!gcTn) return;
    let auto = false, autoDelay = 0, chain = false;
    const stl = _kid(gcTn, 'stCondLst');
    if (stl) {
      _kids(stl, 'cond').forEach(c => {
        const evt = c.getAttribute('evt');
        const d = c.getAttribute('delay');
        if (evt === 'onBegin' || evt === 'onNext' || evt === 'onPrev') {
          auto = true;
          autoDelay = Math.max(autoDelay, parseInt(d, 10) || 0);
        } else if (d && d !== 'indefinite') {
          auto = true;
          autoDelay = parseInt(d, 10) || 0;
          chain = true; /* «после предыдущего»: отсчёт от конца цепочки */
        }
      });
    }
    const effs = [];
    let prevEffEnd = 0;
    _all(parEl, 'cTn').forEach(ct => {
      if (!ct.getAttribute('presetClass')) return;
      const e = _parseEffect(ct);
      if (!e) return;
      if (e.nt === 'afterEffect' && prevEffEnd > 0) e.t = prevEffEnd + e.t;
      prevEffEnd = Math.max(prevEffEnd, e.t + e.dur);
      effs.push(e);
    });
    if (!effs.length) return;
    const end = effs.reduce((mx, e) => Math.max(mx, e.t + e.dur), 0);
    if (!auto) click++;
    groups.push({ auto: auto, delay: autoDelay, chain: chain, end: end, effs: effs });
  });
  if (!groups.length) return null;
  return { groups: groups, click: click };
}

/* разбор p:transition (может лежать внутри mc:AlternateContent — ищем на любой глубине) */
function _transOf(slideRoot) {
  const tr = _first(slideRoot, 'transition');
  if (!tr) return { name: 'fade', dur: 0.4 };
  /* длительность: p14:dur (мс) приоритетен, иначе spd */
  let dur = null;
  for (let i = 0; i < tr.attributes.length; i++) {
    const a = tr.attributes[i];
    if (a.localName === 'dur' && a.prefix) {
      const ms = parseInt(a.value, 10);
      if (!isNaN(ms) && ms > 0) dur = clamp(ms / 1000, 0.12, 2);
    }
  }
  const spd = tr.getAttribute('spd');
  if (dur == null) {
    if (spd === 'slow') dur = 0.8;
    else if (spd === 'fast') dur = 0.3;
    else dur = 0.5;
  }

  /* тип эффекта: перебираем детей (и вложенные mc:Choice/mc:Fallback) */
  let nm = '';
  let dir = '';
  const KNOWN = ['fade', 'push', 'wipe', 'cut', 'dissolve', 'zoom', 'cover', 'pull',
    'split', 'blinds', 'checker', 'checkerboard', 'circle', 'comb', 'diamond', 'newsflash',
    'plus', 'random', 'randomBar', 'strips', 'wedge', 'wheel', 'wheelReverse', 'morph',
    'ripple', 'vortex', 'glitter', 'honeycomb', 'shred', 'doors', 'window', 'ferris',
    'gallery', 'conveyor', 'pan', 'reveal', 'warp', 'flash', 'switch', 'flip'];
  const find = el => {
    if (!el || nm) return;
    Array.prototype.forEach.call(el.children, c => {
      if (nm) return;
      const ln = c.localName;
      if (KNOWN.indexOf(ln) >= 0) {
        nm = ln;
        dir = (c.getAttribute('dir') || '').toLowerCase();
      } else if (ln === 'AlternateContent' || ln === 'Fallback' || ln === 'Choice') {
        find(c);
      }
    });
  };
  find(tr);

  /* нормализация направления (l/r/u/d; углы — к ближайшей стороне) */
  const side = { l: 'l', r: 'r', u: 'u', d: 'd',
    lu: 'u', ru: 'u', ld: 'd', rd: 'd', ul: 'l', ur: 'r', dl: 'l', dr: 'r',
    tl: 'l', tr: 'r', bl: 'l', br: 'r' }[dir] || '';

  if (nm === 'push' || nm === 'cover' || nm === 'pull' ||
    nm === 'pan' || nm === 'conveyor' || nm === 'gallery' || nm === 'ferris') {
    return { name: 'push-' + (side || 'l'), dur: dur };
  }
  if (nm === 'wipe' || nm === 'strips') {
    return { name: 'wipe-' + (side || 'l'), dur: dur };
  }
  if (nm === 'cut' || nm === 'switch') return { name: 'cut', dur: 0.01 };
  if (nm === 'zoom' || nm === 'warp' || nm === 'vortex' || nm === 'ripple' ||
    nm === 'doors' || nm === 'window' || nm === 'flip') return { name: 'zoom', dur: dur };
  if (nm === 'morph') return { name: 'morph', dur: Math.max(dur, 0.7) };
  if (!nm) return { name: 'fade', dur: dur };
  /* остальные (fade/dissolve/blinds/checker/circle/comb/diamond/newsflash/plus/
     random/wedge/wheel/…) — приближаем плавным растворением */
  return { name: 'fade', dur: dur };
}

/* ============================================================
   ЧАСТЬ 5. Разбор слайда в payload (JSON)
   ============================================================ */

function _xfrmOf(el) {
  const spPr = _kid(el, 'spPr');
  if (spPr && _kid(spPr, 'xfrm')) return _kid(spPr, 'xfrm');
  const gxf = _kid(el, 'xfrm'); // graphicFrame
  return gxf || null;
}

function _groupTf(grpXfrm, tf) {
  const off = _kid(grpXfrm, 'off'), ext = _kid(grpXfrm, 'ext');
  const chOff = _kid(grpXfrm, 'chOff'), chExt = _kid(grpXfrm, 'chExt');
  const gx = _i(off, 'x') || 0, gy = _i(off, 'y') || 0;
  const gcx = _i(ext, 'cx') || 0, gcy = _i(ext, 'cy') || 0;
  const cx0 = _i(chOff, 'x') || 0, cy0 = _i(chOff, 'y') || 0;
  const ccx = _i(chExt, 'cx') || gcx || 1, ccy = _i(chExt, 'cy') || gcy || 1;
  const kx = gcx / (ccx || 1), ky = gcy / (ccy || 1);
  return {
    sx: tf.sx * kx, sy: tf.sy * ky,
    dx: (gx - cx0 * kx) * tf.sx + tf.dx,
    dy: (gy - cy0 * ky) * tf.sy + tf.dy
  };
}

/* объединение цепочки стилей (слайд -> макет -> мастер -> txStyles) */
function _chainProps(chain, lvl, th, cm) {
  const m = {};
  for (let i = chain.length - 1; i >= 0; i--) {
    const p = chain[i] && _kid(chain[i], 'lvl' + (lvl + 1) + 'pPr');
    if (!p) continue;
    const d = _kid(p, 'defRPr');
    if (d) {
      if (m.sz == null) { const v = _i(d, 'sz'); if (v) m.sz = v; }
      if (m.b == null && d.getAttribute('b') != null) m.b = d.getAttribute('b') !== '0' && d.getAttribute('b') !== 'false';
      if (m.i == null && d.getAttribute('i') != null) m.i = d.getAttribute('i') === '1' || d.getAttribute('i') === 'true';
      if (m.u == null && d.getAttribute('u') != null) m.u = d.getAttribute('u') !== 'none' && d.getAttribute('u') !== '0';
      if (m.color == null) { const c = _directColor(d, th, cm); if (c) m.color = c.c; }
      if (m.font == null) { const lt = _kid(d, 'latin'); if (lt && lt.getAttribute('typeface')) m.font = lt.getAttribute('typeface'); }
    }
    if (m.marL == null && _i(p, 'marL') != null) m.marL = _i(p, 'marL');
    if (m.indent == null && _i(p, 'indent') != null) m.indent = _i(p, 'indent');
    if (m.bullet == null) {
      if (_kid(p, 'buNone')) m.bullet = { t: 'none' };
      else {
        const bc = _kid(p, 'buChar');
        const ba = _kid(p, 'buAutoNum');
        if (bc) m.bullet = { t: 'char', ch: bc.getAttribute('char') || '•' };
        else if (ba) m.bullet = { t: 'num', fmt: ba.getAttribute('type') || 'arabicPeriod', st: _i(ba, 'startAt') || 1 };
      }
    }
    if (m.algn == null && p.getAttribute('algn')) m.algn = p.getAttribute('algn');
  }
  return m;
}

function _runProps(rPr, base, th, cm, Hpt, fit) {
  let sz = base.sz, b = base.b, i = base.i, u = base.u, color = base.color, font = base.font, spc = 0;
  if (rPr) {
    const v = _i(rPr, 'sz'); if (v) sz = v;
    if (rPr.getAttribute('b') != null) b = rPr.getAttribute('b') !== '0' && rPr.getAttribute('b') !== 'false';
    if (rPr.getAttribute('i') != null) i = rPr.getAttribute('i') === '1' || rPr.getAttribute('i') === 'true';
    if (rPr.getAttribute('u') != null) u = rPr.getAttribute('u') !== 'none' && rPr.getAttribute('u') !== '0';
    const c = _directColor(rPr, th, cm); if (c) color = c.c;
    const lt = _kid(rPr, 'latin'); if (lt && lt.getAttribute('typeface')) font = lt.getAttribute('typeface');
    const sv = _i(rPr, 'spc'); if (sv) spc = sv;
  }
  if (sz == null) sz = 1800;
  const out = { sz: (sz / 100) / Hpt * fit, b: !!b, i: !!i, u: !!u, c: color || null, f: font || null };
  if (spc) out.spc = (spc / 100) / Hpt * fit;
  return out;
}

function _txOf(el, ctx, inh, phGroup, hasPh) {
  const txBody = _kid(el, 'txBody');
  if (!txBody) return null;
  const bodyPr = _kid(txBody, 'bodyPr');
  const anchor = (bodyPr && bodyPr.getAttribute('anchor')) || 't';
  const nf = bodyPr && _first(bodyPr, 'normAutofit');
  const fit = nf ? clamp((_i(nf, 'fontScale') || 100000) / 100000, 0.3, 3) : 1;
  const Hpt = ctx.H / 12700;
  const gi = (n, d) => (bodyPr && _i(bodyPr, n) != null ? _i(bodyPr, n) : d);
  const ins = { l: gi('lIns', 91440) / ctx.H, r: gi('rIns', 91440) / ctx.H, t: gi('tIns', 45720) / ctx.H, b: gi('bIns', 45720) / ctx.H };

  const chain = [];
  const pushLs = sh => {
    if (!sh) return;
    const tb = _kid(sh, 'txBody');
    const ls = tb && _kid(tb, 'lstStyle');
    if (ls) chain.push(ls);
  };
  pushLs(el); pushLs(inh.lay); pushLs(inh.mas);
  if (ctx.masStyles) {
    const grpEl = _kid(ctx.masStyles, phGroup === 'title' ? 'titleStyle' : phGroup === 'body' ? 'bodyStyle' : 'otherStyle');
    if (grpEl) chain.push(grpEl);
  }

  const paras = [];
  _kids(txBody, 'p').forEach(pEl => {
    const pPr = _kid(pEl, 'pPr');
    const lvl = clamp(_i(pPr, 'lvl') || 0, 0, 8);
    const base = _chainProps(chain, lvl, ctx.th, ctx.cm);
    let bullet = base.bullet || null;
    if (pPr) {
      if (_kid(pPr, 'buNone')) bullet = { t: 'none' };
      else {
        const bc = _kid(pPr, 'buChar');
        const ba = _kid(pPr, 'buAutoNum');
        if (bc) bullet = { t: 'char', ch: bc.getAttribute('char') || '•' };
        else if (ba) bullet = { t: 'num', fmt: ba.getAttribute('type') || 'arabicPeriod', st: _i(ba, 'startAt') || 1 };
      }
    }
    if (!bullet && hasPh && phGroup !== 'title') bullet = { t: 'char', ch: '•' };
    const algn = (pPr && pPr.getAttribute('algn')) || base.algn || '';
    let marL = (pPr && _i(pPr, 'marL')) != null ? _i(pPr, 'marL') : base.marL;
    if (marL == null) marL = bullet && bullet.t !== 'none' ? 342900 * (lvl + 1) : 0;
    let indent = (pPr && _i(pPr, 'indent')) != null ? _i(pPr, 'indent') : base.indent;
    if (indent == null) indent = bullet && bullet.t !== 'none' ? -342900 : 0;
    let lnSpc = null;
    const ls = pPr && _kid(pPr, 'lnSpc');
    if (ls) {
      const pc = _kid(ls, 'spcPct'); const pt = _kid(ls, 'spcPts');
      if (pc) lnSpc = { pct: clamp((_i(pc, 'val') || 100000) / 100000, 0.4, 4) };
      else if (pt) lnSpc = { r: ((_i(pt, 'val') || 0) / 100) / Hpt * fit };
    }
    let spB = null, spA = null;
    const sb = pPr && _kid(pPr, 'spcBef');
    if (sb) { const pt = _kid(sb, 'spcPts'); if (pt) spB = ((_i(pt, 'val') || 0) / 100) / Hpt * fit; }
    const sa = pPr && _kid(pPr, 'spcAft');
    if (sa) { const pt = _kid(sa, 'spcPts'); if (pt) spA = ((_i(pt, 'val') || 0) / 100) / Hpt * fit; }
    const runs = [];
    Array.prototype.forEach.call(pEl.children, rEl => {
      const nm = rEl.localName;
      if (nm === 'r' || nm === 'fld') {
        const tEl = _kid(rEl, 't');
        const text = tEl ? tEl.textContent : '';
        if (nm === 'fld' && !text) return;
        const rp = _runProps(_kid(rEl, 'rPr'), base, ctx.th, ctx.cm, Hpt, fit);
        runs.push({ t: text, sz: rp.sz, b: rp.b, i: rp.i, u: rp.u, c: rp.c, f: rp.f, spc: rp.spc });
      } else if (nm === 'br') {
        runs.push({ t: '\n' });
      }
    });
    if (!runs.length) runs.push({ t: '' });
    paras.push({
      lvl: lvl, algn: algn, bullet: bullet, runs: runs,
      lnSpc: lnSpc, spB: spB, spA: spA,
      marL: marL / ctx.H, indent: indent / ctx.H,
      baseSz: (base.sz || 1800) / 100 / Hpt * fit
    });
  });
  return { anchor: anchor, fit: fit, ins: ins, paras: paras };
}

function _parseTable(gd, ctx) {
  const tbl = _kid(gd, 'tbl');
  if (!tbl) return null;
  const cols = _kids(_kid(tbl, 'tblGrid'), 'gridCol').map(c => _i(c, 'w') || 0);
  const total = cols.reduce((a, b) => a + b, 0) || 1;
  const rows = [];
  _kids(tbl, 'tr').forEach(tr => {
    const cells = [];
    Array.prototype.forEach.call(tr.children, tc => {
      if (tc.localName !== 'tc') return;
      const tcPr = _kid(tc, 'tcPr');
      const fill = tcPr ? _directColor(tcPr, ctx.th, ctx.cm) : null;
      const tx = _txOf(tc, ctx, { lay: null, mas: null }, 'other', false);
      const gi = n => (tcPr && _i(tcPr, n) != null ? _i(tcPr, n) : null);
      cells.push({
        spanC: _i(tc, 'gridSpan') || 1,
        spanR: _i(tc, 'rowSpan') || 1,
        cont: !!((_i(tc, 'hMerge') || 0) || (_i(tc, 'vMerge') || 0)),
        fill: fill ? fill.c : null,
        anchor: tcPr ? (tcPr.getAttribute('anchor') || '') : '',
        mar: { l: gi('marL'), r: gi('marR'), t: gi('marT'), b: gi('marB') },
        tx: tx
      });
    });
    rows.push({ h: (_i(tr, 'h') || 0) / ctx.H, cells: cells });
  });
  return { cols: cols.map(c => c / total), rows: rows };
}

function _parseShapeAny(el, ctx) {
  const nm = el.localName;
  const cNvPr = _first(el, 'cNvPr');
  const id = (cNvPr && cNvPr.getAttribute('id')) || ('s' + ctx.seq++);
  const phEl = _first(el, 'ph');
  const phType = phEl ? (phEl.getAttribute('type') || '') : '';
  const phIdx = phEl ? (phEl.getAttribute('idx') || '') : '';
  const phGroup = (phType === 'title' || phType === 'ctrTitle') ? 'title'
    : (phEl && nm === 'sp') ? 'body' : 'other';
  const inh = {
    lay: ctx.matchLay(phType, phIdx),
    mas: ctx.matchMas(phType, phIdx)
  };
  let xf = _xfrmOf(el);
  if (!xf) xf = (inh.lay && _xfrmOf(inh.lay)) || (inh.mas && _xfrmOf(inh.mas));
  const off = xf && _kid(xf, 'off');
  const ext = xf && _kid(xf, 'ext');
  const x = (off && _i(off, 'x')) || 0;
  const y = (off && _i(off, 'y')) || 0;
  /* нулевой размер — это тоже размер (горизонтальная линия cy=0,
     вертикальная cx=0): раньше 0 подменялся габаритом слайда, и линия
     «уезжала» в середину слайда. Полный слайд — только когда ext нет. */
  let w = ctx.W, h = ctx.H;
  if (ext) {
    const cw = _i(ext, 'cx'), ch = _i(ext, 'cy');
    if (cw != null) w = cw;
    if (ch != null) h = ch;
  }
  const tf = ctx.tf;
  const ax = tf.dx + x * tf.sx, ay = tf.dy + y * tf.sy;
  const aw = w * tf.sx, ah = h * tf.sy;
  const rot = xf ? (_i(xf, 'rot') || 0) / 60000 : 0;

  const spPr = _kid(el, 'spPr');
  const prstEl = spPr && _first(spPr, 'prstGeom');
  const avLst = prstEl && _kid(prstEl, 'avLst');
  const geom = _geomOf(prstEl ? prstEl.getAttribute('prst') : 'rect', avLst ? _kids(avLst, 'gd') : []);
  const styleRef = _styleRef(el, ctx.th, ctx.cm, ctx.mediaFor, ctx.mediaFb) || {};
  /* произвольный векторный контур (custGeom) — рисуем как SVG */
  const vec = spPr ? _vecOf(_first(spPr, 'custGeom')) : null;

  const shape = {
    id: String(id), name: (cNvPr && cNvPr.getAttribute('name')) || '',
    x: ax / ctx.W, y: ay / ctx.H, w: aw / ctx.W, h: ah / ctx.H,
    g: geom.g
  };
  if (vec) shape.vec = vec;
  if (geom.rad != null) shape.rad = geom.rad * Math.min(shape.w * (ctx.W / ctx.H), shape.h);
  if (geom.clip) shape.clip = geom.clip;
  if (rot) shape.r = Math.round(rot * 100) / 100;
  if (xf && xf.getAttribute('flipH') === '1') shape.fh = 1;
  if (xf && xf.getAttribute('flipV') === '1') shape.fv = 1;
  shape.z = ctx.seq++;

  /* --- картинки --- */
  if (nm === 'pic') {
    const bf = _kid(el, 'blipFill');
    const blipEl = bf && _first(bf, 'blip');
    const rid = blipEl ? (_attr(blipEl, 'embed') || _attr(blipEl, 'link')) : null;
    const m = rid ? ctx.mediaFor(rid) : null;
    if (m) {
      const src = bf && _first(bf, 'srcRect');
      shape.img = {
        m: m,
        crop: src ? {
          l: (_i(src, 'l') || 0) / 100000, r: (_i(src, 'r') || 0) / 100000,
          t: (_i(src, 't') || 0) / 100000, b: (_i(src, 'b') || 0) / 100000
        } : null
      };
      const fb = rid ? ctx.mediaFb(rid) : null;
      if (fb) shape.img.fb = fb;
    } else {
      return null; // нет картинки — нечего показывать
    }
  }

  /* --- заливка и контур --- */
  let fill = spPr ? _fillOf(spPr, ctx.th, ctx.cm, ctx.mediaFor, null, ctx.mediaFb) : null;
  if (!fill && styleRef.fill && styleRef.fill.idx > 0) {
    /* заливка из стиля темы (fillStyleLst с phClr) либо сплошным цветом ссылки */
    fill = styleRef.fill.fill ||
      (styleRef.fill.c ? { t: 'solid', c: styleRef.fill.c, a: null } : null);
  }
  if (!fill && inh.lay) {
    const lsp = _kid(inh.lay, 'spPr');
    fill = lsp ? _fillOf(lsp, ctx.th, ctx.cm, ctx.mediaForLay || ctx.mediaFor, null, ctx.mediaFbLay || ctx.mediaFb) : null;
  }
  if (!fill && inh.mas) {
    const msp = _kid(inh.mas, 'spPr');
    fill = msp ? _fillOf(msp, ctx.th, ctx.cm, ctx.mediaForMas || ctx.mediaFor, null, ctx.mediaFbMas || ctx.mediaFb) : null;
  }
  if (fill && !(fill.t === 'img' && shape.img)) shape.fill = fill;
  const ln = _lineOf(spPr || el, ctx.th, ctx.cm, styleRef) ||
    (inh.lay && _lineOf(_kid(inh.lay, 'spPr'), ctx.th, ctx.cm, null)) ||
    (inh.mas && _lineOf(_kid(inh.mas, 'spPr'), ctx.th, ctx.cm, null));
  if (ln) {
    shape.line = { c: ln.c, dash: ln.dash || '' };
    shape.line.wR = (ln.w || 12700) / ctx.H;
  }

  /* --- таблицы и диаграммы --- */
  if (nm === 'graphicFrame') {
    const gd = _kid(el, 'graphicData');
    const uri = (gd && gd.getAttribute('uri')) || '';
    if (_kid(gd, 'tbl') || uri.indexOf('table') >= 0) {
      const tbl = _parseTable(gd, ctx);
      if (!tbl) return null;
      shape.tbl = tbl;
      shape.fill = null; shape.line = null;
    } else if (uri.indexOf('chart') >= 0) {
      shape.chart = 'Диаграмма';
    } else if (uri.indexOf('diagram') >= 0) {
      shape.chart = 'Схема SmartArt';
    } else {
      return null;
    }
  }

  /* --- текст --- */
  const tx = _txOf(el, ctx, inh, phGroup, !!phEl);
  if (tx) {
    const hasText = tx.paras.some(p => p.runs.some(r => r.t && r.t.trim()));
    if (hasText || nm !== 'pic') shape.txt = tx;
  }
  /* линии-коннекторы без заливки: линия идёт из угла (0,0) бокса в
     противоположный угол — храним угол и признак вертикали, чтобы рисовать
     её точно по месту (раньше выходала горизонтальная полоса по центру
     бокса: диагональные пунктирные «уезжали в середину слайда») */
  if (shape.g === 'line' && !shape.fill && shape.line) {
    shape.lineOnly = 1;
    shape.fill = { t: 'solid', c: shape.line.c, a: null };
    shape.line.vert = w <= 19050;                      /* бокс уже ~2px — рисуем вертикально */
    shape.line.ang = Math.atan2(h, w) * 180 / Math.PI; /* угол диагонали в EMU */
  }
  return shape;
}

function _buildShapes(container, ctx, out, depth, skipPh) {
  Array.prototype.forEach.call(container.children, el => {
    const nm = el.localName;
    if (nm === 'sp' || nm === 'pic' || nm === 'cxnSp' || nm === 'graphicFrame') {
      if (skipPh && _first(el, 'ph')) return; /* плейсхолдеры макета/мастера не рисуем */
      try {
        const sh = _parseShapeAny(el, ctx);
        if (sh) out.push(sh);
      } catch (e) { console.error('shape', e); }
    } else if (nm === 'grpSp' && depth < 5) {
      const xf = _kid(_kid(el, 'grpSpPr'), 'xfrm');
      const tf2 = xf ? _groupTf(xf, ctx.tf) : ctx.tf;
      const sub = Object.assign({}, ctx, { tf: tf2 });
      _buildShapes(el, sub, out, depth + 1, skipPh);
    }
  });
}

/* фон: цепочка слайд → макет → мастер; bgPr (в т.ч. градиент/картинка)
   и bgRef (idx 1001+ → bgFillStyleLst темы, 1..999 → fillStyleLst, с phClr) */
function _bgOf(parts, th, cm) {
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p || !p.root) continue;
    const bg = _kid(_kid(p.root, 'cSld'), 'bg');
    if (!bg) continue;
    const bgPr = _kid(bg, 'bgPr');
    if (bgPr) {
      const f = _fillOf(bgPr, th, cm, p.mediaFor, null, p.mediaFb);
      if (f) return f;
      continue;
    }
    const bgRef = _kid(bg, 'bgRef');
    if (bgRef) {
      const idx = _i(bgRef, 'idx') || 0;
      const col = _colorOf(bgRef, th, cm);
      const phClr = col ? col.c : null;
      const lst = idx >= 1001 ? (th.fmt && th.fmt.bg) : (th.fmt && th.fmt.fill);
      const k = idx >= 1001 ? idx - 1001 : idx - 1;
      if (lst && k >= 0 && k < lst.length) {
        const f = _fillFromSpec(lst[k], th, cm, p.mediaFor, phClr, p.mediaFb);
        if (f) return f;
      }
      /* фолбэк: сплошной цвет из ссылки */
      if (col) return { t: 'solid', c: col.c, a: col.a };
    }
  }
  return null;
}

async function _buildSlide(path, files, docs, env) {
  const root = docs[path];
  if (!root) return null;
  const rels = _rels(files, path);
  const pathInRels = (rl, re) => {
    for (const k in rl) {
      const p = rl[k].path;
      if (p && re.test(p) && docs[p]) return { path: p, root: docs[p] };
    }
    return null;
  };
  const findInRels = re => pathInRels(rels, re);
  const lay = findInRels(/slideLayout\d+\.xml$/);
  const mas = lay ? pathInRels(_rels(files, lay.path), /slideMaster\d+\.xml$/) : null;
  const th = mas ? (env.cache.themes[mas.path] || (env.cache.themes[mas.path] = _themeOf(files, mas.path))) : _themeOf(files, '__none__');
  const cm = mas ? _clrMapOf(mas.root) : {};

  /* медиа каждой части (слайд, макет, мастер): rid части → mediaId.
     Дизайн-картинки живут в rels макета/мастера — резолвим отдельно.
     SVG-пара PowerPoint: растр в r:embed + вектор в asvg:svgBlip:
     показываем вектор, растр держим как запасной вариант */
  const partPaths = [path];
  if (lay) partPaths.push(lay.path);
  if (mas) partPaths.push(mas.path);
  const mediaMaps = {};
  for (let pi = 0; pi < partPaths.length; pi++) {
    const pp = partPaths[pi];
    const m = {};
    const fb = {};
    const rl = _rels(files, pp);
    const rroot = docs[pp];
    if (rroot) {
      for (const blipEl of _all(rroot, 'blip')) {
        const rid = _attr(blipEl, 'embed') || _attr(blipEl, 'link');
        if (!rid || m[rid]) continue;
        const rel = rl[rid];
        const svgBlip = _first(blipEl, 'svgBlip');
        const ridSvg = svgBlip ? (_attr(svgBlip, 'embed') || _attr(svgBlip, 'link')) : null;
        const relSvg = ridSvg ? rl[ridSvg] : null;
        if (relSvg && relSvg.path && /\.svg$/i.test(relSvg.path)) {
          const midSvg = await env.storeMedia(relSvg.path);
          let midRas = null;
          if (rel && rel.path && !/\.svg$/i.test(rel.path)) midRas = await env.storeMedia(rel.path);
          if (midSvg) {
            m[rid] = midSvg;
            if (midRas) fb[rid] = midRas;
            continue;
          }
        }
        if (rel && rel.path) {
          const mid = await env.storeMedia(rel.path);
          if (mid) m[rid] = mid;
        }
      }
    }
    mediaMaps[pp] = { m: m, fb: fb };
  }
  const mediaForOf = pp => rid => (mediaMaps[pp] && mediaMaps[pp].m[rid]) || null;
  const mediaFbOf = pp => rid => (mediaMaps[pp] && mediaMaps[pp].fb[rid]) || null;

  const collectPh = rt => {
    const tree = rt && _kid(_kid(rt, 'cSld'), 'spTree');
    const res = [];
    if (tree) Array.prototype.forEach.call(tree.children, c => {
      if (c.localName !== 'sp' && c.localName !== 'pic') return;
      const ph = _first(c, 'ph');
      if (ph) res.push({ el: c, t: ph.getAttribute('type') || '', ix: ph.getAttribute('idx') || '' });
    });
    return res;
  };
  const layPh = collectPh(lay && lay.root);
  const masPh = collectPh(mas && mas.root);
  const matchIn = (list, t, ix) => {
    if (!list || !list.length) return null;
    let m = null;
    if (t) {
      m = list.find(s => s.t === t && s.ix === ix) ||
        list.find(s => s.t === t && !s.ix) ||
        list.find(s => s.t === t) ||
        (t === 'title' ? list.find(s => s.t === 'ctrTitle') : null) ||
        (t === 'ctrTitle' ? list.find(s => s.t === 'title') : null) ||
        (t === 'subTitle' ? list.find(s => s.t === 'body') : null);
    } else if (ix) {
      m = list.find(s => s.ix === ix);
    } else {
      m = list.find(s => !s.t && !s.ix) || list[0];
    }
    return m ? m.el : null;
  };

  /* общий конструктор контекста разбора фигур */
  const makeCtx = (partPath, extra) => Object.assign({
    W: env.W, H: env.H,
    th: th, cm: cm,
    masStyles: mas ? _kid(mas.root, 'txStyles') : null,
    layRoot: null, masRoot: null,
    matchLay: () => null, matchMas: () => null,
    mediaFor: mediaForOf(partPath),
    mediaFb: mediaFbOf(partPath),
    mediaForLay: lay ? mediaForOf(lay.path) : null,
    mediaFbLay: lay ? mediaFbOf(lay.path) : null,
    mediaForMas: mas ? mediaForOf(mas.path) : null,
    mediaFbMas: mas ? mediaFbOf(mas.path) : null,
    tf: { sx: 1, sy: 1, dx: 0, dy: 0 },
    seq: 1
  }, extra || {});

  /* 1) фигуры мастера (дизайн темы), плейсхолдеры пропускаем */
  const masterShapes = [];
  if (mas) {
    const mtree = _kid(_kid(mas.root, 'cSld'), 'spTree');
    if (mtree) _buildShapes(mtree, makeCtx(mas.path, { masRoot: mas.root }), masterShapes, 0, true);
  }
  /* 2) фигуры макета поверх мастера */
  const layShapes = [];
  if (lay) {
    const ltree = _kid(_kid(lay.root, 'cSld'), 'spTree');
    if (ltree) _buildShapes(ltree, makeCtx(lay.path, { layRoot: lay.root, masRoot: mas ? mas.root : null }), layShapes, 0, true);
  }

  /* 3) фигуры самого слайда (с наследованием плейсхолдеров) */
  const tree = _kid(_kid(root, 'cSld'), 'spTree');
  if (!tree && !layShapes.length && !masterShapes.length) return null;
  const shapes = [];
  if (tree) {
    _buildShapes(tree, makeCtx(path, {
      layRoot: lay && lay.root, masRoot: mas && mas.root,
      matchLay: (t, ix) => matchIn(layPh, t, ix),
      matchMas: (t, ix) => matchIn(masPh, t, ix)
    }), shapes, 0, false);
  }

  /* id фигур в разных частях нумеруются с 2 и конфликтуют — префиксуем */
  masterShapes.forEach(s => { s.id = 'M' + s.id; });
  layShapes.forEach(s => { s.id = 'L' + s.id; });

  /* порядок отрисовки: мастер → макет → слайд; z пересчитываем сквозным порядком */
  const allShapes = masterShapes.concat(layShapes, shapes);
  allShapes.forEach((s, i) => { s.z = i; });

  /* тайминги: полноформатный разбор (v3); для старого формата — упрощённые шаги */
  const anim = _parseAnim(root);
  let steps = null;
  let stepCount = 0;
  if (anim) {
    stepCount = anim.click;
  } else {
    steps = _parseTiming(root);
    steps.forEach(s => {
      let d = 0;
      s.acts.forEach(a => { if (a.dur && a.dur > d) d = a.dur; });
      s.dur = d;
    });
  }
  if (!anim) {
    const show = {}, hide = {}, pulse = {};
    steps.forEach((s, idx) => {
      const k = idx + 1;
      s.acts.forEach(a => {
        if (a.op === 'show') { if (show[a.id] == null) show[a.id] = k; }
        else if (a.op === 'hide') { if (hide[a.id] == null) hide[a.id] = k; }
        else if (a.op === 'pulse') { if (pulse[a.id] == null) pulse[a.id] = k; }
      });
    });
    allShapes.forEach(s => {
      const so = show[s.id], he = hide[s.id], pu = pulse[s.id];
      if (so != null || he != null || pu != null) {
        s.step = { s: so || 0, h: he || 0, p: pu || 0 };
      }
    });
  }

  const bgParts = [
    { root: root, mediaFor: mediaForOf(path), mediaFb: mediaFbOf(path) },
    { root: lay && lay.root, mediaFor: lay ? mediaForOf(lay.path) : null, mediaFb: lay ? mediaFbOf(lay.path) : null },
    { root: mas && mas.root, mediaFor: mas ? mediaForOf(mas.path) : null, mediaFb: mas ? mediaFbOf(mas.path) : null }
  ];
  const trans = _transOf(root);

  return {
    v: anim ? 3 : 2,
    w: env.W, h: env.H,
    font: th.fonts.minor || 'Calibri',
    bg: _bgOf(bgParts, th, cm),
    trans: trans.name,
    transDur: Math.round(trans.dur * 1000) / 1000,
    shapes: allShapes,
    anim: anim,
    stepCount: stepCount,
    steps: steps
  };
}

/* ---------- импорт PPTX: точка входа (пульт) ---------- */
async function importPptx(file, onProgress) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Браузер не поддерживает распаковку PPTX — нужен свежий Chrome, Edge или Firefox');
  }
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf.byteLength > 150 * 1024 * 1024) throw new Error('Файл слишком большой (лимит 150 МБ)');
  const files = await unzipPptx(buf);
  const td = new TextDecoder();
  const docs = {};
  for (const p in files) {
    if (/\.xml$|\.rels$/i.test(p) && files[p]) {
      const d = _xml(td.decode(files[p]));
      if (d) docs[p] = d;
    }
  }
  const pres = docs['ppt/presentation.xml'];
  if (!pres) throw new Error('Это не похоже на PPTX-презентацию');
  const sldSz = _first(pres, 'sldSz');
  const W = _i(sldSz, 'cx') || 12192000;
  const H = _i(sldSz, 'cy') || 6858000;
  const prels = _rels(files, 'ppt/presentation.xml');
  let slidePaths = [];
  const sldLst = _first(pres, 'sldIdLst');
  if (sldLst) {
    _kids(sldLst, 'sldId').forEach(sid => {
      const rid = _attr(sid, 'id');
      const rel = rid && prels[rid];
      if (rel && rel.path && docs[rel.path]) slidePaths.push(rel.path);
    });
  }
  if (!slidePaths.length) {
    slidePaths = Object.keys(docs).filter(p => /^ppt\/slides\/slide\d+\.xml$/.test(p)).sort(natName);
  }
  if (!slidePaths.length) throw new Error('В презентации нет слайдов');

  const cache = { themes: {} };
  let mediaSeq = 0;
  const storedMedia = {};
  async function storeMedia(path) {
    if (storedMedia[path] !== undefined) return storedMedia[path];
    storedMedia[path] = null;
    const u8 = files[path];
    if (!u8) return null;
    let mime = '';
    if (/\.png$/i.test(path)) mime = 'image/png';
    else if (/\.jpe?g$/i.test(path)) mime = 'image/jpeg';
    else if (/\.gif$/i.test(path)) mime = 'image/gif';
    else if (/\.webp$/i.test(path)) mime = 'image/webp';
    else if (/\.svg$/i.test(path)) mime = 'image/svg+xml';
    else if (/\.bmp$/i.test(path)) mime = 'image/bmp';
    else if (/\.ico$/i.test(path)) mime = 'image/x-icon';
    else if (/\.(emf|wmf)$/i.test(path)) {
      /* векторные метафайлы Windows: растеризуем в PNG на canvas —
         это и есть фикс «белых квадратов» вместо клипартов */
      const kind = /\.emf$/i.test(path) ? 'emf' : 'wmf';
      const r = await rasterizeMetafile(u8, kind);
      if (r) {
        const id = 'md' + (mediaSeq++) + '_' + uid();
        try {
          await idbPut('media', id, r.blob);
          storedMedia[path] = id;
        } catch (e) { /* хранилище недоступно */ }
      }
      return storedMedia[path];
    }
    if (!mime) return null;
    const id = 'md' + (mediaSeq++) + '_' + uid();
    try {
      await idbPut('media', id, new Blob([u8], { type: mime }));
      storedMedia[path] = id;
    } catch (e) { /* хранилище недоступно — слайд без картинки */ }
    return storedMedia[path];
  }

  const base = String(file.name || 'PPTX').replace(/\.pptx$/i, '');
  const items = [];
  let broken = 0;
  for (let i = 0; i < slidePaths.length; i++) {
    let payload = null;
    try {
      payload = await _buildSlide(slidePaths[i], files, docs, { W: W, H: H, cache: cache, storeMedia: storeMedia });
    } catch (e) {
      console.error('pptx slide', i + 1, e);
    }
    if (!payload || !payload.shapes.length) {
      broken++;
      payload = payload || {
        v: 2, w: W, h: H, font: 'Calibri', bg: { t: 'solid', c: '#ffffff' },
        trans: 'fade', transDur: 0.4, shapes: [], steps: []
      };
    }
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    items.push({
      id: uid(), name: base + ' · слайд ' + (i + 1), blob: blob,
      kind: 'dom',
      steps: payload.stepCount != null
        ? payload.stepCount
        : (payload.steps || []).length
    });
    if (onProgress) onProgress(i + 1, slidePaths.length);
    await new Promise(r => setTimeout(r, 0));
  }
  items.broken = broken;
  return items;
}

/* ============================================================
   ЧАСТЬ 6. Рендер payload в DOM + шаги анимации
   ============================================================ */

function _rgba(c, a) {
  if (a == null) return c;
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c || '');
  if (!m) return c;
  return 'rgba(' + parseInt(m[1], 16) + ',' + parseInt(m[2], 16) + ',' + parseInt(m[3], 16) + ',' + a.toFixed(3) + ')';
}

function _gradCss(g) {
  const stops = (g.stops || []).map(s => (s.a != null ? _rgba(s.c, s.a) : s.c) + ' ' + Math.round(clamp(s.p, 0, 1) * 100) + '%');
  if (g.radial) {
    return 'radial-gradient(ellipse farthest-corner at 50% 50%, ' + stops.join(', ') + ')';
  }
  return 'linear-gradient(' + ((g.ang || 90) + 90).toFixed(1) + 'deg, ' + stops.join(', ') + ')';
}

function _cropBgStyle(el, crop) {
  if (!crop) {
    el.style.backgroundSize = 'cover';
    el.style.backgroundPosition = 'center';
    return;
  }
  const l = crop.l || 0, r = crop.r || 0, t = crop.t || 0, b = crop.b || 0;
  const sw = 100 / Math.max(0.01, 1 - l - r);
  const sh = 100 / Math.max(0.01, 1 - t - b);
  el.style.backgroundSize = sw.toFixed(3) + '% ' + sh.toFixed(3) + '%';
  el.style.backgroundPosition =
    ((l + r) > 0.0001 ? (l / (l + r) * 100).toFixed(2) : '50') + '% ' +
    ((t + b) > 0.0001 ? (t / (t + b) * 100).toFixed(2) : '50') + '%';
  el.style.backgroundRepeat = 'no-repeat';
}

function _numFmt(fmt, seq, startAt) {
  const n = (startAt || 1) + seq - 1;
  const type = String(fmt || 'arabicPeriod');
  if (type.indexOf('alphaLc') === 0) {
    const c = String.fromCharCode(96 + ((n - 1) % 26 + 1));
    return type.indexOf('ParenBoth') >= 0 ? '(' + c + ')' : type.indexOf('ParenR') >= 0 ? c + ')' : c + '.';
  }
  if (type.indexOf('alphaUc') === 0) {
    const c = String.fromCharCode(64 + ((n - 1) % 26 + 1));
    return type.indexOf('ParenBoth') >= 0 ? '(' + c + ')' : type.indexOf('ParenR') >= 0 ? c + ')' : c + '.';
  }
  if (type.indexOf('romanLc') === 0) {
    const rom = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'][n % 11];
    return type.indexOf('ParenR') >= 0 ? rom + ')' : rom + '.';
  }
  return n + (type.indexOf('ParenR') >= 0 ? ')' : type.indexOf('ParenBoth') >= 0 ? ')' : '.');
}

const ENTER_CLASSES = ['e-fade', 'e-fly-t', 'e-fly-b', 'e-fly-l', 'e-fly-r',
  'e-zoom', 'e-wipe-up', 'e-wipe-down', 'e-wipe-left', 'e-wipe-right', 'e-pulse', 'enter'];

function _actClass(act) {
  if (!act) return '';
  if (act.anim === 'appear') return '';
  if (act.anim === 'fade') return 'e-fade';
  if (act.anim === 'zoom') return 'e-zoom';
  if (act.anim === 'pulse') return 'e-pulse';
  if (act.anim === 'fly') return 'e-fly-' + (act.dir || 'b');
  if (act.anim === 'wipe') return 'e-wipe-' + (act.dir || 'right');
  return 'e-fade';
}

function _enterActOf(payload, stepK, shapeId) {
  if (stepK < 1) return null;
  const stp = payload.steps && payload.steps[stepK - 1];
  if (!stp) return null;
  for (let i = 0; i < stp.acts.length; i++) {
    const a = stp.acts[i];
    if (a.id === shapeId && a.op === 'show') return a;
  }
  return null;
}

function _textEl(tx) {
  const d = document.createElement('div');
  d.className = 'sh-txt';
  d.style.justifyContent = tx.anchor === 'ctr' ? 'center' : tx.anchor === 'b' ? 'flex-end' : 'flex-start';
  d.style.padding =
    'calc(var(--slh) * ' + tx.ins.t.toFixed(5) + ') calc(var(--slh) * ' + tx.ins.r.toFixed(5) + ') calc(var(--slh) * ' + tx.ins.b.toFixed(5) + ') calc(var(--slh) * ' + tx.ins.l.toFixed(5) + ')';
  const numSeq = {};
  tx.paras.forEach(pr => {
    const pd = document.createElement('div');
    pd.className = 'sh-p';
    if (pr.algn) pd.style.textAlign = ({ l: 'left', ctr: 'center', r: 'right', just: 'justify' })[pr.algn] || '';
    if (pr.lnSpc) {
      if (pr.lnSpc.pct != null) pd.style.lineHeight = String(pr.lnSpc.pct);
      else if (pr.lnSpc.r != null) pd.style.lineHeight = 'calc(var(--slh) * ' + pr.lnSpc.r.toFixed(6) + ')';
    }
    const pad = Math.max(0, pr.marL + pr.indent);
    pd.style.paddingLeft = 'calc(var(--slh) * ' + pad.toFixed(5) + ')';
    if (pr.spB) pd.style.marginTop = 'calc(var(--slh) * ' + pr.spB.toFixed(5) + ')';
    if (pr.spA) pd.style.marginBottom = 'calc(var(--slh) * ' + pr.spA.toFixed(5) + ')';
    let mx = pr.baseSz || 0;
    pr.runs.forEach(r => { if (r.sz) mx = Math.max(mx, r.sz); });
    if (mx) pd.style.fontSize = 'calc(var(--slh) * ' + mx.toFixed(6) + ')';
    let bulletText = '';
    if (pr.bullet && pr.bullet.t === 'char') bulletText = pr.bullet.ch + '\u00A0';
    else if (pr.bullet && pr.bullet.t === 'num') {
      numSeq[pr.lvl] = (numSeq[pr.lvl] || 0) + 1;
      bulletText = _numFmt(pr.bullet.fmt, numSeq[pr.lvl], pr.bullet.st) + '\u00A0';
    }
    if (bulletText) {
      const b = document.createElement('span');
      b.className = 'sh-bul';
      b.textContent = bulletText;
      pd.appendChild(b);
    }
    let empty = true;
    pr.runs.forEach(r => {
      if (r.t === '\n') { pd.appendChild(document.createElement('br')); return; }
      const sp = document.createElement('span');
      sp.textContent = r.t.length ? r.t : '\u00A0';
      if (r.sz && mx && Math.abs(r.sz - mx) > 1e-9) sp.style.fontSize = 'calc(var(--slh) * ' + r.sz.toFixed(6) + ')';
      if (r.b) sp.style.fontWeight = '700';
      if (r.i) sp.style.fontStyle = 'italic';
      if (r.u) sp.style.textDecoration = 'underline';
      if (r.c) sp.style.color = r.c;
      if (r.f) sp.style.fontFamily = '"' + r.f.replace(/"/g, '') + '", inherit';
      if (r.spc) sp.style.letterSpacing = 'calc(var(--slh) * ' + r.spc.toFixed(6) + ')';
      pd.appendChild(sp);
      if (r.t.trim()) empty = false;
    });
    if (empty && !pd.childNodes.length) pd.appendChild(document.createTextNode('\u00A0'));
    d.appendChild(pd);
  });
  return d;
}

function _tableEl(tbl, H) {
  const t = document.createElement('table');
  t.className = 'sh-tbl';
  const cg = document.createElement('colgroup');
  tbl.cols.forEach(w => {
    const col = document.createElement('col');
    col.style.width = (w * 100).toFixed(3) + '%';
    cg.appendChild(col);
  });
  t.appendChild(cg);
  const occupied = {};
  tbl.rows.forEach((row, ri) => {
    const tr = document.createElement('tr');
    tr.style.height = (row.h * 100).toFixed(2) + '%';
    let ci = 0;
    row.cells.forEach(cell => {
      while (occupied[ri + '_' + ci]) { ci++; }
      if (cell.cont) {
        for (let rr = 0; rr < (cell.spanR || 1); rr++) {
          for (let cc = 0; cc < (cell.spanC || 1); cc++) occupied[(ri + rr) + '_' + (ci + cc)] = 1;
        }
        ci += cell.spanC || 1;
        return;
      }
      const td = document.createElement('td');
      if (cell.spanC > 1) td.colSpan = cell.spanC;
      if (cell.spanR > 1) td.rowSpan = cell.spanR;
      for (let rr = 0; rr < (cell.spanR || 1); rr++) {
        for (let cc = 0; cc < (cell.spanC || 1); cc++) occupied[(ri + rr) + '_' + (ci + cc)] = 1;
      }
      if (cell.fill) td.style.background = cell.fill;
      /* паддинги ячейки: EMU -> доля высоты слайда */
      const mar = cell.mar || {};
      const pt = (mar.t != null ? mar.t : 45720) / H;
      const pb = (mar.b != null ? mar.b : 45720) / H;
      const pl = (mar.l != null ? mar.l : 91440) / H;
      const pr2 = (mar.r != null ? mar.r : 91440) / H;
      td.style.paddingTop = 'calc(var(--slh) * ' + pt.toFixed(6) + ')';
      td.style.paddingBottom = 'calc(var(--slh) * ' + pb.toFixed(6) + ')';
      td.style.paddingLeft = 'calc(var(--slh) * ' + pl.toFixed(6) + ')';
      td.style.paddingRight = 'calc(var(--slh) * ' + pr2.toFixed(6) + ')';
      if (cell.anchor === 'ctr' || cell.anchor === 'b') td.style.verticalAlign = cell.anchor === 'ctr' ? 'middle' : 'bottom';
      if (cell.tx) td.appendChild(_textEl(cell.tx));
      tr.appendChild(td);
      ci += cell.spanC || 1;
    });
    t.appendChild(tr);
  });
  return t;
}

function _shapeEl(s, payload) {
  const el = document.createElement('div');
  el.className = 'sh';
  el.style.left = (s.x * 100).toFixed(3) + '%';
  el.style.top = (s.y * 100).toFixed(3) + '%';
  el.style.width = (s.w * 100).toFixed(3) + '%';
  el.style.height = (s.h * 100).toFixed(3) + '%';
  el.style.zIndex = s.z || 0;
  const trs = [];
  if (s.r) trs.push('rotate(' + s.r + 'deg)');
  if (s.fh) trs.push('scaleX(-1)');
  if (s.fv) trs.push('scaleY(-1)');
  if (trs.length) el.style.transform = trs.join(' ');
  if (s.step) {
    if (s.step.s) el.dataset.show = s.step.s;
    if (s.step.h) el.dataset.hide = s.step.h;
    if (s.step.p) el.dataset.pulse = s.step.p;
  }
  const inn = document.createElement('div');
  inn.className = 'sh-in';
  el.appendChild(inn);

  /* векторный контур custGeom: рисуем <svg><path> вместо заливки
     всего бокса (иначе выходил сплошной белый квадрат) */
  if (s.vec) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'sh-vec');
    svg.setAttribute('viewBox', '0 0 ' + s.vec.w + ' ' + s.vec.h);
    svg.setAttribute('preserveAspectRatio', 'none');
    const pth = document.createElementNS(NS, 'path');
    pth.setAttribute('d', s.vec.d);
    pth.setAttribute('fill-rule', 'evenodd');
    if (s.fill && s.fill.t === 'solid') pth.setAttribute('fill', _rgba(s.fill.c, s.fill.a));
    else if (s.fill && s.fill.t === 'grad') pth.setAttribute('fill', (s.fill.stops && s.fill.stops[0] && s.fill.stops[0].c) || s.fill.c || '#000');
    else pth.setAttribute('fill', 'none');
    if (s.line && s.line.c) {
      pth.setAttribute('stroke', s.line.c);
      pth.setAttribute('stroke-width', 'calc(var(--slh) * ' + (s.line.wR || 0.01).toFixed(5) + ')');
      pth.setAttribute('stroke-linejoin', 'round');
      if (s.line.dash && s.line.dash !== 'solid') pth.setAttribute('stroke-dasharray', s.line.dash);
    } else {
      pth.setAttribute('stroke', 'none');
    }
    svg.appendChild(pth);
    inn.appendChild(svg);
    if (s.txt) inn.appendChild(_textEl(s.txt));
    return el;
  }

  /* геометрия и заливка */
  if (s.g === 'ellipse') inn.style.borderRadius = '50%';
  else if (s.g === 'round' && s.rad) inn.style.borderRadius = 'calc(var(--slh) * ' + s.rad.toFixed(4) + ')';
  if (s.clip) inn.style.clipPath = 'polygon(' + s.clip + ')';
  if (s.fill) {
    if (s.fill.t === 'solid') inn.style.background = _rgba(s.fill.c, s.fill.a);
    else if (s.fill.t === 'grad') inn.style.background = _gradCss(s.fill);
    else if (s.fill.t === 'img' && !s.img) {
      const d = document.createElement('div');
      d.className = 'sh-bgimg';
      d.dataset.mid = s.fill.m;
      if (s.fill.fb) d.dataset.fb = s.fill.fb;
      _cropBgStyle(d, s.fill.crop);
      inn.appendChild(d);
    }
  }
  if (s.lineOnly) {
    /* линия из угла (0,0) в противоположный угол бокса: повёрнутая полоса
       с рамкой (в т.ч. пунктиром); вертикальная — полоса с border-left.
       overflow: visible — у боксов линий нулевая высота/ширина, рамку
       нельзя обрезать (иначе линия исчезает). */
    inn.style.background = 'none';
    inn.style.overflow = 'visible';
    const bar = document.createElement('div');
    bar.className = 'sh-diag' + (s.line.vert ? ' sh-diag-v' : '');
    const bw = 'calc(var(--slh) * ' + (s.line.wR || 0.01).toFixed(5) + ')';
    if (s.line.vert) {
      bar.style.borderLeftWidth = bw;
      bar.style.borderLeftStyle = s.line.dash || 'solid';
      bar.style.borderLeftColor = s.line.c;
    } else {
      bar.style.borderTopWidth = bw;
      bar.style.borderTopStyle = s.line.dash || 'solid';
      bar.style.borderTopColor = s.line.c;
      if (s.line.ang) bar.style.transform = 'rotate(' + s.line.ang + 'deg)';
    }
    inn.appendChild(bar);
  } else if (s.line && s.line.c) {
    inn.style.border = 'calc(var(--slh) * ' + (s.line.wR || 0.01).toFixed(5) + ') ' + (s.line.dash || 'solid') + ' ' + s.line.c;
  }

  if (s.img) {
    const wrap = document.createElement('div');
    wrap.className = 'sh-imgcrop';
    const im = document.createElement('img');
    im.className = 'sh-img';
    im.dataset.mid = s.img.m;
    if (s.img.fb) im.dataset.fb = s.img.fb;
    im.alt = '';
    const c = s.img.crop;
    if (c && (c.l || c.r || c.t || c.b)) {
      const l = c.l || 0, r = c.r || 0, t = c.t || 0, b = c.b || 0;
      im.style.width = (100 / Math.max(0.01, 1 - l - r)).toFixed(3) + '%';
      im.style.height = (100 / Math.max(0.01, 1 - t - b)).toFixed(3) + '%';
      im.style.left = (-l * 100 / Math.max(0.01, 1 - l - r)).toFixed(3) + '%';
      im.style.top = (-t * 100 / Math.max(0.01, 1 - t - b)).toFixed(3) + '%';
    } else {
      im.style.width = '100%';
      im.style.height = '100%';
    }
    wrap.appendChild(im);
    inn.appendChild(wrap);
  }
  if (s.tbl) inn.appendChild(_tableEl(s.tbl, payload.h || payload.w));
  if (s.chart) {
    const d = document.createElement('div');
    d.className = 'sh-chart';
    d.textContent = s.chart;
    inn.appendChild(d);
  }
  if (s.txt) inn.appendChild(_textEl(s.txt));
  return el;
}

function _fitSlide(host, box, payload) {
  const aw = host.clientWidth, ah = host.clientHeight;
  if (!aw || !ah) return;
  const sc = Math.min(aw / payload.w, ah / payload.h);
  const w = Math.max(1, Math.floor(payload.w * sc));
  const h = Math.max(1, Math.floor(payload.h * sc));
  box.style.width = w + 'px';
  box.style.height = h + 'px';
  box.style.setProperty('--slh', h + 'px');
}

/* класс анимации ухода старого слайда для перехода (push: старый уходит в противоположную сторону) */
const TR_OUT_CLASS = {
  'fade': 'tr-out-fade', 'morph': 'tr-out-fade', 'zoom': 'tr-out-fade',
  'cut': '',
  'push-l': 'tr-out-push-r', 'push-r': 'tr-out-push-l',
  'push-u': 'tr-out-push-d', 'push-d': 'tr-out-push-u',
  'wipe-l': '', 'wipe-r': '', 'wipe-u': '', 'wipe-d': ''
};

/* ============================================================
   Движок воспроизведения анимаций PPTX (payload v3).
   Один rAF-цикл на смонтированный слайд;управляет только transform
   и opacity (работа композитора, без reflow). Авто-группы
   («после предыдущего»/onBegin) стартуют сами, click-группы —
   по «Далее» через reveal().
   ============================================================ */

function _evalPathPts(pts, u) {
  const n = pts.c.length;
  if (!n) return [pts.m[0], pts.m[1]];
  const uu = clamp(u, 0, 1) * n;
  const i = Math.min(n - 1, Math.floor(uu));
  const lp = uu - i;
  const s = pts.c[i];
  const x0 = i === 0 ? pts.m[0] : pts.c[i - 1][4];
  const y0 = i === 0 ? pts.m[1] : pts.c[i - 1][5];
  const q = 1 - lp;
  return [
    q * q * q * x0 + 3 * q * q * lp * s[0] + 3 * q * lp * lp * s[2] + lp * lp * lp * s[4],
    q * q * q * y0 + 3 * q * q * lp * s[1] + 3 * q * lp * lp * s[3] + lp * lp * lp * s[5]
  ];
}

function createAnimPlayer(payload, els, opts) {
  opts = opts || {};
  const anim = payload.anim;
  const groups = anim.groups.map(g => ({ def: g, origin: null }));
  const clickIdx = [];
  groups.forEach((g, gi) => { if (!g.def.auto) clickIdx.push(gi); });

  /* компиляция: треки по spid + статический transform фигур */
  const byShape = Object.create(null);
  anim.groups.forEach((g, gi) => {
    g.effs.forEach(eff => {
      let st = byShape[eff.spid];
      if (!st) st = byShape[eff.spid] = {
        el: els[eff.spid] || null,
        vis: [], fade: [], mo: [], mv: [], sc: [], rot: [],
        end: 0, first: Infinity, hidden0: false, baseTf: ''
      };
      if (eff.cls === 'entr') st.hidden0 = true;
      eff.tracks.forEach(tk => {
        st[tk.k].push({ g: gi, t0: tk.t0, dur: tk.dur, tk: tk });
        st.end = Math.max(st.end, tk.t0 + tk.dur);
        st.first = Math.min(st.first, tk.t0);
      });
    });
  });
  const shapes = Object.keys(byShape).map(k => byShape[k]).filter(s => s.el);
  shapes.forEach(st => {
    st.baseTf = st.el.style.transform || '';
    /* мемо записанных стилей: пишем в DOM только при изменении,
       это убирает лишние инвалидации стиля в кадре */
    st.lastV = null; st.lastO = null; st.lastT = null;
    st.settled = false; st.wc = 0;
    /* входные эффекты: до старта фигура скрыта (как в PowerPoint) */
    if (st.hidden0) {
      st.el.style.visibility = 'hidden';
      st.lastV = 'hidden';
    }
  });

  let t0 = null;
  let raf = 0;
  let Wpx = 0, Hpx = 0;
  let dead = false;

  const segAbs = T => {
    const o = groups[T.g].origin;
    return o == null ? null : o + T.t0;
  };

  function activate(gi, when) {
    if (groups[gi].origin != null) return;
    groups[gi].origin = when;
    /* стартовые времена сдвинулись — снимаем «успокоенность» */
    shapes.forEach(s => { s.settled = false; });
  }

  function kick() {
    if (!dead && !raf) raf = requestAnimationFrame(frame);
  }

  /* старт: авто-группы по цепочке, click — по reveal */
  function play() {
    const now = performance.now();
    if (t0 == null) t0 = now;
    let autoEnd = t0;
    groups.forEach((g, gi) => {
      if (!g.def.auto) return;
      const when = g.def.chain ? autoEnd + g.def.delay : t0 + g.def.delay;
      activate(gi, when);
      autoEnd = Math.max(autoEnd, when + g.def.end);
    });
    applyAll(now);
    kick();
  }

  function reveal(n, prev) {
    const now = performance.now();
    if (t0 == null) t0 = now;
    if (n < prev) {
      /* назад по шагам: перезапуск авто-групп, click-группы ≤ n — финальное состояние */
      reset(n);
      return;
    }
    for (let k = prev + 1; k <= n; k++) {
      if (k <= clickIdx.length) activate(clickIdx[k - 1], now);
    }
    applyAll(now);
    kick();
  }

  function reset(clickUpTo) {
    const now = performance.now();
    if (t0 == null) t0 = now;
    groups.forEach(g => { g.origin = null; });
    let autoEnd = t0;
    groups.forEach((g, gi) => {
      if (!g.def.auto) return;
      const when = g.def.chain ? autoEnd + g.def.delay : t0 + g.def.delay;
      activate(gi, when);
      autoEnd = Math.max(autoEnd, when + g.def.end);
    });
    for (let k = 1; k <= Math.min(clickUpTo, clickIdx.length); k++) {
      const gi = clickIdx[k - 1];
      activate(gi, now - groups[gi].def.end - 10);
    }
    applyAll(now);
    kick();
  }

  function jumpFinal() {
    const now = performance.now();
    if (t0 == null) t0 = now;
    groups.forEach((g, gi) => { activate(gi, now - (g.def.end || 0) - 20); });
    applyAll(now);
  }

  function clearDynamic() {
    shapes.forEach(st => {
      st.el.style.visibility = '';
      st.el.style.opacity = '';
      st.el.style.transform = st.baseTf || '';
      if (st.wc) { try { st.el.style.willChange = ''; } catch (e) {} st.wc = 0; }
      st.lastV = st.lastO = st.lastT = null;
      st.settled = false;
    });
  }

  function applyAll(now) {
    shapes.forEach(st => applyState(st, now));
  }

  /* применение состояния фигуры на момент now:
     - memo: в DOM пишем только изменившиеся значения (visibility/opacity/transform);
     - settled: фигура с полностью отыгранными треками пропускается целиком;
     - «будущие» треки активированных групп держат rAF-цикл живым. */
  function applyState(st, now) {
    if (st.settled) return;
    let vis = !st.hidden0;
    let any = false, running = false;
    let endAbs = -1, pend = false;
    /* видимость */
    st.vis.forEach(T => {
      const abs = segAbs(T);
      if (abs == null) { pend = true; return; }
      endAbs = Math.max(endAbs, abs + T.tk.dur);
      any = true;
      if (abs <= now) vis = T.tk.v;
      else running = true;
    });
    /* прозрачность: последний начавшийся fade */
    let fAbs = -1, fT = null, fEnd = -1;
    st.fade.forEach(T => {
      const abs = segAbs(T);
      if (abs == null) { pend = true; return; }
      endAbs = Math.max(endAbs, abs + T.tk.dur);
      any = true;
      if (abs > fAbs) { fAbs = abs; fT = T; fEnd = abs + T.tk.dur; }
    });
    let op = 1, opSet = false;
    if (fT) {
      if (now < fEnd) {
        running = true;
        const u = clamp((now - fAbs) / Math.max(1, fT.tk.dur), 0, 1);
        const w = _uAutoRev(_easeAccelDecel(u, fT.tk.ac, fT.tk.dc), fT.tk.ar);
        op = fT.tk.a + (fT.tk.b - fT.tk.a) * w;
      } else op = fT.tk.ar ? fT.tk.a : fT.tk.b;
      opSet = true;
    }
    /* движение (animMotion / anim): последний начавшийся */
    let dx = 0, dy = 0;
    st.mo.forEach(T => {
      const abs = segAbs(T);
      if (abs == null) { pend = true; return; }
      endAbs = Math.max(endAbs, abs + T.tk.dur);
      if (now < abs) { running = true; return; }
      any = true;
      if (now < abs + T.tk.dur) running = true;
      const u = _uAutoRev(_easeAccelDecel(clamp((now - abs) / Math.max(1, T.tk.dur), 0, 1), T.tk.ac, T.tk.dc), T.tk.ar);
      const p = _evalPathPts(T.tk.pts, u);
      dx = p[0] * Wpx; dy = p[1] * Hpx;
    });
    st.mv.forEach(T => {
      const abs = segAbs(T);
      if (abs == null) { pend = true; return; }
      endAbs = Math.max(endAbs, abs + T.tk.dur);
      if (now < abs) { running = true; return; }
      any = true;
      if (now < abs + T.tk.dur) running = true;
      const u = _uAutoRev(clamp((now - abs) / Math.max(1, T.tk.dur), 0, 1), T.tk.ar);
      const kfs = T.tk.kfs;
      let i = 0;
      while (i + 1 < kfs.length && kfs[i + 1].p <= u) i++;
      const a = kfs[i], b = kfs[Math.min(i + 1, kfs.length - 1)];
      const span = Math.max(1e-6, b.p - a.p);
      const l = clamp((u - a.p) / span, 0, 1);
      dx = (a.x + (b.x - a.x) * l) * Wpx;
      dy = (a.y + (b.y - a.y) * l) * Hpx;
    });
    /* масштаб */
    let sx = 1, sy = 1;
    st.sc.forEach(T => {
      const abs = segAbs(T);
      if (abs == null) { pend = true; return; }
      endAbs = Math.max(endAbs, abs + T.tk.dur);
      if (now < abs) { running = true; return; }
      any = true;
      if (now < abs + T.tk.dur) running = true;
      const u = _uAutoRev(_easeAccelDecel(clamp((now - abs) / Math.max(1, T.tk.dur), 0, 1), T.tk.ac, T.tk.dc), T.tk.ar);
      sx = T.tk.x0 + (T.tk.x1 - T.tk.x0) * u;
      sy = T.tk.y0 + (T.tk.y1 - T.tk.y0) * u;
    });
    /* поворот */
    let rr = 0;
    st.rot.forEach(T => {
      const abs = segAbs(T);
      if (abs == null) { pend = true; return; }
      endAbs = Math.max(endAbs, abs + T.tk.dur);
      if (now < abs) { running = true; return; }
      any = true;
      if (now < abs + T.tk.dur) running = true;
      const u = _uAutoRev(_easeAccelDecel(clamp((now - abs) / Math.max(1, T.tk.dur), 0, 1), T.tk.ac, T.tk.dc), T.tk.ar);
      rr = T.tk.r0 + (T.tk.r1 - T.tk.r0) * u;
    });

    st.running = running;
    st.settled = !running && !pend && endAbs >= 0 && now >= endAbs;
    if (!any) return;
    const el = st.el;
    const vS = vis ? '' : 'hidden';
    if (st.lastV !== vS) { el.style.visibility = vS; st.lastV = vS; }
    const oS = (opSet && op < 0.999) ? clamp(op, 0, 1).toFixed(4) : '';
    if (st.lastO !== oS) { el.style.opacity = oS; st.lastO = oS; }
    const parts = [];
    if (dx || dy) parts.push('translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)');
    if (rr) parts.push('rotate(' + rr.toFixed(2) + 'deg)');
    if (sx !== 1 || sy !== 1) parts.push('scale(' + sx.toFixed(3) + ',' + sy.toFixed(3) + ')');
    const tS = parts.length
      ? ((st.baseTf ? st.baseTf + ' ' : '') + parts.join(' '))
      : (st.baseTf || '');
    if (st.lastT !== tS) {
      if (!st.wc) { try { el.style.willChange = 'transform, opacity'; } catch (e) {} st.wc = 1; }
      el.style.transform = tS;
      st.lastT = tS;
    }
    if (st.settled && st.wc) {
      try { el.style.willChange = ''; } catch (e) {}
      st.wc = 0;
    }
  }

  function frame() {
    raf = 0;
    if (dead) return;
    const now = performance.now();
    let busy = false;
    shapes.forEach(st => { if (st.running) busy = true; });
    if (!busy) {
      /* всё отыграно: последний кадр финальных состояний и остановка */
      applyAll(now + 1e6);
      shapes.forEach(st => {
        if (st.wc) { try { st.el.style.willChange = ''; } catch (e) {} st.wc = 0; }
      });
      return;
    }
    applyAll(now);
    raf = requestAnimationFrame(frame);
  }

  const player = {
    play: play,
    reveal: reveal,
    reset: reset,
    jumpFinal: jumpFinal,
    clickCount: clickIdx.length,
    fit: function (w, h) { Wpx = w || 0; Hpx = h || 0; },
    destroy: function () {
      dead = true;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
    },
    clearDynamic: clearDynamic
  };
  return player;
}

/* построение DOM-дерева слайда (без хоста — можно заранее, «пре-монтаж»:
   тяжёлые слайды из ~150 фигур собираются вхолостую и картинки
   прогреваются заранее, переключение проходит без фриза) */
function _buildSlideDom(payload, opts) {
  opts = opts || {};
  const trans = payload.trans && TR_OUT_CLASS.hasOwnProperty(payload.trans) ? payload.trans : 'fade';
  const transDur = clamp(payload.transDur || 0.5, 0.12, 2);

  const box = document.createElement('div');
  box.className = 'domslide';
  if (!opts.noTrans) {
    if (trans !== 'cut') {
      box.classList.add('tr-' + trans);
      box.style.animationDuration = transDur + 's';
    } else {
      box.classList.add('tr-cut');
    }
  }
  if (payload.font) box.style.fontFamily = '"' + String(payload.font).replace(/"/g, '') + '", "Segoe UI", Arial, sans-serif';

  /* --- фон слайда (тема pptx): цвет, градиент или картинка --- */
  const bg = payload.bg;
  if (bg) {
    if (bg.t === 'solid') box.style.background = _rgba(bg.c, bg.a != null ? bg.a : 1);
    else if (bg.t === 'grad') box.style.background = _gradCss(bg);
    else if (bg.t === 'img') {
      const d = document.createElement('div');
      d.className = 'ds-bgimg';
      d.dataset.mid = bg.m;
      _cropBgStyle(d, bg.crop);
      box.appendChild(d);
    }
  }

  const shp = document.createElement('div');
  shp.className = 'ds-shapes';
  box.appendChild(shp);

  const els = {};
  payload.shapes.forEach(s => {
    const el = _shapeEl(s, payload);
    shp.appendChild(el);
    els[s.id] = el;
  });
  return { box: box, els: els, trans: trans, transDur: transDur };
}

function mountDomSlide(payload, host, opts, prebuilt) {
  opts = opts || {};
  const trans = payload.trans && TR_OUT_CLASS.hasOwnProperty(payload.trans) ? payload.trans : 'fade';
  const transDur = clamp(payload.transDur || 0.5, 0.12, 2);

  /* --- подготовка хоста: старый слайд уходит плавно или убирается сразу --- */
  Array.prototype.forEach.call(host.querySelectorAll('.leave-wrap'), w => w.remove());
  const existing = Array.prototype.filter.call(
    host.querySelectorAll('.domslide'), b => !b.classList.contains('leaving'));
  if (existing.length && !opts.noTrans && trans !== 'cut') {
    const wrap = document.createElement('div');
    wrap.className = 'leave-wrap';
    host.appendChild(wrap);
    const outCls = TR_OUT_CLASS[trans];
    existing.forEach(bx => {
      wrap.appendChild(bx);
      Array.prototype.forEach.call(bx.classList, c => { if (/^tr-/.test(c)) bx.classList.remove(c); });
      bx.classList.add('leaving');
      if (outCls) {
        bx.style.animationDuration = transDur + 's';
        bx.classList.add(outCls);
      }
    });
    setTimeout(() => { if (wrap.isConnected) wrap.remove(); }, Math.ceil(transDur * 1000) + 400);
  } else {
    existing.forEach(bx => bx.remove());
  }

  /* готовое дерево (пре-монтаж) или строим с нуля */
  const dom = prebuilt || _buildSlideDom(payload, opts);
  const box = dom.box;
  const els = dom.els;
  host.appendChild(box);

  /* движок v3 — если есть полноценный разбор анимации; иначе — legacy-шаги */
  const useEngine = !!(payload.anim && payload.anim.groups && payload.anim.groups.length);
  let player = null;
  if (useEngine) player = createAnimPlayer(payload, els, opts);

  /* только фигуры с шагами — reveal больше ничего не трогает (legacy) */
  const stepped = useEngine ? [] : payload.shapes.filter(s => s.step);

  const _clearEnter = inn => {
    clearTimeout(inn._enterT);
    if (inn.classList.contains('enter')) {
      inn.classList.remove.apply(inn.classList, ENTER_CLASSES);
      inn.style.animationDuration = '';
    }
    else if (inn.classList.contains('exit-fade')) inn.classList.remove('exit-fade');
  };

  const handle = {
    box: box,
    els: els,
    payload: payload,
    curReveal: -1,
    reveal: function (n, prev) {
      if (prev == null) prev = handle.curReveal;
      handle.curReveal = n;
      if (player) {
        /* v3: группы движком; авто-группы стартуют сами, click — активируются */
        player.reveal(n, prev);
        return;
      }
      const jump = prev < 0 || Math.abs(n - prev) !== 1;
      if (jump) {
        box.classList.add('noanim');
        requestAnimationFrame(() => box.classList.remove('noanim'));
      }
      const fwd = n > prev;
      for (let i = 0; i < stepped.length; i++) {
        const s = stepped[i];
        const el = els[s.id];
        if (!el) continue;
        const st = s.step;
        let vis = true;
        if (st.s && n < st.s) vis = false;
        if (st.h && n >= st.h) vis = false;
        const inn = el.firstChild;
        if (vis) {
          if (el.classList.contains('a-out')) el.classList.remove('a-out');
          /* вход при переходе на следующий шаг */
          if (st.s > prev && st.s <= n && !jump) {
            const act = _enterActOf(payload, st.s, s.id);
            const cls = _actClass(act);
            if (inn && inn.classList) {
              _clearEnter(inn);
              if (cls) {
                void inn.offsetWidth;
                if (act && act.dur) inn.style.animationDuration = (act.dur / 1000) + 's';
                inn.classList.add('enter', cls);
                /* по завершении эффекта снимаем класс: возвращаем will-change и экономим память */
                clearTimeout(inn._enterT);
                const dms = (act && act.dur) || 500;
                inn._enterT = setTimeout(() => {
                  inn.classList.remove('enter', cls);
                  inn.style.animationDuration = '';
                }, dms + 60);
              }
            }
          }
          /* акцент: пульсация ровно на шаге */
          if (st.p && n === st.p && !jump && inn && inn.classList && !inn.classList.contains('e-pulse')) {
            _clearEnter(inn);
            void inn.offsetWidth;
            inn.classList.add('enter', 'e-pulse');
            clearTimeout(inn._pulseT);
            inn._pulseT = setTimeout(() => {
              inn.classList.remove('enter', 'e-pulse');
            }, 950);
          }
        } else {
          /* уход: при переходе вперёд на шаг hide — плавное растворение */
          if (!jump && fwd && st.h && prev < st.h && inn && inn.classList) {
            _clearEnter(inn);
            void inn.offsetWidth;
            inn.classList.add('exit-fade');
            el.classList.remove('a-out');
            clearTimeout(inn._outT);
            const k = st.h;
            inn._outT = setTimeout(() => {
              inn.classList.remove('exit-fade');
              if (handle.curReveal >= k) el.classList.add('a-out');
            }, 520);
          } else if (!el.classList.contains('a-out')) {
            el.classList.add('a-out');
          }
        }
      }
      if (opts.auto !== false) handle.armAuto();
    },
    armAuto: function () {
      if (player) return; /* v3: авто-группы живут внутри движка */
      clearTimeout(handle._autoT);
      const next = handle.curReveal + 1;
      const stp = payload.steps && payload.steps[next - 1];
      if (stp && stp.auto > 0 && handle.curReveal >= 0) {
        let delay = stp.auto;
        if (!stp.withPrev) {
          /* «после предыдущего»: отсчёт от конца эффекта предыдущего шага */
          const prev = payload.steps[handle.curReveal - 1];
          if (prev && prev.dur) delay += prev.dur;
        }
        handle._autoT = setTimeout(() => {
          const n = handle.curReveal + 1;
          handle.reveal(n, handle.curReveal);
          if (opts.onAuto) opts.onAuto(n);
        }, delay);
      }
    },
    fit: function () {
      _fitSlide(host, box, payload);
      if (player) player.fit(box.clientWidth, box.clientHeight);
    },
    detach: function () {
      clearTimeout(handle._autoT);
      if (player) player.destroy();
      ro.disconnect();
    },
    destroy: function () {
      clearTimeout(handle._autoT);
      if (player) player.destroy();
      ro.disconnect();
      if (box.parentNode && box.parentNode.classList.contains('leave-wrap')) return;
      box.remove();
      Array.prototype.forEach.call(host.querySelectorAll('.domslide'), b => {
        if (!b.classList.contains('leaving')) b.remove();
      });
    }
  };
  const ro = new ResizeObserver(() => handle.fit());
  ro.observe(host);
  handle.fit();
  const initReveal = opts.reveal != null
    ? opts.reveal
    : (payload.steps || []).length;
  if (player) {
    /* v3: авто-группы движок запускает сам; click-группы 1..initReveal
       показываем финальным состоянием (восстановление после перезагрузки);
       миниатюры — статичный финал без воспроизведения */
    handle.curReveal = initReveal;
    if (opts.auto === false) player.jumpFinal();
    else player.reset(initReveal);
  } else {
    handle.reveal(initReveal, -1);
  }
  if (opts.media && opts.media.scan) opts.media.scan(box);
  return handle;
}

/* ---------- загрузка payload слайда из IndexedDB (с фолбэком по шине) ---------- */
const _payloadCache = new Map();
const _pendingPayload = new Map();

function clearPayloadCache() { _payloadCache.clear(); }

async function getSlidePayload(id) {
  if (!id) return null;
  if (_payloadCache.has(id)) return _payloadCache.get(id);
  let b = null;
  try { b = await idbGet('slides', id); } catch (e) {}
  if (!b) {
    b = await new Promise(res => {
      _pendingPayload.set(id, res);
      sendBus({ type: 'needPayload', id: id });
      setTimeout(() => {
        if (_pendingPayload.has(id)) { _pendingPayload.delete(id); res(null); }
      }, 4000);
    });
    if (!b) return null;
  }
  try {
    const pl = JSON.parse(await b.text());
    _payloadCache.set(id, pl);
    return pl;
  } catch (e) { return null; }
}

/* ---------- резолвер картинок pptx (медиа из IndexedDB) ---------- */
function createMediaResolver() {
  const cache = new Map();
  const order = [];
  const pending = new Map();
  function put(id, blob) {
    let u;
    try { u = URL.createObjectURL(blob); } catch (e) { return null; }
    cache.set(id, u);
    order.push(id);
    /* URL-ссылки на блоб дёшевы: держим все картинки презентации,
       чтобы при возврате на слайд не было перезагрузки и мерцания */
    while (order.length > 240) {
      const old = order.shift();
      const ou = cache.get(old);
      if (ou) { try { URL.revokeObjectURL(ou); } catch (e) {} }
      cache.delete(old);
    }
    return u;
  }
  async function url(id) {
    if (!id) return null;
    if (cache.has(id)) return cache.get(id);
    let b = null;
    try { b = await idbGet('media', id); } catch (e) {}
    if (b) return put(id, b);
    return new Promise(res => {
      pending.set(id, res);
      sendBus({ type: 'needMedia', id: id });
      setTimeout(() => {
        if (pending.has(id)) { pending.delete(id); res(null); }
      }, 4000);
    });
  }
  function scan(root) {
    if (!root || !root.querySelectorAll) return;
    Array.prototype.forEach.call(root.querySelectorAll('[data-mid]'), el => {
      if (el.dataset.midDone) return;
      el.dataset.midDone = '1';
      url(el.dataset.mid).then(u => {
        if (!u) return;
        if (el.tagName === 'IMG') {
          /* если вектор (SVG) не декодировался — подставляем растровую копию */
          const fbId = el.dataset.fb;
          el.onerror = () => {
            el.onerror = null;
            if (!fbId || el.dataset.fbUsed) return;
            el.dataset.fbUsed = '1';
            url(fbId).then(u2 => { if (u2) { el.src = u2; } });
          };
          el.src = u;
          el.classList.add('m-on');
          /* прогрев декодирования: картинка попадает в кэш растра
             и при показе не даёт фриза */
          if (el.decode) { try { el.decode().catch(() => {}); } catch (e) {} }
        } else {
          el.style.backgroundImage = 'url("' + u + '")';
          el.classList.add('m-on');
        }
      });
    });
  }
  function resolveBus(id, blob) {
    const res = pending.get(id);
    if (res) { pending.delete(id); res(put(id, blob)); }
  }
  return { url: url, scan: scan, resolveBus: resolveBus, preload: url };
}

/* ---------- пре-монтаж слайда заранее (без хоста) ---------- */
function premountSlide(payload, media) {
  const dom = _buildSlideDom(payload, {});
  dom.payload = payload;
  /* картинки начинают грузиться ещё в отсоединённом DOM */
  if (media && media.scan) media.scan(dom.box);
  return dom;
}
