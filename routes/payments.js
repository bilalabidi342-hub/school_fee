const express = require('express');
const router = express.Router();
const db = require('../db');

// POST /payments/generate
router.post('/generate', (req, res) => {
  const { year, month } = req.body;
  if (!year || !month) {
    return res.status(400).json({ error: 'year and month are required' });
  }
  const activeStudents = db.prepare(`SELECT id, monthly_fee FROM students WHERE status = 'active'`).all();
  const existing = db.prepare(`SELECT student_id FROM payments WHERE year = ? AND month = ?`).all(year, month);
  const existingIds = new Set(existing.map(r => r.student_id));
  const insert = db.prepare(`INSERT INTO payments (student_id, year, month, amount_due, status) VALUES (?, ?, ?, ?, 'unpaid')`);
  let created = 0, skipped = 0;
  for (const student of activeStudents) {
    if (existingIds.has(student.id)) { skipped++; continue; }
    insert.run(student.id, year, month, student.monthly_fee);
    created++;
  }
  res.json({ created, skipped, message: `Generated payment rows for ${year}-${month}` });
});

// PAGE: record payment
router.get('/record', (req, res) => {
  const classes = db.prepare('SELECT * FROM classes ORDER BY id').all();
  const banks = db.prepare('SELECT * FROM banks').all();
  const { student_id, year, month } = req.query;
  let student = null, payment = null, deadline = null, isPastDeadline = false;
  const now = new Date();
  const selectedYear = parseInt(year || now.getFullYear());
  const selectedMonth = parseInt(month || (now.getMonth() + 1));

  if (student_id) {
    student = db.prepare(`
      SELECT students.*, classes.name AS class_name
      FROM students JOIN classes ON students.class_id = classes.id
      WHERE students.id = ?
    `).get(student_id);
    if (student) {
      payment = db.prepare(`SELECT * FROM payments WHERE student_id = ? AND year = ? AND month = ?`).get(student_id, selectedYear, selectedMonth);
      deadline = db.prepare(`SELECT * FROM fee_deadlines WHERE year = ? AND month = ?`).get(selectedYear, selectedMonth);
      const today = new Date().toISOString().split('T')[0];
      isPastDeadline = deadline && today > deadline.due_date;
    }
  }

  const ejs = require('ejs');
  const path = require('path');
  ejs.renderFile(
    path.join(__dirname, '../views/record-payment.ejs'),
    { classes, banks, student, payment, deadline, isPastDeadline, selectedYear, selectedMonth,
      error: req.query.error || null, success: req.query.success || null },
    {},
    (err, str) => {
      if (err) { console.error(err); return res.status(500).send(err.message); }
      res.render('layout', { title: 'Record Payment', page: 'record-payment', body: str });
    }
  );
});

// PAGE: search students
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
      AND (students.name LIKE ? OR students.roll_number LIKE ? OR COALESCE(students.reg_number, '') LIKE ?)
    ORDER BY classes.id, students.roll_number
    LIMIT 10
  `).all(searchTerm, searchTerm, searchTerm);
  res.json(results);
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
    WHERE payments.year = ? AND payments.month = ? AND payments.status = 'unpaid'
  `;
  const params = [selectedYear, selectedMonth];
  if (class_id) { query += ' AND students.class_id = ?'; params.push(class_id); }
  query += ' ORDER BY classes.id, students.roll_number';

  const defaulters = db.prepare(query).all(...params);
  const deadline = db.prepare(`SELECT * FROM fee_deadlines WHERE year = ? AND month = ?`).get(selectedYear, selectedMonth);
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
    { defaulters, classes, deadline, isPastDeadline, selectedYear, selectedMonth,
      selectedClass: class_id || '', totalUnpaidAmount },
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
           SUM(amount_paid) AS total_collected, SUM(fine_amount) AS total_fines
    FROM payments WHERE year = ? AND month = ? AND status = 'paid'
    GROUP BY bank_used
  `).all(selectedYear, selectedMonth);

  const overall = db.prepare(`
    SELECT COUNT(*) AS total_paid, SUM(amount_paid) AS grand_total, SUM(fine_amount) AS total_fines
    FROM payments WHERE year = ? AND month = ? AND status = 'paid'
  `).get(selectedYear, selectedMonth);

  const totalRows = db.prepare(`SELECT COUNT(*) AS count FROM payments WHERE year = ? AND month = ?`).get(selectedYear, selectedMonth);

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
    GROUP BY classes.id ORDER BY classes.id
  `).all(selectedYear, selectedMonth);

  const ejs = require('ejs');
  const path = require('path');
  ejs.renderFile(
    path.join(__dirname, '../views/monthly-summary.ejs'),
    { selectedYear, selectedMonth, byBank, byClass,
      totalPaid: overall.total_paid || 0,
      totalUnpaid: totalRows.count - (overall.total_paid || 0),
      grandTotal: overall.grand_total || 0,
      totalFines: overall.total_fines || 0,
      totalStudents: totalRows.count },
    {},
    (err, str) => {
      if (err) { console.error(err); return res.status(500).send(err.message); }
      res.render('layout', { title: 'Monthly Summary', page: 'summary', body: str });
    }
  );
});

