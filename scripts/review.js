import { openDb, transaction } from '../server/db.js'
import { seed } from '../server/seed.js'
import { localTime } from '../server/domain.js'
import { existsSync } from 'node:fs'

const path = process.env.DB_PATH ?? 'data/review.sqlite'
if (existsSync(path))
  throw new Error('Review database already exists. Set DB_PATH to a fresh filename.')
const db = openDb(path)
try {
  seed(db)
  const names = [
    'Olivia Martin',
    'Liam Patel',
    'Amelia Nguyen',
    'Noah Wilson',
    'Isla Bennett',
    'Jack Chen',
    'Mia Johnson',
    'Charlotte Brown',
    'Noah Davis',
    'Ava Brooks',
    'Ethan Wood',
    'Maya Wong',
    'Hugo King',
    'Zoe Grant',
    'Theo Tran',
    'Ella Park',
    'Isabel Moore',
    'Claire Allen',
    'Ben Singh',
    'Mae Miller',
  ]
  const courses = [
    'First Aid Essentials',
    'Working at Heights',
    'Workplace Wellbeing',
    'Food Safety Basics',
  ]
  transaction(db, () => {
    for (const [i, title] of courses.entries()) {
      const course = 'R' + i
      db.prepare("INSERT INTO courses VALUES ('East',?,?)").run(course, title)
      db.prepare(
        `INSERT INTO operations VALUES (?,'East','alice@east.test',?,'review-'||?,'seed',?)`,
      ).run(course, course, course, JSON.stringify({ source: 'fixture', issued: 5 }))
    }
    names.forEach((name, i) => {
      const course = 'R' + (i % 4)
      const learner = 100 + i
      const time = new Date(
        Date.UTC(
          2026,
          0,
          10 - Math.max(0, i - 1),
          [4, 2, 5, -1, -2][i % 5],
          [10, 5, 20, 15, 40][i % 5],
        ),
      ).toISOString()
      db.prepare("INSERT INTO learners VALUES ('East',?,?)").run(learner, name)
      db.prepare("INSERT INTO enrollments VALUES ('East',?,?,1)").run(course, learner)
      const serial = 'E-' + String(i < 13 ? 14 - i : i + 2).padStart(3, '0')
      const id = db
        .prepare(
          `INSERT INTO certificates(tenant,course,learner,serial,issued_at,local_date,status)
        VALUES ('East',?,?,?,?,?,?)`,
        )
        .run(
          course,
          learner,
          serial,
          time,
          localTime(time, 'Australia/Sydney').slice(0, 10),
          i === 1 ? 'REVOKED' : 'ACTIVE',
        ).lastInsertRowid
      db.prepare("INSERT INTO audit VALUES ('East',?,'alice@east.test','ISSUE',?,?)").run(
        id,
        time,
        course,
      )
      if (i === 1)
        db.prepare("INSERT INTO audit VALUES ('East',?,'alice@east.test','REVOKE',?,NULL)").run(
          id,
          '2026-01-11T00:00:00Z',
        )
    })
  })
  console.log('Review database created at ' + path)
} finally {
  db.close()
}
