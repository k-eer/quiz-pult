# Квиз-пульт · Quiz Console

Офлайн-инструмент для ведущего интеллектуальной игры: **один HTML-файл**, который работает без интернета, без установки и без сервера — просто откройте его в браузере (в том числе с локального диска, `file://`).

Два окна, одна игра:

- **Пульт ведущего** — загрузка презентации, управление слайдами, таймером, музыкой и таблицей очков.
- **Экран проектора** — второе окно, которое перетаскивается на проектор и разворачивается на весь экран (F11). Синхронизация между окнами — через BroadcastChannel, без сервера.

**Две языковые версии:** [`download/quiz.html`](download/quiz.html) — русская, [`download/quiz-en.html`](download/quiz-en.html) — английская. Функциональность одинаковая.

## Лицензия

Проект распространяется по открытой лицензии **MIT** — см. [LICENSE](LICENSE): можно свободно использовать, копировать, изменять и распространять, включая коммерческое использование, при сохранении уведомления об авторских правах.

## Возможности

- **Слайды**: PDF, PPTX (включая пошаговые анимации) и картинки PNG/JPG/WebP; миниатюры в списке, автопрокрутка списка за текущим слайдом, предпросмотр в отдельном окне без переключения проектора (клавиша `P`).
- **Таймер**: автозапуск при смене слайда, звуковой отсчёт последних секунд, зумер «время вышло» (встроенные сигналы или свой mp3), позиция/размер/сдвиг X-Y на экране.
- **Музыка**: плейлист, отдельная музыка слайда, «музыкальные вопросы» (песня вопроса → зумер → музыка слайда), фоновая музыка поверх всего, плавные нарастание и затухание, перемотка −10/+10 с.
- **Команды и очки**: очки по раундам, итог считается сам; на экране и в предпросмотре команды идут по местам — золото, серебро, бронза; при равных итогах выше та команда, у которой больше очков в последнем раунде; показ поверх выбранного фона (слайд / чёрный / своя картинка), автопоказ на выбранных слайдах.
- **Фон проектора**: картинка или видео на весь экран, пока ведущий готовит слайды на пульте.
- **Свободная раскладка**: режим перемещения блоков — перетаскивание и изменение размеров карточек, позиция запоминается; сброс к стандартной сетке.
- **Горячие клавиши**: `← →` слайды/анимации, `Space` таймер, `R` сброс, `B` шторка, `M` музыка, `N` следующий трек, `P` предпросмотр.

## Быстрый старт

1. Скачайте готовый файл: [`download/quiz.html`](download/quiz.html) (русская версия) или [`download/quiz-en.html`](download/quiz-en.html) (английская).
2. Откройте его в браузере — это пульт ведущего.
3. Нажмите **«Открыть окно проектора»** / **"Open projector window"**, перетащите открывшееся окно на экран проектора (Windows: `Win + Shift + →`) и разверните его (`F11`).
4. Загрузите презентацию (PDF/PPTX/картинки) и ведите игру.

Обе версии можно держать в одном браузере — их состояния не смешиваются (разные ключи хранения и канал синхронизации).

## Сборка из исходников

Исходники лежат в `scripts/quiz-src/`, сборка склеивает всё в два автономных файла (русский и английский):

```bash
npm install
npm run build
```

Готовые файлы появятся в `public/` и `download/` (`quiz.html` + `quiz-en.html`). Английская версия собирается из тех же исходников заменой строк по словарю `scripts/quiz-src/i18n-en.json`. Нужен Node.js (или Bun) — из зависимостей только `pdfjs-dist`.

## Структура

```
scripts/quiz-src/
  template.html   — разметка пульта и экрана проектора
  app.css         — все стили
  core.js         — общее: шина сообщений, IndexedDB, утилиты, демо-слайды
  emf.js          — рендер EMF/WMF-картинок из PPTX
  pptx.js         — разбор PPTX: DOM-слайды, анимации, медиа
  pult.js         — логика пульта ведущего
  display.js      — логика экрана проектора
  build.mjs       — сборка двух HTML-файлов (RU + EN)
  i18n-en.json    — словарь перевода RU → EN
```

## Примечания

- Всё состояние (слайды, музыка, очки, раскладка) живёт в браузере (localStorage + IndexedDB); файл никуда не отправляет данные.
- Автотест экрана без пульта: `quiz.html?autotest=display&teams=4#display`.

---

# Quiz Console · English

An offline tool for hosting a quiz game: **a single HTML file** that works without the internet, without installation and without a server — just open it in a browser (including from a local disk, `file://`).

Two windows, one game:

- **Host console** — loading the presentation, controlling slides, the timer, music and the score table.
- **Projector screen** — a second window that you drag to the projector and maximize (F11). The windows sync over a BroadcastChannel, with no server in between.

**Two language versions:** [`download/quiz.html`](download/quiz.html) — Russian, [`download/quiz-en.html`](download/quiz-en.html) — English. Same functionality in both.

## License

The project is distributed under the open **MIT license** — see [LICENSE](LICENSE): you are free to use, copy, modify and redistribute it, including commercially, as long as the copyright notice is kept.

## Features

- **Slides**: PDF, PPTX (including step-by-step animations) and PNG/JPG/WebP images; thumbnails in a list, the list auto-scrolls to keep the current slide in view, a separate preview window that does not switch the projector (key `P`).
- **Timer**: auto-start on slide change, sound countdown of the last seconds, a "time is up" buzzer (built-in signals or your own mp3), position/size/X-Y offset on the screen.
- **Music**: a playlist, per-slide music, "music questions" (question song → buzzer → slide music), background music over everything, smooth fade in/out, −10/+10 s seeking.
- **Teams & scores**: points per round, totals computed automatically; on the screen and in the preview teams are ranked — gold, silver, bronze; on equal totals the team with more points in the last round ranks higher; shown over a chosen background (slide / black / custom image), auto-show on selected slides.
- **Projector background**: an image or a video across the whole screen while the host prepares slides on the console.
- **Free layout**: a block-moving mode — drag and resize cards, positions are remembered; reset to the standard grid.
- **Hotkeys**: `← →` slides/animations, `Space` timer, `R` reset, `B` blackout, `M` music, `N` next track, `P` preview.

## Quick start

1. Download the ready-made file: [`download/quiz.html`](download/quiz.html) (Russian) or [`download/quiz-en.html`](download/quiz-en.html) (English).
2. Open it in a browser — this is the host console.
3. Press **"Open projector window"**, drag the opened window to the projector screen (Windows: `Win + Shift + →`) and maximize it (`F11`).
4. Load a presentation (PDF/PPTX/images) and run the game.

Both versions can live in the same browser — their states never mix (separate storage keys and sync channels).

## Building from source

The sources live in `scripts/quiz-src/`; the build glues everything into two standalone files (Russian and English):

```bash
npm install
npm run build
```

The ready files appear in `public/` and `download/` (`quiz.html` + `quiz-en.html`). The English version is built from the same sources by string replacement with the `scripts/quiz-src/i18n-en.json` dictionary. Node.js (or Bun) is required — the only dependency is `pdfjs-dist`.

## Notes

- All state (slides, music, scores, layout) lives in the browser (localStorage + IndexedDB); the file sends data nowhere.
- Display autotest without the console: `quiz.html?autotest=display&teams=4#display`.
