const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const mqtt = require("mqtt");
const { execFileSync } = require("node:child_process");
const { once } = require("node:events");
const { WebSocket } = require("ws");
const { connecterMQTT } = require("../config/mqtt");
const { equipements } = require("../shared/protocol");
const base = process.env.API_URL || "http://127.0.0.1:3000";
let cookie;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
function compose(...args) { execFileSync("docker", ["compose", ...args], { cwd: path.join(__dirname, ".."), stdio: "pipe" }); }
async function login() {
    const config = JSON.parse(fs.readFileSync(path.join(__dirname, "../.secrets/auth.json"), "utf8"));
    const password = fs.readFileSync(path.join(__dirname, "../.secrets/admin-password.txt"), "utf8").trim();
    const response = await fetch(base + "/api/login", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: config.username, password }) });
    assert.equal(response.status, 200);
    cookie = response.headers.get("set-cookie").split(";")[0];
}
async function api(route, data) {
    const response = await fetch(base + route, { headers: { Cookie: cookie, ...(data ? { "Content-Type": "application/json" } : {}) },
        ...(data ? { method: "POST", body: JSON.stringify(data) } : {}) });
    assert.ok(response.ok, route + ": " + response.status);
    return response.json();
}
async function attendre(predicate, label, max = 20000) {
    const until = Date.now() + max;
    while (Date.now() < until) {
        try { const value = await predicate(); if (value) return value; } catch {}
        await pause(150);
    }
    throw new Error("Timeout: " + label);
}
async function commande(nom, commande) {
    const data = await api("/api/command", { equipement: nom, commande });
    await attendre(async () => (await api("/api/commandes")).some(c => c.command_id === data.commandId && c.status === "confirmed"), nom + " " + commande);
    return data;
}
async function clientMQTT(identity) {
    const client = connecterMQTT(identity, { clientId: "validation-" + identity + "-" + Date.now(), reconnectPeriod: 0 });
    await once(client, "connect");
    return client;
}

