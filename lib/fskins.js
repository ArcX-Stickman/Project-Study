// Fighter skins for the brawler. A skin is a small recipe (hair style, outfit, colors) that the
// browser turns into an animated pixel fighter, so every skin gets every animation for free.
import { db } from './db.js';
import { soundExists } from './moderation.js';

export const HAIR = ['spiky', 'short', 'long', 'ponytail', 'mohawk', 'bald'];
export const OUTFIT = ['gi', 'jacket', 'tank'];
export const COLOR_KEYS = ['hair', 'skin', 'top', 'pants', 'belt', 'band', 'aura', 'eyes'];
// Economy
export const FEES = { basic: 20, pixel: 100, sfx: 10 }; // cost to create a skin (sound effects are an add-on)
export const PRICE_MIN = 10, PRICE_MAX = 500;            // creators choose a price when they publish
export const ROYALTY = 0.25;                             // creators earn 25% of each sale

// Custom pixel sprites: 56×56 frames, up to 16 colors, a few frames per animation.
export const SPRITE = 56;
export const ANIMS = ['idle', 'walk', 'punch', 'kick', 'jump', 'block', 'hurt', 'blast', 'super', 'ko', 'win'];
export const REQUIRED_ANIMS = ['idle', 'punch', 'kick', 'hurt'];
export const SFX_SLOTS = ['punch', 'hit', 'special', 'super', 'ko'];
const WAVES = ['square', 'sawtooth', 'triangle', 'sine', 'noise'];

export const PRESETS = [
  { id: 'p1', name: 'Kenta', data: { hair: 'short', outfit: 'gi', colors: { hair: '#5e3a20', skin: '#f2c19a', top: '#3b6fd8', pants: '#26479a', belt: '#f4f4f4', band: '#ffd23f', aura: '#5fd3e8', eyes: '#1b1a2e' } } },
  { id: 'p2', name: 'Rei', data: { hair: 'spiky', outfit: 'gi', colors: { hair: '#d8e0ff', skin: '#e8b48a', top: '#7b4fd6', pants: '#3a2d6e', belt: '#ffd23f', band: '', aura: '#c86fc9', eyes: '#2fa8ff' } } },
  { id: 'p3', name: 'Mika', data: { hair: 'ponytail', outfit: 'tank', colors: { hair: '#ff7ab8', skin: '#f2c19a', top: '#2fb8a8', pants: '#1d4a5a', belt: '#ffffff', band: '', aura: '#ffd23f', eyes: '#1b1a2e' } } },
  { id: 'p4', name: 'Bolt', data: { hair: 'mohawk', outfit: 'jacket', colors: { hair: '#ff8a2a', skin: '#a8714a', top: '#262a40', pants: '#3b6fd8', belt: '#ffd23f', band: '', aura: '#ffe14d', eyes: '#1b1a2e' } } },
];

db.exec(`
CREATE TABLE IF NOT EXISTS fighter_skins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, data TEXT NOT NULL, sales INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS owned_fskins (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  skin_id INTEGER NOT NULL REFERENCES fighter_skins(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, skin_id)
);
CREATE TABLE IF NOT EXISTS friends (
  from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  PRIMARY KEY (from_id, to_id)
);
`);
const skinCols = db.prepare('PRAGMA table_info(fighter_skins)').all().map((c) => c.name);
for (const [c, d] of [['kind', "TEXT NOT NULL DEFAULT 'basic'"], ['published', 'INTEGER NOT NULL DEFAULT 1'], ['price', 'INTEGER NOT NULL DEFAULT 100'], ['banned', 'INTEGER NOT NULL DEFAULT 0'], ['listed', 'INTEGER NOT NULL DEFAULT 1']]) {
  if (!skinCols.includes(c)) db.exec(`ALTER TABLE fighter_skins ADD COLUMN ${c} ${d}`);
}
const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
for (const [c, d] of [['tokens', 'INTEGER NOT NULL DEFAULT 0'], ['fskin', "TEXT NOT NULL DEFAULT 'p1'"], ['tokens_day', 'TEXT'], ['tokens_today', 'INTEGER NOT NULL DEFAULT 0'], ['fights_won', 'INTEGER NOT NULL DEFAULT 0']]) {
  if (!cols.includes(c)) db.exec(`ALTER TABLE users ADD COLUMN ${c} ${d}`);
}

