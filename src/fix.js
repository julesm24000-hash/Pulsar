/* Remise en forme d'une fiche reçue : types attendus partout, champs manquants complétés.
   Une fiche déjà correcte ressort identique, au caractère près (sinon chaque appareil la renverrait au serveur). */
const DATE = /^\d{4}-\d\d-\d\d$/, WEEK = /^\d{4}-S\d\d$/;
const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const toNum = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const n = typeof v === 'string' && v.trim() ? Number(v.replace(',', '.')) : NaN;
  return Number.isFinite(n) ? n : null;
};
const text = (v) => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : null);

/** Champ obligatoire : remplacé par `d` s'il est absent ou illisible. */
const num = (o, k, d) => { const n = toNum(o[k]); if (n === null) o[k] = d; else if (n !== o[k]) o[k] = n; };
const str = (o, k, d) => { const s = text(o[k]); if (s === null) o[k] = d; else if (s !== o[k]) o[k] = s; };
/** Champ facultatif : retiré s'il est illisible, jamais ajouté. */
const optNum = (o, k) => { if (!(k in o) || o[k] === null || o[k] === '') return; const n = toNum(o[k]); if (n === null) delete o[k]; else if (n !== o[k]) o[k] = n; };
const optStr = (o, k) => { if (!(k in o) || o[k] === null) return; const s = text(o[k]); if (s === null) delete o[k]; else if (s !== o[k]) o[k] = s; };
const list = (o, k) => { if (!Array.isArray(o[k])) o[k] = []; else if (!o[k].every(plain)) o[k] = o[k].filter(plain); return o[k]; };
const dict = (o, k) => { if (!plain(o[k])) o[k] = {}; return o[k]; };
const keys = (o, re) => { for (const k of Object.keys(o)) if (!re.test(k)) delete o[k]; };

function session(s) {
  str(s, 't', 'Séance');
  num(s, 'dur', 45);
  if (typeof s.done !== 'boolean') s.done = !!s.done;
  for (const k of ['rpe', 'fat', 'forme', 'note', 'pain', 'durp']) optNum(s, k);
  for (const k of ['id', 'feel', 'bilan', 'det', 'ty', 'painz', 'rep']) optStr(s, k);
  if (!('ex' in s)) return;
  for (const x of list(s, 'ex')) {
    str(x, 'k', '');
    for (const k of ['n', 's', 'r', 'kg', 'rec']) if (typeof x[k] !== 'number') optStr(x, k);
    if ('fait' in x) {
      if (!Array.isArray(x.fait)) delete x.fait;
      else x.fait.forEach((f, i) => { if (f === null) return; if (!plain(f)) { x.fait[i] = null; return; } optStr(f, 'r'); optStr(f, 'kg'); });
    }
  }
}

function meals(l) {
  for (const e of l) {
    str(e, 'cat', 'Collation');
    str(e, 'name', 'Repas');
    for (const k of ['kcal', 'p', 'g', 'l', 'f']) num(e, k, 0);
  }
}

