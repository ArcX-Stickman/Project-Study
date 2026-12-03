import express from 'express';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, UPLOAD_DIR, getSetting, setSetting } from './lib/db.js';
import { aiConfig } from './lib/config.js';
import { SKINS } from './lib/catalog.js';
import { PRESETS, FEES, PRICE_MIN, PRICE_MAX, ROYALTY, cleanSkin, ownsSkin, skinById, DAILY_PVP_TOKEN_CAP } from './lib/fskins.js';
import { attachRooms, isOnline, kickUser } from './lib/rooms.js';
import { registerModeration, activeBan, banMessage } from './lib/moderation.js';
import { status as storageStatus } from './lib/persist.js';
import { registerKids, can, lockedMessage, kidInfo, ageFrom, groupFor, validEmail } from './lib/kids.js';
import { aiEnabled, provider, modelLabel, testKey, generateUnit, gradeAnswer, similarQuestion, tutor } from './lib/ai.js';
import { buildImportPrompt } from './lib/importPrompt.js';
import { normalizePlan, extractJson } from './lib/normalize.js';
import { UnitPlan } from './lib/schemas.js';
import { findImage } from './lib/images.js';
import { demoUnit, demoGrade } from './lib/demo.js';
import { quickCheck } from './lib/check.js';

const PORT = Number(process.env.PORT || 3000);
const AI_CALLS_PER_HOUR = Number(process.env.AI_CALLS_PER_HOUR || 80);
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // behind Render's HTTPS proxy
app.use(express.json({ limit: '2mb' })); // (pixel skins are ~60 KB)
app.use(cookieParser());

// ---------- security headers ----------
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://upload.wikimedia.org", "font-src 'self' data:", "connect-src 'self' ws: wss:",
    "worker-src blob:", "object-src 'none'", "frame-ancestors 'none'",
  ].join('; '));
  next();
});

// ---------- static files + vendored libraries ----------
app.use(express.static('public'));
const vendor = {
  'katex.min.js': 'katex/dist/katex.min.js',
  'katex.min.css': 'katex/dist/katex.min.css',
  'marked.min.js': 'marked/marked.min.js',
  'purify.min.js': 'dompurify/dist/purify.min.js',
  'math.js': 'mathjs/lib/browser/math.js',
  'confetti.js': 'canvas-confetti/dist/confetti.browser.js',
  'pixel-font.woff2': '@fontsource/press-start-2p/files/press-start-2p-latin-400-normal.woff2',
};
for (const [name, p] of Object.entries(vendor)) {
  app.get(`/vendor/${name}`, (req, res) => res.sendFile(path.resolve('node_modules', p)));
}
app.use('/vendor/fonts', express.static(path.resolve('node_modules/katex/dist/fonts')));

// ---------- auth ----------
const hash = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');
const today = () => new Date().toISOString().slice(0, 10);

function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, Date.now() + 30 * 864e5);
  res.cookie('sid', token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 30 * 864e5 });
}

function auth(req, res, next) {
  const s = req.cookies.sid && db.prepare('SELECT user_id, expires_at FROM sessions WHERE token=?').get(req.cookies.sid);
  if (!s || s.expires_at < Date.now()) return res.status(401).json({ error: 'Please log in.' });
  req.userId = s.user_id;
  const ban = activeBan(db.prepare('SELECT banned_until, ban_reason FROM users WHERE id=?').get(s.user_id));
  if (ban) { db.prepare('DELETE FROM sessions WHERE user_id=?').run(s.user_id); res.clearCookie('sid'); return res.status(403).json({ error: banMessage(ban), banned: true }); }
  next();
}

const publicUser = (u) => ({ id: u.id, username: u.username, xp: u.xp, streak: u.streak, last_day: u.last_day, gems: u.gems, owned: JSON.parse(u.owned || '[]'), is_admin: !!u.is_admin, tokens: u.tokens, fskin: u.fskin, fights_won: u.fights_won, ...kidInfo(u) });
const getUser = (id) => db.prepare('SELECT * FROM users WHERE id=?').get(id);
const addGems = (id, n) => { if (n) db.prepare('UPDATE users SET gems=MAX(0, gems+?) WHERE id=?').run(n, id); };
/** Under-13 accounts need a parent's OK for some features (see lib/kids.js). */
const gate = (feature) => (req, res, next) => {
  const u = getUser(req.userId);
  if (can(u, feature)) return next();
  res.status(403).json({ error: lockedMessage(u, feature), gate: feature });
};
registerKids(app, {
  auth, getUser, publicUser: (u) => publicUser(u),
  hashPw: (pw, u) => crypto.timingSafeEqual(Buffer.from(hash(pw, u.salt), 'hex'), Buffer.from(u.pass_hash, 'hex')),
});
const trialsPassed = (id) => db.prepare("SELECT COUNT(*) n FROM trial_results WHERE user_id=? AND kind='mastery' AND best>0").get(id).n;

// Is this server keeping data? (public, so the login screen can warn the site owner; contains no secrets)
app.get('/api/storage', (req, res) => res.json({ mode: storageStatus.mode, ok: storageStatus.mode !== 'not-saved' && !storageStatus.lastError, lastSavedAt: storageStatus.lastSavedAt, error: storageStatus.lastError ? 'Saving to the database is failing.' : null }));

app.post('/api/signup', async (req, res) => {
  const { username, password, birth_ym, parent_email } = req.body || {};
  if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(username || '')) return res.status(400).json({ error: 'Username: 3–24 letters, numbers, _ . -' });
  const age = ageFrom(birth_ym);
  if (age == null || age < 3) return res.status(400).json({ error: 'Pick your birth month and year.' });
  if (groupFor(age) === 'child' && !validEmail(parent_email)) return res.status(400).json({ error: "Enter your parent or guardian's email address.", needParent: true });
  if (typeof password !== 'string' || password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  if (db.prepare('SELECT 1 FROM users WHERE username=?').get(username)) return res.status(409).json({ error: 'That username is taken.' });
  const salt = crypto.randomBytes(16).toString('hex');
  const first = !db.prepare('SELECT 1 FROM users WHERE is_admin=1').get();
  const { lastInsertRowid } = db.prepare("INSERT INTO users (username, pass_hash, salt, is_admin, created_at) VALUES (?, ?, ?, ?, datetime('now'))").run(username, hash(password, salt), salt, first ? 1 : 0);
  try { await app.setAge(Number(lastInsertRowid), birth_ym, parent_email, req); }
  catch (e) { db.prepare('DELETE FROM users WHERE id=?').run(lastInsertRowid); return res.status(400).json({ error: e.message }); }
  startSession(res, Number(lastInsertRowid));
  res.json({ ok: true, child: groupFor(age) === 'child' });
});

