import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDb } from '../server/db.js'
import { settings, start } from '../server/main.js'
import { buildApp } from '../server/app.js'
import { fixture, count, consistent } from './helpers.js'

test('startup picks separate files, validates settings and rejects wrong dataset', (t) => {
  assert.deepEqual(settings({}), { mode: 'demo', path: 'data/demo.sqlite', port: 3000 })
  assert.equal(settings({ DATASET: 'load' }).path, 'data/load.sqlite')
  assert.throws(() => settings({ DATASET: 'other' }), /Invalid DATASET/)
  assert.throws(() => settings({ PORT: 'abc' }), /Invalid PORT/)
  const { path, db } = fixture(t)
  assert.throws(() => buildApp({ path, mode: 'load' }), /mix/)
  assert.equal(count(db, 'certificates'), 2)
  writeFileSync(path + '.bad', 'not a sqlite database')
  assert.throws(() => openDb(path + '.bad'), /not a database/)
})

test('one-click seed CLI works in an empty directory and keeps existing data', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ocean-cli-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const run = (...args) =>
    JSON.parse(
      execFileSync(process.execPath, ['scripts/seed.js', '--db', join(dir, 'db.sqlite'), ...args]),
    )
  const first = run()
  assert.equal(first.created, true)
  assert.deepEqual(first.counts, [
    { tenant: 'East', certificates: 1 },
    { tenant: 'West', certificates: 1 },
  ])
  assert.equal(run().created, false)
})

test('startup releases the database when the HTTP listener cannot start', async (t) => {
  const { path } = fixture(t)
  const failure = new Error('address already in use')
  const close = t.mock.fn(async () => {})
  const app = {
    listen: async () => {
      throw failure
    },
    close,
  }
  await assert.rejects(
    start({ DB_PATH: path }, false, () => app),
    failure,
  )
  assert.equal(close.mock.callCount(), 1)
})

test('startup binds to loopback and respects DATASET, DB_PATH and PORT', async (t) => {
  const { path } = fixture(t)
  const listen = t.mock.fn(async () => 'http://127.0.0.1:10001')
  const factory = t.mock.fn(() => ({ listen }))
  const result = await start({ DB_PATH: path, PORT: '10001' }, false, factory)
  assert.equal(result.url, 'http://127.0.0.1:10001')
  assert.deepEqual(factory.mock.calls[0].arguments, [{ path, mode: 'demo', logger: false }])
  assert.deepEqual(listen.mock.calls[0].arguments, [{ host: '127.0.0.1', port: 10001 }])
})

test('review fixture spans two pages without replacing prior state or accessing the demo', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ocean-review-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'review.sqlite')
  const create = () =>
    execFileSync(process.execPath, ['scripts/review.js'], {
      env: { ...process.env, DB_PATH: path },
      stdio: 'pipe',
    })
  create()
  assert.throws(create, /already exists/)
  const db = openDb(path, true)
  try {
    assert.equal(count(db, "certificates WHERE tenant='East'"), 21)
    assert.equal(count(db, "certificates WHERE status='REVOKED'"), 1)
    consistent(db)
  } finally {
    db.close()
  }
})
