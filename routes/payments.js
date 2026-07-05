const express = require('express');
const router = express.Router();
const db = require('../db');

// POST /payments/generate - create unpaid payment rows for all active students for a given month
router.post('/generate', (req, res) => {
  const { year, month } = req.body;

  if (!year || !month) {
    return res.status(400).json({ error: 'year and month are required' });
  }

  const activeStudents = db.prepare(`
    SELECT id, monthly_fee FROM students WHERE status = 'active'
  `).all();

  const insert = db.prepare(`
    INSERT INTO payments (student_id, year, month, amount_due, status)
    VALUES (?, ?, ?, ?, 'unpaid')
  `);

  let created = 0;
  let skipped = 0;

  const existing = db.prepare(`
    SELECT student_id FROM payments WHERE year = ? AND month = ?
  `).all(year, month);
  const existingIds = new Set(existing.map(r => r.student_id));

  for (const student of activeStudents) {
    if (existingIds.has(student.id)) {
      skipped++;
      continue;
    }
    insert.run(student.id, year, month, student.monthly_fee);
    created++;
  }

  res.json({ created, skipped, message: `Generated payment rows for ${year}-${month}` });
});

// GET /payments?year=2026&month=6 - list all payments for a month, with student info
router.get('/', (req, res) => {
  const { year, month, status, class_id } = req.query;

  let query = `
    SELECT payments.*, students.name AS student_name, students.roll_number,
           classes.name AS class_name
    FROM payments
    JOIN students ON payments.student_id = students.id
    JOIN classes ON students.class_id = classes.id
    WHERE 1=1
  `;
  const params = [];

  if (year) { query += ' AND payments.year = ?'; params.push(year); }
  if (month) { query += ' AND payments.month = ?'; params.push(month); }
  if (status) { query += ' AND payments.status = ?'; params.push(status); }
  if (class_id) { query += ' AND students.class_id = ?'; params.push(class_id); }

  query += ' ORDER BY classes.name, students.roll_number';

  const rows = db.prepare(query).all(...params);
  res.json(rows);
});

// GET /payments/defaulters?year=2026&month=6 - list unpaid students
router.get('/defaulters', (req, res) => {
  const { year, month, class_id } = req.query;

  if (!year || !month) {
    return res.status(400).json({ error: 'year and month are required' });
  }

  let query = `
    SELECT payments.*, students.name AS student_name,
           students.roll_number, students.father_name,
           classes.name AS class_name
    FROM payments
    JOIN students ON payments.student_id = students.id
    JOIN classes ON students.class_id = classes.id
    WHERE payments.year = ?
      AND payments.month = ?
      AND payments.status = 'unpaid'
  `;
  const params = [year, month];

  if (class_id) {
    query += ' AND students.class_id = ?';
    params.push(class_id);
  }

  query += ' ORDER BY classes.name, students.roll_number';

  const defaulters = db.prepare(query).all(...params);

  // Also attach fine info if deadline has passed
  const deadline = db.prepare(`
    SELECT * FROM fee_deadlines WHERE year = ? AND month = ?
  `).get(year, month);

  const today = new Date().toISOString().split('T')[0];
  const isLate = deadline && today > deadline.due_date;

  res.json({
    total_defaulters: defaulters.length,
    is_past_deadline: isLate,
    due_date: deadline ? deadline.due_date : null,
    defaulters
  });
});