app.post('/api/login', (req, res) => {
  const { username, password } = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE username=?').get(String(username || ''));
  const ok = u && crypto.timingSafeEqual(Buffer.from(hash(String(password || ''), u.salt), 'hex'), Buffer.from(u.pass_hash, 'hex'));
  if (!ok) return res.status(401).json({ error: 'Wrong username or password.' });
  const ban = activeBan(u);
  if (ban) return res.status(403).json({ error: banMessage(ban), banned: true });
  startSession(res, u.id);
  res.json({ ok: true });
});

app.post('/api/logout', (req, res) => {
  if (req.cookies.sid) db.prepare('DELETE FROM sessions WHERE token=?').run(req.cookies.sid);
  res.clearCookie('sid');
  res.json({ ok: true });
});

app.get('/api/me', auth, async (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.userId);
  res.json({ user: publicUser(u), notice: u.notice || null, ai: aiEnabled(), provider: provider() || null, model: await modelLabel().catch(() => null) });
});

// ---------- AI rate limiting (protects your API bill) ----------
const LIMIT_MSG = { error: 'AI limit reached for this hour. Take a break and come back soon!' };
function consumeAiCall(userId) {
  db.prepare('DELETE FROM ai_usage WHERE ts < ?').run(Date.now() - 3600e3);
  const { n } = db.prepare('SELECT COUNT(*) n FROM ai_usage WHERE user_id=?').get(userId);
  if (n >= AI_CALLS_PER_HOUR) return false;
  db.prepare('INSERT INTO ai_usage (user_id, ts) VALUES (?, ?)').run(userId, Date.now());
  return true;
}
function aiBudget(req, res, next) {
  if (!aiEnabled() || consumeAiCall(req.userId)) return next();
  res.status(429).json(LIMIT_MSG);
}

const aiError = (res, e) => {
  console.error('AI error:', e);
  res.status(502).json({ error: e?.message?.slice(0, 300) || 'AI request failed.' });
};

// ---------- AI settings (set from the app instead of editing .env) ----------
function admin(req, res, next) {
  if (getUser(req.userId)?.is_admin) return next();
  res.status(403).json({ error: 'Only the person who runs this server (the first account) can change AI settings.' });
}
const mask = (k) => (k ? `••••${k.slice(-4)}` : '');

app.get('/api/settings', auth, async (req, res) => {
  const c = aiConfig();
  res.json({
    provider: c.provider || 'none', chosen: getSetting('provider') || 'auto',
    gemini: mask(c.geminiKey), anthropic: mask(c.anthropicKey),
    fromEnv: { gemini: !getSetting('gemini_key') && !!process.env.GEMINI_API_KEY, anthropic: !getSetting('anthropic_key') && !!process.env.ANTHROPIC_API_KEY },
    model: await modelLabel().catch((e) => `error: ${e.message}`),
    operator: { name: getSetting('operator_name') || '', email: getSetting('operator_email') || '' }, smtp: !!process.env.SMTP_URL,
    storage: { ...storageStatus },
    canEdit: !!getUser(req.userId)?.is_admin,
  });
});

app.post('/api/settings/test', auth, admin, async (req, res) => {
  const { which, key } = req.body || {};
  const k = String(key || '').trim() || (which === 'gemini' ? aiConfig().geminiKey : aiConfig().anthropicKey);
  if (!['gemini', 'anthropic'].includes(which) || !k) return res.status(400).json({ error: 'Paste a key first.' });
  try { res.json({ ok: true, message: await testKey(which, k) }); }
  catch (e) { res.status(400).json({ error: `That key didn't work: ${String(e.message).slice(0, 200)}` }); }
});

app.post('/api/settings', auth, admin, (req, res) => {
  const { provider: p, geminiKey, anthropicKey, clear } = req.body || {};
  if (p !== undefined) {
    if (!['auto', 'gemini', 'anthropic', 'none'].includes(p)) return res.status(400).json({ error: 'Unknown provider.' });
    setSetting('provider', p === 'auto' ? null : p);
  }
  if (geminiKey) setSetting('gemini_key', String(geminiKey).trim().slice(0, 300));
  if (anthropicKey) setSetting('anthropic_key', String(anthropicKey).trim().slice(0, 300));
  if (clear === 'gemini') setSetting('gemini_key', null);
  if (clear === 'anthropic') setSetting('anthropic_key', null);
  if (req.body?.operator_name !== undefined) setSetting('operator_name', String(req.body.operator_name).trim().slice(0, 80) || null);
  if (req.body?.operator_email !== undefined) setSetting('operator_email', String(req.body.operator_email).trim().slice(0, 120) || null);
  res.json({ ok: true, provider: provider() || 'none' });
});

// ---------- rewards: skins shop and trials ----------
app.get('/api/catalog', auth, (req, res) => res.json({ skins: SKINS, trialsPassed: trialsPassed(req.userId) }));

app.post('/api/shop/buy', auth, (req, res) => {
  const skin = SKINS.find((k) => k.id === req.body?.id);
  if (!skin) return res.status(404).json({ error: 'No such skin.' });
  const u = getUser(req.userId);
  const owned = JSON.parse(u.owned || '[]');
  if (skin.price === 0 || owned.includes(skin.id)) return res.json({ user: publicUser(u) });
  if (skin.trials) {
    if (trialsPassed(req.userId) < skin.trials) return res.status(400).json({ error: `Pass ${skin.trials} Mastery Trial${skin.trials > 1 ? 's' : ''} to unlock this skin.` });
  } else if (u.gems < skin.price) return res.status(400).json({ error: `You need ${skin.price - u.gems} more gems. Keep studying!` });
  owned.push(skin.id);
  db.prepare('UPDATE users SET owned=?, gems=gems-? WHERE id=?').run(JSON.stringify(owned), skin.trials ? 0 : skin.price, req.userId);
  res.json({ user: publicUser(getUser(req.userId)) });
});

