const http = require("node:http");
const { ouvrirBase } = require("./database");
const { creerAuthentification } = require("./auth");
const { creerMaison } = require("./maison");
const { creerAPI } = require("./api");
const { initialiserWebSocket } = require("./websocket");
const { connecterMQTT } = require("../config/mqtt");

function demarrer() {
    const auth = creerAuthentification();
    const database = ouvrirBase();
    const client = connecterMQTT("backend");
    const maison = creerMaison(database, client);
    const serveur = http.createServer(creerAPI({ maison, database, auth }));
    const websocket = initialiserWebSocket(serveur, maison, auth);
    let termine = false;
    function fermer() {
        if (termine) return;
        termine = true;
        websocket.close(); maison.close();
        serveur.close(() => { database.close(); });
        client.end(true);
    }
    serveur.listen(Number(process.env.PORT || 3000), process.env.HOST || "127.0.0.1", () => {
        console.log("Smart Home démarrée. Authentification obligatoire pour REST et WebSocket.");
    });
    serveur.on("error", () => { console.error("Impossible de démarrer HTTP : vérifier le port et l'adresse."); process.exitCode = 1; fermer(); });
    process.once("SIGINT", fermer);
    process.once("SIGTERM", fermer);
    return { serveur, maison, database, client, fermer };
}
if (require.main === module) {
    try { demarrer(); }
    catch { console.error("Démarrage impossible. Exécuter npm run setup et vérifier les fichiers de configuration."); process.exitCode = 1; }
}
module.exports = { demarrer };