// GET /payments/summary?year=2026&month=6 - monthly totals per bank
router.get('/summary', (req, res) => {
  const { year, month } = req.query;

  if (!year || !month) {
    return res.status(400).json({ error: 'year and month are required' });
  }

  const byBank = db.prepare(`
    SELECT bank_used, COUNT(*) AS total_students,
           SUM(amount_paid) AS total_collected,
           SUM(fine_amount) AS total_fines
    FROM payments
    WHERE year = ? AND month = ? AND status = 'paid'
    GROUP BY bank_used
  `).all(year, month);

  const overall = db.prepare(`
    SELECT COUNT(*) AS total_paid,
           SUM(amount_paid) AS grand_total,
           SUM(fine_amount) AS total_fines
    FROM payments
    WHERE year = ? AND month = ? AND status = 'paid'
  `).get(year, month);

  const totalStudents = db.prepare(`
    SELECT COUNT(*) AS count FROM payments WHERE year = ? AND month = ?
  `).get(year, month);

  res.json({
    year,
    month,
    total_students: totalStudents.count,
    total_paid: overall.total_paid,
    total_unpaid: totalStudents.count - overall.total_paid,
    grand_total_collected: overall.grand_total || 0,
    total_fines_collected: overall.total_fines || 0,
    breakdown_by_bank: byBank
  });
});

// POST /payments/:id/pay - mark a payment as paid
router.post('/:id/pay', (req, res) => {
  const { bank_used, paid_date } = req.body;

  if (!bank_used) {
    return res.status(400).json({ error: 'bank_used is required (BAH, HBL, or ABL)' });
  }

  // Validate bank exists
  const bank = db.prepare('SELECT * FROM banks WHERE name = ?').get(bank_used);
  if (!bank) {
    return res.status(400).json({ error: 'Invalid bank. Must be BAH, HBL, or ABL' });
  }

  // Get the payment row
  const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(req.params.id);
  if (!payment) {
    return res.status(404).json({ error: 'Payment record not found' });
  }
  if (payment.status === 'paid') {
    return res.status(400).json({ error: 'This payment is already marked as paid' });
  }

  // Use today's date if paid_date not provided
  const actualPaidDate = paid_date || new Date().toISOString().split('T')[0];

  // Check if payment is late and calculate fine
  let fineAmount = 0;
  const deadline = db.prepare(`
    SELECT * FROM fee_deadlines WHERE year = ? AND month = ?
  `).get(payment.year, payment.month);

  if (deadline) {
    const deadlineDate = new Date(deadline.due_date);
    const paymentDate = new Date(actualPaidDate);
    if (paymentDate > deadlineDate) {
      fineAmount = payment.amount_due * 0.10;
    }
  }

  const totalPaid = payment.amount_due + fineAmount;

  // Generate receipt number: REC-YEAR-MONTH-PAYMENTID e.g. REC-2026-6-14
  const receiptNumber = `REC-${payment.year}-${payment.month}-${payment.id}`;

  // Update the payment row
  db.prepare(`
    UPDATE payments
    SET status = 'paid',
        fine_amount = ?,
        amount_paid = ?,
        paid_date = ?,
        bank_used = ?,
        receipt_number = ?
    WHERE id = ?
  `).run(fineAmount, totalPaid, actualPaidDate, bank_used, receiptNumber, payment.id);

  res.json({
    message: 'Payment recorded successfully',
    receipt_number: receiptNumber,
    amount_due: payment.amount_due,
    fine_amount: fineAmount,
    total_paid: totalPaid,
    paid_date: actualPaidDate,
    bank_used: bank_used,
    late: fineAmount > 0
  });
});


// PAGE: record payment
router.get('/record', (req, res) => {
  const classes = db.prepare('SELECT * FROM classes ORDER BY id').all();
  const banks = db.prepare('SELECT * FROM banks').all();
  const { student_id, year, month } = req.query;

  let student = null;
  let payment = null;
  let deadline = null;
  let isPastDeadline = false;

  const now = new Date();
  const selectedYear = parseInt(year || now.getFullYear());
  const selectedMonth = parseInt(month || (now.getMonth() + 1));

  if (student_id) {
    student = db.prepare(`
      SELECT students.*, classes.name AS class_name
      FROM students
      JOIN classes ON students.class_id = classes.id
      WHERE students.id = ?
    `).get(student_id);

    if (student) {
      payment = db.prepare(`
        SELECT * FROM payments
        WHERE student_id = ? AND year = ? AND month = ?
      `).get(student_id, selectedYear, selectedMonth);

      deadline = db.prepare(`
        SELECT * FROM fee_deadlines WHERE year = ? AND month = ?
      `).get(selectedYear, selectedMonth);

      const today = new Date().toISOString().split('T')[0];
      isPastDeadline = deadline && today > deadline.due_date;
    }
  }

  const ejs = require('ejs');
  const path = require('path');
  ejs.renderFile(
    path.join(__dirname, '../views/record-payment.ejs'),
    {
      classes, banks, student, payment, deadline,
      isPastDeadline, selectedYear, selectedMonth,
      error: req.query.error || null,
      success: req.query.success || null
    },
    {},
    (err, str) => {
      if (err) { console.error(err); return res.status(500).send(err.message); }
      res.render('layout', { title: 'Record Payment', page: 'record-payment', body: str });
    }
  );
});

