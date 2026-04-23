const express = require('express');
const db = require('../db/database');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

// Get all classes for the logged-in user
// Teachers see classes they teach; students see classes they're enrolled in
router.get('/', authenticate, (req, res) => {
  const { id, role } = req.user;

  let classes;
  if (role === 'teacher') {
    classes = db.prepare(`
      SELECT c.*, u.name as teacher_name,
        (SELECT COUNT(*) FROM enrollments WHERE class_id = c.id) as student_count
      FROM classes c
      JOIN users u ON c.teacher_id = u.id
      WHERE c.teacher_id = ?
      ORDER BY c.created_at DESC
    `).all(id);
  } else {
    classes = db.prepare(`
      SELECT c.*, u.name as teacher_name,
        (SELECT COUNT(*) FROM enrollments WHERE class_id = c.id) as student_count
      FROM classes c
      JOIN users u ON c.teacher_id = u.id
      JOIN enrollments e ON c.id = e.class_id
      WHERE e.student_id = ?
      ORDER BY c.created_at DESC
    `).all(id);
  }

  res.json(classes);
});

// Create a new class (teacher only)
router.post('/', authenticate, requireRole('teacher'), (req, res) => {
  const { name, subject, code } = req.body;
  if (!name || !subject || !code) {
    return res.status(400).json({ error: 'Name, subject, and code are required' });
  }

  try {
    const result = db
      .prepare('INSERT INTO classes (name, subject, code, teacher_id) VALUES (?, ?, ?, ?)')
      .run(name, subject, code.toUpperCase(), req.user.id);
    res.status(201).json({ id: result.lastInsertRowid, name, subject, code: code.toUpperCase() });
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'Class code already exists' });
    }
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get a single class with its students (teacher only, and must own it)
router.get('/:id', authenticate, (req, res) => {
  const classId = req.params.id;
  const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId);
  if (!cls) return res.status(404).json({ error: 'Class not found' });

  // Access check
  if (req.user.role === 'teacher' && cls.teacher_id !== req.user.id) {
    return res.status(403).json({ error: 'Not your class' });
  }
  if (req.user.role === 'student') {
    const enrolled = db
      .prepare('SELECT 1 FROM enrollments WHERE class_id = ? AND student_id = ?')
      .get(classId, req.user.id);
    if (!enrolled) return res.status(403).json({ error: 'Not enrolled in this class' });
  }

  const students = db.prepare(`
    SELECT u.id, u.name, u.email, u.student_id
    FROM users u
    JOIN enrollments e ON u.id = e.student_id
    WHERE e.class_id = ?
    ORDER BY u.name
  `).all(classId);

  res.json({ ...cls, students });
});

// Enroll a student in a class (teacher only)
router.post('/:id/enroll', authenticate, requireRole('teacher'), (req, res) => {
  const classId = req.params.id;
  const { studentEmail } = req.body;
  if (!studentEmail) return res.status(400).json({ error: 'Student email is required' });

  const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId);
  if (!cls) return res.status(404).json({ error: 'Class not found' });
  if (cls.teacher_id !== req.user.id) return res.status(403).json({ error: 'Not your class' });

  const student = db
    .prepare("SELECT * FROM users WHERE email = ? AND role = 'student'")
    .get(studentEmail.toLowerCase());
  if (!student) return res.status(404).json({ error: 'Student not found' });

  try {
    db.prepare('INSERT INTO enrollments (class_id, student_id) VALUES (?, ?)').run(classId, student.id);
    res.status(201).json({ message: 'Student enrolled', studentId: student.id });
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'Student already enrolled' });
    }
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Remove a student from a class (teacher only)
router.delete('/:id/enroll/:studentId', authenticate, requireRole('teacher'), (req, res) => {
  const { id: classId, studentId } = req.params;
  const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId);
  if (!cls) return res.status(404).json({ error: 'Class not found' });
  if (cls.teacher_id !== req.user.id) return res.status(403).json({ error: 'Not your class' });

  db.prepare('DELETE FROM enrollments WHERE class_id = ? AND student_id = ?').run(classId, studentId);
  res.json({ message: 'Student removed' });
});

// Delete a class (teacher only, must own it)
router.delete('/:id', authenticate, requireRole('teacher'), (req, res) => {
  const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(req.params.id);
  if (!cls) return res.status(404).json({ error: 'Class not found' });
  if (cls.teacher_id !== req.user.id) return res.status(403).json({ error: 'Not your class' });

  db.prepare('DELETE FROM classes WHERE id = ?').run(req.params.id);
  res.json({ message: 'Class deleted' });
});

module.exports = router;
