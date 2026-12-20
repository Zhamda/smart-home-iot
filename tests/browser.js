const { chromium, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const base = process.env.API_URL || 'http://127.0.0.1:3000';
    const password = fs.readFileSync(path.join(__dirname, '../.secrets/admin-password.txt'), 'utf8').trim();
    try {
        await page.goto(base);
        await expect(page.getByRole('button', { name: 'Se connecter', exact: true })).toBeVisible();
        await page.getByLabel('Mot de passe').fill(password);
        await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
        await expect(page.getByText('MQTT TLS connecté', { exact: true })).toBeVisible();
        await expect(page.getByText('Interface connectée', { exact: true })).toBeVisible();
        const mode = page.getByRole('region', { name: 'Mode de la maison' });
        await mode.getByRole('button', { name: 'Absence', exact: true }).click();
        const fenetre = page.locator('[data-device="fenetre"]');
        await fenetre.getByRole('button', { name: 'Ouvrir', exact: true }).click();
        await expect(page.getByTestId('etat-fenetre')).toHaveText('Ouverte');
        await expect(page.getByText('Alerte : fenêtre ouverte', { exact: true })).toBeVisible();
        await fenetre.getByRole('button', { name: 'Fermer', exact: true }).click();
        await expect(page.getByTestId('etat-fenetre')).toHaveText('Fermée');
        const presence = page.locator('[data-device="presence"]');
        await presence.getByRole('button', { name: 'Entrer', exact: true }).click();
        await expect(page.getByTestId('etat-presence')).toHaveText('Personne détectée');
        await presence.getByRole('button', { name: 'Sortir', exact: true }).click();
        await expect(page.getByTestId('etat-presence')).toHaveText('Salon vide');
        await page.getByRole('tab', { name: 'Commandes', exact: true }).click();
        await expect(page.getByRole('table')).toContainText('Confirmée', { timeout: 10000 });
        await mode.getByRole('button', { name: 'Présence', exact: true }).click();
        fs.mkdirSync(path.join(__dirname, '../docs/screenshots'), { recursive: true });
        await page.screenshot({ path: path.join(__dirname, '../docs/screenshots/dashboard-connecte.png'), fullPage: false });
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(page.getByRole('heading', { name: 'Smart Home', exact: true })).toBeVisible();
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        expect(overflow).toBe(false);
        await page.screenshot({ path: path.join(__dirname, '../docs/screenshots/dashboard-mobile.png'), fullPage: true });
        await page.getByRole('button', { name: 'Se déconnecter', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Se connecter', exact: true })).toBeVisible();
        expect(errors).toEqual([]);
        console.log('PASS: browser login, live WebSocket updates, controls, alerts, history, logout and mobile layout.');
    } finally { await browser.close(); }
})().catch(() => { console.error('Browser validation failed. Check the UI and running stack; credentials were not logged.'); process.exitCode = 1; });
