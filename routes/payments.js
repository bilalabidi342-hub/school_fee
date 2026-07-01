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



module.exports = router;