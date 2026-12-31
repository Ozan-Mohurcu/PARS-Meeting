import { ema, LABEL } from './ema.js';
import { api, dialog, h, icon, put, svg, toast } from './util.js';
import { overlap, speech } from './audio.js';
import { orb } from './orb.js';

/** WebGL yoksa aynı düzenin durağan SVG karşılığı. */
function svgOrb(stage) {
  const s = svg('svg', { viewBox: '-390 -360 780 790', 'aria-hidden': 'true' }), add = (t, a) => s.append(svg(t, a));
  for (let i = 0; i < 120; i++) { const a = (i / 120) * Math.PI * 2, b = i === 30 || i === 90, r = b ? 252 : 262, q = b ? 276 : 268; add('line', { x1: Math.cos(a) * r, y1: Math.sin(a) * r, x2: Math.cos(a) * q, y2: Math.sin(a) * q, stroke: b ? '#eef1f2' : '#7d8890', 'stroke-width': 1.6 }); }
  [[200, 200, 0], [200, 60, -8], [200, 96, 14], [200, 150, 60], [200, 70, 84], [200, 128, -52]].forEach(([rx, ry, a]) => add('ellipse', { rx, ry, transform: `rotate(${a})`, fill: 'none', stroke: '#aab3b9', 'stroke-width': 1.3 }));
  add('path', { d: 'M-199 6A200 96 14 0 0 -40 92', fill: 'none', stroke: '#6f93b0', 'stroke-width': 13 }); add('path', { d: 'M30 58A200 96 14 0 0 196 -30', fill: 'none', stroke: '#d9dad7', 'stroke-width': 13 });
  const c = [[-78, -14], [-20, -78], [52, -60], [80, 14], [30, 76], [-52, 60]], m = [8, 2]; c.forEach((p, i) => add('path', { d: `M${m}L${p}L${c[(i + 1) % 6]}Z`, fill: ['#5a80a0', '#7296b2', '#3f617f', '#1c3148', '#16283b', '#294863'][i], stroke: '#86a5bd', 'stroke-width': 0.8 }));
  stage.prepend(s);
}
export async function studioView(main) {
  main.className = 'studio';
  const stage = h('div', { class: 'stage' }), state = h('p', { class: 'state', 'aria-live': 'polite' }, LABEL.idle);
  const core = orb(stage, { fallback: () => svgOrb(stage) }); window.__orb = core.stats;
  let last = null;
  const e = ema({ onMode: (m, lv) => { state.textContent = LABEL[m]; state.classList.toggle('live', m !== 'idle'); core.set(m, lv); }, onAnswer: (a) => { last = a; send.disabled = false; ex.hidden = true; } });
  const typing = (x) => x.target.closest?.('input,textarea,select,dialog,summary,button,a');
  const kd = (x) => { if (x.code === 'Space' && !x.repeat && !typing(x)) { x.preventDefault(); e.down(); } if (x.key === 'Escape') speech.stop(); }, ku = (x) => { if (x.code === 'Space' && !typing(x)) { x.preventDefault(); e.up(); } };
  document.addEventListener('keydown', kd); document.addEventListener('keyup', ku);

  // Toplantıya ses: varsayılan kapalı; her yanıt için ayrı onay ve seçilmiş çıkış aygıtı gerekir.
  const dev = h('select', { 'aria-label': 'Toplantı çıkış aygıtı', disabled: true }, h('option', { value: '' }, 'Aygıt seçin'));
  const allow = h('input', { type: 'checkbox', onchange: async () => { dev.disabled = !allow.checked; if (!allow.checked) return; const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications'); put(dev, h('option', { value: '' }, list.length ? 'Aygıt seçin' : 'Aygıt görünmüyor; önce bas-konuşla mikrofon izni verin'), ...list.map((d) => h('option', { value: d.deviceId }, d.label || 'Adsız aygıt'))); } });
  const send = h('button', { type: 'button', disabled: true, onclick: async () => { if (!allow.checked || !dev.value) return toast('Önce izin kutusunu açıp çıkış aygıtını seçin'); await dialog('Bu yanıt toplantıya gönderilsin mi?', h('p', {}, `"${last.spoken}" cümlesi "${dev.selectedOptions[0].text}" aygıtından çalınır ve toplantıdakiler duyar.`), { ok: 'Toplantıya gönder', submit: () => { e.tell(last.spoken, { sinkId: dev.value }); } }); } }, 'Son yanıtı toplantıya gönder');
  const ex = h('div', { class: 'chips' }, ['Açık işler neler?', 'Son kararlar neydi?', 'Sıradaki toplantı ne zaman?', 'Son toplantıyı özetle'].map((q) => h('button', { type: 'button', onclick: () => e.run(q) }, q)));
  const cpu = h('span', {}, icon('chip'), 'CPU'), poll = async () => { if (document.hidden) return; try { const r = await api('GET', '/api/load', null, { quiet: true }); if (r.cpu != null) cpu.lastChild.data = `Bilgisayar CPU: %${r.cpu}`; } catch {} };
  stage.append(h('header', {}, h('h1', {}, 'EMA Studio'), h('p', {}, 'Toplantı kayıtlarınızla konuşun')), state);
  put(main, stage, h('div', { class: 'console' }, e.toggle, e.form, ex, e.out, e.play, h('div', { class: 'talk' }, e.btn, e.hint, h('p', { class: 'dim' }, 'Boşluk tuşu da çalışır. Bu ses saklanmaz.')),
    h('details', {}, h('summary', {}, 'Toplantıya ses gönder (kapalı başlar)'), h('label', { class: 'sw' }, allow, 'Toplantıya ses göndermeye izin ver'), h('div', { class: 'stack' }, dev, send), h('p', { class: 'dim small', style: 'margin-top:12px' }, 'Kapalıyken EMA yalnızca sizin hoparlörünüzden duyulur. Göndermek için Meet mikrofonu olarak seçtiğiniz sanal bir ses kablosu gerekir.'))),
    h('footer', { class: 'foot-bar' }, h('span', {}, overlap() ? 'EMA konuşurken kayıt sürer (deneysel)' : 'EMA konuşurken kayıt kendi sesini almaz'), h('span', {}, icon('lock'), 'Çalışma modu: Yerel (CPU)'), cpu));
  poll(); const t0 = setTimeout(poll, 700), t = setInterval(poll, 3000);
  return () => { clearTimeout(t0); clearInterval(t); e.destroy(); core.destroy(); document.removeEventListener('keydown', kd); document.removeEventListener('keyup', ku); };
}
