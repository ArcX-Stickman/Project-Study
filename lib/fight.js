// Server-authoritative 1v1 fighting simulation (30 ticks/second).
// Clients only send button states; the server decides every hit, so nobody can cheat from the browser.
// Units are "stage pixels": the stage is 256 wide, fighters stand on y = 0 (height above floor).

export const TICK_HZ = 30;
const STAGE_W = 256, WALL = 14, GRAVITY = 0.85, JUMP_V = 8.6, WALK = 2.3, MAX_HP = 1000;
const ROUND_TICKS = 60 * TICK_HZ;

// Attack table: total frames, active window, reach, damage, hit stun, knockback.
const MOVES = {
  punch: { frames: 10, from: 3, to: 5, reach: 24, dmg: 45, stun: 12, kb: 2.5, meter: 4 },
  kick: { frames: 15, from: 5, to: 8, reach: 30, dmg: 65, stun: 16, kb: 4, meter: 5 },
  air: { frames: 14, from: 3, to: 10, reach: 24, dmg: 55, stun: 14, kb: 3, meter: 4 },
};
export const COST = { blast: 34, super: 100 };

function fighter(slot) {
  return {
    slot, x: slot === 0 ? 80 : 176, y: 0, vx: 0, vy: 0, face: slot === 0 ? 1 : -1,
    hp: MAX_HP, meter: 0, state: 'idle', t: 0, hitDone: false, combo: 0, wins: 0,
    input: {}, prevInput: {},
  };
}

export function createMatch() {
  return {
    f: [fighter(0), fighter(1)], shots: [], round: 1, phase: 'intro', phaseT: 0,
    clock: ROUND_TICKS, events: [], winner: null, tick: 0, freeze: 0,
  };
}

function resetRound(m) {
  for (const f of m.f) {
    const w = f.wins, meter = f.meter;
    Object.assign(f, fighter(f.slot), { wins: w, meter: Math.min(meter, 50) });
  }
  m.shots = []; m.clock = ROUND_TICKS; m.phase = 'intro'; m.phaseT = 0;
}

const pressed = (f, k) => f.input[k] && !f.prevInput[k];
const busy = (f) => ['punch', 'kick', 'air', 'hit', 'blast', 'super', 'ko', 'win', 'blockstun'].includes(f.state);

/** Called when a player answers a study question. Correct answers are the main way to charge Ki. */
export function studyResult(m, slot, correct) {
  const f = m.f[slot];
  f.meter = Math.max(0, Math.min(100, f.meter + (correct ? 34 : -12)));
  m.events.push({ type: correct ? 'charge' : 'drain', slot });
}

function startState(f, s) { f.state = s; f.t = 0; f.hitDone = false; }

function damage(m, att, def, amount, stun, kb, kind) {
  const blocking = def.state === 'block' && def.face === -att.face && def.y === 0;
  if (blocking) {
    def.hp -= Math.round(amount * 0.12); startState(def, 'blockstun'); def.stun = 6; def.vx = att.face * kb * 0.6;
    m.events.push({ type: 'block', x: def.x - att.face * 8, y: def.y + 30 });
    return;
  }
  att.combo = att.state === 'super' ? att.combo : att.combo + 1;
  def.combo = 0;
  def.hp -= amount; startState(def, 'hit'); def.stun = stun; def.vx = att.face * kb;
  if (def.y > 0) def.vy = 3;
  m.events.push({ type: 'hit', x: def.x - att.face * 6, y: def.y + 32, power: amount, kind, combo: att.combo, slot: att.slot });
  if (kind !== 'super') att.meter = Math.min(100, att.meter + 4);
  if (def.hp <= 0) { def.hp = 0; startState(def, 'ko'); def.vy = 6; def.vx = att.face * 3; m.events.push({ type: 'ko', slot: def.slot }); m.freeze = 18; }
}

