// Title screen, multiplayer lobby/rooms/matches, and the Fighter Locker (skins + Skin Studio).
// Uses helpers exposed by app.js on window.App.
const MP = (() => {
  const A = () => window.App;
  const esc = (s) => Render.esc(s);
  const $ = (s, r = document) => r.querySelector(s);
  let ws = null, connected = false, me = null, view = null, room = null, match = null, renderer = null, question = null, retry = 0;
  const handlers = new Set();

  // ---------- connection ----------
  function connect() {
    if (ws && ws.readyState <= 1) return;
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => { connected = true; retry = 0; };
    ws.onclose = () => {
      connected = false; room = null; match = null;
      if (A()?.me()) setTimeout(connect, Math.min(10000, 1000 * 2 ** retry++)); // reconnect with backoff
      if (view === 'room' || view === 'match') { A().toast('Connection lost. Reconnecting…', 'bad'); renderLobby(); }
    };
    ws.onmessage = (e) => { const m = JSON.parse(e.data); onMessage(m); handlers.forEach((h) => h(m)); };
  }
  const send = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
  const disconnect = () => { if (ws) { ws.onclose = null; ws.close(); ws = null; } };

  function onMessage(m) {
    if (m.t === 'hello') me = m.you;
    if (m.t === 'kicked') { A().refreshMe(); } // the next request shows the suspension screen
    if (m.t === 'invite') {
      Sound.encounter();
      const box = A().modal(`<h2>⚔️ Battle invite</h2><p><b>${esc(m.from)}</b> invited you to study <b>${esc(m.title)}</b> and fight.</p><div class="row"><button class="btn btn-ghost" data-close>Not now</button><button class="btn btn-primary" id="joinInv">Join room ${esc(m.code)}</button></div>`);
      $('#joinInv', box).onclick = () => { box.remove(); location.hash = '#/mp'; setTimeout(() => send({ t: 'join', code: m.code }), 300); };
    }
    if (m.t === 'error') { Sound.wrong(); A().toast(m.msg, 'bad'); }
    if (m.t === 'info') A().toast(m.msg);
    if (m.t === 'room') { room = m; if (view === 'lobby' || view === 'room') renderRoom(); else if (view === 'match' && !match) renderRoom(); }
    if (m.t === 'left') { room = null; if (location.hash.startsWith('#/mp')) renderLobby(); }
    if (m.t === 'challenged') {
      Sound.fight();
      const box = A().modal(`<h2>🥊 Challenge!</h2><p><b>${esc(m.name)}</b> wants to fight you. Answering study questions charges your Ki.</p><div class="row"><button class="btn btn-ghost" id="dec">Decline</button><button class="btn btn-primary" id="acc">FIGHT!</button></div>`);
      $('#acc', box).onclick = () => { box.remove(); send({ t: 'accept', from: m.from }); };
      $('#dec', box).onclick = () => { box.remove(); send({ t: 'decline' }); };
    }
    if (m.t === 'start') { match = { ...m, lastQ: null }; if (location.hash.startsWith('#/mp')) renderMatch(); else location.hash = '#/mp'; }
    if (m.t === 'state' && renderer) renderer.update(m.s);
    if (m.t === 'question') { question = m; drawQuestion(); }
    if (m.t === 'answerResult') showAnswerResult(m);
    if (m.t === 'end') showEnd(m);
    if (m.t === 'presence' && view === 'lobby') loadFriends();
  }

  // ---------- title screen ----------
  function renderTitle(app) {
    view = 'title';
    const items = [['▶ SINGLE PLAYER', '#/study', 'Study your classes: lessons, battles, dungeons'], ['⚔ MULTIPLAYER', '#/mp', '1v1 your friends while you study'], ['🥋 FIGHTER LOCKER', '#/locker', 'Skins, Skin Studio, marketplace'], ['🛡 ARMORY', '#/armory', 'Hero skins and your characters'], ['⚙ SETTINGS', '#/settings', 'AI setup']];
    app.innerHTML = `
      <div class="title-screen">
        <canvas class="title-bg" id="titleBg"></canvas>
        <div class="title-inner">
          <div class="title-logo"><span>PROJECT</span><span>STUDY</span></div>
          <div class="title-by">by: Arjun Chodapaneedi</div>
          <nav class="title-menu">${items.map(([l, h, d], i) => `<a href="${h}" class="tm-item ${i === 0 ? 'sel' : ''}" data-i="${i}"><b>${l}</b><small>${d}</small></a>`).join('')}</nav>
          <div class="press-start">PRESS ENTER</div>
        </div>
      </div>`;
    // animated background: two fighters sparring on the stage
    const c = $('#titleBg'), x = c.getContext('2d'); c.width = Fighter.SW; c.height = Fighter.SH; x.imageSmoothingEnabled = false;
    const skins = [{ data: { hair: 'spiky', outfit: 'gi', colors: { hair: '#d8e0ff', skin: '#e8b48a', top: '#7b4fd6', pants: '#3a2d6e', belt: '#ffd23f', band: '', aura: '#c86fc9', eyes: '#2fa8ff' } } }, { data: { hair: 'mohawk', outfit: 'jacket', colors: { hair: '#ff8a2a', skin: '#a8714a', top: '#262a40', pants: '#3b6fd8', belt: '#ffd23f', band: '', aura: '#ffe14d', eyes: '#1b1a2e' } } }];
    const script = [['idle', 'idle', 40], ['punch', 'block', 10], ['idle', 'idle', 20], ['kick', 'hit', 15], ['idle', 'idle', 25], ['block', 'punch', 10], ['idle', 'idle', 20], ['blast', 'idle', 18], ['idle', 'hit', 18]];
    let si = 0, t = 0, g = 0;
    const loop = () => {
      if (!c.isConnected) return; requestAnimationFrame(loop); g++;
      if (++t >= script[si][2]) { t = 0; si = (si + 1) % script.length; }
      Fighter.drawStage(x, g, 0);
      Fighter.drawFighter(x, { x: 96, y: 0, face: 1, state: script[si][0], t }, skins[0], g);
      Fighter.drawFighter(x, { x: 160, y: 0, face: -1, state: script[si][1], t }, skins[1], g);
      x.fillStyle = '#0006'; x.fillRect(0, 0, Fighter.SW, Fighter.SH);
    };
    loop();
    let sel = 0; const els = [...app.querySelectorAll('.tm-item')];
    const focus = (i) => { sel = (i + els.length) % els.length; els.forEach((e, k) => e.classList.toggle('sel', k === sel)); Sound.select(); };
    els.forEach((e, i) => e.addEventListener('mouseenter', () => { if (sel !== i) focus(i); }));
    const key = (e) => {
      if (!document.body.contains(c)) return document.removeEventListener('keydown', key);
      if (e.key === 'ArrowDown' || e.key === 's') { e.preventDefault(); focus(sel + 1); }
      if (e.key === 'ArrowUp' || e.key === 'w') { e.preventDefault(); focus(sel - 1); }
      if (e.key === 'Enter') { Sound.encounter(); location.hash = els[sel].getAttribute('href'); }
    };
    document.addEventListener('keydown', key);
  }

  // ---------- lobby ----------
  async function renderLobby() {
    view = 'lobby'; connect();
    const app = $('#app'); const user = A().me();
    if (match) return renderMatch();
    if (room) return renderRoom();
    const [{ units }, fs] = await Promise.all([A().api('/my-units'), A().api('/fskins')]);
    const eq = [...fs.presets, ...fs.market].find((k) => k.id === fs.equipped) || fs.presets[0];
    app.innerHTML = `
      <div class="page mp">
        <a href="#/" class="back">← Title</a>
        ${Kids.banner(user)}
        <div class="mp-head">
          <div><h1>⚔️ Multiplayer</h1><p class="muted">Fight 1v1 while you study. Correct answers charge your Ki for energy blasts and supers. Wins earn 🪙 10.</p></div>
          <a class="mp-me" href="#/locker"><canvas id="meFighter"></canvas><div><b>${esc(eq.name)}</b><small>🪙 ${fs.tokens} · ${user.fights_won || 0} wins</small><small class="link">Fighter Locker →</small></div></a>
        </div>
        <div class="mp-grid">
          <div class="card">
            <h2>🏠 Create a room</h2>
            <label>Study topic for this room<select id="unitSel">${units.length ? units.map((u) => `<option value="${u.id}">${esc(u.emoji)} ${esc(u.course)} · ${esc(u.title)}</option>`).join('') : ''}<option value="">Demo: Geometric Sequences</option></select></label>
            <button class="btn btn-primary btn-lg" id="createRoom">Create room</button>
            <p class="muted small">You'll get a 6-letter code to share. Up to 8 people per room: two fight, everyone studies.</p>
          </div>
          <div class="card">
            <h2>🔑 Join with a code</h2>
            <div class="row"><input class="grow code-input" id="codeIn" maxlength="6" placeholder="ABC123" autocomplete="off"><button class="btn btn-primary" id="joinRoom">Join</button></div>
            <h2 style="margin-top:18px">🤖 Practice</h2>
            <button class="btn btn-ghost" id="cpuFight">Fight the CPU (🪙 2 per win)</button>
          </div>
          <div class="card friends-card"><h2>👥 Friends</h2><div id="friendsBox">Loading…</div></div>
        </div>
        <details class="card controls-help"><summary><b>🎮 Controls</b></summary>${controlsHelp()}</details>
      </div>`;
    Fighter.preview($('#meFighter'), eq.data, { w: 48, h: 56 });
    Kids.wireBanner();
    const kidLock = (feature, msg) => user.age_group === 'child' && !user.can?.[feature] ? msg : null;
    const mpLock = kidLock('multiplayer', '🔒 Playing with other people needs a parent\'s OK. You can still fight the CPU!');
    if (mpLock) { $('#createRoom').disabled = true; $('#joinRoom').disabled = true; $('#codeIn').disabled = true; $('#createRoom').insertAdjacentHTML('afterend', `<p class="muted small">${mpLock}</p>`); }
    $('#createRoom').onclick = () => { Sound.click(); send({ t: 'create', unitId: $('#unitSel').value || null }); };
    $('#joinRoom').onclick = () => { const c = $('#codeIn').value.trim(); if (c.length < 6) return A().toast('Codes are 6 letters.', 'bad'); Sound.click(); send({ t: 'join', code: c }); };
    $('#codeIn').onkeydown = (e) => { if (e.key === 'Enter') $('#joinRoom').click(); };
    $('#cpuFight').onclick = () => { Sound.click(); send({ t: 'create', unitId: $('#unitSel').value || null, cpu: true }); };
    loadFriends();
  }

  const controlsHelp = () => `<div class="keys"><span><kbd>A</kbd><kbd>D</kbd> move</span><span><kbd>W</kbd> jump</span><span><kbd>S</kbd> block</span><span><kbd>1</kbd>–<kbd>4</kbd> answer</span></div>
    <table class="moves"><tr><th>Move</th><th>Keys</th><th>Energy</th></tr>
    <tr><td>Punch → punch → kick combo</td><td><kbd>J</kbd> <kbd>J</kbd> <kbd>K</kbd></td><td>4 / 4 / 6</td></tr>
    <tr><td>Kick</td><td><kbd>K</kbd></td><td>6</td></tr>
    <tr><td>Rush punch (dash in)</td><td>toward + <kbd>J</kbd></td><td>12</td></tr>
    <tr><td>Uppercut (launches, then juggle!)</td><td><kbd>S</kbd> + <kbd>J</kbd></td><td>10</td></tr>
    <tr><td>Sweep (knockdown)</td><td><kbd>S</kbd> + <kbd>K</kbd></td><td>8</td></tr>
    <tr><td>Energy blast</td><td><kbd>L</kbd></td><td>20</td></tr>
    <tr><td>Teleport behind them</td><td><kbd>S</kbd> + <kbd>L</kbd></td><td>15</td></tr>
    <tr><td>SUPER beam (mash <kbd>J</kbd> if beams clash!)</td><td><kbd>I</kbd></td><td>60</td></tr></table>
    <p class="muted small">⚡ Correct answer +25 energy · ⭐ hard question +40 · wrong −8. Attack with too little energy and you get <b>EXHAUSTED</b>: dizzy for a moment, your opponent gets an opening, and you get a hard question. Answering it correctly snaps you out of it. Phones get on-screen buttons.</p>`;

  async function loadFriends() {
    const box = $('#friendsBox'); if (!box) return;
    const u = A().me();
    if (u?.age_group === 'child' && !u.can?.friends) { box.innerHTML = '<p class="muted">🔒 Friends need a parent\'s OK. Your parent can turn this on from their Parent Dashboard.</p>'; return; }
    const f = await A().api('/friends');
    box.innerHTML = `
      <div class="row"><input class="grow" id="friendName" placeholder="Add by username" maxlength="24"><button class="btn btn-ghost" id="addFriend">Add</button></div>
      ${f.incoming.length ? `<h4>Requests</h4>${f.incoming.map((r) => `<div class="friend"><span>${esc(r.name)}</span><span><button class="btn btn-primary btn-sm" data-acc="${r.id}">Accept</button><button class="btn btn-ghost btn-sm" data-rej="${r.id}">✕</button></span></div>`).join('')}` : ''}
      ${f.friends.length ? f.friends.map((r) => `<div class="friend"><span><i class="dot ${r.online ? 'on' : ''}"></i>${esc(r.name)}</span>${room && r.online ? `<button class="btn btn-ghost btn-sm" data-inv="${r.id}">Invite</button>` : `<small class="muted">${r.online ? 'online' : 'offline'}</small>`}</div>`).join('') : '<p class="muted small">No friends yet. Add someone by their username!</p>'}
      ${f.outgoing.length ? `<p class="muted small">Waiting on: ${f.outgoing.map((r) => esc(r.name)).join(', ')}</p>` : ''}`;
    $('#addFriend', box).onclick = async () => {
      try { const r = await A().api('/friends/request', { body: { username: $('#friendName', box).value } }); A().toast(r.accepted ? '🤝 You are now friends!' : '📨 Friend request sent.'); Sound.select(); loadFriends(); }
      catch (e) { A().toast(e.message, 'bad'); }
    };
    box.querySelectorAll('[data-acc]').forEach((b) => b.onclick = async () => { await A().api('/friends/respond', { body: { id: b.dataset.acc, accept: true } }); Sound.correct(); loadFriends(); });
    box.querySelectorAll('[data-rej]').forEach((b) => b.onclick = async () => { await A().api('/friends/respond', { body: { id: b.dataset.rej, accept: false } }); loadFriends(); });
    box.querySelectorAll('[data-inv]').forEach((b) => b.onclick = () => { send({ t: 'invite', to: Number(b.dataset.inv) }); Sound.click(); });
  }

  // ---------- room ----------
  function renderRoom() {
    if (!room) return renderLobby();
    view = 'room';
    const app = $('#app'), myId = me?.id;
    app.innerHTML = `
      <div class="page mp">
        <div class="room-head">
          <div><div class="muted small">ROOM CODE</div><button class="room-code" id="copyCode" title="Copy">${esc(room.code)}</button><div class="muted">📚 ${esc(room.title)}</div></div>
          <button class="btn btn-ghost" id="leaveRoom">Leave room</button>
        </div>
        ${room.match ? `<div class="card live-match"><b>🔴 LIVE:</b> ${esc(room.match.names[0])} vs ${esc(room.match.names[1])} <button class="btn btn-primary btn-sm" id="watch">Watch & study</button></div>` : ''}
        <div class="mp-grid">
          <div class="card">
            <h2>Fighters in this room (${room.members.length}/8)</h2>
            <div class="member-list">${room.members.map((m) => `
              <div class="member"><canvas data-skin="${m.id}"></canvas><div class="grow"><b>${esc(m.name)}</b>${m.id === room.host ? ' <span class="tag">host</span>' : ''}<small class="muted">${m.won} wins</small></div>
              ${m.id === myId ? '<span class="muted small">you</span>' : `<button class="btn btn-primary btn-sm" data-ch="${m.id}" ${room.match ? 'disabled' : ''}>🥊 Challenge</button><button class="btn btn-ghost btn-sm report-btn" data-report-user="${m.id}" data-name="${esc(m.name)}" title="Report player">⚑</button>`}</div>`).join('')}</div>
            <button class="btn btn-ghost" id="roomCpu" ${room.match ? 'disabled' : ''}>🤖 Fight the CPU</button>
          </div>
          <div class="card"><h2>📖 Study while you wait</h2><div id="qBox"></div></div>
          <div class="card friends-card"><h2>👥 Invite friends</h2><div id="friendsBox">Loading…</div></div>
        </div>
      </div>`;
    room.members.forEach((m) => { const c = app.querySelector(`canvas[data-skin="${m.id}"]`); if (c) Fighter.preview(c, m.skin.data, { w: 40, h: 48, cycle: false }); });
    $('#copyCode').onclick = async () => { try { await navigator.clipboard.writeText(room.code); A().toast('📋 Code copied: ' + room.code); } catch { A().toast('Code: ' + room.code); } };
    $('#leaveRoom').onclick = () => { send({ t: 'leave' }); room = null; renderLobby(); };
    $('#roomCpu').onclick = () => send({ t: 'challenge', to: 'cpu' });
    app.querySelectorAll('[data-report-user]').forEach((b) => b.onclick = () => A().report('user', Number(b.dataset.reportUser), b.dataset.name));
    app.querySelectorAll('[data-ch]').forEach((b) => b.onclick = () => { Sound.click(); send({ t: 'challenge', to: Number(b.dataset.ch) }); });
    if ($('#watch')) $('#watch').onclick = () => { match = { ids: room.match.ids, names: room.match.names, skins: room.match.skins, you: -1 }; renderMatch(); };
    drawQuestion(); loadFriends();
  }

  // ---------- match ----------
  const KEYMAP = { a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right', w: 'up', arrowup: 'up', s: 'block', arrowdown: 'block', j: 'punch', k: 'kick', l: 'special', i: 'superBtn' };
  let keys = {}, keyHandlers = null;
  function pushInput() { send({ t: 'input', k: keys }); }
  function press(name, down) {
    if (!!keys[name] === down) return;
    if (down) keys[name] = true; else delete keys[name];
    pushInput();
  }
  // Taps on attack buttons are held for at least 70 ms so the 30 Hz server never misses them.
  function tap(name) { press(name, true); setTimeout(() => press(name, false), 90); }

  function renderMatch() {
    view = 'match';
    const app = $('#app'), fighting = match.you >= 0;
    if (renderer) renderer.stop();
    app.innerHTML = `
      <div class="page mp match-page">
        <div class="match-top"><button class="btn btn-ghost btn-sm" id="backRoom">← Room</button><b>${esc(match.names[0])} <span class="vs">VS</span> ${esc(match.names[1])}</b><span class="muted small">${fighting ? 'You are ' + (match.you === 0 ? 'left' : 'right') : '👀 Spectating'}</span></div>
        <div class="stage-wrap"><canvas id="stage" class="fight-stage"></canvas><div id="endBox"></div></div>
        ${fighting ? `<div class="touch-pad">
          <div class="tp-dir"><button data-k="left">◀</button><button data-k="up">▲</button><button data-k="block">🛡</button><button data-k="right">▶</button></div>
          <div class="tp-act"><button data-tap="punch">P</button><button data-tap="kick">K</button><button data-tap="special" class="ki">⚡</button><button data-tap="superBtn" class="sup">💥</button></div>
        </div>` : ''}
        <div class="card qcard"><div class="q-label">${fighting ? '⚡ Answer to gain energy: every move costs energy!' : '📖 Study while you watch'}</div><div id="qBox"></div></div>
        <details class="card controls-help"><summary><b>🎮 Controls</b></summary>${controlsHelp()}</details>
      </div>`;
    renderer = Fighter.makeRenderer($('#stage'), { onEvent: fightSound });
    renderer.setPlayers(match.names, match.skins);
    match.skins.forEach((k) => Object.values(k?.data?.sfx || {}).forEach((x) => Sound.preload(x)));
    renderer.setTheme(Math.floor(Math.random() * 2));
    $('#backRoom').onclick = () => { teardownKeys(); renderer?.stop(); renderer = null; match = null; renderRoom(); };
    drawQuestion();
    teardownKeys();
    if (!fighting) return;
    keys = {};
    const down = (e) => {
      if (e.target.closest('input, textarea')) return;
      const k = KEYMAP[e.key.toLowerCase()];
      if (k) { e.preventDefault(); if (['punch', 'kick', 'special', 'superBtn'].includes(k)) { if (!e.repeat) tap(k); } else press(k, true); }
      if (/^[1-4]$/.test(e.key) && question?.kind === 'mcq') { e.preventDefault(); answer({ choice: Number(e.key) - 1 }); }
    };
    const up = (e) => { const k = KEYMAP[e.key.toLowerCase()]; if (k && !['punch', 'kick', 'special', 'superBtn'].includes(k)) press(k, false); };
    const blur = () => { keys = {}; pushInput(); };
    document.addEventListener('keydown', down); document.addEventListener('keyup', up); window.addEventListener('blur', blur);
    keyHandlers = { down, up, blur };
    app.querySelectorAll('[data-k]').forEach((b) => {
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); press(b.dataset.k, true); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => b.addEventListener(ev, () => press(b.dataset.k, false)));
    });
    app.querySelectorAll('[data-tap]').forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); tap(b.dataset.tap); }));
  }
  function teardownKeys() {
    if (!keyHandlers) return;
    document.removeEventListener('keydown', keyHandlers.down); document.removeEventListener('keyup', keyHandlers.up); window.removeEventListener('blur', keyHandlers.blur);
    keyHandlers = null;
  }

  // Custom sound effects from the fighter's skin, falling back to the default sounds.
  function sfx(slot, key, fallback) { const s = renderer?.skin(slot)?.data?.sfx?.[key]; if (s) Sound.play(s); else fallback(); }
  function fightSound(e) {
    if (e.type === 'hit') sfx(e.slot, e.kind === 'super' ? 'super' : e.kind === 'punch' || e.kind === 'kick' ? 'punch' : 'hit', e.kind === 'super' ? Sound.ultimate : e.power >= 65 ? Sound.crit : Sound.hit);
    if (e.type === 'exhausted') { Sound.wrong(); if (match && e.slot === match.you) A().toast('😵 EXHAUSTED! Answer the ⭐ hard question to recover!', 'bad'); }
    if (e.type === 'clash-start') Sound.encounter();
    if (e.type === 'wall') Sound.crit();
    if (e.type === 'teleport') Sound.whoosh();
    if (e.type === 'block') Sound.click();
    if (e.type === 'shoot') sfx(e.slot, 'special', Sound.slash);
    if (e.type === 'super') sfx(e.slot, 'super', Sound.ultimate);
    if (e.type === 'ko') sfx(e.slot, 'ko', Sound.ko);
    if (e.type === 'fight') Sound.fight();
    if (e.type === 'round') Sound.encounter();
    if (e.type === 'charge' && match && e.slot === match.you) Sound.correct();
  }

  // ---------- study questions ----------
  function drawQuestion() {
    const box = $('#qBox'); if (!box) return;
    if (!question) { box.innerHTML = '<p class="muted">Loading a question…</p>'; return; }
    const q = question;
    box.innerHTML = `${q.hard ? '<div class="hard-badge">⭐ HARD QUESTION · +40 energy</div>' : ''}<div class="prose mq-prompt">${Render.md(q.prompt)}</div>
      ${q.kind === 'mcq'
        ? `<div class="choices mq-choices">${q.choices.map((c, i) => `<button class="choice" data-i="${i}"><span class="key">${i + 1}</span><span>${Render.inline(c)}</span></button>`).join('')}</div>`
        : '<div class="row"><input class="grow" id="mqIn" autocomplete="off" placeholder="Type answer + Enter"><button class="btn btn-primary" id="mqGo">Go</button></div>'}
      <div id="mqRes"></div>`;
    box.querySelectorAll('.choice').forEach((b) => b.onclick = () => answer({ choice: Number(b.dataset.i) }));
    if ($('#mqGo', box)) { $('#mqGo', box).onclick = () => answer({ answer: $('#mqIn', box).value }); $('#mqIn', box).onkeydown = (e) => { if (e.key === 'Enter') answer({ answer: e.target.value }); }; }
  }
  function answer(a) {
    if (!question || question.sent) return;
    question.sent = true; send({ t: 'answer', id: question.id, ...a });
    $('#qBox')?.querySelectorAll('.choice').forEach((b) => { b.disabled = true; if (a.choice != null && Number(b.dataset.i) === a.choice) b.classList.add('selected'); });
  }
  function showAnswerResult(m) {
    const res = $('#mqRes'); if (!res) return;
    if (m.correct) { if (!m.fighting) Sound.correct(); res.innerHTML = `<div class="mq-ok pop-in">✅ Correct!${m.fighting ? ` +${m.gain} energy ⚡` : ''}</div>`; }
    else { Sound.wrong(); res.innerHTML = `<div class="mq-bad pop-in">❌ ${m.fighting ? `${m.gain} energy. ` : ''}Answer: <b>${Render.inline(m.answer)}</b>${m.explain ? `<div class="small">${Render.inline(m.explain)}</div>` : ''}</div>`; }
  }

  function showEnd(m) {
    const box = $('#endBox'); if (!box) { renderRoom(); return; }
    teardownKeys();
    const youWon = match && m.winner === match.you, mine = me && m.tokens[me.id];
    const stat = (s) => `${s.correct}/${s.answered} right`;
    if (youWon) { Sound.victory(); A().burst({ particleCount: 160, spread: 110 }); } else if (match?.you >= 0) Sound.ko();
    box.innerHTML = `<div class="end-overlay pop-in">
      <div class="end-title">${m.winner === -1 || m.winner == null ? 'DRAW' : `${esc(m.names[m.winner]).toUpperCase()} WINS!`}</div>
      ${m.why === 'forfeit' ? '<div class="muted">(opponent left)</div>' : ''}
      ${mine != null ? `<div class="end-tokens">${mine ? `+${mine} 🪙` : 'Daily token limit reached (no tokens this time)'}</div>` : ''}
      <div class="end-stats"><div><b>${esc(m.names[0])}</b><small>📖 ${stat(m.stats[0])}</small></div><div><b>${esc(m.names[1])}</b><small>📖 ${stat(m.stats[1])}</small></div></div>
      <div class="row center-row">${match?.you >= 0 ? `<button class="btn btn-primary" id="rematch">🔁 Rematch</button>` : ''}<button class="btn btn-ghost" id="toRoom">Back to room</button>${match?.you >= 0 && !m.cpu ? '<button class="btn btn-ghost btn-sm" id="repOpp">⚑ Report</button>' : ''}</div>
    </div>`;
    A().refreshMe();
    const other = match && match.you >= 0 ? m.ids[1 - match.you] : null;
    if ($('#rematch')) $('#rematch').onclick = () => { send({ t: 'challenge', to: other === 'cpu' ? 'cpu' : other }); A().toast(other === 'cpu' ? 'Rematch!' : 'Rematch request sent!'); };
    $('#toRoom').onclick = () => { renderer?.stop(); renderer = null; match = null; renderRoom(); };
    if ($('#repOpp')) $('#repOpp').onclick = () => A().report('user', other, m.names[1 - match.you]);
  }

  // ---------- Fighter Locker: your fighters, two makers, drafts, marketplace ----------
  let sortBy = 'sales';
  async function renderLocker() {
    view = 'locker';
    const app = $('#app'); const fs = await A().api('/fskins');
    const all = [...fs.presets.map((p) => ({ ...p, owned: true, preset: true })), ...fs.market, ...fs.drafts];
    const owned = all.filter((k) => k.owned && (k.preset || k.published)), market = fs.market.filter((k) => !k.mine && k.listed);
    // 🔥 best sellers on top, then the full market in the chosen order
    const best = [...market].filter((k) => k.sales > 0).sort((a, b) => b.sales - a.sales).slice(0, 5);
    const sorters = { sales: (a, b) => b.sales - a.sales, new: (a, b) => Number(b.id.slice(1)) - Number(a.id.slice(1)), low: (a, b) => a.price - b.price, high: (a, b) => b.price - a.price };
    const sorted = [...market].sort(sorters[sortBy] || sorters.sales);
    const marketAction = (k) => `${k.owned ? equipBtn(k) : `<button class="btn btn-primary btn-sm" data-buy="${esc(k.id)}" ${fs.tokens < k.price ? 'disabled' : ''}>🪙 ${k.price}</button>`}<button class="btn btn-ghost btn-sm report-btn" data-report-skin="${esc(k.id)}" data-name="${esc(k.name)}" title="Report this skin">⚑</button>`;
    const studio = { hair: 'spiky', outfit: 'gi', colors: { hair: '#2fa8ff', skin: '#f2c19a', top: '#e23b4a', pants: '#1b1a2e', belt: '#ffd23f', band: '', aura: '#5fd3e8', eyes: '#1b1a2e' } };
    const tag = (k) => k.kind === 'pixel' ? '<span class="tag px-tag">✏️ hand-drawn</span>' : '';
    const card = (k, action) => `<div class="skin-card ${k.id === fs.equipped ? 'on' : ''}"><canvas data-fs="${esc(k.id)}"></canvas><b>${esc(k.name)}</b>${tag(k)}${k.creator ? `<small class="muted">by ${esc(k.creator)}${k.sales ? ` · ${k.sales} sold` : ''}</small>` : '<small class="muted">starter</small>'}${action}</div>`;
    const equipBtn = (k) => k.id === fs.equipped ? '<span class="tag equipped">Equipped</span>' : `<button class="btn btn-primary btn-sm" data-equip="${esc(k.id)}">Equip</button>`;
    app.innerHTML = `
      <div class="page">
        <a href="#/mp" class="back">← Multiplayer</a>
        <div class="armory-head"><h1>🥋 Fighter Locker</h1><div class="gem-bank">🪙 ${fs.tokens}</div></div>
        <p class="muted">Win fights for tokens (🪙 10 vs friends, up to ${fs.dailyCap}/day · 🪙 2 vs CPU). Make a fighter, then publish it to the market at your price (🪙 ${fs.priceMin}–${fs.priceMax}). You earn <b>${Math.round(fs.royalty * 100)}%</b> of every sale and keep your own copy.</p>
        <div class="card"><h2>Your fighters</h2><div class="skin-grid">${owned.map((k) => card(k, equipBtn(k))).join('')}</div></div>
        ${fs.drafts.length ? `<div class="card"><h2>📝 Your drafts <small class="muted">(only you can see these, and you can still edit them)</small></h2><div class="skin-grid">${fs.drafts.map((k) => card(k, `${equipBtn(k)}<div class="row tight">${k.kind === 'pixel' ? `<a class="btn btn-ghost btn-sm" href="#/editor/${esc(k.id)}">✏️ Edit</a>` : ''}<button class="btn btn-ghost btn-sm" data-pub="${esc(k.id)}" data-name="${esc(k.name)}">🚀 Publish</button><button class="btn btn-ghost btn-sm" data-del="${esc(k.id)}" title="Delete draft">🗑️</button></div>`)).join('')}</div></div>` : ''}
        <div class="maker-grid">
          <div class="card studio">
            <h2>🎨 Basic Maker <span class="price-chip">🪙 ${fs.fees.basic}</span></h2>
            <p class="muted small">Pick a hair style, outfit and colors. Every move is animated for you.</p>
            <div class="studio-body">
              <div class="studio-preview"><canvas id="studioCv"></canvas></div>
              <div class="studio-controls">
                <label>Name <input id="sName" maxlength="20" placeholder="Fighter name"></label>
                <div class="row tight"><label class="grow">Hair <select id="sHair">${['spiky', 'short', 'long', 'ponytail', 'mohawk', 'bald'].map((h) => `<option ${h === studio.hair ? 'selected' : ''}>${h}</option>`).join('')}</select></label>
                <label class="grow">Outfit <select id="sOutfit"><option value="gi">gi</option><option value="jacket">jacket</option><option value="tank">tank top</option></select></label></div>
                <div class="swatches">${[['hair', 'Hair'], ['skin', 'Skin'], ['top', 'Top'], ['pants', 'Pants'], ['belt', 'Belt'], ['aura', 'Aura'], ['eyes', 'Eyes']].map(([k, l]) => `<label class="sw">${l}<input type="color" data-c="${k}" value="${studio.colors[k]}"></label>`).join('')}
                  <label class="sw">Headband<span class="band-row"><input type="checkbox" id="sBandOn"><input type="color" id="sBand" value="#ffffff"></span></label></div>
                <div class="row tight"><button class="btn btn-ghost btn-sm" id="sRandom">🎲 Randomize</button><button class="btn btn-primary" id="sCreate" ${fs.tokens < fs.fees.basic ? 'disabled' : ''}>Create for 🪙 ${fs.fees.basic}</button></div>
                <div class="form-error" id="sErr"></div>
              </div>
            </div>
          </div>
          <div class="card pro-card">
            <h2>✏️ Sprite Editor <span class="price-chip">🪙 ${fs.fees.pixel}</span></h2>
            <p>Draw your <b>own fighter pixel by pixel</b>, like a mini Photoshop: pencil, fill, eyedropper, palette, undo, frames and onion skin.</p>
            <ul class="muted small"><li>A guide walks you through each move (idle, punch, kick, hurt, blast, super, KO…) with a pose to trace</li><li>Add your own sound effects for 🪙 ${fs.fees.sfx} more</li><li>Designing is free and autosaved. You only pay when you save it as a skin.</li></ul>
            <a class="btn btn-primary btn-lg" href="#/editor/new">Open the Sprite Editor</a>
          </div>
        </div>
        ${best.length ? `<div class="card best-sellers"><h2>🔥 Best sellers</h2><div class="skin-grid">${best.map((k, i) => `<div class="rank-wrap"><span class="rank r${i + 1}">${['🥇', '🥈', '🥉'][i] || '#' + (i + 1)}</span>${card(k, marketAction(k))}</div>`).join('')}</div></div>` : ''}
        <div class="card"><div class="market-head"><h2>🛒 Marketplace</h2>
          <select id="mSort">${[['sales', 'Best selling'], ['new', 'Newest'], ['low', 'Price: low → high'], ['high', 'Price: high → low']].map(([v, l]) => `<option value="${v}" ${sortBy === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          ${sorted.length ? `<div class="skin-grid">${sorted.map((k) => card(k, marketAction(k))).join('')}</div>` : '<p class="muted">No player-made fighters for sale yet. Be the first!</p>'}</div>
      </div>`;
    app.querySelectorAll('canvas[data-fs]').forEach((c) => { const k = all.find((s) => s.id === c.dataset.fs); if (k) Fighter.preview(c, k.data, { w: 56, h: 64 }); });
    Fighter.preview($('#studioCv'), () => studio, { w: 64, h: 64 });
    const kid = A().me()?.age_group === 'child' ? A().me() : null;
    if (kid && !kid.can?.create_skins) {
      $('#sCreate').disabled = true; $('#sErr').textContent = '🔒 Making skins needs a parent\'s OK.';
      const ed = app.querySelector('.pro-card .btn'); if (ed) { ed.classList.add('disabled'); ed.removeAttribute('href'); ed.textContent = '🔒 Needs a parent\'s OK'; }
    }
    if (kid && !kid.can?.publish_skins) app.querySelectorAll('[data-pub]').forEach((b) => { b.disabled = true; b.title = 'Publishing needs a verified parent permission'; });
    const sync = () => {
      studio.hair = $('#sHair').value; studio.outfit = $('#sOutfit').value;
      app.querySelectorAll('[data-c]').forEach((i) => { studio.colors[i.dataset.c] = i.value; });
      studio.colors.band = $('#sBandOn').checked ? $('#sBand').value : '';
    };
    app.querySelectorAll('.studio select, .studio input').forEach((i) => i.addEventListener('input', sync));
    $('#sRandom').onclick = () => {
      const r = () => '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0');
      const skins = ['#f2c19a', '#e8b48a', '#c98b66', '#a8714a', '#7a4e2e', '#ffe0c8'];
      $('#sHair').value = ['spiky', 'short', 'long', 'ponytail', 'mohawk', 'bald'][Math.floor(Math.random() * 6)];
      $('#sOutfit').value = ['gi', 'jacket', 'tank'][Math.floor(Math.random() * 3)];
      app.querySelectorAll('[data-c]').forEach((i) => { i.value = i.dataset.c === 'skin' ? skins[Math.floor(Math.random() * skins.length)] : r(); });
      $('#sBandOn').checked = Math.random() < 0.4; $('#sBand').value = r(); sync(); Sound.select();
    };
    $('#sCreate').onclick = async () => {
      sync();
      try { await A().api('/fskins', { body: { kind: 'basic', name: $('#sName').value, data: studio } }); Sound.levelUp(); A().burst(); A().toast('🎉 Fighter created and equipped! Publish it from your drafts when you\'re ready.'); A().refreshMe(); renderLocker(); }
      catch (e) { Sound.wrong(); $('#sErr').textContent = e.message; }
    };
    app.querySelectorAll('[data-equip]').forEach((b) => b.onclick = async () => { await A().api(`/fskins/${b.dataset.equip}/equip`, { body: {} }); Sound.select(); renderLocker(); });
    app.querySelectorAll('[data-buy]').forEach((b) => b.onclick = async () => {
      try { await A().api(`/fskins/${b.dataset.buy}/buy`, { body: {} }); Sound.levelUp(); A().toast('🛒 Bought and equipped!'); A().refreshMe(); renderLocker(); }
      catch (e) { Sound.wrong(); A().toast(e.message, 'bad'); }
    });
    $('#mSort').onchange = (e) => { sortBy = e.target.value; renderLocker(); };
    app.querySelectorAll('[data-report-skin]').forEach((b) => b.onclick = () => A().report('skin', b.dataset.reportSkin, b.dataset.name));
    app.querySelectorAll('[data-pub]').forEach((b) => b.onclick = () => publishDialog(b.dataset.pub, b.dataset.name, fs, () => renderLocker()));
    app.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => { if (confirm('Delete this skin?')) { await A().api(`/fskins/${b.dataset.del}`, { method: 'DELETE' }); renderLocker(); } });
  }

  function publishDialog(id, name, fs, done) {
    const box = A().modal(`<h2>🚀 Publish "${esc(name)}"</h2>
      <p>Set a price. You earn <b>${Math.round(fs.royalty * 100)}% of every sale</b> and keep your own copy.</p>
      <label>Price <input type="range" id="pr" min="${fs.priceMin}" max="${fs.priceMax}" step="5" value="100"> <b id="prV">🪙 100</b></label>
      <p class="muted small">You earn <b id="prE">🪙 ${Math.floor(100 * fs.royalty)}</b> per sale.</p>
      <div class="fb bad"><b>⚠️ Publishing is permanent.</b> You won't be able to edit it after this, so buyers get exactly what they paid for.</div>
      <div class="row"><button class="btn btn-ghost" data-close>Not yet</button><button class="btn btn-primary" id="doPub">Publish for 🪙 100</button></div>`);
    const pr = $('#pr', box);
    pr.oninput = () => { $('#prV', box).textContent = `🪙 ${pr.value}`; $('#prE', box).textContent = `🪙 ${Math.floor(pr.value * fs.royalty)}`; $('#doPub', box).textContent = `Publish for 🪙 ${pr.value}`; };
    $('#doPub', box).onclick = async () => {
      try { await A().api(`/fskins/${id}/publish`, { body: { price: Number(pr.value) } }); box.remove(); Sound.complete(); A().burst(); A().toast('🚀 Published to the marketplace!'); done(); }
      catch (e) { Sound.wrong(); A().toast(e.message, 'bad'); }
    };
  }

  function leaveViews() { if (view === 'match') { teardownKeys(); renderer?.stop(); renderer = null; } view = null; }

  return { connect, disconnect, renderTitle, renderLobby, renderLocker, leaveViews, isInRoom: () => !!room, _debug: () => ({ room, match, question, connected }) };
})();
