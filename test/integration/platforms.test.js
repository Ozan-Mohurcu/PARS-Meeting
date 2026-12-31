import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import WebSocket from 'ws';
import { boot, grantAll } from '../helpers.js';
import { ROOT } from '../../server/config.js';
import { Store } from '../../server/db.js';

const C = { // platform başına: bağlantı, saklanan biçim, kurgusal konuşma
  meet: { url: 'https://meet.google.com/abc-defg-hij?authuser=0', kept: 'https://meet.google.com/abc-defg-hij', text: 'Bayi portalını şubat ayında açmaya karar verdik.', key: 'bayi' },
  zoom: { url: 'https://us02web.zoom.us/j/12345678901?pwd=GizliParola.1&utm_source=x', kept: 'https://us02web.zoom.us/j/12345678901?pwd=GizliParola.1', text: 'Depo taşınmasını mart ayında yapmaya karar verdik.', key: 'depo' },
  teams: { url: 'https://teams.live.com/meet/9345678901234?p=GizliParola', kept: 'https://teams.live.com/meet/9345678901234?p=GizliParola', text: 'Eğitim bütçesini nisan ayında artırmaya karar verdik.', key: 'egitim' },
};
const at = { starts_at: '2026-02-01T10:00:00Z', ends_at: '2026-02-01T11:00:00Z' };
const mk = async (t, x) => t.call('POST', '/api/meetings', { title: 'Platform denemesi', ...at, participants: ['Ayşe Demir'], ...x });
/** Motorların yerine: gelen sesi sayar, o toplantının kurgusal cümlesini döndürür. Onay, yakalama, saklama ve arama gerçek koddur. */
const fake = () => ({ say: '', got: 0, available: () => true, stop() {}, async open() { return { push: async (b) => { this.got += b.length; }, drop() {}, finish: async () => {} }; }, async transcribe() { return this.say.split(' ').map((text, i) => ({ text, start: i * 0.2, end: i * 0.2 + 0.15 })); } });
const until = async (f) => { for (let i = 0; i < 100; i++) { if (await f()) return; await new Promise((r) => setTimeout(r, 50)); } throw new Error('zaman aşımı'); };

test('Üç platform aynı hattan geçer: onay kapısı, sekme sesi, transkript, karar, arama, EMA, dışa aktarma', async (c) => {
  const asr = fake(), t = await boot({ asr, diarize: async () => [{ t0: 0, t1: 9, spk: 0 }] }); c.after(() => t.close());
  const ids = {};
  for (const [k, x] of Object.entries(C)) {
    const id = (ids[k] = (await mk(t, { meet_url: x.url })).body.id), d = (await t.call('GET', `/api/meetings/${id}`)).body;
    assert.deepEqual([d.platform, d.meet_url], [k, x.kept]);
    const open = () => new Promise((ok) => { const w = new WebSocket(`ws://127.0.0.1:${t.port}/ws/capture?meeting=${id}&source=tab`, { headers: { cookie: t.cookie, origin: t.base } }); w.on('message', (m) => ok([w, JSON.parse(m)])); });
    const [w0, no] = await open(); assert.equal(no.code, 'consent_required', `${k}: onaysız sekme sesi alınmaz`); w0.close();
    await grantAll(t, id); asr.say = x.text; asr.got = 0;
    const [w, yes] = await open(); assert.ok(yes.ok);
    await t.call('POST', '/api/ema/speaking', { on: true, ms: 3000 }); // sekme sesi EMA konuşurken susmaz
    for (let i = 0; i < 10; i++) w.send(Buffer.alloc(6400, 0x11));
    await until(() => asr.got === 64000); await t.call('POST', '/api/ema/speaking', { on: false });
    w.close(); // paylaşım bitince kayıt kaybolmaz, işlenir
    await until(async () => (await t.call('GET', `/api/meetings/${id}`)).body.status === 'done');
    const r = (await t.call('GET', `/api/meetings/${id}`)).body;
    assert.equal(r.segments.map((s) => s.text).join(' '), x.text); assert.equal(r.segments[0].speaker, 'Konuşmacı 1'); assert.equal(r.decisions.length, 1);
    assert.match((await t.call('GET', `/api/meetings/${id}/export.txt`)).body.toString(), new RegExp({ meet: 'Google Meet', zoom: 'Zoom', teams: 'Microsoft Teams' }[k]));
  }
  for (const [k, x] of Object.entries(C)) for (const p of Object.keys(C)) {
    const r = (await t.call('GET', `/api/search?q=${x.key}&platform=${p}`)).body.results;
    assert.equal(r.some((y) => y.meeting_id === ids[k]), k === p, `${x.key} → ${p}`); assert.ok(r.every((y) => y.platform === p));
  }
  for (const [k, q] of [['zoom', 'Zoom toplantısında ne karar verildi?'], ['teams', "Teams'te ne karar verildi?"], ['meet', 'Meet toplantısında ne karar verildi?']]) {
    const a = (await t.call('POST', '/api/ema/ask', { question: q })).body; assert.deepEqual(a.sources.map((s) => s.meeting_id), [ids[k]], q); assert.ok(a.spoken.includes(C[k].text) && a.spoken.startsWith(`Son ${{ meet: 'Meet', zoom: 'Zoom', teams: 'Teams' }[k]} toplantısında 1 karar`), a.spoken);
  }
  assert.equal((await t.call('GET', '/api/search?q=depo&platform=skype')).status, 400);
  // Bağlantı ve parolası toplantı kaydı dışında hiçbir yere yazılmaz.
  assert.ok(!JSON.stringify((await t.call('GET', '/api/meetings')).body).includes('http')); assert.ok(!/http|Gizli/.test(JSON.stringify((await t.call('GET', '/api/privacy')).body.audit)));
  assert.deepEqual(readdirSync(t.app.store.audioDir), []);
});

