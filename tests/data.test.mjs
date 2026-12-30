import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.window = globalThis;
const { events, merge3 } = await import('../src/diff.js');
const { fixClient, fixMsgs } = await import('../src/fix.js');

const day = '2026-12-30';
const base = () => ({ ses: { [day]: [{ id: 'a', t: 'Squat', dur: 60, done: false }, { id: 'b', t: 'VMA', dur: 45, done: false }] } });
const edit = (f) => { const o = base(); f(o.ses[day], o); return o; };

test('le coach ajoute une séance pendant que l\'athlète valide : les deux sont gardés', () => {
  const coach = edit((l) => l.push({ id: 'c', t: 'Gainage', dur: 20, done: false }));
  const ath = edit((l) => Object.assign(l[0], { done: true, rpe: 7 }));
  for (const m of [merge3(base(), coach, ath), merge3(base(), ath, coach)]) {
    assert.deepEqual(m.ses[day].map((s) => s.id).sort(), ['a', 'b', 'c']);
    assert.equal(m.ses[day].find((s) => s.id === 'a').rpe, 7);
  }
});
test('le coach supprime une séance : elle disparaît, sauf si elle vient d\'être validée', () => {
  const coach = edit((l) => l.shift());
  assert.deepEqual(merge3(base(), coach, edit((l) => { l[1].det = 'x'; })).ses[day].map((s) => s.id), ['b']);
  assert.deepEqual(merge3(base(), coach, edit((l) => { l[0].done = true; })).ses[day].map((s) => s.id), ['a', 'b']);
});
test('déplacer une séance pendant une modification d\'un autre jour', () => {
  const coach = edit((l, o) => { o.ses['2026-12-31'] = [l.shift()]; });
  const m = merge3(base(), coach, edit((l) => { l[1].done = true; }));
  assert.deepEqual(m.ses[day].map((s) => [s.id, s.done]), [['b', true]]);
  assert.equal(m.ses['2026-12-31'][0].id, 'a');
});
test('séances anciennes, sans numéro', () => {
  const b = { ses: { [day]: [{ t: 'A', done: false }] } };
  const m = merge3(b, { ses: { [day]: [{ t: 'A', done: false }, { t: 'B', done: false }] } }, { ses: { [day]: [{ t: 'A', done: true }] } });
  assert.deepEqual(m.ses[day].map((s) => [s.t, s.done]), [['A', true], ['B', false]]);
});
test('une validation ne crée qu\'une notification, douleur comprise', () => {
  const cur = { id: 1, pre: 'Léa', nom: 'T', ...edit((l) => Object.assign(l[0], { done: true, rpe: 7, pain: 5, painz: 'genou' })) };
  const l = events({ ...base(), id: 1 }, cur, 'client');
  assert.equal(l.length, 1);
  assert.match(l[0].item.body, /douleur 5\/10 \(genou\)/);
});

