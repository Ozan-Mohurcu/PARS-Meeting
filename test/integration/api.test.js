import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { boot, grantAll } from '../helpers.js';
import { seedDemo } from '../../server/demo.js';
import { ask } from '../../server/ema.js';
import { nameSpeakers, toSegments } from '../../server/diarize.js';
import { parseIcs, parseTranscript } from '../../server/imports.js';
import { grounded } from '../../server/llm.js';

test('açılış videosu: yokken bildirilmez, konduğunda parçalı ve doğru türle sunulur', async () => {
  const f = path.join(t.dataDir, 'klip.mp4'), s = await boot({ film: f });
  try {
    assert.equal((await s.call('GET', '/api/state')).body.film, false); assert.equal((await s.call('GET', '/intro-film')).status, 404);
    writeFileSync(f, Buffer.from('0123456789'));
    assert.equal((await s.call('GET', '/api/state')).body.film, true, 'yeniden başlatmadan görülür');
    const r = await s.call('GET', '/intro-film', null, { range: 'bytes=2-5' });
    assert.equal(r.status, 206); assert.equal(r.headers.get('content-type'), 'video/mp4'); assert.equal(String(r.body), '2345');
  } finally { await s.close(); }
});

let t, weekly;
before(async () => { t = await boot(); seedDemo(t.app.store); weekly = t.app.store.get("SELECT MAX(id) id FROM meetings WHERE title='Ürün haftalık' AND status='done'").id; });
after(() => t.close());
const G = async (u) => (await t.call('GET', u)).body;

test('uçtan uca mock akış: detay, düzeltme, brifing, arama, akış', async () => {
  const d = await G(`/api/meetings/${weekly}`);
  assert.equal(d.decisions.length, 2); assert.equal(d.tasks.length, 5); assert.equal(d.topics.length, 3);
  for (const x of [...d.decisions, ...d.tasks]) { assert.ok(x.segment_id); assert.ok(x.quote.length); }
  const next = (await G('/api/meetings')).find((m) => m.title === 'Ürün haftalık' && m.status === 'planned');
  const b = await G(`/api/meetings/${next.id}/brief`);
  assert.equal(b.prev.id, weekly); assert.equal(b.open.length, 7, 'iki toplantının açık işleri taşınır');
  await t.call('PATCH', `/api/tasks/${d.tasks[0].id}`, {}).then((r) => assert.equal(r.status, 404));
  await t.call('PATCH', `/api/items/tasks/${d.tasks[0].id}`, { state: 'done' }).then((r) => assert.equal(r.status, 200));
  assert.equal((await G(`/api/meetings/${next.id}/brief`)).open.length, 6, 'biten iş taşınmaz');
  const s = await G('/api/search?q=' + encodeURIComponent('SAKLAMA politikasi'));
  assert.ok(s.results.length && s.results.every((r) => r.meeting_id));
  const f = await G(`/api/meetings/${weekly}/flow`), ids = new Set(f.nodes.map((n) => n.id));
  for (const e of f.edges) { assert.ok(ids.has(e.src) && ids.has(e.dst)); assert.ok(e.segment_id, 'her bağın kanıtı var'); }
});

test('elle düzeltme yeniden çözümlemede korunur; reddedilen geri gelmez', async () => {
  const d = await G(`/api/meetings/${weekly}`), [a, b] = d.tasks.filter((x) => x.status === 'inferred');
  await t.call('PATCH', `/api/items/tasks/${a.id}`, { text: 'Elle düzeltilmiş iş', status: 'confirmed' });
  await t.call('PATCH', `/api/items/tasks/${b.id}`, { status: 'rejected' });
  await t.call('POST', `/api/meetings/${weekly}/analyze`);
  const n = (await G(`/api/meetings/${weekly}`)).tasks;
  assert.equal(n.filter((x) => x.text === 'Elle düzeltilmiş iş').length, 1);
  assert.ok(!n.some((x) => x.segment_id === b.segment_id)); assert.equal(n.length, 4);
});