// PAGE: search students by name or roll number (used by record payment search)
router.get('/search-students', (req, res) => {
  const { q } = req.query;
  if (!q || q.trim().length < 1) return res.json([]);

  const searchTerm = `%${q.trim()}%`;

  const results = db.prepare(`
    SELECT students.id, students.name, students.roll_number,
           students.reg_number, students.monthly_fee,
           classes.name AS class_name
    FROM students
    JOIN classes ON students.class_id = classes.id
    WHERE students.status = 'active'
      AND (
        students.name LIKE ?
        OR students.roll_number LIKE ?
        OR COALESCE(students.reg_number, '') LIKE ?
      )
    ORDER BY classes.id, students.roll_number
    LIMIT 10
  `).all(searchTerm, searchTerm, searchTerm);

  res.json(results);
});

// POST: mark payment as paid (page version - redirects back)
router.post('/record', (req, res) => {
  const { payment_id, bank_used, paid_date, student_id, year, month } = req.body;

  if (!payment_id || !bank_used) {
    return res.redirect(`/payments/record?student_id=${student_id}&year=${year}&month=${month}&error=Bank+is+required`);
  }

  const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(payment_id);
  if (!payment) {
    return res.redirect(`/payments/record?error=Payment+record+not+found`);
  }
  if (payment.status === 'paid') {
    return res.redirect(`/payments/record?student_id=${student_id}&year=${year}&month=${month}&error=Already+marked+as+paid`);
  }

  const actualPaidDate = paid_date || new Date().toISOString().split('T')[0];

  let fineAmount = 0;
  const deadline = db.prepare(`
    SELECT * FROM fee_deadlines WHERE year = ? AND month = ?
  `).get(payment.year, payment.month);

  if (deadline) {
    const deadlineDate = new Date(deadline.due_date);
    const paymentDate = new Date(actualPaidDate);
    if (paymentDate > deadlineDate) {
      fineAmount = payment.amount_due * 0.10;
    }
  }

  const totalPaid = payment.amount_due + fineAmount;
  const receiptNumber = `REC-${payment.year}-${payment.month}-${payment.id}`;

  db.prepare(`
    UPDATE payments
    SET status = 'paid', fine_amount = ?, amount_paid = ?,
        paid_date = ?, bank_used = ?, receipt_number = ?
    WHERE id = ?
  `).run(fineAmount, totalPaid, actualPaidDate, bank_used, receiptNumber, payment.id);

  res.redirect(`/payments/record?student_id=${student_id}&year=${year}&month=${month}&success=Payment+recorded+successfully.+Receipt:+${receiptNumber}`);
});

