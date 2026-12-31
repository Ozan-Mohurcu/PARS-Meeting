// Ayrı süreç: iş bitince kapanır, modeller bellekte kalmaz.
import { createRequire } from 'node:module';
import path from 'node:path';
import { ROOT } from './config.js';
const sherpa = createRequire(import.meta.url)('sherpa-onnx-node');
process.once('message', ({ pcm, speakers, threshold }) => {
  try {
    const D = path.join(ROOT, 'models', 'diar');
    const sd = new sherpa.OfflineSpeakerDiarization({
      segmentation: { pyannote: { model: path.join(D, 'segmentation.onnx') }, numThreads: 2 },
      embedding: { model: path.join(D, 'embedding.onnx'), numThreads: 2 },
      clustering: { numClusters: speakers ?? -1, threshold: threshold ?? 0.5 },
      minDurationOn: 0.2, minDurationOff: 0.5,
    });
    const i16 = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length & ~1)));
    const f = Float32Array.from(i16, (x) => x / 32768);
    const turns = sd.process(f).map((t) => ({ t0: t.start, t1: t.end, spk: t.speaker }));
    process.send({ turns, rss: process.memoryUsage().rss }, () => process.exit(0));
  } catch (e) { process.send({ error: e.message }, () => process.exit(1)); }
});
