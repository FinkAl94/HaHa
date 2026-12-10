/* Unterrichtsplaner – Stundenplan aus einem Bild (Screenshot, z. B. WebUntis) lesen.
   Vollständig offline: Texterkennung mit Tesseract (Deutsch), Blockerkennung über Farbflächen. */
(function (root) {
  'use strict';

  const DAY_RE = /^(mo|di|mi|do|fr)(ntag|enstag|ttwoch|nnerstag|eitag)?\.?$/i;
  const DAY_IDX = { mo: 1, di: 2, mi: 3, do: 4, fr: 5 };

  // Analyse: img = {width, height, data(RGBA)}, words = [{t, x0, y0, x1, y1}]
  // ocrCrop(x0, y0, x1, y1, invert) -> Promise<string>
  async function analyze(img, words, ocrCrop, onStep) {
    const W = img.width, H = img.height, D = img.data;
    const lum = (x, y) => { const i = (y * W + x) * 4; return 0.299 * D[i] + 0.587 * D[i + 1] + 0.114 * D[i + 2]; };
    const warn = [];

    // 1) Wochentage (Spalten)
    const dayWords = words.filter((w) => DAY_RE.test(w.t)).map((w) => ({ wd: DAY_IDX[w.t.slice(0, 2).toLowerCase()], cx: (w.x0 + w.x1) / 2, y1: w.y1 }));
    const byDay = {};
    dayWords.forEach((d) => { if (!byDay[d.wd] || d.y1 < byDay[d.wd].y1) byDay[d.wd] = d; });
    const found = Object.keys(byDay).map(Number).sort();
    if (found.length < 3) throw new Error('Die Wochentage (Mo–Fr) wurden im Bild nicht gefunden.');
    // lineare Anpassung x = a + b*wd, damit fehlende Tage ergänzt werden
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    found.forEach((d) => { const x = byDay[d].cx; sx += d; sy += x; sxx += d * d; sxy += d * x; });
    const n = found.length, b = (n * sxy - sx * sy) / (n * sxx - sx * sx), a = (sy - b * sx) / n;
    const centers = [1, 2, 3, 4, 5].map((d) => byDay[d] ? byDay[d].cx : a + b * d);
    const headerY = Math.max.apply(null, found.map((d) => byDay[d].y1));

    // 2) Uhrzeiten (linke Spalte) -> Stunden
    const timeWords = words.filter((w) => /^\d{1,2}[:.]\d{2}$/.test(w.t) && w.y0 > headerY && w.x1 < centers[0] - b * 0.35)
      .map((w) => { const p = w.t.split(/[:.]/); return { cy: (w.y0 + w.y1) / 2, m: +p[0] * 60 + +p[1], x1: w.x1 }; })
      .filter((t) => t.m >= 6 * 60 && t.m <= 20 * 60)
      .sort((p, q) => p.cy - q.cy);
    const times = [];
    timeWords.forEach((t) => { if (!times.length || (t.m > times[times.length - 1].m && t.cy > times[times.length - 1].cy + 5)) times.push(t); });
    if (times.length < 3) throw new Error('Die Uhrzeiten am linken Rand wurden nicht erkannt.');
    const periods = [];
    for (let i = 0; i + 1 < times.length; i++) {
      const d = times[i + 1].m - times[i].m;
      if (d >= 30 && d <= 100) periods.push({ n: periods.length + 1, m0: times[i].m, m1: times[i + 1].m });
    }
    const y2m = (y) => {
      let i = 0;
      while (i + 2 < times.length && y > times[i + 1].cy) i++;
      const p = times[i], q = times[i + 1];
      return p.m + (y - p.cy) * (q.m - p.m) / (q.cy - p.cy);
    };
    const gridLeft = Math.max.apply(null, times.map((t) => t.x1)) + 4;
    const top = Math.round(Math.max(headerY + 8, times[0].cy - (times[1].cy - times[0].cy) * 0.6)), bottom = Math.min(H - 1, Math.round(times[times.length - 1].cy + (times[times.length - 1].cy - times[times.length - 2].cy)));

    // 3) Hintergrundhelligkeit (häufigster Wert im Raster)
    const hist = new Array(256).fill(0);
    for (let y = top; y < bottom; y += 3) for (let x = Math.round(gridLeft); x < W; x += 3) hist[Math.round(lum(x, y))]++;
    const bg = hist.indexOf(Math.max.apply(null, hist));
    const isBlock = (x, y) => Math.abs(lum(x, y) - bg) > 14;

    // 4) Blöcke je Spalte
    const cols = centers.map((c, i) => ({ wd: i + 1, left: i === 0 ? Math.max(gridLeft, c - b / 2) : (centers[i - 1] + c) / 2, right: i === 4 ? Math.min(W, c + b / 2) : (c + centers[i + 1]) / 2 }));
    const blocks = [];
    cols.forEach((c) => {
      const w = c.right - c.left;
      const sx0 = Math.round(c.left + w * 0.08), sx1 = Math.round(c.left + w * 0.4);
      let run = null;
      for (let y = top; y <= bottom; y++) {
        let k = 0;
        for (let x = sx0; x < sx1; x++) if (isBlock(x, y)) k++;
        const inb = y < bottom && k / (sx1 - sx0) > 0.6;
        if (inb && !run) run = { y0: y };
        if (!inb && run) { if (y - run.y0 > 14) blocks.push({ c: c, y0: run.y0, y1: y }); run = null; }
      }
    });
    const entries = [], ignored = [];
    let done = 0;
    for (const bl of blocks) {
      const my = Math.round((bl.y0 + bl.y1) / 2);
      let xs = Math.round(bl.c.left + (bl.c.right - bl.c.left) * 0.2);
      while (xs > bl.c.left && isBlock(xs - 1, my)) xs--;
      let xe = xs;
      while (xe < bl.c.right - 1 && (isBlock(xe + 1, my) || isBlock(xe + 2, my) || isBlock(xe + 3, my))) xe++;
      const m0 = y2m(bl.y0), m1 = y2m(bl.y1);
      const ps = periods.filter((p) => Math.min(m1, p.m1) - Math.max(m0, p.m0) > 0.5 * (p.m1 - p.m0)).map((p) => p.n);
      // Helligkeit der Blockfläche bestimmen (für Invertierung)
      let s = 0, cnt = 0;
      for (let x = xs + 2; x < xe - 2; x += 2) { s += lum(x, bl.y0 + 3); cnt++; }
      const dark = cnt ? s / cnt < 128 : true;
      const pad = 4;
      const text = await ocrCrop(xs + pad, bl.y0 + pad, Math.max(xs + pad + 8, xe - pad), Math.max(bl.y0 + pad + 8, bl.y1 - pad), dark);
      done++;
      if (onStep) onStep(done, blocks.length);
      const parsed = parseBlock(text);
      if (!parsed.label) continue;
      if (!ps.length) { if (m1 > periods[0].m0) ignored.push(parsed.label); continue; } // Aufsicht, Pause o. Ä.
      ps.forEach((p) => entries.push({ wd: bl.c.wd, p: p, label: parsed.label, room: parsed.room }));
    }
    unifyLabels(entries);
    const pr = periods.map((p) => ({ n: p.n, start: hm(p.m0), end: hm(p.m1) }));
    if (!entries.length) warn.push('Es wurden keine Unterrichtsblöcke erkannt.');
    return { entries: entries, periods: pr, ignored: ignored, warnings: warn };
  }

  function hm(m) { m = Math.round(m); const h = Math.floor(m / 60), mi = m % 60; return (h < 10 ? '0' : '') + h + ':' + (mi < 10 ? '0' : '') + mi; }

  function cleanLine(s) {
    return String(s || '').replace(/[|©®°•¢{}\[\]<>~=_“”"'`]/g, ' ').replace(/(\.\.\.|…)+$/, '').replace(/\s+/g, ' ').replace(/^[^A-Za-z0-9ÄÖÜäöü]+|[^A-Za-z0-9ÄÖÜäöüß)]+$/g, '').trim();
  }
  function parseBlock(text) {
    const lines = String(text || '').split(/\n/).map(cleanLine).filter((l) => l.length >= 1 && /[A-Za-z0-9ÄÖÜäöü]/.test(l) && !/^(i|id|ii|ci|\d)$/i.test(l));
    if (!lines.length) return { label: '', room: '' };
    const cls = lines[0], sub = lines[1] || '';
    // Raum erkennt man an Punkt + Ziffern (z. B. „G A.1.048“); sonst gilt: 1. Zeile Klasse, 2. Zeile Fach, 3. Zeile Raum
    const strongRoom = (l) => /[A-Za-z]\s?\.?\d+\.\d+/.test(l) || /\.\d{3}/.test(l);
    let label = cls, room = '';
    if (sub && !strongRoom(sub)) { label += ' ' + sub; room = lines[2] || ''; } else room = sub;
    return { label: label.replace(/\s+/g, ' ').trim(), room: room };
  }
  // gleiche Kurse mit leicht abweichender Schreibweise vereinheitlichen (häufigste Schreibweise gewinnt)
  function unifyLabels(entries) {
    const key = (l) => l.toLowerCase().replace(/[\s.\-_]/g, '');
    const count = {};
    entries.forEach((e) => { const k = key(e.label); count[k] = count[k] || {}; count[k][e.label] = (count[k][e.label] || 0) + 1; });
    entries.forEach((e) => { const c = count[key(e.label)]; e.label = Object.keys(c).sort((p, q) => c[q] - c[p])[0]; });
  }

  // ---------- Browser ----------
  let tessLoading = null;
  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Texterkennung konnte nicht geladen werden (' + src + ').')); document.head.appendChild(s); });
  }
  // Desktop-Einzeldatei: alles ist in der HTML-Datei eingebettet (funktioniert auch per Doppelklick, file://)
  function embedded() { return document.getElementById('tt-worker') && document.getElementById('tt-core') && document.getElementById('tt-deu'); }
  let embedUrl = null;
  const VIRT = 'https://tesseract.invalid';
  function embeddedWorkerUrl() {
    if (embedUrl) return embedUrl;
    const txt = (id) => document.getElementById(id).textContent;
    // Kern direkt im Worker ausführen; importScripts(Kern) überspringen, fetch(Sprachdaten) aus der Datei bedienen
    const pre = '\n;(function(){var V=' + JSON.stringify(VIRT) + ';var imp=self.importScripts;self.importScripts=function(){var a=[].slice.call(arguments).filter(function(u){return String(u).indexOf(V)!==0});if(a.length)return imp.apply(self,a)};' +
      'var f=self.fetch;self.fetch=function(u){if(String(u).indexOf(V)===0){var b=atob(self.__DEU.replace(/\\s+/g,""));var d=new Uint8Array(b.length);for(var i=0;i<b.length;i++)d[i]=b.charCodeAt(i);return Promise.resolve(new Response(d,{status:200}))}return f.apply(self,arguments)}})();\n';
    embedUrl = URL.createObjectURL(new Blob([txt('tt-core'), '\n;self.__DEU=' + JSON.stringify(txt('tt-deu')) + ';', pre, txt('tt-worker')], { type: 'application/javascript' }));
    return embedUrl;
  }
  async function getWorker(onStatus) {
    if (embedded()) {
      return root.Tesseract.createWorker('deu', 1, {
        workerPath: embeddedWorkerUrl(), corePath: VIRT + '/core.js', langPath: VIRT, gzip: true, workerBlobURL: false, cacheMethod: 'none',
        logger: (m) => { if (onStatus && m && m.status) onStatus(m.status, m.progress); },
      });
    }
    if (!root.Tesseract) { tessLoading = tessLoading || loadScript('lib/tesseract.min.js'); await tessLoading; }
    const base = new URL('lib/', location.href).href;
    return root.Tesseract.createWorker('deu', 1, {
      workerPath: base + 'worker.min.js', corePath: base, langPath: base, gzip: true, cacheMethod: 'none', workerBlobURL: false,
      logger: (m) => { if (onStatus && m && m.status) onStatus(m.status, m.progress); },
    });
  }
  async function fileToCanvas(file) {
    const url = URL.createObjectURL(file);
    try {
      const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Bild konnte nicht geöffnet werden.')); i.src = url; });
      let w = im.naturalWidth, h = im.naturalHeight;
      const sc = w > 1600 ? 1600 / w : 1;
      const cv = document.createElement('canvas'); cv.width = Math.round(w * sc); cv.height = Math.round(h * sc);
      cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
      return cv;
    } finally { URL.revokeObjectURL(url); }
  }
  async function recognizeFile(file, onStatus) {
    const cv = await fileToCanvas(file);
    const ctx = cv.getContext('2d');
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    onStatus && onStatus('Texterkennung wird geladen …');
    const worker = await getWorker();
    try {
      onStatus && onStatus('Bild wird gelesen …');
      const r = await worker.recognize(cv);
      const words = [];
      (r.data.words || []).forEach((w) => words.push({ t: w.text.trim(), x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 }));
      if (!words.length && r.data.blocks) r.data.blocks.forEach((bk) => bk.paragraphs.forEach((p) => p.lines.forEach((l) => l.words.forEach((w) => words.push({ t: w.text.trim(), x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 })))));
      const ocrCrop = async (x0, y0, x1, y1, invert) => {
        const sc = 2, c = document.createElement('canvas');
        c.width = (x1 - x0) * sc; c.height = (y1 - y0) * sc;
        const g = c.getContext('2d');
        g.imageSmoothingEnabled = true;
        g.drawImage(cv, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
        const id = g.getImageData(0, 0, c.width, c.height), d = id.data;
        for (let i = 0; i < d.length; i += 4) { let l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; if (invert) l = 255 - l; d[i] = d[i + 1] = d[i + 2] = l; }
        g.putImageData(id, 0, 0);
        const rr = await worker.recognize(c);
        return rr.data.text || '';
      };
      return await analyze(img, words, ocrCrop, (i, n) => onStatus && onStatus('Blöcke werden gelesen … ' + i + '/' + n));
    } finally { await worker.terminate(); }
  }

  const api = { analyze: analyze, parseBlock: parseBlock, recognizeFile: recognizeFile };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TTOCR = api;
})(this);
