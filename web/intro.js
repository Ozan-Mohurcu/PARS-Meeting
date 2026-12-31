// Açılış: varsa açılış videosu (web/media/pars-intro.mp4|webm; depoda yoktur) bir kez oynar, 5,5. saniyede kesilir, ardından PARS harfleri ve saydam zeminli fotoğraf (09-pars-hero.png) gelir.
// Video yoksa, hareket azaltma açıksa ya da oynatma başlamaz/takılır/bozulursa doğrudan fotoğraflı açılışa düşülür. Fotoğraftaki hareket iki boyutlu katman kaydırmadır; 3B model değildir.
import { $ } from './util.js';
const KEY = 'pars.intro', LEN = 2900, START = 2500, STALL = 1500, MAX = 5.5; // klip 10 sn; dosya C2PA imzası bozulmasın diye kesilmedi

/** Videoyu bir kez oynatır; bittiğinde, başlayamadığında, takıldığında ya da fade() çağrıldığında çözülür ve medya kaynağını bırakır. */
function film(el) {
  const v = $('video', el); let t, end;
  const done = new Promise((r) => { end = r; });
  const stop = () => { clearTimeout(t); if (!v.isConnected) return; v.pause(); v.removeAttribute('src'); v.load(); v.remove(); el.classList.remove('film'); end(); };
  // Oynatma hemen durur; kaynak, son kare yumuşakça kaybolduktan sonra bırakılır.
  const fade = () => { clearTimeout(t); v.pause(); setTimeout(stop, 450); };
  const out = () => { el.classList.remove('film'); fade(); };
  const watch = (ms) => { clearTimeout(t); t = setTimeout(stop, ms); };
  v.muted = true; v.onended = out; v.onerror = stop;
  v.onplaying = () => { el.classList.add('film'); watch(STALL); };
  v.ontimeupdate = () => { if (v.ended || v.paused) return; if (v.currentTime > MAX) out(); else watch(STALL); };
  watch(START); v.src = '/intro-film'; v.play().catch(stop);
  return { done, fade };
}

/** @param {Promise<boolean>} hasFilm sunucuda açılış videosu var mı */
export async function intro(hasFilm) {
  const el = $('#intro'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let timer, f; const gone = () => el.classList.contains('gone');
  const close = () => { if (gone()) return; clearTimeout(timer); el.classList.add('gone'); f?.fade(); sessionStorage.setItem(KEY, '1'); removeEventListener('keydown', close); setTimeout(() => el.remove(), calm ? 0 : 520); };
  if (sessionStorage.getItem(KEY)) return el.remove();
  $('button', el).onclick = close; addEventListener('keydown', close);
  const t0 = performance.now(), img = $('img', el), loaded = new Promise((r) => { img.onload = () => r(true); img.onerror = () => r(false); img.src = '/hero.png'; });
  if (!calm && await Promise.race([hasFilm, new Promise((r) => setTimeout(r, 1000, false))]) && !gone()) { f = film(el); await f.done; }
  // Fotoğraf açılıştan 1,5 sn sonrasına kadar beklenir; klip o süreyi doldurduysa biraz daha.
  const ok = await Promise.race([loaded, new Promise((r) => setTimeout(r, Math.max(400, 1500 - (performance.now() - t0)), false))]);
  if (gone()) return;
  img.hidden = !ok;
  el.classList.add(calm ? 'calm' : 'play');
  timer = setTimeout(close, calm ? 1200 : LEN + 250);
}
