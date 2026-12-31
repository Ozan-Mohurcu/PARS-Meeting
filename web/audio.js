import { api } from './util.js';

async function pipe(stream, onChunk, extra) {
  const ctx = new AudioContext({ sampleRate: 16000 });
  await ctx.audioWorklet.addModule('/pcm-worklet.js');
  const all = [stream, extra].filter(Boolean), node = new AudioWorkletNode(ctx, 'pcm', { numberOfOutputs: 0 });
  node.port.onmessage = (e) => onChunk(e.data.pcm, e.data.level);
  for (const s of all) ctx.createMediaStreamSource(s).connect(node); // iki kaynak toplanır
  return () => { all.forEach((s) => s.getTracks().forEach((t) => t.stop())); if (ctx.state !== 'closed') ctx.close(); };
}
const micErr = (e) => new Error(e.name === 'NotAllowedError' ? 'Mikrofon izni verilmedi' : e.name === 'NotFoundError' ? 'Mikrofon bulunamadı' : e.message);
const mic = () => navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }).catch((e) => { throw micErr(e); });

/** Bas-konuş kaydı: bırakınca mikrofon kapanır, ses yalnızca metne çevrilir. */
export async function record(onLevel) {
  const parts = [], close = await pipe(await mic(), (b, l) => { parts.push(new Uint8Array(b)); onLevel?.(l); });
  return async () => { await new Promise((r) => setTimeout(r, 120)); close(); return new Blob(parts); };
}

// Bu sayfa yanlışlıkla başka bir PARS penceresinden paylaşılırsa tanınsın.
navigator.mediaDevices?.setCaptureHandleConfig?.({ handle: 'pars', permittedOrigins: [location.origin] });

const tabErr = (e) => new Error(e.name === 'NotAllowedError' ? 'Sekme paylaşımına izin verilmedi. Kayıt başlamadı.' : e.name === 'NotFoundError' ? 'Paylaşılacak sekme bulunamadı' : `Sekme paylaşılamadı (${e.name})`);
const QUIET = 0.004, QUIET_SEC = 15;

/**
 * Canlı toplantı yakalama. mode: mic | tab | tab+mic. İzin penceresini tarayıcı gösterir; izin verilmeden sunucuya bağlanılmaz.
 * tab+mic: sekme sesine kullanıcının mikrofonu eklenir. Mikrofonda EMA duyulabileceği için kayıt mikrofon kurallarına uyar.
 */
export async function capture(meetingId, mode, onEnd, onLevel, onQuiet) {
  let stream, extra = null, source = 'mic';
  if (mode !== 'mic') {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { suppressLocalAudioPlayback: false }, selfBrowserSurface: 'exclude', surfaceSwitching: 'exclude', systemAudio: 'exclude' }).catch((e) => { throw tabErr(e); });
    if (!stream.getAudioTracks().length) { stream.getTracks().forEach((t) => t.stop()); throw new Error('Paylaşımda ses yok. Sekmeyi seçip "Sekme sesini de paylaş" seçeneğini açın.'); }
    // EMA PARS sekmesinde çalar. Başka bir sekmenin sesinde EMA yoktur; pencere veya ekran sesinde olabilir, orada kapı kapalı kalır.
    const v = stream.getVideoTracks()[0];
    if (v?.getSettings().displaySurface === 'browser' && v.getCaptureHandle?.()?.handle !== 'pars') source = 'tab';
    stream.getVideoTracks().forEach((t) => t.stop());
    stream = new MediaStream(stream.getAudioTracks());
    if (mode === 'tab+mic') { source = 'mic'; extra = await mic().catch((e) => { stream.getTracks().forEach((t) => t.stop()); throw e; }); }
  } else stream = await mic();
  const ws = new WebSocket(`ws://${location.host}/ws/capture?meeting=${meetingId}&source=${source}`); ws.binaryType = 'arraybuffer';
  let close = () => [stream, extra].forEach((s) => s?.getTracks().forEach((t) => t.stop())), heard = mode === 'mic', from = performance.now();
  try {
    await new Promise((ok, bad) => { ws.onmessage = (e) => { const m = JSON.parse(e.data); m.ok ? ok() : bad(new Error(m.error)); }; ws.onerror = () => bad(new Error('Yakalama bağlantısı kurulamadı')); ws.onclose = () => bad(new Error('Yakalama reddedildi')); });
    close = await pipe(stream, (b, l) => {
      if (ws.readyState === 1) ws.send(b); onLevel?.(l);
      if (heard) return; if (l > QUIET) heard = true; else if (performance.now() - from > QUIET_SEC * 1000) { heard = true; onQuiet?.(); }
    }, extra);
  } catch (e) { close(); ws.close(); throw e; }
  const stop = () => { close(); if (ws.readyState < 2) ws.close(); };
  ws.onclose = () => { close(); onEnd?.(); };
  stream.getAudioTracks()[0].onended = () => { stop(); };
  return stop;
}

