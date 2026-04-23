const express = require('express');
const db = require('../db/database');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

// Get attendance for a class on a specific date (teacher only)
router.get('/class/:classId', authenticate, requireRole('teacher'), (req, res) => {
  const { classId } = req.params;
  const { date } = req.query;

  const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId);
  if (!cls) return res.status(404).json({ error: 'Class not found' });
  if (cls.teacher_id !== req.user.id) return res.status(403).json({ error: 'Not your class' });

  const targetDate = date || new Date().toISOString().split('T')[0];

  // Get all students in the class with their attendance status for the given date
  const rows = db.prepare(`
    SELECT
      u.id as student_id,
      u.name,
      u.student_id as student_number,
      u.email,
      a.status,
      a.date
    FROM enrollments e
    JOIN users u ON e.student_id = u.id
    LEFT JOIN attendance a ON a.student_id = u.id AND a.class_id = e.class_id AND a.date = ?
    WHERE e.class_id = ?
    ORDER BY u.name
  `).all(targetDate, classId);

  res.json({ date: targetDate, class: cls, records: rows });
});

// Mark attendance (bulk) - teacher only
router.post('/class/:classId/mark', authenticate, requireRole('teacher'), (req, res) => {
  const { classId } = req.params;
  const { date, records } = req.body;

  if (!date || !Array.isArray(records)) {
    return res.status(400).json({ error: 'date and records array are required' });
  }

  const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId);
  if (!cls) return res.status(404).json({ error: 'Class not found' });
  if (cls.teacher_id !== req.user.id) return res.status(403).json({ error: 'Not your class' });

  // Use a transaction with upsert so re-marking the same date updates records
  const upsert = db.prepare(`
    INSERT INTO attendance (class_id, student_id, date, status, marked_by)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(class_id, student_id, date)
    DO UPDATE SET status = excluded.status, marked_by = excluded.marked_by
  `);

  const saveAll = db.transaction((items) => {
    for (const r of items) {
      if (!['present', 'absent', 'late'].includes(r.status)) {
        throw new Error(`Invalid status: ${r.status}`);
      }
      upsert.run(classId, r.studentId, date, r.status, req.user.id);
    }
  });

  try {
    saveAll(records);
    res.json({ message: 'Attendance saved', count: records.length });
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: err.message });
  }
});

// Student's own attendance across all classes
router.get('/my', authenticate, requireRole('student'), (req, res) => {
  const records = db.prepare(`
    SELECT a.*, c.name as class_name, c.subject, c.code
    FROM attendance a
    JOIN classes c ON a.class_id = c.id
    WHERE a.student_id = ?
    ORDER BY a.date DESC, c.name
  `).all(req.user.id);

  res.json(records);
});

// Analytics: attendance stats for a class (teacher only)
router.get('/stats/class/:classId', authenticate, requireRole('teacher'), (req, res) => {
  const { classId } = req.params;
  const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId);
  if (!cls) return res.status(404).json({ error: 'Class not found' });
  if (cls.teacher_id !== req.user.id) return res.status(403).json({ error: 'Not your class' });

  // Per-student stats
  const perStudent = db.prepare(`
    SELECT
      u.id, u.name, u.student_id as student_number,
      COUNT(CASE WHEN a.status = 'present' THEN 1 END) as present,
      COUNT(CASE WHEN a.status = 'absent' THEN 1 END) as absent,
      COUNT(CASE WHEN a.status = 'late' THEN 1 END) as late,
      COUNT(a.id) as total_marked
    FROM enrollments e
    JOIN users u ON e.student_id = u.id
    LEFT JOIN attendance a ON a.student_id = u.id AND a.class_id = e.class_id
    WHERE e.class_id = ?
    GROUP BY u.id, u.name, u.student_id
    ORDER BY u.name
  `).all(classId);

  // Add percentage
  perStudent.forEach(s => {
    s.percentage = s.total_marked > 0
      ? Math.round(((s.present + s.late * 0.5) / s.total_marked) * 100)
      : 0;
  });

  // Daily summary
  const daily = db.prepare(`
    SELECT date,
      COUNT(CASE WHEN status = 'present' THEN 1 END) as present,
      COUNT(CASE WHEN status = 'absent' THEN 1 END) as absent,
      COUNT(CASE WHEN status = 'late' THEN 1 END) as late
    FROM attendance
    WHERE class_id = ?
    GROUP BY date
    ORDER BY date DESC
    LIMIT 30
  `).all(classId);

  res.json({ class: cls, perStudent, daily });
});

