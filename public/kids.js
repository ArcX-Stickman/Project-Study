// Kids' privacy screens: neutral age gate fields, birthday prompt, parent banner,
// the Parent Dashboard (opened from the emailed link), and the privacy policy page.
const Kids = (() => {
  const esc = (s) => Render.esc(s ?? '');
  const $ = (s, r = document) => r.querySelector(s);
  // After an under-13 account is CREATED on this device, signups from it stay in the kid flow for 24 hours,
  // so a child can't just go back and pick an older year. (Only a finished sign-up sets this, never browsing the dropdowns.)
  const LOCK = 'ps-agegate2', LOCK_MS = 24 * 3600e3;
  try { localStorage.removeItem('ps-agegate'); } catch {} // old, too-eager version of the lock
  const locked = () => { try { const t = Number(localStorage.getItem(LOCK)); return t > 0 && Date.now() - t < LOCK_MS; } catch { return false; } };
  const setLock = () => { try { localStorage.setItem(LOCK, String(Date.now())); } catch {} };
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  // ---------- neutral age gate (no default answer, no hint about the cutoff) ----------
  function dobFields() {
    const y = new Date().getFullYear();
    return `<div class="dob"><span class="dob-label">Birthday</span>
      <select id="dobM" required><option value="">Month</option>${MONTHS.map((m, i) => `<option value="${String(i + 1).padStart(2, '0')}">${m}</option>`).join('')}</select>
      <select id="dobY" required><option value="">Year</option>${Array.from({ length: 100 }, (_, i) => y - 3 - i).map((v) => `<option>${v}</option>`).join('')}</select></div>
      <div class="parent-box hidden" id="parentBox">
        <p>👪 <b>Ask a parent or guardian to help.</b> We'll email them so they can choose what you can use. You can start studying right away.</p>
        <label>Parent or guardian's email<input id="parentEmail" type="email" autocomplete="off"></label>
        <p class="muted small">Pick a username that is <b>not your real name</b>. Other players will only see a nickname like "Player-7F3K".</p>
      </div>`;
  }
  const ageOf = (ym) => { const [y, m] = ym.split('-').map(Number), now = new Date(); let a = now.getFullYear() - y; if (now.getMonth() + 1 <= m) a--; return a; };
  function dobValue() { const m = $('#dobM')?.value, y = $('#dobY')?.value; return m && y ? `${y}-${m}` : ''; }
  /** Shows the parent email box for under-13 birthdays. Once a device has said "under 13", it stays that way (like big games do). */
  function wireDob() {
    const update = () => {
      const ym = dobValue(), child = !!ym && (ageOf(ym) < 13 || locked());
      $('#parentBox')?.classList.toggle('hidden', !child);
    };
    ['#dobM', '#dobY'].forEach((s) => $(s)?.addEventListener('change', update));
  }
  const signupExtras = () => {
    const ym = dobValue(), realChild = !!ym && ageOf(ym) < 13, child = realChild || (!!ym && locked());
    return { birth_ym: ym, parent_email: realChild ? $('#parentEmail')?.value : undefined, lockedChild: !realChild && child };
  };

  // ---------- one-time birthday prompt for accounts made before the age gate ----------
  function askBirthday(onDone) {
    const A = window.App;
    // its own backdrop with no close handler: this question can't be skipped
    const m = document.createElement('div'); m.className = 'modal-backdrop';
    m.innerHTML = `<div class="modal pop-in"><h2>🎂 One quick question</h2><p>We now ask everyone for their birth month and year, so we can keep younger players safe.</p>${dobFields()}<div class="form-error" id="bErr"></div><div class="row"><button class="btn btn-primary" id="bGo">Continue</button></div></div>`;
    document.body.appendChild(m);
    wireDob();
    $('#bGo', m).onclick = async () => {
      const x = signupExtras();
      if (!x.birth_ym) { $('#bErr', m).textContent = 'Pick a month and year.'; return; }
      try { const r = await A.api('/birthday', { body: x }); m.remove(); A.updateUser(r.user); onDone?.(); }
      catch (e) { $('#bErr', m).textContent = e.message; }
    };
  }

  // ---------- banner for under-13 accounts ----------
  function banner(me) {
    if (me?.age_group !== 'child') return '';
    const locked = Object.entries(me.can || {}).filter(([, v]) => !v).length;
    if (!locked) return '';
    const pending = me.consent === 'pending' || me.consent === 'none';
    return `<div class="card parent-banner"><b>👪 ${pending ? 'Waiting for your parent' : 'Some features are off'}</b>
      <span>${pending ? 'We emailed your parent a link to approve features like playing with friends. Until then you can study and fight the CPU.' : 'Your parent chose which features you can use. They can change this from their Parent Dashboard.'}</span>
      ${pending ? '<button class="btn btn-ghost btn-sm" id="resendParent">Resend the email</button>' : ''}</div>`;
  }
  function wireBanner() {
    const b = $('#resendParent'); if (!b) return;
    b.onclick = async () => {
      const A = window.App;
      const email = prompt("Send it again to your parent. (You can fix the email address if it was wrong.)\n\nParent's email:");
      if (email === null) return;
      try { await A.api('/parent/resend', { body: email ? { parent_email: email } : {} }); A.toast('📧 Sent! Ask your parent to check their inbox (and spam folder).'); }
      catch (e) { A.toast(e.message, 'bad'); }
    };
  }

  // ---------- Parent Dashboard (public page; the emailed secret link is the key) ----------
  async function parentDashboard(app, token) {
    app.innerHTML = '<div class="page narrow"><p class="muted">Loading…</p></div>';
    let d;
    try { d = await (await fetch('/api/parent/' + token)).json(); } catch { d = { error: 'Could not load.' }; }
    if (d.error) { app.innerHTML = `<div class="page center"><div class="card"><h2>Link not valid</h2><p>${esc(d.error)}</p></div></div>`; return; }
    const c = d.child, granted = ['email', 'verified'].includes(c.consent);
    app.innerHTML = `
      <div class="page narrow parent-page">
        <h1>👪 Parent Dashboard</h1>
        <div class="card"><h2>${esc(c.username)}</h2>
          <p class="muted">Account created ${esc(c.created_at || '')} · born ${esc(c.birth_ym)} · other players see the nickname <b>${esc(c.alias)}</b><br>
          Status: <b>${{ pending: 'waiting for your permission', none: 'waiting for your permission', email: 'you gave permission', verified: 'you gave permission (verified)', revoked: 'you turned features off' }[c.consent] || esc(c.consent)}</b></p>
          ${!granted && c.consent !== 'revoked' ? `<p class="fb bad">If you do nothing, this account and your email address are deleted automatically ${c.purgeDays} days after sign-up.</p>` : ''}
        </div>
        <div class="card"><h2>What your child can always do</h2><p>Study the lessons on this site and play the learning games against the computer. We show <b>no ads</b>, <b>sell no data</b>, and do not track your child on other websites.</p></div>
        <div class="card"><h2>Choose what to allow</h2>
          ${Object.entries(d.features).map(([k, f]) => `<label class="perm"><input type="checkbox" data-perm="${k}" ${c.perms[k] ? 'checked' : ''}>
            <span><b>${esc(f.label)}</b>${f.level === 'verified' ? ' <span class="chip warn">needs extra verification</span>' : ''}<small>${esc(f.detail)}</small></span></label>`).join('')}
          <p class="muted small">Features marked "needs extra verification" share information outside this site, so the law requires a stronger check that you are the parent (for example a short video call or ID check). They stay off until the site owner completes that check with you. Contact: ${esc(d.operator.name)}, ${esc(d.operator.email)}.</p>
          <label class="check agree"><input type="checkbox" id="agree"><span>I am this child's parent or legal guardian, I have read the <a href="#/privacy" target="_blank">privacy policy</a>, and I agree to the choices above.</span></label>
          <div class="form-error" id="pErr"></div>
          <div class="row"><button class="btn btn-primary" id="save">Save my choices</button>${granted ? '<button class="btn btn-ghost" id="revoke">Turn everything off</button>' : ''}</div>
        </div>
        <div class="card"><h2>Your child's data</h2>
          <p>You can see everything we store about your child, or delete the account and all of its data permanently.</p>
          <div class="row"><a class="btn btn-ghost" href="/api/parent/${esc(token)}/export" download>⬇️ Download all data</a><button class="btn btn-ghost" id="del">🗑️ Delete account</button></div>
        </div>
      </div>`;
    const A = window.App;
    const toast = (m, k) => (A ? A.toast(m, k) : alert(m));
    $('#save').onclick = async () => {
      const perms = {}; app.querySelectorAll('[data-perm]').forEach((b) => { perms[b.dataset.perm] = b.checked; });
      const r = await fetch(`/api/parent/${token}/consent`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ agree: $('#agree').checked, perms }) });
      const j = await r.json(); if (!r.ok) { $('#pErr').textContent = j.error; return; }
      toast('✅ Saved. Thank you!'); parentDashboard(app, token);
    };
    if ($('#revoke')) $('#revoke').onclick = async () => { if (!confirm('Turn off all features that needed your permission?')) return; await fetch(`/api/parent/${token}/revoke`, { method: 'POST' }); parentDashboard(app, token); };
    $('#del').onclick = async () => {
      const typed = prompt(`This permanently deletes the account and all of its data. Type the username "${c.username}" to confirm:`);
      if (typed == null) return;
      const r = await fetch(`/api/parent/${token}/delete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: typed }) });
      const j = await r.json(); if (!r.ok) { toast(j.error, 'bad'); return; }
      app.innerHTML = '<div class="page center"><div class="card"><h2>Deleted</h2><p>The account and all of its data have been deleted.</p></div></div>';
    };
  }

  // ---------- privacy policy (TEMPLATE: the site owner must review it) ----------
  async function privacyPage(app) {
    const d = await (await fetch('/api/privacy-info')).json();
    const op = d.operator;
    app.innerHTML = `<div class="page narrow prose privacy">
      <a href="#/" class="back">← Back</a>
      <h1>Privacy Policy</h1>
      <p class="fb bad"><b>Template:</b> this policy describes how the Project Study software works. Whoever runs this website must review it, fill in their details, and make sure it is accurate before letting children use the site.</p>
      <h2>Who runs this site</h2><p>${esc(op.name)} · ${esc(op.email)}</p>
      <h2>What we collect</h2><ul>
        <li><b>Account:</b> username, password (stored scrambled), birth month and year.</li>
        <li><b>For players under ${d.childAge}:</b> a parent's email address, used only to ask for and manage permission.</li>
        <li><b>Learning and game activity:</b> classes, units, answers, scores, stars, gems, tokens, fighter skins, friends.</li>
        <li><b>Things you choose to upload:</b> class files (PDF/notes), skin drawings, sound clips.</li>
        <li><b>Technical:</b> a login cookie. We use no advertising or tracking cookies.</li></ul>
      <h2>How we use it</h2><p>Only to run the site: your account, lessons, games, multiplayer matches and safety (moderation). We do not sell data, show ads, or build advertising profiles.</p>
      <h2>Who else receives data</h2><ul>
        <li><b>AI providers</b> (Google Gemini or Anthropic Claude, depending on the site's settings) receive uploaded class material, questions and answers to create lessons and feedback. For players under ${d.childAge} this is off unless a parent allows it after extra verification.</li>
        <li><b>Other players</b> see your username (or, for players under ${d.childAge}, only a nickname) in matches, and anything you publish to the marketplace.</li>
        <li><b>Wikimedia Commons</b> is asked for pictures about lesson topics; no personal information is sent.</li></ul>
      <h2>Players under ${d.childAge}</h2><p>We use a neutral age question at sign-up. Under-${d.childAge} accounts start with social, public and outside-company features turned off. We email the parent a notice and a link to the Parent Dashboard, where they can allow or refuse each feature, see and download their child's data, or delete the account. If a parent does not respond within ${d.purgeDays} days, the account and the parent's email are deleted.</p>
      <h2>How long we keep data</h2><p>As long as the account exists. Uploaded class files are deleted after the lesson is built. Deleting an account deletes its data. Unapproved under-${d.childAge} accounts are deleted after ${d.purgeDays} days.</p>
      <h2>Your choices</h2><p>Anyone can download their data or delete their account in Settings. Parents can do this from the Parent Dashboard, or by contacting us at the address above.</p>
      <h2>Security</h2><p>Passwords are hashed, AI keys stay on the server, and access to moderation tools is limited to the site owner.</p>
    </div>`;
  }

  return { setLock, dobFields, wireDob, signupExtras, askBirthday, banner, wireBanner, parentDashboard, privacyPage };
})();
