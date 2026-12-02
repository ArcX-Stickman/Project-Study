// SQLite storage using Node's built-in driver (no native build step needed).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });

export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const db = new DatabaseSync(path.join(DATA_DIR, 'study.db'));

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL COLLATE NOCASE,
  pass_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0,
  streak INTEGER NOT NULL DEFAULT 0,
  last_day TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '📘',
  color TEXT NOT NULL DEFAULT '#6c5ce7',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'processing',
  error TEXT,
  source_name TEXT,
  subject TEXT,
  summary TEXT,
  data TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  lesson_idx INTEGER NOT NULL,
  q_idx INTEGER NOT NULL,
  correct INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS lesson_results (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  lesson_idx INTEGER NOT NULL,
  stars INTEGER NOT NULL,
  best_accuracy REAL NOT NULL,
  PRIMARY KEY (user_id, unit_id, lesson_idx)
);

CREATE TABLE IF NOT EXISTS ai_usage (
  user_id INTEGER NOT NULL,
  ts INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS image_cache (
  query TEXT PRIMARY KEY,
  result TEXT NOT NULL
);
`);

// Any unit that was mid-generation when the server stopped will never finish.
db.prepare(`UPDATE units SET status='error', error='Server restarted during generation. Delete and re-upload.' WHERE status='processing'`).run();

// Migrations: columns added after the first release.
const unitCols = db.prepare('PRAGMA table_info(units)').all().map((c) => c.name);
for (const [col, type] of [['source_path', 'TEXT'], ['source_mime', 'TEXT'], ['source_text', 'TEXT'], ['unit_hint', 'TEXT'], ['source_files', 'TEXT']]) {
  if (!unitCols.includes(col)) db.exec(`ALTER TABLE units ADD COLUMN ${col} ${type}`);
}

// Settings set from the in-app Settings page (e.g. AI provider and key). Stored only on this server.
db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
export const getSetting = (k) => db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value ?? null;
export const setSetting = (k, v) => (v == null || v === ''
  ? db.prepare('DELETE FROM settings WHERE key=?').run(k)
  : db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v)));

// Progression: gems, owned skins, equipped skin, finished trials.
const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
for (const [col, def] of [['gems', 'INTEGER NOT NULL DEFAULT 0'], ['owned', "TEXT NOT NULL DEFAULT '[]'"], ['is_admin', 'INTEGER NOT NULL DEFAULT 0']]) {
  if (!userCols.includes(col)) db.exec(`ALTER TABLE users ADD COLUMN ${col} ${def}`);
}
// The first account on a server is its admin (the person running it) and can change AI settings.
if (!db.prepare('SELECT 1 FROM users WHERE is_admin=1').get()) db.prepare('UPDATE users SET is_admin=1 WHERE id=(SELECT MIN(id) FROM users)').run();
db.exec(`CREATE TABLE IF NOT EXISTS trial_results (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, best REAL NOT NULL,
  PRIMARY KEY (user_id, unit_id, kind)
)`);
