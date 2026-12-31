// Türkçe metin yardımcıları: arama katlaması, gövdeleme, sayı ve tarih çözümleme.
const MAP = { ı: 'i', ş: 's', ğ: 'g', ü: 'u', ö: 'o', ç: 'c', â: 'a', î: 'i', û: 'u' };

/** İndeks ve sorgu aynı işlevden geçer; "IŞIK", "ışık" ve "isik" aynı anahtara iner. */
export function fold(s) {
  return String(s ?? '')
    .toLocaleLowerCase('tr')
    .normalize('NFC')
    .replace(/[ışğüöçâîû]/g, (c) => MAP[c])
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
}

const STOP = new Set(
  ('ve veya ile ama fakat ancak bir bu su o da de ki mi mu ne icin gibi kadar daha cok en her sey olan olarak ben sen biz siz onlar ' +
    'bunu sunu onu buna suna ona var yok evet hayir tamam peki yani iste simdi sonra once zaman artik bile hem ya diye degil olsun oldu ' +
    'olur olacak arkadaslar bey hanim kim nerede neden nasil hangi hakkinda ilgili uzerine lutfen kac nedir neler neydi kimin kimde ' +
    'dedi demisti soyledi konustu konusu konusunda konuyu toplanti toplantida toplantisi toplantisinda gun gunu hafta')
    .split(' '),
);

export const tokens = (s) => fold(s).match(/[\p{L}\p{N}]+/gu) ?? [];
/** Sondan eklemeli yapı için kaba ama öngörülebilir gövde: ilk beş harf. */
export const stem = (t) => (t.length > 5 ? t.slice(0, 5) : t);
export const stems = (s) => [...new Set(tokens(s).filter((t) => t.length > 2 && !STOP.has(t)).map(stem))];
export const overlap = (a, b) => {
  const B = new Set(stems(b));
  return stems(a).filter((x) => B.has(x));
};

/** Kullanıcı sorgusunu güvenli bir FTS5 ifadesine çevirir (operatör enjeksiyonu yok). */
export function ftsQuery(q, mode = 'AND') {
  const t = tokens(q).filter((x) => x.length > 1);
  const useful = t.filter((x) => !STOP.has(x));
  const list = (useful.length ? useful : t).slice(0, 12);
  return list.map((x) => `"${mode === 'OR' ? stem(x) : x}"*`).join(` ${mode} `);
}

export const sentences = (s) =>
  String(s)
    .split(/(?<=[.!?…])\s+/u)
    .map((x) => x.trim())
    .filter(Boolean);

const MONTHS = ['ocak', 'subat', 'mart', 'nisan', 'mayis', 'haziran', 'temmuz', 'agustos', 'eylul', 'ekim', 'kasim', 'aralik'];
const DAYS = ['pazar', 'pazartesi', 'sali', 'carsamba', 'persembe', 'cuma', 'cumartesi'];
const ONES = { bir: 1, iki: 2, uc: 3, dort: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9 };
const TENS = { on: 10, yirmi: 20, otuz: 30 };

// "ayın on beşine kadar", "ayın 20'sinde", "on beşine kadar" → ayın günü. Sayı adları ekleriyle birlikte gelir.
const NTH = { bir: 1, iki: 2, uc: 3, dor: 4, bes: 5, alt: 6, yed: 7, sek: 8, dok: 9 };
const NTH_WORD = '(?:birin?|ikisin?|ucun?|dordun?|besin?|altisin?|yedisin?|sekizin?|dokuzun?)[aeiu]?(?:d[ae]n?)?';
const NTH_RX = [
  new RegExp(`\\bayin (?:(\\d{1,2})(?:['’ ]?(?:in|un|sin|i|u|si)[ae]?(?:d[ae])?)?|(on|yirmi|otuz) (${NTH_WORD})|(on|yirmi|otuz)(?:un|sin|u|si)[ae]?(?:d[ae])?|(${NTH_WORD}))(?![\\p{L}])`, 'u'),
  new RegExp(`\\b(\\d{1,2})['’](?:in|un|sin)[ae] kadar`), new RegExp(`()\\b(on|yirmi) (${NTH_WORD}) kadar`),
];
function dayOfMonth(f, b) {
  for (const rx of NTH_RX) {
    const m = f.match(rx); if (!m) continue;
    if (/^\s*(once|onceki)/.test(f.slice(m.index + m[0].length)) || /d[ae]n$/.test(m[0])) return null;
    const one = m[3] ?? m[5], n = m[1] ? +m[1] : (TENS[m[2] ?? m[4]] ?? 0) + (one ? NTH[one.slice(0, 3)] ?? NTH[one.slice(0, 2)] : 0);
    let d = new Date(b.getFullYear(), b.getMonth(), n);
    if (iso(d) < iso(b)) d = new Date(b.getFullYear(), b.getMonth() + 1, n);
    return n && d.getDate() === n ? { date: iso(d), text: m[0].trim() } : null;
  }
  return null;
}