function stepFighter(m, f, o) {
  const inp = f.input;
  // auto-face the opponent when free
  if (!busy(f) && f.y === 0) f.face = o.x >= f.x ? 1 : -1;

  if (f.state === 'ko' || f.state === 'win') { f.t++; }
  else if (f.state === 'hit' || f.state === 'blockstun') { f.t++; if (f.t >= f.stun) startState(f, 'idle'); }
  else if (MOVES[f.state]) {
    const mv = MOVES[f.state]; f.t++;
    if (!f.hitDone && f.t >= mv.from && f.t <= mv.to) {
      const dx = (o.x - f.x) * f.face, dy = Math.abs((o.y + 24) - (f.y + (f.state === 'kick' ? 20 : 30)));
      if (dx > -4 && dx < mv.reach && dy < 26 && o.state !== 'ko') { f.hitDone = true; damage(m, f, o, mv.dmg, mv.stun, mv.kb, f.state); }
    }
    if (f.t >= mv.frames) startState(f, f.y > 0 ? 'jump' : 'idle');
  } else if (f.state === 'blast') {
    f.t++;
    if (f.t === 8) { m.shots.push({ owner: f.slot, x: f.x + f.face * 16, y: f.y + 28, vx: f.face * 5.2, life: 80 }); m.events.push({ type: 'shoot', slot: f.slot }); }
    if (f.t >= 18) startState(f, 'idle');
  } else if (f.state === 'super') {
    f.t++;
    if (f.t === 1) { m.events.push({ type: 'super', slot: f.slot }); m.freeze = 14; }
    if (f.t >= 16 && f.t <= 34 && !f.hitDone) {
      const ahead = (o.x - f.x) * f.face > 0, dy = Math.abs(o.y - f.y);
      if (ahead && dy < 40 && o.state !== 'ko') { f.hitDone = true; damage(m, f, o, 300, 30, 6, 'super'); }
    }
    if (f.t >= 44) startState(f, 'idle');
  } else {
    // free to act
    if (inp.block && f.y === 0) { if (f.state !== 'block') startState(f, 'block'); f.vx = 0; }
    else {
      if (f.state === 'block') startState(f, 'idle');
      if (pressed(f, 'superBtn') && f.meter >= COST.super && f.y === 0) { f.meter -= COST.super; startState(f, 'super'); f.vx = 0; }
      else if (pressed(f, 'special') && f.meter >= COST.blast && f.y === 0) { f.meter -= COST.blast; startState(f, 'blast'); f.vx = 0; }
      else if (pressed(f, 'punch')) { startState(f, f.y > 0 ? 'air' : 'punch'); if (f.y === 0) f.vx = 0; }
      else if (pressed(f, 'kick')) { startState(f, f.y > 0 ? 'air' : 'kick'); if (f.y === 0) f.vx = 0; }
      else if (f.y === 0) {
        f.vx = inp.left ? -WALK : inp.right ? WALK : 0;
        if (inp.up) { f.vy = JUMP_V; f.y = 0.01; startState(f, 'jump'); }
        else if (f.state !== 'jump') { const s = f.vx ? 'walk' : 'idle'; if (f.state !== s) startState(f, s); else f.t++; }
      }
    }
  }

  // physics
  if (f.y > 0 || f.vy > 0) {
    f.vy -= GRAVITY; f.y += f.vy;
    if (f.y <= 0) { f.y = 0; f.vy = 0; if (f.state === 'jump' || f.state === 'air') { startState(f, 'idle'); m.events.push({ type: 'land', x: f.x }); } }
  }
  f.x += f.vx;
  if (['hit', 'blockstun', 'ko'].includes(f.state)) f.vx *= 0.82;
  f.x = Math.max(WALL, Math.min(STAGE_W - WALL, f.x));
}

