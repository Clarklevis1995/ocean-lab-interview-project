import test from 'node:test'
import assert from 'node:assert/strict'
import {
  actorFor,
  fingerprint,
  issue,
  localTime,
  revoke,
  roster,
  skipReason,
} from '../server/domain.js'
import { openDb, transaction } from '../server/db.js'
import { seed } from '../server/seed.js'
import { fixture, count, consistent, bob } from './helpers.js'

test('seed is repeatable and mode mixing cannot contaminate the demo database', (t) => {
  const { db, actor } = fixture(t)
  assert.equal(count(db, 'certificates'), 2)
  assert.equal(count(db, 'enrollments'), 7)
  revoke(db, actor, 1)
  assert.equal(seed(db), false)
  assert.throws(() => seed(db, 'load'), /mix/)
  assert.throws(() => seed(db, 'other'), /Unknown/)
  assert.equal(count(db, "certificates WHERE status='REVOKED'"), 1)
  consistent(db)
})

test('SQLite enforces composite ownership, serial, enrollment, event and status constraints', (t) => {
  const { db } = fixture(t)
  assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal')
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1)
  for (const sql of [
    "INSERT INTO enrollments VALUES ('West','E1',1,1)",
    "UPDATE audit SET actor='bob@west.test' WHERE tenant='East'",
    "INSERT INTO certificates(tenant,course,learner,serial,issued_at,local_date) SELECT tenant,course,learner,'other',issued_at,local_date FROM certificates WHERE id=1",
    "UPDATE certificates SET serial='E-001' WHERE id=2",
    "UPDATE certificates SET status='UNKNOWN' WHERE id=1",
    'INSERT INTO audit SELECT * FROM audit',
  ])
    assert.throws(() => db.exec(sql), /constraint/i)
  consistent(db)
})

test('A1 actor and roster are tenant scoped, overlapping learner IDs do not merge', (t) => {
  const { db } = fixture(t)
  assert.equal(actorFor(db, bob).tenant, 'West')
  assert.throws(() => actorFor(db, 'unknown'), { statusCode: 401 })
  assert.equal(roster(db, 'West', 'W1').length, 3)
  assert.throws(() => roster(db, 'West', 'E1'), { statusCode: 404 })
  assert.throws(() => revoke(db, actorFor(db, bob), 1), { statusCode: 404 })
  consistent(db)
})

test('A2 canonical payload ignores property order, retains nested business values and array order', () => {
  assert.equal(
    fingerprint({ x: { a: 1, b: [true, null] }, z: 2 }),
    fingerprint({ z: 2, x: { b: [true, null], a: 1 } }),
  )
  assert.notEqual(fingerprint({ v: [1, 2] }), fingerprint({ v: [2, 1] }))
  assert.notEqual(fingerprint({ a: 1 }), fingerprint({ a: '1' }))
})

test('A2/A3 replay survives reconnection and conflicts preserve first result', (t) => {
  const { db, path, actor } = fixture(t)
  const first = issue(db, actor, 'retry', { courseId: 'E1', options: { x: 1 } })
  const other = openDb(path)
  try {
    assert.deepEqual(issue(other, actor, 'retry', { options: { x: 1 }, courseId: 'E1' }), first)
    for (const change of [{ courseId: 'E2' }, { courseId: 'E1', options: { x: 2 } }]) {
      assert.throws(() => issue(other, actor, 'retry', change), { statusCode: 409 })
    }
    assert.deepEqual(issue(other, actor, 'retry', { courseId: 'E1', options: { x: 1 } }), first)
    assert.equal(count(db, 'certificates'), 3)
    assert.equal(count(db, 'operations'), 3)
    assert.equal(issue(other, actorFor(db, bob), 'retry', { courseId: 'W1' }).counts.issued, 1)
    consistent(db)
  } finally {
    other.close()
  }
})

test('A4 each eligibility branch has an explicit reason', () => {
  assert.equal(skipReason({ completed: 1 }), null)
  assert.equal(skipReason({ completed: 0 }), 'incomplete')
  assert.equal(skipReason({ status: 'REVOKED', completed: 1 }), 'revoked')
  assert.equal(skipReason({ status: 'ACTIVE', completed: 1 }), 'already_certified')
})

