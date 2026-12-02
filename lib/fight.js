// Server-authoritative 1v1 fighting simulation (30 ticks/second).
// Clients only send button states; the server decides every hit, so nobody can cheat from the browser.
// Units are "stage pixels": the stage is 256 wide, fighters stand on y = 0 (height above floor).
//
// ENERGY: every attack costs energy, and energy comes from answering study questions (Gimkit-style).
// Attack with an empty tank and you become EXHAUSTED: dizzy, open to punishment, and your next
// question is a hard one.

export const TICK_HZ = 30;
const STAGE_W = 256, WALL = 14, GRAVITY = 0.85, JUMP_V = 8.6, WALK = 2.3, MAX_HP = 1000;
const ROUND_TICKS = 75 * TICK_HZ;

// Energy economy (also shown in the controls help)
export const COST = { punch: 4, kick: 6, air: 5, upper: 10, sweep: 8, rush: 12, tele: 15, blast: 20, super: 60 };
export const GAIN = { correct: 25, hard: 40, wrong: -8, hit: 1 };
const START_ENERGY = 40, DIZZY_TICKS = 45;

// Attack table: frames, active window, reach, damage, stun, knockback, + special effects.
const MOVES = {
  punch: { frames: 11, from: 3, to: 5, reach: 24, dmg: 40, stun: 14, kb: 2, chain: true, stop: 3 },
  kick: { frames: 15, from: 5, to: 8, reach: 30, dmg: 60, stun: 17, kb: 3.5, chain: true, stop: 4 },
  air: { frames: 14, from: 3, to: 10, reach: 24, dmg: 50, stun: 15, kb: 2.5, stop: 3, juggle: true },
  upper: { frames: 18, from: 3, to: 8, reach: 22, dmg: 75, stun: 20, kb: 1, launch: 9.5, stop: 6 },
  sweep: { frames: 19, from: 5, to: 9, reach: 32, dmg: 55, stun: 20, kb: 2, knockdown: true, low: true, stop: 4 },
  rush: { frames: 17, from: 4, to: 10, reach: 24, dmg: 70, stun: 18, kb: 5.5, dashV: 6.5, wallBounce: true, stop: 6 },
};

function fighter(slot) {
  return {
    slot, x: slot === 0 ? 80 : 176, y: 0, vx: 0, vy: 0, face: slot === 0 ? 1 : -1,
    hp: MAX_HP, en: START_ENERGY, state: 'idle', t: 0, hitDone: false, combo: 0, chain: 0, juggle: 0, wins: 0,
    input: {}, prevInput: {}, inv: 0,
  };
}

export function createMatch() {
  return { f: [fighter(0), fighter(1)], shots: [], round: 1, phase: 'intro', phaseT: 0, clock: ROUND_TICKS, events: [], winner: null, tick: 0, freeze: 0, clash: null };
}

function resetRound(m) {
  for (const f of m.f) { const { wins, en } = f; Object.assign(f, fighter(f.slot), { wins, en: Math.max(30, Math.min(en, 100)) }); }
  m.shots = []; m.clock = ROUND_TICKS; m.phase = 'intro'; m.phaseT = 0; m.clash = null;
}

const pressed = (f, k) => f.input[k] && !f.prevInput[k];
const LOCKED = ['punch', 'kick', 'air', 'upper', 'sweep', 'rush', 'tele', 'hit', 'blast', 'super', 'ko', 'win', 'blockstun', 'dizzy', 'down', 'getup', 'launched', 'clash'];
const busy = (f) => LOCKED.includes(f.state);
function startState(f, s) { f.state = s; f.t = 0; f.hitDone = false; }

/** A study answer. Correct answers are the main source of energy. */
export function studyResult(m, slot, correct, hard = false) {
  const f = m.f[slot];
  const g = correct ? (hard ? GAIN.hard : GAIN.correct) : GAIN.wrong;
  f.en = Math.max(0, Math.min(100, f.en + g));
  m.events.push({ type: correct ? 'charge' : 'drain', slot, amount: g, hard });
  if (correct && f.state === 'dizzy') { startState(f, 'idle'); m.events.push({ type: 'recover', slot }); } // studying snaps you out of it
}

