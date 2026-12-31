// Ses yakalama ve işleme. Her giriş noktası onay kapısından geçer; onay düşerse yakalama anında durur.
import { appendFileSync, writeFileSync, existsSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { HttpError } from './db.js';
import { wavEncode, wavDecode } from './wav.js';
import { joinWords, RATE } from './asr.js';
import { stripEcho } from './echo.js';
import { diarize as diarizeLocal, diarAvailable, toSegments, nameSpeakers } from './diarize.js';

/** EMA konuşurken bas-konuş kapanır. EMA'nın metni bilinmiyorsa mikrofon kaydı da susturulur (bkz. Capture.played). */
export class EchoGate {
  constructor(tailMs = 350) { this.until = 0; this.tail = tailMs; }
  speaking(ms) { this.until = Date.now() + Math.min(ms, 120_000) + this.tail; }
  stopped() { this.until = Math.min(this.until, Date.now() + this.tail); }
  get closed() { return Date.now() < this.until; }
}

export class Capture {
  /** diarize yalnızca testte değiştirilir. */
  constructor({ store, asr, gate, emit, diarize = diarAvailable() ? diarizeLocal : null }) { Object.assign(this, { store, asr, gate, emit, diarize, live: null, jobs: new Map(), drafts: new Map() }); }

  /** Çökme sonrası kalan geçici ham ses dosyalarını siler. */
  cleanup() { for (const f of readdirSync(this.store.audioDir)) if (/^live-\d+\.pcm$/.test(f)) rmSync(path.join(this.store.audioDir, f)); }

  context(mid) {
    const m = this.store.meeting(mid);
    return [m.title, ...this.store.consent(mid).participants.map((p) => p.name), m.agenda].join(', ');
  }

  /** Konuşmacı ayrımı sürerken okunabilen geçici metin. Yalnızca bellektedir; onay düşerse verilmez. */
  draft(mid) { return this.drafts.has(mid) && this.store.consent(mid).ok ? this.drafts.get(mid) : null; }

  /** echoFree: ses, EMA'nın çalmadığı bir tarayıcı sekmesinden gelir; EMA konuşurken susturulmaz. */
  async start(mid, { echoFree = false } = {}) {
    this.store.requireConsent(mid);
    if (this.live) throw new HttpError(409, 'Başka bir yakalama sürüyor');
    const tmp = path.join(this.store.audioDir, `live-${mid}.pcm`);
    writeFileSync(tmp, '');
    const L = (this.live = { mid, tmp, echoFree, samples: 0, gated: 0, words: [], plays: [], captions: [], since: Date.now() });
    try {
      L.session = await this.asr.open('live', {
        context: this.context(mid),
        onEvent: (e) => {
          if (e.ev === 'commit') L.words.push(...e.words);
          if (e.ev === 'commit' || e.ev === 'partial')
            this.emit('live', { meeting_id: mid, committed: toSegments(stripEcho(L.words.slice(-400), L.plays).words, []).slice(-12), partial: this.gate.closed && !L.echoFree ? '' : joinWords([...(e.open ?? []), ...(e.tail ?? [])]) });
        },
      });
    } catch (e) { this.live = null; rmSync(tmp, { force: true }); throw e; }
    this.store.run("UPDATE meetings SET status='live' WHERE id=?", mid);
    this.store.audit(mid, 'capture_started', echoFree ? 'sekme sesi' : 'mikrofon');
    this.emit('capture', { meeting_id: mid, state: 'live' });
    return L;
  }

  /**
   * EMA'nın çalmaya başladığı metin (ms) ya da bittiği (null). Metin bilindiğinde mikrofon susturulmaz, insan sesi korunur;
   * EMA'nın sözleri transkriptten süzülür. Pay: başta 0,2 sn, sonda çıkış gecikmesi için 0,6 sn.
   */
  played(text, ms) {
    const L = this.live;
    if (!L || L.echoFree) return;
    const now = L.samples / RATE, last = L.plays.at(-1);
    if (last && last.t1 > now) last.t1 = now + 0.6;
    if (ms == null) return;
    L.known = !!String(text ?? '').trim();
    if (L.known) L.plays.push({ text: String(text).slice(0, 2000), t0: Math.max(0, now - 0.2), t1: now + Math.min(ms, 120_000) / 1000 + 0.6 });
  }

  /** Buffer s16le 16 kHz mono. EMA'nın metni bilinmiyorsa mikrofonda onun yerine sessizlik yazılır; zaman çizgisi kaymaz. */
  push(pcm) {
    const L = this.live;
    if (!L) return;
    if (this.gate.closed && !L.echoFree && !L.known) (pcm = Buffer.alloc(pcm.length)), (L.gated += pcm.length / 2);
    appendFileSync(L.tmp, pcm);
    L.samples += pcm.length / 2;
    L.session.push(pcm, 200).catch(() => {});
  }

  /** Onay geri çekilir veya onaysız biri eklenirse yakalama durur; o ana kadarki ses işlenmeden silinir. */
  recheck(mid) {
    if (this.live?.mid === mid && !this.store.consent(mid).ok) return this.abort('consent_withdrawn');
  }
  abort(reason) {
    const L = this.live;
    if (!L) return;
    this.live = null;
    L.session.drop();
    rmSync(L.tmp, { force: true });
    this.store.run("UPDATE meetings SET status='planned' WHERE id=? AND status='live'", L.mid);
    this.store.audit(L.mid, 'capture_aborted', reason);
    this.emit('capture', { meeting_id: L.mid, state: 'aborted', reason });
  }

  async stop() {
    const L = this.live;
    if (!L) throw new HttpError(409, 'Süren yakalama yok');
    this.live = null;
    L.session.drop();
    this.store.audit(L.mid, 'capture_stopped', `${Math.round(L.samples / RATE)} sn, ${Math.round(L.gated / RATE)} sn EMA kapısı, ${L.plays.length} EMA yanıtı süzülecek`);
    const pcm = readFileSync(L.tmp);
    rmSync(L.tmp, { force: true });
    this.emit('capture', { meeting_id: L.mid, state: 'processing' });
    return this.process(L.mid, pcm, { captions: L.captions, plays: L.plays, source: 'live' });
  }

  async process(mid, pcm, { captions = [], plays = [], speakers = null, source = 'file' } = {}) {
    this.store.requireConsent(mid);
    if (this.jobs.has(mid)) throw new HttpError(409, 'Bu toplantı zaten işleniyor');
    if (pcm.length < RATE) throw new HttpError(400, 'Ses çok kısa');
    const step = (stage, p) => { this.jobs.set(mid, { stage, p }); this.emit('job', { meeting_id: mid, stage, p }); };
    const t = performance.now();
    const m = this.store.meeting(mid);
    try {
      step('asr', 0);
      const { words, dropped, muted } = stripEcho(await this.asr.transcribe(pcm, { context: this.context(mid), onProgress: (p) => step('asr', p) }), plays);
      // Yalnız EMA'nın duyulduğu aralık saklanan sese ve konuşmacı ayrımına girmez.
      for (const x of muted) pcm.fill(0, Math.floor(x.t0 * RATE) * 2, Math.min(pcm.length, Math.floor(x.t1 * RATE) * 2));
      const tAsr = performance.now();
      this.drafts.set(mid, toSegments(words, []).map(({ t0, t1, text }) => ({ t0, t1, text })));
      step('diarize', 0);
      let turns = [], note = null;
      if (this.diarize) turns = await this.diarize(pcm, { speakers }).catch((e) => ((note = e.message), []));
      else note = 'Konuşmacı ayırma modeli yok';
      const names = nameSpeakers(turns, captions);
      const tDiar = performance.now();
      if (!this.store.consent(mid).ok) throw new HttpError(403, 'İşlem sırasında onay geri çekildi; sonuç kaydedilmedi');
      const people = new Map(this.store.consent(mid).participants.map((p) => [p.name, p.person_id]));
      const order = new Map();
      const segs = toSegments(words, turns);
      this.store.tx(() => {
        for (const s of this.store.all('SELECT id FROM segments WHERE meeting_id=?', mid)) this.store.remove('segments', s.id);
        this.store.run('DELETE FROM speakers WHERE meeting_id=?', mid);
        for (const s of segs) {
          if (!order.has(s.spk)) {
            const nm = s.spk == null ? null : names.get(s.spk);
            const pid = nm ? people.get(nm.name) ?? null : null;
            order.set(s.spk, this.store.speaker(mid, `Konuşmacı ${order.size + 1}`, pid, pid ? 'caption' : 'auto'));
          }
          this.store.addSegment(mid, { ...s, speaker_id: order.get(s.spk), source: 'asr' });
        }
        this.store.run("UPDATE meetings SET status='done' WHERE id=?", mid);
      });
      if (m.keep_audio) {
        const f = `m${mid}.wav`;
        writeFileSync(path.join(this.store.audioDir, f), wavEncode(pcm));
        this.store.run('UPDATE meetings SET audio_file=? WHERE id=?', f, mid);
      }
      const found = this.store.analyze(mid);
      const sec = pcm.length / 2 / RATE;
      const stats = { audioSec: +sec.toFixed(1), asrMs: Math.round(tAsr - t), diarMs: Math.round(tDiar - tAsr), speakers: order.size, segments: segs.length, emaWords: dropped, note, ...found };
      this.store.audit(mid, 'processed', JSON.stringify(stats));
      this.drafts.delete(mid);
      this.emit('job', { meeting_id: mid, stage: 'done', stats });
      return stats;
    } catch (e) {
      this.drafts.delete(mid);
      this.emit('job', { meeting_id: mid, stage: 'error', message: e.message });
      throw e;
    } finally { this.jobs.delete(mid); this.drafts.delete(mid); }
  }

  /** Bas-konuş: hiçbir yere kaydedilmez, yalnızca metin döner. */
  async ptt(pcm) {
    if (this.gate.closed) throw new HttpError(409, 'EMA konuşurken mikrofon dinlenmez');
    if (pcm.length < RATE * 0.5) throw new HttpError(400, 'Ses çok kısa');
    const t = performance.now();
    const text = joinWords(await this.asr.transcribe(pcm, { context: this.store.all('SELECT name FROM people LIMIT 40').map((p) => p.name).join(', ') }));
    return { text, ms: Math.round(performance.now() - t) };
  }

  audio(mid) {
    const f = this.store.audioPath(this.store.meeting(mid));
    if (!f || !existsSync(f)) throw new HttpError(404, 'Bu toplantının sesi saklanmıyor');
    return f;
  }
  readWav(buf) { return wavDecode(buf); }
}
