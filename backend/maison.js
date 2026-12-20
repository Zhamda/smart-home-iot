const { EventEmitter } = require("node:events");
const { equipements, creerCommande, commandeValide, validerEtat, lireJSON } = require("../shared/protocol");

function creerMaison(database, client) {
    const events = new EventEmitter();
    let mode = database.lireOption("mode", "presence");
    let alerte = false;
    let pret = false;
    const dernierEnvoi = new Map();
    function snapshot() {
        const shadows = database.recupererShadows();
        const devices = database.recupererEquipements();
        for (const shadow of Object.values(shadows)) {
            shadow.reportedAt = devices.find(d => d.device_id === shadow.deviceId)?.timestamp || null;
        }
        return { mode, brokerConnected: !!client.connected, shadows,
            ...Object.fromEntries(Object.entries(equipements).map(([nom, d]) => [nom, shadows[nom].reported[d.champ] ?? null])) };
    }
    function diffuser() { events.emit("etat", snapshot()); }
    function publier(data) {
        if (!client.connected || !pret) return;
        dernierEnvoi.set(data.commandId, Date.now());
        client.publish(`cloud/${data.equipement}/command`, JSON.stringify(data), { qos: 1, retain: false,
            properties: { messageExpiryInterval: Math.max(1, Math.floor((Date.parse(data.expiresAt) - Date.now()) / 1000)) } });
    }
    function envoyerCommande(equipement, commande, source = "interface") {
        const data = creerCommande(equipement, commande, source);
        // Une demande devient durable avant l'envoi : l'état observé attend la réponse de l'objet.
        database.programmer(data);
        publier(data);
        diffuser();
        return data;
    }
    function demander(nom, commande) {
        const shadow = database.shadow(equipements[nom].id);
        const attendu = equipements[nom].commandes[commande];
        if (shadow.desired[equipements[nom].champ] !== attendu ||
            (!shadow.pending && shadow.reported[equipements[nom].champ] !== attendu)) {
            envoyerCommande(nom, commande, "automatisation");
        }
    }
    function securite() {
        const active = mode === "absence" && snapshot().fenetre === true;
        if (active && !alerte) database.enregistrerEvenement("alerte", "Fenêtre ouverte en mode absence");
        if (!active && alerte) database.enregistrerEvenement("information", "Alerte fenêtre terminée");
        alerte = active;
    }
    function automatiser(nom) {
        const etat = snapshot();
        if (nom === "presence" && etat.presence === true && mode === "presence") demander("lampe", "ON");
        if (nom === "temperature" && Number.isFinite(etat.temperature)) {
            if (etat.temperature < 18) demander("chauffage", "ON");
            else if (etat.temperature >= 22) demander("chauffage", "OFF");
        }
        securite();
    }
    function changerMode(value) {
        if (!["presence", "absence"].includes(value)) throw new Error("Mode invalide");
        mode = value;
        database.ecrireOption("mode", value);
        database.enregistrerEvenement("mode", `Mode ${value} activé`);
        automatiser("presence");
        diffuser();
    }
    function reconcilier() {
        // Reprendre la dernière consigne après une panne ; ne pas confirmer sur un simple PUBACK.
        if (!pret || !client.connected) return;
        for (const [nom, d] of Object.entries(equipements)) {
            const etat = database.shadow(d.id);
            if (etat.pending && Date.parse(etat.pending.expiresAt) > Date.now()) {
                if (Date.now() - (dernierEnvoi.get(etat.pending.commandId) || 0) > 4500) publier(etat.pending);
            } else if (Object.keys(etat.delta).length || etat.pending) {
                const commande = Object.keys(d.commandes).find(c => d.commandes[c] === etat.desired[d.champ]);
                if (commandeValide(nom, commande)) envoyerCommande(nom, commande, "shadow");
            }
        }
        const actifs = new Set(Object.values(database.recupererShadows()).filter(s => s.pending).map(s => s.pending.commandId));
        for (const id of dernierEnvoi.keys()) if (!actifs.has(id)) dernierEnvoi.delete(id);
    }
    function reception(topic, message) {
        try {
            const match = /^cloud\/(lampe|chauffage|presence|fenetre|temperature)\/(state|telemetry)$/.exec(topic);
            if (!match || match[2] !== equipements[match[1]].type) return;
            const data = lireJSON(message);
            if (!validerEtat(match[1], data)) return;
            if (database.enregistrerEtat(topic, data)) { automatiser(match[1]); diffuser(); }
        } catch { console.error("Message IoT rejeté (format ou stockage)."); }
    }
    function connecter() {
        client.subscribe(Object.entries(equipements).map(([nom, d]) => `cloud/${nom}/${d.type}`), { qos: 1 }, (error) => {
            if (error) return;
            pret = true;
            reconcilier();
            diffuser();
        });
    }
    function deconnecter() { pret = false; diffuser(); }
    client.on("connect", connecter);
    client.on("offline", deconnecter);
    client.on("close", deconnecter);
    client.on("message", reception);
    if (client.connected) connecter();
    const timer = setInterval(reconcilier, 5000);
    timer.unref();
    return { events, snapshot, envoyerCommande, changerMode, reconcilier,
        close() {
            clearInterval(timer);
            client.off("connect", connecter); client.off("offline", deconnecter);
            client.off("close", deconnecter); client.off("message", reception);
        }
    };
}
module.exports = { creerMaison };

