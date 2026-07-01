const express = require('express');
const path = require('path');

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (req, res) => {
  res.send('Server is running. Dashboard coming soon.');
});

const classesRouter = require('./routes/classes');
app.use('/classes', classesRouter);

const studentsRouter = require('./routes/students');
app.use('/students', studentsRouter);

const paymentsRouter = require('./routes/payments');
app.use('/payments', paymentsRouter);

const deadlinesRouter = require('./routes/deadlines');
app.use('/deadlines', deadlinesRouter);

const PORT = 3000;
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});