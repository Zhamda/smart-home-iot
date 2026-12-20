const fs = require("node:fs");
const path = require("node:path");
const mqtt = require("mqtt");

function connecterMQTT(identite, overrides = {}) {
    const url = process.env.MQTT_URL || "mqtts://localhost:8883";
    if (new URL(url).protocol !== "mqtts:") {
        throw new Error("MQTT exige TLS (mqtts://).");
    }
    const certs = process.env.CERT_DIR || path.join(__dirname, "../certs");
    const client = mqtt.connect(url, {
        clientId: `${identite}-${process.pid}`,
        ca: fs.readFileSync(process.env.MQTT_CA_FILE || path.join(certs, "ca.crt")),
        cert: fs.readFileSync(process.env.MQTT_CERT_FILE || path.join(certs, `${identite}.crt`)),
        key: fs.readFileSync(process.env.MQTT_KEY_FILE || path.join(certs, `${identite}.key`)),
        rejectUnauthorized: true,
        minVersion: "TLSv1.2",
        reconnectPeriod: 2000,
        connectTimeout: 10000,
        protocolVersion: 5,
        clean: true,
        queueQoSZero: false,
        properties: { maximumPacketSize: 32768 },
        ...overrides
    });
    client.on("error", () => console.error(`[${identite}] Connexion MQTT indisponible; vérifier TLS et le broker.`));
    return client;
}

module.exports = { connecterMQTT };