const HEX = /^#[0-9a-f]{6}$/i;
function cleanSfx(sfx) {
  if (!sfx) return null;
  const out = {};
  for (const k of SFX_SLOTS) {
    const v = sfx[k]; if (!v) continue;
    if (v.wave === 'upload') { // an uploaded clip (validated & stored by /api/sfx)
      if (!soundExists(v.src)) throw new Error(`The uploaded sound for ${k} is missing. Upload it again.`);
      out[k] = { wave: 'upload', src: v.src, vol: Math.max(0.05, Math.min(1, Number(v.vol) || 0.8)) }; continue;
    }
    if (!WAVES.includes(v.wave)) throw new Error(`Pick a sound type for ${k}.`);
    const num = (x, lo, hi) => Math.max(lo, Math.min(hi, Number(x) || lo));
    out[k] = { wave: v.wave, from: num(v.from, 40, 4000), to: num(v.to, 40, 4000), len: num(v.len, 0.03, 1), vol: num(v.vol, 0.02, 1) };
  }
  return Object.keys(out).length ? out : null;
}

function cleanPixel(d) {
  if (!Array.isArray(d.pal) || d.pal.length < 1 || d.pal.length > 16 || !d.pal.every((c) => HEX.test(c))) throw new Error('Palette must have 1–16 colors.');
  const frames = {}, n = SPRITE * SPRITE, ok = new RegExp(`^[0-9a-f.]{${n}}$`);
  for (const a of ANIMS) {
    const list = d.frames?.[a];
    if (!list) continue;
    if (!Array.isArray(list) || list.length > 4) throw new Error(`"${a}" can have up to 4 frames.`);
    const clean = list.filter((f) => typeof f === 'string' && ok.test(f) && /[0-9a-f]/.test(f));
    for (const f of clean) for (const ch of f) if (ch !== '.' && parseInt(ch, 16) >= d.pal.length) throw new Error('A pixel uses a color that is not in the palette.');
    if (clean.length) frames[a] = clean;
  }
  const missing = REQUIRED_ANIMS.filter((a) => !frames[a]);
  if (missing.length) throw new Error(`Draw at least one frame for: ${missing.join(', ')}.`);
  return { kind: 'pixel', pal: d.pal.map((c) => c.toLowerCase()), frames };
}

/** Validates a skin from a user (basic recipe or pixel sprite). Returns a clean copy or throws. */
export function cleanSkin(data, kind = 'basic') {
  const d = data || {};
  if (kind === 'pixel') { const out = cleanPixel(d); const sfx = cleanSfx(d.sfx); if (sfx) out.sfx = sfx; return out; }
  if (!HAIR.includes(d.hair)) throw new Error('Pick a hair style.');
  if (!OUTFIT.includes(d.outfit)) throw new Error('Pick an outfit.');
  const colors = {};
  for (const k of COLOR_KEYS) {
    const v = String(d.colors?.[k] ?? '');
    if (k === 'band' && v === '') { colors[k] = ''; continue; }
    if (!HEX.test(v)) throw new Error(`Bad color for ${k}.`);
    colors[k] = v.toLowerCase();
  }
  const out = { hair: d.hair, outfit: d.outfit, colors };
  const sfx = cleanSfx(d.sfx); if (sfx) out.sfx = sfx;
  return out;
}

/** The skin recipe a user has equipped (falls back to the first preset). */
export function equippedSkin(userId) {
  const u = db.prepare('SELECT fskin FROM users WHERE id=?').get(userId);
  return skinById(u?.fskin) || PRESETS[0];
}
export function skinById(id) {
  const p = PRESETS.find((k) => k.id === id);
  if (p) return p;
  const m = /^u(\d+)$/.exec(id || '');
  if (!m) return null;
  const row = db.prepare('SELECT id, name, data FROM fighter_skins WHERE id=? AND banned=0').get(Number(m[1]));
  return row ? { id: 'u' + row.id, name: row.name, data: JSON.parse(row.data) } : null;
}
export function ownsSkin(userId, id) {
  if (PRESETS.some((k) => k.id === id)) return true;
  const m = /^u(\d+)$/.exec(id || ''); if (!m) return false;
  return !!db.prepare('SELECT 1 FROM owned_fskins o JOIN fighter_skins s ON s.id=o.skin_id WHERE o.user_id=? AND o.skin_id=? AND s.banned=0').get(userId, Number(m[1]));
}

/** Give tokens for a fight win. Human wins are capped per day so friends can't farm each other. */
export const DAILY_PVP_TOKEN_CAP = 100;
export function awardTokens(userId, amount, { pvp }) {
  const today = new Date().toISOString().slice(0, 10);
  const u = db.prepare('SELECT tokens_day, tokens_today FROM users WHERE id=?').get(userId);
  let earned = amount;
  if (pvp) {
    const sofar = u.tokens_day === today ? u.tokens_today : 0;
    earned = Math.max(0, Math.min(amount, DAILY_PVP_TOKEN_CAP - sofar));
    db.prepare('UPDATE users SET tokens_day=?, tokens_today=? WHERE id=?').run(today, sofar + earned, userId);
  }
  db.prepare('UPDATE users SET tokens=tokens+?, fights_won=fights_won+1 WHERE id=?').run(earned, userId);
  return earned;
}
