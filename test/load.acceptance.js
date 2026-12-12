import test from 'node:test'
import assert from 'node:assert/strict'
import { Worker } from 'node:worker_threads'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { parse } from 'csv-parse/sync'
import { fixture, count, consistent, alice, bob } from './helpers.js'

async function serve(path, workers) {
  const instance = new Worker(new URL('./listener.js', import.meta.url), {
    workerData: path,
    execArgv: [],
  })
  workers.push(instance)
  const [url] = await once(instance, 'message')
  return url + '/api/'
}

async function request(base, route, { actor = alice, key, body, post = false, expected = 200 } = {}) {
  const headers = { 'x-actor': actor }
  if (key) headers['idempotency-key'] = key
  if (body) headers['content-type'] = 'application/json'
  const response = await fetch(base + route, {
    headers,
    method: body || post ? 'POST' : 'GET',
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  })
  assert.equal(response.status, expected, route + ' HTTP ' + response.status)
  return response
}

// The oracle is independent of the SQL joins and sort used by the API.
// IDs are assigned in serial order; every 100th row has the same learner name.
function verifyCSV(buffer, subset) {
  const rows = parse(buffer)
  assert.deepEqual(rows[0], ['learner_name', 'course_title', 'serial_number', 'issue_date'])
  assert.equal(rows.length, subset ? 10001 : 100001)
  let pos = 1
  for (let group = 0; group < (subset ? 10 : 100); group++) {
    const n = subset ? 9 - group : group
    const name = 'User' + String(n).padStart(3, '0')
    for (let i = n; i < 100000; i += 100) {
      const row = rows[pos++]
      const serial = 'LOAD-' + String(i).padStart(6, '0')
      if (
        row.length !== 4 ||
        row[0] !== name ||
        row[1] !== 'Safety 101' ||
        row[2] !== serial ||
        row[3] !== '2026-01-11'
      ) {
        assert.fail(
          'Unexpected row ' +
            (pos - 1) +
            ': ' +
            JSON.stringify(row) +
            ' expected ' +
            name +
            ' ' +
            serial,
        )
      }
    }
  }
}

async function download(t, url, checkList = false, subset = false) {
  const query = subset ? 'q=User00&sort=learnerName&dir=desc' : 'q=LOAD&sort=learnerName&dir=asc'
  const start = performance.now()
  const csv = await request(url, 'certificates.csv?' + query)
  const parts = []
  let listTask, listFinished
  for await (const part of csv.body) {
    parts.push(part)
    if (checkList && !listTask) {
      listTask = request(url, 'certificates?' + query)
        .then((res) => res.json())
        .then((data) => {
          listFinished = performance.now()
          return data
        })
    }
  }
  const end = performance.now()
  assert.ok(end - start < 60000, 'download exceeded 60s')
  if (checkList) {
    const page = await listTask
    assert.ok(listFinished < end, 'list did not complete during the first CSV transfer')
    assert.equal(page.total, 100000)
    assert.equal(page.items.length, 20)
    assert.equal(page.items[1].serial, 'LOAD-000100')
    t.diagnostic(
      'concurrent list finished at ' + Math.round(listFinished - start) + ' ms after export started',
    )
  }
  const buffer = Buffer.concat(parts)
  verifyCSV(buffer, subset)
  const hash = createHash('sha256').update(buffer).digest('hex')
  t.diagnostic(
    JSON.stringify({ query, ms: Math.round(end - start), bytes: buffer.length, sha256: hash }),
  )
  return hash
}

