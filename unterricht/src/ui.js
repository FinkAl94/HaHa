/* Unterrichtsplaner – Oberfläche */
(function () {
  'use strict';
  const C = window.Core, IO = window.ExcelIO;
  const KEY = 'uplaner-state-v1', VKEY = 'uplaner-view-v1';
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => C.isoDate(new Date());

  let S = load();
  let V = loadView();
  const undoStack = [];

  function load() {
    try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.classes) { s.sick = s.sick || []; s.children = s.children || []; return s; } } catch (e) { /* leer */ }
    return C.emptyState();
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Speichern fehlgeschlagen: ' + e.message); }
  }
  function loadView() {
    let v = {};
    try { v = JSON.parse(localStorage.getItem(VKEY)) || {}; } catch (e) { v = {}; }
    return { tab: v.tab || 'week', week: mondayOf(today()), showPast: false, layout: v.layout || 'auto' };
  }
  function saveView() { try { localStorage.setItem(VKEY, JSON.stringify({ tab: V.tab, layout: V.layout })); } catch (e) { /* egal */ } }
  const WIDE = 900;
  const useGrid = () => V.layout === 'grid' || (V.layout === 'auto' && window.innerWidth >= WIDE);
  function mutate(msg, fn) {
    undoStack.push(JSON.stringify(S));
    if (undoStack.length > 40) undoStack.shift();
    fn();
    save();
    render();
    if (msg) toast(msg, true);
    if (window.UplanerSync) window.UplanerSync.changed();
  }
  function undo() {
    const p = undoStack.pop();
    if (!p) return;
    S = JSON.parse(p); save(); closeSheet(true); render(); toast('Rückgängig gemacht');
    if (window.UplanerSync) window.UplanerSync.changed();
  }
  const cls = (id) => S.classes.find((c) => c.id === id);

  // ---------- Datum ----------
  function addDays(iso, n) { const d = C.parseIso(iso); d.setDate(d.getDate() + n); return C.isoDate(d); }
  function mondayOf(iso) { const d = C.parseIso(iso); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return C.isoDate(d); }
  function kw(iso) {
    const d = C.parseIso(iso); d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
    const w1 = new Date(d.getFullYear(), 0, 4);
    return 1 + Math.round(((d - w1) / 86400000 - 3 + ((w1.getDay() + 6) % 7)) / 7);
  }
  const dlabel = (iso) => C.wd(iso) + ' ' + C.fmtDate(iso);

  // ---------- Toast ----------
  let toastT = null;
  function toast(msg, withUndo) {
    const t = $('#toast');
    t.innerHTML = '<span>' + esc(msg) + '</span>' + (withUndo && undoStack.length ? '<button id="undoBtn">Rückgängig</button>' : '');
    t.classList.add('show');
    const b = $('#undoBtn'); if (b) b.onclick = undo;
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 5000);
  }

  // ---------- Sheet (Dialog von unten) ----------
  let sheetOpen = false;
  function openSheet(html, onMount) {
    const sh = $('#sheet');
    $('#sheetBody').innerHTML = html;
    sh.classList.add('open');
    document.body.classList.add('noscroll');
    if (!sheetOpen) { history.pushState({ sheet: 1 }, ''); sheetOpen = true; }
    $('#sheetBody').scrollTop = 0;
    if (onMount) onMount($('#sheetBody'));
  }
  function closeSheet(fromPop) {
    if (!sheetOpen) return;
    sheetOpen = false;
    $('#sheet').classList.remove('open');
    document.body.classList.remove('noscroll');
    if (!fromPop) history.back();
  }
  window.addEventListener('popstate', () => { if (sheetOpen) closeSheet(true); });
  window.uplanerBack = function () { if (sheetOpen) { closeSheet(); return true; } return false; };

  // ---------- Retrieval Practice und Hausaufgaben (je Klasse, pro Darstellung zwischengespeichert) ----------
  let rpCache = {};
  function rpInfo(c, L) {
    if (!rpCache[c.id]) rpCache[c.id] = C.rpSchedule(S, c, L || C.layout(S, c));
    return rpCache[c.id];
  }
  const rpName = (it) => (it.thema || (it.rp && it.rp.tg) || 'ohne Thema');
  // Aufgaben erstellen, Testgrundlage einlesen und Board nur am PC; auf dem Handy (Android/APK) wird nur angezeigt
  const RP_EDIT = !/Android/i.test(navigator.userAgent);
  // fällige Wiederholungen dieser Stunde (nur in der ersten Stunde des Tages)
  function rpDue(c, r) {
    if (!r || r.type !== 'lesson' || r.blocked) return [];
    const I = rpInfo(c);
    return I.first[r.slot.date] === r.slot.key ? (I.due[r.slot.date] || []) : [];
  }
  // Ü-Stunde: Brain Dump zu den geübten Themen (statt der Abrufaufgaben)
  function rpBrain(c, r) {
    const it = r && r.item;
    if (!it || r.type !== 'lesson' || r.blocked || (r.slot.n || 1) > 1 || C.rpType(it) !== 'U') return '';
    const cv = ((it.rp && it.rp.covers) || []).map((id) => c.items.find((x) => x.id === id)).filter(Boolean);
    return cv.length ? '<div class="rpline">🧠 <b>Brain Dump:</b> ' + cv.map((x) => esc(rpName(x))).join(', ') + '</div>' : '';
  }
  function rpLine(c, r) {
    const d = rpDue(c, r);
    return (d.length ? '<div class="rpline">🔁 <b>Wiederholung:</b> ' + d.map((x) => esc(rpName(x.item)) + ' (' + x.nr + '.)').join(', ') + '</div>' : '') + rpBrain(c, r);
  }
  const isHw = (c, r) => r && r.type === 'lesson' && !r.blocked && !!rpInfo(c).hw[r.slot.key];

  // ---------- Rendering ----------
  function render() {
    rpCache = {};
    renderTabs();
    const main = $('#main');
    main.classList.remove('wide');
    const hd = document.querySelector('header'); if (hd) document.documentElement.style.setProperty('--hh', hd.offsetHeight + 'px');
    if (!S.classes.length) { main.innerHTML = emptyHtml(); bindEmpty(); return; }
    if (V.tab === 'sick') renderSick(main);
    else if (V.tab === 'week' || !cls(V.tab)) { V.tab = V.tab === 'sick' ? 'sick' : 'week'; renderWeek(main); }
    else renderClass(main, cls(V.tab));
    saveView();
  }

  function renderTabs() {
    const tabs = [{ id: 'week', label: 'Woche' }].concat(S.classes.map((c) => ({ id: c.id, label: c.name }))).concat([{ id: 'sick', label: 'Krankheit' }]);
    $('#tabs').innerHTML = tabs.map((t) => '<button class="tab' + (V.tab === t.id ? ' on' : '') + (t.id === 'sick' ? ' sicktab' : '') + '" data-tab="' + esc(t.id) + '">' + esc(t.label) + '</button>').join('');
    $('#tabs').querySelectorAll('.tab').forEach((b) => b.onclick = () => { V.tab = b.dataset.tab; V.showPast = false; render(); window.scrollTo(0, 0); if (V.tab !== 'week' && V.tab !== 'sick') scrollToday(); });
    const on = $('#tabs .tab.on'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  function emptyHtml() {
    return '<div class="empty"><h2>Willkommen</h2><p>Lade deinen Stoffverteilungsplan oder ein Backup dieser App (Excel-Datei).</p>' +
      '<button class="btn primary big" id="emptyImport">Excel-Datei einlesen</button>' +
      '<p>oder</p><button class="btn big" id="emptyTT">Stundenplan als Bild einlesen</button>' +
      '<p class="muted small">Die Daten bleiben nur auf diesem Gerät. Sicherung und Austausch mit dem PC über „Excel exportieren“.</p></div>';
  }
  function bindEmpty() { $('#emptyImport').onclick = pickFile; $('#emptyTT').onclick = () => openTimetable(); }

  function statusClass(r) {
    if (r.type === 'sep') return 'sep';
    if (r.blocked) return 'c-red';
    return r.item && r.item.color ? 'c-' + r.item.color : 'c-none';
  }

  function lessonCard(c, r, withClass) {
    const s = r.slot, it = r.item;
    const isToday = s.date === today();
    let h = '<div class="row ' + statusClass(r) + (isToday ? ' today' : '') + (s.date < today() ? ' past' : '') + '" data-cls="' + c.id + '" data-key="' + esc(s.key) + '">';
    h += '<div class="when">' + (withClass ? '<b class="cname">' + esc(c.name) + '</b>' : '<b>' + esc(dlabel(s.date)) + '</b>') + '<span>' + C.std(s) + '. Std</span>' + (r.nr ? '<span class="nr">#' + r.nr + '</span>' : '') + '</div>';
    h += '<div class="body">';
    if (r.blocked) {
      h += '<div class="thema">entfällt' + (r.blocked.reason ? ' – ' + esc(r.blocked.reason) : '') + '</div>';
      if (r.conflict) h += '<div class="warn">⚠ Prüfung „' + esc(r.conflict.thema || 'ohne Titel') + '“ liegt auf diesem Termin – bitte verlegen</div>';
    } else if (it && !C.itemEmpty(it)) {
      if (withClass && it.seq) h += '<div class="seqmini">' + mk(it, 'seq') + '</div>';
      h += '<div class="thema">' + (it.thema ? mk(it, 'thema') : '<span class="muted">' + (s.n > 1 ? '↳ Fortsetzung' : '(ohne Thema)') + '</span>') + (it.pin ? ' <span class="pin">fest</span>' : '') + rpTag(it) + '</div>';
      h += fieldLines(it, isHw(c, r));
    } else { h += '<div class="thema muted">' + (s.n > 1 && it ? '↳ Fortsetzung' : '–') + '</div>'; if (isHw(c, r)) h += hwOnly(); }
    if (!r.blocked) h += rpLine(c, r);
    h += '</div></div>';
    return h;
  }
  // Stundentyp als kleines Kennzeichen hinter dem Thema
  function rpTag(it) {
    const t = C.rpType(it);
    return t ? ' <span class="rptag" title="' + (t === 'E' ? 'E-Stunde mit Testgrundlage' : t === 'U' ? 'Übungsstunde' : 'Checkpoint') + '">' + (t === 'U' ? 'Ü' : t) + '</span>' : '';
  }
  const hwOnly = () => '<div class="hwline"><span class="flab">Material:</span> Hausaufgaben</div>';

  // kompakte Karte für die Wochentabelle
  function gridCard(c, r) {
    const s = r.slot, it = r.item;
    let h = '<div class="row gcard ' + statusClass(r) + (s.date < today() ? ' past' : '') + '" data-cls="' + c.id + '" data-key="' + esc(s.key) + '" title="' + esc(c.name) + '">';
    h += '<div class="gname">' + esc(c.name) + (it && it.pin ? ' <span class="pin">fest</span>' : '') + '</div>';
    if (r.blocked) {
      h += '<div class="thema">entfällt' + (r.blocked.reason ? ' – ' + esc(r.blocked.reason) : '') + '</div>';
      if (r.conflict) h += '<div class="warn">⚠ Prüfung „' + esc(r.conflict.thema || 'ohne Titel') + '“ verlegen</div>';
    } else if (it && !C.itemEmpty(it)) {
      h += '<div class="thema">' + (it.thema ? mk(it, 'thema') : '<span class="muted">' + (s.n > 1 ? '↳ Fortsetzung' : '(ohne Thema)') + '</span>') + rpTag(it) + '</div>';
      h += fieldLines(it, isHw(c, r));
    } else { h += '<div class="thema muted">' + (s.n > 1 && it ? '↳ Fortsetzung' : '–') + '</div>'; if (isHw(c, r)) h += hwOnly(); }
    if (!r.blocked) h += rpLine(c, r);
    return h + '</div>';
  }

  // Text eines Feldes, ggf. farbig hervorgehoben
  function mk(it, k) {
    const t = esc(it[k] || '');
    const h = it.hl && it.hl[k];
    return h && C.HL[h] ? '<mark class="hl hl-' + h + '">' + t + '</mark>' : t;
  }
  function fieldLines(it, hw) {
    let h = '';
    if (it.todo) h += '<div class="todo">☐ ' + mk(it, 'todo') + '</div>';
    if (it.material || hw) h += '<div class="material"><span class="flab">Material:</span> ' + (hw ? 'Hausaufgaben' + (it.material ? '\n' : '') : '') + mk(it, 'material') + '</div>';
    if (it.notes) h += '<div class="notes">' + mk(it, 'notes') + '</div>';
    if (it.links) h += '<div class="links">' + linksHtml(it) + '</div>';
    return h;
  }
  // OneDrive: Web-Adresse gilt für alle Geräte (in den Daten), lokaler Ordner je Gerät
  const ODKEY = 'uplaner-onedrive-local';
  const isAndroid = () => !!window.AndroidBridge;
  function odLocal() { if (isAndroid()) return ''; try { return localStorage.getItem(ODKEY) || ''; } catch (e) { return ''; } }
  function setOdLocal(v) { try { if (v) localStorage.setItem(ODKEY, v); else localStorage.removeItem(ODKEY); } catch (e) { /* egal */ } }
  function linkCtx() { return { local: odLocal() || null, web: S.onedrive || null, preferWeb: isAndroid() || location.protocol !== 'file:' }; }
  // Ordner/Links als anklickbare Chips
  function linksHtml(it) {
    return C.parseLinks(it.links, linkCtx()).map((l) => l.url
      ? '<a class="flink' + (l.local ? ' local' : '') + '" href="' + esc(l.url) + '" target="_blank" rel="noopener" data-local="' + (l.local ? 1 : 0) + '" title="' + esc(l.target) + '">' + (l.local || l.onedrive ? '📁 ' : '🔗 ') + esc(l.label) + '</a>'
      : '<span class="flink bad" title="' + esc(l.hint || 'Kein gültiger Pfad und keine Webadresse') + '">' + esc(l.label) + (l.hint ? ' ⚙' : '') + '</span>').join('');
  }
  // Klicks auf Links: nicht die Stunde öffnen; lokale Ordner gehen nur in der PC-Datei
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest && ev.target.closest('a.flink');
    if (!a) return;
    ev.stopPropagation();
    if (window.AndroidBridge) {
      ev.preventDefault();
      if (a.dataset.local === '1') toast('Ordner auf dem PC lassen sich nur am PC öffnen. Tipp: Ordner aus OneDrive verwenden (Menü → OneDrive).');
      else if (window.AndroidBridge.openUrl) window.AndroidBridge.openUrl(a.href);
      return;
    }
    if (a.dataset.local === '1' && location.protocol !== 'file:') { ev.preventDefault(); toast('Ordner auf dem PC lassen sich nur in der PC-Datei (per Doppelklick geöffnet) öffnen.'); }
  }, true);
  function hlPicker(k, cur) {
    return '<span class="hlpick" data-f="' + k + '">' + [''].concat(Object.keys(C.HL)).map((c) =>
      '<button type="button" class="hld' + (c ? ' hl-' + c : ' hl-none') + ((cur || '') === c ? ' sel' : '') + '" data-h="' + c + '" title="' + (c ? C.HL[c].label : 'keine Hervorhebung') + '" aria-label="' + (c ? C.HL[c].label : 'keine Hervorhebung') + '"></button>').join('') + '</span>';
  }
  function fieldBlock(it, k, inputHtml) {
    return '<div class="flabel"><label>' + C.FIELD_LABELS[k] + '</label>' + hlPicker(k, it.hl && it.hl[k]) + '</div>' + inputHtml;
  }

  function bindRows(root) {
    root.querySelectorAll('.row[data-key], tr.crow[data-key]').forEach((el) => el.onclick = () => openLesson(el.dataset.cls, el.dataset.key));
  }

  // Klasse
  function renderClass(main, c) {
    const L = C.layout(S, c);
    const from = mondayOf(today());
    let hidden = 0;
    if (!V.showPast) L.rows.forEach((r) => { if (r.slot.date && r.slot.date < from) hidden++; });
    const stats = { dg: 0, hg: 0, ge: 0, or: 0, none: 0 };
    let h = '<div class="toolbar"><button class="btn" id="btnToday">Heute</button>' +
      (hidden ? '<button class="btn ghost" id="btnPast">Frühere anzeigen (' + hidden + ')</button>' : (V.showPast ? '<button class="btn ghost" id="btnPast">Frühere ausblenden</button>' : '')) + '</div>';
    let lastSeq = null, lastWeek = null, anchorSet = false, skipSep = !V.showPast;
    const grid = useGrid();
    // Notenschluss-Linien
    const cuts = C.gradeCuts(S, c).map((g) => ({ g: g, left: L.rows.filter((r) => r.type === 'lesson' && !r.blocked && r.slot.date >= today() && r.slot.date <= g.date).length }));
    let ci = 0;
    const nextDate = {}; // Trennzeile (Ferien) -> Datum der nächsten Stunde: Notenschluss davor steht vor den Ferien
    for (let i = L.rows.length - 1, nd = '9999'; i >= 0; i--) { if (L.rows[i].type === 'sep') nextDate[i] = nd; else nd = L.rows[i].slot.date; }
    const cutText = (x) => '<b>Notenschluss' + (x.g.label ? ' ' + esc(x.g.label) : '') + '</b> · ' + esc(dlabel(x.g.date)) + ' · ' + (x.g.date < today() ? 'vorbei' : x.left === 1 ? 'noch 1 Stunde' : 'noch ' + x.left + ' Stunden');
    const cutsBefore = (date, show, tableCols) => {
      let o = '';
      while (ci < cuts.length && cuts[ci].g.date < date) {
        if (show) o += tableCols ? '<tr class="cgrade"><td colspan="' + tableCols + '"><span>' + cutText(cuts[ci]) + '</span></td></tr>' : '<div class="gradeline"><span>' + cutText(cuts[ci]) + '</span></div>';
        ci++;
      }
      return o;
    };
    main.classList.toggle('wide', grid);
    h = h.replace('</div>', '<span class="grow"></span><div class="seg small-seg" id="cLayout"><button data-l="list"' + (grid ? '' : ' class="sel"') + '>Liste</button><button data-l="grid"' + (grid ? ' class="sel"' : '') + '>Tabelle</button></div></div>');
    if (grid) {
      const N = 9;
      h += '<div class="ctwrap"><table class="ctab"><thead><tr><th class="st"></th><th class="cd">Datum</th><th class="cs">Std.</th><th>Sequenz</th><th>Thema</th><th>To-Do</th><th>Material</th><th>Notizen</th><th class="cl">Ordner / Links</th></tr></thead><tbody>';
      L.rows.forEach((r, ri) => {
        if (r.type === 'sep') { h += cutsBefore(nextDate[ri], !skipSep, N); if (!skipSep) h += '<tr class="csep"><td colspan="' + N + '">' + esc(r.label) + '</td></tr>'; return; }
        h += cutsBefore(r.slot.date, V.showPast || r.slot.date >= from, N);
        if (!V.showPast && r.slot.date < from) return;
        skipSep = false;
        const s1 = r.slot, it = r.item;
        const wk = mondayOf(s1.date);
        if (wk !== lastWeek) { h += '<tr class="cweek"><td colspan="' + N + '">KW ' + kw(s1.date) + ' · ' + C.fmtDate(wk) + '–' + C.fmtDate(addDays(wk, 4)) + '</td></tr>'; lastWeek = wk; }
        if (!anchorSet && s1.date >= today()) { h += '<tr id="anchorToday" class="canchor"><td colspan="' + N + '"></td></tr>'; anchorSet = true; }
        if (!r.blocked && s1.date >= today()) stats[(it && it.color) || 'none']++;
        const cls = statusClass(r) + (s1.date === today() ? ' today' : '') + (s1.date < today() ? ' past' : '');
        h += '<tr class="crow ' + cls + '" data-cls="' + c.id + '" data-key="' + esc(s1.key) + '"><td class="st"></td><td class="cd">' + esc(dlabel(s1.date)) + (r.nr ? '<small>#' + r.nr + '</small>' : '') + '</td><td class="cs">' + C.std(s1) + '.</td>';
        if (r.blocked) {
          h += '<td></td><td class="ct" colspan="5"><b>entfällt' + (r.blocked.reason ? ' – ' + esc(r.blocked.reason) : '') + '</b>' + (r.conflict ? '<div class="warn">⚠ Prüfung „' + esc(r.conflict.thema || 'ohne Titel') + '“ liegt auf diesem Termin – bitte verlegen</div>' : '') + '</td>';
        } else if (it && !C.itemEmpty(it)) {
          const newSeq = it.seq && it.seq !== lastSeq; if (it.seq) lastSeq = it.seq;
          h += '<td class="cq">' + (newSeq ? mk(it, 'seq') : (it.seq ? '<span class="muted">〃</span>' : '')) + '</td>' +
            '<td class="ct">' + (it.thema ? mk(it, 'thema') : '<span class="muted">' + (s1.n > 1 ? '↳ Fortsetzung' : '') + '</span>') + (it.pin ? ' <span class="pin">fest</span>' : '') + rpTag(it) + rpLine(c, r) + '</td>' +
            '<td>' + mk(it, 'todo') + '</td><td>' + (isHw(c, r) ? 'Hausaufgaben' + (it.material ? '<br>' : '') : '') + mk(it, 'material') + '</td><td class="cn">' + mk(it, 'notes') + '</td><td class="cl"><div class="links">' + linksHtml(it) + '</div></td>';
        } else h += '<td></td><td class="ct muted">' + (s1.n > 1 && it ? '↳ Fortsetzung' : '–') + rpLine(c, r) + '</td><td></td><td>' + (isHw(c, r) ? 'Hausaufgaben' : '') + '</td><td></td><td></td>';
        h += '</tr>';
      });
      const over = L.overflow.filter((i) => !C.itemEmpty(i));
      if (over.length || L.lostPins.length) {
        h += '<tr class="cweek warnhead"><td colspan="' + N + '">Ohne Termin – über das Schuljahresende gerutscht</td></tr>';
        over.concat(L.lostPins).forEach((it) => {
          h += '<tr class="crow c-' + (it.color || 'none') + '" data-over="' + it.id + '"><td class="st"></td><td class="cd">ohne Termin</td><td></td><td>' + mk(it, 'seq') + '</td><td class="ct">' + mk(it, 'thema') + '</td><td>' + mk(it, 'todo') + '</td><td>' + mk(it, 'material') + '</td><td class="cn">' + mk(it, 'notes') + '</td><td class="cl"><div class="links">' + linksHtml(it) + '</div></td></tr>';
        });
      }
      h += '</tbody></table></div>';
    }
    if (!grid) L.rows.forEach((r, ri) => {
      if (r.type === 'sep') { h += cutsBefore(nextDate[ri], !skipSep, 0); if (!skipSep) h += '<div class="sepbar">' + esc(r.label) + '</div>'; return; }
      h += cutsBefore(r.slot.date, V.showPast || r.slot.date >= from, 0);
      if (!V.showPast && r.slot.date < from) return;
      skipSep = false;
      const wk = mondayOf(r.slot.date);
      if (wk !== lastWeek) { h += '<div class="weekhead">KW ' + kw(r.slot.date) + ' · ' + C.fmtDate(wk) + '–' + C.fmtDate(addDays(wk, 4)) + '</div>'; lastWeek = wk; }
      if (!r.blocked && r.item && r.item.seq && r.item.seq !== lastSeq) { h += '<div class="seqhead">' + mk(r.item, 'seq') + '</div>'; lastSeq = r.item.seq; }
      if (!anchorSet && r.slot.date >= today()) { h += '<div id="anchorToday"></div>'; anchorSet = true; }
      if (!r.blocked && r.slot.date >= today()) stats[(r.item && r.item.color) || 'none']++;
      h += lessonCard(c, r, false);
    });
    const over = grid ? [] : L.overflow.filter((i) => !C.itemEmpty(i));
    if (!grid && (over.length || L.lostPins.length)) {
      h += '<div class="seqhead warnhead">Ohne Termin – über das Schuljahresende gerutscht</div>';
      over.concat(L.lostPins).forEach((it) => {
        h += '<div class="row c-' + (it.color || 'none') + '" data-over="' + it.id + '"><div class="when"><b>ohne Termin</b></div><div class="body"><div class="thema">' + (it.thema ? mk(it, 'thema') : '(ohne Thema)') + '</div>' + fieldLines(it) + '</div></div>';
      });
    }
    h = '<div class="clshead"><h2>' + esc(c.name) + '</h2><div class="legend small">ab heute: <i class="dot c-dg"></i>' + stats.dg + ' fertig · <i class="dot c-hg"></i>' + stats.hg + ' in Arbeit · <i class="dot c-or"></i>' + stats.or + ' Prüfung · ' + stats.none + ' ohne Status</div></div>' + h;
    main.innerHTML = h;
    bindRows(main);
    main.querySelectorAll('[data-over]').forEach((el) => el.onclick = () => openOverflow(c.id, el.dataset.over));
    $('#btnToday').onclick = () => scrollToday(true);
    const bp = $('#btnPast'); if (bp) bp.onclick = () => { V.showPast = !V.showPast; render(); };
    main.querySelectorAll('#cLayout button').forEach((x) => x.onclick = () => { V.layout = x.dataset.l; render(); scrollToday(); });
  }
  function scrollToday(smooth) {
    setTimeout(() => { const a = $('#anchorToday'); if (a) { const y = a.getBoundingClientRect().top + window.scrollY - 120 - (useGrid() && V.tab !== 'week' ? 40 : 0); window.scrollTo({ top: Math.max(0, y), behavior: smooth ? 'smooth' : 'auto' }); } }, 0);
  }

  // Woche
  function renderWeek(main) {
    const mon = V.week;
    const days = [0, 1, 2, 3, 4, 5].map((i) => addDays(mon, i));
    const per = {};
    days.forEach((d) => per[d] = []);
    S.classes.forEach((c) => {
      const L = C.layout(S, c);
      L.rows.forEach((r) => { if (r.type === 'lesson' && per[r.slot.date]) per[r.slot.date].push({ c: c, r: r }); });
    });
    const st = { tot: 0, dg: 0, hg: 0, none: 0, todo: 0 };
    days.forEach((d) => per[d].forEach((x) => {
      if (!x.r.blocked) { st.tot++; const col = x.r.item && x.r.item.color; if (col === 'dg' || col === 'or') st.dg++; else if (col === 'hg') st.hg++; else st.none++; if (x.r.item && x.r.item.todo) st.todo++; }
    }));
    const grid = useGrid();
    main.classList.toggle('wide', grid);
    let h = '<div class="weeknav"><button class="btn" id="wPrev">‹</button><div class="wtitle"><b>KW ' + kw(mon) + '</b><span>' + C.fmtDate(mon) + '–' + C.fmtDate(addDays(mon, 4), true) + '</span></div><button class="btn" id="wNext">›</button></div>';
    h += '<div class="toolbar"><button class="btn" id="wToday">Diese Woche</button><button class="btn sickbtn" id="wSick">+ Krankheitstag</button><span class="grow"></span><div class="seg small-seg" id="wLayout"><button data-l="list"' + (grid ? '' : ' class="sel"') + '>Liste</button><button data-l="grid"' + (grid ? ' class="sel"' : '') + '>Tabelle</button></div></div>';
    h += '<div class="weekstats"><span><b>' + st.tot + '</b> Stunden</span><span><i class="dot c-dg"></i><b>' + st.dg + '</b> fertig/Prüfung</span><span><i class="dot c-hg"></i><b>' + st.hg + '</b> in Arbeit</span><span><b>' + st.none + '</b> offen</span><span>☐ <b>' + st.todo + '</b> To-Dos</span></div>';
    const sortList = (list) => list.sort((a, b) => (a.r.slot.p && b.r.slot.p && a.r.slot.p !== b.r.slot.p) ? a.r.slot.p - b.r.slot.p : a.c === b.c ? a.r.slot.n - b.r.slot.n : S.classes.indexOf(a.c) - S.classes.indexOf(b.c));
    const dayHead = (d, tag) => {
      const sick = S.sick.filter((e) => e.date === d);
      const gs = ((S.calendar && S.calendar.grades) || []).filter((g) => g.date === d);
      const inner = '<b>' + esc(dlabel(d)) + '</b>' + (gs.length ? '<span class="gradechip">Notenschluss' + esc(gs.map((g) => g.label ? ' ' + g.label : '').join(',')) + '</span>' : '') + (sick.length ? '<span class="sickchip">' + esc(sick.map(C.sickReason).join(', ')) + '</span>' : '') + '<button class="mini" data-sickday="' + d + '">krank…</button>';
      if (tag === 'th') return '<th class="gday"><div class="dayhead' + (d === today() ? ' istoday' : '') + '">' + inner + '</div></th>';
      return '<div class="dayhead' + (d === today() ? ' istoday" id="anchorToday' : '') + '">' + inner + '</div>';
    };
    let body = '';
    if (grid) {
      const gd = days.filter((d, i) => i < 5 || per[d].length);
      const hasP = gd.every((d) => per[d].every((x) => x.r.slot.p));
      // ohne Stundenplan-Stunden: der Reihe nach (1., 2., … Stunde des Tages bei dir)
      const pos = new Map();
      if (!hasP) gd.forEach((d) => sortList(per[d]).forEach((x, i) => pos.set(x, i + 1)));
      const rowOf = (x) => hasP ? x.r.slot.p : pos.get(x);
      const rowsP = [];
      gd.forEach((d) => per[d].forEach((x) => { const p = rowOf(x); if (rowsP.indexOf(p) < 0) rowsP.push(p); }));
      rowsP.sort((a, b) => a - b);
      if (!hasP) body += '<div class="small muted pad">Für einige Reiter sind die Stundenzeiten unbekannt (aus dem Stoffverteilungsplan). Die Stunden stehen deshalb nur in der Reihenfolge des Tages. Über Menü → Stundenplan kannst du sie zuordnen.</div>';
      const pers = (S.timetable && S.timetable.periods) || [];
      body += '<div class="wgridwrap"><table class="wgrid"><thead><tr><th class="pcol"></th>' + gd.map((d) => dayHead(d, 'th')).join('') + '</tr></thead><tbody>';
      if (!rowsP.length) body += '<tr><td></td><td colspan="' + gd.length + '" class="muted pad">In dieser Woche kein Unterricht.</td></tr>';
      rowsP.forEach((p) => {
        const per1 = pers.find((x) => x.n === p);
        body += '<tr><th class="pcol">' + (hasP ? p + '.' : '') + (hasP && per1 ? '<small>' + esc(per1.start) + '<br>' + esc(per1.end) + '</small>' : '') + '</th>';
        gd.forEach((d) => {
          const cell = sortList(per[d].filter((x) => rowOf(x) === p));
          body += '<td' + (d === today() ? ' class="tcol"' : '') + '>' + cell.map((x) => gridCard(x.c, x.r)).join('') + '</td>';
        });
        body += '</tr>';
      });
      body += '</tbody></table></div>';
    } else {
      days.forEach((d, i) => {
        const list = per[d];
        if (i === 5 && !list.length) return;
        body += dayHead(d, 'div');
        if (!list.length) body += '<div class="muted small pad">kein Unterricht</div>';
        sortList(list).forEach((x) => { body += lessonCard(x.c, x.r, true); });
      });
    }
    main.innerHTML = h + body;
    bindRows(main);
    $('#wPrev').onclick = () => { V.week = addDays(V.week, -7); render(); };
    $('#wNext').onclick = () => { V.week = addDays(V.week, 7); render(); };
    $('#wToday').onclick = () => { V.week = mondayOf(today()); render(); scrollToday(true); };
    $('#wSick').onclick = () => openSickForm(today());
    main.querySelectorAll('#wLayout button').forEach((x) => x.onclick = () => { V.layout = x.dataset.l; render(); });
    main.querySelectorAll('[data-sickday]').forEach((b) => b.onclick = () => openSickForm(b.dataset.sickday));
  }

  // Krankheit
  function renderSick(main) {
    const st = C.sickStats(S);
    let h = '<div class="clshead"><h2>Krankheit</h2></div>';
    h += '<div class="toolbar"><button class="btn primary" id="sAdd">+ Eintrag</button></div>';
    h += '<div class="card"><div class="stat"><b>' + st.ich + '</b><span>Tage krank</span></div><div class="stat"><b>' + st.kind + '</b><span>Tage Kind krank</span></div><div class="stat"><b>' + st.sonst + '</b><span>Tage Sonstiges</span></div></div>';
    const kids = Object.keys(st.perChild);
    if (kids.length) h += '<div class="small muted pad">Kind krank je Kind: ' + kids.map((k) => esc(k) + ': ' + st.perChild[k]).join(' · ') + '</div>';
    h += '<div class="seqhead">Kinder</div><div class="chips">' + S.children.map((k, i) => '<span class="chip">' + esc(k) + ' <button data-delkid="' + i + '" aria-label="entfernen">×</button></span>').join('') + '<button class="chip add" id="kidAdd">+ Kind</button></div>';
    h += '<div class="seqhead">Einträge</div>';
    const list = S.sick.slice().sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
    if (!list.length) h += '<div class="muted pad">Noch keine Einträge.</div>';
    list.forEach((e) => {
      h += '<div class="sickrow"><div><b>' + esc(dlabel(e.date)) + C.fmtDate(e.date, true).slice(6) + '</b> · ' + esc(C.sickReason(e)) + (e.kind !== 'sonst' && e.note ? ' · <span class="muted">' + esc(e.note) + '</span>' : '') +
        '<div class="small muted">' + esc(scopeText(e)) + '</div></div><button class="btn ghost danger" data-delsick="' + e.id + '">Löschen</button></div>';
    });
    main.innerHTML = h;
    $('#sAdd').onclick = () => openSickForm(today());
    $('#kidAdd').onclick = () => {
      const n = prompt('Name bzw. Kürzel des Kindes:');
      if (n && n.trim()) mutate('Kind hinzugefügt', () => { if (S.children.indexOf(n.trim()) < 0) S.children.push(n.trim()); });
    };
    main.querySelectorAll('[data-delkid]').forEach((b) => b.onclick = () => {
      const k = S.children[+b.dataset.delkid];
      if (confirm('„' + k + '“ aus der Liste entfernen? Bestehende Einträge bleiben.')) mutate('Kind entfernt', () => S.children.splice(+b.dataset.delkid, 1));
    });
    main.querySelectorAll('[data-delsick]').forEach((b) => b.onclick = () => {
      mutate('Eintrag gelöscht – Verschiebung rückgängig gemacht', () => { S.sick = S.sick.filter((e) => e.id !== b.dataset.delsick); });
    });
  }
  function scopeText(e) {
    if (!Array.isArray(e.scope)) return 'ganzer Tag';
    return e.scope.map((ref) => { const p = ref.split('|'); const c = cls(p[0]); if (!c) return null; const sl = c.slots.find((x) => x.key === p[1]); return c.name + ' ' + (sl ? C.std(sl) : p[1].split('#')[1]) + '. Std'; }).filter(Boolean).join(', ') || 'keine Stunde';
  }

  // ---------- Dialog: Stunde bearbeiten ----------
  const CHIPS = [['', 'ohne'], ['dg', 'fertig'], ['hg', 'in Arbeit'], ['ge', 'markiert'], ['or', 'Prüfung'], ['red', 'entfällt']];
  function openLesson(clsId, key) {
    const c = cls(clsId); if (!c) return;
    const L = C.layout(S, c);
    const r = C.findRow(L, key); if (!r) return;
    const s = r.slot;
    let h = '<div class="sheethead"><div><b>' + esc(c.name) + '</b> · ' + esc(dlabel(s.date)) + C.fmtDate(s.date, true).slice(6) + ' · ' + s.n + '. Std' + (r.nr ? ' · #' + r.nr : '') + '</div><button class="x" data-close>×</button></div>';
    if (r.blocked) {
      h += '<div class="blockinfo c-red">entfällt' + (r.blocked.reason ? ' – ' + esc(r.blocked.reason) : '') + '</div>';
      if (r.blocked.manual) {
        h += '<label>Grund</label><input id="fReason" value="' + esc(r.blocked.reason === 'entfällt' ? '' : r.blocked.reason) + '" placeholder="z. B. Wandertag">';
        h += '<div class="btnrow"><button class="btn" id="bReason">Grund speichern</button><button class="btn primary" id="bUnblock">Ausfall aufheben</button></div>';
        h += '<p class="small muted">Wird der Ausfall aufgehoben, rücken die Inhalte wieder eine Stunde nach vorn.</p>';
      } else {
        h += '<p class="small">Diese Stunde entfällt wegen eines Eintrags im Reiter „Krankheit“. Wenn du den Eintrag dort löschst, wird die Verschiebung rückgängig gemacht.</p><div class="btnrow"><button class="btn" id="bGoSick">Zum Reiter Krankheit</button></div>';
      }
      if (r.conflict) {
        h += '<div class="warn">⚠ Die Prüfung „' + esc(r.conflict.thema || 'ohne Titel') + '“ liegt auf diesem Termin.</div><label>Prüfung verlegen auf</label>' + pinSelect(c, L, r.conflict, s.key);
      }
      openSheet(h, (b) => {
        b.querySelector('[data-close]').onclick = () => closeSheet();
        const g = $('#bGoSick', b); if (g) g.onclick = () => { closeSheet(); V.tab = 'sick'; render(); };
        const u = $('#bUnblock', b); if (u) u.onclick = () => { closeSheet(); mutate('Ausfall aufgehoben', () => C.unblockSlot(c, key)); };
        const rs = $('#bReason', b); if (rs) rs.onclick = () => { const v = $('#fReason').value.trim(); closeSheet(); mutate('Grund gespeichert', () => C.blockSlot(c, key, v || 'entfällt')); };
        bindPinSelect(b, c, r.conflict);
      });
      return;
    }
    const it = r.item || C.newItem();
    let color = it.color || '';
    const RI = C.rpSchedule(S, c, L);
    const dueHere = RI.first[s.date] === s.key ? (RI.due[s.date] || []) : [];
    let rp = JSON.parse(JSON.stringify(C.rpClean(it.rp) || { typ: '' }));
    const seqs = []; c.items.forEach((x) => { if (x.seq && seqs.indexOf(x.seq) < 0) seqs.push(x.seq); });
    h += '<div class="chiprow" id="colors">' + CHIPS.map((p) => '<button class="cchip c-' + (p[0] || 'none') + (p[0] === color ? ' sel' : '') + '" data-col="' + p[0] + '">' + p[1] + '</button>').join('') + '</div>';
    h += '<div id="redBox" class="hidden"><label>Grund für den Ausfall (optional)</label><input id="fReason" placeholder="z. B. Wandertag, Fortbildung"><p class="small muted">Der Inhalt dieser Stunde rutscht in die nächste freie Stunde, alle folgenden ebenso. Prüfungen bleiben stehen.</p></div>';
    h += '<div id="pinBox" class="' + (it.pin ? '' : 'hidden') + '"><label>Termin der Prüfung</label>' + (it.pin ? pinSelect(c, L, it, s.key) : '') + '</div>';
    if (dueHere.length) {
      h += '<div class="rpbox"><h4>🔁 Retrieval Practice in dieser Stunde (ca. 15 Min.)</h4><ul>' + dueHere.map((x) => '<li>' + esc(rpName(x.item)) + ' – ' + x.nr + '. Wiederholung (' + C.RP_KIND[x.nr] + ')' + (x.item.rp && x.item.rp.tasks && x.item.rp.tasks.length ? '' : ' <span class="muted">(keine Aufgaben hinterlegt)</span>') + '</li>').join('') + '</ul>' +
        (RP_EDIT ? '<button class="btn primary" id="bRP">Retrieval Practice erstellen</button>' : '<p class="small muted">Aufgaben erstellen und zeigen: in der PC-Version.</p>') + '</div>';
    }
    if (RI.hw[s.key]) h += '<p class="small muted">Material: Hausaufgaben (automatisch in der ersten Stunde der Woche)</p>';
    const hl = Object.assign({}, it.hl || {});
    h += fieldBlock(it, 'seq', '<input id="f-seq" list="seqList" value="' + esc(it.seq) + '"><datalist id="seqList">' + seqs.map((x) => '<option value="' + esc(x) + '">').join('') + '</datalist>');
    h += fieldBlock(it, 'thema', '<input id="f-thema" value="' + esc(it.thema) + '">');
    h += fieldBlock(it, 'todo', '<textarea id="f-todo" rows="2">' + esc(it.todo) + '</textarea>');
    h += fieldBlock(it, 'material', '<textarea id="f-material" rows="2">' + esc(it.material || '') + '</textarea>');
    h += fieldBlock(it, 'notes', '<textarea id="f-notes" rows="3">' + esc(it.notes) + '</textarea>');
    h += '<div class="flabel"><label>Ordner / Links</label></div><textarea id="f-links" rows="2" placeholder="z. B. C:\\Users\\…\\OneDrive\\Mathe\\7\\Kap 3\\Stunde 4">' + esc(it.links || '') + '</textarea>' +
      '<div id="linkPrev" class="links">' + (it.links ? linksHtml(it) : '') + '</div>' +
      '<p class="small muted">Je Zeile ein Ordner oder eine Datei (im Explorer: Rechtsklick → „Als Pfad kopieren“, dann hier einfügen) oder eine Webadresse. Optional mit Bezeichnung: „AB Terme | …“. Pfade in deinem OneDrive werden beim Speichern zu „OneDrive: …“ – sie funktionieren dann auf jedem PC und am Handy (Menü → OneDrive).</p>';
    h += '<p class="small muted">Die Punkte neben einem Feld markieren dieses Feld farbig (Rot, Grün, Gelb, Blau, Violett), unabhängig vom Status der Stunde.</p>';
    h += '<details class="rpset"' + (rp.typ || (rp.tasks && rp.tasks.length) ? ' open' : '') + '><summary>Retrieval Practice: Stundentyp und Testgrundlage</summary><div id="rpEdit"></div></details>';
    h += '<div class="btnrow"><button class="btn primary" id="bSave">Speichern</button></div>';
    h += '<details class="more"><summary>Stunden verschieben</summary><div class="btnrow col">' +
      '<button class="btn" id="bInsert">Leere Stunde davor einfügen (alles ab hier rutscht nach hinten)</button>' +
      (r.item && !r.item.pin ? '<button class="btn danger" id="bDelete">Diese Stunde löschen (alles danach rückt nach vorn)</button>' : '') +
      '</div></details>';
    openSheet(h, (b) => {
      b.querySelector('[data-close]').onclick = () => closeSheet();
      b.querySelectorAll('.cchip').forEach((ch) => ch.onclick = () => {
        color = ch.dataset.col;
        b.querySelectorAll('.cchip').forEach((x) => x.classList.toggle('sel', x === ch));
        $('#redBox', b).classList.toggle('hidden', color !== 'red');
      });
      bindPinSelect(b, c, it.pin ? it : null);
      $('#f-links', b).oninput = (e) => { $('#linkPrev', b).innerHTML = linksHtml({ links: e.target.value }); };
      const brp = $('#bRP', b); if (brp) brp.onclick = () => { closeSheet(); openRPBoard(c, dueHere, s.date); };
      // E-Stunden dieser Klasse bis zu diesem Tag (für Ü/C)
      const eList = [];
      L.rows.forEach((x) => { if (x.type === 'lesson' && !x.blocked && x.item && x.item !== r.item && x.slot.date <= s.date && C.rpType(x.item) === 'E' && !eList.some((e) => e.it === x.item)) eList.push({ it: x.item, date: x.slot.date }); });
      const drawRP = () => {
        const typ = rp.typ || (rp.tasks && rp.tasks.length ? 'E' : '');
        let o = '<div class="seg" id="rpTyp">' + [['', '–'], ['E', 'E (neues Thema)'], ['U', 'Ü (Übung)'], ['C', 'C (Checkpoint)']].map((p) => '<button type="button" data-t="' + p[0] + '"' + (p[0] === (rp.typ || '') ? ' class="sel"' : '') + '>' + p[1] + '</button>').join('') + '</div>';
        if (typ === 'U' || typ === 'C') {
          o += '<p class="small">Welche E-Stunden werden hier geübt? Für diese Themen zählt die Stunde nicht mit, ihre Wiederholungen rutschen eine Stunde nach hinten.' + (typ === 'U' ? ' Am Stundenanfang gibt es einen Brain Dump zu diesen Themen; Abrufaufgaben gibt es in Ü-Stunden und Prüfungsstunden nicht (fällige Wiederholungen rücken auf die nächste Stunde).' : '') + '</p>';
          o += eList.length ? eList.slice().reverse().map((e) => '<label class="check"><input type="checkbox" data-cov="' + e.it.id + '"' + ((rp.covers || []).indexOf(e.it.id) >= 0 ? ' checked' : '') + '> ' + esc(rpName(e.it)) + ' <span class="muted">' + esc(dlabel(e.date)) + '</span></label>').join('') : '<p class="small muted">Noch keine E-Stunden mit Testgrundlage vor diesem Termin.</p>';
        } else {
          const n = rp.tasks ? rp.tasks.length : 0;
          o += '<div class="rpstat">' + (n ? '<b>' + n + ' Abrufaufgaben</b> aus ' + esc(rp.tg || 'Testgrundlage') + (rp.src === 'Check' ? ' (Check-Block)' : '') + (RP_EDIT ? ' <button type="button" class="mini" id="rpDel">entfernen</button>' : '') : 'Keine Testgrundlage hinterlegt' + (RP_EDIT ? '.' : ' (einlesen in der PC-Version).')) + '</div>';
          if (RP_EDIT) o += '<div class="btnrow"><button type="button" class="btn" id="rpFile">Testgrundlage wählen (.md)</button></div>';
          if (RP_EDIT) o += '<details><summary class="small">oder Text einfügen</summary><textarea id="rpText" rows="4" placeholder="Inhalt der Testgrundlage hier einfügen"></textarea><div class="btnrow"><button type="button" class="btn" id="rpTake">Übernehmen</button></div></details>';
          if (RP_EDIT) o += '<p class="small muted">Gelesen wird der Abschnitt „Abrufaufgaben“ der Testgrundlage, sonst der Check-Block. Wiederholungen 1, 3 und 6 Wochen nach dieser Stunde (in Unterrichtstagen der Klasse; Ferien und Ausfälle zählen nicht). Aufgabenart: 1. Wiederholung leicht, 2. mittel, 3. Konzept- oder Transferfrage.</p>';
          const pl = r.item && RI.plan[r.item.id];
          if (pl && pl.length) o += '<div class="rpstat">Geplant: ' + pl.map((p) => p.nr + '. ' + esc(dlabel(p.date))).join(' · ') + '</div>';
        }
        $('#rpEdit', b).innerHTML = o;
        b.querySelectorAll('#rpTyp button').forEach((x) => x.onclick = () => { rp.typ = x.dataset.t; drawRP(); });
        b.querySelectorAll('[data-cov]').forEach((x) => x.onchange = () => { rp.covers = Array.from(b.querySelectorAll('[data-cov]:checked')).map((y) => y.dataset.cov); });
        const del = $('#rpDel', b); if (del) del.onclick = () => { delete rp.tasks; delete rp.tg; delete rp.src; drawRP(); };
        const take = (text, name) => {
          const res = C.rpParse(text);
          if (!res.tasks.length) { toast('In der Testgrundlage wurden keine Abrufaufgaben und kein Check-Block gefunden.'); return; }
          rp.tasks = res.tasks; rp.tg = name || res.thema || 'Testgrundlage'; rp.src = res.src; if (!rp.typ) rp.typ = 'E';
          const th = $('#f-thema', b); if (th && !th.value.trim() && res.thema) th.value = res.thema;
          drawRP(); toast(res.tasks.length + ' Abrufaufgaben übernommen – zum Sichern „Speichern“ tippen');
        };
        const pf = $('#rpFile', b); if (pf) pf.onclick = () => {
          const inp = $('#tgfile'); inp.value = '';
          inp.onchange = async () => { const f = inp.files && inp.files[0]; if (!f) return; try { take(await f.text(), f.name.replace(/\.(md|txt|markdown)$/i, '')); } catch (e) { toast('Datei konnte nicht gelesen werden'); } };
          inp.click();
        };
        const pt = $('#rpTake', b); if (pt) pt.onclick = () => take($('#rpText', b).value, '');
      };
      drawRP();
      const tint = (k) => { const el = $('#f-' + k, b); el.style.background = hl[k] ? C.HL[hl[k]].bg : ''; };
      C.FIELDS.forEach(tint);
      b.querySelectorAll('.hlpick').forEach((pk) => pk.querySelectorAll('.hld').forEach((d) => d.onclick = () => {
        const k = pk.dataset.f;
        if (d.dataset.h) hl[k] = d.dataset.h; else delete hl[k];
        pk.querySelectorAll('.hld').forEach((x) => x.classList.toggle('sel', x === d));
        tint(k);
      }));
      $('#bSave', b).onclick = () => {
        const f = { hl: {} };
        C.FIELDS.forEach((k) => { f[k] = $('#f-' + k, b).value.trim(); if (hl[k] && f[k]) f.hl[k] = hl[k]; });
        let root = odLocal(); let found = '';
        f.links = $('#f-links', b).value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).map((x) => {
          if (!root && !isAndroid()) { const t = x.indexOf(' | ') > 0 ? x.slice(x.indexOf(' | ') + 3) : x; const r = C.oneDriveRootOf(t.replace(/^file:\/\/\//i, '')); if (r && /^[a-zA-Z]:/.test(r)) { root = r; found = r; } }
          return C.toOneDriveRel(x, root || null);
        }).join('\n');
        if (found) { setOdLocal(found); setTimeout(() => toast('OneDrive-Ordner dieses PCs erkannt: ' + found), 1200); }
        f.rp = C.rpClean(rp);
        const reason = $('#fReason').value.trim();
        closeSheet();
        mutate(color === 'red' ? 'Stunde entfällt – Inhalte verschoben' : 'Gespeichert', () => {
          let item = r.item && c.items.indexOf(r.item) >= 0 ? r.item : null;
          const needItem = f.seq || f.thema || f.todo || f.material || f.notes || f.links || f.rp || (color && color !== 'red');
          if (!item && needItem) item = C.ensureItem(S, c, key);
          if (item) Object.assign(item, f);
          if (color === 'red') { C.blockSlot(c, key, reason || 'entfällt'); return; }
          if (item) C.setColor(S, c, key, color);
        });
      };
      $('#bInsert', b).onclick = () => { closeSheet(); mutate('Leere Stunde eingefügt', () => C.insertEmptyBefore(S, c, key)); };
      const d = $('#bDelete', b); if (d) d.onclick = () => { closeSheet(); mutate('Stunde gelöscht – Inhalte rücken nach', () => C.deleteItem(c, r.item)); };
    });
  }
  // ---------- Retrieval Practice: Aufgaben anzeigen (Vollbild, für Beamer/Board) ----------
  function openRPBoard(c, due, date) {
    let el = $('#rpBoard');
    if (!el) { el = document.createElement('div'); el.id = 'rpBoard'; document.body.appendChild(el); }
    const shift = due.map(() => 0);
    const draw = () => {
      let h = '<div class="rptop"><div class="rprule">Hefte und Bücher zu · 15 Min.: erst rechnen, dann Lösung und verbessern</div><div class="btnrow"><button class="btn" id="rpAll">Alle Lösungen</button><button class="btn" id="rpClose">Schließen</button></div></div>';
      h += '<div class="small muted">' + esc(c.name) + ' · ' + esc(dlabel(date)) + '</div>';
      due.forEach((x, i) => {
        const t = C.rpPick(x.item, x.nr, shift[i]);
        const n = C.rpPickList(x.item, x.nr).list.length;
        const kind = t ? [t.lv, t.ty, t.o && t.o.length ? 'A/B/C/D' : ''].filter(Boolean).join(' · ') : '';
        h += '<div class="rptask" data-i="' + i + '"><div class="rpmeta"><span class="rpnum">' + (i + 1) + '</span>' + esc(rpName(x.item)) + ' · ' + x.nr + '. Wiederholung' + (kind ? ' · ' + esc(kind) : '') + '</div>';
        if (!t) h += '<div class="rpq muted">Für dieses Thema ist keine Testgrundlage mit Abrufaufgaben hinterlegt.</div>';
        else h += '<div class="rpq">' + esc(t.q + (t.o && t.o.length ? '\n' + t.o.join('\n') : '')) + '</div><div class="rpsol"><b>Lösung:</b> ' + esc(t.a) + (t.e ? '\n' + esc(t.e) : '') + '</div>' +
          '<div class="btnrow"><button class="btn" data-sol="' + i + '">Lösung</button>' + (n > 1 ? '<button class="btn ghost" data-other="' + i + '">andere Aufgabe</button>' : '') + '</div>';
        h += '</div>';
      });
      el.innerHTML = h;
      $('#rpClose', el).onclick = () => { el.classList.remove('show'); document.body.classList.remove('noscroll'); };
      $('#rpAll', el).onclick = () => el.querySelectorAll('.rptask').forEach((x) => x.classList.add('open'));
      el.querySelectorAll('[data-sol]').forEach((x) => x.onclick = () => el.querySelector('.rptask[data-i="' + x.dataset.sol + '"]').classList.toggle('open'));
      el.querySelectorAll('[data-other]').forEach((x) => x.onclick = () => { shift[+x.dataset.other]++; draw(); });
    };
    draw();
    el.classList.add('show');
    document.body.classList.add('noscroll');
  }
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') { const el = $('#rpBoard'); if (el && el.classList.contains('show')) { el.classList.remove('show'); document.body.classList.remove('noscroll'); } } });
  { const back = window.uplanerBack; window.uplanerBack = function () { const el = $('#rpBoard'); if (el && el.classList.contains('show')) { el.classList.remove('show'); document.body.classList.remove('noscroll'); return true; } return back(); }; }

  function pinSelect(c, L, item, curKey) {
    let o = '<select id="fPin">';
    L.rows.forEach((r) => {
      if (r.type !== 'lesson') return;
      if (r.slot.key !== curKey && (r.blocked || (r.pinned && r.item !== item))) return;
      o += '<option value="' + esc(r.slot.key) + '"' + (r.slot.key === item.pin ? ' selected' : '') + '>' + esc(dlabel(r.slot.date) + C.fmtDate(r.slot.date, true).slice(6) + ' · ' + r.slot.n + '. Std') + '</option>';
    });
    return o + '</select>';
  }
  function bindPinSelect(b, c, item) {
    const sel = $('#fPin', b);
    if (!sel || !item) return;
    sel.onchange = () => { const k = sel.value; closeSheet(); mutate('Prüfung verlegt', () => C.movePin(c, item, k)); };
  }
  function openOverflow(clsId, itemId) {
    const c = cls(clsId); const it = c && c.items.find((x) => x.id === itemId); if (!it) return;
    const h = '<div class="sheethead"><div><b>' + esc(c.name) + '</b> · ohne Termin</div><button class="x" data-close>×</button></div>' +
      '<p class="small">Diese Stunde ist über den letzten Termin hinausgerutscht. Du kannst sie löschen oder vorher im Plan Platz schaffen (z. B. eine andere Stunde löschen).</p>' +
      '<div class="blockinfo">' + esc(it.thema || '(ohne Thema)') + '</div><div class="btnrow"><button class="btn danger" id="bDel">Löschen</button></div>';
    openSheet(h, (b) => {
      b.querySelector('[data-close]').onclick = () => closeSheet();
      $('#bDel', b).onclick = () => { closeSheet(); mutate('Gelöscht', () => { if (it.pin) it.pin = null; C.deleteItem(c, it); }); };
    });
  }

  // ---------- Dialog: Krankheit eintragen ----------
  function openSickForm(date) {
    let kind = 'ich', scope = 'day';
    const h = '<div class="sheethead"><div><b>Krankheitstag eintragen</b></div><button class="x" data-close>×</button></div>' +
      '<div class="grid2"><div><label>Datum</label><input type="date" id="kDate" value="' + date + '"></div><div><label>bis (optional)</label><input type="date" id="kTo"></div></div>' +
      '<label>Art</label><div class="seg" id="kKind"><button data-k="ich" class="sel">Ich krank</button><button data-k="kind">Kind krank</button><button data-k="sonst">Sonstiges</button></div>' +
      '<div id="kidBox" class="hidden"><label>Kind</label><select id="kChild">' + S.children.map((k) => '<option>' + esc(k) + '</option>').join('') + '<option value="__new">+ neues Kind …</option></select><input id="kNewChild" class="hidden" placeholder="Name bzw. Kürzel"></div>' +
      '<label id="kNoteLbl">Notiz (optional)</label><input id="kNote" placeholder="">' +
      '<label>Umfang</label><div class="seg" id="kScope"><button data-s="day" class="sel">Ganzer Tag</button><button data-s="some">Einzelne Stunden</button></div>' +
      '<div id="kLessons" class="hidden"></div>' +
      '<div id="kPreview" class="small muted pad"></div>' +
      '<div class="btnrow"><button class="btn primary" id="kSave">Eintragen und verschieben</button></div>';
    openSheet(h, (b) => {
      b.querySelector('[data-close]').onclick = () => closeSheet();
      const upd = () => {
        const d = $('#kDate').value, to = $('#kTo').value;
        const multi = to && to > d;
        $('#kidBox').classList.toggle('hidden', kind !== 'kind');
        $('#kNoteLbl').textContent = kind === 'sonst' ? 'Grund (z. B. Fortbildung)' : 'Notiz (optional)';
        const showL = scope === 'some' && !multi;
        $('#kLessons').classList.toggle('hidden', !showL);
        if (multi && scope === 'some') { scope = 'day'; b.querySelectorAll('#kScope button').forEach((x) => x.classList.toggle('sel', x.dataset.s === 'day')); }
        if (showL) {
          const ls = C.lessonsOnDate(S, d).sort((p, q) => C.std(p.slot) - C.std(q.slot));
          const prev = {}; b.querySelectorAll('#kLessons input[type=checkbox]').forEach((x) => prev[x.value] = x.checked);
          const maxS = ls.reduce((m, x) => Math.max(m, C.std(x.slot)), 0);
          let ab = '';
          if (ls.length > 1) { ab = '<div class="abrow small">Ab der <select id="kAb"><option value="">…</option>'; for (let i = 1; i <= maxS; i++) ab += '<option>' + i + '</option>'; ab += '</select> Stunde alle wählen (z. B. Fortbildung ab Mittag)</div>'; }
          $('#kLessons').innerHTML = ab + (ls.length ? ls.map((x) => {
            const r = C.findRow(C.layout(S, x.cls), x.slot.key);
            const t = r && r.item ? r.item.thema : (r && r.blocked ? 'entfällt' : '');
            return '<label class="check"><input type="checkbox" data-p="' + C.std(x.slot) + '" value="' + esc(x.ref) + '"' + (prev[x.ref] ? ' checked' : '') + '> ' + esc(x.cls.name) + ' · ' + C.std(x.slot) + '. Std <span class="muted">' + esc(t || '') + '</span></label>';
          }).join('') : '<div class="muted small">An diesem Tag hast du laut Plan keinen Unterricht.</div>');
          const ka = $('#kAb'); if (ka) ka.onchange = () => { const v = +ka.value; if (v) b.querySelectorAll('#kLessons input[type=checkbox]').forEach((x) => { x.checked = +x.dataset.p >= v; }); };
        }
        const days = multi ? countWeekdays(d, to) : 1;
        const n = multi ? '' : C.lessonsOnDate(S, d).length;
        $('#kPreview').textContent = multi ? days + ' Werktage werden eingetragen (je ganzer Tag).' : (scope === 'day' ? n + ' Stunde(n) an diesem Tag entfallen.' : 'Wähle die Stunden, die entfallen.');
      };
      b.querySelectorAll('#kKind button').forEach((x) => x.onclick = () => { kind = x.dataset.k; b.querySelectorAll('#kKind button').forEach((y) => y.classList.toggle('sel', y === x)); upd(); });
      b.querySelectorAll('#kScope button').forEach((x) => x.onclick = () => { scope = x.dataset.s; b.querySelectorAll('#kScope button').forEach((y) => y.classList.toggle('sel', y === x)); upd(); });
      $('#kDate').onchange = upd; $('#kTo').onchange = upd;
      const sel = $('#kChild'); sel.onchange = () => $('#kNewChild').classList.toggle('hidden', sel.value !== '__new');
      if (!S.children.length) { $('#kNewChild').classList.remove('hidden'); }
      upd();
      $('#kSave').onclick = () => {
        const d = $('#kDate').value, to = $('#kTo').value;
        if (!d) { toast('Bitte ein Datum wählen'); return; }
        let child = '';
        if (kind === 'kind') {
          child = (sel.value === '__new' || !S.children.length) ? $('#kNewChild').value.trim() : sel.value;
          if (!child) { toast('Bitte ein Kind wählen oder eintragen'); return; }
        }
        let sc = 'day';
        if (scope === 'some' && !(to && to > d)) {
          sc = []; b.querySelectorAll('#kLessons input:checked').forEach((x) => sc.push(x.value));
          if (!sc.length) { toast('Bitte mindestens eine Stunde wählen'); return; }
        }
        const note = $('#kNote').value.trim();
        const dates = to && to > d ? weekdaysBetween(d, to) : [d];
        closeSheet();
        mutate(dates.length > 1 ? dates.length + ' Tage eingetragen – Stunden verschoben' : 'Eingetragen – Stunden verschoben', () => {
          if (child && S.children.indexOf(child) < 0) S.children.push(child);
          dates.forEach((x) => S.sick.push({ id: C.uid(), date: x, kind: kind, child: child, note: note, scope: sc }));
        });
      };
    });
  }
  function weekdaysBetween(a, b) { const out = []; let d = a; while (d <= b) { const w = C.parseIso(d).getDay(); if (w !== 0 && w !== 6) out.push(d); d = addDays(d, 1); } return out; }
  function countWeekdays(a, b) { return weekdaysBetween(a, b).length; }

  // ---------- Menü ----------
  function openMenu() {
    const last = S.lastExport ? new Date(S.lastExport) : null;
    const h = '<div class="sheethead"><div><b>Menü</b></div><button class="x" data-close>×</button></div>' +
      '<div class="btnrow col">' +
      '<button class="btn primary" id="mExport">Excel exportieren (Backup)</button>' +
      '<div class="small muted">' + (last ? 'Letzter Export: ' + last.toLocaleDateString('de-DE') + ' ' + last.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : 'Noch kein Export.') + '</div>' +
      '<button class="btn" id="mImport">Excel einlesen (Stoffverteilungsplan oder Backup)</button>' +
      '<button class="btn" id="mStore">Speicherdatei (automatisch laden und speichern)' + (SY() && SY().info().on ? ' ✓' : '') + '</button>' +
      '<button class="btn" id="mTT">Stundenplan (Bild einlesen, Klassen anlegen)</button>' +
      '<button class="btn" id="mCal">Schuljahr und freie Tage</button>' +
      '<button class="btn" id="mGrades">Notenschluss' + (S.calendar && S.calendar.grades && S.calendar.grades.length ? ' ✓' : '') + '</button>' +
      '<button class="btn" id="mOD">OneDrive für Ordner-Links' + (S.onedrive ? ' ✓' : '') + '</button>' +
      '<button class="btn" id="mClasses">Klassen verwalten</button>' +
      '<button class="btn" id="mHelp">Hilfe und Farben</button>' +
      '<button class="btn ghost danger" id="mReset">Alle Daten auf diesem Gerät löschen</button>' +
      '</div><p class="small muted">Version ' + VERSION + '</p>';
    openSheet(h, (b) => {
      b.querySelector('[data-close]').onclick = () => closeSheet();
      $('#mExport', b).onclick = () => { closeSheet(); exportExcel(); };
      $('#mImport', b).onclick = () => { closeSheet(); pickFile(); };
      $('#mClasses', b).onclick = () => openClasses();
      $('#mTT', b).onclick = () => openTimetable();
      $('#mStore', b).onclick = () => openStorage();
      $('#mOD', b).onclick = () => openOneDrive();
      $('#mCal', b).onclick = () => openCalendar();
      $('#mGrades', b).onclick = () => openGrades();
      $('#mHelp', b).onclick = () => openHelp();
      $('#mReset', b).onclick = () => {
        if (!confirm('Wirklich alle Klassen, Stunden und Krankheitseinträge auf diesem Gerät löschen? Vorher ein Backup exportieren!')) return;
        closeSheet(); mutate('Alles gelöscht', () => { S = C.emptyState(); });
      };
    });
  }
  function openClasses() {
    let h = '<div class="sheethead"><div><b>Klassen verwalten</b></div><button class="x" data-close>×</button></div>';
    S.classes.forEach((c, i) => {
      h += '<div class="clsrow"><input data-ren="' + c.id + '" value="' + esc(c.name) + '"><button class="mini" data-up="' + i + '"' + (i ? '' : ' disabled') + '>▲</button><button class="mini" data-down="' + i + '"' + (i < S.classes.length - 1 ? '' : ' disabled') + '>▼</button><button class="mini danger" data-del="' + c.id + '">✕</button></div>';
    });
    h += '<p class="small muted">Der Name ist zugleich der Blattname in der Excel-Datei (max. 31 Zeichen). Neue Klassen kommen über die Excel-Datei dazu.</p>';
    openSheet(h, (b) => {
      b.querySelector('[data-close]').onclick = () => closeSheet();
      b.querySelectorAll('[data-ren]').forEach((inp) => inp.onchange = () => {
        const v = inp.value.trim().slice(0, 31); if (!v) return;
        mutate('Umbenannt', () => { cls(inp.dataset.ren).name = v; });
        openClasses();
      });
      const move = (i, d) => { mutate('', () => { const a = S.classes.splice(i, 1)[0]; S.classes.splice(i + d, 0, a); }); openClasses(); };
      b.querySelectorAll('[data-up]').forEach((x) => x.onclick = () => move(+x.dataset.up, -1));
      b.querySelectorAll('[data-down]').forEach((x) => x.onclick = () => move(+x.dataset.down, 1));
      b.querySelectorAll('[data-del]').forEach((x) => x.onclick = () => {
        const c = cls(x.dataset.del);
        if (!confirm('Klasse „' + c.name + '“ mit allen Stunden löschen?')) return;
        mutate('Klasse gelöscht', () => {
          S.classes = S.classes.filter((k) => k !== c);
          S.sick.forEach((e) => { if (Array.isArray(e.scope)) e.scope = e.scope.filter((r) => r.split('|')[0] !== c.id); });
        });
        openClasses();
      });
    });
  }
  function openHelp() {
    const leg = [['dg', 'Dunkelgrün', 'fertig vorbereitet'], ['hg', 'Hellgrün', 'ich bin im Prozess des Vorbereitens'], ['ge', 'Gelb', 'zusätzliche Markierung'], ['or', 'Orange', 'Prüfung (Test, Schulaufgabe) – bleibt fest stehen'], ['red', 'Rot', 'entfällt – der Inhalt rutscht in die nächste freie Stunde']];
    const h = '<div class="sheethead"><div><b>Hilfe</b></div><button class="x" data-close>×</button></div>' +
      leg.map((l) => '<div class="legrow"><i class="dot big c-' + l[0] + '"></i><div><b>' + l[1] + '</b> – ' + l[2] + '</div></div>').join('') +
      '<h3>Verschieben</h3><p class="small">Fällt eine Stunde aus (Rot oder Eintrag im Reiter „Krankheit“), rutschen alle folgenden Inhalte der Klasse eine Stunde nach hinten. Prüfungen (Orange), Ferien und Feiertage werden übersprungen. Löschst du den Krankheitseintrag, wird die Verschiebung rückgängig gemacht.</p>' +
      '<h3>Austausch mit dem PC</h3><p class="small">„Excel exportieren“ erzeugt eine Datei mit einem Blatt pro Klasse sowie den Blättern „Krankheit“ und „Kinder“. Am PC bearbeiten (Status über die Auswahlliste setzen) und über „Excel einlesen“ wieder laden. Beim Einlesen werden die Daten auf dem Handy ersetzt.</p>' +
      '<h3>Update der App</h3><p class="small">Erst „Excel exportieren“, dann alte App deinstallieren, neue installieren und das Backup über „Excel einlesen“ laden.</p>';
    openSheet(h, (b) => { b.querySelector('[data-close]').onclick = () => closeSheet(); });
  }

  // ---------- Stundenplan ----------
  const WDN = ['', 'Mo', 'Di', 'Mi', 'Do', 'Fr'];
  let TT = null; // Entwurf im Dialog
  function ttDefaultFrom() {
    const cal = S.calendar || C.defaultCalendar();
    if (!S.classes.length) { const m = mondayOf(today()); return m < cal.start ? cal.start : m; }
    return addDays(mondayOf(today()), 7);
  }
  function openTimetable(keep) {
    if (!keep || !TT) {
      const t = S.timetable;
      TT = { entries: t ? t.entries.map((e) => Object.assign({}, e)) : [], periods: t && t.periods ? t.periods : null, ignored: [], warnings: [], from: ttDefaultFrom(), sel: null, map: {} };
    }
    const maxP = Math.max(10, TT.entries.reduce((m, e) => Math.max(m, e.p), 0));
    const at = (wd, p) => TT.entries.find((e) => e.wd === wd && e.p === p);
    const labels = []; TT.entries.forEach((e) => { if (e.label && labels.indexOf(e.label) < 0) labels.push(e.label); });
    labels.sort();
    let h = '<div class="sheethead"><div><b>Stundenplan</b></div><button class="x" data-close>×</button></div>';
    h += '<p class="small">Foto oder Screenshot des Stundenplans (z. B. WebUntis, Wochenansicht) einlesen. Die Erkennung läuft offline auf dem Gerät. Danach bitte prüfen und bei Bedarf Felder antippen und korrigieren.</p>';
    h += '<div class="btnrow"><button class="btn" id="tImg">Bild einlesen …</button></div><div id="tStatus" class="small muted pad"></div>';
    if (TT.warnings.length) h += '<div class="ttwarn">' + TT.warnings.map(esc).join('<br>') + '</div>';
    if (TT.ignored.length) h += '<div class="small muted">Nicht als Unterricht übernommen (Pausen, Aufsichten o. Ä.): ' + TT.ignored.map(esc).join(', ') + '</div>';
    h += '<div class="ttwrap"><table class="tt"><tr><th></th>' + [1, 2, 3, 4, 5].map((w) => '<th>' + WDN[w] + '</th>').join('') + '</tr>';
    for (let p = 1; p <= maxP; p++) {
      const per = TT.periods && TT.periods.find((x) => x.n === p);
      h += '<tr><th>' + p + (per ? '<small>' + esc(per.start) + '</small>' : '') + '</th>';
      for (let w = 1; w <= 5; w++) {
        const e = at(w, p), sel = TT.sel && TT.sel.wd === w && TT.sel.p === p;
        h += '<td class="' + (e ? 'f' : '') + (sel ? ' sel' : '') + '" data-wd="' + w + '" data-p="' + p + '">' + (e ? esc(e.label) : '') + '</td>';
      }
      h += '</tr>';
    }
    h += '</table></div>';
    if (TT.sel) {
      const e = at(TT.sel.wd, TT.sel.p);
      h += '<div class="ttedit"><label>' + WDN[TT.sel.wd] + ', ' + TT.sel.p + '. Stunde</label><input id="tLab" list="tLabs" value="' + esc(e ? e.label : '') + '" placeholder="z. B. 7a M (leer = frei)">' +
        '<datalist id="tLabs">' + labels.map((l) => '<option value="' + esc(l) + '">').join('') + '</datalist>' +
        '<div class="btnrow"><button class="btn primary" id="tOk">Übernehmen</button><button class="btn" id="tAbove"' + (TT.sel.p > 1 && at(TT.sel.wd, TT.sel.p - 1) ? '' : ' disabled') + '>wie darüber</button><button class="btn ghost danger" id="tClr">frei</button></div></div>';
    } else h += '<p class="small muted">Feld antippen, um es zu bearbeiten.</p>';
    if (labels.length) {
      h += '<div class="seqhead">Zuordnung zu den Reitern</div>';
      labels.forEach((l) => {
        if (!TT.map[l]) {
          const s = C.suggestClass(S, l);
          const wasSkipped = !s && S.timetable && S.timetable.entries.some((e) => e.label === l) && S.classes.length;
          TT.map[l] = s ? s.id : wasSkipped ? 'skip' : 'new';
        }
        const n = TT.entries.filter((e) => e.label === l).length;
        h += '<div class="maprow"><div><b>' + esc(l) + '</b> <span class="muted small">' + n + ' Std./Woche</span></div><select data-map="' + esc(l) + '">' +
          '<option value="new"' + (TT.map[l] === 'new' ? ' selected' : '') + '>neuer Reiter „' + esc(l.slice(0, 31)) + '“</option>' +
          S.classes.map((c) => '<option value="' + c.id + '"' + (TT.map[l] === c.id ? ' selected' : '') + '>Reiter „' + esc(c.name) + '“</option>').join('') +
          labels.filter((o) => o !== l && TT.map[o] === 'new').map((o) => '<option value="with:' + esc(o) + '"' + (TT.map[l] === 'with:' + o ? ' selected' : '') + '>zusammen mit „' + esc(o) + '“</option>').join('') +
          '<option value="skip"' + (TT.map[l] === 'skip' ? ' selected' : '') + '>nicht übernehmen</option></select></div>';
      });
      h += '<label>Gilt ab</label><input type="date" id="tFrom" value="' + TT.from + '">';
      h += '<p class="small muted">Ab diesem Datum werden die Termine der zugeordneten Reiter aus dem Stundenplan und dem Schuljahreskalender (Ferien, Feiertage) neu berechnet. Frühere Termine bleiben. Vorhandene Inhalte bleiben in ihrer Reihenfolge und rutschen auf die neuen Termine; Prüfungen behalten ihr Datum.</p>';
      h += '<div class="btnrow"><button class="btn primary" id="tApply">Stundenplan übernehmen</button></div>';
    }
    openSheet(h, (b) => {
      b.querySelector('[data-close]').onclick = () => closeSheet();
      $('#tImg', b).onclick = () => { const f = $('#imgfile'); f.value = ''; f.click(); };
      b.querySelectorAll('td[data-wd]').forEach((td) => td.onclick = () => { TT.sel = { wd: +td.dataset.wd, p: +td.dataset.p }; rerender(true); });
      const setCell = (label) => {
        const { wd, p } = TT.sel;
        TT.entries = TT.entries.filter((e) => !(e.wd === wd && e.p === p));
        if (label) { const prev = TT.entries.find((e) => e.label === label); TT.entries.push({ wd: wd, p: p, label: label, room: prev ? prev.room : '' }); }
        TT.sel = null; rerender(false);
      };
      if ($('#tOk', b)) {
        $('#tOk', b).onclick = () => setCell($('#tLab').value.trim());
        $('#tClr', b).onclick = () => setCell('');
        $('#tAbove', b).onclick = () => { const e = at(TT.sel.wd, TT.sel.p - 1); if (e) setCell(e.label); };
        $('#tLab').onkeydown = (ev) => { if (ev.key === 'Enter') setCell($('#tLab').value.trim()); };
      }
      b.querySelectorAll('[data-map]').forEach((s) => s.onchange = () => {
        const l = s.dataset.map; TT.map[l] = s.value;
        if (s.value !== 'new') Object.keys(TT.map).forEach((o) => { if (TT.map[o] === 'with:' + l) TT.map[o] = 'new'; });
        rerender(false);
      });
      if ($('#tFrom', b)) $('#tFrom', b).onchange = (ev) => { TT.from = ev.target.value; };
      if ($('#tApply', b)) $('#tApply', b).onclick = applyTT;
      function rerender(focus) {
        const st = $('#sheetBody').scrollTop;
        openTimetable(true);
        $('#sheetBody').scrollTop = st;
        if (focus && $('#tLab')) { $('#tLab').focus(); $('#tLab').scrollIntoView({ block: 'center' }); }
      }
    });
  }
  async function onImage(ev) {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    const st = (m) => { const el = $('#tStatus'); if (el) el.textContent = m; };
    const btn = $('#tImg'); if (btn) btn.disabled = true;
    try {
      st('Bild wird vorbereitet …');
      const r = await window.TTOCR.recognizeFile(file, st);
      TT.entries = r.entries; TT.periods = r.periods && r.periods.length ? r.periods : TT.periods; TT.ignored = r.ignored || []; TT.warnings = r.warnings || []; TT.sel = null; TT.map = {};
      openTimetable(true);
      const n = {}; r.entries.forEach((e) => n[e.label] = 1);
      toast(r.entries.length + ' Stunden in ' + Object.keys(n).length + ' Kursen erkannt – bitte prüfen');
    } catch (e) {
      st('Fehler: ' + (e && e.message ? e.message : e));
      if (btn) btn.disabled = false;
    }
  }
  function applyTT() {
    const from = TT.from;
    if (!from) { toast('Bitte „Gilt ab“ wählen'); return; }
    const mapping = Object.assign({}, TT.map);
    const ids = Object.keys(mapping).map((l) => mapping[l]);
    const taken = S.classes.filter((c) => ids.indexOf(c.id) >= 0);
    const msg = 'Stundenplan ab ' + C.fmtDate(from, true) + ' übernehmen?' + (taken.length ? '\nTermine ab diesem Datum werden neu berechnet in: ' + taken.map((c) => c.name).join(', ') : '');
    if (!confirm(msg)) return;
    const tt = { entries: TT.entries, periods: TT.periods };
    closeSheet();
    let n = 0;
    const wasEmpty = !S.classes.length;
    mutate('', () => {
      const touched = C.applyTimetable(S, tt, from, mapping);
      n = touched.length;
      if (wasEmpty) V.tab = 'week';
    });
    TT = null;
    toast(n + ' Reiter angelegt bzw. aktualisiert', true);
  }

  // ---------- Schuljahr und freie Tage ----------
  function openCalendar() {
    const cal = JSON.parse(JSON.stringify(S.calendar || C.defaultCalendar()));
    const draw = () => {
      cal.free.sort((a, b) => a.from < b.from ? -1 : a.from > b.from ? 1 : 0);
      let h = '<div class="sheethead"><div><b>Schuljahr und freie Tage</b></div><button class="x" data-close>×</button></div>';
      h += '<div class="grid2"><div><label>Erster Schultag</label><input type="date" id="cStart" value="' + cal.start + '"></div><div><label>Letzter Schultag</label><input type="date" id="cEnd" value="' + cal.end + '"></div></div>';
      h += '<div class="seqhead">Ferien und freie Tage</div>';
      cal.free.forEach((f, i) => {
        h += '<div class="sickrow"><div><b>' + esc(f.label) + '</b><div class="small muted">' + C.wd(f.from) + ' ' + C.fmtDate(f.from, true) + (f.to && f.to !== f.from ? ' – ' + C.wd(f.to) + ' ' + C.fmtDate(f.to, true) : '') + '</div></div><button class="btn ghost danger" data-delfree="' + i + '">Löschen</button></div>';
      });
      h += '<div class="grid2"><div><label>von</label><input type="date" id="cFrom"></div><div><label>bis (optional)</label><input type="date" id="cTo"></div></div>' +
        '<label>Bezeichnung</label><input id="cLab" placeholder="z. B. Wandertag, Schulfest">' +
        '<div class="btnrow"><button class="btn" id="cAdd">+ freien Tag hinzufügen</button></div>';
      h += '<p class="small muted">Vorbelegt: Bayern 2026/27. Gilt für Reiter, die aus dem Stundenplan erzeugt wurden: Termine ab dieser Woche werden beim Speichern neu berechnet. Aus dem Stoffverteilungsplan eingelesene Reiter behalten ihre Termine; dort einzelne Stunden über Rot („entfällt“) streichen.</p>';
      h += '<div class="btnrow"><button class="btn primary" id="cSave">Speichern</button></div>';
      openSheet(h, (b) => {
        b.querySelector('[data-close]').onclick = () => closeSheet();
        $('#cStart').onchange = (e) => { cal.start = e.target.value || cal.start; };
        $('#cEnd').onchange = (e) => { cal.end = e.target.value || cal.end; };
        b.querySelectorAll('[data-delfree]').forEach((x) => x.onclick = () => { cal.free.splice(+x.dataset.delfree, 1); draw(); });
        $('#cAdd').onclick = () => {
          const f = $('#cFrom').value, t = $('#cTo').value || f, l = $('#cLab').value.trim();
          if (!f || !l) { toast('Bitte Datum und Bezeichnung eintragen'); return; }
          cal.free.push({ from: f, to: t < f ? f : t, label: l }); draw();
        };
        $('#cSave').onclick = () => {
          if (cal.end <= cal.start) { toast('Das Ende muss nach dem Beginn liegen'); return; }
          closeSheet();
          mutate('Kalender gespeichert', () => {
            S.calendar = cal;
            const tt = S.timetable;
            if (tt && tt.entries.length) {
              const m = mondayOf(today());
              C.applyTimetable(S, tt, tt.from > m ? tt.from : m, C.currentMapping(S, tt));
            }
          });
        };
      });
    };
    draw();
  }

  // ---------- Notenschluss ----------
  function openGrades() {
    const list = JSON.parse(JSON.stringify((S.calendar && S.calendar.grades) || []));
    const sel = {};
    const draw = () => {
      list.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
      let h = '<div class="sheethead"><div><b>Notenschluss</b></div><button class="x" data-close>×</button></div>';
      h += '<p class="small">In jeder Klasse erscheint eine durchgezogene Linie nach der letzten Stunde vor dem Notenschluss (Stunden am Notenschluss-Tag zählen noch davor), mit der Zahl der verbleibenden Stunden.</p>';
      if (!list.length) h += '<p class="small muted">Noch kein Notenschluss eingetragen.</p>';
      list.forEach((g, i) => {
        const names = (g.only || []).map((id) => { const k = S.classes.find((x) => x.id === id); return k ? k.name : null; }).filter(Boolean);
        h += '<div class="sickrow graderow"><div><b>Notenschluss' + (g.label ? ' ' + esc(g.label) : '') + '</b><div class="small muted">' + esc(dlabel(g.date)) + ' · ' + (names.length ? 'nur ' + esc(names.join(', ')) : 'alle Klassen') + '</div></div><button class="btn ghost danger" data-delg="' + i + '">Löschen</button></div>';
      });
      h += '<div class="seqhead">Neuer Notenschluss</div>';
      h += '<div class="grid2"><div><label>Datum</label><input type="date" id="gDate"></div><div><label>Bezeichnung (optional)</label><input id="gLab" placeholder="z. B. Zwischenzeugnis"></div></div>';
      if (S.classes.length) {
        h += '<label>Gilt für (nichts angekreuzt = alle Klassen)</label><div class="chkwrap">' +
          S.classes.map((k) => '<label class="chk"><input type="checkbox" data-gc="' + k.id + '"' + (sel[k.id] ? ' checked' : '') + '> ' + esc(k.name) + '</label>').join('') + '</div>';
      }
      h += '<div class="btnrow"><button class="btn" id="gAdd">+ hinzufügen</button></div>';
      h += '<div class="btnrow"><button class="btn primary" id="gSave">Speichern</button></div>';
      openSheet(h, (b) => {
        b.querySelector('[data-close]').onclick = () => closeSheet();
        b.querySelectorAll('[data-delg]').forEach((x) => x.onclick = () => { list.splice(+x.dataset.delg, 1); draw(); });
        b.querySelectorAll('[data-gc]').forEach((x) => x.onchange = () => { sel[x.dataset.gc] = x.checked; });
        $('#gAdd', b).onclick = () => {
          const d = $('#gDate', b).value;
          if (!d) { toast('Bitte ein Datum wählen'); return; }
          list.push({ date: d, label: $('#gLab', b).value.trim(), only: S.classes.filter((k) => sel[k.id]).map((k) => k.id) });
          Object.keys(sel).forEach((k) => delete sel[k]);
          draw();
        };
        $('#gSave', b).onclick = () => {
          const d = $('#gDate', b).value;
          if (d && !list.some((g) => g.date === d)) list.push({ date: d, label: $('#gLab', b).value.trim(), only: S.classes.filter((k) => sel[k.id]).map((k) => k.id) });
          closeSheet();
          mutate('Notenschluss gespeichert', () => { S.calendar = S.calendar || C.defaultCalendar(); S.calendar.grades = list; });
        };
      });
    };
    draw();
  }

  // ---------- OneDrive für Ordner-Links ----------
  function openOneDrive() {
    const w = S.onedrive;
    let h = '<div class="sheethead"><div><b>OneDrive (Schulkonto) für Ordner-Links</b></div><button class="x" data-close>×</button></div>';
    h += '<p class="small">Liegen die Ordner zu deinen Stunden im OneDrive deines Schulkontos, speichert die App sie als „OneDrive: Mathe/7/Kapitel 3“. Am PC öffnet sich dann der Ordner auf der Festplatte, am Handy (und an PCs ohne OneDrive-Ordner) die OneDrive-Webseite bzw. die OneDrive-App.</p>';
    h += '<label>1. Web-Adresse deines OneDrive (einmalig, gilt für alle Geräte)</label><input id="odWeb" placeholder="https://…-my.sharepoint.com/personal/…" value="' + (w ? esc('https://' + w.host + '/personal/' + w.user) : '') + '">' +
      '<p class="small muted">So geht’s: OneDrive im Browser öffnen (office.com → OneDrive), irgendeinen Ordner anklicken und die Adresse aus der Adresszeile hier einfügen. Die App nimmt nur den Anfang.</p>';
    if (!isAndroid()) {
      h += '<label>2. OneDrive-Ordner auf diesem PC</label><input id="odLocal" placeholder="C:\\Users\\…\\OneDrive - Schulname" value="' + esc(odLocal()) + '">' +
        '<p class="small muted">Im Explorer links auf „OneDrive – Schulname“ klicken, dann in die Adresszeile klicken und den Pfad kopieren. Wird meist automatisch erkannt, sobald du einen Pfad aus OneDrive einfügst.</p>';
    }
    h += '<div id="odTest" class="small pad"></div><div class="btnrow"><button class="btn primary" id="odSave">Speichern</button></div>';
    openSheet(h, (b) => {
      b.querySelector('[data-close]').onclick = () => closeSheet();
      const test = () => {
        const web = C.oneDriveWeb($('#odWeb').value.trim());
        const loc = $('#odLocal') ? $('#odLocal').value.trim() : '';
        let t = $('#odWeb').value.trim() && !web ? '<span class="warnred">Die Web-Adresse wurde nicht erkannt. Sie muss „-my.sharepoint.com/personal/…“ enthalten.</span>' : '';
        if (web) { const u = C.parseLinks('OneDrive: Mathe', { web: web, preferWeb: true })[0].url; t += 'Erkannt ✓ – Test: <a class="flink" href="' + esc(u) + '" target="_blank" rel="noopener">🔗 Ordner „Mathe“ im Browser</a> (falls es ihn gibt)'; }
        $('#odTest').innerHTML = t;
        return { web: web, loc: loc };
      };
      $('#odWeb').oninput = test; test();
      $('#odSave').onclick = () => {
        const r = test();
        if ($('#odWeb').value.trim() && !r.web) return;
        if ($('#odLocal')) setOdLocal(r.loc.replace(/[\\/]+$/, ''));
        closeSheet();
        mutate('OneDrive gespeichert', () => { S.onedrive = r.web || null; });
      };
    });
  }

  // ---------- Speicherdatei ----------
  const SY = () => window.UplanerSync;
  const BASEKEY = 'uplaner-sync-base';
  let pendingBase = null;
  async function wbBytes() {
    pendingBase = JSON.stringify(S);
    const wb = IO.buildWorkbook(window.ExcelJS, S);
    return new Uint8Array(await wb.xlsx.writeBuffer());
  }
  async function applyFileBytes(bytes) {
    const wb = new window.ExcelJS.Workbook();
    await wb.xlsx.load(bytes);
    if (IO.detect(wb) !== 'app') throw new Error('Die Speicherdatei ist kein Backup dieser App. Den Stoffverteilungsplan bitte zuerst über „Excel einlesen“ laden und dann eine neue Speicherdatei anlegen.');
    adoptState(IO.importWorkbook(wb).state);
  }
  function adoptState(ns) { // Stand aus Datei/Abgleich übernehmen, offenen Reiter behalten
    undoStack.push(JSON.stringify(S));
    ns.lastExport = S.lastExport || null;
    const cur = cls(V.tab);
    S = ns; save();
    if (cur) { const m = S.classes.find((c) => c.id === cur.id) || S.classes.find((c) => c.name === cur.name); V.tab = m ? m.id : 'week'; }
    if (!sheetOpen) render(); else renderTabs();
  }
  // gemeinsamer Stand des letzten Abgleichs (Grundlage für das stundenweise Zusammenführen)
  function setBase(kind) {
    try { localStorage.setItem(BASEKEY, kind === 'written' && pendingBase ? pendingBase : JSON.stringify(S)); } catch (e) { try { localStorage.removeItem(BASEKEY); } catch (e2) { /* egal */ } }
  }
  async function loadWb(bytes) {
    const wb = new window.ExcelJS.Workbook();
    await wb.xlsx.load(bytes);
    return IO.detect(wb) === 'app' ? IO.importWorkbook(wb) : null;
  }
  async function viaExcel(st) { // so vergleichbar machen, wie es aus einer Datei käme
    const wb = IO.buildWorkbook(window.ExcelJS, st);
    return loadWb(new Uint8Array(await wb.xlsx.writeBuffer()));
  }
  async function mergeFiles(opts) {
    const MG = window.UplanerMerge;
    let baseS = null;
    try { baseS = JSON.parse(localStorage.getItem(BASEKEY)); } catch (e) { baseS = null; }
    if (!MG || !baseS) return null;
    const base = await viaExcel(baseS);
    if (!base || !base.hasIds) return null;
    const sides = [];
    if (opts.local) { const r = await viaExcel(S); if (!r || !r.hasIds) return null; sides.push({ st: r.state, name: 'diesem Gerät' }); }
    for (const f of opts.files) {
      const r = await loadWb(f.bytes);
      if (!r || !r.hasIds) return null; // Datei einer älteren Version: ganze Stände wählen
      sides.push({ st: r.state, name: f.names.join(' / ') });
    }
    if (sides.length < 2) return null;
    const run = (choices) => {
      let R = sides[0].st, aName = sides[0].name;
      const all = [];
      for (let i = 1; i < sides.length; i++) {
        const res = MG.merge3(base.state, R, sides[i].st, choices);
        res.conflicts.forEach((c) => { c.aName = aName; c.bName = sides[i].name; });
        all.push(...res.conflicts);
        R = res.state; aName = 'dem zusammengeführten Stand';
      }
      return { R: R, all: all };
    };
    let res = run({});
    const n = res.all.length;
    if (n) {
      const ch = await askMerge(res.all, res.R);
      if (!ch) return 'cancel';
      res = run(ch);
    }
    adoptState(res.R);
    toast('Änderungen von ' + sides.map((x) => x.name).join(' und ') + ' zusammengeführt' + (n ? ' (' + n + ' Rückfrage' + (n > 1 ? 'n' : '') + ')' : ''));
    return true;
  }
  function conflictLabel(c, R) {
    const F = window.UplanerMerge.FIELD_NAMES;
    const parts = [];
    if (c.cls) parts.push(esc(c.cls));
    if (c.kind === 'field') {
      const k = R.classes.find((x) => x.name === c.cls);
      if (k) { const row = C.layout(R, k).rows.find((r) => (r.item && r.item.id === c.id) || (r.conflict && r.conflict.id === c.id)); if (row && row.slot.date) parts.push(dlabel(row.slot.date)); }
      if (c.thema) parts.push('„' + esc(c.thema.length > 40 ? c.thema.slice(0, 40) + '…' : c.thema) + '“');
      parts.push('<b>' + F[c.field] + '</b>');
    } else if (c.kind === 'block') { const d = String(c.slot || '').split('#')[0]; parts.push(d ? dlabel(d) : ''); parts.push('<b>' + F.block + '</b>'); }
    else if (c.kind === 'sick') { parts.push('<b>' + F.sick + '</b>'); if (c.date) parts.push(dlabel(c.date)); }
    else parts.push('<b>' + (F[c.kind] || c.kind) + '</b>');
    return parts.filter(Boolean).join(' · ');
  }
  function conflictValue(c, v) {
    if (c.kind === 'field') {
      if (c.field === 'color') return v && C.COLORS[v] ? C.COLORS[v].short : '(kein Status)';
      if (c.field === 'pin') return v ? 'fest am ' + dlabel(String(v).split('#')[0]) : '(nicht fest)';
      if (c.field === 'hl') return v && Object.keys(v).length ? Object.keys(v).map((k) => C.FIELD_LABELS[k] || k).join(', ') + ' hervorgehoben' : '(keine)';
      return v ? esc(String(v).length > 160 ? String(v).slice(0, 160) + '…' : String(v)) : '(leer)';
    }
    if (c.kind === 'block') return v === undefined || v === null ? '(findet statt)' : 'entfällt: ' + esc(v || 'entfällt');
    if (c.kind === 'sick') return v ? esc(C.sickReason(v)) + (v.scope === 'day' ? ', ganzer Tag' : ', einzelne Stunden') : '(gelöscht)';
    if (c.kind === 'name' || c.kind === 'courses') return esc(Array.isArray(v) ? v.join(', ') : String(v || '(leer)'));
    return 'diese Fassung';
  }
  // Rückfrage nur für Felder, die auf beiden Seiten unterschiedlich geändert wurden
  function askMerge(list, R) {
    return new Promise((res) => {
      let done = false;
      const ch = {};
      const fin = (v) => { if (done) return; done = true; closeSheet(); res(v); };
      const A = list[0].aName, B = list[0].bName;
      let h = '<div class="sheethead"><div><b>Zusammenführen: ' + list.length + ' Rückfrage' + (list.length > 1 ? 'n' : '') + '</b></div><button class="x" data-close>×</button></div>';
      h += '<p class="small">Alle anderen Änderungen beider Seiten werden automatisch übernommen. Nur hier wurde dasselbe Feld unterschiedlich geändert – tippe an, welche Fassung gilt.</p>';
      h += '<div class="btnrow"><button class="btn small" id="mgAllA">Alle von ' + esc(A) + '</button><button class="btn small" id="mgAllB">Alle von ' + esc(B) + '</button></div>';
      list.forEach((c, i) => {
        h += '<div class="mgrow"><div class="mglab">' + conflictLabel(c, R) + '</div>' +
          '<button class="mgopt" data-i="' + i + '" data-v="a"><span class="mgsrc">von ' + esc(c.aName) + '</span>' + conflictValue(c, c.a) + '</button>' +
          '<button class="mgopt" data-i="' + i + '" data-v="b"><span class="mgsrc">von ' + esc(c.bName) + '</span>' + conflictValue(c, c.b) + '</button></div>';
      });
      h += '<div class="btnrow col"><button class="btn primary" id="mgOk" disabled>Übernehmen</button><button class="btn ghost" id="mgExp">Erst Excel exportieren (Sicherung)</button></div>';
      openSheet(h, (b) => {
        const upd = () => {
          b.querySelectorAll('.mgopt').forEach((x) => x.classList.toggle('sel', ch[list[+x.dataset.i].key] === x.dataset.v));
          $('#mgOk', b).disabled = list.some((c) => !ch[c.key]);
        };
        b.querySelector('[data-close]').onclick = () => fin(null);
        b.querySelectorAll('.mgopt').forEach((x) => { x.onclick = () => { ch[list[+x.dataset.i].key] = x.dataset.v; upd(); }; });
        $('#mgAllA', b).onclick = () => { list.forEach((c) => { ch[c.key] = 'a'; }); upd(); };
        $('#mgAllB', b).onclick = () => { list.forEach((c) => { ch[c.key] = 'b'; }); upd(); };
        $('#mgOk', b).onclick = () => fin(ch);
        $('#mgExp', b).onclick = () => { exportExcel(); };
      });
    });
  }
  let lastSyncErr = '';
  function syncStatus(st, txt) {
    const el = $('#syncSt'); if (!el) return;
    const map = { pending: ['☁•', txt], ok: ['☁', 'Speicherdatei: ' + txt], busy: ['⟳', txt], err: ['⚠', txt], ask: ['☁ laden', 'Speicherdatei „' + txt + '“ laden – zum Freigeben antippen'], off: ['', ''], na: ['', ''] };
    const m = map[st] || ['', ''];
    el.textContent = m[0]; el.title = m[1]; el.className = 'syncst s-' + st;
    el.hidden = !m[0];
    if (st === 'err' && txt !== lastSyncErr) toast(txt);
    if (st !== 'busy') lastSyncErr = st === 'err' ? txt : '';
  }
  // opts.files: je unterschiedlichem Stand die Namen der Dateien, die ihn enthalten; opts.local: auch dieses Gerät hat Änderungen
  function askConflict(opts) {
    return new Promise((res) => {
      let done = false;
      const fin = (v) => { if (done) return; done = true; closeSheet(); res(v); };
      const multi = opts.files.length > 1 || (SY().info().files || []).length > 1;
      const nm = (names) => names.map((n) => '„' + esc(n) + '“').join(' und ');
      let h = '<div class="sheethead"><div><b>Unterschiedliche Stände</b></div><button class="x" data-close>×</button></div>';
      h += '<p>' + (opts.files.length > 1
        ? 'Die Speicherdateien wurden auf verschiedenen Geräten unterschiedlich geändert.'
        : 'Die Speicherdatei ' + nm(opts.files[0]) + ' wurde auf einem anderen Gerät (oder in Excel) geändert.') +
        (opts.local ? ' Auf diesem Gerät gibt es ebenfalls einen anderen Stand.' : '') + '</p>';
      h += '<p class="small muted">Welcher Stand soll gelten? ' + (multi ? 'Er wird in alle Speicherdateien geschrieben, ' : '') + 'die anderen gehen verloren. Tipp: Vorher „Excel exportieren“, dann bleibt der Stand dieses Geräts als Kopie erhalten.</p>';
      h += '<div class="btnrow col">';
      opts.files.forEach((names, i) => { h += '<button class="btn' + (i === 0 ? ' primary' : '') + '" data-pick="' + i + '">Stand aus ' + nm(names) + ' laden</button>'; });
      if (opts.local) h += '<button class="btn" data-pick="local">Stand dieses Geräts behalten' + (multi ? ' und überall speichern' : ' und in die Datei speichern') + '</button>';
      h += '<button class="btn ghost" id="cfExp">Erst Excel exportieren</button></div>';
      openSheet(h, (b) => {
        b.querySelector('[data-close]').onclick = () => fin(null);
        b.querySelectorAll('[data-pick]').forEach((x) => { x.onclick = () => { const v = x.dataset.pick; fin(v === 'local' ? 'local' : Number(v)); }; });
        $('#cfExp', b).onclick = () => { exportExcel(); };
      });
    });
  }
  function openStorage() {
    const I = SY().info();
    const kind = I.kind === 'android' ? 'Android' : 'PC';
    let h = '<div class="sheethead"><div><b>Speicherdatei</b></div><button class="x" data-close>×</button></div>';
    h += '<p class="small">Eine Excel-Datei, die beim Öffnen automatisch geladen und nach jeder Änderung automatisch gespeichert wird. Liegt sie in einem Cloud-Ordner (OneDrive, pCloud …), gleicht die Cloud sie zwischen den Geräten ab.' +
      (I.multi ? ' Am PC kannst du <b>mehrere Speicherdateien</b> verbinden, z. B. eine in OneDrive und eine in pCloud: Der PC hält dann beide auf demselben Stand.' : '') + '</p>';
    if (!I.available) h += '<div class="ttwarn">Dieser Browser kann keine Datei dauerhaft verbinden. Bitte die PC-Datei in <b>Microsoft Edge</b> oder <b>Google Chrome</b> öffnen.</div>';
    else if (I.on) {
      h += '<div class="card pad"><b>Verbunden:</b>';
      I.files.forEach((f) => {
        h += '<div class="strow"><span>📄 ' + esc(f.name) + '</span>' + (I.multi && I.files.length > 1 ? '<button class="btn ghost danger small" data-rm="' + esc(f.id) + '">entfernen</button>' : '') + '</div>';
      });
      h += '<div class="small muted">' + (I.saved ? 'Zuletzt gespeichert: ' + new Date(I.saved).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '') + '</div></div>';
      h += '<div class="btnrow col"><button class="btn primary" id="stNow">Jetzt abgleichen</button>';
      if (I.multi) h += '<button class="btn" id="stAddNew">Weitere Speicherdatei anlegen (z. B. in pCloud) …</button><button class="btn" id="stAddOpen">Weitere vorhandene Speicherdatei verbinden …</button>';
      else h += '<button class="btn" id="stOther">Andere Datei wählen …</button>';
      h += '<button class="btn ghost danger" id="stOff">' + (I.files.length > 1 ? 'Alle Verbindungen trennen' : 'Verbindung trennen') + '</button></div>';
    } else {
      h += '<div class="btnrow col"><button class="btn primary" id="stNew">Neue Speicherdatei anlegen (mit dem aktuellen Stand)</button><button class="btn" id="stOpen">Vorhandene Speicherdatei wählen (Stand wird geladen)</button></div>';
    }
    h += '<h3>So funktioniert es</h3><ul class="small"><li>Beim Öffnen der App wird die Datei gelesen. Hat sie sich geändert (anderes Gerät oder Excel), wird ihr Stand übernommen.</li>' +
      '<li>Änderungen werden gesammelt und 15 Sekunden nach der letzten Änderung gespeichert, außerdem sofort beim Verlassen der App. Oben zeigt ☁• an, dass noch etwas offen ist – antippen speichert sofort. (Häufiges Speichern führt in pCloud/OneDrive zu Konfliktkopien.)</li>' +
      '<li>Wurde auf beiden Seiten geändert, führt die App die Änderungen <b>stundenweise zusammen</b>. Nachgefragt wird nur, wenn dasselbe Feld derselben Stunde auf beiden Seiten unterschiedlich geändert wurde. (Stammt eine Datei noch von einer älteren App-Version, wählst du einmalig einen ganzen Stand.)</li>' +
      (kind === 'PC' ? '<li><b>Mehrere Dateien:</b> Ändert ein Gerät die eine Datei (z. B. das Handy die pCloud-Datei), übernimmt der PC diesen Stand beim nächsten Abgleich und schreibt ihn in alle anderen Dateien. Das passiert nur, solange die App am PC geöffnet ist – und beim Öffnen sowie beim Zurückkehren in das Fenster.</li>' +
        '<li>Am PC fragt der Browser beim Öffnen meist einmal je Datei nach Erlaubnis: oben auf „☁ laden“ tippen und „Bei jedem Besuch zulassen“ wählen.</li><li>Ist eine Datei gerade in Excel geöffnet, kann die App sie nicht speichern. Excel dann schließen.</li>'
        : '<li>Warte nach Änderungen auf einem anderen Gerät kurz, bis die Cloud die Datei abgeglichen hat. Beim Zurückkehren in die App wird neu abgeglichen.</li>') +
      '<li>Die Datei ist ein normales Backup: Du kannst sie am PC in Excel bearbeiten (vorher die App schließen).</li></ul>';
    openSheet(h, (b) => {
      b.querySelector('[data-close]').onclick = () => closeSheet();
      const run = async (fn) => { try { await fn(); } catch (e) { if (!/abort|abgebrochen/i.test(String(e && (e.name + e.message)))) toast('Fehler: ' + (e.message || e)); } openStorage(); };
      const name = 'Unterrichtsplaner_Speicherdatei.xlsx';
      const on = (id, fn) => { const x = $('#' + id, b); if (x) x.onclick = fn; };
      on('stNew', () => run(async () => { await SY().connect(true, name); toast('Speicherdatei angelegt'); }));
      on('stOpen', () => run(async () => {
        if (S.classes.length && !confirm('Der Stand aus der Datei ersetzt den Stand auf diesem Gerät. Fortfahren?')) return;
        await SY().connect(false); toast('Speicherdatei verbunden');
      }));
      on('stAddNew', () => run(async () => { await SY().connect(true, name); toast('Weitere Speicherdatei angelegt'); }));
      on('stAddOpen', () => run(async () => {
        const r = await SY().connect(false);
        toast(r === 'asked' ? 'Speicherdatei verbunden' : 'Speicherdatei verbunden – alle Dateien haben jetzt denselben Stand');
      }));
      on('stNow', () => run(() => SY().syncNow({ userGesture: true })));
      on('stOther', () => run(async () => { await SY().disconnect(); }));
      on('stOff', () => run(async () => { if (confirm('Verbindung trennen? Die Daten bleiben auf diesem Gerät und in den Dateien.')) await SY().disconnect(); }));
      b.querySelectorAll('[data-rm]').forEach((x) => {
        x.onclick = () => run(async () => { if (confirm('Diese Speicherdatei nicht mehr abgleichen? Die Datei selbst bleibt bestehen.')) await SY().remove(x.dataset.rm); });
      });
    });
  }

  // ---------- Import / Export ----------
  function pickFile() { const f = $('#file'); f.value = ''; f.click(); }
  async function onFile(ev) {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    try {
      busy(true);
      const buf = await file.arrayBuffer();
      const wb = new window.ExcelJS.Workbook();
      await wb.xlsx.load(buf);
      busy(false);
      const fmt = IO.detect(wb);
      if (fmt === 'legacy') {
        const sheets = IO.legacySheets(wb);
        if (!sheets.length) { toast('In der Datei wurden keine Klassenblätter mit Datum gefunden.'); return; }
        chooseSheets(wb, sheets);
      } else {
        confirmReplace(() => { const r = IO.importWorkbook(wb); applyImport(r.state, 'Backup eingelesen'); });
      }
    } catch (e) {
      busy(false);
      toast('Datei konnte nicht gelesen werden: ' + (e && e.message ? e.message : e));
    }
  }
  function confirmReplace(go) {
    if (!S.classes.length) { go(); return; }
    if (confirm('Die Daten auf dem Handy werden durch die Datei ersetzt. Fortfahren?\n(Mit „Rückgängig“ kannst du den alten Stand direkt danach wiederholen.)')) go();
  }
  function chooseSheets(wb, sheets) {
    const h = '<div class="sheethead"><div><b>Stoffverteilungsplan einlesen</b></div><button class="x" data-close>×</button></div>' +
      '<p class="small">Welche Blätter sollen als Klassen übernommen werden?</p>' +
      sheets.map((s) => '<label class="check"><input type="checkbox" value="' + esc(s.name) + '"' + (/arbeitszeit/i.test(s.name) ? '' : ' checked') + '> ' + esc(s.name) + ' <span class="muted">(' + s.lessons + ' Stunden)</span></label>').join('') +
      '<p class="small muted">Übernommen werden: LP-Abschnitt → Sequenz, Inhalt → Thema, Vorbereitung → To-Do, Material → Material, weitere Spalten (GW, SRL, Bemerkung) → Notizen. Farben: Rot = entfällt, Dunkelgrün = fertig, Hellgrün = in Arbeit, Orange = Prüfung, Gelb = markiert. Bitte nach dem Einlesen stichprobenartig prüfen.</p>' +
      '<div class="btnrow"><button class="btn primary" id="iGo">Einlesen</button></div>';
    openSheet(h, (b) => {
      b.querySelector('[data-close]').onclick = () => closeSheet();
      $('#iGo', b).onclick = () => {
        const pick = []; b.querySelectorAll('input:checked').forEach((x) => pick.push(x.value));
        if (!pick.length) { toast('Bitte mindestens ein Blatt wählen'); return; }
        closeSheet();
        confirmReplace(() => { const r = IO.importWorkbook(wb, { sheets: pick }); applyImport(r.state, pick.length + ' Klassen eingelesen'); });
      };
    });
  }
  function applyImport(ns, msg) {
    mutate(msg, () => { ns.lastExport = S.lastExport || null; S = ns; V.tab = 'week'; V.week = mondayOf(today()); });
  }
  async function exportExcel() {
    try {
      busy(true);
      const wb = IO.buildWorkbook(window.ExcelJS, S);
      const buf = await wb.xlsx.writeBuffer();
      busy(false);
      const name = 'Unterrichtsplaner_' + today() + '.xlsx';
      const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      if (window.AndroidBridge && window.AndroidBridge.saveFile) {
        window.AndroidBridge.saveFile(toBase64(buf), name, mime);
      } else {
        const blob = new Blob([buf], { type: mime });
        const file = (typeof File !== 'undefined') ? new File([blob], name, { type: mime }) : null;
        if (file && navigator.canShare && navigator.canShare({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
          try { await navigator.share({ files: [file], title: name }); } catch (e) { if (e && e.name === 'AbortError') return; download(blob, name); }
        } else download(blob, name);
      }
      S.lastExport = new Date().toISOString(); save();
    } catch (e) { busy(false); toast('Export fehlgeschlagen: ' + (e && e.message ? e.message : e)); }
  }
  window.uplanerSaved = function (ok, info) { toast(ok ? 'Gespeichert: ' + (info || '') : 'Nicht gespeichert' + (info ? ': ' + info : '')); };
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    toast('Datei gespeichert: ' + name);
  }
  function toBase64(buf) {
    const bytes = new Uint8Array(buf); let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function busy(on) { $('#busy').classList.toggle('show', !!on); }

  const VERSION = '1.11';
  // ---------- Start ----------
  document.addEventListener('DOMContentLoaded', () => {
    $('#menuBtn').onclick = openMenu;
    if (SY()) {
      SY().init({ getBytes: wbBytes, applyBytes: applyFileBytes, onStatus: syncStatus, askConflict: askConflict, merge: mergeFiles, setBase: setBase });
      $('#syncSt').onclick = () => { const I = SY().info(); if (I.status === 'ask' || I.status === 'err' || I.status === 'pending') SY().syncNow({ userGesture: true }); else openStorage(); };
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') SY().syncNow(); });
    }
    let lastGrid = useGrid();
    window.addEventListener('resize', () => { const g = useGrid(); if (g !== lastGrid) { lastGrid = g; if (V.tab !== 'sick' && !sheetOpen) render(); } });
    $('#file').onchange = onFile;
    $('#imgfile').onchange = onImage;
    $('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') closeSheet(); });
    render();
    if (V.tab !== 'sick') scrollToday();
    if (!window.AndroidBridge && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  });
})();
