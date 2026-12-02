// Children's privacy (COPPA-style) controls, modeled on "cabined accounts" used by large games:
//  • a neutral age gate (birth month + year only),
//  • under-13 accounts start CABINED: they can study and fight the CPU, but social, public and
//    third-party features stay OFF until a parent approves them,
//  • parents get a direct notice by email with a link to a Parent Dashboard where they can grant or
//    revoke each feature, download their child's data, or delete the account,
//  • unapproved under-13 accounts (and the parent's email) are deleted automatically after 14 days.
//
// IMPORTANT: code alone does not make a site legally compliant. See COMPLIANCE.md.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { db, getSetting } from './db.js';

export const CHILD_AGE = 13, PURGE_DAYS = 14;

// What a parent can turn on. "email" = parent's email consent is enough (data stays inside this site).
// "verified" = needs stronger verifiable parental consent, because data goes to a third party (AI providers)
// or becomes public (the marketplace / uploaded sounds).
export const FEATURES = {
  multiplayer: { level: 'email', label: 'Play live matches with other players', detail: 'Other players see an anonymous name like "Player-7F3K", never the username.' },
  friends: { level: 'email', label: 'Add friends by username and receive room invites', detail: 'Friends can see the username and when your child is online.' },
  create_skins: { level: 'email', label: 'Create private fighter skins (drafts only they can see)', detail: 'Drawings are stored on this site and are not shown to anyone else.' },
  publish_skins: { level: 'verified', label: 'Publish skins and upload sounds to the public marketplace', detail: 'Published drawings, names and sounds are visible to all players. Uploaded sounds could contain a voice.' },
  ai: { level: 'verified', label: 'Use the AI tutor and upload class material', detail: 'Uploaded files, answers and questions are sent to an outside AI provider (Google or Anthropic) to create lessons and feedback.' },
};

db.exec(`
CREATE TABLE IF NOT EXISTS outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, to_addr TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS consent_log (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, username TEXT, action TEXT NOT NULL, detail TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
`);
const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
for (const [c, d] of [['birth_ym', 'TEXT'], ['age_group', 'TEXT'], ['parent_email', 'TEXT'], ['consent', "TEXT NOT NULL DEFAULT 'none'"], ['perms', "TEXT NOT NULL DEFAULT '{}'"],
  ['parent_token', 'TEXT'], ['consent_requested_at', 'INTEGER'], ['alias', 'TEXT'], ['parent_mails_today', 'TEXT']]) if (!cols.includes(c)) db.exec(`ALTER TABLE users ADD COLUMN ${c} ${d}`);
// The site owner's own account is an adult.
db.prepare("UPDATE users SET age_group='adult' WHERE is_admin=1 AND age_group IS NULL").run();

export function ageFrom(ym) {
  const m = /^(\d{4})-(\d{2})$/.exec(ym || ''); if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), now = new Date();
  if (mo < 1 || mo > 12) return null;
  // Without the day we assume the birthday is at the END of the month (the safe side: never older than reality).
  let age = now.getFullYear() - y; if (now.getMonth() + 1 <= mo) age--;
  return age >= 0 && age < 120 ? age : null;
}
export const groupFor = (age) => (age < CHILD_AGE ? 'child' : age < 18 ? 'teen' : 'adult');
export const validEmail = (e) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(e || '');
const newAlias = () => 'Player-' + crypto.randomBytes(2).toString('hex').toUpperCase();
const perms = (u) => { try { return JSON.parse(u.perms || '{}'); } catch { return {}; } };

/** Is this user allowed to use a feature? Teens/adults: yes. Children: only with the right parental consent. */
export function can(user, feature) {
  if (!user) return false;
  if (user.age_group !== 'child') return true;
  const f = FEATURES[feature]; if (!f) return true;
  if (!['email', 'verified'].includes(user.consent) || !perms(user)[feature]) return false;
  return f.level === 'email' || user.consent === 'verified';
}
export function lockedMessage(user, feature) {
  const f = FEATURES[feature];
  if (f?.level === 'verified' && user.consent === 'email' && perms(user)[feature]) return '🔒 This feature needs extra parent verification, which this site has not set up yet.';
  return '🔒 This needs a parent\'s OK. Ask your parent to check their email for the Project Study link (you can resend it from the banner).';
}
/** Name other players see: children get an anonymous alias. */
export const displayName = (u) => (u?.age_group === 'child' ? u.alias || 'Player' : u?.username);
export function kidInfo(u) {
  const out = { age_group: u.age_group || null, needsBirthday: !u.birth_ym && !u.is_admin, consent: u.consent, alias: u.alias };
  if (u.age_group === 'child') out.can = Object.fromEntries(Object.keys(FEATURES).map((k) => [k, can(u, k)]));
  return out;
}

