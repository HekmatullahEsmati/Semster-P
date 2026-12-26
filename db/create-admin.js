// Creates an admin account, or resets its password if the username already exists.
//   npm run admin:create                      (asks for username and password)
//   npm run admin:create -- myname MyPass123  (non-interactive)
const readline = require('readline');
const bcrypt = require('bcryptjs');
const pool = require('./pool');

function prompt(rl, question, hidden) {
  return new Promise((resolve) => {
    rl.stdoutMuted = false;
    rl.question(question, (answer) => { rl.stdoutMuted = false; if (hidden) rl.output.write('\n'); resolve(answer); });
    rl.stdoutMuted = hidden;
  });
}

(async () => {
  let [username, password] = process.argv.slice(2);
  try {
    if (!username || !password) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      rl._writeToOutput = function (s) { rl.output.write(rl.stdoutMuted ? '*' : s); };
      username = username || await prompt(rl, 'Admin username: ', false);
      password = password || await prompt(rl, 'Admin password (min 8 characters): ', true);
      rl.close();
    }
    username = String(username || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) throw new Error('Username must be 3–40 characters: letters, numbers, dot, dash or underscore.');
    if (String(password || '').length < 8) throw new Error('Password must be at least 8 characters.');

    const hash = await bcrypt.hash(password, 12);
    await pool.query(
      `INSERT INTO admins (username, password_hash) VALUES ($1, $2)
       ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
      [username, hash]
    );
    console.log(`Admin "${username}" is ready. Log in at /admin.html`);
  } catch (err) {
    console.error('Could not create admin:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
