const express = require('express');
const path = require('path');
const db = require('./db');
const importRouter = require('./routes/import');

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/import', importRouter);

// Helper: render a page inside the layout
function renderPage(res, page, title, data = {}) {
  require('ejs').renderFile(
    path.join(__dirname, 'views', page + '.ejs'),
    data,
    {},
    (err, str) => {
      if (err) { console.error(err); return res.status(500).send('Template error: ' + err.message); }
      res.render('layout', { title, page, body: str, ...data });
    }
  );
}

// Dashboard
app.get('/', (req, res) => {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const monthName = now.toLocaleString('default', { month: 'long' });

  const summary = db.prepare(`
    SELECT COUNT(*) AS total_paid, SUM(amount_paid) AS grand_total
    FROM payments WHERE year = ? AND month = ? AND status = 'paid'
  `).get(year, month);

  const totalStudents = db.prepare(`
    SELECT COUNT(*) AS count FROM payments WHERE year = ? AND month = ?
  `).get(year, month);

  const deadline = db.prepare(`
    SELECT * FROM fee_deadlines WHERE year = ? AND month = ?
  `).get(year, month);

  const today = new Date().toISOString().split('T')[0];
  const isPastDeadline = deadline && today > deadline.due_date;

  renderPage(res, 'dashboard', 'Dashboard', {
    year, month, monthName,
    totalStudents: totalStudents.count,
    totalPaid: summary.total_paid || 0,
    totalUnpaid: totalStudents.count - (summary.total_paid || 0),
    totalCollected: summary.grand_total || 0,
    deadline,
    isPastDeadline
  });
});

// Generate payment rows (dashboard button)
app.post('/payments/generate', (req, res) => {
  const { year, month } = req.body;
  const activeStudents = db.prepare(`SELECT id, monthly_fee FROM students WHERE status = 'active'`).all();
  const existing = db.prepare(`SELECT student_id FROM payments WHERE year = ? AND month = ?`).all(year, month);
  const existingIds = new Set(existing.map(r => r.student_id));
  const insert = db.prepare(`INSERT INTO payments (student_id, year, month, amount_due, status) VALUES (?, ?, ?, ?, 'unpaid')`);
  for (const s of activeStudents) {
    if (!existingIds.has(s.id)) insert.run(s.id, year, month, s.monthly_fee);
  }
  res.redirect('/');
});

// Route files
const classesRouter = require('./routes/classes');
const studentsRouter = require('./routes/students');
const paymentsRouter = require('./routes/payments');
const deadlinesRouter = require('./routes/deadlines');
const extraChargesRouter = require('./routes/extra-charges');
const reportsRouter = require('./routes/reports');

app.use('/classes', classesRouter);
app.use('/students', studentsRouter);
app.use('/payments', paymentsRouter);
app.use('/deadlines', deadlinesRouter);
app.use('/extra-charges', extraChargesRouter);
app.use('/reports', reportsRouter);

const PORT = 3000;
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});