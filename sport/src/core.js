/* Spielesammlung – Datenmodell, Zusammenführen pro Eintrag, Filter. Läuft im Browser und in Node. */
(function (root) {
  'use strict';
  const FORMAT = 'spielesammlung', VERSION = 1;
  const DATA_FILE = 'Spielesammlung.json', IMG_FILE = 'Spielesammlung-Bilder.zip';

  // Startliste: feste IDs, damit zwei Geräte, die getrennt anfangen, keine doppelten Kategorien erzeugen
  const START_CATS = [
    ['Aufwärmen', '#ef6c00'], ['Fang- und Laufspiele', '#e53935'], ['Kleine Spiele', '#8e24aa'], ['Ballgewöhnung', '#1e88e5'],
    ['Wurf- und Zielspiele', '#00897b'], ['Hinführung zu Sportspielen', '#3949ab'], ['Rückschlagspiele', '#00acc1'],
    ['Staffeln und Wettkämpfe', '#f4511e'], ['Kooperation und Vertrauen', '#43a047'], ['Koordination und Reaktion', '#c0ca33'],
    ['Fitness spielerisch', '#d81b60'], ['Spiele mit Großgeräten', '#6d4c41'], ['Ruhe- und Abschlussspiele', '#5e35b1'], ['Draußen', '#7cb342'],
  ];
  const COLORS = ['#e53935', '#d81b60', '#8e24aa', '#5e35b1', '#3949ab', '#1e88e5', '#00acc1', '#00897b', '#43a047', '#7cb342', '#c0ca33', '#fbc02d', '#ef6c00', '#f4511e', '#6d4c41', '#546e7a'];
  const INTENS = ['niedrig', 'mittel', 'hoch'];

  function slug(s) {
    return 'k-' + String(s).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }
  function uid(prefix) {
    const r = (typeof crypto !== 'undefined' && crypto.getRandomValues) ? Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('') : Math.random().toString(16).slice(2, 18);
    return (prefix || 's') + '-' + Date.now().toString(36) + '-' + r;
  }

  function emptyState() {
    const st = { games: {}, cats: {} };
    START_CATS.forEach((c, i) => { const id = slug(c[0]); st.cats[id] = normCat({ id: id, name: c[0], color: c[1], o: i, u: 1 }); });
    return st;
  }

  // ---------- Normalform (feste Schlüsselreihenfolge → gleicher Inhalt = gleicher Text) ----------
  function num(v) { if (v === '' || v === null || v === undefined) return null; const n = Math.round(Number(v)); return isFinite(n) && n >= 0 ? n : null; }
  function str(v) { return v === null || v === undefined ? '' : String(v).replace(/\r\n?/g, '\n').trim(); }
  function normGame(g) {
    if (g.del) return { id: String(g.id), u: +g.u || 0, del: true };
    return {
      id: String(g.id), name: str(g.name), kurz: str(g.kurz), ablauf: str(g.ablauf), varianten: str(g.varianten),
      material: str(g.material), ohneMat: !!g.ohneMat,
      spMin: num(g.spMin), spMax: num(g.spMax), jgVon: num(g.jgVon), jgBis: num(g.jgBis), dauer: num(g.dauer),
      intens: INTENS.indexOf(g.intens) >= 0 ? g.intens : '',
      kats: Array.from(new Set((g.kats || []).map(String))).sort(),
      fav: !!g.fav, tpt: !!g.tpt, notizen: str(g.notizen),
      bilder: (g.bilder || []).filter((b) => b && b.id).map((b) => ({ id: String(b.id), w: num(b.w) || 0, h: num(b.h) || 0 })),
      c: +g.c || +g.u || 0, u: +g.u || 0,
    };
  }
  function normCat(c) {
    if (c.del) return { id: String(c.id), u: +c.u || 0, del: true };
    return { id: String(c.id), name: str(c.name), color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color.toLowerCase() : '#546e7a', o: Number(c.o) || 0, u: +c.u || 0 };
  }

  // ---------- Zusammenführen: pro ID gewinnt der neuere Stand ----------
  function newer(a, b) { // true, wenn b a ersetzen soll
    if (!a) return true; if (!b) return false;
    if (b.u !== a.u) return b.u > a.u;
    const sa = JSON.stringify(a), sb = JSON.stringify(b);
    return sb > sa; // Gleichstand: feste Regel, damit alle Geräte gleich entscheiden
  }
  function merge(a, b) {
    const out = { games: Object.assign({}, a.games), cats: Object.assign({}, a.cats) };
    let changed = false;
    for (const k of ['games', 'cats']) for (const id in b[k]) if (newer(out[k][id], b[k][id])) { out[k][id] = b[k][id]; changed = true; }
    out.changed = changed;
    return out;
  }

  function serialize(st) {
    const byId = (x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
    return JSON.stringify({
      format: FORMAT, version: VERSION,
      kategorien: Object.values(st.cats).sort(byId),
      spiele: Object.values(st.games).sort(byId),
    }, null, 1) + '\n';
  }
  function parse(text) {
    let o;
    try { o = JSON.parse(text); } catch (e) { throw new Error('Die Datei ist keine gültige JSON-Datei.'); }
    if (!o || o.format !== FORMAT) throw new Error('Die Datei ist keine Spielesammlung-Datei.');
    if (o.version > VERSION) throw new Error('Die Datei stammt aus einer neueren App-Version. Bitte App aktualisieren.');
    const st = { games: {}, cats: {} };
    (o.spiele || []).forEach((g) => { if (g && g.id) st.games[g.id] = normGame(g); });
    (o.kategorien || []).forEach((c) => { if (c && c.id) st.cats[c.id] = normCat(c); });
    return st;
  }

  function stamp(old) { return Math.max(Date.now(), old && old.u ? old.u + 1 : 0); }
  function putGame(st, g) { const old = st.games[g.id]; const n = normGame(Object.assign({}, g, { u: stamp(old), c: (old && old.c) || g.c || Date.now() })); st.games[n.id] = n; return n; }
  function delGame(st, id) { st.games[id] = { id: id, u: stamp(st.games[id]), del: true }; }
  function putCat(st, c) { const old = st.cats[c.id]; const n = normCat(Object.assign({}, c, { u: stamp(old) })); st.cats[n.id] = n; return n; }
  function delCat(st, id) { st.cats[id] = { id: id, u: stamp(st.cats[id]), del: true }; }

  function games(st) { return Object.values(st.games).filter((g) => !g.del); }
  function cats(st) { return Object.values(st.cats).filter((c) => !c.del).sort((a, b) => a.o - b.o || coll(a.name, b.name)); }
  function imageIds(st) { const s = new Set(); games(st).forEach((g) => g.bilder.forEach((b) => s.add(b.id))); return s; }

  // ---------- Sortierung, Buchstaben ----------
  function coll(a, b) { return String(a).localeCompare(String(b), 'de', { sensitivity: 'base', numeric: true }); }
  function letter(name) {
    const c = String(name || '').trim().normalize('NFD').replace(/[̀-ͯ]/g, '').charAt(0).toUpperCase();
    return /[A-Z]/.test(c) ? c : '#';
  }
  function sorted(list) { return list.slice().sort((a, b) => coll(a.name, b.name)); }

  // ---------- Filter ----------
  function fold(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss'); }
  function matches(g, f, cats) {
    if (f.fav && !g.fav) return false;
    if (f.tpt && !g.tpt) return false;
    if (f.kats && f.kats.length && !f.kats.some((k) => g.kats.indexOf(k) >= 0)) return false;
    if (f.n) { if ((g.spMin !== null && g.spMin > f.n) || (g.spMax !== null && g.spMax < f.n)) return false; }
    if (f.jg) { if ((g.jgVon !== null && g.jgVon > f.jg) || (g.jgBis !== null && g.jgBis < f.jg)) return false; }
    if (f.dauer && g.dauer !== null && g.dauer > f.dauer) return false;
    if (f.intens && g.intens !== f.intens) return false;
    if (f.ohneMat && !g.ohneMat) return false;
    if (f.mat && fold(g.material).indexOf(fold(f.mat)) < 0) return false;
    if (f.q) {
      const kn = cats ? g.kats.map((k) => cats[k] && !cats[k].del ? cats[k].name : '').join(' ') : '';
      const hay = fold([g.name, g.kurz, g.ablauf, g.varianten, g.material, g.notizen, kn].join(' '));
      if (!fold(f.q).split(/\s+/).filter(Boolean).every((w) => hay.indexOf(w) >= 0)) return false;
    }
    return true;
  }
  function filterCount(f) { return ['n', 'jg', 'dauer', 'intens', 'ohneMat', 'mat'].filter((k) => f[k]).length; }

  // ---------- Textangaben → Zahlen ----------
  // „8–30“, „ab 10“, „bis 20“, „mind. 6“, „4 Teams à 5“ → { min, max }
  function parseRange(s) {
    s = String(s || '').toLowerCase();
    if (!s.trim() || /beliebig|egal|alle/.test(s) && !/\d/.test(s)) return { min: null, max: null };
    let m = s.match(/(\d+)\s*(?:-|–|—|bis)\s*(\d+)/);
    if (m) return { min: +m[1], max: +m[2] };
    m = s.match(/(?:ab|mind(?:estens|\.)?|mehr als|über)\s*(\d+)/);
    if (m) return { min: +m[1], max: null };
    m = s.match(/(?:bis|max(?:imal|\.)?|höchstens)\s*(\d+)/);
    if (m) return { min: null, max: +m[1] };
    m = s.match(/(\d+)/);
    if (m) return { min: +m[1], max: +m[1] };
    return { min: null, max: null };
  }

  const Core = {
    FORMAT, VERSION, DATA_FILE, IMG_FILE, START_CATS, COLORS, INTENS,
    slug, uid, emptyState, normGame, normCat, merge, serialize, parse, putGame, delGame, putCat, delCat,
    games, cats, imageIds, coll, letter, sorted, fold, matches, filterCount, parseRange,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Core; else root.Core = Core;
})(typeof window !== 'undefined' ? window : globalThis);
