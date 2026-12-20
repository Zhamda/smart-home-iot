const { connecterMQTT } = require("../config/mqtt");
const { equipements, lireJSON, validerCommande, validerEtat } = require("../shared/protocol");

function demarrerPasserelle() {
    const client = connecterMQTT("gateway");
    const topics = Object.entries(equipements).flatMap(([nom, d]) => [
        `home/${nom}/${d.type}`,
        ...(Object.keys(d.commandes).length ? [`cloud/${nom}/command`] : [])
    ]);
    client.on("connect", () => {
        client.subscribe(topics, { qos: 1 });
        console.log("[gateway] connectée en MQTT TLS");
    });
    client.on("message", (topic, message) => {
        // L'ACL contrôle le droit sur le topic ; ces validations contrôlent le contenu du JSON.
        try {
            const match = /^(home|cloud)\/(lampe|chauffage|presence|fenetre|temperature)\/(command|state|telemetry)$/.exec(topic);
            if (!match) return;
            const [, prefix, nom, type] = match;
            const data = lireJSON(message);
            if (prefix === "cloud") {
                if (type !== "command" || !validerCommande(nom, data)) return;
                client.publish(`home/${nom}/command`, JSON.stringify(data), {
                    qos: 1, retain: false,
                    properties: { messageExpiryInterval: Math.max(1, Math.floor((Date.parse(data.expiresAt) - Date.now()) / 1000)) }
                });
            } else {
                if (type !== equipements[nom].type || !validerEtat(nom, data)) return;
                client.publish(`cloud/${nom}/${type}`, JSON.stringify(data), { qos: 1, retain: true });
            }
        } catch { console.error("[gateway] Message JSON invalide rejeté."); }
    });
    function fermer() { client.end(true); }
    process.once("SIGINT", fermer);
    process.once("SIGTERM", fermer);
    return { client, fermer };
}
if (require.main === module) demarrerPasserelle();
module.exports = { demarrerPasserelle };

