import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { boot, grantAll } from '../helpers.js';

const W = [['Rapor', 0.1], ['taslağını', 0.5], ['cuma', 1], ['gününe', 1.4], ['kadar', 1.8], ['hazırlayacağım.', 2.2], ['Bu', 5], ['öneriyi', 5.3], ['kabul', 5.7], ['etmeye', 6], ['karar', 6.3], ['verdik.', 6.6]].map(([text, start]) => ({ text, start, end: start + 0.3 }));
const fakeAsr = () => ({ got: [], available: () => true, stop() {}, async open() { return { push: async (b) => { this.got.push(Buffer.from(b)); }, drop() {}, finish: async () => {} }; }, async transcribe() { return W; } });
const PCM = Buffer.alloc(32000 * 8);
/** Konuşmacı ayrımını test bırakana kadar bekletir. */
async function setup(c) {
  let release; const held = new Promise((r) => (release = r)), t = await boot({ asr: fakeAsr(), diarize: () => held }); c.after(() => t.close());
  const id = (await t.call('POST', '/api/meetings', { title: 'Erken metin denemesi', starts_at: '2027-02-01T10:00:00Z', ends_at: '2027-02-01T11:00:00Z', participants: ['Ayşe Demir', 'Mehmet Kaya'] })).body.id;
  await grantAll(t, id);
  const run = t.call('POST', `/api/meetings/${id}/audio?speakers=2`, PCM), get = async () => (await t.call('GET', `/api/meetings/${id}`)).body;
  for (let i = 0; i < 100 && t.app.capture.jobs.get(id)?.stage !== 'diarize'; i++) await new Promise((r) => setTimeout(r, 20));
  return { t, id, run, get, release };
}

test('transkript konuşmacı ayrımı bitmeden okunur; bitince kimlikli kayıt yerini alır', async (c) => {
  const { t, id, run, get, release } = await setup(c);
  const d = await get();
  assert.match(d.draft.map((s) => s.text).join(' '), /hazırlayacağım\..*karar verdik\./);
  assert.equal(d.segments.length, 0, 'geçici metin veritabanına yazılmaz');
  assert.equal((await t.call('GET', '/api/search?q=taslağını')).body.results.length, 0, 'aramaya girmez');
  assert.equal(JSON.stringify((await t.call('GET', '/api/state')).body).includes('hazırlayacağım'), false);
  release([{ t0: 0, t1: 3, spk: 0 }, { t0: 4.8, t1: 7, spk: 1 }]);
  assert.equal((await run).status, 200);
  const e = await get();
  assert.equal(e.draft, null); assert.deepEqual(e.segments.map((s) => s.speaker), ['Konuşmacı 1', 'Konuşmacı 2']); assert.equal(e.decisions.length, 1);
});

test('ayrım sürerken onay geri çekilirse geçici metin de verilmez ve hiçbir şey kaydedilmez', async (c) => {
  const { t, id, run, get, release } = await setup(c), d = await get();
  await t.call('POST', `/api/meetings/${id}/consent`, { person_id: d.consent.participants[0].person_id, consent: 'pending', method: 'test' });
  assert.equal((await get()).draft, null);
  release([]); assert.equal((await run).status, 403);
  const e = await get(); assert.equal(e.draft, null); assert.equal(e.segments.length, 0); assert.equal(t.app.capture.drafts.size, 0);
});

test('EMA konuşurken sekme sesi korunur; mikrofon ve bilinmeyen kaynak susturulur', async (c) => {
  for (const [q, kept] of [['&source=tab', true], ['&source=mic', false], ['', false]]) {
    const asr = fakeAsr(), t = await boot({ asr }); c.after(() => t.close());
    const id = (await t.call('POST', '/api/meetings', { title: 'Kaynak', starts_at: '2027-02-01T10:00:00Z', ends_at: '2027-02-01T11:00:00Z', participants: ['Ayşe Demir'] })).body.id; await grantAll(t, id);
    const w = new WebSocket(`ws://127.0.0.1:${t.port}/ws/capture?meeting=${id}${q}`, { headers: { cookie: t.cookie, origin: t.base } });
    assert.equal(JSON.parse(await new Promise((r) => w.once('message', r))).ok, true);
    await t.call('POST', '/api/ema/speaking', { on: true, ms: 5000 });
    w.send(Buffer.alloc(3200, 0x11));
    for (let i = 0; i < 100 && !asr.got.length; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(asr.got[0].some((x) => x), kept, q || 'kaynak yok');
    assert.equal((await t.call('POST', '/api/ema/ptt', Buffer.alloc(32000))).status, 409, 'bas-konuş kapısı değişmez');
    w.terminate(); t.app.capture.abort('test');
  }
});

test('EMA metni bilinince mikrofon susmaz, EMA sözleri kayda girmez; bitince sınır kapanır', async (c) => {
  const said = 'Rapor taslağını cuma gününe kadar hazırlayacağım.', asr = fakeAsr(), t = await boot({ asr, diarize: async () => [] }); c.after(() => t.close());
  const id = (await t.call('POST', '/api/meetings', { title: 'Süzgeç', starts_at: '2027-02-01T10:00:00Z', ends_at: '2027-02-01T11:00:00Z', participants: ['Ayşe Demir'], keep_audio: 1 })).body.id; await grantAll(t, id);
  const loud = Buffer.alloc(3200, 0x11), push = (n) => { for (let i = 0; i < n; i++) t.app.capture.push(Buffer.from(loud)); };
  await t.app.capture.start(id); await t.call('POST', '/api/ema/speaking', { on: true, ms: 3000, text: said }); push(30);
  await t.call('POST', '/api/ema/speaking', { on: false }); push(50);
  assert.ok(asr.got.every((b) => b.some((x) => x)), 'ses susturulmaz');
  await t.app.capture.stop();
  assert.equal(t.app.store.detail(id).segments.map((s) => s.text).join(' '), 'Bu öneriyi kabul etmeye karar verdik.');
  const wav = (await t.call('GET', `/api/meetings/${id}/audio.wav`)).body.subarray(44), any = (a, z) => wav.subarray(a * 32000, z * 32000).some((x) => x);
  assert.equal(any(0, 3.5), false, 'yalnız EMA duyulan aralık saklanan seste yok'); assert.equal(any(4, 8), true);
});
