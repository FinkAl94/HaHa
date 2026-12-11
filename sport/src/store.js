/* Spielesammlung – lokaler Speicher (IndexedDB) und Abgleich mit Speicherorten.
   Ein Speicherort = zwei Dateien: Spielesammlung.json (Daten) und Spielesammlung-Bilder.zip (Bilder).
   PC (Edge/Chrome): beliebig viele Ordner (z. B. Google Drive und OneDrive). Android-App: je eine Datei pro Art. */
(function (root) {
  'use strict';
  const Core = root.Core, Zip = root.Zip;
  const DBN = 'spielesammlung', VER = 1;
  let dbp = null;
  function db() {
    dbp = dbp || new Promise((res, rej) => {
      const rq = indexedDB.open(DBN, VER);
      rq.onupgradeneeded = () => { const d = rq.result; d.createObjectStore('kv'); d.createObjectStore('img'); };
      rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
    });
    return dbp;
  }
  async function op(store, mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const tx = d.transaction(store, mode), st = tx.objectStore(store); let r;
      const q = fn(st); if (q) q.onsuccess = () => { r = q.result; };
      tx.oncomplete = () => res(r); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
    });
  }
  const kvGet = (k) => op('kv', 'readonly', (s) => s.get(k));
  const kvSet = (k, v) => op('kv', 'readwrite', (s) => s.put(v, k));
  const imgGet = (id) => op('img', 'readonly', (s) => s.get(id));
  const imgPut = (id, v) => op('img', 'readwrite', (s) => s.put(v, id));
  const imgKeys = () => op('img', 'readonly', (s) => s.getAllKeys());
  const imgDel = (id) => op('img', 'readwrite', (s) => s.delete(id));

  const enc = new TextEncoder(), dec = new TextDecoder();
  function b64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }
  function unb64(s) { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function errText(e) { return (e && (e.message || e.name)) || String(e); }

  // ---------- Speicherorte ----------
  const AB = () => root.AndroidBridge && root.AndroidBridge.storagePick ? root.AndroidBridge : null;
  function pcLoc(l) {
    const file = async (name, create) => { try { return await l.h.getFileHandle(name, { create: !!create }); } catch (e) { if (e && e.name === 'NotFoundError') return null; throw e; } };
    const rd = async (name) => { const fh = await file(name, false); if (!fh) return null; return new Uint8Array(await (await fh.getFile()).arrayBuffer()); };
    const wr = async (name, bytes) => { const fh = await file(name, true); const w = await fh.createWritable(); await w.write(bytes); await w.close(); };
    return {
      id: l.id, name: () => l.h.name, kind: 'pc',
      async permitted(ask) {
        const o = { mode: 'readwrite' };
        try { if ((await l.h.queryPermission(o)) === 'granted') return true; return ask ? (await l.h.requestPermission(o)) === 'granted' : false; } catch (e) { return false; }
      },
      readData: () => rd(Core.DATA_FILE), writeData: (b) => wr(Core.DATA_FILE, b),
      hasImgs: () => true, readImgs: () => rd(Core.IMG_FILE), writeImgs: (b) => wr(Core.IMG_FILE, b),
    };
  }
  function andLoc() {
    const A = AB();
    const rd = (slot) => { if (!A.storageName(slot)) return null; const s = A.storageRead(slot); if (s == null) throw new Error('Datei nicht lesbar'); return s ? unb64(s) : new Uint8Array(0); };
    const wr = (slot, bytes) => { if (!A.storageWrite(slot, b64(bytes))) throw new Error('Datei konnte nicht gespeichert werden'); };
    return {
      id: 'and', kind: 'android', name: () => A.storageName('data') || 'Datendatei',
      async permitted() { return true; },
      async readData() { return rd('data'); }, async writeData(b) { wr('data', b); },
      hasImgs: () => !!A.storageName('img'), async readImgs() { return rd('img'); }, async writeImgs(b) { wr('img', b); },
    };
  }
  const Locs = {
    kind: () => AB() ? 'android' : typeof root.showDirectoryPicker === 'function' ? 'pc' : 'none',
    pc: [],
    async restore() { if (this.kind() === 'pc') this.pc = (await kvGet('locs')) || []; },
    list() {
      const k = this.kind();
      if (k === 'android') return AB().storageName('data') ? [andLoc()] : [];
      if (k === 'pc') return this.pc.map(pcLoc);
      return [];
    },
    async addFolder() {
      const h = await root.showDirectoryPicker({ mode: 'readwrite', id: 'spielesammlung' });
      for (const l of this.pc) if (await l.h.isSameEntry(h)) throw new Error('Dieser Ordner ist schon verbunden.');
      this.pc.push({ id: 'o' + Date.now().toString(36), h: h }); await kvSet('locs', this.pc);
    },
    async remove(id) { this.pc = this.pc.filter((l) => l.id !== id); await kvSet('locs', this.pc); await resetImgLoc(id); },
    androidPick(slot, create) {
      return new Promise((res, rej) => {
        root.spieleStoragePicked = (s, ok, name) => { root.spieleStoragePicked = null; if (ok && slot === 'img') resetImgLoc('and'); ok ? res(name) : rej(new Error('abgebrochen')); };
        AB().storagePick(slot, !!create, slot === 'data' ? Core.DATA_FILE : Core.IMG_FILE);
      });
    },
    androidName: (slot) => AB() ? AB().storageName(slot) : '',
    androidForget(slot) { AB().storageForget(slot); if (slot === 'img') resetImgLoc('and'); },
  };

  // ---------- Zustand ----------
  let state = null, hooks = null, timer = null, busy = false, again = false, lastStatus = { st: 'off', txt: '' };
  function status(st, txt) { lastStatus = { st: st, txt: txt || '' }; hooks && hooks.onStatus(st, txt || ''); }

  async function init(h) {
    hooks = h;
    const saved = await kvGet('state');
    state = saved ? Core.parse(saved) : Core.emptyState();
    if (!saved) await kvSet('state', Core.serialize(state));
    await Locs.restore();
    return state;
  }
  function get() { return state; }
  async function commit() { // nach jeder Änderung
    await kvSet('state', Core.serialize(state));
    clearTimeout(timer); timer = setTimeout(() => sync(), 1200);
  }
  async function replaceWith(st) { state = st; await commit(); }

  // ---------- Bilder ----------
  // Speicherform: { b: Uint8Array (JPEG), done: [IDs der Speicherorte, deren Bilddatei es schon enthält] }
  async function addImage(id, bytes) { await imgPut(id, { b: bytes, done: [] }); }
  async function cachedImage(id) { const x = await imgGet(id); return x ? x.b : null; }
  // Bild holen: zuerst Gerät, sonst aus der Bilddatei eines Speicherorts (dabei alle Bilder zwischenspeichern)
  async function loadImage(id) {
    const c = await cachedImage(id); if (c) return c;
    for (const l of Locs.list()) {
      try {
        if (!l.hasImgs() || !(await l.permitted(false))) continue;
        const z = await l.readImgs(); if (!z || !z.length) continue;
        const rd = Zip.read(z);
        for (const n of rd.names) {
          const m = /^([^/]+)\.jpg$/.exec(n); if (!m) continue;
          if (!(await imgGet(m[1]))) await imgPut(m[1], { b: await rd.get(n), done: [l.id] });
        }
        const x = await cachedImage(id); if (x) return x;
      } catch (e) { /* nächster Speicherort */ }
    }
    return null;
  }

  // ---------- Abgleich ----------
  async function sync(opts) {
    opts = opts || {};
    if (!state) return;
    if (busy) { again = true; return; }
    busy = true;
    try { await doSync(!!opts.ask); } catch (e) { status('err', errText(e)); } finally {
      busy = false;
      if (again) { again = false; setTimeout(() => sync(), 50); }
    }
  }
  async function doSync(ask) {
    const locs = Locs.list();
    if (!locs.length) { status(Locs.kind() === 'none' ? 'na' : 'off'); return; }
    const avail = [], missing = [], errs = [];
    for (const l of locs) ((await l.permitted(ask)) ? avail : missing).push(l);
    if (!avail.length) { status('ask', missing.map((l) => l.name()).join(', ')); return; }
    status('busy', 'Abgleich …');
    // 1) Daten: alle lesen, zusammenführen, wo nötig zurückschreiben
    const reads = [];
    let merged = state, changedLocal = false;
    for (const l of avail) {
      try {
        const b = await l.readData();
        const text = b && b.length ? dec.decode(b) : '';
        if (text.trim()) {
          let remote;
          try { remote = Core.parse(text); } catch (e) { errs.push(l.name() + ': ' + errText(e) + ' Datei wird nicht überschrieben.'); continue; }
          const m = Core.merge(merged, remote); merged = { games: m.games, cats: m.cats };
        }
        reads.push({ l: l, text: text });
      } catch (e) { errs.push(l.name() + ': nicht erreichbar (' + errText(e) + ')'); }
    }
    const before = Core.serialize(state), after = Core.serialize(merged);
    if (after !== before) { state = merged; changedLocal = true; await kvSet('state', after); }
    for (const r of reads) {
      if (r.text === after) continue;
      try { await r.l.writeData(enc.encode(after)); } catch (e) { errs.push(r.l.name() + ': nicht gespeichert (' + errText(e) + ')'); }
    }
    if (changedLocal && hooks) hooks.onRemoteChange();
    // 2) Bilder: nur wenn auf diesem Gerät neue Bilder warten
    await syncImages(avail, errs);
    if (missing.length) { status('ask', missing.map((l) => l.name()).join(', ')); return; }
    if (errs.length) { status('err', errs.join(' · ')); return; }
    const t = new Date();
    status('ok', 'abgeglichen ' + String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0'));
  }
  // Jedes Bild auf dem Gerät merkt sich, in welchen Speicherorten es schon steht (done). Ein Speicherort wird
  // neu geschrieben, wenn er neu verbunden ist oder ein Bild dort noch fehlt. Bilder anderer Geräte stehen schon dort.
  async function syncImages(locs, errs) {
    const wanted = Array.from(Core.imageIds(state)).sort();
    const init = (await kvGet('imgInit')) || {};
    const recs = {};
    for (const k of await imgKeys()) recs[k] = await imgGet(k);
    for (const k in recs) if (wanted.indexOf(k) < 0) { await imgDel(k); delete recs[k]; } // nicht mehr gebraucht
    if (wanted.length && locs.some((l) => !l.hasImgs())) errs.push('Bilddatei ist nicht verbunden – neue Bilder bleiben vorerst nur auf diesem Gerät.');
    const todo = locs.filter((l) => l.hasImgs() && (!init[l.id] || wanted.some((id) => recs[id] && (recs[id].done || []).indexOf(l.id) < 0)));
    if (!todo.length) return;
    const zips = {};
    const readZip = async (l) => { if (!(l.id in zips)) { const z = await l.readImgs(); zips[l.id] = z && z.length ? Zip.read(z) : null; } return zips[l.id]; };
    const fromAnywhere = async (id) => {
      if (recs[id]) return recs[id].b;
      for (const l of locs) {
        if (!l.hasImgs()) continue;
        try { const r = await readZip(l); if (r && r.has(id + '.jpg')) { recs[id] = { b: await r.get(id + '.jpg'), done: [l.id] }; await imgPut(id, recs[id]); return recs[id].b; } } catch (e) { /* nächster */ }
      }
      return null;
    };
    for (const l of todo) {
      try {
        const r = await readZip(l);
        const have = r ? r.names.filter((n) => /\.jpg$/.test(n)).map((n) => n.slice(0, -4)) : [];
        const files = [];
        for (const id of wanted) {
          const b = have.indexOf(id) >= 0 ? await r.get(id + '.jpg') : await fromAnywhere(id);
          if (b) files.push({ id: id, name: id + '.jpg', data: b });
        }
        const same = files.length === have.length && files.every((f) => have.indexOf(f.id) >= 0);
        if (!same) await l.writeImgs(Zip.write(files));
        for (const f of files) {
          const x = recs[f.id];
          if (x && (x.done || []).indexOf(l.id) < 0) { x.done = (x.done || []).concat([l.id]); await imgPut(f.id, x); }
        }
        init[l.id] = true; await kvSet('imgInit', init);
      } catch (e) { errs.push(l.name() + ' (Bilder): ' + errText(e)); }
    }
  }
  async function resetImgLoc(id) { const init = (await kvGet('imgInit')) || {}; delete init[id]; await kvSet('imgInit', init); }

  // ---------- Sicherung (Export/Import ohne Speicherort) ----------
  async function exportImagesZip() {
    const files = [];
    for (const id of Array.from(Core.imageIds(state)).sort()) { const b = await loadImage(id); if (b) files.push({ name: id + '.jpg', data: b }); }
    return Zip.write(files);
  }
  async function importImagesZip(u8) {
    const rd = Zip.read(u8); let n = 0;
    for (const nm of rd.names) { const m = /^([^/]+)\.jpg$/.exec(nm); if (m && !(await imgGet(m[1]))) { await imgPut(m[1], { b: await rd.get(nm), done: [] }); n++; } }
    clearTimeout(timer); timer = setTimeout(() => sync(), 300);
    return n;
  }

  root.Store = { init, get, commit, replaceWith, sync, Locs, addImage, loadImage, cachedImage, exportImagesZip, importImagesZip, status: () => lastStatus };
})(window);
