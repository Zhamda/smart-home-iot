const { randomUUID } = require("node:crypto");

const equipements = Object.freeze({
    lampe: { id: "lampe-01", champ: "allumee", type: "state", commandes: { ON: true, OFF: false } },
    chauffage: { id: "chauffage-01", champ: "allume", type: "state", commandes: { ON: true, OFF: false } },
    presence: { id: "presence-01", champ: "presence", type: "telemetry", commandes: { ENTER: true, EXIT: false } },
    fenetre: { id: "fenetre-01", champ: "ouverte", type: "state", commandes: { OPEN: true, CLOSE: false } },
    temperature: { id: "temperature-01", champ: "temperature", type: "telemetry", commandes: {} }
});
const objet = value => value !== null && typeof value === "object" && !Array.isArray(value);
const connu = nom => typeof nom === "string" && Object.hasOwn(equipements, nom);
const commandeValide = (nom, commande) => connu(nom) && typeof commande === "string" && Object.hasOwn(equipements[nom].commandes, commande);

function creerCommande(equipement, commande, source = "interface") {
    if (!commandeValide(equipement, commande)) throw new Error("Équipement ou commande invalide");
    const now = Date.now();
    return {
        commandId: randomUUID(), deviceId: equipements[equipement].id,
        equipement, commande, source, timestamp: new Date(now).toISOString(),
        expiresAt: new Date(now + 86400000).toISOString()
    };
}

function validerCommande(nom, data) {
    return objet(data) && commandeValide(nom, data.commande) && data.equipement === nom &&
        data.deviceId === equipements[nom].id &&
        typeof data.commandId === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(data.commandId) &&
        Number.isFinite(Date.parse(data.timestamp)) && Date.parse(data.timestamp) <= Date.now() + 60000 &&
        Number.isFinite(Date.parse(data.expiresAt)) && Date.parse(data.expiresAt) > Date.now() &&
        Date.parse(data.expiresAt) <= Date.parse(data.timestamp) + 86400000;
}

function validerEtat(nom, data) {
    if (!connu(nom) || !objet(data) || data.deviceId !== equipements[nom].id || !objet(data.values) ||
        typeof data.timestamp !== "string" || !Number.isFinite(Date.parse(data.timestamp)) ||
        Date.parse(data.timestamp) > Date.now() + 60000) return false;
    const valeur = data.values[equipements[nom].champ];
    return nom === "temperature"
        ? Number.isFinite(valeur) && valeur >= -20 && valeur <= 60
        : typeof valeur === "boolean";
}

function lireJSON(message) {
    if (message.length > 16384) throw new Error("Message trop volumineux");
    return JSON.parse(message.toString());
}

function delta(desired, reported) {
    return Object.fromEntries(Object.entries(desired).filter(([key, value]) => reported[key] !== value));
}

module.exports = { equipements, connu, commandeValide, creerCommande, validerCommande, validerEtat, lireJSON, delta };
