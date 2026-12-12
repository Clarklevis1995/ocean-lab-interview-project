import { Worker } from 'node:worker_threads'
import { Readable } from 'node:stream'

export function csvStream(path, plan) {
  const worker = new Worker(new URL('./export-worker.js', import.meta.url), {
    workerData: { path, plan },
    execArgv: [],
  })
  let done = false
  const stream = new Readable({
    read() {
      worker.postMessage('next')
    },
    destroy(error, callback) {
      done = true
      worker.terminate().then(() => callback(error), callback)
    },
  })
  worker.on('message', (next) => {
    done = next.done
    stream.push(done ? null : next.value)
  })
  worker.once('error', (error) => stream.destroy(error))
  worker.once('exit', () => {
    if (!done) stream.destroy(new Error('Export interrupted'))
  })
  return stream
}
