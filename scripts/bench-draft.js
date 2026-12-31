// Yüklemeden sonra transkript ne zaman okunur, işlem ne zaman biter? Gerçek ASR ve konuşmacı ayırma, HTTP üzerinden.
// Ses: FLEURS tr_tr kayıtları arka arkaya (gerçek okuma sesi, toplantı değil). Kullanım: node scripts/bench-draft.js [kayıt sayısı ...]
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { boot, grantAll } from '../test/helpers.js';
import { wavDecode } from '../server/wav.js';
process.env.PARS_PRIORITY ??= 'normal';
const D = '.tmp/fleurs/test', sets = process.argv.slice(2).map(Number), rows = [], files = readdirSync(D).filter((f) => f.endsWith('.wav'));
const t = await boot();
for (const n of sets.length ? sets : [2, 6]) {
  const pcm = Buffer.concat(files.slice(0, n).flatMap((f) => [wavDecode(readFileSync(`${D}/${f}`)), Buffer.alloc(16000)]));
  const { id } = (await t.call('POST', '/api/meetings', { title: `Ölçüm ${n}`, starts_at: new Date().toISOString(), participants: ['Test Kişisi'] })).body; await grantAll(t, id);
  const t0 = performance.now(); let seen = null, over = false;
  const run = t.call('POST', `/api/meetings/${id}/audio?speakers=0`, pcm).then((r) => { over = true; return r; });
  while (!over && seen == null) { const d = (await t.call('GET', `/api/meetings/${id}`)).body; if (d.draft?.length) seen = performance.now() - t0; else await new Promise((r) => setTimeout(r, 50)); }
  const r = (await run).body, all = performance.now() - t0;
  rows.push({ ses_sn: r.audioSec, transkript_sn: seen == null ? null : +(seen / 1000).toFixed(2), bitiş_sn: +(all / 1000).toFixed(2), asr_sn: +(r.asrMs / 1000).toFixed(2), ayırma_sn: +(r.diarMs / 1000).toFixed(2) });
}
await t.close(); console.table(rows); mkdirSync('artifacts', { recursive: true }); writeFileSync('artifacts/bench-draft.json', JSON.stringify(rows, null, 1));
