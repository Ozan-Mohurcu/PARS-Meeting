import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ROOT } from '../../server/config.js';
import { MISSING, Tts, spoken } from '../../server/tts.js';
import { boot } from '../helpers.js';

test('İngilizce adlar Türkçe okunuşuna çevrilir, benzer sözcükler korunur', () => {
  assert.equal(spoken("Google Meet, Teams ya da Zoom."), 'Google mit, tims ya da Zoom.');
  assert.equal(spoken("PARS Meeting'i Meet'te açın, Teams’e geçin."), "PARS mitingi mitte açın, timse geçin.");
  assert.equal(spoken('Metin, meetup ve steams kalır; 15:00 de kalır.'), 'Metin, meetup ve steams kalır; 15:00 de kalır.');
});

test('ses motoru kurulu değilse açık hata verilir, başka sese geçilmez', async () => {
  class Yok extends Tts { available() { return false; } }
  const t = await boot({ tts: new Yok() });
  try {
    assert.equal((await t.call('GET', '/api/state')).body.tts, false);
    const r = await t.call('POST', '/api/ema/say', { text: 'Merhaba.' });
    assert.equal(r.status, 503); assert.equal(r.body.error, MISSING); assert.match(MISSING, /npm run setup:ses/);
    assert.equal((await t.call('POST', '/api/ema/ask', { question: 'Sıradaki toplantı ne zaman?', voice: true })).status, 200, 'yazılı yanıt sürer');
  } finally { await t.close(); }
  for (const d of ['server', 'web']) for (const f of readdirSync(path.join(ROOT, d)).filter((x) => /\.(js|py)$/.test(x))) assert.doesNotMatch(readFileSync(path.join(ROOT, d, f), 'utf8'), /SpeechSynthe|speechSynthesis|OneCore|Tolga|Emel/, `${d}/${f}`);
});

test('EMA Lightning: aynı metin aynı sesi verir, hız ve örnekleme doğru, kırpılma yok', { skip: !new Tts().available() && 'ses motoru kurulu değil' }, async () => {
  const tts = new Tts(), text = '4 Ocak Pazartesi saat 15:00.';
  try {
    const [a, b, hi] = [await tts.say(text, 1, 16000), await tts.say(text, 1, 16000), await tts.say(text)];
    assert.match(tts.voice, /^EMA Lightning/); assert.deepEqual(a, b);
    assert.equal(a.readUInt32LE(24), 16000); assert.equal(hi.readUInt32LE(24), 48000);
    const sec = (a.length - 44) / 32000; assert.ok(sec > 1.2 && sec < 5, `${sec} sn`); assert.ok(Math.abs((hi.length - 44) / 96000 - sec) < 0.01);
    let peak = 0; for (let i = 44; i < hi.length; i += 2) peak = Math.max(peak, Math.abs(hi.readInt16LE(i)) / 32768); assert.ok(peak > 0.3 && peak <= 0.9, `tepe ${peak}`);
    tts.stop(); assert.ok((await tts.say('Yeniden.', 1, 16000)).length > 1000, 'kapandıktan sonra yeniden açılır');
  } finally { tts.stop(); }
});
