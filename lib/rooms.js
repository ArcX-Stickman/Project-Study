// Multiplayer rooms over WebSockets: join codes, friends' invites, 1v1 challenges, spectators,
// and study questions that charge your Ki meter during the fight.
import { WebSocketServer } from 'ws';
import crypto from 'node:crypto';
import { db } from './db.js';
import { createMatch, step, snapshot, studyResult, cpuInput, TICK_HZ } from './fight.js';
import { equippedSkin, awardTokens } from './fskins.js';
import { quickCheck } from './check.js';
import { demoUnit } from './demo.js';
import { can, displayName, lockedMessage } from './kids.js';
const userRow = (id) => db.prepare('SELECT * FROM users WHERE id=?').get(id);

const rooms = new Map();          // code -> room
const online = new Map();         // userId -> Set<ws>
const MAX_MEMBERS = 8;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I mix-ups
const INPUT_KEYS = ['left', 'right', 'up', 'block', 'punch', 'kick', 'special', 'superBtn'];

export const isOnline = (userId) => online.has(userId);
/** Disconnect every socket of a user (used when a moderator suspends or bans them). */
export function kickUser(userId) { for (const ws of online.get(userId) || []) { try { ws.send(JSON.stringify({ t: 'kicked' })); ws.close(4003, 'suspended'); } catch {} } }

function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function toUser(userId, msg) { for (const ws of online.get(userId) || []) send(ws, msg); }
function toRoom(room, msg) { const s = JSON.stringify(msg); for (const m of room.members.values()) for (const ws of m.sockets) if (ws.readyState === 1) ws.send(s); }

function friendsOf(userId) {
  return db.prepare(`SELECT CASE WHEN from_id=? THEN to_id ELSE from_id END AS id FROM friends WHERE status='accepted' AND (from_id=? OR to_id=?)`).all(userId, userId, userId).map((r) => r.id);
}
const areFriends = (a, b) => !!db.prepare(`SELECT 1 FROM friends WHERE status='accepted' AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?))`).get(a, b, b, a);

// ---------- study questions ----------
function questionPool(userId, unitId) {
  let plan = null, title = 'Demo: Geometric Sequences';
  if (unitId) {
    const u = db.prepare("SELECT title, data FROM units WHERE id=? AND user_id=? AND status='ready'").get(unitId, userId);
    if (u) { plan = JSON.parse(u.data); title = u.title; }
  }
  plan = plan || demoUnit;
  const all = plan.lessons.flatMap((l, li) => l.questions.map((q) => ({ ...q, lesson: li })));
  const mcq = all.filter((q) => q.kind === 'mcq');
  const quick = all.filter((q) => q.kind === 'frq' && ['numeric', 'expression', 'short_text'].includes(q.answer_type));
  // Normal questions are multiple choice (fast). Free-response and later-lesson questions are the HARD ones,
  // served when you get exhausted (and worth more energy).
  const pool = [...mcq, ...quick];
  const normal = pool.map((q, i) => i).filter((i) => pool[i].kind === 'mcq');
  const lastLesson = Math.max(0, ...pool.map((q) => q.lesson));
  const hard = pool.map((q, i) => i).filter((i) => pool[i].kind === 'frq' || pool[i].lesson === lastLesson);
  return { title, pool, normal: normal.length >= 3 ? normal : pool.map((_, i) => i), hard: hard.length ? hard : pool.map((_, i) => i) };
}

function nextQuestion(room, member, hard = false) {
  if (!room.pool.length) return;
  let idx;
  if (hard) {
    // a question you missed before beats a random hard one
    const missed = (member.missed || []).filter((i) => !member.q || i !== member.q.idx);
    idx = missed.length ? missed.shift() : room.hard[Math.floor(Math.random() * room.hard.length)];
    member.missed = (member.missed || []).filter((i) => i !== idx);
  } else {
    if (!member.order || member.qPos >= member.order.length) { member.order = [...room.normal].sort(() => Math.random() - 0.5); member.qPos = 0; }
    idx = member.order[member.qPos++];
  }
  const q = room.pool[idx];
  member.q = { idx, id: crypto.randomBytes(4).toString('hex'), hard };
  const msg = { t: 'question', id: member.q.id, prompt: q.prompt, kind: q.kind, choices: q.kind === 'mcq' ? q.choices : [], hint: q.hint, hard };
  for (const ws of member.sockets) send(ws, msg);
}

