const express = require("express");
const path = require("node:path");
const fs = require("node:fs");
const { commandeValide } = require("../shared/protocol");

function creerAPI({ maison, database, auth }) {
    const app = express();
    app.disable("x-powered-by");
    app.use((req, res, next) => {
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("X-Frame-Options", "DENY");
        res.setHeader("Referrer-Policy", "no-referrer");
        res.setHeader("Content-Security-Policy", "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data:; style-src 'self'; frame-ancestors 'none'; base-uri 'self'");
        next();
    });
    app.get("/healthz", (req, res) => res.json({ status: "ok" }));
    app.use("/api", (req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
    app.use(express.json({ limit: "16kb" }));
    app.post("/api/login", auth.login);
    app.use("/api", auth.proteger);
    app.get("/api/session", (req, res) => res.json(auth.session(req)));
    app.post("/api/logout", (req, res) => {
        auth.logout(req, res);
        maison.events.emit("etat", maison.snapshot());
    });
    app.get("/api/maison", (req, res) => res.json(maison.snapshot()));
    app.get("/api/shadow", (req, res) => res.json(database.recupererShadows()));
    app.get("/api/mesures", (req, res) => res.json(database.recupererMesures(req.query.limit)));
    app.get("/api/commandes", (req, res) => res.json(database.recupererCommandes(req.query.limit)));
    app.get("/api/evenements", (req, res) => res.json(database.recupererEvenements(req.query.limit)));
    app.post("/api/command", (req, res) => {
        const { equipement, commande } = req.body || {};
        if (!commandeValide(equipement, commande)) return res.status(400).json({ erreur: "Équipement ou commande invalide" });
        const data = maison.envoyerCommande(equipement, commande);
        res.status(202).json({ message: "Commande enregistrée, confirmation de l'équipement en attente", commandId: data.commandId });
    });
    app.post("/api/mode", (req, res) => {
        const { mode } = req.body || {};
        if (!["presence", "absence"].includes(mode)) return res.status(400).json({ erreur: "Mode invalide" });
        maison.changerMode(mode);
        res.json({ mode });
    });
    app.use("/api", (req, res) => res.status(404).json({ erreur: "Route inconnue" }));
    const dist = path.join(__dirname, "../frontend/dist");
    if (fs.existsSync(path.join(dist, "index.html"))) {
        app.use(express.static(dist));
        app.get("/{*path}", (req, res) => res.sendFile(path.join(dist, "index.html")));
    }
    app.use((error, req, res, next) => {
        if (res.headersSent) return next(error);
        const status = error.type === "entity.too.large" ? 413 : error instanceof SyntaxError ? 400 : 500;
        res.status(status).json({ erreur: status === 500 ? "Erreur interne" : "Corps JSON invalide ou trop volumineux" });
    });
    return app;
}
module.exports = { creerAPI };

