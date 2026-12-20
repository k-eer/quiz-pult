/* ============================================================
   Сборка quiz.html: инлайнит css, pdf.js, воркер и код приложения
   в один автономный файл (работает офлайн, без интернета).
   Запуск: bun scripts/quiz-src/build.mjs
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

const css = read('app.css');
const worker = safeInline(readRoot('node_modules/pdfjs-dist/build/pdf.worker.min.js'));
const pdfjs = safeInline(readRoot('node_modules/pdfjs-dist/build/pdf.min.js'));
const appJs = safeInline(
  read('core.js') + '\n' + read('emf.js') + '\n' + read('pptx.js') + '\n' + read('pult.js') + '\n' + read('display.js')
);

let html = read('template.html');

html = html.replace('<!--APP_CSS-->', () => '<style>\n' + css + '\n</style>');
html = html.replace('<!--PDF_WORKER-->',
  () => '<script type="text/plain" id="pdfWorkerSrc">\n' + worker + '\n</script>');
html = html.replace('<!--PDFJS_LIB-->', () => '<script>\n' + pdfjs + '\n</script>');
html = html.replace('<!--APP_JS-->', () => '<script>\n' + appJs + '\n</script>');

const outPub = join(root, 'public', 'quiz.html');
mkdirSync(join(root, 'public'), { recursive: true });
writeFileSync(outPub, html);

const outDl = join(root, 'download', 'quiz.html');
mkdirSync(join(root, 'download'), { recursive: true });
copyFileSync(outPub, outDl);

const kb = (Buffer.byteLength(html) / 1024).toFixed(0);
console.log('OK  public/quiz.html + download/quiz.html  (' + kb + ' КБ)');