export function fixClient(c, months = 7) {
  num(c, 'id', 0);
  str(c, 'pre', 'Athlète');
  if (!c.pre) c.pre = 'Athlète';
  str(c, 'nom', '');
  num(c, 'age', 0);
  num(c, 'poids', 70);
  num(c, 'taille', 172);
  if (!(c.poids > 0)) c.poids = 70;
  if (!(c.taille > 0)) c.taille = 172;
  for (const [k, d] of [['obj', 'À définir'], ['disc', 'Autre'], ['duree', '3 mois'], ['niv', 'Débutant']]) str(c, k, d);
  for (const k of ['bles', 'delai', 'nai', 'sx']) optStr(c, k);
  optNum(c, 'cibleP');
  if (!Array.isArray(c.days)) c.days = [];
  if (!c.days.every((d) => Number.isInteger(d) && d > 0 && d < 8)) c.days = c.days.map(Number).filter((d) => d > 0 && d < 8);
  if (!Array.isArray(c.types) || !c.types.length || !c.types.every((t) => Array.isArray(t) && typeof t[0] === 'string' && typeof t[1] === 'number')) c.types = [[c.disc + ' · séance', 45]];
  for (const [k, d] of [['w', c.poids], ['mu', 0]]) {
    if (!Array.isArray(c[k]) || c[k].length !== months) c[k] = Array(months).fill(d);
    if (!c[k].every((v) => typeof v === 'number' && Number.isFinite(v))) c[k] = c[k].map((v) => toNum(v) ?? d);
  }

  const ses = dict(c, 'ses');
  keys(ses, DATE);
  for (const d of Object.keys(ses)) list(ses, d).forEach(session);
  if ('old' in c) { const o = dict(c, 'old'); keys(o, DATE); for (const d of Object.keys(o)) list(o, d).forEach(session); }

  const nut = dict(c, 'nut');
  if ('t' in nut) for (const k of Object.keys(dict(nut, 't'))) num(nut.t, k, 0);
  const w = dict(nut, 'water');
  num(w, 'goal', 0);
  num(w, 'drunk', 0);
  if ('add' in w && (!Array.isArray(w.add) || !w.add.every((v) => typeof v === 'number'))) delete w.add;
  meals(list(nut, 'log'));
  if (!DATE.test(nut.day || '')) nut.day = new Date().toISOString().slice(0, 10);
  const nh = dict(nut, 'hist');
  keys(nh, DATE);
  for (const d of Object.keys(nh)) { const o = dict(nh, d); meals(list(o, 'log')); num(o, 'drunk', 0); num(o, 'goal', 0); }
  if ('man' in nut) { if (!plain(nut.man)) delete nut.man; else for (const k of Object.keys(nut.man)) optNum(nut.man, k); }
  optStr(nut, 'txt');

  if ('hist' in c) {
    const h = dict(c, 'hist');
    for (const k of Object.keys(h)) if (!Array.isArray(h[k]) || !h[k].every((m) => plain(m) && DATE.test(m.d) && typeof m.v === 'number')) h[k] = (Array.isArray(h[k]) ? h[k] : []).filter((m) => plain(m) && DATE.test(m.d) && typeof m.v === 'number');
  }
  if ('hebdo' in c) {
    const h = dict(c, 'hebdo');
    keys(h, WEEK);
    for (const k of Object.keys(h)) {
      const q = h[k];
      if (!plain(q) || !DATE.test(q.d)) { delete h[k]; continue; }
      for (const f of ['sl', 'st', 'fa', 'so']) num(q, f, 4);
      num(q, 'pain', 0);
      str(q, 'txt', '');
    }
  }
  if ('info' in c) {
    if (!plain(c.info)) delete c.info;
    else {
      for (const l of list(c.info, 'lifts')) { str(l, 'n', 'Charge'); num(l, 'kg', 0); if (!DATE.test(l.d)) l.d = '2026-01-01'; }
      for (const k of ['vma', 'fcmax']) { const n = toNum(c.info[k]); if (n === null) { if (c.info[k] !== '') c.info[k] = ''; } else if (n !== c.info[k]) c.info[k] = n; }
      for (const k of ['mat', 'blessure', 'compet']) str(c.info, k, '');
      if (c.info.compet && !DATE.test(c.info.compet)) c.info.compet = '';
    }
  }
  if ('exo' in c) {
    const E = dict(c, 'exo');
    for (const k of Object.keys(E)) {
      const e = E[k];
      if (!plain(e)) { delete E[k]; continue; }
      str(e, 'n', 'Exercice');
      str(e, 'mat', '');
      num(e, 'd', 2);
      for (const f of ['g', 'f', 'steps', 'nots']) if (!Array.isArray(e[f]) || !e[f].every((v) => typeof v === 'string')) e[f] = [];
    }
  }
  return c;
}

export function fixMsgs(l) {
  if (!Array.isArray(l)) return [];
  const ok = (m) => plain(m) && typeof m.t === 'string' && (m.f === 'coach' || m.f === 'client');
  return l.every(ok) ? l : l.filter(ok);
}
