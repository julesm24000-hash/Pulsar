/* Boîte de réception : notifications internes, bannière et notification système locale. */
import { collection, doc, limit, onSnapshot, orderBy, query, setDoc } from 'firebase/firestore';
import { db } from './firebase.js';
import { PX, ctx, cut, emitter, selfKey, store } from './ctx.js';

const changes = emitter();
const seenKey = () => 'px_inbox_seen_' + ctx.user.uid;
const seen = () => (ctx.user ? Number(store.get(seenKey())) || 0 : 0);
let stop = null;

PX.inbox = [];
PX.onInbox = changes.on;
PX.unread = () => PX.inbox.filter((i) => !i.read).length;
PX.markInboxRead = () => {
  if (!ctx.user || !PX.unread()) return;
  store.set(seenKey(), String(Math.max(seen(), ...PX.inbox.map((i) => i.ts))));
  PX.inbox = PX.inbox.map((i) => ({ ...i, read: true }));
  changes.emit(PX.inbox);
};

/** Dépose une notification. Le relais Apps Script (apps-script/) l’envoie ensuite sur le téléphone. */
export function post(to, item, id) {
  const col = collection(db, 'inbox', to, 'items');
  const data = {
    kind: item.kind, cid: item.cid ?? null, title: cut(item.title, 120), body: cut(item.body, 300),
    ts: Date.now(), by: ctx.user.uid, p: 0, // p=0 : pas encore envoyé sur les téléphones
  };
  return setDoc(id ? doc(col, id) : doc(col), data);
}

/** Le coach a-t-il coupé ce type de notification ? */
function silenced(i) {
  if (i.kind === 'test') return false;
  if (i.by === ctx.user.uid) return true;
  if (ctx.role !== 'coach') return false;
  const p = PX.prefs;
  return p.coachNotif === false || (i.kind === 'msg' && (p.allMsg === false || !!(p.muted && p.muted[i.cid])));
}

async function announce(items) {
  const last = items[0];
  const title = items.length > 1 ? `${items.length} nouvelles notifications` : last.title;
  const body = items.length > 1 ? last.title : last.body;
  if (document.visibilityState === 'visible') {
    // push() insère le titre en HTML : on retire les caractères dangereux.
    if (typeof window.push === 'function') window.push(title.replace(/[<>&"]/g, ''), body);
    return;
  }
  if (!('Notification' in window) || Notification.permission !== 'granted' || !navigator.serviceWorker) return;
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return;
  // Même étiquette et même id que la notification push : elles se remplacent au lieu de se doubler.
  const tag = last.kind + '-' + (last.cid ?? '');
  const shown = await reg.getNotifications({ tag });
  if (shown.some((n) => n.data && n.data.id === last.id)) return;
  await reg.showNotification(title, {
    body, tag, renotify: true, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', lang: 'fr',
    data: { id: last.id, kind: last.kind, cid: last.cid, url: './' },
  });
}

export function startInbox() {
  stopInbox();
  let first = true;
  const q = query(collection(db, 'inbox', selfKey(), 'items'), orderBy('ts', 'desc'), limit(40));
  stop = onSnapshot(q, (snap) => {
    const mark = seen();
    PX.inbox = snap.docs.map((d) => { const v = d.data(); return { ...v, id: d.id, read: v.ts <= mark }; });
    const known = first;
    first = false;
    if (!known) {
      const added = new Set(snap.docChanges().filter((c) => c.type === 'added').map((c) => c.doc.id));
      const fresh = PX.inbox.filter((i) => added.has(i.id) && !i.read && !silenced(i));
      if (fresh.length) announce(fresh).catch((e) => console.warn(e));
    }
    changes.emit(PX.inbox);
  }, (e) => console.warn('Notifications indisponibles :', e.code));
}

export function stopInbox() {
  if (stop) stop();
  stop = null;
}
