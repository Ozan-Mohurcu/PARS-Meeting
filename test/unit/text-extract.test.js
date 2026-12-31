import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fold, ftsQuery, parseDue, iso } from '../../server/text.js';
import { extract } from '../../server/extract.js';
import { WEEKLY } from '../../server/demo.js';

test('Türkçe katlama: ı/i, ş, ğ, birleşik işaretler aynı anahtara iner', () => {
  for (const [a, b] of [['IŞIK', 'ışık'], ['ışık', 'isik'], ['İstanbul', 'istanbul'], ['ılık', 'ilik'], ['ŞİRKET', 'sirket'], ['i\u0307ş', 'iş'], ['ç', 'c\u0327']]) assert.equal(fold(a), fold(b));
});
test('FTS sorgusu operatör enjeksiyonuna kapalı', () => {
  assert.equal(ftsQuery('panel" OR 1 NEAR('), '"panel"* AND "or"* AND "near"*');
  assert.equal(ftsQuery('  "*() '), '');
});
test('vade çözümleme (2026-12-31 perşembe)', () => {
  const b = new Date(2026, 11, 31, 10);
  const D = { 'cuma gününe kadar': '2027-01-01', 'yarına yetişir': '2027-01-01', 'haftaya salıya kadar': '2027-01-05', 'gelecek hafta pazartesiye kadar': '2027-01-04', '15 Ocak\'a kadar': '2027-01-15',
    'on beş Ocak': '2027-01-15', 'üç gün içinde': '2027-01-03', 'iki hafta içinde': '2027-01-14', '10 gün içinde': '2027-01-10', 'ay sonuna': '2026-12-31', '05.02.2027': '2027-02-05', 'perşembeye kadar': '2027-01-07', 'pazartesiye': '2027-01-04', '31 Şubat': null, 'yakında bakarız': null, 'en kısa sürede': null, 'cumhuriyet': null };
  for (const [s, d] of Object.entries(D)) assert.equal(parseDue(s, b)?.date ?? null, d, s);
  assert.equal(iso(new Date(2027, 0, 5)), '2027-01-05');
});

const people = [{ id: 1, name: 'Ayşe Demir' }, { id: 2, name: 'Mehmet Kaya' }, { id: 3, name: 'Zeynep Arslan' }, { id: 4, name: 'Can Yıldız' }];
const who = { a: 1, m: 2, z: 3, c: 4 };
const seg = (l) => l.map(([w, text], i) => ({ id: i + 1, t0: i * 5, text, speaker_person_id: who[w] ?? null, speaker_label: w }));
const base = new Date(2026, 11, 31, 10);

test('demo toplantısı: konu, karar, iş, sorumlu, vade ve bağımlılık', () => {
  const r = extract(seg(WEEKLY), people, base);
  assert.deepEqual(r.topics.map((t) => t.title), ['Müşteri paneli yenilemesi', 'Veri saklama politikası', 'Deneme süresi']);
  assert.equal(r.decisions.length, 2);
  assert.ok(!r.decisions.some((d) => /henüz/.test(d.text)), 'alınmamış karar listelenmez');
  assert.deepEqual(r.tasks.map((t) => [t.assignee_id, t.due]), [[4, '2027-01-06'], [2, '2027-01-10'], [2, null], [3, '2027-01-01'], [3, '2027-01-04']]);
  assert.equal(r.links.length, 1);
  assert.deepEqual([r.links[0].src, r.links[0].dst], ['k0', 'k1']);
  for (const x of [...r.topics, ...r.decisions, ...r.tasks, ...r.links]) assert.ok(x.segment_id, 'kanıtsız kayıt yok');
});
test('uydurma yok: sıradan konuşma, olumsuz, soru ve yönelme hali iş üretmez', () => {
  const r = extract(seg([['a', 'Bugün hava çok güzel, yarın yağmur yağacak.'], ['m', 'Bunu bu hafta yapmayacağım.'], ['z', 'Sizce karar verdik mi?'], ['a', 'Raporu kim hazırlayacak?'], ['x', 'Teşekkür ederim.'], ['m', 'Bu konuda karar veremedik.']]), people, base);
  assert.deepEqual([r.topics.length, r.decisions.length, r.tasks.length, r.links.length], [0, 0, 0, 0]);
  const y = extract(seg([['m', "Ayşe'ye raporu yarın göndereceğim."]]), people, base);
  assert.equal(y.tasks[0].assignee_id, 2);
});
test('tanınmayan konuşmacı isimlendirilmez', () => {
  const r = extract([{ id: 1, t0: 0, text: 'Sunumu yarın hazırlayacağım.', speaker_person_id: null, speaker_label: 'Konuşmacı 2' }], people, base);
  assert.deepEqual([r.tasks[0].assignee_id, r.tasks[0].assignee_label], [null, 'Konuşmacı 2']);
});

test('ayın gününü çözer, belirsizse uydurmaz', async () => {
  const { parseDue } = await import('../../server/text.js'), b = '2026-11-10T10:00:00+03:00', d = (s) => parseDue(s, b)?.date ?? null;
  assert.equal(d('ayın on beşine kadar otur, teklif al'), '2026-11-15');
  assert.equal(d("ayın 20'sinde teslim"), '2026-11-20');
  assert.equal(d('ayın yirmi beşine kadar veririm'), '2026-11-25');
  assert.equal(d('ayın üçünde öderiz'), '2026-12-03');
  assert.equal(d('on beşine kadar kapansın'), '2026-11-15');
  assert.equal(d('ayın yirmi sekizinden önce'), null);
  assert.equal(d('on beş kişi geldi'), null);
});
test('emir kipi, geniş zaman, sahipsiz iş ve hüküm cümlesi', async () => {
  const { extract } = await import('../../server/extract.js'), P = [{ id: 1, name: 'Koray Tan' }, { id: 2, name: 'Ece Su' }];
  const x = (text) => extract([{ id: 9, speaker_person_id: 2, speaker_label: 'Ece Su', t0: 0, text }], P, '2026-11-10T10:00:00+03:00');
  const t = (s) => x(s).tasks.map((k) => [k.assignee_id, k.due]);
  assert.deepEqual(t('Koray, faturaları cumaya kadar gönder.'), [[1, '2026-11-13']]);
  assert.deepEqual(t('Listeyi yarın ben çıkarırım.'), [[2, '2026-11-11']]);
  assert.deepEqual(t('Birinin elektrikçiyi araması lazım.'), [[null, null]]);
  assert.deepEqual(t('Koray dün faturaları gönderdi.'), []);
  assert.deepEqual(t('Yok yok buradayım, asansörü bekledim.'), []);
  assert.deepEqual(t('Onu bugün ben kontrol edeyim.'), [[2, '2026-11-10']]);
  assert.deepEqual(t('Bildirim ekranı bitti, testleri geçti.'), []);
  assert.equal(x('O zaman teslimatı pazartesiye alıyoruz.').decisions.length, 1);
  assert.equal(x('Hâlâ tedarikçiden cevap bekliyoruz.').decisions.length, 0);
  assert.equal(x('Fiyatı artırsak mı acaba?').decisions.length, 0);
});
