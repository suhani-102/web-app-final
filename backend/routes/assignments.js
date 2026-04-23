const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const db = require('../db/database');
const { authenticate, requireRole } = require('../middleware/auth');
const { analyze: analyzePlagiarism } = require('../utils/plagiarism');

const router = express.Router();

const uploadsDir = path.join(__dirname, '..', '..', 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files are allowed'));
    }
  }
});

function handleUpload(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'File too large. Maximum size is 10 MB.' });
      }
      return res.status(400).json({ error: err.message });
    }
    next();
  });
}

router.get('/', authenticate, (req, res) => {
  const { role, id } = req.user;

  let assignments;
  if (role === 'teacher') {
    assignments = db.prepare(`
      SELECT a.*, u.name as teacher_name,
        (SELECT COUNT(*) FROM submissions WHERE assignment_id = a.id) as submission_count,
        (SELECT COUNT(*) FROM users WHERE role = 'student') as total_students
      FROM assignments a
      JOIN users u ON a.teacher_id = u.id
      WHERE a.teacher_id = ?
      ORDER BY a.created_at DESC
    `).all(id);
  } else {
    assignments = db.prepare(`
      SELECT a.*, u.name as teacher_name,
        s.id as submission_id, s.file_name as submitted_file, s.submitted_at
      FROM assignments a
      JOIN users u ON a.teacher_id = u.id
      LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = ?
      ORDER BY a.due_date IS NULL, a.due_date ASC, a.created_at DESC
    `).all(id);
  }

  res.json(assignments);
});

router.post('/', authenticate, requireRole('teacher'), (req, res) => {
  const { title, description, dueDate } = req.body;

  if (!title || !title.trim()) {
    return res.status(400).json({ error: 'Title is required' });
  }

  const result = db.prepare(
    'INSERT INTO assignments (title, description, due_date, teacher_id) VALUES (?, ?, ?, ?)'
  ).run(title.trim(), description || '', dueDate || null, req.user.id);

  res.status(201).json({
    id: result.lastInsertRowid,
    title: title.trim(),
    description,
    due_date: dueDate
  });
});

router.delete('/:id', authenticate, requireRole('teacher'), (req, res) => {
  const assignment = db.prepare('SELECT * FROM assignments WHERE id = ?').get(req.params.id);
  if (!assignment) return res.status(404).json({ error: 'Assignment not found' });
  if (assignment.teacher_id !== req.user.id) return res.status(403).json({ error: 'Not your assignment' });

  const submissions = db.prepare('SELECT file_path FROM submissions WHERE assignment_id = ?').all(req.params.id);
  for (const s of submissions) {
    const fullPath = path.join(uploadsDir, s.file_path);
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  }

  db.prepare('DELETE FROM assignments WHERE id = ?').run(req.params.id);
  res.json({ message: 'Assignment deleted' });
});

router.get('/:id/submissions', authenticate, requireRole('teacher'), (req, res) => {
  const assignment = db.prepare('SELECT * FROM assignments WHERE id = ?').get(req.params.id);
  if (!assignment) return res.status(404).json({ error: 'Assignment not found' });
  if (assignment.teacher_id !== req.user.id) return res.status(403).json({ error: 'Not your assignment' });

  const submissions = db.prepare(`
    SELECT s.*, u.name as student_name, u.email as student_email, u.student_id as student_number
    FROM submissions s
    JOIN users u ON s.student_id = u.id
    WHERE s.assignment_id = ?
    ORDER BY s.submitted_at DESC
  `).all(req.params.id);

  const notSubmitted = db.prepare(`
    SELECT u.id, u.name, u.email, u.student_id as student_number
    FROM users u
    WHERE u.role = 'student'
      AND u.id NOT IN (SELECT student_id FROM submissions WHERE assignment_id = ?)
    ORDER BY u.name
  `).all(req.params.id);

  res.json({ assignment, submissions, notSubmitted });
});

