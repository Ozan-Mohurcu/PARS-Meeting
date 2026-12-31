// EMA'nın sesi: EMA Lightning (Canberk Aslan, Apache-2.0). Yerel, yalnızca CPU, ağ kapalı. Tek motor budur; kurulu değilse açık hata verir, başka sese geçmez.
// İlk istekte açılır, 3 dk boşta kalınca kapanır.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { HttpError } from './db.js';
import { ROOT } from './config.js';

export const EMA = JSON.parse(readFileSync(path.join(ROOT, 'server/ema-lightning.json'), 'utf8'));
export const MISSING = "EMA'nın sesi kurulu değil. Proje klasöründe şunu çalıştırın: npm run setup:ses";
const INFO = path.join(ROOT, EMA.packages, 'kurulum.json'); // hangi Python ile kurulduğunu setup-ses.js yazar

/** Türkçe okunuş kuralına uymayan adlar. Sayı, saat, tarih, birim ve öteki markaları normalizer-tr okur. */
const NAMES = { meet: 'mit', teams: 'tims', meeting: 'miting' };
export const spoken = (text) => String(text).replace(/(?<!\p{L})(meeting|meet|teams)(?:['’](?=\p{L})|(?!\p{L}))/giu, (m, w) => NAMES[w.toLowerCase()]);

export class Tts {
  constructor({ idleMs = 180_000 } = {}) { this.idleMs = idleMs; this.queue = []; this.voice = null; }
  available() { return existsSync(INFO) && Object.keys(EMA.files).every((f) => existsSync(path.join(ROOT, EMA.dir, f))); }
  #start() {
    if (this.ready) return this.ready;
    if (!this.available()) return Promise.reject(new HttpError(503, MISSING));
    this.ready = new Promise((ok, bad) => {
      const { python, isolated } = JSON.parse(readFileSync(INFO, 'utf8'));
      const p = spawn(python, ['-E', ...(isolated ? ['-s'] : []), '-X', 'utf8', path.join(ROOT, 'server/ema_lightning.py')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
      const queue = (this.queue = []); this.proc = p;
      p.stdin.on('error', () => {});
      p.on('error', () => bad(new HttpError(503, MISSING)));
      p.on('exit', () => {
        queue.splice(0).forEach((q) => q.bad(new Error('Ses motoru kapandı')));
        if (this.proc === p) this.proc = this.ready = null;
        bad(new HttpError(503, 'Ses motoru başlatılamadı'));
      });
      let up = false;
      createInterface({ input: p.stdout }).on('line', (l) => {
        if (l.startsWith('READY ')) return (this.voice = l.slice(6)), (up = true), ok();
        if (!up) return bad(new HttpError(503, `Ses motoru başlatılamadı: ${l.replace(/^ERR /, '')}`));
        const q = queue.shift();
        if (l.startsWith('OK ')) q?.ok(Buffer.from(l.slice(3), 'base64'));
        else q?.bad(new Error(l.replace(/^ERR /, '')));
      });
    });
    const mine = this.ready; mine.catch(() => { if (this.ready === mine) this.ready = null; });
    return mine;
  }
  /** Motoru önceden açar; hatası, ses istendiğinde söylenir. */
  warm() { if (this.available()) this.#start().then(() => this.#rest(), () => {}); }
  #rest() { clearTimeout(this.idle); if (!this.queue.length) (this.idle = setTimeout(() => this.stop(), this.idleMs)).unref(); }
  /** WAV döner. rate: hız çarpanı (0,25–4); hz: 48000, 24000, 16000 ya da 8000. */
  async say(text, rate = 1, hz = 48000) {
    await this.#start();
    clearTimeout(this.idle);
    try {
      return await new Promise((ok, bad) => {
        this.queue.push({ ok, bad });
        this.proc.stdin.write(`${rate} ${hz} ${Buffer.from(spoken(text).slice(0, 2000)).toString('base64')}\n`);
      });
    } finally { this.#rest(); }
  }
  /** Bekleyen istek varsa önce o biter; sonraki istek yeni süreç açar. */
  stop() { clearTimeout(this.idle); const p = this.proc; this.proc = this.ready = null; p?.stdin.end(); }
}
