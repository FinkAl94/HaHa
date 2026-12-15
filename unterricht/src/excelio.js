/* Unterrichtsplaner – Excel einlesen und ausgeben (ExcelJS). Läuft im Browser und in Node. */
(function (root) {
  'use strict';
  const Core = (typeof module !== 'undefined' && module.exports) ? require('./core.js') : root.Core;

  const RESERVED = ['Hinweise', 'Krankheit', 'Kinder', 'Dateneingabe', 'Schultage', 'Stundenplan', 'Schuljahr', 'Einstellungen'];
  const WDN = ['Mo', 'Di', 'Mi', 'Do', 'Fr'];
  const HEAD = ['Nr.', 'Datum', 'Tag', 'Std.', 'Sequenz', 'Thema', 'To-Do', 'Material', 'Notizen', 'Status', 'Ausfallgrund', 'Ordner/Links'];
  const FCOL = { seq: 5, thema: 6, todo: 7, material: 8, notes: 9 }; // Spalten der Textfelder im Export
  const STATUS_LIST = ['fertig', 'in Arbeit', 'markiert', 'Prüfung', 'entfällt', 'ohne Termin'];

  // ---------- Hilfen ----------
  function txt(v) {
    if (v === null || v === undefined) return '';
    if (v instanceof Date) return '';
    if (typeof v === 'object') {
      if (v.richText) return v.richText.map(function (t) { return t.text; }).join('');
      if (v.text !== undefined) return String(v.text);
      if (v.result !== undefined) return txt(v.result);
      if (v.formula !== undefined || v.sharedFormula !== undefined) return '';
      if (v.error) return '';
      return '';
    }
    return String(v).replace(/\s+$/g, '').replace(/^\s+/g, '');
  }
  function cellDate(v) {
    if (v === null || v === undefined) return null;
    if (v instanceof Date) {
      if (isNaN(v)) return null;
      return v.getUTCFullYear() + '-' + pad(v.getUTCMonth() + 1) + '-' + pad(v.getUTCDate());
    }
    if (typeof v === 'object' && v.result !== undefined) return cellDate(v.result);
    if (typeof v === 'number' && v > 30000 && v < 80000) { // Excel-Seriennummer
      const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
      return cellDate(d);
    }
    if (typeof v === 'string') {
      let m = v.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/);
      if (m) { let y = +m[3]; if (y < 100) y += 2000; return y + '-' + pad(+m[2]) + '-' + pad(+m[1]); }
      m = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) return m[1] + '-' + m[2] + '-' + m[3];
    }
    return null;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function norm(s) { return String(s || '').toLowerCase().replace(/[\s.\-_]/g, ''); }

  // ---------- Farben ----------
  function themeColors(wb) {
    // Reihenfolge der Indizes in Zellfarben: lt1, dk1, lt2, dk2, accent1..6, hlink, folHlink
    let def = ['FFFFFF', '000000', 'EEECE1', '1F497D', '4F81BD', 'C0504D', '9BBB59', '8064A2', '4BACC6', 'F79646', '0000FF', '800080'];
    try {
      const xml = wb._themes && (wb._themes.theme1 || wb._themes[Object.keys(wb._themes)[0]]);
      if (xml) {
        const m = xml.match(/<a:clrScheme[\s\S]*?<\/a:clrScheme>/);
        if (m) {
          const get = function (tag) {
            const r = new RegExp('<a:' + tag + '>\\s*<a:(?:srgbClr val="([0-9A-Fa-f]{6})"|sysClr[^>]*lastClr="([0-9A-Fa-f]{6})")', '');
            const x = m[0].match(r);
            return x ? (x[1] || x[2]).toUpperCase() : null;
          };
          const order = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
          def = order.map(function (t, i) { return get(t) || def[i]; });
        }
      }
    } catch (e) { /* Standardthema */ }
    return def;
  }
  function hexToHsl(hex) {
    const r = parseInt(hex.substr(0, 2), 16) / 255, g = parseInt(hex.substr(2, 2), 16) / 255, b = parseInt(hex.substr(4, 2), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0; const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return [h, s, l];
  }
  function fillHsl(cell, theme) {
    const f = cell && cell.fill;
    if (!f || f.type !== 'pattern' || !f.pattern || f.pattern === 'none') return null;
    const c = f.fgColor;
    if (!c) return null;
    let hex = null;
    if (c.argb) { if (/^00/.test(c.argb) && c.argb !== '00000000') hex = c.argb.slice(2); else if (c.argb.length === 8) hex = c.argb.slice(2); else hex = c.argb; }
    else if (c.theme !== undefined) hex = theme[c.theme];
    else if (c.indexed !== undefined) { const IDX = { 10: 'FF0000', 13: 'FFFF00', 17: '008000', 50: '99CC00', 51: 'FFCC00', 52: 'FF9900', 53: 'FF6600', 42: 'CCFFCC', 43: 'FFFF99' }; hex = IDX[c.indexed] || null; }
    if (!hex || hex === 'FFFFFF') return null;
    let hsl = hexToHsl(hex);
    const tint = c.tint || 0;
    if (tint < 0) hsl[2] = hsl[2] * (1 + tint);
    else if (tint > 0) hsl[2] = hsl[2] * (1 - tint) + tint;
    return hsl;
  }
  // Ergebnis: 'red' | 'dg' | 'hg' | 'ge' | 'or' | 'other' | null
  function classify(hsl) {
    if (!hsl) return null;
    const h = hsl[0], s = hsl[1], l = hsl[2];
    if (s < 0.25 || l > 0.93 || l < 0.12) return 'other';
    if ((h < 14 || h >= 340) && l < 0.75) return 'red';
    if (h >= 14 && h < 50 && l < 0.85) return 'or';
    if (h >= 50 && h < 70 && l < 0.88) return 'ge';
    if (h >= 70 && h < 170) return l < 0.6 ? 'dg' : 'hg';
    return 'other';
  }
  function cellClass(cell, theme) { return classify(fillHsl(cell, theme)); }
  // Hervorhebung eines Textfeldes: 'r' | 'g' | 'y' | 'b' | 'v' | ''
  function cellHl(cell, theme) {
    const hsl = fillHsl(cell, theme);
    if (!hsl) return '';
    const h = hsl[0], s = hsl[1], l = hsl[2];
    if (s < 0.2 || l > 0.97 || l < 0.1) return '';
    if (h < 14 || h >= 340) return 'r';
    if (h < 70) return 'y';
    if (h < 170) return 'g';
    if (h < 250) return 'b';
    return 'v';
  }

  // ---------- Formaterkennung ----------
  function findHeader(ws, required) {
    const max = Math.min(ws.rowCount || 0, 25);
    for (let r = 1; r <= max; r++) {
      const row = ws.getRow(r);
      const map = {};
      for (let c = 1; c <= Math.max(row.cellCount, 16); c++) {
        const t = txt(row.getCell(c).value);
        if (t) map[norm(t)] = map[norm(t)] || c;
      }
      if (required.every(function (k) { return map[norm(k)]; })) return { row: r, map: map };
    }
    return null;
  }

  function detect(wb) {
    let app = false, legacy = [];
    wb.eachSheet(function (ws) {
      if (ws.name === 'Hinweise' && /Unterrichtsplaner/.test(txt(ws.getCell('A1').value))) app = true;
      if (findHeader(ws, ['Datum', 'Thema', 'Status'])) app = true;
    });
    return app ? 'app' : 'legacy';
  }

  // ---------- Altes Format (Stoffverteilungsplan) ----------
  function legacySheets(wb) {
    const out = [];
    wb.eachSheet(function (ws) {
      if (RESERVED.indexOf(ws.name) >= 0) return;
      const h = findHeader(ws, ['Datum', 'Inhalt']);
      if (!h) return;
      let dated = 0, filled = 0;
      const dc = h.map[norm('Datum')];
      for (let r = h.row + 1; r <= ws.rowCount; r++) {
        if (cellDate(ws.getRow(r).getCell(dc).value)) dated++;
      }
      if (!dated) return;
      out.push({ name: ws.name, lessons: dated });
    });
    return out;
  }

  // Blatt „Schultage“: Datum -> Text (z. B. Wandertag); solche Tage gelten nicht als Unterrichtstage
  function schoolDayNotes(wb) {
    const ws = wb.getWorksheet('Schultage');
    const out = {};
    if (!ws) return out;
    for (let r = 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const d = cellDate(row.getCell(2).value);
      const t = txt(row.getCell(3).value);
      if (d && t) out[d] = t;
    }
    return out;
  }

  function importLegacySheet(wb, ws, theme) {
    const schooldays = schoolDayNotes(wb);
    const h = findHeader(ws, ['Datum', 'Inhalt']);
    const M = h.map;
    const col = function (n) { return M[norm(n)] || 0; };
    const cDate = col('Datum'), cA = col('Fortlaufende Stunde'), cWd = col('Wochentag');
    const cSeq1 = col('LP - Abschnitt') || col('LP-Abschnitt'), cSeq2 = col('Stunde LP-Abschnitt');
    const cThema = col('Inhalt'), cTodo = col('Vorbereitung'), cMat = col('Material');
    const used = [cDate, cA, cWd, cSeq1, cSeq2, cThema, cTodo, cMat];
    const noteCols = [];
    const hdr = ws.getRow(h.row);
    let lastHeadCol = 0;
    for (let c = 1; c <= Math.max(hdr.cellCount, 16); c++) {
      const t = txt(hdr.getCell(c).value);
      if (t) lastHeadCol = c;
      if (t && used.indexOf(c) < 0) noteCols.push({ c: c, label: t });
    }
    const first = h.row + 1, last = ws.rowCount;

    // Sequenz-Blöcke: zusammenhängende Zellen gleicher (nicht-Status-)Farbe bilden einen Block
    function blockTexts(c) {
      const res = {};
      if (!c) return res;
      let r = first;
      while (r <= last) {
        const cell = ws.getRow(r).getCell(c);
        const cl = cellClass(cell, theme);
        const f = cell.fill && cell.fill.fgColor ? JSON.stringify(cell.fill.fgColor) : null;
        if (cl === 'other' && f && !isRedFamily(cell, theme)) {
          let r2 = r; const parts = [];
          while (r2 <= last) {
            const c2 = ws.getRow(r2).getCell(c);
            const f2 = c2.fill && c2.fill.fgColor ? JSON.stringify(c2.fill.fgColor) : null;
            if (f2 !== f) {
              // rot gefärbte Ausfallzeilen unterbrechen einen Sequenzblock nicht
              if (isRedFamily(c2, theme) || !cellDate(ws.getRow(r2).getCell(cDate).value)) {
                let r3 = r2; while (r3 <= last && ws.getRow(r3).getCell(c).fill && (isRedFamily(ws.getRow(r3).getCell(c), theme) || !cellDate(ws.getRow(r3).getCell(cDate).value))) r3++;
                const c3 = r3 <= last ? ws.getRow(r3).getCell(c) : null;
                const f3 = c3 && c3.fill && c3.fill.fgColor ? JSON.stringify(c3.fill.fgColor) : null;
                if (f3 === f && r3 > r2) { r2 = r3; continue; }
              }
              break;
            }
            const t = txt(c2.value); if (t) parts.push(t);
            r2++;
          }
          const joined = parts.join(' ');
          for (let k = r; k < r2; k++) res[k] = joined;
          r = r2;
        } else { res[r] = txt(cell.value); r++; }
      }
      return res;
    }
    const seq1 = blockTexts(cSeq1), seq2 = blockTexts(cSeq2);

    const slotList = [], rowsInfo = [];
    for (let r = first; r <= last; r++) {
      const row = ws.getRow(r);
      const date = cDate ? cellDate(row.getCell(cDate).value) : null;
      const texts = [];
      for (let c = 1; c <= lastHeadCol; c++) { if (c === cDate || c === cA || c === cWd || c === cSeq1 || c === cSeq2) continue; const t = txt(row.getCell(c).value); if (t) texts.push(t); }
      if (!date && !texts.length) { for (let c = 1; c <= lastHeadCol; c++) { const t = txt(row.getCell(c).value); if (t && c !== cA) texts.push(t); } }
      if (!date) {
        if (texts.length) { slotList.push({ date: null, label: texts.join(' · ') }); rowsInfo.push(null); }
        continue;
      }
      // Status: Rot irgendwo in A..Inhalt => Ausfall; sonst Farbe der Inhaltszelle, dann Sequenzspalten, dann A–C
      const statusCols = [];
      for (let c = 1; c <= Math.max(cThema, cSeq2, cSeq1, cDate); c++) statusCols.push(c);
      let red = false;
      statusCols.forEach(function (c) { if (c && cellClass(row.getCell(c), theme) === 'red') red = true; });
      const thema = cThema ? txt(row.getCell(cThema).value) : '';
      if (/^krank\b/i.test(thema)) red = true;
      if (schooldays[date] && texts.some(function (t) { return t.toLowerCase() === schooldays[date].toLowerCase(); })) red = true;
      let color = '';
      if (!red) {
        const order = [cThema, cSeq2, cSeq1, cDate, cWd, cA];
        for (let i = 0; i < order.length && !color; i++) {
          if (!order[i]) continue;
          const cl = cellClass(row.getCell(order[i]), theme);
          if (cl === 'dg' || cl === 'hg' || cl === 'ge' || cl === 'or') color = cl;
        }
      }
      const notes = noteCols.map(function (n) {
        const t = txt(row.getCell(n.c).value);
        return t ? (noteCols.length > 1 ? n.label + ': ' + t : t) : '';
      }).filter(Boolean).join('\n');
      const seq = [seq1[r] || '', seq2[r] || ''].filter(Boolean).join(' – ');
      slotList.push({ date: date, label: '' });
      rowsInfo.push({ red: red, reason: texts.join(' · '), item: { seq: seq, thema: thema, todo: cTodo ? txt(row.getCell(cTodo).value) : '', material: cMat ? txt(row.getCell(cMat).value) : '', notes: notes, color: color } });
    }
    const cls = Core.newClass(ws.name);
    cls.slots = Core.buildSlots(slotList);
    cls.slots.forEach(function (s, i) {
      const info = rowsInfo[i];
      if (!info) return;
      if (info.red) { cls.blocks[s.key] = info.reason || 'entfällt'; return; }
      const it = Core.newItem(info.item);
      if (it.color === 'or') it.pin = s.key;
      cls.items.push(it);
    });
    Core.trimItems(cls);
    return cls;
  }
  function isRedFamily(cell, theme) {
    const hsl = fillHsl(cell, theme);
    return !!hsl && (hsl[0] < 14 || hsl[0] >= 340) && hsl[1] >= 0.25;
  }

  // ---------- App-Format ----------
  function importAppSheet(ws, theme, usedIds) {
    usedIds = usedIds || {};
    const h = findHeader(ws, ['Datum', 'Thema', 'Status']);
    if (!h) return null;
    const M = h.map; const col = function (n) { return M[norm(n)] || 0; };
    const C = { std: col('Std'), date: col('Datum'), seq: col('Sequenz'), thema: col('Thema'), todo: col('To-Do') || col('ToDo'), material: col('Material'), notes: col('Notizen') || col('Bemerkungen'), status: col('Status'), reason: col('Ausfallgrund'), links: col('Ordner/Links') || col('Links') || col('Ordner'), id: col('ID'), rp: col('RP') };
    // Statusfarbe nur aus den Randspalten (Nr., Datum, Tag, Std.); Textfelder tragen Hervorhebungen
    const statusCols = [col('Nr'), C.date, col('Tag'), col('Std')].filter(Boolean);
    const slotList = [], info = [], over = [];
    for (let r = h.row + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const get = function (c) { return c ? txt(row.getCell(c).value) : ''; };
      const date = C.date ? cellDate(row.getCell(C.date).value) : null;
      const status = get(C.status).toLowerCase();
      const content = { seq: get(C.seq), thema: get(C.thema), todo: get(C.todo), material: get(C.material), notes: get(C.notes), links: get(C.links), color: '', hl: {}, rp: null };
      if (C.rp) { const rj = get(C.rp); if (rj) { try { content.rp = Core.rpClean(JSON.parse(rj)); } catch (e) { /* ungültig: ignorieren */ } } }
      const rid = get(C.id);
      Core.FIELDS.forEach(function (k) { if (C[k] && content[k]) { const h = cellHl(row.getCell(C[k]), theme); if (h) content.hl[k] = h; } });
      const hasContent = !!(content.seq || content.thema || content.todo || content.material || content.notes || content.links || content.rp);
      if (!date) {
        if (status === 'ohne termin') { content.color = Core.STATUS_TO_COLOR[status] || ''; content._id = rid; over.push(content); continue; }
        const label = [content.thema, content.seq, content.notes, get(C.reason)].filter(Boolean).join(' · ');
        if (label) { slotList.push({ date: null, label: label }); info.push(null); }
        continue;
      }
      let st = status;
      if (!st) { // Farbe als Ersatz, falls nur eingefärbt wurde
        let cl = null;
        statusCols.forEach(function (c) { if (!cl && c) { const k = cellClass(row.getCell(c), theme); if (k && k !== 'other') cl = k; } });
        if (cl === 'red') st = 'entfällt';
        else if (cl) st = { dg: 'fertig', hg: 'in arbeit', ge: 'markiert', or: 'prüfung' }[cl];
      }
      const reason = get(C.reason);
      const pv = C.std ? parseInt(get(C.std), 10) : NaN;
      slotList.push({ date: date, label: '', p: pv > 0 && pv < 20 ? pv : undefined });
      info.push({ status: st, reason: reason, content: content, hasContent: hasContent, id: rid });
    }
    const cls = Core.newClass(ws.name);
    // Kennungen aus der Spalte „ID“ übernehmen (doppelte, z. B. durch kopierte Zeilen, bekommen eine neue)
    const keepId = function (it, id) { if (id && !usedIds[id]) { it.id = id; usedIds[id] = true; } else usedIds[it.id] = true; return it; };
    cls.slots = Core.buildSlots(slotList);
    cls.slots.forEach(function (s, i) {
      const x = info[i];
      if (!x) return;
      const auto = x.reason.indexOf(Core.AUTO) >= 0;
      if (x.status === 'entfällt') {
        if (!auto) cls.blocks[s.key] = x.reason || 'entfällt';
        if (x.hasContent) cls.items.push(keepId(Core.newItem(x.content), x.id));
        return;
      }
      if (auto && !x.hasContent && x.status !== 'prüfung' && x.status !== 'pruefung') return; // Lücke durch Krankheit
      const it = keepId(Core.newItem(x.content), x.id);
      it.color = Core.STATUS_TO_COLOR[x.status] || '';
      if (it.color === 'or') it.pin = s.key;
      cls.items.push(it);
    });
    over.forEach(function (c) { const it = keepId(Core.newItem(c), c._id); if (it.color === 'or') it.color = ''; cls.items.push(it); });
    Core.trimItems(cls);
    return cls;
  }

  function importSick(ws, state) {
    const h = findHeader(ws, ['Datum', 'Art']);
    if (!h) return;
    const M = h.map; const col = function (n) { return M[norm(n)] || 0; };
    const C = { date: col('Datum'), art: col('Art'), kind: col('Kind'), um: col('Umfang') || col('Stunden'), note: col('Notiz') || col('Bemerkung'), id: col('ID') };
    const byName = {};
    state.classes.forEach(function (c) { byName[c.name.toLowerCase()] = c; });
    for (let r = h.row + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const get = function (c) { return c ? txt(row.getCell(c).value) : ''; };
      const date = cellDate(row.getCell(C.date).value);
      if (!date) continue;
      const art = get(C.art).toLowerCase();
      const kind = /kind/.test(art) ? 'kind' : (/sonst|fortb/.test(art) ? 'sonst' : 'ich');
      const e = { id: get(C.id) || Core.uid(), date: date, kind: kind, child: kind === 'kind' ? get(C.kind) : '', note: get(C.note), scope: 'day' };
      const um = get(C.um);
      if (um && !/ganz/i.test(um)) {
        const refs = [];
        um.split(/[;\n]/).forEach(function (p) {
          const m = p.trim().match(/^(.*\S)\s+(\d+)\.?\s*Std\.?$/i);
          if (!m) return;
          const cls = byName[m[1].toLowerCase()];
          if (!cls) return;
          const x = +m[2];
          const sl = cls.slots.find(function (s) { return s.date === date && s.p === x; }) || cls.slots.find(function (s) { return s.date === date && !s.p && s.n === x; });
          if (sl) refs.push(cls.id + '|' + sl.key);
        });
        if (refs.length) e.scope = refs;
      }
      if (e.child && state.children.indexOf(e.child) < 0) state.children.push(e.child);
      state.sick.push(e);
    }
  }

  function importWorkbook(wb, opts) {
    opts = opts || {};
    const theme = themeColors(wb);
    const format = detect(wb);
    const state = Core.emptyState();
    if (format === 'legacy') {
      const pick = opts.sheets || legacySheets(wb).map(function (s) { return s.name; });
      pick.forEach(function (name) {
        const ws = wb.getWorksheet(name);
        if (ws) state.classes.push(importLegacySheet(wb, ws, theme));
      });
      const notes = schoolDayNotes(wb);
      Object.keys(notes).sort().forEach(function (d) {
        if (!Core.freeOn(state.calendar, d)) state.calendar.free.push({ from: d, to: d, label: notes[d] });
      });
      state.calendar.free.sort(function (a, b) { return a.from < b.from ? -1 : 1; });
      return { format: format, state: state };
    }
    const usedIds = {};
    let idCols = 0;
    wb.eachSheet(function (ws) {
      if (RESERVED.indexOf(ws.name) >= 0) return;
      const cls = importAppSheet(ws, theme, usedIds);
      if (cls) { state.classes.push(cls); const h = findHeader(ws, ['Datum', 'Thema', 'Status']); if (h && h.map[norm('ID')]) idCols++; }
    });
    // Einstellungen: OneDrive und feste Kennungen der Reiter (vor dem Krankheitsblatt, das sich auf die Reiter bezieht)
    const es = wb.getWorksheet('Einstellungen');
    let classIds = 0;
    if (es) for (let r = 2; r <= es.rowCount; r++) {
      const k = txt(es.getRow(r).getCell(1).value);
      if (k === 'OneDrive-Web') state.onedrive = Core.oneDriveWeb(txt(es.getRow(r).getCell(2).value)) || null;
      if (k === 'Reiter-ID') {
        const n = txt(es.getRow(r).getCell(2).value), id = txt(es.getRow(r).getCell(3).value);
        const c = state.classes.find(function (x) { return x.name === n; });
        if (c && id && !state.classes.some(function (x) { return x.id === id; })) { c.id = id; classIds++; }
      }
    }
    const kids = wb.getWorksheet('Kinder');
    if (kids) {
      for (let r = 2; r <= kids.rowCount; r++) { const t = txt(kids.getRow(r).getCell(1).value); if (t && state.children.indexOf(t) < 0) state.children.push(t); }
    }
    const sick = wb.getWorksheet('Krankheit');
    if (sick) importSick(sick, state);
    const sj = wb.getWorksheet('Schuljahr');
    if (sj) {
      const cal = { start: null, end: null, free: [], grades: [] };
      for (let r = 2; r <= sj.rowCount; r++) {
        const row = sj.getRow(r);
        const a = cellDate(row.getCell(1).value), b = cellDate(row.getCell(2).value), t = txt(row.getCell(3).value);
        if (!a) continue;
        if (/^notenschluss/i.test(t)) {
          const names = txt(row.getCell(4).value).split(/[;,\n]/).map(function (x) { return x.trim(); }).filter(Boolean);
          const only = names.map(function (n) { const c = state.classes.find(function (x) { return x.name === n; }) || state.classes.find(function (x) { return Core.normName(x.name) === Core.normName(n); }); return c ? c.id : null; }).filter(Boolean);
          cal.grades.push({ date: a, label: t.replace(/^notenschluss\s*[:–-]?\s*/i, ''), only: only });
        }
        else if (/schuljahresbeginn/i.test(t)) cal.start = a;
        else if (/schuljahresende/i.test(t)) cal.end = a;
        else cal.free.push({ from: a, to: b && b >= a ? b : a, label: t || 'frei' });
      }
      if (cal.start && cal.end) state.calendar = cal;
    }
    const sp = wb.getWorksheet('Stundenplan');
    if (sp) {
      const entries = [];
      for (let r = 2; r <= sp.rowCount; r++) {
        const row = sp.getRow(r);
        const p = parseInt(txt(row.getCell(1).value) || row.getCell(1).value, 10);
        if (!(p > 0)) continue;
        for (let d = 1; d <= 5; d++) { const t = txt(row.getCell(d + 1).value); if (t) entries.push({ wd: d, p: p, label: t, room: '' }); }
      }
      if (entries.length) state.timetable = { from: cellDate(sp.getCell('I1').value) || (state.calendar && state.calendar.start), entries: entries };
    }
    // Zuordnung Kurs -> Reiter (Tabelle im Blatt „Stundenplan“, sonst über den Namen)
    if (state.timetable) {
      let found = false;
      if (sp && txt(sp.getCell('H4').value) === 'Kurs') {
        for (let r = 5; r <= sp.rowCount; r++) {
          const k = txt(sp.getCell('H' + r).value), n = txt(sp.getCell('I' + r).value);
          if (!k || !n) continue;
          const c = state.classes.find(function (x) { return x.name === n; }) || state.classes.find(function (x) { return Core.normName(x.name) === Core.normName(n); });
          if (c) { c.courses = (c.courses || []).concat([k]); c.course = c.courses[0]; found = true; }
        }
      }
      if (!found) state.classes.forEach(function (c) {
        state.timetable.entries.forEach(function (e) { if (!c.courses && Core.normName(e.label) === Core.normName(c.name)) { c.courses = [e.label]; c.course = e.label; } });
      });
    }
    // Kennungen vollständig? Nur dann kann stundenweise zusammengeführt werden (Dateien ab Version 1.7)
    const hasIds = state.classes.length > 0 && idCols === state.classes.length && classIds === state.classes.length;
    return { format: format, state: state, hasIds: hasIds };
  }

  // ---------- Ausgabe ----------
  function safeSheetName(name, used) {
    let n = String(name || 'Klasse').replace(/[\[\]:*?\/\\]/g, '-').slice(0, 31) || 'Klasse';
    if (RESERVED.indexOf(n) >= 0) n = (n + '_Klasse').slice(0, 31);
    let k = 2, base = n;
    while (used[n.toLowerCase()]) { n = (base.slice(0, 28) + '_' + k++); }
    used[n.toLowerCase()] = true;
    return n;
  }
  function hlCells(row, it) {
    if (!it || !it.hl) return;
    Object.keys(FCOL).forEach(function (k) {
      const h = it.hl[k];
      if (h && Core.HL[h]) row.getCell(FCOL[k]).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: Core.HL[h].xl } };
    });
  }
  // Retrieval-Practice-Daten einer Stunde als JSON (versteckte Spalte „RP“; Excel erlaubt höchstens 32 767 Zeichen je Zelle)
  function rpJson(it) {
    const rp = it && Core.rpClean(it.rp);
    if (!rp) return '';
    let j = JSON.stringify(rp);
    while (j.length > 32000 && rp.tasks && rp.tasks.length > 1) { rp.tasks.pop(); j = JSON.stringify(rp); }
    return j.length > 32000 ? '' : j;
  }
  function xDate(iso) { const p = iso.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }

  function buildWorkbook(ExcelJS, state) {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Unterrichtsplaner';
    wb.created = new Date();
    const thin = { style: 'thin', color: { argb: 'FFBDBDBD' } };
    const border = { top: thin, left: thin, bottom: thin, right: thin };
    const headStyle = function (row) {
      row.eachCell(function (c) {
        c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF37474F' } };
        c.alignment = { vertical: 'middle', wrapText: true };
        c.border = border;
      });
      row.height = 20;
    };

    // Hinweise
    const hi = wb.addWorksheet('Hinweise');
    const lines = [
      ['Unterrichtsplaner – Backup / Austauschdatei'],
      ['Diese Datei kann am PC bearbeitet und in der App wieder eingelesen werden („Excel einlesen“).'],
      [''],
      ['Status (Spalte „Status“, Auswahlliste) – die Zeile färbt sich automatisch:'],
      ['fertig', 'Dunkelgrün – fertig vorbereitet'],
      ['in Arbeit', 'Hellgrün – ich bin im Prozess des Vorbereitens'],
      ['markiert', 'Gelb – zusätzliche Markierung'],
      ['Prüfung', 'Orange – Test/Schulaufgabe, bleibt fest stehen'],
      ['entfällt', 'Rot – Stunde fällt aus; der Inhalt rutscht in die nächste freie Stunde (Grund in „Ausfallgrund“)'],
      ['ohne Termin', 'Inhalte, die über das Schuljahresende hinausgerutscht sind (ohne Datum)'],
      [''],
      ['Zeilen mit Ausfallgrund „… ' + Core.AUTO + '“ kommen aus dem Blatt „Krankheit“. Nicht von Hand ändern: Krankheitstage nur im Blatt „Krankheit“ eintragen oder löschen.'],
      ['Wichtig: Eine Zeile mit Status „entfällt“ hat keinen eigenen Inhalt. Wenn du am PC eine Stunde auf „entfällt“ setzt, rutscht ihr Inhalt beim Einlesen automatisch nach hinten.'],
      ['Zeilen ohne Datum (z. B. Ferien) sind Trennzeilen.'],
      ['Die Statusfarbe steht in den Spalten Nr. bis Std. und bei Status. Die Textfelder (Sequenz, Thema, To-Do, Material, Notizen) kannst du zusätzlich einzeln einfärben, um etwas hervorzuheben: Rot, Grün, Gelb, Blau oder Violett (Zellfarbe).'],
      ['„Ordner/Links“: je Zeile ein Ordner oder eine Datei auf dem PC (z. B. C:\\Users\\…\\OneDrive\\Mathematik\\7\\Kapitel 3) oder eine Webadresse (z. B. OneDrive-Freigabe). Optional mit Bezeichnung: „AB Terme | C:\\…“. Mehrere Einträge mit Alt+Enter trennen.'],
      ['Versteckte Spalten „ID“ und „RP“: Kennung der Stunde und Retrieval Practice (Stundentyp, Abrufaufgaben aus der Testgrundlage, geübte Themen). Nicht von Hand ändern.'],
      ['„Std.“ ist die Unterrichtsstunde laut Stundenplan (z. B. 3 = 3. Stunde). „Nr.“ und „Tag“ werden beim Einlesen neu berechnet.'],
      ['Blatt „Stundenplan“: Raster Mo–Fr × Stunde mit „Klasse Fach“. Blatt „Schuljahr“: Beginn, Ende und freie Tage (Ferien, Feiertage, Wandertage). Beide werden beim Einlesen übernommen; neue Termine erzeugt aber nur die App (Menü → Stundenplan).'],
    ];
    lines.forEach(function (l) { hi.addRow(l); });
    hi.getCell('A1').font = { bold: true, size: 14 };
    hi.getColumn(1).width = 16; hi.getColumn(2).width = 90;
    [5, 6, 7, 8, 9].forEach(function (r, i) {
      const key = ['dg', 'hg', 'ge', 'or'][i];
      const argb = key ? Core.COLORS[key].xl : Core.RED.xl;
      hi.getCell('A' + r).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb } };
    });

    const used = {};
    RESERVED.forEach(function (n) { used[n.toLowerCase()] = true; });
    const sheetIds = [];
    state.classes.forEach(function (cls) {
      const ws = wb.addWorksheet(safeSheetName(cls.name, used), { views: [{ state: 'frozen', ySplit: 1 }] });
      sheetIds.push([ws.name, cls.id]);
      ws.columns = [
        { header: HEAD[0], width: 5 }, { header: HEAD[1], width: 11 }, { header: HEAD[2], width: 5 }, { header: HEAD[3], width: 5 },
        { header: HEAD[4], width: 24 }, { header: HEAD[5], width: 36 }, { header: HEAD[6], width: 28 }, { header: HEAD[7], width: 28 }, { header: HEAD[8], width: 36 },
        { header: HEAD[9], width: 12 }, { header: HEAD[10], width: 26 }, { header: HEAD[11], width: 40 },
        { header: 'ID', width: 12, hidden: true },
        { header: 'RP', width: 12, hidden: true },
      ];
      headStyle(ws.getRow(1));
      const L = Core.layout(state, cls);
      const dated = []; // [Excel-Zeile, Datum]
      L.rows.forEach(function (r) {
        if (r.type !== 'sep') dated.push([ws.rowCount + 1, r.slot.date]);
        if (r.type === 'sep') {
          const row = ws.addRow(['', null, '', '', '', r.label, '', '', '', '', '']);
          row.font = { bold: true, italic: true };
          return;
        }
        const s = r.slot;
        let vals, hlItem = null;
        if (r.blocked) {
          const auto = !r.blocked.manual;
          const reason = r.blocked.reason + (auto ? ' ' + Core.AUTO : '');
          if (r.conflict) {
            const it = r.conflict;
            vals = ['', xDate(s.date), Core.wd(s.date), Core.std(s), it.seq, it.thema, it.todo, it.material || '', it.notes, 'Prüfung', reason, it.links || '', it.id, rpJson(it)];
            hlItem = it;
          } else vals = ['', xDate(s.date), Core.wd(s.date), Core.std(s), '', '', '', '', '', 'entfällt', reason];
        } else {
          const it = r.item || {};
          vals = [r.nr, xDate(s.date), Core.wd(s.date), Core.std(s), it.seq || '', it.thema || '', it.todo || '', it.material || '', it.notes || '', it.color ? Core.COLORS[it.color].short : '', '', it.links || '', it.id || '', rpJson(it)];
          hlItem = r.item;
        }
        hlCells(ws.addRow(vals), hlItem);
      });
      L.overflow.forEach(function (it) {
        if (Core.itemEmpty(it)) return;
        hlCells(ws.addRow(['', null, '', '', it.seq, it.thema, it.todo, it.material || '', it.notes, 'ohne Termin', '', it.links || '', it.id, rpJson(it)]), it);
      });
      const last = Math.max(ws.rowCount, 2) + 60;
      for (let r = 2; r <= ws.rowCount; r++) {
        const row = ws.getRow(r);
        row.getCell(2).numFmt = 'dd.mm.yyyy';
        const lc = row.getCell(12), lt = txt(lc.value);
        if (lt && lt.indexOf('\n') < 0) { const lk = Core.parseLinks(lt, { web: state.onedrive || null, preferWeb: true })[0]; if (lk && lk.url) { lc.value = { text: lt, hyperlink: lk.url }; lc.font = { color: { argb: 'FF1565C0' }, underline: true }; } }
        for (let c = 1; c <= 12; c++) {
          const cell = row.getCell(c);
          cell.border = border;
          cell.alignment = { vertical: 'top', wrapText: c >= 5 };
        }
      }
      // Notenschluss: dicke Linie unter der letzten Stunde davor
      Core.gradeCuts(state, cls).forEach(function (g) {
        let hit = null;
        dated.forEach(function (d) { if (d[1] <= g.date) hit = d; });
        if (!hit || !dated.some(function (d) { return d[1] > g.date; })) return;
        const thick = { style: 'thick', color: { argb: 'FF5E35B1' } };
        for (let c = 1; c <= 12; c++) { const cell = ws.getRow(hit[0]).getCell(c); cell.border = Object.assign({}, cell.border, { bottom: thick }); }
      });
      const ref = 'A2:D' + last + ' J2:K' + last;
      ws.addConditionalFormatting({
        ref: ref,
        rules: [
          ['entfällt', Core.RED.xl], ['fertig', Core.COLORS.dg.xl], ['in Arbeit', Core.COLORS.hg.xl], ['markiert', Core.COLORS.ge.xl], ['Prüfung', Core.COLORS.or.xl],
        ].map(function (p, i) {
          return { type: 'expression', priority: i + 1, formulae: ['$J2="' + p[0] + '"'], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: p[1] } } } };
        }),
      });
      ws.dataValidations.add('J2:J' + last, { type: 'list', allowBlank: true, showErrorMessage: false, formulae: ['"' + STATUS_LIST.join(',') + '"'] });
      ws.autoFilter = { from: 'A1', to: 'L1' };
    });

    // Krankheit
    const ks = wb.addWorksheet('Krankheit', { views: [{ state: 'frozen', ySplit: 1 }] });
    ks.columns = [{ header: 'Datum', width: 12 }, { header: 'Tag', width: 5 }, { header: 'Art', width: 14 }, { header: 'Kind', width: 16 }, { header: 'Umfang', width: 44 }, { header: 'Notiz', width: 40 }, { header: 'ID', width: 12, hidden: true }];
    headStyle(ks.getRow(1));
    const byId = {};
    state.classes.forEach(function (c) { byId[c.id] = c; });
    state.sick.slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }).forEach(function (e) {
      let um = 'ganzer Tag';
      if (Array.isArray(e.scope)) {
        um = e.scope.map(function (ref) {
          const p = ref.split('|'); const cls = byId[p[0]]; if (!cls) return null;
          const sl = cls.slots.find(function (s) { return s.key === p[1]; });
          if (!sl) return null;
          return cls.name + ' ' + Core.std(sl) + '. Std';
        }).filter(Boolean).join('; ');
      }
      const row = ks.addRow([xDate(e.date), Core.wd(e.date), Core.SICK_KINDS[e.kind] || 'krank', e.kind === 'kind' ? e.child : '', um, e.note || '', e.id]);
      row.getCell(1).numFmt = 'dd.mm.yyyy';
    });
    ks.dataValidations.add('C2:C1000', { type: 'list', allowBlank: true, showErrorMessage: false, formulae: ['"krank,Kind krank,Sonstiges"'] });
    ks.getCell('H1').value = 'Umfang: „ganzer Tag“ oder einzelne Stunden, z. B. „5Gb_M 2. Std; 6Ga_M 1. Std“ (Blattname + wievielte Stunde der Klasse an dem Tag).';
    ks.getCell('H1').font = { italic: true, color: { argb: 'FF616161' } };

    // Stundenplan
    const tt = state.timetable;
    const sp = wb.addWorksheet('Stundenplan');
    sp.columns = [{ header: 'Std.', width: 6 }].concat(WDN.map(function (d) { return { header: d, width: 18 }; }));
    headStyle(sp.getRow(1));
    let maxP = 0;
    if (tt) tt.entries.forEach(function (e) { if (e.p > maxP) maxP = e.p; });
    maxP = Math.max(maxP, 10);
    for (let p = 1; p <= maxP; p++) {
      const row = [p];
      for (let d = 1; d <= 5; d++) {
        const e = tt ? tt.entries.find(function (x) { return x.wd === d && x.p === p; }) : null;
        row.push(e ? e.label : '');
      }
      const r = sp.addRow(row);
      r.eachCell({ includeEmpty: true }, function (c) { c.border = border; });
    }
    sp.getCell('H1').value = 'Gilt ab';
    sp.getCell('I1').value = tt && tt.from ? xDate(tt.from) : null;
    sp.getCell('I1').numFmt = 'dd.mm.yyyy';
    sp.getCell('H2').value = 'Eintrag je Zelle: „Klasse Fach“ wie in der App, z. B. „6Ga M“. Leere Zelle = frei.';
    sp.getCell('H2').font = { italic: true, color: { argb: 'FF616161' } };
    // Zuordnung Kurs -> Reiter
    sp.getCell('H4').value = 'Kurs'; sp.getCell('I4').value = 'Reiter';
    ['H4', 'I4'].forEach(function (a) { const c = sp.getCell(a); c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF37474F' } }; c.border = border; });
    let mr = 5;
    state.classes.forEach(function (c) {
      Core.coursesOf(c).forEach(function (k) { sp.getCell('H' + mr).value = k; sp.getCell('I' + mr).value = c.name; mr++; });
    });
    sp.getColumn(8).width = 22; sp.getColumn(9).width = 22;

    // Einstellungen (gelten für alle Geräte)
    const es = wb.addWorksheet('Einstellungen');
    es.columns = [{ header: 'Einstellung', width: 22 }, { header: 'Wert', width: 70 }];
    headStyle(es.getRow(1));
    es.addRow(['OneDrive-Web', state.onedrive ? 'https://' + state.onedrive.host + '/personal/' + state.onedrive.user : '']);
    es.addRow(['Hinweis', 'Web-Adresse des OneDrive (Schulkonto) für Ordner-Links der Form „OneDrive: Ordner/Unterordner“.']);
    sheetIds.forEach(function (x) { es.addRow(['Reiter-ID', x[0], x[1]]); });
    es.getColumn(3).width = 14;
    es.addRow(['Hinweis', 'Reiter-ID und die ausgeblendeten Spalten „ID“ braucht die App, um Änderungen verschiedener Geräte stundenweise zusammenzuführen. Bitte nicht ändern. Neue Zeilen ohne ID sind in Ordnung.']);

    // Schuljahr
    const cal = state.calendar || Core.defaultCalendar();
    const sj = wb.addWorksheet('Schuljahr');
    sj.columns = [{ header: 'von', width: 12 }, { header: 'bis', width: 12 }, { header: 'Bezeichnung', width: 34 }, { header: 'nur für Reiter (Notenschluss)', width: 30 }];
    headStyle(sj.getRow(1));
    const addD = function (a, b, t) { const r = sj.addRow([a ? xDate(a) : null, b ? xDate(b) : null, t]); r.getCell(1).numFmt = 'dd.mm.yyyy'; r.getCell(2).numFmt = 'dd.mm.yyyy'; };
    addD(cal.start, null, 'Schuljahresbeginn');
    addD(cal.end, null, 'Schuljahresende');
    cal.free.forEach(function (f) { addD(f.from, f.to || f.from, f.label); });
    (cal.grades || []).forEach(function (g) {
      const names = (g.only || []).map(function (id) { const c = state.classes.find(function (x) { return x.id === id; }); return c ? c.name : null; }).filter(Boolean);
      const r = sj.addRow([xDate(g.date), null, 'Notenschluss' + (g.label ? ': ' + g.label : ''), names.join('; ')]);
      r.getCell(1).numFmt = 'dd.mm.yyyy'; r.font = { bold: true, color: { argb: 'FF5E35B1' } };
    });
    sj.getCell('F1').value = 'Notenschluss: Zeile mit Datum in „von“ und Bezeichnung „Notenschluss: Zwischenzeugnis“ o. Ä.; Spalte D leer = gilt für alle Reiter.';
    sj.getCell('F1').font = { italic: true, color: { argb: 'FF616161' } };

    const kd = wb.addWorksheet('Kinder');
    kd.columns = [{ header: 'Name', width: 24 }];
    headStyle(kd.getRow(1));
    state.children.forEach(function (c) { kd.addRow([c]); });
    return wb;
  }

  const api = { importWorkbook: importWorkbook, buildWorkbook: buildWorkbook, legacySheets: legacySheets, detect: detect, themeColors: themeColors, classify: classify, fillHsl: fillHsl };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ExcelIO = api;
})(this);
