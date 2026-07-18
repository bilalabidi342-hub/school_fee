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

// PAGE: manage extra charges
router.get('/manage', (req, res) => {
  const classes = db.prepare('SELECT * FROM classes ORDER BY id').all();
  const now = new Date();
  const selectedYear = parseInt(req.query.year || now.getFullYear());
  const selectedMonth = parseInt(req.query.month || (now.getMonth() + 1));
  const selectedClass = req.query.class_id || '';

  let payments = [];
  if (selectedClass) {
    payments = db.prepare(`
      SELECT payments.*, students.name AS student_name,
             students.roll_number, students.section,
             classes.name AS class_name
      FROM payments
      JOIN students ON payments.student_id = students.id
      JOIN classes ON students.class_id = classes.id
      WHERE payments.year = ? AND payments.month = ?
        AND students.class_id = ?
      ORDER BY students.roll_number
    `).all(selectedYear, selectedMonth, selectedClass);
  }

  renderInLayout(res, 'extra-charges.ejs', 'Extra Charges', 'extra-charges', {
    classes, payments, selectedYear, selectedMonth,
    selectedClass,
    error: req.query.error || null,
    success: req.query.success || null
  });
});

// POST: save extra charges for a batch of students
router.post('/save', (req, res) => {
  const { year, month, class_id, charges } = req.body;

  // charges comes as array of objects: [{payment_id, books_fee, uniform_fee, misc_fee}]
  let chargesArray = [];
  if (typeof charges === 'string') {
    try { chargesArray = JSON.parse(charges); } catch(e) { chargesArray = []; }
  } else if (Array.isArray(charges)) {
    chargesArray = charges;
  }

  const update = db.prepare(`
    UPDATE payments SET
      books_fee = ?,
      uniform_fee = ?,
      misc_fee = ?
    WHERE id = ?
  `);

  let updated = 0;
  const updateMany = db.transaction((items) => {
    for (const item of items) {
      update.run(
        parseFloat(item.books_fee) || 0,
        parseFloat(item.uniform_fee) || 0,
        parseFloat(item.misc_fee) || 0,
        item.payment_id
      );
      updated++;
    }
  });

  try {
    updateMany(chargesArray);
    res.redirect(`/extra-charges/manage?year=${year}&month=${month}&class_id=${class_id}&success=${updated}+students+updated`);
  } catch(e) {
    console.error(e);
    res.redirect(`/extra-charges/manage?year=${year}&month=${month}&class_id=${class_id}&error=Something+went+wrong`);
  }
});

module.exports = router;