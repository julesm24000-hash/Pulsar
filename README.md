# Pulsar

Application de suivi d'entraînement (coach et athlètes), installable sur téléphone.

- `index.html` : l'application (interface)
- `src/` : connexion, synchronisation, notifications, signalements, invitations (Firebase)
- `sync.js` : résultat compilé de `src/`, chargé par `index.html`. Ne pas le modifier à la main
- `sw.js`, `manifest.webmanifest`, `icons/` : installation, mode hors ligne, affichage des notifications
- `firestore.rules`, `firestore.indexes.json` : règles de sécurité et index de la base
- `functions/` : fonctions serveur (envoi des notifications, rappel de 18 h)
- `NOTIFICATIONS.md` : mise en service des notifications, pas à pas

## Compiler

Il faut Node.js 22 ou plus récent.

```
npm install
npm run build
```

La commande produit `sync.js` et inscrit dans `sw.js` une empreinte de la version. Lance-la aussi après une modification de `index.html` : c'est cette empreinte qui permet aux téléphones de détecter une nouvelle version.

## Mettre en ligne

1. Publie les règles et les fonctions : `firebase deploy --only functions,firestore:rules` (voir `NOTIFICATIONS.md`).
2. Publie les fichiers du dépôt sur l'hébergement habituel du site.

Tant que les nouvelles règles ne sont pas publiées, l'app fonctionne comme avant, mais sans notifications, signalements, invitations ni préférences enregistrées.

## Données Firestore

| Collection | Contenu |
| --- | --- |
| `profiles/{uid}` | rôle du compte (`coach` ou `client`) |
| `config/bootstrap` | premier compte créé, qui devient coach |
| `clients/{id}` | fiche d'un athlète (`json`), avec le compte relié (`uid`) |
| `invites/{code}` | code pour relier un compte à une fiche préparée par le coach |
| `inbox/{coach ou uid}/items/{id}` | notifications |
| `tokens/{uid}` | téléphones qui reçoivent les notifications |
| `prefs/{uid}` | préférences du compte |
| `reports/{id}` | signalements |
