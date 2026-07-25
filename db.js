const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, 'school.db'));

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS classes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    default_fee REAL
  );

  CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reg_number TEXT UNIQUE,
    name TEXT NOT NULL,
    father_name TEXT,
    mother_name TEXT,
    father_nic TEXT,
    father_occupation TEXT,
    mother_occupation TEXT,
    bay_form_cnic TEXT,
    gender TEXT,
    date_of_birth TEXT,
    allergy TEXT,
    previous_school TEXT,
    section TEXT,
    class_id INTEGER NOT NULL,
    roll_number TEXT NOT NULL,
    monthly_fee REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    admission_date TEXT NOT NULL,
    leaving_date TEXT,
    leaving_reason TEXT,
    graduation_year INTEGER,
    FOREIGN KEY (class_id) REFERENCES classes(id),
    UNIQUE (class_id, roll_number)
  );

  CREATE TABLE IF NOT EXISTS banks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE
  );

  CREATE TABLE IF NOT EXISTS sections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE
  );

  CREATE TABLE IF NOT EXISTS admin (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS fee_deadlines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    due_date TEXT NOT NULL,
    UNIQUE (year, month)
  );

  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    amount_due REAL NOT NULL,
    fine_amount REAL NOT NULL DEFAULT 0,
    amount_paid REAL,
    paid_date TEXT,
    bank_used TEXT,
    status TEXT NOT NULL DEFAULT 'unpaid',
    receipt_number TEXT,
    books_fee REAL NOT NULL DEFAULT 0,
    uniform_fee REAL NOT NULL DEFAULT 0,
    misc_fee REAL NOT NULL DEFAULT 0,
    books_paid INTEGER NOT NULL DEFAULT 0,
    uniform_paid INTEGER NOT NULL DEFAULT 0,
    misc_paid INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (student_id) REFERENCES students(id),
    UNIQUE (student_id, year, month)
  );
`);

const bankCount = db.prepare('SELECT COUNT(*) AS count FROM banks').get();
if (bankCount.count === 0) {
  const insertBank = db.prepare('INSERT INTO banks (name) VALUES (?)');
  insertBank.run('BAH');
  insertBank.run('HBL');
  insertBank.run('ABL');
  console.log('Seeded default banks: BAH, HBL, ABL');
}

module.exports = db;