function grade(q, a) {
  if (q.kind === 'mcq') return Number(a.choice) === q.correct_index;
  return quickCheck(q, String(a.answer || '').slice(0, 200)) === true;
}

// ---------- rooms ----------
function roomState(room) {
  const mt = room.match;
  return {
    t: 'room', code: room.code, title: room.title, host: room.host,
    members: [...room.members.values()].map((m) => ({ id: m.id, name: m.name, skin: m.skin, won: m.won })),
    match: mt ? { ids: mt.ids, names: mt.names, skins: mt.skins, cpu: mt.cpu } : null,
  };
}

function joinRoom(ws, room) {
  leaveRoom(ws);
  const u = ws.user;
  let m = room.members.get(u.id);
  if (!m) {
    if (room.members.size >= MAX_MEMBERS) return send(ws, { t: 'error', msg: 'That room is full (8 players).' });
    const row = db.prepare('SELECT fights_won FROM users WHERE id=?').get(u.id);
    m = { id: u.id, name: displayName(userRow(u.id)), skin: equippedSkin(u.id), won: row?.fights_won || 0, sockets: new Set(), stats: { answered: 0, correct: 0 } };
    room.members.set(u.id, m);
  }
  m.sockets.add(ws); ws.room = room.code;
  toRoom(room, roomState(room));
  nextQuestion(room, m);
  if (room.match) send(ws, startMsg(room, u.id));
}

function leaveRoom(ws) {
  const room = rooms.get(ws.room); ws.room = null;
  if (!room) return;
  const m = room.members.get(ws.user.id);
  if (m) { m.sockets.delete(ws); if (m.sockets.size) return; room.members.delete(ws.user.id); }
  if (room.match && room.match.ids.includes(ws.user.id)) endMatch(room, room.match.ids.indexOf(ws.user.id) === 0 ? 1 : 0, 'forfeit');
  if (!room.members.size) { rooms.delete(room.code); return; }
  if (room.host === ws.user.id) room.host = room.members.keys().next().value;
  toRoom(room, roomState(room));
}

