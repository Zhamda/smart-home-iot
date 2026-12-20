const fs = require("node:fs");
const { spawn } = require("node:child_process");
const path = require("node:path");
process.chdir(path.join(__dirname, ".."));
const natif = process.platform === "win32" ? "C:/Program Files/mosquitto/mosquitto.exe" : "mosquitto";
const programmes = [
    [process.env.MOSQUITTO_BIN || natif, ["-c", "mosquitto/mosquitto.local.conf"]],
    ...["backend/server.js", "gateway/gateway.js", "devices/lampes.js", "devices/chauffage.js",
        "devices/presence.js", "devices/fenetre.js", "devices/temperature.js"].map(file => [process.execPath, [file]])
];
if (!fs.existsSync("mosquitto/mosquitto.local.conf")) throw new Error("Exécuter npm run setup d'abord.");
const enfants = [];
let termine = false;
function fermer() { if (termine) return; termine = true; for (const enfant of enfants) enfant.kill("SIGTERM"); }
for (const [cmd, args] of programmes) {
    const enfant = spawn(cmd, args, { stdio: "inherit", windowsHide: true });
    enfants.push(enfant);
    enfant.on("error", () => { console.error("Un service ne peut pas démarrer."); fermer(); process.exitCode = 1; });
    enfant.on("exit", () => { if (!termine) { fermer(); process.exitCode = 1; } });
}
process.on("SIGINT", fermer);
process.on("SIGTERM", fermer);

