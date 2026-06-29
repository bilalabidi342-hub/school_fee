const express = require('express');
const router = express.Router();
const db = require('../db');

// GET all classes (returns JSON for now - we'll build a real page later)
router.get('/', (req, res) => {
  const classes = db.prepare('SELECT * FROM classes ORDER BY name').all();
  res.json(classes);
});

// POST a new class
router.post('/', (req, res) => {
  const { name } = req.body;

  if (!name || name.trim() === '') {
    return res.status(400).json({ error: 'Class name is required' });
  }

  try {
    const insert = db.prepare('INSERT INTO classes (name) VALUES (?)');
    const result = insert.run(name.trim());
    res.status(201).json({ id: result.lastInsertRowid, name: name.trim() });
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'A class with this name already exists' });
    }
    res.status(500).json({ error: 'Something went wrong' });
  }
});

module.exports = router;