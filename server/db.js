import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, rmSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fold, ftsQuery } from './text.js';
import { extract } from './extract.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS series(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS meetings(
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, series_id INTEGER REFERENCES series(id) ON DELETE SET NULL,
  starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN('planned','live','done')),
  meet_url TEXT, agenda TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'live', is_demo INTEGER NOT NULL DEFAULT 0,
  keep_audio INTEGER NOT NULL DEFAULT 0, audio_file TEXT, ext_uid TEXT UNIQUE, platform TEXT CHECK(platform IN('meet','zoom','teams')));
CREATE TABLE IF NOT EXISTS people(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS participants(
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE, person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  consent TEXT NOT NULL DEFAULT 'pending' CHECK(consent IN('pending','granted','declined')), consent_at TEXT, consent_method TEXT,
  PRIMARY KEY(meeting_id, person_id));
CREATE TABLE IF NOT EXISTS speakers(
  id INTEGER PRIMARY KEY, meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE, label TEXT NOT NULL,
  person_id INTEGER REFERENCES people(id) ON DELETE SET NULL, source TEXT NOT NULL DEFAULT 'auto', UNIQUE(meeting_id, label));
CREATE TABLE IF NOT EXISTS segments(
  id INTEGER PRIMARY KEY, meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  speaker_id INTEGER REFERENCES speakers(id) ON DELETE SET NULL, t0 REAL NOT NULL, t1 REAL NOT NULL, text TEXT NOT NULL,
  source TEXT NOT NULL, edited INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS seg_m ON segments(meeting_id, t0);
CREATE TABLE IF NOT EXISTS topics(
  id INTEGER PRIMARY KEY, meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE, title TEXT NOT NULL,
  segment_id INTEGER REFERENCES segments(id) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'inferred', origin TEXT NOT NULL DEFAULT 'rule');
CREATE TABLE IF NOT EXISTS decisions(
  id INTEGER PRIMARY KEY, meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE, topic_id INTEGER REFERENCES topics(id) ON DELETE SET NULL,
  text TEXT NOT NULL, segment_id INTEGER REFERENCES segments(id) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'inferred', origin TEXT NOT NULL DEFAULT 'rule',
  CHECK(origin='manual' OR segment_id IS NOT NULL));
CREATE TABLE IF NOT EXISTS tasks(
  id INTEGER PRIMARY KEY, meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE, topic_id INTEGER REFERENCES topics(id) ON DELETE SET NULL,
  decision_id INTEGER REFERENCES decisions(id) ON DELETE SET NULL, text TEXT NOT NULL, assignee_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  assignee_label TEXT, due TEXT, due_text TEXT, segment_id INTEGER REFERENCES segments(id) ON DELETE CASCADE, state TEXT NOT NULL DEFAULT 'open' CHECK(state IN('open','done')),
  status TEXT NOT NULL DEFAULT 'inferred', origin TEXT NOT NULL DEFAULT 'rule', CHECK(origin='manual' OR segment_id IS NOT NULL));
CREATE TABLE IF NOT EXISTS links(
  id INTEGER PRIMARY KEY, meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE, src TEXT NOT NULL, dst TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'depends', segment_id INTEGER REFERENCES segments(id) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'inferred',
  origin TEXT NOT NULL DEFAULT 'rule', UNIQUE(meeting_id, src, dst), CHECK(origin='manual' OR segment_id IS NOT NULL));
CREATE TABLE IF NOT EXISTS node_pos(meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE, node TEXT NOT NULL, x REAL, y REAL, PRIMARY KEY(meeting_id, node));
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, at TEXT NOT NULL, meeting_id INTEGER, event TEXT NOT NULL, detail TEXT);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(kind UNINDEXED, ref UNINDEXED, meeting_id UNINDEXED, body, tokenize='unicode61', prefix='3 5');
`;

const FTS_KINDS = { segments: 'text', decisions: 'text', tasks: 'text', topics: 'title', meetings: 'title' };
export class HttpError extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; } }

export class Store {
  constructor(dir) {
    this.dir = dir;
    this.audioDir = path.join(dir, 'audio');
    mkdirSync(this.audioDir, { recursive: true });
    this.db = new DatabaseSync(path.join(dir, 'pars.db'));
    // TRUNCATE: OneDrive altında ayrı WAL/SHM dosyası bırakmaz. secure_delete: silinen sayfalar sıfırlanır.
    this.db.exec('PRAGMA journal_mode=TRUNCATE; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; PRAGMA busy_timeout=3000;');
    this.db.exec(SCHEMA);
    // Eski veritabanı: sütun eklenir, kayıtlara dokunulmaz. meet_url adı eski sürümlerden kalmadır; her platformun bağlantısını tutar.
    if (!this.db.prepare('PRAGMA table_info(meetings)').all().some((c) => c.name === 'platform')) this.db.exec("ALTER TABLE meetings ADD COLUMN platform TEXT CHECK(platform IN('meet','zoom','teams')); UPDATE meetings SET platform='meet' WHERE meet_url LIKE 'https://meet.google.com/%';");
    this.db.exec("INSERT INTO fts(fts, rank) VALUES('secure-delete', 1)");
    this.cache = new Map();
  }
  close() { this.db.close(); }
  q(sql) { let s = this.cache.get(sql); if (!s) this.cache.set(sql, (s = this.db.prepare(sql))); return s; }
  all(sql, ...a) { return this.q(sql).all(...a); }
  get(sql, ...a) { return this.q(sql).get(...a); }
  run(sql, ...a) { return this.q(sql).run(...a); }
  tx(fn) {
    if (this.inTx) return fn();
    this.db.exec('BEGIN IMMEDIATE'); this.inTx = true;
    try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; } finally { this.inTx = false; }
  }
  audit(meetingId, event, detail = null) { this.run('INSERT INTO audit(at,meeting_id,event,detail) VALUES(?,?,?,?)', new Date().toISOString(), meetingId, event, detail); }

  insert(table, row) {
    const k = Object.keys(row);
    const id = Number(this.run(`INSERT INTO ${table}(${k}) VALUES(${k.map(() => '?')})`, ...k.map((c) => row[c] ?? null)).lastInsertRowid);
    if (FTS_KINDS[table]) this.index(table, id, table === 'meetings' ? id : row.meeting_id, row[FTS_KINDS[table]]);
    return id;
  }
  index(kind, ref, meetingId, body) {
    this.run('DELETE FROM fts WHERE kind=? AND ref=?', kind, ref);
    if (body != null) this.run('INSERT INTO fts(kind,ref,meeting_id,body) VALUES(?,?,?,?)', kind, ref, meetingId, fold(body));
  }
  update(table, id, patch, allowed) {
    const k = Object.keys(patch).filter((c) => allowed.includes(c));
    if (!k.length) throw new HttpError(400, 'Değiştirilecek alan yok');
    const r = this.run(`UPDATE ${table} SET ${k.map((c) => `${c}=?`)} WHERE id=?`, ...k.map((c) => (typeof patch[c] === 'boolean' ? +patch[c] : patch[c])), id);
    if (!r.changes) throw new HttpError(404, 'Kayıt bulunamadı');
    const col = FTS_KINDS[table];
    if (col && k.includes(col)) this.index(table, id, table === 'meetings' ? id : this.get(`SELECT meeting_id m FROM ${table} WHERE id=?`, id).m, patch[col]);
  }
  remove(table, id) {
    if (FTS_KINDS[table]) this.run('DELETE FROM fts WHERE kind=? AND ref=?', table, id);
    if (!this.run(`DELETE FROM ${table} WHERE id=?`, id).changes) throw new HttpError(404, 'Kayıt bulunamadı');
  }

  person(name) {
    const n = String(name).trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!n) throw new HttpError(400, 'İsim boş olamaz');
    return this.get('SELECT id FROM people WHERE name=?', n)?.id ?? this.insert('people', { name: n });
  }
  meeting(id) {
    const m = this.get('SELECT m.*, s.name series FROM meetings m LEFT JOIN series s ON s.id=m.series_id WHERE m.id=?', id);
    if (!m) throw new HttpError(404, 'Toplantı bulunamadı');
    return m;
  }
  createMeeting({ title, starts_at, ends_at, series, participants = [], ...rest }) {
    if (!String(title ?? '').trim()) throw new HttpError(400, 'Toplantı adı gerekli');
    const s = new Date(starts_at), e = new Date(ends_at ?? s.getTime() + 36e5);
    if (isNaN(s) || isNaN(e) || e <= s) throw new HttpError(400, 'Tarih aralığı geçersiz');
    return this.tx(() => {
      const id = this.insert('meetings', { title: title.trim().slice(0, 200), starts_at: s.toISOString(), ends_at: e.toISOString(), series_id: series ? this.seriesId(series) : null, ...rest });
      for (const p of participants) this.addParticipant(id, p);
      return id;
    });
  }
  seriesId(name) { return this.get('SELECT id FROM series WHERE name=?', name.trim())?.id ?? this.insert('series', { name: name.trim() }); }
  addParticipant(mid, name) {
    const pid = this.person(name);
    this.run('INSERT OR IGNORE INTO participants(meeting_id,person_id) VALUES(?,?)', mid, pid);
    return pid;
  }

  // --- Onay kapısı ---
  consent(mid) {
    const p = this.all('SELECT p.person_id, pe.name, p.consent, p.consent_at, p.consent_method FROM participants p JOIN people pe ON pe.id=p.person_id WHERE p.meeting_id=? ORDER BY pe.name', mid);
    const missing = p.filter((x) => x.consent !== 'granted').map((x) => x.name);
    return { ok: p.length > 0 && !missing.length, missing, participants: p };
  }
  requireConsent(mid) {
    this.meeting(mid);
    const c = this.consent(mid);
    if (!c.ok) {
      this.audit(mid, 'capture_refused', `${c.missing.length} onay eksik`);
      throw new HttpError(403, c.participants.length ? `Onay eksik: ${c.missing.join(', ')}` : 'Önce katılımcıları ekleyin ve onaylarını kaydedin', { code: 'consent_required', missing: c.missing });
    }
  }
  setConsent(mid, personId, consent, method) {
    const r = this.run('UPDATE participants SET consent=?, consent_at=?, consent_method=? WHERE meeting_id=? AND person_id=?', consent, new Date().toISOString(), String(method ?? '').slice(0, 120) || null, mid, personId);
    if (!r.changes) throw new HttpError(404, 'Katılımcı bulunamadı');
    this.audit(mid, 'consent', `${personId}:${consent}`);
  }

  // --- Konuşmacı ve transkript ---
  speaker(mid, label, personId = null, source = 'auto') {
    const s = this.get('SELECT id FROM speakers WHERE meeting_id=? AND label=?', mid, label);
    return s?.id ?? this.insert('speakers', { meeting_id: mid, label, person_id: personId, source });
  }
  addSegment(mid, { speaker_id = null, t0, t1, text, source }) {
    return this.insert('segments', { meeting_id: mid, speaker_id, t0: Math.max(0, t0), t1: Math.max(t0, t1), text: text.trim(), source });
  }
  segments(mid) {
    return this.all(`SELECT s.id, s.t0, s.t1, s.text, s.source, s.edited, s.speaker_id, sp.label speaker_label, sp.person_id speaker_person_id, COALESCE(pe.name, sp.label, 'Konuşmacı ?') speaker
      FROM segments s LEFT JOIN speakers sp ON sp.id=s.speaker_id LEFT JOIN people pe ON pe.id=sp.person_id WHERE s.meeting_id=? ORDER BY s.t0, s.id`, mid);
  }

  /** Kural çıkarımını yeniler. Kullanıcının onayladığı, düzelttiği veya reddettiği kayıtlara dokunmaz. */
  analyze(mid) {
    const m = this.meeting(mid), segs = this.segments(mid);
    const people = this.all('SELECT pe.id, pe.name FROM participants p JOIN people pe ON pe.id=p.person_id WHERE p.meeting_id=?', mid);
    const r = extract(segs, people, m.starts_at);
    return this.tx(() => {
      for (const t of ['links', 'tasks', 'decisions', 'topics']) {
        for (const x of this.all(`SELECT id FROM ${t} WHERE meeting_id=? AND status='inferred' AND origin='rule'`, mid)) this.remove(t, x.id);
      }
      const kept = (t, seg) => this.all(`SELECT id, ${t === 'topics' ? 'title' : 'text'} body FROM ${t} WHERE meeting_id=? AND segment_id=?`, mid, seg);
      const ids = {};
      const put = (t, x, row) => {
        const same = kept(t, x.segment_id).find((k) => kept(t, x.segment_id).length === 1 || fold(k.body) === fold(x.text ?? x.title));
        ids[x.key] = same?.id ?? this.insert(t, { meeting_id: mid, segment_id: x.segment_id, ...row });
      };
      const fresh = new Set();
      for (const x of r.topics) put('topics', x, { title: x.title });
      for (const x of r.decisions) put('decisions', x, { text: x.text, topic_id: ids[x.topic] });
      // Aynı parçadan birden çok yeni iş çıkabilir; yalnızca önceden korunmuş kayıtla eşleştir.
      const preserved = new Map();
      for (const x of r.tasks) if (!preserved.has(x.segment_id)) preserved.set(x.segment_id, kept('tasks', x.segment_id));
      for (const x of r.tasks) {
        const old = preserved.get(x.segment_id).find((k) => !fresh.has(k.id));
        if (old) { fresh.add(old.id); ids[x.key] = old.id; continue; }
        ids[x.key] = this.insert('tasks', { meeting_id: mid, segment_id: x.segment_id, text: x.text, topic_id: ids[x.topic], decision_id: ids[x.decision], assignee_id: x.assignee_id, assignee_label: x.assignee_label, due: x.due, due_text: x.due_text });
      }
      for (const l of r.links) {
        const src = `tasks:${ids[l.src]}`, dst = `tasks:${ids[l.dst]}`;
        if (!this.get('SELECT 1 FROM links WHERE meeting_id=? AND src=? AND dst=?', mid, src, dst)) this.insert('links', { meeting_id: mid, src, dst, type: l.type, segment_id: l.segment_id });
      }
      return { topics: r.topics.length, decisions: r.decisions.length, tasks: r.tasks.length, links: r.links.length };
    });
  }

  tasks(where = '1', ...a) {
    return this.all(`SELECT k.*, COALESCE(pe.name, k.assignee_label) assignee, m.title meeting, m.starts_at meeting_at, s.t0, s.text quote
      FROM tasks k JOIN meetings m ON m.id=k.meeting_id LEFT JOIN people pe ON pe.id=k.assignee_id LEFT JOIN segments s ON s.id=k.segment_id
      WHERE k.status<>'rejected' AND ${where} ORDER BY k.due IS NULL, k.due, k.id`, ...a);
  }
  decisions(where = '1', ...a) {
    return this.all(`SELECT d.*, m.title meeting, m.starts_at meeting_at, s.t0, s.text quote FROM decisions d JOIN meetings m ON m.id=d.meeting_id LEFT JOIN segments s ON s.id=d.segment_id
      WHERE d.status<>'rejected' AND ${where} ORDER BY m.starts_at DESC, s.t0, d.id`, ...a);
  }
  detail(mid) {
    const m = this.meeting(mid);
    return {
      ...m, consent: this.consent(mid), segments: this.segments(mid),
      speakers: this.all('SELECT sp.*, pe.name FROM speakers sp LEFT JOIN people pe ON pe.id=sp.person_id WHERE meeting_id=? ORDER BY sp.id', mid),
      topics: this.all(`SELECT t.*, s.t0, s.text quote FROM topics t LEFT JOIN segments s ON s.id=t.segment_id WHERE t.meeting_id=? AND t.status<>'rejected' ORDER BY s.t0, t.id`, mid),
      decisions: this.decisions('d.meeting_id=?', mid), tasks: this.tasks('k.meeting_id=?', mid),
      carry: m.series_id ? this.carry(m) : [],
    };
  }
  /** Aynı serinin önceki toplantılarından kalan açık işler. */
  carry(m) { return this.tasks("k.state='open' AND m.series_id=? AND m.starts_at<?", m.series_id, m.starts_at); }

  brief(mid) {
    const m = this.meeting(mid);
    const prev = m.series_id ? this.get("SELECT id,title,starts_at FROM meetings WHERE series_id=? AND starts_at<? AND status='done' ORDER BY starts_at DESC LIMIT 1", m.series_id, m.starts_at) : null;
    const open = m.series_id ? this.carry(m) : [];
    const day = m.starts_at.slice(0, 10);
    return { meeting: m, prev: prev ?? null, decisions: prev ? this.decisions('d.meeting_id=?', prev.id) : [], open, overdue: open.filter((t) => t.due && t.due < day), agenda: m.agenda.split('\n').map((x) => x.trim()).filter(Boolean) };
  }

  flow(mid) {
    const d = this.detail(mid);
    const pos = new Map(this.all('SELECT * FROM node_pos WHERE meeting_id=?', mid).map((p) => [p.node, p]));
    const nodes = [], edges = [];
    const add = (id, kind, title, x = {}) => nodes.push({ id, kind, title, ...x, pos: pos.has(id) ? { x: pos.get(id).x, y: pos.get(id).y } : null });
    const src = (x) => ({ status: x.status, origin: x.origin, segment_id: x.segment_id, t0: x.t0 ?? null, quote: x.quote ?? null });
    for (const t of d.topics) add(`topics:${t.id}`, 'topic', t.title, src(t));
    for (const x of d.decisions) {
      add(`decisions:${x.id}`, 'decision', x.text, src(x));
      if (x.topic_id && d.topics.some((t) => t.id === x.topic_id)) edges.push({ id: `dt${x.id}`, src: `topics:${x.topic_id}`, dst: `decisions:${x.id}`, type: 'contains', status: x.status, segment_id: x.segment_id });
    }
    for (const k of d.tasks) {
      add(`tasks:${k.id}`, 'task', k.text, { ...src(k), due: k.due, due_text: k.due_text, assignee: k.assignee, state: k.state });
      const parent = k.decision_id && d.decisions.some((x) => x.id === k.decision_id) ? `decisions:${k.decision_id}` : k.topic_id && d.topics.some((t) => t.id === k.topic_id) ? `topics:${k.topic_id}` : null;
      if (parent) edges.push({ id: `kp${k.id}`, src: parent, dst: `tasks:${k.id}`, type: 'produces', status: k.status, segment_id: k.segment_id });
      if (k.assignee) {
        const pid = `people:${k.assignee_id ?? k.assignee_label}`;
        if (!nodes.some((n) => n.id === pid)) add(pid, 'person', k.assignee, { status: k.assignee_id ? 'confirmed' : 'inferred' });
        edges.push({ id: `ka${k.id}`, src: `tasks:${k.id}`, dst: pid, type: 'assigned', status: k.status, segment_id: k.segment_id });
      }
    }
    for (const l of this.all("SELECT l.*, s.t0, s.text quote FROM links l LEFT JOIN segments s ON s.id=l.segment_id WHERE l.meeting_id=? AND l.status<>'rejected'", mid)) {
      if (nodes.some((n) => n.id === l.src) && nodes.some((n) => n.id === l.dst)) edges.push({ id: `l${l.id}`, link: l.id, src: l.src, dst: l.dst, type: l.type, status: l.status, segment_id: l.segment_id, t0: l.t0, quote: l.quote });
    }
    return { meeting: { id: d.id, title: d.title, starts_at: d.starts_at, has_audio: !!d.audio_file, is_demo: d.is_demo }, nodes, edges };
  }

  search(q, { limit = 40, mode = 'AND', kinds, platform } = {}) {
    const e = ftsQuery(q, mode);
    if (!e) return [];
    const only = platform === undefined ? '' : 'AND meeting_id IN (SELECT id FROM meetings WHERE platform IS ?)';
    const rows = this.all(`SELECT kind, ref, meeting_id, bm25(fts) score FROM fts WHERE fts MATCH ? ${only} ORDER BY score LIMIT ?`, e, ...(only ? [platform] : []), limit * 3);
    const out = [];
    for (const r of rows) {
      if (kinds && !kinds.includes(r.kind)) continue;
      const m = this.get('SELECT title, starts_at, platform FROM meetings WHERE id=?', r.meeting_id);
      if (!m) continue;
      const base = { kind: r.kind, id: r.ref, meeting_id: r.meeting_id, meeting: m.title, starts_at: m.starts_at, platform: m.platform, score: r.score };
      if (r.kind === 'meetings') out.push({ ...base, text: m.title });
      else if (r.kind === 'segments') {
        const s = this.get("SELECT s.t0, s.text, COALESCE(pe.name, sp.label, 'Konuşmacı ?') speaker FROM segments s LEFT JOIN speakers sp ON sp.id=s.speaker_id LEFT JOIN people pe ON pe.id=sp.person_id WHERE s.id=?", r.ref);
        if (s) out.push({ ...base, segment_id: r.ref, ...s });
      } else {
        const c = FTS_KINDS[r.kind];
        const s = this.get(`SELECT x.${c} text, x.status, x.segment_id, s.t0 FROM ${r.kind} x LEFT JOIN segments s ON s.id=x.segment_id WHERE x.id=? AND x.status<>'rejected'`, r.ref);
        if (s) out.push({ ...base, ...s });
      }
      if (out.length >= limit) break;
    }
    return out;
  }

  audioPath(m) { return m.audio_file ? path.join(this.audioDir, path.basename(m.audio_file)) : null; }
  deleteAudio(mid) {
    const m = this.meeting(mid), f = this.audioPath(m);
    if (f && existsSync(f)) rmSync(f);
    this.run('UPDATE meetings SET audio_file=NULL WHERE id=?', mid);
  }
  /** Toplantıyı, sesini, arama kayıtlarını ve yalnız ona ait kişileri siler; dosyada kalıntı bırakmaz. */
  deleteMeeting(mid) {
    this.deleteAudio(mid);
    this.tx(() => {
      this.run('DELETE FROM fts WHERE meeting_id=?', mid);
      this.run('DELETE FROM meetings WHERE id=?', mid);
      this.run('DELETE FROM audit WHERE meeting_id=?', mid);
      this.run('DELETE FROM people WHERE id NOT IN (SELECT person_id FROM participants) AND id NOT IN (SELECT person_id FROM speakers WHERE person_id IS NOT NULL) AND id NOT IN (SELECT assignee_id FROM tasks WHERE assignee_id IS NOT NULL)');
      this.run('DELETE FROM series WHERE id NOT IN (SELECT series_id FROM meetings WHERE series_id IS NOT NULL)');
      this.audit(null, 'meeting_deleted');
    });
    this.db.exec("INSERT INTO fts(fts) VALUES('optimize')");
    this.db.exec('VACUUM');
  }
}
