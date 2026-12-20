<div align="center">

<img src="docs/logo.svg" width="112" alt="Квиз-пульт"/>

# Квиз-пульт

**Консоль ведущего и экран проектора для интеллектуальной игры — в одном HTML-файле.**

Работает офлайн, запускается с локального диска (`file://`), не требует установки, сервера и интернета. А если нужен онлайн — просто открывайте сайт: **[k-eer.github.io/quiz-pult](https://k-eer.github.io/quiz-pult/)**.

[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![One file](https://img.shields.io/badge/one%20HTML%20file-1.8%20MB-blue.svg)](download/quiz.html)
[![Offline](https://img.shields.io/badge/offline-no%20server%20%7C%20no%20internet-success.svg)](#зачем-это-нужно)
[![Online](https://img.shields.io/badge/online-GitHub%20Pages-ff8f1f.svg)](https://k-eer.github.io/quiz-pult/)
[![Languages](https://img.shields.io/badge/ru-en-informational.svg)](#english)

<img src="docs/hero.png" width="830" alt="Пульт ведущего и экран проектора работают в паре"/>

**Открыть онлайн: [k-eer.github.io/quiz-pult](https://k-eer.github.io/quiz-pult/)** — тот же пульт прямо в браузере, ничего скачивать не нужно.

**Или скачать и играть офлайн:**

[**quiz.html** — русская версия](download/quiz.html) · [**quiz-en.html** — английская](download/quiz-en.html)

Русская версия · [English version ↓](#english)

</div>

---

## Содержание

1. [Зачем это нужно](#зачем-это-нужно)
2. [Возможности](#возможности)
3. [Быстрый старт](#быстрый-старт)
4. [Горячие клавиши](#горячие-клавиши)
5. [Места команд и очки](#места-команд-и-очки)
6. [Сборка из исходников](#сборка-из-исходников)
7. [Структура проекта](#структура-проекта)
8. [Вопросы и ответы](#вопросы-и-ответы)
9. [Лицензия](#лицензия)

## Зачем это нужно

У ведущего квиза обычно набор из «костылей»: PDF в просмотрщике, таймер на телефоне, музыка в плеере, очки на бумаге. Квиз-пульт собирает всё это в **один файл**, который можно принести на флешке и запустить на любом ноутбуке с браузером.

Как это устроено:

- **Пульт** — окно для ведущего: загрузка презентации, слайды, таймер, музыка, таблица очков.
- **Экран** — второе окно для проектора: только то, что должны видеть игроки.
- Окна связаны напрямую через `BroadcastChannel` + `postMessage`, состояние дублируется в `localStorage`, слайды и музыка хранятся в `IndexedDB`. Сервера и интернета нет, данные остаются в браузере.

## Возможности

| Область | Что умеет |
| --- | --- |
| **Слайды** | PDF, PPTX (включая пошаговые анимации и картинки EMF/WMF), PNG/JPG/WebP; миниатюры, автопрокрутка списка за текущим слайдом, предпросмотр в отдельном окне без переключения проектора |
| **Таймер** | автозапуск при смене слайда, звуковой отсчёт последних секунд, зумер «время вышло» (встроенные сигналы или свой mp3), позиция, размер и сдвиг X–Y на экране |
| **Музыка** | плейлист, отдельная музыка слайда, «музыкальные вопросы» (песня вопроса → зумер → музыка слайда), фоновая музыка поверх всего, плавные нарастание и затухание, перемотка −10/+10 с |
| **Команды и очки** | очки по раундам, итог считается сам, места — золото/серебро/бронза, при равных итогах решает последний раунд, показ поверх выбранного фона (слайд, чёрный, своя картинка), автопоказ на выбранных слайдах |
| **Экран** | «шторка» затемнения, фон проектора — картинка или видео на весь экран, пока ведущий готовит слайды |
| **Раскладка** | режим перемещения блоков: карточки пульта можно таскать и растягивать, позиция запоминается; сброс к стандартной сетке |

<div align="center">
<img src="docs/screenshot-score.png" width="720" alt="Таблица очков на экране проектора: команды по местам с медалями"/>
<br><sub>Таблица очков на экране проектора: места — золото, серебро, бронза; при равных итогах выше та команда, у которой больше очков в последнем раунде.</sub>
</div>

## Быстрый старт

### Вариант 1 — онлайн

Откройте **[k-eer.github.io/quiz-pult](https://k-eer.github.io/quiz-pult/)** и нажмите «Запустить пульт». Данные по-прежнему живут только в вашем браузере — сервер только раздаёт сам файл.

### Вариант 2 — офлайн

1. Скачайте [`download/quiz.html`](download/quiz.html) (русская версия) или [`download/quiz-en.html`](download/quiz-en.html) (английская) — на GitHub это кнопка **Download raw file** справа вверху.
2. Откройте файл в браузере — это **пульт ведущего**. Ничего устанавливать не нужно.
3. Нажмите **«Открыть окно проектора»** — появится второе окно. Перетащите его на экран проектора (Windows: <kbd>Win</kbd>+<kbd>Shift</kbd>+<kbd>→</kbd>) и разверните на весь экран (<kbd>F11</kbd>).
4. Загрузите презентацию (PDF/PPTX/картинки) — или нажмите **«Демо»**, чтобы получить демо-слайды и попробовать всё сразу.
5. Ведите игру: <kbd>Space</kbd> — таймер, <kbd>→</kbd> — следующий слайд или шаг анимации.

> Обе версии можно держать в одном браузере — их состояния не смешиваются (разные ключи хранения и каналы синхронизации). Онлайн и офлайн-файл — одна и та же программа.

## Горячие клавиши

| Клавиши | Действие |
| --- | --- |
| <kbd>→</kbd> / <kbd>Enter</kbd> / <kbd>PgDn</kbd> | следующий слайд или шаг анимации PPTX |
| <kbd>←</kbd> / <kbd>PgUp</kbd> | предыдущий слайд или откат анимации |
| <kbd>Space</kbd> | таймер: старт / пауза |
| <kbd>R</kbd> | сброс таймера |
| <kbd>B</kbd> | «шторка» — затемнение экрана проектора |
| <kbd>M</kbd> / <kbd>N</kbd> | музыка вкл/выкл · следующий трек |
| <kbd>P</kbd> | предпросмотр в отдельном окне (проектор не переключается); внутри окна: <kbd>←</kbd> <kbd>→</kbd> — листать, <kbd>Enter</kbd> — показать этот слайд сейчас |
| <kbd>Esc</kbd> | выход из режима перемещения блоков |

## Места команд и очки

- Очки вводятся по раундам — итог подбивается автоматически.
- Команды на экране идут по местам: **золото**, **серебро**, **бронза**, далее — номера.
- Если итоги равны, выше встаёт команда с большим числом очков **в последнем раунде** — тайбрейк не нужен, правила видны всем.
- Таблицу можно показать поверх слайда, чёрного фона или своей картинки и включить автопоказ на выбранных слайдах.

## Сборка из исходников

```bash
git clone https://github.com/k-eer/quiz-pult.git
cd quiz-pult
npm install
npm run build
```

Готовые файлы появятся в `public/` и `download/` (`quiz.html` + `quiz-en.html`). Английская версия собирается из тех же исходников заменой строк по словарю `scripts/quiz-src/i18n-en.json`. Нужен Node.js или Bun; единственная зависимость — `pdfjs-dist`.

## Структура проекта

```
quiz-pult/
├── download/               готовые файлы: quiz.html (RU) и quiz-en.html (EN)
├── docs/                   логотип и скриншоты для README
├── scripts/quiz-src/       исходники (~9,8 тыс. строк)
│   ├── template.html       разметка пульта и экрана проектора
│   ├── app.css             все стили
│   ├── core.js             шина сообщений, IndexedDB, утилиты, демо-слайды
│   ├── pptx.js             разбор PPTX: слайды, анимации, медиа
│   ├── emf.js              рендер EMF/WMF-картинок из PPTX
│   ├── pult.js             логика пульта ведущего
│   ├── display.js          логика экрана проектора
│   ├── build.mjs           сборка двух HTML-файлов (RU + EN)
│   └── i18n-en.json        словарь перевода RU → EN
├── package.json
└── LICENSE                 MIT
```

## Вопросы и ответы

<details>
<summary>Куда деваются мои презентации, музыка и очки?</summary>

Всё хранится только в вашем браузере: состояние — в `localStorage`, слайды и музыка — в `IndexedDB`. Файл ничего не отправляет в интернет. Чтобы начать игру «с чистого листа» — очистите данные сайта.

</details>

<details>
<summary>Браузер заблокировал окно проектора — что делать?</summary>

Откройте вручную вторую вкладку/окно с адресом `quiz.html#display` — это тот же экран проектора. Разрешите всплывающие окна для `file://`, и кнопка заработает.

</details>

<details>
<summary>Почему в окне проектора нет звука?</summary>

Браузеры включают звук только после первого действия пользователя в окне. Первый клик по экрану проектора «будит» звук — дальше зумер и музыка работают сами.

</details>

<details>
<summary>Можно ли разнести пульт и экран на два компьютера?</summary>

Нет: окна должны жить в одном браузере — синхронизация идёт через `BroadcastChannel`/`postMessage` между окнами одного файла. Для классической схемы «ноутбук + проектор» этого достаточно.

</details>

<details>
<summary>Как проверить экран без пульта и без презентации?</summary>

Автотест экрана со свежими командами и очками:
`quiz.html?autotest=display&teams=4#display` (число команд — от 1 до 40). Есть и автотест загрузки файлов: `quiz.html?autotest=pdf` или `?autotest=pptx`.

</details>

## Лицензия

Код распространяется по лицензии **MIT** — см. [LICENSE](LICENSE): можно свободно использовать, копировать, изменять и распространять, включая коммерческое использование, с сохранением уведомления об авторских правах.

---

<a id="english"></a>

<div align="center">

# Quiz Console

**A host console and a projector screen for a quiz game — in a single HTML file.**

Runs offline straight from a local disk (`file://`) — no installation, no server, no internet. Need it online? Just open **[k-eer.github.io/quiz-pult](https://k-eer.github.io/quiz-pult/)**.

[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![One file](https://img.shields.io/badge/one%20HTML%20file-1.8%20MB-blue.svg)](download/quiz-en.html)
[![Offline](https://img.shields.io/badge/offline-no%20server%20%7C%20no%20internet-success.svg)](#quick-start)
[![Online](https://img.shields.io/badge/online-GitHub%20Pages-ff8f1f.svg)](https://k-eer.github.io/quiz-pult/)
[![Languages](https://img.shields.io/badge/ru-en-informational.svg)](#квиз-пульт)

<img src="docs/hero.png" width="830" alt="Host console and projector screen working in pair"/>

**Open online:** [**k-eer.github.io/quiz-pult**](https://k-eer.github.io/quiz-pult/) — the same console right in your browser.

**Download:** [**quiz-en.html** — English](download/quiz-en.html) · [**quiz.html** — Russian](download/quiz.html)

</div>

## Why

A quiz host usually juggles a PDF viewer, a phone timer, a music player and paper scores. Quiz Console packs all of it into **one file** you can carry on a flash drive. Two windows, one game:

- **Host console** — presentation, slides, timer, music and the score table.
- **Projector screen** — a second window with only what the players should see.

Windows sync over `BroadcastChannel` + `postMessage`; state is mirrored to `localStorage`, slides and music live in `IndexedDB`. No server, no internet, data stays in your browser.

## Features

- **Slides**: PDF, PPTX (step-by-step animations included) and PNG/JPG/WebP images; thumbnails, auto-scrolling list, separate preview window (`P`).
- **Timer**: auto-start on slide change, audible countdown of the last seconds, "time is up" buzzer (built-in or your own mp3), position/size/X-Y offset.
- **Music**: playlist, per-slide music, "music questions" (question song → buzzer → slide music), background music, smooth fades, −10/+10 s seeking.
- **Teams & scores**: points per round, totals computed automatically, gold/silver/bronze ranks, ties resolved by the last round, shown over slide/black/custom backgrounds, auto-show on selected slides.
- **Screen**: blackout curtain, projector background (image or video), draggable free layout with reset to the grid.

## Quick start

### Option 1 — online

Open **[k-eer.github.io/quiz-pult](https://k-eer.github.io/quiz-pult/)** and press "Запустить пульт" (Launch console). Your data still lives only in your browser — the server just serves the file itself.

### Option 2 — offline

1. Download [`download/quiz-en.html`](download/quiz-en.html) (English) or [`download/quiz.html`](download/quiz.html) (Russian).
2. Open the file in a browser — this is the host console.
3. Press **"Open projector window"**, drag the new window to the projector (Windows: <kbd>Win</kbd>+<kbd>Shift</kbd>+<kbd>→</kbd>) and maximize it (<kbd>F11</kbd>).
4. Load a presentation — or press **"Demo"** to try everything right away.
5. Run the game: <kbd>Space</kbd> — timer, <kbd>→</kbd> — next slide or animation step.

Both language versions can live in the same browser — their states never mix.

## Hotkeys

| Keys | Action |
| --- | --- |
| <kbd>→</kbd> / <kbd>Enter</kbd> / <kbd>PgDn</kbd> | next slide or PPTX animation step |
| <kbd>←</kbd> / <kbd>PgUp</kbd> | previous slide or undo a step |
| <kbd>Space</kbd> | timer start / pause |
| <kbd>R</kbd> | reset timer |
| <kbd>B</kbd> | blackout the projector |
| <kbd>M</kbd> / <kbd>N</kbd> | music on/off · next track |
| <kbd>P</kbd> | preview window (projector keeps showing); inside: <kbd>←</kbd> <kbd>→</kbd> browse, <kbd>Enter</kbd> — show now |
| <kbd>Esc</kbd> | leave the block-moving mode |

## Building from source

```bash
git clone https://github.com/k-eer/quiz-pult.git
cd quiz-pult
npm install
npm run build
```

The ready files appear in `public/` and `download/` (`quiz.html` + `quiz-en.html`). The English version is built from the same sources via the `scripts/quiz-src/i18n-en.json` dictionary. Node.js (or Bun) is required; the only dependency is `pdfjs-dist`.

## Notes

- Everything (slides, music, scores, layout) lives in your browser (`localStorage` + `IndexedDB`); the file sends nothing anywhere.
- Display autotest without the console: `quiz.html?autotest=display&teams=4#display`.
- License: **MIT** — see [LICENSE](LICENSE).

<br>

<div align="center">

<sub>Сделано для тех, кто ведёт игры, а не борется с проектором.</sub>

</div>
