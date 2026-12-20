<a id="ru"></a>
<a id="квиз-пульт"></a>

<div align="center">

<img src="docs/banner.svg" width="100%" alt="Квиз-пульт — пульт ведущего и экран проектора в одном HTML-файле"/>

**Пульт ведущего и экран проектора для интеллектуальной игры — в одном HTML-файле.**<br/>
Работает офлайн прямо с флешки (`file://`), без установки, сервера и интернета.<br/>
А если нужен онлайн — открывайте **[k-eer.github.io/quiz-pult](https://k-eer.github.io/quiz-pult/)**.

[![GitHub Stars](https://img.shields.io/github/stars/k-eer/quiz-pult?style=for-the-badge&labelColor=0d1017&color=f59e0b&logo=github&logoColor=white)](https://github.com/k-eer/quiz-pult/stargazers)
[![Last commit](https://img.shields.io/github/last-commit/k-eer/quiz-pult?style=for-the-badge&labelColor=0d1017&color=334155&logo=git&logoColor=fbbf24)](https://github.com/k-eer/quiz-pult/commits/main)
[![License: MIT](https://img.shields.io/github/license/k-eer/quiz-pult?style=for-the-badge&labelColor=0d1017&color=16a34a&logo=opensourceinitiative&logoColor=white)](LICENSE)
[![One HTML file](https://img.shields.io/badge/one%20HTML%20file-1.8%20MB-2563eb?style=for-the-badge&labelColor=0d1017&logo=html5&logoColor=white)](download/quiz.html)

[![Открыть онлайн](https://img.shields.io/badge/%D0%9E%D1%82%D0%BA%D1%80%D1%8B%D1%82%D1%8C%20%D0%BE%D0%BD%D0%BB%D0%B0%D0%B9%D0%BD-k--eer.github.io%2Fquiz--pult-f59e0b?style=for-the-badge&labelColor=0d1017&logo=googlechrome&logoColor=white)](https://k-eer.github.io/quiz-pult/)
[![Скачать quiz.html — RU](https://img.shields.io/badge/%D0%A1%D0%BA%D0%B0%D1%87%D0%B0%D1%82%D1%8C-quiz.html%20%C2%B7%20RU-0f766e?style=for-the-badge&labelColor=0d1017&logo=html5&logoColor=white)](download/quiz.html)
[![Скачать quiz-en.html — EN](https://img.shields.io/badge/%D0%A1%D0%BA%D0%B0%D1%87%D0%B0%D1%82%D1%8C-quiz--en.html%20%C2%B7%20EN-1d4ed8?style=for-the-badge&labelColor=0d1017&logo=html5&logoColor=white)](download/quiz-en.html)

[**English version ↓**](#english)

</div>

---

## Содержание

1. [Зачем это нужно](#зачем-это-нужно)
2. [Возможности](#возможности)
3. [Скриншоты](#скриншоты)
4. [Быстрый старт](#быстрый-старт)
5. [Горячие клавиши](#горячие-клавиши)
6. [Места команд и очки](#места-команд-и-очки)
7. [Сборка из исходников](#сборка-из-исходников)
8. [Структура проекта](#структура-проекта)
9. [Вопросы и ответы](#вопросы-и-ответы)
10. [Лицензия](#лицензия)

## Зачем это нужно

У ведущего квиза обычно набор из «костылей»: PDF в просмотрщике, таймер на телефоне, музыка в плеере, очки на бумаге. **Квиз-пульт** собирает всё это в один файл, который можно принести на флешке и запустить на любом ноутбуке с браузером.

| Врозь | В одном файле |
| --- | --- |
| PDF в просмотрщике и вечное переключение окон | слайды PDF, PPTX и картинок — с анимациями и предпросмотром |
| таймер на телефоне | таймер на экране: автозапуск, отсчёт, зумер |
| музыка в отдельном плеере | плейлисты, музыка слайдов и «музыкальные вопросы» |
| очки на бумаге и подсчёт в уме | таблица очков: итоги и места считаются сами |
| пять программ, провода и интернет | один HTML-файл: флешка → браузер → проектор |

### Как это устроено

- **Пульт** — окно ведущего: загрузка презентации, слайды, таймер, музыка, таблица очков.
- **Экран** — второе окно для проектора: только то, что должны видеть игроки.
- Окна общаются напрямую через `BroadcastChannel` + `postMessage`, состояние дублируется в `localStorage`, а слайды и музыка живут в `IndexedDB`. Сервера и интернета нет — данные остаются в браузере.

```mermaid
flowchart LR
    P["Пульт ведущего"] <-->|"BroadcastChannel + postMessage"| S["Экран проектора"]
    P --- LS[("localStorage<br/>состояние и очки")]
    P --- IDB[("IndexedDB<br/>слайды, музыка, фон")]
```

## Возможности

| | Что умеет |
|:---:|---|
| 🎞️ **Слайды** | PDF, PPTX (включая пошаговые анимации и картинки EMF/WMF), PNG/JPG/WebP; миниатюры, автопрокрутка списка за текущим слайдом, предпросмотр в отдельном окне без переключения проектора |
| ⏱️ **Таймер** | автозапуск при смене слайда, звуковой отсчёт последних секунд, зумер «время вышло» (встроенные сигналы или свой mp3), позиция, размер и сдвиг X–Y на экране |
| 🎵 **Музыка** | плейлист, отдельная музыка слайда, «музыкальные вопросы» (песня вопроса → зумер → музыка слайда), фоновая музыка поверх всего, плавные нарастание и затухание, перемотка −10/+10 с |
| 🏆 **Команды и очки** | очки по раундам, итог считается сам, места — золото/серебро/бронза, при равных итогах решает последний раунд, показ поверх выбранного фона (слайд, чёрный, своя картинка), автопоказ на выбранных слайдах |
| 🖥️ **Экран** | «шторка» затемнения, фон проектора — картинка или видео на весь экран, пока ведущий готовит слайды |
| 🧩 **Раскладка** | режим перемещения блоков: карточки пульта можно таскать и растягивать, позиция запоминается; сброс к стандартной сетке |

## Скриншоты

| 🎛️ Пульт ведущего | 🖥️ Экран проектора |
|:---:|:---:|
| [![Пульт ведущего](docs/screenshot-pult.png)](docs/screenshot-pult.png) | [![Экран проектора](docs/screenshot-display.png)](docs/screenshot-display.png) |
| <sub>Слайды, таймер, музыка и очки в одном окне</sub> | <sub>Только то, что видят игроки</sub> |

## Быстрый старт

### 🚀 Вариант 1 — онлайн

Откройте **[k-eer.github.io/quiz-pult](https://k-eer.github.io/quiz-pult/)** и нажмите **«Запустить пульт»** (для английской версии — **Launch console**). Данные по-прежнему живут только в вашем браузере — сервер только раздаёт сам файл.

### 💾 Вариант 2 — офлайн

1. Скачайте [`download/quiz.html`](download/quiz.html) (русская версия) или [`download/quiz-en.html`](download/quiz-en.html) (английская) — на GitHub это кнопка **Download raw file** справа вверху.
2. Откройте файл в браузере — это **пульт ведущего**. Ничего устанавливать не нужно.
3. Нажмите **«Открыть окно проектора»** — появится второе окно. Перетащите его на экран проектора (Windows: <kbd>Win</kbd>+<kbd>Shift</kbd>+<kbd>→</kbd>) и разверните на весь экран (<kbd>F11</kbd>).
4. Загрузите презентацию (PDF/PPTX/картинки) — или нажмите **«Демо»**, чтобы получить демо-слайды и попробовать всё сразу.
5. Ведите игру: <kbd>Space</kbd> — таймер, <kbd>→</kbd> — следующий слайд или шаг анимации.

> [!TIP]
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

<div align="center">
<img src="docs/screenshot-score.png" width="720" alt="Таблица очков на экране проектора: команды по местам с медалями"/>
<br/><sub>Таблица очков на экране проектора: места — золото, серебро, бронза; при равных итогах выше та команда, у которой больше очков в последнем раунде.</sub>
</div>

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
├── docs/                   графика для README: анимированные баннеры, логотип, скриншоты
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
<summary><b>Это правда один файл? Что внутри?</b></summary>

Да: интерфейс, стили, `pdf.js` для PDF, разбор PPTX, рендер EMF/WMF и вся логика встроены прямо в `quiz.html` (~1,8 МБ). Файл самодостаточен — работает без сервера и интернета.

</details>

<details>
<summary><b>Куда деваются мои презентации, музыка и очки?</b></summary>

Всё хранится только в вашем браузере: состояние — в `localStorage`, слайды и музыка — в `IndexedDB`. Файл ничего не отправляет в интернет. Чтобы начать игру «с чистого листа» — очистите данные сайта.

</details>

<details>
<summary><b>Браузер заблокировал окно проектора — что делать?</b></summary>

Откройте вручную вторую вкладку/окно с адресом `quiz.html#display` — это тот же экран проектора. Разрешите всплывающие окна для `file://`, и кнопка заработает.

</details>

<details>
<summary><b>Почему в окне проектора нет звука?</b></summary>

Браузеры включают звук только после первого действия пользователя в окне. Первый клик по экрану проектора «будит» звук — дальше зумер и музыка работают сами.

</details>

<details>
<summary><b>Можно ли разнести пульт и экран на два компьютера?</b></summary>

Нет: окна должны жить в одном браузере — синхронизация идёт через `BroadcastChannel`/`postMessage` между окнами одного файла. Для классической схемы «ноутбук + проектор» этого достаточно.

</details>

<details>
<summary><b>Как проверить экран без пульта и без презентации?</b></summary>

Автотест экрана со свежими командами и очками:
`quiz.html?autotest=display&teams=4#display` (число команд — от 1 до 40). Есть и автотест загрузки файлов: `quiz.html?autotest=pdf` или `?autotest=pptx`.

</details>

## Лицензия

Код распространяется по лицензии **MIT** — см. [LICENSE](LICENSE): можно свободно использовать, копировать, изменять и распространять, включая коммерческое использование, с сохранением уведомления об авторских правах.

---

<a id="english"></a>
<a id="quiz-console"></a>

<div align="center">

<img src="docs/banner-en.svg" width="100%" alt="Quiz Console — host console and projector screen in a single HTML file"/>

**A host console and a projector screen for a quiz game — in a single HTML file.**<br/>
Runs offline straight from a flash drive (`file://`) — no installation, no server, no internet.<br/>
Need it online? Open **[k-eer.github.io/quiz-pult](https://k-eer.github.io/quiz-pult/)**.

[![GitHub Stars](https://img.shields.io/github/stars/k-eer/quiz-pult?style=for-the-badge&labelColor=0d1017&color=f59e0b&logo=github&logoColor=white)](https://github.com/k-eer/quiz-pult/stargazers)
[![Last commit](https://img.shields.io/github/last-commit/k-eer/quiz-pult?style=for-the-badge&labelColor=0d1017&color=334155&logo=git&logoColor=fbbf24)](https://github.com/k-eer/quiz-pult/commits/main)
[![License: MIT](https://img.shields.io/github/license/k-eer/quiz-pult?style=for-the-badge&labelColor=0d1017&color=16a34a&logo=opensourceinitiative&logoColor=white)](LICENSE)
[![One HTML file](https://img.shields.io/badge/one%20HTML%20file-1.8%20MB-2563eb?style=for-the-badge&labelColor=0d1017&logo=html5&logoColor=white)](download/quiz-en.html)

[![Open online](https://img.shields.io/badge/OPEN%20ONLINE-k--eer.github.io%2Fquiz--pult-f59e0b?style=for-the-badge&labelColor=0d1017&logo=googlechrome&logoColor=white)](https://k-eer.github.io/quiz-pult/)
[![Download quiz.html — RU](https://img.shields.io/badge/DOWNLOAD-quiz.html%20%C2%B7%20RU-0f766e?style=for-the-badge&labelColor=0d1017&logo=html5&logoColor=white)](download/quiz.html)
[![Download quiz-en.html — EN](https://img.shields.io/badge/DOWNLOAD-quiz--en.html%20%C2%B7%20EN-1d4ed8?style=for-the-badge&labelColor=0d1017&logo=html5&logoColor=white)](download/quiz-en.html)

[**Русская версия ↑**](#ru)

</div>

## Why

A quiz host usually juggles a PDF viewer, a phone timer, a music player and paper scores. **Quiz Console** packs all of it into **one file** you can carry on a flash drive and open on any laptop with a browser.

| Apart | In one file |
| --- | --- |
| a PDF viewer and endless window switching | PDF, PPTX and image slides with animations and preview |
| a timer on a phone | an on-screen timer: auto-start, countdown, buzzer |
| music in a separate player | playlists, slide music and “music questions” |
| paper scores and mental math | a score table with automatic totals and ranks |
| five apps, cables and internet | one HTML file: flash drive → browser → projector |

### How it works

- **Host console** — the host's window: presentations, slides, timer, music and the score table.
- **Projector screen** — a second window with only what the players should see.
- The windows talk directly over `BroadcastChannel` + `postMessage`; state is mirrored to `localStorage` and slides and music live in `IndexedDB`. No server, no internet — data stays in your browser.

```mermaid
flowchart LR
    P["Host console"] <-->|"BroadcastChannel + postMessage"| S["Projector screen"]
    P --- LS[("localStorage<br/>state and scores")]
    P --- IDB[("IndexedDB<br/>slides, music, backdrop")]
```

## Features

| | What it does |
|:---:|---|
| 🎞️ **Slides** | PDF, PPTX (step-by-step animations and EMF/WMF images included) and PNG/JPG/WebP; thumbnails, auto-scrolling list, a separate preview window that does not switch the projector |
| ⏱️ **Timer** | auto-start on slide change, audible countdown of the last seconds, “time is up” buzzer (built-in or your own mp3), position, size and X–Y offset |
| 🎵 **Music** | playlist, per-slide music, “music questions” (question song → buzzer → slide music), background music on top of everything, smooth fades, −10/+10 s seeking |
| 🏆 **Teams and scores** | points per round, automatic totals, gold/silver/bronze ranks, ties resolved by the last round, shown over slide/black/custom backgrounds, auto-show on selected slides |
| 🖥️ **Screen** | blackout curtain, projector backdrop (image or video) while the host prepares slides |
| 🧩 **Layout** | block-moving mode: drag and resize the console cards, positions are remembered; reset to the default grid |

## Screenshots

| 🎛️ Host console | 🖥️ Projector screen |
|:---:|:---:|
| [![Host console](docs/screenshot-pult.png)](docs/screenshot-pult.png) | [![Projector screen](docs/screenshot-display.png)](docs/screenshot-display.png) |
| <sub>Slides, timer, music and scores in one window</sub> | <sub>Only what the players should see</sub> |

## Quick start

### 🚀 Option 1 — online

Open **[k-eer.github.io/quiz-pult](https://k-eer.github.io/quiz-pult/)** and press **“Launch console”** for English (or **“Запустить пульт”** for Russian). Your data still lives only in your browser — the server just serves the file itself.

### 💾 Option 2 — offline

1. Download [`download/quiz-en.html`](download/quiz-en.html) (English) or [`download/quiz.html`](download/quiz.html) (Russian).
2. Open the file in a browser — this is the **host console**. Nothing to install.
3. Press **“Open projector window”**, drag the new window to the projector (Windows: <kbd>Win</kbd>+<kbd>Shift</kbd>+<kbd>→</kbd>) and maximize it (<kbd>F11</kbd>).
4. Load a presentation — or press **“Demo”** to try everything right away.
5. Run the game: <kbd>Space</kbd> — timer, <kbd>→</kbd> — next slide or animation step.

> [!TIP]
> Both language versions can live in the same browser — their states never mix. The online and offline files are the same program.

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

## Teams and scores

- Points are entered per round — totals are calculated automatically.
- On screen, teams are ranked: **gold**, **silver**, **bronze**, then numbers.
- If totals are equal, the team with more points **in the last round** goes higher — no tiebreak needed.
- The table can be shown over a slide, a black background or your own image, and auto-shown on selected slides.

<div align="center">
<img src="docs/screenshot-score.png" width="720" alt="Score table on the projector screen: teams ranked with medals"/>
<br/><sub>Score table on the projector screen: gold, silver, bronze — ties are resolved by the last round.</sub>
</div>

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
- Display autotest without the console: `quiz.html?autotest=display&teams=4#display` (teams from 1 to 40). File-loading autotests: `quiz.html?autotest=pdf` or `?autotest=pptx`.
- License: **MIT** — see [LICENSE](LICENSE).

<br/>

<div align="center">

<a href="https://k-eer.github.io/quiz-pult/"><img src="docs/logo.svg" width="56" alt="Квиз-пульт · Quiz Console"/></a>

**Понравилось? [Поставьте звезду ⭐](https://github.com/k-eer/quiz-pult/stargazers)** · **Enjoying it? [Star the repo ⭐](https://github.com/k-eer/quiz-pult/stargazers)**

<sub>Сделано для тех, кто ведёт игры, а не борется с проектором.</sub>

</div>
