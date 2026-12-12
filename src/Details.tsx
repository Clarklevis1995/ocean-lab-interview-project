import { useState } from 'react'
import { request, type Actor, type Certificate, useQuery } from './api'
import { State, Icon, Status, dateLabel } from './ui'
import { Panel, Facts } from './Panel'

export function Details({
  id,
  actor,
  close,
  changed,
}: {
  id: number
  actor: Actor
  close: () => void
  changed: () => void
}) {
  const path = 'certificates/' + id
  const { data: c, failed, reload } = useQuery<Certificate>(actor, path)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  async function revoke() {
    if (busy) return
    setBusy(true)
    setError(false)
    try {
      await request(actor, path + '/revoke', { method: 'POST' })
      setConfirm(false)
      reload()
      changed()
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  function cancel() {
    setConfirm(false)
    setError(false)
  }
  if (confirm && c)
    return (
      <Panel
        key="confirm"
        title="Revoke certificate?"
        close={cancel}
        busy={busy}
        modal
        footer={
          <>
            <button className="btn" disabled={busy} onClick={cancel}>
              Cancel
            </button>
            <button className="btn destructive" disabled={busy} onClick={revoke}>
              {busy ? 'Revoking…' : 'Revoke certificate'}
            </button>
          </>
        }
      >
        <p className="lead">This will invalidate the certificate immediately.</p>
        <Facts
          rows={[
            ['Learner', c.learnerName],
            ['Course', c.courseTitle],
            ['Serial number', c.serial],
          ]}
        />
        <p className="warning">
          This cannot be undone. The learner cannot be reissued this certificate.
        </p>
        {error && <p role="alert">Revocation could not be confirmed. Retry to check the status.</p>}
      </Panel>
    )
  return (
    <Panel
      key="details"
      title="Certificate details"
      close={close}
      footer={
        <>
          {c?.status === 'ACTIVE' && (
            <button className="btn danger" onClick={() => setConfirm(true)}>
              Revoke certificate
            </button>
          )}
          <button className="btn primary" onClick={close}>
            Done
          </button>
        </>
      }
    >
      {failed ? (
        <State title="Couldn’t load certificate" action="Try again" onAction={reload} />
      ) : !c ? (
        <State title="Loading certificate…" icon="loading" />
      ) : (
        <>
          <section className="certificate">
            <img className="mini-plant" alt="" src="/art/banksia.jpg" />
            <div className="eyebrow">
              <Icon name="award" />
              Certificate of completion
            </div>
            <h3>{c.learnerName}</h3>
            <p>{c.courseTitle}</p>
            <strong>Banksia Learning</strong>
          </section>
          <Facts
            rows={[
              ['Status', <Status value={c.status} />],
              ['Serial number', c.serial],
              ['Issued on', dateLabel(c.issuedDate) + ' at ' + c.issuedLocal.slice(-5)],
              ['Local time zone', c.timezone],
              ['Organisation', actor.tenant],
            ]}
          />
          {c.status === 'REVOKED' && (
            <div className="guide error">
              <Icon name="revoked" />
              This certificate has been revoked. It cannot be reissued in a new batch.
            </div>
          )}
        </>
      )}
    </Panel>
  )
}
