/* ============================================================
   Квиз-пульт — растеризация векторных метафайлов Windows
   (EMF / WMF) на canvas: клипарты из pptx перестают быть
   «белыми квадратами». Поддерживается употребимое подмножество
   записей GDI: фигуры, пути, полигоны/безье, перья, кисти,
   текст, вложенные DIB-картинки, аффинные трансформы, клип.
   ============================================================ */
'use strict';

/* ---------- 2D-аффинные матрицы [a,b,c,d,e,f] (как у canvas) ---------- */
function _mIdent() { return [1, 0, 0, 1, 0, 0]; }
function _mMul(m, n) { /* m ∘ n: сначала n, затем m */
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5]
  ];
}
function _mApply(m, x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
function _mScaleK(m) { return Math.sqrt(Math.abs((m[0] * m[3]) - (m[1] * m[2]))) || 1e-6; }

/* COLORREF (0x00BBGGRR) -> '#rrggbb' */
function _rgb(c) {
  return 'rgb(' + (c & 0xFF) + ',' + ((c >>> 8) & 0xFF) + ',' + ((c >>> 16) & 0xFF) + ')';
}

/* ---------- декодер DIB (BITMAPINFOHEADER + пиксели) ---------- */
function _decodeDib(dv, offBmi, offBits) {
  try {
    if (offBmi <= 0 || offBmi + 40 > dv.byteLength) return null;
    const biSize = dv.getUint32(offBmi, true);
    if (biSize < 40) return null;
    const w = dv.getInt32(offBmi + 4, true);
    let h = dv.getInt32(offBmi + 8, true);
    const planes = dv.getUint16(offBmi + 12, true);
    const bpp = dv.getUint16(offBmi + 14, true);
    const comp = dv.getUint32(offBmi + 16, true);
    const clrUsed = dv.getUint32(offBmi + 32, true);
    if (!w || !h || planes !== 1 || (bpp !== 1 && bpp !== 4 && bpp !== 8 && bpp !== 16 && bpp !== 24 && bpp !== 32)) return null;
    const topDown = h < 0;
    h = Math.abs(h);
    if (w > 8192 || h > 8192) return null;
    let palOff = offBmi + biSize;
    let masks = null;
    if (comp === 3) {
      masks = [dv.getUint32(palOff, true), dv.getUint32(palOff + 4, true), dv.getUint32(palOff + 8, true)];
      palOff += 12;
      /* альфа-маска, если запись позволяет */
      try { masks[3] = dv.getUint32(palOff, true) || 0xFF000000; palOff += 4; } catch (e) { masks[3] = 0; }
    }
    const pal = [];
    if (bpp <= 8 && comp !== 1 && comp !== 2) {
      const n = clrUsed || (1 << bpp);
      for (let i = 0; i < n && palOff + i * 4 + 3 < dv.byteLength; i++) {
        pal.push([dv.getUint8(palOff + i * 4 + 2), dv.getUint8(palOff + i * 4 + 1), dv.getUint8(palOff + i * 4), 255]);
      }
    }
    const bits = offBits > 0 ? offBits : palOff;
    const row = Math.ceil(w * bpp / 8);
    const stride = (row + 3) & ~3;
    const out = new Uint8ClampedArray(w * h * 4);
    const px = (x, y) => (y * w + x) * 4;

    if (comp === 1 || comp === 2) { /* RLE8 / RLE4 */
      let x = 0, y = 0, p = bits;
      while (p + 2 <= dv.byteLength && y < h) {
        const cnt = dv.getUint8(p++), b = dv.getUint8(p++);
        if (cnt === 0) {
          if (b === 0) { x = 0; y++; continue; }
          if (b === 1) break;
          if (b === 2) { x += dv.getUint8(p++); y += dv.getUint8(p++); continue; }
          /* абсолютный режим: b байт пикселей */
          let nx = 0;
          while (nx < b && x < w) {
            let v = dv.getUint8(p + (nx >> 1));
            const idx = comp === 1 ? dv.getUint8(p + nx) : ((nx & 1) ? (v & 15) : (v >> 4));
            out.set(pal[idx] || [0, 0, 0, 255], px(x, y)); x++; nx++;
          }
          p += comp === 1 ? b : ((b + 1) >> 1);
          if (comp === 1 && (b & 1)) p++;
        } else {
          for (let i = 0; i < cnt && x < w; i++) {
            const idx = comp === 1 ? b : ((i & 1) ? (b & 15) : (b >> 4));
            out.set(pal[idx] || [0, 0, 0, 255], px(x, y)); x++;
          }
        }
      }
    } else if (bpp === 24) {
      for (let yy = 0; yy < h; yy++) {
        const sy = topDown ? yy : h - 1 - yy;
        for (let xx = 0; xx < w; xx++) {
          const o = bits + sy * stride + xx * 3;
          out.set([dv.getUint8(o + 2), dv.getUint8(o + 1), dv.getUint8(o), 255], px(xx, yy));
        }
      }
    } else if (bpp === 32 || bpp === 16) {
      const rc = masks ? _channel(masks[0]) : _channel(bpp === 32 ? 0x00FF0000 : 0x7C00);
      const gc = masks ? _channel(masks[1]) : _channel(bpp === 32 ? 0x0000FF00 : 0x03E0);
      const bc = masks ? _channel(masks[2]) : _channel(bpp === 32 ? 0x000000FF : 0x001F);
      const ac = masks && masks[3] ? _channel(masks[3]) : null;
      for (let yy = 0; yy < h; yy++) {
        const sy = topDown ? yy : h - 1 - yy;
        for (let xx = 0; xx < w; xx++) {
          const o = bits + sy * stride + xx * (bpp / 8);
          const v = dv.getUint32(o, true);
          const p4 = px(xx, yy);
          out[p4] = rc ? ((v & rc.m) >>> rc.s) : 0;
          out[p4 + 1] = gc ? ((v & gc.m) >>> gc.s) : 0;
          out[p4 + 2] = bc ? ((v & bc.m) >>> bc.s) : 0;
          out[p4 + 3] = ac ? ((v & ac.m) >>> ac.s) : 255;
        }
      }
    } else { /* 1/4/8 бит с палитрой */
      const per = 8 / bpp;
      for (let yy = 0; yy < h; yy++) {
        const sy = topDown ? yy : h - 1 - yy;
        for (let xx = 0; xx < w; xx++) {
          const o = bits + sy * stride + (xx / per | 0);
          const b = dv.getUint8(o);
          const idx = bpp === 8 ? b : (b >> (8 - bpp - (xx % per) * bpp)) & ((1 << bpp) - 1);
          out.set(pal[idx] || [0, 0, 0, 255], px(xx, yy));
        }
      }
    }
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').putImageData(new ImageData(out, w, h), 0, 0);
    return c;
  } catch (e) { return null; }
}
function _channel(mask) {
  if (!mask) return null;
  let s = 0, m = mask;
  while (m && !(m & 1)) { s++; m >>= 1; }
  return { s: s, m: mask };
}

/* ---------- общее состояние GDI ---------- */
function _newGdiState() {
  return {
    pen: { style: 0, w: 0, color: 0x000000, endcap: 0, join: 0 },
    brush: { style: 0, color: 0xFFFFFF, hatch: 0 },
    textColor: 0, bkColor: 0xFFFFFF, bkMode: 1,
    textAlign: 0, fillMode: 'nonzero', rop2: 13,
    curX: 0, curY: 0, font: null
  };
}
function _penStroke(ctx, st, m) {
  const p = st.pen;
  if (p.style === 5 || p.style === 8) return false; /* PS_NULL / PS_ALTERNATE */
  const k = _mScaleK(m);
  ctx.strokeStyle = _rgb(p.color);
  ctx.lineWidth = Math.max(p.w ? p.w : 0.9 / k, 0.4 / k);
  ctx.lineCap = p.endcap === 0x200 ? 'butt' : p.endcap === 0x100 ? 'square' : 'round';
  ctx.lineJoin = p.join === 0x1000 ? 'bevel' : p.join === 0x2000 ? 'miter' : 'round';
  const lw = ctx.lineWidth;
  const s = p.style & 7;
  if (s === 1) ctx.setLineDash([4 * lw, 3 * lw]);
  else if (s === 2) ctx.setLineDash([lw * 1.2, lw * 2]);
  else if (s === 3) ctx.setLineDash([4 * lw, 2 * lw, lw * 1.2, 2 * lw]);
  else if (s === 4) ctx.setLineDash([4 * lw, 2 * lw, lw * 1.2, 2 * lw, lw * 1.2, 2 * lw]);
  else ctx.setLineDash([]);
  return true;
}

/* фабрика холста: вычисляем целевой размер по физической рамке */
function _mkCanvas(fwMm, fhMm, bw, bh) {
  let W = 0, H = 0;
  if (fwMm > 0.5 && fhMm > 0.5) {
    W = Math.round(fwMm * 96 / 25.4); H = Math.round(fhMm * 96 / 25.4);
  }
  if ((W < 8 || H < 8) && bw > 0 && bh > 0) { W = Math.round(bw); H = Math.round(bh); }
  if (W < 8 || H < 8) { W = 600; H = 450; }
  const mx = Math.max(W, H);
  if (mx > 2000) { W = Math.round(W * 2000 / mx); H = Math.round(H * 2000 / mx); }
  else if (mx < 320) { const k = 320 / mx; W = Math.round(W * k); H = Math.round(H * k); }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, W); canvas.height = Math.max(1, H);
  return canvas;
}

