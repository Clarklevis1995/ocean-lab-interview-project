import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { openDb } from '../server/db.js'
import { seed } from '../server/seed.js'
import { actorFor } from '../server/domain.js'

export const alice = 'alice@east.test'
export const bob = 'bob@west.test'

export function fixture(t, mode = 'demo') {
  const dir = mkdtempSync(join(tmpdir(), 'ocean-test-'))
  const path = join(dir, 'test.sqlite')
  const db = openDb(path)
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  seed(db, mode)
  return { path, db, actor: actorFor(db, alice) }
}

export function count(db, source) {
  return db.prepare('SELECT count(*) AS n FROM ' + source).get().n
}

export function consistent(db) {
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  assert.equal(
    count(
      db,
      `certificates c
    JOIN enrollments e ON c.tenant=e.tenant AND c.course=e.course AND c.learner=e.learner
    LEFT JOIN audit i ON i.tenant=c.tenant AND i.certificate=c.id AND i.kind='ISSUE'
    LEFT JOIN audit r ON r.tenant=c.tenant AND r.certificate=c.id AND r.kind='REVOKE'
    LEFT JOIN operations o ON i.operation=o.id
    WHERE e.completed!=1 OR i.certificate IS NULL OR (r.certificate IS NOT NULL)!=(c.status='REVOKED')
    OR i.at!=c.issued_at OR o.course!=c.course`,
    ),
    0,
    'audit, completion or status mismatch',
  )
  assert.equal(count(db, 'operations WHERE result IS NULL'), 0)
  assert.equal(
    count(
      db,
      `operations o LEFT JOIN
    (SELECT operation, count(*) AS issued FROM audit WHERE kind='ISSUE' GROUP BY operation) a
    ON o.id=a.operation
    WHERE coalesce(json_extract(o.result,'$.counts.issued'),json_extract(o.result,'$.issued'),-1)
      !=coalesce(a.issued,0)`,
    ),
    0,
    'operation vs audit count mismatch',
  )
  assert.equal(
    count(
      db,
      `(SELECT tenant,course,learner FROM certificates
    GROUP BY tenant,course,learner HAVING count(*)>1)`,
    ),
    0,
  )
  assert.equal(count(db, 'certificates'), count(db, '(SELECT DISTINCT serial FROM certificates)'))
  assert.equal(count(db, 'certificates'), count(db, "audit WHERE kind='ISSUE'"))
}
