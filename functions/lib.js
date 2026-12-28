/* Fonctions pures, sans accès à Firebase. */

/** Date locale AAAA-MM-JJ dans le fuseau donné. */
exports.localDate = (d, timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

/** Rappel à envoyer pour une fiche (document clients/{id}) à cette date, ou null. */
exports.reminderFor = (docData, day) => {
  if (!docData || !docData.uid) return null;
  let c;
  try { c = JSON.parse(docData.json); } catch { return null; }
  if (c._nOn === false || c.arch) return null; // notifications coupées ou fiche archivée
  const todo = ((c.ses && c.ses[day]) || []).filter((s) => s && !s.done && !s.hid);
  if (!todo.length) return null;
  const names = todo.map((s) => s.t || 'ta séance').join(' et ');
  const verb = todo.length > 1 ? 'sont prévues' : 'est prévue';
  return {
    uid: docData.uid,
    item: {
      kind: 'rappel', cid: c.id ?? null, title: 'Rappel de ton coach',
      body: `Petit rappel${c.pre ? ' ' + c.pre : ''} : ${names} ${verb} aujourd'hui. Dix minutes suffisent pour commencer. — Jules`,
    },
  };
};

/** Le coach a-t-il coupé cette notification ? (préférences prefs/{uid}) */
exports.muted = (prefs, item) => {
  if (!prefs || item.kind === 'test') return false;
  if (prefs.coachNotif === false) return true;
  return item.kind === 'msg' && (prefs.allMsg === false || !!(prefs.muted && prefs.muted[item.cid]));
};
