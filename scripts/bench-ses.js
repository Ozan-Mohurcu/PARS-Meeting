// EMA Lightning ölçümü: açılış, üretim süresi, bellek, ağ bağlantısı ve yerel konuşma tanımayla geri okuma. Örnek ses: artifacts/ses-ornek.wav
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Asr, joinWords } from '../server/asr.js';
import { Tts } from '../server/tts.js';

const LINES = ['Hukuk ile saklama politikası, 4 Ocak Pazartesi saat 15:00.', "Toplantı 14:30'da başlayacak, bütçe 1.250.000 TL.", 'Son Teams toplantısında 1 karar var.', "Google Meet'te ve Zoom'da konuştuk.", 'PARS Meeting, toplantılarınızı bilgisayarınızda tutar.', 'Üçüncü maddede %12,5 artış, 31.12.2026 tarihinde bitti.', '2 açık iş var. Mehmet Kaya: Bildirim izinleri hatasını cuma gününe kadar düzelteceğim.'];
const now = () => performance.now(), tts = new Tts(), asr = new Asr(), out = { rows: [] };
let t = now(); await tts.say('Merhaba.'); out.ilkIstekSn = +((now() - t) / 1000).toFixed(2); out.ses = tts.voice;
const ps = (c) => execFileSync('powershell.exe', ['-NoProfile', '-Command', c], { encoding: 'utf8' }).trim(), pid = tts.proc.pid;
for (const x of LINES) { t = now(); const w = await tts.say(x, 1, 16000), s = (now() - t) / 1000, sec = (w.length - 44) / 32000; out.rows.push({ metin: x, uretim_sn: +s.toFixed(2), ses_sn: +sec.toFixed(2), duyulan: joinWords(await asr.transcribe(w.subarray(44))) }); }
const busy = tts.say(LINES.join(' ').repeat(3)); out.baglanti = ps(`@(Get-NetTCPConnection -OwningProcess ${pid} -ErrorAction SilentlyContinue).Count`); await busy;
out.bellek = ps(`$p=Get-Process -Id ${pid}; 'çalışan ' + [int]($p.WorkingSet64/1MB) + ' MB, tepe ' + [int]($p.PeakWorkingSet64/1MB) + ' MB, özel ' + [int]($p.PrivateMemorySize64/1MB) + ' MB'`);
out.rtf = +(out.rows.reduce((n, r) => n + r.uretim_sn, 0) / out.rows.reduce((n, r) => n + r.ses_sn, 0)).toFixed(3);
mkdirSync('artifacts', { recursive: true }); writeFileSync('artifacts/ses-ornek.wav', await tts.say('Merhaba, ben EMA. ' + LINES[0])); writeFileSync('artifacts/bench-ses.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1)); tts.stop(); asr.stop();
