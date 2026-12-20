/* ============================================================
   Сборка quiz.html: инлайнит css, pdf.js, воркер и код приложения
   в один автономный файл (работает офлайн, без интернета).
   Собирает две версии: русскую (quiz.html) и английскую (quiz-en.html).
   Запуск: node scripts/quiz-src/build.mjs
   ============================================================ */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const read = f => readFileSync(join(here, f), 'utf8');
const readRoot = f => readFileSync(join(root, f), 'utf8');

/* экранируем последовательности, ломающие инлайн-вставку в HTML */
function safeInline(js) {
  return js.replace(/<\/(script)/gi, '<\\/$1');
}

const i18n = JSON.parse(read('i18n-en.json'));

/* замена пар «русская строка → английская»; длинные ключи — первыми,
   чтобы короткие не порезали длинные */
function applyPairs(s, pairs) {
  const list = pairs.slice().sort((a, b) => b[0].length - a[0].length);
  for (const [ru, en] of list) s = s.split(ru).join(en);
  return s;
}

/* английская версия: перевод + изоляция ключей (localStorage/шина/IndexedDB),
   чтобы русская и английская версии в одном браузере не смешивались */
function toEnglish(s, kind) {
  const pairs = kind === 'js' ? i18n.js : i18n.tpl;
  return applyPairs(s, pairs).split('quiz-pult').join('quiz-pult-en');
}

const worker = safeInline(readRoot('node_modules/pdfjs-dist/build/pdf.worker.min.js'));
const pdfjs = safeInline(readRoot('node_modules/pdfjs-dist/build/pdf.min.js'));

const srcJs = {
  core: read('core.js'), emf: read('emf.js'), pptx: read('pptx.js'),
  pult: read('pult.js'), display: read('display.js')
};

/* ---- русская версия (как раньше) ---- */
const appJsRu = safeInline(
  srcJs.core + '\n' + srcJs.emf + '\n' + srcJs.pptx + '\n' + srcJs.pult + '\n' + srcJs.display
);
let htmlRu = read('template.html');
htmlRu = htmlRu.replace('<!--APP_CSS-->', () => '<style>\n' + read('app.css') + '\n</style>');
htmlRu = htmlRu.replace('<!--PDF_WORKER-->',
  () => '<script type="text/plain" id="pdfWorkerSrc">\n' + worker + '\n</script>');
htmlRu = htmlRu.replace('<!--PDFJS_LIB-->', () => '<script>\n' + pdfjs + '\n</script>');
htmlRu = htmlRu.replace('<!--APP_JS-->', () => '<script>\n' + appJsRu + '\n</script>');

/* ---- английская версия ---- */
const tplEn = toEnglish(read('template.html'), 'tpl');
/* переводим каждый исходник по словарю js-литералов, потом склеиваем */
const appJsEnSrc = safeInline(
  toEnglish(srcJs.core, 'js') + '\n' + toEnglish(srcJs.emf, 'js') + '\n' +
  toEnglish(srcJs.pptx, 'js') + '\n' + toEnglish(srcJs.pult, 'js') + '\n' +
  toEnglish(srcJs.display, 'js')
);
let htmlEn = tplEn;
htmlEn = htmlEn.replace('<!--APP_CSS-->', () => '<style>\n' + read('app.css') + '\n</style>');
htmlEn = htmlEn.replace('<!--PDF_WORKER-->',
  () => '<script type="text/plain" id="pdfWorkerSrc">\n' + worker + '\n</script>');
htmlEn = htmlEn.replace('<!--PDFJS_LIB-->', () => '<script>\n' + pdfjs + '\n</script>');
htmlEn = htmlEn.replace('<!--APP_JS-->', () => '<script>\n' + appJsEnSrc + '\n</script>');

/* ---- запись ---- */
mkdirSync(join(root, 'public'), { recursive: true });
mkdirSync(join(root, 'download'), { recursive: true });
writeFileSync(join(root, 'public', 'quiz.html'), htmlRu);
copyFileSync(join(root, 'public', 'quiz.html'), join(root, 'download', 'quiz.html'));
writeFileSync(join(root, 'public', 'quiz-en.html'), htmlEn);
copyFileSync(join(root, 'public', 'quiz-en.html'), join(root, 'download', 'quiz-en.html'));

const kb = f => (Buffer.byteLength(f) / 1024).toFixed(0);
console.log('OK  public/quiz.html + download/quiz.html  (' + kb(htmlRu) + ' КБ)');
console.log('OK  public/quiz-en.html + download/quiz-en.html  (' + kb(htmlEn) + ' КБ)');