// API: GET all payments JSON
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
  res.json(db.prepare(query).all(...params));
});

// POST: mark payment as paid (page version)
router.post('/record', (req, res) => {
  const { payment_id, bank_used, paid_date, student_id, year, month } = req.body;
  if (!payment_id || !bank_used) {
    return res.redirect(`/payments/record?student_id=${student_id}&year=${year}&month=${month}&error=Bank+is+required`);
  }
  const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(payment_id);
  if (!payment) return res.redirect(`/payments/record?error=Payment+record+not+found`);
  if (payment.status === 'paid') {
    return res.redirect(`/payments/record?student_id=${student_id}&year=${year}&month=${month}&error=Already+marked+as+paid`);
  }

  const actualPaidDate = paid_date || new Date().toISOString().split('T')[0];
  let fineAmount = 0;
  const deadline = db.prepare(`SELECT * FROM fee_deadlines WHERE year = ? AND month = ?`).get(payment.year, payment.month);
  if (deadline) {
    if (new Date(actualPaidDate) > new Date(deadline.due_date)) {
      fineAmount = payment.amount_due * 0.10;
    }
  }

  const extraCharges = (payment.books_fee || 0) + (payment.uniform_fee || 0) + (payment.misc_fee || 0);
  const totalPaid = payment.amount_due + extraCharges + fineAmount;
  const receiptNumber = `REC-${payment.year}-${payment.month}-${payment.id}`;

  db.prepare(`
    UPDATE payments SET status = 'paid', fine_amount = ?, amount_paid = ?,
    paid_date = ?, bank_used = ?, receipt_number = ?,
    books_paid = 1, uniform_paid = 1, misc_paid = 1
    WHERE id = ?
  `).run(fineAmount, totalPaid, actualPaidDate, bank_used, receiptNumber, payment.id);

  res.redirect(`/payments/record?student_id=${student_id}&year=${year}&month=${month}&success=Payment+recorded.+Receipt:+${receiptNumber}&payment_id=${payment.id}`);
});

// API: POST mark as paid (JSON version)
router.post('/:id/pay', (req, res) => {
  const { bank_used, paid_date } = req.body;
  if (!bank_used) return res.status(400).json({ error: 'bank_used is required' });
  const bank = db.prepare('SELECT * FROM banks WHERE name = ?').get(bank_used);
  if (!bank) return res.status(400).json({ error: 'Invalid bank' });
  const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(req.params.id);
  if (!payment) return res.status(404).json({ error: 'Payment record not found' });
  if (payment.status === 'paid') return res.status(400).json({ error: 'Already paid' });

  const actualPaidDate = paid_date || new Date().toISOString().split('T')[0];
  let fineAmount = 0;
  const deadline = db.prepare(`SELECT * FROM fee_deadlines WHERE year = ? AND month = ?`).get(payment.year, payment.month);
  if (deadline && new Date(actualPaidDate) > new Date(deadline.due_date)) {
    fineAmount = payment.amount_due * 0.10;
  }

  const extraCharges = (payment.books_fee || 0) + (payment.uniform_fee || 0) + (payment.misc_fee || 0);
  const totalPaid = payment.amount_due + extraCharges + fineAmount;
  const receiptNumber = `REC-${payment.year}-${payment.month}-${payment.id}`;

  db.prepare(`
    UPDATE payments SET status = 'paid', fine_amount = ?, amount_paid = ?,
    paid_date = ?, bank_used = ?, receipt_number = ?
    WHERE id = ?
  `).run(fineAmount, totalPaid, actualPaidDate, bank_used, receiptNumber, payment.id);

  res.json({ message: 'Payment recorded', receipt_number: receiptNumber, total_paid: totalPaid });
});

