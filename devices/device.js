const fs = require("node:fs");
const path = require("node:path");
const { connecterMQTT } = require("../config/mqtt");
const { equipements, validerCommande, validerEtat, lireJSON } = require("../shared/protocol");

function demarrerEquipement(nom) {
    const definition = equipements[nom];
    const dossier = process.env.DEVICE_DATA_DIR || path.join(__dirname, "../data/devices");
    fs.mkdirSync(dossier, { recursive: true });
    const fichier = path.join(dossier, `${nom}.json`);
    let values = { [definition.champ]: nom === "temperature" ? 22 : false };
    let commandId;
    if (fs.existsSync(fichier)) {
        const saved = JSON.parse(fs.readFileSync(fichier, "utf8"));
        if (!validerEtat(nom, { ...saved, deviceId: definition.id, timestamp: new Date().toISOString() })) {
            throw new Error("État persistant invalide : conserver le fichier pour diagnostic.");
        }
        values = saved.values;
        commandId = saved.commandId;
    }
    const client = connecterMQTT(nom);
    function publier() {
        const data = { deviceId: definition.id, timestamp: new Date().toISOString(), values, ...(commandId ? { commandId } : {}) };
        const temp = fichier + ".tmp";
        fs.writeFileSync(temp, JSON.stringify(data), { mode: 0o600 });
        fs.renameSync(temp, fichier);
        if (client.connected) client.publish(`home/${nom}/${definition.type}`, JSON.stringify(data), { qos: 1, retain: true });
    }
    client.on("connect", () => {
        if (Object.keys(definition.commandes).length) {
            client.subscribe(`home/${nom}/command`, { qos: 1 }, (error, grants) => {
                if (!error && grants.every(grant => grant.qos < 128)) publier();
            });
        } else publier();
        console.log(`[${nom}] connecté en MQTT TLS`);
    });
    client.on("message", (topic, message) => {
        try {
            if (topic !== `home/${nom}/command`) return;
            const data = lireJSON(message);
            if (!validerCommande(nom, data)) return;
            // ON/OFF et les autres commandes fixent un état : une livraison répétée reste idempotente.
            values = { [definition.champ]: definition.commandes[data.commande] };
            commandId = data.commandId;
            publier();
        } catch { console.error(`[${nom}] Commande rejetée ou état non enregistrable.`); }
    });
    let timer;
    if (nom === "temperature") {
        timer = setInterval(() => {
            if (!client.connected) return;
            values = { temperature: Number((16 + Math.random() * 10).toFixed(2)), unite: "Celsius" };
            publier();
        }, Number(process.env.TEMP_INTERVAL_MS || 5000));
    }
    function fermer() { clearInterval(timer); client.end(true); }
    process.once("SIGINT", fermer);
    process.once("SIGTERM", fermer);
    return { client, publier, fermer };
}

module.exports = { demarrerEquipement };
