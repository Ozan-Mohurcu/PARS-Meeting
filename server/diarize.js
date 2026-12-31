import { fork } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, enginePriority } from './config.js';
import { joinWords } from './asr.js';

export const diarAvailable = () => ['segmentation.onnx', 'embedding.onnx'].every((f) => existsSync(path.join(ROOT, 'models', 'diar', f)));

/** Konuşmacı dönüşleri: [{t0,t1,spk}]. speakers bilinmiyorsa null verin. */
export function diarize(pcm, { speakers = null, threshold } = {}) {
  return new Promise((ok, bad) => {
    const c = fork(path.join(ROOT, 'server', 'diarize-worker.js'), { serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    try { os.setPriority(c.pid, enginePriority()); } catch {}
    let done = false;
    c.on('message', (m) => { done = true; m.error ? bad(new Error(m.error)) : ok(Object.assign(m.turns.sort((a, b) => a.t0 - b.t0), { rss: m.rss })); });
    c.on('error', bad);
    c.on('exit', (code) => done || bad(new Error(`Konuşmacı ayırma süreci kapandı (${code})`)));
    c.send({ pcm, speakers, threshold });
  });
}

const ov = (a, b) => Math.max(0, Math.min(a.t1, b.t1) - Math.max(a.t0, b.t0));

/** Sözcükleri konuşmacı dönüşlerine oturtur ve okunur parçalara böler. */
export function toSegments(words, turns, { maxGap = 1.2, maxLen = 28 } = {}) {
  const out = [];
  let cur = null;
  for (const w of words) {
    if (/^\s+$/.test(w.text)) continue;
    const span = { t0: w.start, t1: Math.max(w.end, w.start + 0.05) };
    let spk = null, best = 0;
    for (const t of turns) { const o = ov(span, t); if (o > best) (best = o), (spk = t.spk); }
    if (spk == null && turns.length) {
      const near = turns.map((t) => ({ t, d: Math.max(t.t0 - span.t1, span.t0 - t.t1) })).sort((a, b) => a.d - b.d)[0];
      if (near.d < 0.6) spk = near.t.spk;
    }
    const ended = cur && /[.!?…]$/.test(cur.words.at(-1).text);
    const cut = !cur || spk !== cur.spk || w.start - cur.t1 > maxGap || (ended && cur.t1 - cur.t0 > maxLen);
    if (cut) out.push((cur = { spk, t0: w.start, t1: w.end, words: [] }));
    cur.words.push(w);
    cur.t1 = Math.max(cur.t1, w.end);
  }
  // Tek sözcüklük sınır sıçramaları komşu cümleye aitse geri verilir.
  for (let i = 1; i < out.length - 1; i++) {
    const [a, b, c] = [out[i - 1], out[i], out[i + 1]];
    if (b.words.length === 1 && a.spk === c.spk && c.t0 - a.t1 < 1 && !/[.!?…]$/.test(a.words.at(-1).text)) {
      a.words.push(...b.words, ...c.words); a.t1 = c.t1; out.splice(i, 2); i--;
    }
  }
  return out.map((s) => ({ spk: s.spk, t0: s.t0, t1: s.t1, text: joinWords(s.words) })).filter((s) => s.text);
}

/**
 * Ses kümelerini altyazıdaki adlarla eşler. Emin değilse ad vermez.
 * Koşul: en az 3 sn örtüşme, eşleşen sürenin %60'ı ve ikinci adayın iki katı.
 */
export function nameSpeakers(turns, captions, { minSec = 3, share = 0.6, ratio = 2 } = {}) {
  const res = new Map();
  for (const spk of new Set(turns.map((t) => t.spk))) {
    const by = new Map();
    for (const t of turns) if (t.spk === spk) for (const c of captions) { const o = ov(t, c); if (o) by.set(c.name, (by.get(c.name) ?? 0) + o); }
    const r = [...by].sort((a, b) => b[1] - a[1]), sum = r.reduce((n, x) => n + x[1], 0);
    const ok = r.length && r[0][1] >= minSec && r[0][1] / sum >= share && r[0][1] >= ratio * (r[1]?.[1] ?? 0);
    res.set(spk, ok ? { name: r[0][0], confidence: +(r[0][1] / sum).toFixed(2) } : null);
  }
  return res;
}
