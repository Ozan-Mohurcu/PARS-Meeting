// TinyASR sidecar yöneticisi: ilk istekte açılır, boşta kalınca kapanır ve belleği geri verir.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import os from 'node:os';
import path from 'node:path';
import { ROOT, enginePriority } from './config.js';
import { HttpError } from './db.js';

const EXE = path.join(ROOT, 'bin', 'pars-asr.exe');
const M = (f) => path.join(ROOT, 'models', f);
const IDLE_MS = 90_000;
export const RATE = 16000;

export class Asr {
  constructor({ threads = 2, idleMs = IDLE_MS } = {}) {
    Object.assign(this, { threads, idleMs, proc: null, ready: null, info: null, sessions: new Map(), seq: 0 });
  }

  available() {
    return [EXE, M('tr-az.tzf'), M('silero_vad.onnx')].every(existsSync);
  }

  start() {
    if (this.ready) return this.ready;
    clearTimeout(this.idle);
    this.ready = new Promise((ok, bad) => {
      if (!this.available()) return bad(new HttpError(503, 'Konuşma tanıma kurulu değil. README, "Sesi yazıya dökmek için" bölümündeki adımları izleyin.'));
      const para = existsSync(M('tinypar.tpar')) ? M('tinypar.tpar') : '-';
      const p = spawn(EXE, [M('tr-az.tzf'), M('silero_vad.onnx'), para, String(this.threads)], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      this.proc = p;
      try { os.setPriority(p.pid, enginePriority()); } catch {}
      let err = '';
      p.stderr.on('data', (d) => (err = (err + d).slice(-2000)));
      p.stdin.on('error', () => {});
      p.on('error', bad);
      p.on('exit', (code) => {
        const e = new Error(`ASR süreci kapandı (${code}) ${err}`.trim());
        for (const s of this.sessions.values()) s.fail(e);
        this.sessions.clear();
        if (this.proc === p) (this.proc = null), (this.ready = null);
        bad(e);
      });
      createInterface({ input: p.stdout }).on('line', (l) => {
        const m = JSON.parse(l);
        if (m.ev === 'ready') return (this.info = m), ok(m);
        this.sessions.get(m.id)?.on(m);
      });
    });
    this.ready.catch(() => (this.ready = null));
    return this.ready;
  }

  stop() {
    clearTimeout(this.idle);
    this.proc?.stdin.end('QUIT\n');
  }

  #touch() {
    clearTimeout(this.idle);
    if (!this.sessions.size) (this.idle = setTimeout(() => this.stop(), this.idleMs)).unref();
  }

  /** Bir tanıma oturumu. onEvent: commit | replace | partial | eou. */
  async open(mode, { beam = 4, context = '', onEvent = () => {} } = {}) {
    await this.start();
    clearTimeout(this.idle);
    const id = `s${++this.seq}`;
    let acks = 0, sent = 0, waiters = [], done, fail;
    const finished = new Promise((a, b) => ((done = a), (fail = b)));
    finished.catch(() => {});
    let error = null;
    const wake = () => (waiters.splice(0).forEach((w) => w()));
    const end = () => (this.sessions.delete(id), this.#touch(), wake());
    this.sessions.set(id, {
      on: (m) => {
        if (m.ev === 'ack') return acks++, wake();
        if (m.ev === 'done') return end(), done();
        if (m.ev === 'error') return (error = new Error(m.message)), end(), fail(error);
        onEvent(m);
      },
      fail: (e) => ((error = e), fail(e), wake()),
    });
    this.proc.stdin.write(`OPEN\t${id}\t${mode}\t${beam}\t${String(context).replace(/[\t\r\n]+/g, ' ').slice(0, 1000)}\n`);
    return {
      id,
      get backlog() { return sent - acks; },
      /** pcm: Buffer s16le */
      push: async (pcm, maxBacklog = 4) => {
        if (error) throw error;
        this.proc.stdin.write(`PUSH\t${id}\t${pcm.length}\n`);
        this.proc.stdin.write(pcm);
        sent++;
        while (sent - acks > maxBacklog && !error) await new Promise((r) => waiters.push(r));
        if (error) throw error;
      },
      finish: () => (this.proc?.stdin.write(`FIN\t${id}\n`), finished),
      drop: () => (this.proc?.stdin.write(`DROP\t${id}\n`), end()),
    };
  }

  /** Bütün kayıt için tam bağlamlı geçiş. Dönen: [{text,start,end,join}] */
  async transcribe(pcm, { context, onProgress, beam } = {}) {
    const words = [];
    const total = pcm.length / 2 / RATE;
    const s = await this.open('file', {
      context, beam,
      onEvent: (m) => m.ev === 'commit' && (words.push(...m.words), onProgress?.(Math.min(1, (m.at ?? 0) / total))),
    });
    const step = RATE * 2 * 10;
    for (let i = 0; i < pcm.length; i += step) await s.push(pcm.subarray(i, Math.min(pcm.length, i + step)), 1);
    await s.finish();
    onProgress?.(1);
    return words;
  }
}

/** Sözcükleri düz metne çevirir (join ve paragraf işaretlerine uyar). */
export function joinWords(ws) {
  let o = '';
  for (const w of ws) {
    if (/^\s+$/.test(w.text)) continue;
    o += (o && !w.join ? ' ' : '') + w.text.trim();
  }
  return o.trim();
}
