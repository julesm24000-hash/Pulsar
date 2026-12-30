/**
 * Relais gratuit des notifications Pulsar (Google Apps Script, sans carte bancaire).
 * Chaque minute : envoie sur les téléphones les notifications en attente.
 * Vers 18 h : rappelle aux athlètes la séance du jour non validée.
 * Toutes les 5 minutes : envoie au coach, par e-mail, la fiche PDF de chaque nouvel athlète.
 * Mise en service : voir NOTIFICATIONS.md.
 */
const PROJECT = 'pulsar-98d08';
const DB = 'projects/' + PROJECT + '/databases/(default)/documents';
const API = 'https://firestore.googleapis.com/v1/';
const FCM = 'https://fcm.googleapis.com/v1/projects/' + PROJECT + '/messages:send';
const TIME_ZONE = 'Europe/Paris';

/** À lancer une seule fois : crée les déclencheurs et vérifie l'accès à la base. */
function installer() {
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL); // redemande les autorisations manquantes (e-mail)
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('envoyer').timeBased().everyMinutes(1).create();
  ScriptApp.newTrigger('rappels').timeBased().atHour(18).everyDays(1).inTimezone(TIME_ZONE).create();
  ScriptApp.newTrigger('fiches').timeBased().everyMinutes(5).create();
  envoyer();
  // Première installation : les fiches déjà remplies ne sont pas renvoyées.
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('FICHES')) {
    props.setProperty('FICHES', JSON.stringify(fichesCompletes().map((c) => c.cle)));
  }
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

/** Phrase du rappel : celle écrite pour l'athlète, sinon celle du coach, sinon celle d'origine. cle : rem (jour) ou sem (semaine). */
function phraseRappel(c, cle, noms, base) {
  const lire = (m) => (m && Array.isArray(m[cle]) ? m[cle] : []).filter((t) => typeof t === 'string' && t.trim());
  const choix = [lire(c.mp), lire(c.mg), [base]].filter((l) => l.length)[0];
  const t = choix[Math.floor(Math.random() * choix.length)]
    .replace(/\{\s*pr[ée]nom\s*\}/gi, () => c.pre || '').replace(/\{\s*s[ée]ance\s*\}/gi, () => noms)
    .replace(/\{[^}]*\}/g, '').replace(/^[\s,]+/, '').replace(/ {2,}/g, ' ').trim();
  return (t.charAt(0).toUpperCase() + t.slice(1)).slice(0, 460);
}

/** Dimanche de la semaine : les séances en placement libre y sont rangées tant qu'elles ne sont pas faites. */
function dimanche(day) {
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + (7 - d.getUTCDay()) % 7);
  return d.toISOString().slice(0, 10);
}

function rappelPour(data, day) {
  if (!data.uid) return null;
  let c;
  try { c = JSON.parse(data.json); } catch (e) { return null; }
  if (c._nOn === false || c.arch) return null;
  // Les séances facultatives ne sont jamais rappelées.
  const reste = (d) => ((c.ses && c.ses[d]) || []).filter((s) => s && !s.done && !s.hid && !s.fac);
  const jour = reste(day).filter((s) => !s.lib), semaine = reste(dimanche(day)).filter((s) => s.lib);
  if (!jour.length && !semaine.length) return null;
  const noms = (l) => l.map((s) => '« ' + (s.t || 'ta séance') + ' »').join(' et ');
  const textes = [];
  if (jour.length) textes.push(phraseRappel(c, 'rem', noms(jour), '{prénom}, {séance} ' + (jour.length > 1 ? 'sont prévues' : 'est prévue') + " aujourd'hui. Dix minutes suffisent pour commencer."));
  if (semaine.length) textes.push(phraseRappel(c, 'sem', noms(semaine), jour.length ? 'Et cette semaine, il te reste {séance}, le jour de ton choix.' : '{prénom}, il te reste {séance} à faire cette semaine, le jour de ton choix.'));
  return {
    kind: 'rappel', cid: c.id === undefined ? null : c.id, title: 'Rappel de ton coach',
    body: textes.join(' ') + ' — Jules',
    ts: Date.now(), by: 'system', p: 0,
  };
}

/* ---------- fiche d'un nouvel athlète, envoyée par e-mail ---------- */

