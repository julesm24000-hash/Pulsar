/* Notifications sur le téléphone (Firebase Cloud Messaging). */
import { deleteToken, getMessaging, getToken, isSupported } from 'firebase/messaging';
import { arrayRemove, arrayUnion, doc, setDoc } from 'firebase/firestore';
import { app, db } from './firebase.js';
import { VAPID_KEY } from './config.js';
import { PX, atMost, ctx, selfKey, store } from './ctx.js';
import { frError } from './errors.js';
import { post } from './inbox.js';

const tokKey = () => 'px_push_' + ctx.user.uid;
const offKey = () => 'px_push_off_' + ctx.user.uid;

export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isInstalled = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

PX.pushState = () => {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const permission = supported ? Notification.permission : 'unsupported';
  return {
    supported,
    needsInstall: isIOS() && !isInstalled(),
    permission,
    enabled: permission === 'granted' && !!ctx.user && !!store.get(tokKey()),
  };
};

const saveToken = (value) => setDoc(doc(db, 'tokens', ctx.user.uid), { tokens: value, upd: Date.now() }, { merge: true });

async function options() {
  const reg = await navigator.serviceWorker.register('sw.js');
  await navigator.serviceWorker.ready;
  return { serviceWorkerRegistration: reg, ...(VAPID_KEY ? { vapidKey: VAPID_KEY } : {}) };
}

async function register() {
  const token = await getToken(getMessaging(app), await options());
  if (!token) throw new Error('jeton vide');
  const old = store.get(tokKey());
  if (old && old !== token) await atMost(saveToken(arrayRemove(old)), 5000);
  await atMost(saveToken(arrayUnion(token)), 8000);
  store.set(tokKey(), token);
}

function pushError(e) {
  console.error(e);
  const c = (e && e.code) || '';
  if (c === 'messaging/permission-blocked') return new Error('Les notifications sont bloquées. Autorise-les pour Pulsar dans les réglages de ton téléphone.');
  if (c === 'messaging/unsupported-browser') return new Error('Ce navigateur ne gère pas les notifications. Essaie avec Chrome, Edge ou Safari.');
  if (c === 'permission-denied') return new Error(frError(e));
  if (!navigator.onLine) return new Error('Pas de connexion internet. Réessaie une fois connecté.');
  if (c === 'messaging/token-subscribe-failed' || (e && e.name === 'AbortError')) return new Error('Le service de notifications ne répond pas. Vérifie ta connexion puis réessaie.');
  return new Error(frError(e, 'Activation impossible'));
}

PX.enablePush = async () => {
  if (!ctx.user) throw new Error('Connecte-toi d’abord.');
  const st = PX.pushState();
  if (st.needsInstall) throw new Error('Sur iPhone, ajoute d’abord Pulsar à ton écran d’accueil depuis Safari (Partager, puis Sur l’écran d’accueil), et ouvre l’app depuis son icône.');
  if (!st.supported) throw new Error('Ce navigateur ne gère pas les notifications. Essaie avec Chrome, Edge ou Safari.');
  // À appeler directement depuis un clic : rien d'asynchrone avant la demande de permission (exigence d'iOS).
  const perm = await Notification.requestPermission();
  if (perm === 'denied') throw new Error('Les notifications sont bloquées. Autorise-les pour Pulsar dans les réglages de ton téléphone.');
  if (perm !== 'granted') throw new Error('Notifications non activées : accepte la demande d’autorisation pour les recevoir.');
  try {
    if (!(await isSupported())) throw Object.assign(new Error(), { code: 'messaging/unsupported-browser' });
    await register();
    store.del(offKey());
  } catch (e) { throw pushError(e); }
  return PX.pushState();
};

async function dropToken() {
  const token = store.get(tokKey());
  store.del(tokKey());
  if (!token) return;
  await atMost(saveToken(arrayRemove(token)), 4000);
  try {
    const m = getMessaging(app);
    await getToken(m, await options()); // associe notre service worker avant la suppression
    await deleteToken(m);
  } catch (e) { console.warn('Jeton non supprimé chez Google :', e); }
}

PX.disablePush = async () => {
  if (!ctx.user) return PX.pushState();
  store.set(offKey(), '1');
  try { await dropToken(); } catch (e) { throw new Error(frError(e, 'Désactivation impossible')); }
  return PX.pushState();
};

PX.testPush = async () => {
  if (!ctx.user) throw new Error('Connecte-toi d’abord.');
  try {
    await atMost(post(selfKey(), { kind: 'test', title: 'Notification de test', body: 'Si tu lis ceci sur ton téléphone, tout fonctionne.' }), 8000);
  } catch (e) { throw new Error(frError(e, 'Envoi impossible')); }
};

/** Au démarrage : renouvelle le jeton si l'autorisation est déjà donnée et que rien n'a été coupé à la main. */
export async function refreshPush() {
  const st = PX.pushState();
  if (!st.supported || st.permission !== 'granted' || store.get(offKey()) || !navigator.onLine) return;
  try { if (await isSupported()) await register(); } catch (e) { console.warn('Jeton de notification non renouvelé :', e); }
}

/** À la déconnexion : ce téléphone ne doit plus recevoir les notifications de ce compte. */
export const forgetDevice = () => atMost(dropToken().catch((e) => console.warn(e)), 3000);
