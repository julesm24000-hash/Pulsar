/* Écrans par-dessus l'app : connexion, chargement, problème. Tous utilisent l'élément #auth. */
import { createUserWithEmailAndPassword, sendPasswordResetEmail, signInWithEmailAndPassword } from 'firebase/auth';
import { auth } from './firebase.js';
import { el } from './ctx.js';
import { frError } from './errors.js';

const css = document.createElement('style');
css.textContent = `#auth{position:absolute;inset:0;z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:28px 26px;background:radial-gradient(420px 300px at 85% -5%,rgba(155,109,255,.38),transparent 70%),radial-gradient(380px 320px at -10% 35%,rgba(76,141,255,.30),transparent 70%),#0a0b1f;overflow:auto}
#auth svg.lg0{width:92px;height:92px;flex:none}
#auth h2{font-family:var(--display);font-weight:400;font-size:34px;letter-spacing:.04em;margin:0}
#auth p{color:var(--mute);font-family:var(--txt);font-size:14px;text-align:center;max-width:300px}
#auth form{display:flex;flex-direction:column;gap:10px;width:100%;max-width:320px}
#auth label{display:flex;flex-direction:column;gap:6px;color:var(--ink);font:600 14px var(--txt)}
#auth label small{color:var(--mute);font:500 12.5px var(--txt)}
#auth input{width:100%;padding:14px 16px;border-radius:14px;border:1px solid var(--line);background:var(--card);color:var(--ink);font:500 16px var(--txt)}
#auth .go{padding:14px;border-radius:14px;background:linear-gradient(90deg,var(--blue),var(--violet));color:#fff;font-style:italic;font-weight:900;letter-spacing:.08em;text-transform:uppercase;font-size:14px}
#auth .solo{width:100%;max-width:320px}
#auth .alt{color:var(--mute);font-family:var(--txt);font-size:14px;text-decoration:underline;padding:6px;min-height:44px}
#auth .err{color:var(--rose);font-family:var(--txt);font-size:14px;min-height:18px;text-align:center}
#auth .err.ok{color:var(--green)}
#auth p.err{max-width:320px}
#auth .go[disabled]{opacity:.6}
#auth :focus-visible{outline:2px solid #fff;outline-offset:2px}`;
document.head.appendChild(css);

let logo = '';
/** Vrai entre la création du compte et la fin du premier chargement. */
export const signup = { fresh: false };

function panel(label) {
  let a = el('auth');
  if (!a) {
    a = document.createElement('div');
    a.id = 'auth';
    a.setAttribute('role', 'dialog');
    el('phone').appendChild(a);
  }
  a.setAttribute('aria-label', label);
  return a;
}

function logoSvg() {
  // Le logo vient de l'écran d'ouverture, retiré du DOM après 2 s : on le garde en mémoire.
  const s = el('splash') && el('splash').querySelector('svg');
  if (s) logo = `<svg class="lg0" viewBox="0 0 120 120" aria-hidden="true">${s.innerHTML}</svg>`;
  return logo;
}

export function hideScreen() {
  const a = el('auth');
  if (a) a.remove();
}

export function loading(text = 'Chargement…') {
  panel('Chargement').innerHTML = logoSvg() + `<p role="status">${text}</p>`;
}

export function problem(text, { retry, logout }) {
  panel('Problème de connexion').innerHTML = logoSvg()
    + '<p class="err" role="alert" id="aerr"></p><button class="go solo" id="aretry" type="button">Réessayer</button>'
    + '<button class="alt" id="aout" type="button">Se déconnecter</button>';
  el('aerr').textContent = text;
  el('aretry').onclick = retry;
  el('aout').onclick = logout;
}

export function login(mode = 'in') {
  const up = mode === 'up';
  panel(up ? 'Création de compte' : 'Connexion').innerHTML = logoSvg() + `<h2>PULSAR</h2><p>${up ? 'Crée ton compte pour suivre ton programme.' : 'Connecte-toi pour retrouver ton programme.'}</p>
  <form id="af" novalidate>
    <label>Adresse e-mail<input id="ae" type="email" inputmode="email" autocomplete="email" autocapitalize="none" aria-describedby="aerr"></label>
    <label>Mot de passe<input id="ap" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" aria-describedby="${up ? 'aph ' : ''}aerr">${up ? '<small id="aph">6 caractères minimum.</small>' : ''}</label>
    <div class="err" id="aerr" role="alert"></div>
    <button class="go" id="ago" type="submit">${up ? 'Créer mon compte' : 'Se connecter'}</button>
  </form>
  <button class="alt" id="asw" type="button">${up ? 'J’ai déjà un compte' : 'Première visite ? Créer un compte'}</button>${up ? '' : '<button class="alt" id="arst" type="button">Mot de passe oublié</button>'}`;

  const msg = (t, ok) => { el('aerr').classList.toggle('ok', !!ok); el('aerr').textContent = t || ''; };
  const email = () => el('ae').value.trim();

  el('asw').onclick = () => { const v = email(); login(up ? 'in' : 'up'); el('ae').value = v; };
  if (el('arst')) {
    el('arst').onclick = async () => {
      if (!email()) { msg('Saisis d’abord ton adresse e-mail.'); el('ae').focus(); return; }
      try {
        await sendPasswordResetEmail(auth, email());
        msg('E-mail de réinitialisation envoyé. Regarde aussi dans tes indésirables.', true);
      } catch (e) { msg(frError(e, 'Envoi impossible')); }
    };
  }
  el('af').onsubmit = async (ev) => {
    ev.preventDefault();
    msg('');
    const pw = el('ap').value;
    if (!email() || !pw) { msg('Saisis ton e-mail et ton mot de passe.'); el(email() ? 'ap' : 'ae').focus(); return; }
    if (up && pw.length < 6) { msg('Mot de passe trop court : 6 caractères minimum.'); el('ap').focus(); return; }
    el('ago').disabled = true;
    signup.fresh = up;
    try {
      await (up ? createUserWithEmailAndPassword : signInWithEmailAndPassword)(auth, email(), pw);
    } catch (e) {
      signup.fresh = false;
      if (el('ago')) { el('ago').disabled = false; msg(frError(e)); }
    }
  };
}