/** Spend energy, or become exhausted. Returns true if the move can happen. */
function spend(m, f, move) {
  const c = COST[move];
  if (f.en >= c) { f.en -= c; return true; }
  startState(f, 'dizzy'); f.vx = 0;
  m.events.push({ type: 'exhausted', slot: f.slot, x: f.x });
  return false;
}

function knockdown(m, def) { startState(def, 'down'); def.vx *= 0.5; m.events.push({ type: 'down', x: def.x }); }

function damage(m, att, def, mv, kind) {
  if (def.inv > 0 || def.state === 'getup') return;
  const blocking = def.state === 'block' && def.face === -att.face && def.y === 0 && !(mv.low && false);
  if (blocking && kind !== 'super') {
    def.hp -= Math.round(mv.dmg * 0.12); def.en = Math.max(0, def.en - 2);
    startState(def, 'blockstun'); def.stun = 7; def.vx = att.face * mv.kb * 0.7;
    m.events.push({ type: 'block', x: def.x - att.face * 8, y: def.y + 30 });
    m.freeze = Math.max(m.freeze, 2);
    return;
  }
  // combo damage scaling, and extra damage on a dizzy (exhausted) opponent
  att.combo = def.state === 'hit' || def.state === 'launched' || def.state === 'dizzy' ? att.combo + 1 : 1;
  def.combo = 0;
  const scale = Math.max(0.45, 1 - 0.1 * (att.combo - 1)) * (def.state === 'dizzy' ? 1.3 : 1);
  const dmg = Math.round(mv.dmg * scale);
  def.hp -= dmg; def.vx = att.face * mv.kb; def.stun = mv.stun;
  att.en = Math.min(100, att.en + GAIN.hit);
  const airborne = def.y > 0 || def.state === 'launched';
  if (mv.launch) { startState(def, 'launched'); def.vy = mv.launch; def.y = Math.max(def.y, 1); def.juggle = 0; }
  else if (airborne && def.juggle < 3) { startState(def, 'launched'); def.vy = 4.5; def.juggle++; }
  else if (mv.knockdown || airborne) knockdown(m, def);
  else startState(def, 'hit');
  if (mv.wallBounce && (def.x < WALL + 18 || def.x > STAGE_W - WALL - 18)) { def.vx = -def.vx * 0.8; m.events.push({ type: 'wall', x: def.x }); }
  m.freeze = Math.max(m.freeze, mv.stop || 3);
  m.events.push({ type: 'hit', x: def.x - att.face * 6, y: def.y + 32, power: dmg, kind, combo: att.combo, slot: att.slot });
  if (def.hp <= 0) { def.hp = 0; startState(def, 'ko'); def.vy = 6; def.y = Math.max(def.y, 1); def.vx = att.face * 3; m.events.push({ type: 'ko', slot: def.slot }); m.freeze = 20; }
}

function tryAttack(m, f, o) {
  const toward = (f.face > 0 && f.input.right) || (f.face < 0 && f.input.left);
  const down = f.input.block;
  let move = null;
  if (pressed(f, 'superBtn')) move = 'super';
  else if (pressed(f, 'special')) move = down ? 'tele' : 'blast';
  else if (pressed(f, 'punch')) move = f.y > 0 ? 'air' : down ? 'upper' : toward ? 'rush' : 'punch';
  else if (pressed(f, 'kick')) move = f.y > 0 ? 'air' : down ? 'sweep' : 'kick';
  if (!move) return false;
  if (move === 'super' && f.y > 0) return false;
  if (!spend(m, f, move)) return true;
  startState(f, move);
  if (f.y === 0) f.vx = 0;
  if (move === 'super') {
    m.events.push({ type: 'super', slot: f.slot }); m.freeze = 14;
    // DeathBattle-style beam struggle when both supers meet
    if (o.state === 'super' && o.t < 34 && o.face === -f.face) { startClash(m); }
  }
  return true;
}

