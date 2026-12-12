import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

export function openDb(path, readOnly = false) {
  if (!readOnly) mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path, { readOnly })
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=10000')
    if (!readOnly) db.exec('PRAGMA journal_mode=WAL')
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

// Callers must do all work synchronously on this connection before returning.
export function transaction(db, fn, write = true) {
  db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN')
  try {
    const value = fn()
    db.exec('COMMIT')
    return value
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

export function schema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tenants (
      id TEXT PRIMARY KEY, timezone TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS admins (
      email TEXT PRIMARY KEY, tenant TEXT NOT NULL REFERENCES tenants(id),
      UNIQUE(tenant,email)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS courses (
      tenant TEXT NOT NULL REFERENCES tenants(id), id TEXT NOT NULL, title TEXT NOT NULL,
      PRIMARY KEY(tenant,id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS learners (
      tenant TEXT NOT NULL REFERENCES tenants(id), id INTEGER NOT NULL, name TEXT NOT NULL,
      PRIMARY KEY(tenant,id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS enrollments (
      tenant TEXT NOT NULL, course TEXT NOT NULL, learner INTEGER NOT NULL,
      completed INTEGER NOT NULL CHECK(completed IN (0,1)),
      PRIMARY KEY(tenant,course,learner),
      FOREIGN KEY(tenant,course) REFERENCES courses(tenant,id),
      FOREIGN KEY(tenant,learner) REFERENCES learners(tenant,id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS operations (
      id TEXT PRIMARY KEY, tenant TEXT NOT NULL, actor TEXT NOT NULL, course TEXT NOT NULL,
      request_key TEXT NOT NULL, fingerprint TEXT NOT NULL, result TEXT CHECK(json_valid(result)),
      UNIQUE(tenant,actor,request_key), UNIQUE(tenant,id,actor),
      FOREIGN KEY(tenant,actor) REFERENCES admins(tenant,email),
      FOREIGN KEY(tenant,course) REFERENCES courses(tenant,id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS certificates (
      id INTEGER PRIMARY KEY, tenant TEXT NOT NULL, course TEXT NOT NULL, learner INTEGER NOT NULL,
      serial TEXT NOT NULL UNIQUE, issued_at TEXT NOT NULL, local_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','REVOKED')),
      UNIQUE(tenant,course,learner), UNIQUE(tenant,id),
      FOREIGN KEY(tenant,course,learner) REFERENCES enrollments(tenant,course,learner)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS by_date ON certificates(tenant,local_date DESC,id);
    CREATE INDEX IF NOT EXISTS serial_numbers
      ON certificates(tenant,substr(serial,1,2),CAST(substr(serial,3) AS INTEGER) DESC);
    CREATE TABLE IF NOT EXISTS audit (
      tenant TEXT NOT NULL, certificate INTEGER NOT NULL, actor TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('ISSUE','REVOKE')), at TEXT NOT NULL, operation TEXT,
      PRIMARY KEY(tenant,certificate,kind),
      FOREIGN KEY(tenant,certificate) REFERENCES certificates(tenant,id),
      FOREIGN KEY(tenant,actor) REFERENCES admins(tenant,email),
      FOREIGN KEY(tenant,operation,actor) REFERENCES operations(tenant,id,actor),
      CHECK((kind='ISSUE')=(operation IS NOT NULL))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS dataset (id INTEGER PRIMARY KEY CHECK(id=1), name TEXT NOT NULL) STRICT;
  `)
}
