# Attendance Management App

A full-stack web application for managing class attendance with separate dashboards for teachers and students.

Built as a classroom assignment inspired by [Rajvirana/Attendence-App](https://github.com/Rajvirana/Attendence-App).

## Features

### For Teachers 👨‍🏫
- Create and manage classes (name, subject, unique code)
- Enroll/remove students by email
- Take attendance on any date (Present / Late / Absent)
- Bulk-mark (all present / all absent) for fast sessions
- Re-edit past attendance records
- View analytics: per-student stats, attendance percentages, session counts

### For Students 🎓
- View overall attendance percentage across all classes
- Per-class breakdown with progress bars
- Full history of attendance records
- Color-coded status (green/yellow/red based on percentage)

### System
- JWT-based authentication
- Role-based access control (teachers vs students)
- Passwords hashed with bcrypt
- SQLite database (file-based, zero setup)
- Single-command run

## Tech Stack

- **Backend**: Node.js + Express
- **Database**: SQLite (via `better-sqlite3`)
- **Auth**: JSON Web Tokens (JWT) + bcryptjs
- **Frontend**: Vanilla HTML / CSS / JavaScript (no build step)

## Project Structure

```
attendance-app/
├── backend/
│   ├── db/
│   │   ├── database.js      # Schema + DB init
│   │   └── seed.js          # Sample data
│   ├── middleware/
│   │   └── auth.js          # JWT auth + role guard
│   ├── routes/
│   │   ├── auth.js          # /register, /login
│   │   ├── classes.js       # Class CRUD + enrollment
│   │   └── attendance.js    # Mark + view + stats
│   └── server.js            # Express app
├── frontend/
│   ├── css/styles.css
│   ├── js/app.js            # Shared API client
│   ├── pages/
│   │   ├── register.html
│   │   ├── teacher-dashboard.html
│   │   └── student-dashboard.html
│   └── index.html           # Login page
├── .env.example
├── .gitignore
└── package.json
```

## Setup

### Prerequisites
- **Node.js 18+** (check with `node --version`)

### Installation

```bash
# 1. Install dependencies
npm install

# 2. (Optional) Set up environment variables
cp .env.example .env
# Then edit .env and change JWT_SECRET to a random string

# 3. (Optional but recommended) Seed the database with demo data
npm run seed

# 4. Start the server
npm start
```

The app will be running at **http://localhost:3000**

### Demo Accounts (after seeding)

| Role    | Email              | Password      |
| ------- | ------------------ | ------------- |
| Teacher | teacher@demo.com   | password123   |
| Teacher | chen@demo.com      | password123   |
| Student | alice@demo.com     | password123   |
| Student | bob@demo.com       | password123   |
| Student | carol@demo.com     | password123   |
| Student | david@demo.com     | password123   |
| Student | emma@demo.com      | password123   |

## API Endpoints

### Auth
- `POST /api/auth/register` — Create account (teacher or student)
- `POST /api/auth/login` — Get JWT token

### Classes (auth required)
- `GET /api/classes` — List your classes
- `POST /api/classes` — Create a class *(teacher only)*
- `GET /api/classes/:id` — Get class details
- `POST /api/classes/:id/enroll` — Enroll a student by email *(teacher only)*
- `DELETE /api/classes/:id/enroll/:studentId` — Remove student *(teacher only)*
- `DELETE /api/classes/:id` — Delete class *(teacher only)*

### Attendance (auth required)
- `GET /api/attendance/class/:classId?date=YYYY-MM-DD` — Get attendance for a class on a date *(teacher)*
- `POST /api/attendance/class/:classId/mark` — Save attendance records *(teacher)*
- `GET /api/attendance/my` — Student's own records
- `GET /api/attendance/stats/class/:classId` — Class analytics *(teacher)*
- `GET /api/attendance/stats/my` — Student's own stats

## How to Use

### As a Teacher
1. Log in (or register as a teacher)
2. Click **+ New Class** to create a class
3. Click the class card to open it
4. Click **+ Enroll Student** and enter the student's email (they must be registered first)
5. Mark attendance for today — click Present/Late/Absent for each student, then **Save Attendance**
6. Change the date picker to mark attendance for a past date
7. View analytics panel on the right for stats

### As a Student
1. Register as a student (you'll need a Student ID)
2. Wait for your teacher to enroll you in a class
3. View your dashboard to see overall attendance, per-class breakdown, and history

## Notes

- The SQLite database file (`backend/db/attendance.db`) is created on first run and gitignored.
- Running `npm run seed` **wipes the database** and re-inserts demo data.
- Tokens expire after 7 days.
- Change `JWT_SECRET` in `.env` before deploying anywhere public.

## License

MIT — use freely for your assignment.
