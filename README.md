# Smart Home — Cloud Computing et IoT, Licence 3

Cinq objets simulés, une passerelle MQTT et un backend local permettent de commander une maison depuis React. Les états affichés viennent des objets, avec confirmation et historique SQLite.

## Lancement sur un autre ordinateur

Installer **Docker Desktop avec Compose** et démarrer Docker. Aucun compte AWS, Node.js ou OpenSSL installé sur le poste n'est nécessaire pour le lancement Docker.

Dans le dossier extrait du ZIP, exécuter une seule fois :

```powershell
docker compose -f docker-setup.yml run --rm --build setup
```

Cette initialisation génère une CA locale, les certificats des services et un compte administrateur aléatoire. Les fichiers existants sont conservés. Elle doit précéder le lancement, car les services montent leurs certificats comme secrets.

Puis démarrer tous les services :

```powershell
docker compose up --build -d
docker compose ps
```

Ouvrir **http://127.0.0.1:3000**. Utilisateur : **admin**. Lire le mot de passe uniquement sur votre poste dans **.secrets/admin-password.txt**. Ne pas publier ce fichier. Le ZIP contient seulement les modèles de configuration ; chaque ordinateur génère ses propres clés et son propre mot de passe.

Pour une modification facultative des ports, copier .env.example vers .env avant le lancement. Les valeurs par défaut conviennent à la démonstration.

## Organisation et rôle des fichiers

| Fichier ou dossier | Rôle |
| --- | --- |
| devices/lampes.js, chauffage.js, temperature.js, presence.js, fenetre.js | Points d'entrée explicites des cinq objets |
| devices/device.js | Simulation commune, réception JSON, publication et sauvegarde de l'état |
| config/mqtt.js | Connexion MQTT TLS avec vérification du serveur et certificat client |
| shared/protocol.js | Identifiants, commandes autorisées et validation JSON |
| gateway/gateway.js | Validation Edge et traduction des topics home vers cloud et inversement |
| backend/server.js | Démarrage et arrêt du backend |
| backend/maison.js | État de la maison, automatisations et Device Shadow |
| backend/api.js | API REST et fichiers React compilés |
| backend/auth.js | Connexion, sessions et contrôle des accès |
| backend/websocket.js | Diffusion des états aux utilisateurs authentifiés |
| backend/database.js | Tables SQLite, migrations et requêtes |
| frontend/src/main.jsx | Démarrage React |
| frontend/src/App.jsx et App.css | Dashboard, connexion, commandes et présentation |
| frontend/src/api.js | Appels HTTP avec cookie de session |
| frontend/src/HistoriqueMaison.jsx | Mesures, commandes et événements |
| frontend/index.html, vite.config.js, eslint.config.js | Configuration de l'interface |
| mosquitto/mosquitto.conf et acl.conf | Broker TLS 8883 et droits précis par identité |
| certs/broker.ext et client.ext | Modèles publics pour générer les certificats |
| scripts/setup.js | Initialisation des certificats et secrets |
| scripts/start-local.js | Lancement natif facultatif |
| scripts/backup.js | Sauvegarde SQLite sans écrasement |
| scripts/package.py | Création et contrôle du ZIP de remise |
| telecommande.js | Commande terminal facultative de la lampe via l'API |
| tests/core.test.js, e2e.test.js, browser.js | Tests métier, chaîne Docker et navigateur |
| Dockerfile, docker-compose.yml, docker-setup.yml | Construction, services et initialisation Docker |
| package.json et fichiers package-lock.json | Commandes et versions des dépendances |
| docs/rapport.pdf et rapport.docx | Rapport et version modifiable |
| docs/screenshots et schemas | Captures authentiques et schémas |
| docs/tests et preuves | Journaux de tests et observations réelles |

Les petits fichiers d'entrée des objets sont conservés pour faciliter la soutenance. Les seules parties partagées évitent de dupliquer la connexion TLS, la simulation et les règles de validation.

## Fonctionnement à expliquer pendant la soutenance

1. Un objet publie son état JSON sur home/nom/state ou home/nom/telemetry.
2. Mosquitto vérifie son certificat et ses droits sur le topic.
3. La passerelle vérifie le message et le relaie sur cloud/.
4. Le backend enregistre l'état, applique les règles et informe React par WebSocket.
5. Une commande suit le trajet inverse. Elle possède un identifiant et une expiration.
6. Le Shadow conserve desired, reported et delta. L'interface attend la confirmation de l'objet.

Les commandes sont ON/OFF pour la lampe et le chauffage, ENTER/EXIT pour la présence, OPEN/CLOSE pour la fenêtre. La température est en lecture seule.

Automatisations : allumer la lampe lors d'une présence en mode présence ; signaler une fenêtre ouverte en mode absence ; allumer le chauffage sous 18 °C et l'arrêter dès 22 °C, sans changer sa consigne entre les seuils.

## Sécurité et données

MQTT utilise TLS mutuel sur 8883. Le CN du certificat détermine l'identité ACL. Chaque objet lit uniquement ses commandes et publie son état. REST et WebSocket exigent une session ; le cookie est HttpOnly et SameSite=Strict. Le mot de passe est vérifié par scrypt.

La démonstration est publiée seulement sur la boucle locale. Pour un accès distant, prévoir HTTPS/WSS, COOKIE_SECURE=true et des origines autorisées adaptées. Nous reprenons les principes du TP5, sans prétendre déployer AWS IoT Core, DynamoDB, Lambda ou SNS.

Docker conserve SQLite dans data/smarthome.db et les états des simulateurs dans des volumes distincts. Les migrations ne suppriment pas les données. Arrêter avec docker compose stop, reprendre avec docker compose start. Ne pas utiliser docker compose down -v si les états doivent être conservés.

La base native backend/smarthome.db et les sauvegardes personnelles ne sont pas incluses dans la remise. Pour une sauvegarde Docker avec Node.js disponible : node scripts/backup.js data/smarthome.db. Le fichier est créé dans backups/ sans écrasement.

## Tests

Pour développer et exécuter les tests, installer Node.js 22.13 ou supérieur :

```powershell
npm ci
npm --prefix frontend ci
npm test
npm --prefix frontend run lint
npm --prefix frontend run build
npm run test:e2e
npx playwright install chromium
npm run test:ui
```

La pile Docker doit fonctionner pour les deux dernières suites. Les tests lisent les identifiants locaux sans les afficher. Les essais de bout en bout changent temporairement les états simulés et redémarrent certains services ; ils conservent l'historique. Les captures du navigateur sont enregistrées dans docs/screenshots/.

Les résultats avant/après et le test d'installation vierge sont dans docs/tests/. Les captures de journaux affichent de vraies sorties d'exécution, et ne sont pas de faux terminaux. Les deux premières démonstrations JavaScript sont des reconstitutions pédagogiques, identifiées dans les légendes.

## Lancement natif facultatif

Avec Node.js, OpenSSL et Mosquitto installés : npm ci, npm --prefix frontend ci, npm run setup, npm --prefix frontend run build, puis npm run start:all. Ne pas lancer simultanément le broker natif et Docker sur 8883.

## Remise

Le rapport, les preuves et le bilan du nettoyage sont regroupés dans docs/. Le ZIP exclut node_modules, dist, tmp, backups, output, data, les bases SQLite, .env, .secrets et tous les certificats/clefs personnels. Seuls les modèles .ext sont conservés dans certs/.

Aucune clé privée, aucun mot de passe personnel et aucun historique de la maison de l'étudiant ne sont nécessaires au professeur.

