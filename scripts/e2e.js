// Gerçek Chrome + gerçek ASR/TTS ile uçtan uca denetim. Mikrofon, EMA Lightning ile üretilen WAV dosyasıdır; gerçek toplantıya bağlanılmaz.
import { existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { boot } from '../test/helpers.js';
import { seedDemo } from '../server/demo.js';
import { Tts } from '../server/tts.js';
import { wavDecode, wavEncode } from '../server/wav.js';

process.env.PARS_PRIORITY ??= 'normal'; // sonuç makinedeki başka işlere bağlı kalmasın
const part = process.argv[2] ?? 'all', out = {}, fails = [];
const ok = (n, c, x = '') => { console.log(`${c ? 'GEÇTİ' : 'KALDI'}  ${n} ${x}`); if (!c) fails.push(n); };
mkdirSync('artifacts/shots', { recursive: true }); mkdirSync('.tmp', { recursive: true });
const voice0 = new Tts(), sil = (s) => Buffer.alloc(Math.round(32000 * s));
const speak = async (l, tts = voice0) => Buffer.concat([sil(0.6), ...(await Promise.all(l.map(async (x) => [wavDecode(await tts.say(x, 1, 16000)), sil(1.5)]))).flat()]);
const MEET = ['İlk konumuz bayi portalı.', 'Bayi portalını şubat ayında açmaya karar verdik.', 'Eğitim videolarını cuma gününe kadar hazırlayacağım.'];
const files = { meet: path.resolve('.tmp/e2e-meet.wav'), ptt: path.resolve('.tmp/e2e-ptt.wav') };
writeFileSync(files.meet, wavEncode(await speak(MEET))); writeFileSync(files.ptt, wavEncode(await speak(['Veri saklama konusunda ne karar aldık?']))); voice0.stop();
const t = await boot(); seedDemo(t.app.store);
const launch = async (wav, ctx = {}, args = []) => { const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`, '--autoplay-policy=no-user-gesture-required', ...args] }); const c = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: 'tr-TR', acceptDownloads: true, ...ctx }), p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text())); p.errs = errs; await p.addInitScript(() => sessionStorage.setItem('pars.intro', '1')); return { b, p }; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const parts = {
  async meeting() {
    const { b, p } = await launch(files.meet);
    await p.goto(t.base); await p.click('#new'); await p.fill('dialog [name=title]', 'Bayi görüşmesi'); await p.fill('dialog [name=participants]', 'Elif Şahin'); await p.check('dialog [name=keep_audio]'); await p.click('dialog .primary');
    await p.waitForSelector('h1:text("Bayi görüşmesi")');
    ok('onaysız kayıt düğmeleri kapalı', await p.getByRole('button', { name: 'Mikrofonla kaydet' }).isDisabled());
    await p.getByLabel('Elif Şahin', { exact: true }).check(); await p.waitForSelector('.gate.ok');
    const len = (statSync(files.meet).size - 44) / 32000; let t0 = Date.now();
    await p.getByRole('button', { name: 'Mikrofonla kaydet' }).click(); await p.waitForSelector('#livebar:not([hidden])');
    await p.waitForFunction(() => /portal/i.test(document.querySelector('#livebar bdi')?.textContent ?? ''), null, { timeout: 20000 });
    out.liveTextAfterStartMs = Date.now() - t0; await p.screenshot({ path: 'artifacts/shots/canli.png' });
    await wait(Math.max(0, len * 1000 + 800 - (Date.now() - t0))); t0 = Date.now();
    await p.getByRole('button', { name: 'Bitir ve işle' }).click(); await p.waitForSelector('.seg', { timeout: 60000 }); out.firstTextMs = Date.now() - t0; await p.waitForSelector('.seg .who', { timeout: 60000 }); out.finalizeMs = Date.now() - t0; out.meetSec = +len.toFixed(1); await p.waitForSelector('.wavebox .bars');
    const tab = (n) => p.getByRole('tab', { name: n }).click(); await tab('Özet'); let txt = await p.locator('main').innerText(); await tab('Görevler'); txt += await p.locator('main').innerText(); await tab('Konuşmalar'); out.transcript = await p.locator('.seg p').allInnerTexts();
    { const m = t.app.store.get('SELECT * FROM meetings ORDER BY id DESC LIMIT 1'); out.audit = t.app.store.all('SELECT event, detail FROM audit WHERE meeting_id=?', m.id).slice(-2); writeFileSync('.tmp/captured.wav', readFileSync(t.app.store.audioPath(m))); }
    ok('canlı ses → karar', /portal\S* şubat ayında açmaya karar verdik/i.test(txt)); ok('canlı ses → iş ve vade', /Eğitim videolarını cuma gününe kadar hazırlayacağım/i.test(txt) && !/Vade belirsiz/.test(txt));
    ok('tek konuşmacı, isim uydurulmadı', (await p.locator('.seg .who').allInnerTexts()).every((x) => x === 'Konuşmacı 1'));
    await p.locator('.seg .who').first().click(); await p.fill('dialog [name=name]', 'Elif Şahin'); await p.click('dialog .primary'); await p.waitForSelector('.who:text("Elif Şahin")'); await tab('Görevler');
    ok('elle düzeltme sorumluya yansıdı', /Elif Şahin\s+\d/.test(await p.locator('.item.check .meta').first().innerText()));
    await tab('Konuşmalar'); ok('saklanan ses çalınıyor', await p.evaluate(async () => { document.querySelectorAll('.seg .src')[1].click(); await new Promise((r) => setTimeout(r, 700)); const a = document.querySelector('audio'); return a.currentTime > 0.5 && !a.error; }));
    await p.screenshot({ path: 'artifacts/shots/toplanti.png' });
    // Dosya yükleme yolu: tarayıcıda çözme + sunucuda işleme
    p.on('dialog', (d) => d.accept()); t0 = Date.now(); await p.locator('input[accept="audio/*,video/*"]').setInputFiles(files.meet); await p.waitForFunction(() => /yazıya döküldü/.test(document.querySelector('#toast').textContent), null, { timeout: 60000 }); out.uploadMs = Date.now() - t0;
    for (const x of ['PDF', 'Word', 'TXT']) { const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('link', { name: x }).or(p.locator(`a:has(button:text-is("${x}"))`)).first().click()]); const f = `artifacts/ornek.${{ PDF: 'pdf', Word: 'docx', TXT: 'txt' }[x]}`; await d.saveAs(f); ok(`${x} indirildi`, statSync(f).size > 300, d.suggestedFilename()); }
    const gone = t.app.store.all('SELECT * FROM meetings WHERE audio_file IS NOT NULL').map((m) => t.app.store.audioPath(m));
    await p.getByRole('button', { name: 'Sil', exact: true }).click(); await p.click('dialog .danger'); await p.waitForFunction(() => location.hash === '#/');
    ok('kayıt ve ses dosyası silindi', !t.app.store.get("SELECT 1 FROM meetings WHERE title='Bayi görüşmesi'") && !t.app.store.get("SELECT 1 FROM fts WHERE fts MATCH 'videolarini'") && gone.length > 0 && gone.every((f) => !existsSync(f)));
    // Adres, panel yeniden çizilmeden değişir; kısa süre beklenir ama kaybolması şarttır.
    ok('ekrandan da kalktı', await p.waitForFunction(() => !/Bayi görüşmesi/.test(document.querySelector('#app').innerText), null, { timeout: 3000 }).then(() => true, () => false));
    ok('sayfa hatası yok (toplantı)', !p.errs.length, p.errs.join(' | ')); await b.close();
  },
  async ema() {
    const { b, p } = await launch(files.ptt);
    await p.goto(`${t.base}/#/ema`); await p.waitForFunction(() => window.__orb?.frames > 5);
    const btn = p.getByRole('button', { name: 'Basılı tut ve konuş' }), bb = await btn.boundingBox(), len = (statSync(files.ptt).size - 44) / 32000;
    await p.mouse.move(bb.x + 40, bb.y + 20); await p.mouse.down(); await p.waitForSelector('.state:text("Dinliyor")'); await wait(700); await p.screenshot({ path: 'artifacts/shots/ema-dinliyor.png' }); await wait(len * 1000 - 300); const t0 = Date.now(); await p.mouse.up();
    await p.waitForSelector('.ans .srcs'); out.pttAnswerMs = Date.now() - t0; await p.waitForSelector('.state:text("Konuşuyor")'); out.pttSpeakMs = Date.now() - t0;
    ok('EMA konuşurken sunucu kapısı kapalı', t.app.gate.closed); await wait(900); await p.screenshot({ path: 'artifacts/shots/ema-konusuyor.png' });
    out.pttText = await p.locator('.out .q').innerText(); ok('bas-konuş sorusu tanındı', /saklama konusunda ne karar/i.test(out.pttText), out.pttText); ok('kaynaklı yanıt', /iki yıl/.test(await p.locator('.ans').innerText()));
    await p.waitForSelector('.state:text("Hazır")', { timeout: 20000 }); ok('toplantıya ses kapalı başlar', !(await p.locator('details input[type=checkbox]').isChecked()));
    const f0 = await p.evaluate(() => window.__orb.frames); await wait(3000); out.orbFps = +(((await p.evaluate(() => window.__orb.frames)) - f0) / 3).toFixed(1); ok('kare hızı ≤ 31', out.orbFps <= 31 && out.orbFps > 5, out.orbFps);
    await p.evaluate(() => { const s = document.querySelector('.stage'); s.style.display = 'none'; }); await wait(400); const g0 = await p.evaluate(() => window.__orb.frames); await wait(1000); ok('görünmezken durur', (await p.evaluate(() => window.__orb.frames)) === g0);
    await p.locator('.studio .srcs button').first().click(); await p.waitForSelector('.seg.hit'); ok('kaynak, konuşma satırını açar', /iki yıl/.test(await p.locator('.seg.hit').innerText()));
    ok('sayfa hatası yok (EMA)', !p.errs.length, p.errs.join(' | ')); await b.close();
  },
  async flow() {
    const mid = t.app.store.get("SELECT MAX(id) id FROM meetings WHERE title='Ürün haftalık' AND status='done'").id, { b, p } = await launch(files.ptt);
    await p.goto(`${t.base}/#/akis/${mid}`); await p.waitForSelector('.node'); const n0 = await p.locator('.world .edge').count();
    await p.screenshot({ path: 'artifacts/shots/akis.png' });
    const dep = p.locator('.world .edge.depends'); ok('bağımlılık çizildi', await dep.count() === 1);
    const xy = await dep.evaluate((e) => { const q = e.getPointAtLength(e.getTotalLength() / 2), m = e.getScreenCTM(); return [q.x * m.a + m.e, q.y * m.d + m.f]; }); await p.mouse.click(...xy); await p.waitForSelector('.inspect:not([hidden])');
    ok('bağ kanıtını gösterir', /tamamlanmadan rapor servisini/.test(await p.locator('.inspect').innerText())); await p.screenshot({ path: 'artifacts/shots/akis-bag.png' });
    await p.locator('.inspect .ok').click(); await p.waitForSelector('.world .edge.depends.confirmed'); ok('bağ onaylandı', true); await p.locator('.inspect .quiet').first().click();
    const node = p.locator('.node.task').nth(3), c = await node.boundingBox(); await p.mouse.move(c.x + 90, c.y + 20); await p.mouse.down(); await p.mouse.move(c.x + 90, c.y + 60, { steps: 5 }); await p.mouse.up(); await wait(200); ok('düğüm konumu saklandı', t.app.store.get('SELECT COUNT(*) n FROM node_pos').n === 1);
    const s = p.locator('.node.task').nth(2), d = p.locator('.node.task').nth(4); await s.hover(); const a = await s.locator('.port').boundingBox(), e = await d.boundingBox(); await p.mouse.move(a.x + 5, a.y + 5); await p.mouse.down(); await p.mouse.move(e.x + 40, e.y + 30, { steps: 6 }); await p.mouse.up(); await p.waitForFunction((n) => document.querySelectorAll('.world .edge').length === n + 1, n0 + 0); ok('elle bağ eklendi', t.app.store.get("SELECT origin o FROM links ORDER BY id DESC LIMIT 1").o === 'manual');
    const k = await p.locator('.world').getAttribute('style'); await p.mouse.move(700, 500); await p.mouse.wheel(0, -300); await wait(150); ok('yakınlaştırma', (await p.locator('.world').getAttribute('style')) !== k); await p.fill('.flowbar input', 'arşiv'); ok('filtre', (await p.locator('.node.off').count()) > 5);
    ok('sayfa hatası yok (akış)', !p.errs.length, p.errs.join(' | ')); await b.close();
  },
  // Açılış videosu bileşeni. Gerçek pars klibi yerine Chrome'un kendisinin ürettiği, üstünde TEST yazan yapay klip kullanılır; web/media altına konmaz.
  async intro() {
    const b = await chromium.launch({ channel: 'chrome', headless: true }), dir = path.dirname(files.meet), opened = [];
    const maker = await b.newPage(); await maker.goto(t.base);
    const clip = async (type, sec) => Buffer.from(await maker.evaluate(async ([type, sec]) => {
      const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const g = c.getContext('2d'), r = new MediaRecorder(c.captureStream(30), { mimeType: type, videoBitsPerSecond: 2e6 }), parts = [], t0 = performance.now();
      r.ondataavailable = (e) => parts.push(e.data); r.start();
      await new Promise((ok) => { const id = setInterval(() => { const s = (performance.now() - t0) / 1000; g.fillStyle = '#26415c'; g.fillRect(0, 0, 1280, 720); g.fillStyle = '#e0a040'; g.fillRect(100 + 380 * s, 300, 160, 90); g.font = '60px sans-serif'; g.fillText('TEST', 540, 160); if (s > sec) { clearInterval(id); r.onstop = ok; r.stop(); } }, 33); });
      const a = new Uint8Array(await new Blob(parts).arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768)); return btoa(s);
    }, [type, sec]), 'base64');
    const save = (n, d) => { const f = path.join(dir, n); writeFileSync(f, d); return f; };
    const mp4 = save('e2e-intro.mp4', await clip('video/mp4;codecs=avc1.42E01F', 2)), webm = save('e2e-intro.webm', await clip('video/webm;codecs=vp9', 2)), bad = save('e2e-bozuk.mp4', Buffer.alloc(20000, 7)); await maker.close();
    const run = async (name, film, { ctx = {}, init, route, act, late: slow } = {}) => {
      const s = await boot({ film }); opened.push(s); const c = await b.newContext({ viewport: { width: 1440, height: 900 }, ...ctx }), p = await c.newPage(), reqs = [], errs = [];
      p.on('request', (r) => r.url().endsWith('/intro-film') && reqs.push(r.url())); p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
      await p.addInitScript(() => { const L = (window.__v = { ev: [], t: 0 }), on = (n) => addEventListener(n, (e) => { if (e.target.tagName !== 'VIDEO') return; L.el = e.target; L.ev.push([n, Math.round(performance.now())]); if (n !== 'emptied' && e.target.currentTime < L.t - 0.05) L.back = true; L.t = Math.max(L.t, e.target.currentTime); L.muted = e.target.muted; L.w = e.target.videoWidth || L.w; L.h = e.target.videoHeight || L.h; }, true); ['playing', 'timeupdate', 'pause', 'ended', 'error', 'emptied'].forEach(on);
        new MutationObserver(() => { const i = document.querySelector('#intro'); if (!i) { L.closed ??= Math.round(performance.now()); return; } L.light ??= i.classList.contains('light'); for (const k of ['film', 'play', 'calm', 'gone']) if (i.classList.contains(k)) L[k] ??= Math.round(performance.now()); if (L.play || L.calm) L.hero ??= !i.querySelector('img').hidden; }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] }); });
      if (init) await p.addInitScript(init); if (route) await p.route('**/intro-film', route); if (slow) await p.route('**/hero.png', async (r) => { await wait(slow); await r.continue().catch(() => {}); });
      await p.goto(s.base); await act?.(p); await p.waitForFunction(() => window.__v.closed, null, { timeout: 30000 });
      const v = await p.evaluate(() => { const { el, ev, ...x } = window.__v; return { ...x, ended: ev.filter((e) => e[0] === 'ended').length, played: ev.filter((e) => e[0] === 'playing').length, released: el ? !el.isConnected && el.paused && el.networkState === HTMLMediaElement.NETWORK_EMPTY : null, left: document.querySelectorAll('video').length }; }); await wait(400);
      const late = reqs.length; await c.close(); return { name, ...v, reqs: late, errs };
    };
    const shot = (f) => async (p) => { await p.waitForSelector('#intro.film'); await wait(900); await p.screenshot({ path: `artifacts/shots/giris-video-${f}.png` }); };
    // Tıklama sayfanın içinden, videonun kendi saatine göre: yüklü makinede dışarıdan gelen tıklama 2 sn'lik klibin sonuna kalabiliyor. Gerçek fare tıklamasını views bölümündeki "giriş atlanır" sınar.
    const skip = (p) => p.evaluate(() => new Promise((ok) => { const id = setInterval(() => { const v = document.querySelector('#intro.film video'), k = [...document.querySelectorAll('#intro button')].find((x) => /Atla/.test(x.textContent)); if (v?.currentTime > 0.4 && k) { clearInterval(id); k.click(); ok(); } }, 20); }));
    const R = Object.fromEntries((await Promise.all([
      run('mp4', mp4, { act: shot('mp4') }), run('webm', webm), run('atla', mp4, { act: skip }), run('yok', path.join(dir, 'yok.mp4')), run('bozuk', bad), run('calm', mp4, { ctx: { reducedMotion: 'reduce' } }),
      run('ret', mp4, { init: () => { HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('engellendi', 'NotAllowedError')); } }), run('takilma', mp4, { route: () => {} }), run('gec', mp4, { late: 1700 }), ...(existsSync('web/media/pars-intro.mp4') ? [run('gercek')] : []),
    ])).map((r) => [r.name, r]));
    out.intro = R; const hero = existsSync('design-references/09-pars-hero.png'), still = (r) => r.hero === hero && !r.film && r.closed; // görsel yoksa yalnızca PARS yazısı
    for (const k of ['mp4', 'webm']) ok(`açılış videosu ${k}: bir kez sessiz oynar, biter, kaynak bırakılır, giriş gelir`, R[k].reqs === 1 && !R[k].back && R[k].ended === 1 && R[k].t > 1.5 && R[k].muted && R[k].h === 720 && R[k].released && R[k].left === 0 && R[k].play > R[k].film && R[k].hero === hero, `${R[k].t.toFixed(2)} sn, ${R[k].w}×${R[k].h}`);
    ok('açılış videosu atlanır: oynatma kesilir, kaynak bırakılır, fotoğraf gösterilmez', R.atla.ended === 0 && R.atla.t > 0 && R.atla.t < 1.6 && R.atla.released && !R.atla.play && R.atla.closed - R.atla.gone < 800, `${R.atla.closed - R.atla.gone} ms`);
    ok('video yokken fotoğraflı açılış, istek ve hata yok', still(R.yok) && R.yok.reqs === 0 && !R.yok.errs.length, R.yok.errs.join());
    ok('hareket azaltma: video istenmez', still(R.calm) && R.calm.reqs === 0 && !!R.calm.calm);
    for (const k of ['bozuk', 'ret', 'takilma']) ok(`video ${k}: fotoğraflı açılışa düşer`, still(R[k]) && R[k].left === 0, `${R[k].play} ms`);
    ok('fotoğraf klip oynarken gelirse düşürülmez', R.gec.film && R.gec.hero === hero, `${R.gec.play} ms`);
    if (R.gercek) ok('gerçek pars klibi: 5–6 sn arasında kesilir, açık zeminle başlar, kaynak bırakılır', R.gercek.t >= 5.4 && R.gercek.t <= 6 && R.gercek.ended === 0 && R.gercek.muted && R.gercek.h === 720 && R.gercek.light && R.gercek.released && !R.gercek.back && R.gercek.play > R.gercek.film && !R.gercek.errs.length, `${R.gercek.t.toFixed(2)} sn`);
    ok('sayfa hatası yok (açılış videosu)', ['mp4', 'webm', 'atla', 'calm', 'ret'].every((k) => !R[k].errs.length), JSON.stringify(Object.values(R).map((r) => r.errs)));
    await b.close(); await Promise.all(opened.map((s) => s.close()));
  },
  /** Yazıya dökme bitmiş, konuşmacı ayrımı sürüyor: ayrım test bırakana kadar bekletilir. */
  async draft() {
    let release; const held = new Promise((r) => (release = r)), words = 'Rapor taslağını cuma gününe kadar hazırlayacağım. Bu öneriyi kabul etmeye karar verdik.'.split(' ').map((text, i) => ({ text, start: i * 0.4 + (i > 5 ? 3 : 0), end: i * 0.4 + 0.3 + (i > 5 ? 3 : 0) }));
    const s = await boot({ diarize: () => held, asr: { available: () => true, stop() {}, transcribe: async () => words } });
    const id = (await s.call('POST', '/api/meetings', { title: 'Erken metin', starts_at: new Date().toISOString(), participants: ['Ayşe Demir', 'Can Yıldız'] })).body.id;
    for (const x of (await s.call('GET', `/api/meetings/${id}`)).body.consent.participants) await s.call('POST', `/api/meetings/${id}/consent`, { person_id: x.person_id, consent: 'granted', method: 'test' });
    const { b, p } = await launch(files.ptt); await p.goto(`${s.base}/#/m/${id}`); await p.getByRole('tab', { name: 'Kayıt ve onay' }).click();
    const run = s.call('POST', `/api/meetings/${id}/audio`, Buffer.alloc(32000 * 8)); await p.waitForSelector('#draft');
    ok('transkript konuşmacı ayrımı sürerken görünür', /karar verdik/.test(await p.locator('#draft').innerText()) && await p.locator('#draft').isVisible()); ok('geçici metinde düzenleme ve ad düzeltme yok', (await p.locator('#draft button').count()) === 0);
    await p.screenshot({ path: 'artifacts/shots/erken-transkript.png' });
    release([{ t0: 0, t1: 2.5, spk: 0 }, { t0: 5, t1: 9, spk: 1 }]); await run; await p.waitForSelector('.seg .who');
    ok('ayrım bitince konuşmacılı kayıt yerini alır', (await p.locator('#draft').count()) === 0 && (await p.locator('.seg .who').allInnerTexts()).join() === 'Konuşmacı 1,Konuşmacı 2'); const sent = async () => { await p.goto(`${s.base}/#/ema`); const [r] = await Promise.all([p.waitForRequest((q) => q.url().endsWith('/ema/speaking') && q.postDataJSON().on), (async () => { const i = p.locator('.studio').getByLabel("EMA'ya soru"); await i.fill('Karar verdik mi?'); await i.press('Enter'); })()]); return !!r.postDataJSON().text; };
    const off = await sent(); await p.goto(`${s.base}/#/m/${id}`); await p.getByRole('tab', { name: 'Kayıt ve onay' }).click(); const sw = p.getByLabel('EMA konuşurken mikrofon kaydı susmasın'), was = await sw.isChecked(); await sw.check();
    ok('EMA konuşurken kaydı sürdürme varsayılan kapalı, açılınca metin bildirilir', !off && !was && (await sent()));
    ok('sayfa hatası yok (erken transkript)', !p.errs.length, p.errs.join(' | '));
    await b.close(); await s.close();
  },
  /**
   * Meet, Zoom ve Teams: gerçek Chrome sekme paylaşımı, gerçek ASR, sentetik ses. Platform sayfaları yereldir; istekler ağa çıkmadan burada karşılanır, gerçek toplantıya bağlanılmaz.
   */
  async platforms() {
    const P = {
      meet: { name: 'Google Meet', tag: 'Meet', link: 'https://meet.google.com/abc-defg-hij?authuser=0', open: 'https://meet.google.com/abc-defg-hij', say: ['Bayi portalını şubat ayında açmaya karar verdik.'], key: 'portal', q: 'Meet toplantısında ne karar verildi?' },
      zoom: { name: 'Zoom', tag: 'Zoom', link: 'https://us02web.zoom.us/j/12345678901?pwd=Ornek.1&utm_source=x', open: 'https://us02web.zoom.us/j/12345678901?pwd=Ornek.1', say: ['Depo taşınmasını mart ayında yapmaya karar verdik.'], key: 'depo', q: 'Zoom toplantısında ne karar verildi?' },
      teams: { name: 'Microsoft Teams', tag: 'Teams', link: 'https://teams.live.com/meet/9345678901234?p=Ornek1&x=1', open: 'https://teams.live.com/meet/9345678901234?p=Ornek1', say: ['Eğitim bütçesini nisan ayında artırmaya karar verdik.'], key: 'eğitim', q: 'Teams toplantısında ne karar verildi?' },
    };
    const voice = new Tts(); for (const x of Object.values(P)) x.wav = wavEncode(await speak(x.say, voice)); voice.stop();
    const [s, s2] = [await boot(), await boot()], page = '<!doctype html><title>SAHTE TOPLANTI</title><p>Yerel test sayfası, gerçek toplantı değildir.</p><audio src="/ses.wav" preload="auto"></audio>';
    // --disable-audio-output: ses hoparlöre gitmez ama sekme yakalamasına girer.
    const start = async (args = [], init, extra = []) => {
      const b = await chromium.launch({ channel: 'chrome', headless: true, ignoreDefaultArgs: ['--mute-audio'], args: ['--disable-audio-output', '--autoplay-policy=no-user-gesture-required', ...(args.length ? args : ['--auto-select-tab-capture-source-by-title=SAHTE TOPLANTI'])] }), c = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: 'tr-TR', permissions: ['clipboard-read', 'clipboard-write', ...extra] }), seen = []; let wav = null;
      await c.route((u) => u.hostname !== '127.0.0.1', (r) => { const u = r.request().url(); if (u.endsWith('/ses.wav')) return wav ? r.fulfill({ body: wav, contentType: 'audio/wav' }) : r.fulfill({ status: 404 }); if (r.request().isNavigationRequest()) seen.push([u, r.request().headers().referer ?? null]); return r.fulfill({ body: page, contentType: 'text/html; charset=utf-8' }); });
      await c.addInitScript(() => sessionStorage.setItem('pars.intro', '1')); if (init) await c.addInitScript(init);
      const p = await c.newPage(); p.setDefaultTimeout(8000); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message)); // Chrome, sekme paylaşımında bunu kendisi yazar: kamera sunucu başlığıyla kapalıdır ve uygulama kamera istemez.
      p.on('console', (m) => m.type() === 'error' && !/camera is not allowed/.test(m.text()) && p.errs.push(m.text()));
      return { b, p, seen, sound: (w) => { wav = w; } };
    };
    const make = async (p, title, link, base = s.base) => { await p.goto(`${base}/#/`); await p.click('#new'); await p.fill('dialog [name=title]', title); await p.fill('dialog [name=participants]', 'Elif Şahin'); await p.fill('dialog [name=meet_url]', link); const seen = await p.locator('dialog [role=status]').innerText(); await p.click('dialog .primary'); await p.waitForSelector(`h1:text-is("${title}")`); return seen; };
    const consent = async (p) => { await p.getByLabel('Elif Şahin', { exact: true }).check(); await p.waitForSelector('.gate.ok'); };
    const share = (p) => p.getByRole('button', { name: /sekmesinin sesini al$/ }).click(), openTab = async (p) => { const [f] = await Promise.all([p.waitForEvent('popup'), p.getByRole('link', { name: 'Tarayıcıda aç' }).click()]); await f.waitForLoadState(); return f; };
    /** Toplantı sekmesi öndeyken uygulama arka plandadır; bu yüzden kare yerine süreyle yoklanır. */
    const told = (p, rx, timeout = 15000) => p.waitForFunction((x) => new RegExp(x).test(document.querySelector('#toast').textContent), rx, { timeout, polling: 100 }).then(() => true, () => false);
    const row = (title) => s.app.store.get('SELECT * FROM meetings WHERE title=?', title), said = (id) => s.app.store.segments(id).map((x) => x.text).join(' ');

    const main = async () => {
      const { b, p, seen, sound } = await start(); out.platforms = {};
      await p.goto(s.base); await p.click('#new'); await p.fill('dialog [name=title]', 'Sahte adres'); await p.fill('dialog [name=meet_url]', 'https://zoom.us.evil.example/j/12345678901'); await p.click('dialog .primary'); await p.waitForSelector('dialog .err[role=alert]:not([hidden])');
      ok('benzer alan adı arayüzde reddedilir', /tanınmadı/.test(await p.locator('dialog .err[role=alert]').innerText()) && !row('Sahte adres')); await p.getByRole('button', { name: 'Vazgeç' }).click(); p.errs = p.errs.filter((x) => !/400/.test(x)); // reddedilen istek
      for (const [k, x] of Object.entries(P)) {
        const title = `${x.tag} görüşmesi`, note = await make(p, title, x.link); sound(x.wav);
        const blocked = await p.getByRole('button', { name: `${x.tag} sekmesinin sesini al` }).isDisabled(); await consent(p);
        const f = await openTab(p); await share(p); await p.waitForSelector('#livebar:not([hidden])'); const id = row(title).id, t0 = Date.now();
        await f.evaluate(() => { const a = document.querySelector('audio'); return new Promise((ok, bad) => { a.onended = ok; a.onerror = () => bad(new Error('ses yok')); a.play(); }); });
        // Teams'te bitiş, toplantı sekmesinin kapatılmasıdır; kayıt kaybolmamalı.
        if (k === 'teams') await f.close(); else { await p.getByRole('button', { name: 'Bitir ve işle' }).click(); await f.close(); }
        for (let i = 0; i < 300 && row(title).status !== 'done'; i++) await wait(200);
        out.platforms[k] = { yazılan: said(id), sn: +((Date.now() - t0) / 1000).toFixed(1) };
        const [url, ref] = seen.at(-1), d = s.app.store.decisions('d.meeting_id=?', id);
        ok(`${x.name}: algılanır, onaysız kapalı, doğru adres açılır`, note.startsWith(`${x.name} toplantısı`) && blocked && url === x.open && !ref, url.replace(/\?.*/, ''));
        ok(`${x.name}: gerçek sekme paylaşımı → transkript, karar`, /karar verdik/i.test(said(id)) && d.length === 1 && row(title).platform === k, said(id));
      }
      await p.goto(`${s.base}/#/arsiv`); await p.waitForSelector('.chips button'); const chip = (n) => p.locator('#main .chips button', { hasText: n }).click(), titles = async () => (await p.locator('#main .item p a').allInnerTexts()).join();
      let good = (await titles()).split(',').length === 3; for (const x of Object.values(P)) { await chip(x.name); good &&= (await titles()) === `${x.tag} görüşmesi`; } ok('arşiv: üç kayıt, platform süzgeci', good); await p.screenshot({ path: 'artifacts/shots/arsiv.png' });
      const late = s.app.store.createMeeting({ title: 'Sonradan biten', starts_at: '2026-01-05T10:00:00Z', ends_at: '2026-01-05T11:00:00Z', platform: 'zoom', status: 'done' }); await chip('Zoom'); s.app.emit('job', { meeting_id: late, stage: 'done' });
      ok('arşiv açıkken işlenen toplantı listeye gelir', await p.waitForFunction(() => /Sonradan biten/.test(document.querySelector('#main').innerText), null, { polling: 100 }).then(() => true, () => false)); s.app.store.deleteMeeting(late); await p.reload(); await p.waitForSelector('.chips button');
      const find = p.getByLabel('Arşivde ara'); await chip('Zoom'); await find.fill('karar'); await p.waitForSelector('#main .item .src'); const z = await p.locator('#main .item .plat').allInnerTexts(); await chip('Hepsi'); await p.waitForFunction(() => new Set([...document.querySelectorAll('#main .item .plat')].map((e) => e.textContent)).size === 3); ok('arşiv araması platforma göre daralır', z.length > 0 && z.every((v) => v === 'Zoom'));
      await p.goto(`${s.base}/#/ema`); const ask = p.locator('.studio').getByLabel("EMA'ya soru"); good = true;
      for (const x of Object.values(P)) { await ask.fill(x.q); await ask.press('Enter'); await p.waitForSelector(`.out .q:text-is("${x.q}") ~ .ans .srcs`); const a = await p.locator('.studio .ans').innerText(); good &&= a.includes(`${x.tag} görüşmesi`) && !Object.values(P).some((y) => y !== x && a.includes(`${y.tag} görüşmesi`)); } ok('EMA platform adıyla sorulunca yalnızca o kayıttan yanıtlar', good);
      ok('sayfa hatası yok (platformlar)', !p.errs.length, p.errs.join(' | ')); await b.close();
    };
    /** Reddetme, ses izi olmayan paylaşım, sessiz sekme, onayın geri çekilmesi. */
    const refuse = async () => {
      const no = await start(['--auto-reject-capture']) /* seçici reddeder; otomatik seçimle birlikte verilmez */; await make(no.p, 'İzin yok', P.zoom.link); await consent(no.p); await openTab(no.p); await share(no.p); const m = await told(no.p, 'izin verilmedi');
      ok('paylaşım izni verilmezse kayıt başlamaz', m && row('İzin yok').status === 'planned' && !s.app.store.get("SELECT 1 FROM audit WHERE event='capture_started' AND meeting_id=?", row('İzin yok').id)); await no.b.close();
      const mute = await start([], () => { const g = MediaDevices.prototype.getDisplayMedia; MediaDevices.prototype.getDisplayMedia = async function (o) { const x = await g.call(this, o); x.getAudioTracks().forEach((t) => { t.stop(); x.removeTrack(t); }); return x; }; });
      await make(mute.p, 'Ses izi yok', P.teams.link); await consent(mute.p); await openTab(mute.p); await share(mute.p); ok('sekme sesi paylaşılmazsa uyarır, kayıt başlamaz', await told(mute.p, 'Paylaşımda ses yok') && row('Ses izi yok').status === 'planned'); await mute.b.close();
    };
    /** Kendi sunucusunda: aynı anda tek canlı kayıt olur. */
    const quiet = async () => {
      const { b, p } = await start(); await make(p, 'Sessiz sekme', P.meet.link, s2.base); await p.getByRole('button', { name: 'Bilgilendirme metnini kopyala' }).click(); ok('bilgilendirme metni panoya kopyalanır', /"Sessiz sekme".*onaylıyorum/.test(await p.evaluate(() => navigator.clipboard.readText())));
      await consent(p); await openTab(p); await share(p); await p.waitForSelector('#livebar:not([hidden])'); ok('sessiz sekmede uyarı çıkar', await told(p, 'ses gelmiyor', 25000));
      const id = s2.app.store.get("SELECT id FROM meetings WHERE title='Sessiz sekme'").id; await s2.call('POST', `/api/meetings/${id}/participants`, { name: 'Sonradan Gelen' }); await p.waitForFunction(() => document.querySelector('#livebar').hidden, null, { polling: 100 });
      ok('kayıt sürerken onaysız kişi eklenirse sekme yakalaması durur, ses silinir', !s2.app.capture.live && !readdirSync(s2.app.store.audioDir).length && !s2.app.store.segments(id).length); await b.close();
    };
    /** Sekme sesi + kendi mikrofonu: mikrofonda 8. saniyede bir cümle (kayıt o zamana dek açılmış olur), sonra sekmede başka bir cümle; ikisi de aynı transkripte girmeli. */
    const both = async () => {
      writeFileSync('.tmp/e2e-kendi.wav', wavEncode(Buffer.concat([sil(8), wavDecode(P.zoom.wav), Buffer.alloc(32000 * 90)])));
      const { b, p, sound } = await start(['--auto-select-tab-capture-source-by-title=SAHTE TOPLANTI', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${path.resolve('.tmp/e2e-kendi.wav')}`], null, ['microphone']); sound(P.meet.wav);
      await make(p, 'İki yönlü', P.meet.link, s2.base); await consent(p); await p.getByLabel(/kendi mikrofonumu da ekle/).check(); const f = await openTab(p); await share(p); await p.waitForSelector('#livebar:not([hidden])');
      const m = s2.app.store.get("SELECT id FROM meetings WHERE title='İki yönlü'").id, gated = !s2.app.capture.live.echoFree; await wait(13000); await f.evaluate(() => { const a = document.querySelector('audio'); return new Promise((ok) => { a.onended = ok; a.play(); }); });
      await p.getByRole('button', { name: 'Bitir ve işle' }).click(); for (let i = 0; i < 300 && s2.app.store.meeting(m).status !== 'done'; i++) await wait(200); const all = s2.app.store.segments(m).map((x) => x.text).join(' ');
      ok('sekme sesi + kendi mikrofonu: iki taraf da yazılır, EMA susturması açık kalır', gated && /depo/i.test(all) && /portal/i.test(all), all); await b.close();
    };
    await Promise.all([main(), refuse(), quiet().then(both)]); await s.close(); await s2.close();
  },
  /** Kendi sunucusunda: meeting bölümünün sildiği toplantı panel yüklenirken 404 üretebiliyor. */
  async views() {
    const t = await boot(); seedDemo(t.app.store);
    const calm = await launch(files.ptt, { reducedMotion: 'reduce' }); await calm.p.goto(`${t.base}/#/ema`); await wait(900); const f = await calm.p.evaluate(() => window.__orb.frames); await wait(900); ok('düşük hareket: sürekli çizim yok', (await calm.p.evaluate(() => window.__orb.frames)) === f && f > 0, `${f} kare`); await calm.b.close();
    const no = await launch(files.ptt, {}, ['--disable-gpu', '--disable-software-rasterizer', '--disable-webgl', '--disable-webgl2', '--disable-3d-apis']); await no.p.goto(`${t.base}/#/ema`); await wait(700); ok('WebGL yokken SVG', (await no.p.locator('.stage > svg').count()) === 1); await no.p.screenshot({ path: 'artifacts/shots/ema-svg.png' }); await no.b.close();
    const { b, p } = await launch(files.ptt); for (const [n, u] of [['panel', ''], ['takvim', '#/takvim'], ['isler', '#/isler'], ['gizlilik', '#/gizlilik']]) { await p.goto(`${t.base}/${u}`); await wait(500); await p.screenshot({ path: `artifacts/shots/${n}.png` }); }
    for (const w of [390, 820, 1100]) { await p.setViewportSize({ width: w, height: 800 }); for (const u of ['', '#/m/2', '#/takvim', '#/arsiv', '#/ema', '#/akis', '#/isler', '#/gizlilik']) { await p.goto(`${t.base}/${u}`); await wait(250); const x = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (x > 1) ok(`yatay taşma ${w} ${u}`, false, x); } await p.goto(t.base); await wait(250); await p.screenshot({ path: `artifacts/shots/panel-${w}.png` }); }
    ok('dar ekranda yatay taşma yok', !fails.some((x) => x.startsWith('yatay'))); const leaked = []; for (const u of ['', '#/m/2', '#/m/4', '#/takvim', '#/arsiv', '#/akis', '#/isler', '#/gizlilik']) { await p.goto(`${t.base}/${u}`); await wait(300); if (/undefined|\[object|\bfalse\b|NaN/.test(await p.locator('#app').innerText())) leaked.push(u); } ok('ekrana sızan ham değer yok', !leaked.length, leaked.join());
    await p.setViewportSize({ width: 1440, height: 900 }); await p.goto(`${t.base}/#/takvim`); await wait(300); await p.route('**/api/meetings/2', async (r) => { await wait(600); await r.continue(); });
    await p.evaluate(() => { location.hash = '#/m/2'; }); await wait(150); await p.evaluate(() => { location.hash = '#/ema'; }); await wait(1500); ok('geç gelen eski sayfa yenisinin üstüne yazmaz', /^EMA Studio/.test((await p.locator('main').innerText()).trim())); await p.unroute('**/api/meetings/2');
    ok('sayfa hatası yok (görünümler)', !p.errs.length, p.errs.join(' | ')); await b.close();
    const i = await chromium.launch({ channel: 'chrome', headless: true }), q = await i.newPage({ viewport: { width: 1440, height: 900 } }); await q.goto(t.base); await wait(300); await q.getByRole('button', { name: 'Atla' }).click(); await wait(700); ok('giriş atlanır', (await q.locator('#intro').count()) === 0); const g = await i.newPage({ viewport: { width: 1440, height: 900 } }); await g.goto(t.base); await wait(900); await g.screenshot({ path: 'artifacts/shots/giris.png' }); await i.close(); await t.close();
  },
};
const run = part === 'all' ? Object.keys(parts) : part.split(',');
const go = (n) => parts[n]().catch((e) => ok(`${n} tamamlandı`, false, e.message.split('\n').slice(0, 3).join(' ')));
// EMA konuşurken yankı kapısı aynı sunucudaki kaydı susturur; bu yüzden ema, meeting bittikten sonra koşar.
const first = run.includes('meeting') ? go('meeting') : null;
await Promise.all([first, ...run.filter((n) => n !== 'meeting').map((n) => (n === 'ema' && first ? first.then(() => go(n)) : go(n)))]);
await t.close(); writeFileSync(`artifacts/e2e-${part.replace(',', '-')}.json`, JSON.stringify({ ...out, fails }, null, 2)); console.log(JSON.stringify(out, null, 1)); process.exit(fails.length ? 1 : 0);