/** Fiches dont l'athlète a un compte et a fini de renseigner ses informations. */
function fichesCompletes() {
  const out = [];
  let page = '';
  do {
    const res = call(API + DB + '/clients?pageSize=100' + (page ? '&pageToken=' + encodeURIComponent(page) : ''), 'get');
    (res.documents || []).forEach((d) => {
      const data = decode(d.fields);
      if (!data.uid) return;
      let c;
      try { c = JSON.parse(data.json); } catch (e) { return; }
      if (c.prov || c.arch || !c.pre) return;
      c.cle = d.name.split('/').pop();
      out.push(c);
    });
    page = res.nextPageToken || '';
  } while (page);
  return out;
}

function fiches() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const connu = props.getProperty('FICHES');
    if (!connu) return; // lancer d'abord installer
    const envoyees = JSON.parse(connu);
    fichesCompletes().filter((c) => envoyees.indexOf(c.cle) < 0).forEach((c) => {
      try {
        envoyerFiche(c);
        envoyees.push(c.cle); // noté après l'envoi : un échec sera retenté
        props.setProperty('FICHES', JSON.stringify(envoyees));
      } catch (e) {
        console.error('Fiche ' + c.cle + ' non envoyée : ' + e);
      }
    });
  } finally {
    lock.releaseLock();
  }
}

/** À lancer à la main pour recevoir aussi les fiches déjà remplies. */
function renvoyerToutesLesFiches() {
  PropertiesService.getScriptProperties().setProperty('FICHES', '[]');
  fiches();
}

function envoyerFiche(c) {
  const nom = (c.pre + ' ' + (c.nom || '')).trim();
  const html = ficheHtml(c, nom);
  const pdf = Utilities.newBlob(html, 'text/html', 'fiche.html').getAs('application/pdf')
    .setName('Fiche ' + nom.replace(/[\\/:*?"<>|]/g, '') + '.pdf');
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(), // le compte qui a installé le script
    subject: 'Pulsar : nouvelle fiche de ' + nom,
    htmlBody: html,
    attachments: [pdf],
    name: 'Pulsar',
  });
}

function ficheHtml(c, nom) {
  const esc = (v) => String(v).replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[x]));
  const val = (v, unite) => (v === null || v === undefined || v === '' || v === 0 ? 'Non renseigné' : v + (unite || ''));
  const jours = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  const imc = c.poids && c.taille ? (c.poids / Math.pow(c.taille / 100, 2)).toFixed(1).replace('.', ',') : '';
  const lignes = [
    ['Nom', nom],
    ['Âge', val(c.age, ' ans')],
    ['Sexe', { F: 'Femme', H: 'Homme' }[c.sx] || 'Non précisé'],
    ['Poids', val(c.poids, ' kg')],
    ['Taille', val(c.taille, ' cm')],
    ['IMC', val(imc)],
    ['Masse musculaire', val(c.mu && c.mu.length ? c.mu[c.mu.length - 1] : '', ' kg')],
    ['Discipline', val(c.disc)],
    ['Niveau', val(c.niv)],
    ['Objectifs', val(c.obj)],
    ['Poids visé', val(c.cibleP, ' kg')],
    ['Échéance', val(c.delai)],
    ['Jours disponibles', val((c.days || []).map((j) => jours[j - 1]).filter(Boolean).join(', '))],
    ['Durée d\'une séance', val(c.types && c.types[0] ? c.types[0][1] : '', ' min')],
    ['Blessure ou gêne signalée', c.bles || 'Aucune signalée'],
  ];
  return '<html><head><meta charset="utf-8"></head><body style="font-family:Arial,sans-serif;color:#111">'
    + '<h2>Fiche athlète : ' + esc(nom) + '</h2>'
    + '<table cellpadding="6" style="border-collapse:collapse">'
    + lignes.map((l) => '<tr><td style="border:1px solid #bbb"><b>' + esc(l[0]) + '</b></td><td style="border:1px solid #bbb">' + esc(l[1]) + '</td></tr>').join('')
    + '</table><p>Reçue le ' + Utilities.formatDate(new Date(), TIME_ZONE, 'dd/MM/yyyy') + '. Ouvre Pulsar pour préparer sa programmation.</p></body></html>';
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
