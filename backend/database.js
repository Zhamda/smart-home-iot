const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
const path = require("node:path");
const { equipements, delta } = require("../shared/protocol");

function ouvrirBase(fichier = process.env.DB_PATH || path.join(__dirname, "smarthome.db")) {
    if (fichier !== ":memory:") fs.mkdirSync(path.dirname(path.resolve(fichier)), { recursive: true });
    const db = new DatabaseSync(fichier);
    db.exec(`
        PRAGMA journal_mode=WAL;
        PRAGMA foreign_keys=ON;
        PRAGMA busy_timeout=5000;
        CREATE TABLE IF NOT EXISTS devices (device_id TEXT PRIMARY KEY, topic TEXT, values_json TEXT, timestamp TEXT);
        CREATE TABLE IF NOT EXISTS measurements (
            id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL REFERENCES devices(device_id),
            values_json TEXT NOT NULL, timestamp TEXT NOT NULL, UNIQUE(device_id, timestamp));
        CREATE TABLE IF NOT EXISTS commands (
            id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL REFERENCES devices(device_id),
            command TEXT NOT NULL, timestamp TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS events (
            id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, message TEXT NOT NULL, timestamp TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS shadows (
            device_id TEXT PRIMARY KEY REFERENCES devices(device_id), desired_json TEXT NOT NULL DEFAULT '{}',
            reported_json TEXT NOT NULL DEFAULT '{}', pending_json TEXT, version INTEGER NOT NULL DEFAULT 0,
            timestamp TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    // Migration additive : les anciennes commandes et leurs identifiants restent conservés.
    const colonnes = new Set(db.prepare("PRAGMA table_info(commands)").all().map(c => c.name));
    for (const [nom, type] of Object.entries({ command_id: "TEXT", status: "TEXT NOT NULL DEFAULT 'legacy'", source: "TEXT", confirmed_at: "TEXT" })) {
        if (!colonnes.has(nom)) db.exec(`ALTER TABLE commands ADD COLUMN ${nom} ${type}`);
    }
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS commands_command_id ON commands(command_id) WHERE command_id IS NOT NULL");
    for (const device of Object.values(equipements)) {
        db.prepare("INSERT OR IGNORE INTO devices(device_id) VALUES (?)").run(device.id);
        const ancien = db.prepare("SELECT values_json FROM devices WHERE device_id=?").get(device.id);
        db.prepare("INSERT OR IGNORE INTO shadows(device_id,reported_json,timestamp) VALUES (?,?,?)")
            .run(device.id, ancien.values_json || "{}", new Date().toISOString());
    }
    function transaction(action) {
        db.exec("BEGIN IMMEDIATE");
        try { const value = action(); db.exec("COMMIT"); return value; }
        catch (error) { db.exec("ROLLBACK"); throw error; }
    }
    function shadow(deviceId) {
        const row = db.prepare("SELECT * FROM shadows WHERE device_id=?").get(deviceId);
        if (!row) return null;
        const desired = JSON.parse(row.desired_json), reported = JSON.parse(row.reported_json);
        return { deviceId, desired, reported, delta: delta(desired, reported), version: row.version,
            timestamp: row.timestamp, pending: row.pending_json ? JSON.parse(row.pending_json) : null };
    }
    function programmer(data) {
        transaction(() => {
            const device = equipements[data.equipement];
            db.prepare("UPDATE commands SET status='superseded' WHERE device_id=? AND status='pending'").run(device.id);
            db.prepare("INSERT INTO commands(device_id,command,timestamp,command_id,status,source) VALUES (?,?,?,?,?,?)")
                .run(device.id, data.commande, data.timestamp, data.commandId, "pending", data.source);
            db.prepare("UPDATE shadows SET desired_json=?,pending_json=?,version=version+1,timestamp=? WHERE device_id=?")
                .run(JSON.stringify({ [device.champ]: device.commandes[data.commande] }), JSON.stringify(data), data.timestamp, device.id);
        });
    }
    function enregistrerEtat(topic, data) {
        const ancien = db.prepare("SELECT timestamp FROM devices WHERE device_id=?").get(data.deviceId);
        if (ancien?.timestamp && Date.parse(data.timestamp) < Date.parse(ancien.timestamp)) return false;
        transaction(() => {
            db.prepare("UPDATE devices SET topic=?,values_json=?,timestamp=? WHERE device_id=?")
                .run(topic, JSON.stringify(data.values), data.timestamp, data.deviceId);
            db.prepare("INSERT OR IGNORE INTO measurements(device_id,values_json,timestamp) VALUES (?,?,?)")
                .run(data.deviceId, JSON.stringify(data.values), data.timestamp);
            const etat = shadow(data.deviceId);
            const confirme = etat.pending && data.commandId === etat.pending.commandId &&
                Object.keys(delta(etat.desired, data.values)).length === 0;
            db.prepare("UPDATE shadows SET reported_json=?,pending_json=?,version=version+1,timestamp=? WHERE device_id=?")
                .run(JSON.stringify(data.values), confirme || !etat.pending ? null : JSON.stringify(etat.pending), data.timestamp, data.deviceId);
            if (confirme) db.prepare("UPDATE commands SET status='confirmed',confirmed_at=? WHERE command_id=?")
                .run(new Date().toISOString(), data.commandId);
        });
        return true;
    }
    const limite = value => Math.max(1, Math.min(500, Math.trunc(Number(value)) || 100));
    return {
        db, shadow, programmer, enregistrerEtat,
        recupererShadows: () => Object.fromEntries(Object.entries(equipements).map(([nom, d]) => [nom, shadow(d.id)])),
        recupererEquipements: () => db.prepare("SELECT * FROM devices").all(),
        recupererMesures: n => db.prepare("SELECT * FROM measurements ORDER BY id DESC LIMIT ?").all(limite(n)),
        recupererCommandes: n => db.prepare("SELECT * FROM commands ORDER BY id DESC LIMIT ?").all(limite(n)),
        recupererEvenements: n => db.prepare("SELECT * FROM events ORDER BY id DESC LIMIT ?").all(limite(n)),
        enregistrerEvenement: (type, message) => db.prepare("INSERT INTO events(type,message,timestamp) VALUES (?,?,?)")
            .run(type, message, new Date().toISOString()),
        lireOption: (nom, defaut) => db.prepare("SELECT value FROM settings WHERE name=?").get(nom)?.value ?? defaut,
        ecrireOption: (nom, value) => db.prepare("INSERT INTO settings(name,value) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value").run(nom, value),
        close: () => db.close()
    };
}
module.exports = { ouvrirBase };

