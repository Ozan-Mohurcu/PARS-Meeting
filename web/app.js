import { $, api, bars, clock, day, dialog, field, fmt, h, icon, initials, put, short, tabs, time, toast } from './util.js';
import { LINK_ERROR, PLATFORMS, notice, parseLink, platformName } from './platforms.js';
import { OVERLAP_KEY, capture, overlap, toPcm } from './audio.js';
import { emaSide, LLM_KEY } from './ema.js';
import { flowView } from './flow.js';
import { studioView } from './studio.js';
import { intro } from './intro.js';

export const S = { state: null, meetings: [], month: null, cleanup: null, stopCapture: null, jump: null, day: null, tab: null, decTab: null, levels: [], capAt: 0 };
const main = $('#main'), side = $('#side'), list = $('#list'), app = $('#app');
const go = (h) => { if (location.hash === h) route(); else location.hash = h; };
export const openSource = (mid, seg) => { S.jump = seg; go(`#/m/${mid}`); };
const load = async () => { [S.state, S.meetings] = await Promise.all([api('GET', '/api/state'), api('GET', '/api/meetings')]); };

// --- Ortak satırlar ---
const patch = async (table, id, b, after) => { await api('PATCH', `/api/items/${table}/${id}`, b); await after?.(); };
export const srcBtn = (x, mid) => x.segment_id && h('button', { class: 'src', type: 'button', title: x.quote ?? '', onclick: () => openSource(mid ?? x.meeting_id, x.segment_id) }, x.t0 != null ? clock(x.t0) : 'Kaynak');
const people = async () => h('datalist', { id: 'ppl' }, (await api('GET', '/api/people')).map((p) => h('option', { value: p.name })));
export async function editTask(k, after, mid) {
  const ok = await dialog(k ? 'İşi düzenle' : 'İş ekle', [await people(), field('İş', h('textarea', { name: 'text', required: true }, k?.text ?? '')), h('div', { class: 'two' }, field('Sorumlu', h('input', { name: 'assignee', list: 'ppl', value: k?.assignee ?? '' })), field('Vade', h('input', { name: 'due', type: 'date', value: k?.due ?? '' })))],
    { submit: async (f) => { if (!k) return api('POST', `/api/meetings/${mid}/tasks`, f, { quiet: true }); const b = { text: f.text, due: f.due, status: 'confirmed' }; if (f.assignee !== (k.assignee ?? '')) b.assignee = f.assignee; return api('PATCH', `/api/items/tasks/${k.id}`, b, { quiet: true }); } });
  if (ok) await after();
}
export async function editText(table, x, after, mid) {
  const col = table === 'topics' ? 'title' : 'text', name = { topics: 'Konu', decisions: 'Karar', segments: 'Konuşma' }[table];
  const ok = await dialog(x ? `${name} düzenle` : `${name} ekle`, field(name, h('textarea', { name: 'v', required: true }, x?.[col] ?? '')), { submit: (f) => (x ? api('PATCH', `/api/items/${table}/${x.id}`, { [col]: f.v, ...(table === 'segments' ? {} : { status: 'confirmed' }) }, { quiet: true }) : api('POST', `/api/meetings/${mid}/${table}`, { [col]: f.v }, { quiet: true })) });
  if (ok) await after();
}
const review = (table, x, after, edit) => h('div', { class: 'acts' }, x.status === 'inferred' && h('button', { type: 'button', onclick: () => patch(table, x.id, { status: 'confirmed' }, after) }, 'Onayla'), h('button', { class: 'quiet', type: 'button', onclick: edit }, 'Düzenle'), h('button', { class: 'quiet danger', type: 'button', onclick: () => patch(table, x.id, { status: 'rejected' }, after) }, 'Kaldır'));
const mark = (x) => (x.status === 'confirmed' ? h('span', { class: 'tag ok' }, x.origin === 'manual' ? 'Elle eklendi' : 'Onaylandı') : h('span', { class: 'tag' }, 'Onay bekliyor'));
function taskRow(k, after, { where } = {}) {
  const late = k.due && k.due < day(new Date()) && k.state === 'open';
  return h('li', { class: `item check ${k.state === 'done' ? 'done' : ''}` }, h('input', { type: 'checkbox', checked: k.state === 'done', 'aria-label': `Tamamlandı: ${k.text}`, onchange: (e) => patch('tasks', k.id, { state: e.target.checked ? 'done' : 'open' }, after) }),
    h('div', {}, h('p', {}, k.text), h('div', { class: 'meta' }, h('span', {}, k.assignee ?? 'Sorumlu belirsiz'), h('span', { class: late ? 'late' : '' }, k.due ? `${short(k.due)}${late ? ', gecikti' : ''}` : 'Vade belirsiz'), srcBtn(k), where && h('a', { href: `#/m/${k.meeting_id}` }, `${k.meeting}, ${short(k.meeting_at)}`), mark(k))), review('tasks', k, after, () => editTask(k, after)));
}
const decRow = (d, after, { where } = {}) => h('li', { class: 'item' }, h('div', {}, h('p', {}, d.text), h('div', { class: 'meta' }, srcBtn(d), where && h('a', { href: `#/m/${d.meeting_id}` }, `${d.meeting}, ${short(d.meeting_at)}`), mark(d))), review('decisions', d, after, () => editText('decisions', d, after)));
const sec = (title, extra, ...kids) => h('section', {}, h('header', {}, h('h2', {}, title), extra), ...kids);

