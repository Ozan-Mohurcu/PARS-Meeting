// EMA konuşurken mikrofonda insan sesi kalıyor mu, EMA'nın sesi yazıya giriyor mu? SENTETİK karışım ölçümü.
// İnsan sesi: FLEURS tr_tr (gerçek okuma). EMA: uygulamanın ses motoru (31 Aralık 2026 öncesi sonuçlar Windows Tolga sesiyledir). Yankı: EMA + basit oda yanıtı, seçilen düzeyde eklenir.
// Hoparlör, oda, mikrofon ve tarayıcının yankı gidericisi burada YOK; sonuç gerçek oda başarısı sayılmaz.
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { Asr } from '../server/asr.js';
import { Tts } from '../server/tts.js';
import { wavDecode } from '../server/wav.js';
import { stripEcho } from '../server/echo.js';
import os from 'node:os';

process.env.PARS_PRIORITY ??= 'normal';
const DIR = '.tmp/fleurs', N = Number(process.argv[2] ?? 4), LEVELS = (process.argv[3] ?? '0,-10,-20,-40').split(',').map(Number), RATE = 16000;
if (!existsSync(`${DIR}/test.tsv`)) { console.error('FLEURS örnekleri yok: docs/OLCUMLER.md'); process.exit(1); }
const EMA = ['Mehmet Kaya bildirim izinleri hatasını cuma gününe kadar düzeltecek.', 'Müşteri panelinde yeni tasarımla devam etmeye karar verildi.', 'Zeynep Arslan reklam bütçesi tablosunu haftaya salıya kadar hazırlayacak.', 'Deneme süresi için henüz karar verilmedi, gelecek hafta yeniden bakılacak.'];
const norm = (s) => s.toLocaleLowerCase('tr').replace(/['’]/g, '').match(/[\p{L}\p{N}]+/gu) ?? [];
const f32 = (b) => Float32Array.from({ length: b.length >> 1 }, (_, i) => b.readInt16LE(i * 2) / 32768);
const s16 = (f) => { const b = Buffer.alloc(f.length * 2); f.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2)); return b; };
const rms = (f, a = 0, z = f.length) => { let s = 0; for (let i = a; i < z; i++) s += f[i] * f[i]; return Math.sqrt(s / Math.max(1, z - a)); };
const scale = (f, r) => { const k = r / rms(f); return f.map((v) => v * k); };
const lcs = (a, b) => { let p = new Uint16Array(b.length + 1); for (const x of a) { const c = new Uint16Array(b.length + 1); b.forEach((y, j) => (c[j + 1] = x === y ? p[j] + 1 : Math.max(p[j + 1], c[j]))); p = c; } return p[b.length]; };
/** 60 ms gecikme ve seyrek yansımalar. */
const room = (f) => { const taps = [[960, 1], [1500, 0.4], [2300, 0.25], [3900, 0.12]], o = new Float32Array(f.length + 4000); for (const [d, g] of taps) for (let i = 0; i < f.length; i++) o[i + d] += f[i] * g; return o; };

const ref = new Map(readFileSync(`${DIR}/test.tsv`, 'utf8').split('\n').map((l) => l.split('\t')).filter((c) => c.length > 3).map((c) => [c[1], c[2]]));
const files = readdirSync(`${DIR}/test`).filter((f) => ref.has(f)), tts = new Tts(), asr = new Asr({ threads: 2 });
const says = []; for (const t of EMA) says.push({ t, f: f32(wavDecode(await tts.say(t))) }); tts.stop();
const clips = []; for (const f of files) { const h = scale(f32(wavDecode(readFileSync(`${DIR}/test/${f}`))), 0.05); if (h.length / RATE >= 8 && clips.length < N) clips.push({ h, words: norm(ref.get(f)), ema: says[clips.length % says.length] }); }

