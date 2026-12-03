// Keeps the app's data safe on hosts with a temporary disk (like Render's free plan).
//
// The app works on a fast local SQLite file. When DATABASE_URL points to a Postgres database
// (for example a free Neon database), we:
//   • restore the latest saved copy of the SQLite file (and uploaded sound clips) on startup, and
//   • save a fresh copy every 5 seconds when something changed, and once more on shutdown.
// If the server crashes hard, at most the last ~5 seconds of changes can be lost.
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
const DB_FILE = path.join(DATA_DIR, 'study.db');
const SFX_DIR = path.join(DATA_DIR, 'sfx');
export const enabled = Boolean(process.env.DATABASE_URL);
// Hosts whose disk is wiped on restart (Render sets RENDER=true). Without a database, data won't survive there.
const ephemeralHost = Boolean(process.env.RENDER);

/** What the app shows the site owner about saving (no secrets). */
export const status = { mode: enabled ? 'postgres' : ephemeralHost ? 'not-saved' : 'local-disk', restored: null, lastSavedAt: null, lastError: null };
if (!enabled && ephemeralHost) console.error(`
  ⚠️⚠️⚠️  DATA IS NOT BEING SAVED  ⚠️⚠️⚠️
  This server's disk is wiped every time it restarts or sleeps, and DATABASE_URL is not set.
  Every account will disappear. Add DATABASE_URL (your Neon connection string) in Render → Environment.
`);
let pool = null;
const savedFiles = new Set();

function getPool() {
  // a small pool that lets idle connections close, so a free Neon database can go to sleep
  if (!pool) pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2, idleTimeoutMillis: 10000, connectionTimeoutMillis: 20000 });
  return pool;
}

async function ensureTables() {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS ps_snapshot (id INT PRIMARY KEY, data BYTEA NOT NULL, bytes INT NOT NULL, saved_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE TABLE IF NOT EXISTS ps_files (name TEXT PRIMARY KEY, data BYTEA NOT NULL, saved_at TIMESTAMPTZ NOT NULL DEFAULT now());`);
}

/** Run BEFORE the app opens its database: download the last saved copy, if any. */
export async function restore() {
  if (!enabled) return;
  fs.mkdirSync(SFX_DIR, { recursive: true });
  await ensureTables();
  const { rows } = await getPool().query('SELECT data, bytes, saved_at FROM ps_snapshot WHERE id=1');
  if (rows[0]) {
    for (const ext of ['', '-wal', '-shm']) fs.rmSync(DB_FILE + ext, { force: true });
    fs.writeFileSync(DB_FILE, rows[0].data);
    console.log(`💾 Restored data from Postgres (${Math.round(rows[0].bytes / 1024)} KB, saved ${rows[0].saved_at.toISOString()})`);
    status.restored = rows[0].saved_at.toISOString();
  } else { console.log('💾 Postgres connected. No saved data yet (first run).'); status.restored = 'first run'; }
  const files = await getPool().query('SELECT name, data FROM ps_files');
  for (const f of files.rows) { const p = path.join(SFX_DIR, f.name); if (!fs.existsSync(p)) fs.writeFileSync(p, f.data); savedFiles.add(f.name); }
  if (files.rows.length) console.log(`💾 Restored ${files.rows.length} uploaded sound(s).`);
}

/** Start saving copies. Call after the app has started. */
export function startSync(db) {
  if (!enabled) return null;
  let lastChanges = -1, busy = false;
  async function save(force = false) {
    if (busy) return; busy = true;
    try {
      const changes = db.prepare('SELECT total_changes() AS n').get().n;
      if (force || changes !== lastChanges) {
        // VACUUM INTO writes a consistent, compact copy of the live database.
        const tmp = path.join(DATA_DIR, '.snapshot.db');
        fs.rmSync(tmp, { force: true });
        db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
        const buf = fs.readFileSync(tmp); fs.rmSync(tmp, { force: true });
        await getPool().query(`INSERT INTO ps_snapshot (id, data, bytes) VALUES (1, $1, $2)
          ON CONFLICT (id) DO UPDATE SET data=EXCLUDED.data, bytes=EXCLUDED.bytes, saved_at=now()`, [buf, buf.length]);
        lastChanges = changes;
        status.lastSavedAt = new Date().toISOString(); status.lastError = null;
      }
      for (const name of fs.existsSync(SFX_DIR) ? fs.readdirSync(SFX_DIR) : []) {
        if (savedFiles.has(name) || !/^[a-f0-9]{16}\.wav$/.test(name)) continue;
        await getPool().query('INSERT INTO ps_files (name, data) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING', [name, fs.readFileSync(path.join(SFX_DIR, name))]);
        savedFiles.add(name);
      }
    } catch (e) { console.error('⚠️ Saving to Postgres failed (will retry):', e.message); status.lastError = e.message.slice(0, 200); }
    finally { busy = false; }
  }
  setInterval(save, 5000);
  // Render sends SIGTERM before restarting or redeploying: save one last time.
  for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, async () => { console.log('💾 Saving before shutdown…'); await save(true); await pool?.end().catch(() => {}); process.exit(0); });
  console.log('💾 Auto-save to Postgres is on (every 5 s when something changes).');
  return save;
}
