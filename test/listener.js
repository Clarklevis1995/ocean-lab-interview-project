import { parentPort, workerData } from 'node:worker_threads'
import { start } from '../server/main.js'
const { api, url } = await start({ DB_PATH: workerData, DATASET: 'load', PORT: '0' }, false)
parentPort.once('message', async () => {
  await api.close()
  parentPort.close()
})
parentPort.postMessage(url)
