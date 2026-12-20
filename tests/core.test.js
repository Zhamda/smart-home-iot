const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { once, EventEmitter } = require("node:events");
const { scryptSync } = require("node:crypto");
const { WebSocket } = require("ws");
const { DatabaseSync } = require("node:sqlite");
const protocol = require("../shared/protocol");
const { ouvrirBase } = require("../backend/database");
const { creerMaison } = require("../backend/maison");
const { creerAuthentification } = require("../backend/auth");
const { creerAPI } = require("../backend/api");
const { initialiserWebSocket } = require("../backend/websocket");
const config = { username: "test", salt: "local-test-salt", hash: scryptSync("test-password-only", "local-test-salt", 64).toString("hex") };

function fauxClient(connected = true) {
    const c = new EventEmitter();
    c.connected = connected;
    c.messages = [];
    c.subscribe = (topics, options, cb) => cb?.(null, topics.map(topic => ({ topic, qos: 1 })));
    c.publish = (topic, body, options) => c.messages.push({ topic, data: JSON.parse(body), options });
    return c;
}
function fixture(connected = true) {
    const db = ouvrirBase(":memory:");
    const client = fauxClient(connected);
    const maison = creerMaison(db, client);
    function report(nom, value, extra = {}) {
        const d = protocol.equipements[nom];
        client.emit("message", `cloud/${nom}/${d.type}`, Buffer.from(JSON.stringify({
            deviceId: d.id, timestamp: new Date().toISOString(), values: { [d.champ]: value }, ...extra
        })));
    }
    return { db, client, maison, report, close() { maison.close(); db.close(); } };
}

test("JSON commands: allowed device pairs, identity, expiry and legacy format", () => {
    for (const [nom, def] of Object.entries(protocol.equipements)) {
        for (const commande of Object.keys(def.commandes)) {
            const data = protocol.creerCommande(nom, commande);
            assert.ok(protocol.validerCommande(nom, data));
            assert.equal(protocol.validerCommande(nom, { ...data, deviceId: "other" }), false);
            assert.equal(protocol.validerCommande(nom, { ...data, expiresAt: "2000-01-01" }), false);
        }
    }
    assert.equal(protocol.commandeValide("constructor", "ON"), false);
    assert.equal(protocol.commandeValide("presence", "ON"), false);
    assert.equal(protocol.validerCommande("lampe", "ON"), false);
    assert.throws(() => protocol.lireJSON(Buffer.alloc(16385)));
});

test("Telemetry validates type, physical range and identity", () => {
    const sample = { deviceId: "temperature-01", timestamp: new Date().toISOString(), values: { temperature: 17 } };
    assert.ok(protocol.validerEtat("temperature", sample));
    assert.equal(protocol.validerEtat("temperature", { ...sample, values: { temperature: 99 } }), false);
    assert.equal(protocol.validerEtat("presence", { ...sample, deviceId: "presence-01", values: { presence: "true" } }), false);
});

test("Shadow changes only after correlated equipment confirmation", () => {
    const f = fixture();
    try {
        const command = f.maison.envoyerCommande("fenetre", "OPEN");
        let shadow = f.db.shadow("fenetre-01");
        assert.deepEqual(shadow.desired, { ouverte: true });
        assert.deepEqual(shadow.reported, {});
        assert.deepEqual(shadow.delta, { ouverte: true });
        f.report("fenetre", false, { commandId: command.commandId });
        assert.ok(f.db.shadow("fenetre-01").pending);
        f.report("fenetre", true, { commandId: command.commandId });
        shadow = f.db.shadow("fenetre-01");
        assert.deepEqual(shadow.delta, {});
        assert.equal(shadow.pending, null);
        assert.equal(f.db.recupererCommandes()[0].status, "confirmed");
    } finally { f.close(); }
});

test("Offline desired state is queued, reconciled on reconnect and superseded safely", () => {
    const f = fixture(false);
    try {
        f.maison.envoyerCommande("lampe", "ON");
        const latest = f.maison.envoyerCommande("lampe", "OFF");
        assert.equal(f.client.messages.length, 0);
        assert.deepEqual(f.db.recupererCommandes().map(c => c.status), ["pending", "superseded"]);
        f.client.connected = true;
        f.client.emit("connect");
        assert.equal(f.client.messages.at(-1).data.commandId, latest.commandId);
        assert.equal(f.client.messages.at(-1).options.retain, false);
    } finally { f.close(); }
});

test("Heating hysteresis: null ignored, below 18 ON, between thresholds stable, 22 OFF", () => {
    const f = fixture();
    try {
        assert.equal(f.client.messages.length, 0);
        f.report("temperature", 17);
        f.report("temperature", 17.5);
        assert.equal(f.client.messages.length, 1);
        assert.equal(f.client.messages[0].data.commande, "ON");
        f.report("temperature", 20);
        assert.equal(f.client.messages.length, 1);
        f.report("temperature", 22);
        assert.equal(f.client.messages.at(-1).data.commande, "OFF");
    } finally { f.close(); }
});

test("Presence automation and window alert are recorded without duplicate alerts", () => {
    const f = fixture();
    try {
        f.report("presence", true);
        assert.equal(f.client.messages.at(-1).topic, "cloud/lampe/command");
        f.maison.changerMode("absence");
        f.report("fenetre", true);
        f.report("fenetre", true);
        assert.equal(f.db.recupererEvenements().filter(e => e.type === "alerte").length, 1);
        f.report("fenetre", false);
        f.report("fenetre", true);
        assert.equal(f.db.recupererEvenements().filter(e => e.type === "alerte").length, 2);
    } finally { f.close(); }
});

