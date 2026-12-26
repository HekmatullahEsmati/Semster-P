const $ = (s) => document.querySelector(s);
const KEY = 'workbench:v2:';

const state = {
  jobs: [],
  selectedId: null,
  saved: new Set(load('saved')),
  applied: new Set(load('applied')),
};

/* ---------- Helpers ---------- */
function load(key) {
  try { return JSON.parse(localStorage.getItem(KEY + key)) || []; } catch { return []; }
}
function persist(key, set) {
  try { localStorage.setItem(KEY + key, JSON.stringify([...set])); } catch { /* storage unavailable */ }
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

function timeAgo(iso) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return '1 day ago';
  if (days < 14) return `${days} days ago`;
  return `${Math.floor(days / 7)} weeks ago`;
}

// Deadlines are plain dates (YYYY-MM-DD), so format them in UTC to keep the same day everywhere.
const fmtDeadline = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

async function api(path, options = {}) {
  const headers = options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' };
  const res = await fetch('/api' + path, { headers, ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed.');
  return data;
}

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.style.display = 'none'), 2200);
}

/* ---------- Theme (Light / Black) ---------- */
function syncThemeButtons() {
  const t = document.documentElement.dataset.theme;
  document.querySelectorAll('.theme button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.theme === t));
}
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('workbench:theme', t); } catch { /* ignore */ }
  syncThemeButtons();
}

/* ---------- Rendering ---------- */
function jobCard(j) {
  return `<button class="job" data-id="${j.id}" aria-pressed="${state.selectedId === j.id}">
    <span class="avatar" aria-hidden="true">${esc(initials(j.company))}</span>
    <span class="job-body">
      <span class="job-title">${esc(j.title)}</span>
      <span class="meta">${esc(j.company)} · ${esc(j.location)}</span>
      <span class="tags">
        <span class="tag">${esc(j.type)}</span><span class="tag">${esc(j.salary)}</span>
        ${j.closed ? '<span class="tag closed">Closed</span>' : `<span class="tag">Apply by ${fmtDeadline(j.deadline)}</span>`}
        ${state.applied.has(j.id) ? '<span class="tag ok">Applied</span>' : ''}
      </span>
    </span>
    <span class="ago">${timeAgo(j.created_at)}</span>
  </button>`;
}

function renderList() {
  const n = state.jobs.length;
  $('#count').textContent = `${n} ${n === 1 ? 'job' : 'jobs'} found`;
  $('#list').innerHTML = n
    ? state.jobs.map(jobCard).join('')
    : '<div class="empty">No jobs match these filters. Clear the search or choose “Any” to see more.</div>';
}

function renderDetail() {
  const j = state.jobs.find((x) => x.id === state.selectedId);
  if (!j) {
    $('#detail').innerHTML = '<div class="empty">Select a job to read the full description and apply.</div>';
    return;
  }
  const reqs = (j.requirements || []).map((r) => `<li>${esc(r)}</li>`).join('');
  $('#detail').innerHTML = `<div class="detail">
    <div class="detail-head">
      <span class="avatar lg" aria-hidden="true">${esc(initials(j.company))}</span>
      <div><h2>${esc(j.title)}</h2><div class="meta">${esc(j.company)}</div></div>
    </div>
    <div class="facts">
      <div class="fact"><span>Location</span><strong>${esc(j.location)}</strong></div>
      <div class="fact"><span>Job type</span><strong>${esc(j.type)}</strong></div>
      <div class="fact"><span>Salary</span><strong>${esc(j.salary)}</strong></div>
      <div class="fact"><span>Posted</span><strong>${timeAgo(j.created_at)}</strong></div>
      <div class="fact"><span>Deadline</span><strong>${fmtDeadline(j.deadline)}</strong></div>
    </div>
    <h4>About the role</h4><p>${esc(j.description)}</p>
    ${reqs ? `<h4>What we’re looking for</h4><ul class="checks">${reqs}</ul>` : ''}
    <div class="row">
      ${state.applied.has(j.id) ? '<span class="applied">Application sent</span>'
        : j.closed ? '<button class="btn" disabled style="cursor:not-allowed">Applications closed</button>' : '<button class="btn" id="applyBtn">Apply now</button>'}
      <button class="btn alt" id="saveBtn">${state.saved.has(j.id) ? 'Remove from saved' : 'Save job'}</button>
    </div></div>`;
}

async function renderSaved() {
  $('#savedCount').textContent = state.saved.size;
  const el = $('#savedList');
  if (!state.saved.size) {
    el.innerHTML = '<div class="empty">You haven’t saved any jobs yet. Open a job and choose “Save job”.</div>';
    return;
  }
  try {
    const all = await api('/jobs');
    const mine = all.filter((j) => state.saved.has(j.id));
    el.innerHTML = mine.map(jobCard).join('') || '<div class="empty">Your saved jobs are no longer available.</div>';
  } catch (err) { el.innerHTML = `<div class="empty">${esc(err.message)}</div>`; }
}

