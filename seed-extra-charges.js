const db = require('./db');

const cols = [
  'ALTER TABLE payments ADD COLUMN books_fee REAL NOT NULL DEFAULT 0',
  'ALTER TABLE payments ADD COLUMN uniform_fee REAL NOT NULL DEFAULT 0',
  'ALTER TABLE payments ADD COLUMN misc_fee REAL NOT NULL DEFAULT 0',
  'ALTER TABLE payments ADD COLUMN books_paid INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE payments ADD COLUMN uniform_paid INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE payments ADD COLUMN misc_paid INTEGER NOT NULL DEFAULT 0'
];

cols.forEach(sql => {
  try {
    db.prepare(sql).run();
    console.log('Added:', sql.split('COLUMN ')[1].split(' ')[0]);
  } catch(e) {
    console.log('Skipped (already exists):', sql.split('COLUMN ')[1].split(' ')[0]);
  }
});

console.log('Done');