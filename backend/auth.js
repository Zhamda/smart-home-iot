const fs = require("node:fs");
const path = require("node:path");
const { randomBytes, scryptSync, timingSafeEqual } = require("node:crypto");

function creerAuthentification(options = {}) {
    const config = options.config || JSON.parse(fs.readFileSync(
        process.env.AUTH_FILE || path.join(__dirname, "../.secrets/auth.json"), "utf8"
    ));
    if (!config.username || !config.salt || !/^[a-f0-9]{128}$/.test(config.hash)) {
        throw new Error("Configuration d'authentification invalide. Exécuter npm run setup.");
    }
    // Seule la session aléatoire circule dans un cookie HttpOnly ; aucun secret dans l'URL WebSocket.
    const sessions = new Map();
    const tentatives = new Map();
    const duree = options.duree || 8 * 3600000;
    const origines = new Set((process.env.ALLOWED_ORIGINS || "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173").split(","));
    const secure = process.env.COOKIE_SECURE === "true";
    const cookieName = "smarthome_session";
    function origineValide(req) {
        return !req.headers.origin || origines.has(req.headers.origin);
    }
    function token(req) {
        const match = (req.headers.cookie || "").match(/(?:^|;\s*)smarthome_session=([a-f0-9]{64})(?:;|$)/);
        return match ? match[1] : null;
    }
    function session(req) {
        const id = token(req);
        const current = sessions.get(id);
        if (!current || current.expiresAt <= Date.now()) {
            sessions.delete(id);
            return null;
        }
        return current;
    }
    function proteger(req, res, next) {
        if (!origineValide(req)) return res.status(403).json({ erreur: "Origine refusée" });
        if (!session(req)) return res.status(401).json({ erreur: "Authentification requise" });
        next();
    }
    function login(req, res) {
        if (!origineValide(req)) return res.status(403).json({ erreur: "Origine refusée" });
        const ip = req.socket.remoteAddress;
        const now = Date.now();
        for (const [key, value] of tentatives) if (value.until <= now) tentatives.delete(key);
        const essais = tentatives.get(ip) || { count: 0, until: now + 900000 };
        if (essais.count >= 5) return res.status(429).json({ erreur: "Trop de tentatives. Réessayer dans 15 minutes." });
        const { username, password } = req.body || {};
        const valide = typeof password === "string" && password.length <= 256 &&
            timingSafeEqual(scryptSync(password, config.salt, 64), Buffer.from(config.hash, "hex"));
        if (username !== config.username || !valide) {
            essais.count++;
            tentatives.set(ip, essais);
            return res.status(401).json({ erreur: "Identifiants invalides" });
        }
        tentatives.delete(ip);
        for (const [id, value] of sessions) if (value.expiresAt <= now) sessions.delete(id);
        if (sessions.size >= 100) return res.status(429).json({ erreur: "Trop de sessions actives" });
        const id = randomBytes(32).toString("hex");
        const current = { username: config.username, expiresAt: now + duree };
        sessions.set(id, current);
        res.cookie(cookieName, id, { httpOnly: true, sameSite: "strict", secure, path: "/", maxAge: duree });
        res.setHeader("Cache-Control", "no-store");
        res.json(current);
    }
    function logout(req, res) {
        sessions.delete(token(req));
        res.clearCookie(cookieName, { httpOnly: true, sameSite: "strict", secure, path: "/" });
        res.json({ message: "Déconnexion effectuée" });
    }
    return { proteger, login, logout, session, origineValide };
}

module.exports = { creerAuthentification };
