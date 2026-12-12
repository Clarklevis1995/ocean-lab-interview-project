import { pathToFileURL } from 'node:url'
import { buildApp } from './app.js'

export function settings(env) {
  const mode = env.DATASET ?? 'demo'
  if (!['demo', 'load'].includes(mode)) throw new Error('Invalid DATASET')
  const port = Number(env.PORT ?? 3000)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid PORT')
  return { mode, path: env.DB_PATH ?? 'data/' + mode + '.sqlite', port }
}

export async function start(env, logger = true, factory = buildApp) {
  const { mode, path, port } = settings(env)
  const api = factory({ path, mode, logger })
  try {
    const url = await api.listen({ port, host: '127.0.0.1' })
    return { api, url }
  } catch (error) {
    await api.close()
    throw error
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { api } = await start(process.env)
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => api.close())
}
