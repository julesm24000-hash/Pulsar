/* Point d'entrée : connexion, rôle, démarrage des modules. Compilé en sync.js par « npm run build ». */
/* global S, A, render */
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { doc, getDoc, setDoc, writeBatch } from 'firebase/firestore';
import { auth, db } from './firebase.js';
import { PX, ctx, say } from './ctx.js';
import { frError } from './errors.js';
import { hideScreen, loading, login, problem, signup } from './screens.js';
import { showWho, startData, stopData, sync } from './data.js';
import { startInbox, stopInbox } from './inbox.js';
import { forgetDevice, refreshPush } from './push.js';
import { loadPrefs } from './prefs.js';
import { startReports, stopReports } from './reports.js';
import './coach.js';
import './updates.js';

/** Rôle du compte. Le tout premier compte devient coach (marqueur config/bootstrap). */
async function loadRole(user) {
  const ref = doc(db, 'profiles', user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) return snap.data().role;
  const base = { email: user.email || '', created: Date.now() };
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'config', 'bootstrap'), { uid: user.uid });
    batch.set(ref, { ...base, role: 'coach' });
    await batch.commit();
    return 'coach';
  } catch {
    await setDoc(ref, { ...base, role: 'client' });
    return 'client';
  }
}

function askProfile() {
  if (typeof window.PX_onNoProfile === 'function') { window.PX_onNoProfile(); return; }
  const b = document.createElement('button');
  b.dataset.onb = 'start';
  document.body.appendChild(b);
  b.click();
  b.remove();
}

async function logout() {
  if (ctx.leaving) return;
  try {
    sync();
    ctx.leaving = true;
    if (ctx.user) await forgetDevice();
    stopAll();
    await signOut(auth);
  } finally { location.reload(); }
}
PX.logout = logout;
A.logout = logout;

let run = 0;
function stopAll() {
  run++;
  stopData();
  stopInbox();
  stopReports();
}

async function boot(user) {
  stopAll();
  const id = run;
  const created = signup.fresh;
  ctx.user = user;
  PX.uid = user.uid;
  PX.email = user.email;
  loading(created ? 'Compte créé. Je prépare ton espace…' : 'Chargement…');

  const again = { retry: () => boot(user), logout };
  const intro = created ? 'Ton compte est bien créé, mais le chargement a échoué. ' : '';
  let slow = setTimeout(() => {
    if (id === run) problem(intro + (navigator.onLine ? 'Le chargement prend plus de temps que prévu.' : 'Tu es hors ligne. Reconnecte-toi à internet pour charger tes données.'), again);
  }, 12000);
  const fail = (e) => {
    if (id !== run || ctx.leaving) return;
    clearTimeout(slow);
    console.error(e);
    problem(intro + (navigator.onLine ? frError(e, 'Chargement impossible') : 'Tu es hors ligne. Reconnecte-toi à internet pour charger tes données.'), again);
  };

  try {
    const [role] = await Promise.all([loadRole(user), loadPrefs()]);
    if (id !== run) return;
    ctx.role = PX.role = role;
    startData({
      onReady() {
        clearTimeout(slow);
        signup.fresh = false;
        hideScreen();
        showWho();
        try { render(); } catch (e) { console.error(e); }
        startInbox();
        startReports();
        refreshPush();
        if (created) say('Compte créé, bienvenue sur Pulsar.');
        if (role === 'client' && !PX.hasProfile()) askProfile();
      },
      onWait() {
        if (navigator.onLine) return;
        clearTimeout(slow);
        problem('Tu es hors ligne et tes données ne sont pas encore sur cet appareil. Reconnecte-toi à internet.', again);
      },
      onError: fail,
    });
  } catch (e) { fail(e); }
}

onAuthStateChanged(auth, (user) => {
  if (ctx.leaving) return;
  // Compte changé ou fermé depuis un autre onglet : on repart d'une page vierge, sans données de l'ancien compte.
  if (ctx.user && (!user || user.uid !== ctx.user.uid)) { location.reload(); return; }
  if (!user) { login('in'); return; }
  boot(user);
});

window.addEventListener('online', showWho);
window.addEventListener('offline', showWho);
