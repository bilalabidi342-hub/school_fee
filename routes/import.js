const express = require('express');
const router = express.Router();
const db = require('../db');
const XLSX = require('xlsx');
const multer = require('multer');
const path = require('path');
const ejs = require('ejs');

// Store uploaded file in memory
const upload = multer({ storage: multer.memoryStorage() });

function renderInLayout(res, view, title, page, data) {
  ejs.renderFile(path.join(__dirname, '../views', view), data, {}, (err, str) => {
    if (err) { console.error(err); return res.status(500).send(err.message); }
    res.render('layout', { title, page, body: str });
  });
}

// PAGE: import students
router.get('/', (req, res) => {
  const classes = db.prepare('SELECT * FROM classes ORDER BY id').all();
  const sections = db.prepare('SELECT * FROM sections ORDER BY name').all();
  renderInLayout(res, 'import.ejs', 'Import Students', 'import', {
    classes, sections,
    step: 'upload',
    error: req.query.error || null,
    success: req.query.success || null
  });
});

// POST: upload Excel file and show column mapping
router.post('/upload', upload.single('excel_file'), (req, res) => {
  if (!req.file) {
    return res.redirect('/import?error=No+file+uploaded');
  }

  try {
    const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });

    if (rows.length === 0) {
      return res.redirect('/import?error=Excel+file+is+empty');
    }

    // Get column names from first row
    const columns = Object.keys(rows[0]);

    // Store rows in session-like way using a temp file approach
    // We'll pass the data through a hidden form
    const classes = db.prepare('SELECT * FROM classes ORDER BY id').all();
    const sections = db.prepare('SELECT * FROM sections ORDER BY name').all();

    // Our required fields
    const requiredFields = [
      { key: 'name', label: 'Student Name', required: true },
      { key: 'father_name', label: "Father's Name", required: false },
      { key: 'mother_name', label: "Mother's Name", required: false },
      { key: 'gender', label: 'Gender', required: false },
      { key: 'date_of_birth', label: 'Date of Birth', required: false },
      { key: 'reg_number', label: 'Registration Number', required: false },
      { key: 'roll_number', label: 'Roll Number', required: true },
      { key: 'class_name', label: 'Class Name', required: false },
      { key: 'section', label: 'Section', required: false },
      { key: 'monthly_fee', label: 'Monthly Fee', required: false },
      { key: 'admission_date', label: 'Admission Date', required: false },
      { key: 'father_nic', label: "Father's CNIC", required: false },
      { key: 'father_occupation', label: "Father's Occupation", required: false },
      { key: 'mother_occupation', label: "Mother's Occupation", required: false },
      { key: 'bay_form_cnic', label: 'B-Form / CNIC', required: false },
      { key: 'allergy', label: 'Allergy', required: false },
      { key: 'previous_school', label: 'Previous School', required: false },
    ];

    // Try to auto-match columns
    const autoMap = {};
    const colLower = columns.map(c => ({ original: c, lower: c.toLowerCase().replace(/[\s_-]/g, '') }));

    requiredFields.forEach(field => {
      const fieldLower = field.key.replace(/_/g, '');
      const labelLower = field.label.toLowerCase().replace(/[\s']/g, '');
      const match = colLower.find(c =>
        c.lower === fieldLower ||
        c.lower.includes(fieldLower) ||
        c.lower === labelLower ||
        c.lower.includes(labelLower)
      );
      if (match) autoMap[field.key] = match.original;
    });

    // Preview first 3 rows
    const preview = rows.slice(0, 3);

    renderInLayout(res, 'import.ejs', 'Import Students — Map Columns', 'import', {
      classes, sections,
      step: 'map',
      columns,
      requiredFields,
      autoMap,
      preview,
      rowCount: rows.length,
      rawData: JSON.stringify(rows),
      error: null,
      success: null
    });

  } catch (err) {
    console.error(err);
    res.redirect('/import?error=Could+not+read+Excel+file.+Make+sure+it+is+a+valid+.xlsx+or+.xls+file');
  }
});

