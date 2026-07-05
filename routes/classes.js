const express = require('express');
const router = express.Router();
const db = require('../db');

// GET all classes (returns JSON for now - we'll build a real page later)
router.get('/', (req, res) => {
  const classes = db.prepare('SELECT * FROM classes ORDER BY name').all();
  res.json(classes);
});

// POST a new class
router.post('/', (req, res) => {
  const { name } = req.body;

  if (!name || name.trim() === '') {
    return res.status(400).json({ error: 'Class name is required' });
  }

  try {
    const insert = db.prepare('INSERT INTO classes (name) VALUES (?)');
    const result = insert.run(name.trim());
    res.status(201).json({ id: result.lastInsertRowid, name: name.trim() });
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'A class with this name already exists' });
    }
    res.status(500).json({ error: 'Something went wrong' });
  }
});


// PAGE: manage classes
router.get('/manage', (req, res) => {
  const classes = db.prepare(`
    SELECT classes.*, COUNT(students.id) AS student_count
    FROM classes
    LEFT JOIN students ON students.class_id = classes.id AND students.status = 'active'
    GROUP BY classes.id
    ORDER BY classes.id
  `).all();

  const ejs = require('ejs');
  const path = require('path');
  ejs.renderFile(
    path.join(__dirname, '../views/classes.ejs'),
    { classes, error: req.query.error || null, success: req.query.success || null },
    {},
    (err, str) => {
      if (err) { console.error(err); return res.status(500).send(err.message); }
      res.render('layout', { title: 'Manage Classes', page: 'classes', body: str });
    }
  );
});

// POST: add a new class from the page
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


module.exports = router;