// ---------- email (SMTP if configured, otherwise an outbox the site owner can read in the Admin panel) ----------
let transport = null;
async function sendMail(to, subject, body) {
  const info = db.prepare('INSERT INTO outbox (to_addr, subject, body) VALUES (?, ?, ?)').run(to, subject, body);
  if (!process.env.SMTP_URL) { console.log(`📧 (no SMTP_URL set; saved to Admin → Outbox) To: ${to} · ${subject}`); return false; }
  try {
    if (!transport) { const nm = (await import('nodemailer')).default; transport = nm.createTransport(process.env.SMTP_URL); }
    await transport.sendMail({ from: process.env.MAIL_FROM || 'Project Study <no-reply@example.com>', to, subject, text: body });
    db.prepare('UPDATE outbox SET sent=1 WHERE id=?').run(info.lastInsertRowid);
    return true;
  } catch (e) { console.error('email failed:', e.message); return false; }
}
const operator = () => ({ name: getSetting('operator_name') || '(site owner name not set)', email: getSetting('operator_email') || '(contact email not set)' });

/** The "direct notice" to a parent, with the consent link. */
async function sendConsentEmail(u, origin) {
  const op = operator(), link = `${origin}/#/parent/${u.parent_token}`;
  const body = `Hello,

Your child created an account on Project Study, a study website with learning games, using the username "${u.username}". They told us they are under ${CHILD_AGE}.

WHAT WE COLLECTED SO FAR: a username, a password (stored scrambled), birth month and year, and your email address (only so we can ask for your permission). As your child uses the site we also store their study progress, game scores and any skins they draw.

WHAT IS ON WITHOUT YOUR PERMISSION: studying the built-in lessons and playing against the computer. We do not show ads, sell data or track your child across other websites.

WHAT NEEDS YOUR PERMISSION:
${Object.values(FEATURES).map((f) => `  • ${f.label}${f.level === 'verified' ? ' (needs extra verification)' : ''}`).join('\n')}

Open the Parent Dashboard to choose what to allow, see and download your child's data, or delete the account:
${link}

If you do nothing, the account and your email address are deleted automatically in ${PURGE_DAYS} days.

Privacy policy: ${origin}/#/privacy
Questions: ${op.name}, ${op.email}`;
  await sendMail(u.parent_email, `Your child's Project Study account: your permission is needed`, body);
}

export function originOf(req) { return process.env.PUBLIC_URL || `${req.headers['x-forwarded-proto'] || req.protocol}://${req.headers['x-forwarded-host'] || req.headers.host}`; }
const logConsent = (u, action, detail = '') => db.prepare('INSERT INTO consent_log (user_id, username, action, detail) VALUES (?, ?, ?, ?)').run(u.id, u.username, action, detail);

/** Everything we store about a user, as JSON (for "download my data" and parents). */
export function exportUser(userId) {
  const u = db.prepare('SELECT id, username, alias, birth_ym, age_group, parent_email, consent, perms, xp, streak, gems, tokens, fights_won, fskin, created_at FROM users WHERE id=?').get(userId);
  if (!u) return null;
  return {
    account: { ...u, perms: JSON.parse(u.perms || '{}') },
    classes: db.prepare('SELECT id, name, emoji, created_at FROM courses WHERE user_id=?').all(userId),
    units: db.prepare('SELECT id, course_id, title, source_name, subject, created_at FROM units WHERE user_id=?').all(userId),
    lesson_results: db.prepare('SELECT unit_id, lesson_idx, stars, best_accuracy FROM lesson_results WHERE user_id=?').all(userId),
    answers: db.prepare('SELECT unit_id, lesson_idx, q_idx, correct, created_at FROM attempts WHERE user_id=?').all(userId),
    fighter_skins: db.prepare('SELECT id, name, kind, published, price, sales, created_at FROM fighter_skins WHERE creator_id=?').all(userId),
    friends: db.prepare(`SELECT u.username, f.status FROM friends f JOIN users u ON u.id = CASE WHEN f.from_id=? THEN f.to_id ELSE f.from_id END WHERE f.from_id=? OR f.to_id=?`).all(userId, userId, userId),
    uploaded_sounds: db.prepare('SELECT name, created_at FROM sounds WHERE user_id=?').all(userId),
    reports_made: db.prepare('SELECT target_type, reason, created_at FROM reports WHERE reporter_id=?').all(userId),
    consent_history: db.prepare('SELECT action, detail, created_at FROM consent_log WHERE user_id=?').all(userId),
    exported_at: new Date().toISOString(),
  };
}
/** Permanently delete a user and everything that belongs to them. */
export function deleteUser(userId, why) {
  const u = db.prepare('SELECT id, username FROM users WHERE id=?').get(userId); if (!u) return;
  logConsent(u, 'account-deleted', why);
  for (const s of db.prepare('SELECT source_path, source_files FROM units WHERE user_id=?').all(userId)) {
    const paths = [s.source_path, ...(s.source_files ? JSON.parse(s.source_files).map((f) => f.path) : [])].filter(Boolean);
    for (const p of paths) fs.rmSync(p, { force: true });
  }
  db.prepare('DELETE FROM users WHERE id=?').run(userId); // courses, units, skins, friends, sessions… cascade
}

