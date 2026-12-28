/**
 * Relais gratuit des notifications Pulsar (Google Apps Script, sans carte bancaire).
 * Chaque minute : envoie sur les téléphones les notifications en attente.
 * Vers 18 h : rappelle aux athlètes la séance du jour non validée.
 * Mise en service : voir NOTIFICATIONS.md.
 */
const PROJECT = 'pulsar-98d08';
const DB = 'projects/' + PROJECT + '/databases/(default)/documents';
const API = 'https://firestore.googleapis.com/v1/';
const FCM = 'https://fcm.googleapis.com/v1/projects/' + PROJECT + '/messages:send';
const TIME_ZONE = 'Europe/Paris';

/** À lancer une seule fois : crée les déclencheurs et vérifie l'accès à la base. */
function installer() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('envoyer').timeBased().everyMinutes(1).create();
  ScriptApp.newTrigger('rappels').timeBased().atHour(18).everyDays(1).inTimezone(TIME_ZONE).create();
  envoyer();
  Logger.log('Installation réussie.');
}

function envoyer() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return; // l'exécution précédente n'est pas finie
  try {
    const rows = call(API + DB + ':runQuery', 'post', {
      structuredQuery: {
        from: [{ collectionId: 'items', allDescendants: true }],
        where: { fieldFilter: { field: { fieldPath: 'p' }, op: 'EQUAL', value: { integerValue: '0' } } },
        limit: 50,
      },
    });
    rows.filter((r) => r.document).forEach((r) => {
      try { traiter(r.document); } catch (e) { console.error(r.document.name + ' : ' + e); }
    });
  } finally {
    lock.releaseLock();
  }
}

function traiter(doc) {
  const item = decode(doc.fields);
  const parts = doc.name.split('/'); // .../inbox/{toKey}/items/{id}
  const id = parts.pop(); parts.pop();
  const toKey = parts.pop();
  // Marqué avant l'envoi : jamais deux fois la même notification.
  call(API + doc.name + '?updateMask.fieldPaths=p', 'patch', { fields: { p: { integerValue: '1' } } });
  if (Date.now() - item.ts > 24 * 3600 * 1000) return; // trop ancienne
  destinataires(toKey, item).forEach((uid) => {
    const t = lire('tokens/' + uid);
    ((t && t.tokens) || []).forEach((token) => pousser(uid, token, item, id));
  });
}

function destinataires(toKey, item) {
  if (toKey !== 'coach') return [toKey];
  const rows = call(API + DB + ':runQuery', 'post', {
    structuredQuery: {
      from: [{ collectionId: 'profiles' }],
      where: { fieldFilter: { field: { fieldPath: 'role' }, op: 'EQUAL', value: { stringValue: 'coach' } } },
    },
  });
  return rows.filter((r) => r.document)
    .map((r) => r.document.name.split('/').pop())
    .filter((uid) => !(item.by === uid && item.kind !== 'test') && !coupee(lire('prefs/' + uid), item));
}

/** Le coach a-t-il coupé cette notification ? */
function coupee(prefs, item) {
  if (!prefs || item.kind === 'test') return false;
  if (prefs.coachNotif === false) return true;
  return item.kind === 'msg' && (prefs.allMsg === false || !!(prefs.muted && prefs.muted[item.cid]));
}

function pousser(uid, token, item, id) {
  const texte = (v) => (v === null || v === undefined ? '' : String(v));
  const res = fetchJson(FCM, 'post', {
    message: {
      token: token,
      data: { title: texte(item.title) || 'Pulsar', body: texte(item.body), kind: texte(item.kind), cid: texte(item.cid), id: id },
      webpush: { headers: { Urgency: 'high', TTL: '86400' } },
    },
  });
  if (res.code === 404 || /UNREGISTERED/.test(res.text)) { // téléphone désinscrit : on oublie son jeton
    call(API + DB + ':commit', 'post', {
      writes: [{ transform: { document: DB + '/tokens/' + uid, fieldTransforms: [{ fieldPath: 'tokens', removeAllFromArray: { values: [{ stringValue: token }] } }] } }],
    });
  } else if (res.code >= 300) {
    console.warn('Envoi refusé (' + res.code + ') : ' + res.text);
  }
}

