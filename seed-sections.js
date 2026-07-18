const db = require('./db');

// Add default_fee to classes table
try {
  db.prepare('ALTER TABLE classes ADD COLUMN default_fee REAL').run();
  console.log('Added default_fee to classes');
} catch(e) { console.log('default_fee already exists'); }

// Add section to students table
try {
  db.prepare('ALTER TABLE students ADD COLUMN section TEXT').run();
  console.log('Added section to students');
} catch(e) { console.log('section already exists'); }

// Create sections table (so admin can add custom sections later)
db.prepare(`
  CREATE TABLE IF NOT EXISTS sections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE
  )
`).run();

// Seed default sections
const existing = db.prepare('SELECT COUNT(*) AS count FROM sections').get();
if (existing.count === 0) {
  db.prepare("INSERT INTO sections (name) VALUES ('Red')").run();
  db.prepare("INSERT INTO sections (name) VALUES ('Grey')").run();
  console.log('Seeded sections: Red, Grey');
}

console.log('Done');