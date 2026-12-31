// Boşta kaynak kullanımı ve uzun kayıt ölçümü. Sunucu ayrı bir süreçte, geçici veri klasörüyle çalışır.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import { wavDecode } from '../server/wav.js';
const dir = mkdtempSync('.tmp/sys-'), port = 4791, base = `http://127.0.0.1:${port}`, out = {};
const ps = (c) => execFileSync('powershell', ['-NoProfile', '-Command', c]).toString().trim();
const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PARS_DATA: dir, PARS_PORT: String(port), PARS_NO_OPEN: '1' }, stdio: 'ignore' });
let cookie; for (let i = 0; i < 50 && !cookie; i++) { await new Promise((r) => setTimeout(r, 200)); cookie = (await fetch(base).catch(() => null))?.headers.get('set-cookie')?.split(';')[0]; }
const call = async (m, u, b) => { const raw = Buffer.isBuffer(b), r = await fetch(base + u, { method: m, headers: { cookie, origin: base, ...(b && !raw ? { 'content-type': 'application/json' } : {}) }, body: raw ? b : b && JSON.stringify(b) }); const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
const one = () => { const [c, w] = ps(`$p=Get-Process -Id ${srv.pid}; "$([int]$p.TotalProcessorTime.TotalMilliseconds) $($p.WorkingSet64)"`).split(' ').map(Number); return { cpu: c, mb: w / 1048576 }; };
try {
  await new Promise((r) => setTimeout(r, 2000)); const a = one(), t0 = Date.now(); await new Promise((r) => setTimeout(r, 15000)); const b = one();
  out.idle = { cpuPercentOfOneCore: +((100 * (b.cpu - a.cpu)) / (Date.now() - t0)).toFixed(2), rssMB: Math.round(b.mb) };
  const D = '.tmp/fleurs/test', pcm = Buffer.concat(readdirSync(D).filter((f) => f.endsWith('.wav')).slice(0, Number(process.argv[2] ?? 18)).flatMap((f) => [wavDecode(readFileSync(`${D}/${f}`)), Buffer.alloc(16000)]));
  const { id } = await call('POST', '/api/meetings', { title: 'Uzun kayıt', starts_at: new Date().toISOString(), participants: ['Test Kişisi'], keep_audio: 1 }), d = await call('GET', `/api/meetings/${id}`);
  await call('POST', `/api/meetings/${id}/consent`, { person_id: d.consent.participants[0].person_id, consent: 'granted', method: 'ölçüm' });
  // Alt süreçlerin (ASR, konuşmacı ayırma) tepe belleği tek bir PowerShell döngüsüyle izlenir.
  const w = spawn('powershell', ['-NoProfile', '-Command', `while($true){Get-CimInstance Win32_Process -Filter "ParentProcessId=${srv.pid}" | % { $q=Get-Process -Id $_.ProcessId -EA 0; if($q){"$($q.ProcessName) $($q.PeakWorkingSet64) $([int]$q.TotalProcessorTime.TotalMilliseconds)"}}; Start-Sleep -Milliseconds 700}`]);
  const peak = {}; w.stdout.on('data', (x) => { for (const l of String(x).split('\n')) { const [n, p, c] = l.trim().split(' '); if (+p) peak[n] = { peakMB: Math.max(peak[n]?.peakMB ?? 0, Math.round(p / 1048576)), cpuSec: Math.max(peak[n]?.cpuSec ?? 0, +(c / 1000).toFixed(1)) }; } });
  const t = Date.now(), r = await call('POST', `/api/meetings/${id}/audio?speakers=0`, pcm); out.long = { ...r, wallMs: Date.now() - t, children: peak, serverPeakMB: Math.round(+ps(`(Get-Process -Id ${srv.pid}).PeakWorkingSet64`) / 1048576) }; w.kill();
  const p0 = performance.now(); await call('GET', `/api/meetings/${id}/peaks`); out.peaksMs = Math.round(performance.now() - p0); const s0 = performance.now(); await call('GET', '/api/search?q=şehir'); out.searchMs = Math.round(performance.now() - s0);
} finally { srv.kill(); await new Promise((r) => setTimeout(r, 500)); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
out.machine = `${os.cpus()[0].model.trim()}, ${os.cpus().length} iş parçacığı`; mkdirSync('artifacts', { recursive: true }); writeFileSync('artifacts/bench-system.json', JSON.stringify(out, null, 2)); console.log(JSON.stringify(out, null, 1));
