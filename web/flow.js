// Akış haritası: toplantı → konu → karar → iş (sorumlu, vade) ve bağımlılıklar. Bağlar sunucudan kanıtıyla gelir;
// burada yalnızca konunun ait olduğu toplantıya bağı eklenir (kaydın kendisinden bilinen aitlik), başka bağ üretilmez.
import { S, editTask, editText, openSource } from './app.js';
import { api, clock, dialog, field, fmt, h, icon, put, short, svg, toast } from './util.js';
const COL = { meeting: 0, topic: 262, decision: 534, task: 830 }, NAME = { meeting: 'Toplantı', topic: 'Konu', decision: 'Karar', task: 'İş' }, IC = { meeting: 'calendar', topic: 'chat', decision: 'gavel', task: 'check' };

export async function flowView(main, id, side) {
  main.className = 'flowpage';
  const done = S.meetings.filter((m) => m.status === 'done').reverse();
  id ??= done[0]?.id;
  if (!id) { main.className = ''; put(main, h('h1', {}, 'Akış haritası'), h('p', { class: 'empty' }, 'İşlenmiş toplantı olduğunda konular, kararlar ve işler burada bağlanır.')); return; }
  const fetch1 = async () => { const r = await api('GET', `/api/meetings/${id}/flow`); r.nodes = r.nodes.filter((n) => n.kind !== 'person'); r.edges = r.edges.filter((e) => e.type !== 'assigned');
    if (r.nodes.length) { r.nodes.unshift({ id: 'meeting:0', kind: 'meeting', title: r.meeting.title, status: 'confirmed', pos: null }); r.edges.unshift(...r.nodes.filter((n) => n.kind === 'topic').map((n) => ({ id: `mt${n.id}`, src: 'meeting:0', dst: n.id, type: 'has', status: n.status, segment_id: n.segment_id }))); } return r; };
  let f = await fetch1(), sel = null, view = { x: 40, y: 40, k: 1 }, kinds = new Set(Object.keys(NAME)), only = 'all', who = '', q = '';
  const world = h('div', { class: 'world' }), wires = svg('svg', { width: 1, height: 1 }), canvas = h('div', { class: 'canvas', tabIndex: 0, 'aria-label': 'Akış tuvali. Ok tuşlarıyla kaydırın, artı ve eksiyle yakınlaştırın.' }, world), box = new Map(), panel = h('div', { class: 'inspect', hidden: true }), tip = h('p', { class: 'dim none' }, 'Ayrıntı, kaynak konuşma ve düzeltme için bir karta veya bağa tıklayın.'), pct = h('span', { 'aria-live': 'off' });
  const reload = async () => { f = await fetch1(); draw(); };
  const apply = () => { world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`; canvas.style.backgroundSize = `${22 * view.k}px ${22 * view.k}px`; canvas.style.backgroundPosition = `${view.x}px ${view.y}px`; pct.textContent = `%${Math.round(view.k * 100)}`; };
  const zoom = (k, cx = canvas.clientWidth / 2, cy = canvas.clientHeight / 2) => { const n = Math.max(0.25, Math.min(2, view.k * k)); view.x = cx - ((cx - view.x) * n) / view.k; view.y = cy - ((cy - view.y) * n) / view.k; view.k = n; apply(); };

  function layout() {
    // Her konu kendi bandını alır: önce karara bağlı işler, altında doğrudan konuya bağlı işler. Böylece çizgiler kartların arkasından geçmez.
    const at = new Map(), G = 18, hh = (n) => box.get(n.id).offsetHeight, kids = (n, k) => f.edges.filter((e) => e.src === n.id && e.type !== 'depends').map((e) => f.nodes.find((x) => x.id === e.dst)).filter((x) => x.kind === k).sort((p, q) => (p.t0 ?? 1e9) - (q.t0 ?? 1e9));
    const put1 = (n, y) => at.set(n.id, { x: COL[n.kind], y, w: box.get(n.id).offsetWidth, h: hh(n) }), stack = (list, y) => { for (const n of list) { put1(n, y); y += hh(n) + G; } return y; }, mid = (list) => (at.get(list[0].id).y + at.get(list.at(-1).id).y + at.get(list.at(-1).id).h) / 2;
    const dec = (d, y) => { const t = kids(d, 'task'), end = stack(t, y); put1(d, t.length ? Math.max(y, mid(t) - hh(d) / 2) : y); return Math.max(end, at.get(d.id).y + hh(d) + G); };
    let y = 0;
    for (const t of f.nodes.filter((n) => n.kind === 'topic').sort((p, q) => (p.t0 ?? 0) - (q.t0 ?? 0))) { const y0 = y, d = kids(t, 'decision'), k = kids(t, 'task'); for (const x of d) y = dec(x, y); y = stack(k, y); const all = [...d, ...k]; const c = (n) => at.get(n.id).y + at.get(n.id).h / 2; put1(t, all.length ? (c(all[0]) + c(all.at(-1))) / 2 - hh(t) / 2 : y0); y = Math.max(y, at.get(t.id).y + hh(t) + G) + 22; }
    for (const d of f.nodes.filter((n) => n.kind === 'decision' && !at.has(n.id))) y = dec(d, y);
    y = stack(f.nodes.filter((n) => n.kind === 'task' && !at.has(n.id)), y);
    const tp = f.nodes.filter((n) => n.kind === 'topic').map((n) => at.get(n.id)), root = f.nodes.find((n) => n.kind === 'meeting'); if (root) put1(root, tp.length ? (tp[0].y + tp.at(-1).y + tp.at(-1).h) / 2 - hh(root) / 2 : 0);
    for (const n of f.nodes) if (n.pos) Object.assign(at.get(n.id), n.pos);
    return at;
  }
  let at;
  // Dik köşeli, köşesi yuvarlatılmış bağ. Aynı sütundaki bağımlılık kartın sağından dolanır.
  const elbow = (x1, y1, xm, y2, x2) => { const dy = y2 - y1; if (Math.abs(dy) < 2) return `M${x1},${y1}H${x2}`; const r = Math.min(9, Math.abs(dy) / 2, Math.abs(xm - x1), Math.abs(x2 - xm)), v = Math.sign(dy), a = Math.sign(xm - x1), b = Math.sign(x2 - xm); return `M${x1},${y1}H${xm - a * r}Q${xm},${y1} ${xm},${y1 + v * r}V${y2 - v * r}Q${xm},${y2} ${xm + b * r},${y2}H${x2}`; };
  const path = (a, b, i = 0) => (b.x < a.x + a.w + 40 ? elbow(a.x + a.w, a.y + a.h / 2, Math.max(a.x + a.w, b.x + b.w) + 30 + i * 12, b.y + b.h / 2 + (i % 3) * 7, b.x + b.w + 1) : elbow(a.x + a.w, a.y + a.h / 2, a.x + a.w + 24, b.y + b.h / 2, b.x - 1));
  const shown = (n) => n.kind === 'meeting' || (kinds.has(n.kind) && (only === 'all' || n.status === only) && (!who || (n.kind === 'task' ? (n.assignee ?? '-') === who : f.edges.some((e) => e.src === n.id && f.nodes.some((k) => k.id === e.dst && (k.assignee === who || f.edges.some((g) => g.src === k.id && f.nodes.some((x) => x.id === g.dst && x.assignee === who))))))) && (!q || `${n.title} ${n.assignee ?? ''}`.toLocaleLowerCase('tr').includes(q)));
  function wire() {
    const defs = svg('defs', {}); defs.append(...[['ar', '#0f1c2a'], ['ad', '#476a88']].map(([i, c]) => { const m = svg('marker', { id: i, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 11, markerHeight: 11, markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' }); m.append(svg('path', { d: 'M0,0L8,4L0,8z', fill: c })); return m; }));
    const near = sel?.kind ? new Set(f.edges.filter((e) => e.src === sel.id || e.dst === sel.id).map((e) => e.id)) : new Set();
    let dn = 0;
    put(wires, defs, ...f.edges.flatMap((e) => { const a = f.nodes.find((n) => n.id === e.src), b = f.nodes.find((n) => n.id === e.dst), d = path(at.get(e.src), at.get(e.dst), e.type === 'depends' ? dn++ : 0), off = !shown(a) || !shown(b) || (only !== 'all' && e.status !== only);
      const hit = svg('path', { d, class: 'hitline', 'data-edge': e.id });
      return [svg('path', { d, class: `edge ${e.status} ${e.type} ${sel === e || near.has(e.id) ? 'on' : ''} ${off ? 'off' : ''}`, 'marker-end': `url(#${e.type === 'depends' ? 'ad' : 'ar'})` }), hit]; }));
    for (const n of f.nodes) { const el = box.get(n.id), p = at.get(n.id); el.style.left = `${p.x}px`; el.style.top = `${p.y}px`; el.classList.toggle('off', !shown(n)); el.classList.toggle('sel', sel === n); }
  }
  function draw() {
    if (sel) sel = f.nodes.find((n) => n.id === sel.id) ?? f.edges.find((e) => e.id === sel.id) ?? null;
    box.clear();
    put(world, wires, ...f.nodes.map((n) => { const el = h('div', { class: `node ${n.kind} ${n.status} ${n.state ?? ''}`, tabIndex: 0, role: 'button', dataset: { id: n.id }, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(n); } } },
      n.kind === 'task' ? h('button', { type: 'button', class: 'box', 'aria-label': n.state === 'done' ? 'Açık yap' : 'Tamamlandı yap', onclick: async () => { await api('PATCH', `/api/items/tasks/${n.id.split(':')[1]}`, { state: n.state === 'done' ? 'open' : 'done' }); await reload(); } }, n.state === 'done' && icon('check')) : icon(IC[n.kind]), h('b', {}, n.title),
      n.kind === 'meeting' && h('span', { class: 'm' }, fmt(f.meeting.starts_at, { day: 'numeric', month: 'long', year: 'numeric' })), n.kind === 'task' && [h('span', { class: 'm' }, n.assignee ?? 'Sorumlu belirsiz', icon('calendar'), n.due ? fmt(n.due, { day: 'numeric', month: 'short', year: 'numeric' }) : 'Vade belirsiz'), h('span', { class: `state-pill ${n.state === 'done' ? 'done' : ''}` }, n.state === 'done' ? 'Tamamlandı' : 'Açık')], n.status === 'inferred' && [' ', h('span', { class: 'state-pill wait' }, 'Onay bekliyor')], n.kind !== 'meeting' && h('span', { class: 'port', title: 'Bağımlılık için başka bir karta sürükleyin' })); box.set(n.id, el); return el; }));
    at = layout(); wire(); inspect();
  }
  const pick = (x) => { sel = x; wire(); inspect(); };
  function inspect() {
    panel.hidden = !sel; tip.hidden = !!sel; if (!sel) return;
    const x = sel, node = !!x.kind, t = node ? x.id.split(':')[0] : 'links', rid = node ? +x.id.split(':')[1] : x.link, own = node ? x.kind !== 'meeting' : !!x.link;
    const src = f.nodes.find((n) => n.id === x.src), dst = f.nodes.find((n) => n.id === x.dst), ev = node ? x : x.quote ? x : [dst, src].find((n) => n?.segment_id === x.segment_id && n.quote);
    const set = async (s) => { await api('PATCH', `/api/items/${t}/${rid}`, { status: s }); if (s === 'rejected') sel = null; await reload(); };
    const edit = () => (x.kind === 'task' ? editTask({ id: rid, text: x.title, assignee: x.assignee, due: x.due }, reload) : editText(t, { id: rid, text: x.title, title: x.title }, reload));
    const fact = (i, a, b) => [icon(i), h('dt', {}, a), h('dd', {}, b)], real = node ? x.kind !== 'meeting' : x.type !== 'has';
    put(panel, h('div', { class: 'row' }, h('span', { class: 'kind' }, icon(node ? IC[x.kind] : 'graph'), node ? NAME[x.kind] : { has: 'Toplantının konusu', contains: 'Konudaki karar', produces: 'Doğan iş', depends: 'Bağımlılık' }[x.type]), h('button', { class: 'quiet push', type: 'button', onclick: () => pick(null) }, 'Kapat')),
      h('h2', { class: node ? '' : 'rel' }, node ? x.title : x.type === 'depends' ? `Önce “${src.title}” tamamlanmalı, sonra “${dst.title}”` : `${src.title} → ${dst.title}`),
      real && h('dl', {}, x.kind === 'task' && [fact('user', 'Sorumlu', x.assignee ?? 'Belirsiz'), fact('calendar', 'Son tarih', x.due ? fmt(x.due, { day: 'numeric', month: 'long', year: 'numeric' }) : 'Belirsiz'), fact('check', 'Durum', x.state === 'done' ? 'Tamamlandı' : 'Açık')], fact('doc', 'Dayanak', x.status === 'confirmed' ? 'Onaylandı' : 'Konuşmadan çıkarıldı, onay bekliyor')),
      !real ? h('p', { class: 'dim' }, node ? `${f.nodes.length - 1} kayıt bu toplantıdan geliyor.` : 'Konu bu toplantının kaydında geçiyor.') : ev?.quote ? [h('blockquote', {}, `“${ev.quote}”`), h('button', { type: 'button', class: 'primary wide', onclick: () => openSource(id, ev.segment_id) }, icon('play'), `Konuşmaya git${ev.t0 != null ? `, ${clock(ev.t0)}` : ''}`)] : h('p', { class: 'dim' }, 'Elle eklendi; konuşma kaynağı yok.'),
      own && h('div', { class: 'row' }, x.status === 'inferred' && h('button', { class: 'ok', type: 'button', onclick: () => set('confirmed') }, 'Onayla'), node && h('button', { type: 'button', onclick: edit }, 'Düzelt'), node && h('button', { type: 'button', onclick: connect }, 'Bağla'), h('button', { class: 'quiet danger', type: 'button', onclick: () => set('rejected') }, 'Kaldır')));
  }
  async function link(src, dst) { try { await api('POST', `/api/meetings/${id}/links`, { src, dst }); toast('Bağ eklendi'); await reload(); } catch {} }
  async function connect() { const o = f.nodes.filter((n) => n.kind !== 'meeting' && n.id !== sel.id), from = sel.id; await dialog('Bağımlılık ekle', field('Bu tamamlanmadan hangisi başlayamaz?', h('select', { name: 'dst' }, o.map((n) => h('option', { value: n.id }, `${NAME[n.kind]}: ${n.title}`)))), { ok: 'Bağla', submit: (v) => api('POST', `/api/meetings/${id}/links`, { src: from, dst: v.dst }, { quiet: true }) }); await reload(); }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button || e.target.closest('.key,.box')) return;
    const el = e.target.closest('.node'), port = e.target.closest('.port'), sx = e.clientX, sy = e.clientY, v0 = { ...view }, n = el && f.nodes.find((x) => x.id === el.dataset.id), p0 = n && { ...at.get(n.id) }; let moved = false, tmp;
    if (port) { tmp = svg('path', { class: 'edge depends on' }); wires.append(tmp); }
    canvas.setPointerCapture(e.pointerId); if (!n) canvas.classList.add('pan');
    const mv = (m) => { const dx = m.clientX - sx, dy = m.clientY - sy; if (!moved && Math.hypot(dx, dy) < 4) return; moved = true;
      if (tmp) { const r = canvas.getBoundingClientRect(), x = (m.clientX - r.left - view.x) / view.k, y = (m.clientY - r.top - view.y) / view.k; tmp.setAttribute('d', `M${p0.x + p0.w},${p0.y + p0.h / 2} L${x},${y}`); }
      else if (n) { Object.assign(at.get(n.id), { x: p0.x + dx / view.k, y: p0.y + dy / view.k }); wire(); } else { view.x = v0.x + dx; view.y = v0.y + dy; apply(); } };
    const up = (m) => { canvas.removeEventListener('pointermove', mv); canvas.classList.remove('pan'); tmp?.remove();
      if (tmp) { const o = document.elementFromPoint(m.clientX, m.clientY)?.closest('.node'); if (o && o !== el && !o.classList.contains('meeting')) link(n.id, o.dataset.id); }
      else if (n && moved) { if (n.kind === 'meeting') return; n.pos = { x: at.get(n.id).x, y: at.get(n.id).y }; api('PUT', `/api/meetings/${id}/flow/pos`, { node: n.id, ...n.pos }); } else if (!moved) { const w = e.target.closest('.hitline'); pick(n ?? (w && f.edges.find((x) => x.id === w.dataset.edge)) ?? null); } };
    canvas.addEventListener('pointermove', mv); canvas.addEventListener('pointerup', up, { once: true }); canvas.addEventListener('pointercancel', () => canvas.removeEventListener('pointermove', mv), { once: true });
  });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); const r = canvas.getBoundingClientRect(); if (e.ctrlKey || !e.shiftKey) zoom(Math.exp(-e.deltaY * 0.0014), e.clientX - r.left, e.clientY - r.top); else { view.x -= e.deltaY; apply(); } }, { passive: false });
  canvas.addEventListener('keydown', (e) => { const d = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key]; if (d) { view.x += d[0]; view.y += d[1]; apply(); e.preventDefault(); } else if (e.key === '+') zoom(1.2); else if (e.key === '-') zoom(1 / 1.2); else if (e.key === 'Escape') pick(null); });
  const fit = () => { const v = [...at.values()]; if (!v.length) return; const x0 = Math.min(...v.map((p) => p.x)), y0 = Math.min(...v.map((p) => p.y)), x1 = Math.max(...v.map((p) => p.x + p.w)), y1 = Math.max(...v.map((p) => p.y + p.h)); view.k = Math.max(0.25, Math.min(1, (canvas.clientWidth - 80) / (x1 - x0), (canvas.clientHeight - 100) / (y1 - y0))); view.x = (canvas.clientWidth - (x1 - x0) * view.k) / 2 - x0 * view.k; view.y = Math.max(20, (canvas.clientHeight - 60 - (y1 - y0) * view.k) / 2) - y0 * view.k; apply(); };
  const line = (d) => { const s = svg('svg', { width: 40, height: 10 }); s.append(svg('path', { d: 'M0,5H32', class: `edge ${d}` }), svg('path', { d: 'M32,0.5L40,5L32,9.5z', fill: d === 'depends' ? '#476a88' : '#0f1c2a' })); return s; }, sq = (i, label, fn) => h('button', { type: 'button', 'aria-label': label, title: label, onclick: fn }, icon(i));
  const pick1 = (label, opts, fn) => h('select', { 'aria-label': label, onchange: (e) => { fn(e.target.value); wire(); } }, opts.map(([v, t]) => h('option', { value: v }, t))), people = [...new Set(f.nodes.filter((n) => n.kind === 'task').map((n) => n.assignee ?? '-'))];
  put(main, h('div', { class: 'flowbar' }, h('div', { class: 'ttl' }, h('h1', {}, 'Akış Haritası'), h('select', { 'aria-label': 'Toplantı', onchange: (e) => (location.hash = `#/akis/${e.target.value}`) }, done.map((m) => h('option', { value: m.id, selected: m.id === id }, `${m.title}, ${fmt(m.starts_at, { day: 'numeric', month: 'short', year: 'numeric' })}`)))),
    pick1('Dayanak', [['all', 'Dayanak: Tümü'], ['confirmed', 'Onaylananlar'], ['inferred', 'Onay bekleyenler']], (v) => { only = v; }), pick1('Sorumlu', [['', 'Sorumlu: Tümü'], ...people.map((p) => [p, p === '-' ? 'Sorumlu belirsiz' : p])], (v) => { who = v; }), h('input', { type: 'search', placeholder: 'Akışta ara', 'aria-label': 'Akışta ara', oninput: (e) => { q = e.target.value.toLocaleLowerCase('tr'); wire(); } }),
    h('div', { class: 'zoom' }, sq('minus', 'Uzaklaştır', () => zoom(1 / 1.2)), pct, sq('plus', 'Yakınlaştır', () => zoom(1.2)), sq('fit', 'Sığdır', () => fit()), sq('graph', 'Yeniden diz', async () => { await api('PUT', `/api/meetings/${id}/flow/pos`, { reset: true }); await reload(); fit(); }))), canvas);
  const kind = (k, label) => h('button', { type: 'button', 'aria-pressed': 'true', title: 'Göster veya soluklaştır', onclick: (e) => { kinds.has(k) ? kinds.delete(k) : kinds.add(k); e.currentTarget.setAttribute('aria-pressed', String(kinds.has(k))); wire(); } }, icon(IC[k]), label);
  canvas.append(h('div', { class: 'key' }, kind('topic', 'Konu'), kind('decision', 'Karar'), kind('task', 'İş'), h('span', {}, line(''), 'Onaylı'), h('span', {}, line('inferred'), 'Çıkarım'), h('span', {}, line('depends'), 'Bağımlılık')));
  side(panel, tip);
  if (!f.nodes.length) canvas.append(h('p', { class: 'empty', style: 'position:absolute;left:24px;top:14px' }, 'Bu toplantıda konu, karar veya iş bulunmadı. Bağ uydurulmaz; toplantı sayfasından elle ekleyebilirsiniz.'));
  await document.fonts.ready; draw(); fit();
  return () => { main.className = ''; };
}