// POST: confirm mapping and import students
router.post('/confirm', (req, res) => {
  const { mapping, rawData, default_class_id, default_section, default_monthly_fee } = req.body;
  const classes = db.prepare('SELECT * FROM classes ORDER BY id').all();
  const sections = db.prepare('SELECT * FROM sections ORDER BY name').all();

  let rows;
  try {
    rows = JSON.parse(rawData);
  } catch(e) {
    return res.redirect('/import?error=Data+parsing+error.+Please+upload+again');
  }

  // mapping is an object like { name: 'Student Name', father_name: 'Father', ... }
  const map = typeof mapping === 'string' ? JSON.parse(mapping) : mapping;

  const insert = db.prepare(`
    INSERT INTO students (
      reg_number, name, father_name, mother_name, father_nic,
      father_occupation, mother_occupation, bay_form_cnic,
      gender, date_of_birth, allergy, previous_school,
      section, class_id, roll_number, monthly_fee, status, admission_date
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
  `);

  const getClassByName = db.prepare('SELECT id FROM classes WHERE LOWER(name) = LOWER(?)');
  const getClassById = db.prepare('SELECT id FROM classes WHERE id = ?');

  let imported = 0;
  let skipped = 0;
  const errors = [];

  const getValue = (row, fieldKey) => {
    const colName = map[fieldKey];
    if (!colName || colName === '__skip__') return null;
    const val = row[colName];
    return val !== undefined && val !== '' ? String(val).trim() : null;
  };

  const importAll = db.transaction(() => {
    rows.forEach((row, i) => {
      const name = getValue(row, 'name');
      if (!name) { skipped++; errors.push(`Row ${i+2}: Skipped — no student name`); return; }

      // Determine class
      let classId = null;
      const className = getValue(row, 'class_name');
      if (className) {
        const found = getClassByName.get(className);
        if (found) classId = found.id;
      }
      if (!classId && default_class_id) {
        const found = getClassById.get(default_class_id);
        if (found) classId = found.id;
      }
      if (!classId) { skipped++; errors.push(`Row ${i+2}: Skipped "${name}" — no class found`); return; }

      const roll = getValue(row, 'roll_number') || String(i + 1);
      const fee = parseFloat(getValue(row, 'monthly_fee')) || parseFloat(default_monthly_fee) || 0;
      const section = getValue(row, 'section') || default_section || null;

      // Format admission date
      let admDate = getValue(row, 'admission_date');
      if (!admDate) admDate = new Date().toISOString().split('T')[0];

      // Format date of birth
      let dob = getValue(row, 'date_of_birth');

      try {
        insert.run(
          getValue(row, 'reg_number'),
          name,
          getValue(row, 'father_name'),
          getValue(row, 'mother_name'),
          getValue(row, 'father_nic'),
          getValue(row, 'father_occupation'),
          getValue(row, 'mother_occupation'),
          getValue(row, 'bay_form_cnic'),
          getValue(row, 'gender'),
          dob,
          getValue(row, 'allergy'),
          getValue(row, 'previous_school'),
          section,
          classId,
          roll,
          fee,
          admDate
        );
        imported++;
      } catch(e) {
        skipped++;
        if (e.message.includes('UNIQUE')) {
          errors.push(`Row ${i+2}: Skipped "${name}" — duplicate roll number in class`);
        } else {
          errors.push(`Row ${i+2}: Skipped "${name}" — ${e.message}`);
        }
      }
    });
  });

  importAll();

  renderInLayout(res, 'import.ejs', 'Import Complete', 'import', {
    classes, sections,
    step: 'result',
    imported,
    skipped,
    errors: errors.slice(0, 20), // show max 20 errors
    error: null,
    success: null
  });
});

module.exports = router;