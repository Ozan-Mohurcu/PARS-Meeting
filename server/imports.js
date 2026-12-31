import { HttpError } from './db.js';
import { findLink } from '../web/platforms.js';

/** ICS takvimi. Yineleme kuralları açılmaz; yalnızca ilk oluşum alınır ve sayısı bildirilir. */
export function parseIcs(text) {
  const lines = String(text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/), out = []; let e = null, recurring = 0, alarm = 0;
  const un = (v) => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
  const zoned = (y, mo, d, h, mi, s, tz) => {
    const utc = Date.UTC(y, mo - 1, d, h, mi, s);
    if (!tz) return new Date(y, mo - 1, d, h, mi, s);
    try {
      const off = (t) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(t).map((x) => [x.type, +x.value])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - t; };
      return new Date(utc - off(utc - off(utc)));
    } catch { return new Date(y, mo - 1, d, h, mi, s); }
  };
  const date = (v, prm) => {
    const m = v.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/); if (!m) return null;
    const [y, mo, d, h, mi, s] = m.slice(1, 7).map((x) => +(x ?? 0));
    if (m[7]) return new Date(Date.UTC(y, mo - 1, d, h, mi, s));
    return zoned(y, mo, d, m[4] ? h : 9, mi, s, m[4] ? prm.match(/TZID="?([^;:"]+)/)?.[1] : null);
  };
  for (const l of lines) {
    const i = l.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/); if (i < 0) continue;
    const [key, v] = [l.slice(0, i), l.slice(i + 1)], name = key.split(';')[0].toUpperCase();
    if (name === 'BEGIN' && v === 'VEVENT') e = { participants: [] };
    else if (name === 'BEGIN' && v === 'VALARM') alarm++;
    else if (name === 'END' && v === 'VALARM') alarm--;
    else if (name === 'END' && v === 'VEVENT') { if (e?.title && e.starts_at) out.push(e); e = null; }
    else if (e && !alarm) {
      if (name === 'SUMMARY') e.title = un(v);
      if (name === 'UID') e.ext_uid = v;
      if (name === 'DTSTART') e.starts_at = date(v, key);
      if (name === 'DTEND') e.ends_at = date(v, key);
      if (name === 'RRULE') recurring++;
      if (name === 'ATTENDEE') { const n = key.match(/CN="?([^";:]+)/)?.[1]; if (n && !n.includes('@')) e.participants.push(n.trim()); }
      const l = !e.meet_url && findLink(un(v)); if (l) { e.meet_url = l.url; e.platform = l.platform; }
    }
  }
  return { events: out, recurring };
}

const sec = (s) => { const p = s.replace(',', '.').split(':').map(Number); return p.reduce((a, b) => a * 60 + b, 0); };
/** Transkript: Meet REST API entries JSON, VTT, SRT veya "[mm:ss] Ad: metin" / "Ad: metin". */
export function parseTranscript(text) {
  const src = String(text).replace(/^\ufeff/, '').trim(); if (!src) throw new HttpError(400, 'Dosya boş');
  if (/^(\{|\[\s*[{\]])/.test(src)) {
    let j; try { j = JSON.parse(src); } catch { throw new HttpError(400, 'JSON okunamadı'); }
    const a = Array.isArray(j) ? j : j.transcriptEntries;
    if (!Array.isArray(a) || !a.length || !a[0].startTime) throw new HttpError(400, 'Meet transcriptEntries biçimi bekleniyordu');
    const z = Math.min(...a.map((x) => Date.parse(x.startTime))), names = j.participants ?? {};
    // "participant" kaynak adıdır (conferenceRecords/x/participants/y). Görünen ad yoksa isim uydurulmaz.
    return a.map((x) => ({ t0: (Date.parse(x.startTime) - z) / 1000, t1: (Date.parse(x.endTime ?? x.startTime) - z) / 1000, name: names[x.participant] ?? null, key: x.participant, text: String(x.text ?? '') })).filter((x) => x.text.trim());
  }
  const out = [], ts = /((?:\d+:)?\d{1,2}:\d{2}[.,]\d{3})\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{3})/;
  if (ts.test(src)) {
    for (const b of src.split(/\r?\n\s*\r?\n/)) {
      const m = b.match(ts); if (!m) continue;
      let body = b.slice(b.indexOf(m[0]) + m[0].length).split(/\r?\n/).slice(1).join(' ').trim();
      const v = body.match(/^<v(?:\.[^ >]+)?\s+([^>]+)>/); body = body.replace(/<[^>]+>/g, '');
      const n = !v && body.match(/^([\p{Lu}][\p{L}.\- ]{1,40}):\s+/u);
      if (n) body = body.slice(n[0].length);
      if (body) out.push({ t0: sec(m[1]), t1: sec(m[2]), name: v?.[1].trim() ?? n?.[1].trim() ?? null, text: body });
    }
    return out;
  }
  let t = 0;
  for (const l of src.split(/\r?\n/)) {
    const m = l.trim().match(/^(?:\[?((?:\d+:)?\d{1,2}:\d{2})\]?\s*)?(?:([\p{Lu}][\p{L}\p{N}.\- ]{1,40}):\s+)?(.+)$/u);
    if (!m || !m[3]) continue;
    if (m[1]) t = sec(m[1]);
    const d = Math.max(1.5, m[3].length / 14);
    out.push({ t0: t, t1: t + d, name: m[2]?.trim() ?? null, text: m[3] }); t += d;
  }
  return out;
}
