import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boot } from '../helpers.js';
import { seedDemo } from '../../server/demo.js';

test('EMA Studio\'nun hazır soruları demo verisinde yanıt bulur; konusu olmayan soru yine uydurmaz', async () => {
  const t = await boot(); seedDemo(t.app.store);
  try {
    const ask = async (question) => (await t.call('POST', '/api/ema/ask', { question })).body;
    const chips = /class: 'chips' \}, \[([^\]]+)\]/.exec(readFileSync(new URL('../../web/studio.js', import.meta.url), 'utf8'))[1].match(/'[^']+'/g).map((x) => x.slice(1, -1));
    assert.equal(chips.length, 4);
    for (const q of chips) { const a = await ask(q); assert.notEqual(a.intent, 'none', q); assert.ok(a.sources.length, q); }
    const d = await ask('Son kararlar neydi?'); assert.equal(d.intent, 'decisions'); assert.match(d.answer, /^Son toplantıda 2 karar var\./); assert.equal(new Set(d.sources.map((s) => s.meeting_id)).size, 1);
    assert.match((await ask('Son toplantıyı özetle')).answer, /^Ürün haftalık, /);
    const one = await ask('Reklam bütçesi hakkında ne karar verildi?'); assert.equal(one.sources.length, 1); assert.match(one.answer, /Reklam bütçesi/);
    assert.equal((await ask('Fiyatlandırma hakkında ne karar verildi?')).intent, 'none');
  } finally { await t.close(); }
});