app.post('/api/trial-complete', auth, (req, res) => {
  const { unitId, passed, accuracy } = req.body || {};
  const unit = db.prepare('SELECT id FROM units WHERE id=? AND user_id=?').get(unitId, req.userId);
  if (!unit) return res.status(404).json({ error: 'Not found' });
  const score = passed ? Math.max(0.01, Math.min(1, Number(accuracy) || 0)) : 0;
  const prev = db.prepare("SELECT best FROM trial_results WHERE user_id=? AND unit_id=? AND kind='mastery'").get(req.userId, unit.id);
  db.prepare(`INSERT INTO trial_results (user_id, unit_id, kind, best) VALUES (?, ?, 'mastery', ?)
    ON CONFLICT(user_id, unit_id, kind) DO UPDATE SET best=MAX(best, excluded.best)`).run(req.userId, unit.id, score);
  const firstPass = passed && !(prev?.best > 0);
  const gems = passed ? (firstPass ? 40 : 10) : 0;
  addGems(req.userId, gems);
  const user = passed ? awardXp(req.userId, firstPass ? 100 : 25) : publicUser(getUser(req.userId));
  res.json({ gems, firstPass, user, trialsPassed: trialsPassed(req.userId) });
});

// ---------- brawler: fighter skins (create → draft → publish at your price → market) ----------
const skinRow = (r, userId) => ({
  id: 'u' + r.id, name: r.name, kind: r.kind, data: JSON.parse(r.data), sales: r.sales, price: r.price, published: !!r.published, listed: !!r.listed, banned: !!r.banned, created: r.created_at,
  creator: r.creator, mine: r.creator_id === userId, owned: !!r.owned,
});

app.get('/api/fskins', auth, (req, res) => {
  const u = getUser(req.userId);
  const rows = db.prepare(`SELECT s.*, CASE WHEN u.age_group='child' THEN u.alias ELSE u.username END AS creator,
      EXISTS(SELECT 1 FROM owned_fskins o WHERE o.user_id=? AND o.skin_id=s.id) AS owned
    FROM fighter_skins s JOIN users u ON u.id=s.creator_id
    WHERE s.banned=0 AND (s.published=1 OR s.creator_id=?) ORDER BY s.published, s.sales DESC, s.id DESC LIMIT 400`).all(req.userId, req.userId).map((r) => skinRow(r, req.userId));
  res.json({
    presets: PRESETS, market: rows.filter((r) => r.published && (r.listed || r.owned)), drafts: rows.filter((r) => !r.published && r.mine),
    tokens: u.tokens, equipped: u.fskin, fees: FEES, priceMin: PRICE_MIN, priceMax: PRICE_MAX, royalty: ROYALTY, dailyCap: DAILY_PVP_TOKEN_CAP,
  });
});

function createFee(kind, data) { return FEES[kind] + (data.sfx ? FEES.sfx : 0); }

app.post('/api/fskins', auth, gate('create_skins'), (req, res) => {
  const kind = req.body?.kind === 'pixel' ? 'pixel' : 'basic';
  let data;
  try { data = cleanSkin(req.body?.data, kind); } catch (e) { return res.status(400).json({ error: e.message }); }
  const name = String(req.body?.name || '').trim().replace(/\s+/g, ' ').slice(0, 20);
  if (name.length < 2) return res.status(400).json({ error: 'Give your fighter a name (2–20 characters).' });
  const fee = createFee(kind, data), u = getUser(req.userId);
  if (u.tokens < fee) return res.status(400).json({ error: `This costs ${fee} 🪙. You have ${u.tokens}. Win fights to earn more!` });
  const id = Number(db.prepare('INSERT INTO fighter_skins (creator_id, name, data, kind, published, price) VALUES (?, ?, ?, ?, 0, 0)').run(req.userId, name, JSON.stringify(data), kind).lastInsertRowid);
  db.prepare('INSERT INTO owned_fskins (user_id, skin_id) VALUES (?, ?)').run(req.userId, id);
  db.prepare('UPDATE users SET tokens=tokens-?, fskin=? WHERE id=?').run(fee, 'u' + id, req.userId);
  res.json({ id: 'u' + id, fee, user: publicUser(getUser(req.userId)) });
});

// Drafts can be edited freely until they're published. Adding sound effects later costs the sound fee.
app.put('/api/fskins/:id', auth, gate('create_skins'), (req, res) => {
  const m = /^u(\d+)$/.exec(req.params.id), row = m && db.prepare('SELECT * FROM fighter_skins WHERE id=?').get(Number(m[1]));
  if (!row || row.creator_id !== req.userId) return res.status(404).json({ error: 'Not your skin.' });
  if (row.published) return res.status(400).json({ error: 'Published skins are locked and can\'t be edited.' });
  let data;
  try { data = cleanSkin(req.body?.data, row.kind); } catch (e) { return res.status(400).json({ error: e.message }); }
  const hadSfx = !!JSON.parse(row.data).sfx, extra = data.sfx && !hadSfx ? FEES.sfx : 0;
  const u = getUser(req.userId);
  if (u.tokens < extra) return res.status(400).json({ error: `Adding sound effects costs ${extra} 🪙.` });
  const name = String(req.body?.name || row.name).trim().slice(0, 20) || row.name;
  db.prepare('UPDATE fighter_skins SET name=?, data=? WHERE id=?').run(name, JSON.stringify(data), row.id);
  if (extra) db.prepare('UPDATE users SET tokens=tokens-? WHERE id=?').run(extra, req.userId);
  res.json({ ok: true, fee: extra, user: publicUser(getUser(req.userId)) });
});