function render() { renderList(); renderDetail(); $('#savedCount').textContent = state.saved.size; }

/* ---------- Data ---------- */
async function loadJobs() {
  const params = new URLSearchParams();
  for (const id of ['q', 'category', 'type', 'location']) {
    const v = $('#' + id).value.trim();
    if (v) params.set(id, v);
  }
  try {
    state.jobs = await api('/jobs?' + params);
    if (!state.jobs.some((j) => j.id === state.selectedId)) state.selectedId = state.jobs[0]?.id ?? null;
    render();
  } catch (err) {
    $('#count').textContent = '';
    $('#list').innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}

async function loadMeta() {
  try {
    const m = await api('/jobs/meta');
    const fill = (id, values, label) => {
      const el = $('#' + id), current = el.value;
      el.innerHTML = `<option value="">${label}</option>` + values.map((v) => `<option>${esc(v)}</option>`).join('');
      el.value = current;
    };
    fill('category', m.categories, 'All categories');
    fill('location', m.locations, 'Any location');
    $('#statJobs').textContent = m.total;
    $('#statCities').textContent = m.locations.filter((l) => l.toLowerCase() !== 'remote').length;
    $('#statCompanies').textContent = m.companies;
  } catch { /* filters and stats keep their defaults */ }
}

/* ---------- Navigation ---------- */
function show(view) {
  for (const id of ['browse', 'saved']) $('#' + id).hidden = id !== view;
  document.querySelectorAll('.topbar nav button').forEach((b) => b.setAttribute('aria-current', b.dataset.view === view));
  if (view === 'saved') renderSaved();
  window.scrollTo({ top: 0 });
}

async function openJob(id) {
  state.selectedId = id;
  // A job opened from "Saved" may be hidden by the current filters, so clear them first.
  if (!state.jobs.some((j) => j.id === id)) {
    $('#q').value = ''; $('#category').value = ''; $('#type').value = ''; $('#location').value = '';
    state.selectedId = id;
    await loadJobs();
  }
  const wasBrowse = !$('#browse').hidden;
  show('browse');
  render();
  if (wasBrowse && matchMedia('(max-width: 820px)').matches) {
    $('#detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

/* ---------- Events ---------- */
document.addEventListener('click', (e) => {
  const themeBtn = e.target.closest('.theme button');
  if (themeBtn) return setTheme(themeBtn.dataset.theme);

  const nav = e.target.closest('.topbar nav button');
  if (nav) return show(nav.dataset.view);

  const card = e.target.closest('.job[data-id]');
  if (card) return openJob(Number(card.dataset.id));

  if (e.target.id === 'saveBtn') {
    const id = state.selectedId;
    state.saved.has(id) ? state.saved.delete(id) : state.saved.add(id);
    persist('saved', state.saved);
    toast(state.saved.has(id) ? 'Job saved' : 'Removed from saved');
    render();
  }
  if (e.target.id === 'applyBtn') {
    const j = state.jobs.find((x) => x.id === state.selectedId);
    $('#applyTitle').textContent = `Apply to ${j.title} at ${j.company}`;
    $('#applyError').textContent = '';
    $('#applyDialog').showModal();
  }
});

let debounce;
$('#q').addEventListener('input', () => { clearTimeout(debounce); debounce = setTimeout(loadJobs, 250); });
for (const id of ['category', 'type', 'location']) $('#' + id).addEventListener('change', loadJobs);

$('#applyCancel').addEventListener('click', () => $('#applyDialog').close());

$('#applyForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const file = $('#aCv').files[0];
  const err = !file ? 'Choose your CV (PDF, DOC or DOCX).'
    : !/\.(pdf|docx?)$/i.test(file.name) ? 'Upload your CV as a PDF or Word file (.pdf, .doc or .docx).'
    : file.size > 5 * 1024 * 1024 ? 'The CV must be 5 MB or smaller.' : '';
  if (err) { $('#applyError').textContent = err; return; }

  const btn = e.submitter; btn.disabled = true;
  try {
    const form = new FormData();
    form.append('name', $('#aName').value);
    form.append('email', $('#aEmail').value);
    form.append('note', $('#aNote').value);
    form.append('cv', file);
    await api(`/jobs/${state.selectedId}/applications`, { method: 'POST', body: form });
    state.applied.add(state.selectedId); persist('applied', state.applied);
    e.target.reset(); $('#applyDialog').close(); toast('Application sent'); render();
  } catch (err) {
    $('#applyError').textContent = err.message;
  } finally { btn.disabled = false; }
});

/* ---------- Init ---------- */
syncThemeButtons();
loadMeta();
loadJobs();
