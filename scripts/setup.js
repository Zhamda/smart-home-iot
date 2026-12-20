const fs = require("node:fs");
const path = require("node:path");
const { randomBytes, scryptSync, X509Certificate } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");
const racine = process.env.PROJECT_DIR || path.join(__dirname, "..");
process.chdir(racine);
fs.mkdirSync(".secrets", { recursive: true, mode: 0o700 });
fs.mkdirSync("certs", { recursive: true, mode: 0o700 });
function openssl(args) {
    const result = spawnSync(process.env.OPENSSL || "openssl", args, { stdio: "pipe" });
    if (result.status !== 0) throw new Error("OpenSSL a échoué. Vérifier son installation et les fichiers de certificats.");
}
// Sur une nouvelle machine, créer une CA locale et une identité distincte par service.
if (!fs.existsSync("certs/ca.crt")) {
    if (fs.existsSync("certs/ca.key")) throw new Error("CA partielle : conserver la clé et vérifier les fichiers avant de continuer.");
    openssl(["req", "-x509", "-newkey", "rsa:3072", "-nodes", "-keyout", "certs/ca.key", "-out", "certs/ca.crt", "-days", "3650", "-subj", "/CN=SmartHome-CA", "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign,cRLSign"]);
}
for (const nom of ["broker", "backend", "gateway", "lampe", "chauffage", "presence", "fenetre", "temperature"]) {
    if (fs.existsSync(`certs/${nom}.crt`)) continue;
    if (!fs.existsSync(`certs/${nom}.key`)) openssl(["genrsa", "-out", `certs/${nom}.key`, "2048"]);
    openssl(["req", "-new", "-key", `certs/${nom}.key`, "-out", `certs/${nom}.csr`, "-subj", `/CN=${nom === "broker" ? "mosquitto" : nom}`]);
    openssl(["x509", "-req", "-in", `certs/${nom}.csr`, "-CA", "certs/ca.crt", "-CAkey", "certs/ca.key", "-set_serial", "0x" + randomBytes(16).toString("hex"), "-out", `certs/${nom}.crt`, "-days", "365", "-sha256", "-extfile", `certs/${nom === "broker" ? "broker" : "client"}.ext`]);
}
if (!fs.existsSync(".secrets/auth.json")) {
    const password = randomBytes(24).toString("base64url");
    const salt = randomBytes(16).toString("hex");
    fs.writeFileSync(".secrets/auth.json", JSON.stringify({ username: "admin", salt, hash: scryptSync(password, salt, 64).toString("hex") }), { mode: 0o600 });
    fs.writeFileSync(".secrets/admin-password.txt", password + "\n", { mode: 0o600 });
}
const certificat = "certs/broker-tls.crt";
if (!fs.existsSync(certificat)) {
    const result = spawnSync(process.env.OPENSSL || "openssl", [
        "x509", "-req", "-in", "certs/broker.csr", "-CA", "certs/ca.crt", "-CAkey", "certs/ca.key",
        "-set_serial", "0x" + randomBytes(16).toString("hex"), "-out", certificat, "-days", "365", "-sha256", "-extfile", "certs/broker.ext"
    ], { stdio: "pipe" });
    if (result.status !== 0) throw new Error("Émission du certificat serveur impossible. Vérifier OpenSSL et les fichiers CA; aucun original n'a été remplacé.");
}
const ca = new X509Certificate(fs.readFileSync("certs/ca.crt"));
for (const nom of ["broker-tls", "backend", "gateway", "lampe", "chauffage", "presence", "fenetre", "temperature"]) {
    const cert = new X509Certificate(fs.readFileSync(`certs/${nom}.crt`));
    if (!cert.verify(ca.publicKey) || Date.parse(cert.validTo) < Date.now() || Date.parse(cert.validFrom) > Date.now()) {
        throw new Error(`Certificat invalide ou hors période : ${nom}`);
    }
}
const broker = new X509Certificate(fs.readFileSync(certificat));
if (!broker.checkHost("localhost") || !broker.checkHost("mosquitto") || !broker.checkIP("127.0.0.1")) throw new Error("SAN du broker incomplet");
fs.mkdirSync("data", { recursive: true });
fs.mkdirSync("data/mosquitto", { recursive: true });
if (!fs.existsSync("data/smarthome.db") && fs.existsSync("backend/smarthome.db")) {
    const db = new DatabaseSync("backend/smarthome.db", { readOnly: true });
    db.exec("VACUUM INTO 'data/smarthome.db'");
    db.close();
}
const abs = p => path.join(racine, p).replaceAll("\\", "/");
const native = fs.readFileSync("mosquitto/mosquitto.conf", "utf8")
    .replace("/mosquitto/data/", abs("data/mosquitto") + "/")
    .replace("/run/secrets/ca.crt", abs("certs/ca.crt"))
    .replace("/run/secrets/broker.crt", abs(certificat))
    .replace("/run/secrets/broker.key", abs("certs/broker.key"))
    .replace("/mosquitto/config/acl.conf", abs("mosquitto/acl.conf"));
fs.writeFileSync("mosquitto/mosquitto.local.conf", native);
// L'initialisation Docker prépare les droits nécessaires aux utilisateurs Node et Mosquitto.
if (process.platform !== "win32" && process.getuid?.() === 0) {
    fs.chownSync(".secrets", 1000, 1000);
    fs.chownSync("certs", 1000, 1000);
    for (const name of fs.readdirSync("certs").filter(n => n.endsWith(".key"))) {
        fs.chmodSync(path.join("certs", name), 0o600);
        fs.chownSync(path.join("certs", name), name === "broker.key" ? 1883 : 1000, name === "broker.key" ? 1883 : 1000);
    }
    for (const name of fs.readdirSync(".secrets")) { fs.chmodSync(path.join(".secrets", name), 0o600); fs.chownSync(path.join(".secrets", name), 1000, 1000); }
    fs.chownSync("data", 1000, 1000);
    if (fs.existsSync("data/smarthome.db")) fs.chownSync("data/smarthome.db", 1000, 1000);
}
console.log("Configuration prête. Utilisateur : admin. Mot de passe conservé dans .secrets/admin-password.txt (non affiché).");
console.log("Certificats validés; originaux et base existante conservés.");

