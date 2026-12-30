/* Fiches athlètes : écoute temps réel et envoi des changements.
   S, CL, ME, getC, render et alignW sont les variables globales de index.html. */
/* global S, CL, ME, render, alignW */
import { collection, doc, onSnapshot, query, setDoc, where } from 'firebase/firestore';
import { db } from './firebase.js';
import { PX, ctx, el, say } from './ctx.js';
import { events, hash, merge3 } from './diff.js';
import { fixClient, fixMsgs } from './fix.js';
import { post } from './inbox.js';

const known = {}; // id de fiche → dernier état envoyé ou reçu (JSON) ; ce qui en diffère reste à envoyer
const confirmed = {}; // id de fiche → dernier état confirmé par le serveur, base des fusions
const author = {}; // id de fiche → appareil qui a écrit cet état confirmé
const past = {}; // id de fiche → derniers états confirmés [empreinte, JSON]
const DEVICE = Math.random().toString(36).slice(2, 10); // cette page, pour cette ouverture
const retryAt = {}; // id de fiche → pas de nouvel essai avant cette heure
const notified = new Set();
let stop = null, timer = null, wantRender = false;

const pack = (c) => JSON.stringify({ ...c, _msgs: S.msgs[c.id] || [], _nOn: S.nOn[c.id] !== false });
const mine = () => CL.find((c) => c.uid === ctx.user.uid);

PX.hasProfile = () => !!ctx.user && (ctx.role === 'coach' || !!mine());

function install(json, uid) {
  const c = fixClient(JSON.parse(json));
  S.msgs[c.id] = fixMsgs(c._msgs || []);
  S.nOn[c.id] = c._nOn !== false;
  delete c._msgs;
  delete c._nOn;
  c.uid = uid;
  const i = CL.findIndex((x) => x.id === c.id);
  if (i < 0) CL.push(c); else CL[i] = c;
  return c;
}

/** Applique un document reçu. Rend true si l'affichage doit changer. */
function receive(snap) {
  const d = snap.data();
  let c;
  try { c = JSON.parse(d.json); } catch { return false; }
  // Une fiche ne peut pas se faire passer pour une autre : son contenu porte le même numéro que son document.
  if (!c || String(c.id) !== snap.id) return false;
  const uid = d.uid || '', local = CL.find((x) => x.id === c.id);
  // Notre propre écriture, pas encore confirmée : l'écran est déjà à jour.
  if (snap.metadata.hasPendingWrites && known[c.id] !== undefined) return false;
  const { _msgs = [], _nOn, ...rest } = c;
  const remote = JSON.stringify({ ...rest, uid, _msgs, _nOn: _nOn !== false });
  const last = confirmed[c.id], cur = local && pack(local);
  if (remote === last) { author[c.id] = d.src; return false; }
  let base = last ?? known[c.id];
  // L'autre partie a écrit sans avoir vu notre dernier envoi, et l'a donc écrasé : on repart de l'état
  // qu'elle connaissait, pour que nos changements soient conservés et renvoyés.
  if (last && author[c.id] === DEVICE && d.src !== DEVICE && d.base && d.base !== hash(last)) {
    const old = (past[c.id] || []).find((x) => x[0] === d.base);
    if (old) base = old[1];
  }
  // Garde ce qui a changé ici depuis la dernière version confirmée, envoyé ou non : si l'autre partie a écrit
  // en même temps, la version fusionnée diffère de `known` et repart au prochain passage de sync().
  const next = cur && base && cur !== base ? JSON.stringify(merge3(JSON.parse(base), JSON.parse(cur), JSON.parse(remote))) : remote;
  confirmed[c.id] = known[c.id] = remote;
  author[c.id] = d.src;
  past[c.id] = [[hash(remote), remote], ...(past[c.id] || [])].slice(0, 8);
  if (next === cur) return false;
  alignW(install(next, uid));
  return true;
}

const typing = () => {
  const a = document.activeElement;
  return a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) ? a : null;
};

/** Redessine, sauf pendant une saisie : dans ce cas, on attend que le champ soit quitté. */
function refresh() {
  const a = typing();
  if (a && a.closest('#phone') && !a.closest('#auth')) { wantRender = true; return; }
  render();
}
document.addEventListener('focusout', () => {
  if (!wantRender) return;
  setTimeout(() => {
    if (!wantRender || typing()) return;
    wantRender = false;
    render();
  }, 300);
});

// Mise en arrière-plan : envoyer tout de suite ce qui reste, la boucle s'arrête tant que l'app est cachée.
document.addEventListener('visibilitychange', () => { if (document.hidden) sync(); });

