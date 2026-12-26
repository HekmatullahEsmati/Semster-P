require('dotenv').config();
const path = require('path');
const express = require('express');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const pool = require('./db/pool');
const jobsRouter = require('./routes/jobs');
const adminRouter = require('./routes/admin');

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 16) {
  console.error('SESSION_SECRET is missing or too short. Add a long random value to your .env file (see .env.example).');
  process.exit(1);
}

const app = express();
const PORT = process.env.PORT || 3000;
const isProd = process.env.NODE_ENV === 'production';

if (process.env.TRUST_PROXY) app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('Referrer-Policy', 'same-origin');
  next();
});

app.use(express.json({ limit: '50kb' }));

// Login sessions are stored in PostgreSQL (table "session" is created automatically).
app.use(session({
  name: 'wb.sid',
  store: new PgSession({ pool, createTableIfMissing: true }),
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: 8 * 60 * 60 * 1000 },
}));

// Visiting the home page ends the admin session, so the password is needed again.
app.get(['/', '/index.html'], (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!req.session.adminId) return next();
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('wb.sid');
    next();
  });
});

app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/jobs', jobsRouter);
app.use('/api/admin', adminRouter);

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

// Central error handler: log details, send a safe message.
app.use((err, req, res, next) => {
  console.error(err);
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
  res.status(500).json({ error: 'Something went wrong on our side. Try again in a moment.' });
});

app.listen(PORT, () => console.log(`Workbench running at http://localhost:${PORT}`));