/** Delete under-13 accounts whose parent never answered (and the parent email with them). */
export function purgeUnconsented() {
  const cutoff = Date.now() - PURGE_DAYS * 864e5;
  const rows = db.prepare("SELECT id FROM users WHERE age_group='child' AND consent IN ('none','pending') AND consent_requested_at < ?").all(cutoff);
  for (const r of rows) deleteUser(r.id, `no parental consent within ${PURGE_DAYS} days`);
  if (rows.length) console.log(`🧹 Deleted ${rows.length} under-13 account(s) with no parental consent.`);
  return rows.length;
}

// ---------- routes ----------
export function registerKids(app, { auth, getUser, publicUser, hashPw }) {
  const admin = (req, res, next) => (getUser(req.userId)?.is_admin ? next() : res.status(403).json({ error: 'Admins only.' }));

  /** Called by signup and by the one-time birthday prompt for older accounts. */
  app.setAge = async (userId, birthYm, parentEmail, req) => {
    const age = ageFrom(birthYm);
    if (age == null || age < 3) throw new Error('Pick your birth month and year.');
    const group = groupFor(age);
    if (group === 'child') {
      if (!validEmail(parentEmail)) throw new Error("Enter your parent or guardian's email address.");
      const token = crypto.randomBytes(24).toString('hex');
      db.prepare("UPDATE users SET birth_ym=?, age_group='child', parent_email=?, consent='pending', perms='{}', parent_token=?, consent_requested_at=?, alias=COALESCE(alias, ?) WHERE id=?")
        .run(birthYm, String(parentEmail).trim().toLowerCase(), token, Date.now(), newAlias(), userId);
      const u = getUser(userId); logConsent(u, 'consent-requested'); await sendConsentEmail(u, originOf(req));
    } else db.prepare('UPDATE users SET birth_ym=?, age_group=? WHERE id=?').run(birthYm, group, userId);
  };

  app.post('/api/birthday', auth, async (req, res) => {
    const u = getUser(req.userId);
    if (u.birth_ym) return res.status(400).json({ error: 'Your birthday is already set.' });
    try { await app.setAge(u.id, String(req.body?.birth_ym || ''), req.body?.parent_email, req); res.json({ user: publicUser(getUser(u.id)) }); }
    catch (e) { res.status(400).json({ error: e.message }); }
  });

  app.post('/api/parent/resend', auth, async (req, res) => {
    const u = getUser(req.userId);
    if (u.age_group !== 'child') return res.status(400).json({ error: 'Not needed.' });
    const today = new Date().toISOString().slice(0, 10), [day, n] = (u.parent_mails_today || '').split(':');
    const count = day === today ? Number(n) : 0;
    if (count >= 3) return res.status(429).json({ error: 'We already emailed your parent 3 times today. Try tomorrow.' });
    if (req.body?.parent_email) {
      if (!validEmail(req.body.parent_email)) return res.status(400).json({ error: 'That email doesn\'t look right.' });
      db.prepare('UPDATE users SET parent_email=? WHERE id=?').run(String(req.body.parent_email).trim().toLowerCase(), u.id);
    }
    db.prepare('UPDATE users SET parent_mails_today=? WHERE id=?').run(`${today}:${count + 1}`, u.id);
    await sendConsentEmail(getUser(u.id), originOf(req));
    res.json({ ok: true });
  });

  // ----- Parent Dashboard (no login: the secret link in the email IS the key) -----
  const byToken = (t) => (/^[a-f0-9]{48}$/.test(t || '') ? db.prepare("SELECT * FROM users WHERE parent_token=? AND age_group='child'").get(t) : null);
  app.get('/api/parent/:token', (req, res) => {
    const u = byToken(req.params.token); if (!u) return res.status(404).json({ error: 'This link is not valid anymore.' });
    res.json({
      child: { username: u.username, alias: u.alias, birth_ym: u.birth_ym, consent: u.consent, perms: perms(u), xp: u.xp, created_at: u.created_at, purgeDays: PURGE_DAYS },
      features: FEATURES, operator: operator(),
    });
  });
  app.post('/api/parent/:token/consent', (req, res) => {
    const u = byToken(req.params.token); if (!u) return res.status(404).json({ error: 'This link is not valid anymore.' });
    if (!req.body?.agree) return res.status(400).json({ error: 'Please confirm you are the parent or legal guardian.' });
    const p = {}; for (const k of Object.keys(FEATURES)) p[k] = !!req.body?.perms?.[k];
    const level = u.consent === 'verified' ? 'verified' : 'email';
    db.prepare('UPDATE users SET consent=?, perms=? WHERE id=?').run(level, JSON.stringify(p), u.id);
    logConsent(u, 'consent-granted', JSON.stringify(p));
    res.json({ ok: true });
  });
  app.post('/api/parent/:token/revoke', (req, res) => {
    const u = byToken(req.params.token); if (!u) return res.status(404).json({ error: 'Not found' });
    db.prepare("UPDATE users SET consent='revoked', perms='{}' WHERE id=?").run(u.id);
    db.prepare('DELETE FROM friends WHERE from_id=? OR to_id=?').run(u.id, u.id);
    db.prepare('UPDATE fighter_skins SET listed=0 WHERE creator_id=?').run(u.id);
    logConsent(u, 'consent-revoked'); res.json({ ok: true });
  });
  app.get('/api/parent/:token/export', (req, res) => {
    const u = byToken(req.params.token); if (!u) return res.status(404).json({ error: 'Not found' });
    logConsent(u, 'data-exported-by-parent');
    res.setHeader('Content-Disposition', `attachment; filename="project-study-${u.username}.json"`);
    res.json(exportUser(u.id));
  });
  app.post('/api/parent/:token/delete', (req, res) => {
    const u = byToken(req.params.token); if (!u) return res.status(404).json({ error: 'Not found' });
    if (req.body?.confirm !== u.username) return res.status(400).json({ error: 'Type the username to confirm.' });
    deleteUser(u.id, 'deleted by parent'); res.json({ ok: true });
  });

  // ----- everyone: download / delete your own data -----
  app.get('/api/me/export', auth, (req, res) => {
    res.setHeader('Content-Disposition', 'attachment; filename="my-project-study-data.json"');
    res.json(exportUser(req.userId));
  });
  app.post('/api/me/delete', auth, (req, res) => {
    const u = getUser(req.userId);
    if (u.is_admin) return res.status(400).json({ error: "The site owner's account can't delete itself here." });
    if (!hashPw(String(req.body?.password || ''), u)) return res.status(401).json({ error: 'Wrong password.' });
    if (u.age_group === 'child') return res.status(400).json({ error: 'Ask your parent to delete the account from the Parent Dashboard.' });
    deleteUser(u.id, 'deleted by user'); res.clearCookie('sid'); res.json({ ok: true });
  });

  // ----- public privacy info + admin tools -----
  app.get('/api/privacy-info', (req, res) => res.json({ operator: operator(), features: FEATURES, purgeDays: PURGE_DAYS, childAge: CHILD_AGE, smtp: !!process.env.SMTP_URL }));
  app.get('/api/admin/outbox', auth, admin, (req, res) => res.json({ mails: db.prepare('SELECT * FROM outbox ORDER BY id DESC LIMIT 100').all(), smtp: !!process.env.SMTP_URL }));
  app.get('/api/admin/kids', auth, admin, (req, res) => res.json({
    kids: db.prepare("SELECT id, username, alias, birth_ym, consent, perms, consent_requested_at, created_at FROM users WHERE age_group='child' ORDER BY id DESC").all(),
    log: db.prepare('SELECT * FROM consent_log ORDER BY id DESC LIMIT 200').all(),
  }));
  // Only after a real verification method (e.g. a video call with the parent or a checked government ID).
  app.post('/api/admin/kids/:id/verify', auth, admin, (req, res) => {
    const u = getUser(Number(req.params.id)); if (!u || u.age_group !== 'child') return res.status(404).json({ error: 'Not found' });
    if (!['email', 'verified'].includes(u.consent)) return res.status(400).json({ error: 'The parent has not given consent yet.' });
    const method = String(req.body?.method || '').trim().slice(0, 200);
    if (method.length < 5) return res.status(400).json({ error: 'Describe how you verified the parent.' });
    db.prepare("UPDATE users SET consent='verified' WHERE id=?").run(u.id); logConsent(u, 'parent-verified', method); res.json({ ok: true });
  });

  purgeUnconsented();
  setInterval(purgeUnconsented, 6 * 3600e3).unref();
}
