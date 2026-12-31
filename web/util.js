// DOM kurucu: metin her zaman textContent ile girer, HTML olarak yorumlanmaz.
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (k in e && !['list', 'form', 'style'].includes(k)) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return e;
}
/** replaceChildren'in false/null/dizi süzen hali. */
export const put = (el, ...kids) => el.replaceChildren(...kids.flat(9).filter((x) => x != null && x !== false));
export const $ = (s, r = document) => r.querySelector(s);
let tt;
export function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 4200); }
export async function api(method, url, body, { quiet } = {}) {
  const raw = body instanceof ArrayBuffer || ArrayBuffer.isView(body) || body instanceof Blob;
  const r = await fetch(url, { method, headers: body && !raw ? { 'content-type': 'application/json' } : {}, body: raw ? body : body ? JSON.stringify(body) : undefined });
  const j = (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : r;
  if (!r.ok) { const e = Object.assign(new Error(j.error ?? `Sunucu hatası (${r.status})`), j); if (!quiet) toast(e.message); throw e; }
  return j;
}
export const clock = (t) => (t >= 3600 ? `${Math.floor(t / 3600)}:` : '') + `${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
export const day = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const D = (s) => new Date(typeof s === 'string' && s.length === 10 ? `${s}T12:00` : s);
export const fmt = (s, o) => D(s).toLocaleDateString('tr-TR', o ?? { day: 'numeric', month: 'long', weekday: 'long' });
export const short = (s) => fmt(s, { day: 'numeric', month: 'short' });
export const time = (s) => D(s).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
/** Form penceresi. submit hata fırlatırsa mesaj pencerede kalır. */
export function dialog(title, fields, { ok = 'Kaydet', submit, danger } = {}) {
  const err = h('p', { class: 'err', role: 'alert', hidden: true });
  const go = h('button', { class: danger ? 'danger' : 'primary', type: 'submit' }, ok);
  const form = h('form', { method: 'dialog', onsubmit: async (e) => { e.preventDefault(); go.disabled = true; try { await submit?.(Object.fromEntries(new FormData(form)), form); d.close('ok'); } catch (x) { err.textContent = x.message; err.hidden = false; } finally { go.disabled = false; } } },
    h('h2', {}, title), fields, err, h('div', { class: 'foot' }, h('button', { type: 'button', onclick: () => d.close() }, 'Vazgeç'), go));
  const d = h('dialog', { onclose: () => d.remove() }, form);
  document.body.append(d); d.showModal();
  return new Promise((r) => d.addEventListener('close', () => r(d.returnValue === 'ok')));
}
export const field = (label, el) => h('label', {}, h('span', {}, label), el);

// Tek çizgi kalınlığında özgün simgeler (24'lük ızgara).
const ICON = {
  video: 'M3 7.5h11.5v9H3zM14.5 11l6-3.2v8.4l-6-3.2', calendar: 'M4 6h16v14H4zM4 10.5h16M8.5 3.5V8M15.5 3.5V8', check: 'M5 4.5h14v15H5zM8.5 12l2.6 2.7 4.8-5.4', graph: 'M12 4.2a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6zM6 15a2.3 2.3 0 1 0 0 4.6A2.3 2.3 0 0 0 6 15zM18 15a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6zM10.9 8.5 7.2 15.2M13.1 8.5l3.7 6.7M8.3 17.3h7.4',
  wave: 'M3 10.5v3M6.6 8v8M10.2 4.5v15M13.8 7.5v9M17.4 9.5v5M21 11v2', lock: 'M5.5 10.5h13v9.5h-13zM8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3M12 14v2.6', mic: 'M12 3.5a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3zM5.8 11.2a6.2 6.2 0 0 0 12.4 0M12 17.4v3.4M8.8 20.8h6.4',
  sound: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9.2a4 4 0 0 1 0 5.6M18 6.8a7.4 7.4 0 0 1 0 10.4', user: 'M12 4.5a3.7 3.7 0 1 0 0 7.4 3.7 3.7 0 0 0 0-7.4zM4.8 20c.6-4 3.4-5.8 7.2-5.8s6.6 1.8 7.2 5.8', chat: 'M4 5h16v11.5H11l-4 3.5v-3.5H4z', gavel: 'M9.2 5.8l6 6M12.8 3l5.2 5.2-2.8 2.8L10 5.8zM7 8.8l5.2 5.2L9.4 16.8 4.2 11.6zM12.3 12l7.5 7.6',
  doc: 'M6 3.5h8.5L19 8v12.5H6zM14 3.5V8.5h5M9 12.5h7M9 16h7', left: 'M14.5 6 8.5 12l6 6', right: 'M9.5 6l6 6-6 6', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', chip: 'M7 7h10v10H7zM10 10h4v4h-4zM9.5 3.5V7M14.5 3.5V7M9.5 17v3.5M14.5 17v3.5M3.5 9.5H7M3.5 14.5H7M17 9.5h3.5M17 14.5h3.5', send: 'M4 11.5 20 4.5l-6.5 15.5-2.7-6.3z',
};
const FILL = { play: 'M8 5.5v13l10.5-6.5z', pause: 'M7.5 5.5h3v13h-3zM13.5 5.5h3v13h-3z', stop: 'M7 7h10v10H7z' };
const NS = 'http://www.w3.org/2000/svg';
export const svg = (t, a = {}, ...kids) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); e.append(...kids); return e; };
export const icon = (n) => svg('svg', { viewBox: '0 0 24 24', class: `ic ${FILL[n] ? 'fill' : ''}`, 'aria-hidden': 'true' }, svg('path', { d: ICON[n] ?? FILL[n] }));
/** Dalga biçimi. at(0..1) çalınan kısmı işaretler. */
export function bars(peaks, { min = 0.05 } = {}) {
  const top = Math.max(0.05, ...peaks), n = peaks.length, el = svg('svg', { class: 'bars', viewBox: `0 0 ${n * 4} 40`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const y = (v) => { const k = Math.max(min, v / top) * 38; return { y: 20 - k / 2, height: k }; }, r = peaks.map((v, i) => svg('rect', { x: i * 4 + 1, width: 1.7, ...y(v) })); el.append(...r);
  el.at = (p) => r.forEach((e, i) => e.classList.toggle('on', i < p * n));
  return el;
}
/** Sekmeler. Tüm paneller DOM'da kalır; seçilen görünür. */
export function tabs(items, active, onChange) {
  const btn = items.map(([k, label]) => h('button', { type: 'button', role: 'tab', id: `tab-${k}`, 'aria-controls': `pan-${k}`, onclick: () => show(k), onkeydown: (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const i = (items.findIndex(([x]) => x === k) + d + items.length) % items.length; show(items[i][0]); btn[i].focus(); } } }, label));
  const pan = items.map(([k, , body]) => h('div', { role: 'tabpanel', id: `pan-${k}`, 'aria-labelledby': `tab-${k}` }, body));
  const show = (k, quiet) => { items.forEach(([x], i) => { btn[i].setAttribute('aria-selected', String(x === k)); btn[i].tabIndex = x === k ? 0 : -1; pan[i].hidden = x !== k; }); if (!quiet) onChange?.(k); };
  show(items.some(([k]) => k === active) ? active : items[0][0], true);
  return { bar: h('div', { class: 'tabs', role: 'tablist' }, btn), pans: pan, show };
}
export const initials = (n) => { const m = /^Konuşmacı (\d+)$/.exec(n); return m ? m[1] : n.trim()[0]?.toLocaleUpperCase('tr') ?? '?'; };