const FR = 1600, at = RATE; // EMA 1. saniyede başlar; 100 ms'lik parçalar uygulamadakiyle aynı
const gates = {
  'susturma (şimdiki)': (x, r, a, z) => { for (let i = a; i < Math.min(z, x.length); i++) x[i] = 0; },
  'açık': () => {},
};
const score = (hyp, c, said) => { const h = norm(hyp.map((w) => w.text).join(' ')), H = new Set(c.words), E = new Set(said ? norm(c.ema.t) : []); return { keep: lcs(c.words, h), leak: h.filter((w) => E.has(w) && !H.has(w)).length }; };
const strip = (ws, c, z) => stripEcho(ws, [{ text: c.ema.t, t0: at / RATE, t1: z / RATE }]).words;

const rows = [], total = clips.reduce((n, c) => n + c.words.length, 0), emaWords = clips.reduce((n, c) => n + new Set(norm(c.ema.t).filter((w) => !c.words.includes(w))).size, 0);
await asr.start();
const run = async (x) => asr.transcribe(s16(x));
let base = 0; for (const c of clips) base += score(await run(c.h), c, false).keep;
rows.push({ kapı: 'EMA yok (üst sınır)', yankı_dB: '-', insan: base / total, ema: 0 });
for (const L of LEVELS) for (const [name, gate] of Object.entries(gates)) {
  if (name.startsWith('susturma') && L !== LEVELS[0]) continue;
  let k = 0, l = 0, k2 = 0, l2 = 0;
  for (const c of clips) {
    const play = scale(c.ema.f, 0.1), e = scale(room(play), 0.05 * 10 ** (L / 20)), x = Float32Array.from(c.h), r = new Float32Array(c.h.length), z = at + play.length + 0.35 * RATE;
    for (let i = 0; i < e.length && at + i < x.length; i++) x[at + i] += e[i];
    for (let i = 0; i < play.length && at + i < r.length; i++) r[at + i] = play[i];
    gate(x, r, at, z);
    const w = await run(x), s = score(w, c, true); k += s.keep; l += s.leak;
    const s2 = score(strip(w, c, z), c, true); k2 += s2.keep; l2 += s2.leak;
  }
  rows.push({ kapı: name, yankı_dB: L, insan: k / total, ema: l / emaWords });
  if (!name.startsWith('susturma')) rows.push({ kapı: `${name} + metin süzgeci`, yankı_dB: L, insan: k2 / total, ema: l2 / emaWords });
}
// EMA konuşurken insan susuyor: penceredeki her sözcük (yanlış duyulanlar dahil) sızıntıdır.
const alone = [];
for (const L of LEVELS) { let raw = 0, left = 0, said = 0; for (const [k, m] of says.entries()) { const play = scale(m.f, 0.1), e = scale(room(play), 0.05 * 10 ** (L / 20)), x = new Float32Array(at + e.length + RATE).map(() => (Math.random() - 0.5) * 0.0006); e.forEach((v, i) => (x[at + i] += v)); const w = (await run(x)).filter((q) => q.text.trim()), r = strip(w, { ema: m }, at + play.length + 0.35 * RATE); raw += w.length; left += r.length; said += norm(m.t).length; } alone.push({ yankı_dB: L, EMA_sözcüğü: said, süzgeçsiz_yazılan: raw, süzgeçten_kalan: left }); }
asr.stop();
console.table(alone);
console.log(`${clips.length} kayıt, ${total} insan sözcüğü, ${(clips.reduce((n, c) => n + c.h.length, 0) / RATE).toFixed(0)} sn; yankı düzeyi insan sesine göre`);
console.table(rows.map((r) => ({ ...r, insan: `%${(r.insan * 100).toFixed(0)}`, ema: `%${(r.ema * 100).toFixed(0)}` })));
mkdirSync('artifacts', { recursive: true }); writeFileSync('artifacts/bench-echo.json', JSON.stringify({ rows, alone }, null, 1));
