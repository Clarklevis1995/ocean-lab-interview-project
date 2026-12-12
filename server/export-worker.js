import { parentPort, workerData } from 'node:worker_threads'
import { openDb } from './db.js'
import { chunks } from './csv.js'

const db = openDb(workerData.path, true)
const iterator = chunks(db, workerData.plan)
// One response per pull, keeping a single SQLite snapshot open for the entire CSV.
parentPort.on('message', () => {
  const next = iterator.next()
  parentPort.postMessage(next)
  if (next.done) {
    db.close()
    parentPort.close()
  }
})
