# Mettre en service les notifications

Ce guide se suit une seule fois, sur un ordinateur Windows. Il faut environ 30 minutes.

## 1. Passer le projet Firebase au plan Blaze

L'envoi de notifications utilise les Cloud Functions, réservées au plan Blaze (paiement à l'usage, carte bancaire demandée). Un quota gratuit est inclus et, avec quelques dizaines d'athlètes, l'usage devrait rester dedans ou coûter très peu.

1. Ouvre https://console.firebase.google.com et choisis le projet `pulsar-98d08`.
2. En bas à gauche, clique sur **Passer à la formule supérieure**, puis **Blaze**.
3. Quand Firebase te le propose, crée une **alerte budget**, par exemple à 5 €. Attention : l'alerte t'envoie un e-mail, elle ne bloque pas les dépenses.

## 2. Vérifier la région de la base

1. Dans la console, ouvre **Firestore Database** et repère l'emplacement affiché (il figure aussi dans les paramètres du projet).
2. Si tu lis `eur3` ou `europe-west1`, il n'y a rien à changer.
3. Sinon, ouvre `functions/index.js` avec le Bloc-notes et modifie la ligne `const REGION = 'europe-west1';` :
   - `nam5` : écris `us-central1` ;
   - autre emplacement, par exemple `europe-west9` : écris ce nom tel quel.

## 3. Installer les outils

1. Installe Node.js (version LTS) depuis https://nodejs.org.
2. Ouvre l'**Invite de commandes** depuis le menu Démarrer et tape :

```
npm i -g firebase-tools
firebase login
```

Le navigateur s'ouvre : connecte-toi avec le compte Google du projet Firebase.

## 4. Envoyer les fonctions et les règles

Remplace le chemin par celui du dossier Pulsar sur ton ordinateur :

```
cd C:\chemin\vers\pulsar
cd functions
npm install
cd ..
firebase deploy --only functions,firestore:rules
```

Si on te demande d'activer des services Google ou de choisir une durée de conservation des images, accepte les réponses proposées. Au tout premier envoi, une erreur de permission (« Eventarc ») est fréquente : attends cinq minutes et relance la dernière commande.

Les règles remplacent celles de la console. Publie ensuite la nouvelle version du site comme d'habitude.

## 5. Activer sur le téléphone

Chacun le fait sur son propre téléphone, toi comme tes athlètes.

- **Android** : ouvre Pulsar dans Chrome ou Edge, puis menu, **Installer l'application**. Ouvre l'app depuis son icône.
- **iPhone (iOS 16.4 ou plus récent)** : ouvre Pulsar dans Safari, touche **Partager**, puis **Sur l'écran d'accueil**. Ouvre l'app depuis son icône : dans Safari, les notifications ne marchent pas.

Dans l'app, va dans **Réglages** (coach) ou **Profil** (athlète), carte **Notifications sur ce téléphone**, touche **Activer** et accepte la demande.

## 6. Tester

1. Touche **Envoyer une notification test**, puis verrouille le téléphone. Elle doit arriver en quelques secondes.
2. Demande à un athlète de t'écrire un message pendant que ton app est fermée.

Si rien n'arrive :

- vérifie que les notifications de Pulsar sont autorisées dans les réglages du téléphone et que le mode Ne pas déranger est coupé ;
- dans la console Firebase, ouvre **Functions**, puis les journaux de `onInboxItem` ;
- envoie un signalement depuis l'app et copie-le à ton assistant de développement.

## Ce qui déclenche une notification

| Événement | Qui la reçoit |
| --- | --- |
| Séance validée, message d'un athlète, signalement | toi |
| Ton message, rappel ou bravo | l'athlète, sauf s'il a coupé les notifications |
| Séance du jour pas encore validée à 18 h (heure de Paris) | l'athlète, une fois par jour au plus |

## Ce qui n'a pas encore été testé

Les règles, les fonctions et l'app ont été testées avec les simulateurs de Firebase. Il reste à vérifier en conditions réelles : le déploiement sur ton projet, l'arrivée des notifications sur un vrai Android et un vrai iPhone, et le déclenchement automatique du rappel de 18 h.
