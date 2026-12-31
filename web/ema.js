// EMA: soru kutusu, bas-konuş ve yanıt. Yan sütun ile Studio aynı bileşeni kullanır.
import { S, openSource } from './app.js';
import { api, bars, clock, h, icon, put, short } from './util.js';
import { record, say, speech } from './audio.js';

export const LLM_KEY = 'pars.llm', LABEL = { idle: 'EMA hazır', listen: 'EMA dinliyor', think: 'EMA kayıtlara bakıyor', speak: 'EMA konuşuyor' };
const HOLD = 'Konuşmak için basılı tutun';

export function ema({ onMode, onAnswer } = {}) {
  let mic = 0, stopRec = null, pressed = false, sound = localStorage.getItem('pars.voice') !== '0', ticker = 0;
  const out = h('div', { class: 'out', 'aria-live': 'polite' }), play = h('div', { class: 'pbar', hidden: true }), hint = h('p', { class: 'hint' }, HOLD);
  const inp = h('input', { placeholder: 'Kayıtlarda ara veya sor', 'aria-label': "EMA'ya soru", autocomplete: 'off' });
  const btn = h('button', { class: 'mic', type: 'button', 'aria-label': 'Basılı tut ve konuş' }, icon('mic'));
  const mode = (m) => { btn.classList.toggle('on', m === 'listen'); onMode?.(m, m === 'listen' ? () => mic : m === 'speak' ? () => speech.level : null); if (m === 'speak') playing(); else { clearInterval(ticker); play.hidden = true; } };
  function playing() {
    const w = bars(speech.peaks), at = h('span', { class: 'tm' });
    const tick = () => { w.at(speech.pos / speech.sec); at.textContent = `${clock(speech.pos)} / ${clock(speech.sec)}`; };
    put(play, h('span', {}, 'Yanıt okunuyor, yapay zekâ sesi'), w, at, h('button', { type: 'button', class: 'round', 'aria-label': 'Okumayı durdur', onclick: () => speech.stop() }, icon('stop'))); play.hidden = false; tick(); clearInterval(ticker); ticker = setInterval(tick, 100);
  }
  const tell = (text, o = {}) => say(text, { ...o, onState: (on) => mode(on ? 'speak' : 'idle') }).catch((e) => { mode('idle'); put(play, h('p', { class: 'err', role: 'alert' }, e.message)); play.hidden = false; });
  async function run(q) {
    if (!q.trim()) return;
    inp.value = ''; mode('think'); put(out, h('p', { class: 'q' }, q), h('p', { class: 'dim' }, 'Kayıtlara bakıyorum…'));
    try { const a = await api('POST', '/api/ema/ask', { question: q, voice: sound, llm: S.state?.llm && localStorage.getItem(LLM_KEY) === '1' }); put(out, h('p', { class: 'q' }, q), answer(a)); mode('idle'); onAnswer?.(a); if (sound) tell(a.spoken); return a; }
    catch (e) { put(out, h('p', { class: 'q' }, q), h('p', { class: 'err' }, e.message)); mode('idle'); }
  }
  const down = async () => { if (pressed) return; pressed = true; speech.stop(); btn.classList.add('on'); try { const r = await record((l) => (mic = l)); if (!pressed) return void (await r()); stopRec = r; mode('listen'); hint.textContent = 'Dinliyorum; bırakınca yanıtlarım'; } catch (e) { pressed = false; mode('idle'); hint.textContent = e.message; } };
  const up = async () => {
    if (!pressed) return; pressed = false; btn.classList.remove('on'); const r = stopRec; stopRec = null; if (!r) return; mode('think'); hint.textContent = HOLD;
    try { const b = await r(); if (b.size < 16000) { hint.textContent = 'Çok kısa oldu, biraz daha uzun basın'; return mode('idle'); } const { text } = await api('POST', '/api/ema/ptt', b); if (!text) { hint.textContent = 'Konuşma duyamadım'; return mode('idle'); } await run(text); } catch (e) { hint.textContent = e.message; mode('idle'); }
  };
  btn.addEventListener('pointerdown', (e) => { btn.setPointerCapture(e.pointerId); down(); }); for (const t of ['pointerup', 'pointercancel']) btn.addEventListener(t, up);
  btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); down(); } }); btn.addEventListener('keyup', (e) => e.key === 'Enter' && up());
  const toggle = h('label', { class: 'switch' }, icon('sound'), 'Sesli yanıt', h('input', { type: 'checkbox', role: 'switch', checked: sound, onchange: (e) => { sound = e.target.checked; localStorage.setItem('pars.voice', sound ? '1' : '0'); if (!sound) speech.stop(); } }));
  const form = h('form', { class: 'ask', onsubmit: (e) => { e.preventDefault(); run(inp.value); } }, inp, h('button', { class: 'round go', 'aria-label': 'Sor' }, icon('send')));
  addEventListener('blur', up);
  return { out, play, hint, btn, toggle, form, run, down, up, tell, stop() { speech.stop(); if (stopRec) stopRec(); stopRec = null; pressed = false; mode('idle'); hint.textContent = HOLD; }, destroy() { this.stop(); removeEventListener('blur', up); } };
}

const cite = (s, label) => h('button', { class: 'pill', type: 'button', title: s.quote, onclick: () => openSource(s.meeting_id, s.segment_id) }, icon('play'), label);
export function answer(a) {
  const line = (t) => h('p', {}, t.split(/(\[\d+\])/).map((x) => { const m = /^\[(\d+)\]$/.exec(x), s = m && a.sources[m[1] - 1]; return s ? h('sup', {}, h('button', { type: 'button', title: s.quote, 'aria-label': `Kaynak ${m[1]}`, onclick: () => openSource(s.meeting_id, s.segment_id) }, m[1])) : x; }));
  return h('div', { class: 'ans' }, h('div', { class: 'say' }, a.answer.split('\n').map(line)),
    a.sources.length > 0 && [h('p', { class: 'small dim' }, 'Kaynaklar'), h('ol', { class: 'srcs' }, a.sources.map((s, i) => h('li', {}, cite(s, [h('b', {}, `${i + 1}`), h('span', {}, `${s.meeting}, ${short(s.starts_at)}`), s.t0 != null && h('span', { class: 'tm' }, clock(s.t0))]))))],
    a.mode === 'llm' && h('p', { class: 'small dim' }, `Yerel LLM kaynaklardan toparladı, ${(a.ms / 1000).toFixed(1)} sn.`), a.llmNote && h('p', { class: 'small dim' }, a.llmNote));
}
/** Yan sütun düzeni. Sayfa değişse de aynı kutu kalır; kaynağa gidince yanıt kaybolmaz. */
export function emaSide() {
  const e = ema();
  e.el = h('section', { class: 'emabox' }, h('header', {}, h('div', {}, h('h2', {}, 'EMA'), h('p', { class: 'dim small' }, 'Toplantı asistanı')), e.toggle), h('div', { class: 'talk' }, e.btn, e.hint), e.form, e.play, e.out);
  return e;
}
