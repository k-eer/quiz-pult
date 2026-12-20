/* ============================================================
   Квиз-пульт — экран проектора (второе окно, полноэкранный режим)
   ============================================================ */
if (IS_DISPLAY) (function () {
  'use strict';

  document.title = 'Экран квиза';

  let st = null;            // последнее состояние от пульта
  let connectedOnce = false;
  let lastPultHb = 0;
  let lastSlideId = null;

  const imgEl = $('#slideimg');
  const hostEl = $('#slidehost');
  const phEl = $('#placeholder');
  const pillEl = $('#timerpill');
  const digEl = $('#tdigits');
  const tpfillEl = $('#tpfill');
  const numEl = $('#slidenum');
  const progEl = $('#slideProgress');
  const progFillEl = $('#spDispFill');
  const disEl = $('#disconn');
  const boEl = $('#blackout');
  const sbEl = $('#scoreboard');
  const sbBgEl = $('#sbBg');
  const sbTableEl = $('#sbTable');
  const bgmEl = $('#bgMedia');
  const bgmImg = $('#bgMediaImg');
  const bgmVid = $('#bgMediaVid');

  /* таблица команд: автоподгон под экран — шрифт и отступы уменьшаются,
     пока всё не влезет (много команд), плюс ручной множитель с пульта.
     Рамки ячеек не масштабируются со шрифтом, поэтому подгон сходится
     за пару итераций замера. */
  function fitScoreTable() {
    if (!(st && st.score && st.score.show)) return;
    const manual = clamp((Number(st.score.scale) || 100), 40, 200) / 100;
    sbTableEl.style.setProperty('--sbs', String(manual));
    const tbl = sbTableEl.querySelector('table');
    if (!tbl) return;
    const cs = getComputedStyle(sbTableEl);
    const availW = sbTableEl.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    const availH = sbTableEl.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
    for (let k = 0; k < 3; k++) {
      const w = tbl.offsetWidth, h = tbl.offsetHeight;
      if (w <= 0 || h <= 0 || (w <= availW && h <= availH)) break;
      const cur = parseFloat(sbTableEl.style.getPropertyValue('--sbs')) || manual;
      const s = Math.max(0.25, cur * Math.min(availW / w, availH / h));
      sbTableEl.style.setProperty('--sbs', String(s));
      if (Math.abs(s - cur) < 0.004) break;
    }
  }
  window.addEventListener('resize', () => {
    if (st && st.score && st.score.show) requestAnimationFrame(fitScoreTable);
  });

  /* ---------- картинки слайдов ---------- */
  const urlCache = new Map();   // id -> objectURL
  const urlOrder = [];
  const pending = new Map();    // id -> resolve
  let imgToken = 0;

  /* медиа и payload для PPTX-слайдов */
  const dispMedia = createMediaResolver();
  let slideHandle = null;

  /* ---------- пре-монтаж: готовим следующий слайд заранее ----------
     Тяжёлые pptx-слайды (~150 фигур) собираются вхолостую заранее:
     payload читается из IndexedDB, DOM строится, картинки грузятся
     и декодируются. Переключение происходит мгновенно, без фриза. */
  const preMounts = new Map();   // id -> dom
  const PREMOUNT_MAX = 2;
  let premountT = 0;

  function schedulePremount() {
    clearTimeout(premountT);
    premountT = setTimeout(premountNext, 400);
  }

  function premountNext() {
    const id = st && st.nextId;
    if (!id || preMounts.has(id)) return;
    if (preMounts.size >= PREMOUNT_MAX) {
      const first = preMounts.keys().next().value;
      preMounts.delete(first);
    }
    slidePayload(id).then(pl => {
      if (!pl) return;
      if (st && id === st.slideId) return; /* уже показан — не нужен */
      try { preMounts.set(id, premountSlide(pl, dispMedia)); } catch (e) {}
    });
  }

  function takePremount(id) {
    const dom = preMounts.get(id);
    if (dom) preMounts.delete(id);
    return dom || null;
  }

  async function slideURL(id) {
    if (urlCache.has(id)) return urlCache.get(id);
    let b = null;
    try { b = await idbGet('slides', id); } catch (e) {}
    if (b) return cacheURL(id, b);
    // фолбэк: просим картинку у пульта
    return new Promise(res => {
      pending.set(id, res);
      sendBus({ type: 'needImage', id: id });
      setTimeout(() => {
        if (pending.has(id)) { pending.delete(id); res(null); }
      }, 4000);
    });
  }

  async function slidePayload(id) {
    /* кэшируется внутри getSlidePayload (pptx.js) — при возврате на слайд
       повторного разбора JSON и idb-чтения не будет */
    return getSlidePayload(id);
  }

  function cacheURL(id, blob) {
    const u = URL.createObjectURL(blob);
    urlCache.set(id, u);
    urlOrder.push(id);
    while (urlOrder.length > 30) {
      const old = urlOrder.shift();
      const ou = urlCache.get(old);
      if (ou) { try { URL.revokeObjectURL(ou); } catch (e) {} }
      urlCache.delete(old);
    }
    return u;
  }

  function showImgSlide(url, tok) {
    if (slideHandle) { slideHandle.destroy(); slideHandle = null; }
    if (!url) {
      imgEl.classList.remove('shown');
      imgEl.removeAttribute('src');
      phEl.hidden = false;
      return;
    }
    phEl.hidden = true;
    imgEl.classList.remove('shown');
    imgEl.onload = () => {
      if (tok != null && tok !== imgToken) return;
      requestAnimationFrame(() => imgEl.classList.add('shown'));
    };
    imgEl.src = url;
  }

  /* ---------- приём сообщений ---------- */
  let _cbSeq = -1;   /* версия своего звука зумера — перезагружаем при обновлении файла */

  function ensureCustomBuzzSync() {
    if (st && st.buzzKind === 'custom') {
      const seq = Number(st.buzzSeq) || 0;
      if (seq !== _cbSeq) { _cbSeq = seq; forgetCustomBuzz(); }
      ensureCustomBuzz();
    }
  }

  onBus(m => {
    if (m.type === 'state') {
      st = m.st;
      connectedOnce = true;
      lastPultHb = Date.now();
      ensureCustomBuzzSync();
      renderState();
    } else if (m.type === 'qbuzz') {
      /* зумер после песни вопроса: вопрос прозвучал — сигнал звучит здесь
         (вид и громкость прислал пульт); музыку плейлиста пульт включит
         после зумера, режимы сигналов он уже учёл при отправке */
      playBuzzer(m.kind, m.vol);
    } else if (m.type === 'anim' && m.id != null && m.step != null) {
      /* лёгкое продвижение шага анимации без полной перерисовки */
      if (st && m.id === st.slideId) {
        st.animStep = m.step;
        if (slideHandle && m.step !== slideHandle.curReveal) {
          slideHandle.reveal(clampAnim(), slideHandle.curReveal);
        }
      }
    } else if (m.type === 'image' && m.id && m.buf) {
      const res = pending.get(m.id);
      if (res) {
        pending.delete(m.id);
        res(cacheURL(m.id, new Blob([m.buf])));
      }
    } else if (m.type === 'payload' && m.id && m.buf) {
      const res = _pendingPayload.get(m.id);
      if (res) {
        _pendingPayload.delete(m.id);
        res(new Blob([m.buf], { type: 'application/json' }));
      }
    } else if (m.type === 'media' && m.id === 'buzz-custom' && m.buf) {
      /* свой звук зумера прислал пульт */
      applyCustomBuzzBlob(new Blob([m.buf]));
    } else if (m.type === 'media' && m.id === 'score-bg' && m.buf) {
      /* фон таблицы очков прислал пульт */
      applyScoreBg((st && st.score && st.score.bgSeq) || 0, new Blob([m.buf]));
    } else if (m.type === 'media' && m.id === 'bg-media' && m.buf) {
      /* фон проектора (картинка/видео) прислал пульт */
      applyBgMedia((st && st.bgMediaSeq) || 0, new Blob([m.buf], { type: m.mime || '' }));
    } else if (m.type === 'media' && m.id && m.buf) {
      dispMedia.resolveBus(m.id, new Blob([m.buf]));
    } else if (m.type === 'hb') {
      lastPultHb = Date.now();
    }
  });

  let pillPos = 'tr';

  /* ---------- таблица команд и очков на проекторе ----------
     Показывается поверх выбранного на пульте фона: текущий слайд
     (затемняется), чёрный экран или своя картинка (файл лежит в
     IndexedDB «media» под ключом score-bg; при нужде запрашивается
     у пульта по шине тем же механизмом, что и медиа pptx). */
  let _sbBgUrl = null;
  let _sbBgSeq = -1;

  function applyScoreBg(seq, blob) {
    if (st && st.score && st.score.bgSeq) seq = st.score.bgSeq; /* берём самую свежую версию */
    if (_sbBgUrl) { try { URL.revokeObjectURL(_sbBgUrl); } catch (e) {} }
    _sbBgUrl = URL.createObjectURL(blob);
    _sbBgSeq = seq;
    if (st && st.score && st.score.show && st.score.bg === 'custom') {
      sbBgEl.style.backgroundImage = 'url("' + _sbBgUrl + '")';
    }
  }

  async function ensureScoreBg(seq) {
    let b = null;
    try { b = await idbGet('media', 'score-bg'); } catch (e) {}
    if (!b) {
      sendBus({ type: 'needMedia', id: 'score-bg' });
      return;
    }
    applyScoreBg(seq, b);
  }

  /* ---------- фон проектора: картинка или видео на весь экран ----------
     Показывается, пока ведущий готовит слайды на пульте: экран не меняется
     при переключении слайдов. Файл лежит в IndexedDB «media» под ключом
     bg-media; при нужде запрашивается у пульта тем же механизмом, что и
     фон таблицы. */
  let _bgmUrl = null;
  let _bgmSeq = -1;
  let _bgmVideo = false;

  function applyBgMedia(seq, blob) {
    if (st && st.bgMediaSeq) seq = st.bgMediaSeq; /* берём самую свежую версию */
    if (_bgmUrl) { try { URL.revokeObjectURL(_bgmUrl); } catch (e) {} }
    _bgmUrl = URL.createObjectURL(blob);
    _bgmSeq = seq;
    if (/^image\//.test(blob.type || '')) {
      try { bgmVid.pause(); } catch (e) {}
      bgmVid.removeAttribute('src');
      bgmVid.hidden = true;
      _bgmVideo = false;
      bgmImg.hidden = false;
      bgmImg.src = _bgmUrl;
    } else {
      bgmImg.removeAttribute('src');
      bgmImg.hidden = true;
      _bgmVideo = true;
      bgmVid.hidden = false;
      bgmVid.loop = true;
      bgmVid.muted = true;
      bgmVid.src = _bgmUrl;
      bgmVid.play().catch(function () {});
    }
  }

  async function ensureBgMedia(seq) {
    let b = null;
    try { b = await idbGet('media', 'bg-media'); } catch (e) {}
    if (!b) {
      sendBus({ type: 'needMedia', id: 'bg-media' });
      return;
    }
    applyBgMedia(seq, b);
  }

  function sbTotal(sc, t) {
    let sum = 0;
    (sc.rounds || []).forEach(r => {
      const v = sc.points && sc.points[t.id] && sc.points[t.id][r.id];
      if (isFinite(v)) sum += v;
    });
    return sum;
  }

  /* очки последнего раунда — при равном итоге место решает он:
     у кого больше в последнем раунде, тот и выше */
  function sbLast(sc, t) {
    const rs = sc.rounds || [];
    if (!rs.length) return 0;
    const v = sc.points && sc.points[t.id] && sc.points[t.id][rs[rs.length - 1].id];
    return isFinite(v) ? v : 0;
  }

  function buildScoreTable(sc) {
    const teams = sc.teams || [];
    const rounds = sc.rounds || [];
    const pts = sc.points || {};
    /* на экране команды идут по убыванию итога — лидер на первом месте;
       при равных итогах выше та, у которой больше очков в последнем
       раунде; при полном равенстве места общие (1, 1, 3) */
    const ordered = teams.slice().sort((a, b) =>
      sbTotal(sc, b) - sbTotal(sc, a) || sbLast(sc, b) - sbLast(sc, a));
    const places = [];
    let prevTot = null, prevLast = null, prevPlace = 0;
    ordered.forEach((t, i) => {
      const tot = sbTotal(sc, t);
      const last = sbLast(sc, t);
      if (tot !== prevTot || last !== prevLast) { prevPlace = i + 1; prevTot = tot; prevLast = last; }
      places.push(prevPlace);
    });
    let max = -Infinity;
    teams.forEach(t => { max = Math.max(max, sbTotal(sc, t)); });
    let h = '<table><thead><tr><th class="sb-place-h">#</th><th class="sb-corner">Команда</th>';
    rounds.forEach(r => { h += '<th>' + esc(r.name) + '</th>'; });
    h += '<th class="sb-total-h">Итог</th></tr></thead><tbody>';
    if (ordered.length) {
      ordered.forEach((t, oi) => {
        const total = sbTotal(sc, t);
        const place = places[oi];
        h += '<tr' + (max > 0 && total === max ? ' class="sb-lead"' : '') + '>' +
          '<td class="sb-place' + (place <= 3 ? ' p' + place : '') + '"><span>' + place + '</span></td>' +
          '<td class="sb-team">' + esc(t.name || ('Команда ' + (teams.indexOf(t) + 1))) + '</td>';
        rounds.forEach(r => {
          const v = pts[t.id] && pts[t.id][r.id];
          h += '<td class="sb-pts' + (isFinite(v) ? '' : ' empty') + '">' + (isFinite(v) ? v : '—') + '</td>';
        });
        h += '<td class="sb-total">' + total + '</td></tr>';
      });
    } else {
      h += '<tr><td class="sb-place"></td><td class="sb-team">Команды не добавлены</td>' +
        rounds.map(() => '<td class="sb-pts empty">—</td>').join('') +
        '<td class="sb-total">0</td></tr>';
    }
    h += '</tbody></table>';
    sbTableEl.innerHTML = h;
  }

  function renderScoreboard() {
    const sc = st && st.score;
    const on = !!(sc && sc.show);
    sbEl.classList.toggle('on', on);
    if (!on) return;
    const bg = sc.bg === 'black' || sc.bg === 'custom' ? sc.bg : 'slide';
    if (sbEl.dataset.bg !== bg) sbEl.dataset.bg = bg;
    if (bg === 'custom') {
      const seq = sc.bgSeq || 0;
      if (_sbBgSeq === seq && _sbBgUrl) {
        sbBgEl.style.backgroundImage = 'url("' + _sbBgUrl + '")';
      } else {
        sbBgEl.style.backgroundImage = '';
        ensureScoreBg(seq);
      }
    } else {
      sbBgEl.style.backgroundImage = '';
    }
    buildScoreTable(sc);
    requestAnimationFrame(fitScoreTable); /* после отрисовки — ужимаем под экран */
  }

  function applyPillPos(pos) {
    if (pos === pillPos) return;
    pillEl.classList.remove('pos-' + pillPos);
    pillEl.classList.add('pos-' + pos);
    pillPos = pos;
  }

  function renderState() {
    if (!st) return;
    document.body.classList.toggle('blackout', !!st.blackout);
    boEl.hidden = !st.blackout;

    /* фон проектора: картинка/видео поверх всего — пока на пульте готовят слайды */
    const bgmOn = !!st.bgMediaOn;
    bgmEl.hidden = !bgmOn;
    if (bgmOn) {
      const seq = Number(st.bgMediaSeq) || 0;
      if (seq !== _bgmSeq || !_bgmUrl) ensureBgMedia(seq);
      else if (_bgmVideo && bgmVid.paused) bgmVid.play().catch(function () {});
    } else if (_bgmVideo && !bgmVid.paused) {
      bgmVid.pause();
    }

    /* позиция, размер и точный сдвиг таймера */
    applyPillPos(st.timerPos || 'tr');
    pillEl.style.setProperty('--ts', String((st.timerSize || 100) / 100));
    pillEl.style.setProperty('--ox', (st.timerOx || 0) + 'vw');
    pillEl.style.setProperty('--oy', (st.timerOy || 0) + 'vh');

    /* прогресс-бар презентации */
    progEl.classList.toggle('on', st.showProgress !== false && st.n > 0);
    if (st.n > 0) progFillEl.style.width = (((st.slide + 1) / st.n) * 100).toFixed(2) + '%';

    const hasSlides = st.n > 0 && st.slideId;
    const isDom = st.kind === 'dom';
    if (hasSlides && st.slideId !== lastSlideId) {
      lastSlideId = st.slideId;
      const tok = ++imgToken;
      if (isDom) {
        imgEl.classList.remove('shown');
        imgEl.removeAttribute('src');
        imgEl.hidden = true;
        hostEl.hidden = false;
        phEl.hidden = true;
        const pre = takePremount(st.slideId);
        slidePayload(st.slideId).then(pl => {
          if (tok !== imgToken || !pl) return;
          if (slideHandle) slideHandle.detach();
          const rv = clamp(st.animStep || 0, 0, (pl.steps || []).length);
          slideHandle = mountDomSlide(pl, hostEl,
            { media: dispMedia, reveal: rv },
            pre && pre.payload === pl ? pre : null);
        });
      } else {
        hostEl.hidden = true;
        if (slideHandle) { slideHandle.destroy(); slideHandle = null; }
        imgEl.hidden = false;
        slideURL(st.slideId).then(u => {
          if (u && lastSlideId === st.slideId) showImgSlide(u, tok);
        });
      }
    } else if (!hasSlides) {
      lastSlideId = null;
      hostEl.hidden = true;
      if (slideHandle) { slideHandle.destroy(); slideHandle = null; }
      imgEl.hidden = false;
      showImgSlide(null);
    } else if (isDom && slideHandle && st.animStep !== slideHandle.curReveal) {
      /* сравнение с фактическим шагом слайда (curReveal), а не с «последним
         принятым»: авто-шаги продвигаются и локально — без двойного проигрывания */
      slideHandle.reveal(clampAnim(), slideHandle.curReveal);
    }

    numEl.textContent = st.n > 0 ? (st.slide + 1) + ' / ' + st.n : '';
    renderTimer();
    renderScoreboard();
    schedulePremount();
  }

  function clampAnim() {
    const total = slideHandle && slideHandle.payload && slideHandle.payload.steps
      ? slideHandle.payload.steps.length : 0;
    return clamp(st.animStep || 0, 0, total);
  }

  function curRemainMs() {
    if (!st || !st.timer) return -1;
    const t = st.timer;
    if (t.durSec <= 0) return -1;
    if (t.running) return Math.max(0, (t.endAt || 0) - Date.now());
    return t.remainMs;
  }

  function renderTimer() {
    const rem = curRemainMs();
    sndUpdate(rem);
    const show = st && st.showTimer !== false && rem >= 0;
    pillEl.classList.toggle('on', !!show);
    if (!show) return;
    digEl.textContent = fmtTime(rem);
    pillEl.classList.toggle('warn', rem > 0 && rem <= 10000);
    pillEl.classList.toggle('zero', rem <= 0);
    /* полоса остатка времени внутри таймера */
    const frac = st.timer.durSec > 0 ? clamp(rem / (st.timer.durSec * 1000), 0, 1) : 1;
    tpfillEl.style.width = (frac * 100).toFixed(2) + '%';
  }

  /* ---------- звуковые сигналы на проекторе: отсчёт последних секунд и зуммер ---------- */
  const snd = { id: '', sec: null, buzzed: false, sawRun: false };
  function sndUpdate(rem) {
    const t = st && st.timer;
    if (!t || t.durSec <= 0 || rem < 0 || (st.sndWhere || 'both') === 'pult') {
      snd.id = ''; snd.sec = null; snd.buzzed = false; snd.sawRun = false;
      return;
    }
    if (t.running) {
      const id = (st.slideId || '') + '|' + t.durSec + '|' + t.endAt;
      if (id !== snd.id) { /* новый отсчёт (слайд/сброс/пауза-старт) */
        snd.id = id;
        snd.sec = null;
        snd.buzzed = false;
        snd.sawRun = true;
      }
      const secLeft = Math.ceil(rem / 1000);
      if (snd.sec == null) {
        snd.sec = secLeft;                 /* первое наблюдение — без звука */
        if (rem <= 0) snd.buzzed = true;   /* подключились к уже истёкшему — не зуммерим */
        return;
      }
      if (secLeft !== snd.sec) {
        snd.sec = secLeft;
        if (st.tickSec > 0 && secLeft >= 1 && secLeft <= st.tickSec) playTick(secLeft, st.buzzVol);
      }
      if (rem <= 0 && !snd.buzzed) {
        snd.buzzed = true;
        if (st.buzzOn !== false) playBuzzer(st.buzzKind, st.buzzVol);
      }
    } else if (rem <= 0 && snd.sawRun && !snd.buzzed) {
      /* состояние «время вышло» пришло раньше локального зуммера — зуммерим сейчас */
      snd.buzzed = true;
      if (st.buzzOn !== false) playBuzzer(st.buzzKind, st.buzzVol);
    }
  }

  /* ---------- тики и связь ---------- */
  setInterval(renderTimer, 100);

  setInterval(() => {
    sendBus({ type: 'hb', vw: window.innerWidth, vh: window.innerHeight }); /* пульт узнаёт размер экрана — размер таймера на пульте как здесь */
    const off = connectedOnce && Date.now() - lastPultHb > 3500;
    disEl.classList.toggle('on', off);
  }, 1000);

  // клик по экрану тоже переключает на весь экран (удобно на проекторе)
  document.addEventListener('click', () => {
    if (document.fullscreenEnabled && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  });
  /* первое касание «разрешает» звук в этом окне — свой mp3 зумера заведётся */
  document.addEventListener('pointerdown', ensureCustomBuzzSync);

  /* ---------- запуск ---------- */
  sendBus({ type: 'hello' });
  phEl.hidden = false;
  // автотест отображения без пульта: ?display&autotest=display[&teams=N]
  const qp = new URLSearchParams(location.search);
  if (qp.has('autotest')) {
    const teamN = clamp(parseInt(qp.get('teams'), 10) || 3, 1, 40);
    const teams = [];
    for (let i = 1; i <= teamN; i++) teams.push({ id: 't' + i, name: 'Команда ' + i });
    const rounds = [{ id: 'r1', name: 'Раунд 1' }, { id: 'r2', name: 'Раунд 2' }];
    const points = {};
    /* итоги равны у всех — места распределяет последний раунд
       (проверка тайбрейка в автотесте) */
    teams.forEach((t, i) => { points[t.id] = { r1: (i + 1) * 3, r2: (teamN - 1 - i) * 3 }; });
    st = {
      slide: 2, n: 12,
      slideId: null,
      kind: 'img',
      animStep: 0,
      timer: { durSec: 60, remainMs: 42000, running: false, endAt: 0 },
      blackout: false, showTimer: true, revealSeq: 1,
      timerPos: 'tr', timerSize: 100, showProgress: true,
      timerOx: 0, timerOy: 0, buzzSeq: 0,
      score: {
        teams: teams,
        rounds: rounds,
        points: points,
        show: true, bg: 'slide', bgSeq: 0, scale: 100
      }
    };
    renderState();
    pillEl.classList.add('on');
    digEl.textContent = fmtTime(42000);
    requestAnimationFrame(fitScoreTable);
  }
})();