function startClash(m) {
  m.clash = { t: 0, power: [0, 0] };
  for (const f of m.f) { startState(f, 'clash'); f.vx = 0; }
  m.events.push({ type: 'clash-start' });
}

function stepFighter(m, f, o) {
  if (f.inv > 0) f.inv--;
  if (!busy(f) && f.y === 0) f.face = o.x >= f.x ? 1 : -1;

  if (f.state === 'clash') { /* handled in step() */ }
  else if (f.state === 'ko' || f.state === 'win') f.t++;
  else if (f.state === 'hit' || f.state === 'blockstun') { if (++f.t >= f.stun) startState(f, 'idle'); }
  else if (f.state === 'dizzy') { if (++f.t >= DIZZY_TICKS) startState(f, 'idle'); }
  else if (f.state === 'launched') { f.t++; /* lands into knockdown in physics below */ }
  else if (f.state === 'down') { if (++f.t >= 28) { startState(f, 'getup'); } }
  else if (f.state === 'getup') { if (++f.t >= 12) { startState(f, 'idle'); f.inv = 6; } }
  else if (f.state === 'tele') {
    f.t++;
    if (f.t === 5) { f.x = Math.max(WALL, Math.min(STAGE_W - WALL, o.x - o.face * 22)); f.face = o.x >= f.x ? 1 : -1; m.events.push({ type: 'teleport', slot: f.slot, x: f.x }); }
    if (f.t >= 12) startState(f, 'idle');
  } else if (MOVES[f.state]) {
    const mv = MOVES[f.state]; f.t++;
    if (mv.dashV && f.t >= 2 && f.t <= 9) f.vx = f.face * mv.dashV; else if (mv.dashV) f.vx *= 0.6;
    if (!f.hitDone && f.t >= mv.from && f.t <= mv.to) {
      const dx = (o.x - f.x) * f.face, dy = Math.abs((o.y + 24) - (f.y + (f.state === 'kick' || f.state === 'sweep' ? 18 : 30)));
      if (dx > -4 && dx < mv.reach && dy < (f.state === 'upper' ? 40 : 26) && o.state !== 'ko') { f.hitDone = true; damage(m, f, o, mv, f.state); }
    }
    // chain combos: punch → punch → kick, or cancel any connected normal into a special
    if (mv.chain && f.hitDone && f.t > mv.to && f.chain < 2) {
      const next = pressed(f, 'punch') ? 'punch' : pressed(f, 'kick') ? 'kick' : null;
      if (next && spend(m, f, next)) { f.chain++; startState(f, next); f.hitDone = false; return physics(m, f); }
    }
    if (f.hitDone && (pressed(f, 'special') || pressed(f, 'superBtn')) && f.y === 0) { f.chain = 0; startState(f, 'idle'); tryAttack(m, f, o); return physics(m, f); }
    if (f.t >= mv.frames) { f.chain = 0; startState(f, f.y > 0 ? 'jump' : 'idle'); }
  } else if (f.state === 'blast') {
    if (++f.t === 8) { m.shots.push({ owner: f.slot, x: f.x + f.face * 16, y: f.y + 28, vx: f.face * 5.2, life: 80 }); m.events.push({ type: 'shoot', slot: f.slot }); }
    if (f.t >= 18) startState(f, 'idle');
  } else if (f.state === 'super') {
    f.t++;
    if (f.t >= 16 && f.t <= 34 && !f.hitDone) {
      const ahead = (o.x - f.x) * f.face > 0, dy = Math.abs(o.y - f.y);
      if (ahead && dy < 44 && o.state !== 'ko') { f.hitDone = true; damage(m, f, o, { dmg: 280, stun: 30, kb: 6, knockdown: true, wallBounce: true, stop: 10 }, 'super'); }
    }
    if (f.t >= 44) startState(f, 'idle');
  } else {
    // free to act
    if (!tryAttack(m, f, o)) {
      if (f.input.block && f.y === 0) { if (f.state !== 'block') startState(f, 'block'); f.vx = 0; }
      else if (f.y === 0) {
        if (f.state === 'block') startState(f, 'idle');
        f.vx = f.input.left ? -WALK : f.input.right ? WALK : 0;
        if (f.input.up) { f.vy = JUMP_V; f.y = 0.01; startState(f, 'jump'); }
        else { const s = f.vx ? 'walk' : 'idle'; if (f.state !== s) startState(f, s); else f.t++; }
      }
    }
  }
  physics(m, f);
}

