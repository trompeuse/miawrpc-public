# MiawRPC

MiawRPC transmet les informations du média lu sur Miaw TV à l’activité Discord Rich Presence. Le projet comprend un serveur Node.js local et une extension Chrome. Le serveur HTTP et son pont WebSocket sont liés à `127.0.0.1` uniquement.

## Prérequis

- Windows 10 ou 11
- Node.js 22 ou version ultérieure (npm est nécessaire à l’installation)
- Google Chrome 116 ou ultérieur
- L’application Discord de bureau, ouverte pour afficher la présence

## Installation

1. Décompresse le projet complet dans un dossier permanent accessible en écriture. La structure attendue est `server\` (serveur et `package.json`), `extension\` (extension Chrome), ainsi que les scripts `.bat` à la racine.
2. Double-clique sur `Install-MiawRPC.bat`. Le script vérifie Node.js 22+ puis installe les dépendances de production dans `server\` avec `npm.cmd install --omit=dev`. Garde la fenêtre ouverte jusqu’à la fin.
3. Lance `Config-MiawRPC.bat` et ouvre <http://127.0.0.1:8766/>.
4. Dans le tableau de bord, indique l’Application ID de ton application dans le [portail développeur Discord](https://discord.com/developers/applications), puis enregistre. Seul l’Application ID est requis : ne saisis ni token ni Client Secret.
5. Dans Chrome, ouvre `chrome://extensions`, active le mode développeur, clique « Charger l’extension non empaquetée » et sélectionne le dossier `extension\`.
6. Ouvre Miaw TV dans Chrome. Le tableau de bord indique l’état de l’extension et de Discord; le bouton « Tester » permet de vérifier la présence.

## Démarrage et utilisation

Lance `Config-MiawRPC.bat` pour ouvrir le serveur et son tableau de bord. Le serveur utilise HTTP sur le port `8766` et le pont WebSocket local sur le port `8765`. Laisse-le ouvert pendant la lecture. Discord doit être l’application de bureau : Discord dans un navigateur ne fournit pas le canal IPC local attendu.

Le tableau de bord règle la priorité entre les médias, les modèles d’activité musique/films/séries, les images et les boutons HTTPS, et permet de suspendre, effacer, tester, sauvegarder des profils ou importer/exporter la configuration JSON. Les variables de modèle disponibles sont `{title}`, `{artist}`, `{album}`, `{season}`, `{episode}`, `{year}`, `{url}`, `{playback}` et `{mediaType}`.

Le démarrage automatique Windows ajoute un script `MiawRPC.vbs` au dossier Démarrage de l’utilisateur. Désactive cette option dans le tableau de bord avant de déplacer le projet. Pour son lancement silencieux, les messages de démarrage et erreurs sont consignés dans `%TEMP%\MiawRPC-startup.log`; ce journal est local à l’ordinateur.

## Données et confidentialité

- L’extension ne traite que les pages `https://miaw.tv/`. Elle lit les métadonnées de lecture utiles (titre, artiste/album le cas échéant, et informations de lecture) et le minutage des éléments audio/vidéo. Ces informations passent de l’extension au serveur via les ports locaux ci-dessus.
- Le serveur écoute sur l’interface de bouclage `127.0.0.1`; il ne publie pas le tableau de bord sur le réseau local. Il transmet l’activité à l’application Discord de bureau via le canal IPC de Discord.
- Les réglages et profils sont enregistrés localement dans `%LOCALAPPDATA%\MiawRPC\settings.json` (ou dans le dossier personnel si `%LOCALAPPDATA%` n’est pas défini). Aucun compte MiawRPC, token Discord, Client Secret, télémétrie ou service analytique n’est utilisé par le code du projet.
- La recherche automatique des visuels est activée par défaut. Quand elle est utilisée, le serveur peut envoyer le titre (et l’artiste pour une recherche musicale) à TVmaze pour une série ou à l’API de recherche iTunes/Apple pour un autre média. Il peut aussi vérifier par HTTPS l’image fournie par la page ou trouvée par ces services. Ces requêtes impliquent ces tiers; leur disponibilité et leurs règles de confidentialité s’appliquent. Tu peux désactiver la recherche automatique dans la configuration.
- Une page Miaw TV intégrant un lecteur d’un autre domaine HTTPS peut demander une autorisation facultative d’hôte dans Chrome. Cette autorisation permet à l’extension de lire le minutage vidéo dans ce cadre intégré; elle est séparée de l’accès aux pages Miaw TV. N’accorde que les autorisations que tu souhaites.
- Les images personnalisées ou distantes peuvent être chargées depuis leur hébergeur dans l’aperçu ou par Discord pour afficher la présence. Les URL et images correspondantes sont soumises aux conditions du service tiers et aux droits de leurs ayants droit.

## Tests et dépannage

Depuis un terminal ouvert dans `server\` :

```bat
npm.cmd install
npm.cmd test
npm.cmd start
```

Si l’installation échoue, vérifie Node.js/npm et la connexion réseau. Si le lancement silencieux ne fonctionne pas, consulte `%TEMP%\MiawRPC-startup.log`. Si l’extension ne se connecte pas, vérifie que le serveur est lancé et que les ports locaux `8765` et `8766` ne sont pas déjà utilisés. Pour Discord, vérifie que l’application de bureau est ouverte et que l’Application ID est correct. Les visuels distants nécessitent une connexion Internet.

## Désinstallation et licence

Désactive le démarrage automatique dans le tableau de bord, ferme le serveur, puis supprime le dossier du projet. Pour effacer aussi les préférences, supprime `%LOCALAPPDATA%\MiawRPC`.

Le code MiawRPC est proposé sous licence MIT (voir `LICENSE`). Les dépendances et les contenus tiers, notamment les images, marques et services Miaw TV, Discord, TVmaze et Apple/iTunes, restent soumis à leurs licences, conditions et droits respectifs; cette licence ne leur confère aucun droit supplémentaire.