/** Advance one tick. Returns true when the whole match is over. */
export function step(m) {
  m.tick++;
  // (events are cleared by the room after each snapshot is sent)
  if (m.freeze > 0) { m.freeze--; return false; }
  const [a, b] = m.f;

  if (m.phase === 'intro') {
    if (++m.phaseT === 1) m.events.push({ type: 'round', round: m.round });
    if (m.phaseT >= 60) { m.phase = 'fight'; m.events.push({ type: 'fight' }); }
    for (const f of m.f) { f.prevInput = f.input; }
    return false;
  }
  if (m.phase === 'end') {
    m.phaseT++;
    for (const f of m.f) { stepFighter(m, f, f === a ? b : a); f.prevInput = { ...f.input }; }
    if (m.phaseT >= 90) {
      if (a.wins >= 2 || b.wins >= 2) { m.winner = a.wins >= 2 ? 0 : 1; m.phase = 'over'; return true; }
      m.round++; resetRound(m);
    }
    return false;
  }
  if (m.phase === 'over') return true;

  stepFighter(m, a, b); stepFighter(m, b, a);
  // keep fighters from overlapping
  const gap = b.x - a.x, minGap = 18;
  if (Math.abs(gap) < minGap && Math.abs(a.y - b.y) < 30) {
    const push = (minGap - Math.abs(gap)) / 2 * Math.sign(gap || 1);
    a.x -= push; b.x += push;
  }
  // projectiles
  for (const s of m.shots) {
    s.x += s.vx; s.life--;
    const target = m.f[1 - s.owner], owner = m.f[s.owner];
    if (Math.abs(target.x - s.x) < 12 && Math.abs(target.y + 26 - s.y) < 26 && target.state !== 'ko') {
      s.life = 0; damage(m, owner, target, 110, 18, 4, 'blast');
    }
  }
  // two blasts cancel each other
  if (m.shots.length === 2 && Math.abs(m.shots[0].x - m.shots[1].x) < 10) { m.events.push({ type: 'clash', x: m.shots[0].x, y: m.shots[0].y }); m.shots.forEach((s) => { s.life = 0; }); }
  m.shots = m.shots.filter((s) => s.life > 0 && s.x > -20 && s.x < STAGE_W + 20);
  for (const f of m.f) f.prevInput = { ...f.input };

  // round end: KO or time
  m.clock--;
  const ko = m.f.find((f) => f.state === 'ko');
  if (ko || m.clock <= 0) {
    const w = ko ? m.f[1 - ko.slot] : a.hp === b.hp ? null : a.hp > b.hp ? a : b;
    if (w) { w.wins++; startState(w, 'win'); }
    if (!ko) m.events.push({ type: 'time' });
    m.events.push({ type: 'roundEnd', winner: w ? w.slot : -1, round: m.round });
    m.phase = 'end'; m.phaseT = 0;
    if (!w) { a.wins++; b.wins++; } // a draw counts for both
  }
  return false;
}

/** Compact snapshot sent to clients every tick. */
export function snapshot(m) {
  return {
    p: m.phase, r: m.round, c: Math.ceil(m.clock / TICK_HZ), tk: m.tick,
    f: m.f.map((f) => ({ x: +f.x.toFixed(1), y: +f.y.toFixed(1), d: f.face, s: f.state, t: f.t, hp: Math.max(0, f.hp) / MAX_HP, m: f.meter, w: f.wins, cb: f.combo })),
    sh: m.shots.map((s) => ({ x: +s.x.toFixed(1), y: s.y, o: s.owner })),
    e: m.events,
  };
}

/** Simple CPU opponent: approaches, mixes punches and kicks, blocks sometimes, uses Ki when it has it. */
export function cpuInput(m, slot, level = 1) {
  const f = m.f[slot], o = m.f[1 - slot], dist = Math.abs(o.x - f.x), inp = {};
  const r = Math.random();
  if (m.phase !== 'fight' || f.state === 'ko') return inp;
  const oAttacking = ['punch', 'kick', 'air', 'super'].includes(o.state) || m.shots.some((s) => s.owner !== slot && Math.abs(s.x - f.x) < 60);
  if (oAttacking && r < 0.35 * level) { inp.block = true; return inp; }
  if (f.meter >= COST.super && dist < 120 && r < 0.05) { inp.superBtn = true; return inp; }
  if (f.meter >= COST.blast && dist > 70 && r < 0.04) { inp.special = true; return inp; }
  if (dist > 30) { if (o.x > f.x) inp.right = true; else inp.left = true; if (r < 0.01) inp.up = true; }
  else if (r < 0.18 * level) { if (Math.random() < 0.6) inp.punch = true; else inp.kick = true; }
  else if (r < 0.22) inp.left = o.x > f.x; // step back sometimes
  return inp;
}
