import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import WebSocket from 'ws';
import { boot, grantAll } from '../helpers.js';
import { BOT_NAME } from '../../server/meet.js';

const mk = async (t, x = {}) => (await t.call('POST', '/api/meetings', { title: 'Canlı deneme', starts_at: '2027-02-01T10:00:00Z', ends_at: '2027-02-01T11:00:00Z', meet_url: 'https://meet.google.com/abc-defg-hij', participants: ['Ayşe Demir', 'Mehmet Kaya'], ...x })).body.id;
const until = async (f, ms = 30000) => { const e = Date.now() + ms; while (Date.now() < e) { if (await f()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('zaman aşımı: ' + f); };
/** Motoru taklit eder; gelen sesi kaydeder. Kapı ve onay mantığı gerçek koddur. */
const fakeAsr = () => ({ got: [], available: () => true, stop() {}, async open() { return { push: async (b) => { this.got.push(Buffer.from(b)); }, drop() {}, finish: async () => {} }; }, async transcribe() { return [{ text: 'Merhaba.', start: 0.1, end: 0.5 }]; } });

test('EMA konuşurken kayıt sessizlenir, bas-konuş reddedilir', async (c) => {
  const asr = fakeAsr(), t = await boot({ asr }); c.after(() => t.close());
  const id = await mk(t); await grantAll(t, id); await t.app.capture.start(id);
  const loud = Buffer.alloc(3200, 0x11);
  t.app.capture.push(loud);
  await t.call('POST', '/api/ema/speaking', { on: true, ms: 5000 });
  t.app.capture.push(loud);
  assert.equal((await t.call('POST', '/api/ema/ptt', Buffer.alloc(32000))).status, 409);
  await t.call('POST', '/api/ema/speaking', { on: false }); await new Promise((r) => setTimeout(r, 450));
  t.app.capture.push(loud);
  assert.deepEqual(asr.got.map((b) => b.some((x) => x)), [true, false, true]);
  assert.equal(asr.got[1].length, 3200, 'zaman çizgisi kaymaz');
  await t.call('POST', `/api/meetings/${id}/participants`, { name: 'Yeni Kişi' });
  assert.equal(t.app.capture.live, null, 'onaysız katılımcı yakalamayı durdurur');
  assert.deepEqual(readdirSync(t.app.store.audioDir), [], 'ham ses diskte kalmaz');
});

test('WebSocket: çerezsiz ve yabancı kökenli bağlantı reddedilir, onaysız kapanır', async (c) => {
  const t = await boot({ asr: fakeAsr() }); c.after(() => t.close());
  const id = await mk(t), url = `ws://127.0.0.1:${t.port}/ws/capture?meeting=${id}`;
  const tryWs = (h) => new Promise((r) => { const w = new WebSocket(url, { headers: h }); w.on('error', () => r('red')); w.on('message', (m) => r(JSON.parse(m))); });
  assert.equal(await tryWs({ origin: t.base }), 'red'); assert.equal(await tryWs({ cookie: t.cookie, origin: 'https://evil.example' }), 'red');
  assert.equal((await tryWs({ cookie: t.cookie, origin: t.base })).code, 'consent_required');
});

for (const mode of ['ok', 'deny', 'alien']) test(`Meet botu, yalnızca sahte sayfa: ${mode}`, { timeout: 60000 }, async (c) => {
  const log = [], page = readFileSync(new URL('../fixtures/fake-meet.html', import.meta.url));
  const srv = http.createServer((q, r) => { if (q.url === '/log') { let b = ''; q.on('data', (d) => (b += d)).on('end', () => { log.push(JSON.parse(b)); r.end(); }); } else r.writeHead(200, { 'content-type': 'text/html' }).end(page); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const t = await boot({ asr: fakeAsr(), meet: { headless: true, testArgs: ['--use-fake-device-for-media-stream'], testUrl: `http://127.0.0.1:${srv.address().port}/?mode=${mode}` } });
  c.after(async () => { await t.close(); srv.closeAllConnections(); srv.close(); });
  const id = await mk(t); await grantAll(t, id);
  assert.equal((await t.call('POST', `/api/meetings/${id}/bot`)).status, 200);
  await t.app.bot.run;
  await until(() => t.app.bot.ctx === null && t.app.bot.mid === null);
  const L = Object.fromEntries(log), d = t.app.store.detail(id);
  assert.equal(L.name, BOT_NAME, 'bot adıyla katılır'); assert.equal(L.mic, 'off'); assert.equal(L.cam, 'off'); mode === 'ok' ? assert.equal(L.media, 'NotAllowedError', 'aygıt var ama izin yok') : assert.notEqual(L.media, 'granted');
  if (mode === 'ok') {
    assert.deepEqual(d.segments.map((s) => [s.speaker, s.text]), [['Ayşe Demir', 'Rapor taslağını cuma gününe kadar hazırlayacağım.'], ['Mehmet Kaya', 'Bu öneriyi kabul etmeye karar verdik.']]);
    assert.equal(d.tasks[0].assignee, 'Ayşe Demir'); assert.equal(d.decisions.length, 1); assert.equal(d.status, 'done');
  } else if (mode === 'deny') { assert.match(t.app.bot.state.message, /reddedildi/); assert.equal(d.segments.length, 0); assert.equal(log.filter((x) => x[0] === 'name').length, 1, 'tek istek, ısrar yok'); }
  else { assert.equal(t.app.bot.state.phase, 'stopped'); assert.match(t.app.bot.state.message, /Davetsiz Kişi/); assert.ok(!d.segments.some((s) => /kabul etmeye/.test(s.text)), 'onaysız konuşma saklanmaz'); }
});