app.post('/api/fskins/:id/publish', auth, gate('publish_skins'), (req, res) => {
  const m = /^u(\d+)$/.exec(req.params.id), row = m && db.prepare('SELECT * FROM fighter_skins WHERE id=?').get(Number(m[1]));
  if (!row || row.creator_id !== req.userId) return res.status(404).json({ error: 'Not your skin.' });
  if (row.published) return res.status(400).json({ error: 'Already published.' });
  const price = Math.round(Number(req.body?.price));
  if (!(price >= PRICE_MIN && price <= PRICE_MAX)) return res.status(400).json({ error: `Price must be between ${PRICE_MIN} and ${PRICE_MAX} 🪙.` });
  if (row.banned) return res.status(400).json({ error: 'This skin was banned by a moderator.' });
  db.prepare('UPDATE fighter_skins SET published=1, listed=1, price=? WHERE id=?').run(price, row.id);
  res.json({ ok: true });
});

app.post('/api/fskins/:id/buy', auth, (req, res) => {
  const m = /^u(\d+)$/.exec(req.params.id), row = m && db.prepare('SELECT * FROM fighter_skins WHERE id=? AND published=1 AND listed=1 AND banned=0').get(Number(m[1]));
  if (!row) return res.status(404).json({ error: 'That skin is no longer for sale.' });
  if (ownsSkin(req.userId, 'u' + row.id)) return res.json({ user: publicUser(getUser(req.userId)) });
  const u = getUser(req.userId);
  if (u.tokens < row.price) return res.status(400).json({ error: `You need ${row.price - u.tokens} more 🪙.` });
  const cut = Math.floor(row.price * ROYALTY);
  db.prepare('INSERT INTO owned_fskins (user_id, skin_id) VALUES (?, ?)').run(req.userId, row.id);
  db.prepare('UPDATE users SET tokens=tokens-?, fskin=? WHERE id=?').run(row.price, 'u' + row.id, req.userId);
  db.prepare('UPDATE fighter_skins SET sales=sales+1 WHERE id=?').run(row.id);
  if (row.creator_id !== req.userId) db.prepare('UPDATE users SET tokens=tokens+? WHERE id=?').run(cut, row.creator_id);
  res.json({ user: publicUser(getUser(req.userId)), creatorEarned: cut });
});

app.post('/api/fskins/:id/equip', auth, (req, res) => {
  if (!skinById(req.params.id) || !ownsSkin(req.userId, req.params.id)) return res.status(400).json({ error: 'You don\'t own that skin.' });
  db.prepare('UPDATE users SET fskin=? WHERE id=?').run(req.params.id, req.userId);
  res.json({ user: publicUser(getUser(req.userId)) });
});

// Creators can delete drafts. Published skins stay (buyers own them) — only the server owner can remove one (moderation).
app.delete('/api/fskins/:id', auth, (req, res) => {
  const m = /^u(\d+)$/.exec(req.params.id); if (!m) return res.status(400).json({ error: 'Starter skins can\'t be deleted.' });
  const row = db.prepare('SELECT creator_id, published FROM fighter_skins WHERE id=?').get(Number(m[1]));
  if (!row) return res.status(404).json({ error: 'Not found' });
  const isAdmin = !!getUser(req.userId).is_admin;
  if (!isAdmin && !(row.creator_id === req.userId && !row.published)) return res.status(403).json({ error: 'Published skins can only be removed by the server owner.' });
  db.prepare('DELETE FROM fighter_skins WHERE id=?').run(Number(m[1]));
  db.prepare("UPDATE users SET fskin='p1' WHERE fskin=?").run(req.params.id);
  res.json({ ok: true });
});

// ---------- friends (by username) ----------
app.get('/api/friends', auth, (req, res) => {
  const rows = db.prepare(`SELECT f.from_id, f.to_id, f.status, a.username AS from_name, b.username AS to_name
    FROM friends f JOIN users a ON a.id=f.from_id JOIN users b ON b.id=f.to_id WHERE f.from_id=? OR f.to_id=?`).all(req.userId, req.userId);
  const friends = [], incoming = [], outgoing = [];
  for (const r of rows) {
    const otherId = r.from_id === req.userId ? r.to_id : r.from_id, name = r.from_id === req.userId ? r.to_name : r.from_name;
    const item = { id: otherId, name, online: isOnline(otherId) };
    if (r.status === 'accepted') friends.push(item); else if (r.to_id === req.userId) incoming.push(item); else outgoing.push(item);
  }
  friends.sort((a, b) => b.online - a.online || a.name.localeCompare(b.name));
  res.json({ friends, incoming, outgoing });
});

app.post('/api/friends/request', auth, gate('friends'), (req, res) => {
  const other = db.prepare('SELECT id, username FROM users WHERE username=?').get(String(req.body?.username || '').trim());
  if (!other) return res.status(404).json({ error: 'No player with that username.' });
  if (other.id === req.userId) return res.status(400).json({ error: 'That\'s you!' });
  const existing = db.prepare('SELECT * FROM friends WHERE (from_id=? AND to_id=?) OR (from_id=? AND to_id=?)').get(req.userId, other.id, other.id, req.userId);
  if (existing?.status === 'accepted') return res.status(400).json({ error: `You're already friends with ${other.username}.` });
  if (existing && existing.from_id === other.id) { // they already asked you: accept
    db.prepare("UPDATE friends SET status='accepted' WHERE from_id=? AND to_id=?").run(other.id, req.userId);
    return res.json({ ok: true, accepted: true });
  }
  if (!existing) db.prepare('INSERT INTO friends (from_id, to_id) VALUES (?, ?)').run(req.userId, other.id);
  res.json({ ok: true });
});

app.post('/api/friends/respond', auth, gate('friends'), (req, res) => {
  const from = Number(req.body?.id);
  if (req.body?.accept) db.prepare("UPDATE friends SET status='accepted' WHERE from_id=? AND to_id=?").run(from, req.userId);
  else db.prepare('DELETE FROM friends WHERE from_id=? AND to_id=?').run(from, req.userId);
  res.json({ ok: true });
});

app.delete('/api/friends/:id', auth, (req, res) => {
  const o = Number(req.params.id);
  db.prepare('DELETE FROM friends WHERE (from_id=? AND to_id=?) OR (from_id=? AND to_id=?)').run(req.userId, o, o, req.userId);
  res.json({ ok: true });
});

