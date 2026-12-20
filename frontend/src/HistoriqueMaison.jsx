import { useEffect, useState } from "react";
import { requete } from "./api";

const colonnes = {
    mesures: ["Équipement", "Valeur", "Date"],
    commandes: ["Équipement", "Commande", "Statut", "Origine", "Date"],
    evenements: ["Type", "Événement", "Date"]
};
function HistoriqueMaison() {
    const [donnees, setDonnees] = useState({ mesures: [], commandes: [], evenements: [] });
    const [onglet, setOnglet] = useState("mesures");
    const [erreur, setErreur] = useState("");
    useEffect(() => {
        let actif = true;
        let timer;
        async function charger() {
            try {
                const noms = Object.keys(colonnes);
                const resultats = await Promise.all(noms.map(nom => requete("/api/" + nom)));
                if (actif) { setDonnees(Object.fromEntries(noms.map((nom, i) => [nom, resultats[i]]))); setErreur(""); }
            } catch (error) { if (actif) setErreur(error.message); }
            finally { if (actif) timer = setTimeout(charger, 5000); }
        }
        charger();
        return () => { actif = false; clearTimeout(timer); };
    }, []);
    function valeurs(row) {
        const date = new Date(row.timestamp).toLocaleString("fr-FR");
        if (onglet === "mesures") return [row.device_id, row.values_json, date];
        if (onglet === "commandes") return [row.device_id, row.command,
            ({ confirmed: "Confirmée", pending: "En attente", superseded: "Remplacée", legacy: "Historique" })[row.status] || row.status,
            row.source || "—", date];
        return [row.type, row.message, date];
    }
    return <section className="historique">
        <h2>Historique de la maison</h2>
        <div className="onglets" role="tablist" aria-label="Historique">
            {[["mesures", "Mesures"], ["commandes", "Commandes"], ["evenements", "Alertes et événements"]].map(([nom, label]) =>
                <button key={nom} role="tab" id={"tab-" + nom} aria-selected={onglet === nom} aria-controls="historique-panel" onClick={() => setOnglet(nom)}>{label}</button>)}
        </div>
        {erreur && <p role="alert">{erreur}</p>}
        <div role="tabpanel" id="historique-panel" aria-labelledby={"tab-" + onglet} className="table-wrap">
            <table><thead><tr>{colonnes[onglet].map(col => <th key={col} scope="col">{col}</th>)}</tr></thead>
                <tbody>{donnees[onglet].slice(0, 100).map(row => <tr key={row.id}>{valeurs(row).map((valeur, i) => <td key={i}>{valeur}</td>)}</tr>)}</tbody></table>
            {donnees[onglet].length === 0 && !erreur && <p className="muted">Aucune donnée enregistrée pour le moment.</p>}
        </div>
    </section>;
}
export default HistoriqueMaison;