export function showWho() {
  const w = el('who');
  if (w && ctx.role) w.textContent = (ctx.role === 'coach' ? 'Coach' : 'Athlète') + (navigator.onLine ? '' : ' · hors ligne');
}

function notifyChanges(prev, json) {
  let list = [];
  try { list = events(prev ? JSON.parse(prev) : null, JSON.parse(json), ctx.role); } catch (e) { console.error(e); }
  for (const { to, id, item } of list) {
    if (notified.has(id)) continue;
    notified.add(id);
    const cid = JSON.parse(json).id;
    post(to, { ...item, cid }, id).catch((e) => console.warn('Notification non déposée :', e.code));
  }
}

/** Envoie les fiches modifiées sur cet appareil. */
export function sync() {
  if (!ctx.ready || !ctx.user) return;
  const list = ctx.role === 'coach' ? CL : CL.filter((c) => c.uid === ctx.user.uid || !c.uid);
  for (const c of list) {
    if (!c.uid && ctx.role === 'client') c.uid = ctx.user.uid;
    const json = pack(c), prev = known[c.id];
    if (prev === json || retryAt[c.id] > Date.now()) continue;
    known[c.id] = json;
    const data = { uid: c.uid || '', id: c.id, json, upd: Date.now(), src: DEVICE, base: hash(confirmed[c.id] || '') };
    const ref = doc(db, 'clients', String(c.id));
    // Fiche existante sans athlète : ne pas réécrire uid, l'athlète est peut-être en train de la réclamer.
    let write;
    if (!c.uid && prev !== undefined) { delete data.uid; write = setDoc(ref, data, { merge: true }); } else write = setDoc(ref, data);
    write.then(() => { delete retryAt[c.id]; }, (e) => {
      console.error(e);
      if (known[c.id] === json) { if (prev === undefined) delete known[c.id]; else known[c.id] = prev; }
      retryAt[c.id] = Date.now() + 8000;
      say('Enregistrement impossible, nouvel essai…');
    });
    notifyChanges(prev, json);
  }
}

/** Démarre l'écoute. onReady : premières données affichables ; onWait : rien en cache et serveur pas encore joint. */
export function startData({ onReady, onWait, onError }) {
  stopData();
  S.role = ctx.role;
  S.detail = null;
  S.sheet = null;
  let first = true;
  const col = collection(db, 'clients');
  const q = ctx.role === 'coach' ? col : query(col, where('uid', '==', ctx.user.uid));
  stop = onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
    let changed = false;
    snap.docChanges({ includeMetadataChanges: true }).forEach((ch) => {
      if (ch.type === 'removed') {
        const i = CL.findIndex((c) => String(c.id) === ch.doc.id);
        delete known[ch.doc.id];
        delete confirmed[ch.doc.id];
        delete author[ch.doc.id];
        delete past[ch.doc.id];
        delete retryAt[ch.doc.id];
        if (i >= 0) { CL.splice(i, 1); if (S.detail != null && !CL.some((c) => c.id === S.detail)) S.detail = null; changed = true; }
      } else if (receive(ch.doc)) changed = true;
    });
    if (ctx.role !== 'coach' && mine()) ME = mine().id;
    if (first) {
      // Vide mais non confirmé par le serveur : ne pas conclure que l'athlète n'a pas de fiche.
      if (snap.empty && snap.metadata.fromCache) { onWait(); return; }
      first = false;
      ctx.ready = true;
      onReady();
    } else if (changed) refresh();
  }, (e) => { console.error(e); ctx.ready = false; onError(e); });
  timer = setInterval(() => { if (!document.hidden) sync(); }, 1200);
}

export function stopData() {
  if (stop) stop();
  if (timer) clearInterval(timer);
  stop = timer = null;
  ctx.ready = false;
}

const createProfile = window.newClient;
window.newClient = function (answers, age) {
  createProfile(answers, age);
  const c = CL[CL.length - 1];
  if (c && ctx.role === 'client') { c.uid = ctx.user.uid; ME = c.id; }
  sync();
};

/** Toutes les fiches au format de sauvegarde. */
export const allProfiles = () => CL.map((c) => JSON.parse(pack(c)));
/** Attend l'arrivée de la fiche de l'athlète par l'écoute temps réel. */
export async function waitForMine(ms) {
  for (const end = Date.now() + ms; Date.now() < end;) {
    if (mine()) return mine().id;
    await new Promise((ok) => setTimeout(ok, 150));
  }
  return null;
}
