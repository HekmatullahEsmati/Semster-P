// Replaces ALL jobs and applications with the sample data in seed.sql.
// Also creates the tables if they do not exist yet.
const fs = require('fs');
const path = require('path');
const pool = require('./pool');

(async () => {
  try {
    await pool.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
    await pool.query('TRUNCATE applications, jobs RESTART IDENTITY CASCADE');
    await pool.query(fs.readFileSync(path.join(__dirname, 'seed.sql'), 'utf8'));
    const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM jobs');
    console.log(`Done. ${rows[0].n} jobs loaded.`);
  } catch (err) {
    console.error('Reset failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
