const express = require('express');
const router = express.Router();
const db = require('../db');
const ejs = require('ejs');
const path = require('path');

function renderInLayout(res, view, title, page, data) {
  ejs.renderFile(path.join(__dirname, '../views', view), data, {}, (err, str) => {
    if (err) { console.error(err); return res.status(500).send(err.message); }
    res.render('layout', { title, page, body: str });
  });
}

// ─── PAGE ROUTES (named, must be FIRST) ─────────────────────────

// PAGE: list all students
router.get('/manage', (req, res) => {
  const classes = db.prepare('SELECT * FROM classes ORDER BY id').all();
  const { class_id } = req.query;

  let query = `
    SELECT students.*, classes.name AS class_name
    FROM students
    JOIN classes ON students.class_id = classes.id
    WHERE 1=1
  `;
  const params = [];
  if (class_id) { query += ' AND students.class_id = ?'; params.push(class_id); }
  query += ' ORDER BY classes.id, students.roll_number';

  const students = db.prepare(query).all(...params);
  renderInLayout(res, 'students-list.ejs', 'All Students', 'students', {
    students, classes, selectedClass: class_id || ''
  });
});

// PAGE: view single student profile with siblings
router.get('/profile/:id', (req, res) => {
  const student = db.prepare(`
    SELECT students.*, classes.name AS class_name
    FROM students
    JOIN classes ON students.class_id = classes.id
    WHERE students.id = ?
  `).get(req.params.id);

  if (!student) return res.status(404).send('Student not found');

  // Find siblings: same father_nic, different student id, only if father_nic exists
  let siblings = [];
  if (student.father_nic && student.father_nic.trim() !== '') {
    siblings = db.prepare(`
      SELECT students.*, classes.name AS class_name
      FROM students
      JOIN classes ON students.class_id = classes.id
      WHERE students.father_nic = ?
        AND students.id != ?
        AND students.status = 'active'
    `).all(student.father_nic, student.id);
  }

  // Recent payment history
  const payments = db.prepare(`
    SELECT * FROM payments
    WHERE student_id = ?
    ORDER BY year DESC, month DESC
    LIMIT 6
  `).all(student.id);

  renderInLayout(res, 'student-profile.ejs', student.name, 'students', {
    student, siblings, payments
  });
});

// PAGE: add student form
router.get('/add', (req, res) => {
  const classes = db.prepare('SELECT * FROM classes ORDER BY id').all();
  renderInLayout(res, 'student-add.ejs', 'Add Student', 'add-student', {
    classes, error: null, success: null
  });
});

// POST: handle add student
router.post('/add', (req, res) => {
  const {
    name, father_name, mother_name, father_nic,
    father_occupation, mother_occupation, bay_form_cnic,
    gender, date_of_birth, allergy, previous_school,
    class_id, roll_number, reg_number, monthly_fee, admission_date
  } = req.body;

  const classes = db.prepare('SELECT * FROM classes ORDER BY id').all();

  const renderForm = (error, success) => {
    renderInLayout(res, 'student-add.ejs', 'Add Student', 'add-student', {
      classes, error, success
    });
  };

  if (!name || !class_id || !roll_number || !monthly_fee || !admission_date || !gender) {
    return renderForm('Name, class, roll number, gender, monthly fee and admission date are required.', null);
  }

  try {
    const reg_number = req.body.reg_number?.trim() || null;

    db.prepare(`
      INSERT INTO students
        (reg_number, name, father_name, mother_name, father_nic,
         father_occupation, mother_occupation, bay_form_cnic,
         gender, date_of_birth, allergy, previous_school,
         class_id, roll_number, monthly_fee, status, admission_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
    `).run(
      reg_number,
      name.trim(),
      father_name?.trim() || null,
      mother_name?.trim() || null,
      father_nic?.trim() || null,
      father_occupation?.trim() || null,
      mother_occupation?.trim() || null,
      bay_form_cnic?.trim() || null,
      gender,
      date_of_birth || null,
      allergy?.trim() || null,
      previous_school?.trim() || null,
      class_id,
      roll_number.trim(),
      monthly_fee,
      admission_date
    );
    renderForm(null, `Student "${name}" added successfully. Registration Number: ${reg_number}`);
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return renderForm('This roll number already exists in the selected class.', null);
    }
    console.error(err);
    renderForm('Something went wrong. Please try again.', null);
  }
});

// ─── API ROUTES (wildcard /:id must be LAST) ─────────────────────

// GET all students JSON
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
  query += ' ORDER BY classes.id, students.roll_number';
  res.json(db.prepare(query).all(...params));
});

// GET single student JSON — MUST be after all named routes
router.get('/:id', (req, res) => {
  const student = db.prepare(`
    SELECT students.*, classes.name AS class_name
    FROM students JOIN classes ON students.class_id = classes.id
    WHERE students.id = ?
  `).get(req.params.id);
  if (!student) return res.status(404).json({ error: 'Student not found' });
  res.json(student);
});

// PUT update student — MUST be after all named routes
router.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM students WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Student not found' });

  const {
    name, father_name, mother_name, father_nic,
    father_occupation, mother_occupation, bay_form_cnic,
    gender, date_of_birth, allergy, previous_school,
    class_id, roll_number, monthly_fee, status, admission_date
  } = req.body;

  try {
    db.prepare(`
      UPDATE students SET
        name = ?, father_name = ?, mother_name = ?, father_nic = ?,
        father_occupation = ?, mother_occupation = ?, bay_form_cnic = ?,
        gender = ?, date_of_birth = ?, allergy = ?, previous_school = ?,
        class_id = ?, roll_number = ?, monthly_fee = ?, status = ?, admission_date = ?
      WHERE id = ?
    `).run(
      name ?? existing.name,
      father_name ?? existing.father_name,
      mother_name ?? existing.mother_name,
      father_nic ?? existing.father_nic,
      father_occupation ?? existing.father_occupation,
      mother_occupation ?? existing.mother_occupation,
      bay_form_cnic ?? existing.bay_form_cnic,
      gender ?? existing.gender,
      date_of_birth ?? existing.date_of_birth,
      allergy ?? existing.allergy,
      previous_school ?? existing.previous_school,
      class_id ?? existing.class_id,
      roll_number ?? existing.roll_number,
      monthly_fee ?? existing.monthly_fee,
      status ?? existing.status,
      admission_date ?? existing.admission_date,
      req.params.id
    );
    res.json({ message: 'Student updated' });
  } catch (err) {
    if (err.message.includes('UNIQUE')) return res.status(400).json({ error: 'Duplicate roll number in this class' });
    res.status(500).json({ error: 'Something went wrong' });
  }
});

module.exports = router;