import { Export } from './Export'
import { Issue } from './Issue'
import { Details } from './Details'
import { useState } from 'react'
import { type Actor, type Filter, type Page, type Sort, useQuery } from './api'
import { Avatar, Status, Icon, dateLabel, State } from './ui'

function Pager({ data, move }: { data: Page; move: (page: number) => void }) {
  const { page, pageSize, total } = data
  const pages = Math.ceil(total / pageSize)
  const first = Math.max(1, Math.min(pages - 2, page - 1))
  return (
    <div className="pager">
      <span>
        Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of{' '}
        {total.toLocaleString('en-AU')} {total === 1 ? 'certificate' : 'certificates'}
      </span>
      <nav aria-label="Pagination">
        <button disabled={page === 1} onClick={() => move(page - 1)}>
          Previous
        </button>
        {Array.from({ length: Math.min(3, pages) }, (_, i) => first + i).map((n) => (
          <button key={n} aria-current={page === n ? 'page' : undefined} onClick={() => move(n)}>
            {n}
          </button>
        ))}
        <button disabled={page === pages} onClick={() => move(page + 1)}>
          Next
        </button>
      </nav>
    </div>
  )
}

export function Register({ actor }: { actor: Actor }) {
  const [issue, setIssue] = useState(false)
  const [detail, setDetail] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const [filter, setFilter] = useState<Filter>({ q: '', sort: 'issuedDate', dir: 'desc' })
  const [page, setPage] = useState(1)
  const query = new URLSearchParams({ ...filter, page: String(page) })
  const { data, failed, reload } = useQuery<Page>(actor, 'certificates?' + query)
  function apply(change: Partial<Filter>) {
    setFilter({ ...filter, ...change })
    setPage(1)
  }
  function clear() {
    setDraft('')
    apply({ q: '' })
  }
  function heading(key: Sort, title: string) {
    const active = filter.sort === key
    const asc = filter.dir === 'asc'
    return (
      <th scope="col" aria-sort={active ? (asc ? 'ascending' : 'descending') : undefined}>
        <button onClick={() => apply({ sort: key, dir: active && !asc ? 'asc' : 'desc' })}>
          {title}
          {active && (
            <span className={asc ? 'flip' : ''}>
              <Icon name="arrow-down" />
            </span>
          )}
        </button>
      </th>
    )
  }
  return (
    <main className="wrap">
      <div className="toolbar">
        <form
          className="search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault()
            apply({ q: draft.trim() })
          }}
        >
          <button aria-label="Search">
            <Icon name="search" />
          </button>
          <input
            aria-label="Search by learner name or serial number"
            placeholder="Search by learner name or serial number"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          {(draft || filter.q) && (
            <button type="button" onClick={clear} aria-label="Clear search field">
              <Icon name="clear" />
            </button>
          )}
        </form>
        <Export actor={actor} filter={filter} total={data?.total ?? 0} />
        <button className="btn primary" onClick={() => setIssue(true)}>
          <Icon name="plus" />
          Issue certificates
        </button>
      </div>
      <section className="records" aria-label="Certificate records" aria-busy={!data && !failed}>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {heading('learnerName', 'Learner')}
                <th scope="col">Course</th>
                {heading('serial', 'Serial number')}
                {heading('issuedDate', 'Issued')}
                <th scope="col">Status</th>
                <th aria-label="Details" />
              </tr>
            </thead>
            <tbody>
              {data?.items.map((c) => (
                <tr key={c.id} onClick={() => setDetail(c.id)}>
                  <td>
                    <div className="person">
                      <Avatar name={c.learnerName} />
                      {c.learnerName}
                    </div>
                  </td>
                  <td>{c.courseTitle}</td>
                  <td>
                    <button className="link" aria-label={'Certificate ' + c.serial}>
                      {c.serial}
                    </button>
                  </td>
                  <td>
                    {dateLabel(c.issuedDate)}
                    <time>{c.issuedLocal.slice(-5)}</time>
                  </td>
                  <td>
                    <Status value={c.status} />
                  </td>
                  <td>
                    <Icon name="chevron-right" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {failed ? (
          <State
            title="Register unavailable"
            body="We couldn’t load your certificates."
            action="Try again"
            onAction={reload}
          />
        ) : !data ? (
          <State icon="loading" title={'Loading ' + actor.tenant + ' records…'} />
        ) : data.total ? (
          <Pager
            data={data}
            move={(n) => {
              setPage(n)
              document.querySelector('main')?.scrollIntoView()
            }}
          />
        ) : filter.q ? (
          <State
            icon="empty"
            title="No matching certificates"
            body="Check the spelling or try a different serial number."
            action="Clear search"
            onAction={clear}
          />
        ) : (
          <State
            icon="empty"
            title="No certificates"
            body="Issue certificates to eligible learners to get started."
          />
        )}
      </section>
      {issue && (
        <Issue
          actor={actor}
          changed={reload}
          close={() => setIssue(false)}
          view={(id) => {
            setIssue(false)
            setDetail(id)
          }}
        />
      )}
      {detail !== null && (
        <Details actor={actor} id={detail} changed={reload} close={() => setDetail(null)} />
      )}
    </main>
  )
}
