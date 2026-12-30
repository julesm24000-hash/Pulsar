# Notifications sur téléphone, sans frais

Un petit script Google (Apps Script) envoie les notifications. Il ne demande ni carte bancaire ni plan Blaze. Une notification arrive en une minute environ.

## 1. Publier les règles et l'index

Depuis le dossier de Pulsar :

```
firebase deploy --only firestore --project pulsar-98d08
```

L'index met quelques minutes à se construire.

## 2. Créer la clé du projet

1. Ouvre https://console.firebase.google.com/project/pulsar-98d08/settings/serviceaccounts/adminsdk
2. Clique sur **Générer une nouvelle clé privée**. Un fichier `.json` est téléchargé.

**Cette clé donne accès à toutes les données.** Ne l'envoie à personne, ne la mets jamais sur GitHub et ne la colle pas dans une conversation.

## 3. Créer le script

1. Ouvre https://script.google.com, puis **Nouveau projet**. Nomme-le `Pulsar notifications`.
2. Remplace tout le contenu de `Code.gs` par celui de `apps-script/Code.gs`, puis enregistre.
3. Ouvre **Paramètres du projet** (roue dentée), section **Propriétés du script**, puis **Ajouter une propriété** :
   - propriété : `SERVICE_ACCOUNT` ;
   - valeur : tout le contenu du fichier `.json` (ouvre-le avec le Bloc-notes, Ctrl+A, Ctrl+C).
4. Supprime ensuite le fichier `.json` et vide la corbeille.
5. Ne partage jamais ce projet de script.

## 4. Démarrer

1. Dans l'éditeur, choisis la fonction `installer`, puis **Exécuter**.
2. Autorise l'accès avec ton compte Google. Si Google affiche « application non validée », c'est ton propre script : **Paramètres avancés**, puis **Accéder à Pulsar notifications**.
3. Le journal doit afficher « Installation réussie ».

## 5. Activer sur le téléphone

- **Android** : ouvre Pulsar dans Chrome ou Edge, menu, **Installer l'application**.
- **iPhone (iOS 16.4 ou plus)** : dans Safari, **Partager**, puis **Sur l'écran d'accueil**.

Ouvre l'app depuis son icône, puis dans **Réglages** (coach) ou **Profil** (athlète), touche **Activer**, puis **Envoyer une notification test**.

## Si rien n'arrive

Dans script.google.com, ouvre **Exécutions** et regarde les erreurs de `envoyer`. Une erreur parlant d'« index » signifie qu'il est encore en construction.

## Ce qui déclenche une notification

| Événement | Qui la reçoit |
| --- | --- |
| Séance validée, message d'un athlète, signalement | toi |
| Ton message, rappel ou bravo | l'athlète, sauf s'il a coupé les notifications |
| Séance du jour pas encore validée vers 18 h | l'athlète, une fois par jour au plus |

## Fiche des nouveaux athlètes par e-mail

Quand un athlète a fini de renseigner ses informations, le script t'envoie sous 5 minutes un e-mail avec sa fiche en PDF, à l'adresse du compte Google qui a installé le script.

Si tu avais installé une ancienne version : remplace le contenu de `Code.gs`, enregistre, relance `installer` et autorise l'envoi d'e-mails. Les fiches déjà remplies ne sont pas renvoyées ; pour les recevoir, lance `renvoyerToutesLesFiches`.

## Limites gratuites

Google limite les scripts gratuits (environ 90 minutes d'exécution automatique et 20 000 appels réseau par jour). Pour un petit groupe, l'usage prévu reste en dessous.

## Phrases personnalisées du rappel de 18 h (version 2.2)

Le rappel de 18 h reprend les phrases écrites dans **Réglages > Messages automatiques**, à condition que le script soit à jour : dans script.google.com, remplace le contenu de `Code.gs` par celui de `apps-script/Code.gs`, puis enregistre. Il n'y a rien d'autre à relancer.
