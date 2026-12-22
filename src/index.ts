/**
 * LorieL Web Sentinel - zero-cost uptime & SSL monitor
 * @author Bora Dogan (github.com/LorieL06)
 */

import https from 'https';
import fs from 'fs';
import path from 'path';
import type { TLSSocket } from 'tls';

interface Site {
    name: string;
    url: string;
}

const SITES_PATH = path.resolve(process.cwd(), 'sites.json');
const TIMEOUT_MS = 10_000;
const SSL_MIN_DAYS = Number.parseInt(process.env.SSL_MIN_DAYS ?? '14', 10);

function loadSites(): Site[] {
    if (!fs.existsSync(SITES_PATH)) {
        throw new Error('sites.json not found.');
    }
    const data: unknown = JSON.parse(fs.readFileSync(SITES_PATH, 'utf-8'));
    if (!Array.isArray(data)) throw new Error('sites.json must be an array.');
    return data.map((item, i) => {
        const { name, url } = item as Partial<Site>;
        if (typeof name !== 'string' || typeof url !== 'string' || !url.startsWith('https://')) {
            throw new Error(`sites.json entry ${i} needs a name and an https:// url.`);
        }
        return { name, url };
    });
}

function checkSite(site: Site): Promise<string> {
    return new Promise((resolve, reject) => {
        const req = https.request(site.url, { method: 'GET' }, (res) => {
            const cert = (res.socket as TLSSocket).getPeerCertificate?.();
            res.resume();

            let sslDaysLeft: number | null = null;
            if (cert && cert.valid_to) {
                sslDaysLeft = Math.floor((new Date(cert.valid_to).getTime() - Date.now()) / 86_400_000);
            }

            const status = res.statusCode ?? 0;
            if (status < 200 || status >= 400) {
                return reject(new Error(`DOWN: ${site.name} returned status ${status}`));
            }
            if (sslDaysLeft !== null && sslDaysLeft < SSL_MIN_DAYS) {
                return reject(new Error(`SSL: ${site.name} certificate expires in ${sslDaysLeft} days`));
            }
            resolve(`ALIVE: ${site.name} | Status: ${status} | SSL: ${sslDaysLeft ?? 'N/A'} days left`);
        });

        req.on('error', (e) => reject(new Error(`DOWN: ${site.name} | Error: ${e.message}`)));
        req.setTimeout(TIMEOUT_MS, () => {
            req.destroy(new Error(`timed out after ${TIMEOUT_MS / 1000}s`));
        });
        req.end();
    });
}

async function runSentinel(): Promise<void> {
    console.log('--- LorieL Web Sentinel Starting ---');

    let sites: Site[];
    try {
        sites = loadSites();
    } catch (error) {
        console.error(`Error: ${(error as Error).message}`);
        process.exit(1);
    }

    const results = await Promise.allSettled(sites.map(checkSite));
    let hasErrors = false;

    for (const result of results) {
        if (result.status === 'fulfilled') {
            console.log(`[LorieL Sentinel] ${result.value} ✔`);
        } else {
            console.error(`[LorieL Sentinel] 🚨 ${(result.reason as Error).message}`);
            hasErrors = true;
        }
    }

    if (hasErrors) {
        console.error('\nLorieL Web Sentinel detected issues. ❌ Failing the pipeline to trigger alerts.');
        process.exit(1);
    }
    console.log('\nAll systems operational. ✅ LorieL Sentinel going to sleep.');
}

runSentinel();
