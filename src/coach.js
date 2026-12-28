/* Invitations (fiche préparée par le coach) et sauvegarde. */
/* global getC */
import { collection, deleteDoc, doc, getDoc, getDocs, limit, query, setDoc, where, writeBatch } from 'firebase/firestore';
import { db } from './firebase.js';
import { APP_VERSION } from './config.js';
import { PX, atMost, ctx, el } from './ctx.js';
import { allProfiles, sync, waitForMine } from './data.js';
import { OFFLINE, frError } from './errors.js';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sans O, 0, I, 1, L
const LATE = Symbol('trop long');
const TOO_LONG = 'Le serveur ne répond pas. Vérifie ta connexion puis réessaie.';

PX.createInvite = async (cid) => {
  if (ctx.role !== 'coach') throw new Error('Réservé au coach.');
  const c = getC(+cid);
  if (!c) throw new Error('Fiche introuvable.');
  if (c.uid) throw new Error('Cette fiche est déjà reliée à un compte.');
  if (!navigator.onLine) throw new Error(OFFLINE);
  sync(); // la fiche doit exister sur le serveur avant l'invitation
  const code = Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => ALPHABET[n % ALPHABET.length]).join('');
  let r;
  try { r = await atMost(setDoc(doc(db, 'invites', code), { cid: c.id, by: ctx.user.uid, ts: Date.now() }), 12000, LATE); }
  catch (e) { throw new Error(frError(e, 'Création impossible')); }
  if (r === LATE) throw new Error(TOO_LONG);
  return code;
};

PX.claimInvite = async (input) => {
  const unknown = 'Code inconnu ou déjà utilisé.';
  if (ctx.role !== 'client') throw new Error('Réservé aux athlètes.');
  if (PX.hasProfile()) throw new Error('Tu as déjà une fiche.');
  const code = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 8) throw new Error('Le code contient 8 caractères.');
  if (!navigator.onLine) throw new Error(OFFLINE);
  let inv;
  try { inv = await atMost(getDoc(doc(db, 'invites', code)), 12000, LATE); }
  catch (e) { throw new Error(frError(e)); }
  if (inv === LATE) throw new Error(TOO_LONG);
  if (!inv.exists()) throw new Error(unknown);
  // Les règles vérifient que l'invitation correspond à la fiche et que celle-ci est encore libre :
  // la fiche n'est donc jamais lisible avant d'être réclamée.
  const batch = writeBatch(db);
  batch.update(doc(db, 'clients', String(inv.data().cid)), { uid: ctx.user.uid, invite: code, upd: Date.now() });
  batch.delete(doc(db, 'invites', code));
  let r;
  try { r = await atMost(batch.commit(), 12000, LATE); }
  catch (e) { throw new Error(e.code === 'permission-denied' || e.code === 'not-found' ? unknown : frError(e)); }
  if (r === LATE) throw new Error(TOO_LONG);
  const id = await waitForMine(10000);
  if (el('onb')) el('onb').classList.remove('on');
  return id;
};

PX.exportAll = async () => {
  if (ctx.role !== 'coach') throw new Error('Réservé au coach.');
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const data = { application: 'Pulsar', version: APP_VERSION, date: new Date().toISOString(), clients: allProfiles(), reports: PX.reports };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `pulsar-sauvegarde-${day}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return data.clients.length;
};

/** Suppression définitive d'une fiche (appelée par l'écran des archives, après confirmation). */
window.PX_deleteClient = async (cid) => {
  if (ctx.role !== 'coach') throw new Error('Réservé au coach.');
  await deleteDoc(doc(db, 'clients', String(cid)));
  // Les notifications du coach citent des messages et des commentaires de séance : on les efface aussi.
  try {
    const items = await getDocs(query(collection(db, 'inbox', 'coach', 'items'), where('cid', '==', +cid), limit(500)));
    const batch = writeBatch(db);
    items.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (e) { console.warn('Notifications de la fiche non effacées :', e.code); }
};
