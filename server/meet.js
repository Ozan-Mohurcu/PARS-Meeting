// Google Meet botu: ayrı tarayıcı profilinde, adıyla kendini bot olarak tanıtan normal bir katılım isteği.
// Gizlenme yok, giriş/kabul atlatma yok. Mikrofon ve kamera izni tarayıcı düzeyinde hiç verilmez.
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { HttpError } from './db.js';
import { parseLink } from '../web/platforms.js';

export const BOT_NAME = 'PARS Not Botu (kayıt asistanı)';
const isMeetUrl = (u) => parseLink(u)?.platform === 'meet';

const R = {
  join: /^(ask to join|join now|katılma isteği gönder|katılmak için sor|katılmak için istek gönder|şimdi katıl|katıl)$/i,
  waiting: /(asking to be let in|asking to join|you'll join .* when|katılma isteği(niz)? gönderil|içeri alınmayı bekl|birisi sizi içeri al|toplantı sahibi.*(kabul|izin))/i,
  denied: /(denied your request|you can't join|katılma isteğiniz reddedildi|isteğiniz reddedildi|bu görüşmeye katılamazsınız|toplantıya katılamazsınız)/i,
  ended: /(you left the meeting|been removed from|call has ended|toplantıdan ayrıldınız|toplantıdan çıkarıldınız|görüşme sona erdi)/i,
  login: /accounts\.google\.com/,
  leave: /(leave call|görüşmeden ayrıl|aramadan ayrıl)/i,
  captionsOn: /(turn on captions|altyazıları aç)/i,
  captionsRegion: /(captions|altyazılar)/i,
};

export class MeetBot {
  /** testUrl yalnızca otomatik testte kullanılır; uygulama bunu hiçbir uçtan kabul etmez. */
  constructor({ store, emit, profileDir, headless = false, testUrl = null, testArgs = [] }) {
    Object.assign(this, { store, emit, profileDir, headless, testUrl, testArgs, state: { phase: 'idle' }, ctx: null, rows: [] });
  }
  set(phase, x = {}) { this.state = { phase, meeting_id: this.mid ?? null, ...x }; this.emit('meet', this.state); }

  /** Denenmemiş, Google koşullarına uygunluğu incelenmemiş yol: açıkça istenmedikçe kapalıdır. Zoom ve Teams için bot yoktur. */
  get enabled() { return !!this.testUrl || process.env.PARS_MEET_BOT === '1'; }

  async join(mid) {
    const m = this.store.meeting(mid);
    if (!isMeetUrl(m.meet_url)) throw new HttpError(400, 'Geçerli bir Google Meet bağlantısı ekleyin (https://meet.google.com/abc-defg-hij)');
    this.store.requireConsent(mid);
    if (!this.enabled) throw new HttpError(403, 'Meet botu kapalı. Toplantı sekmesinin sesini alma yolunu kullanın.');
    if (this.ctx || this.closing || this.mid) throw new HttpError(409, 'Bot zaten bir toplantıda');
    this.mid = mid; this.rows = []; this.t0 = null; this.stopping = false;
    this.set('starting');
    this.store.audit(mid, 'bot_join_requested');
    this.run = this.#run(this.testUrl ?? m.meet_url).catch(async (e) => { if (!this.stopping) this.set('error', { message: e.message.split('\n')[0].replace(/https?:\/\/\S+/g, '(adres)') }); await this.#close(); });
    return this.state;
  }

  async #run(url) {
    const { chromium } = await import('playwright-core');
    mkdirSync(this.profileDir, { recursive: true });
    const channel = existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe') ? 'chrome' : 'msedge';
    // permissions: [] → mikrofon, kamera ve bildirim istekleri reddedilir.
    this.ctx = await chromium.launchPersistentContext(this.profileDir, { channel, headless: this.headless, permissions: [], locale: 'tr-TR', viewport: { width: 1180, height: 760 }, args: ['--mute-audio', '--deny-permission-prompts', ...this.testArgs] });
    this.ctx.on('close', () => { if (!this.stopping && this.ctx) { this.ctx = null; this.set('left', { message: 'Bot penceresi kapatıldı' }); this.finish(); } });
    const p = (this.page = this.ctx.pages()[0] ?? (await this.ctx.newPage()));
    await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    if (R.login.test(p.url())) throw new Error('Google girişi istendi. Giriş bilgisi girilmez; toplantı sahibi misafir katılımına izin vermeli.');
    await this.#mute(p);
    const name = p.locator('input[type="text"]:visible').first();
    await name.waitFor({ timeout: 15_000 }).catch(() => {});
    if (await name.count() && await name.isVisible().catch(() => false)) await name.fill(BOT_NAME);
    else throw new Error('Misafir adı alanı bulunamadı. Bot adı görünmeden katılım isteği gönderilmez.');
    const btn = p.getByRole('button', { name: R.join }).first();
    await btn.waitFor({ timeout: 20_000 });
    await this.#mute(p);
    await btn.click();
    this.set('waiting', { message: 'Toplantı sahibinin kabulü bekleniyor' });
    await this.#untilAdmitted(p);
    this.t0 = Date.now();
    this.store.run("UPDATE meetings SET status='live' WHERE id=?", this.mid);
    this.store.audit(this.mid, 'bot_admitted');
    this.set('joined', { captions: false });
    await this.#captions(p);
  }

  /** İzin zaten yok; yine de açık görünen düğme varsa kapatılır. */
  async #mute(p) {
    for (const rx of [/^(turn off microphone|mikrofonu kapat)/i, /^(turn off camera|kamerayı kapat)/i]) {
      const b = p.getByRole('button', { name: rx }).first();
      if (await b.isVisible().catch(() => false)) await b.click().catch(() => {});
    }
  }
  async #body(p) { return p.locator('body').innerText({ timeout: 4000 }).catch(() => ''); }
  async #untilAdmitted(p, limit = 10 * 60_000) {
    const end = Date.now() + limit;
    while (Date.now() < end) {
      if (this.stopping) throw new Error('durduruldu');
      if (await p.getByRole('button', { name: R.leave }).first().isVisible().catch(() => false) && !R.waiting.test(await this.#body(p))) return;
      const t = await this.#body(p);
      if (R.denied.test(t)) { this.store.audit(this.mid, 'bot_denied'); throw new Error('Katılım isteği reddedildi. Yeniden denenmeyecek.'); }
      await p.waitForTimeout(700);
    }
    throw new Error('10 dakika içinde kabul edilmedi');
  }

  async #captions(p) {
    const on = p.getByRole('button', { name: R.captionsOn }).first();
    if (await on.isVisible({ timeout: 5000 }).catch(() => false)) await on.click();
    await p.exposeFunction('__parsCaption', (rows) => this.ingest(rows));
    await p.evaluate(({ rx }) => {
      const re = new RegExp(rx, 'i');
      const read = () => {
        const g = [...document.querySelectorAll('[role="region"][aria-label]')].find((e) => re.test(e.getAttribute('aria-label')));
        if (!g) return;
        const rows = [...g.children].map((r) => { const l = r.innerText.split('\n').map((x) => x.trim()).filter(Boolean); return l.length >= 2 ? { name: l[0], text: l.slice(1).join(' ') } : null; }).filter(Boolean);
        if (rows.length) window.__parsCaption(rows);
      };
      setInterval(read, 500);
    }, { rx: R.captionsRegion.source });
    this.set('joined', { captions: true });
    while (!this.stopping && this.ctx) {
      if (R.ended.test(await this.#body(p))) { this.set('left', { message: 'Toplantı bitti' }); return this.leave('ended'); }
      await p.waitForTimeout(1500).catch(() => {});
    }
  }

  /** Ekrandaki altyazı satırları. Onay listesinde olmayan biri konuşursa hiçbir şey kaydedilmez ve bot durur. */
  ingest(rows) {
    if (this.stopping || !this.mid) return;
    const c = this.store.consent(this.mid), ok = new Set(c.participants.filter((x) => x.consent === 'granted').map((x) => x.name));
    const alien = rows.filter((r) => !ok.has(r.name)).map((r) => r.name);
    if (!c.ok || alien.length) {
      this.store.audit(this.mid, 'bot_stopped_consent', `${new Set(alien).size} onaysız konuşmacı`);
      this.set('stopped', { message: `Onayı olmayan konuşmacı: ${[...new Set(alien)].join(', ') || c.missing.join(', ')}. Altyazı kaydı durdu.`, unknown: [...new Set(alien)] });
      return this.leave('consent');
    }
    const now = (Date.now() - this.t0) / 1000;
    for (const r of rows) {
      const last = this.rows.findLast((x) => x.name === r.name);
      const grows = last && (r.text === last.text || r.text.startsWith(last.text.slice(0, Math.max(8, last.text.length * 0.6 | 0))) || last.text.endsWith(r.text));
      if (grows) { if (r.text.length >= last.text.length) { if (r.text !== last.text) last.t1 = now; last.text = r.text; } }
      else this.rows.push({ name: r.name, text: r.text, t0: now, t1: now });
    }
    this.emit('live', { meeting_id: this.mid, committed: this.rows.slice(-12), partial: '' });
  }

  finish() {
    const mid = this.mid;
    if (!mid) return null;
    this.mid = null;
    if (!this.rows.length || !this.store.consent(mid).ok) { this.store.run("UPDATE meetings SET status='planned' WHERE id=? AND status='live'", mid); this.rows = []; return null; }
    this.store.tx(() => {
      for (const r of this.rows) { const pid = this.store.person(r.name); this.store.addSegment(mid, { speaker_id: this.store.speaker(mid, r.name, pid, 'caption'), t0: r.t0, t1: r.t1, text: r.text, source: 'caption' }); }
      this.store.run("UPDATE meetings SET status='done' WHERE id=?", mid);
    });
    this.rows = [];
    const f = this.store.analyze(mid);
    this.emit('job', { meeting_id: mid, stage: 'done', stats: f });
    return f;
  }
  /** Eşzamanlı kapanış istekleri aynı işi bekler; veritabanı bundan önce kapatılmaz. */
  #close() {
    this.stopping = true;
    return (this.closing ??= (async () => { const c = this.ctx; this.ctx = null; await c?.close().catch(() => {}); this.finish(); })().finally(() => (this.closing = null)));
  }
  async leave(reason = 'user') {
    if (this.closing) { await this.closing; return this.state; }
    if (!this.ctx) return this.state;
    const keep = ['stopped', 'left'].includes(this.state.phase), p = this.page;
    this.stopping = true;
    await p?.getByRole('button', { name: R.leave }).first().click({ timeout: 1500 }).catch(() => {});
    const mid = this.mid;
    if (mid) this.store.audit(mid, 'bot_left', reason);
    await this.#close();
    if (!keep) this.set('left', { meeting_id: mid });
    return this.state;
  }
}
