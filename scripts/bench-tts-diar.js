// TTS gecikmesi, TTS→ASR turu ve gerçek insan sesleriyle konuşmacı ayırma denemesi.
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { Tts } from '../server/tts.js';
import { Asr, joinWords } from '../server/asr.js';
import { wavDecode } from '../server/wav.js';
import { diarize } from '../server/diarize.js';
const out = {};
const tts = new Tts(), asr = new Asr();
const text = 'Bugün üç açık iş var. Mehmet, arşiv kayıtlarının temizlik planını hazırlıyor.';
let t = performance.now();
let wav = await tts.say(text); out.ttsColdMs = Math.round(performance.now() - t);
t = performance.now(); wav = await tts.say(text); out.ttsWarmMs = Math.round(performance.now() - t);
const pcm = wavDecode(wav); out.ttsAudioSec = +(pcm.length / 32000).toFixed(2); out.voice = tts.voice;
t = performance.now(); out.roundtrip = joinWords(await asr.transcribe(pcm)); out.pttMs = Math.round(performance.now() - t);
// FLEURS'te konuşmacı kimliği yok. Bütün çiftlerinin gömme benzerliği < 0,1 olan üç erkek okuyucu aranır.
// Etiketin dayanağı klibin kendisidir: bir klip tek okuyucudur; klipler bölünüp A B C A B C dizilir.
const sherpa = createRequire(import.meta.url)('sherpa-onnx-node');
const ex = new sherpa.SpeakerEmbeddingExtractor({ model: 'models/diar/embedding.onnx', numThreads: 2 });
const emb = readdirSync('.tmp/fleurs/test').slice(0, 24).map((f) => {
  const pcm = wavDecode(readFileSync(`.tmp/fleurs/test/${f}`)), st = ex.createStream();
  st.acceptWaveform({ sampleRate: 16000, samples: Float32Array.from(new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length)), (x) => x / 32768) });
  const x = ex.compute(st, false), n = Math.hypot(...x); return { f, pcm, x: x.map((y) => y / n) };
});
const cos = (p, q) => p.x.reduce((n, y, i) => n + y * q.x[i], 0);
let best = { m: 9 };
for (const i of emb) for (const j of emb) for (const k of emb) if (i.f < j.f && j.f < k.f) { const m = Math.max(cos(i, j), cos(i, k), cos(j, k)); if (m < best.m) best = { m, c: [i, j, k] }; }
if (best.m >= 0.1) throw new Error('uygun üç okuyucu yok');
out.diarClips = { maxSimilarity: +best.m.toFixed(3), files: best.c.map((c) => c.f) };
const gap = Buffer.alloc(32000 * 0.7), parts = [], truth = []; let at = 0;
const clips = best.c.map((c) => c.pcm);
for (let k = 0; k < 2; k++) clips.forEach((p, i) => { const h = (p.length >> 2) << 1, x = k ? p.subarray(h) : p.subarray(0, h); truth.push({ t0: at, t1: at + x.length / 32000, w: 'ABC'[i] }); parts.push(x, gap); at += (x.length + gap.length) / 32000; });
const mix = Buffer.concat(parts);
for (const speakers of [null, 3]) {
  t = performance.now(); const turns = await diarize(mix, { speakers }); const ms = Math.round(performance.now() - t);
  const lab = (x) => truth.find((k) => x >= k.t0 && x < k.t1)?.w; const cnt = {};
  let good = 0, tot = 0; for (let x = 0; x < at; x += 0.1) { const w = lab(x), u = turns.find((k) => x >= k.t0 && x < k.t1); if (w && u) { tot++; (cnt[u.spk] ??= {})[w] = (cnt[u.spk][w] ?? 0) + 1; } }
  for (const c of Object.values(cnt)) good += Math.max(...Object.values(c));
  out[`diar_${speakers ?? 'auto'}`] = { sec: +at.toFixed(1), ms, found: new Set(turns.map((k) => k.spk)).size, purity: +(good / tot).toFixed(3), cnt, rssMB: Math.round(turns.rss / 1048576) };
}
mkdirSync('artifacts', { recursive: true }); writeFileSync('artifacts/bench-tts-diar.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1)); tts.stop(); asr.stop();
