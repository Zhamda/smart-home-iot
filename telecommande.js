// La télécommande passe par l'API authentifiée, sans emprunter le certificat d'un équipement.
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");

async function demarrerTelecommande() {
    const base = process.env.API_URL || "http://127.0.0.1:3000";
    const config = JSON.parse(fs.readFileSync(process.env.AUTH_FILE || path.join(__dirname, ".secrets/auth.json"), "utf8"));
    const password = fs.readFileSync(path.join(__dirname, ".secrets/admin-password.txt"), "utf8").trim();
    const response = await fetch(base + "/api/login", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: config.username, password }) });
    if (!response.ok) throw new Error("Connexion refusée");
    const cookie = response.headers.get("set-cookie").split(";")[0];
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    console.log("1 : Allumer la lampe | 2 : Éteindre | q : Quitter");
    rl.on("line", async line => {
        if (line.trim() === "q") { rl.close(); return; }
        const commande = { "1": "ON", "2": "OFF" }[line.trim()];
        if (!commande) return;
        try {
            const result = await fetch(base + "/api/command", { method: "POST",
                headers: { "Content-Type": "application/json", Cookie: cookie },
                body: JSON.stringify({ equipement: "lampe", commande }) });
            console.log(result.ok ? "Commande enregistrée" : "Commande refusée");
        } catch { console.error("API indisponible"); }
    });
    rl.on("close", () => { fetch(base + "/api/logout", { method: "POST", headers: { Cookie: cookie } }).catch(() => {}); });
}
if (require.main === module) demarrerTelecommande().catch(() => { console.error("Télécommande indisponible : vérifier npm run setup et le backend."); process.exitCode = 1; });

