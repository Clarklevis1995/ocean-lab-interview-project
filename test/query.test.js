import { openDb } from '../server/db.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { parse } from 'csv-parse/sync'
import { chunks } from '../server/csv.js'
import { issue } from '../server/domain.js'
import { detail, list, queryPlan } from '../server/query.js'
import { csvStream } from '../server/export.js'
import { fixture } from './helpers.js'

test('sort fields are allowlisted, pagination and status flag validated', () => {
  for (const q of [
    { page: '1.2' },
    { page: '0' },
    { pageSize: '101' },
    { pageSize: '-1' },
    { q: ['a'] },
    { sort: 'toString' },
    { sort: 'serial desc' },
    { dir: 'bad' },
    { includeStatus: 'yes' },
  ]) {
    assert.throws(() => queryPlan('East', q), { statusCode: 400 })
  }
  const plan = queryPlan('East', { q: "' OR 1=1", sort: 'serial', dir: 'desc' })
  assert.ok(!plan.select.includes('1=1'))
  assert.deepEqual(plan.params, ['East', "' OR 1=1", "' OR 1=1"])
})

test('literal search, pages, total, tie breaker and tenant-local date sorting', (t) => {
  const { db, actor } = fixture(t)
  issue(db, actor, 'first', { courseId: 'E1' })
  db.exec(
    "UPDATE certificates SET issued_at='2026-01-10T13:01:00Z',local_date='2026-01-11' WHERE learner=1",
  )
  for (const dir of ['asc', 'desc']) {
    const query = { dir, pageSize: '1' }
    const first = list(db, actor, query)
    const second = list(db, actor, { ...query, page: '2' })
    assert.equal(first.total, 2)
    assert.equal(first.items[0].serial, 'E-001')
    assert.equal(second.items[0].issuedLocal, '2026-01-11 00:01')
    const rows = parse([...chunks(db, queryPlan('East', query))].join(''))
    assert.deepEqual(
      rows.slice(1).map((r) => r[2]),
      [first.items[0].serial, second.items[0].serial],
    )
  }
  assert.equal(list(db, actor, { q: ' chEN ' }).total, 1)
  assert.equal(list(db, actor, { q: 'e-001' }).total, 1)
  for (const q of ['%', '_', 'W-001']) assert.equal(list(db, actor, { q }).total, 0)
  assert.equal(detail(db, actor, 1).issuedDate, '2026-01-11')
  assert.throws(() => detail(db, actor, 2), { statusCode: 404 })
})

test('CSV round-trips quotes, commas, line breaks, Unicode and empty results', (t) => {
  const { db } = fixture(t)
  const name = '李, "Chen"\nYu'
  db.prepare("UPDATE learners SET name=? WHERE tenant='East' AND id=3").run(name)
  const csv = (q) => parse([...chunks(db, queryPlan('East', q))].join(''))
  assert.deepEqual(csv({ includeStatus: 'true' })[1], [
    name,
    'Safety 101',
    'E-001',
    '2026-01-11',
    'ACTIVE',
  ])
  assert.deepEqual(csv({ q: 'missing' }), [
    ['learner_name', 'course_title', 'serial_number', 'issue_date'],
  ])
})

test('export worker propagates read errors, early cancellation closes its connection', async (t) => {
  const { path } = fixture(t)
  const bad = csvStream(path, { select: 'SELECT * FROM missing_table', params: [] })
  await assert.rejects(bad.toArray(), /missing_table/)
  const incoming = csvStream(path, queryPlan('East', {}))
  await new Promise((resolve, reject) => {
    incoming.once('close', resolve).once('error', reject)
    incoming.destroy()
  })
})

test('exact and partial CSV chunks retain one header at 999/1000/1001/2000 rows', (t) => {
  const { db } = fixture(t)
  for (const size of [999, 1000, 1001, 2000]) {
    const select = `WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<?)
      SELECT i AS serial,'A' AS learnerName,'B' AS courseTitle,'2026-01-11' AS issuedDate FROM seq`
    const blocks = [...chunks(db, { select, params: [size] })]
    assert.equal(blocks.length, Math.ceil(size / 1000))
    const rows = parse(blocks.join(''))
    assert.equal(rows.length, size + 1)
    assert.equal(rows.at(-1)[2], String(size))
  }
})

test('CSV cursor uses one snapshot when another SQLite connection commits between chunks', (t) => {
  const { db, path } = fixture(t)
  db.exec(`INSERT INTO learners WITH RECURSIVE seq(i) AS (
    SELECT 10 UNION ALL SELECT i+1 FROM seq WHERE i<1010)
    SELECT 'East',i,'Before' FROM seq`)
  const reader = openDb(path, true)
  try {
    const plan = {
      select:
        "SELECT id AS serial,name AS learnerName,'Course' AS courseTitle,'2026-01-11' AS issuedDate FROM learners WHERE id>=10 ORDER BY id",
      params: [],
    }
    const iter = chunks(reader, plan)
    assert.equal(parse(iter.next().value).length, 1001)
    db.exec("UPDATE learners SET name='After' WHERE id=1010")
    assert.equal(parse(iter.next().value)[0][0], 'Before')
    assert.ok(iter.next().done)
    assert.equal(reader.prepare('SELECT name FROM learners WHERE id=1010').get().name, 'After')
  } finally {
    reader.close()
  }
})
