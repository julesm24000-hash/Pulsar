/* Signalements de bugs et d'idées. */
import { collection, doc, limit, onSnapshot, orderBy, query, setDoc, updateDoc } from 'firebase/firestore';
import { db } from './firebase.js';
import { APP_VERSION } from './config.js';
import { PX, atMost, ctx, cut, emitter } from './ctx.js';
import { frError } from './errors.js';
import { post } from './inbox.js';
import { isInstalled } from './push.js';

const MAX_CTX = 20000;
const CATS = { bug: 'Bug', affichage: 'Affichage', idee: 'Idée' };
const STATUS = { new: 'Nouveau', seen: 'Vu', done: 'Traité' };
const FIELDS = [ // libellé, puis noms de clés acceptés dans ctx
  ['Version de l’app', ['version', 'app', 'v']],
  ['Écran', ['ecran', 'écran', 'screen']],
  ['Navigateur', ['navigateur', 'ua', 'browser']],
  ['Mode installé', ['installe', 'installé', 'standalone', 'installed']],
  ['Réseau', ['reseau', 'réseau', 'online', 'network']],
  ['Erreurs récentes', ['erreurs', 'errors', 'errs']],
  ['Dernières actions', ['actions', 'lastActions', 'trail']],
];
const changes = emitter();
let stop = null;

PX.version = APP_VERSION;
PX.reports = [];
PX.onReports = changes.on;

function packCtx(input) {
  const c = input && typeof input === 'object' ? { ...input } : input ? { note: String(input) } : {};
  const fill = (i, v) => { if (!FIELDS[i][1].some((k) => c[k] !== undefined)) c[FIELDS[i][1][0]] = v; };
  fill(0, APP_VERSION);
  fill(2, navigator.userAgent);
  fill(3, isInstalled());
  fill(4, navigator.onLine);
  let s = JSON.stringify(c);
  // Trop long : on retire d'abord les plus anciennes entrées des listes.
  while (s.length > MAX_CTX) {
    const k = Object.keys(c).filter((x) => Array.isArray(c[x]) && c[x].length > 1).sort((a, b) => JSON.stringify(c[b]).length - JSON.stringify(c[a]).length)[0];
    if (!k) break;
    c[k] = c[k].slice(Math.ceil(c[k].length / 2));
    s = JSON.stringify(c);
  }
  return s.slice(0, MAX_CTX);
}

PX.sendReport = async ({ cat, text, ctx: extra } = {}) => {
  if (!ctx.user) throw new Error('Connecte-toi d’abord.');
  text = String(text || '').trim().slice(0, 5000);
  if (!text) throw new Error('Décris le problème en quelques mots.');
  if (!CATS[cat]) cat = 'bug';
  const ref = doc(collection(db, 'reports'));
  try {
    await atMost(setDoc(ref, {
      by: ctx.user.uid, email: ctx.user.email || '', role: ctx.role, cat, text, ctx: packCtx(extra), status: 'new', ts: Date.now(),
    }), 8000);
  } catch (e) { throw new Error(frError(e, 'Envoi impossible')); }
  post('coach', { kind: 'bug', title: 'Signalement : ' + CATS[cat], body: cut(text, 140) }).catch((e) => console.warn(e));
  return ref.id;
};

PX.setReportStatus = async (id, status) => {
  if (!STATUS[status]) throw new Error('Statut inconnu.');
  try { await atMost(updateDoc(doc(db, 'reports', id), { status }), 6000); }
  catch (e) { throw new Error(frError(e, 'Mise à jour impossible')); }
};

const when = (ts) => new Date(ts).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'full', timeStyle: 'medium' });

function show(v) {
  if (typeof v === 'boolean') return v ? 'oui' : 'non';
  if (v === null || typeof v !== 'object') return String(v);
  if (Array.isArray(v)) return v.map(show).join(', ');
  return Object.entries(v).map(([k, x]) => ((k === 'ts' || k === 't') && x > 1e12
    ? new Date(x).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris' }) : `${k}=${show(x)}`)).join(' · ');
}

PX.reportToText = (r) => {
  let c = r.ctx;
  if (typeof c === 'string') { try { c = JSON.parse(c); } catch { c = { 'contexte brut': c }; } }
  c = { ...c };
  const L = [
    `# Signalement Pulsar : ${CATS[r.cat] || r.cat}`, '',
    `- Date : ${when(r.ts)} (heure de Paris)`,
    `- Auteur : ${r.email || r.by} (${r.role === 'coach' ? 'coach' : 'athlète'})`,
    `- Statut : ${STATUS[r.status] || r.status}`,
    `- Référence : ${r.id}`, '',
    '## Description (texte écrit par l’utilisateur)', '',
    ...String(r.text).split('\n').map((l) => '> ' + l), '', '## Contexte', '',
  ];
  const line = (label, v) => {
    if (!Array.isArray(v)) { L.push(`- ${label} : ${show(v)}`); return; }
    L.push(`- ${label} :${v.length ? '' : ' aucune'}`);
    v.forEach((x) => L.push('  - ' + show(x).replace(/\n/g, '\n    ')));
  };
  for (const [label, keys] of FIELDS) {
    const k = keys.find((x) => c[x] !== undefined);
    if (!k) { L.push(`- ${label} : non renseigné`); continue; }
    line(label, label === 'Réseau' && typeof c[k] === 'boolean' ? (c[k] ? 'en ligne' : 'hors ligne') : c[k]);
    delete c[k];
  }
  for (const [k, v] of Object.entries(c)) line(k, v);
  return L.join('\n');
};

export function startReports() {
  stopReports();
  if (ctx.role !== 'coach') return;
  stop = onSnapshot(query(collection(db, 'reports'), orderBy('ts', 'desc'), limit(100)), (snap) => {
    PX.reports = snap.docs.map((d) => {
      const r = { ...d.data(), id: d.id };
      try { r.ctx = JSON.parse(r.ctx); } catch { /* laissé en texte */ }
      return r;
    });
    changes.emit(PX.reports);
  }, (e) => console.warn('Signalements indisponibles :', e.code));
}

export function stopReports() {
  if (stop) stop();
  stop = null;
}
