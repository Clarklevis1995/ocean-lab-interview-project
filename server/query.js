import { transaction } from './db.js'
import { ApiError, localTime } from './domain.js'

const fields = `c.id,c.serial,c.local_date AS issuedDate,c.issued_at AS issuedAt,c.status,
  l.name AS learnerName,k.title AS courseTitle`
const from = `FROM certificates c
  JOIN learners l ON l.tenant=c.tenant AND l.id=c.learner
  JOIN courses k ON k.tenant=c.tenant AND k.id=c.course
  WHERE c.tenant=?`

function integer(raw, fallback, max) {
  if (raw === undefined) return fallback
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw) || +raw > max) {
    throw new ApiError(400, 'Invalid page')
  }
  return +raw
}

export function queryPlan(tenant, query) {
  const { q = '', sort = 'issuedDate', dir = 'desc', includeStatus = 'false' } = query
  const columns = { issuedDate: 'c.local_date', learnerName: 'l.name', serial: 'c.serial' }
  if (
    typeof sort !== 'string' ||
    !Object.hasOwn(columns, sort) ||
    !['asc', 'desc'].includes(dir) ||
    !['true', 'false'].includes(includeStatus) ||
    typeof q !== 'string'
  ) {
    throw new ApiError(400, 'Invalid query')
  }
  const params = [tenant]
  let source = from
  if (q.trim()) {
    source += ' AND (instr(lower(l.name),lower(?))>0 OR instr(lower(c.serial),lower(?))>0)'
    params.push(q.trim(), q.trim())
  }
  return {
    select: 'SELECT ' + fields + ' ' + source + ' ORDER BY ' + columns[sort] + ' ' + dir + ', c.id ASC',
    count: 'SELECT count(*) AS total ' + source,
    params,
    includeStatus: includeStatus === 'true',
    page: integer(query.page, 1, 1_000_000_000),
    pageSize: integer(query.pageSize, 20, 100),
  }
}

function present(row, timezone) {
  return { ...row, timezone, issuedLocal: localTime(row.issuedAt, timezone) }
}

export function detail(db, actor, id) {
  const row = db.prepare('SELECT ' + fields + ' ' + from + ' AND c.id=?').get(actor.tenant, id)
  if (!row) throw new ApiError(404, 'Not found')
  return present(row, actor.timezone)
}

export function list(db, actor, query) {
  const { select, count, params, page, pageSize } = queryPlan(actor.tenant, query)
  // Count and page must see the same snapshot even during a concurrent commit.
  return transaction(
    db,
    () => {
      const { total } = db.prepare(count).get(...params)
      const rows = db
        .prepare(select + ' LIMIT ? OFFSET ?')
        .all(...params, pageSize, (page - 1) * pageSize)
      return { total, page, pageSize, items: rows.map((row) => present(row, actor.timezone)) }
    },
    false,
  )
}