/** Rappel du jour, un seul par athlète (identifiant fixe). */
function rappels() {
  const day = Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd');
  let page = '';
  do {
    const res = call(API + DB + '/clients?pageSize=100' + (page ? '&pageToken=' + encodeURIComponent(page) : ''), 'get');
    (res.documents || []).forEach((d) => {
      const data = decode(d.fields);
      const r = rappelPour(data, day);
      if (!r) return;
      const url = API + DB + '/inbox/' + data.uid + '/items?documentId=rappel-' + day;
      const out = fetchJson(url, 'post', { fields: encode(r) });
      if (out.code >= 300 && out.code !== 409) console.warn('Rappel non créé : ' + out.text);
    });
    page = res.nextPageToken || '';
  } while (page);
}

function rappelPour(data, day) {
  if (!data.uid) return null;
  let c;
  try { c = JSON.parse(data.json); } catch (e) { return null; }
  if (c._nOn === false || c.arch) return null;
  const todo = ((c.ses && c.ses[day]) || []).filter((s) => s && !s.done && !s.hid);
  if (!todo.length) return null;
  const noms = todo.map((s) => s.t || 'ta séance').join(' et ');
  const verbe = todo.length > 1 ? 'sont prévues' : 'est prévue';
  return {
    kind: 'rappel', cid: c.id === undefined ? null : c.id, title: 'Rappel de ton coach',
    body: 'Petit rappel' + (c.pre ? ' ' + c.pre : '') + ' : ' + noms + ' ' + verbe + " aujourd'hui. Dix minutes suffisent pour commencer. — Jules",
    ts: Date.now(), by: 'system', p: 0,
  };
}

/* ---------- accès Firebase ---------- */

function jeton() {
  const cache = CacheService.getScriptCache();
  const connu = cache.get('jeton');
  if (connu) return connu;
  const cle = PropertiesService.getScriptProperties().getProperty('SERVICE_ACCOUNT');
  if (!cle) throw new Error('La propriété SERVICE_ACCOUNT est vide (voir NOTIFICATIONS.md).');
  const compte = JSON.parse(cle);
  const b64 = (o) => Utilities.base64EncodeWebSafe(JSON.stringify(o)).replace(/=+$/, '');
  const now = Math.floor(Date.now() / 1000);
  const base = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({
    iss: compte.client_email,
    scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  });
  const sig = Utilities.base64EncodeWebSafe(Utilities.computeRsaSha256Signature(base, compte.private_key)).replace(/=+$/, '');
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post',
    payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: base + '.' + sig },
  });
  const token = JSON.parse(res.getContentText()).access_token;
  cache.put('jeton', token, 3000);
  return token;
}

function fetchJson(url, method, body) {
  const options = { method: method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + jeton() } };
  if (body) { options.contentType = 'application/json'; options.payload = JSON.stringify(body); }
  const res = UrlFetchApp.fetch(url, options);
  return { code: res.getResponseCode(), text: res.getContentText() };
}

function call(url, method, body) {
  const res = fetchJson(url, method, body);
  if (res.code >= 300) throw new Error(res.code + ' ' + res.text);
  return JSON.parse(res.text);
}

function lire(path) {
  const res = fetchJson(API + DB + '/' + path, 'get');
  if (res.code === 404) return null;
  if (res.code >= 300) throw new Error(res.code + ' ' + res.text);
  return decode(JSON.parse(res.text).fields);
}

function valeur(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(valeur);
  if ('mapValue' in v) return decode(v.mapValue.fields);
  return null;
}

function decode(fields) {
  const out = {};
  Object.keys(fields || {}).forEach((k) => { out[k] = valeur(fields[k]); });
  return out;
}

function encode(o) {
  const out = {};
  Object.keys(o).forEach((k) => {
    const v = o[k];
    out[k] = v === null ? { nullValue: null } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: String(v) };
  });
  return out;
}
