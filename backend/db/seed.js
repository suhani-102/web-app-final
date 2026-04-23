// Seed the database with sample data for testing/demo
const bcrypt = require('bcryptjs');
const db = require('./database');

console.log('Seeding database...');

// Clear existing data
db.exec(`
  DELETE FROM attendance;
  DELETE FROM enrollments;
  DELETE FROM classes;
  DELETE FROM users;
  DELETE FROM sqlite_sequence;
`);

const hash = (pw) => bcrypt.hashSync(pw, 10);

// Insert users
const insertUser = db.prepare(
  'INSERT INTO users (name, email, password, role, student_id) VALUES (?, ?, ?, ?, ?)'
);

const teacher1 = insertUser.run('Dr. Sarah Johnson', 'teacher@demo.com', hash('password123'), 'teacher', null);
const teacher2 = insertUser.run('Prof. Michael Chen', 'chen@demo.com', hash('password123'), 'teacher', null);

const student1 = insertUser.run('Alice Kumar', 'alice@demo.com', hash('password123'), 'student', 'S001');
const student2 = insertUser.run('Bob Singh', 'bob@demo.com', hash('password123'), 'student', 'S002');
const student3 = insertUser.run('Carol Patel', 'carol@demo.com', hash('password123'), 'student', 'S003');
const student4 = insertUser.run('David Lee', 'david@demo.com', hash('password123'), 'student', 'S004');
const student5 = insertUser.run('Emma Garcia', 'emma@demo.com', hash('password123'), 'student', 'S005');

// Insert classes
const insertClass = db.prepare(
  'INSERT INTO classes (name, subject, code, teacher_id) VALUES (?, ?, ?, ?)'
);

const class1 = insertClass.run('CS101 - Section A', 'Computer Science', 'CS101A', teacher1.lastInsertRowid);
const class2 = insertClass.run('MATH201 - Section B', 'Mathematics', 'MATH201B', teacher1.lastInsertRowid);
const class3 = insertClass.run('PHYS101 - Section A', 'Physics', 'PHYS101A', teacher2.lastInsertRowid);

// Enroll students
const enroll = db.prepare('INSERT INTO enrollments (class_id, student_id) VALUES (?, ?)');

const students = [student1, student2, student3, student4, student5];
students.forEach(s => {
  enroll.run(class1.lastInsertRowid, s.lastInsertRowid);
  enroll.run(class3.lastInsertRowid, s.lastInsertRowid);
});
// Only some students in math
enroll.run(class2.lastInsertRowid, student1.lastInsertRowid);
enroll.run(class2.lastInsertRowid, student2.lastInsertRowid);
enroll.run(class2.lastInsertRowid, student3.lastInsertRowid);

// Sample attendance - last 10 days
const markAttendance = db.prepare(
  'INSERT INTO attendance (class_id, student_id, date, status, marked_by) VALUES (?, ?, ?, ?, ?)'
);

const statuses = ['present', 'present', 'present', 'present', 'absent', 'late'];
const randomStatus = () => statuses[Math.floor(Math.random() * statuses.length)];

const today = new Date();
for (let i = 0; i < 10; i++) {
  const d = new Date(today);
  d.setDate(d.getDate() - i);
  const dateStr = d.toISOString().split('T')[0];

  // CS101 attendance (teacher1)
  students.forEach(s => {
    markAttendance.run(class1.lastInsertRowid, s.lastInsertRowid, dateStr, randomStatus(), teacher1.lastInsertRowid);
  });

  // Physics attendance (teacher2)
  if (i < 7) {
    students.forEach(s => {
      markAttendance.run(class3.lastInsertRowid, s.lastInsertRowid, dateStr, randomStatus(), teacher2.lastInsertRowid);
    });
  }
}

console.log('\n✅ Database seeded successfully!');
console.log('\n📋 Demo accounts:');
console.log('   Teacher: teacher@demo.com / password123');
console.log('   Teacher: chen@demo.com / password123');
console.log('   Student: alice@demo.com / password123');
console.log('   Student: bob@demo.com / password123');
console.log('   (all students use password123)');
