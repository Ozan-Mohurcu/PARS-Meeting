import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { pipeline } from 'node:stream';
import { closeSync, createReadStream, existsSync, openSync, readSync, readFileSync, statSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { DEMO, ROOT, inOneDrive } from './config.js';
import { Store, HttpError } from './db.js';
import { Asr } from './asr.js';
import { Tts } from './tts.js';
import { Capture, EchoGate } from './capture.js';
import { diarAvailable } from './diarize.js';
import { ask } from './ema.js';
import { Llm } from './llm.js';
import { MeetBot, BOT_NAME } from './meet.js';
import { LINK_ERROR, PLATFORMS, parseLink } from '../web/platforms.js';
import { toDocx, toPdf, toTxt } from './exports.js';
import { parseIcs, parseTranscript } from './imports.js';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.webm': 'video/webm' };
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const FONTS = path.join(ROOT, 'node_modules', '@fontsource-variable', 'source-serif-4', 'files');
const FIELDS = {
  meetings: ['title', 'starts_at', 'ends_at', 'meet_url', 'platform', 'agenda', 'keep_audio'], segments: ['text', 'speaker_id'], topics: ['title', 'status'],
  decisions: ['text', 'status', 'topic_id'], tasks: ['text', 'status', 'state', 'topic_id', 'decision_id', 'assignee_id', 'assignee_label', 'due'], links: ['status'],
};
/** Dalga biçimi için gerçek tepe değerleri: her dilimin başından 8 KB okunur, dosyanın tümü belleğe alınmaz. */
function peaks(f, n = 150) {
  const size = statSync(f).size - 44, fd = openSync(f, 'r'), b = Buffer.alloc(8192), out = [];
  try { for (let i = 0; i < n; i++) { const got = readSync(fd, b, 0, b.length, 44 + Math.floor((size * i) / n / 2) * 2); let m = 0; for (let j = 0; j + 1 < got; j += 2) m = Math.max(m, Math.abs(b.readInt16LE(j))); out.push(+(m / 32768).toFixed(3)); } } finally { closeSync(fd); }
  return { sec: size / 32000, peaks: out };
}
/** Bilgisayarın iki çağrı arasındaki toplam CPU kullanımı ve bu sunucunun belleği. */
let cpu0 = null;
function load() {
  const c = os.cpus().reduce((a, { times: t }) => { a.idle += t.idle; a.all += t.user + t.nice + t.sys + t.idle + t.irq; return a; }, { idle: 0, all: 0 }), d = cpu0 && c.all - cpu0.all;
  const cpu = d > 0 ? Math.round(100 * (1 - (c.idle - cpu0.idle) / d)) : null; cpu0 = c;
  return { cpu, rssMb: Math.round(process.memoryUsage().rss / 1048576) };
}
const STATUS = ['inferred', 'confirmed', 'rejected'];

export function createApp({ dataDir, port, tts = new Tts(), asr = new Asr(), llm = new Llm(), meet = {}, film, diarize }) {
  const store = new Store(dataDir);
  // Önceki oturum çöktüyse yarım kalan ham ses diskte bırakılmaz.
  store.run("UPDATE meetings SET status='planned' WHERE status='live'");
  const token = randomBytes(24).toString('base64url');
  const clients = new Set();
  const emit = (event, data) => { const s = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`; for (const c of clients) c.write(s); };
  const gate = new EchoGate();
  const capture = new Capture({ store, asr, gate, emit, diarize });
  capture.cleanup();
  const bot = new MeetBot({ store, emit, profileDir: path.join(dataDir, 'meet-profile'), ...meet });
  const id = (x) => { const n = Number(x); if (!Number.isInteger(n) || n < 1) throw new HttpError(400, 'Geçersiz kimlik'); return n; };
  const recheck = (mid) => { capture.recheck(mid); if (bot.mid === mid && !store.consent(mid).ok) bot.leave('consent'); };

  function clean(table, b) {
    const o = {};
    for (const k of FIELDS[table]) if (k in b) o[k] = b[k];
    if ('status' in o && !STATUS.includes(o.status)) throw new HttpError(400, 'Geçersiz durum');
    if ('state' in o && !['open', 'done'].includes(o.state)) throw new HttpError(400, 'Geçersiz iş durumu');
    if (o.due && !/^\d{4}-\d\d-\d\d$/.test(o.due)) throw new HttpError(400, 'Vade YYYY-AA-GG olmalı');
    if (o.platform && !Object.hasOwn(PLATFORMS, o.platform)) throw new HttpError(400, 'Platform tanınmadı');
    // Bağlantı varsa platformu o belirler. Hata metni bağlantıyı yinelemez; içinde parola olabilir.
    if (o.meet_url) { const l = parseLink(o.meet_url); if (!l) throw new HttpError(400, LINK_ERROR); if (o.platform && o.platform !== l.platform) throw new HttpError(400, `Bağlantı ${PLATFORMS[l.platform].name} bağlantısı, seçilen platform ${PLATFORMS[o.platform].name}`); o.meet_url = l.url; o.platform = l.platform; }
    for (const k of ['text', 'title']) if (k in o && !(o[k] = String(o[k]).trim().slice(0, 4000))) throw new HttpError(400, 'Metin boş olamaz');
    for (const k of ['starts_at', 'ends_at']) if (k in o) { const d = new Date(o[k]); if (isNaN(d)) throw new HttpError(400, 'Tarih geçersiz'); o[k] = d.toISOString(); }
    for (const k of ['due', 'meet_url', 'platform', 'assignee_id', 'topic_id', 'decision_id']) if (o[k] === '') o[k] = null;
    return o;
  }
  /** Bir toplantıya ait kayıt başka toplantınınkine bağlanamaz. */
  const sameMeeting = (table, rid, mid) => { if (rid != null && store.get(`SELECT meeting_id m FROM ${table} WHERE id=?`, rid)?.m !== mid) throw new HttpError(400, 'Bağlanan kayıt bu toplantıya ait değil'); };

  const routes = [
    ['GET', '/api/state', () => ({ asr: asr.available(), diar: diarAvailable(), llm: llm.available(), tts: !!tts.available?.(), hero: existsSync(HERO), film: !!introFilm(), bot: bot.state, live: capture.live?.mid ?? null, jobs: Object.fromEntries(capture.jobs), botName: BOT_NAME, botOn: bot.enabled, demo: !!store.get('SELECT 1 FROM meetings WHERE is_demo=1 LIMIT 1') })],
    ['GET', '/api/meetings', () => store.all(`SELECT m.id, m.title, m.starts_at, m.ends_at, m.status, m.platform, m.is_demo, m.source, s.name series,
        (SELECT COUNT(*) FROM decisions WHERE meeting_id=m.id AND status<>'rejected') decisions, (SELECT COUNT(*) FROM tasks WHERE meeting_id=m.id AND status<>'rejected' AND state='open') open_tasks,
        (SELECT GROUP_CONCAT(pe.name, ', ') FROM participants p JOIN people pe ON pe.id=p.person_id WHERE p.meeting_id=m.id) people
        FROM meetings m LEFT JOIN series s ON s.id=m.series_id ORDER BY m.starts_at`)],
    ['POST', '/api/meetings', ({ b }) => { const x = clean('meetings', b); return { id: store.createMeeting({ ...x, meet_url: x.meet_url ?? null, agenda: String(x.agenda ?? '').slice(0, 4000), keep_audio: b.keep_audio ? 1 : 0, series: b.series ? String(b.series).slice(0, 120) : null, participants: (Array.isArray(b.participants) ? b.participants : []).filter((p) => String(p).trim()) }) }; }],
    ['GET', '/api/meetings/:id', ({ p }) => ({ ...store.detail(id(p.id)), draft: capture.draft(id(p.id)) })],
    ['PATCH', '/api/meetings/:id', ({ p, b }) => { const m = store.meeting(id(p.id)), x = clean('meetings', b); if ('platform' in x && !('meet_url' in x) && m.meet_url && x.platform !== m.platform) throw new HttpError(400, 'Platformu kayıtlı bağlantı belirliyor; önce bağlantıyı değiştirin'); if (new Date(x.ends_at ?? m.ends_at) <= new Date(x.starts_at ?? m.starts_at)) throw new HttpError(400, 'Bitiş başlangıçtan sonra olmalı'); store.update('meetings', m.id, x, FIELDS.meetings); if ('series' in b) store.run('UPDATE meetings SET series_id=? WHERE id=?', b.series ? store.seriesId(String(b.series)) : null, m.id); return { ok: true }; }],
    ['DELETE', '/api/meetings/:id', async ({ p }) => { const mid = id(p.id); store.meeting(mid); if (capture.jobs.has(mid)) throw new HttpError(409, 'Toplantı işleniyor, bitince silin'); if (capture.live?.mid === mid) capture.abort('deleted'); if (bot.mid === mid) await bot.leave('deleted'); store.deleteMeeting(mid); emit('changed', { meeting_id: mid }); return { ok: true }; }],
    ['DELETE', '/api/meetings/:id/audio', ({ p }) => { store.deleteAudio(id(p.id)); store.audit(id(p.id), 'audio_deleted'); return { ok: true }; }],
    ['POST', '/api/meetings/:id/participants', ({ p, b }) => { const mid = id(p.id); store.meeting(mid); const pid = store.addParticipant(mid, b.name); recheck(mid); return { id: pid }; }],
    ['DELETE', '/api/meetings/:id/participants/:pid', ({ p }) => { store.run('DELETE FROM participants WHERE meeting_id=? AND person_id=?', id(p.id), id(p.pid)); recheck(id(p.id)); return { ok: true }; }],
    ['POST', '/api/meetings/:id/consent', ({ p, b }) => { if (!['granted', 'declined', 'pending'].includes(b.consent)) throw new HttpError(400, 'Geçersiz onay'); store.setConsent(id(p.id), id(b.person_id), b.consent, b.method); recheck(id(p.id)); return store.consent(id(p.id)); }],
    ['GET', '/api/meetings/:id/peaks', ({ p }) => peaks(capture.audio(id(p.id)))],
    ['GET', '/api/load', () => load()],
    ['POST', '/api/meetings/:id/analyze', ({ p }) => store.analyze(id(p.id))],
    ['GET', '/api/meetings/:id/brief', ({ p }) => store.brief(id(p.id))],
    ['GET', '/api/meetings/:id/flow', ({ p }) => store.flow(id(p.id))],
    ['PUT', '/api/meetings/:id/flow/pos', ({ p, b }) => { store.meeting(id(p.id)); if (b.reset) store.run('DELETE FROM node_pos WHERE meeting_id=?', id(p.id)); else if (/^\w+:.{1,80}$/.test(b.node) && Number.isFinite(b.x) && Number.isFinite(b.y)) store.run('INSERT OR REPLACE INTO node_pos VALUES(?,?,?,?)', id(p.id), b.node, b.x, b.y); else throw new HttpError(400, 'Geçersiz konum'); return { ok: true }; }],
    ['POST', '/api/meetings/:id/links', ({ p, b }) => { const mid = id(p.id), parse = (n) => { const [t, r] = String(n).split(':'); if (!['tasks', 'decisions', 'topics'].includes(t)) throw new HttpError(400, 'Bu düğüm bağlanamaz'); sameMeeting(t, id(r), mid); return `${t}:${id(r)}`; }; const src = parse(b.src), dst = parse(b.dst); if (src === dst) throw new HttpError(400, 'Düğüm kendine bağlanamaz'); if (store.get("SELECT 1 FROM links WHERE meeting_id=? AND src=? AND dst=? AND status<>'rejected'", mid, src, dst)) throw new HttpError(409, 'Bu bağ zaten var'); store.run('DELETE FROM links WHERE meeting_id=? AND src=? AND dst=?', mid, src, dst); return { id: store.insert('links', { meeting_id: mid, src, dst, type: 'depends', status: 'confirmed', origin: 'manual' }) }; }],
    ['POST', '/api/meetings/:id/(?<table>topics|decisions|tasks)', ({ p, b }) => { const mid = id(p.id); store.meeting(mid); const x = clean(p.table, b); sameMeeting('topics', x.topic_id, mid); if (p.table === 'topics' ? !x.title : !x.text) throw new HttpError(400, 'Metin gerekli'); if (b.assignee) x.assignee_id = store.person(b.assignee); return { id: store.insert(p.table, { ...x, meeting_id: mid, status: 'confirmed', origin: 'manual' }) }; }],
    ['POST', '/api/meetings/:id/transcript', ({ p, raw }) => { const mid = id(p.id); store.requireConsent(mid); const rows = parseTranscript(raw.toString('utf8')); if (!rows.length) throw new HttpError(400, 'Dosyada konuşma bulunamadı'); const names = new Map(store.consent(mid).participants.map((x) => [x.name, x.person_id])), anon = new Map(); store.tx(() => { for (const s of store.all('SELECT id FROM segments WHERE meeting_id=?', mid)) store.remove('segments', s.id); store.run('DELETE FROM speakers WHERE meeting_id=?', mid); for (const r of rows) { const pid = names.get(r.name) ?? null, k = r.name ?? r.key ?? '?'; if (!pid && !anon.has(k)) anon.set(k, `Konuşmacı ${anon.size + 1}`); store.addSegment(mid, { ...r, speaker_id: store.speaker(mid, pid ? r.name : anon.get(k), pid, 'import'), source: 'import' }); } store.run("UPDATE meetings SET status='done' WHERE id=?", mid); }); return { segments: rows.length, ...store.analyze(mid) }; }, 'raw'],
    ['POST', '/api/meetings/:id/audio', async ({ p, raw, u }) => { const mid = id(p.id); store.requireConsent(mid); const n = Number(u.searchParams.get('speakers')); return capture.process(mid, raw.toString('latin1', 0, 4) === 'RIFF' ? capture.readWav(raw) : raw, { speakers: n >= 1 && n <= 12 ? n : null }); }, 'raw'],
    ['PATCH', '/api/items/:table/:id', ({ p, b }) => { if (!['segments', 'topics', 'decisions', 'tasks', 'links'].includes(p.table)) throw new HttpError(404, 'Yol yok'); const r = store.get(`SELECT meeting_id m FROM ${p.table} WHERE id=?`, id(p.id)); if (!r) throw new HttpError(404, 'Kayıt bulunamadı'); const x = clean(p.table, b); sameMeeting('topics', x.topic_id, r.m); sameMeeting('decisions', x.decision_id, r.m); sameMeeting('speakers', x.speaker_id, r.m); if ('assignee' in b) { x.assignee_id = String(b.assignee ?? '').trim() ? store.person(b.assignee) : null; x.assignee_label = null; } store.update(p.table, id(p.id), x, FIELDS[p.table]); if (p.table === 'segments' && 'text' in x) store.run('UPDATE segments SET edited=1 WHERE id=?', id(p.id)); return { ok: true }; }],
    ['PATCH', '/api/speakers/:id', ({ p, b }) => { const s = store.get('SELECT * FROM speakers WHERE id=?', id(p.id)); if (!s) throw new HttpError(404, 'Konuşmacı bulunamadı'); store.run("UPDATE speakers SET person_id=?, source='manual' WHERE id=?", String(b.name ?? '').trim() ? store.person(b.name) : null, s.id); return store.analyze(s.meeting_id); }],
    ['POST', '/api/capture/stop', () => capture.stop()],
    ['POST', '/api/capture/abort', () => (capture.abort('user'), { ok: true })],
    ['POST', '/api/meetings/:id/bot', ({ p }) => bot.join(id(p.id))],
    ['DELETE', '/api/bot', () => bot.leave('user')],
    ['GET', '/api/tasks', () => store.tasks()],
    ['GET', '/api/decisions', () => store.decisions()],
    ['GET', '/api/people', () => store.all('SELECT id, name FROM people ORDER BY name')],
    ['GET', '/api/search', ({ u }) => { const q = u.searchParams.get('q') ?? '', pf = u.searchParams.get('platform'); if (pf && pf !== 'none' && !Object.hasOwn(PLATFORMS, pf)) throw new HttpError(400, 'Platform tanınmadı'); const o = pf ? { platform: pf === 'none' ? null : pf } : {}, r = store.search(q, o); return r.length ? { mode: 'exact', results: r } : { mode: 'broad', results: store.search(q, { ...o, mode: 'OR', limit: 20 }) }; }],
    ['POST', '/api/import/ics', ({ raw }) => { const { events, recurring } = parseIcs(raw.toString('utf8')); let added = 0, skipped = 0; for (const e of events) { if (e.ext_uid && store.get('SELECT 1 FROM meetings WHERE ext_uid=?', e.ext_uid)) { skipped++; continue; } try { store.createMeeting({ ...e, ends_at: e.ends_at ?? undefined, source: 'ics' }); added++; } catch { skipped++; } } return { added, skipped, recurring }; }, 'raw'],
    ['POST', '/api/ema/ask', async ({ b }) => { const a = ask(store, b.question); if (b.voice) tts.warm?.(); return b.llm && a.sources.length ? llm.rewrite(a) : a; }],
    ['POST', '/api/ema/ptt', ({ raw }) => capture.ptt(raw), 'raw'],
    ['POST', '/api/ema/speaking', ({ b }) => { const ms = Number(b.ms) || 0; b.on ? gate.speaking(ms) : gate.stopped(); capture.played(b.text, b.on ? ms : null); return { ok: true }; }],
    ['GET', '/api/privacy', () => ({ dataDir, meetings: store.get('SELECT COUNT(*) n FROM meetings').n, audio: store.all('SELECT id, title FROM meetings WHERE audio_file IS NOT NULL'), dbBytes: statSync(path.join(dataDir, 'pars.db')).size, audioBytes: readdirSync(store.audioDir).reduce((n, f) => n + statSync(path.join(store.audioDir, f)).size, 0), onedrive: inOneDrive(dataDir), demo: DEMO, audit: store.all('SELECT * FROM audit ORDER BY id DESC LIMIT 60') })],
    ['DELETE', '/api/demo', () => { const d = store.all('SELECT id FROM meetings WHERE is_demo=1'); for (const m of d) store.deleteMeeting(m.id); emit('changed', {}); return { removed: d.length }; }],
  ].map(([method, pat, fn, body]) => ({ method, fn, body, rx: new RegExp(`^${pat.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`) }));

  const HERO = path.join(ROOT, 'design-references', '09-pars-hero.png');
  /** Açılış videosu: dosya konduğunda yeniden başlatmadan kullanılır, yoksa fotoğraflı açılış görünür. */
  const introFilm = () => (film ? [film] : ['mp4', 'webm'].map((x) => path.join(ROOT, 'web', 'media', `pars-intro.${x}`))).find((f) => existsSync(f));
  const same = (a) => { const x = Buffer.from(String(a ?? '')), y = Buffer.from(token); return x.length === y.length && timingSafeEqual(x, y); };
  // Çerezler porttan bağımsızdır; demo ve asıl uygulama birlikte açıkken çakışmasın diye ad portu taşır.
  const cookieName = () => `pars_${server.address()?.port}`;
  const authed = (req) => same((req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${cookieName()}=`))?.slice(cookieName().length + 1));
  const hostOk = (req) => { const p = server.address()?.port; return [`127.0.0.1:${p}`, `localhost:${p}`].includes(req.headers.host); };
  const originOk = (req) => !req.headers.origin ? !['cross-site', 'same-site'].includes(req.headers['sec-fetch-site']) : req.headers.origin === `http://${req.headers.host}`;

  async function readBody(req, max) {
    const c = []; let n = 0;
    for await (const x of req) { if ((n += x.length) > max) throw new HttpError(413, 'Dosya çok büyük'); c.push(x); }
    return Buffer.concat(c);
  }
  function send(res, status, body, type = 'application/json; charset=utf-8', h = {}) {
    res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...h });
    res.end(Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body));
  }
  function file(req, res, f, cache = 'no-cache') {
    const size = statSync(f).size, type = TYPES[path.extname(f)] ?? 'application/octet-stream';
    const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    if (r && +r[1] < size) {
      const a = +r[1], z = Math.min(r[2] ? +r[2] : size - 1, size - 1);
      res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${z}/${size}`, 'content-length': z - a + 1, 'accept-ranges': 'bytes', 'cache-control': 'no-store' });
      return void pipeline(createReadStream(f, { start: a, end: z }), res, () => {});
    }
    res.writeHead(200, { 'content-type': type, 'content-length': size, 'cache-control': cache, 'accept-ranges': 'bytes' });
    pipeline(createReadStream(f), res, () => {}); // istemci yarıda keserse dosya tanıtıcısı da kapanır
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('content-security-policy', CSP); res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('permissions-policy', 'microphone=(self), display-capture=(self), camera=(), geolocation=()');
    try {
      if (!hostOk(req)) throw new HttpError(421, 'Yalnızca yerel adresten erişilir');
      const u = new URL(req.url, `http://${req.headers.host}`), url = decodeURIComponent(u.pathname);
      if (!url.startsWith('/api/')) {
        if (req.method !== 'GET') throw new HttpError(405, 'Yöntem desteklenmiyor');
        if (url === '/hero.png') return existsSync(HERO) ? file(req, res, HERO) : void res.writeHead(204).end(); // görsel isteğe bağlı; yoksa açılış yalnızca yazıyı gösterir
        if (url === '/intro-film') { const f = introFilm(); if (!f) throw new HttpError(404, 'Açılış videosu yok'); return file(req, res, f); }
        if (/^\/fonts\/source-serif-4-[\w-]+\.woff2$/.test(url)) { const f = path.join(FONTS, path.basename(url)); if (existsSync(f)) return file(req, res, f, 'max-age=86400'); }
        const base = path.join(ROOT, 'web'), f = path.normalize(path.join(base, url === '/' ? 'index.html' : url));
        if (!f.startsWith(base + path.sep) || !existsSync(f) || !statSync(f).isFile()) throw new HttpError(404, 'Bulunamadı');
        if (url === '/') res.setHeader('set-cookie', `${cookieName()}=${token}; HttpOnly; SameSite=Strict; Path=/`);
        // Klip açık zeminlidir; açılış ilk kareden önce koyu görünüp parlamasın.
        if (url === '/' && introFilm()) return send(res, 200, readFileSync(f, 'utf8').replace('id="intro"', 'id="intro" class="light"'), TYPES['.html']);
        return file(req, res, f);
      }
      if (!authed(req)) throw new HttpError(401, 'Oturum yok; sayfayı yenileyin');
      if (!originOk(req)) throw new HttpError(403, 'Başka kökenden istek reddedildi');
      if (url === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write(': pars\n\n'); clients.add(res); return void req.on('close', () => clients.delete(res));
      }
      let m;
      if (req.method === 'GET' && (m = /^\/api\/meetings\/(\d+)\/audio\.wav$/.exec(url))) return file(req, res, capture.audio(+m[1]));
      if (req.method === 'GET' && (m = /^\/api\/meetings\/(\d+)\/export\.(txt|pdf|docx)$/.exec(url))) {
        const d = store.detail(+m[1]), [fn, type] = { txt: [toTxt, 'text/plain; charset=utf-8'], pdf: [toPdf, 'application/pdf'], docx: [toDocx, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'] }[m[2]];
        const name = `${d.title} ${d.starts_at.slice(0, 10)}.${m[2]}`.replace(/[\\/:*?"<>|\r\n]/g, '-');
        return send(res, 200, await fn(d), type, { 'content-disposition': `attachment; filename="toplanti-${d.id}.${m[2]}"; filename*=UTF-8''${encodeURIComponent(name).replace(/'/g, '%27')}` });
      }
      if (req.method === 'POST' && url === '/api/ema/say') { const b = JSON.parse(await readBody(req, 64e3)); return send(res, 200, await tts.say(b.text), 'audio/wav'); }
      const r = routes.find((x) => x.method === req.method && (m = x.rx.exec(url)));
      if (!r) throw new HttpError(404, 'Yol yok');
      const raw = ['POST', 'PATCH', 'PUT'].includes(req.method) ? await readBody(req, r.body === 'raw' ? 1200e6 : 1e6) : null;
      let b = {};
      if (raw?.length && r.body !== 'raw') { try { b = JSON.parse(raw); } catch { throw new HttpError(400, 'JSON okunamadı'); } if (!b || typeof b !== 'object') throw new HttpError(400, 'JSON nesnesi bekleniyor'); }
      send(res, 200, (await r.fn({ p: m.groups ?? {}, b, raw, u })) ?? { ok: true });
    } catch (e) {
      const s = e.status ?? (e instanceof SyntaxError || e instanceof URIError ? 400 : 500);
      if (s === 500) console.error(e);
      if (!res.headersSent) send(res, s, { error: e.message, ...(e.extra ?? {}) }); else res.end();
    }
  });
  server.requestTimeout = 0;

  const wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 });
  server.on('upgrade', (req, sock, head) => {
    const u = new URL(req.url, 'http://x');
    if (!hostOk(req) || !authed(req) || req.headers.origin !== `http://${req.headers.host}` || u.pathname !== '/ws/capture') return sock.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    const mid = Number(u.searchParams.get('meeting'));
    wss.handleUpgrade(req, sock, head, async (ws) => {
      const early = []; let L = null;
      ws.on('message', (d, bin) => { if (bin) L ? capture.live === L ? capture.push(d) : ws.close(4001, 'durdu') : early.push(d); });
      // Sekme kapanırsa konuşma kaybolmaz; o ana kadarki kayıt işlenir.
      ws.on('close', () => { if (L && capture.live === L) capture.stop().catch((e) => console.error(e.message)); });
      try { L = await capture.start(mid, { echoFree: u.searchParams.get('source') === 'tab' }); early.forEach((d) => capture.push(d)); ws.send(JSON.stringify({ ok: true })); } catch (e) { ws.send(JSON.stringify({ error: e.message, ...(e.extra ?? {}) })); ws.close(4003, 'reddedildi'); }
    });
  });

  return {
    store, capture, bot, gate, server, asr, tts, llm, token, emit,
    listen: () => new Promise((ok, bad) => { server.once('error', bad); server.listen(port, '127.0.0.1', () => ok(server.address().port)); }),
    async close() { capture.abort('shutdown'); await bot.leave('shutdown').catch(() => {}); for (const c of clients) c.end(); wss.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); asr.stop(); tts.stop(); llm.stop(); store.close(); },
  };
}
