import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { Store } from '../server/db.js'; import { seedDemo } from '../server/demo.js'; import { ask } from '../server/ema.js'; import { Llm } from '../server/llm.js';
const dir = mkdtempSync('.tmp/llm-'), store = new Store(dir); seedDemo(store);
const llm = new Llm({ threads: 4 }), out = [];
for (const q of ['Müşteri kayıtlarını ne kadar saklayacağız?', 'Destek talepleri neden geliyor?', 'Veri saklama konusunda ne karar aldık?', 'Rapor servisini kim taşıyacak?']) { const a = ask(store, q), r = await llm.rewrite(a); out.push({ q, sources: a.sources.length, mode: r.mode, ms: r.ms, answer: r.answer, note: r.llmNote }); }
const mem = Number(execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${llm.proc?.pid}).PeakWorkingSet64`]).toString());
llm.stop(); store.close(); rmSync(dir, { recursive: true }); mkdirSync('artifacts', { recursive: true });
const r = { model: llm.model(), threads: 4, peakMB: Math.round(mem / 1048576), out }; writeFileSync('artifacts/bench-llm.json', JSON.stringify(r, null, 2)); console.log(JSON.stringify(r, null, 1));
