const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const source = process.argv[2] || process.env.DB_PATH || path.join(__dirname, "../backend/smarthome.db");
fs.mkdirSync(path.join(__dirname, "../backups"), { recursive: true });
const target = path.resolve(__dirname, "../backups/smarthome-" + Date.now() + ".db");
const db = new DatabaseSync(source, { readOnly: true });
db.exec("VACUUM INTO '" + target.replaceAll("'", "''") + "'");
db.close();
console.log("Sauvegarde SQLite cohérente créée dans backups/.");

