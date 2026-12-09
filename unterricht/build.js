// Baut dist/: index.html (ExcelJS + App-Code eingebettet) und lib/ (Texterkennung, wird nur bei Bedarf geladen).
const fs = require('fs');
const path = require('path');
const src = (f) => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8');
const lib = fs.readFileSync(require.resolve('exceljs/dist/exceljs.min.js'), 'utf8');
const safe = (js) => js.replace(/<\/script/gi, '<\\/script');
const scripts = [lib, src('core.js'), src('excelio.js'), src('ttocr.js'), src('ui.js')].map((js) => '<script>' + safe(js) + '</script>').join('\n');
const html = src('template.html').replace('<!--LIBS-->', () => scripts);
const dist = path.join(__dirname, 'dist');
fs.mkdirSync(path.join(dist, 'lib'), { recursive: true });
fs.writeFileSync(path.join(dist, 'index.html'), html);
for (const f of ['manifest.webmanifest', 'icon.svg', 'sw.js']) {
  if (fs.existsSync(path.join(__dirname, 'src', f))) fs.copyFileSync(path.join(__dirname, 'src', f), path.join(dist, f));
}
// Tesseract (Texterkennung für den Stundenplan), offline
const tdir = path.dirname(require.resolve('tesseract.js/package.json'));
const cdir = path.dirname(require.resolve('tesseract.js-core/package.json'));
const ddir = path.dirname(require.resolve('@tesseract.js-data/deu/package.json'));
const copies = [
  [path.join(tdir, 'dist', 'tesseract.min.js'), 'tesseract.min.js'],
  [path.join(tdir, 'dist', 'worker.min.js'), 'worker.min.js'],
  [path.join(cdir, 'tesseract-core-simd-lstm.wasm.js'), 'tesseract-core-simd-lstm.wasm.js'],
  [path.join(cdir, 'tesseract-core-lstm.wasm.js'), 'tesseract-core-lstm.wasm.js'],
  [path.join(ddir, '4.0.0_best_int', 'deu.traineddata.gz'), 'deu.traineddata.gz'],
];
let total = html.length;
for (const [from, to] of copies) { fs.copyFileSync(from, path.join(dist, 'lib', to)); total += fs.statSync(from).size; }
console.log('dist/index.html', (html.length / 1024).toFixed(0) + ' KB, gesamt', (total / 1048576).toFixed(1) + ' MB');
