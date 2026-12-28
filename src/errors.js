const BAD_LOGIN = 'E-mail ou mot de passe incorrect.';
export const RULES = 'Les règles de sécurité ne sont pas publiées, préviens ton coach.';
export const OFFLINE = 'Pas de connexion internet.';

const TXT = {
  'auth/invalid-credential': BAD_LOGIN,
  'auth/wrong-password': BAD_LOGIN,
  'auth/user-not-found': BAD_LOGIN,
  'auth/email-already-in-use': 'Un compte existe déjà avec cet e-mail. Connecte-toi.',
  'auth/weak-password': 'Mot de passe trop court : 6 caractères minimum.',
  'auth/invalid-email': 'Adresse e-mail invalide.',
  'auth/missing-email': 'Saisis ton adresse e-mail.',
  'auth/missing-password': 'Saisis ton mot de passe.',
  'auth/network-request-failed': OFFLINE,
  'auth/too-many-requests': 'Trop d’essais. Réessaie dans quelques minutes.',
  'auth/user-disabled': 'Ce compte a été désactivé. Contacte ton coach.',
  'auth/operation-not-allowed': 'La connexion par e-mail n’est pas activée, préviens ton coach.',
  'permission-denied': RULES,
  unavailable: 'Le serveur est injoignable. Vérifie ta connexion internet.',
  'resource-exhausted': 'Le service est saturé pour le moment. Réessaie plus tard.',
  unauthenticated: 'Ta session a expiré. Déconnecte-toi puis reconnecte-toi.',
};

/** Phrase française pour une erreur Firebase. `what` complète le message des codes inconnus. */
export const frError = (e, what = 'Connexion impossible') => {
  const code = (e && e.code) || '';
  return TXT[code] || TXT[code.replace('firestore/', '')] || `${what}, réessaie (code : ${code || (e && e.name) || 'inconnu'})`;
};