// Units the player can pick as the study topic for a room.
app.get('/api/my-units', auth, (req, res) => {
  res.json({ units: db.prepare(`SELECT u.id, u.title, c.name AS course, c.emoji FROM units u JOIN courses c ON c.id=u.course_id
    WHERE u.user_id=? AND u.status='ready' ORDER BY u.created_at DESC`).all(req.userId) });
});

registerModeration(app, { auth, getUser, kickUser, gate });

// ---------- courses & units ----------
const COLORS = ['#6c5ce7', '#00b894', '#e17055', '#0984e3', '#fdcb6e', '#e84393', '#00cec9', '#d63031'];

app.get('/api/courses', auth, (req, res) => {
  const courses = db.prepare(`
    SELECT c.*, COUNT(u.id) AS unit_count FROM courses c LEFT JOIN units u ON u.course_id=c.id
    WHERE c.user_id=? GROUP BY c.id ORDER BY c.created_at DESC`).all(req.userId);
  res.json({ courses });
});

app.post('/api/courses', auth, (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 60);
  if (!name) return res.status(400).json({ error: 'Name your class.' });
  const emoji = String(req.body?.emoji || '📘').slice(0, 4);
  const n = db.prepare('SELECT COUNT(*) n FROM courses WHERE user_id=?').get(req.userId).n;
  const { lastInsertRowid } = db.prepare('INSERT INTO courses (user_id, name, emoji, color) VALUES (?, ?, ?, ?)').run(req.userId, name, emoji, COLORS[n % COLORS.length]);
  res.json({ id: Number(lastInsertRowid) });
});

app.patch('/api/courses/:id', auth, (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 60);
  if (name) db.prepare('UPDATE courses SET name=? WHERE id=? AND user_id=?').run(name, req.params.id, req.userId);
  res.json({ ok: true });
});

app.delete('/api/courses/:id', auth, (req, res) => {
  for (const u of db.prepare('SELECT u.source_path, u.source_mime, u.source_files FROM units u JOIN courses c ON c.id=u.course_id WHERE c.id=? AND c.user_id=?').all(req.params.id, req.userId)) deleteSource(u);
  db.prepare('DELETE FROM courses WHERE id=? AND user_id=?').run(req.params.id, req.userId);
  res.json({ ok: true });
});

app.get('/api/courses/:id', auth, (req, res) => {
  const course = db.prepare('SELECT * FROM courses WHERE id=? AND user_id=?').get(req.params.id, req.userId);
  if (!course) return res.status(404).json({ error: 'Not found' });
  const units = db.prepare('SELECT id, title, status, error, source_name, subject, summary, created_at, data FROM units WHERE course_id=? ORDER BY created_at').all(course.id);
  const results = db.prepare('SELECT unit_id, lesson_idx, stars FROM lesson_results WHERE user_id=?').all(req.userId);
  for (const u of units) {
    const lessons = u.data ? JSON.parse(u.data).lessons.length : 0;
    const mine = results.filter((r) => r.unit_id === u.id);
    u.lesson_count = lessons;
    u.stars = mine.reduce((s, r) => s + r.stars, 0);
    u.max_stars = lessons * 3;
    delete u.data;
  }
  res.json({ course, units });
});

app.patch('/api/units/:id', auth, (req, res) => {
  const title = String(req.body?.title || '').trim().slice(0, 100);
  if (title) db.prepare('UPDATE units SET title=? WHERE id=? AND user_id=?').run(title, req.params.id, req.userId);
  res.json({ ok: true });
});

app.delete('/api/units/:id', auth, (req, res) => {
  deleteSource(db.prepare('SELECT source_path, source_mime, source_files FROM units WHERE id=? AND user_id=?').get(req.params.id, req.userId));
  db.prepare('DELETE FROM units WHERE id=? AND user_id=?').run(req.params.id, req.userId);
  res.json({ ok: true });
});

function loadUnit(req) {
  const u = db.prepare('SELECT * FROM units WHERE id=? AND user_id=?').get(req.params.id ?? req.body?.unitId, req.userId);
  if (u?.data) u.data = JSON.parse(u.data);
  return u;
}

app.get('/api/units/:id', auth, (req, res) => {
  const u = loadUnit(req);
  if (!u) return res.status(404).json({ error: 'Not found' });
  const results = db.prepare('SELECT lesson_idx, stars, best_accuracy FROM lesson_results WHERE user_id=? AND unit_id=?').all(req.userId, u.id);
  const course = db.prepare('SELECT id, name, emoji, color FROM courses WHERE id=?').get(u.course_id);
  const trial = db.prepare("SELECT best FROM trial_results WHERE user_id=? AND unit_id=? AND kind='mastery'").get(req.userId, u.id);
  res.json({ unit: u, results, course, trialBest: trial?.best ?? null });
});

// ---------- upload & generation ----------
// Up to 10 files per unit: PDFs, plain-text notes, and photos of worksheets/notes.
const MAX_FILES = 10, MAX_TOTAL = 15 * 1024 * 1024, MAX_IMAGE = 5 * 1024 * 1024; // AI providers' request limits
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const upload = multer({
  dest: UPLOAD_DIR,
  limits: { fileSize: MAX_TOTAL, files: MAX_FILES },
  fileFilter: (req, file, cb) => cb(null, file.mimetype === 'application/pdf' || file.mimetype === 'text/plain' || IMAGE_TYPES.includes(file.mimetype)),
});
/** Check each file really is what it says (by its first bytes) and that the total fits. */
function checkFiles(files) {
  let total = 0;
  for (const f of files) {
    const head = fs.readFileSync(f.path).subarray(0, 12);
    total += f.size;
    const ok = f.mimetype === 'application/pdf' ? head.toString('latin1', 0, 5) === '%PDF-'
      : f.mimetype === 'image/png' ? head[0] === 0x89 && head.toString('latin1', 1, 4) === 'PNG'
      : f.mimetype === 'image/jpeg' ? head[0] === 0xff && head[1] === 0xd8
      : f.mimetype === 'image/webp' ? head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP'
      : true;
    if (!ok) return `"${f.originalname}" isn't a valid ${f.mimetype.split('/')[1].toUpperCase()} file.`;
    if (IMAGE_TYPES.includes(f.mimetype) && f.size > MAX_IMAGE) return `"${f.originalname}" is over 5 MB. Take a smaller photo or crop it.`;
  }
  if (total > MAX_TOTAL) return `Those files add up to ${(total / 1048576).toFixed(1)} MB. The limit is 15 MB per unit, so split them into two units.`;
  return null;
}
const uploadFiles = (req, res, next) => upload.fields([{ name: 'files', maxCount: MAX_FILES }, { name: 'file', maxCount: 1 }])(req, res, (err) => {
  if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_COUNT' ? `Up to ${MAX_FILES} files at a time.` : err.code === 'LIMIT_FILE_SIZE' ? 'A file is too big (15 MB max).' : err.message });
  req.uploaded = [...(req.files?.files || []), ...(req.files?.file || [])];
  next();
});