function physics(m, f) {
  if (f.state === 'clash') return;
  if (f.y > 0 || f.vy > 0) {
    f.vy -= GRAVITY; f.y += f.vy;
    if (f.y <= 0) {
      f.y = 0; f.vy = 0;
      if (f.state === 'jump' || f.state === 'air') { startState(f, 'idle'); m.events.push({ type: 'land', x: f.x }); }
      if (f.state === 'launched') { knockdown(m, f); m.events.push({ type: 'land', x: f.x, heavy: true }); }
    }
  }
  f.x += f.vx;
  if (['hit', 'blockstun', 'ko', 'down', 'launched'].includes(f.state)) f.vx *= 0.82;
  f.x = Math.max(WALL, Math.min(STAGE_W - WALL, f.x));
}

/** Advance one tick. Returns true when the whole match is over. */
export function step(m) {
  m.tick++;
  if (m.freeze > 0) { m.freeze--; for (const f of m.f) f.prevInput = { ...f.input }; return false; }
  const [a, b] = m.f;

  if (m.phase === 'intro') {
    if (++m.phaseT === 1) m.events.push({ type: 'round', round: m.round });
    if (m.phaseT >= 60) { m.phase = 'fight'; m.events.push({ type: 'fight' }); }
    for (const f of m.f) f.prevInput = { ...f.input };
    return false;
  }
  if (m.phase === 'end') {
    m.phaseT++;
    for (const f of m.f) { if (f.state !== 'win' && f.state !== 'ko') f.state = f.state === 'down' ? 'down' : f.state; f.t++; physics(m, f); f.prevInput = { ...f.input }; }
    if (m.phaseT >= 90) {
      if (a.wins >= 2 || b.wins >= 2) { m.winner = a.wins === b.wins ? -1 : a.wins > b.wins ? 0 : 1; m.phase = 'over'; return true; }
      m.round++; resetRound(m);
    }
    return false;
  }
  if (m.phase === 'over') return true;

  if (m.clash) {
    // beam struggle: mash punch to push your beam forward
    const c = m.clash; c.t++;
    m.f.forEach((f, i) => { if (pressed(f, 'punch') || pressed(f, 'kick')) c.power[i]++; f.prevInput = { ...f.input }; });
    if (c.t % 10 === 0) m.events.push({ type: 'clash', power: [...c.power] });
    if (c.t >= 75) {
      const w = c.power[0] === c.power[1] ? (Math.random() < 0.5 ? 0 : 1) : c.power[0] > c.power[1] ? 0 : 1;
      m.clash = null;
      for (const f of m.f) startState(f, 'idle');
      m.events.push({ type: 'clash-end', winner: w });
      damage(m, m.f[w], m.f[1 - w], { dmg: 320, stun: 30, kb: 7, knockdown: true, wallBounce: true, stop: 14 }, 'super');
    }
  } else {
    stepFighter(m, a, b); stepFighter(m, b, a);
  }
  // keep fighters from overlapping (not while one is teleporting)
  const gap = b.x - a.x, minGap = 18;
  if (Math.abs(gap) < minGap && Math.abs(a.y - b.y) < 30 && a.state !== 'tele' && b.state !== 'tele') {
    const push = (minGap - Math.abs(gap)) / 2 * Math.sign(gap || 1);
    a.x = Math.max(WALL, Math.min(STAGE_W - WALL, a.x - push)); b.x = Math.max(WALL, Math.min(STAGE_W - WALL, b.x + push));
  }
  // projectiles
  for (const s of m.shots) {
    s.x += s.vx; s.life--;
    const target = m.f[1 - s.owner], owner = m.f[s.owner];
    if (Math.abs(target.x - s.x) < 12 && Math.abs(target.y + 26 - s.y) < 26 && target.state !== 'ko' && target.state !== 'down') {
      s.life = 0; damage(m, owner, target, { dmg: 100, stun: 18, kb: 4, stop: 5 }, 'blast');
    }
  }
  if (m.shots.length === 2 && Math.abs(m.shots[0].x - m.shots[1].x) < 10) { m.events.push({ type: 'cancel', x: m.shots[0].x, y: m.shots[0].y }); m.shots.forEach((s) => { s.life = 0; }); }
  m.shots = m.shots.filter((s) => s.life > 0 && s.x > -20 && s.x < STAGE_W + 20);
  for (const f of m.f) f.prevInput = { ...f.input };

  m.clock--;
  const ko = m.f.find((f) => f.state === 'ko');
  if (ko || m.clock <= 0) {
    const w = ko ? m.f[1 - ko.slot] : a.hp === b.hp ? null : a.hp > b.hp ? a : b;
    if (w) { w.wins++; startState(w, 'win'); } else { a.wins++; b.wins++; }
    if (!ko) m.events.push({ type: 'time' });
    m.events.push({ type: 'roundEnd', winner: w ? w.slot : -1, round: m.round });
    m.phase = 'end'; m.phaseT = 0; m.clash = null;
  }
  return false;
}

