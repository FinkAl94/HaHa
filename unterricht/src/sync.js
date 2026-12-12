/* Speicherdatei: eine oder (am PC) mehrere Excel-Dateien (z. B. im OneDrive-Ordner) wird beim Öffnen geladen und nach jeder Änderung gespeichert.
   PC/Browser: File System Access API (Edge, Chrome). Android-App: Dateiauswahl des Systems (AndroidBridge.storage*). */
(function (root) {
  'use strict';
  const SKEY = 'uplaner-sync-v1';
  const DBN = 'uplaner-sync', STN = 'h';
  // Cloud-Ordner (pCloud, OneDrive) erzeugen Konfliktkopien, wenn eine Datei in kurzer Folge geändert wird:
  // darum erst nach einer Ruhepause schreiben und fremde Änderungen erst übernehmen, wenn die Datei fertig übertragen ist.
  const cfg = { delay: 15000, settle: 3000, retry: 5000 };

  // ---------- kleine Helfer ----------
  function hash(bytes) { // FNV-1a 32 Bit + Länge: erkennt jede Änderung der Datei
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16) + '-' + bytes.length;
  }
  function b64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }
  function unb64(s) { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function idb(mode, fn) {
    return new Promise((res, rej) => {
      const rq = indexedDB.open(DBN, 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore(STN);
      rq.onerror = () => rej(rq.error);
      rq.onsuccess = () => {
        const tx = rq.result.transaction(STN, mode); const st = tx.objectStore(STN);
        const r = fn(st); tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error);
      };
    });
  }

  // ---------- Speicherorte ----------
  // Jeder Speicherort liefert eine Liste von Zielen: { id, name(), permitted(ask), read(), write(bytes) }.
  // PC: beliebig viele Dateien (z. B. eine im OneDrive-Ordner und eine im pCloud-Laufwerk). Android: genau eine.
  const XLSX = { description: 'Excel', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } };
  function pcTarget(f) {
    return {
      id: f.id,
      name: () => f.h.name,
      async permitted(ask) {
        const o = { mode: 'readwrite' };
        try {
          if ((await f.h.queryPermission(o)) === 'granted') return true;
          return ask ? (await f.h.requestPermission(o)) === 'granted' : false;
        } catch (e) { return false; }
      },
      async read() { const x = await f.h.getFile(); return new Uint8Array(await x.arrayBuffer()); },
      async write(bytes) { const w = await f.h.createWritable(); await w.write(bytes); await w.close(); },
    };
  }
  const PC = {
    kind: 'pc', multi: true,
    ok: () => typeof root.showOpenFilePicker === 'function',
    files: [],
    async restore() {
      try {
        let list = await idb('readonly', (st) => st.get('files'));
        if (!Array.isArray(list)) { // Version 1.4/1.5: nur eine Datei
          const h = await idb('readonly', (st) => st.get('file'));
          list = h ? [{ id: 'f1', h: h }] : [];
          if (h) await idb('readwrite', (st) => { st.put(list, 'files'); st.delete('file'); });
        }
        this.files = list;
      } catch (e) { this.files = []; }
      return this.files.length > 0;
    },
    async store() { const l = this.files; await idb('readwrite', (st) => st.put(l, 'files')); },
    targets() { return this.files.map(pcTarget); },
    async add(h) {
      for (const f of this.files) if (f.h.isSameEntry && await f.h.isSameEntry(h)) throw new Error('Diese Datei ist schon verbunden.');
      const id = 'f' + Date.now().toString(36);
      this.files.push({ id: id, h: h }); await this.store(); return id;
    },
    async remove(id) { this.files = this.files.filter((f) => f.id !== id); await this.store(); },
    async forget() { this.files = []; try { await idb('readwrite', (st) => { st.delete('files'); st.delete('file'); }); } catch (e) { /* egal */ } },
    async pickExisting() { const [h] = await root.showOpenFilePicker({ types: [XLSX], multiple: false }); return this.add(h); },
    async pickNew(suggested) { const h = await root.showSaveFilePicker({ suggestedName: suggested, types: [XLSX] }); return this.add(h); },
  };
  const AND = {
    kind: 'android', multi: false,
    ok: () => !!(root.AndroidBridge && root.AndroidBridge.storagePick),
    async restore() { return !!root.AndroidBridge.storageName(); },
    targets() {
      const n = root.AndroidBridge.storageName() || '';
      if (!n) return [];
      return [{
        id: 'and', name: () => root.AndroidBridge.storageName() || n,
        async permitted() { return true; },
        async read() { const s = root.AndroidBridge.storageRead(); if (s == null) throw new Error('Datei konnte nicht gelesen werden'); return unb64(s); }, // "" = leere Datei
        async write(bytes) { if (!root.AndroidBridge.storageWrite(b64(bytes))) throw new Error('Datei konnte nicht gespeichert werden'); },
      }];
    },
    async remove() { root.AndroidBridge.storageForget(); },
    async forget() { root.AndroidBridge.storageForget(); },
    pick(create, suggested) {
      return new Promise((res, rej) => {
        root.uplanerStoragePicked = (ok, name) => { root.uplanerStoragePicked = null; ok ? res('and') : rej(new Error('abgebrochen')); };
        root.AndroidBridge.storagePick(!!create, suggested || '');
      });
    },
    pickExisting() { return this.pick(false); },
    pickNew(s) { return this.pick(true, s); },
  };

  // ---------- Synchronisierung ----------
  // App liefert: getBytes() -> Uint8Array (aktueller Stand als Excel), applyBytes(bytes) (Stand aus Datei übernehmen),
  // onStatus(status, text), askConflict({ files: [[Dateinamen je Stand]], local: bool }) -> Promise<Index | 'local' | null>
  // optional: merge({ files: [{ bytes, names }], local }) -> true (zusammengeführt, App-Stand gesetzt) | 'cancel' | null (geht nicht);
  //           setBase('applied' | 'written') merkt sich den gemeinsamen Stand für das nächste Zusammenführen
  // meta.cur = Prüfsumme des gültigen Stands, meta.hashes[id] = Prüfsumme, die zuletzt in Datei id stand (oder dort gelesen wurde).
  let app = null, dev = null, meta = null, timer = null, busy = false, again = false, chooseWhole = false;
  function loadMeta() { try { return JSON.parse(localStorage.getItem(SKEY)) || {}; } catch (e) { return {}; } }
  function saveMeta() { try { localStorage.setItem(SKEY, JSON.stringify(meta)); } catch (e) { /* egal */ } }
  function status(st, txt) { meta.status = st; if (app) app.onStatus(st, txt || ''); }
  function errText(e) { return (e && (e.message || e.name)) || String(e); }

  async function init(a) {
    app = a; meta = loadMeta();
    if (!meta.hashes) meta.hashes = {};
    dev = AND.ok() ? AND : PC.ok() ? PC : null;
    // beim Verlassen sofort speichern
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && meta.on && meta.dirty) { clearTimeout(timer); syncNow(); } });
    root.addEventListener('pagehide', () => { if (meta.on && meta.dirty) syncNow(); });
    root.addEventListener('beforeunload', (e) => { if (meta.on && (meta.dirty || busy)) { syncNow(); e.preventDefault(); e.returnValue = ''; return ''; } });
    if (!dev || !meta.on) { status(dev ? 'off' : 'na'); return; }
    if (!(await dev.restore())) { meta.on = false; saveMeta(); status('off'); return; }
    if (meta.hash !== undefined) { // Übernahme aus Version 1.4/1.5 (eine Datei)
      const t = dev.targets()[0];
      if (t) meta.hashes[t.id] = meta.hash;
      meta.cur = meta.hash; delete meta.hash; saveMeta();
    }
    await syncNow();
  }

  async function syncNow(opts) {
    opts = opts || {};
    if (!meta || !meta.on || !dev) return;
    if (busy) { again = true; return; }
    busy = true;
    try { await doSync(!!opts.userGesture); } finally {
      busy = false;
      if (again) { again = false; setTimeout(() => syncNow(), 50); }
    }
  }
  async function doSync(gesture) {
    const ts = dev.targets();
    if (!ts.length) { meta.on = false; saveMeta(); status('off'); return; }
    const avail = [], missing = [];
    for (const t of ts) ((await t.permitted(gesture)) ? avail : missing).push(t);
    if (!avail.length) { status('ask', missing.map((t) => t.name()).join(', ')); return; }
    status('busy', 'Abgleich …');
    const reads = [], errs = [];
    for (const t of avail) {
      try { const b = await t.read(); reads.push({ t: t, b: b, h: hash(b) }); } catch (e) { errs.push(t.name() + ': nicht erreichbar (' + errText(e) + ')'); }
    }
    if (reads.length) {
      // geändert = Datei enthält etwas anderes als das, was diese App zuletzt dort gesehen oder hineingeschrieben hat
      let changed = reads.filter((r) => r.b.length && r.h !== meta.hashes[r.t.id]);
      if (changed.length) {
        // erst übernehmen, wenn sich die Datei nicht mehr ändert (Cloud noch beim Übertragen?)
        await new Promise((res) => setTimeout(res, cfg.settle));
        let moving = false;
        for (const r of changed) {
          try { const b2 = await r.t.read(); const h2 = hash(b2); if (h2 !== r.h) { moving = true; r.b = b2; r.h = h2; } } catch (e) { moving = true; }
        }
        if (moving) { status('busy', 'Datei wird gerade von der Cloud übertragen – neuer Versuch gleich'); setTimeout(() => syncNow(), cfg.retry); return; }
        changed = reads.filter((r) => r.b.length && r.h !== meta.hashes[r.t.id]);
      }
      const groups = [];
      for (const r of changed) { const g = groups.find((x) => x.h === r.h); if (g) g.rs.push(r); else groups.push({ h: r.h, b: r.b, rs: [r] }); }
      let src = null; // null: nichts übernehmen, 'local': Stand dieses Geräts, sonst eine Gruppe
      if (!groups.length) src = meta.dirty ? 'local' : null;
      else if (groups.length === 1 && !meta.dirty) src = groups[0];
      else {
        // zuerst stundenweise zusammenführen; nur wenn das nicht geht (z. B. Datei einer älteren Version), ganze Stände wählen
        let merged = null;
        if (app.merge && !chooseWhole) {
          try { merged = await app.merge({ files: groups.map((g) => ({ bytes: g.b, names: g.rs.map((r) => r.t.name()) })), local: !!meta.dirty }); }
          catch (e) { merged = null; }
        }
        if (merged === 'cancel') { status('err', 'Abgleich offen – nichts gespeichert. Zum erneuten Abgleich oben antippen.'); return; }
        if (merged) {
          await writeLocal(reads, errs);
          if (missing.length) { status('ask', missing.map((t) => t.name()).join(', ')); return; }
          if (errs.length) { status('err', errs.join(' · ')); return; }
          status('ok', 'zusammengeführt'); return;
        }
        const pick = await app.askConflict({ files: groups.map((g) => g.rs.map((r) => r.t.name())), local: !!meta.dirty });
        if (pick === 'local') src = 'local';
        else if (typeof pick === 'number' && groups[pick]) src = groups[pick];
        else { status('err', 'Abgleich offen – nichts gespeichert. Zum erneuten Abgleich oben antippen.'); return; }
      }
      if (src && src !== 'local') {
        await app.applyBytes(src.b);
        if (app.setBase) app.setBase('applied');
        meta.cur = src.h; meta.dirty = false;
        for (const r of src.rs) meta.hashes[r.t.id] = r.h;
        saveMeta();
        await copyTo(reads.filter((r) => r.h !== src.h), src.b, src.h, errs);
      } else if (src === 'local') {
        await writeLocal(reads, errs);
      } else {
        // nichts geändert: nur Dateien nachziehen, die leer sind oder einen älteren Stand haben (z. B. war das Laufwerk nicht da)
        const fresh = reads.find((r) => r.b.length && r.h === meta.cur);
        const stale = reads.filter((r) => !r.b.length || meta.hashes[r.t.id] !== meta.cur);
        if (stale.length) { if (fresh) await copyTo(stale, fresh.b, fresh.h, errs); else await writeLocal(reads, errs); }
      }
    }
    if (missing.length) { status('ask', missing.map((t) => t.name()).join(', ')); return; }
    if (errs.length) { status('err', errs.join(' · ')); return; }
    status('ok', ts.length > 1 ? 'alle ' + ts.length + ' Dateien aktuell' : 'aktuell');
  }
  async function copyTo(rs, bytes, h, errs) {
    for (const r of rs) {
      try { await r.t.write(bytes); meta.hashes[r.t.id] = h; }
      catch (e) { errs.push(r.t.name() + ': nicht gespeichert (' + errText(e) + '). Ist die Datei z. B. in Excel geöffnet?'); }
    }
    meta.saved = new Date().toISOString(); saveMeta();
  }
  async function writeLocal(rs, errs) {
    let bytes;
    try { bytes = await app.getBytes(); } catch (e) { errs.push('Stand konnte nicht erzeugt werden (' + errText(e) + ')'); return; }
    const h = hash(bytes);
    meta.cur = h; meta.dirty = false; saveMeta();
    const n = errs.length;
    await copyTo(rs, bytes, h, errs);
    if (app.setBase && errs.length - n < rs.length) app.setBase('written');
  }
  function changed() { // nach jeder Änderung in der App
    if (!meta) return;
    meta.dirty = true; saveMeta();
    if (!meta.on) return;
    if (!busy) status('pending', 'Änderungen werden in ' + Math.round(cfg.delay / 1000) + ' s gespeichert – antippen speichert sofort');
    clearTimeout(timer); timer = setTimeout(() => syncNow(), cfg.delay);
  }
  // Verbinden: erste Datei → vorhandene laden oder neue mit aktuellem Stand anlegen.
  // Weitere Datei (nur PC) → neue bekommt den aktuellen Stand; bei einer vorhandenen mit anderem Inhalt fragt die App, welcher Stand gilt.
  async function connect(createNew, suggested) {
    if (!dev) throw new Error('Dieser Browser kann keine Datei dauerhaft verbinden (bitte Edge oder Chrome verwenden).');
    const first = !meta.on || !dev.targets().length;
    if (!first && !dev.multi) throw new Error('Hier ist nur eine Speicherdatei möglich.');
    if (first && dev.kind === 'pc') await PC.forget();
    const id = createNew ? await dev.pickNew(suggested) : await dev.pickExisting();
    meta.on = true;
    if (first) { meta.hashes = {}; meta.cur = null; }
    delete meta.hashes[id];
    if (createNew) { meta.dirty = true; saveMeta(); await syncNow(); return 'created'; }
    const t = dev.targets().find((x) => x.id === id);
    const bytes = await t.read();
    if (!bytes.length) { meta.dirty = true; saveMeta(); await syncNow(); return 'created'; }
    if (first) { meta.dirty = false; saveMeta(); await syncNow(); return 'loaded'; }
    if (hash(bytes) === meta.cur) { meta.hashes[id] = meta.cur; saveMeta(); await syncNow(); return 'same'; }
    meta.dirty = true; saveMeta(); // → Rückfrage: Stand der neuen Datei oder bisheriger Stand (ganz, nicht zusammenführen)
    chooseWhole = true;
    try { await syncNow({ userGesture: true }); } finally { chooseWhole = false; }
    return 'asked';
  }
  async function remove(id) {
    if (!dev) return;
    await dev.remove(id); delete meta.hashes[id];
    if (!dev.targets().length) { meta.on = false; meta.cur = null; }
    saveMeta();
    if (meta.on) await syncNow(); else status('off');
  }
  async function disconnect() { if (dev) await dev.forget(); meta.on = false; meta.cur = null; meta.hashes = {}; saveMeta(); status('off'); }
  function info() {
    const files = dev && meta && meta.on ? dev.targets().map((t) => ({ id: t.id, name: t.name() })) : [];
    return { available: !!dev, kind: dev ? dev.kind : null, multi: !!(dev && dev.multi), on: !!(meta && meta.on), files: files, name: files.map((f) => f.name).join(', '), saved: meta && meta.saved, status: meta && meta.status };
  }

  root.UplanerSync = { init: init, syncNow: syncNow, changed: changed, connect: connect, remove: remove, disconnect: disconnect, info: info, cfg: cfg, _hash: hash, _pc: PC };
})(this);
