import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripEcho } from '../../server/echo.js';
const at = (s, t0, step = 0.4) => s.split(' ').map((text, i) => ({ text, start: t0 + i * step, end: t0 + i * step + 0.3 })), txt = (r) => r.words.map((w) => w.text).join(' ');
const EMA = 'Mehmet Kaya bildirim izinleri hatasını cuma gününe kadar düzeltecek.', play = [{ text: EMA, t0: 1, t1: 6 }];

test('yalnız EMA: hepsi atılır, aralık sessizlenir', () => {
  const r = stripEcho(at('Mehmet Kaya bildirim izinleri hatasını cuma gününe kadar düzeltecek.', 1.1), play);
  assert.equal(txt(r), ''); assert.deepEqual(r.muted, [{ t0: 1, t1: 6 }]);
});
test('EMA ile iç içe insan sözü kalır, ses sessizlenmez', () => {
  const r = stripEcho([...at('Mehmet Kaya bildirim', 1.1), ...at('bence bu tarihi yeniden konuşalım', 2.4), ...at('gününe kadar düzeltecek.', 4.6)], play);
  assert.equal(txt(r), 'bence bu tarihi yeniden konuşalım'); assert.deepEqual(r.muted, []);
});
test('EMA hiç duyulmazsa insan sözü aynen kalır; pencere dışındaki aynı cümle insanındır', () => {
  assert.equal(txt(stripEcho(at('evet doğru cuma günü bakalım', 2), play)), 'evet doğru cuma günü bakalım');
  assert.equal(stripEcho(at(EMA, 20), play).dropped, 0);
});
test('hafif yanlış duyulan EMA sözcüğü de süzülür; oynatma yoksa hiçbir şey değişmez', () => {
  assert.equal(txt(stripEcho(at('Mehmet Kaya bildirimi izinler hatasını cuma günene kadar düzeltecek', 1.1), play)), '');
  const w = at('merhaba arkadaşlar', 0); assert.deepEqual(stripEcho(w, []).words, w);
});
