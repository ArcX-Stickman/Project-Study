// Sprite Editor: draw your own fighter, frame by frame, in a small pixel-art editor.
// The editor guides you through every animation and shows a faint "pose guide" fighter to trace.
// Designing is free (autosaved in this browser); saving it as a skin costs tokens.
const Editor = (() => {
  const N = 56; // sprite size (matches the server)
  const ANIMS = [
    ['idle', true, 'Standing in your fighting stance. 2 frames = breathing.'],
    ['punch', true, 'Frame 1: pull the fist back. Frame 2: fist fully extended forward (to the right).'],
    ['kick', true, 'Frame 1: knee up. Frame 2: leg fully extended forward.'],
    ['hurt', true, 'Getting hit: lean back, head snapped back, arms loose.'],
    ['walk', false, 'Two frames with the legs switching.'],
    ['jump', false, 'In the air: knees tucked up.'],
    ['block', false, 'Arms crossed in front of the face.'],
    ['blast', false, 'Frame 1: hands pulled back charging. Frame 2: palms pushed forward firing.'],
    ['super', false, 'Your big move: powering up, then firing the beam.'],
    ['ko', false, 'Knocked out, lying on the ground.'],
    ['win', false, 'Victory pose!'],
  ];
  const GUIDE = { idle: [['idle', 0], ['idle', 8]], punch: [['punch', 1], ['punch', 4]], kick: [['kick', 2], ['kick', 7]], hurt: [['hit', 0]], walk: [['walk', 0], ['walk', 5]], jump: [['jump', 0]], block: [['block', 0]], blast: [['blast', 2], ['blast', 10]], super: [['super', 4], ['super', 20]], ko: [['ko', 0]], win: [['win', 0]] };
  const DEFAULT_PAL = ['#1b1a2e', '#f4f4f4', '#f2c19a', '#c98b66', '#e23b4a', '#9e2335', '#ffd23f', '#ff8a2a', '#4fbf5a', '#2f8a45', '#3b6fd8', '#26479a', '#7b4fd6', '#5fd3e8', '#8a93a8', '#5e3a20'];
  const SFX = [['punch', 'Punch / kick swing'], ['hit', 'Landing a hit'], ['special', 'Energy blast'], ['super', 'Super move'], ['ko', 'Getting K.O.\'d']];
  const SFX_DEFAULT = { punch: { wave: 'square', from: 900, to: 200, len: 0.08, vol: 0.5 }, hit: { wave: 'noise', from: 200, to: 100, len: 0.15, vol: 0.7 }, special: { wave: 'sawtooth', from: 300, to: 1200, len: 0.3, vol: 0.5 }, super: { wave: 'square', from: 200, to: 1600, len: 0.6, vol: 0.6 }, ko: { wave: 'triangle', from: 800, to: 80, len: 0.7, vol: 0.6 } };
  const GUIDE_SKIN = { hair: 'short', outfit: 'gi', colors: { hair: '#cfd6ff', skin: '#cfd6ff', top: '#cfd6ff', pants: '#cfd6ff', belt: '#cfd6ff', band: '', aura: '#cfd6ff', eyes: '#cfd6ff' } };
  const WIP = 'ps-editor-wip';

  let S = null; // editor state

  const blank = () => new Int8Array(N * N).fill(-1);
  const toStr = (a) => Array.from(a, (v) => (v < 0 ? '.' : v.toString(16))).join('');
  const fromStr = (s) => { const a = blank(); for (let i = 0; i < s.length; i++) if (s[i] !== '.') a[i] = parseInt(s[i], 16); return a; };
  const hasPixels = (a) => a.some((v) => v >= 0);
  function exportData() {
    const frames = {};
    for (const [a] of ANIMS) { const list = (S.frames[a] || []).filter(hasPixels).map(toStr); if (list.length) frames[a] = list; }
    const out = { kind: 'pixel', pal: S.pal, frames };
    if (S.sfx) out.sfx = S.sfx;
    return out;
  }
  function saveWip() { if (S.id) return; try { localStorage.setItem(WIP, JSON.stringify({ name: S.name, ...exportData() })); } catch {} }

  // ---------- open ----------
  async function open(app, id) {
    const A = window.App;
    const fs = await A.api('/fskins');
    let src = null;
    if (id) { src = fs.drafts.find((k) => k.id === id && k.kind === 'pixel'); if (!src) { A.toast('That draft can\'t be edited (published skins are locked).', 'bad'); location.hash = '#/locker'; return; } }
    else { try { src = JSON.parse(localStorage.getItem(WIP) || 'null'); if (src) src = { name: src.name, data: src }; } catch {} }
    S = {
      id: id || null, name: src?.name || '', pal: src?.data?.pal ? [...src.data.pal, ...DEFAULT_PAL].slice(0, 16) : [...DEFAULT_PAL],
      frames: {}, anim: 'idle', fi: 0, tool: 'pen', color: 0, undo: [], redo: [], onion: true, guide: true, sfx: src?.data?.sfx || null,
      fees: fs.fees, tokens: fs.tokens, priceMin: fs.priceMin, priceMax: fs.priceMax, royalty: fs.royalty,
    };
    for (const [a] of ANIMS) S.frames[a] = (src?.data?.frames?.[a] || []).map(fromStr);
    for (const [a] of ANIMS) if (!S.frames[a].length) S.frames[a] = [blank()];
    render(app);
  }

  // ---------- layout ----------
  function render(app) {
    const A = window.App, esc = Render.esc;
    const fee = S.fees.pixel + (S.sfx ? S.fees.sfx : 0);
    app.innerHTML = `
      <div class="page editor-page">
        <a href="#/locker" class="back">← Fighter Locker</a>
        <div class="ed-head"><h1>✏️ Sprite Editor</h1><div class="gem-bank">🪙 ${S.tokens}</div></div>
        <p class="muted">Draw your fighter facing <b>right</b> with the feet on the bottom row. Trace the faint <b>pose guide</b> if you like. Designing is free and autosaved in this browser. ${S.id ? 'This is your saved draft: edits are free until you publish.' : `Saving it as a skin costs 🪙 ${S.fees.pixel}${S.sfx ? ` + 🪙 ${S.fees.sfx} for sounds` : ''}.`}</p>
        <div class="ed-grid">
          <aside class="card ed-anims"><h3>Moves to draw</h3>
            ${ANIMS.map(([a, req]) => `<button class="ed-anim ${a === S.anim ? 'on' : ''}" data-a="${a}"><span>${a}${req ? ' <b class="req">*</b>' : ''}</span><span class="ed-done">${S.frames[a].some(hasPixels) ? '✓' : ''}</span></button>`).join('')}
            <p class="muted small"><b class="req">*</b> required. Missing moves borrow the closest drawing (e.g. no "walk" uses "idle").</p>
          </aside>
          <section class="card ed-main">
            <div class="ed-tip">💡 <b>${S.anim.toUpperCase()}</b>: ${esc(ANIMS.find(([a]) => a === S.anim)[2])}</div>
            <div class="ed-tools">
              ${[['pen', '✏️', 'Pencil (B)'], ['eraser', '🧽', 'Eraser (E)'], ['fill', '🪣', 'Fill (G)'], ['pick', '💧', 'Eyedropper (I)']].map(([t, i, l]) => `<button class="tool ${S.tool === t ? 'on' : ''}" data-tool="${t}" title="${l}">${i}</button>`).join('')}
              <span class="sep"></span>
              <button class="tool" id="undo" title="Undo (Ctrl+Z)">↶</button><button class="tool" id="redo" title="Redo (Ctrl+Y)">↷</button>
              <span class="sep"></span>
              <label class="chk"><input type="checkbox" id="guideT" ${S.guide ? 'checked' : ''}> Pose guide</label>
              <label class="chk"><input type="checkbox" id="onionT" ${S.onion ? 'checked' : ''}> Onion skin</label>
              <button class="btn btn-ghost btn-sm" id="clearF">Clear frame</button>
            </div>
            <div class="ed-canvas-wrap"><canvas id="edCv"></canvas></div>
            <div class="ed-frames">${S.frames[S.anim].map((_, i) => `<button class="ed-frame ${i === S.fi ? 'on' : ''}" data-f="${i}"><canvas data-th="${i}"></canvas><small>${i + 1}</small></button>`).join('')}
              ${S.frames[S.anim].length < 4 ? '<button class="ed-frame add" id="addF" title="Add frame (copies this one)">＋</button>' : ''}
              ${S.frames[S.anim].length > 1 ? '<button class="btn btn-ghost btn-sm" id="delF">Delete frame</button>' : ''}</div>
            <div class="ed-pal">${S.pal.map((c, i) => `<button class="sw-btn ${i === S.color ? 'on' : ''}" data-c="${i}" style="background:${c}" title="Color ${i + 1}"></button>`).join('')}
              <label class="chk">Edit color <input type="color" id="palEdit" value="${S.pal[S.color]}"></label></div>
          </section>
          <aside class="card ed-side">
            <h3>Preview</h3>
            <div class="ed-previews"><div><canvas id="pvAnim"></canvas><small>${S.anim}</small></div><div><canvas id="pvAll"></canvas><small>all moves</small></div></div>
            <label>Fighter name <input id="edName" maxlength="20" value="${esc(S.name)}" placeholder="Name"></label>
            <details class="ed-sfx" ${S.sfx ? 'open' : ''}><summary><b>🔊 Sound effects</b> <small class="muted">(+🪙 ${S.fees.sfx})</small></summary>
              <label class="chk"><input type="checkbox" id="sfxOn" ${S.sfx ? 'checked' : ''}> Use my own sounds</label>
              <div id="sfxBox"></div>
            </details>
            <div class="form-error" id="edErr"></div>
            <button class="btn btn-primary btn-lg" id="edSave">${S.id ? '💾 Save draft' : `💾 Save as skin (🪙 ${fee})`}</button>
            ${S.id ? '<button class="btn btn-ghost" id="edPublish">🚀 Publish to market…</button>' : '<p class="muted small">After saving you can keep editing for free, then publish when it\'s ready.</p>'}
            ${S.id ? '' : '<button class="btn btn-ghost btn-sm" id="edReset">Start over</button>'}
          </aside>
        </div>
      </div>`;
    wire(app);
  }

  // ---------- drawing ----------
  let cv, cx, zoom = 8;
  const frame = () => S.frames[S.anim][S.fi];
  function guideCanvas() {
    const g = GUIDE[S.anim][Math.min(S.fi, GUIDE[S.anim].length - 1)];
    const c = document.createElement('canvas'); c.width = c.height = N;
    const x = c.getContext('2d'); x.translate(0, 55 - 128);
    Fighter.drawFighter(x, { x: 28, y: g[0] === 'jump' ? 4 : 0, face: 1, state: g[0], t: g[1] }, GUIDE_SKIN, 0);
    return c;
  }
  function draw() {
    if (!cv?.isConnected) return;
    const z = zoom, x = cx;
    x.clearRect(0, 0, cv.width, cv.height);
    for (let j = 0; j < N; j += 4) for (let i = 0; i < N; i += 4) { x.fillStyle = (i + j) % 8 ? '#2b2740' : '#322d4a'; x.fillRect(i * z, j * z, 4 * z, 4 * z); }
    x.imageSmoothingEnabled = false;
    if (S.guide) { x.globalAlpha = 0.3; x.drawImage(guideCanvas(), 0, 0, N * z, N * z); x.globalAlpha = 1; }
    const prev = S.fi > 0 ? S.frames[S.anim][S.fi - 1] : null;
    if (S.onion && prev) { x.globalAlpha = 0.25; paint(x, prev, z); x.globalAlpha = 1; }
    paint(x, frame(), z);
    if (z >= 6) { x.fillStyle = '#ffffff10'; for (let i = 0; i <= N; i++) { x.fillRect(i * z, 0, 1, N * z); x.fillRect(0, i * z, N * z, 1); } }
    x.fillStyle = '#ffd23f55'; x.fillRect(0, (N - 1) * z, N * z, z); // floor row
    thumbs();
  }
  function paint(x, a, z) { for (let k = 0; k < a.length; k++) if (a[k] >= 0) { x.fillStyle = S.pal[a[k]]; x.fillRect((k % N) * z, Math.floor(k / N) * z, z, z); } }
  function thumbs() {
    document.querySelectorAll('[data-th]').forEach((c) => { c.width = c.height = N; const x = c.getContext('2d'); x.clearRect(0, 0, N, N); paint(x, S.frames[S.anim][Number(c.dataset.th)], 1); });
  }

  function pushUndo() { S.undo.push({ anim: S.anim, fi: S.fi, data: frame().slice() }); if (S.undo.length > 60) S.undo.shift(); S.redo = []; }
  function flood(a, i0, to) {
    const from = a[i0]; if (from === to) return;
    const st = [i0];
    while (st.length) { const i = st.pop(); if (a[i] !== from) continue; a[i] = to; const x = i % N, y = (i / N) | 0; if (x > 0) st.push(i - 1); if (x < N - 1) st.push(i + 1); if (y > 0) st.push(i - N); if (y < N - 1) st.push(i + N); }
  }
  function applyAt(i, j) {
    if (i < 0 || j < 0 || i >= N || j >= N) return;
    const a = frame(), k = j * N + i;
    if (S.tool === 'pen') a[k] = S.color;
    if (S.tool === 'eraser') a[k] = -1;
  }

  function wire(app) {
    const $ = (s) => app.querySelector(s);
    cv = $('#edCv'); cx = cv.getContext('2d');
    const fit = () => { if (!cv.isConnected) return; const w = $('.ed-canvas-wrap')?.clientWidth || 448; zoom = Math.max(4, Math.min(10, Math.floor(w / N))); cv.width = cv.height = N * zoom; draw(); };
    fit(); const ro = new ResizeObserver(() => { if (!cv.isConnected) return ro.disconnect(); fit(); }); ro.observe($('.ed-canvas-wrap'));
    let drawing = false, last = null;
    const cell = (e) => { const r = cv.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) / r.width * N), Math.floor((e.clientY - r.top) / r.height * N)]; };
    cv.addEventListener('pointerdown', (e) => {
      e.preventDefault(); cv.setPointerCapture(e.pointerId);
      const [i, j] = cell(e);
      if (S.tool === 'pick') { const v = frame()[j * N + i]; if (v >= 0) { S.color = v; S.tool = 'pen'; render(app); } return; }
      pushUndo();
      if (S.tool === 'fill') { flood(frame(), j * N + i, S.color); changed(); return; }
      drawing = true; last = [i, j]; applyAt(i, j); draw();
    });
    cv.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const [i, j] = cell(e), [a, b] = last, n = Math.max(Math.abs(i - a), Math.abs(j - b), 1);
      for (let s = 1; s <= n; s++) applyAt(Math.round(a + (i - a) * s / n), Math.round(b + (j - b) * s / n));
      last = [i, j]; draw();
    });
    const end = () => { if (drawing) { drawing = false; changed(); } };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);

    app.querySelectorAll('[data-a]').forEach((b) => b.onclick = () => { S.anim = b.dataset.a; S.fi = 0; Sound.select(); render(app); });
    app.querySelectorAll('[data-tool]').forEach((b) => b.onclick = () => { S.tool = b.dataset.tool; render(app); });
    app.querySelectorAll('[data-f]').forEach((b) => b.onclick = () => { S.fi = Number(b.dataset.f); render(app); });
    app.querySelectorAll('[data-c]').forEach((b) => b.onclick = () => { S.color = Number(b.dataset.c); if (S.tool === 'eraser' || S.tool === 'pick') S.tool = 'pen'; render(app); });
    $('#palEdit').oninput = (e) => { S.pal[S.color] = e.target.value; app.querySelector(`[data-c="${S.color}"]`).style.background = e.target.value; draw(); saveWip(); };
    $('#guideT').onchange = (e) => { S.guide = e.target.checked; draw(); };
    $('#onionT').onchange = (e) => { S.onion = e.target.checked; draw(); };
    $('#clearF').onclick = () => { pushUndo(); frame().fill(-1); changed(); };
    if ($('#addF')) $('#addF').onclick = () => { S.frames[S.anim].push(frame().slice()); S.fi = S.frames[S.anim].length - 1; changed(true); };
    if ($('#delF')) $('#delF').onclick = () => { S.frames[S.anim].splice(S.fi, 1); S.fi = Math.max(0, S.fi - 1); changed(true); };
    $('#undo').onclick = undo; $('#redo').onclick = redo;
    $('#edName').oninput = (e) => { S.name = e.target.value; saveWip(); };
    // previews
    const pv = (canvas, state) => {
      canvas.width = canvas.height = N; const x = canvas.getContext('2d'); let t = 0;
      const loop = () => {
        if (!canvas.isConnected) return; requestAnimationFrame(loop); t++;
        const d = exportData(); x.clearRect(0, 0, N, N);
        if (!Object.keys(d.frames).length) return;
        x.save(); x.translate(0, 55 - 128);
        const seq = state || [['idle', 40], ['walk', 20], ['punch', 12], ['kick', 14], ['hit', 12], ['blast', 16], ['super', 24], ['win', 30]];
        let st = S.anim === 'hurt' ? 'hit' : S.anim, tt = t;
        if (!state) { const total = seq.reduce((s, q) => s + q[1], 0); let k = t % total; for (const [s, n] of seq) { if (k < n) { st = s; tt = k; break; } k -= n; } }
        else tt = t % 32;
        Fighter.drawFighter(x, { x: 28, y: 0, face: 1, state: st, t: tt }, d, t);
        x.restore();
      };
      loop();
    };
    pv($('#pvAnim'), true); pv($('#pvAll'), null);
    // sound effects
    $('#sfxOn').onchange = (e) => { S.sfx = e.target.checked ? JSON.parse(JSON.stringify(SFX_DEFAULT)) : null; saveWip(); render(app); };
    drawSfx(app);
    $('#edSave').onclick = () => save(app);
    if ($('#edPublish')) $('#edPublish').onclick = () => publish(app);
    if ($('#edReset')) $('#edReset').onclick = () => { if (confirm('Erase this drawing and start over?')) { try { localStorage.removeItem(WIP); } catch {} open(app, null); } };
    document.onkeydown = (e) => {
      if (!cv.isConnected) { document.onkeydown = null; return; }
      if (e.target.closest('input, textarea, select')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      else if ({ b: 'pen', e: 'eraser', g: 'fill', i: 'pick' }[e.key]) { S.tool = { b: 'pen', e: 'eraser', g: 'fill', i: 'pick' }[e.key]; render(app); }
    };
    function changed(rerender) { saveWip(); if (rerender) render(app); else { draw(); const done = app.querySelector(`[data-a="${S.anim}"] .ed-done`); if (done) done.textContent = S.frames[S.anim].some(hasPixels) ? '✓' : ''; } }
    function undo() { const u = S.undo.pop(); if (!u) return; S.anim = u.anim; S.fi = u.fi; S.redo.push({ ...u, data: frame().slice() }); S.frames[u.anim][u.fi] = u.data; changed(true); }
    function redo() { const r = S.redo.pop(); if (!r) return; S.anim = r.anim; S.fi = r.fi; S.undo.push({ ...r, data: frame().slice() }); S.frames[r.anim][r.fi] = r.data; changed(true); }
  }

  // Turn any audio file into a short mono WAV in the browser (trim the silence at the start, max 1.5 s).
  async function toWav(file) {
    if (file.size > 15 * 1024 * 1024) throw new Error('That file is too big (max 15 MB before trimming).');
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    let buf;
    try { buf = await ctx.decodeAudioData(await file.arrayBuffer()); } catch { throw new Error("Couldn't read that audio file. Try mp3, wav or ogg."); } finally { ctx.close(); }
    const ch = buf.getChannelData(0); let i0 = 0; while (i0 < ch.length && Math.abs(ch[i0]) < 0.02) i0++;
    const start = i0 / buf.sampleRate, dur = Math.min(1.5, Math.max(0.05, buf.duration - start)), rate = 22050;
    const off = new OfflineAudioContext(1, Math.ceil(dur * rate), rate);
    const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start(0, start, dur);
    const out = (await off.startRendering()).getChannelData(0);
    const fade = Math.min(out.length, Math.floor(rate * 0.03)); for (let k = 0; k < fade; k++) out[out.length - 1 - k] *= k / fade;
    const wav = new DataView(new ArrayBuffer(44 + out.length * 2));
    const str = (o, t) => [...t].forEach((c, k) => wav.setUint8(o + k, c.charCodeAt(0)));
    str(0, 'RIFF'); wav.setUint32(4, 36 + out.length * 2, true); str(8, 'WAVE'); str(12, 'fmt '); wav.setUint32(16, 16, true);
    wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); wav.setUint32(24, rate, true); wav.setUint32(28, rate * 2, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true);
    str(36, 'data'); wav.setUint32(40, out.length * 2, true);
    for (let k = 0; k < out.length; k++) wav.setInt16(44 + k * 2, Math.max(-1, Math.min(1, out[k])) * 0x7fff, true);
    return { blob: new Blob([wav.buffer], { type: 'audio/wav' }), secs: dur };
  }
  async function uploadClip(file) {
    const { blob } = await toWav(file);
    const r = await fetch('/api/sfx', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: blob });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Upload failed.');
    return j.src;
  }

  function drawSfx(app) {
    const box = app.querySelector('#sfxBox'); if (!S.sfx) { box.innerHTML = '<p class="muted small">Your fighter uses the default sounds.</p>'; return; }
    box.innerHTML = '<p class="muted small">Use the synth, or 📁 upload your own clip (any audio file; we keep the first 1.5 s). Only upload sounds you made or have the right to use. Players can report sounds, and moderators remove ones that break the rules.</p>' + SFX.map(([k, label]) => { const v = S.sfx[k];
      if (v.wave === 'upload') return `<div class="sfx-row" data-s="${k}"><b>${label}</b> <span class="tag">🎵 your clip</span>
        <div class="row tight"><button class="btn btn-ghost btn-sm" data-play>▶</button><label class="btn btn-ghost btn-sm">📁 Replace<input type="file" accept="audio/*" data-up hidden></label><button class="btn btn-ghost btn-sm" data-synth>Use synth</button></div>
        <label class="small">Volume <input type="range" data-p="vol" min="0.05" max="1" step="0.05" value="${v.vol}"></label></div>`;
      return `<div class="sfx-row" data-s="${k}"><b>${label}</b>
      <div class="row tight"><label class="btn btn-ghost btn-sm" title="Upload a sound">📁<input type="file" accept="audio/*" data-up hidden></label><select data-p="wave">${['square', 'sawtooth', 'triangle', 'sine', 'noise'].map((w) => `<option ${w === v.wave ? 'selected' : ''}>${w}</option>`).join('')}</select><button class="btn btn-ghost btn-sm" data-play>▶</button><button class="btn btn-ghost btn-sm" data-rand>🎲</button></div>
      <label class="small">Pitch start <input type="range" data-p="from" min="40" max="2000" value="${v.from}"></label>
      <label class="small">Pitch end <input type="range" data-p="to" min="40" max="2000" value="${v.to}"></label>
      <label class="small">Length <input type="range" data-p="len" min="0.03" max="0.8" step="0.01" value="${v.len}"></label></div>`; }).join('');
    box.querySelectorAll('.sfx-row').forEach((row) => {
      const k = row.dataset.s;
      row.querySelectorAll('[data-p]').forEach((inp) => inp.oninput = () => { S.sfx[k][inp.dataset.p] = inp.dataset.p === 'wave' ? inp.value : Number(inp.value); saveWip(); });
      row.querySelector('[data-play]').onclick = () => Sound.play(S.sfx[k]);
      row.querySelector('[data-up]').onchange = async (e) => {
        const f = e.target.files[0]; if (!f) return;
        const err = app.querySelector('#edErr'); err.textContent = 'Converting and uploading…';
        try { const src = await uploadClip(f); S.sfx[k] = { wave: 'upload', src, vol: 0.8 }; err.textContent = ''; saveWip(); drawSfx(app); Sound.play(S.sfx[k]); }
        catch (x) { Sound.wrong(); err.textContent = x.message; }
      };
      if (row.querySelector('[data-synth]')) { row.querySelector('[data-synth]').onclick = () => { S.sfx[k] = { ...SFX_DEFAULT[k] }; saveWip(); drawSfx(app); }; return; }
      row.querySelector('[data-rand]').onclick = () => {
        S.sfx[k] = { wave: ['square', 'sawtooth', 'triangle', 'noise'][Math.floor(Math.random() * 4)], from: 100 + Math.random() * 1500, to: 60 + Math.random() * 1500, len: 0.05 + Math.random() * 0.4, vol: 0.6 };
        drawSfx(app); Sound.play(S.sfx[k]); saveWip();
      };
    });
  }

  async function save(app) {
    const A = window.App, err = app.querySelector('#edErr');
    const data = exportData(), missing = ANIMS.filter(([a, req]) => req && !data.frames[a]).map(([a]) => a);
    if (missing.length) { Sound.wrong(); err.textContent = `Draw these first: ${missing.join(', ')}.`; return; }
    if ((S.name || '').trim().length < 2) { Sound.wrong(); err.textContent = 'Give your fighter a name.'; return; }
    try {
      if (S.id) { const r = await A.api(`/fskins/${S.id}`, { method: 'PUT', body: { name: S.name, data } }); A.toast(r.fee ? `💾 Saved (🪙 ${r.fee} for sounds).` : '💾 Draft saved.'); Sound.select(); }
      else {
        const fee = S.fees.pixel + (data.sfx ? S.fees.sfx : 0);
        if (!confirm(`Save "${S.name}" as your skin for 🪙 ${fee}? You can keep editing it for free until you publish.`)) return;
        const r = await A.api('/fskins', { body: { kind: 'pixel', name: S.name, data } });
        try { localStorage.removeItem(WIP); } catch {}
        Sound.levelUp(); A.burst(); A.toast('🎉 Your fighter is saved and equipped!');
        location.hash = '#/editor/' + r.id; return;
      }
      A.refreshMe();
    } catch (e) { Sound.wrong(); err.textContent = e.message; }
  }

  function publish(app) {
    const A = window.App;
    const box = A.modal(`<h2>🚀 Publish "${Render.esc(S.name)}"</h2>
      <p>Set a price. Other players buy it with tokens, and <b>you earn ${Math.round(S.royalty * 100)}% of every sale</b>. You keep owning it too.</p>
      <label>Price <input type="range" id="pr" min="${S.priceMin}" max="${S.priceMax}" step="5" value="100"> <b id="prV">🪙 100</b></label>
      <p class="muted small">You earn <b id="prE">🪙 ${Math.floor(100 * S.royalty)}</b> per sale.</p>
      <div class="fb bad"><b>⚠️ Publishing is permanent.</b> After this you can't edit or change the drawing, name or sounds, so buyers get exactly what they paid for. Save your latest changes first.</div>
      <div class="row"><button class="btn btn-ghost" data-close>Not yet</button><button class="btn btn-primary" id="doPub">Publish for 🪙 100</button></div>`);
    const pr = box.querySelector('#pr');
    pr.oninput = () => { box.querySelector('#prV').textContent = `🪙 ${pr.value}`; box.querySelector('#prE').textContent = `🪙 ${Math.floor(pr.value * S.royalty)}`; box.querySelector('#doPub').textContent = `Publish for 🪙 ${pr.value}`; };
    box.querySelector('#doPub').onclick = async () => {
      try { await A.api(`/fskins/${S.id}`, { method: 'PUT', body: { name: S.name, data: exportData() } }); await A.api(`/fskins/${S.id}/publish`, { body: { price: Number(pr.value) } }); box.remove(); Sound.complete(); A.burst(); A.toast('🚀 Published! It\'s in the marketplace now.'); location.hash = '#/locker'; }
      catch (e) { Sound.wrong(); A.toast(e.message, 'bad'); }
    };
  }

  return { open };
})();
