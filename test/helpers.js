import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from '../server/config.js';
import { createApp } from '../server/app.js';

export async function boot(opts = {}) {
  mkdirSync(path.join(ROOT, '.tmp'), { recursive: true });
  const dataDir = mkdtempSync(path.join(ROOT, '.tmp', 't-'));
  const app = createApp({ dataDir, port: 0, ...opts });
  const port = await app.listen(), base = `http://127.0.0.1:${port}`, cookie = `pars_${port}=${app.token}`;
  const call = async (method, url, body, h = {}) => {
    const raw = Buffer.isBuffer(body);
    const r = await fetch(base + url, { method, headers: { cookie, origin: base, ...(body && !raw ? { 'content-type': 'application/json' } : {}), ...h }, body: raw ? body : body ? JSON.stringify(body) : undefined });
    const ct = r.headers.get('content-type') ?? '';
    return { status: r.status, headers: r.headers, body: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  return { app, base, port, cookie, call, dataDir, close: async () => { await app.close(); rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } };
}
export const grantAll = async (t, mid) => { for (const p of (await t.call('GET', `/api/meetings/${mid}`)).body.consent.participants) await t.call('POST', `/api/meetings/${mid}/consent`, { person_id: p.person_id, consent: 'granted', method: 'test' }); };
