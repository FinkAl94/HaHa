/* Speicherdatei: eine Excel-Datei (z. B. im OneDrive-Ordner) wird beim Öffnen geladen und nach jeder Änderung gespeichert.
   PC/Browser: File System Access API (Edge, Chrome). Android-App: Dateiauswahl des Systems (AndroidBridge.storage*). */
(function (root) {
  'use strict';
  const SKEY = 'uplaner-sync-v1';
  const DBN = 'uplaner-sync', STN = 'h';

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
  const PC = {
    kind: 'pc',
    ok: () => typeof root.showOpenFilePicker === 'function',
    handle: null,
    async restore() { try { this.handle = await idb('readonly', (st) => st.get('file')) || null; } catch (e) { this.handle = null; } return !!this.handle; },
    async keep(h) { this.handle = h; await idb('readwrite', (st) => st.put(h, 'file')); },
    async forget() { this.handle = null; try { await idb('readwrite', (st) => st.delete('file')); } catch (e) { /* egal */ } },
    name() { return this.handle ? this.handle.name : ''; },
    async permitted(ask) {
      if (!this.handle) return false;
      const o = { mode: 'readwrite' };
      if ((await this.handle.queryPermission(o)) === 'granted') return true;
      return ask ? (await this.handle.requestPermission(o)) === 'granted' : false;
    },
    async pickExisting() {
      const [h] = await root.showOpenFilePicker({ types: [{ description: 'Excel', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } }], multiple: false });
      await this.keep(h); return h.name;
    },
    async pickNew(suggested) {
      const h = await root.showSaveFilePicker({ suggestedName: suggested, types: [{ description: 'Excel', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } }] });
      await this.keep(h); return h.name;
    },
    async read() { const f = await this.handle.getFile(); return new Uint8Array(await f.arrayBuffer()); },
    async write(bytes) { const w = await this.handle.createWritable(); await w.write(bytes); await w.close(); },
  };
  const AND = {
    kind: 'android',
    ok: () => !!(root.AndroidBridge && root.AndroidBridge.storagePick),
    async restore() { return !!this.name(); },
    async forget() { root.AndroidBridge.storageForget(); },
    name() { return root.AndroidBridge.storageName() || ''; },
    async permitted() { return !!this.name(); },
    pick(create, suggested) {
      return new Promise((res, rej) => {
        root.uplanerStoragePicked = (ok, name) => { root.uplanerStoragePicked = null; ok ? res(name) : rej(new Error('abgebrochen')); };
        root.AndroidBridge.storagePick(!!create, suggested || '');
      });
    },
    pickExisting() { return this.pick(false); },
    pickNew(s) { return this.pick(true, s); },
    async read() { const s = root.AndroidBridge.storageRead(); if (s == null || s === '') throw new Error('Datei konnte nicht gelesen werden'); return unb64(s); },
    async write(bytes) { if (!root.AndroidBridge.storageWrite(b64(bytes))) throw new Error('Datei konnte nicht gespeichert werden'); },
  };

  // ---------- Synchronisierung ----------
  // App liefert: getBytes() -> Uint8Array (aktueller Stand als Excel), applyBytes(bytes) (Stand aus Datei übernehmen),
  // onStatus(status, text), askConflict(name) -> Promise<'file'|'local'|null>
  let app = null, dev = null, meta = null, timer = null, busy = false, again = false;
  function loadMeta() { try { return JSON.parse(localStorage.getItem(SKEY)) || {}; } catch (e) { return {}; } }
  function saveMeta() { try { localStorage.setItem(SKEY, JSON.stringify(meta)); } catch (e) { /* egal */ } }
  function status(st, txt) { meta.status = st; if (app) app.onStatus(st, txt || ''); }

  async function init(a) {
    app = a; meta = loadMeta();
    dev = AND.ok() ? AND : PC.ok() ? PC : null;
    if (!dev || !meta.on) { status(dev ? 'off' : 'na'); return; }
    if (!(await dev.restore())) { meta.on = false; saveMeta(); status('off'); return; }
    if (await dev.permitted(false)) await syncNow(); else status('ask', dev.name());
  }
  // Abgleich: Datei geändert? lokal geändert?
  async function syncNow(opts) {
    opts = opts || {};
    if (!meta || !meta.on || !dev) return;
    if (busy) { again = true; return; }
    busy = true;
    try {
      if (!(await dev.permitted(!!opts.userGesture))) { status('ask', dev.name()); return; }
      status('busy', 'Abgleich …');
      let bytes;
      try { bytes = await dev.read(); } catch (e) { status('err', 'Speicherdatei nicht erreichbar: ' + (e.message || e)); return; }
      const fileChanged = !!(bytes.length && hash(bytes) !== meta.hash);
      if (fileChanged && meta.dirty) {
        const pick = await app.askConflict(dev.name());
        if (pick === 'file') { await app.applyBytes(bytes); meta.hash = hash(bytes); meta.dirty = false; saveMeta(); status('ok', 'geladen'); return; }
        if (pick !== 'local') { status('err', 'Abgleich offen – Stand nicht gespeichert'); return; }
        await writeLocal();
        return;
      }
      if (fileChanged) { await app.applyBytes(bytes); meta.hash = hash(bytes); meta.dirty = false; saveMeta(); status('ok', 'aus Datei geladen'); return; }
      if (meta.dirty || !bytes.length) { await writeLocal(); return; }
      status('ok', 'aktuell');
    } finally {
      busy = false;
      if (again) { again = false; setTimeout(() => syncNow(), 50); }
    }
  }
  async function writeLocal() {
    try {
      const bytes = await app.getBytes();
      await dev.write(bytes);
      meta.hash = hash(bytes); meta.dirty = false; meta.saved = new Date().toISOString(); saveMeta();
      status('ok', 'gespeichert');
    } catch (e) {
      status('err', 'Nicht gespeichert (' + (e.message || e) + '). Ist die Datei z. B. in Excel geöffnet? Neuer Versuch bei der nächsten Änderung.');
    }
  }
  function changed() { // nach jeder Änderung in der App
    if (!meta) return;
    meta.dirty = true; saveMeta();
    if (!meta.on) return;
    clearTimeout(timer); timer = setTimeout(() => syncNow(), 1500);
  }
  // Verbinden: vorhandene Datei laden oder neue mit aktuellem Stand anlegen
  async function connect(createNew, suggested) {
    if (!dev) throw new Error('Dieser Browser kann keine Datei dauerhaft verbinden (bitte Edge oder Chrome verwenden).');
    if (createNew) await dev.pickNew(suggested); else await dev.pickExisting();
    meta.on = true;
    if (createNew) { meta.dirty = true; meta.hash = null; saveMeta(); await writeLocal(); return 'created'; }
    meta.hash = null; meta.dirty = false; saveMeta();
    const bytes = await dev.read();
    if (bytes.length) { await app.applyBytes(bytes); meta.hash = hash(bytes); saveMeta(); status('ok', 'aus Datei geladen'); return 'loaded'; }
    await writeLocal(); return 'created';
  }
  async function disconnect() { if (dev) await dev.forget(); meta.on = false; meta.hash = null; saveMeta(); status('off'); }
  function info() { return { available: !!dev, kind: dev ? dev.kind : null, on: !!(meta && meta.on), name: dev && meta && meta.on ? dev.name() : '', saved: meta && meta.saved, status: meta && meta.status }; }

  root.UplanerSync = { init: init, syncNow: syncNow, changed: changed, connect: connect, disconnect: disconnect, info: info, _hash: hash, _pc: PC };
})(this);
