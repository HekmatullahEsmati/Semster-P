// Creates the tables and, if the jobs table is empty, loads sample data.
const fs = require('fs');
const path = require('path');
const pool = require('./pool');

(async () => {
  try {
    await pool.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
    const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM jobs');
    if (rows[0].n === 0) {
      await pool.query(fs.readFileSync(path.join(__dirname, 'seed.sql'), 'utf8'));
      console.log('Tables created and sample jobs added.');
    } else {
      console.log('Tables ready. Jobs already exist, so no sample data was added.');
    }
  } catch (err) {
    console.error('Database setup failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
