// EMA: yerel kayıtlardan kaynaklı yanıt. Kaynağı olmayan cümle kurmaz.
import { fold, stems, tokens } from './text.js';
import { PLATFORMS } from '../web/platforms.js';

const T = { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
export const trDate = (s) => new Date(s.length === 10 ? `${s}T12:00` : s).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long', ...T });
export const trTime = (s) => new Date(s).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', ...T });
export const clock = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const day = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dot = (s) => (/[.!?…]$/.test(s) ? s : `${s}.`);

export function ask(store, question, now = new Date()) {
  const q = String(question ?? '').trim().slice(0, 500);
  const f = fold(q), today = day(now);
  const sources = [];
  const cite = (x) => {
    const at = sources.findIndex((s) => s.kind === x.kind && s.id === x.id);
    if (at >= 0) return at + 1;
    sources.push({ kind: x.kind, id: x.id, meeting_id: x.meeting_id, meeting: x.meeting, starts_at: x.starts_at ?? x.meeting_at, segment_id: x.segment_id ?? null, t0: x.t0 ?? null, speaker: x.speaker ?? null, quote: x.quote ?? x.text, status: x.status ?? null });
    return sources.length;
  };
  const done = (lines, intent) => ({ question: q, answer: lines.join('\n'), spoken: lines.join(' ').replace(/\s*\[\d+\]/g, ''), sources, intent, mode: 'retrieval' });
  const none = (m = 'Kayıtlarda bununla ilgili bir şey bulamadım.') => done([m], 'none');
  if (!stems(q).length && !/toplanti|karar|\bis(ler|im|i)?\b/.test(f)) return none('Neyi aramamı istediğinizi anlayamadım.');

  const person = store.all('SELECT id, name FROM people').find((p) => tokens(q).some((t) => { const n = fold(p.name).split(' ')[0]; return t === n || (n.length > 2 && t.startsWith(n) && t.length - n.length <= 4 && /'|’/.test(q)); }));
  // "Zoom toplantısında", "Teams'te": yalnızca o platformun kayıtları. "Teams lisansı" gibi konular süzgeç sayılmaz.
  const at = /\b(meet|zoom|teams)(?:['’]?\w{0,4})?\s+(?:toplanti|gorusme|kayit)|\b(meet|zoom|teams)['’](?:da|de|ta|te)\b/.exec(f), platform = at && (at[1] ?? at[2]);
  const here = platform ? new Set(store.all('SELECT id FROM meetings WHERE platform=?', platform).map((m) => m.id)) : null, on = (mid) => !here || here.has(mid);
  const taskLine = (k) => `${k.assignee ? `${k.assignee}: ` : ''}${dot(k.text)}${k.due ? ` Vade ${trDate(k.due)}${k.due < today ? ', gecikmiş' : ''}.` : ' Vade belirtilmemiş.'}${k.status === 'inferred' ? ' (onaylanmadı)' : ''} [${cite({ kind: 'tasks', ...k })}]`;

  if (/\b(siradaki|sonraki|bugunku|yarinki|gelecek|bugun|yarin)\b.*toplanti|toplanti(m|lar|larim)?\b.*(ne zaman|kacta|var mi)/.test(f)) {
    const y = new Date(now); y.setDate(y.getDate() + 1);
    const only = /\byarin/.test(f) ? day(y) : /\bbugun/.test(f) ? today : null;
    const ms = store.all("SELECT * FROM meetings WHERE starts_at>=? AND status<>'done' ORDER BY starts_at LIMIT 200", only === day(y) ? `${today}` : now.toISOString()).filter((m) => on(m.id)).filter((m) => !only || day(new Date(m.starts_at)) === only).slice(0, only ? 6 : 1);
    if (!ms.length) return none(only ? 'O gün için kayıtlı toplantı yok.' : 'Planlanmış toplantı yok.');
    return done(ms.map((m) => `${m.title}, ${trDate(m.starts_at)} saat ${trTime(m.starts_at)}. [${cite({ kind: 'meetings', id: m.id, meeting_id: m.id, meeting: m.title, starts_at: m.starts_at, text: m.title })}]`), 'calendar');
  }

  const wantsTasks = /\b(acik|bekleyen|kalan|geciken|gecikmis|tamamlanmamis|yapilacak)\b.*\b(is|isler|isleri|isi|gorev\w*|aksiyon\w*|maddeler)\b|\b(gorevler|gorevleri|aksiyonlar)\b|\bne yapacak\b|\b(isleri|gorevi) (ne|neler)\b/.test(f);
  if (wantsTasks) {
    let t = store.tasks("k.state='open'").filter((k) => on(k.meeting_id));
    if (person) t = t.filter((k) => k.assignee_id === person.id);
    if (/gecik/.test(f)) t = t.filter((k) => k.due && k.due < today);
    if (!t.length) return none(person ? `${person.name} için kayıtlı açık iş yok.` : 'Kayıtlı açık iş yok.');
    const n = t.length;
    return done([`${person ? `${person.name} için ` : ''}${n} açık iş var.`, ...t.slice(0, 6).map(taskLine), ...(n > 6 ? [`Kalan ${n - 6} iş panelde.`] : [])], 'tasks');
  }

  const drop = new Set([...stems('karar kararlar kararları alındı aldık verdik verildi özet özetle anlat söyle göster listele acaba bilgi'), ...(person ? stems(person.name) : [])]);
  const keys = stems(q).filter((s) => !drop.has(s) && !(platform && /^(meet|zoom|teams|google|microsoft|toplanti|gorusme|kayit)/.test(s)) && !(person && s.startsWith(fold(person.name).split(' ')[0])));
  // Yalnızca "son kararlar", "son toplantıyı özetle" gibi sorularda konu yoktur; bu sözcükler aranırsa hiçbir şey bulunmaz.
  const plain = new Set(stems('son sonki neydi neler nedir neymiş toplantı toplantıyı toplantının toplantıda')), general = keys.every((k) => plain.has(k));
  const hit = (text) => { const s = new Set(stems(text)); return keys.filter((k) => s.has(k)).length; };

  if (/\bkarar/.test(f)) {
    let d = store.decisions().filter((x) => on(x.meeting_id));
    if (!general) d = d.map((x) => ({ x, n: hit(`${x.text} ${store.get('SELECT title FROM topics WHERE id=?', x.topic_id)?.title ?? ''}`) })).filter((y) => y.n / keys.length >= 0.5).sort((a, b) => b.n - a.n).map((y) => y.x);
    else if (d.length) d = d.filter((x) => x.meeting_id === d[0].meeting_id);
    if (!d.length) return none('Kayıtlarda bu konuda alınmış bir karar bulamadım.');
    return done([...(!general ? [] : [`Son ${platform ? `${PLATFORMS[platform].short} toplantısında` : 'toplantıda'} ${d.length} karar var.`]), ...d.slice(0, 5).map((x) => `${dot(x.text)}${x.status === 'inferred' ? ' (onaylanmadı)' : ''} [${cite({ kind: 'decisions', ...x })}]`)], 'decisions');
  }

  if (/\bozet/.test(f)) {
    const cand = store.all("SELECT * FROM meetings WHERE status='done' ORDER BY starts_at DESC LIMIT 200").filter((m) => on(m.id));
    const m = (!general && cand.find((c) => hit(c.title) === keys.length)) || (general ? cand[0] : null);
    if (m) {
      const d = store.decisions('d.meeting_id=?', m.id), t = store.tasks('k.meeting_id=?', m.id), tp = store.all("SELECT title FROM topics WHERE meeting_id=? AND status<>'rejected'", m.id);
      return done([`${m.title}, ${trDate(m.starts_at)}.`, ...(tp.length ? [`Konular: ${tp.map((x) => x.title).join(', ')}.`] : []), `${d.length} karar, ${t.length} iş çıktı.`, ...d.slice(0, 4).map((x) => `${dot(x.text)} [${cite({ kind: 'decisions', ...x })}]`), ...t.slice(0, 4).map(taskLine)], 'summary');
    }
  }

  if (!keys.length) return none('Neyi aramamı istediğinizi anlayamadım.');
  const cover = (r) => hit(`${r.text} ${r.kind === 'segments' ? '' : r.meeting}`) / keys.length;
  let r = store.search(q, { mode: 'OR', limit: 60, ...(platform ? { platform } : {}) }).filter((x) => x.kind !== 'meetings' && x.kind !== 'topics');
  if (person) r = r.filter((x) => x.kind !== 'segments' || fold(x.speaker) === fold(person.name) || fold(x.text).includes(fold(person.name).split(' ')[0]));
  const need = keys.length <= 2 ? 1 : 0.6;
  r = r.map((x) => ({ ...x, cover: cover(x) })).filter((x) => x.cover >= need).sort((a, b) => b.cover - a.cover || a.score - b.score);
  if (/ne zaman|vade|son tarih|hangi gun/.test(f)) {
    const k = store.tasks().filter((x) => on(x.meeting_id) && hit(x.text) / keys.length >= need && x.due);
    if (k.length) return done(k.slice(0, 3).map(taskLine), 'due');
  }
  const seen = new Set(), lines = [];
  for (const x of r) {
    if (x.segment_id && seen.has(x.segment_id)) continue;
    seen.add(x.segment_id);
    const s = x.segment_id ? store.get("SELECT COALESCE(pe.name, sp.label, 'Konuşmacı ?') speaker, s.text FROM segments s LEFT JOIN speakers sp ON sp.id=s.speaker_id LEFT JOIN people pe ON pe.id=sp.person_id WHERE s.id=?", x.segment_id) : null;
    lines.push(`${s ? `${s.speaker}: ` : ''}${dot(s?.text ?? x.text)} [${cite({ ...x, ...(s ?? {}) })}]`);
    if (lines.length === 3) break;
  }
  return lines.length ? done(lines, 'search') : none();
}
