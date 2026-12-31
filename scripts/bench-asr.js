// Gerçek insan sesi (FLEURS tr_tr test, CC BY 4.0) üzerinde WER, RTF, bellek ve canlı gecikme ölçümü.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { Asr, joinWords } from '../server/asr.js';
import { wavDecode } from '../server/wav.js';
import { fold } from '../server/text.js';

const DIR = '.tmp/fleurs';
if (!existsSync(`${DIR}/test.tsv`)) { console.error('FLEURS örnekleri yok: docs/OLCUMLER.md içindeki indirme komutuna bakın.'); process.exit(1); }
const N = Number(process.argv[2] ?? 40);
const ref = new Map(readFileSync(`${DIR}/test.tsv`, 'utf8').split('\n').map((l) => l.split('\t')).filter((c) => c.length > 3).map((c) => [c[1], c[2]]));
const norm = (s) => s.toLocaleLowerCase('tr').replace(/['’]/g, '').match(/[\p{L}\p{N}]+/gu) ?? [];
const dist = (a, b) => {
  let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const c = [i];
    for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1]));
    p = c;
  }
  return p[b.length];
};
const proc = (pid) => {
  const o = execFileSync('powershell', ['-NoProfile', '-Command', `$p=Get-Process -Id ${pid}; "$($p.PeakWorkingSet64) $($p.WorkingSet64) $($p.TotalProcessorTime.TotalMilliseconds)"`]).toString().trim().split(' ').map((x) => Number(x.replace(',', '.')));
  return { peakMB: +(o[0] / 1048576).toFixed(1), rssMB: +(o[1] / 1048576).toFixed(1), cpuMs: o[2] };
};

const files = readdirSync(`${DIR}/test`).filter((f) => ref.has(f)).slice(0, N);
const clips = files.map((f) => ({ f, pcm: wavDecode(readFileSync(`${DIR}/test/${f}`)) }));
const asr = new Asr({ threads: 2 });
const info = await asr.start();
const pid = asr.proc.pid;
let err = 0, words = 0, cerE = 0, chars = 0, audio = 0, ms = 0;
const samples = [];
for (const { f, pcm } of clips) {
  const t = performance.now();
  const hyp = joinWords(await asr.transcribe(pcm));
  ms += performance.now() - t;
  audio += pcm.length / 32000;
  const a = norm(ref.get(f)), b = norm(hyp);
  err += dist(a, b); words += a.length;
  cerE += dist([...a.join(' ')], [...b.join(' ')]); chars += a.join(' ').length;
  if (samples.length < 4) samples.push({ ref: ref.get(f), hyp });
}
const cpu = proc(pid);

// Canlı akış: gerçek zamanlı 100 ms parçalar, 3 klip paralel değil sırayla.
const lat = [], first = [];
for (const { pcm } of clips.slice(0, 2)) {
  let t0 = performance.now(), sent = 0, got = false;
  const s = await asr.open('live', { onEvent: (m) => {
    if (m.ev !== 'partial' && m.ev !== 'commit') return;
    const w = [...(m.words ?? []), ...(m.open ?? []), ...(m.tail ?? [])].filter((x) => x.text.trim()).at(-1);
    if (!w) return;
    if (!got) (got = true), first.push(performance.now() - t0 - w.start * 1000);
    lat.push(performance.now() - t0 - w.end * 1000);
  } });
  const cut = pcm.subarray(0, 32000 * 10);
  for (let i = 0; i < cut.length; i += 3200) {
    await new Promise((r) => setTimeout(r, Math.max(0, t0 + (++sent) * 100 - performance.now())));
    await s.push(cut.subarray(i, i + 3200), 50);
  }
  await s.finish();
}
lat.sort((a, b) => a - b);
const r = {
  date: new Date().toISOString(), engine: info, threads: 2, clips: clips.length, audioSec: +audio.toFixed(1),
  wer: +(100 * err / words).toFixed(2), cer: +(100 * cerE / chars).toFixed(2),
  rtf: +(ms / 1000 / audio).toFixed(4), xRealtime: +(audio / (ms / 1000)).toFixed(1),
  cpuSecPerAudioSec: +(cpu.cpuMs / 1000 / audio).toFixed(4), peakMB: cpu.peakMB, rssMB: cpu.rssMB,
  live: { partialMedianMs: Math.round(lat[lat.length >> 1]), partialP90Ms: Math.round(lat[Math.floor(lat.length * 0.9)]), firstWordMs: first.map(Math.round) },
  samples,
};
mkdirSync('artifacts', { recursive: true });
writeFileSync('artifacts/bench-asr.json', JSON.stringify(r, null, 2));
console.log(JSON.stringify(r, null, 2));
asr.stop();
