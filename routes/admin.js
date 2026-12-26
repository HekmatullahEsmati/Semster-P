const path = require('path');
const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const pool = require('../db/pool');
const { UPLOAD_DIR } = require('../lib/upload');

const router = express.Router();
const COOKIE_NAME = 'wb.sid';
const STATUSES = ['pending', 'accepted', 'rejected'];
const TYPES = ['Full-time', 'Part-time', 'Contract'];
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kabul' });
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v)
  && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
// Used so a wrong username takes as long to reject as a wrong password.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Try again in 15 minutes.' },
});

function requireAdmin(req, res, next) {
  if (req.session && req.session.adminId) return next();
  res.status(401).json({ error: 'Please log in.' });
}

// POST /api/admin/login
router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const body = req.body || {};
    const username = typeof body.username === 'string' ? body.username.trim().toLowerCase().slice(0, 60) : '';
    const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';

    const { rows } = await pool.query('SELECT id, username, password_hash FROM admins WHERE username = $1', [username]);
    const admin = rows[0];
    const ok = await bcrypt.compare(password, admin ? admin.password_hash : DUMMY_HASH);
    if (!admin || !ok) return res.status(401).json({ error: 'Incorrect username or password.' });

    // New session id on login prevents session fixation.
    req.session.regenerate((err) => {
      if (err) return next(err);
      req.session.adminId = admin.id;
      req.session.username = admin.username;
      req.session.save((err2) => (err2 ? next(err2) : res.json({ username: admin.username })));
    });
  } catch (err) { next(err); }
});

// POST /api/admin/logout
router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie(COOKIE_NAME);
    res.json({ ok: true });
  });
});

// GET /api/admin/me
router.get('/me', requireAdmin, (req, res) => res.json({ username: req.session.username }));

// GET /api/admin/jobs  -> every job with its number of applicants
router.get('/jobs', requireAdmin, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT j.id, j.title, j.company, j.location, COUNT(a.id)::int AS applicants
         FROM jobs j LEFT JOIN applications a ON a.job_id = j.id
        GROUP BY j.id
        ORDER BY applicants DESC, j.created_at DESC`
    );
    res.json(rows);
  } catch (err) { next(err); }
});

// POST /api/admin/jobs  -> only a logged-in admin can add a job
router.post('/jobs', requireAdmin, async (req, res, next) => {
  try {
    const b = req.body || {};
    const job = {
      title: text(b.title, 120),
      company: text(b.company, 120),
      category: text(b.category, 40),
      type: text(b.type, 20),
      location: text(b.location, 40),
      salary: text(b.salary, 60) || 'Salary not listed',
      deadline: text(b.deadline, 10),
      description: text(b.description, 4000),
      requirements: Array.isArray(b.requirements)
        ? b.requirements.map((r) => text(r, 200)).filter(Boolean).slice(0, 10)
        : [],
    };

    if (!job.title || !job.company || !job.description) {
      return res.status(400).json({ error: 'Title, company and description are required.' });
    }
    if (!job.category || !job.location || !TYPES.includes(job.type)) {
      return res.status(400).json({ error: 'Add a category and location, and choose a valid job type.' });
    }

    if (!isDate(job.deadline) || job.deadline < today()) {
      return res.status(400).json({ error: 'Choose an application deadline of today or later.' });
    }

    const { rows } = await pool.query(
      `INSERT INTO jobs (title, company, category, type, location, salary, description, requirements, deadline)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [job.title, job.company, job.category, job.type, job.location, job.salary, job.description, job.requirements, job.deadline]
    );
    res.status(201).json(rows[0]);
  } catch (err) { next(err); }
});

// GET /api/admin/applications?jobId=&q=&status=
router.get('/applications', requireAdmin, async (req, res, next) => {
  try {
    const jobId = /^\d+$/.test(String(req.query.jobId || '')) ? Number(req.query.jobId) : null;
    const q = req.query.q ? `%${String(req.query.q).trim().slice(0, 100)}%` : null;
    const status = STATUSES.includes(req.query.status) ? req.query.status : null;
    const { rows } = await pool.query(
      `SELECT a.status, a.id, a.job_id, a.name, a.email, a.note, a.cv_name, a.cv_file IS NOT NULL AS has_cv,
              a.cv_size, a.created_at, j.title, j.company
         FROM applications a JOIN jobs j ON j.id = a.job_id
        WHERE ($1::int IS NULL OR a.job_id = $1)
          AND ($2::text IS NULL OR a.name ILIKE $2 OR a.email ILIKE $2)
          AND ($3::text IS NULL OR a.status = $3)
        ORDER BY a.created_at DESC
        LIMIT 500`,
      [jobId, q, status]
    );
    res.json(rows);
  } catch (err) { next(err); }
});

// PATCH /api/admin/applications/:id/status  { status }
router.patch('/applications/:id/status', requireAdmin, async (req, res, next) => {
  try {
    const status = req.body && req.body.status;
    if (!/^\d+$/.test(req.params.id) || !STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid request.' });
    const { rowCount } = await pool.query('UPDATE applications SET status = $1 WHERE id = $2', [status, req.params.id]);
    if (!rowCount) return res.status(404).json({ error: 'Application not found.' });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// GET /api/admin/applications/:id/cv  -> download the uploaded CV (admins only)
router.get('/applications/:id/cv', requireAdmin, async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid id.' });
    const { rows } = await pool.query('SELECT name, cv_file FROM applications WHERE id = $1', [req.params.id]);
    if (!rows.length || !rows[0].cv_file) return res.status(404).json({ error: 'No CV file for this application.' });

    const file = path.join(UPLOAD_DIR, path.basename(rows[0].cv_file));
    const safeName = (rows[0].name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'applicant') + '_CV' + path.extname(file);
    res.set('X-Content-Type-Options', 'nosniff');
    const missing = (err) => { if (err && !res.headersSent) res.status(404).json({ error: 'The file is missing on the server.' }); };
    if (req.query.view === '1' && path.extname(file).toLowerCase() === '.pdf') {
      // PDFs can be opened in the browser tab; Word files can only be downloaded.
      res.set('Content-Type', 'application/pdf');
      res.set('Content-Disposition', `inline; filename="${safeName}"`);
      return res.sendFile(file, missing);
    }
    res.download(file, safeName, missing);
  } catch (err) { next(err); }
});

module.exports = router;
