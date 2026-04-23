const express = require('express');
const db = require('../db/database');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/', authenticate, requireRole('teacher'), (req, res) => {
  const students = db.prepare(`
    SELECT id, name, email, student_id, created_at
    FROM users
    WHERE role = 'student'
    ORDER BY name
  `).all();

  res.json(students);
});

module.exports = router;