test('Geçersiz bağlantı ve platform çelişkisi reddedilir; hata metni bağlantıyı yinelemez', async (c) => {
  const t = await boot({ asr: fake() }); c.after(() => t.close());
  for (const u of ['http://zoom.us/j/12345678901?pwd=Gizli', 'https://zoom.us.evil.example/j/12345678901?pwd=Gizli', `https://a:Gizli${'@'}zoom.us/j/12345678901`, 'https://teams.microsoft.com/l/chat/0/0?x=Gizli']) { const r = await mk(t, { meet_url: u }); assert.equal(r.status, 400, u); assert.ok(!/Gizli|evil/.test(JSON.stringify(r.body))); }
  assert.equal((await mk(t, { meet_url: C.zoom.url, platform: 'teams' })).status, 400); assert.equal((await mk(t, { platform: 'skype' })).status, 400);
  const id = (await mk(t, { platform: 'teams' })).body.id, get = async () => (await t.call('GET', `/api/meetings/${id}`)).body; assert.deepEqual([(await get()).platform, (await get()).meet_url], ['teams', null], 'bağlantısız da seçilebilir');
  assert.equal((await t.call('PATCH', `/api/meetings/${id}`, { meet_url: C.zoom.url })).status, 200); assert.equal((await get()).platform, 'zoom');
  assert.equal((await t.call('PATCH', `/api/meetings/${id}`, { platform: 'meet' })).status, 400); assert.equal((await t.call('PATCH', `/api/meetings/${id}`, { meet_url: '', platform: '' })).status, 200); assert.equal((await get()).platform, null);
  // Bot yalnızca Meet içindir ve kapalı başlar.
  const z = (await mk(t, { meet_url: C.zoom.url })).body.id, m = (await mk(t, { meet_url: C.meet.url })).body.id; await grantAll(t, z); await grantAll(t, m);
  assert.equal((await t.call('POST', `/api/meetings/${z}/bot`)).status, 400); assert.equal((await t.call('POST', `/api/meetings/${m}/bot`)).status, 403);
});

