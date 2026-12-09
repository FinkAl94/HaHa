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

  function emptyState() {
    return { v: 1, classes: [], sick: [], children: [], lastExport: null, created: new Date().toISOString() };
  }

  function newClass(name) {
    return { id: uid(), name: name, slots: [], blocks: {}, items: [] };
  }

  function newItem(f) {
    f = f || {};
    const hl = {};
    if (f.hl) FIELDS.forEach(function (k) { if (f.hl[k] && HL[f.hl[k]]) hl[k] = f.hl[k]; });
    return { id: uid(), seq: f.seq || '', thema: f.thema || '', todo: f.todo || '', material: f.material || '', notes: f.notes || '', hl: hl, color: f.color || '', pin: f.pin || null };
  }

  function itemEmpty(it) {
    return !it || (!it.seq && !it.thema && !it.todo && !it.material && !it.notes && !it.color && !it.pin && !(it.hl && Object.keys(it.hl).length));
  }

  // Slots aus einer Liste {date|null, label} bauen; Schlüssel = Datum#n (n = wievielte Stunde der Klasse an dem Tag)
  function buildSlots(list) {
    const count = {};
    return list.map(function (s) {
      if (!s.date) return { key: 'sep-' + uid(), date: null, n: 0, sep: s.label || '' };
      count[s.date] = (count[s.date] || 0) + 1;
      return { key: s.date + '#' + count[s.date], date: s.date, n: count[s.date] };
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

  const api = {
    uid, COLORS, RED, HL, FIELDS, FIELD_LABELS, STATUS_TO_COLOR, SICK_KINDS, AUTO, emptyState, newClass, newItem, itemEmpty, buildSlots,
    sickReason, sickHits, layout, findRow, placeItemAt, ensureItem, setColor, insertEmptyBefore, deleteItem,
    blockSlot, unblockSlot, movePin, trimItems, lessonsOnDate, isoDate, parseIso, wd, fmtDate, sickStats,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Core = api;
})(this);
