import test from 'node:test'
import assert from 'node:assert/strict'
import { parse } from 'csv-parse/sync'
import { buildApp } from '../server/app.js'
import { fixture, count, consistent, alice, bob } from './helpers.js'

function setup(t) {
  let app
  t.after(async () => app?.close())
  const { path, db } = fixture(t)
  app = buildApp({ path })
  async function send(url, { actor = alice, body, key, code = 200, post = false } = {}) {
    const headers = {}
    if (actor) headers['x-actor'] = actor
    if (key) headers['idempotency-key'] = key
    const res = await app.inject({
      method: post || body ? 'POST' : 'GET',
      url: '/api/' + url,
      headers,
      payload: body,
    })
    assert.equal(res.statusCode, code, res.body.slice(0, 200))
    return res.headers['content-type'].startsWith('text/csv') ? parse(res.body) : res.json()
  }
  return {
    send,
    db,
    async restart() {
      await app.close()
      app = buildApp({ path })
    },
  }
}

test('A1 actor header, course scope, roster, list, CSV, detail, issue and revoke isolation', async (t) => {
  const { send, db } = setup(t)
  for (const actor of [null, 'nobody']) await send('courses', { actor, code: 401 })
  const west = { actor: bob }
  const missing = { ...west, code: 404 }
  assert.deepEqual(await send('courses', west), [{ id: 'W1', title: 'Safety 101', enrolments: 3 }])
  assert.equal((await send('courses/W1/enrollments', west)).length, 3)
  await send('courses/E1/enrollments', missing)
  assert.deepEqual(await send('certificates/1', missing), await send('certificates/999', missing))
  await send('certificates/1/revoke', { ...missing, post: true })
  await send('issuances', { ...missing, key: 'X', body: { courseId: 'E1' } })
  const page = await send('certificates?tenant=East', west)
  assert.equal(page.total, 1)
  assert.equal(page.items[0].serial, 'W-001')
  assert.equal((await send('certificates?q=E-001', west)).total, 0)
  assert.deepEqual((await send('certificates.csv?tenant=East', west)).slice(1), [
    ['Chen Yu', 'Safety 101', 'W-001', '2026-01-10'],
  ])
  assert.equal((await send('certificates.csv?q=E-001', west)).length, 1)
  for (const table of ['certificates', 'operations', 'audit']) assert.equal(count(db, table), 2)
  consistent(db)
})

test('A2/A3/A4 concurrent same key, key misuse and service restart', async (t) => {
  const { send, db, restart } = setup(t)
  const request = { key: 'K', body: { courseId: 'E1' } }
  const results = await Promise.all(Array.from({ length: 10 }, () => send('issuances', request)))
  for (const result of results) assert.deepEqual(result, results[0])
  assert.deepEqual(results[0].counts, { issued: 1, skipped: 2, failed: 0 })
  assert.deepEqual(
    results[0].outcomes.map((r) => r.outcome),
    ['issued', 'skipped', 'skipped'],
  )
  await send('issuances', { ...request, body: { courseId: 'E2' }, code: 409 })
  await send('issuances', { ...request, body: { courseId: 'E1', extra: true }, code: 409 })
  await restart()
  assert.deepEqual(await send('issuances', request), results[0])
  for (const table of ['certificates', 'operations', 'audit']) assert.equal(count(db, table), 3)
  consistent(db)
})

test('invalid input and database exceptions return explicit HTTP codes, no partial write', async (t) => {
  const { send, db } = setup(t)
  await send('certificates?sort=bad', { code: 400 })
  await send('certificates.csv?includeStatus=bad', { code: 400 })
  await send('certificates/1x', { code: 404 })
  await send('issuances', { body: { courseId: 'E1' }, code: 400 })
  await send('issuances', { body: {}, key: 'x', code: 400 })
  db.exec("CREATE TRIGGER broken BEFORE UPDATE ON operations BEGIN SELECT RAISE(ABORT,'internal'); END")
  assert.deepEqual(await send('issuances', { body: { courseId: 'E1' }, key: 'x', code: 503 }), {
    error: 'Service unavailable',
  })
  assert.equal(count(db, 'operations'), 2)
  consistent(db)
})

test('A5/A7 local display, repeat revoke and both export formats', async (t) => {
  const { send, db } = setup(t)
  assert.equal((await send('certificates/1')).issuedLocal, '2026-01-11 00:30')
  assert.equal((await send('certificates/2', { actor: bob })).issuedLocal, '2026-01-10 21:30')
  const times = await Promise.all(
    Array.from({ length: 10 }, () => send('certificates/1/revoke', { post: true })),
  )
  assert.ok(times.every((x) => x.status === 'REVOKED'))
  assert.equal((await send('certificates')).items[0].status, 'REVOKED')
  const normal = await send('certificates.csv')
  const status = await send('certificates.csv?includeStatus=true')
  assert.deepEqual(normal[1], ['Chen Yu', 'Safety 101', 'E-001', '2026-01-11'])
  assert.deepEqual(status[1], [...normal[1], 'REVOKED'])
  assert.equal(count(db, "audit WHERE kind='REVOKE'"), 1)
  consistent(db)
})

test('course counts, serial preview and stable per-tenant numbering including empty rosters', async (t) => {
  const { db, send } = setup(t)
  db.exec("INSERT INTO courses VALUES ('East','E3','Empty')")
  const courses = await send('courses')
  assert.deepEqual(
    courses.map((c) => c.enrolments),
    [3, 1, 0],
  )
  const empty = await send('issuances', { body: { courseId: 'E3' }, key: 'empty' })
  assert.deepEqual(empty.outcomes, [])
  const data = await send('issuances', { body: { courseId: 'E1' }, key: 'key' })
  assert.equal(data.outcomes[0].serial, 'E-002')
  assert.equal(data.outcomes[2].serial, 'E-001')
  assert.equal((await send('courses/E1/enrollments'))[0].serial, 'E-002')
  assert.equal(
    (await send('issuances', { actor: bob, body: { courseId: 'W1' }, key: 'key' })).outcomes[0].serial,
    'W-002',
  )
  consistent(db)
})

test('existing key cannot disclose another tenant’s roster through a mismatch response', async (t) => {
  const { send, db } = setup(t)
  const original = await send('issuances', { actor: bob, key: 'original', body: { courseId: 'W1' } })
  const bad = { actor: bob, key: 'original', code: 404 }
  assert.deepEqual(
    await send('issuances', { ...bad, body: { courseId: 'E1' } }),
    await send('issuances', { ...bad, body: { courseId: 'unknown' } }),
  )
  assert.deepEqual(
    await send('issuances', { actor: bob, key: 'original', body: { courseId: 'W1' } }),
    original,
  )
  consistent(db)
})

test('anonymous API calls fail on every route, responses cannot be cached between administrators', async (t) => {
  const { path } = fixture(t)
  const app = buildApp({ path })
  try {
    for (const url of [
      'courses',
      'courses/E1/enrollments',
      'certificates',
      'certificates.csv',
      'certificates/1',
      'issuances',
      'certificates/1/revoke',
    ]) {
      const method = url === 'issuances' || url.endsWith('revoke') ? 'POST' : 'GET'
      const r = await app.inject({ url: '/api/' + url, method })
      assert.equal(r.statusCode, 401)
      assert.equal(r.headers['cache-control'], 'no-store')
    }
    const ok = await app.inject({ url: '/api/certificates', headers: { 'x-actor': alice } })
    assert.equal(ok.headers['cache-control'], 'no-store')
  } finally {
    await app.close()
  }
})
