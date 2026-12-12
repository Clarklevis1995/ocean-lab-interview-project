import { useEffect, useRef, useState } from 'react'
import { type Actor, type Filter, request } from './api'
import { Facts, Guide, Panel } from './Panel'
import { Icon } from './ui'

type Selection = { filter: Filter; total: number; status: boolean }
export function Export({ actor, filter, total }: { actor: Actor; filter: Filter; total: number }) {
  const [selection, set] = useState<Selection>()
  const [phase, change] = useState<'ready' | 'confirm' | 'busy' | 'failed' | 'done'>('ready')
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => {
    if (phase !== 'done') return
    const timer = setTimeout(() => change('ready'), 4000)
    return () => clearTimeout(timer)
  }, [phase])
  function close() {
    change('ready')
    set(undefined)
  }
  async function download() {
    if (!selection || controller.current) return
    const current = new AbortController()
    controller.current = current
    change('busy')
    const params = new URLSearchParams({ ...selection.filter, includeStatus: String(selection.status) })
    try {
      const response = await request(
        actor,
        'certificates.csv?' + params,
        { signal: current.signal },
        65000,
      )
      const blob = await response.blob()
      if (current.signal.aborted) return
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = 'certificates-' + actor.tenant + '.csv'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 30000)
      change('done')
    } catch {
      if (!current.signal.aborted) change('failed')
    } finally {
      controller.current = null
    }
  }
  const count = selection?.total ?? 0
  const label = count.toLocaleString('en-AU') + (count === 1 ? ' record' : ' records')
  const sort = selection?.filter.sort
  const asc = selection?.filter.dir === 'asc'
  const order =
    sort === 'issuedDate'
      ? 'Issue date, ' + (asc ? 'oldest' : 'newest') + ' first'
      : (sort === 'learnerName' ? 'Learner' : 'Serial number') + ', ' + (asc ? 'A to Z' : 'Z to A')
  const error = phase === 'failed'
  return (
    <>
      <button
        className="btn export"
        disabled={!total || phase === 'busy'}
        title={'Export ' + total + ' matching records'}
        onClick={() => {
          set({ filter, total, status: false })
          change('confirm')
        }}
      >
        <Icon name="download" />
        {phase === 'busy' ? 'Exporting…' : 'Export CSV'}
      </button>
      {selection && (phase === 'confirm' || error) && (
        <Panel
          modal
          title={error ? 'Download interrupted' : 'Export certificates'}
          close={close}
          footer={
            <>
              <button className="btn" onClick={close}>
                Cancel
              </button>
              <button className="btn primary" onClick={download}>
                <Icon name="confirm-download" />
                {error ? 'Retry export' : 'Export ' + label}
              </button>
            </>
          }
        >
          {error ? (
            <p role="alert">
              The CSV could not be downloaded. Retry with the same search and sort order.
            </p>
          ) : (
            <>
              <p className="lead">All matching records across every page are included.</p>
              <Facts
                rows={[
                  ['Search', selection.filter.q || 'All records'],
                  ['Order', order],
                  ['Date format', 'YYYY-MM-DD　 /　 ' + actor.zone.split('/')[1]],
                ]}
              />
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={selection.status}
                  onChange={(e) => set({ ...selection, status: e.target.checked })}
                />
                Include certificate status
              </label>
              <Guide>
                The file includes revoked certificates. It lists learner, course, serial number and
                issue date{selection.status ? ', plus status.' : ', without status.'}
              </Guide>
            </>
          )}
        </Panel>
      )}
      {phase === 'busy' && (
        <div className="toast" role="status">
          <Icon name="pending" />
          Preparing CSV. You can still browse the register.
        </div>
      )}
      {phase === 'done' && (
        <button className="toast" onClick={close}>
          <Icon name="toast" />
          CSV ready　 /　 {label} exported.
        </button>
      )}
    </>
  )
}