test('Onay geri çekilince her platformda yakalama durur, ses silinir', async (c) => {
  const t = await boot({ asr: fake() }); c.after(() => t.close());
  for (const x of Object.values(C)) {
    const id = (await mk(t, { meet_url: x.url })).body.id; await grantAll(t, id); await t.app.capture.start(id, { echoFree: true }); t.app.capture.push(Buffer.alloc(32000, 1));
    const p = (await t.call('GET', `/api/meetings/${id}`)).body.consent.participants[0]; await t.call('POST', `/api/meetings/${id}/consent`, { person_id: p.person_id, consent: 'declined' });
    assert.equal(t.app.capture.live, null); assert.deepEqual(readdirSync(t.app.store.audioDir), []); assert.equal((await t.call('GET', `/api/meetings/${id}`)).body.segments.length, 0);
  }
});

test('Takvim dosyası ve dışa aktarılmış transkriptler: Meet, Zoom, Teams', async (c) => {
  const t = await boot({ asr: fake() }); c.after(() => t.close());
  const ev = (n, line) => `BEGIN:VEVENT\r\nUID:${n}\r\nSUMMARY:${n}\r\nDTSTART:20270201T100000Z\r\nDTEND:20270201T110000Z\r\n${line}\r\nEND:VEVENT\r\n`;
  const ics = `BEGIN:VCALENDAR\r\n${ev('g', 'X-GOOGLE-CONFERENCE:https://meet.google.com/abc-defg-hij')}${ev('z', 'DESCRIPTION:Katıl\\nhttps://us02web.zoom.us/j/12345678901?pwd=a.1\\nİyi çalışmalar')}${ev('t', 'LOCATION:https://teams.microsoft.com/meet/2345678901234?p=Ab1')}${ev('k', 'DESCRIPTION:https://zoom.us.evil.example/j/12345678901')}END:VCALENDAR`;
  assert.equal((await t.call('POST', '/api/import/ics', Buffer.from(ics))).body.added, 4);
  assert.deepEqual(Object.fromEntries((await t.call('GET', '/api/meetings')).body.map((m) => [m.title, m.platform])), { g: 'meet', z: 'zoom', t: 'teams', k: null });
  const zoomVtt = 'WEBVTT\r\n\r\n1\r\n00:00:01.000 --> 00:00:04.000\r\nAyşe Demir: Depoyu mart ayında taşımaya karar verdik.\r\n', teamsVtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n<v Ayşe Demir>Depoyu mart ayında taşımaya karar verdik.</v>\n';
  for (const [k, vtt] of [['zoom', zoomVtt], ['teams', teamsVtt]]) { const id = (await mk(t, { platform: k })).body.id; await grantAll(t, id); assert.equal((await t.call('POST', `/api/meetings/${id}/transcript`, Buffer.from(vtt))).status, 200); const d = (await t.call('GET', `/api/meetings/${id}`)).body; assert.deepEqual([d.segments[0].speaker, d.decisions.length], ['Ayşe Demir', 1], k); }
});

test('Eski veritabanı açılınca platform eklenir, kayıt değişmez', () => {
  mkdirSync(path.join(ROOT, '.tmp'), { recursive: true }); const dir = mkdtempSync(path.join(ROOT, '.tmp', 't-'));
  try {
    const old = readFileSync(path.join(ROOT, 'server/db.js'), 'utf8').match(/CREATE TABLE IF NOT EXISTS (?:series|meetings)\([\s\S]*?\);/g).join('\n').replace(/, platform TEXT CHECK\([^;]*?\)\)\);/, ');'); assert.ok(!old.includes('platform'));
    const db = new DatabaseSync(path.join(dir, 'pars.db')); db.exec(old);
    db.exec("INSERT INTO meetings(title,starts_at,ends_at,meet_url) VALUES('Eski','2026-01-01T10:00:00Z','2026-01-01T11:00:00Z','https://meet.google.com/abc-defg-hij'),('Odada','2026-01-02T10:00:00Z','2026-01-02T11:00:00Z',NULL)"); db.close();
    for (let i = 0; i < 2; i++) { const s = new Store(dir); assert.deepEqual(s.all('SELECT title, platform, meet_url FROM meetings ORDER BY id').map((x) => ({ ...x })), [{ title: 'Eski', platform: 'meet', meet_url: 'https://meet.google.com/abc-defg-hij' }, { title: 'Odada', platform: null, meet_url: null }]); s.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