test('A4 one failed audit rolls back only that learner, replay and new-key retry differ', (t) => {
  const { db, actor } = fixture(t)
  db.exec(`INSERT INTO enrollments VALUES ('East','E1',4,1);
    CREATE TRIGGER reject_one BEFORE INSERT ON audit
    WHEN (SELECT learner FROM certificates WHERE id=NEW.certificate)=4
    BEGIN SELECT RAISE(ABORT,'one audit failure'); END`)
  const first = issue(db, actor, 'a', { courseId: 'E1' })
  assert.deepEqual(first.counts, { issued: 1, skipped: 2, failed: 1 })
  assert.deepEqual(
    first.outcomes.map((x) => x.reason),
    [undefined, 'incomplete', 'already_certified', 'write_failed'],
  )
  assert.equal(count(db, 'certificates WHERE learner=4'), 0)
  consistent(db)
  db.exec('DROP TRIGGER reject_one')
  assert.deepEqual(issue(db, actor, 'a', { courseId: 'E1' }), first)
  const retry = issue(db, actor, 'b', { courseId: 'E1' })
  assert.deepEqual(retry.counts, { issued: 1, skipped: 3, failed: 0 })
  assert.deepEqual(
    retry.outcomes.filter((r) => r.outcome === 'issued').map((r) => r.learnerId),
    [4],
  )
  consistent(db)
})

test('batch result failure leaves no partial writes and same key can be retried', (t) => {
  const { db, actor } = fixture(t)
  db.exec(
    "CREATE TRIGGER reject_batch BEFORE UPDATE ON operations BEGIN SELECT RAISE(ABORT,'batch'); END",
  )
  assert.throws(() => issue(db, actor, 'k', { courseId: 'E1' }), /batch/)
  for (const table of ['certificates', 'operations', 'audit']) assert.equal(count(db, table), 2)
  db.exec('DROP TRIGGER reject_batch')
  assert.equal(issue(db, actor, 'k', { courseId: 'E1' }).counts.issued, 1)
  consistent(db)
})

test('A5 summer and winter offsets, Sydney repeated clock hour', () => {
  const time = '2026-01-10T13:30:00Z'
  assert.equal(localTime(time, 'Australia/Sydney'), '2026-01-11 00:30')
  assert.equal(localTime(time, 'Australia/Perth'), '2026-01-10 21:30')
  assert.equal(localTime('2026-07-10T13:30:00Z', 'Australia/Sydney'), '2026-07-10 23:30')
  for (const hour of [15, 16]) {
    assert.equal(localTime('2026-04-04T' + hour + ':30:00Z', 'Australia/Sydney'), '2026-04-05 02:30')
  }
})

test('A7 revoke is atomic with audit, repeat and new batch cannot restore the certificate', (t) => {
  const { db, actor } = fixture(t)
  db.exec(
    "CREATE TRIGGER bad_revoke BEFORE INSERT ON audit BEGIN SELECT RAISE(ABORT,'audit error'); END",
  )
  assert.throws(() => revoke(db, actor, 1), /audit error/)
  assert.equal(count(db, "certificates WHERE status='ACTIVE'"), 2)
  db.exec('DROP TRIGGER bad_revoke')
  assert.deepEqual(revoke(db, actor, 1), revoke(db, actor, 1))
  assert.equal(count(db, "audit WHERE kind='REVOKE'"), 1)
  assert.equal(issue(db, actor, 'k', { courseId: 'E1' }).outcomes[2].reason, 'revoked')
  consistent(db)
})

test('rollback preserves the original error and leaves connection usable', (t) => {
  const { db } = fixture(t)
  assert.throws(() => transaction(db, () => db.exec('SELECT * FROM missing_table')), /missing_table/)
  assert.equal(db.isTransaction, false)
})

test('silent database trigger suppression never reports a successful unaudited write', (t) => {
  const { db, actor } = fixture(t)
  db.exec('CREATE TRIGGER suppress BEFORE INSERT ON audit BEGIN SELECT RAISE(IGNORE); END')
  assert.throws(() => issue(db, actor, 'hidden', { courseId: 'E1' }), /one write/)
  assert.throws(() => revoke(db, actor, 1), /one write/)
  assert.equal(count(db, 'operations'), 2)
  assert.equal(count(db, "certificates WHERE status='ACTIVE'"), 2)
  db.exec(
    'CREATE TRIGGER suppress_update BEFORE UPDATE ON certificates BEGIN SELECT RAISE(IGNORE); END',
  )
  assert.throws(() => revoke(db, actor, 1), /not persisted/)
  consistent(db)
})