/** Her ses/video dosyasını tarayıcıda 16 kHz mono PCM'e çevirir; dosya ağa çıkmaz. */
export async function toPcm(file) {
  let buf; try { buf = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await file.arrayBuffer()); } catch { throw new Error('Bu dosyanın sesi okunamadı'); }
  const n = buf.length, ch = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i)), o = new Int16Array(n);
  for (let i = 0; i < n; i++) { let v = 0; for (const c of ch) v += c[i]; o[i] = Math.max(-1, Math.min(1, v / ch.length)) * 32767; }
  return o;
}

/** Deneysel, varsayılan kapalı: EMA konuşurken mikrofon kaydı susmasın. Gerçek hoparlör ve mikrofonla ölçülmedi (docs/TEST-PLANI.md, B). */
export const OVERLAP_KEY = 'pars.overlap', overlap = () => localStorage.getItem(OVERLAP_KEY) === '1';
export const speech = { level: 0, busy: false, last: null, sec: 0, pos: 0, peaks: [], stop() {} };
/** EMA'yı seslendirir. Çalarken sunucuya bildirir: bas-konuş kapanır, mikrofon kaydı susar. overlap açıksa metin de gider; kayıt sürer, EMA'nın sözleri transkriptten süzülür. */
export async function say(text, { sinkId, onState } = {}) {
  speech.stop();
  const blob = await (await api('POST', '/api/ema/say', { text }, { quiet: true })).blob();
  speech.last = text;
  const ctx = new AudioContext(sinkId ? { sinkId } : {});
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  await api('POST', '/api/ema/speaking', { on: true, ms: buf.duration * 1000, ...(overlap() ? { text } : {}) });
  const ch = buf.getChannelData(0), N = 64, w = Math.floor(ch.length / N); speech.sec = buf.duration; speech.pos = 0;
  speech.peaks = Array.from({ length: N }, (_, i) => { let m = 0; for (let j = i * w; j < (i + 1) * w; j += 4) m = Math.max(m, Math.abs(ch[j])); return m; });
  const s = ctx.createBufferSource(), an = ctx.createAnalyser(), d = new Uint8Array(256); an.fftSize = 512;
  s.buffer = buf; s.connect(an).connect(ctx.destination);
  return new Promise((ok) => {
    let on = true, t0 = 0;
    const tick = () => { if (!on) return; an.getByteTimeDomainData(d); let m = 0; for (const x of d) m = Math.max(m, Math.abs(x - 128)); speech.level = m / 128; speech.pos = Math.min(speech.sec, ctx.currentTime - t0); requestAnimationFrame(tick); };
    const end = () => { if (!on) return; on = false; speech.level = 0; speech.busy = false; speech.stop = () => {}; ctx.close(); api('POST', '/api/ema/speaking', { on: false }, { quiet: true }).catch(() => {}); onState?.(false); ok(); };
    s.onended = end; speech.stop = () => { try { s.stop(); } catch {} end(); };
    speech.busy = true; onState?.(true); t0 = ctx.currentTime; s.start(); tick();
  });
}