app.post('/api/upload', auth, gate('ai'), aiBudget, uploadFiles, (req, res) => {
  const text = String(req.body?.text || '').slice(0, 200_000);
  const files = req.uploaded;
  if (!files.length && !text.trim() && aiEnabled()) return res.status(400).json({ error: 'Add some files or paste your notes.' });
  const bad = checkFiles(files);
  if (bad) { files.forEach((f) => fs.rmSync(f.path, { force: true })); return res.status(400).json({ error: bad }); }

  let courseId = Number(req.body?.courseId) || null;
  if (courseId && !db.prepare('SELECT 1 FROM courses WHERE id=? AND user_id=?').get(courseId, req.userId)) courseId = null;
  const unitHint = String(req.body?.unitTitle || '').trim().slice(0, 100);

  // A unit must belong to a course; until AI names it, park it in a placeholder.
  const autoCourse = !courseId;
  const placeCourse = courseId || Number(db.prepare('INSERT INTO courses (user_id, name, emoji, color) VALUES (?, ?, ?, ?)')
    .run(req.userId, 'Organizing…', '✨', COLORS[0]).lastInsertRowid);
  const sourceName = (files.length === 1 ? files[0].originalname : files.length ? `${files.length} files: ${files.map((f) => f.originalname).join(', ')}` : text ? 'Pasted notes' : 'Demo').slice(0, 160);
  const sourceFiles = files.map((f) => ({ path: f.path, mime: f.mimetype, name: f.originalname.slice(0, 120) }));
  const unitId = Number(db.prepare(`INSERT INTO units (course_id, user_id, title, status, source_name, source_files, source_text, unit_hint)
    VALUES (?, ?, ?, 'processing', ?, ?, ?, ?)`)
    .run(placeCourse, req.userId, unitHint || 'Building your unit…', sourceName, sourceFiles.length ? JSON.stringify(sourceFiles) : null, text || null, unitHint).lastInsertRowid);
  res.json({ unitId, courseId: placeCourse });
  runGeneration(unitId, req.userId, autoCourse);
});

/** Retry a unit that failed (e.g. the free AI was overloaded) using the saved upload. */
app.post('/api/units/:id/retry', auth, aiBudget, (req, res) => {
  const u = db.prepare('SELECT u.*, c.name AS course_name FROM units u JOIN courses c ON c.id=u.course_id WHERE u.id=? AND u.user_id=?').get(req.params.id, req.userId);
  if (!u) return res.status(404).json({ error: 'Not found' });
  if (u.status !== 'error') return res.status(400).json({ error: 'This unit is not in a failed state.' });
  const hasSource = sourcesOf(u).some((f) => fs.existsSync(f.path)) || u.source_text;
  if (aiEnabled() && !hasSource) return res.status(410).json({ error: 'The original file for this unit was not saved. Delete it and upload the PDF again.' });
  db.prepare("UPDATE units SET status='processing', error=NULL WHERE id=?").run(u.id);
  const autoCourse = ['Unsorted', 'Organizing…'].includes(u.course_name);
  if (autoCourse) db.prepare("UPDATE courses SET name='Organizing…' WHERE id=?").run(u.course_id);
  res.json({ unitId: u.id });
  runGeneration(u.id, req.userId, autoCourse);
});

/** The uploaded files saved for a unit (new multi-file format, or the older single-file columns). */
function sourcesOf(u) {
  if (u?.source_files) { try { return JSON.parse(u.source_files); } catch { return []; } }
  return u?.source_path ? [{ path: u.source_path, mime: u.source_mime, name: u.source_name }] : [];
}
function deleteSource(unit) { for (const f of sourcesOf(unit)) fs.rmSync(f.path, { force: true }); }

