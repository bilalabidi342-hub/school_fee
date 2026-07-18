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

// PAGE: list all active students
router.get('/manage', (req, res) => {
  const classes = db.prepare('SELECT * FROM classes ORDER BY id').all();
  const { class_id } = req.query;

  let query = `
    SELECT students.*, classes.name AS class_name
    FROM students
    JOIN classes ON students.class_id = classes.id
    WHERE students.status = 'active'
  `;
  const params = [];
  if (class_id) { query += ' AND students.class_id = ?'; params.push(class_id); }
  query += ' ORDER BY classes.id, students.roll_number';

  const students = db.prepare(query).all(...params);
  renderInLayout(res, 'students-list.ejs', 'All Students', 'students', {
    students, classes, selectedClass: class_id || ''
  });
});

// PAGE: alumni — left and graduated students
router.get('/alumni', (req, res) => {
  const { tab } = req.query;
  const activeTab = tab || 'left';

  const leftStudents = db.prepare(`
    SELECT students.*, classes.name AS class_name
    FROM students
    JOIN classes ON students.class_id = classes.id
    WHERE students.status = 'left'
    ORDER BY students.leaving_date DESC
  `).all();

  const graduatedStudents = db.prepare(`
    SELECT students.*, classes.name AS class_name
    FROM students
    JOIN classes ON students.class_id = classes.id
    WHERE students.status = 'graduated'
    ORDER BY students.graduation_year DESC, students.name
  `).all();

  renderInLayout(res, 'alumni.ejs', 'Alumni & Left Students', 'alumni', {
    leftStudents, graduatedStudents, activeTab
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

  let siblings = [];
  if (student.father_nic && student.father_nic.trim() !== '') {
    siblings = db.prepare(`
      SELECT students.*, classes.name AS class_name
      FROM students
      JOIN classes ON students.class_id = classes.id
      WHERE students.father_nic = ?
        AND students.id != ?
    `).all(student.father_nic, student.id);
  }

  const payments = db.prepare(`
    SELECT * FROM payments
    WHERE student_id = ?
    ORDER BY year DESC, month DESC
    LIMIT 12
  `).all(student.id);

  renderInLayout(res, 'student-profile.ejs', student.name, 'students', {
    student, siblings, payments
  });
});

// PAGE: add student form
router.get('/add', (req, res) => {
  const classes = db.prepare('SELECT * FROM classes ORDER BY id').all();
  const sections = db.prepare('SELECT * FROM sections ORDER BY name').all();
  renderInLayout(res, 'student-add.ejs', 'Add Student', 'add-student', {
    classes, sections, error: null, success: null
  });
});

// POST: handle add student
router.post('/add', (req, res) => {
  const {
    name, father_name, mother_name, father_nic,
    father_occupation, mother_occupation, bay_form_cnic,
    gender, date_of_birth, allergy, previous_school,
    section, class_id, roll_number, reg_number, monthly_fee, admission_date
  } = req.body;

  const classes = db.prepare('SELECT * FROM classes ORDER BY id').all();
  const sections = db.prepare('SELECT * FROM sections ORDER BY name').all();

  const renderForm = (error, success) => {
    renderInLayout(res, 'student-add.ejs', 'Add Student', 'add-student', {
      classes, sections, error, success
    });
  };

  if (!name || !class_id || !roll_number || !monthly_fee || !admission_date || !gender) {
    return renderForm('Name, class, roll number, gender, monthly fee and admission date are required.', null);
  }

  try {
    db.prepare(`
      INSERT INTO students
        (reg_number, name, father_name, mother_name, father_nic,
         father_occupation, mother_occupation, bay_form_cnic,
         gender, date_of_birth, allergy, previous_school,
         section, class_id, roll_number, monthly_fee, status, admission_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
    `).run(
      reg_number?.trim() || null,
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
      section || null,
      class_id,
      roll_number.trim(),
      monthly_fee,
      admission_date
    );
    renderForm(null, `Student "${name}" added successfully.`);
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return renderForm('This roll number already exists in the selected class.', null);
    }
    console.error(err);
    renderForm('Something went wrong. Please try again.', null);
  }
});

// PAGE: edit student form
router.get('/edit/:id', (req, res) => {
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(req.params.id);
  if (!student) return res.status(404).send('Student not found');
  const classes = db.prepare('SELECT * FROM classes ORDER BY id').all();
  const sections = db.prepare('SELECT * FROM sections ORDER BY name').all();
  renderInLayout(res, 'student-edit.ejs', 'Edit Student', 'students', {
    student, classes, sections, error: null, success: null
  });
});

// POST: handle edit student
router.post('/edit/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM students WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).send('Student not found');

  const {
    name, father_name, mother_name, father_nic,
    father_occupation, mother_occupation, bay_form_cnic,
    gender, date_of_birth, allergy, previous_school,
    section, class_id, roll_number, reg_number, monthly_fee, admission_date
  } = req.body;

  const classes = db.prepare('SELECT * FROM classes ORDER BY id').all();
  const sections = db.prepare('SELECT * FROM sections ORDER BY name').all();

  try {
    db.prepare(`
      UPDATE students SET
        reg_number = ?, name = ?, father_name = ?, mother_name = ?,
        father_nic = ?, father_occupation = ?, mother_occupation = ?,
        bay_form_cnic = ?, gender = ?, date_of_birth = ?,
        allergy = ?, previous_school = ?, section = ?,
        class_id = ?, roll_number = ?, monthly_fee = ?, admission_date = ?
      WHERE id = ?
    `).run(
      reg_number?.trim() || null,
      name?.trim() || existing.name,
      father_name?.trim() || null,
      mother_name?.trim() || null,
      father_nic?.trim() || null,
      father_occupation?.trim() || null,
      mother_occupation?.trim() || null,
      bay_form_cnic?.trim() || null,
      gender || existing.gender,
      date_of_birth || null,
      allergy?.trim() || null,
      previous_school?.trim() || null,
      section || null,
      class_id || existing.class_id,
      roll_number?.trim() || existing.roll_number,
      monthly_fee || existing.monthly_fee,
      admission_date || existing.admission_date,
      req.params.id
    );
    renderInLayout(res, 'student-edit.ejs', 'Edit Student', 'students', {
      student: db.prepare('SELECT * FROM students WHERE id = ?').get(req.params.id),
      classes, sections, error: null, success: 'Student record updated successfully.'
    });
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return renderInLayout(res, 'student-edit.ejs', 'Edit Student', 'students', {
        student: existing, classes, sections,
        error: 'This roll number already exists in the selected class.', success: null
      });
    }
    console.error(err);
    renderInLayout(res, 'student-edit.ejs', 'Edit Student', 'students', {
      student: existing, classes, sections,
      error: 'Something went wrong.', success: null
    });
  }
});