// --- Sol sütun: ay ve günün toplantıları ---
const monthOf = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
const step = (n, redraw) => { S.month = n ? new Date(S.month.getFullYear(), S.month.getMonth() + n, 1) : monthOf(new Date()); redraw(); };
function grid(cell) {
  const m = S.month, lead = (m.getDay() + 6) % 7, last = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(), weeks = Math.ceil((lead + last) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => { const d = new Date(m.getFullYear(), m.getMonth(), 1 - lead + i); return cell(d, day(d), d.getMonth() !== m.getMonth()); });
}
const DOW = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'].map((d) => [d]);
const byDay = () => Map.groupBy(S.meetings, (x) => day(new Date(x.starts_at)));
const upcoming = () => S.meetings.filter((x) => x.status !== 'done' && new Date(x.ends_at) > new Date());
function rail(open) {
  const by = byDay(), today = day(new Date()); S.day ??= today; S.month ??= monthOf(new Date(`${S.day}T12:00`));
  const redraw = () => rail(open), row = (x, date) => h('li', {}, h('a', { class: 'mt', href: `#/m/${x.id}`, 'aria-current': x.id === open && 'page' }, icon('video'), h('span', {}, h('b', {}, x.title), h('small', {}, `${date ? `${short(x.starts_at)}, ` : ''}${time(x.starts_at)}–${time(x.ends_at)}`, x.platform && h('span', { class: 'plat' }, PLATFORMS[x.platform].short)))));
  const mine = by.get(S.day) ?? [], next = upcoming().filter((x) => day(new Date(x.starts_at)) !== S.day).slice(0, 4);
  put(list, h('div', { class: 'mhead' }, h('button', { type: 'button', class: 'sq', 'aria-label': 'Önceki ay', onclick: () => step(-1, redraw) }, icon('left')), h('h2', {}, fmt(S.month, { month: 'long', year: 'numeric' })), h('button', { type: 'button', class: 'sq', 'aria-label': 'Sonraki ay', onclick: () => step(1, redraw) }, icon('right'))),
    h('div', { class: 'mini' }, DOW.map(([d]) => h('span', { class: 'dow' }, d)), grid((d, k, out) => (out ? h('span') : h('button', { type: 'button', class: `${by.has(k) ? 'has' : ''} ${k === today ? 'today' : ''}`, 'aria-pressed': String(k === S.day), 'aria-label': `${fmt(d)}${by.has(k) ? `, ${by.get(k).length} toplantı` : ''}`, onclick: () => { S.day = k; redraw(); } }, d.getDate())))),
    h('div', { class: 'dayhead' }, h('h3', {}, fmt(S.day)), h('span', { class: 'dim' }, `(${mine.length})`)), mine.length ? h('ul', {}, mine.map((x) => row(x))) : h('p', { class: 'dim none' }, 'Bu güne kayıtlı toplantı yok.'),
    next.length > 0 && [h('div', { class: 'dayhead' }, h('h3', {}, 'Yaklaşan')), h('ul', {}, next.map((x) => row(x, true)))]);
}
const emaCol = (...kids) => { S.ema ??= emaSide(); put(side, ...kids, S.ema.el); };