test(
  'A6 real HTTP, 100k x 2, subset, concurrent readers and two independent writers',
  { timeout: 120000 },
  async (t) => {
    const workers = []
    t.after(async () => {
      await Promise.all(
        workers.map(async (worker) => {
          if (worker.threadId === -1) return
          const stopped = once(worker, 'exit')
          worker.postMessage('close')
          await stopped
        }),
      )
    })
    const { db, path } = fixture(t, 'load')
    assert.equal(count(db, "certificates WHERE tenant='East'"), 100000)
    assert.equal(count(db, "certificates WHERE tenant='West'"), 1)
    const [a, b] = await Promise.all([serve(path, workers), serve(path, workers)])
    const first = await download(t, a, true)
    const second = await download(t, b)
    assert.equal(first, second)
    await download(t, a, false, true)
    const west = await (await request(b, 'certificates?q=LOAD', { actor: bob })).json()
    assert.equal(west.total, 1)
    assert.equal(west.items[0].serial, 'WEST-LOAD-001')
    consistent(db)

    // Add 4,999 new enrollments to the one pre-existing E2 enrollment.
    db.exec(`INSERT INTO enrollments SELECT tenant,'E2',id,1 FROM learners
    WHERE tenant='East' AND id BETWEEN 100 AND 5098`)
    // Start a real streaming read before writes. The final row is specifically revoked
    // after headers arrive so a per-page requery would incorrectly show its new state.
    const snapshot = await request(a, 'certificates.csv?q=LOAD&sort=serial&dir=asc&includeStatus=true')
    const start = performance.now()
    const burst = (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(i % 2 ? a : b, i)))
    const bulk = async (server, key, courseId) =>
      (await request(server, 'issuances', { key, body: { courseId } })).json()
    const [same, different, revoked] = await Promise.all([
      burst(12, (server) => bulk(server, 'shared', 'E2')),
      burst(16, (server, i) => bulk(server, 'distinct-' + i, 'E1')),
      burst(100, async (server, i) =>
        (
          await request(server, 'certificates/' + (100000 - Math.floor(i / 4)) + '/revoke', {
            post: true,
          })
        ).json(),
      ),
    ])
    const writeMs = Math.round(performance.now() - start)
    const snapshotRows = parse(await snapshot.text())
    assert.equal(snapshotRows.length, 100001)
    assert.ok(
      snapshotRows.slice(1).every((row) => row[4] === 'ACTIVE'),
      'torn snapshot during concurrent writes',
    )
    const after = await (await request(b, 'certificates/100000')).json()
    assert.equal(after.status, 'REVOKED')
    assert.equal(after.serial, 'LOAD-099999')
    for (const result of same) assert.deepEqual(result, same[0])
    assert.deepEqual(same[0].counts, { issued: 5000, skipped: 0, failed: 0 })
    assert.equal(new Set(same[0].outcomes.map((r) => r.serial)).size, 5000)
    assert.equal(new Set(same[0].outcomes.map((r) => r.learnerId)).size, 5000)
    assert.equal(
      different.reduce((n, r) => n + r.counts.issued, 0),
      2,
    )
    assert.equal(
      different.reduce((n, r) => n + r.counts.failed, 0),
      0,
    )
    assert.ok(revoked.every((r) => r.status === 'REVOKED'))
    assert.equal(count(db, "audit WHERE kind='REVOKE'"), 25)
    assert.equal(count(db, 'operations'), 2 + 1 + 16)
    assert.equal(count(db, 'certificates'), 105003)
    assert.equal(count(db, "certificates WHERE tenant='West'"), 1)
    // Race a replay with conflicting payloads and foreign actors on both connections.
    await burst(32, async (server, i) => {
      const variant = Math.floor(i / 2) % 4
      if (variant === 0) {
        assert.deepEqual(await bulk(server, 'shared', 'E2'), same[0])
      } else {
        const foreign = variant === 1
        const body = variant === 2 ? { courseId: 'E1' } : { courseId: 'E2', extra: true }
        const response = await request(server, 'issuances', {
          key: 'shared',
          actor: foreign ? bob : alice,
          body,
          expected: foreign ? 404 : 409,
        })
        assert.ok((await response.json()).error)
      }
    })
    assert.equal(count(db, 'operations'), 19)
    assert.equal(count(db, 'certificates'), 105003)
    assert.equal(count(db, 'audit'), 105028)
    const stored = db
      .prepare("SELECT id,serial,learner FROM certificates WHERE course='E2' ORDER BY learner")
      .all()
    for (const [i, row] of stored.entries()) {
      const outcome = same[0].outcomes[i]
      assert.equal(row.serial, outcome.serial)
      assert.equal(row.id, outcome.certificateId)
      assert.equal(row.learner, outcome.learnerId)
    }
    consistent(db)
    t.diagnostic(
      JSON.stringify({
        writeRequests: 128,
        replayAndConflictRequests: 32,
        writeMs,
        certificates: 105003,
        revocations: 25,
        integrity: 'ok',
      }),
    )
  },
)
