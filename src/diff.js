/* Fonctions pures : comparaison et fusion de fiches, détection des événements à notifier. */
import { cut } from './ctx.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function hash(t) {
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

const sig = (m) => m.f + '|' + (m.k || '') + '|' + (m.ts || '') + '|' + m.t;
const count = (list, s) => list.reduce((n, m) => n + (sig(m) === s), 0);

/** Messages ajoutés à la fin de `cur` par rapport à `prev` (même si les plus anciens ont été élagués). */
export function addedMsgs(prev, cur) {
  const a = prev.map(sig), b = cur.map(sig);
  for (let j = 0; j < a.length; j++) {
    const n = a.length - j;
    if (n <= b.length && a.slice(j).every((s, i) => s === b[i])) return cur.slice(n);
  }
  return a.length ? cur.slice(a.length) : cur.slice();
}

/** Conversation du serveur, plus les messages écrits ici qu'il n'a pas encore ; un message lu ici reste lu. */
function mergeMsgs(base, local, remote) {
  const out = remote.map((m, i) => (local[i] && local[i].r && sig(local[i]) === sig(m) ? { ...m, r: local[i].r } : m));
  for (const m of addedMsgs(base, local)) {
    const s = sig(m);
    if (count(out, s) <= count(base, s)) out.push(m);
  }
  return out;
}

/** Séances d'un même jour repérées une par une (numéro, sinon titre et rang), pour fusionner un ajout, un retrait et une validation simultanés. */
const byKey = (l) => {
  const out = new Map(), seen = {};
  for (const s of l || []) { const t = s.id || 't:' + s.t, n = (seen[t] = (seen[t] || 0) + 1); out.set(t + '#' + n, s); }
  return out;
};
function mergeDay(base, local, remote) {
  const b = byKey(base), l = byKey(local), r = byKey(remote), out = [];
  const keep = (k, x) => { const old = b.get(k); return !old || (x.done && !old.done); }; // une validation l'emporte sur une suppression
  for (const [k, x] of r) {
    if (l.has(k)) out.push(merge3(b.get(k) || {}, l.get(k), x));
    else if (keep(k, x)) out.push(x);
  }
  for (const [k, x] of l) if (!r.has(k) && keep(k, x)) out.push(x);
  return out;
}

/** Fusion à trois : garde les changements locaux pas encore envoyés par-dessus la version du serveur. */
export function merge3(base, local, remote, key) {
  if (same(local, base)) return remote;
  if (same(remote, base) || same(local, remote)) return local;
  if (key === '_msgs') return mergeMsgs(base || [], local || [], remote || []);
  if (key === '_day') return mergeDay(base, local, remote);
  if (plain(local) && plain(remote) && plain(base)) {
    const out = {};
    for (const k of new Set([...Object.keys(remote), ...Object.keys(local)])) {
      const v = merge3(base[k], local[k], remote[k], key === 'ses' || key === 'old' ? '_day' : k);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if ([base, local, remote].every(Array.isArray) && base.length === local.length && base.length === remote.length) {
    return local.map((v, i) => merge3(base[i], v, remote[i]));
  }
  return local;
}

/**
 * Événements créés par les changements locaux entre deux états d'une fiche.
 * prev : dernier état connu du serveur (null pour une fiche toute neuve).
 * Rend [{to, id, item}] ; id est stable, une même action ne crée donc qu'une notification.
 */
export function events(prev, cur, role) {
  const out = [], who = cur.pre || 'Ton athlète', had = (prev && prev.ses) || {};
  if (role === 'client') {
    for (const [d, list] of Object.entries(cur.ses || {})) {
      const old = had[d] || [];
      list.forEach((s, i) => {
        if (!s.done || (old[i] && old[i].done && old[i].t === s.t)) return;
        if (old.some((p) => p.done && p.t === s.t && p.rpe === s.rpe && p.note === s.note && p.bilan === s.bilan)) return;
        const parts = [s.t || 'Séance'];
        if (s.rpe != null) parts.push(`difficulté ${s.rpe}/10`);
        if (s.note != null) parts.push(`note ${s.note}/10`);
        if (s.pain) parts.push(`douleur ${s.pain}/10${s.painz ? ' (' + cut(s.painz, 40) + ')' : ''}`);
        if (s.bilan) parts.push(`« ${cut(s.bilan, 100)} »`);
        out.push({
          to: 'coach', id: `seance-${cur.id}-${d}-${i}-${hash(s.t || '')}`,
          item: { kind: 'seance', title: `${who} ${cur.nom || ''}`.trim() + ' a validé sa séance', body: parts.join(' · ') },
        });
      });
    }
  }
  const msgs = cur._msgs || [], fresh = addedMsgs((prev && prev._msgs) || [], msgs), from = msgs.length - fresh.length;
  fresh.forEach((m, k) => {
    // Rang parmi les messages identiques, et non position : une fusion peut décaler la position.
    const rank = count(msgs.slice(0, from + k + 1), sig(m));
    const id = `msg-${cur.id}-${hash(sig(m))}-${rank}`;
    if (role === 'client' && m.f === 'client') {
      out.push({ to: 'coach', id, item: { kind: 'msg', title: 'Message de ' + who, body: cut(m.t, 140) } });
    } else if (role === 'coach' && m.f === 'coach' && cur.uid && cur._nOn !== false) {
      const kind = m.k === 'rappel' || m.k === 'bravo' ? m.k : 'msg';
      const title = { rappel: 'Rappel de ton coach', bravo: 'Bravo de ton coach', msg: 'Message de ton coach' }[kind];
      out.push({ to: cur.uid, id, item: { kind, title, body: cut(m.t, 140) } });
    }
  });
  return out;
}
