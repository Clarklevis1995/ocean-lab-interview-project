import { openDb } from '../server/db.js'
import { seed } from '../server/seed.js'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: { load: { type: 'boolean' }, db: { type: 'string' } } })
const mode = values.load ? 'load' : 'demo'
const path = values.db ?? 'data/' + mode + '.sqlite'
const db = openDb(path)
try {
  const created = seed(db, mode)
  const counts = db
    .prepare('SELECT tenant,count(*) AS certificates FROM certificates GROUP BY tenant')
    .all()
  console.log(JSON.stringify({ path, mode, created, counts }))
} finally {
  db.close()
}
