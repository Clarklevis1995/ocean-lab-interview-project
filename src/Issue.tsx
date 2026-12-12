import { useState, useRef } from 'react'
import { request, ApiError, type Actor, useQuery } from './api'
import { Panel, Guide } from './Panel'
import { Avatar, Badge, Icon, State } from './ui'

type Course = { id: string; title: string; enrolments: number }
type Learner = { learnerName: string; learnerId: number; serial: string | null }
type Enrolment = Learner & { completed: number; status: 'ACTIVE' | 'REVOKED' | null }
type Outcome = Learner & {
  outcome: 'issued' | 'skipped' | 'failed'
  reason?: string
  certificateId?: number
}
type Result = { counts: { issued: number; skipped: number; failed: number }; outcomes: Outcome[] }
type Pending = { course: Course; key: string }
type Props = { actor: Actor; close: () => void; changed: () => void; view: (id: number) => void }
function plural(count: number, word: string) {
  return count + ' ' + word + (count === 1 ? '' : 's')
}

function rosterInfo(row: Enrolment | Outcome) {
  const reason =
    'outcome' in row
      ? row.reason
      : row.status === 'REVOKED'
        ? 'revoked'
        : row.status
          ? 'already_certified'
          : !row.completed
            ? 'incomplete'
            : null
  switch (reason) {
    case 'revoked':
      return 'Certificate revoked'
    case 'already_certified':
      return 'Already issued' + (row.serial ? '　/　' + row.serial : '')
    case 'incomplete':
      return 'Course incomplete'
    case 'write_failed':
      return 'Could not save this certificate'
    default:
      return 'Course completed'
  }
}

function People({ rows, view }: { rows: (Enrolment | Outcome)[]; view: Props['view'] }) {
  const [limit, more] = useState(100)
  return (
    <div className="people">
      {rows.slice(0, limit).map((r) => {
        const label =
          'outcome' in r
            ? r.outcome[0].toUpperCase() + r.outcome.slice(1)
            : r.completed && !r.status
              ? 'Eligible'
              : 'Will skip'
        return (
          <div className="learner" key={r.learnerId}>
            <Avatar name={r.learnerName} />
            <div>
              <b>{r.learnerName}</b>
              {'outcome' in r && r.certificateId ? (
                <button className="link" onClick={() => view(r.certificateId!)}>
                  View certificate　/　{r.serial}
                </button>
              ) : (
                <p>{rosterInfo(r)}</p>
              )}
            </div>
            <Badge label={label} />
          </div>
        )
      })}
      {limit < rows.length && (
        <button className="link" onClick={() => more(limit + 100)}>
          Show more learners
        </button>
      )}
    </div>
  )
}

