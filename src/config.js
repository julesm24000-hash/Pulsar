/* Configuration Firebase (publique par nature : la sécurité repose sur firestore.rules). */
export const FIREBASE = {
  apiKey: 'AIzaSyBneYLul0B7tNcQgS8RiuioDEdUiAFTKUE',
  authDomain: 'pulsar-98d08.firebaseapp.com',
  projectId: 'pulsar-98d08',
  storageBucket: 'pulsar-98d08.firebasestorage.app',
  messagingSenderId: '308567546415',
  appId: '1:308567546415:web:db6cdc5069f85fa133c4da',
};

/* Facultatif : clé « Certificats push Web » de la console Firebase (Cloud Messaging).
   Vide = clé par défaut de Firebase, qui suffit. */
export const VAPID_KEY = '';

export const APP_VERSION = '2.4.0';
