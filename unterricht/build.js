// Baut dist/index.html als eine einzige Offline-Datei (ExcelJS + App-Code eingebettet).
const fs = require('fs');
const path = require('path');
const src = (f) => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8');
const lib = fs.readFileSync(require.resolve('exceljs/dist/exceljs.min.js'), 'utf8');
const safe = (js) => js.replace(/<\/script/gi, '<\\/script');
const scripts = [lib, src('core.js'), src('excelio.js'), src('ui.js')].map((js) => '<script>' + safe(js) + '</script>').join('\n');
const html = src('template.html').replace('<!--LIBS-->', () => scripts);
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist', 'index.html'), html);
for (const f of ['manifest.webmanifest', 'icon.svg', 'sw.js']) {
  if (fs.existsSync(path.join(__dirname, 'src', f))) fs.copyFileSync(path.join(__dirname, 'src', f), path.join(__dirname, 'dist', f));
}
console.log('dist/index.html', (html.length / 1024).toFixed(0) + ' KB');
