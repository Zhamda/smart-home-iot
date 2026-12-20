export async function requete(url, options = {}) {
    const response = await fetch(url, { credentials: "same-origin", ...options,
        headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers } });
    const data = await response.json();
    if (!response.ok) {
        if (response.status === 401 && url !== "/api/login") window.dispatchEvent(new Event("session-expire"));
        throw new Error(data.erreur || "Requête impossible");
    }
    return data;
}
export const envoyer = (url, data = {}) => requete(url, { method: "POST", body: JSON.stringify(data) });

