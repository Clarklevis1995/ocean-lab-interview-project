import { useState, useRef, useEffect } from 'react'
import { admins, type Actor } from './api'
import { Icon } from './ui'
import { Register } from './Register'

function Header({ actor, select }: { actor: Actor; select: (actor: Actor) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const outside = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [])
  return (
    <>
      <header className="top">
        <div className="wrap">
          <div className="brand">
            <Icon name="book-open" />
            Banksia Learning
          </div>
          <div className="tenant">
            <Icon name="globe" />
            <b>{actor.tenant}</b>
            <span>{actor.zone}</span>
          </div>
          <div
            className="account"
            ref={ref}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setOpen(false)
                ref.current?.querySelector('button')?.focus()
              }
            }}
          >
            <button
              aria-expanded={open}
              aria-label={'Switch administrator, ' + actor.name}
              onClick={() => setOpen(!open)}
            >
              <span className="initial">{actor.name[0]}</span>
              <span className="identity">
                <b>{actor.name}</b>
                <small>{actor.email}</small>
              </span>
              <Icon name="chevron-down" />
            </button>
            {open && (
              <div className="accounts">
                <div className="eyebrow">Switch administrator</div>
                {admins.map((a) => (
                  <button
                    key={a.email}
                    aria-pressed={a === actor}
                    onClick={() => {
                      setOpen(false)
                      select(a)
                    }}
                  >
                    <span className={'initial ' + (a === admins[1] ? 'amber' : '')}>{a.name[0]}</span>
                    <span>
                      <b>
                        {a.name}　/　{a.tenant}
                      </b>
                      <small>{a.email}</small>
                    </span>
                    {a === actor && <Icon name="selected" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>
      <section className="hero">
        <div className="wrap">
          <div className="sun" />
          <img className="plant" alt="" src="/art/banksia.jpg" />
          <div className="intro">
            <p className="eyebrow">Training administration</p>
            <h1>Certificate register</h1>
            <p>Review course completions, issue certificates and manage learner records.</p>
          </div>
        </div>
      </section>
    </>
  )
}

export function App() {
  const [actor, select] = useState(admins[0])
  return (
    <>
      <Header actor={actor} select={select} />
      <Register key={actor.email} actor={actor} />
    </>
  )
}
