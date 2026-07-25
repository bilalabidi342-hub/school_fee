const db = require('./db');
const bcrypt = require('bcrypt');

// Create admin table
db.prepare(`
  CREATE TABLE IF NOT EXISTS admin (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL
  )
`).run();

const existing = db.prepare('SELECT * FROM admin WHERE username = ?').get('admin');
if (existing) {
  console.log('Admin account already exists. Delete it first if you want to reset.');
  process.exit(0);
}

const defaultPassword = 'admin1234';
const hash = bcrypt.hashSync(defaultPassword, 10);

db.prepare('INSERT INTO admin (username, password_hash) VALUES (?, ?)').run('admin', hash);

console.log(' Admin account created successfully');
console.log('   Username: admin');
console.log('   Password: admin1234');
console.log('     Change this password after first login!');