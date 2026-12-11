/* Spielesammlung – PDF-Auszug für ein oder mehrere Spiele (A4, Helvetica, Bilder als JPEG). Ohne Bibliothek. */
(function (root) {
  'use strict';
  // Zeichenbreiten Helvetica / Helvetica-Bold (WinAnsi 32–255, 1/1000 em)
  const WD = {
    F1: [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,761,556,556,222,556,333,1000,556,556,333,1000,667,333,1000,556,611,556,556,222,222,333,333,350,556,1000,333,1000,500,333,944,556,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500],
    F2: [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,761,556,556,278,556,500,1000,556,556,333,1000,667,333,1000,556,611,556,556,278,278,500,500,350,556,1000,333,1000,556,333,944,556,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556],
  };
  const CP = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F };
  const REPL = { '→': '->', '←': '<-', '≤': '<=', '≥': '>=', '✓': 'x', '✔': 'x', '×': 'x', '≈': '~', '−': '-', ' ': ' ', ' ': ' ', ' ': ' ' };
  // Text → WinAnsi-Codes (nicht darstellbare Zeichen werden ersetzt oder weggelassen, z. B. Emojis)
  function enc(s) {
    const out = [];
    for (const ch of String(s)) {
      let cp = ch.codePointAt(0);
      if (cp === 9) cp = 32;
      if ((cp >= 32 && cp <= 126) || (cp >= 160 && cp <= 255 && cp !== 173)) { out.push(cp === 160 ? 32 : cp); continue; }
      if (CP[cp]) { out.push(CP[cp]); continue; }
      if (REPL[ch]) { for (const c of REPL[ch]) out.push(c.charCodeAt(0)); continue; }
      const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
      if (base !== ch && base.length === 1 && base.charCodeAt(0) < 256) { out.push(base.charCodeAt(0)); continue; }
      if (cp > 0xFFFF || (cp >= 0x2600 && cp <= 0x27BF) || cp === 0xFE0F || cp === 0x200D) continue; // Emojis
      out.push(63);
    }
    return out;
  }
  const width = (codes, f, size) => codes.reduce((s, c) => s + (WD[f][c - 32] || 556), 0) * size / 1000;
  function wrap(text, f, size, maxW) {
    const lines = [];
    String(text).replace(/\r\n?/g, '\n').split('\n').forEach((para) => {
      const words = enc(para.replace(/\s+$/, '')).reduce((a, c) => { if (c === 32) a.push([]); else a[a.length - 1].push(c); return a; }, [[]]);
      let cur = [];
      const sp = width([32], f, size);
      words.forEach((w) => {
        while (width(w, f, size) > maxW) { // sehr langes Wort teilen
          let k = w.length; while (k > 1 && width(w.slice(0, k), f, size) > maxW) k--;
          if (cur.length) { lines.push(cur); cur = []; }
          lines.push(w.slice(0, k)); w = w.slice(k);
        }
        if (!cur.length) cur = w.slice();
        else if (width(cur, f, size) + sp + width(w, f, size) <= maxW) cur = cur.concat([32], w);
        else { lines.push(cur); cur = w.slice(); }
      });
      lines.push(cur);
    });
    return lines;
  }
  function pstr(codes) { let s = '('; for (const c of codes) s += c === 40 || c === 41 || c === 92 ? '\\' + String.fromCharCode(c) : c < 32 || c > 126 ? '\\' + c.toString(8).padStart(3, '0') : String.fromCharCode(c); return s + ')'; }
  function jpegSize(b) {
    let i = 2;
    while (i < b.length) {
      if (b[i] !== 0xFF) { i++; continue; }
      const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], c: b[i + 9] };
      i += 2 + len;
    }
    return null;
  }

  // ---------- Seitenaufbau ----------
  const PW = 595.28, PH = 841.89, M = 50, TOP = PH - 52, BOT = 62, CW = PW - 2 * M;
  const GREEN = '0.106 0.369 0.125', INK = '0.11 0.14 0.125', MUTED = '0.4 0.45 0.42', SOFT = '0.91 0.953 0.914';
  function Doc() {
    const d = { pages: [], imgs: [], y: TOP, cur: null };
    d.newPage = () => { d.cur = []; d.pages.push(d.cur); d.y = TOP; };
    d.ensure = (h) => { if (!d.cur || d.y - h < BOT) d.newPage(); };
    d.text = (x, y, codes, f, size, color) => d.cur.push('BT ' + (color || INK) + ' rg /' + f + ' ' + size + ' Tf 1 0 0 1 ' + x.toFixed(2) + ' ' + y.toFixed(2) + ' Tm ' + pstr(codes) + ' Tj ET');
    d.para = (txt, o) => {
      o = o || {}; const f = o.f || 'F1', size = o.size || 11, lh = o.lh || size * 1.38, x = M + (o.indent || 0);
      wrap(txt, f, size, CW - (o.indent || 0)).forEach((ln) => { d.ensure(lh); d.y -= lh; if (ln.length) d.text(x, d.y + lh * 0.25, ln, f, size, o.color); });
    };
    d.gap = (h) => { d.y -= h; };
    d.rule = (color, w) => { d.cur.push((color || GREEN) + ' RG ' + (w || 1.2) + ' w ' + M + ' ' + d.y.toFixed(2) + ' m ' + (PW - M) + ' ' + d.y.toFixed(2) + ' l S'); };
    d.rect = (x, y, w, h, color) => d.cur.push((color || SOFT) + ' rg ' + [x, y, w, h].map((v) => v.toFixed(2)).join(' ') + ' re f');
    d.image = (bytes, maxH) => {
      const sz = jpegSize(bytes); if (!sz) return;
      const name = 'Im' + (d.imgs.length + 1); d.imgs.push({ name: name, bytes: bytes, w: sz.w, h: sz.h, gray: sz.c === 1 });
      let w = Math.min(CW, sz.w * 0.75), h = w * sz.h / sz.w;
      const mh = Math.min(maxH || 380, TOP - BOT);
      if (h > mh) { h = mh; w = h * sz.w / sz.h; }
      d.ensure(h + 8); d.y -= h;
      d.cur.push('q ' + w.toFixed(2) + ' 0 0 ' + h.toFixed(2) + ' ' + (M + (CW - w) / 2).toFixed(2) + ' ' + d.y.toFixed(2) + ' cm /' + name + ' Do Q');
      d.y -= 8;
    };
    return d;
  }

  function range(a, b, unit) {
    if (a === null || a === undefined) a = null; if (b === null || b === undefined) b = null;
    if (a === null && b === null) return '';
    if (a !== null && b !== null) return a === b ? a + (unit || '') : a + '–' + b + (unit || '');
    return a !== null ? 'ab ' + a + (unit || '') : 'bis ' + b + (unit || '');
  }

  // games: [{ game, catNames: [..], images: [Uint8Array JPEG] }]
  function build(items, opts) {
    opts = opts || {};
    const d = Doc();
    items.forEach((it, idx) => {
      const g = it.game;
      d.newPage();
      d.para(g.name, { f: 'F2', size: 20, lh: 25, color: GREEN });
      const flags = [g.fav ? 'Favorit' : '', g.tpt ? 'TPT (Time to Play)' : ''].filter(Boolean);
      const sub = flags.concat(it.catNames.length ? ['Kategorien: ' + it.catNames.join(', ')] : []).join('  ·  ');
      if (sub) { d.gap(2); d.para(sub, { size: 10, color: MUTED }); }
      d.gap(8); d.rule(); d.gap(6);
      const facts = [];
      const sp = range(g.spMin, g.spMax); if (sp) facts.push(['Spieler', sp]);
      const jg = range(g.jgVon, g.jgBis); if (jg) facts.push(['Jahrgangsstufe', jg]);
      if (g.dauer !== null && g.dauer !== undefined) facts.push(['Dauer', g.dauer + ' Min.']);
      if (g.intens) facts.push(['Intensität', g.intens]);
      // Faktenkasten: zwei Spalten, Material darunter über die ganze Breite
      const rows = Math.ceil(facts.length / 2);
      const matLines = wrap('Material: ' + (g.ohneMat ? 'ohne Material' : (g.material || '–')), 'F1', 10.5, CW - 20);
      const boxH = rows * 16 + matLines.length * 14.5 + 14;
      d.ensure(boxH + 4);
      d.rect(M, d.y - boxH, CW, boxH);
      let yy = d.y - 18;
      for (let r = 0; r < rows; r++) {
        [facts[r * 2], facts[r * 2 + 1]].forEach((f, k) => {
          if (!f) return; const x = M + 10 + k * (CW / 2);
          const lab = enc(f[0] + ': '); d.text(x, yy, lab, 'F2', 10.5, GREEN); d.text(x + width(lab, 'F2', 10.5), yy, enc(f[1]), 'F1', 10.5);
        });
        yy -= 16;
      }
      matLines.forEach((ln, i) => {
        if (i === 0) { const lab = enc('Material: '); d.text(M + 10, yy, lab, 'F2', 10.5, GREEN); d.text(M + 10 + width(lab, 'F2', 10.5), yy, ln.slice(lab.length), 'F1', 10.5); }
        else d.text(M + 10, yy, ln, 'F1', 10.5);
        yy -= 14.5;
      });
      d.y -= boxH + 6;
      const sec = (title, txt) => {
        if (!txt || !String(txt).trim()) return;
        d.gap(10); d.ensure(40);
        d.para(title, { f: 'F2', size: 12.5, color: GREEN, lh: 17 });
        d.gap(2); d.para(txt, { size: 11 });
      };
      sec('Kurzbeschreibung', g.kurz);
      sec('Ablauf / Regeln', g.ablauf);
      sec('Varianten', g.varianten);
      sec('Notizen', g.notizen);
      if (it.images && it.images.length) {
        d.gap(10); d.ensure(60);
        d.para(it.images.length > 1 ? 'Skizzen / Bilder' : 'Skizze / Bild', { f: 'F2', size: 12.5, color: GREEN, lh: 17 });
        d.gap(4);
        it.images.forEach((b) => d.image(b, opts.maxImgH));
      }
      void idx;
    });
    // Fußzeile
    const date = new Date(), ds = String(date.getDate()).padStart(2, '0') + '.' + String(date.getMonth() + 1).padStart(2, '0') + '.' + date.getFullYear();
    d.pages.forEach((p, i) => {
      p.push('BT ' + MUTED + ' rg /F1 8.5 Tf 1 0 0 1 ' + M + ' 34 Tm ' + pstr(enc('Spielesammlung · Stand ' + ds)) + ' Tj ET');
      const pg = enc('Seite ' + (i + 1) + ' von ' + d.pages.length);
      p.push('BT ' + MUTED + ' rg /F1 8.5 Tf 1 0 0 1 ' + (PW - M - width(pg, 'F1', 8.5)).toFixed(2) + ' 34 Tm ' + pstr(pg) + ' Tj ET');
    });
    return serialize(d, opts.title || 'Spielesammlung');
  }

  function serialize(d, title) {
    const te = new TextEncoder();
    const chunks = []; let len = 0; const offs = [];
    const put = (x) => { const b = typeof x === 'string' ? te.encode(x) : x; chunks.push(b); len += b.length; };
    const objs = []; // [Text|[Text, Bytes, Text]]
    const add = (o) => { objs.push(o); return objs.length; };
    const cat = add(null), pagesId = add(null), f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'), f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const imgRefs = d.imgs.map((im) => im.name + ' ' + add(['<< /Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h + ' /ColorSpace /' + (im.gray ? 'DeviceGray' : 'DeviceRGB') + ' /BitsPerComponent 8 /Filter /DCTDecode /Length ' + im.bytes.length + ' >>\nstream\n', im.bytes, '\nendstream']) + ' 0 R');
    const res = '<< /Font << /F1 ' + f1 + ' 0 R /F2 ' + f2 + ' 0 R >>' + (imgRefs.length ? ' /XObject << ' + imgRefs.map((r) => '/' + r).join(' ') + ' >>' : '') + ' >>';
    const kids = [];
    d.pages.forEach((p) => {
      const content = p.join('\n');
      const c = add('<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream');
      kids.push(add('<< /Type /Page /Parent ' + pagesId + ' 0 R /MediaBox [0 0 ' + PW + ' ' + PH + '] /Resources ' + res + ' /Contents ' + c + ' 0 R >>'));
    });
    objs[cat - 1] = '<< /Type /Catalog /Pages ' + pagesId + ' 0 R >>';
    objs[pagesId - 1] = '<< /Type /Pages /Kids [' + kids.map((k) => k + ' 0 R').join(' ') + '] /Count ' + kids.length + ' >>';
    const info = add('<< /Title ' + pstr(enc(title)) + ' /Producer (Spielesammlung) >>');
    put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    objs.forEach((o, i) => {
      offs[i] = len; put((i + 1) + ' 0 obj\n');
      if (Array.isArray(o)) o.forEach(put); else put(o);
      put('\nendobj\n');
    });
    const xref = len;
    put('xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
    put('trailer\n<< /Size ' + (objs.length + 1) + ' /Root ' + cat + ' 0 R /Info ' + info + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    const out = new Uint8Array(len); let q = 0; for (const c of chunks) { out.set(c, q); q += c.length; }
    return out;
  }

  const Pdf = { build: build, enc: enc, wrap: wrap };
  if (typeof module !== 'undefined' && module.exports) module.exports = Pdf; else root.Pdf = Pdf;
})(typeof window !== 'undefined' ? window : globalThis);
