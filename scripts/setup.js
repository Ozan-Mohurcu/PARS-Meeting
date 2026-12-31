// Model dosyalarını resmi kaynaklarından indirir ve SHA-256 ile doğrular. Var olan doğru dosyaya dokunmaz.
// Kullanım: node scripts/setup.js            (konuşma tanıma + konuşmacı ayırma, ~78 MB indirme)
//           node scripts/setup.js --check    (indirmeden durum)
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { ROOT } from '../server/config.js';

export const TINYASR = 'c2e03f26442ab2e4b9e14c3919a85eede2f86d84';
const tiny = (f) => ({ url: `https://raw.githubusercontent.com/dkaraush/tinyasr/${TINYASR}/models/${f}.gz`, un: 'gz' });
const sherpa = 'https://github.com/k2-fsa/sherpa-onnx/releases/download';
export const FILES = [
  { to: 'models/tr-az.tzf', sha: '7026d94521e77c9a85daa14a24a5b255cb27fce9455de2bb4d1c92a3ff2cd3e6', ...tiny('tr-az.tzf') },
  { to: 'models/silero_vad.onnx', sha: 'f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31', ...tiny('silero_vad.onnx') },
  { to: 'models/tinypar.tpar', sha: '0a1d94dd4580a67ba3a38946ff66681e2640bf02e411604410a12b6103896ac9', ...tiny('tinypar.tpar') },
  { to: 'models/diar/segmentation.onnx', sha: '220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079', url: `${sherpa}/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2`, un: 'tar', member: 'sherpa-onnx-pyannote-segmentation-3-0/model.onnx' },
  { to: 'models/diar/embedding.onnx', sha: 'f1ee61be04000b50392a63442e5dd9feaea7e81dddd494d3647cf1c3d88a1498', url: `${sherpa}/speaker-recongition-models/3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx` },
];
const sha = (b) => createHash('sha256').update(b).digest('hex');
const state = (f) => { const p = path.join(ROOT, f.to); return !existsSync(p) ? 'yok' : sha(readFileSync(p)) === f.sha ? 'doğru' : 'farklı'; };

async function fetchOne(f) {
  const r = await fetch(f.url); if (!r.ok) throw new Error(`${r.status} ${f.url}`);
  let b = Buffer.from(await r.arrayBuffer());
  if (f.un === 'gz') b = gunzipSync(b);
  if (f.un === 'tar') {
    mkdirSync(path.join(ROOT, '.tmp'), { recursive: true }); const d = mkdtempSync(path.join(ROOT, '.tmp', 'kur-'));
    // Windows'un kendi tar'ı; Git Bash'in tar'ı C:\ yolunu uzak adres sanır.
    try { writeFileSync(path.join(d, 'a.tar.bz2'), b); execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', 'a.tar.bz2', f.member], { cwd: d }); b = readFileSync(path.join(d, f.member)); } finally { rmSync(d, { recursive: true, force: true }); }
  }
  if (sha(b) !== f.sha) throw new Error(`${f.to}: SHA-256 tutmuyor, dosya yazılmadı`);
  const p = path.join(ROOT, f.to); mkdirSync(path.dirname(p), { recursive: true }); writeFileSync(`${p}.part`, b); renameSync(`${p}.part`, p);
}

const check = process.argv.includes('--check'); let bad = 0;
for (const f of FILES) {
  const s = state(f);
  if (s === 'doğru' || check) { console.log(`${s.padEnd(8)}${f.to}`); bad += s !== 'doğru'; continue; }
  if (s === 'farklı') { const old = `${path.join(ROOT, f.to)}.eski`; if (!existsSync(old)) copyFileSync(path.join(ROOT, f.to), old); }
  try { await fetchOne(f); console.log(`indi    ${f.to}`); } catch (e) { bad++; console.error(`HATA    ${e.message}`); }
}
for (const [f, n] of [['bin/pars-asr.exe', 'Konuşma tanıma kapalı kalır; README "Sesi yazıya dökmek için"']]) if (!existsSync(path.join(ROOT, f))) console.log(`yok     ${f}. ${n}`);
process.exitCode = bad ? 1 : 0;