test("Real Docker stack: mTLS, ACL, JSON, Shadow, automation and durable storage", { timeout: 180000 }, async t => {
    await login();
    const initial = await api("/api/maison");
    let sensor;
    try {
        await t.test("all seven identities are connected using MQTT TLS", async () => {
            await attendre(async () => {
                const etat = await api("/api/maison");
                return etat.brokerConnected && Object.keys(equipements).every(n => etat[n] !== null);
            }, "initial reports");
            for (const identity of ["backend", "gateway", ...Object.keys(equipements)]) {
                const c = await clientMQTT(identity);
                assert.ok(c.stream.authorized);
                assert.ok(["TLSv1.2", "TLSv1.3"].includes(c.stream.getProtocol()));
                await c.endAsync();
            }
        });
        await t.test("client certificate is mandatory and lamp ACL refuses heating commands", async () => {
            await assert.rejects(mqtt.connectAsync(process.env.MQTT_URL || "mqtts://localhost:8883", {
                ca: fs.readFileSync("certs/ca.crt"), rejectUnauthorized: true, protocolVersion: 5,
                reconnectPeriod: 0, connectTimeout: 3000
            }));
            const client = await clientMQTT("lampe");
            try {
                await assert.rejects(client.publishAsync("home/chauffage/command", JSON.stringify({ commande: "ON" }), { qos: 1 }));
            } finally { await client.endAsync(); }
        });
        await t.test("REST and WS refuse unauthenticated access", async () => {
            assert.equal((await fetch(base + "/api/maison")).status, 401);
            const socket = new WebSocket(base.replace("http", "ws") + "/ws");
            socket.on("error", () => {});
            const [req, response] = await once(socket, "unexpected-response");
            assert.equal(response.statusCode, 401); req.destroy();
        });
        await t.test("all eight commands cross API, gateway, device, SQLite and Shadow", async () => {
            await api("/api/mode", { mode: "absence" });
            compose("stop", "temperature");
            for (const [nom, def] of Object.entries(equipements)) {
                for (const cmd of Object.keys(def.commandes)) {
                    await commande(nom, cmd);
                    const etat = await api("/api/maison");
                    assert.equal(etat[nom], def.commandes[cmd]);
                    assert.deepEqual(etat.shadows[nom].delta, {});
                }
            }
        });
        await t.test("presence lighting, temperature hysteresis and security alerts work", async () => {
            await api("/api/mode", { mode: "presence" });
            await commande("presence", "EXIT");
            await commande("lampe", "OFF");
            await commande("presence", "ENTER");
            await attendre(async () => (await api("/api/maison")).lampe === true, "presence lighting");
            sensor = await clientMQTT("temperature");
            async function temperature(value) {
                await sensor.publishAsync("home/temperature/telemetry", JSON.stringify({
                    deviceId: "temperature-01", timestamp: new Date().toISOString(), values: { temperature: value, unite: "Celsius" }
                }), { qos: 1, retain: true });
            }
            await temperature(17);
            await attendre(async () => (await api("/api/maison")).chauffage === true, "heating ON");
            await temperature(20);
            await pause(300);
            assert.equal((await api("/api/maison")).chauffage, true);
            await temperature(22);
            await attendre(async () => (await api("/api/maison")).chauffage === false, "heating OFF");
            await api("/api/mode", { mode: "absence" });
            await commande("fenetre", "CLOSE");
            const before = (await api("/api/evenements")).filter(e => e.type === "alerte").length;
            await commande("fenetre", "OPEN");
            assert.ok((await api("/api/evenements")).filter(e => e.type === "alerte").length > before);
        });
        await t.test("offline device keeps desired state until reconnect and confirmation", async () => {
            await commande("presence", "EXIT");
            compose("stop", "presence");
            const data = await api("/api/command", { equipement: "presence", commande: "ENTER" });
            const etat = await api("/api/maison");
            assert.equal(etat.presence, false);
            assert.deepEqual(etat.shadows.presence.desired, { presence: true });
            assert.deepEqual(etat.shadows.presence.delta, { presence: true });
            compose("start", "presence");
            await attendre(async () => (await api("/api/commandes")).some(c => c.command_id === data.commandId && c.status === "confirmed"), "offline convergence");
        });
        await t.test("broker, backend and devices restart without losing history, mode or desired", async () => {
            await commande("fenetre", "CLOSE");
            const before = await api("/api/maison");
            const commands = await api("/api/commandes");
            const measurements = await api("/api/mesures");
            const lastCommandId = commands[0].command_id;
            compose("restart", "backend", "mosquitto", "gateway", "lampe", "chauffage", "presence", "fenetre");
            await attendre(async () => {
                const response = await fetch(base + "/healthz");
                return response.ok;
            }, "backend restart");
            await login();
            await attendre(async () => (await api("/api/maison")).brokerConnected, "broker reconnect");
            const after = await api("/api/maison");
            assert.equal(after.mode, before.mode);
            assert.deepEqual(after.shadows.fenetre.desired, before.shadows.fenetre.desired);
            assert.ok((await api("/api/commandes")).some(c => c.command_id === lastCommandId));
            assert.ok((await api("/api/mesures")).some(m => m.id === measurements[0].id));
            await attendre(async () => Object.values((await api("/api/maison")).shadows).every(s => !s.pending), "shadows after restart");
        });
    } finally {
        await sensor?.endAsync();
        compose("start", "temperature", "presence");
        await login();
        await api("/api/mode", { mode: "absence" });
        for (const [nom, def] of Object.entries(equipements)) {
            const value = initial.shadows[nom]?.desired[def.champ] ?? initial[nom];
            const cmd = Object.keys(def.commandes).find(c => def.commandes[c] === value);
            if (cmd) await commande(nom, cmd);
        }
        await api("/api/mode", { mode: initial.mode });
    }
});

