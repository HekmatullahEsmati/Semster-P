require('dotenv').config();
const { Pool, types } = require('pg');

// Keep DATE columns as 'YYYY-MM-DD' text so time zones cannot shift the day.
types.setTypeParser(1082, (value) => value);

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

pool.on('error', (err) => console.error('Unexpected PostgreSQL error:', err));

module.exports = pool;
