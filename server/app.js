import fastifyStatic from '@fastify/static'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import Fastify from 'fastify'
import { openDb } from './db.js'
import { seed } from './seed.js'
import { actorFor, issue, revoke, roster, ApiError } from './domain.js'
import { detail, list, queryPlan } from './query.js'
import { csvStream } from './export.js'

function certId(req) {
  const raw = req.params.id
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(+raw)) throw new ApiError(404, 'Not found')
  return +raw
}

export function buildApp({ path, mode = 'demo', logger = false }) {
  const db = openDb(path)
  try {
    seed(db, mode)
  } catch (error) {
    db.close()
    throw error
  }
  const api = Fastify({ logger })
  api.addHook('onClose', async () => db.close())
  const root = fileURLToPath(new URL('../dist/', import.meta.url))
  if (existsSync(root + 'index.html')) api.register(fastifyStatic, { root })
  api.decorateRequest('actor', null)
  api.addHook('onRequest', async (req, reply) => {
    if (!req.routeOptions.url?.startsWith('/api/')) return
    reply.header('Cache-Control', 'no-store')
    req.actor = actorFor(db, req.headers['x-actor'])
  })
  api.setErrorHandler((error, req, reply) => {
    reply.removeHeader('content-disposition').type('application/json')
    if (error.statusCode && error.statusCode < 500) {
      return reply.code(error.statusCode).send({ error: error.message })
    }
    req.log.error(error)
    return reply.code(503).send({ error: 'Service unavailable' })
  })
  api.get('/api/courses', async (req) =>
    db
      .prepare(
        `SELECT c.id,c.title, (SELECT count(*) FROM enrollments e
      WHERE e.tenant=c.tenant AND e.course=c.id) AS enrolments
      FROM courses c WHERE c.tenant=? ORDER BY c.id`,
      )
      .all(req.actor.tenant),
  )
  api.get('/api/courses/:id/enrollments', async (req) => roster(db, req.actor.tenant, req.params.id))
  api.get('/api/certificates', async (req) => list(db, req.actor, req.query))
  api.get('/api/certificates/:id', async (req) => detail(db, req.actor, certId(req)))
  api.post('/api/issuances', async (req) =>
    issue(db, req.actor, req.headers['idempotency-key'], req.body),
  )
  api.post('/api/certificates/:id/revoke', async (req) => revoke(db, req.actor, certId(req)))
  api.get('/api/certificates.csv', async (req, reply) => {
    const stream = csvStream(path, queryPlan(req.actor.tenant, req.query))
    reply.raw.once('close', () => stream.destroy())
    return reply
      .type('text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="certificates.csv"')
      .send(stream)
  })
  return api
}
