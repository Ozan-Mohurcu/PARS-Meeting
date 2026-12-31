import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { boot, grantAll } from '../helpers.js';
import { scan } from '../../scripts/scan.js';

const ex = (f) => readFileSync(new URL(`../../examples/${f}`, import.meta.url));
test('örnek takvim ve transkript modelsiz çalışır; kişisel veri taşımaz', async (c) => {
  const t = await boot(); c.after(() => t.close());
  assert.equal((await t.call('POST', '/api/import/ics', ex('ornek-takvim.ics'))).body.added, 1);
  const id = t.app.store.get('SELECT id FROM meetings').id; assert.equal((await t.call('GET', `/api/meetings/${id}`)).body.consent.participants.length, 4);
  assert.equal((await t.call('POST', `/api/meetings/${id}/transcript`, ex('ornek-toplanti.vtt'))).status, 403, 'onaysız alınmaz');
  await grantAll(t, id); assert.equal((await t.call('POST', `/api/meetings/${id}/transcript`, ex('ornek-toplanti.vtt'))).status, 200);
  const d = (await t.call('GET', `/api/meetings/${id}`)).body;
  assert.equal(d.segments.length, 9); assert.equal(d.decisions.length, 1); assert.deepEqual(d.tasks.map((k) => k.assignee).sort(), ['Can Yıldız', 'Mehmet Kaya', 'Zeynep Arslan']);
  for (const f of readdirSync(new URL('../../examples/', import.meta.url))) assert.deepEqual(scan(ex(f).toString('utf8')), [], f);
});

test('yayın taraması sırları türüyle bulur, yer tutucuları bulgu saymaz', () => {
  const at = '@', key = ['gh', 'p_'].join('') + 'A'.repeat(30);
  assert.deepEqual(scan(`kişi${at}ornek.com`.replace('ş', 's')), ['e-posta']); assert.deepEqual(scan(key), ['jeton']); assert.deepEqual(scan(['C:', 'Users', 'birisi', 'x'].join('\\')), ['kişisel yol']);
  assert.deepEqual(scan('https://meet.google.com/abc-defg-hij C:\\Users\\<ad>\\AppData'), []);
  const id = '98765' + '43210'; assert.deepEqual(scan(`https://us02web.zoom.us/j/${id}?pwd=x`), ['gerçek Zoom numarası']); assert.deepEqual(scan(`https://teams.live.com/meet/${id}123`), ['gerçek Teams numarası']); assert.deepEqual(scan('teams.microsoft.com/l/meetup-join/19%3ameeting_' + 'Zz9'.repeat(8)), ['gerçek Teams bağlantısı']);
  assert.deepEqual(scan('https://zoom.us/j/12345678901 https://teams.live.com/meet/9345678901234?p=x'), []);
});
