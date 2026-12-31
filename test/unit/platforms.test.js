import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findLink, parseLink } from '../../web/platforms.js';

const T = '11111111-2222-3333-4444-555555555555', O = '66666666-7777-8888-9999-000000000000', ctx = (o = { Tid: T, Oid: O }) => encodeURIComponent(JSON.stringify(o));
const THREAD = '19%3ameeting_AbC-123_x%40thread.v2', LONG = `https://teams.microsoft.com/l/meetup-join/${THREAD}/0?context=${ctx()}`;
const url = (x) => parseLink(x)?.url, no = (list) => { for (const x of list) assert.equal(parseLink(x), null, x); };

test('Google Meet: geçerli bağlantı sadeleşir, gerisi reddedilir', () => {
  assert.deepEqual(parseLink(' https://meet.google.com/abc-defg-hij?authuser=1&hs=122#x '), { platform: 'meet', url: 'https://meet.google.com/abc-defg-hij' });
  assert.equal(url('HTTPS://MEET.GOOGLE.COM/abc-defg-hij/'), 'https://meet.google.com/abc-defg-hij');
  no(['https://meet.google.com/', 'https://meet.google.com/abcdefghij', 'https://meet.google.com/new', 'https://meet.google.com.evil.example/abc-defg-hij', 'https://meet.google.co/abc-defg-hij', 'https://xmeet.google.com/abc-defg-hij', 'https://google.com/abc-defg-hij']);
});

test('Zoom: resmi alan adları ve toplantı yolları; yalnızca pwd ve tk kalır', () => {
  assert.deepEqual(parseLink('https://zoom.us/j/5551112222'), { platform: 'zoom', url: 'https://zoom.us/j/5551112222' });
  assert.equal(url('https://us02web.zoom.us/j/12345678901?pwd=Ornek.1&utm_source=x#success'), 'https://us02web.zoom.us/j/12345678901?pwd=Ornek.1');
  assert.equal(url('https://ornek-sirket.zoom.com/j/123456789'), 'https://ornek-sirket.zoom.com/j/123456789');
  assert.equal(url('https://app.zoom.us/wc/12345678901/join?pwd=a'), 'https://zoom.us/j/12345678901?pwd=a');
  assert.equal(url('https://zoom.us/wc/join/12345678901'), 'https://zoom.us/j/12345678901');
  assert.equal(url('https://zoom.us/my/ornek.oda'), 'https://zoom.us/my/ornek.oda');
  assert.equal(url('https://zoom.us/j/12345678901?pwd=a&pwd=b'), 'https://zoom.us/j/12345678901', 'yinelenen parola alınmaz');
  no(['https://zoom.us/', 'https://zoom.us/j/12345678', 'https://zoom.us/j/123456789012', 'https://zoom.us/j/12345678901/x', 'https://zoom.us/s/12345678901', 'https://zoom.us/signin', 'https://zoom.us/rec/share/abc', 'https://zoom.us/my/abc',
    'https://zoom.us.evil.example/j/12345678901', 'https://evilzoom.us/j/12345678901', 'https://zoom-us.example/j/12345678901', 'https://zoom.uk/j/12345678901', 'https://zoomgov.com.example/j/12345678901', 'https://zооm.us/j/12345678901', 'https://zoom.us./j/12345678901']);
});

test('Teams: iş ve kişisel bağlantılar; bağlamdan yalnızca kimlikler kalır', () => {
  const r = parseLink(`https://teams.microsoft.com/l/meetup-join/${THREAD}/0?context=${ctx({ Tid: T, Oid: O, not: 'gizli' })}&anon=true`);
  assert.equal(r.platform, 'teams'); assert.ok(!r.url.includes('gizli') && !r.url.includes('anon')); assert.deepEqual(JSON.parse(new URL(r.url).searchParams.get('context')), { Tid: T, Oid: O }); assert.equal(parseLink(r.url).url, r.url, 'yeniden okununca değişmez');
  assert.equal(parseLink(LONG.replace('teams.microsoft.com', 'teams.cloud.microsoft')).platform, 'teams');
  assert.equal(url('https://teams.microsoft.com/meet/2345678901234?p=Ornek123&x=1'), 'https://teams.microsoft.com/meet/2345678901234?p=Ornek123');
  assert.deepEqual(parseLink('https://teams.live.com/meet/9345678901234?p=Ornek123'), { platform: 'teams', url: 'https://teams.live.com/meet/9345678901234?p=Ornek123' });
  no(['https://teams.microsoft.com/', 'https://teams.microsoft.com/l/channel/19%3aabc%40thread.tacv2/Genel', 'https://teams.microsoft.com/l/chat/0/0?users=a@b.c', `https://teams.microsoft.com/l/meetup-join/${THREAD}/0`, `https://teams.microsoft.com/l/meetup-join/${THREAD}/0?context=%7B%7D`, `https://teams.microsoft.com/l/meetup-join/..%2f..%2fevil/0?context=${ctx()}`, `https://teams.live.com/l/meetup-join/${THREAD}/0?context=${ctx()}`,
    LONG.replace('teams.microsoft.com', 'teams.microsoft.com.evil.example'), LONG.replace('teams.microsoft.com', 'teams-microsoft.com'), LONG.replace('teams.microsoft.com', 'teams.rnicrosoft.com'), LONG.replace('teams.microsoft.com', 'evil.teams.microsoft.com'), 'https://teams.live.com.evil.example/meet/9345678901234', 'https://teams.microsoft.com/meet/abc']);
});

test('Her platformda: http, kullanıcı bilgisi, port, ters eğik çizgi, boşluk ve başka şema reddedilir', () => {
  for (const [host, rest] of [['meet.google.com', '/abc-defg-hij'], ['zoom.us', '/j/12345678901'], ['teams.live.com', '/meet/9345678901234']]) {
    assert.ok(parseLink(`https://${host}${rest}`));
    no([`http://${host}${rest}`, `https://kisi:parola@${host}${rest}`, `https://kisi@${host}${rest}`, `https://@${host}${rest}`, `https://${host}@evil.example${rest}`, `https://${host}:8443${rest}`, `https://${host}\\@evil.example${rest}`, `https://evil.example/https://${host}${rest}`, `https://evil.example/?u=https://${host}${rest}`, `https://evil.example#${host}${rest}`, `//${host}${rest}`, `${host}${rest}`, `javascript:location='https://${host}${rest}'`, `https://${host}${rest} x`, `https:/${host}${rest}`, `https://${host}/%2e%2e${rest}%00`]);
  }
  no(['', null, undefined, {}, 'https://', `https://zoom.us/j/12345678901?pwd=${'a'.repeat(3000)}`]);
});

test('Takvim metninden ilk geçerli bağlantı bulunur; yönlendirme ve benzer adres atlanır', () => {
  assert.equal(findLink('Yardım: https://zoom.us.evil.example/j/12345678901\nKatıl: <https://zoom.us/j/12345678901?pwd=a>.').url, 'https://zoom.us/j/12345678901?pwd=a');
  assert.equal(findLink(`Teams toplantısı (${LONG}).`).platform, 'teams');
  assert.equal(findLink('https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fzoom.us%2Fj%2F12345678901'), null);
  assert.equal(findLink('bağlantı yok'), null);
});
