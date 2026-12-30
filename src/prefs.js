/* Préférences du compte (notifications et messagerie du coach, modèles). */
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase.js';
import { PX, atMost, ctx, emitter, store } from './ctx.js';
import { frError } from './errors.js';

const changes = emitter();
const cacheKey = () => 'px_prefs_' + ctx.user.uid;
let loaded = false;

PX.prefs = { coachNotif: true, allMsg: true, muted: {}, templates: [], exos: {} };
let onServer = false; // préférences du serveur lues au moins une fois
PX.onPrefs = (cb) => { if (loaded) cb(PX.prefs); return changes.on(cb); };

const apply = (v) => { Object.assign(PX.prefs, v); loaded = true; changes.emit(PX.prefs); };

/** Rend la main au bout de 2,5 s au plus : la copie locale sert en attendant le serveur. */
export async function loadPrefs() {
  try { const c = JSON.parse(store.get(cacheKey())); if (c) Object.assign(PX.prefs, c); } catch { /* copie illisible */ }
  const read = getDoc(doc(db, 'prefs', ctx.user.uid))
    .then((d) => { onServer = true; apply(d.exists() ? d.data() : {}); if (d.exists()) store.set(cacheKey(), JSON.stringify(PX.prefs)); })
    .catch((e) => { console.warn('Préférences indisponibles :', e.code); apply({}); });
  await atMost(read, 2500);
}

PX.savePrefs = async () => {
  if (!ctx.user) return;
  const data = JSON.parse(JSON.stringify(PX.prefs));
  store.set(cacheKey(), JSON.stringify(data));
  changes.emit(PX.prefs);
  // Copie du serveur jamais lue : la relire d'abord, sinon un appareil neuf effacerait les modèles et les exercices.
  if (!onServer) {
    let d;
    try { d = await atMost(getDoc(doc(db, 'prefs', ctx.user.uid)), 6000); } catch { /* hors ligne */ }
    if (!d) throw new Error('Enregistrement impossible : vérifie ta connexion.');
    onServer = true;
    const old = d.exists() ? d.data() : {}, ids = new Set((data.templates || []).map((t) => t.id));
    data.templates = [...(old.templates || []).filter((t) => !ids.has(t.id)), ...(data.templates || [])];
    data.exos = { ...(old.exos || {}), ...(data.exos || {}) };
    Object.assign(PX.prefs, { templates: data.templates, exos: data.exos });
    changes.emit(PX.prefs);
  }
  // mergeFields remplace chaque champ en entier : une clé retirée de `muted` disparaît bien du serveur.
  try { await atMost(setDoc(doc(db, 'prefs', ctx.user.uid), data, { mergeFields: Object.keys(data) }), 6000); }
  catch (e) { throw new Error(frError(e, 'Enregistrement impossible')); }
};
