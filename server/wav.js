/** PCM16 mono WAV okuma/yazma. Başka biçimler tarayıcıda 16 kHz mono PCM'e çevrilip gelir. */
export function wavEncode(pcm, rate = 16000) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

export function wavDecode(buf) {
  if (buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') throw new Error('WAV dosyası değil');
  let fmt, data;
  for (let p = 12; p + 8 <= buf.length; ) {
    const id = buf.toString('latin1', p, p + 4), n = buf.readUInt32LE(p + 4), b = p + 8;
    if (id === 'fmt ') fmt = { tag: buf.readUInt16LE(b), ch: buf.readUInt16LE(b + 2), rate: buf.readUInt32LE(b + 4), bits: buf.readUInt16LE(b + 14) };
    if (id === 'data') { data = buf.subarray(b, Math.min(buf.length, b + n)); break; }
    p = b + n + (n & 1);
  }
  if (!fmt || !data) throw new Error('WAV başlığı eksik');
  const bytes = fmt.bits / 8;
  const get = fmt.tag === 3 && fmt.bits === 32 ? (o) => data.readFloatLE(o) : fmt.bits === 16 ? (o) => data.readInt16LE(o) / 32768 : null;
  if (!get) throw new Error(`Desteklenmeyen WAV: ${fmt.bits} bit`);
  const n = Math.floor(data.length / bytes / fmt.ch);
  const outN = Math.floor((n * 16000) / fmt.rate);
  const out = Buffer.alloc(outN * 2);
  for (let i = 0; i < outN; i++) {
    const x = (i * fmt.rate) / 16000, a = Math.floor(x), t = x - a;
    let v = 0;
    for (let c = 0; c < fmt.ch; c++) {
      const A = get((a * fmt.ch + c) * bytes), B = a + 1 < n ? get(((a + 1) * fmt.ch + c) * bytes) : A;
      v += A + (B - A) * t;
    }
    out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round((v / fmt.ch) * 32767))), i * 2);
  }
  return out;
}
