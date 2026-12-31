// Gerçek kayıtların nereye yazıldığı: geçici, sahte bir LOCALAPPDATA ile sınanır; gerçek klasöre dokunulmaz.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from '../../server/config.js';

const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const envOf = (x) => { const e = { ...process.env, PARS_NO_OPEN: '1' }; delete e.PARS_DATA; delete e.PARS_PORT; return Object.assign(e, x); };
const resolved = (env, ...args) => execFileSync(process.execPath, ['--input-type=module', '-e', "const c = await import(process.env.CFG); process.stdout.write(c.DATA)", '--', ...args], { env: envOf({ CFG: new URL('../../server/config.js', import.meta.url).href, ...env }), cwd: ROOT, encoding: 'utf8' });

test('gerçek kayıtlar varsayılan olarak proje dışına, açık PARS_DATA varsa oraya yazılır', async () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'pars-test-')), local = path.join(tmp, 'Local'), chosen = path.join(tmp, 'secilen'), before = existsSync(path.join(ROOT, 'data'));
  const run = async (env) => {
    const port = await freePort(), p = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: envOf({ LOCALAPPDATA: local, PARS_PORT: String(port), ...env }), stdio: 'ignore' }), base = `http://127.0.0.1:${port}`;
    try {
      let r; for (let i = 0; !r && i < 100; i++) { await new Promise((x) => setTimeout(x, 100)); r = await fetch(base).catch(() => null); }
      const h = { cookie: r.headers.get('set-cookie').split(';')[0], origin: base, 'content-type': 'application/json' };
      const c = await fetch(`${base}/api/meetings`, { method: 'POST', headers: h, body: JSON.stringify({ title: 'Kurgu', starts_at: '2026-12-31T10:00:00+03:00', ends_at: '2026-12-31T11:00:00+03:00', participants: ['Kurgu Kişi'] }) });
      assert.equal(c.ok, true);
      return await (await fetch(`${base}/api/privacy`, { headers: h })).json();
    } finally { p.kill(); await new Promise((x) => (p.exitCode ?? p.signalCode) !== null ? x() : p.on('exit', x)); }
  };
  try {
    const a = await run({}), d = path.join(local, 'PARSMeeting');
    assert.deepEqual([a.dataDir, a.meetings, a.onedrive], [d, 1, false]);
    assert.ok(existsSync(path.join(d, 'pars.db')) && existsSync(path.join(d, 'audio')));
    assert.ok(!existsSync(chosen));
    const b = await run({ PARS_DATA: chosen });
    assert.deepEqual([b.dataDir, b.meetings], [chosen, 1]);
    assert.ok(existsSync(path.join(chosen, 'pars.db')));
    assert.equal(existsSync(path.join(ROOT, 'data')), before, 'proje içinde data/ oluşmamalı');
  } finally { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});

test('boş PARS_DATA ve eksik LOCALAPPDATA proje klasörüne düşmez; demo kendi klasöründe kalır', () => {
  assert.equal(resolved({ LOCALAPPDATA: 'C:\\Sahte', PARS_DATA: '  ' }), 'C:\\Sahte\\PARSMeeting');
  assert.equal(resolved({ LOCALAPPDATA: '' }), path.join(os.homedir(), 'AppData', 'Local', 'PARSMeeting'));
  assert.equal(resolved({ PARS_DATA: 'C:\\Gercek' }, '--demo'), path.join(ROOT, 'data-demo'));
});
