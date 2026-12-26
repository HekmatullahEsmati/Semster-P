const express = require('express');
const path = require('path');
const pool = require('../db/pool');
const { uploadCv, looksLikeCv, removeFile } = require('../lib/upload');

const router = express.Router();

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isId = (v) => /^\d+$/.test(v);

// "Today" in Afghanistan. A job stays open through the whole of its deadline day.
const TODAY = "(now() AT TIME ZONE 'Asia/Kabul')::date";
const COLUMNS = `*, deadline < ${TODAY} AS closed`;

// GET /api/jobs?q=&category=&type=&location=
router.get('/', async (req, res, next) => {
  try {
    const { q, category, type, location } = req.query;
    const where = [];
    const params = [];

    if (q) {
      params.push(`%${String(q).slice(0, 100)}%`);
      where.push(`(title ILIKE $${params.length} OR company ILIKE $${params.length} OR description ILIKE $${params.length})`);
    }
    for (const [col, val] of [['category', category], ['type', type], ['location', location]]) {
      if (val) {
        params.push(String(val));
        where.push(`${col} = $${params.length}`);
      }
    }

    const sql = `SELECT ${COLUMNS} FROM jobs ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC, id DESC`;
    const { rows } = await pool.query(sql, params);
    res.json(rows);
  } catch (err) { next(err); }
});

// GET /api/jobs/meta  -> filter options taken from the data itself
router.get('/meta', async (req, res, next) => {
  try {
    const [c, l, t] = await Promise.all([
      pool.query('SELECT DISTINCT category FROM jobs ORDER BY category'),
      pool.query('SELECT DISTINCT location FROM jobs ORDER BY location'),
      pool.query(`SELECT COUNT(*) FILTER (WHERE deadline >= ${TODAY})::int AS jobs, COUNT(DISTINCT company)::int AS companies FROM jobs`),
    ]);
    res.json({
      categories: c.rows.map((r) => r.category),
      locations: l.rows.map((r) => r.location),
      total: t.rows[0].jobs,
      companies: t.rows[0].companies,
    });
  } catch (err) { next(err); }
});

// GET /api/jobs/:id
router.get('/:id', async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Invalid job id.' });
    const { rows } = await pool.query(`SELECT ${COLUMNS} FROM jobs WHERE id = $1`, [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Job not found.' });
    res.json(rows[0]);
  } catch (err) { next(err); }
});

// POST /api/jobs/:id/applications   (multipart form: name, email, note, cv file)
router.post('/:id/applications', uploadCv, async (req, res, next) => {
  const file = req.file;
  // Every failure path deletes the uploaded file so nothing is left behind.
  const fail = async (status, error) => {
    if (file) await removeFile(file.path);
    return res.status(status).json({ error });
  };
  try {
    if (!isId(req.params.id)) return fail(400, 'Invalid job id.');
    const b = req.body || {};
    const name = text(b.name, 120);
    const email = text(b.email, 200).toLowerCase();
    const note = text(b.note, 2000);

    if (!name || !/^\S+@\S+\.\S+$/.test(email)) return fail(400, 'Enter your name and a valid email address.');
    if (!file) return fail(400, 'Upload your CV as a PDF or Word file (.pdf, .doc or .docx).');
    if (!(await looksLikeCv(file.path))) return fail(400, 'That file does not look like a valid PDF or Word document.');

    const job = await pool.query(`SELECT deadline < ${TODAY} AS closed FROM jobs WHERE id = $1`, [req.params.id]);
    if (!job.rows.length) return fail(404, 'Job not found.');
    if (job.rows[0].closed) return fail(410, 'The deadline for this job has passed.');

    try {
      const { rows } = await pool.query(
        `INSERT INTO applications (job_id, name, email, note, cv_name, cv_file, cv_size)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, job_id, created_at`,
        [req.params.id, name, email, note || null, text(path.basename(file.originalname), 200), file.filename, file.size]
      );
      res.status(201).json(rows[0]);
    } catch (err) {
      if (err.code === '23505') return fail(409, 'You have already applied to this job with this email.');
      throw err;
    }
  } catch (err) {
    if (file) await removeFile(file.path);
    next(err);
  }
});

module.exports = router;
