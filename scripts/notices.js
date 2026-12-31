// THIRD-PARTY-NOTICES.md üretir: kurulu üretim paketlerinin kendi lisans metinleri ve indirilen motorların bildirimleri. Ağa çıkmaz.
// node scripts/notices.js [--check]     --check: dosya güncel değilse hata koduyla biter
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from '../server/config.js';

const FILE = path.join(ROOT, 'THIRD-PARTY-NOTICES.md'), lock = JSON.parse(readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8')), rows = [], byText = new Map(), none = [];
for (const [k, m] of Object.entries(lock.packages).filter(([k]) => k).sort()) {
  const dir = path.join(ROOT, k), name = k.replace(/^.*node_modules\//, ''), id = `${name} ${m.version}`;
  const f = existsSync(dir) ? readdirSync(dir).filter((x) => /^(licen[cs]e|notice|copying)/i.test(x)).sort() : [];
  rows.push(`| ${name} | ${m.version} | ${m.license ?? 'kilit dosyasında yazmıyor'} | ${f.join(', ') || 'pakette yok'} |`);
  if (!f.length) none.push(id);
  for (const x of f) { const t = readFileSync(path.join(dir, x), 'utf8').replace(/\r/g, '').replace(/[ \t]+$/gm, '').trim(); byText.set(t, [...(byText.get(t) ?? []), id]); }
}
// Lisans metinleri yazar iletişim bilgisi içerebilir; bildirim yükümlülüğü gereği değiştirilmeden alınır.
const out = `# Üçüncü taraf bildirimleri

\`node scripts/notices.js\` ile kurulu paketlerden üretildi; elle düzenlemeyin. Bu depo aşağıdaki parçaları içermez, kurulum sırasında kendi kaynaklarından iner. Ayrıntılı matris: [docs/LISANSLAR.md](docs/LISANSLAR.md).

Google Meet, Google LLC'nin; Microsoft Teams, Microsoft şirketler grubunun; Zoom, Zoom Communications, Inc.'in markasıdır. Adlar yalnızca uyumluluğu anlatmak için kullanılır; ortaklık, sponsorluk ya da onay bildirmez.

## Motorlar ve modeller

| Parça | Lisans |
|---|---|
| TinyASR (kod ve modeller) | Apache-2.0 |
| Silero VAD | MIT |
| pyannote segmentation 3.0 (© 2022 CNRS) | MIT |
| 3D-Speaker ERes2Net | Apache-2.0 |
| ONNX Runtime (sherpa-onnx ile gelir) | MIT |
| EMA Lightning 1.3.0, kod ve ağırlıklar (Canberk Aslan) | Apache-2.0 |
| normalizer-tr 0.11.1 (Erdem Tuna) | Apache-2.0 |
| PyTorch, EMA Lightning'in çalışması için | BSD-3-Clause |

EMA Lightning'in ağırlıkları değiştirilmeden kullanılır. Uygulama yalnızca "Meet", "Teams" ve "Meeting" sözcüklerinin okunuşunu düzeltir ve ses düzeyini eşitler. Ürettiği ses yapay zekâ üretimidir. Lisans metni kurulumda \`models/ema-lightning/LICENSE\` olarak iner.

## npm paketleri

| Paket | Sürüm | Lisans | Metin dosyası |
|---|---|---|---|
${rows.join('\n')}

Pakette lisans metni bulunmayanlar: ${none.join(', ') || 'yok'}.

## Lisans metinleri

${[...byText].map(([t, ids]) => `### ${ids.join(', ')}\n\n~~~text\n${t}\n~~~`).join('\n\n')}
`;
if (process.argv.includes('--check')) { const ok = existsSync(FILE) && readFileSync(FILE, 'utf8').replace(/\r/g, '') === out; console.log(ok ? 'güncel' : 'güncel değil: node scripts/notices.js'); process.exit(ok ? 0 : 1); }
writeFileSync(FILE, out); console.log(`${rows.length} paket, ${byText.size} ayrı metin, ${(out.length / 1024).toFixed(0)} KB; metinsiz: ${none.join(', ') || 'yok'}`);
