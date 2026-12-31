// Karar/iş çıkarımını, kuralları görmeden yazılmış metinlerde ölçer: node scripts/eval-extract.js [dosya.json] [-v].
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { boot } from '../test/helpers.js';
const { meetings } = JSON.parse(readFileSync(process.argv[2]?.endsWith('.json') ? process.argv[2] : 'test/fixtures/heldout.json', 'utf8')), t = await boot(), verbose = process.argv.includes('-v');
const z = () => ({ tp: 0, fp: 0, fn: 0 }), R = { decisions: z(), tasks: z() }, f = { who: 0, whoWrong: 0, whoMissing: 0, due: 0, dueWrong: 0, dueMissing: 0, dueExtra: 0 }, log = [];
for (const m of meetings) {
  const { id } = (await t.call('POST', '/api/meetings', { title: m.title, starts_at: `${m.date}T10:00:00+03:00`, participants: m.participants })).body;
  const ppl = new Map(t.app.store.consent(id).participants.map((p) => [p.name, p.person_id])), seg = new Map();
  m.segments.forEach((s, i) => seg.set(t.app.store.addSegment(id, { t0: i * 8, t1: i * 8 + 7, text: s.text, speaker_id: t.app.store.speaker(id, s.speaker, ppl.get(s.speaker), 'import'), source: 'import' }), s.i));
  t.app.store.analyze(id); const d = t.app.store.detail(id);
  for (const k of ['decisions', 'tasks']) {
    const got = new Map(d[k].map((x) => [seg.get(x.segment_id), x])), gold = new Map(m.gold[k].map((x) => [x.i, x]));
    for (const [i, x] of got) {
      const g = gold.get(i); if (!g) { R[k].fp++; log.push(`FAZLA ${k}: ${m.segments[i]?.text}`); continue; } R[k].tp++;
      if (k === 'tasks') { if ((x.assignee ?? null) === g.assignee) f.who++; else x.assignee ? f.whoWrong++ : f.whoMissing++; if ((x.due ?? null) === g.due) f.due++; else if (!g.due) f.dueExtra++; else x.due ? f.dueWrong++ : f.dueMissing++; if ((x.due ?? null) !== g.due || (x.assignee ?? null) !== g.assignee) log.push(`ALAN ${m.date} ${x.assignee}/${x.due} beklenen ${g.assignee}/${g.due}: ${m.segments[i].text}`); }
    }
    for (const i of gold.keys()) if (!got.has(i)) { R[k].fn++; log.push(`KAÇAN ${k}: ${m.segments[i]?.text}`); }
  }
}
const pr = ({ tp, fp, fn }) => ({ tp, fp, fn, precision: +(tp / (tp + fp || 1)).toFixed(3), recall: +(tp / (tp + fn || 1)).toFixed(3) }), out = { segments: meetings.reduce((n, m) => n + m.segments.length, 0), decisions: pr(R.decisions), tasks: pr(R.tasks), fields: f };
mkdirSync('artifacts', { recursive: true }); writeFileSync('artifacts/eval-extract.json', JSON.stringify({ ...out, log }, null, 2)); console.log(JSON.stringify(out)); if (verbose) console.log(log.join('\n')); await t.close(); process.exit(0);