router.post('/:id/submit', authenticate, requireRole('student'), handleUpload, (req, res) => {
  const assignment = db.prepare('SELECT * FROM assignments WHERE id = ?').get(req.params.id);
  if (!assignment) return res.status(404).json({ error: 'Assignment not found' });

  if (!req.file) {
    return res.status(400).json({ error: 'PDF file is required' });
  }

  const existing = db.prepare(
    'SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ?'
  ).get(req.params.id, req.user.id);

  if (existing) {
    const oldPath = path.join(uploadsDir, existing.file_path);
    if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);

    db.prepare(`
      UPDATE submissions SET file_path = ?, file_name = ?, submitted_at = CURRENT_TIMESTAMP
      WHERE assignment_id = ? AND student_id = ?
    `).run(req.file.filename, req.file.originalname, req.params.id, req.user.id);
  } else {
    db.prepare(
      'INSERT INTO submissions (assignment_id, student_id, file_path, file_name) VALUES (?, ?, ?, ?)'
    ).run(req.params.id, req.user.id, req.file.filename, req.file.originalname);
  }

  res.status(201).json({ message: 'Assignment submitted', fileName: req.file.originalname });
});

router.get('/:id/plagiarism', authenticate, requireRole('teacher'), async (req, res) => {
  const assignment = db.prepare('SELECT * FROM assignments WHERE id = ?').get(req.params.id);
  if (!assignment) return res.status(404).json({ error: 'Assignment not found' });
  if (assignment.teacher_id !== req.user.id) return res.status(403).json({ error: 'Not your assignment' });

  const submissions = db.prepare(`
    SELECT s.*, u.name as student_name, u.student_id as student_number
    FROM submissions s
    JOIN users u ON s.student_id = u.id
    WHERE s.assignment_id = ?
    ORDER BY u.name
  `).all(req.params.id);

  if (submissions.length < 2) {
    return res.json({
      totalSubmissions: submissions.length,
      totalPairs: 0,
      flagged: 0,
      pairs: [],
      message: 'Need at least 2 submissions to run similarity analysis'
    });
  }

  const pdfjsLib = require('pdfjs-dist/legacy/build/pdf.mjs');

  async function extractText(filePath) {
    const data = new Uint8Array(fs.readFileSync(filePath));
    const doc = await pdfjsLib.getDocument({ data }).promise;
    let text = '';
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      text += content.items.map(item => item.str).join(' ') + ' ';
    }
    return text.trim();
  }

  const documents = [];
  for (const sub of submissions) {
    const filePath = path.join(uploadsDir, sub.file_path);
    let text = '';
    try {
      text = await extractText(filePath);
    } catch (err) {
      // could not extract — will be flagged as insufficient
    }
    documents.push({
      id: sub.id,
      studentName: sub.student_name,
      studentNumber: sub.student_number,
      text
    });
  }

  const pairs = analyzePlagiarism(documents);
  const flagged = pairs.filter(p => p.flag === 'high' || p.flag === 'medium').length;

  res.json({
    totalSubmissions: submissions.length,
    totalPairs: pairs.length,
    flagged,
    pairs
  });
});

router.get('/download/:submissionId', authenticate, (req, res) => {
  const submission = db.prepare('SELECT * FROM submissions WHERE id = ?').get(req.params.submissionId);
  if (!submission) return res.status(404).json({ error: 'Submission not found' });

  if (req.user.role === 'student' && submission.student_id !== req.user.id) {
    return res.status(403).json({ error: 'Not your submission' });
  }
  if (req.user.role === 'teacher') {
    const assignment = db.prepare('SELECT * FROM assignments WHERE id = ?').get(submission.assignment_id);
    if (!assignment || assignment.teacher_id !== req.user.id) {
      return res.status(403).json({ error: 'Not your assignment' });
    }
  }

  const filePath = path.join(uploadsDir, submission.file_path);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File not found on server' });

  res.download(filePath, submission.file_name);
});

module.exports = router;
