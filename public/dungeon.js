// Dungeon mode: a top-down, room-by-room crawler where every puzzle is built from the lesson.
//  • Entrance  — an old scroll with the lesson's key points.
//  • Answer Blocks (multiple choice) — push the block with the right answer onto the switch.
//  • Rune Tablet (free response) — stand by the tablet and inscribe your answer.
//  • Torch Order (worked example) — light the torches in the order the solution steps happen.
//  • Boss room — the boss is beaten only by re-answering what you got wrong earlier.
const Dungeon = (() => {
  const T = 16, COLS = 13, ROWS = 9, W = T * COLS, H = T * ROWS;
  const DOOR_Y = 4, MAX_HEARTS = 5;
  const C = {
    floor: '#3b3552', floor2: '#352f4a', grout: '#2a2540', wall: '#5a4f7a', wallHi: '#7b6fa0', mortar: '#2a2540',
    dark: '#120f1c', K: '#1b1a2e', wood: '#8c5a33', woodD: '#5e3a20', gold: '#ffd23f', goldD: '#d99a1e',
    stone: '#a39c8e', stoneHi: '#c9c2b4', stoneD: '#6f6a60', rune: '#5fd3e8', fire: '#ff8a2a', fire2: '#ffdc6a',
    gem: '#2fa8ff', gemHi: '#bfe8ff', heart: '#e23b4a', heartE: '#4a4a5a', plate: '#6f6a60', plateOn: '#e8a23a', paper: '#f2e2b6',
  };
  const GLYPH = {
    1: ['.#.', '##.', '.#.', '.#.', '###'], 2: ['##.', '..#', '.#.', '#..', '###'], 3: ['##.', '..#', '.#.', '..#', '##.'], 4: ['#.#', '#.#', '###', '..#', '..#'],
    A: ['.#.', '#.#', '###', '#.#', '#.#'], B: ['##.', '#.#', '##.', '#.#', '##.'], C: ['.##', '#..', '#..', '#..', '.##'], D: ['##.', '#.#', '#.#', '#.#', '##.'],
  };

  let G = null; // the running game

  // ---------- building the dungeon from a lesson ----------
  function buildRooms(lesson) {
    const rooms = [{ type: 'entrance', title: 'Entrance' }];
    const steps = lesson.worked_example?.steps || [];
    const qRooms = lesson.questions.map((q, i) => ({ type: q.kind === 'mcq' && q.choices.length >= 2 ? 'blocks' : 'tablet', title: q.kind === 'mcq' ? 'Answer Blocks' : 'Rune Tablet', qIdx: i }));
    if (steps.length >= 3) qRooms.splice(Math.min(1, qRooms.length), 0, { type: 'torches', title: 'Torch Order' });
    rooms.push(...qRooms, { type: 'boss', title: 'Boss Lair' });
    rooms.forEach((r, i) => setupRoom(r, i, lesson));
    return rooms;
  }

  function setupRoom(r, i, lesson) {
    r.solved = r.type === 'entrance';
    r.objs = [];
    r.attempts = 0; r.firstTry = null;
    if (r.type === 'entrance') r.objs.push({ kind: 'scroll', x: 6, y: 3 });
    if (r.type === 'blocks') {
      const q = lesson.questions[r.qIdx];
      const spots = [[3, 2], [3, 6], [7, 2], [7, 6]];
      q.choices.slice(0, 4).forEach((_, c) => r.objs.push({ kind: 'block', x: spots[c][0], y: spots[c][1], label: String(c + 1), choice: c, home: spots[c] }));
      r.objs.push({ kind: 'plate', x: 10, y: DOOR_Y });
    }
    if (r.type === 'tablet') r.objs.push({ kind: 'tablet', x: 6, y: 2 });
    if (r.type === 'torches') {
      const steps = lesson.worked_example.steps.slice(0, 4);
      const order = steps.map((_, k) => k).sort(() => Math.random() - 0.5); // torch letter → step index
      const spots = [[3, 2], [9, 2], [3, 6], [9, 6]];
      r.steps = steps; r.need = 0;
      order.forEach((stepIdx, t) => r.objs.push({ kind: 'torch', x: spots[t][0], y: spots[t][1], label: 'ABCD'[t], step: stepIdx, lit: false }));
    }
    if (r.type === 'boss') r.objs.push({ kind: 'boss', x: 8, y: 3, hp: 3, dy: 1 });
    // one collectible gem per room, on a tile that never blocks a puzzle path
    if (r.type !== 'boss') { const gs = [[1, 1], [11, 7], [1, 7], [11, 1]]; const g = gs[i % gs.length]; r.objs.push({ kind: 'gem', x: g[0], y: g[1] }); }
  }

  // ---------- tile helpers ----------
  const isWall = (x, y) => x <= 0 || y <= 0 || x >= COLS - 1 || y >= ROWS - 1;
  const isDoor = (x, y) => y === DOOR_Y && (x === 0 || x === COLS - 1);
  const objAt = (room, x, y, kinds) => room.objs.find((o) => o.x === x && o.y === y && !o.gone && (!kinds || kinds.includes(o.kind)));
  const SOLID = ['block', 'tablet', 'torch', 'chest', 'scroll', 'boss'];
  function blocked(room, idx, x, y) {
    if (isDoor(x, y)) return !(x === 0 ? idx > 0 : room.solved) || (x === 0 && idx === 0);
    if (isWall(x, y)) return true;
    if (room.objs.some((o) => !o.gone && o.kind === 'boss' && x >= o.x && x <= o.x + 1 && y >= o.y && y <= o.y + 1)) return true;
    return !!objAt(room, x, y, SOLID);
  }

  // ---------- drawing ----------
  function px(x, a, y, w, h, col) { x.fillStyle = col; x.fillRect(a, y, w, h); }
  function glyph(x, ch, ox, oy, col) { (GLYPH[ch] || []).forEach((row, j) => [...row].forEach((c, i) => { if (c === '#') px(x, ox + i, oy + j, 1, 1, col); })); }

  function drawRoom(x, room, idx, ox = 0, t = 0) {
    for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
      const X = ox + i * T, Y = j * T;
      if (isDoor(i, j)) {
        const open = i === 0 ? idx > 0 : room.solved;
        px(x, X, Y, T, T, C.wall); px(x, X + 2, Y + 1, 12, 14, C.K);
        if (open) px(x, X + 3, Y + 2, 10, 13, C.dark);
        else { px(x, X + 3, Y + 2, 10, 13, C.wood); for (let k = 0; k < 3; k++) px(x, X + 4 + k * 3, Y + 2, 1, 13, C.woodD); px(x, X + 6, Y + 7, 4, 3, C.gold); px(x, X + 7, Y + 8, 2, 1, C.K); }
      } else if (isWall(i, j)) {
        px(x, X, Y, T, T, C.wall);
        for (let r = 0; r < 4; r++) { px(x, X, Y + r * 4 + 3, T, 1, C.mortar); px(x, X + ((r % 2) ? 4 : 11), Y + r * 4, 1, 3, C.mortar); }
        px(x, X, Y, T, 1, C.wallHi);
      } else {
        px(x, X, Y, T, T, (i + j) % 2 ? C.floor : C.floor2);
        px(x, X, Y + 15, T, 1, C.grout); px(x, X + 15, Y, 1, T, C.grout);
        if ((i * 7 + j * 13) % 11 === 0) px(x, X + 5, Y + 6, 2, 1, C.grout);
      }
    }
    // inner shadow under the top wall
    px(x, ox + T, T, W - 2 * T, 2, '#0004');
    for (const o of room.objs) if (!o.gone) drawObj(x, o, ox, t);
  }

  function drawObj(x, o, ox, t) {
    const X = ox + o.x * T, Y = o.y * T;
    if (o.kind === 'plate') { px(x, X + 2, Y + 3, 12, 10, C.K); px(x, X + 3, Y + 4, 10, 8, o.on ? C.plateOn : C.plate); px(x, X + 3, Y + 4, 10, 1, C.stoneHi); }
    if (o.kind === 'block') {
      px(x, X + 1, Y + 1, 14, 14, C.K); px(x, X + 2, Y + 2, 12, 12, C.stone); px(x, X + 2, Y + 2, 12, 2, C.stoneHi); px(x, X + 2, Y + 12, 12, 2, C.stoneD);
      px(x, X + 5, Y + 4, 6, 8, C.K); glyph(x, o.label, X + 6, Y + 5, C.gold);
    }
    if (o.kind === 'tablet') {
      px(x, X + 2, Y, 12, 16, C.K); px(x, X + 3, Y + 1, 10, 14, C.stone); px(x, X + 3, Y + 1, 10, 2, C.stoneHi);
      const glow = Math.sin(t / 300) > 0 ? C.rune : '#2f97b8';
      for (let k = 0; k < 4; k++) px(x, X + 5, Y + 4 + k * 3, 6 - (k % 2) * 2, 1, glow);
    }
    if (o.kind === 'torch') {
      px(x, X + 5, Y + 8, 6, 7, C.K); px(x, X + 6, Y + 9, 4, 5, C.woodD); px(x, X + 4, Y + 6, 8, 3, C.K); px(x, X + 5, Y + 7, 6, 1, C.stoneD);
      if (o.lit) { const f = Math.floor(t / 150) % 2; px(x, X + 5, Y + 2 + f, 6, 5 - f, C.fire); px(x, X + 7, Y + 1 + f, 2, 5, C.fire2); }
      px(x, X + 1, Y, 5, 7, C.K); glyph(x, o.label, X + 2, Y + 1, '#fff');
    }
    if (o.kind === 'scroll') { px(x, X + 1, Y + 4, 14, 9, C.K); px(x, X + 2, Y + 5, 12, 7, C.paper); for (let k = 0; k < 3; k++) px(x, X + 4, Y + 6 + k * 2, 8 - k * 2, 1, '#8c7a5a'); px(x, X + 1, Y + 3, 2, 11, C.wood); px(x, X + 13, Y + 3, 2, 11, C.wood); }
    if (o.kind === 'chest') {
      px(x, X + 1, Y + 4, 14, 11, C.K); px(x, X + 2, Y + 5, 12, 9, C.wood); px(x, X + 2, Y + 8, 12, 1, C.woodD);
      if (o.open) px(x, X + 3, Y + 5, 10, 3, C.dark); else { px(x, X + 7, Y + 7, 2, 3, C.gold); }
      px(x, X + 2, Y + 5, 1, 9, C.goldD); px(x, X + 13, Y + 5, 1, 9, C.goldD);
    }
    if (o.kind === 'gem') {
      const b = Math.floor(t / 250) % 2;
      px(x, X + 6, Y + 3 + b, 4, 1, C.K); px(x, X + 5, Y + 4 + b, 6, 1, C.K); px(x, X + 4, Y + 5 + b, 8, 4, C.K); px(x, X + 6, Y + 9 + b, 4, 2, C.K); px(x, X + 7, Y + 11 + b, 2, 1, C.K);
      px(x, X + 6, Y + 4 + b, 4, 1, C.gemHi); px(x, X + 5, Y + 5 + b, 6, 4, C.gem); px(x, X + 6, Y + 9 + b, 4, 1, C.gem); px(x, X + 6, Y + 5 + b, 2, 2, C.gemHi);
    }
    if (o.kind === 'boss') {
      const img = Pixel.imageFor(G.bossKind);
      if (!(o.flash > t)) x.drawImage(img, X + 4, Y + 4);
      else if (Math.floor(t / 60) % 2) x.drawImage(img, X + 4, Y + 4);
      for (let k = 0; k < 3; k++) px(x, X + 8 + k * 6, Y, 5, 3, k < o.hp ? C.heart : C.heartE);
    }
  }

  function drawPlayer(x, ox) {
    const p = G.p, img = Pixel.heroImage(G.heroKey);
    const s = Math.min(1, 20 / img.height), w = Math.round(img.width * s), h = Math.round(img.height * s);
    const X = ox + p.dx - (w - T) / 2, Y = p.dy + T - h;
    const blink = G.hurtUntil > performance.now() && Math.floor(performance.now() / 80) % 2;
    if (blink) return;
    x.save();
    if (p.face === 'L') { x.translate(X + w, Y); x.scale(-1, 1); x.drawImage(img, 0, 0, w, h); } else x.drawImage(img, X, Y, w, h);
    x.restore();
  }

  function drawHud(x) {
    for (let k = 0; k < MAX_HEARTS; k++) {
      const X = 4 + k * 10, Y = 4, col = k < G.hearts ? C.heart : C.heartE;
      px(x, X + 1, Y, 3, 2, col); px(x, X + 5, Y, 3, 2, col); px(x, X, Y + 1, 9, 3, col); px(x, X + 1, Y + 4, 7, 1, col); px(x, X + 2, Y + 5, 5, 1, col); px(x, X + 3, Y + 6, 3, 1, col); px(x, X + 4, Y + 7, 1, 1, col);
    }
    // gem counter + room counter
    px(x, W - 40, 4, 5, 6, C.gem); px(x, W - 39, 4, 3, 2, C.gemHi);
    x.fillStyle = '#fff'; x.font = '8px PixelFont, monospace'; x.textBaseline = 'top';
    x.fillText(String(G.gems), W - 32, 4);
    x.fillText(`${G.room + 1}/${G.rooms.length}`, W / 2 - 10, 4);
  }

  function render(t) {
    const x = G.ctx;
    x.clearRect(0, 0, W, H);
    if (G.slide) {
      const k = Math.min(1, (t - G.slide.t0) / 320), dir = G.slide.dir;
      const off = Math.round(k * W) * dir;
      drawRoom(x, G.rooms[G.slide.from], G.slide.from, -off, t);
      drawRoom(x, G.rooms[G.room], G.room, W * dir - off, t);
      if (k >= 1) G.slide = null;
    } else {
      drawRoom(x, G.rooms[G.room], G.room, 0, t);
      drawPlayer(x, 0);
    }
    drawHud(x);
  }

  // ---------- movement & interaction ----------
  const DIRS = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
  function tryMove(dir) {
    if (G.slide || G.moving || G.done) return;
    const p = G.p, room = G.rooms[G.room], [dx, dy] = DIRS[dir];
    if (dir === 'L' || dir === 'R') p.face = dir;
    p.facing = dir;
    const nx = p.x + dx, ny = p.y + dy;
    // leave the room through a door
    if (isDoor(nx, ny) && !blocked(room, G.room, nx, ny)) return changeRoom(nx === 0 ? -1 : 1);
    const block = objAt(room, nx, ny, ['block']);
    if (block) {
      const bx = nx + dx, by = ny + dy;
      if (isWall(bx, by) || isDoor(bx, by) || objAt(room, bx, by, [...SOLID, 'gem'])) { bump(room, nx, ny); return; }
      block.x = bx; block.y = by; Sound.click();
      const plate = objAt(room, bx, by, ['plate']);
      if (plate) setTimeout(() => answerBlock(room, block, plate), 160);
    } else if (blocked(room, G.room, nx, ny)) { bump(room, nx, ny); return; }
    G.moving = true;
    const from = [p.x * T, p.y * T], to = [nx * T, ny * T], t0 = performance.now();
    p.x = nx; p.y = ny;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 130);
      p.dx = from[0] + (to[0] - from[0]) * k; p.dy = from[1] + (to[1] - from[1]) * k;
      if (k < 1) requestAnimationFrame(step); else { G.moving = false; onEnter(room, nx, ny); }
    };
    requestAnimationFrame(step);
  }

  // Walking into something interactive uses it (works without an action button).
  function bump(room, x, y) {
    const o = objAt(room, x, y) || room.objs.find((b) => b.kind === 'boss' && !b.gone && x >= b.x && x <= b.x + 1 && y >= b.y && y <= b.y + 1);
    if (o) interact(room, o);
  }
  function action() {
    const [dx, dy] = DIRS[G.p.facing || 'R'];
    bump(G.rooms[G.room], G.p.x + dx, G.p.y + dy);
  }

  function onEnter(room, x, y) {
    const gem = objAt(room, x, y, ['gem']);
    if (gem) { gem.gone = true; G.gems++; Sound.xp(); }
  }

  function changeRoom(dir) {
    const from = G.room;
    G.room += dir;
    G.p.x = dir > 0 ? 1 : COLS - 2; G.p.y = DOOR_Y; G.p.dx = G.p.x * T; G.p.dy = G.p.y * T; G.p.face = dir > 0 ? 'R' : 'L';
    G.slide = { from, dir, t0: performance.now() };
    Sound.whoosh();
    showRoomPanel();
  }

  function interact(room, o) {
    if (o.kind === 'scroll') { Sound.select(); panelInfo('📜 Old scroll: remember these', `<ul>${G.lesson.key_points.map((k) => `<li>${Render.inline(k)}</li>`).join('')}</ul><p class="muted small">Push blocks, read tablets, light torches. Every puzzle in here is built from this lesson.</p>`); }
    if (o.kind === 'tablet') { Sound.select(); const inp = G.panel.querySelector('#dgAnswer'); inp?.focus(); flashMsg('✍️ The tablet glows. Type your answer below.'); }
    if (o.kind === 'torch') lightTorch(room, o);
    if (o.kind === 'chest' && !o.open) openChest(o);
    if (o.kind === 'boss') { if (!G.bossQ) askBoss(); else G.panel.querySelector('#dgAnswer, .dg-choice')?.focus(); }
  }

  // ---------- puzzles ----------
  async function grade(qIdx, { choice = null, answer = null }, room) {
    room.attempts++;
    const r = await G.api('/answer', { body: { unitId: G.unitId, lessonIdx: G.lessonIdx, qIdx, choice, answer, attempt: room.attempts, combo: 0 } });
    if (room.firstTry === null) room.firstTry = r.correct;
    G.updateUser(r.user);
    return r;
  }

  async function answerBlock(room, block, plate) {
    if (room.solved || room.busy) return;
    room.busy = true; plate.on = true;
    try {
      const r = await grade(room.qIdx, { choice: block.choice }, room);
      if (r.correct) { block.gone = true; solve(room, `✅ Block ${block.label} was right! It sinks into the switch and the door opens.`, r); } // sink it so it doesn't block the door
      else {
        hurt(); block.gone = true; plate.on = false; // the wrong block crumbles
        explain(G.lesson.questions[room.qIdx], r, block.choice);
        if (!room.objs.some((o) => o.kind === 'block' && !o.gone)) resetRoom(room, true);
      }
    } catch (e) { G.toast(e.message, 'bad'); block.x = block.home[0]; block.y = block.home[1]; plate.on = false; }
    room.busy = false;
  }

  async function submitTablet() {
    const room = G.rooms[G.room], inp = G.panel.querySelector('#dgAnswer');
    if (room.solved || room.busy || !inp.value.trim()) return;
    const near = Math.abs(G.p.x - 6) + Math.abs(G.p.y - 2) <= 1;
    if (!near) { flashMsg('🚶 Stand next to the rune tablet to inscribe your answer.'); Sound.wrong(); return; }
    room.busy = true; inp.disabled = true;
    try {
      const r = await grade(room.qIdx, { answer: inp.value }, room);
      if (r.correct) solve(room, '✅ The runes blaze with light. The door opens!', r);
      else { hurt(); explain(G.lesson.questions[room.qIdx], r, null); inp.disabled = false; inp.select(); }
    } catch (e) { G.toast(e.message, 'bad'); inp.disabled = false; }
    room.busy = false;
  }

  function lightTorch(room, o) {
    if (room.solved || o.lit) return;
    if (o.step === room.need) {
      o.lit = true; room.need++; Sound.select();
      flashMsg(`🔥 Torch ${o.label} lit: step ${room.need} of ${room.steps.length}.`);
      if (room.need === room.steps.length) solve(room, '✅ All torches burn in the right order. The door opens!');
    } else {
      room.objs.forEach((t) => { if (t.kind === 'torch') t.lit = false; }); room.need = 0; Sound.whoosh();
      flashMsg(`💨 The flames die out. That step can't come yet: think about what you'd do first.`);
    }
  }

  function solve(room, msg, r) {
    room.solved = true; Sound.complete();
    flashMsg(msg + (r?.gems ? ` +${r.gems} 💎` : ''));
    G.panel.querySelector('#dgFb').innerHTML = '';
  }

  function hurt() {
    G.hearts--; Sound.hurt(); G.hurtUntil = performance.now() + 700;
    G.canvas.classList.remove('quake'); void G.canvas.offsetWidth; G.canvas.classList.add('quake');
    if (G.hearts <= 0) {
      G.hearts = 3; G.faints++;
      setTimeout(() => G.toast('💫 You fainted! Hearts restored. Read the explanation and keep going: progress is kept.'), 400);
    }
  }

  function resetRoom(room, quiet) {
    if (room.solved) return;
    room.objs.forEach((o) => { if (o.kind === 'block') { o.x = o.home[0]; o.y = o.home[1]; if (quiet) o.gone = false; } if (o.kind === 'plate') o.on = false; });
    G.p.x = 1; G.p.y = DOOR_Y; G.p.dx = T; G.p.dy = DOOR_Y * T;
    if (!quiet) { Sound.whoosh(); flashMsg('↻ Room reset.'); }
  }

  // ---------- boss ----------
  function askBoss() {
    const boss = G.rooms[G.room].objs.find((o) => o.kind === 'boss');
    if (!boss || boss.gone) return;
    G.bossQ = G.bossQueue.shift() ?? Math.floor(Math.random() * G.lesson.questions.length);
    const q = G.lesson.questions[G.bossQ];
    G.panel.querySelector('#dgBody').innerHTML = `
      <div class="dg-q prose">${Render.md(q.prompt)}</div>
      ${q.kind === 'mcq'
        ? `<div class="choices">${q.choices.map((c, i) => `<button class="choice dg-choice" data-i="${i}"><span class="key">${i + 1}</span><span>${Render.inline(c)}</span></button>`).join('')}</div>`
        : '<div class="row"><input class="grow" id="dgAnswer" autocomplete="off" placeholder="Your answer"><button class="btn btn-primary" id="dgSubmit">Strike ⚔️</button></div>'}`;
    const strike = async (payload) => {
      const room = { attempts: 0, firstTry: null };
      try {
        const r = await G.api('/answer', { body: { unitId: G.unitId, lessonIdx: G.lessonIdx, qIdx: G.bossQ, ...payload, attempt: 1, combo: 0 } });
        G.updateUser(r.user);
        if (r.correct) {
          boss.hp--; boss.flash = performance.now() + 500; Sound.crit();
          if (boss.hp <= 0) { boss.gone = true; Sound.victory(); G.rooms[G.room].objs.push({ kind: 'chest', x: 9, y: 4 }); G.panel.querySelector('#dgBody').innerHTML = ''; flashMsg(`🏆 ${G.boss.name} is defeated! Open the treasure chest.`); }
          else { flashMsg(`💥 A direct hit! ${boss.hp} more to go. Walk into the boss again.`); G.panel.querySelector('#dgBody').innerHTML = ''; }
        } else {
          hurt(); explain(q, r, payload.choice); G.bossQueue.push(G.bossQ);
          G.panel.querySelector('#dgBody').innerHTML = '';
          flashMsg(`🛡️ ${G.boss.name} blocks it! Study its weakness below, then walk into it to try again.`);
        }
        G.bossQ = null;
      } catch (e) { G.toast(e.message, 'bad'); }
    };
    G.panel.querySelectorAll('.dg-choice').forEach((b) => b.onclick = () => strike({ choice: Number(b.dataset.i) }));
    const sub = G.panel.querySelector('#dgSubmit');
    if (sub) { sub.onclick = () => strike({ answer: G.panel.querySelector('#dgAnswer').value }); G.panel.querySelector('#dgAnswer').focus(); }
  }

  async function openChest(o) {
    o.open = true; Sound.levelUp(); G.gems += 3; G.done = true;
    const qRooms = G.rooms.filter((r) => r.qIdx != null);
    const acc = qRooms.length ? qRooms.filter((r) => r.firstTry).length / qRooms.length : 1;
    try {
      const res = await G.api('/lesson-complete', { body: { unitId: G.unitId, lessonIdx: G.lessonIdx, accuracy: acc, foundGems: G.gems } });
      G.updateUser(res.user);
      G.onComplete({ acc, stars: res.stars, gems: res.gems, faints: G.faints, bonus: res.bonus });
    } catch (e) { G.toast(e.message, 'bad'); }
  }

  // ---------- side panel ----------
  function explain(q, r, chosen) {
    const g = r.grade || {
      feedback: [chosen != null ? q.choice_feedback?.[chosen] : '', q.common_mistake && `**Common trap:** ${q.common_mistake}`].filter(Boolean).join('\n\n'),
      misconception: '', fix_steps: [], visual: q.visual,
    };
    const fb = G.panel.querySelector('#dgFb');
    fb.innerHTML = `<div class="fb bad pop-in"><div class="fb-head">🔍 Weakness revealed <small class="muted">(−1 ❤️)</small></div>
      ${g.misconception ? `<div class="miscon">Likely mix-up: <b>${Render.inline(g.misconception)}</b></div>` : ''}
      <div class="prose">${Render.md(g.feedback || 'Not quite. Check the hint and try again.')}</div>
      ${g.fix_steps?.length ? `<div class="fix"><b>How to fix it</b><ol>${g.fix_steps.map((s) => `<li>${Render.inline(s)}</li>`).join('')}</ol></div>` : ''}
      ${q.hint ? `<div class="hint">💡 ${Render.inline(q.hint)}</div>` : ''}<div id="dgVis"></div></div>`;
    Visuals.render(fb.querySelector('#dgVis'), g.visual && g.visual.type !== 'none' ? g.visual : q.visual);
  }

  function flashMsg(text) { const m = G.panel.querySelector('#dgMsg'); m.textContent = text; m.classList.remove('pop-in'); void m.offsetWidth; m.classList.add('pop-in'); }
  function panelInfo(title, html) { G.panel.querySelector('#dgBody').innerHTML = `<h3>${title}</h3>${html}`; }

  function showRoomPanel() {
    const room = G.rooms[G.room], q = room.qIdx != null ? G.lesson.questions[room.qIdx] : null;
    G.panel.querySelector('#dgTitle').textContent = `Room ${G.room + 1}/${G.rooms.length} · ${room.title}${room.solved && room.type !== 'entrance' ? ' ✓' : ''}`;
    G.panel.querySelector('#dgFb').innerHTML = '';
    const body = G.panel.querySelector('#dgBody');
    if (room.type === 'entrance') { panelInfo('🗝️ ' + Render.esc(G.lesson.title), `<p>Walk into the <b>scroll</b> to review the key points, then head through the door on the right.</p><p class="muted small">Move: arrow keys / WASD or the pad · Use: walk into things, or Space · R: reset a room</p>`); flashMsg(''); return; }
    if (room.type === 'blocks') {
      body.innerHTML = `<div class="dg-q prose">${Render.md(q.prompt)}</div>
        <div class="dg-blocks">${q.choices.slice(0, 4).map((c, i) => `<div><span class="dg-num">${i + 1}</span>${Render.inline(c)}</div>`).join('')}</div>`;
      flashMsg(room.solved ? '✅ Solved.' : '🧱 Push the block with the correct answer onto the switch by the door. Stuck? Press R to reset.');
    }
    if (room.type === 'tablet') {
      body.innerHTML = `<div class="dg-q prose">${Render.md(q.prompt)}</div>
        <div class="row"><input class="grow" id="dgAnswer" autocomplete="off" placeholder="Stand by the tablet and type your answer" ${room.solved ? 'disabled' : ''}><button class="btn btn-primary" id="dgSubmit" ${room.solved ? 'disabled' : ''}>Inscribe</button></div>`;
      body.querySelector('#dgSubmit').onclick = submitTablet;
      body.querySelector('#dgAnswer').onkeydown = (e) => { if (e.key === 'Enter') submitTablet(); };
      flashMsg(room.solved ? '✅ Solved.' : '🪨 Walk up to the glowing rune tablet, then type your answer.');
    }
    if (room.type === 'torches') {
      const torches = room.objs.filter((o) => o.kind === 'torch');
      body.innerHTML = `<div class="dg-q prose"><b>Light the torches in the order you'd solve this:</b> ${Render.inline(G.lesson.worked_example.problem)}</div>
        <div class="dg-blocks">${torches.map((t) => `<div><span class="dg-num torch">${t.label}</span>${Render.inline(room.steps[t.step])}</div>`).join('')}</div>`;
      flashMsg(room.solved ? '✅ Solved.' : '🔥 Walk into each torch in the right order: first step first.');
    }
    if (room.type === 'boss') {
      panelInfo(`👹 ${Render.esc(G.boss.name)}`, `<p>"${Render.esc(G.boss.taunt)}"</p><p>This boss can only be hurt by answers. Walk into it to strike. ${G.bossQueue.length ? '<b>It tests the questions you missed.</b>' : ''}</p>`);
      flashMsg('⚔️ Walk into the boss to attack.');
    }
  }

  // ---------- start / stop ----------
  function start(opts) {
    stop();
    const { ctx, container } = opts;
    const lesson = ctx.lesson;
    G = {
      ...opts, lesson, unitId: ctx.unitId, lessonIdx: ctx.idx, rooms: buildRooms(lesson), room: 0,
      p: { x: 1, y: DOOR_Y, dx: T, dy: DOOR_Y * T, face: 'R', facing: 'R' }, hearts: MAX_HEARTS, gems: 0, faints: 0,
      heroKey: Battle.getHero() || 'knight', boss: opts.boss, bossKind: Pixel.bossSprite(opts.boss), bossQueue: [], bossQ: null,
    };
    container.innerHTML = `
      <div class="dungeon">
        <canvas class="dg-canvas" width="${W}" height="${H}"></canvas>
        <div class="dg-pad">
          <div class="dpad"><button data-d="U">▲</button><button data-d="L">◀</button><button data-d="R">▶</button><button data-d="D">▼</button></div>
          <div class="dg-btns"><button class="dg-a" data-act="a">A</button><button class="dg-r" data-act="r">↻</button></div>
        </div>
        <div class="dg-panel"><div class="dg-title" id="dgTitle"></div><div class="dg-msg" id="dgMsg"></div><div id="dgBody"></div><div id="dgFb"></div></div>
      </div>`;
    G.canvas = container.querySelector('canvas'); G.ctx = G.canvas.getContext('2d'); G.ctx.imageSmoothingEnabled = false;
    G.panel = container.querySelector('.dg-panel');
    // Missed questions feed the boss (spaced repetition): track first-try misses.
    G.trackMiss = (room) => { if (room.qIdx != null && room.firstTry === false && !G.bossQueue.includes(room.qIdx)) G.bossQueue.push(room.qIdx); };
    showRoomPanel();

    // input: held direction repeats like a real game
    let held = null, lastStep = 0;
    G.keydown = (e) => {
      if (e.target.closest('input, textarea, select')) return;
      const k = { ArrowUp: 'U', w: 'U', W: 'U', ArrowDown: 'D', s: 'D', S: 'D', ArrowLeft: 'L', a: 'L', A: 'L', ArrowRight: 'R', d: 'R', D: 'R' }[e.key];
      if (k) { e.preventDefault(); if (held !== k) { held = k; lastStep = 0; } }
      if (e.key === ' ' || e.key === 'e' || e.key === 'Enter') { e.preventDefault(); action(); }
      if (e.key === 'r' || e.key === 'R') resetRoom(G.rooms[G.room]);
    };
    G.keyup = (e) => { const k = { ArrowUp: 'U', w: 'U', W: 'U', ArrowDown: 'D', s: 'D', S: 'D', ArrowLeft: 'L', a: 'L', A: 'L', ArrowRight: 'R', d: 'R', D: 'R' }[e.key]; if (k === held) held = null; };
    document.addEventListener('keydown', G.keydown); document.addEventListener('keyup', G.keyup);
    container.querySelectorAll('[data-d]').forEach((b) => {
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); held = b.dataset.d; lastStep = 0; });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => b.addEventListener(ev, () => { if (held === b.dataset.d) held = null; }));
    });
    container.querySelector('[data-act="a"]').onclick = action;
    container.querySelector('[data-act="r"]').onclick = () => resetRoom(G.rooms[G.room]);

    const loop = (t) => {
      if (!G || !G.canvas.isConnected) return stop();
      G.raf = requestAnimationFrame(loop);
      if (held && t - lastStep > 150) { lastStep = t; tryMove(held); }
      // boss patrols up and down
      const boss = G.rooms[G.room].objs.find((o) => o.kind === 'boss' && !o.gone);
      if (boss && !G.slide && t - (G.bossT || 0) > 700) {
        G.bossT = t; const ny = boss.y + boss.dy;
        const hitsPlayer = G.p.x >= boss.x && G.p.x <= boss.x + 1 && (G.p.y === ny || G.p.y === ny + 1);
        if (ny < 1 || ny + 1 > ROWS - 2 || hitsPlayer) boss.dy *= -1; else boss.y = ny;
      }
      // record misses for the boss whenever a room's first try is known
      G.rooms.forEach(G.trackMiss);
      render(t);
    };
    G.raf = requestAnimationFrame(loop);
  }

  function stop() {
    if (!G) return;
    cancelAnimationFrame(G.raf);
    document.removeEventListener('keydown', G.keydown); document.removeEventListener('keyup', G.keyup);
    G = null;
  }

  // Read-only peek for automated tests.
  const _debug = () => G && { room: G.room, p: { x: G.p.x, y: G.p.y }, hearts: G.hearts, gems: G.gems, bossQ: G.bossQ, bossQueue: [...G.bossQueue], objs: G.rooms[G.room].objs.filter((o) => !o.gone).map((o) => ({ ...o })), solved: G.rooms[G.room].solved, type: G.rooms[G.room].type, free: (x, y) => !blocked(G.rooms[G.room], G.room, x, y) };
  return { start, stop, _debug };
})();