test("SQLite migrations preserve legacy rows; shadows, mode and history survive reopen", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "smarthome-test-"));
    const file = path.join(dir, "legacy.db");
    const old = new DatabaseSync(file);
    old.exec("CREATE TABLE devices(device_id TEXT PRIMARY KEY,topic TEXT,values_json TEXT,timestamp TEXT); CREATE TABLE commands(id INTEGER PRIMARY KEY AUTOINCREMENT,device_id TEXT NOT NULL,command TEXT NOT NULL,timestamp TEXT NOT NULL); INSERT INTO devices VALUES ('lampe-01',NULL,NULL,NULL); INSERT INTO commands(device_id,command,timestamp) VALUES ('lampe-01','ON','2026-01-01')");
    old.close();
    let db = ouvrirBase(file);
    try {
        assert.equal(db.recupererCommandes()[0].status, "legacy");
        db.programmer(protocol.creerCommande("fenetre", "OPEN"));
        db.ecrireOption("mode", "absence");
        db.close();
        db = ouvrirBase(file);
        assert.equal(db.recupererCommandes().length, 2);
        assert.equal(db.lireOption("mode"), "absence");
        assert.deepEqual(db.shadow("fenetre-01").desired, { ouverte: true });
        assert.ok(db.shadow("fenetre-01").pending);
    } finally {
        db.close();
        assert.ok(path.resolve(dir).startsWith(path.join(path.resolve(os.tmpdir()), "smarthome-test-")));
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test("Telemetry is deduplicated and stale messages cannot overwrite reported state", () => {
    const db = ouvrirBase(":memory:");
    try {
        const data = { deviceId: "lampe-01", values: { allumee: true }, timestamp: new Date().toISOString() };
        db.enregistrerEtat("cloud/lampe/state", data);
        db.enregistrerEtat("cloud/lampe/state", data);
        assert.equal(db.recupererMesures().length, 1);
        assert.equal(db.enregistrerEtat("cloud/lampe/state", { ...data, timestamp: "2000-01-01", values: { allumee: false } }), false);
        assert.deepEqual(db.shadow("lampe-01").reported, { allumee: true });
        assert.equal(db.recupererMesures("1.5").length, 1);
    } finally { db.close(); }
});

test("REST and WebSocket require session; foreign origins, invalid JSON and logout checked", async () => {
    const f = fixture();
    const auth = creerAuthentification({ config });
    const server = http.createServer(creerAPI({ maison: f.maison, database: f.db, auth }));
    const ws = initialiserWebSocket(server, f.maison, auth);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port;
    const post = (url, body, cookie, origin) => fetch(base + url, { method: "POST", headers: {
        "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...(origin ? { Origin: origin } : {})
    }, body: typeof body === "string" ? body : JSON.stringify(body) });
    let socket;
    try {
        for (const route of ["/api/maison", "/api/shadow", "/api/mesures", "/api/commandes", "/api/evenements"]) {
            assert.equal((await fetch(base + route)).status, 401);
        }
        assert.equal((await post("/api/login", { username: "test", password: "wrong" })).status, 401);
        const login = await post("/api/login", { username: "test", password: "test-password-only" });
        assert.equal(login.status, 200);
        assert.match(login.headers.get("set-cookie"), /HttpOnly/i);
        assert.match(login.headers.get("set-cookie"), /SameSite=Strict/i);
        const cookie = login.headers.get("set-cookie").split(";")[0];
        assert.equal((await post("/api/command", { equipement: "presence", commande: "ON" }, cookie)).status, 400);
        assert.equal((await post("/api/command", { equipement: "presence", commande: "ENTER" }, cookie)).status, 202);
        assert.equal((await post("/api/mode", { mode: "absence" }, cookie, "http://untrusted.invalid")).status, 403);
        assert.equal((await post("/api/command", "{", cookie)).status, 400);
        const rejected = new WebSocket(base.replace("http", "ws") + "/ws");
        rejected.on("error", () => {});
        const [req, response] = await once(rejected, "unexpected-response");
        assert.equal(response.statusCode, 401); req.destroy();
        socket = new WebSocket(base.replace("http", "ws") + "/ws", { headers: { Cookie: cookie } });
        const [message] = await once(socket, "message");
        assert.equal(JSON.parse(message).mode, "presence");
        const closed = once(socket, "close");
        await post("/api/logout", {}, cookie);
        const [code] = await closed;
        assert.equal(code, 1008);
        assert.equal((await fetch(base + "/api/maison", { headers: { Cookie: cookie } })).status, 401);
    } finally {
        socket?.terminate(); ws.close();
        await new Promise(resolve => server.close(resolve));
        f.close();
    }
});

test("Login rate limiting blocks repeated failures", () => {
    const auth = creerAuthentification({ config });
    const req = { headers: {}, socket: { remoteAddress: "test-ip" }, body: { username: "test", password: "wrong" } };
    let status;
    const res = { status(code) { status = code; return this; }, json() {} };
    for (let i = 0; i < 5; i++) { auth.login(req, res); assert.equal(status, 401); }
    auth.login(req, res);
    assert.equal(status, 429);
});