// --- Ana sayfa ---
async function panel() {
  const [tasks, decisions] = await Promise.all([api('GET', '/api/tasks'), api('GET', '/api/decisions')]), next = upcoming()[0], open = tasks.filter((t) => t.state === 'open');
  rail(); emaCol();
  put(main, h('p', { class: 'kick' }, icon('calendar'), fmt(new Date(), { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' })), h('h1', {}, next ? 'Sıradaki toplantı' : 'Toplantılar'),
    next ? h('section', { id: 'brief', class: 'brief' }) : h('p', { class: 'empty' }, 'Planlanmış toplantı yok. Sağ üstten yeni toplantı ekleyin veya Takvim sayfasından takvim dosyası alın.'),
    sec('Açık işler', h('a', { class: 'push', href: '#/isler', onclick: () => { S.decTab = 'isler'; } }, `Tümü (${open.length})`), open.length ? h('ul', {}, open.slice(0, 5).map((k) => taskRow(k, route, { where: true }))) : h('p', { class: 'empty' }, 'Açık iş yok.')),
    sec('Son kararlar', h('a', { class: 'push', href: '#/isler', onclick: () => { S.decTab = 'kararlar'; } }, `Tümü (${decisions.length})`), decisions.length ? h('ul', {}, decisions.slice(0, 5).map((d) => decRow(d, route, { where: true }))) : h('p', { class: 'empty' }, 'Henüz karar yok. Bir toplantının sesini veya transkriptini eklediğinizde burada görünür.')));
  if (next) await briefInto($('#brief'), next.id);
}

// --- Takvim ---
async function calendar() {
  S.month ??= monthOf(new Date());
  const by = byDay(), today = day(new Date()), redraw = () => calendar();
  const ics = h('input', { type: 'file', accept: '.ics', hidden: true, onchange: async () => { const r = await api('POST', '/api/import/ics', ics.files[0]); toast(`${r.added} toplantı eklendi${r.skipped ? `, ${r.skipped} atlandı` : ''}${r.recurring ? `. ${r.recurring} yinelenen etkinliğin yalnızca ilki alındı` : ''}`); await load(); route(); } });
  put(main, h('div', { class: 'head' }, h('h1', {}, fmt(S.month, { month: 'long', year: 'numeric' })), h('div', { class: 'row' }, ics, h('button', { type: 'button', class: 'quiet', onclick: () => ics.click() }, 'Takvim dosyası al'), h('button', { type: 'button', onclick: () => step(0, redraw) }, 'Bugün'), h('button', { type: 'button', class: 'sq', 'aria-label': 'Önceki ay', onclick: () => step(-1, redraw) }, icon('left')), h('button', { type: 'button', class: 'sq', 'aria-label': 'Sonraki ay', onclick: () => step(1, redraw) }, icon('right')))),
    h('div', { class: 'cal' }, DOW.map(([d]) => h('div', { class: 'dow' }, d)), grid((d, k, out) => h('div', { class: `day ${out ? 'out' : ''} ${k === today ? 'today' : ''}` }, h('span', {}, d.getDate()), (by.get(k) ?? []).map((e) => h('button', { class: `ev ${e.status === 'done' ? '' : 'plan'}`, type: 'button', title: `${e.title}, ${time(e.starts_at)}${e.platform ? `, ${PLATFORMS[e.platform].name}` : ''}`, onclick: () => go(`#/m/${e.id}`) }, h('i', {}, time(e.starts_at)), e.title))))));
}
async function briefInto(el, id, own) {
  const b = await api('GET', `/api/meetings/${id}/brief`), li = (x) => h('li', { class: 'item' }, h('div', {}, h('p', {}, x.text), h('div', { class: 'meta' }, x.assignee && h('span', {}, x.assignee), x.due && h('span', { class: x.due < b.meeting.starts_at.slice(0, 10) ? 'late' : '' }, short(x.due)), srcBtn(x))));
  put(el, own ? h('h2', {}, 'Ön brifing') : h('div', { class: 'bh' }, h('h2', {}, h('a', { href: `#/m/${id}` }, b.meeting.title)), h('p', { class: 'dim' }, `${fmt(b.meeting.starts_at)}, ${time(b.meeting.starts_at)}`)),
    b.agenda.length > 0 && [h('h3', { style: 'margin-top:16px' }, 'Gündem'), h('ul', {}, b.agenda.map((a) => h('li', { class: 'item one' }, h('p', {}, a))))],
    b.open.length > 0 && [h('h3', { style: 'margin-top:20px' }, `Önceki toplantılardan ${b.open.length} açık iş`), h('ul', {}, b.open.map(li))],
    b.decisions.length > 0 && [h('h3', { style: 'margin-top:20px' }, `${short(b.prev.starts_at)} kararları`), h('ul', {}, b.decisions.map(li))],
    !b.agenda.length && !b.open.length && !b.decisions.length && h('p', { class: 'empty' }, 'Bu toplantı için önceki kayıt veya gündem yok.'));
}

// --- Toplantı ---
async function meetingForm(m) {
  const loc = (s) => { const d = new Date(s); return `${day(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const s = m ? new Date(m.starts_at) : new Date(Math.ceil(Date.now() / 18e5) * 18e5), e = m ? new Date(m.ends_at) : new Date(+s + 36e5);
  let id = m?.id;
  const url = h('input', { name: 'meet_url', type: 'url', placeholder: 'Davet bağlantısını yapıştırın', autocomplete: 'off', spellcheck: false, value: m?.meet_url ?? '' }), plat = h('select', { name: 'platform' }, h('option', { value: '' }, 'Otomatik'), Object.entries(PLATFORMS).map(([k, x]) => h('option', { value: k, selected: m?.platform === k }, x.name))), seen = h('p', { class: 'small dim', role: 'status' });
  const detect = () => { const v = url.value.trim(), l = v && parseLink(v); if (l) plat.value = l.platform; plat.disabled = !!l; seen.className = `small ${v && !l ? 'err' : 'dim'}`; seen.textContent = l ? `${PLATFORMS[l.platform].name} toplantısı algılandı` : v ? LINK_ERROR : ''; };
  url.addEventListener('input', detect); detect();
  const ok = await dialog(m ? 'Toplantıyı düzenle' : 'Yeni toplantı', [field('Ad', h('input', { name: 'title', required: true, value: m?.title ?? '' })), h('div', { class: 'two' }, field('Başlangıç', h('input', { name: 'starts_at', type: 'datetime-local', required: true, value: loc(s) })), field('Bitiş', h('input', { name: 'ends_at', type: 'datetime-local', required: true, value: loc(e) }))),
    !m && field('Katılımcılar (virgülle)', h('input', { name: 'participants', placeholder: 'Ayşe Demir, Mehmet Kaya' })), h('div', { class: 'two link' }, field('Toplantı bağlantısı', url), field('Platform', plat)), seen, field('Seri (açık işler aynı seride taşınır)', h('input', { name: 'series', value: m?.series ?? '' })), field('Gündem, her satıra bir madde', h('textarea', { name: 'agenda' }, m?.agenda ?? '')),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'keep_audio', checked: !!m?.keep_audio }), h('span', {}, 'Sesi sakla. Kapalıysa ses, metne çevrildikten sonra silinir.'))],
    { submit: async (f) => { const b = { ...f, starts_at: new Date(f.starts_at).toISOString(), ends_at: new Date(f.ends_at).toISOString(), keep_audio: f.keep_audio ? 1 : 0 }; if (m) await api('PATCH', `/api/meetings/${m.id}`, b, { quiet: true }); else id = (await api('POST', '/api/meetings', { ...b, participants: (f.participants ?? '').split(',').map((x) => x.trim()).filter(Boolean) }, { quiet: true })).id; } });
  if (ok) { await load(); go(`#/m/${id}`); }
}
/** Saklanan sesin gerçek dalga biçimiyle oynatıcı. */
function player(id) {
  const a = h('audio', { preload: 'metadata', src: `/api/meetings/${id}/audio.wav` }), pp = h('button', { type: 'button', class: 'round big', 'aria-label': 'Oynat', onclick: () => (a.paused ? a.play() : a.pause()) }, icon('play')), at = h('span', { class: 'tm' }, '00:00'), w = h('button', { type: 'button', class: 'wavebox', 'aria-label': 'Kayıtta konum seç' });
  let sec = 0, b; const tick = () => { at.textContent = `${clock(a.currentTime)} / ${clock(sec)}`; b?.at(a.currentTime / sec); };
  api('GET', `/api/meetings/${id}/peaks`).then((r) => { sec = r.sec; b = bars(r.peaks); put(w, b); tick(); }).catch(() => {});
  a.ontimeupdate = tick; a.onplay = () => { put(pp, icon('pause')); pp.setAttribute('aria-label', 'Duraklat'); }; a.onpause = () => { put(pp, icon('play')); pp.setAttribute('aria-label', 'Oynat'); };
  w.onclick = (e) => { if (!sec) return; const r = w.getBoundingClientRect(); a.currentTime = e.detail ? ((e.clientX - r.left) / r.width) * sec : 0; tick(); }; w.onkeydown = (e) => { const d = { ArrowRight: 5, ArrowLeft: -5 }[e.key]; if (d) { a.currentTime = Math.max(0, Math.min(sec, a.currentTime + d)); tick(); } };
  return { audio: a, el: h('div', { class: 'player' }, a, w, at, pp) };
}
async function detail(id) {
  const d = await api('GET', `/api/meetings/${id}`), again = () => route(true);
  const live = S.state.live === id, busy = S.state.jobs[id], bot = S.state.bot, botHere = bot.meeting_id === id && ['starting', 'waiting', 'joined'].includes(bot.phase);
  if (S.shown !== id) { S.shown = id; S.tab = null; S.day = day(new Date(d.starts_at)); S.month = monthOf(new Date(d.starts_at)); }
  rail(id);
  let who = S.person?.id === id ? S.person.who : null;
  const pl = d.audio_file && player(id), rows = h('div', { class: 'lines' }), chips = h('div', { class: 'chips' });
  const names = [...new Set(d.segments.map((s) => s.speaker))];
  const draw = () => {
    put(chips, ...(names.length > 1 ? [null, ...names].map((n) => h('button', { type: 'button', 'aria-pressed': String(who === n), onclick: () => { who = n; S.person = { id, who }; draw(); } }, n ?? 'Herkes')) : []));
    put(rows, ...d.segments.filter((s) => !who || s.speaker === who).map((s) => h('div', { class: 'seg', id: `s${s.id}` },
      h('button', { class: 'src tm', type: 'button', title: pl ? 'Buradan dinle' : 'Zaman damgası', onclick: () => { if (pl) { pl.audio.currentTime = s.t0; pl.audio.play(); } else mark1(s.id); } }, clock(s.t0)), h('span', { class: `av ${s.speaker_person_id ? '' : 'anon'}`, 'aria-hidden': 'true' }, initials(s.speaker)),
      h('div', {}, h('button', { class: `who ${s.speaker_person_id ? '' : 'anon'}`, type: 'button', title: 'Konuşmacıyı düzelt', onclick: () => fixSpeaker(d, s, again) }, s.speaker), h('p', {}, s.text)), h('button', { class: 'quiet', type: 'button', 'aria-label': 'Konuşmayı düzenle', onclick: () => editText('segments', s, async () => { await api('POST', `/api/meetings/${id}/analyze`); await again(); }) }, 'Düzenle'))));
  };
  // Konuşmacı ayrımı bitene kadar düz metin; kimlik, düzenleme ve çıkarım yok.
  const draft = busy && d.draft?.length ? h('div', { id: 'draft' }, h('p', { class: 'gate' }, 'Yazıya döküldü, konuşmacılar ayrılıyor. Adlar, kararlar ve işler birazdan eklenir.'), h('div', { class: 'lines' }, d.draft.map((s) => h('div', { class: 'seg' }, h('span', { class: 'src tm' }, clock(s.t0)), h('span', { class: 'av anon', 'aria-hidden': 'true' }, '…'), h('div', {}, h('p', {}, s.text)))))) : null;
  if (draft && S.tab === 'kayit') S.tab = 'konusmalar';
  const mark1 = (sid) => { const e = $(`#s${sid}`); if (!e) return; T.show('konusmalar'); S.tab = 'konusmalar'; document.querySelectorAll('.seg.hit').forEach((x) => x.classList.remove('hit')); e.classList.add('hit'); e.scrollIntoView({ block: 'center' }); };
  const has = d.segments.length > 0;
  const file = (accept, fn) => { const i = h('input', { type: 'file', accept, hidden: true, onchange: () => i.files[0] && fn(i.files[0]) }); return i; };
  const run = (label, fn) => async () => { try { toast(label); await fn(); } catch (e) { toast(e.message); } finally { await load(); if (location.hash === `#/m/${id}`) route(true); } };
  const au = file('audio/*,video/*', (f) => run('Ses okunuyor', async () => { const p = await toPcm(f); const n = d.consent.participants.length; const r = await api('POST', `/api/meetings/${id}/audio?speakers=0`, p); toast(`${Math.round(r.audioSec)} sn ses ${(r.asrMs / 1000).toFixed(1)} sn'de yazıya döküldü, ${r.speakers} konuşmacı${n && r.speakers > n ? ` (listede ${n} kişi var)` : ''}`); })());
  const tr = file('.txt,.vtt,.srt,.json', (f) => run('Transkript okunuyor', () => api('POST', `/api/meetings/${id}/transcript`, f))());
  const guard = (fn) => () => { if (d.segments.length && !confirm('Yeni kayıt mevcut transkriptin yerini alır. Sürdürülsün mü?')) return; fn(); };
  const startCap = (mode) => guard(run('Yakalama açılıyor', async () => { S.levels = []; S.stopCapture = await capture(id, mode, () => { S.stopCapture = null; }, (l) => { S.levels.push(l); if (S.levels.length > 90) S.levels.shift(); }, () => toast('Sekmeden 15 saniyedir ses gelmiyor. Doğru sekmeyi seçtiğinizden ve toplantının o sekmede açık olduğundan emin olun.')); }));
  const c = d.consent, off = !c.ok || !!busy || !S.state.asr, method = h('input', { value: 'Toplantı öncesi sözlü onay', 'aria-label': 'Onay nasıl alındı' });
  const consent = h('section', {}, h('header', {}, h('h2', {}, 'Katılımcı onayı')), h('ul', { class: 'people' }, c.participants.map((p) => h('li', {}, h('label', {}, h('input', { type: 'checkbox', checked: p.consent === 'granted', onchange: async (e) => { await api('POST', `/api/meetings/${id}/consent`, { person_id: p.person_id, consent: e.target.checked ? 'granted' : 'pending', method: method.value }); again(); } }), p.name), h('button', { class: 'quiet small', type: 'button', 'aria-label': `${p.name} kişisini çıkar`, onclick: async () => { await api('DELETE', `/api/meetings/${id}/participants/${p.person_id}`); again(); } }, 'Çıkar')))),
      h('form', { class: 'ask', onsubmit: async (e) => { e.preventDefault(); const i = e.target.elements[0]; if (i.value.trim()) { await api('POST', `/api/meetings/${id}/participants`, { name: i.value }); again(); } } }, h('input', { placeholder: 'Ad soyad', 'aria-label': 'Yeni katılımcı' }), h('button', {}, 'Ekle')),
      !c.ok && c.participants.length > 0 && h('div', { style: 'margin-top:12px' }, field('Onay nasıl alındı?', method)),
      h('p', { class: `gate ${c.ok ? 'ok' : ''}` }, c.ok ? 'Herkes bilgilendirildi ve onay verdi.' : c.participants.length ? `Bekleyen: ${c.missing.join(', ')}. Tamamlanmadan ses ve altyazı alınmaz.` : 'Önce katılımcıları ekleyin. Herkesin onayı olmadan ses ve altyazı alınmaz.'),
      h('button', { type: 'button', class: 'quiet', onclick: async () => { try { await navigator.clipboard.writeText(notice(d.title)); toast('Bilgilendirme metni kopyalandı; toplantı sohbetine yapıştırın.'); } catch { await dialog('Bilgilendirme metni', h('p', {}, notice(d.title)), { ok: 'Tamam' }); } } }, 'Bilgilendirme metnini kopyala'));
  const tabMic = h('input', { type: 'checkbox', checked: localStorage.getItem('pars.tabmic') === '1', onchange: () => localStorage.setItem('pars.tabmic', tabMic.checked ? '1' : '0') });
  const recording = h('section', {}, h('header', {}, h('h2', {}, 'Kayıt')), au, tr, live || S.stopCapture ? h('p', { class: 'gate' }, 'Yakalama sürüyor. Alt çubuktan bitirebilirsiniz.') : botHere ? h('div', { class: 'stack' }, h('p', { class: 'gate' }, bot.message ?? 'Bot toplantıda, altyazıları okuyor.'), h('button', { type: 'button', onclick: async () => { await api('DELETE', '/api/bot'); await load(); again(); } }, 'Botu çıkar')) : h('div', { class: 'stack' },
      !S.state.asr && h('p', { class: 'gate', id: 'noasr' }, 'Konuşma tanıma kurulu değil, sesli kayıt kapalı. Kurulum: README, "Sesi yazıya dökmek için". Transkript yükleyebilirsiniz.'),
      d.meet_url && d.platform && h('p', { class: 'small dim', id: 'webhint' }, PLATFORMS[d.platform].hint),
      h('button', { type: 'button', disabled: off, onclick: startCap('mic') }, 'Mikrofonla kaydet'), h('button', { type: 'button', disabled: off, onclick: () => startCap(tabMic.checked ? 'tab+mic' : 'tab')() }, `${PLATFORMS[d.platform]?.short ?? 'Toplantı'} sekmesinin sesini al`), h('button', { type: 'button', disabled: off, onclick: guard(() => au.click()) }, 'Ses dosyası yükle'), h('button', { type: 'button', disabled: !c.ok, onclick: guard(() => tr.click()) }, 'Transkript yükle'),
      d.platform === 'meet' && d.meet_url && S.state.botOn && h('button', { type: 'button', disabled: !c.ok, onclick: guard(async () => { if (await dialog('Bot katılım istesin mi?', h('p', {}, `Ayrı bir tarayıcı penceresi açılır ve "${S.state.botName}" adıyla katılım istenir. Mikrofon ve kamera kapalıdır. Toplantı sahibi kabul etmezse bot girmez.`), { ok: 'Katılım iste', submit: () => api('POST', `/api/meetings/${id}/bot`, null, { quiet: true }) })) { await load(); again(); } }) }, 'PARS botuyla katılım iste')),
      h('label', { class: 'sw' }, tabMic, 'Sekme sesine kendi mikrofonumu da ekle. Sekmede yalnızca karşı tarafın sesi vardır; kulaklık kullanın.'),
      h('label', { class: 'sw' }, h('input', { type: 'checkbox', checked: overlap(), onchange: (e) => localStorage.setItem(OVERLAP_KEY, e.target.checked ? '1' : '0') }), "EMA konuşurken mikrofon kaydı susmasın (deneysel). EMA'nın sözleri metinden çıkarılır, saklanan seste yankısı kalabilir."),
      ['stopped', 'error', 'left'].includes(bot.phase) && bot.meeting_id === id && bot.message && h('p', { class: 'gate' }, bot.message),
      d.audio_file && h('button', { class: 'quiet danger', type: 'button', style: 'margin-top:8px', onclick: async () => { await api('DELETE', `/api/meetings/${id}/audio`); again(); } }, 'Yalnızca sesi sil'));
  const sum = [
    d.agenda && sec('Gündem', null, h('ul', {}, d.agenda.split('\n').filter((x) => x.trim()).map((x) => h('li', { class: 'item one' }, h('p', {}, x))))),
    sec('Konular', h('a', { class: 'push', href: `#/akis/${id}` }, 'Akış haritasında aç'), d.topics.length ? h('ul', {}, d.topics.map((t) => h('li', { class: 'item' }, h('div', {}, h('p', {}, t.title), h('div', { class: 'meta' }, srcBtn(t, id), mark(t))), review('topics', t, again, () => editText('topics', t, again))))) : h('p', { class: 'empty' }, has ? 'Konuşmada belirtilmiş bir konu başlığı bulunmadı.' : 'Toplantı işlendiğinde konular burada görünür.')),
    sec('Kararlar', h('button', { class: 'quiet push', type: 'button', onclick: () => editText('decisions', null, again, id) }, 'Karar ekle'), d.decisions.length ? h('ul', {}, d.decisions.map((x) => decRow(x, again))) : h('p', { class: 'empty' }, has ? 'Bu konuşmada açık bir karar ifadesi bulunmadı.' : 'Toplantı işlendiğinde kararlar kaynağıyla birlikte burada görünür.'))];
  const work = [
    sec('Bu toplantının işleri', h('button', { class: 'quiet push', type: 'button', onclick: () => editTask(null, again, id) }, 'İş ekle'), d.tasks.length ? h('ul', {}, d.tasks.map((k) => taskRow(k, again))) : h('p', { class: 'empty' }, has ? 'Üstlenilen veya atanan bir iş bulunmadı.' : 'Sorumlu ve vade, konuşmada geçtiği kadarıyla doldurulur.')),
    d.carry.length > 0 && sec('Önceki toplantılardan açık işler', null, h('ul', {}, d.carry.map((k) => taskRow(k, again, { where: true }))))];
  const T = tabs([['ozet', 'Özet', sum], ['konusmalar', 'Konuşmalar', draft ?? (has ? [chips, rows] : h('p', { class: 'empty' }, 'Henüz konuşma yok. Onaylar tamamlanınca Kayıt ve onay sekmesinden ses veya transkript ekleyin.'))], ['gorevler', `Görevler (${d.tasks.length})`, work], ['kayit', 'Kayıt ve onay', [h('div', { class: 'cols' }, consent, recording), !has && h('section', { id: 'brief', class: 'brief' })]]], S.tab ?? (has || draft ? 'konusmalar' : 'kayit'), (k) => { S.tab = k; });
  const end = has && Math.max(...d.segments.map((s) => s.t1 ?? s.t0));
  put(main,
    h('p', { class: 'kick' }, icon('video'), `${fmt(d.starts_at, { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' })}, ${time(d.starts_at)}–${time(d.ends_at)}`),
    h('div', { class: 'titlerow' }, h('h1', {}, d.title), end > 0 && h('span', { class: 'len tm' }, clock(end))),
    h('div', { class: 'kickrow' }, h('p', { class: `status ${c.ok ? 'ok' : ''}` }, c.ok ? 'Herkes onay verdi' : 'Katılımcı onayı bekleniyor', d.is_demo ? h('span', { class: 'dim' }, 'Demo verisi') : null, d.platform && h('span', { class: 'plat' }, PLATFORMS[d.platform].name), d.meet_url && h('a', { href: d.meet_url, target: '_blank', rel: 'noopener noreferrer', title: PLATFORMS[d.platform]?.hint }, 'Tarayıcıda aç')), h('div', { class: 'acts' }, has && ['PDF', 'Word', 'TXT'].map((x) => h('a', { class: 'btn', href: `/api/meetings/${id}/export.${{ PDF: 'pdf', Word: 'docx', TXT: 'txt' }[x]}`, download: '' }, x)), h('button', { type: 'button', class: 'quiet', onclick: () => meetingForm(d) }, 'Düzenle'), h('button', { type: 'button', class: 'quiet danger', onclick: () => del(d) }, 'Sil'))),
    busy && !draft && h('p', { class: 'gate' }, 'Ses işleniyor. Bu sayfadan ayrılabilirsiniz.'), pl?.el,
    T.bar, T.pans);
  draw();
  emaCol(); if (d.decisions.length) side.append(h('section', {}, h('header', {}, h('h2', {}, 'Bu toplantının kararları')), h('ul', { class: 'decs' }, d.decisions.map((x) => h('li', { class: x.status }, h('span', { class: 'dot', title: x.status === 'confirmed' ? 'Onaylandı' : 'Onay bekliyor' }, x.status === 'confirmed' && icon('check')), h('p', {}, x.text, ' ', srcBtn(x, id)))))));
  if (!has) briefInto($('#brief'), id, true);
  if (S.jump) { const j = S.jump; S.jump = null; if (who && !d.segments.some((s) => s.id === j && s.speaker === who)) { who = null; draw(); } mark1(j); } else main.focus({ preventScroll: true });
}
async function fixSpeaker(d, s, after) {
  const all = d.speakers.map((x) => h('option', { value: x.id, selected: x.id === s.speaker_id }, x.name ?? x.label));
  const n = d.segments.filter((x) => x.speaker_id === s.speaker_id).length;
  if (await dialog('Konuşmacıyı düzelt', [await people(), s.speaker_id && field(`"${s.speaker}" aslında kim? (${n} konuşmanın tümü)`, h('input', { name: 'name', list: 'ppl', value: s.speaker_person_id ? s.speaker : '', placeholder: 'Ad soyad; boş bırakırsanız numarası kalır' })), d.speakers.length > 1 && field('Ya da yalnızca bu konuşmayı başka birine ver', h('select', { name: 'speaker' }, all))],
    { submit: async (f) => { if (f.speaker && +f.speaker !== s.speaker_id) { await api('PATCH', `/api/items/segments/${s.id}`, { speaker_id: +f.speaker }, { quiet: true }); await api('POST', `/api/meetings/${d.id}/analyze`); } else if (s.speaker_id) await api('PATCH', `/api/speakers/${s.speaker_id}`, { name: f.name }, { quiet: true }); } })) await after();
}
async function del(d) {
  if (await dialog('Toplantı silinsin mi?', h('p', {}, `"${d.title}" kaydının transkripti, kararları, işleri ve sesi kalıcı olarak silinir. Geri alınamaz.`), { ok: 'Kalıcı olarak sil', danger: true, submit: () => api('DELETE', `/api/meetings/${d.id}`, null, { quiet: true }) })) { await load(); go('#/'); }
}

// --- Arşiv: bitmiş toplantılar, platforma göre ---
async function archive() {
  const all = S.meetings.filter((m) => m.status === 'done').reverse(), key = (m) => m.platform ?? 'none', by = Map.groupBy(all, key), chips = h('div', { class: 'chips' }), box = h('div', {}); let q = S.arsivQ ?? '';
  const find = h('input', { type: 'search', placeholder: 'Arşivde ara', 'aria-label': 'Arşivde ara', value: q, oninput: () => { q = S.arsivQ = find.value.trim(); clearTimeout(find.t); find.t = setTimeout(draw, 160); } });
  const card = (m) => h('li', { class: 'item' }, h('div', {}, h('p', {}, h('a', { href: `#/m/${m.id}` }, m.title)), h('div', { class: 'meta' }, h('span', {}, `${fmt(m.starts_at)}, ${time(m.starts_at)}`), h('span', { class: 'plat' }, platformName(m.platform)), m.people && h('span', {}, m.people), h('span', {}, `${m.decisions} karar, ${m.open_tasks} açık iş`))));
  async function draw() {
    const p = S.platform, now = q;
    put(chips, [null, ...Object.keys(PLATFORMS), 'none'].filter((k) => !k || by.has(k)).map((k) => h('button', { type: 'button', 'aria-pressed': String(p === k), onclick: () => { S.platform = k; draw(); } }, `${k ? platformName(k) : 'Hepsi'} (${k ? by.get(k).length : all.length})`)));
    if (!q) { const l = p ? by.get(p) ?? [] : all; return put(box, l.length ? h('ul', {}, l.map(card)) : h('p', { class: 'empty' }, 'Arşivde toplantı yok. İşlenen toplantılar burada toplanır.')); }
    const r = await api('GET', `/api/search?q=${encodeURIComponent(q)}${p ? `&platform=${p}` : ''}`); if (now !== q || p !== S.platform) return;
    const done = new Set(all.map((m) => m.id)), hit = r.results.filter((x) => done.has(x.meeting_id));
    put(box, hit.length ? h('ul', {}, r.mode === 'broad' && h('p', { class: 'empty' }, 'Birebir sonuç yok, yakın sonuçlar:'), hit.map((x) => h('li', { class: 'item' }, h('div', {}, h('p', {}, x.text), h('div', { class: 'meta' }, h('span', { class: 'plat' }, platformName(x.platform)), x.speaker && h('span', {}, x.speaker), h('button', { class: 'src', type: 'button', onclick: () => openSource(x.meeting_id, x.segment_id) }, `${x.meeting}, ${short(x.starts_at)}${x.t0 != null ? `, ${clock(x.t0)}` : ''}`)))))) : h('p', { class: 'empty' }, 'Sonuç yok.'));
  }
  S.platform ??= null; if (S.platform && !by.has(S.platform)) S.platform = null;
  const typing = document.activeElement?.getAttribute('aria-label') === 'Arşivde ara'; // işlenen toplantı listeyi yenilerken yazan kişinin odağı kalsın
  put(main, h('div', { class: 'head' }, h('h1', {}, 'Arşiv'), h('div', { style: 'flex:0 1 320px' }, find)), chips, box); emaCol(); if (typing) { find.focus(); find.setSelectionRange(q.length, q.length); } await draw();
}

// --- İşler ve arama ---
async function tasksView() {
  const [all, decs] = await Promise.all([api('GET', '/api/tasks'), api('GET', '/api/decisions')]), today = day(new Date()), box = h('div', {}); let who = null, q = '';
  const names = [...new Set(all.map((k) => k.assignee ?? 'Belirsiz'))].sort((a, b) => a.localeCompare(b, 'tr')), chips = h('div', { class: 'chips' });
  const draw = () => {
    put(chips, ...[null, ...names].map((n) => h('button', { type: 'button', 'aria-pressed': String(who === n), onclick: () => { who = n; draw(); } }, n ?? 'Herkes')));
    const t = all.filter((k) => !who || (k.assignee ?? 'Belirsiz') === who), g = [['Geciken', t.filter((k) => k.state === 'open' && k.due && k.due < today)], ['Açık', t.filter((k) => k.state === 'open' && !(k.due && k.due < today))], ['Tamamlanan', t.filter((k) => k.state === 'done')]];
    put(box, ...g.filter(([, x]) => x.length).map(([n, x]) => sec(`${n} (${x.length})`, null, h('ul', {}, x.map((k) => taskRow(k, route, { where: true }))))), ...(t.length ? [] : [h('p', { class: 'empty' }, 'Kayıtlı iş yok.')]));
  };
  const res = h('div', {}), find = h('input', { type: 'search', placeholder: 'Tüm toplantılarda ara', 'aria-label': 'Ara', oninput: () => { q = find.value; clearTimeout(find.t); find.t = setTimeout(async () => {
    if (!q.trim()) { put(res); body.hidden = false; return; }
    const r = await api('GET', `/api/search?q=${encodeURIComponent(q)}`); if (q !== find.value) return; body.hidden = true; const K = { segments: 'Konuşma', decisions: 'Karar', tasks: 'İş', topics: 'Konu', meetings: 'Toplantı' };
    put(res, r.results.length ? h('ul', {}, r.mode === 'broad' && h('p', { class: 'empty' }, 'Birebir sonuç yok, yakın sonuçlar:'), r.results.map((x) => h('li', { class: 'item' }, h('div', {}, h('p', {}, x.text), h('div', { class: 'meta' }, h('span', {}, K[x.kind]), x.platform && h('span', {}, PLATFORMS[x.platform].short), x.speaker && h('span', {}, x.speaker), h('button', { class: 'src', type: 'button', onclick: () => openSource(x.meeting_id, x.segment_id) }, `${x.meeting}, ${short(x.starts_at)}${x.t0 != null ? `, ${clock(x.t0)}` : ''}`)))))) : h('p', { class: 'empty' }, 'Sonuç yok.'));
  }, 160); } });
  const T = tabs([['kararlar', `Kararlar (${decs.length})`, decs.length ? h('ul', {}, decs.map((d) => decRow(d, route, { where: true }))) : h('p', { class: 'empty' }, 'Kayıtlı karar yok.')], ['isler', `İşler (${all.length})`, [chips, box]]], S.decTab, (k) => { S.decTab = k; }), body = h('div', {}, T.bar, T.pans);
  put(main, h('div', { class: 'head' }, h('h1', {}, 'Kararlar ve işler'), h('div', { style: 'flex:0 1 320px' }, find)), res, body); draw(); emaCol();
}

// --- Gizlilik ---
async function privacy() {
  const p = await api('GET', '/api/privacy'), mb = (n) => `${(n / 1048576).toFixed(1)} MB`, st = S.state;
  const EV = { consent: 'Onay değişti', capture_refused: 'Yakalama reddedildi', capture_started: 'Yakalama başladı', capture_stopped: 'Yakalama bitti', capture_aborted: 'Yakalama iptal edildi', processed: 'Ses işlendi', bot_join_requested: 'Bot katılım istedi', bot_admitted: 'Bot kabul edildi', bot_denied: 'Bot reddedildi', bot_left: 'Bot ayrıldı', bot_stopped_consent: 'Bot onay nedeniyle durdu', audio_deleted: 'Ses silindi', meeting_deleted: 'Toplantı silindi' };
  put(main, h('div', { class: 'head' }, h('h1', {}, 'Gizlilik ve veri')),
    p.onedrive && h('p', { class: 'gate' }, p.demo ? 'Bu demo penceresidir ve verisi proje klasöründe, OneDrive içinde durur. Gerçek toplantı eklemeyin; onun için PARS Meeting.cmd dosyasını kullanın.' : 'Veri klasörü OneDrive içinde. OneDrive açıksa veritabanı ve sesler buluta kopyalanabilir. PARS_DATA ayarını kaldırırsanız kayıtlar bu bilgisayardaki yerel uygulama klasörüne yazılır.'),
    h('div', { class: 'cols' }, sec('Saklanan veri', null, h('table', {}, h('tbody', {}, [['Klasör', p.dataDir], ['Toplantı', p.meetings], ['Veritabanı', mb(p.dbBytes)], ['Ses dosyaları', `${p.audio.length} toplantı, ${mb(p.audioBytes)}`]].map(([a, b]) => h('tr', {}, h('th', {}, a), h('td', { style: 'overflow-wrap:anywhere' }, String(b))))))),
      sec('Yerel motorlar', null, h('table', {}, h('tbody', {}, [['Konuşma tanıma', st.asr ? 'TinyASR, CPU' : 'Kurulu değil. README, "Sesi yazıya dökmek için"'], ['Konuşmacı ayırma', st.diar ? 'sherpa-onnx, CPU' : 'Kurulu değil. Kurmak için: npm run setup'], ['Ses sentezi', st.tts ? 'EMA Lightning, CPU. Yapay zekâ üretimi ses, gerçek bir kişiye ait değil' : 'Kurulu değil. Kurmak için: npm run setup:ses'], ['Küçük LLM', st.llm ? 'Hazır, istendiğinde CPU ile açılır' : 'Kurulu değil']].map(([a, b]) => h('tr', {}, h('th', {}, a), h('td', {}, b))))), st.llm && h('label', { class: 'sw' }, h('input', { type: 'checkbox', checked: localStorage.getItem(LLM_KEY) === '1', onchange: (e) => localStorage.setItem(LLM_KEY, e.target.checked ? '1' : '0') }), 'EMA yanıtlarını küçük LLM toparlasın. Kaynak denetiminden geçmeyen yanıt gösterilmez.'))),
    st.demo && sec('Demo verisi', null, h('p', { class: 'empty' }, 'Demo kişileri ve toplantıları kurgudur.'), h('button', { type: 'button', class: 'danger', onclick: async () => { if (await dialog('Demo verisi silinsin mi?', h('p', {}, 'Yalnızca demo toplantıları silinir. Kendi kayıtlarınız kalır.'), { ok: 'Demoyu sil', danger: true, submit: () => api('DELETE', '/api/demo', null, { quiet: true }) })) { await load(); route(); } } }, 'Demo verisini sil')),
    sec('İşlem kaydı', null, p.audit.length ? h('table', {}, h('tbody', {}, p.audit.map((a) => h('tr', {}, h('td', {}, `${short(a.at)} ${time(a.at)}`), h('td', {}, EV[a.event] ?? a.event), h('td', { class: 'dim' }, S.meetings.find((m) => m.id === a.meeting_id)?.title ?? ''))))) : h('p', { class: 'empty' }, 'Henüz işlem yok.')));
}

// --- Yönlendirme ve canlı olaylar ---
let seq = 0, turn = Promise.resolve(), fresh = false;
/** Sayfalar sırayla çizilir; geç biten eski sayfa yenisinin üstüne yazamaz. Bekleyenlerden yalnızca sonuncusu çizilir. */
function route(keep) {
  const n = ++seq; if (keep !== true) fresh = true;
  return (turn = turn.then(() => { if (n !== seq) return; const k = !fresh; fresh = false; return drawPage(n, k); }).catch(console.error));
}
async function drawPage(n, keep) {
  const y = keep ? main.scrollTop : 0, [, a, b] = location.hash.split('/');
  S.cleanup?.(); S.cleanup = null; main.className = ''; if (!y) main.scrollTop = 0;
  document.querySelectorAll('nav li a').forEach((x) => { const t = x.getAttribute('href').split('/')[1]; t === (a ?? '') || (a === 'm' && !t) ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current'); });
  try {
    app.className = { '': 'home', m: 'home', isler: 'mid', arsiv: 'mid', akis: 'flow', ema: 'dark' }[a ?? ''] ?? 'wide';
    if (app.className === 'dark') S.ema?.stop();
    if (a === 'm') await detail(+b); else if (a === 'isler') await tasksView(); else if (a === 'arsiv') await archive(); else if (a === 'takvim') await calendar(); else if (a === 'gizlilik') await privacy();
    else if (a === 'akis') S.cleanup = await flowView(main, +b || null, emaCol); else if (a === 'ema') S.cleanup = await studioView(main); else await panel();
  } catch (e) { console.error(e); if (n === seq) put(main, h('p', { class: 'empty' }, e.message)); }
  if (n === seq && keep) main.scrollTop = y;
}
const bar = $('#livebar');
function liveBar() {
  const id = S.state.live; bar.hidden = !id; if (!id) { S.capAt = 0; clearInterval(bar.t); return; }
  const p = h('p', {}, h('bdi', {}, 'Dinliyor…')), wv = h('span', { class: 'lv', 'aria-hidden': 'true' }), tm = h('span', { class: 'tm' }, '00:00'), t0 = (S.capAt ||= Date.now());
  put(bar, h('span', { class: 'rec' }, 'Kayıt açık'), tm, wv, p, h('button', { type: 'button', onclick: async () => { bar.hidden = true; if (S.stopCapture) { S.stopCapture(); S.stopCapture = null; } else await api('POST', '/api/capture/stop'); } }, icon('stop'), 'Bitir ve işle'), h('button', { type: 'button', onclick: async () => { if (confirm('Kayıt işlenmeden silinsin mi?')) { await api('POST', '/api/capture/abort'); S.stopCapture?.(); } } }, 'Sil'));
  clearInterval(bar.t); bar.t = setInterval(() => { tm.textContent = clock((Date.now() - t0) / 1000); if (S.levels.length) put(wv, bars([...Array(90 - S.levels.length).fill(0), ...S.levels])); }, 250);
}
function events() {
  const es = new EventSource('/api/events'), on = (e, f) => es.addEventListener(e, (x) => f(JSON.parse(x.data)));
  const refresh = async (mid) => { await load(); liveBar(); if ([`#/m/${mid}`, '#/arsiv'].includes(location.hash) && !$('dialog[open]')) route(true); };
  on('capture', (d) => { if (d.state === 'aborted' && d.reason === 'consent_withdrawn') toast('Onay eksildiği için yakalama durdu, ses silindi.'); refresh(d.meeting_id); });
  on('live', (d) => { const t = [...d.committed.map((x) => x.text), d.partial].join(' ').slice(-220); const b = $('#livebar bdi'); if (b && t.trim()) b.textContent = t; });
  on('job', (d) => { if (d.stage === 'diarize') refresh(d.meeting_id); if (d.stage === 'done') { toast('Toplantı işlendi'); refresh(d.meeting_id); } if (d.stage === 'error') { toast(d.message); refresh(d.meeting_id); } });
  on('meet', (d) => { S.state.bot = d; if (d.message) toast(d.message); if (d.meeting_id) refresh(d.meeting_id); });
  let lost = false; es.onerror = () => { if (!lost) toast('Sunucu bağlantısı koptu'); lost = true; }; es.onopen = () => { if (lost) location.reload(); };
}
document.querySelectorAll('nav [data-icon]').forEach((a) => a.prepend(icon(a.dataset.icon)));
$('#new').onclick = () => meetingForm();
addEventListener('hashchange', () => route());
const ready = load(); intro(ready.then(() => S.state.film, () => false));
await ready; liveBar(); events(); await route();
