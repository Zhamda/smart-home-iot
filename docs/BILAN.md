# Bilan du nettoyage

Le projet passe de **33 à 29 fichiers sources** (.js, .jsx et .py, hors documentation, dépendances et fichiers générés).

## Sauvegarde

Une copie a été créée avant modification dans C:/Users/hamda/smart-home-sauvegardes/20261220-200221. Les éléments retirés y sont archivés, y compris tmp, backups et output. Les données et les secrets existants sont conservés localement, sans être joints au ZIP.

## Fichiers retirés ou regroupés

- scripts/capture-evidence.js et collect-evidence.js : générateurs ponctuels ; preuves conservées.
- scripts/report.py : générateur ponctuel ; Word et PDF finaux conservés.
- scripts/schema.js : générateur ponctuel ; schémas conservés.
- tests/documentation.js : collecte ponctuelle ; tests reproductibles conservés.
- frontend/src/assets : trois images Vite inutilisées.
- frontend/public/icons.svg : image inutilisée.
- frontend/README.md : documentation regroupée dans le README principal.
- frontend/src/index.css : règle redondante avec le style du dashboard ; import retiré.
- cors : dépendance inutilisée depuis le passage à une origine unique.
- Anciennes copies du rapport, rendus PDF, extraits des supports et expériences : archivés hors du projet.
- docs/captures et docs/schema : regroupés dans screenshots et schemas.
- Deux captures redondantes du dashboard : archivées ; une vue bureau et une vue mobile restent disponibles.

Ajout : scripts/package.py pour produire et contrôler le ZIP. Les cinq petits fichiers des équipements restent séparés car ils correspondent aux services Docker. Aucun regroupement artificiel des fonctions métier ou de sécurité.

## Résultats réels

| Vérification | Avant | Après |
| --- | --- | --- |
| Tests métier, HTTP, WebSocket et SQLite | 10/10 | 10/10 |
| Chaîne Docker | 7 scénarios réussis | 7 scénarios réussis |
| ESLint et compilation React | Réussis | Réussis |
| Navigateur Chromium | Preuves antérieures conservées | Parcours réussi, commandes et mobile |
| Installation vierge issue du ZIP | Non applicable | Certificats et mot de passe nouveaux, TLS vérifié, cinq équipements et OPEN/CLOSE confirmés |

Node compte huit tests pour la suite Docker, en incluant le scénario parent. Les journaux sont dans tests/ ; les observations antérieures sont dans preuves/. Les avertissements SQLite sur stderr ne sont pas des échecs de test.

Le test de portabilité utilise une extraction sans secrets dans un dossier et un projet Docker distincts, sur les ports 3004/18883. Il a été réalisé sur cette machine, pas sur un second ordinateur physique. La pile de validation a été arrêtée après vérification. Un accès réseau est nécessaire au premier téléchargement des images et dépendances.

## Arborescence finale de remise

```text
smart-home/
  backend/             API, sessions, WebSocket, règles et SQLite
  config/mqtt.js       connexion TLS commune
  devices/             cinq objets et leur simulation commune
  gateway/gateway.js   validation Edge et relais bidirectionnel
  shared/protocol.js   conventions et validation JSON
  frontend/            interface React et configuration Vite
  mosquitto/           broker et ACL
  certs/*.ext          modèles publics, aucune clé dans le ZIP
  scripts/             initialisation, lancement, sauvegarde et ZIP
  tests/               métier, bout en bout et navigateur
  docs/
    rapport.pdf
    rapport.docx
    screenshots/
    schemas/
    tests/
    preuves/
    BILAN.md
  README.md
  .env.example
  Dockerfile
  docker-compose.yml
  docker-setup.yml
  package.json
  package-lock.json
  telecommande.js
```

Le rôle de chaque fichier indispensable est expliqué dans le README. Les journaux d'inventaire donnent les noms des sources avant/après. Les dossiers node_modules et les bases locales restent disponibles pour travailler mais sont exclus du ZIP.

Le rapport Word est modifiable. Son export PDF a été réalisé avec Microsoft Word et contrôlé visuellement : dix pages. Les noms des auteurs n'ont pas été inventés. Aucun commit automatique n'a été créé.
