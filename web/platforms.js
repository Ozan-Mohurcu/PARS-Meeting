// Toplantı platformları. Sunucu ve arayüz aynı kuralı kullanır; ağa çıkmaz, bağlantıyı hiçbir yere yazmaz.
// İzin listesi dardır: yalnızca bilinen alan adı + bilinen yol. Bağlantı yeniden kurulur, tanınmayan parametre atılır.
const HINT = {
  meet: 'Toplantıya Chrome ya da Edge sekmesinde katılın.',
  zoom: 'Açılan sayfada "Join from your browser" (Tarayıcınızdan katılın) seçeneğini kullanın; masaüstü uygulamasının sesi sekme paylaşımıyla alınamaz. Seçenek yoksa toplantı sahibi web katılımını kapatmıştır ya da toplantı uçtan uca şifrelidir.',
  teams: 'Açılan sayfada "Continue on this browser" (Bu tarayıcıda devam et) seçeneğini kullanın; masaüstü uygulamasının sesi sekme paylaşımıyla alınamaz. Kuruluş, hesapsız katılımı kapatmış ya da doğrulama istiyor olabilir.',
};
export const PLATFORMS = { meet: { name: 'Google Meet', short: 'Meet', hint: HINT.meet }, zoom: { name: 'Zoom', short: 'Zoom', hint: HINT.zoom }, teams: { name: 'Microsoft Teams', short: 'Teams', hint: HINT.teams } };
export const platformName = (p) => PLATFORMS[p]?.name ?? 'Diğer';

const GUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const query = (o) => { const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v)).toString(); return s ? `?${s}` : ''; };
const only = (u, k, rx) => { const v = u.searchParams.getAll(k); return v.length === 1 && rx.test(v[0]) ? v[0] : null; };

function meet(u) {
  if (u.hostname !== 'meet.google.com') return null;
  const m = /^\/([a-z]{3}-[a-z]{4}-[a-z]{3})\/?$/.exec(u.pathname);
  return m && `https://meet.google.com/${m[1]}`;
}
function zoom(u) {
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){0,3}zoom\.(?:us|com)$/.test(u.hostname)) return null;
  const q = query({ pwd: only(u, 'pwd', /^[\w.-]{1,128}$/), tk: only(u, 'tk', /^[\w.-]{1,512}$/) });
  let m = /^\/(?:j|wc\/join)\/(\d{9,11})\/?$/.exec(u.pathname) ?? /^\/wc\/(\d{9,11})\/join\/?$/.exec(u.pathname);
  // app.zoom.us yalnızca web istemcisidir; davet sayfası ana alan adındadır.
  if (m) return `https://${u.hostname === 'app.zoom.us' ? 'zoom.us' : u.hostname}/j/${m[1]}${q}`;
  m = /^\/my\/([a-z][a-z0-9.]{4,39})\/?$/i.exec(u.pathname);
  return m && `https://${u.hostname}/my/${m[1]}${q}`;
}
function teams(u) {
  const home = u.hostname === 'teams.live.com', work = ['teams.microsoft.com', 'teams.cloud.microsoft'].includes(u.hostname);
  if (!home && !work) return null;
  const s = /^\/meet\/(\d{9,16})\/?$/.exec(u.pathname);
  if (s) return `https://${u.hostname}/meet/${s[1]}${query({ p: only(u, 'p', /^[\w-]{1,64}$/) })}`;
  const l = work && /^\/l\/meetup-join\/([^/]{1,300})\/(\d{1,20})\/?$/.exec(u.pathname); if (!l) return null;
  let thread, c; try { thread = decodeURIComponent(l[1]); c = JSON.parse(u.searchParams.get('context') ?? ''); } catch { return null; }
  if (!/^19:[\w-]{1,200}@thread\.(?:v2|skype|tacv2)$/.test(thread) || !GUID.test(c?.Tid) || !GUID.test(c?.Oid)) return null;
  const ctx = { Tid: c.Tid, Oid: c.Oid, ...(/^\d{1,20}$/.test(c.MessageId ?? '') ? { MessageId: c.MessageId } : {}) };
  return `https://${u.hostname}/l/meetup-join/${encodeURIComponent(thread)}/${l[2]}?context=${encodeURIComponent(JSON.stringify(ctx))}`;
}
const ADAPTERS = { meet, zoom, teams };

/** Toplantı bağlantısını tanır: { platform, url } ya da null. url yeniden kurulmuş, temiz adrestir. */
export function parseLink(raw) {
  const s = String(raw ?? '').trim();
  if (s.length > 2048 || !/^https:\/\/[^/?#\\@\s]+\/[^\s\\]*$/i.test(s) || /[\u0000-\u001f\u007f]/.test(s)) return null; // http, kullanıcı bilgisi, ters eğik çizgi, boşluk
  let u; try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  for (const [platform, f] of Object.entries(ADAPTERS)) { const url = f(u); if (url) return { platform, url }; }
  return null;
}
export const LINK_ERROR = 'Bağlantı tanınmadı. Google Meet, Zoom (zoom.us/j/…) ya da Teams (teams.microsoft.com, teams.live.com) davetindeki https bağlantısını olduğu gibi yapıştırın.';

/** Serbest metinden (takvim açıklaması gibi) ilk geçerli toplantı bağlantısı. */
export function findLink(text) {
  for (const x of String(text ?? '').slice(0, 20_000).match(/https:\/\/[^\s<>"'\\]+/gi) ?? []) { const r = parseLink(x) ?? parseLink(x.replace(/[).,;\]>]+$/, '')); if (r) return r; }
  return null;
}
/** Toplantı sohbetine yapıştırılacak bilgilendirme. */
export const notice = (title) => `Bilgilendirme: "${title}" toplantısının sesini PARS Meeting ile kaydedip yazıya dökmek istiyorum. Ses ve metin yalnızca benim bilgisayarımda işlenir, buluta gönderilmez. Kabul ediyorsanız lütfen "onaylıyorum" yazın. Onay vermeyen biri olursa kaydı başlatmam; fikrinizi değiştirirseniz söyleyin, durdururum.`;