// PAGE: voucher
router.get('/voucher/:id', (req, res) => {
  const payment = db.prepare(`
    SELECT payments.*, students.name AS student_name, students.father_name,
           students.reg_number, students.roll_number, students.monthly_fee,
           classes.name AS class_name
    FROM payments
    JOIN students ON payments.student_id = students.id
    JOIN classes ON students.class_id = classes.id
    WHERE payments.id = ?
  `).get(req.params.id);

  if (!payment) return res.status(404).send('Payment record not found');
  if (payment.status !== 'paid') return res.status(400).send('This payment has not been marked as paid yet');

  const monthNames = ['','January','February','March','April','May','June',
                      'July','August','September','October','November','December'];

  res.send(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8"/>
      <title>Fee Receipt — ${payment.receipt_number}</title>
      <style>
        * { margin:0; padding:0; box-sizing:border-box; }
        body { font-family: 'Segoe UI', Arial, sans-serif; background:#f0f0f0; display:flex; justify-content:center; padding:30px; }
        .voucher { background:#fff; width:680px; padding:40px; box-shadow:0 2px 20px rgba(0,0,0,0.12); }
        .header { text-align:center; border-bottom:3px solid #1a1a1a; padding-bottom:20px; margin-bottom:24px; }
        .header h1 { font-size:26px; font-weight:800; color:#1a1a1a; }
        .header p { font-size:13px; color:#666; margin-top:4px; }
        .receipt-badge { display:inline-block; background:#f5c518; color:#1a1a1a; padding:4px 16px; border-radius:20px; font-weight:700; font-size:13px; margin-top:10px; }
        .section-title { font-size:11px; text-transform:uppercase; letter-spacing:1px; color:#888; font-weight:600; margin-bottom:10px; border-left:3px solid #f5c518; padding-left:8px; }
        .info-grid { display:grid; grid-template-columns:1fr 1fr; gap:6px 24px; margin-bottom:24px; }
        .info-row { display:flex; flex-direction:column; padding:6px 0; border-bottom:1px solid #f5f5f5; }
        .info-row .lbl { font-size:11px; color:#999; text-transform:uppercase; }
        .info-row .val { font-size:14px; color:#1a1a1a; font-weight:600; margin-top:2px; }
        .fee-box { background:#1a1a1a; color:#fff; border-radius:10px; padding:20px 24px; margin-bottom:24px; display:grid; grid-template-columns:repeat(auto-fit, minmax(120px, 1fr)); gap:16px; }
        .fee-item .lbl { font-size:11px; color:rgba(255,255,255,0.5); text-transform:uppercase; }
        .fee-item .val { font-size:16px; font-weight:700; color:#f5c518; margin-top:4px; }
        .fee-item.total .val { font-size:20px; color:#fff; }
        .bank-row { display:flex; justify-content:space-between; align-items:center; background:#fffdf0; border:1px solid #f5c518; border-radius:8px; padding:12px 16px; margin-bottom:24px; }
        .footer { text-align:center; border-top:1px solid #eee; padding-top:16px; color:#aaa; font-size:12px; }
        .stamp { display:inline-block; border:2px solid #22c55e; color:#22c55e; padding:6px 20px; border-radius:6px; font-weight:700; font-size:14px; letter-spacing:2px; transform:rotate(-2deg); margin-bottom:12px; }
        @media print { body { background:#fff; padding:0; } .voucher { box-shadow:none; width:100%; } .no-print { display:none; } }
      </style>
    </head>
    <body>
      <div class="voucher">
        <div class="header">
          <h1>IIUI Fee Manager</h1>
          <p>Official Fee Payment Receipt</p>
          <div class="receipt-badge">${payment.receipt_number}</div>
        </div>
        <p class="section-title">Student Information</p>
        <div class="info-grid">
          <div class="info-row"><span class="lbl">Student Name</span><span class="val">${payment.student_name}</span></div>
          <div class="info-row"><span class="lbl">Father's Name</span><span class="val">${payment.father_name || '—'}</span></div>
          <div class="info-row"><span class="lbl">Class</span><span class="val">${payment.class_name}</span></div>
          <div class="info-row"><span class="lbl">Roll Number</span><span class="val">${payment.roll_number}</span></div>
          ${payment.reg_number ? `<div class="info-row"><span class="lbl">Registration Number</span><span class="val">${payment.reg_number}</span></div>` : ''}
        </div>
        <p class="section-title">Fee Details</p>
        <div class="fee-box">
          <div class="fee-item"><div class="lbl">Base Fee</div><div class="val">Rs ${Number(payment.amount_due).toLocaleString()}</div></div>
          ${payment.books_fee > 0 ? `<div class="fee-item"><div class="lbl">Books Fee</div><div class="val">Rs ${Number(payment.books_fee).toLocaleString()}</div></div>` : ''}
          ${payment.uniform_fee > 0 ? `<div class="fee-item"><div class="lbl">Uniform Fee</div><div class="val">Rs ${Number(payment.uniform_fee).toLocaleString()}</div></div>` : ''}
          ${payment.misc_fee > 0 ? `<div class="fee-item"><div class="lbl">Misc Fee</div><div class="val">Rs ${Number(payment.misc_fee).toLocaleString()}</div></div>` : ''}
          <div class="fee-item"><div class="lbl">Fine (10%)</div><div class="val">${payment.fine_amount > 0 ? 'Rs ' + Number(payment.fine_amount).toLocaleString() : 'None'}</div></div>
          <div class="fee-item total"><div class="lbl">Total Paid</div><div class="val">Rs ${Number(payment.amount_paid).toLocaleString()}</div></div>
        </div>
        <p class="section-title">Payment Information</p>
        <div class="bank-row">
          <div><div style="font-size:12px;color:#888;">Bank</div><div style="font-weight:700;font-size:18px;">${payment.bank_used}</div></div>
          <div style="text-align:center;"><div style="font-size:12px;color:#888;">Fee Month</div><div style="font-weight:700;font-size:16px;">${monthNames[parseInt(payment.month)]} ${payment.year}</div></div>
          <div style="text-align:right;"><div style="font-size:12px;color:#888;">Date Paid</div><div style="font-weight:700;">${payment.paid_date}</div></div>
        </div>
        <div style="text-align:center;margin-bottom:20px;"><div class="stamp">✓ PAID</div></div>
        <div class="footer">
          <p>This is a computer-generated receipt and is valid without a signature.</p>
          <p style="margin-top:4px;">Generated on ${new Date().toLocaleDateString('en-PK', { year:'numeric', month:'long', day:'numeric' })}</p>
        </div>
        <div class="no-print" style="text-align:center;margin-top:24px;">
          <button onclick="window.print()" style="background:#1a1a1a;color:#f5c518;border:none;padding:10px 28px;border-radius:8px;font-size:15px;font-weight:600;cursor:pointer;">🖨️ Print Receipt</button>
          <button onclick="window.close()" style="background:#f0f0f0;color:#444;border:none;padding:10px 20px;border-radius:8px;font-size:15px;cursor:pointer;margin-left:10px;">Close</button>
        </div>
      </div>
    </body>
    </html>
  `);
});

module.exports = router;