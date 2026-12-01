// Custom character creator: turns any picture into a pixel-art hero, entirely inside the browser.
// Nothing is uploaded — the image is read locally and only the tiny pixel result is saved (localStorage).
const Creator = (() => {
  const OUTLINE = '#1b1a2e';
  const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

  /** Picture → { w, h, pal, px } pixel sprite. */
  function convert(img, { size = 24, colors = 10, removeBg = true, outline = true, flip = false } = {}) {
    // 1) Work on a small copy (fast, and smooths noise).
    const S = 128, k = S / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const w = Math.max(1, Math.round((img.naturalWidth || img.width) * k)), h = Math.max(1, Math.round((img.naturalHeight || img.height) * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(img, 0, 0, w, h);
    const d = cx.getImageData(0, 0, w, h).data;
    const opaque = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) opaque[i] = d[i * 4 + 3] > 60 ? 1 : 0;

    // 2) Remove the background: flood-fill inward from the edges through pixels close to the edge color.
    if (removeBg) {
      const border = [];
      for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
      for (let y = 0; y < h; y++) border.push(y * w, y * w + w - 1);
      const cols = border.filter((i) => opaque[i]).map((i) => [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]);
      if (cols.length) {
        const med = [0, 1, 2].map((ch) => cols.map((v) => v[ch]).sort((a, b) => a - b)[cols.length >> 1]);
        const tol = 48 ** 2, seen = new Uint8Array(w * h), stack = [];
        for (const i of border) if (opaque[i] && dist2([d[i * 4], d[i * 4 + 1], d[i * 4 + 2]], med) < tol) { stack.push(i); seen[i] = 1; }
        while (stack.length) {
          const i = stack.pop(); opaque[i] = 0;
          const x = i % w, y = (i / w) | 0;
          for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
            if (j < 0 || seen[j] || !opaque[j]) continue;
            seen[j] = 1;
            if (dist2([d[j * 4], d[j * 4 + 1], d[j * 4 + 2]], med) < tol) stack.push(j);
          }
        }
      }
    }

    // 3) Crop to the character.
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (opaque[y * w + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (x1 < 0) throw new Error('Nothing left after removing the background. Try turning "Remove background" off.');

    // 4) Shrink into the sprite grid (leaving 1px for the outline), averaging each block.
    const inner = size - 2, bw = x1 - x0 + 1, bh = y1 - y0 + 1, sc = Math.max(bw, bh) / inner;
    const tw = Math.max(1, Math.round(bw / sc)), th = Math.max(1, Math.round(bh / sc));
    const cells = [];
    for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) {
      let r = 0, g = 0, b = 0, n = 0, tot = 0;
      for (let y = Math.floor(y0 + ty * sc); y < Math.min(y1 + 1, Math.floor(y0 + (ty + 1) * sc)); y++)
        for (let x = Math.floor(x0 + tx * sc); x < Math.min(x1 + 1, Math.floor(x0 + (tx + 1) * sc)); x++) {
          tot++; const i = y * w + x; if (!opaque[i]) continue;
          r += d[i * 4]; g += d[i * 4 + 1]; b += d[i * 4 + 2]; n++;
        }
      cells.push(n && n / Math.max(1, tot) >= 0.45 ? boost([r / n, g / n, b / n]) : null);
    }

    // 5) Reduce to a small palette (k-means) — the key to a clean pixel-art look.
    const pts = cells.filter(Boolean);
    const pal = kmeans(pts, Math.min(colors, pts.length));
    const idx = cells.map((p) => (p ? nearest(pal, p) : -1));

    // 6) Place centered on the bottom of the grid, then outline the silhouette.
    const grid = new Array(size * size).fill(-1);
    const ox = Math.floor((size - tw) / 2), oy = size - 1 - th;
    for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) {
      const gx = flip ? ox + (tw - 1 - tx) : ox + tx;
      grid[(oy + ty) * size + gx] = idx[ty * tw + tx];
    }
    const hexPal = pal.map((p) => '#' + p.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''));
    let outIdx = -1;
    if (outline) {
      hexPal.push(OUTLINE); outIdx = hexPal.length - 1;
      const src = grid.slice();
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        if (src[y * size + x] !== -1) continue;
        const nb = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].some(([a, b]) => a >= 0 && b >= 0 && a < size && b < size && src[b * size + a] >= 0);
        if (nb) grid[y * size + x] = outIdx;
      }
    }
    return { w: size, h: size, pal: hexPal, px: grid.map((v) => (v < 0 ? '.' : v.toString(36))).join('') };
  }

  // A little extra saturation/contrast so colors pop at tiny sizes.
  function boost([r, g, b]) {
    const avg = (r + g + b) / 3, sat = 1.25, con = 1.08;
    return [r, g, b].map((v) => Math.max(0, Math.min(255, ((avg + (v - avg) * sat) - 128) * con + 128)));
  }
  function nearest(pal, p) { let bi = 0, bd = Infinity; pal.forEach((c, i) => { const dd = dist2(c, p); if (dd < bd) { bd = dd; bi = i; } }); return bi; }
  function kmeans(pts, k) {
    if (!pts.length) return [[0, 0, 0]];
    const cent = [pts[Math.floor(pts.length / 2)]]; // k-means++ style spread-out start
    while (cent.length < k) {
      let far = pts[0], fd = -1;
      for (const p of pts) { const dd = Math.min(...cent.map((c) => dist2(c, p))); if (dd > fd) { fd = dd; far = p; } }
      if (fd <= 0) break; cent.push(far);
    }
    for (let it = 0; it < 8; it++) {
      const sum = cent.map(() => [0, 0, 0, 0]);
      for (const p of pts) { const i = nearest(cent, p); sum[i][0] += p[0]; sum[i][1] += p[1]; sum[i][2] += p[2]; sum[i][3]++; }
      sum.forEach((s, i) => { if (s[3]) cent[i] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
    }
    return cent;
  }

  function draw(canvas, sp, scale) {
    canvas.width = sp.w * scale; canvas.height = sp.h * scale;
    const x = canvas.getContext('2d'); x.clearRect(0, 0, canvas.width, canvas.height);
    for (let j = 0; j < sp.h; j++) for (let i = 0; i < sp.w; i++) {
      const ch = sp.px[j * sp.w + i]; if (ch === '.') continue;
      x.fillStyle = sp.pal[parseInt(ch, 36)]; x.fillRect(i * scale, j * scale, scale, scale);
    }
  }

  /** Opens the creator. Calls onSave() after a character is saved. */
  function open(onSave) {
    const m = document.createElement('div'); m.className = 'modal-backdrop';
    m.innerHTML = `<div class="modal modal-wide pop-in creator">
      <h2>⭐ Create a character</h2>
      <p class="muted small">Pick any picture: a drawing, a photo, a favorite character. It becomes pixel art <b>in your browser only</b>. The picture is never uploaded, and the character is saved only on this device.</p>
      <label class="dropzone small-drop" id="cDrop"><input type="file" id="cFile" accept="image/*" hidden><div>🖼️ <u>Choose a picture</u></div></label>
      <div class="creator-body hidden" id="cBody">
        <div class="creator-preview"><div class="checker"><canvas id="cOut"></canvas></div><img id="cSrc" alt="Original picture"></div>
        <div class="creator-controls">
          <label>Size <select id="cSize"><option value="16">16 × 16 (chunky)</option><option value="24" selected>24 × 24</option><option value="32">32 × 32 (detailed)</option></select></label>
          <label>Colors <input type="range" id="cColors" min="4" max="16" value="10"><span id="cColN">10</span></label>
          <label class="check"><input type="checkbox" id="cBg" checked> Remove background</label>
          <label class="check"><input type="checkbox" id="cOutline" checked> Dark outline</label>
          <label class="check"><input type="checkbox" id="cFlip"> Flip to face right</label>
          <label>Name <input id="cName" maxlength="16" placeholder="Hero name"></label>
          <label>Fights like <select id="cCls"><option value="knight">🛡️ Knight (tough)</option><option value="mage">🧙 Mage (crits)</option><option value="ninja">🥷 Ninja (combos)</option></select></label>
        </div>
      </div>
      <div class="form-error" id="cErr"></div>
      <div class="row"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="cSave" disabled>Save character</button></div>
    </div>`;
    document.body.appendChild(m);
    m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-close]')) m.remove(); });
    const $ = (s) => m.querySelector(s);
    let img = null, result = null;
    const run = () => {
      if (!img) return;
      $('#cColN').textContent = $('#cColors').value;
      try {
        result = convert(img, { size: +$('#cSize').value, colors: +$('#cColors').value, removeBg: $('#cBg').checked, outline: $('#cOutline').checked, flip: $('#cFlip').checked });
        draw($('#cOut'), result, Math.floor(192 / result.w)); $('#cErr').textContent = ''; $('#cSave').disabled = false;
      } catch (e) { $('#cErr').textContent = e.message; $('#cSave').disabled = true; }
    };
    $('#cFile').onchange = () => {
      const f = $('#cFile').files[0]; if (!f) return;
      if (!/^image\//.test(f.type)) { $('#cErr').textContent = 'That is not an image.'; return; }
      const url = URL.createObjectURL(f); // local only — never sent anywhere
      img = new Image();
      img.onload = () => { $('#cSrc').src = url; $('#cBody').classList.remove('hidden'); if (!$('#cName').value) $('#cName').value = f.name.replace(/\.[^.]+$/, '').slice(0, 16); run(); Sound.select(); };
      img.onerror = () => { $('#cErr').textContent = 'Could not read that image.'; };
      img.src = url;
    };
    ['#cSize', '#cColors', '#cBg', '#cOutline', '#cFlip'].forEach((s) => $(s).addEventListener('input', run));
    $('#cSave').onclick = () => {
      if (!result) return;
      const list = Pixel.customs();
      if (list.length >= 8) { $('#cErr').textContent = 'You can keep up to 8 characters. Delete one in the Armory first.'; return; }
      const name = ($('#cName').value.trim() || 'Hero').slice(0, 16);
      const id = Date.now().toString(36);
      list.push({ id, name, cls: $('#cCls').value, ...result });
      if (!Pixel.saveCustoms(list)) { $('#cErr').textContent = 'Your browser storage is full or blocked (private mode?).'; return; }
      try { localStorage.setItem('ps-hero', 'custom:' + id); } catch {}
      Sound.levelUp(); m.remove(); onSave?.();
    };
  }

  return { open, convert };
})();
