// Moderation: player reports, skin unlist/ban/delete, user warnings/suspensions/bans, and a log.
// Also: uploaded sound effects (short WAV clips) for fighter skins.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import { db } from './db.js';

const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
export const SFX_DIR = path.join(DATA_DIR, 'sfx');
fs.mkdirSync(SFX_DIR, { recursive: true });

db.exec(`
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL,           -- 'skin' | 'user'
  target_id INTEGER NOT NULL,
  target_user_id INTEGER,              -- the player responsible (skin creator or reported user)
  reason TEXT NOT NULL, details TEXT,
  status TEXT NOT NULL DEFAULT 'open', -- open | resolved | dismissed
  action TEXT, resolved_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS punishments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  admin_id INTEGER NOT NULL,
  kind TEXT NOT NULL,                  -- warning | suspend | ban | unban | skin-ban | skin-unlist | skin-delete
  until INTEGER, reason TEXT NOT NULL, target TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sounds (
  name TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);
const ucols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
for (const [c, d] of [['banned_until', 'INTEGER'], ['ban_reason', 'TEXT'], ['notice', 'TEXT'], ['created_at', 'TEXT']]) if (!ucols.includes(c)) db.exec(`ALTER TABLE users ADD COLUMN ${c} ${d}`);
// (fighter_skins.banned / .listed columns are added in fskins.js, where that table is created)

export const PERMANENT = 8.64e15; // "forever"
export const REASONS = ['Inappropriate or offensive drawing', 'Offensive name', 'Stolen / copyrighted art', 'Inappropriate sound', 'Harassment or bullying', 'Cheating or exploiting', 'Other'];

/** If a user is currently suspended or banned, returns { until, reason, permanent }. */
export function activeBan(user) {
  if (!user?.banned_until || user.banned_until < Date.now()) return null;
  return { until: user.banned_until, reason: user.ban_reason || 'Breaking the rules', permanent: user.banned_until >= PERMANENT };
}
export function banMessage(b) {
  return b.permanent
    ? `This account is permanently banned. Reason: ${b.reason}`
    : `This account is suspended until ${new Date(b.until).toLocaleString()}. Reason: ${b.reason}`;
}

// ---------- uploaded sound effects ----------
/** Accept only a small PCM WAV (the browser converts uploads to this format): ≤ 1.6 s, ≤ 200 KB. */
export function checkWav(buf) {
  if (buf.length > 200 * 1024) throw new Error('Sound must be under 200 KB.');
  if (buf.length < 44) throw new Error('Not a WAV file.');
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('Not a WAV file.');
  let p = 12, fmt = null, dataLen = null;
  while (p + 8 <= buf.length) {
    const id = buf.toString('ascii', p, p + 4), len = buf.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = { format: buf.readUInt16LE(p + 8), ch: buf.readUInt16LE(p + 10), rate: buf.readUInt32LE(p + 12), bits: buf.readUInt16LE(p + 22) };
    if (id === 'data') { dataLen = Math.min(len, buf.length - p - 8); break; }
    p += 8 + len + (len % 2);
  }
  if (!fmt || dataLen == null || fmt.format !== 1 || ![1, 2].includes(fmt.ch) || ![8, 16].includes(fmt.bits) || fmt.rate < 8000 || fmt.rate > 48000) throw new Error('Unsupported WAV format.');
  const secs = dataLen / (fmt.rate * fmt.ch * fmt.bits / 8);
  if (secs > 1.6) throw new Error('Sounds can be at most 1.5 seconds long.');
  return secs;
}
export const soundExists = (name) => /^[a-f0-9]{16}\.wav$/.test(name || '') && !!db.prepare('SELECT 1 FROM sounds WHERE name=?').get(name);

// ---------- routes ----------
export function registerModeration(app, { auth, getUser, kickUser, gate }) {
  const admin = (req, res, next) => (getUser(req.userId)?.is_admin ? next() : res.status(403).json({ error: 'Admins only.' }));
  const log = (userId, adminId, kind, reason, until = null, target = null) =>
    db.prepare('INSERT INTO punishments (user_id, admin_id, kind, until, reason, target) VALUES (?, ?, ?, ?, ?, ?)').run(userId, adminId, kind, until, reason, target);

  // upload a sound clip (already converted to a short WAV by the browser)
  // uploaded sounds can contain a voice and become public → parent verification needed for under-13s
  app.post('/api/sfx', auth, gate('publish_skins'), express.raw({ type: ['audio/wav', 'application/octet-stream'], limit: '210kb' }), (req, res) => {
    const today = db.prepare("SELECT COUNT(*) n FROM sounds WHERE user_id=? AND created_at > datetime('now', '-1 day')").get(req.userId).n;
    if (today >= 30) return res.status(429).json({ error: 'Upload limit reached for today (30 sounds).' });
    try { checkWav(req.body); } catch (e) { return res.status(400).json({ error: e.message }); }
    const name = crypto.createHash('sha256').update(req.body).digest('hex').slice(0, 16) + '.wav';
    fs.writeFileSync(path.join(SFX_DIR, name), req.body);
    db.prepare('INSERT OR IGNORE INTO sounds (name, user_id) VALUES (?, ?)').run(name, req.userId);
    res.json({ src: name });
  });
  app.get('/sfx/:name', (req, res) => {
    if (!soundExists(req.params.name)) return res.status(404).end();
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    res.type('audio/wav').sendFile(path.join(SFX_DIR, req.params.name));
  });

  // anyone can report a skin or a player
  app.get('/api/report-reasons', auth, (req, res) => res.json({ reasons: REASONS }));
  app.post('/api/reports', auth, (req, res) => {
    const { type, id, reason, details } = req.body || {};
    if (!['skin', 'user'].includes(type) || !REASONS.includes(reason)) return res.status(400).json({ error: 'Pick what you are reporting and why.' });
    const n = db.prepare("SELECT COUNT(*) n FROM reports WHERE reporter_id=? AND created_at > datetime('now', '-1 day')").get(req.userId).n;
    if (n >= 15) return res.status(429).json({ error: 'You have sent a lot of reports today. Thanks. A moderator will look at them.' });
    let targetId = Number(String(id).replace(/^u/, '')), targetUser = null;
    if (type === 'skin') targetUser = db.prepare('SELECT creator_id FROM fighter_skins WHERE id=?').get(targetId)?.creator_id;
    else targetUser = db.prepare('SELECT id FROM users WHERE id=?').get(targetId)?.id;
    if (!targetUser) return res.status(404).json({ error: 'Not found.' });
    if (targetUser === req.userId) return res.status(400).json({ error: "You can't report yourself." });
    const dup = db.prepare("SELECT 1 FROM reports WHERE reporter_id=? AND target_type=? AND target_id=? AND status='open'").get(req.userId, type, targetId);
    if (!dup) db.prepare('INSERT INTO reports (reporter_id, target_type, target_id, target_user_id, reason, details) VALUES (?, ?, ?, ?, ?, ?)')
      .run(req.userId, type, targetId, targetUser, reason, String(details || '').slice(0, 500));
    res.json({ ok: true });
  });

  app.post('/api/notice/ack', auth, (req, res) => { db.prepare('UPDATE users SET notice=NULL WHERE id=?').run(req.userId); res.json({ ok: true }); });

  // ----- admin: reports -----
  app.get('/api/admin/reports', auth, admin, (req, res) => {
    const status = ['open', 'resolved', 'dismissed'].includes(req.query.status) ? req.query.status : 'open';
    const rows = db.prepare(`SELECT r.*, a.username AS reporter, t.username AS target_user, t.banned_until
      FROM reports r JOIN users a ON a.id=r.reporter_id LEFT JOIN users t ON t.id=r.target_user_id
      WHERE r.status=? ORDER BY r.id DESC LIMIT 200`).all(status);
    for (const r of rows) {
      if (r.target_type === 'skin') {
        const s = db.prepare('SELECT id, name, kind, data, banned, listed, published, sales, price FROM fighter_skins WHERE id=?').get(r.target_id);
        r.skin = s ? { ...s, id: 'u' + s.id, data: JSON.parse(s.data) } : null;
      }
      r.sameTarget = db.prepare("SELECT COUNT(*) n FROM reports WHERE target_type=? AND target_id=? AND status='open'").get(r.target_type, r.target_id).n;
    }
    res.json({ reports: rows, openCount: db.prepare("SELECT COUNT(*) n FROM reports WHERE status='open'").get().n });
  });
  app.post('/api/admin/reports/:id', auth, admin, (req, res) => {
    const status = req.body?.status === 'dismissed' ? 'dismissed' : 'resolved';
    db.prepare('UPDATE reports SET status=?, action=?, resolved_by=? WHERE id=?').run(status, String(req.body?.action || status).slice(0, 100), req.userId, req.params.id);
    res.json({ ok: true });
  });

  // ----- admin: shop / skins -----
  app.get('/api/admin/skins', auth, admin, (req, res) => {
    const q = `%${String(req.query.q || '').slice(0, 40)}%`;
    const rows = db.prepare(`SELECT s.id, s.name, s.kind, s.data, s.sales, s.price, s.published, s.banned, s.listed, u.username AS creator, s.creator_id,
        (SELECT COUNT(*) FROM reports r WHERE r.target_type='skin' AND r.target_id=s.id AND r.status='open') AS reports
      FROM fighter_skins s JOIN users u ON u.id=s.creator_id WHERE (s.name LIKE ? OR u.username LIKE ?) ORDER BY reports DESC, s.id DESC LIMIT 200`).all(q, q);
    res.json({ skins: rows.map((r) => ({ ...r, id: 'u' + r.id, data: JSON.parse(r.data) })) });
  });
  app.post('/api/admin/skins/:id', auth, admin, (req, res) => {
    const sid = Number(String(req.params.id).replace(/^u/, '')), row = db.prepare('SELECT * FROM fighter_skins WHERE id=?').get(sid);
    if (!row) return res.status(404).json({ error: 'Not found' });
    const action = req.body?.action, reason = String(req.body?.reason || 'Breaks the skin guidelines').slice(0, 200);
    if (action === 'unlist') db.prepare('UPDATE fighter_skins SET listed=0 WHERE id=?').run(sid);
    else if (action === 'relist') db.prepare('UPDATE fighter_skins SET listed=1 WHERE id=?').run(sid);
    else if (action === 'ban') { db.prepare('UPDATE fighter_skins SET banned=1, listed=0 WHERE id=?').run(sid); db.prepare("UPDATE users SET fskin='p1' WHERE fskin=?").run('u' + sid); }
    else if (action === 'unban') db.prepare('UPDATE fighter_skins SET banned=0 WHERE id=?').run(sid);
    else if (action === 'delete') { db.prepare('DELETE FROM fighter_skins WHERE id=?').run(sid); db.prepare("UPDATE users SET fskin='p1' WHERE fskin=?").run('u' + sid); }
    else return res.status(400).json({ error: 'Unknown action.' });
    if (['unlist', 'ban', 'delete'].includes(action)) {
      log(row.creator_id, req.userId, 'skin-' + action, reason, null, `"${row.name}"`);
      db.prepare("UPDATE reports SET status='resolved', action=?, resolved_by=? WHERE target_type='skin' AND target_id=? AND status='open'").run('skin ' + action, req.userId, sid);
    }
    res.json({ ok: true });
  });

  // ----- admin: players -----
  app.get('/api/admin/users', auth, admin, (req, res) => {
    const q = `%${String(req.query.q || '').slice(0, 40)}%`;
    const rows = db.prepare(`SELECT u.id, u.username, u.tokens, u.fights_won, u.banned_until, u.ban_reason, u.is_admin,
        (SELECT COUNT(*) FROM reports r WHERE r.target_user_id=u.id AND r.status='open') AS reports,
        (SELECT COUNT(*) FROM fighter_skins s WHERE s.creator_id=u.id) AS skins,
        (SELECT COUNT(*) FROM punishments p WHERE p.user_id=u.id AND p.kind IN ('warning','suspend','ban')) AS strikes
      FROM users u WHERE u.username LIKE ? ORDER BY reports DESC, u.id DESC LIMIT 200`).all(q);
    res.json({ users: rows.map((u) => ({ ...u, ban: activeBan(u) })) });
  });

  /** kind: warning | suspend (days) | ban. Optionally pull all their skins from the shop. */
  app.post('/api/admin/users/:id/punish', auth, admin, (req, res) => {
    const target = getUser(Number(req.params.id));
    if (!target) return res.status(404).json({ error: 'Player not found.' });
    if (target.is_admin) return res.status(400).json({ error: "Admins can't be punished here." });
    const { kind, days, removeSkins } = req.body || {};
    const reason = String(req.body?.reason || '').trim().slice(0, 300);
    if (reason.length < 3) return res.status(400).json({ error: 'Write a reason. The player will see it.' });
    let until = null;
    if (kind === 'warning') db.prepare('UPDATE users SET notice=? WHERE id=?').run(`⚠️ Warning from a moderator: ${reason}`, target.id);
    else if (kind === 'suspend') {
      const d = Math.max(1, Math.min(365, Number(days) || 7)); until = Date.now() + d * 864e5;
      db.prepare('UPDATE users SET banned_until=?, ban_reason=? WHERE id=?').run(until, reason, target.id);
    } else if (kind === 'ban') { until = PERMANENT; db.prepare('UPDATE users SET banned_until=?, ban_reason=? WHERE id=?').run(until, reason, target.id); }
    else return res.status(400).json({ error: 'Pick a punishment.' });
    // Kick them out of live matches. Their next request shows the suspension screen with the reason
    // (the auth check signs them out at that moment), so they know why.
    if (kind !== 'warning') kickUser(target.id);
    if (removeSkins) db.prepare('UPDATE fighter_skins SET listed=0 WHERE creator_id=?').run(target.id);
    log(target.id, req.userId, kind, reason, until, kind === 'suspend' ? `${Math.round((until - Date.now()) / 864e5)} days` : null);
    db.prepare("UPDATE reports SET status='resolved', action=?, resolved_by=? WHERE target_user_id=? AND status='open' AND target_type='user'").run(kind, req.userId, target.id);
    res.json({ ok: true });
  });
  app.post('/api/admin/users/:id/unban', auth, admin, (req, res) => {
    db.prepare('UPDATE users SET banned_until=NULL, ban_reason=NULL WHERE id=?').run(req.params.id);
    log(Number(req.params.id), req.userId, 'unban', String(req.body?.reason || 'Lifted by admin').slice(0, 200));
    res.json({ ok: true });
  });

  app.get('/api/admin/log', auth, admin, (req, res) => {
    res.json({ log: db.prepare(`SELECT p.*, u.username AS user, a.username AS admin FROM punishments p
      JOIN users u ON u.id=p.user_id LEFT JOIN users a ON a.id=p.admin_id ORDER BY p.id DESC LIMIT 300`).all() });
  });
}