// POST: mark student as left
router.post('/mark-left/:id', (req, res) => {
  const { leaving_date, leaving_reason } = req.body;
  if (!leaving_date || !leaving_reason) {
    return res.redirect(`/students/profile/${req.params.id}?error=Leaving+date+and+reason+are+required`);
  }
  db.prepare(`
    UPDATE students SET status = 'left', leaving_date = ?, leaving_reason = ? WHERE id = ?
  `).run(leaving_date, leaving_reason, req.params.id);
  res.redirect(`/students/profile/${req.params.id}`);
});

// POST: mark student as graduated
router.post('/mark-graduated/:id', (req, res) => {
  const { graduation_year } = req.body;
  if (!graduation_year) {
    return res.redirect(`/students/profile/${req.params.id}?error=Graduation+year+is+required`);
  }
  db.prepare(`
    UPDATE students SET status = 'graduated', graduation_year = ? WHERE id = ?
  `).run(graduation_year, req.params.id);
  res.redirect('/students/alumni?tab=graduated');
});

// POST: reactivate a student
router.post('/reactivate/:id', (req, res) => {
  db.prepare(`
    UPDATE students SET status = 'active', leaving_date = NULL,
    leaving_reason = NULL, graduation_year = NULL WHERE id = ?
  `).run(req.params.id);
  res.redirect(`/students/profile/${req.params.id}`);
});

// API: GET all students JSON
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

// API: GET single student JSON — must be last
router.get('/:id', (req, res) => {
  const student = db.prepare(`
    SELECT students.*, classes.name AS class_name
    FROM students JOIN classes ON students.class_id = classes.id
    WHERE students.id = ?
  `).get(req.params.id);
  if (!student) return res.status(404).json({ error: 'Student not found' });
  res.json(student);
});

module.exports = router;