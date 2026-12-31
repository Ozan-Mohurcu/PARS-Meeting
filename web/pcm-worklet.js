// 16 kHz bağlamdan 100 ms'lik s16le parçalar üretir.
class Pcm extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Int16Array(1600); this.n = 0; }
  process([inp]) {
    if (!inp.length) return true;
    let pk = 0;
    for (let i = 0; i < inp[0].length; i++) {
      let v = 0; for (const c of inp) v += c[i]; v = Math.max(-1, Math.min(1, v / inp.length)); pk = Math.max(pk, Math.abs(v));
      this.b[this.n++] = v * 32767;
      if (this.n === 1600) { const o = this.b.slice(); this.port.postMessage({ pcm: o.buffer, level: pk }, [o.buffer]); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('pcm', Pcm);