test('EMA: kaynaklı yanıt, bulunamayanı uydurmaz', () => {
  const s = t.app.store;
  const a = ask(s, 'Müşteri kayıtlarını ne kadar saklayacağız?');
  assert.ok(a.sources.length); assert.match(a.answer, /iki yıl/); assert.match(a.answer, /\[1\]/);
  assert.equal(ask(s, 'Mars görevi bütçesi ne kadar?').sources.length, 0);
  assert.match(ask(s, 'Mars görevi bütçesi ne kadar?').answer, /bulamadım/);
  assert.match(ask(s, "Zeynep'in açık işleri neler?").answer, /Zeynep Arslan için/);
  assert.equal(ask(s, 'Veri saklama konusunda ne karar aldık?').intent, 'decisions');
  assert.equal(ask(s, 'Sıradaki toplantı ne zaman?').intent, 'calendar');
  assert.ok(!/\[\d/.test(a.spoken));
});
test('LLM denetimi: atıfsız, uydurma sayılı ve ilgisiz yanıt reddedilir', () => {
  const src = [{ quote: 'Müşteri kayıtlarını iki yıl saklama konusunda mutabık kaldık.', speaker: 'Ayşe Demir', meeting: 'Ürün', starts_at: '2026-12-30' }];
  assert.ok(grounded('Müşteri kayıtları iki yıl saklanacak. [1]', src));
  for (const x of ['Müşteri kayıtları iki yıl saklanacak.', 'Müşteri kayıtları 5 yıl saklanacak. [1]', 'Müşteri kayıtları iki yıl. [4]', 'Uzay gemisi yarın fırlatılacak. [1]', '']) assert.ok(!grounded(x, src), x);
});

test('konuşmacı adı yalnızca yeterli altyazı örtüşmesiyle verilir', () => {
  const turns = [{ t0: 0, t1: 10, spk: 0 }, { t0: 10, t1: 20, spk: 1 }, { t0: 20, t1: 22, spk: 2 }];
  const r = nameSpeakers(turns, [{ name: 'Ayşe Demir', t0: 0, t1: 9 }, { name: 'Mehmet Kaya', t0: 10, t1: 14 }, { name: 'Can Yıldız', t0: 14, t1: 18 }, { name: 'Can Yıldız', t0: 20, t1: 22 }]);
  assert.equal(r.get(0).name, 'Ayşe Demir'); assert.equal(r.get(1), null); assert.equal(r.get(2), null);
  const w = (text, start, end) => ({ text, start, end });
  assert.deepEqual(toSegments([w('Merhaba.', 1, 2), w('Selam', 11, 12)], turns).map((s) => [s.spk, s.text]), [[0, 'Merhaba.'], [1, 'Selam']]);
});

test('dışa aktarma: TXT, PDF, DOCX Türkçe karakterleri taşır', async () => {
  const txt = (await t.call('GET', `/api/meetings/${weekly}/export.txt`)).body.toString();
  assert.match(txt, /Müşteri paneli/); assert.match(txt, /DEMO VERİSİ/); assert.match(txt, /\[\d\d:\d\d\]/);
  const pdf = await t.call('GET', `/api/meetings/${weekly}/export.pdf`);
  assert.equal(pdf.body.toString('latin1', 0, 5), '%PDF-'); assert.match(pdf.headers.get('content-disposition'), /UTF-8''/);
  const z = (await t.call('GET', `/api/meetings/${weekly}/export.docx`)).body; assert.equal(z.toString('latin1', 0, 2), 'PK');
  const at = z.indexOf('word/document.xml', z.indexOf('PK\x01\x02')), c = at - 46, o = z.readUInt32LE(c + 42), n = z.readUInt32LE(c + 20), b = o + 30 + z.readUInt16LE(o + 26) + z.readUInt16LE(o + 28);
  assert.match(inflateRawSync(z.subarray(b, b + n)).toString(), /Müşteri kayıtlarını iki yıl/);
});

test('içe aktarma: ICS, VTT, Meet API JSON, düz metin', async () => {
  const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:x1\r\nSUMMARY:Planlama\\, Q1\r\nDTSTART;TZID=Europe/Istanbul:20270105T100000\r\nDTEND;TZID=Europe/Istanbul:20270105T110000\r\nATTENDEE;CN="Ali Veli":mailto:a@x\r\nDESCRIPTION:https://meet.google.com/abc-defg-hij\r\nRRULE:FREQ=WEEKLY\r\nBEGIN:VALARM\r\nSUMMARY:alarm\r\nEND:VALARM\r\nEND:VEVENT\r\nEND:VCALENDAR';
  const e = parseIcs(ics); assert.equal(e.recurring, 1); assert.equal(e.events[0].starts_at.toISOString(), '2027-01-05T07:00:00.000Z');
  assert.deepEqual([e.events[0].title, e.events[0].participants[0], e.events[0].meet_url], ['Planlama, Q1', 'Ali Veli', 'https://meet.google.com/abc-defg-hij']);
  assert.deepEqual((await t.call('POST', '/api/import/ics', Buffer.from(ics))).body, { added: 1, skipped: 0, recurring: 1 });
  assert.equal((await t.call('POST', '/api/import/ics', Buffer.from(ics))).body.skipped, 1);
  assert.deepEqual(parseTranscript('WEBVTT\n\n00:01.000 --> 00:03.500\n<v Ayşe Demir>Merhaba</v>')[0], { t0: 1, t1: 3.5, name: 'Ayşe Demir', text: 'Merhaba' });
  const j = parseTranscript(JSON.stringify({ transcriptEntries: [{ participant: 'conferenceRecords/a/participants/b', text: 'Selam', startTime: '2027-01-01T10:00:05Z', endTime: '2027-01-01T10:00:07Z' }] }));
  assert.equal(j[0].name, null, 'kaynak kimliğinden isim uydurulmaz');
  assert.equal(parseTranscript('[01:05] Ayşe Demir: Başlayalım')[0].t0, 65);
});

test('GİZLİLİK: onaysız ses, transkript, canlı yakalama ve bot reddedilir', async () => {
  const { id } = (await t.call('POST', '/api/meetings', { title: 'Gizli', starts_at: '2027-02-01T10:00:00Z', ends_at: '2027-02-01T11:00:00Z', meet_url: 'https://meet.google.com/abc-defg-hij', participants: ['Ayşe Demir', 'Ali Veli'] })).body;
  const pcm = Buffer.alloc(64000);
  for (const [u, b] of [['audio', pcm], ['transcript', Buffer.from('Ayşe: x')], ['bot', undefined]]) {
    const r = await t.call('POST', `/api/meetings/${id}/${u}`, b); assert.equal(r.status, 403, u); assert.equal(r.body.code, 'consent_required');
  }
  await assert.rejects(t.app.capture.start(id), /Onay eksik/);
  const p = (await G(`/api/meetings/${id}`)).consent.participants;
  await t.call('POST', `/api/meetings/${id}/consent`, { person_id: p[0].person_id, consent: 'granted' });
  assert.equal((await t.call('POST', `/api/meetings/${id}/audio`, pcm)).status, 403, 'tek eksik onay da yeter');
  await grantAll(t, id);
  assert.equal((await t.call('POST', `/api/meetings/${id}/transcript`, Buffer.from('Ayşe Demir: Raporu yarın göndereceğim.\nYabancı: Merhaba herkese'))).status, 200);
  assert.deepEqual((await G(`/api/meetings/${id}`)).speakers.map((s) => s.name ?? s.label), ['Ayşe Demir', 'Konuşmacı 1']);
  await t.call('POST', `/api/meetings/${id}/participants`, { name: 'Sonradan Gelen' });
  assert.equal((await t.call('POST', `/api/meetings/${id}/audio`, pcm)).status, 403, 'yeni katılımcı onayı düşürür');
});

test('GİZLİLİK: silinen toplantı veritabanı dosyasında iz bırakmaz', async () => {
  const { id } = (await t.call('POST', '/api/meetings', { title: 'Zirkonyumlu toplantı', starts_at: '2027-02-01T10:00:00Z', ends_at: '2027-02-01T11:00:00Z', participants: ['Tekil Kişioğlu'] })).body;
  await grantAll(t, id);
  await t.call('POST', `/api/meetings/${id}/transcript`, Buffer.from('Tekil Kişioğlu: Zirkonyumlu numuneyi yarın göndereceğim.'));
  const has = () => readdirSync(t.dataDir).filter((f) => f.startsWith('pars.db')).some((f) => /zirkonyum|Kişioğlu/i.test(readFileSync(path.join(t.dataDir, f)).toString('utf8')));
  assert.ok(has());
  assert.equal((await t.call('DELETE', `/api/meetings/${id}`)).status, 200);
  assert.ok(!has()); assert.equal((await G('/api/search?q=zirkonyumlu')).results.length, 0);
});

test('GÜVENLİK: oturum, köken, Host, yol kaçışı ve CSP', async () => {
  assert.equal((await fetch(t.base + '/api/meetings')).status, 401);
  assert.equal((await t.call('POST', '/api/meetings', { title: 'x' }, { origin: 'https://evil.example' })).status, 403);
  const raw = (o) => new Promise((r) => http.get({ host: '127.0.0.1', port: t.port, ...o }, (x) => { x.resume(); r(x); }));
  assert.equal((await raw({ path: '/', headers: { host: 'evil.example' } })).statusCode, 421);
  for (const p of ['/../package.json', '/..%2fpackage.json', '/%2e%2e/server/app.js', '/fonts/..%2f..%2fpackage.json']) assert.equal((await raw({ path: p })).statusCode, 404, p);
  const x = await raw({ path: '/' }); assert.match(x.headers['content-security-policy'], /default-src 'self'/); assert.match(x.headers['set-cookie'][0], /HttpOnly; SameSite=Strict/);
  assert.equal(t.app.server.address().address, '127.0.0.1');
  assert.equal((await t.call('PATCH', `/api/meetings/${weekly}`, { meet_url: 'https://meet.google.com.evil.example/abc-defg-hij' })).status, 400);
});
