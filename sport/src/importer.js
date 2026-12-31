/* Spielesammlung – Dateien einlesen (TXT, MD, DOCX, PPTX, PDF, Bilder per Texterkennung, XLSX),
   in einzelne Spiele aufteilen und Felder erkennen. Aufteilen/Erkennen läuft auch in Node (Tests). */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const Core = isNode ? require('./core.js') : root.Core;
  const Zip = isNode ? require('./zip.js') : root.Zip;

  // ---------- Feldbezeichnungen ----------
  const LABELS = [
    ['material', /^(material(ien)?|ger[äa]te|ben[öo]tigtes material|materialbedarf)\b/i],
    ['spieler', /^(spieler(anzahl|zahl)?|anzahl( der)? (spieler(innen)?|teilnehmer(innen)?|personen)|teilnehmer(zahl)?|gruppengr[öo](ß|ss)e|personen(zahl)?)\b/i],
    ['jg', /^(alter|altersstufe|jahrgangs?stufe|jgst\.?|klassen?(stufe)?|zielgruppe)\b/i],
    ['dauer', /^(dauer|spieldauer|spielzeit|zeit(bedarf)?)\b/i],
    ['varianten', /^(varianten?|variationen?|abwandlung(en)?|erweiterung(en)?|weitere m[öo]glichkeiten|differenzierung)\b/i],
    ['ablauf', /^(ablauf|spielablauf|spielbeschreibung|beschreibung|regeln|spielregeln|spielidee|durchf[üu]hrung|so geht'?s|spielverlauf)\b/i],
    ['kurz', /^(ziel|spielziel|lernziel|idee|kurzbeschreibung|worum geht'?s)\b/i],
    ['notizen', /^(hinweis(e)?|sicherheit(shinweise)?|tipps?|achtung|organisation|aufbau|vorbereitung|bemerkung(en)?|anmerkung(en)?)\b/i],
    ['intens', /^(intensit[äa]t|belastung)\b/i],
  ];
  // Zeile ist eine Feldbezeichnung, ggf. mit Inhalt dahinter: „Material: Bälle“ oder nur „Material“
  function labelOf(line) {
    const t = line.replace(/^[\s•\-–*#>]+/, '').replace(/\*\*/g, '').trim();
    for (const [f, re] of LABELS) {
      const m = re.exec(t);
      if (!m) continue;
      const rest = t.slice(m[0].length);
      if (/^\s*[:\-–]/.test(rest)) return { f: f, rest: rest.replace(/^\s*[:\-–]\s*/, '') };
      if (!rest.trim()) return { f: f, rest: '' };
    }
    return null;
  }

  // ---------- Aufteilen ----------
  // paras: [{ t, h (0 = Text, 1–3 = Überschrift), imgs: [{ bytes, mime }] }]
  function isTitleLike(t) {
    const s = t.trim();
    if (!s || s.length > 60) return false;
    if (/[.,;:!?]$/.test(s) && !/^\d+[.)]\s/.test(s)) return false;
    if (s.split(/\s+/).length > 8) return false;
    if (/^[-•*]/.test(s)) return false;
    return /[A-Za-zÄÖÜäöüß]/.test(s);
  }
  function split(paras) {
    paras = paras.filter((p) => p.t.trim() || (p.imgs && p.imgs.length));
    const isHead = (p) => p.h > 0 && p.t.trim() && !labelOf(p.t);
    let heads = paras.map(isHead);
    if (heads.filter(Boolean).length < 2) {
      // keine (brauchbaren) Überschriften: kurze Titelzeilen vor längerem Text, oder „1. Name“
      heads = paras.map((p, i) => {
        if (labelOf(p.t)) return false;
        const nx = paras[i + 1];
        if (/^\s*\d{1,3}\s*[.)]\s+\S/.test(p.t) && isTitleLike(p.t.replace(/^\s*\d{1,3}\s*[.)]\s+/, ''))) return true;
        const prevBlank = i === 0 || p.blankBefore || (paras[i - 1] && /[.!?:]$/.test(paras[i - 1].t.trim()));
        return isTitleLike(p.t) && prevBlank && nx && !isHead(nx) && (nx.t.length > p.t.length || labelOf(nx.t));
      });
      if (heads.filter(Boolean).length < 2) heads = paras.map((p, i) => i === 0);
    }
    const cands = [];
    let cur = null;
    paras.forEach((p, i) => {
      if (heads[i] || !cur) {
        cur = { name: heads[i] ? cleanTitle(p.t) : '', lines: [], imgs: [] };
        if (!heads[i]) cur.lines.push(p.t);
        cands.push(cur);
      } else cur.lines.push(p.t);
      if (p.imgs) cur.imgs.push.apply(cur.imgs, p.imgs);
    });
    // reine Titel ohne Text (z. B. Dokumentüberschrift) entfernen, wenn danach Spiele kommen
    cands.forEach((c) => { if (!c.name) c.name = cleanTitle(c.lines.shift() || 'Neues Spiel'); });
    const out = cands.filter((c) => c.lines.join('').trim() || c.imgs.length || cands.length === 1);
    out.forEach((c) => { c.game = fields(c.name, c.lines); });
    return out;
  }
  function cleanTitle(t) { return t.replace(/^\s*(spiel\s*)?\d{1,3}\s*[.):]\s*/i, '').replace(/^[#*\s]+|[*\s:]+$/g, '').trim(); }

  // ---------- Felder erkennen ----------
  function fields(name, lines) {
    const bucket = { ablauf: [], kurz: [], material: [], spieler: [], jg: [], dauer: [], varianten: [], notizen: [], intens: [] };
    let field = 'ablauf';
    for (const raw of lines) {
      const line = raw.replace(/\s+$/, '');
      const lb = labelOf(line);
      if (lb) {
        field = lb.f;
        if (lb.rest) bucket[field].push(lb.rest);
        // einzeilige Angaben: danach zurück zum Ablauf
        if (lb.rest && ['spieler', 'jg', 'dauer', 'intens', 'kurz'].indexOf(field) >= 0) field = 'ablauf';
        continue;
      }
      bucket[field].push(line);
    }
    const j = (k) => bucket[k].join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const g = { name: name, ablauf: j('ablauf'), kurz: j('kurz'), varianten: j('varianten'), notizen: j('notizen'), material: j('material'), ohneMat: false, kats: [] };
    if (/^(kein(e|es|s|er)?|ohne|nichts|-|–)(\b|$)/i.test(g.material.trim())) { g.ohneMat = true; g.material = ''; }
    const sp = Core.parseRange(j('spieler')); g.spMin = sp.min; g.spMax = sp.max;
    const jgTxt = j('jg');
    if (jgTxt) {
      const r = Core.parseRange(jgTxt);
      const ages = /jahr|alter|j\./i.test(jgTxt) && !/klasse|jgst|jahrgang/i.test(jgTxt);
      const conv = (v) => v === null ? null : ages ? Math.min(13, Math.max(1, v - 5)) : v;
      g.jgVon = conv(r.min); g.jgBis = conv(r.max);
      if (g.jgVon !== null && g.jgVon > 13) g.jgVon = null;
      if (g.jgBis !== null && g.jgBis > 13) g.jgBis = null;
    }
    const d = j('dauer').match(/(\d+)/); g.dauer = d ? +d[1] : null;
    const it = Core.fold(j('intens'));
    g.intens = /hoch|stark|intensiv/.test(it) ? 'hoch' : /mittel/.test(it) ? 'mittel' : /niedrig|gering|leicht|ruhig/.test(it) ? 'niedrig' : '';
    if (!g.kurz) {
      const first = g.ablauf.replace(/\n+/g, ' ').match(/^(.{20,180}?[.!?])(\s|$)/);
      g.kurz = first ? first[1] : g.ablauf.length <= 180 ? g.ablauf.replace(/\n+/g, ' ') : '';
    }
    return g;
  }

  // Kategorie-Vorschläge nach Stichwörtern im Namen und Text
  const KEYS = [
    ['k-aufwaermen', /aufw[äa]rm|warm.?up/], ['k-fang-und-laufspiele', /fang|f[äa]nger|jagd|jagen|laufspiel|r[äa]uber|verfolg/],
    ['k-staffeln-und-wettkaempfe', /staffel|wettkampf|wettlauf/], ['k-ruhe-und-abschlussspiele', /ruhe|entspann|abschluss|cool.?down|stille/],
    ['k-kooperation-und-vertrauen', /kooperat|vertrau|teambuild|gemeinsam l[öo]s/], ['k-koordination-und-reaktion', /reaktion|koordinat|gleichgewicht/],
    ['k-spiele-mit-grossgeraeten', /kasten|barren|reck|trampolin|weichboden|sprossenwand|langbank|bock/],
    ['k-rueckschlagspiele', /badminton|tennis|volley|indiaca|rückschlag|ruckschlag/], ['k-wurf-und-zielspiele', /wurf|werf|ziel(spiel|wurf)|treff|abwurf|brennball|v[öo]lkerball/],
  ];
  function suggestCats(g, existing) {
    const t = Core.fold(g.name + ' ' + g.kurz + ' ' + g.ablauf.slice(0, 300));
    return KEYS.filter(([id, re]) => existing[id] && !existing[id].del && re.test(t)).map(([id]) => id);
  }

  // ---------- Text aus Dateien ----------
  function xml(s) { return new DOMParser().parseFromString(s, 'application/xml'); }
  function byTag(el, ns, local) { return Array.from(el.getElementsByTagNameNS(ns, local)); }
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
  const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp' };
  function relMap(doc, base) {
    const m = {};
    if (!doc) return m;
    for (const r of doc.getElementsByTagName('Relationship')) {
      let t = r.getAttribute('Target');
      if (/^\//.test(t)) t = t.slice(1);
      else { const parts = (base + t).split('/'); const out = []; for (const p of parts) { if (p === '..') out.pop(); else if (p !== '.') out.push(p); } t = out.join('/'); }
      m[r.getAttribute('Id')] = t;
    }
    return m;
  }
  async function zipImg(z, path) {
    const ext = (path.split('.').pop() || '').toLowerCase();
    if (!MIME[ext]) return null; // EMF/WMF usw. kann der Browser nicht zeigen
    const b = await z.get(path); return b ? { bytes: b, mime: MIME[ext] } : null;
  }

  function textParas(text, md) {
    const out = []; let blank = true;
    text.replace(/\r\n?/g, '\n').split('\n').forEach((line) => {
      if (!line.trim()) { blank = true; return; }
      let h = 0, t = line;
      if (md) {
        const m = /^(#{1,6})\s+(.*)$/.exec(line);
        if (m) { h = Math.min(3, m[1].length); t = m[2]; }
        else if (/^\s*\*\*[^*]+\*\*\s*$/.test(line) || /^\s*__[^_]+__\s*$/.test(line)) { h = 3; t = line.replace(/[*_]/g, ''); }
        t = t.replace(/\*\*|__/g, '').replace(/^\s*[-*+]\s+/, '• ');
      }
      out.push({ t: t.trim(), h: h, blankBefore: blank }); blank = false;
    });
    return out;
  }

  async function docxParas(u8) {
    const z = Zip.read(u8);
    const doc = xml(await z.text('word/document.xml'));
    const rels = relMap(z.has('word/_rels/document.xml.rels') ? xml(await z.text('word/_rels/document.xml.rels')) : null, 'word/');
    const headStyles = {};
    if (z.has('word/styles.xml')) {
      for (const s of byTag(xml(await z.text('word/styles.xml')), W, 'style')) {
        const id = s.getAttributeNS(W, 'styleId'); const nm = byTag(s, W, 'name')[0];
        const name = ((nm && nm.getAttributeNS(W, 'val')) || id || '').toLowerCase();
        const m = /(heading|überschrift|berschrift)\s*(\d)/.exec(name);
        if (m) headStyles[id] = Math.min(3, +m[2]);
        else if (name === 'title' || name === 'titel') headStyles[id] = 1;
      }
    }
    const out = [];
    for (const p of byTag(doc, W, 'p')) {
      let t = ''; let boldAll = true, any = false;
      for (const r of byTag(p, W, 'r')) {
        const rt = byTag(r, W, 't').map((x) => x.textContent).join('') + (byTag(r, W, 'tab').length ? '\t' : '');
        if (rt.trim()) { any = true; const b = byTag(r, W, 'b')[0]; if (!b || b.getAttributeNS(W, 'val') === '0' || b.getAttributeNS(W, 'val') === 'false') boldAll = false; }
        t += rt;
        if (byTag(r, W, 'br').length) t += '\n';
      }
      const ps = byTag(p, W, 'pStyle')[0];
      let h = ps ? headStyles[ps.getAttributeNS(W, 'val')] || 0 : 0;
      if (!h && any && boldAll && t.trim().length <= 60) h = 3;
      const imgs = [];
      for (const bl of byTag(p, A, 'blip')) { const rid = bl.getAttributeNS(R, 'embed'); if (rid && rels[rid]) { const im = await zipImg(z, rels[rid]); if (im) imgs.push(im); } }
      const list = byTag(p, W, 'numPr').length ? '• ' : '';
      t.split('\n').forEach((line, i) => out.push({ t: (i === 0 ? list : '') + line.trim(), h: i === 0 ? h : 0, imgs: i === 0 ? imgs : [] }));
    }
    return out;
  }

  async function pptxParas(u8) {
    const z = Zip.read(u8);
    const slides = z.names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => +a.match(/(\d+)\.xml/)[1] - +b.match(/(\d+)\.xml/)[1]);
    const out = [];
    for (const s of slides) {
      const doc = xml(await z.text(s));
      const relPath = s.replace('slides/', 'slides/_rels/') + '.rels';
      const rels = relMap(z.has(relPath) ? xml(await z.text(relPath)) : null, 'ppt/slides/');
      let title = ''; const body = [];
      for (const sp of byTag(doc, P, 'sp')) {
        const ph = byTag(sp, P, 'ph')[0]; const type = ph ? ph.getAttribute('type') : '';
        const paras = byTag(sp, A, 'p').map((ap) => byTag(ap, A, 't').map((x) => x.textContent).join('').trim()).filter(Boolean);
        if (!title && (type === 'title' || type === 'ctrTitle')) title = paras.join(' ');
        else body.push.apply(body, paras);
      }
      if (!title && body.length) title = body.shift();
      const imgs = [];
      for (const bl of byTag(doc, A, 'blip')) { const rid = bl.getAttributeNS(R, 'embed'); if (rid && rels[rid]) { const im = await zipImg(z, rels[rid]); if (im) imgs.push(im); } }
      if (!title && !body.length && !imgs.length) continue;
      out.push({ t: title || 'Folie ' + s.match(/(\d+)\.xml/)[1], h: 1, imgs: imgs });
      body.forEach((t) => out.push({ t: t, h: 0 }));
    }
    return out;
  }

  // ---------- Bibliotheken bei Bedarf laden (PC-Einzeldatei: eingebettet; App/Web: lib/) ----------
  function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Bibliothek fehlt: ' + src)); document.head.appendChild(s); }); }
  function embeddedText(id) { const el = document.getElementById(id); return el ? el.textContent : null; }
  let pdfLoading = null;
  async function pdfjs() {
    if (root.pdfjsLib) return root.pdfjsLib;
    pdfLoading = pdfLoading || (async () => {
      const main = embeddedText('pdf-main');
      if (main) {
        await loadScript(URL.createObjectURL(new Blob([main], { type: 'application/javascript' })));
        root.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([embeddedText('pdf-worker')], { type: 'application/javascript' }));
      } else {
        await loadScript('lib/pdf.min.js');
        root.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('lib/pdf.worker.min.js', location.href).href;
      }
      return root.pdfjsLib;
    })();
    return pdfLoading;
  }
  let tessLoading = null, embedUrl = null;
  const VIRT = 'https://tesseract.invalid';
  function embeddedWorkerUrl() {
    if (embedUrl) return embedUrl;
    const txt = (id) => document.getElementById(id).textContent;
    const pre = '\n;(function(){var V=' + JSON.stringify(VIRT) + ';var imp=self.importScripts;self.importScripts=function(){var a=[].slice.call(arguments).filter(function(u){return String(u).indexOf(V)!==0});if(a.length)return imp.apply(self,a)};' +
      'var f=self.fetch;self.fetch=function(u){if(String(u).indexOf(V)===0){var b=atob(self.__DEU.replace(/\\s+/g,""));var d=new Uint8Array(b.length);for(var i=0;i<b.length;i++)d[i]=b.charCodeAt(i);return Promise.resolve(new Response(d,{status:200}))}return f.apply(self,arguments)}})();\n';
    embedUrl = URL.createObjectURL(new Blob([txt('tt-core'), '\n;self.__DEU=' + JSON.stringify(txt('tt-deu')) + ';', pre, txt('tt-worker')], { type: 'application/javascript' }));
    return embedUrl;
  }
  let worker = null;
  let ocrProg = null; // Fortschritt der laufenden Erkennung (0…1), echt aus Tesseract
  const ocrLogger = (m) => { if (ocrProg && m && m.status === 'recognizing text') ocrProg(m.progress || 0); };
  async function ocrWorker(onStatus) {
    if (worker) return worker;
    onStatus && onStatus('Texterkennung wird geladen …');
    if (document.getElementById('tt-worker')) {
      if (!root.Tesseract) { const m = embeddedText('tt-main'); await loadScript(URL.createObjectURL(new Blob([m], { type: 'application/javascript' }))); }
      worker = await root.Tesseract.createWorker('deu', 1, { workerPath: embeddedWorkerUrl(), corePath: VIRT + '/core.js', langPath: VIRT, gzip: true, workerBlobURL: false, cacheMethod: 'none', logger: ocrLogger });
    } else {
      if (!root.Tesseract) { tessLoading = tessLoading || loadScript('lib/tesseract.min.js'); await tessLoading; }
      const base = new URL('lib/', location.href).href;
      worker = await root.Tesseract.createWorker('deu', 1, { workerPath: base + 'worker.min.js', corePath: base, langPath: base, gzip: true, cacheMethod: 'none', workerBlobURL: false, logger: ocrLogger });
    }
    return worker;
  }
  // Texterkennung → Zeilen mit Höhe (große Schrift = Überschrift)
  // Für die Texterkennung: kleine Bilder (z. B. PC-Screenshots) vergrößern, Graustufen, dunkle Ansichten (Dark Mode) umkehren
  function prepOcr(cv) {
    let c = cv; const m = Math.max(cv.width, cv.height);
    if (m < 1800) {
      const sc = Math.min(3, 1800 / m); c = document.createElement('canvas');
      c.width = Math.round(cv.width * sc); c.height = Math.round(cv.height * sc);
      const g0 = c.getContext('2d'); g0.imageSmoothingEnabled = true; g0.imageSmoothingQuality = 'high'; g0.drawImage(cv, 0, 0, c.width, c.height);
    }
    const g = c.getContext('2d'), id = g.getImageData(0, 0, c.width, c.height), d = id.data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) { const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; d[i] = d[i + 1] = d[i + 2] = l; sum += l; }
    if (sum / (d.length / 4) < 115) for (let i = 0; i < d.length; i += 4) { d[i] = d[i + 1] = d[i + 2] = 255 - d[i]; }
    g.putImageData(id, 0, 0);
    return c;
  }
  async function ocrCanvas(cv, onStatus) {
    cv = prepOcr(cv);
    const w = await ocrWorker(onStatus);
    ocrProg = (p) => onStatus && onStatus('Texterkennung ' + Math.round(p * 100) + ' %', p);
    let r;
    try { r = await w.recognize(cv); } finally { ocrProg = null; }
    const lines = [];
    (r.data.blocks || []).forEach((bk) => {
      (bk.paragraphs || []).forEach((p, pi) => (p.lines || []).forEach((l, li) => lines.push({ t: l.text.trim(), hgt: l.bbox.y1 - l.bbox.y0, blankBefore: li === 0 })));
    });
    if (!lines.length) return textParas(r.data.text || '', false);
    return byHeight(lines);
  }
  function byHeight(lines) {
    const hs = lines.filter((l) => l.t).map((l) => l.hgt).sort((a, b) => a - b);
    const med = hs[Math.floor(hs.length / 2)] || 1;
    return lines.filter((l) => l.t).map((l) => ({ t: l.t, h: l.hgt > med * 1.25 && l.t.length <= 60 ? 2 : 0, blankBefore: l.blankBefore }));
  }
  async function imageToCanvas(blob, maxSide) {
    const bmp = await createImageBitmap(blob);
    const sc = Math.min(1, (maxSide || 2000) / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * sc); cv.height = Math.round(bmp.height * sc);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    if (bmp.close) bmp.close();
    return cv;
  }

  async function pdfParas(u8, onStatus) {
    const lib = await pdfjs();
    const pdf = await lib.getDocument({ data: u8, isEvalSupported: false }).promise;
    const out = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const N = pdf.numPages;
      onStatus && onStatus('Seite ' + i + ' von ' + N, (i - 1) / N);
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      const items = tc.items.filter((it) => it.str !== undefined);
      const txt = items.map((it) => it.str).join('');
      if (txt.replace(/\s/g, '').length < 25) { // eingescannte Seite → Texterkennung
        const vp = page.getViewport({ scale: 2 });
        const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height;
        await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
        onStatus && onStatus('Seite ' + i + ' von ' + N + ': Texterkennung', (i - 1) / N);
        const ps = await ocrCanvas(cv, (t, f) => onStatus && onStatus('Seite ' + i + ' von ' + N + ': ' + t, (i - 1 + (f || 0)) / N));
        if (ps.length) ps[0].blankBefore = true;
        out.push.apply(out, ps);
        continue;
      }
      // Zeilen bilden (gleiche y-Position), Lücken > 1,5 Zeilen = Absatz
      const lines = []; let cur = null;
      items.forEach((it) => {
        const y = it.transform[5], hgt = Math.abs(it.transform[3]) || it.height || 10;
        if (!it.str.trim() && !it.hasEOL) return;
        if (!cur || Math.abs(cur.y - y) > hgt * 0.5) { cur = { y: y, t: '', hgt: hgt, bold: true }; lines.push(cur); }
        cur.t += it.str; cur.hgt = Math.max(cur.hgt, hgt);
        if (it.str.trim() && !/bold|black|heavy|semibold/i.test(it.fontName + ' ' + ((tc.styles[it.fontName] || {}).fontFamily || ''))) cur.bold = false;
      });
      let prevY = null, prevH = 0;
      const ls = lines.filter((l) => l.t.trim()).map((l) => {
        const gap = prevY === null ? 999 : Math.abs(prevY - l.y); const r = { t: l.t.replace(/\s+/g, ' ').trim(), hgt: l.hgt, bold: l.bold, blankBefore: gap > Math.max(prevH, l.hgt) * 1.7 };
        prevY = l.y; prevH = l.hgt; return r;
      });
      const ps = byHeight(ls);
      ps.forEach((p, k) => { if (!p.h && ls[k].bold && p.t.length <= 60 && !/[.,;]$/.test(p.t)) p.h = 3; });
      out.push.apply(out, ps);
    }
    return out;
  }

  // Einstieg: Datei → { paras } oder { games } (Excel-Vorlage) oder { json } (eigene Datei)
  async function readFile(file, onStatus) {
    const name = file.name || '', ext = (name.split('.').pop() || '').toLowerCase();
    const u8 = new Uint8Array(await file.arrayBuffer());
    if (ext === 'json') return { json: new TextDecoder().decode(u8) };
    if (ext === 'txt' || ext === 'md' || ext === 'markdown' || ext === 'text') return { paras: textParas(new TextDecoder().decode(u8), ext !== 'txt' && ext !== 'text') };
    if (ext === 'docx') { onStatus && onStatus('Word-Datei wird gelesen …'); return { paras: await docxParas(u8) }; }
    if (ext === 'pptx') { onStatus && onStatus('PowerPoint wird gelesen …'); return { paras: await pptxParas(u8) }; }
    if (ext === 'pdf') return { paras: await pdfParas(u8, onStatus) };
    if (ext === 'xlsx') return { games: await xlsxGames(u8) };
    if (/^image\//.test(file.type) || MIME[ext] || ext === 'heic') {
      onStatus && onStatus('Bild/Screenshot wird vorbereitet …');
      const cv = await imageToCanvas(file, 2200);
      const ps = await ocrCanvas(cv, onStatus);
      return { paras: ps, sourceImage: file };
    }
    if (ext === 'doc' || ext === 'ppt') throw new Error('Alte Office-Formate (.' + ext + ') bitte zuerst in Word/PowerPoint als .' + ext + 'x speichern.');
    throw new Error('Dateityp .' + ext + ' wird nicht unterstützt.');
  }

  // ---------- Excel: Export und Vorlage/Import ----------
  const COLS = [
    ['Name', 'name', 28], ['Kurzbeschreibung', 'kurz', 40], ['Ablauf / Regeln', 'ablauf', 60], ['Varianten', 'varianten', 40],
    ['Material', 'material', 28], ['Ohne Material', 'ohneMat', 10], ['Spieler von', 'spMin', 9], ['Spieler bis', 'spMax', 9],
    ['Jgst. von', 'jgVon', 8], ['Jgst. bis', 'jgBis', 8], ['Dauer (Min.)', 'dauer', 9], ['Intensität', 'intens', 11],
    ['Kategorien', 'kats', 30], ['Favorit', 'fav', 8], ['TPT', 'tpt', 6], ['Notizen', 'notizen', 40], ['ID', 'id', 14],
  ];
  function xlsxExport(st) {
    const cats = st.cats;
    const rows = [COLS.map((c) => c[0])];
    Core.sorted(Core.games(st)).forEach((g) => rows.push(COLS.map(([, k]) => {
      const v = g[k];
      if (k === 'kats') return v.filter((id) => cats[id] && !cats[id].del).map((id) => cats[id].name).join('; ');
      if (typeof v === 'boolean') return v ? 'ja' : '';
      return v === null ? '' : v;
    })));
    const crow = [['Kategorie', 'Anzahl Spiele']].concat(Core.cats(st).map((c) => [c.name, Core.games(st).filter((g) => g.kats.indexOf(c.id) >= 0).length]));
    return Zip.xlsxWrite([{ name: 'Spiele', rows: rows, widths: COLS.map((c) => c[2]) }, { name: 'Kategorien', rows: crow, widths: [32, 14] }]);
  }
  function xlsxTemplate() {
    const ex = ['Schwänzchenfangen', 'Alle versuchen, sich gegenseitig die Bänder zu klauen.', 'Jedes Kind steckt ein Parteiband hinten in den Hosenbund …', 'Mit Teams; mit Joker, der Bänder zurückgeben darf', 'Parteibänder', '', 8, 30, 5, 8, 10, 'hoch', 'Fang- und Laufspiele; Aufwärmen', 'ja', 'ja', 'Bänder nicht festknoten', ''];
    return Zip.xlsxWrite([{ name: 'Spiele', rows: [COLS.map((c) => c[0]), ex], widths: COLS.map((c) => c[2]) }]);
  }
  async function xlsxGames(u8) {
    const sheets = await Zip.xlsxRead(u8, xml);
    const sh = sheets.find((s) => Core.fold(s.name) === 'spiele') || sheets[0];
    if (!sh || !sh.rows.length) throw new Error('Die Excel-Datei ist leer.');
    const norm = (s) => Core.fold(s).replace(/[^a-z0-9]/g, '');
    const alias = {};
    COLS.forEach(([h, k]) => { alias[norm(h)] = k; });
    Object.assign(alias, { titel: 'name', spiel: 'name', beschreibung: 'ablauf', ablauf: 'ablauf', regeln: 'ablauf', spielervon: 'spMin', spielerbis: 'spMax', jgstvon: 'jgVon', jgstbis: 'jgBis', dauer: 'dauer', dauermin: 'dauer', kategorie: 'kats', favoriten: 'fav', ohnematerial: 'ohneMat', spieler: 'spieler', jahrgangsstufe: 'jg', jgst: 'jg' });
    const head = sh.rows[0].map((h) => alias[norm(h)] || null);
    if (head.indexOf('name') < 0) throw new Error('In der ersten Zeile fehlt die Spalte „Name“.');
    const yes = (v) => /^(ja|x|1|true|wahr|yes)$/i.test(String(v).trim());
    return sh.rows.slice(1).map((r) => {
      const g = { kats: [] };
      head.forEach((k, i) => {
        if (!k) return; const v = r[i] === undefined ? '' : r[i];
        if (k === 'ohneMat' || k === 'fav' || k === 'tpt') g[k] = yes(v);
        else if (k === 'kats') g.katNames = String(v).split(/[;,\n]/).map((s) => s.trim()).filter(Boolean);
        else if (k === 'spieler') { const x = Core.parseRange(v); g.spMin = x.min; g.spMax = x.max; }
        else if (k === 'jg') { const x = Core.parseRange(v); g.jgVon = x.min; g.jgBis = x.max; }
        else if (k === 'intens') { const f = Core.fold(v); g.intens = Core.INTENS.find((x) => f.indexOf(x) === 0) || ''; }
        else if (['spMin', 'spMax', 'jgVon', 'jgBis', 'dauer'].indexOf(k) >= 0) { const n = String(v).trim() === '' ? null : parseInt(v, 10); g[k] = isNaN(n) ? null : n; }
        else g[k] = typeof v === 'number' ? (['name', 'kurz', 'ablauf', 'varianten', 'material', 'notizen', 'id'].indexOf(k) >= 0 ? String(v) : v) : String(v).trim();
      });
      return g;
    }).filter((g) => g.name);
  }

  const Importer = { labelOf, split, fields, textParas, suggestCats, readFile, xlsxExport, xlsxTemplate, xlsxGames, imageToCanvas, COLS };
  if (isNode) module.exports = Importer; else root.Importer = Importer;
})(typeof window !== 'undefined' ? window : globalThis);
