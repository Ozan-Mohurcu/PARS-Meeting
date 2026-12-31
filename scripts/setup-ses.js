// EMA'nın sesini kurar: EMA Lightning (Apache-2.0) ağırlıkları ve Python paketleri. Her dosya sabit sürümden iner ve SHA-256 ile doğrulanır; kurulumdan sonra ağ gerekmez.
// Kullanım: npm run setup:ses                    torch 2.6+ olan bir Python varsa onu salt okunur kullanır, yalnızca iki küçük paket ekler (~1,4 MB + model 34 MB)
//           npm run setup:ses -- --isolated      torch dahil her şeyi proje klasörüne kurar (CPU sürümü, Python 3.12 gerekir)
//           npm run setup:ses -- --check         indirmeden durum
// Başka Python: PARS_PYTHON=C:\...\python.exe
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from '../server/config.js';
import { EMA, Tts } from '../server/tts.js';

const args = process.argv.slice(2), dir = path.join(ROOT, EMA.dir), pkg = path.join(ROOT, EMA.packages), INFO = path.join(pkg, 'kurulum.json');
const sha = (b) => createHash('sha256').update(b).digest('hex'), good = (f) => existsSync(path.join(dir, f)) && sha(readFileSync(path.join(dir, f))) === EMA.files[f];
if (args.includes('--check')) { for (const f of Object.keys(EMA.files)) console.log(good(f) ? 'doğru  ' : 'yok    ', `${EMA.dir}/${f}`); console.log(existsSync(INFO) ? `kurulu  ${readFileSync(INFO, 'utf8')}` : `yok     ${EMA.packages}`); process.exit(new Tts().available() && Object.keys(EMA.files).every(good) ? 0 : 1); }

/** Kurulumu değiştirmeden sorar: sürüm ve gerekli paketler. */
const PROBE = `import sys,json
from importlib.metadata import version
def v(n):
    try: return version(n)
    except Exception: return None
print(json.dumps(dict(exe=sys.executable,py=sys.version_info[:2],torch=v('torch'),numpy=v('numpy'),hub=v('huggingface_hub'))))`;
const ask = (cmd, a = []) => { const r = spawnSync(cmd, [...a, '-E', '-c', PROBE], { encoding: 'utf8', windowsHide: true, timeout: 30000 }); try { return JSON.parse(r.stdout); } catch { return null; } };
const found = (process.env.PARS_PYTHON ? [ask(process.env.PARS_PYTHON)] : [ask('py', ['-3.12']), ask('python'), ask('py', ['-3.13']), ask('py', ['-3.14']), ask('py', ['-3.11'])]).filter(Boolean);
const min = (v, a, b) => { const [x, y] = (v ?? '0.0').split('.').map(Number); return x > a || (x === a && y >= b); };
const ready = args.includes('--isolated') ? null : found.find((p) => p.py[0] === 3 && p.py[1] >= 11 && p.py[1] <= 14 && min(p.torch, 2, 6) && min(p.numpy, 1, 24) && min(p.hub, 0, 20)), py = ready ?? found.find((p) => p.py.join('.') === '3.12');
if (!py) { console.error('Uygun Python yok. Python 3.12 (64 bit) kurun: https://www.python.org/downloads/ ya da torch 2.6+ olan bir Python için PARS_PYTHON verin.'); process.exit(2); }

mkdirSync(dir, { recursive: true });
await Promise.all(Object.keys(EMA.files).map(async (f) => {
  if (good(f)) return console.log(`doğru   ${EMA.dir}/${f}`);
  const r = await fetch(`${EMA.source}/resolve/${EMA.revision}/${f}`); if (!r.ok) throw new Error(`${r.status} ${f}`);
  const b = Buffer.from(await r.arrayBuffer()); if (sha(b) !== EMA.files[f]) throw new Error(`${f}: SHA-256 tutmuyor, dosya yazılmadı`);
  writeFileSync(path.join(dir, `${f}.part`), b); renameSync(path.join(dir, `${f}.part`), path.join(dir, f)); console.log(`indi    ${EMA.dir}/${f}`);
}));

const isolated = !ready, tmp = `${pkg}.yeni`; rmSync(tmp, { recursive: true, force: true });
console.log(isolated ? 'Paketler ve CPU torch proje klasörüne iniyor, birkaç dakika sürebilir…' : `Var olan torch ${py.torch} kullanılacak (salt okunur): ${py.exe}`);
execFileSync(py.exe, ['-m', 'pip', 'install', '-q', '--disable-pip-version-check', '--no-deps', '--only-binary', ':all:', '--require-hashes', '--index-url', 'https://pypi.org/simple', ...(isolated ? ['--extra-index-url', 'https://download.pytorch.org/whl/cpu'] : []), '--target', tmp, '-r', path.join(ROOT, 'scripts', isolated ? 'ses-tam.txt' : 'ses-paketler.txt')], { stdio: 'inherit' });
rmSync(pkg, { recursive: true, force: true }); renameSync(tmp, pkg);
writeFileSync(path.join(dir, 'LICENSE'), readFileSync(path.join(pkg, 'ema_lightning-1.3.0.dist-info/licenses/LICENSE')));
writeFileSync(INFO, JSON.stringify({ python: py.exe, isolated, torch: isolated ? '2.11.0+cpu' : py.torch }));

const tts = new Tts(), t = performance.now(), wav = await tts.say('Merhaba, ben EMA.'); tts.stop();
console.log(`hazır   ${tts.voice}, deneme ${((performance.now() - t) / 1000).toFixed(1)} sn, ${wav.length} bayt`);
