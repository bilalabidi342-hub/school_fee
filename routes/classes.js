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

// PAGE: manage classes
router.get('/manage', (req, res) => {
  const classes = db.prepare(`
    SELECT classes.*,
           COUNT(CASE WHEN students.status = 'active' THEN 1 END) AS student_count
    FROM classes
    LEFT JOIN students ON students.class_id = classes.id
    GROUP BY classes.id
    ORDER BY classes.id
  `).all();

  const sections = db.prepare('SELECT * FROM sections ORDER BY name').all();

  renderInLayout(res, 'classes.ejs', 'Manage Classes', 'classes', {
    classes, sections,
    error: req.query.error || null,
    success: req.query.success || null
  });
});

// POST: add a new class
router.post('/manage', (req, res) => {
  const { name } = req.body;
  if (!name || name.trim() === '') {
    return res.redirect('/classes/manage?error=Class+name+is+required');
  }
  try {
    db.prepare('INSERT INTO classes (name) VALUES (?)').run(name.trim());
    res.redirect('/classes/manage?success=Class+added+successfully');
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.redirect('/classes/manage?error=A+class+with+this+name+already+exists');
    }
    res.redirect('/classes/manage?error=Something+went+wrong');
  }
});

// POST: set default fee for a class and update all active students in it
router.post('/set-fee/:id', (req, res) => {
  const { default_fee } = req.body;
  const classId = req.params.id;

  if (!default_fee || isNaN(default_fee)) {
    return res.redirect('/classes/manage?error=Invalid+fee+amount');
  }

  // Update the class default fee
  db.prepare('UPDATE classes SET default_fee = ? WHERE id = ?').run(default_fee, classId);

  // Auto-update all active students in this class
  const result = db.prepare(`
    UPDATE students SET monthly_fee = ?
    WHERE class_id = ? AND status = 'active'
  `).run(default_fee, classId);

  res.redirect(`/classes/manage?success=Fee+updated+for+class+and+${result.changes}+students`);
});

// POST: add a new section
router.post('/sections', (req, res) => {
  const { name } = req.body;
  if (!name || name.trim() === '') {
    return res.redirect('/classes/manage?error=Section+name+is+required');
  }
  try {
    db.prepare('INSERT INTO sections (name) VALUES (?)').run(name.trim());
    res.redirect('/classes/manage?success=Section+added+successfully');
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.redirect('/classes/manage?error=This+section+already+exists');
    }
    res.redirect('/classes/manage?error=Something+went+wrong');
  }
});

// API: GET all classes JSON
router.get('/', (req, res) => {
  const classes = db.prepare('SELECT * FROM classes ORDER BY name').all();
  res.json(classes);
});

// API: GET single class fee (used by add student form)
router.get('/:id/fee', (req, res) => {
  const cls = db.prepare('SELECT default_fee FROM classes WHERE id = ?').get(req.params.id);
  if (!cls) return res.status(404).json({ error: 'Class not found' });
  res.json({ default_fee: cls.default_fee });
});

module.exports = router;