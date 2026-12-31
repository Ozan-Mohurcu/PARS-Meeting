import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createApp } from './app.js';
import { DATA, DEMO, OLD_DATA, PORT, inOneDrive } from './config.js';
import { seedDemo } from './demo.js';

const url = `http://127.0.0.1:${PORT}`;
const show = () => { if (process.argv.includes('--open') && !process.env.PARS_NO_OPEN) spawn('explorer.exe', [url], { detached: true, stdio: 'ignore' }).unref(); };
// Port, veritabanı açılmadan önce denetlenir: ikinci kopya, süren bir kaydın geçici sesini temizlememelidir.
const busy = await new Promise((r) => { const s = net.connect(PORT, '127.0.0.1', () => { s.destroy(); r(true); }); s.on('error', () => r(false)); });
if (busy) {
  const mine = /<title>PARS Meeting<\/title>/.test(await fetch(url, { headers: { connection: 'close' }, signal: AbortSignal.timeout(3000) }).then((r) => r.text()).catch(() => ''));
  if (mine) { console.log(`PARS zaten açık: ${url}`); show(); } else { console.error(`Port ${PORT} başka bir program tarafından kullanılıyor. PARS_PORT ile başka port verin.`); process.exitCode = 1; }
} else {
  const app = createApp({ dataDir: DATA, port: PORT });
  await app.listen();
  if (DEMO && seedDemo(app.store)) console.log('Demo verisi eklendi.');
  console.log(`PARS Meeting hazır: ${url}\nVeri klasörü: ${DATA}\nKapatmak için bu pencereyi kapatın veya Ctrl+C'ye basın.`);
  if (!DEMO && inOneDrive(DATA)) console.log('Uyarı: PARS_DATA OneDrive içinde bir klasörü gösteriyor; kayıtlar buluta kopyalanabilir.');
  if (!DEMO && DATA !== OLD_DATA && existsSync(path.join(OLD_DATA, 'pars.db'))) console.log(`Not: ${OLD_DATA} içinde eski kayıtlar var. Taşınmadı ve silinmedi.`);
  show();
  for (const s of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) process.on(s, () => app.close().finally(() => process.exit(0)));
}