export function Issue({ actor, close, changed, view }: Props) {
  const storage = 'banksia:pending:' + actor.email
  const [pending, setPending] = useState<Pending | null>(() =>
    JSON.parse(sessionStorage.getItem(storage) ?? 'null'),
  )
  const [course, choose] = useState<Course | null>(pending?.course ?? null)
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [result, setResult] = useState<Result>()
  const lock = useRef(false)
  const courses = useQuery<Course[]>(actor, 'courses')
  const roster = useQuery<Enrolment[]>(
    actor,
    course ? 'courses/' + encodeURIComponent(course.id) + '/enrollments' : null,
  )
  const rows = roster.data ?? []
  const eligible = rows.filter((r) => r.completed && !r.status).length
  async function submit() {
    if (!course || lock.current) return
    lock.current = true
    const original = pending ?? { course, key: crypto.randomUUID() }
    sessionStorage.setItem(storage, JSON.stringify(original))
    setBusy(true)
    try {
      const response = await request(
        actor,
        'issuances',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': original.key },
          body: JSON.stringify({ courseId: original.course.id }),
        },
        60000,
      )
      const data: Result = await response.json()
      setResult(data)
      setPending(null)
      sessionStorage.removeItem(storage)
      changed()
    } catch (error) {
      setPending(original)
      setConflict(error instanceof ApiError && error.code === 409)
    } finally {
      setBusy(false)
      lock.current = false
    }
  }
  function newBatch() {
    sessionStorage.removeItem(storage)
    setConflict(false)
    setPending(null)
    setResult(undefined)
    roster.reload()
  }
  if (busy)
    return (
      <Panel key="busy" title="Issuing certificates…" modal busy close={close} footer={null}>
        <div className="state" role="status">
          <div className="symbol">
            <Icon name="progress" />
          </div>
          Checking {course?.enrolments} enrolments in {course?.title}.<progress />
        </div>
      </Panel>
    )
  if (pending)
    return (
      <Panel
        key="pending"
        modal
        title={conflict ? 'Batch key already used' : 'Issue result not confirmed'}
        close={close}
        footer={
          <>
            <button className="btn" onClick={close}>
              Close
            </button>
            <button className="btn primary" onClick={conflict ? newBatch : submit}>
              {conflict ? 'Review new batch' : 'Retry original batch'}
            </button>
          </>
        }
      >
        <p className="lead">
          {conflict
            ? 'This key belongs to a different request. Review the course before starting a new batch.'
            : 'We couldn’t confirm the result for ' +
              pending.course.title +
              '. Retry this batch to check the original result without issuing duplicates.'}
        </p>
      </Panel>
    )
  if (result) {
    const { issued, skipped, failed } = result.counts
    return (
      <Panel
        key="result"
        title="Issue results"
        close={close}
        footer={
          <>
            {failed > 0 && (
              <button className="btn" onClick={newBatch}>
                Review new batch
              </button>
            )}
            <button className="btn primary" onClick={close}>
              View register
            </button>
          </>
        }
      >
        <div className={'symbol ' + (failed ? 'error' : '')}>
          <Icon name={failed ? 'partial' : 'check'} />
        </div>
        <h3 className="summary">{plural(issued, 'certificate')} issued</h3>
        <p className="lead">{course?.title}</p>
        <div className="totals">
          {Object.entries({ Issued: issued, Skipped: skipped, Failed: failed }).map(
            ([label, count]) => (
              <div key={label}>
                <b>{count}</b>
                {label}
              </div>
            ),
          )}
        </div>
        <People rows={result.outcomes} view={view} />
        {failed > 0 && <p role="alert">Start a new batch to retry. Issued records will be skipped.</p>}
      </Panel>
    )
  }
  return (
    <Panel
      title="Issue certificates"
      close={close}
      footer={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button
            className="btn primary issue-confirm"
            disabled={!rows.length || show}
            onClick={submit}
          >
            {eligible
              ? 'Issue ' + plural(eligible, 'certificate')
              : rows.length
                ? 'Check eligibility'
                : 'Issue certificates'}
          </button>
        </>
      }
    >
      <div className="eyebrow">{course ? 'Step 2 of 2　 /　 Review' : 'Step 1 of 2　 /　 Course'}</div>
      {!course && (
        <p className="lead explain">
          Choose a course to review enrolments and see who qualifies for a certificate.
        </p>
      )}
      {courses.failed ? (
        <State title="Can’t load courses" action="Try again" onAction={courses.reload} />
      ) : (
        <>
          <div
            className="picker"
            onKeyDown={(e) => {
              if (e.key === 'Escape' && show) {
                e.preventDefault()
                setShow(false)
              }
            }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setShow(false)
            }}
          >
            <b>Course</b>
            <button
              className="choice"
              aria-expanded={show}
              disabled={!courses.data?.length}
              onClick={() => setShow(!show)}
            >
              {course?.title ??
                (!courses.data
                  ? 'Loading courses…'
                  : courses.data.length
                    ? 'Select a course'
                    : 'No courses available')}
              <Icon name="select" />
            </button>
            {show && (
              <div className="options">
                {courses.data?.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      choose(c)
                      setShow(false)
                    }}
                  >
                    <Icon name="course" />
                    <b>{c.title}</b>
                    <span>{plural(c.enrolments, 'enrolment')}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {course &&
            (roster.failed ? (
              <State title="Can’t load enrolments" action="Try again" onAction={roster.reload} />
            ) : !roster.data ? (
              <State icon="loading" title="Loading enrolments…" />
            ) : (
              <>
                <h3 className="roster-title">{plural(rows.length, 'enrolled learner')}</h3>
                <p className="lead">
                  {eligible} eligible, {rows.length - eligible} will be skipped
                </p>
                <People key={course.id} rows={rows} view={view} />
              </>
            ))}
          <Guide>
            {course
              ? 'Eligibility is checked again when you issue. Existing certificates will not be duplicated.'
              : 'All learners enrolled in this course will be checked, regardless of your register search.'}
          </Guide>
        </>
      )}
    </Panel>
  )
}
