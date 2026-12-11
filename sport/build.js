// Baut dist/: index.html (App) + lib/ (PDF-Leser, Texterkennung; nur bei Bedarf geladen)
// und dist/Spielesammlung.html (PC: eine einzige Datei inkl. aller Bibliotheken, per Doppelklick öffnen).
const fs = require('fs');
const path = require('path');
const src = (f) => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8');
const safe = (js) => js.replace(/<\/script/gi, '<\\/script');
const scripts = ['zip.js', 'core.js', 'importer.js', 'pdf.js', 'store.js', 'ui.js'].map((f) => '<script>' + safe(src(f)) + '</script>').join('\n');
const html = src('template.html').replace('<!--LIBS-->', () => scripts);
const dist = path.join(__dirname, 'dist');
fs.mkdirSync(path.join(dist, 'lib'), { recursive: true });
fs.writeFileSync(path.join(dist, 'index.html'), html);
for (const f of ['manifest.webmanifest', 'icon.svg', 'sw.js']) fs.copyFileSync(path.join(__dirname, 'src', f), path.join(dist, f));
const tdir = path.dirname(require.resolve('tesseract.js/package.json'));
const cdir = path.dirname(require.resolve('tesseract.js-core/package.json'));
const ddir = path.dirname(require.resolve('@tesseract.js-data/deu/package.json'));
const pdir = path.dirname(require.resolve('pdfjs-dist/package.json'));
const L = {
  tmain: [path.join(tdir, 'dist', 'tesseract.min.js'), 'tesseract.min.js'],
  tworker: [path.join(tdir, 'dist', 'worker.min.js'), 'worker.min.js'],
  tcore: [path.join(cdir, 'tesseract-core-simd-lstm.wasm.js'), 'tesseract-core-simd-lstm.wasm.js'],
  tcore2: [path.join(cdir, 'tesseract-core-lstm.wasm.js'), 'tesseract-core-lstm.wasm.js'],
  deu: [path.join(ddir, '4.0.0_best_int', 'deu.traineddata.gz'), 'deu.traineddata.gz'],
  pmain: [path.join(pdir, 'legacy', 'build', 'pdf.min.js'), 'pdf.min.js'],
  pworker: [path.join(pdir, 'legacy', 'build', 'pdf.worker.min.js'), 'pdf.worker.min.js'],
};
for (const k in L) fs.copyFileSync(L[k][0], path.join(dist, 'lib', L[k][1]));
const read = (k) => fs.readFileSync(L[k][0], 'utf8');
const plain = (id, txt) => { if (/<\/script|<!--/i.test(txt)) throw new Error(id + ' enthält unzulässige Zeichenfolge'); return '<script type="text/plain" id="' + id + '">' + txt + '</script>'; };
const b64 = (k) => fs.readFileSync(L[k][0]).toString('base64');
const desk = [
  plain('tt-main', read('tmain')), plain('tt-worker', read('tworker')), plain('tt-core', read('tcore')), plain('tt-deu', b64('deu')),
  plain('pdf-main', read('pmain')), plain('pdf-worker', read('pworker')),
].join('\n');
const deskHtml = html.replace('</body>', () => desk + '\n</body>').replace(/<link rel="manifest"[^>]*>\s*/, '')
  .replace('href="icon.svg"', () => 'href="data:image/svg+xml;base64,' + Buffer.from(src('icon.svg')).toString('base64') + '"');
fs.writeFileSync(path.join(dist, 'Spielesammlung.html'), deskHtml);
console.log('dist/Spielesammlung.html', (deskHtml.length / 1048576).toFixed(1) + ' MB');
console.log('dist/index.html', (html.length / 1024).toFixed(0) + ' KB');
