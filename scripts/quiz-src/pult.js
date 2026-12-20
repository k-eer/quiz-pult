/* ============================================================
   Квиз-пульт — пульт ведущего (окно управления)
   ============================================================ */
if (!IS_DISPLAY) (function () {
  'use strict';

  /* ---------- иконки (SVG, без эмодзи) ---------- */
  const ICONS = {
    play: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
    prev: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M6 6h2v12H6zm3.5 6 8.5 6V6z"/></svg>',
    next: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/></svg>'
  };

  /* ---------- состояние ---------- */
  const LS_KEY = 'quiz-pult-state-v1';
  const DEF_SETTINGS = { defaultSec: 60, autoStart: true, buzzer: true, showTimer: true, volume: 0.8,
    timerPos: 'tr', timerSize: 100, showProgress: true,
    autoNext: true, tickSec: 10, musicByTimer: true, soundWhere: 'both',
    buzzKind: 'alarm', buzzVol: 0.8, buzzSeq: 0,
    musicQ: false, fadeSec: 1.5, bgmOn: false, bgmVol: 0.3, timerOx: 0, timerOy: 0, slidesVH: 52,
    bgMediaOn: false, bgMediaSeq: 0, bgMediaName: '' };

  /* команды и очки: названия команд, очки за раунды; таблица выводится
     на проектор поверх выбранного заранее фона (слайд / чёрный / картинка).
     scale — ручной множитель размера таблицы (подгон под экран — автоматически);
     autoSlides — номера слайдов (1..N), на которых таблица включается сама */
  function freshScore() {
    return { teams: [], rounds: [], points: {}, show: false, bg: 'slide', bgSeq: 0, scale: 100, autoSlides: [] };
  }

  let S = {
    settings: Object.assign({}, DEF_SETTINGS),
    slides: [],            // {id, name, timerSec, musicId, musicSec?, qmusicId?, kind?: 'dom', steps?: N}
    current: 0,
    music: [],             // плейлист: {id, name}
    musicIdx: 0,
    qmusic: [],            // музыка вопросов: отдельный от плейлиста список {id, name}
    bgm: [],               // фоновая музыка: {id, name}
    bgmIdx: 0,
    timer: { durSec: 0, remainMs: 0, running: false, endAt: 0 },
    blackout: false,
    revealSeq: 0,
    animStep: 0,
    score: freshScore()
  };

  function load() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return;
      const p = JSON.parse(raw);
      if (p && typeof p === 'object') {
        S.settings = Object.assign({}, DEF_SETTINGS, p.settings || {});
        S.slides = Array.isArray(p.slides) ? p.slides.filter(x => x && x.id) : [];
        S.music = Array.isArray(p.music) ? p.music.filter(x => x && x.id) : [];
        S.qmusic = Array.isArray(p.qmusic) ? p.qmusic.filter(x => x && x.id) : [];
        S.bgm = Array.isArray(p.bgm) ? p.bgm.filter(x => x && x.id) : [];
        S.current = clamp(Number(p.current) || 0, 0, Math.max(0, S.slides.length - 1));
        S.musicIdx = clamp(Number(p.musicIdx) || 0, 0, Math.max(0, S.music.length - 1));
        S.bgmIdx = clamp(Number(p.bgmIdx) || 0, 0, Math.max(0, S.bgm.length - 1));
        S.blackout = !!p.blackout;
        S.revealSeq = Number(p.revealSeq) || 0;
        S.animStep = Math.max(0, Number(p.animStep) || 0);
        const sc = p.score;
        if (sc && typeof sc === 'object') {
          const pts = {};
          Object.keys(sc.points || {}).forEach(tid => {
            const r = sc.points[tid];
            if (r && typeof r === 'object') {
              const m = {};
              Object.keys(r).forEach(rid => {
                const v = Number(r[rid]);
                if (isFinite(v)) m[rid] = v;
              });
              pts[tid] = m;
            }
          });
          S.score = {
            teams: Array.isArray(sc.teams) ? sc.teams.filter(t => t && t.id).map(t => ({ id: t.id, name: String(t.name || '') })) : [],
            rounds: Array.isArray(sc.rounds) ? sc.rounds.filter(r => r && r.id).map(r => ({ id: r.id, name: String(r.name || '') })) : [],
            points: pts,
            show: !!sc.show,
            bg: ['slide', 'black', 'custom'].indexOf(sc.bg) !== -1 ? sc.bg : 'slide',
            bgSeq: Number(sc.bgSeq) || 0,
            scale: clamp(Number(sc.scale) || 100, 40, 200),
            autoSlides: Array.isArray(sc.autoSlides) ? sc.autoSlides.map(Number).filter(n => isFinite(n) && n >= 1 && n <= 9999) : []
          };
        }
        const t = p.timer || {};
        S.timer = {
          durSec: Math.max(0, Number(t.durSec) || 0),
          remainMs: Math.max(0, Number(t.remainMs) || 0),
          running: !!t.running,
          endAt: Number(t.endAt) || 0
        };
        if (S.timer.running && S.timer.endAt <= Date.now()) {
          S.timer.running = false;
          S.timer.remainMs = 0; // не зумерим при загрузке
        }
      }
    } catch (e) { console.error(e); }
  }

  let _saveT = null;
  function save() {
    clearTimeout(_saveT);
    _saveT = setTimeout(() => {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify({
          settings: S.settings, slides: S.slides, current: S.current,
          music: S.music, musicIdx: S.musicIdx,
          qmusic: S.qmusic, bgm: S.bgm, bgmIdx: S.bgmIdx,
          timer: S.timer,
          blackout: S.blackout, revealSeq: S.revealSeq, animStep: S.animStep,
          score: S.score
        }));
      } catch (e) {}
    }, 150);
  }

  /* ---------- трансляция состояния экрану ---------- */
  function broadcastState() {
    const cur = S.slides[S.current] || null;
    const nxt = S.slides[S.current + 1] || null;
    sendBus({
      type: 'state',
      st: {
        slide: S.slides.length ? S.current : -1,
        n: S.slides.length,
        slideId: cur ? cur.id : null,
        nextId: nxt ? nxt.id : null,
        kind: cur && cur.kind === 'dom' ? 'dom' : 'img',
        animStep: S.animStep,
        timer: S.timer,
        blackout: S.blackout,
        showTimer: S.settings.showTimer,
        timerPos: S.settings.timerPos,
        timerSize: S.settings.timerSize,
        showProgress: S.settings.showProgress,
        tickSec: S.settings.tickSec || 0,
        buzzOn: !!S.settings.buzzer,
        buzzKind: BUZZ_KINDS.indexOf(S.settings.buzzKind) !== -1 ? S.settings.buzzKind : 'alarm',
        buzzVol: S.settings.buzzVol != null && isFinite(S.settings.buzzVol) ? clamp(S.settings.buzzVol, 0, 1) : 0.8,
        buzzSeq: Number(S.settings.buzzSeq) || 0,
        sndWhere: S.settings.soundWhere || 'both',
        revealSeq: S.revealSeq,
        timerOx: clamp(Math.round(Number(S.settings.timerOx) || 0), -20, 20),
        timerOy: clamp(Math.round(Number(S.settings.timerOy) || 0), -20, 20),
        bgMediaOn: !!S.settings.bgMediaOn,
        bgMediaSeq: Number(S.settings.bgMediaSeq) || 0,
        score: S.score
      }
    });
  }

  /* лёгкое сообщение о смене шага анимации: экран продвигает слайд
     без перерисовки всего состояния (оптимизация плавности) */
  function sendAnim() {
    const cur = S.slides[S.current];
    if (cur) sendBus({ type: 'anim', id: cur.id, step: S.animStep });
  }

  /* ---------- таймер ---------- */
  function slideSec(i) {
    const sl = S.slides[i];
    if (!sl) return S.settings.defaultSec;
    return sl.timerSec != null ? sl.timerSec : S.settings.defaultSec;
  }

  function startTimerFor(idx) {
    _seenSec = null; // новый отсчёт — первый «тик» не звучит сразу
    const sec = slideSec(idx);
    if (sec <= 0) {
      S.timer = { durSec: 0, remainMs: 0, running: false, endAt: 0 };
    } else if (S.settings.autoStart) {
      S.timer = { durSec: sec, remainMs: sec * 1000, running: true, endAt: Date.now() + sec * 1000 };
    } else {
      S.timer = { durSec: sec, remainMs: sec * 1000, running: false, endAt: 0 };
    }
  }

  function goto(i, revealAll) {
    if (!S.slides.length) return;
    const idx = clamp(i, 0, S.slides.length - 1);
    S.current = idx;
    _musFree = false;   /* «свободная» музыка не переходит на новый слайд */
    _qDoneId = null;    /* новый слайд — своя музыка вопроса */
    cancelQBuzz();      /* и свой зумер: отложенный старт плейлиста неактуален */
    applyAutoScore();    /* слайд авто-показа таблицы очков — сама включается/гаснет */
    startTimerFor(idx);
    applySlideMusic(idx);
    const cur = S.slides[idx];
    S.animStep = revealAll && cur && cur.steps ? cur.steps : 0;
    S.revealSeq++;
    _lastCurId = S.slides[idx].id;
    save();
    broadcastState();
    renderStage();
    renderSlides();
    renderScoreLight();
  }

  /* «Далее»/«Назад»: сначала шаги анимации PPTX, потом смена слайда */
  function curSteps() {
    const cur = S.slides[S.current];
    return cur && cur.kind === 'dom' && cur.steps ? cur.steps : 0;
  }

  function nextOrStep() {
    if (S.animStep < curSteps()) {
      S.animStep++;
      S.revealSeq++;
      sendAnim();
      renderStage();
      return;
    }
    goto(S.current + 1);
  }

  function prevOrStep() {
    if (S.animStep > 0) {
      S.animStep--;
      S.revealSeq++;
      sendAnim();
      renderStage();
      return;
    }
    goto(S.current - 1, true);
  }

  let _seenSec = null;

  /* Старт без таймера: на слайде без времени кнопка активна и запускает
     музыку слайда (плейлист или песню вопроса). Такая «свободная» музыка
     звучит до смены слайда или ручной паузы — синхронизация её не глушит. */
  function startSlideMusicNoTimer() {
    const sl = S.slides[S.current];
    const hasQ = qPending();
    if (!S.music.length && !hasQ) { toast('Треков нет — добавьте плейлист или музыку вопросов'); return; }
    if (audio._fadeDir === 'out') { musicPlay(); return; } /* догасить — продолжаем */
    if (!audio.paused) { musicStopFade(); return; } /* Старт — переключатель музыки: играющее — пауза с затуханием */
    if (sl && sl.musicId === 'none' && !hasQ) { toast('На слайде выбрана тишина'); return; }
    _musFree = true;
    musWinReset(S.current);
    if (hasQ) { loadQTrackById(sl.qmusicId, true); return; }
    if (sl && sl.musicId) {
      const i = S.music.findIndex(t => t.id === sl.musicId);
      if (i >= 0) { S.musicIdx = i; save(); loadTrack(true); return; }
    }
    if (!audio.src) loadTrack(true);
    else musicPlay();
  }

  function timerToggle() {
    if (!S.slides.length) return;
    if (S.timer.durSec <= 0) { startSlideMusicNoTimer(); return; }
    _seenSec = null;
    if (S.timer.running) {
      S.timer.remainMs = Math.max(0, S.timer.endAt - Date.now());
      S.timer.running = false;
    } else {
      if (S.timer.remainMs <= 0) S.timer.remainMs = S.timer.durSec * 1000;
      S.timer.running = true;
      S.timer.endAt = Date.now() + S.timer.remainMs;
      _musFree = false; /* пошёл отсчёт — обычные правила музыки */
    }
    save(); broadcastState(); renderTimer();
    syncMusic(); /* музыка идёт, пока идёт отсчёт */
  }

  function timerReset() {
    if (S.timer.durSec <= 0) return;
    _seenSec = null;
    _qDoneId = null;        /* и песня вопроса — заново */
    musWinReset(S.current); /* «сброс» = вопрос заново: музыка снова звучит свой срок */
    S.timer.remainMs = S.timer.durSec * 1000;
    S.timer.running = false;
    S.timer.endAt = 0;
    save(); broadcastState(); renderTimer();
    syncMusic();
  }

  function timerAdj(sec) {
    if (S.timer.durSec <= 0) return;
    const d = sec * 1000;
    if (S.timer.running) {
      S.timer.endAt = Math.max(Date.now(), S.timer.endAt + d);
      S.timer.remainMs = Math.max(0, S.timer.endAt - Date.now());
      if (S.timer.remainMs <= 0) expireTimer(false);
    } else {
      S.timer.remainMs = clamp(S.timer.remainMs + d, 0, 5400 * 1000);
    }
    save(); broadcastState(); renderTimer();
  }

  /* где звучат сигналы таймера: 'both' | 'pult' | 'display' */
  function sndOnPult() {
    return (S.settings.soundWhere || 'both') !== 'display';
  }

  /* «тик» обратного отсчёта: раз в секунду в последние tickSec секунд */
  function maybeTick() {
    const ts = S.settings.tickSec || 0;
    const secLeft = Math.ceil((S.timer.endAt - Date.now()) / 1000);
    if (_seenSec == null) { _seenSec = secLeft; return; }
    if (secLeft !== _seenSec) {
      _seenSec = secLeft;
      if (ts && secLeft >= 1 && secLeft <= ts) {
        /* начался «обратный отсчёт звуком» — музыка умолкает, чтобы
           тики и зумер звучали в тишине (где бы ни звучали сигналы) */
        stopMusicForCountdown();
        if (sndOnPult()) playTick(secLeft, S.settings.buzzVol);
      }
    }
  }

  function expireTimer(withBuzz) {
    S.timer.running = false;
    S.timer.remainMs = 0;
    S.timer.endAt = 0;
    const natural = withBuzz !== false;
    if (natural && S.settings.buzzer && sndOnPult()) playBuzzer(S.settings.buzzKind, S.settings.buzzVol);
    save(); broadcastState(); renderTimer();
    syncMusic();
    /* автопереход: после зумера листаем следующий слайд — и при естественном
       истечении, и при обнулении кнопкой −30 с; пауза подстроена под длину
       выбранного звука, чтобы звон будильника успел прозвучать */
    if (S.settings.autoNext && S.current < S.slides.length - 1) {
      const idx = S.current;
      const kind = BUZZ_KINDS.indexOf(S.settings.buzzKind) !== -1 ? S.settings.buzzKind : 'alarm';
      const pause = !natural ? 350
        : S.settings.buzzer ? buzzDurMs(kind) + 400 : 1300;
      setTimeout(() => {
        if (S.current === idx && !S.timer.running && S.timer.remainMs <= 0 &&
          S.current < S.slides.length - 1) goto(S.current + 1);
      }, pause);
    }
  }

  /* ---------- слайды: добавление ---------- */
  async function addSlides(items) {
    let stored = 0, failed = 0;
    for (const it of items) {
      try { await idbPut('slides', it.id, it.blob); stored++; }
      catch (e) { failed++; }
      S.slides.push({
        id: it.id, name: it.name,
        timerSec: it.timerSec != null ? it.timerSec : S.settings.defaultSec,
        musicId: null,
        kind: it.kind || 'img',
        steps: it.steps || 0
      });
    }
    if (failed) toast('Внимание: ' + failed + ' слайд(ов) не сохранились в хранилище (после перезгрузки их не будет)', 'err', 5000);
    syncCurrent(true);
    save(); broadcastState();
    renderSlides(); renderStage();
    renderScoreLight();
    return stored;
  }

  function syncCurrent(force) {
    const n = S.slides.length;
    if (!n) {
      S.current = 0;
      S.timer = { durSec: 0, remainMs: 0, running: false, endAt: 0 };
      _lastCurId = null;
      applyAutoScore();
      return;
    }
    const prevId = _lastCurId;
    S.current = clamp(S.current, 0, n - 1);
    const cur = S.slides[S.current];
    if (force || !prevId || prevId !== cur.id) {
      startTimerFor(S.current);
      S.revealSeq++;
    }
    applyAutoScore(); /* после удаления/добавления слайдов номера сдвигаются */
    _lastCurId = cur.id;
  }

  async function handleFiles(files) {
    if (!files.length) return;
    const pptxMime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    const pptx = files.filter(f => /\.pptx$/i.test(f.name) || f.type === pptxMime);
    const pdfs = files.filter(f => (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') && pptx.indexOf(f) === -1);
    const imgs = files.filter(f => pdfs.indexOf(f) === -1 && pptx.indexOf(f) === -1);
    let added = 0;
    for (const f of pptx) {
      try {
        showProg(0, 1, 'Открываю ' + f.name + '…');
        const items = await importPptx(f, (i, n) => showProg(i, n, 'Разбор PPTX: слайд ' + i + ' из ' + n));
        await addSlides(items);
        added += items.length;
        if (items.broken) toast('Внимание: ' + items.broken + ' слайд(ов) из «' + f.name + '» не удалось разобрать — они пустые', 'err', 6000);
      } catch (e) {
        console.error(e);
        toast('Не удалось обработать PPTX «' + f.name + '»: ' + (e && e.message ? e.message : 'ошибка'), 'err', 6000);
      }
      hideProg();
    }
    for (const f of pdfs) {
      try {
        showProg(0, 1, 'Открываю ' + f.name + '…');
        const items = await importPdf(f, (i, n) => showProg(i, n, 'Обработка PDF: слайд ' + i + ' из ' + n));
        await addSlides(items);
        added += items.length;
      } catch (e) {
        console.error(e);
        toast('Не удалось обработать PDF «' + f.name + '»: ' + (e && e.message ? e.message : 'ошибка'), 'err', 6000);
      }
      hideProg();
    }
    if (imgs.length) {
      imgs.sort((a, b) => natName(a.name, b.name));
      const items = imgs.map(f => ({ id: uid(), name: f.name, blob: f }));
      await addSlides(items);
      added += items.length;
    }
    if (added) toast('Добавлено слайдов: ' + added);
  }

  /* ---------- мини-кэш превью ---------- */
  const thumbCache = new Map();
  async function thumbOf(id) {
    if (thumbCache.has(id)) return thumbCache.get(id);
    try {
      const b = await idbGet('slides', id);
      if (!b) return null;
      const u = URL.createObjectURL(b);
      thumbCache.set(id, u);
      return u;
    } catch (e) { return null; }
  }
  function dropThumb(id) {
    const u = thumbCache.get(id);
    if (u) { try { URL.revokeObjectURL(u); } catch (e) {} thumbCache.delete(id); }
  }
  let _lastCurId = null;

  /* ---------- выбор нескольких слайдов ----------
     Галочка на строке — слайд в выборе; Shift-клик — диапазон от последней
     отмеченной. Пока выбраны слайды, поля под таймером («Секунды», «Музыка
     слайда», «Музыка вопроса», «Музыка играет») применяются ко всем
     выбранным сразу; без выбора — к текущему слайду. */
  const selIds = new Set();
  let _lastCheckI = -1;

  function targetSlides() {
    if (selIds.size) {
      const list = S.slides.filter(sl => selIds.has(sl.id));
      if (list.length) return list;
    }
    const cur = S.slides[S.current];
    return cur ? [cur] : [];
  }

  function clearSel() {
    selIds.clear();
    _lastCheckI = -1;
    renderSlides();
  }

  function renderSelUI() {
    const n = selIds.size;
    el.selCount.hidden = !n;
    if (n) el.selCount.textContent = 'выбрано ' + n;
    el.btnSelNone.hidden = !n;
    el.btnSelAll.hidden = !S.slides.length;
    el.selBar.hidden = !n;
    if (n) el.selNum.textContent = n;
  }

  /* рендер pptx-слайдов на пульте (превью и миниатюры) */
  const pultMedia = createMediaResolver();
  let curDomHandle = null;
  let _prevPreviewStep = 0;

  /* ленивые миниатюры pptx-слайдов: монтируем только видимую часть списка —
     иначе большая презентация строила бы сотни мини-слайдов за раз */
  const thumbIO = ('IntersectionObserver' in window) ? new IntersectionObserver(es => {
    es.forEach(en => {
      if (en.isIntersecting) {
        thumbIO.unobserve(en.target);
        mountThumbFor(en.target.closest('.slide-row'));
      }
    });
  }, { root: null, rootMargin: '400px 0px' }) : null;

  function mountThumbFor(row) {
    if (!row || row._thumbDone || !row.isConnected) return;
    const sid = row.dataset.sid;
    const sl = S.slides.find(s => s.id === sid);
    if (!sl || sl.kind !== 'dom') return;
    row._thumbDone = true;
    const holder = row.querySelector('.thumb-dom');
    if (!holder) return;
    getSlidePayload(sl.id).then(pl => {
      if (!pl || !holder.isConnected) return;
      const h = mountDomSlide(pl, holder, { media: pultMedia, noTrans: true, auto: false });
      row._thumbHandle = h;
    }).catch(() => {});
  }

  function destroyRow(row) {
    if (row._thumbHandle) { row._thumbHandle.destroy(); row._thumbHandle = null; }
    row.remove();
  }

  function mountThumb(container, id) { /* совместимость со старым вызовом */
    getSlidePayload(id).then(pl => {
      if (!pl || !container.isConnected) return;
      mountDomSlide(pl, container, { media: pultMedia, noTrans: true, auto: false });
    }).catch(() => {});
  }

  /* ---------- DOM ---------- */
  const el = {
    connDot: $('#connDot'), connText: $('#connText'),
    btnOpenDisplay: $('#btnOpenDisplay'), btnHelp: $('#btnHelp'),
    btnLayout: $('#btnLayout'), btnLayoutReset: $('#btnLayoutReset'), btnLayoutResetTop: $('#btnLayoutResetTop'),
    btnSlidePrev: $('#btnSlidePrev'),
    pvModal: $('#pvModal'), pvImg: $('#pvImg'), pvDom: $('#pvDom'), pvEmpty: $('#pvEmpty'),
    pvCount: $('#pvCount'), pvName: $('#pvName'),
    pvPrev: $('#pvPrev'), pvNext: $('#pvNext'), pvShow: $('#pvShow'), pvClose: $('#pvClose'),
    fileBgMedia: $('#fileBgMedia'), lblFileBgMedia: $('#lblFileBgMedia'),
    btnBgMedia: $('#btnBgMedia'), btnBgMediaClr: $('#btnBgMediaClr'),
    filePdf: $('#filePdf'), btnDemo: $('#btnDemo'), btnClear: $('#btnClear'),
    slideCount: $('#slideCount'), prog: $('#prog'), progBar: $('#progBar'), progText: $('#progText'),
    slidesList: $('#slidesList'), slidesEmpty: $('#slidesEmpty'), emptyDef: $('#emptyDef'),
    curImg: $('#curImg'), curDom: $('#curDom'), prevEmpty: $('#prevEmpty'), boTag: $('#boTag'),
    btnPrev: $('#btnPrev'), btnNext: $('#btnNext'),
    digits: $('#digits'), tstate: $('#tstate'),
    btnStart: $('#btnStart'), btnReset: $('#btnReset'), btnMinus: $('#btnMinus'), btnPlus: $('#btnPlus'),
    secInput: $('#secInput'), chips: $$('#secChips button'), btnAll: $('#btnAll'), btnBlackout: $('#btnBlackout'),
    slideMusicSec: $('#slideMusicSec'), musicSecChips: $$('#musicSecChips button'), btnMusicSecAllOff: $('#btnMusicSecAllOff'),
    fileMusic: $('#fileMusic'), btnPlay: $('#btnPlay'), musicName: $('#musicName'), musicSub: $('#musicSub'),
    btnPrevTrack: $('#btnPrevTrack'), btnNextTrack: $('#btnNextTrack'),
    vol: $('#vol'), musicList: $('#musicList'),
    setAuto: $('#setAuto'), setShowTimer: $('#setShowTimer'), setBuzzer: $('#setBuzzer'),
    setAutoNext: $('#setAutoNext'), setMusicByTimer: $('#setMusicByTimer'),
    setTickSec: $('#setTickSec'), setSndWhere: $('#setSndWhere'),
    btnTestBuzz: $('#btnTestBuzz'), setDefault: $('#setDefault'),
    setBuzzKind: $('#setBuzzKind'), setBuzzVol: $('#setBuzzVol'), buzzVolVal: $('#buzzVolVal'),
    helpModal: $('#helpModal'), dispUrl: $('#dispUrl'), btnCopyUrl: $('#btnCopyUrl'),
    btnCloseHelp: $('#btnCloseHelp'), toasts: $('#toasts'),
    stageProg: $('#stageProg'), spFill: $('#spFill'), spLabel: $('#spLabel'),
    slideMusic: $('#slideMusic'), btnMusicAllOff: $('#btnMusicAllOff'),
    posGrid: $('#posGrid'), setSize: $('#setSize'), sizeVal: $('#sizeVal'), setShowProgress: $('#setShowProgress'),
    miniPill: $('#miniPill'), mpDigits: $('#mpDigits'),
    seekRange: $('#seekRange'), btnSeekBack: $('#btnSeekBack'), btnSeekFwd: $('#btnSeekFwd'), seekTime: $('#seekTime'),
    qMusic: $('#qMusic'), fileQMusic: $('#fileQMusic'), qmusicList: $('#qmusicList'),
    fileBgm: $('#fileBgm'), setBgmOn: $('#setBgmOn'), bgmVol: $('#bgmVol'), bgmList: $('#bgmList'),
    bgmName: $('#bgmName'), bgmSub: $('#bgmSub'),
    bgmPlay: $('#bgmPlay'), bgmPrevTrack: $('#bgmPrevTrack'), bgmNextTrack: $('#bgmNextTrack'),
    bgmSeekRange: $('#bgmSeekRange'), bgmSeekBack: $('#bgmSeekBack'), bgmSeekFwd: $('#bgmSeekFwd'), bgmSeekTime: $('#bgmSeekTime'),
    setMusicQ: $('#setMusicQ'), setFade: $('#setFade'), fadeVal: $('#fadeVal'),
    setOx: $('#setOx'), oxVal: $('#oxVal'), setOy: $('#setOy'), oyVal: $('#oyVal'), btnPosReset: $('#btnPosReset'),
    setSlidesH: $('#setSlidesH'), slidesHVal: $('#slidesHVal'),
    selBar: $('#selBar'), selNum: $('#selNum'), btnSelClear: $('#btnSelClear'), btnSelDel: $('#btnSelDel'),
    btnSelAll: $('#btnSelAll'), btnSelNone: $('#btnSelNone'), selCount: $('#selCount'),
    fileBuzz: $('#fileBuzz'), btnBuzzClr: $('#btnBuzzClr'),
    setScoreScale: $('#setScoreScale'), scoreScaleVal: $('#scoreScaleVal'),
    btnAddTeam: $('#btnAddTeam'), btnAddRound: $('#btnAddRound'), btnScoreShow: $('#btnScoreShow'),
    setScoreBg: $('#setScoreBg'), lblFileScoreBg: $('#lblFileScoreBg'), fileScoreBg: $('#fileScoreBg'),
    scoreBgPreview: $('#scoreBgPreview'), scoreTable: $('#scoreTable'), scoreEmpty: $('#scoreEmpty'),
    btnScoreClearPts: $('#btnScoreClearPts'), btnScoreClearAll: $('#btnScoreClearAll'),
    setScoreAuto: $('#setScoreAuto'),
    prevScore: $('#prevScore'), prevScoreBg: $('#prevScoreBg'), prevScoreTable: $('#prevScoreTable')
  };

  function toast(msg, kind, ms) {
    const d = document.createElement('div');
    d.className = 'toast' + (kind === 'err' ? ' toast-err' : '');
    d.textContent = msg;
    el.toasts.appendChild(d);
    requestAnimationFrame(() => d.classList.add('on'));
    setTimeout(() => { d.classList.remove('on'); setTimeout(() => d.remove(), 350); }, ms || 2600);
  }

  function showProg(i, n, text) {
    el.prog.hidden = false;
    el.progBar.style.width = (n ? Math.round(i / n * 100) : 100) + '%';
    el.progText.textContent = text || '';
  }
  function hideProg() { el.prog.hidden = true; }

  /* ---------- музыка, назначенная слайду ---------- */
  function musicOptionsHtml() {
    let h = '<option value="">по плейлисту</option>';
    S.music.forEach(t => { h += '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>'; });
    if (S.music.length) h += '<option value="none">тишина</option>';
    return h;
  }

  /* песни музыкальных вопросов — отдельный список, не смешивается с плейлистом */
  function qMusicOptionsHtml() {
    let h = '<option value="">нет</option>';
    S.qmusic.forEach(t => { h += '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>'; });
    return h;
  }

  /* ---------- отрисовка ---------- */
  let _musSig = null;

  function makeRow(sl, i) {
    const row = document.createElement('div');
    row.className = 'slide-row' + (i === S.current ? ' cur' : '');
    row.dataset.i = i;
    row.dataset.sid = sl.id;
    row.title = sl.name;
    row.innerHTML =
      '<input class="s-check" type="checkbox" title="Отметить слайд — выбор нескольких (Shift — диапазон)" aria-label="Выбрать слайд">' +
      (sl.kind === 'dom'
        ? '<div class="thumb thumb-dom" title="Предпросмотр — клик, не переключая проектор"></div>'
        : '<img class="thumb" title="Предпросмотр — клик, не переключая проектор" alt="">') +
      '<div class="s-meta"><div class="s-idx"></div><div class="s-name">' + esc(sl.name) + '</div>' +
      (S.music.length && (sl.musicId || i === S.current)
        ? '<select class="s-music' + (sl.musicId ? ' has' : '') + '" title="Музыка на слайде" aria-label="Музыка на слайде"></select>'
        : '') +
      '</div>' +
      '<input class="s-sec" type="number" min="0" max="5400" step="5" value="" title="Секунды на слайде (0 — без таймера)" aria-label="Секунды на слайде">' +
      '<button class="s-del" title="Удалить слайд" aria-label="Удалить слайд">×</button>';
    if (sl.kind === 'dom') {
      if (thumbIO) thumbIO.observe(row.querySelector('.thumb-dom'));
      else mountThumbFor(row);
    } else {
      thumbOf(sl.id).then(u => {
        if (u && row.isConnected) { const im = row.querySelector('.thumb'); if (im) im.src = u; }
      });
    }
    return row;
  }

  /* инкрементальная перерисовка списка: существующие строки переиспользуются,
     миниатюры не перемонтируются — это главная оптимизация плавности */
  function renderSlides() {
    el.slideCount.textContent = S.slides.length;
    el.slidesEmpty.hidden = S.slides.length > 0;
    el.emptyDef.textContent = S.settings.defaultSec;
    const list = el.slidesList;
    const keepScroll = list.scrollTop;
    const bySid = new Map();
    Array.prototype.forEach.call(list.children, row => bySid.set(row.dataset.sid, row));
    const newSig = S.music.map(t => t.id).join('|');
    const musChanged = newSig !== _musSig;
    if (musChanged) _musSig = newSig;
    S.slides.forEach((sl, i) => {
      let row = bySid.get(sl.id);
      const isNew = !row;
      if (row) bySid.delete(sl.id);
      else row = makeRow(sl, i);
      const ref = list.children[i];
      if (ref !== row) list.insertBefore(row, ref || null);
      row.classList.toggle('cur', i === S.current);
      row.classList.toggle('sel', selIds.has(sl.id));
      const chk = row.querySelector('.s-check');
      if (chk && chk.checked !== selIds.has(sl.id)) chk.checked = selIds.has(sl.id);
      row.dataset.i = i;
      const idxEl = row.querySelector('.s-idx');
      const idxTxt = (i + 1) + (sl.kind === 'dom' && sl.steps ? ' · ' + sl.steps + ' шаг. аним.' : '') +
        (sl.qmusicId ? ' · Q' : '') +
        (sl.musicSec ? ' · ♪' + sl.musicSec + ' с' : '') +
        (isAutoScoreSlide(i) ? ' · ★' : '');
      if (idxEl.textContent !== idxTxt) idxEl.textContent = idxTxt;
      const sec = sl.timerSec != null ? sl.timerSec : S.settings.defaultSec;
      const secEl = row.querySelector('.s-sec');
      if (secEl && document.activeElement !== secEl && Number(secEl.value) !== sec) secEl.value = sec;
      /* селектор музыки: пересобираем только при изменении плейлиста */
      let musSel = row.querySelector('.s-music');
      const wantSel = S.music.length && (sl.musicId || i === S.current);
      if (wantSel && !musSel) {
        musSel = document.createElement('select');
        musSel.className = 's-music';
        musSel.title = 'Музыка на слайде';
        musSel.setAttribute('aria-label', 'Музыка на слайде');
        row.querySelector('.s-meta').appendChild(musSel);
      } else if (!wantSel && musSel) {
        musSel.remove();
        musSel = null;
      }
      if (musSel) {
        musSel.classList.toggle('has', !!sl.musicId);
        if (musChanged || isNew || !musSel.options.length) musSel.innerHTML = musicOptionsHtml();
        musSel.value = sl.musicId || '';
      }
      if (i === S.current) mountThumbFor(row);
    });
    bySid.forEach(destroyRow);
    list.scrollTop = keepScroll;
    const curId = S.slides.length ? S.slides[S.current].id : null;
    if (curId !== _scrolledCurId) { _scrolledCurId = curId; keepCurRowVisible(); }
    renderSelUI();
  }

  /* список слайдов прокручивается вместе с перемещением по слайдам:
     строка текущего слайда всегда держится в поле зрения — если она
     ушла за край видимой части списка, список доскролливается так,
     чтобы строка оказалась по центру */
  let _scrolledCurId = null;
  function keepCurRowVisible() {
    const list = el.slidesList;
    const row = list.querySelector('.slide-row.cur');
    if (!row) return;
    const lr = list.getBoundingClientRect(), rr = row.getBoundingClientRect();
    const top = rr.top - lr.top + list.scrollTop;
    const viewH = list.clientHeight;
    if (top < list.scrollTop || top + rr.height > list.scrollTop + viewH) {
      list.scrollTop = Math.max(0, top - Math.max(0, (viewH - rr.height) / 2));
    }
  }

  let _curToken = 0;
  function renderStage() {
    const cur = S.slides[S.current];
    const isDom = !!(cur && cur.kind === 'dom');
    if (!cur) {
      el.curImg.removeAttribute('src');
      el.curImg.hidden = true;
      el.curDom.hidden = true;
      el.prevEmpty.hidden = false;
      if (curDomHandle) { curDomHandle.destroy(); curDomHandle = null; }
    } else {
      el.prevEmpty.hidden = true;
      const tok = ++_curToken;
      if (isDom) {
        el.curImg.hidden = true;
        el.curImg.removeAttribute('src');
        el.curDom.hidden = false;
        if (curDomHandle && curDomHandle._forId === cur.id) {
          /* тот же слайд — только шаг анимации */
          curDomHandle.reveal(S.animStep, _prevPreviewStep);
        } else {
          if (curDomHandle) curDomHandle.detach(); /* DOM останется — новый слайд плавно его вытеснит */
          curDomHandle = null;
          getSlidePayload(cur.id).then(pl => {
            if (tok !== _curToken || !pl) return;
            if (curDomHandle) curDomHandle.destroy();
            curDomHandle = mountDomSlide(pl, el.curDom, {
              media: pultMedia, auto: true, reveal: S.animStep,
              /* авто-шаги («после предыдущего») продвигаем в состоянии, чтобы экран не разошёлся */
              onAuto: n => {
                if (S.animStep !== n) {
                  S.animStep = n;
                  _prevPreviewStep = n; /* чтобы renderStage не переигрывал вход эффекта */
                  sendAnim();
                  renderStage();
                }
              }
            });
            curDomHandle._forId = cur.id;
          }).catch(() => {});
        }
        _prevPreviewStep = S.animStep;
      } else {
        el.curDom.hidden = true;
        if (curDomHandle) { curDomHandle.destroy(); curDomHandle = null; }
        el.curImg.hidden = false;
        thumbOf(cur.id).then(u => {
          if (tok === _curToken && u) el.curImg.src = u;
        });
      }
    }
    const steps = curSteps();
    const pending = steps > 0 && S.animStep < steps;
    el.btnPrev.disabled = !S.slides.length || (S.current <= 0 && S.animStep <= 0);
    el.btnNext.disabled = !S.slides.length || (S.current >= S.slides.length - 1 && !pending);
    el.boTag.hidden = !S.blackout;
    el.btnBlackout.classList.toggle('active', S.blackout);
    const n = S.slides.length;
    el.stageProg.hidden = !n;
    if (n) {
      el.spFill.style.width = ((S.current + 1) / n * 100).toFixed(2) + '%';
      el.spLabel.textContent = 'слайд ' + (S.current + 1) + ' из ' + n +
        (pending ? ' · анимация ' + (S.animStep + 1) + '/' + steps : '');
    }
    const lbl = pending ? 'anim' + S.animStep + '/' + steps : 'slide';
    if (el.btnNext._lastLabel !== lbl) {
      el.btnNext._lastLabel = lbl;
      el.btnNext.innerHTML = pending
        ? 'Далее · шаг ' + (S.animStep + 1) + '/' + steps + ' &#9654;'
        : 'Далее &#9654;';
    }
    renderMiniPill();
    renderStageMusic();
    renderTimer();
  }

  /* масштаб мини-пилюли на предпросмотре — как на экране проектора.
     Экран сообщает ширину своего окна в «hb»; до подключения считаем 1920. */
  let _dispW = 0;

  function dispPillFontPx() {
    const w = _dispW || 1920;
    return clamp(44, w * 0.075, 96) * ((S.settings.timerSize || 100) / 100);
  }

  /* мини-таймер на предпросмотре: показывает позицию и размер «как на экране»:
     шрифт пропорционален превью, сдвиг X/Y — в пикселях превью */
  function renderMiniPill() {
    el.miniPill.className = 'mini-pill pos-' + (S.settings.timerPos || 'tr');
    el.miniPill.style.setProperty('--ts', String((S.settings.timerSize || 100) / 100));
    const show = !!S.slides.length && S.timer.durSec > 0 && S.settings.showTimer;
    el.miniPill.hidden = !show;
    if (!show) return;
    const pw = el.miniPill.parentElement.clientWidth || 640;
    const k = pw / (_dispW || 1920);
    el.miniPill.style.fontSize = Math.max(9, Math.round(dispPillFontPx() * k)) + 'px';
    el.miniPill.style.setProperty('--ox', ((S.settings.timerOx || 0) / 100 * pw) + 'px');
    el.miniPill.style.setProperty('--oy', ((S.settings.timerOy || 0) / 100 * (pw * 9 / 16)) + 'px');
    const rem = curRemainMs();
    el.mpDigits.textContent = fmtTime(rem);
    el.mpDigits.classList.toggle('warn', rem > 0 && rem <= 10000);
    el.mpDigits.classList.toggle('zero', rem <= 0);
  }

  function renderStageMusic() {
    const cur = S.slides[S.current];
    if (!S.music.length) {
      el.slideMusic.innerHTML = '<option value="">нет треков</option>';
      el.slideMusic.value = '';
      el.slideMusic.disabled = true;
    } else {
      el.slideMusic.innerHTML = musicOptionsHtml();
      el.slideMusic.disabled = !cur;
      el.slideMusic.value = cur ? (cur.musicId || '') : '';
    }
    el.btnMusicAllOff.hidden = !S.slides.some(sl => sl.musicId);
    /* музыка вопроса на текущем слайде (музыкальные вопросы) */
    if (!S.qmusic.length) {
      el.qMusic.innerHTML = '<option value="">нет треков</option>';
      el.qMusic.value = '';
      el.qMusic.disabled = true;
    } else {
      el.qMusic.innerHTML = qMusicOptionsHtml();
      el.qMusic.disabled = !cur;
      el.qMusic.value = cur ? (cur.qmusicId || '') : '';
    }
    /* срок звучания музыки на этом слайде (музыкальные вопросы) */
    el.slideMusicSec.disabled = !cur;
    if (document.activeElement !== el.slideMusicSec) {
      const v = cur && cur.musicSec ? cur.musicSec : '';
      if (String(el.slideMusicSec.value) !== String(v)) el.slideMusicSec.value = v;
    }
    el.btnMusicSecAllOff.hidden = !S.slides.some(sl => sl.musicSec);
  }

  function curRemainMs() {
    if (S.timer.running) return Math.max(0, S.timer.endAt - Date.now());
    return S.timer.remainMs;
  }

  function renderTimer() {
    const hasSlides = !!S.slides.length;
    if (!hasSlides || S.timer.durSec <= 0) {
      el.digits.textContent = hasSlides ? '--:--' : '00:00';
      el.tstate.textContent = hasSlides ? 'без таймера · старт = музыка' : 'нет слайдов';
      el.tstate.className = 'tstate muted';
      el.btnStart.innerHTML = ICONS.play + '<span>Старт</span>';
      el.btnStart.disabled = !hasSlides;
      el.btnStart.title = hasSlides ? 'На слайде нет времени — старт запускает музыку слайда' : '';
      el.btnReset.disabled = true; el.btnMinus.disabled = true; el.btnPlus.disabled = true;
    } else {
      el.digits.textContent = fmtTime(curRemainMs());
      el.btnStart.disabled = false;
      el.btnStart.title = '';
      el.btnReset.disabled = false; el.btnMinus.disabled = false; el.btnPlus.disabled = false;
      let st = 'пауза', cls = 'tstate';
      if (S.timer.running) { st = 'идёт отсчёт'; cls = 'tstate ok'; }
      else if (curRemainMs() <= 0) { st = 'время вышло'; cls = 'tstate err'; }
      el.tstate.textContent = st;
      el.tstate.className = cls;
      el.digits.classList.toggle('warn', curRemainMs() > 0 && curRemainMs() <= 10000);
      el.digits.classList.toggle('zero', curRemainMs() <= 0);
      el.btnStart.innerHTML = S.timer.running ? ICONS.pause + '<span>Пауза</span>' : ICONS.play + '<span>Старт</span>';
    }
    /* цифры таймера на пульте — стандартного размера, как у кнопок:
       ползунок «Размер таймера» относится только к проектору */
    const cur = S.slides[S.current];
    el.secInput.disabled = !cur;
    el.btnAll.disabled = !S.slides.length;
    if (cur) el.secInput.value = cur.timerSec != null ? cur.timerSec : S.settings.defaultSec;
    else el.secInput.value = '';
    renderMiniPill();
  }
  const renderTimerOnly = renderTimer;

  function renderSettings() {
    el.setAuto.checked = !!S.settings.autoStart;
    /* фон проектора: файл загружен — показываем кнопки управления */
    const hasBgM = !!((S.settings.bgMediaSeq || 0) || S.settings.bgMediaName);
    el.btnBgMedia.hidden = !hasBgM;
    el.btnBgMediaClr.hidden = !hasBgM;
    el.btnBgMedia.textContent = S.settings.bgMediaOn ? 'скрыть фон' : 'показать на проекторе';
    el.btnBgMedia.classList.toggle('on', !!S.settings.bgMediaOn);
    if (S.settings.bgMediaName) el.lblFileBgMedia.title = 'Фон проектора: ' + S.settings.bgMediaName;
    el.setAutoNext.checked = !!S.settings.autoNext;
    el.setMusicByTimer.checked = !!S.settings.musicByTimer;
    el.setMusicQ.checked = !!S.settings.musicQ;
    el.setTickSec.value = String(S.settings.tickSec || 0);
    el.setSndWhere.value = S.settings.soundWhere || 'both';
    el.setShowTimer.checked = !!S.settings.showTimer;
    el.setBuzzer.checked = !!S.settings.buzzer;
    el.setBuzzKind.value = BUZZ_KINDS.indexOf(S.settings.buzzKind) !== -1 ? S.settings.buzzKind : 'alarm';
    const bv = S.settings.buzzVol != null && isFinite(S.settings.buzzVol) ? clamp(S.settings.buzzVol, 0, 1) : 0.8;
    el.setBuzzVol.value = Math.round(bv * 100);
    el.buzzVolVal.textContent = el.setBuzzVol.value + '%';
    el.btnBuzzClr.hidden = S.settings.buzzKind !== 'custom';
    el.setDefault.value = S.settings.defaultSec;
    el.vol.value = Math.round(S.settings.volume * 100);
    $$('.pos-cell', el.posGrid).forEach(b => b.classList.toggle('active', b.dataset.pos === S.settings.timerPos));
    el.setSize.value = S.settings.timerSize;
    el.sizeVal.textContent = S.settings.timerSize + '%';
    el.setShowProgress.checked = !!S.settings.showProgress;
    const fs = clamp(Number(S.settings.fadeSec) || 0, 0, 10);
    el.setFade.value = String(fs);
    el.fadeVal.textContent = fs <= 0 ? 'выкл' : fs + ' с';
    el.setOx.value = String(S.settings.timerOx || 0);
    el.oxVal.textContent = (S.settings.timerOx > 0 ? '+' : '') + (S.settings.timerOx || 0) + '%';
    el.setOy.value = String(S.settings.timerOy || 0);
    el.oyVal.textContent = (S.settings.timerOy > 0 ? '+' : '') + (S.settings.timerOy || 0) + '%';
    el.setBgmOn.checked = !!S.settings.bgmOn;
    el.bgmVol.value = Math.round(clamp(S.settings.bgmVol != null ? S.settings.bgmVol : 0.3, 0, 1) * 100);
    const sc = clamp(S.score.scale || 100, 40, 200);
    el.setScoreScale.value = String(sc);
    el.scoreScaleVal.textContent = sc + '%';
    applySlidesH();
  }

  function renderConn() {
    const on = Date.now() - lastDispHb < 3500;
    el.connDot.classList.toggle('on', on);
    el.connText.textContent = on ? 'экран подключён' : 'экран не найден';
  }

  /* ---------- музыка ---------- */
  const audio = new Audio();
  audio.preload = 'auto';
  audio.volume = clamp(S.settings.volume, 0, 1);
  let trackURL = null;

  /* ---------- плавное нарастание и затухание музыки ----------
     Ползунок в настройках; 0 — сразу на полной громкости. Применяется и к
     музыке слайда/вопроса, и к фоновой: нарастание при включении, затухание
     при выключении и в самом конце трека (плавный переход к следующему). */
  function stopFade(a) {
    if (a._fadeIv) { clearInterval(a._fadeIv); a._fadeIv = null; }
    a._fadeDir = null;
  }

  function fadeSecVal() { return clamp(Number(S.settings.fadeSec) || 0, 0, 10); }

  function fadePlay(a, getVol) {
    stopFade(a);
    const f = fadeSecVal();
    if (f <= 0.05) {
      a.volume = clamp(getVol(), 0, 1);
      a.play().catch(() => {});
      return;
    }
    const v0 = a.paused ? 0 : clamp(a.volume, 0, 1); /* возобновление — от текущей громкости */
    a.volume = v0;
    a.play().catch(() => {});
    a._fadeDir = 'in';
    const t0 = Date.now();
    a._fadeIv = setInterval(() => {
      const k = (Date.now() - t0) / (f * 1000);
      const tv = clamp(getVol(), 0, 1); /* уровень живой: и ползунок, и приглушение фона */
      if (a.paused) { stopFade(a); return; }
      if (k >= 1) { a.volume = tv; stopFade(a); return; }
      a.volume = clamp(v0 + (tv - v0) * k, 0, 1);
    }, 50);
  }

  /* плавное затухание до тишины с последующей паузой; capSec — потолок
     длительности (операционные остановки короче, чем ручное выключение);
     onDone — действие после затухания: переход от песни вопроса к музыке слайда */
  function fadeStop(a, getVol, capSec, onDone) {
    if (a._fadeDir === 'out') return; /* уже затухает */
    stopFade(a);
    const tv = clamp(getVol(), 0, 1);
    if (a.paused) { a.volume = tv; if (onDone) onDone(); return; }
    const f0 = fadeSecVal();
    const f = capSec != null ? Math.min(f0, capSec) : f0;
    const v0 = a.volume;
    if (f <= 0.05 || v0 <= 0.005) { a.pause(); a.volume = tv; if (onDone) onDone(); return; }
    a._fadeDir = 'out';
    const t0 = Date.now();
    a._fadeIv = setInterval(() => {
      const k = (Date.now() - t0) / (f * 1000);
      if (a.paused) { stopFade(a); a.volume = tv; if (onDone) onDone(); return; }
      if (k >= 1) { stopFade(a); a.pause(); a.volume = tv; if (onDone) onDone(); return; }
      a.volume = clamp(v0 * (1 - k), 0, 1);
    }, 50);
  }

  function musicVol() { return clamp(S.settings.volume, 0, 1); }
  function musicPlay() { fadePlay(audio, musicVol); }
  function musicStopFade(capSec) { fadeStop(audio, musicVol, capSec); }

  /* ---------- перемотка трека: полоса позиции и кнопки −10/+10 с ---------- */
  let _seekHold = false; /* пользователь держит полосу — не перетираем значение */

  function renderSeek() {
    const d = audio.duration;
    const ok = !!(audio.src && isFinite(d) && d > 0);
    el.seekRange.disabled = !ok;
    el.btnSeekBack.disabled = el.btnSeekFwd.disabled = !audio.src;
    if (!ok) {
      el.seekTime.textContent = '--:-- / --:--';
      if (!_seekHold) el.seekRange.value = '0';
      return;
    }
    if (!_seekHold && document.activeElement !== el.seekRange) {
      el.seekRange.value = String(Math.round(audio.currentTime / d * 1000));
    }
    el.seekTime.textContent = fmtTime(audio.currentTime * 1000) + ' / ' + fmtTime(d * 1000);
  }

  function seekBy(sec) {
    const d = audio.duration;
    if (!audio.src || !isFinite(d) || d <= 0) return;
    audio.currentTime = clamp(audio.currentTime + sec, 0, Math.max(0, d - 0.05));
    renderSeek();
  }

  el.seekRange.addEventListener('pointerdown', () => { _seekHold = true; });
  window.addEventListener('pointerup', () => { _seekHold = false; });
  el.seekRange.addEventListener('input', () => {
    const d = audio.duration;
    if (!isFinite(d) || d <= 0) return;
    _seekHold = true;
    audio.currentTime = clamp(Number(el.seekRange.value) / 1000 * d, 0, Math.max(0, d - 0.05));
    el.seekTime.textContent = fmtTime(audio.currentTime * 1000) + ' / ' + fmtTime(d * 1000);
  });
  el.seekRange.addEventListener('change', () => { _seekHold = false; });
  el.seekRange.addEventListener('keyup', () => { _seekHold = false; });
  el.btnSeekBack.addEventListener('click', () => seekBy(-10));
  el.btnSeekFwd.addEventListener('click', () => seekBy(10));

  /* ---------- затухание в самом конце трека ----------
     Пока до конца файла остаётся меньше настроенного затухания (но не больше
     половины трека), громкость плавно сходится к тишине — переход к следующему
     треку звучит без резкого обрыва. Вызывается из общего 200-мс цикла. */
  function tailFadeTick(a, getVol, duckBusy) {
    if (a.paused || a._fadeDir) return; /* свой затухающий/нарастающий процесс важнее */
    const d = a.duration;
    if (!isFinite(d) || d <= 0) return;
    const f = fadeSecVal();
    if (f <= 0.05) return;
    const tv = clamp(getVol(), 0, 1);
    const fw = Math.min(f, d / 2);
    const left = d - a.currentTime;
    if (left > fw) {
      /* вне окна затухания: вернуть уровень, если хвост его придавил
         (перемотка назад или новый трек, начавшийся с тишины) */
      if (!a._fadeIv && !(duckBusy && duckBusy()) && a.volume < tv - 0.001) a.volume = tv;
      return;
    }
    a.volume = clamp(tv * (left / fw), 0, 1);
  }

  /* ---------- окно звучания музыки на слайде (musicSec) ----------
     Поле «Музыка играет» под таймером. На слайде с песней вопроса это срок
     песни: прозвучав — целиком (конец трека) или за срок, — она плавно
     затухает, звучит зумер и включается музыка слайда. На слайдах без песни
     вопроса окно ограничивает саму музыку слайда. Окно тратится, только пока
     музыка реально играет (пауза — окно тоже на паузе). */
  let _musWin = null;       /* {id слайда, leftMs, q} — сколько ещё может звучать; q — окно песни вопроса */
  let _musLastCT = null;    /* отсчёт по audio.currentTime: только реальное звучание */

  function musWinReset(idx) {
    const sl = S.slides[idx];
    stopFade(audio); /* отменённое затухание не оставляет тишины */
    audio.volume = musicVol();
    _musWin = sl && sl.musicSec > 0 ? { id: sl.id, leftMs: sl.musicSec * 1000, q: qPending() } : null;
    _musLastCT = null;
  }

  /* стоп музыки по истечению musicSec (слайды без песни вопроса) —
     плавное затухание вместо резкого обрыва */
  function stopSlideMusic() {
    if (audio.paused || audio._fadeDir === 'out') return;
    fadeStop(audio, musicVol, 2);
  }

  /* вызывается из общего 200-мс цикла */
  function musWindowTick() {
    if (!(_musWin && _musWin.leftMs > 0 && !audio.paused && audio._fadeDir !== 'out' &&
          (!_musWin.q || _qActive))) {
      _musLastCT = null;
      return;
    }
    const ct = audio.currentTime;
    if (_musLastCT != null) {
      _musWin.leftMs -= Math.max(0, ct - _musLastCT) * 1000;
      if (_musWin.leftMs <= 0) {
        _musWin.leftMs = 0;
        if (_musWin.q) questionDoneByTime(); /* срок песни вопроса — зумер, затем музыка слайда */
        else stopSlideMusic();               /* обычная музыка слайда — плавно затихает */
      }
    }
    _musLastCT = ct;
  }

  async function loadTrack(autoplay) {
    const t = S.music[S.musicIdx];
    if (!t) {
      audio.removeAttribute('src');
      audio._trackKey = null;
      try { audio.load(); } catch (e) {}
      renderMusic();
      return;
    }
    let b = null;
    try { b = await idbGet('music', t.id); } catch (e) {}
    if (!b) { toast('Файл трека не найден: ' + t.name, 'err'); renderMusic(); return; }
    if (trackURL) { try { URL.revokeObjectURL(trackURL); } catch (e) {} }
    trackURL = URL.createObjectURL(b);
    _qActive = false;
    audio._trackKey = 'pl:' + t.id;
    audio.src = trackURL;
    renderMusic();
    if (autoplay) musicPlay();
  }

  /* ---------- музыка вопросов ----------
     Песня вопроса — отдельный пул (не смешивается с плейлистом). Когда
     включён режим «Музыкальные вопросы» и на слайде назначена песня,
     она звучит первой; после неё продолжается плейлист. */
  let _qActive = false;   /* сейчас играет песня вопроса */
  let _qTrackId = null;   /* id трека вопроса в проигрывателе */
  let _qDoneId = null;   /* id слайда, чья песня вопроса уже отзвучала */
  let _musFree = false;  /* «свободная» музыка: Старт без таймера на слайде */

  function qMode() { return !!S.settings.musicQ; }
  function qPending() {
    const sl = S.slides[S.current];
    return !!(qMode() && sl && sl.qmusicId && _qDoneId !== sl.id);
  }

  async function loadQTrackById(id, autoplay) {
    const t = S.qmusic.find(x => x && x.id === id);
    if (!t) return;
    let b = null;
    try { b = await idbGet('music', id); } catch (e) {}
    if (!b) { toast('Файл трека не найден: ' + t.name, 'err'); return; }
    if (trackURL) { try { URL.revokeObjectURL(trackURL); } catch (e) {} }
    trackURL = URL.createObjectURL(b);
    _qActive = true;
    _qTrackId = id;
    audio._trackKey = 'q:' + id;
    audio.src = trackURL;
    renderMusic();
    if (autoplay) musicPlay();
  }

  /* песня вопроса закончилась — по времени проигрывания (конец трека),
     по сроку («Музыка играет») или ведущий счёл прозвучавшей (N): дальше —
     зумер «время вышло», а после него музыка слайда (плейлист или
     назначенный трек). Ручная замена трека (N) — без зумера, сразу музыка. */
  function afterQuestionDone(manual) {
    const sl = S.slides[S.current];
    if (!_qActive && sl && _qDoneId === sl.id) return; /* уже отмечена прозвучавшей — не повторяем */
    _qActive = false;
    if (sl) _qDoneId = sl.id;
    /* натуральный конец песни — сначала зумер, плейлист включится после него */
    const wait = manual ? 0 : playQBuzz();
    if (wait > 0) scheduleQPlaylist(wait, sl && sl.id);
    renderMusic();
    if (wait > 0) return; /* плейлист стартует по расписанию — после зумера */
    startPlaylistAfterQ();
  }

  /* зумер после песни вопроса — тот же, что у таймера: вид, громкость,
     общий выключатель «Зумер „время вышло"» и «где звучат сигналы».
     Возврат — сколько мс он звучит (0 — зумера нет, ждать нечего). */
  function playQBuzz() {
    if (!S.settings.buzzer) return 0;
    const kind = BUZZ_KINDS.indexOf(S.settings.buzzKind) !== -1 ? S.settings.buzzKind : 'alarm';
    const vol = S.settings.buzzVol != null && isFinite(S.settings.buzzVol) ? clamp(S.settings.buzzVol, 0, 1) : 0.8;
    if (vol <= 0.001) return 0;
    if (sndOnPult()) playBuzzer(kind, vol);
    if ((S.settings.soundWhere || 'both') !== 'pult') sendBus({ type: 'qbuzz', kind: kind, vol: vol });
    return buzzDurMs(kind);
  }

  /* отложенный старт плейлиста: пока звучит зумер, музыка ждёт. Слайд
     сменился или вопрос зазвучал заново — старт отменяется (музыкой
     распоряжаются её правила). */
  let _qBuzzT = null;

  function cancelQBuzz() {
    if (_qBuzzT) { clearTimeout(_qBuzzT); _qBuzzT = null; renderMusic(); /* строка «зумер…» устарела */ }
  }

  function scheduleQPlaylist(ms, slideId) {
    cancelQBuzz();
    _qBuzzT = setTimeout(() => {
      _qBuzzT = null;
      const cur = S.slides[S.current];
      if (cur && (slideId == null || cur.id === slideId) && !qPending()) startPlaylistAfterQ();
      renderMusic(); /* строка «зумер · …» устарела — показываем, что теперь */
    }, ms + 300);
  }

  /* старт музыки слайда после песни вопроса (и зумера) — по тем же правилам,
     что и обычно: вместе с таймером (syncMusic) или назначенный трек */
  function startPlaylistAfterQ() {
    const sl = S.slides[S.current];
    if (S.settings.musicByTimer) { syncMusic(); return; }
    if (!S.music.length || (sl && sl.musicId === 'none')) return;
    S.musicIdx = playlistTargetIdx(sl);
    save();
    loadTrack(true);
  }

  /* срок звучания песни вопроса истёк: она плавно затухает, вопрос
     считается прозвучавшим — звучит зумер, за ним включается музыка слайда */
  function questionDoneByTime() {
    if (!_qActive || audio.paused || !audio.src) { afterQuestionDone(); return; }
    fadeStop(audio, musicVol, 2, afterQuestionDone);
  }

  /* строка статуса песни вопроса: сколько звучать осталось */
  function qSubText() {
    const w = _musWin;
    if (!(w && w.q)) return 'музыка вопроса · звучит целиком, после — зумер и музыка слайда';
    if (w.leftMs > 0) return 'музыка вопроса · ' + fmtTime(w.leftMs) + ' до конца';
    if (_qActive && !audio.paused && audio._fadeDir !== 'out') return 'музыка вопроса · после срока — до конца трека';
    return 'музыка вопроса · срок вышел — зумер, затем музыка слайда';
  }

  /* обновление строки статуса песни вопроса (вызывается из 200-мс цикла) */
  function qSubTick() {
    if (!_qActive) return;
    const txt = qSubText();
    if (el.musicSub.textContent !== txt) el.musicSub.textContent = txt;
  }

  /* какой трек плейлиста должен звучать на слайде: назначенный треку слайда
     или тот, на котором плейлист остановили (продолжение) */
  function playlistTargetIdx(sl) {
    if (sl && sl.musicId && sl.musicId !== 'none') {
      const i = S.music.findIndex(t => t.id === sl.musicId);
      if (i >= 0) return i;
    }
    return S.musicIdx;
  }

  audio.addEventListener('ended', () => {
    if (_qActive) {
      const sl = S.slides[S.current];
      /* конец песни вопроса — зумер и плейлист, только пока этот вопрос
         ещё на экране; слайд сменился — чужая песня просто дозвучала */
      if (sl && sl.qmusicId && audio._trackKey === 'q:' + sl.qmusicId) { afterQuestionDone(); return; }
      _qActive = false;
      _qTrackId = null;
      renderMusic();
      return;
    }
    if (!S.music.length) return;
    S.musicIdx = (S.musicIdx + 1) % S.music.length;
    save();
    loadTrack(true);
  });
  audio.addEventListener('play', renderMusic);
  audio.addEventListener('pause', renderMusic);
  audio.addEventListener('timeupdate', renderSeek);
  audio.addEventListener('loadedmetadata', renderSeek);

  async function musicToggle() {
    const sl = S.slides[S.current];
    if (!S.music.length && !qPending()) { toast('Сначала добавьте треки — плейлист или музыку вопросов'); return; }
    if (audio._fadeDir === 'out') { musicPlay(); return; } /* догасить — продолжаем */
    if (!audio.paused) { musicStopFade(); return; } /* выключение — плавное затухание */
    cancelQBuzz(); /* M — вопрос заново: отложенный старт плейлиста не нужен */
    _qDoneId = null; /* M — вопрос заново */
    musWinReset(S.current);
    if (qPending()) { loadQTrackById(sl.qmusicId, true); return; }
    if (!audio.src) await loadTrack(false);
    if (audio.src) musicPlay(); /* M — фрагмент заново */
  }

  function switchTrack(d) {
    if (_qActive) { afterQuestionDone(true); return; } /* N во время вопроса — вопрос считается прозвучавшим, без зумера */
    cancelQBuzz(); /* N — трек выбрали вручную: авто-старт плейлиста не нужен */
    if (!S.music.length) return;
    const wasPlaying = !audio.paused;
    S.musicIdx = (S.musicIdx + d + S.music.length) % S.music.length;
    save();
    musWinReset(S.current); /* смена трека — фрагмент звучит полный срок */
    loadTrack(wasPlaying);
  }

  /* режим «музыка вместе с таймером»: играет, пока идёт отсчёт текущего слайда,
     при смене слайда и остановке таймера — тишина. «Свободная» музыка
     (Старт без таймера) звучит, пока её не остановят. */
  function syncMusic() {
    if (!S.settings.musicByTimer && !_musFree) return;
    const sl = S.slides[S.current];
    const timerOk = S.timer.running && S.timer.durSec > 0;
    if (!S.slides.length || !sl || (!timerOk && !_musFree)) {
      musicStopFade(2);
      return;
    }
    /* окно звучания: создаём, если его ещё нет (например, после перезагрузки пульта) */
    if (sl.musicSec > 0 && (!_musWin || _musWin.id !== sl.id)) musWinReset(S.current);
    /* музыка вопроса звучит первой — даже на «тихом» слайде */
    if (qPending()) {
      /* срок песни вопроса истёк — вопрос считается прозвучавшим,
         включается музыка слайда */
      if (sl.musicSec > 0 && _musWin && _musWin.id === sl.id && _musWin.q && _musWin.leftMs <= 0) {
        if (_qActive && audio._fadeDir === 'out') return; /* уже затухает к переходу */
        questionDoneByTime();
        return;
      }
      if (audio._trackKey === 'q:' + sl.qmusicId && audio.src) {
        if (audio.paused || audio._fadeDir === 'out') musicPlay(); /* вернулись к вопросу — продолжаем */
        return;
      }
      loadQTrackById(sl.qmusicId, true);
      return;
    }
    /* зумер после песни вопроса ещё звучит — плейлист включится после него */
    if (_qBuzzT) return;
    /* окно звучания музыки слайда (без песни вопроса) истекло —
       тишина до конца слайда */
    if (sl.musicSec > 0 && _musWin && _musWin.id === sl.id && !_musWin.q && _musWin.leftMs <= 0) {
      musicStopFade(2);
      return;
    }
    if (sl.musicId === 'none') {
      musicStopFade(2);
      return;
    }
    /* «обратный отсчёт звуком» уже идёт (или слайд короче окна отсчёта) —
       музыку не запускаем и не возобновляем, будет тишина до зумера */
    if (S.settings.tickSec > 0 && S.timer.running &&
        S.timer.endAt - Date.now() <= S.settings.tickSec * 1000) {
      stopMusicForCountdown();
      return;
    }
    if (!S.music.length) return;
    const ti = playlistTargetIdx(sl);
    if (ti !== S.musicIdx) { S.musicIdx = ti; save(); }
    const want = S.music[S.musicIdx];
    if (want && audio._trackKey === 'pl:' + want.id && audio.src) {
      if (audio.paused || audio._fadeDir === 'out') musicPlay(); /* нужный трек уже загружен */
      return;
    }
    loadTrack(true);
  }

  /* начало «обратного отсчёта звуком»: музыка заканчивается — тики и зумер
     звучат в тишине. В режиме «вместе с таймером» музыка вернётся лишь на
     следующем слайде, в ручном режиме — по кнопке ▶ (клавиша M). */
  function stopMusicForCountdown() {
    musicStopFade(2);
  }

  /* музыка, назначенная слайду: песня вопроса / конкретный трек / тишина / общий плейлист */
  function applySlideMusic(idx) {
    musWinReset(idx); /* новый слайд — новое окно звучания */
    if (S.settings.musicByTimer) { syncMusic(); return; } /* стартует вместе с таймером */
    /* ручной режим: песня вопроса включается сразу, как и трек слайда */
    const sl = S.slides[idx];
    if (qMode() && sl && sl.qmusicId && _qDoneId !== sl.id) {
      loadQTrackById(sl.qmusicId, true);
      return;
    }
    if (!sl || !sl.musicId) return;                 // «по плейлисту» — ничего не меняем
    if (sl.musicId === 'none') {
      musicStopFade(2);
      return;
    }
    const i = S.music.findIndex(t => t.id === sl.musicId);
    if (i < 0) return;
    if (i === S.musicIdx && !audio.paused && audio.src) return;
    S.musicIdx = i;
    save();
    loadTrack(true);
  }

  function setSlideMusic(i, val) {
    const sl = S.slides[i];
    if (!sl) return;
    sl.musicId = val || null;
    save();
    if (i === S.current) musWinReset(i); /* выбрали трек — срок звучит заново */
    if (i === S.current) {
      if (S.settings.musicByTimer) {
        if (S.timer.running) syncMusic(); /* отсчёт идёт — трек меняем сразу */
      } else {
        applySlideMusic(i);
      }
    }
    renderSlides();
    renderStageMusic();
  }

  /* музыка вопроса на слайде (музыкальные вопросы) */
  function setSlideQMusic(i, val) {
    const sl = S.slides[i];
    if (!sl) return;
    sl.qmusicId = val || null;
    save();
    if (i === S.current) {
      _qDoneId = null; /* назначили — вопрос зазвучит заново */
      musWinReset(i);
      if (S.settings.musicByTimer) {
        if (S.timer.running || _musFree) syncMusic(); /* вопрос звучит сразу */
      } else {
        applySlideMusic(i);
      }
    }
    renderSlides();
    renderStageMusic();
    renderQmusic();
  }

  /* ---------- срок звучания музыки на слайде (музыкальные вопросы) ---------- */
  function setSlideMusicSec(i, val) {
    const sl = S.slides[i];
    if (!sl) return;
    const sec = clamp(Math.round(Number(val) || 0), 0, 5400);
    sl.musicSec = sec > 0 ? sec : null;   /* пусто/0 — весь слайд */
    save();
    if (i === S.current) musWinReset(i); /* пересчитать окно по новой настройке */
    renderSlides();
    renderStageMusic();
  }

  /* ---------- команды и очки ---------- */

  /* авто-показ таблицы: «Таблица сама на слайдах» — номера слайдов, на
     которых таблица команд включается сама при показе слайда и выключается
     при уходе с него. Ручная кнопка распоряжается независимо от авто. */
  let _scoreAuto = false;   /* таблица сейчас включена автоматически */

  function parseAutoSlides(v) {
    const out = [];
    String(v == null ? '' : v).split(/[,; ]+/).forEach(tok => {
      const n = parseInt(tok, 10);
      if (isFinite(n) && n >= 1 && n <= 9999 && out.indexOf(n) === -1) out.push(n);
    });
    return out.sort((a, b) => a - b);
  }

  function isAutoScoreSlide(i) {
    return !!(S.score.autoSlides && S.score.autoSlides.indexOf(i + 1) !== -1);
  }

  function applyAutoScore() {
    if (!S.slides.length) {
      if (_scoreAuto) {
        _scoreAuto = false;
        if (S.score.show) S.score.show = false;
      }
      return;
    }
    if (isAutoScoreSlide(S.current)) {
      if (!S.score.show) S.score.show = true;
      _scoreAuto = true;
    } else if (_scoreAuto) {
      _scoreAuto = false;
      if (S.score.show) S.score.show = false;
    }
  }

  function teamTotal(t) {
    let sum = 0;
    S.score.rounds.forEach(r => {
      const v = S.score.points[t.id] && S.score.points[t.id][r.id];
      if (isFinite(v)) sum += v;
    });
    return sum;
  }

  /* очки последнего раунда — при равном итоге место решает он:
     у кого больше в последнем раунде, тот и выше */
  function teamLast(t) {
    const rs = S.score.rounds;
    if (!rs.length) return 0;
    const v = S.score.points[t.id] && S.score.points[t.id][rs[rs.length - 1].id];
    return isFinite(v) ? v : 0;
  }

  function pushTeam() {
    S.score.teams.push({ id: uid(), name: 'Команда ' + (S.score.teams.length + 1) });
  }
  function pushRound() {
    S.score.rounds.push({ id: uid(), name: 'Раунд ' + (S.score.rounds.length + 1) });
  }

  function addTeam() {
    pushTeam();
    if (!S.score.rounds.length) pushRound(); /* первая команда — сразу раунд 1 */
    save(); broadcastState(); renderScore();
  }

  function addRound() {
    pushRound();
    save(); broadcastState(); renderScore();
  }

  function delTeam(id) {
    S.score.teams = S.score.teams.filter(t => t.id !== id);
    delete S.score.points[id];
    save(); broadcastState(); renderScore();
  }

  function delRound(id) {
    S.score.rounds = S.score.rounds.filter(r => r.id !== id);
    S.score.teams.forEach(t => { if (S.score.points[t.id]) delete S.score.points[t.id][id]; });
    save(); broadcastState(); renderScore();
  }

  function renameTeam(id, name) {
    const t = S.score.teams.find(x => x.id === id);
    if (!t) return;
    const i = S.score.teams.indexOf(t);
    t.name = String(name || '').trim().slice(0, 80) || ('Команда ' + (i + 1));
    save(); broadcastState(); renderScore();
  }

  function renameRound(id, name) {
    const r = S.score.rounds.find(x => x.id === id);
    if (!r) return;
    const i = S.score.rounds.indexOf(r);
    r.name = String(name || '').trim().slice(0, 40) || ('Раунд ' + (i + 1));
    save(); broadcastState(); renderScore();
  }

  function setPts(teamId, roundId, raw) {
    const v = String(raw == null ? '' : raw).trim().replace(',', '.');
    let num = null;
    if (v !== '') {
      const n = Number(v);
      if (isFinite(n)) num = Math.round(n * 100) / 100;
    }
    if (!S.score.points[teamId]) S.score.points[teamId] = {};
    if (num == null) delete S.score.points[teamId][roundId];
    else S.score.points[teamId][roundId] = num;
    save(); broadcastState(); renderScore();
  }

  function toggleScoreShow() {
    S.score.show = !S.score.show;
    _scoreAuto = false; /* ручное показ/скрытие распоряжается само */
    save(); broadcastState(); renderScore();
  }

  function setScoreBg(bg) {
    S.score.bg = ['slide', 'black', 'custom'].indexOf(bg) !== -1 ? bg : 'slide';
    save(); broadcastState(); renderScore();
  }

  async function updateScoreBgPreview() {
    const on = S.score.bg === 'custom';
    el.lblFileScoreBg.hidden = !on;
    el.scoreBgPreview.hidden = !on;
    if (!on) { el.scoreBgPreview.removeAttribute('src'); return; }
    if (el.scoreBgPreview._seq === S.score.bgSeq && el.scoreBgPreview.src) return;
    try {
      const b = await idbGet('media', 'score-bg');
      if (el.scoreBgPreview._url) { try { URL.revokeObjectURL(el.scoreBgPreview._url); } catch (e) {} }
      if (b) {
        el.scoreBgPreview._url = URL.createObjectURL(b);
        el.scoreBgPreview.src = el.scoreBgPreview._url;
        el.scoreBgPreview.alt = 'Фон таблицы';
      } else {
        el.scoreBgPreview.removeAttribute('src');
      }
      el.scoreBgPreview._seq = S.score.bgSeq;
      /* фон подгрузился — обновляем и предпросмотр таблицы на панели слайдов */
      if (S.score.show && S.score.bg === 'custom') {
        el.prevScoreBg.style.backgroundImage = el.scoreBgPreview._url ? 'url("' + el.scoreBgPreview._url + '")' : '';
      }
    } catch (e) {}
  }

  function renderScore() {
    /* лёгкая часть: кнопка, поле авто-слайдов, предпросмотр — без
       пересборки редактируемой таблицы (не теряет фокус ввода) */
    renderScoreLight();
    /* селект фона */
    const bg = ['slide', 'black', 'custom'].indexOf(S.score.bg) !== -1 ? S.score.bg : 'slide';
    if (el.setScoreBg.value !== bg) el.setScoreBg.value = bg;
    const has = S.score.teams.length > 0;
    el.scoreEmpty.hidden = has;
    el.scoreTable.hidden = !has;
    if (has) {
      let h = '<thead><tr><th class="sc-corner">Команда</th>';
      S.score.rounds.forEach(r => {
        h += '<th class="sc-round"><input data-r="' + esc(r.id) + '" value="' + esc(r.name) + '" title="Название раунда" aria-label="Название раунда">' +
          '<button class="sc-rdel" data-rdel="' + esc(r.id) + '" title="Убрать раунд" aria-label="Убрать раунд">×</button></th>';
      });
      h += '<th class="sc-total-h">Итог</th></tr></thead><tbody>';
      S.score.teams.forEach(t => {
        h += '<tr><td class="sc-team"><input data-t="' + esc(t.id) + '" value="' + esc(t.name || ('Команда ' + (S.score.teams.indexOf(t) + 1))) + '" title="Название команды" aria-label="Название команды">' +
          '<button class="sc-del" data-tdel="' + esc(t.id) + '" title="Убрать команду" aria-label="Убрать команду">×</button></td>';
        S.score.rounds.forEach(r => {
          const v = S.score.points[t.id] && S.score.points[t.id][r.id];
          const filled = v != null && isFinite(v);
          h += '<td><input class="sc-pts' + (filled ? ' has' : '') + '" type="number" step="any" inputmode="numeric" data-t="' + esc(t.id) + '" data-r="' + esc(r.id) + '" value="' + (filled ? v : '') + '" aria-label="Очки: ' + esc(t.name) + ', ' + esc(r.name) + '"></td>';
        });
        h += '<td class="sc-total">' + teamTotal(t) + '</td></tr>';
      });
      h += '</tbody>';
      el.scoreTable.innerHTML = h;
    }
    updateScoreBgPreview();
  }

  /* лёгкая перерисовка состояния таблицы очков: кнопка «Показать на
     экране», поле «Таблица сама на слайдах» и предпросмотр поверх слайда.
     Вызывается и при смене слайда — таблицу команд не пересобираем,
     чтобы не сбивать ввод очков во время квиза */
  function renderScoreLight() {
    el.btnScoreShow.classList.toggle('active', !!S.score.show);
    const lbl = S.score.show ? 'Скрыть на экране' : 'Показать на экране';
    if (el.btnScoreShow.textContent !== lbl) el.btnScoreShow.textContent = lbl;
    const autoTxt = (S.score.autoSlides || []).join(', ');
    if (document.activeElement !== el.setScoreAuto && el.setScoreAuto.value !== autoTxt) {
      el.setScoreAuto.value = autoTxt;
    }
    renderScorePreview();
  }

  /* ---------- таблица очков на предпросмотре пульта ----------
     Та же таблица, что на проекторе: итоги, лидер и фон — текущий слайд
     (затемняется), чёрный или своя картинка. Видна, пока таблица
     показана: вручную или автоматически на выбранном слайде.
     Команды идут по убыванию итога, при равенстве решает
     последний раунд — лидер сверху. */
  function pultScoreTableHtml() {
    const sc = S.score;
    const teams = sc.teams || [];
    const rounds = sc.rounds || [];
    const pts = sc.points || {};
    const ordered = teams.slice().sort((a, b) =>
      teamTotal(b) - teamTotal(a) || teamLast(b) - teamLast(a)); /* по убыванию итога, при равенстве — по последнему раунду */
    /* места: при равных итоге и последнем раунде место общее (1, 1, 3) */
    const places = [];
    let prevTot = null, prevLast = null, prevPlace = 0;
    ordered.forEach((t, i) => {
      const tot = teamTotal(t);
      const last = teamLast(t);
      if (tot !== prevTot || last !== prevLast) { prevPlace = i + 1; prevTot = tot; prevLast = last; }
      places.push(prevPlace);
    });
    let max = -Infinity;
    teams.forEach(t => { max = Math.max(max, teamTotal(t)); });
    let h = '<table><thead><tr><th class="sb-place-h">#</th><th class="sb-corner">Команда</th>';
    rounds.forEach(r => { h += '<th>' + esc(r.name) + '</th>'; });
    h += '<th class="sb-total-h">Итог</th></tr></thead><tbody>';
    if (ordered.length) {
      ordered.forEach((t, oi) => {
        const total = teamTotal(t);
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
    return h + '</tbody></table>';
  }

  function renderScorePreview() {
    const on = !!S.score.show;
    el.prevScore.classList.toggle('on', on);
    if (!on) return;
    const bg = ['slide', 'black', 'custom'].indexOf(S.score.bg) !== -1 ? S.score.bg : 'slide';
    if (el.prevScore.dataset.bg !== bg) el.prevScore.dataset.bg = bg;
    if (bg === 'custom') {
      const u = el.scoreBgPreview._url;
      el.prevScoreBg.style.backgroundImage = u ? 'url("' + u + '")' : '';
    } else {
      el.prevScoreBg.style.backgroundImage = '';
    }
    el.prevScoreTable.innerHTML = pultScoreTableHtml();
    requestAnimationFrame(fitPrevScoreTable); /* после отрисовки — ужать под превью */
  }

  /* автоподгон таблицы предпросмотра — как на проекторе: шрифт сжимается,
     пока всё не влезет, плюс ручной множитель с пульта */
  function fitPrevScoreTable() {
    if (!S.score.show) return;
    const manual = clamp(Number(S.score.scale) || 100, 40, 200) / 100;
    el.prevScoreTable.style.setProperty('--sbs', String(manual));
    const tbl = el.prevScoreTable.querySelector('table');
    if (!tbl) return;
    const cs = getComputedStyle(el.prevScoreTable);
    const availW = el.prevScoreTable.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    const availH = el.prevScoreTable.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
    for (let k = 0; k < 3; k++) {
      const w = tbl.offsetWidth, h = tbl.offsetHeight;
      if (w <= 0 || h <= 0 || (w <= availW && h <= availH)) break;
      const cur = parseFloat(el.prevScoreTable.style.getPropertyValue('--sbs')) || manual;
      const s = Math.max(0.25, cur * Math.min(availW / w, availH / h));
      el.prevScoreTable.style.setProperty('--sbs', String(s));
      if (Math.abs(s - cur) < 0.004) break;
    }
  }
  window.addEventListener('resize', () => {
    if (S.score.show) requestAnimationFrame(fitPrevScoreTable);
  });

  function renderMusic() {
    const qt = _qActive ? S.qmusic.find(x => x.id === _qTrackId) : null;
    const t = qt || S.music[S.musicIdx];
    el.musicName.textContent = t ? t.name : (S.music.length || S.qmusic.length ? 'Трек не выбран' : 'Плейлист пуст');
    if (!t || audio.paused) {
      el.btnPlay.innerHTML = ICONS.play;
      el.btnPlay.setAttribute('aria-label', 'Воспроизвести');
    } else {
      el.btnPlay.innerHTML = ICONS.pause;
      el.btnPlay.setAttribute('aria-label', 'Пауза');
    }
    if (qt) el.musicSub.textContent = qSubText();
    else if (_qBuzzT) el.musicSub.textContent = 'зумер · после него включается музыка плейлиста';
    else if (!t) el.musicSub.textContent = 'добавьте mp3 — будут играть по кругу';
    else el.musicSub.textContent = 'трек ' + (S.musicIdx + 1) + ' из ' + S.music.length;
    const list = el.musicList;
    list.innerHTML = '';
    S.music.forEach((tr, i) => {
      const row = document.createElement('div');
      row.className = 'm-row' + (i === S.musicIdx ? ' cur' : '');
      row.dataset.i = i;
      row.title = tr.name;
      row.innerHTML = '<span class="m-idx">' + (i === S.musicIdx ? '♪' : (i + 1)) + '</span>' +
        '<span class="m-name">' + esc(tr.name) + '</span>' +
        '<button class="m-del" title="Убрать трек" aria-label="Убрать трек">×</button>';
      list.appendChild(row);
    });
    renderSeek();
  }

  /* список музыки вопросов: клик — назначить на текущий слайд */
  function renderQmusic() {
    const list = el.qmusicList;
    list.innerHTML = '';
    const cur = S.slides[S.current];
    S.qmusic.forEach(tr => {
      const assigned = !!(cur && cur.qmusicId === tr.id);
      const row = document.createElement('div');
      row.className = 'm-row' + (assigned ? ' cur' : '');
      row.dataset.id = tr.id;
      row.title = 'Назначить музыкой вопроса на текущий слайд' + (assigned ? ' (ещё клик — снять)' : '');
      row.innerHTML = '<span class="m-idx">' + (assigned ? 'Q' : '') + '</span>' +
        '<span class="m-name">' + esc(tr.name) + '</span>' +
        '<button class="m-del" title="Убрать трек" aria-label="Убрать трек">×</button>';
      list.appendChild(row);
    });
  }

  function delQTrack(id) {
    const i = S.qmusic.findIndex(t => t.id === id);
    if (i < 0) return;
    idbDel('music', id).catch(() => {});
    S.qmusic.splice(i, 1);
    S.slides.forEach(sl => { if (sl.qmusicId === id) sl.qmusicId = null; });
    if (_qTrackId === id) {
      _qActive = false;
      _qTrackId = null;
      if (!audio.paused) audio.pause();
      audio.removeAttribute('src');
      audio._trackKey = null;
    }
    save();
    renderQmusic(); renderSlides(); renderStageMusic(); renderMusic();
  }

  /* ---------- фоновая музыка: играет всегда, независимо от слайдов и таймера.
     Пока звучит музыка слайда или вопроса — замолкает (плавно), возвращается,
     когда её выключают; громкость своя. Кнопки те же, что в блоке «Музыка»:
     старт/пауза, соседние треки, перемотка −10/+10 с и полоса позиции. */
  const bgAudio = new Audio();
  bgAudio.preload = 'auto';
  bgAudio.volume = clamp(S.settings.bgmVol != null ? S.settings.bgmVol : 0.3, 0, 1);
  let bgmURL = null;
  let _bgDuck = 1;        /* множитель приглушения (1 — обычная громкость, 0 — замолкает под музыку) */
  let _bgDuckIv = null;
  let _bgTryT = 0;        /* автозапуск сдерживается браузером — пробуем не чаще раза в секунду */
  let _bgmMan = false;    /* вручную поставлено на паузу — автозапуск не будит */

  function bgmVolNow() { return clamp(S.settings.bgmVol != null ? S.settings.bgmVol : 0.3, 0, 1) * _bgDuck; }

  bgAudio.addEventListener('ended', () => {
    if (!S.bgm.length) return;
    S.bgmIdx = (S.bgmIdx + 1) % S.bgm.length;
    save();
    loadBgmTrack(true);
  });
  bgAudio.addEventListener('play', renderBgm);
  bgAudio.addEventListener('pause', renderBgm);
  bgAudio.addEventListener('timeupdate', renderBgmSeek);
  bgAudio.addEventListener('loadedmetadata', renderBgmSeek);

  async function loadBgmTrack(autoplay) {
    const t = S.bgm[S.bgmIdx];
    if (!t) {
      bgAudio.removeAttribute('src');
      try { bgAudio.load(); } catch (e) {}
      renderBgm();
      return;
    }
    let b = null;
    try { b = await idbGet('music', t.id); } catch (e) {}
    if (!b) { renderBgm(); return; }
    if (bgmURL) { try { URL.revokeObjectURL(bgmURL); } catch (e) {} }
    bgmURL = URL.createObjectURL(b);
    bgAudio.src = bgmURL;
    renderBgm();
    if (autoplay) fadePlay(bgAudio, bgmVolNow);
  }

  function renderBgm() {
    const t = S.bgm[S.bgmIdx];
    el.bgmName.textContent = t ? t.name : (S.bgm.length ? 'Трек не выбран' : 'Треки не добавлены');
    if (!t) el.bgmSub.textContent = 'фон звучит поверх всего — слайдов, отсчёта и зумера; замолкает, пока играет музыка слайда или вопроса';
    else el.bgmSub.textContent = (bgAudio.paused ? 'пауза · ' : 'играет · ') + 'трек ' + (S.bgmIdx + 1) + ' из ' + S.bgm.length;
    if (!t || bgAudio.paused) {
      el.bgmPlay.innerHTML = ICONS.play;
      el.bgmPlay.setAttribute('aria-label', 'Воспроизвести');
    } else {
      el.bgmPlay.innerHTML = ICONS.pause;
      el.bgmPlay.setAttribute('aria-label', 'Пауза');
    }
    const list = el.bgmList;
    list.innerHTML = '';
    S.bgm.forEach((tr, i) => {
      const row = document.createElement('div');
      row.className = 'm-row' + (i === S.bgmIdx ? ' cur' : '');
      row.dataset.i = i;
      row.title = tr.name;
      row.innerHTML = '<span class="m-idx">' + (i === S.bgmIdx ? '♪' : (i + 1)) + '</span>' +
        '<span class="m-name">' + esc(tr.name) + '</span>' +
        '<button class="m-del" title="Убрать трек" aria-label="Убрать трек">×</button>';
      list.appendChild(row);
    });
    renderBgmSeek();
  }

  /* старт/пауза фона: пауза ручная — автозапуск её уважает; старт будит
     и общий выключатель «Играет всегда» */
  function bgmToggle() {
    if (!S.bgm.length) { toast('Сначала добавьте фоновые треки'); return; }
    if (bgAudio._fadeDir === 'out') { fadePlay(bgAudio, bgmVolNow); return; } /* догасить — продолжаем */
    if (!bgAudio.paused) {
      _bgmMan = true;
      fadeStop(bgAudio, bgmVolNow);
      renderBgm();
      return;
    }
    _bgmMan = false;
    if (!S.settings.bgmOn) {
      S.settings.bgmOn = true;
      el.setBgmOn.checked = true;
      save();
    }
    if (!bgAudio.src) { loadBgmTrack(true); return; }
    fadePlay(bgAudio, bgmVolNow);
  }

  /* соседний трек фона — состояние воспроизведения сохраняется */
  function bgmSwitch(d) {
    if (!S.bgm.length) return;
    const wasPlaying = !bgAudio.paused && bgAudio._fadeDir !== 'out';
    S.bgmIdx = (S.bgmIdx + d + S.bgm.length) % S.bgm.length;
    save();
    loadBgmTrack(wasPlaying);
  }

  /* ---------- перемотка фона: полоса позиции и кнопки −10/+10 с ---------- */
  let _bgSeekHold = false;

  function renderBgmSeek() {
    const d = bgAudio.duration;
    const ok = !!(bgAudio.src && isFinite(d) && d > 0);
    el.bgmSeekRange.disabled = !ok;
    el.bgmSeekBack.disabled = el.bgmSeekFwd.disabled = !bgAudio.src;
    if (!ok) {
      el.bgmSeekTime.textContent = '--:-- / --:--';
      if (!_bgSeekHold) el.bgmSeekRange.value = '0';
      return;
    }
    if (!_bgSeekHold && document.activeElement !== el.bgmSeekRange) {
      el.bgmSeekRange.value = String(Math.round(bgAudio.currentTime / d * 1000));
    }
    el.bgmSeekTime.textContent = fmtTime(bgAudio.currentTime * 1000) + ' / ' + fmtTime(d * 1000);
  }

  function bgmSeekBy(sec) {
    const d = bgAudio.duration;
    if (!bgAudio.src || !isFinite(d) || d <= 0) return;
    bgAudio.currentTime = clamp(bgAudio.currentTime + sec, 0, Math.max(0, d - 0.05));
    renderBgmSeek();
  }

  el.bgmSeekRange.addEventListener('pointerdown', () => { _bgSeekHold = true; });
  window.addEventListener('pointerup', () => { _bgSeekHold = false; });
  el.bgmSeekRange.addEventListener('input', () => {
    const d = bgAudio.duration;
    if (!isFinite(d) || d <= 0) return;
    _bgSeekHold = true;
    bgAudio.currentTime = clamp(Number(el.bgmSeekRange.value) / 1000 * d, 0, Math.max(0, d - 0.05));
    el.bgmSeekTime.textContent = fmtTime(bgAudio.currentTime * 1000) + ' / ' + fmtTime(d * 1000);
  });
  el.bgmSeekRange.addEventListener('change', () => { _bgSeekHold = false; });
  el.bgmSeekRange.addEventListener('keyup', () => { _bgSeekHold = false; });
  el.bgmSeekBack.addEventListener('click', () => bgmSeekBy(-10));
  el.bgmSeekFwd.addEventListener('click', () => bgmSeekBy(10));
  el.bgmPlay.addEventListener('click', bgmToggle);
  el.bgmPrevTrack.addEventListener('click', () => bgmSwitch(-1));
  el.bgmNextTrack.addEventListener('click', () => bgmSwitch(1));

  /* плавное замолкание/возврат фона под основную музыку */
  function bgmDuckSet(want) {
    if (want === _bgDuck) return;
    const from = _bgDuck;
    _bgDuck = want;
    if (_bgDuckIv) { clearInterval(_bgDuckIv); _bgDuckIv = null; }
    if (bgAudio._fadeIv) return; /* плавный вход/затухание сами учтут приглушение */
    const vol = clamp(S.settings.bgmVol != null ? S.settings.bgmVol : 0.3, 0, 1);
    const t0 = Date.now();
    _bgDuckIv = setInterval(() => {
      const k = Math.min(1, (Date.now() - t0) / 350);
      bgAudio.volume = clamp(vol * (from + (want - from) * k), 0, 1);
      if (k >= 1) { clearInterval(_bgDuckIv); _bgDuckIv = null; }
    }, 40);
  }

  /* вызывается из общего 200-мс цикла */
  function bgmTick() {
    /* приглушение отслеживает основную музыку всегда — даже когда фон выключен,
       чтобы после включения не осталась устаревшая тишина; пока зумер после
       песни вопроса ещё звучит, фон тоже молчит — плейлист вот-вот включится */
    bgmDuckSet(!audio.paused || !!_qBuzzT ? 0 : 1);
    const on = !!S.settings.bgmOn && S.bgm.length > 0;
    if (!on) {
      fadeStop(bgAudio, bgmVolNow, 2); /* общий выключатель — фон плавно затухает */
      return;
    }
    if (!bgAudio.src) { loadBgmTrack(true); return; }
    if (bgAudio.paused && !_bgmMan && Date.now() - _bgTryT > 900) {
      _bgTryT = Date.now();
      fadePlay(bgAudio, bgmVolNow);
    }
  }

  /* ---------- шина: приём ---------- */
  let lastDispHb = 0;
  onBus(m => {
    if (m.type === 'hello') {
      broadcastState();
    } else if (m.type === 'hb') {
      lastDispHb = Date.now();
      renderConn();
      /* экран сообщил размер своего окна — подгоняем мини-таймер предпросмотра */
      if (m.vw > 0 && m.vw !== _dispW) { _dispW = m.vw; renderTimer(); }
    } else if (m.type === 'needImage' && m.id) {
      idbGet('slides', m.id)
        .then(b => (b ? b.arrayBuffer() : null))
        .then(buf => { if (buf) sendBus({ type: 'image', id: m.id, buf }); })
        .catch(() => {});
    } else if (m.type === 'needPayload' && m.id) {
      idbGet('slides', m.id)
        .then(b => (b ? b.arrayBuffer() : null))
        .then(buf => { if (buf) sendBus({ type: 'payload', id: m.id, buf }); })
        .catch(() => {});
    } else if (m.type === 'needMedia' && m.id) {
      idbGet('media', m.id)
        .then(b => b ? b.arrayBuffer().then(buf => sendBus({ type: 'media', id: m.id, buf, mime: b.type || '' })) : null)
        .catch(() => {});
    }
  });

  /* ---------- события ---------- */
  el.filePdf.addEventListener('change', () => {
    const files = Array.prototype.slice.call(el.filePdf.files || []);
    el.filePdf.value = '';
    handleFiles(files);
  });

  el.btnDemo.addEventListener('click', async () => {
    el.btnDemo.disabled = true;
    try {
      const items = await makeDemoSlides();
      await addSlides(items);
      toast('Демо-слайды добавлены');
    } catch (e) { toast('Не удалось создать демо-слайды', 'err'); }
    el.btnDemo.disabled = false;
  });

  let clearArm = null;
  el.btnClear.addEventListener('click', () => {
    if (clearArm) {
      clearTimeout(clearArm); clearArm = null;
      el.btnClear.textContent = 'Очистить всё';
      el.btnClear.classList.remove('arm');
      doClearAll();
      return;
    }
    el.btnClear.textContent = 'Точно?';
    el.btnClear.classList.add('arm');
    clearArm = setTimeout(() => {
      clearArm = null;
      el.btnClear.textContent = 'Очистить всё';
      el.btnClear.classList.remove('arm');
    }, 3000);
  });

  function doClearAll() {
    stopFade(audio); stopFade(bgAudio);
    audio.pause();
    if (trackURL) { try { URL.revokeObjectURL(trackURL); } catch (e) {} trackURL = null; }
    bgAudio.pause();
    if (bgmURL) { try { URL.revokeObjectURL(bgmURL); } catch (e) {} bgmURL = null; }
    bgAudio.removeAttribute('src');
    try { bgAudio.load(); } catch (e) {}
    _bgmMan = false;                          /* фон: ручная пауза сброшена */
    forgetCustomBuzz();                     /* свой звук зумера тоже стёрт из хранилища */
    if (S.settings.buzzKind === 'custom') S.settings.buzzKind = 'alarm';
    S.slides.forEach(s => dropThumb(s.id));
    idbClear('slides').catch(() => {});
    idbClear('music').catch(() => {});
    idbClear('media').catch(() => {});
    if (typeof clearPayloadCache === 'function') clearPayloadCache();
    Array.prototype.forEach.call(el.slidesList.children, destroyRow);
    if (thumbIO) thumbIO.disconnect();
    if (curDomHandle) { curDomHandle.destroy(); curDomHandle = null; }
    S.slides = []; S.music = []; S.musicIdx = 0; S.current = 0; S.blackout = false; S.animStep = 0;
    S.qmusic = []; S.bgm = []; S.bgmIdx = 0;
    _qActive = false; _qTrackId = null; _qDoneId = null; _musFree = false;
    cancelQBuzz(); /* и отложенный старт плейлиста — тоже очищен */
    selIds.clear(); _lastCheckI = -1;
    audio.removeAttribute('src'); audio._trackKey = null;
    S.score = freshScore();
    _scoreAuto = false;
    _musSig = null;
    musWinReset(0);
    syncCurrent(true);
    save(); broadcastState();
    renderSettings();
    renderSlides(); renderStage(); renderMusic(); renderScore(); renderQmusic(); renderBgm();
    toast('Всё очищено');
  }

  el.slidesList.addEventListener('click', e => {
    const row = e.target.closest('.slide-row');
    if (!row) return;
    const i = Number(row.dataset.i);
    if (e.target.classList.contains('s-del')) { deleteSlide(i); return; }
    if (e.target.classList.contains('s-check')) {
      const sl = S.slides[i];
      if (!sl) return;
      if (e.shiftKey && _lastCheckI >= 0 && _lastCheckI !== i) {
        const a = Math.min(_lastCheckI, i), b = Math.max(_lastCheckI, i);
        for (let k = a; k <= b; k++) { const s2 = S.slides[k]; if (s2) selIds.add(s2.id); }
      } else if (selIds.has(sl.id)) {
        selIds.delete(sl.id);
      } else {
        selIds.add(sl.id);
      }
      _lastCheckI = i;
      renderSlides();
      return;
    }
    if (e.target.classList.contains('s-sec') || e.target.classList.contains('s-music')) return;
    if (e.target.closest('.thumb')) { openPv(i); return; } /* миниатюра — предпросмотр, не переключая проектор */
    goto(i);
  });

  el.slidesList.addEventListener('change', e => {
    const row = e.target.closest('.slide-row');
    if (!row) return;
    if (e.target.classList.contains('s-check')) return; /* выбор — в обработчике клика */
    if (e.target.classList.contains('s-music')) {
      setSlideMusic(Number(row.dataset.i), e.target.value);
      return;
    }
    if (!e.target.classList.contains('s-sec')) return;
    setSlideSec(Number(row.dataset.i), e.target.value);
  });

  function setSlideSec(i, val) {
    const sl = S.slides[i];
    if (!sl) return;
    const sec = clamp(Math.round(Number(val) || 0), 0, 5400);
    sl.timerSec = sec;
    if (i === S.current) {
      if (sec <= 0) S.timer = { durSec: 0, remainMs: 0, running: false, endAt: 0 };
      else S.timer = { durSec: sec, remainMs: sec * 1000, running: false, endAt: 0 };
    }
    save(); broadcastState(); renderTimer();
    const row = el.slidesList.querySelector('.slide-row[data-i="' + i + '"] .s-sec');
    if (row && Number(row.value) !== sec) row.value = sec;
  }

  /* ---------- применение настроек к нескольким слайдам сразу ----------
     Пока отмечены галочками — применяется ко всем выбранным, без выбора —
     к текущему слайду (как раньше). */
  function setSlideSecMany(val) {
    const targets = targetSlides();
    if (!targets.length) return;
    const sec = clamp(Math.round(Number(val) || 0), 0, 5400);
    const cur = S.slides[S.current];
    let touchedCur = false;
    targets.forEach(sl => {
      sl.timerSec = sec;
      if (cur && cur.id === sl.id) touchedCur = true;
    });
    if (touchedCur) {
      if (sec <= 0) S.timer = { durSec: 0, remainMs: 0, running: false, endAt: 0 };
      else S.timer = { durSec: sec, remainMs: sec * 1000, running: false, endAt: 0 };
    }
    save(); broadcastState();
    renderSlides(); renderTimer();
    toast('Таймер «' + (sec > 0 ? sec + ' с' : 'без таймера') + '» — применено к ' + targets.length + ' слайд(ам)');
  }

  function setSlideMusicMany(val) {
    const targets = targetSlides();
    if (!targets.length) return;
    const v = val || null;
    const cur = S.slides[S.current];
    let touchedCur = false;
    targets.forEach(sl => {
      sl.musicId = v;
      if (cur && cur.id === sl.id) touchedCur = true;
    });
    save();
    if (touchedCur) {
      musWinReset(S.current);
      if (S.settings.musicByTimer) {
        if (S.timer.running || _musFree) syncMusic();
      } else applySlideMusic(S.current);
    }
    renderSlides(); renderStageMusic();
    toast('Музыка слайда — ' + targets.length + ' слайд(ов)');
  }

  function setSlideQMusicMany(val) {
    const targets = targetSlides();
    if (!targets.length) return;
    const v = val || null;
    const cur = S.slides[S.current];
    let touchedCur = false;
    targets.forEach(sl => {
      sl.qmusicId = v;
      if (cur && cur.id === sl.id) touchedCur = true;
    });
    save();
    if (touchedCur) {
      _qDoneId = null;
      musWinReset(S.current);
      if (S.settings.musicByTimer) {
        if (S.timer.running || _musFree) syncMusic();
      } else applySlideMusic(S.current);
    }
    renderSlides(); renderStageMusic(); renderQmusic();
    toast('Музыка вопроса — ' + targets.length + ' слайд(ов)');
  }

  function setSlideMusicSecMany(val) {
    const targets = targetSlides();
    if (!targets.length) return;
    const sec = clamp(Math.round(Number(val) || 0), 0, 5400);
    const cur = S.slides[S.current];
    let touchedCur = false;
    targets.forEach(sl => {
      sl.musicSec = sec > 0 ? sec : null;
      if (cur && cur.id === sl.id) touchedCur = true;
    });
    save();
    if (touchedCur) musWinReset(S.current);
    renderSlides(); renderStageMusic();
    toast(sec > 0
      ? 'Музыка играет ' + sec + ' с — ' + targets.length + ' слайд(ов)'
      : 'Музыка — весь слайд, ' + targets.length + ' слайд(ов)');
  }

  function deleteSelected() {
    if (!selIds.size) return;
    const n = selIds.size;
    const prevCurId = S.slides[S.current] ? S.slides[S.current].id : null;
    const keep = [];
    S.slides.forEach(sl => {
      if (selIds.has(sl.id)) {
        idbDel('slides', sl.id).catch(() => {});
        dropThumb(sl.id);
      } else keep.push(sl);
    });
    S.slides = keep;
    selIds.clear();
    _lastCheckI = -1;
    syncCurrent(S.current >= S.slides.length);
    if (!S.slides.length) { S.current = 0; S.timer = { durSec: 0, remainMs: 0, running: false, endAt: 0 }; }
    const nowCur = S.slides[S.current];
    if (nowCur && nowCur.id !== prevCurId) {
      _musFree = false;
      _qDoneId = null;
      cancelQBuzz(); /* слайд сменился — новый зумер и новая музыка */
      applySlideMusic(S.current);
      S.animStep = nowCur.steps || 0;
    } else if (!nowCur) {
      S.animStep = 0;
    }
    save(); broadcastState();
    renderSlides(); renderStage();
    renderScoreLight(); /* авто-слайды могли сдвинуться — предпросмотр тоже */
    toast('Удалено слайдов: ' + n);
  }

  function deleteSlide(i) {
    const sl = S.slides[i];
    if (!sl) return;
    const prevCurId = S.slides[S.current] ? S.slides[S.current].id : null;
    idbDel('slides', sl.id).catch(() => {});
    dropThumb(sl.id);
    selIds.delete(sl.id);
    S.slides.splice(i, 1);
    if (S.current > i) S.current--;
    syncCurrent(S.current >= S.slides.length);
    if (!S.slides.length) { S.current = 0; S.timer = { durSec: 0, remainMs: 0, running: false, endAt: 0 }; }
    const nowCur = S.slides[S.current];
    if (nowCur && nowCur.id !== prevCurId) {
      _musFree = false;
      _qDoneId = null;   /* фактически сменился слайд — вопрос заново */
      cancelQBuzz();     /* и зумер со старым стартом плейлиста — отменён */
      applySlideMusic(S.current);
      S.animStep = nowCur.steps || 0;
    } else if (!nowCur) {
      S.animStep = 0;
    }
    save(); broadcastState();
    renderSlides(); renderStage();
    renderScoreLight();
  }

  el.btnPrev.addEventListener('click', prevOrStep);
  el.btnNext.addEventListener('click', nextOrStep);

  el.btnStart.addEventListener('click', timerToggle);
  el.btnReset.addEventListener('click', timerReset);
  el.btnMinus.addEventListener('click', () => timerAdj(-30));
  el.btnPlus.addEventListener('click', () => timerAdj(30));

  el.secInput.addEventListener('change', () => setSlideSecMany(el.secInput.value));

  el.chips.forEach(b => b.addEventListener('click', () => setSlideSecMany(b.dataset.sec)));
  el.btnAll.addEventListener('click', () => {
    if (!S.slides.length) return;
    const sec = S.slides[S.current] ? (S.slides[S.current].timerSec != null ? S.slides[S.current].timerSec : S.settings.defaultSec) : S.settings.defaultSec;
    S.slides.forEach(sl => { sl.timerSec = sec; });
    if (S.slides[S.current]) {
      if (sec <= 0) S.timer = { durSec: 0, remainMs: 0, running: false, endAt: 0 };
      else S.timer = { durSec: sec, remainMs: sec * 1000, running: false, endAt: 0 };
    }
    save(); broadcastState();
    renderSlides(); renderTimer();
    toast('Таймер «' + (sec > 0 ? sec + ' с' : 'без таймера') + '» применён ко всем слайдам');
  });

  el.btnBlackout.addEventListener('click', () => {
    S.blackout = !S.blackout;
    save(); broadcastState(); renderStage();
  });

  el.fileMusic.addEventListener('change', async () => {
    const files = Array.prototype.slice.call(el.fileMusic.files || []);
    el.fileMusic.value = '';
    if (!files.length) return;
    let first = S.music.length === 0;
    for (const f of files) {
      const id = uid();
      try { await idbPut('music', id, f); } catch (e) { toast('Трек не сохранён: ' + f.name, 'err'); continue; }
      S.music.push({ id: id, name: f.name });
    }
    save(); renderMusic();
    renderSlides(); renderStageMusic();
    if (first && S.music.length) loadTrack(false);
    toast('Треков в плейлисте: ' + S.music.length);
  });

  el.btnPlay.addEventListener('click', musicToggle);
  el.btnPrevTrack.addEventListener('click', () => switchTrack(-1));
  el.btnNextTrack.addEventListener('click', () => switchTrack(1));
  el.btnPrevTrack.innerHTML = ICONS.prev;   /* значки соседних треков — из общего набора */
  el.btnNextTrack.innerHTML = ICONS.next;
  el.bgmPrevTrack.innerHTML = ICONS.prev;
  el.bgmNextTrack.innerHTML = ICONS.next;
  el.vol.addEventListener('input', () => {
    S.settings.volume = el.vol.value / 100;
    if (!audio._fadeIv) audio.volume = S.settings.volume;
    save();
  });

  /* ---------- музыка вопросов: загрузка, список, назначение ---------- */
  el.fileQMusic.addEventListener('change', async () => {
    const files = Array.prototype.slice.call(el.fileQMusic.files || []);
    el.fileQMusic.value = '';
    if (!files.length) return;
    let n = 0;
    for (const f of files) {
      const id = uid();
      try { await idbPut('music', id, f); S.qmusic.push({ id: id, name: f.name }); n++; }
      catch (e) { toast('Трек не сохранён: ' + f.name, 'err'); }
    }
    save(); renderQmusic(); renderStageMusic();
    toast('Музыка вопросов: добавлено ' + n + ', всего ' + S.qmusic.length);
  });

  el.qmusicList.addEventListener('click', e => {
    const row = e.target.closest('.m-row');
    if (!row) return;
    const id = row.dataset.id;
    if (e.target.classList.contains('m-del')) { delQTrack(id); return; }
    const cur = S.slides[S.current];
    if (!cur) return;
    setSlideQMusic(S.current, cur.qmusicId === id ? '' : id); /* повторный клик — снять */
  });

  /* музыка вопроса текущего слайда — селект под таймером */
  el.qMusic.addEventListener('change', () => setSlideQMusicMany(el.qMusic.value));

  /* ---------- фоновая музыка: события ---------- */
  el.fileBgm.addEventListener('change', async () => {
    const files = Array.prototype.slice.call(el.fileBgm.files || []);
    el.fileBgm.value = '';
    if (!files.length) return;
    let n = 0;
    for (const f of files) {
      const id = uid();
      try { await idbPut('music', id, f); S.bgm.push({ id: id, name: f.name }); n++; }
      catch (e) { toast('Трек не сохранён: ' + f.name, 'err'); }
    }
    save(); renderBgm();
    toast('Фоновая музыка: добавлено ' + n + ', всего ' + S.bgm.length);
  });

  el.setBgmOn.addEventListener('change', () => {
    S.settings.bgmOn = el.setBgmOn.checked;
    if (S.settings.bgmOn) _bgmMan = false; /* общий выключатель снова будит фон */
    save();
    bgmTick();
  });

  el.bgmVol.addEventListener('input', () => {
    S.settings.bgmVol = Number(el.bgmVol.value) / 100;
    if (!bgAudio._fadeIv && !bgAudio.paused) bgAudio.volume = bgmVolNow();
    save();
  });

  el.bgmList.addEventListener('click', e => {
    const row = e.target.closest('.m-row');
    if (!row) return;
    const i = Number(row.dataset.i);
    if (e.target.classList.contains('m-del')) {
      const tr = S.bgm[i];
      if (!tr) return;
      idbDel('music', tr.id).catch(() => {});
      S.bgm.splice(i, 1);
      if (S.bgmIdx >= S.bgm.length) S.bgmIdx = Math.max(0, S.bgm.length - 1);
      if (i === S.bgmIdx || !S.bgm.length) loadBgmTrack(S.settings.bgmOn && !bgAudio.paused);
      save(); renderBgm();
      return;
    }
    S.bgmIdx = i;
    save();
    loadBgmTrack(true);
  });

  el.musicList.addEventListener('click', e => {
    const row = e.target.closest('.m-row');
    if (!row) return;
    const i = Number(row.dataset.i);
    if (e.target.classList.contains('m-del')) {
      const tr = S.music[i];
      if (!tr) return;
      idbDel('music', tr.id).catch(() => {});
      S.music.splice(i, 1);
      if (S.musicIdx >= S.music.length) S.musicIdx = Math.max(0, S.music.length - 1);
      S.slides.forEach(sl => { if (sl.musicId === tr.id) sl.musicId = null; });
      if (i === S.musicIdx || !S.music.length) loadTrack(false);
      save(); renderMusic(); renderSlides(); renderStageMusic();
      return;
    }
    S.musicIdx = i;
    save();
    loadTrack(false);
  });

  el.setAuto.addEventListener('change', () => { S.settings.autoStart = el.setAuto.checked; save(); });
  el.setAutoNext.addEventListener('change', () => { S.settings.autoNext = el.setAutoNext.checked; save(); });
  el.setMusicByTimer.addEventListener('change', () => {
    S.settings.musicByTimer = el.setMusicByTimer.checked;
    save();
    if (S.settings.musicByTimer) syncMusic();
    else applySlideMusic(S.current);
  });
  el.setMusicQ.addEventListener('change', () => {
    S.settings.musicQ = el.setMusicQ.checked;
    save();
    if (S.settings.musicQ) {
      _qDoneId = null;        /* включили — вопрос зазвучит заново */
      musWinReset(S.current); /* и срок его звучания — заново */
    }
    if (S.settings.musicByTimer || _musFree) syncMusic();
    else applySlideMusic(S.current);
  });
  el.setFade.addEventListener('input', () => {
    S.settings.fadeSec = clamp(Number(el.setFade.value) || 0, 0, 10);
    el.fadeVal.textContent = S.settings.fadeSec <= 0 ? 'выкл' : S.settings.fadeSec + ' с';
    save();
  });
  el.setTickSec.addEventListener('change', () => {
    S.settings.tickSec = parseInt(el.setTickSec.value, 10) || 0;
    el.setTickSec.value = String(S.settings.tickSec);
    save(); broadcastState();
  });
  el.setSndWhere.addEventListener('change', () => {
    S.settings.soundWhere = el.setSndWhere.value || 'both';
    save(); broadcastState();
  });
  el.setShowTimer.addEventListener('change', () => { S.settings.showTimer = el.setShowTimer.checked; save(); broadcastState(); });
  el.setBuzzer.addEventListener('change', () => { S.settings.buzzer = el.setBuzzer.checked; save(); broadcastState(); });
  el.setBuzzKind.addEventListener('change', () => {
    S.settings.buzzKind = BUZZ_KINDS.indexOf(el.setBuzzKind.value) !== -1 ? el.setBuzzKind.value : 'alarm';
    if (S.settings.buzzKind === 'custom') {
      forgetCustomBuzz();
      ensureCustomBuzz().then(ok => {
        if (!ok) toast('Свой mp3 ещё не загружен — нажмите «+ mp3»; пока звучит запасной сигнал');
      });
    }
    save(); broadcastState();
  });
  el.fileBuzz.addEventListener('change', async () => {
    const f = el.fileBuzz.files && el.fileBuzz.files[0];
    el.fileBuzz.value = '';
    if (!f) return;
    try {
      await idbPut('media', 'buzz-custom', f);
      S.settings.buzzKind = 'custom';
      S.settings.buzzSeq = (Number(S.settings.buzzSeq) || 0) + 1;
      forgetCustomBuzz();
      ensureCustomBuzz();
      save(); renderSettings(); broadcastState();
      toast('Звук зумера: ' + f.name + ' — прозвучит и на пульте, и на проекторе');
    } catch (e) {
      toast('Не удалось сохранить звук: ' + (e && e.message ? e.message : 'ошибка'), 'err');
    }
  });
  el.btnBuzzClr.addEventListener('click', () => {
    idbDel('media', 'buzz-custom').catch(() => {});
    forgetCustomBuzz();
    S.settings.buzzSeq = (Number(S.settings.buzzSeq) || 0) + 1;
    if (S.settings.buzzKind === 'custom') S.settings.buzzKind = 'alarm';
    save(); renderSettings(); broadcastState();
    toast('Свой звук зумера убран — снова встроенный сигнал');
  });
  el.setBuzzVol.addEventListener('input', () => {
    S.settings.buzzVol = Number(el.setBuzzVol.value) / 100;
    el.buzzVolVal.textContent = el.setBuzzVol.value + '%';
    save(); broadcastState();
  });
  el.btnTestBuzz.addEventListener('click', () => playBuzzer(S.settings.buzzKind, S.settings.buzzVol));
  el.setDefault.addEventListener('change', () => {
    S.settings.defaultSec = clamp(Math.round(Number(el.setDefault.value) || 0), 0, 5400);
    el.setDefault.value = S.settings.defaultSec;
    save(); renderSlides(); renderTimer();
  });

  /* ---------- позиция, размер таймера и прогресс-бар ---------- */
  el.posGrid.addEventListener('click', e => {
    const c = e.target.closest('.pos-cell');
    if (!c) return;
    S.settings.timerPos = c.dataset.pos;
    save(); broadcastState(); renderSettings(); renderMiniPill();
  });

  el.setSize.addEventListener('input', () => {
    S.settings.timerSize = clamp(Number(el.setSize.value) || 100, 50, 200);
    el.sizeVal.textContent = S.settings.timerSize + '%';
    save(); broadcastState(); renderMiniPill(); renderTimer();
  });

  /* точный сдвиг таймера на слайде: X — вправо, Y — вниз */
  el.setOx.addEventListener('input', () => {
    S.settings.timerOx = clamp(Math.round(Number(el.setOx.value) || 0), -20, 20);
    el.oxVal.textContent = (S.settings.timerOx > 0 ? '+' : '') + S.settings.timerOx + '%';
    save(); broadcastState(); renderMiniPill();
  });
  el.setOy.addEventListener('input', () => {
    S.settings.timerOy = clamp(Math.round(Number(el.setOy.value) || 0), -20, 20);
    el.oyVal.textContent = (S.settings.timerOy > 0 ? '+' : '') + S.settings.timerOy + '%';
    save(); broadcastState(); renderMiniPill();
  });
  el.btnPosReset.addEventListener('click', () => {
    S.settings.timerOx = 0; S.settings.timerOy = 0;
    save(); broadcastState(); renderSettings(); renderMiniPill();
    toast('Сдвиг таймера сброшен');
  });

  el.setShowProgress.addEventListener('change', () => {
    S.settings.showProgress = el.setShowProgress.checked;
    save(); broadcastState();
  });

  /* ---------- музыка на слайде ---------- */
  el.slideMusic.addEventListener('change', () => setSlideMusicMany(el.slideMusic.value));

  /* срок звучания музыки слайда (музыкальные вопросы) */
  el.slideMusicSec.addEventListener('change', () => setSlideMusicSecMany(el.slideMusicSec.value));
  el.musicSecChips.forEach(b => b.addEventListener('click', () => setSlideMusicSecMany(b.dataset.sec)));
  el.btnMusicSecAllOff.addEventListener('click', () => {
    if (!S.slides.some(sl => sl.musicSec)) return;
    S.slides.forEach(sl => { sl.musicSec = null; });
    musWinReset(S.current);
    save();
    renderSlides(); renderStageMusic();
    toast('Время музыки сброшено — играет весь слайд');
  });

  /* ---------- выбор нескольких слайдов: события ---------- */
  el.btnSelAll.addEventListener('click', () => {
    if (!S.slides.length) return;
    S.slides.forEach(sl => selIds.add(sl.id));
    _lastCheckI = -1;
    renderSlides();
  });
  el.btnSelNone.addEventListener('click', clearSel);
  el.btnSelClear.addEventListener('click', clearSel);
  armLink(el.btnSelDel, 'удалить выбранные', deleteSelected);

  /* ---------- высота списка слайдов ---------- */
  function applySlidesH() {
    const vh = clamp(Number(S.settings.slidesVH) || 52, 20, 95);
    el.slidesList.style.maxHeight = vh + 'vh';
    el.slidesHVal.textContent = vh + '%';
    if (document.activeElement !== el.setSlidesH) el.setSlidesH.value = String(vh);
  }
  el.setSlidesH.addEventListener('input', () => {
    S.settings.slidesVH = clamp(Number(el.setSlidesH.value) || 52, 20, 95);
    applySlidesH();
    save();
  });

  el.btnMusicAllOff.addEventListener('click', () => {
    if (!S.slides.some(sl => sl.musicId)) return;
    S.slides.forEach(sl => { sl.musicId = null; });
    save();
    renderSlides(); renderStageMusic();
    toast('Музыка слайдов сброшена — играет общий плейлист');
  });

  /* ---------- команды и очки: события ---------- */
  el.btnAddTeam.addEventListener('click', addTeam);
  el.btnAddRound.addEventListener('click', addRound);
  el.btnScoreShow.addEventListener('click', toggleScoreShow);
  el.setScoreBg.addEventListener('change', () => setScoreBg(el.setScoreBg.value));
  /* «Таблица сама на слайдах»: номера через запятую — на них таблица
     включается сама при показе слайда и гаснет при уходе с него */
  el.setScoreAuto.addEventListener('change', () => {
    S.score.autoSlides = parseAutoSlides(el.setScoreAuto.value);
    applyAutoScore(); /* текущий слайд может оказаться авто-слайдом — сразу показываем */
    save(); broadcastState();
    renderScoreLight(); renderSlides();
    toast(S.score.autoSlides.length
      ? 'Таблица очков включается сама на слайд' + (S.score.autoSlides.length > 1 ? 'ах' : 'е') + ' ' + S.score.autoSlides.join(', ')
      : 'Авто-показ таблицы очков выключен');
  });
  el.setScoreScale.addEventListener('input', () => {
    S.score.scale = clamp(Math.round(Number(el.setScoreScale.value) || 100), 50, 150);
    el.scoreScaleVal.textContent = S.score.scale + '%';
    save(); broadcastState();
    fitPrevScoreTable(); /* множитель — и на предпросмотре пульта */
  });

  el.scoreTable.addEventListener('change', e => {
    const t = e.target;
    if (!t || !t.dataset) return;
    if (t.classList.contains('sc-pts')) { setPts(t.dataset.t, t.dataset.r, t.value); return; }
    if (t.dataset.t) { renameTeam(t.dataset.t, t.value); return; }
    if (t.dataset.r) { renameRound(t.dataset.r, t.value); }
  });
  el.scoreTable.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.tdel) delTeam(b.dataset.tdel);
    else if (b.dataset.rdel) delRound(b.dataset.rdel);
  });

  el.fileScoreBg.addEventListener('change', async () => {
    const f = el.fileScoreBg.files && el.fileScoreBg.files[0];
    el.fileScoreBg.value = '';
    if (!f) return;
    try {
      await idbPut('media', 'score-bg', f);
      S.score.bg = 'custom';
      S.score.bgSeq++;
      save(); broadcastState(); renderScore();
      toast('Фон таблицы обновлён');
    } catch (e) {
      toast('Не удалось сохранить фон: ' + (e && e.message ? e.message : 'ошибка'), 'err');
    }
  });

  /* ---------- фон проектора: картинка/видео на весь экран ----------
     Пока фон показан, проектор не меняется при переключении слайдов на
     пульте — удобно готовить вопросы за сценой. Файл хранится в
     IndexedDB «media» под ключом bg-media (виден и окну проектора). */
  el.fileBgMedia.addEventListener('change', async () => {
    const f = el.fileBgMedia.files && el.fileBgMedia.files[0];
    el.fileBgMedia.value = '';
    if (!f) return;
    if (!/^(image|video)\//.test(f.type)) { toast('Нужна картинка или видео', 'err'); return; }
    try {
      await idbPut('media', 'bg-media', f);
      S.settings.bgMediaName = f.name;
      S.settings.bgMediaSeq = (S.settings.bgMediaSeq || 0) + 1;
      save(); broadcastState(); renderSettings();
      toast('Фон проектора готов: «' + f.name + '» — нажмите «показать на проекторе»');
    } catch (e) {
      toast('Не удалось сохранить фон: ' + (e && e.message ? e.message : 'ошибка'), 'err');
    }
  });

  el.btnBgMedia.addEventListener('click', () => {
    if (!((S.settings.bgMediaSeq || 0) || S.settings.bgMediaName)) { toast('Сначала загрузите файл фона (+ файл)'); return; }
    S.settings.bgMediaOn = !S.settings.bgMediaOn;
    save(); broadcastState(); renderSettings();
    toast(S.settings.bgMediaOn
      ? 'Фон показан на проекторе — слайды можно готовить, экран не меняется'
      : 'Фон скрыт — проектор снова показывает текущий слайд');
  });

  el.btnBgMediaClr.addEventListener('click', () => {
    S.settings.bgMediaOn = false;
    S.settings.bgMediaName = '';
    S.settings.bgMediaSeq = (S.settings.bgMediaSeq || 0) + 1;
    idbDel('media', 'bg-media').catch(() => {});
    save(); broadcastState(); renderSettings();
    toast('Фон проектора убран');
  });

  /* деструктивные кнопки — с подтверждением «точно?» (как «Очистить всё») */
  function armLink(btn, text, fn) {
    let t = null;
    const reset = () => { clearTimeout(t); t = null; btn.textContent = text; btn.classList.remove('arm'); };
    btn.addEventListener('click', () => {
      if (t) { reset(); fn(); return; }
      btn.textContent = 'точно?';
      btn.classList.add('arm');
      t = setTimeout(reset, 3000);
    });
  }
  armLink(el.btnScoreClearPts, 'очистить очки', () => {
    S.score.points = {};
    save(); broadcastState(); renderScore();
    toast('Очки очищены');
  });
  armLink(el.btnScoreClearAll, 'убрать команды и раунды', () => {
    S.score = freshScore();
    _scoreAuto = false;
    save(); broadcastState(); renderScore();
    toast('Команды и раунды убраны');
  });

  /* ---------- перемещение блоков: свободная раскладка пульта ---------- */
  /* Кнопка «Перемещение блоков» включает режим расстановки: у каждой карточки
     появляется верхняя полоска-ручка (перетаскивание) и нижний уголок размера.
     Положение и размеры сохраняются в localStorage и переживают перезагрузку;
     «вернуть расположение и размеры» (настройки) — сброс. На узких окнах
     (до 1150 px) действует обычная сетка, свободные позиции отключаются. */
  const LAYOUT_KEY = 'quiz-pult-layout-v1';
  const GRID = document.querySelector('.grid');
  const BLOCKS = [
    { id: 'slides', label: 'Слайды' },
    { id: 'stage', label: 'Сцена' },
    { id: 'timer', label: 'Таймер' },
    { id: 'music', label: 'Музыка' },
    { id: 'bgm', label: 'Фоновая музыка' },
    { id: 'settings', label: 'Настройки' },
    { id: 'score', label: 'Команды и очки' }
  ];
  const GRIP_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>';
  let _layDirty = false;      /* блок таскали в текущем сеансе редактирования */
  let _layHadCustom = false;   /* раскладка уже была свободной при входе в режим */

  function blockCard(id) { return GRID.querySelector('.card[data-block="' + id + '"]'); }

  function readLayout() {
    try {
      const p = JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null');
      if (!p || p.v !== 1 || !p.blocks || typeof p.blocks !== 'object') return null;
      const out = {};
      Object.keys(p.blocks).forEach(id => {
        const b = p.blocks[id];
      if (BLOCKS.some(x => x.id === id) && b && isFinite(b.x) && isFinite(b.y) && isFinite(b.w) && b.w > 0)
        out[id] = { x: Math.max(0, Math.round(b.x)), y: Math.max(0, Math.round(b.y)), w: Math.round(b.w),
          h: isFinite(b.h) ? Math.max(150, Math.round(b.h)) : null };
      });
      return Object.keys(out).length ? out : null;
    } catch (e) { return null; }
  }

  function setBlockPos(card, p) {
    card.classList.add('pos-free');
    card.style.left = p.x + 'px';
    card.style.top = p.y + 'px';
    card.style.width = p.w + 'px';
    if (p.h) card.style.height = p.h + 'px';
  }

  /* сетке с абсолютными блоками нужен запас высоты под самый нижний блок */
  function updateGridMinH() {
    if (!GRID.classList.contains('custom')) return;
    const gt = GRID.getBoundingClientRect().top;
    let maxB = 0;
    BLOCKS.forEach(b => {
      const c = blockCard(b.id);
      if (c && c.classList.contains('pos-free')) maxB = Math.max(maxB, c.getBoundingClientRect().bottom - gt);
    });
    GRID.style.minHeight = Math.ceil(maxB + 16) + 'px';
  }

  function saveLayout() {
    if (!GRID.classList.contains('custom')) return;
    const blocks = {};
    BLOCKS.forEach(b => {
      const c = blockCard(b.id);
      if (!c || !c.classList.contains('pos-free')) return;
      blocks[b.id] = { x: Math.round(parseFloat(c.style.left) || 0), y: Math.round(parseFloat(c.style.top) || 0), w: c.offsetWidth,
        h: c.style.height ? Math.round(parseFloat(c.style.height)) : null };
    });
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify({ v: 1, blocks })); } catch (e) {}
  }

  function clearBlockStyles() {
    BLOCKS.forEach(b => {
      const c = blockCard(b.id);
      if (!c) return;
      c.classList.remove('pos-free');
      c.style.left = ''; c.style.top = ''; c.style.width = ''; c.style.height = '';
    });
    GRID.classList.remove('custom');
    GRID.style.minHeight = '';
  }

  /* фиксируем текущие (естественные) положения блоков как абсолютные —
     чтобы при входе в режим редактирования ничего не прыгало */
  function freezeNatural() {
    const gr = GRID.getBoundingClientRect();
    BLOCKS.forEach(b => {
      const c = blockCard(b.id);
      if (!c) return;
      const r = c.getBoundingClientRect();
      setBlockPos(c, { x: Math.round(r.left - gr.left), y: Math.round(r.top - gr.top), w: Math.round(r.width) });
    });
    GRID.classList.add('custom');
    updateGridMinH();
  }

  function applySaved() {
    const L = readLayout();
    if (!L) return false;
    BLOCKS.forEach(b => {
      if (!L[b.id]) return;
      const c = blockCard(b.id);
      if (!c) return;
      setBlockPos(c, L[b.id]);
      if (L[b.id].h) c.style.height = Math.max(L[b.id].h, naturalH(c)) + 'px'; /* не уже содержимого */
    });
    GRID.classList.add('custom');
    updateGridMinH();
    return true;
  }

  /* полоска-ручка (перетаскивание) и уголок размера блока */
  function ensureGrips() {
    if (GRID.querySelector('.block-grip')) return;
    BLOCKS.forEach(b => {
      const c = blockCard(b.id);
      if (!c || c.querySelector('.block-grip')) return;
      const g = document.createElement('div');
      g.className = 'block-grip';
      g.title = 'Перетащите блок в любое место окна';
      g.innerHTML = GRIP_SVG + '<span class="block-grip-name">' + esc(b.label) + '</span>';
      c.insertBefore(g, c.firstChild);
      g.addEventListener('pointerdown', e => startBlockDrag(e, c));
      const rz = document.createElement('div');
      rz.className = 'block-resize';
      rz.title = 'Размер блока: тяните уголок — ширина и высота (высота — не меньше содержимого)';
      c.appendChild(rz);
      rz.addEventListener('pointerdown', e => startBlockResize(e, c));
    });
  }

  function startBlockDrag(e, card) {
    if (!document.body.classList.contains('layout-edit')) return; /* защита на случай остаточной ручки */
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY;
    const ox = parseFloat(card.style.left) || 0, oy = parseFloat(card.style.top) || 0;
    const w = card.offsetWidth;
    card.classList.add('dragging');
    const move = ev => {
      const maxX = Math.max(0, GRID.clientWidth - w);
      const x = clamp(ox + ev.clientX - sx, 0, maxX);
      const y = Math.max(0, oy + ev.clientY - sy);
      card.style.left = x + 'px';
      card.style.top = y + 'px';
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      card.classList.remove('dragging');
      _layDirty = true;
      updateGridMinH();
      saveLayout(); /* сохраняем сразу после каждого переноса */
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  /* естественная высота блока по содержимому при текущей ширине */
  function naturalH(card) {
    const prev = card.style.height;
    card.style.height = 'auto';
    const h = card.offsetHeight;
    card.style.height = prev;
    return h;
  }

  /* уголок размера: ширина — любая (в пределах окна), высота — не меньше содержимого */
  function startBlockResize(e, card) {
    if (!document.body.classList.contains('layout-edit')) return;
    e.preventDefault();
    e.stopPropagation();
    const sx = e.clientX, sy = e.clientY;
    const ox = parseFloat(card.style.left) || 0;
    const sw = card.offsetWidth, sh = card.offsetHeight;
    card.classList.add('dragging');
    const move = ev => {
      const w = clamp(sw + ev.clientX - sx, 220, Math.max(220, GRID.clientWidth - ox));
      card.style.width = w + 'px';
      const wantH = clamp(sh + ev.clientY - sy, 150, 4000);
      card.style.height = Math.max(wantH, naturalH(card)) + 'px';
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      card.classList.remove('dragging');
      _layDirty = true;
      updateGridMinH();
      saveLayout();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  function setEditMode(on) {
    const cur = document.body.classList.contains('layout-edit');
    if (on === cur) return;
    if (on && window.innerWidth <= 1150) { toast('Перемещение блоков — только на широком окне (больше 1150 px)'); return; }
    if (on) {
      _layHadCustom = GRID.classList.contains('custom');
      _layDirty = false;
      if (!_layHadCustom) freezeNatural();
      ensureGrips();
      document.body.classList.add('layout-edit');
      el.btnLayout.classList.add('on');
      el.btnLayout.textContent = 'Закрепить раскладку';
      el.btnLayoutResetTop.hidden = false;
      toast('Тяните блоки за верхнюю полоску, меняйте размеры за нижний уголок');
    } else {
      document.body.classList.remove('layout-edit');
      el.btnLayout.classList.remove('on');
      el.btnLayout.textContent = 'Перемещение блоков';
      el.btnLayoutResetTop.hidden = true;
      if (_layDirty || _layHadCustom) { updateGridMinH(); saveLayout(); }
      else clearBlockStyles(); /* ничего не двигали — остаёмся в обычной сетке */
    }
  }

  function resetLayout() {
    try { localStorage.removeItem(LAYOUT_KEY); } catch (e) {}
    _layDirty = false;
    _layHadCustom = false;
    document.body.classList.remove('layout-edit');
    el.btnLayout.classList.remove('on');
    el.btnLayout.textContent = 'Перемещение блоков';
    el.btnLayoutResetTop.hidden = true;
    clearBlockStyles();
    toast('Раскладка сброшена — расположение и размеры блоков стандартные');
  }

  el.btnLayout.addEventListener('click', () => setEditMode(!document.body.classList.contains('layout-edit')));
  el.btnLayoutReset.addEventListener('click', resetLayout);
  el.btnLayoutResetTop.addEventListener('click', resetLayout);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.body.classList.contains('layout-edit')) setEditMode(false);
  });

  /* окно сузили — не даём блокам вылезать за край, обновляем запас высоты */
  window.addEventListener('resize', () => {
    if (!GRID.classList.contains('custom')) return;
    requestAnimationFrame(() => {
      if (!GRID.classList.contains('custom')) return;
      BLOCKS.forEach(b => {
        const c = blockCard(b.id);
        if (!c || !c.classList.contains('pos-free')) return;
        const maxX = Math.max(0, GRID.clientWidth - c.offsetWidth);
        const x = parseFloat(c.style.left) || 0;
        if (x > maxX) c.style.left = maxX + 'px';
      });
      updateGridMinH();
    });
  });

  function initBlockLayout() { applySaved(); }

  /* ---------- предпросмотр слайдов: окно, не переключающее проектор ----------
     Клик по миниатюре в списке (или кнопка «Предпросмотр», клавиша P)
     открывает окно: стрелки листают слайды, «Показать на проекторе»
     выводит открытый слайд. Пока окно открыто, проектор не переключается. */
  let _pvI = 0;
  let _pvTok = 0;
  let _pvHandle = null;

  function openPv(i) {
    if (!S.slides.length) { toast('Слайдов нет — загрузите презентацию'); return; }
    _pvI = clamp(Number(i) || 0, 0, S.slides.length - 1);
    el.pvModal.hidden = false;
    pvRender();
  }

  function closePv() {
    el.pvModal.hidden = true;
    if (_pvHandle) { _pvHandle.destroy(); _pvHandle = null; }
    _pvTok++; /* отменяем отложенную подгрузку */
  }

  function pvGo(d) {
    if (!S.slides.length) return;
    _pvI = clamp(_pvI + d, 0, S.slides.length - 1);
    pvRender();
  }

  function pvRender() {
    const tok = ++_pvTok;
    const sl = S.slides[_pvI];
    if (!sl) { closePv(); return; }
    el.pvCount.textContent = (_pvI + 1) + ' / ' + S.slides.length;
    const sec = sl.timerSec != null ? sl.timerSec : S.settings.defaultSec;
    el.pvName.innerHTML = esc(sl.name) + ' <span class="pv-sub">· ' + (sec > 0 ? sec + ' с' : 'без таймера') + (sl.qmusicId ? ' · музыка вопроса' : '') + '</span>';
    el.pvEmpty.hidden = true;
    if (sl.kind === 'dom') {
      el.pvImg.hidden = true;
      el.pvImg.removeAttribute('src');
      el.pvDom.hidden = false;
      if (_pvHandle && _pvHandle._forId !== sl.id) { _pvHandle.destroy(); _pvHandle = null; }
      if (!_pvHandle) {
        getSlidePayload(sl.id).then(pl => {
          if (tok !== _pvTok || !pl || el.pvModal.hidden) return;
          _pvHandle = mountDomSlide(pl, el.pvDom, {
            media: pultMedia, noTrans: true, auto: false,
            reveal: (pl.steps || []).length /* показываем слайд целиком, собранным */
          });
          _pvHandle._forId = sl.id;
        }).catch(() => {});
      }
    } else {
      el.pvDom.hidden = true;
      if (_pvHandle) { _pvHandle.destroy(); _pvHandle = null; }
      el.pvImg.hidden = false;
      thumbOf(sl.id).then(u => { if (tok === _pvTok && u && !el.pvModal.hidden) el.pvImg.src = u; });
    }
  }

  function pvShowNow() {
    if (!S.slides.length) return;
    const i = _pvI;
    closePv();
    goto(i); /* обычный выбор слайда: таймер, музыка, экран — как при клике по строке */
  }

  el.btnSlidePrev.addEventListener('click', () => openPv(S.current));
  el.pvPrev.addEventListener('click', () => pvGo(-1));
  el.pvNext.addEventListener('click', () => pvGo(1));
  el.pvShow.addEventListener('click', pvShowNow);
  el.pvClose.addEventListener('click', closePv);
  el.pvModal.addEventListener('click', e => { if (e.target === el.pvModal) closePv(); });

  /* ---------- окно проектора и справка ---------- */
  function displayUrl() {
    const u = new URL(location.href);
    u.search = '';
    u.hash = '#display';
    return u.toString();
  }

  function openHelp() {
    el.dispUrl.value = displayUrl();
    el.helpModal.hidden = false;
  }
  el.btnHelp.addEventListener('click', openHelp);
  el.btnCloseHelp.addEventListener('click', () => { el.helpModal.hidden = true; });
  el.helpModal.addEventListener('click', e => { if (e.target === el.helpModal) el.helpModal.hidden = true; });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    el.helpModal.hidden = true;
    if (!el.pvModal.hidden) closePv();
  });

  el.btnCopyUrl.addEventListener('click', () => {
    const txt = el.dispUrl.value;
    const done = () => toast('Ссылка скопирована');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done).catch(() => { fallbackCopy(); });
    } else fallbackCopy();
    function fallbackCopy() {
      el.dispUrl.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('Скопируйте ссылку вручную', 'err'); }
    }
  });

  el.btnOpenDisplay.addEventListener('click', () => {
    const u = displayUrl();
    let w = null;
    try { w = window.open(u, 'quizDisplay', 'width=1280,height=800'); } catch (e) {}
    if (w) {
      _linkedWin = w;
      setTimeout(broadcastState, 500);
      setTimeout(broadcastState, 1500);
      toast('Окно проектора открыто — перетащите его на второй экран и нажмите F11');
    } else {
      openHelp();
      toast('Браузер заблокировал новое окно. Откройте ссылку проектора вручную', 'err', 6000);
    }
  });

  /* ---------- горячие клавиши ---------- */
  window.addEventListener('keydown', e => {
    const t = e.target;
    if (t && t.matches && (t.matches('input, textarea, select') || t.isContentEditable)) return; /* t.matches — не вся цель события является элементом */
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!el.pvModal.hidden) {
      /* окно предпросмотра открыто: листаем в нём, проектор не трогаем */
      if (e.code === 'ArrowRight' || e.code === 'PageDown') { e.preventDefault(); pvGo(1); }
      else if (e.code === 'ArrowLeft' || e.code === 'PageUp') { e.preventDefault(); pvGo(-1); }
      else if (e.code === 'Enter') { e.preventDefault(); pvShowNow(); }
      return;
    }
    switch (e.code) {
      case 'Space': e.preventDefault(); timerToggle(); break;
      case 'ArrowRight': case 'PageDown': case 'Enter': e.preventDefault(); nextOrStep(); break;
      case 'ArrowLeft': case 'PageUp': e.preventDefault(); prevOrStep(); break;
      case 'KeyB': e.preventDefault(); S.blackout = !S.blackout; save(); broadcastState(); renderStage(); break;
      case 'KeyM': e.preventDefault(); musicToggle(); break;
      case 'KeyN': e.preventDefault(); switchTrack(1); break;
      case 'KeyP': e.preventDefault(); openPv(S.current); break;
      case 'KeyR': e.preventDefault(); timerReset(); break;
    }
  });

  /* ---------- тик таймера, музыка и heartbeat ---------- */
  setInterval(() => {
    if (S.timer.running) {
      if (Date.now() >= S.timer.endAt) expireTimer(true);
      else { maybeTick(); renderTimerOnly(); }
    }
    musWindowTick(); /* окно звучания музыки тратится и в ручном режиме */
    qSubTick();      /* строка «осталось …» у песни вопроса */
    tailFadeTick(audio, musicVol, null);         /* затухание к концу трека — плавный переход */
    tailFadeTick(bgAudio, bgmVolNow, () => !!_bgDuckIv);
    renderSeek();    /* полоса позиции трека */
    renderBgmSeek(); /* полоса позиции фона */
    bgmTick();       /* фоновая музыка: играет всегда, замолкает под основную */
  }, 200);

  setInterval(() => {
    sendBus({ type: 'hb' });
    renderConn();
    updateGridMinH(); /* блоки меняют высоту — держим запас сетки под нижний */
  }, 1000);

  /* ---------- запуск ---------- */
  load();
  // если состояние восстановлено — не перезапускаем таймер текущего слайда
  _lastCurId = S.slides[S.current] ? S.slides[S.current].id : null;
  const _restored = S.slides[S.current];
  S.animStep = _restored && _restored.steps ? _restored.steps : 0; // после перезагрузки показываем слайд полностью собранным
  syncCurrent(false);
  renderSettings();
  renderSlides();
  renderStage();
  renderMusic();
  renderQmusic();
  renderBgm();
  renderScore();
  renderConn();
  initBlockLayout(); /* свободная раскладка блоков, если её настраивали */
  if (S.music.length) loadTrack(false);
  if (S.bgm.length) loadBgmTrack(false); /* фоновая музыка: фоновая карточка готова, тик включит воспроизведение */
  if (S.settings.buzzKind === 'custom') { forgetCustomBuzz(); ensureCustomBuzz(); }
  setTimeout(() => { sendBus({ type: 'hello' }); broadcastState(); }, 200);

  // автотест загрузки PDF/PPTX (используется при проверке: ?autotest=pdf|pptx|<файл>)
  const qp = new URLSearchParams(location.search);
  if (qp.has('autotest')) {
    const v = qp.get('autotest');
    const what = v === 'pdf' ? 'sample.pdf'
      : v === 'pptx' ? 'sample.pptx'
        : (/\.(pptx|pdf)$/i.test(v) ? v : 'sample.pdf');
    fetch(what)
      .then(r => { if (!r.ok) throw new Error(what + ' ' + r.status); return r.blob(); })
      .then(b => handleFiles([new File([b], what, { type: 'application/octet-stream' })]))
      .catch(() => {});
  }
})();