function newCode() { let c; do { c = Array.from({ length: 6 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join(''); } while (rooms.has(c)); return c; }

// ---------- matches ----------
function startMsg(room, userId) {
  const mt = room.match;
  return { t: 'start', ids: mt.ids, names: mt.names, skins: mt.skins, cpu: mt.cpu, you: mt.ids.indexOf(userId) };
}

function startMatch(room, aId, bId) {
  if (room.match) return;
  const a = room.members.get(aId), b = bId === 'cpu' ? null : room.members.get(bId);
  if (!a || (bId !== 'cpu' && !b)) return;
  const cpuSkin = { id: 'cpu', name: 'CPU', data: { hair: 'spiky', outfit: 'jacket', colors: { hair: '#e23b4a', skin: '#c98b66', top: '#1b1a2e', pants: '#53309c', belt: '#e23b4a', band: '', aura: '#ff5f6d', eyes: '#ff5f6d' } } };
  room.match = {
    sim: createMatch(), ids: [aId, b ? bId : 'cpu'], cpu: !b, names: [a.name, b ? b.name : 'CPU Rival'], skins: [a.skin, b ? b.skin : cpuSkin],
    stats: [{ answered: 0, correct: 0 }, { answered: 0, correct: 0 }], started: Date.now(),
  };
  room.challenges = new Map();
  for (const m of room.members.values()) for (const ws of m.sockets) send(ws, startMsg(room, m.id));
  toRoom(room, roomState(room));
  room.match.timer = setInterval(() => tick(room), 1000 / TICK_HZ);
}

function tick(room) {
  const mt = room.match; if (!mt) return;
  if (mt.cpu) {
    mt.sim.f[1].input = cpuInput(mt.sim, 1, 0.8);
    // the CPU "studies" too: roughly one answer every 6 seconds, right ~70% of the time
    if (mt.sim.phase === 'fight' && Math.random() < 1 / (6 * TICK_HZ)) { const ok = Math.random() < 0.7; studyResult(mt.sim, 1, ok); mt.stats[1].answered++; if (ok) mt.stats[1].correct++; }
  }
  const over = step(mt.sim);
  // Attacking with no energy = exhausted: that player's question is swapped for a HARD one right away.
  for (const e of mt.sim.events) if (e.type === 'exhausted') { const m = room.members.get(mt.ids[e.slot]); if (m) nextQuestion(room, m, true); }
  toRoom(room, { t: 'state', s: snapshot(mt.sim) });
  mt.sim.events = [];
  if (over) endMatch(room, mt.sim.winner, 'ko');
}

function endMatch(room, winnerSlot, why) {
  const mt = room.match; if (!mt) return;
  clearInterval(mt.timer); room.match = null;
  const tokens = {};
  const winnerId = mt.ids[winnerSlot];
  if (winnerId !== 'cpu' && winnerId != null) {
    const longEnough = Date.now() - mt.started > 20000; // forfeits right away earn nothing
    const amount = mt.cpu ? 2 : why === 'forfeit' && !longEnough ? 0 : 10;
    tokens[winnerId] = amount ? awardTokens(winnerId, amount, { pvp: !mt.cpu }) : 0;
    const m = room.members.get(winnerId); if (m) m.won++;
  }
  toRoom(room, { t: 'end', winner: winnerSlot, why, ids: mt.ids, names: mt.names, tokens, stats: mt.stats, cpu: mt.cpu });
  toRoom(room, roomState(room));
}

// ---------- socket handling ----------
export function attachRooms(server, userFromRequest) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  server.on('upgrade', (req, socket, head) => {
    if (!req.url.startsWith('/ws')) return socket.destroy();
    const user = userFromRequest(req);
    if (!user) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); return socket.destroy(); }
    wss.handleUpgrade(req, socket, head, (ws) => { ws.user = user; wss.emit('connection', ws); });
  });

  wss.on('connection', (ws) => {
    const uid = ws.user.id;
    if (!online.has(uid)) { online.set(uid, new Set()); for (const f of friendsOf(uid)) toUser(f, { t: 'presence', id: uid, online: true }); }
    online.get(uid).add(ws);
    send(ws, { t: 'hello', you: { ...ws.user, name: displayName(userRow(uid)) } });
    let budget = 0, last = Date.now();
    ws.isAlive = true; ws.on('pong', () => { ws.isAlive = true; });

    ws.on('message', (raw) => {
      // simple flood protection: ~80 messages per second max
      const now = Date.now(); budget = Math.max(0, budget - (now - last) * 0.08); last = now;
      if (++budget > 80) return;
      let msg; try { msg = JSON.parse(raw); } catch { return; }
      const room = rooms.get(ws.room);
      switch (msg.t) {
        case 'create': {
          // under-13s without a parent's OK can only make a private room to fight the CPU
          if (!msg.cpu && !can(userRow(uid), 'multiplayer')) return send(ws, { t: 'error', msg: lockedMessage(userRow(uid), 'multiplayer') });
          const qp = questionPool(uid, Number(msg.unitId) || null);
          const code = newCode();
          const r = { code, host: uid, ...qp, members: new Map(), match: null, challenges: new Map() };
          rooms.set(code, r); joinRoom(ws, r);
          if (msg.cpu) startMatch(r, uid, 'cpu');
          break;
        }
        case 'join': {
          if (!can(userRow(uid), 'multiplayer')) return send(ws, { t: 'error', msg: lockedMessage(userRow(uid), 'multiplayer') });
          const r = rooms.get(String(msg.code || '').toUpperCase().trim());
          if (!r) return send(ws, { t: 'error', msg: 'No room with that code. Check the letters and try again.' });
          joinRoom(ws, r); break;
        }
        case 'leave': leaveRoom(ws); send(ws, { t: 'left' }); break;
        case 'challenge': {
          if (!room) return;
          if (room.match) return send(ws, { t: 'error', msg: 'A match is already running. Watch and study until it ends!' });
          if (msg.to === 'cpu') return startMatch(room, uid, 'cpu');
          const to = Number(msg.to); if (!room.members.has(to) || to === uid) return;
          room.challenges.set(to, uid);
          toUser(to, { t: 'challenged', from: uid, name: ws.user.username });
          send(ws, { t: 'info', msg: 'Challenge sent. Waiting for them to accept…' });
          break;
        }
        case 'accept': {
          if (!room || room.challenges.get(uid) !== Number(msg.from)) return;
          startMatch(room, Number(msg.from), uid); break;
        }
        case 'decline': {
          if (!room) return;
          const from = room.challenges.get(uid); room.challenges.delete(uid);
          if (from) toUser(from, { t: 'info', msg: `${ws.user.username} declined. Maybe next round!` });
          break;
        }
        case 'input': {
          const mt = room?.match; if (!mt) return;
          const slot = mt.ids.indexOf(uid); if (slot < 0) return;
          const k = {}; for (const key of INPUT_KEYS) if (msg.k?.[key]) k[key] = true;
          mt.sim.f[slot].input = k; break;
        }
        case 'answer': {
          const m = room?.members.get(uid); if (!m || !m.q || m.q.id !== msg.id) return;
          const q = room.pool[m.q.idx], ok = grade(q, msg), hard = m.q.hard;
          if (!ok) m.missed = [...new Set([...(m.missed || []), m.q.idx])];
          m.q = null; m.stats.answered++; if (ok) m.stats.correct++;
          const mt = room.match, slot = mt ? mt.ids.indexOf(uid) : -1;
          if (slot >= 0) { studyResult(mt.sim, slot, ok, hard); mt.stats[slot].answered++; if (ok) mt.stats[slot].correct++; }
          const explain = ok ? '' : (q.kind === 'mcq' ? q.choice_feedback?.[Number(msg.choice)] : '') || q.common_mistake || '';
          send(ws, { t: 'answerResult', correct: ok, explain, answer: q.kind === 'mcq' ? q.choices[q.correct_index] : q.answer, fighting: slot >= 0, hard, gain: ok ? (hard ? 40 : 25) : -8 });
          setTimeout(() => { if (room.members.has(uid)) nextQuestion(room, m); }, ok ? 300 : 1800);
          break;
        }
        case 'invite': {
          if (!can(userRow(uid), 'friends')) return send(ws, { t: 'error', msg: lockedMessage(userRow(uid), 'friends') });
          const to = Number(msg.to);
          if (!room || !areFriends(uid, to)) return send(ws, { t: 'error', msg: 'You can only invite friends.' });
          if (!isOnline(to)) return send(ws, { t: 'error', msg: 'That friend is offline right now.' });
          toUser(to, { t: 'invite', from: ws.user.username, code: room.code, title: room.title });
          send(ws, { t: 'info', msg: 'Invite sent!' });
          break;
        }
      }
    });

    ws.on('close', () => {
      leaveRoom(ws);
      const set = online.get(uid); set?.delete(ws);
      if (set && !set.size) { online.delete(uid); for (const f of friendsOf(uid)) toUser(f, { t: 'presence', id: uid, online: false }); }
    });
  });

  // drop dead connections
  setInterval(() => { for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); } }, 30000).unref();
  return wss;
}
