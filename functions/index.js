/* Région des fonctions. Elle doit correspondre à l'emplacement de la base Firestore
   (console Firebase > Firestore Database) :
     eur3 ou europe-west1 → 'europe-west1'
     nam5                 → 'us-central1'
     autre (ex. europe-west9, Paris) → le même nom que l'emplacement affiché. */
const REGION = 'europe-west1';
const TIME_ZONE = 'Europe/Paris';

const { setGlobalOptions, logger } = require('firebase-functions/v2');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const { localDate, reminderFor, muted } = require('./lib');

initializeApp();
setGlobalOptions({ region: REGION, maxInstances: 5, memory: '256MiB' });
const db = getFirestore();

const DEAD = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);

/** Comptes à prévenir pour un élément de inbox/{toKey}. */
async function recipients(toKey, item) {
  if (toKey !== 'coach') return [toKey];
  const coaches = await db.collection('profiles').where('role', '==', 'coach').get();
  const out = [];
  for (const { id } of coaches.docs) {
    if (item.by === id && item.kind !== 'test') continue; // pas de notification pour ses propres actions
    const prefs = await db.doc('prefs/' + id).get();
    if (!muted(prefs.data(), item)) out.push(id);
  }
  return out;
}

/** Chaque notification interne est envoyée sur les téléphones du destinataire. */
exports.onInboxItem = onDocumentCreated('inbox/{toKey}/items/{id}', async (event) => {
  const item = event.data && event.data.data();
  if (!item) return;
  const targets = []; // { uid, token }
  for (const uid of await recipients(event.params.toKey, item)) {
    const t = await db.doc('tokens/' + uid).get();
    for (const token of (t.data() && t.data().tokens) || []) targets.push({ uid, token });
  }
  if (!targets.length) return;

  const res = await getMessaging().sendEachForMulticast({
    tokens: targets.slice(0, 500).map((t) => t.token),
    data: {
      title: String(item.title || 'Pulsar'), body: String(item.body || ''),
      kind: String(item.kind || ''), cid: String(item.cid ?? ''), id: event.params.id,
    },
    webpush: { headers: { Urgency: 'high', TTL: '86400' } },
  });

  await Promise.all(res.responses.map((r, i) => {
    if (r.success) return null;
    const { uid, token } = targets[i];
    if (!DEAD.has(r.error.code)) { logger.warn('Envoi échoué', { code: r.error.code, uid }); return null; }
    return db.doc('tokens/' + uid).update({ tokens: FieldValue.arrayRemove(token) });
  }));
  logger.info('Notifications envoyées', { ok: res.successCount, echecs: res.failureCount, type: item.kind });
});

/** Rappel de 18 h aux athlètes dont la séance du jour n'est pas validée. */
exports.dailyReminder = onSchedule({ schedule: '0 18 * * *', timeZone: TIME_ZONE }, async () => {
  const day = localDate(new Date(), TIME_ZONE);
  const clients = await db.collection('clients').get();
  let sent = 0;
  for (const d of clients.docs) {
    const r = reminderFor(d.data(), day);
    if (!r) continue;
    try {
      // create() échoue si le rappel du jour existe déjà : un seul rappel par athlète et par jour.
      await db.doc(`inbox/${r.uid}/items/rappel-${day}`).create({ ...r.item, ts: Date.now(), by: 'system' });
      sent++;
    } catch (e) {
      if (e.code !== 6) logger.error('Rappel non créé', { uid: r.uid, code: e.code });
    }
  }
  logger.info('Rappels du jour', { jour: day, envoyes: sent });
});
