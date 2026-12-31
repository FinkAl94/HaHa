/* Spielesammlung – Oberfläche */
(function (root) {
  'use strict';
  const Core = root.Core, Store = root.Store, Importer = root.Importer;
  const APP_VERSION = '0.4';
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const F = { q: '', fav: false, tpt: false, kats: [], n: null, jg: null, dauer: null, intens: '', ohneMat: false, mat: '' };
  try { Object.assign(F, JSON.parse(localStorage.getItem('spiele-filter') || '{}'), { q: '' }); } catch (e) { /* egal */ }
  const saveF = () => { try { const c = Object.assign({}, F); delete c.q; localStorage.setItem('spiele-filter', JSON.stringify(c)); } catch (e) { /* egal */ } };
  const st = () => Store.get();
  const isAndroid = () => !!(root.AndroidBridge && root.AndroidBridge.storagePick);

  // ---------- kleine Helfer ----------
  let toastT = null;
  // Meldung: was geklappt hat (msg), was als Nächstes passiert (sub), optional ein Knopf (action)
  function toast(msg, o) {
    o = typeof o === 'number' ? { ms: o } : (o || {});
    const t = $('#toast');
    t.innerHTML = (o.ok ? ic('check', 20) : '') + '<div class="tt"><div>' + esc(msg) + '</div>' + (o.sub ? '<small>' + esc(o.sub) + '</small>' : '') + '</div>' +
      (o.action ? '<button class="ta">' + esc(o.action.label) + '</button>' : '');
    if (o.action) $('.ta', t).onclick = () => { t.classList.add('hidden'); o.action.fn(); };
    t.classList.remove('hidden'); clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.add('hidden'), o.ms || (o.action ? 7000 : o.sub ? 4500 : 2600));
  }
  // Wie geht es nach dem Speichern weiter? (ehrlich nach Abgleich-Stand)
  function nextStep() {
    const s0 = Store.status().st;
    if (s0 === 'ok' || s0 === 'busy') return 'Wird gleich mit deinem Speicherort abgeglichen.';
    if (s0 === 'off') return 'Liegt in diesem Browser. Speicherort verbinden: Menü → Speicherort.';
    if (s0 === 'na') return 'Liegt auf diesem Gerät. Zum Übertragen: Menü → Sicherung speichern.';
    return 'Abgleich wartet – oben auf den Hinweis tippen.';
  }
  // neue oder geänderte Spiele in der Liste kurz hervorheben
  function flash(ids) {
    const els = ids.map((id) => $('.g[data-id="' + id + '"]')).filter(Boolean);
    els.forEach((el) => { el.classList.remove('new'); void el.offsetWidth; el.classList.add('new'); });
    if (els[0]) els[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
    return els.length;
  }
  // Warten mit echtem Fortschritt: o.step/o.steps (Schritt x von y), o.items (Liste mit Stand), o.frac (0…1, nur wenn bekannt)
  function busy(on, txt, o) {
    let b = $('.busy');
    if (!on) { if (b) b.remove(); return; }
    o = o || {};
    if (!b) { b = document.createElement('div'); b.className = 'busy'; b.innerHTML = '<div class="bbox"><div class="spin"></div><div class="bs"></div><div class="bt"></div><div class="bbar hidden"><i></i></div><div class="bp"></div><ul class="bl"></ul></div>'; document.body.appendChild(b); }
    $('.bs', b).textContent = o.step ? 'Schritt ' + o.step + ' von ' + o.steps + (o.stepName ? ': ' + o.stepName : '') : '';
    $('.bt', b).textContent = txt || 'Bitte warten …';
    const has = typeof o.frac === 'number';
    $('.bbar', b).classList.toggle('hidden', !has);
    if (has) { const pc = Math.max(0, Math.min(100, Math.floor(o.frac * 100))); $('.bbar i', b).style.width = pc + '%'; $('.bbar', b).setAttribute('aria-valuenow', pc); $('.bp', b).textContent = pc + ' % erledigt'; } else $('.bp', b).textContent = '';
    $('.bl', b).innerHTML = (o.items || []).map((it) => '<li class="' + it.st + '">' + (it.st === 'done' ? ic('check', 16) : it.st === 'now' ? '<span class="dot now"></span>' : '<span class="dot"></span>') + esc(it.name) + '</li>').join('');
  }
  function range(a, b, unit) {
    if (a === undefined) a = null; if (b === undefined) b = null;
    if (a === null && b === null) return '';
    if (a !== null && b !== null) return a === b ? a + (unit || '') : a + '–' + b + (unit || '');
    return a !== null ? 'ab ' + a + (unit || '') : 'bis ' + b + (unit || '');
  }
  const ICON = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    import: '<path d="M12 3v11m-4.5-4.5L12 14l4.5-4.5M4 16v4h16v-4"/>',
    file: '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4M9 13h6M9 17h6"/>',
    table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="7.5" r="1.4"/>',
    cloud: '<path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.2 9.6 4.2 4.2 0 0 0 7 18z"/>',
    save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>',
    restore: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5"/><path d="M3.5 3.5v5h5"/>',
    pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-8 8"/>',
    users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 4.8a3 3 0 0 1 0 6M18 14.6c1.9.7 3 2.6 3 5.4"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    box: '<path d="M3.5 7.5 12 3.5l8.5 4v9L12 20.5l-8.5-4z"/><path d="m3.5 7.5 8.5 4 8.5-4M12 11.5v9"/>',
    folder: '<path d="M3 6h6l2 2h10v11H3z"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>',
    alert: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.2v.1"/>',
    check: '<path d="m4.5 12.5 5 5 10-11"/>',
  };
  const ic = (n, sz) => '<svg class="ic" viewBox="0 0 24 24" width="' + (sz || 18) + '" height="' + (sz || 18) + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[n] + '</svg>';
  const STAR = (on, sz) => '<svg viewBox="0 0 24 24" width="' + (sz || 22) + '" height="' + (sz || 22) + '" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z" fill="' + (on ? '#f9a825' : 'none') + '" stroke="' + (on ? '#b26a00' : '#7b8a80') + '" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  function catDots(g) { const c = st().cats; return g.kats.filter((id) => c[id] && !c[id].del).map((id) => '<i style="background:' + c[id].color + '" title="' + esc(c[id].name) + '"></i>').join(''); }
  function download(bytes, name, mime, quiet) {
    if (isAndroid() && root.AndroidBridge.saveFile) {
      let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      root.AndroidBridge.saveFile(btoa(s), name, mime); return;
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: mime })); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    if (!quiet) toast('Datei gespeichert', { ok: true, sub: '„' + name + '“ liegt in deinem Download-Ordner.' });
  }
  root.spieleSaved = (ok, name) => toast(ok ? 'Datei gespeichert' : 'Nicht gespeichert', ok ? { ok: true, sub: '„' + name + '“ liegt jetzt im gewählten Ordner.' } : { sub: 'Du kannst es noch einmal versuchen.' });
  function pickFiles(opts) {
    return new Promise((res) => {
      const old = $('#fileIn'), inp = old.cloneNode(); old.replaceWith(inp);
      inp.accept = opts.accept || ''; inp.multiple = !!opts.multiple;
      if (opts.capture) inp.setAttribute('capture', 'environment'); else inp.removeAttribute('capture');
      inp.onchange = () => res(Array.from(inp.files || []));
      inp.click();
    });
  }
  // Bild verkleinern → JPEG
  async function toJpeg(blob) {
    const cv = await Importer.imageToCanvas(blob, 1600);
    const ctx = cv.getContext('2d');
    const bg = document.createElement('canvas'); bg.width = cv.width; bg.height = cv.height;
    const g = bg.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, bg.width, bg.height); g.drawImage(cv, 0, 0); void ctx;
    const out = await new Promise((r) => bg.toBlob(r, 'image/jpeg', 0.82));
    return { bytes: new Uint8Array(await out.arrayBuffer()), w: bg.width, h: bg.height };
  }
  const urls = new Map();
  async function imgUrl(id) {
    if (urls.has(id)) return urls.get(id);
    const b = await Store.loadImage(id); if (!b) return null;
    const u = URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })); urls.set(id, u); return u;
  }
  function viewer(src) {
    const v = document.createElement('div'); v.id = 'viewer';
    v.innerHTML = '<button class="x">×</button><img alt="">'; $('img', v).src = src;
    $('img', v).onclick = () => v.classList.toggle('big');
    $('.x', v).onclick = () => v.remove();
    document.body.appendChild(v);
  }

  // ---------- Blätter ----------
  const stack = [];
  function sheet(title, html, opts) {
    opts = opts || {};
    const s = document.createElement('div'); s.className = 'sheet';
    s.innerHTML = '<div class="sbody' + (opts.foot ? ' hasfoot' : '') + '"><div class="shead"><h2>' + title + '</h2>' + (opts.head || '') + '<button class="x" aria-label="Schließen">×</button></div><div class="sc">' + html + '</div>' +
      (opts.foot ? '<div class="sfoot">' + opts.foot + '</div>' : '') + '</div>';
    s.addEventListener('click', (e) => { if (e.target === s) close(); });
    $('.x', s).onclick = () => close();
    document.body.appendChild(s); document.body.classList.add('noscroll');
    stack.push({ el: s, onClose: opts.onClose });
    return s;
  }
  function close() {
    const t = stack.pop(); if (!t) return false;
    t.el.remove(); if (!stack.length) document.body.classList.remove('noscroll');
    if (t.onClose) t.onClose();
    return true;
  }
  function closeAll() { while (stack.length) close(); }
  root.spieleBack = () => { const v = $('#viewer'); if (v) { v.remove(); return true; } return close(); };
  function confirmBox(text, yes, cb) {
    const s = sheet('Bitte bestätigen', '<p>' + text + '</p><div class="btnrow"><button class="btn" data-a="no">Abbrechen</button><button class="btn danger" data-a="yes">' + esc(yes) + '</button></div>');
    $('[data-a=no]', s).onclick = () => close();
    $('[data-a=yes]', s).onclick = () => { close(); cb(); };
  }

  // ---------- Liste ----------
  function renderChips() {
    const n = Core.filterCount(F);
    let h = '<button class="qc' + (F.fav ? ' on' : '') + '" data-t="fav">' + (F.fav ? STAR(true, 16) : STAR(false, 16).replace('#7b8a80', '#ffffff')) + ' Favoriten</button>' +
      '<button class="qc' + (F.tpt ? ' on' : '') + '" data-t="tpt">TPT</button>' +
      '<button class="qc' + (n ? ' on' : '') + '" data-t="filter">Filter' + (n ? ' (' + n + ')' : ' …') + '</button>';
    Core.cats(st()).filter((c) => F.kats.indexOf(c.id) >= 0).forEach((c) => { h += '<button class="qc on" data-k="' + c.id + '" aria-label="' + esc(c.name) + ' – antippen zum Entfernen"><span class="cd" style="background:' + c.color + '"></span>' + esc(c.name) + ' ×</button>'; });
    h += '<button class="qc" data-t="kat">Kategorie …</button>';
    $('#qchips').innerHTML = h;
  }
  function render() {
    renderChips();
    const all = Core.games(st());
    const list = Core.sorted(all.filter((g) => Core.matches(g, F, st().cats)));
    const active = F.fav || F.tpt || F.kats.length || Core.filterCount(F) || F.q;
    $('#count').innerHTML = list.length + (active ? ' von ' + all.length : '') + ' Spiel' + (list.length === 1 && !active ? '' : 'e') +
      (active ? ' · <a href="#" id="resetF">Filter zurücksetzen</a>' : '');
    let h = '', L = null; const letters = [];
    list.forEach((g) => {
      const l = Core.letter(g.name);
      if (l !== L) { L = l; letters.push(l); h += '<div class="lh" id="L-' + l + '">' + l + '</div>'; }
      const meta = [];
      const sp = range(g.spMin, g.spMax); if (sp) meta.push(ic('users', 15) + sp);
      if (g.dauer !== null) meta.push(ic('clock', 15) + g.dauer + ' Min.');
      if (g.ohneMat) meta.push('ohne Material'); else if (g.material) meta.push(ic('box', 15) + esc(g.material.split('\n')[0].slice(0, 40)));
      const jg = range(g.jgVon, g.jgBis); if (jg) meta.push('Jgst. ' + jg);
      if (g.bilder.length) meta.push(ic('image', 15) + g.bilder.length);
      h += '<div class="g" data-id="' + g.id + '"><div class="b"><div class="n">' + esc(g.name) + '<span class="dots">' + catDots(g) + '</span></div>' +
        (g.kurz ? '<div class="k">' + esc(g.kurz) + '</div>' : '') + (meta.length ? '<div class="meta">' + meta.map((m) => '<span>' + m + '</span>').join('') + '</div>' : '') +
        '</div><div class="tog"><button class="tb' + (g.fav ? ' on' : '') + '" data-f="fav" aria-label="Favorit" aria-pressed="' + g.fav + '">' + STAR(g.fav) + '</button><button class="tb tpt' + (g.tpt ? ' on' : '') + '" data-f="tpt" aria-label="TPT (Time to Play)" aria-pressed="' + g.tpt + '">TPT</button></div></div>';
    });
    if (!all.length) h = '<div class="empty"><p class="et">Noch keine Spiele</p><p>Leg dein erstes Spiel an oder hol Spiele aus Dateien.</p>' +
      '<div class="ebtns"><button class="btn primary" data-e="new">Spiel anlegen</button><button class="btn" data-e="import">Dateien importieren</button>' +
      (Store.status().st === 'off' ? '<button class="btn link" data-e="loc">Spiele schon auf einem anderen Gerät? Speicherort verbinden</button>' : '') + '</div></div>';
    else if (!list.length) h = '<div class="empty">Kein Spiel passt zu Suche und Filter.</div>';
    $('#list').innerHTML = h; $('#list').classList.toggle('isempty', !list.length);
    $('#az').innerHTML = list.length > 15 && letters.length > 3 ? letters.map((l) => '<a href="#L-' + l + '">' + l + '</a>').join('') : '';
  }
  function toggleFlag(id, f) {
    const g = st().games[id]; if (!g) return;
    Core.putGame(st(), Object.assign({}, g, { [f]: !g[f] })); Store.commit(); render();
    return st().games[id][f];
  }

  // ---------- Detailansicht ----------
  function detail(id) {
    const g = st().games[id]; if (!g || g.del) return;
    const c = st().cats;
    const facts = [];
    const sp = range(g.spMin, g.spMax); if (sp) facts.push(['Spieler', sp]);
    const jg = range(g.jgVon, g.jgBis); if (jg) facts.push(['Jahrgangsstufe', jg]);
    if (g.dauer !== null) facts.push(['Dauer', g.dauer + ' Min.']);
    if (g.intens) facts.push(['Intensität', g.intens]);
    facts.push(['Material', g.ohneMat ? 'ohne Material' : (g.material || '–')]);
    const sec = (t, v) => v ? '<div class="dsec"><h3>' + t + '</h3><p>' + esc(v) + '</p></div>' : '';
    const kat = g.kats.filter((k) => c[k] && !c[k].del).map((k) => '<button class="kc" data-k="' + k + '" title="Alle Spiele dieser Kategorie zeigen"><i style="background:' + c[k].color + '"></i>' + esc(c[k].name) + '</button>').join('');
    const hic = (f, on) => f === 'fav' ? '<button class="hic' + (on ? ' on' : '') + '" data-f="fav" aria-label="Favorit" aria-pressed="' + on + '">' + STAR(on, 26) + '</button>'
      : '<button class="tb tpt' + (on ? ' on' : '') + '" data-f="tpt" aria-label="TPT (Time to Play)" aria-pressed="' + on + '">TPT</button>';
    const s = sheet(esc(g.name),
      (kat ? '<div class="chipset" style="margin-top:10px">' + kat + '</div>' : ''), { head: hic('fav', g.fav) + hic('tpt', g.tpt) });
    $('.sc', s).insertAdjacentHTML('beforeend',
      '<div class="facts">' + facts.map((f) => '<div class="fact"><b>' + f[0] + '</b>' + esc(f[1]) + '</div>').join('') + '</div>' +
      sec('Kurzbeschreibung', g.kurz) + sec('Ablauf / Regeln', g.ablauf) + sec('Varianten', g.varianten) + sec('Notizen', g.notizen) +
      (g.bilder.length ? '<div class="dsec"><button class="btn" id="showImgs">' + ic('image') + ' Skizzen / Bilder anzeigen (' + g.bilder.length + ')</button><div class="imgs" id="imgBox"></div></div>' : '') +
      '<div class="btnrow"><button class="btn" id="pdf">' + ic('file') + ' PDF-Auszug</button><button class="btn primary" id="edit">Bearbeiten</button></div>');
    bindHead();
    function bindHead() { $$('.shead [data-f]', s).forEach((b) => { b.onclick = () => { const on = toggleFlag(id, b.dataset.f); b.outerHTML = hic(b.dataset.f, on); bindHead(); }; }); }
    $('#pdf', s).onclick = () => pdfSheet([g], g.name);
    $$('.kc[data-k]', s).forEach((b) => { b.onclick = () => { F.kats = [b.dataset.k]; saveF(); closeAll(); render(); toast('Alle Spiele in „' + c[b.dataset.k].name + '“'); }; });
    $('#edit', s).onclick = () => { close(); edit(id); };
    const si = $('#showImgs', s);
    if (si) si.onclick = async () => {
      si.disabled = true; si.textContent = 'Bilder werden geladen …';
      const box = $('#imgBox', s); let missing = 0;
      for (const b of g.bilder) {
        const u = await imgUrl(b.id);
        if (!u) { missing++; continue; }
        const d = document.createElement('div'); d.className = 'im'; d.innerHTML = '<img alt="">'; $('img', d).src = u; $('img', d).onclick = () => viewer(u); box.appendChild(d);
      }
      si.remove();
      if (missing) box.insertAdjacentHTML('beforeend', '<div class="hint">' + missing + ' Bild(er) noch nicht verfügbar – Speicherdatei verbunden und Internet da?</div>');
    };
  }

  // ---------- PDF-Auszug ----------
  function fileSafe(n) { // nur sichere ASCII-Zeichen, Umlaute umschreiben
    return String(n).replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[–—]/g, '-').replace(/[^A-Za-z0-9 ._()+&,-]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Spiel';
  }
  function pdfSheet(games, title) {
    const nImg = games.reduce((s, g) => s + g.bilder.length, 0);
    const s = sheet('PDF-Auszug', '<p class="hint">' + (games.length === 1 ? 'Alles zu „' + esc(games[0].name) + '“ auf A4.' : games.length + ' Spiele, jedes beginnt auf einer neuen Seite (A4).') + '</p>' +
      (nImg ? '<label style="font-weight:400;color:var(--ink)"><input type="checkbox" id="p-img" checked>Skizzen / Bilder mitnehmen (' + nImg + ')</label>' : '<p class="hint">Keine Bilder vorhanden.</p>') +
      '', { foot: '<button class="btn" id="p-no">Abbrechen</button><button class="btn primary" id="p-ok">PDF erstellen</button>' });
    $('#p-no', s).onclick = () => close();
    $('#p-ok', s).onclick = async () => {
      const withImg = nImg && $('#p-img', s).checked;
      close(); busy(true, 'PDF wird erstellt …', games.length > 1 ? { frac: 0 } : {});
      try {
        const c = st().cats; let missing = 0;
        const items = [];
        for (const g of games) {
          if (games.length > 1) busy(true, 'Spiel ' + (items.length + 1) + ' von ' + games.length + ': ' + g.name, { frac: items.length / games.length });
          const images = [];
          if (withImg) for (const b of g.bilder) { const x = await Store.loadImage(b.id); if (x) images.push(x); else missing++; }
          items.push({ game: g, catNames: g.kats.filter((k) => c[k] && !c[k].del).map((k) => c[k].name), images: images });
        }
        const bytes = Pdf.build(items, { title: title });
        const fn = fileSafe(title) + '.pdf';
        download(bytes, fn, 'application/pdf', true);
        if (!isAndroid()) toast('PDF erstellt', { ok: true, sub: (games.length === 1 ? '1 Seite' : games.length + ' Spiele') + ' · „' + fn + '“ liegt in deinem Download-Ordner.' + (missing ? ' ' + missing + ' Bild(er) waren nicht verfügbar.' : '') });
        else if (missing) toast(missing + ' Bild(er) waren nicht verfügbar und fehlen im PDF.', 4000);
      } catch (e) { toast('PDF konnte nicht erstellt werden: ' + (e.message || e), 5000); } finally { busy(false); }
    };
  }

  // ---------- Bearbeiten / Neu ----------
  function catChips(sel) { return Core.cats(st()).map((c) => '<button type="button" class="kc' + (sel.indexOf(c.id) >= 0 ? ' sel' : '') + '" data-k="' + c.id + '"><i style="background:' + c.color + '"></i>' + esc(c.name) + '</button>').join('') + '<button type="button" class="kc" data-new="1">' + ic('plus', 16) + ' neue Kategorie</button>'; }
  function bindCatChips(box, sel) {
    box.onclick = (e) => {
      const b = e.target.closest('.kc'); if (!b) return;
      if (b.dataset.new) {
        const name = prompt('Name der neuen Kategorie:'); if (!name || !name.trim()) return;
        const c = newCat(name.trim()); sel.push(c.id); box.innerHTML = catChips(sel); return;
      }
      const k = b.dataset.k, i = sel.indexOf(k);
      if (i >= 0) sel.splice(i, 1); else sel.push(k);
      b.classList.toggle('sel', i < 0);
    };
  }
  function newCat(name) {
    const ex = Core.cats(st()).find((c) => Core.fold(c.name) === Core.fold(name)); if (ex) return ex;
    const used = Core.cats(st()).map((c) => c.color);
    const color = Core.COLORS.find((x) => used.indexOf(x) < 0) || Core.COLORS[Core.cats(st()).length % Core.COLORS.length];
    const o = Core.cats(st()).reduce((m, c) => Math.max(m, c.o), -1) + 1;
    const c = Core.putCat(st(), { id: Core.uid('k'), name: name, color: color, o: o }); Store.commit(); return c;
  }
  function edit(id, preset) {
    const old = id ? st().games[id] : null;
    const g = Object.assign({ name: '', kurz: '', ablauf: '', varianten: '', material: '', ohneMat: false, spMin: null, spMax: null, jgVon: null, jgBis: null, dauer: null, intens: '', kats: [], fav: false, tpt: false, notizen: '', bilder: [] }, old || {}, preset || {});
    const sel = g.kats.slice(), bilder = g.bilder.slice(), fresh = {};
    let intens = g.intens;
    const v = (x) => x === null || x === undefined ? '' : esc(x);
    const s = sheet(old ? 'Spiel bearbeiten' : 'Neues Spiel',
      '<label for="e-name">Name *</label><input id="e-name" value="' + v(g.name) + '" aria-describedby="e-name-err"><div class="ferr hidden" id="e-name-err">Bitte gib dem Spiel einen Namen.</div>' +
      '<div class="dtogs"><button type="button" class="dtog f' + (g.fav ? ' on' : '') + '" data-f="fav">' + STAR(g.fav, 18) + ' Favorit</button><button type="button" class="dtog t' + (g.tpt ? ' on' : '') + '" data-f="tpt">TPT</button></div>' +
      '<label>Kurzbeschreibung</label><textarea id="e-kurz" rows="2">' + v(g.kurz) + '</textarea>' +
      '<label>Ablauf / Regeln</label><textarea id="e-ablauf" rows="7">' + v(g.ablauf) + '</textarea>' +
      '<label>Varianten</label><textarea id="e-varianten" rows="3">' + v(g.varianten) + '</textarea>' +
      '<label>Material</label><input id="e-material" value="' + v(g.material) + '"' + (g.ohneMat ? ' disabled' : '') + '>' +
      '<label style="font-weight:400;color:var(--ink)"><input type="checkbox" id="e-ohne"' + (g.ohneMat ? ' checked' : '') + '>ohne Material</label>' +
      '<div class="two"><div><label>Spieler</label><div class="range"><input id="e-spMin" type="number" inputmode="numeric" min="1" placeholder="von" value="' + v(g.spMin) + '"><span>–</span><input id="e-spMax" type="number" inputmode="numeric" min="1" placeholder="bis" value="' + v(g.spMax) + '"></div></div>' +
      '<div><label>Jahrgangsstufe</label><div class="range"><input id="e-jgVon" type="number" inputmode="numeric" min="1" max="13" placeholder="von" value="' + v(g.jgVon) + '"><span>–</span><input id="e-jgBis" type="number" inputmode="numeric" min="1" max="13" placeholder="bis" value="' + v(g.jgBis) + '"></div></div></div>' +
      '<div class="two"><div><label>Dauer (Min.)</label><input id="e-dauer" type="number" inputmode="numeric" min="1" value="' + v(g.dauer) + '"></div>' +
      '<div><label>Intensität</label><div class="seg" id="e-int">' + ['', 'niedrig', 'mittel', 'hoch'].map((x) => '<button type="button" data-v="' + x + '"' + (x === intens ? ' class="sel"' : '') + '>' + (x || '–') + '</button>').join('') + '</div></div></div>' +
      '<label>Kategorien</label><div class="chipset" id="e-kats">' + catChips(sel) + '</div>' +
      '<label>Notizen</label><textarea id="e-notizen" rows="3" placeholder="z. B. Sicherheitshinweise, was gut lief …">' + v(g.notizen) + '</textarea>' +
      '<label>Skizzen / Bilder</label><div class="imgs" id="e-imgs"></div>' +
      '<div class="btnrow"><button type="button" class="btn" id="e-cam">' + ic('camera') + ' Foto aufnehmen</button><button type="button" class="btn" id="e-pick">' + ic('image') + ' Bild wählen</button></div>' +
      (old ? '<div class="btnrow"><button class="btn danger" id="e-del">Spiel löschen</button></div>' : ''),
      { foot: '<button class="btn" id="e-cancel">Abbrechen</button><button class="btn primary" id="e-save">Speichern</button>' });
    const flags = { fav: g.fav, tpt: g.tpt };
    $$('.dtog', s).forEach((b) => { b.onclick = () => { const f = b.dataset.f; flags[f] = !flags[f]; b.classList.toggle('on', flags[f]); b.setAttribute('aria-pressed', flags[f]); if (f === 'fav') b.innerHTML = STAR(flags.fav, 18) + ' Favorit'; }; });
    $('#e-ohne', s).onchange = (e) => { $('#e-material', s).disabled = e.target.checked; };
    $('#e-int', s).onclick = (e) => { const b = e.target.closest('button'); if (!b) return; intens = b.dataset.v; $$('#e-int button', s).forEach((x) => x.classList.toggle('sel', x === b)); };
    bindCatChips($('#e-kats', s), sel);
    const box = $('#e-imgs', s);
    function drawImgs() {
      box.innerHTML = bilder.length ? '' : '<div class="hint">Noch keine Bilder.</div>';
      bilder.forEach((b, i) => {
        const d = document.createElement('div'); d.className = 'im'; d.textContent = 'lädt …';
        box.appendChild(d);
        const show = (u) => { d.innerHTML = '<img alt=""><button type="button" class="del" aria-label="Entfernen">×</button>'; $('img', d).src = u; $('img', d).onclick = () => viewer(u); $('.del', d).onclick = () => { bilder.splice(i, 1); drawImgs(); }; };
        if (fresh[b.id]) show(fresh[b.id].url);
        else imgUrl(b.id).then((u) => u ? show(u) : (d.innerHTML = 'nicht verfügbar<button type="button" class="del">×</button>', $('.del', d).onclick = () => { bilder.splice(i, 1); drawImgs(); }));
      });
    }
    drawImgs();
    const addImgs = async (files) => {
      for (const f of files) {
        try {
          busy(true, 'Bild wird verkleinert …');
          const j = await toJpeg(f), iid = Core.uid('b');
          fresh[iid] = { bytes: j.bytes, url: URL.createObjectURL(new Blob([j.bytes], { type: 'image/jpeg' })) };
          bilder.push({ id: iid, w: j.w, h: j.h });
        } catch (e) { toast('Bild konnte nicht gelesen werden.'); } finally { busy(false); }
      }
      drawImgs();
    };
    $('#e-cam', s).onclick = async () => addImgs(await pickFiles({ accept: 'image/*', capture: true }));
    $('#e-pick', s).onclick = async () => addImgs(await pickFiles({ accept: 'image/*', multiple: true }));
    $('#e-cancel', s).onclick = () => close();
    if (old) $('#e-del', s).onclick = () => confirmBox('„' + esc(old.name) + '“ wirklich löschen?', 'Löschen', async () => {
      const keep = Object.assign({}, old), imgs = [];
      for (const b of old.bilder) { const x = await Store.loadImage(b.id); if (x) imgs.push([b.id, x]); }
      Core.delGame(st(), id); Store.commit(); close(); render();
      toast('„' + old.name + '“ gelöscht', { sub: 'Aus Versehen? Du kannst es zurückholen.', action: { label: 'Rückgängig', fn: async () => {
        for (const [iid, x] of imgs) await Store.addImage(iid, x);
        delete keep.del; Core.putGame(st(), keep); await Store.commit(); render(); flash([id]);
        toast('„' + keep.name + '“ ist wieder da', { ok: true });
      } } });
    });
    $('#e-save', s).onclick = async () => {
      const name = $('#e-name', s).value.trim();
      if (!name) {
        const ni = $('#e-name', s); ni.setAttribute('aria-invalid', 'true'); $('#e-name-err', s).classList.remove('hidden');
        ni.scrollIntoView({ block: 'center' }); ni.focus(); return;
      }
      const nv = (k) => { const x = $('#e-' + k, s).value; return x === '' ? null : Number(x); };
      const ng = {
        id: id || Core.uid('s'), name: name, kurz: $('#e-kurz', s).value, ablauf: $('#e-ablauf', s).value, varianten: $('#e-varianten', s).value,
        material: $('#e-ohne', s).checked ? '' : $('#e-material', s).value, ohneMat: $('#e-ohne', s).checked,
        spMin: nv('spMin'), spMax: nv('spMax'), jgVon: nv('jgVon'), jgBis: nv('jgBis'), dauer: nv('dauer'), intens: intens,
        kats: sel, fav: flags.fav, tpt: flags.tpt, notizen: $('#e-notizen', s).value, bilder: bilder,
      };
      if (ng.spMin !== null && ng.spMax !== null && ng.spMin > ng.spMax) { const t = ng.spMin; ng.spMin = ng.spMax; ng.spMax = t; }
      if (ng.jgVon !== null && ng.jgBis !== null && ng.jgVon > ng.jgBis) { const t = ng.jgVon; ng.jgVon = ng.jgBis; ng.jgBis = t; }
      for (const b of bilder) if (fresh[b.id]) { await Store.addImage(b.id, fresh[b.id].bytes); urls.set(b.id, fresh[b.id].url); }
      Core.putGame(st(), ng); await Store.commit(); close(); render();
      const seen = flash([ng.id]);
      toast('„' + name + '“ ' + (old ? 'gespeichert' : 'angelegt'), { ok: true, sub: (seen ? '' : 'Durch Suche oder Filter gerade ausgeblendet. ') + nextStep(), action: { label: 'Öffnen', fn: () => detail(ng.id) } });
    };
    $('#e-name', s).addEventListener('input', (e) => { if (e.target.value.trim()) { e.target.removeAttribute('aria-invalid'); $('#e-name-err', s).classList.add('hidden'); } });
    if (!old) $('#e-name', s).focus();
  }

  // ---------- Filter ----------
  function filterSheet() {
    const s = sheet('Filter',
      '<label>Gruppengröße (Anzahl Kinder)</label><input id="f-n" type="number" inputmode="numeric" min="1" placeholder="z. B. 27" value="' + (F.n || '') + '">' +
      '<div class="two"><div><label>Jahrgangsstufe</label><select id="f-jg"><option value="">alle</option>' + [5, 6, 7, 8, 9, 10, 11, 12, 13].map((j) => '<option' + (F.jg === j ? ' selected' : '') + '>' + j + '</option>').join('') + '</select></div>' +
      '<div><label>Dauer höchstens (Min.)</label><input id="f-dauer" type="number" inputmode="numeric" min="1" value="' + (F.dauer || '') + '"></div></div>' +
      '<label>Intensität</label><div class="seg" id="f-int">' + ['', 'niedrig', 'mittel', 'hoch'].map((x) => '<button data-v="' + x + '"' + (x === F.intens ? ' class="sel"' : '') + '>' + (x || 'egal') + '</button>').join('') + '</div>' +
      '<label>Material</label><label style="font-weight:400;color:var(--ink);margin-top:0"><input type="checkbox" id="f-ohne"' + (F.ohneMat ? ' checked' : '') + '>nur Spiele ohne Material</label>' +
      '<input id="f-mat" placeholder="Material enthält … (z. B. Ball, Matte)" value="' + esc(F.mat || '') + '"' + (F.ohneMat ? ' disabled' : '') + '>' +
      '<label>Kategorien</label><div class="chipset" id="f-kats">' + Core.cats(st()).map((c) => '<button class="kc' + (F.kats.indexOf(c.id) >= 0 ? ' sel' : '') + '" data-k="' + c.id + '"><i style="background:' + c.color + '"></i>' + esc(c.name) + '</button>').join('') + '</div>' +
      '<p class="hint">Mehrere Kategorien: Es werden Spiele gezeigt, die in mindestens einer davon sind.</p>',
      { foot: '<button class="btn" id="f-reset">Zurücksetzen</button><button class="btn primary" id="f-ok">Anzeigen</button>' });
    let intens = F.intens; const kats = F.kats.slice();
    $('#f-int', s).onclick = (e) => { const b = e.target.closest('button'); if (!b) return; intens = b.dataset.v; $$('#f-int button', s).forEach((x) => x.classList.toggle('sel', x === b)); };
    $('#f-ohne', s).onchange = (e) => { $('#f-mat', s).disabled = e.target.checked; };
    $('#f-kats', s).onclick = (e) => { const b = e.target.closest('.kc'); if (!b) return; const i = kats.indexOf(b.dataset.k); if (i >= 0) kats.splice(i, 1); else kats.push(b.dataset.k); b.classList.toggle('sel', i < 0); };
    $('#f-reset', s).onclick = () => { Object.assign(F, { kats: [], n: null, jg: null, dauer: null, intens: '', ohneMat: false, mat: '' }); saveF(); close(); render(); };
    $('#f-ok', s).onclick = () => {
      const n = (x) => x === '' ? null : Math.max(1, Math.round(+x)) || null;
      Object.assign(F, { n: n($('#f-n', s).value), jg: n($('#f-jg', s).value), dauer: n($('#f-dauer', s).value), intens: intens, ohneMat: $('#f-ohne', s).checked, mat: $('#f-ohne', s).checked ? '' : $('#f-mat', s).value.trim(), kats: kats });
      saveF(); close(); render();
    };
  }

  // ---------- Kategorie-Schnellauswahl (Kopfzeile) ----------
  function katPick() {
    const s = sheet('Nach Kategorie zeigen', '<div class="chipset" id="kp">' + Core.cats(st()).map((c) => '<button class="kc' + (F.kats.indexOf(c.id) >= 0 ? ' sel' : '') + '" data-k="' + c.id + '"><i style="background:' + c.color + '"></i>' + esc(c.name) + '</button>').join('') + '</div>' +
      '<p class="hint">Mehrere Kategorien: Es werden Spiele gezeigt, die in mindestens einer davon sind. Kategorien bearbeitest du im Menü unter „Kategorien verwalten“.</p>',
      { foot: '<button class="btn primary" id="kp-ok">Fertig</button>' });
    $('#kp', s).onclick = (e) => { const b = e.target.closest('.kc'); if (!b) return; const i = F.kats.indexOf(b.dataset.k); if (i >= 0) F.kats.splice(i, 1); else F.kats.push(b.dataset.k); b.classList.toggle('sel', i < 0); saveF(); render(); };
    $('#kp-ok', s).onclick = () => close();
  }

  // ---------- Kategorien verwalten ----------
  function katSheet() {
    const s = sheet('Kategorien', '<p class="hint">Name antippen zum Umbenennen, Farbpunkt für die Farbe, ⋯ für Reihenfolge und Löschen.</p><div id="kl"></div>', { onClose: render, foot: '<button class="btn primary" id="k-add">' + ic('plus') + ' Kategorie hinzufügen</button>' });
    const draw = () => {
      const list = Core.cats(st()), gs = Core.games(st());
      $('#kl', s).innerHTML = list.map((c, i) => '<div class="katrow" data-id="' + c.id + '"><button class="sw" style="background:' + c.color + '" data-a="color" aria-label="Farbe"></button>' +
        '<input type="text" value="' + esc(c.name) + '"><span class="cnt">' + gs.filter((g) => g.kats.indexOf(c.id) >= 0).length + '</span>' +
        '<button class="btn small more" data-a="more" aria-label="Weitere Aktionen">⋯</button></div>' +
        '<div class="katmore hidden" data-m="' + c.id + '"><button class="btn small" data-a="up"' + (i ? '' : ' disabled') + '>↑ nach oben</button><button class="btn small danger" data-a="del">Löschen</button><span class="hint">Die Spiele bleiben erhalten.</span></div>' +
        '<div class="palette hidden" data-p="' + c.id + '"></div>').join('');
    };
    draw();
    $('#kl', s).addEventListener('change', (e) => {
      const r = e.target.closest('.katrow'); if (!r || e.target.type !== 'text') return;
      const c = st().cats[r.dataset.id], nm = e.target.value.trim();
      if (nm && nm !== c.name) { Core.putCat(st(), Object.assign({}, c, { name: nm })); Store.commit(); }
    });
    $('#kl', s).addEventListener('click', (e) => {
      const pb = e.target.closest('.palette button');
      if (pb) { const id = pb.parentNode.dataset.p; Core.putCat(st(), Object.assign({}, st().cats[id], { color: pb.dataset.c })); Store.commit(); draw(); return; }
      const b = e.target.closest('button'); if (!b) return;
      const r = b.closest('.katrow') || b.closest('.katmore'); if (!r) return;
      const id = r.dataset.id || r.dataset.m, c = st().cats[id];
      if (b.dataset.a === 'more') { $('[data-m="' + id + '"]', s).classList.toggle('hidden'); return; }
      if (b.dataset.a === 'color') { const p = $('[data-p="' + id + '"]', s); p.innerHTML = Core.COLORS.map((x) => '<button style="background:' + x + '" data-c="' + x + '"></button>').join(''); p.classList.toggle('hidden'); }
      if (b.dataset.a === 'del') confirmBox('Kategorie „' + esc(c.name) + '“ löschen? Die Spiele bleiben erhalten.', 'Löschen', () => { Core.delCat(st(), id); F.kats = F.kats.filter((k) => k !== id); saveF(); Store.commit(); draw(); });
      if (b.dataset.a === 'up') {
        const list = Core.cats(st()), i = list.findIndex((x) => x.id === id);
        if (i > 0) { list.forEach((x, k) => { const o = k === i ? i - 1 : k === i - 1 ? i : k; if (x.o !== o) Core.putCat(st(), Object.assign({}, x, { o: o })); }); Store.commit(); draw(); }
      }
    });
    $('#k-add', s).onclick = () => { const nm = prompt('Name der neuen Kategorie:'); if (nm && nm.trim()) { newCat(nm.trim()); draw(); } };
  }

  // ---------- Speicherorte ----------
  function locSheet() {
    const k = Store.Locs.kind();
    let html = '';
    if (k === 'android') {
      const dn = Store.Locs.androidName('data'), im = Store.Locs.androidName('img');
      html = '<p class="hint">Lege beide Dateien in denselben Ordner auf Google Drive. Am PC wählst du später einfach diesen Ordner.</p>' +
        '<div class="loc"><div><b>Datendatei</b><br><span class="hint">' + (dn ? '✓ ' + esc(dn) : 'nicht verbunden') + '</span></div></div>' +
        '<div class="btnrow"><button class="btn" data-a="pick-data">Vorhandene wählen</button><button class="btn" data-a="new-data">Neu anlegen</button></div>' +
        '<div class="loc"><div><b>Bilddatei</b><br><span class="hint">' + (im ? '✓ ' + esc(im) : 'nicht verbunden') + '</span></div></div>' +
        '<div class="btnrow"><button class="btn" data-a="pick-img">Vorhandene wählen</button><button class="btn" data-a="new-img">Neu anlegen</button></div>' +
        (dn || im ? '<div class="btnrow"><button class="btn danger" data-a="forget">Verbindung trennen</button></div>' : '') +
        '<div class="box">Dateinamen: <b>' + Core.DATA_FILE + '</b> und <b>' + Core.IMG_FILE + '</b>. „Neu anlegen“ nur beim allerersten Gerät, danach immer „Vorhandene wählen“.</div>';
    } else if (k === 'pc') {
      const locs = Store.Locs.pc;
      html = '<p class="hint">Wähle einen <b>Ordner</b>, z. B. in Google Drive für den PC oder OneDrive. Die App legt dort ' + Core.DATA_FILE + ' und ' + Core.IMG_FILE + ' an oder liest sie ein. Mehrere Ordner werden gegenseitig ergänzt.</p>' +
        (locs.length ? locs.map((l) => '<div class="loc"><div>' + ic('folder') + ' <b>' + esc(l.h.name) + '</b></div><button class="btn small danger" data-rm="' + l.id + '">Trennen</button></div>').join('') : '<div class="box warn">Noch kein Ordner verbunden. Die Spiele liegen bisher nur in diesem Browser.</div>') +
        '<div class="btnrow"><button class="btn primary" data-a="add">' + ic('folder') + ' Ordner hinzufügen</button></div>';
    } else {
      html = '<div class="box warn">Dieser Browser kann keine Dateien dauerhaft verbinden. Bitte am PC Edge oder Chrome verwenden. Hier geht nur Sicherung speichern/einlesen über das Menü.</div>';
    }
    const st0 = Store.status();
    const stand = { off: 'noch nicht abgeglichen', na: 'Spiele liegen nur auf diesem Gerät', busy: 'Abgleich läuft …', ask: 'Zugriff nötig für ' + st0.txt, err: 'Problem: ' + st0.txt, ok: (st0.txt || '').replace(/^abgeglichen/, 'zuletzt abgeglichen um') }[st0.st] || st0.txt;
    html += '<p class="hint">Stand: ' + esc(stand) + '</p><div class="btnrow"><button class="btn" data-a="sync">Jetzt abgleichen</button></div>';
    const s = sheet('Speicherort (Abgleich)', html);
    s.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const a = b.dataset.a;
      try {
        if (a === 'add') { await Store.Locs.addFolder(); close(); await Store.sync({ ask: true }); locSheet(); }
        else if (b.dataset.rm) { await Store.Locs.remove(b.dataset.rm); close(); locSheet(); Store.sync(); }
        else if (a && /^(pick|new)-(data|img)$/.test(a)) {
          const [m, slot] = a.split('-');
          await Store.Locs.androidPick(slot, m === 'new'); close(); await Store.sync(); locSheet();
        } else if (a === 'forget') { confirmBox('Verbindung zu beiden Dateien trennen? Die Spiele bleiben auf dem Handy.', 'Trennen', () => { Store.Locs.androidForget('data'); Store.Locs.androidForget('img'); closeAll(); Store.sync(); }); }
        else if (a === 'sync') {
          await Store.sync({ ask: true }); const r = Store.status();
          if (r.st === 'ok') toast('Abgleich fertig', { ok: true, sub: 'Alle verbundenen Speicherorte haben jetzt denselben Stand (' + r.txt.replace('abgeglichen ', '') + ' Uhr).' });
          else toast(r.st === 'off' || r.st === 'na' ? 'Noch kein Speicherort verbunden' : r.txt, { sub: r.st === 'off' ? 'Tippe auf „Ordner hinzufügen“.' : '' });
        }
      } catch (err) { if (!/abort|abgebrochen/i.test(String(err && (err.name + err.message)))) toast(String(err.message || err)); }
    });
  }

  // ---------- Menü ----------
  function menu() {
    const s = sheet('Menü', '<div class="menu">' +
      '<h3 class="mh">Spiele</h3>' +
      '<button class="btn" data-a="new">' + ic('plus') + 'Neues Spiel</button>' +
      '<button class="btn" data-a="import">' + ic('import') + 'Dateien importieren<small>PDF, Word, PowerPoint, Text, Foto, Excel</small></button>' +
      '<h3 class="mh">Ausgeben</h3>' +
      '<button class="btn" data-a="pdflist">' + ic('file') + 'Angezeigte Spiele als PDF<small>je Spiel eine Seite</small></button>' +
      '<button class="btn" data-a="xlsx">' + ic('table') + 'Als Excel exportieren</button>' +
      '<h3 class="mh">Einstellungen</h3>' +
      '<button class="btn" data-a="kat">' + ic('tag') + 'Kategorien verwalten</button>' +
      '<button class="btn" data-a="loc">' + ic('cloud') + 'Speicherort<small>Google Drive / OneDrive</small></button>' +
      '<h3 class="mh">Sicherung und Vorlagen</h3>' +
      '<button class="btn" data-a="backup">' + ic('save') + 'Sicherung speichern<small>JSON + Bilder-ZIP</small></button>' +
      '<button class="btn" data-a="restore">' + ic('restore') + 'Sicherung einlesen<small>JSON oder Bilder-ZIP</small></button>' +
      '<button class="btn" data-a="tpl">' + ic('table') + 'Excel-Vorlage für den Import</button>' +
      '</div><p class="hint">Spielesammlung ' + APP_VERSION + ' · ' + Core.games(st()).length + ' Spiele · ' + Core.cats(st()).length + ' Kategorien</p>');
    s.addEventListener('click', async (e) => {
      const b = e.target.closest('button[data-a]'); if (!b) return;
      const a = b.dataset.a; close();
      const d = new Date(), ds = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      if (a === 'new') edit(null);
      if (a === 'import') importFlow();
      if (a === 'kat') katSheet();
      if (a === 'pdflist') {
        const list = Core.sorted(Core.games(st()).filter((g) => Core.matches(g, F, st().cats)));
        if (!list.length) toast('Keine Spiele angezeigt.'); else pdfSheet(list, 'Spielesammlung_' + ds);
      }
      if (a === 'loc') locSheet();
      if (a === 'xlsx') download(Importer.xlsxExport(st()), 'Spielesammlung_' + ds + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      if (a === 'tpl') download(Importer.xlsxTemplate(), 'Spielesammlung_Importvorlage.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      if (a === 'backup') {
        const hasImg = Core.imageIds(st()).size;
        download(new TextEncoder().encode(Core.serialize(st())), 'Spielesammlung_Sicherung_' + ds + '.json', 'application/json', true);
        if (hasImg) {
          busy(true, 'Bilder werden gesammelt …');
          try { const z = await Store.exportImagesZip(); setTimeout(() => download(z, 'Spielesammlung-Bilder_Sicherung_' + ds + '.zip', 'application/zip', true), isAndroid() ? 2500 : 600); } finally { busy(false); }
        }
        if (!isAndroid()) toast('Sicherung gespeichert', { ok: true, sub: Core.games(st()).length + ' Spiele' + (hasImg ? ' und ' + hasImg + ' Bild' + (hasImg === 1 ? '' : 'er') + ' in 2 Dateien' : ' in 1 Datei') + ' im Download-Ordner. Einlesen: Menü → Sicherung einlesen.' });
      }
      if (a === 'restore') {
        const fs = await pickFiles({ accept: '.json,.zip,application/json,application/zip', multiple: true });
        let nImg = 0, nNew = 0, json = false, fail = '';
        for (const f of fs) {
          try {
            if (/\.zip$/i.test(f.name)) nImg += await Store.importImagesZip(new Uint8Array(await f.arrayBuffer()));
            else { nNew += await mergeJson(await f.text(), true); json = true; }
          } catch (err) { fail = f.name + ': ' + (err.message || String(err)); }
        }
        if (fail) toast('Nicht alles eingelesen', { sub: fail, ms: 6000 });
        else if (fs.length) toast('Sicherung eingelesen', { ok: true, sub: [json ? (nNew === 1 ? '1 neues Spiel' : nNew + ' neue Spiele') + ', Änderungen übernommen' : '', nImg ? (nImg === 1 ? '1 Bild' : nImg + ' Bilder') : ''].filter(Boolean).join(' · ') + '. ' + nextStep() });
      }
    });
  }
  async function mergeJson(text, quiet) {
    const other = Core.parse(text);
    const m = Core.merge(st(), other);
    const before = Core.games(st()).length;
    await Store.replaceWith({ games: m.games, cats: m.cats });
    const n = Core.games(st()).length - before;
    render(); if (!quiet) toast('Eingelesen', { ok: true, sub: (n === 1 ? '1 neues Spiel' : n + ' neue Spiele') + ', Änderungen übernommen. ' + nextStep() });
    return n;
  }

  // ---------- Import ----------
  async function importFlow() {
    const files = await pickFiles({ accept: '.pdf,.docx,.pptx,.txt,.md,.xlsx,.json,image/*', multiple: true });
    if (files.length) importFiles(files);
  }
  async function importFiles(files) {
    if (!files.length) return;
    const cands = [], N = files.length;
    const show = (k, t, frac) => busy(true, (N > 1 ? 'Datei ' + (k + 1) + ' von ' + N + ': ' : '') + files[k].name + (t ? ' – ' + t : ''),
      { step: 2, steps: 3, stepName: 'Dateien lesen', frac: (k + (frac || 0)) / N, items: N > 1 ? files.map((x, j) => ({ name: x.name, st: j < k ? 'done' : j === k ? 'now' : 'todo' })) : [] });
    for (let k = 0; k < N; k++) {
      const f = files[k];
      try {
        show(k, 'wird gelesen …', 0);
        const r = await Importer.readFile(f, (t, fr) => show(k, t, fr));
        if (r.json) { busy(false); await mergeJson(r.json); continue; }
        if (r.games) {
          r.games.forEach((g) => {
            const kats = (g.katNames || []).map((nm) => (Core.cats(st()).find((c) => Core.fold(c.name) === Core.fold(nm)) || { newName: nm }));
            cands.push({ name: g.name, game: g, lines: [g.ablauf || ''], imgs: [], katRefs: kats, file: f.name, xlsx: true });
          });
          continue;
        }
        const parts = Importer.split(r.paras);
        parts.forEach((c) => { c.file = f.name; });
        if (r.sourceImage && parts.length) parts[0].imgs.push({ blob: r.sourceImage, src: true });
        cands.push.apply(cands, parts);
      } catch (e) { toast(f.name + ': ' + (e.message || e), 5000); }
    }
    busy(false);
    if (cands.length) preview(cands);
    else toast('Keine Spiele erkannt', { sub: 'In den Dateien wurde kein Spieltext gefunden. Du kannst ein Spiel auch von Hand anlegen.' });
  }
  function preview(cands) {
    const existing = new Set(Core.games(st()).map((g) => Core.fold(g.name)));
    cands.forEach((c) => {
      c.byId = !!(c.game.id && st().games[c.game.id] && !st().games[c.game.id].del);
      c.dup = c.byId || existing.has(Core.fold(c.name)); c.on = c.byId || !c.dup;
      c.sug = c.xlsx ? [] : Importer.suggestCats(c.game, st().cats); c.sugAll = c.sug.slice();
      c.imgs.forEach((im) => { im.on = !im.src; im.url = URL.createObjectURL(im.blob || new Blob([im.bytes], { type: im.mime })); });
    });
    const all = [];
    const s = sheet('Import prüfen',
      '<div class="steps"><span class="done">' + ic('check', 14) + ' Dateien gewählt</span><span class="done">' + ic('check', 14) + ' gelesen</span><span class="now">3 Prüfen und übernehmen</span></div>' +
      '<div class="box sum" id="i-sum"></div>' +
      '<p class="hint">Namen kannst du hier ändern, alles andere später über „Bearbeiten“. Falsch getrennte Teile mit „↑ verbinden“ zusammenfügen.</p>' +
      '<details class="dsec"><summary class="hint">Allen übernommenen Spielen eine Kategorie zuordnen (optional)</summary><div class="chipset" id="i-kats"></div></details>' +
      '<div id="i-list"></div><div class="btnrow"><button class="btn" id="i-one">Alles als ein Spiel</button></div>',
      { foot: '<button class="btn" id="i-cancel">Abbrechen</button><button class="btn primary" id="i-ok"></button>' });
    const ik = $('#i-kats', s); ik.innerHTML = catChips(all); bindCatChips(ik, all);
    const draw = () => {
      $('#i-list', s).innerHTML = cands.map((c, i) => {
        const g = c.game, found = [];
        if (g.material) found.push('Material: ' + esc(g.material.slice(0, 50))); if (g.ohneMat) found.push('ohne Material');
        const sp = range(g.spMin, g.spMax); if (sp) found.push('Spieler: ' + sp);
        const jg = range(g.jgVon, g.jgBis); if (jg) found.push('Jgst.: ' + jg);
        if (g.dauer) found.push('Dauer: ' + g.dauer + ' Min.'); if (g.varianten) found.push('Varianten ✓'); if (g.notizen) found.push('Notizen ✓');
        if (c.katRefs && c.katRefs.length) found.push('Kategorien: ' + esc(c.katRefs.map((k) => k.name || k.newName + ' (neu)').join(', ')));
        const body = c.xlsx ? [g.kurz, g.ablauf].filter(Boolean).join('\n\n') : c.lines.join('\n').trim();
        return '<div class="cand' + (c.on ? '' : ' off') + '" data-i="' + i + '"><div class="ch"><input type="checkbox" data-a="on"' + (c.on ? ' checked' : '') + '><input type="text" value="' + esc(c.name) + '">' +
          (i ? '<button class="btn small" data-a="join" title="Mit dem vorherigen Spiel verbinden">↑ verbinden</button>' : '') + '</div>' +
          (c.dup ? '<div class="dup">' + (c.byId ? 'Vorhandenes Spiel wird aktualisiert' : 'Ein Spiel mit diesem Namen gibt es schon') + '</div>' : '') +
          (found.length ? '<div class="found">' + found.join(' · ') + '</div>' : '') +
          (c.sugAll.length ? '<div class="chipset" style="margin-top:6px">' + c.sugAll.filter((k) => st().cats[k]).map((k) => '<button class="kc' + (c.sug.indexOf(k) >= 0 ? ' sel' : '') + '" data-sug="' + k + '" title="Vorschlag – antippen zum Abwählen"><i style="background:' + st().cats[k].color + '"></i>' + esc(st().cats[k].name) + '</button>').join('') + '</div>' : '') +
          '<details><summary>Text ansehen (' + c.file + ')</summary><pre>' + esc(body || '(kein Text)') + '</pre></details>' +
          (c.imgs.length ? '<div class="cimgs">' + c.imgs.map((im, k) => '<label><img src="' + im.url + '" alt=""><span><input type="checkbox" data-img="' + k + '"' + (im.on ? ' checked' : '') + '>' + (im.src ? 'Scan anhängen' : 'anhängen') + '</span></label>').join('') + '</div>' : '') +
          '</div>';
      }).join('');
      upd();
    };
    function upd() {
      const n = cands.filter((c) => c.on).length, d = cands.filter((c) => c.dup).length;
      $('#i-ok', s).textContent = n ? (n === 1 ? '1 Spiel' : n + ' Spiele') + ' übernehmen' : 'Nichts ausgewählt'; $('#i-ok', s).disabled = !n;
      $('#i-sum', s).innerHTML = '<b>' + cands.length + ' erkannt</b>' + (d ? ' · ' + d + ' schon vorhanden' : '') + ' · <b>' + n + ' ausgewählt</b>' +
        (n ? '' : '<br>Setze links ein Häkchen bei den Spielen, die du übernehmen willst.');
    }
    draw();
    $('#i-list', s).addEventListener('change', (e) => {
      const el = e.target.closest('.cand'); if (!el) return; const c = cands[+el.dataset.i];
      if (e.target.dataset.a === 'on') { c.on = e.target.checked; el.classList.toggle('off', !c.on); upd(); }
      else if (e.target.dataset.img !== undefined) c.imgs[+e.target.dataset.img].on = e.target.checked;
      else if (e.target.type === 'text') c.name = e.target.value.trim() || c.name;
    });
    $('#i-list', s).addEventListener('click', (e) => {
      const sb = e.target.closest('[data-sug]');
      if (sb) { const c = cands[+sb.closest('.cand').dataset.i], k = sb.dataset.sug, i = c.sug.indexOf(k); if (i >= 0) c.sug.splice(i, 1); else c.sug.push(k); sb.classList.toggle('sel', i < 0); return; }
      const b = e.target.closest('[data-a=join]'); if (!b) return;
      const i = +b.closest('.cand').dataset.i, prev = cands[i - 1], c = cands[i];
      prev.lines = prev.lines.concat([c.name], c.lines); prev.imgs = prev.imgs.concat(c.imgs);
      prev.game = Importer.fields(prev.name, prev.lines); prev.sug = Importer.suggestCats(prev.game, st().cats); prev.sugAll = prev.sug.slice();
      cands.splice(i, 1); draw();
    });
    $('#i-one', s).onclick = () => {
      const first = cands[0];
      const lines = []; cands.forEach((c, i) => { if (i) lines.push(c.name); lines.push.apply(lines, c.lines); });
      const imgs = [].concat.apply([], cands.map((c) => c.imgs));
      cands.splice(0, cands.length, Object.assign(first, { lines: lines, imgs: imgs, on: true, game: Importer.fields(first.name, lines) }));
      first.sug = Importer.suggestCats(first.game, st().cats); first.sugAll = first.sug.slice(); draw();
    };
    $('#i-cancel', s).onclick = () => close();
    $('#i-ok', s).onclick = async () => {
      const todo = cands.filter((c) => c.on).length;
      let n = 0; const ids = [];
      try {
        for (const c of cands) {
          if (!c.on) continue;
          busy(true, 'Spiel ' + (n + 1) + ' von ' + todo + ': ' + c.name, { step: 3, steps: 3, stepName: 'Übernehmen', frac: n / todo });
          const kats = new Set(all.concat(c.sug));
          (c.katRefs || []).forEach((k) => kats.add(k.id || newCat(k.newName).id));
          const bilder = [];
          for (const im of c.imgs) {
            if (!im.on) continue;
            try { const j = await toJpeg(im.blob || new Blob([im.bytes], { type: im.mime })); const iid = Core.uid('b'); await Store.addImage(iid, j.bytes); bilder.push({ id: iid, w: j.w, h: j.h }); } catch (e) { /* Bild überspringen */ }
          }
          const old = c.game.id && st().games[c.game.id] && !st().games[c.game.id].del ? st().games[c.game.id] : null;
          const g = Object.assign({}, old || {}, c.game, { id: old ? old.id : (c.game.id && !st().games[c.game.id] ? c.game.id : Core.uid('s')), name: c.name, kats: Array.from(kats).concat(old ? old.kats : []), bilder: (old ? old.bilder : []).concat(bilder) });
          if (c.xlsx && old) { if (c.game.fav === undefined) g.fav = old.fav; if (c.game.tpt === undefined) g.tpt = old.tpt; }
          delete g.katNames;
          Core.putGame(st(), g); n++; ids.push(g.id);
        }
        await Store.commit();
      } finally { busy(false); }
      closeAll(); render();
      const seen = flash(ids);
      toast((n === 1 ? '1 Spiel' : n + ' Spiele') + ' übernommen', { ok: true, sub: (seen ? 'In der Liste markiert. ' : '') + (seen < n ? (n - seen) + ' durch Suche oder Filter ausgeblendet. ' : '') + 'Details ergänzt du über „Bearbeiten“.', ms: 6000 });
    };
  }

  // ---------- Status / Start ----------
  function onStatus(stt, txt) {
    const b = $('#sync'); b.className = stt;
    const ico = stt === 'ok' ? 'check' : stt === 'ask' ? 'lock' : stt === 'err' ? 'alert' : stt === 'off' || stt === 'na' ? 'cloud' : '';
    b.innerHTML = (ico ? ic(ico, 14) + ' ' : '') + esc(stt === 'ok' ? txt : stt === 'busy' ? '⟳ Abgleich …' : stt === 'ask' ? 'Zugriff erlauben' : stt === 'err' ? 'Abgleich-Problem' : stt === 'na' ? 'nur lokal' : 'nicht verbunden');
    b.title = txt || '';
  }
  async function start() {
    await Store.init({ onStatus: onStatus, onRemoteChange: () => { if (!stack.length) render(); } });
    F.kats = F.kats.filter((k) => st().cats[k] && !st().cats[k].del);
    render();
    $('#q').addEventListener('input', (e) => { F.q = e.target.value; render(); });
    $('#qchips').addEventListener('click', (e) => {
      const b = e.target.closest('.qc'); if (!b) return;
      if (b.dataset.t === 'filter') return filterSheet();
      if (b.dataset.t === 'kat') return katPick();
      if (b.dataset.t) F[b.dataset.t] = !F[b.dataset.t];
      if (b.dataset.k) { const i = F.kats.indexOf(b.dataset.k); if (i >= 0) F.kats.splice(i, 1); else F.kats.push(b.dataset.k); }
      saveF(); render();
    });
    $('#count').addEventListener('click', (e) => { if (e.target.id === 'resetF') { e.preventDefault(); Object.assign(F, { q: '', fav: false, tpt: false, kats: [], n: null, jg: null, dauer: null, intens: '', ohneMat: false, mat: '' }); $('#q').value = ''; saveF(); render(); } });
    $('#list').addEventListener('click', (e) => {
      const eb = e.target.closest('[data-e]');
      if (eb) { if (eb.dataset.e === 'new') edit(null); if (eb.dataset.e === 'import') importFlow(); if (eb.dataset.e === 'loc') locSheet(); return; }
      const row = e.target.closest('.g'); if (!row) return;
      const t = e.target.closest('.tb');
      if (t) { e.stopPropagation(); toggleFlag(row.dataset.id, t.dataset.f); return; }
      detail(row.dataset.id);
    });
    $('#fab').onclick = () => {
      const s = sheet('Hinzufügen', '<div class="menu"><button class="btn" data-a="new">' + ic('pencil') + ' Spiel von Hand anlegen</button><button class="btn" data-a="import">' + ic('import') + ' Aus Dateien importieren</button><button class="btn" data-a="photo">' + ic('camera') + ' Seite fotografieren und einlesen</button><button class="btn" data-a="shot">' + ic('image') + ' Screenshot / Bild einlesen</button></div>' +
        (isAndroid() ? '<p class="hint">Tipp: Screenshots und Dateien kannst du auch direkt aus der Galerie oder einer anderen App über „Teilen → Spiele“ schicken.</p>' : '<p class="hint">Tipp: Screenshot machen (Windows: Win + Umschalt + S) und hier mit Strg + V einfügen, oder Dateien ins Fenster ziehen.</p>'));
      s.addEventListener('click', async (e) => {
        const b = e.target.closest('button[data-a]'); if (!b) return; close();
        if (b.dataset.a === 'new') edit(null);
        if (b.dataset.a === 'import') importFlow();
        if (b.dataset.a === 'shot') { const fs = await pickFiles({ accept: 'image/*', multiple: true }); importFiles(fs); }
        if (b.dataset.a === 'photo') {
          const fs = await pickFiles({ accept: 'image/*', capture: true }); if (!fs.length) return;
          try {
            busy(true, 'Foto wird gelesen …', { step: 2, steps: 3, stepName: 'Text erkennen', frac: 0 });
            const r = await Importer.readFile(fs[0], (t, fr) => busy(true, t, { step: 2, steps: 3, stepName: 'Text erkennen', frac: fr || 0 }));
            const parts = Importer.split(r.paras); parts.forEach((c) => { c.file = 'Foto'; });
            if (parts.length) parts[0].imgs.push({ blob: fs[0], src: true });
            busy(false); if (parts.length) preview(parts); else toast('Kein Text erkannt.');
          } catch (err) { busy(false); toast(err.message || String(err), 4000); }
        }
      });
    };
    $('#menuBtn').onclick = menu;
    // Screenshot einfügen (Strg + V) und Dateien ins Fenster ziehen
    document.addEventListener('paste', (e) => {
      if (stack.length || /^(INPUT|TEXTAREA)$/.test((e.target && e.target.tagName) || '')) return;
      const fs = Array.from((e.clipboardData && e.clipboardData.files) || []).filter((f) => /^image\//.test(f.type));
      if (!fs.length) return;
      e.preventDefault();
      const d = new Date(), stamp = String(d.getHours()).padStart(2, '0') + '-' + String(d.getMinutes()).padStart(2, '0');
      importFiles(fs.map((f, i) => new File([f], 'Screenshot ' + stamp + (fs.length > 1 ? ' (' + (i + 1) + ')' : '') + '.' + (f.type.split('/')[1] || 'png'), { type: f.type })));
    });
    document.addEventListener('dragover', (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') >= 0) e.preventDefault(); });
    document.addEventListener('drop', (e) => { const fs = Array.from((e.dataTransfer && e.dataTransfer.files) || []); if (!fs.length) return; e.preventDefault(); closeAll(); importFiles(fs); });
    // Android: über „Teilen“ geschickte Screenshots, Dateien oder Texte
    root.spieleSharedReady = () => {
      if (!root.AndroidBridge || !root.AndroidBridge.takeShared) return;
      let list = [];
      try { list = JSON.parse(root.AndroidBridge.takeShared() || '[]'); } catch (err) { list = []; }
      const fs = list.map((x) => {
        if (x.text !== undefined) return new File([x.text], 'Geteilter Text.txt', { type: 'text/plain' });
        const b = atob(x.b64), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
        return new File([u], x.name, { type: x.mime || '' });
      });
      if (fs.length) { closeAll(); importFiles(fs); }
    };
    root.spieleSharedReady();
    $('#sync').onclick = () => { const s0 = Store.status().st; if (s0 === 'off' || s0 === 'na') locSheet(); else if (s0 === 'ask') Store.sync({ ask: true }); else if (s0 === 'err') { toast(Store.status().txt, 6000); Store.sync({ ask: true }); } else Store.sync({ ask: true }); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') Store.sync(); });
    setInterval(() => { if (document.visibilityState === 'visible') Store.sync(); }, 120000);
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') root.spieleBack(); });
    Store.sync();
    if ('serviceWorker' in navigator && location.protocol === 'https:' && !isAndroid()) navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  start().catch((e) => { document.body.insertAdjacentHTML('beforeend', '<div class="box warn" style="margin:20px">Fehler beim Start: ' + esc(e.message || e) + '</div>'); });
})(window);
