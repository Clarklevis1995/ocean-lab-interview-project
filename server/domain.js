import { createHash, randomUUID } from 'node:crypto'
import { transaction } from './db.js'

export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.statusCode = status
  }
}

export function actorFor(db, email) {
  const actor = db
    .prepare(
      `SELECT a.email,a.tenant,t.timezone FROM admins a
    JOIN tenants t ON t.id=a.tenant WHERE email=?`,
    )
    .get(email ?? '')
  if (!actor) throw new ApiError(401, 'Unknown actor')
  return actor
}

export function localTime(utc, zone) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    dateStyle: 'short',
    timeStyle: 'short',
    hourCycle: 'h23',
  }).format(new Date(utc))
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical(value[k])]),
    )
  }
  return value
}

export function fingerprint(body) {
  return createHash('sha256')
    .update(JSON.stringify(canonical(body)))
    .digest('hex')
}

function checkCourse(db, tenant, course) {
  if (!db.prepare('SELECT 1 FROM courses WHERE tenant=? AND id=?').get(tenant, course)) {
    throw new ApiError(404, 'Not found')
  }
}

export function roster(db, tenant, course) {
  checkCourse(db, tenant, course)
  return readRoster(db, tenant, course)
}

function readRoster(db, tenant, course) {
  return db
    .prepare(
      `SELECT e.learner AS learnerId,l.name AS learnerName,e.completed,c.status,c.serial
    FROM enrollments e JOIN learners l ON l.tenant=e.tenant AND l.id=e.learner
    LEFT JOIN certificates c ON c.tenant=e.tenant AND c.course=e.course AND c.learner=e.learner
    WHERE e.tenant=? AND e.course=? ORDER BY e.learner`,
    )
    .all(tenant, course)
}

export function skipReason(row) {
  if (row.status === 'REVOKED') return 'revoked'
  if (row.status === 'ACTIVE') return 'already_certified'
  return row.completed ? null : 'incomplete'
}

function requireWrite(result) {
  // A trigger may suppress an INSERT without raising a SQLite exception.
  if (result.changes !== 1) throw new Error('Expected exactly one write')
  return result
}

export function issue(db, actor, key, body) {
  if (
    typeof key !== 'string' ||
    !key.trim() ||
    key.length > 200 ||
    typeof body?.courseId !== 'string' ||
    !body.courseId.trim()
  ) {
    throw new ApiError(400, 'Idempotency-Key and courseId required')
  }
  const { tenant, email, timezone } = actor
  const hash = fingerprint(body)
  const requestKey = 'api:' + key
  return transaction(db, () => {
    checkCourse(db, tenant, body.courseId)
    const prior = db
      .prepare(
        `SELECT fingerprint,result FROM operations
      WHERE tenant=? AND actor=? AND request_key=?`,
      )
      .get(tenant, email, requestKey)
    if (prior) {
      if (prior.fingerprint !== hash) throw new ApiError(409, 'Idempotency key conflict')
      return JSON.parse(prior.result)
    }
    const rows = readRoster(db, tenant, body.courseId)
    // The IMMEDIATE transaction serialises allocation across app instances.
    const prefix = tenant[0] + '-'
    let sequence = db
      .prepare(
        `SELECT coalesce(max(CAST(substr(serial,3) AS INTEGER)),0) AS n
      FROM certificates WHERE tenant=? AND substr(serial,1,2)=? AND serial GLOB ?`,
      )
      .get(tenant, prefix, prefix + '[0-9]*').n
    const operationId = randomUUID()
    const time = new Date().toISOString()
    const date = localTime(time, timezone).slice(0, 10)
    requireWrite(
      db
        .prepare('INSERT INTO operations VALUES (?,?,?,?,?,?,NULL)')
        .run(operationId, tenant, email, body.courseId, requestKey, hash),
    )
    const cert = db.prepare(`INSERT INTO certificates(tenant,course,learner,serial,issued_at,local_date)
       VALUES (?,?,?,?,?,?)`)
    const audit = db.prepare("INSERT INTO audit VALUES (?,?,?,'ISSUE',?,?)")
    const counts = { issued: 0, skipped: 0, failed: 0 }
    const outcomes = rows.map((row) => {
      const { learnerId, learnerName } = row
      const reason = skipReason(row)
      if (reason) {
        counts.skipped++
        return { learnerId, learnerName, outcome: 'skipped', reason, serial: row.serial }
      }
      db.exec('SAVEPOINT one_learner')
      try {
        const serial = prefix + String(++sequence).padStart(3, '0')
        const { lastInsertRowid: certificateId } = requireWrite(
          cert.run(tenant, body.courseId, learnerId, serial, time, date),
        )
        requireWrite(audit.run(tenant, certificateId, email, time, operationId))
        db.exec('RELEASE one_learner')
        counts.issued++
        return { learnerId, learnerName, outcome: 'issued', certificateId, serial }
      } catch (error) {
        // Only constraint failures are local. Disk/lock errors invalidate the whole batch.
        if ((error.errcode & 255) !== 19) throw error
        db.exec('ROLLBACK TO one_learner; RELEASE one_learner')
        counts.failed++
        return { learnerId, learnerName, outcome: 'failed', reason: 'write_failed' }
      }
    })
    const result = { operationId, counts, outcomes }
    requireWrite(
      db.prepare('UPDATE operations SET result=? WHERE id=?').run(JSON.stringify(result), operationId),
    )
    return result
  })
}

export function revoke(db, { tenant, email }, id) {
  return transaction(db, () => {
    const { changes } = db
      .prepare(
        `UPDATE certificates SET status='REVOKED'
      WHERE tenant=? AND id=? AND status='ACTIVE'`,
      )
      .run(tenant, id)
    if (changes) {
      requireWrite(
        db
          .prepare("INSERT INTO audit VALUES (?,?,?,'REVOKE',?,NULL)")
          .run(tenant, id, email, new Date().toISOString()),
      )
    } else {
      const current = db
        .prepare('SELECT status FROM certificates WHERE tenant=? AND id=?')
        .get(tenant, id)
      if (!current) throw new ApiError(404, 'Not found')
      if (current.status !== 'REVOKED') throw new Error('Revocation not persisted')
    }
    return { id, status: 'REVOKED' }
  })
}