/** Compact snapshot sent to clients every tick. */
export function snapshot(m) {
  return {
    p: m.phase, r: m.round, c: Math.ceil(m.clock / TICK_HZ), tk: m.tick, fz: m.freeze,
    f: m.f.map((f) => ({ x: +f.x.toFixed(1), y: +f.y.toFixed(1), d: f.face, s: f.state, t: f.t, hp: Math.max(0, f.hp) / MAX_HP, en: Math.round(f.en), w: f.wins, cb: f.combo })),
    sh: m.shots.map((s) => ({ x: +s.x.toFixed(1), y: s.y, o: s.owner })),
    cl: m.clash ? { t: m.clash.t, p: m.clash.power } : null,
    e: m.events,
  };
}

/** CPU opponent: approaches, mixes normals and specials, blocks sometimes, and respects energy. */
export function cpuInput(m, slot, level = 1) {
  const f = m.f[slot], o = m.f[1 - slot], dist = Math.abs(o.x - f.x), inp = {}, r = Math.random();
  if (m.phase !== 'fight' || f.state === 'ko') return inp;
  if (m.clash) { if (r < 0.35 * level) inp.punch = true; return inp; }
  const toward = o.x > f.x ? 'right' : 'left';
  const oAttacking = ['punch', 'kick', 'air', 'rush', 'super', 'sweep', 'upper'].includes(o.state) || m.shots.some((s) => s.owner !== slot && Math.abs(s.x - f.x) < 60);
  if (oAttacking && r < 0.35 * level) { inp.block = true; return inp; }
  if (o.state === 'dizzy' && dist < 40 && f.en >= COST.kick) { inp.kick = true; return inp; } // punish the opening
  if (f.en >= COST.super && dist < 120 && r < 0.04) { inp.superBtn = true; return inp; }
  if (o.y > 10 && dist < 30 && f.en >= COST.upper && r < 0.3) { inp.block = true; inp.punch = true; return inp; }
  if (f.en >= COST.blast && dist > 70 && r < 0.03) { inp.special = true; return inp; }
  if (f.en < 6) { if (r < 0.5) inp[toward === 'right' ? 'left' : 'right'] = true; return inp; } // low energy: back off
  if (dist > 30) { inp[toward] = true; if (dist > 60 && f.en >= COST.rush && r < 0.02) inp.punch = true; if (r < 0.01) inp.up = true; }
  else if (r < 0.18 * level) { const k = Math.random(); if (k < 0.45) inp.punch = true; else if (k < 0.8) inp.kick = true; else { inp.block = true; inp.kick = true; } }
  return inp;
}
