/* État partagé entre les modules et petits utilitaires. */
export const ctx = { user: null, role: null, ready: false, leaving: false };
export const PX = (window.PX = { uid: null, role: null, email: null });

/** Clé de la boîte de réception du compte courant. */
export const selfKey = () => (ctx.role === 'coach' ? 'coach' : ctx.user.uid);

export const el = (id) => document.getElementById(id);
export const say = (t) => { if (typeof window.toast === 'function') window.toast(t); };
export const cut = (t, n) => { t = String(t ?? '').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };

export const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* stockage indisponible */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* stockage indisponible */ } },
};

/** Petit gestionnaire d'abonnements : on(cb) renvoie la fonction de désabonnement. */
export function emitter() {
  const cbs = new Set();
  return {
    on(cb) { cbs.add(cb); return () => cbs.delete(cb); },
    emit(v) { cbs.forEach((cb) => { try { cb(v); } catch (e) { console.error(e); } }); },
  };
}

/** Attend p au plus ms millisecondes, puis rend `late` (les écritures Firestore restent en file d'attente). */
export const atMost = (p, ms, late) =>
  Promise.race([p, new Promise((ok) => setTimeout(() => ok(late), ms))]);
