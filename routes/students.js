const express = require('express');
const router = express.Router();
const db = require('../db');

// ─── PAGE ROUTES (named, must be FIRST) ─────────────────────────

// PAGE: list all students
router.get('/manage', (req, res) => {
  const classes = db.prepare('SELECT * FROM classes ORDER BY name').all();
  const { class_id } = req.query;

  let query = `
    SELECT students.*, classes.name AS class_name
    FROM students
    JOIN classes ON students.class_id = classes.id
    WHERE 1=1
  `;
  const params = [];
  if (class_id) { query += ' AND students.class_id = ?'; params.push(class_id); }
  query += ' ORDER BY classes.name, students.roll_number';

  const students = db.prepare(query).all(...params);

  const ejs = require('ejs');
  ejs.renderFile(
    require('path').join(__dirname, '../views/students-list.ejs'),
    { students, classes, selectedClass: class_id || '' },
    {},
    (err, str) => {
      if (err) { console.error(err); return res.status(500).send(err.message); }
      res.render('layout', { title: 'All Students', page: 'students', body: str });
    }
  );
});

// PAGE: add student form
router.get('/add', (req, res) => {
  const classes = db.prepare('SELECT * FROM classes ORDER BY name').all();
  const ejs = require('ejs');
  ejs.renderFile(
    require('path').join(__dirname, '../views/student-add.ejs'),
    { classes, error: null, success: null },
    {},
    (err, str) => {
      if (err) { console.error(err); return res.status(500).send(err.message); }
      res.render('layout', { title: 'Add Student', page: 'add-student', body: str });
    }
  );
});

// PAGE: handle add student form submission
router.post('/add', (req, res) => {
  const { name, father_name, class_id, roll_number, monthly_fee, admission_date } = req.body;
  const classes = db.prepare('SELECT * FROM classes ORDER BY name').all();
  const ejs = require('ejs');

  const renderForm = (error, success) => {
    ejs.renderFile(
      require('path').join(__dirname, '../views/student-add.ejs'),
      { classes, error, success },
      {},
      (err, str) => {
        if (err) return res.status(500).send(err.message);
        res.render('layout', { title: 'Add Student', page: 'add-student', body: str });
      }
    );
  };

  if (!name || !class_id || !roll_number || !monthly_fee || !admission_date) {
    return renderForm('All fields except father name are required.', null);
  }

  try {
    db.prepare(`
      INSERT INTO students (name, father_name, class_id, roll_number, monthly_fee, status, admission_date)
      VALUES (?, ?, ?, ?, ?, 'active', ?)
    `).run(name.trim(), father_name?.trim() || null, class_id, roll_number.trim(), monthly_fee, admission_date);
    renderForm(null, `Student "${name}" added successfully.`);
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return renderForm('This roll number already exists in the selected class.', null);
    }
    renderForm('Something went wrong. Please try again.', null);
  }
});

// ─── API ROUTES (wildcard /:id must be LAST) ─────────────────────

// GET all students (JSON)
router.get('/', (req, res) => {
  const { class_id, status } = req.query;

  let query = `
    SELECT students.*, classes.name AS class_name
    FROM students
    JOIN classes ON students.class_id = classes.id
    WHERE 1=1
  `;
  const params = [];

  if (class_id) { query += ' AND students.class_id = ?'; params.push(class_id); }
  if (status) { query += ' AND students.status = ?'; params.push(status); }
  query += ' ORDER BY classes.name, students.roll_number';

  const students = db.prepare(query).all(...params);
  res.json(students);
});

// GET single student by ID (JSON) — MUST be after /manage and /add
router.get('/:id', (req, res) => {
  const student = db.prepare(`
    SELECT students.*, classes.name AS class_name
    FROM students
    JOIN classes ON students.class_id = classes.id
    WHERE students.id = ?
  `).get(req.params.id);

  if (!student) {
    return res.status(404).json({ error: 'Student not found' });
  }
  res.json(student);
});

// PUT - update a student — MUST be after /manage and /add
router.put('/:id', (req, res) => {
  const { name, father_name, class_id, roll_number, monthly_fee, status, admission_date } = req.body;

  const existing = db.prepare('SELECT * FROM students WHERE id = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'Student not found' });
  }

  try {
    db.prepare(`
      UPDATE students
      SET name = ?, father_name = ?, class_id = ?, roll_number = ?,
          monthly_fee = ?, status = ?, admission_date = ?
      WHERE id = ?
    `).run(
      name ?? existing.name,
      father_name ?? existing.father_name,
      class_id ?? existing.class_id,
      roll_number ?? existing.roll_number,
      monthly_fee ?? existing.monthly_fee,
      status ?? existing.status,
      admission_date ?? existing.admission_date,
      req.params.id
    );
    res.json({ message: 'Student updated' });
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'This roll number already exists in this class' });
    }
    res.status(500).json({ error: 'Something went wrong' });
  }
});

module.exports = router;