const db = require('./db');

const cols = [
  'ALTER TABLE students ADD COLUMN leaving_date TEXT',
  'ALTER TABLE students ADD COLUMN leaving_reason TEXT',
  'ALTER TABLE students ADD COLUMN graduation_year INTEGER'
];

cols.forEach(sql => {
  try {
    db.prepare(sql).run();
    console.log('Added:', sql.split('COLUMN ')[1]);
  } catch(e) {
    console.log('Skipped (already exists):', sql.split('COLUMN ')[1]);
  }
});

console.log('Done');