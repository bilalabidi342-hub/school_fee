const express = require('express');
const router = express.Router();
const db = require('../db');
const XLSX = require('xlsx');
const ejs = require('ejs');
const path = require('path');

function renderInLayout(res, view, title, page, data) {
  ejs.renderFile(path.join(__dirname, '../views', view), data, {}, (err, str) => {
    if (err) { console.error(err); return res.status(500).send(err.message); }
    res.render('layout', { title, page, body: str });
  });
}

const monthNames = ['','January','February','March','April','May','June',
                    'July','August','September','October','November','December'];

// PAGE: export reports
router.get('/export', (req, res) => {
  const classes = db.prepare('SELECT * FROM classes ORDER BY id').all();
  const now = new Date();
  renderInLayout(res, 'export.ejs', 'Export Reports', 'export', {
    classes,
    selectedYear: now.getFullYear(),
    selectedMonth: now.getMonth() + 1
  });
});

// EXPORT: all students
router.get('/export/students', (req, res) => {
  const { class_id } = req.query;

  let query = `
    SELECT students.reg_number, students.name, students.gender,
           students.date_of_birth, students.bay_form_cnic,
           students.father_name, students.father_nic, students.father_occupation,
           students.mother_name, students.mother_occupation,
           students.allergy, students.previous_school,
           classes.name AS class_name, students.section,
           students.roll_number, students.monthly_fee,
           students.admission_date, students.status
    FROM students
    JOIN classes ON students.class_id = classes.id
    WHERE students.status = 'active'
  `;
  const params = [];
  if (class_id) { query += ' AND students.class_id = ?'; params.push(class_id); }
  query += ' ORDER BY classes.id, students.roll_number';

  const students = db.prepare(query).all(...params);

  const rows = students.map(s => ({
    'Reg Number': s.reg_number || '',
    'Name': s.name,
    'Gender': s.gender || '',
    'Date of Birth': s.date_of_birth || '',
    'B-Form/CNIC': s.bay_form_cnic || '',
    'Class': s.class_name,
    'Section': s.section || '',
    'Roll Number': s.roll_number,
    'Monthly Fee': s.monthly_fee,
    'Father Name': s.father_name || '',
    'Father CNIC': s.father_nic || '',
    'Father Occupation': s.father_occupation || '',
    'Mother Name': s.mother_name || '',
    'Mother Occupation': s.mother_occupation || '',
    'Allergy': s.allergy || '',
    'Previous School': s.previous_school || '',
    'Admission Date': s.admission_date,
    'Status': s.status
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);

  // Set column widths
  ws['!cols'] = [
    {wch:15},{wch:25},{wch:10},{wch:15},{wch:20},
    {wch:12},{wch:10},{wch:12},{wch:14},{wch:25},
    {wch:20},{wch:20},{wch:25},{wch:20},{wch:15},
    {wch:25},{wch:15},{wch:10}
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Students');
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  res.setHeader('Content-Disposition', 'attachment; filename="students-export.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buffer);
});

// EXPORT: monthly payment report
router.get('/export/payments', (req, res) => {
  const { year, month, class_id } = req.query;
  if (!year || !month) return res.status(400).send('Year and month are required');

  let query = `
    SELECT students.reg_number, students.name, students.roll_number,
           students.section, classes.name AS class_name,
           payments.amount_due, payments.books_fee, payments.uniform_fee,
           payments.misc_fee, payments.fine_amount, payments.amount_paid,
           payments.status, payments.bank_used, payments.paid_date,
           payments.receipt_number
    FROM payments
    JOIN students ON payments.student_id = students.id
    JOIN classes ON students.class_id = classes.id
    WHERE payments.year = ? AND payments.month = ?
  `;
  const params = [year, month];
  if (class_id) { query += ' AND students.class_id = ?'; params.push(class_id); }
  query += ' ORDER BY classes.id, students.roll_number';

  const payments = db.prepare(query).all(...params);

  const rows = payments.map(p => ({
    'Reg Number': p.reg_number || '',
    'Student Name': p.name,
    'Class': p.class_name,
    'Section': p.section || '',
    'Roll Number': p.roll_number,
    'Monthly Fee': p.amount_due,
    'Books Fee': p.books_fee || 0,
    'Uniform Fee': p.uniform_fee || 0,
    'Misc Fee': p.misc_fee || 0,
    'Fine': p.fine_amount || 0,
    'Total Paid': p.amount_paid || 0,
    'Status': p.status,
    'Bank': p.bank_used || '',
    'Paid Date': p.paid_date || '',
    'Receipt No': p.receipt_number || ''
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    {wch:15},{wch:25},{wch:12},{wch:10},{wch:12},
    {wch:14},{wch:12},{wch:14},{wch:12},{wch:10},
    {wch:12},{wch:10},{wch:8},{wch:12},{wch:18}
  ];

  const sheetName = `${monthNames[parseInt(month)]} ${year}`;
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  res.setHeader('Content-Disposition', `attachment; filename="payments-${year}-${month}.xlsx"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buffer);
});

// EXPORT: defaulters report
router.get('/export/defaulters', (req, res) => {
  const { year, month, class_id } = req.query;
  if (!year || !month) return res.status(400).send('Year and month are required');

  let query = `
    SELECT students.reg_number, students.name, students.father_name,
           students.roll_number, students.section,
           classes.name AS class_name,
           payments.amount_due, payments.books_fee,
           payments.uniform_fee, payments.misc_fee
    FROM payments
    JOIN students ON payments.student_id = students.id
    JOIN classes ON students.class_id = classes.id
    WHERE payments.year = ? AND payments.month = ?
      AND payments.status = 'unpaid'
  `;
  const params = [year, month];
  if (class_id) { query += ' AND students.class_id = ?'; params.push(class_id); }
  query += ' ORDER BY classes.id, students.roll_number';

  const defaulters = db.prepare(query).all(...params);

  const deadline = db.prepare(
    'SELECT * FROM fee_deadlines WHERE year = ? AND month = ?'
  ).get(year, month);

  const today = new Date().toISOString().split('T')[0];
  const isPastDeadline = deadline && today > deadline.due_date;

  const rows = defaulters.map(d => {
    const fine = isPastDeadline ? d.amount_due * 0.10 : 0;
    const total = d.amount_due + (d.books_fee||0) + (d.uniform_fee||0) + (d.misc_fee||0) + fine;
    return {
      'Reg Number': d.reg_number || '',
      'Student Name': d.name,
      'Father Name': d.father_name || '',
      'Class': d.class_name,
      'Section': d.section || '',
      'Roll Number': d.roll_number,
      'Monthly Fee': d.amount_due,
      'Books Fee': d.books_fee || 0,
      'Uniform Fee': d.uniform_fee || 0,
      'Misc Fee': d.misc_fee || 0,
      'Fine (10%)': fine,
      'Total Owed': total
    };
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    {wch:15},{wch:25},{wch:25},{wch:12},{wch:10},
    {wch:12},{wch:14},{wch:12},{wch:14},{wch:12},
    {wch:12},{wch:14}
  ];

  XLSX.utils.book_append_sheet(wb, ws, `Defaulters ${monthNames[parseInt(month)]} ${year}`);
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  res.setHeader('Content-Disposition', `attachment; filename="defaulters-${year}-${month}.xlsx"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buffer);
});

module.exports = router;