// PAGE: defaulters
router.get('/defaulters', (req, res) => {
  const now = new Date();
  const selectedYear = parseInt(req.query.year || now.getFullYear());
  const selectedMonth = parseInt(req.query.month || (now.getMonth() + 1));
  const { class_id } = req.query;

  const classes = db.prepare('SELECT * FROM classes ORDER BY id').all();

  let query = `
    SELECT payments.*, students.name AS student_name,
           students.roll_number, students.father_name,
           students.monthly_fee, classes.name AS class_name,
           classes.id AS class_id_val
    FROM payments
    JOIN students ON payments.student_id = students.id
    JOIN classes ON students.class_id = classes.id
    WHERE payments.year = ?
      AND payments.month = ?
      AND payments.status = 'unpaid'
  `;
  const params = [selectedYear, selectedMonth];

  if (class_id) { query += ' AND students.class_id = ?'; params.push(class_id); }
  query += ' ORDER BY classes.id, students.roll_number';

  const defaulters = db.prepare(query).all(...params);

  const deadline = db.prepare(`
    SELECT * FROM fee_deadlines WHERE year = ? AND month = ?
  `).get(selectedYear, selectedMonth);

  const today = new Date().toISOString().split('T')[0];
  const isPastDeadline = deadline && today > deadline.due_date;

  const totalUnpaidAmount = defaulters.reduce((sum, d) => {
    const fine = isPastDeadline ? d.amount_due * 0.10 : 0;
    return sum + d.amount_due + fine;
  }, 0);

  const ejs = require('ejs');
  const path = require('path');
  ejs.renderFile(
    path.join(__dirname, '../views/defaulters.ejs'),
    {
      defaulters, classes, deadline, isPastDeadline,
      selectedYear, selectedMonth, selectedClass: class_id || '',
      totalUnpaidAmount
    },
    {},
    (err, str) => {
      if (err) { console.error(err); return res.status(500).send(err.message); }
      res.render('layout', { title: 'Defaulters', page: 'defaulters', body: str });
    }
  );
});

// PAGE: monthly summary
router.get('/monthly-summary', (req, res) => {
  const now = new Date();
  const selectedYear = parseInt(req.query.year || now.getFullYear());
  const selectedMonth = parseInt(req.query.month || (now.getMonth() + 1));

  const byBank = db.prepare(`
    SELECT bank_used, COUNT(*) AS total_students,
           SUM(amount_paid) AS total_collected,
           SUM(fine_amount) AS total_fines
    FROM payments
    WHERE year = ? AND month = ? AND status = 'paid'
    GROUP BY bank_used
  `).all(selectedYear, selectedMonth);

  const overall = db.prepare(`
    SELECT COUNT(*) AS total_paid,
           SUM(amount_paid) AS grand_total,
           SUM(fine_amount) AS total_fines
    FROM payments
    WHERE year = ? AND month = ? AND status = 'paid'
  `).get(selectedYear, selectedMonth);

  const totalRows = db.prepare(`
    SELECT COUNT(*) AS count FROM payments WHERE year = ? AND month = ?
  `).get(selectedYear, selectedMonth);

  const byClass = db.prepare(`
    SELECT classes.name AS class_name,
           COUNT(*) AS total_students,
           SUM(CASE WHEN payments.status = 'paid' THEN 1 ELSE 0 END) AS paid_count,
           SUM(CASE WHEN payments.status = 'unpaid' THEN 1 ELSE 0 END) AS unpaid_count,
           SUM(CASE WHEN payments.status = 'paid' THEN payments.amount_paid ELSE 0 END) AS collected
    FROM payments
    JOIN students ON payments.student_id = students.id
    JOIN classes ON students.class_id = classes.id
    WHERE payments.year = ? AND payments.month = ?
    GROUP BY classes.id
    ORDER BY classes.id
  `).all(selectedYear, selectedMonth);

  const ejs = require('ejs');
  const path = require('path');
  ejs.renderFile(
    path.join(__dirname, '../views/monthly-summary.ejs'),
    {
      selectedYear, selectedMonth, byBank, byClass,
      totalPaid: overall.total_paid || 0,
      totalUnpaid: totalRows.count - (overall.total_paid || 0),
      grandTotal: overall.grand_total || 0,
      totalFines: overall.total_fines || 0,
      totalStudents: totalRows.count
    },
    {},
    (err, str) => {
      if (err) { console.error(err); return res.status(500).send(err.message); }
      res.render('layout', { title: 'Monthly Summary', page: 'summary', body: str });
    }
  );
});

module.exports = router;