// Student's own stats
router.get('/stats/my', authenticate, requireRole('student'), (req, res) => {
  const perClass = db.prepare(`
    SELECT
      c.id, c.name, c.subject, c.code,
      COUNT(CASE WHEN a.status = 'present' THEN 1 END) as present,
      COUNT(CASE WHEN a.status = 'absent' THEN 1 END) as absent,
      COUNT(CASE WHEN a.status = 'late' THEN 1 END) as late,
      COUNT(a.id) as total
    FROM enrollments e
    JOIN classes c ON e.class_id = c.id
    LEFT JOIN attendance a ON a.class_id = c.id AND a.student_id = e.student_id
    WHERE e.student_id = ?
    GROUP BY c.id, c.name, c.subject, c.code
  `).all(req.user.id);

  perClass.forEach(c => {
    c.percentage = c.total > 0
      ? Math.round(((c.present + c.late * 0.5) / c.total) * 100)
      : 0;
  });

  // Overall summary
  const totals = perClass.reduce(
    (acc, c) => ({
      present: acc.present + c.present,
      absent: acc.absent + c.absent,
      late: acc.late + c.late,
      total: acc.total + c.total
    }),
    { present: 0, absent: 0, late: 0, total: 0 }
  );
  totals.percentage = totals.total > 0
    ? Math.round(((totals.present + totals.late * 0.5) / totals.total) * 100)
    : 0;

  res.json({ perClass, overall: totals });
});

// ===== Attendance sessions (student self-check-in) =====

router.get('/class/:classId/session', authenticate, requireRole('teacher'), (req, res) => {
  const { classId } = req.params;
  const date = req.query.date || new Date().toISOString().split('T')[0];

  const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId);
  if (!cls) return res.status(404).json({ error: 'Class not found' });
  if (cls.teacher_id !== req.user.id) return res.status(403).json({ error: 'Not your class' });

  const session = db.prepare(
    'SELECT * FROM attendance_sessions WHERE class_id = ? AND date = ?'
  ).get(classId, date);

  const checkedIn = db.prepare(
    "SELECT COUNT(*) as count FROM attendance WHERE class_id = ? AND date = ? AND status = 'present'"
  ).get(classId, date).count;

  const totalStudents = db.prepare(
    'SELECT COUNT(*) as count FROM enrollments WHERE class_id = ?'
  ).get(classId).count;

  res.json({
    isOpen: session ? !!session.is_open : false,
    checkedIn,
    totalStudents
  });
});

router.post('/class/:classId/session/open', authenticate, requireRole('teacher'), (req, res) => {
  const { classId } = req.params;
  const { date } = req.body;
  if (!date) return res.status(400).json({ error: 'Date is required' });

  const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId);
  if (!cls) return res.status(404).json({ error: 'Class not found' });
  if (cls.teacher_id !== req.user.id) return res.status(403).json({ error: 'Not your class' });

  db.prepare(`
    INSERT INTO attendance_sessions (class_id, date, is_open)
    VALUES (?, ?, 1)
    ON CONFLICT(class_id, date)
    DO UPDATE SET is_open = 1, opened_at = CURRENT_TIMESTAMP
  `).run(classId, date);

  res.json({ message: 'Check-in opened' });
});

router.post('/class/:classId/session/close', authenticate, requireRole('teacher'), (req, res) => {
  const { classId } = req.params;
  const { date } = req.body;
  if (!date) return res.status(400).json({ error: 'Date is required' });

  const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId);
  if (!cls) return res.status(404).json({ error: 'Class not found' });
  if (cls.teacher_id !== req.user.id) return res.status(403).json({ error: 'Not your class' });

  db.prepare(
    'UPDATE attendance_sessions SET is_open = 0 WHERE class_id = ? AND date = ?'
  ).run(classId, date);

  res.json({ message: 'Check-in closed' });
});

router.get('/sessions/open', authenticate, requireRole('student'), (req, res) => {
  const sessions = db.prepare(`
    SELECT
      s.id as session_id, s.class_id, s.date,
      c.name as class_name, c.subject, c.code,
      a.status as my_status
    FROM attendance_sessions s
    JOIN classes c ON s.class_id = c.id
    JOIN enrollments e ON e.class_id = s.class_id AND e.student_id = ?
    LEFT JOIN attendance a ON a.class_id = s.class_id AND a.student_id = ? AND a.date = s.date
    WHERE s.is_open = 1
    ORDER BY s.opened_at DESC
  `).all(req.user.id, req.user.id);

  res.json(sessions.map(s => ({
    ...s,
    already_marked: !!s.my_status
  })));
});

router.post('/sessions/:sessionId/checkin', authenticate, requireRole('student'), (req, res) => {
  const session = db.prepare(
    'SELECT * FROM attendance_sessions WHERE id = ?'
  ).get(req.params.sessionId);

  if (!session) return res.status(404).json({ error: 'Session not found' });
  if (!session.is_open) return res.status(400).json({ error: 'Check-in is closed' });

  const enrolled = db.prepare(
    'SELECT 1 FROM enrollments WHERE class_id = ? AND student_id = ?'
  ).get(session.class_id, req.user.id);
  if (!enrolled) return res.status(403).json({ error: 'Not enrolled in this class' });

  db.prepare(`
    INSERT INTO attendance (class_id, student_id, date, status, marked_by)
    VALUES (?, ?, ?, 'present', ?)
    ON CONFLICT(class_id, student_id, date) DO NOTHING
  `).run(session.class_id, req.user.id, session.date, req.user.id);

  res.json({ message: 'Checked in successfully' });
});

module.exports = router;
