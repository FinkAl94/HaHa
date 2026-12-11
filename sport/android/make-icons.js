// Erzeugt build/icons/mipmap-*/ic_launcher.png aus src/icon.svg (mit Playwright/Chromium)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const svg = fs.readFileSync(path.join(__dirname, '..', 'src', 'icon.svg'), 'utf8');
  const b = await chromium.launch(); const p = await b.newPage();
  for (const [d, s] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
    await p.setViewportSize({ width: s, height: s });
    await p.setContent('<html><body style="margin:0;background:transparent">' + svg.replace('<svg ', '<svg width="' + s + '" height="' + s + '" ') + '</body></html>');
    const dir = path.join(__dirname, '..', 'build', 'icons', 'mipmap-' + d); fs.mkdirSync(dir, { recursive: true });
    await p.screenshot({ path: path.join(dir, 'ic_launcher.png'), omitBackground: true });
  }
  await b.close();
})();