const valid = () => ({
  id: 5, pre: 'Léa', nom: 'Test', age: 24, sx: 'F', poids: 62, taille: 172, obj: 'Perdre du poids', disc: 'Course à pied', duree: '3 mois', niv: 'Avancé', days: [1, 3], types: [['Course · séance', 60]],
  w: Array(7).fill(62), mu: Array(7).fill(26), wk: 24323, ses: { [day]: [{ t: 'VMA', dur: 60, done: true, rpe: 6, forme: 7, note: null, bilan: '<3 "top"', ex: [{ k: 'squat', s: 4, r: '8', kg: '60', rec: 120, fait: [null, { r: '8', kg: '60', ok: 1 }] }] }] },
  nut: { t: { kcal: 2100, p: 105 }, water: { goal: 2700, drunk: 0 }, log: [], day, hist: {} }, hebdo: { '2026-S53': { sl: 2, st: 6, fa: 6, so: 5, pain: 7, txt: '', d: day } }, hist: { poids: [{ d: day, v: 62 }] },
  info: { lifts: [{ n: 'Squat', kg: 100, d: day }], vma: '', fcmax: 190, mat: '', blessure: '', compet: '' }, uid: 'u',
});
test('une fiche correcte ressort identique', () => {
  assert.equal(JSON.stringify(fixClient(valid())), JSON.stringify(valid()));
});
test('une fiche vide devient affichable', () => {
  const c = fixClient({ id: 3 });
  assert.equal(c.pre, 'Athlète');
  assert.equal(c.w.length, 7);
  assert.equal(JSON.stringify(fixClient(JSON.parse(JSON.stringify(c)))), JSON.stringify(c));
});
test('les valeurs piégées sont écartées', () => {
  const x = '"><img src=x onerror=alert(1)>', c = valid();
  Object.assign(c.ses[day][0], { rpe: x, dur: x, note: { a: 1 } });
  c.ses[x] = [{}];
  c.hebdo[x] = {};
  c.poids = x;
  c.days = [x];
  fixClient(c);
  assert.deepEqual(Object.keys(c.ses), [day]);
  assert.equal(c.ses[day][0].dur, 45);
  assert.ok(!('rpe' in c.ses[day][0]) && !('note' in c.ses[day][0]));
  assert.equal(c.poids, 70);
  assert.deepEqual(c.days, []);
  assert.deepEqual(fixMsgs([{ f: x, t: 'a' }, { f: 'coach', t: 'ok' }]).length, 1);
});

/* ---------- rappel de 18 h (apps-script/Code.gs) ---------- */
const vm = await import('node:vm'), fs = await import('node:fs');
const gs = vm.createContext({ console });
vm.runInContext(fs.readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), gs);
const rappel = (ses, day, plus = {}) => gs.rappelPour({ uid: 'u', json: JSON.stringify({ id: 1, pre: 'Alex', ses, ...plus }) }, day);

test('rappel : une séance libre est rappelée chaque soir de sa semaine, dimanche compris, jusqu\'à sa validation', () => {
  const ses = { '2027-01-10': [{ t: 'Footing', lib: true, done: false }] };
  for (let d = 4; d <= 10; d++) assert.match(rappel(ses, '2027-01-' + String(d).padStart(2, '0')).body, /Footing.*cette semaine/);
  assert.equal(rappel(ses, '2027-01-03'), null);
  assert.equal(rappel(ses, '2027-01-11'), null);
  assert.equal(rappel({ '2027-01-06': [{ t: 'Footing', lib: true, done: true }] }, '2027-01-07'), null);
});

test('rappel : jamais pour une séance facultative ou masquée, un seul message si jour et semaine se cumulent', () => {
  assert.equal(rappel({ '2027-01-10': [{ t: 'Full body', lib: true, fac: true, done: false }, { t: 'X', lib: true, hid: true, done: false }] }, '2027-01-06'), null);
  const r = rappel({ '2027-01-05': [{ t: 'Haut', done: false }], '2027-01-10': [{ t: 'Footing', lib: true, done: false }] }, '2027-01-05');
  assert.match(r.body, /Haut.*aujourd'hui.*Footing.*— Jules$/);
  assert.match(rappel({ '2027-01-10': [{ t: 'Footing', lib: true, done: false }] }, '2027-01-05', { mg: { sem: ['Allez {prénom}, place {séance}.'] } }).body, /^Allez Alex, place « Footing »\. — Jules$/);
});

test('archives : une séance validée hors ligne pendant l\'archivage n\'est pas perdue', async () => {
  const { merge3: m3 } = await import('../src/diff.js');
  const s = { id: 'a', t: 'Bas', done: false };
  const base = { ses: { '2026-12-20': [s] } };
  const remote = { ses: {}, old: { '2026-12-20': [s] } };
  const local = { ses: { '2026-12-20': [{ ...s, done: true, rpe: 6 }] } };
  const out = m3(base, local, remote);
  assert.equal(out.ses['2026-12-20'][0].done, true);
  assert.equal(out.old['2026-12-20'].length, 1);
});
