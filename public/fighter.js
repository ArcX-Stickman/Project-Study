// Brawler renderer: pixel fighters drawn from a skin recipe + pose skeletons, a 16-bit style stage,
// hit sparks, energy blasts, super beams with cut-ins, HUD and announcer text.
// All art is original and generated in code at a low resolution (256×144), then scaled up crisply.
const Fighter = (() => {
  const SW = 256, SH = 144, FLOOR = 128;
  const K = '#1b1a2e';

  const shade = (hex, amt) => {
    if (!hex) return hex;
    const n = parseInt(hex.slice(1), 16);
    const ch = (v) => Math.max(0, Math.min(255, Math.round(v + amt * (amt > 0 ? 255 - v : v))));
    return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => ch(v).toString(16).padStart(2, '0')).join('');
  };

  // chunky pixel "brush" line
  function line(x, x0, y0, x1, y1, w, col) {
    x.fillStyle = col;
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= n; i++) {
      const px = Math.round(x0 + (x1 - x0) * i / n - w / 2), py = Math.round(y0 + (y1 - y0) * i / n - w / 2);
      x.fillRect(px, py, w, w);
    }
  }
  const limb = (x, a, b, w, col) => { line(x, a[0], a[1], b[0], b[1], w + 2, K); line(x, a[0], a[1], b[0], b[1], w, col); };
  const blob = (x, cx, cy, w, h, col) => { x.fillStyle = K; x.fillRect(Math.round(cx - w / 2) - 1, Math.round(cy - h / 2) - 1, w + 2, h + 2); x.fillStyle = col; x.fillRect(Math.round(cx - w / 2), Math.round(cy - h / 2), w, h); };

  // ---------- poses (facing right, feet at 0,0, y up is negative) ----------
  const BASE = { hip: [0, -22], neck: [1, -38], head: [2, -45], fsh: [3, -36], fel: [9, -30], fha: [13, -35], bsh: [-1, -36], bel: [-4, -29], bha: [3, -31], fkn: [7, -11], fft: [10, 0], bkn: [-5, -11], bft: [-9, 0] };
  const P = (o) => ({ ...BASE, ...o });
  function pose(state, t, y) {
    const bob = Math.floor(t / 8) % 2;
    switch (state) {
      case 'walk': {
        const f = Math.floor(t / 5) % 2;
        return f ? P({ fkn: [9, -12], fft: [13, 0], bkn: [-2, -11], bft: [-4, 0] }) : P({ fkn: [4, -12], fft: [5, 0], bkn: [-7, -10], bft: [-12, 0], neck: [2, -38], head: [3, -45] });
      }
      case 'punch':
        if (t < 3) return P({ fel: [6, -31], fha: [5, -35] });
        if (t < 7) return P({ neck: [4, -37], head: [5, -44], fsh: [5, -35], fel: [15, -35], fha: [24, -36], bel: [-5, -28], bha: [-1, -27] });
        return P({ fel: [11, -33], fha: [17, -35] });
      case 'kick':
        if (t < 5) return P({ fkn: [10, -20], fft: [6, -11], neck: [-1, -38], head: [-1, -45] });
        if (t < 10) return P({ neck: [-4, -37], head: [-5, -44], fsh: [-2, -36], bsh: [-6, -36], fel: [3, -31], fha: [6, -36], bel: [-10, -30], bha: [-6, -34], hip: [-1, -23], fkn: [12, -25], fft: [28, -29], bkn: [-4, -11], bft: [-6, 0] });
        return P({ fkn: [9, -16], fft: [10, -6] });
      case 'air':
        return P({ fkn: [10, -17], fft: [24, -12], bkn: [-1, -15], bft: [-6, -7], fel: [8, -33], fha: [14, -37] });
      case 'jump':
        return P({ fkn: [8, -17], fft: [4, -8], bkn: [-2, -15], bft: [-7, -7], fel: [8, -34], fha: [11, -40], bel: [-6, -32], bha: [-8, -38] });
      case 'block': case 'blockstun':
        return P({ neck: [-1, -38], head: [-1, -45], fel: [8, -32], fha: [9, -41], bel: [7, -28], bha: [12, -34], fkn: [8, -10], fft: [12, 0], bkn: [-6, -10], bft: [-11, 0] });
      case 'hit':
        return P({ neck: [-5, -36], head: [-7, -43], fsh: [-3, -35], bsh: [-7, -35], fel: [-1, -40], fha: [2, -45], bel: [-12, -38], bha: [-14, -44], hip: [-2, -22], fkn: [6, -11], fft: [9, 0] });
      case 'blast':
        if (t < 8) return P({ neck: [-1, -37], head: [-1, -44], fel: [-3, -27], fha: [-9, -25], bel: [-6, -27], bha: [-10, -27], fkn: [8, -10], fft: [13, 0], bkn: [-7, -10], bft: [-12, 0] });
        return P({ neck: [3, -37], head: [4, -44], fel: [11, -31], fha: [18, -31], bel: [9, -28], bha: [17, -27] });
      case 'super':
        if (t < 16) return P({ hip: [0, -19], neck: [0, -34], head: [0, -41], fsh: [2, -32], bsh: [-2, -32], fel: [-3, -25], fha: [-9, -21], bel: [-6, -25], bha: [-11, -22], fkn: [9, -9], fft: [13, 0], bkn: [-8, -9], bft: [-13, 0] });
        return P({ neck: [4, -37], head: [5, -44], fel: [12, -33], fha: [20, -32], bel: [10, -29], bha: [19, -28], fkn: [9, -10], fft: [14, 0], bkn: [-8, -10], bft: [-14, 0] });
      case 'ko':
        if (y > 2) return P({ neck: [-8, -30], head: [-12, -34], fel: [-4, -38], fha: [0, -42], bel: [-12, -36], bha: [-16, -40], fkn: [8, -18], fft: [14, -22], bkn: [4, -14], bft: [10, -14] });
        return { hip: [0, -4], neck: [-14, -5], head: [-21, -6], fsh: [-12, -6], fel: [-8, -2], fha: [-3, -1], bsh: [-13, -5], bel: [-17, -2], bha: [-22, -1], fkn: [8, -6], fft: [16, -2], bkn: [7, -3], bft: [15, -1], lying: true };
      case 'upper':
        if (t < 3) return P({ hip: [0, -18], neck: [1, -33], head: [2, -40], fsh: [3, -31], bsh: [-1, -31], fel: [6, -24], fha: [8, -20], fkn: [9, -9], fft: [12, 0], bkn: [-7, -9], bft: [-11, 0] });
        return P({ hip: [1, -24], neck: [3, -40], head: [4, -47], fsh: [5, -38], fel: [9, -47], fha: [10, -58], bel: [-5, -32], bha: [-1, -30], fkn: [6, -13], fft: [7, 0], bkn: [-3, -12], bft: [-8, 0] });
      case 'sweep':
        return P({ hip: [0, -12], neck: [-3, -26], head: [-4, -33], fsh: [-1, -25], bsh: [-5, -25], fel: [3, -15], fha: [6, -6], bel: [-8, -16], bha: [-11, -7], fkn: [12, -7], fft: [27, -2], bkn: [-6, -6], bft: [-4, 0] });
      case 'rush':
        return P({ hip: [2, -22], neck: [8, -35], head: [10, -41], fsh: [9, -34], fel: [18, -35], fha: [27, -35], bel: [0, -28], bha: [-6, -26], fkn: [10, -11], fft: [13, 0], bkn: [-6, -9], bft: [-13, -1] });
      case 'tele': case 'getup':
        return pose('super', 0, 0);
      case 'dizzy': {
        const w = Math.floor(t / 6) % 2 ? 2 : -2;
        return P({ neck: [w, -36], head: [w * 1.5, -43], fel: [5, -27], fha: [6, -20], bel: [-4, -27], bha: [-3, -20] });
      }
      case 'launched':
        return pose('hit', 0, 0);
      case 'down':
        return pose('ko', 0, 0);
      case 'clash':
        return pose('super', 30, 0);
      case 'win':
        return P({ fel: [6, -45], fha: [7, -54], bel: [-5, -29], bha: [0, -27], neck: [1, -39], head: [2, -46] });
      default:
        return bob ? P({ neck: [1, -37], head: [2, -44], fsh: [3, -35], bsh: [-1, -35], fel: [9, -29], fha: [13, -34], bel: [-4, -28], bha: [3, -30] }) : P({});
    }
  }

  // ---------- one fighter ----------
  function hair(x, s, hx, hy, dir) {
    const c = s.colors.hair, d = shade(c, -0.3);
    const fill = (pts, col) => pts.forEach(([a, b, w, h]) => { x.fillStyle = col; x.fillRect(hx + (dir > 0 ? a : -a - w + 1), hy + b, w, h); });
    const outline = (pts) => fill(pts.map(([a, b, w, h]) => [a - 1, b - 1, w + 2, h + 2]), K);
    let parts = [];
    if (s.hair === 'spiky') parts = [[-5, -5, 10, 4], [-4, -8, 3, 4], [0, -10, 3, 6], [3, -8, 3, 4], [-7, -6, 3, 3], [-8, -3, 3, 5], [-7, 0, 2, 3], [5, -5, 2, 2]];
    if (s.hair === 'short') parts = [[-5, -5, 10, 3], [-6, -3, 3, 5], [4, -4, 2, 2]];
    if (s.hair === 'long') parts = [[-5, -5, 10, 3], [-7, -3, 4, 13], [-5, 8, 3, 4], [4, -4, 2, 3]];
    if (s.hair === 'ponytail') parts = [[-5, -5, 10, 3], [-6, -3, 3, 4], [-9, -2, 3, 3], [-11, 1, 3, 5], [-12, 5, 2, 3]];
    if (s.hair === 'mohawk') parts = [[-2, -10, 4, 7], [-5, -7, 3, 3], [-6, -4, 2, 3]];
    if (!parts.length) return;
    outline(parts); fill(parts, c); fill(parts.filter((_, i) => i % 3 === 1), d);
  }

  // ---------- custom pixel-sprite skins (drawn in the Sprite Editor) ----------
  const PX = 56;
  const FALLBACK = {
    idle: ['idle'], walk: ['walk', 'idle'], punch: ['punch'], rush: ['punch'], upper: ['punch'], air: ['kick', 'punch'],
    kick: ['kick'], sweep: ['kick'], jump: ['jump', 'idle'], block: ['block', 'idle'], blockstun: ['block', 'hurt'],
    hit: ['hurt'], launched: ['hurt'], dizzy: ['hurt'], down: ['ko', 'hurt'], ko: ['ko', 'hurt'], getup: ['idle'],
    blast: ['blast', 'punch'], tele: ['blast', 'idle'], super: ['super', 'blast', 'punch'], clash: ['super', 'blast', 'punch'], win: ['win', 'idle'],
  };
  const frameCache = new WeakMap();
  function frameImg(d, anim, i) {
    let m = frameCache.get(d); if (!m) { m = new Map(); frameCache.set(d, m); }
    const key = anim + i; if (m.has(key)) return m.get(key);
    const str = d.frames[anim][i], c = document.createElement('canvas'); c.width = c.height = PX;
    const x = c.getContext('2d');
    for (let k = 0; k < str.length; k++) { const ch = str[k]; if (ch === '.') continue; x.fillStyle = d.pal[parseInt(ch, 16)]; x.fillRect(k % PX, Math.floor(k / PX), 1, 1); }
    m.set(key, c); return c;
  }
  function pickFrame(d, state, t) {
    for (const a of FALLBACK[state] || ['idle']) {
      const list = d.frames?.[a]; if (!list?.length) continue;
      const loop = ['idle', 'walk', 'dizzy', 'win', 'block'].includes(state);
      const i = loop ? Math.floor(t / 8) % list.length : Math.min(list.length - 1, Math.floor(t / 4));
      return { img: frameImg(d, a, i), anim: a };
    }
    return null;
  }
  function drawPixelSkin(x, f, d, t) {
    const fr = pickFrame(d, f.state, f.t || 0); if (!fr) return;
    const ox = Math.round(f.x), oy = Math.round(FLOOR - (f.y || 0)), dir = f.face || 1;
    x.fillStyle = '#0005'; x.fillRect(ox - 10, FLOOR - 1, 20, 2);
    x.save(); x.translate(ox, oy);
    if (dir < 0) x.scale(-1, 1);
    // lying down without a KO drawing: tip the hurt frame over
    if ((f.state === 'down' || f.state === 'ko') && fr.anim === 'hurt' && (f.y || 0) < 2) { x.rotate(-Math.PI / 2); x.translate(-6, 0); }
    x.drawImage(fr.img, -PX / 2, -PX + 1);
    x.restore();
  }

  function drawFighter(x, f, skin, t, opts = {}) {
    const s = skin?.data || skin || {};
    if (s.kind === 'pixel') return drawPixelSkin(x, f, s, t);
    const C = s.colors || {};
    if (!C.skin) return;
    const dir = f.face || 1, ox = Math.round(f.x), oy = Math.round(FLOOR - (f.y || 0));
    const p = pose(f.state, f.t || 0, f.y || 0);
    const J = (k) => [ox + p[k][0] * dir, oy + p[k][1]];
    const back = (col) => shade(col, -0.25);
    const sleeve = s.outfit === 'tank' ? C.skin : C.top;
    const shoe = s.outfit === 'gi' ? C.skin : K;
    x.save();
    if (opts.flash) x.globalAlpha = 0.5;
    // shadow
    x.fillStyle = '#0005'; x.fillRect(ox - 10, FLOOR - 1, 20, 2);
    // back limbs
    limb(x, J('bsh'), J('bel'), 4, back(sleeve)); limb(x, J('bel'), J('bha'), 4, back(s.outfit === 'jacket' ? C.top : C.skin));
    blob(x, ...J('bha'), 4, 4, back(C.skin));
    limb(x, J('hip'), J('bkn'), 5, back(C.pants)); limb(x, J('bkn'), J('bft'), 5, back(C.pants));
    blob(x, J('bft')[0] + dir * 2, J('bft')[1] - 1, 6, 3, back(shoe));
    // torso
    limb(x, J('hip'), J('neck'), 9, C.top);
    const hip = J('hip');
    x.fillStyle = K; x.fillRect(hip[0] - 5, hip[1] - 2, 11, 4); x.fillStyle = C.belt; x.fillRect(hip[0] - 4, hip[1] - 1, 9, 2);
    if (s.outfit === 'gi') { const n = J('neck'); x.fillStyle = C.skin; x.fillRect(n[0] - 1, n[1] + 1, 3, 4); }
    if (s.outfit === 'jacket') { const n = J('neck'); x.fillStyle = shade(C.top, 0.35); x.fillRect(n[0] - 3, n[1], 6, 2); }
    // front leg
    limb(x, J('hip'), J('fkn'), 5, C.pants); limb(x, J('fkn'), J('fft'), 5, C.pants);
    blob(x, J('fft')[0] + dir * 2, J('fft')[1] - 1, 6, 3, shoe);
    // head
    const [hx, hy] = J('head');
    blob(x, hx, hy, 9, 9, C.skin);
    x.fillStyle = C.eyes || K; x.fillRect(hx + dir * 2 - (dir < 0 ? 1 : 0), hy - 1, 1, 2);
    x.fillStyle = shade(C.skin, -0.2); x.fillRect(hx - 4, hy + 3, 9, 1);
    hair(x, s, hx, hy, dir);
    if (C.band) { x.fillStyle = C.band; x.fillRect(hx - 5, hy - 3, 10, 2); const tail = Math.floor((t || 0) / 6) % 2; x.fillRect(hx - dir * 6 - (dir > 0 ? 3 : 0), hy - 3 + tail, 4, 2); }
    // front arm
    limb(x, J('fsh'), J('fel'), 4, sleeve); limb(x, J('fel'), J('fha'), 4, s.outfit === 'jacket' ? C.top : C.skin);
    blob(x, ...J('fha'), 4, 4, C.skin);
    x.restore();
  }

  // ---------- stage ----------
  function drawStage(x, t, theme = 0) {
    const themes = [
      { sky: ['#2b1d5c', '#5c2a6e', '#a04a6a', '#e08a4a', '#f6c36b'], far: '#3d2a5a', mid: '#2a1a40', floor: ['#5a4632', '#4a3828'], sun: '#ffe29a' },
      { sky: ['#0d2346', '#1f4a86', '#3f86b0', '#7fc0dc', '#c8ecf7'], far: '#4d7a9a', mid: '#2f5070', floor: ['#6a6a7a', '#585868'], sun: '#ffffff' },
    ];
    const T = themes[theme % themes.length];
    const bh = 18;
    T.sky.forEach((c, i) => { x.fillStyle = c; x.fillRect(0, i * bh, SW, bh + 1); });
    for (let i = 1; i < T.sky.length; i++) { x.fillStyle = T.sky[i]; for (let k = 0; k < SW; k += 2) x.fillRect(k + (i % 2), i * bh - 1, 1, 1); }
    x.fillStyle = T.sky[T.sky.length - 1]; x.fillRect(0, T.sky.length * bh, SW, SH);
    // sun
    x.fillStyle = T.sun; for (let j = -9; j <= 9; j++) for (let i = -9; i <= 9; i++) if (i * i + j * j <= 81) x.fillRect(196 + i, 30 + j, 1, 1);
    // clouds
    x.fillStyle = '#ffffff44';
    for (let k = 0; k < 4; k++) { const cx = ((k * 83 - t * 0.15) % (SW + 60) + SW + 60) % (SW + 60) - 40; x.fillRect(Math.round(cx), 14 + k * 9, 30, 3); x.fillRect(Math.round(cx) + 5, 12 + k * 9, 18, 2); }
    // far mountains
    x.fillStyle = T.far; for (let i = 0; i < SW; i++) { const h = 70 + Math.round(Math.sin(i * 0.05) * 8 + Math.sin(i * 0.13) * 4); x.fillRect(i, h, 1, SH - h); }
    // temple silhouettes
    x.fillStyle = T.mid;
    const pag = (cx, base, lv) => { for (let l = 0; l < lv; l++) { const w = 26 - l * 6, y = base - l * 9; x.fillRect(cx - w / 2, y - 3, w, 3); x.fillRect(cx - w / 2 + 3, y, w - 6, 6); } x.fillRect(cx - 1, base - lv * 9 - 6, 2, 6); };
    pag(40, 96, 3); pag(222, 98, 2); x.fillRect(0, 100, SW, 12);
    // floor with perspective lines
    x.fillStyle = T.floor[0]; x.fillRect(0, 108, SW, SH - 108);
    for (let r = 0; r < 4; r++) { x.fillStyle = T.floor[r % 2]; x.fillRect(0, 108 + r * 9 - (r > 0 ? r : 0), SW, 4); }
    x.fillStyle = '#0003';
    for (let i = -8; i <= 8; i++) line(x, SW / 2 + i * 14, 108, SW / 2 + i * 34, SH, 1, '#0002');
  }

  const auraOf = (skin) => skin?.data?.colors?.aura || skin?.data?.pal?.[1] || '#5fd3e8';

  // ---------- effects ----------
  function makeRenderer(canvas, { onEvent } = {}) {
    canvas.width = SW; canvas.height = SH;
    const x = canvas.getContext('2d'); x.imageSmoothingEnabled = false;
    const st = { snap: null, disp: [null, null], fx: [], shake: 0, flash: 0, cut: null, ann: null, skins: [null, null], names: ['', ''], theme: 0, trailHp: [1, 1], t: 0, raf: 0 };

    function addFx(e) {
      if (e.type === 'hit') {
        const big = e.kind === 'super' || e.kind === 'blast' || e.power >= 65;
        st.fx.push({ k: 'spark', x: e.x, y: FLOOR - e.y, t: 0, big, col: e.kind === 'super' ? '#ffffff' : '#ffe14d' });
        st.shake = Math.max(st.shake, big ? 6 : 3);
        if (e.combo >= 2) st.fx.push({ k: 'text', x: e.x, y: FLOOR - e.y - 26, t: 0, text: `${e.combo} HIT`, col: '#ffe14d' });
      }
      if (e.type === 'block') st.fx.push({ k: 'spark', x: e.x, y: FLOOR - e.y, t: 0, big: false, col: '#5fd3e8' });
      if (e.type === 'land') st.fx.push({ k: 'dust', x: e.x, y: FLOOR, t: 0 });
      if (e.type === 'clash') { st.fx.push({ k: 'ring', x: e.x, y: FLOOR - e.y, t: 0 }); st.shake = 5; st.flash = 4; }
      if (e.type === 'super') { st.cut = { slot: e.slot, t: 0 }; st.flash = 3; }
      if (e.type === 'ko') { st.flash = 8; st.ann = { text: 'K.O.', t: 0, col: '#ff5f6d' }; st.shake = 8; }
      if (e.type === 'round') st.ann = { text: `ROUND ${e.round}`, t: 0, col: '#ffffff' };
      if (e.type === 'fight') st.ann = { text: 'FIGHT!', t: 0, col: '#ffe14d' };
      if (e.type === 'time') st.ann = { text: 'TIME!', t: 0, col: '#ffffff' };
      if (e.type === 'charge') { st.fx.push({ k: 'charge', slot: e.slot, t: 0 }); const d = st.disp[e.slot]; if (d) st.fx.push({ k: 'text', x: d.x, y: FLOOR - d.y - 58, t: 0, text: `+${e.amount} ENERGY`, col: e.hard ? '#ffd23f' : '#6ff5c8' }); }
      if (e.type === 'drain') { const d = st.disp[e.slot]; if (d) st.fx.push({ k: 'text', x: d.x, y: FLOOR - d.y - 58, t: 0, text: `${e.amount} ENERGY`, col: '#ff8a8a' }); }
      if (e.type === 'exhausted') { st.ann = { text: 'OPENING!', t: 0, col: '#ff5f6d', small: true }; st.shake = Math.max(st.shake, 4); const d = st.disp[e.slot]; if (d) st.fx.push({ k: 'text', x: d.x, y: FLOOR - d.y - 62, t: 0, text: 'EXHAUSTED!', col: '#ff5f6d' }); }
      if (e.type === 'recover') { const d = st.disp[e.slot]; if (d) st.fx.push({ k: 'text', x: d.x, y: FLOOR - d.y - 62, t: 0, text: 'RECOVERED!', col: '#6ff5c8' }); }
      if (e.type === 'teleport') { const d = st.disp[e.slot]; st.fx.push({ k: 'after', x: d ? d.x : e.x, t: 0, slot: e.slot }); st.fx.push({ k: 'ring', x: e.x, y: FLOOR - 26, t: 0 }); if (d) d.x = e.x; }
      if (e.type === 'wall') { st.shake = 9; st.flash = 2; st.fx.push({ k: 'spark', x: e.x < 128 ? 8 : 248, y: FLOOR - 30, t: 0, big: true, col: '#ffffff' }); st.fx.push({ k: 'text', x: e.x, y: FLOOR - 70, t: 0, text: 'WALL BOUNCE!', col: '#ffd23f' }); }
      if (e.type === 'down') { st.shake = Math.max(st.shake, 4); st.fx.push({ k: 'dust', x: e.x, y: FLOOR, t: 0 }); }
      if (e.type === 'clash-start') { st.ann = { text: 'MASH P!', t: 0, col: '#ffd23f', small: true }; st.flash = 4; }
      if (e.type === 'clash-end') { st.flash = 8; st.shake = 10; }
      if (e.type === 'cancel') { st.fx.push({ k: 'ring', x: e.x, y: FLOOR - e.y, t: 0 }); st.shake = 5; }
      onEvent?.(e);
    }

    function update(snap) {
      st.snap = snap;
      snap.f.forEach((f, i) => {
        const d = st.disp[i];
        if (!d || Math.abs(d.x - f.x) > 40) st.disp[i] = { ...f };
        else Object.assign(d, { ...f, x: d.x, y: d.y, tx: f.x, ty: f.y });
      });
      for (const e of snap.e || []) addFx(e);
    }

    function drawShot(s, col) {
      const fl = Math.floor(st.t / 3) % 2, X = Math.round(s.x), Y = Math.round(FLOOR - s.y);
      for (let i = 1; i <= 4; i++) { x.fillStyle = col + '55'; x.fillRect(X - Math.sign(s.vx || (s.o ? -1 : 1)) * i * 5 - 2, Y - 2, 4, 4); }
      x.fillStyle = col; x.fillRect(X - 6 - fl, Y - 6 - fl, 12 + fl * 2, 12 + fl * 2);
      x.fillStyle = '#ffffff'; x.fillRect(X - 3, Y - 3, 6, 6);
      x.fillStyle = K; x.fillRect(X - 7 - fl, Y - 7 - fl, 1, 14 + fl * 2);
    }

    function hud(snap) {
      const bw = 100, by = 6;
      snap.f.forEach((f, i) => {
        st.trailHp[i] += (f.hp - st.trailHp[i]) * 0.04;
        const left = i === 0, bx = left ? 6 : SW - 6 - bw;
        x.fillStyle = K; x.fillRect(bx - 1, by - 1, bw + 2, 9);
        x.fillStyle = '#a02a35'; x.fillRect(bx, by, bw, 7);
        x.fillStyle = '#ff9a6a'; const tw = Math.round(bw * st.trailHp[i]); x.fillRect(left ? bx + bw - tw : bx, by, tw, 7);
        x.fillStyle = f.hp > 0.3 ? '#ffd23f' : '#ff5f6d'; const hw = Math.round(bw * f.hp); x.fillRect(left ? bx + bw - hw : bx, by, hw, 7);
        x.fillStyle = '#fff8'; x.fillRect(left ? bx + bw - hw : bx, by, hw, 2);
        x.font = '6px PixelFont, monospace'; x.textBaseline = 'top'; x.fillStyle = '#fff';
        x.textAlign = left ? 'left' : 'right'; x.fillText((st.names[i] || '').toUpperCase().slice(0, 12), left ? bx : bx + bw, by + 10);
        for (let w = 0; w < 2; w++) { x.fillStyle = K; x.fillRect(left ? bx + bw - 6 - w * 7 : bx + 1 + w * 7, by + 10, 6, 6); x.fillStyle = w < f.w ? '#ffd23f' : '#4a4a5a'; x.fillRect(left ? bx + bw - 5 - w * 7 : bx + 2 + w * 7, by + 11, 4, 4); }
        // ENERGY (bottom): every move costs energy; answer questions to refill. Ticks mark blast (20) and super (60).
        const mx = left ? 6 : SW - 6 - 80, my = SH - 11;
        x.fillStyle = K; x.fillRect(mx - 1, my - 1, 82, 7);
        x.fillStyle = '#2a2540'; x.fillRect(mx, my, 80, 5);
        const sup = f.en >= 60, low = f.en < 10, pulse = Math.floor(st.t / 6) % 2;
        x.fillStyle = sup ? (pulse ? '#ffffff' : '#ffd23f') : low ? (pulse ? '#ff5f6d' : '#9e2335') : '#6ff5c8';
        const ew = Math.round(80 * f.en / 100); x.fillRect(left ? mx : mx + 80 - ew, my, ew, 5);
        x.fillStyle = K; [20, 60].forEach((v) => x.fillRect(left ? mx + Math.round(80 * v / 100) : mx + 80 - Math.round(80 * v / 100), my, 1, 5));
        x.fillStyle = low ? '#ff8a8a' : '#fff'; x.font = '5px PixelFont, monospace'; x.textAlign = left ? 'left' : 'right';
        x.fillText(sup ? `ENERGY ${f.en} · SUPER READY!` : low ? `ENERGY ${f.en} · LOW! ANSWER!` : `ENERGY ${f.en}`, left ? mx : mx + 80, my - 7);
      });
      // timer
      x.textAlign = 'center'; x.font = '10px PixelFont, monospace'; x.fillStyle = K; x.fillRect(SW / 2 - 11, 3, 22, 14);
      x.fillStyle = snap.c <= 10 ? '#ff5f6d' : '#ffd23f'; x.fillText(String(Math.max(0, snap.c)).padStart(2, '0'), SW / 2, 6);
    }

    function frame() {
      st.raf = requestAnimationFrame(frame);
      if (!canvas.isConnected) { cancelAnimationFrame(st.raf); return; }
      st.t++;
      const snap = st.snap; if (!snap) return;
      // smooth movement between 30 Hz server updates
      st.disp.forEach((d) => { if (d && d.tx != null) { d.x += (d.tx - d.x) * 0.5; d.y += (d.ty - d.y) * 0.5; } });
      x.save();
      if (st.shake > 0) { x.translate(Math.round((Math.random() - 0.5) * st.shake), Math.round((Math.random() - 0.5) * st.shake)); st.shake *= 0.85; if (st.shake < 0.5) st.shake = 0; }
      drawStage(x, st.t, st.theme);
      // auras for fighters charging, with full meter, or doing a super
      snap.f.forEach((f, i) => {
        const d = st.disp[i]; const skin = st.skins[i]; if (!d || !skin) return;
        const aura = auraOf(skin);
        if (f.en >= 60 || f.s === 'super' || f.s === 'blast' || f.s === 'clash') {
          for (let k = 0; k < 6; k++) { const ax = d.x + Math.round(Math.sin(st.t * 0.3 + k * 2) * 10), ay = FLOOR - d.y - ((st.t * 2 + k * 9) % 54); x.fillStyle = aura; x.fillRect(Math.round(ax), Math.round(ay), 2, 3); }
          x.globalAlpha = 0.25 + (Math.floor(st.t / 3) % 2) * 0.1; x.fillStyle = aura; x.fillRect(Math.round(d.x) - 12, FLOOR - Math.round(d.y) - 52, 24, 52); x.globalAlpha = 1;
        }
      });
      snap.f.forEach((f, i) => {
        const d = st.disp[i]; if (!d) return;
        if (f.s === 'tele' && f.t > 2 && f.t < 8 && st.t % 2) return; // teleport flicker
        drawFighter(x, { ...f, x: d.x, y: d.y, face: f.d, state: f.s, t: f.t }, st.skins[i], st.t);
        if (f.s === 'dizzy') for (let k = 0; k < 3; k++) { const ang = st.t * 0.2 + k * 2.1; x.fillStyle = '#ffd23f'; x.fillRect(Math.round(d.x + Math.cos(ang) * 9), Math.round(FLOOR - d.y - 54 + Math.sin(ang) * 3), 3, 3); }
      });
      // super beams
      snap.f.forEach((f, i) => {
        if (f.s !== 'super' || f.t < 16 || f.t > 38) return;
        const d = st.disp[i], col = auraOf(st.skins[i]), y0 = FLOOR - Math.round(d.y) - 30, x0 = Math.round(d.x) + f.d * 20;
        const w = f.d > 0 ? SW - x0 : x0, xs = f.d > 0 ? x0 : 0, th = 14 + (Math.floor(st.t / 2) % 2) * 3;
        x.fillStyle = col; x.fillRect(xs, y0 - th / 2, w, th);
        x.fillStyle = '#ffffff'; x.fillRect(xs, y0 - th / 4, w, th / 2);
        x.fillStyle = col + '88'; x.fillRect(xs, y0 - th, w, 2); x.fillRect(xs, y0 + th - 2, w, 2);
        for (let k = 0; k < 8; k++) { x.fillStyle = '#ffffffaa'; x.fillRect(xs + ((st.t * 9 + k * 37) % Math.max(1, w)), y0 - th / 2 - 4 + (k % 3) * 2, 6, 1); }
      });
      // energy blasts
      snap.sh.forEach((s) => drawShot({ ...s, vx: snap.f[s.o].d }, auraOf(st.skins[s.o])));
      // beam struggle: two beams meet; the meeting point moves toward whoever is mashing less
      if (snap.cl) {
        const [a, b] = st.disp, p = snap.cl.p, ratio = (p[0] + 1) / (p[0] + p[1] + 2);
        const meet = Math.round(a.x + 20 + (b.x - a.x - 40) * ratio), y0 = FLOOR - 30, th = 12 + (st.t % 4 < 2 ? 3 : 0);
        x.fillStyle = auraOf(st.skins[0]); x.fillRect(a.x + 20, y0 - th / 2, meet - a.x - 20, th);
        x.fillStyle = auraOf(st.skins[1]); x.fillRect(meet, y0 - th / 2, b.x - 20 - meet, th);
        x.fillStyle = '#ffffff'; x.fillRect(a.x + 20, y0 - th / 4, b.x - a.x - 40, th / 2);
        for (let k = 0; k < 10; k++) { const ang = (st.t * 0.4 + k) % 6.28, r = 6 + (st.t + k * 3) % 12; x.fillRect(Math.round(meet + Math.cos(ang) * r), Math.round(y0 + Math.sin(ang) * r), 3, 3); }
        x.font = '6px PixelFont, monospace'; x.textAlign = 'center'; x.fillStyle = '#fff'; x.fillText(`${p[0]}  vs  ${p[1]}`, SW / 2, 30);
        st.shake = Math.max(st.shake, 2);
      }
      // particles
      st.fx = st.fx.filter((p) => {
        p.t++;
        if (p.k === 'spark') {
          const r = (p.big ? 3 : 2) + p.t * (p.big ? 2 : 1.4);
          x.fillStyle = p.t < 3 ? '#ffffff' : p.col;
          for (let a = 0; a < 8; a++) { const ang = a * Math.PI / 4 + (p.big ? 0.4 : 0); x.fillRect(Math.round(p.x + Math.cos(ang) * r), Math.round(p.y + Math.sin(ang) * r), p.big ? 3 : 2, p.big ? 3 : 2); }
          if (p.t < 3) { x.fillRect(p.x - 3, p.y - 3, 6, 6); }
          return p.t < 9;
        }
        if (p.k === 'ring') { x.strokeStyle = '#ffffff'; x.lineWidth = 2; x.beginPath(); x.arc(p.x, p.y, p.t * 3, 0, 7); x.stroke(); return p.t < 12; }
        if (p.k === 'after') { x.globalAlpha = 0.5 - p.t * 0.04; drawFighter(x, { x: p.x, y: 0, face: 1, state: 'tele', t: 0 }, st.skins[p.slot], st.t); x.globalAlpha = 1; return p.t < 12; }
        if (p.k === 'dust') { x.fillStyle = '#d8c8a888'; x.fillRect(p.x - 6 - p.t, p.y - 2, 4, 2); x.fillRect(p.x + 3 + p.t, p.y - 2, 4, 2); return p.t < 10; }
        if (p.k === 'text') { x.font = '7px PixelFont, monospace'; x.textAlign = 'center'; x.fillStyle = K; x.fillText(p.text, p.x + 1, p.y - p.t * 0.6 + 1); x.fillStyle = p.col; x.fillText(p.text, p.x, p.y - p.t * 0.6); return p.t < 30; }
        if (p.k === 'charge') {
          const d = st.disp[p.slot]; if (!d) return false;
          x.strokeStyle = auraOf(st.skins[p.slot]); x.lineWidth = 2; x.beginPath(); x.arc(d.x, FLOOR - d.y - 26, 34 - p.t * 2, 0, 7); x.stroke();
          return p.t < 16;
        }
        return false;
      });
      hud(snap);
      // super cut-in: a band with speed lines and a big close-up of the fighter
      if (st.cut) {
        const c = st.cut; c.t++;
        const col = auraOf(st.skins[c.slot]);
        x.fillStyle = '#000a'; x.fillRect(0, 0, SW, SH);
        x.fillStyle = col; x.fillRect(0, 44, SW, 50);
        for (let k = 0; k < 14; k++) { x.fillStyle = '#ffffff66'; x.fillRect(((k * 47 - c.t * 18) % SW + SW) % SW, 46 + (k * 7) % 46, 30, 1); }
        x.save(); x.beginPath(); x.rect(0, 44, SW, 50); x.clip();
        // place the 2.4× close-up so the head and shoulders fill the band (head at y≈69)
        x.translate(c.slot === 0 ? 40 : SW - 40, 69 - (FLOOR - 45) * 2.4); x.scale(2.4, 2.4);
        drawFighter(x, { x: 0, y: 0, face: c.slot === 0 ? 1 : -1, state: 'super', t: 20 }, st.skins[c.slot], st.t);
        x.restore();
        x.font = '10px PixelFont, monospace'; x.textAlign = c.slot === 0 ? 'right' : 'left'; x.fillStyle = K;
        x.fillText('SUPER!', c.slot === 0 ? SW - 10 : 10, 62); x.fillStyle = '#ffffff'; x.fillText('SUPER!', c.slot === 0 ? SW - 11 : 9, 61);
        if (c.t > 26) st.cut = null;
      }
      if (st.ann) {
        const a = st.ann; a.t++;
        const sc = a.t < 6 ? 3 - a.t * 0.35 : 1;
        x.save(); x.translate(SW / 2, SH / 2 + (a.small ? 18 : -10)); x.scale(sc, sc);
        x.font = `${a.small ? 13 : 18}px PixelFont, monospace`; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillStyle = K; x.fillText(a.text, 2, 2); x.fillStyle = a.col; x.fillText(a.text, 0, 0);
        x.restore();
        if (a.t > (a.small ? 30 : 50)) st.ann = null;
      }
      if (st.flash > 0) { x.fillStyle = '#ffffff'; x.globalAlpha = Math.min(1, st.flash / 6); x.fillRect(0, 0, SW, SH); x.globalAlpha = 1; st.flash--; }
      x.restore();
    }
    st.raf = requestAnimationFrame(frame);
    return {
      update,
      setPlayers(names, skins) {
        st.names = names; st.skins = skins.map((k) => k && { ...k, data: JSON.parse(JSON.stringify(k.data)) });
        // Same skin on both sides? Give player 2 an alternate color, like classic fighting games.
        if (st.skins[1]?.data?.colors && JSON.stringify(skins[0]?.data) === JSON.stringify(skins[1]?.data)) Object.assign(st.skins[1].data.colors, { top: '#e23b4a', pants: '#9e2335', belt: '#1b1a2e', band: st.skins[1].data.colors.band ? '#f4f4f4' : '', aura: '#ff8a2a' });
      },
      setTheme(n) { st.theme = n; },
      skin(i) { return st.skins[i]; },
      stop() { cancelAnimationFrame(st.raf); },
    };
  }

  /** Small looping preview (title screen, locker, skin studio). */
  function preview(canvas, skinOrFn, { w = 64, h = 64, cycle = true, face = 1, scale = 1 } = {}) {
    canvas.width = w; canvas.height = h;
    const x = canvas.getContext('2d'); x.imageSmoothingEnabled = false;
    const states = cycle ? [['idle', 60], ['walk', 30], ['punch', 10], ['idle', 20], ['kick', 15], ['idle', 20], ['blast', 18], ['jump', 14], ['win', 40]] : [['idle', 60]];
    let si = 0, t = 0, raf;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (!canvas.isConnected) return cancelAnimationFrame(raf);
      if (++t >= states[si][1]) { t = 0; si = (si + 1) % states.length; }
      const skin = typeof skinOrFn === 'function' ? skinOrFn() : skinOrFn;
      x.clearRect(0, 0, w, h);
      x.save(); x.scale(scale, scale);
      x.translate(0, -(FLOOR - h / scale + 4));
      drawFighter(x, { x: w / scale / 2, y: states[si][0] === 'jump' ? 6 : 0, face, state: states[si][0], t }, skin, t);
      x.restore();
    };
    raf = requestAnimationFrame(loop);
  }

  return { makeRenderer, preview, drawFighter, drawStage, SW, SH };
})();
