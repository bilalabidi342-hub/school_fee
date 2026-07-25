const express = require('express');
const path = require('path');
const session = require('express-session');
const bcrypt = require('bcrypt');
const db = require('./db');

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Session setup
app.use(session({
  secret: 'iiui-fee-manager-secret-2026',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 8 * 60 * 60 * 1000 } // 8 hours
}));

// Auth middleware — protects every route
function requireLogin(req, res, next) {
  if (req.session && req.session.loggedIn) return next();
  res.redirect('/login');
}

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

// ─── PUBLIC ROUTES (no login required) ──────────────────────────

// GET login page
app.get('/login', (req, res) => {
  if (req.session && req.session.loggedIn) return res.redirect('/');
  res.render('login', { error: null, title: 'Login — IIUI Fee Manager' });
});

// POST login
app.post('/login', (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.render('login', { error: 'Username and password are required.', title: 'Login — IIUI Fee Manager' });
  }

  const admin = db.prepare('SELECT * FROM admin WHERE username = ?').get(username.trim());
  if (!admin) {
    return res.render('login', { error: 'Invalid username or password.', title: 'Login — IIUI Fee Manager' });
  }

  const match = bcrypt.compareSync(password, admin.password_hash);
  if (!match) {
    return res.render('login', { error: 'Invalid username or password.', title: 'Login — IIUI Fee Manager' });
  }

  req.session.loggedIn = true;
  req.session.username = admin.username;
  res.redirect('/');
});

// POST logout
app.post('/logout', (req, res) => {
  req.session.destroy();
  res.redirect('/login');
});

// ─── PROTECTED ROUTES (login required) ──────────────────────────

// Dashboard
app.get('/', requireLogin, (req, res) => {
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
    deadline, isPastDeadline
  });
});

// Generate payment rows
app.post('/payments/generate', requireLogin, (req, res) => {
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

// Change password page
app.get('/change-password', requireLogin, (req, res) => {
  res.render('change-password', {
    error: null, success: null,
    title: 'Change Password — IIUI Fee Manager'
  });
});

app.post('/change-password', requireLogin, (req, res) => {
  const { current_password, new_password, confirm_password } = req.body;
  const admin = db.prepare('SELECT * FROM admin WHERE username = ?').get(req.session.username);

  const render = (error, success) => {
    res.render('change-password', { error, success, title: 'Change Password — IIUI Fee Manager' });
  };

  if (!current_password || !new_password || !confirm_password) {
    return render('All fields are required.', null);
  }
  if (!bcrypt.compareSync(current_password, admin.password_hash)) {
    return render('Current password is incorrect.', null);
  }
  if (new_password.length < 6) {
    return render('New password must be at least 6 characters.', null);
  }
  if (new_password !== confirm_password) {
    return render('New passwords do not match.', null);
  }

  const newHash = bcrypt.hashSync(new_password, 10);
  db.prepare('UPDATE admin SET password_hash = ? WHERE username = ?').run(newHash, req.session.username);
  render(null, 'Password changed successfully.');
});

// Route files — all protected by requireLogin
const classesRouter = require('./routes/classes');
const studentsRouter = require('./routes/students');
const paymentsRouter = require('./routes/payments');
const deadlinesRouter = require('./routes/deadlines');
const extraChargesRouter = require('./routes/extra-charges');
const reportsRouter = require('./routes/reports');
const importRouter = require('./routes/import');

app.use('/classes', requireLogin, classesRouter);
app.use('/students', requireLogin, studentsRouter);
app.use('/payments', requireLogin, paymentsRouter);
app.use('/deadlines', requireLogin, deadlinesRouter);
app.use('/extra-charges', requireLogin, extraChargesRouter);
app.use('/reports', requireLogin, reportsRouter);
app.use('/import', requireLogin, importRouter);

const PORT = 3000;
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});