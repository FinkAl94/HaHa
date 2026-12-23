/* Unterrichtsplaner – Kernlogik (ohne DOM). Läuft im Browser und in Node. */
(function (root) {
  'use strict';

  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-5);

  // Farbsystem: Rot ist kein Inhalts-Status, sondern ein Ausfall der Stunde (Slot).
  const COLORS = {
    dg: { label: 'Dunkelgrün – fertig vorbereitet', short: 'fertig', bg: '#2e7d32', fg: '#ffffff', xl: 'FF66BB6A' },
    hg: { label: 'Hellgrün – in Vorbereitung', short: 'in Arbeit', bg: '#c5e1a5', fg: '#1b3a10', xl: 'FFC5E1A5' },
    ge: { label: 'Gelb – markiert', short: 'markiert', bg: '#fff176', fg: '#3d3500', xl: 'FFFFF176' },
    or: { label: 'Orange – Prüfung (fest)', short: 'Prüfung', bg: '#ffa726', fg: '#3a2100', xl: 'FFFFB74D' },
  };
  const RED = { label: 'Rot – entfällt', short: 'entfällt', bg: '#e57373', fg: '#3b0000', xl: 'FFE57373' };
  // Hervorhebungen einzelner Felder (unabhängig vom Status der Stunde)
  const HL = {
    r: { label: 'Rot', bg: '#ef9a9a', xl: 'FFEF9A9A' },
    g: { label: 'Grün', bg: '#a5d6a7', xl: 'FFA5D6A7' },
    y: { label: 'Gelb', bg: '#fff59d', xl: 'FFFFF59D' },
    b: { label: 'Blau', bg: '#90caf9', xl: 'FF90CAF9' },
    v: { label: 'Violett', bg: '#ce93d8', xl: 'FFCE93D8' },
  };
  const FIELDS = ['seq', 'thema', 'todo', 'material', 'notes'];
  const FIELD_LABELS = { seq: 'Sequenz', thema: 'Thema', todo: 'To-Do', material: 'Material', notes: 'Bemerkungen / Notizen' };
  const STATUS_TO_COLOR = { 'fertig': 'dg', 'in arbeit': 'hg', 'markiert': 'ge', 'prüfung': 'or', 'pruefung': 'or' };
  const SICK_KINDS = { ich: 'krank', kind: 'Kind krank', sonst: 'Sonstiges' };
  const AUTO = '(automatisch)';

  // Schuljahr Bayern 2026/27 (Ferienordnung Bayern, KMK-Ferienkalender); in der App änderbar
  function defaultCalendar() {
    return {
      start: '2026-09-15', end: '2027-07-30',
      free: [
        { from: '2026-11-02', to: '2026-11-06', label: 'Herbstferien' },
        { from: '2026-11-18', to: '2026-11-18', label: 'Buß- und Bettag' },
        { from: '2026-12-24', to: '2027-01-08', label: 'Weihnachtsferien' },
        { from: '2027-02-08', to: '2027-02-12', label: 'Frühjahrsferien' },
        { from: '2027-03-22', to: '2027-04-02', label: 'Osterferien' },
        { from: '2027-05-06', to: '2027-05-06', label: 'Christi Himmelfahrt' },
        { from: '2027-05-17', to: '2027-05-17', label: 'Pfingstmontag' },
        { from: '2027-05-18', to: '2027-05-28', label: 'Pfingstferien' },
      ],
    };
  }

  function emptyState() {
    return { v: 1, classes: [], sick: [], children: [], calendar: defaultCalendar(), timetable: null, lastExport: null, created: new Date().toISOString() };
  }

  function addDaysIso(iso, n) { const d = parseIso(iso); d.setDate(d.getDate() + n); return isoDate(d); }
  function freeOn(cal, date) {
    for (let i = 0; i < cal.free.length; i++) { const f = cal.free[i]; if (date >= f.from && date <= (f.to || f.from)) return f; }
    return null;
  }
  // Termine (Datum + Stunde) für eine Liste von Wochenstunden [{wd:1..5, p}] zwischen from und to erzeugen
  function generateSlotList(cal, entries, from, to) {
    const out = [];
    const shown = {};
    let d = from > cal.start ? from : cal.start;
    const end = to && to < cal.end ? to : cal.end;
    while (d <= end) {
      const wdn = parseIso(d).getDay();
      if (wdn >= 1 && wdn <= 5) {
        const f = freeOn(cal, d);
        const single = !f || !f.to || f.to === f.from;
        if (f && single && !entries.some(function (e) { return e.wd === wdn; })) { /* an diesem Tag ohnehin kein Unterricht */ }
        else if (f) {
          const k = f.from + f.label;
          if (!shown[k]) { shown[k] = true; out.push({ date: null, label: f.label + (f.from === f.to || !f.to ? ' (' + WD[parseIso(f.from).getDay()] + ' ' + fmtDate(f.from) + ')' : ' (' + fmtDate(f.from) + '–' + fmtDate(f.to) + ')') }); }
        } else {
          entries.filter(function (e) { return e.wd === wdn; }).map(function (e) { return e.p; }).sort(function (a, b) { return a - b; })
            .forEach(function (p) { out.push({ date: d, p: p }); });
        }
      }
      d = addDaysIso(d, 1);
    }
    return out;
  }
  function normName(s) { return String(s || '').toLowerCase().replace(/[\s_.\-]/g, ''); }
  function coursesOf(c) { return c.courses && c.courses.length ? c.courses : (c.course ? [c.course] : []); }
  function suggestClass(state, label) {
    const n = normName(label);
    let best = null;
    state.classes.forEach(function (c) {
      if (!best && coursesOf(c).some(function (k) { return normName(k) === n; })) best = c;
    });
    state.classes.forEach(function (c) { if (!best && normName(c.name) === n) best = c; });
    return best;
  }
  /* Zuordnung Kurs -> Reiter aus den gespeicherten Kursen der Reiter (für Neuberechnung) */
  function currentMapping(state, tt) {
    const m = {};
    tt.entries.forEach(function (e) {
      const c = state.classes.find(function (k) { return coursesOf(k).indexOf(e.label) >= 0; });
      m[e.label] = c ? c.id : 'skip';
    });
    return m;
  }
  /* Stundenplan anwenden: ab Datum `from` werden die Termine der zugeordneten Reiter neu erzeugt.
     Inhalte (items) bleiben in ihrer Reihenfolge und fließen auf die neuen Termine.
     mapping: label -> classId | 'new' | 'skip' | 'with:<anderer Kurs>' (mehrere Kurse in einem Reiter) */
  function applyTimetable(state, tt, from, mapping) {
    const cal = state.calendar || (state.calendar = defaultCalendar());
    const labels = [];
    tt.entries.forEach(function (e) { if (e.label && labels.indexOf(e.label) < 0) labels.push(e.label); });
    const resolve = function (lab, depth) {
      const m = mapping[lab] || 'new';
      if (m.indexOf('with:') === 0 && depth < 5) { const o = m.slice(5); return labels.indexOf(o) >= 0 && o !== lab ? resolve(o, depth + 1) : 'new:' + lab; }
      if (m === 'skip') return 'skip';
      if (m === 'new' || !state.classes.some(function (c) { return c.id === m; })) return 'new:' + lab;
      return m;
    };
    const groups = {}, order = [];
    labels.forEach(function (lab) {
      const g = resolve(lab, 0);
      if (g === 'skip') return;
      if (!groups[g]) { groups[g] = []; order.push(g); }
      groups[g].push(lab);
    });
    // Kurse, die jetzt anders zugeordnet sind, bei den bisherigen Reitern austragen
    state.classes.forEach(function (c) {
      if (c.courses) c.courses = c.courses.filter(function (k) { return labels.indexOf(k) < 0; });
    });
    const touched = [];
    order.forEach(function (g) {
      const labs = groups[g];
      let cls = g.indexOf('new:') === 0 ? null : state.classes.find(function (c) { return c.id === g; });
      if (!cls) { cls = newClass(g.slice(4, 35)); state.classes.push(cls); }
      cls.courses = (cls.courses || []).concat(labs);
      cls.course = cls.courses[0];
      const entries = tt.entries.filter(function (e) { return labs.indexOf(e.label) >= 0; });
      // bisherige Termine vor dem Stichtag behalten
      const keep = [];
      let cut = false;
      cls.slots.forEach(function (sl) {
        if (cut) return;
        if (sl.date && sl.date >= from) { cut = true; return; }
        keep.push(sl);
      });
      while (keep.length && !keep[keep.length - 1].date) keep.pop(); // Trennzeilen am Ende weg
      const list = keep.map(function (sl) { return sl.date ? { date: sl.date, p: sl.p } : { date: null, label: sl.sep }; })
        .concat(generateSlotList(cal, entries, from, null));
      cls.slots = buildSlots(list);
      const now = {};
      cls.slots.forEach(function (sl) { now[sl.key] = sl; });
      Object.keys(cls.blocks).forEach(function (k) { if (!now[k]) delete cls.blocks[k]; });
      cls.items.forEach(function (it) {
        if (!it.pin || now[it.pin]) return;
        const d = it.pin.split('#')[0];
        const alt = cls.slots.find(function (sl) { return sl.date === d; });
        if (alt) it.pin = alt.key; // sonst: Prüfung ohne Termin (wird angezeigt)
      });
      state.sick.forEach(function (e) {
        if (Array.isArray(e.scope)) e.scope = e.scope.filter(function (r) { const p = r.split('|'); return p[0] !== cls.id || now[p[1]]; });
      });
      touched.push(cls);
    });
    state.timetable = { from: from, entries: tt.entries.map(function (e) { return { wd: e.wd, p: e.p, label: e.label, room: e.room || '' }; }), periods: tt.periods || null };
    return touched;
  }

  /* Ordner/Links einer Stunde: eine Zeile je Eintrag, optional „Bezeichnung | Ziel“.
     Ziel: Webadresse (https://…, z. B. OneDrive-Freigabe) oder Ordner/Datei auf dem PC (C:\…, \\Server\…, file://…) */
  function fileUrl(path) {
    const enc = (x) => encodeURI(x.replace(/\\/g, '/')).replace(/#/g, '%23').replace(/\?/g, '%3F');
    if (/^[a-zA-Z]:[\\/]/.test(path)) return 'file:///' + enc(path);
    if (/^\\\\[^\\]/.test(path)) return 'file:' + enc(path);
    return null;
  }
  /* OneDrive (Schulkonto): Web-Adresse aus einer beliebigen OneDrive-Adresse des Kontos ableiten
     -> { host, user } für https://<host>/personal/<user>/… */
  function oneDriveWeb(any) {
    const m = String(any || '').match(/^https?:\/\/([^/]+-my\.sharepoint\.com)\/(?:.*?)personal(?:\/|%2F)([^/%?&#]+)/i);
    return m ? { host: m[1].toLowerCase(), user: m[2] } : null;
  }
  // lokalen OneDrive-Ordner aus einem Pfad erkennen (…\OneDrive - Schulname\…)
  function oneDriveRootOf(path) {
    const m = String(path || '').match(/^(.*?[\\/]OneDrive(?: - [^\\/]+)?)(?:[\\/]|$)/i);
    return m ? m[1] : null;
  }
  /* ctx (optional): { local: 'C:\\Users\\…\\OneDrive - Schule', web: {host,user}, preferWeb: bool }
     Einträge „OneDrive: Mathe/7/Kap 3“ werden je Gerät aufgelöst */
  function parseLinks(str, ctx) {
    ctx = ctx || {};
    return String(str || '').split(/\r?\n/).map(function (line) {
      line = line.trim();
      if (!line) return null;
      let label = '', target = line;
      const bar = line.indexOf(' | ');
      if (bar > 0) { label = line.slice(0, bar).trim(); target = line.slice(bar + 3).trim(); }
      target = target.replace(/^"(.*)"$/, '$1');
      let url = null, local = false, od = null, hint = '';
      const om = target.match(/^onedrive:\s*(.*)$/i);
      if (om) {
        od = om[1].replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
        const useLocal = ctx.local && !(ctx.preferWeb && ctx.web);
        if (useLocal) { url = fileUrl(ctx.local.replace(/[\\/]+$/, '') + '\\' + od.replace(/\//g, '\\')); local = true; }
        else if (ctx.web) {
          const base = '/personal/' + ctx.web.user;
          url = 'https://' + ctx.web.host + base + '/_layouts/15/onedrive.aspx?id=' + encodeURIComponent(base + '/Documents' + (od ? '/' + od : ''));
        } else if (ctx.local) { url = fileUrl(ctx.local.replace(/[\\/]+$/, '') + '\\' + od.replace(/\//g, '\\')); local = true; }
        else hint = 'OneDrive ist auf diesem Gerät noch nicht eingerichtet (Menü → OneDrive)';
      }
      else if (/^https?:\/\//i.test(target)) url = target;
      else if (/^file:\/\//i.test(target)) { url = target; local = true; }
      else { url = fileUrl(target); local = !!url; }
      if (!label) {
        const parts = (od !== null ? od : target).replace(/[\\/]+$/, '').split(/[\\/]/);
        if (url && !local && od === null) {
          const host = (target.match(/^https?:\/\/([^/?#]+)/i) || [])[1] || target;
          label = /1drv\.ms|onedrive|sharepoint/i.test(host) ? 'OneDrive' : host.replace(/^www\./, '');
        } else label = decodeSafe(parts[parts.length - 1] || target) || 'OneDrive';
        if (label.length > 40) label = label.slice(0, 37) + '…';
      }
      return { label: label, target: target, url: url, local: local, onedrive: od !== null, hint: hint };
    }).filter(Boolean);
  }
  /* beim Speichern: Pfade im lokalen OneDrive-Ordner in „OneDrive: …“ umwandeln (geräteunabhängig) */
  function toOneDriveRel(line, localRoot) {
    const bar = line.indexOf(' | ');
    const label = bar > 0 ? line.slice(0, bar + 3) : '';
    let t = (bar > 0 ? line.slice(bar + 3) : line).trim().replace(/^"(.*)"$/, '$1');
    if (/^file:\/\/\//i.test(t)) t = decodeSafe(t.slice(8)).replace(/\//g, '\\');
    const root = localRoot || oneDriveRootOf(t);
    if (!root || !/^[a-zA-Z]:[\\/]|^\\\\/.test(t)) return line;
    const r = root.replace(/[\\/]+$/, '');
    if (t.toLowerCase().replace(/\//g, '\\').indexOf(r.toLowerCase().replace(/\//g, '\\')) !== 0) return line;
    const rest = t.slice(r.length).replace(/^[\\/]+/, '').replace(/\\/g, '/');
    return label + 'OneDrive: ' + rest;
  }
  function decodeSafe(x) { try { return decodeURIComponent(x); } catch (e) { return x; } }

  function newClass(name) {
    return { id: uid(), name: name, slots: [], blocks: {}, items: [] };
  }

  function newItem(f) {
    f = f || {};
    const hl = {};
    if (f.hl) FIELDS.forEach(function (k) { if (f.hl[k] && HL[f.hl[k]]) hl[k] = f.hl[k]; });
    return { id: uid(), seq: f.seq || '', thema: f.thema || '', todo: f.todo || '', material: f.material || '', notes: f.notes || '', links: f.links || '', hl: hl, color: f.color || '', pin: f.pin || null, rp: rpClean(f.rp) };
  }

  function itemEmpty(it) {
    return !it || (!it.seq && !it.thema && !it.todo && !it.material && !it.notes && !it.links && !it.color && !it.pin && !(it.hl && Object.keys(it.hl).length) && !rpClean(it.rp));
  }

  // Slots aus einer Liste {date|null, label} bauen; Schlüssel = Datum#n (n = wievielte Stunde der Klasse an dem Tag)
  function buildSlots(list) {
    const count = {};
    return list.map(function (s) {
      if (!s.date) return { key: 'sep-' + uid(), date: null, n: 0, sep: s.label || '' };
      count[s.date] = (count[s.date] || 0) + 1;
      const o = { key: s.date + '#' + count[s.date], date: s.date, n: count[s.date] };
      if (s.p) o.p = s.p;
      return o;
    });
  }

  function sickReason(e) {
    let r;
    if (e.kind === 'kind') r = 'Kind krank' + (e.child ? ': ' + e.child : '');
    else if (e.kind === 'sonst') r = e.note ? e.note : 'Sonstiges';
    else r = 'krank';
    return r;
  }

  function sickHits(state, cls, slot) {
    if (!slot.date) return [];
    return state.sick.filter(function (e) {
      if (e.date !== slot.date) return false;
      if (e.scope === 'day' || !e.scope) return true;
      return e.scope.indexOf(cls.id + '|' + slot.key) >= 0;
    });
  }

  /* Kern: Inhalte (items) fließen in die freien Stunden. Feste Prüfungen (pin) bleiben stehen,
     Ausfälle (manuell rot oder Krankheitseintrag) werden übersprungen. */
  function layout(state, cls) {
    const pinned = {};
    const flow = [];
    cls.items.forEach(function (it) {
      if (it.pin) {
        if (pinned[it.pin]) flow.push(it); // doppelter Pin: zweiter fließt
        else pinned[it.pin] = it;
      } else flow.push(it);
    });
    const usedPins = {};
    const rows = [];
    let fi = 0, nr = 0;
    cls.slots.forEach(function (slot, idx) {
      if (!slot.date) { rows.push({ type: 'sep', slot: slot, label: slot.sep, idx: idx }); return; }
      const manual = cls.blocks[slot.key];
      const sick = sickHits(state, cls, slot);
      const p = pinned[slot.key];
      if (p) usedPins[slot.key] = true;
      if (manual !== undefined || sick.length) {
        const reason = manual !== undefined ? (manual || 'entfällt') : sick.map(sickReason).join(', ');
        rows.push({ type: 'lesson', slot: slot, idx: idx, item: null, blocked: { reason: reason, manual: manual !== undefined, sickIds: sick.map(function (e) { return e.id; }) }, conflict: p || null });
        return;
      }
      nr++;
      if (p) { rows.push({ type: 'lesson', slot: slot, idx: idx, item: p, pinned: true, nr: nr }); return; }
      const it = fi < flow.length ? flow[fi++] : null;
      rows.push({ type: 'lesson', slot: slot, idx: idx, item: it, nr: nr });
    });
    const overflow = flow.slice(fi);
    const lostPins = [];
    Object.keys(pinned).forEach(function (k) { if (!usedPins[k]) lostPins.push(pinned[k]); });
    return { rows: rows, overflow: overflow, lostPins: lostPins, flowCount: fi };
  }

  function findRow(L, slotKey) {
    for (let i = 0; i < L.rows.length; i++) if (L.rows[i].slot.key === slotKey) return L.rows[i];
    return null;
  }

  // Ein Item so in die Liste einsortieren, dass es in der Stunde slotKey landet (Stunde muss frei fließend sein).
  function placeItemAt(state, cls, item, slotKey) {
    const pos = cls.items.indexOf(item);
    if (pos >= 0) cls.items.splice(pos, 1);
    const L = layout(state, cls);
    const rows = L.rows;
    let target = -1;
    for (let i = 0; i < rows.length; i++) if (rows[i].slot.key === slotKey) { target = i; break; }
    if (target < 0) { cls.items.push(item); return; }
    // erstes fließendes Item ab der Zielstunde
    for (let i = target; i < rows.length; i++) {
      const r = rows[i];
      if (r.type === 'lesson' && !r.blocked && !r.pinned && r.item) {
        cls.items.splice(cls.items.indexOf(r.item), 0, item);
        return;
      }
    }
    // Fluss ist vorher zu Ende: Füllstunden bis zur Zielstunde anhängen
    if (L.overflow.length) { // sollte nicht passieren, Sicherheitsnetz
      cls.items.splice(cls.items.indexOf(L.overflow[0]), 0, item);
      return;
    }
    let gaps = 0;
    for (let i = 0; i < target; i++) {
      const r = rows[i];
      if (r.type === 'lesson' && !r.blocked && !r.pinned && !r.item) gaps++;
    }
    for (let g = 0; g < gaps; g++) cls.items.push(newItem());
    cls.items.push(item);
  }

  // Item für eine Zeile holen bzw. anlegen
  function ensureItem(state, cls, slotKey) {
    const L = layout(state, cls);
    const r = findRow(L, slotKey);
    if (!r || r.type !== 'lesson' || r.blocked) return null;
    if (r.item) return r.item;
    const it = newItem();
    placeItemAt(state, cls, it, slotKey);
    return it;
  }

  function setColor(state, cls, slotKey, color) {
    const L = layout(state, cls);
    const r = findRow(L, slotKey);
    if (!r || r.type !== 'lesson' || r.blocked) return;
    let it = r.item || ensureItem(state, cls, slotKey);
    if (color === 'or') { it.color = 'or'; it.pin = slotKey; return; }
    const wasPinned = !!it.pin;
    it.color = color || '';
    if (wasPinned) {
      it.pin = null;
      placeItemAt(state, cls, it, slotKey);
    }
  }

  function insertEmptyBefore(state, cls, slotKey) {
    const it = newItem();
    placeItemAt(state, cls, it, slotKey);
    return it;
  }

  function deleteItem(cls, item) {
    const i = cls.items.indexOf(item);
    if (i >= 0) cls.items.splice(i, 1);
  }

  function blockSlot(cls, slotKey, reason) { cls.blocks[slotKey] = reason || 'entfällt'; }
  function unblockSlot(cls, slotKey) { delete cls.blocks[slotKey]; }

  function movePin(cls, item, newKey) { item.pin = newKey; item.color = 'or'; }

  // Notenschluss-Termine, die für diese Klasse gelten (ohne Auswahl: alle Klassen), nach Datum
  function gradeCuts(state, cls) {
    const g = (state.calendar && state.calendar.grades) || [];
    return g.filter(function (x) { return x.date && (!x.only || !x.only.length || (cls && x.only.indexOf(cls.id) >= 0)); })
      .slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }
  function trimItems(cls) { // überzählige leere Items am Ende entfernen
    while (cls.items.length && itemEmpty(cls.items[cls.items.length - 1])) cls.items.pop();
  }

  // Alle Stunden eines Datums über alle Klassen (für Krankmeldung einzelner Stunden)
  function lessonsOnDate(state, date) {
    const out = [];
    state.classes.forEach(function (cls) {
      cls.slots.forEach(function (s) {
        if (s.date === date) out.push({ cls: cls, slot: s, ref: cls.id + '|' + s.key });
      });
    });
    return out;
  }

  function isoDate(d) {
    const y = d.getFullYear(), m = d.getMonth() + 1, da = d.getDate();
    return y + '-' + (m < 10 ? '0' : '') + m + '-' + (da < 10 ? '0' : '') + da;
  }
  function parseIso(s) { const p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  function wd(s) { return WD[parseIso(s).getDay()]; }
  function fmtDate(s, withYear) {
    const p = s.split('-');
    return p[2] + '.' + p[1] + '.' + (withYear ? p[0] : '');
  }

  function sickStats(state) {
    const days = { ich: {}, kind: {}, sonst: {} };
    const perChild = {};
    state.sick.forEach(function (e) {
      const k = days[e.kind] ? e.kind : 'ich';
      days[k][e.date] = true;
      if (e.kind === 'kind') {
        const c = e.child || '–';
        perChild[c] = perChild[c] || {};
        perChild[c][e.date] = true;
      }
    });
    const cnt = function (o) { return Object.keys(o).length; };
    const pc = {};
    Object.keys(perChild).forEach(function (c) { pc[c] = cnt(perChild[c]); });
    return { ich: cnt(days.ich), kind: cnt(days.kind), sonst: cnt(days.sonst), perChild: pc };
  }


  /* ---------- Retrieval Practice ----------
     it.rp = { typ: 'E' | 'U' | 'C' | '', tg: Name der Testgrundlage, src: 'Abrufaufgaben' | 'Check',
               tasks: [{ q, a, e, lv: leicht|mittel|knifflig, ty: Fakt|Konzept|Transfer, o: ['A) …', 'B) …'] }],
               covers: [Item-IDs der geübten E-Stunden (nur U/C)] }
     Wiederholungen 1, 3 und 6 Wochen nach der E-Stunde. Eine Woche = so viele Unterrichtstage der Klasse,
     wie der Stundenplan pro Woche vorsieht. Gezählt werden nur Tage mit Unterricht: Ferien und ausgefallene
     Tage zählen nicht. Ü- und C-Stunden, die das Thema üben, zählen für dieses Thema nicht mit (Platzhalter).
     In Ü-Stunden gibt es keine Abrufaufgaben (dort Brain Dump zu den geübten Themen): Was an einem Ü-Tag
     fällig würde, rückt auf die nächste Stunde ohne Ü.
     Aufgabenart je Wiederholung: 1. leicht, 2. mittel, 3. Konzept- oder Transferfrage. */
  const RP_STEPS = [1, 3, 6];
  function rpClean(rp) {
    if (!rp || typeof rp !== 'object') return null;
    const typ = ['E', 'U', 'C'].indexOf(rp.typ) >= 0 ? rp.typ : '';
    const tasks = Array.isArray(rp.tasks) ? rp.tasks.filter(function (t) { return t && t.q; }).map(function (t) {
      const o = { q: String(t.q), a: String(t.a || ''), e: String(t.e || ''), lv: t.lv || '' };
      if (t.ty) o.ty = String(t.ty);
      if (Array.isArray(t.o) && t.o.length) o.o = t.o.map(String);
      return o;
    }) : [];
    const covers = Array.isArray(rp.covers) ? rp.covers.filter(Boolean).map(String) : [];
    if (!typ && !tasks.length) return null;
    const o = { typ: typ };
    if (tasks.length) { o.tasks = tasks; o.tg = String(rp.tg || ''); o.src = String(rp.src || ''); }
    if ((typ === 'U' || typ === 'C') && covers.length) o.covers = covers;
    return o;
  }
  function rpType(it) {
    if (!it || !it.rp) return '';
    if (it.rp.typ) return it.rp.typ;
    return it.rp.tasks && it.rp.tasks.length ? 'E' : '';
  }
  // Platzhalter ohne Abrufaufgaben: Ü-Stunden und Prüfungen (fester Termin, Status Orange)
  function rpPause(x) { return !!x && (rpType(x) === 'U' || !!x.pin || x.color === 'or'); }
  function mondayIso(iso) { const d = parseIso(iso); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return isoDate(d); }
  // Unterrichtstage der Klasse pro Woche (aus dem Stundenplan, sonst häufigster Wert aus den Terminen)
  function rpWeekDays(state, cls) {
    const labs = coursesOf(cls), tt = state.timetable;
    if (tt && tt.entries && labs.length) {
      const days = {};
      tt.entries.forEach(function (e) { if (labs.indexOf(e.label) >= 0) days[e.wd] = true; });
      const n = Object.keys(days).length;
      if (n) return n;
    }
    const per = {};
    cls.slots.forEach(function (s) { if (!s.date) return; const m = mondayIso(s.date); (per[m] = per[m] || {})[s.date] = true; });
    const cnt = {};
    Object.keys(per).forEach(function (k) { const n = Object.keys(per[k]).length; cnt[n] = (cnt[n] || 0) + 1; });
    let best = 1, bc = 0;
    Object.keys(cnt).forEach(function (n) { if (cnt[n] > bc || (cnt[n] === bc && +n > best)) { best = +n; bc = cnt[n]; } });
    return best;
  }
  /* Ergebnis: due[datum] = [{ item, nr }], plan[itemId] = [{ date, nr }], first[datum] = Schlüssel der ersten Stunde des Tages,
     hw[slotKey] = true für die erste Stunde jeder Woche an einem Tag ohne Prüfung (Hausaufgaben) */
  function rpSchedule(state, cls, L) {
    L = L || layout(state, cls);
    const W = rpWeekDays(state, cls);
    const days = [], byDate = {}, hw = {}, weekSeen = {};
    const testDay = {}; // Tage mit Prüfung: dort kein Hausaufgaben-Vermerk
    L.rows.forEach(function (r) { if (r.type === 'lesson' && !r.blocked && r.item && (r.item.pin || r.item.color === 'or')) testDay[r.slot.date] = true; });
    let hwOpen = false; // Hausaufgaben-Vermerk der Woche noch nicht vergeben (Prüfungsstunde übersprungen)
    L.rows.forEach(function (r) {
      if (r.type !== 'lesson' || r.blocked) return;
      let d = byDate[r.slot.date];
      if (!d) { d = byDate[r.slot.date] = { date: r.slot.date, rows: [], items: [] }; days.push(d); }
      d.rows.push(r);
      if (r.item) d.items.push(r.item);
      const m = mondayIso(r.slot.date);
      if (!weekSeen[m]) { weekSeen[m] = true; hwOpen = true; }
      if (hwOpen && !testDay[r.slot.date]) { hw[r.slot.key] = true; hwOpen = false; }
    });
    const due = {}, plan = {}, first = {};
    days.forEach(function (d) { first[d.date] = d.rows[0].slot.key; });
    days.forEach(function (d, di) {
      d.items.forEach(function (it) {
        if (rpType(it) !== 'E' || plan[it.id]) return;
        plan[it.id] = [];
        let count = 0, k = 0;
        for (let j = di + 1; j < days.length && k < RP_STEPS.length; j++) {
          const skip = days[j].items.some(function (x) {
            const t = rpType(x);
            return (t === 'U' || t === 'C') && x.rp.covers && x.rp.covers.indexOf(it.id) >= 0;
          });
          if (skip) continue;
          count++;
          if (count === RP_STEPS[k] * W) {
            k++;
            // Ü-Stunde oder Prüfung: keine Abrufaufgaben, die Wiederholung rückt eine Stunde nach hinten
            let jj = j;
            while (jj < days.length && days[jj].items.some(rpPause)) jj++;
            if (jj < days.length) {
              (due[days[jj].date] = due[days[jj].date] || []).push({ item: it, nr: k });
              plan[it.id].push({ date: days[jj].date, nr: k });
            }
          }
        }
      });
    });
    return { W: W, due: due, plan: plan, first: first, hw: hw, days: days };
  }
  function rpStrip(x) { return String(x || '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]*)`/g, '$1').replace(/\s+$/, '').trim(); }
  /* Testgrundlage (Markdown) auslesen: zuerst Abschnitt „Abrufaufgaben“ (F/A/E), sonst der Check-Block (### Frage …) */
  function rpParse(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    let thema = '';
    for (let i = 0; i < Math.min(lines.length, 20); i++) { const m = lines[i].match(/^thema\s*:\s*(.+)$/i); if (m) { thema = m[1].trim(); break; } }
    // 1) Abrufaufgaben
    const tasks = [];
    let inSec = false, task = null, field = null;
    const push = function () { if (task && task.q) tasks.push(task); task = null; field = null; };
    lines.forEach(function (raw) {
      const l = raw.trim();
      if (/^#{1,4}\s/.test(l)) { push(); inSec = /^#{1,4}\s*(\d+\s+)?Abruf/i.test(l); return; }
      if (!inSec) return;
      let m = l.match(/^Thema\s*:\s*(.+)$/i);
      if (!task && m) { thema = thema || m[1].trim(); return; }
      m = l.match(/^(F|Frage)\s*:\s*(?:\[([^\]]*)\])?\s*(.*)$/i);
      if (m) {
        push();
        const tags = (m[2] || '').toLowerCase();
        task = { q: m[3], a: '', e: '', o: '', ty: tags.indexOf('transfer') >= 0 ? 'Transfer' : tags.indexOf('konzept') >= 0 ? 'Konzept' : tags.indexOf('fakt') >= 0 ? 'Fakt' : '',
                 lv: tags.indexOf('knifflig') >= 0 ? 'knifflig' : tags.indexOf('leicht') >= 0 ? 'leicht' : 'mittel' };
        field = 'q'; return;
      }
      if (task && (m = l.match(/^(O|Optionen|Auswahl)\s*:\s*(.*)$/i))) { task.o = m[2]; field = 'o'; return; }
      if (task && (m = l.match(/^(A|Antwort|Lösung)\s*:\s*(.*)$/i))) { task.a = m[2]; field = 'a'; return; }
      if (task && (m = l.match(/^(E|Erklärung|Lösungsweg)\s*:\s*(.*)$/i))) { task.e = m[2]; field = 'e'; return; }
      if (!l) { if (field === 'a' || field === 'e' || field === 'o') field = null; return; }
      if (task && field) task[field] += '\n' + l;
    });
    push();
    // Auswahlantworten „O: A) … | B) … | C) … | D) …“ (oder je Zeile eine Option), immer mit Buchstaben
    const rpOpts = function (s) {
      return String(s || '').split(/\s*\|\s*|\n/).map(rpStrip).filter(Boolean).map(function (x, i) { return /^[A-D]\)\s*\S/.test(x) ? x : String.fromCharCode(65 + i) + ') ' + x.replace(/^[a-dA-D][).:]\s*/, ''); });
    };
    if (tasks.length) return { tasks: tasks.map(function (t) {
      const r = { q: rpStrip(t.q), a: rpStrip(t.a), e: rpStrip(t.e), lv: t.lv }, o = rpOpts(t.o);
      if (t.ty) r.ty = t.ty;
      if (o.length) r.o = o;
      return r;
    }), src: 'Abrufaufgaben', thema: thema };
    // 2) Check-Block
    const out = [];
    let cur = null;
    const fin = function () {
      if (!cur || !cur.frage) { cur = null; return; }
      let q = cur.frage, a = cur.richtig;
      if (cur.opts.length) {
        q += '\n' + cur.opts.map(function (o, i) { return String.fromCharCode(65 + i) + ') ' + o.t; }).join('\n');
        const ok = cur.opts.filter(function (o) { return o.ok; });
        if (ok.length) a = ok.map(function (o) { return String.fromCharCode(65 + cur.opts.indexOf(o)) + ') ' + o.t; }).join('; ');
      }
      if (a || cur.zeigen) out.push({ q: rpStrip(q), a: rpStrip(a || cur.zeigen), e: rpStrip(a ? cur.zeigen : ''), lv: 'leicht' });
      cur = null;
    };
    let inCheck = false;
    lines.forEach(function (raw) {
      const l = raw.trim();
      if (/^#{1,4}\s/.test(l)) {
        if (/^#{1,4}\s*(Frage\s+\d+|Parallelfrage)/i.test(l)) { fin(); if (inCheck) cur = { frage: '', opts: [], richtig: '', zeigen: '' }; return; }
        fin();
        inCheck = /check/i.test(l);
        return;
      }
      if (!cur) return;
      let m;
      if ((m = l.match(/^-\s*Frage\s*:\s*(.+)$/i))) { cur.frage = m[1]; return; }
      if ((m = l.match(/^-\s*Option\s+[A-Z]\s*:\s*(.+)$/i))) {
        const ok = /\*\*\(richtig\)\*\*|\(richtig\)/i.test(m[1]);
        cur.opts.push({ t: rpStrip(m[1].replace(/\*\*\(richtig\)\*\*|\(richtig\)/ig, '').replace(/\(typischer Fehler:[^)]*\)/ig, '')), ok: ok });
        return;
      }
      if ((m = l.match(/^-\s*Richtig[^:]*:\s*(.+)$/i)) || (m = l.match(/^-\s*Richtige Zuordnung\s*:\s*(.+)$/i))) { cur.richtig = m[1].replace(/\s*\|\s*/g, ' oder '); return; }
      if ((m = l.match(/^-\s*Lösung zum Zeigen\s*:\s*(.+)$/i))) { cur.zeigen = m[1]; return; }
    });
    fin();
    return { tasks: out, src: out.length ? 'Check' : '', thema: thema };
  }
  // Aufgabenart je Wiederholung: 1. leicht, 2. mittel, 3. Konzept- oder Transferfrage
  const RP_KIND = ['', 'leicht', 'mittel', 'Konzept/Transfer'];
  function rpKtr(t) { return t.ty === 'Konzept' || t.ty === 'Transfer'; }
  // Passende Aufgaben; fehlt die gewünschte Art, kommt die nächstliegende (exact = false)
  function rpPickList(item, nr) {
    const all = (item.rp && item.rp.tasks) || [];
    const pref = nr === 1 ? [function (t) { return t.lv === 'leicht'; }, function (t) { return t.lv === 'mittel'; }]
      : nr === 2 ? [function (t) { return t.lv === 'mittel'; }, function (t) { return t.lv === 'leicht'; }]
      : [rpKtr, function (t) { return t.lv === 'knifflig'; }, function (t) { return t.lv === 'mittel'; }];
    for (let i = 0; i < pref.length; i++) { const l = all.filter(pref[i]); if (l.length) return { list: l, exact: i === 0, all: all }; }
    return { list: all, exact: false, all: all };
  }
  function rpPick(item, nr, shift) {
    const P = rpPickList(item, nr);
    if (!P.list.length) return null;
    const n = P.list.length, s = (shift || 0) + (P.exact ? 0 : nr - 1);
    return P.list[(s % n + n) % n];
  }

  const api = {
    rpClean, rpType, rpPause, rpWeekDays, rpSchedule, rpParse, rpPick, rpPickList, RP_STEPS, RP_KIND,
    uid, COLORS, RED, HL, FIELDS, FIELD_LABELS, STATUS_TO_COLOR, SICK_KINDS, AUTO, emptyState, newClass, newItem, itemEmpty, buildSlots,
    sickReason, sickHits, layout, findRow, placeItemAt, ensureItem, setColor, insertEmptyBefore, deleteItem,
    blockSlot, unblockSlot, movePin, trimItems, gradeCuts, lessonsOnDate, isoDate, parseIso, wd, fmtDate, sickStats,
    defaultCalendar, freeOn, generateSlotList, applyTimetable, suggestClass, currentMapping, coursesOf, parseLinks, toOneDriveRel, oneDriveWeb, oneDriveRootOf, normName, addDaysIso, std: function (slot) { return slot.p || slot.n; },
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Core = api;
})(this);