export const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

function wordsToDigits(f) {
  return f
    .replace(/\b(on|yirmi|otuz)\s+(bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz)\b/g, (_, a, b) => TENS[a] + ONES[b])
    .replace(/\b(yirmi|otuz)\b/g, (_, a) => TENS[a])
    .replace(/\bon\b(?=\s+(gun|hafta|ocak|subat|mart|nisan|mayis|haziran|temmuz|agustos|eylul|ekim|kasim|aralik))/g, '10')
    .replace(/\b(bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz)\b(?=\s+(gun|hafta|ocak|subat|mart|nisan|mayis|haziran|temmuz|agustos|eylul|ekim|kasim|aralik))/g, (_, a) => ONES[a]);
}

/** Cümledeki vadeyi toplantı gününe göre çözer. Emin olunamayan ifade null döner; tarih uydurulmaz. */
export function parseDue(text, base) {
  const f = wordsToDigits(fold(text));
  const b = new Date(base);
  const hit = (d, m) => ({ date: iso(d), text: m });
  let m;
  if ((m = f.match(/\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/))) {
    const d = new Date(+m[3], +m[2] - 1, +m[1]);
    return d.getMonth() === +m[2] - 1 ? hit(d, m[0]) : null;
  }
  if ((m = f.match(new RegExp(`\\b(\\d{1,2})\\s+(${MONTHS.join('|')})[a-z]*(?:\\s+(20\\d\\d))?`)))) {
    const mo = MONTHS.indexOf(m[2]);
    let d = new Date(m[3] ? +m[3] : b.getFullYear(), mo, +m[1]);
    if (d.getMonth() !== mo) return null;
    if (!m[3] && d < addDays(b, -30)) d = new Date(b.getFullYear() + 1, mo, +m[1]);
    return hit(d, m[0]);
  }
  if ((m = dayOfMonth(fold(text), b))) return m;
  if ((m = f.match(/\b(\d{1,2})\s+gun\s+(icinde|sonra|icerisinde)/))) return hit(addDays(b, +m[1]), m[0]);
  if ((m = f.match(/\b(\d{1,2})\s+hafta\s+(icinde|sonra|icerisinde)/))) return hit(addDays(b, 7 * m[1]), m[0]);
  if ((m = f.match(/\b(?:(haftaya|gelecek hafta|onumuzdeki hafta|bu hafta|onumuzdeki)\s+)?(pazartesi|sali|carsamba|persembe|cumartesi|cuma|pazar)(?:ye|ya|yi|nin|den|dan)?\b(?!\s+toplanti)/))) {
    const k = DAYS.indexOf(m[2]);
    let n = (k - b.getDay() + 7) % 7 || 7;
    if (/haftaya|gelecek hafta|onumuzdeki hafta/.test(m[1] ?? '')) {
      const toMonday = (8 - b.getDay()) % 7 || 7;
      n = toMonday + ((k + 6) % 7);
    }
    return hit(addDays(b, n), m[0].trim());
  }
  if ((m = f.match(/\bobur gun\b/))) return hit(addDays(b, 2), m[0]);
  if ((m = f.match(/\byarin(a)?\b/))) return hit(addDays(b, 1), m[0]);
  if ((m = f.match(/\bbugun\b/))) return hit(b, m[0]);
  if ((m = f.match(/\bhafta sonu(na|nda)?\b/))) return hit(addDays(b, (7 - b.getDay()) % 7 || 7), m[0]);
  if ((m = f.match(/\bay sonu(na|nda)?\b|\bayin sonuna\b/))) return hit(new Date(b.getFullYear(), b.getMonth() + 1, 0), m[0]);
  return null;
}
