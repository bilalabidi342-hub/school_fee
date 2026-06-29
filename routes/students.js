const express = require('express');
const router = express.Router();
const db = require('../db');

// GET all students, optionally filtered by class_id, joined with class name
router.get('/', (req, res) => {
  const { class_id, status } = req.query;

  let query = `
    SELECT students.*, classes.name AS class_name
    FROM students
    JOIN classes ON students.class_id = classes.id
    WHERE 1=1
  `;
  const params = [];

  if (class_id) {
    query += ' AND students.class_id = ?';
    params.push(class_id);
  }
  if (status) {
    query += ' AND students.status = ?';
    params.push(status);
  }

  query += ' ORDER BY classes.name, students.roll_number';

  const students = db.prepare(query).all(...params);
  res.json(students);
});

// GET a single student by id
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

// POST a new student
router.post('/', (req, res) => {
  const { name, father_name, class_id, roll_number, monthly_fee, admission_date } = req.body;

  if (!name || !class_id || !roll_number || !monthly_fee || !admission_date) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  try {
    const insert = db.prepare(`
      INSERT INTO students (name, father_name, class_id, roll_number, monthly_fee, status, admission_date)
      VALUES (?, ?, ?, ?, ?, 'active', ?)
    `);
    const result = insert.run(
      name.trim(),
      father_name ? father_name.trim() : null,
      class_id,
      roll_number.trim(),
      monthly_fee,
      admission_date
    );
    res.status(201).json({ id: result.lastInsertRowid });
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'This roll number already exists in this class' });
    }
    res.status(500).json({ error: 'Something went wrong' });
  }
});

// PUT - update a student
router.put('/:id', (req, res) => {
  const { name, father_name, class_id, roll_number, monthly_fee, status, admission_date } = req.body;

  const existing = db.prepare('SELECT * FROM students WHERE id = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'Student not found' });
  }

  try {
    db.prepare(`
      UPDATE students
      SET name = ?, father_name = ?, class_id = ?, roll_number = ?, monthly_fee = ?, status = ?, admission_date = ?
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