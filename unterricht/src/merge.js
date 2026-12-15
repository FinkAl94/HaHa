/* Stundenweises Zusammenführen zweier Stände (Dreiwege-Abgleich).
   base = Stand beim letzten gemeinsamen Abgleich, mine/theirs = die beiden geänderten Stände.
   Geändert hat, wessen Wert vom base-Wert abweicht. Nur wenn beide dasselbe Feld unterschiedlich
   geändert haben, entsteht ein Konflikt; die Auswahl kommt über choices[key] = 'a' (mine) | 'b' (theirs).
   Ohne Auswahl gilt vorläufig mine. */
(function (root) {
  'use strict';
  const ITEM_FIELDS = ['seq', 'thema', 'todo', 'material', 'notes', 'links', 'color', 'pin', 'hl', 'rp'];
  const FIELD_NAMES = { seq: 'Sequenz', thema: 'Thema', todo: 'To-Do', material: 'Material', notes: 'Notizen', links: 'Ordner/Links', color: 'Status', pin: 'Prüfungstermin', hl: 'Hervorhebung', rp: 'Retrieval Practice', name: 'Name', courses: 'Kurse', slots: 'Termine (Stundenplan)', block: 'Ausfall', calendar: 'Schuljahr/Ferien', timetable: 'Stundenplan', onedrive: 'OneDrive-Adresse', sick: 'Krankheitseintrag', item: 'Stunde' };

  function J(x) { return JSON.stringify(x === undefined ? null : x); }
  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function byId(list) { const m = {}; (list || []).forEach(function (x) { m[x.id] = x; }); return m; }
  function itemNorm(it) { if (!it) return null; const o = {}; ITEM_FIELDS.forEach(function (k) { o[k] = k === 'hl' ? (it.hl || {}) : (it[k] || (k === 'pin' || k === 'rp' ? null : '')); }); return o; }
  function slotsNorm(sl) { return (sl || []).map(function (s) { return s.date ? [s.date, s.n, s.p || null] : ['', s.sep || '']; }); }

  function merge3(base, mine, theirs, choices) {
    choices = choices || {};
    const conflicts = [];
    // Wert dreifach abgleichen; eq = Vergleichsform
    function pick(key, b, m, t, info, eq) {
      eq = eq || J;
      const sb = eq(b), sm = eq(m), st = eq(t);
      if (sm === sb) return t;
      if (st === sb || st === sm) return m;
      conflicts.push(Object.assign({ key: key, a: m, b: t }, info));
      return choices[key] === 'b' ? t : m;
    }
    const R = clone(mine);
    base = base || {};

    // Schuljahr, Stundenplan, OneDrive
    ['calendar', 'timetable', 'onedrive'].forEach(function (k) {
      R[k] = clone(pick('top:' + k, base[k], mine[k], theirs[k], { kind: k }));
    });
    // Kinder: Menge
    R.children = mergeSet(base.children || [], mine.children || [], theirs.children || []);

    // Krankheitseinträge nach Kennung
    R.sick = mergeList(base.sick, mine.sick, theirs.sick, function (id, b, m, t) {
      return clone(pick('sick:' + id, b, m, t, { kind: 'sick', date: (m || t).date }));
    });

    // Klassen
    R.classes = mergeList(base.classes, mine.classes, theirs.classes, function (id, b, m, t) {
      return mergeClass(b || { items: [], blocks: {}, slots: [] }, m, t);
    });

    function mergeClass(b, m, t) {
      const c = clone(m);
      const info = { cls: m.name };
      c.name = pick('cls:' + m.id + ':name', b.name, m.name, t.name, Object.assign({ kind: 'name' }, info));
      const cs = pick('cls:' + m.id + ':courses', coursesOf(b), coursesOf(m), coursesOf(t), Object.assign({ kind: 'courses' }, info));
      c.courses = clone(cs); c.course = cs[0];
      c.slots = clone(pick('cls:' + m.id + ':slots', b.slots, m.slots, t.slots, Object.assign({ kind: 'slots' }, info), function (x) { return J(slotsNorm(x)); }));
      // Ausfälle je Termin
      const bb = b.blocks || {}, mb = m.blocks || {}, tb = t.blocks || {};
      const keys = {}; [bb, mb, tb].forEach(function (o) { Object.keys(o).forEach(function (k) { keys[k] = true; }); });
      c.blocks = {};
      Object.keys(keys).forEach(function (k) {
        const v = pick('blk:' + m.id + ':' + k, bb[k], mb[k], tb[k], Object.assign({ kind: 'block', slot: k }, info));
        if (v !== undefined && v !== null) c.blocks[k] = v;
      });
      c.items = mergeItems(m.id, b.items || [], m.items || [], t.items || [], info);
      return c;
    }

    function mergeItems(cid, bi, mi, ti, info) {
      const B = byId(bi), M = byId(mi), T = byId(ti);
      const out = {};
      const ids = {}; mi.concat(ti).forEach(function (x) { ids[x.id] = true; });
      Object.keys(ids).forEach(function (id) {
        const b = B[id], m = M[id], t = T[id];
        const ctx = Object.assign({ id: id, thema: ((m || t || b).thema || (b && b.thema) || '') }, info);
        if (m && t) {
          const it = clone(m);
          ITEM_FIELDS.forEach(function (f) {
            const bv = b ? itemNorm(b)[f] : (f === 'pin' || f === 'rp' ? null : f === 'hl' ? {} : '');
            it[f] = clone(pick('it:' + id + ':' + f, bv, itemNorm(m)[f], itemNorm(t)[f], Object.assign({ kind: 'field', field: f }, ctx)));
          });
          out[id] = it;
        } else if (m) {
          // auf der anderen Seite gelöscht: löschen, wenn hier unverändert; sonst behalten
          if (b && J(itemNorm(b)) === J(itemNorm(m))) return;
          out[id] = clone(m);
        } else if (t) {
          if (b && J(itemNorm(b)) === J(itemNorm(t))) return;
          out[id] = clone(t);
        }
      });
      // Reihenfolge: gemeinsame Stunden in der Reihenfolge der Seite, die umsortiert hat (sonst mine)
      const common = function (list) { return list.map(function (x) { return x.id; }).filter(function (id) { return B[id] && M[id] && T[id]; }); };
      const ob = common(bi), om = common(mi), ot = common(ti);
      const first = J(om) === J(ob) && J(ot) !== J(ob) ? ti : mi;
      const second = first === mi ? ti : mi;
      const order = first.map(function (x) { return x.id; }).filter(function (id) { return out[id]; });
      const placed = {}; order.forEach(function (id) { placed[id] = true; });
      // neue Stunden der anderen Seite hinter ihren Vorgänger einfügen
      let prev = null;
      second.forEach(function (x) {
        if (placed[x.id] || !out[x.id]) { if (placed[x.id]) prev = x.id; return; }
        const at = prev === null ? 0 : order.indexOf(prev) + 1;
        order.splice(at, 0, x.id); placed[x.id] = true; prev = x.id;
      });
      return order.map(function (id) { return out[id]; });
    }

    return { state: R, conflicts: conflicts };
  }

  function coursesOf(c) { return c && c.courses && c.courses.length ? c.courses : (c && c.course ? [c.course] : []); }
  function mergeSet(b, m, t) {
    const out = [];
    m.concat(t).forEach(function (x) {
      if (out.indexOf(x) >= 0) return;
      const inB = b.indexOf(x) >= 0, inM = m.indexOf(x) >= 0, inT = t.indexOf(x) >= 0;
      if (inB && (!inM || !inT)) return; // auf einer Seite entfernt
      out.push(x);
    });
    return out;
  }
  // Liste mit Kennungen: beide vorhanden → fn; nur eine Seite → neu (behalten) oder auf der anderen gelöscht
  function mergeList(bl, ml, tl, fn) {
    const B = byId(bl), M = byId(ml), T = byId(tl);
    const out = [], seen = {};
    (ml || []).concat(tl || []).forEach(function (x) {
      const id = x.id; if (seen[id]) return; seen[id] = true;
      const b = B[id], m = M[id], t = T[id];
      if (m && t) out.push(fn(id, b, m, t));
      else if (m) { if (!b || J(b) !== J(m)) out.push(clone(m)); }
      else if (t) { if (!b || J(b) !== J(t)) out.push(clone(t)); }
    });
    return out;
  }

  const api = { merge3: merge3, FIELD_NAMES: FIELD_NAMES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.UplanerMerge = api;
})(this);