/* ============================================================
   EMF
   ============================================================ */
async function _renderEmf(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.byteLength < 88 || dv.getUint32(0, true) !== 1) return null;
  const bL = dv.getInt32(8, true), bT = dv.getInt32(12, true);
  const bR = dv.getInt32(16, true), bB = dv.getInt32(20, true);
  const fL = dv.getInt32(24, true), fT = dv.getInt32(28, true);
  const fR = dv.getInt32(32, true), fB = dv.getInt32(36, true);
  const nHandles = dv.getUint16(8 + 40, true);
  const bw = Math.max(1, bR - bL), bh = Math.max(1, bB - bT);
  const canvas = _mkCanvas((fR - fL) / 100, (fB - fT) / 100, bw, bh);
  const ctx = canvas.getContext('2d');
  const st = _newGdiState();
  const G = { st: st, inPath: false, m: _mIdent() };

  /* трансформы: логика -> устройство (mapmode+window/viewport) -> мировая -> холст */
  const world = _mIdent();
  let mapMode = 1;
  let winOrg = [0, 0], winExt = [1, 1], vpOrg = [0, 0], vpExt = [1, 1];
  let devMap = _mIdent();
  const recompute = () => {
    if (mapMode === 7 || mapMode === 8) {
      const sx = (winExt[0] ? vpExt[0] / winExt[0] : 1) || 1e-6;
      const sy = (winExt[1] ? vpExt[1] / winExt[1] : 1) || 1e-6;
      devMap = [sx, 0, 0, sy, vpOrg[0] - winOrg[0] * sx, vpOrg[1] - winOrg[1] * sy];
    } else {
      const k = ({ 2: 96 / 254, 3: 96 / 2540, 4: 96 / 25.4, 5: 96 / 2540, 6: 96 / 1440 })[mapMode] || 1;
      const flip = (mapMode >= 2 && mapMode <= 6) ? -1 : 1;
      devMap = [k, 0, 0, k * flip, 0, 0];
    }
  };
  const update = () => {
    const combined = _mMul(devMap, world);
    const s = Math.min(canvas.width / bw, canvas.height / bh) || 1;
    G.m = _mMul([s, 0, 0, s, -s * bL, -s * bT], combined);
    ctx.setTransform(G.m[0], G.m[1], G.m[2], G.m[3], G.m[4], G.m[5]);
  };
  recompute(); update();

  /* объекты GDI */
  const handles = new Array(Math.max(16, nHandles + 4)).fill(null);
  const stock = {
    0: { brush: { style: 0, color: 0xFFFFFF, hatch: 0 } },
    1: { brush: { style: 0, color: 0xC0C0C0, hatch: 0 } },
    2: { brush: { style: 0, color: 0x808080, hatch: 0 } },
    3: { brush: { style: 0, color: 0x404040, hatch: 0 } },
    4: { brush: { style: 0, color: 0x000000, hatch: 0 } },
    5: { brush: { style: 1, color: 0, hatch: 0 } },
    6: { pen: { style: 0, w: 0, color: 0xFFFFFF, endcap: 0, join: 0 } },
    7: { pen: { style: 0, w: 0, color: 0x000000, endcap: 0, join: 0 } },
    8: { pen: { style: 5, w: 0, color: 0, endcap: 0, join: 0 } }
  };
  const select = raw => {
    if (raw & 0x80000000) {
      const o = stock[raw & 0x1FFFFFFF];
      if (o) {
        if (o.brush) st.brush = Object.assign({}, o.brush);
        if (o.pen) st.pen = Object.assign({}, o.pen);
      }
      return;
    }
    const o = raw >= 0 && raw < handles.length ? handles[raw] : null;
    if (o) {
      if (o.brush) st.brush = Object.assign({}, o.brush);
      if (o.pen) st.pen = Object.assign({}, o.pen);
      if (o.font) st.font = o.font;
    }
  };
  const dcStack = [];

  const drawShape = fn => {
    if (!G.inPath) ctx.beginPath();
    fn();
    if (G.inPath) return; /* внутри скобки пути — только геометрия */
    if (st.brush.style !== 1) { ctx.fillStyle = _rgb(st.brush.color); ctx.fill(st.fillMode); }
    if (_penStroke(ctx, st, G.m)) ctx.stroke();
    ctx.setLineDash([]);
  };
  const startPath = () => { if (!G.inPath) { ctx.beginPath(); G.inPath = true; } };
  const endPath = () => { G.inPath = false; };
  const arcPath = (box, sx, sy, ex, ey, pie, chord) => {
    const l = Math.min(box[0], box[2]), r = Math.max(box[0], box[2]);
    const t = Math.min(box[1], box[3]), b = Math.max(box[1], box[3]);
    const cx = (l + r) / 2, cy = (t + b) / 2;
    const rx = (r - l) / 2 || 1, ry = (b - t) / 2 || 1;
    let a0 = Math.atan2((sy - cy) / ry, (sx - cx) / rx);
    let a1 = Math.atan2((ey - cy) / ry, (ex - cx) / rx);
    if (a1 < a0) { const tt = a0; a0 = a1; a1 = tt; }
    const N = 32;
    ctx.moveTo(cx + rx * Math.cos(a0), cy + ry * Math.sin(a0));
    for (let i = 1; i <= N; i++) {
      const a = a0 + (a1 - a0) * i / N;
      ctx.lineTo(cx + rx * Math.cos(a), cy + ry * Math.sin(a));
    }
    if (pie) { ctx.lineTo(cx, cy); ctx.closePath(); }
    else if (chord) ctx.closePath();
  };
  const textOut = (x, y, str) => {
    ctx.save();
    ctx.fillStyle = _rgb(st.textColor);
    const f = st.font;
    const hpx = f ? Math.abs(f.h) || 18 : 18;
    ctx.font = (f && f.italic ? 'italic ' : '') +
      (f && f.weight >= 600 ? '600 ' : '400 ') + hpx.toFixed(1) + 'px "' +
      (f && f.face ? String(f.face).replace(/"/g, '') : 'Arial') + '", Arial, sans-serif';
    const ta = st.textAlign;
    ctx.textAlign = (ta & 6) === 6 ? 'center' : (ta & 2) ? 'right' : 'left';
    ctx.textBaseline = (ta & 24) === 24 ? 'alphabetic' : (ta & 8) ? 'bottom' : 'top';
    if (st.bkMode === 2) {
      try {
        const wpx = ctx.measureText(str).width;
        ctx.fillStyle = _rgb(st.bkColor);
        ctx.fillRect(x, y - hpx * 0.85, wpx, hpx * 1.15);
        ctx.fillStyle = _rgb(st.textColor);
      } catch (e) {}
    }
    ctx.fillText(str, x, y);
    ctx.restore();
  };

  const i16 = o => dv.getInt16(o, true);
  const i32 = o => dv.getInt32(o, true);
  const u32 = o => dv.getUint32(o, true);
  const f32 = o => dv.getFloat32(o, true);
  const dibCache = new Map();
  /* offBmi/offBits задаются от начала записи — вызовители уже прибавили off */
  const dibBits = (bmiOff, bitsOff) => {
    if (bmiOff <= 0 || bmiOff + 40 > u8.byteLength) return null;
    const key = bmiOff + ':' + bitsOff;
    if (dibCache.has(key)) return dibCache.get(key);
    const c = _decodeDib(dv, bmiOff, bitsOff);
    dibCache.set(key, c);
    return c;
  };

  let off = 0, guard = 0;
  while (off + 8 <= u8.byteLength && guard++ < 300000) {
    const t = u32(off), sz = u32(off + 4);
    if (sz < 8 || off + sz > u8.byteLength) break;
    const d = off + 8;
    try {
      switch (t) {
        case 14: off = u8.byteLength; break; /* EOF */
        case 2: { /* POLYBEZIER (32 бит) */
          const n = u32(d + 16);
          drawShape(() => {
            ctx.moveTo(i32(d + 20), i32(d + 24));
            for (let i = 1; i + 2 < n; i += 3) {
              ctx.bezierCurveTo(i32(d + 20 + i * 8), i32(d + 24 + i * 8),
                i32(d + 20 + (i + 1) * 8), i32(d + 24 + (i + 1) * 8),
                i32(d + 20 + (i + 2) * 8), i32(d + 24 + (i + 2) * 8));
            }
          });
          break;
        }
        case 3: { /* POLYGON (32 бит) */
          const n = u32(d + 16);
          drawShape(() => {
            ctx.moveTo(i32(d + 20), i32(d + 24));
            for (let i = 1; i < n; i++) ctx.lineTo(i32(d + 20 + i * 8), i32(d + 24 + i * 8));
            if (n > 2) ctx.closePath();
          });
          break;
        }
        case 4: { /* POLYLINE (32 бит) */
          const n = u32(d + 16);
          if (G.inPath) {
            ctx.moveTo(i32(d + 20), i32(d + 24));
            for (let i = 1; i < n; i++) ctx.lineTo(i32(d + 20 + i * 8), i32(d + 24 + i * 8));
          } else {
            ctx.save();
            if (_penStroke(ctx, st, G.m)) {
              ctx.beginPath();
              ctx.moveTo(i32(d + 20), i32(d + 24));
              for (let i = 1; i < n; i++) ctx.lineTo(i32(d + 20 + i * 8), i32(d + 24 + i * 8));
              ctx.stroke();
              ctx.setLineDash([]);
            }
            ctx.restore();
          }
          break;
        }
        case 5: { /* POLYBEZIERTO */
          const n = u32(d + 16);
          if (G.inPath) {
            ctx.bezierCurveTo(i32(d + 20), i32(d + 24), i32(d + 28), i32(d + 32), i32(d + 36), i32(d + 40));
            for (let i = 2; i + 2 < n + 1; i += 3) {
              ctx.bezierCurveTo(i32(d + 20 + (i - 1) * 8), i32(d + 24 + (i - 1) * 8),
                i32(d + 20 + i * 8), i32(d + 24 + i * 8),
                i32(d + 20 + (i + 1) * 8), i32(d + 24 + (i + 1) * 8));
            }
          }
          const k = Math.max(0, n - 1);
          st.curX = i32(d + 20 + (n - 1) * 8); st.curY = i32(d + 24 + (n - 1) * 8);
          break;
        }
        case 6: { /* POLYLINETO */
          const n = u32(d + 16);
          if (G.inPath) for (let i = 0; i < n; i++) ctx.lineTo(i32(d + 20 + i * 8), i32(d + 24 + i * 8));
          st.curX = i32(d + 20 + (n - 1) * 8); st.curY = i32(d + 24 + (n - 1) * 8);
          break;
        }
        case 7: case 8: { /* POLYPOLYLINE / POLYPOLYGON (32 бит) */
          const n = u32(d + 16);
          const counts = [];
          for (let i = 0; i < n; i++) counts.push(u32(d + 24 + i * 4));
          const p0 = d + 24 + n * 4;
          drawShape(() => {
            let p = p0;
            for (let ci = 0; ci < counts.length; ci++) {
              const cnt = counts[ci];
              if (cnt < 1) continue;
              ctx.moveTo(i32(p), i32(p + 4));
              for (let j = 1; j < cnt; j++) ctx.lineTo(i32(p + j * 8), i32(p + j * 8 + 4));
              if (t === 8 && cnt > 2) ctx.closePath();
              p += cnt * 8;
            }
          });
          break;
        }
        case 9: winExt = [i32(d), i32(d + 4)]; recompute(); update(); break;
        case 10: winOrg = [i32(d), i32(d + 4)]; recompute(); update(); break;
        case 11: vpExt = [i32(d), i32(d + 4)]; recompute(); update(); break;
        case 12: vpOrg = [i32(d), i32(d + 4)]; recompute(); update(); break;
        case 15: ctx.fillStyle = _rgb(u32(d)); ctx.fillRect(i32(d + 4), i32(d + 8), 1.4, 1.4); break;
        case 17: mapMode = u32(d); recompute(); update(); break;
        case 18: st.bkMode = u32(d); break;
        case 19: st.fillMode = u32(d) === 1 ? 'evenodd' : 'nonzero'; break;
        case 20: st.rop2 = u32(d); break;
        case 22: st.textAlign = u32(d); break;
        case 24: st.textColor = u32(d); break;
        case 25: st.bkColor = u32(d); break;
        case 26: break; /* OFFSETCLIPRGN — приблизительно пропускаем */
        case 27: st.curX = i32(d); st.curY = i32(d + 4); if (G.inPath) ctx.moveTo(st.curX, st.curY); break;
        case 29: break; /* EXCLUDECLIPRGN — не поддерживаем */
        case 30: { /* INTERSECTCLIPRECT — рисуем клип в УСТРОЙСТВЕННЫХ координатах */
          const l = i32(d), tp = i32(d + 4), r = i32(d + 8), b = i32(d + 12);
          const p1 = _mApply(G.m, l, tp), p2 = _mApply(G.m, r, b);
          ctx.setTransform(1, 0, 0, 1, 0, 0); /* без трансформа: координаты уже пересчитаны */
          ctx.beginPath();
          ctx.rect(Math.min(p1[0], p2[0]), Math.min(p1[1], p2[1]),
            Math.abs(p2[0] - p1[0]), Math.abs(p2[1] - p1[1]));
          ctx.clip();
          update(); /* вернуть рабочий трансформ (клип не зависит от него) */
          break;
        }
        case 33: dcStack.push({ st: JSON.parse(JSON.stringify(st)), world: world.slice(), mapMode: mapMode, winOrg: winOrg.slice(), winExt: winExt.slice(), vpOrg: vpOrg.slice(), vpExt: vpExt.slice() }); ctx.save(); break;
        case 34: { /* RESTOREDC (относительный) */
          let n = -i32(d);
          while (n-- > 0 && dcStack.length) {
            const s = dcStack.pop();
            Object.assign(st, s.st);
            world.splice(0, 6, s.world[0], s.world[1], s.world[2], s.world[3], s.world[4], s.world[5]);
            mapMode = s.mapMode; winOrg = s.winOrg; winExt = s.winExt; vpOrg = s.vpOrg; vpExt = s.vpExt;
            ctx.restore();
          }
          recompute(); update();
          break;
        }
        case 35: {
          world.splice(0, 6, f32(d), f32(d + 4), f32(d + 8), f32(d + 12), f32(d + 16), f32(d + 20));
          update();
          break;
        }
        case 36: {
          const mode = u32(d + 24);
          const xf = [f32(d), f32(d + 4), f32(d + 8), f32(d + 12), f32(d + 16), f32(d + 20)];
          if (mode === 1) world.splice(0, 6, 1, 0, 0, 1, 0, 0);
          else if (mode === 2) { const w2 = _mMul(xf, world.slice()); world.splice(0, 6, w2[0], w2[1], w2[2], w2[3], w2[4], w2[5]); }
          else if (mode === 3) { const w2 = _mMul(world.slice(), xf); world.splice(0, 6, w2[0], w2[1], w2[2], w2[3], w2[4], w2[5]); }
          else if (mode === 4) world.splice(0, 6, xf[0], xf[1], xf[2], xf[3], xf[4], xf[5]);
          update();
          break;
        }
        case 37: select(u32(d)); break;
        case 38: { const ih = u32(d); if (ih < handles.length) handles[ih] = { pen: { style: u32(d + 4), w: Math.abs(i32(d + 8)), color: u32(d + 16), endcap: 0, join: 0 } }; break; }
        case 39: { const ih = u32(d); if (ih < handles.length) handles[ih] = { brush: { style: u32(d + 4), color: u32(d + 8), hatch: u32(d + 12) } }; break; }
        case 40: { const ih = u32(d); if (ih < handles.length) handles[ih] = null; break; }
        case 41: { /* ANGLEARC */
          const cx = i32(d), cy = i32(d + 4), r = u32(d + 8);
          const a0 = f32(d + 12) * Math.PI / 180, sw = f32(d + 16) * Math.PI / 180;
          drawShape(() => { ctx.moveTo(cx + r * Math.cos(a0), cy + r * Math.sin(a0)); ctx.arc(cx, cy, r, a0, a0 + sw, sw < 0); });
          break;
        }
        case 42: { /* ELLIPSE */
          const l = i32(d), tp = i32(d + 4), r = i32(d + 8), b = i32(d + 12);
          drawShape(() => ctx.ellipse((l + r) / 2, (tp + b) / 2, Math.abs(r - l) / 2 || 1, Math.abs(b - tp) / 2 || 1, 0, 0, Math.PI * 2));
          break;
        }
        case 43: { /* RECTANGLE */
          const l = i32(d), tp = i32(d + 4), r = i32(d + 8), b = i32(d + 12);
          drawShape(() => ctx.rect(Math.min(l, r), Math.min(tp, b), Math.abs(r - l), Math.abs(b - tp)));
          break;
        }
        case 44: { /* ROUNDRECT */
          const l = i32(d), tp = i32(d + 4), r = i32(d + 8), b = i32(d + 12), w = i32(d + 16), h = i32(d + 20);
          drawShape(() => {
            const rx = Math.min(Math.abs(w) / 2, Math.abs(r - l) / 2), ry = Math.min(Math.abs(h) / 2, Math.abs(b - tp) / 2);
            if (ctx.roundRect) ctx.roundRect(Math.min(l, r), Math.min(tp, b), Math.abs(r - l), Math.abs(b - tp), [rx, ry]);
            else {
              const L = Math.min(l, r), T = Math.min(tp, b), R = Math.max(l, r), B = Math.max(tp, b);
              ctx.moveTo(L + rx, T);
              ctx.lineTo(R - rx, T); ctx.quadraticCurveTo(R, T, R, T + ry);
              ctx.lineTo(R, B - ry); ctx.quadraticCurveTo(R, B, R - rx, B);
              ctx.lineTo(L + rx, B); ctx.quadraticCurveTo(L, B, L, B - ry);
              ctx.lineTo(L, T + ry); ctx.quadraticCurveTo(L, T, L + rx, T);
              ctx.closePath();
            }
          });
          break;
        }
        case 45: drawShape(() => arcPath([i32(d), i32(d + 4), i32(d + 8), i32(d + 12)], i32(d + 16), i32(d + 20), i32(d + 24), i32(d + 28), false, false)); break;
        case 46: drawShape(() => arcPath([i32(d), i32(d + 4), i32(d + 8), i32(d + 12)], i32(d + 16), i32(d + 20), i32(d + 24), i32(d + 28), false, true)); break;
        case 47: drawShape(() => arcPath([i32(d), i32(d + 4), i32(d + 8), i32(d + 12)], i32(d + 16), i32(d + 20), i32(d + 24), i32(d + 28), true, false)); break;
        case 54: { /* LINETO */
          const x = i32(d), y = i32(d + 4);
          if (G.inPath) ctx.lineTo(x, y);
          else {
            ctx.save();
            if (_penStroke(ctx, st, G.m)) {
              ctx.beginPath(); ctx.moveTo(st.curX, st.curY); ctx.lineTo(x, y); ctx.stroke(); ctx.setLineDash([]);
            }
            ctx.restore();
          }
          st.curX = x; st.curY = y;
          break;
        }
        case 59: startPath(); break;
        case 60: endPath(); break;
        case 61: if (G.inPath) ctx.closePath(); break;
        case 62: { endPath(); ctx.save(); if (st.brush.style !== 1) { ctx.fillStyle = _rgb(st.brush.color); ctx.fill(st.fillMode); } ctx.restore(); break; }
        case 63: { endPath(); ctx.save(); if (st.brush.style !== 1) { ctx.fillStyle = _rgb(st.brush.color); ctx.fill(st.fillMode); } if (_penStroke(ctx, st, G.m)) ctx.stroke(); ctx.setLineDash([]); ctx.restore(); break; }
        case 64: { endPath(); ctx.save(); if (_penStroke(ctx, st, G.m)) ctx.stroke(); ctx.setLineDash([]); ctx.restore(); break; }
        case 68: endPath(); ctx.beginPath(); break; /* ABORTPATH */
        case 76: { /* BITBLT с DIB-источником */
          const xD = i32(d + 16), yD = i32(d + 20), wD = i32(d + 24), hD = i32(d + 28);
          const img = dibBits(u32(d + 72) + off, u32(d + 80) + off);
          if (img && wD && hD) ctx.drawImage(img, 0, 0, img.width, img.height, xD, yD, wD, hD);
          break;
        }
        case 77: { /* STRETCHBLT */
          const xD = i32(d + 16), yD = i32(d + 20), wD = i32(d + 24), hD = i32(d + 28);
          const xS = i32(d + 36), yS = i32(d + 40), wS = i32(d + 92), hS = i32(d + 96);
          const img = dibBits(u32(d + 76) + off, u32(d + 84) + off);
          if (img && wD && hD) ctx.drawImage(img, xS, yS, wS || img.width, hS || img.height, xD, yD, wD, hD);
          break;
        }
        case 80: { /* SETDIBITSTODEVICE */
          const xD = i32(d + 16), yD = i32(d + 20), wS = i32(d + 32), hS = i32(d + 36);
          const img = dibBits(u32(d + 40) + off, u32(d + 48) + off);
          if (img && wS && hS) ctx.drawImage(img, 0, 0, wS, hS, xD, yD, wS, hS);
          break;
        }
        case 81: { /* STRETCHDIBITS */
          const xD = i32(d + 16), yD = i32(d + 20);
          const xS = i32(d + 24), yS = i32(d + 28), wS = i32(d + 32), hS = i32(d + 36);
          const wD = i32(d + 64), hD = i32(d + 68);
          const img = dibBits(u32(d + 40) + off, u32(d + 48) + off);
          if (img && wD && hD) ctx.drawImage(img, xS, yS, wS || img.width, hS || img.height, xD, yD, wD, hD);
          break;
        }
        case 82: { /* EXTCREATEFONTINDIRECTW */
          const ih = u32(d);
          const font = {
            h: i32(d + 4), w: i32(d + 8),
            weight: i32(d + 20), italic: dv.getUint8(d + 24),
            face: ''
          };
          try { font.face = new TextDecoder('utf-16le')
            .decode(new Uint8Array(u8.buffer, u8.byteOffset + d + 32, 64)).split('\u0000')[0]; } catch (e) {}
          if (ih < handles.length) handles[ih] = { font: font };
          break;
        }
        case 83: case 84: { /* EXTTEXTOUTA / EXTTEXTOUTW */
          const rx = i32(d + 28), ry = i32(d + 32);
          const n = u32(d + 36), offStr = u32(d + 40);
          if (!n || !offStr || off + offStr + n * 2 > u8.byteLength) break;
          let str = '';
          try {
            str = new TextDecoder(t === 84 ? 'utf-16le' : 'windows-1251')
              .decode(new Uint8Array(u8.buffer, u8.byteOffset + off + offStr, n * (t === 84 ? 2 : 1)));
          } catch (e) { break; }
          if (str) textOut(rx, ry, str);
          break;
        }
        case 85: { /* POLYBEZIER16 */
          const n = u32(d + 16);
          drawShape(() => {
            ctx.moveTo(i16(d + 20), i16(d + 22));
            for (let i = 1; i + 2 < n; i += 3) {
              ctx.bezierCurveTo(i16(d + 20 + i * 4), i16(d + 22 + i * 4),
                i16(d + 20 + (i + 1) * 4), i16(d + 22 + (i + 1) * 4),
                i16(d + 20 + (i + 2) * 4), i16(d + 22 + (i + 2) * 4));
            }
          });
          break;
        }
        case 86: { /* POLYGON16 */
          const n = u32(d + 16);
          drawShape(() => {
            ctx.moveTo(i16(d + 20), i16(d + 22));
            for (let i = 1; i < n; i++) ctx.lineTo(i16(d + 20 + i * 4), i16(d + 22 + i * 4));
            if (n > 2) ctx.closePath();
          });
          break;
        }
        case 87: { /* POLYLINE16 */
          const n = u32(d + 16);
          if (G.inPath) {
            ctx.moveTo(i16(d + 20), i16(d + 22));
            for (let i = 1; i < n; i++) ctx.lineTo(i16(d + 20 + i * 4), i16(d + 22 + i * 4));
          } else {
            ctx.save();
            if (_penStroke(ctx, st, G.m)) {
              ctx.beginPath();
              ctx.moveTo(i16(d + 20), i16(d + 22));
              for (let i = 1; i < n; i++) ctx.lineTo(i16(d + 20 + i * 4), i16(d + 22 + i * 4));
              ctx.stroke(); ctx.setLineDash([]);
            }
            ctx.restore();
          }
          break;
        }
        case 88: { /* POLYBEZIERTO16 */
          const n = u32(d + 16);
          if (G.inPath) {
            ctx.bezierCurveTo(i16(d + 20), i16(d + 22), i16(d + 24), i16(d + 26), i16(d + 28), i16(d + 30));
            for (let i = 2; i + 2 < n + 1; i += 3) {
              ctx.bezierCurveTo(i16(d + 20 + (i - 1) * 4), i16(d + 22 + (i - 1) * 4),
                i16(d + 20 + i * 4), i16(d + 22 + i * 4),
                i16(d + 20 + (i + 1) * 4), i16(d + 22 + (i + 1) * 4));
            }
          }
          st.curX = i16(d + 20 + (n - 1) * 4); st.curY = i16(d + 22 + (n - 1) * 4);
          break;
        }
        case 89: { /* POLYLINETO16 */
          const n = u32(d + 16);
          if (G.inPath) for (let i = 0; i < n; i++) ctx.lineTo(i16(d + 20 + i * 4), i16(d + 22 + i * 4));
          st.curX = i16(d + 20 + (n - 1) * 4); st.curY = i16(d + 22 + (n - 1) * 4);
          break;
        }
        case 91: { /* POLYPOLYGON16 */
          const n = u32(d + 16);
          const counts = [];
          for (let i = 0; i < n; i++) counts.push(dv.getUint16(d + 24 + i * 2, true));
          const p0 = d + 24 + n * 2;
          drawShape(() => {
            let p = p0;
            for (let ci = 0; ci < counts.length; ci++) {
              const cnt = counts[ci];
              if (cnt < 1) continue;
              ctx.moveTo(i16(p), i16(p + 2));
              for (let j = 1; j < cnt; j++) ctx.lineTo(i16(p + j * 4), i16(p + j * 4 + 2));
              if (cnt > 2) ctx.closePath();
              p += cnt * 4;
            }
          });
          break;
        }
        case 92: { /* POLYDRAW16 — как ломаная */
          const n = u32(d + 16);
          ctx.save();
          if (_penStroke(ctx, st, G.m)) {
            ctx.beginPath();
            for (let i = 0; i < n; i++) {
              const x = i16(d + 20 + i * 4), y = i16(d + 22 + i * 4);
              i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
            }
            ctx.stroke(); ctx.setLineDash([]);
          }
          ctx.restore();
          break;
        }
        case 94: { /* CREATEDIBPATTERNBRUSHPT: усредняем цвет */
          const ih = u32(d);
          const bmiOff = u32(d + 8);
          let col = 0x808080;
          const c = bmiOff ? dibBits(bmiOff + off, 0) : null;
          if (c) {
            try {
              const d0 = c.getContext('2d').getImageData(0, 0, 1, 1).data;
              col = d0[0] | (d0[1] << 8) | (d0[2] << 16);
            } catch (e) {}
          }
          if (ih < handles.length) handles[ih] = { brush: { style: 0, color: col, hatch: 0 } };
          break;
        }
        case 95: { /* EXTCREATEPEN */
          const ih = u32(d);
          const style = u32(d + 20), w = u32(d + 24), color = u32(d + 32);
          if (ih < handles.length) handles[ih] = {
            pen: { style: style & 0xFF, w: w, color: color, endcap: (style >> 8) & 0x300, join: (style >> 12) & 0xF000 }
          };
          break;
        }
        case 108: { /* SMALLTEXTOUT */
          const x = i32(d), y = i32(d + 4), n = u32(d + 8);
          if (!n || d + 28 + n * 2 > d + sz) break;
          let str = '';
          try { str = new TextDecoder('utf-16le').decode(new Uint8Array(u8.buffer, u8.byteOffset + d + 28, n * 2)); } catch (e) {}
          if (str) textOut(x, y, str);
          break;
        }
        default: break; /* незнакомые записи пропускаем */
      }
    } catch (e) { /* битая запись — не роняем всю картинку */ }
    off += sz;
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
  return blob ? { blob: blob, w: canvas.width, h: canvas.height } : null;
}

/* ============================================================
   WMF (16-битный, возможно placeable-заголовок)
   ============================================================ */
async function _renderWmf(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.byteLength < 32) return null;
  let off = 0;
  let bL = 0, bT = 0, bR = 0, bB = 0, inch = 2540;
  if (dv.getUint32(0, true) === 0x9AC6CDD7) {
    bL = dv.getInt16(6, true); bT = dv.getInt16(8, true);
    bR = dv.getInt16(10, true); bB = dv.getInt16(12, true);
    inch = dv.getUint16(14, true) || 2540;
    off = 22;
  }
  if (u8.byteLength < off + 18) return null;
  const hdrSize = dv.getUint16(off + 2, true);
  const nObj = dv.getUint16(off + 12, true) || 8;
  off += (hdrSize || 9) * 2;

  const wU = bR - bL, hU = bB - bT;
  const canvas = _mkCanvas(inch ? wU * 25.4 / inch : 0, inch ? hU * 25.4 / inch : 0, wU, hU);
  const ctx = canvas.getContext('2d');
  const st = _newGdiState();
  const G = { st: st, inPath: false, m: _mIdent() };

  let mapMode = 1;
  let winOrg = [0, 0], winExt = [1, 1], vpOrg = [0, 0], vpExt = [1, 1];
  const recompute = () => {
    let m;
    if (mapMode === 7 || mapMode === 8) {
      const sx = (winExt[0] ? vpExt[0] / winExt[0] : 1) || 1e-6;
      const sy = (winExt[1] ? vpExt[1] / winExt[1] : 1) || 1e-6;
      m = [sx, 0, 0, sy, vpOrg[0] - winOrg[0] * sx, vpOrg[1] - winOrg[1] * sy];
    } else {
      const k = ({ 2: 96 / 254, 3: 96 / 2540, 4: 96 / 25.4, 5: 96 / 2540, 6: 96 / 1440 })[mapMode] || 1;
      const flip = (mapMode >= 2 && mapMode <= 6) ? -1 : 1;
      m = [k, 0, 0, k * flip, 0, 0];
    }
    G.m = _mMul([96 / inch, 0, 0, 96 / inch, 0, 0], m);
    ctx.setTransform(G.m[0], G.m[1], G.m[2], G.m[3], G.m[4], G.m[5]);
  };
  recompute();

  const handles = [];
  const allocSlot = obj => {
    let i = handles.indexOf(null);
    if (i < 0) { i = handles.length; handles.push(obj); }
    else handles[i] = obj;
    return i;
  };
  const stock = {
    0: { brush: { style: 0, color: 0xFFFFFF, hatch: 0 } },
    4: { brush: { style: 0, color: 0x000000, hatch: 0 } },
    5: { brush: { style: 1, color: 0, hatch: 0 } },
    6: { pen: { style: 0, w: 0, color: 0xFFFFFF, endcap: 0, join: 0 } },
    7: { pen: { style: 0, w: 0, color: 0x000000, endcap: 0, join: 0 } },
    8: { pen: { style: 5, w: 0, color: 0, endcap: 0, join: 0 } }
  };
  const select = ih => {
    const o = (ih & 0x8000) ? stock[ih & 0xFF] : (ih >= 0 && ih < handles.length ? handles[ih] : null);
    if (o) {
      if (o.brush) st.brush = Object.assign({}, o.brush);
      if (o.pen) st.pen = Object.assign({}, o.pen);
    }
  };
  const dcStack = [];
  const drawShape = fn => {
    if (!G.inPath) ctx.beginPath();
    fn();
    if (G.inPath) return;
    if (st.brush.style !== 1) { ctx.fillStyle = _rgb(st.brush.color); ctx.fill(st.fillMode); }
    if (_penStroke(ctx, st, G.m)) ctx.stroke();
    ctx.setLineDash([]);
  };
  const i16 = o => dv.getInt16(o, true);

  let guard = 0;
  while (off + 6 <= u8.byteLength && guard++ < 200000) {
    const words = dv.getUint32(off, true);
    const fn = dv.getUint16(off + 4, true);
    if (words < 3 || off + words * 2 > u8.byteLength) break;
    const p = off + 6;
    const nw = words - 3;
    const w = [];
    for (let i = 0; i < nw; i++) w.push(dv.getUint16(p + i * 2, true));
    const s = i => (i < nw ? w[i] : 0);
    const sw = i => ((i < nw ? w[i] : 0) | ((i + 1 < nw ? w[i + 1] : 0) << 16));
    try {
      switch (fn) {
        case 0x0000: break;
        case 0x0102: st.bkMode = s(0); break;
        case 0x0103: mapMode = s(0); recompute(); break;
        case 0x0106: st.fillMode = s(0) === 1 ? 'evenodd' : 'nonzero'; break;
        case 0x0127: { /* RESTOREDC: параметр — относительное смещение (int16) */
          const v = nw ? (w[0] > 32767 ? w[0] - 65536 : w[0]) : -1;
          let n = -v;
          while (n-- > 0 && dcStack.length) { const sv = dcStack.pop(); Object.assign(st, sv.st); winOrg = sv.winOrg; winExt = sv.winExt; mapMode = sv.mapMode; ctx.restore(); }
          recompute();
          break;
        }
        case 0x012D: select(s(0)); break;
        case 0x012E: st.textAlign = s(0); break;
        case 0x01F0: { const ih = s(0); if (ih < handles.length) handles[ih] = null; break; }
        case 0x0209: st.textColor = sw(0); break;
        case 0x020B: winOrg = [s(1), s(0)]; recompute(); break;
        case 0x020C: winExt = [s(1), s(0)]; recompute(); break;
        case 0x020D: vpOrg = [s(1), s(0)]; recompute(); break;
        case 0x020E: vpExt = [s(1), s(0)]; recompute(); break;
        case 0x0214: st.curX = s(1); st.curY = s(0); if (G.inPath) ctx.moveTo(st.curX, st.curY); break;
        case 0x0213: {
          const x = s(1), y = s(0);
          if (G.inPath) ctx.lineTo(x, y);
          else {
            ctx.save();
            if (_penStroke(ctx, st, G.m)) { ctx.beginPath(); ctx.moveTo(st.curX, st.curY); ctx.lineTo(x, y); ctx.stroke(); ctx.setLineDash([]); }
            ctx.restore();
          }
          st.curX = x; st.curY = y;
          break;
        }
        case 0x0416: { /* INTERSECTCLIPRECT: [Bottom,Right,Top,Left] — клип в устройственных координатах */
          const l = s(3), tp = s(2), r = s(1), b = s(0);
          const m = G.m;
          const x1 = m[0] * l + m[4], y1 = m[3] * tp + m[5], x2 = m[0] * r + m[4], y2 = m[3] * b + m[5];
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.beginPath();
          ctx.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
          ctx.clip();
          recompute();
          break;
        }
        case 0x041B: { /* RECTANGLE: [Bottom,Right,Top,Left] */
          const l = s(3), tp = s(2), r = s(1), b = s(0);
          drawShape(() => ctx.rect(Math.min(l, r), Math.min(tp, b), Math.abs(r - l), Math.abs(b - tp)));
          break;
        }
        case 0x0418: { /* ELLIPSE */
          const l = s(3), tp = s(2), r = s(1), b = s(0);
          drawShape(() => ctx.ellipse((l + r) / 2, (tp + b) / 2, Math.abs(r - l) / 2 || 1, Math.abs(b - tp) / 2 || 1, 0, 0, Math.PI * 2));
          break;
        }
        case 0x061C: { /* ROUNDRECT: [cy,cx,Bottom,Right,Top,Left] */
          const cy = s(0), cx = s(1), b = s(2), r = s(3), tp = s(4), l = s(5);
          drawShape(() => {
            const rx = Math.min(Math.abs(cx) / 2, Math.abs(r - l) / 2), ry = Math.min(Math.abs(cy) / 2, Math.abs(b - tp) / 2);
            const L = Math.min(l, r), T = Math.min(tp, b), R = Math.max(l, r), B = Math.max(tp, b);
            if (ctx.roundRect) ctx.roundRect(L, T, R - L, B - T, [rx, ry]);
            else {
              ctx.moveTo(L + rx, T);
              ctx.lineTo(R - rx, T); ctx.quadraticCurveTo(R, T, R, T + ry);
              ctx.lineTo(R, B - ry); ctx.quadraticCurveTo(R, B, R - rx, B);
              ctx.lineTo(L + rx, B); ctx.quadraticCurveTo(L, B, L, B - ry);
              ctx.lineTo(L, T + ry); ctx.quadraticCurveTo(L, T, L + rx, T);
              ctx.closePath();
            }
          });
          break;
        }
        case 0x0324: { /* POLYGON: [cpt, y1,x1, y2,x2...] */
          const cnt = s(0);
          drawShape(() => {
            if (cnt < 1) return;
            ctx.moveTo(i16(p + 4), i16(p + 2));
            for (let i = 1; i < cnt; i++) ctx.lineTo(i16(p + 4 + i * 4), i16(p + 2 + i * 4));
            if (cnt > 2) ctx.closePath();
          });
          break;
        }
        case 0x0325: { /* POLYLINE */
          const cnt = s(0);
          ctx.save();
          if (_penStroke(ctx, st, G.m)) {
            ctx.beginPath();
            if (cnt > 0) {
              ctx.moveTo(i16(p + 4), i16(p + 2));
              for (let i = 1; i < cnt; i++) ctx.lineTo(i16(p + 4 + i * 4), i16(p + 2 + i * 4));
            }
            ctx.stroke(); ctx.setLineDash([]);
          }
          ctx.restore();
          break;
        }
        case 0x0538: { /* POLYPOLYGON */
          const n = s(0);
          const counts = [];
          for (let i = 0; i < n; i++) counts.push(s(1 + i));
          const p0 = p + 2 * (1 + n);
          let pp = p0;
          drawShape(() => {
            for (let ci = 0; ci < counts.length; ci++) {
              const cnt = counts[ci];
              if (cnt < 1) continue;
              ctx.moveTo(i16(pp + 4), i16(pp + 2));
              for (let j = 1; j < cnt; j++) ctx.lineTo(i16(pp + 4 + j * 4), i16(pp + 2 + j * 4));
              if (cnt > 2) ctx.closePath();
              pp += cnt * 4;
            }
          });
          break;
        }
        case 0x0817: case 0x081A: case 0x0830: { /* ARC / PIE / CHORD */
          const l = s(7), tp = s(6), r = s(5), b = s(4), xs = s(3), ys = s(2), xe = s(1), ye = s(0);
          const L = Math.min(l, r), R = Math.max(l, r), T = Math.min(tp, b), B = Math.max(tp, b);
          const cx = (L + R) / 2, cy = (T + B) / 2, rx = (R - L) / 2 || 1, ry = (B - T) / 2 || 1;
          let a0 = Math.atan2((ys - cy) / ry, (xs - cx) / rx);
          let a1 = Math.atan2((ye - cy) / ry, (xe - cx) / rx);
          if (a1 < a0) { const tt = a0; a0 = a1; a1 = tt; }
          drawShape(() => {
            ctx.moveTo(cx + rx * Math.cos(a0), cy + ry * Math.sin(a0));
            ctx.ellipse(cx, cy, rx, ry, 0, a0, a1, false);
            if (fn === 0x081A) ctx.lineTo(cx, cy);
            ctx.closePath();
          });
          break;
        }
        case 0x02FA: { /* CREATEPENINDIRECT: [style(1w), width(1w), ?(1w), color(2w)] — слот неявный */
          allocSlot({ pen: { style: s(0) & 0xFF, w: Math.abs(s(1)), color: sw(3), endcap: 0, join: 0 } });
          break;
        }
        case 0x02FC: { /* CREATEBRUSHINDIRECT: [style(1w), color(2w), hatch(1w)] — слот неявный */
          allocSlot({ brush: { style: s(0), color: sw(1), hatch: s(3) } });
          break;
        }
        case 0x02FB: allocSlot({ font: null }); break; /* CREATEFONTINDIRECT: занимает слот */
        case 0x00F7: case 0x00F8: case 0x01F9: case 0x02FD: case 0x06FF: allocSlot({}); break;
        case 0x001E: dcStack.push({ st: JSON.parse(JSON.stringify(st)), mapMode: mapMode, winOrg: winOrg.slice(), winExt: winExt.slice() }); ctx.save(); break;
        case 0x0521: { /* TEXTOUT: [count, y, x, байты] */
          const cnt = s(0), y = s(1), x = s(2);
          try {
            const str = new TextDecoder('windows-1251').decode(new Uint8Array(u8.buffer, u8.byteOffset + p + 6, Math.min(cnt, nw * 2 - 6)));
            if (str) {
              ctx.save();
              ctx.fillStyle = _rgb(st.textColor);
              ctx.font = '400 18px Arial, sans-serif';
              ctx.fillText(str, x, y);
              ctx.restore();
            }
          } catch (e) {}
          break;
        }
        case 0x0A32: { /* EXTTEXTOUT: [y, x, count, options(2w), (rect 4w), байты] */
          const y = s(0), x = s(1), cnt = s(2), opt = sw(3);
          const skip = (opt & 6) ? 8 : 0;
          try {
            const str = new TextDecoder('windows-1251').decode(new Uint8Array(u8.buffer, u8.byteOffset + p + 6 + skip * 2, Math.min(cnt, nw * 2 - 6 - skip * 2)));
            if (str) {
              ctx.save();
              ctx.fillStyle = _rgb(st.textColor);
              ctx.font = '400 18px Arial, sans-serif';
              ctx.fillText(str, x, y);
              ctx.restore();
            }
          } catch (e) {}
          break;
        }
        case 0x0F43: { /* STRETCHDIB: [dstH,dstW,dstY,dstX, srcH,srcW,srcY,srcX, DIB...] */
          const hD = s(0), wD = s(1), yD = s(2), xD = s(3);
          const hS = s(4), wS = s(5), yS = s(6), xS = s(7);
          const bmiOff = off + 6 + 16;
          const img = _decodeDib(dv, bmiOff, 0);
          if (img && wD && hD) { ctx.save(); ctx.drawImage(img, xS, yS, wS || img.width, hS || img.height, xD, yD, wD, hD); ctx.restore(); }
          break;
        }
        case 0x0B41: { /* DIBSTRETCHBLT: [rop(2w), srcH,srcW,srcY,srcX, dstH,dstW,dstY,dstX, DIB...] */
          const hD = s(2), wD = s(3), yD = s(4), xD = s(5);
          const hS = s(6), wS = s(7), yS = s(8), xS = s(9);
          const bmiOff = off + 6 + 28;
          const img = _decodeDib(dv, bmiOff, 0);
          if (img && wD && hD) { ctx.save(); ctx.drawImage(img, xS, yS, wS || img.width, hS || img.height, xD, yD, wD, hD); ctx.restore(); }
          break;
        }
        case 0x0940: { /* DIBBITBLT: [rop(2w), srcY,srcX?, dstH,dstW,dstY,dstX, DIB...] */
          if (nw < 10) break;
          const hD = s(1), wD = s(2), yD = s(3), xD = s(4);
          const bmiOff = off + 6 + 12;
          const img = _decodeDib(dv, bmiOff, 0);
          if (img && wD && hD) { ctx.save(); ctx.drawImage(img, 0, 0, wD, hD, xD, yD, wD, hD); ctx.restore(); }
          break;
        }
        default: break;
      }
    } catch (e) { /* не падаем */ }
    off += words * 2;
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
  return blob ? { blob: blob, w: canvas.width, h: canvas.height } : null;
}

/* ---------- публичная точка входа: u8 метафайла -> PNG blob ---------- */
async function rasterizeMetafile(u8, kind) {
  try {
    return kind === 'wmf' ? await _renderWmf(u8) : await _renderEmf(u8);
  } catch (e) {
    console.error('metafile', e);
    return null;
  }
}
