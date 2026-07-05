const express = require('express');
const router = express.Router();
const db = require('../db');

// POST /deadlines - set or update the due date for a given year+month
router.post('/', (req, res) => {
  const { year, month, due_date } = req.body;

  if (!year || !month || !due_date) {
    return res.status(400).json({ error: 'year, month, and due_date are required' });
  }

  const existing = db.prepare('SELECT * FROM fee_deadlines WHERE year = ? AND month = ?').get(year, month);

  if (existing) {
    db.prepare('UPDATE fee_deadlines SET due_date = ? WHERE id = ?').run(due_date, existing.id);
    return res.json({ message: 'Deadline updated', id: existing.id });
  }

  const insert = db.prepare('INSERT INTO fee_deadlines (year, month, due_date) VALUES (?, ?, ?)');
  const result = insert.run(year, month, due_date);
  res.status(201).json({ id: result.lastInsertRowid, message: 'Deadline created' });
});

// GET /deadlines?year=2026&month=6 - get the deadline for a specific month
router.get('/', (req, res) => {
  const { year, month } = req.query;

  if (!year || !month) {
    const all = db.prepare('SELECT * FROM fee_deadlines ORDER BY year, month').all();
    return res.json(all);
  }

  const deadline = db.prepare('SELECT * FROM fee_deadlines WHERE year = ? AND month = ?').get(year, month);
  if (!deadline) {
    return res.status(404).json({ error: 'No deadline set for this month' });
  }
  res.json(deadline);
});


// PAGE: manage deadlines
router.get('/manage', (req, res) => {
  const deadlines = db.prepare('SELECT * FROM fee_deadlines ORDER BY year DESC, month DESC').all();

  const ejs = require('ejs');
  const path = require('path');
  ejs.renderFile(
    path.join(__dirname, '../views/deadlines.ejs'),
    {
      deadlines,
      error: req.query.error || null,
      success: req.query.success || null
    },
    {},
    (err, str) => {
      if (err) { console.error(err); return res.status(500).send(err.message); }
      res.render('layout', { title: 'Fee Deadlines', page: 'deadlines', body: str });
    }
  );
});

// POST: set deadline from page
router.post('/manage', (req, res) => {
  const { year, month, due_date } = req.body;
  if (!year || !month || !due_date) {
    return res.redirect('/deadlines/manage?error=All+fields+are+required');
  }
  try {
    const existing = db.prepare('SELECT * FROM fee_deadlines WHERE year = ? AND month = ?').get(year, month);
    if (existing) {
      db.prepare('UPDATE fee_deadlines SET due_date = ? WHERE id = ?').run(due_date, existing.id);
    } else {
      db.prepare('INSERT INTO fee_deadlines (year, month, due_date) VALUES (?, ?, ?)').run(year, month, due_date);
    }
    res.redirect('/deadlines/manage?success=Deadline+saved+successfully');
  } catch (err) {
    res.redirect('/deadlines/manage?error=Something+went+wrong');
  }
});

module.exports = router;