async function runGeneration(unitId, userId, autoCourse) {
  const u = db.prepare('SELECT u.*, c.name AS course_name FROM units u JOIN courses c ON c.id=u.course_id WHERE u.id=?').get(unitId);
  try {
    let plan;
    if (!aiEnabled()) {
      await new Promise((r) => setTimeout(r, 2500));
      plan = structuredClone(demoUnit);
    } else {
      const files = [], texts = [];
      for (const f of sourcesOf(u)) {
        if (!fs.existsSync(f.path)) continue;
        if (f.mime === 'text/plain') texts.push(`--- ${f.name} ---\n` + fs.readFileSync(f.path, 'utf8').slice(0, 100_000));
        else files.push({ mime: f.mime, name: f.name, data: fs.readFileSync(f.path).toString('base64') });
      }
      plan = await generateUnit({
        files, text: [...texts, u.source_text].filter(Boolean).join('\n\n'),
        courseName: autoCourse ? null : u.course_name, unitHint: u.unit_hint,
      });
    }
    plan.lessons = plan.lessons.filter((l) => l.questions?.length);
    for (const l of plan.lessons) for (const q of l.questions) {
      if (q.kind === 'mcq' && !(q.correct_index >= 0 && q.correct_index < q.choices.length)) q.kind = 'frq';
    }
    if (!plan.lessons.length) throw new Error('No lessons could be built from this material.');

    if (autoCourse) {
      const existing = db.prepare('SELECT id FROM courses WHERE user_id=? AND name=? COLLATE NOCASE AND id<>?').get(userId, plan.course_suggestion, u.course_id);
      const others = db.prepare('SELECT COUNT(*) n FROM units WHERE course_id=? AND id<>?').get(u.course_id, unitId).n;
      if (existing) {
        db.prepare('UPDATE units SET course_id=? WHERE id=?').run(existing.id, unitId);
        if (!others) db.prepare('DELETE FROM courses WHERE id=?').run(u.course_id); // placeholder is now empty
      } else {
        db.prepare('UPDATE courses SET name=?, emoji=? WHERE id=?').run(plan.course_suggestion.slice(0, 60), (plan.course_emoji || '📘').slice(0, 4), u.course_id);
      }
    }
    db.prepare(`UPDATE units SET title=?, status='ready', subject=?, summary=?, data=?, source_path=NULL, source_files=NULL, source_text=NULL WHERE id=?`)
      .run(u.unit_hint || plan.unit_title, plan.subject, plan.summary, JSON.stringify(plan), unitId);
    deleteSource(u); // success: the original upload is no longer needed
  } catch (e) {
    console.error('generation failed:', e.message);
    // Keep the uploaded file so the student can click Retry without re-uploading.
    db.prepare("UPDATE units SET status='error', error=? WHERE id=?").run(String(e.message || e).slice(0, 300), unitId);
    if (autoCourse) db.prepare("UPDATE courses SET name='Unsorted' WHERE id=? AND name='Organizing…'").run(u.course_id);
  }
}

app.get('/api/units/:id/status', auth, (req, res) => {
  const u = db.prepare('SELECT id, course_id, status, error, title FROM units WHERE id=? AND user_id=?').get(req.params.id, req.userId);
  if (!u) return res.status(404).json({ error: 'Not found' });
  res.json(u);
});

// ---------- sample unit (no AI involved, so anyone can use it, including cabined under-13 accounts) ----------
app.post('/api/sample-unit', auth, (req, res) => {
  const plan = structuredClone(demoUnit);
  const existing = db.prepare('SELECT id FROM courses WHERE user_id=? AND name=?').get(req.userId, plan.course_suggestion);
  const n = db.prepare('SELECT COUNT(*) n FROM courses WHERE user_id=?').get(req.userId).n;
  const courseId = existing?.id || Number(db.prepare('INSERT INTO courses (user_id, name, emoji, color) VALUES (?, ?, ?, ?)').run(req.userId, plan.course_suggestion, plan.course_emoji, COLORS[n % COLORS.length]).lastInsertRowid);
  const unitId = Number(db.prepare("INSERT INTO units (course_id, user_id, title, status, source_name, subject, summary, data) VALUES (?, ?, ?, 'ready', 'Sample', ?, ?, ?)")
    .run(courseId, req.userId, plan.unit_title, plan.subject, plan.summary, JSON.stringify(plan)).lastInsertRowid);
  res.json({ unitId });
});

// ---------- free path: import a unit made by any chatbot ----------
app.get('/api/import-prompt', auth, (req, res) => {
  const courseId = Number(req.query.courseId) || null;
  const course = courseId && db.prepare('SELECT name FROM courses WHERE id=? AND user_id=?').get(courseId, req.userId);
  res.json({ prompt: buildImportPrompt({ courseName: course?.name, unitTitle: String(req.query.unitTitle || '').slice(0, 100) }) });
});

