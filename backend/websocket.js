const { WebSocketServer, WebSocket } = require("ws");

function initialiserWebSocket(serveurHTTP, maison, auth) {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 16384 });
    serveurHTTP.on("upgrade", function (req, socket, head) {
        if (req.url !== "/ws" || !auth.origineValide(req) || !auth.session(req)) {
            socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
            return;
        }
        wss.handleUpgrade(req, socket, head, ws => wss.emit("connection", ws, req));
    });
    wss.on("connection", (socket, req) => {
        socket.requete = req;
        socket.vivant = true;
        socket.on("pong", () => { socket.vivant = true; });
        socket.on("error", () => {});
        socket.send(JSON.stringify(maison.snapshot()));
    });
    function diffuserEtat(etat) {
        const message = JSON.stringify(etat);
        for (const socket of wss.clients) {
            if (!auth.session(socket.requete)) { socket.close(1008, "Session expirée"); continue; }
            if (socket.readyState === WebSocket.OPEN) {
                if (socket.bufferedAmount > 262144) socket.terminate();
                else socket.send(message);
            }
        }
    }
    maison.events.on("etat", diffuserEtat);
    const timer = setInterval(() => {
        for (const socket of wss.clients) {
            if (!auth.session(socket.requete)) { socket.close(1008, "Session expirée"); continue; }
            if (!socket.vivant) { socket.terminate(); continue; }
            socket.vivant = false;
            socket.ping();
        }
    }, 15000);
    timer.unref();
    return { wss, close() {
        clearInterval(timer);
        maison.events.off("etat", diffuserEtat);
        for (const socket of wss.clients) socket.terminate();
        wss.close();
    } };
}
module.exports = { initialiserWebSocket };

