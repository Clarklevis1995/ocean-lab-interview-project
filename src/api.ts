import { useEffect, useState } from 'react'

export const admins = [
  { name: 'Alice', tenant: 'East', email: 'alice@east.test', zone: 'Australia/Sydney' },
  { name: 'Bob', tenant: 'West', email: 'bob@west.test', zone: 'Australia/Perth' },
]
export type Actor = (typeof admins)[number]
export type Certificate = {
  id: number
  learnerName: string
  courseTitle: string
  serial: string
  issuedDate: string
  issuedLocal: string
  timezone: string
  status: 'ACTIVE' | 'REVOKED'
}
export type Page = { items: Certificate[]; total: number; page: number; pageSize: number }
export type Sort = 'learnerName' | 'serial' | 'issuedDate'
export type Filter = { q: string; sort: Sort; dir: 'asc' | 'desc' }
export class ApiError extends Error {
  constructor(public code: number) {
    super('Request failed (' + code + ')')
  }
}

export async function request(actor: Actor, path: string, options: RequestInit = {}, timeout = 15000) {
  const deadline = AbortSignal.timeout(timeout)
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline
  const response = await fetch('/api/' + path, {
    ...options,
    signal,
    headers: { 'X-Actor': actor.email, ...options.headers },
  })
  if (!response.ok) throw new ApiError(response.status)
  return response
}

export function useQuery<T>(actor: Actor, path: string | null) {
  const [version, setVersion] = useState(0)
  const key = JSON.stringify([actor.email, path, version])
  const [result, setResult] = useState<{ key: string; data?: T; failed?: boolean }>()
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    request(actor, path, { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data })
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ key, failed: true })
      })
    return () => controller.abort()
  }, [key, path, actor])
  return {
    data: result?.key === key ? result.data : undefined,
    failed: result?.key === key && result.failed,
    reload: () => setVersion((v) => v + 1),
  }
}
