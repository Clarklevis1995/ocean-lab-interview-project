// Disposable browser test service. Faults never run in the actual application.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildApp } from '../server/app.js'
import { openDb } from '../server/db.js'
const dir = mkdtempSync(join(tmpdir(), 'banksia-browser-'))
const path = join(dir, 'test.sqlite')
const app = buildApp({ path })
const db = openDb(path)
db.exec(`DELETE FROM audit WHERE tenant='West';
  DELETE FROM certificates WHERE tenant='West';
  DELETE FROM operations WHERE tenant='West';`)
const faults = new Set(['/api/certificates', '/api/certificates.csv', '/api/issuances'])
app.addHook('onRequest', async (req, reply) => {
  const route = req.routeOptions.url
  if (route === '/api/certificates' && req.query.q === 'slow') {
    await new Promise((resolve) => setTimeout(resolve, 3000))
  }
  if (route !== '/api/issuances' && faults.delete(route)) {
    return reply.code(503).send({ error: 'Simulated interruption' })
  }
})
app.addHook('onSend', async (req, reply, payload) => {
  if (req.routeOptions.url === '/api/issuances' && faults.delete('/api/issuances')) {
    // The business transaction is already committed. Hide the real result once.
    reply.code(503)
    return JSON.stringify({ error: 'Simulated response loss' })
  }
  return payload
})
await app.listen({ port: 3101, host: '127.0.0.1' })
console.log('Rehearsal at http://127.0.0.1:3101')
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, async () => {
    await app.close()
    console.log(
      db
        .prepare("SELECT count(*) AS requestsStored FROM operations WHERE request_key LIKE 'api:%'")
        .get(),
    )
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
