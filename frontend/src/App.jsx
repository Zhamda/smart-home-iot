import { useEffect, useState } from "react";
import HistoriqueMaison from "./HistoriqueMaison.jsx";
import { requete, envoyer } from "./api";
import "./App.css";

const cartes = [
    { nom: "lampe", titre: "Éclairage", actif: "Allumée", inactif: "Éteinte", boutons: [["ON", "Allumer"], ["OFF", "Éteindre"]] },
    { nom: "chauffage", titre: "Chauffage", actif: "Allumé", inactif: "Éteint", boutons: [["ON", "Allumer"], ["OFF", "Éteindre"]] },
    { nom: "presence", titre: "Présence", actif: "Personne détectée", inactif: "Salon vide", boutons: [["ENTER", "Entrer"], ["EXIT", "Sortir"]] },
    { nom: "fenetre", titre: "Fenêtre", actif: "Ouverte", inactif: "Fermée", boutons: [["OPEN", "Ouvrir"], ["CLOSE", "Fermer"]] }
];

function App() {
    const [session, setSession] = useState(null);
    const [chargement, setChargement] = useState(true);
    const [maison, setMaison] = useState(null);
    const [connecte, setConnecte] = useState(false);
    const [message, setMessage] = useState("");
    const [envoi, setEnvoi] = useState(false);
    const [username, setUsername] = useState("admin");
    const [password, setPassword] = useState("");
    const [horloge, setHorloge] = useState(() => Date.now());

    useEffect(() => {
        const timer = setInterval(() => setHorloge(Date.now()), 10000);
        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        let actif = true;
        requete("/api/session").then(data => { if (actif) setSession(data); })
            .catch(() => {}).finally(() => { if (actif) setChargement(false); });
        const expirer = () => { setSession(null); setMaison(null); setMessage("Session expirée. Reconnectez-vous."); };
        window.addEventListener("session-expire", expirer);
        return () => { actif = false; window.removeEventListener("session-expire", expirer); };
    }, []);

    useEffect(() => {
        if (!session) return;
        let actif = true;
        let socket;
        let timer;
        requete("/api/maison").then(data => { if (actif) setMaison(data); }).catch(error => { if (actif) setMessage(error.message); });
        function connecter() {
            if (!actif) return;
            const url = new URL("/ws", window.location.href);
            url.protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
            socket = new WebSocket(url);
            socket.onopen = () => { if (actif) setConnecte(true); };
            socket.onmessage = event => {
                if (!actif) return;
                try { setMaison(JSON.parse(event.data)); } catch { setMessage("État reçu invalide"); }
            };
            socket.onclose = event => {
                if (!actif) return;
                setConnecte(false);
                if (event.code === 1008) window.dispatchEvent(new Event("session-expire"));
                else timer = setTimeout(connecter, 2000);
            };
            socket.onerror = () => { if (actif) setConnecte(false); };
        }
        timer = setTimeout(connecter, 0);
        return () => { actif = false; clearTimeout(timer); socket?.close(); };
    }, [session]);

    async function connexion(event) {
        event.preventDefault();
        setEnvoi(true); setMessage("");
        try {
            setSession(await envoyer("/api/login", { username, password }));
            setPassword("");
        } catch (error) { setMessage(error.message); }
        finally { setEnvoi(false); }
    }
    async function deconnexion() {
        try { await envoyer("/api/logout"); }
        catch (error) { setMessage(error.message); return; }
        setSession(null); setMaison(null); setConnecte(false); setMessage("");
    }
    async function commander(nom, commande) {
        setEnvoi(true);
        try { const data = await envoyer("/api/command", { equipement: nom, commande }); setMessage(data.message); }
        catch (error) { setMessage(error.message); }
        finally { setEnvoi(false); }
    }
    async function changerMode(mode) {
        setEnvoi(true);
        try { await envoyer("/api/mode", { mode }); setMessage("Mode " + mode + " activé"); }
        catch (error) { setMessage(error.message); }
        finally { setEnvoi(false); }
    }
    if (chargement) return <main className="dashboard"><p>Chargement de la session…</p></main>;
    if (!session) return (
        <main className="connexion">
            <p className="eyebrow">CLOUD COMPUTING & IOT · S5</p>
            <h1>Smart Home</h1>
            <p>Pilotez la maison et consultez son état en temps réel.</p>
            <form onSubmit={connexion}>
                <label htmlFor="username">Utilisateur</label>
                <input id="username" autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} required />
                <label htmlFor="password">Mot de passe</label>
                <input id="password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required maxLength={256} />
                <button disabled={envoi} type="submit">{envoi ? "Connexion…" : "Se connecter"}</button>
            </form>
            <p role="status" className="message">{message}</p>
        </main>
    );
    return (
        <main className="dashboard">
            <header>
                <div><p className="eyebrow">CLOUD COMPUTING & IOT · S5</p><h1>Smart Home</h1></div>
                <div className="statuts">
                    <span className={connecte ? "online" : "offline"}>Interface {connecte ? "connectée" : "en reconnexion"}</span>
                    <span className={maison?.brokerConnected ? "online" : "offline"}>MQTT {maison?.brokerConnected ? "TLS connecté" : "hors ligne"}</span>
                    <button onClick={deconnexion}>Se déconnecter</button>
                </div>
            </header>
            {!maison ? <p>Chargement de la maison…</p> : <>
                <section className="mode" aria-label="Mode de la maison">
                    <h2>Mode de la maison</h2><p className="etat">{maison.mode === "presence" ? "Présence" : "Absence"}</p>
                    <button disabled={envoi} aria-pressed={maison.mode === "presence"} onClick={() => changerMode("presence")}>Présence</button>
                    <button disabled={envoi} aria-pressed={maison.mode === "absence"} onClick={() => changerMode("absence")}>Absence</button>
                </section>
                <section className="grid" aria-label="Équipements">
                    {cartes.map(carte => {
                        const shadow = maison.shadows[carte.nom];
                        const pending = shadow.pending || Object.keys(shadow.delta).length > 0;
                        const stale = !shadow.reportedAt || horloge - Date.parse(shadow.reportedAt) > 60000;
                        return <article className="card" key={carte.nom} data-device={carte.nom}>
                            <h2>{carte.titre}</h2>
                            <p className="etat" data-testid={"etat-" + carte.nom}>{maison[carte.nom] === null ? "Inconnu" : maison[carte.nom] ? carte.actif : carte.inactif}</p>
                            <div className="actions">{carte.boutons.map(([cmd, label]) => <button key={cmd} disabled={envoi} onClick={() => commander(carte.nom, cmd)}>{label}</button>)}</div>
                            {pending && <p className="attente">Confirmation de l’équipement en attente</p>}
                            {stale && <p className="muted">Dernière information ancienne : état à vérifier</p>}
                            <details><summary>Device Shadow</summary>
                                <dl><dt>Desired</dt><dd><code>{JSON.stringify(shadow.desired)}</code></dd>
                                    <dt>Reported</dt><dd><code>{JSON.stringify(shadow.reported)}</code></dd>
                                    <dt>Delta</dt><dd><code>{JSON.stringify(shadow.delta)}</code></dd></dl>
                            </details>
                        </article>;
                    })}
                    <article className="card" data-device="temperature"><h2>Température</h2>
                        <p className="temperature">{maison.temperature ?? "--"} <small>°C</small></p>
                        <p className="muted">Chauffage : marche sous 18 °C, arrêt dès 22 °C.</p>
                    </article>
                    <article className="card"><h2>Sécurité</h2>
                        <p className={maison.mode === "absence" && maison.fenetre ? "alerte" : "online"}>
                            {maison.mode === "absence" && maison.fenetre ? "Alerte : fenêtre ouverte" : "Aucune alerte d’ouverture active"}
                        </p><p className="muted">Les alertes sont conservées dans l’historique.</p>
                    </article>
                </section>
            </>}
            <p role="status" className="message">{message}</p>
            <HistoriqueMaison />
        </main>
    );
}
export default App;