app.post('/api/import', auth, gate('ai'), (req, res) => {
  let plan;
  try {
    plan = UnitPlan.parse(normalizePlan(extractJson(String(req.body?.json || '').slice(0, 2_000_000))));
  } catch (e) {
    return res.status(400).json({ error: e.issues ? 'The JSON is missing required parts. Ask the chatbot to follow the format exactly.' : e.message });
  }
  if (!plan.lessons.length) return res.status(400).json({ error: 'No lessons with questions were found in that JSON.' });
  let courseId = Number(req.body?.courseId) || null;
  if (courseId && !db.prepare('SELECT 1 FROM courses WHERE id=? AND user_id=?').get(courseId, req.userId)) courseId = null;
  if (!courseId) {
    const existing = db.prepare('SELECT id FROM courses WHERE user_id=? AND name=? COLLATE NOCASE').get(req.userId, plan.course_suggestion);
    const n = db.prepare('SELECT COUNT(*) n FROM courses WHERE user_id=?').get(req.userId).n;
    courseId = existing?.id || Number(db.prepare('INSERT INTO courses (user_id, name, emoji, color) VALUES (?, ?, ?, ?)')
      .run(req.userId, plan.course_suggestion.slice(0, 60), plan.course_emoji.slice(0, 4), COLORS[n % COLORS.length]).lastInsertRowid);
  }
  const title = String(req.body?.unitTitle || '').trim().slice(0, 100) || plan.unit_title;
  const unitId = Number(db.prepare('INSERT INTO units (course_id, user_id, title, status, source_name, subject, summary, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(courseId, req.userId, title, 'ready', 'Imported from chatbot', plan.subject, plan.summary, JSON.stringify(plan)).lastInsertRowid);
  res.json({ unitId, courseId });
});


// ---------- practice ----------
function getQuestion(unit, lessonIdx, qIdx, provided) {
  const lesson = unit.data?.lessons?.[lessonIdx];
  if (!lesson) return {};
  // Similar questions are generated on the fly and sent back by the client (qIdx = -1).
  const q = qIdx >= 0 ? lesson.questions[qIdx] : provided;
  return { lesson, q };
}

function awardXp(userId, amount) {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(userId);
  const t = today();
  let streak = u.streak;
  if (u.last_day !== t) {
    const y = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
    streak = u.last_day === y ? streak + 1 : 1;
  }
  db.prepare('UPDATE users SET xp=xp+?, streak=?, last_day=? WHERE id=?').run(amount, streak, t, userId);
  return publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(userId));
}

app.post('/api/answer', auth, async (req, res) => {
  const { lessonIdx, qIdx, answer, choice, attempt = 1, combo = 0, question: provided } = req.body || {};
  const unit = loadUnit(req);
  if (!unit?.data) return res.status(404).json({ error: 'Unit not found' });
  const { lesson, q } = getQuestion(unit, Number(lessonIdx), Number(qIdx), provided);
  if (!q) return res.status(400).json({ error: 'Question not found' });

  let correct, grade = null;
  if (q.kind === 'mcq') {
    correct = Number(choice) === q.correct_index;
  } else {
    const ans = String(answer || '').slice(0, 2000);
    const quick = quickCheck(q, ans);
    if (quick === true) correct = true;
    else if (!aiEnabled() || !can(getUser(req.userId), 'ai')) { correct = false; grade = demoGrade(q, ans); }
    else {
      // Budget check inline so instant local checks never count against the limit.
      if (!consumeAiCall(req.userId)) return res.status(429).json(LIMIT_MSG);
      try {
        grade = await gradeAnswer({ question: q, studentAnswer: ans, lessonTitle: lesson.title, subject: unit.subject });
        correct = grade.verdict === 'correct';
      } catch (e) { return aiError(res, e); }
    }
  }

  const xp = correct ? (attempt === 1 ? 20 : 10) + 5 * Math.min(Math.max(Number(combo) || 0, 0), 5) : 0;
  db.prepare('INSERT INTO attempts (user_id, unit_id, lesson_idx, q_idx, correct) VALUES (?, ?, ?, ?, ?)').run(req.userId, unit.id, lessonIdx, qIdx, correct ? 1 : 0);
  const gems = correct ? (attempt === 1 ? 2 : 1) : 0;
  addGems(req.userId, gems);
  const user = xp ? awardXp(req.userId, xp) : publicUser(getUser(req.userId));
  res.json({ correct, xp, gems, user, grade, partial: grade?.verdict === 'partially_correct' });
});

app.post('/api/similar', auth, gate('ai'), aiBudget, async (req, res) => {
  const { lessonIdx, qIdx, answer, question: provided } = req.body || {};
  const unit = loadUnit(req);
  if (!unit?.data) return res.status(404).json({ error: 'Unit not found' });
  const { lesson, q } = getQuestion(unit, Number(lessonIdx), Number(qIdx), provided);
  if (!q) return res.status(400).json({ error: 'Question not found' });
  if (!aiEnabled()) return res.json({ question: null });
  try {
    const nq = await similarQuestion({ question: q, studentAnswer: answer, lessonTitle: lesson.title, subject: unit.subject });
    if (nq.kind === 'mcq' && !(nq.correct_index >= 0 && nq.correct_index < nq.choices.length)) nq.kind = 'frq';
    res.json({ question: nq });
  } catch (e) { aiError(res, e); }
});

app.post('/api/tutor', auth, gate('ai'), aiBudget, async (req, res) => {
  const { lessonIdx, message, questionText } = req.body || {};
  const unit = loadUnit(req);
  const lesson = unit?.data?.lessons?.[Number(lessonIdx)];
  if (!lesson) return res.status(404).json({ error: 'Lesson not found' });
  if (!String(message || '').trim()) return res.status(400).json({ error: 'Ask something!' });
  if (!aiEnabled()) return res.json({ answer: '*(Demo mode)* Add a free `GEMINI_API_KEY` (see README) to chat with the AI tutor about this lesson.', visual: { type: 'none' } });
  try { res.json(await tutor({ lesson, questionText, message: String(message).slice(0, 2000), subject: unit.subject })); }
  catch (e) { aiError(res, e); }
});

app.post('/api/lesson-complete', auth, (req, res) => {
  const { lessonIdx, accuracy, foundGems } = req.body || {};
  const unit = loadUnit(req);
  if (!unit?.data?.lessons?.[Number(lessonIdx)]) return res.status(404).json({ error: 'Not found' });
  const acc = Math.max(0, Math.min(1, Number(accuracy) || 0));
  const stars = acc >= 0.9 ? 3 : acc >= 0.7 ? 2 : 1;
  const prev = db.prepare('SELECT stars, best_accuracy FROM lesson_results WHERE user_id=? AND unit_id=? AND lesson_idx=?').get(req.userId, unit.id, lessonIdx);
  db.prepare(`INSERT INTO lesson_results (user_id, unit_id, lesson_idx, stars, best_accuracy) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, unit_id, lesson_idx) DO UPDATE SET stars=MAX(stars, excluded.stars), best_accuracy=MAX(best_accuracy, excluded.best_accuracy)`)
    .run(req.userId, unit.id, lessonIdx, stars, acc);
  const bonus = prev ? 15 : 50;
  // Gems: 5 per star the first time, 5 per extra star when you beat your best, plus gems picked up in a dungeon (capped).
  const gems = (prev ? 5 * Math.max(0, stars - prev.stars) + 1 : 5 * stars) + Math.min(15, Math.max(0, Number(foundGems) || 0));
  addGems(req.userId, gems);
  const user = awardXp(req.userId, bonus);
  res.json({ stars, bonus, gems, user, newBest: !prev || stars > prev.stars });
});

app.get('/api/image', auth, async (req, res) => {
  const img = await findImage(req.query.q);
  res.json({ image: img });
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.get('/{*splat}', (req, res) => res.sendFile(path.resolve('public/index.html')));

const httpServer = app.listen(PORT, async () => {
  console.log(`\n  📚 Project Study running at http://localhost:${PORT}`);
  if (aiEnabled()) console.log(`  🤖 AI: ${await modelLabel()}`);
  else console.log('  🧪 No AI key set — uploads create a sample unit. Free options: set GEMINI_API_KEY, or use "Import from a free chatbot" in the app.\n');
});

// Multiplayer: WebSocket rooms share the same port. The session cookie identifies the player.
attachRooms(httpServer, (req) => {
  const sid = /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
  const sess = sid && db.prepare('SELECT user_id, expires_at FROM sessions WHERE token=?').get(sid);
  if (!sess || sess.expires_at < Date.now()) return null;
  const u = db.prepare('SELECT id, username, banned_until, ban_reason FROM users WHERE id=?').get(sess.user_id);
  return u && !activeBan(u) ? { id: u.id, username: u.username } : null;
});
