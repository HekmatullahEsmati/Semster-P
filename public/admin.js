const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// '' on the dashboard, 'accepted' or 'rejected' on the list pages.
const LIST = document.body.dataset.list || '';

async function api(path, options = {}) {
  const res = await fetch('/api/admin' + path, {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || 'Request failed.'); e.status = res.status; throw e; }
  return data;
}

/* ---------- Theme ---------- */
function syncThemeButtons() {
  const t = document.documentElement.dataset.theme;
  document.querySelectorAll('.theme button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.theme === t));
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('.theme button');
  if (!b) return;
  document.documentElement.dataset.theme = b.dataset.theme;
  try { localStorage.setItem('workbench:theme', b.dataset.theme); } catch { /* ignore */ }
  syncThemeButtons();
});

/* ---------- Screens ---------- */
function showLogin(message) {
  $('#loginForm').reset();
  if ($('#postForm')) { $('#postForm').reset(); $('#postForm').hidden = true; $('#postDone').textContent = ''; }
  $('#login').hidden = false;
  $('#dash').hidden = true;
  $('#logoutBtn').hidden = true;
  $('#loginError').textContent = message || '';
}

async function showDash(username) {
  $('#login').hidden = true;
  $('#dash').hidden = false;
  $('#logoutBtn').hidden = false;
  $('#welcome').textContent = `Signed in as ${username}`;
  await Promise.all([loadJobs(), loadApps()]);
}

function handleAuthError(err) {
  if (err.status === 401) { showLogin('Your session ended. Please log in again.'); return true; }
  return false;
}

/* ---------- Data ---------- */
async function loadJobs() {
  try {
    const jobs = await api('/jobs');
    const current = $('#jobFilter').value;
    $('#jobFilter').innerHTML = '<option value="">All jobs</option>' +
      jobs.map((j) => `<option value="${j.id}">${esc(j.title)} – ${esc(j.company)} ${LIST ? '' : ` (${j.applicants})`}</option>`).join('');
    $('#jobFilter').value = current;
    if ($('#sApps')) $('#sApps').textContent = jobs.reduce((n, j) => n + j.applicants, 0);
    if ($('#sJobs')) $('#sJobs').textContent = jobs.filter((j) => j.applicants > 0).length;
  } catch (err) { handleAuthError(err); }
}

const fmtDate = (iso) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const fmtSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');

function row(a) {
  const isPdf = /\.pdf$/i.test(a.cv_name || '');
  const cv = a.has_cv
    ? `<div class="cv-actions">
         ${isPdf ? `<a class="btn sm" href="/api/admin/applications/${a.id}/cv?view=1" target="_blank" rel="noopener">View</a>` : ''}
         <a class="btn alt sm" href="/api/admin/applications/${a.id}/cv">Download</a>
       </div>
       <span class="sub">${esc(a.cv_name || 'CV')} · ${fmtSize(a.cv_size || 0)}</span>`
    : '<span class="sub">No file</span>';
  const note = a.note
    ? (a.note.length > 60 ? `<details><summary>${esc(a.note.slice(0, 60))}…</summary><p>${esc(a.note)}</p></details>` : esc(a.note))
    : '<span class="sub">–</span>';
  return `<tr>
    <td><strong>${esc(a.name)}</strong><span class="sub"><a href="mailto:${esc(a.email)}">${esc(a.email)}</a></span></td>
    <td><strong>${esc(a.title)}</strong><span class="sub">${esc(a.company)}</span></td>
    <td>${fmtDate(a.created_at)}</td>
    <td>${note}</td>
    <td>${cv}</td>
    <td><span class="tag ${a.status === 'accepted' ? 'ok' : a.status === 'rejected' ? 'no' : ''}">${esc(a.status)}</span>
      <div class="cv-actions decide">${[['accepted', 'Accept'], ['rejected', 'Reject'], ['pending', 'Undo']]
        .filter(([s]) => s !== a.status)
        .map(([s, label]) => `<button class="btn alt sm" data-id="${a.id}" data-status="${s}">${label}</button>`).join('')}</div></td>
  </tr>`;
}

async function loadApps() {
  const params = new URLSearchParams();
  if (LIST) params.set('status', LIST);
  if ($('#jobFilter').value) params.set('jobId', $('#jobFilter').value);
  if ($('#search').value.trim()) params.set('q', $('#search').value.trim());
  try {
    const apps = await api('/applications?' + params);
    if ($('#sShown')) $('#sShown').textContent = apps.length;
    $('#rows').innerHTML = apps.length
      ? apps.map(row).join('')
      : '<tr><td colspan="6"><span class="sub">No applications found.</span></td></tr>';
  } catch (err) {
    if (!handleAuthError(err)) $('#rows').innerHTML = `<tr><td colspan="6">${esc(err.message)}</td></tr>`;
  }
}

/* ---------- Events ---------- */
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.submitter; btn.disabled = true;
  try {
    const me = await api('/login', { method: 'POST', body: JSON.stringify({ username: $('#user').value, password: $('#pass').value }) });
    $('#pass').value = '';
    await showDash(me.username);
  } catch (err) {
    $('#loginError').textContent = err.message;
  } finally { btn.disabled = false; }
});

$('#logoutBtn').addEventListener('click', async () => {
  try { await api('/logout', { method: 'POST' }); } catch { /* ignore */ }
  showLogin('You have been logged out.');
});

$('#rows').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-status]');
  if (!b) return;
  b.disabled = true;
  try {
    await api(`/applications/${b.dataset.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: b.dataset.status }) });
    await loadApps();
  } catch (err) {
    b.disabled = false;
    if (!handleAuthError(err)) alert(err.message);
  }
});

$('#jobFilter').addEventListener('change', loadApps);
let timer;
$('#search').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(loadApps, 250); });

/* ---------- Post a job (dashboard page only) ---------- */
if ($('#postForm')) {
  $('#postToggle').addEventListener('click', async () => {
    const form = $('#postForm');
    form.hidden = !form.hidden;
    $('#postToggle').setAttribute('aria-expanded', !form.hidden);
    $('#postDone').textContent = '';
    if (form.hidden) return;
    // Earliest deadline is today in Afghanistan.
    $('#pDeadline').min = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kabul' });
    try {
      const m = await (await fetch('/api/jobs/meta')).json();
      const options = (values) => values.map((v) => `<option value="${esc(v)}">`).join('');
      $('#catList').innerHTML = options(m.categories);
      $('#locList').innerHTML = options(m.locations);
    } catch { /* suggestions are optional */ }
  });

  $('#postForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.submitter; btn.disabled = true;
    try {
      await api('/jobs', {
        method: 'POST',
        body: JSON.stringify({
          title: $('#pTitle').value, company: $('#pCompany').value,
          category: $('#pCategory').value, type: $('#pType').value, location: $('#pLocation').value,
          salary: $('#pSalary').value, deadline: $('#pDeadline').value, description: $('#pDesc').value,
          requirements: $('#pReq').value.split('\n'),
        }),
      });
      e.target.reset(); e.target.hidden = true;
      $('#postToggle').setAttribute('aria-expanded', false);
      $('#postError').textContent = '';
      $('#postDone').textContent = 'Job published';
      await loadJobs();
    } catch (err) {
      if (!handleAuthError(err)) $('#postError').textContent = err.message;
    } finally { btn.disabled = false; }
  });
}

/* ---------- Init ---------- */
syncThemeButtons();
// "pageshow" also runs when the Back button restores this page, so the login is checked again.
window.addEventListener('pageshow', () => {
  $('#dash').hidden = true;
  api('/me').then((me) => showDash(me.username)).catch(() => showLogin());
});
