// Admin panel (only the server owner): reports queue, shop moderation, player punishments, and a log.
const Admin = (() => {
  const A = () => window.App, esc = (s) => Render.esc(s ?? '');
  const $ = (s, r = document) => r.querySelector(s);
  let tab = 'reports', status = 'open';
  const when = (s) => new Date(s.replace(' ', 'T') + 'Z').toLocaleString();
  const statusChip = (k) => k.banned ? '<span class="chip bad">BANNED</span>' : !k.published ? '<span class="chip">draft</span>' : k.listed ? '<span class="chip ok">in shop</span>' : '<span class="chip warn">unlisted</span>';

  async function render(app) {
    if (!A().me()?.is_admin) { app.innerHTML = '<div class="page center"><div class="card"><h2>Admins only</h2></div></div>'; return; }
    app.innerHTML = `
      <div class="page admin">
        <a href="#/" class="back">← Title</a>
        <h1>🛡️ Admin</h1>
        <div class="tabs admin-tabs">${[['reports', '⚑ Reports'], ['shop', '🛒 Shop'], ['players', '👥 Players'], ['kids', '👪 Kids'], ['outbox', '📧 Outbox'], ['log', '📜 Log']].map(([k, l]) => `<button class="tab ${tab === k ? 'active' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>
        <div id="adminBody"><p class="muted">Loading…</p></div>
      </div>`;
    app.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { tab = b.dataset.tab; Sound.click(); render(app); });
    const body = $('#adminBody');
    if (tab === 'reports') await reports(body, app);
    if (tab === 'shop') await shop(body, app);
    if (tab === 'players') await players(body, app);
    if (tab === 'log') await logView(body);
    if (tab === 'kids') await kidsView(body, app);
    if (tab === 'outbox') await outboxView(body);
  }

  // ---------- reports ----------
  async function reports(body, app) {
    const r = await A().api(`/admin/reports?status=${status}`);
    body.innerHTML = `
      <div class="row tight admin-filter">${['open', 'resolved', 'dismissed'].map((s) => `<button class="btn btn-sm ${status === s ? 'btn-primary' : 'btn-ghost'}" data-st="${s}">${s}${s === 'open' ? ` (${r.openCount})` : ''}</button>`).join('')}</div>
      ${r.reports.length ? r.reports.map((x) => `
        <div class="card report">
          <div class="report-head"><span class="chip ${x.target_type === 'skin' ? 'warn' : 'bad'}">${x.target_type === 'skin' ? '🎨 Skin' : '👤 Player'}</span><b>${esc(x.reason)}</b>${x.sameTarget > 1 ? `<span class="chip bad">${x.sameTarget} reports</span>` : ''}<small class="muted">by ${esc(x.reporter)} · ${when(x.created_at)}</small></div>
          ${x.details ? `<p class="report-details">"${esc(x.details)}"</p>` : ''}
          <div class="report-target">
            ${x.skin ? `<canvas data-prev="${x.id}"></canvas><div><b>${esc(x.skin.name)}</b> ${statusChip(x.skin)}<br><small class="muted">by ${esc(x.target_user)} · ${x.skin.sales} sold · 🪙 ${x.skin.price}</small></div>` : `<div><b>${esc(x.target_user)}</b>${x.banned_until && x.banned_until > Date.now() ? ' <span class="chip bad">suspended</span>' : ''}</div>`}
          </div>
          ${status === 'open' ? `<div class="row tight">
            ${x.skin ? `<button class="btn btn-ghost btn-sm" data-sk="unlist" data-id="${x.skin.id}">Unlist</button><button class="btn btn-ghost btn-sm" data-sk="ban" data-id="${x.skin.id}">🚫 Ban skin</button><button class="btn btn-ghost btn-sm" data-sk="delete" data-id="${x.skin.id}">🗑️ Delete skin</button>` : ''}
            <button class="btn btn-primary btn-sm" data-punish="${x.target_user_id}" data-name="${esc(x.target_user)}" data-reason="${esc(x.reason)}">⚖️ Punish ${esc(x.target_user)}…</button>
            <button class="btn btn-ghost btn-sm" data-dismiss="${x.id}">Dismiss</button></div>` : `<small class="muted">Action: ${esc(x.action || x.status)}</small>`}
        </div>`).join('') : `<div class="empty">No ${status} reports. 🎉</div>`}`;
    r.reports.forEach((x) => { const c = body.querySelector(`[data-prev="${x.id}"]`); if (c && x.skin) Fighter.preview(c, x.skin.data, { w: 56, h: 64 }); });
    body.querySelectorAll('[data-st]').forEach((b) => b.onclick = () => { status = b.dataset.st; render(app); });
    body.querySelectorAll('[data-dismiss]').forEach((b) => b.onclick = async () => { await A().api(`/admin/reports/${b.dataset.dismiss}`, { body: { status: 'dismissed' } }); render(app); });
    wireSkinActions(body, app); wirePunish(body, app);
  }

  // ---------- shop ----------
  async function shop(body, app, q = '') {
    const r = await A().api(`/admin/skins?q=${encodeURIComponent(q)}`);
    body.innerHTML = `
      <div class="row"><input class="grow" id="skinQ" placeholder="Search skins or creators" value="${esc(q)}"><button class="btn btn-ghost" id="skinGo">Search</button></div>
      <div class="skin-grid admin-skins">${r.skins.map((k) => `
        <div class="skin-card ${k.banned ? 'locked' : ''}"><canvas data-prev="${k.id}"></canvas><b>${esc(k.name)}</b>${statusChip(k)}
          <small class="muted">by ${esc(k.creator)} · ${k.sales} sold · 🪙 ${k.price}${k.reports ? ` · <b class="req">${k.reports} reports</b>` : ''}</small>
          <div class="row tight">
            ${k.published && !k.banned ? (k.listed ? `<button class="btn btn-ghost btn-sm" data-sk="unlist" data-id="${k.id}">Unlist</button>` : `<button class="btn btn-ghost btn-sm" data-sk="relist" data-id="${k.id}">Relist</button>`) : ''}
            ${k.banned ? `<button class="btn btn-ghost btn-sm" data-sk="unban" data-id="${k.id}">Unban</button>` : `<button class="btn btn-ghost btn-sm" data-sk="ban" data-id="${k.id}">🚫 Ban</button>`}
            <button class="btn btn-ghost btn-sm" data-sk="delete" data-id="${k.id}">🗑️</button>
          </div></div>`).join('') || '<div class="empty">No skins match.</div>'}</div>`;
    r.skins.forEach((k) => { const c = body.querySelector(`[data-prev="${k.id}"]`); if (c) Fighter.preview(c, k.data, { w: 56, h: 64 }); });
    $('#skinGo', body).onclick = () => shop(body, app, $('#skinQ', body).value);
    $('#skinQ', body).onkeydown = (e) => { if (e.key === 'Enter') shop(body, app, e.target.value); };
    wireSkinActions(body, app);
  }

  function wireSkinActions(body, app) {
    const labels = { unlist: 'Unlist (stop selling; owners keep it)', relist: 'Put back in the shop', ban: 'BAN this skin (removed everywhere, nobody can use it)', unban: 'Unban this skin', delete: 'DELETE this skin permanently (owners lose it)' };
    body.querySelectorAll('[data-sk]').forEach((b) => b.onclick = async () => {
      const action = b.dataset.sk;
      let reason = 'Breaks the skin guidelines';
      if (['unlist', 'ban', 'delete'].includes(action)) { reason = prompt(`${labels[action]}\n\nReason (shown in the log):`, reason); if (reason == null) return; }
      else if (!confirm(labels[action] + '?')) return;
      try { await A().api(`/admin/skins/${b.dataset.id}`, { body: { action, reason } }); Sound.select(); A().toast('Done.'); render(app); }
      catch (e) { A().toast(e.message, 'bad'); }
    });
  }

  // ---------- players ----------
  async function players(body, app, q = '') {
    const r = await A().api(`/admin/users?q=${encodeURIComponent(q)}`);
    body.innerHTML = `
      <div class="row"><input class="grow" id="userQ" placeholder="Search usernames" value="${esc(q)}"><button class="btn btn-ghost" id="userGo">Search</button></div>
      <div class="table-wrap"><table class="vtable admin-users"><thead><tr><th>Player</th><th>Status</th><th>Open reports</th><th>Strikes</th><th>Skins</th><th></th></tr></thead><tbody>
      ${r.users.map((u) => `<tr><td><b>${esc(u.username)}</b>${u.is_admin ? ' <span class="chip ok">admin</span>' : ''}<br><small class="muted">🪙 ${u.tokens} · ${u.fights_won} wins</small></td>
        <td>${u.ban ? `<span class="chip bad">${u.ban.permanent ? 'BANNED' : 'suspended'}</span><br><small class="muted">${u.ban.permanent ? '' : 'until ' + new Date(u.ban.until).toLocaleDateString()}<br>${esc(u.ban.reason)}</small>` : '<span class="chip ok">active</span>'}</td>
        <td>${u.reports ? `<b class="req">${u.reports}</b>` : 0}</td><td>${u.strikes}</td><td>${u.skins}</td>
        <td>${u.is_admin ? '' : `${u.ban ? `<button class="btn btn-ghost btn-sm" data-lift="${u.id}">Lift</button>` : ''}<button class="btn btn-primary btn-sm" data-punish="${u.id}" data-name="${esc(u.username)}">⚖️ Punish…</button>`}</td></tr>`).join('')}
      </tbody></table></div>`;
    $('#userGo', body).onclick = () => players(body, app, $('#userQ', body).value);
    $('#userQ', body).onkeydown = (e) => { if (e.key === 'Enter') players(body, app, e.target.value); };
    body.querySelectorAll('[data-lift]').forEach((b) => b.onclick = async () => { if (!confirm('Lift this suspension/ban?')) return; await A().api(`/admin/users/${b.dataset.lift}/unban`, { body: { reason: 'Lifted by admin' } }); render(app); });
    wirePunish(body, app);
  }

  /** Punishment dialog: warning, suspension for N days, or a permanent ban — always with a reason. */
  function wirePunish(body, app) {
    body.querySelectorAll('[data-punish]').forEach((b) => b.onclick = () => {
      const m = A().modal(`<h2>⚖️ Punish ${esc(b.dataset.name)}</h2>
        <div class="punish-kinds">
          <label class="pk"><input type="radio" name="pk" value="warning" checked><b>⚠️ Warning</b><small>Shown the next time they open the app.</small></label>
          <label class="pk"><input type="radio" name="pk" value="suspend"><b>⏸️ Suspension</b><small>Logged out and blocked for:</small>
            <select id="pDays"><option value="1">1 day</option><option value="3">3 days</option><option value="7" selected>1 week</option><option value="14">2 weeks</option><option value="30">1 month</option><option value="90">3 months</option></select></label>
          <label class="pk"><input type="radio" name="pk" value="ban"><b>⛔ Permanent ban</b><small>They can never log in again (you can lift it later).</small></label>
        </div>
        <label>Reason <small class="muted">(the player sees this)</small><textarea id="pReason" rows="2" maxlength="300">${esc(b.dataset.reason || '')}</textarea></label>
        <label class="check"><input type="checkbox" id="pSkins"> Also remove all of their skins from the shop</label>
        <div class="form-error" id="pErr"></div>
        <div class="row"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="pGo">Apply</button></div>`);
      m.querySelector('.modal').classList.add('modal-wide');
      $('#pGo', m).onclick = async () => {
        const kind = m.querySelector('input[name=pk]:checked').value;
        if (kind === 'ban' && !confirm(`Permanently ban ${b.dataset.name}?`)) return;
        try { await A().api(`/admin/users/${b.dataset.punish}/punish`, { body: { kind, days: Number($('#pDays', m).value), reason: $('#pReason', m).value, removeSkins: $('#pSkins', m).checked } }); m.remove(); Sound.select(); A().toast(`Applied: ${kind}.`); render(app); }
        catch (e) { $('#pErr', m).textContent = e.message; }
      };
    });
  }

  // ---------- log ----------
  async function logView(body) {
    const r = await A().api('/admin/log');
    const icon = { warning: '⚠️', suspend: '⏸️', ban: '⛔', unban: '✅', 'skin-ban': '🚫', 'skin-unlist': '📦', 'skin-delete': '🗑️' };
    body.innerHTML = r.log.length ? `<div class="card">${r.log.map((x) => `<div class="log-row"><span>${icon[x.kind] || '•'} <b>${esc(x.kind)}</b> ${esc(x.user)}${x.target ? ` · ${esc(x.target)}` : ''}</span><span class="muted small">${esc(x.reason)} · by ${esc(x.admin)} · ${when(x.created_at)}</span></div>`).join('')}</div>` : '<div class="empty">Nothing yet.</div>';
  }

  // ---------- under-13 accounts & consent ----------
  async function kidsView(body, app) {
    const r = await A().api('/admin/kids');
    const label = { pending: 'waiting for parent', none: 'waiting for parent', email: 'parent said yes (email)', verified: 'parent verified', revoked: 'parent turned off' };
    body.innerHTML = `<p class="muted">Under-13 accounts. Email consent unlocks site-only features. "Verify" unlocks AI and public publishing, but <b>only press it after a real verification method</b> (for example a video call with the parent, or checking an ID and then deleting the copy). Unapproved accounts are deleted after 14 days.</p>
      <div class="table-wrap"><table class="vtable"><thead><tr><th>Account</th><th>Consent</th><th>Allowed</th><th></th></tr></thead><tbody>
      ${r.kids.map((k) => { const p = JSON.parse(k.perms || '{}'); return `<tr><td><b>${esc(k.username)}</b><br><small class="muted">${esc(k.alias)} · born ${esc(k.birth_ym)}</small></td>
        <td><span class="chip ${k.consent === 'verified' ? 'ok' : ['email'].includes(k.consent) ? 'warn' : 'bad'}">${label[k.consent] || esc(k.consent)}</span></td>
        <td><small>${Object.entries(p).filter(([, v]) => v).map(([n]) => esc(n)).join(', ') || '—'}</small></td>
        <td>${k.consent === 'email' ? `<button class="btn btn-ghost btn-sm" data-verify="${k.id}">Verify parent…</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="4" class="muted">No under-13 accounts.</td></tr>'}
      </tbody></table></div>
      <h3>Consent history</h3><div class="card">${r.log.map((x) => `<div class="log-row"><span><b>${esc(x.action)}</b> ${esc(x.username)}</span><span class="muted small">${esc(x.detail || '')} · ${esc(x.created_at)}</span></div>`).join('') || '<p class="muted">Nothing yet.</p>'}</div>`;
    body.querySelectorAll('[data-verify]').forEach((b) => b.onclick = async () => {
      const method = prompt('How did you verify this is really the parent? (e.g. "Video call with mom on 12/3, saw ID, didn\'t keep a copy")');
      if (!method) return;
      try { await A().api(`/admin/kids/${b.dataset.verify}/verify`, { body: { method } }); A().toast('Parent marked as verified.'); render(app); } catch (e) { A().toast(e.message, 'bad'); }
    });
  }

  async function outboxView(body) {
    const r = await A().api('/admin/outbox');
    body.innerHTML = `<p class="muted">${r.smtp ? 'Emails are being sent through your SMTP service.' : '⚠️ No email service is set up (<code>SMTP_URL</code>), so emails are only saved here. Copy the parent link from an email to test the Parent Dashboard.'}</p>
      ${r.mails.map((m) => `<details class="card"><summary><b>${esc(m.subject)}</b> → ${esc(m.to_addr)} <small class="muted">${esc(m.created_at)} · ${m.sent ? 'sent' : 'not sent'}</small></summary><pre class="mail">${esc(m.body)}</pre></details>`).join('') || '<div class="empty">No emails yet.</div>'}`;
  }

  return { render };
})();
